# Static Hosting & Deployment Guide

This document describes how to build, verify, and host **Singularity** on static web hosting providers (such as GitHub Pages, Cloudflare Pages, Netlify, Vercel, S3/CloudFront, or self-hosted Nginx / Caddy).

---

## 1. Quick Build & Validation

```sh
# 1. Build production bundle into dist/
bun run build:web

# 2. Validate production bundle integrity
bun run check:dist

# 3. (Optional) Run local static server to test
bun run serve:dist
```

`dist/` is git-ignored and contains all static assets required for the production web app.

---

## 2. Directory Layout & Artifacts

After `bun run build:web` (Vite, `vite.config.ts`), `dist/` contains:

- `index.html`: the HTML entry point.
- `vite-assets/`: content-hashed JS bundles, lazily loaded chunks, Web Workers and CSS.
- `assets/`: runtime game assets (`opengfx/`, `sprites/`, `characters/`, `trees/`, `audio/`).
- `build.json`: commit, build time and base path (used by `/healthz`).

---

## 3. Subpath Hosting (e.g., GitHub Pages)

By default, all assets and modules use relative paths, which work out of the box when served from root (`/`) or relative directory URLs.

When hosting under a subpath (e.g. `https://<user>.github.io/<repo>/`), you can supply the base path during build:

```sh
# Via command-line argument:
bun run build:web --base /singularity/

# Or via environment variable:
BASE_PATH=/singularity/ bun run build:web
```

Script and stylesheet URLs in `dist/index.html` are then prefixed with `/singularity/`.

---

## 4. HTTP Headers, MIME Types & Compression

Static file hosts should be configured with the following MIME types and caching headers:

### MIME Types
- `.html` -> `text/html; charset=utf-8`
- `.js`   -> `text/javascript; charset=utf-8`
- `.css`  -> `text/css; charset=utf-8`
- `.json` -> `application/json`
- `.png`  -> `image/png`

### Compression (Gzip / Brotli)
Enable gzip or brotli compression on text-based assets (`.js`, `.css`, `.json`, `.html`).
PNG files are already compressed; recompressing them is unnecessary.

### Cache-Control Recommendations
- `index.html`: `no-cache` or `max-age=0, must-revalidate` (so browser always checks for newest build).
- `vite-assets/*`: `public, max-age=31536000, immutable` (content-hashed files).
- Images (`*.png`, `*.jpg`, `*.webp`, `*.svg`, `*.ico`): their names carry no hash, so use
  `public, max-age=60, must-revalidate` with an `ETag`. `server.js` and `tools/deploy/serve.js` both do this.
- Everything else: `no-cache` with an `ETag`.

---

## 5. Web Server Configuration Examples

### Nginx
```nginx
server {
    listen 80;
    server_name example.com;
    root /var/www/singularity/dist;
    index index.html;

    # Gzip compression
    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml application/xml+rss text/javascript;

    location / {
        try_files $uri $uri/ /index.html;
    }

    # Cache immutable hashed files
    location ^~ /vite-assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # Unhashed images: short cache, then revalidate
    location ~* \.(png|jpe?g|webp|svg|ico)$ {
        add_header Cache-Control "public, max-age=60, must-revalidate";
    }

    # Ensure index.html revalidates
    location = /index.html {
        expires -1;
        add_header Cache-Control "no-cache";
    }
}
```

### Caddy
```caddy
example.com {
    root * /var/www/singularity/dist
    encode gzip zstd
    file_server

    @chunks path /vite-assets/*
    header @chunks Cache-Control "public, max-age=31536000, immutable"

    @images {
        path *.png *.jpg *.jpeg *.webp *.svg *.ico
        not path /vite-assets/*
    }
    header @images Cache-Control "public, max-age=60, must-revalidate"

    @html path /index.html
    header @html Cache-Control "no-cache"
}
```

### GitHub Pages / Cloudflare Pages / Netlify
Upload or deploy the contents of `dist/` directly. No backend or runtime container is required.

---

## LAN release hosting (`tools/deploy/`)

This is how the game is served to devices on the LAN (HTTP 8088, HTTPS 8449 and 8450). Nothing that is being
served lives inside the repository, so cleaning the checkout or `tasks/` cannot take the site down.

```
~/.local/share/singularity/        # SINGULARITY_HOME overrides this
  releases/<UTC time>-<commit>/    # one directory per deploy (+ release.json)
  current -> releases/...          # the live release, switched by an atomic rename
  certs/cert.pem, key.pem          # TLS; never in git (*.pem, *.key, certs/ are ignored)
  bin/serve.js                     # copy of tools/deploy/serve.js that the service runs
```

### Deploy, rollback, check

```sh
bun run deploy                 # build:web, check:dist, publish, switch, check the served build.json
bun run deploy --from DIR      # publish an already built directory (still verified)
bun run deploy rollback        # back to what was live before (repeat to go further back)
bun run deploy rollback NAME   # or any name from the list
bun run deploy list            # * marks the live release
bun run deploy check URL...    # does each URL serve the live release's build.json?
```

- The check URL is `http://127.0.0.1:8088`; change it with `--check URL,URL` or `SINGULARITY_CHECK_URL`,
  or skip with `--no-check`. If a deploy's check fails, the previous release is put back and it exits 1.
- A failed build or `check:dist` leaves the live release untouched. Uncommitted changes are built, with a warning.
- A release is marked good (`"check": "ok"` in its `release.json`) only when the check passes; `--no-check`
  leaves it `unchecked`.
- The last `SINGULARITY_KEEP` releases (default 5) are kept. The live one, its predecessor and the last good one
  before it are always kept; releases that failed their check are pruned first.
- Open tabs: hashed `vite-assets/` of the kept releases are hard-linked into each new release (and into the
  target of a rollback), so a tab can still lazy-load its own chunks. Unhashed `assets/` are replaced, so
  reload tabs after a change to art (a browser may reuse an image for up to a minute).
- `assets/sprites/review` (a hand-published review gallery) is carried over from the live release.
- A server restart is only needed when `serve.js` itself changed (`systemctl --user restart singularity-web`).
- Ctrl-C or `systemctl stop` (SIGINT, SIGTERM) removes the lock and the staging folder. If that happens during
  the check, the new release stays live and `unchecked`; `deploy rollback` goes back.
- After `kill -9` or a power cut, the next run takes over a lock whose process is gone. A lock without a `pid`
  file (written by an older `deploy.js`) must be removed by hand.

### The server

`tools/deploy/serve.js` (formerly `tools/serve-dist.js`, still behind `bun run serve:dist`):
`--root --http PORT[,PORT] --https PORT[,PORT] --cert-dir --host --telemetry on|write-only|off`.
Hashed bundles are immutable; unhashed images are cached for a minute; everything else revalidates (ETag);
text is gzipped; extensionless paths return the app. The service uses `--telemetry off`: `POST /telemetry` gets 405, as on the earlier LAN servers
(the game ignores it). `server.js` (`tools/host.sh`, below) stays the host for multiplayer on port 8080.

### Install the service

```sh
mkdir -p ~/.config/systemd/user
cp tools/deploy/systemd/singularity-web.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now singularity-web     # starts at boot when `loginctl enable-linger` is on
systemctl --user status singularity-web
journalctl --user -u singularity-web -n 40
# remove: systemctl --user disable --now singularity-web && rm ~/.config/systemd/user/singularity-web.service
```
The unit has the default paths written in; with another `SINGULARITY_HOME`, edit `ExecStart`.

### Certificate

The certificate is self-signed for `192.168.1.14` and `localhost`. The one in use **expires 2027-01-17**. Renew
(then restart the service and accept the warning again on each device):
```sh
cd ~/.local/share/singularity/certs
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj /CN=192.168.1.14 \
  -addext "subjectAltName=IP:192.168.1.14,DNS:localhost" -keyout key.pem -out cert.pem
chmod 600 key.pem
```

### Migration runbook: 8088, 8449, 8450 from `tasks/` to the service (once)

Run from `/home/abhi/projects/singulariy`, on a `main` that contains `tools/deploy/`. Steps 1-4 do not touch the
running servers. After migration all three ports serve the same release (today 8450 has a newer build than
8088/8449).

1. Certificates:
   ```sh
   H=~/.local/share/singularity; mkdir -p $H/certs && chmod 700 $H/certs
   cp tasks/2026-12-17-unify/artifacts/lan-cert/{cert,key}.pem $H/certs/ && chmod 600 $H/certs/key.pem
   ```
2. Seed with exactly what is live, then publish what should be live afterwards:
   ```sh
   bun run deploy --from tasks/2026-12-17-unify/artifacts/w13-site --no-check
   bun run deploy --no-check       # fresh build of main; or --from tasks/2026-12-22-phone-https/artifacts/https-site
   ```
   The seed keeps the review gallery and the chunks that open tabs use; `bun run deploy rollback` returns to it.
3. Rehearse on spare ports (Ctrl-C when done), and open `https://192.168.1.14:5402/` on a device:
   ```sh
   ~/.bun/bin/bun $H/bin/serve.js --root $H/current --http 5401 --https 5402 --telemetry off
   ```
4. Install the unit without starting it: the first three commands under "Install the service" except `enable`
   (`mkdir`, `cp`, `daemon-reload`).
5. Cut over. Find the old processes (19946 and 142884 when this was written) and check them before killing:
   ```sh
   ss -ltnp | grep -E ':(8088|8449|8450)\b'
   ps -o pid,cmd -p 19946,142884                 # must be serve-lan.mjs and serve-https-8450.mjs
   kill 19946 142884 && systemctl --user enable --now singularity-web
   ```
   **Expected downtime: a few seconds** (from `kill` to the service listening; an estimate, not measured on
   these ports). A page being loaded at that moment needs a reload; a running game continues in the browser.
6. Verify:
   ```sh
   systemctl --user status singularity-web --no-pager
   bun run deploy check http://127.0.0.1:8088 https://localhost:8449 https://localhost:8450
   ```
   and load `https://192.168.1.14:8449/` and `:8450/` on a device. Keep `tasks/` as it is until satisfied.

**Undo the migration** (also a few seconds of downtime), back to the servers in `tasks/`:
```sh
systemctl --user disable --now singularity-web
cd /home/abhi/projects/singulariy
setsid nohup ~/.bun/bin/bun tasks/2026-12-17-unify/artifacts/serve-lan.mjs \
  --root tasks/2026-12-17-unify/artifacts/w13-site --http 8088 --https 8449 >/tmp/serve-lan.log 2>&1 &
setsid nohup ~/.bun/bin/bun tasks/2026-12-22-phone-https/artifacts/serve-https-8450.mjs >/tmp/serve-8450.log 2>&1 &
```
A bad release after migration needs no undo: `bun run deploy rollback`.

---

## Tailscale / LAN hosting

Tailscale gives every device a stable `100.x.y.z` address (and a `*.ts.net` MagicDNS name) over WireGuard,
so a laptop can host the game for phones, tablets and other machines without opening a public port.

### Zero-config: `tools/host.sh`
```sh
bun run build:web            # or BUILD=1 sh tools/host.sh start
sh tools/host.sh start       # serves dist/ bound to this host's Tailscale IPv4, PORT=8080
sh tools/host.sh status      # prints pid + http://<tailscale-ip>:8080 + tailnet DNS name
sh tools/host.sh logs
sh tools/host.sh stop
sh tools/host.sh install     # systemd --user unit 'singularity-host' (Restart=on-failure, starts on boot)
sh tools/host.sh uninstall
```
- Binding: `TT_HOST` env (default: `tailscale ip -4`; falls back to `0.0.0.0` when Tailscale is down).
  Binding the tailnet address keeps the site off the LAN and off `localhost`.
- Runtime files (pid + log) live in `.host/` (git-ignored). `dist/` is rebuilt only when missing, or with `BUILD=1`.
- `install` requires user systemd; this host has `Linger=yes`, so the unit also starts at boot without a login.
- Health check: `curl -fsS http://<tailscale-ip>:8080/` must return 200; `bun run check:dist` validates the bundle.
- **WebGPU requires a secure context.** The game backend is WebGPU-only (no Canvas fallback): open it over `https://<host>.<tailnet>.ts.net/` via `tailscale serve` (below), or over `http://localhost` locally. Plain `http://` on a tailnet/LAN IP is insecure — browsers block WebGPU there and the game shows a “requires WebGPU” page with a secure-version link. Use a current Chrome, Edge, Firefox or Safari with hardware acceleration enabled. HUD/minimap overlays and offscreen sprite baking still use 2D canvas internally; those are not alternative backends.

### HTTPS on the tailnet (`tailscale serve`)
Tailscale can terminate TLS with a real `*.ts.net` certificate (no self-signed warnings on mobile):
```sh
TT_HOST=127.0.0.1 PORT=8080 sh tools/host.sh restart   # loopback: tailscaled proxies from localhost
sudo tailscale serve --bg 8080                         # https://<host>.<tailnet>.ts.net/
sudo tailscale serve status                            # or: tailscale serve status (after set --operator)
sudo tailscale serve --bg=false                        # turn the proxy off
```
Requirements: HTTPS certificates enabled for the tailnet (admin console -> DNS), and root for `tailscale serve`
the first time; `sudo tailscale set --operator=$USER` lets your user manage serve/funnel without sudo afterwards.
Do **not** use `tailscale funnel` unless you intend to make the game publicly reachable on the internet.

### Firewall and address notes
- Tailscale traffic arrives on the `tailscale0` interface; no router port-forwarding or ufw rule is needed for
  tailnet peers (ufw already allows the interface if Tailscale's install script added it; otherwise
  `sudo ufw allow in on tailscale0`).
- The MagicDNS name is stable (`abhi.tail786840.ts.net` on this host); the `100.x` address is stable too unless
  the node is removed and re-added.
- Devices must be on the same tailnet and have Tailscale running; `tailscale status` shows them as online.
- For a plain LAN (no Tailscale), `TT_HOST=0.0.0.0 PORT=8080 sh tools/host.sh start` exposes the build to the
  local network instead; combine with the host firewall as needed. Note plain LAN `http://` is not a secure
  context, so WebGPU won't start there — put a TLS terminator (e.g. your own HTTPS reverse proxy / self-signed
  cert accepted by the client) in front, or use `http://localhost` on the host itself. There is no Canvas/`?diag=`/force-canvas fallback to switch to.

# Singularity

A browser-based transport-simulation game written in plain JavaScript, inspired by the
gameplay of [OpenTTD](https://github.com/OpenTTD/OpenTTD). Build rail and road networks,
connect towns and industries, run trains, buses and trucks, and keep your company profitable.

> Parts of the game are ported from OpenTTD (sprite tables, track/road/slope rules, house and industry
> layouts, town layouts, road vehicle movement), so the whole project is licensed **GPL-2.0** (see `LICENSE`).
> Classic graphics use sprites from [OpenGFX](https://github.com/OpenTTD/OpenGFX) (GPL-2.0); press K to toggle
> between OpenGFX and the procedural graphics.

## Quick start

```sh
# From the repository root
bun run dev        # http://localhost:5173  (PORT=xxxx to override; localhost is a secure context)
bun run check      # verify all module imports/exports resolve
bun run build:web  # build the production site
```
No build step and no runtime dependencies: the browser loads native ES modules from `js/`.

> **Browser requirement — WebGPU only.** The game world is drawn only with WebGPU; there is no Canvas fallback. Use a current Chrome, Edge, Firefox or Safari with hardware acceleration enabled, served from a **secure context**: `https://…` on a LAN/Tailscale address, or `http://localhost` for local dev (browsers treat localhost as secure). Plain `http://` on a LAN IP will show a “This game requires WebGPU” page with a secure-version link — use HTTPS instead. (2D canvas is still used internally for HUD/minimap overlays and offscreen sprite baking; those are not alternative game backends.)

## Publish the web build (static hosting)
The dev path (`bun run dev`, native ES modules from `js/`) is unchanged and is what the tests and e2e use.
For production deployments and fast cold loads, build the bundled static site:

```sh
bun run build:web        # -> dist/: bundled + minified js (code-split), index.html, css/, assets/
bun run check:dist       # validate dist/ integrity, manifest, and bundle entry points
bun run serve:dist       # optional local check on http://localhost:5174 (PORT=xxxx)
```

`dist/` is git-ignored and built on demand. Upload the **contents** of `dist/` to any static host (GitHub Pages, Netlify, Cloudflare Pages, Nginx, Caddy).
- **Subpath hosting**: For hosting under a subpath (e.g. `https://<user>.github.io/<repo>/`), run `bun run build:web --base /<repo>/` or `BASE_PATH=/<repo>/ bun run build:web`.
- **MIME & compression**: Serve `.js` as `text/javascript`, and enable gzip/brotli on `.js`, `.css`, `.json`, and `.html`.
- See [`docs/DEPLOY.md`](docs/DEPLOY.md) for full static deployment instructions, Nginx/Caddy configs, and caching recommendations.

## Host it on your Tailscale network
The bundled build can be served straight to your tailnet (WireGuard-encrypted, no public exposure):

```sh
bun run build:web        # refresh dist/ when the source changed
sh tools/host.sh start   # serve dist/ on http://<tailscale-ip>:8080
sh tools/host.sh status  # pid, tailnet URL
sh tools/host.sh logs    # last lines of the host log
sh tools/host.sh stop
sh tools/host.sh install # optional: systemd --user service, starts on boot (linger enabled)
```

`tools/host.sh` binds to this host's Tailscale IPv4 (`TT_HOST=<ip>`), so only tailnet devices can reach it
(`PORT` defaults to 8080; `BUILD=1 sh tools/host.sh start` rebuilds first). For game use, open the **HTTPS** tailnet URL (`tailscale serve`, below) — plain `http://<magicdns-name>:8080` on a tailnet/LAN address is not a secure context and WebGPU will refuse to start. (Local `http://localhost:…` dev is fine.) The host answers `GET /healthz` with `{ok, build:{commit,builtAt}, uptimeS}`,
and `bun run host:check` validates the live site (200s, gzip, ETag/304, immutable chunks, atlas assets).
For HTTPS with a real `*.ts.net` certificate, proxy through Tailscale:

```sh
TT_HOST=127.0.0.1 sh tools/host.sh restart      # bind loopback so tailscaled can proxy
sudo tailscale serve --bg 8080                  # https://<host>.<tailnet>.ts.net/
```

`tailscale serve` needs root once (`sudo tailscale set --operator=$USER` avoids that later) and HTTPS
certificates enabled in the tailnet admin console. See [`docs/DEPLOY.md`](docs/DEPLOY.md#tailscale--lan-hosting).

## How to play
1. Open **Help** in the toolbar for the in-game tutorial.
2. Find a Coal Mine and a Power Station (Industries window or the minimap).
3. Build a **Rail Station** next to each (the highlighted area is the catchment).
4. Connect them with **Rail**, build a **Rail Depot** attached to the line.
5. Click the depot, **Buy vehicle**: an engine plus coal wagons.
6. Open the train's **Orders**: station at the mine (*full load*), then the power station. Start it.
7. Get paid on delivery — farther and faster deliveries pay more. Use buses between towns to grow them.

For a complete reference of every tool, window, game system, shortcut and setting, see [docs/PLAYER_GUIDE.md](docs/PLAYER_GUIDE.md).

For the current capabilities and the roadmap toward a country management (Workers & Resources–style) game, see [docs/SPEC_COUNTRY_MANAGEMENT.md](docs/SPEC_COUNTRY_MANAGEMENT.md).

New games use the **City sim** play style by default (New game > Play style; **Classic transport** turns it off).
It switches on town traffic, transit mode shift, rush hour, city events, contracts, happiness-driven growth,
service upkeep, city taxes and R/C/I demand. Civic buildings (Construction > City > Civic, or click the **Happy** pill) raise town happiness;
happy towns (40+) grow faster, unhappy ones (<20) grow slower and towns in unrest (<10) stop building houses. Each civic building costs 1% of its build price
per month ("Services upkeep" in Finances).
City taxes pay for them: each month you collect the tax rate (Finances > City tax, 6% is neutral) from towns you
serve with a station and from city buildings; higher rates make towns unhappier. Painted zones (Construction > City >
Zone) develop only while the **R/C/I** pill shows positive demand: jobs attract residents, residents want shops and jobs.

## Focus mode (feature flags)

The game is being rebuilt around a smaller, realistic core (public transport first, inspired by Workers &
Resources). Whole systems are switched off for every game in `js/config/features.js` and come back one at a
time:

| Flag | Off means |
|---|---|
| `privateCars` | no private car traffic (the only individually simulated people); car settings, Traffic lens hidden |
| `metro` | no prebuilt Moscow metro; Metro window, lens and hotkey hidden |
| `trams` | tram track, tram stops and tram vehicles unavailable and hidden |
| `moscowFullMap` | Moscow builds on a 160 × 160 tile (16 × 16 km) core around the Kremlin instead of the full 457 × 663 map |

Set a flag to `true` to bring the system back.

## Features
- Generated terrain (hills, water, forests, snow) drawn as continuous sloped ground; towns with road grids, intercity roads, 10 industry types in cargo chains
- Rail (with level crossings), roads, rail stations, bus/truck stops, depots
- Private cars driving between houses and destinations, with congestion, failed and stuck (aborted) trips
- Traffic Monitor (traffic heatmap, car toggle) and City Issues (diagnostics list with badge)
- Trains with multiple wagons, buses and trucks; orders with full-load; breakdowns, ageing, reliability
- Station ratings, catchment and acceptance; cargo payment by distance and transit time
- Company finances: loans, interest, running costs, monthly ledger
- Settings window: grouped game options; the newer OpenTTD-style rules are opt-in (default off, or the Singularity default). Reference: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#n-waves-opt-in-settings-reference-save-protection-editor-orders-rivals-n5-n10)
- Town growth, news feed, minimap, save/load (localStorage, LZ-compressed, + JSON export): 3 manual slots, the Continue autosave and a rotating `auto-1..3` ring. A Continue save that cannot be read is kept, not overwritten, for the session; the Save/Load window marks corrupt slots
- Scenario editor (title menu): free editing, time paused until Play
- **Moscow scenario** (`?scenario=moscow`): real OpenStreetMap data (© OpenStreetMap contributors, ODbL) baked by
  `tools/moscow/bake.js` — roads by class, rail, rivers, parks/forests, satellite cities, 17 metro lines on the real
  tunnel geometry, Seven Sisters and other landmarks, Soviet/modern building styles, industry on real industrial land,
  SVO/VKO/DME airports with aircraft. `bun run simulate:moscow` prints a real-world comparison (game vs approximate real Moscow counts and scale ratios) at the start and end of the run.
- Metro (tunnels, entrances, overlay **J**, Metro window **U**), airports and aircraft (Airport tool **0**)
- Vehicle variety: 10 car body types, buses/trolleybuses/trucks, train families and liveries

## Controls
- Toolbar: **Traffic** (key **X**) opens the Traffic Monitor; **Issues** (key **G**) opens City Issues, whose badge counts errors and warnings.
- **K** toggles graphics between procedural (default) and OpenGFX sprites for ground, roads and rail.

## Simulate a city headlessly
Run the simulation without a browser (same world generator and rules as the game):
```sh
bun run simulate -- --seed 1 --years 3 --json out.json
```
It builds bus lines in the two largest towns, a road link and a coal line, runs the years and prints one row per month:
```
1950-02 money=1956368 income=958 pop=6269 veh run=2 lost=0 traffic act=445 trips=957 failed=0 aborted=0 speed=0.71 congested=107 issues e=0 w=1 i=1
1950-03 money=1957125 income=1987 pop=6291 veh run=4 lost=0 traffic act=427 trips=2235 failed=0 aborted=0 speed=0.71 congested=111 issues e=0 w=1 i=1
...
== summary == error=0 warn=4 info=2 byCategory={"network":2,"vehicle":1,"station":1,"traffic":2}
== determinism (save/load, 30 days) == MATCH
```
Columns: `act` active cars, `trips`/`failed`/`aborted` cumulative trips (failed = no route, aborted = stuck),
`speed` average speed ratio (1 = free flow), `congested` congested road tiles, `issues e/w/i` error/warn/info counts.
Flags: `--real-money` starts from the normal game money instead of the harness's $2M; `--settings k=v,...` overrides
game settings (e.g. `--settings happinessGrowth=true,serviceUpkeep=true`).
Exit code is `1` if there is any error-level issue or the determinism check fails, otherwise `0`.

## Project layout
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). In short:

| Folder | Responsibility |
|---|---|
| `js/config/` | Game data tables: cargo, industries, vehicles, costs, names, traffic tunables. |
| `js/simulation/` | Pure, deterministic simulation (no DOM); `Game` in `game.js`; traffic and diagnostics. |
| `js/renderer/` | WebGPU isometric renderer glue, sloped terrain, ground chunk cache, layers (2D canvas only for overlays/minimap and offscreen sprite baking); game backend is `js/gpu2d/` WebGPU. |
| `js/input/` | Mouse/keyboard input -> camera and active tool. |
| `js/ui/` | Toolbar, status bar, windows (one file each), build tools (one file each). |
| `js/audio/` | Synthesized sound effects. |
| `js/main.js` | Wiring and the game loop. |
| `css/` | Dark-glass HUD theme. |
| `tests/` | `bun:test` tests for the simulation. |
| `tools/` | `check-imports.js` and the headless `simulate-city.js` harness. |

## Contributing
See [CONTRIBUTING.md](CONTRIBUTING.md).

## License
**GPL-2.0** for the whole project (`LICENSE`). The game contains code and data tables ported from
[OpenTTD](https://github.com/OpenTTD/OpenTTD) (GPL-2.0; © the OpenTTD team). Ported files say so in their header
(e.g. `js/renderer/pack/ottd_tables.js`, `js/renderer/pack/rail.js`, `js/renderer/pack/road.js`).
Third-party content shipped in this folder:
- `assets/opengfx/` — sprites extracted from OpenGFX, **GPL-2.0** (see `assets/opengfx/LICENSE`); the
  corresponding source is the OpenGFX repository plus the `tools/ogfx/` extractor.
- `js/openloco/` (+ `js/renderer/net/locoPieces.js`, `tools/openloco/`) — track & road code and data
  tables ported from [OpenLoco](https://github.com/OpenLoco/OpenLoco), **MIT** (© OpenLoco contributors);
  see `js/openloco/README.md` for provenance and what was not ported. No Locomotion/OpenLoco assets are included.
- `js/config/maps/moscow.js` — derived from OpenStreetMap data, © OpenStreetMap contributors, **ODbL 1.0**
  (attribution required; derived databases shared under ODbL).

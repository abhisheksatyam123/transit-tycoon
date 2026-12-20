#!/usr/bin/env bun
/**
 * Serve dist/ (from `bun run build:web`) on PORT (default 5174) for a local/tailnet check of the bundled build.
 * Sends ETag (size + mtime) so reloads revalidate with 304, gzips text on the fly, and marks the hashed
 * code-split chunks immutable. Env: PORT, TT_HOST (bind address; default 0.0.0.0), TT_DIST_DIR.
 * TT_TLS_DIR points to cert.pem and key.pem for HTTPS. Set TT_TELEMETRY_WRITE_ONLY=1 on shared LANs.
 */
import { join, normalize, extname, sep, resolve } from 'node:path';
import { statSync, readFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs';
const RAW_ROOT = resolve(import.meta.dir, '..', process.env.TT_DIST_DIR || 'dist');
const ROOT = normalize(RAW_ROOT).replace(new RegExp(`${sep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}+$`), '') || sep;
const ROOT_PREFIX = ROOT.endsWith(sep) ? ROOT : ROOT + sep;
const gz = new Map();
const PORT = Number(process.env.PORT) || 5174;
const tlsDir = process.env.TT_TLS_DIR;
const tls = tlsDir ? { cert: Bun.file(join(tlsDir, 'cert.pem')), key: Bun.file(join(tlsDir, 'key.pem')) } : undefined;
/** Frontend telemetry sink: POST /telemetry appends one JSON record per line to .host/telemetry.ndjson;
 *  GET /telemetry?n=50 returns the last n records as a JSON array. Written by js/telemetry/perf.js. */
const TELE_DIR = join(import.meta.dir, '..', '.host');
const TELE_FILE = join(TELE_DIR, 'telemetry.ndjson');
const TELE_MAX_BODY = 64 * 1024;

async function telemetry(req) {
  if (req.method === 'POST') {
    const text = await req.text();
    if (text.length > TELE_MAX_BODY) return new Response('Too large', { status: 413 });
    let body;
    try { body = JSON.parse(text); } catch { return new Response('Bad JSON', { status: 400 }); }
    const batch = (Array.isArray(body) ? body : [body]).slice(0, 20);
    const at = new Date().toISOString();
    const ua = (req.headers.get('user-agent') || '').slice(0, 120);
    mkdirSync(TELE_DIR, { recursive: true });
    appendFileSync(TELE_FILE, batch.map((r) => JSON.stringify({ at, ua, ...r })).join('\n') + '\n');
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }
  if (req.method === 'GET' && process.env.TT_TELEMETRY_WRITE_ONLY !== '1') {
    const n = Math.min(500, Math.max(1, Number(new URL(req.url).searchParams.get('n')) || 50));
    const lines = existsSync(TELE_FILE) ? readFileSync(TELE_FILE, 'utf8').split('\n').filter(Boolean) : [];
    return Response.json(lines.slice(-n).map((l) => JSON.parse(l)), { headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response('Method not allowed', { status: 405 });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json' };
const GZIP = /\.(js|css|json|html|svg|md|txt|map)$/;

/** Cache policy: hashed Vite/chunk assets immutable, images a day, everything else revalidate. */
function cacheControl(p) {
  if (/\/vite-assets\/[^/]+-[A-Za-z0-9_-]{6,}\.[a-z0-9.]+$/i.test(p) || /\/js\/chunk-[A-Za-z0-9_-]+\.js$/.test(p)) {
    return 'public, max-age=31536000, immutable';
  }
  if (/\.(png|svg|ico)$/i.test(p)) return 'public, max-age=86400';
  return 'no-cache';
}

/** Weak ETag from size + mtime (ms); stable across restarts, changes on every rebuild. */
function etagOf(full, st) { return `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`; }

Bun.serve({
  port: PORT,
  tls,
  maxRequestBodySize: TELE_MAX_BODY,
  hostname: process.env.TT_HOST || '0.0.0.0',
  async fetch(req) {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p === '/healthz') {
      let build = null;
      try { build = JSON.parse(readFileSync(join(ROOT, 'build.json'), 'utf8')); } catch { /* no stamp */ }
      return Response.json({ ok: true, build, uptimeS: Math.round(process.uptime()) }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (p === '/telemetry') return telemetry(req);
    if (p === '/' || p === '') p = '/index.html';
    const full = normalize(join(ROOT, p));
    if (!full.startsWith(ROOT_PREFIX)) return new Response('Forbidden', { status: 403 });
    let st;
    try { st = statSync(full); } catch { return new Response('Not found', { status: 404 }); }
    if (!st.isFile()) return new Response('Not found', { status: 404 });
    const f = Bun.file(full);
    const etag = etagOf(full, st);
    const headers = { 'Content-Type': MIME[extname(full)] || 'application/octet-stream', 'Cache-Control': cacheControl(p), ETag: etag, Vary: 'Accept-Encoding' };
    const inm = req.headers.get('if-none-match');
    if (inm && (inm === etag || inm.split(',').some((t) => t.trim() === etag))) {
      return new Response(null, { status: 304, headers });
    }
    if (GZIP.test(full) && /\bgzip\b/.test(req.headers.get('accept-encoding') || '')) {
      const key = full + ':' + st.mtimeMs;
      if (!gz.has(key)) gz.set(key, Bun.gzipSync(new Uint8Array(await f.arrayBuffer()), { level: 6 }));
      return new Response(gz.get(key), { headers: { ...headers, 'Content-Encoding': 'gzip' } });
    }
    return new Response(f, { headers });
  },
});
console.log('serving', ROOT, `on ${tls ? 'https' : 'http'}://${process.env.TT_HOST || '0.0.0.0'}:${PORT}`);

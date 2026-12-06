/**
 * Minimal static file server for Transit Tycoon JS (dev only).
 * Usage: `bun server.js` (PORT env overrides the default 5173;
 * TT_HOST env binds a specific interface, default 0.0.0.0 = all interfaces; e.g. TT_HOST=100.105.86.72 for Tailscale-only).
 */
import { join, normalize, extname } from 'node:path';
import { appendFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';

const ROOT = import.meta.dir;
const PORT = Number(process.env.PORT) || 5173;
/**
 * Frontend telemetry sink (same contract as tools/serve-dist.js): POST appends JSON lines to
 * .host/telemetry.ndjson; GET /telemetry?n=50 returns the last n records.
 */
async function telemetry(req, dir) {
  const file = join(dir, 'telemetry.ndjson');
  if (req.method === 'POST') {
    const text = await req.text();
    if (text.length > 64 * 1024) return new Response('Too large', { status: 413 });
    let body;
    try { body = JSON.parse(text); } catch { return new Response('Bad JSON', { status: 400 }); }
    const at = new Date().toISOString(), ua = (req.headers.get('user-agent') || '').slice(0, 120);
    mkdirSync(dir, { recursive: true });
    appendFileSync(file, (Array.isArray(body) ? body : [body]).slice(0, 20).map((r) => JSON.stringify({ at, ua, ...r })).join('\n') + '\n');
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }
  if (req.method === 'GET') {
    const n = Math.min(500, Math.max(1, Number(new URL(req.url).searchParams.get('n')) || 50));
    const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
    return Response.json(lines.slice(-n).map((l) => JSON.parse(l)), { headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response('Method not allowed', { status: 405 });
}

/** Bind address: TT_HOST env, default 0.0.0.0 (localhost + LAN/Tailscale). */
const HOST = process.env.TT_HOST || '0.0.0.0';

/** @type {Record<string,string>} */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * Resolve a URL path to a file inside ROOT (prevents path traversal).
 * @param {string} pathname
 * @returns {string|null}
 */
export function resolvePath(pathname) {
  let p = decodeURIComponent(pathname);
  if (p === '/' || p === '') p = '/index.html';
  const full = normalize(join(ROOT, p));
  if (!full.startsWith(ROOT)) return null;
  return full;
}

/** Text types worth compressing (images are already compressed). */
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.md', '.txt']);
/** gzip cache: path -> { etag, body } (rebuilt when the file changes). */
const gzCache = new Map();

/** gzip a file once per version. */
async function gzipped(path, file, etag) {
  const hit = gzCache.get(path);
  if (hit && hit.etag === etag) return hit.body;
  const body = Bun.gzipSync(new Uint8Array(await file.arrayBuffer()), { level: 6 });
  gzCache.set(path, { etag, body });
  return body;
}

const server = Bun.serve({
  port: PORT,
  // TT_HOST, not HOST: conda (and some toolchains) export HOST=<target triple>, which made listen fail with EAGAIN
  hostname: HOST,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/telemetry') return telemetry(req, join(ROOT, '.host'));
    const path = resolvePath(url.pathname);
    if (!path) return new Response('Forbidden', { status: 403 });
    const file = Bun.file(path);
    if (!(await file.exists())) return new Response('Not found', { status: 404 });
    const type = MIME[extname(path).toLowerCase()] || 'application/octet-stream';
    // ETag from size + mtime: reloads revalidate with 304 instead of re-downloading (matters over LAN/Tailscale)
    const etag = `"${file.size.toString(36)}-${Math.floor(file.lastModified).toString(36)}"`;
    const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding' };
    if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
    if (COMPRESSIBLE.has(extname(path).toLowerCase()) && file.size > 1024 && /\bgzip\b/.test(req.headers.get('accept-encoding') || '')) {
      return new Response(await gzipped(path, file, etag), { headers: { ...headers, 'Content-Encoding': 'gzip' } });
    }
    return new Response(file, { headers });
  },
});

const shownHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
console.log(`Transit Tycoon dev server: http://${shownHost}:${server.port}`);

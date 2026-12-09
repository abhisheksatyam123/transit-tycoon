/**
 * Minimal static file + multiplayer WebSocket server for Transit Tycoon JS.
 * Usage: `bun server.js` or `node server.js` (PORT env overrides the default 5173;
 * TT_HOST env binds a specific interface, default 0.0.0.0 = all interfaces; e.g. TT_HOST=100.105.86.72 for Tailscale-only).
 */
import { join, normalize, extname, sep } from 'node:path';
import { appendFileSync, mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { RoomHub } from './server/rooms.js';
import { attachNodeWebSocket, MAX_PAYLOAD_BYTES } from './server/wsNode.js';

const RAW_ROOT = typeof import.meta.dir === 'string'
  ? import.meta.dir
  : fileURLToPath(new URL('.', import.meta.url));
const ROOT = normalize(RAW_ROOT).replace(new RegExp(`${sep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}+$`), '') || sep;
const ROOT_PREFIX = ROOT.endsWith(sep) ? ROOT : ROOT + sep;
const PORT = Number(process.env.PORT) || 5173;
/**
 * Frontend telemetry sink (same contract as tools/serve-dist.js): POST appends JSON lines to
 * .host/telemetry.ndjson; GET /telemetry?n=50 returns the last n records.
 */
/** Parse NDJSON lines safely, skipping malformed lines instead of throwing. */
function parseNdjsonLines(lines) {
  const out = [];
  for (const line of lines) {
    try {
      out.push(JSON.parse(line));
    } catch {
      // Skip malformed telemetry line
    }
  }
  return out;
}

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
    return Response.json(parseNdjsonLines(lines.slice(-n)), { headers: { 'Cache-Control': 'no-store' } });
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
  let p;
  try {
    p = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (p === '/' || p === '') p = '/index.html';
  const full = normalize(join(ROOT, p));
  if (!full.startsWith(ROOT_PREFIX)) return null;
  return full;
}

/** Text types worth compressing (images are already compressed). */
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.md', '.txt']);
/** gzip cache: path -> { etag, body } (rebuilt when the file changes). */
const gzCache = new Map();

/** gzip a file once per version (Bun fast-path). */
async function gzipped(path, file, etag) {
  const hit = gzCache.get(path);
  if (hit && hit.etag === etag) return hit.body;
  const body = Bun.gzipSync(new Uint8Array(await file.arrayBuffer()), { level: 6 });
  gzCache.set(path, { etag, body });
  return body;
}

/** gzip a buffer once per version (Node.js fallback). */
function gzippedNode(path, data, etag) {
  const hit = gzCache.get(path);
  if (hit && hit.etag === etag) return hit.body;
  const body = gzipSync(data, { level: 6 });
  gzCache.set(path, { etag, body });
  return body;
}

const shownHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
export const roomHub = new RoomHub();
roomHub.startCleanupTimer();

if (typeof Bun !== 'undefined') {
  let bunPeerSeq = 1;
  const server = Bun.serve({
    port: PORT,
    // TT_HOST, not HOST: conda (and some toolchains) export HOST=<target triple>, which made listen fail with EAGAIN
    hostname: HOST,
    async fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname === '/ws') {
        if (srv.upgrade(req, { data: { peer: null } })) return;
        return new Response('WebSocket upgrade failed', { status: 400 });
      }
      if (url.pathname.startsWith('/api/rooms/') && req.method === 'GET') {
        const code = url.pathname.slice('/api/rooms/'.length).trim().toUpperCase();
        const summary = roomHub.getRoomSummary(code);
        if (!summary) {
          return Response.json({ error: 'Room not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
        }
        return Response.json(summary, { headers: { 'Cache-Control': 'no-store' } });
      }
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
    websocket: {
      maxPayloadLength: MAX_PAYLOAD_BYTES,
      open(ws) {
        const msgListeners = [];
        const closeListeners = [];
        const peer = {
          id: `p_${bunPeerSeq++}`,
          send(str) {
            try { ws.send(String(str)); } catch {}
          },
          close(code = 1000, reason = '') {
            try { ws.close(code, reason); } catch {}
          },
          onMessage(fn) {
            if (typeof fn === 'function') msgListeners.push(fn);
          },
          onClose(fn) {
            if (typeof fn === 'function') closeListeners.push(fn);
          },
          _emitMessage(text) {
            for (const fn of msgListeners) { try { fn(text); } catch {} }
          },
          _emitClose(code, reason) {
            for (const fn of closeListeners) { try { fn(code, reason); } catch {} }
          },
        };
        ws.data = { peer };
        roomHub.addPeer(peer);
      },
      message(ws, message) {
        const peer = ws.data && ws.data.peer;
        if (!peer) return;
        const text = typeof message === 'string' ? message : Buffer.from(message).toString('utf8');
        peer._emitMessage(text);
      },
      close(ws, code, reason) {
        const peer = ws.data && ws.data.peer;
        if (peer) peer._emitClose(code, reason);
      },
    },
  });

  console.log(`Transit Tycoon dev server: http://${shownHost}:${server.port}`);
} else {
  const server = createServer(async (req, res) => {
    try {
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || `${shownHost}:${PORT}`}`);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }
    if (url.pathname.startsWith('/api/rooms/') && req.method === 'GET') {
      const code = url.pathname.slice('/api/rooms/'.length).trim().toUpperCase();
      const summary = roomHub.getRoomSummary(code);
      if (!summary) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: 'Room not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(summary));
      return;
    }
    if (url.pathname === '/telemetry') {
      const dir = join(ROOT, '.host');
      const file = join(dir, 'telemetry.ndjson');
      if (req.method === 'POST') {
        const chunks = [];
        let total = 0;
        for await (const chunk of req) {
          total += chunk.length;
          if (total > 64 * 1024) {
            res.writeHead(413, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Too large');
            return;
          }
          chunks.push(chunk);
        }
        const text = Buffer.concat(chunks).toString('utf8');
        let body;
        try { body = JSON.parse(text); } catch {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Bad JSON');
          return;
        }
        const at = new Date().toISOString();
        const ua = String(req.headers['user-agent'] || '').slice(0, 120);
        mkdirSync(dir, { recursive: true });
        appendFileSync(file, (Array.isArray(body) ? body : [body]).slice(0, 20).map((r) => JSON.stringify({ at, ua, ...r })).join('\n') + '\n');
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      if (req.method === 'GET') {
        const n = Math.min(500, Math.max(1, Number(url.searchParams.get('n')) || 50));
        const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(parseNdjsonLines(lines.slice(-n))));
        return;
      }
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
      return;
    }

    const path = resolvePath(url.pathname);
    if (!path) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    let st;
    try {
      st = statSync(path);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    if (!st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const ext = extname(path).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }

    const data = readFileSync(path);
    if (COMPRESSIBLE.has(ext) && st.size > 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
      res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' });
      res.end(gzippedNode(path, data, etag));
      return;
    }

    res.writeHead(200, headers);
    res.end(data);
    } catch {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      if (!res.writableEnded) {
        res.end('Internal Server Error');
      }
    }
  });

  attachNodeWebSocket(server, {
    path: '/ws',
    maxPayloadBytes: MAX_PAYLOAD_BYTES,
    onConnection(peer) {
      roomHub.addPeer(peer);
    },
  });

  server.listen(PORT, HOST, () => {
    const addr = server.address();
    const boundPort = typeof addr === 'object' && addr ? addr.port : PORT;
    console.log(`Transit Tycoon dev server: http://${shownHost}:${boundPort}`);
  });
}

import { describe, test, expect } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, resolvePath, parseServerConfig, cacheControlFor } from '../server.js';
import { parseBuildArgs } from '../tools/build-web.js';
import { checkDistDir } from '../tools/check-dist.js';
import { normalizeBasePath } from '../vite.config.ts';

const DIST_DIR = resolve(ROOT, 'dist');

/** Spawn `bun server.js` on an ephemeral port and wait until it prints its bound URL. */
function startServerProcess(args = [], envOverrides = {}) {
  return new Promise((resolveStart, rejectStart) => {
    const child = spawn(process.execPath, ['server.js', ...args], {
      cwd: ROOT,
      env: { ...process.env, TT_HOST: '127.0.0.1', PORT: '0', ...envOverrides },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGTERM');
        rejectStart(new Error(`server.js startup timed out.\nstdout: ${stdout}\nstderr: ${stderr}`));
      }
    }, 8000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      const m = stdout.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        resolveStart({
          port: Number(m[1]),
          baseUrl: `http://127.0.0.1:${m[1]}`,
          stop: () => new Promise((done) => {
            if (child.exitCode !== null) return done();
            child.once('exit', () => done());
            child.kill('SIGTERM');
          }),
        });
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        rejectStart(new Error(`server.js exited early (${code}).\nstdout: ${stdout}\nstderr: ${stderr}`));
      }
    });
  });
}

describe('Unified Vite + Bun build & server pipeline', () => {
  test('normalizeBasePath and parseBuildArgs normalize outDir and base path', () => {
    expect(normalizeBasePath(undefined)).toBe('./');
    expect(normalizeBasePath('')).toBe('./');
    expect(normalizeBasePath('/')).toBe('/');
    expect(normalizeBasePath('/transit-tycoon')).toBe('/transit-tycoon/');
    expect(normalizeBasePath('/transit-tycoon/')).toBe('/transit-tycoon/');

    const defaults = parseBuildArgs([], {}, ROOT);
    expect(defaults.outDir).toBe(resolve(ROOT, 'dist'));
    expect(defaults.base).toBe('./');

    const fromEnv = parseBuildArgs([], { TT_OUT_DIR: 'out-env', BASE_PATH: '/play' }, ROOT);
    expect(fromEnv.outDir).toBe(resolve(ROOT, 'out-env'));
    expect(fromEnv.base).toBe('/play/');

    const fromCli = parseBuildArgs(['--out', 'out-cli', '--base=/sub/path'], { TT_OUT_DIR: 'ignored', BASE_PATH: '/ignored' }, ROOT);
    expect(fromCli.outDir).toBe(resolve(ROOT, 'out-cli'));
    expect(fromCli.base).toBe('/sub/path/');
  });

  test('server.js resolvePath resolves valid files and blocks traversal / malformed URIs', () => {
    const customRoot = resolve(ROOT, 'dist');
    expect(resolvePath('/', customRoot)).toBe(join(customRoot, 'index.html'));
    expect(resolvePath('', customRoot)).toBe(join(customRoot, 'index.html'));
    expect(resolvePath('/vite-assets/index-abc12345.js', customRoot)).toBe(join(customRoot, 'vite-assets', 'index-abc12345.js'));

    // Traversal & malformed URI attempts must return null
    expect(resolvePath('/../package.json', customRoot)).toBeNull();
    expect(resolvePath('/../../etc/passwd', customRoot)).toBeNull();
    expect(resolvePath('/%2e%2e/package.json', customRoot)).toBeNull();
    expect(resolvePath('/../dist-evil/secret.txt', customRoot)).toBeNull();
    expect(resolvePath('/%E0%A4%A', customRoot)).toBeNull();
  });

  test('server.js parseServerConfig handles dev default, TT_DIST, --dist, and TT_DIST_DIR', () => {
    expect(parseServerConfig([], {}, ROOT)).toEqual({ distMode: false, serveRoot: ROOT });
    expect(parseServerConfig([], { TT_DIST: '1' }, ROOT)).toEqual({ distMode: true, serveRoot: resolve(ROOT, 'dist') });
    expect(parseServerConfig(['--dist'], {}, ROOT)).toEqual({ distMode: true, serveRoot: resolve(ROOT, 'dist') });
    expect(parseServerConfig([], { TT_DIST_DIR: 'custom-dist' }, ROOT)).toEqual({ distMode: true, serveRoot: resolve(ROOT, 'custom-dist') });
    expect(parseServerConfig(['--dist-dir', 'alt-dist'], {}, ROOT)).toEqual({ distMode: true, serveRoot: resolve(ROOT, 'alt-dist') });
  });

  test('server.js cacheControlFor marks hashed vite-assets immutable in dist mode and no-cache in dev mode', () => {
    expect(cacheControlFor('/vite-assets/index-D6PEFuAX.js', false)).toBe('no-cache');
    expect(cacheControlFor('/assets/opengfx/atlas0.png', false)).toBe('no-cache');

    expect(cacheControlFor('/vite-assets/index-D6PEFuAX.js', true)).toBe('public, max-age=31536000, immutable');
    expect(cacheControlFor('/vite-assets/index-ITJGxWfk.css', true)).toBe('public, max-age=31536000, immutable');
    expect(cacheControlFor('/vite-assets/GpuRenderer-Ci1Axs7a.js', true)).toBe('public, max-age=31536000, immutable');
    expect(cacheControlFor('/vite-assets/GpuRenderer-Ci1Axs7a.js.map', true)).toBe('public, max-age=31536000, immutable');
    expect(cacheControlFor('/js/chunk-ABC123.js', true)).toBe('public, max-age=31536000, immutable');
    expect(cacheControlFor('/assets/opengfx/atlas0.png', true)).toBe('public, max-age=86400');
    expect(cacheControlFor('/index.html', true)).toBe('no-cache');
    expect(cacheControlFor('/assets/opengfx/manifest.json', true)).toBe('no-cache');
  });

  test('check-dist validates the unified Vite dist/ build and rejects broken dist directories', () => {
    expect(existsSync(DIST_DIR)).toBe(true);
    const report = checkDistDir(DIST_DIR);
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.viteAssetCount).toBeGreaterThanOrEqual(8);

    const buildStamp = JSON.parse(readFileSync(join(DIST_DIR, 'build.json'), 'utf8'));
    expect(typeof buildStamp.commit).toBe('string');
    expect(typeof buildStamp.builtAt).toBe('string');
    expect(typeof buildStamp.base).toBe('string');

    // Negative test: missing directory
    const missing = checkDistDir(join(tmpdir(), 'tt-nonexistent-dist-' + Date.now()));
    expect(missing.ok).toBe(false);
    expect(missing.errors[0]).toMatch(/directory not found/i);

    // Negative test: incomplete dist missing GpuRenderer chunk & build.json
    const tmp = mkdtempSync(join(tmpdir(), 'tt-bad-dist-'));
    try {
      mkdirSync(join(tmp, 'vite-assets'), { recursive: true });
      mkdirSync(join(tmp, 'assets/opengfx'), { recursive: true });
      writeFileSync(join(tmp, 'index.html'), '<html><body>no script</body></html>');
      writeFileSync(join(tmp, 'assets/opengfx/manifest.json'), JSON.stringify({ atlases: [{ file: 'atlas0.png' }] }));
      writeFileSync(join(tmp, 'assets/opengfx/atlas0.png'), 'png');
      const bad = checkDistDir(tmp);
      expect(bad.ok).toBe(false);
      expect(bad.errors.some((e) => e.includes('build.json'))).toBe(true);
      expect(bad.errors.some((e) => e.includes('Gpu2DRenderer'))).toBe(true);
      expect(bad.errors.some((e) => e.includes('entry script'))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('server.js --dist serves Vite dist/, immutable vite-assets, /healthz, /api/rooms/*, and /ws', async () => {
    const srv = await startServerProcess(['--dist'], { TT_DIST: '1' });
    try {
      // 1. Index HTML from dist/
      const idxRes = await fetch(`${srv.baseUrl}/`);
      expect(idxRes.status).toBe(200);
      expect(idxRes.headers.get('cache-control')).toBe('no-cache');
      const idxHtml = await idxRes.text();
      expect(idxHtml).toMatch(/vite-assets\/index-[A-Za-z0-9_-]+\.js/);

      // 2. Hashed Vite entry asset has immutable cache header and supports ETag 304
      const entryFile = readdirSync(join(DIST_DIR, 'vite-assets')).find((f) => /^index-[A-Za-z0-9_-]+\.js$/.test(f));
      expect(entryFile).toBeTruthy();
      const assetRes = await fetch(`${srv.baseUrl}/vite-assets/${entryFile}`);
      expect(assetRes.status).toBe(200);
      expect(assetRes.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      const etag = assetRes.headers.get('etag');
      expect(etag).toBeTruthy();
      const res304 = await fetch(`${srv.baseUrl}/vite-assets/${entryFile}`, {
        headers: { 'if-none-match': etag },
      });
      expect(res304.status).toBe(304);

      // 3. /healthz returns build stamp and uptime
      const hzRes = await fetch(`${srv.baseUrl}/healthz`);
      expect(hzRes.status).toBe(200);
      expect(hzRes.headers.get('cache-control')).toBe('no-store');
      const hz = await hzRes.json();
      expect(hz.ok).toBe(true);
      expect(typeof hz.uptimeS).toBe('number');
      expect(hz.build).toBeTruthy();
      expect(typeof hz.build.commit).toBe('string');

      // 4. Multiplayer REST API works in dist mode
      const roomRes = await fetch(`${srv.baseUrl}/api/rooms/NOPE`);
      expect(roomRes.status).toBe(404);
      expect((await roomRes.json()).error).toBe('Room not found');

      // 5. Path traversal returns 403
      const travRes = await fetch(`${srv.baseUrl}/..%2fpackage.json`);
      expect(travRes.status).toBe(403);

      // 6. Multiplayer WebSocket /ws works in dist mode
      const welcome = await new Promise((resolveWs, rejectWs) => {
        const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
        const to = setTimeout(() => { ws.close(); rejectWs(new Error('WS welcome timeout')); }, 3000);
        ws.onmessage = (ev) => {
          clearTimeout(to);
          const msg = JSON.parse(String(ev.data));
          ws.close();
          resolveWs(msg);
        };
        ws.onerror = (err) => {
          clearTimeout(to);
          rejectWs(err);
        };
      });
      expect(welcome.type).toBe('welcome');
      expect(typeof welcome.peerId).toBe('string');
    } finally {
      await srv.stop();
    }
  });

  test('default `bun server.js` remains backwards-compatible (serves raw js/ + /api/rooms/* + /healthz)', async () => {
    const srv = await startServerProcess([], { TT_DIST: '', TT_DIST_DIR: '' });
    try {
      const idxRes = await fetch(`${srv.baseUrl}/`);
      expect(idxRes.status).toBe(200);
      expect(idxRes.headers.get('cache-control')).toBe('no-cache');
      const html = await idxRes.text();
      expect(html).toContain('js/main.js');

      const mainRes = await fetch(`${srv.baseUrl}/js/main.js`);
      expect(mainRes.status).toBe(200);
      expect(mainRes.headers.get('cache-control')).toBe('no-cache');
      expect(mainRes.headers.get('content-type')).toContain('javascript');

      const hzRes = await fetch(`${srv.baseUrl}/healthz`);
      expect(hzRes.status).toBe(200);
      const hz = await hzRes.json();
      expect(hz.ok).toBe(true);

      const roomRes = await fetch(`${srv.baseUrl}/api/rooms/NOPE`);
      expect(roomRes.status).toBe(404);
    } finally {
      await srv.stop();
    }
  });
});

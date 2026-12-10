#!/usr/bin/env bun
/**
 * Render benchmark: real frame time from the game's own rAF loop (includes GPU/compositor work),
 * plus render() CPU time. See docs/ARCHITECTURE.md "Benchmark".
 *
 *   bun tools/bench-render.js [--renderer canvas|gpu] [--url http://localhost:5173/] [--json out.json]
 *                             [--frames 300] [--big] [--scene classic-z0.5,...] [--soft]
 *
 * Launches Chromium (channel 'chromium') with WebGPU/Vulkan flags (real iGPU adapter where present;
 * --soft = default SwiftShader args). No --url: starts `bun server.js` on a free port (canvas only;
 * the gpu renderer needs a Vite url, e.g. `bunx vite --port 5174` or `vite preview`).
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const renderer = String(opt('renderer', 'canvas'));
const FRAMES = Number(opt('frames', 300));
const big = !!opt('big', false);
const soft = !!opt('soft', false);
const jsonOut = opt('json', null);
let url = opt('url', null);

const SCENES = [
  { id: 'classic-z0.5', kind: 'classic', zoom: 0.5, speed: 0 },
  { id: 'classic-z1', kind: 'classic', zoom: 1, speed: 0 },
  { id: 'classic-z2', kind: 'classic', zoom: 2, speed: 0 },
  { id: 'stress_m-z1', kind: 'stress', scenario: 'stress_m', zoom: 1, speed: 1 },
];
if (big) SCENES.push({ id: 'stress_l-z1', kind: 'stress', scenario: 'stress_l', zoom: 1, speed: 1 });
// pan scenes: camera moves `pan` tiles per frame along a serpentine over the whole map (rows `rowGap` tiles apart)
if (big || opt('pan', false)) {
  SCENES.push({ id: 'pan-stress_l', kind: 'stress', scenario: 'stress_l', zoom: 1, speed: 0, pan: 2, rowGap: 80, frames: 300 });
  SCENES.push({ id: 'tour-stress_l', kind: 'stress', scenario: 'stress_l', zoom: 1, speed: 0, pan: 2, rowGap: 80, frames: 1700 });
}
const only = opt('scene', null);
const scenes = typeof only === 'string' ? SCENES.filter((s) => only.split(',').includes(s.id)) : SCENES;

const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
let child = null;
if (!url) {
  const port = await freePort();
  child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  url = 'http://localhost:' + port + '/';
  await new Promise((r) => setTimeout(r, 1500));
}
const sep = url.includes('?') ? '&' : '?';
const pageUrl = url + sep + 'renderer=' + renderer;

const args = soft ? ['--js-flags=--expose-gc'] : ['--js-flags=--expose-gc', '--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--use-vulkan', '--use-angle=vulkan', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'chromium', args });
const out = { date: new Date().toISOString(), renderer, url: pageUrl, frames: FRAMES, viewport: '1600x1000', scenes: [] };

try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.goto(pageUrl, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__app && window.__renderer, null, { timeout: 60000 });
  out.gpu = await page.evaluate(async () => {
    const r = { ctor: window.__renderer.constructor.name, backend: window.__gpuBackend || null, navigatorGpu: !!navigator.gpu };
    if (navigator.gpu) { const a = await navigator.gpu.requestAdapter(); if (a) { const i = a.info || {}; r.adapter = [i.vendor, i.architecture, i.device, i.description].filter(Boolean).join(' '); } }
    const gl = document.createElement('canvas').getContext('webgl2'); const d = gl && gl.getExtension('WEBGL_debug_renderer_info');
    r.angle = d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'n/a';
    return r;
  });
  console.log('GPU:', JSON.stringify(out.gpu));
  if (renderer === 'gpu' && out.gpu.ctor === 'Renderer') console.warn('WARNING: gpu requested but canvas renderer is active (serve through Vite).');

  for (const sc of scenes) {
    const t0 = Date.now();
    const info = await page.evaluate(async (sc) => {
      const app = window.__app, R = window.__renderer;
      const Game = window.__game.constructor;
      const g = sc.kind === 'stress' ? Game.create({ scenario: sc.scenario, seed: 1 }) : Game.create({ seed: 3, width: 256, height: 256 });
      app.setGame(g);
      app.setSpeed(sc.speed);
      const town = g.state.towns.slice().sort((a, b) => b.population - a.population)[0];
      const m = g.state.map;
      const c = sc.kind === 'classic' && town ? { x: town.x, y: town.y } : { x: m.width / 2, y: m.height / 2 };
      R.overlay.timeOfDayOverride = 12;
      R.camera.zoom = sc.zoom;
      R.camera.centerOn(c.x, c.y, 0);
      if (sc.pan) R.camera.centerOn(8, 8, 0);
      return { map: m.width + 'x' + m.height, vehicles: (g.state.vehicles || []).length, centre: c };
    }, sc);
    const createMs = Date.now() - t0;
    const res = await page.evaluate(async ({ frames, pan, rowGap }) => {
      const R = window.__renderer;
      // render() CPU time, measured around the game's own calls
      const cpu = [];
      const orig = R.render;
      R.render = function (...a) { const t = performance.now(); const r = orig.apply(this, a); cpu.push(performance.now() - t); return r; };
      const raf = () => new Promise((r) => requestAnimationFrame(r));
      // initial load: time until every visible chunk is built (placeholder count 0)
      const tl = performance.now(); let loadFrames = 0;
      while (loadFrames < 3000) { await raf(); loadFrames++; const s = R.worldStats; if (!s || (s.pending === 0 && s.visible > 0)) break; }
      const loadMs = performance.now() - tl;
      for (let i = 0; i < 40; i++) await raf(); // warm-up: chunk caches fill
      cpu.length = 0;
      const pend = [];
      const W = R.game ? R.game.state.map.width : 256;
      window.__gpuTimes = []; // GpuRenderer pushes {overlay, update, submit, world, calls, triangles} per frame
      const ts = [];
      for (let i = 0; i < frames + 1; i++) {
        if (pan) { // serpentine: x sweeps 8..W-8 at `pan` tiles/frame, then y += rowGap
          const span = W - 16, per = Math.ceil(span / pan), row = Math.floor(i / per), k = i % per;
          const x = 8 + (row % 2 ? span - k * pan : k * pan), y = Math.min(W - 8, 8 + row * rowGap);
          R.camera.centerOn(Math.max(8, Math.min(W - 8, x)), y, 0);
        }
        ts.push(await raf());
        const s = R.worldStats; if (s) pend.push(s.pending);
      }
      R.render = orig;
      let heap = null, gpuBytes = 0, geoms = 0;
      if (window.gc) { window.gc(); window.gc(); }
      if (performance.memory) heap = +(performance.memory.usedJSHeapSize / 1048576).toFixed(1);
      if (R.scene) { const seen = new Set(); R.scene.traverse((o) => { const g = o.geometry; if (g && !seen.has(g)) { seen.add(g); geoms++; for (const a of Object.values(g.attributes)) gpuBytes += a.array ? a.array.byteLength : 0; } if (o.instanceMatrix) gpuBytes += o.instanceMatrix.array.byteLength + (o.instanceColor ? o.instanceColor.array.byteLength : 0); }); }
      const dts = []; for (let i = 1; i < ts.length; i++) dts.push(ts[i] - ts[i - 1]);
      const gt = window.__gpuTimes; window.__gpuTimes = null;
      return { loadMs, loadFrames, heap, gpuBytes, geoms, pend, dts, cpu, gt, stats: R.worldStats ? { ...R.worldStats } : null };
    }, { frames: sc.frames || FRAMES, pan: sc.pan || 0, rowGap: sc.rowGap || 0 });
    // retained JS heap after a forced full GC (CDP; performance.memory is not collected promptly and overstates by 10x)
    try {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage');
      res.heapGc = +((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576).toFixed(1);
      await cdp.detach();
    } catch { res.heapGc = null; }
    const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); };
    const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
    const row = {
      id: sc.id, ...info, createMs,
      frame_ms: { p50: q(res.dts, 0.5), p90: q(res.dts, 0.9), p99: q(res.dts, 0.99), mean: +mean(res.dts).toFixed(2) },
      fps_mean: +(1000 / mean(res.dts)).toFixed(1), fps_p50: +(1000 / q(res.dts, 0.5)).toFixed(1),
      load_ms: Math.round(res.loadMs), load_frames: res.loadFrames, heap_mb: res.heapGc ?? res.heap, heap_mb_uncollected: res.heap, gpu_buffer_mb: +(res.gpuBytes / 1048576).toFixed(1), geometries: res.geoms,
      placeholder_frames: res.pend.filter((x) => x > 0).length, placeholder_chunks_max: Math.max(0, ...res.pend),
      render_cpu_ms: { n: res.cpu.length, mean: +mean(res.cpu).toFixed(2), p50: q(res.cpu, 0.5), p90: q(res.cpu, 0.9), p99: q(res.cpu, 0.99) },
    };
    if (res.gt && res.gt.length) { // gpu mode: split of render() = overlay canvas pass + world (chunk update + vehicle buffers + draw submit)
      const col = (k) => res.gt.map((g) => g[k]);
      row.gpu_ms = { overlay_p50: q(col('overlay'), 0.5), update_p50: q(col('update'), 0.5), submit_p50: q(col('submit'), 0.5), world_p50: q(col('world'), 0.5), world_p90: q(col('world'), 0.9), world_p99: q(col('world'), 0.99), draw_calls_est: res.gt[res.gt.length - 1].calls, stats: res.stats };
    }
    out.scenes.push(row);
    console.log(JSON.stringify(row));
  }
} finally {
  await browser.close();
  if (child) child.kill();
}
if (jsonOut && jsonOut !== true) { mkdirSync(dirname(resolve(jsonOut)), { recursive: true }); writeFileSync(resolve(jsonOut), JSON.stringify(out, null, 2)); console.log('wrote', jsonOut); }

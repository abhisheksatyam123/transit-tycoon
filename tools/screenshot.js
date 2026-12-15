#!/usr/bin/env bun
/**
 * Headless screenshot harness (Playwright Chromium). See docs/ARCHITECTURE.md "Screenshots".
 *
 *   bun tools/screenshot.js [scene ...] [--out dir]                render scenes to PNG (default: all)
 *   bun tools/screenshot.js [scene ...] --renderer canvas|gpu --url http://localhost:5174 [--query gpuBackend=webgl2] [--out dir]   (via a Vite url; WebGPU flags)
 *   ... --time <hour> (repeatable)   pin the time of day (default 12); file gets a -h<hour> suffix
 *   ... --zoom <z>   override the scene camera zoom (file gets a -z<z> suffix)
 *   bun tools/screenshot.js --compare <dirA> <dirB> [--diff dir]   pixel-diff same-named PNGs
 *
 * Server: reuses http://localhost:$PORT when PORT is set and already answering; otherwise starts
 * `bun server.js` on a free port and stops it on exit. Each scene runs in a fresh browser context
 * (no localStorage, so no autosave) and drives the real game API via window.__app / window.__renderer.
 * Determinism: fixed seeds, simulation paused (app.setSpeed(0)), time of day pinned to noon
 * (renderer.overlay.timeOfDayOverride = 12), fixed zoom, fixed 1600x1000 viewport at DPR 1.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = join(ROOT, 'tasks/2026-12-10-progression-registry/artifacts/shots');
const VIEW = { width: 1600, height: 1000 };

// In-page scene builders: serialised with Function#toString and run via page.evaluate, so this
// function must be self-contained (no closure over node-side variables). Returns a JSON-able report.
/* eslint-disable no-undef */
async function sceneInPage(name) {
  const app = window.__app;
  const R = window.__renderer;
  const { Game } = await import('/js/simulation/game.js');
  const { getTile } = await import('/js/simulation/map.js');
  app.setSpeed(0);
  const log = [];
  const ok = (label, r) => { log.push(label + ': ' + (r && r.ok === false ? 'FAIL ' + (r.error || '') : 'ok')); return r; };
  const land = (t) => !!t && t.terrain !== 'water' && !t.building && !t.road && !t.rail;
  const water = (t) => !!t && t.terrain === 'water';
  // first horizontal run of len tiles at row y (y >= sy, rows not within 3 of avoidRows) where pred holds
  const runH = (g, len, pred, sx, sy, avoidRows) => {
    const m = g.state.map;
    for (let y = sy; y < m.height - 1; y++) {
      if ((avoidRows || []).some((r) => Math.abs(r - y) < 3)) continue;
      for (let x = sx; x + len <= m.width; x++) {
        let good = true;
        for (let i = 0; i < len && good; i++) good = pred(getTile(m, x + i, y));
        if (good) return { x: x, y: y };
      }
    }
    return null;
  };
  const frame = (g, pts, zoom) => {
    const n = pts.length || 1;
    const c = { x: pts.reduce((a, p) => a + p.x, 0) / n, y: pts.reduce((a, p) => a + p.y, 0) / n };
    R.overlay.timeOfDayOverride = 12;
    R.camera.zoom = zoom;
    R.camera.centerOn(c.x, c.y, 0);
    return { centre: c, zoom: zoom };
  };
  const nationStart = (g) => {
    const st = g.state.nation && g.state.nation.startTile;
    return st ? { x: st.x, y: st.y } : { x: Math.floor(g.state.map.width / 2), y: Math.floor(g.state.map.height / 2) };
  };

  let g;
  let pts = [];
  let zoom = 1;
  switch (name) {
    case 'stone-age': {
      g = Game.create({ seed: 4242, width: 96, height: 96, nationMode: true, frontier: true });
      app.setGame(g);
      const s = nationStart(g);
      const run = runH(g, 12, land, Math.max(0, s.x - 6), Math.max(0, s.y - 3), []);
      if (!run) throw new Error('stone-age: no 12-tile land run near start');
      const x0 = run.x, x1 = run.x + 11, y = run.y;
      ok('dirt road', g.buildRoad(x0, y, x1, y, { roadType: 'street' }));
      let depot = null;
      for (const dir of [1, 2, 4, 8]) {
        const r = g.buildDepot(x0 - 1, y, 'road', dir, {});
        if (r && r.ok !== false) { depot = r; break; }
      }
      log.push('depot: ' + (depot ? 'ok' : 'FAIL (no valid direction)'));
      if (depot) {
        const depotId = depot.id != null ? depot.id : (g.state.depots[g.state.depots.length - 1] || {}).id;
        g.state.nation.unlocked = Array.from(new Set([].concat(g.state.nation.unlocked || [], ['foraging_stone'])));
        ok('bullock cart', g.buyVehicle(depotId, { modelId: 'bullock_cart' }));
        ok('pack mule', g.buyVehicle(depotId, { modelId: 'pack_mule' }));
      }
      pts = [{ x: (x0 + x1) / 2, y: y }];
      zoom = 1.8;
      break;
    }
    case 'road-surfaces': {
      g = Game.create({ seed: 7, width: 96, height: 96, nationMode: true, frontier: true });
      app.setGame(g);
      const s = nationStart(g);
      let found = null;
      for (let y = Math.max(0, s.y - 8); y < s.y + 8 && !found; y++) {
        const a = runH(g, 14, land, Math.max(0, s.x - 10), y, []);
        if (a && a.y === y && runH(g, 14, land, a.x, y + 3, []) && runH(g, 14, land, a.x, y + 6, [])) {
          const b = runH(g, 14, land, a.x, y + 3, []);
          const c = runH(g, 14, land, a.x, y + 6, []);
          if (b.x === a.x && b.y === y + 3 && c.x === a.x && c.y === y + 6) found = a;
        }
      }
      if (!found) throw new Error('road-surfaces: no 3 parallel land rows');
      const x = found.x, y = found.y, x1 = x + 13;
      ok('dirt road (no tech)', g.buildRoad(x, y, x1, y, { roadType: 'street' }));
      g.state.nation.unlocked.push('masonry_roads');
      ok('cobble road (masonry_roads)', g.buildRoad(x, y + 3, x1, y + 3, { roadType: 'street' }));
      g.state.nation.unlocked.push('internal_combustion');
      ok('asphalt road (internal_combustion)', g.buildRoad(x, y + 6, x1, y + 6, { roadType: 'street' }));
      const surf = (yy) => { const t = getTile(g.state.map, x + 6, yy); return t && t.roadSurface; };
      log.push('surfaces at x+6: dirt row=' + surf(y) + ' cobble row=' + surf(y + 3) + ' asphalt row=' + surf(y + 6));
      pts = [{ x: x + 6.5, y: y + 3 }];
      zoom = 2.2;
      break;
    }
    case 'bridges': {
      g = Game.create({ seed: 11, width: 128, height: 128, startYear: 2010, mapgen: { rivers: 'flowing' } }); // 2010: every bridge type introduced
      app.setGame(g);
      const used = [];
      const plan = [
        { id: 'wooden', kind: 'road', minLen: 1, maxLen: 8 },
        { id: 'concrete', kind: 'road', minLen: 1, maxLen: 2 },
        { id: 'girder_steel', kind: 'road', minLen: 1, maxLen: 5 },
        { id: 'suspension_steel', kind: 'road', minLen: 3, maxLen: 12 },
        { id: 'tubular_steel', kind: 'road', minLen: 2, maxLen: 12 },
        { id: 'boulevard', kind: 'road', minLen: 1, maxLen: 8, roadType: 'boulevard' },
        { id: 'rail', kind: 'rail', minLen: 1, maxLen: 8 },
      ];
      // water run of length L between land tiles: bridge endpoints sit on the land either side
      const findSpan = (p) => {
        const m = g.state.map;
        for (let y = 2; y < m.height - 2; y++) {
          if (used.some((r) => Math.abs(r - y) < 4)) continue;
          for (let x = 1; x < m.width - 1; x++) {
            if (!land(getTile(m, x - 1, y))) continue;
            let L = 0;
            while (x + L < m.width && water(getTile(m, x + L, y))) L++;
            if (L >= p.minLen && L <= p.maxLen && x + L < m.width && land(getTile(m, x + L, y))) return { x0: x - 1, x1: x + L, y: y };
          }
        }
        return null;
      };
      for (const p of plan) {
        const sp = findSpan(p);
        if (!sp) { log.push(p.id + ': FAIL no water span'); continue; }
        used.push(sp.y);
        let r;
        if (p.kind === 'rail') r = g.buildLandBridge(sp.x0, sp.y, sp.x1, sp.y, {});
        else if (p.roadType) r = g.buildRoadBridge(sp.x0, sp.y, sp.x1, sp.y, { roadType: p.roadType, lanes: 6 });
        else r = g.buildRoadBridge(sp.x0, sp.y, sp.x1, sp.y, { bridgeType: p.id });
        ok(p.id + ' bridge', r);
        pts.push({ x: (sp.x0 + sp.x1) / 2, y: sp.y });
      }
      zoom = 1.2;
      break;
    }
    case 'vehicles': case 'vehicles-road': case 'vehicles-ship': case 'vehicles-air': case 'vehicles-animals': {
      // vehicle fleet (trains, buses, trucks, ships, aircraft); advance a few days so they move, then frame one kind
      if (name === 'vehicles-animals') {
        g = Game.create({ seed: 4242, width: 96, height: 96, nationMode: true, frontier: true });
        app.setGame(g);
        const s0 = nationStart(g);
        const run = runH(g, 12, land, Math.max(0, s0.x - 6), Math.max(0, s0.y - 3), []);
        if (!run) throw new Error('vehicles-animals: no land run');
        ok('road', g.buildRoad(run.x, run.y, run.x + 11, run.y, { roadType: 'street' }));
        let depot = null;
        for (const dir of [2, 1, 4, 8]) { const r = g.buildDepot(run.x - 1, run.y, 'road', dir, {}); if (r && r.ok !== false) { depot = r; break; } }
        if (depot) {
          const id = depot.id != null ? depot.id : (g.state.depots[g.state.depots.length - 1] || {}).id;
          g.state.nation.unlocked = Array.from(new Set([].concat(g.state.nation.unlocked || [], ['foraging_stone', 'bronze_smelting'])));
          // two road stops on the run + orders, so the carts leave the depot and drive between them
          ok('stopA', g.buildRoadStop(run.x + 2, run.y, 'bus'));
          ok('stopB', g.buildRoadStop(run.x + 9, run.y, 'bus'));
          ok('stopC', g.buildRoadStop(run.x + 3, run.y, 'truck'));
          ok('stopD', g.buildRoadStop(run.x + 8, run.y, 'truck'));
          const stAt = (x) => g.state.stations.find((st) => st.tiles.some((t) => t.x === x && t.y === run.y));
          for (const m of ['bullock_cart', 'pack_mule', 'horse_cart']) {
            const cargoStop = m !== 'horse_cart';
            const sa = stAt(run.x + (cargoStop ? 3 : 2)), sb = stAt(run.x + (cargoStop ? 8 : 9));
            const r = ok(m, g.buyVehicle(id, { modelId: m }));
            if (r && r.vehicle && sa && sb) {
              ok(m + ' orders', g.setOrders(r.vehicle.id, [{ stationId: sa.id, full: false }, { stationId: sb.id, full: false }]));
              ok(m + ' start', g.startVehicle(r.vehicle.id));
              if (g.stepDays) g.stepDays(1);
            }
          }
        }
        // animals leave the depot one at a time and crawl: ~6 days until the third cart is out of the depot (was 4: horse cart still 'depot')
        if (g.stepDays) g.stepDays(14);
        log.push('animal states: ' + g.state.vehicles.map((v) => v.modelId + ':' + v.state + '@' + v.tx + ',' + v.ty).join(' '));
        pts = [{ x: run.x + 5, y: run.y }]; zoom = 3;
        break;
      }
      if (name === 'vehicles-ship' || name === 'vehicles-air') {
        // synthetic display-only vehicles (sim is paused): ships on a water run, aircraft over land at several altitudes
        g = Game.create({ seed: 3, width: 128, height: 128 });
        app.setGame(g);
        const air = name === 'vehicles-air';
        const run = runH(g, 9, air ? land : water, 2, 2, []);
        if (!run) throw new Error(name + ': no run');
        const mk = (id, kind, modelId, x, y, extra) => Object.assign({ id: 900000 + id, kind, modelId, state: 'running', tx: x, ty: y, path: [{ x: x, y: y }, { x: x + 1, y: y }], pathIndex: 0, progress: 0.5, history: [{ x: x, y: y }, { x: x - 1, y: y }], load: { amount: 0 }, capacity: 10, wagons: 0, speed: 0.1, cargoId: 'PASS', ownerId: null }, extra || {});
        const models = air ? ['ac_li2', 'ac_a320', 'ac_b777', 'ac_tricario', 'air_evtol_taxi'] : ['ship_ferry', 'ship_cargo', 'ship_oiltanker', 'ship_hydrofoil'];
        models.forEach((m, i) => g.state.vehicles.push(mk(i, air ? 'aircraft' : 'ship', m, run.x + 1 + i * (air ? 1.6 : 2), run.y, air ? { alt: [0, 0.4, 1, 0.6, 0.2][i] } : {})));
        log.push('synthetic ' + models.join(','));
        pts = [{ x: run.x + 4, y: run.y }]; zoom = 4;
        break;
      }
      g = Game.create({ scenario: 'human_history_10k', seed: 1 });
      app.setGame(g);
      if (g.stepDays) g.stepDays(3);
      const want = name === 'vehicles' ? 'train' : name === 'vehicles-road' ? 'road' : name === 'vehicles-ship' ? 'ship' : 'aircraft';
      const cand = g.state.vehicles.filter((v) => v.kind === want && v.state !== 'depot' && (want !== 'train' || v.wagons > 2));
      if (!cand.length) throw new Error(name + ': no vehicle of kind ' + want);
      const v = cand[Math.floor(cand.length / 3)];
      log.push('vehicle ' + v.id + ' ' + v.modelId + ' at ' + v.tx + ',' + v.ty);
      pts = [{ x: v.tx, y: v.ty }]; zoom = 5;
      break;
    }
    case 'curves': {
      // curved + diagonal roads and rails (shapes.js routes, Circle/Curve ellipses stored on the road tiles) and a signalled straight line
      g = Game.create({ seed: 5, width: 128, height: 128 });
      app.setGame(g);
      const { routeFor, diagPath, arcPath } = await import('/js/simulation/shapes.js');
      const m = g.state.map, BW = 28, BH = 27;
      let box = null;
      for (let r = 0; r < 40 && !box; r++) for (let dy = -r; dy <= r && !box; dy++) for (let dx = -r; dx <= r && !box; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const bx = 50 + dx * 2, by = 50 + dy * 2;
        if (bx < 1 || by < 1 || bx + BW >= m.width || by + BH >= m.height) continue;
        let good = true;
        for (let y = by; y < by + BH && good; y++) for (let x = bx; x < bx + BW && good; x++) good = land(getTile(m, x, y));
        if (good) box = { x: bx, y: by };
      }
      if (!box) throw new Error('curves: no free land box');
      const X = box.x, Y = box.y;
      const cur = routeFor('curve', X + 1, Y + 1, X + 10, Y + 9);
      ok('curve road', g.buildRoadPath(cur.path, { roadType: 'street', shape: cur.geom }));
      ok('diagonal road', g.buildRoadPath(diagPath(X + 13, Y + 1, X + 22, Y + 10), { roadType: 'street' }));
      ok('diagonal rail', g.buildRailPath(diagPath(X + 1, Y + 14, X + 10, Y + 23), {}));
      ok('curve rail', g.buildRailPath(arcPath(X + 13, Y + 14, X + 22, Y + 23), {}));
      const sig = [];
      for (let x = X + 1; x <= X + 26; x++) sig.push({ x: x, y: Y + 25 });
      ok('straight rail', g.buildRailPath(sig, {}));
      ok('signals', g.buildSignalRun(sig, { spacing: 3 }));
      pts = [{ x: X + 14, y: Y + 13 }];
      zoom = 1.5;
      break;
    }
    case 'town': {
      g = Game.create({ seed: 3, width: 128, height: 128 });
      app.setGame(g);
      const towns = g.state.towns.slice().sort((a, b) => (b.population || 0) - (a.population || 0));
      const t = towns[0];
      if (!t) throw new Error('town: no towns generated');
      log.push('largest town: ' + t.name + ' pop ' + t.population + ' at ' + t.x + ',' + t.y);
      pts = [{ x: t.x, y: t.y }];
      zoom = 1;
      break;
    }
    default:
      throw new Error('unknown scene ' + name);
  }
  return Object.assign({ log: log }, frame(g, pts, zoom), { seed: g.state.seed, tick: g.state.tick });
}
/* eslint-enable no-undef */

export const SCENES = ['stone-age', 'road-surfaces', 'bridges', 'town', 'vehicles', 'vehicles-road', 'vehicles-ship', 'vehicles-air', 'vehicles-animals', 'curves'];

function freePort() {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.on('error', rej);
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => res(p)); });
  });
}
async function answering(url) {
  try { return (await fetch(url, { signal: AbortSignal.timeout(1000) })).ok; } catch (e) { return false; }
}
async function startServer() {
  if (process.env.PORT && (await answering('http://localhost:' + process.env.PORT + '/'))) {
    return { base: 'http://localhost:' + process.env.PORT, stop() {} };
  }
  const port = process.env.PORT ? Number(process.env.PORT) : await freePort();
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(port) }), stdio: ['ignore', 'ignore', 'pipe'] });
  for (let i = 0; i < 100; i++) {
    if (await answering('http://localhost:' + port + '/')) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return { base: 'http://localhost:' + port, stop() { child.kill(); } };
}

async function shoot(browser, base, scene, outDir, query, hour = null, zoomOpt = null) {
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  try {
    await page.goto(base + '/' + (query ? '?' + query : ''), { waitUntil: 'load' });
    await page.waitForFunction(() => window.__app && window.__renderer, null, { timeout: 30000 });
    if (query && query.includes('renderer=gpu')) await page.waitForFunction(() => window.__gpuBackend, null, { timeout: 30000 });
    const info = await page.evaluate(sceneInPage, scene);
    if (query && query.includes('noveh=1')) await page.evaluate(() => { const r = window.__renderer; if (r.setVehiclesVisible) r.setVehiclesVisible(false); });
    if (hour !== null) await page.evaluate((h) => { window.__renderer.overlay.timeOfDayOverride = h; }, hour);
    if (zoomOpt !== null) await page.evaluate((z) => { window.__renderer.camera.zoom = z; }, zoomOpt);
    // let the renderer draw the new scene and sprite/image loads settle
    await page.evaluate(() => new Promise((res) => { let n = 0; const tick = () => { if (++n >= 6) res(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); }));
    await page.waitForTimeout(1500);
    const file = join(outDir, scene + (hour !== null ? '-h' + hour : '') + (zoomOpt !== null ? '-z' + zoomOpt : '') + '.png');
    await page.screenshot({ path: file, fullPage: false });
    // pixel probes at tileCenterScreen of a visible road tile, house tile and forest tile (proves GPU content lands on the canvas projection)
    info.probes = await page.evaluate(() => {
      const R = window.__renderer, m = R.game.state.map, cam = R.camera, out = {};
      const want = { road: (t) => t.road && !t.building, house: (t) => t.building && t.building.type === 'house', forest: (t) => t.terrain === 'forest' && !t.road && !t.building, water: (t) => t.terrain === 'water', grass: (t) => t.terrain === 'grass' && !t.road && !t.building && !t.trees, desert: (t) => t.terrain === 'desert' && !t.road && !t.building, snow: (t) => t.terrain === 'snow' && !t.road && !t.building };
      const cx = cam.centerTile();
      for (const [k, f] of Object.entries(want)) {
        let best = null, bd = 1e9;
        for (let y = Math.max(0, cx.y - 14); y < Math.min(m.height, cx.y + 14); y++) for (let x = Math.max(0, cx.x - 14); x < Math.min(m.width, cx.x + 14); x++) {
          const t = m.tiles[y * m.width + x]; if (!f(t)) continue;
          const d = Math.abs(x - cx.x) + Math.abs(y - cx.y); if (d < bd) { bd = d; best = { x, y }; }
        }
        if (best) { const p = R.tileCenterScreen(best.x, best.y); const sc = cam.worldToScreen(p.x, p.y); const cr = R.canvas.getBoundingClientRect(); out[k] = { tile: best, px: Math.round(sc.x + cr.left), py: Math.round(sc.y + cr.top) }; }
      }
      return out;
    });
    // vehicle probes: viewport position of vehicle picking records (R.segScreen), pickVehicle round trip, local luma spread
    info.vprobes = await page.evaluate(() => {
      const R = window.__renderer, cr = R.canvas.getBoundingClientRect(), out = [];
      const seen = new Set();
      for (const r of R.segScreen) {
        if (seen.has(r.id) || r.x < 40 || r.y < 40 || r.x > cr.width - 40 || r.y > cr.height - 40) continue;
        seen.add(r.id);
        out.push({ id: r.id, px: Math.round(r.x + cr.left), py: Math.round(r.y + cr.top), pick: R.pickVehicle(r.x, r.y) });
        if (out.length >= 6) break;
      }
      return out;
    });
    // mean colour of many forest tile centres (a single pixel probe is noise): the tree-colour parity metric
    info.forestPx = await page.evaluate(() => {
      const R = window.__renderer, m = R.game.state.map, cam = R.camera, cr = R.canvas.getBoundingClientRect(), out = [];
      const c = cam.centerTile();
      for (let y = Math.max(0, c.y - 24); y < Math.min(m.height, c.y + 24); y += 2) for (let x = Math.max(0, c.x - 24); x < Math.min(m.width, c.x + 24); x += 2) {
        const t = m.tiles[y * m.width + x];
        if (t.terrain !== 'forest' || t.road || t.rail || t.building) continue;
        const p = R.tileCenterScreen(x, y), sc = cam.worldToScreen(p.x, p.y), px = Math.round(sc.x + cr.left), py = Math.round(sc.y + cr.top);
        if (px > 30 && py > 30 && px < cr.width - 30 && py < cr.height - 30) out.push({ x: px, y: py });
      }
      return out.slice(0, 60);
    });
    info.fleet = await page.evaluate(() => { const R = window.__renderer; return R.vehicleStats ? JSON.parse(JSON.stringify(R.vehicleStats)) : null; });
    // live signal lamps (gpu): pool stats + count of lamp-coloured pixels around each visible signal
    info.signals = await page.evaluate(() => {
      const R = window.__renderer, m = R.game.state.map, cam = R.camera, cr = R.canvas.getBoundingClientRect(), out = [];
      for (let i = 0; i < m.tiles.length && out.length < 8; i++) {
        const t = m.tiles[i]; if (!t.signal) continue;
        const x = i % m.width, y = (i / m.width) | 0, p = R.tileCenterScreen(x, y), sc = cam.worldToScreen(p.x, p.y), px = Math.round(sc.x + cr.left), py = Math.round(sc.y + cr.top);
        if (px > 30 && py > 30 && px < cr.width - 30 && py < cr.height - 30) out.push({ x, y, px, py, aspect: null });
      }
      const l = R.lamps;
      return { list: out, lamps: l ? { ...l.stats, version: l.version } : null };
    });
    const png = readPng(file);
    for (const sg of info.signals.list) {
      let red = 0, green = 0;
      for (let dy = -22; dy <= 22; dy++) for (let dx = -22; dx <= 22; dx++) { const i = ((sg.py + dy) * png.width + sg.px + dx) * 4, r = png.data[i], g = png.data[i + 1], b = png.data[i + 2]; if (r > 200 && g < 110 && b < 110) red++; else if (g > 190 && r < 130 && b < 130 && g - r > 70) green++; }
      sg.red = red; sg.green = green;
    }
    if (info.forestPx.length) {
      let r = 0, g = 0, b = 0, n = 0;
      for (const f of info.forestPx) for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) { const i = ((f.y + dy) * png.width + f.x + dx) * 4; r += png.data[i]; g += png.data[i + 1]; b += png.data[i + 2]; n++; }
      info.forestMean = [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
      info.forestN = info.forestPx.length;
    }
    for (const vp of info.vprobes) {
      let s1 = 0, s2 = 0, n = 0;
      for (let dy = -16; dy <= 16; dy++) for (let dx = -16; dx <= 16; dx++) { // wide enough for the small animal models (the pick point is the canvas sprite centre)
        const x = Math.max(0, Math.min(png.width - 1, vp.px + dx)), y = Math.max(0, Math.min(png.height - 1, vp.py + dy)), i = (y * png.width + x) * 4;
        const l = 0.299 * png.data[i] + 0.587 * png.data[i + 1] + 0.114 * png.data[i + 2]; s1 += l; s2 += l * l; n++;
      }
      vp.spread = Math.round(Math.sqrt(Math.max(0, s2 / n - (s1 / n) * (s1 / n))) * 10) / 10;
    }
    for (const pr of Object.values(info.probes)) {
      const px = (c) => { const i = (Math.max(0, Math.min(png.height - 1, pr.py)) * png.width + Math.max(0, Math.min(png.width - 1, pr.px + c))) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]]; };
      pr.rgb = px(0);
    }
    return { file: file, info: info, errors: errors };
  } finally {
    await ctx.close();
  }
}

function readPng(path) { return PNG.sync.read(readFileSync(path)); }

/** Stddev of luma over the image (0 = blank). */
export function lumaStddev(png) {
  let s = 0;
  let s2 = 0;
  const n = png.width * png.height;
  for (let i = 0; i < png.data.length; i += 4) {
    const l = 0.299 * png.data[i] + 0.587 * png.data[i + 1] + 0.114 * png.data[i + 2];
    s += l; s2 += l * l;
  }
  const m = s / n;
  return Math.sqrt(Math.max(0, s2 / n - m * m));
}

/** Pixel-diff same-named PNGs in dirA/dirB; writes diff PNGs to diffDir. */
export function compareDirs(dirA, dirB, diffDir) {
  mkdirSync(diffDir, { recursive: true });
  const names = readdirSync(dirA).filter((f) => f.endsWith('.png') && existsSync(join(dirB, f)));
  const rows = [];
  for (const f of names) {
    const a = readPng(join(dirA, f));
    const b = readPng(join(dirB, f));
    if (a.width !== b.width || a.height !== b.height) { rows.push({ f: f, note: 'size ' + a.width + 'x' + a.height + ' vs ' + b.width + 'x' + b.height }); continue; }
    const diff = new PNG({ width: a.width, height: a.height });
    const n = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1 });
    writeFileSync(join(diffDir, f), PNG.sync.write(diff));
    rows.push({ f: f, pct: (100 * n) / (a.width * a.height) });
  }
  return rows;
}

function parseArgs(argv) {
  const o = { scenes: [], out: DEFAULT_OUT, compare: null, diff: null, renderer: null, url: null, flags: [], hours: [], zoom: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') o.out = resolve(argv[++i]);
    else if (a === '--diff') o.diff = resolve(argv[++i]);
    else if (a === '--renderer') o.renderer = argv[++i]; // canvas|gpu (with --url: a Vite url; webgpu launch flags)
    else if (a === '--url') o.url = argv[++i].replace(/\/$/, '');
    else if (a === '--query') o.flags.push(argv[++i]); // extra url query, e.g. gpuBackend=webgl2
    else if (a === '--zoom') o.zoom = Number(argv[++i]); // override the scene zoom; file gets a -z<zoom> suffix
    else if (a === '--time') o.hours.push(Number(argv[++i])); // time of day (hours, repeatable); default noon
    else if (a === '--compare') o.compare = [resolve(argv[++i]), resolve(argv[++i])];
    else o.scenes.push(a);
  }
  return o;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.compare) {
    const diffDir = o.diff || join(o.compare[1], '..', 'diff');
    for (const r of compareDirs(o.compare[0], o.compare[1], diffDir)) {
      console.log(r.note ? r.f + ': ' + r.note : r.f + ': ' + r.pct.toFixed(3) + '% pixels changed');
    }
    console.log('diff PNGs in ' + diffDir);
    return;
  }
  const scenes = o.scenes.length ? o.scenes : SCENES;
  for (const s of scenes) if (!SCENES.includes(s)) throw new Error('unknown scene "' + s + '" (known: ' + SCENES.join(', ') + ')');
  mkdirSync(o.out, { recursive: true });
  const server = o.url ? { base: o.url, stop() {} } : await startServer();
  const gpuLaunch = o.url || o.renderer;
  const browser = gpuLaunch
    ? await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--use-vulkan', '--use-angle=vulkan', '--ignore-gpu-blocklist'] })
    : await chromium.launch({ headless: true });
  const query = [o.renderer ? 'renderer=' + o.renderer : '', ...o.flags].filter(Boolean).join('&');
  try {
    for (const s of scenes) for (const hr of (o.hours.length ? o.hours : [null])) {
      const r = await shoot(browser, server.base, s, o.out, query, hr, o.zoom);
      const sd = lumaStddev(readPng(r.file));
      console.log('[' + s + '] ' + r.file + ' stddev=' + sd.toFixed(1) + ' centre=(' + r.info.centre.x.toFixed(1) + ',' + r.info.centre.y.toFixed(1) + ') zoom=' + r.info.zoom);
      if (r.info.signals && r.info.signals.list.length) console.log('   signals ' + JSON.stringify(r.info.signals.lamps) + ' ' + r.info.signals.list.map((q) => q.x + ',' + q.y + ' red' + q.red + ' green' + q.green).join(' | '));
      if (r.info.fleet) console.log('   fleet ' + JSON.stringify(r.info.fleet));
      if (r.info.forestMean) console.log('   forest mean (' + r.info.forestN + ' tiles) rgb ' + r.info.forestMean.join(','));
      for (const [k, v] of Object.entries(r.info.probes || {})) console.log('   probe ' + k + ' tile ' + v.tile.x + ',' + v.tile.y + ' px ' + v.px + ',' + v.py + ' rgb ' + v.rgb.join(','));
      for (const v of r.info.vprobes || []) console.log('   vprobe id ' + v.id + ' px ' + v.px + ',' + v.py + ' pick ' + v.pick + (v.pick === v.id ? ' OK' : ' MISS') + ' spread ' + v.spread);
      for (const l of r.info.log) console.log('   ' + l);
      for (const e of r.errors.slice(0, 5)) console.log('   ! ' + e);
    }
  } finally {
    await browser.close();
    server.stop();
  }
}

if (import.meta.main) main().catch((e) => { console.error(e); process.exit(1); });

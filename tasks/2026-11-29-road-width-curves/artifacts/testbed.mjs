// Road test bed. Run from ~/tmp/e2e: bun testbed.mjs <outPrefix> [baseUrl]
// Fixed-seed 96x96 game; flattens a 34x34 area and lays: straights with 1..6 lanes, L-turns, junctions
// (2x4 cross, 6x2 T), a staircase diagonal, a lane-count change mid-road, and a circle (shape tool).
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || 'tb';
const base = process.argv[3] || 'http://localhost:5199/';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app && window.__renderer, null, { timeout: 120000 });
await page.evaluate(() => window.__app.newGame({ seed: 4242, width: 96, height: 96 }));
await page.waitForFunction(() => window.__game && window.__game.state.seed === 4242, null, { timeout: 120000 });
const info = await page.evaluate(() => {
  const app = window.__app; app.setSpeed?.(0);
  for (const el of document.querySelectorAll('div')) if (el.children.length && /^Quick Start/.test(el.textContent || '') && el.getBoundingClientRect().width < 400 && el.getBoundingClientRect().width > 150) { el.style.display = 'none'; break; }
  const g = window.__game, s = g.state, m = s.map, W = m.width;
  s.company.money = 1e9;
  const ox = 30, oy = 30, N = 34;
  for (let y = oy - 2; y < oy + N + 2; y++) for (let x = ox - 2; x < ox + N + 2; x++) {
    const t = m.tiles[y * W + x];
    for (const k of Object.keys(t)) if (!['terrain', 'height', 'rail', 'road', 'building', 'owner'].includes(k)) delete t[k];
    t.terrain = 'grass'; t.height = 2; t.rail = 0; t.road = 0; t.building = null; t.owner = null;
  }
  const res = [];
  const R = (x0, y0, x1, y1, o) => { const r = g.buildRoad(ox + x0, oy + y0, ox + x1, oy + y1, o || {}); res.push([x0, y0, x1, y1, r.ok, r.error]); };
  const lanes = (x0, y0, x1, y1, n) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const t = m.tiles[(oy + y) * W + ox + x]; if (t.road) t.roadLanes = Math.max(n, t.roadLanes || 0); } };
  // A: straights 1..6 lanes, each ending in an L-turn down (curve geometry per width)
  for (let k = 0; k < 6; k++) { const y = 1 + 4 * k; R(1, y, 9, y); R(9, y, 9, y + 2); lanes(1, y, 9, y + 2, k + 1); }
  // B: lane change 2 -> 4 -> 6 along one road
  R(12, 1, 32, 1); lanes(12, 1, 18, 1, 2); lanes(19, 1, 25, 1, 4); lanes(26, 1, 32, 1, 6);
  // C: cross 2-lane x 4-lane, T 6-lane x 2-lane
  R(12, 6, 22, 6); R(17, 3, 17, 10); lanes(12, 6, 22, 6, 4); lanes(17, 3, 17, 10, 2);
  R(24, 6, 32, 6); R(28, 6, 28, 11); lanes(24, 6, 32, 6, 6); lanes(28, 7, 28, 11, 2);
  // D: staircase diagonals (2 lanes) and (4 lanes): east 1 then south 1, repeated
  for (let k = 0; k < 8; k++) { R(12 + k, 13 + k, 13 + k, 13 + k); R(13 + k, 13 + k, 13 + k, 14 + k); }
  for (let k = 0; k < 8; k++) { R(22 + k, 13 + k, 23 + k, 13 + k); R(23 + k, 13 + k, 23 + k, 14 + k); }
  lanes(22, 13, 31, 22, 4);
  // E: highway class (existing tile.highway) straight
  R(1, 27, 9, 27, { highway: true });
  window.__renderer.invalidateGround();
  return { ox, oy, fails: res.filter((r) => !r[4]) };
});
const spots = JSON.parse(process.env.SPOTS || '[[17,12,1.3],[5,8,2.5],[22,4,2.5],[22,17,2.2]]');
for (const [x, y, z] of spots) {
  await page.evaluate(([x, y, z]) => { const r = window.__renderer; r.camera.zoom = z; r.camera.centerOn(x, y); r.camera.clamp?.(); }, [info.ox + x, info.oy + y, z]);
  await page.waitForTimeout(+(process.env.WAIT || 2000));
  await page.screenshot({ path: `${out}_${x}_${y}_z${z}.png` });
}
if (process.env.TILES) { const r = await page.evaluate(([tl, ox, oy]) => { const cam = window.__renderer.camera, m = window.__game.state.map; return tl.map(([x, y]) => { const X = ox + x, Y = oy + y, t = m.tiles[Y * m.width + X]; const p = cam.worldToScreen((X - Y) * 32, (X + Y) * 16 - t.height * 8); return [x, y, Math.round(p.x), Math.round(p.y), t.road]; }); }, [JSON.parse(process.env.TILES), info.ox, info.oy]); console.log(JSON.stringify(r)); }
if (process.env.PROBE) { const pts = JSON.parse(process.env.PROBE); const r = await page.evaluate(async (pts) => { const iso = await import('/js/renderer/iso.js'); const cam = window.__renderer.camera; return pts.map(([px, py]) => { const w = cam.screenToWorld(px, py); const t = iso.screenToTileFloat ? iso.screenToTileFloat(w.x, w.y) : null; return { px, py, w, t }; }); }, pts); console.log(JSON.stringify(r)); }
console.log(JSON.stringify({ errors, fails: info.fails }, null, 1));
await browser.close();

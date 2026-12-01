// T7 visual check: road ghost while dragging. Run: cd ~/tmp/e2e && bun <this file> [baseUrl]
// Sets window.__renderer.overlay.preview by hand (no mouse moves) on a flattened grass area.
import { chromium } from '/home/abhi/tmp/e2e/node_modules/playwright/index.mjs';
import { homedir } from 'node:os';
const OUT = '/home/abhi/projects/city_sim/transit-tycoon/tasks/2026-11-30-road-builder-architecture/artifacts/';
const base = process.argv[2] || 'http://localhost:5199/';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app && window.__renderer, null, { timeout: 120000 });
await page.evaluate(() => window.__app.newGame({ seed: 4242, width: 96, height: 96 }));
await page.waitForFunction(() => window.__game && window.__game.state.seed === 4242, null, { timeout: 120000 });
await page.evaluate(() => { window.__app.setSpeed?.(0); });
const ox = 30, oy = 30;
await page.evaluate(([ox, oy]) => {
  const g = window.__game, m = g.state.map, W = m.width;
  for (let y = oy - 2; y < oy + 22; y++) for (let x = ox - 2; x < ox + 22; x++) {
    const t = m.tiles[y * W + x];
    t.terrain = 'grass'; t.height = 2; t.rail = 0; t.road = 0; t.building = null; t.owner = null;
  }
  window.__renderer.invalidateGround();
}, [ox, oy]);
// route: east 8 then south 6 (an L), tiles in order
const L = [];
for (let x = 2; x <= 10; x++) L.push({ x: ox + x, y: oy + 4 });
for (let y = 5; y <= 9; y++) L.push({ x: ox + 10, y: oy + y });
const straight = []; for (let x = 2; x <= 12; x++) straight.push({ x: ox + x, y: oy + 15 });
const shots = [
  ['t7_boulevard_ok', { roadType: 'boulevard', ok: true, path: L, label: '$1,000' }],
  ['t7_boulevard_bad', { roadType: 'boulevard', ok: false, path: straight, label: 'Blocked' }],
  ['t7_oneway_ok', { roadType: 'oneway', ok: true, path: straight.map((t) => ({ x: t.x, y: t.y - 8 })), label: '$400' }],
  ['t7_street_ok', { roadType: 'street', ok: true, path: L.map((t) => ({ x: t.x, y: t.y + 0 })), label: '$400' }],
  ['t7_highway_ok', { roadType: 'highway', ok: true, path: straight.map((t) => ({ x: t.x, y: t.y + 2 })), label: '$2,000' }],
];
const res = [];
for (const [name, pv] of shots) {
  const center = pv.path[Math.floor(pv.path.length / 2)];
  await page.evaluate(([pv, c]) => {
    const r = window.__renderer;
    r.overlay.preview = { tiles: pv.path, ...pv };
    r.camera.zoom = 2.5; r.camera.centerOn(c.x, c.y); r.camera.clamp?.();
  }, [pv, center]);
  await page.waitForTimeout(1500);
  const still = await page.evaluate(() => !!(window.__renderer.overlay.preview && window.__renderer.overlay.preview.roadType));
  res.push([name, still]);
  await page.screenshot({ path: OUT + name + '.png' });
}
console.log(JSON.stringify({ shots: res, errors }));
await browser.close();

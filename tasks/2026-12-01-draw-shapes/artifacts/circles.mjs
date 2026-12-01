// T2 bridge/tunnel/one-way ghost check. Run from ~/tmp/e2e: bun t2_bridge.mjs <outDir> [baseUrl]
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5199/';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app && window.__renderer, null, { timeout: 120000 });
await page.evaluate(() => window.__app.newGame({ seed: 4242, width: 96, height: 96 }));
await page.waitForFunction(() => window.__game && window.__game.state.seed === 4242, null, { timeout: 120000 });
await page.evaluate(() => {
  window.__app.setSpeed?.(0);
  for (const el of document.querySelectorAll('div')) if (el.children.length && /^Quick Start/.test(el.textContent || '') && el.getBoundingClientRect().width < 400 && el.getBoundingClientRect().width > 150) { el.style.display = 'none'; break; }
  const g = window.__game; g.state.company.money = 1e9;
  const m = g.state.map, W = m.width;
  for (let y = 24; y < 52; y++) for (let x = 26; x < 50; x++) {
    const t = m.tiles[y * W + x];
    t.terrain = 'grass'; t.height = 2; t.rail = 0; t.road = 0; t.building = null; t.owner = null;
  }
  const H = (x0, x1, y0, y1, h) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) m.tiles[y * W + x].height = h; };
  // valley between two hills (rows 33..38): hills x30..34 and x40..44 at height 4, valley x35..39 at height 1
  
  // lake rows 41..42 x35..39 (water, height 1) between land heads at height 2
  
  // hill for the tunnel: rows 46..48, x30..36 at height 5, portals x29 and x37 at height 2
  
  // a track tile blocking the valley bridge on row 38
  
  window.__renderer.heights.rebuild?.(); window.__renderer.invalidateGround();
  window.__renderer.camera.zoom = 1.3; window.__renderer.camera.centerOn(37, 40);
});
await page.keyboard.press('2');
await page.waitForTimeout(800);
await page.evaluate(() => window.__app.tool.setOption('level', 'normal'));
await page.waitForTimeout(200);

const scr = (x, y) => page.evaluate(([x, y]) => { const r = window.__renderer; const h = Math.max(0, r.heights.centerH(x, y)); const p = r.camera.worldToScreen((x - y) * 32, (x + y) * 16 - h * 8); const cr = r.canvas.get ? r.canvas.get() : r.canvas; const rect = (cr.getBoundingClientRect ? cr : r.canvas).getBoundingClientRect(); return { x: p.x + rect.left, y: p.y + rect.top }; }, [x, y]);
const line = (a, b) => { const pts = []; const dx = Math.sign(b[0] - a[0]), dy = Math.sign(b[1] - a[1]); let x = a[0], y = a[1]; pts.push({ x, y }); while (x !== b[0] || y !== b[1]) { x += dx; y += dy; pts.push({ x, y }); } return pts; };
const results = {};
// ghost from a real dry run (plan + badTiles + bridgeType), set on the overlay the renderer draws
const setGhost = (a, b, opts, name) => page.evaluate(([a, b, opts, name]) => {
  const g = window.__game, pts = [];
  const dx = Math.sign(b[0] - a[0]), dy = Math.sign(b[1] - a[1]); let x = a[0], y = a[1]; pts.push({ x, y });
  while (x !== b[0] || y !== b[1]) { x += dx; y += dy; pts.push({ x, y }); }
  const run = opts.tunnel || opts.bridge ? (opts.tunnel ? 'buildRail' : 'buildRail') : 'buildRoad';
  const res = g[run](a[0], a[1], b[0], b[1], { dryRun: true, plan: true, ...opts });
  const plan = Array.isArray(res.plan) ? res.plan : [];
  const label = res.ok ? `${name}: ${plan.length} tiles` : `${name}: ${res.error}`;
  window.__renderer.overlay.preview = { tiles: pts, ok: !!res.ok, label, plan, ...(res.badTiles ? { badTiles: res.badTiles } : {}), ...(res.bridgeType ? { bridgeType: res.bridgeType } : {}) };
  const lv = plan.reduce((o, p) => { const k = (p.level || '-') + (p.deckH !== undefined ? `@${p.deckH}` : ''); o[k] = (o[k] || 0) + 1; return o; }, {});
  return { ok: res.ok, error: res.error || null, badTiles: res.badTiles || null, bridgeType: res.bridgeType || null, levels: lv, cost: res.cost ?? null };
}, [a, b, opts, name]);
const center = (x, y, z = 1.6) => page.evaluate(([x, y, z]) => { const r = window.__renderer; r.camera.zoom = z; r.camera.centerOn(x, y); }, [x, y, z]);
const shot = async (name) => { await page.waitForTimeout(500); await page.screenshot({ path: `${out}/${name}.png` }); };



await center(40, 40, 1.1);
const go = async (shape, p, q, name) => {
  await page.evaluate((s) => window.__app.tool.setOption('shape', s), shape);
  const a = await scr(p[0], p[1]), b = await scr(q[0], q[1]);
  await page.mouse.move(a.x, a.y, { steps: 2 }); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.waitForTimeout(500);
  const pv = await page.evaluate(() => { const p = window.__renderer.overlay.preview; return p && { ok: p.ok, label: p.label, tiles: p.tiles && p.tiles.length, plan: p.plan && p.plan.length, path: p.path && p.path.length }; });
  await page.screenshot({ path: `${out}/${name}_ghost.png` });
  await page.mouse.up(); await page.waitForTimeout(600);
  await page.evaluate(() => { window.__renderer.overlay.preview = null; });
  await page.mouse.move(5, 500); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${name}_built.png` });
  console.log(name, JSON.stringify(pv));
};

await page.evaluate(() => { const g = window.__game; g.state.company.money = 1e9; for (const r of [3, 5, 8]) { const cx = r === 3 ? 34 : r === 5 ? 46 : 40, cy = r === 8 ? 46 : 34; window.__app.tool.setOption('shape', 'circle'); } });
const built = await page.evaluate(async () => { const { routeFor } = await import('/js/simulation/shapes.js'); const g = window.__game; const out = []; for (const [cx, cy, r] of [[33, 34, 3], [45, 34, 5], [39, 47, 8]]) { const rt = routeFor('circle', cx, cy, cx + r, cy); out.push(g.buildRoadPath(rt.path, { loop: true, roadType: 'street' }).ok); } window.__renderer.invalidateGround(); return out; });
console.log('built', JSON.stringify(built));
await center(39, 41, 1.0); await page.mouse.move(5, 500); await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/circles_iso.png` });
await browser.close();

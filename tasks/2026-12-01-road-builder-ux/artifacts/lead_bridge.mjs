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
  H(30, 34, 33, 38, 4); H(40, 44, 33, 38, 4); H(35, 39, 33, 38, 1);
  // lake rows 41..42 x35..39 (water, height 1) between land heads at height 2
  for (let y = 41; y <= 42; y++) for (let x = 35; x <= 39; x++) { const t = m.tiles[y * W + x]; t.terrain = 'water'; t.height = 1; }
  // hill for the tunnel: rows 46..48, x30..36 at height 5, portals x29 and x37 at height 2
  H(30, 36, 46, 48, 5);
  // a track tile blocking the valley bridge on row 38
  m.tiles[38 * W + 37].rail = 1;
  window.__renderer.heights.rebuild?.(); window.__renderer.invalidateGround();
  window.__renderer.camera.zoom = 1.3; window.__renderer.camera.centerOn(37, 40);
});
await page.keyboard.press('2');
await page.waitForTimeout(800);
await page.evaluate(() => window.__app.tool.setOption('level', 'bridge'));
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


const drag = async (p, q, name, pre) => {
  await center((p[0] + q[0]) / 2 - 3, (p[1] + q[1]) / 2 + 3, 1.6); await page.waitForTimeout(300);
  const a = await scr(p[0], p[1]), b = await scr(q[0], q[1]);
  await page.mouse.move(a.x, a.y, { steps: 2 }); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.waitForTimeout(500);
  const pv = await page.evaluate(() => { const p = window.__renderer.overlay.preview; return p && { ok: p.ok, label: p.label, n: p.plan && p.plan.length, lv: p.plan && [...new Set(p.plan.map((t) => t.level || '-'))], bad: p.badTiles, bt: p.bridgeType }; });
  await page.screenshot({ path: `${out}/lead_${name}.png` });
  if (pre === 'build') { await page.mouse.up(); await page.waitForTimeout(500); } else { await page.evaluate(() => window.__app.tool.cancel()); await page.mouse.up(); }
  console.log(name, JSON.stringify(pv));
};
await drag([34, 35], [40, 35], 'bridge_ok', 'build');
await page.evaluate(() => window.__renderer.overlay.preview = null);
const built = await page.evaluate(() => { const m = window.__game.state.map; return [34,35,36,37,38,39,40].map((x) => { const t = m.tiles[35 * m.width + x]; return [t.road, t.bridgeDeck ?? t.deck ?? null, t.bridgeType ?? null]; }); });
console.log('built', JSON.stringify(built));
await page.evaluate(() => { const g = window.__game; const W = g.state.map.width; g.state.map.tiles[34 * W + 40].height = 3; window.__renderer.heights.rebuild?.(); window.__renderer.invalidateGround(); });
await drag([34, 34], [40, 34], 'bridge_mismatch');
await page.evaluate(() => { window.__app.tool.setOption('level', 'normal'); window.__app.tool.setOption('roadType', 'oneway'); window.__app.tool.setOption('dir', 'reverse'); });
await drag([46, 44], [52, 44], 'oneway_reverse', 'build');
const ow = await page.evaluate(() => { const m = window.__game.state.map; return [46,48,50,52].map((x) => m.tiles[44 * m.width + x].oneWay); });
console.log('oneway built', JSON.stringify(ow));
console.log('errors', JSON.stringify(errors));
await browser.close();

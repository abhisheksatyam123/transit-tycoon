// Lane drag e2e: Road Builder -> Lanes -> mouse drag along a street. Run from ~/tmp/e2e: bun <this> <outDir> [baseUrl]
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
  for (let y = 30; y < 46; y++) for (let x = 28; x < 48; x++) { const t = m.tiles[y * W + x]; t.terrain = 'grass'; t.height = 2; t.rail = 0; t.road = 0; t.building = null; t.owner = null; t.object = null; }
  window.__renderer.heights.rebuild?.(); window.__renderer.invalidateGround();
  g.buildRoad(30, 38, 45, 38);
  g.buildRoad(37, 32, 37, 44);
  window.__renderer.invalidateGround();
  window.__renderer.camera.zoom = 1.8; window.__renderer.camera.centerOn(37, 38);
});
await page.keyboard.press('2');
await page.waitForTimeout(800);
const scr = (x, y) => page.evaluate(([x, y]) => { const r = window.__renderer; const h = Math.max(0, r.heights.centerH(x, y)); const p = r.camera.worldToScreen((x - y) * 32, (x + y) * 16 - h * 8); const c = r.canvas.get ? r.canvas.get() : r.canvas; const rect = c.getBoundingClientRect(); return { x: p.x + rect.left, y: p.y + rect.top }; }, [x, y]);
const shot = async (name) => { await page.waitForTimeout(400); await page.screenshot({ path: `${out}/${name}.png` }); };
const res = {};
// panel: click the Lanes mode button
await page.click('button[data-mode="lanes"]');
await page.waitForTimeout(300);
res.toolAfterLanes = await page.evaluate(() => window.__app.tool?.id);
res.laneBoxVisible = await page.evaluate(() => { const b = document.querySelector('.rb-lanes'); return !!b && getComputedStyle(b).display !== 'none'; });
await shot('1_panel_lanes');
// hover one tile
let a = await scr(35, 38); await page.mouse.move(a.x, a.y); await page.waitForTimeout(300);
res.hoverLabel = await page.evaluate(() => window.__renderer.overlay.preview?.label);
// drag along the road 31..44 (crosses the junction at 37)
a = await scr(34, 38); const b = await scr(41, 38);
await page.mouse.move(a.x, a.y); await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(a.x + (b.x - a.x) * i / 10, a.y + (b.y - a.y) * i / 10);
await page.waitForTimeout(300);
res.dragLabel = await page.evaluate(() => window.__renderer.overlay.preview?.label);
res.dragPlan = await page.evaluate(() => (window.__renderer.overlay.preview?.plan || []).length);
await shot('2_drag_ghost');
await page.mouse.up();
await page.waitForTimeout(400);
res.lanesAfter = await page.evaluate(() => { const g = window.__game; const out = []; for (let x = 33; x <= 42; x++) out.push(g.tile(x, 38).roadLanes ?? null); return out; });
await page.mouse.move(10, 10); await page.evaluate(() => { window.__renderer.overlay.preview = null; });
await shot('3_after_widen');
// one more drag to 4 lanes, then undo (!)
await page.mouse.move(a.x, a.y); await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(a.x + (b.x - a.x) * i / 10, a.y + (b.y - a.y) * i / 10);
await page.mouse.up(); await page.waitForTimeout(300);
res.lanesAfter2 = await page.evaluate(() => window.__game.tile(40, 38).roadLanes);
await page.keyboard.press('Control+z'); await page.waitForTimeout(400);
res.lanesAfterUndo = await page.evaluate(() => window.__game.tile(40, 38).roadLanes);
// remove chip
await page.click('button[data-lane="removeLane"]'); await page.waitForTimeout(200);
res.toolAfterRemove = await page.evaluate(() => window.__app.tool?.id);
a = await scr(40, 38); await page.mouse.move(a.x, a.y); await page.waitForTimeout(300);
res.removeHover = await page.evaluate(() => window.__renderer.overlay.preview?.label);
await shot('4_remove_hover');
res.hint = await page.evaluate(() => document.querySelector('.rb-lanes .rb-hint')?.textContent); res.money = await page.evaluate(() => window.__game.state.company.money); res.errors = errors;
console.log(JSON.stringify(res, null, 1));
await browser.close();

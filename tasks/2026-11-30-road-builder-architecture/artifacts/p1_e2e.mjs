// T6 Road Builder click-through. Run from ~/tmp/e2e: bun t6_roadbuilder.mjs <outDir> [baseUrl]
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5199/';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app && window.__renderer, null, { timeout: 120000 });
await page.evaluate(() => window.__app.newGame({ seed: 4242, width: 96, height: 96 }));
await page.waitForFunction(() => window.__game && window.__game.state.seed === 4242, null, { timeout: 120000 });
await page.evaluate(() => {
  const app = window.__app; app.setSpeed?.(0);
  for (const el of document.querySelectorAll('div')) if (el.children.length && /^Quick Start/.test(el.textContent || '') && el.getBoundingClientRect().width < 400 && el.getBoundingClientRect().width > 150) { el.style.display = 'none'; break; }
  const g = window.__game; g.state.company.money = 1e9;
  const m = g.state.map, W = m.width, ox = 30, oy = 30;
  for (let y = oy - 2; y < oy + 14; y++) for (let x = ox - 2; x < ox + 24; x++) { const t = m.tiles[y * W + x]; t.terrain = 'grass'; t.height = 2; t.rail = 0; t.road = 0; t.building = null; t.owner = null; }
  window.__renderer.invalidateGround();
  window.__renderer.camera.zoom = 1.3; window.__renderer.camera.centerOn(ox + 10, oy + 6);
});
await page.waitForTimeout(1500);
// 1. press '2' (Road tool hotkey) -> Road Builder window opens
await page.keyboard.press('2');
await page.waitForSelector('.win .build-card', { timeout: 10000 });
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/t6_01_window_open.png` });
// 2. click Avenue card
await page.click('.build-card[data-road-type="avenue"]');
await page.waitForTimeout(400);
const afterPick = await page.evaluate(() => ({ tool: window.__app.tool?.id, opts: window.__app.tool?.getOptions?.(), active: [...document.querySelectorAll('.build-card.active')].map((b) => b.dataset.roadType) }));
// 3. drag a road in screen space (tile -> screen from camera, as in testbed)
const pt = await page.evaluate(([x, y]) => { const r = window.__renderer; const m = window.__game.state.map; const t = m.tiles[y * m.width + x]; const p = r.camera.worldToScreen((x - y) * 32, (x + y) * 16 - t.height * 8); return { x: p.x, y: p.y }; }, [40, 36]);
const pe = await page.evaluate(([x, y]) => { const r = window.__renderer; const m = window.__game.state.map; const t = m.tiles[y * m.width + x]; const p = r.camera.worldToScreen((x - y) * 32, (x + y) * 16 - t.height * 8); return { x: p.x, y: p.y }; }, [48, 36]);
await page.mouse.move(pt.x, pt.y); await page.mouse.down();
await page.mouse.move((pt.x + pe.x) / 2, (pt.y + pe.y) / 2, { steps: 4 });
await page.mouse.move(pe.x, pe.y, { steps: 6 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/t6_02_drag_preview.png` });
await page.mouse.up();
await page.waitForTimeout(800);
const built = await page.evaluate(() => { const m = window.__game.state.map; const row = []; for (let x = 39; x <= 47; x++) { const t = m.tiles[35 * m.width + x]; row.push({ x, road: t.road, roadType: t.roadType ?? null, lanes: t.roadLanes ?? null }); } return row; });
// 4. upgrade mode via G key on the same road: switch to Boulevard, upgrade drag
await page.keyboard.press('Tab'); // next type: Boulevard
await page.keyboard.press('g');
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/t6_03_upgrade_mode.png` });
const hint = await page.evaluate(() => ({ tool: window.__app.tool?.id, opts: window.__app.tool?.getOptions?.(), hint: window.__app.tool?.hint }));
await page.mouse.move(pt.x, pt.y); await page.mouse.down();
await page.mouse.move(pe.x, pe.y, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(800);
const upg = await page.evaluate(() => { const m = window.__game.state.map; const row = []; for (let x = 39; x <= 47; x++) { const t = m.tiles[35 * m.width + x]; row.push({ x, road: t.road, roadType: t.roadType ?? null, lanes: t.roadLanes ?? null }); } return row; });
await page.screenshot({ path: `${out}/t6_04_after_upgrade.png` });

// 5. one-way: pick Oneway card, build mode, drag right-to-left on row 40 (x 48 -> 40)
await page.click('.build-card[data-road-type="oneway"]');
const o1 = await page.evaluate(() => window.__app.tool?.getOptions?.());
if (o1 && o1.upgrade) { await page.keyboard.press('g'); }
const scr = async (x, y) => page.evaluate(([x, y]) => { const r = window.__renderer; const m = window.__game.state.map; const t = m.tiles[y * m.width + x]; const p = r.camera.worldToScreen((x - y) * 32, (x + y) * 16 - t.height * 8); return { x: p.x, y: p.y }; }, [x, y]);
const a = await scr(48, 40), b = await scr(40, 40);
await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/p1_05_oneway_ghost.png` });
await page.mouse.up(); await page.waitForTimeout(800);
const ow = await page.evaluate(() => { const m = window.__game.state.map; const row = []; for (let x = 39; x <= 47; x++) { const t = m.tiles[40 * m.width + x]; row.push([x, t.road, t.roadType ?? null, t.roadLanes ?? null, t.oneWay ?? 0]); } return row; });
await page.screenshot({ path: `${out}/p1_06_oneway_built.png` });
// 6. downgrade row 36 back to street via upgrade mode
await page.click('.build-card[data-road-type="street"]');
const o2 = await page.evaluate(() => window.__app.tool?.getOptions?.());
if (!o2.upgrade) await page.keyboard.press('g');
const money0 = await page.evaluate(() => window.__game.state.company.money);
await page.mouse.move(pt.x, pt.y); await page.mouse.down(); await page.mouse.move(pe.x, pe.y, { steps: 6 }); await page.mouse.up();
await page.waitForTimeout(800);
const down = await page.evaluate(() => { const m = window.__game.state.map; const row = []; for (let x = 39; x <= 47; x++) { const t = m.tiles[35 * m.width + x]; row.push([x, t.roadType ?? null, t.roadLanes ?? null, t.highway ?? 0]); } return row; });
const money1 = await page.evaluate(() => window.__game.state.company.money);
await page.screenshot({ path: `${out}/p1_07_downgraded.png` });
const scan = await page.evaluate(() => { const m = window.__game.state.map; const o = []; for (let i = 0; i < m.tiles.length; i++) { const t = m.tiles[i]; if (t.roadType || t.oneWay) o.push([i % m.width, Math.floor(i / m.width), t.road, t.roadType, t.roadLanes ?? null, t.oneWay ?? 0, t.highway ?? 0]); } return o; });
console.log(JSON.stringify({ scan, ow, down, downCost: money0 - money1, o1, o2 }));
console.log(JSON.stringify({ afterPick, built, hint, upg, errors: errors.slice(0, 10) }, ));
await browser.close();

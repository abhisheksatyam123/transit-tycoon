// T2 build/remove ghost click-through. Run from ~/tmp/e2e: bun t2_ghost.mjs <outDir> [baseUrl]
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
  const app = window.__app; app.setSpeed?.(0);
  for (const el of document.querySelectorAll('div')) if (el.children.length && /^Quick Start/.test(el.textContent || '') && el.getBoundingClientRect().width < 400 && el.getBoundingClientRect().width > 150) { el.style.display = 'none'; break; }
  const g = window.__game; g.state.company.money = 1e9;
  const m = g.state.map, W = m.width, ox = 30, oy = 30;
  for (let y = oy - 2; y < oy + 14; y++) for (let x = ox - 2; x < ox + 24; x++) { const t = m.tiles[y * W + x]; t.terrain = 'grass'; t.height = 2; t.rail = 0; t.road = 0; t.building = null; t.owner = null; }
  window.__renderer.invalidateGround();
  window.__renderer.camera.zoom = 1.3; window.__renderer.camera.centerOn(ox + 6, oy + 10);
});
await page.waitForTimeout(1500);
// existing street stub along y=36 (x 33..37) to test joins and upgrades
const seed = await page.evaluate(() => { const g = window.__game; const r = g.buildRoad(33, 36, 37, 36, { roadType: 'street' }); return { ok: r.ok, err: r.error }; });
console.log('street stub', JSON.stringify(seed));
const scr = (x, y) => page.evaluate(([x, y]) => { const r = window.__renderer; const h = Math.max(0, r.heights.centerH(x, y)); const p = r.camera.worldToScreen((x - y) * 32, (x + y) * 16 - h * 8); const cr = r.canvas.getBoundingClientRect(); return { x: p.x + cr.left, y: p.y + cr.top }; }, [x, y]);
const hovered = () => page.evaluate(() => window.__renderer.overlay.hover);
const snap = async (name) => { await page.waitForTimeout(450); await page.screenshot({ path: `${out}/${name}.png` }); };
const preview = () => page.evaluate(() => { const p = window.__renderer.overlay.preview; const hv = window.__renderer.overlay.hover; return p ? { hov: hv && [hv.x, hv.y], ok: p.ok, label: p.label, planN: p.plan ? p.plan.length : null, rt: p.roadType || null, up: p.upgrade ?? null, rect: p.rect || null } : null; });

// 1. Road Builder: avenue type, then hover empty grass
await page.keyboard.press('2');
await page.waitForSelector('.win .build-card', { timeout: 10000 });
await page.click('.build-card[data-road-type="avenue"]');
await page.waitForTimeout(300);
let p = await scr(41, 40);
await page.mouse.move(p.x, p.y); await page.waitForTimeout(200);
await page.mouse.move(p.x + 2, p.y + 1, { steps: 2 }); await snap('01_hover_avenue_grass');
console.log('01', JSON.stringify(await preview()));

// 2. hover next to the existing street (join)
p = await scr(38, 36);
await page.mouse.move(p.x, p.y, { steps: 3 }); await snap('02_hover_join_street');
console.log('02', JSON.stringify(await preview()));

await page.evaluate(() => window.__renderer.camera.centerOn(40, 44)); await page.waitForTimeout(300);
// 3. drag a boulevard (press Tab to cycle Avenue -> Boulevard)
await page.keyboard.press('Tab');
const a = await scr(44, 42), b = await scr(50, 42);
console.log('a', JSON.stringify(a), await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? e.tagName + '.' + String(e.className).slice(0, 40) : null; }, [a.x, a.y]));
await page.mouse.move(a.x, a.y, { steps: 2 }); await page.waitForTimeout(150); await page.mouse.down();
await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
await page.mouse.move(b.x, b.y, { steps: 6 }); await snap('03_drag_boulevard');
console.log('03', JSON.stringify(await preview()));
await page.mouse.up(); await page.waitForTimeout(400);

// 4. upgrade mode: G, hover the street (upgrade to boulevard), then drag over it
console.log('pre4', JSON.stringify(await page.evaluate(() => { const m = window.__game.state.map; return [33,34,35,36,37].map((x) => m.tiles[36 * m.width + x].road); })), JSON.stringify(await page.evaluate(() => window.__app.tool?.getOptions?.())));
await page.keyboard.press('g');
console.log('post-g', JSON.stringify(await page.evaluate(() => window.__app.tool?.getOptions?.())));
p = await scr(35, 36);
await page.mouse.move(p.x, p.y, { steps: 3 }); await snap('04_hover_upgrade_street');
console.log('04', JSON.stringify(await preview()));
const ua = await scr(33, 36), ub = await scr(37, 36);
await page.mouse.move(ua.x, ua.y, { steps: 2 }); await page.waitForTimeout(150); await page.mouse.down(); await page.mouse.move(ub.x, ub.y, { steps: 6 });
await snap('05_drag_upgrade_street'); console.log('05', JSON.stringify(await preview()));
await page.mouse.up(); await page.waitForTimeout(300);
await page.keyboard.press('g');
await page.evaluate(() => window.__app.setTool('demolish'));
await page.waitForTimeout(200);

// 6. bulldoze: house + road drag (house via the sim's city building placement when available)
const house = await page.evaluate(() => {
  const g = window.__game; const m = g.state.map;
  const t = m.tiles[38 * m.width + 40];
  if (!t) return 'no tile';
  t.building = { type: 'house', townId: 0, level: 1 }; // fallback marker (rendered as a house if the art supports it)
  return 'marked';
});
console.log('house', house);
const c = await scr(34, 36), d = await scr(40, 40);
await page.mouse.move(c.x, c.y, { steps: 3 }); await snap('06_hover_demolish');
await page.mouse.move(c.x, c.y, { steps: 2 }); await page.waitForTimeout(150);
console.log('06', JSON.stringify(await preview()));
await page.mouse.down(); await page.mouse.move(d.x, d.y, { steps: 8 });
await snap('07_drag_bulldoze_road_house'); console.log('07', JSON.stringify(await preview()));
await page.mouse.up(); await page.waitForTimeout(300);

// 8. roundabout 3x3 on the junction area, and cloverleaf
await page.evaluate(() => window.__app.setTool('roundabout'));
p = await scr(35, 36);
await page.mouse.move(p.x, p.y, { steps: 3 }); await snap('08_roundabout_hover');
console.log('08', JSON.stringify(await preview()));
await page.evaluate(() => window.__app.setTool('cloverleaf'));
p = await scr(44, 40);
await page.mouse.move(p.x, p.y, { steps: 3 }); await snap('09_cloverleaf_hover');
console.log('09', JSON.stringify(await preview()));
console.log('errors', JSON.stringify(errors.slice(0, 8)));
await browser.close();

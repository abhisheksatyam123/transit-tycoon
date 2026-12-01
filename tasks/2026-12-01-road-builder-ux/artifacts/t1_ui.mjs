// T1 Road Builder visual check. Run from ~/tmp/e2e: bun t1_ui.mjs <outDir> [baseUrl]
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
  const g = window.__game; g.state.company.money = 1e9;
  const m = g.state.map, W = m.width, ox = 30, oy = 30;
  for (let y = oy - 2; y < oy + 14; y++) for (let x = ox - 2; x < ox + 24; x++) { const t = m.tiles[y * W + x]; t.terrain = 'grass'; t.height = 2; t.rail = 0; t.road = 0; t.building = null; t.owner = null; }
  window.__renderer.invalidateGround();
  window.__renderer.camera.zoom = 1.3; window.__renderer.camera.centerOn(36, 40);
});
await page.waitForTimeout(1200);
const scr = (x, y) => page.evaluate(([x, y]) => { const r = window.__renderer; const h = Math.max(0, r.heights.centerH(x, y)); const p = r.camera.worldToScreen((x - y) * 32, (x + y) * 16 - h * 8); const cr = r.canvas.getBoundingClientRect(); return { x: p.x + cr.left, y: p.y + cr.top }; }, [x, y]);
const snap = async (name) => { await page.waitForTimeout(450); await page.screenshot({ path: `${out}/${name}.png` }); };
const winBox = () => page.evaluate(() => { const w = document.querySelector('.win .build-card')?.closest('.win'); if (!w) return null; const r = w.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });

// 1. default panel
await page.keyboard.press('2');
await page.waitForSelector('.win .build-card', { timeout: 10000 });
await page.waitForTimeout(400);
await snap('01_panel_default');
console.log('01 win', JSON.stringify(await winBox()));

// 2. one-way + Reverse + hover ghost
await page.click('.build-card[data-road-type="oneway"]');
await page.click('.rb-dirbtn[data-dir="reverse"]');
await page.waitForTimeout(200);
const p = await scr(40, 40);
await page.mouse.move(p.x, p.y, { steps: 2 });
await page.mouse.move(p.x + 2, p.y + 1, { steps: 2 });
await snap('02_oneway_reverse_hover');
console.log('02', JSON.stringify(await page.evaluate(() => ({ dir: window.__app.tool.getOptions().dir, label: window.__renderer.overlay.preview?.label, info: document.querySelector('.rb-info-text')?.textContent }))));

// 3. bridge level with cards (Bridge chip)
await page.click('.rb-chip[data-level="bridge"]');
await page.waitForTimeout(300);
await snap('03_bridge_cards');
console.log('03 bridge cards', await page.evaluate(() => document.querySelectorAll('.rb-bcard').length), JSON.stringify(await winBox()));

// 4. trumpet compass
await page.evaluate(() => window.__app.setTool('trumpet'));
await page.waitForTimeout(300);
await page.click('.rb-cbtn[data-dir="E"]');
await page.waitForTimeout(300);
await snap('04_trumpet_compass');
console.log('04', JSON.stringify(await page.evaluate(() => window.__app.tool?.getOptions?.())));
console.log('errors', JSON.stringify(errors.slice(0, 5)));
await browser.close();

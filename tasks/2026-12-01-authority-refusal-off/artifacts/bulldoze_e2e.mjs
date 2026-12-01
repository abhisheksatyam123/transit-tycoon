// Moscow tile 113,94 (town road): bulldoze with the town rating forced to -1000. bun bulldoze_e2e.mjs <out> [base]
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5199/';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base + '?scenario=moscow', { waitUntil: 'load' });
await page.waitForFunction(() => window.__game && window.__game.state && window.__game.state.towns.length > 0, null, { timeout: 180000 });
await page.waitForTimeout(2000);
const res = await page.evaluate(() => {
  for (const el of document.querySelectorAll('div')) if (el.children.length && /^Quick Start/.test(el.textContent || '') && el.getBoundingClientRect().width < 400 && el.getBoundingClientRect().width > 150) { el.style.display = 'none'; break; }
  const g = window.__game; window.__app.setSpeed?.(0);
  for (const t of g.state.towns) t.companyRating = -1000; // far below every tolerance threshold
  const r = window.__renderer; r.camera.zoom = 2; r.camera.centerOn(113, 94);
  const t = g.tile(113, 94);
  return { before: { road: t.road, owner: t.owner, avenue: t.avenue }, info: g.tileInfo(113, 94).lines };
});
await page.keyboard.press('Delete'); // closes windows (fixed shortcut)
await page.evaluate(() => window.__app.setTool('demolish'));
await page.waitForTimeout(500);
const scr = (x, y) => page.evaluate(([x, y]) => { const r = window.__renderer; const h = Math.max(0, r.heights.centerH(x, y)); const p = r.camera.worldToScreen((x - y) * 32, (x + y) * 16 - h * 8); const c = r.canvas.get ? r.canvas.get() : r.canvas; const rect = c.getBoundingClientRect(); return { x: p.x + rect.left, y: p.y + rect.top }; }, [x, y]);
const p = await scr(113, 94);
await page.mouse.move(p.x, p.y); await page.waitForTimeout(400);
res.hoverLabel = await page.evaluate(() => window.__renderer.overlay.preview?.label);
await page.screenshot({ path: `${out}/bulldoze_hover.png` });
await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(600);
res.after = await page.evaluate(() => { const t = window.__game.tile(113, 94); return { road: t.road }; });
res.toasts = await page.evaluate(() => [...document.querySelectorAll('.toast, .toasts > *')].map((e) => e.textContent).slice(-3));
await page.mouse.move(5, 300); await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/bulldoze_after.png` });
res.errors = errors;
console.log(JSON.stringify(res, null, 1));
await browser.close();

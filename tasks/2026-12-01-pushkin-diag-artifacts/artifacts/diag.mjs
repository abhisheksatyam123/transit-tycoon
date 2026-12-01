// Reproduce: Moscow, Road tool, Diagonal shape, mouse drags beside the Pushkin monument. bun diag.mjs <out> [base]
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5199/';
const drags = JSON.parse(process.argv[4] || '[[[60,60],[68,68]],[[75,58],[83,66]]]');
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base + '?scenario=moscow', { waitUntil: 'load' });
await page.waitForFunction(() => window.__game && window.__game.state && window.__game.state.towns.length > 0, null, { timeout: 180000 });
await page.waitForTimeout(2000);
await page.evaluate(() => {
  for (const el of document.querySelectorAll('div')) if (el.children.length && /^Quick Start/.test(el.textContent || '') && el.getBoundingClientRect().width < 400 && el.getBoundingClientRect().width > 150) { el.style.display = 'none'; break; }
  window.__app.setSpeed?.(0); window.__game.state.company.money = 1e9;
  const r = window.__renderer; r.camera.zoom = 1.6; r.camera.centerOn(72, 63);
});
await page.keyboard.press('2');
await page.waitForTimeout(800);
await page.evaluate(() => { window.__app.tool.setOption('shape', 'diag'); window.__app.wm?.closeAll?.(); });
await page.evaluate(() => { const r = window.__renderer; r.camera.zoom = 1.6; r.camera.centerOn(72, 63); });
await page.waitForTimeout(500);
const scr = (x, y) => page.evaluate(([x, y]) => { const r = window.__renderer; const h = Math.max(0, r.heights.centerH(x, y)); const p = r.camera.worldToScreen((x - y) * 32, (x + y) * 16 - h * 8); const c = r.canvas.get ? r.canvas.get() : r.canvas; const rect = c.getBoundingClientRect(); return { x: p.x + rect.left, y: p.y + rect.top }; }, [x, y]);
const snapTiles = (x0, y0, x1, y1) => page.evaluate(([x0, y0, x1, y1]) => { const m = window.__game.state.map; const o = {}; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const t = m.tiles[y * m.width + x]; o[`${x},${y}`] = JSON.stringify({ road: t.road | 0, b: t.building ? t.building.type : null, rt: t.roadType || null, ln: t.roadLanes || null, ob: t.object ? t.object.type : null }); } return o; }, [x0, y0, x1, y1]);
const results = [];
let i = 0;
for (const [a, b] of drags) {
  i++;
  const before = await snapTiles(Math.min(a[0], b[0]) - 3, Math.min(a[1], b[1]) - 3, Math.max(a[0], b[0]) + 3, Math.max(a[1], b[1]) + 3);
  const pa = await scr(...a), pb = await scr(...b);
  await page.mouse.move(pa.x, pa.y); await page.mouse.down();
  for (let k = 1; k <= 12; k++) await page.mouse.move(pa.x + (pb.x - pa.x) * k / 12, pa.y + (pb.y - pa.y) * k / 12);
  await page.waitForTimeout(400);
  const pv = await page.evaluate(() => { const p = window.__renderer.overlay.preview; return p ? { label: p.label, ok: p.ok, path: (p.path || p.tiles || []).map((t) => [t.x, t.y]), plan: (p.plan || []).map((e) => [e.x, e.y, e.op, e.road, e.kind || '']) } : null; });
  await page.screenshot({ path: `${out}/diag${i}_ghost.png` });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const after = await snapTiles(Math.min(a[0], b[0]) - 3, Math.min(a[1], b[1]) - 3, Math.max(a[0], b[0]) + 3, Math.max(a[1], b[1]) + 3);
  const changed = Object.keys(after).filter((k) => after[k] !== before[k]).map((k) => `${k} ${before[k]} -> ${after[k]}`);
  await page.mouse.move(5, 300); await page.evaluate(() => { window.__renderer.overlay.preview = null; });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/diag${i}_after.png` });
  results.push({ drag: [a, b], preview: pv, changed });
}
console.log(JSON.stringify({ results, errors }, null, 1));
await browser.close();

// Circle road: ghost vs built, then straight roads linked into the ring. bun circle_e2e.mjs <out> [base] [cx,cy,r]
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5199/?scenario=moscow';
const [CX, CY, R] = (process.argv[4] || '16,37,5').split(',').map(Number);
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction(() => window.__game && window.__game.state && window.__game.state.towns.length > 0, null, { timeout: 180000 });
await page.waitForTimeout(1500);
await page.evaluate(([cx, cy]) => {
  for (const el of document.querySelectorAll('div')) if (el.children.length && /^Quick Start/.test(el.textContent || '') && el.getBoundingClientRect().width < 400 && el.getBoundingClientRect().width > 150) { el.style.display = 'none'; break; }
  window.__app.setSpeed?.(0); window.__game.state.company.money = 1e9; window.__app.wm?.closeAll?.();
  const r = window.__renderer; r.camera.zoom = 1.5; r.camera.centerOn(cx + 2, cy);
}, [CX, CY]);
await page.keyboard.press('2');
await page.waitForTimeout(500);
const hideRB = () => page.evaluate(() => { for (const w of document.querySelectorAll('.win')) if (/Road Builder/.test(w.textContent || '')) w.style.display = 'none'; });
await hideRB();
const scr = (x, y) => page.evaluate(([x, y]) => { const r = window.__renderer; const h = Math.max(0, r.heights.centerH(x, y)); const p = r.camera.worldToScreen((x - y) * 32, (x + y) * 16 - h * 8); const c = r.canvas.get ? r.canvas.get() : r.canvas; const rect = c.getBoundingClientRect(); return { x: p.x + rect.left, y: p.y + rect.top }; }, [x, y]);
const drag = async (shape, a, b, name) => {
  await page.evaluate((s) => window.__app.tool.setOption('shape', s), shape);
  const pa = await scr(...a), pb = await scr(...b);
  await page.mouse.move(pa.x, pa.y); await page.mouse.down();
  for (let k = 1; k <= 10; k++) await page.mouse.move(pa.x + (pb.x - pa.x) * k / 10, pa.y + (pb.y - pa.y) * k / 10);
  await page.waitForTimeout(400);
  const pv = await page.evaluate(() => { const p = window.__renderer.overlay.preview; return p ? { ok: p.ok, label: p.label, n: (p.path || []).length } : null; });
  await page.screenshot({ path: `${out}/${name}_ghost.png` });
  await page.mouse.up();
  await page.waitForTimeout(500);
  await page.mouse.move(5, 450); await page.evaluate(() => { window.__renderer.overlay.preview = null; });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/${name}_built.png` });
  return pv;
};
const res = {};
res.circle = await drag('circle', [CX, CY], [CX + R, CY], '1_circle');
res.spurE = await drag('L', [CX + R, CY], [CX + R + 5, CY], '2_spurE');
res.spurN = await drag('L', [CX, CY - R], [CX, CY - R - 5], '3_spurN');
res.ring = await page.evaluate(async ([cx, cy]) => {
  const mod = await import('/js/renderer/net/index.js');
  const m = window.__game.state.map; const net = mod.getNet(m, 'road');
  return net.edges.filter((e) => e.tiles.length >= 4 && Array.from(e.tiles).every((t) => Math.abs((t % m.width) - cx) <= 9 && Math.abs(((t / m.width) | 0) - cy) <= 9)).map((e) => {
    let mn = 1e9, mx = 0; const P = e.pts;
    for (let k = 0; k < P.length; k += 2) { const r = Math.hypot(P[k] - cx, P[k + 1] - cy); mn = Math.min(mn, r); mx = Math.max(mx, r); }
    return { tiles: e.tiles.length, a: e.a, b: e.b, rmin: +mn.toFixed(2), rmax: +mx.toFixed(2) };
  });
}, [CX, CY]);
console.log(JSON.stringify({ res, errors }, null, 1));
await browser.close();

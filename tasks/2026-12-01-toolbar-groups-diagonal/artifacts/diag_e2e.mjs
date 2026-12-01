// Diagonal roads on the default map: drag with the Road tool in Diagonal shape, screenshot ghost + built road.
// bun diag_e2e.mjs <out> [base] [zoom]
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5199/';
const zoom = Number(process.argv[4] || 1.6);
const userDrags = process.argv[5] ? JSON.parse(process.argv[5]) : null;
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction(() => window.__game && window.__game.state && window.__game.state.towns.length > 0, null, { timeout: 180000 });
await page.waitForTimeout(1500);
// flat empty 16x16 block
const o = userDrags ? { x0: Math.min(...userDrags.flat().map((p) => p[0])) - 1, y0: Math.min(...userDrags.flat().map((p) => p[1])) - 1, user: 1 } : await page.evaluate(() => {
  const m = window.__game.state.map; const W = m.width, H = m.height;
  const ok = (t, h) => t && t.terrain !== 'water' && Math.abs(t.height - h) <= 1 && !t.road && !t.rail && !t.building && !t.owner;
  for (let y0 = 8; y0 < H - 24; y0 += 3) for (let x0 = 8; x0 < W - 24; x0 += 3) {
    const h = m.tiles[y0 * W + x0].height; let good = true;
    for (let y = y0; y < y0 + 16 && good; y++) for (let x = x0; x < x0 + 16; x++) if (!ok(m.tiles[y * W + x], h)) { good = false; break; }
    if (good) return { x0, y0 };
  }
  return null;
});
if (!o) { console.log('no flat block'); process.exit(1); }
await page.evaluate(([cx, cy, z]) => {
  for (const el of document.querySelectorAll('div')) if (el.children.length && /^Quick Start/.test(el.textContent || '') && el.getBoundingClientRect().width < 400 && el.getBoundingClientRect().width > 150) { el.style.display = 'none'; break; }
  window.__app.setSpeed?.(0); window.__game.state.company.money = 1e9; window.__app.wm?.closeAll?.();
  const r = window.__renderer; r.camera.zoom = z; r.camera.centerOn(cx, cy);
}, [o.x0 + 7, o.y0 + 7, zoom]);
await page.keyboard.press('2');
await page.waitForTimeout(500);
await page.evaluate(() => window.__app.tool.setOption('shape', 'diag'));
await page.evaluate(() => { for (const w of document.querySelectorAll('.win')) if (/Road Builder/.test(w.textContent || '')) w.style.display = 'none'; });
const scr = (x, y) => page.evaluate(([x, y]) => { const r = window.__renderer; const h = Math.max(0, r.heights.centerH(x, y)); const p = r.camera.worldToScreen((x - y) * 32, (x + y) * 16 - h * 8); const c = r.canvas.get ? r.canvas.get() : r.canvas; const rect = c.getBoundingClientRect(); return { x: p.x + rect.left, y: p.y + rect.top }; }, [x, y]);
const X = o.x0, Y = o.y0;
const drags = userDrags || [
  [[X + 1, Y + 1], [X + 11, Y + 11]],   // 1:1, screen-vertical
  [[X + 3, Y + 14], [X + 13, Y + 4]],   // 1:1, screen-horizontal
  [[X + 13, Y + 13], [X + 15, Y + 1]],  // mostly straight + short diag
];
const res = [];
let i = 0;
for (const [a, b] of drags) {
  i++;
  const pa = await scr(...a), pb = await scr(...b);
  await page.mouse.move(pa.x, pa.y); await page.mouse.down();
  for (let k = 1; k <= 12; k++) await page.mouse.move(pa.x + (pb.x - pa.x) * k / 12, pa.y + (pb.y - pa.y) * k / 12);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/d${i}_ghost.png` });
  await page.mouse.up();
  await page.waitForTimeout(500);
  res.push(await page.evaluate(([a, b]) => { const m = window.__game.state.map; let n = 0; for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y++) for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++) if (m.tiles[y * m.width + x].road) n++; return n; }, [a, b]));
}
await page.mouse.move(5, 400); await page.evaluate(() => { window.__renderer.overlay.preview = null; });
await page.keyboard.press('Escape');
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/built.png` });
for (const z of [1, 0.6, 0.4]) {
  await page.evaluate(([cx, cy, z]) => { const r = window.__renderer; r.camera.zoom = z; r.camera.centerOn(cx, cy); }, [o.x0 + 8, o.y0 + 8, z]);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/built_z${z}.png`, clip: { x: 350, y: 200, width: 700, height: 500 } });
}
// pull the net edge points for the built roads
const net = await page.evaluate(async ([X, Y]) => {
  const mod = await import('/js/renderer/net/index.js');
  const m = window.__game.state.map; const net = mod.getNet(m, 'road');
  const edges = (net.edges || []).filter((e) => { const t = e.tiles && e.tiles[0]; if (t === undefined) return false; const x = t % m.width, y = (t / m.width) | 0; return x >= X && x < X + 16 && y >= Y && y < Y + 16; });
  return edges.map((e) => { const p = Array.from(e.pts); let maxDev = 0; const ax = p[0], ay = p[1], bx = p[p.length - 2], by = p[p.length - 1]; const L = Math.hypot(bx - ax, by - ay) || 1; for (let k = 0; k < p.length; k += 2) maxDev = Math.max(maxDev, Math.abs((p[k] - ax) * (by - ay) - (p[k + 1] - ay) * (bx - ax)) / L); return { n: p.length / 2, a: [ax, ay].map((v) => +v.toFixed(2)), b: [bx, by].map((v) => +v.toFixed(2)), tiles: e.tiles.length, maxDev: +maxDev.toFixed(3) }; });
}, [X, Y]);
console.log(JSON.stringify({ o, res, net, errors }, null, 1));
await browser.close();

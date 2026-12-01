// usage (from ~/tmp/e2e so playwright resolves): bun <this> <outPrefix> [url]
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || 'before';
const url = process.argv[3] || 'http://localhost:5199/?scenario=moscow';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__game && window.__game.state && window.__game.state.towns.length > 0 && window.__renderer, null, { timeout: 120000 });
await page.waitForTimeout(2000);
const spots = JSON.parse(process.env.SPOTS || '[[80,80,2],[60,95,2.5],[100,60,1.5],[80,80,4]]');
for (const [x, y, z] of spots) {
  await page.evaluate(([x, y, z]) => { const r = window.__renderer; r.camera.zoom = z; r.camera.centerOn(x, y); r.camera.clamp && r.camera.clamp(); }, [x, y, z]);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}_${x}_${y}_z${z}.png` });
}
const lanes = await page.evaluate(() => { const m = window.__game.state.map; const h = {}; for (const t of m.tiles) if (t.road) { const k = `L${t.roadLanes ?? '-'}/av${t.avenue | 0}/hw${t.highway | 0}/${t.owner || '-'}`; h[k] = (h[k] || 0) + 1; } return h; });
console.log(JSON.stringify({ errors, lanes }, null, 1));
await browser.close();

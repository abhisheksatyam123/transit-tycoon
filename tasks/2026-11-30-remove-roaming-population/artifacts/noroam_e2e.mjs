// Random world + Moscow: load, run ~20 days at speed, check no page errors, no state.traffic, screenshot a town close-up.
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || '.', base = process.argv[3] || 'http://localhost:5199/';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const res = {};
for (const [name, url] of [['random', base], ['moscow', base + '?scenario=moscow']]) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__game && window.__renderer, null, { timeout: 180000 });
  if (name === 'random') await page.evaluate(() => window.__app.newGame({ seed: 4242, width: 96, height: 96 }));
  await page.waitForTimeout(3000);
  await page.evaluate(() => { const g = window.__game; g.stepDays?.(20); const t = g.state.towns?.[0]; const r = window.__renderer; r.camera.zoom = 2; if (t) r.camera.centerOn(t.x, t.y); });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/noroam_${name}.png` });
  res[name] = await page.evaluate(() => ({ traffic: 'traffic' in window.__game.state, vehicles: window.__game.state.vehicles?.length, towns: window.__game.state.towns?.length, trafficWin: !!document.querySelector('[data-window="traffic"]') }));
  res[name].errors = errors.slice(0, 8);
  await page.close();
}
console.log(JSON.stringify(res));
await browser.close();

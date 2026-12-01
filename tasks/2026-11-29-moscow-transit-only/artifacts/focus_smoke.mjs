import { chromium } from 'playwright';
import { homedir } from 'node:os';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const out = {};
for (const [name, url, style] of [['moscow', 'http://100.105.86.72:8080/?scenario=moscow', null], ['city', 'http://100.105.86.72:8080/', 'city']]) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'load' });
  if (style) {
    await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2500);
    await page.locator('button', { hasText: /^TT$/ }).first().click(); await page.waitForTimeout(400);
    await page.getByText('Choose seed, map size and towns').click(); await page.waitForTimeout(600);
    await page.locator('select[aria-label="Play style"]').selectOption(style);
    await page.getByRole('button', { name: 'Start new game' }).click();
  }
  await page.waitForFunction(() => window.__game && window.__game.state && window.__game.state.towns.length > 0, null, { timeout: 120000 });
  const loadMs = Date.now() - t0; await page.waitForTimeout(2500);
  const r = await page.evaluate(() => { const g = window.__game, s = g.state;
    for (let i = 0; i < 10 * 96; i++) g.step();
    const kinds = {}; for (const v of s.vehicles) { const k = v.kind + (v.metroLine != null ? ':metro' : ''); kinds[k] = (kinds[k] || 0) + 1; }
    const txt = document.body.innerText;
    return { kinds, cars: s.traffic ? s.traffic.cars.length : null, metroLines: s.metro ? s.metro.lines.length : null,
      tramBtn: !!document.querySelector('[data-tool="tram"],[data-tool="tramStop"]'), metroBtn: /\bMetro\b/.test(txt) }; });
  await page.screenshot({ path: homedir() + `/tmp/e2e/out/play/focus_${name}.png`, timeout: 120000 }).catch((e) => errors.push('screenshot: ' + e.message.split('\n')[0]));
  out[name] = { loadMs, ...r, errors: errors.slice(0, 4) }; await page.close();
}
console.log(JSON.stringify(out, null, 1)); await browser.close();

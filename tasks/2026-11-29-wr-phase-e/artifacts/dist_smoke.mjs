import { chromium } from 'playwright';
import { homedir } from 'node:os';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const out = {};
for (const style of ['city', 'classic', 'republic']) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto('http://127.0.0.1:5288/', { waitUntil: 'load' }); await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2500);
  await page.locator('button', { hasText: /^TT$/ }).first().click(); await page.waitForTimeout(400);
  await page.getByText('Choose seed, map size and towns').click(); await page.waitForTimeout(600);
  await page.locator('select[aria-label="Play style"]').selectOption(style);
  await page.getByRole('button', { name: 'Start new game' }).click(); await page.waitForTimeout(2500);
  const r = await page.evaluate(() => {
    const g = window.__game, s = g.state;
    const m0 = s.company.money, t0 = performance.now();
    for (let i = 0; i < 180 * 96; i++) g.step();
    return { republic: !!(s.settings && s.settings.republicMode), money0: m0, money180d: Math.round(s.company.money), loan: s.company.loan,
      bankrupt: !!(s.stateBudget && s.stateBudget.bankrupt), towns: s.towns.length, pop: s.towns.reduce((a, t) => a + (t.population || 0), 0), msPerDay: +((performance.now() - t0) / 180).toFixed(1) };
  });
  for (const w of ['finances', 'budget', 'trade']) { await page.evaluate((n) => window.__app.open(n), w); await page.waitForTimeout(500); }
  const txt = await page.evaluate(() => document.body.innerText);
  r.objectObject = txt.includes('[object Object]'); r.errors = errors.slice(0, 5); r.errorCount = errors.length;
  await page.screenshot({ path: homedir() + `/tmp/e2e/out/play/dist_${style}.png` });
  out[style] = r; await page.close();
}
console.log(JSON.stringify(out, null, 1));
await browser.close();

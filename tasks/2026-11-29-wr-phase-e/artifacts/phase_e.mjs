import { chromium } from 'playwright';
import { homedir } from 'node:os';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'load' }); await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2500);
await page.locator('button', { hasText: /^TT$/ }).first().click(); await page.waitForTimeout(400);
await page.getByText('Choose seed, map size and towns').click(); await page.waitForTimeout(600);
await page.locator('select[aria-label="Play style"]').selectOption('republic');
await page.getByRole('button', { name: 'Start new game' }).click(); await page.waitForTimeout(2500);
const r = await page.evaluate(async () => {
  const cb = await import('/js/simulation/cityBuildings.js');
  const g = window.__game, s = g.state, t = s.towns[0];
  const put = (id) => { for (let d = 2; d < 18; d++) for (let dx = -d; dx <= d; dx++) for (const dy of [-d, d]) { const res = cb.placeCityBuilding(s, s.company, id, t.x + dx, t.y + dy, 0); if (res.ok) return true; } return false; };
  const placed = ['customs_house', 'steel_mill', 'iron_mine', 'food_plant', 'corner_shop'].map((id) => id + (put(id) ? '' : '✗')).join(' ');
  const money0 = s.company.money;
  for (let i = 0; i < 75 * 96; i++) g.step();
  const sb = s.stateBudget, cu = s.customs;
  return { settings: ['customs', 'stateBudget'].map((k) => k + '=' + s.settings[k]).join(' '), placed, money0, money: s.company.money, loan: s.company.loan,
    months: sb && sb.history.length, last: sb && sb.thisMonth && { income: sb.thisMonth.income, expense: sb.thisMonth.expense, net: sb.thisMonth.net, cashNet: sb.thisMonth.cashNet, balance: sb.thisMonth.balance },
    customs: cu && { hard: cu.hardCurrency, blocked: cu.blockedUnits, tb: cu.tradeBalance, steel: cu.prices && cu.prices.export && cu.prices.export.steel } };
});
console.log(JSON.stringify(r, null, 1));
for (const w of ['budget', 'trade', 'finances']) {
  await page.evaluate((n) => window.__app.open(n), w); await page.waitForTimeout(900);
  const txt = await page.evaluate(() => document.body.innerText);
  console.log(`--- ${w}: objectObject=${txt.includes('[object Object]')} budget=${txt.includes('State Budget')} trade=${txt.includes('Customs & Trade')} stateBudgetBtn=${/State budget/i.test(txt)}`);
  await page.screenshot({ path: homedir() + `/tmp/e2e/out/play/phase_e_${w}.png` });
}
console.log('errors', errors.length, errors.slice(0, 3)); await browser.close();

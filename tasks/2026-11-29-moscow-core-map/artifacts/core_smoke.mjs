import { chromium } from 'playwright';
import { homedir } from 'node:os';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
const t0 = Date.now();
await page.goto('http://100.105.86.72:8080/?scenario=moscow', { waitUntil: 'load' });
await page.waitForFunction(() => window.__game && window.__game.state && window.__game.state.towns.length > 0, null, { timeout: 120000 });
const loadMs = Date.now() - t0; await page.waitForTimeout(2500);
const r = await page.evaluate(() => { const g = window.__game, s = g.state;
  for (let i = 0; i < 15 * 96; i++) g.step();
  return { map: s.map.width + 'x' + s.map.height, crop: s.scenarioMeta && s.scenarioMeta.crop, towns: s.towns.length,
    vehicles: s.vehicles.length, lost: s.vehicles.filter((v) => v.state === 'lost').length, cars: s.traffic.cars.length, money: Math.round(s.company.money) }; });
await page.screenshot({ path: homedir() + '/tmp/e2e/out/play/core_moscow.png', timeout: 120000 });
console.log(JSON.stringify({ loadMs, ...r, errors }, null, 1)); await browser.close();

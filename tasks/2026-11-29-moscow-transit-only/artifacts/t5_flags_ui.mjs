// T5 check: with feature flags off, no tram/metro toolbar items, no metro/traffic lenses, 0 page errors.
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const out = process.argv[2];
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'load' });
await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(3000);
const r = await page.evaluate(() => {
  const tb = document.querySelector('.toolbar') || document.body;
  const tools = [...document.querySelectorAll('[data-tool]')].map((b) => b.dataset.tool);
  const wins = [...document.querySelectorAll('[data-win]')].map((b) => b.dataset.win);
  const lenses = [...document.querySelectorAll('.minimap-lens-btn')].map((b) => b.textContent.trim());
  const flyBtns = [...document.querySelectorAll('button')].map((b) => (b.title || '') + '|' + (b.textContent || '')).filter((t) => /tram|metro/i.test(t));
  return { tools: tools.filter((t) => /tram|metro/i.test(t)), wins: wins.filter((w) => /metro/i.test(w)), lenses, toolbarText: /Tram|Metro/.test(tb.innerText), flyBtns: flyBtns.slice(0, 5) };
});
console.log(JSON.stringify(r, null, 1));
await page.screenshot({ path: out + '/t5_toolbar_flags_off.png' });
console.log('page errors', errors.length, errors.slice(0, 3));
await browser.close();

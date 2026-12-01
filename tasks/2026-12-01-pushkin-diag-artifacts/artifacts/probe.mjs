// Moscow: where is Pushkin, what roads are around it. bun probe.mjs <out> [base]
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5199/';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base + '?scenario=moscow', { waitUntil: 'load' });
await page.waitForFunction(() => window.__game && window.__game.state && window.__game.state.towns.length > 0, null, { timeout: 180000 });
await page.waitForTimeout(2000);
const info = await page.evaluate(() => {
  const s = window.__game.state, m = s.map;
  const lm = [];
  for (let i = 0; i < m.tiles.length; i++) { const t = m.tiles[i]; const b = t.building; if (b && /pushkin/i.test(JSON.stringify(b))) lm.push([i % m.width, (i / m.width) | 0, b.type, b.id || b.lm || b.landmark]); }
  const keys = Object.keys(s.scenarioMeta || {});
  return { size: [m.width, m.height], crop: s.scenarioMeta && s.scenarioMeta.crop, metaKeys: keys, pushkinTiles: lm.slice(0, 20), nPushkin: lm.length };
});
console.log(JSON.stringify(info));
await browser.close();

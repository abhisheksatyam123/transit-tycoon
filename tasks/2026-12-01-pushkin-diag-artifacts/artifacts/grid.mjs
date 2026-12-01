import { chromium } from 'playwright';
import { homedir } from 'node:os';
const base = process.argv[3] || 'http://localhost:5199/';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.goto(base + '?scenario=moscow', { waitUntil: 'load' });
await page.waitForFunction(() => window.__game && window.__game.state && window.__game.state.towns.length > 0, null, { timeout: 180000 });
const r = await page.evaluate(() => {
  const m = window.__game.state.map; const ids = new Map(); const rows = [];
  rows.push('     ' + Array.from({ length: 30 }, (_, i) => String((60 + i) % 10)).join(''));
  for (let y = 54; y <= 76; y++) {
    let s = String(y).padStart(4) + ' ';
    for (let x = 60; x <= 89; x++) {
      const t = m.tiles[y * m.width + x]; const b = t.building; let c = '.';
      if (b && b.type === 'landmark') { const id = b.id || '?'; if (!ids.has(id)) ids.set(id, String.fromCharCode(65 + ids.size)); c = ids.get(id); }
      else if (b) c = b.type === 'house' ? 'h' : b.type === 'city' ? '#' : b.type[0];
      else if (t.road) c = t.avenue ? '=' : (t.highway === 1 ? 'H' : '-');
      else if (t.object) c = 'o';
      else if (t.terrain === 'water') c = '~';
      else if (t.terrain === 'forest') c = 'f';
      s += c;
    }
    rows.push(s);
  }
  return rows.join('\n') + '\n' + [...ids].map(([k, v]) => `${v}=${k}`).join(' ');
});
console.log(r); await browser.close();

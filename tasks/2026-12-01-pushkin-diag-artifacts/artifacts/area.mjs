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
const grid = await page.evaluate(() => {
  const m = window.__game.state.map; const rows = [];
  rows.push('    ' + Array.from({ length: 31 }, (_, i) => String((58 + i) % 10)).join(''));
  for (let y = 52; y <= 78; y++) {
    let r = String(y).padStart(3) + ' ';
    for (let x = 58; x <= 88; x++) {
      const t = m.tiles[y * m.width + x]; const b = t.building;
      let c = '.';
      if (b && b.type === 'landmark') c = 'P';
      else if (b) c = b.type[0].toUpperCase() === 'C' ? '#' : b.type[0];
      else if (t.road) c = (t.highway === 1 || t.roadHighway) ? 'H' : (t.avenue ? 'a' : 'r');
      else if (t.object) c = 'o';
      else if (t.terrain === 'water') c = '~';
      r += c;
    }
    rows.push(r);
  }
  return rows.join('\n');
});
console.log(grid);
await page.evaluate(() => {
  for (const el of document.querySelectorAll('div')) if (el.children.length && /^Quick Start/.test(el.textContent || '') && el.getBoundingClientRect().width < 400 && el.getBoundingClientRect().width > 150) { el.style.display = 'none'; break; }
  window.__app.setSpeed?.(0); const r = window.__renderer; r.camera.zoom = 1.6; r.camera.centerOn(72, 64);
});
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/area_before.png` });
console.log(JSON.stringify(errors));
await browser.close();

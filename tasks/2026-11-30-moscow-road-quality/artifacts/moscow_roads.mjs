// Moscow roads-only screenshots (buildings/trees/structures hidden). bun moscow_roads.mjs <outPrefix> [baseUrl]
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2];
const base = process.argv[3] || 'http://localhost:5199/';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => localStorage.setItem('tt.transparency', JSON.stringify({ buildings: 'hidden', trees: 'hidden', industries: 'hidden', structures: 'hidden', signs: 'hidden', text: 'hidden', stations: false, bridges: false, catenary: false })));
await page.goto(base + '?scenario=moscow', { waitUntil: 'load' });
await page.waitForFunction(() => window.__game?.state?.towns.length > 0 && window.__renderer, null, { timeout: 120000 });
await page.evaluate(() => { const s = window.__game.state; s.settings = s.settings || {}; s.settings.transparencyInvisibleHides = true;
  for (const el of document.querySelectorAll('div')) if (/^Quick Start/.test(el.textContent || '') && el.getBoundingClientRect().width < 400 && el.getBoundingClientRect().width > 150) { el.style.display = 'none'; break; }
  window.__renderer.invalidateGround(); });
const spots = JSON.parse(process.env.SPOTS || '[[80,80,0.9,"core"],[50,60,1.8,"nw"],[110,100,1.8,"se"],[100,55,1.8,"ne"],[55,110,1.8,"sw"]]');
for (const [x, y, z, name] of spots) {
  await page.evaluate(([x, y, z]) => { const r = window.__renderer; r.camera.zoom = z; r.camera.centerOn(x, y); r.camera.clamp?.(); }, [x, y, z]);
  await page.waitForTimeout(+(process.env.WAIT || 4000));
  await page.screenshot({ path: `${out}_${name}.png` });
}
console.log(JSON.stringify({ errors }));
await browser.close();

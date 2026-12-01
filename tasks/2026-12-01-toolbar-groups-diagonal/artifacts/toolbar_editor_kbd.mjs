// Editor-mode section hiding + keyboard navigation in the Road flyout. bun toolbar_editor_kbd.mjs <out> [base]
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5199/';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction(() => window.__game && window.__game.state && window.__game.state.towns.length > 0, null, { timeout: 180000 });
await page.waitForTimeout(1200);
await page.evaluate(() => { window.__app.setSpeed?.(0); window.__app.wm?.closeAll?.(); });
const r = { errors };
// keyboard: focus Road button, ArrowDown opens + focuses first item, ArrowRight jumps to next column, Enter picks
await page.focus('#toolbar .tb-grp[data-group="road"]');
await page.keyboard.press('ArrowDown');
const focused = () => page.evaluate(() => document.activeElement && (document.activeElement.dataset.tool || document.activeElement.className));
r.k0 = await focused();
await page.keyboard.press('ArrowDown'); r.k1 = await focused();
await page.keyboard.press('ArrowRight'); r.k2 = await focused();
await page.keyboard.press('ArrowRight'); r.k3 = await focused();
await page.keyboard.press('ArrowRight'); r.k4 = await focused();
await page.keyboard.press('ArrowLeft'); r.k5 = await focused();
await page.keyboard.press('Enter'); await page.waitForTimeout(200);
r.picked = await page.evaluate(() => window.__app.tool && window.__app.tool.id);
await page.keyboard.press('Escape');
// editor mode: only editor tools stay; empty sections and groups hide
await page.evaluate(() => { window.__game.state.editor = true; window.__app.ui.refreshToolbar(); });
r.editor = await page.evaluate(() => {
  const o = {};
  for (const b of document.querySelectorAll('#toolbar .tb-grp[data-group]')) {
    const gid = b.dataset.group; const p = document.getElementById('tb-fly-' + gid);
    if (!p || gid.startsWith('drawer')) continue;
    o[gid] = { btn: b.style.display !== 'none', secs: [...p.querySelectorAll('.tb-fly-sec')].filter((s) => s.style.display !== 'none').map((s) => s.getAttribute('aria-label')), tools: [...p.querySelectorAll('.tb-fly-item')].filter((x) => x.style.display !== 'none').map((x) => x.dataset.tool || x.dataset.win || x.dataset.toggle || x.dataset.shot) };
  }
  return o;
});
await page.click('#toolbar .tb-grp[data-group="road"]'); await page.waitForTimeout(200);
await page.screenshot({ path: `${out}/editor_fly_road.png`, clip: { x: 0, y: 0, width: 1400, height: 300 } });
console.log(JSON.stringify(r, null, 1));
await browser.close();

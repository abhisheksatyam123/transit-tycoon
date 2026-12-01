// Toolbar grouping check: screenshots of the toolbar + each build flyout + compact drawer. bun toolbar_e2e.mjs <out> [base]
import { chromium } from 'playwright';
import { homedir } from 'node:os';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5199/';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const report = {};
for (const vp of [{ w: 1600, h: 900, tag: 'desk' }, { w: 1280, h: 800, tag: 'lap' }, { w: 420, h: 860, tag: 'phone' }]) {
  const page = await browser.newPage({ viewport: { width: vp.w, height: vp.h } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__game && window.__game.state && window.__game.state.towns.length > 0, null, { timeout: 180000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('div')) if (el.children.length && /^Quick Start/.test(el.textContent || '') && el.getBoundingClientRect().width < 400 && el.getBoundingClientRect().width > 150) { el.style.display = 'none'; break; }
    window.__app.setSpeed?.(0); window.__app.wm?.closeAll?.();
  });
  await page.waitForTimeout(300);
  const r = { errors };
  r.build = await page.evaluate(() => [...document.querySelectorAll('#toolbar .tb-group[aria-label="Build tools"] > button')].filter((b) => b.offsetParent).map((b) => b.dataset.tool || ('[' + (b.dataset.group || '?') + ']')));
  r.cls = await page.evaluate(() => document.getElementById('toolbar').className);
  await page.screenshot({ path: `${out}/${vp.tag}_toolbar.png`, clip: { x: 0, y: 0, width: vp.w, height: Math.min(140, vp.h) } });
  if (vp.tag === 'phone') {
    await page.click('#toolbar .tb-drawer-btn[data-group="drawer-build"]');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${vp.tag}_drawer.png` });
    r.drawer = await page.evaluate(() => [...document.querySelectorAll('#tb-drawer-build .tb-drawer-h')].map((h) => h.textContent));
  } else {
    r.flyouts = {};
    for (const gid of ['rail', 'road', 'water', 'air', 'landscape']) {
      const sel = `#toolbar .tb-grp[data-group="${gid}"]`;
      if (!(await page.$(sel))) { r.flyouts[gid] = 'missing'; continue; }
      await page.click(sel);
      await page.waitForTimeout(250);
      const info = await page.evaluate((gid) => {
        const p = document.getElementById('tb-fly-' + gid); const b = p.getBoundingClientRect();
        return { heads: [...p.querySelectorAll('.tb-fly-h')].map((h) => h.textContent), tools: [...p.querySelectorAll('.tb-fly-item')].filter((x) => x.offsetParent).map((x) => x.dataset.tool || x.dataset.win), rect: [b.left, b.top, b.width, b.height].map(Math.round) };
      }, gid);
      r.flyouts[gid] = info;
      const [x, y, w, h] = info.rect;
      await page.screenshot({ path: `${out}/${vp.tag}_fly_${gid}.png`, clip: { x: 0, y: 0, width: vp.w, height: Math.min(vp.h, y + h + 20) } });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
    }
    // pick a tool from the Road flyout and check the group button shows it as active
    if (await page.$('#tb-fly-road .tb-fly-item[data-tool="busStop"]')) {
      await page.click('#toolbar .tb-grp[data-group="road"]');
      await page.click('#tb-fly-road .tb-fly-item[data-tool="busStop"]');
      await page.waitForTimeout(250);
      r.pick = await page.evaluate(() => ({ tool: window.__app.tool && window.__app.tool.id, roadActive: document.querySelector('#toolbar .tb-grp[data-group="road"]').classList.contains('active'), open: !!document.querySelector('.tb-flyout.open') }));
      await page.keyboard.press('2'); await page.waitForTimeout(200);
      r.hotkey2 = await page.evaluate(() => window.__app.tool && window.__app.tool.id);
      await page.screenshot({ path: `${out}/${vp.tag}_road_active.png`, clip: { x: 0, y: 0, width: vp.w, height: 80 } });
    }
  }
  report[vp.tag] = r;
  await page.close();
}
console.log(JSON.stringify(report, null, 1));
await browser.close();

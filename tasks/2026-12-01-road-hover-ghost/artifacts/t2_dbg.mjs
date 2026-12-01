import { chromium } from 'playwright';
import { homedir } from 'node:os';
const exe = homedir() + '/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto('http://localhost:5199/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app && window.__renderer, null, { timeout: 120000 });
await page.evaluate(() => window.__app.newGame({ seed: 4242, width: 96, height: 96 }));
await page.waitForFunction(() => window.__game && window.__game.state.seed === 4242, null, { timeout: 120000 });
const r = await page.evaluate(() => {
  const g = window.__game; const m = g.state.map, W = m.width;
  for (let y = 28; y < 44; y++) for (let x = 28; x < 52; x++) { const t = m.tiles[y * W + x]; t.terrain = 'grass'; t.height = 2; t.rail = 0; t.road = 0; t.building = null; }
  const s = g.buildRoad(33, 36, 37, 36, { roadType: 'street' });
  const tiles = [34, 35, 36].map((x) => ({ x, road: m.tiles[36 * W + x].road, rt: m.tiles[36 * W + x].roadType }));
  const up = g.buildRoad(33, 36, 37, 36, { roadType: 'boulevard', upgrade: true, dryRun: true });
  const up2 = g.buildRoad(35, 36, 35, 36, { roadType: 'boulevard', upgrade: true, dryRun: true });
  return { s: { ok: s.ok, err: s.error }, tiles, up: { ok: up.ok, err: up.error }, up2: { ok: up2.ok, err: up2.error, plan: up2.plan && up2.plan.length } };
});
console.log(JSON.stringify(r));
await browser.close();

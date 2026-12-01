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
  const put = (id) => { for (let d = 2; d < 16; d++) for (let dx = -d; dx <= d; dx++) for (const dy of [-d, d]) { const r = cb.placeCityBuilding(s, s.company, id, t.x + dx, t.y + dy, 0); if (r.ok) return r.building; } return null; };
  const b = {}; for (const id of ['police_station', 'fire_station', 'fuel_refinery', 'fuel_depot']) b[id] = put(id);
  const pos = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v ? [v.originX, v.originY] : null]));
  for (let i = 0; i < 60 * 96; i++) g.step();
  const ps = s.publicServices || {};
  return {
    settings: ['publicServices', 'fuelSupply'].map((k) => k + '=' + s.settings[k]).join(' '),
    placed: Object.entries(b).map(([k, v]) => k + (v ? '' : '✗')).join(' '),
    pos,
    services: { score: ps.score, crime: ps.crimePenalty, fire: ps.fire && { demand: ps.fire.demand, ratio: +(ps.fire.ratio || 0).toFixed(2) },
      police: ps.police && { demand: ps.police.demand, ratio: +(ps.police.ratio || 0).toFixed(2) },
      health: ps.health && { demand: ps.health.demand, ratio: +(ps.health.ratio || 0).toFixed(2) },
      education: ps.education && { demand: ps.education.demand, ratio: +(ps.education.ratio || 0).toFixed(2) },
      events: ps.events && Object.keys(ps.events).length },
    fuel: s.fuelNetwork && { depots: s.fuelNetwork.depots.length, stored: s.fuelNetwork.depots.map((d) => d.stored + '/' + d.capacity), inRange: Object.keys(s.fuelNetwork.byVehicle || {}).length },
    refinery: b.fuel_refinery && { stage: b.fuel_refinery.stage, ran: !!b.fuel_refinery.lastRan, storage: b.fuel_refinery.storage },
  };
});
console.log(JSON.stringify(r, null, 1));
await page.evaluate(() => window.__app.open('town', window.__game.state.towns[0].id)); await page.waitForTimeout(900);
console.log('town rows:', await page.evaluate(() => [...document.querySelectorAll('.kv-grid')].map((e) => e.innerText.replace(/\s+/g, ' ')).filter((t) => /Services|Needs|Happiness/.test(t)).join(' || ')));
await page.screenshot({ path: homedir() + '/tmp/e2e/out/play/phase_d_town.png' });
for (const [name, p] of [['police', r.pos.police_station], ['depot', r.pos.fuel_depot]]) {
  if (!p) continue;
  await page.evaluate(async (pp) => { const m = await import('/js/ui/windows/buildingInspector.js'); m.openCityBuildingInspector(window.__app, pp[0], pp[1]); }, p);
  await page.waitForTimeout(900);
  console.log(name + ' rows:', await page.evaluate(() => [...document.querySelectorAll('.kv-grid')].filter((e) => /Police|Fire|Health|Education|Services|Storage|Workers/.test(e.innerText) && getComputedStyle(e).display !== 'none').map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | ')));
  await page.screenshot({ path: homedir() + '/tmp/e2e/out/play/phase_d_' + name + '.png' });
}
console.log('errors', errors.length, errors.slice(0, 3)); await browser.close();

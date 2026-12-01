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
  const fuelMod = await import('/js/simulation/fuel.js');
  const g = window.__game, s = g.state, t = s.towns[0];
  const placed = [];
  const put = (id) => { for (let d = 2; d < 18; d++) for (let dx = -d; dx <= d; dx++) for (const dy of [-d, d]) { const res = cb.placeCityBuilding(s, s.company, id, t.x + dx, t.y + dy, 0); if (res.ok) { const b = res.building || (s.cityBuildings && s.cityBuildings[s.cityBuildings.length - 1]); if (b) { placed.push([id, b.originX, b.originY]); return b; } } } return null; };
  const depot = put('fuel_depot');
  put('police_station');
  // A damaged factory to prove the new inspector row.
  for (let i = 0; i < 60 * 96; i++) g.step();
  let store = 0, refuelled = null, busFuel = null;
  if (depot) {
    store = fuelMod.creditDepotFuel(s, depot, 200);
    const veh = (s.vehicles || []).find((v) => v.kind === 'bus' || v.kind === 'truck');
    if (veh) { refuelled = fuelMod.refuelVehicle(s, veh.id); busFuel = fuelMod.vehicleFuel(s, veh.id); }
  }
  const bb = (s.cityBuildings || []).find((b) => b.buildingId === 'steel_mill' || b.buildingId === 'iron_mine') || (s.cityBuildings || [])[0];
  if (bb) bb.damaged = true;
  return { settings: ['publicServices', 'fuelSupply'].map((k) => k + '=' + s.settings[k]).join(' '),
    placed: placed.map((p) => p[0] + '@' + p[1] + ',' + p[2]).join(' '),
    depotStore: store, depotStored: depot && depot.storage && depot.storage.fuel,
    refuelled, busFuel,
    fuelNet: s.fuelNetwork && { depots: s.fuelNetwork.depots.length, byVehicle: Object.keys(s.fuelNetwork.byVehicle || {}).length },
    services: s.publicServices && { score: s.publicServices.score, fires: s.publicServices.events && s.publicServices.events.fires },
    damagedBuilding: bb ? { id: bb.id, bid: bb.buildingId, pos: [bb.originX, bb.originY] } : null };
});
console.log(JSON.stringify(r, null, 1));
if (r.damagedBuilding) {
  await page.evaluate(async (p) => { const m = await import('/js/ui/windows/buildingInspector.js'); m.openCityBuildingInspector(window.__app, p[0], p[1]); }, r.damagedBuilding.pos);
  await page.waitForTimeout(1000);
  console.log('inspector rows:', await page.evaluate(() => [...document.querySelectorAll('.kv-grid')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | ')));
  await page.screenshot({ path: homedir() + '/tmp/e2e/out/play/phase_d_damaged.png' });
}
console.log('errors', errors.length, errors.slice(0, 3)); await browser.close();

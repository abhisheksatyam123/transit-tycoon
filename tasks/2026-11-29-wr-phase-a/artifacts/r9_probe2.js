import { flatGame } from '../../../tests/helpers.js';
import { placeCityBuilding } from '../../../js/simulation/cityBuildings.js';
import { setSetting } from '../../../js/simulation/settings.js';
import { tickSupplyChain } from '../../../js/simulation/supplyChain.js';
import { powerRatio, powerStatus } from '../../../js/simulation/powerGrid.js';

function make() {
  const g = flatGame(7);
  g.state.towns = [];
  console.log('road', g.buildRoad(10, 22, 58, 22).ok);
  setSetting(g.state, 'powerGrid', true);
  return g;
}
function place(g, id, x, y) {
  const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0, { free: true });
  if (!r.ok) throw new Error(id + ' ' + r.error);
  return r.building;
}

// chained / out of range
{
  const g = make();
  const plant = place(g, 'coal_power_plant', 8, 19);
  const a = place(g, 'substation', 20, 21);
  const b = place(g, 'substation', 36, 21);
  const c = place(g, 'substation', 54, 21);
  const m1 = place(g, 'steel_mill', 38, 20);
  const m2 = place(g, 'steel_mill', 56, 20);
  g.state.supplyChain = { stockpile: { coal: 100, iron_ore: 100 }, dailyIn:{}, dailyOut:{}, totalProduced:{}, shortages:[], lastCycleTick:0, dailyRevenue:0 };
  tickSupplyChain(g.state, null, { force: true });
  const r2 = tickSupplyChain(g.state, null, { force: true });
  console.log('chained pg', JSON.stringify(g.state.powerGrid));
  console.log('r2', JSON.stringify(r2.produced), 'm1', powerRatio(g.state, m1.id), 'm2', powerRatio(g.state, m2.id));
  console.log('m2 status', JSON.stringify(powerStatus(g.state, m2.id)));
}

// brown-out
{
  const g = make();
  const plant = place(g, 'coal_power_plant', 8, 19);
  place(g, 'substation', 20, 21);
  const m1 = place(g, 'steel_mill', 24, 20);
  const m2 = place(g, 'steel_mill', 14, 20);
  g.state.supplyChain = { stockpile: { coal: 100, iron_ore: 100 }, dailyIn:{}, dailyOut:{}, totalProduced:{}, shortages:[], lastCycleTick:0, dailyRevenue:0 };
  tickSupplyChain(g.state, null, { force: true });
  const r2 = tickSupplyChain(g.state, null, { force: true });
  console.log('brownout pg', JSON.stringify(g.state.powerGrid));
  console.log('ratio', powerRatio(g.state, m1.id), 400/680, 'produced', JSON.stringify(r2.produced));
}

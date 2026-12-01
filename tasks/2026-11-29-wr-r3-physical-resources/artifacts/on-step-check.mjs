import { Game } from '../../../js/simulation/game.js';
import { REPUBLIC_MODE_SETTINGS } from '../../../js/simulation/settings.js';
import { tickSupplyChain } from '../../../js/simulation/supplyChain.js';
import { clearArea } from '../../../js/simulation/map.js';
const g = Game.create({ seed: 7, settings: { ...REPUBLIC_MODE_SETTINGS } });
const s = g.state;
s.towns = [];
clearArea(s, 4, 14, 60, 34, 'grass');
for (let y = 14; y <= 34; y++) for (let x = 4; x <= 60; x++) {
  const t = s.map.tiles[y * s.map.width + x];
  t.height = 1; t.rail = 0; t.road = 0; t.building = null; t.owner = null;
}
s.company.money = 1_000_000;
console.log('road', g.buildRoad(10, 22, 50, 22).ok);
const cottage = g.placeCityBuilding('cottage', 18, 21, 0, { free: true });
const mine = g.placeCityBuilding('iron_mine', 14, 20, 0, { free: true });
const mill = g.placeCityBuilding('steel_mill', 24, 20, 0, { free: true });
console.log('cottage err', cottage.error); console.log('placed', cottage.ok, mine.ok, mill.ok, s.cityBuildings.map((b) => [b.id, b.buildingId, b.stage]));
for (let i = 0; i < 120; i++) g.step();
const sc = s.supplyChain;
console.log(JSON.stringify({
  tick: s.tick,
  storages: s.cityBuildings.map((b) => [b.id, b.buildingId, b.stage, b.storage || null]),
  stockpile: sc ? sc.stockpile : null,
  shortages: sc ? sc.shortages : null,
  money: Math.round(s.company.money),
}));

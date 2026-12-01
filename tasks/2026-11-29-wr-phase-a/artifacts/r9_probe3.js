import { flatGame } from '../../../tests/helpers.js';
import { placeCityBuilding } from '../../../js/simulation/cityBuildings.js';
import { setSetting } from '../../../js/simulation/settings.js';
const g = flatGame(1); g.state.towns = [];
console.log('road', g.buildRoad(10,22,30,22).ok);
setSetting(g.state, 'techTreeGating', true);
for (const [id,x,y] of [['coal_power_plant',8,19],['substation',20,21]]) {
  const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0, { free: true });
  console.log(id, r.ok, r.error);
}

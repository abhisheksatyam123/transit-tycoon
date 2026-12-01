import { flatGame } from '/home/abhi/projects/city_sim/transit-tycoon/tests/helpers.js';
import { placeCityBuilding } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/cityBuildings.js';
import { setSetting } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/settings.js';
import { computeCityHappiness } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/cityServices.js';
import { updatePopulation } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/population.js';
import { recomputeWorkforce } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/workforce.js';

function setup(settings = {}) {
  const g = flatGame(42);
  g.state.towns = [];
  console.log('road', g.buildRoad(10, 22, 50, 22).ok);
  for (const [k,v] of Object.entries(settings)) setSetting(g.state, k, v);
  return g;
}
function place(g,id,x,y) { const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0); if(!r.ok) console.log('FAIL place', id, x, y, r.error); return r.building; }

const g = setup({ populationDynamics: true, workforce: true });
const sky = place(g,'sky_residences',14,20);
const mine = place(g,'iron_mine',20,20);
const steel = place(g,'steel_mill',26,20);
console.log('happy', JSON.stringify(computeCityHappiness(g.state).overall), 'towns', g.state.towns.length);
const rec = updatePopulation(g.state);
console.log('pop rec', JSON.stringify(rec.byBuilding));
recomputeWorkforce(g.state);
console.log('wf', JSON.stringify(g.state.workforce));
console.log('sky pop', sky.pop, 'mine jobs', mine.jobs, 'steel', steel.jobs);

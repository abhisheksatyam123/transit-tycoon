import { flatGame } from '/home/abhi/projects/city_sim/transit-tycoon/tests/helpers.js';
import { placeCityBuilding } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/cityBuildings.js';
import { setSetting } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/settings.js';
import { computeCityHappiness } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/cityServices.js';
import { updatePopulation, stepCohorts, seedCohorts, skilledShare } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/population.js';

function setup(settings = {}) {
  const g = flatGame(42);
  g.state.towns = [];
  g.buildRoad(10, 22, 50, 22);
  for (const [k,v] of Object.entries(settings)) setSetting(g.state, k, v);
  return g;
}
function place(g,id,x,y) { const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0); if(!r.ok) console.log('FAIL place', id, x, y, r.error); return r.building; }

const g = setup({ populationDynamics: true });
const sky = place(g,'sky_residences',20,20);
console.log('unhappy h', computeCityHappiness(g.state).overall);
for (let m=0;m<12;m++) updatePopulation(g.state);
console.log('after 12 unhappy', JSON.stringify(g.state.population.byBuilding.b1));
// now services
place(g,'clinic',14,21);
place(g,'school',17,21);
place(g,'pocket_park',12,21);
place(g,'civic_park',24,20);
const h = computeCityHappiness(g.state).overall;
console.log('happy h', h);
let before = g.state.population.byBuilding.b1.total;
for (let m=0;m<3;m++) updatePopulation(g.state);
const rec = g.state.population.byBuilding.b1;
console.log('after happy', JSON.stringify(rec), 'before', before);
console.log('sky pop', sky.pop);
// education
console.log('skilled share', skilledShare(g.state,'b1'));
// unit step
console.log('aging', JSON.stringify(stepCohorts({children:150,workers:0,retired:0,skilled:0}, {capacity:1000})));
console.log('deaths', JSON.stringify(stepCohorts({children:0,workers:0,retired:1000,skilled:0}, {capacity:1000})));
console.log('births', JSON.stringify(stepCohorts({children:2000,workers:1000,retired:0,skilled:0}, {capacity:10000})));

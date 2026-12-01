import { flatGame } from '/home/abhi/projects/city_sim/transit-tycoon/tests/helpers.js';
import { placeCityBuilding } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/cityBuildings.js';
import { setSetting } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/settings.js';
import { computeCityHappiness } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/cityServices.js';
import { updatePopulation, skilledShare } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/population.js';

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
for (let m=0;m<12;m++) updatePopulation(g.state);
console.log('after 12 unhappy', JSON.stringify(g.state.population.byBuilding.b1));
place(g,'clinic',14,21);
place(g,'school',17,20);
place(g,'pocket_park',12,21);
place(g,'civic_park',24,20);
console.log('happy h', computeCityHappiness(g.state).overall, 'edu', JSON.stringify(computeCityHappiness(g.state).townScores));
let before = g.state.population.byBuilding.b1.total;
for (let m=0;m<3;m++) updatePopulation(g.state);
const rec = g.state.population.byBuilding.b1;
console.log('after happy', JSON.stringify(rec), 'before', before, 'pop', sky.pop);

// education test
const g2 = setup({ populationDynamics: true });
place(g2,'sky_residences',20,20);
place(g2,'university',14,20);
console.log('edu h', computeCityHappiness(g2.state).overall, 'eduScore', computeCityHappiness(g2.state).townScores.length);
for (let m=0;m<24;m++) updatePopulation(g2.state);
console.log('skilled 24m', skilledShare(g2.state,'b1'), JSON.stringify(g2.state.population.byBuilding.b1));
for (let m=0;m<24;m++) updatePopulation(g2.state);
console.log('skilled 48m', skilledShare(g2.state,'b1'));

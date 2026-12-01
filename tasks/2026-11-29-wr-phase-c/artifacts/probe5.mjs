import { flatGame } from '/home/abhi/projects/city_sim/transit-tycoon/tests/helpers.js';
import { placeCityBuilding } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/cityBuildings.js';
import { setSetting } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/settings.js';
import { updatePopulation } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/population.js';
import { tickSupplyChain } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/supplyChain.js';
const g = flatGame(42); g.state.towns=[]; g.buildRoad(10,22,50,22);
for (const k of ['populationDynamics','workforce']) setSetting(g.state,k,true);
function place(id,x,y){ const r=placeCityBuilding(g.state,g.state.company,id,x,y,0); if(!r.ok) console.log('FAIL',id,r.error); return r.building; }
place('sky_residences',14,20); place('iron_mine',20,20); place('coal_mine',17,20); place('steel_mill',24,20);
updatePopulation(g.state);
const r = tickSupplyChain(g.state, null, { force: true });
console.log('produced', JSON.stringify(r.produced));
console.log('shortages', JSON.stringify(g.state.supplyChain.shortages));

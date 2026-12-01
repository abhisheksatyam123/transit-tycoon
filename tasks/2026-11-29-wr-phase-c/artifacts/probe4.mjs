import { flatGame } from '/home/abhi/projects/city_sim/transit-tycoon/tests/helpers.js';
import { placeCityBuilding } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/cityBuildings.js';
import { setSetting } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/settings.js';
const g = flatGame(42); g.state.towns=[]; g.buildRoad(10,22,50,22);
setSetting(g.state,'populationDynamics',true); setSetting(g.state,'workforce',true);
function place(id,x,y){ const r=placeCityBuilding(g.state,g.state.company,id,x,y,0); console.log(id,x,y,r.ok,r.error||''); return r.building; }
place('sky_residences',14,20);
place('iron_mine',20,20);
place('steel_mill',24,20);
place('university',12,20);
place('cottage',15,21);
place('cottage',18,21);
place('school',17,20);

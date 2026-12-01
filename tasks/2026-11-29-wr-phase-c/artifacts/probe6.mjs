import { Game } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/game.js';
import { REPUBLIC_MODE_SETTINGS } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/settings.js';
import { TICKS_PER_DAY } from '/home/abhi/projects/city_sim/transit-tycoon/js/simulation/constants.js';
const g = Game.create({ seed: 7, settings: { ...REPUBLIC_MODE_SETTINGS } });
const before = g.state.towns.map(t => t.population);
const houses = g.state.towns.map(t => t.houses.length);
for (let m = 0; m < 6; m++) for (let i = 0; i < 30 * TICKS_PER_DAY; i++) g.step();
const after = g.state.towns.map(t => t.population);
console.log('town pops before', before, 'after', after, 'houses', houses, '=>', g.state.towns.map(t=>t.houses.length));
console.log('population record towns', Object.keys(g.state.population ? g.state.population.byTown : {}).length,
  'buildings', Object.keys(g.state.population ? g.state.population.byBuilding : {}).length);
const t0 = g.state.population && g.state.population.byTown[Object.keys(g.state.population.byTown)[0]];
console.log('town record', JSON.stringify(t0));

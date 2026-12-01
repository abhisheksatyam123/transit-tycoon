import '../../../js/simulation/scenarios/moscowData.js';
import { Game } from '../../../js/simulation/game.js';
const g = Game.create({ scenario: 'moscow', seed: 1 });
g.stepDays(2);
const s = g.state, W = s.map.width;
const { traffic, map, ...rest } = s;
console.log('non-map state JSON chars', JSON.stringify(rest).length);
let x = 40, y = 40; // find grass
for (let i = 0; i < s.map.tiles.length; i++) { const t = s.map.tiles[i]; if (t.terrain === 'grass' && !t.road && !t.building && !t.rail) { x = i % W; y = (i / W) | 0; break; } }
const time = (label, fn, n = 20) => { fn(); const t0 = performance.now(); for (let i = 0; i < n; i++) fn(); console.log(label, ((performance.now() - t0) / n).toFixed(1), 'ms'); };
time('road 1-tile dryRun', () => g.buildRoad(x, y, x, y, { dryRun: true, roadType: 'avenue' }));
time('road 10-tile dryRun', () => g.buildRoad(x, y, x + 10, y, { dryRun: true, roadType: 'avenue' }));
time('demolish 5x5 dryRun', () => g.demolish(x, y, x + 4, y + 4, { dryRun: true }));
time('roundabout dryRun', () => g.buildRoundabout(x + 3, y + 3, { dryRun: true }));

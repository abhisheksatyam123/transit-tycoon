// Probe: with shipped feature flags, what individual/roaming entities exist after N days?
import { Game } from '../../../js/simulation/game.js';
const g = Game.create({ seed: 4242, width: 96, height: 96 });
for (let i = 0; i < 74 * 90; i++) g.step();
const s = g.state;
const out = {};
for (const [k, v] of Object.entries(s)) {
  if (Array.isArray(v) && v.length) out[k] = v.length;
  else if (v && typeof v === 'object') for (const [k2, v2] of Object.entries(v)) if (Array.isArray(v2) && v2.length > 20) out[k + '.' + k2] = v2.length;
}
console.log(JSON.stringify({ cars: s.traffic?.cars?.length, ...out }, null, 0));

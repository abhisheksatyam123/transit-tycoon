// Probe: which tiles of the test-bed staircase diagonal are net nodes, and why.
import { Game } from '../../../js/simulation/game.js';
import { getNet } from '../../../js/renderer/net/index.js';
const g = Game.create({ seed: 4242, width: 96, height: 96 });
const s = g.state, m = s.map, W = m.width; s.company.money = 1e9;
const ox = 30, oy = 30;
for (let y = oy - 2; y < oy + 36; y++) for (let x = ox - 2; x < ox + 36; x++) {
  const t = m.tiles[y * W + x];
  for (const k of Object.keys(t)) if (!['terrain', 'height', 'rail', 'road', 'building', 'owner'].includes(k)) delete t[k];
  Object.assign(t, { terrain: 'grass', height: 2, rail: 0, road: 0, building: null, owner: null });
}
const R = (x0, y0, x1, y1) => g.buildRoad(ox + x0, oy + y0, ox + x1, oy + y1, {});
for (let k = 0; k < 8; k++) { R(12 + k, 13 + k, 13 + k, 13 + k); R(13 + k, 13 + k, 13 + k, 14 + k); }
const net = getNet(m, 'road');
const rows = [];
for (let y = 13; y <= 22; y++) for (let x = 12; x <= 21; x++) {
  const i = (oy + y) * W + ox + x, t = m.tiles[i];
  if (!t.road) continue;
  rows.push(`${x},${y} road=${t.road} covered=${net.covered[i]} keys=${Object.keys(t).join('|')}`);
}
console.log(rows.join('\n'));
console.log('edges touching:', net.edges.filter((e) => [...e.tiles].some((ti) => (ti % W) - ox >= 12 && (ti % W) - ox <= 21 && ((ti / W) | 0) - oy >= 13 && ((ti / W) | 0) - oy <= 22)).map((e) => ({ n: e.tiles.length, a: e.a, b: e.b, lanes: e.lanes })));

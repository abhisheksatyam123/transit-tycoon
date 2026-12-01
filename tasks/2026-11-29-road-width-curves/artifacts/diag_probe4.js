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
for (let k = 0; k < 8; k++) { R(22 + k, 13 + k, 23 + k, 13 + k); R(23 + k, 13 + k, 23 + k, 14 + k); }
for (let y = 13; y <= 22; y++) for (let x = 22; x <= 31; x++) { const t = m.tiles[(oy + y) * W + ox + x]; if (t.road) t.roadLanes = 4; }
const net = getNet(m, 'road');
const rows = [];
for (let y = 13; y <= 22; y++) for (let x = 22; x <= 31; x++) {
  const i = (oy + y) * W + ox + x, t = m.tiles[i];
  if (!t.road) continue;
  rows.push(`${x},${y} road=${t.road} covered=${net.covered[i]} keys=${Object.keys(t).join('|')}`);
}
console.log(rows.join('\n'));
console.log('edges touching:', net.edges.filter((e) => [...e.tiles].some((ti) => (ti % W) - ox >= 22 && (ti % W) - ox <= 31 && ((ti / W) | 0) - oy >= 13 && ((ti / W) | 0) - oy <= 22)).map((e) => ({ n: e.tiles.length, a: e.a, b: e.b, lanes: e.lanes })));
for (const [lx, ly] of [[25, 16], [26, 16], [27, 16], [25, 17], [26, 17], [27, 17], [26, 15], [27, 18], [28, 17]]) {
  const i = (oy + ly) * W + ox + lx;
  console.log(lx, ly, 'road', m.tiles[i].road, 'byTile', JSON.stringify(net.byTile[i] || null));
}

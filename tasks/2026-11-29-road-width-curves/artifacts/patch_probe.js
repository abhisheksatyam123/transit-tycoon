// Is Moscow core tile (78,90) (road corner on water) a net node, and why?
import '../../../js/simulation/scenarios/moscowData.js';
import { Game } from '../../../js/simulation/game.js';
import { getNet } from '../../../js/renderer/net/index.js';
import { visualLanes } from '../../../js/config/roadTypes.js';
const g = Game.create({ scenario: 'moscow', seed: 1 });
const m = g.state.map, W = m.width, net = getNet(m, 'road');
for (const [x, y] of [[78, 90], [79, 90], [78, 89], [79, 91], [77, 90], [78, 91]]) {
  const i = y * W + x, t = m.tiles[i];
  console.log(x, y, t.terrain, 'road', t.road, 'av', t.avenue | 0, 'lanes', visualLanes(t), 'covered', net.covered[i], 'bridge', t.bridgeDeck ?? '-', t.overBridge ?? '-');
}

// Classify every Moscow road tile by render path (mirrors layers/transport.js drawTransportBase) and
// measure ribbon waviness (curvature sign flips / heading wobble per edge). Usage: bun classify.js
import '../../../js/simulation/scenarios/moscowData.js';
import { Game } from '../../../js/simulation/game.js';
import { getNet } from '../../../js/renderer/net/index.js';
import { CORNER, BITS, reflectMask } from '../../../js/renderer/sprites/roadDiag.js';
const DX = { 1: 0, 2: 1, 4: 0, 8: -1 }, DY = { 1: -1, 2: 0, 4: 1, 8: 0 };
const g = Game.create({ scenario: 'moscow', seed: 1 });
const m = g.state.map, W = m.width, net = getNet(m, 'road');
const stair = (x, y, mask) => { if (CORNER[mask] === undefined) return false; for (const b of BITS) { if (!(mask & b)) continue; const nx = x + DX[b], ny = y + DY[b]; if (nx < 0 || ny < 0 || nx >= W || ny >= m.height) continue; if ((m.tiles[ny * W + nx].road | 0) === reflectMask(mask)) return true; } return false; };
const cnt = {}; const ex = {};
const add = (k, x, y) => { cnt[k] = (cnt[k] || 0) + 1; (ex[k] || (ex[k] = [])).length < 6 && ex[k].push([x, y]); };
for (let y = 0; y < m.height; y++) for (let x = 0; x < W; x++) {
  const t = m.tiles[y * W + x], r = t.road | 0; if (!r) continue;
  const b = t.building;
  if (t.overBridge) { add('overBridge', x, y); continue; }
  if (t.bridgeDeck !== undefined) { add('bridgeDeck(svg?)', x, y); continue; }
  if (!(t.rail && !t.tunnel) && net.covered[y * W + x]) { add('svgRibbon', x, y); continue; }
  if (b && b.type === 'station' && b.metro && t.tunnel) { add('svgMetroEntrance', x, y); continue; }
  if (b && b.type === 'station' && ['bus', 'truck', 'tram'].includes(b.kind) && t.terrain !== 'water' && !t.gradeSep && !t.tunnel) { add('svgStop', x, y); continue; }
  const surface = t.tunnel ? !t.playerTunnel && !t.tunnelPortal : !t.rail;
  const diag = !t.rail && stair(x, y, r);
  // T4 (transport.js roadNodeRoute): modern SVG junctions on land incl. staircase corners; water nodes get bridge-style SVG
  if (surface && !b && t.terrain !== 'water' && !t.gradeSep) { add(diag ? 'svgStaircaseCorner' : 'svgJunction', x, y); continue; }
  if (surface && !b && t.terrain === 'water' && !t.rail && !t.gradeSep) { add('svgWaterNode', x, y); continue; }
  if ((r === 5 || r === 10) && (t.rail === 5 || t.rail === 10) && !b && !t.tunnel && !t.gradeSep && t.terrain !== 'water') { add('svgCrossing', x, y); continue; }
  if (t.gradeSep) { add('gradeSep(svg deck)', x, y); continue; }
  add('SPRITE:' + (b ? 'building-' + b.type + (b.kind ? '/' + b.kind : '') : t.terrain === 'water' ? 'water-node' : diag ? 'staircase-corner' : t.rail ? 'road+rail' : t.tunnel ? 'tunnel' : 'other'), x, y);
}
console.log('render paths:', JSON.stringify(cnt, null, 1));
console.log('examples:', JSON.stringify(Object.fromEntries(Object.entries(ex).filter(([k]) => k.startsWith('SPRITE')))));
// waviness: per edge, heading changes; count curvature sign flips with |dθ| > 2° over 0.5-tile windows
let edges = 0, wavy = 0, flipsTot = 0, lenTot = 0; const worst = [];
for (const e of net.edges) {
  const P = e.pts, n = P.length / 2; if (n < 8) continue; edges++;
  const L = e.len[n - 1]; lenTot += L;
  // heading every ~0.5 tile
  const H = []; let next = 0;
  for (let k = 1; k < n; k++) if (e.len[k] >= next) { H.push(Math.atan2(P[2 * k + 1] - P[2 * k - 1], P[2 * k] - P[2 * k - 2])); next += 0.5; }
  let flips = 0, last = 0;
  for (let k = 1; k < H.length; k++) { let d = H[k] - H[k - 1]; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) < 0.035) continue; const s = Math.sign(d); if (last && s !== last) flips++; last = s; }
  flipsTot += flips;
  const per10 = flips / Math.max(1, L) * 10;
  if (per10 > 2 && L > 6) { wavy++; worst.push([per10.toFixed(1), L.toFixed(0), e.tiles[0] % W, (e.tiles[0] / W) | 0, e.lanes]); }
}
worst.sort((a, b) => b[0] - a[0]);
console.log(JSON.stringify({ edges, totalLenTiles: Math.round(lenTot), curvatureFlipsPer10Tiles: (flipsTot / lenTot * 10).toFixed(2), wavyEdges: wavy, worst: worst.slice(0, 12) }));

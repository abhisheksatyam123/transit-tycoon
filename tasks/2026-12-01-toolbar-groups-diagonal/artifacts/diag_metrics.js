// Measures how straight a built diagonal staircase renders (net edge pts) and where it ends.
// bun diag_metrics.js
import { getNet } from '../../../js/renderer/net/index.js';
import { ghostRibbonPoints } from '../../../js/renderer/layers/ghostRibbon.js';
import { diagPath } from '../../../js/simulation/shapes.js';
const N = 1, E = 2, S = 4, W = 8;
const DX = { [N]: 0, [E]: 1, [S]: 0, [W]: -1 }, DY = { [N]: -1, [E]: 0, [S]: 1, [W]: 0 };
const OPP = { [N]: S, [E]: W, [S]: N, [W]: E };
function mapWith(path) {
  const Wd = 32, Hd = 32, tiles = [];
  for (let i = 0; i < Wd * Hd; i++) tiles.push({ terrain: 'grass', road: 0, height: 0, avenue: 0, roadLanes: 2 });
  for (let k = 0; k + 1 < path.length; k++) {
    const a = path[k], b = path[k + 1];
    const d = b.x > a.x ? E : b.x < a.x ? W : b.y > a.y ? S : N;
    tiles[a.y * Wd + a.x].road |= d; tiles[b.y * Wd + b.x].road |= OPP[d];
  }
  return { width: Wd, height: Hd, tiles };
}
function dev(p) {
  const ax = p[0], ay = p[1], bx = p[p.length - 2], by = p[p.length - 1];
  const L = Math.hypot(bx - ax, by - ay) || 1; let m = 0;
  for (let k = 0; k < p.length; k += 2) m = Math.max(m, Math.abs((p[k] - ax) * (by - ay) - (p[k + 1] - ay) * (bx - ax)) / L);
  return m;
}
/** heading change (deg) over the whole polyline: sum of |turn| */
function turning(p) {
  let s = 0;
  for (let k = 2; k + 2 < p.length; k += 2) {
    const a = Math.atan2(p[k + 1] - p[k - 1], p[k] - p[k - 2]), b = Math.atan2(p[k + 3] - p[k + 1], p[k + 2] - p[k]);
    let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; s += Math.abs(d);
  }
  return s * 180 / Math.PI;
}
for (const [x0, y0, x1, y1] of [[2, 2, 12, 12], [3, 20, 13, 10], [2, 2, 8, 16]]) {
  const path = diagPath(x0, y0, x1, y1);
  const m = mapWith(path);
  const net = getNet(m, 'road');
  const covered = path.filter((p) => net.covered[p.y * m.width + p.x]).length;
  const g = ghostRibbonPoints(path, false, 2);
  console.log(JSON.stringify({ drag: [x0, y0, x1, y1], tiles: path.length, edges: net.edges.length, covered,
    built: net.edges.map((e) => ({ dev: +dev(Array.from(e.pts)).toFixed(3), turn: +turning(Array.from(e.pts)).toFixed(1), a: [e.pts[0], e.pts[1]].map((v) => +v.toFixed(2)), b: [e.pts[e.pts.length - 2], e.pts[e.pts.length - 1]].map((v) => +v.toFixed(2)) })),
    ghost: { dev: +dev(g).toFixed(3), turn: +turning(g).toFixed(1) } }));
}

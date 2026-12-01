// Plot Moscow road tiles + smoothed net centrelines in a window as a top-down SVG (tile units).
// Usage: bun plot_edges.js x0 y0 w h out.svg
import '../../../js/simulation/scenarios/moscowData.js';
import { Game } from '../../../js/simulation/game.js';
import { getNet } from '../../../js/renderer/net/index.js';
import { writeFileSync } from 'node:fs';
const [x0, y0, w, h] = process.argv.slice(2, 6).map(Number); const out = process.argv[6];
const g = Game.create({ scenario: 'moscow', seed: 1 });
const m = g.state.map, W = m.width, net = getNet(m, 'road');
const S = 24; let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * S}" height="${h * S}" viewBox="${x0 - 0.5} ${y0 - 0.5} ${w} ${h}"><rect x="${x0 - 0.5}" y="${y0 - 0.5}" width="${w}" height="${h}" fill="#dfe8d0"/>`;
for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
  const t = m.tiles[y * W + x]; if (!t.road) continue;
  const fill = net.covered[y * W + x] ? '#9ab' : '#e88';
  svg += `<rect x="${x - 0.5}" y="${y - 0.5}" width="1" height="1" fill="${fill}" stroke="#fff" stroke-width="0.03"/>`;
  for (const [b, dx, dy] of [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]]) if (t.road & b) svg += `<line x1="${x}" y1="${y}" x2="${x + dx * 0.5}" y2="${y + dy * 0.5}" stroke="#456" stroke-width="0.06"/>`;
}
for (const e of net.edges) {
  const P = e.pts; let d = '', any = false;
  for (let k = 0; k < P.length; k += 2) { d += (k ? 'L' : 'M') + P[k].toFixed(3) + ' ' + P[k + 1].toFixed(3); if (P[k] >= x0 - 1 && P[k] <= x0 + w && P[k + 1] >= y0 - 1 && P[k + 1] <= y0 + h) any = true; }
  if (any) svg += `<path d="${d}" fill="none" stroke="#c00" stroke-width="0.08" stroke-linejoin="round"/>`;
}
writeFileSync(out, svg + '</svg>');
console.log('wrote', out);

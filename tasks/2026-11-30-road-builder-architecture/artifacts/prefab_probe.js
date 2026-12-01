// What do the existing road prefabs write to tiles? (flat bits vs real grade separation)
import { Game } from '../../../js/simulation/game.js';
const g = Game.create({ seed: 4242, width: 96, height: 96 });
const s = g.state, m = s.map, W = m.width; s.company.money = 1e9;
const flat = (x0, y0, n) => { for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) { const t = m.tiles[y * W + x]; for (const k of Object.keys(t)) if (!['terrain', 'height', 'rail', 'road', 'building', 'owner'].includes(k)) delete t[k]; Object.assign(t, { terrain: 'grass', height: 2, rail: 0, road: 0, building: null, owner: null }); } };
const dump = (name, cx, cy, r, res) => {
  const rows = [];
  for (let y = cy - r; y <= cy + r; y++) { let row = ''; for (let x = cx - r; x <= cx + r; x++) { const t = m.tiles[y * W + x]; row += t.road ? (t.bridgeDeck !== undefined || t.overBridge ? 'B' : t.gradeSep ? 'G' : t.road.toString(16)) : '.'; } rows.push(row); }
  const c = m.tiles[cy * W + cx];
  console.log(`== ${name} ok=${res.ok} ${res.error || ''} centre road=${c.road} deck=${c.bridgeDeck ?? '-'} overBridge=${c.overBridge ?? '-'} gradeSep=${c.gradeSep ?? '-'} keys=${Object.keys(c).join(',')}`);
  console.log(rows.join('\n'));
};
flat(5, 5, 80);
const P = [['buildRoundaboutSized', 15, 15, [3]], ['buildRoundaboutSized', 30, 15, [5]], ['buildInterchange', 50, 15, []], ['buildCloverleafInterchange', 15, 40, []], ['buildTrumpetInterchange', 40, 40, ['S']]];
for (const [fn, x, y, extra] of P) {
  if (typeof g[fn] !== 'function') { console.log('no game.' + fn); continue; }
  dump(fn + ' ' + extra.join(','), x, y, fn.includes('Clover') ? 3 : 2, g[fn](x, y, ...extra));
}
// road bridge over an existing road?
g.buildRoad(60, 40, 60, 50, {});
const rb = g.buildRoad(55, 45, 65, 45, { bridge: true });
console.log('== road bridge across a road:', JSON.stringify({ ok: rb.ok, error: rb.error }));

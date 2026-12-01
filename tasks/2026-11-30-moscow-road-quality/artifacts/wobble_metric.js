import { smoothPath } from '/home/abhi/projects/city_sim/transit-tycoon/js/renderer/net/fit.js';
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const st = [1, 1, 2, 1, 2, 1, 1, 2, 1, 2, 1, 1, 2, 1, 2, 1, 1, 2];
let x = 0, y = 0; const raw = [], tiles = [], W = 100;
for (const d of st) { raw.push(x + DX[d] * 0.5, y + DY[d] * 0.5); x += DX[d]; y += DY[d]; tiles.push(y * W + x); }
tiles.pop();
const f = smoothPath(raw, { kind: 'road', steps: st, map: { width: W, height: W }, tiles });
// heading changes in the middle part (skip 1.5 tiles at each end)
const H = []; let acc = 0, next = 0.25; const tot = [];
for (let i = 2; i < f.length; i += 2) { acc += Math.hypot(f[i] - f[i - 2], f[i + 1] - f[i - 1]); if (acc >= next) { H.push([acc, Math.atan2(f[i + 1] - f[i - 1], f[i] - f[i - 2])]); next += 0.25; } }
const L = acc; let turn = 0, flips = 0, last = 0;
for (let k = 1; k < H.length; k++) { if (H[k][0] < 1.5 || H[k][0] > L - 1.5) continue; const d = Math.atan2(Math.sin(H[k][1] - H[k - 1][1]), Math.cos(H[k][1] - H[k - 1][1])); turn += Math.abs(d); if (Math.abs(d) < 0.01) continue; const s = Math.sign(d); if (last && s !== last) flips++; last = s; }
console.log(JSON.stringify({ totalTurnDeg: (turn * 180 / Math.PI).toFixed(1), flips }));

import { test, expect } from 'bun:test';
import { smoothPath, RADII, wideRoadRadius, WIDE_RADIUS_MAX } from '../js/renderer/net/fit.js';

const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
function path(x, y, steps) {
  const out = [];
  for (const d of steps) { out.push(x + DX[d] * 0.5, y + DY[d] * 0.5); x += DX[d]; y += DY[d]; }
  return out;
}
// L-turn: 8 tiles east then 8 tiles south; the corner tile centre is (8, 0)
const steps = [...Array(8).fill(1), ...Array(8).fill(2)];
/** Closest centreline distance to the corner tile centre (how far the bend cuts inside). */
function cornerCut(lanes) {
  const f = smoothPath(path(0, 0, steps), { kind: 'road', steps, lanes });
  let best = Infinity;
  for (let i = 0; i < f.length; i += 2) best = Math.min(best, Math.hypot(f[i] - 8, f[i + 1]));
  return best;
}

test('wider roads get wider bend radii, capped', () => {
  expect(wideRoadRadius(1)).toBe(RADII.roadCurve);
  expect(wideRoadRadius(2)).toBe(RADII.roadCurve);
  expect(wideRoadRadius(4)).toBeGreaterThan(wideRoadRadius(2));
  expect(wideRoadRadius(6)).toBeGreaterThan(wideRoadRadius(4));
  expect(wideRoadRadius(6)).toBeLessThanOrEqual(WIDE_RADIUS_MAX);
});

test('2-lane bend is unchanged; 6-lane bend is rounder by a bounded amount', () => {
  const base = smoothPath(path(0, 0, steps), { kind: 'road', steps });
  expect(smoothPath(path(0, 0, steps), { kind: 'road', steps, lanes: 2 })).toEqual(base);
  const c2 = cornerCut(2), c6 = cornerCut(6);
  expect(c6).toBeGreaterThan(c2);
  expect(c6 - c2).toBeLessThan(0.2); // measured: 2 lanes 1.07, 6 lanes 1.18 tile from the corner tile centre
});

test('irregular OSM staircase (mixed 1-2 tile jogs) becomes a clean line: little total turning', () => {
  // east/south jogs of uneven length, like a rasterised slanted avenue; tiles listed so the corridor check runs
  const st = [1, 1, 2, 1, 2, 1, 1, 2, 1, 2, 1, 1, 2, 1, 2, 1, 1, 2];
  let x = 0, y = 0; const raw = [], tiles = [], W = 100;
  for (const d of st) { raw.push(x + DX[d] * 0.5, y + DY[d] * 0.5); x += DX[d]; y += DY[d]; tiles.push(y * W + x); }
  tiles.pop(); // last tile is the end node
  const f = smoothPath(raw, { kind: 'road', steps: st, map: { width: W, height: W }, tiles });
  // total heading change in the middle (1.5 tiles from each end, past the axis-aligned lead in/out)
  const H = []; let acc = 0, next = 0.25;
  for (let i = 2; i < f.length; i += 2) { acc += Math.hypot(f[i] - f[i - 2], f[i + 1] - f[i - 1]); if (acc >= next) { H.push([acc, Math.atan2(f[i + 1] - f[i - 1], f[i] - f[i - 2])]); next += 0.25; } }
  let turn = 0;
  for (let k = 1; k < H.length; k++) {
    if (H[k][0] < 1.5 || H[k][0] > acc - 1.5) continue;
    turn += Math.abs(Math.atan2(Math.sin(H[k][1] - H[k - 1][1]), Math.cos(H[k][1] - H[k - 1][1])));
  }
  // measured: old global DP ladder 18.8 deg of wobble, corridor simplification 3.8 deg
  expect(turn * 180 / Math.PI).toBeLessThan(8);
});

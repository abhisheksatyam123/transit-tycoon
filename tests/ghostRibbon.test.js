/** T2: pure ghost ribbon helper (layers/ghostRibbon.js): smooth loop closure, open endpoints, straight detection. */
import { test, expect } from 'bun:test';
import { ghostRibbonPoints, isStraightPath, isLoopPath } from '../js/renderer/layers/ghostRibbon.js';
import { routeFor } from '../js/simulation/shapes.js';

test('straight paths are detected (keep per-tile look); diagonal/curve/circle are not', () => {
  expect(isStraightPath([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }])).toBe(true);
  expect(isStraightPath(routeFor('diag', 0, 0, 5, 3).path)).toBe(false);
  expect(isStraightPath(routeFor('curve', 0, 0, 5, 3).path)).toBe(false);
});

test('circle ring is a loop; ghost ribbon is closed (last point == first, no gap)', () => {
  const ring = routeFor('circle', 20, 20, 4, 4).path;
  expect(isLoopPath(ring)).toBe(true);
  const P = ghostRibbonPoints(ring, true, 2);
  expect(P[0]).toBeCloseTo(P[P.length - 2], 9);
  expect(P[1]).toBeCloseTo(P[P.length - 1], 9);
  // every ring tile is within 0.75 tile of the smoothed centreline (corner tiles of a staircase are cut by the fillet, max ~0.69)
  for (const t of ring) {
    let best = 1e9;
    for (let i = 0; i < P.length; i += 2) best = Math.min(best, Math.hypot(P[i] - t.x, P[i + 1] - t.y));
    expect(best).toBeLessThan(0.75);
  }
});

test('open diagonal ghost joining existing roads starts and ends at its end tile centres', () => {
  const path = routeFor('diag', 3, 3, 9, 7).path;
  const P = ghostRibbonPoints(path, false, 2, { start: false, end: false });
  expect([P[0], P[1]]).toEqual([path[0].x, path[0].y]);
  expect([P[P.length - 2], P[P.length - 1]]).toEqual([path[path.length - 1].x, path[path.length - 1].y]);
});

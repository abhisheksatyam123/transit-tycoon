/**
 * Diagonal roads look diagonal: a Diagonal-shape staircase with free (dead) ends renders as one straight 45°
 * ribbon, built (net) and ghost alike, with no axis-aligned hooks at the ends; a joined end keeps its lead.
 */
import { test, expect } from 'bun:test';
import { getNet } from '../js/renderer/net/index.js';
import { smoothPath } from '../js/renderer/net/fit.js';
import { ghostRibbonPoints, ghostFreeEnds } from '../js/renderer/layers/ghostRibbon.js';
import { diagPath } from '../js/simulation/shapes.js';

const N = 1, E = 2, S = 4, W = 8;
const BIT = (a, b) => (b.x > a.x ? E : b.x < a.x ? W : b.y > a.y ? S : N);
const OPP = { [N]: S, [E]: W, [S]: N, [W]: E };
function mapWith(path, extra = []) {
  const Wd = 32, Hd = 32, tiles = [];
  for (let i = 0; i < Wd * Hd; i++) tiles.push({ terrain: 'grass', road: 0, height: 0, avenue: 0, roadLanes: 2 });
  for (const p of [path, ...extra]) for (let k = 0; k + 1 < p.length; k++) {
    const d = BIT(p[k], p[k + 1]);
    tiles[p[k].y * Wd + p[k].x].road |= d; tiles[p[k + 1].y * Wd + p[k + 1].x].road |= OPP[d];
  }
  return { width: Wd, height: Hd, tiles };
}
/** Max distance of the polyline from the chord between its ends. */
function dev(p) {
  const ax = p[0], ay = p[1], bx = p[p.length - 2], by = p[p.length - 1];
  const L = Math.hypot(bx - ax, by - ay); let m = 0;
  for (let k = 0; k < p.length; k += 2) m = Math.max(m, Math.abs((p[k] - ax) * (by - ay) - (p[k + 1] - ay) * (bx - ax)) / L);
  return m;
}

for (const [x0, y0, x1, y1] of [[2, 2, 12, 12], [3, 20, 13, 10], [20, 3, 10, 13]]) {
  test(`built 1:1 diagonal (${x0},${y0})->(${x1},${y1}) is one straight ribbon covering every tile`, () => {
    const path = diagPath(x0, y0, x1, y1);
    const m = mapWith(path);
    const net = getNet(m, 'road');
    expect(net.edges.length).toBe(1);
    const e = net.edges[0];
    expect(e.freeA && e.freeB).toBe(true);
    expect(dev(Array.from(e.pts))).toBeLessThan(1e-3);
    for (const p of path) expect(net.covered[p.y * m.width + p.x]).toBe(1); // no per-tile stub sprites
    // heading of the whole ribbon is 45° in tile space (iso screen: vertical or horizontal)
    const P = e.pts, dx = P[P.length - 2] - P[0], dy = P[P.length - 1] - P[1];
    expect(Math.abs(Math.abs(dx) - Math.abs(dy))).toBeLessThan(1e-3);
  });
}

test('ghost of a free 1:1 diagonal is straight too (no end hooks)', () => {
  const path = diagPath(2, 2, 12, 12);
  const P = ghostRibbonPoints(path, false, 2, { start: true, end: true });
  expect(dev(P)).toBeLessThan(1e-3);
});

test('a diagonal ending on an existing road keeps the axis lead into the junction (node sprite) there', () => {
  const path = diagPath(4, 4, 12, 12);
  const street = []; for (let y = 8; y <= 16; y++) street.push({ x: 13, y });
  const m = mapWith(path, [street, [{ x: 12, y: 12 }, { x: 13, y: 12 }]]);
  expect(ghostFreeEnds(m, path)).toEqual({ start: true, end: false });
  const net = getNet(m, 'road');
  const e = net.edges.find((q) => q.freeA || q.freeB);
  expect(e).toBeDefined();
  expect(!!(e.freeA && e.freeB)).toBe(false);
  // the joined end leaves its node tile axis-aligned (half-tile lead), the free end does not
  const P = e.pts, n = P.length >> 1;
  const joinedAtEnd = !!e.freeA;
  const [ax, ay, bx, by] = joinedAtEnd ? [P[2 * n - 2], P[2 * n - 1], P[2 * n - 4], P[2 * n - 3]] : [P[0], P[1], P[2], P[3]];
  expect(axisAngle(ax, ay, bx, by)).toBeLessThan(5); // tangent to the axis (the fillet starts there)
  const [fx, fy, gx, gy] = joinedAtEnd ? [P[0], P[1], P[2], P[3]] : [P[2 * n - 2], P[2 * n - 1], P[2 * n - 4], P[2 * n - 3]];
  expect(axisAngle(fx, fy, gx, gy)).toBeGreaterThan(40); // free end keeps the 45° heading
});
/** Angle (deg) between segment a->b and the nearest tile axis. */
function axisAngle(ax, ay, bx, by) {
  const a = Math.abs(Math.atan2(by - ay, bx - ax) * 180 / Math.PI) % 90;
  return Math.min(a, 90 - a);
}

test('smoothPath without free ends is unchanged (axis lead in/out kept)', () => {
  const raw = [2.5, 2, 3, 2.5, 3.5, 3, 4, 3.5, 4.5, 4, 5, 4.5];
  const steps = [1, 2, 1, 2, 1, 2];
  const P = smoothPath(raw, { kind: 'road', steps });
  expect([P[0], P[1]]).toEqual([2.5, 2]);
  expect(axisAngle(P[0], P[1], P[2], P[3])).toBeLessThan(5); // leaves the start node along the axis
  const F = smoothPath(raw, { kind: 'road', steps, freeStart: true, freeEnd: true });
  expect(axisAngle(F[0], F[1], F[2], F[3])).toBeGreaterThan(44); // free: straight 45° from the first point
});

test('a build touching one end of a long edge reports every tile of that edge (far chunks repaint)', async () => {
  const { netEdgeTilesInArea } = await import('../js/renderer/net/index.js');
  const path = diagPath(2, 2, 22, 22);
  const m = mapWith(path);
  getNet(m, 'road');
  const tiles = new Set(netEdgeTilesInArea(m, { x0: 22, y0: 23, x1: 22, y1: 23 }));
  for (const p of path) expect(tiles.has(p.y * m.width + p.x)).toBe(true);
  expect(netEdgeTilesInArea(m, { x0: 28, y0: 2, x1: 28, y1: 2 })).toEqual([]);
});

/**
 * Circle / Curve roads keep their drawn shape: the build stores the ellipse on the new tiles (tile.rshape), the
 * net draws shaped runs on it (ring stays round, also after roads join it), the ghost uses the same ellipse,
 * and "Smooth to fit" (no stored shape) keeps the old generic fit.
 */
import { test, expect, describe } from 'bun:test';
import { routeFor, arcGeom, validShape } from '../js/simulation/shapes.js';
import { getNet } from '../js/renderer/net/index.js';
import { ghostRibbonPoints } from '../js/renderer/layers/ghostRibbon.js';
import { shapeRuns, ellipseRun } from '../js/renderer/net/shapeFit.js';
import { flatGame } from './helpers.js';

const N = 1, E = 2, S = 4, W = 8, OPP = { 1: 4, 2: 8, 4: 1, 8: 2 };
const bit = (a, b) => (b.x > a.x ? E : b.x < a.x ? W : b.y > a.y ? S : N);
function blank(Wd = 40) {
  const tiles = []; for (let i = 0; i < Wd * Wd; i++) tiles.push({ terrain: 'grass', road: 0, height: 0, avenue: 0, roadLanes: 2 });
  const link = (a, b, sh) => {
    const d = bit(a, b); tiles[a.y * Wd + a.x].road |= d; tiles[b.y * Wd + b.x].road |= OPP[d];
    if (sh) { tiles[a.y * Wd + a.x].rshape = sh; tiles[b.y * Wd + b.x].rshape = sh; }
  };
  return { map: { width: Wd, height: Wd, tiles }, link };
}
const radialDev = (P, cx, cy, R) => { let m = 0; for (let k = 0; k < P.length; k += 2) m = Math.max(m, Math.abs(Math.hypot(P[k] - cx, P[k + 1] - cy) - R)); return m; };
function ring(R, shaped) {
  const cx = 16, cy = 16, { path, geom } = routeFor('circle', cx, cy, cx + R, cy);
  const b = blank();
  for (let k = 0; k < path.length; k++) b.link(path[k], path[(k + 1) % path.length], shaped ? geom : null);
  return { ...b, cx, cy, path, geom };
}

describe('shape geometry', () => {
  test('routeFor returns the ellipse of circle and curve drags', () => {
    expect(routeFor('circle', 10, 10, 15, 12).geom).toEqual([10, 10, 5, 5]);
    expect(routeFor('curve', 2, 2, 8, 5).geom).toEqual([2, 5, 6, 3]);
    expect(arcGeom(2, 2, 2, 9)).toBe(null);
    expect(routeFor('diag', 2, 2, 8, 5).geom).toBeUndefined();
    expect(validShape([1, 2, 3, 4])).toBe(true);
    expect(validShape([1, 2, 0, 4])).toBe(false);
    expect(validShape([1, 2, 1.5, 4])).toBe(false);
  });
});

describe('net draws stored shapes exactly', () => {
  for (const R of [3, 5, 8]) {
    test(`ring r=${R}: one closed edge on the circle`, () => {
      const { map, cx, cy } = ring(R, true);
      const net = getNet(map, 'road');
      expect(net.edges.length).toBe(1);
      expect(radialDev(net.edges[0].pts, cx, cy, R)).toBeLessThan(1e-3);
    });
    test(`ring r=${R} with two roads joined: arcs stay on the circle away from the junction blends`, () => {
      const { map, link, cx, cy } = ring(R, true);
      for (let x = cx + R; x < cx + R + 4; x++) link({ x, y: cy }, { x: x + 1, y: cy });
      for (let y = cy - R; y > cy - R - 4; y--) link({ x: cx, y }, { x: cx, y: y - 1 });
      const net = getNet(map, 'road');
      const arcs = net.edges.filter((e) => e.tiles.length >= 3 && Array.from(e.tiles).every((t) => map.tiles[t].rshape));
      expect(arcs.length).toBe(2);
      for (const e of arcs) {
        expect(radialDev(e.pts, cx, cy, R)).toBeLessThan(0.06); // node edge points are within 0.06 of the circle
        expect(radialDev(e.pts.slice(12, -12), cx, cy, R)).toBeLessThan(1e-3);
      }
    });
  }
  test('unshaped ring (Smooth to fit) keeps the generic fit (not on the exact circle)', () => {
    const { map, cx, cy } = ring(5, false);
    expect(radialDev(getNet(map, 'road').edges[0].pts, cx, cy, 5)).toBeGreaterThan(0.2);
  });
  test('shapeRuns: shaped runs of >= 3 tiles, plain runs merged, null without shapes', () => {
    const g = [5, 5, 4, 4];
    const T = [{ rshape: g }, { rshape: g }, { rshape: g }, {}, {}, { rshape: g }];
    expect(shapeRuns(T, [0, 1, 2, 3, 4, 5])).toEqual([{ j0: 0, j1: 2, g }, { j0: 3, j1: 5, g: null }]);
    expect(shapeRuns([{}, {}], [0, 1])).toBe(null);
  });
  test('ellipseRun pins its end points and stays on the ellipse in between', () => {
    const g = [0, 0, 6, 6];
    const guide = [[6, 0], [5, 3], [3, 5], [0, 6]];
    const P = ellipseRun(g, guide, [6.2, -0.5], [-0.5, 6.1]);
    expect([P[0], P[1]]).toEqual([6.2, -0.5]);
    expect([P[P.length - 2], P[P.length - 1]].map((v) => +v.toFixed(6))).toEqual([-0.5, 6.1]);
    const mid = P.length / 2 | 0, k = mid - (mid % 2);
    expect(Math.abs(Math.hypot(P[k], P[k + 1]) - 6)).toBeLessThan(1e-6);
  });
});

describe('ghost', () => {
  test('circle ghost with the stored shape is the exact circle the built road follows', () => {
    const { path, geom, cx, cy } = ring(6, true);
    expect(radialDev(ghostRibbonPoints(path, true, 2, undefined, geom), cx, cy, 6)).toBeLessThan(1e-3);
    expect(radialDev(ghostRibbonPoints(path, true, 2), cx, cy, 6)).toBeGreaterThan(0.2); // smooth-to-fit ghost: generic
  });
});

describe('build stores the shape', () => {
  test('buildRoadPath with opts.shape tags new road tiles; a plain road over a demolished tile drops it', () => {
    const g = flatGame(); // cleared flat area x 4..60, y 14..34
    const m = g.state.map;
    g.state.company.money = 1e9;
    const r = routeFor('circle', 30, 30, 34, 30);
    const res = g.buildRoadPath(r.path, { loop: true, shape: r.geom });
    expect(res.ok).toBe(true);
    for (const p of r.path) expect(m.tiles[p.y * m.width + p.x].rshape).toEqual([30, 30, 4, 4]);
    const d = g.demolish(34, 30, 34, 30, {});
    expect(d.ok).toBe(true);
    expect(m.tiles[30 * m.width + 34].rshape).toBeUndefined();
    const plain = g.buildRoad(34, 30, 36, 30, {});
    expect(plain.ok).toBe(true);
    expect(m.tiles[30 * m.width + 34].rshape).toBeUndefined();
    expect(m.tiles[29 * m.width + 34].rshape).toEqual([30, 30, 4, 4]); // untouched ring tile keeps its shape
  });
});

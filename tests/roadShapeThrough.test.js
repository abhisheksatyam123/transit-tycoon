/**
 * Roads joining a stored Circle ring: junction tiles on the ring are "through junctions" (net/index.js), so the ring
 * is drawn on its ellipse across them (no axis-aligned junction sprite flattening the side of the circle, even with
 * a road joining every tile), and the joining roads run on into the ring's carriageway. A circle drawn over existing
 * road tiles stores its shape on them too (cmdTrack buildLine), so it stays round there.
 */
import { test, expect, describe } from 'bun:test';
import { routeFor } from '../js/simulation/shapes.js';
import { getNet } from '../js/renderer/net/index.js';
import { spurIntoRing, ellipseDist } from '../js/renderer/net/shapeFit.js';
import { carriageHalfWidth } from '../js/config/roadTypes.js';
import { flatGame } from './helpers.js';

const N = 1, E = 2, S = 4, W = 8, OPP = { 1: 4, 2: 8, 4: 1, 8: 2 };
const bit = (a, b) => (b.x > a.x ? E : b.x < a.x ? W : b.y > a.y ? S : N);
function ringWithSpurs(R, spurRows) {
  const Wd = 48, cx = 24, cy = 24;
  const tiles = []; for (let i = 0; i < Wd * Wd; i++) tiles.push({ terrain: 'grass', road: 0, height: 0, avenue: 0, roadLanes: 2 });
  const link = (a, b, sh) => {
    const d = bit(a, b); tiles[a.y * Wd + a.x].road |= d; tiles[b.y * Wd + b.x].road |= OPP[d];
    if (sh) { tiles[a.y * Wd + a.x].rshape = sh; tiles[b.y * Wd + b.x].rshape = sh; }
  };
  const { path, geom } = routeFor('circle', cx, cy, cx + R, cy);
  for (let k = 0; k < path.length; k++) link(path[k], path[(k + 1) % path.length], geom);
  const onRing = new Set(path.map((p) => p.y * Wd + p.x));
  const junctions = [];
  for (const dy of spurRows) {
    const y = cy + dy;
    let x1 = cx - R - 2; while (!onRing.has(y * Wd + x1)) x1++;
    for (let x = cx - R - 6; x < x1; x++) link({ x, y }, { x: x + 1, y });
    junctions.push(y * Wd + x1);
  }
  return { map: { width: Wd, height: Wd, tiles }, cx, cy, R, geom, junctions, onRing };
}
const ringEdges = (net, map) => net.edges.filter((e) => Array.from(e.tiles).every((t) => map.tiles[t].rshape) && (e.tiles.length || (e.a >= 0 && map.tiles[e.a].rshape && map.tiles[e.b].rshape)));

describe('through junctions on a shaped ring', () => {
  test('a road joining every west tile: junctions are covered, the ring stays exactly on the circle', () => {
    const { map, cx, cy, R, junctions } = ringWithSpurs(5, [-3, -2, -1, 0, 1, 2, 3]);
    const net = getNet(map, 'road');
    for (const j of junctions) {
      expect(net.through[j]).toBeGreaterThan(0); // two ring arms
      expect(net.covered[j]).toBe(1); // drawn by the ribbons, not the axis-aligned junction sprite
    }
    const ring = ringEdges(net, map);
    expect(ring.length).toBeGreaterThan(junctions.length - 1);
    let dev = 0, n = 0;
    for (const e of ring) for (let k = 0; k < e.pts.length; k += 2) { dev = Math.max(dev, Math.abs(Math.hypot(e.pts[k] - cx, e.pts[k + 1] - cy) - R)); n++; }
    expect(n).toBeGreaterThan(100);
    expect(dev).toBeLessThan(1e-3); // every ring point, also across the junctions (was a staircase of sprites)
  });
  test('ring edges meet at each junction with one point and one tangent (smooth curve)', () => {
    const { map, junctions } = ringWithSpurs(5, [-1, 0, 2]);
    const net = getNet(map, 'road');
    const ring = ringEdges(net, map);
    for (const j of junctions) {
      const ends = [];
      for (const e of ring) {
        const P = e.pts, n = P.length;
        if (e.a === j) ends.push({ x: P[0], y: P[1], tx: P[2] - P[0], ty: P[3] - P[1] });
        if (e.b === j) ends.push({ x: P[n - 2], y: P[n - 1], tx: P[n - 2] - P[n - 4], ty: P[n - 1] - P[n - 3] });
      }
      expect(ends.length).toBe(2);
      expect(Math.hypot(ends[0].x - ends[1].x, ends[0].y - ends[1].y)).toBeLessThan(1e-4);
      const c = Math.abs(ends[0].tx * ends[1].tx + ends[0].ty * ends[1].ty) / (Math.hypot(ends[0].tx, ends[0].ty) * Math.hypot(ends[1].tx, ends[1].ty));
      expect(c).toBeGreaterThan(0.99);
    }
  });
  test('the joining road runs into the ring carriageway (no gap at the mouth)', () => {
    const { map, geom, junctions } = ringWithSpurs(5, [0, 3]);
    const net = getNet(map, 'road');
    const A = carriageHalfWidth(2);
    for (const j of junctions) {
      const spur = net.edges.find((e) => (e.a === j || e.b === j) && !Array.from(e.tiles).some((t) => map.tiles[t].rshape));
      expect(spur).toBeTruthy();
      const P = spur.pts, n = P.length;
      const [x, y] = spur.b === j ? [P[n - 2], P[n - 1]] : [P[0], P[1]];
      expect(ellipseDist(geom, x, y).d).toBeLessThan(A); // spur end lies inside the ring's road
    }
  });
  test('spurIntoRing stops inside the ring road, at most 0.9 tile in', () => {
    const g = [0, 0, 5, 5];
    const ext = spurIntoRing(-6, 0, 1, 0, g, 0.25, 0.25);
    const ex = ext[ext.length - 2];
    expect(ex).toBeGreaterThan(-5.25); expect(ex).toBeLessThan(-4.75);
    expect(spurIntoRing(-5, 0, 1, 0, g, 0.25, 0.25)).toEqual([]); // already on the ring centre line
    const far = spurIntoRing(-9, 0, 1, 0, g, 0.25, 0.25);
    expect(far[far.length - 2]).toBeCloseTo(-8.1, 6);
  });
  test('a junction with no shaped ring arms stays a normal node', () => {
    const { map, junctions } = ringWithSpurs(5, [0]);
    for (const t of map.tiles) delete t.rshape;
    const net = getNet(map, 'road');
    expect(net.through[junctions[0]]).toBe(0);
    expect(net.covered[junctions[0]]).toBe(0);
  });
});

describe('circle drawn over existing roads', () => {
  test('existing road tiles on the ring take its shape; a tile with its own shape keeps it', () => {
    const g = flatGame(), m = g.state.map, Wd = m.width;
    const cx = 30, cy = 24, R = 4;
    const { path, geom } = routeFor('circle', cx, cy, cx + R, cy);
    expect(g.buildRoad(cx - R - 3, cy, cx - R, cy, { roadType: 'street', lanes: 2 }).ok).toBe(true);
    const own = [9, 9, 2, 2];
    m.tiles[(cy - R) * Wd + cx].road = 4; m.tiles[(cy - R) * Wd + cx].rshape = own.slice();
    const res = g.buildRoadPath(path, { loop: true, shape: geom, roadType: 'street', lanes: 2 });
    expect(res.ok).toBe(true);
    expect(m.tiles[cy * Wd + cx - R].rshape).toEqual(geom); // existing spur end tile now on the ring
    expect(m.tiles[cy * Wd + cx - R - 1].rshape).toBeUndefined(); // off the ring: untouched
    expect(m.tiles[(cy - R) * Wd + cx].rshape).toEqual(own);
  });
});

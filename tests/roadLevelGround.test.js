/**
 * Circle / Curve "Level ground" (Road Builder > Draw > Ground): the ground under the road is levelled to one
 * height and the road built, as one action; the ghost is draped on the continuous terrain surface (or drawn at
 * the levelled height), so it matches the built road on slopes.
 */
import { test, expect, describe } from 'bun:test';
import { routeFor } from '../js/simulation/shapes.js';
import { levelSpec } from '../js/simulation/levelRoad.js';
import { planTerraform } from '../js/simulation/cmdTerraform.js';
import { planSummary } from '../js/renderer/layers/buildGhost.js';
import { drapeGhostPoints, ghostHeightAt } from '../js/renderer/layers/ghostRibbon.js';
import { HALF_H, HEIGHT_STEP } from '../js/renderer/iso.js';
import { flatGame } from './helpers.js';

const CX = 30, CY = 24, R = 4;
/** flatGame (height 1 over x4..60, y14..34) with a hill east of the circle centre: 2 at x>=31, 3 at x>=34. */
function hillGame() {
  const g = flatGame();
  const m = g.state.map;
  for (let y = 15; y <= 33; y++) for (let x = 31; x <= 59; x++) m.tiles[y * m.width + x].height = x >= 34 ? 3 : 2;
  return g;
}
const corners = (m, x, y) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([dx, dy]) => m.tiles[(y + dy) * m.width + x + dx].height);
const snapshot = (m) => m.tiles.map((t) => `${t.height}|${t.road | 0}`).join(',');

describe('levelSpec', () => {
  test('pins the four corner tiles of every path tile to the lower median height', () => {
    const g = hillGame(), m = g.state.map;
    const { path } = routeFor('circle', CX, CY, CX + R, CY);
    const lv = levelSpec(m, path);
    const keys = new Set(lv.tiles.map((t) => `${t.x},${t.y}`));
    for (const p of path) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) expect(keys.has(`${p.x + dx},${p.y + dy}`)).toBe(true);
    expect(keys.size).toBe(lv.tiles.length);
    const hs = lv.tiles.map((t) => m.tiles[t.y * m.width + t.x].height).sort((a, b) => a - b);
    expect(lv.height).toBe(hs[(hs.length - 1) >> 1]);
    expect(levelSpec(m, [])).toBe(null);
  });
  test('terraform level with opts.tiles pins only those tiles (others relax by the neighbour rule)', () => {
    const g = hillGame();
    const p = planTerraform(g.state, 'level', { x0: 34, y0: 20, x1: 35, y1: 20 }, { tiles: [{ x: 34, y: 20 }, { x: 35, y: 20 }], height: 1 });
    expect(p.ok).toBe(true);
    const to = new Map(p.changes.map((c) => [`${c.x},${c.y}`, c.to]));
    expect(to.get('34,20')).toBe(1);
    expect(to.get('35,20')).toBe(1);
    expect(to.get('36,20')).toBe(2); // cascade: neighbour within one level
    expect(planTerraform(g.state, 'level', { x0: 34, y0: 20, x1: 34, y1: 20 }, { tiles: [{ x: 34, y: 20 }], height: 9 }).ok).toBe(false);
  });
});

describe('buildRoadPath levelGround', () => {
  const opts = (r) => ({ loop: r.loop, shape: r.geom, roadType: 'street', lanes: 2, highway: false, levelGround: true });
  test('dry run: no mutation, plan marks levelled tiles, cost includes the terraforming', () => {
    const g = hillGame(), m = g.state.map;
    const r = routeFor('circle', CX, CY, CX + R, CY);
    const before = snapshot(m), money = g.state.company.money;
    const plain = g.buildRoadPath(r.path, { ...opts(r), levelGround: false, dryRun: true, plan: true });
    const res = g.buildRoadPath(r.path, { ...opts(r), dryRun: true, plan: true });
    expect(res.ok).toBe(true);
    expect(snapshot(m)).toBe(before);
    expect(g.state.company.money).toBe(money);
    expect(res.levelTiles).toBeGreaterThan(0);
    expect(res.levelCost).toBeGreaterThan(0);
    expect(res.cost).toBeCloseTo(plain.cost + res.levelCost, 6);
    expect(res.plan.some((p) => p.op === 'level' && p.kind === 'ground')).toBe(true);
    expect(planSummary(res.plan)).toMatch(/^Build: 32 road · Level ground: \d+ tiles$/);
  });
  test('build: every ring tile is flat at one height, road + shape stored, one undo restores the ground', () => {
    const g = hillGame(), m = g.state.map;
    const r = routeFor('circle', CX, CY, CX + R, CY);
    const before = snapshot(m), money = g.state.company.money;
    const res = g.buildRoadPath(r.path, opts(r));
    expect(res.ok).toBe(true);
    const H = res.levelHeight;
    for (const p of r.path) {
      const t = m.tiles[p.y * m.width + p.x];
      expect(t.road | 0).toBeGreaterThan(0);
      expect(t.rshape).toEqual(r.geom);
      expect(corners(m, p.x, p.y)).toEqual([H, H, H, H]);
    }
    expect(money - g.state.company.money).toBeCloseTo(res.cost, 6);
    // area covers the levelled ground (renderer refreshes heights there)
    expect(res.area.x0).toBeLessThanOrEqual(CX - R);
    expect(res.area.x1).toBeGreaterThanOrEqual(CX + R + 1);
    expect(g.undoLastBuild().ok).toBe(true);
    expect(snapshot(m)).toBe(before);
  });
  test('refused next to water: nothing changes and the reason is shown', () => {
    const g = hillGame(), m = g.state.map;
    m.tiles[(CY + R + 2) * m.width + CX].terrain = 'water';
    const r = routeFor('circle', CX, CY, CX + R, CY);
    const before = snapshot(m), money = g.state.company.money;
    const res = g.buildRoadPath(r.path, opts(r));
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/^Cannot level the ground: /);
    expect(snapshot(m)).toBe(before);
    expect(g.state.company.money).toBe(money);
  });
  test('beside water: levels to the shore height so the unchangeable shore tiles stay as they are', () => {
    const g = hillGame(), m = g.state.map;
    const r = routeFor('circle', CX, CY, CX + R, CY);
    expect(levelSpec(m, r.path).height).toBe(1); // dry land: the lower median
    // lake east of the ring: the corner tiles at x = CX+R+1 become shore (height 3, cannot change)
    for (let y = CY - R - 2; y <= CY + R + 2; y++) m.tiles[y * m.width + CX + R + 2].terrain = 'water';
    expect(levelSpec(m, r.path).height).toBe(3);
    const res = g.buildRoadPath(r.path, opts(r));
    expect(res.ok).toBe(true);
    for (const p of r.path) expect(corners(m, p.x, p.y)).toEqual([3, 3, 3, 3]);
  });
  test('flat ground: nothing to level, plain build', () => {
    const g = flatGame();
    const r = routeFor('circle', CX, CY, CX + R, CY);
    const res = g.buildRoadPath(r.path, opts(r));
    expect(res.ok).toBe(true);
    expect(res.levelTiles).toBe(0);
    expect(res.levelCost).toBe(0);
  });
});

describe('ghost drape', () => {
  // two-tile ramp: tile heights 0 then 1 (vertex (x,y) = tile (x,y) height)
  const heights = {
    surfaceH: (fx) => Math.max(0, Math.min(1, fx - 0.5)),
    tileCorners: () => [0, 0, 0, 0],
  };
  test('ghost height is the continuous terrain surface, not the rounded tile average', () => {
    expect(ghostHeightAt(heights, 0.9, 0)).toBeCloseTo(0.4, 9);
    expect(ghostHeightAt(heights, 1.1, 0)).toBeCloseTo(0.6, 9);
    expect(ghostHeightAt(null, 1, 1)).toBe(0);
  });
  test('long segments are subdivided and follow the surface; flatH draws at one height', () => {
    const scr = drapeGhostPoints(heights, [0, 0, 2, 0]);
    expect(scr.length / 2).toBe(9); // 2 tiles / 0.25
    for (let k = 0; k < scr.length; k += 2) {
      const x = (k / 2) * 0.25;
      expect(scr[k + 1]).toBeCloseTo(x * HALF_H - heights.surfaceH(x) * HEIGHT_STEP, 9);
    }
    const flat = drapeGhostPoints(heights, [0, 0, 2, 0], 2);
    for (let k = 0; k < flat.length; k += 2) expect(flat[k + 1]).toBeCloseTo((k / 2) * 0.25 * HALF_H - 2 * HEIGHT_STEP, 9);
  });
});

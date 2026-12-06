/** City Grid Road Builder (js/simulation/roadGrid.js) unit & integration tests. */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  GRID_MIN_SPACING,
  GRID_MAX_SPACING,
  GRID_DEFAULT_SPACING,
  gridLines,
  gridTiles,
  buildRoadGrid,
} from '../js/simulation/roadGrid.js';

const tileAt = (g, x, y) => g.state.map.tiles[y * g.state.map.width + x];
const ctxOf = (g) => ({ state: g.state, emit: () => {} });

describe('roadGrid constants & geometry', () => {
  test('exports expected spacing constants', () => {
    expect(GRID_MIN_SPACING).toBe(2);
    expect(GRID_MAX_SPACING).toBe(8);
    expect(GRID_DEFAULT_SPACING).toBe(4);
  });

  test('gridLines generates horizontal and vertical segments on exact multiples', () => {
    const segs = gridLines(10, 14, 18, 22, 4);
    expect(segs).toEqual([
      { x0: 10, y0: 14, x1: 18, y1: 14 },
      { x0: 10, y0: 18, x1: 18, y1: 18 },
      { x0: 10, y0: 22, x1: 18, y1: 22 },
      { x0: 10, y0: 14, x1: 10, y1: 22 },
      { x0: 14, y0: 14, x1: 14, y1: 22 },
      { x0: 18, y0: 14, x1: 18, y1: 22 },
    ]);
  });

  test('gridLines closes outer perimeter when dimensions are not multiples of spacing', () => {
    const segs = gridLines(10, 14, 17, 21, 4);
    const ys = segs.filter((s) => s.y0 === s.y1).map((s) => s.y0);
    const xs = segs.filter((s) => s.x0 === s.x1).map((s) => s.x0);
    expect(ys).toEqual([14, 18, 21]);
    expect(xs).toEqual([10, 14, 17]);
  });

  test('gridLines normalizes reversed drag corners and clamps spacing', () => {
    expect(gridLines(18, 22, 10, 14, 4)).toEqual(gridLines(10, 14, 18, 22, 4));
    const tight = gridLines(10, 14, 14, 18, 1); // clamped to GRID_MIN_SPACING (2)
    expect(tight.filter((s) => s.y0 === s.y1).map((s) => s.y0)).toEqual([14, 16, 18]);
    const wide = gridLines(10, 14, 26, 30, 99); // clamped to GRID_MAX_SPACING (8)
    expect(wide.filter((s) => s.y0 === s.y1).map((s) => s.y0)).toEqual([14, 22, 30]);
  });

  test('gridLines handles degenerate 1x1 and 1D strip rectangles', () => {
    expect(gridLines(10, 14, 10, 14)).toEqual([{ x0: 10, y0: 14, x1: 10, y1: 14 }]);
    expect(gridLines(10, 14, 16, 14)).toEqual([{ x0: 10, y0: 14, x1: 16, y1: 14 }]);
    expect(gridLines(10, 14, 10, 20)).toEqual([{ x0: 10, y0: 14, x1: 10, y1: 20 }]);
  });

  test('gridTiles returns deduplicated tile coordinates covering all grid lines', () => {
    const tiles = gridTiles(10, 14, 18, 22, 4);
    // 3 horizontal lines of 9 tiles + 3 vertical lines of 9 tiles - 9 intersections = 45
    expect(tiles.length).toBe(45);
    const keys = new Set(tiles.map((t) => `${t.x},${t.y}`));
    expect(keys.size).toBe(45);
    expect(keys.has('10,14')).toBe(true);
    expect(keys.has('14,18')).toBe(true);
    expect(keys.has('18,22')).toBe(true);
    expect(keys.has('12,16')).toBe(false); // interior block cell, not a road
  });
});

describe('buildRoadGrid', () => {
  test('dryRun computes cost, tiles, segments, plan, and area without mutating state', () => {
    const g = flatGame();
    const moneyBefore = g.state.company.money;
    const res = buildRoadGrid(ctxOf(g), 10, 14, 18, 22, { dryRun: true, plan: true });
    expect(res.ok).toBe(true);
    expect(res.cost).toBeGreaterThan(0);
    expect(res.tiles).toBe(45);
    expect(res.segments).toBe(6);
    expect(res.plan.length).toBe(45);
    expect(res.area).toEqual({ x0: 10, y0: 14, x1: 18, y1: 22 });
    // Live state must remain completely untouched
    expect(g.state.company.money).toBe(moneyBefore);
    for (const p of gridTiles(10, 14, 18, 22, 4)) {
      expect(tileAt(g, p.x, p.y).road | 0).toBe(0);
    }
  });

  test('live build matches dryRun, deducts exact cost, and forms closed perimeter + junctions', () => {
    const g = flatGame();
    const moneyBefore = g.state.company.money;
    const dry = buildRoadGrid(ctxOf(g), 10, 14, 18, 22, { dryRun: true, plan: true });
    const live = buildRoadGrid(ctxOf(g), 10, 14, 18, 22);
    expect(live.ok).toBe(true);
    expect(live.cost).toBe(dry.cost);
    expect(live.tiles).toBe(dry.tiles);
    expect(live.segments).toBe(6);
    expect(live.area).toEqual({ x0: 10, y0: 14, x1: 18, y1: 22 });
    expect(g.state.company.money).toBe(moneyBefore - live.cost);

    // Corners: NW (E|S=6), NE (W|S=12), SW (N|E=3), SE (N|W=9)
    expect(tileAt(g, 10, 14).road).toBe(6);
    expect(tileAt(g, 18, 14).road).toBe(12);
    expect(tileAt(g, 10, 22).road).toBe(3);
    expect(tileAt(g, 18, 22).road).toBe(9);
    // Center 4-way intersection: N|E|S|W = 15
    expect(tileAt(g, 14, 18).road).toBe(15);
    // Interior block tile remains empty
    expect(tileAt(g, 12, 16).road | 0).toBe(0);
  });

  test('supports custom spacing and closes non-multiple perimeter cleanly', () => {
    const g = flatGame();
    const res = buildRoadGrid(ctxOf(g), 10, 14, 17, 21, { spacing: 3 });
    expect(res.ok).toBe(true);
    // xs = [10, 13, 16, 17], ys = [14, 17, 20, 21] -> 8 segments
    expect(res.segments).toBe(8);
    expect(tileAt(g, 17, 21).road).toBe(9); // closed SE corner (N|W)
    expect(tileAt(g, 10, 21).road).toBe(3); // closed SW corner (N|E)
    expect(tileAt(g, 17, 14).road).toBe(12); // closed NE corner (W|S)
  });

  test('supports roadType="avenue" and sets 4 lanes + roadType on every built tile', () => {
    const gPlain = flatGame();
    const plain = buildRoadGrid(ctxOf(gPlain), 10, 14, 18, 22);
    const g = flatGame();
    const res = buildRoadGrid(ctxOf(g), 10, 14, 18, 22, { roadType: 'avenue' });
    expect(res.ok).toBe(true);
    expect(res.cost).toBeGreaterThan(plain.cost);
    for (const p of gridTiles(10, 14, 18, 22, 4)) {
      const t = tileAt(g, p.x, p.y);
      expect(t.road).toBeGreaterThan(0);
      expect(t.roadType).toBe('avenue');
      expect(t.roadLanes).toBe(4);
      expect(t.highway).toBeUndefined();
    }
  });

  test('insufficient money rolls back atomically with zero road tiles and zero spend', () => {
    const g = flatGame();
    const dry = buildRoadGrid(ctxOf(g), 10, 14, 18, 22, { dryRun: true });
    expect(dry.ok).toBe(true);
    // Give enough money for ~half the grid, but strictly less than the full grid
    const partialBudget = Math.floor(dry.cost / 2);
    g.state.company.money = partialBudget;

    const live = buildRoadGrid(ctxOf(g), 10, 14, 18, 22);
    expect(live.ok).toBe(false);
    expect(live.error).toBe('Not enough money');
    expect(g.state.company.money).toBe(partialBudget);
    for (const p of gridTiles(10, 14, 18, 22, 4)) {
      expect(tileAt(g, p.x, p.y).road | 0).toBe(0);
    }
  });

  test('upgrade=true upgrades an existing street grid in place to boulevard', () => {
    const g = flatGame();
    expect(buildRoadGrid(ctxOf(g), 10, 14, 18, 22).ok).toBe(true);
    const up = buildRoadGrid(ctxOf(g), 10, 14, 18, 22, { roadType: 'boulevard', upgrade: true });
    expect(up.ok).toBe(true);
    expect(up.tiles).toBe(45);
    for (const p of gridTiles(10, 14, 18, 22, 4)) {
      const t = tileAt(g, p.x, p.y);
      expect(t.roadType).toBe('boulevard');
      expect(t.roadLanes).toBe(6);
    }
  });

  test('rejects out-of-bounds coordinates and already-built grids', () => {
    const g = flatGame();
    expect(buildRoadGrid(ctxOf(g), -1, 14, 18, 22).ok).toBe(false);
    expect(buildRoadGrid(ctxOf(g), 10, 14, 18, 22).ok).toBe(true);
    const again = buildRoadGrid(ctxOf(g), 10, 14, 18, 22);
    expect(again.ok).toBe(false);
  });
});

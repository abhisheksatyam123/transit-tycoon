/**
 * Tests for Package 2 of the Trafficity parity upgrade:
 *  - Multi-size roundabouts (2x2 / 3x3 / 5x5) + Cloverleaf & Trumpet interchanges (trafficPrefabs.js)
 *  - Deterministic build undo stack (buildUndo.js)
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { findPath } from '../js/simulation/pathfinder.js';
import {
  buildRoundaboutSized,
  buildCloverleafInterchange,
  buildTrumpetInterchange,
} from '../js/simulation/trafficPrefabs.js';
import {
  MAX_UNDO_ENTRIES,
  captureTileRegion,
  recordBuildUndo,
  undoLastBuild,
  getUndoHistory,
} from '../js/simulation/buildUndo.js';

describe('trafficPrefabs — multi-size roundabouts and highway interchanges', () => {
  test('buildRoundaboutSized supports size 2 (2x2 mini), 3 (3x3 standard), and 5 (5x5 grand with stubs)', () => {
    const g = flatGame();
    const s = g.state;

    // 2x2 mini roundabout at (10, 20)
    const cash0 = s.company.money;
    const r2 = buildRoundaboutSized(s, s.company, 10, 20, 2);
    expect(r2.ok).toBe(true);
    expect(r2.size).toBe(2);
    expect(s.company.money).toBe(cash0 - r2.cost);
    for (const [x, y] of [[10, 20], [11, 20], [11, 21], [10, 21]]) {
      expect(g.tile(x, y).trafficControl).toBe('roundabout');
      expect(g.tile(x, y).roundabout).toBe(1);
      expect(g.tile(x, y).road).toBeGreaterThan(0);
    }
    // Verify 2x2 bitmasks form a closed loop (E|S=6, W|S=12, N|W=9, N|E=3)
    expect(g.tile(10, 20).road).toBe(2 | 4);
    expect(g.tile(11, 20).road).toBe(8 | 4);
    expect(g.tile(11, 21).road).toBe(1 | 8);
    expect(g.tile(10, 21).road).toBe(1 | 2);

    // 3x3 standard roundabout at (20, 20)
    const cash1 = s.company.money;
    const r3 = buildRoundaboutSized(s, s.company, 20, 20, 3);
    expect(r3.ok).toBe(true);
    expect(r3.size).toBe(3);
    expect(s.company.money).toBe(cash1 - r3.cost);
    expect(g.tile(20, 20).roundaboutIsland).toBe(1);
    expect(g.tile(20, 20).road).toBe(0);
    expect(g.tile(20, 19).trafficControl).toBe('roundabout');
    expect(g.tile(20, 19).highway).toBe(1);

    // 5x5 grand highway roundabout at (35, 22)
    const cash2 = s.company.money;
    const r5 = buildRoundaboutSized(s, s.company, 35, 22, 5);
    expect(r5.ok).toBe(true);
    expect(r5.size).toBe(5);
    expect(s.company.money).toBe(cash2 - r5.cost);
    // 3x3 central island clear
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        expect(g.tile(35 + dx, 22 + dy).roundaboutIsland).toBe(1);
        expect(g.tile(35 + dx, 22 + dy).road).toBe(0);
      }
    }
    // Outer ring has trafficControl='roundabout' & highway=1
    expect(g.tile(35, 20).trafficControl).toBe('roundabout');
    expect(g.tile(35, 20).highway).toBe(1);
    // Cardinal approach stubs at ±3 are built as 4-lane highways connected to the ring
    expect(g.tile(35, 19).highway).toBe(1);
    expect((g.tile(35, 19).road & 4) !== 0).toBe(true);
    expect((g.tile(35, 20).road & 1) !== 0).toBe(true);
    expect(g.tile(38, 22).highway).toBe(1);
    expect(g.tile(35, 25).highway).toBe(1);
    expect(g.tile(32, 22).highway).toBe(1);

    // Unsupported size rejected cleanly
    expect(buildRoundaboutSized(s, s.company, 45, 22, 4).ok).toBe(false);
  });

  test('buildCloverleafInterchange builds 7x7 4-lane highway axes + 4 quadrant loop ramps', () => {
    const g = flatGame();
    const s = g.state;
    const cashBefore = s.company.money;
    const res = buildCloverleafInterchange(s, s.company, 25, 24);
    expect(res.ok).toBe(true);
    expect(res.kind).toBe('cloverleaf');
    expect(s.company.money).toBe(cashBefore - res.cost);

    // N-S and E-W axes (7 tiles each) are 4-lane highways
    for (let d = -3; d <= 3; d++) {
      expect(g.tile(25, 24 + d).highway).toBe(1);
      expect(g.tile(25, 24 + d).road).toBeGreaterThan(0);
      expect(g.tile(25 + d, 24).highway).toBe(1);
      expect(g.tile(25 + d, 24).road).toBeGreaterThan(0);
    }
    // All 4 quadrant loop ramps exist and are navigable from North approach to East exit
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      expect(g.tile(25 + sx * 2, 24 + sy * 2).highway).toBe(1);
      expect(g.tile(25 + sx * 2, 24 + sy * 2).road).toBeGreaterThan(0);
    }
    const route = findPath(s.map, { x: 25, y: 21 }, [{ x: 28, y: 24 }], 'road');
    expect(route).not.toBeNull();
    expect(route[0]).toEqual({ x: 25, y: 21 });
    expect(route[route.length - 1]).toEqual({ x: 28, y: 24 });
  });

  test('buildTrumpetInterchange builds 5x5 T-junction with curved loop ramp across stemDirs', () => {
    const g = flatGame();
    const s = g.state;
    const cashBefore = s.company.money;
    const res = buildTrumpetInterchange(s, s.company, 20, 22, 'S');
    expect(res.ok).toBe(true);
    expect(res.kind).toBe('trumpet');
    expect(res.stemDir).toBe('S');
    expect(s.company.money).toBe(cashBefore - res.cost);

    // Mainline E-W and South stem are highways
    for (let dx = -2; dx <= 2; dx++) expect(g.tile(20 + dx, 22).highway).toBe(1);
    expect(g.tile(20, 24).highway).toBe(1);
    // Curved loop ramp on north-east bell
    expect(g.tile(20, 20).highway).toBe(1);
    expect(g.tile(22, 20).highway).toBe(1);
    // Navigable from West mainline to South stem
    const route = findPath(s.map, { x: 18, y: 22 }, [{ x: 20, y: 24 }], 'road');
    expect(route).not.toBeNull();

    // Rotated East stemDir works cleanly
    const resE = buildTrumpetInterchange(s, s.company, 35, 22, 'E');
    expect(resE.ok).toBe(true);
    expect(g.tile(37, 22).highway).toBe(1);
    const routeE = findPath(s.map, { x: 35, y: 20 }, [{ x: 37, y: 22 }], 'road');
    expect(routeE).not.toBeNull();
  });
});

describe('buildUndo — deterministic build undo stack', () => {
  test('state.undoStack stays absent until first recordBuildUndo call (lazy init)', () => {
    const g = flatGame();
    expect('undoStack' in g.state).toBe(false);
    expect(getUndoHistory(g.state)).toEqual([]);
    expect('undoStack' in g.state).toBe(false);
    const emptyUndo = undoLastBuild(g.state, g.state.company);
    expect(emptyUndo.ok).toBe(false);
  });

  test('captureTileRegion + recordBuildUndo + undoLastBuild restores tiles and refunds cash', () => {
    const g = flatGame();
    const s = g.state;
    const coords = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) coords.push({ x: 20 + dx, y: 20 + dy });
    }
    const snap = captureTileRegion(s, coords);
    expect(snap.length).toBe(9);

    const cashBefore = s.company.money;
    const built = buildRoundaboutSized(s, s.company, 20, 20, 3);
    expect(built.ok).toBe(true);
    expect(s.company.money).toBe(cashBefore - built.cost);
    expect(g.tile(20, 19).trafficControl).toBe('roundabout');
    expect(g.tile(20, 20).roundaboutIsland).toBe(1);

    recordBuildUndo(s, s.company, 'Build 3x3 Roundabout', snap, cashBefore);
    const hist = getUndoHistory(s);
    expect(hist.length).toBe(1);
    expect(hist[0].label).toBe('Build 3x3 Roundabout');
    expect(hist[0].tileCount).toBe(9);
    expect(hist[0].cost).toBe(built.cost);

    const undone = undoLastBuild(s, s.company);
    expect(undone.ok).toBe(true);
    expect(undone.label).toBe('Build 3x3 Roundabout');
    expect(undone.restoredTiles).toBe(9);
    expect(undone.refunded).toBe(built.cost);
    expect(s.company.money).toBe(cashBefore);
    expect(g.tile(20, 19).road).toBe(0);
    expect(g.tile(20, 19).highway).toBeUndefined();
    expect(g.tile(20, 19).trafficControl).toBeUndefined();
    expect(g.tile(20, 20).roundaboutIsland).toBeUndefined();
    expect(getUndoHistory(s)).toEqual([]);
  });

  test('undoStack enforces MAX_UNDO_ENTRIES = 30 cap deterministically', () => {
    const g = flatGame();
    const s = g.state;
    expect(MAX_UNDO_ENTRIES).toBe(30);
    for (let i = 1; i <= 35; i++) {
      const snap = captureTileRegion(s, [{ x: 10, y: 20 }]);
      recordBuildUndo(s, s.company, `Build #${i}`, snap, s.company.money);
    }
    const hist = getUndoHistory(s);
    expect(hist.length).toBe(MAX_UNDO_ENTRIES);
    expect(hist[0].label).toBe('Build #6');
    expect(hist[hist.length - 1].label).toBe('Build #35');
  });
});

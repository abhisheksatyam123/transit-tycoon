/** Unit tests for Track 3 Trafficity-parity Keep-Clear Junction Boxes and Automatic Road-Hierarchy Priority. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  CATEGORY_RANK,
  setKeepClear,
  getHierarchyPriority,
  configureTrafficLight,
  canCrossJunction,
  getJunctionInfo,
} from '../js/simulation/trafficSignals.js';

/** Build a 4-way road junction centered at (cx, cy) with 2-tile arms in each cardinal direction. */
function buildCrossroad(game, cx, cy) {
  expect(game.buildRoad(cx - 2, cy, cx + 2, cy).ok).toBe(true);
  expect(game.buildRoad(cx, cy - 2, cx, cy + 2).ok).toBe(true);
}

describe('keepClear — setKeepClear & junction blocking', () => {
  test('setKeepClear validates bounds and road presence, and toggles tile.keepClear lazily', () => {
    const g = flatGame();
    // Out of bounds
    expect(setKeepClear(g.state, -1, 10, true).ok).toBe(false);
    expect(setKeepClear(g.state, 999, 10, true).ok).toBe(false);
    // No road
    expect(setKeepClear(g.state, 15, 20, true).ok).toBe(false);

    buildCrossroad(g, 15, 20);
    const tile = g.tile(15, 20);
    expect('keepClear' in tile).toBe(false);

    // Enable
    const on = setKeepClear(g.state, 15, 20, true);
    expect(on).toEqual({ ok: true, x: 15, y: 20, keepClear: true });
    expect(tile.keepClear).toBe(1);

    // Disable removes property lazily
    const off = setKeepClear(g.state, 15, 20, false);
    expect(off).toEqual({ ok: true, x: 15, y: 20, keepClear: false });
    expect('keepClear' in tile).toBe(false);
  });

  test('canCrossJunction blocks entry when keepClear === 1 and opts.exitBlocked === true before signal/priority checks', () => {
    const g = flatGame();
    buildCrossroad(g, 20, 20);
    expect(setKeepClear(g.state, 20, 20, true).ok).toBe(true);

    // Uncontrolled junction with exitBlocked
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 0, { exitBlocked: true })).toEqual({
      allowed: false,
      reason: 'keep_clear_blocked',
    });

    // Backward-compatible when opts omitted or exitBlocked is false
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 0)).toEqual({
      allowed: true,
      reason: 'uncontrolled',
    });
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 0, { exitBlocked: false })).toEqual({
      allowed: true,
      reason: 'uncontrolled',
    });

    // Blocks even on a green traffic light
    configureTrafficLight(g.state, 20, 20, { enableIfUnset: true, nsTicks: 32, ewTicks: 32 });
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 0)).toEqual({
      allowed: true,
      reason: 'ns_green',
    });
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 0, { exitBlocked: true })).toEqual({
      allowed: false,
      reason: 'keep_clear_blocked',
    });

    // Disabling keepClear allows crossing even if exitBlocked is passed
    expect(setKeepClear(g.state, 20, 20, false).ok).toBe(true);
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 0, { exitBlocked: true })).toEqual({
      allowed: true,
      reason: 'ns_green',
    });
  });
});

describe('hierarchyPriority — CATEGORY_RANK, getHierarchyPriority, and opt-in yielding', () => {
  test('CATEGORY_RANK defines urban < arterial < highway', () => {
    expect(CATEGORY_RANK).toEqual({ urban: 1, arterial: 2, highway: 3 });
  });

  test('getHierarchyPriority compares N/S vs E/W connected neighbor road categories', () => {
    const g = flatGame();
    buildCrossroad(g, 20, 20);

    // Default streets on both axes -> equal rank -> 'none'
    expect(getHierarchyPriority(g.state, 20, 20)).toBe('none');

    // Highway on N-S vs street on E-W -> 'ns_priority'
    g.tile(20, 19).roadType = 'highway';
    g.tile(20, 21).roadType = 'highway';
    expect(getHierarchyPriority(g.state, 20, 20)).toBe('ns_priority');

    // Equal highways on both axes -> 'none'
    g.tile(19, 20).roadType = 'highway';
    g.tile(21, 20).roadType = 'highway';
    expect(getHierarchyPriority(g.state, 20, 20)).toBe('none');

    // Arterial (avenue) on E-W vs street on N-S -> 'ew_priority'
    g.tile(20, 19).roadType = 'street';
    g.tile(20, 21).roadType = 'street';
    g.tile(19, 20).roadType = 'avenue';
    g.tile(21, 20).roadType = 'avenue';
    expect(getHierarchyPriority(g.state, 20, 20)).toBe('ew_priority');

    // Highway on N-S beats boulevard (arterial) on E-W -> 'ns_priority'
    g.tile(20, 19).roadType = 'highway';
    g.tile(19, 20).roadType = 'boulevard';
    g.tile(21, 20).roadType = 'boulevard';
    expect(getHierarchyPriority(g.state, 20, 20)).toBe('ns_priority');

    // Straight road (single axis), empty tile, and out-of-bounds -> 'none'
    expect(getHierarchyPriority(g.state, 20, 19)).toBe('none');
    expect(getHierarchyPriority(g.state, 5, 5)).toBe('none');
    expect(getHierarchyPriority(g.state, -1, 20)).toBe('none');
  });

  test('canCrossJunction applies automatic hierarchy priority only when uncontrolled and opts.useHierarchyPriority is true', () => {
    const g = flatGame();
    buildCrossroad(g, 20, 20);
    g.tile(20, 19).roadType = 'highway';
    g.tile(20, 21).roadType = 'highway';

    // Default (no opt-in): uncontrolled returns allowed/uncontrolled for both axes
    expect(canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, 3)).toEqual({
      allowed: true,
      reason: 'uncontrolled',
    });

    // Opt-in: N-S highway gets priority; E-W street yields on tick % 16 < 10 and passes on >= 10
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 3, { useHierarchyPriority: true })).toEqual({
      allowed: true,
      reason: 'hierarchy_priority_axis',
    });
    expect(canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, 3, { useHierarchyPriority: true })).toEqual({
      allowed: false,
      reason: 'hierarchy_yield_to_ns',
    });
    expect(canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, 12, { useHierarchyPriority: true })).toEqual({
      allowed: true,
      reason: 'yield_gap',
    });

    // E-W arterial vs N-S street
    g.tile(20, 19).roadType = 'street';
    g.tile(20, 21).roadType = 'street';
    g.tile(19, 20).roadType = 'avenue';
    g.tile(21, 20).roadType = 'avenue';

    expect(canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, 4, { useHierarchyPriority: true })).toEqual({
      allowed: true,
      reason: 'hierarchy_priority_axis',
    });
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 4, { useHierarchyPriority: true })).toEqual({
      allowed: false,
      reason: 'hierarchy_yield_to_ew',
    });
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 10, { useHierarchyPriority: true })).toEqual({
      allowed: true,
      reason: 'yield_gap',
    });
  });

  test('getJunctionInfo exposes keepClear, hierarchyPriority, and roadMask', () => {
    const g = flatGame();
    buildCrossroad(g, 20, 20);
    g.tile(20, 19).roadType = 'avenue';
    g.tile(20, 21).roadType = 'avenue';

    const before = getJunctionInfo(g.state, 20, 20);
    expect(before.keepClear).toBe(false);
    expect(before.hierarchyPriority).toBe('ns_priority');
    expect(before.roadMask).toBe(15);

    expect(setKeepClear(g.state, 20, 20, true).ok).toBe(true);
    const after = getJunctionInfo(g.state, 20, 20);
    expect(after.keepClear).toBe(true);
    expect(after.hierarchyPriority).toBe('ns_priority');
    expect(after.roadMask).toBe(15);

    const empty = getJunctionInfo(g.state, 5, 5);
    expect(empty.keepClear).toBe(false);
    expect(empty.hierarchyPriority).toBe('none');
    expect(empty.roadMask).toBe(0);
  });
});

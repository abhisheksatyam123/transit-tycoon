/** Tests for Junction Inspector turn-rule exposure in getJunctionInfo and No-Left bitmask toggling. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { getJunctionInfo } from '../js/simulation/trafficSignals.js';
import {
  TURN_LEFT,
  TURN_STRAIGHT,
  TURN_RIGHT,
  TURN_ALL,
  isTurnAllowed,
} from '../js/simulation/laneControl.js';

function buildCrossroad(game, cx, cy) {
  expect(game.buildRoad(cx - 2, cy, cx + 2, cy).ok).toBe(true);
  expect(game.buildRoad(cx, cy - 2, cx, cy + 2).ok).toBe(true);
}

describe('junction turn rules exposure and No-Left toggle', () => {
  test('getJunctionInfo exposes a copy of tile.turnRules or null', () => {
    const g = flatGame();
    buildCrossroad(g, 16, 20);

    const initial = getJunctionInfo(g.state, 16, 20);
    expect(initial).not.toBeNull();
    expect(initial.isJunction).toBe(true);
    expect(initial.turnRules).toBeNull();
    expect(initial.turnRestrictions).toBeNull();

    expect(g.setTurnRestriction(16, 20, 'N', TURN_STRAIGHT | TURN_RIGHT).ok).toBe(true);
    const restricted = getJunctionInfo(g.state, 16, 20);
    expect(restricted.turnRules).toEqual({ N: TURN_STRAIGHT | TURN_RIGHT });

    // Mutating the snapshot must not mutate tile state
    restricted.turnRules.N = 0;
    expect(g.tile(16, 20).turnRules).toEqual({ N: TURN_STRAIGHT | TURN_RIGHT });

    expect(g.setTurnRestriction(16, 20, 'N', TURN_ALL).ok).toBe(true);
    const cleared = getJunctionInfo(g.state, 16, 20);
    expect(cleared.turnRules).toBeNull();
  });

  test('toggling No Left twice restricts only left turns then restores TURN_ALL', () => {
    const g = flatGame();
    buildCrossroad(g, 16, 20);
    const tile = g.tile(16, 20);

    const readMask = (dir) => getJunctionInfo(g.state, 16, 20).turnRules?.[dir] ?? TURN_ALL;
    const isNoLeftActive = (dir) => (readMask(dir) & TURN_LEFT) === 0;
    const toggleNoLeft = (dir) => {
      const mask = readMask(dir);
      return g.setTurnRestriction(16, 20, dir, mask ^ TURN_LEFT);
    };

    expect(isNoLeftActive('N')).toBe(false);
    expect(isTurnAllowed(tile, 'N', 'E')).toBe(true); // left
    expect(isTurnAllowed(tile, 'N', 'S')).toBe(true); // straight
    expect(isTurnAllowed(tile, 'N', 'W')).toBe(true); // right

    // First toggle: disallow left turn while keeping straight and right allowed
    expect(toggleNoLeft('N').ok).toBe(true);
    expect(getJunctionInfo(g.state, 16, 20).turnRules).toEqual({ N: TURN_STRAIGHT | TURN_RIGHT });
    expect(isNoLeftActive('N')).toBe(true);
    expect(isTurnAllowed(tile, 'N', 'E')).toBe(false); // left blocked
    expect(isTurnAllowed(tile, 'N', 'S')).toBe(true);  // straight allowed
    expect(isTurnAllowed(tile, 'N', 'W')).toBe(true);  // right allowed

    // Second toggle: restore TURN_ALL and clear tile.turnRules
    expect(toggleNoLeft('N').ok).toBe(true);
    expect(tile.turnRules).toBeUndefined();
    expect(getJunctionInfo(g.state, 16, 20).turnRules).toBeNull();
    expect(isNoLeftActive('N')).toBe(false);
    expect(isTurnAllowed(tile, 'N', 'E')).toBe(true);
    expect(isTurnAllowed(tile, 'N', 'S')).toBe(true);
    expect(isTurnAllowed(tile, 'N', 'W')).toBe(true);
  });

  test('toggling No Left twice preserves other existing turn restrictions on the same approach', () => {
    const g = flatGame();
    buildCrossroad(g, 16, 20);
    const tile = g.tile(16, 20);

    // Pre-existing No-Right restriction on East approach
    expect(g.setTurnRestriction(16, 20, 'E', TURN_LEFT | TURN_STRAIGHT).ok).toBe(true);

    const readMask = (dir) => getJunctionInfo(g.state, 16, 20).turnRules?.[dir] ?? TURN_ALL;
    const toggleNoLeft = (dir) => g.setTurnRestriction(16, 20, dir, readMask(dir) ^ TURN_LEFT);

    expect(toggleNoLeft('E').ok).toBe(true);
    expect(readMask('E')).toBe(TURN_STRAIGHT);
    expect((readMask('E') & TURN_LEFT) === 0).toBe(true);
    expect(isTurnAllowed(tile, 'E', 'S')).toBe(false); // left
    expect(isTurnAllowed(tile, 'E', 'W')).toBe(true);  // straight
    expect(isTurnAllowed(tile, 'E', 'N')).toBe(false); // right still blocked

    expect(toggleNoLeft('E').ok).toBe(true);
    expect(readMask('E')).toBe(TURN_LEFT | TURN_STRAIGHT);
    expect((readMask('E') & TURN_LEFT) === 0).toBe(false);
    expect(isTurnAllowed(tile, 'E', 'S')).toBe(true);  // left restored
    expect(isTurnAllowed(tile, 'E', 'W')).toBe(true);  // straight
    expect(isTurnAllowed(tile, 'E', 'N')).toBe(false); // right still blocked
  });
});

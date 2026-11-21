/**
 * Package 2 (Round 16) tests:
 *  - Moskva River passenger ferries (`buildMoskvaRiverFerries`)
 *  - Moscow ring-road 3x3 roundabouts (`buildMoscowRingRoundabouts`)
 *  - Live Moscow scenario smoke test
 */
import '../js/simulation/scenarios/moscowData.js';
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { createMap } from '../js/simulation/map.js';
import { runDiagnostics } from '../js/simulation/diagnostics.js';
import { buildScenario } from '../js/simulation/scenarios/index.js';
import { MOSCOW } from '../js/config/maps/moscow.js';
import {
  buildMoskvaRiverFerries,
  buildMoscowRingRoundabouts,
  MOSCOW_FERRY_MODEL_ID,
  DEFAULT_DOCK_MIN_SPACING,
  DEFAULT_MAX_DOCKS,
  DEFAULT_FERRY_COUNT,
  DEFAULT_MAX_ROUNDABOUTS,
  DEFAULT_ROUNDABOUT_MIN_SPACING,
} from '../js/simulation/scenarios/moscowRiverAndPlazas.js';

/** Build a synthetic river-channel game with a 4-tile-wide navigable river across the map. */
function makeRiverChannelGame(width = 72, height = 40) {
  const game = Game.create({ seed: 11, width, height });
  const map = createMap(width, height);
  // Carve a horizontal river channel along y = 18..21 from x = 4..width-5
  for (let y = 18; y <= 21; y++) {
    for (let x = 4; x < width - 4; x++) {
      map.tiles[y * width + x].terrain = 'water';
    }
  }
  game.state.map = map;
  game.state.company.money = 1_000_000;
  return game;
}

/** Link a straight horizontal road segment from x0..x1 at row y. */
function layH(map, x0, x1, y, flags = null) {
  const W = map.width;
  for (let x = x0; x <= x1; x++) {
    const t = map.tiles[y * W + x];
    if (x > x0) t.road |= 8;
    if (x < x1) t.road |= 2;
    if (flags) Object.assign(t, flags);
  }
}

/** Link a straight vertical road segment from y0..y1 at column x. */
function layV(map, x, y0, y1, flags = null) {
  const W = map.width;
  for (let y = y0; y <= y1; y++) {
    const t = map.tiles[y * W + x];
    if (y > y0) t.road |= 1;
    if (y < y1) t.road |= 4;
    if (flags) Object.assign(t, flags);
  }
}

/** Build a synthetic road-grid state with major avenues intersecting every `pitch` tiles. */
function makeRoadGridState(width = 110, height = 110, pitch = 28) {
  const map = createMap(width, height);
  for (let y = 14; y < height - 6; y += pitch) {
    layH(map, 4, width - 5, y, { avenue: 1 });
  }
  for (let x = 14; x < width - 6; x += pitch) {
    layV(map, x, 4, height - 5, { highway: 1 });
  }
  return { map, tick: 0 };
}

describe('moscowRiverAndPlazas — buildMoskvaRiverFerries', () => {
  test('places well-spaced river piers, 1 ship depot, and 2 moving passenger ferries on a river channel', () => {
    const game = makeRiverChannelGame(72, 40);
    const kremlin = { x: 36, y: 16 };
    const log = [];

    const res = buildMoskvaRiverFerries(game, kremlin, log);

    expect(res.docks.length).toBeGreaterThanOrEqual(3);
    expect(res.docks.length).toBeLessThanOrEqual(DEFAULT_MAX_DOCKS);
    expect(res.depotId).not.toBeNull();
    expect(res.ferries.length).toBe(DEFAULT_FERRY_COUNT);

    // Every pair of docks respects >= 14-tile spacing
    for (let i = 0; i < res.docks.length; i++) {
      for (let j = i + 1; j < res.docks.length; j++) {
        const d = Math.hypot(res.docks[i].x - res.docks[j].x, res.docks[i].y - res.docks[j].y);
        expect(d).toBeGreaterThanOrEqual(DEFAULT_DOCK_MIN_SPACING);
      }
    }

    // Verify ship depot exists on water
    const depot = game.state.depots.find((d) => d.id === res.depotId);
    expect(depot).toBeDefined();
    expect(depot.kind).toBe('ship');
    expect(game.state.map.tiles[depot.y * game.state.map.width + depot.x].terrain).toBe('water');

    // Verify ferries use passenger ship model, have all dock orders, and move when stepped
    const initialPos = new Map();
    for (const f of res.ferries) {
      expect(f.modelId).toBe(MOSCOW_FERRY_MODEL_ID);
      const v = game.state.vehicles.find((q) => q.id === f.id);
      expect(v).toBeDefined();
      expect(v.kind).toBe('ship');
      expect(v.orders.length).toBe(res.docks.length);
      expect(v.state).not.toBe('stopped');
      initialPos.set(v.id, `${v.tx},${v.ty}`);
    }

    // Step simulation and confirm ferries navigate along the river without getting lost
    for (let i = 0; i < 120; i++) game.step();
    let moved = 0;
    for (const f of res.ferries) {
      const v = game.state.vehicles.find((q) => q.id === f.id);
      expect(v.state).not.toBe('lost');
      if (`${v.tx},${v.ty}` !== initialPos.get(v.id)) moved++;
    }
    expect(moved).toBe(DEFAULT_FERRY_COUNT);
    expect(log.length).toBe(1);
    expect(log[0]).toContain('Moskva River');
  });

  test('skips gracefully without throwing when no water/river exists', () => {
    const game = Game.create({ seed: 5, width: 32, height: 32 });
    game.state.map = createMap(32, 32);
    const log = [];

    const res = buildMoskvaRiverFerries(game, { x: 16, y: 16 }, log);
    expect(res).toEqual({ docks: [], ferries: [], depotId: null });
    expect(log.length).toBe(1);

    // Also handles null/invalid game safely
    expect(buildMoskvaRiverFerries(null, null)).toEqual({ docks: [], ferries: [], depotId: null });
  });
});

describe('moscowRiverAndPlazas — buildMoscowRingRoundabouts', () => {
  test('places up to 5 well-spaced 3x3 roundabouts with trafficControl === roundabout on a road grid', () => {
    const state = makeRoadGridState(110, 110, 28);
    const { map } = state;

    // Block one junction with a building in its 3x3 and another with a tunnel to verify exclusions
    map.tiles[14 * map.width + 15].building = { type: 'house' };
    map.tiles[42 * map.width + 14].tunnel = 1;

    const log = [];
    const res = buildMoscowRingRoundabouts(state, { x: 55, y: 55 }, log);

    expect(res.roundabouts.length).toBe(DEFAULT_MAX_ROUNDABOUTS);
    expect(log.length).toBe(1);

    // Exclusions respected
    expect(map.tiles[14 * map.width + 14].roundaboutIsland).toBeUndefined();
    expect(map.tiles[42 * map.width + 14].roundaboutIsland).toBeUndefined();

    // Spacing >= 24 tiles and valid 3x3 ring geometry with trafficControl === 'roundabout'
    for (let i = 0; i < res.roundabouts.length; i++) {
      const rb = res.roundabouts[i];
      expect(rb.size).toBe(3);
      const center = map.tiles[rb.cy * map.width + rb.cx];
      expect(center.roundaboutIsland).toBe(1);
      expect(center.road).toBe(0);

      const ringOffsets = [
        [-1, -1], [0, -1], [1, -1],
        [1, 0], [1, 1], [0, 1],
        [-1, 1], [-1, 0],
      ];
      for (const [dx, dy] of ringOffsets) {
        const rt = map.tiles[(rb.cy + dy) * map.width + (rb.cx + dx)];
        expect(rt.roundabout).toBe(1);
        expect(rt.trafficControl).toBe('roundabout');
        expect(rt.road).toBeGreaterThan(0);
      }

      for (let j = i + 1; j < res.roundabouts.length; j++) {
        const other = res.roundabouts[j];
        expect(Math.hypot(rb.cx - other.cx, rb.cy - other.cy)).toBeGreaterThanOrEqual(DEFAULT_ROUNDABOUT_MIN_SPACING);
      }
    }
  });

  test('handles empty/invalid states cleanly', () => {
    expect(buildMoscowRingRoundabouts(null, null)).toEqual({ roundabouts: [] });
    const emptyState = { map: createMap(24, 24), tick: 0 };
    expect(buildMoscowRingRoundabouts(emptyState, { x: 12, y: 12 })).toEqual({ roundabouts: [] });
  });
});

describe('moscowRiverAndPlazas — live Moscow scenario smoke check', () => {
  test('builds Moskva River ferries and ring-road roundabouts on baked MOSCOW with zero error diagnostics', () => {
    const game = Game.create({ seed: 1, width: 40, height: 40 });
    buildScenario('moscow', game, MOSCOW);
    const kremlin = game.state.scenarioMeta.focus;
    const moneyBeforeRoundabouts = game.state.company.money;
    const log = [];

    const rbRes = buildMoscowRingRoundabouts(game.state, kremlin, log);
    expect(rbRes.roundabouts.length).toBeGreaterThanOrEqual(3);
    expect(rbRes.roundabouts.length).toBeLessThanOrEqual(DEFAULT_MAX_ROUNDABOUTS);
    // Free scenario placement does not charge company money
    expect(game.state.company.money).toBe(moneyBeforeRoundabouts);

    const ferryRes = buildMoskvaRiverFerries(game, kremlin, log);
    expect(ferryRes.docks.length).toBeGreaterThanOrEqual(2);
    expect(ferryRes.docks.length).toBeLessThanOrEqual(DEFAULT_MAX_DOCKS);
    expect(ferryRes.depotId).not.toBeNull();
    expect(ferryRes.ferries.length).toBe(DEFAULT_FERRY_COUNT);

    // Step 1 day and verify no error diagnostics and ferries are active (not lost)
    game.stepDays(1);
    for (const f of ferryRes.ferries) {
      const v = game.state.vehicles.find((q) => q.id === f.id);
      expect(v).toBeDefined();
      expect(v.state).not.toBe('lost');
    }

    const errs = runDiagnostics(game).filter((i) => i.severity === 'error');
    expect(errs).toEqual([]);
  }, 60000); // full Moscow build: ~5-6 s, above the 5 s default
});

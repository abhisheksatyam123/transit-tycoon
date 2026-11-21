/**
 * Round 22 Track D: Deterministic Long-Run Moscow Soak & Performance Guardrail Test.
 *
 * Exercises a 600-tick deterministic Moscow simulation with:
 *  - `miniMoscow` scenario & `seedMoscowEcosystem(game)`
 *  - Dynamic city events enabled (`state.settings.cityEvents = true`)
 *  - `AsyncTrafficRouter(createSimWorkerPool())` with periodic `prefetchTownRoutes(game.state, 12)` every 120 ticks
 *  - Mid-run headway unbunching via `game.autoSpaceAllBunchedLines()` at tick 300
 *  - Production memory/state guardrails, zero lost vehicles, zero useless traffic,
 *    active freight bridge, save/load round-trip at tick 600 + 24 post-reload ticks,
 *    and clean worker pool termination in `finally`.
 */
import '../js/simulation/scenarios/moscowData.js';
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { buildScenario } from '../js/simulation/scenarios/index.js';
import { seedMoscowEcosystem } from '../js/simulation/scenarios/moscowEcosystem.js';
import { getTrafficPurposeSummary } from '../js/simulation/purposefulTraffic.js';
import { getFreightBridgeStats } from '../js/simulation/supplyFreightBridge.js';
import { setExternalRouteCache, resetExternalRouteCacheStats } from '../js/simulation/trafficRouting.js';
import { createSimWorkerPool } from '../js/workers/simPool.js';
import { AsyncTrafficRouter } from '../js/workers/trafficRouteQueue.js';
import { miniMoscow } from './fixtures/miniMoscow.js';

const SOAK_TICKS = 600;
const PREFETCH_INTERVAL = 120;
const PREFETCH_MAX_REQUESTS = 12;
const AUTOSPACE_TICK = 300;
const POST_RELOAD_TICKS = 24;

/** Build a deterministic 128x128 Moscow-style connected road grid game for `seedMoscowEcosystem(game)`. */
function buildSeededMoscowGridGame(width = 128, height = 128, seed = 42) {
  const game = Game.create({ seed, width, height });
  const tiles = new Array(width * height);
  for (let i = 0; i < tiles.length; i++) {
    tiles[i] = { terrain: 'grass', height: 1, road: 0, rail: 0, building: null };
  }
  for (let y = 4; y < height - 4; y++) {
    for (let x = 4; x < width - 4; x++) {
      if (x % 8 === 0 || y % 8 === 0) {
        tiles[y * width + x].road = 15;
      }
    }
  }
  game.state.map = { width, height, tiles };
  game.state.towns = [
    { id: 1, name: 'Kremlin / Tverskoy', x: 64, y: 64, population: 24000, houses: [] },
    { id: 2, name: 'Sokolniki', x: 88, y: 48, population: 12000, houses: [] },
  ];
  game.state.industries = [];
  game.state.cityBuildings = [];
  game.state.stations = [];
  game.state.depots = [];
  game.state.vehicles = [];
  game.state.company.money = 4_000_000;
  return game;
}

/**
 * Shared 600-tick soak runner that validates all Round 22 Track D production guardrails.
 */
async function runMoscowSoak(game) {
  game.state.settings.cityEvents = true;

  const pool = createSimWorkerPool();
  const router = new AsyncTrafficRouter(pool);

  setExternalRouteCache((sx, sy, gx, gy, tick) =>
    router.getCachedRoute(sx, sy, gx, gy, tick),
  );
  resetExternalRouteCacheStats();

  try {
    let prefetchBatches = 0;
    let autoSpaceResult = null;

    for (let t = 1; t <= SOAK_TICKS; t++) {
      game.step();

      if (t % PREFETCH_INTERVAL === 0) {
        await router.prefetchTownRoutes(game.state, PREFETCH_MAX_REQUESTS);
        prefetchBatches += 1;
      }

      if (t === AUTOSPACE_TICK) {
        autoSpaceResult = game.autoSpaceAllBunchedLines();
      }
    }

    expect(prefetchBatches).toBe(SOAK_TICKS / PREFETCH_INTERVAL);
    expect(autoSpaceResult).not.toBeNull();
    expect(autoSpaceResult.ok).toBe(true);

    // 1. Analytics history bounded (0 < len <= 60)
    expect(Array.isArray(game.state.analyticsHistory)).toBe(true);
    expect(game.state.analyticsHistory.length).toBeGreaterThan(0);
    expect(game.state.analyticsHistory.length).toBeLessThanOrEqual(60);

    // 2. City events history bounded (<= 20)
    expect(game.state.cityEvents).toBeDefined();
    expect(Array.isArray(game.state.cityEvents.history)).toBe(true);
    expect(game.state.cityEvents.history.length).toBeLessThanOrEqual(20);

    // 3. AsyncTrafficRouter cache bounded (<= 512)
    const routerStats = router.getStats();
    expect(routerStats.routesCached).toBeLessThanOrEqual(512);

    // 4. Zero lost vehicles (check both `.lost` flag and `.state === 'lost'`)
    expect(game.state.vehicles.length).toBeGreaterThan(0);
    expect(game.state.vehicles.filter((v) => v.lost).length).toBe(0);
    expect(game.state.vehicles.filter((v) => v.state === 'lost').length).toBe(0);

    // 5. Purposeful traffic integrity: zero useless trips
    const purposeSummary = getTrafficPurposeSummary(game.state);
    expect(purposeSummary.uselessCount).toBe(0);

    // 6. Freight bridge active
    const freightStats = getFreightBridgeStats(game.state);
    expect(freightStats.bridgedStations).toBeGreaterThan(0);

    // 7. Save/load round-trip at tick 600 + 24 additional ticks cleanly
    const serialized = game.serialize();
    const reloaded = Game.deserialize(serialized);
    expect(reloaded.state.tick).toBe(game.state.tick);
    expect(reloaded.state.analyticsHistory.length).toBe(game.state.analyticsHistory.length);
    expect(reloaded.state.cityEvents.history.length).toBe(game.state.cityEvents.history.length);

    for (let i = 0; i < POST_RELOAD_TICKS; i++) {
      reloaded.step();
    }

    expect(reloaded.state.tick).toBe(game.state.tick + POST_RELOAD_TICKS);
    expect(reloaded.state.vehicles.filter((v) => v.lost).length).toBe(0);
    expect(reloaded.state.vehicles.filter((v) => v.state === 'lost').length).toBe(0);
    expect(getTrafficPurposeSummary(reloaded.state).uselessCount).toBe(0);
    expect(getFreightBridgeStats(reloaded.state).bridgedStations).toBeGreaterThan(0);
  } finally {
    setExternalRouteCache(null);
    await pool.terminate();
  }
}

describe('Round 22 Track D — Deterministic Long-Run Moscow Soak & Performance Guardrails', () => {
  test('miniMoscow 600-tick soak upholds all production guardrails and round-trips cleanly', async () => {
    const game = Game.create({ seed: 7, width: 40, height: 40 });
    buildScenario('moscow', game, miniMoscow());
    game.state.scenario = 'moscow';

    await runMoscowSoak(game);
  });

  test('seedMoscowEcosystem 600-tick soak upholds all production guardrails and round-trips cleanly', async () => {
    const game = buildSeededMoscowGridGame(128, 128, 42);
    const eco = seedMoscowEcosystem(game, { x: 64, y: 64 }, []);
    expect(eco.freightRail.ok).toBe(true);

    await runMoscowSoak(game);
  });
});

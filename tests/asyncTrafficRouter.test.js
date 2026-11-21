import { describe, test, expect } from 'bun:test';

import { findCongestionAwareRoute } from '../js/simulation/trafficRouting.js';
import { createSimWorkerPool } from '../js/workers/simPool.js';
import {
  ROUTE_CACHE_TTL_TICKS,
  MAX_CACHE_ENTRIES,
  AsyncTrafficRouter,
  createAsyncTrafficRouter,
} from '../js/workers/trafficRouteQueue.js';

/** Build a deterministic city state with connected road grid, towns, completed & incomplete cityBuildings, and live cars. */
function buildTestTrafficState({ withCars = true } = {}) {
  const W = 24;
  const H = 20;
  const N = W * H;
  const tiles = new Array(N);
  for (let i = 0; i < N; i++) {
    tiles[i] = { terrain: 'grass' };
  }

  const at = (x, y) => tiles[y * W + x];
  const addRoadLink = (x1, y1, x2, y2) => {
    const t1 = at(x1, y1);
    const t2 = at(x2, y2);
    t1.road = t1.road || 0;
    t2.road = t2.road || 0;
    if (x2 === x1 + 1 && y2 === y1) { t1.road |= 2; t2.road |= 8; }
    else if (x2 === x1 - 1 && y2 === y1) { t1.road |= 8; t2.road |= 2; }
    else if (y2 === y1 + 1 && x2 === x1) { t1.road |= 4; t2.road |= 1; }
    else if (y2 === y1 - 1 && x2 === x1) { t1.road |= 1; t2.road |= 4; }
  };

  // Horizontal avenues at y = 4, 10, 16
  for (const y of [4, 10, 16]) {
    for (let x = 2; x < 20; x++) {
      addRoadLink(x, y, x + 1, y);
    }
  }
  // Vertical avenues at x = 4, 12, 20
  for (const x of [4, 12, 20]) {
    for (let y = 4; y < 16; y++) {
      addRoadLink(x, y, x, y + 1);
    }
  }

  // Upgrade y = 10 to a 4-lane highway
  for (let x = 2; x <= 20; x++) {
    at(x, 10).highway = 1;
    at(x, 10).roadHighway = true;
    at(x, 10).roadLanes = 4;
  }

  const towns = [
    {
      id: 1,
      name: 'Northgate',
      x: 4,
      y: 3,
      houses: [
        { x: 4, y: 3 }, // adjacent to (4, 4)
        { x: 6, y: 3 }, // adjacent to (6, 4)
      ],
    },
    {
      id: 2,
      name: 'Eastbrook',
      x: 20,
      y: 17,
      houses: [
        { x: 20, y: 17 }, // adjacent to (20, 16)
      ],
    },
    {
      id: 3,
      name: 'Midtown',
      x: 12,
      y: 11,
      houses: [], // town center sits directly on road tile (12, 11)
    },
  ];

  const cityBuildings = [
    { id: 10, buildingId: 'corner_shop', originX: 12, originY: 3, w: 1, h: 1, stage: 3 }, // adjacent to (12, 4)
    { id: 11, buildingId: 'midrise_apts', originX: 18, originY: 9, w: 1, h: 1, stage: 3 }, // adjacent to (18, 10)
    { id: 12, buildingId: 'unfinished_site', originX: 3, originY: 17, w: 1, h: 1, stage: 1 }, // incomplete -> ignored
  ];

  const load = new Float32Array(N);
  const cars = [];
  if (withCars) {
    // Pile live cars on y = 4 between x = 5..11 so congestion-aware routing prefers detours
    for (let x = 5; x <= 11; x++) {
      for (let k = 0; k < 6; k++) {
        cars.push({ path: [4 * W + x], i: 0 });
      }
    }
  }

  return {
    tick: 100,
    map: { width: W, height: H, tiles },
    towns,
    cityBuildings,
    traffic: { load, cars },
  };
}

describe('AsyncTrafficRouter — multi-worker car pathfinding pipeline', () => {
  test('exports expected constants and factory', () => {
    expect(ROUTE_CACHE_TTL_TICKS).toBe(48);
    expect(MAX_CACHE_ENTRIES).toBe(512);
    const pool = createSimWorkerPool({ workerCount: 2 });
    const router = createAsyncTrafficRouter(pool);
    expect(router instanceof AsyncTrafficRouter).toBe(true);
    expect(router.getStats()).toEqual({
      batchesRun: 0,
      routesCached: 0,
      cacheHits: 0,
      cacheMisses: 0,
      lastBatchMs: 0,
    });
    pool.terminate();
  });

  test('prefetchTownRoutes caches routes matching findCongestionAwareRoute identically', async () => {
    const state = buildTestTrafficState({ withCars: true });
    const pool = createSimWorkerPool({ workerCount: 4 });
    const router = createAsyncTrafficRouter(pool);

    const summary = await router.prefetchTownRoutes(state, 24);
    expect(summary.requested).toBeGreaterThan(0);
    expect(summary.requested).toBeLessThanOrEqual(24);
    expect(summary.solved).toBe(summary.requested);
    expect(summary.durationMs).toBeGreaterThanOrEqual(0);

    // Build identical live carCounts for baseline comparison
    const N = state.map.width * state.map.height;
    const carCounts = new Uint16Array(N);
    for (const c of state.traffic.cars) carCounts[c.path[c.i]] += 1;

    // Verify town -> completed city building and inter-town routes are cached & identical
    const expectedPairs = [
      [4, 4, 12, 4],   // Northgate -> corner_shop (congested y=4)
      [4, 4, 18, 10],  // Northgate -> midrise_apts
      [4, 4, 20, 16],  // Northgate -> Eastbrook
      [20, 16, 12, 11], // Eastbrook -> Midtown
    ];

    for (const [sx, sy, gx, gy] of expectedPairs) {
      const cached = router.getCachedRoute(sx, sy, gx, gy, state.tick);
      const baseline = findCongestionAwareRoute(state, sx, sy, gx, gy, carCounts);
      expect(cached).not.toBeNull();
      expect(cached).toEqual(baseline);
    }

    // Incomplete building (stage 1 at 3,17 -> road 3,16) must not have been prefetched
    expect(router.getCachedRoute(4, 4, 3, 16, state.tick)).toBeNull();

    const stats = router.getStats();
    expect(stats.batchesRun).toBe(1);
    expect(stats.routesCached).toBe(summary.solved);
    expect(stats.cacheHits).toBe(expectedPairs.length);
    expect(stats.cacheMisses).toBe(1);
    expect(stats.lastBatchMs).toBe(summary.durationMs);

    pool.terminate();
  });

  test('TTL expiration evicts stale routes cleanly and tracks misses', async () => {
    const state = buildTestTrafficState({ withCars: false });
    const pool = createSimWorkerPool({ workerCount: 2 });
    const router = createAsyncTrafficRouter(pool, { ttlTicks: 10 });

    await router.prefetchTownRoutes(state, 8);

    // Fresh at tick 100 and at boundary tick 110 (110 - 100 === 10 <= 10)
    expect(router.getCachedRoute(4, 4, 12, 4, 100)).not.toBeNull();
    expect(router.getCachedRoute(4, 4, 12, 4, 110)).not.toBeNull();
    expect(router.getStats().cacheHits).toBe(2);
    expect(router.getStats().cacheMisses).toBe(0);

    // Expired at tick 111 (111 - 100 === 11 > 10)
    expect(router.getCachedRoute(4, 4, 12, 4, 111)).toBeNull();
    expect(router.getStats().cacheMisses).toBe(1);

    pool.terminate();
  });

  test('bounded cache enforces maxEntries deterministically', async () => {
    const state = buildTestTrafficState({ withCars: false });
    const pool = createSimWorkerPool({ workerCount: 2 });
    const router = createAsyncTrafficRouter(pool, { maxEntries: 3 });

    const summary = await router.prefetchTownRoutes(state, 10);
    expect(summary.solved).toBeGreaterThan(3);
    expect(router.getStats().routesCached).toBe(3);

    pool.terminate();
  });

  test('clear() empties cache and resets all counters', async () => {
    const state = buildTestTrafficState({ withCars: false });
    const pool = createSimWorkerPool({ workerCount: 2 });
    const router = createAsyncTrafficRouter(pool);

    await router.prefetchTownRoutes(state, 12);
    expect(router.getCachedRoute(4, 4, 12, 4, state.tick)).not.toBeNull();
    expect(router.getStats().batchesRun).toBe(1);
    expect(router.getStats().routesCached).toBeGreaterThan(0);

    router.clear();
    expect(router.getStats()).toEqual({
      batchesRun: 0,
      routesCached: 0,
      cacheHits: 0,
      cacheMisses: 0,
      lastBatchMs: 0,
    });

    // Previously cached route now misses
    expect(router.getCachedRoute(4, 4, 12, 4, state.tick)).toBeNull();
    expect(router.getStats().cacheMisses).toBe(1);

    pool.terminate();
  });

  test('handles empty state or zero maxRequests gracefully', async () => {
    const pool = createSimWorkerPool({ workerCount: 2 });
    const router = createAsyncTrafficRouter(pool);

    const emptyRes = await router.prefetchTownRoutes({ tick: 0, map: { width: 8, height: 8, tiles: [] }, towns: [], cityBuildings: [] }, 24);
    expect(emptyRes).toEqual({ requested: 0, solved: 0, durationMs: 0 });

    const zeroRes = await router.prefetchTownRoutes(buildTestTrafficState(), 0);
    expect(zeroRes).toEqual({ requested: 0, solved: 0, durationMs: 0 });
    expect(router.getStats().batchesRun).toBe(0);

    pool.terminate();
  });
});

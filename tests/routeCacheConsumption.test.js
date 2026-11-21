import { describe, test, expect } from 'bun:test';

import {
  findCongestionAwareRoute,
  setExternalRouteCache,
  getExternalRouteCacheStats,
  resetExternalRouteCacheStats,
} from '../js/simulation/trafficRouting.js';
import { createSimWorkerPool } from '../js/workers/simPool.js';
import {
  ROUTE_CACHE_TTL_TICKS,
  createAsyncTrafficRouter,
} from '../js/workers/trafficRouteQueue.js';

/** Build a deterministic city state with connected roads, towns, buildings, and live cars. */
function buildTestCityState({ withCars = true } = {}) {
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
  ];

  const cityBuildings = [
    { id: 10, buildingId: 'corner_shop', originX: 12, originY: 3, w: 1, h: 1, stage: 3 }, // adjacent to (12, 4)
    { id: 11, buildingId: 'midrise_apts', originX: 18, originY: 9, w: 1, h: 1, stage: 3 }, // adjacent to (18, 10)
    { id: 12, buildingId: 'unfinished_site', originX: 3, originY: 17, w: 1, h: 1, stage: 1 }, // incomplete -> not prefetched
  ];

  const load = new Float32Array(N);
  const cars = [];
  if (withCars) {
    // Pile live cars on y = 4 between x = 5..11 so congestion-aware routing detours via highway y = 10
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

function buildCarCounts(state) {
  const N = state.map.width * state.map.height;
  const counts = new Uint16Array(N);
  for (const c of state.traffic.cars) {
    counts[c.path[c.i]] += 1;
  }
  return counts;
}

describe('trafficRouting external route cache consumption', () => {
  test('hits prefetched AsyncTrafficRouter cache, matches A* exactly, and returns a shallow copy', async () => {
    setExternalRouteCache(null);
    resetExternalRouteCacheStats();

    const state = buildTestCityState({ withCars: true });
    const carCounts = buildCarCounts(state);
    const pool = createSimWorkerPool({ workerCount: 2 });
    const router = createAsyncTrafficRouter(pool);

    try {
      const summary = await router.prefetchTownRoutes(state, 24);
      expect(summary.solved).toBeGreaterThan(0);

      // Compute pure main-thread A* baselines before wiring the external cache
      const pairs = [
        [4, 4, 12, 4],   // Northgate -> corner_shop
        [4, 4, 18, 10],  // Northgate -> midrise_apts
        [4, 4, 20, 16],  // Northgate -> Eastbrook
      ];
      const baselines = pairs.map(([sx, sy, gx, gy]) =>
        findCongestionAwareRoute(state, sx, sy, gx, gy, carCounts),
      );
      expect(getExternalRouteCacheStats()).toEqual({ hits: 0, misses: 0 });

      // Wire AsyncTrafficRouter.getCachedRoute via setExternalRouteCache
      setExternalRouteCache((sx, sy, gx, gy, tick) =>
        router.getCachedRoute(sx, sy, gx, gy, tick),
      );

      for (let i = 0; i < pairs.length; i++) {
        const [sx, sy, gx, gy] = pairs[i];
        const route = findCongestionAwareRoute(state, sx, sy, gx, gy, carCounts);
        expect(route).toEqual(baselines[i]);
      }

      expect(getExternalRouteCacheStats()).toEqual({ hits: pairs.length, misses: 0 });
      expect(router.getStats().cacheHits).toBe(pairs.length);

      // Verify shallow copy protects cached entry from caller array mutation
      const [sx, sy, gx, gy] = pairs[0];
      const firstHit = findCongestionAwareRoute(state, sx, sy, gx, gy, carCounts);
      const originalLen = firstHit.length;
      firstHit.pop();
      const secondHit = findCongestionAwareRoute(state, sx, sy, gx, gy, carCounts);
      expect(secondHit.length).toBe(originalLen);
      expect(secondHit).toEqual(baselines[0]);
      expect(getExternalRouteCacheStats().hits).toBe(pairs.length + 2);
    } finally {
      setExternalRouteCache(null);
      resetExternalRouteCacheStats();
      pool.terminate();
    }
  });

  test('falls back cleanly to A* on cache miss, TTL expiry, and bypassCache option', async () => {
    setExternalRouteCache(null);
    resetExternalRouteCacheStats();

    const state = buildTestCityState({ withCars: true });
    const carCounts = buildCarCounts(state);
    const pool = createSimWorkerPool({ workerCount: 2 });
    const router = createAsyncTrafficRouter(pool);

    try {
      await router.prefetchTownRoutes(state, 24);
      setExternalRouteCache((sx, sy, gx, gy, tick) =>
        router.getCachedRoute(sx, sy, gx, gy, tick),
      );

      // 1. Un-prefetched pair (incomplete building at road 3,16) -> cache miss -> A* fallback
      const uncachedBaseline = findCongestionAwareRoute(
        state, 4, 4, 3, 16, carCounts, { bypassCache: true },
      );
      expect(getExternalRouteCacheStats()).toEqual({ hits: 0, misses: 0 });

      const uncachedRoute = findCongestionAwareRoute(state, 4, 4, 3, 16, carCounts);
      expect(uncachedRoute).toEqual(uncachedBaseline);
      expect(getExternalRouteCacheStats()).toEqual({ hits: 0, misses: 1 });

      // 2. Expired TTL -> cache miss -> A* fallback
      const expiredState = { ...state, tick: state.tick + ROUTE_CACHE_TTL_TICKS + 1 };
      const expiredBaseline = findCongestionAwareRoute(
        expiredState, 4, 4, 12, 4, carCounts, { bypassCache: true },
      );
      const expiredRoute = findCongestionAwareRoute(expiredState, 4, 4, 12, 4, carCounts);
      expect(expiredRoute).toEqual(expiredBaseline);
      expect(getExternalRouteCacheStats()).toEqual({ hits: 0, misses: 2 });
    } finally {
      setExternalRouteCache(null);
      resetExternalRouteCacheStats();
      pool.terminate();
    }
  });

  test('rejects invalid cached paths and falls back to deterministic A*', () => {
    setExternalRouteCache(null);
    resetExternalRouteCacheStats();

    const state = buildTestCityState({ withCars: false });
    const baseline = findCongestionAwareRoute(state, 4, 4, 12, 4);

    try {
      // Empty array should be rejected
      setExternalRouteCache(() => []);
      expect(findCongestionAwareRoute(state, 4, 4, 12, 4)).toEqual(baseline);
      expect(getExternalRouteCacheStats()).toEqual({ hits: 0, misses: 1 });

      // Wrong endpoints should be rejected
      setExternalRouteCache(() => [{ x: 4, y: 4 }, { x: 5, y: 4 }]);
      expect(findCongestionAwareRoute(state, 4, 4, 12, 4)).toEqual(baseline);
      expect(getExternalRouteCacheStats()).toEqual({ hits: 0, misses: 2 });
    } finally {
      setExternalRouteCache(null);
      resetExternalRouteCacheStats();
    }
  });

  test('setExternalRouteCache(null) restores default behavior without touching cache stats', async () => {
    setExternalRouteCache(null);
    resetExternalRouteCacheStats();

    const state = buildTestCityState({ withCars: true });
    const carCounts = buildCarCounts(state);
    const pool = createSimWorkerPool({ workerCount: 2 });
    const router = createAsyncTrafficRouter(pool);

    try {
      await router.prefetchTownRoutes(state, 24);
      let lookupCalls = 0;
      setExternalRouteCache((sx, sy, gx, gy, tick) => {
        lookupCalls += 1;
        return router.getCachedRoute(sx, sy, gx, gy, tick);
      });

      const cachedRoute = findCongestionAwareRoute(state, 4, 4, 12, 4, carCounts);
      expect(lookupCalls).toBe(1);
      expect(getExternalRouteCacheStats()).toEqual({ hits: 1, misses: 0 });

      // Clear external cache and reset stats
      setExternalRouteCache(null);
      resetExternalRouteCacheStats();
      expect(getExternalRouteCacheStats()).toEqual({ hits: 0, misses: 0 });

      const defaultRoute = findCongestionAwareRoute(state, 4, 4, 12, 4, carCounts);
      expect(defaultRoute).toEqual(cachedRoute);
      expect(lookupCalls).toBe(1); // hook was not invoked after clearing
      expect(getExternalRouteCacheStats()).toEqual({ hits: 0, misses: 0 });
    } finally {
      setExternalRouteCache(null);
      resetExternalRouteCacheStats();
      pool.terminate();
    }
  });
});

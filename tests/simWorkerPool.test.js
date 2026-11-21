import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { Worker as NodeWorker } from 'node:worker_threads';

import { computeEnvironmentMap, getTownEnvironmentReport } from '../js/simulation/environment.js';
import { findCongestionAwareRoute } from '../js/simulation/trafficRouting.js';
import {
  extractCompactMap,
  computeEnvironmentBand,
  mergeEnvironmentBands,
  solveRouteBatch,
  evaluateTownEnvBatch,
} from '../js/workers/simKernels.js';
import {
  DEFAULT_WORKER_COUNT,
  SimWorkerPool,
  createSimWorkerPool,
} from '../js/workers/simPool.js';

/** Build a deterministic, feature-rich city state with roads, highways, rail, airports, industries, parks, forests, water, and towns. */
function buildTestCityState(W = 32, H = 30) {
  const N = W * H;
  const tiles = new Array(N);
  for (let i = 0; i < N; i++) {
    tiles[i] = { terrain: 'grass' };
  }

  const at = (x, y) => tiles[y * W + x];

  // Connect a horizontal and vertical road grid with bitmasks (N=1, E=2, S=4, W=8)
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

  // Horizontal avenues at y = 4, 10, 15, 20, 26 (crossing band seams!)
  const hRows = [4, 10, 15, 20, 26];
  for (const y of hRows) {
    for (let x = 2; x < W - 3; x++) {
      addRoadLink(x, y, x + 1, y);
    }
  }
  // Vertical avenues at x = 4, 12, 20, 28
  const vCols = [4, 12, 20, 28];
  for (const x of vCols) {
    for (let y = 4; y < 26; y++) {
      addRoadLink(x, y, x, y + 1);
    }
  }

  // Upgrade y = 15 to a 4-lane highway and add traffic lights / roundabout
  for (let x = 2; x <= W - 3; x++) {
    const t = at(x, 15);
    t.highway = 1;
    t.roadHighway = true;
    t.roadLanes = 4;
  }
  at(12, 10).trafficControl = 'lights';
  at(20, 20).trafficControl = 'roundabout';
  at(20, 20).roundabout = 1;
  at(21, 20).roundaboutIsland = 1;
  at(4, 20).trafficControl = 'stop';
  at(12, 26).roadLanes = 3;

  // One-way road segment along y = 4 (eastbound only from x=5..11)
  for (let x = 5; x <= 11; x++) {
    at(x, 4).roadOneWay = 'E';
  }

  // Rail line across row 7 and 22
  for (let x = 3; x < W - 4; x++) {
    at(x, 7).rail = 2 | 8;
    at(x, 22).rail = 2 | 8;
  }

  // Airports near band boundaries
  at(6, 6).airport = true;
  at(25, 16).building = { type: 'station', kind: 'airport' };

  // Industries (heavy, light, clean, generic, and by industryId)
  at(8, 14).building = { type: 'industry', industryType: 'steel_mill' };
  at(14, 16).building = { type: 'industry', industryId: 101 };
  at(18, 9).building = { type: 'industry', industryType: 'farm' };
  at(22, 11).building = { type: 'industry', industryType: 'forest' };
  at(9, 24).building = { type: 'industry' };

  // City buildings with negative & positive deltas straddling band boundaries
  at(10, 14).building = { type: 'city', anchor: true, buildingId: 'pocket_park', w: 1, h: 1 };
  at(16, 15).building = { type: 'city', anchor: true, buildingId: 'midrise_apts', w: 2, h: 1 };
  at(24, 21).building = { type: 'city', anchor: true, buildingId: 'corner_shop', w: 1, h: 1 };

  // Forests, water, parks on and near band seams
  for (let x = 0; x < W; x++) {
    if (x % 3 === 0) at(x, 8).terrain = 'forest';
    if (x % 4 === 0) at(x, 14).terrain = 'water';
    if (x % 5 === 0) at(x, 19).trees = 2;
    if (x % 6 === 0) at(x, 23).park = true;
  }

  // Traffic load, jam, and live cars
  const load = new Float32Array(N);
  const jam = new Float32Array(N);
  for (let x = 4; x <= 28; x++) {
    load[10 * W + x] = (x % 5) * 1.25;
    load[15 * W + x] = (x % 4) * 2.0;
    jam[10 * W + x] = x >= 12 && x <= 18 ? 0.65 : 0.1;
  }
  const cars = [
    { path: [4 * W + 4, 4 * W + 5, 4 * W + 6], i: 1 },
    { path: [15 * W + 12, 15 * W + 13], i: 0 },
    { path: [20 * W + 20, 20 * W + 21], i: 1 },
  ];

  const industries = [
    { id: 101, type: 'coal_mine' },
    { id: 102, type: 'sawmill' },
  ];

  const towns = [
    {
      id: 1,
      name: 'Northbridge',
      x: 10,
      y: 8,
      houses: [
        { x: 9, y: 8 },
        { x: 10, y: 9 },
        { x: 11, y: 8 },
      ],
    },
    {
      id: 2,
      name: 'Midvale',
      x: 16,
      y: 15,
      houses: [
        { x: 15, y: 14 },
        { x: 16, y: 16 },
        { x: 17, y: 15 },
      ],
    },
    {
      id: 3,
      name: 'Southport',
      x: 22,
      y: 24,
      houses: [], // exercises radius fallback
    },
    {
      id: 4,
      name: 'Westfield',
      x: 6,
      y: 22,
      houses: [{ x: 6, y: 21 }, { x: 7, y: 22 }],
    },
  ];

  return {
    map: { width: W, height: H, tiles },
    industries,
    towns,
    traffic: { load, jam, cars },
  };
}

/** Create a Web Worker-compatible adapter backed by a real Node OS worker_thread. */
function createNodeWorkerThreadFactory() {
  return (workerUrl) => {
    const nw = new NodeWorker(workerUrl, { execArgv: [] });
    const adapter = {
      onmessage: null,
      onerror: null,
      postMessage(msg, transfer) {
        if (Array.isArray(transfer) && transfer.length > 0) {
          nw.postMessage(msg, transfer);
        } else {
          nw.postMessage(msg);
        }
      },
      terminate() {
        return nw.terminate();
      },
    };
    nw.on('message', (data) => {
      if (typeof adapter.onmessage === 'function') {
        adapter.onmessage({ data });
      }
    });
    nw.on('error', (err) => {
      if (typeof adapter.onerror === 'function') {
        adapter.onerror(err);
      }
    });
    return adapter;
  };
}

/** Assert two Float32Arrays are bit-for-bit (byte-for-byte) identical. */
function expectFloat32ByteExact(actual, expected) {
  expect(actual instanceof Float32Array).toBe(true);
  expect(expected instanceof Float32Array).toBe(true);
  expect(actual.length).toBe(expected.length);
  const aBytes = new Uint8Array(actual.buffer, actual.byteOffset, actual.byteLength);
  const eBytes = new Uint8Array(expected.buffer, expected.byteOffset, expected.byteLength);
  expect(aBytes.length).toBe(eBytes.length);
  for (let i = 0; i < aBytes.length; i++) {
    if (aBytes[i] !== eBytes[i]) {
      const idx = Math.floor(i / 4);
      throw new Error(
        `Byte mismatch at byte ${i} (tile ${idx}): actual=${actual[idx]} vs expected=${expected[idx]}`,
      );
    }
  }
}

describe('simKernels — pure deterministic kernels', () => {
  test('extractCompactMap produces structured-cloneable snapshot with all required fields', () => {
    const state = buildTestCityState();
    const snap = extractCompactMap(state);
    expect(snap.map.width).toBe(32);
    expect(snap.map.height).toBe(30);
    expect(snap.map.tiles.length).toBe(32 * 30);
    expect(snap.industries.length).toBe(2);
    expect(snap.towns.length).toBe(4);
    expect(snap.traffic.liveCars instanceof Float32Array).toBe(true);

    // Must survive structuredClone cleanly
    const cloned = structuredClone(snap);
    expect(cloned.map.width).toBe(32);
    expect(cloned.towns[0].name).toBe('Northbridge');
  });

  test('computeEnvironmentBand + mergeEnvironmentBands match computeEnvironmentMap byte-for-byte', () => {
    const state = buildTestCityState();
    const ref = computeEnvironmentMap(state);
    const snap = extractCompactMap(state);

    const b1 = computeEnvironmentBand({ stateSnapshot: snap, y0: 0, y1: 9 });
    const b2 = computeEnvironmentBand({ stateSnapshot: snap, y0: 10, y1: 19 });
    const b3 = computeEnvironmentBand({ stateSnapshot: snap, y0: 20, y1: 29 });
    const merged = mergeEnvironmentBands(32, 30, [b1, b2, b3]);

    expect(merged.width).toBe(ref.width);
    expect(merged.height).toBe(ref.height);
    expect(merged.maxNoise).toBe(ref.maxNoise);
    expect(merged.maxPollution).toBe(ref.maxPollution);
    expectFloat32ByteExact(merged.noise, ref.noise);
    expectFloat32ByteExact(merged.pollution, ref.pollution);
  });

  test('solveRouteBatch and evaluateTownEnvBatch match single-threaded baselines', () => {
    const state = buildTestCityState();
    const snap = extractCompactMap(state);
    const requests = [
      { id: 'r1', sx: 4, sy: 4, gx: 28, gy: 26 },
      { id: 'r2', sx: 28, sy: 10, gx: 4, gy: 20 },
      { id: 'r3', sx: 0, sy: 0, gx: 28, gy: 26 }, // non-road start -> null
    ];
    const batch = solveRouteBatch({ stateSnapshot: snap, requests });
    expect(batch.results.length).toBe(3);
    for (let i = 0; i < requests.length; i++) {
      const r = requests[i];
      const expected = findCongestionAwareRoute(state, r.sx, r.sy, r.gx, r.gy);
      expect(batch.results[i].id).toBe(r.id);
      expect(batch.results[i].path).toEqual(expected);
    }

    const envMap = computeEnvironmentMap(state);
    const townBatch = evaluateTownEnvBatch({ stateSnapshot: snap, towns: snap.towns, envMap });
    expect(townBatch.reports.length).toBe(state.towns.length);
    for (let i = 0; i < state.towns.length; i++) {
      const expectedReport = getTownEnvironmentReport(state, state.towns[i], envMap);
      expect(townBatch.reports[i].townId).toBe(state.towns[i].id);
      expect(townBatch.reports[i].report).toEqual(expectedReport);
    }
  });
});

describe('SimWorkerPool — fallback mode parity & scheduling', () => {
  // Bun (unlike Node) has a global Web Worker, which would put a factory-less pool in 'workers'
  // mode; hide it so this block exercises the headless fallback path on every runtime.
  let savedWorker;
  beforeAll(() => { savedWorker = globalThis.Worker; delete globalThis.Worker; });
  afterAll(() => { if (savedWorker !== undefined) globalThis.Worker = savedWorker; });

  test('DEFAULT_WORKER_COUNT is safely clamped between 2 and 4', () => {
    expect(DEFAULT_WORKER_COUNT).toBeGreaterThanOrEqual(2);
    expect(DEFAULT_WORKER_COUNT).toBeLessThanOrEqual(4);
  });

  test('bit-exact environment parity across workerCount = 1, 2, 4, 6', async () => {
    const state = buildTestCityState(32, 30);
    const refDefault = computeEnvironmentMap(state);

    // Also test with explicit carCounts Map
    const carCounts = new Map([
      [10 * 32 + 12, 5],
      [15 * 32 + 16, 7],
      [20 * 32 + 20, 3],
    ]);
    const refWithCars = computeEnvironmentMap(state, carCounts);

    for (const workerCount of [1, 2, 4, 6]) {
      const pool = createSimWorkerPool({ workerCount });
      expect(pool.mode).toBe('fallback');
      expect(pool.workerCount).toBe(workerCount);

      const parDefault = await pool.computeEnvironmentParallel(state);
      expect(parDefault.maxNoise).toBe(refDefault.maxNoise);
      expect(parDefault.maxPollution).toBe(refDefault.maxPollution);
      expectFloat32ByteExact(parDefault.noise, refDefault.noise);
      expectFloat32ByteExact(parDefault.pollution, refDefault.pollution);

      const parWithCars = await pool.computeEnvironmentParallel(state, carCounts);
      expect(parWithCars.maxNoise).toBe(refWithCars.maxNoise);
      expect(parWithCars.maxPollution).toBe(refWithCars.maxPollution);
      expectFloat32ByteExact(parWithCars.noise, refWithCars.noise);
      expectFloat32ByteExact(parWithCars.pollution, refWithCars.pollution);

      pool.terminate();
    }
  });

  test('parallel route batch matches findCongestionAwareRoute identically in order', async () => {
    const state = buildTestCityState(32, 30);
    const carCounts = new Float32Array(32 * 30);
    for (let x = 4; x <= 28; x++) carCounts[10 * 32 + x] = 9; // heavy jam on row 10

    const requests = [
      { id: 'alpha', sx: 4, sy: 4, gx: 28, gy: 4 },
      { id: 'beta', sx: 28, sy: 4, gx: 4, gy: 4 }, // must detour around eastbound one-way
      { id: 'gamma', sx: 4, sy: 10, gx: 28, gy: 10 }, // congested row 10 -> prefers highway row 15
      { id: 'delta', sx: 12, sy: 4, gx: 20, gy: 26 },
      { id: 'epsilon', sx: 28, sy: 26, gx: 4, gy: 15 },
      { id: 'zeta', sx: 1, sy: 1, gx: 20, gy: 20 }, // unreachable
      { id: 'eta', sx: 20, sy: 15, gx: 20, gy: 15 }, // start === goal
    ];

    const pool = new SimWorkerPool({ workerCount: 4 });
    const results = await pool.routeBatchParallel(state, requests, carCounts);

    expect(results.length).toBe(requests.length);
    for (let i = 0; i < requests.length; i++) {
      const req = requests[i];
      const expected = findCongestionAwareRoute(state, req.sx, req.sy, req.gx, req.gy, carCounts);
      expect(results[i].id).toBe(req.id);
      expect(results[i].path).toEqual(expected);
    }

    pool.terminate();
  });

  test('evaluateTownsParallel matches getTownEnvironmentReport identically', async () => {
    const state = buildTestCityState(32, 30);
    const refEnv = computeEnvironmentMap(state);
    const pool = createSimWorkerPool({ workerCount: 3 });

    const reports = await pool.evaluateTownsParallel(state);
    expect(reports.length).toBe(state.towns.length);
    for (let i = 0; i < state.towns.length; i++) {
      const expected = getTownEnvironmentReport(state, state.towns[i], refEnv);
      expect(reports[i].townId).toBe(state.towns[i].id);
      expect(reports[i].report).toEqual(expected);
    }

    pool.terminate();
  });
});

describe('SimWorkerPool — real OS multi-threading via node:worker_threads', () => {
  test('multiple OS worker threads compute environment bands & routes byte-for-byte identically', async () => {
    const state = buildTestCityState(32, 30);
    const refEnv = computeEnvironmentMap(state);

    const pool = createSimWorkerPool({
      workerCount: 4,
      workerFactory: createNodeWorkerThreadFactory(),
    });

    try {
      expect(pool.mode).toBe('workers');
      expect(pool.workerCount).toBe(4);

      // Verify ping across worker threads
      const pong = await pool.dispatch('ping', null);
      expect(pong.pong).toBe(true);

      // Run parallel striped environment computation across 4 real OS worker threads
      const parEnv = await pool.computeEnvironmentParallel(state);
      expect(parEnv.width).toBe(refEnv.width);
      expect(parEnv.height).toBe(refEnv.height);
      expect(parEnv.maxNoise).toBe(refEnv.maxNoise);
      expect(parEnv.maxPollution).toBe(refEnv.maxPollution);
      expectFloat32ByteExact(parEnv.noise, refEnv.noise);
      expectFloat32ByteExact(parEnv.pollution, refEnv.pollution);

      // Verify all 4 OS worker threads participated in executing bands
      const statsAfterEnv = pool.getStats();
      expect(statsAfterEnv.mode).toBe('workers');
      expect(statsAfterEnv.workers.length).toBe(4);
      for (const w of statsAfterEnv.workers) {
        expect(w.completed).toBeGreaterThanOrEqual(1);
        expect(w.lastError).toBeNull();
      }

      // Run parallel route batch across OS worker threads
      const requests = [
        { id: 1, sx: 4, sy: 4, gx: 28, gy: 26 },
        { id: 2, sx: 28, sy: 4, gx: 4, gy: 4 },
        { id: 3, sx: 4, sy: 10, gx: 28, gy: 10 },
        { id: 4, sx: 20, sy: 26, gx: 12, gy: 4 },
        { id: 5, sx: 12, sy: 15, gx: 28, gy: 20 },
      ];
      const routeResults = await pool.routeBatchParallel(state, requests);
      expect(routeResults.length).toBe(requests.length);
      for (let i = 0; i < requests.length; i++) {
        const req = requests[i];
        const expected = findCongestionAwareRoute(state, req.sx, req.sy, req.gx, req.gy);
        expect(routeResults[i].id).toBe(req.id);
        expect(routeResults[i].path).toEqual(expected);
      }

      // Run parallel town evaluation across OS worker threads
      const townReports = await pool.evaluateTownsParallel(state, parEnv);
      expect(townReports.length).toBe(state.towns.length);
      for (let i = 0; i < state.towns.length; i++) {
        expect(townReports[i].report).toEqual(
          getTownEnvironmentReport(state, state.towns[i], refEnv),
        );
      }
    } finally {
      pool.terminate();
    }
  });

  test('resize(), runBenchmark(), getStats(), and terminate() lifecycle on real OS threads', async () => {
    const state = buildTestCityState(32, 30);
    const refEnv = computeEnvironmentMap(state);

    const pool = createSimWorkerPool({
      workerCount: 2,
      workerFactory: createNodeWorkerThreadFactory(),
    });

    try {
      // Benchmark
      const bench = await pool.runBenchmark(state);
      expect(bench.mode).toBe('workers');
      expect(bench.workerCount).toBe(2);
      expect(bench.tilesProcessed).toBe(32 * 30);
      expect(bench.routesSolved).toBeGreaterThan(0);
      expect(bench.envMs).toBeGreaterThanOrEqual(0);
      expect(bench.routeMs).toBeGreaterThanOrEqual(0);
      expect(bench.totalMs).toBeCloseTo(bench.envMs + bench.routeMs, 6);

      // Resize clamping and re-execution
      expect(pool.resize(0)).toBe(1);
      expect(pool.workerCount).toBe(1);
      expect(pool.resize(99)).toBe(8);
      expect(pool.workerCount).toBe(8);
      expect(pool.resize(3)).toBe(3);
      expect(pool.workerCount).toBe(3);

      const envAfterResize = await pool.computeEnvironmentParallel(state);
      expectFloat32ByteExact(envAfterResize.noise, refEnv.noise);
      expectFloat32ByteExact(envAfterResize.pollution, refEnv.pollution);

      const stats = pool.getStats();
      expect(stats.workerCount).toBe(3);
      expect(stats.totalTasks).toBeGreaterThan(0);
      expect(stats.avgBatchMs).toBeGreaterThanOrEqual(0);
      expect(stats.workers.length).toBe(3);
      for (const w of stats.workers) {
        expect(typeof w.id).toBe('number');
        expect(w.busy).toBe(false);
        expect(w.completed).toBeGreaterThanOrEqual(1);
        expect(w.totalMs).toBeGreaterThanOrEqual(0);
        expect(w.avgMs).toBeGreaterThanOrEqual(0);
        expect(w.lastError).toBeNull();
      }

      // Terminate cleanly rejects in-flight and subsequent dispatches
      const inFlight = pool.dispatch('ping', null);
      pool.terminate();
      let inFlightRejected = false;
      try {
        await inFlight;
      } catch (err) {
        inFlightRejected = /terminated/i.test(err.message);
      }
      expect(inFlightRejected).toBe(true);

      let postRejected = false;
      try {
        await pool.dispatch('ping', null);
      } catch (err) {
        postRejected = /terminated/i.test(err.message);
      }
      expect(postRejected).toBe(true);
    } finally {
      pool.terminate();
    }
  });
});

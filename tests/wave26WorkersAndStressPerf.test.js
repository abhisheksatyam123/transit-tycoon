/**
 * Wave 26 — Multi-Core Web Workers Safety, Cache Invalidation & 512x512 Stress-Map Performance Tests.
 */
import { describe, test, expect } from 'bun:test';
import {
  MultiCoreSimWorkerPool,
  executeKernelSync,
  ROLE_ECON,
  ROLE_SPATIAL,
  ROLE_PATH,
} from '../js/workers/simWorkerPool.js';
import {
  MSG_JOB,
  MSG_ERROR,
  MSG_RESULT,
  createJobEnvelope,
  createResultEnvelope,
  createErrorEnvelope,
} from '../js/workers/protocol.js';
import { handlePathMessage } from '../js/workers/pathWorker.js';
import { handleSpatialMessage } from '../js/workers/spatialWorker.js';
import { handleEconMessage } from '../js/workers/econWorker.js';
import { SimWorkerPool } from '../js/workers/simPool.js';
import {
  packNavGraph,
  solveRouteBatch,
  runPathBatchJob,
  packEnvInput,
} from '../js/workers/simKernels.js';
import {
  routeCacheKey,
  setCachedRoute,
  syncRouteCacheSig,
  getCachedRoute,
  getRouteCacheStats,
} from '../js/simulation/routeCache.js';
import {
  setCachedEnvMap,
  setCachedTownEnvReports,
  invalidateEnvCache,
  computeCityHappiness,
} from '../js/simulation/cityServices.js';
import { createWorkerOffload } from '../js/simulation/workerOffload.js';
import { tickMultiCoreWorkers, attachSimWorkerPool } from '../js/simulation/tick.js';
import { buildCityBuildingIndex, queryRadius } from '../js/simulation/spatialIndex.js';
import { createMap, clearArea } from '../js/simulation/map.js';
import { blockIndex } from '../js/simulation/signals.js';
import { OPPOSITE } from '../js/simulation/constants.js';
const DIR = { N: 1, E: 2, S: 4, W: 8 };
import { TURN_STRAIGHT, TURN_RIGHT } from '../js/simulation/laneControl.js';

function makeMockWorker(onPost) {
  const w = {
    onmessage: null,
    onerror: null,
    terminated: false,
    messages: [],
    postMessage(msg, transfer) {
      w.messages.push({ msg, transfer });
      if (onPost) onPost(w, msg, transfer);
    },
    terminate() {
      w.terminated = true;
    },
  };
  return w;
}

function connectTiles(map, layer, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const bit = dx === 1 ? DIR.E : dx === -1 ? DIR.W : dy === 1 ? DIR.S : DIR.N;
  const t1 = map.tiles[y1 * map.width + x1];
  const t2 = map.tiles[y2 * map.width + x2];
  t1[layer] |= bit;
  t2[layer] |= OPPOSITE[bit];
}

describe('Wave 26 — MultiCoreSimWorkerPool safety & determinism', () => {
  test('pool.reset() clears pending/caches, bumps sessionEpoch, discards late replies, and horizon->0 resets', () => {
    const workers = [];
    const pool = new MultiCoreSimWorkerPool({
      horizon: 4,
      hardwareConcurrency: 4,
      workerFactory: () => {
        const w = makeMockWorker();
        workers.push(w);
        return w;
      },
    });

    const payload = { phase: 0, snapshot: { powerPlants: [{ capacity: 100 }], buildings: [] } };
    const job = pool.scheduleJob({
      role: ROLE_ECON,
      kind: 'power_water',
      dispatchTick: 0,
      horizon: 4,
      signature: 12345,
      payload,
    });
    expect(pool.getTelemetry().pending).toBe(1);

    // Reset before worker responds
    pool.reset();
    expect(pool.getTelemetry().pending).toBe(0);
    expect(pool._mainStaticCache.size).toBe(0);

    // Late reply from worker after reset must be discarded as stale
    const econWorker = workers[0];
    econWorker.onmessage({
      data: createResultEnvelope({
        jobId: job.jobId,
        role: ROLE_ECON,
        kind: 'power_water',
        dispatchTick: 0,
        commitTick: 4,
        signature: 12345,
        result: { phase: 0, power: { totalSupply: 999 } },
      }),
    });
    expect(pool.getTelemetry().staleRepliesDiscarded).toBe(1);
    expect(pool.drainReadyCommits(4)).toEqual([]);

    // Transitioning horizon to 0 via setConfig triggers reset()
    pool.scheduleJob({
      role: ROLE_ECON,
      kind: 'power_water',
      dispatchTick: 10,
      horizon: 4,
      signature: 999,
      payload,
    });
    expect(pool.getTelemetry().pending).toBe(1);
    pool.setConfig({ horizon: 0 });
    expect(pool.getTelemetry().pending).toBe(0);
    expect(pool._mainStaticCache.size).toBe(0);

    pool.destroy();
  });

  test('drainReadyCommits(tick) discards orphaned jobs with commitTick < tick', () => {
    const pool = new MultiCoreSimWorkerPool({
      horizon: 4,
      workerFactory: () => makeMockWorker(),
    });
    const payload = { phase: 0, snapshot: { powerPlants: [], buildings: [] } };
    pool.scheduleJob({ role: ROLE_ECON, kind: 'power_water', dispatchTick: 0, horizon: 4, payload });
    pool.scheduleJob({ role: ROLE_ECON, kind: 'power_water', dispatchTick: 6, horizon: 4, payload });
    expect(pool.getTelemetry().pending).toBe(2);

    // Jump straight to tick 10: tick 4 job is orphaned and discarded, tick 10 job commits
    const committed = pool.drainReadyCommits(10);
    expect(committed.length).toBe(1);
    expect(committed[0].commitTick).toBe(10);
    expect(pool.getTelemetry().pending).toBe(0);

    pool.destroy();
  });

  test('postMessage failure does not poison slot.cachedSignatures', () => {
    let shouldThrow = true;
    const pool = new MultiCoreSimWorkerPool({
      horizon: 4,
      workerFactory: () => makeMockWorker((_w, _msg) => {
        if (shouldThrow) throw new Error('DataCloneError');
      }),
    });

    const payload = { phase: 0, snapshot: { powerPlants: [{ capacity: 50 }], buildings: [] } };
    pool.scheduleJob({
      role: ROLE_ECON,
      kind: 'power_water',
      dispatchTick: 0,
      horizon: 4,
      signature: 4242,
      payload,
    });

    const slot = pool._slotsByRole[ROLE_ECON][0];
    expect(slot.cachedSignatures.has('econ:power_water')).toBe(false);

    // Next dispatch when postMessage succeeds must NOT be a cache hit
    shouldThrow = false;
    const second = pool.scheduleJob({
      role: ROLE_ECON,
      kind: 'power_water',
      dispatchTick: 1,
      horizon: 4,
      signature: 4242,
      payload,
    });
    expect(second.cacheHit).toBe(false);
    expect(slot.cachedSignatures.get('econ:power_water')).toBe(4242);

    pool.destroy();
  });

  test('CACHE_MISS error envelope in pathWorker, spatialWorker, and econWorker + pool deterministic fallback', () => {
    const emptyCache = new Map();

    // 1. pathWorker cache miss
    const pathRes = handlePathMessage(createJobEnvelope({
      jobId: 1,
      role: ROLE_PATH,
      kind: 'path_batch',
      signature: 777,
      cacheKey: 'path:graph',
      cacheHit: true,
      payload: { graph: null, requests: [], signature: 777 },
    }), emptyCache);
    expect(pathRes.response.type).toBe(MSG_ERROR);
    expect(pathRes.response.error).toBe('CACHE_MISS');

    // 2. spatialWorker env_grid cache miss
    const spatialRes = handleSpatialMessage(createJobEnvelope({
      jobId: 2,
      role: ROLE_SPATIAL,
      kind: 'env_grid',
      signature: 888,
      cacheKey: 'spatial:env_grid',
      cacheHit: true,
      payload: { packed: null, y0: 0, y1: 1 },
    }), emptyCache);
    expect(spatialRes.response.type).toBe(MSG_ERROR);
    expect(spatialRes.response.error).toBe('CACHE_MISS');

    // 3. econWorker cache miss
    const econRes = handleEconMessage(createJobEnvelope({
      jobId: 3,
      role: ROLE_ECON,
      kind: 'power_water',
      signature: 999,
      cacheKey: 'econ:power_water',
      cacheHit: true,
      payload: { useCache: true, phase: 0 },
    }), emptyCache);
    expect(econRes.response.type).toBe(MSG_ERROR);
    expect(econRes.response.error).toBe('CACHE_MISS');

    // 4. End-to-end pool: worker returns CACHE_MISS -> pool clears slot signature & falls back synchronously
    const econCache = new Map();
    const pool = new MultiCoreSimWorkerPool({
      horizon: 4,
      hardwareConcurrency: 4,
      workerFactory: (role) => makeMockWorker((w, msg) => {
        if (role === ROLE_ECON) {
          const { response } = handleEconMessage(msg, econCache);
          w.onmessage({ data: response });
        }
      }),
    });

    const snap = { phase: 0, snapshot: { powerPlants: [{ capacity: 120 }], buildings: [{ id: 1, x: 0, y: 0, powerDemand: 60 }] } };
    // Prime slot signature
    pool.scheduleJob({ role: ROLE_ECON, kind: 'power_water', dispatchTick: 0, horizon: 4, signature: 555, payload: snap });
    pool.drainReadyCommits(4);

    // Simulate worker cache eviction behind pool's back
    econCache.clear();

    // Pool thinks it is a cache hit -> worker replies CACHE_MISS -> pool clears slot cache & falls back to executeKernelSync
    const j2 = pool.scheduleJob({ role: ROLE_ECON, kind: 'power_water', dispatchTick: 6, horizon: 4, signature: 555, payload: snap });
    expect(j2.cacheHit).toBe(true);
    const slot = pool._slotsByRole[ROLE_ECON][0];
    expect(slot.cachedSignatures.has('econ:power_water')).toBe(false);

    const commits = pool.drainReadyCommits(10);
    expect(commits.length).toBe(1);
    expect(commits[0].fromFallback).toBe(true);
    expect(commits[0].result).toEqual(executeKernelSync(ROLE_ECON, 'power_water', snap));

    pool.destroy();
  });

  test('worker.onerror marks pending jobs as errored, respawns up to 2 times, then degrades to sync-fallback', () => {
    let spawnCount = 0;
    const econWorkers = [];
    const pool = new MultiCoreSimWorkerPool({
      horizon: 4,
      hardwareConcurrency: 4,
      workerFactory: (role) => {
        const w = makeMockWorker();
        if (role === ROLE_ECON) {
          spawnCount++;
          econWorkers.push(w);
        }
        return w;
      },
    });
    expect(spawnCount).toBe(1);

    const payload = { phase: 0, snapshot: { powerPlants: [{ capacity: 80 }], buildings: [] } };
    pool.scheduleJob({ role: ROLE_ECON, kind: 'power_water', dispatchTick: 0, horizon: 4, payload });

    // Crash #1 -> pending job marked errored, worker respawned
    econWorkers[0].onerror({ message: 'OOM' });
    expect(econWorkers[0].terminated).toBe(true);
    expect(spawnCount).toBe(2);
    expect(pool.mode).toBe('workers');

    const c1 = pool.drainReadyCommits(4);
    expect(c1.length).toBe(1);
    expect(c1[0].fromFallback).toBe(true);
    expect(c1[0].result.power.totalSupply).toBe(80);

    // Crash #2 -> respawn #2
    econWorkers[1].onerror({ message: 'Crash 2' });
    expect(spawnCount).toBe(3);
    expect(pool.mode).toBe('workers');

    // Crash #3 -> respawns exhausted -> degrade to sync-fallback
    econWorkers[2].onerror({ message: 'Crash 3' });
    expect(pool.mode).toBe('sync-fallback');
    expect(pool.getTelemetry().totalWorkers).toBe(0);

    pool.destroy();
  });

  test('allowDetach is disallowed when effectiveHorizon > 0 so fallbackPayload buffers stay intact', () => {
    const detachedTransfers = [];
    const pool = new MultiCoreSimWorkerPool({
      horizon: 4,
      hardwareConcurrency: 4,
      workerFactory: () => makeMockWorker((_w, _msg, transfer) => {
        if (transfer) detachedTransfers.push(...transfer);
      }),
    });

    const buf = new Uint8Array([1, 2, 3, 4]);
    const payload = { phase: 0, snapshot: { powerPlants: [{ capacity: 10 }], buildings: [] }, extraBuf: buf };
    pool.scheduleJob({
      role: ROLE_ECON,
      kind: 'power_water',
      dispatchTick: 0,
      horizon: 4,
      payload,
      transferables: [buf.buffer],
      allowDetach: true,
    });

    // Original buffer must NOT be in the transfer list (it was cloned instead of detached)
    expect(detachedTransfers.includes(buf.buffer)).toBe(false);
    expect(buf.byteLength).toBe(4);

    // Late fallback works cleanly
    const committed = pool.drainReadyCommits(4);
    expect(committed.length).toBe(1);
    expect(committed[0].fromFallback).toBe(true);

    pool.destroy();
  });
});

describe('Wave 26 — Worker A* parity, BFS scratch queue & cache invalidation', () => {
  test('simKernels.js preserves WRONG_WAY_SIGNAL (+5000) on 90-degree turns', () => {
    // 5x5 grid:
    // Start (0,0) -> (1,0) [going E], then 90° turn S to (1,1) which has a wrong-way signal (dir N) -> (1,2) goal
    // Alternative longer valid route: (0,0) -> (1,0) -> (2,0) -> (3,0) -> (3,1) -> (3,2) -> (2,2) -> (1,2)
    const map = createMap(5, 5);
    // Short path with wrong-way signal on the 90° turn tile (1,1)
    connectTiles(map, 'rail', 0, 0, 1, 0);
    connectTiles(map, 'rail', 1, 0, 1, 1);
    connectTiles(map, 'rail', 1, 1, 1, 2);
    // Typed one-way signal at (1,1) facing North (against going South)
    map.tiles[1 * 5 + 1].signal = { kind: 'oneway', dir: DIR.N };

    // Longer legal detour
    connectTiles(map, 'rail', 1, 0, 2, 0);
    connectTiles(map, 'rail', 2, 0, 3, 0);
    connectTiles(map, 'rail', 3, 0, 3, 1);
    connectTiles(map, 'rail', 3, 1, 3, 2);
    connectTiles(map, 'rail', 3, 2, 2, 2);
    connectTiles(map, 'rail', 2, 2, 1, 2);

    const graph = packNavGraph({ map });
    const out = solveRouteBatch({
      graph,
      requests: [{ key: 'sig-turn', start: { x: 0, y: 0 }, goals: [{ x: 1, y: 2 }], layer: 'rail' }],
    });
    const path = out.results[0].path;
    expect(path).not.toBeNull();
    // Must take the legal detour and NOT step through (1,1) against the one-way signal
    const steppedWrongWay = path.some((p) => p.x === 1 && p.y === 1);
    expect(steppedWrongWay).toBe(false);
  });

  test('solveRoadBfsOnGraph reuses scratch queue cleanly across repeated calls', () => {
    const map = createMap(8, 8);
    for (let x = 0; x < 7; x++) connectTiles(map, 'road', x, 2, x + 1, 2);
    for (let y = 2; y < 6; y++) connectTiles(map, 'road', 7, y, 7, y + 1);
    const graph = packNavGraph({ map });

    const r1 = runPathBatchJob({
      graph,
      requests: [
        { key: 'b1', mode: 'road_bfs', starts: [{ x: 0, y: 2 }], goals: [{ x: 7, y: 6 }], maxSteps: 20 },
        { key: 'b2', mode: 'road_bfs', starts: [{ x: 7, y: 6 }], goals: [{ x: 0, y: 2 }], maxSteps: 20 },
      ],
    });
    expect(r1.solvedCount).toBe(2);
    expect(r1.results[0].steps).toBe(11);
    expect(r1.results[1].steps).toBe(11);
  });

  test('routeCache rejects stale commits and validates turnRules & rail tile ownership', () => {
    const map = createMap(6, 6);
    connectTiles(map, 'road', 0, 1, 1, 1);
    connectTiles(map, 'road', 1, 1, 2, 1);
    connectTiles(map, 'road', 1, 1, 1, 2);

    const state = { map, tick: 100 };
    const start = { x: 0, y: 1 };
    const goals = [{ x: 1, y: 2 }];
    const key = routeCacheKey('road', start, goals, {});
    const pathTurn = [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 2 }];

    // Store fresh route at tick 100 under sig 200
    syncRouteCacheSig(state, 200, 100);
    setCachedRoute(state, 200, key, pathTurn, 100);
    expect(getRouteCacheStats(state).sig).toBe(200);
    expect(getRouteCacheStats(state).size).toBe(1);

    // Attempt stale commit at tick 80 under older sig 100 -> must NOT clear cache or rewind sig
    setCachedRoute(state, 100, 'old-key', [{ x: 0, y: 1 }], 80);
    expect(getRouteCacheStats(state).sig).toBe(200);
    expect(getRouteCacheStats(state).size).toBe(1);
    expect(getCachedRoute(state, 'road', start, goals, {})).toEqual(pathTurn);

    // Add turnRules at (1,1) forbidding turning South when approaching from West (only straight allowed)
    map.tiles[1 * 6 + 1].turnRules = { W: TURN_STRAIGHT };
    expect(getCachedRoute(state, 'road', start, goals, {})).toBeUndefined();

    // Allow right turn (from West, turning South is right) -> valid again
    map.tiles[1 * 6 + 1].turnRules = { W: TURN_RIGHT };
    setCachedRoute(state, 200, key, pathTurn, 101);
    expect(getCachedRoute(state, 'road', start, goals, {})).toEqual(pathTurn);

    // Rail tile ownership check
    connectTiles(map, 'rail', 0, 4, 1, 4);
    connectTiles(map, 'rail', 1, 4, 2, 4);
    map.tiles[4 * 6 + 1].owner = 'rival';
    map.tiles[4 * 6 + 1].rivalId = 7;
    const rKey = routeCacheKey('rail', { x: 0, y: 4 }, [{ x: 2, y: 4 }], {});
    setCachedRoute(state, 200, rKey, [{ x: 0, y: 4 }, { x: 1, y: 4 }, { x: 2, y: 4 }], 102);

    // Player (owner: null) cannot use rival rail tile
    expect(getCachedRoute(state, 'rail', { x: 0, y: 4 }, [{ x: 2, y: 4 }], { owner: null })).toBeUndefined();
    // Rival 7 can use its own rail tile
    setCachedRoute(state, 200, rKey, [{ x: 0, y: 4 }, { x: 1, y: 4 }, { x: 2, y: 4 }], 103);
    expect(getCachedRoute(state, 'rail', { x: 0, y: 4 }, [{ x: 2, y: 4 }], { owner: 7 })).toEqual([
      { x: 0, y: 4 }, { x: 1, y: 4 }, { x: 2, y: 4 },
    ]);
  });

  test('cityServices invalidates _workerTownEnvCache on setCachedEnvMap and exports invalidateEnvCache', () => {
    const map = createMap(6, 6);
    const state = {
      tick: 10,
      map,
      towns: [{ id: 1, name: 'Alpha', x: 2, y: 2, houses: [{ x: 2, y: 2 }] }],
      cityBuildings: [],
      research: { educationLevel: 0 },
      settings: {},
    };

    const cleanEnv = { width: 6, height: 6, noise: new Float32Array(36), pollution: new Float32Array(36) };
    const pollutedEnv = { width: 6, height: 6, noise: new Float32Array(36).fill(80), pollution: new Float32Array(36).fill(80) };

    setCachedEnvMap(state, cleanEnv, 10);
    setCachedTownEnvReports(state, [{ townId: 1, report: { avgNoise: 0, avgPollution: 0, growthMultiplier: 1 } }], 10);
    const h1 = computeCityHappiness(state, { force: true });
    expect(h1.environment).toBe(100);

    // Updating envMap must invalidate stale town env reports so pollutedEnv takes effect immediately
    setCachedEnvMap(state, pollutedEnv, 12);
    const h2 = computeCityHappiness(state, { force: true });
    expect(h2.environment).toBe(20);

    // invalidateEnvCache clears all caches cleanly
    invalidateEnvCache(state);
    const h3 = computeCityHappiness(state);
    expect(h3.environment).toBe(100);
  });

  test('map.clearArea invalidates rail block cache', () => {
    const map = createMap(6, 6);
    connectTiles(map, 'rail', 1, 1, 2, 1);
    connectTiles(map, 'rail', 2, 1, 3, 1);
    map.tiles[1 * 6 + 1].signal = 1;
    const state = { map, industries: [], towns: [] };

    const b1 = blockIndex(state);
    expect(b1.blockOf[1 * 6 + 2]).toBeGreaterThanOrEqual(0);

    clearArea(state, 2, 1, 2, 1);
    const b2 = blockIndex(state);
    expect(b2).not.toBe(b1);
    expect(b2.blockOf[1 * 6 + 2]).toBe(-1);
  });

  test('workerOffload guards overlay.envMap on game switch and skips packNavGraph when no route candidates exist', async () => {
    const map = createMap(4, 4);
    const stateA = { tick: 50, map, cityBuildings: [{ id: 1 }], towns: [], vehicles: [], settings: { asyncWorkerHorizon: 0 } };
    const stateB = { tick: 1, map, cityBuildings: [], towns: [], vehicles: [], settings: { asyncWorkerHorizon: 0 } };
    const renderer = { overlay: { environment: true, envMap: null } };

    let resolveEnv;
    const pool = {
      computeEnvironmentPacked: () => new Promise((r) => { resolveEnv = r; }),
      computeRoutesParallel: () => { throw new Error('Should not dispatch routes'); },
      noteSkippedBatch: () => {},
    };
    const app = { simPool: pool, game: { state: stateA }, simCache: {} };
    const offload = createWorkerOffload();

    offload.step(app, renderer, 0, () => true);
    // Switch game before env promise resolves
    app.game.state = stateB;
    resolveEnv({ width: 4, height: 4, noise: new Float32Array(16), pollution: new Float32Array(16) });
    await Promise.resolve();
    await Promise.resolve();

    // Must NOT overwrite stateB's renderer overlay with stateA's envMap
    expect(renderer.overlay.envMap).toBeNull();
  });
});

describe('Wave 26 — 512x512 stress-map scaling & simPool isolation', () => {
  test('tickMultiCoreWorkers skips path_batch when there are zero dispatch/route requests', () => {
    const map = createMap(16, 16);
    const state = {
      tick: 5, // tick % 10 === 5 (PATH_CADENCE_OFFSET)
      map,
      towns: [],
      industries: [],
      stations: [],
      depots: [],
      vehicles: [],
      cityBuildings: [],
      settings: { asyncWorkerHorizon: 4 },
    };
    const pool = new MultiCoreSimWorkerPool({ horizon: 4, workerFactory: () => makeMockWorker() });
    attachSimWorkerPool(state, pool);

    const res = tickMultiCoreWorkers(state, pool);
    const pathJobs = res.scheduled.filter((j) => j.role === ROLE_PATH);
    expect(pathJobs.length).toBe(0);
    expect(pool.getTelemetry().roles[ROLE_PATH].dispatched).toBe(0);

    pool.destroy();
  });

  test('spatialIndex buildCityBuildingIndex uses WeakMap cache and invalidates on building mutation', () => {
    const state = {
      map: { width: 64, height: 64 },
      cityBuildings: [
        { id: 1, originX: 4, originY: 4, w: 2, h: 2, stage: 3 },
        { id: 2, originX: 20, originY: 20, w: 2, h: 2, stage: 2 },
      ],
    };

    const idx1 = buildCityBuildingIndex(state);
    const idx2 = buildCityBuildingIndex(state);
    expect(idx2).toBe(idx1);
    expect(queryRadius(idx1, 4, 4, 3)).toEqual([1]);

    // Mutate stage -> cache invalidates and rebuilds
    state.cityBuildings[1].stage = 3;
    const idx3 = buildCityBuildingIndex(state);
    expect(idx3).not.toBe(idx1);

    // Push a new building -> cache invalidates and rebuilds
    state.cityBuildings.push({ id: 3, originX: 5, originY: 5, w: 1, h: 1, stage: 3 });
    const idx4 = buildCityBuildingIndex(state);
    expect(idx4).not.toBe(idx3);
    expect(queryRadius(idx4, 4, 4, 3)).toEqual([1, 3]);
  });

  test('SimWorkerPool isolates _localNavGraph per instance and clears it on destroy()', async () => {
    const origWorker = globalThis.Worker;
    globalThis.Worker = undefined;
    try {
      const mapA = createMap(4, 4);
      connectTiles(mapA, 'road', 0, 0, 1, 0);
      const graphA = packNavGraph({ map: mapA });

      const poolA = new SimWorkerPool({ workerCount: 1 });
      const poolB = new SimWorkerPool({ workerCount: 1 });

      await poolA.dispatch('route_batch', {
        graph: graphA,
        requests: [{ key: 'r1', start: { x: 0, y: 0 }, goals: [{ x: 1, y: 0 }], layer: 'road' }],
      });
      expect(poolA._localNavGraph).toBe(graphA);
      expect(poolB._localNavGraph).toBeNull();

      // poolB without a graph must NOT see poolA's graph
      const resB = await poolB.dispatch('route_batch', {
        requests: [{ key: 'r1', start: { x: 0, y: 0 }, goals: [{ x: 1, y: 0 }], layer: 'road' }],
      });
      expect(resB.results[0].path).toBeNull();

      poolA.destroy();
      expect(poolA._localNavGraph).toBeNull();
      poolB.destroy();
    } finally {
      globalThis.Worker = origWorker;
    }
  });
});

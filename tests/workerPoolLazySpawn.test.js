import { describe, test, expect } from 'bun:test';
import { createSimWorkerPool as createLegacySimPool } from '../js/workers/simPool.js';
import {
  createSimWorkerPool as createMultiCorePool,
  ROLE_ECON,
  ROLE_SPATIAL,
  ROLE_PATH,
} from '../js/workers/simWorkerPool.js';
import {
  packEnvInput,
  packNavGraph,
  computeEnvironmentBand,
  evaluateTownEnvBatch,
  solveRouteBatch,
} from '../js/workers/simKernels.js';
import { handleEconMessage } from '../js/workers/econWorker.js';
import { handleSpatialMessage } from '../js/workers/spatialWorker.js';
import { handlePathMessage } from '../js/workers/pathWorker.js';
import { createMap } from '../js/simulation/map.js';
import { OPPOSITE } from '../js/simulation/constants.js';

const DIR = { N: 1, E: 2, S: 4, W: 8 };

function connectRoad(map, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const bit = dx === 1 ? DIR.E : dx === -1 ? DIR.W : dy === 1 ? DIR.S : DIR.N;
  map.tiles[y1 * map.width + x1].road |= bit;
  map.tiles[y2 * map.width + x2].road |= OPPOSITE[bit];
}

function makeMockSimPoolFactory() {
  const created = [];
  const factory = (_url, id) => {
    let cachedGraph = null;
    const w = {
      id,
      terminated: false,
      onmessage: null,
      onerror: null,
      postMessage(msg) {
        if (w.terminated) return;
        let result;
        if (msg.task === 'ping') {
          result = { pong: true, ts: Date.now() };
        } else if (msg.task === 'environment_band') {
          result = computeEnvironmentBand(msg.payload);
        } else if (msg.task === 'town_env_batch') {
          result = evaluateTownEnvBatch(msg.payload);
        } else if (msg.task === 'route_batch') {
          if (msg.payload.graph) cachedGraph = msg.payload.graph;
          result = solveRouteBatch({ graph: cachedGraph, requests: msg.payload.requests || [] });
        } else {
          throw new Error(`Unexpected task: ${msg.task}`);
        }
        queueMicrotask(() => {
          if (!w.terminated && typeof w.onmessage === 'function') {
            w.onmessage({
              data: {
                id: msg.id,
                ok: true,
                result,
                durationMs: 0.1,
                recvAt: Date.now(),
                doneAt: Date.now(),
              },
            });
          }
        });
      },
      terminate() {
        w.terminated = true;
      },
    };
    created.push(w);
    return w;
  };
  return { factory, created };
}

function makeMockMultiCoreFactory() {
  const created = [];
  const factory = (role, _url, index) => {
    const cache = new Map();
    const w = {
      role,
      index,
      terminated: false,
      onmessage: null,
      onerror: null,
      postMessage(msg) {
        if (w.terminated) return;
        let out;
        if (role === ROLE_ECON) out = handleEconMessage(msg, cache);
        else if (role === ROLE_SPATIAL) out = handleSpatialMessage(msg, cache);
        else if (role === ROLE_PATH) out = handlePathMessage(msg, cache);
        else throw new Error(`Unexpected role: ${role}`);
        if (typeof w.onmessage === 'function') {
          w.onmessage({ data: out.response });
        }
      },
      terminate() {
        w.terminated = true;
      },
    };
    created.push(w);
    return w;
  };
  return { factory, created };
}

describe('SimWorkerPool (simPool.js) — lazy worker spawning', () => {
  test('lazy: true spawns 0 workers at construction and spawns only on first offloaded batch', async () => {
    const mock = makeMockSimPoolFactory();
    const pool = createLegacySimPool({
      workerCount: 2,
      lazy: true,
      adaptiveThreshold: true,
      workerFactory: mock.factory,
    });

    // 0 workers at boot
    expect(mock.created.length).toBe(0);
    expect(pool.mode).toBe('idle');
    expect(pool.workersActive).toBe(0);
    const idleStats = pool.getStats();
    expect(idleStats.mode).toBe('idle');
    expect(idleStats.lazy).toBe(true);
    expect(idleStats.workerCount).toBe(2);
    expect(idleStats.workersActive).toBe(0);
    expect(idleStats.workers.length).toBe(2);

    // Below-threshold env batch (32x32 = 1024 < 4096) executes locally with 0 workers spawned
    const smallMap = createMap(32, 32);
    const smallPacked = packEnvInput({ map: smallMap, industries: [], towns: [] });
    const smallEnv = await pool.computeEnvironmentPacked(smallPacked);
    expect(smallEnv.width).toBe(32);
    expect(smallEnv.height).toBe(32);
    expect(mock.created.length).toBe(0);
    expect(pool.mode).toBe('idle');
    expect(pool.workersActive).toBe(0);

    // Above-threshold env batch (64x64 = 4096 >= 4096) triggers lazy spawn of 2 workers
    const largeMap = createMap(64, 64);
    const largePacked = packEnvInput({ map: largeMap, industries: [], towns: [] });
    const largeEnv = await pool.computeEnvironmentPacked(largePacked);
    expect(largeEnv.width).toBe(64);
    expect(largeEnv.height).toBe(64);
    expect(mock.created.length).toBe(2);
    expect(pool.mode).toBe('workers');
    expect(pool.workersActive).toBe(2);

    const activeStats = pool.getStats();
    expect(activeStats.mode).toBe('workers');
    expect(activeStats.workersActive).toBe(2);
    expect(activeStats.totalTasks).toBe(2);

    // Subsequent batch reuses the existing 2 workers without spawning more
    await pool.computeEnvironmentPacked(largePacked);
    expect(mock.created.length).toBe(2);

    pool.terminate();
    expect(pool.workersActive).toBe(0);
    expect(mock.created.every((w) => w.terminated)).toBe(true);
  });

  test('lazy: true spawns on first offloaded route batch and skips below-threshold batches', async () => {
    const mock = makeMockSimPoolFactory();
    const pool = createLegacySimPool({
      workerCount: 2,
      lazy: true,
      adaptiveThreshold: true,
      workerFactory: mock.factory,
    });

    const map = createMap(12, 6);
    for (let x = 0; x < 11; x++) connectRoad(map, x, 2, x + 1, 2);
    const graph = packNavGraph({ map });

    // 2 requests (< 6 minUnits) -> runs locally, 0 workers spawned
    const smallReqs = [
      { key: 'r0', start: { x: 0, y: 2 }, goals: [{ x: 5, y: 2 }], layer: 'road' },
      { key: 'r1', start: { x: 1, y: 2 }, goals: [{ x: 6, y: 2 }], layer: 'road' },
    ];
    const smallOut = await pool.computeRoutesParallel(graph, smallReqs);
    expect(smallOut.results.length).toBe(2);
    expect(smallOut.results[0].path).not.toBeNull();
    expect(mock.created.length).toBe(0);

    // 6 requests (>= 6 minUnits) -> lazily spawns 2 workers and solves across pool
    const bigReqs = Array.from({ length: 6 }, (_, i) => ({
      key: `b${i}`,
      start: { x: i, y: 2 },
      goals: [{ x: 11, y: 2 }],
      layer: 'road',
    }));
    const bigOut = await pool.computeRoutesParallel(graph, bigReqs);
    expect(bigOut.results.length).toBe(6);
    expect(bigOut.results.every((r) => Array.isArray(r.path) && r.path.length > 0)).toBe(true);
    expect(mock.created.length).toBe(2);
    expect(pool.mode).toBe('workers');
    expect(pool.workersActive).toBe(2);

    pool.terminate();
  });

  test('terminate() works cleanly on an unspawned lazy pool and rejects subsequent calls', async () => {
    const mock = makeMockSimPoolFactory();
    const pool = createLegacySimPool({
      workerCount: 2,
      lazy: true,
      workerFactory: mock.factory,
    });

    expect(mock.created.length).toBe(0);
    pool.terminate();
    expect(pool.workersActive).toBe(0);
    expect(pool.isReady()).toBe(false);
    expect(pool.getStats().workersActive).toBe(0);

    let rejected = false;
    try {
      await pool.dispatch('ping', null);
    } catch (err) {
      rejected = /terminated/i.test(err.message);
    }
    expect(rejected).toBe(true);
    expect(mock.created.length).toBe(0);
  });

  test('lazy defaults to false for backward compatibility (spawns eagerly)', () => {
    const mock = makeMockSimPoolFactory();
    const pool = createLegacySimPool({
      workerCount: 2,
      workerFactory: mock.factory,
    });

    expect(mock.created.length).toBe(2);
    expect(pool.mode).toBe('workers');
    expect(pool.workersActive).toBe(2);
    pool.terminate();
  });
});

describe('MultiCoreSimWorkerPool (simWorkerPool.js) — lazy worker spawning', () => {
  test('lazy: true with horizon: 0 spawns 0 workers and spawns role workers on setConfig({ horizon: 2 })', () => {
    const mock = makeMockMultiCoreFactory();
    const pool = createMultiCorePool({
      enabled: true,
      horizon: 0,
      lazy: true,
      hardwareConcurrency: 4, // 1 econ, 1 spatial, 1 path = 3 workers when spawned
      workerFactory: mock.factory,
    });

    // Zero workers at construction
    expect(mock.created.length).toBe(0);
    expect(pool.mode).toBe('idle');
    expect(pool.workersActive).toBe(0);

    const idleTel = pool.getTelemetry();
    expect(idleTel.mode).toBe('idle');
    expect(idleTel.lazy).toBe(true);
    expect(idleTel.horizon).toBe(0);
    expect(idleTel.workersActive).toBe(0);
    expect(idleTel.totalWorkers).toBe(0);
    expect(idleTel.roles[ROLE_ECON].workers).toBe(0);
    expect(idleTel.roles[ROLE_SPATIAL].workers).toBe(0);
    expect(idleTel.roles[ROLE_PATH].workers).toBe(0);

    // Classic horizon=0 job commits synchronously without spawning workers
    const syncJob = pool.scheduleJob({
      role: ROLE_SPATIAL,
      kind: 'diagnostics',
      dispatchTick: 10,
      payload: { vehicles: [], stations: [], buildings: [] },
    });
    expect(syncJob.dispatchedToWorker).toBe(false);
    expect(mock.created.length).toBe(0);
    const syncCommits = pool.drainReadyCommits(10);
    expect(syncCommits.length).toBe(1);
    expect(syncCommits[0].result.healthScore).toBe(100);

    // Enabling horizon > 0 via setConfig lazily spawns the 3 role workers
    pool.setConfig({ horizon: 2 });
    expect(mock.created.length).toBe(3);
    expect(pool.mode).toBe('workers');
    expect(pool.workersActive).toBe(3);

    const activeTel = pool.getTelemetry();
    expect(activeTel.mode).toBe('workers');
    expect(activeTel.horizon).toBe(2);
    expect(activeTel.workersActive).toBe(3);
    expect(activeTel.totalWorkers).toBe(3);
    expect(activeTel.roles[ROLE_ECON].workers).toBe(1);
    expect(activeTel.roles[ROLE_SPATIAL].workers).toBe(1);
    expect(activeTel.roles[ROLE_PATH].workers).toBe(1);

    // Async job dispatches to worker and commits at T + 2
    const asyncJob = pool.scheduleJob({
      role: ROLE_ECON,
      kind: 'power_water',
      dispatchTick: 20,
      payload: {
        powerPlants: [{ id: 'p1', x: 0, y: 0, capacity: 100 }],
        buildings: [{ id: 'b1', x: 2, y: 2, powerDemand: 50 }],
      },
    });
    expect(asyncJob.dispatchedToWorker).toBe(true);
    expect(asyncJob.commitTick).toBe(22);
    const asyncCommits = pool.drainReadyCommits(22);
    expect(asyncCommits.length).toBe(1);
    expect(asyncCommits[0].fromFallback).toBe(false);
    expect(asyncCommits[0].result.power.totalSupply).toBe(100);

    // Disabling horizon back to 0 terminates idle workers and returns to 'idle'
    pool.setConfig({ horizon: 0 });
    expect(pool.mode).toBe('idle');
    expect(pool.workersActive).toBe(0);
    expect(pool.getTelemetry().totalWorkers).toBe(0);
    expect(mock.created.every((w) => w.terminated)).toBe(true);

    // Re-enabling horizon spawns fresh workers cleanly
    pool.setConfig({ horizon: 4 });
    expect(mock.created.length).toBe(6);
    expect(pool.mode).toBe('workers');
    expect(pool.workersActive).toBe(3);

    pool.terminate();
    expect(pool.workersActive).toBe(0);
    expect(pool.getTelemetry().workersActive).toBe(0);
    expect(mock.created.every((w) => w.terminated)).toBe(true);
  });

  test('terminate() and getTelemetry() work cleanly in unspawned state', () => {
    const mock = makeMockMultiCoreFactory();
    const pool = createMultiCorePool({
      enabled: true,
      horizon: 0,
      lazy: true,
      workerFactory: mock.factory,
    });

    expect(pool.workersActive).toBe(0);
    const telBefore = pool.getTelemetry();
    expect(telBefore.mode).toBe('idle');
    expect(telBefore.workersActive).toBe(0);

    pool.terminate();
    expect(mock.created.length).toBe(0);
    expect(pool.workersActive).toBe(0);
    expect(pool.getTelemetry().workersActive).toBe(0);

    // setConfig after terminate does not spawn workers
    pool.setConfig({ horizon: 4 });
    expect(mock.created.length).toBe(0);
  });

  test('lazy defaults to false for backward compatibility (spawns eagerly even at horizon > 0)', () => {
    const mock = makeMockMultiCoreFactory();
    const pool = createMultiCorePool({
      enabled: true,
      horizon: 4,
      hardwareConcurrency: 4,
      workerFactory: mock.factory,
    });

    expect(mock.created.length).toBe(3);
    expect(pool.mode).toBe('workers');
    expect(pool.workersActive).toBe(3);
    pool.terminate();
  });
});

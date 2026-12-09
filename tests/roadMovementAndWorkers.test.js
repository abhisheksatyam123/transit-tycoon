/**
 * Regression & integration tests for:
 *  - Track 1: Road vehicle visual alignment (C1 Bezier junction turns, tram centerline,
 *    trapezoidal overtake ease-in/out) and blocking/deadlock fixes (keepClear exitBlocked,
 *    approachBlocker stopped-vehicle release, multi-lane proactive lane switching).
 *  - Track 2: Worker thread fixes (zero-alloc packed environment band parity, packNavGraph +
 *    solveRouteBatch A* parity with pathfinder.js, SimWorkerPool.computeRoutesParallel +
 *    routeCache O(L) hits & invalidation, runFullBenchmark, workerOffload route prefetch +
 *    town env reports, and async startup error auto-fallback).
 */
import { describe, test, expect } from 'bun:test';
import { Worker as NodeWorker } from 'node:worker_threads';
import { flatGame } from './helpers.js';
import { resolveRoadSegmentPose } from '../js/renderer/layers/objects.js';
import { roadSideSign } from '../js/config/roadSide.js';
import { OVERTAKE_TIMEOUT_TICKS } from '../js/simulation/roadOvertake.js';
import { approachBlocker, beginOccupancy } from '../js/simulation/blocking.js';
import { setKeepClear } from '../js/simulation/trafficSignals.js';
import { findPath } from '../js/simulation/pathfinder.js';
import { findVehiclePath, orderGoals } from '../js/simulation/routing.js';
import { getRouteCacheStats, setCachedRoute, routeCacheKey } from '../js/simulation/routeCache.js';
import { computeEnvironmentMap } from '../js/simulation/environment.js';
import { packEnvInput, computeEnvironmentBand, mergeEnvironmentBands, packNavGraph, solveRouteBatch } from '../js/workers/simKernels.js';
import { createSimWorkerPool } from '../js/workers/simPool.js';
import { createWorkerOffload } from '../js/simulation/workerOffload.js';

function nodeWorkerFactory() {
  return (workerUrl) => {
    const nw = new NodeWorker(workerUrl, { execArgv: [] });
    const adapter = {
      onmessage: null,
      onerror: null,
      postMessage(msg, transfer) {
        if (Array.isArray(transfer) && transfer.length > 0) nw.postMessage(msg, transfer);
        else nw.postMessage(msg);
      },
      terminate() { return nw.terminate(); },
    };
    nw.on('message', (data) => adapter.onmessage && adapter.onmessage({ data }));
    nw.on('error', (err) => adapter.onerror && adapter.onerror(err));
    return adapter;
  };
}

describe('Track 1 — Road vehicle visual alignment & blocking fixes', () => {
  test('90-degree junction turn produces C1-continuous position and smooth heading with zero boundary snap', () => {
    const g = flatGame(41);
    const map = g.state.map;
    expect(g.buildRoad(10, 20, 20, 20).ok).toBe(true);
    expect(g.buildRoad(15, 15, 15, 25).ok).toBe(true);
    roadSideSign.value = 1;

    const path = [{ x: 14, y: 20 }, { x: 15, y: 20 }, { x: 15, y: 21 }];
    // Approaching junction (progress = 0.999 on tile (14,20))
    const vIn = {
      id: 1, kind: 'road', roadType: 'bus', state: 'running',
      tx: 14, ty: 20, path, pathIndex: 0, progress: 0.999,
      history: [{ x: 14, y: 20 }, { x: 13, y: 20 }],
    };
    const segIn = resolveRoadSegmentPose(map, { x: 14.999, y: 20, dir: 2, part: 'bus', _info: vIn });

    // Just entered junction (progress = 0.001 on tile (15,20))
    const vOut = {
      id: 1, kind: 'road', roadType: 'bus', state: 'running',
      tx: 15, ty: 20, path, pathIndex: 1, progress: 0.001,
      history: [{ x: 15, y: 20 }, { x: 14, y: 20 }],
    };
    const segOut = resolveRoadSegmentPose(map, { x: 15, y: 20.001, dir: 4, part: 'bus', _info: vOut });

    // Position and angle must be continuous across the tile wrap (no lateral teleport or 90-deg snap)
    expect(Math.hypot(segIn._rx - segOut._rx, segIn._ry - segOut._ry)).toBeLessThan(0.01);
    expect(Math.abs(segIn._pang - segOut._pang)).toBeLessThan(0.05);
    // Mid-turn heading should be ~45 degrees (PI/4), smoothly between East (0) and South (PI/2)
    expect(segIn._pang).toBeGreaterThan(0.5);
    expect(segIn._pang).toBeLessThan(1.1);
  });

  test('trams stay centered on tram rails (zero car-lane lateral offset) even on 4-lane avenues', () => {
    const g = flatGame(42);
    const map = g.state.map;
    expect(g.buildRoad(10, 20, 20, 20).ok).toBe(true);
    const t = g.tile(15, 20);
    t.roadLanes = 4;
    t.highway = 1;
    roadSideSign.value = 1;

    const tram = { id: 1, kind: 'road', roadType: 'tram', state: 'running', tx: 15, ty: 20, path: [{ x: 15, y: 20 }, { x: 16, y: 20 }], pathIndex: 0, progress: 0.25, history: [{ x: 15, y: 20 }, { x: 14, y: 20 }] };
    const bus = { id: 2, kind: 'road', roadType: 'bus', state: 'running', tx: 15, ty: 20, path: [{ x: 15, y: 20 }, { x: 16, y: 20 }], pathIndex: 0, progress: 0.25, history: [{ x: 15, y: 20 }, { x: 14, y: 20 }] };

    const segTram = resolveRoadSegmentPose(map, { x: 15.25, y: 20, dir: 2, part: 'bus', _info: tram });
    const segBus = resolveRoadSegmentPose(map, { x: 15.25, y: 20, dir: 2, part: 'bus', _info: bus });

    expect(Math.abs(segTram._ry - 20)).toBeLessThan(1e-6);
    expect(Math.abs(segBus._ry - 20)).toBeGreaterThan(0.15);
  });

  test('overtaking eases smoothly back into cruise lane before OVERTAKE_TIMEOUT_TICKS', () => {
    const g = flatGame(43);
    const map = g.state.map;
    expect(g.buildRoad(10, 20, 20, 20).ok).toBe(true);
    roadSideSign.value = 1;

    const makeSeg = (ctr) => resolveRoadSegmentPose(map, {
      x: 15, y: 20, dir: 2, part: 'bus',
      _info: { id: 1, kind: 'road', roadType: 'bus', state: 'running', tx: 15, ty: 20, overtakeId: 99, overtakeCtr: ctr },
    });

    const normal = resolveRoadSegmentPose(map, {
      x: 15, y: 20, dir: 2, part: 'bus',
      _info: { id: 1, kind: 'road', roadType: 'bus', state: 'running', tx: 15, ty: 20 },
    });
    const midOvertake = makeSeg(Math.floor(OVERTAKE_TIMEOUT_TICKS / 2));
    const endOvertake = makeSeg(OVERTAKE_TIMEOUT_TICKS - 1);

    // Mid-overtake shifts to the opposite side; near timeout it has eased back toward normal lane
    expect(midOvertake._ry).toBeLessThan(20);
    expect(endOvertake._ry).toBeGreaterThan(midOvertake._ry);
    expect(Math.abs(endOvertake._ry - normal._ry)).toBeLessThan(Math.abs(midOvertake._ry - normal._ry));
  });

  test('approachBlocker does not hold perpendicular traffic for a vehicle stopped/blocked past 0.5', () => {
    const g = flatGame(44);
    const s = g.state;
    expect(g.buildRoad(15, 20, 25, 20).ok).toBe(true);
    expect(g.buildRoad(20, 15, 20, 25).ok).toBe(true);

    const stoppedEast = {
      id: 1, kind: 'road', roadType: 'bus', state: 'running',
      tx: 19, ty: 20, progress: 0.65, speed: 0, blockedBy: 99,
      path: [{ x: 19, y: 20 }, { x: 20, y: 20 }, { x: 21, y: 20 }], pathIndex: 0,
      history: [{ x: 19, y: 20 }, { x: 18, y: 20 }],
    };
    const movingSouth = {
      id: 2, kind: 'road', roadType: 'bus', state: 'running',
      tx: 20, ty: 19, progress: 0.30, speed: 0.1,
      path: [{ x: 20, y: 19 }, { x: 20, y: 20 }, { x: 20, y: 21 }], pathIndex: 0,
      history: [{ x: 20, y: 19 }, { x: 20, y: 18 }],
    };
    s.vehicles = [stoppedEast, movingSouth];
    const ctx = { state: s, occupancy: beginOccupancy(s) };
    expect(approachBlocker(ctx, movingSouth, 'road', 20, 20, 4)).toBeNull();
  });

  test('keepClear junction box holds approaching bus with TRAFFIC_HOLD when exit tile is occupied', () => {
    const g = flatGame(45);
    const s = g.state;
    expect(g.buildRoad(15, 20, 25, 20).ok).toBe(true);
    expect(g.buildRoad(20, 15, 20, 25).ok).toBe(true);
    expect(setKeepClear(s, 20, 20, true).ok).toBe(true);

    const blocker = {
      id: 1, kind: 'road', roadType: 'bus', modelId: 'bus_city', ownerId: null, state: 'stopped',
      tx: 21, ty: 20, progress: 0, speed: 0, maxSpeed: 0.2,
      path: [{ x: 21, y: 20 }, { x: 22, y: 20 }], pathIndex: 0, orders: [], orderIndex: 0,
      history: [{ x: 21, y: 20 }],
    };
    const approaching = {
      id: 2, kind: 'road', roadType: 'bus', modelId: 'bus_city', ownerId: null, state: 'running',
      tx: 19, ty: 20, progress: 0.25, speed: 0.1, maxSpeed: 0.2,
      path: [{ x: 19, y: 20 }, { x: 20, y: 20 }, { x: 21, y: 20 }, { x: 22, y: 20 }], pathIndex: 0,
      orders: [], orderIndex: 0,
      history: [{ x: 19, y: 20 }, { x: 18, y: 20 }],
    };
    s.vehicles = [blocker, approaching];
    for (let t = 0; t < 20; t++) g.step();
    expect(approaching.tx).toBe(19);
    expect(approaching.blockedBy).toBe(1); // Wave 23: preserves exit blocker vehicle ID for deadlock escape
  });
});

describe('Track 2 — Worker threads: packed env parity, A* route offload, cache & auto-fallback', () => {
  test('direct-packed computeEnvironmentBand matches computeEnvironmentMap byte-for-byte', () => {
    const g = flatGame(51);
    for (const t of g.state.map.tiles) { t.terrain = 'grass'; t.height = 0; delete t.building; }
    expect(g.buildRoad(5, 10, 25, 10).ok).toBe(true);
    expect(g.buildRail(5, 14, 25, 14).ok).toBe(true);
    g.tile(12, 10).highway = 1;
    g.tile(12, 10).roadLanes = 4;
    g.tile(16, 12).terrain = 'forest';
    g.tile(18, 12).park = true;

    const ref = computeEnvironmentMap(g.state);
    const packed = packEnvInput(g.state);
    const H = packed.height;
    const mid = Math.floor(H / 2);
    const b1 = computeEnvironmentBand({ packed, y0: 0, y1: mid - 1 });
    const b2 = computeEnvironmentBand({ packed, y0: mid, y1: H - 1 });
    const merged = mergeEnvironmentBands(packed.width, H, [b1, b2]);

    expect(Array.from(merged.noise)).toEqual(Array.from(ref.noise));
    expect(Array.from(merged.pollution)).toEqual(Array.from(ref.pollution));
  });

  test('packNavGraph + solveRouteBatch matches findPath identically on roads, one-way streets, and rail', () => {
    const g = flatGame(52);
    for (const t of g.state.map.tiles) { t.terrain = 'grass'; t.height = 0; delete t.building; }
    const s = g.state;
    expect(g.buildRoad(10, 10, 30, 10).ok).toBe(true);
    expect(g.buildRoad(10, 14, 30, 14).ok).toBe(true);
    expect(g.buildRoad(10, 10, 10, 14).ok).toBe(true);
    expect(g.buildRoad(30, 10, 30, 14).ok).toBe(true);
    // Make y=10 one-way eastbound
    for (let x = 12; x <= 28; x++) g.tile(x, 10).oneWay = 1;
    expect(g.buildRail(8, 22, 28, 22).ok).toBe(true);

    const graph = packNavGraph(s);
    const reqs = [
      { key: 'r1', start: { x: 11, y: 10 }, goals: [{ x: 29, y: 10 }], layer: 'road' },
      { key: 'r2', start: { x: 29, y: 10 }, goals: [{ x: 11, y: 10 }], layer: 'road' }, // must detour via y=14!
      { key: 'rl', start: { x: 8, y: 22 }, goals: [{ x: 28, y: 22 }], layer: 'rail' },
    ];
    const out = solveRouteBatch({ graph, requests: reqs });
    for (let i = 0; i < reqs.length; i++) {
      const expected = findPath(s.map, reqs[i].start, reqs[i].goals, reqs[i].layer);
      expect(out.results[i].path).toEqual(expected);
    }
  });

  test('SimWorkerPool.computeRoutesParallel runs on real OS worker threads and feeds routeCache hits', async () => {
    const g = flatGame(53);
    const s = g.state;
    expect(g.buildRoad(10, 20, 35, 20).ok).toBe(true);
    const stA = g.buildRoadStop(12, 20, 'bus').stationId;
    const stB = g.buildRoadStop(33, 20, 'bus').stationId;
    const dep = g.buildDepot(14, 21, 'road', 1).depotId;
    const v = g.buyVehicle(dep, { modelId: 'bus_city' }).vehicle;
    g.setOrders(v.id, [{ stationId: stA }, { stationId: stB }]);
    v.state = 'loading';
    v.tx = 12; v.ty = 20; v.orderIndex = 0;

    const pool = createSimWorkerPool({ workerCount: 2, workerFactory: nodeWorkerFactory() });
    try {
      const graph = packNavGraph(s);
      const goals = orderGoals(s, { ...v, orderIndex: 1 });
      const key = routeCacheKey('road', { x: 12, y: 20 }, goals, { electric: false, trk: 0 });
      const res = await pool.computeRoutesParallel(graph, [{ key, start: { x: 12, y: 20 }, goals, layer: 'road' }]);
      expect(res.results.length).toBe(1);
      expect(res.results[0].path.length).toBe(22);

      setCachedRoute(s, graph.sig, key, res.results[0].path, s.tick);
      const fromCache = findVehiclePath(s, v, goals);
      expect(fromCache).toEqual(res.results[0].path);
      expect(getRouteCacheStats(s).hits).toBe(1);

      // Full benchmark runs both env + routes
      const bench = await pool.runFullBenchmark(s);
      expect(bench.envMs).toBeGreaterThanOrEqual(0);
      expect(bench.routeMs).toBeGreaterThanOrEqual(0);
      expect(bench.routesSolved).toBeGreaterThan(0);

      // workerOffload dispatches route prefetch for active loading vehicle
      const offload = createWorkerOffload();
      const app = { game: g, simPool: pool, simCache: {} };
      offload.step(app, { overlay: {} }, 100, () => true);
      await new Promise((r) => setTimeout(r, 80));
      expect(pool.getStats().routeBatches).toBeGreaterThanOrEqual(2);
    } finally {
      pool.terminate();
    }
  });

  test('SimWorkerPool auto-falls back and replays pending tasks if browser Worker fails on startup', async () => {
    const savedWorker = globalThis.Worker;
    class BrokenWorker {
      constructor() {
        this.onmessage = null;
        this.onerror = null;
        setTimeout(() => { if (this.onerror) this.onerror({ message: 'Failed to load module worker' }); }, 5);
      }
      postMessage() {}
      terminate() {}
    }
    globalThis.Worker = BrokenWorker;
    try {
      const pool = createSimWorkerPool({ workerCount: 2 });
      expect(pool.mode).toBe('workers');
      const pong = await pool.dispatch('ping', null);
      expect(pong.pong).toBe(true);
      expect(pool.mode).toBe('fallback');
      pool.terminate();
    } finally {
      if (savedWorker === undefined) delete globalThis.Worker;
      else globalThis.Worker = savedWorker;
    }
  });
});

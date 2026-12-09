import { describe, test, expect } from 'bun:test';
import {
  PROTOCOL_VERSION,
  ROLE_ECON,
  ROLE_SPATIAL,
  ROLE_PATH,
  fnv1a32Bytes,
  fnv1a32String,
  fnv1a32TypedArrays,
  fnv1a32Snapshot,
  extractTransferables,
  packGridPayload,
  unpackGridPayload,
  packPathBatchPayload,
  unpackPathBatchPayload,
  createJobEnvelope,
} from '../js/workers/protocol.js';
import {
  packEnvInput,
  unpackEnvInput,
  envInputSignature,
  computeEnvironmentBand,
  mergeEnvironmentBands,
  packNavGraph,
  packDispatchGraph,
  ECON_CYCLE_TICKS,
  ECON_PHASE_TICKS,
  econPhaseForTick,
  runEconStaggerPhase,
  runSpatialCadenceJob,
  runPathBatchJob,
} from '../js/workers/simKernels.js';
import { handleEconMessage } from '../js/workers/econWorker.js';
import { handleSpatialMessage } from '../js/workers/spatialWorker.js';
import { handlePathMessage } from '../js/workers/pathWorker.js';
import {
  createSimWorkerPool,
  computeRoleWorkerCounts,
  executeKernelSync,
} from '../js/workers/simWorkerPool.js';
import { computeEnvironmentMap } from '../js/simulation/environment.js';
import { Game } from '../js/simulation/game.js';

/** Build a small deterministic synthetic road/rail/water state for fast path tests. */
function makeSyntheticTransportState(W = 10, H = 10) {
  const tiles = new Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      tiles[y * W + x] = { terrain: 'grass' };
    }
  }
  // Horizontal road along y = 2 from x = 1..8 (E=2, W=8)
  for (let x = 1; x <= 8; x++) {
    let bits = 0;
    if (x > 1) bits |= 8; // W
    if (x < 8) bits |= 2; // E
    tiles[2 * W + x].road = bits;
    tiles[2 * W + x].roadLanes = x === 4 ? 4 : 2;
  }
  // Vertical road branch at x = 5 from y = 2..7 (N=1, S=4)
  for (let y = 2; y <= 7; y++) {
    let bits = tiles[y * W + 5].road || 0;
    if (y > 2) bits |= 1; // N
    if (y < 7) bits |= 4; // S
    tiles[y * W + 5].road = bits;
  }
  // Horizontal rail along y = 5 from x = 0..6 (E=2, W=8)
  for (let x = 0; x <= 6; x++) {
    let bits = 0;
    if (x > 0) bits |= 8;
    if (x < 6) bits |= 2;
    tiles[5 * W + x].rail = bits;
  }
  // Water channel along y = 8 from x = 0..8
  for (let x = 0; x <= 8; x++) {
    tiles[8 * W + x].terrain = 'water';
  }
  return { map: { width: W, height: H, tiles }, industries: [], towns: [], research: null };
}

/**
 * Controllable mock Web Worker backed by the real Wave 19A worker handlers.
 * Allows testing immediate delivery, out-of-order replies, and late/stalled replies.
 */
function createControllableWorkerFactory({ autoDeliver = true } = {}) {
  const created = [];
  const heldReplies = [];

  const factory = (role, _url, index) => {
    const localCache = new Map();
    const sentMessages = [];
    const worker = {
      role,
      index,
      terminated: false,
      onmessage: null,
      onerror: null,
      sentMessages,
      postMessage(msg, transferList = []) {
        sentMessages.push({ msg, transferList });
        let out;
        if (role === ROLE_ECON) out = handleEconMessage(msg, localCache);
        else if (role === ROLE_SPATIAL) out = handleSpatialMessage(msg, localCache);
        else if (role === ROLE_PATH) out = handlePathMessage(msg, localCache);
        else throw new Error(`Unexpected role: ${role}`);

        const deliver = () => {
          if (!worker.terminated && typeof worker.onmessage === 'function') {
            worker.onmessage({ data: out.response });
          }
        };
        if (autoDeliver) deliver();
        else heldReplies.push({ role, jobId: msg.jobId, deliver });
      },
      terminate() {
        worker.terminated = true;
      },
    };
    created.push(worker);
    return worker;
  };

  return {
    factory,
    created,
    heldReplies,
    flushAll() {
      while (heldReplies.length > 0) heldReplies.shift().deliver();
    },
    flushReverse() {
      while (heldReplies.length > 0) heldReplies.pop().deliver();
    },
  };
}

describe('Wave 19A Track 2 — Protocol & FNV-1a Dirty-Signature Caching', () => {
  test('fnv1a32 helpers are deterministic, sensitive to 1-bit changes, and key-order independent', () => {
    const a = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const b = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const c = new Uint8Array([1, 2, 3, 4, 5, 7]);

    expect(PROTOCOL_VERSION).toBe(1);
    expect(fnv1a32Bytes(a)).toBe(fnv1a32Bytes(b));
    expect(fnv1a32Bytes(a)).not.toBe(fnv1a32Bytes(c));
    expect(fnv1a32String('transit-tycoon')).toBe(fnv1a32String('transit-tycoon'));
    expect(fnv1a32String('transit-tycoon')).not.toBe(fnv1a32String('transit-tycoon!'));

    const taSig1 = fnv1a32TypedArrays([a, new Uint16Array([10, 20])]);
    const taSig2 = fnv1a32TypedArrays([b, new Uint16Array([10, 20])]);
    const taSig3 = fnv1a32TypedArrays([a, new Uint16Array([10, 21])]);
    expect(taSig1).toBe(taSig2);
    expect(taSig1).not.toBe(taSig3);

    const snap1 = { z: 10, a: [1, 2], nested: { y: true, x: 'ok' }, grid: a };
    const snap2 = { nested: { x: 'ok', y: true }, grid: b, a: [1, 2], z: 10 };
    const snap3 = { nested: { x: 'ok', y: false }, grid: b, a: [1, 2], z: 10 };
    expect(fnv1a32Snapshot(snap1)).toBe(fnv1a32Snapshot(snap2));
    expect(fnv1a32Snapshot(snap1)).not.toBe(fnv1a32Snapshot(snap3));
  });

  test('packGridPayload / packPathBatchPayload extract transferable ArrayBuffers cleanly', () => {
    const W = 16;
    const H = 16;
    const N = W * H;
    const packed = packGridPayload({
      width: W,
      height: H,
      terrainHeight: new Uint8Array(N),
      road: new Uint8Array(N),
      lanes: new Uint8Array(N),
      buildingOccupancy: new Uint16Array(N),
    });
    expect(packed.transferList.length).toBe(4);
    expect(packed.byteLength).toBe(N * (1 + 1 + 1 + 2));
    expect(packed.signature).toBeGreaterThan(0);

    const unpacked = unpackGridPayload(packed.payload);
    expect(unpacked.width).toBe(W);
    expect(unpacked.height).toBe(H);
    expect(unpacked.signature).toBe(packed.signature);

    const st = makeSyntheticTransportState(10, 10);
    const graph = packDispatchGraph(st);
    const batch = packPathBatchPayload({
      graph,
      requests: [{ key: 'r1', mode: 'road_bfs', start: { x: 1, y: 2 }, goals: [{ x: 5, y: 2 }] }],
    });
    expect(batch.transferList.length).toBeGreaterThanOrEqual(7);
    expect(batch.byteLength).toBe(10 * 10 * 7);
    const unpackedBatch = unpackPathBatchPayload(batch.payload);
    expect(unpackedBatch.requests.length).toBe(1);
    expect(unpackedBatch.signature).toBe(graph.sig);

    const xfer = extractTransferables({ a: new Uint8Array(10), b: new Float32Array(4) });
    expect(xfer.transferList.length).toBe(2);
    expect(xfer.byteLength).toBe(10 + 16);
  });

  test('dirty-signature cache hit sends 0 bytes on unchanged nav graph and env grid', () => {
    const mock = createControllableWorkerFactory({ autoDeliver: true });
    const pool = createSimWorkerPool({
      enabled: true,
      horizon: 4,
      hardwareConcurrency: 4, // 1 econ, 1 spatial, 1 path -> deterministic single slot per role
      workerFactory: mock.factory,
    });

    const st = makeSyntheticTransportState(12, 12);
    const graph = packDispatchGraph(st);
    const req1 = [{ key: 't1', mode: 'road_bfs', start: { x: 1, y: 2 }, goals: [{ x: 5, y: 7 }] }];
    const req2 = [{ key: 't2', mode: 'road_bfs', start: { x: 1, y: 2 }, goals: [{ x: 8, y: 2 }] }];

    const s1 = pool.scheduleJob({
      role: ROLE_PATH,
      kind: 'path_batch',
      dispatchTick: 10,
      signature: graph.sig,
      payload: { graph, requests: req1, signature: graph.sig },
    });
    expect(s1.cacheHit).toBe(false);
    expect(s1.bytesTransferred).toBeGreaterThan(0);

    // Second job with same graph signature -> cache hit, 0 bytes transferred!
    const s2 = pool.scheduleJob({
      role: ROLE_PATH,
      kind: 'path_batch',
      dispatchTick: 12,
      signature: graph.sig,
      payload: { graph, requests: req2, signature: graph.sig },
    });
    expect(s2.cacheHit).toBe(true);
    expect(s2.bytesTransferred).toBe(0);

    const c1 = pool.drainReadyCommits(14);
    const c2 = pool.drainReadyCommits(16);
    expect(c1.length).toBe(1);
    expect(c1[0].result.results[0].found).toBe(true);
    expect(c2.length).toBe(1);
    expect(c2[0].cacheHit).toBe(true);
    expect(c2[0].result.results[0].found).toBe(true);
    expect(c2[0].result.results[0].steps).toBe(7);

    const tel = pool.getTelemetry();
    expect(tel.roles[ROLE_PATH].cacheHits).toBe(1);
    pool.destroy();
  });
});

describe('Wave 19A Track 2 — Uint8Array lanes Optimization & EnvMap Parity', () => {
  test('lanes is Uint8Array cutting 96x96 EnvMap typed-array payload by ~43% (63 KB -> 36 KB)', () => {
    const W = 96;
    const H = 96;
    const N = W * H;
    const tiles = new Array(N);
    for (let i = 0; i < N; i++) {
      tiles[i] = i % 13 === 0 ? { terrain: 'grass', road: 15, roadLanes: (i % 6) + 1 } : { terrain: 'grass' };
    }
    const packed = packEnvInput({ map: { width: W, height: H, tiles }, industries: [], research: null });

    expect(packed.lanes).toBeInstanceOf(Uint8Array);
    expect(packed.lanes.byteLength).toBe(N);

    const optimizedBytes = packed.terrain.byteLength + packed.flags.byteLength + packed.lanes.byteLength;
    const legacyBytes = N * (1 + 2 + 4); // Uint8 + Uint16 + Float32 = 64,512 B
    const savings = (legacyBytes - optimizedBytes) / legacyBytes;

    expect(optimizedBytes).toBe(36864); // 36 KB
    expect(legacyBytes).toBe(64512); // 63 KB
    expect(savings).toBeGreaterThan(0.42);
    expect(savings).toBeLessThan(0.44);

    // Unpack preserves integer roadLanes cleanly
    const unpacked = unpackEnvInput(packed);
    expect(unpacked.map.tiles[0].roadLanes).toBe(1);
    expect(unpacked.map.tiles[1].roadLanes).toBeUndefined();
    expect(envInputSignature(packed)).toBeGreaterThan(0);
  });

  test('computeEnvironmentBand with Uint8Array lanes matches computeEnvironmentMap byte-for-byte', () => {
    const g = Game.create({ seed: 1 });
    const st = g.state;
    const packed = packEnvInput(st);
    expect(packed.lanes).toBeInstanceOf(Uint8Array);

    const H = st.map.height;
    const bands = [];
    for (let y = 0; y < H; y += 32) {
      bands.push(computeEnvironmentBand({ packed, y0: y, y1: Math.min(H - 1, y + 31) }));
    }
    const merged = mergeEnvironmentBands(st.map.width, H, bands);
    const ref = computeEnvironmentMap(st);

    let diffs = 0;
    for (let i = 0; i < ref.noise.length; i++) {
      if (ref.noise[i] !== merged.noise[i] || ref.pollution[i] !== merged.pollution[i]) diffs++;
    }
    expect(diffs).toBe(0);
    expect(merged.maxNoise).toBe(ref.maxNoise);
    expect(merged.maxPollution).toBe(ref.maxPollution);
  }, 60000);
});

describe('Wave 19A Track 2 — Staggered Econ, Spatial Cadence & Batched Path Kernels', () => {
  test('all 4 econ stagger phases (0, 6, 12, 18) execute deterministically', () => {
    expect(ECON_CYCLE_TICKS).toBe(24);
    expect(ECON_PHASE_TICKS).toEqual([0, 6, 12, 18]);
    expect(econPhaseForTick(0)).toBe(0);
    expect(econPhaseForTick(6)).toBe(1);
    expect(econPhaseForTick(12)).toBe(2);
    expect(econPhaseForTick(18)).toBe(3);
    expect(econPhaseForTick(24)).toBe(0);
    expect(econPhaseForTick(7)).toBe(-1);

    // Phase 0: Power & Water
    const p0Snap = {
      powerPlants: [{ id: 'pp1', x: 5, y: 5, capacity: 100, fuelRatio: 1, staffRatio: 0.9 }],
      waterSources: [{ id: 'ws1', x: 6, y: 5, capacity: 80, radius: 15 }],
      buildings: [
        { id: 'b1', x: 8, y: 5, powerDemand: 50, waterDemand: 40 },
        { id: 'b2', x: 10, y: 5, powerDemand: 60, waterDemand: 60 },
        { id: 'b3', x: 50, y: 50, powerDemand: 20, waterDemand: 20 },
      ],
    };
    const r0a = runEconStaggerPhase(0, p0Snap);
    const r0b = runEconStaggerPhase(0, p0Snap);
    expect(r0a).toEqual(r0b);
    expect(r0a.kind).toBe('power_water');
    expect(r0a.power.totalSupply).toBe(90);
    expect(r0a.power.totalDemand).toBe(110);
    expect(r0a.power.deficitCount).toBe(3); // 2 brownout + 1 out of reach
    expect(r0a.water.dryCount).toBe(3);

    // Phase 1: Supply Chain & Waste
    const p1Snap = {
      producers: [{ resource: 'steel', rate: 25, efficiency: 0.8 }, { resource: 'coal', rate: 30 }],
      consumers: [{ resource: 'steel', rate: 30 }, { resource: 'coal', rate: 10 }],
      stockpiles: { steel: 5, coal: 100 },
      wasteGenerators: [{ population: 200, jobs: 40 }],
      wasteFacilities: [{ kind: 'recycling', capacity: 15 }],
    };
    const r1 = runEconStaggerPhase(6, p1Snap);
    expect(r1.phase).toBe(1);
    expect(r1.kind).toBe('supply_waste');
    expect(r1.supplyChain.netDeltaByResource.steel).toBe(-10);
    expect(r1.supplyChain.bottlenecks.length).toBe(1);
    expect(r1.supplyChain.bottlenecks[0].resource).toBe('steel');
    expect(r1.waste.totalGenerated).toBe(22);
    expect(r1.waste.overflow).toBe(7);
    expect(r1.waste.scrapRecovered).toBe(2.25);

    // Phase 2: Distribution Office Matching / Route Priority Plan
    const p2Snap = {
      offices: [{ id: 'do1', x: 10, y: 10, radius: 25, fleetCapacity: 30 }],
      sources: [{ id: 'src1', x: 12, y: 10, resource: 'packaged_food', stock: 80, capacity: 100, minRatio: 0.3 }],
      sinks: [
        { id: 'shopA', x: 14, y: 10, resource: 'packaged_food', stock: 10, capacity: 100, maxRatio: 0.7 },
        { id: 'shopB', x: 18, y: 10, resource: 'packaged_food', stock: 40, capacity: 100, maxRatio: 0.7 },
      ],
    };
    const r2 = runEconStaggerPhase(12, p2Snap);
    expect(r2.phase).toBe(2);
    expect(r2.kind).toBe('distribution_plan');
    expect(r2.assignments.length).toBe(1); // shopA has higher urgency (10% fill) and takes full 30 fleet cap
    expect(r2.assignments[0].sinkId).toBe('shopA');
    expect(r2.assignments[0].qty).toBe(30);
    expect(r2.unmetSinks.length).toBe(2);

    // Phase 3: Workforce, Citizen Needs & Population Pressure Delta
    const p3Snap = {
      season: 'winter',
      towns: [
        { id: 't1', population: 1000, workers: 650, foodSatisfaction: 0.9, goodsSatisfaction: 0.85, clothesSatisfaction: 0.8, heatingSatisfaction: 0.95 },
        { id: 't2', population: 400, workers: 260, foodSatisfaction: 0.3, goodsSatisfaction: 0.3, clothesSatisfaction: 0.2, heatingSatisfaction: 0.2 },
      ],
      workplaces: [
        { id: 'w1', jobs: 500 },
        { id: 'w2', jobs: 300 },
      ],
    };
    const r3 = runEconStaggerPhase(18, p3Snap);
    expect(r3.phase).toBe(3);
    expect(r3.kind).toBe('workforce_population');
    expect(r3.workforce.totalJobs).toBe(800);
    expect(r3.workforce.staffingRatio).toBe(1);
    expect(r3.populationDelta.byTown.length).toBe(2);
    expect(r3.populationDelta.byTown[0].happiness).toBeGreaterThan(r3.populationDelta.byTown[1].happiness);
  });

  test('spatial cadence jobs (env_grid, diagnostics, ai_candidates) are deterministic', () => {
    const st = makeSyntheticTransportState(10, 10);
    const packed = packEnvInput(st);
    const envRes = runSpatialCadenceJob('env_grid', { packed, y0: 0, y1: 9 });
    expect(envRes.kind).toBe('env_grid');
    expect(envRes.noise).toBeInstanceOf(Float32Array);
    expect(envRes.pollution).toBeInstanceOf(Float32Array);
    expect(envRes.landValue).toBeInstanceOf(Float32Array);
    expect(envRes.landValue.length).toBe(100);
    expect(envRes.avgLandValue).toBeGreaterThan(0);

    const diagRes = runSpatialCadenceJob('diagnostics', {
      vehicles: [{ id: 1, lost: true, profit: -120, x: 3, y: 4 }],
      stations: [{ id: 2, waiting: 180, x: 5, y: 5 }],
      buildings: [{ id: 3, powerRatio: 0.2, waterRatio: 1, x: 8, y: 8 }],
    });
    expect(diagRes.kind).toBe('diagnostics');
    expect(diagRes.severityCounts.error).toBe(1);
    expect(diagRes.severityCounts.warn).toBe(2);
    expect(diagRes.severityCounts.info).toBe(1);
    expect(diagRes.issues[0].severity).toBe('error');

    const aiRes = runSpatialCadenceJob('ai_candidates', {
      towns: [
        { id: 1, x: 5, y: 5, population: 1200 },
        { id: 2, x: 30, y: 10, population: 900 },
      ],
      industries: [
        { id: 10, x: 4, y: 20, produces: 'coal', output: 60 },
        { id: 11, x: 25, y: 22, accepts: ['coal'] },
      ],
    });
    expect(aiRes.kind).toBe('ai_candidates');
    expect(aiRes.candidates.length).toBe(2);
    expect(aiRes.candidates[0].score).toBeGreaterThanOrEqual(aiRes.candidates[1].score);
  });

  test('runPathBatchJob solves road_bfs, road A*, rail A*, and ship A* deterministically', () => {
    const st = makeSyntheticTransportState(10, 10);
    const graph = packDispatchGraph(st);

    const batch = {
      graph,
      requests: [
        { key: 'co-bfs', mode: 'road_bfs', start: { x: 1, y: 2 }, goals: [{ x: 5, y: 7 }], maxSteps: 30 },
        { key: 'truck-astar', mode: 'road', start: { x: 1, y: 2 }, goals: [{ x: 8, y: 2 }] },
        { key: 'train-astar', mode: 'rail', start: { x: 0, y: 5 }, goals: [{ x: 6, y: 5 }] },
        { key: 'ship-astar', mode: 'ship', start: { x: 0, y: 8 }, goals: [{ x: 8, y: 8 }] },
        { key: 'unreachable', mode: 'road_bfs', start: { x: 1, y: 2 }, goals: [{ x: 9, y: 9 }] },
      ],
    };

    const resA = runPathBatchJob(batch);
    const resB = runPathBatchJob(batch);
    expect(resA).toEqual(resB);
    expect(resA.solvedCount).toBe(4);
    expect(resA.failedCount).toBe(1);
    expect(resA.results[0].steps).toBe(9); // (1,2)->(5,2) = 4 + (5,2)->(5,7) = 5
    expect(resA.results[1].steps).toBe(7);
    expect(resA.results[2].steps).toBe(6);
    expect(resA.results[3].steps).toBe(8);
    expect(resA.results[4].found).toBe(false);
  });
});

describe('Wave 19A Track 2 — MultiCoreSimWorkerPool Fixed-Horizon & Fallback Parity', () => {
  test('computeRoleWorkerCounts auto-sizes path workers from hardwareConcurrency', () => {
    expect(computeRoleWorkerCounts(2)).toEqual({ econ: 1, spatial: 1, path: 1 });
    expect(computeRoleWorkerCounts(4)).toEqual({ econ: 1, spatial: 1, path: 1 });
    expect(computeRoleWorkerCounts(6)).toEqual({ econ: 1, spatial: 1, path: 2 });
    expect(computeRoleWorkerCounts(12)).toEqual({ econ: 1, spatial: 1, path: 2 });
  });

  test('fixed-horizon T -> T + K commits ONLY at commitTick in deterministic jobId order even with out-of-order replies', () => {
    const mock = createControllableWorkerFactory({ autoDeliver: false });
    const pool = createSimWorkerPool({
      enabled: true,
      horizon: 4,
      hardwareConcurrency: 8,
      workerFactory: mock.factory,
    });

    const snap0 = {
      powerPlants: [{ id: 'p1', x: 0, y: 0, capacity: 120 }],
      buildings: [{ id: 'b1', x: 2, y: 2, powerDemand: 60 }],
    };
    const snap1 = {
      producers: [{ resource: 'coal', rate: 40 }],
      consumers: [{ resource: 'coal', rate: 15 }],
      stockpiles: { coal: 20 },
    };

    const j1 = pool.scheduleJob({ role: ROLE_ECON, kind: 'power_water', dispatchTick: 10, payload: snap0 });
    const j2 = pool.scheduleJob({ role: ROLE_ECON, kind: 'supply_waste', dispatchTick: 10, payload: snap1 });
    const j3 = pool.scheduleJob({ role: ROLE_SPATIAL, kind: 'diagnostics', dispatchTick: 12, payload: { vehicles: [{ id: 9, lost: true }] } });

    expect(j1.commitTick).toBe(14);
    expect(j2.commitTick).toBe(14);
    expect(j3.commitTick).toBe(16);

    // Deliver worker replies in REVERSE order before commitTick
    mock.flushReverse();

    // Nothing should commit early at tick 13
    expect(pool.drainReadyCommits(13)).toEqual([]);

    // At tick 14, ONLY j1 and j2 commit, strictly in ascending jobId order [j1, j2]
    const commits14 = pool.drainReadyCommits(14);
    expect(commits14.map((c) => c.jobId)).toEqual([j1.jobId, j2.jobId]);
    expect(commits14[0].fromFallback).toBe(false);
    expect(commits14[1].fromFallback).toBe(false);
    expect(commits14[0].result).toEqual(executeKernelSync(ROLE_ECON, 'power_water', snap0));
    expect(commits14[1].result).toEqual(executeKernelSync(ROLE_ECON, 'supply_waste', snap1));

    // At tick 16, j3 commits
    const commits16 = pool.drainReadyCommits(16);
    expect(commits16.length).toBe(1);
    expect(commits16[0].jobId).toBe(j3.jobId);

    pool.destroy();
  });

  test('late worker triggers synchronous fallback with bit-identical output and discards stale reply', () => {
    const fastMock = createControllableWorkerFactory({ autoDeliver: true });
    const slowMock = createControllableWorkerFactory({ autoDeliver: false });

    const fastPool = createSimWorkerPool({ enabled: true, horizon: 4, hardwareConcurrency: 4, workerFactory: fastMock.factory });
    const slowPool = createSimWorkerPool({ enabled: true, horizon: 4, hardwareConcurrency: 4, workerFactory: slowMock.factory });

    const st = makeSyntheticTransportState(10, 10);
    const packed = packEnvInput(st);
    const graph = packDispatchGraph(st);

    // Schedule identical spatial + path jobs on both pools
    fastPool.scheduleJob({ role: ROLE_SPATIAL, kind: 'env_grid', dispatchTick: 20, signature: packed.sig, payload: { packed, y0: 0, y1: 9 } });
    slowPool.scheduleJob({ role: ROLE_SPATIAL, kind: 'env_grid', dispatchTick: 20, signature: packed.sig, payload: { packed, y0: 0, y1: 9 } });

    const pathPayload = {
      graph,
      signature: graph.sig,
      requests: [{ key: 'co-1', mode: 'road_bfs', start: { x: 1, y: 2 }, goals: [{ x: 5, y: 7 }] }],
    };
    fastPool.scheduleJob({ role: ROLE_PATH, kind: 'path_batch', dispatchTick: 20, signature: graph.sig, payload: pathPayload });
    slowPool.scheduleJob({ role: ROLE_PATH, kind: 'path_batch', dispatchTick: 20, signature: graph.sig, payload: pathPayload });

    // Commit at tick 24: fastPool uses worker results, slowPool workers haven't replied -> sync fallback!
    const fastCommits = fastPool.drainReadyCommits(24);
    const slowCommits = slowPool.drainReadyCommits(24);

    expect(fastCommits.length).toBe(2);
    expect(slowCommits.length).toBe(2);
    expect(fastCommits[0].fromFallback).toBe(false);
    expect(slowCommits[0].fromFallback).toBe(true);
    expect(slowCommits[1].fromFallback).toBe(true);

    // Bit-identical Float32Array env grids and path outputs
    expect(Array.from(slowCommits[0].result.noise)).toEqual(Array.from(fastCommits[0].result.noise));
    expect(Array.from(slowCommits[0].result.pollution)).toEqual(Array.from(fastCommits[0].result.pollution));
    expect(Array.from(slowCommits[0].result.landValue)).toEqual(Array.from(fastCommits[0].result.landValue));
    expect(slowCommits[1].result).toEqual(fastCommits[1].result);

    // Now the late workers finally reply -> MUST be discarded silently as stale!
    slowMock.flushAll();
    const slowTel = slowPool.getTelemetry();
    expect(slowTel.mode).toBe('workers');
    expect(slowTel.roles[ROLE_SPATIAL].lateFallbacks).toBe(1);
    expect(slowTel.roles[ROLE_PATH].lateFallbacks).toBe(1);
    expect(slowTel.lateFallbacks).toBe(2);
    expect(slowTel.staleRepliesDiscarded).toBe(2);
    expect(slowTel.pending).toBe(0);

    fastPool.destroy();
    slowPool.destroy();
  });

  test('headless Node sync-fallback mode and horizon=0 Classic Mode work cleanly', () => {
    // No workerFactory & typeof Worker === 'undefined' in Node -> automatic sync-fallback mode
    // Bun exposes a global Worker constructor, so hide it to emulate headless Node for this check
    const savedWorker = globalThis.Worker;
    let headlessPool;
    try {
      delete globalThis.Worker;
      headlessPool = createSimWorkerPool({ enabled: true, horizon: 10 });
      expect(headlessPool.getTelemetry().mode).toBe('sync-fallback');
    } finally {
      if (savedWorker !== undefined) globalThis.Worker = savedWorker;
    }

    const j = headlessPool.scheduleJob({
      role: ROLE_ECON,
      kind: 'power_water',
      dispatchTick: 0,
      payload: { powerPlants: [{ id: 'p', x: 0, y: 0, capacity: 50 }], buildings: [{ id: 'b', x: 1, y: 1, powerDemand: 25 }] },
    });
    expect(j.commitTick).toBe(10);
    expect(headlessPool.drainReadyCommits(9)).toEqual([]);
    const commits = headlessPool.drainReadyCommits(10);
    expect(commits.length).toBe(1);
    expect(commits[0].result.power.coverageRatio).toBe(1);
    expect(headlessPool.getTelemetry().lateFallbacks).toBe(0); // headless sync-fallback != late worker

    // Classic Mode: horizon = 0 commits at dispatchTick with zero worker dispatch
    const mock = createControllableWorkerFactory({ autoDeliver: true });
    const classicPool = createSimWorkerPool({ enabled: true, horizon: 0, workerFactory: mock.factory });
    const cj = classicPool.scheduleJob({
      role: ROLE_SPATIAL,
      kind: 'diagnostics',
      dispatchTick: 42,
      payload: { vehicles: [], stations: [], buildings: [] },
    });
    expect(cj.horizon).toBe(0);
    expect(cj.commitTick).toBe(42);
    expect(cj.dispatchedToWorker).toBe(false);
    const cCommits = classicPool.drainReadyCommits(42);
    expect(cCommits.length).toBe(1);
    expect(cCommits[0].result.healthScore).toBe(100);

    headlessPool.destroy();
    classicPool.destroy();
  });
});

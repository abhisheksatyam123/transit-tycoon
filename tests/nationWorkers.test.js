import { describe, test, expect } from 'bun:test';
import {
  computeDepositBandKernel,
  computeLogisticsMatchKernel,
  computeWorkforceCatchmentKernel,
  packNationLogisticsInput,
  packWorkforceCatchmentInput,
} from '../js/workers/nationKernels.js';
import {
  generateDepositsParallel,
  dispatchNationLogisticsBatch,
  dispatchWorkforceCatchmentBatch,
} from '../js/simulation/nationWorkerOffload.js';

/** Build a deterministic test map with a diagonal river and coastal water tiles. */
function makeTestMap(width, height) {
  const tiles = new Array(width * height);
  const waterFlags = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const isWater = x === 0 || y === height - 1 || Math.abs(x - y) <= 1;
      waterFlags[idx] = isWater ? 1 : 0;
      tiles[idx] = { terrain: isWater ? 'water' : 'grass', height: 1 };
    }
  }
  return { width, height, tiles, waterFlags };
}

/** Create a mock multi-worker pool that asynchronously executes nation kernels. */
function makeMockPool(ready = true) {
  const calls = [];
  return {
    calls,
    isReady() {
      return ready;
    },
    dispatch(task, payload) {
      calls.push({ task, payload });
      return Promise.resolve().then(() => {
        if (task === 'nation_deposit_band') {
          return computeDepositBandKernel(payload);
        }
        if (task === 'nation_logistics_match') {
          return computeLogisticsMatchKernel(payload);
        }
        if (task === 'nation_workforce_catchment') {
          return computeWorkforceCatchmentKernel(payload);
        }
        throw new Error(`Unexpected mock task: ${task}`);
      });
    },
  };
}

describe('nationKernels — computeDepositBandKernel', () => {
  test('4-band split and stitch is bit-for-bit identical to single full-map call and skips water', () => {
    const width = 40;
    const height = 37; // intentionally not divisible by 4 to test uneven band remainder
    const { waterFlags } = makeTestMap(width, height);
    const seed = 133742;

    const full = computeDepositBandKernel({
      width,
      height,
      yStart: 0,
      yEnd: height,
      seed,
      waterFlags,
    });

    expect(full.yStart).toBe(0);
    expect(full.yEnd).toBe(height);
    expect(full.depositTypes instanceof Uint8Array).toBe(true);
    expect(full.richness instanceof Uint8Array).toBe(true);
    expect(full.depositTypes.length).toBe(width * height);
    expect(full.richness.length).toBe(width * height);

    // Split into 4 bands manually and stitch
    const stitchedTypes = new Uint8Array(width * height);
    const stitchedRichness = new Uint8Array(width * height);
    const bandCount = 4;
    const base = Math.floor(height / bandCount);
    const rem = height % bandCount;
    let y = 0;
    for (let b = 0; b < bandCount; b++) {
      const rows = base + (b < rem ? 1 : 0);
      const slice = computeDepositBandKernel({
        width,
        height,
        yStart: y,
        yEnd: y + rows,
        seed,
        waterFlags,
      });
      expect(slice.depositTypes.length).toBe(rows * width);
      expect(slice.richness.length).toBe(rows * width);
      stitchedTypes.set(slice.depositTypes, y * width);
      stitchedRichness.set(slice.richness, y * width);
      y += rows;
    }

    // Bit-for-bit equality across every tile
    let nonZeroDeposits = 0;
    for (let i = 0; i < width * height; i++) {
      expect(stitchedTypes[i]).toBe(full.depositTypes[i]);
      expect(stitchedRichness[i]).toBe(full.richness[i]);

      if (waterFlags[i] === 1) {
        expect(full.depositTypes[i]).toBe(0);
        expect(full.richness[i]).toBe(0);
      } else if (full.depositTypes[i] > 0) {
        nonZeroDeposits += 1;
        expect(full.depositTypes[i]).toBeGreaterThanOrEqual(1);
        expect(full.depositTypes[i]).toBeLessThanOrEqual(8);
        expect(full.richness[i]).toBeGreaterThanOrEqual(20);
        expect(full.richness[i]).toBeLessThanOrEqual(100);
      } else {
        expect(full.richness[i]).toBe(0);
      }
    }
    expect(nonZeroDeposits).toBeGreaterThan(0);
  });

  test('is deterministic for identical seeds and varies across distinct seeds', () => {
    const width = 24;
    const height = 24;
    const waterFlags = new Uint8Array(width * height);

    const runA = computeDepositBandKernel({ width, height, yStart: 0, yEnd: height, seed: 99, waterFlags });
    const runB = computeDepositBandKernel({ width, height, yStart: 0, yEnd: height, seed: 99, waterFlags });
    const runC = computeDepositBandKernel({ width, height, yStart: 0, yEnd: height, seed: 100, waterFlags });

    expect(Array.from(runA.depositTypes)).toEqual(Array.from(runB.depositTypes));
    expect(Array.from(runA.richness)).toEqual(Array.from(runB.richness));

    let diffs = 0;
    for (let i = 0; i < runA.depositTypes.length; i++) {
      if (runA.depositTypes[i] !== runC.depositTypes[i]) diffs += 1;
    }
    expect(diffs).toBeGreaterThan(0);
  });
});

describe('nationKernels — computeLogisticsMatchKernel', () => {
  test('assigns each needy site to nearest stocked source within maxRadius and returns -1 when out of range or depleted', () => {
    const siteCoords = new Int32Array([
      2, 2,   // site 0: nearest stocked is source 1 at (4, 3) -> dist 3 (source 0 at (2, 2) is depleted)
      20, 20, // site 1: out of maxRadius (10) from all stocked sources -> -1
      5, 5,   // site 2: siteNeeds = 0 -> -1
      10, 10, // site 3: equidistant to source 2 (10, 14) [dist 4] and source 3 (14, 10) [dist 4] -> tie breaks to lower index 2
    ]);
    const siteNeeds = new Int32Array([12, 8, 0, 5]);

    const sourceCoords = new Int32Array([
      2, 2,   // source 0: depleted (stock 0)
      4, 3,   // source 1: stock 50
      10, 14, // source 2: stock 30
      14, 10, // source 3: stock 30
    ]);
    const sourceStock = new Int32Array([0, 50, 30, 30]);

    const { assignedSource, distances } = computeLogisticsMatchKernel({
      siteCoords,
      siteNeeds,
      sourceCoords,
      sourceStock,
      maxRadius: 10,
    });

    expect(assignedSource instanceof Int32Array).toBe(true);
    expect(distances instanceof Int32Array).toBe(true);
    expect(Array.from(assignedSource)).toEqual([1, -1, -1, 2]);
    expect(Array.from(distances)).toEqual([3, -1, -1, 4]);
  });

  test('packNationLogisticsInput packs site material deficits and source stocks accurately', () => {
    const sites = [
      { id: 's1', x: 3, y: 4, required: { timber: 10, stone: 6 }, delivered: { timber: 4, stone: 6 } },
      { id: 's2', x: 8, y: 9, required: { timber: 5 }, delivered: { timber: 5 } },
    ];
    const sources = [
      { id: 'b1', x: 5, y: 4, produces: { timber: 6 } },
      { id: 'b2', x: 1, y: 1, stock: 0 },
    ];

    const packed = packNationLogisticsInput(sites, sources);
    expect(Array.from(packed.siteCoords)).toEqual([3, 4, 8, 9]);
    expect(Array.from(packed.siteNeeds)).toEqual([6, 0]);
    expect(Array.from(packed.sourceCoords)).toEqual([5, 4, 1, 1]);
    expect(Array.from(packed.sourceStock)).toEqual([6, 0]);

    const res = computeLogisticsMatchKernel({ ...packed, maxRadius: 10 });
    expect(Array.from(res.assignedSource)).toEqual([0, -1]);
    expect(Array.from(res.distances)).toEqual([2, -1]);
  });
});

describe('nationKernels — computeWorkforceCatchmentKernel', () => {
  test('sums reachable workers and computes population-weighted average commute distance', () => {
    const housingCoords = new Int32Array([
      0, 0,   // h0: pop 10
      3, 1,   // h1: pop 30
      25, 25, // h2: pop 100 (too far for w0, near w1)
    ]);
    const housingPop = new Int32Array([10, 30, 100]);

    const workCoords = new Int32Array([
      1, 1,   // w0: dist to h0 = 2 (pop 10), dist to h1 = 2 (pop 30), dist to h2 = 48 (out of range) -> total 40, avg 2.0
      3, 0,   // w1: dist to h0 = 3 (pop 10), dist to h1 = 1 (pop 30) -> total 40, weighted = 30 + 30 = 60, avg 1.5
      50, 50, // w2: no housing within maxCommute 10 -> total 0, avg 0
    ]);
    const workJobs = new Int32Array([20, 15, 10]);

    const { reachableWorkers, avgCommute } = computeWorkforceCatchmentKernel({
      housingCoords,
      housingPop,
      workCoords,
      workJobs,
      maxCommute: 10,
    });

    expect(reachableWorkers instanceof Int32Array).toBe(true);
    expect(avgCommute instanceof Float32Array).toBe(true);
    expect(Array.from(reachableWorkers)).toEqual([40, 40, 0]);
    expect(avgCommute[0]).toBeCloseTo(2.0, 5);
    expect(avgCommute[1]).toBeCloseTo(1.5, 5);
    expect(avgCommute[2]).toBe(0);
  });

  test('packWorkforceCatchmentInput packs housing residents and workplace jobs into typed arrays', () => {
    const packed = packWorkforceCatchmentInput(
      [{ x: 2, y: 3, residents: 12 }, { x: 6, y: 3, pop: 24 }],
      [{ x: 4, y: 3, workers: 10 }],
    );
    expect(Array.from(packed.housingCoords)).toEqual([2, 3, 6, 3]);
    expect(Array.from(packed.housingPop)).toEqual([12, 24]);
    expect(Array.from(packed.workCoords)).toEqual([4, 3]);
    expect(Array.from(packed.workJobs)).toEqual([10]);

    const res = computeWorkforceCatchmentKernel({ ...packed, maxCommute: 5 });
    expect(Array.from(res.reachableWorkers)).toEqual([36]);
    expect(res.avgCommute[0]).toBeCloseTo(2.0, 5);
  });
});

describe('nationWorkerOffload — parallel dispatch and sync fallback', () => {
  test('generateDepositsParallel matches synchronously and with a mock multi-worker pool bit-for-bit', async () => {
    const map = makeTestMap(32, 30);
    const seed = 'frontier-seed-7';

    // 1. Synchronous fallback (pool = null)
    const syncRes = await generateDepositsParallel(map, seed, null, 4);
    expect(syncRes.width).toBe(32);
    expect(syncRes.height).toBe(30);
    expect(syncRes.workersUsed).toBe(0);
    expect(syncRes.elapsedMs).toBeGreaterThanOrEqual(0);

    // 2. Not-ready pool also falls back cleanly
    const notReadyPool = makeMockPool(false);
    const notReadyRes = await generateDepositsParallel(map, seed, notReadyPool, 4);
    expect(notReadyRes.workersUsed).toBe(0);
    expect(notReadyPool.calls.length).toBe(0);

    // 3. Mock multi-worker pool (4 parallel bands)
    const mockPool = makeMockPool(true);
    const asyncRes = await generateDepositsParallel(map, seed, mockPool, 4);
    expect(asyncRes.workersUsed).toBe(4);
    expect(mockPool.calls.length).toBe(4);
    for (const c of mockPool.calls) {
      expect(c.task).toBe('nation_deposit_band');
    }

    // Verify full band coverage [0, 30)
    const coveredRows = mockPool.calls.reduce(
      (sum, c) => sum + (c.payload.yEnd - c.payload.yStart),
      0,
    );
    expect(coveredRows).toBe(30);

    // Verify exact stitched equality across sync, not-ready fallback, and async worker pool
    expect(Array.from(asyncRes.depositTypes)).toEqual(Array.from(syncRes.depositTypes));
    expect(Array.from(asyncRes.richness)).toEqual(Array.from(syncRes.richness));
    expect(Array.from(notReadyRes.depositTypes)).toEqual(Array.from(syncRes.depositTypes));
    expect(Array.from(notReadyRes.richness)).toEqual(Array.from(syncRes.richness));
  });

  test('dispatchNationLogisticsBatch and dispatchWorkforceCatchmentBatch cache results on state', async () => {
    const state = {
      tick: 42,
      nationConstructionSites: [
        { id: 'site_1', x: 5, y: 5, required: { timber: 10 }, delivered: { timber: 2 } },
      ],
      nationBuildings: [
        { id: 'hut_1', x: 2, y: 5, residents: 12, workers: 0, completed: true },
        { id: 'camp_1', x: 6, y: 5, residents: 0, workers: 6, produces: { timber: 6 }, completed: true },
      ],
    };

    // Sync fallback
    const logSync = await dispatchNationLogisticsBatch(state, null);
    expect(logSync.usedWorker).toBe(false);
    expect(state._nationLogisticsCache).toBe(logSync);
    expect(Array.from(logSync.assignedSource)).toEqual([1]); // camp_1 at index 1
    expect(Array.from(logSync.distances)).toEqual([1]);

    const catchSync = await dispatchWorkforceCatchmentBatch(state, null);
    expect(catchSync.usedWorker).toBe(false);
    expect(state._nationCatchmentCache).toBe(catchSync);
    expect(Array.from(catchSync.reachableWorkers)).toEqual([12]);
    expect(catchSync.avgCommute[0]).toBeCloseTo(4.0, 5);

    // Mock worker pool
    const mockPool = makeMockPool(true);
    const logAsync = await dispatchNationLogisticsBatch(state, mockPool);
    expect(logAsync.usedWorker).toBe(true);
    expect(Array.from(logAsync.assignedSource)).toEqual([1]);
    expect(Array.from(logAsync.distances)).toEqual([1]);

    const catchAsync = await dispatchWorkforceCatchmentBatch(state, mockPool);
    expect(catchAsync.usedWorker).toBe(true);
    expect(Array.from(catchAsync.reachableWorkers)).toEqual([12]);
    expect(catchAsync.avgCommute[0]).toBeCloseTo(4.0, 5);

    expect(mockPool.calls.map((c) => c.task)).toEqual([
      'nation_logistics_match',
      'nation_workforce_catchment',
    ]);
  });
});

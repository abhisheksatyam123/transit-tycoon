import { describe, test, expect } from 'bun:test';
import {
  IPC_THRESHOLDS,
  shouldOffloadBatch,
  createWorkerWorldCache,
} from '../js/workers/workThreshold.js';

describe('IPC_THRESHOLDS', () => {
  test('exposes calibrated defaults for all six simulation task types', () => {
    expect(IPC_THRESHOLDS.environment_band).toEqual({
      minUnits: 4096,
      minWorkers: 2,
      maxIpcRatio: 0.45,
    });
    expect(IPC_THRESHOLDS.route_batch).toEqual({
      minUnits: 6,
      minWorkers: 2,
      maxIpcRatio: 0.50,
    });
    expect(IPC_THRESHOLDS.town_env_batch).toEqual({
      minUnits: 8,
      minWorkers: 2,
      maxIpcRatio: 0.45,
    });
    expect(IPC_THRESHOLDS.nation_deposit_band).toEqual({
      minUnits: 4096,
      minWorkers: 2,
      maxIpcRatio: 0.45,
    });
    expect(IPC_THRESHOLDS.nation_logistics_match).toEqual({
      minUnits: 256,
      minWorkers: 2,
      maxIpcRatio: 0.50,
    });
    expect(IPC_THRESHOLDS.nation_workforce_catchment).toEqual({
      minUnits: 256,
      minWorkers: 2,
      maxIpcRatio: 0.50,
    });
  });
});

describe('shouldOffloadBatch', () => {
  test('rejects small batches with below_ipc_threshold', () => {
    const routes = shouldOffloadBatch('route_batch', 2, 4);
    expect(routes.offload).toBe(false);
    expect(routes.reason).toBe('below_ipc_threshold');

    const env = shouldOffloadBatch('environment_band', 1024, 4);
    expect(env.offload).toBe(false);
    expect(env.reason).toBe('below_ipc_threshold');

    const logistics = shouldOffloadBatch('nation_logistics_match', 40, 4);
    expect(logistics.offload).toBe(false);
    expect(logistics.reason).toBe('below_ipc_threshold');
  });

  test('rejects offload when workerCount is below minWorkers', () => {
    const res = shouldOffloadBatch('environment_band', 16384, 1);
    expect(res.offload).toBe(false);
    expect(res.reason).toBe('insufficient_workers');
  });

  test('rejects unknown task types cleanly', () => {
    const res = shouldOffloadBatch('nonexistent_task', 99999, 4);
    expect(res.offload).toBe(false);
    expect(res.reason).toBe('unknown_task_type');
  });

  test('approves large batches with sensible effectiveWorkers', () => {
    const env = shouldOffloadBatch('environment_band', 16384, 4);
    expect(env.offload).toBe(true);
    expect(env.effectiveWorkers).toBe(4);

    const routes = shouldOffloadBatch('route_batch', 24, 4);
    expect(routes.offload).toBe(true);
    expect(routes.effectiveWorkers).toBe(4);
  });

  test('caps effectiveWorkers to prevent over-sharding medium batches into tiny slices', () => {
    // 4096 tiles with minUnits=4096 => floor(4096 / 2048) = 2 workers max, even if 8 exist
    const env = shouldOffloadBatch('environment_band', 4096, 8);
    expect(env.offload).toBe(true);
    expect(env.effectiveWorkers).toBe(2);

    // 9 routes with minUnits=6 => floor(9 / 3) = 3 workers max, even if 8 exist
    const routes = shouldOffloadBatch('route_batch', 9, 8);
    expect(routes.offload).toBe(true);
    expect(routes.effectiveWorkers).toBe(3);
  });

  test('triggers automatic backoff when IPC overhead exceeds compute threshold', () => {
    const envBackoff = shouldOffloadBatch('environment_band', 16384, 4, {
      avgIpcMs: 4.0,
      avgComputeMs: 1.0,
    });
    expect(envBackoff.offload).toBe(false);
    expect(envBackoff.reason).toBe('ipc_overhead_exceeds_compute');

    const routeBackoff = shouldOffloadBatch('route_batch', 24, 4, {
      avgIpcMs: 4.0,
      avgComputeMs: 1.0,
    });
    expect(routeBackoff.offload).toBe(false);
    expect(routeBackoff.reason).toBe('ipc_overhead_exceeds_compute');
  });

  test('allows offload when IPC ratio is within acceptable bounds', () => {
    const res = shouldOffloadBatch('environment_band', 16384, 4, {
      avgIpcMs: 1.0,
      avgComputeMs: 4.0,
    });
    expect(res.offload).toBe(true);
    expect(res.effectiveWorkers).toBe(4);
  });
});

describe('createWorkerWorldCache', () => {
  test('prevents redundant clones until bumpVersion is called and tracks avoidedClones', () => {
    const cache = createWorkerWorldCache();
    expect(cache.getStats()).toEqual({
      version: 0,
      syncedCount: 0,
      totalSyncs: 0,
      avoidedClones: 0,
    });

    // First sync for worker 0 and worker 1
    expect(cache.needsSync(0)).toBe(true);
    cache.markSynced(0);
    expect(cache.needsSync(1)).toBe(true);
    cache.markSynced(1);

    expect(cache.getStats()).toEqual({
      version: 0,
      syncedCount: 2,
      totalSyncs: 2,
      avoidedClones: 0,
    });

    // Repeated checks on already-synced workers avoid cloning
    expect(cache.needsSync(0)).toBe(false);
    expect(cache.needsSync(1)).toBe(false);
    expect(cache.needsSync(0)).toBe(false);

    expect(cache.getStats()).toEqual({
      version: 0,
      syncedCount: 2,
      totalSyncs: 2,
      avoidedClones: 3,
    });

    // World mutation invalidates all synced workers
    cache.bumpVersion();
    expect(cache.getStats()).toEqual({
      version: 1,
      syncedCount: 0,
      totalSyncs: 2,
      avoidedClones: 3,
    });

    expect(cache.needsSync(0)).toBe(true);
    cache.markSynced(0);
    expect(cache.needsSync(0)).toBe(false);

    expect(cache.getStats()).toEqual({
      version: 1,
      syncedCount: 1,
      totalSyncs: 3,
      avoidedClones: 4,
    });
  });

  test('duplicate markSynced calls at the same version do not double-count totalSyncs', () => {
    const cache = createWorkerWorldCache();
    cache.markSynced(2);
    cache.markSynced(2);
    expect(cache.getStats()).toEqual({
      version: 0,
      syncedCount: 1,
      totalSyncs: 1,
      avoidedClones: 0,
    });
  });
});

import { describe, expect, test } from 'bun:test';
import {
  createWorkerCache,
  resolveEconPhase,
  extractTransferables,
  bindWorkerLoop,
} from '../js/workers/workerRuntime.js';
import {
  PROTOCOL_VERSION,
  MSG_JOB,
  MSG_RESULT,
  MSG_ERROR,
  MSG_PING,
  MSG_PONG,
  MSG_CACHE_EVICT,
  ROLE_ECON,
  ROLE_SPATIAL,
  ROLE_PATH,
  createJobEnvelope,
} from '../js/workers/protocol.js';
import { handleEconMessage } from '../js/workers/econWorker.js';
import { handleSpatialMessage } from '../js/workers/spatialWorker.js';
import { handlePathMessage } from '../js/workers/pathWorker.js';
import { createWorkerOffload } from '../js/workers/workerOffload.js';

describe('workerRuntime: createWorkerCache', () => {
  test('enforces LRU eviction and supports get/set/evict/size', () => {
    const cache = createWorkerCache(2);
    expect(cache.size).toBe(0);

    cache.set('a', { v: 1 });
    cache.set('b', { v: 2 });
    expect(cache.size).toBe(2);

    // Touch 'a' so 'b' becomes least-recently-used
    expect(cache.get('a')).toEqual({ v: 1 });

    cache.set('c', { v: 3 });
    expect(cache.size).toBe(2);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toEqual({ v: 1 });
    expect(cache.get('c')).toEqual({ v: 3 });

    // Single-key evict
    cache.evict('a');
    expect(cache.size).toBe(1);
    expect(cache.get('a')).toBeUndefined();

    // Clear-all evict
    cache.evict();
    expect(cache.size).toBe(0);
  });
});

describe('workerRuntime: resolveEconPhase', () => {
  test('resolves numeric, named, and payload.phase values', () => {
    expect(resolveEconPhase('power_water')).toBe(0);
    expect(resolveEconPhase('phase_0')).toBe(0);
    expect(resolveEconPhase('0')).toBe(0);
    expect(resolveEconPhase('supply_waste')).toBe(1);
    expect(resolveEconPhase('6')).toBe(1);
    expect(resolveEconPhase('distribution_plan')).toBe(2);
    expect(resolveEconPhase('12')).toBe(2);
    expect(resolveEconPhase('workforce_population')).toBe(3);
    expect(resolveEconPhase('18')).toBe(3);
    expect(resolveEconPhase(2)).toBe(2);
    expect(resolveEconPhase('power_water', { phase: 3 })).toBe(3);
  });
});

describe('workerRuntime: extractTransferables', () => {
  test('extracts unique ArrayBuffers from nested TypedArrays and ArrayBuffers', () => {
    const buf = new ArrayBuffer(16);
    const view1 = new Float32Array(buf, 0, 2);
    const view2 = new Float32Array(buf, 8, 2);
    const arr = new Uint8Array(4);

    const { transferList, byteLength } = extractTransferables({
      nested: { view1, view2 },
      list: [arr],
    });
    expect(transferList).toHaveLength(2);
    expect(transferList).toContain(buf);
    expect(transferList).toContain(arr.buffer);
    expect(byteLength).toBe(20);
  });
});

describe('workerRuntime: bindWorkerLoop', () => {
  test('handles PING, CACHE_EVICT, job results with transferables, and error envelopes', () => {
    const cache = createWorkerCache(4);
    cache.set('k1', 42);
    cache.set('k2', 99);

    const handler = bindWorkerLoop({
      role: 'test_role',
      cache,
      autoBind: false,
      handlers: {
        compute: ({ payload }) => {
          const out = new Float32Array([payload.x * 2]);
          return { result: { out }, signature: 7, cacheHit: false };
        },
        boom: () => {
          throw new Error('simulated failure');
        },
      },
    });

    // Empty message -> error envelope
    const empty = handler(null);
    expect(empty.response.type).toBe(MSG_ERROR);
    expect(empty.response.error).toBe('Empty message');

    // PING -> PONG
    const pong = handler({ type: MSG_PING, jobId: 11 });
    expect(pong.response).toEqual({
      v: PROTOCOL_VERSION,
      type: MSG_PONG,
      role: 'test_role',
      jobId: 11,
    });

    // CACHE_EVICT single key & all
    const ev1 = handler({ type: MSG_CACHE_EVICT, cacheKey: 'k1' });
    expect(ev1.response.ok).toBe(true);
    expect(cache.size).toBe(1);
    expect(cache.get('k1')).toBeUndefined();
    handler({ type: MSG_CACHE_EVICT });
    expect(cache.size).toBe(0);

    // Unsupported message type
    const badType = handler({ type: 'unknown_msg', jobId: 3 });
    expect(badType.response.type).toBe(MSG_ERROR);
    expect(badType.response.error).toContain('Unsupported message type');

    // Valid job with transferable Float32Array
    const ok = handler(createJobEnvelope({
      jobId: 5,
      role: 'test_role',
      kind: 'compute',
      dispatchTick: 10,
      commitTick: 14,
      payload: { x: 21 },
    }));
    expect(ok.response.type).toBe(MSG_RESULT);
    expect(ok.response.ok).toBe(true);
    expect(ok.response.result.out[0]).toBe(42);
    expect(ok.transferList).toHaveLength(1);
    expect(ok.transferList[0]).toBe(ok.response.result.out.buffer);

    // Thrown error wrapped in error envelope
    const err = handler(createJobEnvelope({
      jobId: 6,
      role: 'test_role',
      kind: 'boom',
    }));
    expect(err.response.type).toBe(MSG_ERROR);
    expect(err.response.ok).toBe(false);
    expect(err.response.error).toBe('simulated failure');
    expect(err.transferList).toEqual([]);
  });

  test('refactored econ, spatial, and path workers respond to PING and CACHE_EVICT', () => {
    expect(handleEconMessage({ type: MSG_PING, jobId: 1 }).response.role).toBe(ROLE_ECON);
    expect(handleSpatialMessage({ type: MSG_PING, jobId: 2 }).response.role).toBe(ROLE_SPATIAL);
    expect(handlePathMessage({ type: MSG_PING, jobId: 3 }).response.role).toBe(ROLE_PATH);

    const m = new Map([['a', 1]]);
    expect(handleEconMessage({ type: MSG_CACHE_EVICT, cacheKey: 'a' }, m).response.ok).toBe(true);
    expect(m.size).toBe(0);
  });
});

describe('workers/workerOffload', () => {
  test('is importable from js/workers/workerOffload.js and safely no-ops without pool/state', () => {
    const offload = createWorkerOffload();
    expect(typeof offload.step).toBe('function');
    expect(() => offload.step(null, null, 0, () => true)).not.toThrow();
    expect(() => offload.step({ simPool: {}, game: { state: {} } }, null, 0, () => true)).not.toThrow();
  });
});

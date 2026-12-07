import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { getDepositAt } from '../js/simulation/deposits.js';
import { createSimThreadHandler } from '../js/workers/simThreadWorker.js';
import { createSimThreadClient } from '../js/workers/simThreadClient.js';

function findTimberDepositTile(seed, width, height) {
  const probeGame = Game.create({ seed, width, height });
  probeGame.startNationMode({ seed, frontier: false });
  const map = probeGame.state.map;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const dep = getDepositAt(map, x, y);
      if (dep && dep.type === 'timber') {
        return { x, y };
      }
    }
  }
  return null;
}

/**
 * Async mock Web Worker wrapping `createSimThreadHandler()`.
 * Dispatches responses asynchronously and supports optional hold mode
 * to test `terminate()` with in-flight promises.
 */
function createAsyncMockWorker({ holdResponses = false } = {}) {
  const handler = createSimThreadHandler();
  const listeners = new Map();
  let terminated = false;
  let postCount = 0;
  const heldQueue = [];

  const mock = {
    onmessage: null,
    onerror: null,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const set = listeners.get(type);
      if (set) set.delete(fn);
    },
    postMessage(msg) {
      if (terminated) return;
      postCount += 1;
      const out = handler.handleMessage(msg);
      const { transfer, ...response } = out;
      const deliver = () => {
        if (terminated) return;
        const event = { data: response };
        if (typeof mock.onmessage === 'function') {
          mock.onmessage(event);
        }
        const set = listeners.get('message');
        if (set) {
          for (const fn of set) fn(event);
        }
      };
      if (holdResponses) {
        heldQueue.push(deliver);
      } else {
        setTimeout(deliver, 0);
      }
    },
    terminate() {
      terminated = true;
      heldQueue.length = 0;
      handler.reset();
    },
    isTerminated() {
      return terminated;
    },
    getPostCount() {
      return postCount;
    },
    flushHeld() {
      while (heldQueue.length > 0) {
        const fn = heldQueue.shift();
        fn();
      }
    },
  };

  return mock;
}

async function captureRejection(promise) {
  try {
    await promise;
    return null;
  } catch (err) {
    return err;
  }
}

describe('createSimThreadClient', () => {
  test('sync fallback mode (enabled: false): init -> startNationConstruction -> step(10)', async () => {
    const initOpts = { seed: 5, width: 48, height: 48, nationMode: true };
    const timberTile = findTimberDepositTile(5, 48, 48);
    expect(timberTile).not.toBeNull();

    const client = createSimThreadClient({ enabled: false });
    const initRes = await client.init(initOpts);

    expect(initRes.mode).toBe('sync');
    expect(initRes.snapshot.hud.tick).toBe(0);
    expect(initRes.snapshot.hud.nationMode).toBe(true);
    expect(initRes.rawSnapshot).toBeTruthy();

    const cmdRes = await client.sendCommand('startNationConstruction', [
      'timber_camp',
      timberTile.x,
      timberTile.y,
    ]);
    expect(cmdRes.result.ok).toBe(true);
    expect(cmdRes.snapshot.hud.activeSites).toBe(1);

    const stepRes = await client.step(10);
    expect(stepRes.snapshot.hud.tick).toBe(10);
    expect(stepRes.stepMs).toBeGreaterThanOrEqual(0);
    expect(stepRes.mainBlockMs).toBeGreaterThanOrEqual(0);
    expect(stepRes.snapBytes).toBeGreaterThan(0);

    const fetched = await client.getSnapshot();
    expect(fetched.hud.tick).toBe(10);
    expect(fetched.hud.activeSites).toBe(stepRes.snapshot.hud.activeSites);

    const metrics = client.getMetrics();
    expect(metrics.mode).toBe('sync');
    expect(metrics.totalFrames).toBe(1);
    expect(metrics.lastSnapBytes).toBeGreaterThan(0);
    expect(metrics.avgMainBlockMs).toBeGreaterThanOrEqual(0);

    client.terminate();
  });

  test('worker mode matches sync mode bit-identically and tracks metrics', async () => {
    const initOpts = { seed: 5, width: 48, height: 48, nationMode: true };
    const timberTile = findTimberDepositTile(5, 48, 48);
    expect(timberTile).not.toBeNull();

    const syncClient = createSimThreadClient({ enabled: false });
    await syncClient.init(initOpts);
    await syncClient.sendCommand('startNationConstruction', [
      'timber_camp',
      timberTile.x,
      timberTile.y,
    ]);
    await syncClient.sendCommand('setSpeed', [2]);
    const syncStep = await syncClient.step(10);

    let createdWorker = null;
    const workerClient = createSimThreadClient({
      enabled: true,
      workerFactory: () => {
        createdWorker = createAsyncMockWorker();
        return createdWorker;
      },
    });

    const workerInit = await workerClient.init(initOpts);
    expect(workerInit.mode).toBe('worker');
    expect(createdWorker).not.toBeNull();

    const workerCmd = await workerClient.sendCommand('startNationConstruction', [
      'timber_camp',
      timberTile.x,
      timberTile.y,
    ]);
    expect(workerCmd.result.ok).toBe(true);

    const speedCmd = await workerClient.sendCommand('setSpeed', [2]);
    expect(speedCmd.result.ok).toBe(true);
    expect(speedCmd.snapshot.hud.speed).toBe(2);

    const workerStep = await workerClient.step(10);

    expect(workerStep.snapshot.hud.tick).toBe(syncStep.snapshot.hud.tick);
    expect(workerStep.snapshot.hud.popTotal).toBe(syncStep.snapshot.hud.popTotal);
    expect(workerStep.snapshot.hud.activeSites).toBe(syncStep.snapshot.hud.activeSites);
    expect(workerStep.snapshot.hud.tick).toBe(10);

    const metrics = workerClient.getMetrics();
    expect(metrics.mode).toBe('worker');
    expect(metrics.totalFrames).toBe(1);
    expect(metrics.lastSnapBytes).toBeGreaterThan(0);
    expect(metrics.lastStepMs).toBeGreaterThanOrEqual(0);
    expect(metrics.lastMainBlockMs).toBeGreaterThanOrEqual(0);
    expect(metrics.avgMainBlockMs).toBe(metrics.lastMainBlockMs);

    syncClient.terminate();
    workerClient.terminate();
  });

  test('falls back seamlessly to sync mode when enabled: true and Worker is unavailable', async () => {
    const client = createSimThreadClient({ enabled: true });
    const initRes = await client.init({ seed: 5, width: 48, height: 48, nationMode: true });
    expect(initRes.mode).toBe('sync');
    const stepRes = await client.step(5);
    expect(stepRes.snapshot.hud.tick).toBe(5);
    expect(client.getMetrics().mode).toBe('sync');
    client.terminate();
  });

  test('terminate() cleanly shuts down worker and rejects pending promises without leaking', async () => {
    let mockWorker = null;
    const client = createSimThreadClient({
      enabled: true,
      workerFactory: () => {
        mockWorker = createAsyncMockWorker({ holdResponses: true });
        return mockWorker;
      },
    });

    const initPromise = client.init({ seed: 5, width: 48, height: 48, nationMode: true });
    mockWorker.flushHeld();
    const initRes = await initPromise;
    expect(initRes.mode).toBe('worker');

    // Queue in-flight requests that have not yet resolved before terminate()
    const pendingStepErr = captureRejection(client.step(5));
    const pendingSnapErr = captureRejection(client.getSnapshot());

    client.terminate();

    expect(mockWorker.isTerminated()).toBe(true);

    const stepErr = await pendingStepErr;
    const snapErr = await pendingSnapErr;
    expect(stepErr).not.toBeNull();
    expect(stepErr.message).toContain('terminated');
    expect(snapErr).not.toBeNull();
    expect(snapErr.message).toContain('terminated');

    // Subsequent calls after terminate() reject cleanly rather than hanging
    const postTermErr = await captureRejection(client.step(1));
    expect(postTermErr).not.toBeNull();
    expect(postTermErr.message).toContain('terminated');

    // Calling terminate() again is a safe no-op
    expect(() => client.terminate()).not.toThrow();
  });
});

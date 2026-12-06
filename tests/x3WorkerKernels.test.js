import { describe, test, expect } from 'bun:test';
import { Worker as NodeWorker } from 'node:worker_threads';
import { Game } from '../js/simulation/game.js';
import { computeEnvironmentMap } from '../js/simulation/environment.js';
import { packEnvInput } from '../js/workers/simKernels.js';
import { createSimWorkerPool } from '../js/workers/simPool.js';
import { createWorkerOffload } from '../js/simulation/workerOffload.js';

function nodeFactory() {
  return (workerUrl) => {
    const nw = new NodeWorker(workerUrl, { execArgv: [] });
    const a = { onmessage: null, onerror: null,
      postMessage(m, t) { if (Array.isArray(t) && t.length) nw.postMessage(m, t); else nw.postMessage(m); },
      terminate() { return nw.terminate(); } };
    nw.on('message', (data) => a.onmessage && a.onmessage({ data }));
    nw.on('error', (e) => a.onerror && a.onerror(e));
    return a;
  };
}

describe('x3 worker pool does only real work (environment map)', () => {
  test('pool environment map equals the main-thread computeEnvironmentMap', async () => {
    const game = Game.create({ seed: 3 });
    for (let i = 0; i < 5; i++) game.step();
    const pool = createSimWorkerPool({ workerCount: 3, workerFactory: nodeFactory() });
    try {
      const par = await pool.computeEnvironmentParallel(game.state);
      const ref = computeEnvironmentMap(game.state);
      expect(Array.from(par.noise)).toEqual(Array.from(ref.noise));
      expect(Array.from(par.pollution)).toEqual(Array.from(ref.pollution));
      expect(pool.getStats().batchesByKind).toEqual({ env: 1, townEnv: 0 });
    } finally { pool.terminate(); }
  });

  test('removed busywork tasks are rejected by the pool', async () => {
    const pool = createSimWorkerPool({ workerCount: 1, workerFactory: nodeFactory() });
    try {
      await expect(pool.dispatch('vehicle_analytics_batch', {})).rejects.toBeDefined();
      await expect(pool.dispatch('pathfind_batch', {})).rejects.toBeDefined();
    } finally { pool.terminate(); }
  });

  test('offload does nothing without a consumer (no city buildings, overlay off)', () => {
    const game = Game.create({ seed: 3 });
    let dispatched = 0;
    const app = { game, simCache: {}, simPool: { computeEnvironmentPacked() { dispatched++; return Promise.resolve(null); }, noteSkippedBatch() {} } };
    game.state.cityBuildings = [];
    createWorkerOffload().step(app, { overlay: {} }, 1000, () => true);
    expect(dispatched).toBe(0);
    expect(typeof packEnvInput).toBe('function');
  });
});

/**
 * Multi-worker parallel simulation pool with least-busy scheduling and
 * seamless headless/Node fallback.
 */
import {
  extractCompactMap,
  computeEnvironmentBand,
  mergeEnvironmentBands,
  solveRouteBatch,
  evaluateTownEnvBatch,
} from './simKernels.js';

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

const rawConcurrency =
  typeof globalThis !== 'undefined' &&
  globalThis.navigator &&
  typeof globalThis.navigator.hardwareConcurrency === 'number' &&
  Number.isFinite(globalThis.navigator.hardwareConcurrency)
    ? Math.floor(globalThis.navigator.hardwareConcurrency)
    : 4;

/** Default worker count derived safely from hardwareConcurrency, clamped to 2..4 (default 4). */
export const DEFAULT_WORKER_COUNT = clamp(rawConcurrency || 4, 2, 4);

function runKernelLocally(task, payload) {
  switch (task) {
    case 'ping':
      return { pong: true, ts: Date.now() };
    case 'environment_band':
      return computeEnvironmentBand(payload);
    case 'route_batch':
      return solveRouteBatch(payload);
    case 'town_env_batch':
      return evaluateTownEnvBatch(payload);
    default:
      throw new Error(`Unknown simulation task: ${String(task)}`);
  }
}

/**
 * Multi-worker simulation pool for parallel environment field computation,
 * congestion-aware route batching, and town environment evaluation.
 */
export class SimWorkerPool {
  /**
   * @param {{workerCount?:number,workerFactory?:Function|null,workerUrl?:string|URL|null}} [opts]
   */
  constructor(opts = {}) {
    const requested = typeof opts.workerCount === 'number' && Number.isFinite(opts.workerCount)
      ? Math.floor(opts.workerCount)
      : DEFAULT_WORKER_COUNT;

    this.workerCount = clamp(requested, 1, 8);
    this._workerFactory = typeof opts.workerFactory === 'function' ? opts.workerFactory : null;
    this._workerUrl = opts.workerUrl || new URL('./simWorker.js', import.meta.url);
    this._nextTaskId = 1;
    this._totalTasks = 0;
    this._batchCount = 0;
    this._totalBatchMs = 0;
    this._terminated = false;
    this._slots = [];

    this._initSlots(this.workerCount);
  }

  _initSlots(count) {
    const canSpawnWorkers =
      this._workerFactory !== null || typeof globalThis.Worker === 'function';

    this.mode = canSpawnWorkers ? 'workers' : 'fallback';
    this._slots = [];

    for (let i = 0; i < count; i++) {
      const slot = {
        id: i,
        worker: null,
        inFlight: 0,
        completed: 0,
        totalMs: 0,
        lastError: null,
        pending: new Map(),
      };

      if (this.mode === 'workers') {
        try {
          const worker = this._workerFactory
            ? this._workerFactory(this._workerUrl, i)
            : new globalThis.Worker(this._workerUrl, { type: 'module' });
          this._bindWorker(slot, worker);
          slot.worker = worker;
        } catch (err) {
          // If default browser Worker construction fails, gracefully drop to fallback mode
          if (!this._workerFactory) {
            this._teardownSlots(new Error('Falling back from Worker mode'));
            this.mode = 'fallback';
            this._slots = [];
            for (let j = 0; j < count; j++) {
              this._slots.push({
                id: j,
                worker: null,
                inFlight: 0,
                completed: 0,
                totalMs: 0,
                lastError: null,
                pending: new Map(),
              });
            }
            return;
          }
          throw err;
        }
      }

      this._slots.push(slot);
    }
  }

  _bindWorker(slot, worker) {
    worker.onmessage = (event) => {
      const data = event && event.data !== undefined ? event.data : event;
      if (!data || data.id == null) return;
      const entry = slot.pending.get(data.id);
      if (!entry) return;
      slot.pending.delete(data.id);
      slot.inFlight = Math.max(0, slot.inFlight - 1);
      const elapsed = typeof data.durationMs === 'number' ? data.durationMs : (nowMs() - entry.startMs);
      slot.completed += 1;
      slot.totalMs += elapsed;
      this._totalTasks += 1;

      if (data.ok) {
        entry.resolve(data.result);
      } else {
        slot.lastError = data.error || 'Worker task failed';
        entry.reject(new Error(slot.lastError));
      }
    };

    worker.onerror = (err) => {
      const message = (err && err.message) ? err.message : String(err || 'Worker error');
      slot.lastError = message;
      for (const [, entry] of slot.pending) {
        entry.reject(new Error(message));
      }
      slot.pending.clear();
      slot.inFlight = 0;
    };
  }

  _teardownSlots(rejectError) {
    for (const slot of this._slots) {
      if (slot.pending.size > 0) {
        for (const [, entry] of slot.pending) {
          entry.reject(rejectError);
        }
        slot.pending.clear();
      }
      slot.inFlight = 0;
      if (slot.worker && typeof slot.worker.terminate === 'function') {
        try {
          slot.worker.terminate();
        } catch {
          // Ignore terminate errors on already-closed workers
        }
      }
      slot.worker = null;
    }
  }

  _pickLeastBusySlot() {
    let best = this._slots[0];
    for (let i = 1; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (
        s.inFlight < best.inFlight ||
        (s.inFlight === best.inFlight && s.completed < best.completed)
      ) {
        best = s;
      }
    }
    return best;
  }

  /**
   * Dispatch a task to the least-busy worker (or local fallback).
   * @param {string} task
   * @param {any} payload
   * @param {ArrayBuffer[]} [transfer]
   * @returns {Promise<any>}
   */
  dispatch(task, payload, transfer = []) {
    if (this._terminated || this._slots.length === 0) {
      return Promise.reject(new Error('SimWorkerPool is terminated'));
    }

    const slot = this._pickLeastBusySlot();
    const id = this._nextTaskId++;
    const startMs = nowMs();

    if (this.mode === 'workers' && slot.worker) {
      slot.inFlight += 1;
      return new Promise((resolve, reject) => {
        slot.pending.set(id, { resolve, reject, startMs });
        try {
          if (Array.isArray(transfer) && transfer.length > 0) {
            slot.worker.postMessage({ id, task, payload }, transfer);
          } else {
            slot.worker.postMessage({ id, task, payload });
          }
        } catch (err) {
          slot.pending.delete(id);
          slot.inFlight = Math.max(0, slot.inFlight - 1);
          slot.lastError = err && err.message ? err.message : String(err);
          reject(err);
        }
      });
    }

    // Headless/Node fallback mode
    slot.inFlight += 1;
    return Promise.resolve().then(() => {
      try {
        const result = runKernelLocally(task, payload);
        const elapsed = nowMs() - startMs;
        slot.inFlight = Math.max(0, slot.inFlight - 1);
        slot.completed += 1;
        slot.totalMs += elapsed;
        this._totalTasks += 1;
        return result;
      } catch (err) {
        const elapsed = nowMs() - startMs;
        slot.inFlight = Math.max(0, slot.inFlight - 1);
        slot.completed += 1;
        slot.totalMs += elapsed;
        slot.lastError = err && err.message ? err.message : String(err);
        this._totalTasks += 1;
        throw err;
      }
    });
  }

  /**
   * Partition map rows `[0..H-1]` into horizontal bands, compute all bands concurrently,
   * and stitch them into a complete environment map matching `computeEnvironmentMap()` byte-for-byte.
   * @param {object} state
   * @param {ArrayLike<number>|Map<number,number>|null} [carCounts=null]
   * @returns {Promise<{width:number,height:number,noise:Float32Array,pollution:Float32Array,maxNoise:number,maxPollution:number}>}
   */
  async computeEnvironmentParallel(state, carCounts = null) {
    const map = state && state.map;
    if (!map || !map.width || !map.height) {
      return {
        width: 0,
        height: 0,
        noise: new Float32Array(0),
        pollution: new Float32Array(0),
        maxNoise: 0,
        maxPollution: 0,
      };
    }

    const t0 = nowMs();
    const W = map.width;
    const H = map.height;
    const stateSnapshot = extractCompactMap(state);
    const bandCount = Math.min(this.workerCount, H);
    const baseRows = Math.floor(H / bandCount);
    const remainder = H % bandCount;

    const tasks = [];
    let y = 0;
    for (let i = 0; i < bandCount; i++) {
      const rows = baseRows + (i < remainder ? 1 : 0);
      const y0 = y;
      const y1 = y + rows - 1;
      y += rows;
      tasks.push(this.dispatch('environment_band', { stateSnapshot, carCounts, y0, y1 }));
    }

    const bands = await Promise.all(tasks);
    const merged = mergeEnvironmentBands(W, H, bands);

    this._batchCount += 1;
    this._totalBatchMs += nowMs() - t0;
    return merged;
  }

  /**
   * Chunk route requests across workers concurrently and reassemble results
   * in exact original request order.
   * @param {object} state
   * @param {Array<{id:any,sx:number,sy:number,gx:number,gy:number}>} requests
   * @param {ArrayLike<number>|Map<number,number>|Object|null} [carCounts=null]
   * @param {object} [opts={}]
   * @returns {Promise<Array<{id:any,path:Array<{x:number,y:number}>|null}>>}
   */
  async routeBatchParallel(state, requests, carCounts = null, opts = {}) {
    if (!Array.isArray(requests) || requests.length === 0) return [];

    const t0 = nowMs();
    const stateSnapshot = extractCompactMap(state);
    const hasNonCloneableOpts = opts && typeof opts.isTurnAllowed === 'function';

    if (hasNonCloneableOpts && this.mode === 'workers') {
      // Functions cannot cross structured clone boundaries; run locally preserving semantics
      const { results } = solveRouteBatch({ stateSnapshot, requests, carCounts, opts });
      this._batchCount += 1;
      this._totalBatchMs += nowMs() - t0;
      return results;
    }

    const chunkCount = Math.min(this.workerCount, requests.length);
    const baseSize = Math.floor(requests.length / chunkCount);
    const remainder = requests.length % chunkCount;

    const tasks = [];
    let offset = 0;
    for (let i = 0; i < chunkCount; i++) {
      const size = baseSize + (i < remainder ? 1 : 0);
      const chunk = requests.slice(offset, offset + size);
      offset += size;
      tasks.push(this.dispatch('route_batch', { stateSnapshot, requests: chunk, carCounts, opts }));
    }

    const chunkResults = await Promise.all(tasks);
    const merged = [];
    for (const res of chunkResults) {
      if (res && Array.isArray(res.results)) {
        for (const item of res.results) merged.push(item);
      }
    }

    this._batchCount += 1;
    this._totalBatchMs += nowMs() - t0;
    return merged;
  }

  /**
   * Chunk `state.towns` across workers concurrently to evaluate town environment reports.
   * @param {object} state
   * @param {{width:number,height:number,noise:Float32Array,pollution:Float32Array}|null} [envMap=null]
   * @returns {Promise<Array<{townId:any,report:{avgNoise:number,avgPollution:number,growthMultiplier:number}}>>}
   */
  async evaluateTownsParallel(state, envMap = null) {
    if (!state || !Array.isArray(state.towns) || state.towns.length === 0) return [];

    const resolvedEnv = envMap || (await this.computeEnvironmentParallel(state));
    const t0 = nowMs();
    const stateSnapshot = extractCompactMap(state);
    const towns = stateSnapshot.towns;
    const chunkCount = Math.min(this.workerCount, towns.length);
    const baseSize = Math.floor(towns.length / chunkCount);
    const remainder = towns.length % chunkCount;

    const tasks = [];
    let offset = 0;
    for (let i = 0; i < chunkCount; i++) {
      const size = baseSize + (i < remainder ? 1 : 0);
      const chunk = towns.slice(offset, offset + size);
      offset += size;
      tasks.push(this.dispatch('town_env_batch', { stateSnapshot, towns: chunk, envMap: resolvedEnv }));
    }

    const chunkResults = await Promise.all(tasks);
    const merged = [];
    for (const res of chunkResults) {
      if (res && Array.isArray(res.reports)) {
        for (const item of res.reports) merged.push(item);
      }
    }

    this._batchCount += 1;
    this._totalBatchMs += nowMs() - t0;
    return merged;
  }

  /**
   * Run a deterministic parallel environment + routing benchmark on `state`.
   * @param {object} state
   * @returns {Promise<{mode:string,workerCount:number,envMs:number,routeMs:number,totalMs:number,tilesProcessed:number,routesSolved:number}>}
   */
  async runBenchmark(state) {
    const map = state && state.map;
    const W = map && map.width ? map.width : 0;
    const H = map && map.height ? map.height : 0;

    const tEnv0 = nowMs();
    await this.computeEnvironmentParallel(state);
    const envMs = nowMs() - tEnv0;

    // Collect deterministic sample road coordinates for route batch benchmark
    const roadCoords = [];
    if (map && Array.isArray(map.tiles)) {
      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          const t = map.tiles[row + x];
          if (t && t.road) roadCoords.push({ x, y });
        }
      }
    }

    const requests = [];
    if (roadCoords.length >= 2) {
      const sampleCount = Math.min(24, Math.floor(roadCoords.length / 2));
      const step = Math.max(1, Math.floor(roadCoords.length / (sampleCount * 2)));
      for (let i = 0; i < sampleCount; i++) {
        const a = roadCoords[(i * step) % roadCoords.length];
        const b = roadCoords[(roadCoords.length - 1 - ((i * step) % roadCoords.length))];
        requests.push({ id: i, sx: a.x, sy: a.y, gx: b.x, gy: b.y });
      }
    }

    const tRoute0 = nowMs();
    const routeResults = await this.routeBatchParallel(state, requests);
    const routeMs = nowMs() - tRoute0;

    let routesSolved = 0;
    for (const r of routeResults) {
      if (r && Array.isArray(r.path) && r.path.length > 0) routesSolved += 1;
    }

    return {
      mode: this.mode,
      workerCount: this.workerCount,
      envMs,
      routeMs,
      totalMs: envMs + routeMs,
      tilesProcessed: W * H,
      routesSolved,
    };
  }

  /**
   * Cleanly terminate existing workers and respawn `clamp(newCount, 1, 8)` workers.
   * @param {number} newCount
   * @returns {number}
   */
  resize(newCount) {
    const clamped = clamp(Math.floor(Number(newCount) || 1), 1, 8);
    this._teardownSlots(new Error('SimWorkerPool resized'));
    this._terminated = false;
    this.workerCount = clamped;
    this._initSlots(clamped);
    return this.workerCount;
  }

  /**
   * Return pool-wide and per-worker execution statistics.
   * @returns {{mode:string,workerCount:number,totalTasks:number,avgBatchMs:number,workers:Array<{id:number,busy:boolean,completed:number,totalMs:number,avgMs:number,lastError:string|null}>}}
   */
  getStats() {
    return {
      mode: this.mode,
      workerCount: this.workerCount,
      totalTasks: this._totalTasks,
      avgBatchMs: this._batchCount > 0 ? this._totalBatchMs / this._batchCount : 0,
      workers: this._slots.map((s) => ({
        id: s.id,
        busy: s.inFlight > 0,
        completed: s.completed,
        totalMs: s.totalMs,
        avgMs: s.completed > 0 ? s.totalMs / s.completed : 0,
        lastError: s.lastError,
      })),
    };
  }

  /**
   * Terminate all active workers and cleanly reject any pending tasks.
   */
  terminate() {
    this._terminated = true;
    this._teardownSlots(new Error('SimWorkerPool terminated'));
    this._slots = [];
  }
}

/**
 * Convenience factory for creating a `SimWorkerPool`.
 * @param {{workerCount?:number,workerFactory?:Function|null,workerUrl?:string|URL|null}} [opts]
 * @returns {SimWorkerPool}
 */
export function createSimWorkerPool(opts = {}) {
  return new SimWorkerPool(opts);
}

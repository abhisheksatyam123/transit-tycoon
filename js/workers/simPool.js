/**
 * Multi-worker parallel simulation pool with least-busy scheduling and
 * seamless headless/Node fallback.
 */
import {
  packEnvInput,
  extractCompactMap,
  computeEnvironmentBand,
  mergeEnvironmentBands,
  evaluateTownEnvBatch,
  packNavGraph,
  solveRouteBatch,
} from './simKernels.js';
import {
  computeDepositBandKernel,
  computeLogisticsMatchKernel,
  computeWorkforceCatchmentKernel,
} from './nationKernels.js';
import { shouldOffloadBatch } from './workThreshold.js';

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/** Epoch ms: comparable with the worker's timestamps (see simWorker.js epochMs). */
function epochMs() {
  return typeof performance !== 'undefined' && performance.timeOrigin ? performance.timeOrigin + performance.now() : Date.now();
}

/** Batches kept for the rolling statistics (panel + telemetry). */
const RECENT_BATCHES = 20;
const UTIL_WINDOW_MS = 5000;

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

function runKernelLocally(task, payload, pool) {
  switch (task) {
    case 'ping':
      return { pong: true, ts: Date.now() };
    case 'environment_band':
      return computeEnvironmentBand(payload);
    case 'town_env_batch':
      return evaluateTownEnvBatch(payload);
    case 'route_batch': {
      if (payload && payload.graph && pool) pool._localNavGraph = payload.graph;
      const graph = (payload && payload.graph) || (pool ? pool._localNavGraph : null);
      return solveRouteBatch({ graph, requests: (payload && payload.requests) || [] });
    }
    case 'nation_deposit_band':
      return computeDepositBandKernel(payload);
    case 'nation_logistics_match':
      return computeLogisticsMatchKernel(payload);
    case 'nation_workforce_catchment':
      return computeWorkforceCatchmentKernel(payload);
    default:
      throw new Error(`Unknown simulation task: ${String(task)}`);
  }
}

/**
 * Multi-worker simulation pool for parallel environment field computation,
 * and town environment evaluation.
 */
export class SimWorkerPool {
  /**
   * @param {{workerCount?:number,workerFactory?:Function|null,workerUrl?:string|URL|null,adaptiveThreshold?:boolean,lazy?:boolean}} [opts]
   */
  constructor(opts = {}) {
    const requested = typeof opts.workerCount === 'number' && Number.isFinite(opts.workerCount)
      ? Math.floor(opts.workerCount)
      : DEFAULT_WORKER_COUNT;

    this.workerCount = clamp(requested, 1, 8);
    this._workerFactory = typeof opts.workerFactory === 'function' ? opts.workerFactory : null;
    this._adaptiveThreshold = opts.adaptiveThreshold !== undefined ? !!opts.adaptiveThreshold : this._workerFactory === null;
    this._lazy = Boolean(opts.lazy);
    this._workersSpawned = false;
    this._spawnFailed = false;
    this._workerUrl = opts.workerUrl || new URL('./simWorker.js', import.meta.url);
    this._nextTaskId = 1;
    this._totalTasks = 0;
    this._batchCount = 0;
    this._totalBatchMs = 0;
    this._terminated = false;
    this._localNavGraph = null;
    this._slots = [];
    this._coldStart = null;
    this._recent = []; // last RECENT_BATCHES batch timing records
    this._skipped = 0; // environment batches skipped because the map had not changed
    this._createdAt = nowMs();
    this._taskDoneAt = [];
    this._batchesByKind = { env: 0, townEnv: 0, routes: 0 };

    this._initSlots(this.workerCount);
  }

  /**
   * Number of currently spawned live Web Workers.
   * @returns {number}
   */
  get workersActive() {
    let count = 0;
    for (let i = 0; i < this._slots.length; i++) {
      if (this._slots[i].worker) count += 1;
    }
    return count;
  }

  _canSpawnWorkers() {
    return this._workerFactory !== null || typeof globalThis.Worker === 'function';
  }

  /**
   * Return true when the pool is not terminated and can offload work to Web Workers
   * (either workers are already spawned, or lazy spawning is enabled and available).
   * @returns {boolean}
   */
  isReady() {
    if (this._terminated) return false;
    if (this.mode === 'workers') return true;
    return this._lazy && this.mode === 'idle' && !this._spawnFailed && this._canSpawnWorkers();
  }

  _initSlots(count) {
    this._coldPending = true; // first batch after (re)spawn includes loading the worker scripts
    this._workersSpawned = false;
    this._spawnFailed = false;
    this._slots = [];

    for (let i = 0; i < count; i++) {
      this._slots.push({
        id: i,
        worker: null,
        inFlight: 0,
        completed: 0,
        totalMs: 0,
        lastError: null,
        cachedGraphSig: null,
        recentSamples: [],
        pending: new Map(),
      });
    }

    if (!this._canSpawnWorkers()) {
      this.mode = 'fallback';
      return;
    }

    if (this._lazy) {
      this.mode = 'idle';
      return;
    }

    this._spawnSlotWorkers();
  }

  _spawnSlotWorkers() {
    if (this._terminated || this._slots.length === 0) return false;
    if (this._workersSpawned && this.mode === 'workers') return true;
    if (this._spawnFailed || !this._canSpawnWorkers()) {
      this.mode = 'fallback';
      return false;
    }

    this.mode = 'workers';
    for (let i = 0; i < this._slots.length; i++) {
      const slot = this._slots[i];
      if (slot.worker) continue;
      try {
        const worker = this._workerFactory
          ? this._workerFactory(this._workerUrl, slot.id)
          : new globalThis.Worker(this._workerUrl, { type: 'module' });
        this._bindWorker(slot, worker);
        slot.worker = worker;
      } catch (err) {
        // If default browser Worker construction fails, gracefully drop to fallback mode
        if (!this._workerFactory) {
          this._teardownSlots(new Error('Falling back from Worker mode'));
          this.mode = 'fallback';
          this._workersSpawned = false;
          this._spawnFailed = true;
          return false;
        }
        this._teardownSlots(new Error('Worker factory failed'));
        this._workersSpawned = false;
        throw err;
      }
    }

    this._workersSpawned = true;
    return true;
  }

  _ensureWorkersSpawned() {
    if (this._workersSpawned && this.mode === 'workers') return true;
    return this._spawnSlotWorkers();
  }

  _recordSlotCompletion(slot, elapsedMs) {
    const t = nowMs();
    slot.completed += 1;
    slot.totalMs += elapsedMs;
    slot.recentSamples.push({ at: t, ms: elapsedMs });
    this._pruneSamples(slot.recentSamples, t);
    this._totalTasks += 1;
    this._taskDoneAt.push(t);
    const cutoff = t - UTIL_WINDOW_MS;
    while (this._taskDoneAt.length && this._taskDoneAt[0] < cutoff) this._taskDoneAt.shift();
  }

  _pruneSamples(samples, now) {
    const cutoff = now - UTIL_WINDOW_MS;
    while (samples.length && samples[0].at < cutoff) samples.shift();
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
      this._recordSlotCompletion(slot, elapsed);
      // timing split: queue+transfer in (sent -> worker starts), compute, reply wait (worker done -> handled here)
      const handledAt = epochMs();
      const timing = {
        inMs: typeof data.recvAt === 'number' ? Math.max(0, data.recvAt - entry.sentAt) : null,
        computeMs: elapsed,
        replyWaitMs: typeof data.doneAt === 'number' ? Math.max(0, handledAt - data.doneAt) : null,
      };
      slot.lastTiming = timing;

      if (data.ok) {
        if (entry.onSuccess) entry.onSuccess(data.result);
        entry.resolve(entry.withTiming ? { result: data.result, timing } : data.result);
      } else {
        slot.lastError = data.error || 'Worker task failed';
        entry.reject(new Error(slot.lastError));
      }
    };

    worker.onerror = (err) => {
      const message = (err && err.message) ? err.message : String(err || 'Worker error');
      slot.lastError = message;
      // Startup failure in browser (async 404 / CSP / module load error): auto-fallback and replay pending tasks locally
      if (!this._workerFactory && slot.completed === 0 && this.mode === 'workers') {
        const replay = [];
        for (const s of this._slots) {
          for (const [, entry] of s.pending) replay.push(entry);
          s.pending.clear();
          s.inFlight = 0;
          if (s.worker && typeof s.worker.terminate === 'function') {
            try { s.worker.terminate(); } catch { /* ignore */ }
          }
          s.worker = null;
          s.cachedGraphSig = null;
        }
        this.mode = 'fallback';
        this._workersSpawned = false;
        this._spawnFailed = true;
        for (const entry of replay) {
          Promise.resolve().then(() => {
            const t0 = nowMs();
            const result = runKernelLocally(entry.task, entry.payload, this);
            const elapsed = nowMs() - t0;
            this._recordSlotCompletion(slot, elapsed);
            const timing = { inMs: 0, computeMs: elapsed, replyWaitMs: 0 };
            slot.lastTiming = timing;
            if (entry.onSuccess) entry.onSuccess(result);
            entry.resolve(entry.withTiming ? { result, timing } : result);
          }).catch((e) => entry.reject(e));
        }
        return;
      }
      for (const [, entry] of slot.pending) {
        entry.reject(new Error(message));
      }
      slot.pending.clear();
      slot.inFlight = 0;
      slot.cachedGraphSig = null;
      // Mid-session crash: respawn the worker slot cleanly (up to 2 times)
      slot.respawns = (slot.respawns || 0) + 1;
      if (!this._terminated && this.mode === 'workers' && slot.respawns <= 2) {
        if (slot.worker && typeof slot.worker.terminate === 'function') {
          try { slot.worker.terminate(); } catch { /* ignore */ }
        }
        try {
          const fresh = this._workerFactory
            ? this._workerFactory(this._workerUrl, slot.id)
            : new globalThis.Worker(this._workerUrl, { type: 'module' });
          this._bindWorker(slot, fresh);
          slot.worker = fresh;
        } catch {
          slot.worker = null;
        }
      }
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
  dispatch(task, payload, transfer = [], opts = {}) {
    if (this._terminated || this._slots.length === 0) {
      return Promise.reject(new Error('SimWorkerPool is terminated'));
    }

    if (this._lazy && !this._workersSpawned && this.mode === 'idle') {
      this._ensureWorkersSpawned();
    }

    const slot = opts.slot || this._pickLeastBusySlot();
    const id = this._nextTaskId++;
    const startMs = nowMs();

    if (this.mode === 'workers' && slot.worker) {
      slot.inFlight += 1;
      return new Promise((resolve, reject) => {
        slot.pending.set(id, {
          resolve,
          reject,
          task,
          payload,
          startMs,
          sentAt: epochMs(),
          withTiming: !!opts.withTiming,
          onSuccess: opts.onSuccess || null,
        });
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
        const result = runKernelLocally(task, payload, this);
        const elapsed = nowMs() - startMs;
        slot.inFlight = Math.max(0, slot.inFlight - 1);
        this._recordSlotCompletion(slot, elapsed);
        const timing = { inMs: 0, computeMs: elapsed, replyWaitMs: 0 };
        slot.lastTiming = timing;
        if (opts.onSuccess) opts.onSuccess(result);
        return opts.withTiming ? { result, timing } : result;
      } catch (err) {
        const elapsed = nowMs() - startMs;
        slot.inFlight = Math.max(0, slot.inFlight - 1);
        this._recordSlotCompletion(slot, elapsed);
        slot.lastError = err && err.message ? err.message : String(err);
        throw err;
      }
    });
  }

  /**
   * Partition map rows `[0..H-1]` into horizontal bands, compute all bands concurrently,
   * and stitch them into a complete environment map matching `computeEnvironmentMap()` byte-for-byte.
   * @param {object} state
   * @returns {Promise<{width:number,height:number,noise:Float32Array,pollution:Float32Array,maxNoise:number,maxPollution:number}>}
   */
  async computeEnvironmentParallel(state) {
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
    const packed = packEnvInput(state);
    return this.computeEnvironmentPacked(packed, nowMs() - t0);
  }

  /**
   * Environment map from a packed input (simKernels.packEnvInput). The packed typed arrays are small
   * (~7 bytes per tile) and are copied to each worker; each worker unpacks once and computes its band.
   * Records a timing breakdown per batch (see getStats().recent).
   * @param {ReturnType<typeof packEnvInput>} packed
   * @param {number} [prepMs] main-thread time spent packing (for the statistics)
   */
  async computeEnvironmentPacked(packed, prepMs = 0) {
    if (this._terminated || this._slots.length === 0) {
      return Promise.reject(new Error('SimWorkerPool is terminated'));
    }
    const W = packed.width, H = packed.height;
    const tiles = W * H;
    const t0 = nowMs();
    const decision = this.isReady()
      ? (this._adaptiveThreshold
        ? shouldOffloadBatch('environment_band', tiles, this.workerCount)
        : { offload: true, effectiveWorkers: this.workerCount, reason: 'explicit_factory' })
      : { offload: false, effectiveWorkers: 0, reason: 'fallback_mode' };

    if (!decision.offload || (this._lazy && !this._workersSpawned && !this._ensureWorkersSpawned())) {
      const result = computeEnvironmentBand({ packed, y0: 0, y1: H - 1 });
      const merged = mergeEnvironmentBands(W, H, [result]);
      const computeMs = nowMs() - t0;
      const wallMs = computeMs + prepMs;
      this._batchesByKind.env += 1;
      this._recordBatch({ wallMs, prepMs, sendMs: 0, inMs: 0, computeMs, replyWaitMs: 0, mergeMs: 0, tiles });
      return merged;
    }

    const bandCount = Math.max(1, Math.min(decision.effectiveWorkers || this.workerCount, H));
    const baseRows = Math.floor(H / bandCount);
    const remainder = H % bandCount;
    const tasks = [];
    let y = 0;
    for (let i = 0; i < bandCount; i++) {
      const rows = baseRows + (i < remainder ? 1 : 0);
      tasks.push(this.dispatch('environment_band', { packed, y0: y, y1: y + rows - 1 }, [], { withTiming: true }));
      y += rows;
    }
    const sendMs = nowMs() - t0; // main thread: structured clone of the packed input, once per worker
    const replies = await Promise.all(tasks);
    const tMerge = nowMs();
    const merged = mergeEnvironmentBands(W, H, replies.map((r) => r.result));
    const mergeMs = nowMs() - tMerge;
    const wallMs = nowMs() - t0 + prepMs;
    const max = (k) => replies.reduce((m, r) => Math.max(m, r.timing[k] || 0), 0);
    this._batchesByKind.env += 1;
    this._recordBatch({ wallMs, prepMs, sendMs, inMs: max('inMs'), computeMs: max('computeMs'), replyWaitMs: max('replyWaitMs'), mergeMs, tiles });
    return merged;
  }

  _resolveNavGraph(stateOrGraph) {
    if (stateOrGraph && stateOrGraph.road && stateOrGraph.rail && stateOrGraph.width) {
      return { graph: stateOrGraph, prepMs: 0 };
    }
    const t0 = nowMs();
    const graph = packNavGraph(stateOrGraph);
    return { graph, prepMs: nowMs() - t0 };
  }

  /**
   * Solve a batch of deterministic road/rail/tram A* routes in parallel across workers.
   * Caches the packed navigation graph per worker slot by signature (`graph.sig`) so
   * unchanged road/rail networks incur zero graph-cloning overhead.
   * @param {object} stateOrGraph game state or pre-packed `packNavGraph(state)`
   * @param {Array<{key:string,start:{x:number,y:number},goals:Array<{x:number,y:number}>,layer:'road'|'rail'|'tram',electric?:boolean,trk?:number}>} requests
   * @returns {Promise<{sig:number, results:Array<{key:string, path:Array<{x:number,y:number}>|null}>}>}
   */
  async computeRoutesParallel(stateOrGraph, requests) {
    if (!Array.isArray(requests) || requests.length === 0) {
      return { sig: 0, results: [] };
    }
    if (this._terminated || this._slots.length === 0) {
      return Promise.reject(new Error('SimWorkerPool is terminated'));
    }
    const { graph, prepMs } = this._resolveNavGraph(stateOrGraph);
    if (!graph || !graph.width || !graph.height) {
      return { sig: 0, results: requests.map((r) => ({ key: r.key, path: null })) };
    }
    const t0 = nowMs();
    const decision = this.isReady()
      ? (this._adaptiveThreshold
        ? shouldOffloadBatch('route_batch', requests.length, this.workerCount)
        : { offload: true, effectiveWorkers: this.workerCount, reason: 'explicit_factory' })
      : { offload: false, effectiveWorkers: 0, reason: 'fallback_mode' };

    if (!decision.offload || (this._lazy && !this._workersSpawned && !this._ensureWorkersSpawned())) {
      const out = solveRouteBatch({ graph, requests });
      const results = out && Array.isArray(out.results) ? out.results : [];
      const computeMs = nowMs() - t0;
      const wallMs = computeMs + prepMs;
      this._batchesByKind.routes += 1;
      this._recordBatch({
        wallMs, prepMs, sendMs: 0,
        inMs: 0, computeMs, replyWaitMs: 0,
        mergeMs: 0, tiles: requests.length,
      });
      return { sig: graph.sig, results };
    }

    const chunkCount = Math.max(1, Math.min(decision.effectiveWorkers || this.workerCount, requests.length));
    const baseSize = Math.floor(requests.length / chunkCount);
    const remainder = requests.length % chunkCount;
    const tasks = [];
    let offset = 0;
    for (let i = 0; i < chunkCount; i++) {
      const size = baseSize + (i < remainder ? 1 : 0);
      const chunk = requests.slice(offset, offset + size);
      offset += size;
      const slot = this._slots[i % this._slots.length];
      const needsGraph = slot.cachedGraphSig !== graph.sig;
      const payload = needsGraph ? { graph, requests: chunk } : { requests: chunk };
      tasks.push(
        this.dispatch('route_batch', payload, [], {
          slot,
          withTiming: true,
          onSuccess: () => { slot.cachedGraphSig = graph.sig; },
        }),
      );
    }
    const sendMs = nowMs() - t0;
    const replies = await Promise.all(tasks);
    const results = [];
    for (const r of replies) {
      const list = r && r.result && Array.isArray(r.result.results) ? r.result.results : [];
      for (const item of list) results.push(item);
    }
    const wallMs = nowMs() - t0 + prepMs;
    const max = (k) => replies.reduce((m, r) => Math.max(m, r.timing[k] || 0), 0);
    this._batchesByKind.routes += 1;
    this._recordBatch({
      wallMs, prepMs, sendMs,
      inMs: max('inMs'), computeMs: max('computeMs'), replyWaitMs: max('replyWaitMs'),
      mergeMs: 0, tiles: requests.length,
    });
    return { sig: graph.sig, results };
  }

  /**
   * Chunk `state.towns` across workers concurrently to evaluate town environment reports.
   * @param {object} state
   * @param {{width:number,height:number,noise:Float32Array,pollution:Float32Array}|null} [envMap=null]
   * @returns {Promise<Array<{townId:any,report:{avgNoise:number,avgPollution:number,growthMultiplier:number}}>>}
   */
  async evaluateTownsParallel(state, envMap = null) {
    if (!state || !Array.isArray(state.towns) || state.towns.length === 0) return [];
    if (this._terminated || this._slots.length === 0) {
      return Promise.reject(new Error('SimWorkerPool is terminated'));
    }

    const resolvedEnv = envMap || (await this.computeEnvironmentParallel(state));
    const t0 = nowMs();
    const stateSnapshot = extractCompactMap(state);
    const towns = stateSnapshot.towns;

    const decision = this.isReady()
      ? (this._adaptiveThreshold
        ? shouldOffloadBatch('town_env_batch', towns.length, this.workerCount)
        : { offload: true, effectiveWorkers: this.workerCount, reason: 'explicit_factory' })
      : { offload: false, effectiveWorkers: 0, reason: 'fallback_mode' };

    if (!decision.offload || (this._lazy && !this._workersSpawned && !this._ensureWorkersSpawned())) {
      const res = evaluateTownEnvBatch({ stateSnapshot, towns, envMap: resolvedEnv });
      const merged = res && Array.isArray(res.reports) ? res.reports : [];
      this._batchesByKind.townEnv += 1;
      this._batchCount += 1;
      this._totalBatchMs += nowMs() - t0;
      return merged;
    }

    const chunkCount = Math.min(decision.effectiveWorkers || this.workerCount, towns.length);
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

    this._batchesByKind.townEnv += 1;
    this._batchCount += 1;
    this._totalBatchMs += nowMs() - t0;
    return merged;
  }

  /**
   * Run a deterministic parallel environment benchmark on `state`.
   * @param {object} state
   * @returns {Promise<{mode:string,workerCount:number,envMs:number,totalMs:number,tilesProcessed:number}>}
   */
  async runBenchmark(state) {
    const map = state && state.map;
    const W = map && map.width ? map.width : 0;
    const H = map && map.height ? map.height : 0;

    const tEnv0 = nowMs();
    await this.computeEnvironmentParallel(state);
    const envMs = nowMs() - tEnv0;

    return {
      mode: this.mode,
      workerCount: this.workerCount,
      envMs,
      totalMs: envMs,
      tilesProcessed: W * H,
    };
  }

  /**
   * Run a full parallel benchmark covering both environment-map bands and A* route batches.
   * @param {object} state
   */
  async runFullBenchmark(state) {
    const map = state && state.map;
    const W = map && map.width ? map.width : 0;
    const H = map && map.height ? map.height : 0;

    const tEnv0 = nowMs();
    await this.computeEnvironmentParallel(state);
    const envMs = nowMs() - tEnv0;

    // Sample deterministic road/rail endpoints across the map for a real route-batch benchmark
    const graph = packNavGraph(state);
    const roadPts = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (graph.road[y * W + x]) roadPts.push({ x, y });
      }
    }
    const reqs = [];
    if (roadPts.length >= 2) {
      const count = Math.min(24, Math.max(4, this.workerCount * 4));
      for (let i = 0; i < count; i++) {
        const a = roadPts[(i * 17) % roadPts.length];
        const b = roadPts[(i * 53 + Math.floor(roadPts.length / 2)) % roadPts.length];
        reqs.push({ key: `bench:${i}`, start: a, goals: [b], layer: 'road' });
      }
    }
    let routeMs = 0;
    let routesSolved = 0;
    if (reqs.length > 0) {
      const tR0 = nowMs();
      const out = await this.computeRoutesParallel(graph, reqs);
      routeMs = nowMs() - tR0;
      routesSolved = out.results.length;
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
    const wasSpawned = this._workersSpawned;
    this._teardownSlots(new Error('SimWorkerPool resized'));
    this._terminated = false;
    this.workerCount = clamped;
    this._initSlots(clamped);
    if (this._lazy && wasSpawned) {
      this._ensureWorkersSpawned();
    }
    return this.workerCount;
  }

  /** Record one finished batch: rolling timing window, lifetime totals, cold-start sample. */
  _recordBatch(rec) {
    const r = { ...rec, at: Date.now() };
    if (!this._coldStart) this._coldStart = r;
    this._recent.push(r);
    if (this._recent.length > RECENT_BATCHES) this._recent.shift();
    this._batchCount += 1;
    this._totalBatchMs += rec.wallMs || 0;
  }

  /** Count an environment batch that was not needed (map unchanged since the last result). */
  noteSkippedBatch(checkMs = 0) {
    this._skipped += 1;
    this._skippedCheckMs = (this._skippedCheckMs || 0) + (checkMs || 0);
  }

  /**
   * Return pool-wide and per-worker execution statistics.
   * @returns {{mode:string,workerCount:number,totalTasks:number,avgBatchMs:number,workers:Array<{id:number,busy:boolean,completed:number,totalMs:number,avgMs:number,lastError:string|null}>}}
   */
  getStats() {
    const recent = this._recent;
    const avg = (k) => (recent.length ? recent.reduce((a, r) => a + (r[k] || 0), 0) / recent.length : 0);
    const r1 = (v) => Math.round(v * 10) / 10;
    const now = nowMs();
    const elapsed = Math.max(1, now - this._createdAt);
    const cutoff = now - UTIL_WINDOW_MS;
    while (this._taskDoneAt.length && this._taskDoneAt[0] < cutoff) this._taskDoneAt.shift();
    const utilWindow = Math.min(elapsed, UTIL_WINDOW_MS);
    const tasksPerSec = r1((this._taskDoneAt.length * 1000) / Math.max(1, utilWindow));

    return {
      mode: this.mode,
      lazy: this._lazy,
      workerCount: this.workerCount,
      workersActive: this.workersActive,
      // logical CPU cores reported by the browser (the old panel showed a fixed "/ 8")
      hardwareConcurrency: typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : null,
      totalTasks: this._totalTasks,
      tasksPerSec,
      batches: this._batchCount,
      batchesByKind: this._batchesByKind.routes > 0 ? { ...this._batchesByKind } : { env: this._batchesByKind.env, townEnv: this._batchesByKind.townEnv },
      routeBatches: this._batchesByKind.routes,
      skippedBatches: this._skipped,
      // first batch after the workers were (re)created: includes loading the worker scripts
      startupBatchMs: this._coldStart ? r1(this._coldStart.wallMs) : null,
      // rolling mean of the last RECENT_BATCHES batches (was: lifetime mean, which never recovered after a stall)
      avgBatchMs: r1(avg('wallMs')),
      lifetimeAvgBatchMs: this._batchCount > 0 ? r1(this._totalBatchMs / this._batchCount) : 0,
      // where a batch's time goes (rolling means, ms):
      //   prepMs      main thread packs the map            sendMs   main thread copies it to the workers
      //   inMs        waiting until a worker starts         computeMs slowest worker's band
      //   replyWaitMs worker finished, main thread busy     mergeMs  main thread joins the bands
      breakdown: {
        prepMs: r1(avg('prepMs')), sendMs: r1(avg('sendMs')), inMs: r1(avg('inMs')), computeMs: r1(avg('computeMs')),
        replyWaitMs: r1(avg('replyWaitMs')), mergeMs: r1(avg('mergeMs')),
        mainThreadMs: r1(avg('prepMs') + avg('sendMs') + avg('mergeMs')),
      },
      recent: recent.slice(-5).map((r) => ({ wallMs: r1(r.wallMs), prepMs: r1(r.prepMs), sendMs: r1(r.sendMs), inMs: r1(r.inMs), computeMs: r1(r.computeMs), replyWaitMs: r1(r.replyWaitMs), at: r.at })),
      workers: this._slots.map((s) => {
        this._pruneSamples(s.recentSamples, now);
        const recentMs = s.recentSamples.reduce((a, x) => a + x.ms, 0);
        const recentUtil = Math.min(1, recentMs / Math.max(1, utilWindow));
        const lifeUtil = Math.min(1, s.totalMs / elapsed);
        return {
          id: s.id,
          busy: s.inFlight > 0,
          completed: s.completed,
          totalMs: s.totalMs,
          avgMs: s.completed > 0 ? s.totalMs / s.completed : 0,
          // share of recent wall time this worker spent computing (0..1)
          utilisation: Math.max(recentUtil, lifeUtil),
          lastTiming: s.lastTiming || null,
          lastError: s.lastError,
        };
      }),
    };
  }


  /**
   * Terminate all active workers and cleanly reject any pending tasks.
   */
  terminate() {
    this._terminated = true;
    this._workersSpawned = false;
    this._localNavGraph = null;
    this._teardownSlots(new Error('SimWorkerPool terminated'));
    this._slots = [];
  }

  /**
   * Alias for `terminate()` clearing `_localNavGraph` and releasing all worker slots.
   */
  destroy() {
    this.terminate();
  }
}

/**
 * Convenience factory for creating a `SimWorkerPool`.
 * @param {{workerCount?:number,workerFactory?:Function|null,workerUrl?:string|URL|null,adaptiveThreshold?:boolean,lazy?:boolean}} [opts]
 * @returns {SimWorkerPool}
 */
export function createSimWorkerPool(opts = {}) {
  return new SimWorkerPool(opts);
}

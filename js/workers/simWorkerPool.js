/**
 * Wave 19A Track 2 — 3-Role Multi-Core Web Worker Pool
 * (`ROLE_ECON`, `ROLE_SPATIAL`, `ROLE_PATH`) with:
 *   - Transferable `ArrayBuffer` transport
 *   - FNV-1a dirty-signature per-worker caching (0 KB static grid resend on cache hits)
 *   - Deterministic fixed-horizon (`T -> T + K`) commit semantics
 *   - Automatic synchronous main-thread fallback when a worker is late or in headless Node
 *   - Stale reply discard guaranteeing 100% deterministic simulation regardless of CPU speed
 *
 * Pure ES module — ZERO DOM/UI/renderer imports, ZERO circular imports.
 */
import {
  ROLE_ECON,
  ROLE_SPATIAL,
  ROLE_PATH,
  WORKER_ROLES,
  MSG_RESULT,
  MSG_ERROR,
  createJobEnvelope,
  cloneForTransfer,
  extractTransferables,
} from './poolProtocol.js';
import {
  runEconStaggerPhase,
  runSpatialCadenceJob,
  runPathBatchJob,
} from './simKernels.js';
import { resolveEconPhase } from './workerRuntime.js';

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function detectHardwareConcurrency(override) {
  if (typeof override === 'number' && Number.isFinite(override) && override >= 1) {
    return Math.floor(override);
  }
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.navigator &&
    typeof globalThis.navigator.hardwareConcurrency === 'number' &&
    Number.isFinite(globalThis.navigator.hardwareConcurrency) &&
    globalThis.navigator.hardwareConcurrency >= 1
  ) {
    return Math.floor(globalThis.navigator.hardwareConcurrency);
  }
  return 4;
}

/**
 * Compute per-role worker counts from logical core count.
 * - `econ`: 1 worker
 * - `spatial`: 1 worker
 * - `path`: 2 workers when `cores >= 6`, otherwise 1 worker
 * @param {number} [hardwareConcurrency]
 * @param {Partial<Record<'econ'|'spatial'|'path', number>>} [overrides]
 * @returns {{econ:number, spatial:number, path:number}}
 */
export function computeRoleWorkerCounts(hardwareConcurrency, overrides = null) {
  const cores = detectHardwareConcurrency(hardwareConcurrency);
  const clampCount = (v, fallback) => {
    const n = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : fallback;
    return Math.max(1, Math.min(4, n));
  };
  return {
    [ROLE_ECON]: clampCount(overrides && overrides[ROLE_ECON], 1),
    [ROLE_SPATIAL]: clampCount(overrides && overrides[ROLE_SPATIAL], 1),
    [ROLE_PATH]: clampCount(overrides && overrides[ROLE_PATH], cores >= 6 ? 2 : 1),
  };
}

/**
 * Execute the exact pure simulation kernel synchronously on the main thread / Node.
 * Identical math and output to the corresponding Web Worker.
 * @param {'econ'|'spatial'|'path'} role
 * @param {string|number} kind
 * @param {any} payload
 * @returns {any}
 */
export function executeKernelSync(role, kind, payload) {
  if (role === ROLE_ECON) {
    const phase = resolveEconPhase(kind, payload);
    const snapshot = payload && payload.snapshot !== undefined ? payload.snapshot : payload;
    return runEconStaggerPhase(phase, snapshot);
  }
  if (role === ROLE_SPATIAL) {
    return runSpatialCadenceJob(kind, payload);
  }
  if (role === ROLE_PATH) {
    return runPathBatchJob(payload);
  }
  throw new Error(`Unknown worker role: ${String(role)}`);
}

function defaultWorkerUrlForRole(role) {
  if (role === ROLE_ECON) return new URL('./econWorker.js', import.meta.url);
  if (role === ROLE_SPATIAL) return new URL('./spatialWorker.js', import.meta.url);
  if (role === ROLE_PATH) return new URL('./pathWorker.js', import.meta.url);
  throw new Error(`Unknown worker role: ${String(role)}`);
}

function makeRoleStats(workerCount) {
  return {
    workers: workerCount,
    dispatched: 0,
    completed: 0,
    cacheHits: 0,
    lateFallbacks: 0,
    totalMs: 0,
    maxMs: 0,
    bytesTransferred: 0,
    pending: 0,
    crashedWorkers: 0,
    lastError: null,
  };
}

/**
 * 3-role deterministic multi-core worker pool with fixed-horizon commit semantics.
 */
export class MultiCoreSimWorkerPool {
  /**
   * @param {object} [options]
   * @param {boolean} [options.enabled=true]
   * @param {number} [options.horizon=4] fixed commit horizon K (0 = synchronous Classic Mode, 4 or 10 = async)
   * @param {boolean} [options.lazy=false] when true, defer spawning role workers while horizon === 0 (or disabled) until horizon > 0 or an async job is scheduled
   * @param {number} [options.hardwareConcurrency] optional override for deterministic sizing
   * @param {Partial<Record<'econ'|'spatial'|'path', number>>} [options.roleCounts]
   * @param {((role:string, url:URL, index:number)=>Worker)|null} [options.workerFactory]
   * @param {Partial<Record<'econ'|'spatial'|'path', URL|string>>} [options.workerUrls]
   */
  constructor(options = {}) {
    this.enabled = options.enabled !== undefined ? Boolean(options.enabled) : true;
    this.horizon = typeof options.horizon === 'number' && Number.isFinite(options.horizon) && options.horizon >= 0
      ? Math.trunc(options.horizon)
      : 4;
    this.lazy = Boolean(options.lazy);
    this.hardwareConcurrency = detectHardwareConcurrency(options.hardwareConcurrency);
    this.roleCounts = computeRoleWorkerCounts(this.hardwareConcurrency, options.roleCounts || null);
    this._workerFactory = typeof options.workerFactory === 'function' ? options.workerFactory : null;
    this._workerUrls = options.workerUrls || {};

    this._destroyed = false;
    this._workersInitialized = false;
    this._initFailed = false;
    this._nextJobId = 1;
    this._sessionEpoch = 0;
    this._staleRepliesDiscarded = 0;
    this._lastError = null;
    this._crashedWorkers = 0;

    /** @type {Map<number, object>} */
    this._pendingById = new Map();
    /** @type {Map<string, {signature:number, staticData:any}>} */
    this._mainStaticCache = new Map();

    /** @type {Record<string, Array<object>>} */
    this._slotsByRole = {
      [ROLE_ECON]: [],
      [ROLE_SPATIAL]: [],
      [ROLE_PATH]: [],
    };

    /** @type {Record<string, object>} */
    this._statsByRole = {
      [ROLE_ECON]: makeRoleStats(0),
      [ROLE_SPATIAL]: makeRoleStats(0),
      [ROLE_PATH]: makeRoleStats(0),
    };

    this.mode = 'idle';
    if (!this.lazy || (this.enabled && this.horizon > 0)) {
      this._initWorkers();
    }
  }

  /**
   * Number of currently active (live) Web Worker instances across all roles.
   * @returns {number}
   */
  get workersActive() {
    let count = 0;
    for (const role of WORKER_ROLES) {
      const slots = this._slotsByRole[role] || [];
      for (let i = 0; i < slots.length; i++) {
        if (slots[i].worker) count += 1;
      }
    }
    return count;
  }

  _ensureWorkers() {
    if (this._destroyed || this._workersInitialized || this._initFailed) return;
    this._initWorkers();
  }

  _initWorkers() {
    this._workersInitialized = true;
    const canSpawn = this._workerFactory !== null || typeof globalThis.Worker === 'function';
    if (!canSpawn) {
      this._initFailed = true;
      this.mode = 'sync-fallback';
      for (const role of WORKER_ROLES) {
        this._slotsByRole[role] = [];
        this._statsByRole[role].workers = 0;
      }
      return;
    }

    let spawnedAny = false;
    for (const role of WORKER_ROLES) {
      const count = this.roleCounts[role];
      const url = this._workerUrls[role] || defaultWorkerUrlForRole(role);
      const slots = [];
      for (let i = 0; i < count; i++) {
        const slot = {
          role,
          index: i,
          worker: null,
          inFlight: 0,
          dispatched: 0,
          respawns: 0,
          cachedSignatures: new Map(),
        };
        try {
          const w = this._workerFactory
            ? this._workerFactory(role, url, i)
            : new globalThis.Worker(url, { type: 'module' });
          this._bindWorker(slot, w);
          slot.worker = w;
          spawnedAny = true;
        } catch (err) {
          if (this._workerFactory) {
            this._workersInitialized = false;
            throw err;
          }
          // Browser failed to construct Worker — gracefully degrade whole pool to sync-fallback
          this._initFailed = true;
          this._terminateAllWorkers();
          this.mode = 'sync-fallback';
          for (const r of WORKER_ROLES) {
            this._slotsByRole[r] = [];
            this._statsByRole[r].workers = 0;
          }
          return;
        }
        slots.push(slot);
      }
      this._slotsByRole[role] = slots;
      this._statsByRole[role].workers = slots.length;
    }

    this.mode = spawnedAny ? 'workers' : 'sync-fallback';
  }

  _bindWorker(slot, worker) {
    worker.onmessage = (event) => {
      if (this._destroyed || slot.worker !== worker) return;
      const msg = event && event.data !== undefined ? event.data : event;
      if (!msg || typeof msg !== 'object' || msg.jobId == null) return;

      const job = this._pendingById.get(msg.jobId);
      if (!job || job.sessionEpoch !== this._sessionEpoch) {
        // Stale reply: job was already committed via late synchronous fallback (or pool reset)
        this._staleRepliesDiscarded += 1;
        slot.inFlight = Math.max(0, slot.inFlight - 1);
        return;
      }

      slot.inFlight = Math.max(0, slot.inFlight - 1);
      if (msg.type === MSG_RESULT && msg.ok) {
        job.ready = true;
        job.result = msg.result;
        job.workerComputeMs = typeof msg.computeMs === 'number' ? msg.computeMs : 0;
        job.workerCacheHit = Boolean(msg.cacheHit);
      } else if (msg.type === MSG_ERROR || msg.ok === false) {
        job.workerError = msg.error || 'Worker job failed';
        if (job.workerError === 'CACHE_MISS' || (typeof job.workerError === 'string' && job.workerError.includes('CACHE_MISS'))) {
          slot.cachedSignatures.delete(job.cacheKey);
        } else {
          this._lastError = String(job.workerError);
          if (this._statsByRole[slot.role]) this._statsByRole[slot.role].lastError = String(job.workerError);
        }
      }
    };

    worker.onerror = (err) => {
      if (this._destroyed || slot.worker !== worker) return;
      const message = (err && err.message) ? err.message : 'Worker crashed';
      this._lastError = String(message);
      this._crashedWorkers += 1;
      if (this._statsByRole[slot.role]) {
        this._statsByRole[slot.role].crashedWorkers += 1;
        this._statsByRole[slot.role].lastError = String(message);
      }
      for (const job of this._pendingById.values()) {
        if (job.role === slot.role && job.slotIndex === slot.index && !job.ready) {
          job.workerError = message;
        }
      }
      slot.inFlight = 0;
      slot.cachedSignatures.clear();
      if (typeof worker.terminate === 'function') {
        try { worker.terminate(); } catch { /* ignore */ }
      }
      slot.worker = null;

      slot.respawns = (slot.respawns || 0) + 1;
      if (this.mode === 'workers' && slot.respawns <= 2) {
        const url = this._workerUrls[slot.role] || defaultWorkerUrlForRole(slot.role);
        try {
          const fresh = this._workerFactory
            ? this._workerFactory(slot.role, url, slot.index)
            : new globalThis.Worker(url, { type: 'module' });
          this._bindWorker(slot, fresh);
          slot.worker = fresh;
          return;
        } catch {
          // Respawn failed — degrade cleanly to sync-fallback below
        }
      }

      this._initFailed = true;
      this.mode = 'sync-fallback';
      this._terminateAllWorkers();
      for (const r of WORKER_ROLES) {
        this._slotsByRole[r] = [];
        this._statsByRole[r].workers = 0;
      }
    };
  }

  _terminateAllWorkers() {
    for (const role of WORKER_ROLES) {
      const slots = this._slotsByRole[role] || [];
      for (let i = 0; i < slots.length; i++) {
        const w = slots[i].worker;
        if (w && typeof w.terminate === 'function') {
          try { w.terminate(); } catch { /* ignore */ }
        }
        slots[i].worker = null;
        slots[i].inFlight = 0;
        slots[i].cachedSignatures.clear();
      }
    }
  }

  _pickSlot(role) {
    const slots = this._slotsByRole[role];
    if (!slots || slots.length === 0) return null;
    let best = slots[0];
    for (let i = 1; i < slots.length; i++) {
      const s = slots[i];
      if (s.inFlight < best.inFlight || (s.inFlight === best.inFlight && s.dispatched < best.dispatched)) {
        best = s;
      }
    }
    return best;
  }

  /**
   * Update pool configuration dynamically (`enabled` and/or `horizon`).
   * @param {{enabled?:boolean, horizon?:number}} config
   */
  /**
   * Flush all pending jobs and bump the session epoch so late worker replies are discarded.
   */
  flushPending() {
    this._sessionEpoch += 1;
    this._pendingById.clear();
    for (const role of WORKER_ROLES) {
      this._statsByRole[role].pending = 0;
      const slots = this._slotsByRole[role] || [];
      for (let i = 0; i < slots.length; i++) {
        slots[i].inFlight = 0;
      }
    }
  }

  /**
   * Reset pending jobs, static caches, and per-slot signature caches (e.g. on game switch or horizon -> 0).
   */
  reset() {
    this.flushPending();
    this._mainStaticCache.clear();
    for (const role of WORKER_ROLES) {
      const slots = this._slotsByRole[role] || [];
      for (let i = 0; i < slots.length; i++) {
        slots[i].cachedSignatures.clear();
      }
    }
  }

  setConfig(config = {}) {
    const prevHorizon = this.horizon;
    const prevEnabled = this.enabled;
    if (config.enabled !== undefined) this.enabled = Boolean(config.enabled);
    if (typeof config.horizon === 'number' && Number.isFinite(config.horizon) && config.horizon >= 0) {
      this.horizon = Math.trunc(config.horizon);
    }
    if (prevHorizon > 0 && this.horizon === 0) {
      this.reset();
      if (this.lazy && this._workersInitialized) {
        this._terminateAllWorkers();
        this._workersInitialized = false;
        for (const role of WORKER_ROLES) {
          this._slotsByRole[role] = [];
          this._statsByRole[role].workers = 0;
        }
        if (!this._initFailed) this.mode = 'idle';
      }
    } else if (this.lazy && !this.enabled && prevEnabled && this._workersInitialized) {
      this.reset();
      this._terminateAllWorkers();
      this._workersInitialized = false;
      for (const role of WORKER_ROLES) {
        this._slotsByRole[role] = [];
        this._statsByRole[role].workers = 0;
      }
      if (!this._initFailed) this.mode = 'idle';
    } else if (!this._destroyed && this.enabled && this.horizon > 0 && !this._workersInitialized) {
      this._ensureWorkers();
    }
  }

  /**
   * Hydrate fallback payload from main-thread cache if the caller omitted static layers on a cache hit,
   * and update the main-thread static cache on a miss.
   */
  _resolveFallbackPayload(role, kind, cacheKey, signature, payload) {
    const sig = (signature || 0) >>> 0;
    const cached = this._mainStaticCache.get(cacheKey);

    if (role === ROLE_PATH) {
      const p = payload || {};
      if (p.graph) {
        if (sig) this._mainStaticCache.set(cacheKey, { signature: sig, staticData: p.graph });
        return p;
      }
      if (cached && cached.signature === sig) {
        return { ...p, graph: cached.staticData, signature: sig };
      }
      return p;
    }

    if (role === ROLE_SPATIAL && kind === 'env_grid') {
      const p = payload || {};
      if (p.packed) {
        if (sig) this._mainStaticCache.set(cacheKey, { signature: sig, staticData: p.packed });
        return p;
      }
      if (cached && cached.signature === sig) {
        return { ...p, packed: cached.staticData };
      }
      return p;
    }

    if (payload && !(payload && payload.useCache)) {
      if (sig) this._mainStaticCache.set(cacheKey, { signature: sig, staticData: payload });
      return payload;
    }
    if (cached && cached.signature === sig) {
      return cached.staticData;
    }
    return payload;
  }

  /**
   * Prepare the wire payload for a worker slot, stripping static grids on a per-slot
   * dirty-signature cache hit so 0 KB of static map data is resent.
   */
  _prepareWirePayload(role, kind, cacheKey, signature, fullPayload, slot, explicitTransferables, allowDetach) {
    const sig = (signature || 0) >>> 0;
    const slotSig = slot ? slot.cachedSignatures.get(cacheKey) : undefined;
    const isCacheHit = Boolean(sig && slot && slotSig === sig);

    if (isCacheHit) {
      if (role === ROLE_PATH) {
        const wire = {
          graph: null,
          requests: (fullPayload && fullPayload.requests) || [],
          signature: sig,
        };
        return { wirePayload: wire, transferList: [], byteLength: 0, cacheHit: true };
      }
      if (role === ROLE_SPATIAL && kind === 'env_grid') {
        const wire = { ...(fullPayload || {}), packed: null };
        return { wirePayload: wire, transferList: [], byteLength: 0, cacheHit: true };
      }
      const wire = { useCache: true, phase: fullPayload && fullPayload.phase };
      return { wirePayload: wire, transferList: [], byteLength: 0, cacheHit: true };
    }

    if (allowDetach && Array.isArray(explicitTransferables) && explicitTransferables.length > 0) {
      let byteLength = 0;
      for (let i = 0; i < explicitTransferables.length; i++) {
        if (explicitTransferables[i] instanceof ArrayBuffer) {
          byteLength += explicitTransferables[i].byteLength;
        }
      }
      return { wirePayload: fullPayload, transferList: explicitTransferables, byteLength, cacheHit: false };
    }

    // Clone typed arrays so transferable send is zero-copy across threads while main thread
    // retains its intact fallback buffers in case the worker is late.
    const { cloned, transferList, byteLength } = cloneForTransfer(fullPayload);
    return { wirePayload: cloned, transferList, byteLength, cacheHit: false };
  }

  /**
   * Schedule a simulation job for deterministic commit at `commitTick = dispatchTick + horizon`.
   *
   * @param {object} spec
   * @param {'econ'|'spatial'|'path'} spec.role
   * @param {string|number} spec.kind
   * @param {number} spec.dispatchTick
   * @param {number} [spec.horizon] defaults to pool's `horizon` (or `0` when `!enabled`)
   * @param {number} [spec.signature=0] FNV-1a dirty signature for static map/snapshot caching
   * @param {any} [spec.payload]
   * @param {ArrayBuffer[]} [spec.transferables]
   * @param {boolean} [spec.allowDetach=false]
   * @param {string} [spec.cacheKey]
   * @returns {{jobId:number, role:string, kind:string|number, dispatchTick:number, commitTick:number, horizon:number, cacheHit:boolean, bytesTransferred:number}}
   */
  scheduleJob(spec) {
    if (this._destroyed) {
      throw new Error('MultiCoreSimWorkerPool is destroyed');
    }
    const role = spec && spec.role;
    if (!this._statsByRole[role]) {
      throw new Error(`Invalid worker role: ${String(role)}`);
    }

    const kind = spec.kind;
    const dispatchTick = Math.trunc(Number(spec.dispatchTick) || 0);
    const requestedHorizon = typeof spec.horizon === 'number' && Number.isFinite(spec.horizon) && spec.horizon >= 0
      ? Math.trunc(spec.horizon)
      : this.horizon;
    const effectiveHorizon = this.enabled ? requestedHorizon : 0;
    const commitTick = dispatchTick + effectiveHorizon;
    const signature = (spec.signature || 0) >>> 0;
    const cacheKey = spec.cacheKey || (role === ROLE_PATH ? `${ROLE_PATH}:graph` : `${role}:${kind}`);
    const jobId = this._nextJobId++;

    const fallbackPayload = this._resolveFallbackPayload(role, kind, cacheKey, signature, spec.payload);
    const stats = this._statsByRole[role];
    stats.dispatched += 1;

    if (this.enabled && effectiveHorizon > 0 && !this._workersInitialized) {
      this._ensureWorkers();
    }

    const useAsyncWorker = this.enabled && effectiveHorizon > 0 && this.mode === 'workers';
    let cacheHit = false;
    let bytesTransferred = 0;
    let dispatchedToWorker = false;

    const job = {
      jobId,
      sessionEpoch: this._sessionEpoch,
      slotIndex: -1,
      role,
      kind,
      dispatchTick,
      commitTick,
      horizon: effectiveHorizon,
      signature,
      cacheKey,
      fallbackPayload,
      ready: false,
      result: null,
      workerComputeMs: 0,
      workerCacheHit: false,
      workerError: null,
      dispatchedToWorker: false,
    };

    this._pendingById.set(jobId, job);
    stats.pending += 1;

    if (useAsyncWorker) {
      const slot = this._pickSlot(role);
      if (slot && slot.worker) {
        const safeAllowDetach = effectiveHorizon === 0 && Boolean(spec.allowDetach);
        const prepared = this._prepareWirePayload(
          role,
          kind,
          cacheKey,
          signature,
          fallbackPayload,
          slot,
          spec.transferables,
          safeAllowDetach,
        );
        cacheHit = prepared.cacheHit;
        bytesTransferred = prepared.byteLength;
        if (cacheHit) stats.cacheHits += 1;
        stats.bytesTransferred += bytesTransferred;

        const envelope = createJobEnvelope({
          jobId,
          role,
          kind,
          dispatchTick,
          commitTick,
          horizon: effectiveHorizon,
          signature,
          cacheKey,
          cacheHit,
          payload: prepared.wirePayload,
        });

        slot.inFlight += 1;
        slot.dispatched += 1;
        dispatchedToWorker = true;
        job.dispatchedToWorker = true;
        job.slotIndex = slot.index;
        job.workerCacheHit = cacheHit;

        try {
          if (prepared.transferList.length > 0) {
            slot.worker.postMessage(envelope, prepared.transferList);
          } else {
            slot.worker.postMessage(envelope);
          }
          if (signature && !cacheHit && !job.workerError) {
            slot.cachedSignatures.set(cacheKey, signature);
          }
        } catch (err) {
          slot.inFlight = Math.max(0, slot.inFlight - 1);
          slot.cachedSignatures.delete(cacheKey);
          job.workerError = err && err.message ? err.message : String(err);
        }
      }
    } else if (signature && this._mainStaticCache.has(cacheKey) && spec.payload && (
      (role === ROLE_PATH && !spec.payload.graph) ||
      (role === ROLE_SPATIAL && kind === 'env_grid' && !spec.payload.packed) ||
      Boolean(spec.payload.useCache)
    )) {
      cacheHit = true;
      job.workerCacheHit = true;
      stats.cacheHits += 1;
    }

    return {
      jobId,
      role,
      kind,
      dispatchTick,
      commitTick,
      horizon: effectiveHorizon,
      cacheHit,
      bytesTransferred,
      dispatchedToWorker,
    };
  }

  /**
   * Drain and commit ONLY jobs whose `commitTick === currentTick`, in strict ascending `jobId` order.
   * Any due job whose worker reply has not arrived yet is executed synchronously using the exact
   * same pure kernel, incrementing `lateFallbacks` and discarding the stale worker reply later.
   *
   * @param {number} currentTick
   * @returns {Array<{jobId:number, role:string, kind:string|number, dispatchTick:number, commitTick:number, signature:number, result:any, fromFallback:boolean, cacheHit:boolean, computeMs:number}>}
   */
  drainReadyCommits(currentTick) {
    const tick = Math.trunc(Number(currentTick) || 0);
    const due = [];
    const orphaned = [];
    for (const job of this._pendingById.values()) {
      if (job.commitTick < tick) orphaned.push(job);
      else if (job.commitTick === tick) due.push(job);
    }
    for (let i = 0; i < orphaned.length; i++) {
      const job = orphaned[i];
      this._pendingById.delete(job.jobId);
      const stats = this._statsByRole[job.role];
      stats.pending = Math.max(0, stats.pending - 1);
    }
    if (due.length === 0) return [];

    // Strict deterministic commit order by monotonically increasing jobId
    due.sort((a, b) => a.jobId - b.jobId);

    const committed = new Array(due.length);
    for (let i = 0; i < due.length; i++) {
      const job = due[i];
      this._pendingById.delete(job.jobId);
      const stats = this._statsByRole[job.role];
      stats.pending = Math.max(0, stats.pending - 1);

      let result;
      let computeMs;
      let fromFallback = false;

      if (job.ready && !job.workerError) {
        result = job.result;
        computeMs = job.workerComputeMs;
      } else {
        const t0 = nowMs();
        result = executeKernelSync(job.role, job.kind, job.fallbackPayload);
        computeMs = nowMs() - t0;
        fromFallback = true;
        if (job.dispatchedToWorker) {
          stats.lateFallbacks += 1;
        }
      }

      stats.completed += 1;
      stats.totalMs += computeMs;
      if (computeMs > stats.maxMs) stats.maxMs = computeMs;

      committed[i] = {
        jobId: job.jobId,
        role: job.role,
        kind: job.kind,
        dispatchTick: job.dispatchTick,
        commitTick: job.commitTick,
        signature: job.signature,
        result,
        fromFallback,
        cacheHit: job.workerCacheHit,
        computeMs,
      };
    }

    return committed;
  }

  /**
   * Drain and commit ALL pending jobs regardless of commitTick (e.g. before multiplayer resync snapshots),
   * bumping sessionEpoch so any late worker replies are discarded.
   * @param {number} currentTick
   * @returns {Array<object>}
   */
  drainAllCommits(currentTick) {
    const tick = Math.trunc(Number(currentTick) || 0);
    if (this._pendingById.size === 0) return [];
    const due = Array.from(this._pendingById.values());
    due.sort((a, b) => a.jobId - b.jobId);
    this._sessionEpoch += 1;
    this._pendingById.clear();
    for (const role of WORKER_ROLES) {
      this._statsByRole[role].pending = 0;
      const slots = this._slotsByRole[role] || [];
      for (let i = 0; i < slots.length; i++) {
        slots[i].inFlight = 0;
      }
    }

    const committed = new Array(due.length);
    for (let i = 0; i < due.length; i++) {
      const job = due[i];
      const stats = this._statsByRole[job.role];
      let result;
      let computeMs;
      let fromFallback = false;
      if (job.ready && !job.workerError) {
        result = job.result;
        computeMs = job.workerComputeMs;
      } else {
        const t0 = nowMs();
        result = executeKernelSync(job.role, job.kind, job.fallbackPayload);
        computeMs = nowMs() - t0;
        fromFallback = true;
        if (job.dispatchedToWorker) stats.lateFallbacks += 1;
      }
      stats.completed += 1;
      stats.totalMs += computeMs;
      if (computeMs > stats.maxMs) stats.maxMs = computeMs;
      committed[i] = {
        jobId: job.jobId,
        role: job.role,
        kind: job.kind,
        dispatchTick: job.dispatchTick,
        commitTick: tick,
        signature: job.signature,
        result,
        fromFallback,
        cacheHit: job.workerCacheHit,
        computeMs,
      };
    }
    return committed;
  }

  /**
   * Return per-role and aggregate pool telemetry metrics.
   */
  getTelemetry() {
    const roles = {};
    let totalWorkers = 0;
    let totalDispatched = 0;
    let totalCompleted = 0;
    let totalCacheHits = 0;
    let totalLateFallbacks = 0;
    let totalMs = 0;
    let maxMs = 0;
    let totalBytes = 0;
    let totalPending = 0;

    for (const role of WORKER_ROLES) {
      const s = this._statsByRole[role];
      const avgMs = s.completed > 0 ? Math.round((s.totalMs / s.completed) * 1000) / 1000 : 0;
      const roleMax = Math.round(s.maxMs * 1000) / 1000;
      roles[role] = {
        workers: s.workers,
        dispatched: s.dispatched,
        completed: s.completed,
        cacheHits: s.cacheHits,
        lateFallbacks: s.lateFallbacks,
        avgMs,
        maxMs: roleMax,
        bytesTransferred: s.bytesTransferred,
        pending: s.pending,
        crashedWorkers: s.crashedWorkers || 0,
        lastError: s.lastError || null,
      };
      totalWorkers += s.workers;
      totalDispatched += s.dispatched;
      totalCompleted += s.completed;
      totalCacheHits += s.cacheHits;
      totalLateFallbacks += s.lateFallbacks;
      totalMs += s.totalMs;
      if (s.maxMs > maxMs) maxMs = s.maxMs;
      totalBytes += s.bytesTransferred;
      totalPending += s.pending;
    }

    return {
      mode: this.mode,
      lazy: this.lazy,
      enabled: this.enabled,
      horizon: this.horizon,
      hardwareConcurrency: this.hardwareConcurrency,
      totalWorkers,
      workers: totalWorkers,
      workersActive: this.workersActive,
      dispatched: totalDispatched,
      completed: totalCompleted,
      cacheHits: totalCacheHits,
      lateFallbacks: totalLateFallbacks,
      avgMs: totalCompleted > 0 ? Math.round((totalMs / totalCompleted) * 1000) / 1000 : 0,
      maxMs: Math.round(maxMs * 1000) / 1000,
      bytesTransferred: totalBytes,
      pending: totalPending,
      staleRepliesDiscarded: this._staleRepliesDiscarded,
      lastError: this._lastError,
      crashedWorkers: this._crashedWorkers,
      roles,
    };
  }

  /**
   * Cleanly terminate all workers and release pending queues and caches.
   */
  destroy() {
    this._destroyed = true;
    this._workersInitialized = false;
    this._terminateAllWorkers();
    this._pendingById.clear();
    this._mainStaticCache.clear();
    for (const role of WORKER_ROLES) {
      this._slotsByRole[role] = [];
      this._statsByRole[role].pending = 0;
      this._statsByRole[role].workers = 0;
    }
  }

  /**
   * Alias for `destroy()` for lifecycle parity with `SimWorkerPool`.
   */
  terminate() {
    this.destroy();
  }
}

/**
 * Factory helper to create a configured 3-role `MultiCoreSimWorkerPool`.
 * @param {object} [options]
 * @returns {MultiCoreSimWorkerPool}
 */
export function createSimWorkerPool(options = {}) {
  return new MultiCoreSimWorkerPool(options);
}

// Re-export protocol role constants and transfer helper for Track 3 convenience (explicit named exports, no export *).
export { ROLE_ECON, ROLE_SPATIAL, ROLE_PATH, WORKER_ROLES, extractTransferables };

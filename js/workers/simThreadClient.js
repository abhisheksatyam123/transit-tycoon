/**
 * Live Simulation-Thread Client.
 * Connects the main render/game loop to `js/workers/simThreadWorker.js` using zero-copy
 * Transferable typed-array render snapshots, with seamless synchronous in-process fallback
 * when Web Workers are unavailable or disabled.
 *
 * 100% zero DOM dependency — works in browsers (`new Worker(url, { type: 'module' })`),
 * Node/Bun tests (via injectable `workerFactory`), or in-process sync fallback.
 */
import { createSimThreadHandler } from './simThreadWorker.js';
import { unpackRenderSnapshot } from './simSnapshot.js';

const HUD_PAYLOAD_BYTES = 64;

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function computeSnapshotBytes(rawSnapshot) {
  if (!rawSnapshot || typeof rawSnapshot !== 'object') return 0;
  let bytes = 0;
  if (rawSnapshot.vehicles && typeof rawSnapshot.vehicles.byteLength === 'number') {
    bytes += rawSnapshot.vehicles.byteLength;
  }
  if (rawSnapshot.nationBuildings && typeof rawSnapshot.nationBuildings.byteLength === 'number') {
    bytes += rawSnapshot.nationBuildings.byteLength;
  }
  if (
    rawSnapshot.nationConstructionSites &&
    typeof rawSnapshot.nationConstructionSites.byteLength === 'number'
  ) {
    bytes += rawSnapshot.nationConstructionSites.byteLength;
  }
  if (rawSnapshot.hud && typeof rawSnapshot.hud === 'object') {
    bytes += HUD_PAYLOAD_BYTES;
  }
  return bytes;
}

function defaultWorkerUrl() {
  try {
    return new URL('./simThreadWorker.js', import.meta.url);
  } catch {
    return './simThreadWorker.js';
  }
}

/**
 * Create a Live Simulation-Thread Client that manages either an off-thread Worker
 * or an in-process synchronous fallback handler.
 *
 * @param {{
 *   enabled?: boolean,
 *   workerUrl?: string | URL | null,
 *   workerFactory?: ((url: string | URL) => object) | null,
 * }} [opts]
 * @returns {{
 *   init: (initOpts?: object) => Promise<{ snapshot: object, rawSnapshot: object, mode: 'worker' | 'sync' }>,
 *   step: (ticks?: number) => Promise<{ snapshot: object, stepMs: number, mainBlockMs: number, snapBytes: number }>,
 *   sendCommand: (name: string, args?: Array<any>) => Promise<{ result: any, snapshot: object }>,
 *   getSnapshot: () => Promise<object>,
 *   getMetrics: () => {
 *     mode: 'worker' | 'sync',
 *     totalFrames: number,
 *     lastStepMs: number,
 *     lastMainBlockMs: number,
 *     avgMainBlockMs: number,
 *     lastSnapBytes: number,
 *   },
 *   terminate: () => void,
 * }}
 */
export function createSimThreadClient(opts = {}) {
  const { enabled = true, workerUrl = null, workerFactory = null } = opts || {};

  const canUseWorker =
    Boolean(enabled) &&
    (typeof workerFactory === 'function' || typeof Worker === 'function');

  /** @type {'worker' | 'sync'} */
  let mode = canUseWorker ? 'worker' : 'sync';
  /** @type {any} */
  let worker = null;
  /** @type {ReturnType<typeof createSimThreadHandler> | null} */
  let syncHandler = null;
  let initialized = false;
  let terminated = false;

  let nextMsgId = 1;
  /** @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void, postMs: number }>} */
  const pending = new Map();

  /** @type {object | null} */
  let latestSnapshot = null;
  /** @type {object | null} */
  let latestRawSnapshot = null;
  /** @type {{ segments: Float32Array, segmentCount: number } | null} */
  let latestSegments = null;

  let totalFrames = 0;
  let lastStepMs = 0;
  let lastMainBlockMs = 0;
  let totalMainBlockMs = 0;
  let lastSnapBytes = 0;

  let onMessageListener = null;
  let onErrorListener = null;

  function rejectAllPending(reason) {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  }

  function detachWorker() {
    if (!worker) return;
    if (typeof worker.removeEventListener === 'function') {
      if (onMessageListener) worker.removeEventListener('message', onMessageListener);
      if (onErrorListener) worker.removeEventListener('error', onErrorListener);
    } else {
      if (worker.onmessage === onMessageListener) worker.onmessage = null;
      if (worker.onerror === onErrorListener) worker.onerror = null;
    }
    onMessageListener = null;
    onErrorListener = null;
  }

  function attachWorker(w) {
    onMessageListener = (event) => {
      const data = event && event.data !== undefined ? event.data : event;
      if (!data || typeof data !== 'object') return;
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      if (data.ok === false) {
        entry.reject(new Error(data.error || 'Simulation worker error'));
      } else {
        entry.resolve({ response: data, postMs: entry.postMs });
      }
    };

    onErrorListener = (event) => {
      const msg =
        (event && event.message) ||
        (event && event.error && event.error.message) ||
        'Simulation worker runtime error';
      rejectAllPending(new Error(msg));
    };

    if (typeof w.addEventListener === 'function') {
      w.addEventListener('message', onMessageListener);
      w.addEventListener('error', onErrorListener);
    } else {
      w.onmessage = onMessageListener;
      w.onerror = onErrorListener;
    }
  }

  function setupTransport() {
    if (worker) {
      detachWorker();
      if (typeof worker.terminate === 'function') {
        worker.terminate();
      }
      worker = null;
    }
    if (syncHandler) {
      syncHandler.reset();
      syncHandler = null;
    }

    if (canUseWorker) {
      const url = workerUrl || defaultWorkerUrl();
      try {
        const created =
          typeof workerFactory === 'function'
            ? workerFactory(url)
            : new Worker(url, { type: 'module' });
        if (created && typeof created.postMessage === 'function') {
          worker = created;
          attachWorker(worker);
          mode = 'worker';
          return;
        }
      } catch {
        // Fall through to synchronous in-process handler.
      }
    }

    syncHandler = createSimThreadHandler();
    mode = 'sync';
  }

  function sendRequest(type, payload) {
    if (terminated) {
      return Promise.reject(new Error('Simulation thread client has been terminated'));
    }

    const id = nextMsgId++;

    if (mode === 'worker' && worker) {
      return new Promise((resolve, reject) => {
        const t0 = nowMs();
        const entry = { resolve, reject, postMs: 0 };
        pending.set(id, entry);
        try {
          worker.postMessage({ id, type, payload });
          entry.postMs = nowMs() - t0;
        } catch (err) {
          pending.delete(id);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    }

    if (!syncHandler) {
      return Promise.reject(
        new Error('Simulation client is not initialized; call init() first')
      );
    }

    const t0 = nowMs();
    const response = syncHandler.handleMessage({ id, type, payload });
    const postMs = nowMs() - t0;
    if (response && response.ok === false) {
      return Promise.reject(new Error(response.error || 'Simulation handler error'));
    }
    return Promise.resolve({ response, postMs });
  }

  function cacheAndUnpack(rawSnapshot) {
    const t0 = nowMs();
    const snapshot = unpackRenderSnapshot(rawSnapshot);
    const unpackMs = nowMs() - t0;
    const snapBytes = computeSnapshotBytes(rawSnapshot);
    latestSnapshot = snapshot;
    latestRawSnapshot = rawSnapshot;
    lastSnapBytes = snapBytes;
    return { snapshot, unpackMs, snapBytes };
  }

  function cacheSegments(response) {
    if (response && response.segments instanceof Float32Array) {
      latestSegments = {
        segments: response.segments,
        segmentCount: Number(response.segmentCount) || 0,
      };
      return latestSegments;
    }
    return null;
  }

  async function init(initOpts = {}) {
    terminated = false;
    rejectAllPending(new Error('Simulation thread client re-initializing'));

    totalFrames = 0;
    lastStepMs = 0;
    lastMainBlockMs = 0;
    totalMainBlockMs = 0;
    lastSnapBytes = 0;
    latestSnapshot = null;
    latestRawSnapshot = null;

    setupTransport();

    const { response } = await sendRequest('init', initOpts || {});
    const rawSnapshot = response.snapshot;
    const { snapshot } = cacheAndUnpack(rawSnapshot);
    initialized = true;

    return { snapshot, rawSnapshot, mode };
  }

  async function step(ticks = 1, stepOpts = null) {
    if (!initialized && !terminated) {
      throw new Error('Simulation client is not initialized; call init() first');
    }
    const req = { ticks };
    if (stepOpts && stepOpts.includeSegments) {
      req.includeSegments = true;
      if (stepOpts.cull) req.cull = stepOpts.cull;
    }
    const { response, postMs } = await sendRequest('step', req);
    const rawSnapshot = response.snapshot;
    const { snapshot, unpackMs, snapBytes } = cacheAndUnpack(rawSnapshot);
    const segs = cacheSegments(response);

    const stepMs = typeof response.stepMs === 'number' ? response.stepMs : 0;
    const mainBlockMs = postMs + unpackMs;

    totalFrames += 1;
    lastStepMs = stepMs;
    lastMainBlockMs = mainBlockMs;
    totalMainBlockMs += mainBlockMs;
    lastSnapBytes = snapBytes + (segs ? segs.segments.byteLength : 0);

    return {
      snapshot,
      segments: segs ? segs.segments : null,
      segmentCount: segs ? segs.segmentCount : 0,
      money: response.money,
      stepMs,
      mainBlockMs,
      snapBytes: lastSnapBytes,
    };
  }

  async function sendCommand(name, args = []) {
    if (!initialized && !terminated) {
      throw new Error('Simulation client is not initialized; call init() first');
    }
    const normalizedArgs = Array.isArray(args) ? args : [args];
    const { response } = await sendRequest('cmd', { name, args: normalizedArgs });
    const rawSnapshot = response.snapshot;
    const { snapshot } = cacheAndUnpack(rawSnapshot);

    return { result: response.result, snapshot };
  }

  async function getSnapshot(snapOpts = null) {
    if (!initialized && !terminated) {
      throw new Error('Simulation client is not initialized; call init() first');
    }
    const req = {};
    if (snapOpts && snapOpts.includeSegments) {
      req.includeSegments = true;
      if (snapOpts.cull) req.cull = snapOpts.cull;
    }
    const { response } = await sendRequest('get_snapshot', req);
    const rawSnapshot = response.snapshot;
    const { snapshot } = cacheAndUnpack(rawSnapshot);
    cacheSegments(response);
    return snapshot;
  }

  function getLatestSegments() {
    return latestSegments;
  }

  async function serialize() {
    if (!initialized && !terminated) {
      throw new Error('Simulation client is not initialized; call init() first');
    }
    const { response } = await sendRequest('serialize', {});
    return response.json;
  }

  async function load(json) {
    terminated = false;
    rejectAllPending(new Error('Simulation thread client loading save'));
    if (!worker && !syncHandler) {
      setupTransport();
    }
    const { response } = await sendRequest('load', { json });
    const rawSnapshot = response.snapshot;
    const { snapshot } = cacheAndUnpack(rawSnapshot);
    initialized = true;
    return { snapshot, rawSnapshot, mode };
  }

  function getMetrics() {
    return {
      mode,
      totalFrames,
      lastStepMs,
      lastMainBlockMs,
      avgMainBlockMs: totalFrames > 0 ? totalMainBlockMs / totalFrames : 0,
      lastSnapBytes,
    };
  }

  function terminate() {
    if (terminated && !worker && !syncHandler && pending.size === 0) return;
    terminated = true;
    initialized = false;

    rejectAllPending(new Error('Simulation thread client terminated'));

    if (worker) {
      detachWorker();
      if (typeof worker.terminate === 'function') {
        worker.terminate();
      }
      worker = null;
    }

    if (syncHandler) {
      syncHandler.reset();
      syncHandler = null;
    }

    latestSnapshot = null;
    latestRawSnapshot = null;
    latestSegments = null;
  }

  return {
    init,
    step,
    sendCommand,
    getSnapshot,
    getLatestSegments,
    serialize,
    load,
    getMetrics,
    terminate,
  };
}

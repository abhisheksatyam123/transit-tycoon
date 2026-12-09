/**
 * Wave 19A Track 2 — Specialized Spatial Web Worker (`ROLE_SPATIAL`).
 * Executes 16-20 tick cadence jobs (`env_grid`, `diagnostics`, `ai_candidates`)
 * with in-worker signature-keyed static map caching and zero-copy transferable replies.
 */
import {
  PROTOCOL_VERSION,
  ROLE_SPATIAL,
  MSG_JOB,
  MSG_CACHE_EVICT,
  MSG_PING,
  MSG_PONG,
  createResultEnvelope,
  createErrorEnvelope,
  extractTransferables,
} from './protocol.js';
import { runSpatialCadenceJob } from './simKernels.js';

const MAX_CACHE_ENTRIES = 16;

/** @type {Map<string, {signature:number, staticData:object}>} */
const staticCache = new Map();

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function cacheSet(cache, key, signature, staticData) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, { signature, staticData });
  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
}

/**
 * Pure message handler for `spatialWorker` (exported for deterministic testing).
 * @param {object} msg
 * @param {Map<string, {signature:number, staticData:object}>} [cache=staticCache]
 * @returns {{response:object, transferList:ArrayBuffer[]}}
 */
export function handleSpatialMessage(msg, cache = staticCache) {
  if (!msg || typeof msg !== 'object') {
    return { response: createErrorEnvelope({ jobId: 0, role: ROLE_SPATIAL, kind: 'unknown', error: 'Empty message' }), transferList: [] };
  }

  if (msg.type === MSG_PING) {
    return { response: { v: PROTOCOL_VERSION, type: MSG_PONG, role: ROLE_SPATIAL, jobId: msg.jobId || 0 }, transferList: [] };
  }

  if (msg.type === MSG_CACHE_EVICT) {
    if (msg.cacheKey) cache.delete(msg.cacheKey);
    else cache.clear();
    return { response: { v: PROTOCOL_VERSION, type: MSG_CACHE_EVICT, ok: true, role: ROLE_SPATIAL }, transferList: [] };
  }

  if (msg.type !== MSG_JOB) {
    return {
      response: createErrorEnvelope({ jobId: msg.jobId || 0, role: ROLE_SPATIAL, kind: msg.kind || 'unknown', error: `Unsupported message type: ${String(msg.type)}` }),
      transferList: [],
    };
  }

  const t0 = nowMs();
  const { jobId, kind, dispatchTick = 0, commitTick = dispatchTick, signature = 0, cacheKey = `${ROLE_SPATIAL}:${kind}`, payload } = msg;

  try {
    let resolvedPayload = payload || {};
    let cacheHit = Boolean(msg.cacheHit);
    const cached = cache.get(cacheKey);
    const sig = signature >>> 0;

    if (kind === 'env_grid') {
      if (resolvedPayload.packed) {
        if (sig) cacheSet(cache, cacheKey, sig, { packed: resolvedPayload.packed });
      } else if (cached && cached.signature === sig && cached.staticData && cached.staticData.packed) {
        resolvedPayload = { ...resolvedPayload, packed: cached.staticData.packed };
        cacheHit = true;
      } else if (msg.cacheHit === true || resolvedPayload.useCache || sig > 0) {
        return {
          response: createErrorEnvelope({
            jobId,
            role: ROLE_SPATIAL,
            kind,
            dispatchTick,
            commitTick,
            computeMs: nowMs() - t0,
            error: 'CACHE_MISS',
          }),
          transferList: [],
        };
      }
    } else if (!payload || resolvedPayload.useCache || msg.cacheHit === true) {
      if (cached && cached.signature === sig) {
        resolvedPayload = cached.staticData;
        cacheHit = true;
      } else {
        return {
          response: createErrorEnvelope({
            jobId,
            role: ROLE_SPATIAL,
            kind,
            dispatchTick,
            commitTick,
            computeMs: nowMs() - t0,
            error: 'CACHE_MISS',
          }),
          transferList: [],
        };
      }
    } else if (payload && sig) {
      cacheSet(cache, cacheKey, sig, payload);
    }

    const result = runSpatialCadenceJob(kind, resolvedPayload);
    const computeMs = nowMs() - t0;
    const { transferList } = extractTransferables(result);

    return {
      response: createResultEnvelope({
        jobId,
        role: ROLE_SPATIAL,
        kind,
        dispatchTick,
        commitTick,
        signature: sig,
        cacheHit,
        computeMs,
        result,
      }),
      transferList,
    };
  } catch (err) {
    return {
      response: createErrorEnvelope({
        jobId,
        role: ROLE_SPATIAL,
        kind,
        dispatchTick,
        commitTick,
        computeMs: nowMs() - t0,
        error: err,
      }),
      transferList: [],
    };
  }
}

function bindSelf() {
  self.onmessage = (event) => {
    const { response, transferList } = handleSpatialMessage(event && event.data);
    if (transferList.length > 0) self.postMessage(response, transferList);
    else self.postMessage(response);
  };
}

const hasSelf = typeof self !== 'undefined' && typeof self.postMessage === 'function';
if (typeof process !== 'undefined' && process.versions && process.versions.node) {
  import('node:worker_threads').then(({ parentPort }) => {
    if (!parentPort) {
      if (hasSelf) bindSelf();
      return;
    }
    parentPort.on('message', (data) => {
      const { response, transferList } = handleSpatialMessage(data);
      if (transferList.length > 0) parentPort.postMessage(response, transferList);
      else parentPort.postMessage(response);
    });
  }).catch(() => { if (hasSelf) bindSelf(); });
} else if (hasSelf) {
  bindSelf();
}

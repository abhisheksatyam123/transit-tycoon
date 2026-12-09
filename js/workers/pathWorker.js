/**
 * Wave 19A Track 2 — Specialized Pathfinding Web Worker (`ROLE_PATH`).
 * Executes batched deterministic road-BFS (CO/DO/Technical Services), road/rail/tram A*,
 * and ship water A* path jobs with in-worker signature-keyed nav-graph caching.
 */
import {
  PROTOCOL_VERSION,
  ROLE_PATH,
  MSG_JOB,
  MSG_CACHE_EVICT,
  MSG_PING,
  MSG_PONG,
  createResultEnvelope,
  createErrorEnvelope,
  extractTransferables,
  unpackPathBatchPayload,
} from './protocol.js';
import { runPathBatchJob } from './simKernels.js';

const MAX_CACHE_ENTRIES = 16;

/** @type {Map<string, {signature:number, graph:object}>} */
const graphCache = new Map();

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function cacheSet(cache, key, signature, graph) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, { signature, graph });
  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
}

/**
 * Pure message handler for `pathWorker` (exported for deterministic testing).
 * @param {object} msg
 * @param {Map<string, {signature:number, graph:object}>} [cache=graphCache]
 * @returns {{response:object, transferList:ArrayBuffer[]}}
 */
export function handlePathMessage(msg, cache = graphCache) {
  if (!msg || typeof msg !== 'object') {
    return { response: createErrorEnvelope({ jobId: 0, role: ROLE_PATH, kind: 'unknown', error: 'Empty message' }), transferList: [] };
  }

  if (msg.type === MSG_PING) {
    return { response: { v: PROTOCOL_VERSION, type: MSG_PONG, role: ROLE_PATH, jobId: msg.jobId || 0 }, transferList: [] };
  }

  if (msg.type === MSG_CACHE_EVICT) {
    if (msg.cacheKey) cache.delete(msg.cacheKey);
    else cache.clear();
    return { response: { v: PROTOCOL_VERSION, type: MSG_CACHE_EVICT, ok: true, role: ROLE_PATH }, transferList: [] };
  }

  if (msg.type !== MSG_JOB) {
    return {
      response: createErrorEnvelope({ jobId: msg.jobId || 0, role: ROLE_PATH, kind: msg.kind || 'unknown', error: `Unsupported message type: ${String(msg.type)}` }),
      transferList: [],
    };
  }

  const t0 = nowMs();
  const { jobId, kind = 'path_batch', dispatchTick = 0, commitTick = dispatchTick, signature = 0, cacheKey = `${ROLE_PATH}:graph`, payload } = msg;

  try {
    const unpacked = unpackPathBatchPayload(payload);
    const sig = ((signature || unpacked.signature) || 0) >>> 0;
    let graph = unpacked.graph;
    let cacheHit = Boolean(msg.cacheHit);

    if (graph) {
      if (sig) cacheSet(cache, cacheKey, sig, graph);
    } else {
      const cached = cache.get(cacheKey);
      if (cached && cached.signature === sig) {
        graph = cached.graph;
        cacheHit = true;
      } else if (msg.cacheHit === true || sig > 0) {
        return {
          response: createErrorEnvelope({
            jobId,
            role: ROLE_PATH,
            kind,
            dispatchTick,
            commitTick,
            computeMs: nowMs() - t0,
            error: 'CACHE_MISS',
          }),
          transferList: [],
        };
      }
    }

    const result = runPathBatchJob({ graph, requests: unpacked.requests, signature: sig });
    const computeMs = nowMs() - t0;
    const { transferList } = extractTransferables(result);

    return {
      response: createResultEnvelope({
        jobId,
        role: ROLE_PATH,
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
        role: ROLE_PATH,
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
    const { response, transferList } = handlePathMessage(event && event.data);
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
      const { response, transferList } = handlePathMessage(data);
      if (transferList.length > 0) parentPort.postMessage(response, transferList);
      else parentPort.postMessage(response);
    });
  }).catch(() => { if (hasSelf) bindSelf(); });
} else if (hasSelf) {
  bindSelf();
}

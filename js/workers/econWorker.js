/**
 * Wave 19A Track 2 — Specialized Economy Web Worker (`ROLE_ECON`).
 * Executes staggered 24-tick economy phases (0: power/water, 6: supply/waste,
 * 12: distribution plan, 18: workforce/needs/population) with in-worker
 * signature-keyed snapshot caching and transferable ArrayBuffer replies.
 */
import {
  PROTOCOL_VERSION,
  ROLE_ECON,
  MSG_JOB,
  MSG_CACHE_EVICT,
  MSG_PING,
  MSG_PONG,
  createResultEnvelope,
  createErrorEnvelope,
  extractTransferables,
} from './protocol.js';
import { runEconStaggerPhase } from './simKernels.js';

const MAX_CACHE_ENTRIES = 16;

/** @type {Map<string, {signature:number, snapshot:object}>} */
const staticCache = new Map();

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function cacheSet(cache, key, signature, snapshot) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, { signature, snapshot });
  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
}

function resolvePhaseFromKind(kind, payload) {
  if (payload && payload.phase !== undefined) return payload.phase;
  if (typeof kind === 'number') return kind;
  switch (kind) {
    case 'power_water':
    case 'phase_0':
    case '0':
      return 0;
    case 'supply_waste':
    case 'phase_1':
    case '1':
    case '6':
      return 1;
    case 'distribution_plan':
    case 'phase_2':
    case '2':
    case '12':
      return 2;
    case 'workforce_population':
    case 'phase_3':
    case '3':
    case '18':
      return 3;
    default:
      return Number(kind);
  }
}

/**
 * Pure message handler for `econWorker` (exported for deterministic testing).
 * @param {object} msg
 * @param {Map<string, {signature:number, snapshot:object}>} [cache=staticCache]
 * @returns {{response:object, transferList:ArrayBuffer[]}}
 */
export function handleEconMessage(msg, cache = staticCache) {
  if (!msg || typeof msg !== 'object') {
    return { response: createErrorEnvelope({ jobId: 0, role: ROLE_ECON, kind: 'unknown', error: 'Empty message' }), transferList: [] };
  }

  if (msg.type === MSG_PING) {
    return { response: { v: PROTOCOL_VERSION, type: MSG_PONG, role: ROLE_ECON, jobId: msg.jobId || 0 }, transferList: [] };
  }

  if (msg.type === MSG_CACHE_EVICT) {
    if (msg.cacheKey) cache.delete(msg.cacheKey);
    else cache.clear();
    return { response: { v: PROTOCOL_VERSION, type: MSG_CACHE_EVICT, ok: true, role: ROLE_ECON }, transferList: [] };
  }

  if (msg.type !== MSG_JOB) {
    return {
      response: createErrorEnvelope({ jobId: msg.jobId || 0, role: ROLE_ECON, kind: msg.kind || 'unknown', error: `Unsupported message type: ${String(msg.type)}` }),
      transferList: [],
    };
  }

  const t0 = nowMs();
  const { jobId, kind, dispatchTick = 0, commitTick = dispatchTick, signature = 0, cacheKey = `${ROLE_ECON}:${kind}`, payload } = msg;

  try {
    let snapshot = payload && payload.snapshot !== undefined ? payload.snapshot : payload;
    let cacheHit = Boolean(msg.cacheHit);
    const sig = signature >>> 0;
    const cached = cache.get(cacheKey);
    const omittedStatic = !snapshot || Boolean(payload && payload.useCache);

    if (msg.cacheHit === true || omittedStatic) {
      if (cached && cached.signature === sig) {
        snapshot = cached.snapshot;
        cacheHit = true;
      } else if (msg.cacheHit === true || Boolean(payload && payload.useCache) || (!snapshot && sig > 0)) {
        return {
          response: createErrorEnvelope({
            jobId,
            role: ROLE_ECON,
            kind,
            dispatchTick,
            commitTick,
            computeMs: nowMs() - t0,
            error: 'CACHE_MISS',
          }),
          transferList: [],
        };
      }
    } else if (snapshot && sig) {
      cacheSet(cache, cacheKey, sig, snapshot);
    }

    const phase = resolvePhaseFromKind(kind, payload);
    const result = runEconStaggerPhase(phase, snapshot);
    const computeMs = nowMs() - t0;
    const { transferList } = extractTransferables(result);

    return {
      response: createResultEnvelope({
        jobId,
        role: ROLE_ECON,
        kind,
        dispatchTick,
        commitTick,
        signature,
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
        role: ROLE_ECON,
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
    const { response, transferList } = handleEconMessage(event && event.data);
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
      const { response, transferList } = handleEconMessage(data);
      if (transferList.length > 0) parentPort.postMessage(response, transferList);
      else parentPort.postMessage(response);
    });
  }).catch(() => { if (hasSelf) bindSelf(); });
} else if (hasSelf) {
  bindSelf();
}

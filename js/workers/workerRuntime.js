/**
 * Unified Web Worker / Node worker_threads runtime bootstrap.
 * Shared by `econWorker.js`, `spatialWorker.js`, `pathWorker.js`, and `simWorkerPool.js`.
 *
 * Pure ES module — ZERO DOM/UI/renderer imports.
 */
import {
  PROTOCOL_VERSION,
  MSG_JOB,
  MSG_CACHE_EVICT,
  MSG_PING,
  MSG_PONG,
  createResultEnvelope,
  createErrorEnvelope,
  extractTransferables,
} from './poolProtocol.js';

export { extractTransferables };

const DEFAULT_MAX_CACHE_ENTRIES = 16;

export function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * Create a bounded LRU cache for worker-side static snapshot / graph caching.
 * @param {number} [maxEntries=16]
 */
export function createWorkerCache(maxEntries = DEFAULT_MAX_CACHE_ENTRIES) {
  const limit = Number.isFinite(maxEntries) && maxEntries >= 1 ? Math.floor(maxEntries) : DEFAULT_MAX_CACHE_ENTRIES;
  /** @type {Map<string, any>} */
  const map = new Map();

  return {
    get(key) {
      if (!map.has(key)) return undefined;
      const val = map.get(key);
      // Refresh LRU recency
      map.delete(key);
      map.set(key, val);
      return val;
    },
    set(key, value) {
      if (map.has(key)) map.delete(key);
      map.set(key, value);
      while (map.size > limit) {
        const oldest = map.keys().next().value;
        map.delete(oldest);
      }
    },
    has(key) {
      return map.has(key);
    },
    delete(key) {
      return map.delete(key);
    },
    clear() {
      map.clear();
    },
    evict(key) {
      if (key !== undefined && key !== null && key !== '') {
        map.delete(key);
      } else {
        map.clear();
      }
    },
    get size() {
      return map.size;
    },
  };
}

/**
 * Resolve economy stagger phase (0..3) from job kind string/number or payload.phase.
 * Shared by `econWorker.js` and `simWorkerPool.js`.
 * @param {string|number} kind
 * @param {object} [payload]
 * @returns {number}
 */
export function resolveEconPhase(kind, payload) {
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

function lruSet(cache, key, value, maxEntries = DEFAULT_MAX_CACHE_ENTRIES) {
  if (typeof cache.evict === 'function') {
    cache.set(key, value);
    return;
  }
  // Support plain Map passed by deterministic unit tests
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > maxEntries) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
}

function lruEvict(cache, key) {
  if (typeof cache.evict === 'function') {
    cache.evict(key);
    return;
  }
  if (key) cache.delete(key);
  else cache.clear();
}

/**
 * Create a pure worker message handler and optionally bind it to the active
 * browser Web Worker (`self`) or Node `worker_threads` (`parentPort`) loop.
 *
 * @param {object} options
 * @param {string} options.role
 * @param {Function|Record<string, Function>} options.handlers
 * @param {object|Map} [options.cache]
 * @param {string} [options.defaultKind]
 * @param {string} [options.defaultCacheKey]
 * @param {number} [options.maxCacheEntries=16]
 * @param {boolean} [options.autoBind=true]
 * @returns {(msg:object, overrideCache?:object|Map)=>{response:object, transferList:ArrayBuffer[]}}
 */
export function bindWorkerLoop({
  role,
  handlers,
  cache = createWorkerCache(DEFAULT_MAX_CACHE_ENTRIES),
  defaultKind = undefined,
  defaultCacheKey = undefined,
  maxCacheEntries = DEFAULT_MAX_CACHE_ENTRIES,
  autoBind = true,
}) {
  function handleMessage(msg, activeCache = cache) {
    if (!msg || typeof msg !== 'object') {
      return {
        response: createErrorEnvelope({ jobId: 0, role, kind: 'unknown', error: 'Empty message' }),
        transferList: [],
      };
    }

    if (msg.type === MSG_PING) {
      return {
        response: { v: PROTOCOL_VERSION, type: MSG_PONG, role, jobId: msg.jobId || 0 },
        transferList: [],
      };
    }

    if (msg.type === MSG_CACHE_EVICT) {
      lruEvict(activeCache, msg.cacheKey);
      return {
        response: { v: PROTOCOL_VERSION, type: MSG_CACHE_EVICT, ok: true, role },
        transferList: [],
      };
    }

    if (msg.type !== MSG_JOB) {
      return {
        response: createErrorEnvelope({
          jobId: msg.jobId || 0,
          role,
          kind: msg.kind || 'unknown',
          error: `Unsupported message type: ${String(msg.type)}`,
        }),
        transferList: [],
      };
    }

    const t0 = nowMs();
    const jobId = msg.jobId;
    const kind = msg.kind !== undefined ? msg.kind : defaultKind;
    const dispatchTick = msg.dispatchTick !== undefined ? msg.dispatchTick : 0;
    const commitTick = msg.commitTick !== undefined ? msg.commitTick : dispatchTick;
    const signature = msg.signature !== undefined ? msg.signature : 0;
    const cacheKey = msg.cacheKey !== undefined
      ? msg.cacheKey
      : (defaultCacheKey !== undefined ? defaultCacheKey : `${role}:${kind}`);
    const payload = msg.payload;

    try {
      const fn = typeof handlers === 'function'
        ? handlers
        : (handlers && (handlers[kind] || handlers._default));

      if (typeof fn !== 'function') {
        return {
          response: createErrorEnvelope({
            jobId,
            role,
            kind,
            dispatchTick,
            commitTick,
            computeMs: nowMs() - t0,
            error: `Unsupported job kind: ${String(kind)}`,
          }),
          transferList: [],
        };
      }

      const out = fn({
        msg,
        role,
        jobId,
        kind,
        dispatchTick,
        commitTick,
        signature,
        cacheKey,
        cacheHit: Boolean(msg.cacheHit),
        payload,
        cache: activeCache,
        cacheGet: (k) => activeCache.get(k),
        cacheSet: (k, v) => lruSet(activeCache, k, v, maxCacheEntries),
        cacheEvict: (k) => lruEvict(activeCache, k),
      });

      if (out && typeof out === 'object' && 'error' in out && out.error !== undefined) {
        return {
          response: createErrorEnvelope({
            jobId,
            role,
            kind,
            dispatchTick,
            commitTick,
            computeMs: nowMs() - t0,
            error: out.error,
          }),
          transferList: [],
        };
      }

      const structured = out && typeof out === 'object' && 'result' in out;
      const result = structured ? out.result : out;
      const outSignature = structured && out.signature !== undefined ? out.signature : signature;
      const outCacheHit = structured && out.cacheHit !== undefined ? out.cacheHit : Boolean(msg.cacheHit);
      const computeMs = nowMs() - t0;
      const { transferList } = extractTransferables(result);

      return {
        response: createResultEnvelope({
          jobId,
          role,
          kind,
          dispatchTick,
          commitTick,
          signature: outSignature,
          cacheHit: outCacheHit,
          computeMs,
          result,
        }),
        transferList,
      };
    } catch (err) {
      return {
        response: createErrorEnvelope({
          jobId,
          role,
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

  if (autoBind) {
    const bindSelf = () => {
      self.onmessage = (event) => {
        const { response, transferList } = handleMessage(event && event.data);
        if (transferList.length > 0) self.postMessage(response, transferList);
        else self.postMessage(response);
      };
    };

    const hasSelf = typeof self !== 'undefined' && typeof self.postMessage === 'function';
    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
      import('node:worker_threads').then(({ parentPort }) => {
        if (!parentPort) {
          if (hasSelf) bindSelf();
          return;
        }
        parentPort.on('message', (data) => {
          const { response, transferList } = handleMessage(data);
          if (transferList.length > 0) parentPort.postMessage(response, transferList);
          else parentPort.postMessage(response);
        });
      }).catch(() => {
        if (hasSelf) bindSelf();
      });
    } else if (hasSelf) {
      bindSelf();
    }
  }

  return handleMessage;
}

/**
 * Wave 19A Track 2 — Specialized Spatial Web Worker (`ROLE_SPATIAL`).
 * Executes 16-20 tick cadence jobs (`env_grid`, `diagnostics`, `ai_candidates`)
 * with in-worker signature-keyed static map caching and zero-copy transferable replies.
 */
import { ROLE_SPATIAL } from './poolProtocol.js';
import { runSpatialCadenceJob } from './simKernels.js';
import { createWorkerCache, bindWorkerLoop } from './workerRuntime.js';

const staticCache = createWorkerCache(16);

/**
 * Pure message handler for `spatialWorker` (exported for deterministic testing).
 * @param {object} msg
 * @param {object|Map<string, {signature:number, staticData:object}>} [cache=staticCache]
 * @returns {{response:object, transferList:ArrayBuffer[]}}
 */
export const handleSpatialMessage = bindWorkerLoop({
  role: ROLE_SPATIAL,
  cache: staticCache,
  handlers: ({ msg, kind, signature, cacheKey, payload, cacheGet, cacheSet }) => {
    let resolvedPayload = payload || {};
    let cacheHit = Boolean(msg.cacheHit);
    const cached = cacheGet(cacheKey);
    const sig = signature >>> 0;

    if (kind === 'env_grid') {
      if (resolvedPayload.packed) {
        if (sig) cacheSet(cacheKey, { signature: sig, staticData: { packed: resolvedPayload.packed } });
      } else if (cached && cached.signature === sig && cached.staticData && cached.staticData.packed) {
        resolvedPayload = { ...resolvedPayload, packed: cached.staticData.packed };
        cacheHit = true;
      } else if (msg.cacheHit === true || resolvedPayload.useCache || sig > 0) {
        return { error: 'CACHE_MISS' };
      }
    } else if (!payload || resolvedPayload.useCache || msg.cacheHit === true) {
      if (cached && cached.signature === sig) {
        resolvedPayload = cached.staticData;
        cacheHit = true;
      } else {
        return { error: 'CACHE_MISS' };
      }
    } else if (payload && sig) {
      cacheSet(cacheKey, { signature: sig, staticData: payload });
    }

    const result = runSpatialCadenceJob(kind, resolvedPayload);
    return { result, signature: sig, cacheHit };
  },
});

/**
 * Wave 19A Track 2 — Specialized Pathfinding Web Worker (`ROLE_PATH`).
 * Executes batched deterministic road-BFS (CO/DO/Technical Services), road/rail/tram A*,
 * and ship water A* path jobs with in-worker signature-keyed nav-graph caching.
 */
import { ROLE_PATH, unpackPathBatchPayload } from './protocol.js';
import { runPathBatchJob } from './simKernels.js';
import { createWorkerCache, bindWorkerLoop } from './workerRuntime.js';

const graphCache = createWorkerCache(16);

/**
 * Pure message handler for `pathWorker` (exported for deterministic testing).
 * @param {object} msg
 * @param {object|Map<string, {signature:number, graph:object}>} [cache=graphCache]
 * @returns {{response:object, transferList:ArrayBuffer[]}}
 */
export const handlePathMessage = bindWorkerLoop({
  role: ROLE_PATH,
  cache: graphCache,
  defaultKind: 'path_batch',
  defaultCacheKey: `${ROLE_PATH}:graph`,
  handlers: ({ msg, signature, cacheKey, payload, cacheGet, cacheSet }) => {
    const unpacked = unpackPathBatchPayload(payload);
    const sig = ((signature || unpacked.signature) || 0) >>> 0;
    let graph = unpacked.graph;
    let cacheHit = Boolean(msg.cacheHit);

    if (graph) {
      if (sig) cacheSet(cacheKey, { signature: sig, graph });
    } else {
      const cached = cacheGet(cacheKey);
      if (cached && cached.signature === sig) {
        graph = cached.graph;
        cacheHit = true;
      } else if (msg.cacheHit === true || sig > 0) {
        return { error: 'CACHE_MISS' };
      }
    }

    const result = runPathBatchJob({ graph, requests: unpacked.requests, signature: sig });
    return { result, signature: sig, cacheHit };
  },
});

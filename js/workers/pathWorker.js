/**
 * Wave 19A Track 2 — Specialized Pathfinding Web Worker (`ROLE_PATH`).
 * Executes batched deterministic road-BFS (CO/DO/Technical Services), road/rail/tram A*,
 * ship water A* path jobs, and Civ+RTS `civ_batch_paths` offload jobs with in-worker caching.
 */
import { ROLE_PATH, unpackPathBatchPayload } from './poolProtocol.js';
import { runPathBatchJob } from './simKernels.js';
import { createWorkerCache, bindWorkerLoop } from './workerRuntime.js';
import { findCivUnitPath } from '../simulation/civ/units/civPathfinder.js';

const graphCache = createWorkerCache(16);

function handleDefaultPathBatch({ msg, signature, cacheKey, payload, cacheGet, cacheSet }) {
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
}

function handleCivBatchPaths({ msg, signature, cacheKey, payload, cacheGet, cacheSet }) {
  const data = payload && typeof payload === 'object' ? payload : {};
  const requests = Array.isArray(data)
    ? data
    : Array.isArray(data.requests)
      ? data.requests
      : [];
  const sig = ((signature || data.signature) || 0) >>> 0;
  let map = data.map || data.state?.map || null;
  let civBuildings = data.civBuildings || data.state?.civBuildings || null;
  let cacheHit = Boolean(msg.cacheHit);

  if (map) {
    if (sig) cacheSet(cacheKey, { signature: sig, map, civBuildings });
  } else if (sig > 0) {
    const cached = cacheGet(cacheKey);
    if (cached && cached.signature === sig) {
      map = cached.map;
      if (!civBuildings) civBuildings = cached.civBuildings;
      cacheHit = true;
    }
  }

  const workerState = {
    tick: Number.isFinite(data.tick) ? data.tick : 0,
    map,
    civBuildings: Array.isArray(civBuildings) ? civBuildings : [],
  };

  const paths = new Array(requests.length);
  for (let i = 0; i < requests.length; i++) {
    const req = requests[i] || {};
    const x0 = Number(req.x0 ?? req.fromX ?? 0);
    const y0 = Number(req.y0 ?? req.fromY ?? 0);
    const x1 = Number(req.x1 ?? req.toX ?? x0);
    const y1 = Number(req.y1 ?? req.toY ?? y0);
    const waypoints = findCivUnitPath(workerState, x0, y0, x1, y1, {
      domain: req.domain || 'land',
      maxNodes: req.maxNodes,
      ignoreBudget: req.ignoreBudget !== false,
    });
    paths[i] = {
      id: req.id ?? req.unitId ?? i,
      unitId: req.unitId ?? req.id ?? null,
      waypoints,
      deferred: Boolean(waypoints?.deferred),
    };
  }

  return {
    result: { paths, count: paths.length },
    signature: sig,
    cacheHit,
  };
}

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
  handlers: {
    civ_batch_paths: handleCivBatchPaths,
    _default: handleDefaultPathBatch,
  },
});

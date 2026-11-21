/**
 * Async multi-worker car pathfinding pipeline with bounded deterministic route caching.
 * Pure ES module — no DOM, no Math.random, no UI/renderer imports.
 */
import { DIRS } from '../simulation/constants.js';
import { inBounds } from '../simulation/map.js';

/** Default cache freshness window in simulation ticks. */
export const ROUTE_CACHE_TTL_TICKS = 48;

/** Maximum number of cached origin->destination routes retained in memory. */
export const MAX_CACHE_ENTRIES = 512;

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function routeKey(sx, sy, gx, gy) {
  return `${sx},${sy}->${gx},${gy}`;
}

function isRoadTile(map, x, y) {
  if (!inBounds(map, x, y)) return false;
  const tile = map.tiles[y * map.width + x];
  return !!(tile && tile.road);
}

/**
 * Deterministically locate a road tile directly on or adjacent to a footprint `(ox, oy, w, h)`,
 * falling back to the nearest road within `maxRadius` tiles if none touches the footprint.
 * @param {object} map
 * @param {number} ox
 * @param {number} oy
 * @param {number} [w=1]
 * @param {number} [h=1]
 * @param {number} [maxRadius=4]
 * @returns {{x:number,y:number}|null}
 */
function findDeterministicRoadAnchor(map, ox, oy, w = 1, h = 1, maxRadius = 4) {
  if (!map || !Number.isInteger(ox) || !Number.isInteger(oy)) return null;
  const bw = Math.max(1, Math.floor(w || 1));
  const bh = Math.max(1, Math.floor(h || 1));

  // 1. Direct road check on footprint origin
  if (isRoadTile(map, ox, oy)) return { x: ox, y: oy };

  // 2. Immediate 4-neighbors around the footprint in deterministic (y, x, dir) order
  for (let dy = 0; dy < bh; dy++) {
    for (let dx = 0; dx < bw; dx++) {
      const tx = ox + dx;
      const ty = oy + dy;
      for (let i = 0; i < DIRS.length; i++) {
        const nx = tx + DIRS[i].dx;
        const ny = ty + DIRS[i].dy;
        if (isRoadTile(map, nx, ny)) return { x: nx, y: ny };
      }
    }
  }

  // 3. Expanding ring search around footprint origin for towns/buildings slightly offset from roads
  for (let r = 2; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) + Math.abs(dy) !== r) continue;
        const nx = ox + dx;
        const ny = oy + dy;
        if (isRoadTile(map, nx, ny)) return { x: nx, y: ny };
      }
    }
  }

  return null;
}

/**
 * Collect deterministic road coordinates associated with a town (its houses and center).
 * @param {object} map
 * @param {object} town
 * @param {number} [limit=4]
 * @returns {Array<{x:number,y:number}>}
 */
function collectTownRoadAnchors(map, town, limit = 4) {
  const anchors = [];
  const seen = new Set();
  const pushAnchor = (pt) => {
    if (!pt) return;
    const idx = pt.y * map.width + pt.x;
    if (seen.has(idx)) return;
    seen.add(idx);
    anchors.push(pt);
  };

  if (town && Array.isArray(town.houses)) {
    for (let i = 0; i < town.houses.length && anchors.length < limit; i++) {
      const h = town.houses[i];
      if (!h) continue;
      pushAnchor(findDeterministicRoadAnchor(map, h.x, h.y, 1, 1, 2));
    }
  }

  if (anchors.length < limit && town && Number.isInteger(town.x) && Number.isInteger(town.y)) {
    pushAnchor(findDeterministicRoadAnchor(map, town.x, town.y, 1, 1, 4));
  }

  return anchors;
}

/**
 * Collect deterministic road anchors for completed (`stage === 3`) city buildings.
 * @param {object} map
 * @param {Array} cityBuildings
 * @returns {Array<{x:number,y:number}>}
 */
function collectCompletedBuildingAnchors(map, cityBuildings) {
  const anchors = [];
  const seen = new Set();
  if (!Array.isArray(cityBuildings)) return anchors;

  for (let i = 0; i < cityBuildings.length; i++) {
    const b = cityBuildings[i];
    if (!b || b.stage !== 3) continue;
    const ox = Number.isInteger(b.originX) ? b.originX : b.x;
    const oy = Number.isInteger(b.originY) ? b.originY : b.y;
    const pt = findDeterministicRoadAnchor(map, ox, oy, b.w || 1, b.h || 1, 3);
    if (!pt) continue;
    const idx = pt.y * map.width + pt.x;
    if (seen.has(idx)) continue;
    seen.add(idx);
    anchors.push(pt);
  }

  return anchors;
}

/**
 * Build a live per-tile car count buffer from `state.traffic.cars` (or `state.traffic.liveCars`).
 * Returns `null` when no live car positions are present so `findCongestionAwareRoute`
 * can fall back to `state.traffic.load` cleanly.
 * @param {object} state
 * @returns {Uint16Array|null}
 */
function buildLiveCarCounts(state) {
  const map = state && state.map;
  const tr = state && state.traffic;
  if (!map || !map.width || !map.height || !tr) return null;

  const N = map.width * map.height;
  const counts = new Uint16Array(N);
  let hasAny = false;

  if (Array.isArray(tr.cars) && tr.cars.length > 0) {
    for (let i = 0; i < tr.cars.length; i++) {
      const c = tr.cars[i];
      const idx = c && c.path && c.path[c.i];
      if (idx >= 0 && idx < N) {
        counts[idx] += 1;
        hasAny = true;
      }
    }
  } else if (tr.liveCars && tr.liveCars.length === N) {
    for (let i = 0; i < N; i++) {
      const v = tr.liveCars[i];
      if (v > 0) {
        counts[i] = v;
        hasAny = true;
      }
    }
  }

  return hasAny ? counts : null;
}

/**
 * Deterministically select up to `maxRequests` road origin->destination pairs across
 * `state.towns` and completed `state.cityBuildings`.
 * @param {object} state
 * @param {number} maxRequests
 * @returns {Array<{id:string,sx:number,sy:number,gx:number,gy:number}>}
 */
function selectPrefetchRequests(state, maxRequests) {
  const map = state && state.map;
  if (!map || !map.width || !map.height || maxRequests <= 0) return [];

  const towns = Array.isArray(state.towns) ? state.towns : [];
  const townAnchorLists = [];
  const primaryTownAnchors = [];

  for (let i = 0; i < towns.length; i++) {
    const list = collectTownRoadAnchors(map, towns[i], 4);
    if (list.length > 0) {
      townAnchorLists.push(list);
      primaryTownAnchors.push(list[0]);
    }
  }

  const buildingAnchors = collectCompletedBuildingAnchors(map, state.cityBuildings);

  const requests = [];
  const seenPairs = new Set();

  const tryAdd = (a, b) => {
    if (requests.length >= maxRequests) return false;
    if (!a || !b) return true;
    if (a.x === b.x && a.y === b.y) return true;
    const key = routeKey(a.x, a.y, b.x, b.y);
    if (seenPairs.has(key)) return true;
    seenPairs.add(key);
    requests.push({ id: key, sx: a.x, sy: a.y, gx: b.x, gy: b.y });
    return requests.length < maxRequests;
  };

  // 1. Town primary anchors -> completed city buildings (commute, shopping, services)
  for (let i = 0; i < primaryTownAnchors.length && requests.length < maxRequests; i++) {
    for (let j = 0; j < buildingAnchors.length && requests.length < maxRequests; j++) {
      tryAdd(primaryTownAnchors[i], buildingAnchors[j]);
    }
  }

  // 2. Inter-town pairs between primary town anchors
  for (let i = 0; i < primaryTownAnchors.length && requests.length < maxRequests; i++) {
    for (let j = 0; j < primaryTownAnchors.length && requests.length < maxRequests; j++) {
      if (i === j) continue;
      tryAdd(primaryTownAnchors[i], primaryTownAnchors[j]);
    }
  }

  // 3. Completed city building -> completed city building (freight & inter-facility)
  for (let i = 0; i < buildingAnchors.length && requests.length < maxRequests; i++) {
    for (let j = 0; j < buildingAnchors.length && requests.length < maxRequests; j++) {
      if (i === j) continue;
      tryAdd(buildingAnchors[i], buildingAnchors[j]);
    }
  }

  // 4. Intra-town and secondary house anchors -> buildings / other anchors
  for (let t = 0; t < townAnchorLists.length && requests.length < maxRequests; t++) {
    const list = townAnchorLists[t];
    for (let i = 0; i < list.length && requests.length < maxRequests; i++) {
      for (let j = 0; j < list.length && requests.length < maxRequests; j++) {
        if (i === j) continue;
        tryAdd(list[i], list[j]);
      }
      for (let b = 0; b < buildingAnchors.length && requests.length < maxRequests; b++) {
        tryAdd(list[i], buildingAnchors[b]);
      }
    }
  }

  return requests;
}

/**
 * Asynchronous multi-worker traffic route prefetcher and bounded TTL route cache.
 * Wraps a `SimWorkerPool` instance and dispatches congestion-aware road pathfinding
 * batches in parallel.
 */
export class AsyncTrafficRouter {
  /**
   * @param {import('./simPool.js').SimWorkerPool} pool
   * @param {{ttlTicks?:number,maxEntries?:number,routeOpts?:object}} [opts]
   */
  constructor(pool, opts = {}) {
    this._pool = pool;
    this._ttlTicks =
      typeof opts.ttlTicks === 'number' && Number.isFinite(opts.ttlTicks) && opts.ttlTicks >= 0
        ? Math.floor(opts.ttlTicks)
        : ROUTE_CACHE_TTL_TICKS;
    this._maxEntries =
      typeof opts.maxEntries === 'number' && Number.isFinite(opts.maxEntries) && opts.maxEntries >= 1
        ? Math.floor(opts.maxEntries)
        : MAX_CACHE_ENTRIES;
    this._routeOpts = opts.routeOpts || {};

    /** @type {Map<string, {path: Array<{x:number,y:number}>, tick: number}>} */
    this._cache = new Map();
    this._batchesRun = 0;
    this._cacheHits = 0;
    this._cacheMisses = 0;
    this._lastBatchMs = 0;
  }

  /**
   * Insert or refresh a route entry while enforcing the deterministic bounded capacity.
   * @param {string} key
   * @param {Array<{x:number,y:number}>} path
   * @param {number} tick
   */
  _setCacheEntry(key, path, tick) {
    if (this._cache.has(key)) {
      this._cache.delete(key);
    }
    this._cache.set(key, { path, tick });
    while (this._cache.size > this._maxEntries) {
      const oldestKey = this._cache.keys().next().value;
      this._cache.delete(oldestKey);
    }
  }

  /**
   * Look up a cached congestion-aware road route for `(sx, sy) -> (gx, gy)`.
   * Returns the cached `{ x, y }[]` path when present and fresh (`currentTick - entry.tick <= ttl`),
   * incrementing `cacheHits`; otherwise increments `cacheMisses` and returns `null`.
   *
   * @param {number} sx
   * @param {number} sy
   * @param {number} gx
   * @param {number} gy
   * @param {number} [currentTick=0]
   * @returns {Array<{x:number,y:number}>|null}
   */
  getCachedRoute(sx, sy, gx, gy, currentTick = 0) {
    const key = routeKey(sx, sy, gx, gy);
    const entry = this._cache.get(key);
    if (entry && (currentTick - entry.tick) <= this._ttlTicks) {
      this._cacheHits += 1;
      return entry.path;
    }
    if (entry) {
      this._cache.delete(key);
    }
    this._cacheMisses += 1;
    return null;
  }

  /**
   * Deterministically select up to `maxRequests` road origin->destination pairs across
   * `state.towns` and completed `state.cityBuildings`, build live `carCounts`, dispatch
   * them in a single parallel batch via `pool.routeBatchParallel`, and cache all solved
   * paths at `state.tick`.
   *
   * @param {object} state
   * @param {number} [maxRequests=24]
   * @returns {Promise<{requested:number,solved:number,durationMs:number}>}
   */
  async prefetchTownRoutes(state, maxRequests = 24) {
    const limit = typeof maxRequests === 'number' && Number.isFinite(maxRequests)
      ? Math.max(0, Math.floor(maxRequests))
      : 24;

    if (!this._pool || !state || !state.map || limit === 0) {
      return { requested: 0, solved: 0, durationMs: 0 };
    }

    const requests = selectPrefetchRequests(state, limit);
    if (requests.length === 0) {
      return { requested: 0, solved: 0, durationMs: 0 };
    }

    const t0 = nowMs();
    const carCounts = buildLiveCarCounts(state);
    const results = await this._pool.routeBatchParallel(state, requests, carCounts, this._routeOpts);
    const tick = typeof state.tick === 'number' && Number.isFinite(state.tick) ? state.tick : 0;

    let solved = 0;
    if (Array.isArray(results)) {
      for (let i = 0; i < results.length; i++) {
        const res = results[i];
        if (res && Array.isArray(res.path) && res.path.length > 0) {
          this._setCacheEntry(res.id, res.path, tick);
          solved += 1;
        }
      }
    }

    const durationMs = nowMs() - t0;
    this._batchesRun += 1;
    this._lastBatchMs = durationMs;

    return {
      requested: requests.length,
      solved,
      durationMs,
    };
  }

  /**
   * Return router batch and cache statistics.
   * @returns {{batchesRun:number,routesCached:number,cacheHits:number,cacheMisses:number,lastBatchMs:number}}
   */
  getStats() {
    return {
      batchesRun: this._batchesRun,
      routesCached: this._cache.size,
      cacheHits: this._cacheHits,
      cacheMisses: this._cacheMisses,
      lastBatchMs: this._lastBatchMs,
    };
  }

  /**
   * Clear all cached routes and reset all counters.
   */
  clear() {
    this._cache.clear();
    this._batchesRun = 0;
    this._cacheHits = 0;
    this._cacheMisses = 0;
    this._lastBatchMs = 0;
  }
}

/**
 * Convenience factory for creating an `AsyncTrafficRouter`.
 * @param {import('./simPool.js').SimWorkerPool} pool
 * @param {{ttlTicks?:number,maxEntries?:number,routeOpts?:object}} [opts]
 * @returns {AsyncTrafficRouter}
 */
export function createAsyncTrafficRouter(pool, opts = {}) {
  return new AsyncTrafficRouter(pool, opts);
}

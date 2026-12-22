/**
 * Derived, non-serialized route cache populated asynchronously by simulation workers
 * (`js/workers/simKernels.js` solveRouteBatch) and consumed in O(path.length) by
 * `js/simulation/transport/routing/routing.js`.
 *
 * Pure simulation module — no DOM, no Math.random, no worker/UI/renderer imports.
 * Uses a WeakMap keyed by `state` so save files and world-hash state stay untouched.
 */
import { connected, oneWayAllows } from '../build/network.js';
import { dirBetween } from '../../core/constants.js';
import { isTypedSignal } from '../signals/pathSignals.js';
import { tileOwnerId } from '../../core/owner.js';
import { isTurnAllowed } from '../road/laneControl.js';

const MAX_CACHE_ENTRIES = 512;

/** @type {WeakMap<object, {sig:number, map:Map<string, {path:Array<{x:number,y:number}>|null, tick:number}>, hits:number, misses:number}>} */
const _routeCache = new WeakMap();

function ensureBucket(state) {
  let b = _routeCache.get(state);
  if (!b) {
    b = { sig: 0, sigTick: -Infinity, map: new Map(), hits: 0, misses: 0 };
    _routeCache.set(state, b);
  }
  return b;
}

/**
 * Deterministic cache key for a single-layer pathfinding request.
 * @param {'road'|'rail'|'tram'} layer
 * @param {{x:number,y:number}} start
 * @param {Array<{x:number,y:number}>} goals
 * @param {{electric?:boolean, trk?:number}} [opts]
 * @returns {string}
 */
export function routeCacheKey(layer, start, goals, opts = {}) {
  let gStr = '';
  for (let i = 0; i < goals.length; i++) {
    if (i > 0) gStr += ';';
    gStr += `${goals[i].x},${goals[i].y}`;
  }
  const elec = opts.electric ? 1 : 0;
  const trk = opts.trk ? (opts.trk | 0) : 0;
  return `${layer}|${start.x},${start.y}|${elec}|${trk}|${gStr}`;
}

/**
 * Store a worker-computed route for `state` under navigation graph signature `navSig`.
 * Clears stale entries automatically whenever `navSig` changes.
 */
export function setCachedRoute(state, navSig, key, path, tick = state?.tick ?? 0) {
  if (!state || typeof state !== 'object' || !key) return;
  const b = ensureBucket(state);
  const t = Number.isFinite(tick) ? tick : 0;
  if (b.sig !== navSig) {
    // Reject stale worker commits from an older navigation graph signature
    if (b.sig !== 0 && t < b.sigTick) return;
    b.map.clear();
    b.sig = navSig;
    b.sigTick = t;
  } else {
    const existing = b.map.get(key);
    if (existing && existing.tick > t) return;
    if (t > b.sigTick) b.sigTick = t;
  }
  if (b.map.size >= MAX_CACHE_ENTRIES && !b.map.has(key)) {
    const oldest = b.map.keys().next().value;
    if (oldest !== undefined) b.map.delete(oldest);
  }
  b.map.set(key, { path: path ? path.map((p) => ({ x: p.x, y: p.y })) : null, tick: t });
}

/**
 * Invalidate cached routes if `navSig` differs from the stored signature.
 */
export function syncRouteCacheSig(state, navSig, tick = state?.tick ?? 0) {
  if (!state || typeof state !== 'object') return;
  const b = ensureBucket(state);
  const t = Number.isFinite(tick) ? tick : 0;
  if (b.sig !== navSig) {
    if (b.sig !== 0 && t < b.sigTick) return;
    b.map.clear();
    b.sig = navSig;
    b.sigTick = t;
  } else if (t > b.sigTick) {
    b.sigTick = t;
  }
}

/** True when `key` already exists in the cache for `navSig`. */
export function hasCachedRoute(state, navSig, key) {
  const b = _routeCache.get(state);
  return !!(b && b.sig === navSig && b.map.has(key));
}

/**
 * Validate a cached path against the live map in O(path.length) so bulldozed or modified
 * tiles can never produce an invalid route.
 */
function pathStillValid(map, layer, path, opts) {
  if (!path || !path.length) return false;
  const W = map.width, H = map.height, tiles = map.tiles;
  const electric = !!opts.electric && layer === 'rail';
  const trkReq = layer === 'rail' && opts.trk !== undefined ? (opts.trk | 0) : -1;
  const vehOwner = opts.vehicle ? (opts.vehicle.ownerId ?? null) : (opts.owner !== undefined ? (opts.owner ?? null) : undefined);
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    if (a.x < 0 || a.y < 0 || a.x >= W || a.y >= H) return false;
    if (b.x < 0 || b.y < 0 || b.x >= W || b.y >= H) return false;
    if (!connected(map, layer, a.x, a.y, b.x, b.y)) return false;
    const ta = tiles[a.y * W + a.x], tb = tiles[b.y * W + b.x];
    if (i > 0 && ta && ta.building && ta.building.type === 'depot') return false;
    if (layer === 'rail' && vehOwner !== undefined && tb && tb.rail && (tb.owner === 'company' || tb.owner === 'rival') && tileOwnerId(tb) !== vehOwner) return false;
    if (electric && (!tb || !tb.elec)) return false;
    if (trkReq >= 0 && ((tb && tb.trk) | 0) !== trkReq) return false;
    if (layer === 'rail' && tb && isTypedSignal(tb.signal) && tb.signal.dir !== dirBetween(a.x, a.y, b.x, b.y)) return false;
    if (layer === 'road' && ((ta && ta.oneWay) || (tb && tb.oneWay))) {
      if (!(oneWayAllows(ta, b.x - a.x, b.y - a.y) && oneWayAllows(tb, b.x - a.x, b.y - a.y))) return false;
    }
    if (layer === 'road' && ta && ta.turnRules && i > 0) {
      const prev = path[i - 1];
      const fromDir = dirBetween(a.x, a.y, prev.x, prev.y);
      const toDir = dirBetween(a.x, a.y, b.x, b.y);
      if (fromDir && toDir && !isTurnAllowed(ta, fromDir, toDir)) return false;
    }
  }
  return true;
}

/**
 * Look up a cached route for `state`. Returns a fresh path array on a valid hit, or `undefined` on miss.
 * Never returns cached `null` (unreachable) so newly built connections are always discovered immediately.
 */
export function getCachedRoute(state, layer, start, goals, opts = {}) {
  const b = _routeCache.get(state);
  if (!b || b.map.size === 0) return undefined;
  const key = routeCacheKey(layer, start, goals, opts);
  const entry = b.map.get(key);
  if (!entry || !entry.path) {
    b.misses += 1;
    return undefined;
  }
  if (!state.map || !pathStillValid(state.map, layer, entry.path, opts)) {
    b.map.delete(key);
    b.misses += 1;
    return undefined;
  }
  b.hits += 1;
  return entry.path.map((p) => ({ x: p.x, y: p.y }));
}

/** Return route-cache telemetry for `state` (used by the Parallel City Workers monitor). */
export function getRouteCacheStats(state) {
  const b = _routeCache.get(state);
  if (!b) return { sig: 0, size: 0, hits: 0, misses: 0, hitRate: 0 };
  const total = b.hits + b.misses;
  return {
    sig: b.sig,
    size: b.map.size,
    hits: b.hits,
    misses: b.misses,
    hitRate: total > 0 ? b.hits / total : 0,
  };
}

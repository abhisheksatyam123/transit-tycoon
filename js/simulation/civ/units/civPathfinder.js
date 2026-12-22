/**
 * Bounded 8-way A* pathfinder for Civ+RTS land, naval, and air units.
 * Pure simulation module: zero DOM, zero `performance.now`, zero UI/renderer imports,
 * zero imports from other simulation modules (cycle-free).
 */

import { smoothUnitPath } from './civSteering.js';
import { hasSplineBridgeAt } from '../../transport/spline/splineNet.js';

const PATH_CACHE_MAX = 256;
const DEFAULT_MAX_NODES = 160;
export const MAX_ASTAR_PATHS_PER_TICK = 48;
const SQRT2 = Math.SQRT2;

const DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

/**
 * Lazily attach a non-enumerable LRU path cache Map to `state`.
 * @param {object} state
 * @returns {Map<string, Array<{ x: number, y: number }>>}
 */
function ensurePathCache(state) {
  if (!(state._civPathCache instanceof Map)) {
    Object.defineProperty(state, '_civPathCache', {
      value: new Map(),
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  return state._civPathCache;
}

/**
 * Lazily attach a non-enumerable per-tick A* budget tracker `{ tick, used }` to `state`.
 * @param {object} state
 * @returns {{ tick: number, used: number }}
 */
function ensurePathBudget(state) {
  const curTick = Number.isFinite(state?.tick) ? state.tick : 0;
  if (!state._civPathBudget || typeof state._civPathBudget !== 'object') {
    Object.defineProperty(state, '_civPathBudget', {
      value: { tick: curTick, used: 0 },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  } else if (state._civPathBudget.tick !== curTick) {
    state._civPathBudget.tick = curTick;
    state._civPathBudget.used = 0;
  }
  return state._civPathBudget;
}

/**
 * Return pathfinding cache & per-tick A* budget diagnostics for `state`.
 * @param {object} state
 * @returns {{ cacheSize: number, budgetUsed: number, budgetLimit: number }}
 */
/**
 * Clear the cached Civ+RTS A* path table on `state` (call when bridges or
 * buildings change passability).
 * @param {object} state
 */
export function invalidateCivPathCache(state) {
  if (state?._civPathCache instanceof Map) {
    state._civPathCache.clear();
  }
}

export function getCivPathStats(state) {
  const cacheSize = state?._civPathCache instanceof Map ? state._civPathCache.size : 0;
  const curTick = Number.isFinite(state?.tick) ? state.tick : 0;
  const budget = state?._civPathBudget;
  const budgetUsed =
    budget && typeof budget === 'object' && budget.tick === curTick
      ? Math.max(0, Number(budget.used) || 0)
      : 0;
  return {
    cacheSize,
    budgetUsed,
    budgetLimit: MAX_ASTAR_PATHS_PER_TICK,
  };
}

/**
 * Octile distance heuristic for 8-way grid movement.
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @returns {number}
 */
function octile(ax, ay, bx, by) {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  return dx > dy ? dx + (SQRT2 - 1) * dy : dy + (SQRT2 - 1) * dx;
}

/**
 * Push a `(nodeIdx, fScore)` pair onto a binary min-heap.
 * @param {number[]} heapNodes
 * @param {number[]} heapF
 * @param {number} node
 * @param {number} f
 */
function heapPush(heapNodes, heapF, node, f) {
  let i = heapNodes.length;
  heapNodes.push(node);
  heapF.push(f);
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heapF[parent] <= f) break;
    heapNodes[i] = heapNodes[parent];
    heapF[i] = heapF[parent];
    i = parent;
  }
  heapNodes[i] = node;
  heapF[i] = f;
}

/**
 * Pop the minimum-f node index from a binary min-heap.
 * @param {number[]} heapNodes
 * @param {number[]} heapF
 * @returns {number}
 */
function heapPop(heapNodes, heapF) {
  const top = heapNodes[0];
  const lastNode = heapNodes.pop();
  const lastF = heapF.pop();
  const n = heapNodes.length;
  if (n > 0) {
    let i = 0;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;
      let smallestF = lastF;
      if (left < n && heapF[left] < smallestF) {
        smallest = left;
        smallestF = heapF[left];
      }
      if (right < n && heapF[right] < smallestF) {
        smallest = right;
      }
      if (smallest === i) break;
      heapNodes[i] = heapNodes[smallest];
      heapF[i] = heapF[smallest];
      i = smallest;
    }
    heapNodes[i] = lastNode;
    heapF[i] = lastF;
  }
  return top;
}

/**
 * Build a Set of blocked tile indices occupied by live Civ buildings,
 * excluding any building that contains the start or goal tile.
 * @param {object} state
 * @param {number} width
 * @param {number} height
 * @param {number} sx
 * @param {number} sy
 * @param {number} gx
 * @param {number} gy
 * @returns {Set<number>|null}
 */
function buildBlockedBuildingSet(state, width, height, sx, sy, gx, gy, moverFactionId = null) {
  const buildings = state.civBuildings;
  if (!Array.isArray(buildings) || buildings.length === 0) return null;

  let blocked = null;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    // A completed palisade gate is passable to units of its owning faction
    // (they slip through the gate tile); walls and enemy gates still block.
    if (
      b.typeId === 'palisade_gate' &&
      b.completed &&
      moverFactionId != null &&
      b.factionId === moverFactionId
    ) {
      continue;
    }
    const bx = Math.floor(Number(b.x) || 0);
    const by = Math.floor(Number(b.y) || 0);
    const bw = Math.max(1, Math.floor(Number(b.w) || 1));
    const bh = Math.max(1, Math.floor(Number(b.h) || 1));

    // Allow entering/exiting the building if start or goal lies inside it.
    if (
      (gx >= bx && gx < bx + bw && gy >= by && gy < by + bh) ||
      (sx >= bx && sx < bx + bw && sy >= by && sy < by + bh)
    ) {
      continue;
    }

    const minX = Math.max(0, bx);
    const maxX = Math.min(width - 1, bx + bw - 1);
    const minY = Math.max(0, by);
    const maxY = Math.min(height - 1, by + bh - 1);
    for (let ty = minY; ty <= maxY; ty++) {
      const row = ty * width;
      for (let tx = minX; tx <= maxX; tx++) {
        if (!blocked) blocked = new Set();
        blocked.add(row + tx);
      }
    }
  }
  return blocked;
}

/**
 * Simplify a grid waypoint list by dropping collinear intermediate steps.
 * @param {Array<{ x: number, y: number }>} pts
 * @returns {Array<{ x: number, y: number }>}
 */
function simplifyWaypoints(pts) {
  if (pts.length <= 2) return pts;
  const out = [pts[0]];
  let prevDx = Math.sign(pts[1].x - pts[0].x);
  let prevDy = Math.sign(pts[1].y - pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const dx = Math.sign(pts[i + 1].x - pts[i].x);
    const dy = Math.sign(pts[i + 1].y - pts[i].y);
    if (dx !== prevDx || dy !== prevDy) {
      out.push(pts[i]);
      prevDx = dx;
      prevDy = dy;
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Clone cached waypoints and attach the exact fractional destination.
 * @param {Array<{ x: number, y: number }>} cached
 * @param {number} x1
 * @param {number} y1
 * @returns {Array<{ x: number, y: number }>}
 */
function instantiatePath(cached, x1, y1) {
  const out = new Array(cached.length);
  for (let i = 0; i < cached.length; i++) {
    out[i] = { x: cached[i].x, y: cached[i].y };
  }
  if (out.length > 0) {
    out[out.length - 1] = { x: x1, y: y1 };
  } else {
    out.push({ x: x1, y: y1 });
  }
  return out;
}

/**
 * True when the pathfinder must be independent of its transient A* cache history.
 * The cache and per-tick budget are not saved (a loaded game, or a multiplayer peer
 * joining a snapshot, starts with an empty cache), so in the campaign and multiplayer
 * (both run the Stone Age scenario) a cached path must be exactly what a fresh search
 * gives and every call must consume the same budget. Battle Lab and the headless test
 * arenas opt out (`civRts.battleLab` / `_simArena`) so their recorded digests keep the
 * historical warm-cache behaviour.
 * @param {object} state
 * @returns {boolean}
 */
export function deterministicCivPaths(state) {
  return !!(state && state.history10k && state.history10k.enabled &&
    !(state.civRts && state.civRts.battleLab) && !state._simArena);
}

/**
 * Bounded 8-way A* search for the simplified tile-centre waypoint list.
 * @returns {{ found: boolean, simplified: Array<{x:number,y:number}> }}
 */
function searchSimplified(state, tiles, width, height, sx, sy, gx, gy, domain, moverFactionId, opts) {
  const isNaval = domain === 'naval';
  const maxNodes = Math.max(16, Math.floor(Number(opts.maxNodes) || DEFAULT_MAX_NODES));
  const blocked = buildBlockedBuildingSet(state, width, height, sx, sy, gx, gy, moverFactionId);

  const startIdx = sy * width + sx;
  const goalIdx = gy * width + gx;

  const isPassable = (tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;
    const idx = ty * width + tx;
    if (idx === goalIdx) return true;
    if (blocked && blocked.has(idx)) return false;
    const tile = tiles[idx];
    if (!tile) return false;
    const isWater = tile.terrain === 'water' || tile.isWater === true;
    if (isNaval) return isWater;
    return !isWater || hasSplineBridgeAt(state, tx + 0.5, ty + 0.5, 1.6);
  };

  const gScore = new Map();
  const cameFrom = new Map();
  const closed = new Set();
  const heapNodes = [];
  const heapF = [];

  gScore.set(startIdx, 0);
  heapPush(heapNodes, heapF, startIdx, octile(sx, sy, gx, gy));

  let expanded = 0;
  let found = false;

  while (heapNodes.length > 0 && expanded < maxNodes) {
    const current = heapPop(heapNodes, heapF);
    if (closed.has(current)) continue;
    if (current === goalIdx) {
      found = true;
      break;
    }
    closed.add(current);
    expanded++;

    const cx = current % width;
    const cy = (current - cx) / width;
    const curG = gScore.get(current);

    for (let d = 0; d < 8; d++) {
      const dir = DIRS[d];
      const nx = cx + dir[0];
      const ny = cy + dir[1];
      if (!isPassable(nx, ny)) continue;

      // Prevent diagonal corner-cutting across impassable orthogonal tiles.
      if (dir[0] !== 0 && dir[1] !== 0) {
        if (!isPassable(cx + dir[0], cy) || !isPassable(cx, cy + dir[1])) continue;
      }

      const nIdx = ny * width + nx;
      if (closed.has(nIdx)) continue;

      const tentativeG = curG + dir[2];
      const prevG = gScore.get(nIdx);
      if (prevG === undefined || tentativeG < prevG) {
        cameFrom.set(nIdx, current);
        gScore.set(nIdx, tentativeG);
        heapPush(heapNodes, heapF, nIdx, tentativeG + octile(nx, ny, gx, gy));
      }
    }
  }

  if (!found) return { found: false, simplified: [{ x: gx + 0.5, y: gy + 0.5 }] };
  const rev = [];
  let cur = goalIdx;
  while (cur !== undefined && cur !== startIdx) {
    const tx = cur % width;
    const ty = (cur - tx) / width;
    rev.push({ x: tx + 0.5, y: ty + 0.5 });
    cur = cameFrom.get(cur);
  }
  rev.reverse();
  return { found: true, simplified: simplifyWaypoints(rev) };
}

/**
 * Compute a waypoint list from `(x0, y0)` to `(x1, y1)` for a Civ+RTS unit.
 * Uses a fast bounded 8-way A* search with a per-state non-enumerable LRU cache (256 entries)
 * and falls back cleanly to `[{ x: x1, y: y1 }]` if unreachable within the node budget.
 *
 * @param {object} state
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {{ domain?: 'land'|'naval'|'air', maxNodes?: number }} [opts={}]
 * @returns {Array<{ x: number, y: number }>}
 */
export function findCivUnitPath(state, x0, y0, x1, y1, opts = {}) {
  const destX = Number.isFinite(x1) ? x1 : (Number.isFinite(x0) ? x0 : 0);
  const destY = Number.isFinite(y1) ? y1 : (Number.isFinite(y0) ? y0 : 0);

  if (!Number.isFinite(x0) || !Number.isFinite(y0)) {
    return [{ x: destX, y: destY }];
  }

  const domain = opts.domain || 'land';
  if (domain === 'air' || Math.hypot(destX - x0, destY - y0) <= 2.5) {
    return [{ x: destX, y: destY }];
  }

  const map = state?.map;
  const tiles = map?.tiles;
  const width = Number.isInteger(map?.width) ? map.width : 0;
  const height = Number.isInteger(map?.height) ? map.height : 0;
  if (!Array.isArray(tiles) || width <= 0 || height <= 0 || tiles.length < width * height) {
    return [{ x: destX, y: destY }];
  }

  const sx = Math.max(0, Math.min(width - 1, Math.floor(x0)));
  const sy = Math.max(0, Math.min(height - 1, Math.floor(y0)));
  const gx = Math.max(0, Math.min(width - 1, Math.floor(destX)));
  const gy = Math.max(0, Math.min(height - 1, Math.floor(destY)));

  if (sx === gx && sy === gy) {
    return [{ x: destX, y: destY }];
  }

  const moverFactionId = opts.factionId ?? null;
  const cache = ensurePathCache(state);
  const cacheKey = domain + ':' + moverFactionId + ':' + sx + ',' + sy + '->' + gx + ',' + gy;

  if (!deterministicCivPaths(state)) {
    // Battle Lab / test arenas: the original warm-cache behaviour (digest goldens). Never
    // use this path where a save or snapshot is reloaded mid-run.
    if (cache.has(cacheKey)) {
      const cached = cache.get(cacheKey);
      cache.delete(cacheKey);
      cache.set(cacheKey, cached);
      return instantiatePath(cached, destX, destY);
    }
    const budget = ensurePathBudget(state);
    if (!opts.ignoreBudget && budget.used >= MAX_ASTAR_PATHS_PER_TICK) {
      const deferredPath = [{ x: destX, y: destY }];
      deferredPath.deferred = true;
      return deferredPath;
    }
    if (!opts.ignoreBudget) budget.used++;
    const { found, simplified } = searchSimplified(state, tiles, width, height, sx, sy, gx, gy, domain, moverFactionId, opts);
    let templatePath;
    if (found) {
      const smoothed = smoothUnitPath(state, x0, y0, simplified, domain);
      templatePath = Array.isArray(smoothed) && smoothed.length > 0 ? smoothed : simplified;
      if (cache.size >= PATH_CACHE_MAX) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) cache.delete(oldestKey);
      }
      cache.set(cacheKey, templatePath);
    } else {
      templatePath = simplified;
    }
    return instantiatePath(templatePath, destX, destY);
  }

  // Campaign and multiplayer: every call consumes the same per-tick budget whether or not it
  // hits the cache, the cache holds the pre-smoothing tile waypoints, and smoothing is applied
  // fresh with this call's exact position. A cache hit is therefore identical to a fresh search
  // for the same inputs and tick, so an empty cache after load/snapshot gives identical results.
  const budget = ensurePathBudget(state);
  if (!opts.ignoreBudget && budget.used >= MAX_ASTAR_PATHS_PER_TICK) {
    const deferredPath = [{ x: destX, y: destY }];
    deferredPath.deferred = true;
    return deferredPath;
  }
  if (!opts.ignoreBudget) budget.used++;

  let simplified;
  if (cache.has(cacheKey)) {
    simplified = cache.get(cacheKey);
    cache.delete(cacheKey);
    cache.set(cacheKey, simplified);
  } else {
    const res = searchSimplified(state, tiles, width, height, sx, sy, gx, gy, domain, moverFactionId, opts);
    simplified = res.simplified;
    if (res.found) {
      if (cache.size >= PATH_CACHE_MAX) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) cache.delete(oldestKey);
      }
      cache.set(cacheKey, simplified);
    }
  }
  const smoothed = smoothUnitPath(state, x0, y0, simplified, domain);
  const templatePath = Array.isArray(smoothed) && smoothed.length > 0 ? smoothed : simplified;
  return instantiatePath(templatePath, destX, destY);
}

/**
 * Congestion-aware dynamic car routing (pure, deterministic simulation module).
 *
 * Computes per-tile traversal costs from road class, live congestion ratio, and
 * intersection traffic control, and runs deterministic A* over road tiles while
 * respecting one-way flags and optional turn-restriction callbacks.
 */
import { DIRS, OPPOSITE, dirBetween } from './constants.js';
import { inBounds } from './map.js';
import { oneWayAllows } from './network.js';
import { LANE_CAPACITY, HWY_LANE_CAPACITY, PATH_MAX_NODES } from '../config/traffic.js';

/** Optional zero-dependency external route cache lookup hook. */
let _externalRouteLookup = null;
let _externalRouteCacheHits = 0;
let _externalRouteCacheMisses = 0;

/**
 * Register an optional external route cache lookup function
 * `(sx, sy, gx, gy, tick) => Array<{x:number,y:number}> | null`,
 * or pass `null` to clear it and restore pure main-thread deterministic A*.
 *
 * @param {((sx:number, sy:number, gx:number, gy:number, tick:number) => Array<{x:number,y:number}>|null)|null} fn
 */
export function setExternalRouteCache(fn) {
  _externalRouteLookup = typeof fn === 'function' ? fn : null;
}

/**
 * Return hit/miss counters for the external route cache hook.
 * @returns {{hits:number, misses:number}}
 */
export function getExternalRouteCacheStats() {
  return {
    hits: _externalRouteCacheHits,
    misses: _externalRouteCacheMisses,
  };
}

/**
 * Reset external route cache hit/miss counters to zero.
 */
export function resetExternalRouteCacheStats() {
  _externalRouteCacheHits = 0;
  _externalRouteCacheMisses = 0;
}

/** Base movement costs by road class (lower = faster). */
const BASE_COST_HIGHWAY = 0.65;
const BASE_COST_ROUNDABOUT_HWY = 0.70;
const BASE_COST_ROUNDABOUT = 0.85;
const BASE_COST_ROAD = 1.0;

/** Minimum possible tile cost (used to keep the A* Manhattan heuristic admissible). */
const MIN_TILE_COST = BASE_COST_HIGHWAY;

/** Multiplier applied to (load / capacity)^2 congestion penalty. */
const CONGESTION_PENALTY_WEIGHT = 4.0;

/** Average intersection delay added to tile traversal cost by trafficControl mode. */
const CONTROL_DELAY = {
  lights: 0.75,
  priority_ns: 0.25,
  priority_ew: 0.25,
  stop: 0.4,
  roundabout: 0,
  none: 0,
};

/** Direction name to bitmask map for string-encoded roadOneWay values. */
const DIR_NAME_TO_BIT = { N: 1, E: 2, S: 4, W: 8 };

/** Read live car load for tile (x, y) from an Array, TypedArray, Map, plain object, or state.traffic.load. */
function readCarLoad(state, x, y, carCounts) {
  const map = state && state.map;
  if (!map) return 0;
  const idx = y * map.width + x;
  if (carCounts != null) {
    if (Array.isArray(carCounts) || ArrayBuffer.isView(carCounts)) {
      const v = carCounts[idx];
      return typeof v === 'number' && v > 0 ? v : 0;
    }
    if (carCounts instanceof Map) {
      const v = carCounts.has(idx) ? carCounts.get(idx) : carCounts.get(`${x},${y}`);
      return typeof v === 'number' && v > 0 ? v : 0;
    }
    if (typeof carCounts === 'object') {
      const v = carCounts[idx] !== undefined ? carCounts[idx] : carCounts[`${x},${y}`];
      return typeof v === 'number' && v > 0 ? v : 0;
    }
  }
  const loadArr = state.traffic && state.traffic.load;
  if (loadArr) {
    const v = loadArr[idx];
    return typeof v === 'number' && v > 0 ? v : 0;
  }
  return 0;
}

/** Per-tile road capacity matching traffic.js laneCapacity conventions. */
function tileRoadCapacity(tile) {
  const base = tile.highway === 1 ? HWY_LANE_CAPACITY : LANE_CAPACITY;
  return (tile.roundabout === 1 || tile.trafficControl === 'roundabout') ? base + 1 : base;
}

/**
 * Compute deterministic movement cost for traversing road tile (x, y).
 * Factors in base road speed (highway faster, roundabout slightly smoother, normal baseline),
 * live congestion ratio squared penalty `(load / capacity)^2`, and traffic-light average delay.
 *
 * @param {object} state game state containing `map` (and optional `traffic`)
 * @param {number} x tile x coordinate
 * @param {number} y tile y coordinate
 * @param {Array|TypedArray|Map|Object|null} [carCounts] optional live per-tile car counts
 * @returns {number} positive movement cost (`Infinity` if out of bounds or not a road tile)
 */
export function computeTileTrafficCost(state, x, y, carCounts = null) {
  const map = state && state.map;
  if (!map || !inBounds(map, x, y)) return Infinity;
  const tile = map.tiles[y * map.width + x];
  if (!tile || !tile.road) return Infinity;

  const isHighway = tile.highway === 1;
  const isRoundabout = tile.roundabout === 1 || tile.trafficControl === 'roundabout';
  let baseCost = BASE_COST_ROAD;
  if (isHighway && isRoundabout) baseCost = BASE_COST_ROUNDABOUT_HWY;
  else if (isHighway) baseCost = BASE_COST_HIGHWAY;
  else if (isRoundabout) baseCost = BASE_COST_ROUNDABOUT;

  const load = readCarLoad(state, x, y, carCounts);
  const capacity = tileRoadCapacity(tile);
  const ratio = capacity > 0 ? load / capacity : 0;
  const congestionPenalty = CONGESTION_PENALTY_WEIGHT * ratio * ratio;

  const controlDelay = tile.trafficControl ? (CONTROL_DELAY[tile.trafficControl] || 0) : 0;

  return baseCost + congestionPenalty + controlDelay;
}

/** Normalize a tile's `roadOneWay` field to an allowed outgoing bitmask (0 = unrestricted). */
function roadOneWayMask(tile) {
  const flag = tile && tile.roadOneWay;
  if (!flag) return 0;
  if (typeof flag === 'number') return flag & 15;
  if (typeof flag === 'string') return DIR_NAME_TO_BIT[flag] || 0;
  return 0;
}

/** Check whether moving from `fromTile` to `toTile` along direction `d` obeys `oneWay` and `roadOneWay`. */
function oneWayStepAllowed(fromTile, toTile, d) {
  if ((fromTile.oneWay || toTile.oneWay) && !(oneWayAllows(fromTile, d.dx, d.dy) && oneWayAllows(toTile, d.dx, d.dy))) {
    return false;
  }
  const outMask = roadOneWayMask(fromTile);
  if (outMask && !(outMask & d.bit)) return false;

  // Prevent entering a single-direction one-way tile head-on against its flow.
  const inMask = roadOneWayMask(toTile);
  if (inMask && (inMask & (inMask - 1)) === 0 && d.bit === OPPOSITE[inMask]) {
    return false;
  }
  return true;
}

/** Deterministic binary min-heap with tie-breaking by node id. */
class MinHeap {
  constructor() {
    this.items = [];
    this.keys = [];
  }
  get size() { return this.items.length; }
  push(item, key) {
    const a = this.items;
    const k = this.keys;
    let i = a.length;
    a.push(item);
    k.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] < key || (k[p] === key && a[p] <= item)) break;
      a[i] = a[p];
      k[i] = k[p];
      i = p;
    }
    a[i] = item;
    k[i] = key;
  }
  pop() {
    const a = this.items;
    const k = this.keys;
    const top = a[0];
    const lastItem = a.pop();
    const lastKey = k.pop();
    const n = a.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        let mk = lastKey;
        let mi = lastItem;
        if (l < n && (k[l] < mk || (k[l] === mk && a[l] < mi))) {
          m = l; mk = k[l]; mi = a[l];
        }
        if (r < n && (k[r] < mk || (k[r] === mk && a[r] < mi))) {
          m = r;
        }
        if (m === i) break;
        a[i] = a[m];
        k[i] = k[m];
        i = m;
      }
      a[i] = lastItem;
      k[i] = lastKey;
    }
    return top;
  }
}

/** Map direction bit (1,2,4,8) to compact slot (1..4); 0 = no incoming direction (start). */
const DIR_SLOT = { 0: 0, 1: 1, 2: 2, 4: 3, 8: 4 };
const SLOT_TO_BIT = [0, 1, 2, 4, 8];

/**
 * Deterministic congestion-aware A* pathfinder over road tiles.
 * Respects road bitmasks, `oneWay` / `roadOneWay` flags, and optional `opts.isTurnAllowed`.
 * When an external route cache hook is registered (and `opts.bypassCache !== true`),
 * valid cached paths are returned immediately without running main-thread A*.
 *
 * @param {object} state game state containing `map`
 * @param {number} sx start x
 * @param {number} sy start y
 * @param {number} gx goal x
 * @param {number} gy goal y
 * @param {Array|TypedArray|Map|Object|null} [carCounts] live per-tile car counts
 * @param {{maxNodes?:number, isTurnAllowed?:Function, turnPenalty?:number, bypassCache?:boolean}} [opts]
 * @returns {{x:number,y:number}[]|null} array of `{ x, y }` waypoints or `null` if unreachable
 */
export function findCongestionAwareRoute(state, sx, sy, gx, gy, carCounts = null, opts = {}) {
  const map = state && state.map;
  if (!map) return null;
  if (!inBounds(map, sx, sy) || !inBounds(map, gx, gy)) return null;

  const { width, height, tiles } = map;
  const startIdx = sy * width + sx;
  const goalIdx = gy * width + gx;
  if (!tiles[startIdx] || !tiles[startIdx].road) return null;
  if (!tiles[goalIdx] || !tiles[goalIdx].road) return null;
  if (startIdx === goalIdx) return [{ x: sx, y: sy }];

  if (_externalRouteLookup && opts?.bypassCache !== true) {
    const cached = _externalRouteLookup(sx, sy, gx, gy, state.tick);
    if (
      Array.isArray(cached) &&
      cached.length > 0 &&
      cached[0] &&
      cached[0].x === sx &&
      cached[0].y === sy &&
      cached[cached.length - 1] &&
      cached[cached.length - 1].x === gx &&
      cached[cached.length - 1].y === gy
    ) {
      _externalRouteCacheHits += 1;
      return cached.slice();
    }
    _externalRouteCacheMisses += 1;
  }

  const maxNodes = opts.maxNodes != null ? opts.maxNodes : (map.pathMaxNodes || PATH_MAX_NODES);
  const isTurnAllowed = typeof opts.isTurnAllowed === 'function' ? opts.isTurnAllowed : null;
  const turnPenalty = typeof opts.turnPenalty === 'number' ? opts.turnPenalty : 0.15;

  const useDirState = isTurnAllowed !== null;
  const stride = useDirState ? 5 : 1;
  const totalStates = width * height * stride;

  const gScore = new Float64Array(totalStates);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(totalStates);
  cameFrom.fill(-1);
  const closed = new Uint8Array(totalStates);

  const heuristic = (x, y) => (Math.abs(gx - x) + Math.abs(gy - y)) * MIN_TILE_COST;

  const startState = startIdx * stride;
  gScore[startState] = 0;

  const heap = new MinHeap();
  heap.push(startState, heuristic(sx, sy));

  let expanded = 0;
  while (heap.size > 0) {
    const curState = heap.pop();
    if (closed[curState]) continue;
    closed[curState] = 1;

    const curIdx = useDirState ? Math.floor(curState / 5) : curState;
    if (curIdx === goalIdx) {
      const path = [];
      let s = curState;
      while (s >= 0) {
        const idx = useDirState ? Math.floor(s / 5) : s;
        const x = idx % width;
        const y = (idx - x) / width;
        path.push({ x, y });
        s = cameFrom[s];
      }
      path.reverse();
      return path;
    }

    if (++expanded > maxNodes) break;

    const cx = curIdx % width;
    const cy = (curIdx - cx) / width;
    const tile = tiles[curIdx];
    const bits = tile.road;
    if (!bits) continue;

    // Determine incoming travel direction bit into curIdx (0 at start).
    let inDirBit = 0;
    if (useDirState) {
      inDirBit = SLOT_TO_BIT[curState % 5];
    } else if (cameFrom[curState] >= 0) {
      const prevIdx = cameFrom[curState];
      const px = prevIdx % width;
      const py = (prevIdx - px) / width;
      inDirBit = dirBetween(px, py, cx, cy);
    }

    for (let i = 0; i < 4; i++) {
      const d = DIRS[i];
      if (!(bits & d.bit)) continue;
      const nx = cx + d.dx;
      const ny = cy + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;

      const nextIdx = ny * width + nx;
      const nt = tiles[nextIdx];
      if (!nt || !(nt.road & OPPOSITE[d.bit])) continue;
      if (!oneWayStepAllowed(tile, nt, d)) continue;

      if (isTurnAllowed && inDirBit !== 0) {
        if (!isTurnAllowed(tile, inDirBit, d.bit, { x: cx, y: cy, nx, ny, state })) continue;
      }

      const nextState = useDirState ? nextIdx * 5 + DIR_SLOT[d.bit] : nextIdx;
      if (closed[nextState]) continue;

      let stepCost = computeTileTrafficCost(state, nx, ny, carCounts);
      if (inDirBit !== 0 && inDirBit !== d.bit) {
        stepCost += turnPenalty;
      }

      const tentativeG = gScore[curState] + stepCost;
      if (tentativeG < gScore[nextState]) {
        gScore[nextState] = tentativeG;
        cameFrom[nextState] = curState;
        heap.push(nextState, tentativeG + heuristic(nx, ny));
      }
    }
  }

  return null;
}

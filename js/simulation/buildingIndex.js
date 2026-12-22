/**
 * Spatial index over `state.civBuildings` for the per-unit lookups of the tick, replacing scans of every
 * building for every unit with the same results.
 *
 * Valid while no building is added to the list and none moves or changes size: the caller builds it at
 * the start of one pass (separation, combat) and hands it to the lookups of that pass. `hp`, `completed`
 * and `factionId` are read from the building at lookup time, so damage, destruction (a destroyed building
 * has `hp <= 0`, whether or not it is still listed) and capture during the pass need no invalidation.
 *
 * Pure simulation module (zero DOM, zero renderer imports).
 */

/** Cell edge in tiles. */
export const BUILDING_CELL_SIZE = 4;

/** Cell coordinates in `[MIN, MAX)` are gridded (tiles -256..2303, beyond any map). */
const MIN_CELL = -64;
const MAX_CELL = 576;
/** A building spanning more cells than this per axis is not gridded either. */
const MAX_CELL_SPAN = 16;
/** Slack around a building's cells, so rounding at a cell border cannot hide it. */
const EDGE_PAD = 1e-6;

/**
 * Cell `(cx, cy)` with `left <= cx < left + width`, `top <= cy < top + height` is
 * `c = (cx - left) * height + cy - top` and holds the indices (into `buildings`) `items[start[c] .. start[c + 1])`,
 * ascending. A building is listed in every cell touched by the square of side `max(w, h)` around its
 * centre, which covers both its footprint and the circle `distanceToBuilding` measures from.
 */
export function createBuildingIndex() {
  return {
    /** @type {object[]} Copy of the indexed list, so a later splice does not shift the listed indices. */
    buildings: [],
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    start: new Int32Array(1),
    items: new Int32Array(0),
    /** Indices of buildings outside the gridded range; every lookup checks them. @type {number[]} */
    far: [],
    /** Scratch: cell rectangle (x0, x1, y0, y1) of each building; x0 > x1 when not gridded. */
    spans: new Int32Array(0),
  };
}

/**
 * The building index of this game, rebuilt from the current `state.civBuildings`. Kept on `state`
 * (non-enumerable, so saves do not include it) only to reuse its buffers.
 * @param {object} state
 * @returns {ReturnType<typeof createBuildingIndex>}
 */
export function rebuildBuildingIndex(state) {
  if (!state._civBuildingIndex) {
    Object.defineProperty(state, '_civBuildingIndex', {
      value: createBuildingIndex(),
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  return buildBuildingIndex(state._civBuildingIndex, state.civBuildings);
}

/**
 * @param {ReturnType<typeof createBuildingIndex>} index
 * @param {object[]|undefined} buildings
 * @returns {ReturnType<typeof createBuildingIndex>}
 */
export function buildBuildingIndex(index, buildings) {
  const list = Array.isArray(buildings) ? buildings : [];
  const n = list.length;
  const snapshot = index.buildings;
  snapshot.length = n; // also drops references to buildings that are gone
  index.far.length = 0;
  if (index.spans.length < n * 4) index.spans = new Int32Array(n * 8);
  const { spans, far } = index;

  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < n; i++) {
    const b = snapshot[i] = list[i];
    spans[i * 4] = 1;
    spans[i * 4 + 1] = 0;
    if (!b) continue;
    const w = Number(b.w) || 1;
    const h = Number(b.h) || 1;
    const mx = (Number(b.x) || 0) + w * 0.5;
    const my = (Number(b.y) || 0) + h * 0.5;
    const r = Math.max(Math.abs(w), Math.abs(h)) * 0.5 + EDGE_PAD;
    const x0 = Math.floor((mx - r) / BUILDING_CELL_SIZE);
    const x1 = Math.floor((mx + r) / BUILDING_CELL_SIZE);
    const y0 = Math.floor((my - r) / BUILDING_CELL_SIZE);
    const y1 = Math.floor((my + r) / BUILDING_CELL_SIZE);
    // Written so that NaN and Infinity fail too.
    if (!(x0 >= MIN_CELL && x1 < MAX_CELL && y0 >= MIN_CELL && y1 < MAX_CELL && x1 - x0 < MAX_CELL_SPAN && y1 - y0 < MAX_CELL_SPAN)) {
      far.push(i);
      continue;
    }
    spans[i * 4] = x0;
    spans[i * 4 + 1] = x1;
    spans[i * 4 + 2] = y0;
    spans[i * 4 + 3] = y1;
    if (x0 < left) left = x0;
    if (x1 > right) right = x1;
    if (y0 < top) top = y0;
    if (y1 > bottom) bottom = y1;
  }

  const width = right >= left ? right - left + 1 : 0;
  const height = width ? bottom - top + 1 : 0;
  index.left = width ? left : 0;
  index.top = width ? top : 0;
  index.width = width;
  index.height = height;
  const cells = width * height;
  if (index.start.length < cells + 1) index.start = new Int32Array(cells + 1 + (cells >> 1));
  const start = index.start;
  start.fill(0, 0, cells + 1);

  // Count per cell, turn counts into end offsets, fill backwards so each cell keeps list order.
  for (let i = 0; i < n; i++) {
    for (let cx = spans[i * 4]; cx <= spans[i * 4 + 1]; cx++) {
      for (let cy = spans[i * 4 + 2]; cy <= spans[i * 4 + 3]; cy++) start[(cx - left) * height + cy - top]++;
    }
  }
  let end = 0;
  for (let c = 0; c < cells; c++) start[c] = end += start[c];
  start[cells] = end;
  if (index.items.length < end) index.items = new Int32Array(end * 2);
  const items = index.items;
  for (let i = n - 1; i >= 0; i--) {
    for (let cx = spans[i * 4]; cx <= spans[i * 4 + 1]; cx++) {
      for (let cy = spans[i * 4 + 2]; cy <= spans[i * 4 + 3]; cy++) items[--start[(cx - left) * height + cy - top]] = i;
    }
  }
  return index;
}

/** Point inside the axis-aligned footprint of `b`, edges included. */
export function pointInBuilding(x, y, b) {
  const bx = Number(b.x) || 0;
  const by = Number(b.y) || 0;
  const bw = Number(b.w) || 1;
  const bh = Number(b.h) || 1;
  return x >= bx && x <= bx + bw && y >= by && y <= by + bh;
}

/**
 * Whether `(x, y)` is inside the footprint of any building with `hp > 0`.
 * @param {ReturnType<typeof createBuildingIndex>} index
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function isPointInLiveBuilding(index, x, y) {
  const { buildings, far, items, start, height } = index;
  for (let i = 0; i < far.length; i++) {
    const b = buildings[far[i]];
    if (b && (Number(b.hp) || 0) > 0 && pointInBuilding(x, y, b)) return true;
  }
  const gx = Math.floor(x / BUILDING_CELL_SIZE) - index.left;
  const gy = Math.floor(y / BUILDING_CELL_SIZE) - index.top;
  if (!(gx >= 0 && gy >= 0 && gx < index.width && gy < height)) return false;
  const c = gx * height + gy;
  for (let j = start[c], end = start[c + 1]; j < end; j++) {
    const b = buildings[items[j]];
    if ((Number(b.hp) || 0) > 0 && pointInBuilding(x, y, b)) return true;
  }
  return false;
}

// Best candidate of the search in progress (module scratch, so a search allocates nothing).
const nearest = { building: null, distance: 0, order: -1 };

function consider(b, order, x, y, state, factionId, isHostile, distanceTo) {
  if (!b || (Number(b.hp) || 0) <= 0) return;
  if (!isHostile(state, factionId, b.factionId)) return;
  const d = distanceTo(x, y, b);
  // At equal distance the later list entry wins, as in a front-to-back `d <= best` scan.
  if (d < nearest.distance || (d === nearest.distance && order > nearest.order)) {
    nearest.building = b;
    nearest.distance = d;
    nearest.order = order;
  }
}

/**
 * The nearest building with `hp > 0`, of a faction `factionId` may attack, within `maxDist` of `(x, y)`;
 * at equal distance the one later in the list.
 * @param {ReturnType<typeof createBuildingIndex>} index Built from `state.civBuildings`; buildings may
 *   have been damaged, captured or removed since.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {number} maxDist
 * @param {number|string} factionId
 * @param {(state: object, a: number|string, b: number|string) => boolean} isHostile
 * @param {(x: number, y: number, b: object) => number} distanceTo Distance to the circle of radius
 *   `max(w, h) / 2` around the building's centre (or anything never smaller than that).
 * @returns {object|null}
 */
export function findNearestHostileBuilding(index, state, x, y, maxDist, factionId, isHostile, distanceTo) {
  const { buildings, far, items, start, left, top, width, height } = index;
  nearest.building = null;
  nearest.distance = maxDist;
  nearest.order = -1;

  // A building within `maxDist` has part of its square within `maxDist` of the point on both axes.
  const reach = maxDist + EDGE_PAD;
  let x0 = Math.floor((x - reach) / BUILDING_CELL_SIZE) - left;
  let x1 = Math.floor((x + reach) / BUILDING_CELL_SIZE) - left;
  let y0 = Math.floor((y - reach) / BUILDING_CELL_SIZE) - top;
  let y1 = Math.floor((y + reach) / BUILDING_CELL_SIZE) - top;
  if (x0 < 0) x0 = 0;
  if (y0 < 0) y0 = 0;
  if (x1 >= width) x1 = width - 1;
  if (y1 >= height) y1 = height - 1;
  const cells = x1 >= x0 && y1 >= y0 ? (x1 - x0 + 1) * (y1 - y0 + 1) : 0;

  // Reading the whole list is cheaper than a wide search over few buildings, and is the only correct
  // answer for non-finite arguments.
  if (cells >= buildings.length || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(maxDist)) {
    for (let i = 0; i < buildings.length; i++) consider(buildings[i], i, x, y, state, factionId, isHostile, distanceTo);
  } else {
    for (let i = 0; i < far.length; i++) consider(buildings[far[i]], far[i], x, y, state, factionId, isHostile, distanceTo);
    if (cells) {
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) {
          const c = cx * height + cy;
          for (let j = start[c], end = start[c + 1]; j < end; j++) {
            const i = items[j];
            consider(buildings[i], i, x, y, state, factionId, isHostile, distanceTo);
          }
        }
      }
    }
  }
  const best = nearest.building;
  nearest.building = null;
  return best;
}

/**
 * Tile indices (`ty * map.width + tx`) under buildings with `hp > 0`. The set of the previous call is
 * returned while every such building still has the same position and size, so callers must not change it.
 * @param {object} state
 * @returns {Set<number>}
 */
export function buildingTileSet(state) {
  const m = state.map;
  const bs = state.civBuildings;
  if (!m || !Array.isArray(bs)) return new Set();
  let cache = state._civBuildingTiles;
  if (!cache) {
    cache = { mapWidth: 0, footprints: [], set: null };
    Object.defineProperty(state, '_civBuildingTiles', { value: cache, writable: true, configurable: true, enumerable: false });
  }
  const prev = cache.footprints;
  let same = cache.set !== null && cache.mapWidth === m.width;
  let p = 0;
  for (let i = 0; same && i < bs.length; i++) {
    const b = bs[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    same = prev[p] === b.x && prev[p + 1] === b.y && prev[p + 2] === b.w && prev[p + 3] === b.h;
    p += 4;
  }
  if (same && p === prev.length) return cache.set;

  const set = new Set();
  prev.length = 0;
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    const w = Math.max(1, Math.floor(Number(b.w) || 1));
    const h = Math.max(1, Math.floor(Number(b.h) || 1));
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) set.add((b.y + dy) * m.width + (b.x + dx));
    prev.push(b.x, b.y, b.w, b.h);
  }
  cache.mapWidth = m.width;
  cache.set = set;
  return set;
}

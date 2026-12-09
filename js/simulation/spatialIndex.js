/**
 * Pure, deterministic 16x16 tile chunk spatial index for fast rectangular and radial queries.
 * Zero DOM, zero Math.random, zero external imports.
 *
 * Guarantees deduplicated, deterministic ascending-ID output order across multi-tile footprints
 * and chunk boundaries. Derived/transient structure (never serialized into game state).
 */

/** Tile edge length of each square spatial chunk (16x16 tiles). */
export const CHUNK_SIZE = 16;

const CHUNK_SHIFT = 4; // log2(16)
const MAX_STAMP = 0x7fffffff;

/**
 * Deterministic ascending comparator for entity IDs.
 * Numeric IDs compare numerically; non-numeric IDs compare lexicographically.
 *
 * @param {number|string} a
 * @param {number|string} b
 * @returns {number}
 */
function compareIds(a, b) {
  if (a === b) return 0;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : (sa > sb ? 1 : 0);
}

function nextStamp(idx) {
  if (idx._queryStamp >= MAX_STAMP) {
    idx._queryStamp = 1;
    for (const entry of idx.entities.values()) entry._stamp = 0;
    return 1;
  }
  return ++idx._queryStamp;
}

/**
 * Create an empty 16x16 chunk spatial index covering `[0, width) x [0, height)`.
 *
 * @param {number} width map width in tiles
 * @param {number} height map height in tiles
 * @returns {{
 *   width: number,
 *   height: number,
 *   chunkSize: number,
 *   chunksX: number,
 *   chunksY: number,
 *   chunks: Array<Array<object>|null>,
 *   entities: Map<number|string, object>,
 *   _queryStamp: number
 * }}
 */
export function createSpatialIndex(width, height) {
  const w = Math.max(0, Math.floor(Number(width) || 0));
  const h = Math.max(0, Math.floor(Number(height) || 0));
  const chunksX = w > 0 ? Math.ceil(w / CHUNK_SIZE) : 0;
  const chunksY = h > 0 ? Math.ceil(h / CHUNK_SIZE) : 0;
  return {
    width: w,
    height: h,
    chunkSize: CHUNK_SIZE,
    chunksX,
    chunksY,
    chunks: new Array(chunksX * chunksY).fill(null),
    entities: new Map(),
    _queryStamp: 0,
  };
}

/**
 * Insert (or update) an entity with axis-aligned tile footprint `[x, x + w - 1] x [y, y + h - 1]`.
 * Re-inserting an existing `id` atomically removes its previous footprint first.
 *
 * @param {object} idx spatial index created by `createSpatialIndex`
 * @param {number|string} id unique entity identifier
 * @param {number} x origin tile x
 * @param {number} y origin tile y
 * @param {number} [w=1] footprint width in tiles
 * @param {number} [h=1] footprint height in tiles
 * @returns {boolean} true if inserted into at least one chunk
 */
export function insertEntity(idx, id, x, y, w = 1, h = 1) {
  if (!idx || id == null || idx.chunksX === 0 || idx.chunksY === 0) return false;
  const x0 = Math.floor(Number(x));
  const y0 = Math.floor(Number(y));
  if (!Number.isFinite(x0) || !Number.isFinite(y0)) return false;

  const bw = Math.max(1, Math.floor(Number(w) || 1));
  const bh = Math.max(1, Math.floor(Number(h) || 1));
  const x1 = x0 + bw - 1;
  const y1 = y0 + bh - 1;

  if (idx.entities.has(id)) removeEntity(idx, id);

  let cx0 = x0 >> CHUNK_SHIFT;
  let cx1 = x1 >> CHUNK_SHIFT;
  let cy0 = y0 >> CHUNK_SHIFT;
  let cy1 = y1 >> CHUNK_SHIFT;

  if (cx1 < 0 || cy1 < 0 || cx0 >= idx.chunksX || cy0 >= idx.chunksY) {
    return false;
  }

  if (cx0 < 0) cx0 = 0;
  if (cy0 < 0) cy0 = 0;
  if (cx1 >= idx.chunksX) cx1 = idx.chunksX - 1;
  if (cy1 >= idx.chunksY) cy1 = idx.chunksY - 1;

  const entry = { id, x0, y0, x1, y1, cx0, cy0, cx1, cy1, _stamp: 0 };
  idx.entities.set(id, entry);

  const chunks = idx.chunks;
  const chunksX = idx.chunksX;
  for (let cy = cy0; cy <= cy1; cy++) {
    const rowOffset = cy * chunksX;
    for (let cx = cx0; cx <= cx1; cx++) {
      const ci = rowOffset + cx;
      let bucket = chunks[ci];
      if (bucket === null) {
        bucket = [entry];
        chunks[ci] = bucket;
      } else {
        bucket.push(entry);
      }
    }
  }
  return true;
}

/**
 * Remove an entity by `id` from all chunks it occupies.
 *
 * @param {object} idx spatial index
 * @param {number|string} id entity identifier
 * @returns {boolean} true if the entity existed and was removed
 */
export function removeEntity(idx, id) {
  if (!idx || !idx.entities) return false;
  const entry = idx.entities.get(id);
  if (!entry) return false;
  idx.entities.delete(id);

  const chunks = idx.chunks;
  const chunksX = idx.chunksX;
  for (let cy = entry.cy0; cy <= entry.cy1; cy++) {
    const rowOffset = cy * chunksX;
    for (let cx = entry.cx0; cx <= entry.cx1; cx++) {
      const ci = rowOffset + cx;
      const bucket = chunks[ci];
      if (!bucket) continue;
      const pos = bucket.indexOf(entry);
      if (pos !== -1) {
        const last = bucket.length - 1;
        if (pos !== last) bucket[pos] = bucket[last];
        bucket.pop();
        if (bucket.length === 0) chunks[ci] = null;
      }
    }
  }
  return true;
}

/**
 * Query all entities whose footprint overlaps the inclusive tile rectangle `[x0..x1] x [y0..y1]`.
 * Coordinates may be passed in any order; output is deduplicated and sorted by ascending ID.
 *
 * @param {object} idx spatial index
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {Array<number|string>}
 */
export function queryRect(idx, x0, y0, x1, y1) {
  if (!idx || idx.chunksX === 0 || idx.chunksY === 0 || idx.entities.size === 0) return [];
  const nx0 = Number(x0);
  const ny0 = Number(y0);
  const nx1 = Number(x1);
  const ny1 = Number(y1);
  if (!Number.isFinite(nx0) || !Number.isFinite(ny0) || !Number.isFinite(nx1) || !Number.isFinite(ny1)) {
    return [];
  }

  const minX = nx0 <= nx1 ? nx0 : nx1;
  const maxX = nx0 <= nx1 ? nx1 : nx0;
  const minY = ny0 <= ny1 ? ny0 : ny1;
  const maxY = ny0 <= ny1 ? ny1 : ny0;

  let cx0 = Math.floor(minX) >> CHUNK_SHIFT;
  let cx1 = Math.floor(maxX) >> CHUNK_SHIFT;
  let cy0 = Math.floor(minY) >> CHUNK_SHIFT;
  let cy1 = Math.floor(maxY) >> CHUNK_SHIFT;

  if (cx1 < 0 || cy1 < 0 || cx0 >= idx.chunksX || cy0 >= idx.chunksY) return [];
  if (cx0 < 0) cx0 = 0;
  if (cy0 < 0) cy0 = 0;
  if (cx1 >= idx.chunksX) cx1 = idx.chunksX - 1;
  if (cy1 >= idx.chunksY) cy1 = idx.chunksY - 1;

  const out = [];
  const chunks = idx.chunks;
  const chunksX = idx.chunksX;

  if (cx0 === cx1 && cy0 === cy1) {
    const bucket = chunks[cy0 * chunksX + cx0];
    if (!bucket) return out;
    for (let i = 0; i < bucket.length; i++) {
      const e = bucket[i];
      if (e.x1 >= minX && e.x0 <= maxX && e.y1 >= minY && e.y0 <= maxY) {
        out.push(e.id);
      }
    }
  } else {
    const stamp = nextStamp(idx);
    for (let cy = cy0; cy <= cy1; cy++) {
      const rowOffset = cy * chunksX;
      for (let cx = cx0; cx <= cx1; cx++) {
        const bucket = chunks[rowOffset + cx];
        if (bucket === null) continue;
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          if (e._stamp === stamp) continue;
          e._stamp = stamp;
          if (e.x1 >= minX && e.x0 <= maxX && e.y1 >= minY && e.y0 <= maxY) {
            out.push(e.id);
          }
        }
      }
    }
  }

  if (out.length > 1) out.sort(compareIds);
  return out;
}

/**
 * Query all entities whose footprint lies within Euclidean distance `<= radius` of `(cx, cy)`.
 * For multi-tile footprints, distance is measured to the closest point on `[x0, x1] x [y0, y1]`.
 * Output is deduplicated and sorted by ascending ID.
 *
 * @param {object} idx spatial index
 * @param {number} cx center x
 * @param {number} cy center y
 * @param {number} radius non-negative Euclidean radius in tiles
 * @returns {Array<number|string>}
 */
export function queryRadius(idx, cx, cy, radius) {
  if (!idx || idx.chunksX === 0 || idx.chunksY === 0 || idx.entities.size === 0) return [];
  const ncx = Number(cx);
  const ncy = Number(cy);
  const r = Number(radius);
  if (!Number.isFinite(ncx) || !Number.isFinite(ncy) || !Number.isFinite(r) || r < 0) {
    return [];
  }

  const r2 = r * r;
  let cx0 = Math.floor(ncx - r) >> CHUNK_SHIFT;
  let cx1 = Math.ceil(ncx + r) >> CHUNK_SHIFT;
  let cy0 = Math.floor(ncy - r) >> CHUNK_SHIFT;
  let cy1 = Math.ceil(ncy + r) >> CHUNK_SHIFT;

  if (cx1 < 0 || cy1 < 0 || cx0 >= idx.chunksX || cy0 >= idx.chunksY) return [];
  if (cx0 < 0) cx0 = 0;
  if (cy0 < 0) cy0 = 0;
  if (cx1 >= idx.chunksX) cx1 = idx.chunksX - 1;
  if (cy1 >= idx.chunksY) cy1 = idx.chunksY - 1;

  const out = [];
  const chunks = idx.chunks;
  const chunksX = idx.chunksX;

  if (cx0 === cx1 && cy0 === cy1) {
    const bucket = chunks[cy0 * chunksX + cx0];
    if (!bucket) return out;
    for (let i = 0; i < bucket.length; i++) {
      const e = bucket[i];
      const nearX = ncx < e.x0 ? e.x0 : (ncx > e.x1 ? e.x1 : ncx);
      const nearY = ncy < e.y0 ? e.y0 : (ncy > e.y1 ? e.y1 : ncy);
      const dx = ncx - nearX;
      const dy = ncy - nearY;
      if (dx * dx + dy * dy <= r2) out.push(e.id);
    }
  } else {
    const stamp = nextStamp(idx);
    for (let cyi = cy0; cyi <= cy1; cyi++) {
      const rowOffset = cyi * chunksX;
      for (let cxi = cx0; cxi <= cx1; cxi++) {
        const bucket = chunks[rowOffset + cxi];
        if (bucket === null) continue;
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          if (e._stamp === stamp) continue;
          e._stamp = stamp;
          const nearX = ncx < e.x0 ? e.x0 : (ncx > e.x1 ? e.x1 : ncx);
          const nearY = ncy < e.y0 ? e.y0 : (ncy > e.y1 ? e.y1 : ncy);
          const dx = ncx - nearX;
          const dy = ncy - nearY;
          if (dx * dx + dy * dy <= r2) out.push(e.id);
        }
      }
    }
  }

  if (out.length > 1) out.sort(compareIds);
  return out;
}

/**
 * Build a fresh 16x16 spatial index populated from a list of buildings on `map`.
 * Supports `{ id, originX, originY, w, h }`, `{ id, x, y, w, h }`, or `{ id, tiles }`.
 *
 * @param {{width:number,height:number}|null} map
 * @param {Array<object>|null} buildings
 * @returns {object} spatial index
 */
export function rebuildBuildingIndex(map, buildings) {
  const width = map && typeof map.width === 'number' ? map.width : 0;
  const height = map && typeof map.height === 'number' ? map.height : 0;
  const idx = createSpatialIndex(width, height);
  if (!Array.isArray(buildings) || buildings.length === 0) return idx;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.id == null) continue;
    let x;
    let y;
    let w = typeof b.w === 'number' && b.w > 0 ? b.w : 1;
    let h = typeof b.h === 'number' && b.h > 0 ? b.h : 1;

    if (typeof b.originX === 'number' && typeof b.originY === 'number') {
      x = b.originX;
      y = b.originY;
    } else if (typeof b.x === 'number' && typeof b.y === 'number') {
      x = b.x;
      y = b.y;
    } else if (Array.isArray(b.tiles) && b.tiles.length > 0) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let j = 0; j < b.tiles.length; j++) {
        const t = b.tiles[j];
        if (!t || typeof t.x !== 'number' || typeof t.y !== 'number') continue;
        if (t.x < minX) minX = t.x;
        if (t.y < minY) minY = t.y;
        if (t.x > maxX) maxX = t.x;
        if (t.y > maxY) maxY = t.y;
      }
      if (!Number.isFinite(minX)) continue;
      x = minX;
      y = minY;
      w = maxX - minX + 1;
      h = maxY - minY + 1;
    } else {
      continue;
    }

    insertEntity(idx, b.id, x, y, w, h);
  }
  return idx;
}

/**
 * Build a fresh 16x16 spatial index populated from `state.cityBuildings`.
 * Uses `state.map` dimensions when available and expands to cover any building coordinates
 * outside or without a map. Derived/transient structure (never mutates `state`).
 *
 * @param {object|null} state game state
 * @returns {object} spatial index
 */
/** Non-mutating WeakMap cache for `buildCityBuildingIndex(state)` keyed by `state` + lightweight signature. */
const _cityBuildingIndexCache = new WeakMap();

export function buildCityBuildingIndex(state) {
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const mapW = state && state.map && typeof state.map.width === 'number' ? state.map.width : 0;
  const mapH = state && state.map && typeof state.map.height === 'number' ? state.map.height : 0;
  const len = buildings.length;

  let width = mapW;
  let height = mapH;
  let stageSum = 0;
  let idHash = 0;
  let lastId = null;

  for (let i = 0; i < len; i++) {
    const b = buildings[i];
    if (!b || b.id == null) continue;
    stageSum += (b.stage | 0);
    lastId = b.id;
    const x = typeof b.originX === 'number' ? b.originX : (typeof b.x === 'number' ? b.x : null);
    const y = typeof b.originY === 'number' ? b.originY : (typeof b.y === 'number' ? b.y : null);
    const nid = typeof b.id === 'number' ? b.id : (i + 1);
    idHash = (Math.imul(idHash ^ (nid | 0), 16777619) ^ (((x || 0) << 12) ^ (y || 0))) >>> 0;
    if (x !== null && y !== null) {
      const w = typeof b.w === 'number' && b.w > 0 ? b.w : 1;
      const h = typeof b.h === 'number' && b.h > 0 ? b.h : 1;
      if (x + w > width) width = x + w;
      if (y + h > height) height = y + h;
    } else if (Array.isArray(b.tiles)) {
      for (let j = 0; j < b.tiles.length; j++) {
        const t = b.tiles[j];
        if (!t) continue;
        if (typeof t.x === 'number' && t.x + 1 > width) width = t.x + 1;
        if (typeof t.y === 'number' && t.y + 1 > height) height = t.y + 1;
      }
    }
  }

  if (state && typeof state === 'object') {
    const cached = _cityBuildingIndexCache.get(state);
    if (
      cached &&
      cached.len === len &&
      cached.mapW === mapW &&
      cached.mapH === mapH &&
      cached.stageSum === stageSum &&
      cached.lastId === lastId &&
      cached.idHash === idHash
    ) {
      return cached.idx;
    }
  }

  const idx = rebuildBuildingIndex({ width, height }, buildings);
  if (state && typeof state === 'object') {
    _cityBuildingIndexCache.set(state, { len, mapW, mapH, stageSum, lastId, idHash, idx });
  }
  return idx;
}

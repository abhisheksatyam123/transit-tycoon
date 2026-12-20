/**
 * Spatial hash grid for fast radius and rectangle queries over active Civ+RTS units.
 *
 * Pure simulation module (zero DOM, zero renderer imports).
 */

export const CELL_SIZE = 8;

/** Max |cell coord| accepted by the numeric fast path: |c|*2^32 + c stays within Number.MAX_SAFE_INTEGER. */
const CELL_KEY_LIMIT = 2097151; // 2^21 - 1
const CELL_KEY_STRIDE = 4294967296; // 2^32, > 2 * CELL_KEY_LIMIT so the numeric key is collision-free

/**
 * Compute a deterministic bucket key for integer grid cell coordinates (cx, cy).
 * Uses an exact integer key for the normal bounded map-coordinate range to avoid
 * per-probe string allocation; falls back to the original string form for huge,
 * non-integer or non-finite coordinates so arbitrary callers keep exact behavior.
 * @param {number} cx
 * @param {number} cy
 * @returns {number|string}
 */
export function cellKey(cx, cy) {
  if (
    cx >= -CELL_KEY_LIMIT && cx <= CELL_KEY_LIMIT &&
    cy >= -CELL_KEY_LIMIT && cy <= CELL_KEY_LIMIT &&
    (cx | 0) === cx && (cy | 0) === cy
  ) {
    return cx * CELL_KEY_STRIDE + cy;
  }
  return `${cx},${cy}`;
}

/**
 * Create an empty spatial hash table with default cell size 8.
 * @returns {{ cellSize: number, buckets: Map<string, object[]> }}
 */
export function createCivSpatialHash() {
  return {
    cellSize: CELL_SIZE,
    buckets: new Map(),
  };
}

/**
 * Clear and repopulate a spatial hash from a list of units.
 * Only alive, non-riding units outside buildings are indexed.
 * @param {{ cellSize: number, buckets: Map<string, object[]> }} hash
 * @param {object[]} units
 * @returns {{ cellSize: number, buckets: Map<string, object[]> }}
 */
export function rebuildCivSpatialHash(hash, units) {
  if (!hash || !(hash.buckets instanceof Map)) return hash;
  hash.buckets.clear();
  if (!Array.isArray(units) || units.length === 0) return hash;

  const cs = Number(hash.cellSize) > 0 ? Number(hash.cellSize) : CELL_SIZE;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (!unit) continue;
    if (unit.action === 'dead' || unit.action === 'riding' || unit.insideBuildingId || (Number(unit.hp) || 0) <= 0 || unit.embarkedIn != null) {
      continue;
    }
    if (!Number.isFinite(unit.x) || !Number.isFinite(unit.y)) continue;

    const cx = Math.floor(unit.x / cs);
    const cy = Math.floor(unit.y / cs);
    const key = cellKey(cx, cy);
    let bucket = hash.buckets.get(key);
    if (!bucket) {
      bucket = [];
      hash.buckets.set(key, bucket);
    }
    bucket.push(unit);
  }
  return hash;
}

/**
 * Return all units within Euclidean distance `radius` of `(x, y)` matching `predicate`.
 * @param {{ cellSize: number, buckets: Map<string, object[]> }} hash
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {(unit: object) => boolean} [predicate]
 * @returns {object[]}
 */
export function queryUnitsInRadius(hash, x, y, radius, predicate) {
  const results = [];
  if (!hash || !(hash.buckets instanceof Map)) return results;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radius) || radius < 0) {
    return results;
  }

  const cs = Number(hash.cellSize) > 0 ? Number(hash.cellSize) : CELL_SIZE;
  const r2 = radius * radius;
  const minCx = Math.floor((x - radius) / cs);
  const maxCx = Math.floor((x + radius) / cs);
  const minCy = Math.floor((y - radius) / cs);
  const maxCy = Math.floor((y + radius) / cs);

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cy = minCy; cy <= maxCy; cy++) {
      const bucket = hash.buckets.get(cellKey(cx, cy));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const u = bucket[i];
        const dx = u.x - x;
        const dy = u.y - y;
        if (dx * dx + dy * dy <= r2) {
          if (!predicate || predicate(u)) {
            results.push(u);
          }
        }
      }
    }
  }
  return results;
}

/**
 * Return all units inside the axis-aligned world tile rectangle [minX..maxX, minY..maxY]
 * matching `predicate` (used for RTS marquee box selection).
 * @param {{ cellSize: number, buckets: Map<string, object[]> }} hash
 * @param {number} minX
 * @param {number} minY
 * @param {number} maxX
 * @param {number} maxY
 * @param {(unit: object) => boolean} [predicate]
 * @returns {object[]}
 */
export function queryUnitsInRect(hash, minX, minY, maxX, maxY, predicate) {
  const results = [];
  if (!hash || !(hash.buckets instanceof Map)) return results;
  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY)
  ) {
    return results;
  }

  const x0 = Math.min(minX, maxX);
  const x1 = Math.max(minX, maxX);
  const y0 = Math.min(minY, maxY);
  const y1 = Math.max(minY, maxY);

  const cs = Number(hash.cellSize) > 0 ? Number(hash.cellSize) : CELL_SIZE;
  const minCx = Math.floor(x0 / cs);
  const maxCx = Math.floor(x1 / cs);
  const minCy = Math.floor(y0 / cs);
  const maxCy = Math.floor(y1 / cs);

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cy = minCy; cy <= maxCy; cy++) {
      const bucket = hash.buckets.get(cellKey(cx, cy));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const u = bucket[i];
        if (u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1) {
          if (!predicate || predicate(u)) {
            results.push(u);
          }
        }
      }
    }
  }
  return results;
}

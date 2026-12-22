/**
 * Water tests for the per-unit hot paths of the tick (separation, land-unit water guard).
 *
 * Pure simulation module (zero DOM, zero renderer imports).
 */

/** Whether a map tile is water. */
export function isWetTileValue(t) {
  if (t.isWater) return true;
  const terrain = t.terrain;
  return terrain === 'water' || terrain === 'river' || terrain === 'deep_water' || terrain === 'ocean' || terrain === 'sea' || terrain === 'canal';
}

/**
 * True when the floor tile and the drawn (rounded) tile of `(x, y)` are both on the map and dry. A land
 * unit there is left alone by the water guard, whatever its domain or surroundings. False means "not
 * decided here", not "wet".
 * @param {{ width: number, height: number, tiles: object[] }} map
 */
export function isDryFooting(map, x, y) {
  const w = map.width;
  const h = map.height;
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const rx = Math.round(x);
  const ry = Math.round(y);
  // floor <= round, so these bounds cover both tiles; NaN fails every comparison.
  if (!(fx >= 0 && fy >= 0 && rx < w && ry < h)) return false;
  const tiles = map.tiles;
  const floorTile = tiles[fy * w + fx];
  if (!floorTile || isWetTileValue(floorTile)) return false;
  if (rx === fx && ry === fy) return true;
  const drawnTile = tiles[ry * w + rx];
  return Boolean(drawnTile) && !isWetTileValue(drawnTile);
}

export const TILE_DRY = 1;
export const TILE_WET = 2;
export const TILE_MISSING = 3;

/**
 * Per-tile water classes, filled on first use. Only valid while no tile changes: call `resetTileCache`
 * at the start of each pass that reads it.
 */
export function createTileCache() {
  return { classes: new Uint8Array(0), tiles: null, width: 0, height: 0 };
}

/**
 * Forget every class and bind the cache to `map`. `width` is 0 when the map cannot be cached.
 * @returns {ReturnType<typeof createTileCache>}
 */
export function resetTileCache(cache, map) {
  const width = map && Array.isArray(map.tiles) ? Number(map.width) || 0 : 0;
  const height = width ? Number(map.height) || 0 : 0;
  const ok = width > 0 && height > 0 && Number.isInteger(width) && Number.isInteger(height);
  cache.tiles = ok ? map.tiles : null;
  cache.width = ok ? width : 0;
  cache.height = ok ? height : 0;
  const size = cache.width * cache.height;
  if (cache.classes.length < size) cache.classes = new Uint8Array(size);
  else cache.classes.fill(0);
  return cache;
}

/** Class of the in-map tile `(tx, ty)`. */
export function tileClass(cache, tx, ty) {
  const i = ty * cache.width + tx;
  let c = cache.classes[i];
  if (c === 0) {
    const t = cache.tiles[i];
    cache.classes[i] = c = !t ? TILE_MISSING : isWetTileValue(t) ? TILE_WET : TILE_DRY;
  }
  return c;
}

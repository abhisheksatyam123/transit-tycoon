/**
 * Derived rail block cache per map (WeakMap, never saved).
 * Split into a zero-dependency leaf module so simulation/world/map.js and signals.js stay acyclic.
 */

/** Derived block data per map: { blockOf: Int32Array (-1 = signal or no rail), bounded: Set<id>, count } | null. */
const cache = new WeakMap();

/** Drop cached blocks for this state (call after any rail or signal change). */
export function invalidateBlocks(state) {
  if (state && state.map) cache.delete(state.map);
}

/** Return the cached block index for `map`, or `undefined` if not cached. */
export function getCachedBlocks(map) {
  return cache.get(map);
}

/** Store the derived block index for `map`. */
export function setCachedBlocks(map, idx) {
  cache.set(map, idx);
}

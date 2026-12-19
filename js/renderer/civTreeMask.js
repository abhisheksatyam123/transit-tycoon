/**
 * DEPRECATED no-op shim. Static baked trees no longer exist (interactive groves are drawn in the unified
 * depth-sorted overlay pass, see civWorldLayer.js), so nothing needs suppressing or invalidating.
 */
export function civTreeSuppressed() { return false; }
export function syncCivTreeMask() {}
export function resetCivTreeMask() {}

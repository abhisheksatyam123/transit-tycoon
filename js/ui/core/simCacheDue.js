/**
 * Check whether a tick-throttled simCache pass is due.
 * Treats a negative tick delta (e.g. loading an earlier-tick save or starting a new game) as due.
 * @param {number} currentTick
 * @param {number} cachedTick
 * @param {number} interval
 * @returns {boolean}
 */
export function isSimCacheDue(currentTick, cachedTick, interval) {
  if (!Number.isFinite(currentTick)) return false;
  if (!Number.isFinite(cachedTick)) return true;
  const delta = currentTick - cachedTick;
  return delta < 0 || delta >= interval;
}

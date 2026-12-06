/**
 * Cheap one-pass vehicle census for telemetry. Counts only; no per-vehicle allocation.
 * Vehicles in a depot (state 'depot' or departPending) are reported under byState.inDepot.
 */

/** Ticks a vehicle must be blocked before it is counted as blocked (matches movement.js day/2 scale). */
export const BLOCKED_TICKS_THRESHOLD = 48;

/**
 * @param {Array<object>} vehicles
 * @returns {{total:number, byKind:Record<string,number>, byState:Record<string,number>, blocked:number}}
 */
export function countVehicles(vehicles) {
  const byKind = {};
  const byState = {};
  let blocked = 0;
  const list = vehicles || [];
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    const kind = v.kind || 'unknown';
    byKind[kind] = (byKind[kind] || 0) + 1;
    const state = v.departPending || v.state === 'depot' ? 'inDepot' : (v.state || 'unknown');
    byState[state] = (byState[state] || 0) + 1;
    if ((v.blockedTicks || 0) >= BLOCKED_TICKS_THRESHOLD) blocked++;
  }
  return { total: list.length, byKind, byState, blocked };
}

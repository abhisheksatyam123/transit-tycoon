/**
 * Pure shared-order group membership helpers (zero simulation imports).
 * Extracted from sharedOrders.js to break the planeCrash <-> sharedOrders <-> movement cycle.
 */

/** Other vehicles sharing the same orderGroup as `v`. */
export function sharers(state, v) {
  if (v.orderGroup == null) return [];
  return (state.vehicles || []).filter((q) => q.id !== v.id && q.orderGroup === v.orderGroup);
}

/** Remove `v` from its shared order group (dissolving the group if only one member remains). */
export function leaveOrderGroup(state, v) {
  if (v.orderGroup == null) return;
  const rest = sharers(state, v);
  delete v.orderGroup;
  if (rest.length === 1) delete rest[0].orderGroup;
}

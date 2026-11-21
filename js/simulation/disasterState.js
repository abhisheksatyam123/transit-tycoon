/**
 * Pure read-only disaster state predicates (zero simulation imports).
 * Extracted from disasters.js to break the airportFsa/airportGround <-> disasters <-> planeCrash cycle.
 */

/** True when a crashed zeppelin currently blocks the given airport station. */
export function airportBlockedByDisaster(state, st) {
  const z = state.disasters && state.disasters.zep;
  return !!(z && st && z.stationId === st.id && z.state >= 2);
}

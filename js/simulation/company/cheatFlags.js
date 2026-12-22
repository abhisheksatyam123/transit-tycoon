/**
 * Pure read-only cheat flag predicates (zero simulation imports).
 * Extracted from cheats.js so low-level simulation modules (cmdTrack, simulation/transport/stations/stationCargo, planeCrash)
 * can query cheat flags without creating a circular dependency through simulation/company/ai/aiCompanies.js.
 */

/** Generic on/off cheat flags stored lazily in state.cheats. */
export const CHEAT_FLAGS = ['stationRating', 'noJetCrash', 'crossingTunnels', 'setupProd'];

/** True when the magic bulldozer is on (lazy: absent unless used). */
export function magicBulldozer(state) {
  return !!(state && state.cheats && state.cheats.magicBulldozer);
}

/** True when a cheat flag is on (lazy). */
export function cheatFlag(state, key) {
  return !!(state && state.cheats && state.cheats[key]);
}

/** OpenTTD station_rating cheat: player stations get the maximum rating (station_cmd.cpp:4016). */
export function stationRatingFixed(state) { return cheatFlag(state, 'stationRating'); }

/** OpenTTD no_jetcrash cheat: short-strip jet landings skip the 3276 crash chance (aircraft_cmd.cpp:1391). */
export function noJetCrash(state) { return cheatFlag(state, 'noJetCrash'); }

/** True when any cheat was used in this game (lazy). */
export function isCheated(state) {
  return !!(state && state.cheated);
}

/** OpenTTD crossing_tunnels cheat: tunnels may cross each other underground (cheat_type.h:30). */
export function crossingTunnelsAllowed(state) { return cheatFlag(state, 'crossingTunnels'); }

/** Active controlled company id (0 = player, >0 = rival id). */
export function activeCompanyId(state) {
  return (state && state.activeCompanyId) ?? 0;
}

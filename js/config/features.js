/**
 * Project feature flags: whole systems that are switched off while the game is rebuilt around a smaller,
 * realistic core (public transport first), then turned back on one at a time.
 *
 * These are code-level flags, not per-game settings: they apply to every game (every play style). Flip a value to `true` to bring a system back.
 *
 * - metro: the metro window / minimap lens.
 * - trams: tram track, tram stops and tram vehicles.
 * - steepLand (default on): neighbouring tiles may differ by 2 levels (double-height slopes); steep tiles refuse track,
 *   roads, stations and depots (simulation/steep.js). Off: the classic 1-level terraform rule.
 * - viaducts (default on): straight elevated decks built at a chosen height (simulation/viaduct.js). Off: refused.
 * - blueprints (default on): copy/paste track/road/station/signal layouts (simulation/blueprint.js).
 * - waterLevels (default on): raise/lower enclosed lake water levels (simulation/cmdWater.js).
 * - glbUnits (default on): units mapped in assets/glb/index.json (Stone Age villager / clubman / spearman in the Stone
 *   Age, plus animals, riders, vehicles, buildings) are drawn from their GLB bakes (js/renderer/glbUnits.js) instead of the
 *   procedural art. Off, or while an asset is not loaded yet, or for any unmapped unit / era / pose / error, the
 *   procedural figure is drawn (automatic fallback). URL override: `?glb=0` / `?glb=1` (applied at boot in js/main.js).
 * - townAuthorityRefusal: a town's local authority may refuse station / waypoint building and demolition of
 *   town roads and houses when the company rating is low (simulation/townAuthority.js refusalAt). While off,
 *   it never refuses; ratings still move (penalties, monthly drift, town actions).
 *
 * Tests run with every feature on except steepLand (tests/setup/allFeatures.js, preloaded by bunfig.toml) so the systems
 * keep their coverage while terraform tests keep the 1-level baseline; tests/features.test.js checks the shipped defaults.
 */

/** Shipped defaults (focus mode, plus steepLand, viaducts, waterLevels, blueprints and glbUnits). Frozen; use setFeatures() in tests and tools. */
export const DEFAULT_FEATURES = Object.freeze({
  metro: false,
  trams: false,
  townAuthorityRefusal: false,
  blueprints: true,
  steepLand: true,
  viaducts: true,
  waterLevels: true,
  glbUnits: true,
});

/** Live flags (mutable only through setFeatures / resetFeatures). */
const FEATURES = { ...DEFAULT_FEATURES };

/** @param {string} id @returns {boolean} true when the feature is switched on */
export function featureOn(id) {
  return FEATURES[id] === true;
}

/** @returns {Record<string, boolean>} a copy of the current flags */
export function currentFeatures() {
  return { ...FEATURES };
}

/** Override flags (tests, tools). Unknown ids are ignored. @param {Record<string, boolean>} patch */
export function setFeatures(patch) {
  for (const k of Object.keys(patch || {})) if (k in DEFAULT_FEATURES) FEATURES[k] = patch[k] === true;
}

/** Back to the shipped defaults. */
export function resetFeatures() {
  Object.assign(FEATURES, DEFAULT_FEATURES);
}

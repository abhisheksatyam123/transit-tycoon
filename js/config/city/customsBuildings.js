/**
 * R12 Customs and trade — building specs and geometry constants for the customs network
 * (pure static config — zero simulation or DOM imports).
 *
 * Kept in its own export so the existing catalogues stay untouched; merge with
 * `...CUSTOMS_BUILDINGS` in js/config/city/cityBuildings.js to make the customs house placeable.
 */

/** Manhattan radius (tiles) from a station tile within which a customs house makes it a customs station. */
export const CUSTOMS_RADIUS = 4;

/**
 * Manhattan radius (tiles) from a city building to a station for the export bridge. It mirrors
 * `BRIDGE_RADIUS` in js/simulation/industry/supplyFreightBridge.js; kept as a constant here because importing
 * that module from customs.js would close a supplyChain -> customs -> supplyFreightBridge -> supplyChain
 * import cycle.
 */
export const CUSTOMS_BRIDGE_RADIUS = 6;

/** City building id of the customs house (the place exports leave through). */
export const CUSTOMS_HOUSE_ID = 'customs_house';

/**
 * Import markup over the resource's drifted import price. Mirrors `IMPORT_MARKUP` in
 * js/simulation/city/constructionSites.js (asserted equal by tests/customs.test.js) for the same
 * cycle reason: constructionSites.js imports config/industry/supplyChain.js.
 */
export const CUSTOMS_IMPORT_MARKUP = 1.25;

/** R12 buildings (same CITY_BUILDINGS schema as the supply/logistics/power/water/fuel catalogues). */
export const CUSTOMS_BUILDINGS = [
  {
    id: 'customs_house',
    name: 'Customs House',
    category: 'industrial',
    w: 3,
    h: 2,
    rotatable: false,
    cost: 24000,
    pop: 0,
    jobs: 24,
    noiseDelta: 8,
    pollutionDelta: 6,
    requiresRoadAccess: true,
    maxNoiseTolerance: 80,
    buildTicks: 48,
    visualScale: 1,
    floors: 1,
    colors: { wall: '#cbd5e1', roof: '#334155', accent: '#0ea5e9' },
    style: 'customs_house',
    industryKind: 'customs',
  },
];

/** Lookup map from customs building id to spec object. */
export const CUSTOMS_BUILDING_BY_ID = Object.fromEntries(CUSTOMS_BUILDINGS.map((b) => [b.id, b]));

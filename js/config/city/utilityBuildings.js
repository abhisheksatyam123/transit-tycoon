/**
 * Wave 20 Track C1 — Utility distribution buildings (pure static config; zero simulation/DOM imports).
 * Follows the exact `CITY_BUILDINGS` schema so Gate C0 can merge `...UTILITY_BUILDINGS`
 * directly into `js/config/city/cityBuildings.js`.
 */

/** Building id of the 1x1 zero-pollution District Heat Exchanger. */
export const HEAT_EXCHANGER_ID = 'heat_exchanger';

/** Wave 20 utility distribution buildings. */
export const UTILITY_BUILDINGS = [
  {
    id: HEAT_EXCHANGER_ID,
    name: 'Heat Exchanger',
    category: 'utilities',
    w: 1,
    h: 1,
    rotatable: false,
    cost: 8500,
    pop: 0,
    jobs: 0,
    pollutionDelta: 0,
    noiseDelta: 4,
    requiresRoadAccess: true,
    maxNoiseTolerance: 90,
    buildTicks: 28,
    visualScale: 1.0,
    floors: 1,
    colors: { wall: '#cbd5e1', roof: '#475569', accent: '#fb923c' },
    style: 'heat_exchanger',
    industryKind: 'heating',
    heatingNode: 'exchanger',
    heatingServiceRadius: 12,
    heatingCapacity: 800,
    heatingLinkRange: 24,
    powerDemand: 6,
  },
];

/** Lookup map from utility building id to spec object. */
export const UTILITY_BUILDING_BY_ID = Object.fromEntries(
  UTILITY_BUILDINGS.map((b) => [b.id, b]),
);

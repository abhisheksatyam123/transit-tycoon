/**
 * Wave 20 Track C3 — Rail Construction Office & Rail Construction Vehicles catalog.
 * Pure static config (zero simulation or DOM imports).
 *
 * Kept in its own export so `CONSTRUCTION_VEHICLES` (7 keys), `ROBOTIC_CONSTRUCTION_VEHICLES` (3 keys),
 * and `CITY_BUILDINGS` stay untouched until wired by Gate C0.
 */

/** Building ID for the Rail Construction Office. */
export const RAIL_CONSTRUCTION_OFFICE_ID = 'rail_construction_office';

/** Default rail-graph BFS dispatch range (tiles) for a Rail Construction Office. */
export const RAIL_CONSTRUCTION_DEFAULT_RANGE = 48;

/** Maximum rail construction units (tracklayers / catenary cars) per Rail Construction Office. */
export const RAIL_CONSTRUCTION_MAX_UNITS = 4;

/** Rail Construction Office building specs (matches CITY_BUILDINGS schema). */
export const RAIL_CONSTRUCTION_BUILDINGS = [
  {
    id: RAIL_CONSTRUCTION_OFFICE_ID,
    name: 'Rail Construction Office',
    category: 'industrial',
    industryKind: 'construction',
    w: 3,
    h: 2,
    rotatable: true,
    cost: 28000,
    pop: 0,
    jobs: 32,
    noiseDelta: 12,
    pollutionDelta: 8,
    requiresRoadAccess: true,
    requiresRailAccess: true,
    maxNoiseTolerance: 85,
    buildTicks: 64,
    railRange: RAIL_CONSTRUCTION_DEFAULT_RANGE,
    visualScale: 1,
    floors: 1,
    colors: { wall: '#475569', roof: '#1e293b', accent: '#f59e0b' },
    style: 'rail_construction_office',
  },
];

/** Lookup map from rail construction building id to spec object. */
export const RAIL_CONSTRUCTION_BUILDING_BY_ID = Object.fromEntries(
  RAIL_CONSTRUCTION_BUILDINGS.map((b) => [b.id, b]),
);

/**
 * Specialized rail-bound construction vehicles dispatched by Rail Construction Offices.
 * Kept in a dedicated export so frozen catalogs (`CONSTRUCTION_VEHICLES`, `ROBOTIC_CONSTRUCTION_VEHICLES`) stay unchanged.
 */
export const RAIL_CONSTRUCTION_VEHICLES = Object.freeze({
  tracklayer_edk: Object.freeze({
    id: 'tracklayer_edk',
    name: 'EDK-300 Tracklayer Crane',
    role: 'rail_tracklayer',
    spriteType: 'track_layer',
    anim: 'laying_rail',
    body: '#2563eb',
    accent: '#facc15',
    speed: 0.25,
    layRate: 1.5,
    materialRate: 2,
    capacity: 24,
    cost: 16000,
    jobKinds: Object.freeze(['rail', 'viaduct', 'flyover', 'bridge', 'tunnel']),
  }),
  catenary_car: Object.freeze({
    id: 'catenary_car',
    name: 'Catenary Wiring Car',
    role: 'rail_catenary',
    spriteType: 'track_layer',
    anim: 'laying_rail',
    body: '#eab308',
    accent: '#1e293b',
    speed: 0.30,
    layRate: 2.0,
    materialRate: 2,
    capacity: 18,
    cost: 12000,
    jobKinds: Object.freeze(['catenary']),
  }),
});

/**
 * R8 Public services: police and fire stations, plus Wave 18 Technical Services Office
 * and Parts-Based Repair Workshop.
 *
 * The health and education providers already exist in the catalogue (`hospital` in
 * js/config/city/cityBuildings.js, `school` there and `university` in js/config/industry/supplyBuildings.js),
 * so this file adds the civic & technical service buildings. Same pattern as R9/R10: a separate
 * export merged with `...SERVICE_BUILDINGS` in js/config/city/cityBuildings.js, so the existing
 * catalogue tests that count entries stay readable (the lead owns that merge).
 *
 * Coverage is a point budget like the power grid's capacity: a station covers up to
 * `*_CAPACITY` residents/jobs inside `SERVICE_RADIUS` Manhattan tiles (see
 * js/simulation/city/publicServices.js).
 */

/** Manhattan coverage radius (tiles) shared by every public-service station. */
export const SERVICE_RADIUS = 10;

/** Residents + jobs a fully staffed police station can protect. */
export const POLICE_CAPACITY = 120;

/** Residents + jobs a fully staffed fire station can protect. */
export const FIRE_CAPACITY = 120;

/** Residents + jobs a fully staffed hospital can treat. */
export const HEALTH_CAPACITY = 100;

/** Residents + jobs a fully staffed school or university can teach. */
export const EDUCATION_CAPACITY = 150;

/** Building id of the 2x2 police station. */
export const POLICE_STATION_ID = 'police_station';

/** Building id of the 2x2 fire station. */
export const FIRE_STATION_ID = 'fire_station';

/** Building id of the 2x2 technical services office (Wave 18). */
export const TECHNICAL_SERVICES_OFFICE_ID = 'technical_services_office';

/** Building id of the 2x2 parts-based repair workshop (Wave 18). */
export const REPAIR_WORKSHOP_ID = 'repair_workshop';

/** R8 + Wave 18 service buildings (same CITY_BUILDINGS schema as the R9/R10 buildings). */
export const SERVICE_BUILDINGS = [
  {
    id: POLICE_STATION_ID,
    name: 'Police Station',
    category: 'civic',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 18000,
    pop: 0,
    jobs: 30,
    noiseDelta: 4,
    pollutionDelta: 1,
    requiresRoadAccess: true,
    maxNoiseTolerance: 85,
    buildTicks: 44,
    visualScale: 1.05,
    floors: 2,
    colors: { wall: '#93c5fd', roof: '#1e3a8a', accent: '#3b82f6' },
    style: 'police_station',
  },
  {
    id: FIRE_STATION_ID,
    name: 'Fire Station',
    category: 'civic',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 20000,
    pop: 0,
    jobs: 30,
    noiseDelta: 6,
    pollutionDelta: 1,
    requiresRoadAccess: true,
    maxNoiseTolerance: 85,
    buildTicks: 44,
    visualScale: 1.05,
    floors: 1,
    colors: { wall: '#fca5a5', roof: '#7f1d1d', accent: '#ef4444' },
    style: 'fire_station',
  },
  {
    id: TECHNICAL_SERVICES_OFFICE_ID,
    name: 'Technical Services Office',
    category: 'civic',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 24000,
    pop: 0,
    jobs: 24,
    noiseDelta: 8,
    pollutionDelta: 4,
    requiresRoadAccess: true,
    maxNoiseTolerance: 85,
    buildTicks: 48,
    visualScale: 1.05,
    floors: 2,
    colors: { wall: '#cbd5e1', roof: '#334155', accent: '#f59e0b' },
    style: 'technical_services_office',
    serviceRadius: 20,
    fleetSlots: 6,
  },
  {
    id: REPAIR_WORKSHOP_ID,
    name: 'Repair Workshop',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 18500,
    pop: 0,
    jobs: 16,
    noiseDelta: 14,
    pollutionDelta: 10,
    requiresRoadAccess: true,
    maxNoiseTolerance: 95,
    buildTicks: 44,
    visualScale: 1.0,
    floors: 1,
    colors: { wall: '#d6d3d1', roof: '#44403c', accent: '#ea580c' },
    style: 'repair_workshop',
    industryKind: 'logistics',
    storageCap: 100,
    accepts: { steel: 60, electronics: 40 },
    repairRadius: 16,
  },
];

/** Lookup map from service building id to spec object. */
export const SERVICE_BUILDING_BY_ID = Object.fromEntries(
  SERVICE_BUILDINGS.map((b) => [b.id, b]),
);

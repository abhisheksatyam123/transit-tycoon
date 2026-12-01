/**
 * R8 Public services: police and fire stations.
 *
 * The health and education providers already exist in the catalogue (`hospital` in
 * js/config/cityBuildings.js, `school` there and `university` in js/config/supplyBuildings.js),
 * so this file only adds the two missing civic buildings. Same pattern as R9/R10: a separate
 * export merged with `...SERVICE_BUILDINGS` in js/config/cityBuildings.js, so the existing
 * catalogue tests that count entries stay readable (the lead owns that merge).
 *
 * Coverage is a point budget like the power grid's capacity: a station covers up to
 * `*_CAPACITY` residents/jobs inside `SERVICE_RADIUS` Manhattan tiles (see
 * js/simulation/publicServices.js).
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

/** R8 service buildings (same CITY_BUILDINGS schema as the R9/R10 buildings). */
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
];

/** Lookup map from service building id to spec object. */
export const SERVICE_BUILDING_BY_ID = Object.fromEntries(
  SERVICE_BUILDINGS.map((b) => [b.id, b]),
);

/**
 * R11 Fuel and vehicles — building specs for the fuel network
 * (pure static config — zero simulation or DOM imports).
 *
 * Kept in its own export so the existing catalogues stay untouched; merge with
 * `...FUEL_BUILDINGS` in js/config/city/cityBuildings.js to make the depot placeable.
 *
 * A fuel depot or gas station only STORES fuel (no BUILDING_RECIPES entry): deliveries from a
 * refinery fill its storage, and vehicles in range draw from it (js/simulation/transport/vehicles/fuel.js).
 */

/** Fuel units a depot can hold (its own per-resource cap; normal buildings use STORAGE_CAP 100). */
export const FUEL_DEPOT_CAPACITY = 300;

/** Manhattan radius (tiles) around a depot origin within which a vehicle can refuel. */
export const FUEL_RADIUS = 12;

/** Fuel units a moving vehicle burns per game day (one unit per day of movement). */
export const FUEL_PER_TRIP = 1;

/** Fuel units a vehicle carries; a full tank is 10 days of driving. */
export const VEHICLE_FUEL_TANK = 10;

/** City building id of the fuel depot. */
export const FUEL_DEPOT_ID = 'fuel_depot';

/** City building id of the roadside gas station (Wave 18). */
export const GAS_STATION_ID = 'gas_station';

/**
 * City fuel refinery (lead, T3): turns coal into fuel. `refinery` in BUILDING_RECIPES is the map
 * industry target for the R5 bridge; this city building is what makes fuel reachable in a Republic
 * game today, since coal is the only bulk energy resource in the chain.
 */
export const FUEL_REFINERY_ID = 'fuel_refinery';

/** Output units of the fuel refinery recipe (see js/config/industry/supplyChain.js BUILDING_RECIPES). */
export const FUEL_REFINERY_OUTPUT = 4;

/** R11 + Wave 18 buildings (same CITY_BUILDINGS schema as the supply/logistics/power/water catalogues). */
export const FUEL_BUILDINGS = [
  {
    id: 'fuel_depot',
    name: 'Fuel Depot',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 16000,
    pop: 0,
    jobs: 12,
    noiseDelta: 12,
    pollutionDelta: 18,
    requiresRoadAccess: true,
    maxNoiseTolerance: 90,
    buildTicks: 40,
    visualScale: 0.95,
    floors: 1,
    colors: { wall: '#d6d3d1', roof: '#78716c', accent: '#f59e0b' },
    style: 'fuel_depot',
    industryKind: 'logistics',
    // Per-resource cap and the only resource a delivery may credit (fuel.js creditDepotFuel).
    storageCap: FUEL_DEPOT_CAPACITY,
    accepts: { fuel: FUEL_DEPOT_CAPACITY },
    refuelStation: true,
  },
  {
    id: FUEL_REFINERY_ID,
    name: 'Fuel Refinery',
    category: 'industrial',
    w: 3,
    h: 3,
    rotatable: false,
    cost: 56000,
    pop: 0,
    jobs: 70,
    noiseDelta: 30,
    pollutionDelta: 34,
    requiresRoadAccess: true,
    maxNoiseTolerance: 100,
    buildTicks: 64,
    visualScale: 1.05,
    floors: 2,
    colors: { wall: '#b8b3ad', roof: '#57534e', accent: '#f59e0b' },
    style: 'fuel_refinery',
    industryKind: 'refining',
  },
  {
    id: GAS_STATION_ID,
    name: 'Gas Station',
    category: 'industrial',
    w: 2,
    h: 1,
    rotatable: false,
    cost: 9500,
    pop: 0,
    jobs: 4,
    noiseDelta: 8,
    pollutionDelta: 10,
    requiresRoadAccess: true,
    maxNoiseTolerance: 90,
    buildTicks: 28,
    visualScale: 0.9,
    floors: 1,
    colors: { wall: '#e7e5e4', roof: '#991b1b', accent: '#f59e0b' },
    style: 'gas_station',
    industryKind: 'logistics',
    storageCap: 120,
    accepts: { fuel: 120 },
    refuelStation: true,
  },
];

/** Lookup map from fuel building id to spec object. */
export const FUEL_BUILDING_BY_ID = Object.fromEntries(FUEL_BUILDINGS.map((b) => [b.id, b]));

/**
 * Tile-scaled Mining, Smelting, Materials, University & Research Lab building specs
 * (pure static config — zero simulation or DOM imports).
 * Follows the exact `CITY_BUILDINGS` schema so the main coordinator can merge
 * `SUPPLY_AND_RESEARCH_BUILDINGS` directly into `js/config/cityBuildings.js`.
 */

/**
 * 9 supply-chain and research buildings scaled proportionally to the 1x1 smallest tile.
 * Categories: 'industrial' | 'education'.
 */
export const SUPPLY_AND_RESEARCH_BUILDINGS = [
  // Primary Extraction (2x2 mines)
  {
    id: 'iron_mine',
    name: 'Iron Ore Mine',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 14000,
    pop: 0,
    jobs: 110,
    noiseDelta: 26,
    pollutionDelta: 22,
    requiresRoadAccess: true,
    maxNoiseTolerance: 95,
    buildTicks: 56,
    visualScale: 1.05,
    floors: 1,
    colors: { wall: '#8c5a44', roof: '#4a352d', accent: '#c2410c' },
    style: 'mine_iron',
    industryKind: 'mining',
  },
  {
    id: 'bauxite_mine',
    name: 'Bauxite Mine',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 15500,
    pop: 0,
    jobs: 115,
    noiseDelta: 26,
    pollutionDelta: 24,
    requiresRoadAccess: true,
    maxNoiseTolerance: 95,
    buildTicks: 58,
    visualScale: 1.05,
    floors: 1,
    colors: { wall: '#b86b4b', roof: '#6b3e2e', accent: '#ea580c' },
    style: 'mine_bauxite',
    industryKind: 'mining',
  },
  {
    id: 'coal_mine',
    name: 'Coal Mine',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 13000,
    pop: 0,
    jobs: 120,
    noiseDelta: 28,
    pollutionDelta: 32,
    requiresRoadAccess: true,
    maxNoiseTolerance: 98,
    buildTicks: 54,
    visualScale: 1.08,
    floors: 1,
    colors: { wall: '#475569', roof: '#1e293b', accent: '#f59e0b' },
    style: 'mine_coal',
    industryKind: 'mining',
  },

  // Smelting & Building Materials
  {
    id: 'steel_mill',
    name: 'Steel Plant',
    category: 'industrial',
    w: 3,
    h: 2,
    rotatable: true,
    cost: 34000,
    pop: 0,
    jobs: 340,
    noiseDelta: 40,
    pollutionDelta: 46,
    requiresRoadAccess: true,
    maxNoiseTolerance: 98,
    buildTicks: 92,
    visualScale: 1.28,
    floors: 2,
    colors: { wall: '#64748b', roof: '#334155', accent: '#f97316' },
    style: 'steel_mill',
    industryKind: 'metals',
  },
  {
    id: 'aluminum_smelter',
    name: 'Aluminum Smelter',
    category: 'industrial',
    w: 3,
    h: 2,
    rotatable: true,
    cost: 38000,
    pop: 0,
    jobs: 320,
    noiseDelta: 36,
    pollutionDelta: 40,
    requiresRoadAccess: true,
    maxNoiseTolerance: 96,
    buildTicks: 96,
    visualScale: 1.26,
    floors: 2,
    colors: { wall: '#94a3b8', roof: '#475569', accent: '#38bdf8' },
    style: 'smelter',
    industryKind: 'metals',
  },
  {
    id: 'concrete_plant',
    name: 'Building Materials Plant',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 18000,
    pop: 0,
    jobs: 160,
    noiseDelta: 28,
    pollutionDelta: 28,
    requiresRoadAccess: true,
    maxNoiseTolerance: 94,
    buildTicks: 64,
    visualScale: 1.12,
    floors: 2,
    colors: { wall: '#cbd5e1', roof: '#64748b', accent: '#eab308' },
    style: 'concrete_plant',
    industryKind: 'materials',
  },

  // Education & Research Campuses
  {
    id: 'university',
    name: 'City University',
    category: 'education',
    w: 3,
    h: 2,
    rotatable: true,
    cost: 36000,
    pop: 40,
    jobs: 220,
    noiseDelta: 6,
    pollutionDelta: -4,
    requiresRoadAccess: true,
    maxNoiseTolerance: 54,
    buildTicks: 88,
    visualScale: 1.22,
    floors: 3,
    colors: { wall: '#d6b89c', roof: '#5c4033', accent: '#2563eb' },
    style: 'university',
    industryKind: 'education',
  },
  {
    id: 'research_lab',
    name: 'Research Institute',
    category: 'education',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 29000,
    pop: 0,
    jobs: 180,
    noiseDelta: 5,
    pollutionDelta: -2,
    requiresRoadAccess: true,
    maxNoiseTolerance: 56,
    buildTicks: 74,
    visualScale: 1.18,
    floors: 3,
    colors: { wall: '#e2e8f0', roof: '#334155', accent: '#06b6d4' },
    style: 'research_lab',
    industryKind: 'research',
  },
  {
    id: 'tech_campus',
    name: 'Innovation & R&D Campus',
    category: 'education',
    w: 3,
    h: 3,
    rotatable: false,
    cost: 54000,
    pop: 30,
    jobs: 420,
    noiseDelta: 6,
    pollutionDelta: -8,
    requiresRoadAccess: true,
    maxNoiseTolerance: 58,
    buildTicks: 110,
    visualScale: 1.32,
    floors: 4,
    colors: { wall: '#f1f5f9', roof: '#1e293b', accent: '#10b981' },
    style: 'tech_campus',
    industryKind: 'research',
  },
];

/** Lookup map from building id to spec object. */
export const SUPPLY_BUILDING_BY_ID = Object.fromEntries(
  SUPPLY_AND_RESEARCH_BUILDINGS.map((b) => [b.id, b]),
);

// ---------------------------------------------------------------------------------------------
// R4.1 Local logistics (distributionOffices setting): warehouses + distribution offices.
// Kept in a separate export so the existing `SUPPLY_AND_RESEARCH_BUILDINGS` catalog (asserted to be
// exactly 9 entries by tests/supplyChainUi.test.js) stays untouched. Merge with
// `...LOGISTICS_BUILDINGS` in js/config/cityBuildings.js to make them placeable.
// ---------------------------------------------------------------------------------------------

/** Capacity per resource of a warehouse (its own, larger cap; normal buildings use STORAGE_CAP). */
export const WAREHOUSE_CAP = 400;

/** Manhattan radius (tiles) within which a distribution office runs its local trucking. */
export const DIST_RADIUS = 12;

/** Units a fully staffed distribution office can move per supply cycle. */
export const DIST_CAPACITY = 40;

/** R4.1 logistics buildings (same CITY_BUILDINGS schema as the 9 supply buildings above). */
export const LOGISTICS_BUILDINGS = [
  {
    id: 'warehouse',
    name: 'Warehouse',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 22000,
    pop: 0,
    jobs: 40,
    noiseDelta: 8,
    pollutionDelta: 4,
    requiresRoadAccess: true,
    maxNoiseTolerance: 90,
    buildTicks: 48,
    visualScale: 1.1,
    floors: 1,
    colors: { wall: '#9ca3af', roof: '#4b5563', accent: '#f59e0b' },
    style: 'warehouse',
    industryKind: 'logistics',
    storageCap: WAREHOUSE_CAP,
  },
  {
    id: 'distribution_office',
    name: 'Distribution Office',
    category: 'industrial',
    w: 2,
    h: 1,
    rotatable: true,
    cost: 16000,
    pop: 0,
    jobs: 20,
    noiseDelta: 12,
    pollutionDelta: 8,
    requiresRoadAccess: true,
    maxNoiseTolerance: 80,
    buildTicks: 36,
    visualScale: 0.95,
    floors: 2,
    colors: { wall: '#cbd5e1', roof: '#1e293b', accent: '#f97316' },
    style: 'distribution_office',
    industryKind: 'logistics',
    distRadius: DIST_RADIUS,
    truckCapacity: DIST_CAPACITY,
  },
];

/** Lookup map from logistics building id to spec object. */
export const LOGISTICS_BUILDING_BY_ID = Object.fromEntries(
  LOGISTICS_BUILDINGS.map((b) => [b.id, b]),
);

// ---------------------------------------------------------------------------------------------
// R9 Power grid v1 (powerGrid setting): a coal power plant and substations.
// Kept in a separate export so the existing `SUPPLY_AND_RESEARCH_BUILDINGS` catalog (asserted to be
// exactly 9 entries by tests/supplyChainUi.test.js) stays untouched. Merge with
// `...POWER_BUILDINGS` in js/config/cityBuildings.js to make them placeable.
// The network itself is a node graph: two nodes link when the Manhattan distance between their
// origins is <= POWER_LINK_RANGE, and a consumer is served by the nearest substation within
// SUBSTATION_RADIUS (see js/simulation/powerGrid.js).
// ---------------------------------------------------------------------------------------------

/** Manhattan distance (tiles) between two grid node origins under which they form one network. */
export const POWER_LINK_RANGE = 16;

/** Manhattan service radius (tiles) around a substation; buildings outside every radius get no power. */
export const SUBSTATION_RADIUS = 8;

/** Rated output (MW-units) of a fully staffed coal power plant. */
export const POWER_PLANT_CAPACITY = 400;

/** Building id of the coal-fired power plant (also a coal consumer in BUILDING_RECIPES). */
export const POWER_PLANT_ID = 'coal_power_plant';

/** Building id of the 1x1 substation that distributes power in its radius. */
export const SUBSTATION_ID = 'substation';

/** R9 power buildings (same CITY_BUILDINGS schema as the logistics buildings above). */
export const POWER_BUILDINGS = [
  {
    id: POWER_PLANT_ID,
    name: 'Coal Power Plant',
    category: 'industrial',
    w: 3,
    h: 3,
    rotatable: false,
    cost: 48000,
    pop: 0,
    jobs: 60,
    noiseDelta: 42,
    pollutionDelta: 58,
    requiresRoadAccess: true,
    maxNoiseTolerance: 99,
    buildTicks: 100,
    visualScale: 1.3,
    floors: 2,
    colors: { wall: '#94a3b8', roof: '#334155', accent: '#f59e0b' },
    style: 'coal_power_plant',
    industryKind: 'power',
    powerNode: 'plant',
    powerCapacity: POWER_PLANT_CAPACITY,
    powerLinkRange: POWER_LINK_RANGE,
  },
  {
    id: SUBSTATION_ID,
    name: 'Substation',
    category: 'industrial',
    w: 1,
    h: 1,
    rotatable: false,
    cost: 6500,
    pop: 0,
    jobs: 0,
    noiseDelta: 6,
    pollutionDelta: 2,
    requiresRoadAccess: true,
    maxNoiseTolerance: 88,
    buildTicks: 24,
    visualScale: 0.8,
    floors: 1,
    colors: { wall: '#cbd5e1', roof: '#475569', accent: '#facc15' },
    style: 'substation',
    industryKind: 'power',
    powerNode: 'substation',
    powerServiceRadius: SUBSTATION_RADIUS,
    powerLinkRange: POWER_LINK_RANGE,
  },
];

/** Lookup map from power building id to spec object. */
export const POWER_BUILDING_BY_ID = Object.fromEntries(
  POWER_BUILDINGS.map((b) => [b.id, b]),
);

// ---------------------------------------------------------------------------------------------
// R10 Water network v1 (waterNetwork setting): pumps, towers and a sewage plant.
// Same pattern as R9 POWER_BUILDINGS above: a separate export merged with `...WATER_BUILDINGS` in
// js/config/cityBuildings.js, so the 9-entry SUPPLY_AND_RESEARCH_BUILDINGS catalogue stays intact.
// The network is a node graph like the power grid: two nodes link when the Manhattan distance
// between their origins is <= WATER_LINK_RANGE, and a consumer is served by the nearest tower
// within WATER_TOWER_RADIUS (see js/simulation/waterNetwork.js).
//
// Rating vs stock: a running pump *rates* WATER_PUMP_CAPACITY (600 water units) for its network —
// the same way a fuelled coal plant rates POWER_PLANT_CAPACITY (400) — while its recipe's
// `outputs: { water: 6 }` is the physical, truckable stock it produces per cycle (same split as
// the plant's 2 coal/cycle fuel vs its 400 MW rating). The rated network supply scales with the
// pump's staffed share when the `workforce` setting is on.
// ---------------------------------------------------------------------------------------------

/** Manhattan distance (tiles) between two water node origins under which they form one network. */
export const WATER_LINK_RANGE = 16;

/** Manhattan service radius (tiles) around a water tower; buildings outside every radius get no water. */
export const WATER_TOWER_RADIUS = 8;

/** Rated water output of a fully staffed water pump per supply cycle (network supply units). */
export const WATER_PUMP_CAPACITY = 600;

/** Rated cleaning capacity of a fully staffed sewage plant per supply cycle (display/future use). */
export const SEWAGE_PLANT_CAPACITY = 600;

/** Water held by a tower for display (physical resources games deliver it by truck/rail). */
export const WATER_TOWER_STORAGE_CAP = 100;

/** Building ids of the three R10 water buildings. */
export const WATER_PUMP_ID = 'water_pump';
export const WATER_TOWER_ID = 'water_tower';
export const SEWAGE_PLANT_ID = 'sewage_plant';

/** R10 water buildings (same CITY_BUILDINGS schema as the power buildings above). */
export const WATER_BUILDINGS = [
  {
    id: WATER_PUMP_ID,
    name: 'Water Pump',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 18000,
    pop: 0,
    jobs: 20,
    noiseDelta: 10,
    pollutionDelta: 2,
    requiresRoadAccess: true,
    maxNoiseTolerance: 92,
    buildTicks: 48,
    visualScale: 1.0,
    floors: 1,
    colors: { wall: '#7dd3fc', roof: '#0369a1', accent: '#0ea5e9' },
    style: 'water_pump',
    industryKind: 'water',
    waterNode: 'pump',
    waterCapacity: WATER_PUMP_CAPACITY,
    waterLinkRange: WATER_LINK_RANGE,
  },
  {
    id: WATER_TOWER_ID,
    name: 'Water Tower',
    category: 'industrial',
    w: 1,
    h: 1,
    rotatable: false,
    cost: 8000,
    pop: 0,
    jobs: 0,
    noiseDelta: 2,
    pollutionDelta: 0,
    requiresRoadAccess: true,
    maxNoiseTolerance: 90,
    buildTicks: 20,
    visualScale: 0.8,
    floors: 1,
    colors: { wall: '#bae6fd', roof: '#0284c7', accent: '#38bdf8' },
    style: 'water_tower',
    industryKind: 'water',
    waterNode: 'tower',
    waterServiceRadius: WATER_TOWER_RADIUS,
    waterLinkRange: WATER_LINK_RANGE,
    waterStorageCap: WATER_TOWER_STORAGE_CAP,
  },
  {
    id: SEWAGE_PLANT_ID,
    name: 'Sewage Plant',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 26000,
    pop: 0,
    jobs: 24,
    noiseDelta: 14,
    pollutionDelta: 12,
    requiresRoadAccess: true,
    maxNoiseTolerance: 92,
    buildTicks: 64,
    visualScale: 1.05,
    floors: 1,
    colors: { wall: '#94a3b8', roof: '#1e293b', accent: '#22d3ee' },
    style: 'sewage_plant',
    industryKind: 'water',
    waterNode: 'plant',
    waterCapacity: SEWAGE_PLANT_CAPACITY,
    waterLinkRange: WATER_LINK_RANGE,
  },
];

/** Lookup map from water building id to spec object. */
export const WATER_BUILDING_BY_ID = Object.fromEntries(
  WATER_BUILDINGS.map((b) => [b.id, b]),
);

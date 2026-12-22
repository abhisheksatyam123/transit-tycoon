/**
 * Tile-scaled Mining, Smelting, Materials, University & Research Lab building specs
 * (pure static config — zero simulation or DOM imports).
 * Follows the exact `CITY_BUILDINGS` schema so the main coordinator can merge
 * `SUPPLY_AND_RESEARCH_BUILDINGS` directly into `js/config/city/cityBuildings.js`.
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
// `...LOGISTICS_BUILDINGS` in js/config/city/cityBuildings.js to make them placeable.
// ---------------------------------------------------------------------------------------------

/** Capacity per resource of a warehouse (its own, larger cap; normal buildings use STORAGE_CAP). */
export const WAREHOUSE_CAP = 400;
export const WAREHOUSE_STORAGE_CAP = WAREHOUSE_CAP;

/** Manhattan radius (tiles) within which a distribution office runs its local trucking. */
export const DIST_RADIUS = 12;

/** Units a fully staffed distribution office can move per supply cycle. */
export const DIST_CAPACITY = 40;

/** Shared tonnage capacities of Republic Mode typed storage buildings. */
export const AGGREGATE_YARD_CAP = 600;
export const OPEN_STORAGE_CAP = 500;
export const LIQUID_TANK_FARM_CAP = 600;
export const GRAIN_SILO_CAP = 600;

/** Wave 1 Track B typed storage buildings (aggregate, open, liquid, silo). */
export const TYPED_STORAGE_BUILDINGS = [
  {
    id: 'aggregate_yard',
    name: 'Aggregate Storage Yard',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 16000,
    pop: 0,
    jobs: 16,
    noiseDelta: 14,
    pollutionDelta: 10,
    requiresRoadAccess: true,
    maxNoiseTolerance: 96,
    buildTicks: 40,
    visualScale: 1.02,
    floors: 1,
    colors: { wall: '#78716c', roof: '#44403c', accent: '#d97706' },
    style: 'aggregate_yard',
    industryKind: 'logistics',
    storageClass: 'aggregate',
    storageCap: AGGREGATE_YARD_CAP,
    totalStorageCap: AGGREGATE_YARD_CAP,
  },
  {
    id: 'open_storage',
    name: 'Open Storage Yard',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 15000,
    pop: 0,
    jobs: 18,
    noiseDelta: 10,
    pollutionDelta: 4,
    requiresRoadAccess: true,
    maxNoiseTolerance: 94,
    buildTicks: 38,
    visualScale: 1.0,
    floors: 1,
    colors: { wall: '#94a3b8', roof: '#475569', accent: '#0284c7' },
    style: 'open_storage',
    industryKind: 'logistics',
    storageClass: 'open',
    storageCap: OPEN_STORAGE_CAP,
    totalStorageCap: OPEN_STORAGE_CAP,
  },
  {
    id: 'liquid_tank_farm',
    name: 'Liquid Tank Farm',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 24000,
    pop: 0,
    jobs: 20,
    noiseDelta: 12,
    pollutionDelta: 12,
    requiresRoadAccess: true,
    maxNoiseTolerance: 96,
    buildTicks: 52,
    visualScale: 1.08,
    floors: 1,
    colors: { wall: '#cbd5e1', roof: '#334155', accent: '#0ea5e9' },
    style: 'liquid_tank_farm',
    industryKind: 'logistics',
    storageClass: 'liquid',
    storageCap: LIQUID_TANK_FARM_CAP,
    totalStorageCap: LIQUID_TANK_FARM_CAP,
  },
  {
    id: 'grain_silo',
    name: 'Grain Silo',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 19000,
    pop: 0,
    jobs: 16,
    noiseDelta: 8,
    pollutionDelta: 2,
    requiresRoadAccess: true,
    maxNoiseTolerance: 92,
    buildTicks: 46,
    visualScale: 1.15,
    floors: 2,
    colors: { wall: '#e7e5e4', roof: '#78716c', accent: '#eab308' },
    style: 'grain_silo',
    industryKind: 'logistics',
    storageClass: 'silo',
    storageCap: GRAIN_SILO_CAP,
    totalStorageCap: GRAIN_SILO_CAP,
  },
];

/** Lookup map from typed storage building id to spec object. */
export const TYPED_STORAGE_BUILDING_BY_ID = Object.fromEntries(
  TYPED_STORAGE_BUILDINGS.map((b) => [b.id, b]),
);

/**
 * Wave 3 Track C — 8 secondary W&R:SR production buildings (quarry, sawmill, brickworks,
 * cement mill, oil pumpjack, asphalt plant, chemical plant, fabric & clothes factory).
 * `storageClass` is `null` so `storage.js` treats them as factories (accepting multi-class
 * inputs and outputs via `tickFactoryConnections()`), while `outputStorageClass` records the
 * primary output's storage class and `storageCap` sets each plant's internal buffer capacity.
 */
export const SECONDARY_PRODUCTION_BUILDINGS = [
  {
    id: 'gravel_quarry',
    name: 'Gravel Quarry',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 12500,
    pop: 0,
    jobs: 90,
    noiseDelta: 30,
    pollutionDelta: 18,
    requiresRoadAccess: true,
    maxNoiseTolerance: 96,
    buildTicks: 50,
    visualScale: 1.05,
    floors: 1,
    colors: { wall: '#a8a29e', roof: '#57534e', accent: '#d97706' },
    style: 'gravel_quarry',
    industryKind: 'mining',
    storageClass: null,
    outputStorageClass: 'aggregate',
    storageCap: 140,
  },
  {
    id: 'sawmill_plant',
    name: 'Sawmill Plant',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 16500,
    pop: 0,
    jobs: 110,
    noiseDelta: 24,
    pollutionDelta: 12,
    requiresRoadAccess: true,
    maxNoiseTolerance: 92,
    buildTicks: 56,
    visualScale: 1.08,
    floors: 1,
    colors: { wall: '#b45309', roof: '#78350f', accent: '#f59e0b' },
    style: 'sawmill_plant',
    industryKind: 'materials',
    storageClass: null,
    outputStorageClass: 'open',
    storageCap: 120,
  },
  {
    id: 'brickworks',
    name: 'Brickworks',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 19000,
    pop: 0,
    jobs: 135,
    noiseDelta: 26,
    pollutionDelta: 28,
    requiresRoadAccess: true,
    maxNoiseTolerance: 95,
    buildTicks: 62,
    visualScale: 1.12,
    floors: 2,
    colors: { wall: '#b91c1c', roof: '#7f1d1d', accent: '#f97316' },
    style: 'brickworks',
    industryKind: 'materials',
    storageClass: null,
    outputStorageClass: 'open',
    storageCap: 120,
  },
  {
    id: 'cement_mill',
    name: 'Cement Mill',
    category: 'industrial',
    w: 3,
    h: 2,
    rotatable: true,
    cost: 28000,
    pop: 0,
    jobs: 190,
    noiseDelta: 34,
    pollutionDelta: 36,
    requiresRoadAccess: true,
    maxNoiseTolerance: 96,
    buildTicks: 80,
    visualScale: 1.22,
    floors: 2,
    colors: { wall: '#9ca3af', roof: '#4b5563', accent: '#eab308' },
    style: 'cement_mill',
    industryKind: 'materials',
    storageClass: null,
    outputStorageClass: 'silo',
    storageCap: 140,
  },
  {
    id: 'oil_pumpjack',
    name: 'Oil Pumpjack',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 22000,
    pop: 0,
    jobs: 45,
    noiseDelta: 24,
    pollutionDelta: 26,
    requiresRoadAccess: true,
    maxNoiseTolerance: 96,
    buildTicks: 54,
    visualScale: 1.06,
    floors: 1,
    colors: { wall: '#334155', roof: '#0f172a', accent: '#f59e0b' },
    style: 'oil_pumpjack',
    industryKind: 'mining',
    storageClass: null,
    outputStorageClass: 'liquid',
    storageCap: 140,
  },
  {
    id: 'asphalt_plant',
    name: 'Asphalt Plant',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 24000,
    pop: 0,
    jobs: 120,
    noiseDelta: 32,
    pollutionDelta: 34,
    requiresRoadAccess: true,
    maxNoiseTolerance: 96,
    buildTicks: 68,
    visualScale: 1.14,
    floors: 2,
    colors: { wall: '#52525b', roof: '#27272a', accent: '#fb923c' },
    style: 'asphalt_plant',
    industryKind: 'materials',
    storageClass: null,
    outputStorageClass: 'aggregate',
    storageCap: 120,
  },
  {
    id: 'chemical_plant',
    name: 'Chemical Plant',
    category: 'industrial',
    w: 3,
    h: 2,
    rotatable: true,
    cost: 42000,
    pop: 0,
    jobs: 240,
    noiseDelta: 36,
    pollutionDelta: 48,
    requiresRoadAccess: true,
    maxNoiseTolerance: 98,
    buildTicks: 94,
    visualScale: 1.26,
    floors: 2,
    colors: { wall: '#cbd5e1', roof: '#334155', accent: '#10b981' },
    style: 'chemical_plant',
    industryKind: 'chemicals',
    storageClass: null,
    outputStorageClass: 'liquid',
    storageCap: 140,
  },
  {
    id: 'fabric_clothes_factory',
    name: 'Fabric & Clothes Factory',
    category: 'industrial',
    w: 3,
    h: 2,
    rotatable: true,
    cost: 32000,
    pop: 0,
    jobs: 260,
    noiseDelta: 22,
    pollutionDelta: 16,
    requiresRoadAccess: true,
    maxNoiseTolerance: 90,
    buildTicks: 78,
    visualScale: 1.18,
    floors: 2,
    colors: { wall: '#f1f5f9', roof: '#475569', accent: '#ec4899' },
    style: 'fabric_clothes_factory',
    industryKind: 'textiles',
    storageClass: null,
    outputStorageClass: 'covered',
    storageCap: 120,
  },
];

/** Lookup map from secondary production building id to spec object. */
export const SECONDARY_PRODUCTION_BUILDING_BY_ID = Object.fromEntries(
  SECONDARY_PRODUCTION_BUILDINGS.map((b) => [b.id, b]),
);

/** Wave 17 Track 17A — Republic Mode domestic timber extraction and district heating buildings. */
export const LOGGING_CAMP_ID = 'logging_camp';
export const HEATING_PLANT_ID = 'heating_plant';
export const HEATING_PLANT_RADIUS = 18;
export const COAL_PLANT_HEATING_RADIUS = 14;
export const HEATING_PLANT_CAPACITY = 1500;

export const REPUBLIC_SURVIVAL_BUILDINGS = [
  {
    id: LOGGING_CAMP_ID,
    name: 'Logging Camp',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 11000,
    pop: 0,
    jobs: 75,
    noiseDelta: 20,
    pollutionDelta: 8,
    requiresRoadAccess: true,
    maxNoiseTolerance: 94,
    buildTicks: 46,
    visualScale: 1.04,
    floors: 1,
    colors: { wall: '#92400e', roof: '#451a03', accent: '#15803d' },
    style: 'logging_camp',
    industryKind: 'forestry',
    storageClass: null,
    outputStorageClass: 'open',
    storageCap: 120,
  },
  {
    id: HEATING_PLANT_ID,
    name: 'District Heating Plant',
    category: 'utilities',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 22000,
    pop: 0,
    jobs: 32,
    noiseDelta: 20,
    pollutionDelta: 24,
    requiresRoadAccess: true,
    maxNoiseTolerance: 94,
    buildTicks: 56,
    visualScale: 1.12,
    floors: 2,
    colors: { wall: '#94a3b8', roof: '#475569', accent: '#f97316' },
    style: 'heating_plant',
    industryKind: 'heating',
    heatingCapacity: HEATING_PLANT_CAPACITY,
    heatingRadius: HEATING_PLANT_RADIUS,
    storageClass: null,
    storageCap: 120,
  },
];

/** Lookup map from Republic survival building id to spec object. */
export const REPUBLIC_SURVIVAL_BUILDING_BY_ID = Object.fromEntries(
  REPUBLIC_SURVIVAL_BUILDINGS.map((b) => [b.id, b]),
);

/** R4.1 logistics + Wave 1 Track B typed storage + Wave 3 Track C secondary plants (merged into CITY_BUILDINGS). */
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
    storageClass: 'covered',
    storageCap: WAREHOUSE_CAP,
    totalStorageCap: WAREHOUSE_CAP,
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
  ...TYPED_STORAGE_BUILDINGS,
  ...SECONDARY_PRODUCTION_BUILDINGS,
  ...REPUBLIC_SURVIVAL_BUILDINGS,
];

/** Lookup map from logistics building id to spec object. */
export const LOGISTICS_BUILDING_BY_ID = Object.fromEntries(
  LOGISTICS_BUILDINGS.map((b) => [b.id, b]),
);

// ---------------------------------------------------------------------------------------------
// R9 Power grid v1 (powerGrid setting): a coal power plant and substations.
// Kept in a separate export so the existing `SUPPLY_AND_RESEARCH_BUILDINGS` catalog (asserted to be
// exactly 9 entries by tests/supplyChainUi.test.js) stays untouched. Merge with
// `...POWER_BUILDINGS` in js/config/city/cityBuildings.js to make them placeable.
// The network itself is a node graph: two nodes link when the Manhattan distance between their
// origins is <= POWER_LINK_RANGE, and a consumer is served by the nearest substation within
// SUBSTATION_RADIUS (see js/simulation/city/utilities/powerGrid.js).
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
// js/config/city/cityBuildings.js, so the 9-entry SUPPLY_AND_RESEARCH_BUILDINGS catalogue stays intact.
// The network is a node graph like the power grid: two nodes link when the Manhattan distance
// between their origins is <= WATER_LINK_RANGE, and a consumer is served by the nearest tower
// within WATER_TOWER_RADIUS (see js/simulation/city/utilities/waterNetwork.js).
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

// ---------------------------------------------------------------------------------------------
// Wave 11 Track 11B — Age VI Robotics Economy & Autonomous Automation buildings.
// Kept in a separate export so `SUPPLY_AND_RESEARCH_BUILDINGS` stays at its frozen length of 9.
// Merged into `CITY_BUILDINGS` in js/config/city/cityBuildings.js.
// ---------------------------------------------------------------------------------------------

/** Default Manhattan radius (tiles) within which an Automation Hub automates nearby workplaces. */
export const AUTOMATION_HUB_RADIUS = 16;

/** Age VI AI, Robotics & Arcology buildings (merged into CITY_BUILDINGS). */
export const AI_ROBOTICS_BUILDINGS = [
  {
    id: 'ai_data_center',
    name: 'AI Data Center',
    category: 'tech_edu',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 72000,
    pop: 0,
    jobs: 60,
    noiseDelta: 16,
    pollutionDelta: 4,
    requiresRoadAccess: true,
    maxNoiseTolerance: 92,
    buildTicks: 96,
    visualScale: 1.24,
    floors: 4,
    colors: { wall: '#1e293b', roof: '#0f172a', accent: '#38bdf8' },
    style: 'ai_data_center',
    industryKind: 'compute',
    powerDemand: 150,
    techRequired: 'neural_compute_grid',
    buildMaterials: { steel: 16, concrete: 14, electronics: 12 },
  },
  {
    id: 'robotics_factory',
    name: 'Robotics Factory',
    category: 'industrial',
    w: 3,
    h: 2,
    rotatable: true,
    cost: 68000,
    pop: 0,
    jobs: 90,
    noiseDelta: 12,
    pollutionDelta: 6,
    requiresRoadAccess: true,
    maxNoiseTolerance: 94,
    buildTicks: 104,
    visualScale: 1.28,
    floors: 2,
    colors: { wall: '#e2e8f0', roof: '#1e293b', accent: '#06b6d4' },
    style: 'robotics_factory',
    industryKind: 'robotics',
    storageClass: null,
    outputStorageClass: 'covered',
    storageCap: 140,
    techRequired: 'autonomous_robotics',
    buildMaterials: { steel: 20, concrete: 16, electronics: 10 },
  },
  {
    id: 'automation_hub',
    name: 'Automation Hub',
    category: 'industrial',
    w: 2,
    h: 2,
    rotatable: false,
    cost: 58000,
    pop: 0,
    jobs: 30,
    noiseDelta: 8,
    pollutionDelta: 2,
    requiresRoadAccess: true,
    maxNoiseTolerance: 92,
    buildTicks: 88,
    visualScale: 1.18,
    floors: 3,
    colors: { wall: '#cbd5e1', roof: '#0f172a', accent: '#22d3ee' },
    style: 'automation_hub',
    industryKind: 'automation',
    automationRadius: AUTOMATION_HUB_RADIUS,
    techRequired: 'autonomous_robotics',
    buildMaterials: { steel: 14, concrete: 12, electronics: 8, robotics: 6 },
  },
  {
    id: 'arcology_spire',
    name: 'Arcology Spire',
    category: 'residential',
    w: 3,
    h: 3,
    rotatable: false,
    cost: 82000,
    pop: 950,
    jobs: 120,
    noiseDelta: -4,
    pollutionDelta: -14,
    requiresRoadAccess: true,
    maxNoiseTolerance: 70,
    buildTicks: 140,
    visualScale: 1.55,
    floors: 20,
    colors: { wall: '#e0f2fe', roof: '#0f172a', accent: '#10b981' },
    style: 'arcology_spire',
    techRequired: 'aerial_smart_mobility',
    buildMaterials: { steel: 28, concrete: 28, electronics: 12 },
  },
];

/** Lookup map from AI/Robotics building id to spec object. */
export const AI_ROBOTICS_BUILDING_BY_ID = Object.fromEntries(
  AI_ROBOTICS_BUILDINGS.map((b) => [b.id, b]),
);

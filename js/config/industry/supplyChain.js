/**
 * Raw-material supply chain & production catalog (pure static config — zero simulation or DOM imports).
 * Defines tiered resources, building production recipes, and optional construction material bonuses.
 */

/**
 * Ordered catalog of core supply-chain resources across 3 tiers:
 *   Tier 1: Raw extracted / farmed materials
 *   Tier 2: Refined & intermediate industrial goods
 *   Tier 3: Finished consumer & commercial goods
 *
 * Preserves the exact 14 core resource IDs and order expected by classic freight-bridge
 * and supply-chain tests; Wave 3 secondary materials live in `SECONDARY_SUPPLY_RESOURCES`
 * and are merged into `ALL_SUPPLY_RESOURCES` and `SUPPLY_RESOURCE_BY_ID`.
 */
export const SUPPLY_RESOURCES = [
  // Tier 1 — Raw Materials
  { id: 'iron_ore', name: 'Iron Ore', tier: 1, category: 'raw', unitValue: 40, unit: 't', color: '#8b5a3c' },
  { id: 'bauxite', name: 'Bauxite Ore', tier: 1, category: 'raw', unitValue: 45, unit: 't', color: '#c26d4a' },
  { id: 'coal', name: 'Coal', tier: 1, category: 'raw', unitValue: 35, unit: 't', color: '#334155' },
  { id: 'crops', name: 'Grain & Produce', tier: 1, category: 'raw', unitValue: 30, unit: 't', color: '#eab308' },

  // Tier 2 — Refined & Intermediate Goods
  { id: 'steel', name: 'Steel', tier: 2, category: 'refined', unitValue: 130, unit: 't', color: '#64748b' },
  { id: 'aluminum', name: 'Aluminum', tier: 2, category: 'refined', unitValue: 150, unit: 't', color: '#94a3b8' },
  { id: 'concrete', name: 'Building Materials', tier: 2, category: 'refined', unitValue: 95, unit: 't', color: '#a8a29e' },
  { id: 'electronics', name: 'Microchips', tier: 2, category: 'refined', unitValue: 240, unit: 'u', color: '#06b6d4' },
  { id: 'packaged_food', name: 'Packaged Food', tier: 2, category: 'refined', unitValue: 110, unit: 'u', color: '#22c55e' },

  // Tier 3 — Finished Goods
  { id: 'vehicles', name: 'Cars & Vehicles', tier: 3, category: 'finished', unitValue: 650, unit: 'u', color: '#ef4444' },
  { id: 'consumer_goods', name: 'Consumer Goods', tier: 3, category: 'finished', unitValue: 260, unit: 'u', color: '#3b82f6' },

  // Utilities — R10 water network v1. Water is pumped by `water_pump` and truckable as stock
  // (cargo id WATR, mapped by SUPPLY_ONLY_CARGOS when the freight bridge lists it); sewage is what the
  // `sewage_plant` consumes for flavour. Tier 1 so they never reorder the industrial recipe tiers.
  { id: 'water', name: 'Water', tier: 1, category: 'utility', unitValue: 12, unit: 'kl', color: '#38bdf8' },
  { id: 'sewage', name: 'Sewage', tier: 1, category: 'utility', unitValue: 6, unit: 'kl', color: '#78716c' },
  // R11 fuel: refined by an oil refinery and stored in a `fuel_depot`, where vehicles refuel. Truckable
  // stock like water (cargo id FUEL); `utility` keeps it out of the lossy classic cargo map (see
  // js/simulation/industry/supplyFreightBridge.js), and tier 1 keeps it out of the industrial recipe ordering.
  { id: 'fuel', name: 'Fuel', tier: 1, category: 'utility', unitValue: 80, unit: 'kl', color: '#f59e0b' },
];

/**
 * Wave 3 Track C — Expanded W&R:SR secondary construction, petrochemical, and consumer materials.
 * Kept in a dedicated array so `SUPPLY_RESOURCES` keeps its exact 14-entry contract while
 * `ALL_SUPPLY_RESOURCES` and `SUPPLY_RESOURCE_BY_ID` expose all 24 resources to the simulation.
 */
export const SECONDARY_SUPPLY_RESOURCES = [
  // Tier 1 — Raw Materials
  { id: 'gravel', name: 'Gravel', tier: 1, category: 'raw', unitValue: 22, unit: 't', color: '#78716c', icon: '🪨', storageClass: 'aggregate' },
  { id: 'wood', name: 'Wood', tier: 1, category: 'raw', unitValue: 28, unit: 't', color: '#92400e', icon: '🪵', storageClass: 'open' },
  { id: 'crude_oil', name: 'Crude Oil', tier: 1, category: 'raw', unitValue: 55, unit: 'kl', color: '#1c1917', icon: '🛢️', storageClass: 'liquid' },

  // Tier 2 — Construction & Chemical Intermediates
  { id: 'boards', name: 'Boards', tier: 2, category: 'refined', unitValue: 68, unit: 't', color: '#b45309', icon: '🪵', storageClass: 'open' },
  { id: 'bricks', name: 'Bricks', tier: 2, category: 'refined', unitValue: 75, unit: 't', color: '#b91c1c', icon: '🧱', storageClass: 'open' },
  { id: 'cement', name: 'Cement', tier: 2, category: 'refined', unitValue: 105, unit: 't', color: '#9ca3af', icon: '🏗️', storageClass: 'silo' },
  { id: 'bitumen', name: 'Bitumen', tier: 2, category: 'refined', unitValue: 90, unit: 'kl', color: '#27272a', icon: '⚫', storageClass: 'liquid' },
  { id: 'asphalt', name: 'Asphalt', tier: 2, category: 'refined', unitValue: 125, unit: 't', color: '#3f3f46', icon: '🛣️', storageClass: 'aggregate' },
  { id: 'chemicals', name: 'Chemicals', tier: 2, category: 'refined', unitValue: 210, unit: 'kl', color: '#10b981', icon: '🧪', storageClass: 'liquid' },

  // Tier 3 — Finished Consumer Goods & Age VI Robotics
  { id: 'clothes', name: 'Clothes', tier: 3, category: 'finished', unitValue: 320, unit: 'u', color: '#ec4899', icon: '👕', storageClass: 'covered' },
  { id: 'robotics', name: 'Robotics Units', tier: 3, category: 'finished', unitValue: 920, unit: 'u', color: '#06b6d4', storageClass: 'covered' },
];

/** Complete ordered catalog of core + Wave 3 secondary supply-chain resources (24 entries). */
export const ALL_SUPPLY_RESOURCES = [
  ...SUPPLY_RESOURCES,
  ...SECONDARY_SUPPLY_RESOURCES,
];

/** Lookup map from secondary resource id to resource spec object. */
export const SECONDARY_SUPPLY_RESOURCE_BY_ID = Object.fromEntries(
  SECONDARY_SUPPLY_RESOURCES.map((r) => [r.id, r]),
);

/** Lookup map from any resource id (core or secondary) to resource spec object. */
export const SUPPLY_RESOURCE_BY_ID = Object.fromEntries(
  ALL_SUPPLY_RESOURCES.map((r) => [r.id, r]),
);

/**
 * Production recipes keyed by `buildingId`.
 * Evaluated in ascending `tier` order (1 -> 2 -> 3) within each production cycle
 * so mines feed smelters and smelters feed factories in the same cycle.
 */
export const BUILDING_RECIPES = {
  // Tier 1 — Extraction & Farming
  iron_mine: { tier: 1, sector: 'mining', inputs: {}, outputs: { iron_ore: 6 } },
  bauxite_mine: { tier: 1, sector: 'mining', inputs: {}, outputs: { bauxite: 5 } },
  coal_mine: { tier: 1, sector: 'mining', inputs: {}, outputs: { coal: 6 } },
  grain_farm: { tier: 1, sector: 'farm', inputs: {}, outputs: { crops: 6 } },
  greenhouse_farm: { tier: 1, sector: 'farm', inputs: {}, outputs: { crops: 3 } },

  // Tier 2 — Refining & Processing
  steel_mill: { tier: 2, sector: 'factory', inputs: { iron_ore: 4, coal: 2 }, outputs: { steel: 4 } },
  aluminum_smelter: { tier: 2, sector: 'factory', inputs: { bauxite: 4, coal: 2 }, outputs: { aluminum: 4 } },
  concrete_plant: { tier: 2, sector: 'factory', inputs: { iron_ore: 1, coal: 1 }, outputs: { concrete: 5 } },
  food_plant: { tier: 2, sector: 'factory', inputs: { crops: 4 }, outputs: { packaged_food: 4 } },
  bakery_cafe: { tier: 2, sector: 'factory', inputs: { crops: 1 }, outputs: { packaged_food: 1 }, exportValue: 120 },
  electronics_fab: { tier: 2, sector: 'factory', inputs: { aluminum: 2 }, outputs: { electronics: 3 } },

  // Tier 3 — Finished Manufacturing & Distribution
  auto_workshop: { tier: 3, sector: 'factory', inputs: { steel: 1 }, outputs: { vehicles: 1 }, exportValue: 650 },
  car_factory: { tier: 3, sector: 'factory', inputs: { steel: 3, aluminum: 2, electronics: 1 }, outputs: { vehicles: 3 }, exportValue: 2100 },
  logistics_hub: { tier: 3, sector: 'factory', inputs: { packaged_food: 2 }, outputs: { consumer_goods: 2 }, exportValue: 580 },

  // R9 Power grid v1 — the coal power plant burns coal; it produces no goods but its successful run
  // (recorded as building.lastRan by supplyChain.js) is what makes the grid generate power.
  coal_power_plant: { tier: 2, sector: 'power', inputs: { coal: 2 }, outputs: {} },

  // R10 Water network v1 — a pump produces the physical water stock (6/cycle) and, while it ran
  // last cycle, rates WATER_PUMP_CAPACITY (600) for its network (see js/simulation/city/utilities/waterNetwork.js).
  // The sewage plant consumes sewage from storage for flavour and rates SEWAGE_PLANT_CAPACITY.
  water_pump: { tier: 1, sector: 'utility', inputs: {}, outputs: { water: 6 } },
  sewage_plant: { tier: 2, sector: 'utility', inputs: { sewage: 2 }, outputs: {} },

  // R11 Fuel — the Oil Refinery (`refinery`, js/config/industry/industries.js) is still a map industry with the
  // classic OIL -> GOOD cargo chain, so no city building ticks this recipe yet; it is the target the
  // R5 industry bridge (and the city fuel refinery) will feed. Fuel itself is trucked to a fuel depot.
  refinery: { tier: 2, sector: 'factory', inputs: {}, outputs: { fuel: 4 } },
  // The city fuel refinery: coal-to-liquid, also yielding bitumen co-product for asphalt paving.
  fuel_refinery: { tier: 2, sector: 'factory', inputs: { coal: 3 }, outputs: { fuel: 4, bitumen: 2 } },

  // Wave 3 Track C — Expanded W&R:SR Secondary Material Chains
  gravel_quarry: { tier: 1, sector: 'mining', inputs: {}, outputs: { gravel: 6 } },
  logging_camp: { tier: 1, sector: 'mining', inputs: {}, outputs: { wood: 4 } },
  heating_plant: { tier: 1, sector: 'utility', inputs: { coal: 1 }, outputs: {} },
  oil_pumpjack: { tier: 1, sector: 'mining', inputs: {}, outputs: { crude_oil: 5 } },
  sawmill_plant: { tier: 2, sector: 'factory', inputs: { wood: 4 }, outputs: { boards: 4 } },
  brickworks: { tier: 2, sector: 'factory', inputs: { coal: 2 }, outputs: { bricks: 5 } },
  cement_mill: { tier: 2, sector: 'factory', inputs: { gravel: 4, coal: 2 }, outputs: { cement: 4 } },
  asphalt_plant: { tier: 2, sector: 'factory', inputs: { gravel: 4, bitumen: 2 }, outputs: { asphalt: 4 } },
  chemical_plant: { tier: 2, sector: 'factory', inputs: { crude_oil: 3, wood: 2 }, outputs: { chemicals: 3 } },
  fabric_clothes_factory: { tier: 3, sector: 'factory', inputs: { crops: 3, chemicals: 2 }, outputs: { clothes: 3 }, exportValue: 960 },

  // Wave 11 Track 11B — Age VI Robotics Economy
  robotics_factory: { tier: 3, sector: 'factory', inputs: { steel: 2, aluminum: 2, electronics: 2 }, outputs: { robotics: 2 }, exportValue: 2600 },
};

/**
 * Optional construction material consumption per building category.
 * When the required `steel` and `concrete` are available in the supply stockpile,
 * staged construction is accelerated by `speedMultiplier` (1.35x).
 */
export const BUILDING_MATERIAL_BONUS = {
  residential: { steel: 1, concrete: 2, speedMultiplier: 1.35 },
  commercial: { steel: 2, concrete: 2, speedMultiplier: 1.35 },
  office: { steel: 3, concrete: 3, speedMultiplier: 1.35 },
  civic: { steel: 2, concrete: 3, speedMultiplier: 1.35 },
  industrial: { steel: 3, concrete: 2, speedMultiplier: 1.35 },
  agriculture: { steel: 1, concrete: 1, speedMultiplier: 1.35 },
  mining: { steel: 2, concrete: 2, speedMultiplier: 1.35 },
};

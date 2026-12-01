/**
 * Raw-material supply chain & production catalog (pure static config — zero simulation or DOM imports).
 * Defines tiered resources, building production recipes, and optional construction material bonuses.
 */

/**
 * Ordered catalog of supply-chain resources across 3 tiers:
 *   Tier 1: Raw extracted / farmed materials
 *   Tier 2: Refined & intermediate industrial goods
 *   Tier 3: Finished consumer & commercial goods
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
  // js/simulation/supplyFreightBridge.js), and tier 1 keeps it out of the industrial recipe ordering.
  { id: 'fuel', name: 'Fuel', tier: 1, category: 'utility', unitValue: 80, unit: 'kl', color: '#f59e0b' },
];

/** Lookup map from resource id to resource spec object. */
export const SUPPLY_RESOURCE_BY_ID = Object.fromEntries(SUPPLY_RESOURCES.map((r) => [r.id, r]));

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
  // last cycle, rates WATER_PUMP_CAPACITY (600) for its network (see js/simulation/waterNetwork.js).
  // The sewage plant consumes sewage from storage for flavour and rates SEWAGE_PLANT_CAPACITY.
  water_pump: { tier: 1, sector: 'utility', inputs: {}, outputs: { water: 6 } },
  sewage_plant: { tier: 2, sector: 'utility', inputs: { sewage: 2 }, outputs: {} },

  // R11 Fuel — the Oil Refinery (`refinery`, js/config/industries.js) is still a map industry with the
  // classic OIL -> GOOD cargo chain, so no city building ticks this recipe yet; it is the target the
  // R5 industry bridge (and the city fuel refinery) will feed. Fuel itself is trucked to a fuel depot.
  refinery: { tier: 2, sector: 'factory', inputs: {}, outputs: { fuel: 4 } },
  // The city fuel refinery: coal-to-liquid, the only bulk energy resource the chain carries today.
  fuel_refinery: { tier: 2, sector: 'factory', inputs: { coal: 3 }, outputs: { fuel: 4 } },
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

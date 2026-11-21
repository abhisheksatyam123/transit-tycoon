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

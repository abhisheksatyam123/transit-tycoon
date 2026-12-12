/**
 * Phase 3A: Deposit-Enforced Extractors & Material-Gated Nation Construction.
 * Pure deterministic simulation module — ZERO DOM, ZERO Math.random, ZERO circular imports.
 */
import {
  DEPOSIT_BY_ID,
  validateExtractorPlacement,
  getDepositAt,
} from './deposits.js';
import { NATION_TECH_BY_ID } from '../config/nationEras.js';
import {
  isNationMode,
  isNationTechUnlocked,
  isNationBuildingUnlocked,
  getCurrentNationEra,
} from './nationProgress.js';
import { objectBlocks } from './trackRules.js';
import { markAreaDirty } from './map.js';

/** Default Stone-Age starter stockpile applied by `initNationConstruction` when empty. */
const STARTER_STOCKPILE = Object.freeze({
  timber: 30,
  stone: 20,
  clay: 15,
  food: 120,
});

/**
 * Ordered catalog of Nation-Mode buildings across all 6 eras:
 * `stone`, `bronze_iron`, `medieval_steam`, `industrial`, `electrical_oil`, `modern`.
 */
export const NATION_ERA_BUILDINGS = [
  // --- Era 0: Stone Age (starters, techId: null) ---
  {
    id: 'timber_camp',
    name: 'Timber Camp',
    eraId: 'stone',
    techId: null,
    category: 'extraction',
    footprint: [2, 1],
    depositRequired: 'timber',
    materials: { timber: 6, stone: 4 },
    buildWorkDays: 2,
    workers: 6,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { timber: 6 },
    consumes: {},
  },
  {
    id: 'flint_quarry',
    name: 'Flint & Stone Quarry',
    eraId: 'stone',
    techId: null,
    category: 'extraction',
    footprint: [2, 1],
    depositRequired: 'stone',
    materials: { timber: 8, stone: 2 },
    buildWorkDays: 2,
    workers: 8,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { stone: 5 },
    consumes: {},
  },
  {
    id: 'clay_pit',
    name: 'Clay Pit',
    eraId: 'stone',
    techId: null,
    category: 'extraction',
    footprint: [2, 1],
    depositRequired: 'clay',
    materials: { timber: 6, stone: 4 },
    buildWorkDays: 2,
    workers: 6,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { clay: 5 },
    consumes: {},
  },
  {
    id: 'mudbrick_huts',
    name: 'Mudbrick Huts',
    eraId: 'stone',
    techId: null,
    category: 'housing',
    footprint: [1, 1],
    depositRequired: null,
    materials: { timber: 6, clay: 8 },
    buildWorkDays: 2,
    workers: 0,
    educationTier: 'uneducated',
    residents: 12,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
  },
  {
    id: 'elder_circle',
    name: 'Elder Circle',
    eraId: 'stone',
    techId: null,
    category: 'research',
    footprint: [1, 1],
    depositRequired: null,
    materials: { timber: 8, stone: 6 },
    buildWorkDays: 3,
    workers: 4,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 2,
    produces: { food: 2 },
    consumes: {},
  },

  {
    id: 'grain_farm',
    name: 'Grain Farm',
    eraId: 'stone',
    techId: null,
    category: 'extraction',
    footprint: [2, 2],
    depositRequired: 'fertile',
    materials: { timber: 8, stone: 4 },
    buildWorkDays: 2,
    workers: 8,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { food: 14 },
    consumes: {},
    powerMW: 0,
  },
  {
    id: 'water_well',
    name: 'Village Water Well',
    eraId: 'stone',
    techId: null,
    category: 'utilities',
    footprint: [1, 1],
    depositRequired: null,
    materials: { stone: 6, timber: 4 },
    buildWorkDays: 2,
    workers: 2,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
    waterSupply: 35,
    powerMW: 0,
  },

  // --- Era 1: Bronze & Iron Age ---
  {
    id: 'copper_mine',
    name: 'Copper Mine',
    eraId: 'bronze_iron',
    techId: 'bronze_smelting',
    category: 'extraction',
    footprint: [2, 1],
    depositRequired: 'copper',
    materials: { timber: 12, stone: 10 },
    buildWorkDays: 4,
    workers: 10,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { copper_ore: 5 },
    consumes: {},
  },
  {
    id: 'bronze_foundry',
    name: 'Bronze Foundry',
    eraId: 'bronze_iron',
    techId: 'bronze_smelting',
    category: 'industry',
    footprint: [2, 1],
    depositRequired: null,
    materials: { stone: 14, clay: 10, timber: 8 },
    buildWorkDays: 4,
    workers: 12,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { bronze: 3 },
    consumes: { copper_ore: 4, timber: 2 },
  },
  {
    id: 'stone_granary',
    name: 'Stone Granary',
    eraId: 'bronze_iron',
    techId: 'masonry_roads',
    category: 'utilities',
    footprint: [1, 1],
    depositRequired: null,
    materials: { stone: 12, timber: 8, clay: 6 },
    buildWorkDays: 3,
    workers: 4,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { food: 4 },
    consumes: {},
  },

  {
    id: 'sawmill',
    name: 'Sawmill',
    eraId: 'bronze_iron',
    techId: 'bronze_smelting',
    category: 'industry',
    footprint: [2, 1],
    depositRequired: null,
    materials: { timber: 10, stone: 8 },
    buildWorkDays: 3,
    workers: 8,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { timber: 8 },
    consumes: {},
    powerMW: 0,
  },
  {
    id: 'brickworks',
    name: 'Brickworks',
    eraId: 'bronze_iron',
    techId: 'masonry_roads',
    category: 'industry',
    footprint: [2, 1],
    depositRequired: null,
    materials: { stone: 12, clay: 10, timber: 6 },
    buildWorkDays: 4,
    workers: 10,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { bricks: 6 },
    consumes: { clay: 6, timber: 2 },
    powerMW: 0,
  },
  {
    id: 'village_market',
    name: 'Village Market Hall',
    eraId: 'bronze_iron',
    techId: 'bronze_smelting',
    category: 'utilities',
    footprint: [2, 1],
    depositRequired: null,
    materials: { timber: 10, stone: 8, clay: 6 },
    buildWorkDays: 3,
    workers: 6,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
    marketCoverage: 80,
    powerMW: 0,
  },
  {
    id: 'storage_yard',
    name: 'Open Storage Yard',
    eraId: 'bronze_iron',
    techId: 'masonry_roads',
    category: 'utilities',
    footprint: [2, 2],
    depositRequired: null,
    materials: { timber: 12, stone: 12 },
    buildWorkDays: 3,
    workers: 6,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
    storageBonus: 250,
    powerMW: 0,
  },

  // --- Era 2: Medieval & Steam Age ---
  {
    id: 'coal_shaft',
    name: 'Coal Shaft',
    eraId: 'medieval_steam',
    techId: 'coal_mining_steam',
    category: 'extraction',
    footprint: [2, 2],
    depositRequired: 'coal',
    materials: { timber: 16, stone: 12 },
    buildWorkDays: 5,
    workers: 16,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { coal: 6 },
    consumes: {},
  },
  {
    id: 'iron_mine',
    name: 'Iron Mine',
    eraId: 'medieval_steam',
    techId: 'iron_forging',
    category: 'extraction',
    footprint: [2, 2],
    depositRequired: 'iron',
    materials: { timber: 14, stone: 14, bronze: 4 },
    buildWorkDays: 5,
    workers: 14,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { iron_ore: 6 },
    consumes: {},
  },
  {
    id: 'masonry_school',
    name: 'Masonry School',
    eraId: 'medieval_steam',
    techId: 'coal_mining_steam',
    category: 'education',
    footprint: [2, 1],
    depositRequired: null,
    materials: { stone: 18, timber: 12, clay: 10 },
    buildWorkDays: 5,
    workers: 8,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 24,
    researchPerDay: 3,
    produces: {},
    consumes: {},
  },

  {
    id: 'coal_power_plant',
    name: 'Coal Power Plant',
    eraId: 'medieval_steam',
    techId: 'coal_mining_steam',
    category: 'utilities',
    footprint: [3, 2],
    depositRequired: null,
    materials: { stone: 24, clay: 14, timber: 12 },
    buildWorkDays: 6,
    workers: 16,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { electricity: 45 },
    consumes: { coal: 4 },
    powerMW: 45,
  },
  {
    id: 'water_pump_tower',
    name: 'Water Pump & Tower',
    eraId: 'medieval_steam',
    techId: 'coal_mining_steam',
    category: 'utilities',
    footprint: [2, 1],
    depositRequired: null,
    materials: { bricks: 12, stone: 10, coal: 4 },
    buildWorkDays: 4,
    workers: 8,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
    waterSupply: 120,
    powerMW: 0,
  },
  {
    id: 'bakery_food_factory',
    name: 'Steam Bakery & Mill',
    eraId: 'medieval_steam',
    techId: 'coal_mining_steam',
    category: 'industry',
    footprint: [2, 1],
    depositRequired: null,
    materials: { bricks: 10, timber: 8, stone: 6 },
    buildWorkDays: 3,
    workers: 8,
    educationTier: 'uneducated',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { food: 22 },
    consumes: { coal: 1 },
    powerMW: 0,
  },

  // --- Era 3: Industrial Age ---
  {
    id: 'blast_furnace',
    name: 'Blast Furnace',
    eraId: 'industrial',
    techId: 'steam_locomotion',
    category: 'industry',
    footprint: [2, 2],
    depositRequired: null,
    materials: { stone: 20, clay: 14, timber: 10 },
    buildWorkDays: 6,
    workers: 20,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { iron: 4 },
    consumes: { iron_ore: 4, coal: 2 },
  },
  {
    id: 'brick_apartments',
    name: 'Brick Apartments',
    eraId: 'industrial',
    techId: 'steam_locomotion',
    category: 'housing',
    footprint: [2, 1],
    depositRequired: null,
    materials: { bricks: 18, timber: 14, iron: 6 },
    buildWorkDays: 5,
    workers: 0,
    educationTier: 'uneducated',
    residents: 40,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
  },
  {
    id: 'technical_university',
    name: 'Technical University',
    eraId: 'industrial',
    techId: 'bessemer_steel',
    category: 'education',
    footprint: [2, 2],
    depositRequired: null,
    materials: { stone: 24, clay: 18, steel: 10 },
    buildWorkDays: 7,
    workers: 18,
    educationTier: 'university',
    residents: 0,
    educationSeats: 60,
    researchPerDay: 6,
    produces: {},
    consumes: {},
  },
  {
    id: 'steel_mill',
    name: 'Steel Mill',
    eraId: 'industrial',
    techId: 'bessemer_steel',
    category: 'industry',
    footprint: [2, 2],
    depositRequired: null,
    materials: { stone: 24, iron: 16, clay: 12 },
    buildWorkDays: 7,
    workers: 28,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { steel: 4 },
    consumes: { iron: 4, coal: 3 },
    powerMW: -4,
  },

  {
    id: 'concrete_plant',
    name: 'Concrete Plant',
    eraId: 'industrial',
    techId: 'bessemer_steel',
    category: 'industry',
    footprint: [2, 2],
    depositRequired: null,
    materials: { stone: 20, iron: 12, clay: 10 },
    buildWorkDays: 6,
    workers: 16,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { concrete: 6 },
    consumes: { stone: 6, clay: 4, coal: 2 },
    powerMW: -4,
  },
  {
    id: 'vehicle_factory',
    name: 'Vehicle Factory',
    eraId: 'industrial',
    techId: 'bessemer_steel',
    category: 'industry',
    footprint: [3, 2],
    depositRequired: null,
    materials: { steel: 18, bricks: 14, iron: 10 },
    buildWorkDays: 7,
    workers: 24,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { vehicles: 3 },
    consumes: { steel: 4, coal: 2 },
    powerMW: -6,
  },
  {
    id: 'district_heating_plant',
    name: 'District Heating Plant',
    eraId: 'industrial',
    techId: 'bessemer_steel',
    category: 'utilities',
    footprint: [2, 2],
    depositRequired: null,
    materials: { bricks: 16, steel: 10, concrete: 8 },
    buildWorkDays: 5,
    workers: 12,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: { coal: 3 },
    heatingCapacity: 200,
    powerMW: -2,
  },
  {
    id: 'fire_station',
    name: 'Fire Brigade Station',
    eraId: 'industrial',
    techId: 'bessemer_steel',
    category: 'utilities',
    footprint: [2, 1],
    depositRequired: null,
    materials: { bricks: 14, steel: 8, timber: 6 },
    buildWorkDays: 4,
    workers: 10,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
    fireCoverage: 160,
    powerMW: -2,
  },
  {
    id: 'construction_office',
    name: 'Construction Office',
    eraId: 'industrial',
    techId: 'bessemer_steel',
    category: 'utilities',
    footprint: [2, 2],
    depositRequired: null,
    materials: { bricks: 16, steel: 12, concrete: 10 },
    buildWorkDays: 5,
    workers: 14,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
    convoyBonus: 2,
    capacityBonus: 0.35,
    powerMW: -2,
  },
  {
    id: 'border_customs_house',
    name: 'Border Customs House',
    eraId: 'industrial',
    techId: 'bessemer_steel',
    category: 'utilities',
    footprint: [2, 2],
    depositRequired: null,
    materials: { bricks: 16, steel: 12, concrete: 8 },
    buildWorkDays: 5,
    workers: 12,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
    customsActive: true,
    tradeValuePerDay: 2500,
    powerMW: -2,
  },

  // --- Era 4: Electrical & Oil Age ---
  {
    id: 'oil_derrick',
    name: 'Oil Derrick',
    eraId: 'electrical_oil',
    techId: 'internal_combustion',
    category: 'extraction',
    footprint: [2, 2],
    depositRequired: 'oil',
    materials: { steel: 14, timber: 10 },
    buildWorkDays: 5,
    workers: 12,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { oil: 6 },
    consumes: {},
  },
  {
    id: 'oil_refinery',
    name: 'Oil Refinery',
    eraId: 'electrical_oil',
    techId: 'internal_combustion',
    category: 'industry',
    footprint: [2, 2],
    depositRequired: null,
    materials: { steel: 24, stone: 18 },
    buildWorkDays: 7,
    workers: 24,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { fuel: 4 },
    consumes: { oil: 5 },
    powerMW: -4,
  },
  {
    id: 'prefab_panel_block',
    name: 'Prefab Panel Block',
    eraId: 'electrical_oil',
    techId: 'electrification',
    category: 'housing',
    footprint: [2, 2],
    depositRequired: null,
    materials: { prefab_panels: 16, concrete: 18, steel: 10 },
    buildWorkDays: 6,
    workers: 0,
    educationTier: 'uneducated',
    residents: 90,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
  },
  {
    id: 'research_institute',
    name: 'Research Institute',
    eraId: 'electrical_oil',
    techId: 'electrification',
    category: 'research',
    footprint: [2, 2],
    depositRequired: null,
    materials: { steel: 22, stone: 20, clay: 12 },
    buildWorkDays: 8,
    workers: 24,
    educationTier: 'university',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 14,
    produces: {},
    consumes: {},
    powerMW: -4,
  },
  {
    id: 'power_substation',
    name: 'Grid Substation',
    eraId: 'electrical_oil',
    techId: 'electrification',
    category: 'utilities',
    footprint: [1, 1],
    depositRequired: null,
    materials: { steel: 12, copper_ore: 8 },
    buildWorkDays: 4,
    workers: 6,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { electricity: 10 },
    consumes: { coal: 2 },
    powerMW: 10,
  },

  {
    id: 'oil_power_plant',
    name: 'Oil Power Plant',
    eraId: 'electrical_oil',
    techId: 'internal_combustion',
    category: 'utilities',
    footprint: [2, 2],
    depositRequired: null,
    materials: { steel: 20, concrete: 16 },
    buildWorkDays: 6,
    workers: 16,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { electricity: 90 },
    consumes: { fuel: 4 },
    powerMW: 90,
  },
  {
    id: 'prefab_factory',
    name: 'Prefab Panel Factory',
    eraId: 'electrical_oil',
    techId: 'electrification',
    category: 'industry',
    footprint: [2, 2],
    depositRequired: null,
    materials: { steel: 20, concrete: 18 },
    buildWorkDays: 7,
    workers: 20,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { prefab_panels: 5 },
    consumes: { concrete: 6, steel: 2 },
    powerMW: -8,
  },
  {
    id: 'consumer_goods_factory',
    name: 'Consumer Goods Factory',
    eraId: 'electrical_oil',
    techId: 'electrification',
    category: 'industry',
    footprint: [2, 2],
    depositRequired: null,
    materials: { steel: 18, concrete: 14, bricks: 10 },
    buildWorkDays: 7,
    workers: 22,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { consumer_goods: 6 },
    consumes: { timber: 3, steel: 2, fuel: 1 },
    powerMW: -6,
  },
  {
    id: 'water_treatment_plant',
    name: 'Water & Sewage Plant',
    eraId: 'electrical_oil',
    techId: 'electrification',
    category: 'utilities',
    footprint: [2, 2],
    depositRequired: null,
    materials: { concrete: 20, steel: 14, bricks: 10 },
    buildWorkDays: 6,
    workers: 16,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
    waterSupply: 320,
    sewageCapacity: 300,
    powerMW: -4,
  },
  {
    id: 'municipal_hospital',
    name: 'Municipal Hospital',
    eraId: 'electrical_oil',
    techId: 'electrification',
    category: 'utilities',
    footprint: [2, 2],
    depositRequired: null,
    materials: { bricks: 18, concrete: 16, steel: 12 },
    buildWorkDays: 6,
    workers: 20,
    educationTier: 'university',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
    healthCapacity: 240,
    powerMW: -4,
  },
  {
    id: 'bauxite_mine',
    name: 'Bauxite Mine',
    eraId: 'electrical_oil',
    techId: 'electrification',
    category: 'extraction',
    footprint: [2, 2],
    depositRequired: 'bauxite',
    materials: { steel: 14, concrete: 12, fuel: 4 },
    buildWorkDays: 5,
    workers: 16,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { bauxite: 6 },
    consumes: {},
    powerMW: -4,
  },
  {
    id: 'fuel_station',
    name: 'Regional Fuel Station',
    eraId: 'electrical_oil',
    techId: 'electrification',
    category: 'utilities',
    footprint: [2, 1],
    depositRequired: null,
    materials: { concrete: 12, steel: 10, fuel: 4 },
    buildWorkDays: 4,
    workers: 6,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: { fuel: 2 },
    fuelSupply: 120,
    convoySpeedBonus: 0.25,
    powerMW: -2,
  },
  {
    id: 'chemical_plant',
    name: 'Chemical & Plastics Plant',
    eraId: 'electrical_oil',
    techId: 'electrification',
    category: 'industry',
    footprint: [2, 2],
    depositRequired: null,
    materials: { concrete: 18, steel: 16, bricks: 10 },
    buildWorkDays: 5,
    workers: 18,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { chemicals: 5 },
    consumes: { oil: 3, coal: 2 },
    powerMW: -6,
  },

  // --- Era 5: Modern Age ---
  {
    id: 'uranium_mine',
    name: 'Uranium Mine',
    eraId: 'modern',
    techId: 'semiconductor_fab',
    category: 'extraction',
    footprint: [2, 2],
    depositRequired: 'uranium',
    materials: { steel: 30, stone: 20 },
    buildWorkDays: 8,
    workers: 22,
    educationTier: 'university',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { uranium_ore: 4 },
    consumes: {},
  },
  {
    id: 'modern_highrise',
    name: 'Modern Highrise',
    eraId: 'modern',
    techId: 'semiconductor_fab',
    category: 'housing',
    footprint: [2, 2],
    depositRequired: null,
    materials: { concrete: 28, steel: 24, electronics: 10 },
    buildWorkDays: 8,
    workers: 0,
    educationTier: 'uneducated',
    residents: 160,
    educationSeats: 0,
    researchPerDay: 0,
    produces: {},
    consumes: {},
  },
  {
    id: 'nuclear_research_lab',
    name: 'Nuclear Research Lab',
    eraId: 'modern',
    techId: 'computing_networks',
    category: 'research',
    footprint: [2, 2],
    depositRequired: null,
    materials: { concrete: 30, steel: 28, electronics: 14, aluminum: 8 },
    buildWorkDays: 10,
    workers: 32,
    educationTier: 'university',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 24,
    produces: {},
    consumes: {},
    powerMW: -8,
  },
  {
    id: 'electronics_fab',
    name: 'Electronics Fab',
    eraId: 'modern',
    techId: 'semiconductor_fab',
    category: 'industry',
    footprint: [2, 2],
    depositRequired: null,
    materials: { concrete: 24, steel: 20, prefab_panels: 10 },
    buildWorkDays: 9,
    workers: 28,
    educationTier: 'university',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { electronics: 5 },
    consumes: { copper_ore: 4, fuel: 2 },
    powerMW: -12,
  },
  {
    id: 'nuclear_power_plant',
    name: 'Nuclear Power Plant',
    eraId: 'modern',
    techId: 'computing_networks',
    category: 'utilities',
    footprint: [3, 3],
    depositRequired: null,
    materials: { concrete: 36, steel: 30, electronics: 12, aluminum: 12 },
    buildWorkDays: 10,
    workers: 30,
    educationTier: 'university',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { electricity: 250 },
    consumes: { uranium_ore: 2 },
    powerMW: 250,
  },
  {
    id: 'aluminum_smelter',
    name: 'Aluminum Smelter',
    eraId: 'modern',
    techId: 'interstate_highways',
    category: 'industry',
    footprint: [2, 2],
    depositRequired: null,
    materials: { concrete: 22, steel: 18, prefab_panels: 8 },
    buildWorkDays: 6,
    workers: 22,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { aluminum: 4 },
    consumes: { bauxite: 4, coal: 2 },
    powerMW: -10,
  },
  {
    id: 'solar_wind_farm',
    name: 'Solar & Wind Array',
    eraId: 'modern',
    techId: 'semiconductor_fab',
    category: 'utilities',
    footprint: [3, 2],
    depositRequired: null,
    materials: { aluminum: 12, steel: 14, electronics: 8, concrete: 10 },
    buildWorkDays: 5,
    workers: 6,
    educationTier: 'basic',
    residents: 0,
    educationSeats: 0,
    researchPerDay: 0,
    produces: { electricity: 65 },
    consumes: {},
    powerMW: 65,
    cleanEnergy: true,
  },
];

/** Lookup map from building id -> building definition. */
export const NATION_BUILDING_BY_ID = Object.fromEntries(
  NATION_ERA_BUILDINGS.map((b) => [b.id, b]),
);

/** Round a numeric value cleanly to 3 decimal places for deterministic simulation arithmetic. */
function round3(v) {
  return Math.round(v * 1000) / 1000;
}

/**
 * Normalize a deposit richness value into `[0.2, 1.0]`.
 * Accepts either normalized floats (`0.2..1.0`) or integer tile richness (`20..100` from `deposits.js`).
 */
function normalizeRichness(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1;
  const scaled = raw > 1 ? raw / 100 : raw;
  const clamped = Math.max(0.2, Math.min(1, scaled));
  return round3(clamped);
}

/** True if two axis-aligned tile footprints overlap. */
function footprintsOverlap(x1, y1, w1, h1, x2, y2, w2, h2) {
  return x1 < x2 + w2 && x1 + w1 > x2 && y1 < y2 + h2 && y1 + h1 > y2;
}

/** Resolve `[w, h]` footprint for an existing building or construction site entry. */
function getItemFootprint(item) {
  if (item && Array.isArray(item.footprint) && item.footprint.length >= 2) {
    return [Math.max(1, item.footprint[0] | 0), Math.max(1, item.footprint[1] | 0)];
  }
  const def = item && NATION_BUILDING_BY_ID[item.buildingId];
  if (def && Array.isArray(def.footprint)) {
    return [Math.max(1, def.footprint[0] | 0), Math.max(1, def.footprint[1] | 0)];
  }
  return [1, 1];
}

/** Compute the minimum delivered/required ratio in `[0, 1]` across all required materials of a site. */
function computeMinMaterialRatio(site) {
  const required = site && site.required ? site.required : {};
  const delivered = site && site.delivered ? site.delivered : {};
  const keys = Object.keys(required);
  if (keys.length === 0) return 1;

  let minRatio = 1;
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const req = required[resId];
    if (!(req > 0)) continue;
    const del = delivered[resId] || 0;
    const ratio = Math.max(0, Math.min(1, del / req));
    if (ratio < minRatio) minRatio = ratio;
  }
  return minRatio;
}

/** True when all required materials for a construction site have been delivered. */
function isSiteMaterialsComplete(site) {
  return computeMinMaterialRatio(site) >= 1 - 1e-9;
}

/** Cancel in-transit Nation convoys targeting `siteId` and refund their cargo to `state.nationStockpile`. */
function cancelAndRefundConvoysForSite(state, siteId) {
  if (!state || !Array.isArray(state.nationConvoys) || siteId == null) return;
  const kept = [];
  for (let i = 0; i < state.nationConvoys.length; i++) {
    const c = state.nationConvoys[i];
    if (!c) continue;
    if (c.siteId !== siteId && c.targetSiteId !== siteId) {
      kept.push(c);
      continue;
    }
    if (!state.nationStockpile || typeof state.nationStockpile !== 'object' || Array.isArray(state.nationStockpile)) {
      state.nationStockpile = {};
    }
    if (c.cargo && typeof c.cargo === 'object') {
      for (const [resId, qty] of Object.entries(c.cargo)) {
        const amt = Number(qty);
        if (Number.isFinite(amt) && amt > 0) {
          state.nationStockpile[resId] = round3((Number(state.nationStockpile[resId]) || 0) + amt);
        }
      }
    }
    if (typeof c.resourceId === 'string' && c.resourceId.length > 0) {
      const amt = Number(c.qty);
      if (Number.isFinite(amt) && amt > 0) {
        state.nationStockpile[c.resourceId] = round3((Number(state.nationStockpile[c.resourceId]) || 0) + amt);
      }
    }
  }
  state.nationConvoys = kept;
}

/** Pull available materials from `state.nationStockpile` into `site.delivered` up to `site.required`. */
function pullStockpileIntoSite(state, site) {
  if (!state || !state.nationStockpile || !site || !site.required) return;
  const stockpile = state.nationStockpile;
  const keys = Object.keys(site.required);
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const req = site.required[resId];
    if (!(req > 0)) continue;
    const have = site.delivered[resId] || 0;
    const need = Math.max(0, req - have);
    if (need <= 0) continue;
    const avail = stockpile[resId] || 0;
    if (avail <= 0) continue;
    const take = Math.min(need, avail);
    stockpile[resId] = round3(Math.max(0, avail - take));
    site.delivered[resId] = round3(have + take);
  }
}

/**
 * Idempotently initialize Nation Construction state on `state`.
 * Seeds a modest Stone-Age starter stockpile `{ timber: 30, stone: 20, clay: 15, food: 40 }`
 * when `state.nationStockpile` is absent or empty.
 *
 * @param {object} state game state
 * @returns {object|null}
 */
/** Increment `state.nationVersion` whenever Nation structures mutate. */
function bumpNationVersion(state) {
  if (!state || typeof state !== 'object') return;
  state.nationVersion = (state.nationVersion || 0) + 1;
}

/** Stamp `tile.building` across `[fw, fh]` for a Nation building or construction site. */
function stampNationFootprint(map, x, y, fw, fh, type, id, buildingId) {
  if (!map || !Array.isArray(map.tiles)) return;
  let stamped = false;
  for (let dy = 0; dy < fh; dy++) {
    for (let dx = 0; dx < fw; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
      const tile = map.tiles[ty * map.width + tx];
      if (!tile) continue;
      tile.building = { type, id, buildingId, ox: x, oy: y, dx, dy, fw, fh };
      stamped = true;
    }
  }
  if (stamped) markAreaDirty(map, { x0: x, y0: y, x1: x + fw - 1, y1: y + fh - 1 });
}

/** Clear `tile.building = null` across `[fw, fh]` for a removed Nation structure. */
function clearNationFootprint(map, x, y, fw, fh, id) {
  if (!map || !Array.isArray(map.tiles)) return;
  let cleared = false;
  for (let dy = 0; dy < fh; dy++) {
    for (let dx = 0; dx < fw; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
      const tile = map.tiles[ty * map.width + tx];
      if (!tile) continue;
      const tb = tile.building;
      if (
        tb &&
        (tb.type === 'nation' || tb.type === 'nation_site') &&
        (id == null || tb.id == null || tb.id === id)
      ) {
        tile.building = null;
        cleared = true;
      }
    }
  }
  if (cleared) markAreaDirty(map, { x0: x, y0: y, x1: x + fw - 1, y1: y + fh - 1 });
}

export function initNationConstruction(state) {
  if (!state) return null;

  if (
    !state.nationStockpile ||
    typeof state.nationStockpile !== 'object' ||
    Array.isArray(state.nationStockpile) ||
    Object.keys(state.nationStockpile).length === 0
  ) {
    state.nationStockpile = { ...STARTER_STOCKPILE };
  }

  if (!Array.isArray(state.nationBuildings)) {
    state.nationBuildings = [];
  }

  if (!Array.isArray(state.nationConstructionSites)) {
    state.nationConstructionSites = [];
  }

  if (
    typeof state.nextNationBuildingId !== 'number' ||
    !Number.isFinite(state.nextNationBuildingId) ||
    state.nextNationBuildingId < 1
  ) {
    state.nextNationBuildingId = 1;
  }

  if (!state.nationPower || typeof state.nationPower !== 'object') {
    state.nationPower = { generatedMW: 0, demandMW: 0, ratio: 1 };
  }

  if (!state.nationServices || typeof state.nationServices !== 'object' || Array.isArray(state.nationServices)) {
    const popTotal = state.nationPop && Number.isFinite(Number(state.nationPop.total))
      ? Math.max(0, Number(state.nationPop.total))
      : 0;
    const waterDemand = round3(popTotal);
    const ratioForZeroSupply = popTotal > 0 ? 0 : 1;
    state.nationServices = {
      waterSupply: 0,
      waterDemand,
      waterRatio: ratioForZeroSupply,
      sewageCapacity: 0,
      sewageRatio: ratioForZeroSupply,
      heatingCapacity: 0,
      heatingRatio: ratioForZeroSupply,
      healthCapacity: 0,
      healthRatio: ratioForZeroSupply,
      fireCoverage: 0,
      marketCoverage: 0,
      storageCap: 500,
      fuelStationActive: false,
      customsExportPerDay: 0,
    };
  }

  return {
    nationStockpile: state.nationStockpile,
    nationBuildings: state.nationBuildings,
    nationConstructionSites: state.nationConstructionSites,
    nextNationBuildingId: state.nextNationBuildingId,
    nationPower: state.nationPower,
    nationServices: state.nationServices,
  };
}

/**
 * Validate placement of a Nation-Mode building at `(x, y)`.
 * Verifies:
 * 1. Building exists in `NATION_BUILDING_BY_ID`.
 * 2. Tech is unlocked when `isNationMode(state)` is true.
 * 3. Footprint lies within map bounds and on non-water land tiles.
 * 4. No overlap with existing `state.nationBuildings` or `state.nationConstructionSites`.
 * 5. If `depositRequired` is set, enforces a matching geological deposit via
 *    `validateExtractorPlacement` and `getDepositAt`.
 *
 * @param {object} state
 * @param {string} buildingId
 * @param {number} x
 * @param {number} y
 * @returns {{ok:boolean, reason:string|null, depositRichness:number|null, yieldMultiplier:number}}
 */
export function validateNationBuildingPlacement(state, buildingId, x, y) {
  const def = NATION_BUILDING_BY_ID[buildingId];
  if (!def) {
    return { ok: false, reason: 'unknown_building', depositRichness: null, yieldMultiplier: 0 };
  }

  // Tech gating in Nation Mode
  if (isNationMode(state)) {
    if (def.techId !== null) {
      if (!NATION_TECH_BY_ID[def.techId] || !isNationTechUnlocked(state, def.techId)) {
        return { ok: false, reason: 'tech_locked', depositRichness: null, yieldMultiplier: 0 };
      }
    }
    if (!isNationBuildingUnlocked(state, buildingId)) {
      return { ok: false, reason: 'tech_locked', depositRichness: null, yieldMultiplier: 0 };
    }
  }

  const map = state && state.map;
  const fw = Math.max(1, def.footprint[0] | 0);
  const fh = Math.max(1, def.footprint[1] | 0);

  if (
    !map ||
    !Array.isArray(map.tiles) ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x + fw > map.width ||
    y + fh > map.height
  ) {
    return { ok: false, reason: 'out_of_bounds', depositRichness: null, yieldMultiplier: 0 };
  }

  // Land tile & obstruction check across footprint
  for (let dy = 0; dy < fh; dy++) {
    for (let dx = 0; dx < fw; dx++) {
      const tile = map.tiles[(y + dy) * map.width + (x + dx)];
      if (!tile || tile.terrain === 'water') {
        return { ok: false, reason: 'water_tile', depositRichness: null, yieldMultiplier: 0 };
      }
      if (
        tile.building ||
        tile.road ||
        tile.rail ||
        tile.tram ||
        tile.canal ||
        tile.lock ||
        tile.aqueduct ||
        tile.tunnel ||
        tile.tunnelPortal ||
        tile.bridgeDeck !== undefined ||
        tile.playerBridge ||
        objectBlocks(tile)
      ) {
        return { ok: false, reason: 'tile_occupied', depositRichness: null, yieldMultiplier: 0 };
      }
    }
  }

  // Overlap check against completed buildings and active construction sites
  const existingBuildings = Array.isArray(state.nationBuildings) ? state.nationBuildings : [];
  for (let i = 0; i < existingBuildings.length; i++) {
    const b = existingBuildings[i];
    if (!b) continue;
    const [bw, bh] = getItemFootprint(b);
    if (footprintsOverlap(x, y, fw, fh, b.x, b.y, bw, bh)) {
      return { ok: false, reason: 'tile_occupied', depositRichness: null, yieldMultiplier: 0 };
    }
  }

  const existingSites = Array.isArray(state.nationConstructionSites) ? state.nationConstructionSites : [];
  for (let i = 0; i < existingSites.length; i++) {
    const s = existingSites[i];
    if (!s) continue;
    const [sw, sh] = getItemFootprint(s);
    if (footprintsOverlap(x, y, fw, fh, s.x, s.y, sw, sh)) {
      return { ok: false, reason: 'tile_occupied', depositRichness: null, yieldMultiplier: 0 };
    }
  }

  // Deposit enforcement for extractors
  if (def.depositRequired) {
    const depSpec = DEPOSIT_BY_ID[def.depositRequired];
    if (!depSpec && def.depositRequired !== 'uranium') {
      return { ok: false, reason: 'invalid_deposit_type', depositRichness: 0, yieldMultiplier: 0 };
    }

    // Consult deposits.js extractor validator for registered extractors
    if (depSpec && def.depositRequired !== 'uranium') {
      const extCheck = validateExtractorPlacement(map, buildingId, x, y, fw, fh);
      if (!extCheck.ok) {
        let hasWrongDeposit = false;
        for (let dy = 0; dy < fh; dy++) {
          for (let dx = 0; dx < fw; dx++) {
            const dep = getDepositAt(map, x + dx, y + dy);
            if (dep && dep.type !== def.depositRequired) hasWrongDeposit = true;
          }
        }
        return {
          ok: false,
          reason: hasWrongDeposit ? 'wrong_deposit' : 'missing_deposit',
          depositRichness: 0,
          yieldMultiplier: 0,
        };
      }
    }

    // Scan footprint with getDepositAt so every building with depositRequired is strictly enforced
    let bestRawRichness = 0;
    let hasWrongDeposit = false;
    for (let dy = 0; dy < fh; dy++) {
      for (let dx = 0; dx < fw; dx++) {
        const dep = getDepositAt(map, x + dx, y + dy);
        if (!dep) continue;
        if (dep.type === def.depositRequired) {
          if (dep.richness > bestRawRichness) bestRawRichness = dep.richness;
        } else {
          hasWrongDeposit = true;
        }
      }
    }

    if (!(bestRawRichness > 0)) {
      return {
        ok: false,
        reason: hasWrongDeposit ? 'wrong_deposit' : 'missing_deposit',
        depositRichness: 0,
        yieldMultiplier: 0,
      };
    }

    const depositRichness = normalizeRichness(bestRawRichness);
    return {
      ok: true,
      reason: null,
      depositRichness,
      yieldMultiplier: depositRichness,
    };
  }

  return {
    ok: true,
    reason: null,
    depositRichness: null,
    yieldMultiplier: 1,
  };
}

/**
 * Validate placement and start a material-gated construction site in `state.nationConstructionSites`.
 *
 * @param {object} state
 * @param {string} buildingId
 * @param {number} x
 * @param {number} y
 * @param {{pullFromStockpile?:boolean}} [opts={}]
 * @returns {{ok:boolean, site:object|null, reason:string|null}}
 */
export function startNationConstruction(state, buildingId, x, y, opts = {}) {
  initNationConstruction(state);

  const validation = validateNationBuildingPlacement(state, buildingId, x, y);
  if (!validation.ok) {
    return { ok: false, site: null, reason: validation.reason };
  }

  const def = NATION_BUILDING_BY_ID[buildingId];
  const fw = Math.max(1, def.footprint[0] | 0);
  const fh = Math.max(1, def.footprint[1] | 0);
  const map = state && state.map;
  if (map && Array.isArray(map.tiles)) {
    for (let dy = 0; dy < fh; dy++) {
      for (let dx = 0; dx < fw; dx++) {
        const tile = map.tiles[(y + dy) * map.width + (x + dx)];
        if (!tile) continue;
        tile.trees = 0;
        if (tile.terrain === 'forest') {
          tile.terrain = 'grass';
        }
      }
    }
  }

  const required = { ...def.materials };
  const delivered = {};
  const keys = Object.keys(required);
  for (let i = 0; i < keys.length; i++) {
    delivered[keys[i]] = 0;
  }

  const id = `nb_${state.nextNationBuildingId++}`;
  const site = {
    id,
    buildingId,
    x,
    y,
    footprint: [def.footprint[0], def.footprint[1]],
    required,
    delivered,
    progress: 0,
    workDone: 0,
    buildWorkDays: def.buildWorkDays,
    status: 'awaiting_materials',
    depositRichness: validation.depositRichness,
    yieldMultiplier: validation.yieldMultiplier,
  };

  if (opts.pullFromStockpile !== false) {
    pullStockpileIntoSite(state, site);
    if (opts.pullFromStockpile === true && isSiteMaterialsComplete(site)) {
      site.status = 'constructing';
    }
  }

  stampNationFootprint(map, x, y, fw, fh, 'nation_site', site.id, buildingId);
  state.nationConstructionSites.push(site);
  bumpNationVersion(state);
  return { ok: true, site, reason: null };
}

/**
 * Demolish a Nation building or construction site by id (e.g. `'nb_1'`) or tile `{ x, y }` / `tile.building`.
 * Clears `tile.building = null` across its `[fw, fh]` footprint and increments `state.nationVersion`.
 *
 * @param {object} state
 * @param {string|{id?:string,x?:number,y?:number}} idOrTile
 * @returns {{ok:true,id:string,kind:'nation'|'nation_site'}|{ok:false,error:string}}
 */
export function demolishNationStructure(state, idOrTile) {
  if (!state || typeof state !== 'object') {
    return { ok: false, error: 'Invalid game state' };
  }

  const buildings = Array.isArray(state.nationBuildings) ? state.nationBuildings : [];
  const sites = Array.isArray(state.nationConstructionSites) ? state.nationConstructionSites : [];
  const map = state.map;

  let targetId = null;
  let tx = null;
  let ty = null;

  if (typeof idOrTile === 'string') {
    targetId = idOrTile;
  } else if (idOrTile && typeof idOrTile === 'object') {
    if (typeof idOrTile.id === 'string') targetId = idOrTile.id;
    if (Number.isInteger(idOrTile.x) && Number.isInteger(idOrTile.y)) {
      tx = idOrTile.x;
      ty = idOrTile.y;
      if (!targetId && map && Array.isArray(map.tiles) && tx >= 0 && ty >= 0 && tx < map.width && ty < map.height) {
        const tb = map.tiles[ty * map.width + tx]?.building;
        if (tb && (tb.type === 'nation' || tb.type === 'nation_site') && typeof tb.id === 'string') {
          targetId = tb.id;
        }
      }
    }
  }

  const findIndexIn = (list) => {
    if (targetId != null) {
      const idx = list.findIndex((item) => item && item.id === targetId);
      if (idx >= 0) return idx;
    }
    if (tx !== null && ty !== null) {
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item) continue;
        const [fw, fh] = getItemFootprint(item);
        if (tx >= item.x && tx < item.x + fw && ty >= item.y && ty < item.y + fh) {
          return i;
        }
      }
    }
    return -1;
  };

  const bIdx = findIndexIn(buildings);
  if (bIdx >= 0) {
    const [removed] = buildings.splice(bIdx, 1);
    const [fw, fh] = getItemFootprint(removed);
    clearNationFootprint(map, removed.x, removed.y, fw, fh, removed.id);
    cancelAndRefundConvoysForSite(state, removed.id);
    if (state.nationPop && state.nationPop.staffingByBuildingId && typeof state.nationPop.staffingByBuildingId === 'object') {
      delete state.nationPop.staffingByBuildingId[removed.id];
    }
    bumpNationVersion(state);
    return { ok: true, id: removed.id, kind: 'nation', buildingId: removed.buildingId, removed };
  }

  const sIdx = findIndexIn(sites);
  if (sIdx >= 0) {
    const [removed] = sites.splice(sIdx, 1);
    const [fw, fh] = getItemFootprint(removed);
    clearNationFootprint(map, removed.x, removed.y, fw, fh, removed.id);
    if (removed && removed.delivered && typeof removed.delivered === 'object') {
      if (!state.nationStockpile || typeof state.nationStockpile !== 'object' || Array.isArray(state.nationStockpile)) {
        state.nationStockpile = {};
      }
      for (const [resId, qty] of Object.entries(removed.delivered)) {
        const amt = Number(qty);
        if (Number.isFinite(amt) && amt > 0) {
          state.nationStockpile[resId] = round3((Number(state.nationStockpile[resId]) || 0) + amt);
        }
      }
    }
    cancelAndRefundConvoysForSite(state, removed.id);
    bumpNationVersion(state);
    return { ok: true, id: removed.id, kind: 'nation_site', buildingId: removed.buildingId, removed };
  }

  return { ok: false, error: 'Nation structure not found' };
}

/**
 * Deliver physical materials directly to a construction site, capped at `site.required[resourceId]`.
 *
 * @param {object} state
 * @param {string} siteId
 * @param {string} resourceId
 * @param {number} qty
 * @returns {{delivered:number, remaining:number}}
 */
export function deliverMaterialsToSite(state, siteId, resourceId, qty) {
  if (!state || !Array.isArray(state.nationConstructionSites)) {
    return { delivered: 0, remaining: 0 };
  }

  let site = null;
  for (let i = 0; i < state.nationConstructionSites.length; i++) {
    if (state.nationConstructionSites[i] && state.nationConstructionSites[i].id === siteId) {
      site = state.nationConstructionSites[i];
      break;
    }
  }
  if (!site || !site.required || !Object.prototype.hasOwnProperty.call(site.required, resourceId)) {
    return { delivered: 0, remaining: 0 };
  }

  const req = site.required[resourceId];
  const current = site.delivered[resourceId] || 0;
  const need = Math.max(0, req - current);
  if (!(qty > 0) || need <= 0) {
    return { delivered: 0, remaining: round3(need) };
  }

  const delivered = round3(Math.min(need, qty));
  site.delivered[resourceId] = round3(current + delivered);
  const remaining = round3(Math.max(0, req - site.delivered[resourceId]));
  return { delivered, remaining };
}

/**
 * Compute deterministic daily output map for an extractor scaled by deposit richness (`0.2..1.0`),
 * staffing ratio, and era bonus.
 *
 * @param {object} buildingDef
 * @param {number} depositRichness normalized `0.2..1.0` or raw `20..100`
 * @param {number} [staffingRatio=1]
 * @param {number} [eraBonus=1]
 * @returns {Record<string, number>}
 */
export function computeExtractorOutput(buildingDef, depositRichness, staffingRatio = 1, eraBonus = 1) {
  if (!buildingDef || !buildingDef.produces || typeof buildingDef.produces !== 'object') {
    return {};
  }

  const richness = normalizeRichness(depositRichness);
  const staff = typeof staffingRatio === 'number' && Number.isFinite(staffingRatio)
    ? Math.max(0, staffingRatio)
    : 1;
  const bonus = typeof eraBonus === 'number' && Number.isFinite(eraBonus)
    ? Math.max(0, eraBonus)
    : 1;

  const out = {};
  const keys = Object.keys(buildingDef.produces);
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const base = buildingDef.produces[resId];
    if (!(base > 0)) continue;
    out[resId] = round3(base * richness * staff * bonus);
  }
  return out;
}

/**
 * Execute one daily Nation Construction & Production tick:
 * 1. Pulls newly available materials from `state.nationStockpile` into active sites (unless disabled).
 * 2. Advances `workDone` and `progress` strictly capped by the minimum delivered material ratio
 *    across all required materials (0 materials => 0 progress).
 * 3. Completes sites reaching `progress >= 1` into `state.nationBuildings`.
 * 4. Ticks completed extractors, industries, and utilities to produce into `state.nationStockpile`
 *    (consuming inputs when required).
 *
 * @param {object} state
 * @param {{workPerDay?:number, staffingRatio?:number, eraBonus?:number, pullFromStockpile?:boolean}} [opts={}]
 * @returns {{completed:object[], produced:Record<string,number>, consumed:Record<string,number>, eraId:string}}
 */
export function tickNationConstructionDaily(state, opts = {}) {
  initNationConstruction(state);

  const workPerDay = typeof opts.workPerDay === 'number' && Number.isFinite(opts.workPerDay)
    ? Math.max(0, opts.workPerDay)
    : 1;
  const staffingRatio = typeof opts.staffingRatio === 'number' && Number.isFinite(opts.staffingRatio)
    ? Math.max(0, opts.staffingRatio)
    : 1;
  const eraBonus = typeof opts.eraBonus === 'number' && Number.isFinite(opts.eraBonus)
    ? Math.max(0, opts.eraBonus)
    : 1;
  const shouldPull = opts.pullFromStockpile !== false;

  const currentEra = getCurrentNationEra(state);
  const completed = [];
  const remainingSites = [];

  // 1-3: Advance material-gated construction sites
  for (let i = 0; i < state.nationConstructionSites.length; i++) {
    const site = state.nationConstructionSites[i];
    if (!site) continue;
    const def = NATION_BUILDING_BY_ID[site.buildingId];
    if (!def) continue;

    if (shouldPull) {
      pullStockpileIntoSite(state, site);
    }

    const minRatio = computeMinMaterialRatio(site);
    const totalWork = def.buildWorkDays > 0 ? def.buildWorkDays : 1;

    if (minRatio <= 0) {
      site.workDone = 0;
      site.progress = 0;
      site.status = 'awaiting_materials';
      remainingSites.push(site);
      continue;
    }

    const maxWorkAllowed = totalWork * minRatio;
    site.workDone = round3(Math.min(maxWorkAllowed, (site.workDone || 0) + workPerDay));
    site.progress = round3(Math.min(minRatio, site.workDone / totalWork));

    if (site.progress >= 1 - 1e-9 && minRatio >= 1 - 1e-9) {
      site.workDone = totalWork;
      site.progress = 1;
      site.status = 'complete';

      const building = {
        id: site.id,
        buildingId: site.buildingId,
        x: site.x,
        y: site.y,
        footprint: site.footprint ? [site.footprint[0], site.footprint[1]] : [def.footprint[0], def.footprint[1]],
        eraId: def.eraId,
        category: def.category,
        depositRichness: site.depositRichness,
        yieldMultiplier: site.yieldMultiplier,
        researchPerDay: def.researchPerDay || 0,
        stage: 3,
      };
      const [bfw, bfh] = getItemFootprint(building);
      stampNationFootprint(state.map, building.x, building.y, bfw, bfh, 'nation', building.id, building.buildingId);
      state.nationBuildings.push(building);
      completed.push(building);
    } else {
      site.status = minRatio < 1 ? 'awaiting_materials' : 'under_construction';
      remainingSites.push(site);
    }
  }

  state.nationConstructionSites = remainingSites;
  if (completed.length > 0) {
    bumpNationVersion(state);
  }

  // 4: Daily production & power grid enforcement
  const produced = {};
  const consumed = {};
  const stockpile = state.nationStockpile;

  let generatedMW = 0;
  let demandMW = 0;

  // Precompute stockpile storage capacity before production so storage_yard enforces & expands capacity
  let storageCap = 500;
  for (let i = 0; i < state.nationBuildings.length; i++) {
    const b = state.nationBuildings[i];
    if (!b) continue;
    const def = NATION_BUILDING_BY_ID[b.buildingId];
    if (def && def.storageBonus > 0) {
      storageCap += round3(def.storageBonus);
    }
  }
  storageCap = round3(storageCap);

  const hasStaffingMap = Boolean(opts.staffingByBuildingId && typeof opts.staffingByBuildingId === 'object');
  const resolveBuildingStaffing = (b, def) => {
    let raw;
    if (hasStaffingMap) {
      const rec = opts.staffingByBuildingId[b.id];
      if (rec !== undefined && rec !== null) {
        raw = typeof rec === 'object' ? rec.staffingRatio : rec;
      } else {
        raw = def.workers > 0 ? 0 : 1;
      }
    } else {
      raw = staffingRatio;
    }
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.max(0, raw);
    }
    return def.workers > 0 ? 0 : 1;
  };

  const runBuildingProduction = (b, def, powerScale) => {
    const prodKeys = def.produces ? Object.keys(def.produces) : [];
    const buildingStaffing = resolveBuildingStaffing(b, def);

    let effRatio = buildingStaffing * powerScale;
    if (effRatio <= 0) return 0;

    const consumeKeys = def.consumes ? Object.keys(def.consumes) : [];
    if (consumeKeys.length > 0) {
      for (let j = 0; j < consumeKeys.length; j++) {
        const inRes = consumeKeys[j];
        const reqQty = def.consumes[inRes];
        if (!(reqQty > 0)) continue;
        const avail = stockpile[inRes] || 0;
        const possible = avail / reqQty;
        if (possible < effRatio) effRatio = possible;
      }
      if (effRatio <= 0) return 0;

      for (let j = 0; j < consumeKeys.length; j++) {
        const inRes = consumeKeys[j];
        const reqQty = def.consumes[inRes];
        if (!(reqQty > 0)) continue;
        const used = round3(reqQty * effRatio);
        stockpile[inRes] = round3(Math.max(0, (stockpile[inRes] || 0) - used));
        consumed[inRes] = round3((consumed[inRes] || 0) + used);
      }
    }

    if (effRatio <= 0) return 0;
    if (prodKeys.length === 0) return effRatio;

    let outputs;
    if (def.depositRequired) {
      const richness = b.depositRichness != null ? b.depositRichness : 1;
      outputs = computeExtractorOutput(def, richness, effRatio, eraBonus);
    } else {
      outputs = {};
      for (let j = 0; j < prodKeys.length; j++) {
        const outRes = prodKeys[j];
        const baseQty = def.produces[outRes];
        if (!(baseQty > 0)) continue;
        outputs[outRes] = round3(baseQty * effRatio * eraBonus);
      }
    }

    const outKeys = Object.keys(outputs);
    for (let j = 0; j < outKeys.length; j++) {
      const outRes = outKeys[j];
      const qty = outputs[outRes];
      if (!(qty > 0)) continue;
      if (outRes !== 'electricity') {
        stockpile[outRes] = round3(Math.min(storageCap, (stockpile[outRes] || 0) + qty));
      }
      produced[outRes] = round3((produced[outRes] || 0) + qty);
    }

    return effRatio;
  };

  // 4A: Run power plants (powerMW > 0) first & sum staffing-scaled grid demand (powerMW < 0)
  for (let i = 0; i < state.nationBuildings.length; i++) {
    const b = state.nationBuildings[i];
    if (!b) continue;
    const def = NATION_BUILDING_BY_ID[b.buildingId];
    if (!def) continue;
    const mw = typeof def.powerMW === 'number' ? def.powerMW : 0;
    if (mw < 0) {
      const buildingStaffing = resolveBuildingStaffing(b, def);
      demandMW += round3(Math.abs(mw) * buildingStaffing);
    } else if (mw > 0) {
      const effRatio = runBuildingProduction(b, def, 1);
      if (effRatio > 0) {
        generatedMW += round3(mw * effRatio);
      }
    }
  }

  const powerRatio = demandMW > 0 ? round3(Math.min(1, generatedMW / demandMW)) : 1;
  state.nationPower = {
    generatedMW: round3(generatedMW),
    demandMW: round3(demandMW),
    ratio: powerRatio,
  };

  // 4B: Run non-generator buildings & aggregate civic services (water, sewage, heating, health, fire, market, fuel, customs)
  let waterSupply = 0;
  let sewageCapacity = 0;
  let heatingCapacity = 0;
  let healthCapacity = 0;
  let fireCoverage = 0;
  let marketCoverage = 0;
  let fuelStationActive = false;
  let customsActive = false;
  let customsTradeBudget = 0;
  let customsExportPerDay = 0;

  for (let i = 0; i < state.nationBuildings.length; i++) {
    const b = state.nationBuildings[i];
    if (!b) continue;
    const def = NATION_BUILDING_BY_ID[b.buildingId];
    if (!def) continue;
    const mw = typeof def.powerMW === 'number' ? def.powerMW : 0;
    if (mw > 0) continue;

    const powerScale = mw < 0 ? powerRatio : 1;
    const buildingStaffing = resolveBuildingStaffing(b, def);
    if (def.researchPerDay > 0) {
      b.effectiveResearchPerDay = round3(def.researchPerDay * buildingStaffing * powerScale);
    }

    const hasProduces = Boolean(def.produces && Object.keys(def.produces).length > 0);
    const hasConsumes = Boolean(def.consumes && Object.keys(def.consumes).length > 0);
    let effScale = buildingStaffing * powerScale;
    if (hasProduces || hasConsumes) {
      effScale = runBuildingProduction(b, def, powerScale);
    }

    if (def.waterSupply > 0) {
      waterSupply += round3(def.waterSupply * effScale);
    }
    if (def.sewageCapacity > 0) {
      sewageCapacity += round3(def.sewageCapacity * effScale);
    }
    if (def.heatingCapacity > 0) {
      heatingCapacity += round3(def.heatingCapacity * effScale);
    }
    if (def.healthCapacity > 0) {
      healthCapacity += round3(def.healthCapacity * effScale);
    }
    if (def.fireCoverage > 0) {
      fireCoverage += round3(def.fireCoverage * effScale);
    }
    if (def.marketCoverage > 0) {
      marketCoverage += round3(def.marketCoverage * effScale);
    }
    if (def.fuelSupply > 0 && effScale > 0) {
      fuelStationActive = true;
    }
    if (def.customsActive && effScale > 0) {
      customsActive = true;
      const baseTrade = typeof def.tradeValuePerDay === 'number' && def.tradeValuePerDay > 0
        ? def.tradeValuePerDay
        : 2500;
      customsTradeBudget += round3(baseTrade * effScale);
    }
  }

  // Auto-export surplus (> 85% of storageCap, up to 5 units/day per resource) when a staffed, powered customs house is active
  if (customsActive) {
    const exportThreshold = round3(storageCap * 0.85);
    const stockKeys = Object.keys(stockpile);
    let totalExportedUnits = 0;
    for (let i = 0; i < stockKeys.length; i++) {
      const resId = stockKeys[i];
      if (resId === 'electricity') continue;
      const cur = Number(stockpile[resId]) || 0;
      if (cur > exportThreshold) {
        const exportQty = round3(Math.min(5, cur - exportThreshold));
        if (exportQty > 0) {
          stockpile[resId] = round3(Math.max(0, cur - exportQty));
          totalExportedUnits = round3(totalExportedUnits + exportQty);
        }
      }
    }
    if (totalExportedUnits > 0) {
      const exportRevenue = round3(Math.min(customsTradeBudget, totalExportedUnits * 500));
      customsExportPerDay = exportRevenue;
      if (typeof state.money === 'number' && Number.isFinite(state.money)) {
        state.money = round3(state.money + exportRevenue);
      }
    }
  }

  const popTotal = state.nationPop && Number.isFinite(Number(state.nationPop.total))
    ? Math.max(0, Number(state.nationPop.total))
    : 0;
  const waterDemand = round3(popTotal);
  const waterRatio = waterDemand > 0 ? round3(Math.min(1, waterSupply / waterDemand)) : 1;
  const sewageRatio = popTotal > 0 ? round3(Math.min(1, sewageCapacity / popTotal)) : 1;
  const heatingRatio = popTotal > 0 ? round3(Math.min(1, heatingCapacity / popTotal)) : 1;
  const healthRatio = popTotal > 0 ? round3(Math.min(1, healthCapacity / popTotal)) : 1;

  state.nationServices = {
    waterSupply: round3(waterSupply),
    waterDemand,
    waterRatio,
    sewageCapacity: round3(sewageCapacity),
    sewageRatio,
    heatingCapacity: round3(heatingCapacity),
    heatingRatio,
    healthCapacity: round3(healthCapacity),
    healthRatio,
    fireCoverage: round3(fireCoverage),
    marketCoverage: round3(marketCoverage),
    storageCap: round3(storageCap),
    fuelStationActive,
    customsExportPerDay: round3(customsExportPerDay),
  };

  return {
    completed,
    produced,
    consumed,
    eraId: currentEra ? currentEra.id : 'stone_age',
    power: state.nationPower,
    services: state.nationServices,
  };
}

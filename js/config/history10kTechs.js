/**
 * 10,000 Years of Human History — Historical Tech Tree & Learning Chronicle Config.
 *
 * Pure static config (zero DOM, zero simulation imports).
 * Defines 15 ordered technologies spanning all 6 historical epochs from 8000 BCE
 * through The Singularity, each paired with a concise real-world history lesson.
 */

export const HISTORY_10K_TECHS = Object.freeze([
  // ── Era 0: Neolithic & Agricultural Dawn (8000 BCE) ────────────────────────
  Object.freeze({
    id: 'slash_and_burn',
    name: 'Jungle Clearing & Fire',
    eraIndex: 0,
    approxYear: -8000,
    requires: Object.freeze([]),
    rpCost: 0,
    wealthCost: 0,
    unlocks: Object.freeze(['jungle_clearing', 'timber_harvest']),
    effects: Object.freeze({ clearSpeedMult: 0.25 }),
    historyLesson:
      'Around 8000 BCE, Neolithic communities used controlled fire and polished stone axes to clear dense forests, enriching the soil with nutrient-rich ash for the first permanent settlements.',
  }),
  Object.freeze({
    id: 'domestication_and_plow',
    name: 'Agriculture & Oxen',
    eraIndex: 0,
    approxYear: -6500,
    requires: Object.freeze(['slash_and_burn']),
    rpCost: 5,
    wealthCost: 500,
    unlocks: Object.freeze(['agriculture_farms', 'bullock_cart']),
    effects: Object.freeze({ foodMult: 0.25 }),
    historyLesson:
      'Domesticating wild cereals and harnessing oxen to wooden ard plows multiplied food output per acre, allowing human bands to settle river valleys and grow beyond foraging limits.',
  }),
  Object.freeze({
    id: 'wheel_and_dirt_track',
    name: 'The Wheel & Raw Dirt Tracks',
    eraIndex: 0,
    approxYear: -3500,
    requires: Object.freeze(['domestication_and_plow']),
    rpCost: 10,
    wealthCost: 1200,
    unlocks: Object.freeze(['dirt_roads', 'ox_cart_logistics']),
    effects: Object.freeze({ clearSpeedMult: 0.15 }),
    historyLesson:
      'Invented in Mesopotamia around 3500 BCE, the solid wooden wheel and axle paired with packed dirt tracks slashed the human effort needed to haul grain and timber between villages.',
  }),

  // ── Era 1: Bronze & Iron Age (3000 BCE) ────────────────────────────────────
  Object.freeze({
    id: 'bronze_metallurgy',
    name: 'Bronze Smelting & Quarrying',
    eraIndex: 1,
    approxYear: -3000,
    requires: Object.freeze(['wheel_and_dirt_track']),
    rpCost: 20,
    wealthCost: 3000,
    unlocks: Object.freeze(['stone_quarries', 'shallow_mines', 'bronze_tools']),
    effects: Object.freeze({ clearSpeedMult: 0.25, factoryMult: 0.10 }),
    historyLesson:
      'Alloying copper with tin produced bronze—far harder than pure copper or stone—sparking long-distance ore trade networks and enabling deep stone quarrying and early cities.',
  }),
  Object.freeze({
    id: 'horse_harness_and_wagons',
    name: 'Horse Harness & Stagecoaches',
    eraIndex: 1,
    approxYear: -2000,
    requires: Object.freeze(['bronze_metallurgy']),
    rpCost: 30,
    wealthCost: 5000,
    unlocks: Object.freeze(['horse_wagons', 'stagecoaches', 'regional_trade']),
    effects: Object.freeze({ researchMult: 0.10 }),
    historyLesson:
      'Spoked wheels and the padded horse collar let draft horses pull heavy wagons at triple the speed of oxen, knitting distant towns together with regular courier and freight routes.',
  }),
  Object.freeze({
    id: 'iron_plow_and_crop_rotation',
    name: 'Iron Plow & Crop Rotation',
    eraIndex: 1,
    approxYear: -800,
    requires: Object.freeze(['bronze_metallurgy']),
    rpCost: 45,
    wealthCost: 8000,
    unlocks: Object.freeze(['iron_mines', 'surplus_labor_pool']),
    effects: Object.freeze({ foodMult: 0.40, clearSpeedMult: 0.20 }),
    historyLesson:
      'Iron-shod plows broke heavy clay soils while multi-field crop rotation restored soil nitrogen, boosting food yields by over 40% and freeing surplus rural labor for craft workshops and industry.',
  }),

  // ── Era 2: Industrial Revolution (1750 CE) ─────────────────────────────────
  Object.freeze({
    id: 'macadam_gravel_roads',
    name: 'Macadam Gravel Roads',
    eraIndex: 2,
    approxYear: 1750,
    requires: Object.freeze(['horse_harness_and_wagons', 'iron_plow_and_crop_rotation']),
    rpCost: 75,
    wealthCost: 20000,
    unlocks: Object.freeze(['gravel_roads_50kmh', 'all_weather_freight']),
    effects: Object.freeze({ factoryMult: 0.10 }),
    historyLesson:
      'John Loudon McAdam pioneered compacted layers of crushed angular stone with crowned drainage, creating all-weather gravel highways that kept freight moving at 50 km/h even in heavy rain.',
  }),
  Object.freeze({
    id: 'coal_and_steam_engine',
    name: 'Coal & Steam Engine',
    eraIndex: 2,
    approxYear: 1776,
    requires: Object.freeze(['iron_plow_and_crop_rotation']),
    rpCost: 100,
    wealthCost: 35000,
    unlocks: Object.freeze(['coal_mines', 'steam_trains', 'iron_rail']),
    effects: Object.freeze({ factoryMult: 0.25, researchMult: 0.15 }),
    historyLesson:
      'James Watt’s separate-condenser steam engine turned abundant coal into continuous mechanical power, driving mine pumps, textile mills, and the first steam locomotives on iron rails.',
  }),
  Object.freeze({
    id: 'bessemer_steel',
    name: 'Bessemer Steel & Heavy Rail',
    eraIndex: 2,
    approxYear: 1856,
    requires: Object.freeze(['coal_and_steam_engine', 'macadam_gravel_roads']),
    rpCost: 160,
    wealthCost: 75000,
    unlocks: Object.freeze(['steel_mills', 'heavy_rail', 'industrial_goods']),
    effects: Object.freeze({ factoryMult: 0.30, researchMult: 0.15 }),
    historyLesson:
      'Henry Bessemer’s pneumatic converter blew air through molten pig iron to mass-produce cheap, high-strength steel, enabling heavy freight rails, long-span bridges, and modern factories.',
  }),

  // ── Era 3: Modern Logistics & Electrification (1920 CE) ────────────────────
  Object.freeze({
    id: 'internal_combustion_and_asphalt',
    name: 'Internal Combustion & Asphalt',
    eraIndex: 3,
    approxYear: 1920,
    requires: Object.freeze(['bessemer_steel']),
    rpCost: 260,
    wealthCost: 150000,
    unlocks: Object.freeze(['asphalt_roads_80kmh', 'diesel_trucks', 'modern_buses', 'oil_refining']),
    effects: Object.freeze({ factoryMult: 0.20 }),
    historyLesson:
      'Refined petroleum fuels, diesel engines, and smooth asphalt paving unlocked 80 km/h door-to-door trucking and urban bus networks, connecting every factory and neighborhood.',
  }),
  Object.freeze({
    id: 'electrification_grid',
    name: 'Electrification & Power Grid',
    eraIndex: 3,
    approxYear: 1935,
    requires: Object.freeze(['bessemer_steel']),
    rpCost: 340,
    wealthCost: 220000,
    unlocks: Object.freeze(['power_grid', 'electric_rail', 'precision_machinery']),
    effects: Object.freeze({ factoryMult: 0.30, researchMult: 0.25 }),
    historyLesson:
      'Alternating-current transmission grids brought clean electric motors directly to every factory floor, replacing dangerous overhead line shafts and powering high-speed electric railways.',
  }),
  Object.freeze({
    id: 'border_customs_trade',
    name: 'Global Customs & Trade',
    eraIndex: 3,
    approxYear: 1960,
    requires: Object.freeze(['internal_combustion_and_asphalt', 'electrification_grid']),
    rpCost: 450,
    wealthCost: 350000,
    unlocks: Object.freeze(['border_customs', 'intermodal_containers', 'global_export_markets']),
    effects: Object.freeze({ factoryMult: 0.15, researchMult: 0.20 }),
    historyLesson:
      'Standardized shipping containers and customs corridors cut intermodal freight costs by over 90%, turning regional industries into interconnected global supply chains.',
  }),

  // ── Era 4: Silicon & Robotics Age (1990 CE) ────────────────────────────────
  Object.freeze({
    id: 'semiconductor_cleanrooms',
    name: 'Semiconductors & Computing',
    eraIndex: 4,
    approxYear: 1990,
    requires: Object.freeze(['electrification_grid', 'border_customs_trade']),
    rpCost: 750,
    wealthCost: 700000,
    unlocks: Object.freeze(['electronics_fab_ELEC', 'digital_logistics']),
    effects: Object.freeze({ factoryMult: 0.35, researchMult: 0.40 }),
    historyLesson:
      'Photolithography in ultra-pure silicon cleanrooms packed millions of transistors onto tiny microchips, enabling computerized logistics, automated signaling, and exponential R&D.',
  }),
  Object.freeze({
    id: 'autonomous_industrial_robotics',
    name: 'Autonomous Robotics',
    eraIndex: 4,
    approxYear: 2020,
    requires: Object.freeze(['semiconductor_cleanrooms']),
    rpCost: 1200,
    wealthCost: 1500000,
    unlocks: Object.freeze(['robotics_plant_ROBO', 'autonomous_factories']),
    effects: Object.freeze({ factoryMult: 0.50, researchMult: 0.50, clearSpeedMult: 0.50 }),
    historyLesson:
      'Machine vision and closed-loop actuators allowed autonomous robots to operate factories, warehouses, and mines around the clock with precision far beyond manual labor.',
  }),

  // ── Era 5: The Singularity (2040+ CE) ──────────────────────────────────────
  Object.freeze({
    id: 'singularity_core_synthesis',
    name: 'The Singularity Core',
    eraIndex: 5,
    approxYear: 2045,
    requires: Object.freeze(['autonomous_industrial_robotics']),
    rpCost: 2500,
    wealthCost: 4000000,
    unlocks: Object.freeze(['singularity_core', 'post_scarcity_civilization']),
    effects: Object.freeze({ foodMult: 0.50, clearSpeedMult: 0.50, factoryMult: 1.00, researchMult: 1.00 }),
    historyLesson:
      'Combining recursive AI, autonomous fabrication, and abundant clean energy culminates in a self-improving Singularity Core—the crowning milestone of 10,000 years of human ingenuity.',
  }),
]);

export const HISTORY_10K_TECH_BY_ID = Object.freeze(
  Object.fromEntries(HISTORY_10K_TECHS.map((t) => [t.id, t])),
);

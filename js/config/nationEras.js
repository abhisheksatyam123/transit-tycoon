/**
 * 6-Era Stone-Age-to-Modern Tech Tree & Nation Progression catalog.
 * Pure static config — ZERO DOM, ZERO simulation imports.
 */

/**
 * Ordered 6 historical eras for Nation Mode progression.
 */
export const NATION_ERAS = [
  {
    id: 'stone_age',
    index: 0,
    name: 'Stone Age',
    shortName: 'Stone',
    facility: 'elder_hut',
    desc: 'Foraging, flint tools, timber carpentry, and river rafts lay the foundations of settlement.',
    color: '#a8a29e',
  },
  {
    id: 'bronze_iron',
    index: 1,
    name: 'Bronze & Iron Age',
    shortName: 'Bronze',
    facility: 'scribe_hall',
    desc: 'Metallurgy, written records, stone masonry roads, and forged iron tools expand early trade.',
    color: '#b45309',
  },
  {
    id: 'coal_steam',
    index: 2,
    name: 'Coal & Steam Age',
    shortName: 'Steam',
    facility: 'school',
    desc: 'Coal-fired industry, steam locomotives, and Bessemer steel bridges connect the nation by rail.',
    color: '#475569',
  },
  {
    id: 'oil_electric',
    index: 3,
    name: 'Oil & Electric Age',
    shortName: 'Electric',
    facility: 'university',
    desc: 'Petroleum refining, paved roads, diesel logistics, and electrified rail power rapid urbanization.',
    color: '#d97706',
  },
  {
    id: 'modern_industrial',
    index: 4,
    name: 'Modern Industrial Age',
    shortName: 'Modern',
    facility: 'research_lab',
    desc: 'Expressways, commercial aviation, mass manufacturing, and semiconductor cleanrooms drive growth.',
    color: '#2563eb',
  },
  {
    id: 'information_age',
    index: 5,
    name: 'Information Age',
    shortName: 'Info',
    facility: 'tech_campus',
    desc: 'Global data networks, maglev transit, and sustainable clean-energy metropolises define the future.',
    color: '#06b6d4',
  },
];

/** Lookup map from era id to era definition object. */
export const NATION_ERA_BY_ID = Object.fromEntries(NATION_ERAS.map((era) => [era.id, era]));

/**
 * Daily Research Point (RP) yields for completed (`stage === 3` or `stage === undefined`)
 * Nation Mode research buildings in `state.cityBuildings`.
 */
export const NATION_RESEARCH_YIELDS = {
  elder_hut: 2,
  scribe_hall: 4,
  school: 5,
  tech_college: 8,
  university: 12,
  research_lab: 18,
  tech_campus: 28,
};

/**
 * Ordered 18-technology Nation Mode tech tree (3 technologies per era across all 6 eras).
 */
export const NATION_TECH_TREE = [
  // Era 0: Stone Age
  {
    id: 'foraging_stone',
    name: 'Foraging & Stone Tools',
    era: 'stone_age',
    cost: 10,
    requires: [],
    unlocksBuildings: ['elder_hut', 'cottage', 'grain_farm', 'water_well'],
    unlocksTransport: ['dirt_road'],
    unlocksMaterials: ['wood', 'stone', 'crops'],
    desc: 'Basic stone implements, dirt tracks, and elder councils establish the first permanent settlement.',
    effects: { farmMult: 0.05 },
  },
  {
    id: 'carpentry_timber',
    name: 'Timber & Carpentry',
    era: 'stone_age',
    cost: 20,
    requires: ['foraging_stone'],
    unlocksBuildings: ['lumber_camp', 'warehouse'],
    unlocksTransport: ['wooden_bridge'],
    unlocksMaterials: ['timber'],
    desc: 'Joinery and framed timber structures unlock wooden bridges and bulk storage warehouses.',
    effects: { buildSpeedMult: 0.05 },
  },
  {
    id: 'river_navigation',
    name: 'River Navigation',
    era: 'stone_age',
    cost: 30,
    requires: ['carpentry_timber'],
    unlocksBuildings: ['corner_shop', 'bakery_cafe'],
    unlocksTransport: ['raft_dock'],
    unlocksMaterials: ['clay'],
    desc: 'Timber rafts and riverside landings open early waterway commerce and local markets.',
    effects: { tradeMult: 0.05 },
  },

  // Era 1: Bronze & Iron Age
  {
    id: 'bronze_smelting',
    name: 'Bronze Smelting & Writing',
    era: 'bronze_iron',
    cost: 50,
    requires: ['river_navigation'],
    unlocksBuildings: ['scribe_hall', 'townhouse', 'water_pump', 'sawmill', 'copper_mine', 'bronze_foundry', 'village_market'],
    unlocksTransport: [],
    unlocksMaterials: ['copper', 'bronze'],
    desc: 'Alloy smelting and written ledgers unlock scribe halls, townhouses, and municipal water pumps.',
    effects: { miningMult: 0.10, rpMult: 0.05 },
  },
  {
    id: 'masonry_roads',
    name: 'Stone Masonry & Roads',
    era: 'bronze_iron',
    cost: 65,
    requires: ['bronze_smelting'],
    unlocksBuildings: ['clinic', 'pocket_park', 'city_hall', 'brickworks', 'stone_granary', 'storage_yard'],
    unlocksTransport: ['stone_road'],
    unlocksMaterials: ['bricks'],
    desc: 'Cut-stone foundations and cobbled thoroughfares unlock durable stone roads and civic halls.',
    effects: { buildSpeedMult: 0.10 },
  },
  {
    id: 'iron_forging',
    name: 'Iron Forging',
    era: 'bronze_iron',
    cost: 80,
    requires: ['bronze_smelting', 'masonry_roads'],
    unlocksBuildings: ['iron_mine', 'post_office'],
    unlocksTransport: [],
    unlocksMaterials: ['iron_ore', 'iron'],
    desc: 'Bloomery furnaces unlock deep iron mining and organized postal dispatch across towns.',
    effects: { miningMult: 0.15 },
  },

  // Era 2: Coal & Steam Age
  {
    id: 'coal_mining_steam',
    name: 'Coal Mining & Steam Power',
    era: 'coal_steam',
    cost: 110,
    requires: ['iron_forging'],
    unlocksBuildings: ['school', 'coal_mine', 'coal_power_plant', 'coal_shaft', 'masonry_school', 'water_pump_tower', 'bakery_food_factory'],
    unlocksTransport: [],
    unlocksMaterials: ['coal'],
    desc: 'Deep coal seams and stationary steam boilers power early factories and public schools.',
    effects: { miningMult: 0.15, factoryMult: 0.10 },
  },
  {
    id: 'steam_locomotion',
    name: 'Steam Locomotion',
    era: 'coal_steam',
    cost: 135,
    requires: ['coal_mining_steam'],
    unlocksBuildings: ['midrise_apts', 'food_plant', 'sewage_plant', 'blast_furnace', 'brick_apartments'],
    unlocksTransport: ['steam_rail'],
    unlocksMaterials: ['packaged_food'],
    desc: 'Iron rails and steam locomotives transform heavy freight haulage and urban growth.',
    effects: { railSpeedMult: 0.10 },
  },
  {
    id: 'bessemer_steel',
    name: 'Bessemer Steel & Engineering',
    era: 'coal_steam',
    cost: 160,
    requires: ['steam_locomotion'],
    unlocksBuildings: ['tech_college', 'steel_mill', 'concrete_plant', 'vehicle_factory', 'technical_university', 'district_heating_plant', 'fire_station', 'construction_office', 'border_customs_house'],
    unlocksTransport: ['steel_bridge'],
    unlocksMaterials: ['steel', 'concrete', 'vehicles'],
    desc: 'Mass-produced structural steel and Portland cement unlock steel bridges and technical colleges.',
    effects: { factoryMult: 0.15, buildSpeedMult: 0.10 },
  },

  // Era 3: Oil & Electric Age
  {
    id: 'internal_combustion',
    name: 'Petroleum & Paved Roads',
    era: 'oil_electric',
    cost: 210,
    requires: ['bessemer_steel'],
    unlocksBuildings: ['fuel_refinery', 'auto_workshop', 'retail_strip', 'oil_power_plant', 'oil_derrick', 'oil_refinery'],
    unlocksTransport: ['paved_road'],
    unlocksMaterials: ['fuel'],
    desc: 'Refined motor fuel and asphalt paving unlock paved roads, workshops, and motorized transport.',
    effects: { roadSpeedMult: 0.15 },
  },
  {
    id: 'diesel_traction',
    name: 'Diesel Traction & Logistics',
    era: 'oil_electric',
    cost: 250,
    requires: ['internal_combustion'],
    unlocksBuildings: ['distribution_office', 'hospital', 'police_hq'],
    unlocksTransport: ['diesel_rail'],
    unlocksMaterials: [],
    desc: 'High-torque diesel locomotives and distribution hubs streamline regional freight networks.',
    effects: { railSpeedMult: 0.15, trafficMult: 0.10 },
  },
  {
    id: 'electrification',
    name: 'Grid Electrification & Universities',
    era: 'oil_electric',
    cost: 300,
    requires: ['diesel_traction'],
    unlocksBuildings: ['university', 'highrise_res', 'office_block', 'bauxite_mine', 'prefab_factory', 'consumer_goods_factory', 'prefab_panel_block', 'research_institute', 'power_substation', 'water_treatment_plant', 'municipal_hospital', 'fuel_station', 'chemical_plant'],
    unlocksTransport: ['electric_rail'],
    unlocksMaterials: ['bauxite', 'prefab_panels', 'consumer_goods', 'chemicals'],
    desc: 'Overhead catenary traction and research universities unlock electric rail and light-metal smelting.',
    effects: { rpMult: 0.15, factoryMult: 0.15 },
  },

  // Era 4: Modern Industrial Age
  {
    id: 'interstate_highways',
    name: 'Expressways & Mass Production',
    era: 'modern_industrial',
    cost: 380,
    requires: ['electrification'],
    unlocksBuildings: ['car_factory', 'logistics_hub', 'shopping_mall', 'courtyard_apts', 'aluminum_smelter'],
    unlocksTransport: ['highway'],
    unlocksMaterials: ['aluminum'],
    desc: 'Grade-separated highways and automated assembly lines scale national manufacturing and commerce.',
    effects: { roadSpeedMult: 0.20, factoryMult: 0.20 },
  },
  {
    id: 'commercial_aviation',
    name: 'Commercial Aviation & Tourism',
    era: 'modern_industrial',
    cost: 440,
    requires: ['interstate_highways'],
    unlocksBuildings: ['grand_hotel', 'stadium', 'concert_hall', 'art_museum'],
    unlocksTransport: ['airport'],
    unlocksMaterials: ['jet_fuel'],
    desc: 'Pressurized airliners and international airports connect distant cities and cultural landmarks.',
    effects: { tradeMult: 0.20 },
  },
  {
    id: 'semiconductor_fab',
    name: 'Semiconductors & Cleanrooms',
    era: 'modern_industrial',
    cost: 520,
    requires: ['commercial_aviation'],
    unlocksBuildings: ['research_lab', 'electronics_fab', 'greenhouse_farm', 'solar_plant', 'wind_turbine', 'uranium_mine', 'modern_highrise', 'solar_wind_farm'],
    unlocksTransport: [],
    unlocksMaterials: ['electronics', 'uranium_ore'],
    desc: 'Precision silicon fabrication unlocks research labs, electronics fabs, and renewable generation.',
    effects: { rpMult: 0.20, pollutionMult: -0.15 },
  },

  // Era 5: Information Age
  {
    id: 'computing_networks',
    name: 'Computing & Data Networks',
    era: 'information_age',
    cost: 620,
    requires: ['semiconductor_fab'],
    unlocksBuildings: ['tech_campus', 'data_center', 'science_lab', 'observatory', 'nuclear_power_plant', 'nuclear_research_lab'],
    unlocksTransport: [],
    unlocksMaterials: ['microprocessors'],
    desc: 'High-speed fiber networks and tech campuses accelerate national research and smart logistics.',
    effects: { rpMult: 0.25, trafficMult: 0.15 },
  },
  {
    id: 'maglev_propulsion',
    name: 'Maglev Propulsion & Smart Transit',
    era: 'information_age',
    cost: 740,
    requires: ['computing_networks'],
    unlocksBuildings: ['sky_residences', 'mega_tower'],
    unlocksTransport: ['maglev_rail'],
    unlocksMaterials: ['superconductors'],
    desc: 'Superconducting magnetic levitation unlocks ultra-high-speed maglev corridors and mega towers.',
    effects: { railSpeedMult: 0.30, buildSpeedMult: 0.20 },
  },
  {
    id: 'sustainable_future',
    name: 'Sustainable Arcology',
    era: 'information_age',
    cost: 900,
    requires: ['maglev_propulsion'],
    unlocksBuildings: ['recycling_plant', 'resort_spa'],
    unlocksTransport: [],
    unlocksMaterials: ['clean_energy'],
    desc: 'Closed-loop recycling and clean-energy systems achieve zero-emission metropolitan prosperity.',
    effects: { pollutionMult: -0.30, noiseMult: -0.25, factoryMult: 0.25 },
  },
];

/** Lookup map from technology id to technology definition object. */
export const NATION_TECH_BY_ID = Object.fromEntries(NATION_TECH_TREE.map((tech) => [tech.id, tech]));

/**
 * Mapping from transport infrastructure keys to their required technology id,
 * or `null` for Stone Age starters available immediately in Nation Mode.
 */
export const TRANSPORT_TECH_GATE = {
  dirt_road: null,
  stone_road: 'masonry_roads',
  paved_road: 'internal_combustion',
  highway: 'interstate_highways',
  wooden_bridge: 'carpentry_timber',
  steel_bridge: 'bessemer_steel',
  raft_dock: 'river_navigation',
  steam_rail: 'steam_locomotion',
  diesel_rail: 'diesel_traction',
  electric_rail: 'electrification',
  maglev_rail: 'maglev_propulsion',
  airport: 'commercial_aviation',
};

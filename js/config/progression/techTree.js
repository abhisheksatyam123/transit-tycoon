/**
 * 5-Tier Tech Tree, Tech-Driven Ages & Education/Research building yields catalog.
 * Pure static config — zero simulation or DOM imports.
 */

/**
 * 6 ordered progression ages derived purely from researched tech tier (0..5).
 */
export const TECH_AGES = Object.freeze([
  Object.freeze({
    id: 'steam_foundations',
    index: 0,
    roman: 'I',
    name: 'Age I: Steam & Foundations',
    shortName: 'Steam & Foundations',
    minTier: 0,
    color: '#9a7b4f',
    desc: 'Starter steam locomotives, basic roads, timber/concrete bridges, and foundational industry.',
    masthead: 'THE RAILHEAD DISPATCH · ERA I SPECIAL EDITION',
    headline: 'IRON RAILS & FIRST CHIMNEYS RISE ACROSS THE VALLEY',
    narrative: 'Steam locomotives and timber trestles tie scattered settlements into a single working economy. Every coal wagon and gravel truck lays the spine of the future.',
    worldShift: 'Starter roads, steam rail, basic utilities, and raw resource extraction anchor the early industrial grid.',
  }),
  Object.freeze({
    id: 'industrial_rail',
    index: 1,
    roman: 'II',
    name: 'Age II: Industrialization & Rail',
    shortName: 'Industrialization',
    minTier: 1,
    color: '#c87f2a',
    desc: 'Diesel rail, steel bridges, avenues & boulevards, steel mills, and mechanized farming.',
    masthead: 'THE RAILHEAD DISPATCH · ERA II INDUSTRIAL EDITION',
    headline: 'STEEL MILLS ROAR AS DIESEL LOCOMOTIVES TAKE THE MAINLINE',
    narrative: 'Heavy metallurgy and mechanized farms transform frontier depots into smoking industrial hubs. Steel spans cross wide rivers while multi-lane avenues reshape town centers.',
    worldShift: 'Diesel traction, steel bridges, 4- and 6-lane avenues, steel mills, and concrete plants enter active service.',
  }),
  Object.freeze({
    id: 'electrification_aviation',
    index: 2,
    roman: 'III',
    name: 'Age III: Aviation & Heavy Industry',
    shortName: 'Aviation & Industry',
    minTier: 2,
    color: '#3b82b8',
    desc: 'Airports, prop & early jet aircraft, highways, modern trams, and higher education.',
    masthead: 'THE RAILHEAD DISPATCH · ERA III AVIATION EDITION',
    headline: 'WINGS OVER THE REPUBLIC AS UNIVERSITIES & HIGHWAYS OPEN',
    narrative: 'Aluminum airframes lift off from regional airstrips while accredited universities train the next generation of engineers. Expressways and modern trams bind growing districts together.',
    worldShift: 'Regional airports, early aircraft, highways, modern trams, universities, and research labs unlock.',
  }),
  Object.freeze({
    id: 'modern_logistics',
    index: 3,
    roman: 'IV',
    name: 'Age IV: Modern Logistics & Electrification',
    shortName: 'Modern Logistics',
    minTier: 3,
    color: '#6b5ce7',
    desc: 'Electrified rail, monorail, heavy articulated fleets, international airports, and electronics.',
    masthead: 'THE RAILHEAD DISPATCH · ERA IV MODERNIZATION EDITION',
    headline: 'CATENARY WIRES & SILICON CLEANROOMS LAUNCH A LOGISTICS REVOLUTION',
    narrative: 'High-voltage catenary, high-speed rail, and precision semiconductor fabs propel the network into the modern age. International air hubs and skyline towers redefine the horizon.',
    worldShift: 'Electrified rail, monorail, high-speed trains, widebody jets, auto plants, and electronics fabs come online.',
  }),
  Object.freeze({
    id: 'high_tech_republic',
    index: 4,
    roman: 'V',
    name: 'Age V: Information Age',
    shortName: 'Information Age',
    minTier: 4,
    color: '#16a34a',
    desc: 'Automated logistics, computing networks, green metropolises, and automatic town evolution.',
    masthead: 'THE RAILHEAD DISPATCH · ERA V INFORMATION EDITION',
    headline: 'THE INFORMATION AGE ARRIVES — TOWNS NOW EVOLVE AUTONOMOUSLY',
    narrative: 'Computing networks and zero-emission transit corridors turn planned industrial towns into self-sustaining green metropolises. Civic growth now accelerates under its own momentum.',
    worldShift: 'Maglev corridors, electric transit fleets, automated factories, and automatic town evolution are unlocked.',
  }),
  Object.freeze({
    id: 'ai_robotics_age',
    index: 5,
    roman: 'VI',
    name: 'Age VI: AI & Robotics Age',
    shortName: 'AI & Robotics',
    minTier: 5,
    color: '#06b6d4',
    desc: 'Autonomous fleets, AI data centers, robotic factories, eVTOL vertiports, and self-optimizing smart cities.',
    masthead: 'THE RAILHEAD DISPATCH · ERA VI HORIZON EDITION',
    headline: 'AUTONOMOUS FLEETS & ARCOLOGY SPIRES CROWN THE AI AGE',
    narrative: 'Neural compute grids coordinate autonomous rail, road, and aerial eVTOL corridors in real time. Robotic factories and self-contained arcologies mark the pinnacle of civic engineering.',
    worldShift: 'AI data centers, robotic plants, autonomous fleets, vertiports, and eVTOL arcology spires enter service.',
  }),
]);

/** Lookup map from age id to age definition object. */
export const TECH_AGE_BY_ID = Object.freeze(
  Object.fromEntries(TECH_AGES.map((a) => [a.id, a])),
);

/**
 * Daily research point (RP) and education point contributions for completed (`stage === 3`)
 * education and research facilities in `state.cityBuildings`.
 */
export const RESEARCH_BUILDING_YIELDS = {
  school: { rpPerDay: 2, eduPoints: 15 },
  university: { rpPerDay: 6, eduPoints: 35 },
  research_lab: { rpPerDay: 10, eduPoints: 20 },
  tech_campus: { rpPerDay: 16, eduPoints: 45 },
  ai_data_center: { rpPerDay: 28, eduPoints: 40 },
};

/**
 * Ordered 5-tier technology tree (14 technologies).
 * Effects are additive deltas applied to 1.0 baseline multipliers in `getTechBonuses`.
 */
export const TECH_TREE = [
  // Tier 1
  {
    id: 'industrial_metallurgy',
    name: 'Industrial Metallurgy',
    tier: 1,
    category: 'industry',
    cost: 40,
    requires: [],
    unlocks: ['steel_mill', 'concrete_plant'],
    unlocksTransport: ['Diesel Locomotives', 'Steel Bridges'],
    desc: 'Advanced smelting and masonry unlock steel mills and concrete plants while boosting mining output.',
    effects: { miningMult: 0.15 },
  },
  {
    id: 'mechanized_farming',
    name: 'Mechanized Farming',
    tier: 1,
    category: 'agriculture',
    cost: 35,
    requires: [],
    unlocks: ['greenhouse_farm'],
    unlocksTransport: [],
    desc: 'Modern irrigation and climate-controlled greenhouses significantly raise agricultural yields.',
    effects: { farmMult: 0.25 },
  },
  {
    id: 'urban_planning',
    name: 'Urban Planning',
    tier: 1,
    category: 'urban',
    cost: 40,
    requires: [],
    unlocks: ['courtyard_apts', 'roundaboutGrand'],
    unlocksTransport: ['Avenues (4-lane)', 'Boulevards (6-lane)'],
    desc: 'Buffer zoning and grand roundabouts unlock courtyard apartments and lower citywide noise.',
    effects: { noiseMult: -0.15 },
  },

  // Tier 2
  {
    id: 'bauxite_refining',
    name: 'Bauxite Refining',
    tier: 2,
    category: 'industry',
    cost: 75,
    requires: ['industrial_metallurgy'],
    unlocks: ['aluminum_smelter', 'bauxite_mine'],
    unlocksTransport: ['Basic Airports & Heliports', 'Prop & Early Jet Aircraft', 'High-Speed Hydrofoil'],
    desc: 'Electrolytic alumina extraction unlocks bauxite mines and aluminum smelters with improved extraction.',
    effects: { miningMult: 0.10 },
  },
  {
    id: 'higher_education',
    name: 'Higher Education',
    tier: 2,
    category: 'education',
    cost: 70,
    requires: ['urban_planning'],
    unlocks: ['university', 'research_lab'],
    unlocksTransport: [],
    desc: 'Accredited universities and dedicated research labs accelerate citywide research point generation.',
    effects: { rpMult: 0.25 },
  },
  {
    id: 'smart_traffic_control',
    name: 'Smart Traffic Control',
    tier: 2,
    category: 'infrastructure',
    cost: 65,
    requires: ['urban_planning'],
    unlocks: ['cloverleaf'],
    unlocksTransport: ['Electrified Rail & Catenary', 'Highways', 'Modern Trams'],
    desc: 'Coordinated signal timing and cloverleaf interchanges improve arterial traffic flow.',
    effects: { trafficMult: 0.15 },
  },

  // Tier 3
  {
    id: 'automotive_engineering',
    name: 'Automotive Engineering',
    tier: 3,
    category: 'industry',
    cost: 120,
    requires: ['industrial_metallurgy', 'bauxite_refining'],
    unlocks: ['car_factory'],
    unlocksTransport: ['Heavy & Articulated Trucks', 'Express & Articulated Buses', 'Panamax Container Vessel'],
    desc: 'Lightweight alloys and assembly-line tooling unlock auto assembly plants and boost factory output.',
    effects: { factoryMult: 0.20 },
  },
  {
    id: 'semiconductors',
    name: 'Semiconductors',
    tier: 3,
    category: 'technology',
    cost: 130,
    requires: ['bauxite_refining', 'higher_education'],
    unlocks: ['electronics_fab', 'tech_campus'],
    unlocksTransport: [
      'Monorail',
      'High-Speed Rail',
      'International Airports',
      'Widebody Jets',
      'Tubular Steel Bridges',
    ],
    desc: 'Cleanroom silicon fabrication unlocks electronics fabs and tech campuses while boosting research speed.',
    effects: { rpMult: 0.20 },
  },
  {
    id: 'high_density_skyline',
    name: 'High-Density Skyline',
    tier: 3,
    category: 'urban',
    cost: 110,
    requires: ['industrial_metallurgy', 'urban_planning'],
    unlocks: ['sky_residences', 'mega_tower'],
    unlocksTransport: [],
    desc: 'Prefabricated steel cores unlock skyline residences and mega towers while speeding up construction.',
    effects: { buildSpeedMult: 0.20 },
  },

  // Tier 4
  {
    id: 'automation_robotics',
    name: 'Automation & Robotics',
    tier: 4,
    category: 'technology',
    cost: 200,
    requires: ['automotive_engineering', 'semiconductors'],
    unlocks: [],
    unlocksTransport: ['Maglev Tracks & Trains', 'Tubular Silicon Bridges'],
    desc: 'Autonomous production lines dramatically increase factory output while cutting industrial emissions.',
    effects: { factoryMult: 0.35, pollutionMult: -0.20 },
  },
  {
    id: 'green_metropolis',
    name: 'Green Metropolis',
    tier: 4,
    category: 'environment',
    cost: 180,
    requires: ['mechanized_farming', 'higher_education', 'high_density_skyline'],
    unlocks: [],
    unlocksTransport: ['Electric & Hydrogen Buses', 'Electric Delivery Vans'],
    desc: 'Zero-emission urban corridors and acoustic landscaping sharply reduce city pollution and noise.',
    effects: { pollutionMult: -0.30, noiseMult: -0.25 },
  },

  // Tier 5
  {
    id: 'neural_compute_grid',
    name: 'Neural Compute & AI Networks',
    tier: 5,
    category: 'technology',
    cost: 300,
    requires: ['automation_robotics', 'semiconductors'],
    unlocks: ['ai_data_center'],
    unlocksTransport: ['Autonomous Maglev', 'Autonomous Road Fleets'],
    desc: 'City-scale neural compute clusters unlock AI data centers, autonomous road fleets, and hyper-maglev while cutting fleet operating costs.',
    effects: { rpMult: 0.35, trafficMult: 0.20, runningCostMult: -0.10 },
  },
  {
    id: 'autonomous_robotics',
    name: 'Autonomous Industrial Robotics',
    tier: 5,
    category: 'industry',
    cost: 340,
    requires: ['automation_robotics'],
    unlocks: ['robotics_factory', 'automation_hub'],
    unlocksTransport: ['Autonomous Construction Robots'],
    desc: 'Self-directed robotic plants and automation hubs slash workforce demand while boosting factory output and construction speed.',
    effects: { factoryMult: 0.40, workerReqMult: -0.35, buildSpeedMult: 0.30 },
  },
  {
    id: 'aerial_smart_mobility',
    name: 'Aerial Mobility & Smart Arcology',
    tier: 5,
    category: 'urban',
    cost: 320,
    requires: ['green_metropolis', 'automation_robotics'],
    unlocks: ['arcology_spire'],
    unlocksTransport: ['Vertiports', 'Autonomous Cargo Drones', 'Passenger eVTOLs'],
    desc: 'Vertical eVTOL corridors and self-contained arcology spires unlock vertiports and autonomous air fleets while cutting emissions and noise.',
    effects: { pollutionMult: -0.25, noiseMult: -0.20 },
  },
];

/** Lookup map from technology id to tech definition object. */
export const TECH_BY_ID = Object.fromEntries(TECH_TREE.map((t) => [t.id, t]));

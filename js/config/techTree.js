/**
 * 4-Tier Tech Tree & Education/Research building yields catalog.
 * Pure static config — zero simulation or DOM imports.
 */

/**
 * Daily research point (RP) and education point contributions for completed (`stage === 3`)
 * education and research facilities in `state.cityBuildings`.
 */
export const RESEARCH_BUILDING_YIELDS = {
  school: { rpPerDay: 2, eduPoints: 15 },
  university: { rpPerDay: 6, eduPoints: 35 },
  research_lab: { rpPerDay: 10, eduPoints: 20 },
  tech_campus: { rpPerDay: 16, eduPoints: 45 },
};

/**
 * Ordered 4-tier technology tree (11 technologies).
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
    desc: 'Autonomous production lines dramatically increase factory output while cutting industrial emissions.',
    effects: { factoryMult: 0.35, pollutionMult: -0.20 },
  },
  {
    id: 'green_metropolis',
    name: 'Green Metropolis',
    tier: 4,
    category: 'environment',
    cost: 180,
    requires: ['mechanized_farming', 'higher_education'],
    unlocks: [],
    desc: 'Zero-emission urban corridors and acoustic landscaping sharply reduce city pollution and noise.',
    effects: { pollutionMult: -0.30, noiseMult: -0.25 },
  },
];

/** Lookup map from technology id to tech definition object. */
export const TECH_BY_ID = Object.fromEntries(TECH_TREE.map((t) => [t.id, t]));

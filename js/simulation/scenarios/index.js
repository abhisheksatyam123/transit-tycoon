/**
 * Scenario registry: list of selectable worlds (authored narrative presets + stress tests).
 */
import { CITY_MODE_SETTINGS, REPUBLIC_MODE_SETTINGS, REALISTIC_REPUBLIC_SETTINGS, WORKFORCE_MODE_SETTINGS, SINGULARITY_MODE_SETTINGS, CIV_RTS_MODE_SETTINGS } from '../settings.js';

/** Stress-test preset: a big map filled with running vehicles (built by stress.js at game start). */
function stress(id, size, vehicles, extraDesc) {
  return {
    id, group: 'Stress tests', name: 'Stress test: ' + size + ' map, ' + vehicles + ' vehicles',
    description: extraDesc || ('A ' + size + 'x' + size + ' map generated with ' + vehicles + ' running buses, trucks and trains, for performance testing. Building takes a few seconds.'),
    defaults: {}, stress: { size, vehicles, seed: 7 },
  };
}

/** Selectable scenarios (ids are stored in state.scenario). */
export const SCENARIOS = [
  { id: 'random', name: 'Random world', description: 'Procedurally generated world', defaults: {} },
  {
    id: 'iron_valley_1960',
    group: 'Story Scenarios',
    name: 'Iron Valley 1960',
    tagline: 'Heavy industry & dual-bloc trade in a mountain basin',
    description: '1960. Appointed Chief Planner of a mineral-rich mountain republic. Build heavy rail from iron and coal seams to border customs before winter exposes every gap in your grid.',
    defaults: {
      width: 96,
      height: 96,
      startYear: 1960,
      seed: 1960,
      mapgen: { terrain: 'hilly', rivers: 'few', climate: 'temperate' },
      settings: { ...REPUBLIC_MODE_SETTINGS },
    },
  },
  {
    id: 'krasny_frostline',
    group: 'Story Scenarios',
    name: 'Krasny Frostline',
    tagline: 'Hardcore arctic survival & district heating logistics',
    description: 'Sub-arctic frontiers punish improvisation. With phased construction, strict cargo classes, and brutal winters, keep district heating above 85% and hard-currency reserves solvent.',
    defaults: {
      width: 96,
      height: 96,
      startYear: 1965,
      seed: 1965,
      mapgen: { terrain: 'hilly', climate: 'arctic', snowLine: 3 },
      settings: { ...REALISTIC_REPUBLIC_SETTINGS },
    },
  },
  {
    id: 'delta_free_port',
    group: 'Story Scenarios',
    name: 'Delta Free Port',
    tagline: 'Coastal logistics & booming trade hub',
    description: 'A wide river delta primed for maritime, rail, and highway commerce. Balance civic happiness, high-value freight corridors, and metropolitan growth across interconnected port cities.',
    defaults: {
      width: 128,
      height: 128,
      startYear: 1975,
      seed: 1975,
      mapgen: { terrain: 'flat', seaLevel: 'high', rivers: 'many', climate: 'temperate' },
      settings: { ...CITY_MODE_SETTINGS, techDrivenAges: true },
      objective: { type: 'companyValue', target: 2000000, timeLimitYears: 20 },
    },
  },
  {
    id: 'frontier_dawn',
    group: 'Story Scenarios',
    name: 'Frontier Dawn',
    tagline: 'From timber camp to modern republic',
    description: 'Begin on an untouched raw-resource frontier with zero pre-built towns. Gather timber, stone, and clay, raise your Elder Circle, and guide a fledgling nation from the Stone Age to the Information Age.',
    defaults: {
      width: 96,
      height: 96,
      startYear: 1950,
      seed: 1001,
      nationMode: true,
      frontier: true,
    },
  },
  {
    id: 'human_history_10k',
    group: 'Workforce Scenarios',
    name: '10,000 Years to Singularity',
    tagline: 'Untamed jungle (8000 BCE) -> Agriculture -> Industry -> Singularity',
    description: 'Simulate 10,000 years of human history. Most of the world begins as dense untamed jungle with sparse hidden minerals and zero pre-built industries. Clear forest into agriculture first to grow your population, build raw dirt -> gravel -> asphalt roads (taking real time), industrialize, trade via border customs, and achieve Singularity.',
    defaults: {
      width: 112,
      height: 112,
      startYear: 1950,
      seed: 8000,
      wilderness10k: true,
      mapgen: { terrain: 'hilly', rivers: 'flowing', climate: 'temperate' },
      settings: {
        ...SINGULARITY_MODE_SETTINGS,
        stagedConstruction: true,
        realisticConstruction: true,
        materialConstruction: true,
        customs: true,
        // One game: the Civ-RTS layer (villagers, buildings, armies, rival civilization) runs inside the campaign
        ...CIV_RTS_MODE_SETTINGS,
        // A Civ day of 480 ticks lasted 12 s at normal speed: villagers ran home and the map went dark every 12 s.
        dayCycleTicks: 2400,
      },
    },
  },
  {
    id: 'singularity_protocol',
    group: 'Workforce Scenarios',
    name: 'Singularity Protocol',
    tagline: 'Manufacture, sell for wealth, fund R&D & achieve Singularity',
    description: 'Factorio-style industrial campaign. Manage people as aggregate resource pools (no individual sprites), haul raw ore and finished goods by truck, bus, and train, sell high-tier products for wealth, invest in R&D, and assemble the Singularity Core.',
    defaults: {
      width: 112,
      height: 112,
      startYear: 1960,
      seed: 5200,
      mapgen: { terrain: 'hilly', rivers: 'few', climate: 'temperate' },
      settings: { ...SINGULARITY_MODE_SETTINGS },
      objective: { type: 'companyValue', target: 10000000, timeLimitYears: 35 },
    },
  },
  {
    id: 'coal_valley',
    group: 'Workforce Scenarios',
    name: 'Coal Valley',
    tagline: 'Truck coal & bus commuters to staff your first mine',
    description: 'Tutorial scenario for Workforce Economy mode. People are managed as aggregate pools (no individual sprites). Connect coal trucks to the power station and run buses so the mine stays at least 80% staffed.',
    defaults: {
      width: 80,
      height: 80,
      startYear: 1955,
      seed: 5101,
      mapgen: { terrain: 'flat', rivers: 'few', climate: 'temperate' },
      settings: { ...WORKFORCE_MODE_SETTINGS, industryDepletion: false },
      objective: { type: 'cargoDelivery', cargoId: 'COAL', target: 2000, timeLimitYears: 10 },
    },
  },
  {
    id: 'iron_frontier',
    group: 'Workforce Scenarios',
    name: 'Iron Frontier',
    tagline: 'Long-haul iron rail, steel chain & skilled workers',
    description: 'Iron seams lie 40 tiles from the steelworks, making freight trains essential. Balance coal and ore rail deliveries with educated worker commutes to produce 3,000 tonnes of steel within 10 years.',
    defaults: {
      width: 112,
      height: 112,
      startYear: 1962,
      seed: 5102,
      mapgen: { terrain: 'hilly', rivers: 'few', climate: 'temperate' },
      settings: { ...WORKFORCE_MODE_SETTINGS },
      objective: { type: 'cargoDelivery', cargoId: 'STEL', target: 3000, timeLimitYears: 10 },
    },
  },
  {
    id: 'boomtown',
    group: 'Workforce Scenarios',
    name: 'Boomtown',
    tagline: 'Supply food, goods & materials to grow the capital',
    description: 'Keep the capital supplied with Food, Goods, and Building Materials by truck, bus, and train. Unmet town needs drive away workers and stall your industries — grow the capital to 5,000 residents.',
    defaults: {
      width: 96,
      height: 96,
      startYear: 1968,
      seed: 5103,
      mapgen: { terrain: 'flat', rivers: 'few', climate: 'temperate' },
      settings: { ...WORKFORCE_MODE_SETTINGS },
      objective: { type: 'cargoDelivery', cargoId: 'GOOD', target: 5000, timeLimitYears: 18 },
    },
  },
  {
    id: 'exhausted_hills',
    group: 'Workforce Scenarios',
    name: 'Exhausted Hills',
    tagline: 'Depleting mines, geological surveys & machinery',
    description: 'Your starting mines are already half depleted. Survey new hills, supply industrial machinery to automate extraction, and expand your rail network to stay profitable for 25 years.',
    defaults: {
      width: 112,
      height: 112,
      startYear: 1972,
      seed: 5104,
      mapgen: { terrain: 'hilly', rivers: 'few', climate: 'temperate' },
      settings: { ...WORKFORCE_MODE_SETTINGS, initialMineReserveFraction: 0.5 },
      objective: { type: 'companyValue', target: 1500000, timeLimitYears: 25 },
    },
  },
  {
    id: 'workforce_republic',
    group: 'Workforce Scenarios',
    name: 'Workforce Republic',
    tagline: 'Full sandbox: 15-resource chain on trucks, buses & trains',
    description: 'Open-ended Workforce Economy sandbox with finite mining reserves, industry staffing, storage back-pressure, and strictly ground transport (trucks, buses, and trains).',
    defaults: {
      width: 128,
      height: 128,
      startYear: 1960,
      seed: 5105,
      mapgen: { terrain: 'hilly', rivers: 'few', climate: 'temperate' },
      settings: { ...WORKFORCE_MODE_SETTINGS },
    },
  },
  stress('stress_s', 192, 1000), stress('stress_m', 192, 4000), stress('stress_l', 512, 4000),
  stress('stress_xl', 512, 8000, 'A 512x512 showcase world with up to 8000 running vehicles across all transport types: buses, mail and freight trucks, double-track signalled passenger and freight trains (steam, diesel, electric, HST, monorail, maglev), ships, planes and helicopters.'),
  {
    id: 'stress_nation',
    group: 'Stress tests',
    name: 'Stress test: 192 map, Republic + 1200 vehicles',
    description: 'A 192x192 Nation/Republic + multi-modal transit stress scenario: geological deposits, multi-era Nation buildings, active construction sites, twin parallel signalled rail corridors, road fleets, ships and aircraft.',
    defaults: {},
    stress: { size: 192, vehicles: 1200, seed: 42, nation: true, label: '192 / Republic' },
  },
];

/** Scenario ids. */
export const SCENARIO_IDS = SCENARIOS.map((s) => s.id);

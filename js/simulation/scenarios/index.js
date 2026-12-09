/**
 * Scenario registry: list of selectable worlds (authored narrative presets + stress tests).
 */
import { CITY_MODE_SETTINGS, REPUBLIC_MODE_SETTINGS, REALISTIC_REPUBLIC_SETTINGS } from '../settings.js';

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

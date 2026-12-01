/**
 * Scenario registry: list of selectable worlds and the builder that prepares each one.
 */
import { MOSCOW_DATA } from './moscowRegistry.js';
import { initGoals } from '../goals.js';
import { TOKYO_SCENARIO_META, buildTokyoScenario } from './tokyo.js';
import { MUMBAI_SCENARIO_META, buildMumbaiScenario } from './mumbai.js';
import { LONDON_SCENARIO_META, buildLondonScenario } from './london.js';

/** Selectable scenarios (ids are stored in state.scenario). */
export const SCENARIOS = [
  { id: 'random', name: 'Random world', description: 'Procedurally generated world', defaults: {} },
  { id: 'moscow', name: 'Moscow (real map)', description: 'Moscow inside the MKAD ring built from OpenStreetMap data: Moskva river, Kremlin, Garden Ring, TTK, MKAD, radial avenues, metro lines, districts', defaults: { objective: { type: 'companyValue', target: 200000000, timeLimitYears: 10 } } },
  { id: 'tokyo', name: TOKYO_SCENARIO_META.name, description: TOKYO_SCENARIO_META.description, defaults: { width: TOKYO_SCENARIO_META.width, height: TOKYO_SCENARIO_META.height, startYear: TOKYO_SCENARIO_META.startYear } },
  { id: 'mumbai', name: MUMBAI_SCENARIO_META.name, description: MUMBAI_SCENARIO_META.description, defaults: { width: MUMBAI_SCENARIO_META.width, height: MUMBAI_SCENARIO_META.height, startYear: MUMBAI_SCENARIO_META.startYear } },
  { id: 'london', name: LONDON_SCENARIO_META.name, description: LONDON_SCENARIO_META.description, defaults: { width: LONDON_SCENARIO_META.width, height: LONDON_SCENARIO_META.height, startYear: LONDON_SCENARIO_META.startYear } },
];

/** Scenario ids. */
export const SCENARIO_IDS = SCENARIOS.map((s) => s.id);

/**
 * Apply a named scenario to a game created without procedural generation.
 * @param {string} id 'moscow'
 * @param {object} game Game instance
 * @param {object} [map] override map object (tests); defaults to the baked MOSCOW
 * @returns {object} build report (see buildMoscow)
 */
export function buildScenario(id, game, map = MOSCOW_DATA.map, opts = undefined) {
  if (id === 'tokyo') return buildTokyoScenario(game);
  if (id === 'mumbai') return buildMumbaiScenario(game);
  if (id === 'london') return buildLondonScenario(game);
  if (id !== 'moscow') throw new Error(`Unknown scenario ${id}`);
  if (!MOSCOW_DATA.build) throw new Error('Moscow data not loaded: await loadMoscowData() (or import scenarios/moscowData.js)');
  if (!map) throw new Error('Moscow map not baked yet: run bun tools/moscow/bake.js');
  const report = opts ? MOSCOW_DATA.build(game, map, opts) : MOSCOW_DATA.build(game, map);
  initGoals(game.state); // after prebuilt vehicles: their ids are the goal baseline
  return report;
}

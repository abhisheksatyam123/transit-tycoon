/**
 * Tutorial goals for random worlds: a short staged list (build, route, deliver, carry, profit, value).
 * Stages are checked from cumulative state, so they complete even if the player did the work before
 * the list was first opened. The record lives in state.rgoals and is created lazily on the first UI
 * request (game.goals()), so a random world's state, saves and tools/world-hash.js output are unchanged
 * until the player opens the Goals window. No cash rewards: only news. Pure: no DOM.
 * After the 7 tutorial stages come longer city goals (TUTORIAL_GOAL_COUNT onwards): services, a happy town,
 * a big town and a $1M company, so a random world keeps a direction after the tutorial.
 * When `republicMode` or `techDrivenAges` is enabled, `REPUBLIC_FIVE_YEAR_GOALS` is selected automatically.
 */
import { notify } from './news.js';
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { RESEARCH_BUILDING_YIELDS } from '../config/techTree.js';
import { POWER_BUILDING_BY_ID, WATER_BUILDING_BY_ID } from '../config/supplyBuildings.js';
import { computeCityHappiness } from './cityServices.js';
import { calculateCompanyValue, totalRecentProfit } from './loco/company.js';
import { getSetting } from './settings.js';
import { isTechDrivenAges, getCurrentTechAge } from './techTree.js';

/** Freight cargo ids: everything delivered except passengers and mail. */
const PEOPLE = new Set(['PASS', 'MAIL']);

/** Industrial cargo ids counted toward the Republic Five-Year Plan output milestone. */
const INDUSTRIAL_CARGOS = ['STEL', 'GOOD', 'CGDS', 'VEHI', 'ELEC'];

/** Completed power/water generator building ids required for the Republic utilities milestone. */
const POWER_GENERATOR_IDS = new Set(['coal_power_plant', 'solar_plant', 'gas_power_plant', 'wind_turbine']);
const WATER_GENERATOR_IDS = new Set(['water_pump']);

/**
 * Stage definitions in order. `progress(state)` returns {v, t}; the stage is done when v >= t.
 * `unit` is only for display ('t' tonnes, '' plain count, '$' money).
 */
export const RANDOM_GOALS = [
  { id: 'station', title: 'Build your first station', hint: 'Use the Road or Rail tool and place a station next to a town.', unit: '',
    progress: (s) => ({ v: Math.min(1, s.stations.filter((st) => st.ownerId == null).length), t: 1 }) },
  { id: 'route', title: 'Buy a vehicle and give it 2 orders', hint: 'Open a depot, buy a vehicle, then add two stations as its orders.', unit: '',
    progress: (s) => ({ v: Math.min(1, s.vehicles.filter((v) => v.ownerId == null && v.orders.length >= 2).length), t: 1 }) },
  { id: 'income', title: 'Earn your first delivery income', hint: 'Load a vehicle at one station and unload it at another: the first delivery pays.', unit: '',
    progress: (s) => ({ v: Math.min(1, s.company.cargoUnitsTotalDelivered || 0), t: 1 }) },
  { id: 'freight200', title: 'Deliver 200 t of any freight cargo', hint: 'Run a freight route (coal, goods, oil...). Any cargo except passengers and mail counts.', unit: 't',
    progress: (s) => ({ v: freightTotal(s), t: 200 }) },
  { id: 'pax500', title: 'Carry 500 passengers', hint: 'Connect two busy towns with a bus or train service.', unit: '',
    progress: (s) => ({ v: s.company.cargoDelivered?.PASS || 0, t: 500 }) },
  { id: 'profit5', title: 'Have 5 vehicles making a profit', hint: 'Keep the best routes and add vehicles where cargo waits.', unit: '',
    progress: (s) => ({ v: s.vehicles.filter((v) => v.ownerId == null && totalRecentProfit(v) > 0).length, t: 5 }) },
  { id: 'value250k', title: 'Reach company value $250,000', hint: 'Company value = cash - loan + vehicle value + 8 x recent profit. Repay the loan to raise it.', unit: '$',
    progress: (s) => ({ v: Math.max(0, calculateCompanyValue(s.company, s.vehicles.filter((v) => v.ownerId == null)).companyValue), t: 250000 }) },
  // ---- city goals (after the tutorial)
  { id: 'service', title: 'Build a clinic, school or park', hint: 'Landscape > City buildings. Services near houses raise happiness; in the City sim play style happy towns grow faster.', unit: '',
    progress: (s) => ({ v: Math.min(1, civicBuildingCount(s)), t: 1 }) },
  { id: 'happy60', title: 'Make a town 60% happy', hint: 'Cover a town with health, education and recreation, keep factories away from houses and roads flowing (move people by transit).', unit: '%',
    progress: (s) => ({ v: bestTownHappiness(s), t: 60 }) },
  { id: 'town3000', title: 'Grow a town to 3,000 people', hint: 'Towns grow when you move their passengers, mail and goods, and faster when they are happy.', unit: '',
    progress: (s) => ({ v: s.towns.reduce((m, t) => Math.max(m, t.population || 0), 0), t: 3000 }) },
  { id: 'value1m', title: 'Reach company value $1,000,000', hint: 'Grow your best routes, replace old vehicles and repay the loan.', unit: '$',
    progress: (s) => ({ v: Math.max(0, calculateCompanyValue(s.company, s.vehicles.filter((v) => v.ownerId == null)).companyValue), t: 1000000 }) },
];

/** Number of tutorial stages at the start of RANDOM_GOALS (the rest are longer city goals). */
export const TUTORIAL_GOAL_COUNT = 7;

/**
 * Progressive Five-Year Plan Directives & Tech-Age milestones for Republic Mode / Tech-Driven Ages.
 */
export const REPUBLIC_FIVE_YEAR_GOALS = [
  {
    id: 'rep_utilities',
    directiveCode: 'FYP-01',
    title: 'Establish Power & Water Utilities',
    briefing: 'No settlement survives without light and clean water. Commission both a generating station and a municipal water pump to anchor the Republic grid.',
    completionHeadline: 'DIRECTIVE FYP-01 FULFILLED: Power and water mains are live across the Republic.',
    hint: 'Build both a completed power generator (Coal/Gas/Solar Power Plant or Wind Turbine) and a completed Water Pump to supply your Republic.',
    unit: '',
    progress: (s) => ({ v: utilityCoverageCount(s), t: 2 }),
  },
  {
    id: 'rep_research',
    directiveCode: 'FYP-02',
    title: 'Build a School or start Research',
    briefing: 'An industrial state rises on educated engineers. Open your first academy or commission an active research program in the Tech Tree.',
    completionHeadline: 'DIRECTIVE FYP-02 FULFILLED: The Republic Science & Education Bureau is operational.',
    hint: 'Build a School, University, or Research Lab, or select your first technology in the Tech Tree.',
    unit: '',
    progress: (s) => ({ v: researchStarted(s) ? 1 : 0, t: 1 }),
  },
  {
    id: 'rep_age2',
    directiveCode: 'FYP-03',
    title: 'Reach Age II: Industrialization & Rail',
    briefing: 'Break out of the steam era. Complete any Tier 1 research program to unlock diesel locomotives, steel spans, and heavy mills.',
    completionHeadline: 'DIRECTIVE FYP-03 FULFILLED: Heavy metallurgy and diesel traction usher in Age II.',
    hint: 'Research any Tier 1 technology (Industrial Metallurgy, Mechanized Farming, or Urban Planning).',
    unit: '',
    progress: (s) => ({ v: Math.min(1, getCurrentTechAge(s).index), t: 1 }),
  },
  {
    id: 'rep_age3',
    directiveCode: 'FYP-04',
    title: 'Reach Age III: Aviation & Heavy Industry',
    briefing: 'Expand beyond the valleys. Complete a Tier 2 breakthrough to open regional air corridors, highways, and accredited universities.',
    completionHeadline: 'DIRECTIVE FYP-04 FULFILLED: Regional aviation and higher education inaugurate Age III.',
    hint: 'Research any Tier 2 technology (Bauxite Refining, Higher Education, or Smart Traffic Control).',
    unit: '',
    progress: (s) => ({ v: Math.min(2, getCurrentTechAge(s).index), t: 2 }),
  },
  {
    id: 'rep_age4',
    directiveCode: 'FYP-05',
    title: 'Reach Age IV: Modern Logistics & Electrification',
    briefing: 'String catenary over the mainlines and build precision fabs. Complete a Tier 3 technology to launch high-speed electrified logistics.',
    completionHeadline: 'DIRECTIVE FYP-05 FULFILLED: Electrified rail and silicon fabs propel the Republic into Age IV.',
    hint: 'Research any Tier 3 technology (Semiconductors, Automotive Engineering, or High-Density Skyline).',
    unit: '',
    progress: (s) => ({ v: Math.min(3, getCurrentTechAge(s).index), t: 3 }),
  },
  {
    id: 'rep_industrial',
    directiveCode: 'FYP-06',
    title: 'Achieve 500 t Industrial Steel/Goods Output',
    briefing: 'Prove the strength of the state supply chain. Deliver 500 tonnes of finished steel, consumer goods, vehicles, or electronics across your network.',
    completionHeadline: 'DIRECTIVE FYP-06 FULFILLED: 500 tonnes of heavy industrial output delivered on schedule!',
    hint: 'Deliver 500 t of Steel, Goods, Vehicles, or Electronics across your Republic transport network.',
    unit: 't',
    progress: (s) => ({ v: industrialOutputTotal(s), t: 500 }),
  },
  {
    id: 'rep_age5',
    directiveCode: 'FYP-07',
    title: 'Reach Age V: Information Age',
    briefing: 'Transition the Republic into a self-sustaining modern economy. Complete a Tier 4 technology to unlock Maglev corridors and automatic town evolution.',
    completionHeadline: 'DIRECTIVE FYP-07 FULFILLED: Information Age reached — towns now evolve autonomously!',
    hint: 'Research a Tier 4 technology (Automation & Robotics or Green Metropolis) to reach Age V: Information Age and unlock automatic town evolution.',
    unit: '',
    progress: (s) => ({ v: Math.min(4, getCurrentTechAge(s).index), t: 4 }),
  },
  {
    id: 'rep_age6',
    directiveCode: 'FYP-08',
    title: 'Reach Age VI: AI & Robotics Age',
    briefing: 'Crown the Five-Year Plan with next-century infrastructure. Complete a Tier 5 breakthrough to bring neural compute grids, robotics, and eVTOLs online.',
    completionHeadline: 'DIRECTIVE FYP-08 FULFILLED: The AI & Robotics Age crowns the Grand Five-Year Plan!',
    hint: 'Research a Tier 5 technology to usher in the AI & Robotics Age and complete the Five-Year Plan.',
    unit: '',
    progress: (s) => ({ v: Math.min(5, getCurrentTechAge(s).index), t: 5 }),
  },
];

/** True when a completed research/education building exists or research has started/unlocked. */
export function researchStarted(state) {
  if (state?.research?.activeTechId || state?.research?.active) return true;
  if (Array.isArray(state?.research?.unlocked) && state.research.unlocked.length > 0) return true;
  for (const b of state?.cityBuildings || []) {
    if (b && b.stage === 3 && RESEARCH_BUILDING_YIELDS[b.buildingId]) return true;
  }
  return false;
}

/** Count of distinct utility networks (power + water, 0..2) with at least one completed generator facility. */
export function utilityCoverageCount(state) {
  let hasPower = false;
  let hasWater = false;
  for (const b of state?.cityBuildings || []) {
    if (!b || b.stage !== 3) continue;
    const pSpec = POWER_BUILDING_BY_ID[b.buildingId];
    if (POWER_GENERATOR_IDS.has(b.buildingId) || (pSpec && pSpec.powerNode === 'plant')) {
      hasPower = true;
    }
    const wSpec = WATER_BUILDING_BY_ID[b.buildingId];
    if (WATER_GENERATOR_IDS.has(b.buildingId) || (wSpec && wSpec.waterNode === 'pump')) {
      hasWater = true;
    }
  }
  return (hasPower ? 1 : 0) + (hasWater ? 1 : 0);
}

/** Total units of industrial cargo (Steel, Goods, Vehicles, Electronics) delivered by the company. */
export function industrialOutputTotal(state) {
  const cd = state?.company?.cargoDelivered || {};
  let n = 0;
  for (const id of INDUSTRIAL_CARGOS) n += cd[id] || 0;
  return n;
}

/** Select the active goal track: Republic Five-Year Plan when `republicMode` or `techDrivenAges` is on, else Classic. */
export function getGoals(state) {
  if (getSetting(state, 'republicMode') === true || isTechDrivenAges(state)) {
    return REPUBLIC_FIVE_YEAR_GOALS;
  }
  return RANDOM_GOALS;
}

/** Completed civic city buildings (clinics, schools, parks...). */
export function civicBuildingCount(state) {
  let n = 0;
  for (const b of state.cityBuildings || []) {
    if (!b || b.stage !== 3) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    if ((b.category || (spec && spec.category)) === 'civic') n++;
  }
  return n;
}

/** Highest town happiness: the monthly value when happinessGrowth stores it, otherwise computed (cached). */
export function bestTownHappiness(state) {
  let best = -1;
  for (const t of state.towns) if (typeof t.happiness === 'number') best = Math.max(best, t.happiness);
  if (best >= 0) return best;
  const r = computeCityHappiness(state);
  return (r.townScores || []).reduce((m, t) => Math.max(m, t.overall || 0), 0);
}

/** Total units of non-passenger cargo delivered by the company. */
export function freightTotal(state) {
  let n = 0;
  for (const [id, units] of Object.entries(state.company.cargoDelivered || {})) if (!PEOPLE.has(id)) n += units;
  return n;
}

/**
 * Create the record (idempotent).
 * Allowed on random worlds and on non-stress scenarios that have no custom `state.goals` array
 * (so Story Scenarios like `iron_valley_1960`, `krasny_frostline`, and `delta_free_port` run FYP-01..08).
 */
export function ensureRandomGoals(state) {
  if (!state) return null;
  if (Array.isArray(state.goals) && state.goals.length > 0) return null;
  if (state.nation && state.nation.enabled) return null;
  if (state.scenario && String(state.scenario).startsWith('stress_')) return null;
  state.rgoals ??= { index: 0, done: [] };
  return state.rgoals;
}

/**
 * Check the current stage and any that complete in the same check. Posts a 'Goal complete' news item
 * per completion and emits 'goal'. Returns the number completed. No-op until the record exists.
 * @param {{state:object, emit?:Function}} ctx
 */
export function evaluateRandomGoals(ctx) {
  const g = ctx.state.rgoals;
  if (!g) return 0;
  const goals = getGoals(ctx.state);
  let n = 0;
  while (g.index < goals.length) {
    const goal = goals[g.index];
    const { v, t } = goal.progress(ctx.state);
    if (!(v >= t)) break;
    g.done.push(goal.id);
    g.index++;
    n++;
    const headline = goal.completionHeadline || `Goal complete: ${goal.title}!`;
    const cat = goal.directiveCode ? 'republic' : 'general';
    notify(ctx, headline, 'good', undefined, undefined, cat);
    if (ctx.emit) ctx.emit('goal', { id: goal.id, title: goal.title, directiveCode: goal.directiveCode || null, reward: 0 });
  }
  return n;
}

/**
 * UI entry point: create the record on first request, evaluate, and return one row per stage.
 * @returns {{goals:object[], completed:number, total:number}}
 */
export function randomGoalSnapshot(ctx) {
  const g = ensureRandomGoals(ctx.state);
  if (!g) return { goals: [], completed: 0, total: 0 };
  const goals = getGoals(ctx.state);
  evaluateRandomGoals(ctx);
  const rows = goals.map((goal, i) => {
    const done = g.done.includes(goal.id);
    const active = !done && i === g.index;
    const p = goal.progress(ctx.state);
    return {
      id: goal.id,
      title: goal.title,
      hint: goal.hint,
      unit: goal.unit,
      done,
      active,
      v: p.v,
      t: p.t,
      ...(goal.directiveCode ? { directiveCode: goal.directiveCode } : {}),
      ...(goal.briefing ? { briefing: goal.briefing } : {}),
      ...(goal.completionHeadline ? { completionHeadline: goal.completionHeadline } : {}),
    };
  });
  return { goals: rows, completed: g.done.length, total: goals.length };
}

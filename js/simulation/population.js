/**
 * R7 population dynamics (Workers & Resources style): residents age, are born, die, learn a trade and
 * migrate, and some jobs (tier 2/3 recipe buildings) need a share of skilled workers.
 *
 * Opt-in (`populationDynamics`, default off, on in the Republic play style). With the setting off nothing
 * runs, `state.population` is never created and `building.pop` / `town.population` keep their historical
 * values, so saves, hashes and the workforce model stay byte-identical.
 *
 * Aggregate cohorts only (no individual citizens), one pool per residential source, in ascending id order:
 *   - completed residential city buildings (`spec.pop > 0`), key `b<id>`. The new total is written back
 *     into `state.cityBuildings[i].pop` (clamped to the catalogue capacity), so citizen needs and the
 *     workforce model see the current residents (workforce.js reads `b.pop` while the setting is on).
 *   - towns, key `t<id>`. A town's `population` is owned by OpenLoco's house count
 *     (`towns.recomputePopulation`, called by `townGrowth.rollTownStats`), so it is NOT written here: the
 *     town pool is capped at the house-derived figure and only falls below it when people leave (the
 *     legacy total still counts the houses, vacancies included).
 *
 * Monthly flow (all integer, deterministic):
 *   aging children -> workers (1/15 per month), workers -> retired (1/500)
 *   deaths children 1/4800, workers 1/3600, retired 1/360 per month
 *   births 1/900 per worker per month (fractional remainder carried in the record, so small pools
 *     still see a birth every few months instead of rounding to zero forever)
 *   education: the skilled share of the workers converges (1/24 of the gap per month) towards
 *     0.9 * education score (cityServices coverage / research level)
 *   migration: happiness < 40 (or high unemployment) -> workers leave; happiness >= 65 with open jobs
 *     and vacancies -> workers arrive
 * Every pool is clamped to its capacity, so populations never exceed the housing and never go negative.
 */
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { BUILDING_RECIPES } from '../config/supplyChain.js';
import { getSetting } from './settings.js';
import { computeCityHappiness, getServiceCoverageIndex, educationScoreAt } from './cityServices.js';
import { WORKER_SHARE } from './cityDemand.js';
import { manhattan } from './state.js';
import { townHousePopulation } from './towns.js';

/** Share of a pool that is children / workers / retired when a pool is first seeded. */
export const CHILDREN_SHARE = 0.2;
/** Share of children that become workers per month (1/15: a child stays a child ~15 months). */
export const AGE_CHILDREN_PER_MONTH = 1 / 15;
/** Share of workers that retire per month (1/500). */
export const AGE_WORKERS_PER_MONTH = 1 / 500;
/** Births per worker per month (1/900). */
export const BIRTHS_PER_WORKER_PER_MONTH = 1 / 900;
/** Monthly death rates per cohort. */
export const DEATH_CHILDREN_PER_MONTH = 1 / 4800;
export const DEATH_WORKERS_PER_MONTH = 1 / 3600;
export const DEATH_RETIRED_PER_MONTH = 1 / 360;
/** Share of the gap to the education target closed per month (1/24: about two years). */
export const SKILLED_CONVERGENCE = 1 / 24;
/** Highest share of workers that education can make skilled. */
export const SKILLED_MAX_SHARE = 0.9;
/** Monthly migration pressure at the extreme (2% of the workers). */
export const MIGRATION_RATE = 0.02;
/** Below this happiness residents leave; at or above HAPPY_AT_OR_ABOVE they arrive (with jobs). */
export const UNHAPPY_BELOW = 40;
export const HAPPY_AT_OR_ABOVE = 65;
/** Unemployment share above which workers also leave for lack of jobs (and its migration weight). */
export const UNEMPLOYED_DEPART_ABOVE = 0.25;
export const UNEMPLOYED_DEPART_WEIGHT = 0.5;
/** Skilled share a recipe tier requires (tier 1 / civic / power: none). */
export const SKILLED_SHARE_BY_TIER = Object.freeze({ 1: 0, 2: 0.3, 3: 0.5 });

/** Republic Mode survival mortality & severe escape constants (inactive in Classic Mode). */
export const REPUBLIC_SEVERE_ESCAPE_BELOW = 30;
export const REPUBLIC_ESCAPE_MULTIPLIER_MAX = 2.5;
export const REPUBLIC_HEALTH_MORTALITY_RATE = 0.0005;
export const REPUBLIC_FREEZE_MORTALITY_RATE = 0.001;
export const REPUBLIC_POLLUTION_MORTALITY_RATE = 0.0002;
export const REPUBLIC_POLLUTION_MORTALITY_THRESHOLD = 35;

/** True when population dynamics are enabled for this state. */
export function populationDynamicsEnabled(state) {
  return !!getSetting(state, 'populationDynamics');
}

/**
 * Share of the jobs of a building that must be filled by skilled workers.
 * Accepts a catalogue definition (`{ id }`) or a placed record (`{ buildingId }`).
 * Tier 1 (mines, farms), civic buildings and the power plant need none; tier 2 (refineries, food
 * plants, fabs) 30%; tier 3 (car plant, workshop, logistics) 50%.
 * @param {object|null|undefined} defOrRecord
 * @returns {number} 0..1
 */
export function requiredSkilledShare(defOrRecord) {
  if (!defOrRecord) return 0;
  const id = defOrRecord.buildingId || defOrRecord.id;
  const recipe = id ? BUILDING_RECIPES[id] : null;
  if (!recipe || recipe.sector === 'power') return 0;
  return SKILLED_SHARE_BY_TIER[recipe.tier] || 0;
}

/** Clamp helper (integers, never negative). */
function count(v) {
  const n = Math.floor(Number(v) || 0);
  return n > 0 ? n : 0;
}

/** Seed a cohort pool for `total` people: 20% children, 60% workers (WORKER_SHARE), the rest retired. */
export function seedCohorts(total) {
  const t = count(total);
  const children = Math.min(t, Math.round(t * CHILDREN_SHARE));
  const workers = Math.min(t - children, Math.round(t * WORKER_SHARE));
  return { children, workers, retired: t - children - workers, skilled: 0 };
}

/** Total people in a cohort pool. */
export function cohortTotal(c) {
  return count(c && c.children) + count(c && c.workers) + count(c && c.retired);
}

/** Scale a pool down to `capacity` people (deterministic; the remainder goes to the workers). */
function clampToCapacity(c, capacity) {
  const total = cohortTotal(c);
  const cap = capacity == null ? total : count(capacity);
  if (total <= cap) return c;
  if (cap <= 0) return { children: 0, workers: 0, retired: 0, skilled: 0 };
  const f = cap / total;
  let children = Math.floor(c.children * f);
  let workers = Math.floor(c.workers * f);
  let retired = Math.floor(c.retired * f);
  let rem = cap - (children + workers + retired);
  while (rem > 0) { workers++; rem--; }
  return { children, workers, retired, skilled: Math.min(count(c.skilled), workers) };
}

/**
 * Advance one cohort pool by one month (pure; no state access).
 *
 * @param {object} input `{ children, workers, retired, skilled }` (skilled is a subset of workers)
 * @param {object} [opts]
 * @param {number} [opts.education] education score 0..100 for this source
 * @param {number|null} [opts.happiness] happiness score 0..100; null/undefined disables migration
 * @param {number} [opts.capacity] housing capacity (population cap after the step)
 * @param {number|null} [opts.jobsOpen] open jobs reachable city-wide; null/undefined = unknown (no limit)
 * @param {number|null} [opts.unemployment] city-wide unemployed share 0..1; null/undefined = unknown
 * @param {number} [opts.birthCarry] fractional births carried over from last month (0..1)
 * @returns {{children:number,workers:number,retired:number,skilled:number,total:number,birthCarry:number,
 *            flows:{births:number,deaths:number,arrivals:number,departures:number,agedToWorkers:number,agedToRetired:number}}}
 */
export function stepCohorts(input, opts = {}) {
  let children = count(input && input.children);
  let workers = count(input && input.workers);
  let retired = count(input && input.retired);
  let skilled = Math.min(count(input && input.skilled), workers);
  const flows = { births: 0, deaths: 0, arrivals: 0, departures: 0, agedToWorkers: 0, agedToRetired: 0 };

  // -- aging ------------------------------------------------------------------------------------
  const toWorkers = Math.min(children, Math.floor(children * AGE_CHILDREN_PER_MONTH));
  children -= toWorkers;
  workers += toWorkers;
  flows.agedToWorkers = toWorkers;
  const toRetired = Math.min(workers, Math.floor(workers * AGE_WORKERS_PER_MONTH));
  workers -= toRetired;
  retired += toRetired;
  flows.agedToRetired = toRetired;

  // -- deaths -----------------------------------------------------------------------------------
  const extraDeath = opts.extraDeathRate > 0 && Number.isFinite(Number(opts.extraDeathRate))
    ? Math.min(0.25, Number(opts.extraDeathRate))
    : 0;
  let dChildren = Math.min(children, Math.floor(children * (DEATH_CHILDREN_PER_MONTH + extraDeath * 0.6)));
  let dWorkers = Math.min(workers, Math.floor(workers * (DEATH_WORKERS_PER_MONTH + extraDeath * 0.8)));
  let dRetired = Math.min(retired, Math.floor(retired * (DEATH_RETIRED_PER_MONTH + extraDeath * 1.4)));
  if (extraDeath > 0 && (dChildren + dWorkers + dRetired) === 0) {
    const alive = children + workers + retired;
    if (alive > 0 && alive * extraDeath >= 0.5) {
      if (retired > 0) dRetired = 1;
      else if (workers > 0) dWorkers = 1;
      else dChildren = 1;
    }
  }
  children -= dChildren;
  workers -= dWorkers;
  retired -= dRetired;
  flows.deaths = dChildren + dWorkers + dRetired;

  // -- births (fractional remainder carried, so small pools are not stuck at zero) ---------------
  const carry = Math.max(0, Math.min(1, Number(opts.birthCarry) || 0));
  const rawBirths = workers * BIRTHS_PER_WORKER_PER_MONTH + carry;
  const births = Math.floor(rawBirths);
  const birthCarry = rawBirths - births;
  children += births;
  flows.births = births;

  // -- education: skilled share of the workers converges towards the education target ------------
  const edu = Math.max(0, Math.min(100, Number(opts.education) || 0));
  const target = Math.round(workers * (edu / 100) * SKILLED_MAX_SHARE);
  if (target > skilled) {
    skilled += Math.min(target - skilled, Math.max(1, Math.ceil((target - skilled) * SKILLED_CONVERGENCE)));
  } else if (target < skilled) {
    skilled -= Math.min(skilled - target, Math.max(1, Math.ceil((skilled - target) * SKILLED_CONVERGENCE)));
  }
  skilled = Math.min(skilled, workers);

  // -- migration --------------------------------------------------------------------------------
  const h = opts.happiness == null || !Number.isFinite(Number(opts.happiness)) ? null : Number(opts.happiness);
  // leaving pressure: unhappiness and, when known, a labour market without enough jobs
  let leave = h != null && h < UNHAPPY_BELOW ? (UNHAPPY_BELOW - h) / UNHAPPY_BELOW : 0;
  const un = opts.unemployment == null || !Number.isFinite(Number(opts.unemployment)) ? null : Number(opts.unemployment);
  if (un != null && un > UNEMPLOYED_DEPART_ABOVE) {
    const jobPressure = Math.min(1, (un - UNEMPLOYED_DEPART_ABOVE) / (1 - UNEMPLOYED_DEPART_ABOVE))
      * UNEMPLOYED_DEPART_WEIGHT;
    if (jobPressure > leave) leave = jobPressure;
  }
  if (leave > 0) {
    let rate = MIGRATION_RATE;
    if (opts.republicMode && h != null && h < REPUBLIC_SEVERE_ESCAPE_BELOW) {
      const collapse = (REPUBLIC_SEVERE_ESCAPE_BELOW - h) / REPUBLIC_SEVERE_ESCAPE_BELOW;
      rate *= 1 + collapse * (REPUBLIC_ESCAPE_MULTIPLIER_MAX - 1);
    }
    const want = Math.max(1, Math.round(workers * leave * rate));
    flows.departures = Math.min(workers, want);
    workers -= flows.departures;
  } else if (h != null && h >= HAPPY_AT_OR_ABOVE) {
    const open = opts.jobsOpen == null ? null : count(opts.jobsOpen);
    const headroom = opts.capacity == null ? 0 : Math.max(0, count(opts.capacity) - (children + workers + retired));
    if (headroom > 0 && (open == null || open > 0)) {
      const pressure = (h - HAPPY_AT_OR_ABOVE) / (100 - HAPPY_AT_OR_ABOVE);
      let want = Math.max(1, Math.round(workers * pressure * MIGRATION_RATE));
      want = Math.min(want, headroom);
      if (open != null) want = Math.min(want, open);
      flows.arrivals = Math.max(0, want);
      workers += flows.arrivals;
    }
  }

  const out = clampToCapacity({ children, workers, retired, skilled }, opts.capacity);
  return { ...out, total: cohortTotal(out), birthCarry, flows };
}

/** Cohort record of one source from `state.population` (`b<id>` / `t<id>`), or null. */
export function populationRecordFor(state, sourceKey) {
  const p = state && state.population;
  if (!p || !sourceKey) return null;
  const table = sourceKey[0] === 't' ? p.byTown : p.byBuilding;
  return table && table[sourceKey] ? table[sourceKey] : null;
}

/** Share of a source's workers that are skilled (0..1); 0 without a population record. */
export function skilledShare(state, sourceKey) {
  const rec = populationRecordFor(state, sourceKey);
  if (!rec || !(rec.workers > 0)) return 0;
  return Math.min(1, Math.max(0, (Number(rec.skilled) || 0) / rec.workers));
}

/**
 * Labour market from the last workforce pass: open jobs and the unemployed share.
 * `{ open: null, unemployment: null }` = unknown (workforce setting off or no pass yet).
 */
function labourMarket(state) {
  if (!getSetting(state, 'workforce')) return { open: null, unemployment: null };
  const wf = state.workforce;
  if (!wf || !wf.byBuilding) return { open: null, unemployment: null };
  const keys = Object.keys(wf.byBuilding).sort((a, b) => Number(a) - Number(b));
  let open = 0;
  for (let i = 0; i < keys.length; i++) {
    const r = wf.byBuilding[keys[i]];
    if (!r) continue;
    open += Math.max(0, (Number(r.jobs) || 0) - (Number(r.staffed) || 0));
  }
  const total = Math.max(0, Number(wf.totalWorkers) || 0);
  return { open, unemployment: total > 0 ? Math.max(0, Number(wf.unemployed) || 0) / total : null };
}

/** Happiness / education context for one monthly population pass (cached per call, not per source). */
function contextFor(state) {
  const report = computeCityHappiness(state);
  const scores = report && Array.isArray(report.townScores) ? report.townScores : [];
  const byTown = new Map();
  for (let i = 0; i < scores.length; i++) byTown.set(scores[i].id, scores[i]);
  const labour = labourMarket(state);
  return {
    overall: report && Number.isFinite(report.overall) ? report.overall : null,
    byTown,
    providers: getServiceCoverageIndex(state),
    jobsOpen: labour.open,
    unemployment: labour.unemployment,
  };
}

/** Happiness score of a residential building: its nearest town's score, else the city-wide score. */
function happinessForBuilding(state, building, ctx) {
  const towns = Array.isArray(state.towns) ? state.towns : [];
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < towns.length; i++) {
    const t = towns[i];
    if (!t) continue;
    const d = manhattan(building.originX, building.originY, t.x, t.y);
    if (d < bestD || (d === bestD && best && t.id < best.id)) { best = t; bestD = d; }
  }
  if (best) {
    const score = ctx.byTown.get(best.id != null ? best.id : 0);
    if (score && Number.isFinite(score.overall)) return score.overall;
  }
  return ctx.overall;
}

/** Education score of a residential building at its centre (0..100). */
function educationForBuilding(state, building, ctx) {
  const cx = (Number(building.originX) || 0) + ((Number(building.w) || 1) - 1) / 2;
  const cy = (Number(building.originY) || 0) + ((Number(building.h) || 1) - 1) / 2;
  return educationScoreAt(state, cx, cy, ctx.providers);
}

/** Previous record of a source, or null. */
function previousRecord(prev, table, key) {
  if (!prev || !prev[table] || !prev[table][key]) return null;
  return prev[table][key];
}

/** Turn a stepped pool + flows into the plain-JSON per-source record. */
function sourceRecord(pool, flows, capacity, happiness, education) {
  return {
    children: pool.children,
    workers: pool.workers,
    retired: pool.retired,
    skilled: pool.skilled,
    total: pool.total,
    capacity,
    happiness: happiness == null || !Number.isFinite(happiness) ? null : Math.round(happiness),
    education: Math.round(education),
    births: flows.births,
    deaths: flows.deaths,
    birthCarry: pool.birthCarry || 0,
    migration: { in: flows.arrivals, out: flows.departures },
  };
}

/**
 * Monthly population update (no-op returning null when the setting is off).
 *
 * Creates / replaces `state.population`:
 * ```
 * { year, month,
 *   byBuilding: { [b<id>]: { children, workers, retired, skilled, total, capacity, happiness, education,
 *                            births, deaths, birthCarry, migration: { in, out } } },
 *   byTown:     { [t<id>]: { ...same... } },
 *   births, deaths, arrivals, departures }
 * ```
 * Records of demolished buildings / deleted towns are dropped (the tables are rebuilt each month).
 * @param {object} state game state
 * @returns {object|null} the new record
 */
/** Sample local tile pollution (0..100) from state.environment if available. */
function localPollutionAt(state, x, y) {
  const env = state && state.environment;
  if (!env || typeof env !== 'object') return 0;
  const w = Number(env.width) || (state.map && Number(state.map.width)) || 0;
  const h = Number(env.height) || (state.map && Number(state.map.height)) || 0;
  if (!(w > 0) || !(h > 0)) return 0;
  const tx = Math.max(0, Math.min(w - 1, Math.round(Number(x) || 0)));
  const ty = Math.max(0, Math.min(h - 1, Math.round(Number(y) || 0)));
  const idx = ty * w + tx;
  if (env.pollution && env.pollution.length > idx) {
    const val = Number(env.pollution[idx]);
    return Number.isFinite(val) && val > 0 ? val : 0;
  }
  return 0;
}

/** Republic Mode extra monthly mortality rate from healthPenalty, winter freezing, and local pollution. */
function republicExtraDeathRate(state, x, y) {
  const cn = state && state.citizenNeeds;
  const healthPenalty = cn && Number.isFinite(cn.healthPenalty) && cn.healthPenalty > 0 ? cn.healthPenalty : 0;
  const winterColdPenalty = cn && Number.isFinite(cn.winterColdPenalty) && cn.winterColdPenalty > 0 ? cn.winterColdPenalty : 0;
  const healthDeath = healthPenalty * REPUBLIC_HEALTH_MORTALITY_RATE;
  const freezeDeath = winterColdPenalty >= 10 ? winterColdPenalty * REPUBLIC_FREEZE_MORTALITY_RATE : 0;
  const poll = localPollutionAt(state, x, y);
  const pollDeath = poll > REPUBLIC_POLLUTION_MORTALITY_THRESHOLD
    ? (poll - REPUBLIC_POLLUTION_MORTALITY_THRESHOLD) * REPUBLIC_POLLUTION_MORTALITY_RATE
    : 0;
  return healthDeath + freezeDeath + pollDeath;
}

export function updatePopulation(state) {
  if (!state || !populationDynamicsEnabled(state)) return null;

  const republicMode = getSetting(state, 'republicMode') === true;
  const prev = state.population && typeof state.population === 'object' ? state.population : null;
  const date = state.date && typeof state.date === 'object' ? state.date : {};
  const ctx = contextFor(state);
  const record = {
    year: typeof date.year === 'number' ? date.year : 0,
    month: typeof date.month === 'number' ? date.month : 0,
    byBuilding: {},
    byTown: {},
    births: 0,
    deaths: 0,
    arrivals: 0,
    departures: 0,
  };

  // -- residential city buildings (ascending id) ------------------------------------------------
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings.slice() : [];
  buildings.sort((a, b) => (a && a.id != null ? a.id : 0) - (b && b.id != null ? b.id : 0));
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    const capacity = spec && spec.pop > 0 ? spec.pop : 0;
    if (!(capacity > 0)) continue;
    const key = 'b' + b.id;
    const before = previousRecord(prev, 'byBuilding', key);
    const pool = before ? { children: before.children, workers: before.workers, retired: before.retired, skilled: before.skilled } : seedCohorts(capacity);
    const happiness = happinessForBuilding(state, b, ctx);
    const education = educationForBuilding(state, b, ctx);
    const stepOpts = {
      education, happiness, capacity, jobsOpen: ctx.jobsOpen, unemployment: ctx.unemployment,
      birthCarry: before ? before.birthCarry : 0,
    };
    if (republicMode) {
      stepOpts.republicMode = true;
      stepOpts.extraDeathRate = republicExtraDeathRate(state, b.originX, b.originY);
    }
    const stepped = stepCohorts(clampToCapacity(pool, capacity), stepOpts);
    record.byBuilding[key] = sourceRecord(stepped, stepped.flows, capacity, happiness, education);
    record.births += stepped.flows.births;
    record.deaths += stepped.flows.deaths;
    record.arrivals += stepped.flows.arrivals;
    record.departures += stepped.flows.departures;
    // Keep the existing systems (citizen needs, workforce) on the current residents.
    b.pop = stepped.total;
  }

  // -- towns (ascending id): pool capped by the house-derived population ------------------------
  const towns = Array.isArray(state.towns) ? state.towns.slice() : [];
  towns.sort((a, b) => (a && a.id != null ? a.id : 0) - (b && b.id != null ? b.id : 0));
  for (let i = 0; i < towns.length; i++) {
    const t = towns[i];
    if (!t) continue;
    const capacity = Math.max(0, Math.floor(townHousePopulation(state, t)));
    if (!(capacity > 0)) continue;
    const key = 't' + t.id;
    const before = previousRecord(prev, 'byTown', key);
    const pool = before ? { children: before.children, workers: before.workers, retired: before.retired, skilled: before.skilled } : seedCohorts(capacity);
    const score = ctx.byTown.get(t.id != null ? t.id : 0);
    const happiness = score && Number.isFinite(score.overall) ? score.overall : ctx.overall;
    const education = score && Number.isFinite(score.education) ? score.education : educationScoreAt(state, t.x, t.y, ctx.providers);
    const stepOpts = {
      education, happiness, capacity, jobsOpen: ctx.jobsOpen, unemployment: ctx.unemployment,
      birthCarry: before ? before.birthCarry : 0,
    };
    if (republicMode) {
      stepOpts.republicMode = true;
      stepOpts.extraDeathRate = republicExtraDeathRate(state, t.x, t.y);
    }
    const stepped = stepCohorts(clampToCapacity(pool, capacity), stepOpts);
    record.byTown[key] = sourceRecord(stepped, stepped.flows, capacity, happiness, education);
    record.births += stepped.flows.births;
    record.deaths += stepped.flows.deaths;
    record.arrivals += stepped.flows.arrivals;
    record.departures += stepped.flows.departures;
    // Deliberately NOT written back: towns.recomputePopulation derives town.population from the houses.
  }

  state.population = record;
  return record;
}

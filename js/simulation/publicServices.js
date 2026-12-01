/**
 * R8 Public services v1 — police, fire, health and education cover buildings inside a radius up to
 * a capacity, and uncovered fires / crime cost the city. Pure and deterministic (no Math.random,
 * no DOM, no UI/renderer imports).
 *
 * Gated by the `publicServices` setting. With the setting off nothing is computed, `state.publicServices`
 * is never created, `serviceStatus()` returns 1 for every service and `computeCityHappiness` keeps its
 * historical weights, so every game behaves exactly as before.
 *
 * Model (same shape as the R9 power grid): coverage is a point budget, not a network. A provider
 * building (police_station; fire_station; hospital; school + university) offers `capacity` points of
 * its service, scaled by its staffed share when the `workforce` setting is on. A consumer building
 * demands `pop + jobs` points. Providers are resolved by id from the specs, so this module does not
 * depend on the catalogue merge in js/config/cityBuildings.js.
 *
 * Who needs what (the documented `needsService` table):
 *  - residential: police, fire, health, education
 *  - commercial / office / industrial / agriculture (workplaces): police, fire, health
 *  - civic (public buildings, parks, stations): police, fire
 *  - anything else (zero residents and zero jobs, unknown specs): nothing
 *
 * Assignment: per service, consumers that need it are sorted by distance to their nearest provider
 * (ascending, ties by building id) and each takes points from its nearest provider with capacity
 * left (ties by provider id). Nearest buildings are covered first, so when demand exceeds capacity
 * the farthest ones end up uncovered — the same greedy rule the water tower uses.
 *
 * `state.publicServices` is created lazily only while the setting is on:
 *   { police: { providers: [{ id, capacity, used }], covered: [buildingId...], coveredPoints,
 *               demand, ratio }, fire: {...}, health: {...}, education: {...},
 *     byBuilding: { [buildingId]: { police, fire, health, education, score } },
 *     score,          // 0..100 citywide coverage of what each building needs, minus crime
 *     crimePenalty,   // 0..POLICE_CRIME_PENALTY_MAX happiness points lost to uncovered crime
 *     events: { fires, firesThisMonth, repairCost, lastRepairCost },
 *     monthKey }      // year * 12 + month of the last tickPublicServices pass (-1 before it)
 *
 * Monthly events are deterministic: the fire roll for a building is a hash of
 * (state.seed, 'publicServices:fire', year, month, building id) — the same draws for the same
 * save, with no RNG stream to advance (save/load stays byte-identical).
 */
import {
  EDUCATION_CAPACITY,
  FIRE_CAPACITY,
  FIRE_STATION_ID,
  HEALTH_CAPACITY,
  POLICE_CAPACITY,
  POLICE_STATION_ID,
  SERVICE_BUILDING_BY_ID,
  SERVICE_RADIUS,
} from '../config/serviceBuildings.js';
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { getSetting } from './settings.js';
import { staffingRatio, workforceEnabled } from './workforce.js';
import { hashSeed } from './rng.js';
import { manhattan } from './state.js';

/** Monthly chance of a fire in a building with zero fire coverage (half coverage -> half of it). */
export const FIRE_CHANCE_PER_MONTH = 0.02;

/** Share of the building's build cost the company pays to repair a fire (the 2..5% band, 3%). */
export const REPAIR_COST_RATE = 0.03;

/** Happiness points lost at 100% uncovered crime; scales linearly with the uncovered share. */
export const POLICE_CRIME_PENALTY_MAX = 6;

/** At or above this coverage a building counts as provided (the fire and crime rules trigger below). */
export const SERVICE_COVERED_THRESHOLD = 0.5;

/** Production multiplier of a fire-damaged building until a fire station covers it again. */
export const DAMAGED_OUTPUT_RATIO = 0.5;

/** Providers per service (health/education reuse the existing catalogue buildings). */
const SERVICE_DEFS = [
  { key: 'police', capacity: POLICE_CAPACITY, providerIds: [POLICE_STATION_ID] },
  { key: 'fire', capacity: FIRE_CAPACITY, providerIds: [FIRE_STATION_ID] },
  { key: 'health', capacity: HEALTH_CAPACITY, providerIds: ['hospital'] },
  { key: 'education', capacity: EDUCATION_CAPACITY, providerIds: ['school', 'university'] },
];

const SERVICE_KEYS = ['police', 'fire', 'health', 'education'];

/** True when the public-services model is enabled for this state. */
export function publicServicesEnabled(state) {
  return !!getSetting(state, 'publicServices');
}

/** Clamp a staffed share to 0..1 (defensive against hand-built test records). */
function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(1, n));
}

function originOf(building) {
  if (!building) return null;
  const x = typeof building.originX === 'number' ? building.originX : (typeof building.x === 'number' ? building.x : null);
  const y = typeof building.originY === 'number' ? building.originY : (typeof building.y === 'number' ? building.y : null);
  return x === null || y === null ? null : { x, y };
}

/** Spec for a placed building id: R8 buildings first, then the existing catalogue. */
function specOf(buildingId) {
  return SERVICE_BUILDING_BY_ID[buildingId] || CITY_BUILDING_BY_ID[buildingId] || null;
}

function buildingPop(building, spec) {
  if (building && Number.isFinite(building.pop) && building.pop > 0) return building.pop;
  return spec && Number.isFinite(spec.pop) ? spec.pop : 0;
}

function buildingJobs(building, spec) {
  if (building && Number.isFinite(building.jobs) && building.jobs > 0) return building.jobs;
  return spec && Number.isFinite(spec.jobs) ? spec.jobs : 0;
}

/**
 * Which services a building needs (documented table in the module header).
 * @param {object|null} spec building spec (a placed record also carries its category)
 * @returns {{police:boolean, fire:boolean, health:boolean, education:boolean}}
 */
export function needsService(spec) {
  const category = spec && spec.category;
  const none = { police: false, fire: false, health: false, education: false };
  if (!category) return none;
  if (category === 'residential') return { police: true, fire: true, health: true, education: true };
  if (category === 'commercial' || category === 'office' || category === 'industrial' || category === 'agriculture') {
    return { police: true, fire: true, health: true, education: false };
  }
  if (category === 'civic') return { police: true, fire: true, health: false, education: false };
  return none;
}

/** Ids are compared numerically; missing ids sort last so hand-built records stay deterministic. */
function idOf(record) {
  return record && typeof record.id === 'number' ? record.id : Infinity;
}

/** Effective capacity of one provider: its service capacity x staffed share when workforce is on. */
function providerCapacity(spec, def, state, buildingId) {
  const override = spec && spec.serviceCapacity;
  let capacity = Number.isFinite(override) && override > 0 ? override : def.capacity;
  if (capacity > 0 && workforceEnabled(state)) capacity *= clamp01(staffingRatio(state, buildingId));
  return capacity;
}

/** Collect the completed providers of one service in ascending id order. */
function collectProviders(state, def) {
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || !def.providerIds.includes(b.buildingId)) continue;
    const spec = specOf(b.buildingId);
    const o = originOf(b);
    if (!spec || !o) continue;
    const id = idOf(b);
    const capacity = providerCapacity(spec, def, state, id);
    out.push({ id, order: i, x: o.x, y: o.y, capacity, remaining: capacity });
  }
  out.sort((a, b) => (a.id - b.id) || (a.order - b.order));
  return out;
}

/** Collect consumers (completed buildings with residents or jobs) in ascending id order. */
function collectConsumers(state) {
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const spec = specOf(b.buildingId);
    if (!spec) continue;
    const points = buildingPop(b, spec) + buildingJobs(b, spec);
    if (!(points > 0)) continue;
    const o = originOf(b);
    out.push({ id: idOf(b), order: i, x: o ? o.x : null, y: o ? o.y : null, points, needs: needsService(spec) });
  }
  out.sort((a, b) => (a.id - b.id) || (a.order - b.order));
  return out;
}

/** Manhattan distance from a consumer to its nearest provider within SERVICE_RADIUS (Infinity if none). */
function nearestProviderDistance(consumer, providers) {
  if (consumer.x === null || consumer.y === null) return Infinity;
  let best = Infinity;
  for (let i = 0; i < providers.length; i++) {
    const d = manhattan(consumer.x, consumer.y, providers[i].x, providers[i].y);
    if (d <= SERVICE_RADIUS && d < best) best = d;
  }
  return best;
}

/**
 * Take up to `need` points from the nearest provider that still has capacity, repeats until the
 * building is satisfied or no provider in reach has capacity. Returns the number of points served.
 */
function takeFromNearest(consumer, providers, need) {
  const want = need;
  while (need > 0) {
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < providers.length; i++) {
      const p = providers[i];
      if (!(p.remaining > 0)) continue;
      const d = manhattan(consumer.x, consumer.y, p.x, p.y);
      if (d > SERVICE_RADIUS) continue;
      if (
        best === null ||
        d < bestDist ||
        (d === bestDist && (p.id < best.id || (p.id === best.id && p.order < best.order)))
      ) {
        best = p;
        bestDist = d;
      }
    }
    if (!best) break;
    const take = Math.min(need, best.remaining);
    best.remaining -= take;
    need -= take;
  }
  return want - need;
}

/**
 * Greedy nearest-first assignment for one service: nearest consumers take points first and consume
 * provider `remaining`, so when capacity runs out the farthest consumers get nothing.
 * @returns {{providers:object[], covered:number[], coveredPoints:number, demand:number, ratio:number,
 *            ratios:Object<number,number>}}
 */
function assignService(consumers, providers, needsKey) {
  const entries = [];
  const ratios = {};
  let demand = 0;
  let coveredPoints = 0;
  const covered = [];

  for (let i = 0; i < consumers.length; i++) {
    const c = consumers[i];
    if (!c.needs[needsKey]) continue;
    demand += c.points;
    if (providers.length === 0) {
      ratios[c.id] = 0;
      continue;
    }
    entries.push({ c, d: nearestProviderDistance(c, providers) });
  }

  if (providers.length > 0) {
    entries.sort((a, b) => (a.d - b.d) || (a.c.id - b.c.id));
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!(e.d < Infinity)) {
        ratios[e.c.id] = 0;
        continue;
      }
      const got = takeFromNearest(e.c, providers, e.c.points);
      ratios[e.c.id] = e.c.points > 0 ? got / e.c.points : 0;
      coveredPoints += got;
      if (got > 0) covered.push(e.c.id);
    }
  }

  return {
    providers: providers.map((p) => ({ id: p.id, capacity: p.capacity, used: p.capacity - p.remaining })),
    covered,
    coveredPoints,
    demand,
    ratio: demand > 0 ? Math.min(1, coveredPoints / demand) : 1,
    ratios,
  };
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

/**
 * Recompute `state.publicServices` from the current buildings and staffing.
 * No-op returning null when the setting is off or `state` is missing.
 *
 * @param {object} state game state
 * @returns {object|null} the new `state.publicServices` record
 */
export function recomputePublicServices(state) {
  if (!state || !publicServicesEnabled(state)) return null;

  const prev = state.publicServices && typeof state.publicServices === 'object' ? state.publicServices : null;
  const consumers = collectConsumers(state);
  const record = {
    byBuilding: {},
    score: 100,
    crimePenalty: 0,
    events: prev && prev.events ? prev.events : { fires: 0, firesThisMonth: 0, repairCost: 0, lastRepairCost: 0 },
    monthKey: prev && Number.isFinite(prev.monthKey) ? prev.monthKey : -1,
  };

  // ratiosByKey[service][buildingId] = 0..1
  const ratiosByKey = {};
  for (let d = 0; d < SERVICE_DEFS.length; d++) {
    const def = SERVICE_DEFS[d];
    const providers = collectProviders(state, def);
    const assigned = assignService(consumers, providers, def.key);
    ratiosByKey[def.key] = assigned.ratios;
    record[def.key] = {
      providers: assigned.providers,
      covered: assigned.covered,
      coveredPoints: assigned.coveredPoints,
      demand: assigned.demand,
      ratio: assigned.ratio,
    };
  }

  // Per-building score: mean coverage of the services the building actually needs (0..100).
  let scoreSum = 0;
  let scoreCount = 0;
  let policeDemand = 0;
  let crimePoints = 0;
  for (let i = 0; i < consumers.length; i++) {
    const c = consumers[i];
    const entry = { police: 0, fire: 0, health: 0, education: 0, score: 100 };
    let sum = 0;
    let n = 0;
    for (let k = 0; k < SERVICE_KEYS.length; k++) {
      const key = SERVICE_KEYS[k];
      if (!c.needs[key]) continue;
      const ratio = ratiosByKey[key][c.id] || 0;
      entry[key] = ratio;
      sum += ratio;
      n++;
    }
    entry.score = n > 0 ? Math.round((sum / n) * 100) : 100;
    record.byBuilding[c.id] = entry;
    scoreSum += entry.score;
    scoreCount++;
    // Crime: residents/workplaces with poor police cover, weighted by their population + jobs.
    if (c.needs.police) {
      policeDemand += c.points;
      if (entry.police < SERVICE_COVERED_THRESHOLD) crimePoints += c.points;
    }
  }

  record.crimePenalty = policeDemand > 0
    ? round2(POLICE_CRIME_PENALTY_MAX * (crimePoints / policeDemand))
    : 0;
  const coverageScore = scoreCount > 0 ? scoreSum / scoreCount : 100;
  record.score = Math.max(0, Math.min(100, Math.round(coverageScore - record.crimePenalty)));

  state.publicServices = record;
  return record;
}

/**
 * Coverage of one building, each 0..1. With the setting off every service reads 1 (as if fully
 * covered) so callers never need a branch. `covered` is true when every service the building needs
 * is at least SERVICE_COVERED_THRESHOLD (true for buildings with no needs).
 *
 * @param {object} state game state
 * @param {number} buildingId city building id
 * @returns {{police:number, fire:number, health:number, education:number, covered:boolean}}
 */
export function serviceStatus(state, buildingId) {
  if (!publicServicesEnabled(state)) {
    return { police: 1, fire: 1, health: 1, education: 1, covered: true };
  }
  const rec = state && state.publicServices;
  const entry = rec && rec.byBuilding ? rec.byBuilding[buildingId] : null;
  if (!entry) return { police: 0, fire: 0, health: 0, education: 0, covered: false };
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const b = buildings.find((x) => x && x.id === buildingId) || null;
  const needs = needsService(specOf(b && b.buildingId));
  const needed = SERVICE_KEYS.filter((k) => needs[k]);
  const covered = needed.length === 0 || needed.every((k) => (entry[k] || 0) >= SERVICE_COVERED_THRESHOLD);
  return {
    police: clamp01(entry.police),
    fire: clamp01(entry.fire),
    health: clamp01(entry.health),
    education: clamp01(entry.education),
    covered,
  };
}

/** Citywide services score 0..100; 100 before the first monthly pass (no penalty at game start). */
export function cityServiceScore(state) {
  const rec = state && state.publicServices;
  if (!rec || !Number.isFinite(rec.score)) return 100;
  return Math.max(0, Math.min(100, rec.score));
}

/**
 * Services score 0..100 for one town: the mean per-building score of the consumer buildings within
 * SERVICE_RADIUS of the town centre (the town window's "Services" row), or the citywide score when
 * there is nothing to measure nearby.
 *
 * @param {object} state game state
 * @param {object} town town record with x/y
 * @returns {number} 0..100
 */
export function townServiceScore(state, town) {
  const rec = state && state.publicServices;
  if (!rec || !rec.byBuilding) return 100;
  const x = town && typeof town.x === 'number' ? town.x : null;
  const y = town && typeof town.y === 'number' ? town.y : null;
  if (x === null || y === null) return cityServiceScore(state);
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  let sum = 0;
  let n = 0;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const entry = b && rec.byBuilding[b.id];
    if (!entry || !Number.isFinite(entry.score)) continue;
    const o = originOf(b);
    if (!o || manhattan(x, y, o.x, o.y) > SERVICE_RADIUS) continue;
    sum += entry.score;
    n++;
  }
  return n > 0 ? Math.round(sum / n) : cityServiceScore(state);
}

/**
 * Monthly public-services pass: refresh coverage, then roll deterministic fires in buildings whose
 * fire cover is below SERVICE_COVERED_THRESHOLD and charge a small repair cost to the company.
 * Gated on the (year, month) pair, so extra calls in the same month are free. No-op returning null
 * when the setting is off.
 *
 * @param {object} state game state
 * @returns {object|null} the `state.publicServices` record
 */
export function tickPublicServices(state) {
  if (!state || !publicServicesEnabled(state)) return null;
  const date = state.date && typeof state.date === 'object' ? state.date : {};
  const year = Number.isFinite(date.year) ? date.year : 0;
  const month = Number.isFinite(date.month) ? date.month : 0;
  const monthKey = year * 12 + month;

  const prev = state.publicServices;
  if (prev && prev.monthKey === monthKey && prev.events) return prev;

  const rec = recomputePublicServices(state);
  if (!rec) return null;
  const events = rec.events;
  events.firesThisMonth = 0;
  events.repairsThisMonth = 0;
  events.lastRepairCost = 0;

  const seed = state.seed != null ? state.seed : 0;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const entry = rec.byBuilding[b.id];
    if (!entry) continue;
    // A fire-damaged building runs at DAMAGED_OUTPUT_RATIO (js/simulation/supplyChain.js) and is
    // repaired as soon as a fire station covers it again, for the same share of its build cost.
    if (b.damaged === true) {
      if (entry.fire >= SERVICE_COVERED_THRESHOLD) {
        const repair = Math.max(1, Math.round((Number(b.cost) || 0) * REPAIR_COST_RATE));
        b.damaged = false;
        const owner = state.company;
        if (owner && Number.isFinite(owner.money)) owner.money -= repair;
        events.repairs = (events.repairs || 0) + 1;
        events.repairsThisMonth += 1;
        events.repairCost = (events.repairCost || 0) + repair;
        events.lastRepairCost += repair;
      }
      continue; // one fire per building until it is repaired
    }
    if (!(entry.fire < SERVICE_COVERED_THRESHOLD)) continue;
    // No coverage -> FIRE_CHANCE_PER_MONTH; half coverage -> half of it; fuller cover -> no roll.
    const chance = FIRE_CHANCE_PER_MONTH * ((SERVICE_COVERED_THRESHOLD - entry.fire) / SERVICE_COVERED_THRESHOLD);
    if (!(chance > 0)) continue;
    const draw = hashSeed(`${seed}:publicServices:fire:${year}:${month}:${b.id}`) / 4294967296;
    if (!(draw < chance)) continue;
    const cost = Math.max(1, Math.round((Number(b.cost) || 0) * REPAIR_COST_RATE));
    b.damaged = true;
    const company = state.company;
    if (company && Number.isFinite(company.money)) company.money -= cost;
    events.fires += 1;
    events.firesThisMonth += 1;
    events.repairCost += cost;
    events.lastRepairCost += cost;
  }

  rec.monthKey = monthKey;
  return rec;
}

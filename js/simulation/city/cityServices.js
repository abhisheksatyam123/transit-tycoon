/**
 * Deterministic city services coverage, citizen happiness, tech-tree building gating,
 * and city building inspection queries.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 */
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { TECH_TREE, TECH_BY_ID } from '../../config/progression/techTree.js';
import { BUILDING_RECIPES } from '../../config/industry/supplyChain.js';
import { getSetting } from '../core/settings.js';
import { isTechDrivenAges, isTechUnlocked } from '../progression/researchState.js';
import { researchUnlocked, unlockEntry } from '../progression/unlocks.js';
import { computeEnvironmentMap, getTownEnvironmentReport } from './environment.js';
import { inBounds, getTile } from '../world/map.js';
import { taxHappinessDelta, townServed } from './cityBudget.js';
import { localAuthorityDist } from '../core/settings.js';
import { needsEnabled, townNeedsScore, cityNeedsScore } from './citizenNeeds.js';
import { cityServiceScore, publicServicesEnabled, townServiceScore } from './publicServices.js';
import { budgetHappinessDelta } from '../company/stateBudget.js';

/** Non-mutating WeakMap caches keyed by `state` (preserves byte-identical saves & hashes). */
const _workerEnvCache = new WeakMap();
const _workerTownEnvCache = new WeakMap();
const _happinessCache = new WeakMap();

/**
 * Store a non-blocking Web Worker `envMap` result for `state` without mutating `state`.
 *
 * @param {object} state game state
 * @param {object|null} envMap precomputed environment map `{ width, height, noise, pollution }`
 * @param {number} [tick] simulation tick at which `envMap` was computed
 */
export function setCachedEnvMap(state, envMap, tick = state?.tick ?? 0) {
  if (!state || typeof state !== 'object') return;
  _workerTownEnvCache.delete(state);
  if (!envMap) {
    _workerEnvCache.delete(state);
    return;
  }
  _workerEnvCache.set(state, { tick: Number.isFinite(tick) ? tick : 0, envMap });
}

/**
 * Invalidate all cached worker environment maps, town environment reports, and happiness entries for `state`.
 * @param {object} state game state
 */
export function invalidateEnvCache(state) {
  if (!state || typeof state !== 'object') return;
  _workerEnvCache.delete(state);
  _workerTownEnvCache.delete(state);
  _happinessCache.delete(state);
}

/**
 * Store parallel worker-evaluated town environment reports for `state` without mutating `state`.
 *
 * @param {object} state
 * @param {Array<{townId:any, report:{avgNoise:number, avgPollution:number, growthMultiplier:number}}>|null} reports
 * @param {number} [tick]
 */
export function setCachedTownEnvReports(state, reports, tick = state?.tick ?? 0) {
  if (!state || typeof state !== 'object') return;
  if (!Array.isArray(reports) || !reports.length) {
    _workerTownEnvCache.delete(state);
    return;
  }
  const byId = new Map();
  for (const item of reports) {
    if (item && item.townId != null && item.report) byId.set(item.townId, item.report);
  }
  _workerTownEnvCache.set(state, { tick: Number.isFinite(tick) ? tick : 0, byId });
}

/** Overall-happiness weight of the public-services component (R8); the rest shrinks proportionally. */
export const SERVICES_HAPPINESS_WEIGHT = 0.12;

/** Service coverage radii (in tiles) for civic, education & culture buildings. */
export const SERVICE_RADII = {
  clinic: 8,
  hospital: 16,
  school: 10,
  university: 18,
  tech_campus: 20,
  pocket_park: 6,
  civic_park: 12,
  cinema_plaza: 12,
  art_museum: 16,
  concert_hall: 18,
  stadium: 22,
};

const HEALTH_WEIGHTS = {
  clinic: 0.70,
  hospital: 1.0,
};

const EDUCATION_WEIGHTS = {
  school: 0.70,
  university: 0.90,
  tech_campus: 1.0,
};

const RECREATION_WEIGHTS = {
  pocket_park: 0.65,
  civic_park: 1.0,
  cinema_plaza: 0.85,
  art_museum: 0.95,
  concert_hall: 1.0,
  stadium: 1.0,
};

/**
 * Compute map-size scale factor for service coverage radii.
 * Standard maps (`<= 128`) use `1`; larger maps scale proportionally up to `3.5`.
 *
 * @param {object} state game state
 * @returns {number}
 */
export function getServiceRadiusScale(state) {
  const mapDim = Math.max(state?.map?.width || 96, state?.map?.height || 96);
  return mapDim <= 128 ? 1 : Math.min(3.5, mapDim / 128);
}

function clamp100(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, v));
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function ratingForScore(score) {
  if (score >= 80) return 'Thriving';
  if (score >= 60) return 'Content';
  if (score >= 40) return 'Strained';
  return 'Unhappy';
}

function buildingCenter(b) {
  const w = b.w || 1;
  const h = b.h || 1;
  return {
    cx: (b.originX || 0) + (w - 1) / 2,
    cy: (b.originY || 0) + (h - 1) / 2,
  };
}

function collectServiceProviders(completedBuildings, state) {
  const health = [];
  const education = [];
  const recreation = [];
  const radiusScale = getServiceRadiusScale(state);

  for (let i = 0; i < completedBuildings.length; i++) {
    const b = completedBuildings[i];
    const id = b.buildingId;
    const baseRadius = SERVICE_RADII[id];
    if (!baseRadius) continue;
    const radius = baseRadius * radiusScale;
    const { cx, cy } = buildingCenter(b);

    if (HEALTH_WEIGHTS[id]) {
      health.push({ cx, cy, radius, weight: HEALTH_WEIGHTS[id], buildingId: id });
    }
    if (EDUCATION_WEIGHTS[id]) {
      education.push({ cx, cy, radius, weight: EDUCATION_WEIGHTS[id], buildingId: id });
    }
    if (RECREATION_WEIGHTS[id]) {
      recreation.push({ cx, cy, radius, weight: RECREATION_WEIGHTS[id], buildingId: id });
    }
  }

  return { health, education, recreation };
}

/**
 * Collect the service provider lists once, so callers that query many points (population.js: one per
 * residential building) do not rebuild them per point. Pure: reads `state` only.
 * @param {object} state game state
 * @param {object[]} [completed] completed buildings (defaults to the completed city buildings of `state`)
 * @returns {{health:object[],education:object[],recreation:object[]}}
 */
export function getServiceCoverageIndex(state, completed = null) {
  const all = completed || (Array.isArray(state && state.cityBuildings)
    ? state.cityBuildings.filter((b) => b && b.stage === 3)
    : []);
  return collectServiceProviders(all, state);
}

/**
 * Education score (0..100) at a map point: education service coverage 70% + research level 30%, the same
 * blend `computeCityHappiness` uses for a town (`tEdu`). Pure.
 * @param {object} state game state
 * @param {number} x tile x
 * @param {number} y tile y
 * @param {{education:object[]}|null} [index] prebuilt provider index (`getServiceCoverageIndex`)
 * @returns {number} 0..100
 */
export function educationScoreAt(state, x, y, index = null) {
  const providers = index || getServiceCoverageIndex(state);
  const coverage = coverageAtPoint(x, y, providers.education);
  const level = clamp100(Number(state && state.research ? state.research.educationLevel : 0) || 0);
  return clamp100(Math.round(coverage * 0.70 + level * 0.30));
}

/**
 * Evaluate deterministic service coverage (0..100) at coordinate `(x, y)`
 * from a list of service provider entries.
 */
function coverageAtPoint(x, y, providers) {
  if (!providers || providers.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < providers.length; i++) {
    const p = providers[i];
    const d = Math.hypot(x - p.cx, y - p.cy);
    if (d <= p.radius) {
      const falloff = 0.55 + 0.45 * (1 - d / (p.radius + 1));
      total += p.weight * falloff;
    }
  }
  return clamp100(Math.round(Math.min(1, total) * 100));
}

function averageCoverageForPoints(points, providers) {
  if (!points || points.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    sum += coverageAtPoint(points[i].x, points[i].y, providers);
  }
  return clamp100(Math.round(sum / points.length));
}

/**
 * Find the Age technology (`TECH_BY_ID` entry) gating `buildingId` via the unified unlock registry
 * (with fallback for non-building tech unlocks such as road interchanges).
 * Returns `null` if the building is unlocked from the start.
 *
 * @param {string} buildingId
 * @returns {object|null}
 */
export function getBuildingTechRequirement(buildingId) {
  if (!buildingId || typeof buildingId !== 'string') return null;
  const entry = unlockEntry('building', buildingId);
  if (entry) return entry.ages ? (TECH_BY_ID[entry.ages] || null) : null;
  for (let i = 0; i < TECH_TREE.length; i++) {
    const tech = TECH_TREE[i];
    if (tech && Array.isArray(tech.unlocks) && tech.unlocks.includes(buildingId)) {
      return tech;
    }
  }
  return null;
}

/**
 * Check whether a city building can be constructed given the active progression registry
 * (`techTreeGating` / `techDrivenAges` and `state.research.unlocked`).
 *
 * @param {object} state game state
 * @param {string} buildingId
 * @returns {boolean}
 */
export function isBuildingUnlocked(state, buildingId, companyId = undefined) {
  const entry = unlockEntry('building', buildingId);
  if (entry) return researchUnlocked(state, 'building', buildingId, companyId);
  if (!getSetting(state, 'techTreeGating') && !isTechDrivenAges(state)) return true;
  const req = getBuildingTechRequirement(buildingId);
  if (!req) return true;
  return isTechUnlocked(state, req.id, companyId);
}

/**
 * Compute deterministic citywide citizen happiness scores (0..100) from completed
 * `state.cityBuildings`, `state.towns`, `state.research`, and
 * environmental noise/pollution reports. Does not mutate `state`.
 *
 * @param {object} state game state
 * @returns {{
 *   health: number,
 *   education: number,
 *   recreation: number,
 *   environment: number,
 *   traffic: number,
 *   overall: number,
 *   rating: 'Thriving'|'Content'|'Strained'|'Unhappy',
 *   townScores: Array<{
 *     id: number|string,
 *     name: string,
 *     x: number,
 *     y: number,
 *     health: number,
 *     education: number,
 *     recreation: number,
 *     environment: number,
 *     overall: number,
 *     rating: 'Thriving'|'Content'|'Strained'|'Unhappy'
 *   }>
 * }}
 */
export function computeCityHappiness(state, opts = {}) {
  const canCache = Boolean(state && typeof state === 'object');
  const tick = state?.tick || 0;
  const bucket = Math.floor(tick / 24);
  const bldCount = state?.cityBuildings?.length || 0;
  const townCount = state?.towns?.length || 0;
  // Inputs read directly below; part of the cache key so a change is never served stale.
  const eduKey = state?.research?.educationLevel;
  // city taxes (opt-in cityTaxes): rate above/below neutral shifts every overall score; 0 when off
  const taxKey = state && typeof state === 'object' ? taxHappinessDelta(state) : 0;
  // R13 state budget (opt-in): a bankrupt state costs every town BANKRUPT_HAPPINESS_PENALTY points; 0 when off.
  const budgetKey = state && typeof state === 'object' ? budgetHappinessDelta(state) : 0;
  const stationKey = taxKey ? (state.stations || []).length : 0; // served towns change when stations are built
  const taxRad = taxKey ? localAuthorityDist(state) : 0;
  // citizen needs (opt-in citizenNeeds): state.citizenNeeds is replaced monthly by
  // citizenNeeds.updateCitizenNeeds, so its identity is the cache key for the new input.
  const needsOn = Boolean(state && typeof state === 'object' && needsEnabled(state));
  const needsRef = needsOn ? (state.citizenNeeds || null) : null;
  // public services (opt-in publicServices): state.publicServices is replaced monthly by
  // publicServices.tickPublicServices, so its identity is the cache key for the new input.
  const servicesOn = Boolean(state && typeof state === 'object' && publicServicesEnabled(state));
  const servicesRef = servicesOn ? (state.publicServices || null) : null;
  // The old weights shrink by (1 - SERVICES_HAPPINESS_WEIGHT) when services are on, so every
  // weight still sums to 1; with the setting off this is exactly 1 (historical numbers).
  const weightScale = servicesOn ? 1 - SERVICES_HAPPINESS_WEIGHT : 1;

  let workerEnv = null;
  if (canCache && opts?.forceEnv !== true) {
    const entry = _workerEnvCache.get(state);
    if (entry && entry.envMap && Math.abs(tick - entry.tick) <= 64) {
      workerEnv = entry.envMap;
    }
  }
  const envRef = workerEnv || null;

  if (canCache && !opts?.force) {
    const cached = _happinessCache.get(state);
    if (
      cached &&
      cached.bucket === bucket &&
      cached.bldCount === bldCount &&
      cached.townCount === townCount &&
      cached.eduKey === eduKey &&
      cached.taxKey === taxKey &&
      cached.budgetKey === budgetKey &&
      cached.stationKey === stationKey &&
      cached.needsOn === needsOn &&
      cached.needsRef === needsRef &&
      cached.servicesOn === servicesOn &&
      cached.servicesRef === servicesRef &&
      cached.envRef === envRef
    ) {
      return cached.result;
    }
  }

  const allBuildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const completed = allBuildings.filter((b) => b && b.stage === 3);
  const providers = collectServiceProviders(completed, state);

  const residential = completed.filter((b) => {
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    return (b.category || (spec && spec.category)) === 'residential';
  });

  const towns = Array.isArray(state && state.towns) ? state.towns : [];
  const envMap = workerEnv || (state && state.map && state.map.tiles ? computeEnvironmentMap(state) : null);

  // Traffic score: no road-traffic simulation (private cars removed), so the neutral no-data default 80.
  const traffic = 80;

  const eduLevel = clamp100(
    Number(state && state.research ? state.research.educationLevel : 0) || 0,
  );

  // Citizen-needs component: citywide average of every source for the overall score; each town's
  // own satisfaction for its own score. 100 before the first monthly pass (no penalty at start).
  const cityNeeds = needsOn ? cityNeedsScore(state) : 100;
  // Public-services component: citywide coverage of what buildings need, minus uncovered crime.
  // 100 before the first monthly pass (no penalty at game start), like cityNeedsScore.
  const cityServices = servicesOn ? cityServiceScore(state) : 100;

  const townScores = [];
  let townHealthSum = 0;
  let townEduCovSum = 0;
  let townRecSum = 0;
  let townEnvSum = 0;

  for (let i = 0; i < towns.length; i++) {
    const town = towns[i];
    if (!town) continue;

    const samplePoints = Array.isArray(town.houses) && town.houses.length > 0
      ? town.houses.filter((h) => h && typeof h.x === 'number' && typeof h.y === 'number')
      : (typeof town.x === 'number' && typeof town.y === 'number'
        ? [{ x: town.x, y: town.y }]
        : []);

    const tHealth = averageCoverageForPoints(samplePoints, providers.health);
    const tEduCov = averageCoverageForPoints(samplePoints, providers.education);
    const tEdu = clamp100(Math.round(tEduCov * 0.70 + eduLevel * 0.30));
    const tRec = averageCoverageForPoints(samplePoints, providers.recreation);

    const townEnvEntry = _workerTownEnvCache.get(state);
    const cachedTownEnv = townEnvEntry && town.id != null && Math.abs((state.tick || 0) - townEnvEntry.tick) <= 64
      ? townEnvEntry.byId.get(town.id)
      : null;
    const envReport = cachedTownEnv || getTownEnvironmentReport(state, town, envMap);
    const stress = envReport.avgNoise * 0.45 + envReport.avgPollution * 0.55;
    const tEnv = clamp100(Math.round(100 - stress));

    // taxes only move the mood of towns that pay them (a player station near the centre, cityBudget.js townServed)
    const townTax = taxKey && townServed(state, town, taxRad) ? taxKey : 0;
    const tNeeds = needsOn ? townNeedsScore(state, town.id != null ? town.id : i) : 100;
    const tServices = servicesOn ? townServiceScore(state, town) : 100;
    // Setting on: the old weights shrink proportionally (needs x0.8) to make room for needs 0.20,
    // and again by (1 - SERVICES_HAPPINESS_WEIGHT) for the services component. Setting off: the
    // exact historical expression, so off-mode numbers stay byte-identical.
    const tOverall = clamp100(Math.round(
      tHealth * (needsOn ? 0.20 : 0.25) * weightScale +
      tEdu * (needsOn ? 0.16 : 0.20) * weightScale +
      tRec * (needsOn ? 0.12 : 0.15) * weightScale +
      tEnv * (needsOn ? 0.20 : 0.25) * weightScale +
      traffic * (needsOn ? 0.12 : 0.15) * weightScale +
      (needsOn ? tNeeds * 0.20 * weightScale : 0) +
      (servicesOn ? tServices * SERVICES_HAPPINESS_WEIGHT : 0) +
      townTax + budgetKey,
    ));

    townScores.push({
      id: town.id != null ? town.id : i,
      name: town.name || `Town ${i + 1}`,
      x: typeof town.x === 'number' ? town.x : 0,
      y: typeof town.y === 'number' ? town.y : 0,
      health: tHealth,
      education: tEdu,
      recreation: tRec,
      environment: tEnv,
      taxes: townTax,
      overall: tOverall,
      rating: ratingForScore(tOverall),
    });
    if (needsOn) townScores[townScores.length - 1].needs = tNeeds;
    if (servicesOn) townScores[townScores.length - 1].services = tServices;

    townHealthSum += tHealth;
    townEduCovSum += tEduCov;
    townRecSum += tRec;
    townEnvSum += tEnv;
  }

  // Include completed residential city buildings in citywide coverage evaluation
  let resHealthSum = 0;
  let resEduCovSum = 0;
  let resRecSum = 0;
  let resEnvSum = 0;
  let resEnvCount = 0;

  for (let i = 0; i < residential.length; i++) {
    const b = residential[i];
    const { cx, cy } = buildingCenter(b);
    resHealthSum += coverageAtPoint(cx, cy, providers.health);
    resEduCovSum += coverageAtPoint(cx, cy, providers.education);
    resRecSum += coverageAtPoint(cx, cy, providers.recreation);

    if (envMap && envMap.width > 0 && envMap.height > 0) {
      const tx = Math.max(0, Math.min(envMap.width - 1, Math.round(cx)));
      const ty = Math.max(0, Math.min(envMap.height - 1, Math.round(cy)));
      const idx = ty * envMap.width + tx;
      const stress = (envMap.noise[idx] || 0) * 0.45 + (envMap.pollution[idx] || 0) * 0.55;
      resEnvSum += clamp100(100 - stress);
      resEnvCount++;
    }
  }

  const targetCount = townScores.length + residential.length;
  let health = 0;
  let eduCov = 0;
  let recreation = 0;

  if (targetCount > 0) {
    health = clamp100(Math.round((townHealthSum + resHealthSum) / targetCount));
    eduCov = clamp100(Math.round((townEduCovSum + resEduCovSum) / targetCount));
    recreation = clamp100(Math.round((townRecSum + resRecSum) / targetCount));
  } else {
    health = providers.health.length > 0 ? clamp100(providers.health.length * 40) : 0;
    eduCov = providers.education.length > 0 ? clamp100(providers.education.length * 40) : 0;
    recreation = providers.recreation.length > 0 ? clamp100(providers.recreation.length * 40) : 0;
  }

  const education = clamp100(Math.round(eduCov * 0.70 + eduLevel * 0.30));

  let environment = 100;
  if (townScores.length > 0) {
    environment = clamp100(Math.round(townEnvSum / townScores.length));
  } else if (resEnvCount > 0) {
    environment = clamp100(Math.round(resEnvSum / resEnvCount));
  }

  const overall = clamp100(Math.round(
    health * (needsOn ? 0.20 : 0.25) * weightScale +
    education * (needsOn ? 0.16 : 0.20) * weightScale +
    recreation * (needsOn ? 0.12 : 0.15) * weightScale +
    environment * (needsOn ? 0.20 : 0.25) * weightScale +
    traffic * (needsOn ? 0.12 : 0.15) * weightScale +
    (needsOn ? cityNeeds * 0.20 * weightScale : 0) +
    (servicesOn ? cityServices * SERVICES_HAPPINESS_WEIGHT : 0) +
    taxKey + budgetKey,
  ));

  const result = {
    health,
    education,
    recreation,
    environment,
    traffic,
    taxes: taxKey,
    overall,
    rating: ratingForScore(overall),
    townScores,
  };
  if (needsOn) result.needs = cityNeeds;
  if (servicesOn) result.services = cityServices;

  if (canCache) {
    _happinessCache.set(state, {
      bucket, bldCount, townCount, eduKey, taxKey, stationKey, needsOn, needsRef,
      servicesOn, servicesRef, envRef, budgetKey, result,
    });
  }

  return result;
}

/**
 * Inspect a placed city building at map tile `(x, y)` (anchor or any footprint tile).
 * Returns `null` if no `type === 'city'` building occupies `(x, y)`.
 *
 * @param {object} state game state
 * @param {number} x tile x
 * @param {number} y tile y
 * @returns {{
 *   id: number|null,
 *   buildingId: string|null,
 *   name: string,
 *   category: string,
 *   w: number,
 *   h: number,
 *   originX: number,
 *   originY: number,
 *   stage: number,
 *   progress: number,
 *   pop: number,
 *   jobs: number,
 *   recipe: object|null,
 *   shortage: object|null,
 *   localNoise: number,
 *   localPollution: number,
 *   serviceBonuses: {providesRadius:number, health:number, education:number, recreation:number}
 * }|null}
 */
export function getBuildingInspection(state, x, y) {
  if (!state || !state.map || !inBounds(state.map, x, y)) return null;
  const tile = getTile(state.map, x, y);
  if (!tile || !tile.building || tile.building.type !== 'city') return null;

  const tb = tile.building;
  const allBuildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  let rec = null;
  if (tb.id != null) {
    rec = allBuildings.find((b) => b && b.id === tb.id) || null;
  }
  if (!rec && typeof tb.originX === 'number' && typeof tb.originY === 'number') {
    rec = allBuildings.find((b) => b && b.originX === tb.originX && b.originY === tb.originY) || null;
  }

  const id = tb.id != null ? tb.id : (rec && rec.id != null ? rec.id : null);
  const buildingId = tb.buildingId || (rec && rec.buildingId) || null;
  const spec = buildingId ? (CITY_BUILDING_BY_ID[buildingId] || null) : null;

  const w = tb.w || (rec && rec.w) || (spec && spec.w) || 1;
  const h = tb.h || (rec && rec.h) || (spec && spec.h) || 1;
  const originX = typeof tb.originX === 'number' ? tb.originX : (rec && typeof rec.originX === 'number' ? rec.originX : x);
  const originY = typeof tb.originY === 'number' ? tb.originY : (rec && typeof rec.originY === 'number' ? rec.originY : y);
  const stage = rec && typeof rec.stage === 'number' ? rec.stage : (typeof tb.stage === 'number' ? tb.stage : 3);
  const progress = rec && typeof rec.progress === 'number' ? rec.progress : (typeof tb.progress === 'number' ? tb.progress : 100);

  const pop = rec && typeof rec.pop === 'number' ? rec.pop : (spec && typeof spec.pop === 'number' ? spec.pop : 0);
  const jobs = rec && typeof rec.jobs === 'number' ? rec.jobs : (spec && typeof spec.jobs === 'number' ? spec.jobs : 0);

  const rawRecipe = buildingId ? (BUILDING_RECIPES[buildingId] || null) : null;
  const recipe = rawRecipe
    ? {
        ...rawRecipe,
        inputs: { ...(rawRecipe.inputs || {}) },
        outputs: { ...(rawRecipe.outputs || {}) },
      }
    : null;

  let shortage = null;
  const shortages = state.supplyChain && Array.isArray(state.supplyChain.shortages)
    ? state.supplyChain.shortages
    : [];
  for (let i = 0; i < shortages.length; i++) {
    const s = shortages[i];
    if (!s) continue;
    const matchById = id != null && s.id != null && s.id === id;
    const matchByKind = (id == null || s.id == null) && s.buildingId === buildingId;
    if (matchById || matchByKind) {
      shortage = {
        buildingId: s.buildingId,
        id: s.id != null ? s.id : null,
        missing: Array.isArray(s.missing) ? [...s.missing] : [],
        deficits: s.deficits ? { ...s.deficits } : {},
      };
      break;
    }
  }

  // Evaluate local noise and pollution across footprint tiles
  const envMap = computeEnvironmentMap(state);
  let noiseSum = 0;
  let pollSum = 0;
  let sampleCount = 0;
  if (envMap && envMap.width > 0 && envMap.height > 0) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const tx = originX + dx;
        const ty = originY + dy;
        if (!inBounds(state.map, tx, ty)) continue;
        const idx = ty * envMap.width + tx;
        noiseSum += envMap.noise[idx] || 0;
        pollSum += envMap.pollution[idx] || 0;
        sampleCount++;
      }
    }
  }
  const localNoise = sampleCount > 0 ? round2(noiseSum / sampleCount) : 0;
  const localPollution = sampleCount > 0 ? round2(pollSum / sampleCount) : 0;

  // Service coverage at building center + own service radius (if civic/education provider)
  const completed = allBuildings.filter((b) => b && b.stage === 3);
  const providers = collectServiceProviders(completed, state);
  const radiusScale = getServiceRadiusScale(state);
  const cx = originX + (w - 1) / 2;
  const cy = originY + (h - 1) / 2;

  const serviceBonuses = {
    providesRadius: buildingId && SERVICE_RADII[buildingId] ? round2(SERVICE_RADII[buildingId] * radiusScale) : 0,
    health: coverageAtPoint(cx, cy, providers.health),
    education: coverageAtPoint(cx, cy, providers.education),
    recreation: coverageAtPoint(cx, cy, providers.recreation),
  };

  return {
    id,
    buildingId,
    name: (spec && spec.name) || buildingId || 'City Building',
    category: (rec && rec.category) || (spec && spec.category) || 'civic',
    w,
    h,
    originX,
    originY,
    stage,
    progress: round2(progress),
    pop,
    jobs,
    // R8 public services: an uncovered fire sets this flag; the inspector shows the output penalty.
    damaged: rec ? rec.damaged === true : false,
    recipe,
    shortage,
    localNoise,
    localPollution,
    serviceBonuses,
  };
}

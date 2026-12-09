/**
 * Phase 3B: Workforce, Housing & Education Pipeline (Workers & Resources-style citizen simulation).
 * 100% pure deterministic simulation module: ZERO DOM, ZERO Math.random, ZERO circular imports,
 * ZERO dependency on nationConstruction.js (reads metadata directly from state.nationBuildings
 * entries or optional buildingDefs lookup with sensible defaults).
 */

import { isNationTechUnlocked } from './nationProgress.js';

/** Ordered education tiers for citizen qualification and job gating. */
export const EDUCATION_TIERS = ['uneducated', 'basic', 'university'];

const DEFAULT_START_POP = 30;
const DEFAULT_HAPPINESS = 65;
const DEFAULT_HEALTH = 70;
const DEFAULT_HOUSING_QUALITY = 60;

const FOOD_PER_CITIZEN_PER_DAY = 0.05;
const CONSUMER_GOODS_PER_CITIZEN_PER_DAY = 0.03;
const SCHOOL_GRAD_RATE_PER_SEAT = 0.05;
const UNI_GRAD_RATE_PER_SEAT = 0.04;
const BASE_DAILY_GROWTH_RATE = 0.005;

const RESEARCH_BUILDING_TYPES = new Set([
  'elder_hut',
  'scribe_hall',
  'research_lab',
  'research_institute',
  'nuclear_lab',
  'science_lab',
  'tech_campus',
  'observatory',
]);

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

function toNonNegInt(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

function isCompletedBuilding(b) {
  if (!b || typeof b !== 'object') return false;
  if (b.completed === false) return false;
  if (b.underConstruction === true) return false;
  if (typeof b.stage === 'number' && b.stage < 3) return false;
  if (typeof b.status === 'string') {
    const s = b.status.toLowerCase();
    if (s !== 'completed' && s !== 'complete' && s !== 'active' && s !== 'operational') {
      return false;
    }
  }
  return true;
}

function isResearchType(type) {
  if (typeof type !== 'string' || !type) return false;
  if (RESEARCH_BUILDING_TYPES.has(type)) return true;
  const lower = type.toLowerCase();
  return lower.includes('research') || lower.endsWith('_lab') || lower === 'lab';
}

function normalizeTier(tier) {
  if (tier === 'university' || tier === 'basic' || tier === 'uneducated') return tier;
  return 'uneducated';
}

function resolveBuildingMeta(b, index, buildingDefs) {
  const type = b.type ?? b.buildingId ?? b.defId ?? '';
  const def = (buildingDefs && type ? buildingDefs[type] : null) || b.def || b.spec || null;
  const resolvedType = type || (def && def.id) || '';
  const rawId = b.id ?? b.buildingId ?? (resolvedType ? `${resolvedType}_${index}` : `building_${index}`);
  const id = String(rawId);

  const residents = Math.max(0, Number(b.residents ?? (def && def.residents) ?? 0) || 0);
  const housingQuality = clamp(
    Number(b.housingQuality ?? b.quality ?? (def && (def.housingQuality ?? def.quality)) ?? DEFAULT_HOUSING_QUALITY),
    0,
    100
  );
  const educationSeats = Math.max(0, Number(b.educationSeats ?? (def && def.educationSeats) ?? 0) || 0);
  const rawTier = b.educationTier ?? (def && def.educationTier);
  const educationTier = rawTier
    ? normalizeTier(rawTier)
    : (educationSeats > 0 ? 'basic' : 'uneducated');
  const workers = Math.max(0, Math.floor(Number(b.workers ?? b.jobs ?? (def && (def.workers ?? def.jobs)) ?? 0) || 0));

  let isResearch = false;
  if (typeof b.isResearch === 'boolean') {
    isResearch = b.isResearch;
  } else if (def && typeof def.isResearch === 'boolean') {
    isResearch = def.isResearch;
  } else if (
    b.category === 'research' ||
    b.role === 'research' ||
    (def && def.category === 'research') ||
    Number(b.researchPerDay ?? (def && def.researchPerDay) ?? 0) > 0
  ) {
    isResearch = true;
  } else {
    isResearch = isResearchType(resolvedType);
  }

  return {
    id,
    type: resolvedType,
    residents,
    housingQuality,
    educationSeats,
    educationTier,
    workers,
    isResearch,
  };
}

function getCompletedBuildings(state, buildingDefs) {
  const list = state && Array.isArray(state.nationBuildings) ? state.nationBuildings : [];
  const result = [];
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (!isCompletedBuilding(b)) continue;
    result.push(resolveBuildingMeta(b, i, buildingDefs));
  }
  return result;
}

const ERA_INDEX_BY_ID = Object.freeze({
  stone: 0,
  stone_age: 0,
  bronze_iron: 1,
  medieval_steam: 2,
  coal_steam: 2,
  industrial: 3,
  oil_electric: 3,
  electrical_oil: 4,
  modern_industrial: 4,
  modern: 5,
  information_age: 5,
});

function getNationEraIndex(state) {
  const era = state && state.nation && typeof state.nation.era === 'string'
    ? state.nation.era
    : 'stone_age';
  return Object.prototype.hasOwnProperty.call(ERA_INDEX_BY_ID, era) ? ERA_INDEX_BY_ID[era] : 0;
}

function isStoneEra(state) {
  const era = state && state.nation && state.nation.era;
  if (!era) return true;
  return era === 'stone' || era === 'stone_age';
}

/**
 * Idempotently initializes `state.nationPop` with deterministic Stone-Age defaults.
 *
 * @param {object} state game state
 * @param {object} [opts] optional initial overrides
 * @returns {object|null} initialized `state.nationPop`
 */
export function initNationPopulation(state, opts = {}) {
  if (!state || typeof state !== 'object') return null;
  if (state.nationPop && typeof state.nationPop === 'object' && !opts.force) {
    return state.nationPop;
  }

  const basicEducated = toNonNegInt(opts.basicEducated, 0);
  const universityEducated = toNonNegInt(opts.universityEducated, 0);

  let uneducated;
  if (opts.uneducated !== undefined) {
    uneducated = toNonNegInt(opts.uneducated, DEFAULT_START_POP);
  } else if (opts.total !== undefined) {
    uneducated = Math.max(0, toNonNegInt(opts.total, DEFAULT_START_POP) - basicEducated - universityEducated);
  } else {
    uneducated = DEFAULT_START_POP;
  }

  const total = uneducated + basicEducated + universityEducated;

  state.nationPop = {
    total,
    uneducated,
    basicEducated,
    universityEducated,
    housed: 0,
    homeless: total,
    housingCapacity: 0,
    schoolSeats: 0,
    universitySeats: 0,
    happiness: clamp(opts.happiness ?? DEFAULT_HAPPINESS, 0, 100),
    health: clamp(opts.health ?? DEFAULT_HEALTH, 0, 100),
    foodSecurity: clamp(opts.foodSecurity ?? 1, 0, 1),
    unemploymentRate: 0,
    dailyBirths: 0,
    dailyGraduationsBasic: 0,
    dailyGraduationsUni: 0,
    activeScientists: 0,
    popGrowthCarry: 0,
    gradBasicCarry: 0,
    gradUniCarry: 0,
    staffingByBuildingId: {},
  };

  return state.nationPop;
}

/**
 * Inspects completed residential buildings (`residents > 0`) in `state.nationBuildings`
 * and computes housing capacity, housed/homeless counts, occupancy ratio, and weighted average quality.
 *
 * @param {object} state game state
 * @param {object|null} [buildingDefs] optional building definitions map
 * @returns {{
 *   housingCapacity: number,
 *   housed: number,
 *   homeless: number,
 *   occupancyRatio: number,
 *   avgHousingQuality: number
 * }}
 */
export function computeHousingSummary(state, buildingDefs = null) {
  const total = state && state.nationPop ? toNonNegInt(state.nationPop.total, 0) : 0;
  const buildings = getCompletedBuildings(state, buildingDefs);

  let housingCapacity = 0;
  let weightedQuality = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.residents > 0) {
      housingCapacity += b.residents;
      weightedQuality += b.residents * b.housingQuality;
    }
  }

  const housed = Math.min(total, housingCapacity);
  const homeless = Math.max(0, total - housingCapacity);
  const occupancyRatio = housingCapacity > 0 ? housed / housingCapacity : 0;
  const avgHousingQuality = housingCapacity > 0 ? weightedQuality / housingCapacity : 0;

  return {
    housingCapacity,
    housed,
    homeless,
    occupancyRatio,
    avgHousingQuality,
  };
}

/**
 * Inspects completed education buildings (`educationSeats > 0`) in `state.nationBuildings`
 * for `'basic'` schools vs `'university'` universities.
 *
 * @param {object} state game state
 * @param {object|null} [buildingDefs] optional building definitions map
 * @returns {{
 *   schoolSeats: number,
 *   universitySeats: number,
 *   schoolCoverage: number,
 *   universityCoverage: number
 * }}
 */
export function computeEducationSummary(state, buildingDefs = null) {
  const total = state && state.nationPop ? toNonNegInt(state.nationPop.total, 0) : 0;
  const buildings = getCompletedBuildings(state, buildingDefs);

  let schoolSeats = 0;
  let universitySeats = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.educationSeats <= 0) continue;
    if (b.educationTier === 'university') {
      universitySeats += b.educationSeats;
    } else {
      schoolSeats += b.educationSeats;
    }
  }

  const schoolCoverage = total > 0 ? Math.min(1, schoolSeats / total) : 0;
  const universityCoverage = total > 0 ? Math.min(1, universitySeats / total) : 0;

  return {
    schoolSeats,
    universitySeats,
    schoolCoverage,
    universityCoverage,
  };
}

/**
 * Deterministically allocates available workers across completed `state.nationBuildings`
 * (where `workers > 0`) respecting required `educationTier`:
 * - `'university'` jobs draw ONLY from `universityEducated` (tracking `activeScientists` for research buildings).
 * - `'basic'` jobs draw from `basicEducated` first, then `universityEducated`.
 * - `'uneducated'` jobs draw from `uneducated` first, then `basicEducated`, then `universityEducated`.
 *
 * Stores per-building staffing records in `state.nationPop.staffingByBuildingId`.
 *
 * @param {object} state game state
 * @param {object|null} [buildingDefs] optional building definitions map
 * @returns {{
 *   totalJobs: number,
 *   filledJobs: number,
 *   unemploymentRate: number,
 *   activeScientists: number,
 *   staffingByBuildingId: Record<string, object>
 * }}
 */
export function assignNationWorkforce(state, buildingDefs = null) {
  const pop = initNationPopulation(state);
  if (!pop) {
    return {
      totalJobs: 0,
      filledJobs: 0,
      unemploymentRate: 0,
      activeScientists: 0,
      staffingByBuildingId: {},
    };
  }

  let availUned = toNonNegInt(pop.uneducated, 0);
  let availBasic = toNonNegInt(pop.basicEducated, 0);
  let availUni = toNonNegInt(pop.universityEducated, 0);
  const totalWorkers = availUned + availBasic + availUni;

  const workplaces = getCompletedBuildings(state, buildingDefs).filter((b) => b.workers > 0);

  // Allocate in descending education-tier priority (university -> basic -> uneducated),
  // breaking ties deterministically by building id.
  const tierRank = { university: 0, basic: 1, uneducated: 2 };
  workplaces.sort((a, b) => {
    const rankDiff = tierRank[a.educationTier] - tierRank[b.educationTier];
    if (rankDiff !== 0) return rankDiff;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const staffingByBuildingId = {};
  let totalJobs = 0;
  let filledJobs = 0;
  let activeScientists = 0;

  for (let i = 0; i < workplaces.length; i++) {
    const w = workplaces[i];
    const need = w.workers;
    totalJobs += need;

    let remaining = need;
    let assigned = 0;

    if (w.educationTier === 'university') {
      const takeUni = Math.min(remaining, availUni);
      availUni -= takeUni;
      remaining -= takeUni;
      assigned += takeUni;
    } else if (w.educationTier === 'basic') {
      const takeBasic = Math.min(remaining, availBasic);
      availBasic -= takeBasic;
      remaining -= takeBasic;
      assigned += takeBasic;

      if (remaining > 0) {
        const takeUni = Math.min(remaining, availUni);
        availUni -= takeUni;
        remaining -= takeUni;
        assigned += takeUni;
      }
    } else {
      const takeUned = Math.min(remaining, availUned);
      availUned -= takeUned;
      remaining -= takeUned;
      assigned += takeUned;

      if (remaining > 0) {
        const takeBasic = Math.min(remaining, availBasic);
        availBasic -= takeBasic;
        remaining -= takeBasic;
        assigned += takeBasic;
      }

      if (remaining > 0) {
        const takeUni = Math.min(remaining, availUni);
        availUni -= takeUni;
        remaining -= takeUni;
        assigned += takeUni;
      }
    }

    filledJobs += assigned;
    if (w.isResearch && w.educationTier === 'university') {
      activeScientists += assigned;
    }

    staffingByBuildingId[w.id] = {
      buildingId: w.id,
      requiredWorkers: need,
      assignedWorkers: assigned,
      staffingRatio: need > 0 ? assigned / need : 1,
      educationTier: w.educationTier,
      isResearch: w.isResearch,
    };
  }

  const unemploymentRate = totalWorkers > 0
    ? clamp((totalWorkers - filledJobs) / totalWorkers, 0, 1)
    : 0;

  pop.staffingByBuildingId = staffingByBuildingId;
  pop.unemploymentRate = unemploymentRate;
  pop.activeScientists = activeScientists;

  return {
    totalJobs,
    filledJobs,
    unemploymentRate,
    activeScientists,
    staffingByBuildingId,
  };
}

/**
 * Returns a deterministic research multiplier in `[0.25, 2.0]` based on how well
 * research facilities are staffed with university-educated scientists (or Stone-Age
 * elders when in `stone` / `stone_age` era so Stone Age is never soft-locked).
 *
 * @param {object} state game state
 * @param {object|null} [buildingDefs] optional building definitions map
 * @returns {number} multiplier in `[0.25, 2.0]`
 */
export function computeScientistResearchMultiplier(state, buildingDefs = null) {
  if (!state || typeof state !== 'object') return 0.25;

  const buildings = getCompletedBuildings(state, buildingDefs);
  const researchFacilities = buildings.filter((b) => b.isResearch && b.workers > 0);
  const staffingMap = state.nationPop && state.nationPop.staffingByBuildingId
    ? state.nationPop.staffingByBuildingId
    : null;

  let totalResearchJobs = 0;
  let filledResearchJobs = 0;
  let uniResearchJobs = 0;
  let filledUniResearchJobs = 0;

  for (let i = 0; i < researchFacilities.length; i++) {
    const rf = researchFacilities[i];
    const rec = staffingMap ? staffingMap[rf.id] : null;
    const assigned = rec ? toNonNegInt(rec.assignedWorkers, 0) : 0;

    totalResearchJobs += rf.workers;
    filledResearchJobs += Math.min(rf.workers, assigned);

    if (rf.educationTier === 'university') {
      uniResearchJobs += rf.workers;
      filledUniResearchJobs += Math.min(rf.workers, assigned);
    }
  }

  const activeScientists = state.nationPop ? toNonNegInt(state.nationPop.activeScientists, 0) : 0;
  const uniEducated = state.nationPop ? toNonNegInt(state.nationPop.universityEducated, 0) : 0;

  // Stone Age elders guarantee progress even with 0 university graduates.
  if (isStoneEra(state)) {
    if (totalResearchJobs === 0) {
      return 1.0;
    }
    const ratio = filledResearchJobs / totalResearchJobs;
    const scientistBonus = Math.min(0.5, activeScientists / 40);
    return clamp(0.75 + 0.5 * ratio + scientistBonus, 0.25, 2.0);
  }

  // Post-Stone Age: weighted average across research tiers so an unstaffed university lab
  // does not collapse lower-tier research facilities by 5x.
  if (totalResearchJobs > 0) {
    if (filledResearchJobs === 0) return 0.25;
    const nonUniResearchJobs = totalResearchJobs - uniResearchJobs;
    const filledNonUniResearchJobs = filledResearchJobs - filledUniResearchJobs;
    const uniRatio = uniResearchJobs > 0 ? filledUniResearchJobs / uniResearchJobs : 0;
    const nonUniRatio = nonUniResearchJobs > 0 ? filledNonUniResearchJobs / nonUniResearchJobs : 0;
    const uniMult = 0.25 + 1.25 * uniRatio + Math.min(0.5, activeScientists / 40) * uniRatio;
    const nonUniMult = 0.25 + 1.0 * nonUniRatio;
    const weighted =
      (uniMult * filledUniResearchJobs + nonUniMult * filledNonUniResearchJobs) / filledResearchJobs;
    return clamp(weighted, 0.25, 2.0);
  }

  // No research facilities built yet outside Stone Age.
  return clamp(0.5 + Math.min(0.5, uniEducated / 20), 0.25, 2.0);
}

/**
 * Executes one deterministic daily citizen simulation tick:
 * - Consumes daily food from `state.nationStockpile.food` (if present) and updates `foodSecurity`.
 * - Updates housing summary (`housingCapacity`, `housed`, `homeless`).
 * - Processes education graduations (`basicEducated -> universityEducated`, `uneducated -> basicEducated`).
 * - Reassigns workforce across buildings by education tier.
 * - Updates `happiness` and `health` based on housing and food security.
 * - Accumulates deterministic fractional population growth (`popGrowthCarry`) and adds new births.
 *
 * @param {object} state game state
 * @param {object|null} [buildingDefs] optional building definitions map
 * @returns {object|null} daily tick summary
 */
export function tickNationCitizensDaily(state, buildingDefs = null) {
  if (!state || typeof state !== 'object') return null;
  const pop = initNationPopulation(state);

  // 1. Daily food consumption
  const foodNeeded = pop.total * FOOD_PER_CITIZEN_PER_DAY;
  if (state.nationStockpile && typeof state.nationStockpile === 'object') {
    const availableFood = Math.max(0, Number(state.nationStockpile.food) || 0);
    if (foodNeeded <= 0) {
      pop.foodSecurity = 1;
    } else if (availableFood >= foodNeeded) {
      state.nationStockpile.food = round3(Math.max(0, availableFood - foodNeeded));
      pop.foodSecurity = 1;
    } else {
      pop.foodSecurity = clamp(availableFood / foodNeeded, 0, 1);
      state.nationStockpile.food = 0;
    }
  }

  // 1b. Daily consumer goods consumption (optional quality-of-life ration)
  let consumerGoodsRatio = 0;
  const goodsNeeded = pop.total * CONSUMER_GOODS_PER_CITIZEN_PER_DAY;
  if (state.nationStockpile && typeof state.nationStockpile === 'object') {
    const availableGoods = Math.max(0, Number(state.nationStockpile.consumer_goods) || 0);
    if (goodsNeeded > 0 && availableGoods > 0) {
      if (availableGoods >= goodsNeeded) {
        state.nationStockpile.consumer_goods = round3(Math.max(0, availableGoods - goodsNeeded));
        consumerGoodsRatio = 1;
      } else {
        consumerGoodsRatio = clamp(availableGoods / goodsNeeded, 0, 1);
        state.nationStockpile.consumer_goods = 0;
      }
    }
  }
  pop.consumerGoodsRatio = consumerGoodsRatio;

  // 2. Housing summary
  const housing = computeHousingSummary(state, buildingDefs);
  pop.housingCapacity = housing.housingCapacity;
  pop.housed = housing.housed;
  pop.homeless = housing.homeless;

  // 3. Education summary & graduations (university first so a citizen cannot double-graduate in 1 day)
  const education = computeEducationSummary(state, buildingDefs);
  pop.schoolSeats = education.schoolSeats;
  pop.universitySeats = education.universitySeats;

  let gradUni = 0;
  if (pop.universitySeats > 0 && pop.basicEducated > 0) {
    const enrolledUni = Math.min(pop.basicEducated, pop.universitySeats);
    pop.gradUniCarry = (Number(pop.gradUniCarry) || 0) + enrolledUni * UNI_GRAD_RATE_PER_SEAT;
    gradUni = Math.min(pop.basicEducated, Math.floor(pop.gradUniCarry));
    pop.gradUniCarry -= gradUni;
    pop.basicEducated -= gradUni;
    pop.universityEducated += gradUni;
  } else {
    pop.gradUniCarry = 0;
  }
  pop.dailyGraduationsUni = gradUni;

  let gradBasic = 0;
  if (pop.schoolSeats > 0 && pop.uneducated > 0) {
    const enrolledBasic = Math.min(pop.uneducated, pop.schoolSeats);
    pop.gradBasicCarry = (Number(pop.gradBasicCarry) || 0) + enrolledBasic * SCHOOL_GRAD_RATE_PER_SEAT;
    gradBasic = Math.min(pop.uneducated, Math.floor(pop.gradBasicCarry));
    pop.gradBasicCarry -= gradBasic;
    pop.uneducated -= gradBasic;
    pop.basicEducated += gradBasic;
  } else {
    pop.gradBasicCarry = 0;
  }
  pop.dailyGraduationsBasic = gradBasic;

  // 4. Workforce assignment
  const workforce = assignNationWorkforce(state, buildingDefs);

  // 5. Happiness & health dynamics
  const eraIndex = getNationEraIndex(state);
  const stoneAge = eraIndex === 0;
  const shelterPenaltyScale = stoneAge ? 0.5 : 1;
  const housedRatio = pop.total > 0 ? pop.housed / pop.total : 1;

  let happinessDelta = 0;
  if (housedRatio >= 1) {
    happinessDelta += 0.4 + (housing.avgHousingQuality - 50) * 0.01;
  } else {
    happinessDelta -= 2.0 * (1 - housedRatio) * shelterPenaltyScale;
  }

  if (pop.foodSecurity >= 0.9) {
    happinessDelta += 0.5 * pop.foodSecurity;
  } else {
    happinessDelta -= 3.5 * (1 - pop.foodSecurity);
  }

  if (pop.health >= 70) {
    happinessDelta += 0.1;
  } else if (pop.health < 40) {
    happinessDelta -= 0.3;
  }

  if (consumerGoodsRatio > 0) {
    happinessDelta += 0.6 * consumerGoodsRatio;
  }

  let healthDelta = 0;
  if (pop.foodSecurity >= 0.9) {
    healthDelta += 0.4;
  } else {
    healthDelta -= 2.5 * (1 - pop.foodSecurity);
  }

  if (housedRatio >= 1) {
    healthDelta += 0.3;
  } else {
    healthDelta -= 1.5 * (1 - housedRatio) * shelterPenaltyScale;
  }

  if (consumerGoodsRatio > 0) {
    healthDelta += 0.3 * consumerGoodsRatio;
  }

  // 5b. Civic services (water, sewage, heating, hospital, fire, market)
  const svc = state.nationServices && typeof state.nationServices === 'object' ? state.nationServices : null;
  if (svc) {
    const waterSupply = Math.max(0, Number(svc.waterSupply) || 0);
    const waterRatio = clamp(Number(svc.waterRatio ?? 1), 0, 1);
    const sewageCapacity = Math.max(0, Number(svc.sewageCapacity) || 0);
    const sewageRatio = clamp(Number(svc.sewageRatio ?? 1), 0, 1);
    const heatingCapacity = Math.max(0, Number(svc.heatingCapacity) || 0);
    const heatingRatio = clamp(Number(svc.heatingRatio ?? 1), 0, 1);
    const healthCapacity = Math.max(0, Number(svc.healthCapacity) || 0);
    const healthRatio = clamp(Number(svc.healthRatio ?? 1), 0, 1);
    const fireCoverage = Math.max(0, Number(svc.fireCoverage) || 0);
    const marketCoverage = Math.max(0, Number(svc.marketCoverage) || 0);
    const fireRatio = pop.total > 0 ? clamp(fireCoverage / pop.total, 0, 1) : 0;
    const marketRatio = pop.total > 0 ? clamp(marketCoverage / pop.total, 0, 1) : 0;

    if (waterSupply > 0 && waterRatio > 0) {
      healthDelta += 0.25 * waterRatio;
      happinessDelta += 0.15 * waterRatio;
    }
    if (sewageCapacity > 0 && sewageRatio > 0) {
      healthDelta += 0.25 * sewageRatio;
    }
    if (heatingCapacity > 0 && heatingRatio > 0) {
      healthDelta += 0.2 * heatingRatio;
      happinessDelta += 0.2 * heatingRatio;
    }
    if (healthCapacity > 0 && healthRatio > 0) {
      healthDelta += 0.4 * healthRatio;
      happinessDelta += 0.15 * healthRatio;
    }
    if (marketCoverage > 0 && marketRatio > 0) {
      happinessDelta += 0.3 * marketRatio;
    }
    if (fireCoverage > 0 && fireRatio > 0) {
      happinessDelta += 0.15 * fireRatio;
      healthDelta += 0.1 * fireRatio;
    }

    // Mild late-era penalties only when eraIndex >= 2 and essential water/heating are severely lacking
    if (eraIndex >= 2 && pop.total > 0) {
      if (waterRatio < 0.5) {
        const deficit = (0.5 - waterRatio) * 2;
        healthDelta -= 0.4 * deficit;
        happinessDelta -= 0.3 * deficit;
      }
      if ((eraIndex >= 3 || isNationTechUnlocked(state, 'bessemer_steel')) && heatingRatio < 0.5) {
        const deficit = (0.5 - heatingRatio) * 2;
        healthDelta -= 0.3 * deficit;
        happinessDelta -= 0.25 * deficit;
      }
    }
  }

  // During Era 0 (Stone Age), floor happiness/health at 25 so new players with food don't crash to 0 before huts/wells.
  const minVital = stoneAge ? 25 : 0;
  pop.happiness = clamp(pop.happiness + happinessDelta, minVital, 100);
  pop.health = clamp(pop.health + healthDelta, minVital, 100);

  // 6. Deterministic fractional population growth
  let births = 0;
  if (pop.total > 0 && pop.foodSecurity >= 0.5 && pop.happiness >= 50 && pop.health >= 40) {
    const happinessFactor = clamp((pop.happiness - 40) / 40, 0.25, 1.5);
    const housingFactor = pop.housingCapacity > pop.total
      ? 1.2
      : housedRatio >= 1
        ? 0.6
        : 0.15;
    const dailyGrowth = pop.total * BASE_DAILY_GROWTH_RATE * happinessFactor * pop.foodSecurity * housingFactor;
    pop.popGrowthCarry = (Number(pop.popGrowthCarry) || 0) + dailyGrowth;
    births = Math.floor(pop.popGrowthCarry);
    if (births > 0) {
      pop.popGrowthCarry -= births;
      pop.total += births;
      pop.uneducated += births;
    }
  }
  pop.dailyBirths = births;

  // Keep housed/homeless synchronized after any births.
  pop.housed = Math.min(pop.total, pop.housingCapacity);
  pop.homeless = Math.max(0, pop.total - pop.housingCapacity);

  const researchMultiplier = computeScientistResearchMultiplier(state, buildingDefs);
  pop.researchMultiplier = researchMultiplier;

  return {
    pop,
    housing: {
      ...housing,
      housed: pop.housed,
      homeless: pop.homeless,
      occupancyRatio: pop.housingCapacity > 0 ? pop.housed / pop.housingCapacity : 0,
    },
    education,
    workforce,
    foodSecurity: pop.foodSecurity,
    consumerGoodsRatio: pop.consumerGoodsRatio,
    dailyBirths: pop.dailyBirths,
    dailyGraduationsBasic: pop.dailyGraduationsBasic,
    dailyGraduationsUni: pop.dailyGraduationsUni,
    researchMultiplier,
  };
}

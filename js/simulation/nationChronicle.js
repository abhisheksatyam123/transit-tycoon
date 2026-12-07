/**
 * Deterministic National Milestone Chronicle for Nation Mode.
 * 100% pure deterministic simulation module — ZERO DOM, ZERO Math.random.
 */
import { NATION_ERA_BY_ID } from '../config/nationEras.js';
import { getCurrentNationEra } from './nationProgress.js';

/** Canonical progression rank for era IDs across both era catalogs. */
const ERA_RANK = Object.freeze({
  stone: 0,
  stone_age: 0,
  bronze_iron: 1,
  medieval_steam: 2,
  coal_steam: 2,
  industrial: 3,
  oil_electric: 3,
  electrical_oil: 3.5,
  modern_industrial: 4,
  modern: 5,
  information_age: 5,
});

const EXTRACTOR_RE = /(timber_camp|flint_quarry|clay_pit|copper_mine|coal_shaft|coal_mine|iron_mine|oil_derrick|uranium_mine|bauxite_mine|quarry|mine|derrick|extractor)/;
const HOUSING_RE = /(mudbrick_huts|brick_apartments|prefab_panel_block|modern_highrise|cottage|townhouse|midrise_apts|highrise_res|courtyard_apts|sky_residences|huts|housing|apartments)/;
const SCHOOL_RE = /(masonry_school|school|primary_school|basic_school)/;
const UNIVERSITY_RE = /(technical_university|university|tech_college)/;
const RESEARCH_LAB_RE = /(research_institute|research_lab|nuclear_research_lab|nuclear_lab|science_lab|tech_campus)/;
const EARLY_RESEARCH_RE = /(elder_circle|elder_hut|scribe_hall)/;

/** Returns true if a building record represents a completed, operational structure. */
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

/** Extract lowercase building type/id string from a building entry. */
function getBuildingType(b) {
  return String(b.buildingId ?? b.type ?? b.defId ?? b.id ?? '').toLowerCase();
}

/** Return all completed buildings from `state.nationBuildings`. */
function getCompletedNationBuildings(state) {
  const list = state && Array.isArray(state.nationBuildings) ? state.nationBuildings : [];
  const completed = [];
  for (let i = 0; i < list.length; i++) {
    if (isCompletedBuilding(list[i])) {
      completed.push(list[i]);
    }
  }
  return completed;
}

/** Read total national population deterministically from `state.nationPop`. */
function getNationPopulationTotal(state) {
  if (!state || state.nationPop == null) return 0;
  if (typeof state.nationPop === 'number' && Number.isFinite(state.nationPop)) {
    return Math.max(0, state.nationPop);
  }
  if (typeof state.nationPop === 'object') {
    if (typeof state.nationPop.total === 'number' && Number.isFinite(state.nationPop.total)) {
      return Math.max(0, state.nationPop.total);
    }
    const u = Number(state.nationPop.uneducated) || 0;
    const b = Number(state.nationPop.basicEducated) || 0;
    const uni = Number(state.nationPop.universityEducated) || 0;
    return Math.max(0, u + b + uni);
  }
  return 0;
}

/** Resolve current era ID and numeric progression rank from `state`. */
function resolveEraInfo(state) {
  const rawEra = state && state.nation && typeof state.nation.era === 'string'
    ? state.nation.era
    : null;
  const eraObj = getCurrentNationEra(state);
  const eraId = rawEra && Object.prototype.hasOwnProperty.call(ERA_RANK, rawEra)
    ? rawEra
    : (eraObj && eraObj.id ? eraObj.id : 'stone_age');
  const rank = Object.prototype.hasOwnProperty.call(ERA_RANK, eraId)
    ? ERA_RANK[eraId]
    : (eraObj && typeof eraObj.index === 'number' ? eraObj.index : 0);

  return { eraId, rank };
}

/** Check if any completed building matches extractor criteria. */
function hasCompletedExtractor(buildings) {
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const cat = String(b.category ?? '').toLowerCase();
    const type = getBuildingType(b);
    if (
      cat === 'extraction' ||
      cat === 'extractor' ||
      (b.depositRequired != null && b.depositRequired !== '') ||
      EXTRACTOR_RE.test(type)
    ) {
      return true;
    }
  }
  return false;
}

/** Check if any completed building matches housing criteria. */
function hasCompletedHousing(buildings) {
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const cat = String(b.category ?? '').toLowerCase();
    const type = getBuildingType(b);
    if (
      cat === 'housing' ||
      cat === 'residential' ||
      (Number(b.residents) > 0) ||
      HOUSING_RE.test(type)
    ) {
      return true;
    }
  }
  return false;
}

/** Check if any completed building matches basic education (school) criteria. */
function hasCompletedSchool(buildings) {
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const cat = String(b.category ?? '').toLowerCase();
    const tier = String(b.educationTier ?? '').toLowerCase();
    const type = getBuildingType(b);
    if (UNIVERSITY_RE.test(type)) continue;
    if (
      (cat === 'education' && tier === 'basic') ||
      (Number(b.educationSeats) > 0 && tier === 'basic') ||
      SCHOOL_RE.test(type)
    ) {
      return true;
    }
  }
  return false;
}

/** Check if any completed building matches university criteria. */
function hasCompletedUniversity(buildings) {
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const cat = String(b.category ?? '').toLowerCase();
    const tier = String(b.educationTier ?? '').toLowerCase();
    const type = getBuildingType(b);
    if (
      (cat === 'education' && tier === 'university') ||
      (Number(b.educationSeats) > 0 && tier === 'university') ||
      UNIVERSITY_RE.test(type)
    ) {
      return true;
    }
  }
  return false;
}

/** Check if any completed building matches research institute/lab criteria. */
function hasCompletedResearchLab(buildings) {
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const cat = String(b.category ?? '').toLowerCase();
    const type = getBuildingType(b);
    if (RESEARCH_LAB_RE.test(type)) return true;
    if (cat === 'research' && !EARLY_RESEARCH_RE.test(type)) return true;
  }
  return false;
}

/**
 * Ordered catalog of deterministic historical milestones for Nation Mode.
 */
export const NATION_MILESTONES = Object.freeze([
  Object.freeze({
    id: 'first_extractor',
    title: 'First Harvest of the Earth',
    summary: 'Completed the nation’s first resource extraction facility, securing raw materials for growth.',
    rpBonus: 10,
    check: (_state, ctx) => hasCompletedExtractor(ctx.buildings),
  }),
  Object.freeze({
    id: 'first_housing',
    title: 'Hearth & Shelter',
    summary: 'Built the first permanent housing block, giving citizens shelter from the elements.',
    rpBonus: 10,
    check: (_state, ctx) => hasCompletedHousing(ctx.buildings),
  }),
  Object.freeze({
    id: 'first_school',
    title: 'Lamp of Learning',
    summary: 'Opened the nation’s first basic school, launching universal literacy and skilled trades.',
    rpBonus: 20,
    check: (_state, ctx) => hasCompletedSchool(ctx.buildings),
  }),
  Object.freeze({
    id: 'first_university',
    title: 'Halls of Higher Knowledge',
    summary: 'Founded the first university to train engineers, planners, and national scientists.',
    rpBonus: 35,
    check: (_state, ctx) => hasCompletedUniversity(ctx.buildings),
  }),
  Object.freeze({
    id: 'first_research_lab',
    title: 'Frontiers of Discovery',
    summary: 'Commissioned the first dedicated research institute to accelerate scientific breakthroughs.',
    rpBonus: 50,
    check: (_state, ctx) => hasCompletedResearchLab(ctx.buildings),
  }),
  Object.freeze({
    id: 'pop_50',
    title: 'Growing Township',
    summary: 'National population reached 50 citizens as new families settled around early industry.',
    rpBonus: 15,
    check: (_state, ctx) => ctx.population >= 50,
  }),
  Object.freeze({
    id: 'pop_150',
    title: 'Thriving Metropolis',
    summary: 'National population surpassed 150 citizens, marking the rise of an urban center.',
    rpBonus: 35,
    check: (_state, ctx) => ctx.population >= 150,
  }),
  Object.freeze({
    id: 'era_bronze_iron',
    title: 'Dawn of Metallurgy',
    summary: 'The nation entered the Bronze & Iron Age, mastering smelted alloys and masonry roads.',
    rpBonus: 25,
    check: (_state, ctx) => ctx.eraRank >= 1,
  }),
  Object.freeze({
    id: 'era_industrial',
    title: 'Age of Steel & Industry',
    summary: 'The nation reached the Industrial Age, powering factories, heavy rail, and mass production.',
    rpBonus: 50,
    check: (_state, ctx) => ctx.eraRank >= 3,
  }),
  Object.freeze({
    id: 'era_modern',
    title: 'Modern Information Era',
    summary: 'The nation entered the Modern/Information Age, embracing high-tech industry and rapid transit.',
    rpBonus: 80,
    check: (_state, ctx) => ctx.eraRank >= 4,
  }),
]);

/**
 * Idempotently initialize `state.nationChronicle` and `state.nationMilestonesUnlocked`.
 *
 * @param {object} state game state
 * @returns {{ nationChronicle: object[], nationMilestonesUnlocked: string[] }|null}
 */
export function initNationChronicle(state) {
  if (!state || typeof state !== 'object') return null;

  if (!Array.isArray(state.nationChronicle)) {
    state.nationChronicle = [];
  }
  if (!Array.isArray(state.nationMilestonesUnlocked)) {
    state.nationMilestonesUnlocked = [];
  }

  return {
    nationChronicle: state.nationChronicle,
    nationMilestonesUnlocked: state.nationMilestonesUnlocked,
  };
}

/**
 * Deterministically evaluate all `NATION_MILESTONES` against `state.nationBuildings`,
 * `state.nationPop`, and `getCurrentNationEra(state)`.
 * Newly triggered milestones are appended to `state.nationChronicle`, recorded in
 * `state.nationMilestonesUnlocked` so they never fire twice, and award their `rpBonus`
 * to `state.nation.researchPoints` (if `state.nation` exists).
 *
 * @param {object} state game state
 * @returns {Array<{ id: string, title: string, summary: string, day: number, year: number, eraId: string, rpBonus: number }>}
 */
export function evaluateNationChronicle(state) {
  if (!state || typeof state !== 'object') return [];
  initNationChronicle(state);

  const unlockedSet = new Set(state.nationMilestonesUnlocked);
  const buildings = getCompletedNationBuildings(state);
  const population = getNationPopulationTotal(state);
  const { eraId, rank: eraRank } = resolveEraInfo(state);

  const day = Number.isFinite(state.day)
    ? state.day
    : (state.date && Number.isFinite(state.date.day) ? state.date.day : 1);
  const month = Number.isFinite(state.month)
    ? state.month
    : (state.date && Number.isFinite(state.date.month) ? state.date.month : 0);
  const year = Number.isFinite(state.year)
    ? state.year
    : (state.date && Number.isFinite(state.date.year) ? state.date.year : 1);

  // Normalize eraId to NATION_ERA_BY_ID canonical id when present, else keep eraId
  const canonicalEraId = NATION_ERA_BY_ID[eraId] ? NATION_ERA_BY_ID[eraId].id : eraId;

  const evalCtx = { buildings, population, eraId: canonicalEraId, eraRank };
  const newlyUnlocked = [];

  for (let i = 0; i < NATION_MILESTONES.length; i++) {
    const milestone = NATION_MILESTONES[i];
    if (unlockedSet.has(milestone.id)) continue;
    if (!milestone.check(state, evalCtx)) continue;

    unlockedSet.add(milestone.id);
    state.nationMilestonesUnlocked.push(milestone.id);

    const entry = {
      id: milestone.id,
      title: milestone.title,
      summary: milestone.summary,
      day,
      month,
      year,
      eraId: canonicalEraId,
      rpBonus: milestone.rpBonus,
    };

    state.nationChronicle.push(entry);
    newlyUnlocked.push(entry);

    if (state.nation && typeof state.nation === 'object') {
      const prevResearchPoints = Number.isFinite(state.nation.researchPoints) ? state.nation.researchPoints : 0;
      state.nation.researchPoints = prevResearchPoints + milestone.rpBonus;
      const prevRp = Number.isFinite(state.nation.rp) ? state.nation.rp : 0;
      state.nation.rp = prevRp + milestone.rpBonus;
      const prevTotalRp = Number.isFinite(state.nation.totalRp) ? state.nation.totalRp : 0;
      state.nation.totalRp = prevTotalRp + milestone.rpBonus;
    }
  }

  return newlyUnlocked;
}

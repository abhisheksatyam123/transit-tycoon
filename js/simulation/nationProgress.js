/**
 * Pure deterministic 6-Era Nation Progression & Tech Tree simulation module.
 * ZERO DOM, ZERO Math.random, ZERO UI/renderer imports.
 *
 * When Nation Mode is inactive (`!isNationMode(state)`), transport and building
 * gate checks return `true` so classic games remain 100% unchanged.
 */
import {
  NATION_ERAS,
  NATION_ERA_BY_ID,
  NATION_TECH_TREE,
  NATION_TECH_BY_ID,
  NATION_RESEARCH_YIELDS,
  TRANSPORT_TECH_GATE,
} from '../config/nationEras.js';

/** Baseline Stone Age campfire research yield (RP/day) so players can never soft-lock. */
const BASELINE_CAMPFIRE_RP = 1;

/** Local fallback RP/day lookup for Nation Construction buildings (avoids circular import). */
const NATION_BUILDING_RESEARCH_FALLBACK = Object.freeze({
  elder_circle: 2,
  masonry_school: 3,
  technical_university: 6,
  research_institute: 14,
  nuclear_research_lab: 24,
});

/**
 * Precomputed map from building id to the technology id that unlocks it in Nation Mode.
 * @type {Map<string, string>}
 */
const BUILDING_TECH_GATE = new Map();
for (let i = 0; i < NATION_TECH_TREE.length; i++) {
  const tech = NATION_TECH_TREE[i];
  if (!Array.isArray(tech.unlocksBuildings)) continue;
  for (let j = 0; j < tech.unlocksBuildings.length; j++) {
    const bId = tech.unlocksBuildings[j];
    if (!BUILDING_TECH_GATE.has(bId)) {
      BUILDING_TECH_GATE.set(bId, tech.id);
    }
  }
}
// Gate Age VI buildings behind Information Age Nation techs so they are never unlocked in Stone Age.
const AGE6_NATION_BUILDING_GATES = Object.freeze({
  ai_data_center: 'computing_networks',
  robotics_factory: 'maglev_propulsion',
  automation_hub: 'maglev_propulsion',
  arcology_spire: 'sustainable_future',
});
for (const [bId, techId] of Object.entries(AGE6_NATION_BUILDING_GATES)) {
  if (!BUILDING_TECH_GATE.has(bId)) {
    BUILDING_TECH_GATE.set(bId, techId);
  }
}

/**
 * Returns true if Nation Mode is enabled on `state`.
 *
 * @param {object} state game state
 * @returns {boolean}
 */
export function isNationMode(state) {
  return Boolean(state && state.nation && state.nation.enabled);
}

/**
 * Initialize Nation Mode progression state on `state`.
 * Starts in `stone_age` with `foraging_stone` already unlocked.
 *
 * @param {object} state game state
 * @returns {{
 *   enabled: boolean,
 *   era: string,
 *   unlocked: string[],
 *   activeTechId: string|null,
 *   rp: number,
 *   rpPerDay: number,
 *   totalRp: number
 * }|null}
 */
export function initNationProgress(state) {
  if (!state) return null;
  state.nation = {
    enabled: true,
    era: 'stone_age',
    unlocked: ['foraging_stone'],
    activeTechId: null,
    rp: 0,
    rpPerDay: 0,
    totalRp: 0,
  };
  return state.nation;
}

/**
 * Check whether a Nation Mode technology is unlocked. Does not mutate `state`.
 *
 * @param {object} state game state
 * @param {string} techId technology id
 * @returns {boolean}
 */
export function isNationTechUnlocked(state, techId) {
  if (!state || !state.nation || !Array.isArray(state.nation.unlocked)) return false;
  return state.nation.unlocked.includes(techId);
}

/**
 * Return the current era definition object for `state`. Defaults to Stone Age.
 *
 * @param {object} state game state
 * @returns {object}
 */
export function getCurrentNationEra(state) {
  const eraId = state && state.nation && typeof state.nation.era === 'string'
    ? state.nation.era
    : 'stone_age';
  return NATION_ERA_BY_ID[eraId] || NATION_ERAS[0];
}

/**
 * Check whether `techId` can currently be researched in Nation Mode
 * (Nation Mode enabled, tech exists, not yet unlocked, and all prerequisites unlocked).
 *
 * @param {object} state game state
 * @param {string} techId technology id
 * @returns {boolean}
 */
export function canUnlockNationTech(state, techId) {
  if (!isNationMode(state)) return false;
  const tech = NATION_TECH_BY_ID[techId];
  if (!tech) return false;
  if (isNationTechUnlocked(state, techId)) return false;
  for (let i = 0; i < tech.requires.length; i++) {
    if (!isNationTechUnlocked(state, tech.requires[i])) return false;
  }
  return true;
}

/**
 * Select `techId` as the active Nation Mode research project after validating prerequisites.
 * Passing `null` or `''` clears `activeTechId`.
 *
 * @param {object} state game state
 * @param {string|null} techId technology id or null to clear
 * @returns {{ok: boolean, error?: string, activeTechId: string|null, tech: object|null}}
 */
export function startNationResearch(state, techId) {
  if (!isNationMode(state)) {
    return { ok: false, error: 'Nation mode is not enabled', activeTechId: null, tech: null };
  }

  if (techId === null || techId === '') {
    state.nation.activeTechId = null;
    return { ok: true, activeTechId: null, tech: null };
  }

  const tech = NATION_TECH_BY_ID[techId] || null;
  if (!tech) {
    return { ok: false, error: 'Unknown technology', activeTechId: state.nation.activeTechId, tech: null };
  }
  if (isNationTechUnlocked(state, techId)) {
    return { ok: false, error: 'Technology already unlocked', activeTechId: state.nation.activeTechId, tech };
  }
  if (!canUnlockNationTech(state, techId)) {
    return { ok: false, error: 'Prerequisites not met', activeTechId: state.nation.activeTechId, tech };
  }

  state.nation.activeTechId = techId;
  return { ok: true, activeTechId: techId, tech };
}

/**
 * Compute daily Nation Research Points (RP/day) by summing `NATION_RESEARCH_YIELDS`
 * for all completed (`stage === 3` or `stage === undefined`) research buildings
 * in `state.cityBuildings`, plus the baseline 1 RP/day Stone Age campfire yield.
 *
 * @param {object} state game state
 * @returns {number}
 */
export function computeDailyNationRp(state) {
  if (!isNationMode(state)) return 0;

  let rp = BASELINE_CAMPFIRE_RP;
  if (Array.isArray(state.cityBuildings)) {
    for (let i = 0; i < state.cityBuildings.length; i++) {
      const b = state.cityBuildings[i];
      if (!b) continue;
      if (b.stage !== undefined && b.stage !== 3) continue;
      const yieldRp = NATION_RESEARCH_YIELDS[b.buildingId];
      if (typeof yieldRp === 'number') {
        rp += yieldRp;
      }
    }
  }
  if (Array.isArray(state.nationBuildings)) {
    for (let i = 0; i < state.nationBuildings.length; i++) {
      const b = state.nationBuildings[i];
      if (!b) continue;
      if (b.stage !== undefined && b.stage !== 3) continue;
      const hasEffective = typeof b.effectiveResearchPerDay === 'number' && Number.isFinite(b.effectiveResearchPerDay);
      const yieldRp = hasEffective
        ? Math.max(0, b.effectiveResearchPerDay)
        : (typeof b.researchPerDay === 'number' && b.researchPerDay > 0)
          ? b.researchPerDay
          : (NATION_BUILDING_RESEARCH_FALLBACK[b.buildingId] ?? NATION_RESEARCH_YIELDS[b.buildingId] ?? 0);
      if (typeof yieldRp === 'number' && yieldRp > 0) {
        rp += yieldRp;
      }
    }
  }
  const researchMult = (
    state.nationPop &&
    typeof state.nationPop.researchMultiplier === 'number' &&
    Number.isFinite(state.nationPop.researchMultiplier)
  )
    ? state.nationPop.researchMultiplier
    : 1;
  return Math.round(rp * researchMult * 1000) / 1000;
}

/**
 * Execute one daily Nation research tick:
 * - Adds daily RP to `state.nation.rp` and `state.nation.totalRp`
 * - Updates `state.nation.rpPerDay`
 * - Auto-completes `state.nation.activeTechId` when `rp >= tech.cost`
 * - Advances `state.nation.era` to the highest era unlocked
 *
 * @param {object} state game state
 * @returns {{unlockedTech: object|null, newEra: string|null, rpPerDay: number}}
 */
export function tickNationResearchDaily(state) {
  if (!isNationMode(state)) {
    return { unlockedTech: null, newEra: null, rpPerDay: 0 };
  }

  const nation = state.nation;
  if (!Array.isArray(nation.unlocked)) nation.unlocked = [];
  if (typeof nation.rp !== 'number' || !Number.isFinite(nation.rp)) nation.rp = 0;
  if (typeof nation.totalRp !== 'number' || !Number.isFinite(nation.totalRp)) nation.totalRp = 0;

  const rpPerDay = computeDailyNationRp(state);
  nation.rpPerDay = rpPerDay;
  nation.rp += rpPerDay;
  nation.totalRp += rpPerDay;

  let unlockedTech = null;
  if (nation.activeTechId) {
    const tech = NATION_TECH_BY_ID[nation.activeTechId];
    if (tech && canUnlockNationTech(state, tech.id) && nation.rp >= tech.cost) {
      nation.rp = Math.max(0, nation.rp - tech.cost);
      nation.unlocked.push(tech.id);
      nation.activeTechId = null;
      unlockedTech = tech;
    }
  }

  const prevEra = typeof nation.era === 'string' && NATION_ERA_BY_ID[nation.era]
    ? nation.era
    : 'stone_age';
  let highestIdx = NATION_ERA_BY_ID[prevEra].index;

  for (let i = 0; i < nation.unlocked.length; i++) {
    const t = NATION_TECH_BY_ID[nation.unlocked[i]];
    if (!t) continue;
    const eraObj = NATION_ERA_BY_ID[t.era];
    if (eraObj && eraObj.index > highestIdx) {
      highestIdx = eraObj.index;
    }
  }

  const targetEraId = NATION_ERAS[highestIdx].id;
  nation.era = targetEraId;
  const newEra = targetEraId !== prevEra ? targetEraId : null;

  return { unlockedTech, newEra, rpPerDay };
}

/**
 * Check whether a transport infrastructure key is unlocked.
 * Always returns `true` when Nation Mode is disabled so classic games are unchanged.
 *
 * @param {object} state game state
 * @param {string} transportKey key from `TRANSPORT_TECH_GATE`
 * @returns {boolean}
 */
export function isTransportUnlocked(state, transportKey) {
  if (!isNationMode(state)) return true;
  if (!Object.prototype.hasOwnProperty.call(TRANSPORT_TECH_GATE, transportKey)) return true;
  const requiredTech = TRANSPORT_TECH_GATE[transportKey];
  if (requiredTech === null) return true;
  return isNationTechUnlocked(state, requiredTech);
}

/**
 * Check whether a building id is unlocked in Nation Mode.
 * Always returns `true` when Nation Mode is disabled so classic games are unchanged.
 *
 * @param {object} state game state
 * @param {string} buildingId city/supply building id
 * @returns {boolean}
 */
export function isNationBuildingUnlocked(state, buildingId) {
  if (!isNationMode(state)) return true;
  if (!BUILDING_TECH_GATE.has(buildingId)) return true;
  return isNationTechUnlocked(state, BUILDING_TECH_GATE.get(buildingId));
}

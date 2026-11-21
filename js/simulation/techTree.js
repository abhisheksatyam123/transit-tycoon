/**
 * Deterministic 4-Tier Tech Tree, Education Level & Research Point simulation engine.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * `state.research` is initialized lazily via `ensureResearchState(state)` so untouched
 * baseline games preserve identical world hashes.
 */
import { RESEARCH_BUILDING_YIELDS, TECH_TREE, TECH_BY_ID } from '../config/techTree.js';

/** Number of simulation ticks between daily research cycles. */
export const RESEARCH_CYCLE_TICKS = 24;

const MIN_ENV_MULT = 0.4;

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Lazily create and return `state.research` with default fields.
 *
 * @param {object} state game state
 * @returns {{
 *   points: number,
 *   totalEarned: number,
 *   unlocked: string[],
 *   activeTechId: string|null,
 *   dailyRp: number,
 *   educationLevel: number
 * }|null}
 */
export function ensureResearchState(state) {
  if (!state) return null;
  if (!state.research || typeof state.research !== 'object') {
    state.research = {
      points: 0,
      totalEarned: 0,
      unlocked: [],
      activeTechId: null,
      dailyRp: 0,
      educationLevel: 0,
    };
    return state.research;
  }
  const r = state.research;
  if (typeof r.points !== 'number' || !Number.isFinite(r.points)) r.points = 0;
  if (typeof r.totalEarned !== 'number' || !Number.isFinite(r.totalEarned)) r.totalEarned = 0;
  if (!Array.isArray(r.unlocked)) r.unlocked = [];
  if (typeof r.activeTechId !== 'string') r.activeTechId = null;
  if (typeof r.dailyRp !== 'number' || !Number.isFinite(r.dailyRp)) r.dailyRp = 0;
  if (typeof r.educationLevel !== 'number' || !Number.isFinite(r.educationLevel)) r.educationLevel = 0;
  return r;
}

/**
 * Check whether a technology is unlocked in `state`. Does not mutate `state`.
 *
 * @param {object} state game state
 * @param {string} techId technology id
 * @returns {boolean}
 */
export function isTechUnlocked(state, techId) {
  if (!state || !state.research || !Array.isArray(state.research.unlocked)) return false;
  return state.research.unlocked.includes(techId);
}

/**
 * Check whether `techId` can currently be researched (exists, not yet unlocked,
 * and every prerequisite in `requires` is unlocked). Does not mutate `state`.
 *
 * @param {object} state game state
 * @param {string} techId technology id
 * @returns {boolean}
 */
export function canResearchTech(state, techId) {
  const tech = TECH_BY_ID[techId];
  if (!tech) return false;
  if (isTechUnlocked(state, techId)) return false;
  for (let i = 0; i < tech.requires.length; i++) {
    if (!isTechUnlocked(state, tech.requires[i])) return false;
  }
  return true;
}

/**
 * Select a technology as the active research target after verifying prerequisites.
 * Passing `null` clears `activeTechId`.
 *
 * @param {object} state game state
 * @param {string|null} techId technology id or null to clear
 * @returns {{ok: boolean, error?: string, activeTechId: string|null, tech?: object|null}}
 */
export function selectResearch(state, techId) {
  const r = ensureResearchState(state);
  if (!r) return { ok: false, error: 'Missing game state', activeTechId: null, tech: null };

  if (techId === null || techId === '') {
    r.activeTechId = null;
    return { ok: true, activeTechId: null, tech: null };
  }

  const tech = TECH_BY_ID[techId];
  if (!tech) {
    return { ok: false, error: 'Unknown technology', activeTechId: r.activeTechId, tech: null };
  }
  if (isTechUnlocked(state, techId)) {
    return { ok: false, error: 'Technology already unlocked', activeTechId: r.activeTechId, tech };
  }
  if (!canResearchTech(state, techId)) {
    return { ok: false, error: 'Prerequisites not met', activeTechId: r.activeTechId, tech };
  }

  r.activeTechId = techId;
  return { ok: true, activeTechId: techId, tech };
}

/**
 * Unlock a technology immediately if `opts.free` is true, or if prerequisites are met
 * and `state.research.points >= tech.cost` (deducting `tech.cost`).
 * Clears `activeTechId` if it matches `techId`.
 *
 * @param {object} state game state
 * @param {string} techId technology id
 * @param {{free?: boolean}} [opts={}]
 * @returns {{
 *   ok: boolean,
 *   error?: string,
 *   unlocked: boolean,
 *   techId: string,
 *   tech: object|null,
 *   cost: number,
 *   remainingPoints: number
 * }}
 */
export function unlockTech(state, techId, opts = {}) {
  const r = ensureResearchState(state);
  const tech = TECH_BY_ID[techId] || null;
  if (!r) {
    return { ok: false, error: 'Missing game state', unlocked: false, techId, tech, cost: 0, remainingPoints: 0 };
  }
  if (!tech) {
    return { ok: false, error: 'Unknown technology', unlocked: false, techId, tech: null, cost: 0, remainingPoints: r.points };
  }
  if (isTechUnlocked(state, techId)) {
    return { ok: false, error: 'Technology already unlocked', unlocked: false, techId, tech, cost: 0, remainingPoints: r.points };
  }

  const free = !!opts.free;
  if (!free) {
    if (!canResearchTech(state, techId)) {
      return { ok: false, error: 'Prerequisites not met', unlocked: false, techId, tech, cost: 0, remainingPoints: r.points };
    }
    if (r.points < tech.cost) {
      return { ok: false, error: 'Not enough research points', unlocked: false, techId, tech, cost: 0, remainingPoints: r.points };
    }
    r.points = Math.max(0, round2(r.points - tech.cost));
  }

  r.unlocked.push(techId);
  if (r.activeTechId === techId) {
    r.activeTechId = null;
  }

  return {
    ok: true,
    unlocked: true,
    techId,
    tech,
    cost: free ? 0 : tech.cost,
    remainingPoints: r.points,
  };
}

/**
 * Aggregate multiplicative bonuses from all unlocked technologies.
 * All factors start at `1.0`; `pollutionMult` and `noiseMult` are clamped to `>= 0.4`.
 * Does not mutate `state`.
 *
 * @param {object} state game state
 * @returns {{
 *   miningMult: number,
 *   factoryMult: number,
 *   farmMult: number,
 *   rpMult: number,
 *   pollutionMult: number,
 *   noiseMult: number,
 *   trafficMult: number,
 *   buildSpeedMult: number
 * }}
 */
export function getTechBonuses(state) {
  const bonuses = {
    miningMult: 1.0,
    factoryMult: 1.0,
    farmMult: 1.0,
    rpMult: 1.0,
    pollutionMult: 1.0,
    noiseMult: 1.0,
    trafficMult: 1.0,
    buildSpeedMult: 1.0,
  };

  const unlocked = state && state.research && Array.isArray(state.research.unlocked)
    ? state.research.unlocked
    : [];

  for (let i = 0; i < unlocked.length; i++) {
    const tech = TECH_BY_ID[unlocked[i]];
    if (!tech || !tech.effects) continue;
    const eff = tech.effects;
    if (typeof eff.miningMult === 'number') bonuses.miningMult += eff.miningMult;
    if (typeof eff.factoryMult === 'number') bonuses.factoryMult += eff.factoryMult;
    if (typeof eff.farmMult === 'number') bonuses.farmMult += eff.farmMult;
    if (typeof eff.rpMult === 'number') bonuses.rpMult += eff.rpMult;
    if (typeof eff.pollutionMult === 'number') bonuses.pollutionMult += eff.pollutionMult;
    if (typeof eff.noiseMult === 'number') bonuses.noiseMult += eff.noiseMult;
    if (typeof eff.trafficMult === 'number') bonuses.trafficMult += eff.trafficMult;
    if (typeof eff.buildSpeedMult === 'number') bonuses.buildSpeedMult += eff.buildSpeedMult;
  }

  bonuses.miningMult = round4(bonuses.miningMult);
  bonuses.factoryMult = round4(bonuses.factoryMult);
  bonuses.farmMult = round4(bonuses.farmMult);
  bonuses.rpMult = round4(bonuses.rpMult);
  bonuses.pollutionMult = Math.max(MIN_ENV_MULT, round4(bonuses.pollutionMult));
  bonuses.noiseMult = Math.max(MIN_ENV_MULT, round4(bonuses.noiseMult));
  bonuses.trafficMult = round4(bonuses.trafficMult);
  bonuses.buildSpeedMult = round4(bonuses.buildSpeedMult);

  return bonuses;
}

/**
 * Deterministic daily research tick, executing when `state.tick % RESEARCH_CYCLE_TICKS === 0`.
 * Tallies completed (`stage === 3`) education/research buildings in `state.cityBuildings`
 * plus a `+1 RP/day` bootstrap yield if any town exists, applies `rpMult`, updates
 * `educationLevel` (0..100), accumulates `points` & `totalEarned`, and auto-unlocks
 * `activeTechId` once `points >= tech.cost`.
 *
 * @param {object} state game state
 * @returns {{
 *   ticked: boolean,
 *   dailyRp: number,
 *   educationLevel: number,
 *   points: number,
 *   totalEarned: number,
 *   unlockedTechId: string|null
 * }}
 */
export function tickResearch(state) {
  if (!state) {
    return { ticked: false, dailyRp: 0, educationLevel: 0, points: 0, totalEarned: 0, unlockedTechId: null };
  }

  const tick = typeof state.tick === 'number' ? state.tick : 0;
  if (tick % RESEARCH_CYCLE_TICKS !== 0) {
    const cur = state.research;
    return {
      ticked: false,
      dailyRp: cur ? cur.dailyRp : 0,
      educationLevel: cur ? cur.educationLevel : 0,
      points: cur ? cur.points : 0,
      totalEarned: cur ? cur.totalEarned : 0,
      unlockedTechId: null,
    };
  }

  const r = ensureResearchState(state);
  let baseRp = 0;
  let eduPoints = 0;

  if (Array.isArray(state.cityBuildings)) {
    for (let i = 0; i < state.cityBuildings.length; i++) {
      const b = state.cityBuildings[i];
      if (!b || b.stage !== 3) continue;
      const spec = RESEARCH_BUILDING_YIELDS[b.buildingId];
      if (!spec) continue;
      baseRp += spec.rpPerDay;
      eduPoints += spec.eduPoints;
    }
  }

  // Bootstrap +1 RP/day whenever at least one town exists so players can unlock Tier 1.
  if (Array.isArray(state.towns) && state.towns.length > 0) {
    baseRp += 1;
  }

  const bonuses = getTechBonuses(state);
  const dailyRp = round2(baseRp * bonuses.rpMult);
  const educationLevel = Math.min(100, Math.max(0, Math.round(eduPoints)));

  r.dailyRp = dailyRp;
  r.educationLevel = educationLevel;
  r.points = round2(r.points + dailyRp);
  r.totalEarned = round2(r.totalEarned + dailyRp);

  let unlockedTechId = null;
  if (r.activeTechId) {
    const activeTech = TECH_BY_ID[r.activeTechId];
    if (activeTech && canResearchTech(state, r.activeTechId) && r.points >= activeTech.cost) {
      const res = unlockTech(state, r.activeTechId);
      if (res.ok) unlockedTechId = res.techId;
    }
  }

  return {
    ticked: true,
    dailyRp: r.dailyRp,
    educationLevel: r.educationLevel,
    points: r.points,
    totalEarned: r.totalEarned,
    unlockedTechId,
  };
}

/**
 * Build a UI-ready read-only snapshot of the current research state and every technology's
 * status (`'unlocked' | 'researching' | 'available' | 'locked'`). Does not mutate `state`.
 *
 * @param {object} state game state
 * @returns {{
 *   points: number,
 *   totalEarned: number,
 *   dailyRp: number,
 *   educationLevel: number,
 *   activeTechId: string|null,
 *   unlocked: string[],
 *   unlockedCount: number,
 *   totalCount: number,
 *   bonuses: ReturnType<typeof getTechBonuses>,
 *   techs: Array<object>
 * }}
 */
export function getResearchSnapshot(state) {
  const r = state && state.research ? state.research : null;
  const points = r && typeof r.points === 'number' ? r.points : 0;
  const totalEarned = r && typeof r.totalEarned === 'number' ? r.totalEarned : 0;
  const dailyRp = r && typeof r.dailyRp === 'number' ? r.dailyRp : 0;
  const educationLevel = r && typeof r.educationLevel === 'number' ? r.educationLevel : 0;
  const activeTechId = r && typeof r.activeTechId === 'string' ? r.activeTechId : null;
  const unlocked = r && Array.isArray(r.unlocked) ? r.unlocked.slice() : [];
  const unlockedSet = new Set(unlocked);
  const bonuses = getTechBonuses(state);

  const techs = TECH_TREE.map((t) => {
    let status = 'locked';
    if (unlockedSet.has(t.id)) {
      status = 'unlocked';
    } else if (activeTechId === t.id) {
      status = 'researching';
    } else if (t.requires.every((req) => unlockedSet.has(req))) {
      status = 'available';
    }

    const progressPct = status === 'unlocked'
      ? 100
      : status === 'researching' && t.cost > 0
        ? Math.min(100, Math.round((points / t.cost) * 100))
        : 0;

    return {
      ...t,
      requires: t.requires.slice(),
      unlocks: t.unlocks.slice(),
      effects: { ...t.effects },
      status,
      progressPct,
    };
  });

  return {
    points,
    totalEarned,
    dailyRp,
    educationLevel,
    activeTechId,
    unlocked,
    unlockedCount: unlocked.length,
    totalCount: TECH_TREE.length,
    bonuses,
    techs,
  };
}

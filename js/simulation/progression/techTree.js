/**
 * Deterministic 4-Tier Tech Tree, Education Level & Research Point simulation engine.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * `state.research` is initialized lazily via `ensureResearchState(state)` so untouched
 * baseline games preserve identical world hashes.
 */
import { RESEARCH_BUILDING_YIELDS, TECH_TREE, TECH_BY_ID, TECH_AGES } from '../../config/progression/techTree.js';
import { RAIL_TYPES } from '../../config/transport/railTypes.js';
import { BRIDGE_TYPES, bridgeType as lookupBridgeType, bridgeSpanLimits, autoBridgeType, eraPreferredBridgeType, eraIndexForYear } from '../../config/transport/bridges.js';
import { AIRPORT_TYPES, DEFAULT_AIRPORT_TYPE } from '../transport/air/airportTypes.js';
import {
  POWER_BUILDING_BY_ID,
  SUBSTATION_RADIUS,
  WATER_BUILDING_BY_ID,
  WATER_TOWER_RADIUS,
} from '../../config/industry/supplyBuildings.js';
import { TICKS_PER_DAY } from '../core/constants.js';
import { getSetting } from '../core/settings.js';
import { isTechDrivenAges, getResearchTarget, isTechUnlocked } from './researchState.js';
import { isUnlocked, researchUnlocked, transportRef, unlockEntry, unlockRefusal, progressionOf } from './unlocks.js';
export { isTechDrivenAges, getResearchTarget, isTechUnlocked };
import { companyById } from '../core/owner.js';
import { workforceEnabled, staffingRatio } from '../industry/workforce.js';
import { powerGridEnabled } from '../city/utilities/powerGrid.js';
import { waterEnabled } from '../city/utilities/waterNetwork.js';

/** Number of simulation ticks between daily research cycles (1x per calendar day). */
export const RESEARCH_CYCLE_TICKS = TICKS_PER_DAY;

/** Tech age index (Age V: Information Age) where automatic town evolution unlocks. */
export const AUTO_TOWN_EVOLUTION_TECH_AGE_INDEX = 4;

const MIN_ENV_MULT = 0.25;
const MIN_WORKER_REQ_MULT = 0.35;
const MIN_RUNNING_COST_MULT = 0.60;






















function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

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

/**
 * Compute the current progression age purely from `state.research?.unlocked` (highest unlocked tech tier, 0 if none).
 * NEVER reads `state.date.year` and never mutates `state`.
 *
 * @param {object} state game state
 * @returns {typeof TECH_AGES[number]}
 */
export function getCurrentTechAge(state, companyId = undefined) {
  const target = getResearchTarget(state, companyId);
  const unlocked = target && Array.isArray(target.unlocked)
    ? target.unlocked
    : null;
  let maxTier = 0;
  if (unlocked) {
    for (let i = 0; i < unlocked.length; i++) {
      const tech = TECH_BY_ID[unlocked[i]];
      if (tech && typeof tech.tier === 'number' && tech.tier > maxTier) {
        maxTier = tech.tier;
      }
    }
  }
  const idx = Math.max(0, Math.min(TECH_AGES.length - 1, maxTier));
  return TECH_AGES[idx];
}

/** Alias for `getCurrentTechAge`. */
export const getTechAge = getCurrentTechAge;

/** Return the current progression age id string (e.g. `'ai_robotics_age'`). */
export function getTechEra(state, companyId = undefined) {
  return getCurrentTechAge(state, companyId).id;
}

/**
 * Pure read-only check for whether automatic town evolution (town growth, zoning auto-development,
 * and funding new buildings) is currently blocked until Information Age.
 * Returns `false` immediately when `manualTownEvolutionUntilInfoAge` is off (zero-cost for Classic Mode).
 *
 * @param {object} state game state
 * @returns {boolean}
 */
export function isTownAutoEvolutionBlocked(state) {
  if (!getSetting(state, 'manualTownEvolutionUntilInfoAge')) return false;
  let maxAgeIdx = getCurrentTechAge(state, null).index;
  const rivals = Array.isArray(state?.rivals) ? state.rivals : null;
  if (rivals) {
    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
      if (r && r.isHuman === true && !r.bankrupt) {
        const idx = getCurrentTechAge(state, r.id).index;
        if (idx > maxAgeIdx) maxAgeIdx = idx;
      }
    }
  }
  return maxAgeIdx < AUTO_TOWN_EVOLUTION_TECH_AGE_INDEX;
}

/**
 * Age tech `TECH_TREE` entry gating a vehicle model object, vehicle model id, or transport key
 * (see unlocks.js UNLOCK_ALIASES). Null for starter/ungated transport. Does not mutate `state`.
 *
 * @param {string|object|null|undefined} modelOrKey
 * @returns {object|null}
 */
export function getTransportTechRequirement(modelOrKey) {
  const ref = transportRef(modelOrKey);
  const entry = ref ? unlockEntry(ref.category, ref.id) : null;
  return entry && entry.ages ? TECH_BY_ID[entry.ages] || null : null;
}

/**
 * Human-readable requirement for a locked transport item: the Age I-VI `TECH_TREE` entry.
 * Returns `null` when nothing is required.
 *
 * @param {object} state game state
 * @param {string|object} modelOrKey
 * @returns {object|null} object with at least `{ id, name }`
 */
export function getProgressionRequirement(state, modelOrKey) {
  return getTransportTechRequirement(modelOrKey);
}

/**
 * True when transport gating applies: Tech-Driven Ages or `techTreeGating`.
 *
 * @param {object} state game state
 * @returns {boolean}
 */
export function isProgressionGated(state) {
  return progressionOf(state) === 'campaign' || isTechDrivenAges(state) || getSetting(state, 'techTreeGating') === true;
}

/**
 * Refusal text for a locked transport key / model in the active progression: the campaign era or
 * campaign technology when that is the reason, else the Ages tech name. Null when unlocked.
 *
 * @param {object} state game state
 * @param {string|object} modelOrKey vehicle model, transport key or alias
 * @returns {string|null}
 */
export function progressionUnlockMessage(state, modelOrKey) {
  const ref = transportRef(modelOrKey);
  if (!ref) return null;
  const msg = unlockRefusal(state, ref.category, ref.id);
  if (msg) return msg;
  if (isUnlocked(state, ref.category, ref.id) === false) return 'Not available yet';
  return null;
}

/**
 * Check whether a vehicle model or transport key is unlocked for the active progression.
 * Tech-only: no calendar window is applied. Returns `true` when nothing gates the item.
 * Does not mutate `state`.
 *
 * @param {object} state game state
 * @param {string|object} modelOrKey vehicle model object, model id, or transport key
 * @returns {boolean}
 */
export function isTransportUnlocked(state, modelOrKey, companyId = undefined) {
  const ref = transportRef(modelOrKey);
  if (!ref) return true;
  return researchUnlocked(state, ref.category, ref.id, companyId);
}

/**
 * Whether a vehicle model is unlocked for purchase (registry `vehicle:<id>`).
 * `neverExpire` (when given) overrides the `neverExpireVehicles` setting for obsoleteYear.
 * Does not mutate `state`.
 *
 * @param {object} state game state
 * @param {string|object} model model object or catalog id
 * @param {boolean} [neverExpire]
 * @returns {boolean}
 */
export function isVehicleUnlocked(state, model, neverExpire, companyId = undefined) {
  const id = typeof model === 'string' ? model : (model && model.id);
  return isUnlocked(state, 'vehicle', id, companyId, { neverExpire });
}

/**
 * Whether a rail track type (and optional electrification) is unlocked (registry `rail:<id>`;
 * electrified variants also need the electric rail entry for the track).
 *
 * @param {object} state game state
 * @param {number} railTypeId 0 = rail, 1 = electric, 2 = monorail, 3 = maglev
 * @param {boolean} [electric=false] true when requesting electrified rail / catenary
 * @returns {boolean}
 */
export function isTrackTypeUnlocked(state, railTypeId, electric = false, companyId = undefined) {
  const id = railTypeId | 0;
  if (!RAIL_TYPES[id] && id !== 1) return false;
  if (electric !== true) return isUnlocked(state, 'rail', id, companyId);
  const elecId = id === 2 || id === 3 ? id : 1;
  return isUnlocked(state, 'rail', id, companyId) && researchUnlocked(state, 'rail', elecId, companyId);
}

/**
 * Whether a road type is unlocked (registry `road:<id>`, tech only: roads never had calendar gates).
 * Accepts `road_<id>` keys. Gates avenue/boulevard/highway in Ages and techTreeGating.
 *
 * @param {object} state game state
 * @param {string} roadTypeId 'street' | 'oneway' | 'avenue' | 'boulevard' | 'highway' (or 'road_' prefixed)
 * @returns {boolean}
 */
export function isRoadTypeUnlocked(state, roadTypeId, companyId = undefined) {
  if (typeof roadTypeId !== 'string') return true;
  const id = roadTypeId.startsWith('road_') ? roadTypeId.slice(5) : roadTypeId;
  return researchUnlocked(state, 'road', id, companyId);
}

/**
 * Whether a bridge type is unlocked (registry `bridge:<id>`). Ages: Age tech;
 * otherwise calendar year (`introYear`, 0 = always).
 *
 * @param {object} state game state
 * @param {string|object} bridgeType bridge type object or id
 * @returns {boolean}
 */
export function isBridgeTypeUnlocked(state, bridgeType, companyId = undefined) {
  const bt = typeof bridgeType === 'string' ? lookupBridgeType(bridgeType) : bridgeType;
  if (!bt) return false;
  return isUnlocked(state, 'bridge', bt.id, companyId);
}

/**
 * Tech-aware counterpart to `autoBridgeType(year, len)`: picks the fastest unlocked bridge type
 * whose span limits fit `len` tiles (heads included).
 *
 * @param {object} state game state
 * @param {number} len span length including both heads
 * @returns {object|null}
 */
export function autoBridgeTypeForState(state, len, companyId = undefined) {
  if (!isTechDrivenAges(state)) {
    const year = state && state.date ? state.date.year : 0;
    // Era-aware: use the player faction's eraIndex when present; otherwise autoBridgeType derives it from the year.
    const fs = Array.isArray(state?.civFactions) ? state.civFactions : [];
    const pf = fs.find((f) => f && f.isPlayer) || fs.find((f) => f && f.id === 0) || fs[0];
    const eraIndex = Number.isFinite(Number(pf?.eraIndex)) && pf?.eraIndex != null ? Number(pf.eraIndex) : undefined;
    return autoBridgeType(year, len, eraIndex);
  }
  // T45: pre-industrial years prefer the era signature (masonry stone arch) when it is unlocked and spans
  const yr = state && state.date ? state.date.year : NaN;
  if (Number.isFinite(yr) && yr < 1800) {
    const pick = eraPreferredBridgeType(eraIndexForYear(yr), len, yr);
    if (pick && isBridgeTypeUnlocked(state, pick, companyId)) return pick;
  }
  let best = null;
  for (let i = 0; i < BRIDGE_TYPES.length; i++) {
    const t = BRIDGE_TYPES[i];
    if (!isBridgeTypeUnlocked(state, t, companyId)) continue;
    const [lo, hi] = bridgeSpanLimits(t);
    if (len >= lo && len <= hi && (!best || t.speed > best.speed)) best = t;
  }
  return best;
}

/**
 * Whether an airport type is unlocked (registry `airport:<id>`).
 * Ages / techTreeGating: the airport's tech; otherwise calendar `introYear`.
 *
 * @param {object} state game state
 * @param {string|object} airportTypeId airport type id or spec object
 * @returns {boolean}
 */
export function isAirportTypeUnlocked(state, airportTypeId, companyId = undefined) {
  const id = typeof airportTypeId === 'string'
    ? airportTypeId
    : (airportTypeId && typeof airportTypeId.id === 'string' ? airportTypeId.id : DEFAULT_AIRPORT_TYPE);
  if (!AIRPORT_TYPES[id]) return false;
  return isUnlocked(state, 'airport', id, companyId);
}

/**
 * Compute staffing ratio (0..1) for a research building in strict/Republic research mode.
 */
function researchStaffingRatio(state, b) {
  if (typeof b.staffingRatio === 'number' && Number.isFinite(b.staffingRatio)) {
    return clamp01(b.staffingRatio);
  }
  if (typeof b.staffed === 'number' && typeof b.jobs === 'number' && b.jobs > 0) {
    return clamp01(b.staffed / b.jobs);
  }
  const byB = state.workforce && state.workforce.byBuilding;
  if (byB && Object.prototype.hasOwnProperty.call(byB, b.id)) {
    const rec = byB[b.id];
    if (rec && rec.jobs > 0) return clamp01(rec.staffed / rec.jobs);
  }
  if (workforceEnabled(state)) {
    return clamp01(staffingRatio(state, b.id));
  }
  return 1;
}

/**
 * Compute power operational ratio (0..1) for a research building in strict/Republic research mode.
 */
function researchPowerRatio(state, b) {
  if (typeof b.powerRatio === 'number' && Number.isFinite(b.powerRatio)) {
    return clamp01(b.powerRatio);
  }
  if (typeof b.powered === 'boolean') {
    return b.powered ? 1 : 0;
  }
  const byB = state.powerGrid && state.powerGrid.byBuilding;
  if (byB && Object.prototype.hasOwnProperty.call(byB, b.id)) {
    return clamp01(byB[b.id]);
  }
  if (!powerGridEnabled(state)) return 1;

  const o = originOf(b);
  if (!o) return 0;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  let bestSub = null;
  let bestDist = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const node = buildings[i];
    if (!node || node.stage !== 3) continue;
    const spec = POWER_BUILDING_BY_ID[node.buildingId];
    if (!spec || spec.powerNode !== 'substation') continue;
    const no = originOf(node);
    if (!no) continue;
    const rad = Number.isFinite(spec.powerServiceRadius) && spec.powerServiceRadius >= 0
      ? spec.powerServiceRadius
      : SUBSTATION_RADIUS;
    const d = Math.abs(no.x - o.x) + Math.abs(no.y - o.y);
    if (d <= rad && (d < bestDist || (d === bestDist && bestSub && node.id < bestSub.id))) {
      bestSub = node;
      bestDist = d;
    }
  }
  if (!bestSub) return 0;
  const nets = state.powerGrid && Array.isArray(state.powerGrid.networks) ? state.powerGrid.networks : null;
  if (!nets) return 0;
  for (let i = 0; i < nets.length; i++) {
    const net = nets[i];
    if (net && Array.isArray(net.nodes) && net.nodes.includes(bestSub.id)) {
      return clamp01(net.ratio);
    }
  }
  return 0;
}

/**
 * Compute water operational ratio (0..1) for a research building in strict/Republic research mode.
 */
function researchWaterRatio(state, b) {
  if (typeof b.waterRatio === 'number' && Number.isFinite(b.waterRatio)) {
    return clamp01(b.waterRatio);
  }
  if (typeof b.watered === 'boolean') {
    return b.watered ? 1 : 0;
  }
  const byB = state.waterNetwork && state.waterNetwork.byBuilding;
  if (byB && Object.prototype.hasOwnProperty.call(byB, b.id)) {
    return clamp01(byB[b.id]);
  }
  if (!waterEnabled(state)) return 1;

  const o = originOf(b);
  if (!o) return 0;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  let bestTower = null;
  let bestDist = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const node = buildings[i];
    if (!node || node.stage !== 3) continue;
    const spec = WATER_BUILDING_BY_ID[node.buildingId];
    if (!spec || spec.waterNode !== 'tower') continue;
    const no = originOf(node);
    if (!no) continue;
    const rad = Number.isFinite(spec.waterServiceRadius) && spec.waterServiceRadius >= 0
      ? spec.waterServiceRadius
      : WATER_TOWER_RADIUS;
    const d = Math.abs(no.x - o.x) + Math.abs(no.y - o.y);
    if (d <= rad && (d < bestDist || (d === bestDist && bestTower && node.id < bestTower.id))) {
      bestTower = node;
      bestDist = d;
    }
  }
  if (!bestTower) return 0;
  const nets = state.waterNetwork && Array.isArray(state.waterNetwork.networks) ? state.waterNetwork.networks : null;
  if (!nets) return 0;
  for (let i = 0; i < nets.length; i++) {
    const net = nets[i];
    if (net && Array.isArray(net.nodes) && net.nodes.includes(bestTower.id)) {
      return clamp01(net.ratio);
    }
  }
  return 0;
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
function makeDefaultResearch() {
  return {
    points: 0,
    totalEarned: 0,
    unlocked: [],
    activeTechId: null,
    dailyRp: 0,
    educationLevel: 0,
  };
}

function normalizeResearchRecord(r) {
  if (typeof r.points !== 'number' || !Number.isFinite(r.points)) r.points = 0;
  if (typeof r.totalEarned !== 'number' || !Number.isFinite(r.totalEarned)) r.totalEarned = 0;
  if (!Array.isArray(r.unlocked)) r.unlocked = [];
  if (typeof r.activeTechId !== 'string') r.activeTechId = null;
  if (typeof r.dailyRp !== 'number' || !Number.isFinite(r.dailyRp)) r.dailyRp = 0;
  if (typeof r.educationLevel !== 'number' || !Number.isFinite(r.educationLevel)) r.educationLevel = 0;
  return r;
}

export function ensureResearchState(state, companyId = undefined) {
  if (!state) return null;
  const cid = companyId !== undefined ? companyId : (state.activeCompanyId ?? null);
  if (cid == null) {
    if (!state.research || typeof state.research !== 'object') {
      state.research = makeDefaultResearch();
      return state.research;
    }
    return normalizeResearchRecord(state.research);
  }
  const comp = companyById(state, cid);
  if (!comp) return null;
  if (!comp.research || typeof comp.research !== 'object') {
    comp.research = makeDefaultResearch();
    return comp.research;
  }
  return normalizeResearchRecord(comp.research);
}

/**
 * Check whether `techId` can currently be researched (exists, not yet unlocked,
 * and every prerequisite in `requires` is unlocked). Does not mutate `state`.
 *
 * @param {object} state game state
 * @param {string} techId technology id
 * @param {number|null} [companyId]
 * @returns {boolean}
 */
export function canResearchTech(state, techId, companyId = undefined) {
  const tech = TECH_BY_ID[techId];
  if (!tech) return false;
  if (isTechUnlocked(state, techId, companyId)) return false;
  for (let i = 0; i < tech.requires.length; i++) {
    if (!isTechUnlocked(state, tech.requires[i], companyId)) return false;
  }
  return true;
}

/**
 * Select a technology as the active research target after verifying prerequisites.
 * Passing `null` clears `activeTechId`.
 *
 * @param {object} state game state
 * @param {string|null} techId technology id or null to clear
 * @param {number|null} [companyId]
 * @returns {{ok: boolean, error?: string, activeTechId: string|null, tech?: object|null}}
 */
export function selectResearch(state, techId, companyId = undefined) {
  const r = ensureResearchState(state, companyId);
  if (!r) return { ok: false, error: 'Missing game state', activeTechId: null, tech: null };

  if (techId === null || techId === '') {
    r.activeTechId = null;
    return { ok: true, activeTechId: null, tech: null };
  }

  const tech = TECH_BY_ID[techId];
  if (!tech) {
    return { ok: false, error: 'Unknown technology', activeTechId: r.activeTechId, tech: null };
  }
  if (isTechUnlocked(state, techId, companyId)) {
    return { ok: false, error: 'Technology already unlocked', activeTechId: r.activeTechId, tech };
  }
  if (!canResearchTech(state, techId, companyId)) {
    return { ok: false, error: 'Prerequisites not met', activeTechId: r.activeTechId, tech };
  }

  r.activeTechId = techId;
  return { ok: true, activeTechId: techId, tech };
}

/**
 * Unlock a technology immediately if `opts.free` is true, or if prerequisites are met
 * and `research.points >= tech.cost` (deducting `tech.cost`).
 * Clears `activeTechId` if it matches `techId`.
 *
 * @param {object} state game state
 * @param {string} techId technology id
 * @param {{free?: boolean, owner?: number|null}} [opts={}]
 * @param {number|null} [companyId]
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
export function unlockTech(state, techId, opts = {}, companyId = undefined) {
  const cid = companyId !== undefined ? companyId : (opts && opts.owner !== undefined ? opts.owner : undefined);
  const r = ensureResearchState(state, cid);
  const tech = TECH_BY_ID[techId] || null;
  if (!r) {
    return { ok: false, error: 'Missing game state', unlocked: false, techId, tech, cost: 0, remainingPoints: 0 };
  }
  if (!tech) {
    return { ok: false, error: 'Unknown technology', unlocked: false, techId, tech: null, cost: 0, remainingPoints: r.points };
  }
  if (isTechUnlocked(state, techId, cid)) {
    return { ok: false, error: 'Technology already unlocked', unlocked: false, techId, tech, cost: 0, remainingPoints: r.points };
  }

  const free = !!(opts && opts.free);
  if (!free) {
    if (!canResearchTech(state, techId, cid)) {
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
 * All factors start at `1.0`; `pollutionMult` and `noiseMult` are clamped to `>= 0.25`.
 * Does not mutate `state`.
 *
 * @param {object} state game state
 * @param {number|null} [companyId]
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
export function getTechBonuses(state, companyId = undefined) {
  const bonuses = {
    miningMult: 1.0,
    factoryMult: 1.0,
    farmMult: 1.0,
    rpMult: 1.0,
    pollutionMult: 1.0,
    noiseMult: 1.0,
    trafficMult: 1.0,
    buildSpeedMult: 1.0,
    workerReqMult: 1.0,
    runningCostMult: 1.0,
  };

  const target = getResearchTarget(state, companyId);
  const unlocked = target && Array.isArray(target.unlocked)
    ? target.unlocked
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
    if (typeof eff.workerReqMult === 'number') bonuses.workerReqMult += eff.workerReqMult;
    if (typeof eff.runningCostMult === 'number') bonuses.runningCostMult += eff.runningCostMult;
  }

  bonuses.miningMult = round4(bonuses.miningMult);
  bonuses.factoryMult = round4(bonuses.factoryMult);
  bonuses.farmMult = round4(bonuses.farmMult);
  bonuses.rpMult = round4(bonuses.rpMult);
  bonuses.pollutionMult = Math.max(MIN_ENV_MULT, round4(bonuses.pollutionMult));
  bonuses.noiseMult = Math.max(MIN_ENV_MULT, round4(bonuses.noiseMult));
  bonuses.trafficMult = round4(bonuses.trafficMult);
  bonuses.buildSpeedMult = round4(bonuses.buildSpeedMult);
  bonuses.workerReqMult = Math.max(MIN_WORKER_REQ_MULT, round4(bonuses.workerReqMult));
  bonuses.runningCostMult = Math.max(MIN_RUNNING_COST_MULT, round4(bonuses.runningCostMult));

  return bonuses;
}

/**
 * Deterministic daily research tick, executing when `state.tick % RESEARCH_CYCLE_TICKS === 0`.
 * Tallies completed (`stage === 3`) education/research buildings in `state.cityBuildings`
 * plus a `+1 RP/day` bootstrap yield if any town exists (suppressed in strict/Republic mode
 * when research buildings exist so unpowered/unstaffed facilities pause research cleanly),
 * applies `rpMult`, updates `educationLevel` (0..100), accumulates `points` & `totalEarned`,
 * and auto-unlocks `activeTechId` once `points >= tech.cost`.
 *
 * @param {object} state game state
 * @returns {{
 *   ticked: boolean,
 *   dailyRp: number,
 *   educationLevel: number,
 *   points: number,
 *   totalEarned: number,
 *   unlockedTechId: string|null,
 *   paused: boolean,
 *   pauseReason: string|null
 * }}
 */
export function tickResearch(state) {
  if (!state) {
    return {
      ticked: false,
      dailyRp: 0,
      educationLevel: 0,
      points: 0,
      totalEarned: 0,
      unlockedTechId: null,
      paused: false,
      pauseReason: null,
      companyUnlocks: [],
    };
  }

  const tick = typeof state.tick === 'number' ? state.tick : 0;
  if (tick % RESEARCH_CYCLE_TICKS !== 0) {
    const cur = state.research;
    const reason = cur && typeof cur.pauseReason === 'string' ? cur.pauseReason : null;
    return {
      ticked: false,
      dailyRp: cur ? cur.dailyRp : 0,
      educationLevel: cur ? cur.educationLevel : 0,
      points: cur ? cur.points : 0,
      totalEarned: cur ? cur.totalEarned : 0,
      unlockedTechId: null,
      paused: !!reason,
      pauseReason: reason,
      companyUnlocks: [],
    };
  }

  const hostRes = tickResearchForCompany(state, null);
  const companyUnlocks = [];
  const rivals = Array.isArray(state.rivals) ? state.rivals : [];
  const techGatingActive = !!(getSetting(state, 'techTreeGating') || isTechDrivenAges(state));
  for (let i = 0; i < rivals.length; i++) {
    const rv = rivals[i];
    if (!rv || rv.bankrupt) continue;
    if (rv.isHuman === true) {
      const prevAge = getCurrentTechAge(state, rv.id);
      const rvRes = tickResearchForCompany(state, rv.id);
      if (rvRes && rvRes.unlockedTechId) {
        const nextAge = getCurrentTechAge(state, rv.id);
        companyUnlocks.push({
          companyId: rv.id,
          techId: rvRes.unlockedTechId,
          prevAge,
          nextAge,
        });
      }
    } else if (techGatingActive) {
      const prevAge = getCurrentTechAge(state, rv.id);
      const rState = ensureResearchState(state, rv.id);
      if (rState && (!rState.activeTechId || !canResearchTech(state, rState.activeTechId, rv.id))) {
        const nextTech = pickNextAiTech(state, rv.id);
        if (nextTech) rState.activeTechId = nextTech.id;
      }
      const rvRes = tickResearchForCompany(state, rv.id);
      if (rvRes && rvRes.unlockedTechId) {
        const nextAge = getCurrentTechAge(state, rv.id);
        companyUnlocks.push({
          companyId: rv.id,
          techId: rvRes.unlockedTechId,
          prevAge,
          nextAge,
        });
        if (rState) {
          const afterNext = pickNextAiTech(state, rv.id);
          if (afterNext) rState.activeTechId = afterNext.id;
        }
      }
    }
  }
  return { ...hostRes, companyUnlocks };
}

/** Deterministically select the next available technology for an AI rival (lowest tier, lowest cost, catalog order). */
function pickNextAiTech(state, companyId) {
  let best = null;
  for (let i = 0; i < TECH_TREE.length; i++) {
    const t = TECH_TREE[i];
    if (!canResearchTech(state, t.id, companyId)) continue;
    if (!best || t.tier < best.tier || (t.tier === best.tier && t.cost < best.cost)) {
      best = t;
    }
  }
  return best;
}

function tickResearchForCompany(state, companyId) {
  const r = ensureResearchState(state, companyId);
  if (!r) {
    return {
      ticked: false,
      dailyRp: 0,
      educationLevel: 0,
      points: 0,
      totalEarned: 0,
      unlockedTechId: null,
      paused: false,
      pauseReason: null,
    };
  }
  const strictResearch = !!(getSetting(state, 'techTreeGating') || getSetting(state, 'republicMode'));
  let baseRp = 0;
  let eduPoints = 0;
  let researchBuildingCount = 0;
  let activeResearchBuildings = 0;
  let unpoweredCount = 0;
  let unstaffedCount = 0;
  let unwateredCount = 0;

  if (Array.isArray(state.cityBuildings)) {
    for (let i = 0; i < state.cityBuildings.length; i++) {
      const b = state.cityBuildings[i];
      if (!b || b.stage !== 3) continue;
      if ((b.ownerId ?? null) !== companyId) continue;
      const spec = RESEARCH_BUILDING_YIELDS[b.buildingId];
      if (!spec) continue;
      researchBuildingCount++;

      if (strictResearch) {
        const sr = researchStaffingRatio(state, b);
        const pr = researchPowerRatio(state, b);
        const wr = researchWaterRatio(state, b);
        const op = round4(sr * pr * wr);
        if (pr <= 0) unpoweredCount++;
        if (sr <= 0) unstaffedCount++;
        if (wr <= 0) unwateredCount++;
        if (op > 0) activeResearchBuildings++;
        baseRp += spec.rpPerDay * op;
        eduPoints += spec.eduPoints * op;
      } else {
        activeResearchBuildings++;
        baseRp += spec.rpPerDay;
        eduPoints += spec.eduPoints;
      }
    }
  }

  // Bootstrap +1 RP/day whenever at least one town exists so players can unlock Tier 1
  // and placing an unpowered/dry/unstaffed school never traps research below the 1.0 RP/day floor.
  if (Array.isArray(state.towns) && state.towns.length > 0) {
    baseRp += 1;
  }

  let pauseReason = null;
  if (strictResearch && researchBuildingCount > 0 && activeResearchBuildings === 0) {
    const causes = [];
    if (unpoweredCount > 0) causes.push('unpowered');
    if (unstaffedCount > 0) causes.push('unstaffed');
    if (unwateredCount > 0) causes.push('no water');
    pauseReason = causes.length > 0
      ? `Research facilities offline (baseline 1 RP/day only): ${causes.join(', ')}`
      : 'Research facilities offline (baseline 1 RP/day only)';
  }

  const bonuses = getTechBonuses(state, companyId);
  const dailyRp = round2(baseRp * bonuses.rpMult);
  const educationLevel = Math.min(100, Math.max(0, Math.round(eduPoints)));

  r.dailyRp = dailyRp;
  r.educationLevel = educationLevel;
  r.points = round2(r.points + dailyRp);
  r.totalEarned = round2(r.totalEarned + dailyRp);
  if (strictResearch) {
    if (pauseReason) r.pauseReason = pauseReason;
    else delete r.pauseReason;
  }

  let unlockedTechId = null;
  if (r.activeTechId) {
    const activeTech = TECH_BY_ID[r.activeTechId];
    if (activeTech && canResearchTech(state, r.activeTechId, companyId) && r.points >= activeTech.cost) {
      const res = unlockTech(state, r.activeTechId, {}, companyId);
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
    paused: !!pauseReason,
    pauseReason,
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
 *   pauseReason: string|null,
 *   unlocked: string[],
 *   unlockedCount: number,
 *   totalCount: number,
 *   bonuses: ReturnType<typeof getTechBonuses>,
 *   techs: Array<object>
 * }}
 */
export function getResearchSnapshot(state, companyId = undefined) {
  const r = getResearchTarget(state, companyId);
  const points = r && typeof r.points === 'number' ? r.points : 0;
  const totalEarned = r && typeof r.totalEarned === 'number' ? r.totalEarned : 0;
  const dailyRp = r && typeof r.dailyRp === 'number' ? r.dailyRp : 0;
  const educationLevel = r && typeof r.educationLevel === 'number' ? r.educationLevel : 0;
  const activeTechId = r && typeof r.activeTechId === 'string' ? r.activeTechId : null;
  const pauseReason = r && typeof r.pauseReason === 'string' ? r.pauseReason : null;
  const unlocked = r && Array.isArray(r.unlocked) ? r.unlocked.slice() : [];
  const unlockedSet = new Set(unlocked);
  const bonuses = getTechBonuses(state, companyId);
  const age = getCurrentTechAge(state, companyId);
  const nextAge = TECH_AGES[age.index + 1] || null;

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
      unlocksTransport: Array.isArray(t.unlocksTransport) ? t.unlocksTransport.slice() : [],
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
    pauseReason,
    unlocked,
    unlockedCount: unlocked.length,
    totalCount: TECH_TREE.length,
    age,
    nextAge,
    bonuses,
    techs,
  };
}

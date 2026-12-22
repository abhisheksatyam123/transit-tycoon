/**
 * Pure leaf module of shared city/simulation constants and read-only state getters.
 *
 * Extracted to eliminate circular imports across the city-services, workforce, utilities,
 * population, supply-chain, and tech-tree simulation subsystems while preserving every
 * original module's public exports (via re-exports) and deterministic simulation behavior.
 *
 * Import rule: depends ONLY on `../../config/*`, `../core/settings.js`, and `../progression/researchState.js`.
 * Never mutates `state`, zero DOM, zero Math.random.
 */
import { TECH_BY_ID, TECH_AGES } from '../../config/progression/techTree.js';
import { BUILDING_RECIPES } from '../../config/industry/supplyChain.js';
import { getSetting } from '../core/settings.js';
import { getResearchTarget } from '../progression/researchState.js';

/** Fraction of residents who are working-age workers (also re-exported by `cityDemand.js`). */
export const WORKER_SHARE = 0.6;

/** Skilled share a recipe tier requires (tier 1 / civic / power: none; re-exported by `population.js`). */
export const SKILLED_SHARE_BY_TIER = Object.freeze({ 1: 0, 2: 0.3, 3: 0.5 });

const MIN_ENV_MULT = 0.25;
const MIN_WORKER_REQ_MULT = 0.35;
const MIN_RUNNING_COST_MULT = 0.60;

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(1, n));
}

/** True when the workforce model is enabled for this state. */
export function workforceEnabled(state) {
  return !!getSetting(state, 'workforce');
}

/**
 * Staffed ratio (0..1) of a city building from the latest monthly workforce pass.
 * Returns `1` when the workforce setting is off or the building has no job record.
 */
export function staffingRatio(state, buildingId) {
  if (!workforceEnabled(state)) return 1;
  const rec = state.workforce && state.workforce.byBuilding ? state.workforce.byBuilding[buildingId] : undefined;
  if (!rec || !(rec.jobs > 0)) return 1;
  return Math.min(1, Math.max(0, rec.staffed / rec.jobs));
}

/** True when the power grid is enabled for this state. */
export function powerGridEnabled(state) {
  return !!getSetting(state, 'powerGrid');
}

/**
 * Power ratio (0..1) of a city building from the latest power grid pass.
 * Returns `1` when the power grid setting is off or the building is not wired.
 */
export function powerRatio(state, buildingId) {
  if (!powerGridEnabled(state)) return 1;
  const pg = state && state.powerGrid;
  if (!pg || !pg.byBuilding || !Object.prototype.hasOwnProperty.call(pg.byBuilding, buildingId)) return 1;
  return clamp01(pg.byBuilding[buildingId]);
}

/** True when the water network is enabled for this state. */
export function waterEnabled(state) {
  return !!getSetting(state, 'waterNetwork');
}

/** True when Workers & Resources style physical per-building storage is enabled. */
export function physicalResourcesEnabled(state) {
  return !!getSetting(state, 'physicalResources');
}

/** True when population dynamics are enabled for this state. */
export function populationDynamicsEnabled(state) {
  return !!getSetting(state, 'populationDynamics');
}

/**
 * Share of the jobs of a building that must be filled by skilled workers.
 * Accepts a catalogue definition (`{ id }`) or a placed record (`{ buildingId }`).
 */
export function requiredSkilledShare(defOrRecord) {
  if (!defOrRecord) return 0;
  const id = defOrRecord.buildingId || defOrRecord.id;
  const recipe = id ? BUILDING_RECIPES[id] : null;
  if (!recipe || recipe.sector === 'power') return 0;
  return SKILLED_SHARE_BY_TIER[recipe.tier] || 0;
}

/** Cohort record of one source from `state.population` (`b<id>` / `t<id>`), or null. */
export function populationRecordFor(state, sourceKey) {
  const p = state && state.population;
  if (!p || !sourceKey) return null;
  const table = sourceKey[0] === 't' ? p.byTown : p.byBuilding;
  return table && table[sourceKey] ? table[sourceKey] : null;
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

/**
 * Aggregate cumulative technology multipliers for `companyId` (or active company) from unlocked techs.
 * Pure read: never mutates `state`.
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

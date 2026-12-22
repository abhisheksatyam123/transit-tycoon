/**
 * Singularity campaign — the monthly economy/research/AI loop for the 10,000-year mode.
 *
 * Pure, deterministic simulation module (no DOM, no Math.random). State lives on
 * `state.history10k.campaign`. See js/config/progression/singularityCampaign.js for the loop overview.
 */
import {
  WORKFORCE_SHARE,
  WORKERS_PER_FARM_TILE,
  WEALTH_PER_WORKER_MONTH,
  RP_PER_SCHOLAR_MONTH,
  SCHOLAR_SHARE_BY_ERA,
  TECH_AUTOMATION,
  MAX_AUTOMATION,
  DATA_CENTER,
  AI_STAGES,
  SELF_IMPROVEMENT_RATE,
  SINGULARITY_CAPABILITY,
} from '../../config/progression/singularityCampaign.js';
import { HISTORY_10K_ERAS } from '../../config/progression/history10k.js';
import { ensureHistoryTechState, getHistoryTechBonuses } from './history10kProgression.js';
import { addFunds, getFunds } from '../company/companyFunds.js';

function round2(n) {
  return Math.round(n * 100) / 100;
}

/** Lazily create `state.history10k.campaign`. Returns null when history mode is off. */
export function ensureCampaignState(state) {
  const h10 = ensureHistoryTechState(state);
  if (!h10) return null;
  if (!h10.campaign) {
    h10.campaign = {
      population: 0,
      workers: 0,
      farmWorkers: 0,
      scholars: 0,
      automation: 0,
      wealthPerMonth: 0,
      researchPerMonth: 0,
      dataCenters: 0,
      computePerMonth: 0,
      trainingCompute: 0, // compute accumulated towards the next AI stage
      aiStageIndex: -1, // highest completed AI stage (-1 = none)
      aiCapability: 0, // grows after the last stage; Singularity at SINGULARITY_CAPABILITY
      singularityAchieved: false,
      singularityYear: null,
    };
  }
  return h10.campaign;
}

function eraIndexOf(h10) {
  const era = HISTORY_10K_ERAS.find((e) => e.id === h10.eraId);
  return era ? era.index : 0;
}

function hasTech(h10, id) {
  return Array.isArray(h10.unlockedTechs) && h10.unlockedTechs.includes(id);
}

/** Fraction of labour replaced by machines, from unlocked technologies. */
export function automationLevel(state) {
  const h10 = state && state.history10k;
  if (!h10 || !Array.isArray(h10.unlockedTechs)) return 0;
  let a = 0;
  for (const id of h10.unlockedTechs) a += TECH_AUTOMATION[id] || 0;
  return Math.min(MAX_AUTOMATION, round2(a));
}

/** Research multiplier from completed AI stages (1 = no AI). Recursive AI scales with capability. */
export function aiResearchMultiplier(campaign) {
  if (!campaign || campaign.aiStageIndex < 0) return 1;
  let mult = 1;
  for (let i = 0; i <= campaign.aiStageIndex; i++) mult += AI_STAGES[i].researchMult;
  if (campaign.aiCapability > 0) mult *= 1 + campaign.aiCapability / 100;
  return mult;
}

/** Build a data centre (needs the Semiconductors tech and funds). */
export function buildDataCenter(state) {
  const c = ensureCampaignState(state);
  if (!c) return { ok: false, error: 'Singularity campaign is not active' };
  const h10 = state.history10k;
  if (!hasTech(h10, DATA_CENTER.requiresTech)) {
    return { ok: false, error: 'Research Semiconductors & Computing first' };
  }
  if (getFunds(state.company) < DATA_CENTER.cost) {
    return { ok: false, error: 'Insufficient wealth: need $' + DATA_CENTER.cost };
  }
  addFunds(state.company, -DATA_CENTER.cost);
  c.dataCenters += 1;
  c.computePerMonth = c.dataCenters * DATA_CENTER.computePerMonth;
  return { ok: true, dataCenters: c.dataCenters };
}

/** The next AI stage, or null when all are complete. */
export function nextAiStage(campaign) {
  if (!campaign) return null;
  return AI_STAGES[campaign.aiStageIndex + 1] || null;
}

/**
 * Advance the campaign by one month. Returns a summary with any events
 * (`aiStage`, `singularity`) so the caller can notify the player.
 */
export function tickSingularityCampaignMonthly(state) {
  const c = ensureCampaignState(state);
  if (!c) return null;
  const h10 = state.history10k;
  const events = [];

  // 1. Population -> workforce. Farms need labour; machines reduce that need.
  let population = 0;
  for (const t of state.towns || []) population += t.population || 0;
  const automation = automationLevel(state);
  const workers = Math.floor(population * WORKFORCE_SHARE);
  const farmDemand = Math.ceil((h10.farmTiles || 0) * WORKERS_PER_FARM_TILE * (1 - automation));
  const farmWorkers = Math.min(workers, farmDemand);
  const freeWorkers = workers - farmWorkers;
  const share = SCHOLAR_SHARE_BY_ERA[eraIndexOf(h10)] ?? SCHOLAR_SHARE_BY_ERA[0];
  const scholars = Math.floor(freeWorkers * share);
  const producers = freeWorkers - scholars;

  // 2. Economy: producers (crafts, trade, industry) generate wealth; machines multiply output.
  const bonuses = getHistoryTechBonuses(state);
  const wealth = Math.round(producers * WEALTH_PER_WORKER_MONTH * bonuses.factoryMult * (1 + automation));

  // 3. Compute & AI training.
  const upkeep = c.dataCenters * DATA_CENTER.upkeepPerMonth;
  addFunds(state.company, wealth - upkeep);
  c.computePerMonth = c.dataCenters * DATA_CENTER.computePerMonth;
  const stage = nextAiStage(c);
  if (stage && c.computePerMonth > 0 && hasTech(h10, stage.requiresTech)) {
    c.trainingCompute += c.computePerMonth;
    if (c.trainingCompute >= stage.trainingCompute) {
      c.trainingCompute -= stage.trainingCompute;
      c.aiStageIndex += 1;
      events.push({ type: 'aiStage', stage });
    }
  } else if (!stage && !c.singularityAchieved) {
    // Recursive self-improvement: the AI's growth compounds on itself.
    c.aiCapability = round2(c.aiCapability * (1 + SELF_IMPROVEMENT_RATE) + c.computePerMonth);
    if (c.aiCapability >= SINGULARITY_CAPABILITY) {
      c.singularityAchieved = true;
      c.singularityYear = h10.historicalYear;
      h10.singularitySynthesized = true;
      events.push({ type: 'singularity' });
    }
  }

  // 4. Research: scholars (and, later, the AI) produce research points.
  const research = scholars * RP_PER_SCHOLAR_MONTH * bonuses.researchMult * aiResearchMultiplier(c);
  h10.researchPoints = round2((h10.researchPoints || 0) + research);

  Object.assign(c, {
    population,
    workers,
    farmWorkers,
    scholars,
    automation,
    wealthPerMonth: wealth - upkeep,
    researchPerMonth: round2(research),
  });
  return { ...c, events };
}

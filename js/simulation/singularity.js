/**
 * Factorio-to-Singularity Progression Engine.
 *
 * 100% pure deterministic simulation module: ZERO DOM, ZERO Math.random, ZERO circular imports.
 * Core loop:
 *   1. Manufacture products via mines + industries + trucks/buses/trains
 *   2. Sell products on the market to generate wealth (`sellProductForWealth`)
 *   3. Invest wealth into Research Points (`investWealthInResearch`)
 *   4. Contribute manufactured goods toward the active Singularity stage (`contributeSingularityGoods`)
 *   5. Unlock Stages I -> V (`advanceSingularityStage`) to Achieve Singularity!
 */
import {
  PRODUCT_MARKET_PRICES,
  SINGULARITY_STAGES,
  WEALTH_PER_BASE_RP,
} from '../config/singularity.js';
import { getSetting } from './settings.js';

/** True when Singularity progression mode is enabled. */
export function singularityEnabled(state) {
  return getSetting(state, 'singularityMode') === true;
}

/** Lazily initialize and return `state.singularity`. */
export function ensureSingularityState(state) {
  if (!state) return null;
  if (!state.singularity) {
    state.singularity = {
      stageIndex: 0,
      achieved: false,
      achievedYear: null,
      achievedMonth: null,
      totalSalesRevenue: 0,
      wealthInvested: 0,
      researchPoints: 0,
      researchBudgetRate: 0.25, // fraction of monthly surplus auto-invested if autoResearch is on
      autoResearch: false,
      productsSold: {},
      contributedGoods: {},
      unlockedStages: [],
    };
  }
  return state.singularity;
}

/** Compute cumulative unlocked Singularity industrial bonuses. */
export function getSingularityBonuses(state) {
  const sg = state && state.singularity;
  if (!sg || !Array.isArray(sg.unlockedStages) || !sg.unlockedStages.length) {
    return { factoryMult: 1, researchMult: 1, workerReqMult: 1 };
  }
  let factoryAdd = 0;
  let researchAdd = 0;
  let workerAdd = 0;
  for (const id of sg.unlockedStages) {
    const st = SINGULARITY_STAGES.find((s) => s.id === id);
    if (!st || !st.bonuses) continue;
    factoryAdd += st.bonuses.factoryMult || 0;
    researchAdd += st.bonuses.researchMult || 0;
    workerAdd += st.bonuses.workerReqMult || 0;
  }
  return {
    factoryMult: 1 + factoryAdd,
    researchMult: 1 + researchAdd,
    workerReqMult: Math.max(0.35, 1 + workerAdd),
  };
}

/** Current active Singularity stage definition, or null once Singularity is achieved. */
export function currentSingularityStage(state) {
  const sg = ensureSingularityState(state);
  if (!sg || sg.achieved) return null;
  return SINGULARITY_STAGES[sg.stageIndex] || null;
}

/**
 * Sell manufactured products on the market to generate wealth ($).
 * Credits `state.company.cash` and records cumulative sales.
 * @returns {{ok:boolean, revenue:number, unitPrice:number, error?:string}}
 */
export function sellProductForWealth(state, cargoId, units) {
  if (!state) return { ok: false, revenue: 0, unitPrice: 0, error: 'Invalid state' };
  const qty = Math.floor(Number(units) || 0);
  if (qty <= 0) return { ok: false, revenue: 0, unitPrice: 0, error: 'Quantity must be positive' };
  const basePrice = PRODUCT_MARKET_PRICES[cargoId];
  if (!basePrice) return { ok: false, revenue: 0, unitPrice: 0, error: `Unknown marketable product: ${cargoId}` };

  const sg = ensureSingularityState(state);
  const bonuses = getSingularityBonuses(state);
  // Subtle quality/tech margin premium as stages unlock (+5% per stage)
  const techPremium = 1 + sg.unlockedStages.length * 0.05;
  const unitPrice = Math.round(basePrice * techPremium);
  const revenue = qty * unitPrice;

  if (state.company && typeof state.company.cash === 'number') {
    state.company.cash += revenue;
  }
  sg.totalSalesRevenue += revenue;
  sg.productsSold[cargoId] = (sg.productsSold[cargoId] || 0) + qty;

  return { ok: true, revenue, unitPrice, factoryMult: bonuses.factoryMult };
}

/**
 * Invest company wealth ($) into Research Points (RP) to climb the Singularity ladder.
 * @returns {{ok:boolean, spent:number, rpGained:number, error?:string}}
 */
export function investWealthInResearch(state, amount) {
  if (!state) return { ok: false, spent: 0, rpGained: 0, error: 'Invalid state' };
  const spend = Math.floor(Number(amount) || 0);
  if (spend <= 0) return { ok: false, spent: 0, rpGained: 0, error: 'Investment must be positive' };
  if (state.company && typeof state.company.cash === 'number' && state.company.cash < spend) {
    return { ok: false, spent: 0, rpGained: 0, error: 'Insufficient wealth to fund research' };
  }

  const sg = ensureSingularityState(state);
  const bonuses = getSingularityBonuses(state);
  if (state.company && typeof state.company.cash === 'number') {
    state.company.cash -= spend;
  }
  const rpGained = (spend / WEALTH_PER_BASE_RP) * bonuses.researchMult;
  sg.wealthInvested += spend;
  sg.researchPoints += rpGained;

  return { ok: true, spent: spend, rpGained };
}

/**
 * Contribute manufactured goods directly toward the active Singularity stage's material bill.
 * @returns {{ok:boolean, contributed:number, totalForCargo:number, error?:string}}
 */
export function contributeSingularityGoods(state, cargoId, units) {
  if (!state) return { ok: false, contributed: 0, totalForCargo: 0, error: 'Invalid state' };
  const qty = Math.floor(Number(units) || 0);
  if (qty <= 0) return { ok: false, contributed: 0, totalForCargo: 0, error: 'Quantity must be positive' };
  const sg = ensureSingularityState(state);
  if (sg.achieved) return { ok: false, contributed: 0, totalForCargo: 0, error: 'Singularity already achieved' };

  sg.contributedGoods[cargoId] = (sg.contributedGoods[cargoId] || 0) + qty;
  return { ok: true, contributed: qty, totalForCargo: sg.contributedGoods[cargoId] };
}

/**
 * Check whether the active Singularity stage's requirements (RP, wealth, and goods) are all satisfied.
 */
export function canAdvanceSingularityStage(state) {
  const sg = ensureSingularityState(state);
  if (!sg || sg.achieved) return { ready: false, missing: ['Already achieved'] };
  const stage = SINGULARITY_STAGES[sg.stageIndex];
  if (!stage) return { ready: false, missing: ['No active stage'] };

  const missing = [];
  if (sg.researchPoints + 1e-6 < stage.rpCost) {
    missing.push(`RP: ${Math.floor(sg.researchPoints)}/${stage.rpCost}`);
  }
  if (sg.wealthInvested < stage.wealthCost) {
    missing.push(`R&D Wealth: $${sg.wealthInvested}/$${stage.wealthCost}`);
  }
  for (const [cargo, req] of Object.entries(stage.requiredGoods || {})) {
    const have = sg.contributedGoods[cargo] || 0;
    if (have < req) missing.push(`${cargo}: ${have}/${req}`);
  }
  return { ready: missing.length === 0, missing, stage };
}

/**
 * Advance to the next Singularity stage if requirements are met.
 * Completing Stage V sets `state.singularity.achieved = true` (Victory!).
 */
export function advanceSingularityStage(state) {
  const check = canAdvanceSingularityStage(state);
  if (!check.ready) {
    return { ok: false, achieved: false, missing: check.missing, error: `Requirements not met: ${check.missing.join(', ')}` };
  }
  const sg = ensureSingularityState(state);
  const stage = check.stage;

  // Consume stage goods (keep cumulative wealthInvested / researchPoints as lifetime counters or deduct RP)
  for (const [cargo, req] of Object.entries(stage.requiredGoods || {})) {
    sg.contributedGoods[cargo] = Math.max(0, (sg.contributedGoods[cargo] || 0) - req);
  }
  sg.unlockedStages.push(stage.id);
  sg.stageIndex++;

  if (sg.stageIndex >= SINGULARITY_STAGES.length) {
    sg.achieved = true;
    sg.achievedYear = state.date?.year ?? null;
    sg.achievedMonth = state.date?.month ?? null;
  }

  return {
    ok: true,
    unlockedStage: stage.id,
    stageName: stage.name,
    achieved: sg.achieved,
    bonuses: getSingularityBonuses(state),
  };
}

/**
 * Read-only summary snapshot for UI dashboards, HUD badges, and telemetry.
 */
export function getSingularitySummary(state) {
  const sg = ensureSingularityState(state);
  const totalStages = SINGULARITY_STAGES.length;
  const stage = currentSingularityStage(state);
  const check = stage ? canAdvanceSingularityStage(state) : { ready: false, missing: [] };
  const overallPct = sg.achieved
    ? 100
    : Math.round(((sg.stageIndex + (stage ? Math.min(1, sg.researchPoints / Math.max(1, stage.rpCost)) * 0.9 : 0)) / totalStages) * 100);

  return {
    achieved: sg.achieved,
    achievedYear: sg.achievedYear,
    stageIndex: sg.stageIndex,
    totalStages,
    stage,
    readyToAdvance: check.ready,
    missing: check.missing,
    overallPct: Math.max(0, Math.min(100, overallPct)),
    researchPoints: Math.floor(sg.researchPoints),
    wealthInvested: sg.wealthInvested,
    totalSalesRevenue: sg.totalSalesRevenue,
    contributedGoods: { ...sg.contributedGoods },
    productsSold: { ...sg.productsSold },
    unlockedStages: [...sg.unlockedStages],
    bonuses: getSingularityBonuses(state),
  };
}

/**
 * Deterministic raw-material supply chain & tiered production engine.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * `state.supplyChain` is initialized lazily via `ensureSupplyChain(state)` only when needed,
 * keeping baseline world-hashes of untouched games completely unchanged.
 */
import { BUILDING_RECIPES, SUPPLY_RESOURCE_BY_ID } from '../config/supplyChain.js';
import { getCityEventMultipliers } from './cityEvents.js';

/** Number of simulation ticks between production cycles (1 game day = 24 ticks). */
export const SUPPLY_CYCLE_TICKS = 24;

/** Maximum stockpile quantity held for any single resource. */
export const MAX_STOCKPILE = 500;

/** Construction speed multiplier when optional steel/concrete materials are consumed. */
export const MATERIAL_SPEED_MULTIPLIER = 1.35;

/**
 * Lazily ensure `state.supplyChain` exists with all required fields.
 *
 * @param {object} state game state
 * @returns {object|null} initialized `state.supplyChain` object (or `null` if `state` is falsy)
 */
export function ensureSupplyChain(state) {
  if (!state) return null;
  if (!state.supplyChain || typeof state.supplyChain !== 'object') {
    state.supplyChain = {
      stockpile: {},
      dailyIn: {},
      dailyOut: {},
      totalProduced: {},
      shortages: [],
      lastCycleTick: 0,
      dailyRevenue: 0,
    };
    return state.supplyChain;
  }
  const sc = state.supplyChain;
  if (!sc.stockpile || typeof sc.stockpile !== 'object') sc.stockpile = {};
  if (!sc.dailyIn || typeof sc.dailyIn !== 'object') sc.dailyIn = {};
  if (!sc.dailyOut || typeof sc.dailyOut !== 'object') sc.dailyOut = {};
  if (!sc.totalProduced || typeof sc.totalProduced !== 'object') sc.totalProduced = {};
  if (!Array.isArray(sc.shortages)) sc.shortages = [];
  if (typeof sc.lastCycleTick !== 'number') sc.lastCycleTick = 0;
  if (typeof sc.dailyRevenue !== 'number') sc.dailyRevenue = 0;
  return sc;
}

/** Resolve the production multiplier for a recipe sector from optional `bonuses`. */
function resolveMultiplier(recipe, bonuses) {
  if (!bonuses || typeof bonuses !== 'object') return 1;
  let mult = 1;
  if (recipe.sector === 'mining') {
    mult = typeof bonuses.miningMult === 'number' ? bonuses.miningMult : 1;
  } else if (recipe.sector === 'farm') {
    mult = typeof bonuses.farmMult === 'number' ? bonuses.farmMult : 1;
  } else {
    mult = typeof bonuses.factoryMult === 'number' ? bonuses.factoryMult : 1;
  }
  return mult > 0 && Number.isFinite(mult) ? mult : 1;
}

/** Highest resource tier among a recipe's inputs (0 if no inputs). */
function maxInputTier(recipe) {
  let maxT = 0;
  const inputs = recipe && recipe.inputs;
  if (!inputs) return 0;
  const keys = Object.keys(inputs);
  for (let i = 0; i < keys.length; i++) {
    const res = SUPPLY_RESOURCE_BY_ID[keys[i]];
    if (res && res.tier > maxT) maxT = res.tier;
  }
  return maxT;
}

/**
 * Deterministically advance the supply chain by one production cycle.
 * Runs when `state.tick % SUPPLY_CYCLE_TICKS === 0` or when `opts.force` is true.
 *
 * Processes completed (`stage === 3`) city buildings ordered by recipe tier (`1 -> 2 -> 3`,
 * with input dependency tier as sub-order) so raw mines feed smelters which feed
 * electronics fabs and car/food factories in the same cycle.
 *
 * @param {object} state game state
 * @param {{miningMult?:number, factoryMult?:number, farmMult?:number, force?:boolean}|null} [bonuses=null]
 * @param {{force?:boolean}|null} [opts=null]
 * @returns {{ran:boolean, produced:Record<string,number>, consumed:Record<string,number>, shortages:object[], dailyRevenue:number}}
 */
export function tickSupplyChain(state, bonuses = null, opts = null) {
  if (!state) {
    return { ran: false, produced: {}, consumed: {}, shortages: [], dailyRevenue: 0 };
  }

  const force = !!(
    (opts && opts.force) ||
    (bonuses && typeof bonuses === 'object' && bonuses.force)
  );
  const tick = typeof state.tick === 'number' ? state.tick : 0;

  if (!force && tick % SUPPLY_CYCLE_TICKS !== 0) {
    return { ran: false, produced: {}, consumed: {}, shortages: [], dailyRevenue: 0 };
  }

  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const active = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const recipe = BUILDING_RECIPES[b.buildingId];
    if (!recipe) continue;
    active.push({ building: b, recipe, inputTier: maxInputTier(recipe), order: i });
  }

  // Keep untouched games (no recipe buildings and no prior supplyChain) completely clean
  if (active.length === 0 && !state.supplyChain && !force) {
    return { ran: false, produced: {}, consumed: {}, shortages: [], dailyRevenue: 0 };
  }

  const sc = ensureSupplyChain(state);
  sc.dailyIn = {};
  sc.dailyOut = {};
  sc.shortages = [];
  sc.dailyRevenue = 0;
  sc.lastCycleTick = tick;

  // Deterministic tier order: Tier 1 (raw) -> Tier 2 (refined, smelters before downstream fabs) -> Tier 3 (finished),
  // with original array index as tie-breaker.
  active.sort((a, b) =>
    (a.recipe.tier - b.recipe.tier) ||
    (a.inputTier - b.inputTier) ||
    (a.order - b.order));

  const eventOutputMul = getCityEventMultipliers(state).factoryOutputMul;

  for (let i = 0; i < active.length; i++) {
    const { building, recipe } = active[i];
    const inputs = recipe.inputs || {};
    const inputKeys = Object.keys(inputs);

    // Check input availability
    const missing = [];
    const deficits = {};
    for (let k = 0; k < inputKeys.length; k++) {
      const resId = inputKeys[k];
      const needed = inputs[resId];
      const available = sc.stockpile[resId] || 0;
      if (available < needed) {
        missing.push(resId);
        deficits[resId] = needed - available;
      }
    }

    if (missing.length > 0) {
      sc.shortages.push({
        buildingId: building.buildingId,
        id: building.id != null ? building.id : null,
        missing,
        deficits,
      });
      continue;
    }

    // Consume inputs from stockpile
    for (let k = 0; k < inputKeys.length; k++) {
      const resId = inputKeys[k];
      const needed = inputs[resId];
      sc.stockpile[resId] = Math.max(0, (sc.stockpile[resId] || 0) - needed);
      sc.dailyOut[resId] = (sc.dailyOut[resId] || 0) + needed;
    }

    // Produce scaled outputs (capped at MAX_STOCKPILE)
    const mult = resolveMultiplier(recipe, bonuses);
    const outputs = recipe.outputs || {};
    const outputKeys = Object.keys(outputs);
    for (let k = 0; k < outputKeys.length; k++) {
      const resId = outputKeys[k];
      const baseQty = outputs[resId];
      const producedQty = Math.max(1, Math.round(baseQty * mult * eventOutputMul));
      const prev = sc.stockpile[resId] || 0;
      sc.stockpile[resId] = Math.min(MAX_STOCKPILE, prev + producedQty);
      sc.dailyIn[resId] = (sc.dailyIn[resId] || 0) + producedQty;
      sc.totalProduced[resId] = (sc.totalProduced[resId] || 0) + producedQty;
    }

    // Credit export revenue for finished / commercial-export goods
    if (typeof recipe.exportValue === 'number' && recipe.exportValue > 0) {
      const rev = Math.round(recipe.exportValue * mult);
      sc.dailyRevenue += rev;
      if (state.company && typeof state.company.money === 'number') {
        state.company.money += rev;
      }
    }
  }

  return {
    ran: true,
    produced: { ...sc.dailyIn },
    consumed: { ...sc.dailyOut },
    shortages: sc.shortages.map((s) => ({ ...s, missing: [...s.missing], deficits: { ...s.deficits } })),
    dailyRevenue: sc.dailyRevenue,
  };
}

/**
 * Consume optional `steel` and `concrete` from the supply stockpile to accelerate
 * staged building construction. Does not mutate `state` if materials are insufficient
 * or if `state.supplyChain` is not yet initialized.
 *
 * @param {object} state game state
 * @param {number} steelNeed required steel units
 * @param {number} concreteNeed required concrete units
 * @returns {{used:boolean, speedMultiplier:number}}
 */
export function consumeBuildingMaterials(state, steelNeed, concreteNeed) {
  if (!state || !state.supplyChain || !state.supplyChain.stockpile) {
    return { used: false, speedMultiplier: 1.0 };
  }

  const sNeed = Math.max(0, Number(steelNeed) || 0);
  const cNeed = Math.max(0, Number(concreteNeed) || 0);
  if (sNeed === 0 && cNeed === 0) {
    return { used: false, speedMultiplier: 1.0 };
  }

  const sc = state.supplyChain;
  const haveSteel = sc.stockpile.steel || 0;
  const haveConcrete = sc.stockpile.concrete || 0;

  if (haveSteel < sNeed || haveConcrete < cNeed) {
    return { used: false, speedMultiplier: 1.0 };
  }

  if (sNeed > 0) {
    sc.stockpile.steel = haveSteel - sNeed;
    sc.dailyOut.steel = (sc.dailyOut.steel || 0) + sNeed;
  }
  if (cNeed > 0) {
    sc.stockpile.concrete = haveConcrete - cNeed;
    sc.dailyOut.concrete = (sc.dailyOut.concrete || 0) + cNeed;
  }

  return { used: true, speedMultiplier: MATERIAL_SPEED_MULTIPLIER };
}

/**
 * Return a read-only snapshot of the current supply chain state without mutating `state`.
 *
 * @param {object} state game state
 * @returns {{
 *   stockpile: Record<string,number>,
 *   dailyIn: Record<string,number>,
 *   dailyOut: Record<string,number>,
 *   netFlow: Record<string,number>,
 *   shortages: object[],
 *   dailyRevenue: number,
 *   totalProduced: Record<string,number>
 * }}
 */
export function getSupplyChainSnapshot(state) {
  const sc = state && state.supplyChain;
  if (!sc) {
    return {
      stockpile: {},
      dailyIn: {},
      dailyOut: {},
      netFlow: {},
      shortages: [],
      dailyRevenue: 0,
      totalProduced: {},
    };
  }

  const stockpile = { ...(sc.stockpile || {}) };
  const dailyIn = { ...(sc.dailyIn || {}) };
  const dailyOut = { ...(sc.dailyOut || {}) };
  const totalProduced = { ...(sc.totalProduced || {}) };

  const flowKeys = new Set([...Object.keys(dailyIn), ...Object.keys(dailyOut)]);
  const netFlow = {};
  for (const resId of flowKeys) {
    netFlow[resId] = (dailyIn[resId] || 0) - (dailyOut[resId] || 0);
  }

  const shortages = Array.isArray(sc.shortages)
    ? sc.shortages.map((s) => ({
        ...s,
        missing: Array.isArray(s.missing) ? [...s.missing] : [],
        deficits: s.deficits ? { ...s.deficits } : {},
      }))
    : [];

  return {
    stockpile,
    dailyIn,
    dailyOut,
    netFlow,
    shortages,
    dailyRevenue: typeof sc.dailyRevenue === 'number' ? sc.dailyRevenue : 0,
    totalProduced,
  };
}

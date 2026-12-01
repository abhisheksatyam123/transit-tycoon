/**
 * Deterministic raw-material supply chain & tiered production engine.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * `state.supplyChain` is initialized lazily via `ensureSupplyChain(state)` only when needed,
 * keeping baseline world-hashes of untouched games completely unchanged.
 */
import { BUILDING_RECIPES, SUPPLY_RESOURCE_BY_ID } from '../config/supplyChain.js';
import { getCityEventMultipliers } from './cityEvents.js';
import { creditCompany } from './economy.js';
import { workforceEnabled, recomputeWorkforce, staffingRatio } from './workforce.js';
import { publicServicesEnabled, DAMAGED_OUTPUT_RATIO } from './publicServices.js';
import { getSetting } from './settings.js';
import { powerGridEnabled, powerRatio, recomputePowerGrid } from './powerGrid.js';
import { waterEnabled, waterRatio, recomputeWaterNetwork } from './waterNetwork.js';
import { POWER_BUILDING_BY_ID, WATER_BUILDING_BY_ID } from '../config/supplyBuildings.js';
import { customsEnabled, settleBuildingExport } from './customs.js';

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

/** Maximum quantity of any single resource a building can hold when physical resources are on. */
export const STORAGE_CAP = 100;

/** True when Workers & Resources style physical per-building storage is enabled. */
export function physicalResourcesEnabled(state) {
  return !!getSetting(state, 'physicalResources');
}

/** Lazily create and return `building.storage` (only reaches here when the setting is on). */
function ensureBuildingStorage(building) {
  if (!building.storage || typeof building.storage !== 'object') building.storage = {};
  return building.storage;
}

/**
 * Add `qty` units of `resId` to a building's own storage, capped at `STORAGE_CAP`.
 * Callers gate this on `physicalResourcesEnabled()`; the helper itself is unconditional
 * so tests and freight deliveries can use it directly.
 *
 * @param {object} state game state (unused; kept for a uniform call signature)
 * @param {object} building city building record
 * @param {string} resId supply-chain resource id
 * @param {number} qty units to store
 * @returns {number} units actually stored (0 when the building is already full)
 */
export function creditBuildingStorage(state, building, resId, qty) {
  if (!building || !resId) return 0;
  const add = Number(qty);
  if (!Number.isFinite(add) || add <= 0) return 0;
  const storage = ensureBuildingStorage(building);
  const prev = storage[resId] || 0;
  const next = Math.min(STORAGE_CAP, prev + add);
  storage[resId] = next;
  return next - prev;
}

/**
 * Recompute `supplyChain.stockpile` as the aggregate of all building storages (the read-only
 * view used by the Supply Chain window and the HUD while physical resources are on).
 *
 * @param {object} state game state
 * @returns {Record<string, number>} the aggregate quantities
 */
export function recomputeStockpileAggregate(state) {
  if (!state) return {};
  const sc = ensureSupplyChain(state);
  const totals = {};
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !b.storage || typeof b.storage !== 'object') continue;
    const keys = Object.keys(b.storage);
    for (let k = 0; k < keys.length; k++) {
      const qty = b.storage[keys[k]];
      if (typeof qty !== 'number' || !(qty > 0)) continue;
      totals[keys[k]] = (totals[keys[k]] || 0) + qty;
    }
  }
  sc.stockpile = totals;
  return totals;
}

/** Draw `amount` of `resId` from building storages in ascending building id order. */
function drawFromStorages(state, resId, amount) {
  const entries = [];
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !b.storage || typeof b.storage !== 'object') continue;
    if (!((b.storage[resId] || 0) > 0)) continue;
    entries.push({ b, order: i, id: typeof b.id === 'number' ? b.id : Infinity });
  }
  entries.sort((x, y) => (x.id - y.id) || (x.order - y.order));
  let left = amount;
  for (let k = 0; k < entries.length && left > 0; k++) {
    const b = entries[k].b;
    const have = b.storage[resId] || 0;
    const take = Math.min(have, left);
    b.storage[resId] = have - take;
    left -= take;
  }
  return amount - left;
}

/**
 * Find a completed recipe building that consumes `resId`. With numeric `(x, y)` the nearest
 * within `radius` (Manhattan) wins, tie-broken by ascending building id; with no coordinates
 * the first consumer in ascending id order is returned.
 *
 * @param {object} state game state
 * @param {number|null} x reference x (usually the vehicle's destination)
 * @param {number|null} y reference y
 * @param {string} resId supply-chain resource id
 * @param {number} [radius=Infinity] maximum Manhattan distance
 * @returns {object|null} the matching building record
 */
export function findConsumerNear(state, x, y, resId, radius) {
  const buildings = state && Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const hasPoint = typeof x === 'number' && typeof y === 'number';
  const limit = typeof radius === 'number' ? radius : Infinity;
  let best = null;
  let bestDist = Infinity;
  let bestId = Infinity;
  let bestOrder = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const recipe = BUILDING_RECIPES[b.buildingId];
    if (!recipe || !recipe.inputs || !(recipe.inputs[resId] > 0)) continue;
    const id = typeof b.id === 'number' ? b.id : Infinity;
    if (!hasPoint) {
      if (id < bestId || (id === bestId && i < bestOrder)) {
        best = b;
        bestId = id;
        bestOrder = i;
      }
      continue;
    }
    const bx = typeof b.originX === 'number' ? b.originX : (typeof b.x === 'number' ? b.x : null);
    const by = typeof b.originY === 'number' ? b.originY : (typeof b.y === 'number' ? b.y : null);
    if (bx === null || by === null) continue;
    const d = Math.abs(bx - x) + Math.abs(by - y);
    if (d > limit) continue;
    if (d < bestDist || (d === bestDist && (id < bestId || (id === bestId && i < bestOrder)))) {
      best = b;
      bestDist = d;
      bestId = id;
      bestOrder = i;
    }
  }
  return best;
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

  const usePower = powerGridEnabled(state);
  const useWater = waterEnabled(state);

  // Keep untouched games (no recipe buildings and no prior supplyChain) completely clean.
  // With the power grid or water network on the network still has to be recomputed (it may have
  // consumers only).
  if (active.length === 0 && !state.supplyChain && !force && !usePower && !useWater) {
    return { ran: false, produced: {}, consumed: {}, shortages: [], dailyRevenue: 0 };
  }

  const sc = ensureSupplyChain(state);
  // R9: recompute the grid BEFORE production with the previous cycle's plant run state, so every
  // recipe building below sees this cycle's power ratio (a plant that first gets fuel powers the
  // grid one cycle later, like the rest of the chain).
  if (usePower) recomputePowerGrid(state);
  // R10: the same one-cycle-lag recompute for water (pump/plant lastRan from the previous cycle).
  if (useWater) recomputeWaterNetwork(state);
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
  const useWorkforce = workforceEnabled(state);
  const useStorage = physicalResourcesEnabled(state);
  // R12: when customs is on, export revenue is settled at a customs house instead of flat.
  const useCustoms = customsEnabled(state);
  if (useWorkforce && !state.workforce) recomputeWorkforce(state); // first cycle of a game: no month-end yet

  for (let i = 0; i < active.length; i++) {
    const { building, recipe } = active[i];
    // R9: only written while the power grid is on (off stays byte-identical). A power building is
    // "running" for the next grid recompute only if this recipe run succeeds.
    const isPowerBuilding = usePower && !!POWER_BUILDING_BY_ID[building.buildingId];
    if (isPowerBuilding) building.lastRan = false;
    // R10: water buildings (pump, sewage plant) record the same flag for the water recompute.
    const isWaterBuilding = useWater && !!WATER_BUILDING_BY_ID[building.buildingId];
    if (isWaterBuilding) building.lastRan = false;
    const inputs = recipe.inputs || {};
    const inputKeys = Object.keys(inputs);

    // Check input availability
    const missing = [];
    const deficits = {};
    for (let k = 0; k < inputKeys.length; k++) {
      const resId = inputKeys[k];
      const needed = inputs[resId];
      const available = useStorage
        ? (ensureBuildingStorage(building)[resId] || 0)
        : (sc.stockpile[resId] || 0);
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

    // Workforce (opt-in): output scales with the staffed share of jobs; no workers = no production
    let ratio = useWorkforce ? staffingRatio(state, building.id) : 1;
    if (ratio <= 0) {
      sc.shortages.push({
        buildingId: building.buildingId,
        id: building.id != null ? building.id : null,
        missing: [],
        deficits: {},
        // Population dynamics (population.js): name the cause when the job needs educated workers.
        reason: (state.workforce && state.workforce.byBuilding && state.workforce.byBuilding[building.id]
          && state.workforce.byBuilding[building.id].skilledShort > 0) ? 'skilled workers' : 'no workers',
      });
      continue;
    }

    // Power grid (opt-in): production ratio = workforce ratio * power ratio. A consumer outside
    // every powered substation produces nothing; a brown-out scales the output.
    if (usePower && !POWER_BUILDING_BY_ID[building.buildingId]) {
      const powerShare = powerRatio(state, building.id);
      if (powerShare <= 0) {
        sc.shortages.push({
          buildingId: building.buildingId,
          id: building.id != null ? building.id : null,
          missing: [],
          deficits: {},
          reason: 'no power',
        });
        continue;
      }
      ratio *= powerShare;
    }

    // Water network (opt-in): production ratio = workforce x power x water. A consumer outside
    // every tower radius (or on a network with no running pump) produces nothing; a shortage
    // scales the output. Water buildings themselves are not consumers.
    if (useWater && !WATER_BUILDING_BY_ID[building.buildingId]) {
      const waterShare = waterRatio(state, building.id);
      if (waterShare <= 0) {
        sc.shortages.push({
          buildingId: building.buildingId,
          id: building.id != null ? building.id : null,
          missing: [],
          deficits: {},
          reason: 'no water',
        });
        continue;
      }
      ratio *= waterShare;
    }

    // R8 public services (opt-in): a building hit by an uncovered fire runs at half rate until a
    // fire station covers it again (publicServices.js clears `damaged` on repair).
    if (publicServicesEnabled(state) && building.damaged === true) ratio *= DAMAGED_OUTPUT_RATIO;

    const outputs = recipe.outputs || {};
    const outputKeys = Object.keys(outputs);

    // Physical resources: a building whose output store is full does not run at all
    // (it must not eat inputs it cannot turn into stored goods). Water and power nodes are
    // flow devices: their rated network output does not depend on a local stock, so a full
    // buffer must not switch them off (a pump with a full tank still supplies the network).
    const flowNode = !!WATER_BUILDING_BY_ID[building.buildingId] || !!POWER_BUILDING_BY_ID[building.buildingId];
    if (useStorage && !flowNode) {
      const storage = ensureBuildingStorage(building);
      let full = false;
      for (let k = 0; k < outputKeys.length; k++) {
        if ((storage[outputKeys[k]] || 0) >= STORAGE_CAP) { full = true; break; }
      }
      if (full) {
        sc.shortages.push({
          buildingId: building.buildingId,
          id: building.id != null ? building.id : null,
          missing: [],
          deficits: {},
          reason: 'storage full',
        });
        continue;
      }
    }

    // Consume inputs from the building's own storage (physical resources) or the global stockpile
    for (let k = 0; k < inputKeys.length; k++) {
      const resId = inputKeys[k];
      const needed = inputs[resId];
      if (useStorage) {
        const storage = ensureBuildingStorage(building);
        storage[resId] = Math.max(0, (storage[resId] || 0) - needed);
      } else {
        sc.stockpile[resId] = Math.max(0, (sc.stockpile[resId] || 0) - needed);
      }
      sc.dailyOut[resId] = (sc.dailyOut[resId] || 0) + needed;
    }

    // Produce scaled outputs (global stockpile capped at MAX_STOCKPILE, or the building's own storage)
    const mult = resolveMultiplier(recipe, bonuses);
    // R12: the primary output is what a customs house exports; its produced qty is the exported volume.
    const exportResId = outputKeys.length > 0 ? outputKeys[0] : null;
    let exportQty = 0;
    for (let k = 0; k < outputKeys.length; k++) {
      const resId = outputKeys[k];
      const baseQty = outputs[resId];
      const producedQty = Math.max(1, Math.round(baseQty * mult * eventOutputMul * ratio));
      if (k === 0) exportQty = producedQty;
      if (useStorage) {
        creditBuildingStorage(state, building, resId, producedQty);
      } else {
        const prev = sc.stockpile[resId] || 0;
        sc.stockpile[resId] = Math.min(MAX_STOCKPILE, prev + producedQty);
      }
      sc.dailyIn[resId] = (sc.dailyIn[resId] || 0) + producedQty;
      sc.totalProduced[resId] = (sc.totalProduced[resId] || 0) + producedQty;
    }

    // Credit export revenue for finished / commercial-export goods. R12: with customs on, goods earn
    // only when a customs house covers a freight station within reach of this building (settled at the
    // drifted export price, local share through the ledger); otherwise they sit in storage and earn
    // nothing. With customs off the historical flat `exportValue` path runs unchanged.
    if (typeof recipe.exportValue === 'number' && recipe.exportValue > 0) {
      if (useCustoms) {
        const settled = settleBuildingExport(state, building, exportResId, exportQty);
        sc.dailyRevenue += settled.local;
      } else {
        const rev = Math.round(recipe.exportValue * mult * ratio);
        sc.dailyRevenue += rev;
        creditCompany(state.company, rev, 'commerce'); // through the ledger (Finances: City commerce)
      }
    }

    // R9: the recipe ran, so the plant's rated capacity feeds the next grid recompute.
    if (isPowerBuilding) building.lastRan = true;
    // R10: likewise the pump's / plant's rated capacity feeds the next water recompute.
    if (isWaterBuilding) building.lastRan = true;
  }

  // Keep the aggregate stockpile view (Supply Chain window / HUD) fresh while physical resources are on
  if (useStorage) recomputeStockpileAggregate(state);

  return {
    ran: true,
    produced: { ...sc.dailyIn },
    consumed: { ...sc.dailyOut },
    shortages: sc.shortages.map((s) => ({ ...s, missing: [...s.missing], deficits: { ...s.deficits } })),
    dailyRevenue: sc.dailyRevenue,
  };
}

/**
 * Consume optional `steel` and `concrete` from the supply stockpile (or, with the
 * `physicalResources` setting on, from the building storages in ascending building id order)
 * to accelerate staged building construction. Does not mutate `state` if materials are
 * insufficient or if `state.supplyChain` is not yet initialized.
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
  const useStorage = physicalResourcesEnabled(state);

  // With physical resources the stockpile is an aggregate view of the building storages: refresh it
  // first so the sufficiency check and the draw cannot disagree.
  const totals = useStorage ? recomputeStockpileAggregate(state) : sc.stockpile;
  const haveSteel = totals.steel || 0;
  const haveConcrete = totals.concrete || 0;

  if (haveSteel < sNeed || haveConcrete < cNeed) {
    return { used: false, speedMultiplier: 1.0 };
  }

  if (sNeed > 0) {
    if (useStorage) drawFromStorages(state, 'steel', sNeed);
    else sc.stockpile.steel = haveSteel - sNeed;
    sc.dailyOut.steel = (sc.dailyOut.steel || 0) + sNeed;
  }
  if (cNeed > 0) {
    if (useStorage) drawFromStorages(state, 'concrete', cNeed);
    else sc.stockpile.concrete = haveConcrete - cNeed;
    sc.dailyOut.concrete = (sc.dailyOut.concrete || 0) + cNeed;
  }

  if (useStorage) recomputeStockpileAggregate(state);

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

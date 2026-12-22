/**
 * Deterministic raw-material supply chain & tiered production engine.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * `state.supplyChain` is initialized lazily via `ensureSupplyChain(state)` only when needed,
 * keeping baseline world-hashes of untouched games completely unchanged.
 */
import { BUILDING_RECIPES, SUPPLY_RESOURCE_BY_ID } from '../../config/industry/supplyChain.js';
import { getCityEventMultipliers } from '../city/cityEvents.js';
import { creditCompany } from '../company/economy.js';
import { companyById } from '../core/owner.js';
import { workforceEnabled, recomputeWorkforce, staffingRatio, hasPoweredAutomationHubNear } from './workforce.js';
import { publicServicesEnabled, DAMAGED_OUTPUT_RATIO } from '../city/publicServices.js';
import { getSetting } from '../core/settings.js';
import { powerGridEnabled, powerRatio, recomputePowerGrid } from '../city/utilities/powerGrid.js';
import { waterEnabled, waterRatio, recomputeWaterNetwork } from '../city/utilities/waterNetwork.js';
import { recomputeHeatingNetwork } from '../city/utilities/heatingNetwork.js';
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { POWER_BUILDING_BY_ID, WATER_BUILDING_BY_ID } from '../../config/industry/supplyBuildings.js';
import { getTechBonuses, physicalResourcesEnabled } from '../city/cityStateHelpers.js';
export { physicalResourcesEnabled };
import { customsEnabled, settleBuildingExport } from '../company/customs.js';
import { STORAGE_CAP, freeStorageRoom, tickFactoryConnections } from './storage.js';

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

/** Round to 3 decimal places to prevent floating-point drift in deterministic quantities. */
function round3(x) {
  return Math.round(x * 1000) / 1000;
}

/** Maximum quantity of any single resource a building can hold when physical resources are on. */
export { STORAGE_CAP };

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
  const room = freeStorageRoom(building, resId, state);
  if (!(room > 0)) return 0;
  const storage = ensureBuildingStorage(building);
  const prev = storage[resId] || 0;
  const delta = Math.min(room, round3(add));
  if (!(delta > 0)) return 0;
  storage[resId] = round3(prev + delta);
  return round3(storage[resId] - prev);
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
      totals[keys[k]] = round3((totals[keys[k]] || 0) + qty);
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
  const useRepublic = getSetting(state, 'republicMode') === true;

  // Keep untouched games (no recipe buildings and no prior supplyChain) completely clean.
  // With the power grid or water network on the network still has to be recomputed (it may have
  // consumers only).
  if (active.length === 0 && !state.supplyChain && !force && !usePower && !useWater && !useRepublic) {
    return { ran: false, produced: {}, consumed: {}, shortages: [], dailyRevenue: 0 };
  }

  const sc = ensureSupplyChain(state);
  // R9: recompute the grid BEFORE production with the previous cycle's plant run state, so every
  // recipe building below sees this cycle's power ratio (a plant that first gets fuel powers the
  // grid one cycle later, like the rest of the chain).
  if (usePower) recomputePowerGrid(state);
  // R10: the same one-cycle-lag recompute for water (pump/plant lastRan from the previous cycle).
  if (useWater) recomputeWaterNetwork(state);
  // Wave 20 Track C1: district heating network recompute right after water network in Republic Mode.
  if (useRepublic) recomputeHeatingNetwork(state);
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
  const rawProdFactor = useRepublic && state.citizenNeeds && typeof state.citizenNeeds.productivityFactor === 'number' && Number.isFinite(state.citizenNeeds.productivityFactor)
    ? state.citizenNeeds.productivityFactor
    : 1.0;
  const citizenProductivityFactor = useRepublic
    ? Math.max(0.55, Math.min(1.15, rawProdFactor))
    : 1.0;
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
    // Wave 20 Track C1: heating_plant & coal_power_plant record lastRan in Republic Mode for heatingNetwork recompute.
    const isHeatingBuilding = useRepublic && (building.buildingId === 'heating_plant' || building.buildingId === 'coal_power_plant');
    if (isHeatingBuilding) building.lastRan = false;
    if ('bottleneck' in building) delete building.bottleneck;
    const inputs = recipe.inputs || {};
    const inputKeys = Object.keys(inputs);

    // Check input availability (supports proportional partial execution when all inputs > 0)
    const missing = [];
    const deficits = {};
    let minInputRatio = 1;
    for (let k = 0; k < inputKeys.length; k++) {
      const resId = inputKeys[k];
      const needed = inputs[resId];
      if (!(needed > 0)) continue;
      const available = useStorage
        ? (ensureBuildingStorage(building)[resId] || 0)
        : (sc.stockpile[resId] || 0);
      if (available <= 0) {
        missing.push(resId);
        deficits[resId] = needed;
        minInputRatio = 0;
      } else if (available < needed) {
        minInputRatio = Math.min(minInputRatio, available / needed);
      }
    }

    if (missing.length > 0 || minInputRatio <= 0) {
      const isHandledSewageSink = building.buildingId === 'sewage_plant'
        && useWater
        && (useRepublic || !(building.storage && Object.prototype.hasOwnProperty.call(building.storage, 'sewage')));
      if (!isHandledSewageSink) {
        sc.shortages.push({
          buildingId: building.buildingId,
          id: building.id != null ? building.id : null,
          missing,
          deficits,
        });
      }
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
        // Population dynamics (simulation/city/population.js): name the cause when the job needs educated workers.
        reason: (state.workforce && state.workforce.byBuilding && state.workforce.byBuilding[building.id]
          && state.workforce.byBuilding[building.id].skilledShort > 0) ? 'skilled workers' : 'no workers',
      });
      continue;
    }

    // Power grid (opt-in): production ratio = workforce ratio * power ratio. A consumer outside
    // every powered substation produces nothing; a brown-out scales the output.
    // Cold-start floor (0.25) on coal_mine and water_pump prevents permanent power/coal deadlock.
    if (usePower && !POWER_BUILDING_BY_ID[building.buildingId]) {
      const powerShare = powerRatio(state, building.id);
      if (building.buildingId === 'coal_mine' || building.buildingId === 'water_pump') {
        ratio *= Math.max(0.25, powerShare);
      } else if (powerShare <= 0) {
        sc.shortages.push({
          buildingId: building.buildingId,
          id: building.id != null ? building.id : null,
          missing: [],
          deficits: {},
          reason: 'no power',
        });
        continue;
      } else {
        ratio *= powerShare;
      }
    }

    // Water network (opt-in): production ratio = workforce x power x water. A consumer outside
    // every tower radius (or on a network with no running pump) produces nothing; a shortage
    // scales the output. Water buildings themselves are not consumers.
    // Power generators (e.g. coal_power_plant) are exempt from hard water shutdown so a cold-start
    // plant can bootstrap at 50% efficiency, power the water pump, and restore full water supply.
    if (useWater && !WATER_BUILDING_BY_ID[building.buildingId]) {
      const waterShare = waterRatio(state, building.id);
      if (POWER_BUILDING_BY_ID[building.buildingId]) {
        ratio *= Math.max(0.5, waterShare);
      } else if (waterShare <= 0) {
        sc.shortages.push({
          buildingId: building.buildingId,
          id: building.id != null ? building.id : null,
          missing: [],
          deficits: {},
          reason: 'no water',
        });
        continue;
      } else {
        ratio *= waterShare;
      }
    }

    // R8 public services (opt-in): a building hit by an uncovered fire runs at half rate until a
    // fire station covers it again (simulation/city/publicServices.js clears `damaged` on repair).
    if (publicServicesEnabled(state) && building.damaged === true) ratio *= DAMAGED_OUTPUT_RATIO;

    // Clamp execution ratio to available input share so partial stocks execute proportionally.
    if (minInputRatio < ratio) ratio = minInputRatio;

    // Deposit-richness scaling for Tier-1 extractors (clamped to 0.2..1.0).
    if (
      recipe.tier === 1 &&
      (recipe.sector === 'mining' || recipe.sector === 'farm') &&
      typeof building.depositRichness === 'number' &&
      Number.isFinite(building.depositRichness)
    ) {
      ratio *= Math.max(0.2, Math.min(1.0, building.depositRichness / 100));
    }

    // Wave 17B (Republic Mode): citizen happiness/health productivity factor scales factory output.
    if (useRepublic && citizenProductivityFactor !== 1) {
      ratio *= citizenProductivityFactor;
    }

    const outputs = recipe.outputs || {};
    const outputKeys = Object.keys(outputs);
    const spec = CITY_BUILDING_BY_ID[building.buildingId];
    const isIndustrialOrLogistics = !!(spec && (spec.category === 'industrial' || spec.industryKind === 'logistics'));
    const autoBoost = isIndustrialOrLogistics && hasPoweredAutomationHubNear(state, building) ? 0.25 : 0;
    const buildingBonuses = building.ownerId != null
      ? getTechBonuses(state, building.ownerId)
      : (bonuses && (typeof bonuses.miningMult === 'number' || typeof bonuses.factoryMult === 'number' || typeof bonuses.farmMult === 'number')
        ? bonuses
        : getTechBonuses(state, null));
    const mult = resolveMultiplier(recipe, buildingBonuses) + autoBoost;

    // Output-storage backpressure: a non-flow building whose output store is full pauses
    // (effective ratio = 0, zero inputs consumed) and records 'storage_full'. If output storage
    // has partial headroom (< plannedOutput), clamp ratio to headroom / plannedOutput so inputs
    // and outputs stay balanced and never overflow or discard produced goods. Water and power
    // nodes are flow devices: their rated network output does not depend on a local stock.
    const flowNode = !!WATER_BUILDING_BY_ID[building.buildingId] || !!POWER_BUILDING_BY_ID[building.buildingId];
    const headrooms = {};
    if (!flowNode && outputKeys.length > 0) {
      if (useStorage) ensureBuildingStorage(building);
      let full = false;
      let backpressureScale = 1;
      let totalPlannedOutput = 0;
      let sharedHeadroom = Infinity;
      for (let k = 0; k < outputKeys.length; k++) {
        const resId = outputKeys[k];
        const headroom = useStorage
          ? freeStorageRoom(building, resId, state)
          : Math.max(0, round3(MAX_STOCKPILE - (sc.stockpile[resId] || 0)));
        headrooms[resId] = headroom;
        if (headroom < sharedHeadroom) sharedHeadroom = headroom;
        if (headroom <= 0) {
          full = true;
          break;
        }
        const baseQty = outputs[resId];
        const plannedOutput = Math.max(1, Math.round(baseQty * mult * eventOutputMul * ratio));
        totalPlannedOutput += plannedOutput;
        if (headroom < plannedOutput) {
          backpressureScale = Math.min(backpressureScale, headroom / plannedOutput);
        }
      }
      if (!full && useStorage && useRepublic && outputKeys.length > 1 && totalPlannedOutput > sharedHeadroom) {
        backpressureScale = Math.min(backpressureScale, sharedHeadroom / totalPlannedOutput);
      }
      if (full) {
        building.bottleneck = 'storage_full';
        sc.shortages.push({
          buildingId: building.buildingId,
          id: building.id != null ? building.id : null,
          missing: [],
          deficits: {},
          reason: 'storage full',
          bottleneck: 'storage_full',
        });
        continue;
      }
      if (backpressureScale < 1) {
        ratio *= backpressureScale;
      }
    }

    // Consume inputs strictly proportional to the effective execution ratio
    for (let k = 0; k < inputKeys.length; k++) {
      const resId = inputKeys[k];
      const needed = round3(inputs[resId] * ratio);
      if (!(needed > 0)) continue;
      if (useStorage) {
        const storage = ensureBuildingStorage(building);
        const avail = storage[resId] || 0;
        const consumed = Math.min(avail, needed);
        storage[resId] = round3(Math.max(0, avail - consumed));
        sc.dailyOut[resId] = round3((sc.dailyOut[resId] || 0) + consumed);
      } else {
        const avail = sc.stockpile[resId] || 0;
        const consumed = Math.min(avail, needed);
        sc.stockpile[resId] = round3(Math.max(0, avail - consumed));
        sc.dailyOut[resId] = round3((sc.dailyOut[resId] || 0) + consumed);
      }
    }

    // Produce scaled outputs (global stockpile capped at MAX_STOCKPILE, or the building's own storage)
    // R12: the primary output is what a customs house exports; its produced qty is the exported volume.
    const exportResId = outputKeys.length > 0 ? outputKeys[0] : null;
    let exportQty = 0;
    for (let k = 0; k < outputKeys.length; k++) {
      const resId = outputKeys[k];
      const baseQty = outputs[resId];
      let producedQty = Math.max(1, Math.round(baseQty * mult * eventOutputMul * ratio));
      if (!flowNode && typeof headrooms[resId] === 'number') {
        producedQty = Math.min(headrooms[resId], producedQty);
      }
      if (k === 0) exportQty = producedQty;
      if (useStorage) {
        creditBuildingStorage(state, building, resId, producedQty);
      } else {
        const prev = sc.stockpile[resId] || 0;
        sc.stockpile[resId] = Math.min(MAX_STOCKPILE, round3(prev + producedQty));
      }
      sc.dailyIn[resId] = round3((sc.dailyIn[resId] || 0) + producedQty);
      sc.totalProduced[resId] = round3((sc.totalProduced[resId] || 0) + producedQty);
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
        creditCompany(companyById(state, building.ownerId ?? null) || state.company, rev, 'commerce'); // through the ledger (Finances: City commerce)
      }
    }

    // R9: the recipe ran, so the plant's rated capacity feeds the next grid recompute.
    if (isPowerBuilding) building.lastRan = true;
    // R10: likewise the pump's / plant's rated capacity feeds the next water recompute.
    if (isWaterBuilding) building.lastRan = true;
    // Wave 20 Track C1: likewise heating_plant's run status feeds the next heatingNetwork recompute.
    if (isHeatingBuilding) building.lastRan = true;
  }

  if (useRepublic) recomputeHeatingNetwork(state);

  // Direct factory connections (Republic Mode + physical resources): move producer outputs
  // into edge-adjacent matching-class storage or consuming factories.
  if (useStorage && useRepublic) tickFactoryConnections(state);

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

/**
 * Gameplay Track B: Automatic Construction Logistics & Era-Scaled Freight Convoy Bridge.
 * Connects extractors/stockpiles to active material-gated construction sites
 * (Workers & Resources construction office loop).
 *
 * 100% pure deterministic simulation module — ZERO DOM, ZERO Math.random, ZERO circular imports.
 */
import {
  computeLogisticsMatchKernel,
  packNationLogisticsInput,
} from '../workers/nationKernels.js';
import {
  NATION_BUILDING_BY_ID,
  deliverMaterialsToSite,
} from './nationConstruction.js';
import { getCurrentNationEra } from './nationProgress.js';

const STONE_SPEC = Object.freeze({ vehicleId: 'hand_cart', capacity: 4, tilesPerDay: 6 });
const BRONZE_SPEC = Object.freeze({ vehicleId: 'ox_wagon', capacity: 10, tilesPerDay: 8 });
const STEAM_SPEC = Object.freeze({ vehicleId: 'steam_traction', capacity: 20, tilesPerDay: 12 });
const INDUSTRIAL_SPEC = Object.freeze({ vehicleId: 'coal_lorry', capacity: 32, tilesPerDay: 18 });
const ELECTRICAL_SPEC = Object.freeze({ vehicleId: 'dump_truck', capacity: 48, tilesPerDay: 26 });
const MODERN_SPEC = Object.freeze({ vehicleId: 'electric_freight', capacity: 80, tilesPerDay: 40 });

/**
 * Era-scaled construction convoy vehicle specifications across all canonical and alias era IDs.
 * Each spec defines `{ vehicleId, capacity, tilesPerDay }`.
 */
export const ERA_CONVOY_SPECS = Object.freeze({
  stone: STONE_SPEC,
  stone_age: STONE_SPEC,
  bronze_iron: BRONZE_SPEC,
  medieval_steam: STEAM_SPEC,
  coal_steam: STEAM_SPEC,
  industrial: INDUSTRIAL_SPEC,
  electrical_oil: ELECTRICAL_SPEC,
  oil_electric: ELECTRICAL_SPEC,
  modern: MODERN_SPEC,
  modern_industrial: MODERN_SPEC,
  information_age: MODERN_SPEC,
});

const DEFAULT_MAX_ACTIVE_CONVOYS = 8;
const VEHICLE_WEAR_PER_CONVOY = 0.15;
const MAX_OFFICE_EXTRA_CONVOYS = 6;
const MAX_OFFICE_CAPACITY_BONUS = 1.0;
const LOGISTICS_HUB_BUILDINGS = new Set(['construction_office', 'storage_yard']);

function isCompletedBuilding(b) {
  if (!b || typeof b !== 'object') return false;
  if (b.completed === false || b.underConstruction === true) return false;
  if (typeof b.stage === 'number' && b.stage < 3) return false;
  return true;
}

/**
 * Compute operational efficiency (`staffRatio * powerRatio` in `[0, 1]`) for a Nation logistics building.
 * Defaults `staffRatio` to `1` only when `state.nationPop.staffingByBuildingId` is absent (e.g. unit tests).
 */
function getBuildingLogisticsEfficiency(state, b) {
  if (!b || typeof b !== 'object') return 0;
  const def = NATION_BUILDING_BY_ID[b.buildingId];
  const staffingMap = state && state.nationPop && state.nationPop.staffingByBuildingId &&
    typeof state.nationPop.staffingByBuildingId === 'object'
    ? state.nationPop.staffingByBuildingId
    : null;

  let staffRatio = 1;
  if (staffingMap) {
    const rec = staffingMap[b.id];
    if (rec !== undefined && rec !== null) {
      const raw = typeof rec === 'object' ? rec.staffingRatio : rec;
      staffRatio = typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
    } else {
      staffRatio = def && def.workers > 0 ? 0 : 1;
    }
  }

  const mw = def && typeof def.powerMW === 'number' ? def.powerMW : 0;
  let powerRatio = 1;
  if (mw < 0 && state && state.nationPower && typeof state.nationPower.ratio === 'number' && Number.isFinite(state.nationPower.ratio)) {
    powerRatio = Math.max(0, Math.min(1, state.nationPower.ratio));
  }

  return round3(staffRatio * powerRatio);
}

/**
 * Compute convoy fleet boost from completed `construction_office` buildings in `state.nationBuildings`,
 * scaled by each office's `staffRatio * powerRatio`.
 * Each completed office grants up to +2 max active convoys and +35% convoy capacity, capped at +6 convoys / +100% capacity.
 *
 * @param {object} state
 * @returns {{ extraConvoys: number, capacityBonus: number, officeCount: number }}
 */
export function getConstructionOfficeBoost(state) {
  const buildings = state && Array.isArray(state.nationBuildings) ? state.nationBuildings : [];
  let officeCount = 0;
  let extraConvoys = 0;
  let capacityBonus = 0;
  const def = NATION_BUILDING_BY_ID.construction_office;
  const perOfficeConvoys = def && typeof def.convoyBonus === 'number' ? def.convoyBonus : 2;
  const perOfficeCapacity = def && typeof def.capacityBonus === 'number' ? def.capacityBonus : 0.35;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!isCompletedBuilding(b) || b.buildingId !== 'construction_office') continue;
    const eff = getBuildingLogisticsEfficiency(state, b);
    if (eff <= 0) continue;
    officeCount += 1;
    extraConvoys += perOfficeConvoys * eff;
    capacityBonus += perOfficeCapacity * eff;
  }

  return {
    extraConvoys: Math.min(MAX_OFFICE_EXTRA_CONVOYS, Math.floor(extraConvoys + 1e-9)),
    capacityBonus: round3(Math.min(MAX_OFFICE_CAPACITY_BONUS, capacityBonus)),
    officeCount,
  };
}

/**
 * Compute freight convoy fleet boost from manufactured `state.nationStockpile.vehicles`.
 * - 0 vehicles: no bonus
 * - > 0 and < 10 vehicles: +1 max active convoy, +25% convoy capacity
 * - >= 10 vehicles: +2 max active convoys, +50% convoy capacity
 *
 * @param {object} state
 * @returns {{ extraConvoys: number, capacityMult: number, vehiclesAvailable: number }}
 */
export function getVehicleFleetBoost(state) {
  const raw = state && state.nationStockpile ? Number(state.nationStockpile.vehicles) : 0;
  const vehiclesAvailable = Number.isFinite(raw) && raw > 0 ? raw : 0;
  if (vehiclesAvailable >= 10) {
    return { extraConvoys: 2, capacityMult: 1.5, vehiclesAvailable };
  }
  if (vehiclesAvailable > 0) {
    return { extraConvoys: 1, capacityMult: 1.25, vehiclesAvailable };
  }
  return { extraConvoys: 0, capacityMult: 1, vehiclesAvailable: 0 };
}

/** Round numeric quantities cleanly to 3 decimal places for deterministic arithmetic. */
function round3(v) {
  return Math.round(v * 1000) / 1000;
}

/**
 * Resolve the active era's freight convoy spec `{ vehicleId, capacity, tilesPerDay }`
 * using `getCurrentNationEra(state)` (with support for all era ID aliases in `ERA_CONVOY_SPECS`).
 *
 * @param {object} state
 * @returns {{ vehicleId: string, capacity: number, tilesPerDay: number }}
 */
export function getEraConvoySpec(state) {
  const rawEraId = state && state.nation && typeof state.nation.era === 'string'
    ? state.nation.era
    : null;
  if (rawEraId && Object.prototype.hasOwnProperty.call(ERA_CONVOY_SPECS, rawEraId)) {
    return ERA_CONVOY_SPECS[rawEraId];
  }
  const era = getCurrentNationEra(state);
  const eraId = era && typeof era.id === 'string' ? era.id : 'stone_age';
  return ERA_CONVOY_SPECS[eraId] || ERA_CONVOY_SPECS.stone_age;
}

/**
 * Idempotently initialize Nation Construction Logistics state on `state`.
 *
 * @param {object} state
 * @returns {{ nationConvoys: Array<object>, nextNationConvoyId: number } | null}
 */
export function initNationLogistics(state) {
  if (!state) return null;

  if (!Array.isArray(state.nationConvoys)) {
    state.nationConvoys = [];
  }

  if (
    typeof state.nextNationConvoyId !== 'number' ||
    !Number.isFinite(state.nextNationConvoyId) ||
    state.nextNationConvoyId < 1
  ) {
    state.nextNationConvoyId = 1;
  }

  return {
    nationConvoys: state.nationConvoys,
    nextNationConvoyId: state.nextNationConvoyId,
  };
}

/**
 * Check whether a completed building produces a specific resource.
 * @param {object} building
 * @param {string} resourceId
 * @returns {boolean}
 */
function buildingProducesResource(building, resourceId) {
  if (!building || typeof building !== 'object') return false;
  if (building.produces && Number(building.produces[resourceId]) > 0) return true;
  const def = NATION_BUILDING_BY_ID[building.buildingId];
  if (def && def.produces && Number(def.produces[resourceId]) > 0) return true;
  return false;
}

/**
 * Build a map of in-transit quantities keyed by `${siteId}::${resourceId}` from `state.nationConvoys`.
 * @param {object} state
 * @returns {Map<string, number>}
 */
function computeInTransitMap(state) {
  const inTransit = new Map();
  const convoys = state && Array.isArray(state.nationConvoys) ? state.nationConvoys : [];
  for (let i = 0; i < convoys.length; i++) {
    const c = convoys[i];
    if (!c || !c.siteId || !c.resourceId) continue;
    const q = Number(c.qty);
    if (!(q > 0) || !Number.isFinite(q)) continue;
    const key = `${c.siteId}::${c.resourceId}`;
    inTransit.set(key, round3((inTransit.get(key) || 0) + q));
  }
  return inTransit;
}

/**
 * Plan deterministic construction delivery legs for all `state.nationConstructionSites`
 * with unmet material requirements (`required[res] > delivered[res]`), matched against
 * `state.nationStockpile` and completed extractor/industry locations via
 * `computeLogisticsMatchKernel`, without double-booking materials already in-transit.
 *
 * Pure read-only planning — does not mutate `state`.
 *
 * @param {object} state
 * @param {{ maxRadius?: number, hubX?: number, hubY?: number }} [opts={}]
 * @returns {Array<{
 *   siteId: string,
 *   buildingId: string,
 *   resourceId: string,
 *   qty: number,
 *   distance: number,
 *   travelDays: number,
 *   vehicleId: string
 * }>}
 */
export function planConstructionDeliveries(state, opts = {}) {
  if (!state || !Array.isArray(state.nationConstructionSites) || state.nationConstructionSites.length === 0) {
    return [];
  }

  const stockpile = state.nationStockpile && typeof state.nationStockpile === 'object'
    ? state.nationStockpile
    : {};
  const availableStock = {};
  const stockKeys = Object.keys(stockpile);
  for (let i = 0; i < stockKeys.length; i++) {
    const k = stockKeys[i];
    const v = Number(stockpile[k]);
    if (Number.isFinite(v) && v > 0) {
      availableStock[k] = v;
    }
  }

  const spec = getEraConvoySpec(state);
  const fleetBoost = getVehicleFleetBoost(state);
  const officeBoost = getConstructionOfficeBoost(state);
  const effectiveCapacity = round3(spec.capacity * fleetBoost.capacityMult * (1 + officeBoost.capacityBonus));
  const inTransit = computeInTransitMap(state);
  const maxRadius = typeof opts.maxRadius === 'number' && Number.isFinite(opts.maxRadius)
    ? opts.maxRadius
    : Infinity;
  const hubX = typeof opts.hubX === 'number' && Number.isFinite(opts.hubX) ? (opts.hubX | 0) : 0;
  const hubY = typeof opts.hubY === 'number' && Number.isFinite(opts.hubY) ? (opts.hubY | 0) : 0;

  const completedBuildings = Array.isArray(state.nationBuildings)
    ? state.nationBuildings.filter((b) => isCompletedBuilding(b))
    : [];

  // Collect ordered unmet (site, resource) requests grouped by resource for kernel matching
  const orderedRequests = [];
  const requestsByResource = new Map();

  for (let i = 0; i < state.nationConstructionSites.length; i++) {
    const site = state.nationConstructionSites[i];
    if (!site || !site.id || !site.required || typeof site.required !== 'object') continue;
    const delivered = site.delivered && typeof site.delivered === 'object' ? site.delivered : {};
    const resKeys = Object.keys(site.required);

    for (let k = 0; k < resKeys.length; k++) {
      const resourceId = resKeys[k];
      const req = Number(site.required[resourceId]) || 0;
      if (!(req > 0)) continue;
      const have = Number(delivered[resourceId]) || 0;
      const booked = inTransit.get(`${site.id}::${resourceId}`) || 0;
      const netNeed = round3(Math.max(0, req - have - booked));
      if (!(netNeed > 0)) continue;

      const avail = availableStock[resourceId] || 0;
      if (!(avail > 0)) continue;

      const reqEntry = {
        site,
        resourceId,
        netNeed,
        distance: -1,
      };
      orderedRequests.push(reqEntry);

      let list = requestsByResource.get(resourceId);
      if (!list) {
        list = [];
        requestsByResource.set(resourceId, list);
      }
      list.push(reqEntry);
    }
  }

  if (orderedRequests.length === 0) return [];

  // Run computeLogisticsMatchKernel per needed resource to find nearest source distance
  for (const [resourceId, reqList] of requestsByResource.entries()) {
    const avail = availableStock[resourceId] || 0;
    const kernelStock = Math.max(1, Math.ceil(avail));

    // Prefer completed extractors/industries that produce this resource, plus regional logistics hubs
    // (construction_office, storage_yard) alongside extractors.
    const producers = [];
    for (let j = 0; j < completedBuildings.length; j++) {
      const b = completedBuildings[j];
      const isHub = LOGISTICS_HUB_BUILDINGS.has(b.buildingId) && getBuildingLogisticsEfficiency(state, b) > 0;
      if (buildingProducesResource(b, resourceId) || isHub) {
        producers.push({ x: b.x | 0, y: b.y | 0, stock: kernelStock });
      }
    }

    let sources;
    if (producers.length > 0) {
      sources = producers;
    } else if (completedBuildings.length > 0) {
      // Fallback to nearest completed building acting as settlement depot
      sources = completedBuildings.map((b) => ({
        x: b.x | 0,
        y: b.y | 0,
        stock: kernelStock,
      }));
    } else {
      // Fallback to central stockpile hub when no completed buildings exist yet
      sources = [{ x: hubX, y: hubY, stock: kernelStock }];
    }

    const kernelSites = reqList.map((r) => ({
      x: r.site.x | 0,
      y: r.site.y | 0,
      need: r.netNeed,
    }));

    const packed = packNationLogisticsInput(kernelSites, sources);
    const matched = computeLogisticsMatchKernel({
      ...packed,
      maxRadius,
    });

    for (let i = 0; i < reqList.length; i++) {
      if (matched.assignedSource[i] !== -1) {
        reqList[i].distance = matched.distances[i];
      }
    }
  }

  // Emit deterministic delivery plan legs bounded by era convoy capacity and remaining stockpile
  const plan = [];
  for (let i = 0; i < orderedRequests.length; i++) {
    const r = orderedRequests[i];
    if (r.distance < 0) continue;

    const avail = availableStock[r.resourceId] || 0;
    if (!(avail > 0)) continue;

    const qty = round3(Math.min(r.netNeed, avail, effectiveCapacity));
    if (!(qty > 0)) continue;

    availableStock[r.resourceId] = round3(Math.max(0, avail - qty));
    const baseTravelDays = Math.max(1, Math.ceil(r.distance / spec.tilesPerDay));
    const travelDays = state.nationServices?.fuelStationActive
      ? Math.max(1, Math.round(baseTravelDays * 0.75))
      : baseTravelDays;

    plan.push({
      siteId: r.site.id,
      buildingId: r.site.buildingId,
      resourceId: r.resourceId,
      qty,
      distance: r.distance,
      travelDays,
      vehicleId: spec.vehicleId,
    });
  }

  return plan;
}

/**
 * Execute one daily Nation Construction Logistics tick:
 * 1. Advances existing `state.nationConvoys` (`daysRemaining -= 1`); any convoy reaching
 *    `daysRemaining <= 0` calls `deliverMaterialsToSite(state, convoy.siteId, convoy.resourceId, convoy.qty)`
 *    and is removed from `state.nationConvoys`.
 * 2. Plans new deliveries (up to `opts.maxActiveConvoys ?? 8` concurrent convoys), deducts
 *    dispatched quantities from `state.nationStockpile`, and pushes new convoy entries into
 *    `state.nationConvoys`.
 * 3. Returns `{ dispatched, delivered, activeConvoys: state.nationConvoys.length }`.
 *
 * @param {object} state
 * @param {{ maxActiveConvoys?: number, maxRadius?: number, hubX?: number, hubY?: number }} [opts={}]
 * @returns {{ dispatched: Array<object>, delivered: Array<object>, activeConvoys: number }}
 */
export function tickNationLogisticsDaily(state, opts = {}) {
  if (!state) {
    return { dispatched: [], delivered: [], activeConvoys: 0 };
  }

  initNationLogistics(state);

  const fleetBoost = getVehicleFleetBoost(state);
  const officeBoost = getConstructionOfficeBoost(state);
  const baseMaxActiveConvoys =
    typeof opts.maxActiveConvoys === 'number' && Number.isFinite(opts.maxActiveConvoys)
      ? Math.max(0, Math.floor(opts.maxActiveConvoys))
      : DEFAULT_MAX_ACTIVE_CONVOYS;
  const maxActiveConvoys = baseMaxActiveConvoys > 0
    ? baseMaxActiveConvoys + fleetBoost.extraConvoys + officeBoost.extraConvoys
    : 0;

  const delivered = [];
  const stillInTransit = [];

  // 1. Advance existing convoys and deliver any arriving today
  for (let i = 0; i < state.nationConvoys.length; i++) {
    const convoy = state.nationConvoys[i];
    if (!convoy) continue;
    convoy.daysRemaining = (Number(convoy.daysRemaining) || 0) - 1;

    if (convoy.daysRemaining <= 0) {
      const res = deliverMaterialsToSite(state, convoy.siteId, convoy.resourceId, convoy.qty);
      const surplus = round3(convoy.qty - res.delivered);
      if (surplus > 0) {
        if (!state.nationStockpile || typeof state.nationStockpile !== 'object') {
          state.nationStockpile = {};
        }
        state.nationStockpile[convoy.resourceId] = round3(
          (Number(state.nationStockpile[convoy.resourceId]) || 0) + surplus,
        );
      }
      delivered.push({
        convoyId: convoy.id,
        siteId: convoy.siteId,
        buildingId: convoy.buildingId,
        resourceId: convoy.resourceId,
        qty: convoy.qty,
        delivered: res.delivered,
        remaining: res.remaining,
        vehicleId: convoy.vehicleId,
      });
    } else {
      stillInTransit.push(convoy);
    }
  }

  state.nationConvoys = stillInTransit;

  // 2. Plan & dispatch new convoys, re-evaluating vehicle fleet boost per leg so small remainders
  // only boost the single convoy leg they actually pay wear for.
  const dispatched = [];
  const slots = Math.max(0, maxActiveConvoys - state.nationConvoys.length);

  if (slots > 0 && state.nationStockpile && typeof state.nationStockpile === 'object') {
    const spec = getEraConvoySpec(state);
    const plan = planConstructionDeliveries(state, opts);

    for (let i = 0; i < plan.length; i++) {
      const legBoost = getVehicleFleetBoost(state);
      const legMaxActive = baseMaxActiveConvoys > 0
        ? baseMaxActiveConvoys + legBoost.extraConvoys + officeBoost.extraConvoys
        : 0;
      if (state.nationConvoys.length >= legMaxActive) break;

      const leg = plan[i];
      const legCapacity = round3(spec.capacity * legBoost.capacityMult * (1 + officeBoost.capacityBonus));
      const avail = Number(state.nationStockpile[leg.resourceId]) || 0;
      const actualQty = round3(Math.min(leg.qty, legCapacity, avail));
      if (!(actualQty > 0)) continue;

      state.nationStockpile[leg.resourceId] = round3(Math.max(0, avail - actualQty));

      const availVehicles = Number(state.nationStockpile.vehicles) || 0;
      if (availVehicles > 0) {
        const wear = Math.min(availVehicles, VEHICLE_WEAR_PER_CONVOY);
        state.nationStockpile.vehicles = round3(Math.max(0, availVehicles - wear));
      }

      const convoy = {
        id: `nc_${state.nextNationConvoyId++}`,
        siteId: leg.siteId,
        buildingId: leg.buildingId,
        resourceId: leg.resourceId,
        qty: actualQty,
        distance: leg.distance,
        travelDays: leg.travelDays,
        daysRemaining: leg.travelDays,
        vehicleId: leg.vehicleId,
      };
      state.nationConvoys.push(convoy);
      dispatched.push(convoy);
    }
  }

  return {
    dispatched,
    delivered,
    activeConvoys: state.nationConvoys.length,
  };
}

/**
 * Summarize current Nation Construction Logistics state for HUD/telemetry display.
 *
 * @param {object} state
 * @returns {{
 *   activeConvoys: number,
 *   inTransitTons: number,
 *   pendingSites: number,
 *   convoyVehicleId: string,
 *   convoyCapacity: number
 * }}
 */
export function getLogisticsSummary(state) {
  const spec = getEraConvoySpec(state);
  const fleetBoost = getVehicleFleetBoost(state);
  const officeBoost = getConstructionOfficeBoost(state);
  const convoys = state && Array.isArray(state.nationConvoys) ? state.nationConvoys : [];

  let inTransitTons = 0;
  for (let i = 0; i < convoys.length; i++) {
    const q = Number(convoys[i] && convoys[i].qty);
    if (Number.isFinite(q) && q > 0) {
      inTransitTons += q;
    }
  }

  let pendingSites = 0;
  const sites = state && Array.isArray(state.nationConstructionSites)
    ? state.nationConstructionSites
    : [];
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i];
    if (!site || !site.required || typeof site.required !== 'object') continue;
    const delivered = site.delivered && typeof site.delivered === 'object' ? site.delivered : {};
    const keys = Object.keys(site.required);
    let unmet = false;
    for (let k = 0; k < keys.length; k++) {
      const resId = keys[k];
      const req = Number(site.required[resId]) || 0;
      const have = Number(delivered[resId]) || 0;
      if (req > have) {
        unmet = true;
        break;
      }
    }
    if (unmet) pendingSites++;
  }

  return {
    activeConvoys: convoys.length,
    inTransitTons: round3(inTransitTons),
    pendingSites,
    convoyVehicleId: spec.vehicleId,
    convoyCapacity: round3(spec.capacity * fleetBoost.capacityMult * (1 + officeBoost.capacityBonus)),
  };
}

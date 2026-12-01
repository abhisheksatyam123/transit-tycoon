/**
 * R4.1 local distribution offices (Workers & Resources style automatic short-range trucking).
 * Pure simulation module — no DOM, no Math.random, deterministic id order.
 *
 * Gated by the `distributionOffices` setting AND the `physicalResources` setting. When either is
 * off this module does nothing and never creates `state.distribution` or `building.storage`, so
 * baseline worlds and saves stay byte-identical.
 *
 * A completed distribution office (stage 3) runs three deterministic passes over the completed
 * buildings within its Manhattan radius (from building origins), in ascending building id order:
 *   1. producers -> consumers: outputs move to consumers that use them as recipe inputs and have room;
 *   2. producers -> warehouses: the remaining output surplus fills nearby warehouses (own cap);
 *   3. warehouses -> consumers: consumers are topped up from warehouse stock.
 * The total moved by one office per supply cycle is capped by its trucking capacity, scaled by the
 * office's staffing ratio when the `workforce` setting is on.
 */
import { BUILDING_RECIPES } from '../config/supplyChain.js';
import { needsEnabled, SHOP_RESOURCES, findShopsNear } from './citizenNeeds.js';
import { DIST_CAPACITY, DIST_RADIUS, LOGISTICS_BUILDING_BY_ID } from '../config/supplyBuildings.js';
import {
  STORAGE_CAP,
  SUPPLY_CYCLE_TICKS,
  physicalResourcesEnabled,
  recomputeStockpileAggregate,
} from './supplyChain.js';
import { workforceEnabled, staffingRatio } from './workforce.js';
import { getSetting } from './settings.js';
import { manhattan } from './state.js';

const OFFICE_ID = 'distribution_office';
const WAREHOUSE_ID = 'warehouse';

/** True when distribution offices are enabled for this state (setting on AND physical resources on). */
export function distributionEnabled(state) {
  return !!state && !!getSetting(state, 'distributionOffices') && physicalResourcesEnabled(state);
}

/** Lazily create and return a building's own storage object. */
function ensureStorage(building) {
  if (!building.storage || typeof building.storage !== 'object') building.storage = {};
  return building.storage;
}

/** Existing storage object of a building, or null (does not create one). */
function storageOf(building) {
  return building.storage && typeof building.storage === 'object' ? building.storage : null;
}

/** Stored quantity of `resId` (0 when the building has no storage). */
function stored(building, resId) {
  const s = storageOf(building);
  if (!s) return 0;
  const qty = s[resId];
  return typeof qty === 'number' && qty > 0 ? qty : 0;
}

/** Per-resource cap of a building: its spec `storageCap` (warehouse 400) or the global STORAGE_CAP. */
function capOf(building) {
  const spec = LOGISTICS_BUILDING_BY_ID[building.buildingId];
  if (spec && Number.isFinite(spec.storageCap) && spec.storageCap > 0) return spec.storageCap;
  return STORAGE_CAP;
}

/** Free room for `resId` in a building's storage. */
function roomFor(building, resId) {
  return Math.max(0, capOf(building) - stored(building, resId));
}

/** Add up to `qty`, respecting the building's cap; returns the units actually stored. */
function addTo(building, resId, qty) {
  if (!(qty > 0)) return 0;
  const storage = ensureStorage(building);
  const prev = typeof storage[resId] === 'number' && storage[resId] > 0 ? storage[resId] : 0;
  const next = Math.min(capOf(building), prev + qty);
  storage[resId] = next;
  return next - prev;
}

/** Remove up to `qty`; returns the units actually removed. */
function takeFrom(building, resId, qty) {
  const storage = storageOf(building);
  if (!storage || !(qty > 0)) return 0;
  const prev = typeof storage[resId] === 'number' && storage[resId] > 0 ? storage[resId] : 0;
  const take = Math.min(prev, qty);
  if (take > 0) storage[resId] = prev - take;
  return take;
}

/** Origin tile of a building (city buildings use originX/originY; tests may use x/y). */
function originOf(building) {
  const x = typeof building.originX === 'number' ? building.originX : (typeof building.x === 'number' ? building.x : null);
  const y = typeof building.originY === 'number' ? building.originY : (typeof building.y === 'number' ? building.y : null);
  return x === null || y === null ? null : { x, y };
}

/** Deterministic ascending order: numeric id first, array index as tie-breaker. */
function sortById(list) {
  list.sort((a, b) => (a.id - b.id) || (a.order - b.order));
  return list;
}

/** Collect completed buildings of the given buildingId, ordered by (id, array index). */
function collect(state, buildingId, ox, oy, radius) {
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== buildingId) continue;
    const origin = originOf(b);
    if (!origin) continue;
    if (manhattan(ox, oy, origin.x, origin.y) > radius) continue;
    out.push({ b, id: typeof b.id === 'number' ? b.id : Infinity, order: i });
  }
  return out;
}

/**
 * Run one distribution cycle (once per supply cycle, after `tickSupplyChain`).
 * No-op returning `{ran:false}` when the setting is off or it is not a cycle tick (`opts.force` skips
 * the tick gate, like `tickSupplyChain`).
 *
 * @param {object} state game state
 * @param {{force?:boolean}|null} [opts=null]
 * @returns {{ran:boolean, moved:Record<string,number>, totalMoved:number, byOffice:Record<number,number>}}
 */
export function tickDistribution(state, opts = null) {
  const none = { ran: false, moved: {}, totalMoved: 0, byOffice: {} };
  if (!state || !distributionEnabled(state)) return none;

  const force = !!(opts && opts.force);
  const tick = typeof state.tick === 'number' ? state.tick : 0;
  if (!force && tick % SUPPLY_CYCLE_TICKS !== 0) return none;

  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const offices = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== OFFICE_ID) continue;
    offices.push({ b, id: typeof b.id === 'number' ? b.id : Infinity, order: i });
  }
  if (offices.length === 0) return none; // enabled but no office: keep state.distribution absent
  sortById(offices);

  const dist = state.distribution && typeof state.distribution === 'object'
    ? state.distribution
    : (state.distribution = { moved: {}, lastCycleMoved: 0, byOffice: {} });
  dist.moved = {};
  dist.byOffice = {};
  let totalMoved = 0;

  for (let oi = 0; oi < offices.length; oi++) {
    const office = offices[oi].b;
    const origin = originOf(office);
    const officeKey = office.id != null ? office.id : 'office' + oi;
    dist.byOffice[officeKey] = 0;
    if (!origin) continue;

    const spec = LOGISTICS_BUILDING_BY_ID[office.buildingId] || {};
    const radius = Number.isFinite(spec.distRadius) ? spec.distRadius : DIST_RADIUS;
    const baseCap = Number.isFinite(spec.truckCapacity) ? spec.truckCapacity : DIST_CAPACITY;
    const ratio = workforceEnabled(state) ? staffingRatio(state, office.id) : 1;
    const safeRatio = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 1;
    let budget = Math.max(0, Math.round(baseCap * safeRatio));
    if (budget <= 0) continue;

    // Building sets inside the radius, each in ascending (id, array index) order.
    const warehouseEntries = collect(state, WAREHOUSE_ID, origin.x, origin.y, radius);
    const producers = [];
    const consumers = [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.stage !== 3) continue;
      const recipe = BUILDING_RECIPES[b.buildingId];
      if (!recipe) continue;
      const pos = originOf(b);
      if (!pos) continue;
      if (manhattan(origin.x, origin.y, pos.x, pos.y) > radius) continue;
      const entry = { b, id: typeof b.id === 'number' ? b.id : Infinity, order: i };
      if (recipe.outputs && Object.keys(recipe.outputs).length > 0) producers.push(entry);
      if (recipe.inputs && Object.keys(recipe.inputs).length > 0) consumers.push(entry);
    }
    sortById(warehouseEntries);
    sortById(producers);
    sortById(consumers);
    const warehouses = warehouseEntries.map((e) => e.b);

    // Move `want` units of `resId` from `from` to `to`, charging the office trucking budget.
    const move = (from, to, resId, want) => {
      if (budget <= 0 || !(want > 0)) return 0;
      const qty = Math.min(want, budget, stored(from, resId), roomFor(to, resId));
      if (!(qty > 0)) return 0;
      const got = addTo(to, resId, qty);
      if (got <= 0) return 0;
      takeFrom(from, resId, got);
      budget -= got;
      totalMoved += got;
      dist.moved[resId] = (dist.moved[resId] || 0) + got;
      dist.byOffice[officeKey] += got;
      return got;
    };

    // 1. Producers -> consumers that need the resource as an input and still have room.
    for (let ci = 0; ci < consumers.length; ci++) {
      if (budget <= 0) break;
      const consumer = consumers[ci].b;
      const recipe = BUILDING_RECIPES[consumer.buildingId];
      const inputKeys = Object.keys(recipe.inputs || {});
      for (let k = 0; k < inputKeys.length; k++) {
        if (budget <= 0) break;
        const resId = inputKeys[k];
        let need = roomFor(consumer, resId);
        for (let pi = 0; pi < producers.length && need > 0 && budget > 0; pi++) {
          const producer = producers[pi].b;
          if (producer === consumer) continue;
          const out = BUILDING_RECIPES[producer.buildingId].outputs || {};
          if (!(out[resId] > 0)) continue;
          need -= move(producer, consumer, resId, need);
        }
      }
    }

    // 1b. Producer surplus -> shops in the office radius (citizenNeeds); shops beat warehouses for food/goods.
    if (needsEnabled(state)) {
      for (let pi = 0; pi < producers.length; pi++) {
        if (budget <= 0) break;
        const producer = producers[pi].b;
        const outKeys = Object.keys(BUILDING_RECIPES[producer.buildingId].outputs || {});
        for (let k = 0; k < outKeys.length; k++) {
          if (budget <= 0) break;
          const resId = outKeys[k];
          if (!SHOP_RESOURCES.includes(resId)) continue;
          let want = stored(producer, resId);
          if (!(want > 0)) continue;
          const shops = findShopsNear(state, origin.x, origin.y, resId, radius);
          for (let si = 0; si < shops.length && want > 0 && budget > 0; si++) {
            want -= move(producer, shops[si], resId, want);
          }
        }
      }
    }

    // 2. Producer surplus -> warehouses (their own, larger per-resource cap).
    for (let pi = 0; pi < producers.length; pi++) {
      if (budget <= 0) break;
      const producer = producers[pi].b;
      const outKeys = Object.keys(BUILDING_RECIPES[producer.buildingId].outputs || {});
      for (let k = 0; k < outKeys.length; k++) {
        if (budget <= 0) break;
        const resId = outKeys[k];
        let want = stored(producer, resId);
        for (let wi = 0; wi < warehouses.length && want > 0 && budget > 0; wi++) {
          want -= move(producer, warehouses[wi], resId, want);
        }
      }
    }

    // 3. Warehouses -> consumers that still need inputs.
    for (let ci = 0; ci < consumers.length; ci++) {
      if (budget <= 0) break;
      const consumer = consumers[ci].b;
      const inputKeys = Object.keys(BUILDING_RECIPES[consumer.buildingId].inputs || {});
      for (let k = 0; k < inputKeys.length; k++) {
        if (budget <= 0) break;
        const resId = inputKeys[k];
        let need = roomFor(consumer, resId);
        for (let wi = 0; wi < warehouses.length && need > 0 && budget > 0; wi++) {
          need -= move(warehouses[wi], consumer, resId, need);
        }
      }
    }
  }

  dist.lastCycleMoved = totalMoved;
  // The stockpile is the aggregate view of all building storages (warehouses included).
  recomputeStockpileAggregate(state);

  return {
    ran: true,
    moved: { ...dist.moved },
    totalMoved,
    byOffice: { ...dist.byOffice },
  };
}

/**
 * Read-only snapshot of the distribution stats for the UI (zeros when the system never ran).
 * @param {object} state game state
 * @returns {{enabled:boolean, moved:Record<string,number>, lastCycleMoved:number, byOffice:Record<string,number>}}
 */
export function getDistributionSnapshot(state) {
  const d = state && state.distribution && typeof state.distribution === 'object' ? state.distribution : null;
  const moved = d && d.moved && typeof d.moved === 'object' ? { ...d.moved } : {};
  const byOffice = d && d.byOffice && typeof d.byOffice === 'object' ? { ...d.byOffice } : {};
  return {
    enabled: distributionEnabled(state),
    moved,
    lastCycleMoved: d && typeof d.lastCycleMoved === 'number' ? d.lastCycleMoved : 0,
    byOffice,
  };
}

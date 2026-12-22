/**
 * Typed Storage Enforcement & Direct Factory Connections (Wave 1 Track B).
 * Pure deterministic simulation module — ZERO DOM, ZERO Math.random, ZERO renderer/UI imports.
 */
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { BUILDING_RECIPES } from '../../config/industry/supplyChain.js';
import { getSetting } from '../core/settings.js';
import {
  CONDUIT_KIND_BY_CLASS,
  conduitKindForResource,
  tickExplicitFactoryConduits,
} from './factoryConduits.js';

export { CONDUIT_KIND_BY_CLASS, conduitKindForResource };

/** Default maximum quantity of a resource a non-storage building can hold. */
export const STORAGE_CAP = 100;

/**
 * Mapping from supply-chain resource id to its physical storage class:
 *   - 'aggregate': bulk dry ores & gravel (Aggregate Storage Yard)
 *   - 'open':      structural & heavy open-yard goods (Open Storage Yard)
 *   - 'covered':   weather-sensitive manufactured goods (Warehouse)
 *   - 'liquid':    fluids & chemicals (Liquid Tank Farm)
 *   - 'silo':      agricultural grain & crops (Grain Silo)
 */
export const RESOURCE_STORAGE_CLASS = Object.freeze({
  // aggregate
  coal: 'aggregate',
  iron_ore: 'aggregate',
  bauxite: 'aggregate',
  gravel: 'aggregate',
  asphalt: 'aggregate',
  // open
  steel: 'open',
  aluminum: 'open',
  concrete: 'open',
  vehicles: 'open',
  wood: 'open',
  boards: 'open',
  bricks: 'open',
  // covered
  electronics: 'covered',
  packaged_food: 'covered',
  consumer_goods: 'covered',
  clothes: 'covered',
  robotics: 'covered',
  // liquid
  fuel: 'liquid',
  water: 'liquid',
  sewage: 'liquid',
  crude_oil: 'liquid',
  chemicals: 'liquid',
  bitumen: 'liquid',
  // silo
  crops: 'silo',
  grain: 'silo',
  cement: 'silo',
});

/** Round to 3 decimal places to prevent floating-point drift in deterministic quantities. */
function round3(x) {
  return Math.round(x * 1000) / 1000;
}

/** True when Workers & Resources Republic Mode is enabled in `state`. */
function isRepublicMode(state) {
  return getSetting(state, 'republicMode') === true;
}

/** Resolve a city building's static spec, if any. */
function getSpec(building) {
  if (!building || !building.buildingId) return null;
  return CITY_BUILDING_BY_ID[building.buildingId] || null;
}

/** Return the storage class of a resource id, or `null` if unclassified. */
export function getResourceStorageClass(resId) {
  if (!resId || typeof resId !== 'string') return null;
  return Object.prototype.hasOwnProperty.call(RESOURCE_STORAGE_CLASS, resId)
    ? RESOURCE_STORAGE_CLASS[resId]
    : null;
}

/**
 * Resolve the effective storage class of a building.
 * - `warehouse` is backward-compatible (unrestricted: `null`) when `republicMode` is off,
 *   and acts as `'covered'` when `republicMode` is on.
 * - Typed storage buildings (`aggregate_yard`, `open_storage`, `liquid_tank_farm`, `grain_silo`)
 *   always report their `storageClass`.
 * - Non-storage buildings (mines, factories, etc.) return `null`.
 *
 * @param {object} building
 * @param {object|null} [state=null]
 * @returns {string|null}
 */
export function getBuildingStorageClass(building, state = null) {
  if (!building) return null;
  const republic = isRepublicMode(state);
  if (building.buildingId === 'warehouse' && !republic && !building.storageClass) {
    return null;
  }
  if (typeof building.storageClass === 'string' && building.storageClass.length > 0) {
    return building.storageClass;
  }
  const spec = getSpec(building);
  if (spec && typeof spec.storageClass === 'string' && spec.storageClass.length > 0) {
    return spec.storageClass;
  }
  return null;
}

/**
 * Return true if `building` is a dedicated storage facility (typed storage building or warehouse).
 *
 * @param {object} building
 * @param {object|null} [state=null]
 * @returns {boolean}
 */
export function isStorageBuilding(building, state = null) {
  if (!building) return false;
  if (building.buildingId === 'warehouse') return true;
  return getBuildingStorageClass(building, state) !== null;
}

/**
 * Return true if `building` is allowed to store `resId` given its storage class and `state`.
 *
 * @param {object} building
 * @param {string} resId
 * @param {object|null} [state=null]
 * @returns {boolean}
 */
export function canStoreResource(building, resId, state = null) {
  if (!building || !resId) return false;
  const bClass = getBuildingStorageClass(building, state);
  if (!bClass) return true;
  const rClass = getResourceStorageClass(resId);
  return rClass !== null && rClass === bClass;
}

/**
 * Compute total stored tonnage/units across all resource keys in `building.storage`.
 *
 * @param {object} building
 * @returns {number}
 */
export function totalStored(building) {
  if (!building || !building.storage || typeof building.storage !== 'object') return 0;
  let sum = 0;
  const keys = Object.keys(building.storage);
  for (let i = 0; i < keys.length; i++) {
    const qty = building.storage[keys[i]];
    if (typeof qty === 'number' && Number.isFinite(qty) && qty > 0) {
      sum += qty;
    }
  }
  return round3(sum);
}

/** Resolve the effective numeric storage cap for a building. */
function resolveStorageCap(building) {
  if (typeof building.totalStorageCap === 'number' && building.totalStorageCap > 0) {
    return building.totalStorageCap;
  }
  if (typeof building.storageCap === 'number' && building.storageCap > 0) {
    return building.storageCap;
  }
  const spec = getSpec(building);
  if (spec && typeof spec.totalStorageCap === 'number' && spec.totalStorageCap > 0) {
    return spec.totalStorageCap;
  }
  if (spec && typeof spec.storageCap === 'number' && spec.storageCap > 0) {
    return spec.storageCap;
  }
  return STORAGE_CAP;
}

/**
 * Return the remaining free storage room for `resId` in `building`.
 * - Returns `0` if `canStoreResource(building, resId, state)` is false.
 * - Under `republicMode` (or for dedicated typed storage buildings), enforces a shared
 *   total tonnage cap (`cap - totalStored(building)`).
 * - Outside `republicMode` for factories and backward-compatible `warehouse`, enforces
 *   the legacy per-resource cap (`cap - current[resId]`).
 *
 * @param {object} building
 * @param {string} resId
 * @param {object|null} [state=null]
 * @returns {number}
 */
export function freeStorageRoom(building, resId, state = null) {
  if (!building || !resId) return 0;
  if (!canStoreResource(building, resId, state)) return 0;

  const cap = resolveStorageCap(building);
  const republic = isRepublicMode(state);
  const spec = getSpec(building);
  const isTypedNonWarehouse = building.buildingId !== 'warehouse' && Boolean(
    (typeof building.storageClass === 'string' && building.storageClass.length > 0) ||
    (spec && typeof spec.storageClass === 'string' && spec.storageClass.length > 0),
  );

  if (republic || isTypedNonWarehouse) {
    return Math.max(0, round3(cap - totalStored(building)));
  }

  const current = (building.storage && typeof building.storage[resId] === 'number' && building.storage[resId] > 0)
    ? building.storage[resId]
    : 0;
  return Math.max(0, round3(cap - current));
}

/** Extract axis-aligned tile bounding box `[x1, x2) x [y1, y2)` for a building. */
function buildingBounds(b) {
  if (!b) return null;
  const x = typeof b.originX === 'number' ? b.originX : (typeof b.x === 'number' ? b.x : null);
  const y = typeof b.originY === 'number' ? b.originY : (typeof b.y === 'number' ? b.y : null);
  if (x === null || y === null) return null;
  const spec = getSpec(b);
  const w = (typeof b.w === 'number' && b.w > 0) ? b.w : (spec && spec.w > 0 ? spec.w : 1);
  const h = (typeof b.h === 'number' && b.h > 0) ? b.h : (spec && spec.h > 0 ? spec.h : 1);
  return { x1: x, y1: y, x2: x + w, y2: y + h };
}

/**
 * Return true when two buildings have footprints that touch orthogonally along an edge
 * (gap = 0 tiles between edges; corner-only diagonal touch returns false).
 *
 * @param {object} a
 * @param {object} b
 * @returns {boolean}
 */
export function areBuildingsEdgeAdjacent(a, b) {
  if (!a || !b || a === b) return false;
  const ba = buildingBounds(a);
  const bb = buildingBounds(b);
  if (!ba || !bb) return false;
  const touchH = (ba.x2 === bb.x1 || bb.x2 === ba.x1) && Math.min(ba.y2, bb.y2) > Math.max(ba.y1, bb.y1);
  if (touchH) return true;
  const touchV = (ba.y2 === bb.y1 || bb.y2 === ba.y1) && Math.min(ba.x2, bb.x2) > Math.max(ba.x1, bb.x1);
  return touchV;
}

/** Lazily ensure `building.storage` exists. */
function ensureStorage(building) {
  if (!building.storage || typeof building.storage !== 'object') building.storage = {};
  return building.storage;
}

/** Move as much of `resId` as fits from `src` to `dst`, recording the move if > 0. */
function transferResource(src, dst, resId, state, moves) {
  if (!src || !dst || src === dst) return 0;
  const srcStore = src.storage;
  if (!srcStore || typeof srcStore !== 'object') return 0;
  const avail = srcStore[resId] || 0;
  if (!(avail > 0)) return 0;
  const room = freeStorageRoom(dst, resId, state);
  if (!(room > 0)) return 0;
  const qty = round3(Math.min(avail, room));
  if (!(qty > 0)) return 0;

  srcStore[resId] = round3(Math.max(0, avail - qty));
  const dstStore = ensureStorage(dst);
  dstStore[resId] = round3((dstStore[resId] || 0) + qty);
  moves.push({
    fromId: src.id != null ? src.id : null,
    toId: dst.id != null ? dst.id : null,
    resId,
    amount: qty,
  });
  return qty;
}

/**
 * Deterministically transfer goods across direct edge-adjacent factory connections
 * (gap = 0 tiles orthogonally between completed `stage === 3` building footprints),
 * processed strictly in ascending building ID order:
 *   1. Producer outputs -> edge-adjacent consuming factories
 *   2. Producer outputs -> edge-adjacent matching-class storage buildings
 *   3. Storage buildings -> edge-adjacent consuming factories
 *
 * @param {object} state game state
 * @returns {{transferred:number, moves:{fromId:number|null, toId:number|null, resId:string, amount:number}[]}}
 */
export function tickFactoryConnections(state) {
  if (!state || !Array.isArray(state.cityBuildings) || state.cityBuildings.length < 2) {
    return { transferred: 0, moves: [] };
  }

  const completed = [];
  for (let i = 0; i < state.cityBuildings.length; i++) {
    const b = state.cityBuildings[i];
    if (!b || b.stage !== 3) continue;
    completed.push({
      b,
      id: typeof b.id === 'number' ? b.id : Infinity,
      order: i,
    });
  }

  if (completed.length < 2) {
    return { transferred: 0, moves: [] };
  }

  completed.sort((x, y) => (x.id - y.id) || (x.order - y.order));

  // Precompute edge-adjacent neighbor lists in ascending building ID order.
  const n = completed.length;
  const neighbors = new Array(n);
  for (let i = 0; i < n; i++) neighbors[i] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (areBuildingsEdgeAdjacent(completed[i].b, completed[j].b)) {
        neighbors[i].push(completed[j].b);
        neighbors[j].push(completed[i].b);
      }
    }
  }

  const moves = [];
  let transferred = 0;

  // Pass 1: Producer outputs -> edge-adjacent consuming factories.
  for (let i = 0; i < n; i++) {
    const src = completed[i].b;
    const adj = neighbors[i];
    if (adj.length === 0 || !src.storage) continue;
    const recipe = BUILDING_RECIPES[src.buildingId];
    if (!recipe || !recipe.outputs) continue;
    const outKeys = Object.keys(recipe.outputs).sort();
    for (let k = 0; k < outKeys.length; k++) {
      const resId = outKeys[k];
      if (!((src.storage[resId] || 0) > 0)) continue;
      for (let m = 0; m < adj.length; m++) {
        const dst = adj[m];
        const dstRecipe = BUILDING_RECIPES[dst.buildingId];
        if (!dstRecipe || !dstRecipe.inputs || !(dstRecipe.inputs[resId] > 0)) continue;
        transferred += transferResource(src, dst, resId, state, moves);
        if (!((src.storage[resId] || 0) > 0)) break;
      }
    }
  }

  // Pass 2: Producer outputs -> edge-adjacent matching-class storage buildings.
  for (let i = 0; i < n; i++) {
    const src = completed[i].b;
    const adj = neighbors[i];
    if (adj.length === 0 || !src.storage) continue;
    const recipe = BUILDING_RECIPES[src.buildingId];
    if (!recipe || !recipe.outputs) continue;
    const outKeys = Object.keys(recipe.outputs).sort();
    for (let k = 0; k < outKeys.length; k++) {
      const resId = outKeys[k];
      if (!((src.storage[resId] || 0) > 0)) continue;
      for (let m = 0; m < adj.length; m++) {
        const dst = adj[m];
        if (!isStorageBuilding(dst, state)) continue;
        if (!canStoreResource(dst, resId, state)) continue;
        transferred += transferResource(src, dst, resId, state, moves);
        if (!((src.storage[resId] || 0) > 0)) break;
      }
    }
  }

  // Pass 3: Storage buildings -> edge-adjacent consuming factories.
  for (let i = 0; i < n; i++) {
    const src = completed[i].b;
    const adj = neighbors[i];
    if (adj.length === 0 || !src.storage) continue;
    if (!isStorageBuilding(src, state)) continue;
    const resKeys = Object.keys(src.storage).sort();
    for (let k = 0; k < resKeys.length; k++) {
      const resId = resKeys[k];
      if (!((src.storage[resId] || 0) > 0)) continue;
      for (let m = 0; m < adj.length; m++) {
        const dst = adj[m];
        const dstRecipe = BUILDING_RECIPES[dst.buildingId];
        if (!dstRecipe || !dstRecipe.inputs || !(dstRecipe.inputs[resId] > 0)) continue;
        transferred += transferResource(src, dst, resId, state, moves);
        if (!((src.storage[resId] || 0) > 0)) break;
      }
    }
  }

  // Pass 4: Explicit factory conduits (bulk conveyors & fluid pipelines), only when links exist.
  if (state.factoryConduits?.links?.length > 0) {
    const conduitRes = tickExplicitFactoryConduits(state);
    if (conduitRes && conduitRes.transferred > 0) {
      transferred += conduitRes.transferred;
      for (let i = 0; i < conduitRes.moves.length; i++) {
        moves.push(conduitRes.moves[i]);
      }
    }
  }

  return { transferred: round3(transferred), moves };
}

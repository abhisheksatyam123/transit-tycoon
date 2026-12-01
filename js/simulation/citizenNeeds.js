/**
 * R6 Citizen consumption (Workers & Resources style, docs/SPEC_COUNTRY_MANAGEMENT.md section 4).
 *
 * Residents eat food and use goods that shops hold. Shops are completed `commercial` city
 * buildings; they must be refilled by freight (supplyFreightBridge) or local distribution
 * (distribution.js) — this module only consumes what is there and reports the satisfaction.
 *
 * Gated by the `citizenNeeds` setting (Republic preset turns it on). With the setting off
 * `updateCitizenNeeds()` returns null, `state.citizenNeeds` is never created and shops accept
 * nothing, so every game behaves exactly as before.
 *
 * Storage modes:
 *  - `physicalResources` on: each shop holds `building.storage[resId]`, capped at `SHOP_CAP`;
 *    `shopAcceptsResource()` / `creditShop()` are the hooks for the freight bridge and the
 *    distribution offices (both files are owned by other systems, see the report).
 *  - `physicalResources` off: shops draw from the global `state.supplyChain.stockpile`; a shop
 *    "has" whatever the stockpile has and no `building.storage` is created.
 *
 * Pure and deterministic: no Math.random, no DOM; sources and shops are processed in ascending
 * id order with distance ties broken by id.
 */
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { getSetting } from './settings.js';
import { physicalResourcesEnabled } from './supplyChain.js';
import { manhattan } from './state.js';

/** Max Manhattan distance (tiles) from a residence (or town centre) to a shop. */
export const SHOP_RADIUS = 12;

/** Max units of one resource a single shop can hold (matches supplyChain.STORAGE_CAP). */
export const SHOP_CAP = 100;

/** Units of packaged food consumed per 100 residents per month (1000 pop -> 40 a month). */
export const FOOD_PER_100 = 4;

/** Units of consumer goods consumed per 100 residents per month (1000 pop -> 30 a month). */
export const GOODS_PER_100 = 3;

/** Resources a shop stocks. Order is the order they are consumed in. */
export const SHOP_RESOURCES = Object.freeze(['packaged_food', 'consumer_goods']);

/** True when the citizen-needs model is enabled for this state. */
export function needsEnabled(state) {
  return !!getSetting(state, 'citizenNeeds');
}

/** Numeric id for deterministic ordering (missing ids last). */
function idOf(record) {
  return record && typeof record.id === 'number' ? record.id : Infinity;
}

/** Ascending-id comparator that never returns NaN for missing ids. */
function byId(a, b) {
  const ia = idOf(a);
  const ib = idOf(b);
  return ia === ib ? 0 : (ia < ib ? -1 : 1);
}

/** Completed commercial city building. */
function isShopBuilding(building) {
  if (!building || building.stage !== 3) return false;
  const spec = CITY_BUILDING_BY_ID[building.buildingId];
  const category = building.category || (spec && spec.category);
  return category === 'commercial';
}

/** Stored units of `resId` in a shop's own storage (0 when absent). */
function storedInShop(building, resId) {
  const storage = building && building.storage;
  if (!storage || typeof storage !== 'object') return 0;
  const n = Number(storage[resId]);
  return Number.isFinite(n) && n > 0 ? Math.min(SHOP_CAP, n) : 0;
}

/**
 * Whether `building` is a shop that can take more units of `resId` right now.
 * Only meaningful with per-building storage: returns false when `citizenNeeds` or
 * `physicalResources` is off so no caller can create shop storage in a baseline game.
 *
 * @param {object} state game state
 * @param {object} building city building record
 * @param {string} resId supply-chain resource id
 * @returns {boolean}
 */
export function shopAcceptsResource(state, building, resId) {
  if (!needsEnabled(state) || !physicalResourcesEnabled(state)) return false;
  if (!isShopBuilding(building)) return false;
  if (!SHOP_RESOURCES.includes(resId)) return false;
  return storedInShop(building, resId) < SHOP_CAP;
}

/**
 * Deliver `qty` units of `resId` into a shop's own storage, capped at `SHOP_CAP` per resource.
 * Unconditional storage write (callers gate it), but a no-op returning 0 unless the shop and the
 * setting are valid — it never creates storage in a game where citizen needs or physical
 * resources are off.
 *
 * @param {object} state game state
 * @param {object} building city building record
 * @param {string} resId supply-chain resource id
 * @param {number} qty units to store
 * @returns {number} units actually stored (0 when full or not a shop)
 */
export function creditShop(state, building, resId, qty) {
  if (!state || !building || !resId) return 0;
  if (!needsEnabled(state) || !physicalResourcesEnabled(state)) return 0;
  if (!isShopBuilding(building) || !SHOP_RESOURCES.includes(resId)) return 0;
  const add = Number(qty);
  if (!Number.isFinite(add) || add <= 0) return 0;
  if (!building.storage || typeof building.storage !== 'object') building.storage = {};
  const prev = storedInShop(building, resId);
  const next = Math.min(SHOP_CAP, prev + add);
  building.storage[resId] = next;
  return next - prev;
}

/**
 * Shops within `radius` (Manhattan) of `(x, y)` that stock `resId`, nearest first, tie by id.
 * Pure: does not mutate `state`. Used by this module and by the freight/distribution hooks.
 *
 * @param {object} state game state
 * @param {number} x tile x
 * @param {number} y tile y
 * @param {string} resId supply-chain resource id
 * @param {number} [radius] max Manhattan distance (default `SHOP_RADIUS`)
 * @returns {object[]} shop building records
 */
export function findShopsNear(state, x, y, resId, radius = SHOP_RADIUS) {
  const out = [];
  if (!state || !SHOP_RESOURCES.includes(resId)) return out;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!isShopBuilding(b)) continue;
    const bx = typeof b.originX === 'number' ? b.originX : 0;
    const by = typeof b.originY === 'number' ? b.originY : 0;
    const d = manhattan(x, y, bx, by);
    if (d > radius) continue;
    out.push({ b, d, id: typeof b.id === 'number' ? b.id : Infinity });
  }
  out.sort((a, b) => (a.d - b.d) || (a.id === b.id ? 0 : (a.id < b.id ? -1 : 1)));
  return out.map((e) => e.b);
}

/**
 * Nearest shop within `radius` of `(x, y)` that can still take `resId` (single result for the
 * freight bridge, which picks one building per delivery). Null when none has room.
 *
 * @param {object} state game state
 * @param {number} x tile x
 * @param {number} y tile y
 * @param {string} resId supply-chain resource id
 * @param {number} [radius] max Manhattan distance (default `SHOP_RADIUS`)
 * @returns {object|null} shop building record
 */
export function findShopNear(state, x, y, resId, radius = SHOP_RADIUS) {
  const shops = findShopsNear(state, x, y, resId, radius);
  for (let i = 0; i < shops.length; i++) {
    if (shopAcceptsResource(state, shops[i], resId)) return shops[i];
  }
  return null;
}

/** Units one population pool consumes per month (rounded, so storage stays integral). */
function demandFor(pop, per100) {
  const p = Number(pop);
  if (!Number.isFinite(p) || p <= 0) return 0;
  return Math.max(0, Math.round((p * per100) / 100));
}

/** Satisfaction ratio 0..1; a zero demand counts as fully satisfied. */
function satisfaction(supplied, demand) {
  if (!(demand > 0)) return 1;
  const r = supplied / demand;
  return r < 0 ? 0 : (r > 1 ? 1 : r);
}

/**
 * Buy up to `demand` units of `resId` from the nearest shops in reach.
 * Physical mode removes from the shop's storage; global mode removes from the stockpile
 * (every shop "has" the stockpile, so the pool is shared and never goes negative).
 *
 * @returns {number} units bought
 */
function buyFromShops(state, x, y, resId, demand, physical, stockpile) {
  if (!(demand > 0)) return 0;
  const shops = findShopsNear(state, x, y, resId, SHOP_RADIUS);
  let left = demand;
  let got = 0;
  for (let i = 0; i < shops.length && left > 0; i++) {
    const shop = shops[i];
    if (physical) {
      const have = storedInShop(shop, resId);
      const take = Math.min(left, have);
      if (take <= 0) continue;
      shop.storage[resId] = have - take;
      left -= take;
      got += take;
    } else {
      if (!stockpile) break;
      const have = Number(stockpile[resId]);
      const avail = Number.isFinite(have) && have > 0 ? have : 0;
      const take = Math.min(left, avail);
      if (take <= 0) break;
      stockpile[resId] = avail - take;
      left -= take;
      got += take;
    }
  }
  return got;
}

/** Resident sources: completed residential city buildings (pop > 0) then towns (population > 0), id order. */
function collectSources(state) {
  const out = [];
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const ordered = buildings.filter((b) => b && b.stage === 3).sort(byId);
  for (let i = 0; i < ordered.length; i++) {
    const b = ordered[i];
    if (isShopBuilding(b)) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    const pop = typeof b.pop === 'number' ? b.pop : (spec ? spec.pop : 0);
    if (!(pop > 0)) continue;
    const x = typeof b.originX === 'number' ? b.originX : 0;
    const y = typeof b.originY === 'number' ? b.originY : 0;
    out.push({ kind: 'building', id: b.id, x, y, pop });
  }
  const towns = Array.isArray(state.towns) ? state.towns.slice() : [];
  towns.sort(byId);
  for (let i = 0; i < towns.length; i++) {
    const t = towns[i];
    if (!t) continue;
    const pop = typeof t.population === 'number' ? t.population : 0;
    if (!(pop > 0)) continue;
    out.push({ kind: 'town', id: t.id, x: typeof t.x === 'number' ? t.x : 0, y: typeof t.y === 'number' ? t.y : 0, pop });
  }
  return out;
}

/**
 * Monthly citizen consumption. No-op returning null when the `citizenNeeds` setting is off.
 *
 * Creates `state.citizenNeeds`:
 * ```
 * { year, month,
 *   food:  { demand, supplied },
 *   goods: { demand, supplied },
 *   byTown:      { [townId]:     { food: 0..1, goods: 0..1 } },
 *   byBuilding:  { [buildingId]: { food: 0..1, goods: 0..1 } } }
 * ```
 *
 * @param {object} state game state
 * @returns {object|null} the new record
 */
export function updateCitizenNeeds(state) {
  if (!state || !needsEnabled(state)) return null;

  const physical = physicalResourcesEnabled(state);
  const sc = state.supplyChain;
  const stockpile = !physical && sc && sc.stockpile && typeof sc.stockpile === 'object' ? sc.stockpile : null;

  const date = state.date && typeof state.date === 'object' ? state.date : {};
  const record = {
    year: typeof date.year === 'number' ? date.year : 0,
    month: typeof date.month === 'number' ? date.month : 0,
    food: { demand: 0, supplied: 0 },
    goods: { demand: 0, supplied: 0 },
    byTown: {},
    byBuilding: {},
  };

  const sources = collectSources(state);
  for (let i = 0; i < sources.length; i++) {
    const src = sources[i];
    const foodDemand = demandFor(src.pop, FOOD_PER_100);
    const goodsDemand = demandFor(src.pop, GOODS_PER_100);
    const foodSupplied = buyFromShops(state, src.x, src.y, 'packaged_food', foodDemand, physical, stockpile);
    const goodsSupplied = buyFromShops(state, src.x, src.y, 'consumer_goods', goodsDemand, physical, stockpile);

    record.food.demand += foodDemand;
    record.food.supplied += foodSupplied;
    record.goods.demand += goodsDemand;
    record.goods.supplied += goodsSupplied;

    const sat = { food: satisfaction(foodSupplied, foodDemand), goods: satisfaction(goodsSupplied, goodsDemand) };
    if (src.kind === 'town') record.byTown[String(src.id)] = sat;
    else record.byBuilding[String(src.id)] = sat;
  }

  state.citizenNeeds = record;
  return record;
}

function clamp100(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : (v > 100 ? 100 : v);
}

/**
 * Needs score (0..100, average of food and goods satisfaction) of one town from the last
 * monthly pass. 100 before the first pass (no penalty at game start).
 *
 * @param {object} state game state
 * @param {number|string} townId town id
 * @returns {number}
 */
export function townNeedsScore(state, townId) {
  const rec = state && state.citizenNeeds;
  const byTown = rec && rec.byTown;
  const t = byTown ? byTown[String(townId)] : null;
  if (!t || !Number.isFinite(t.food) || !Number.isFinite(t.goods)) return 100;
  return clamp100(Math.round(((t.food + t.goods) / 2) * 100));
}

/**
 * Citywide needs score (0..100): the mean of every recorded source (residential buildings and
 * towns), each contributing the average of its food and goods satisfaction. 100 before the
 * first monthly pass.
 *
 * @param {object} state game state
 * @returns {number}
 */
export function cityNeedsScore(state) {
  const rec = state && state.citizenNeeds;
  if (!rec) return 100;
  let sum = 0;
  let n = 0;
  const groups = [rec.byBuilding, rec.byTown];
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g];
    if (!group || typeof group !== 'object') continue;
    const keys = Object.keys(group).sort();
    for (let i = 0; i < keys.length; i++) {
      const e = group[keys[i]];
      if (!e || !Number.isFinite(e.food) || !Number.isFinite(e.goods)) continue;
      sum += (e.food + e.goods) / 2;
      n++;
    }
  }
  if (n === 0) return 100;
  return clamp100(Math.round((sum / n) * 100));
}

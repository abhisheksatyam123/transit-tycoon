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
import { staffingRatio, workforceEnabled } from './workforce.js';
import { powerRatio, powerGridEnabled } from './powerGrid.js';
import { recomputeHeatingNetwork } from './heatingNetwork.js';
import { townHousePopulation } from './towns.js';

/** Max Manhattan distance (tiles) from a residence (or town centre) to a shop. */
export const SHOP_RADIUS = 12;

/** Max units of one resource a single shop can hold (matches supplyChain.STORAGE_CAP). */
export const SHOP_CAP = 100;

/** Units of packaged food consumed per 100 residents per month (1000 pop -> 40 a month). */
export const FOOD_PER_100 = 4;

/** Units of consumer goods consumed per 100 residents per month (1000 pop -> 30 a month). */
export const GOODS_PER_100 = 3;

/** Units of clothes consumed per 100 residents per month in Republic Mode (1000 pop -> 20 a month). */
export const CLOTHES_PER_100 = 2;

/** Units of clothes consumed per 100 residents per winter month in Republic Mode (1000 pop -> 30 a month). */
export const CLOTHES_WINTER_PER_100 = 3;

/** Max winter cold penalty points mitigated when citizens have full clothes satisfaction (Republic Mode). */
export const WINTER_CLOTHES_MITIGATION_MAX = 10;

/** Resources a shop stocks in classic mode. Order is the order they are consumed in. */
export const SHOP_RESOURCES = Object.freeze(['packaged_food', 'consumer_goods']);

/** Resources a shop stocks in Republic Mode (adds domestic clothes sink). */
export const REPUBLIC_SHOP_RESOURCES = Object.freeze(['packaged_food', 'consumer_goods', 'clothes']);

/** Active shop resources for this game state. */
export function shopResourcesForState(state) {
  return isRepublicMode(state) ? REPUBLIC_SHOP_RESOURCES : SHOP_RESOURCES;
}

/** Default resident heating capacity of a staffed/running coal CHP or heating plant. */
export const HEATING_PLANT_CAPACITY = 1500;

/** Manhattan spatial coverage radius (tiles) for a dedicated district heating plant. */
export const HEATING_PLANT_RADIUS = 18;

/** Manhattan spatial coverage radius (tiles) for a coal power plant's CHP heating. */
export const COAL_PLANT_HEATING_RADIUS = 14;

/** Max happiness/needs penalty points in winter when heatingRatio === 0 (Republic Mode). */
export const WINTER_COLD_PENALTY_MAX = 30;

/** Max health penalty points in winter when heatingRatio === 0 (Republic Mode). */
export const WINTER_HEALTH_PENALTY_MAX = 20;

/** Max happiness/health penalty points when municipal wasteRatio === 0 (Republic Mode). */
export const WASTE_PENALTY_MAX = 12;

/** Minimum municipal waste generated before uncollected waste applies a happiness/health penalty. */
export const WASTE_PENALTY_THRESHOLD = 25;

/** Max citizenNeeds penalty points when residential homes have 0% power (Republic Mode). */
export const BLACKOUT_PENALTY_MAX = 20;

/** Max citizenNeeds penalty points when residential homes have 0% water (Republic Mode). */
export const WATER_SHORTAGE_PENALTY_MAX = 18;

/** Max health penalty points when residential homes have 0% water (Republic Mode). */
export const WATER_HEALTH_PENALTY_MAX = 15;

/** Max citizenNeeds penalty points when sewage is untreated (Republic Mode). */
export const SEWAGE_PENALTY_MAX = 12;

/** Max health penalty points when sewage is untreated (Republic Mode). */
export const SEWAGE_HEALTH_PENALTY_MAX = 14;

/** True when the citizen-needs model is enabled for this state. */
export function needsEnabled(state) {
  return !!getSetting(state, 'citizenNeeds');
}

/**
 * True during Northern Hemisphere winter heating months (1-indexed: Nov=11, Dec=12, Jan=1, Feb=2, Mar=3).
 * @param {number} month 1-indexed calendar month (1..12)
 * @returns {boolean}
 */
export function isWinterMonth(month) {
  const m = Math.floor(Number(month));
  if (!Number.isFinite(m)) return false;
  return m === 11 || m === 12 || m === 1 || m === 2 || m === 3;
}

/**
 * Maps citizen happiness (0..100) to a worker productivity multiplier in [0.5, 1.0].
 * @param {number} happiness
 * @returns {number}
 */
export function happinessProductivityFactor(happiness) {
  const h = clamp100(Number(happiness));
  return 0.5 + (0.5 * h) / 100;
}

function isRepublicMode(state) {
  return getSetting(state, 'republicMode') === true;
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : (n > 1 ? 1 : n);
}

/** Resolve 1-indexed calendar month (1..12) from state.date.month (0..11 in date.js, or 12 if 1-indexed). */
function calendarMonthOf(date) {
  const raw = date && typeof date.month === 'number' ? Math.floor(date.month) : 0;
  if (!Number.isFinite(raw)) return 1;
  if (raw === 12) return 12;
  if (raw >= 0 && raw <= 11) return raw + 1;
  return raw;
}

function isHeatingBuilding(building) {
  if (!building || typeof building !== 'object') return false;
  if (typeof building.stage === 'number' ? building.stage !== 3 : building.completed !== true) return false;
  const id = building.buildingId;
  if (id === 'coal_power_plant' || id === 'heating_plant' || id === 'district_heating_plant') return true;
  const spec = id ? CITY_BUILDING_BY_ID[id] : null;
  if (typeof building.heatingCapacity === 'number' && building.heatingCapacity > 0) return true;
  if (spec && typeof spec.heatingCapacity === 'number' && spec.heatingCapacity > 0) return true;
  return false;
}

/** Per-building power ratio (0..1) from state.powerGrid.byBuilding (1 when untracked/grid off). */
function residentialPowerRatioFor(state, buildingId) {
  const byBld = state && state.powerGrid && state.powerGrid.byBuilding;
  if (!byBld || !Object.prototype.hasOwnProperty.call(byBld, buildingId)) return 1;
  return clamp01(byBld[buildingId]);
}

/** Per-building water ratio (0..1) from state.waterNetwork.byBuilding (1 when untracked/water off). */
function residentialWaterRatioFor(state, buildingId) {
  const byBld = state && state.waterNetwork && state.waterNetwork.byBuilding;
  if (!byBld || !Object.prototype.hasOwnProperty.call(byBld, buildingId)) return 1;
  return clamp01(byBld[buildingId]);
}

/**
 * Compute spatial winter thermal heating coverage ratio (0..1) from powered/staffed
 * `heating_plant` (radius 18) and `coal_power_plant` (radius 14) buildings relative to
 * resident population. Unpowered homes lose heating effectiveness proportionally to powerRatio.
 */
function computeWinterHeatingRatio(state, totalPop) {
  if (!(totalPop > 0)) return 1;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const hn = recomputeHeatingNetwork(state);
  if (!hn) return 0;

  const resTargets = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || isShopBuilding(b)) continue;
    const resSpec = b.buildingId ? CITY_BUILDING_BY_ID[b.buildingId] : null;
    const bPop = typeof b.pop === 'number' ? b.pop : (resSpec && typeof resSpec.pop === 'number' ? resSpec.pop : 0);
    if (!(bPop > 0)) continue;
    resTargets.push({
      id: idOf(b),
      rawId: b.id,
      pop: bPop,
      power: residentialPowerRatioFor(state, b.id),
    });
  }

  if (resTargets.length > 0) {
    resTargets.sort((a, b) => (a.id === b.id ? 0 : (a.id < b.id ? -1 : 1)));
    let coveredPop = 0;
    let demandPop = 0;
    const byB = hn.byBuilding || {};
    for (let i = 0; i < resTargets.length; i++) {
      const target = resTargets[i];
      demandPop += target.pop;
      const heat = target.rawId != null && Object.prototype.hasOwnProperty.call(byB, target.rawId)
        ? clamp01(byB[target.rawId])
        : 0;
      // Unpowered homes lose heating effectiveness proportionally to their powerRatio.
      coveredPop += target.pop * heat * target.power;
    }
    return demandPop > 0 ? Math.round(clamp01(coveredPop / demandPop) * 1000) / 1000 : 1;
  }

  // No Republic residential cityBuildings yet (Day-1 starter floor): scope heating demand to
  // HEATING_PLANT_CAPACITY so 1 active plant covers starter needs without distant background
  // OpenTTD town population tanking winter heatingRatio.
  let totalCap = 0;
  if (Array.isArray(hn.networks)) {
    for (let i = 0; i < hn.networks.length; i++) {
      totalCap += Number(hn.networks[i]?.supply) || 0;
    }
  }
  return totalCap > 0 ? Math.round(clamp01(totalCap / HEATING_PLANT_CAPACITY) * 1000) / 1000 : 0;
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
  if (!shopResourcesForState(state).includes(resId)) return false;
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
  if (!isShopBuilding(building) || !shopResourcesForState(state).includes(resId)) return 0;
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
  if (!state || !shopResourcesForState(state).includes(resId)) return out;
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
    const pop = townHousePopulation(state, t);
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

  const republic = isRepublicMode(state);
  const date = state.date && typeof state.date === 'object' ? state.date : {};
  const winter = republic ? isWinterMonth(calendarMonthOf(date)) : false;
  const record = {
    year: typeof date.year === 'number' ? date.year : 0,
    month: typeof date.month === 'number' ? date.month : 0,
    food: { demand: 0, supplied: 0 },
    goods: { demand: 0, supplied: 0 },
    byTown: {},
    byBuilding: {},
  };
  if (republic) {
    record.clothes = { demand: 0, supplied: 0 };
  }

  const sources = collectSources(state);
  let totalPop = 0;
  let resUtilPop = 0;
  let resPowerWeighted = 0;
  let resWaterWeighted = 0;
  const clothesPer100 = winter ? CLOTHES_WINTER_PER_100 : CLOTHES_PER_100;
  for (let i = 0; i < sources.length; i++) {
    const src = sources[i];
    totalPop += src.pop;
    const foodDemand = demandFor(src.pop, FOOD_PER_100);
    const goodsDemand = demandFor(src.pop, GOODS_PER_100);
    const foodSupplied = buyFromShops(state, src.x, src.y, 'packaged_food', foodDemand, physical, stockpile);
    const goodsSupplied = buyFromShops(state, src.x, src.y, 'consumer_goods', goodsDemand, physical, stockpile);

    record.food.demand += foodDemand;
    record.food.supplied += foodSupplied;
    record.goods.demand += goodsDemand;
    record.goods.supplied += goodsSupplied;

    const sat = { food: satisfaction(foodSupplied, foodDemand), goods: satisfaction(goodsSupplied, goodsDemand) };
    if (republic) {
      const clothesDemand = demandFor(src.pop, clothesPer100);
      const clothesSupplied = buyFromShops(state, src.x, src.y, 'clothes', clothesDemand, physical, stockpile);
      record.clothes.demand += clothesDemand;
      record.clothes.supplied += clothesSupplied;
      sat.clothes = satisfaction(clothesSupplied, clothesDemand);
      if (src.kind === 'building') {
        const pwr = residentialPowerRatioFor(state, src.id);
        const wat = residentialWaterRatioFor(state, src.id);
        sat.power = pwr;
        sat.water = wat;
        resUtilPop += src.pop;
        resPowerWeighted += src.pop * pwr;
        resWaterWeighted += src.pop * wat;
      }
    }
    if (src.kind === 'town') record.byTown[String(src.id)] = sat;
    else record.byBuilding[String(src.id)] = sat;
  }

  state.citizenNeeds = record;

  if (republic) {
    const heatingRatio = winter ? computeWinterHeatingRatio(state, totalPop) : 1;
    const deficit = winter && heatingRatio < 1 ? (1 - heatingRatio) : 0;
    const clothesRatio = satisfaction(record.clothes.supplied, record.clothes.demand);
    const rawColdPenalty = deficit > 0 ? Math.round(deficit * WINTER_COLD_PENALTY_MAX) : 0;
    const clothesMitigation = deficit > 0 && clothesRatio > 0
      ? Math.round(deficit * clothesRatio * WINTER_CLOTHES_MITIGATION_MAX)
      : 0;
    const wn = state.wasteNetwork;
    const wasteGenerated = wn && typeof wn.generated === 'number' && Number.isFinite(wn.generated)
      ? wn.generated
      : 0;
    const wasteRatio = wn && typeof wn.wasteRatio === 'number' && Number.isFinite(wn.wasteRatio)
      ? clamp01(wn.wasteRatio)
      : 1;
    const wastePenalty = wasteGenerated > WASTE_PENALTY_THRESHOLD && wasteRatio < 1
      ? Math.round((1 - wasteRatio) * WASTE_PENALTY_MAX)
      : 0;
    const winterHealthPenalty = deficit > 0 ? Math.round(deficit * WINTER_HEALTH_PENALTY_MAX) : 0;

    // Residential blackout & water shortage penalties
    const residentialPowerRatio = resUtilPop > 0
      ? Math.round(clamp01(resPowerWeighted / resUtilPop) * 1000) / 1000
      : 1;
    const blackoutPenalty = residentialPowerRatio < 1
      ? Math.round((1 - residentialPowerRatio) * BLACKOUT_PENALTY_MAX)
      : 0;

    const residentialWaterRatio = resUtilPop > 0
      ? Math.round(clamp01(resWaterWeighted / resUtilPop) * 1000) / 1000
      : 1;
    const waterShortagePenalty = residentialWaterRatio < 1
      ? Math.round((1 - residentialWaterRatio) * WATER_SHORTAGE_PENALTY_MAX)
      : 0;
    const waterHealthPenalty = residentialWaterRatio < 1
      ? Math.round((1 - residentialWaterRatio) * WATER_HEALTH_PENALTY_MAX)
      : 0;

    // Untreated sewage penalty
    const waterNet = state.waterNetwork;
    const untreatedSewage = waterNet && Number.isFinite(waterNet.untreatedSewage) && waterNet.untreatedSewage > 0
      ? waterNet.untreatedSewage
      : 0;
    let sewageRatio = 1;
    if (waterNet) {
      if (typeof waterNet.sewageRatio === 'number' && Number.isFinite(waterNet.sewageRatio)) {
        sewageRatio = clamp01(waterNet.sewageRatio);
      } else if (Array.isArray(waterNet.networks) && waterNet.networks.length > 0) {
        let totalSewDemand = 0;
        let totalSewTreated = 0;
        for (let i = 0; i < waterNet.networks.length; i++) {
          const net = waterNet.networks[i];
          if (!net || !(net.sewageDemand > 0)) continue;
          totalSewDemand += net.sewageDemand;
          totalSewTreated += Math.min(net.sewageDemand, Math.max(0, Number(net.sewageCapacity) || 0));
        }
        sewageRatio = totalSewDemand > 0 ? clamp01(totalSewTreated / totalSewDemand) : 1;
      } else if (untreatedSewage > 0) {
        sewageRatio = clamp01(1 - Math.min(1, untreatedSewage / 100));
      }
    }
    const sewageDeficit = (untreatedSewage > 0 || sewageRatio < 1) ? clamp01(1 - sewageRatio) : 0;
    const sewagePenalty = sewageDeficit > 0 ? Math.round(sewageDeficit * SEWAGE_PENALTY_MAX) : 0;
    const sewageHealthPenalty = sewageDeficit > 0 ? Math.round(sewageDeficit * SEWAGE_HEALTH_PENALTY_MAX) : 0;

    record.winter = winter;
    record.heatingRatio = heatingRatio;
    record.clothesRatio = clothesRatio;
    record.clothesColdMitigation = clothesMitigation;
    record.winterColdPenalty = Math.max(0, rawColdPenalty - clothesMitigation);
    record.wasteRatio = wasteRatio;
    record.wastePenalty = wastePenalty;
    record.powerRatio = residentialPowerRatio;
    record.blackoutPenalty = blackoutPenalty;
    record.waterRatio = residentialWaterRatio;
    record.waterShortagePenalty = waterShortagePenalty;
    record.sewageRatio = Math.round(sewageRatio * 1000) / 1000;
    record.untreatedSewage = untreatedSewage;
    record.sewagePenalty = sewagePenalty;
    record.healthPenalty = winterHealthPenalty + wastePenalty + waterHealthPenalty + sewageHealthPenalty;
    record.productivityFactor = happinessProductivityFactor(cityNeedsScore(state));
  }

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
function republicNeedsPenalty(state, rec) {
  if (!isRepublicMode(state) || !rec) return 0;
  const cold = Number.isFinite(rec.winterColdPenalty) && rec.winterColdPenalty > 0 ? rec.winterColdPenalty : 0;
  const waste = Number.isFinite(rec.wastePenalty) && rec.wastePenalty > 0 ? rec.wastePenalty : 0;
  const blackout = Number.isFinite(rec.blackoutPenalty) && rec.blackoutPenalty > 0 ? rec.blackoutPenalty : 0;
  const waterShortage = Number.isFinite(rec.waterShortagePenalty) && rec.waterShortagePenalty > 0 ? rec.waterShortagePenalty : 0;
  const sewage = Number.isFinite(rec.sewagePenalty) && rec.sewagePenalty > 0 ? rec.sewagePenalty : 0;
  return cold + waste + blackout + waterShortage + sewage;
}

export function townNeedsScore(state, townId) {
  const rec = state && state.citizenNeeds;
  const byTown = rec && rec.byTown;
  const t = byTown ? byTown[String(townId)] : null;
  if (!t || !Number.isFinite(t.food) || !Number.isFinite(t.goods)) return 100;
  const penalty = republicNeedsPenalty(state, rec);
  return clamp100(Math.round(((t.food + t.goods) / 2) * 100) - penalty);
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
  const penalty = republicNeedsPenalty(state, rec);
  return clamp100(Math.round((sum / n) * 100) - penalty);
}

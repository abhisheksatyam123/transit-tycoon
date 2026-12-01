/**
 * R12 Customs and trade: border customs, drifting import/export prices and a second hard currency.
 * Pure deterministic module — no DOM, no Math.random, no Date.now, plain-JSON state.
 *
 * `state.customs` is created lazily and only while the `customs` setting is on, so a baseline game
 * (and every save written before this module existed) keeps its exact shape. Exports are settled
 * through a customs house (see `settleBuildingExport`, called from js/simulation/supplyChain.js when
 * the setting is on): a recipe building earns export revenue only when a station that a customs
 * house covers is also within freight reach of the building.
 */
import { SUPPLY_RESOURCES } from '../config/supplyChain.js';
import {
  CUSTOMS_HOUSE_ID,
  CUSTOMS_RADIUS,
  CUSTOMS_BRIDGE_RADIUS,
  CUSTOMS_IMPORT_MARKUP,
} from '../config/customsBuildings.js';
import { getSetting } from './settings.js';
import { hashSeed } from './rng.js';
import { creditCompany } from './economy.js';

/** Share of an export's value paid in local currency; the rest is paid in hard currency. */
export const EXPORT_LOCAL_SHARE = 0.6;

/** Share of an export's value paid in hard currency (`1 - EXPORT_LOCAL_SHARE`). */
export const EXPORT_HARD_SHARE = 0.4;

/** Lower bound of the monthly per-resource price drift around the base multiplier. */
export const PRICE_DRIFT_MIN = 0.8;

/** Upper bound of the monthly per-resource price drift around the base multiplier. */
export const PRICE_DRIFT_MAX = 1.25;

/**
 * Export price multipliers over `SUPPLY_RESOURCE_BY_ID[id].unitValue` (what the world pays for goods
 * leaving through a customs house). Finished goods and microchips carry a premium; bulk utilities a
 * discount. Per-resource monthly drift is applied on top (see `computeCustomsPrices`).
 */
export const EXPORT_PRICE_TABLE = Object.freeze({
  iron_ore: 1.0,
  bauxite: 1.0,
  coal: 0.9,
  crops: 0.95,
  steel: 1.0,
  aluminum: 1.05,
  concrete: 0.85,
  electronics: 1.3,
  packaged_food: 1.1,
  vehicles: 1.15,
  consumer_goods: 1.2,
  water: 0.6,
  sewage: 0.4,
  fuel: 0.9,
});

/**
 * Import price multipliers over `unitValue` (what the world charges for goods entering through a
 * customs house). `settleImport` adds `CUSTOMS_IMPORT_MARKUP` on top, matching the "pay to build"
 * import premium in js/simulation/constructionSites.js.
 */
export const IMPORT_PRICE_TABLE = Object.freeze({
  iron_ore: 1.1,
  bauxite: 1.1,
  coal: 1.0,
  crops: 1.0,
  steel: 1.15,
  aluminum: 1.2,
  concrete: 1.05,
  electronics: 1.25,
  packaged_food: 1.1,
  vehicles: 1.2,
  consumer_goods: 1.2,
  water: 0.8,
  sewage: 0.5,
  fuel: 1.0,
});

/** True when the customs & trade system is enabled for this state. */
export function customsEnabled(state) {
  return !!getSetting(state, 'customs');
}

/** The (year, month) pair as a single month index, matching tickPublicServices. */
export function currentMonthKey(state) {
  const date = state && state.date && typeof state.date === 'object' ? state.date : {};
  const year = Number.isFinite(date.year) ? date.year : 0;
  const month = Number.isFinite(date.month) ? date.month : 0;
  return year * 12 + month;
}

/** Lazily create and normalise `state.customs` (never called while the setting is off). */
export function ensureCustoms(state) {
  if (!state) return null;
  if (!state.customs || typeof state.customs !== 'object') {
    state.customs = {
      monthKey: -1,
      tickMonthKey: -1,
      prices: { export: {}, import: {} },
      hardCurrency: 0,
      exports: {},
      imports: {},
      revenueLocal: 0,
      revenueHard: 0,
      monthLocal: 0,
      monthHard: 0,
      monthExports: {},
      monthImports: {},
      monthImportCost: 0,
      blockedExports: {},
      blockedUnits: 0,
      tradeBalance: { local: 0, hard: 0, exports: 0, imports: 0 },
    };
    return state.customs;
  }
  const rec = state.customs;
  if (!rec.prices || typeof rec.prices !== 'object') rec.prices = { export: {}, import: {} };
  if (!rec.prices.export || typeof rec.prices.export !== 'object') rec.prices.export = {};
  if (!rec.prices.import || typeof rec.prices.import !== 'object') rec.prices.import = {};
  if (typeof rec.monthKey !== 'number') rec.monthKey = -1;
  if (typeof rec.tickMonthKey !== 'number') rec.tickMonthKey = -1;
  for (const key of ['hardCurrency', 'revenueLocal', 'revenueHard', 'monthLocal', 'monthHard', 'monthImportCost', 'blockedUnits']) {
    if (typeof rec[key] !== 'number' || !Number.isFinite(rec[key])) rec[key] = 0;
  }
  for (const key of ['exports', 'imports', 'monthExports', 'monthImports', 'blockedExports']) {
    if (!rec[key] || typeof rec[key] !== 'object') rec[key] = {};
  }
  if (!rec.tradeBalance || typeof rec.tradeBalance !== 'object') {
    rec.tradeBalance = { local: 0, hard: 0, exports: 0, imports: 0 };
  }
  return rec;
}

/** One deterministic drift draw in [0, 1) for a resource and table side. No RNG stream is consumed. */
function priceDraw(seed, monthSeed, side, resId) {
  return hashSeed(`${seed}:${monthSeed}:${side}:${resId}`) / 4294967296;
}

/**
 * Prices for one month, derived purely from `state.seed` and `state.date` (no RNG stream, no mutation).
 * Each resource's price is `unitValue * tableMultiplier`, scaled by a per-resource factor in
 * [PRICE_DRIFT_MIN, PRICE_DRIFT_MAX] and clamped to the integer range of that factor.
 *
 * @param {object} state game state
 * @returns {{export: Record<string,number>, import: Record<string,number>}}
 */
export function computeCustomsPrices(state) {
  const seed = state && state.seed != null ? state.seed : 0;
  const date = state && state.date && typeof state.date === 'object' ? state.date : {};
  const year = Number.isFinite(date.year) ? date.year : 0;
  const month = Number.isFinite(date.month) ? date.month : 0;
  const monthSeed = hashSeed(`${seed}:customs:prices:${year}:${month}`);
  const build = (table, side) => {
    const out = {};
    for (let i = 0; i < SUPPLY_RESOURCES.length; i++) {
      const res = SUPPLY_RESOURCES[i];
      const mult = Number(table[res.id]) || 1;
      const basePrice = (Number(res.unitValue) || 0) * mult;
      const lo = Math.ceil(basePrice * PRICE_DRIFT_MIN);
      const hi = Math.floor(basePrice * PRICE_DRIFT_MAX);
      const draw = priceDraw(seed, monthSeed, side, res.id);
      const factor = PRICE_DRIFT_MIN + draw * (PRICE_DRIFT_MAX - PRICE_DRIFT_MIN);
      const price = Math.round(basePrice * factor);
      out[res.id] = Math.max(1, Math.min(Math.max(hi, lo), Math.max(price, lo)));
    }
    return out;
  };
  return { export: build(EXPORT_PRICE_TABLE, 'export'), import: build(IMPORT_PRICE_TABLE, 'import') };
}

/** Recompute and store the month's prices; a repeated call in the same month is free. */
export function refreshCustomsPrices(state) {
  const rec = ensureCustoms(state);
  if (!rec) return null;
  const monthKey = currentMonthKey(state);
  if (rec.monthKey === monthKey && rec.prices && rec.prices.export && Object.keys(rec.prices.export).length > 0) {
    return rec.prices;
  }
  rec.prices = computeCustomsPrices(state);
  rec.monthKey = monthKey;
  return rec.prices;
}

/** Origin tile of a city building record. */
function buildingAnchor(b) {
  if (!b || typeof b !== 'object') return null;
  const x = typeof b.originX === 'number' ? b.originX : (typeof b.x === 'number' ? b.x : null);
  const y = typeof b.originY === 'number' ? b.originY : (typeof b.y === 'number' ? b.y : null);
  if (x === null || y === null) return null;
  return { x, y };
}

/**
 * Nearest completed customs house to `(x, y)` within `radius` Manhattan tiles.
 * Deterministic tie-break: shorter distance, then lower building id, then array index.
 *
 * @param {object} state game state
 * @param {number} x tile x
 * @param {number} y tile y
 * @param {number} [radius=CUSTOMS_RADIUS]
 * @returns {object|null} the customs house building record
 */
export function customsHouseNear(state, x, y, radius = CUSTOMS_RADIUS) {
  const buildings = state && Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  let best = null;
  let bestDist = Infinity;
  let bestId = Infinity;
  let bestOrder = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== CUSTOMS_HOUSE_ID) continue;
    const a = buildingAnchor(b);
    if (!a) continue;
    const d = Math.abs(a.x - x) + Math.abs(a.y - y);
    if (d > radius) continue;
    const id = typeof b.id === 'number' ? b.id : Infinity;
    if (d < bestDist || (d === bestDist && (id < bestId || (id === bestId && i < bestOrder)))) {
      best = b;
      bestDist = d;
      bestId = id;
      bestOrder = i;
    }
  }
  return best;
}

/** Completed customs houses in the city, in array order. */
function completedCustomsHouses(state) {
  const buildings = state && Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b && b.stage === 3 && b.buildingId === CUSTOMS_HOUSE_ID) out.push(b);
  }
  return out;
}

/**
 * Tile points of a station that count for customs reach: freight tiles (rail, truck, dock, airport),
 * falling back to the station anchor when no freight tile is recorded. Mirrors the bridge's
 * `stationTilePoints` filter so customs and freight reach agree on which stations can carry exports.
 */
function stationFreightTiles(st) {
  const out = [];
  if (st && Array.isArray(st.tiles)) {
    for (let i = 0; i < st.tiles.length; i++) {
      const t = st.tiles[i];
      if (!t || typeof t.x !== 'number' || typeof t.y !== 'number') continue;
      const kind = t.kind;
      if (kind && kind !== 'rail' && kind !== 'truck' && kind !== 'dock' && kind !== 'airport') continue;
      out.push(t);
    }
  }
  if (out.length === 0 && st && typeof st.x === 'number' && typeof st.y === 'number') {
    out.push({ x: st.x, y: st.y });
  }
  return out;
}

/**
 * True when a customs house is within `CUSTOMS_RADIUS` (Manhattan) of any station tile.
 *
 * @param {object} state game state
 * @param {object} station station record
 * @param {number} [radius=CUSTOMS_RADIUS]
 * @returns {boolean}
 */
export function isCustomsStation(state, station, radius = CUSTOMS_RADIUS) {
  const tiles = stationFreightTiles(station);
  for (let i = 0; i < tiles.length; i++) {
    if (customsHouseNear(state, tiles[i].x, tiles[i].y, radius)) return true;
  }
  return false;
}

/**
 * The freight station that physically serves a building export, or null. A station serves when it is
 * within `CUSTOMS_BRIDGE_RADIUS` of the building anchor AND is a customs station. Deterministic
 * tie-break: shorter distance, then lower station id, then array index.
 *
 * @param {object} state game state
 * @param {number} x building anchor x
 * @param {number} y building anchor y
 * @param {number} [bridgeRadius=CUSTOMS_BRIDGE_RADIUS]
 * @returns {object|null}
 */
export function customsServingStation(state, x, y, bridgeRadius = CUSTOMS_BRIDGE_RADIUS) {
  const stations = state && Array.isArray(state.stations) ? state.stations : [];
  let best = null;
  let bestDist = Infinity;
  let bestId = Infinity;
  let bestOrder = Infinity;
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    if (!st) continue;
    const tiles = stationFreightTiles(st);
    if (tiles.length === 0) continue;
    let d = Infinity;
    for (let k = 0; k < tiles.length; k++) {
      const td = Math.abs(tiles[k].x - x) + Math.abs(tiles[k].y - y);
      if (td < d) d = td;
    }
    if (d > bridgeRadius) continue;
    if (!isCustomsStation(state, st)) continue;
    const id = typeof st.id === 'number' ? st.id : Infinity;
    if (d < bestDist || (d === bestDist && (id < bestId || (id === bestId && i < bestOrder)))) {
      best = st;
      bestDist = d;
      bestId = id;
      bestOrder = i;
    }
  }
  return best;
}

/**
 * Settle an export of `units` of `resId` at the current export price: the local share is credited to
 * the company (through the ledger), the hard share to `state.customs.hardCurrency`.
 *
 * @param {object} state game state
 * @param {string} resId supply-chain resource id
 * @param {number} units exported units
 * @returns {{local:number, hard:number, price:number, ok:boolean}}
 */
export function settleExport(state, resId, units) {
  if (!state || !customsEnabled(state)) return { local: 0, hard: 0, price: 0, ok: false };
  const rec = ensureCustoms(state);
  const prices = refreshCustomsPrices(state);
  const price = prices && prices.export ? prices.export[resId] || 0 : 0;
  const qty = Math.max(0, Math.floor(Number(units) || 0));
  if (qty <= 0 || price <= 0) return { local: 0, hard: 0, price, ok: false };
  const total = price * qty;
  const local = Math.round(total * EXPORT_LOCAL_SHARE);
  const hard = total - local;
  rec.exports[resId] = (rec.exports[resId] || 0) + qty;
  rec.revenueLocal += local;
  rec.revenueHard += hard;
  rec.monthLocal += local;
  rec.monthHard += hard;
  rec.monthExports[resId] = (rec.monthExports[resId] || 0) + qty;
  rec.hardCurrency += hard;
  creditCompany(state.company, local, 'commerce');
  return { local, hard, price, ok: true };
}

/**
 * Export settlement gate for a recipe building: goods leave only through customs. When the building
 * has no customs-covered freight station within reach the produced units earn nothing and are
 * recorded as blocked in `state.customs` (the shortage list contract in supplyChain.js is untouched).
 *
 * @param {object} state game state
 * @param {object} building completed recipe building record
 * @param {string|null} resId the exported (primary output) resource
 * @param {number} units units produced this cycle
 * @returns {{local:number, hard:number, price:number, ok:boolean, reason?:string}}
 */
export function settleBuildingExport(state, building, resId, units) {
  if (!state || !customsEnabled(state)) return { local: 0, hard: 0, price: 0, ok: false };
  const rec = ensureCustoms(state);
  const anchor = buildingAnchor(building);
  const station = anchor ? customsServingStation(state, anchor.x, anchor.y) : null;
  if (!station || !resId) {
    const qty = Math.max(0, Math.floor(Number(units) || 0));
    if (resId && qty > 0) {
      rec.blockedExports[resId] = (rec.blockedExports[resId] || 0) + qty;
      rec.blockedUnits += qty;
      rec.lastBlocked = { resId, units: qty, reason: 'no customs' };
    }
    return { local: 0, hard: 0, price: 0, ok: false, reason: 'no customs' };
  }
  return settleExport(state, resId, units);
}

/**
 * Pay for importing `units` of `resId` at the current import price plus `CUSTOMS_IMPORT_MARKUP`.
 * Hard currency is spent first, then the company purse. Refuses (and spends nothing) when neither
 * purse covers the whole cost.
 *
 * @param {object} state game state
 * @param {string} resId supply-chain resource id
 * @param {number} units imported units
 * @returns {{ok:boolean, cost:number, hard:number, local:number, price:number, reason?:string}}
 */
export function settleImport(state, resId, units) {
  if (!state || !customsEnabled(state)) {
    return { ok: false, cost: 0, hard: 0, local: 0, price: 0, reason: 'off' };
  }
  const rec = ensureCustoms(state);
  const prices = refreshCustomsPrices(state);
  const price = prices && prices.import ? prices.import[resId] || 0 : 0;
  const qty = Math.max(0, Math.floor(Number(units) || 0));
  const cost = Math.round(price * qty * CUSTOMS_IMPORT_MARKUP);
  if (!(cost > 0)) return { ok: true, cost: 0, hard: 0, local: 0, price };
  const purse = Math.max(0, Number(rec.hardCurrency) || 0);
  const company = state.company;
  const money = company && Number.isFinite(company.money) ? company.money : 0;
  if (purse + money < cost) {
    return { ok: false, cost, hard: 0, local: 0, price, reason: 'not enough money' };
  }
  const fromHard = Math.min(purse, cost);
  const fromLocal = cost - fromHard;
  rec.hardCurrency = purse - fromHard;
  if (fromLocal > 0 && company && typeof company.money === 'number') company.money -= fromLocal;
  rec.imports[resId] = (rec.imports[resId] || 0) + qty;
  rec.monthImports[resId] = (rec.monthImports[resId] || 0) + qty;
  rec.monthImportCost += cost;
  rec.monthImportHard = (rec.monthImportHard || 0) + fromHard; // hard-currency share (state budget ledger)
  return { ok: true, cost, hard: fromHard, local: fromLocal, price };
}

/** Sum the numeric values of a resource map (deterministic array order). */
function sumMap(map) {
  const keys = Object.keys(map || {});
  let sum = 0;
  for (let i = 0; i < keys.length; i++) sum += Number(map[keys[i]]) || 0;
  return sum;
}

/**
 * Monthly customs pass: roll the month's trade balance up, reset the monthly counters, then refresh
 * prices. Gated on the (year, month) pair, so extra calls in the same month are free. No-op
 * returning null while the setting is off.
 *
 * @param {object} state game state
 * @returns {object|null} the `state.customs` record
 */
export function tickCustoms(state) {
  if (!state || !customsEnabled(state)) return null;
  const rec = ensureCustoms(state);
  const monthKey = currentMonthKey(state);
  if (rec.tickMonthKey === monthKey && rec.monthKey === monthKey) return rec;
  rec.tradeBalance = {
    local: rec.monthLocal,
    hard: rec.monthHard,
    exports: sumMap(rec.monthExports),
    imports: sumMap(rec.monthImports),
    cost: rec.monthImportCost,
    hardCost: rec.monthImportHard || 0,
  };
  rec.monthLocal = 0;
  rec.monthHard = 0;
  rec.monthExports = {};
  rec.monthImports = {};
  rec.monthImportCost = 0;
  rec.monthImportHard = 0;
  rec.tickMonthKey = monthKey;
  refreshCustomsPrices(state);
  return rec;
}

/**
 * Read-only snapshot for the Trade window (computes prices without storing them when `state.customs`
 * has not been ticked yet). Returns null while the setting is off, so the window can render an "off"
 * message without touching the simulation.
 *
 * @param {object} state game state
 * @returns {object|null}
 */
export function customsStatus(state) {
  if (!state || !customsEnabled(state)) return null;
  const rec = state.customs && typeof state.customs === 'object' ? state.customs : null;
  const monthKey = currentMonthKey(state);
  const prices = rec && rec.prices && rec.monthKey === monthKey && rec.prices.export && Object.keys(rec.prices.export).length > 0
    ? rec.prices
    : computeCustomsPrices(state);
  const houses = completedCustomsHouses(state);
  return {
    monthKey,
    prices,
    hardCurrency: rec ? Math.max(0, Number(rec.hardCurrency) || 0) : 0,
    tradeBalance: rec && rec.tradeBalance ? { ...rec.tradeBalance } : { local: 0, hard: 0, exports: 0, imports: 0, cost: 0 },
    month: {
      local: rec ? rec.monthLocal : 0,
      hard: rec ? rec.monthHard : 0,
      exports: rec ? { ...rec.monthExports } : {},
      imports: rec ? { ...rec.monthImports } : {},
      importCost: rec ? rec.monthImportCost : 0,
    },
    totals: {
      local: rec ? rec.revenueLocal : 0,
      hard: rec ? rec.revenueHard : 0,
      exports: rec ? { ...rec.exports } : {},
      imports: rec ? { ...rec.imports } : {},
    },
    blocked: {
      units: rec ? rec.blockedUnits : 0,
      byResource: rec ? { ...rec.blockedExports } : {},
      reason: rec && rec.lastBlocked ? rec.lastBlocked.reason : null,
    },
    blockedUnits: rec ? rec.blockedUnits : 0,
    lastBlocked: rec && rec.lastBlocked ? { ...rec.lastBlocked } : null,
    customsHouses: houses.length,
    hasCustomsHouse: houses.length > 0,
    enabled: true,
  };
}

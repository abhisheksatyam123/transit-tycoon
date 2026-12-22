/**
 * R12 Customs and trade: border customs, drifting import/export prices, physical bay throughput,
 * and a second hard currency.
 * Pure deterministic module — no DOM, no Math.random, no Date.now, plain-JSON state.
 *
 * `state.customs` is created lazily and only while the `customs` setting is on, so a baseline game
 * (and every save written before this module existed) keeps its exact shape. Exports are settled
 * through a customs house:
 *  - In non-Republic mode, `settleBuildingExport` (called from js/simulation/industry/supplyChain.js) pays
 *    when a customs-covered station is within freight reach of the building.
 *  - In Republic Mode (`republicMode: true`), phantom building-level payouts are blocked
 *    (`physicalCustomsOnly`) and goods must be physically hauled by vehicles to/from a border
 *    Customs station (`settleVehicleExport` / `settleVehicleImport`), subject to per-cycle bay
 *    throughput (`customsQueue`).
 */
import { SUPPLY_RESOURCES, ALL_SUPPLY_RESOURCES, SUPPLY_RESOURCE_BY_ID } from '../../config/industry/supplyChain.js';
import {
  CUSTOMS_BUILDING_BY_ID,
  CUSTOMS_HOUSE_ID,
  CUSTOMS_RADIUS,
  CUSTOMS_BRIDGE_RADIUS,
  CUSTOMS_IMPORT_MARKUP,
} from '../../config/city/customsBuildings.js';
import { AXIS_BITS } from '../core/constants.js';
import { inBounds, getTile } from '../world/map.js';
import { linkTiles } from '../transport/build/network.js';
import { getSetting } from '../core/settings.js';
import { hashSeed } from '../core/rng.js';
import { creditCompany, spend } from './economy.js';
import { companyById } from '../core/owner.js';

/** Share of an export's value paid in local currency; the rest is paid in hard currency. */
export const EXPORT_LOCAL_SHARE = 0.6;

/** Share of an export's value paid in hard currency (`1 - EXPORT_LOCAL_SHARE`). */
export const EXPORT_HARD_SHARE = 0.4;

/** Lower bound of the monthly per-resource price drift around the base multiplier. */
export const PRICE_DRIFT_MIN = 0.8;

/** Upper bound of the monthly per-resource price drift around the base multiplier. */
export const PRICE_DRIFT_MAX = 1.25;

/** Default map-edge margin (tiles) for border-adjacent customs house placement. */
export const BORDER_CUSTOMS_MARGIN = 3;

/** Ticks per physical customs bay throughput cycle. */
export const CUSTOMS_BAY_CYCLE_TICKS = 24;

/** Maximum cargo units processed per customs house per bay cycle. */
export const CUSTOMS_BAY_CAPACITY = 60;

/** Supported border customs blocs: Eastern (local currency / Rubles) and Western (hard currency / Dollars). */
export const CUSTOMS_BLOCS = Object.freeze(['east', 'west']);

/** Lower bound of per-bloc per-resource trade-volume price elasticity multiplier. */
export const PRICE_ELASTICITY_MIN = 0.75;

/** Upper bound of per-bloc per-resource trade-volume price elasticity multiplier. */
export const PRICE_ELASTICITY_MAX = 1.25;

/** Neutral (baseline) price elasticity multiplier. */
export const PRICE_ELASTICITY_DEFAULT = 1.0;

/** Multiplier shift per unit traded in a bloc (exports lower it, imports raise it). */
export const PRICE_ELASTICITY_STEP = 0.002;

/** Fraction of deviation from 1.0 mean-reverted per monthly elasticity tick. */
export const PRICE_ELASTICITY_REVERT = 0.25;

/** Hiring wage per unskilled foreign/guest worker imported via Border Customs. */
export const FOREIGN_WORKER_WAGE_UNSKILLED = 450;

/** Hiring wage per skilled foreign/guest engineer imported via Border Customs. */
export const FOREIGN_WORKER_WAGE_SKILLED = 1100;

/**
 * Mapping from vehicle cargo IDs (`js/config/industry/cargos.js`) to customs supply-chain resource IDs.
 * Covers both exact `physicalResources` cargos and classic shared freight cargos.
 */
export const CARGO_TO_CUSTOMS_RESOURCE = Object.freeze({
  IORE: 'iron_ore',
  BAUX: 'bauxite',
  COAL: 'coal',
  GRAI: 'crops',
  STEL: 'steel',
  ALUM: 'aluminum',
  CONC: 'concrete',
  BMAT: 'concrete',
  ELEC: 'electronics',
  FOOD: 'packaged_food',
  VEHI: 'vehicles',
  CGDS: 'consumer_goods',
  GOOD: 'consumer_goods',
  WATR: 'water',
  WATER: 'water',
  SWGE: 'sewage',
  FUEL: 'fuel',
  // Wave 4 Track B: secondary resources & cargo IDs
  GRVL: 'gravel',
  STON: 'gravel',
  WOOD: 'wood',
  BORD: 'boards',
  BRCK: 'bricks',
  CMNT: 'cement',
  OIL: 'crude_oil',
  BITU: 'bitumen',
  ASPH: 'asphalt',
  CHEM: 'chemicals',
  CLTH: 'clothes',
  ROBO: 'robotics',
  MACH: 'machinery',
});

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
  // Wave 4 Track B: secondary resources
  gravel: 0.85,
  wood: 0.9,
  boards: 1.0,
  bricks: 1.0,
  cement: 1.0,
  crude_oil: 1.0,
  bitumen: 0.95,
  asphalt: 0.95,
  chemicals: 1.2,
  clothes: 1.25,
  robotics: 1.35,
  machinery: 950,
});

/**
 * Import price multipliers over `unitValue` (what the world charges for goods entering through a
 * customs house). `settleImport` adds `CUSTOMS_IMPORT_MARKUP` on top, matching the "pay to build"
 * import premium in js/simulation/city/constructionSites.js.
 */
export const IMPORT_PRICE_TABLE = Object.freeze({
  iron_ore: 1.2,
  bauxite: 1.2,
  coal: 1.1,
  crops: 1.15,
  steel: 1.2,
  aluminum: 1.25,
  concrete: 1.05,
  electronics: 1.55,
  packaged_food: 1.3,
  vehicles: 1.35,
  consumer_goods: 1.45,
  water: 0.8,
  sewage: 0.6,
  fuel: 1.1,
  // Wave 4 Track B: secondary resources
  gravel: 1.05,
  wood: 1.1,
  boards: 1.2,
  bricks: 1.2,
  cement: 1.2,
  crude_oil: 1.2,
  bitumen: 1.15,
  asphalt: 1.15,
  chemicals: 1.45,
  clothes: 1.5,
  robotics: 1.6,
  machinery: 1250,
});

/**
 * Republic Mode East vs. West bloc price modifiers (applied only when `republicMode` is active).
 * West Bloc pays +15–20% higher export prices on Tier 2/3 industrial/tech goods and offers lower
 * import prices on high-tech goods (`electronics`, `robotics`); East Bloc offers -10–15% lower
 * import prices on bulk raw/construction materials (`coal`, `gravel`, `steel`, `concrete`, `fuel`).
 */
export const REPUBLIC_BLOC_PRICE_MODIFIERS = Object.freeze({
  west: Object.freeze({
    export: Object.freeze({
      electronics: 1.2,
      robotics: 1.2,
      vehicles: 1.18,
      chemicals: 1.15,
      clothes: 1.15,
    }),
    import: Object.freeze({
      electronics: 0.85,
      robotics: 0.85,
    }),
  }),
  east: Object.freeze({
    export: Object.freeze({}),
    import: Object.freeze({
      coal: 0.85,
      gravel: 0.85,
      steel: 0.9,
      concrete: 0.88,
      fuel: 0.88,
    }),
  }),
});

/** Republic Mode per-bloc price modifier for `resId` on `side` (`'export'|'import'`). Returns `1` outside Republic Mode or single-bloc fixtures. */
export function blocPriceModifier(state, resId, side, bloc) {
  if (!state || getSetting(state, 'republicMode') !== true) return 1;
  const b = normalizeBloc(bloc);
  if (!b || !resId) return 1;
  const houses = completedCustomsHouses(state);
  if (houses.length > 0) {
    let hasEast = false;
    let hasWest = false;
    for (let i = 0; i < houses.length; i++) {
      const hb = normalizeBloc(houses[i].customsBloc);
      if (hb === 'east') hasEast = true;
      else if (hb === 'west') hasWest = true;
    }
    if (!hasEast || !hasWest) return 1;
  }
  const tableSide = side === 'import' ? 'import' : 'export';
  const sideMap = REPUBLIC_BLOC_PRICE_MODIFIERS[b] && REPUBLIC_BLOC_PRICE_MODIFIERS[b][tableSide];
  const mod = sideMap && Object.prototype.hasOwnProperty.call(sideMap, resId) ? sideMap[resId] : 1;
  return typeof mod === 'number' && Number.isFinite(mod) && mod > 0 ? mod : 1;
}

/** True when the customs & trade system is enabled for this state. */
export function customsEnabled(state) {
  return !!getSetting(state, 'customs');
}

/**
 * True when customs exports must be physically hauled by vehicles to a Customs station rather
 * than auto-settled from recipe buildings inside `tickSupplyChain`.
 */
export function physicalCustomsOnly(state) {
  return getSetting(state, 'republicMode') === true || getSetting(state, 'physicalCustomsOnly') === true;
}

/** True when strict Republic Mode dual-currency non-convertibility is active (no 1:1 local<->hard spillover). */
function isStrictDualCurrency(state) {
  return getSetting(state, 'republicMode') === true;
}

/**
 * Read-only global economy inflation scale for Republic Mode customs prices (never mutates `state.economy`).
 * Returns `1` outside Republic Mode or when no economy inflation state is present.
 */
export function customsInflationScale(state) {
  if (!state || getSetting(state, 'republicMode') !== true) return 1;
  const econ = state.economy;
  if (!econ || typeof econ !== 'object') return 1;
  if (typeof econ.inflation === 'number' && Number.isFinite(econ.inflation) && econ.inflation > 0) {
    return econ.inflation;
  }
  if (
    Array.isArray(econ.factors) &&
    Array.isArray(econ.base) &&
    Number.isFinite(econ.factors[0]) &&
    Number.isFinite(econ.base[0]) &&
    econ.base[0] > 0 &&
    econ.factors[0] > 0
  ) {
    return econ.factors[0] / econ.base[0];
  }
  return 1;
}

/**
 * Resolve a vehicle cargo ID (e.g. `'STEL'`, `'COAL'`) or resource ID (`'steel'`) to a customs
 * supply-chain resource ID, or `null` if unmapped.
 *
 * @param {string} cargoOrResId
 * @returns {string|null}
 */
export function cargoToCustomsResource(cargoOrResId) {
  if (!cargoOrResId || typeof cargoOrResId !== 'string') return null;
  if (Object.prototype.hasOwnProperty.call(EXPORT_PRICE_TABLE, cargoOrResId)) return cargoOrResId;
  return CARGO_TO_CUSTOMS_RESOURCE[cargoOrResId] || null;
}

/** The (year, month) pair as a single month index, matching tickPublicServices. */
export function currentMonthKey(state) {
  const date = state && state.date && typeof state.date === 'object' ? state.date : {};
  const year = Number.isFinite(date.year) ? date.year : 0;
  const month = Number.isFinite(date.month) ? date.month : 0;
  return year * 12 + month;
}

/** Normalise a customs bloc identifier to `'east'`, `'west'`, or `null`. */
function normalizeBloc(bloc) {
  return bloc === 'east' || bloc === 'west' ? bloc : null;
}

/** Clamp a price elasticity multiplier strictly to `[PRICE_ELASTICITY_MIN, PRICE_ELASTICITY_MAX]`. */
function clampElasticity(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return PRICE_ELASTICITY_DEFAULT;
  const clamped = Math.max(PRICE_ELASTICITY_MIN, Math.min(PRICE_ELASTICITY_MAX, value));
  return Math.round(clamped * 10000) / 10000;
}

/** Default empty physical customs bay queue state. */
function makeCustomsQueue() {
  return {
    cycleKey: -1,
    usedUnits: 0,
    capacity: CUSTOMS_BAY_CAPACITY,
    throttledUnits: 0,
    byStation: {},
  };
}

/** Default empty per-bloc price elasticity multiplier map. */
function makePriceMultipliers() {
  return { east: {}, west: {} };
}

/** Default empty per-bloc trade volume & currency ledger. */
function makeBlocBucket() {
  return { exports: {}, imports: {}, local: 0, hard: 0, importCost: 0 };
}

function makeByBloc() {
  return { east: makeBlocBucket(), west: makeBlocBucket() };
}

/** Lazily create and normalise `state.customs` (never called while the setting is off). */
export function ensureCustoms(state) {
  if (!state) return null;
  if (!state.customs || typeof state.customs !== 'object') {
    state.customs = {
      monthKey: -1,
      tickMonthKey: -1,
      prices: { export: {}, import: {} },
      priceMultipliers: makePriceMultipliers(),
      byBloc: makeByBloc(),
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
      foreignWorkersImported: 0,
      foreignWagesPaid: 0,
      foreignWorkerPool: 0,
      tradeBalance: { local: 0, hard: 0, exports: 0, imports: 0 },
      customsQueue: makeCustomsQueue(),
    };
    return state.customs;
  }
  const rec = state.customs;
  if (!rec.prices || typeof rec.prices !== 'object') rec.prices = { export: {}, import: {} };
  if (!rec.prices.export || typeof rec.prices.export !== 'object') rec.prices.export = {};
  if (!rec.prices.import || typeof rec.prices.import !== 'object') rec.prices.import = {};
  if (!rec.priceMultipliers || typeof rec.priceMultipliers !== 'object') {
    rec.priceMultipliers = makePriceMultipliers();
  } else {
    if (!rec.priceMultipliers.east || typeof rec.priceMultipliers.east !== 'object') rec.priceMultipliers.east = {};
    if (!rec.priceMultipliers.west || typeof rec.priceMultipliers.west !== 'object') rec.priceMultipliers.west = {};
  }
  if (!rec.byBloc || typeof rec.byBloc !== 'object') {
    rec.byBloc = makeByBloc();
  } else {
    for (const bloc of CUSTOMS_BLOCS) {
      const b = rec.byBloc[bloc];
      if (!b || typeof b !== 'object') {
        rec.byBloc[bloc] = makeBlocBucket();
      } else {
        if (!b.exports || typeof b.exports !== 'object') b.exports = {};
        if (!b.imports || typeof b.imports !== 'object') b.imports = {};
        if (typeof b.local !== 'number' || !Number.isFinite(b.local)) b.local = 0;
        if (typeof b.hard !== 'number' || !Number.isFinite(b.hard)) b.hard = 0;
        if (typeof b.importCost !== 'number' || !Number.isFinite(b.importCost)) b.importCost = 0;
      }
    }
  }
  if (typeof rec.monthKey !== 'number') rec.monthKey = -1;
  if (typeof rec.tickMonthKey !== 'number') rec.tickMonthKey = -1;
  for (const key of ['hardCurrency', 'revenueLocal', 'revenueHard', 'monthLocal', 'monthHard', 'monthImportCost', 'blockedUnits', 'foreignWorkersImported', 'foreignWagesPaid', 'foreignWorkerPool']) {
    if (typeof rec[key] !== 'number' || !Number.isFinite(rec[key])) rec[key] = 0;
  }
  for (const key of ['exports', 'imports', 'monthExports', 'monthImports', 'blockedExports']) {
    if (!rec[key] || typeof rec[key] !== 'object') rec[key] = {};
  }
  if (!rec.tradeBalance || typeof rec.tradeBalance !== 'object') {
    rec.tradeBalance = { local: 0, hard: 0, exports: 0, imports: 0 };
  }
  if (!rec.customsQueue || typeof rec.customsQueue !== 'object') {
    rec.customsQueue = makeCustomsQueue();
  } else {
    const q = rec.customsQueue;
    if (typeof q.cycleKey !== 'number' || !Number.isFinite(q.cycleKey)) q.cycleKey = -1;
    if (typeof q.usedUnits !== 'number' || !Number.isFinite(q.usedUnits)) q.usedUnits = 0;
    if (typeof q.capacity !== 'number' || !Number.isFinite(q.capacity)) q.capacity = CUSTOMS_BAY_CAPACITY;
    if (typeof q.throttledUnits !== 'number' || !Number.isFinite(q.throttledUnits)) q.throttledUnits = 0;
    if (!q.byStation || typeof q.byStation !== 'object') q.byStation = {};
  }
  return rec;
}

/** Minimum import/export price ratio invariant to eliminate risk-free import-export arbitrage. */
const IMPORT_EXPORT_SPREAD_MIN = 1.15;

/** One deterministic market drift draw in [0, 1) coupled across both import and export sides for a resource. */
function priceDraw(seed, monthSeed, resId) {
  return hashSeed(`${seed}:${monthSeed}:market:${resId}`) / 4294967296;
}

/**
 * Prices for one month, derived purely from `state.seed` and `state.date` (no RNG stream, no mutation).
 * Each resource's price is `unitValue * tableMultiplier`, scaled by a coupled per-resource factor in
 * [PRICE_DRIFT_MIN, PRICE_DRIFT_MAX] and clamped to the integer range of that factor.
 */
function computeDriftedPrice(seed, monthSeed, table, res, inflationScale = 1) {
  const mult = Number(table[res.id]) || 1;
  const scale = typeof inflationScale === 'number' && Number.isFinite(inflationScale) && inflationScale > 0
    ? inflationScale
    : 1;
  const basePrice = (Number(res.unitValue) || 0) * mult * scale;
  const lo = Math.ceil(basePrice * PRICE_DRIFT_MIN);
  const hi = Math.floor(basePrice * PRICE_DRIFT_MAX);
  const draw = priceDraw(seed, monthSeed, res.id);
  const factor = PRICE_DRIFT_MIN + draw * (PRICE_DRIFT_MAX - PRICE_DRIFT_MIN);
  const price = Math.round(basePrice * factor);
  return Math.max(1, Math.min(Math.max(hi, lo), Math.max(price, lo)));
}

function computeResourceCustomsPrice(state, resId, side) {
  let res = SUPPLY_RESOURCE_BY_ID[resId];
  if (!res) {
    if (
      !Object.prototype.hasOwnProperty.call(EXPORT_PRICE_TABLE, resId) &&
      !Object.prototype.hasOwnProperty.call(IMPORT_PRICE_TABLE, resId)
    ) {
      return 0;
    }
    res = { id: resId, unitValue: 1 };
  }
  const tableSide = side === 'import' ? 'import' : 'export';
  const seed = state && state.seed != null ? state.seed : 0;
  const date = state && state.date && typeof state.date === 'object' ? state.date : {};
  const year = Number.isFinite(date.year) ? date.year : 0;
  const month = Number.isFinite(date.month) ? date.month : 0;
  const monthSeed = hashSeed(`${seed}:customs:prices:${year}:${month}`);
  const inflationScale = customsInflationScale(state);
  const exportPrice = computeDriftedPrice(seed, monthSeed, EXPORT_PRICE_TABLE, res, inflationScale);
  if (tableSide === 'export') return exportPrice;
  const rawImport = computeDriftedPrice(seed, monthSeed, IMPORT_PRICE_TABLE, res, inflationScale);
  return Math.max(rawImport, Math.ceil(exportPrice * IMPORT_EXPORT_SPREAD_MIN));
}

const AGE6_TECH_IDS = new Set(['neural_compute_grid', 'autonomous_robotics', 'aerial_smart_mobility']);

/** True when Age VI or robotics economy activity is active in a non-Republic state. */
function isRoboticsCustomsActive(state) {
  if (!state || typeof state !== 'object') return false;
  const year = state.date && Number.isFinite(state.date.year) ? state.date.year : 0;
  if (year >= 2030) return true;
  if (state.era === 'ai_robotics_age' || state.nationEra === 'ai_robotics_age') return true;
  const res = state.research;
  if (res && typeof res === 'object') {
    if (Array.isArray(res.unlocked) && res.unlocked.some((id) => AGE6_TECH_IDS.has(id))) return true;
    if (res.byCompany && typeof res.byCompany === 'object') {
      for (const rec of Object.values(res.byCompany)) {
        if (rec && Array.isArray(rec.unlocked) && rec.unlocked.some((id) => AGE6_TECH_IDS.has(id))) return true;
      }
    }
  }
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b && (b.buildingId === 'robotics_factory' || b.buildingId === 'automation_hub' || b.buildingId === 'ai_data_center')) {
      return true;
    }
  }
  if (state.supplyChain && state.supplyChain.stockpile && state.supplyChain.stockpile.robotics > 0) return true;
  if (state.supplyChain && state.supplyChain.totalProduced && state.supplyChain.totalProduced.robotics > 0) return true;
  if (state.customs && state.customs.exports && state.customs.exports.robotics > 0) return true;
  if (state.customs && state.customs.imports && state.customs.imports.robotics > 0) return true;
  return false;
}

export function computeCustomsPrices(state) {
  const seed = state && state.seed != null ? state.seed : 0;
  const date = state && state.date && typeof state.date === 'object' ? state.date : {};
  const year = Number.isFinite(date.year) ? date.year : 0;
  const month = Number.isFinite(date.month) ? date.month : 0;
  const monthSeed = hashSeed(`${seed}:customs:prices:${year}:${month}`);
  const catalog = getSetting(state, 'republicMode') === true
    ? ALL_SUPPLY_RESOURCES
    : (isRoboticsCustomsActive(state) && SUPPLY_RESOURCE_BY_ID.robotics
      ? [...SUPPLY_RESOURCES, SUPPLY_RESOURCE_BY_ID.robotics]
      : SUPPLY_RESOURCES);
  const inflationScale = customsInflationScale(state);
  const exportPrices = {};
  const importPrices = {};
  for (let i = 0; i < catalog.length; i++) {
    const res = catalog[i];
    const expPrice = computeDriftedPrice(seed, monthSeed, EXPORT_PRICE_TABLE, res, inflationScale);
    const rawImp = computeDriftedPrice(seed, monthSeed, IMPORT_PRICE_TABLE, res, inflationScale);
    exportPrices[res.id] = expPrice;
    importPrices[res.id] = Math.max(rawImp, Math.ceil(expPrice * IMPORT_EXPORT_SPREAD_MIN));
  }
  return { export: exportPrices, import: importPrices };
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

/**
 * Read-only per-bloc per-resource elasticity multiplier in `[0.75, 1.25]` (default `1.0`).
 * Does not mutate `state`.
 */
function readElasticityMultiplier(state, resId, bloc) {
  const b = normalizeBloc(bloc);
  if (!b || !resId || !state || !state.customs || !state.customs.priceMultipliers) {
    return PRICE_ELASTICITY_DEFAULT;
  }
  const map = state.customs.priceMultipliers[b];
  if (!map || typeof map !== 'object' || !Object.prototype.hasOwnProperty.call(map, resId)) {
    return PRICE_ELASTICITY_DEFAULT;
  }
  return clampElasticity(map[resId]);
}

/**
 * Adjust the per-bloc per-resource price elasticity multiplier in response to traded volume.
 * `direction = -1` for exports (heavy exporting lowers price toward 0.75),
 * `direction = +1` for imports (heavy importing raises price toward 1.25).
 */
function applyElasticityVolume(rec, bloc, resId, qty, direction) {
  const b = normalizeBloc(bloc);
  if (!rec || !b || !resId || !(qty > 0)) return PRICE_ELASTICITY_DEFAULT;
  const map = rec.priceMultipliers[b];
  const cur = Object.prototype.hasOwnProperty.call(map, resId)
    ? clampElasticity(map[resId])
    : PRICE_ELASTICITY_DEFAULT;
  const next = clampElasticity(cur + direction * qty * PRICE_ELASTICITY_STEP);
  map[resId] = next;
  return next;
}

/**
 * Effective unit price for `resId` on `side` (`'export'` or `'import'`) at `bloc` (`'east'`,
 * `'west'`, or unset for baseline). Applies the bloc's live trade-volume elasticity multiplier
 * on top of the current month's drifted base price. Pure read-only (never mutates `state`).
 *
 * @param {object} state game state
 * @param {string} resId supply-chain resource id
 * @param {'export'|'import'} [side='export']
 * @param {'east'|'west'|null} [bloc=null]
 * @returns {number}
 */
export function getEffectiveCustomsPrice(state, resId, side = 'export', bloc = null) {
  if (!state || !resId) return 0;
  const tableSide = side === 'import' ? 'import' : 'export';
  const rec = state.customs && typeof state.customs === 'object' ? state.customs : null;
  const monthKey = currentMonthKey(state);
  const prices = rec && rec.prices && rec.monthKey === monthKey && rec.prices[tableSide] && Object.keys(rec.prices[tableSide]).length > 0
    ? rec.prices
    : computeCustomsPrices(state);
  const base = (prices && prices[tableSide] ? Number(prices[tableSide][resId]) || 0 : 0)
    || computeResourceCustomsPrice(state, resId, tableSide);
  if (!(base > 0)) return 0;
  const mult = readElasticityMultiplier(state, resId, bloc) * blocPriceModifier(state, resId, tableSide, bloc);
  const resolved = Math.max(1, Math.round(base * mult));
  if (tableSide === 'import') {
    const exportEff = getEffectiveCustomsPrice(state, resId, 'export', bloc);
    if (exportEff > 0) return Math.max(resolved, Math.ceil(exportEff * IMPORT_EXPORT_SPREAD_MIN));
  }
  return resolved;
}

/**
 * Smoothly mean-revert all per-bloc per-resource price elasticity multipliers toward `1.0`.
 * Pure deterministic; safe to call each month or cycle. No-op returning null when customs is off.
 *
 * @param {object} state game state
 * @returns {{east: Record<string,number>, west: Record<string,number>}|null}
 */
export function tickCustomsElasticity(state) {
  if (!state || !customsEnabled(state)) return null;
  const rec = ensureCustoms(state);
  for (let bi = 0; bi < CUSTOMS_BLOCS.length; bi++) {
    const bloc = CUSTOMS_BLOCS[bi];
    const map = rec.priceMultipliers[bloc];
    const keys = Object.keys(map);
    for (let i = 0; i < keys.length; i++) {
      const resId = keys[i];
      const cur = clampElasticity(map[resId]);
      const diff = PRICE_ELASTICITY_DEFAULT - cur;
      if (Math.abs(diff) <= 0.001) {
        map[resId] = PRICE_ELASTICITY_DEFAULT;
      } else {
        map[resId] = clampElasticity(cur + diff * PRICE_ELASTICITY_REVERT);
      }
    }
  }
  return rec.priceMultipliers;
}

/**
 * True when tile `(x, y)` lies within `margin` tiles of any map edge (a `margin`-wide border strip).
 *
 * @param {object} map map grid with `width` and `height`
 * @param {number} x tile x
 * @param {number} y tile y
 * @param {number} [margin=BORDER_CUSTOMS_MARGIN]
 * @returns {boolean}
 */
export function isBorderTile(map, x, y, margin = BORDER_CUSTOMS_MARGIN) {
  if (!map || typeof map.width !== 'number' || typeof map.height !== 'number') return false;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  const m = Math.max(0, Math.floor(Number(margin) || 0));
  if (m <= 0) return false;
  return x < m || y < m || x >= map.width - m || y >= map.height - m;
}

/**
 * Determine the border customs bloc for tile `(x, y)` on `map`:
 *  - `'east'` for East / South border edges (settled primarily in local currency / Rubles)
 *  - `'west'` for West / North border edges (settled primarily in hard currency / Dollars)
 *
 * Pure deterministic; returns `null` if `map` or coordinates are invalid/out-of-bounds.
 *
 * @param {object} map map grid with `width` and `height`
 * @param {number} x tile x
 * @param {number} y tile y
 * @returns {'east'|'west'|null}
 */
export function customsBlocForTile(map, x, y) {
  if (!map || typeof map.width !== 'number' || typeof map.height !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
  const distWest = x;
  const distNorth = y;
  const distEast = (map.width - 1) - x;
  const distSouth = (map.height - 1) - y;
  const westNorth = Math.min(distWest, distNorth);
  const eastSouth = Math.min(distEast, distSouth);
  if (eastSouth < westNorth) return 'east';
  if (westNorth < eastSouth) return 'west';
  return x >= map.width / 2 ? 'east' : 'west';
}

/** Origin tile of a city building record. */
function buildingAnchor(b) {
  if (!b || typeof b !== 'object') return null;
  const x = typeof b.originX === 'number' ? b.originX : (typeof b.x === 'number' ? b.x : null);
  const y = typeof b.originY === 'number' ? b.originY : (typeof b.y === 'number' ? b.y : null);
  if (x === null || y === null) return null;
  return { x, y };
}

/** Count clear buildable adjacent tiles around a footprint `(ox, oy, w, h)` for road + rail connections. */
function countClearPerimeter(map, ox, oy, w, h) {
  let clear = 0;
  for (let dx = -1; dx <= w; dx++) {
    for (let dy = -1; dy <= h; dy++) {
      if (dx >= 0 && dx < w && dy >= 0 && dy < h) continue;
      if (Math.abs(dx) === 1 && (dy === -1 || dy === h)) continue; // skip corners
      if (dx === w && (dy === -1 || dy === h)) continue;
      const t = getTile(map, ox + dx, oy + dy);
      if (t && t.terrain !== 'water' && !t.building) clear++;
    }
  }
  return clear;
}

/** Check if a `(w x h)` footprint at `(ox, oy)` can host a border customs house. */
function canPlaceBorderCustoms(map, ox, oy, w, h, margin, requireFlat, minClearNeighbors) {
  if (!isBorderTile(map, ox, oy, margin)) return false;
  let refH = null;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const tx = ox + dx;
      const ty = oy + dy;
      if (!inBounds(map, tx, ty)) return false;
      const t = getTile(map, tx, ty);
      if (!t || t.terrain === 'water' || t.building || t.rail || t.road) return false;
      if (refH === null) refH = t.height;
      else if (requireFlat && t.height !== refH) return false;
    }
  }
  if (minClearNeighbors > 0 && countClearPerimeter(map, ox, oy, w, h) < minClearNeighbors) return false;
  return true;
}

/**
 * Deterministic candidate origin list along the 4 map borders (expanding from edge midpoints
 * outward so road + rail connections have clear room).
 */
function borderCustomsCandidates(map, w, h, margin) {
  const out = [];
  const seen = new Set();
  const push = (x, y) => {
    if (x < 0 || y < 0 || x + w > map.width || y + h > map.height) return;
    if (!isBorderTile(map, x, y, margin)) return;
    const key = `${x},${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ x, y });
  };
  const midX = Math.floor((map.width - w) / 2);
  const midY = Math.floor((map.height - h) / 2);
  const maxSpan = Math.max(map.width, map.height);
  const insetMax = Math.max(0, Math.min(margin - 1, 2));

  // Prefer 1-tile inset first so road/rail can wrap around; fall back to 0-tile and deeper insets.
  const insets = [];
  if (insetMax >= 1) insets.push(1);
  insets.push(0);
  for (let k = 2; k <= insetMax; k++) insets.push(k);

  for (const inset of insets) {
    for (let step = 0; step <= maxSpan; step++) {
      const offsets = step === 0 ? [0] : [step, -step];
      for (const off of offsets) {
        // West edge
        push(inset, midY + off);
        // North edge
        push(midX + off, inset);
        // East edge
        push(map.width - w - inset, midY + off);
        // South edge
        push(midX + off, map.height - h - inset);
      }
    }
  }
  return out;
}

/**
 * Guarantee a completed, border-adjacent `customs_house` (within `margin` tiles of a map edge)
 * on `state.map` for Republic Mode maps, ready for road and rail connections.
 * If a completed border customs house already exists, returns it without creating a duplicate.
 *
 * @param {object} state game state with `map`
 * @param {{margin?:number}|null} [opts=null]
 * @returns {object|null} the border customs house building record, or null if no valid land exists
 */
export function ensureBorderCustomsHouse(state, opts = null) {
  if (!state || !state.map || !Array.isArray(state.map.tiles)) return null;
  const map = state.map;
  const margin = opts && typeof opts.margin === 'number' ? opts.margin : BORDER_CUSTOMS_MARGIN;
  const requestedBloc = normalizeBloc(opts && opts.bloc);
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== CUSTOMS_HOUSE_ID) continue;
    const anchor = buildingAnchor(b);
    if (!anchor || !isBorderTile(map, anchor.x, anchor.y, margin)) continue;
    const existingBloc = normalizeBloc(b.customsBloc) || customsBlocForTile(map, anchor.x, anchor.y);
    if (requestedBloc && existingBloc !== requestedBloc) continue;
    if (!b.customsBloc && existingBloc) b.customsBloc = existingBloc;
    if (requestedBloc && b.mixedCurrency) delete b.mixedCurrency;
    return b;
  }

  const spec = CUSTOMS_BUILDING_BY_ID[CUSTOMS_HOUSE_ID];
  const w = spec && spec.w ? spec.w : 3;
  const h = spec && spec.h ? spec.h : 2;
  const allCandidates = borderCustomsCandidates(map, w, h, margin);
  const candidates = requestedBloc
    ? allCandidates.filter((c) => customsBlocForTile(map, c.x, c.y) === requestedBloc)
    : allCandidates;

  let chosen = null;
  // Pass 1: flat footprint with >= 2 clear adjacent land tiles (road + rail ready)
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (canPlaceBorderCustoms(map, c.x, c.y, w, h, margin, true, 2)) {
      chosen = c;
      break;
    }
  }
  // Pass 2: any unoccupied non-water border footprint (levelled to anchor height)
  if (!chosen) {
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (canPlaceBorderCustoms(map, c.x, c.y, w, h, margin, false, 0)) {
        chosen = c;
        break;
      }
    }
  }
  if (!chosen) return null;

  const customsBloc = requestedBloc || customsBlocForTile(map, chosen.x, chosen.y);

  if (!Array.isArray(state.cityBuildings)) state.cityBuildings = [];
  let maxId = state._cityBuildingSeq || 0;
  for (let i = 0; i < state.cityBuildings.length; i++) {
    const b = state.cityBuildings[i];
    if (b && typeof b.id === 'number' && b.id > maxId) maxId = b.id;
  }
  const id = maxId + 1;
  state._cityBuildingSeq = id;

  const anchorTile = getTile(map, chosen.x, chosen.y);
  const baseHeight = anchorTile ? anchorTile.height : 0;
  const tiles = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const tx = chosen.x + dx;
      const ty = chosen.y + dy;
      const tile = getTile(map, tx, ty);
      tile.height = baseHeight;
      tile.building = {
        type: 'city',
        id,
        buildingId: CUSTOMS_HOUSE_ID,
        originX: chosen.x,
        originY: chosen.y,
        w,
        h,
        rot: 0,
        anchor: dx === 0 && dy === 0,
        stage: 3,
        progress: 100,
        customsBloc,
      };
      tiles.push({ x: tx, y: ty });
    }
  }

  const building = {
    id,
    buildingId: CUSTOMS_HOUSE_ID,
    category: spec ? spec.category : 'industrial',
    originX: chosen.x,
    originY: chosen.y,
    w,
    h,
    rot: 0,
    tiles,
    stage: 3,
    progress: 100,
    buildTicks: spec ? spec.buildTicks : 48,
    speedMultiplier: 1,
    materialsUsed: false,
    cost: 0,
    suitability: 'ideal',
    pop: spec ? spec.pop : 0,
    jobs: spec ? spec.jobs : 24,
    builtTick: typeof state.tick === 'number' ? state.tick : 0,
    isBorder: true,
    customsBloc,
  };
  // Stamp a 1–2 tile 'street' road stub immediately adjacent to the border customs house
  // (pointing inward from the map edge) so Day-1 depots/stops can connect immediately.
  stampCustomsRoadStub(map, chosen.x, chosen.y, w, h, baseHeight);

  // Preserve backward-compatible 60/40 mixed currency settlement for single-house legacy calls
  // without an explicit bloc; explicit `{ bloc }` or `ensureDualBlocCustoms` activates bloc currency.
  if (!requestedBloc) building.mixedCurrency = true;
  state.cityBuildings.push(building);
  return building;
}

/** True when tile `(x, y)` is valid open land for stamping a border customs road stub. */
function isStubTileBuildable(map, x, y, baseHeight, maxHeightDiff) {
  if (!inBounds(map, x, y)) return false;
  const t = getTile(map, x, y);
  if (!t || t.terrain === 'water' || t.building || t.rail) return false;
  if (t.object || t.canal || t.aqueduct || t.playerTunnel || t.playerBridge || t.bridgeDeck !== undefined) {
    return false;
  }
  return Math.abs(t.height - baseHeight) <= maxHeightDiff;
}

/**
 * Deterministically stamp a 1–2 tile `'street'` road stub immediately adjacent to a border
 * customs house footprint `(ox, oy, w, h)`, pointing inward from the nearest map edge.
 * Never overwrites buildings, water, or rail tiles.
 */
function stampCustomsRoadStub(map, ox, oy, w, h, baseHeight) {
  const dW = ox;
  const dN = oy;
  const dE = map.width - (ox + w);
  const dS = map.height - (oy + h);

  // Order the 4 sides so the inward-pointing side (opposite the nearest map edge) is tried first.
  const sides = [
    { dist: dW, dx: 1, dy: 0, start: (k) => ({ x: ox + w, y: oy + k }), span: h },
    { dist: dE, dx: -1, dy: 0, start: (k) => ({ x: ox - 1, y: oy + k }), span: h },
    { dist: dN, dx: 0, dy: 1, start: (k) => ({ x: ox + k, y: oy + h }), span: w },
    { dist: dS, dx: 0, dy: -1, start: (k) => ({ x: ox + k, y: oy - 1 }), span: w },
  ];
  sides.sort((a, b) => a.dist - b.dist);

  // Pass 1: flat 2-tile stub; Pass 2: gentle-slope 2-tile stub; Pass 3: flat 1-tile stub; Pass 4: gentle-slope 1-tile stub.
  const passes = [
    { len: 2, maxDiff: 0 },
    { len: 2, maxDiff: 1 },
    { len: 1, maxDiff: 0 },
    { len: 1, maxDiff: 1 },
  ];

  for (let pi = 0; pi < passes.length; pi++) {
    const { len, maxDiff } = passes[pi];
    for (let si = 0; si < sides.length; si++) {
      const side = sides[si];
      const mid = Math.floor(side.span / 2);
      const offsets = [mid];
      for (let k = 0; k < side.span; k++) if (k !== mid) offsets.push(k);

      for (let oi = 0; oi < offsets.length; oi++) {
        const p0 = side.start(offsets[oi]);
        if (!isStubTileBuildable(map, p0.x, p0.y, baseHeight, maxDiff)) continue;
        if (len === 2) {
          const p1 = { x: p0.x + side.dx, y: p0.y + side.dy };
          if (!isStubTileBuildable(map, p1.x, p1.y, baseHeight, maxDiff)) continue;
          const t0 = getTile(map, p0.x, p0.y);
          const t1 = getTile(map, p1.x, p1.y);
          for (const t of [t0, t1]) {
            if (t.terrain === 'forest' || t.terrain === 'rock') t.terrain = 'grass';
            if (!t.road) {
              t.roadType = 'street';
              t.roadLanes = 2;
              if (!t.owner) t.owner = 'town';
            }
          }
          linkTiles(map, 'road', p0.x, p0.y, p1.x, p1.y);
          return [p0, p1];
        }
        const t0 = getTile(map, p0.x, p0.y);
        if (t0.terrain === 'forest' || t0.terrain === 'rock') t0.terrain = 'grass';
        if (!t0.road) {
          t0.roadType = 'street';
          t0.roadLanes = 2;
          if (!t0.owner) t0.owner = 'town';
        }
        t0.road |= side.dx !== 0 ? AXIS_BITS.x : AXIS_BITS.y;
        return [p0];
      }
    }
  }
  return [];
}

/**
 * Ensure both an Eastern-bloc (East/South edge, local currency) and Western-bloc (West/North edge,
 * hard currency) completed border customs house exist on `state.map`. Idempotent.
 *
 * @param {object} state game state with `map`
 * @param {{margin?:number}|null} [opts=null]
 * @returns {{east: object|null, west: object|null}}
 */
export function ensureDualBlocCustoms(state, opts = null) {
  if (!state || !state.map || !Array.isArray(state.map.tiles)) {
    return { east: null, west: null };
  }
  if (customsEnabled(state)) ensureCustoms(state);
  const margin = opts && typeof opts.margin === 'number' ? opts.margin : BORDER_CUSTOMS_MARGIN;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== CUSTOMS_HOUSE_ID) continue;
    const anchor = buildingAnchor(b);
    if (!anchor || !isBorderTile(state.map, anchor.x, anchor.y, margin)) continue;
    if (!b.customsBloc) b.customsBloc = customsBlocForTile(state.map, anchor.x, anchor.y);
    if (b.mixedCurrency) delete b.mixedCurrency;
  }
  const east = ensureBorderCustomsHouse(state, { ...(opts || {}), bloc: 'east' });
  const west = ensureBorderCustomsHouse(state, { ...(opts || {}), bloc: 'west' });
  return { east, west };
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
 * Resolve the active customs bloc (`'east'` or `'west'`) for `station`, or `null` when unset
 * or served only by a legacy mixed-currency customs house (falling back to 60/40 settlement).
 *
 * @param {object} state game state
 * @param {object|null} station station record
 * @param {number} [radius=CUSTOMS_RADIUS]
 * @returns {'east'|'west'|null}
 */
export function stationCustomsBloc(state, station, radius = CUSTOMS_RADIUS) {
  if (!station) return null;
  const direct = normalizeBloc(station.customsBloc);
  if (direct) return direct;
  const tiles = stationFreightTiles(station);
  let bestHouse = null;
  let bestDist = Infinity;
  let bestId = Infinity;
  for (let i = 0; i < tiles.length; i++) {
    const house = customsHouseNear(state, tiles[i].x, tiles[i].y, radius);
    if (!house) continue;
    const anchor = buildingAnchor(house);
    const d = anchor ? Math.abs(anchor.x - tiles[i].x) + Math.abs(anchor.y - tiles[i].y) : Infinity;
    const id = typeof house.id === 'number' ? house.id : Infinity;
    if (d < bestDist || (d === bestDist && id < bestId)) {
      bestHouse = house;
      bestDist = d;
      bestId = id;
    }
  }
  if (!bestHouse || bestHouse.mixedCurrency) return null;
  return normalizeBloc(bestHouse.customsBloc);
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

/** Current physical customs bay throughput cycle index, derived from `state.tick`. */
export function customsBayCycleKey(state) {
  const tick = state && typeof state.tick === 'number' && Number.isFinite(state.tick) ? state.tick : 0;
  return Math.floor(tick / CUSTOMS_BAY_CYCLE_TICKS);
}

/** Count completed customs houses within `CUSTOMS_RADIUS` of `station`. */
function customsHousesCoveringStation(state, station) {
  if (!station) return completedCustomsHouses(state).length;
  const tiles = stationFreightTiles(station);
  const houses = completedCustomsHouses(state);
  let count = 0;
  for (let i = 0; i < houses.length; i++) {
    const anchor = buildingAnchor(houses[i]);
    if (!anchor) continue;
    for (let k = 0; k < tiles.length; k++) {
      if (Math.abs(anchor.x - tiles[k].x) + Math.abs(anchor.y - tiles[k].y) <= CUSTOMS_RADIUS) {
        count++;
        break;
      }
    }
  }
  return count;
}

/**
 * Per-cycle physical bay capacity (units) at `station` (or map-wide when `station` is null).
 * Scales linearly with the number of completed customs houses covering the station (minimum 1).
 *
 * @param {object} state game state
 * @param {object|null} [station=null]
 * @returns {number}
 */
export function customsBayCapacity(state, station = null) {
  if (station && typeof station.customsBayCapacity === 'number' && station.customsBayCapacity > 0) {
    return Math.floor(station.customsBayCapacity);
  }
  const houses = customsHousesCoveringStation(state, station);
  return Math.max(1, houses) * CUSTOMS_BAY_CAPACITY;
}

/** Reset per-cycle bay counters lazily when `state.tick` advances to a new cycle. */
function syncCustomsBayCycle(state, rec) {
  const q = rec.customsQueue;
  const key = customsBayCycleKey(state);
  if (q.cycleKey !== key) {
    q.cycleKey = key;
    q.usedUnits = 0;
    q.byStation = {};
  }
  return q;
}

/**
 * Remaining physical bay throughput (units) available in the current cycle at `station` (or globally).
 * Does not mutate `state` when `state.customs` does not exist yet.
 *
 * @param {object} state game state
 * @param {object|null} [station=null]
 * @returns {number}
 */
export function customsBayRemaining(state, station = null) {
  if (!state) return 0;
  const cap = customsBayCapacity(state, station);
  const rec = state.customs && typeof state.customs === 'object' ? state.customs : null;
  if (!rec || !rec.customsQueue) return cap;
  const key = customsBayCycleKey(state);
  if (rec.customsQueue.cycleKey !== key) return cap;
  if (station && station.id != null) {
    const used = Number(rec.customsQueue.byStation && rec.customsQueue.byStation[String(station.id)]) || 0;
    return Math.max(0, cap - used);
  }
  const used = Number(rec.customsQueue.usedUnits) || 0;
  return Math.max(0, cap - used);
}

/**
 * Reserve up to `units` of physical customs bay capacity for the current cycle.
 *
 * @param {object} state game state
 * @param {number} units requested cargo units
 * @param {object|null} [station=null]
 * @returns {{granted:number, remaining:number, capacity:number, throttled:number}}
 */
export function consumeCustomsBay(state, units, station = null) {
  const req = Math.max(0, Math.floor(Number(units) || 0));
  if (!state || !customsEnabled(state)) {
    return { granted: 0, remaining: 0, capacity: 0, throttled: req };
  }
  const rec = ensureCustoms(state);
  const q = syncCustomsBayCycle(state, rec);
  const cap = customsBayCapacity(state, station);
  q.capacity = cap;
  const stKey = station && station.id != null ? String(station.id) : null;
  const used = stKey ? (Number(q.byStation[stKey]) || 0) : (Number(q.usedUnits) || 0);
  const rem = Math.max(0, cap - used);
  const granted = Math.min(req, rem);
  const throttled = req - granted;
  if (granted > 0) {
    q.usedUnits += granted;
    if (stKey) q.byStation[stKey] = used + granted;
  }
  if (throttled > 0) q.throttledUnits += throttled;
  return {
    granted,
    remaining: Math.max(0, rem - granted),
    capacity: cap,
    throttled,
  };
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
export function settleExport(state, resId, units, opts = null, ownerId = null) {
  if (!state || !customsEnabled(state)) return { local: 0, hard: 0, price: 0, ok: false };
  const rec = ensureCustoms(state);
  const prices = refreshCustomsPrices(state);
  const bloc = normalizeBloc(opts && opts.bloc);
  const oid = ownerId !== null && ownerId !== undefined ? ownerId : (opts && opts.ownerId !== undefined ? opts.ownerId : null);
  const price = bloc
    ? getEffectiveCustomsPrice(state, resId, 'export', bloc)
    : ((prices && prices.export ? prices.export[resId] || 0 : 0) || computeResourceCustomsPrice(state, resId, 'export'));
  const qty = Math.max(0, Math.floor(Number(units) || 0));
  if (qty <= 0 || price <= 0) return { local: 0, hard: 0, price, ok: false };
  const total = price * qty;
  let local;
  let hard;
  if (bloc === 'east') {
    local = total;
    hard = 0;
  } else if (bloc === 'west') {
    local = 0;
    hard = total;
  } else {
    local = Math.round(total * EXPORT_LOCAL_SHARE);
    hard = total - local;
  }
  rec.exports[resId] = (rec.exports[resId] || 0) + qty;
  rec.revenueLocal += local;
  rec.revenueHard += hard;
  rec.monthLocal += local;
  rec.monthHard += hard;
  rec.monthExports[resId] = (rec.monthExports[resId] || 0) + qty;
  const isHost = oid == null;
  const exportPayee = companyById(state, oid) || state.company;
  if (isHost) {
    rec.hardCurrency += hard;
  } else if (exportPayee && hard > 0) {
    exportPayee.hardCurrency = (Number(exportPayee.hardCurrency) || 0) + hard;
  }
  if (local > 0) creditCompany(exportPayee, local, 'commerce');
  if (isHost && !isStrictDualCurrency(state) && exportPayee && typeof exportPayee.money === 'number' && exportPayee.money < 0 && rec.hardCurrency > 0) {
    const convert = Math.min(rec.hardCurrency, Math.ceil(-exportPayee.money));
    if (convert > 0) {
      rec.hardCurrency -= convert;
      creditCompany(exportPayee, convert, 'commerce');
    }
  }
  if (bloc) {
    const bucket = rec.byBloc[bloc];
    bucket.exports[resId] = (bucket.exports[resId] || 0) + qty;
    bucket.local += local;
    bucket.hard += hard;
    applyElasticityVolume(rec, bloc, resId, qty, -1);
  }
  return bloc ? { local, hard, price, ok: true, bloc } : { local, hard, price, ok: true };
}

/**
 * Export settlement gate for a recipe building: goods leave only through customs. When the building
 * has no customs-covered freight station within reach the produced units earn nothing and are
 * recorded as blocked in `state.customs` (the shortage list contract in simulation/industry/supplyChain.js is untouched).
 *
 * In Republic Mode (`physicalCustomsOnly(state)`), building-level auto-export payouts are disabled
 * so goods must be physically hauled by vehicles to a Customs station.
 *
 * @param {object} state game state
 * @param {object} building completed recipe building record
 * @param {string|null} resId the exported (primary output) resource
 * @param {number} units units produced this cycle
 * @returns {{local:number, hard:number, price:number, ok:boolean, reason?:string}}
 */
export function settleBuildingExport(state, building, resId, units) {
  if (!state || !customsEnabled(state)) return { local: 0, hard: 0, price: 0, ok: false };
  if (physicalCustomsOnly(state)) {
    return { local: 0, hard: 0, price: 0, ok: false, reason: 'physical transport required' };
  }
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
  const bOwner = building && building.ownerId != null ? building.ownerId : null;
  return settleExport(state, resId, units, null, bOwner);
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
export function settleImport(state, resId, units, opts = null, ownerId = null) {
  if (!state || !customsEnabled(state)) {
    return { ok: false, cost: 0, hard: 0, local: 0, price: 0, reason: 'off' };
  }
  const rec = ensureCustoms(state);
  const prices = refreshCustomsPrices(state);
  const bloc = normalizeBloc(opts && opts.bloc);
  const oid = ownerId !== null && ownerId !== undefined ? ownerId : (opts && opts.ownerId !== undefined ? opts.ownerId : null);
  const price = bloc
    ? getEffectiveCustomsPrice(state, resId, 'import', bloc)
    : ((prices && prices.import ? prices.import[resId] || 0 : 0) || computeResourceCustomsPrice(state, resId, 'import'));
  const qty = Math.max(0, Math.floor(Number(units) || 0));
  const cost = Math.round(price * qty * CUSTOMS_IMPORT_MARKUP);
  if (!(cost > 0)) return bloc ? { ok: true, cost: 0, hard: 0, local: 0, price, bloc } : { ok: true, cost: 0, hard: 0, local: 0, price };
  const isHost = oid == null;
  const company = companyById(state, oid) || state.company;
  const purse = isHost
    ? Math.max(0, Number(rec.hardCurrency) || 0)
    : Math.max(0, Number(company && company.hardCurrency) || 0);
  const money = company && Number.isFinite(company.money) ? company.money : 0;
  const localAvail = Math.max(0, money);
  const strictCurrency = isStrictDualCurrency(state);
  let fromHard;
  let fromLocal;
  if (strictCurrency) {
    if (bloc === 'east') {
      if (localAvail < cost) {
        return { ok: false, cost, hard: 0, local: 0, price, bloc, reason: 'not enough local currency' };
      }
      fromLocal = cost;
      fromHard = 0;
    } else {
      if (purse < cost) {
        return bloc
          ? { ok: false, cost, hard: 0, local: 0, price, bloc, reason: 'not enough hard currency' }
          : { ok: false, cost, hard: 0, local: 0, price, reason: 'not enough hard currency' };
      }
      fromHard = cost;
      fromLocal = 0;
    }
  } else {
    if (purse + localAvail < cost) {
      return { ok: false, cost, hard: 0, local: 0, price, reason: 'not enough money' };
    }
    if (bloc === 'east') {
      // Eastern bloc settles imports in local currency first, falling back to hard currency if needed.
      fromLocal = Math.min(localAvail, cost);
      fromHard = cost - fromLocal;
    } else {
      // Western bloc (and unset fallback) settles imports in hard currency first, then local currency.
      fromHard = Math.min(purse, cost);
      fromLocal = cost - fromHard;
    }
  }
  if (isHost) {
    rec.hardCurrency = purse - fromHard;
  } else if (company && fromHard > 0) {
    company.hardCurrency = purse - fromHard;
  }
  if (fromLocal > 0 && company && typeof company.money === 'number') {
    if (company.ledger && company.ledger.current) spend(company, 'customsImports', fromLocal);
    else company.money -= fromLocal;
  }
  rec.imports[resId] = (rec.imports[resId] || 0) + qty;
  rec.monthImports[resId] = (rec.monthImports[resId] || 0) + qty;
  rec.monthImportCost += cost;
  rec.monthImportHard = (rec.monthImportHard || 0) + fromHard; // hard-currency share (state budget ledger)
  if (bloc) {
    const bucket = rec.byBloc[bloc];
    bucket.imports[resId] = (bucket.imports[resId] || 0) + qty;
    bucket.importCost += cost;
    applyElasticityVolume(rec, bloc, resId, qty, 1);
  }
  return bloc
    ? { ok: true, cost, hard: fromHard, local: fromLocal, price, bloc }
    : { ok: true, cost, hard: fromHard, local: fromLocal, price };
}

/**
 * Maximum integer units of `resId` (up to `maxUnits`) that the combined hard + local purses can
 * currently afford at the active import price with `CUSTOMS_IMPORT_MARKUP`.
 *
 * @param {object} state game state
 * @param {string} resId supply-chain resource id
 * @param {number} maxUnits upper bound on units
 * @param {{bloc?:'east'|'west'|null}|null} [opts=null]
 * @returns {number}
 */
export function maxAffordableImportUnits(state, resId, maxUnits, opts = null, ownerId = null) {
  const cap = Math.max(0, Math.floor(Number(maxUnits) || 0));
  if (!state || !customsEnabled(state) || cap <= 0) return 0;
  const rec = ensureCustoms(state);
  const prices = refreshCustomsPrices(state);
  const bloc = normalizeBloc(opts && opts.bloc);
  const oid = ownerId !== null && ownerId !== undefined ? ownerId : (opts && opts.ownerId !== undefined ? opts.ownerId : null);
  const price = bloc
    ? getEffectiveCustomsPrice(state, resId, 'import', bloc)
    : ((prices && prices.import ? prices.import[resId] || 0 : 0) || computeResourceCustomsPrice(state, resId, 'import'));
  if (!(price > 0)) return 0;
  const isHost = oid == null;
  const company = companyById(state, oid) || state.company;
  const purse = isHost
    ? Math.max(0, Number(rec.hardCurrency) || 0)
    : Math.max(0, Number(company && company.hardCurrency) || 0);
  const money = company && Number.isFinite(company.money) ? company.money : 0;
  const localAvail = Math.max(0, money);
  const funds = isStrictDualCurrency(state)
    ? (bloc === 'east' ? localAvail : purse)
    : (purse + localAvail);
  if (!(funds > 0)) return 0;
  let qty = Math.min(cap, Math.floor(funds / (price * CUSTOMS_IMPORT_MARKUP)));
  while (qty < cap && Math.round(price * (qty + 1) * CUSTOMS_IMPORT_MARKUP) <= funds) qty++;
  while (qty > 0 && Math.round(price * qty * CUSTOMS_IMPORT_MARKUP) > funds) qty--;
  return Math.max(0, qty);
}

/**
 * Physical vehicle import at a Customs station: checks bay capacity and available funds, purchases
 * the deliverable units via `settleImport` (honoring the station's customs bloc currency preference),
 * and consumes bay throughput.
 *
 * @param {object} state game state
 * @param {string} cargoId vehicle cargo ID (e.g. `'STEL'`, `'COAL'`)
 * @param {number} maxUnits maximum units the vehicle can load
 * @param {object|null} [station=null] customs station
 * @returns {{ok:boolean, units:number, resId:string|null, cost:number, hard:number, local:number, price:number, throttled:number, bloc?:'east'|'west'|null, reason?:string}}
 */
export function settleVehicleImport(state, cargoId, maxUnits, station = null, ownerId = null) {
  const req = Math.max(0, Math.floor(Number(maxUnits) || 0));
  if (!state || !customsEnabled(state)) {
    return { ok: false, units: 0, resId: null, cost: 0, hard: 0, local: 0, price: 0, throttled: 0, reason: 'off' };
  }
  const resId = cargoToCustomsResource(cargoId);
  if (!resId) {
    return { ok: false, units: 0, resId: null, cost: 0, hard: 0, local: 0, price: 0, throttled: 0, reason: 'unmapped cargo' };
  }
  if (req <= 0) {
    return { ok: false, units: 0, resId, cost: 0, hard: 0, local: 0, price: 0, throttled: 0, reason: 'no room' };
  }
  const bayRem = customsBayRemaining(state, station);
  if (bayRem <= 0) {
    const bay = consumeCustomsBay(state, req, station);
    return { ok: false, units: 0, resId, cost: 0, hard: 0, local: 0, price: 0, throttled: bay.throttled, reason: 'bay full' };
  }
  const bloc = stationCustomsBloc(state, station);
  const blocOpts = bloc ? { bloc } : null;
  const capByBay = Math.min(req, bayRem);
  const buyUnits = maxAffordableImportUnits(state, resId, capByBay, blocOpts, ownerId);
  if (buyUnits <= 0) {
    return { ok: false, units: 0, resId, cost: 0, hard: 0, local: 0, price: 0, throttled: 0, reason: 'not enough money' };
  }
  const imp = settleImport(state, resId, buyUnits, blocOpts, ownerId);
  if (!imp.ok) {
    return { ok: false, units: 0, resId, cost: imp.cost, hard: 0, local: 0, price: imp.price, throttled: 0, reason: imp.reason };
  }
  const bay = consumeCustomsBay(state, buyUnits, station);
  const throttled = Math.max(0, req - capByBay) + bay.throttled;
  return {
    ok: true,
    units: buyUnits,
    resId,
    cost: imp.cost,
    hard: imp.hard,
    local: imp.local,
    price: imp.price,
    throttled,
    bloc: bloc || null,
  };
}

/**
 * Physical vehicle export at a Customs station: checks bay capacity and sells the unloaded units
 * via `settleExport` at the current border export price (honoring the station's customs bloc).
 *
 * @param {object} state game state
 * @param {string} cargoId vehicle cargo ID (e.g. `'COAL'`, `'STEL'`)
 * @param {number} units cargo units aboard the vehicle
 * @param {object|null} [station=null] customs station
 * @returns {{ok:boolean, units:number, resId:string|null, local:number, hard:number, price:number, throttled:number, bloc?:'east'|'west'|null, reason?:string}}
 */
export function settleVehicleExport(state, cargoId, units, station = null, ownerId = null) {
  const req = Math.max(0, Math.floor(Number(units) || 0));
  if (!state || !customsEnabled(state)) {
    return { ok: false, units: 0, resId: null, local: 0, hard: 0, price: 0, throttled: 0, reason: 'off' };
  }
  const resId = cargoToCustomsResource(cargoId);
  if (!resId) {
    return { ok: false, units: 0, resId: null, local: 0, hard: 0, price: 0, throttled: 0, reason: 'unmapped cargo' };
  }
  if (req <= 0) {
    return { ok: false, units: 0, resId, local: 0, hard: 0, price: 0, throttled: 0, reason: 'empty' };
  }
  const bay = consumeCustomsBay(state, req, station);
  if (bay.granted <= 0) {
    return { ok: false, units: 0, resId, local: 0, hard: 0, price: 0, throttled: bay.throttled, reason: 'bay full' };
  }
  const bloc = stationCustomsBloc(state, station);
  const exp = settleExport(state, resId, bay.granted, bloc ? { bloc } : null, ownerId);
  if (!exp.ok) {
    return { ok: false, units: 0, resId, local: 0, hard: 0, price: exp.price, throttled: bay.throttled, reason: 'unpriced' };
  }
  if ((state.singularity && typeof state.singularity === 'object') || getSetting(state, 'singularityMode') === true) {
    if (!state.singularity || typeof state.singularity !== 'object') {
      state.singularity = {
        stageIndex: 0,
        achieved: false,
        achievedYear: null,
        achievedMonth: null,
        totalSalesRevenue: 0,
        wealthInvested: 0,
        researchPoints: 0,
        researchBudgetRate: 0.25,
        autoResearch: false,
        productsSold: {},
        contributedGoods: {},
        unlockedStages: [],
      };
    }
    const sg = state.singularity;
    const revenue = (Number(exp.local) || 0) + (Number(exp.hard) || 0);
    sg.totalSalesRevenue = (Number(sg.totalSalesRevenue) || 0) + revenue;
    if (!sg.productsSold || typeof sg.productsSold !== 'object') sg.productsSold = {};
    sg.productsSold[cargoId] = (Number(sg.productsSold[cargoId]) || 0) + bay.granted;
  }
  return {
    ok: true,
    units: bay.granted,
    resId,
    local: exp.local,
    hard: exp.hard,
    price: exp.price,
    throttled: bay.throttled,
    bloc: bloc || null,
  };
}

/**
 * Import foreign / guest workers through Border Customs to staff workplaces immediately.
 * Pure deterministic aggregate accounting (zero individual sprites).
 *
 * @param {object} state game state
 * @param {number} count number of workers to import (positive integer)
 * @param {{skilled?:boolean, station?:object|null, ownerId?:string|number|null}} [opts={}]
 * @returns {{ok:boolean, count?:number, skilled?:boolean, cost?:number, seatsCredited?:number, error?:string}}
 */
export function importForeignWorkers(state, count, opts = {}) {
  if (!state || !customsEnabled(state)) {
    return { ok: false, error: 'Customs not enabled' };
  }
  const qty = Math.floor(Number(count) || 0);
  if (qty <= 0) {
    return { ok: false, error: 'Worker count must be positive' };
  }
  const skilled = Boolean(opts && opts.skilled);
  const wage = skilled ? FOREIGN_WORKER_WAGE_SKILLED : FOREIGN_WORKER_WAGE_UNSKILLED;
  const cost = qty * wage;
  const oid = opts && opts.ownerId !== undefined ? opts.ownerId : null;
  const company = companyById(state, oid) || state.company;
  const money = company && Number.isFinite(company.money) ? company.money : 0;
  if (!company || money < cost) {
    return { ok: false, error: 'Insufficient funds', cost };
  }

  if (company.ledger && company.ledger.current) {
    spend(company, 'customsImports', cost);
  } else {
    company.money -= cost;
  }

  const rec = ensureCustoms(state);
  rec.foreignWorkersImported = (Number(rec.foreignWorkersImported) || 0) + qty;
  rec.foreignWagesPaid = (Number(rec.foreignWagesPaid) || 0) + cost;

  const totalSeats = qty * 4;
  let seatsCredited = 0;
  const station = opts && opts.station ? opts.station : null;
  if (station && Array.isArray(state.industries) && state.industries.length > 0) {
    const tiles = Array.isArray(station.tiles) && station.tiles.length > 0
      ? station.tiles
      : (Number.isFinite(station.x) && Number.isFinite(station.y)
        ? [{ x: station.x, y: station.y, radius: Number.isFinite(station.radius) ? station.radius : 4 }]
        : []);
    const nearby = [];
    for (let i = 0; i < state.industries.length; i++) {
      const ind = state.industries[i];
      if (!ind) continue;
      let covered = false;
      for (let j = 0; j < tiles.length; j++) {
        const t = tiles[j];
        const r = Number.isFinite(t.radius) ? t.radius : ({ rail: 4, bus: 3, truck: 3 }[t.kind] ?? 4);
        if (
          t.x + r >= ind.x &&
          t.x - r <= ind.x + (ind.w || 3) - 1 &&
          t.y + r >= ind.y &&
          t.y - r <= ind.y + (ind.h || 3) - 1
        ) {
          covered = true;
          break;
        }
      }
      if (covered) nearby.push(ind);
    }
    if (nearby.length > 0) {
      const perInd = totalSeats / nearby.length;
      for (let i = 0; i < nearby.length; i++) {
        nearby[i].commuterSeatsThisMonth = (Number(nearby[i].commuterSeatsThisMonth) || 0) + perInd;
        seatsCredited += perInd;
      }
    }
  }

  if (seatsCredited === 0) {
    rec.foreignWorkerPool = (Number(rec.foreignWorkerPool) || 0) + qty;
  }

  return { ok: true, count: qty, skilled, cost, seatsCredited };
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
  if (!isStrictDualCurrency(state) && state.company && typeof state.company.money === 'number' && state.company.money < 0 && rec.hardCurrency > 0) {
    const convert = Math.min(rec.hardCurrency, Math.ceil(-state.company.money));
    if (convert > 0) {
      rec.hardCurrency -= convert;
      creditCompany(state.company, convert, 'commerce');
    }
  }
  tickCustomsElasticity(state);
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
  const cycleKey = customsBayCycleKey(state);
  const bayCap = customsBayCapacity(state, null);
  const q = rec && rec.customsQueue ? rec.customsQueue : null;
  const bayUsed = q && q.cycleKey === cycleKey ? (Number(q.usedUnits) || 0) : 0;
  const eastMultipliers = {};
  const westMultipliers = {};
  if (rec && rec.priceMultipliers) {
    const em = rec.priceMultipliers.east || {};
    for (const k of Object.keys(em)) eastMultipliers[k] = clampElasticity(em[k]);
    const wm = rec.priceMultipliers.west || {};
    for (const k of Object.keys(wm)) westMultipliers[k] = clampElasticity(wm[k]);
  }
  let eastHouses = 0;
  let westHouses = 0;
  for (let i = 0; i < houses.length; i++) {
    const h = houses[i];
    let hb = normalizeBloc(h.customsBloc);
    if (!hb && state.map) {
      const anchor = buildingAnchor(h);
      if (anchor && isBorderTile(state.map, anchor.x, anchor.y)) {
        hb = customsBlocForTile(state.map, anchor.x, anchor.y);
      }
    }
    if (hb === 'east') eastHouses++;
    else if (hb === 'west') westHouses++;
  }
  const eastBucket = rec && rec.byBloc && rec.byBloc.east ? rec.byBloc.east : null;
  const westBucket = rec && rec.byBloc && rec.byBloc.west ? rec.byBloc.west : null;
  return {
    monthKey,
    prices,
    priceMultipliers: { east: eastMultipliers, west: westMultipliers },
    blocs: {
      east: {
        houses: eastHouses,
        currency: 'local',
        exports: eastBucket ? { ...eastBucket.exports } : {},
        imports: eastBucket ? { ...eastBucket.imports } : {},
        local: eastBucket ? (Number(eastBucket.local) || 0) : 0,
        hard: eastBucket ? (Number(eastBucket.hard) || 0) : 0,
        importCost: eastBucket ? (Number(eastBucket.importCost) || 0) : 0,
        priceMultipliers: { ...eastMultipliers },
      },
      west: {
        houses: westHouses,
        currency: 'hard',
        exports: westBucket ? { ...westBucket.exports } : {},
        imports: westBucket ? { ...westBucket.imports } : {},
        local: westBucket ? (Number(westBucket.local) || 0) : 0,
        hard: westBucket ? (Number(westBucket.hard) || 0) : 0,
        importCost: westBucket ? (Number(westBucket.importCost) || 0) : 0,
        priceMultipliers: { ...westMultipliers },
      },
    },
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
    customsQueue: {
      cycleKey,
      usedUnits: bayUsed,
      capacity: bayCap,
      remainingUnits: Math.max(0, bayCap - bayUsed),
      throttledUnits: q ? (Number(q.throttledUnits) || 0) : 0,
    },
    customsHouses: houses.length,
    hasCustomsHouse: houses.length > 0,
    foreignWorkersImported: rec ? Math.max(0, Number(rec.foreignWorkersImported) || 0) : 0,
    foreignWagesPaid: rec ? Math.max(0, Number(rec.foreignWagesPaid) || 0) : 0,
    foreignWorkerPool: rec ? Math.max(0, Number(rec.foreignWorkerPool) || 0) : 0,
    enabled: true,
  };
}

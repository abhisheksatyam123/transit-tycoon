/**
 * Material construction (Workers & Resources style): staged city-building sites must receive
 * their steel and concrete before the construction crews can finish the job.
 * Pure simulation module — no DOM, no Math.random. Deterministic object/array order throughout.
 *
 * Gated by the `materialConstruction` setting (default off). A site lives as plain JSON on the
 * city-building record: `building.site = { required: { steel, concrete }, delivered: { ... } }`.
 * `cityBuildings.placeCityBuilding` only creates sites for staged, non-free placements while the
 * setting is on; everything here is a no-op for buildings without a site, so turning the setting
 * off restores exactly the classic behaviour.
 *
 * Integration hooks for freight deliveries (wired outside this module):
 *  - `findSiteNear(state, x, y, resId, radius)` picks the nearest unfinished site that still needs
 *    `resId` (Manhattan distance from the origin, ties by ascending building id).
 *  - `siteAcceptsResource(state, building, resId)` / `creditSite(state, building, resId, qty)`
 *    deliver accepted units into the site.
 *  - `drawSiteFromStorages(state, building)` is the non-physical fallback: when `physicalResources`
 *    is off the site draws from the global `state.supplyChain.stockpile` (called once per supply
 *    cycle from `tickCityBuildingConstruction`).
 */
import { BUILDING_MATERIAL_BONUS, SUPPLY_RESOURCE_BY_ID } from '../config/supplyChain.js';
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { getSetting, infiniteMoney } from './settings.js';
import { spend } from './economy.js';
import { physicalResourcesEnabled } from './supplyChain.js';

/** Resources a construction site can require, in fixed display/consumption order. */
export const SITE_RESOURCES = ['steel', 'concrete'];

/** Units of each required resource per (bonus unit x footprint tile). 2x2 office = 24+24 = 48 units. */
export const SITE_MATERIAL_FACTOR = 2;

/** Fallback quantities for categories missing from BUILDING_MATERIAL_BONUS (mirrors civic). */
const FALLBACK_BONUS = { steel: 2, concrete: 3 };

/** Import markup over the resource catalogue's `unitValue` (W&R "pay to build" is a premium). */
export const IMPORT_MARKUP = 1.25;

/** Price per imported unit, per resource (derived from the single supply-chain catalogue). */
export const IMPORT_PRICE = Object.fromEntries(
  SITE_RESOURCES.map((id) => {
    const spec = SUPPLY_RESOURCE_BY_ID[id];
    return [id, Math.round(((spec && spec.unitValue) || 0) * IMPORT_MARKUP)];
  })
);

/** True when W&R material construction is enabled for this state. */
export function materialConstructionEnabled(state) {
  return !!getSetting(state, 'materialConstruction');
}

/** Resolve a definition or building record to `{ category, area }`. */
function footprintInfo(defOrRecord) {
  const src = defOrRecord || {};
  const spec = src.buildingId ? CITY_BUILDING_BY_ID[src.buildingId] || null : null;
  const category = src.category || (spec && spec.category) || 'civic';
  const w = Math.max(1, Math.trunc(Number(src.w) || (spec && spec.w) || 1));
  const h = Math.max(1, Math.trunc(Number(src.h) || (spec && spec.h) || 1));
  return { category, area: w * h };
}

/**
 * Required material quantities for a building definition (`CITY_BUILDING_BY_ID[id]`) or a placed
 * building record. Quantities are the category's `BUILDING_MATERIAL_BONUS` scaled by footprint
 * tiles and `SITE_MATERIAL_FACTOR`; a 2x2 building needs at most 48 units in total.
 *
 * @param {object} defOrRecord building spec or record (`category`/`w`/`h` or `buildingId`)
 * @returns {Record<string, number>} `{ steel, concrete }` quantities (always >= 1)
 */
export function siteRequirements(defOrRecord) {
  const { category, area } = footprintInfo(defOrRecord);
  const bonus = BUILDING_MATERIAL_BONUS[category] || FALLBACK_BONUS;
  const out = {};
  for (let i = 0; i < SITE_RESOURCES.length; i++) {
    const resId = SITE_RESOURCES[i];
    out[resId] = Math.max(1, Math.round((bonus[resId] || 0) * area * SITE_MATERIAL_FACTOR));
  }
  return out;
}

/**
 * Create (or replace) the `site` record on a placed staged building.
 *
 * @param {object} building city building record
 * @returns {{required:Record<string,number>, delivered:Record<string,number>}}
 */
export function createSiteForBuilding(building) {
  const required = siteRequirements(building);
  const delivered = {};
  for (let i = 0; i < SITE_RESOURCES.length; i++) {
    const resId = SITE_RESOURCES[i];
    delivered[resId] = 0;
  }
  building.site = { required, delivered };
  return building.site;
}

/** Remaining units still needed by a site for `resId` (0 when absent or complete). */
function siteRemaining(building, resId) {
  const site = building && building.site;
  if (!site || !site.required || !(site.required[resId] > 0)) return 0;
  const delivered = (site.delivered && site.delivered[resId]) || 0;
  return Math.max(0, site.required[resId] - delivered);
}

/**
 * True when an unfinished (`stage < 3`) site still needs `resId`.
 *
 * @param {object} state game state (unused; kept for a uniform call signature)
 * @param {object} building city building record
 * @param {string} resId supply-chain resource id
 * @returns {boolean}
 */
export function siteAcceptsResource(state, building, resId) {
  if (!building || building.stage >= 3 || !building.site) return false;
  return siteRemaining(building, resId) > 0;
}

/**
 * Deliver up to `qty` units of `resId` to a site.
 *
 * @param {object} state game state (unused; kept for a uniform call signature)
 * @param {object} building city building record
 * @param {string} resId supply-chain resource id
 * @param {number} qty units offered
 * @returns {number} units actually accepted (0 when the site is complete or does not need it)
 */
export function creditSite(state, building, resId, qty) {
  if (!building || !building.site || !resId) return 0;
  const add = Number(qty);
  if (!Number.isFinite(add) || add <= 0) return 0;
  const remaining = siteRemaining(building, resId);
  if (remaining <= 0) return 0;
  const delivered = building.site.delivered || (building.site.delivered = {});
  const take = Math.min(remaining, add);
  delivered[resId] = (delivered[resId] || 0) + take;
  return take;
}

/**
 * Fraction (0..1) of the total material requirement that has arrived: the minimum of
 * delivered/required over every required resource. 1 for buildings without a site.
 *
 * @param {object} building city building record
 * @returns {number} progress allowance in 0..1
 */
export function siteProgressAllowance(building) {
  const site = building && building.site;
  if (!site || !site.required) return 1;
  const required = site.required;
  const delivered = site.delivered || {};
  const keys = Object.keys(required);
  let min = 1;
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const need = required[resId] || 0;
    if (need <= 0) continue;
    const got = Math.min(need, delivered[resId] || 0) / need;
    if (got < min) min = got;
  }
  return Math.max(0, Math.min(1, min));
}

/**
 * Money needed to import every outstanding unit for a site (0 when there is no site or it is full).
 *
 * @param {object} building city building record
 * @returns {number} cost in company currency
 */
export function siteImportCost(building) {
  if (!building || !building.site) return 0;
  const keys = Object.keys(building.site.required || {});
  let cost = 0;
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const need = siteRemaining(building, resId);
    if (need <= 0) continue;
    cost += need * (IMPORT_PRICE[resId] || 0);
  }
  return cost;
}

/** Charge the company (mirrors how placeCityBuilding charges construction costs). */
function chargeImports(state, cost) {
  const company = state && state.company;
  if (!company || typeof company.money !== 'number' || !(cost > 0)) return;
  if (company.ledger && company.ledger.current) spend(company, 'construction', cost);
  else company.money -= cost;
}

/**
 * "Pay to build" fallback: buy the outstanding materials at `IMPORT_PRICE`, charging through the
 * company's construction ledger. Refuses when the company cannot afford it (unless `infiniteMoney`).
 *
 * @param {object} state game state (uses `state.company`)
 * @param {object} building city building record with a `site`
 * @returns {{ok:boolean, cost:number, imported:Record<string,number>, error?:string}}
 */
export function buyImportsForSite(state, building) {
  const empty = { ok: false, cost: 0, imported: {}, error: 'No construction site' };
  if (!state || !building || !building.site) return empty;
  if (building.stage >= 3) return { ok: true, cost: 0, imported: {} };

  const keys = Object.keys(building.site.required || {});
  const imported = {};
  let cost = 0;
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const need = siteRemaining(building, resId);
    if (need <= 0) continue;
    imported[resId] = need;
    cost += need * (IMPORT_PRICE[resId] || 0);
  }
  if (cost <= 0) return { ok: true, cost: 0, imported: {} };

  const company = state.company;
  if (!infiniteMoney(state) && (!company || typeof company.money !== 'number' || company.money < cost)) {
    return { ok: false, cost, imported: {}, error: 'Not enough money' };
  }

  chargeImports(state, cost);
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    if (imported[resId] > 0) creditSite(state, building, resId, imported[resId]);
  }
  return { ok: true, cost, imported };
}

/**
 * Nearest unfinished site that still needs `resId`, by Manhattan distance from its origin tile;
 * ties go to the lower building id. Used by freight-delivery integration to route cargo to sites.
 *
 * @param {object} state game state
 * @param {number} x reference tile x
 * @param {number} y reference tile y
 * @param {string} resId supply-chain resource id
 * @param {number} [radius=Infinity] maximum Manhattan distance
 * @returns {object|null} the matching building record
 */
export function findSiteNear(state, x, y, resId, radius) {
  const buildings = state && Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  if (buildings.length === 0) return null;
  const hasPoint = typeof x === 'number' && typeof y === 'number';
  const limit = typeof radius === 'number' ? radius : Infinity;
  let best = null;
  let bestDist = Infinity;
  let bestId = Infinity;
  let bestOrder = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage >= 3 || !b.site) continue;
    if (!siteAcceptsResource(state, b, resId)) continue;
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

/**
 * Non-physical fallback: when `physicalResources` is OFF, let a site pull outstanding materials
 * from the global stockpile (`state.supplyChain.stockpile`). With physical resources ON the
 * stockpile is only an aggregate view of building storages, so nothing is drawn here — vehicles
 * must deliver to the site instead.
 *
 * @param {object} state game state
 * @param {object} building city building record with a `site`
 * @returns {{drawn:Record<string,number>, total:number}} units taken from the stockpile
 */
export function drawSiteFromStorages(state, building) {
  const drawn = {};
  let total = 0;
  if (!state || !building || !building.site || building.stage >= 3) return { drawn, total };
  if (physicalResourcesEnabled(state)) return { drawn, total };
  const sc = state.supplyChain;
  if (!sc || !sc.stockpile || typeof sc.stockpile !== 'object') return { drawn, total };

  const keys = Object.keys(building.site.required || {});
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const need = siteRemaining(building, resId);
    if (need <= 0) continue;
    const have = Number(sc.stockpile[resId]) || 0;
    if (have <= 0) continue;
    const take = Math.min(have, need);
    sc.stockpile[resId] = have - take;
    if (sc.dailyOut && typeof sc.dailyOut === 'object') {
      sc.dailyOut[resId] = (sc.dailyOut[resId] || 0) + take;
    }
    const accepted = creditSite(state, building, resId, take);
    if (accepted > 0) {
      drawn[resId] = accepted;
      total += accepted;
    }
  }
  return { drawn, total };
}

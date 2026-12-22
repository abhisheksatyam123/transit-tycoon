/**
 * Material construction (Workers & Resources style): staged city-building sites must receive
 * their steel and concrete before the construction crews can finish the job.
 * Pure simulation module — no DOM, no Math.random. Deterministic object/array order throughout.
 *
 * Gated by the `materialConstruction` setting (default off). A site lives as plain JSON on the
 * city-building record:
 *   `building.site = { required, delivered, phase, laborRequired, laborDelivered, machineryEfficiency }`
 * `cityBuildings.placeCityBuilding` only creates sites for staged, non-free placements while the
 * setting is on; everything here is a no-op for buildings without a site, so turning the setting
 * off restores exactly the classic behaviour.
 *
 * Phased physical construction:
 *  - Explicit phases `'groundworks' -> 'structure' -> 'finishing' -> 'complete'` are derived
 *    deterministically from delivered material + labor progress and exposed on `building.site.phase`.
 *  - In Republic Mode when `noInstantConstruction` or `strictPhysicalConstruction` is active,
 *    sites require BOTH delivered materials AND construction labor/machinery progress (supplied by
 *    Construction Offices or local workforce) so they cannot finish from material drops alone.
 *  - `buyImportsForSite()` is blocked when `state.settings.noInstantConstruction === true`.
 *
 * Integration hooks for freight deliveries (wired outside this module):
 *  - `findSiteNear(state, x, y, resId, radius)` picks the nearest unfinished site that still needs
 *    `resId` (Manhattan distance from the origin, ties by ascending building id).
 *  - `siteAcceptsResource(state, building, resId)` / `creditSite(state, building, resId, qty)`
 *    deliver accepted units into the site.
 *  - `creditSiteLabor(state, building, workUnits, machineryEfficiency)` delivers crew/machinery work.
 *  - `drawSiteFromStorages(state, building)` is the non-physical fallback: when `physicalResources`
 *    is off the site draws from the global `state.supplyChain.stockpile` (called once per supply
 *    cycle from `tickCityBuildingConstruction`).
 */
import { BUILDING_MATERIAL_BONUS, SUPPLY_RESOURCE_BY_ID } from '../../config/industry/supplyChain.js';
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { getSetting, infiniteMoney } from '../core/settings.js';
import { spend } from '../company/economy.js';
import { physicalResourcesEnabled } from '../industry/supplyChain.js';

/** Resources a construction site can require, in fixed display/consumption order. */
export const SITE_RESOURCES = ['steel', 'concrete'];

/** Wave 18 Track 18-1 — Extended multi-material construction resources in fixed order. */
export const EXTENDED_SITE_RESOURCES = Object.freeze([
  'gravel',
  'asphalt',
  'boards',
  'bricks',
  'cement',
  'steel',
  'concrete',
]);

/**
 * Day-1 bootstrap buildings capped to `{ gravel, boards }` when `multiMaterialConstruction` is on
 * so a new republic can always build its starter extraction, logistics, power, and customs chain.
 */
export const BOOTSTRAP_BUILDING_IDS = new Set([
  'gravel_quarry',
  'logging_camp',
  'sawmill_plant',
  'construction_office',
  'distribution_office',
  'fuel_depot',
  'customs_house',
  'coal_power_plant',
  'heating_plant',
]);

/**
 * Per-category multi-material construction bills (base weights per footprint tile, scaled by
 * `area * SITE_MATERIAL_FACTOR`). Zero entries are omitted from the resulting site requirements.
 */
export const BUILDING_MULTI_MATERIAL_BILLS = Object.freeze({
  residential: Object.freeze({ gravel: 2, asphalt: 0, boards: 2, bricks: 2, cement: 1, steel: 1, concrete: 1 }),
  commercial:  Object.freeze({ gravel: 2, asphalt: 1, boards: 1, bricks: 2, cement: 1, steel: 2, concrete: 2 }),
  office:      Object.freeze({ gravel: 2, asphalt: 1, boards: 0, bricks: 1, cement: 2, steel: 3, concrete: 3 }),
  civic:       Object.freeze({ gravel: 2, asphalt: 1, boards: 1, bricks: 2, cement: 2, steel: 2, concrete: 2 }),
  industrial:  Object.freeze({ gravel: 3, asphalt: 1, boards: 1, bricks: 0, cement: 2, steel: 3, concrete: 2 }),
  agriculture: Object.freeze({ gravel: 2, asphalt: 0, boards: 2, bricks: 1, cement: 0, steel: 0, concrete: 1 }),
  mining:      Object.freeze({ gravel: 2, asphalt: 0, boards: 2, bricks: 0, cement: 0, steel: 2, concrete: 2 }),
  utilities:   Object.freeze({ gravel: 2, asphalt: 0, boards: 1, bricks: 0, cement: 2, steel: 2, concrete: 2 }),
  services:    Object.freeze({ gravel: 2, asphalt: 1, boards: 1, bricks: 2, cement: 1, steel: 2, concrete: 2 }),
  culture:     Object.freeze({ gravel: 2, asphalt: 1, boards: 1, bricks: 2, cement: 2, steel: 2, concrete: 2 }),
  hospitality: Object.freeze({ gravel: 2, asphalt: 1, boards: 2, bricks: 2, cement: 1, steel: 1, concrete: 2 }),
  tech_edu:    Object.freeze({ gravel: 2, asphalt: 1, boards: 0, bricks: 1, cement: 2, steel: 3, concrete: 2 }),
  education:   Object.freeze({ gravel: 2, asphalt: 0, boards: 1, bricks: 2, cement: 2, steel: 2, concrete: 2 }),
});

/** Ordered physical construction phases exposed on each site for UI and inspection. */
export const SITE_PHASES = Object.freeze(['groundworks', 'structure', 'finishing', 'complete']);

/** Units of each required resource per (bonus unit x footprint tile). 2x2 office = 24+24 = 48 units. */
export const SITE_MATERIAL_FACTOR = 2;

/** Base labor work-units required per footprint tile. */
export const SITE_LABOR_PER_TILE = 10;

/** Exact refusal reason when cash-teleporting imports is blocked in Realistic Mode. */
export const NO_INSTANT_IMPORT_REASON =
  'Instant material import disabled in Realistic Mode; haul materials from Customs or domestic industry';

/** Fallback quantities for categories missing from BUILDING_MATERIAL_BONUS (mirrors civic). */
const FALLBACK_BONUS = { steel: 2, concrete: 3 };

/** Import markup over the resource catalogue's `unitValue` (W&R "pay to build" is a premium). */
export const IMPORT_MARKUP = 1.25;

/** Price per imported unit, per resource (derived from the single supply-chain catalogue). */
export const IMPORT_PRICE = Object.fromEntries(
  EXTENDED_SITE_RESOURCES.map((id) => {
    const spec = SUPPLY_RESOURCE_BY_ID[id];
    return [id, Math.round(((spec && spec.unitValue) || 0) * IMPORT_MARKUP)];
  })
);

/** Active site resource list for this state (`EXTENDED_SITE_RESOURCES` when multi-material is on, else `SITE_RESOURCES`). */
export function activeSiteResources(state) {
  return state && getSetting(state, 'multiMaterialConstruction') === true
    ? EXTENDED_SITE_RESOURCES
    : SITE_RESOURCES;
}

/** True when W&R material construction is enabled for this state. */
export function materialConstructionEnabled(state) {
  return !!getSetting(state, 'materialConstruction');
}

/**
 * True when Republic Mode enforces strict physical construction (requiring both delivered materials
 * AND construction labor/machinery progress rather than completing from material drops alone).
 */
export function strictPhysicalConstructionEnabled(state) {
  if (!state) return false;
  if (!getSetting(state, 'republicMode')) return false;
  return (
    getSetting(state, 'noInstantConstruction') === true ||
    getSetting(state, 'strictPhysicalConstruction') === true
  );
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
export function siteRequirements(defOrRecord, state = null) {
  const { category, area } = footprintInfo(defOrRecord);
  if (!state || !getSetting(state, 'multiMaterialConstruction')) {
    const bonus = BUILDING_MATERIAL_BONUS[category] || FALLBACK_BONUS;
    const out = {};
    for (let i = 0; i < SITE_RESOURCES.length; i++) {
      const resId = SITE_RESOURCES[i];
      out[resId] = Math.max(1, Math.round((bonus[resId] || 0) * area * SITE_MATERIAL_FACTOR));
    }
    return out;
  }

  const buildingId = defOrRecord && typeof defOrRecord.buildingId === 'string'
    ? defOrRecord.buildingId
    : (defOrRecord && typeof defOrRecord.id === 'string' ? defOrRecord.id : null);
  const bill = BUILDING_MULTI_MATERIAL_BILLS[category] || BUILDING_MULTI_MATERIAL_BILLS.civic;

  if (buildingId && BOOTSTRAP_BUILDING_IDS.has(buildingId)) {
    return {
      gravel: Math.max(1, Math.round((bill.gravel || 2) * area * SITE_MATERIAL_FACTOR)),
      boards: Math.max(1, Math.round((bill.boards || 2) * area * SITE_MATERIAL_FACTOR)),
    };
  }

  const out = {};
  for (let i = 0; i < EXTENDED_SITE_RESOURCES.length; i++) {
    const resId = EXTENDED_SITE_RESOURCES[i];
    const weight = bill[resId] || 0;
    if (!(weight > 0)) continue;
    const qty = Math.round(weight * area * SITE_MATERIAL_FACTOR);
    if (qty > 0) out[resId] = qty;
  }
  if (Object.keys(out).length === 0) {
    out.gravel = Math.max(1, area * SITE_MATERIAL_FACTOR);
    out.boards = Math.max(1, area * SITE_MATERIAL_FACTOR);
  }
  return out;
}

/**
 * Required construction labor work-units for a building definition or placed building record.
 *
 * @param {object} defOrRecord building spec or record
 * @returns {number} labor units required (always >= SITE_LABOR_PER_TILE)
 */
export function siteLaborRequirement(defOrRecord) {
  const { area } = footprintInfo(defOrRecord);
  return Math.max(SITE_LABOR_PER_TILE, area * SITE_LABOR_PER_TILE);
}

/**
 * Deterministic construction phase for a normalized progress fraction in `[0, 1]`.
 *
 * @param {number} fraction combined material/labor progress fraction (0..1)
 * @param {boolean} [isComplete=false] true when building reached stage 3
 * @returns {'groundworks'|'structure'|'finishing'|'complete'}
 */
export function sitePhaseForFraction(fraction, isComplete = false) {
  const f = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;
  if (isComplete || f >= 1) return 'complete';
  if (f < 0.35) return 'groundworks';
  if (f < 0.70) return 'structure';
  return 'finishing';
}

/**
 * Create (or replace) the `site` record on a placed staged building.
 *
 * @param {object} building city building record
 * @param {object} [state] optional game state (enables strict labor flag immediately when active)
 * @returns {object} created site record
 */
export function createSiteForBuilding(building, state) {
  const required = siteRequirements(building, state);
  const delivered = {};
  const reqKeys = Object.keys(required);
  for (let i = 0; i < reqKeys.length; i++) {
    delivered[reqKeys[i]] = 0;
  }
  const site = {
    required,
    delivered,
    phase: 'groundworks',
    laborRequired: siteLaborRequirement(building),
    laborDelivered: 0,
    machineryEfficiency: 0,
  };
  if (strictPhysicalConstructionEnabled(state)) {
    site.requireLabor = true;
  }
  building.site = site;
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
 * Fraction (0..1) of required materials delivered (minimum across every required resource).
 * Returns 1 for buildings without a site.
 */
export function siteMaterialFraction(building) {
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
 * Fraction (0..1) of required construction labor delivered to the site.
 * Returns 1 when no site or no labor requirement exists.
 */
export function siteLaborFraction(building) {
  const site = building && building.site;
  if (!site) return 1;
  const need = Number(site.laborRequired);
  if (!Number.isFinite(need) || need <= 0) return 1;
  const done = Math.max(0, Number(site.laborDelivered) || 0);
  return Math.max(0, Math.min(1, done / need));
}

/**
 * Recompute and expose `building.site.phase` (and `stallReason` when strict mode is active)
 * deterministically from delivered material + labor progress.
 *
 * @param {object} building city building record
 * @param {object} [state] optional game state
 * @returns {'groundworks'|'structure'|'finishing'|'complete'|null}
 */
export function syncSitePhase(building, state) {
  const site = building && building.site;
  if (!site) return null;
  const strict = strictPhysicalConstructionEnabled(state) || Boolean(site.requireLabor);
  if (strict) {
    site.requireLabor = true;
    if (!(site.laborRequired > 0)) site.laborRequired = siteLaborRequirement(building);
    if (typeof site.laborDelivered !== 'number') site.laborDelivered = 0;
  }
  const matFrac = siteMaterialFraction(building);
  const laborFrac = strict ? siteLaborFraction(building) : 1;
  const effective = strict ? Math.min(matFrac, laborFrac) : matFrac;
  const isComplete = Boolean(building.stage >= 3) || effective >= 1;
  site.phase = sitePhaseForFraction(effective, isComplete);

  if (strict) {
    if (isComplete) {
      site.stallReason = null;
    } else if (matFrac <= 0 || (matFrac < 1 && matFrac <= laborFrac)) {
      site.stallReason = 'out_of_materials';
    } else if (laborFrac < 1 && !(site.machineryEfficiency > 0)) {
      site.stallReason = 'out_of_workers_or_machinery';
    } else if (laborFrac < 1) {
      site.stallReason = 'waiting_labor';
    } else {
      site.stallReason = null;
    }
  }
  return site.phase;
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
 * @param {object} state game state
 * @param {object} building city building record
 * @param {string} resId supply-chain resource id
 * @param {number} qty units offered
 * @returns {number} units actually accepted (0 when the site is complete or does not need it)
 */
export function creditSite(state, building, resId, qty) {
  if (!building || !building.site || !resId) return 0;
  if (strictPhysicalConstructionEnabled(state)) {
    building.site.requireLabor = true;
  }
  const add = Number(qty);
  if (!Number.isFinite(add) || add <= 0) return 0;
  const remaining = siteRemaining(building, resId);
  if (remaining <= 0) return 0;
  const delivered = building.site.delivered || (building.site.delivered = {});
  const take = Math.min(remaining, add);
  delivered[resId] = (delivered[resId] || 0) + take;
  syncSitePhase(building, state);
  return take;
}

/**
 * Deliver construction labor/machinery work-units to a site (supplied by Construction Offices
 * or local workforce). Updates `laborDelivered`, `machineryEfficiency`, and `phase`.
 *
 * @param {object} state game state
 * @param {object} building city building record
 * @param {number} workUnits labor units to apply
 * @param {number} [machineryEfficiency] optional machinery efficiency factor (>= 0)
 * @returns {number} work units actually credited
 */
export function creditSiteLabor(state, building, workUnits, machineryEfficiency) {
  if (!building || !building.site || building.stage >= 3) return 0;
  const site = building.site;
  if (strictPhysicalConstructionEnabled(state)) {
    site.requireLabor = true;
  }
  if (!(site.laborRequired > 0)) {
    site.laborRequired = siteLaborRequirement(building);
  }
  if (typeof site.laborDelivered !== 'number' || !Number.isFinite(site.laborDelivered)) {
    site.laborDelivered = 0;
  }
  if (typeof machineryEfficiency === 'number' && Number.isFinite(machineryEfficiency) && machineryEfficiency >= 0) {
    site.machineryEfficiency = machineryEfficiency;
  }
  const add = Number(workUnits);
  if (!Number.isFinite(add) || add <= 0) {
    syncSitePhase(building, state);
    return 0;
  }
  const remaining = Math.max(0, site.laborRequired - site.laborDelivered);
  if (remaining <= 0) {
    syncSitePhase(building, state);
    return 0;
  }
  const take = Math.min(remaining, add);
  site.laborDelivered = Number((site.laborDelivered + take).toFixed(4));
  syncSitePhase(building, state);
  return take;
}

/**
 * Fraction (0..1) of construction allowed to complete:
 *  - Standard mode: minimum of `delivered/required` over every required material.
 *  - Strict physical mode (Republic Mode with `noInstantConstruction` or `strictPhysicalConstruction`):
 *    minimum of material fraction AND construction labor fraction, so sites cannot finish from
 *    material drops alone with 0 workers/machinery.
 * Also keeps `building.site.phase` synced. Returns 1 for buildings without a site.
 *
 * @param {object} building city building record
 * @param {object} [state] optional game state
 * @returns {number} progress allowance in 0..1
 */
export function siteProgressAllowance(building, state) {
  const site = building && building.site;
  if (!site || !site.required) return 1;
  const strict = strictPhysicalConstructionEnabled(state) || Boolean(site.requireLabor);
  if (strict) {
    site.requireLabor = true;
    if (!(site.laborRequired > 0)) site.laborRequired = siteLaborRequirement(building);
  }
  const matFrac = siteMaterialFraction(building);
  const laborFrac = strict ? siteLaborFraction(building) : 1;
  const allowance = strict ? Math.min(matFrac, laborFrac) : matFrac;
  syncSitePhase(building, state);
  return Math.max(0, Math.min(1, allowance));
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
 * company's construction ledger. Refuses when `state.settings.noInstantConstruction === true`
 * (Realistic Mode) or when the company cannot afford it (unless `infiniteMoney`).
 *
 * @param {object} state game state (uses `state.company` and `state.settings`)
 * @param {object} building city building record with a `site`
 * @returns {{ok:boolean, cost:number, imported:Record<string,number>, error?:string, reason?:string}}
 */
export function buyImportsForSite(state, building) {
  if (state && getSetting(state, 'noInstantConstruction') === true) {
    return {
      ok: false,
      cost: 0,
      imported: {},
      reason: NO_INSTANT_IMPORT_REASON,
      error: NO_INSTANT_IMPORT_REASON,
    };
  }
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

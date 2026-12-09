/**
 * Wave 3 Track B: Municipal Solid Waste & Recycling Loop.
 * Pure deterministic simulation module — ZERO DOM, ZERO Math.random, ZERO renderer/UI imports.
 *
 * Gated by `republicMode` or `wasteManagement` setting. When disabled, `tickWasteNetwork()` is a
 * pure no-op returning `null` and never creates `state.wasteNetwork`, keeping Classic Mode
 * world-hashes 100% unchanged.
 *
 * Mechanics per supply cycle:
 *  - Completed residential buildings generate `0.08 * (pop || capacity || 10)` waste units.
 *  - Completed industrial/commercial buildings generate `0.15 * (jobs || 0)` waste units.
 *  - Completed `recycling_center` (and `recycling_plant`) buildings process up to `120` waste
 *    units/cycle scaled by staffing & power ratio, and recover `15%` of processed waste as
 *    `steel` scrap credited into `building.storage` respecting storage capacity.
 *  - Wave 18 (Republic Mode): per-building waste accumulates in
 *    `state.technicalServices.wasteByBuilding` for garbage truck dispatch, and recycling
 *    throughput combines a 50% passive baseline with `collectedWasteCycle` delivered by
 *    dispatched garbage trucks.
 *  - Tracks `state.wasteNetwork = { generated, capacity, processed, uncollectedWaste, wasteRatio, centers, overflow }`.
 */
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { CUSTOMS_HOUSE_ID } from '../config/customsBuildings.js';
import { getSetting } from './settings.js';
import { workforceEnabled, staffingRatio } from './workforce.js';
import { powerGridEnabled, powerRatio } from './powerGrid.js';
import { freeStorageRoom } from './storage.js';

/** Waste units generated per resident (or capacity unit) per supply cycle. */
export const RESIDENTIAL_WASTE_PER_POP = 0.08;

/** Fallback resident/capacity count when a residential building has neither pop nor capacity. */
export const RESIDENTIAL_WASTE_DEFAULT_POP = 10;

/** Waste units generated per job at industrial/commercial buildings per supply cycle. */
export const COMMERCIAL_INDUSTRIAL_WASTE_PER_JOB = 0.15;

/** Base waste processing capacity (units/cycle) of a staffed, powered recycling center. */
export const RECYCLING_CENTER_CAPACITY = 120;

/** Fraction of processed waste recovered as `steel` scrap at running recycling centers. */
export const RECYCLING_SCRAP_RECOVERY_RATE = 0.15;

/** Passive baseline waste collection fraction in Republic Mode before garbage trucks boost throughput. */
export const REPUBLIC_PASSIVE_WASTE_SHARE = 0.5;

/** Cap on per-building buffered waste tracked for garbage truck dispatch. */
const MAX_BUILDING_WASTE_BUFFER = 100;

function round3(x) {
  return Math.round(x * 1000) / 1000;
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : (n > 1 ? 1 : n);
}

function idOf(record) {
  return record && typeof record.id === 'number' ? record.id : Infinity;
}

function byId(a, b) {
  const ia = idOf(a);
  const ib = idOf(b);
  return ia === ib ? 0 : (ia < ib ? -1 : 1);
}

function isCompleted(building) {
  if (!building || typeof building !== 'object') return false;
  if (typeof building.stage === 'number') return building.stage === 3;
  return building.completed === true;
}

function isRecyclingCenter(building) {
  if (!building || typeof building !== 'object') return false;
  return building.buildingId === 'recycling_center' || building.buildingId === 'recycling_plant';
}

function buildingSpec(building) {
  return building && building.buildingId ? (CITY_BUILDING_BY_ID[building.buildingId] || null) : null;
}

function buildingCategory(building, spec) {
  if (building && typeof building.category === 'string' && building.category.length > 0) {
    return building.category;
  }
  return spec && typeof spec.category === 'string' ? spec.category : '';
}

function residentialUnits(building, spec) {
  if (building && typeof building.pop === 'number' && building.pop > 0) return building.pop;
  if (spec && typeof spec.pop === 'number' && spec.pop > 0) return spec.pop;
  if (building && typeof building.capacity === 'number' && building.capacity > 0) return building.capacity;
  if (spec && typeof spec.capacity === 'number' && spec.capacity > 0) return spec.capacity;
  return RESIDENTIAL_WASTE_DEFAULT_POP;
}

function buildingJobs(building, spec) {
  if (building && typeof building.jobs === 'number' && building.jobs > 0) return building.jobs;
  if (spec && typeof spec.jobs === 'number' && spec.jobs > 0) return spec.jobs;
  return 0;
}

function centerBaseCapacity(building, spec) {
  if (building && typeof building.wasteCapacity === 'number' && building.wasteCapacity > 0) {
    return building.wasteCapacity;
  }
  if (spec && typeof spec.wasteCapacity === 'number' && spec.wasteCapacity > 0) {
    return spec.wasteCapacity;
  }
  return RECYCLING_CENTER_CAPACITY;
}

function creditScrapSteel(state, building, qty) {
  if (!building || !(qty > 0)) return 0;
  const room = freeStorageRoom(building, 'steel', state);
  if (!(room > 0)) return 0;
  if (!building.storage || typeof building.storage !== 'object') building.storage = {};
  const prev = typeof building.storage.steel === 'number' && Number.isFinite(building.storage.steel) && building.storage.steel > 0
    ? building.storage.steel
    : 0;
  const delta = Math.min(room, round3(qty));
  if (!(delta > 0)) return 0;
  building.storage.steel = round3(prev + delta);
  return round3(building.storage.steel - prev);
}

/** Lazily ensure `state.technicalServices` exists in Republic Mode (never allocated in Classic Mode). */
function ensureRepublicTechServices(state) {
  if (!state || getSetting(state, 'republicMode') !== true) return null;
  if (!state.technicalServices || typeof state.technicalServices !== 'object') {
    state.technicalServices = {
      nextTripId: 1,
      trips: [],
      wasteByBuilding: {},
      collectedWasteCycle: 0,
      tankerWaterUntil: {},
      tankerSewageUntil: {},
      lastDispatchTick: -1,
    };
  }
  const ts = state.technicalServices;
  if (!ts.wasteByBuilding || typeof ts.wasteByBuilding !== 'object') ts.wasteByBuilding = {};
  if (!Number.isFinite(ts.collectedWasteCycle)) ts.collectedWasteCycle = 0;
  return ts;
}

/**
 * True when municipal solid waste management is enabled for this game state.
 *
 * @param {object} state game state
 * @returns {boolean}
 */
export function wasteEnabled(state) {
  if (!state) return false;
  return getSetting(state, 'republicMode') === true || getSetting(state, 'wasteManagement') === true;
}

/**
 * Run one deterministic municipal solid waste & recycling cycle.
 * Pure no-op returning `null` when `!wasteEnabled(state)`.
 *
 * @param {object} state game state
 * @returns {object|null} updated `state.wasteNetwork` record, or `null` when disabled
 */
export function tickWasteNetwork(state) {
  if (!state || !wasteEnabled(state)) return null;

  const republic = getSetting(state, 'republicMode') === true;
  const ts = republic ? ensureRepublicTechServices(state) : null;

  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const completed = buildings.filter(isCompleted).sort(byId);

  const useWf = workforceEnabled(state) && !!state.workforce;
  const usePwr = powerGridEnabled(state) && !!state.powerGrid;

  let generated = 0;
  let capacity = 0;
  const activeCenters = [];
  let centerCount = 0;

  for (let i = 0; i < completed.length; i++) {
    const b = completed[i];
    const spec = buildingSpec(b);

    if (isRecyclingCenter(b)) {
      centerCount++;
      if (b.lastRan === false) continue;

      const staff = typeof b.staffingRatio === 'number'
        ? clamp01(b.staffingRatio)
        : (useWf ? clamp01(staffingRatio(state, b.id)) : 1);

      const pwr = typeof b.powerRatio === 'number'
        ? clamp01(b.powerRatio)
        : (usePwr ? clamp01(powerRatio(state, b.id)) : 1);

      const effCap = round3(centerBaseCapacity(b, spec) * staff * pwr);
      if (effCap > 0) {
        capacity += effCap;
        activeCenters.push({ building: b, effCap });
      }
      continue;
    }

    // Border customs houses are state border checkpoints, not domestic municipal waste producers.
    if (b.buildingId === CUSTOMS_HOUSE_ID) continue;

    const cat = buildingCategory(b, spec);
    let bWaste = 0;
    if (cat === 'residential') {
      bWaste = RESIDENTIAL_WASTE_PER_POP * residentialUnits(b, spec);
    } else if (cat === 'industrial' || cat === 'commercial') {
      bWaste = COMMERCIAL_INDUSTRIAL_WASTE_PER_JOB * buildingJobs(b, spec);
    }
    if (bWaste > 0) {
      generated += bWaste;
      if (ts && b.id != null) {
        const prevW = Number.isFinite(ts.wasteByBuilding[b.id]) ? ts.wasteByBuilding[b.id] : 0;
        ts.wasteByBuilding[b.id] = Math.min(MAX_BUILDING_WASTE_BUFFER, round3(prevW + bWaste));
      }
    }
  }

  generated = round3(generated);
  capacity = round3(capacity);

  let processed;
  let wasteRatio;
  if (ts) {
    const collected = Number.isFinite(ts.collectedWasteCycle) && ts.collectedWasteCycle > 0
      ? ts.collectedWasteCycle
      : 0;
    const deliverable = round3(generated * REPUBLIC_PASSIVE_WASTE_SHARE + collected);
    processed = round3(Math.min(generated, capacity, deliverable));
    wasteRatio = generated > 0 ? round3(Math.min(1, processed / generated)) : 1;
    ts.collectedWasteCycle = 0;
  } else {
    processed = round3(Math.min(generated, capacity));
    wasteRatio = generated > 0 ? round3(Math.min(1, capacity / generated)) : 1;
  }

  const uncollectedWaste = round3(Math.max(0, generated - processed));
  const overflow = wasteRatio < 1;

  if (processed > 0 && capacity > 0) {
    for (let i = 0; i < activeCenters.length; i++) {
      const c = activeCenters[i];
      const shareProcessed = processed * (c.effCap / capacity);
      const scrapSteel = round3(shareProcessed * RECYCLING_SCRAP_RECOVERY_RATE);
      if (scrapSteel > 0) {
        creditScrapSteel(state, c.building, scrapSteel);
      }
    }
  }

  const record = {
    generated,
    capacity,
    processed,
    uncollectedWaste,
    wasteRatio,
    centers: centerCount,
    overflow,
  };
  state.wasteNetwork = record;
  return record;
}

/**
 * Read-only snapshot of the municipal solid waste network. Never mutates `state`.
 *
 * @param {object} state game state
 * @returns {{
 *   enabled: boolean,
 *   generated: number,
 *   capacity: number,
 *   processed: number,
 *   uncollectedWaste: number,
 *   wasteRatio: number,
 *   centers: number,
 *   overflow: boolean,
 * }}
 */
export function wasteStatus(state) {
  const enabled = wasteEnabled(state);
  const wn = enabled && state && state.wasteNetwork && typeof state.wasteNetwork === 'object'
    ? state.wasteNetwork
    : null;
  if (!wn) {
    return {
      enabled,
      generated: 0,
      capacity: 0,
      processed: 0,
      uncollectedWaste: 0,
      wasteRatio: 1,
      centers: 0,
      overflow: false,
    };
  }
  return {
    enabled: true,
    generated: Number.isFinite(wn.generated) ? wn.generated : 0,
    capacity: Number.isFinite(wn.capacity) ? wn.capacity : 0,
    processed: Number.isFinite(wn.processed) ? wn.processed : 0,
    uncollectedWaste: Number.isFinite(wn.uncollectedWaste) ? wn.uncollectedWaste : 0,
    wasteRatio: Number.isFinite(wn.wasteRatio) ? wn.wasteRatio : 1,
    centers: Number.isFinite(wn.centers) ? wn.centers : 0,
    overflow: !!wn.overflow,
  };
}

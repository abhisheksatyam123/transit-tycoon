/**
 * Worker-pool offload coordinator for Stone-Age-to-Modern-Age nation builder kernels.
 * Bridges the existing `simPool` (when `pool && pool.isReady()`) with automatic
 * deterministic main-thread fallback when workers are disabled or unavailable.
 */
import {
  NATION_DEPOSIT_ID_TO_NAME,
  computeDepositBandKernel,
  computeLogisticsMatchKernel,
  computeWorkforceCatchmentKernel,
  packNationLogisticsInput,
  packWorkforceCatchmentInput,
} from '../workers/nationKernels.js';
import { NATION_BUILDING_BY_ID } from './nationConstruction.js';

const DEFAULT_LOGISTICS_MAX_RADIUS = 32;
const DEFAULT_MAX_COMMUTE = 24;

/** Transient per-state caches stored out-of-band so TypedArrays and timing never pollute serialized state. */
const logisticsCacheByState = new WeakMap();
const catchmentCacheByState = new WeakMap();

/** Read cached logistics worker batch for `state` without exposing transient fields on JSON state. */
export function getNationLogisticsCache(state) {
  return state && typeof state === 'object' ? (logisticsCacheByState.get(state) ?? null) : null;
}

/** Read cached workforce catchment worker batch for `state` without exposing transient fields on JSON state. */
export function getNationCatchmentCache(state) {
  return state && typeof state === 'object' ? (catchmentCacheByState.get(state) ?? null) : null;
}

/** Expose a non-enumerable getter on `state` backed by `cacheMap` for backward-compatible readers. */
function attachTransientCacheGetter(state, prop, cacheMap) {
  if (!state || typeof state !== 'object') return;
  const desc = Object.getOwnPropertyDescriptor(state, prop);
  if (desc && typeof desc.get === 'function') return;
  Object.defineProperty(state, prop, {
    configurable: true,
    enumerable: false,
    get() {
      return cacheMap.get(state);
    },
  });
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * Determine whether `pool` is ready to accept worker dispatch tasks.
 * Supports pools exposing `isReady()` as well as `SimWorkerPool` instances.
 * @param {object|null|undefined} pool
 * @returns {boolean}
 */
function isPoolReady(pool) {
  if (!pool || typeof pool.dispatch !== 'function') return false;
  if (typeof pool.isReady === 'function') {
    return Boolean(pool.isReady());
  }
  return !pool._terminated && pool.mode === 'workers';
}

/**
 * Extract a `Uint8Array` water mask (`1` = water, `0` = land) from `map`.
 * @param {object} map
 * @param {number} width
 * @param {number} height
 * @returns {Uint8Array}
 */
function buildWaterFlags(map, width, height) {
  const N = width * height;
  if (map && map.waterFlags instanceof Uint8Array && map.waterFlags.length === N) {
    return map.waterFlags;
  }
  const waterFlags = new Uint8Array(N);
  const tiles = map && Array.isArray(map.tiles) ? map.tiles : null;
  if (!tiles) return waterFlags;
  for (let i = 0; i < N; i++) {
    const t = tiles[i];
    if (t && t.terrain === 'water') {
      waterFlags[i] = 1;
    }
  }
  return waterFlags;
}

/**
 * Partition `[0, height)` into `count` contiguous half-open `[yStart, yEnd)` bands.
 * @param {number} height
 * @param {number} bandCount
 * @returns {Array<{yStart:number,yEnd:number}>}
 */
function splitBands(height, bandCount) {
  const count = Math.max(1, Math.min(Math.floor(Number(bandCount) || 1), height));
  const baseRows = Math.floor(height / count);
  const rem = height % count;
  const bands = [];
  let y = 0;
  for (let i = 0; i < count; i++) {
    const rows = baseRows + (i < rem ? 1 : 0);
    bands.push({ yStart: y, yEnd: y + rows });
    y += rows;
  }
  return bands;
}

/**
 * Split the map into `bandCount` horizontal bands, dispatch `nation_deposit_band`
 * tasks in parallel across `pool` (or run `computeDepositBandKernel` synchronously
 * if `pool` is null / not ready), and stitch the `Uint8Array` slices into a full map.
 *
 * @param {{width:number,height:number,tiles?:Array,waterFlags?:Uint8Array}} map
 * @param {number|string} [seed=1]
 * @param {object|null} [pool=null]
 * @param {number} [bandCount=4]
 * @returns {Promise<{
 *   width: number,
 *   height: number,
 *   depositTypes: Uint8Array,
 *   richness: Uint8Array,
 *   workersUsed: number,
 *   elapsedMs: number
 * }>}
 */
export async function generateDepositsParallel(map, seed = 1, pool = null, bandCount = 4) {
  const t0 = nowMs();
  const width = map && Number.isFinite(map.width) ? Math.max(0, map.width | 0) : 0;
  const height = map && Number.isFinite(map.height) ? Math.max(0, map.height | 0) : 0;
  const total = width * height;

  if (total === 0) {
    return {
      width: 0,
      height: 0,
      depositTypes: new Uint8Array(0),
      richness: new Uint8Array(0),
      workersUsed: 0,
      elapsedMs: nowMs() - t0,
    };
  }

  const waterFlags = buildWaterFlags(map, width, height);
  const bands = splitBands(height, bandCount);
  const maxTypeId = NATION_DEPOSIT_ID_TO_NAME.length - 1;
  let slices;
  let workersUsed = 0;

  if (isPoolReady(pool)) {
    try {
      slices = await Promise.all(
        bands.map(({ yStart, yEnd }) =>
          pool.dispatch('nation_deposit_band', {
            width,
            height,
            yStart,
            yEnd,
            seed,
            waterFlags,
            maxTypeId,
          }),
        ),
      );
      workersUsed = bands.length;
    } catch {
      slices = bands.map(({ yStart, yEnd }) =>
        computeDepositBandKernel({
          width,
          height,
          yStart,
          yEnd,
          seed,
          waterFlags,
          maxTypeId,
        }),
      );
      workersUsed = 0;
    }
  } else {
    slices = bands.map(({ yStart, yEnd }) =>
      computeDepositBandKernel({
        width,
        height,
        yStart,
        yEnd,
        seed,
        waterFlags,
        maxTypeId,
      }),
    );
  }

  const depositTypes = new Uint8Array(total);
  const richness = new Uint8Array(total);

  for (let i = 0; i < slices.length; i++) {
    const slice = slices[i];
    if (!slice || !slice.depositTypes || !slice.richness) continue;
    const offset = slice.yStart * width;
    depositTypes.set(slice.depositTypes, offset);
    richness.set(slice.richness, offset);
  }

  return {
    width,
    height,
    depositTypes,
    richness,
    workersUsed,
    elapsedMs: nowMs() - t0,
  };
}

/**
 * Pack active `state.nationConstructionSites` and `state.nationBuildings`, compute
 * freight delivery matches via worker task `nation_logistics_match` (or sync fallback),
 * and cache the result on `state._nationLogisticsCache`.
 *
 * @param {object} state
 * @param {object|null} [pool=null]
 * @param {{maxRadius?:number}} [opts={}]
 * @returns {Promise<{
 *   tick: number,
 *   siteIds: Array<string|null>,
 *   sourceIds: Array<string|null>,
 *   assignedSource: Int32Array,
 *   distances: Int32Array,
 *   usedWorker: boolean,
 *   elapsedMs: number
 * }>}
 */
export async function dispatchNationLogisticsBatch(state, pool = null, opts = {}) {
  const t0 = nowMs();
  const sites = state && Array.isArray(state.nationConstructionSites)
    ? state.nationConstructionSites
    : [];
  const sources = state && Array.isArray(state.nationBuildings)
    ? state.nationBuildings.filter(isOperationalBuilding)
    : [];

  const maxRadius = typeof opts.maxRadius === 'number' && Number.isFinite(opts.maxRadius)
    ? opts.maxRadius
    : (state && typeof state.nationLogisticsMaxRadius === 'number'
      ? state.nationLogisticsMaxRadius
      : DEFAULT_LOGISTICS_MAX_RADIUS);

  const enrichedSources = sources.map((b) => {
    if (!b || typeof b !== 'object') return b;
    if (
      typeof b.stock === 'number' ||
      (b.stockpile && typeof b.stockpile === 'object') ||
      (b.storage && typeof b.storage === 'object') ||
      (b.produces && typeof b.produces === 'object')
    ) {
      return b;
    }
    const def = b.buildingId ? NATION_BUILDING_BY_ID[b.buildingId] : null;
    if (def && def.produces && typeof def.produces === 'object') {
      return { ...b, produces: def.produces };
    }
    return b;
  });
  const packed = packNationLogisticsInput(sites, enrichedSources);
  const payload = { ...packed, maxRadius };

  let result;
  let usedWorker = false;

  if (isPoolReady(pool)) {
    try {
      result = await pool.dispatch('nation_logistics_match', payload);
      usedWorker = true;
    } catch {
      result = computeLogisticsMatchKernel(payload);
      usedWorker = false;
    }
  } else {
    result = computeLogisticsMatchKernel(payload);
  }

  const cache = {
    tick: state && typeof state.tick === 'number' ? state.tick : 0,
    siteIds: sites.map((s) => (s && s.id != null ? s.id : null)),
    sourceIds: sources.map((s) => (s && s.id != null ? s.id : null)),
    assignedSource: result.assignedSource,
    distances: result.distances,
    usedWorker,
    elapsedMs: nowMs() - t0,
  };

  if (state && typeof state === 'object') {
    logisticsCacheByState.set(state, cache);
    attachTransientCacheGetter(state, '_nationLogisticsCache', logisticsCacheByState);
  }

  return cache;
}

/**
 * Determine if a nation building entry is active/completed for workforce catchment.
 * @param {object} b
 * @returns {boolean}
 */
function isOperationalBuilding(b) {
  if (!b || typeof b !== 'object') return false;
  if (b.completed === false || b.underConstruction === true) return false;
  return true;
}

/**
 * Pack residential housing and workplaces from `state`, compute reachable worker supply
 * and average commute via worker task `nation_workforce_catchment` (or sync fallback),
 * and cache the result on `state._nationCatchmentCache`.
 *
 * @param {object} state
 * @param {object|null} [pool=null]
 * @param {{maxCommute?:number}} [opts={}]
 * @returns {Promise<{
 *   tick: number,
 *   workplaceIds: Array<string|null>,
 *   reachableWorkers: Int32Array,
 *   avgCommute: Float32Array,
 *   usedWorker: boolean,
 *   elapsedMs: number
 * }>}
 */
export async function dispatchWorkforceCatchmentBatch(state, pool = null, opts = {}) {
  const t0 = nowMs();
  const buildings = state && Array.isArray(state.nationBuildings)
    ? state.nationBuildings
    : [];

  const housing = [];
  const workplaces = [];

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!isOperationalBuilding(b)) continue;
    const def = b.buildingId ? NATION_BUILDING_BY_ID[b.buildingId] : null;
    const rawPop = b.pop ?? b.population ?? b.residents ?? (def ? def.residents : 0) ?? 0;
    const pop = Number(rawPop);
    if (Number.isFinite(pop) && pop > 0) {
      const hasOwnPop = b.pop != null || b.population != null || b.residents != null;
      housing.push(hasOwnPop ? b : { ...b, residents: pop });
    }
    const rawJobs = b.jobs ?? b.workers ?? (def ? def.workers : 0) ?? 0;
    const jobs = Number(rawJobs);
    if (Number.isFinite(jobs) && jobs > 0) {
      const hasOwnJobs = b.jobs != null || b.workers != null;
      workplaces.push(hasOwnJobs ? b : { ...b, workers: jobs });
    }
  }

  const maxCommute = typeof opts.maxCommute === 'number' && Number.isFinite(opts.maxCommute)
    ? opts.maxCommute
    : (state && typeof state.nationMaxCommute === 'number'
      ? state.nationMaxCommute
      : DEFAULT_MAX_COMMUTE);

  const packed = packWorkforceCatchmentInput(housing, workplaces);
  const payload = { ...packed, maxCommute };

  let result;
  let usedWorker = false;

  if (isPoolReady(pool)) {
    try {
      result = await pool.dispatch('nation_workforce_catchment', payload);
      usedWorker = true;
    } catch {
      result = computeWorkforceCatchmentKernel(payload);
      usedWorker = false;
    }
  } else {
    result = computeWorkforceCatchmentKernel(payload);
  }

  const cache = {
    tick: state && typeof state.tick === 'number' ? state.tick : 0,
    workplaceIds: workplaces.map((w) => (w && w.id != null ? w.id : null)),
    reachableWorkers: result.reachableWorkers,
    avgCommute: result.avgCommute,
    usedWorker,
    elapsedMs: nowMs() - t0,
  };

  if (state && typeof state === 'object') {
    catchmentCacheByState.set(state, cache);
    attachTransientCacheGetter(state, '_nationCatchmentCache', catchmentCacheByState);
  }

  return cache;
}

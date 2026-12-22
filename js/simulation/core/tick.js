/**
 * Wave 19B — Multi-Rate Staggered Multi-Core Worker Scheduling & Commit Hook.
 *
 * Bridges the live simulation tick loop with the 3-role Web Worker Pool
 * (`ROLE_ECON`, `ROLE_SPATIAL`, `ROLE_PATH`):
 *   - 60 FPS visible kinematics (`simulation/transport/vehicles/movement.js`, `simulation/transport/routing/dispatchTrips.js`) stay on the main thread every tick.
 *   - `ROLE_ECON`: 24-tick staggered cycle (`tick % 24 === 0, 6, 12, 18`).
 *   - `ROLE_SPATIAL`: 20-tick cadence (`tick % 20 === 0` for `env_grid`, `tick % 20 === 10` for `diagnostics`).
 *   - `ROLE_PATH`: 10-tick batch cadence (`tick % 10 === 5` for `path_batch`).
 *   - Every tick (when `horizon > 0`): drains `pool.drainReadyCommits(state.tick)` and applies
 *     deterministic commit results onto `state._workerCommits` / `state.workerMetrics`.
 *
 * CRITICAL INVARIANT:
 *   When `state.settings?.asyncWorkerHorizon ?? 0` is `0` (Classic Mode default),
 *   `tickMultiCoreWorkers()` returns immediately with ZERO allocations, ZERO dispatches,
 *   and ZERO state mutations so `tools/world-hash.js` stays 100% byte-identical.
 *
 * Pure ES module — ZERO DOM/UI/renderer imports.
 */
import { ROLE_ECON, ROLE_SPATIAL, ROLE_PATH } from '../../workers/simWorkerPool.js';
import { fnv1a32Snapshot } from '../../workers/poolProtocol.js';
import { packEnvInput, packDispatchGraph } from '../../workers/simKernels.js';
import { layerOf, orderGoals, needsElectric, trainTrack } from '../transport/routing/routing.js';
import { setCachedEnvMap } from '../city/cityServices.js';
import { routeCacheKey, setCachedRoute } from '../transport/routing/routeCache.js';

export const ECON_CADENCE_TICKS = 24;
export const ECON_PHASE_SCHEDULE = Object.freeze({
  0: Object.freeze({ phase: 0, kind: 'power_water' }),
  6: Object.freeze({ phase: 1, kind: 'supply_waste' }),
  12: Object.freeze({ phase: 2, kind: 'distribution_plan' }),
  18: Object.freeze({ phase: 3, kind: 'workforce_population' }),
});
export const SPATIAL_CADENCE_TICKS = 20;
export const SPATIAL_ENV_OFFSET = 0;
export const SPATIAL_DIAG_OFFSET = 10;
export const PATH_CADENCE_TICKS = 10;
export const PATH_CADENCE_OFFSET = 5;

const MAX_COMMIT_HISTORY = 64;
const MAX_PATH_BATCH_REQUESTS = 24;

/**
 * Safely read the configured async worker commit horizon (`K`) from `state.settings`.
 * Returns `0` when unset (Classic Mode default).
 * @param {object|null|undefined} state
 * @returns {number}
 */
export function getAsyncWorkerHorizon(state) {
  const raw = state && state.settings ? state.settings.asyncWorkerHorizon : 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.trunc(n);
}

/**
 * Attach a worker pool to `state._simWorkerPool` as a non-enumerable property so
 * `JSON.stringify(state)` and `tools/world-hash.js` never serialize or observe it.
 * @param {object} state
 * @param {object|null} pool
 */
export function attachSimWorkerPool(state, pool) {
  if (!state || typeof state !== 'object') return;
  Object.defineProperty(state, '_simWorkerPool', {
    value: pool || null,
    writable: true,
    configurable: true,
    enumerable: false,
  });
}

/**
 * Build a compact, pure, deterministic snapshot for one of the 4 staggered economy phases.
 * @param {object} state
 * @param {0|1|2|3} phase
 * @returns {object}
 */
export function buildEconPhaseSnapshot(state, phase) {
  const buildings = Array.isArray(state?.cityBuildings) ? state.cityBuildings : [];
  const towns = Array.isArray(state?.towns) ? state.towns : [];

  if (phase === 0) {
    const powerPlants = [];
    const substations = [];
    const waterSources = [];
    const consumers = [];

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.stage !== undefined && b.stage < 3) continue;
      const bid = String(b.buildingId || b.kind || '');
      const id = b.id != null ? b.id : i;
      const x = Number(b.x) || 0;
      const y = Number(b.y) || 0;

      if (bid.includes('power_plant') || bid.includes('solar') || bid.includes('wind') || bid.includes('nuclear') || bid.includes('coal_power')) {
        powerPlants.push({
          id,
          x,
          y,
          capacity: Number(b.powerOutput ?? b.capacity ?? 100) || 100,
          fuelRatio: b.fuelRatio !== undefined ? Number(b.fuelRatio) : 1,
          staffRatio: b.staffRatio !== undefined ? Number(b.staffRatio) : 1,
          disabled: Boolean(b.disabled),
        });
      } else if (bid.includes('substation')) {
        substations.push({
          id,
          x,
          y,
          radius: Number(b.radius ?? 16) || 16,
          disabled: Boolean(b.disabled),
        });
      } else if (bid.includes('water_tower') || bid.includes('water_pump') || bid.includes('water_treatment') || bid.includes('water_well')) {
        waterSources.push({
          id,
          x,
          y,
          capacity: Number(b.waterOutput ?? b.capacity ?? 80) || 80,
          radius: Number(b.radius ?? 14) || 14,
          powerRatio: b.powerRatio !== undefined ? Number(b.powerRatio) : 1,
          disabled: Boolean(b.disabled),
        });
      }

      const pDem = Number(b.powerDemand) || 0;
      const wDem = Number(b.waterDemand) || 0;
      if (pDem > 0 || wDem > 0) {
        consumers.push({ id, x, y, powerDemand: pDem, waterDemand: wDem });
      }
    }

    return { powerPlants, substations, waterSources, buildings: consumers };
  }

  if (phase === 1) {
    const stockpiles = {};
    const srcStock = state?.supplyChain?.stockpile;
    if (srcStock && typeof srcStock === 'object') {
      const keys = Object.keys(srcStock).sort();
      for (let i = 0; i < keys.length; i++) {
        stockpiles[keys[i]] = Number(srcStock[keys[i]]) || 0;
      }
    }

    const wasteGenerators = towns.map((t) => ({
      id: t.id,
      population: Number(t.population) || 0,
      jobs: 0,
    }));

    const wasteFacilities = [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || (b.stage !== undefined && b.stage < 3)) continue;
      const bid = String(b.buildingId || '');
      if (bid.includes('waste') || bid.includes('incinerator') || bid.includes('recycl') || bid.includes('landfill')) {
        wasteFacilities.push({
          id: b.id != null ? b.id : i,
          kind: bid.includes('recycl') ? 'recycling' : 'disposal',
          capacity: Number(b.wasteCapacity ?? b.capacity ?? 60) || 60,
          efficiency: b.efficiency !== undefined ? Number(b.efficiency) : 1,
          disabled: Boolean(b.disabled),
        });
      }
    }

    return {
      producers: [],
      consumers: [],
      stockpiles,
      stockpileCap: Number(state?.supplyChain?.stockpileCap) || 500,
      wasteGenerators,
      wasteFacilities,
    };
  }

  if (phase === 2) {
    const offices = [];
    const sources = [];
    const sinks = [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || (b.stage !== undefined && b.stage < 3)) continue;
      const bid = String(b.buildingId || '');
      if (bid.includes('distribution_office')) {
        offices.push({
          id: b.id != null ? b.id : i,
          x: Number(b.x) || 0,
          y: Number(b.y) || 0,
          radius: Number(b.radius ?? 32) || 32,
          fleetCapacity: Number(b.fleetCapacity ?? 12) || 12,
          disabled: Boolean(b.disabled),
        });
      }
    }
    return { offices, sources, sinks, maxRadius: 32 };
  }

  // Phase 3: workforce_population
  const month = state?.date ? Number(state.date.month) : 0;
  const winter = month === 11 || month === 0 || month === 1;
  const townSnaps = towns.map((t) => ({
    id: t.id,
    population: Number(t.population) || 0,
    foodSatisfaction: t.foodSatisfaction !== undefined ? Number(t.foodSatisfaction) : 0.75,
    goodsSatisfaction: t.goodsSatisfaction !== undefined ? Number(t.goodsSatisfaction) : 0.7,
    clothesSatisfaction: t.clothesSatisfaction !== undefined ? Number(t.clothesSatisfaction) : 0.7,
    heatingSatisfaction: t.heatingSatisfaction !== undefined ? Number(t.heatingSatisfaction) : (winter ? 0.65 : 1),
  }));
  const workplaces = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (b.stage !== undefined && b.stage < 3)) continue;
    const jobs = Number(b.jobs ?? b.maxWorkers ?? 0) || 0;
    if (jobs > 0) {
      workplaces.push({ id: b.id != null ? b.id : i, jobs });
    }
  }
  return { towns: townSnaps, workplaces, winter };
}

/**
 * Build compact diagnostics snapshot for `ROLE_SPATIAL` (`kind: 'diagnostics'`).
 * @param {object} state
 * @returns {{vehicles:Array<object>, stations:Array<object>, buildings:Array<object>}}
 */
export function buildDiagnosticsSnapshot(state) {
  const vehicles = Array.isArray(state?.vehicles)
    ? state.vehicles.map((v) => ({
        id: v.id,
        lost: Boolean(v.lost),
        profit: typeof v.profit === 'number' ? v.profit : 0,
        x: v.x ?? v.tx ?? 0,
        y: v.y ?? v.ty ?? 0,
      }))
    : [];

  const stations = Array.isArray(state?.stations)
    ? state.stations.map((s) => {
        let waiting = 0;
        if (s.cargo && typeof s.cargo === 'object') {
          for (const k of Object.keys(s.cargo)) {
            const c = s.cargo[k];
            waiting += Array.isArray(c) ? c.reduce((sum, p) => sum + (Number(p?.amount) || 0), 0) : (typeof c === 'number' ? c : (Number(c?.amount) || 0));
          }
        }
        return { id: s.id, waiting, x: s.x ?? 0, y: s.y ?? 0 };
      })
    : [];

  const buildings = Array.isArray(state?.cityBuildings)
    ? state.cityBuildings.map((b, i) => ({
        id: b.id != null ? b.id : i,
        x: b.x ?? 0,
        y: b.y ?? 0,
        ...(b.powerRatio !== undefined ? { powerRatio: Number(b.powerRatio) } : {}),
        ...(b.waterRatio !== undefined ? { waterRatio: Number(b.waterRatio) } : {}),
        ...(b.wasteOverflow !== undefined ? { wasteOverflow: Number(b.wasteOverflow) } : {}),
      }))
    : [];

  return { vehicles, stations, buildings };
}

/**
 * Collect pending dispatch/vehicle pathfinding requests for a `ROLE_PATH` batch.
 * @param {object} state
 * @returns {Array<object>}
 */
export function buildPathBatchRequests(state) {
  const reqs = [];
  const seen = new Set();

  // 1. Any explicit pending dispatch requests queued on state._pendingPathRequests
  if (Array.isArray(state?._pendingPathRequests) && state._pendingPathRequests.length > 0) {
    const take = Math.min(MAX_PATH_BATCH_REQUESTS, state._pendingPathRequests.length);
    for (let i = 0; i < take; i++) {
      const r = state._pendingPathRequests[i];
      if (!r) continue;
      const key = String(r.key ?? r.id ?? `pending:${i}`);
      if (seen.has(key)) continue;
      seen.add(key);
      reqs.push(r);
    }
    state._pendingPathRequests.splice(0, take);
  }

  // 2. Active road/rail vehicle lookahead routes
  const vehicles = Array.isArray(state?.vehicles) ? state.vehicles : [];
  for (let i = 0; i < vehicles.length && reqs.length < MAX_PATH_BATCH_REQUESTS; i++) {
    const v = vehicles[i];
    if (!v || (v.kind !== 'road' && v.kind !== 'train')) continue;
    if (v.state !== 'running' && v.state !== 'loading') continue;
    if (v.goingToDepot != null || !Array.isArray(v.orders) || v.orders.length < 2) continue;
    const layer = layerOf(v);
    const start = v.state === 'running' && Array.isArray(v.path) && v.path.length > 0
      ? v.path[v.path.length - 1]
      : { x: v.tx ?? 0, y: v.ty ?? 0 };
    const nextIdx = ((v.orderIndex || 0) + 1) % v.orders.length;
    const nextOrder = v.orders[nextIdx];
    if (!nextOrder || nextOrder.stationId == null) continue;
    const goals = orderGoals(state, { ...v, orderIndex: nextIdx });
    if (!goals || !goals.length) continue;
    const electric = needsElectric(v, state);
    const trk = trainTrack(v);
    const key = routeCacheKey(layer, start, goals, { electric, trk });
    if (seen.has(key)) continue;
    seen.add(key);
    reqs.push({
      key,
      mode: layer,
      layer,
      start: { x: start.x, y: start.y },
      goals,
      electric,
      trk,
    });
  }

  return reqs;
}

/**
 * Ensure the non-Classic worker commit cache and metrics structures exist on `state`.
 * Only called when `horizon > 0`.
 */
/**
 * Read the non-enumerable worker metrics object attached to `state`, or `null` if uninitialized.
 * @param {object|null|undefined} state
 * @returns {object|null}
 */
export function getWorkerMetrics(state) {
  return state && state.workerMetrics ? state.workerMetrics : null;
}

function ensureWorkerCommitContainers(state, horizon) {
  if (!state._workerCommits) {
    Object.defineProperty(state, '_workerCommits', {
      value: {
        lastCommitTick: -1,
        totalCommits: 0,
        econ: {
          power_water: null,
          supply_waste: null,
          distribution_plan: null,
          workforce_population: null,
        },
        spatial: {
          env_grid: null,
          diagnostics: null,
        },
        path: {
          lastBatch: null,
        },
        history: [],
      },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  if (!state.workerMetrics) {
    Object.defineProperty(state, 'workerMetrics', {
      value: {
        horizon,
        lastTick: -1,
        totalDispatched: 0,
        totalCommitted: 0,
        byRole: {
          [ROLE_ECON]: { dispatched: 0, committed: 0 },
          [ROLE_SPATIAL]: { dispatched: 0, committed: 0 },
          [ROLE_PATH]: { dispatched: 0, committed: 0 },
        },
      },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  } else {
    state.workerMetrics.horizon = horizon;
  }
}

/**
 * Apply deterministic drained commits onto `state._workerCommits`, `state.workerMetrics`,
 * and live simulation caches (`setCachedEnvMap`, `setCachedRoute`).
 * @param {object} state
 * @param {Array<object>} commits
 * @param {number} tick
 */
export function applyCommitsToState(state, commits, tick) {
  if (!state || !Array.isArray(commits) || commits.length === 0) return;
  if (!state._workerCommits || !state.workerMetrics) {
    ensureWorkerCommitContainers(state, getAsyncWorkerHorizon(state));
  }
  const store = state._workerCommits;
  const metrics = state.workerMetrics;
  for (let i = 0; i < commits.length; i++) {
    const c = commits[i];
    store.lastCommitTick = tick;
    store.totalCommits += 1;
    metrics.totalCommitted += 1;
    if (metrics.byRole[c.role]) {
      metrics.byRole[c.role].committed += 1;
    }

    if (c.role === ROLE_ECON) {
      store.econ[c.kind] = {
        tick,
        dispatchTick: c.dispatchTick,
        commitTick: c.commitTick,
        jobId: c.jobId,
        result: c.result,
      };
    } else if (c.role === ROLE_SPATIAL) {
      store.spatial[c.kind] = {
        tick,
        dispatchTick: c.dispatchTick,
        commitTick: c.commitTick,
        jobId: c.jobId,
        result: c.result,
      };
      if (
        c.kind === 'env_grid' &&
        c.result &&
        c.result.width > 0 &&
        c.result.height > 0 &&
        c.result.noise &&
        c.result.pollution
      ) {
        const envMap = {
          width: c.result.width,
          height: c.result.height,
          noise: c.result.noise,
          pollution: c.result.pollution,
          maxNoise: c.result.maxNoise ?? 0,
          maxPollution: c.result.maxPollution ?? 0,
        };
        setCachedEnvMap(state, envMap, tick);
      }
    } else if (c.role === ROLE_PATH) {
      store.path.lastBatch = {
        tick,
        dispatchTick: c.dispatchTick,
        commitTick: c.commitTick,
        jobId: c.jobId,
        solvedCount: c.result ? (c.result.solvedCount || 0) : 0,
        failedCount: c.result ? (c.result.failedCount || 0) : 0,
      };
      if (c.result && Array.isArray(c.result.results)) {
        const navSig = c.signature !== undefined ? c.signature : (c.result.signature ?? 0);
        for (let r = 0; r < c.result.results.length; r++) {
          const item = c.result.results[r];
          if (item && item.key) {
            setCachedRoute(state, navSig, item.key, item.path || null, tick);
          }
        }
      }
    }

    store.history.push({
      jobId: c.jobId,
      role: c.role,
      kind: c.kind,
      dispatchTick: c.dispatchTick,
      commitTick: c.commitTick,
      fromFallback: Boolean(c.fromFallback),
      cacheHit: Boolean(c.cacheHit),
    });
    if (store.history.length > MAX_COMMIT_HISTORY) {
      store.history.shift();
    }
  }
}

/**
 * Multi-rate staggered worker scheduler and fixed-horizon commit drainer.
 * Called once per simulation tick after main-thread 60 FPS kinematics have advanced.
 *
 * When `horizon === 0` (Classic Mode), returns `null` immediately with ZERO side effects.
 *
 * @param {object} state
 * @param {import('../../workers/simWorkerPool.js').MultiCoreSimWorkerPool} [workerPool]
 * @returns {{tick:number, horizon:number, scheduled:Array<object>, committed:Array<object>}|null}
 */
export function tickMultiCoreWorkers(state, workerPool) {
  const horizon = getAsyncWorkerHorizon(state);
  if (horizon <= 0) return null;

  const pool = workerPool || (state && state._simWorkerPool) || null;
  if (!pool || typeof pool.scheduleJob !== 'function' || typeof pool.drainReadyCommits !== 'function') {
    return null;
  }

  const tick = Math.trunc(Number(state.tick) || 0);
  ensureWorkerCommitContainers(state, horizon);
  const metrics = state.workerMetrics;
  metrics.lastTick = tick;

  const scheduled = [];

  // 1. ROLE_ECON: 24-tick staggered economy/utility summaries (tick % 24 === 0, 6, 12, 18)
  const econPhaseSpec = ECON_PHASE_SCHEDULE[((tick % ECON_CADENCE_TICKS) + ECON_CADENCE_TICKS) % ECON_CADENCE_TICKS];
  if (econPhaseSpec) {
    const snapshot = buildEconPhaseSnapshot(state, econPhaseSpec.phase);
    const signature = fnv1a32Snapshot(snapshot);
    const job = pool.scheduleJob({
      role: ROLE_ECON,
      kind: econPhaseSpec.kind,
      dispatchTick: tick,
      horizon,
      signature,
      payload: { phase: econPhaseSpec.phase, snapshot },
    });
    scheduled.push(job);
    metrics.totalDispatched += 1;
    metrics.byRole[ROLE_ECON].dispatched += 1;
  }

  // 2. ROLE_SPATIAL: 20-tick cadence (0 -> env_grid, 10 -> diagnostics)
  const spatialMod = ((tick % SPATIAL_CADENCE_TICKS) + SPATIAL_CADENCE_TICKS) % SPATIAL_CADENCE_TICKS;
  if (spatialMod === SPATIAL_ENV_OFFSET && state.map && state.map.width > 0 && state.map.height > 0) {
    const packed = packEnvInput(state);
    const job = pool.scheduleJob({
      role: ROLE_SPATIAL,
      kind: 'env_grid',
      dispatchTick: tick,
      horizon,
      signature: packed.sig,
      payload: { packed, y0: 0, y1: Math.max(0, packed.height - 1) },
    });
    scheduled.push(job);
    metrics.totalDispatched += 1;
    metrics.byRole[ROLE_SPATIAL].dispatched += 1;
  } else if (spatialMod === SPATIAL_DIAG_OFFSET) {
    const diagSnap = buildDiagnosticsSnapshot(state);
    const signature = fnv1a32Snapshot(diagSnap);
    const job = pool.scheduleJob({
      role: ROLE_SPATIAL,
      kind: 'diagnostics',
      dispatchTick: tick,
      horizon,
      signature,
      payload: diagSnap,
    });
    scheduled.push(job);
    metrics.totalDispatched += 1;
    metrics.byRole[ROLE_SPATIAL].dispatched += 1;
  }

  // 3. ROLE_PATH: 10-tick batch cadence (tick % 10 === 5)
  const pathMod = ((tick % PATH_CADENCE_TICKS) + PATH_CADENCE_TICKS) % PATH_CADENCE_TICKS;
  if (pathMod === PATH_CADENCE_OFFSET && state.map && state.map.width > 0 && state.map.height > 0) {
    const requests = buildPathBatchRequests(state);
    if (requests.length > 0) {
      const graph = packDispatchGraph(state);
      const job = pool.scheduleJob({
        role: ROLE_PATH,
        kind: 'path_batch',
        dispatchTick: tick,
        horizon,
        signature: graph.sig,
        payload: { graph, requests, signature: graph.sig },
      });
      scheduled.push(job);
      metrics.totalDispatched += 1;
      metrics.byRole[ROLE_PATH].dispatched += 1;
    }
  }

  // 4. Every tick: deterministically drain jobs whose commitTick === state.tick
  const committed = pool.drainReadyCommits(tick);
  if (committed.length > 0) {
    applyCommitsToState(state, committed, tick);
  }

  return { tick, horizon, scheduled, committed };
}

/**
 * Flush/drain all in-flight multi-core worker jobs into state (e.g. before multiplayer resync snapshots).
 * @param {object} state
 * @param {import('../../workers/simWorkerPool.js').MultiCoreSimWorkerPool} [workerPool]
 * @returns {Array<object>}
 */
export function flushMultiCoreWorkers(state, workerPool) {
  if (!state) return [];
  const pool = workerPool || state._simWorkerPool || null;
  if (!pool) return [];
  const tick = Math.trunc(Number(state.tick) || 0);
  let committed = [];
  if (typeof pool.drainAllCommits === 'function') {
    committed = pool.drainAllCommits(tick);
  } else if (typeof pool.drainReadyCommits === 'function') {
    committed = pool.drainReadyCommits(tick);
    if (typeof pool.flushPending === 'function') pool.flushPending();
  }
  if (committed.length > 0) {
    applyCommitsToState(state, committed, tick);
  }
  return committed;
}

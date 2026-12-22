/**
 * Worker-pool offload coordinator: dispatches non-blocking background batches for
 *   1. Environment (noise/pollution) map + parallel town environment reports (`cityServices.js`),
 *   2. Deterministic A* next-order route prefetching for road/tram/rail vehicles (`routeCache.js` / `routing.js`).
 * Only dispatches real work that has an active consumer; idle maps with no vehicles, no city buildings,
 * and no environment overlay dispatch zero batches.
 */
import { setCachedEnvMap, setCachedTownEnvReports } from '../simulation/city/cityServices.js';
import { packEnvInput, packNavGraph } from './simKernels.js';
import { layerOf, orderGoals, needsElectric, trainTrack } from '../simulation/transport/routing/routing.js';
import { getSetting } from '../simulation/core/settings.js';
import { routeCacheKey, hasCachedRoute, setCachedRoute, syncRouteCacheSig } from '../simulation/transport/routing/routeCache.js';
import { getAsyncWorkerHorizon } from '../simulation/core/tick.js';

const ROUTE_PREFETCH_INTERVAL = 12;
const ROUTE_PREFETCH_MAX_BATCH = 32;
const ROUTE_PREFETCH_LOOKAHEAD_TILES = 6;

function buildRoutePrefetchRequests(state, navSig) {
  const vehicles = state.vehicles;
  if (!Array.isArray(vehicles) || vehicles.length === 0) return [];
  const pathCosts = getSetting(state, 'pathCosts');
  const seen = new Set();
  const reqs = [];

  for (let i = 0; i < vehicles.length && reqs.length < ROUTE_PREFETCH_MAX_BATCH; i++) {
    const v = vehicles[i];
    if (!v || (v.kind !== 'road' && v.kind !== 'train')) continue;
    if (v.state !== 'running' && v.state !== 'loading') continue;
    if (v.goingToDepot != null || !Array.isArray(v.orders) || v.orders.length < 2) continue;
    const layer = layerOf(v);
    if (layer === 'rail' && pathCosts) continue;

    // Prefetch when loading at a stop (about to depart) or approaching the end of current leg
    const remTiles = v.path && v.path.length ? (v.path.length - 1 - (v.pathIndex || 0)) : 0;
    if (v.state === 'running' && remTiles > ROUTE_PREFETCH_LOOKAHEAD_TILES) continue;

    const start = v.state === 'running' && v.path && v.path.length
      ? v.path[v.path.length - 1]
      : { x: v.tx, y: v.ty };
    const nextIdx = (v.orderIndex + 1) % v.orders.length;
    const nextOrder = v.orders[nextIdx];
    if (!nextOrder || nextOrder.stationId == null) continue;
    const goals = orderGoals(state, { ...v, orderIndex: nextIdx });
    if (!goals || !goals.length) continue;

    const electric = needsElectric(v, state);
    const trk = trainTrack(v);
    const key = routeCacheKey(layer, start, goals, { electric, trk });
    if (seen.has(key) || (navSig != null && hasCachedRoute(state, navSig, key))) continue;
    seen.add(key);
    reqs.push({ key, start: { x: start.x, y: start.y }, goals, layer, electric, trk });
  }
  return reqs;
}

export function createWorkerOffload() {
  return {
    /**
     * Advance non-blocking background worker batches for environment maps, town env reports,
     * and vehicle next-order route prefetching.
     */
    step(app, renderer, now, isCacheDueFn) {
      const pool = app && app.simPool;
      const state = app && app.game && app.game.state;
      if (!pool || !state || !state.map) return;
      // When the multi-core fixed-horizon worker pool is active (horizon > 0),
      // tickMultiCoreWorkers handles env_grid and path_batch dispatches — skip
      // legacy duplicate packing/dispatch to avoid double work.
      if (getAsyncWorkerHorizon(state) > 0) {
        const envRes = state._workerCommits && state._workerCommits.spatial && state._workerCommits.spatial.env_grid && state._workerCommits.spatial.env_grid.result;
        if (envRes && renderer && renderer.overlay && envRes.noise && envRes.pollution) {
          renderer.overlay.envMap = {
            width: envRes.width,
            height: envRes.height,
            noise: envRes.noise,
            pollution: envRes.pollution,
            maxNoise: envRes.maxNoise ?? 0,
            maxPollution: envRes.maxPollution ?? 0,
          };
        }
        return;
      }
      const cache = app.simCache || (app.simCache = {});

      // 1. Environment map + parallel town environment reports
      const envOverlayOn = Boolean(renderer && renderer.overlay && renderer.overlay.environment);
      const envLensOn = Boolean(app.minimap && app.minimap.lens === 'environment');
      const envInterval = envOverlayOn || envLensOn ? 24 : 48;
      const envRelevant = envOverlayOn || envLensOn || Boolean(state.cityBuildings && state.cityBuildings.length);

      if (envRelevant && !cache.envBusy && isCacheDueFn(state.tick, cache.envTick, envInterval)) {
        const targetState = state;
        const targetTick = targetState.tick;
        const tPack = performance.now();
        const packed = packEnvInput(targetState);
        const prepMs = performance.now() - tPack;
        const prev = cache.env;
        if (prev && prev.state === targetState && prev.sig === packed.sig && prev.envMap) {
          setCachedEnvMap(targetState, prev.envMap, targetTick);
          cache.envTick = targetTick;
          pool.noteSkippedBatch(prepMs);
        } else {
          cache.envBusy = true;
          pool.computeEnvironmentPacked(packed, prepMs).then((envMap) => {
            if (envMap) {
              setCachedEnvMap(targetState, envMap, targetTick);
              if (renderer && renderer.overlay && app.game && app.game.state === targetState) {
                renderer.overlay.envMap = envMap;
              }
              cache.env = { state: targetState, sig: packed.sig, envMap };
              if (
                typeof pool.evaluateTownsParallel === 'function' &&
                Array.isArray(targetState.towns) &&
                targetState.towns.length > 0
              ) {
                return pool.evaluateTownsParallel(targetState, envMap).then((reports) => {
                  if (reports && reports.length) setCachedTownEnvReports(targetState, reports, targetTick);
                }).catch(() => {});
              }
            }
          }).catch(() => {}).finally(() => {
            cache.envTick = targetTick;
            cache.envBusy = false;
          });
        }
      }

      // 2. Parallel deterministic A* route prefetching for active road/tram/rail fleets
      if (
        typeof pool.computeRoutesParallel === 'function' &&
        Array.isArray(state.vehicles) &&
        state.vehicles.length > 0 &&
        !cache.routeBusy &&
        isCacheDueFn(state.tick, cache.routeTick, ROUTE_PREFETCH_INTERVAL)
      ) {
        const targetState = state;
        const targetTick = targetState.tick;
        const candidates = buildRoutePrefetchRequests(targetState, null);
        cache.routeTick = targetTick;
        if (candidates.length > 0) {
          const navGraph = packNavGraph(targetState);
          syncRouteCacheSig(targetState, navGraph.sig, targetTick);
          const reqs = candidates.filter((r) => !hasCachedRoute(targetState, navGraph.sig, r.key));
          if (reqs.length > 0) {
            cache.routeBusy = true;
            pool.computeRoutesParallel(navGraph, reqs).then((out) => {
              if (out && Array.isArray(out.results)) {
                for (const item of out.results) {
                  setCachedRoute(targetState, navGraph.sig, item.key, item.path, targetTick);
                }
              }
            }).catch(() => {}).finally(() => {
              cache.routeBusy = false;
            });
          }
        }
      }
    },
  };
}

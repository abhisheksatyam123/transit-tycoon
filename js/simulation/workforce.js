/**
 * Workforce pools (Workers & Resources style): buildings produce only when workers can reach them.
 * Pure and deterministic (no Math.random, no DOM). Aggregate pools per building, not individual citizens.
 *
 * Gated by the `workforce` setting. With the setting off nothing is computed, `state.workforce` is never
 * created and `staffingRatio()` returns 1, so every game behaves exactly as before.
 *
 * Sources (workers): completed residential city buildings (`pop > 0`) and towns; workers = round(pop * WORKER_SHARE).
 * Workplaces (jobs): completed city buildings with `jobs > 0`.
 * Reach: walking (Manhattan distance <= WALK_RADIUS) or transit (a player vehicle's orders visit a player
 * station whose catchment covers the source AND a different player station whose catchment covers the workplace).
 * Allocation: recomputed monthly; workplaces in ascending building id each take workers from reachable sources
 * ordered by (walkable first, distance, source key), consuming their remaining workers.
 *
 * R7 (population dynamics, `populationDynamics`): while that setting is on, a source's staffable workers follow
 * the current residents (`building.pop`, the population cohort pool) and its skilled workers limit tier 2/3
 * recipe buildings: staffed = min(pool, jobs, floor(availableSkilled / requiredSkilledShare)). Each such
 * workforce record also carries `requiredSkilled` and `skilledShort`, so a shortage of educated workers is
 * inspectable. Off: the allocation below is unchanged (records stay `{ jobs, staffed }`).
 */
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { WORKER_SHARE } from './cityDemand.js';
import { getSetting } from './settings.js';
import { manhattan } from './state.js';
import { catchmentTiles } from './stations.js';
import { populationDynamicsEnabled, requiredSkilledShare, populationRecordFor } from './population.js';

/** Max Manhattan distance (tiles) for a worker to walk to a workplace. */
export const WALK_RADIUS = 10;

/** True when the workforce model is enabled for this state. */
export function workforceEnabled(state) {
  return !!getSetting(state, 'workforce');
}

/** Attach the skilled workers of a source from the R7 population record (no record: treat as all skilled). */
function addSkilled(state, src) {
  const rec = populationRecordFor(state, src.key);
  src.skilled = rec && rec.workers > 0
    ? Math.min(src.workers, Math.max(0, Math.floor(Number(rec.skilled) || 0)))
    : src.workers;
  src.skilledLeft = src.skilled;
}

/**
 * Recompute `state.workforce` (monthly). No-op returning null when the setting is off.
 * @returns {object|null} the new record
 */
export function recomputeWorkforce(state) {
  if (!state || !workforceEnabled(state)) return null;
  // R7: population dynamics makes residents age / migrate; then the pool follows building.pop and the
  // skilled share gates tier 2/3 jobs. Off: everything below is the historical model.
  const popOn = populationDynamicsEnabled(state);

  // ---- sources (workers) -------------------------------------------------------------------
  const sources = [];
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  for (const b of buildings) {
    if (!b || b.stage !== 3) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    // R7 on: follow the residents written back by population.js (clamped to the catalogue capacity).
    const pop = popOn && typeof b.pop === 'number' ? b.pop : (spec && spec.pop > 0 ? spec.pop : 0);
    if (pop > 0) {
      const src = { key: 'b' + b.id, bid: b.id, x: b.originX, y: b.originY, workers: Math.round(pop * WORKER_SHARE), left: 0 };
      if (popOn) addSkilled(state, src);
      sources.push(src);
    }
  }
  for (const t of state.towns || []) {
    const pop = typeof t.population === 'number' ? t.population : 0;
    if (pop > 0) {
      const src = { key: 't' + t.id, bid: null, x: t.x, y: t.y, workers: Math.round(pop * WORKER_SHARE), left: 0 };
      if (popOn) addSkilled(state, src);
      sources.push(src);
    }
  }
  for (const s of sources) s.left = s.workers;

  // ---- workplaces (jobs) -------------------------------------------------------------------
  const workplaces = [];
  for (const b of buildings) {
    if (!b || b.stage !== 3) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    const jobs = spec && spec.jobs > 0 ? spec.jobs : 0;
    if (jobs > 0) {
      workplaces.push({
        id: b.id, x: b.originX, y: b.originY, jobs,
        required: popOn ? requiredSkilledShare({ buildingId: b.buildingId }) : 0,
      });
    }
  }
  workplaces.sort((a, b) => a.id - b.id);

  // ---- transit links: station -> covered sources / workplaces, then vehicles ------------------
  const playerStations = (state.stations || []).filter((st) => st && st.ownerId == null && st.tiles && st.tiles.length);
  const stationCover = new Map(); // stationId -> { src:Set<index>, work:Set<index> }
  for (const st of playerStations) {
    const tiles = new Set(catchmentTiles(state, st).map((p) => p.x + ',' + p.y));
    const src = new Set();
    const work = new Set();
    sources.forEach((s, i) => { if (tiles.has(s.x + ',' + s.y)) src.add(i); });
    workplaces.forEach((w, i) => { if (tiles.has(w.x + ',' + w.y)) work.add(i); });
    stationCover.set(st.id, { src, work });
  }
  // workIndex -> Set(sourceIndex) reachable through a vehicle
  const transit = workplaces.map(() => new Set());
  for (const v of state.vehicles || []) {
    if (!v || v.ownerId != null || !Array.isArray(v.orders)) continue;
    const ids = [...new Set(v.orders.filter((o) => o && !(o.depotId != null || o.depot === 'nearest')).map((o) => o.stationId))];
    const covers = ids.map((id) => stationCover.get(id)).filter(Boolean);
    if (covers.length < 2) continue;
    for (let a = 0; a < covers.length; a++) {
      for (const si of covers[a].src) {
        for (let b = 0; b < covers.length; b++) {
          if (a === b) continue;
          for (const wi of covers[b].work) transit[wi].add(si);
        }
      }
    }
  }

  // ---- allocation --------------------------------------------------------------------------
  const byBuilding = {};
  let employed = 0;
  let totalJobs = 0;
  for (let wi = 0; wi < workplaces.length; wi++) {
    const w = workplaces[wi];
    totalJobs += w.jobs;
    // candidates: sources with workers left that can reach this workplace
    const cands = [];
    for (let si = 0; si < sources.length; si++) {
      const s = sources[si];
      if (s.left <= 0 || s.bid === w.id) continue;
      const d = manhattan(s.x, s.y, w.x, w.y);
      const walkable = d <= WALK_RADIUS;
      if (!walkable && !transit[wi].has(si)) continue;
      cands.push({ s, walkable, d });
    }
    cands.sort((a, b) =>
      (Number(b.walkable) - Number(a.walkable)) || (a.d - b.d) || (a.s.key < b.s.key ? -1 : a.s.key > b.s.key ? 1 : 0));
    // R7: skilled jobs. To staff k positions a tier 2/3 workplace needs required*k skilled workers, so the
    // pool limits staffing to floor(availableSkilled / required) on top of jobs and available workers.
    let availSkilled = 0;
    if (popOn && w.required > 0) {
      for (const c of cands) availSkilled += c.s.skilledLeft || 0;
    }
    let need = w.jobs;
    if (popOn && w.required > 0) need = Math.min(need, Math.max(0, Math.floor(availSkilled / w.required)));
    let staffed = 0;
    for (const c of cands) {
      if (need <= 0) break;
      const take = Math.min(need, c.s.left);
      if (popOn) {
        // consume the source's skilled workers in proportion to the share taken (deterministic rounding)
        const before = c.s.left;
        const skTake = before > 0
          ? Math.min(c.s.skilledLeft || 0, Math.round(take * (c.s.skilledLeft || 0) / before))
          : 0;
        c.s.skilledLeft = Math.max(0, (c.s.skilledLeft || 0) - skTake);
      }
      c.s.left -= take;
      need -= take;
      staffed += take;
    }
    employed += staffed;
    if (popOn) {
      const skilledShort = w.required > 0
        ? Math.max(0, Math.ceil(w.jobs * w.required) - availSkilled)
        : 0;
      byBuilding[w.id] = { jobs: w.jobs, staffed, requiredSkilled: w.required, skilledShort };
    } else {
      byBuilding[w.id] = { jobs: w.jobs, staffed };
    }
  }

  let totalWorkers = 0;
  for (const s of sources) totalWorkers += s.workers;

  const date = state.date || {};
  state.workforce = {
    year: date.year ?? null,
    month: date.month ?? null,
    totalWorkers,
    totalJobs,
    employed,
    unemployed: totalWorkers - employed,
    byBuilding,
  };
  return state.workforce;
}

/**
 * Share of a building's jobs that are staffed (0..1). Returns 1 when the setting is off or the
 * building has no workforce record (no jobs / not yet recomputed).
 */
export function staffingRatio(state, buildingId) {
  if (!workforceEnabled(state)) return 1;
  const rec = state.workforce && state.workforce.byBuilding ? state.workforce.byBuilding[buildingId] : undefined;
  if (!rec || !(rec.jobs > 0)) return 1;
  return Math.min(1, Math.max(0, rec.staffed / rec.jobs));
}

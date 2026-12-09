/**
 * Workforce pools (Workers & Resources style): buildings produce only when workers can reach them.
 * Pure and deterministic (no Math.random, no DOM). Aggregate pools per building, not individual citizens.
 *
 * Gated by the `workforce` setting. With the setting off nothing is computed, `state.workforce` is never
 * created and `staffingRatio()` returns 1, so every game behaves exactly as before.
 *
 * Sources (workers): completed residential city buildings (`pop > 0`) and towns; workers = round(pop * WORKER_SHARE).
 * Workplaces (jobs): completed city buildings with `jobs > 0`.
 * Reach:
 *  - Walking (Manhattan distance <= WALK_RADIUS) always works.
 *  - Standard mode (`republicMode` off): transit reach requires a running passenger-capable (`PASS`) player
 *    vehicle whose orders visit a player station covering the source AND a different player station covering
 *    the workplace (never stopped vehicles or freight/coal trains), plus any physically delivered commuters.
 *  - Republic Mode (`republicMode` on): distant workplaces outside walking radius rely on physically delivered
 *    commuters (`building.deliveredWorkers` / `state.workforce.deliveredByBuilding`), populated via
 *    `recordCommuterDelivery(state, station, passengers)` when `PASS` unloads at a nearby station and decaying
 *    smoothly each shift (`COMMUTER_RETENTION`).
 * Allocation: recomputed monthly; workplaces in ascending building id each take workers from reachable sources
 * ordered by (walkable first, distance, source key), consuming their remaining workers, then fill remaining
 * shifts from their delivered commuter pool.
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
import { getTechBonuses } from './techTree.js';
import { powerGridEnabled, powerRatio } from './powerGrid.js';
import { isHumanOwner } from './owner.js';
import { townHousePopulation } from './towns.js';

/** Max Manhattan distance (tiles) for a worker to walk to a workplace. */
export const WALK_RADIUS = 10;

/**
 * Fraction of a building's delivered commuter pool retained for the next monthly shift.
 * Ensures delivered workers decay smoothly to 0 if passenger transit service stops.
 */
export const COMMUTER_RETENTION = 0.6;

/** Fallback Chebyshev catchment radius when a minimal test state has no map dimensions. */
const FALLBACK_CATCHMENT_RADIUS = 4;

/** True when the workforce model is enabled for this state. */
export function workforceEnabled(state) {
  return !!getSetting(state, 'workforce');
}

/** True when a building is powered (honors explicit `powered === false` and active `powerGrid`). */
function isBuildingPowered(state, building, minRatio = 0) {
  if (!building || building.powered === false) return false;
  if (powerGridEnabled(state)) {
    const r = powerRatio(state, building.id);
    return minRatio > 0 ? r >= minRatio : r > 0;
  }
  return true;
}

/**
 * True when a completed, powered (>=50% power) and staffed `automation_hub` owned by the same
 * company is within Manhattan distance `spec.automationRadius || 16` of `building`.
 */
export function hasPoweredAutomationHubNear(state, building) {
  if (!state || !building || !Array.isArray(state.cityBuildings)) return false;
  const bx = typeof building.originX === 'number' ? building.originX : building.x;
  const by = typeof building.originY === 'number' ? building.originY : building.y;
  if (typeof bx !== 'number' || typeof by !== 'number') return false;
  const owner = building.ownerId ?? null;
  const useWorkforce = workforceEnabled(state);
  const list = state.cityBuildings;
  for (let i = 0; i < list.length; i++) {
    const hub = list[i];
    if (!hub || hub === building || hub.stage !== 3 || hub.buildingId !== 'automation_hub') continue;
    if ((hub.ownerId ?? null) !== owner) continue;
    if (!isBuildingPowered(state, hub, 0.5)) continue;
    if (useWorkforce && !(staffingRatio(state, hub.id) > 0)) continue;
    const hx = typeof hub.originX === 'number' ? hub.originX : hub.x;
    const hy = typeof hub.originY === 'number' ? hub.originY : hub.y;
    if (typeof hx !== 'number' || typeof hy !== 'number') continue;
    const hubSpec = CITY_BUILDING_BY_ID[hub.buildingId];
    const radius = hubSpec && Number.isFinite(hubSpec.automationRadius) && hubSpec.automationRadius > 0
      ? hubSpec.automationRadius
      : 16;
    if (manhattan(hx, hy, bx, by) <= radius) return true;
  }
  return false;
}

/**
 * Compute effective job requirements for a workplace, applying global tech `workerReqMult`
 * and local powered `automation_hub` proximity (`* 0.70`, combined cap `>= 0.50`) on
 * industrial/logistics workplaces.
 */
function effectiveWorkplaceJobs(state, building, spec) {
  const baseJobs = spec && spec.jobs > 0 ? spec.jobs : 0;
  if (baseJobs <= 0) return 0;
  const isIndustrialOrLogistics = !!(spec && (spec.category === 'industrial' || spec.industryKind === 'logistics'));
  if (!isIndustrialOrLogistics) return baseJobs;
  const bonuses = getTechBonuses(state, building.ownerId ?? undefined);
  const techMult = (bonuses && typeof bonuses.workerReqMult === 'number' && Number.isFinite(bonuses.workerReqMult) && bonuses.workerReqMult > 0)
    ? bonuses.workerReqMult
    : 1.0;
  const hubMult = hasPoweredAutomationHubNear(state, building) ? 0.70 : 1.0;
  const mult = Math.max(0.50, Math.min(1.0, techMult * hubMult));
  if (mult >= 1.0) return baseJobs;
  return Math.max(1, Math.round(baseJobs * mult));
}

/**
 * True when a vehicle is configured to carry passengers (`PASS`).
 * Freight/coal trains, empty locomotives (`capacity <= 0`), and cargo trucks return false.
 */
export function canCarryPassengers(vehicle) {
  if (!vehicle || typeof vehicle !== 'object') return false;
  if (typeof vehicle.capacity === 'number' && vehicle.capacity <= 0) return false;
  if (Array.isArray(vehicle.consist) && vehicle.consist.length > 0) {
    return vehicle.consist.some((w) => w && w.cargoId === 'PASS');
  }
  return vehicle.cargoId === 'PASS';
}

/**
 * True when a player vehicle is actively running and capable of carrying passengers (`PASS`).
 * Excludes stopped, in-depot, crashed, lost, out-of-fuel, and freight-only vehicles.
 */
export function isRunningPassengerVehicle(vehicle, state = null) {
  if (!vehicle || !Array.isArray(vehicle.orders)) return false;
  if (vehicle.ownerId != null && !(state && isHumanOwner(state, vehicle.ownerId))) return false;
  if (vehicle.stopped || vehicle.inDepot || vehicle.outOfFuel) return false;
  const st = vehicle.state;
  if (st === 'stopped' || st === 'depot' || st === 'crashed' || st === 'lost' || st === 'outOfFuel') return false;
  return canCarryPassengers(vehicle);
}

/** Build a Set of `"x,y"` tiles covered by `station`, or null when `state.map` is absent. */
function stationCatchmentSet(state, station) {
  if (
    state &&
    state.map &&
    typeof state.map.width === 'number' &&
    typeof state.map.height === 'number' &&
    Array.isArray(station.tiles) &&
    station.tiles.length > 0
  ) {
    return new Set(catchmentTiles(state, station).map((p) => p.x + ',' + p.y));
  }
  return null;
}

/** True when `(bx, by)` lies within `station`'s catchment (uses `tileSet` or fallback radius). */
function stationCoversPoint(station, tileSet, bx, by) {
  if (tileSet) return tileSet.has(bx + ',' + by);
  if (Array.isArray(station.tiles) && station.tiles.length > 0) {
    for (let i = 0; i < station.tiles.length; i++) {
      const t = station.tiles[i];
      if (!t || typeof t.x !== 'number' || typeof t.y !== 'number') continue;
      if (Math.max(Math.abs(t.x - bx), Math.abs(t.y - by)) <= FALLBACK_CATCHMENT_RADIUS) return true;
    }
    return false;
  }
  if (typeof station.x === 'number' && typeof station.y === 'number') {
    return Math.max(Math.abs(station.x - bx), Math.abs(station.y - by)) <= FALLBACK_CATCHMENT_RADIUS;
  }
  return false;
}

/** Minimum Manhattan distance from `(bx, by)` to `station`'s tiles or anchor. */
function stationDistanceToPoint(station, bx, by) {
  if (Array.isArray(station.tiles) && station.tiles.length > 0) {
    let best = Infinity;
    for (let i = 0; i < station.tiles.length; i++) {
      const t = station.tiles[i];
      if (!t || typeof t.x !== 'number' || typeof t.y !== 'number') continue;
      const d = manhattan(t.x, t.y, bx, by);
      if (d < best) best = d;
    }
    if (best < Infinity) return best;
  }
  if (typeof station.x === 'number' && typeof station.y === 'number') {
    return manhattan(station.x, station.y, bx, by);
  }
  return Infinity;
}

/**
 * Record physical passengers (`PASS`) unloading at `station` into the delivered commuter pool
 * (`building.deliveredWorkers` / `state.workforce.deliveredByBuilding`) of completed workplaces
 * within the station's catchment. Deterministic: nearest workplace first, then ascending building id.
 *
 * No-op when `workforce` is disabled or `station` is not player-owned.
 *
 * @param {object} state
 * @param {object} station
 * @param {number} passengers
 * @returns {{delivered:number, workplaces:number, byBuilding:Record<number, number>}}
 */
export function recordCommuterDelivery(state, station, passengers) {
  const empty = { delivered: 0, workplaces: 0, byBuilding: {} };
  if (!state || !station || !workforceEnabled(state)) return empty;
  if (!isHumanOwner(state, station.ownerId)) return empty;

  const incoming = typeof passengers === 'number' && Number.isFinite(passengers) && passengers > 0
    ? Math.round(passengers)
    : 0;
  if (incoming <= 0) return empty;

  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  if (buildings.length === 0) return empty;

  const tileSet = stationCatchmentSet(state, station);
  const targets = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    const jobs = effectiveWorkplaceJobs(state, b, spec);
    if (jobs <= 0) continue;
    const bx = typeof b.originX === 'number' ? b.originX : b.x;
    const by = typeof b.originY === 'number' ? b.originY : b.y;
    if (typeof bx !== 'number' || typeof by !== 'number') continue;
    if (!stationCoversPoint(station, tileSet, bx, by)) continue;
    targets.push({ building: b, jobs, dist: stationDistanceToPoint(station, bx, by) });
  }
  if (targets.length === 0) return empty;

  targets.sort((a, b) => (a.dist - b.dist) || ((a.building.id ?? Infinity) - (b.building.id ?? Infinity)));

  let remaining = incoming;
  let delivered = 0;
  let workplacesHit = 0;
  const byBuilding = {};

  for (let i = 0; i < targets.length && remaining > 0; i++) {
    const { building, jobs } = targets[i];
    const prev = typeof building.deliveredWorkers === 'number' && Number.isFinite(building.deliveredWorkers) && building.deliveredWorkers > 0
      ? Math.floor(building.deliveredWorkers)
      : 0;
    const room = Math.max(0, jobs - prev);
    const add = Math.min(remaining, room);
    if (add <= 0) continue;
    const next = prev + add;
    building.deliveredWorkers = next;
    remaining -= add;
    delivered += add;
    workplacesHit += 1;
    byBuilding[building.id] = next;
    if (!state.workforce || typeof state.workforce !== 'object') {
      const date = state.date || {};
      state.workforce = {
        year: date.year ?? null,
        month: date.month ?? null,
        totalWorkers: 0,
        totalJobs: 0,
        employed: 0,
        unemployed: 0,
        byBuilding: {},
        deliveredByBuilding: {},
      };
    }
    if (!state.workforce.deliveredByBuilding || typeof state.workforce.deliveredByBuilding !== 'object') {
      state.workforce.deliveredByBuilding = {};
    }
    state.workforce.deliveredByBuilding[building.id] = next;
    if (!state.workforce.byBuilding || typeof state.workforce.byBuilding !== 'object') {
      state.workforce.byBuilding = {};
    }
    const wfRec = state.workforce.byBuilding[building.id];
    if (wfRec && typeof wfRec === 'object') {
      const recJobs = typeof wfRec.jobs === 'number' && wfRec.jobs > 0 ? wfRec.jobs : jobs;
      wfRec.jobs = recJobs;
      const curStaffed = typeof wfRec.staffed === 'number' && Number.isFinite(wfRec.staffed) ? wfRec.staffed : 0;
      const nextStaffed = Math.min(recJobs, Math.max(curStaffed + add, next));
      const deltaStaffed = Math.max(0, nextStaffed - curStaffed);
      wfRec.staffed = nextStaffed;
      if (typeof state.workforce.employed === 'number' && Number.isFinite(state.workforce.employed)) {
        state.workforce.employed += deltaStaffed;
      }
    } else {
      const nextStaffed = Math.min(jobs, next);
      state.workforce.byBuilding[building.id] = { jobs, staffed: nextStaffed };
      if (typeof state.workforce.totalJobs === 'number' && Number.isFinite(state.workforce.totalJobs)) {
        state.workforce.totalJobs += jobs;
      }
      if (typeof state.workforce.employed === 'number' && Number.isFinite(state.workforce.employed)) {
        state.workforce.employed += nextStaffed;
      }
    }
  }

  return { delivered, workplaces: workplacesHit, byBuilding };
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
  const republicOn = !!getSetting(state, 'republicMode');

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
    const pop = townHousePopulation(state, t);
    if (pop > 0) {
      const src = { key: 't' + t.id, bid: null, x: t.x, y: t.y, workers: Math.round(pop * WORKER_SHARE), left: 0 };
      if (popOn) addSkilled(state, src);
      sources.push(src);
    }
  }
  for (const s of sources) s.left = s.workers;

  let totalWorkers = 0;
  let totalSkilled = 0;
  for (const s of sources) {
    totalWorkers += s.workers;
    if (popOn) totalSkilled += s.skilled || 0;
  }
  const globalSkilledShare = totalWorkers > 0 ? Math.min(1, Math.max(0, totalSkilled / totalWorkers)) : 1;

  // ---- workplaces (jobs) -------------------------------------------------------------------
  const workplaces = [];
  for (const b of buildings) {
    if (!b || b.stage !== 3) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    const jobs = effectiveWorkplaceJobs(state, b, spec);
    if (jobs > 0) {
      workplaces.push({
        id: b.id, x: b.originX, y: b.originY, jobs,
        building: b,
        required: popOn ? requiredSkilledShare({ buildingId: b.buildingId }) : 0,
      });
    }
  }
  workplaces.sort((a, b) => a.id - b.id);

  // ---- transit links: station -> covered sources / workplaces, then running PASS vehicles ---
  const playerStations = (state.stations || []).filter((st) => st && isHumanOwner(state, st.ownerId) && st.tiles && st.tiles.length);
  const stationCover = new Map(); // stationId -> { src:Set<index>, work:Set<index> }
  for (const st of playerStations) {
    const tiles = new Set(catchmentTiles(state, st).map((p) => p.x + ',' + p.y));
    const src = new Set();
    const work = new Set();
    sources.forEach((s, i) => { if (tiles.has(s.x + ',' + s.y)) src.add(i); });
    workplaces.forEach((w, i) => { if (tiles.has(w.x + ',' + w.y)) work.add(i); });
    stationCover.set(st.id, { src, work });
  }
  // workIndex -> Set(sourceIndex) reachable through a running passenger-capable vehicle
  const transit = workplaces.map(() => new Set());
  if (!republicOn) {
    for (const v of state.vehicles || []) {
      if (!isRunningPassengerVehicle(v, state)) continue;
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
  }

  // ---- allocation --------------------------------------------------------------------------
  const byBuilding = {};
  const deliveredByBuilding = {};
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
      if (!walkable && (republicOn || !transit[wi].has(si))) continue;
      cands.push({ s, walkable, d });
    }
    cands.sort((a, b) =>
      (Number(b.walkable) - Number(a.walkable)) || (a.d - b.d) || (a.s.key < b.s.key ? -1 : a.s.key > b.s.key ? 1 : 0));

    // Physically delivered commuter pool at this workplace (populated by unloading PASS at nearby stations).
    const deliveredPool = typeof w.building.deliveredWorkers === 'number' &&
      Number.isFinite(w.building.deliveredWorkers) &&
      w.building.deliveredWorkers > 0
      ? Math.floor(w.building.deliveredWorkers)
      : 0;

    // R7: skilled jobs. To staff k positions a tier 2/3 workplace needs required*k skilled workers, so the
    // pool limits staffing to floor(availableSkilled / required) on top of jobs and available workers.
    let availSkilled = 0;
    if (popOn && w.required > 0) {
      for (const c of cands) availSkilled += c.s.skilledLeft || 0;
      if (deliveredPool > 0) {
        availSkilled += Math.min(deliveredPool, Math.round(deliveredPool * globalSkilledShare));
      }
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

    // Fill remaining shifts from physically delivered commuters.
    if (need > 0 && deliveredPool > 0) {
      const fromDelivered = Math.min(need, deliveredPool);
      need -= fromDelivered;
      staffed += fromDelivered;
    }

    // Smooth shift decay of delivered commuters for the next monthly cycle.
    if (deliveredPool > 0) {
      const nextDelivered = Math.floor(deliveredPool * COMMUTER_RETENTION);
      w.building.deliveredWorkers = nextDelivered;
      if (nextDelivered > 0) deliveredByBuilding[w.id] = nextDelivered;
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

  const date = state.date || {};
  state.workforce = {
    year: date.year ?? null,
    month: date.month ?? null,
    totalWorkers,
    totalJobs,
    employed,
    unemployed: Math.max(0, totalWorkers - employed),
    byBuilding,
    deliveredByBuilding,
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

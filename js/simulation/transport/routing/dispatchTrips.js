/**
 * Wave 18 Track 18-1 — Physical Dispatch Fleet Engine (CO & DO trucks on real road paths).
 * Pure deterministic simulation module — ZERO DOM, ZERO Math.random, ZERO circular imports.
 *
 * State lives lazily in `state.dispatchTrips = { nextTripId: 1, trips: [] }` and is only created
 * when a trip is spawned, keeping Classic Mode and inactive saves byte-identical.
 */
import {
  CO_DISPATCH_VEHICLES,
  CONSTRUCTION_VEHICLES,
  ROBOTIC_CONSTRUCTION_VEHICLES,
} from '../../../config/city/constructionVehicles.js';
import { roadType, roadTypeOf } from '../../../config/transport/roadTypes.js';
import { DIRS, OPPOSITE, dirBetween } from '../../core/constants.js';
import { getTile, inBounds } from '../../world/map.js';
import { getSetting } from '../../core/settings.js';
import { creditSite, creditSiteLabor } from '../../city/constructionSites.js';
import { canStoreResource, freeStorageRoom } from '../../industry/storage.js';
import { tileSnowDensity } from '../../world/climate.js';
import { getCityEventMultipliers } from '../../city/cityEvents.js';

/** Default road-BFS step limit when not specified by caller. */
export const DEFAULT_MAX_ROAD_STEPS = 96;

/** Default dwell ticks spent loading at source or unloading at target. */
export const DEFAULT_DWELL_TICKS = 2;

/** Base road speed (km/h) corresponding to 1.0x tile-speed multiplier. */
const BASE_ROAD_SPEED_KMH = 50;

/** Round to 3 decimal places to prevent floating-point drift. */
function round3(x) {
  return Math.round(x * 1000) / 1000;
}

/** Resolve vehicle specification across CO dispatch, classic construction, and robotic catalogs. */
function resolveVehicleSpec(vehicleType) {
  if (!vehicleType) return null;
  return (
    CO_DISPATCH_VEHICLES[vehicleType] ||
    CONSTRUCTION_VEHICLES[vehicleType] ||
    ROBOTIC_CONSTRUCTION_VEHICLES[vehicleType] ||
    null
  );
}

/**
 * True when the physical dispatch fleet engine is active for this game state.
 * Requires both `physicalDispatch` and `republicMode` to be enabled.
 *
 * @param {object} state
 * @returns {boolean}
 */
export function physicalDispatchEnabled(state) {
  return !!state && getSetting(state, 'physicalDispatch') === true && getSetting(state, 'republicMode') === true;
}

/** Extract footprint tile coordinates from a building record or bare `{ x, y }` position. */
function footprintTilesOf(buildingOrPos) {
  if (!buildingOrPos || typeof buildingOrPos !== 'object') return [];
  if (Array.isArray(buildingOrPos.tiles) && buildingOrPos.tiles.length > 0) {
    const out = [];
    for (let i = 0; i < buildingOrPos.tiles.length; i++) {
      const t = buildingOrPos.tiles[i];
      if (t && Number.isInteger(t.x) && Number.isInteger(t.y)) {
        out.push({ x: t.x, y: t.y });
      }
    }
    if (out.length > 0) return out;
  }
  const ox = typeof buildingOrPos.originX === 'number'
    ? Math.trunc(buildingOrPos.originX)
    : (typeof buildingOrPos.x === 'number' ? Math.trunc(buildingOrPos.x) : null);
  const oy = typeof buildingOrPos.originY === 'number'
    ? Math.trunc(buildingOrPos.originY)
    : (typeof buildingOrPos.y === 'number' ? Math.trunc(buildingOrPos.y) : null);
  if (ox === null || oy === null) return [];
  const w = Number.isInteger(buildingOrPos.w) && buildingOrPos.w > 0 ? buildingOrPos.w : 1;
  const h = Number.isInteger(buildingOrPos.h) && buildingOrPos.h > 0 ? buildingOrPos.h : 1;
  const tiles = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      tiles.push({ x: ox + dx, y: oy + dy });
    }
  }
  return tiles;
}

/**
 * Collect unique road tiles ON or orthogonally ADJACENT to `buildingOrPos`, sorted deterministically
 * by tile index (`y * map.width + x`).
 */
function roadAnchorTiles(map, buildingOrPos) {
  if (!map || !Array.isArray(map.tiles)) return [];
  const fp = footprintTilesOf(buildingOrPos);
  if (fp.length === 0) return [];
  const seen = new Set();
  const anchors = [];
  const addIfRoad = (x, y) => {
    if (!inBounds(map, x, y)) return;
    const key = y * map.width + x;
    if (seen.has(key)) return;
    const t = getTile(map, x, y);
    if (t && t.road) {
      seen.add(key);
      anchors.push({ x, y, key });
    }
  };
  for (let i = 0; i < fp.length; i++) {
    const { x, y } = fp[i];
    addIfRoad(x, y);
    for (let di = 0; di < DIRS.length; di++) {
      addIfRoad(x + DIRS[di].dx, y + DIRS[di].dy);
    }
  }
  anchors.sort((a, b) => a.key - b.key);
  return anchors;
}

/**
 * Deterministic shortest 4-connected road tile path `[{ x, y }, ...]` between two buildings or positions,
 * or `null` if unreachable within `maxSteps` road steps.
 * Uses strict road bitmask connectivity: `(t.road & d.bit) && (nt.road & OPPOSITE[d.bit])`.
 *
 * @param {object} map game map (`{ width, height, tiles }`)
 * @param {object} fromBuildingOrPos origin building record or `{ x, y }`
 * @param {object} toBuildingOrPos destination building record or `{ x, y }`
 * @param {number} [maxSteps=96] maximum road edges to traverse
 * @returns {{x:number, y:number}[]|null}
 */
export function findRoadPath(map, fromBuildingOrPos, toBuildingOrPos, maxSteps = DEFAULT_MAX_ROAD_STEPS) {
  if (!map || !Array.isArray(map.tiles) || !fromBuildingOrPos || !toBuildingOrPos) return null;
  const limit = Number.isFinite(maxSteps) && maxSteps >= 0 ? Math.trunc(maxSteps) : DEFAULT_MAX_ROAD_STEPS;

  const starts = roadAnchorTiles(map, fromBuildingOrPos);
  if (starts.length === 0) return null;
  const goals = roadAnchorTiles(map, toBuildingOrPos);
  if (goals.length === 0) return null;

  const goalSet = new Set();
  for (let i = 0; i < goals.length; i++) goalSet.add(goals[i].key);

  for (let i = 0; i < starts.length; i++) {
    if (goalSet.has(starts[i].key)) {
      return [{ x: starts[i].x, y: starts[i].y }];
    }
  }

  const dist = new Map();
  const parent = new Map();
  const queue = [];
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    dist.set(s.key, 0);
    parent.set(s.key, -1);
    queue.push(s);
  }

  const width = map.width;
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const curDist = dist.get(cur.key);
    if (curDist >= limit) continue;

    const tile = getTile(map, cur.x, cur.y);
    if (!tile || !tile.road) continue;

    for (let di = 0; di < DIRS.length; di++) {
      const d = DIRS[di];
      if (!(tile.road & d.bit)) continue;
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      if (!inBounds(map, nx, ny)) continue;
      const nt = getTile(map, nx, ny);
      if (!nt || !nt.road || !(nt.road & OPPOSITE[d.bit])) continue;
      const nKey = ny * width + nx;
      if (dist.has(nKey)) continue;

      dist.set(nKey, curDist + 1);
      parent.set(nKey, cur.key);

      if (goalSet.has(nKey)) {
        const rev = [];
        let k = nKey;
        while (k !== -1 && k !== undefined) {
          rev.push({ x: k % width, y: Math.floor(k / width) });
          k = parent.get(k);
        }
        rev.reverse();
        return rev;
      }

      queue.push({ x: nx, y: ny, key: nKey });
    }
  }

  return null;
}

/** Normalize a `{ kind, id, x, y, w?, h? }` endpoint descriptor for plain JSON storage. */
function normalizeEndpoint(ep, defaultKind = 'building') {
  if (!ep || typeof ep !== 'object') return null;
  const x = typeof ep.originX === 'number'
    ? Math.trunc(ep.originX)
    : (typeof ep.x === 'number' ? Math.trunc(ep.x) : null);
  const y = typeof ep.originY === 'number'
    ? Math.trunc(ep.originY)
    : (typeof ep.y === 'number' ? Math.trunc(ep.y) : null);
  if (x === null || y === null) return null;
  const out = {
    kind: typeof ep.kind === 'string' ? ep.kind : defaultKind,
    id: ep.id ?? null,
    x,
    y,
  };
  if (Number.isInteger(ep.w) && ep.w > 1) out.w = ep.w;
  if (Number.isInteger(ep.h) && ep.h > 1) out.h = ep.h;
  return out;
}

/** Normalize an office position descriptor `{ x, y, w?, h? }`. */
function normalizePos(pos) {
  if (!pos || typeof pos !== 'object') return null;
  const x = typeof pos.originX === 'number'
    ? Math.trunc(pos.originX)
    : (typeof pos.x === 'number' ? Math.trunc(pos.x) : null);
  const y = typeof pos.originY === 'number'
    ? Math.trunc(pos.originY)
    : (typeof pos.y === 'number' ? Math.trunc(pos.y) : null);
  if (x === null || y === null) return null;
  const out = { x, y };
  if (Number.isInteger(pos.w) && pos.w > 1) out.w = pos.w;
  if (Number.isInteger(pos.h) && pos.h > 1) out.h = pos.h;
  return out;
}

/** Lazily ensure `state.dispatchTrips` exists. */
function ensureDispatchStore(state) {
  if (!state.dispatchTrips || typeof state.dispatchTrips !== 'object' || Array.isArray(state.dispatchTrips)) {
    state.dispatchTrips = { nextTripId: 1, trips: [] };
  }
  if (!Array.isArray(state.dispatchTrips.trips)) state.dispatchTrips.trips = [];
  if (typeof state.dispatchTrips.nextTripId !== 'number' || !Number.isFinite(state.dispatchTrips.nextTripId)) {
    state.dispatchTrips.nextTripId = 1;
  }
  return state.dispatchTrips;
}

/** Find a city building by numeric or string id. */
function findCityBuilding(state, id) {
  const list = state && Array.isArray(state.cityBuildings) ? state.cityBuildings : null;
  if (!list || id == null) return null;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b && b.id === id) return b;
  }
  return null;
}

/** Find a Construction Office by id on `state.construction.offices`. */
function findConstructionOffice(state, officeId) {
  const offices = state && state.construction && Array.isArray(state.construction.offices)
    ? state.construction.offices
    : null;
  if (!offices || officeId == null) return null;
  for (let i = 0; i < offices.length; i++) {
    const o = offices[i];
    if (o && o.id === officeId) return o;
  }
  return null;
}

/** Mark or free a CO office vehicle's status directly on `state.construction.offices`. */
function setCoVehicleStatus(state, officeId, officeVehicleId, status, assignedSiteId = null) {
  if (officeId == null || officeVehicleId == null) return;
  const office = findConstructionOffice(state, officeId);
  if (!office || !Array.isArray(office.vehicles)) return;
  for (let i = 0; i < office.vehicles.length; i++) {
    const v = office.vehicles[i];
    if (v && v.id === officeVehicleId) {
      v.status = status;
      v.assignedSiteId = status === 'idle' ? null : assignedSiteId;
      return;
    }
  }
}

/** Add up to `qty` units of `resId` into a city building's storage, respecting storage class & cap. */
function addToBuildingStorage(state, building, resId, qty) {
  if (!building || !resId || !(qty > 0)) return 0;
  if (!canStoreResource(building, resId, state)) return 0;
  const room = freeStorageRoom(building, resId, state);
  if (!(room > 0)) return 0;
  const add = round3(Math.min(room, qty));
  if (!(add > 0)) return 0;
  if (!building.storage || typeof building.storage !== 'object') building.storage = {};
  const prev = typeof building.storage[resId] === 'number' && building.storage[resId] > 0
    ? building.storage[resId]
    : 0;
  building.storage[resId] = round3(prev + add);
  return add;
}

/** Remove up to `qty` units of `resId` from a city building's storage. */
function takeFromBuildingStorage(building, resId, qty) {
  if (!building || !building.storage || !resId || !(qty > 0)) return 0;
  const prev = typeof building.storage[resId] === 'number' && building.storage[resId] > 0
    ? building.storage[resId]
    : 0;
  const take = round3(Math.min(prev, qty));
  if (take > 0) building.storage[resId] = round3(Math.max(0, prev - take));
  return take;
}

/** Refund any leftover cargo on a trip back to its source building or CO office stock. */
function refundTripCargo(state, trip) {
  if (!trip || !trip.resId || !(trip.loadedQty > 0)) return 0;
  const leftover = trip.loadedQty;
  let refunded = 0;
  if (trip.source && trip.source.kind === 'building' && trip.source.id != null) {
    const srcBuilding = findCityBuilding(state, trip.source.id);
    if (srcBuilding) {
      refunded = addToBuildingStorage(state, srcBuilding, trip.resId, leftover);
    }
  } else if (trip.domain === 'co' && trip.officeId != null) {
    const office = findConstructionOffice(state, trip.officeId);
    if (office) {
      if (!office.materialStock || typeof office.materialStock !== 'object') office.materialStock = {};
      office.materialStock[trip.resId] = round3((office.materialStock[trip.resId] || 0) + leftover);
      refunded = leftover;
    }
  }
  trip.loadedQty = 0;
  return refunded;
}

/**
 * Spawn a physical dispatch trip for a Construction Office (`'co'`) or Distribution Office (`'do'`).
 * Lazily initializes `state.dispatchTrips` only when a valid road path exists.
 *
 * @param {object} state game state
 * @param {object} spec trip specification
 * @returns {{ok:boolean, trip:object|null, error:string|null}}
 */
export function spawnDispatchTrip(state, spec) {
  if (!state || !state.map || !spec || typeof spec !== 'object') {
    return { ok: false, trip: null, error: 'Invalid dispatch trip specification' };
  }

  const officePos = normalizePos(spec.officePos || spec.office);
  const target = normalizeEndpoint(spec.target, 'site');
  const source = spec.source ? normalizeEndpoint(spec.source, 'building') : null;
  if (!officePos || !target) {
    return { ok: false, trip: null, error: 'Missing officePos or target' };
  }

  const maxSteps = Number.isFinite(spec.maxSteps) ? spec.maxSteps : DEFAULT_MAX_ROAD_STEPS;
  const needsSourceLeg = Boolean(
    source &&
    source.kind !== 'office' &&
    spec.alreadyLoaded !== true &&
    spec.phase !== 'to_target'
  );

  let initialPath = null;
  let initialPhase = 'to_target';

  if (needsSourceLeg) {
    const leg1 = findRoadPath(state.map, officePos, source, maxSteps);
    if (!leg1) {
      return { ok: false, trip: null, error: 'No road path from office to source' };
    }
    const leg2 = findRoadPath(state.map, source, target, maxSteps);
    if (!leg2) {
      return { ok: false, trip: null, error: 'No road path from source to target' };
    }
    initialPath = leg1;
    initialPhase = 'to_source';
  } else {
    const leg = findRoadPath(state.map, officePos, target, maxSteps);
    if (!leg) {
      return { ok: false, trip: null, error: 'No road path from office to target' };
    }
    initialPath = leg;
    initialPhase = 'to_target';
  }

  const domain = spec.domain === 'do' ? 'do' : 'co';
  const vehicleType = typeof spec.vehicleType === 'string' && spec.vehicleType.length > 0
    ? spec.vehicleType
    : 'dumper';
  const vehSpec = resolveVehicleSpec(vehicleType);
  const role = typeof spec.role === 'string' && spec.role.length > 0
    ? spec.role
    : (vehSpec && vehSpec.role ? vehSpec.role : 'cargo');
  const qty = Math.max(0, Number(spec.qty) || 0);
  const loadedQty = Number.isFinite(spec.loadedQty)
    ? Math.max(0, spec.loadedQty)
    : (initialPhase === 'to_target' ? qty : 0);
  const workers = Math.max(0, Math.trunc(Number(spec.workers) || 0));
  const speed = Number.isFinite(spec.speed) && spec.speed > 0
    ? spec.speed
    : (vehSpec && vehSpec.speed > 0 ? vehSpec.speed : 0.08);
  const startNode = initialPath[0];
  const initDir = initialPath.length >= 2
    ? (dirBetween(initialPath[0].x, initialPath[0].y, initialPath[1].x, initialPath[1].y) || 2)
    : 2;

  const store = ensureDispatchStore(state);
  const trip = {
    id: store.nextTripId++,
    domain,
    ownerId: spec.ownerId ?? null,
    officeId: spec.officeId ?? null,
    officeVehicleId: spec.officeVehicleId ?? null,
    vehicleType,
    role,
    phase: initialPhase,
    officePos,
    source,
    target,
    resId: spec.resId ?? null,
    qty: round3(qty),
    loadedQty: round3(loadedQty),
    workers,
    path: initialPath,
    pathIndex: 0,
    progress: 0,
    x: startNode.x,
    y: startNode.y,
    dir: initDir,
    speed,
    dwellTicks: 0,
    fuelBurned: 0,
  };

  if (Number.isFinite(spec.machineryEfficiency) && spec.machineryEfficiency >= 0) {
    trip.machineryEfficiency = spec.machineryEfficiency;
  }
  if (Number.isFinite(spec.workUnits) && spec.workUnits > 0) {
    trip.workUnits = spec.workUnits;
  }

  store.trips.push(trip);
  if (domain === 'co' && trip.officeId != null && trip.officeVehicleId != null) {
    setCoVehicleStatus(state, trip.officeId, trip.officeVehicleId, 'dispatched', target.id);
  }

  return { ok: true, trip, error: null };
}

/**
 * Return all active trips belonging to an office (`domain`: `'co'|'do'` or null for any).
 *
 * @param {object} state
 * @param {'co'|'do'|null} domain
 * @param {number|string} officeId
 * @returns {object[]}
 */
export function activeTripsForOffice(state, domain, officeId) {
  const trips = state && state.dispatchTrips && Array.isArray(state.dispatchTrips.trips)
    ? state.dispatchTrips.trips
    : null;
  if (!trips || trips.length === 0) return [];
  const out = [];
  for (let i = 0; i < trips.length; i++) {
    const t = trips[i];
    if (!t) continue;
    if (domain != null && t.domain !== domain) continue;
    if (officeId != null && t.officeId !== officeId) continue;
    out.push(t);
  }
  return out;
}

/**
 * Total planned or loaded quantity of `resId` currently en route to `(targetKind, targetId)`.
 * Excludes trips already in `'returning'` phase.
 *
 * @param {object} state
 * @param {string|null} targetKind
 * @param {number|string} targetId
 * @param {string|null} resId
 * @returns {number}
 */
export function inFlightQtyForTarget(state, targetKind, targetId, resId) {
  const trips = state && state.dispatchTrips && Array.isArray(state.dispatchTrips.trips)
    ? state.dispatchTrips.trips
    : null;
  if (!trips || trips.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < trips.length; i++) {
    const t = trips[i];
    if (!t || t.phase === 'returning' || !t.target) continue;
    if (targetKind != null && t.target.kind !== targetKind) continue;
    if (targetId != null && t.target.id !== targetId) continue;
    if (resId != null && t.resId !== resId) continue;
    const amount = (t.phase === 'to_source' || t.phase === 'loading')
      ? Math.max(t.qty || 0, t.loadedQty || 0)
      : (t.loadedQty > 0 ? t.loadedQty : (t.qty || 0));
    total += amount;
  }
  return round3(total);
}

/** Compute effective tile speed (tiles/tick) on `tile`, accounting for road tier, snow, and city events. */
function effectiveStepSpeed(state, trip, tile) {
  const base = Number.isFinite(trip.speed) && trip.speed > 0 ? trip.speed : 0.08;
  const rtId = roadTypeOf(tile);
  const rt = rtId ? roadType(rtId) : null;
  const tierMul = rt && Number.isFinite(rt.speed) ? (rt.speed / BASE_ROAD_SPEED_KMH) : 1.0;

  const snow = tile ? tileSnowDensity(state, tile.height || 0) : -1;
  const snowMul = snow >= 0 ? Math.max(0.6, 1 - (snow + 1) * 0.08) : 1.0;

  const eventMul = getCityEventMultipliers(state).roadSpeedMul || 1.0;
  return Math.max(0.01, base * tierMul * snowMul * eventMul);
}

/** Verify that current tile and (if present) the next road edge in `trip.path` are still intact. */
function isPathStepIntact(map, path, index) {
  if (!Array.isArray(path) || path.length === 0 || index < 0 || index >= path.length) return false;
  const cur = path[index];
  if (!cur || !inBounds(map, cur.x, cur.y)) return false;
  const curTile = getTile(map, cur.x, cur.y);
  if (!curTile || !curTile.road) return false;
  if (index >= path.length - 1) return true;
  const next = path[index + 1];
  if (!next || !inBounds(map, next.x, next.y)) return false;
  const nextTile = getTile(map, next.x, next.y);
  if (!nextTile || !nextTile.road) return false;
  const bit = dirBetween(cur.x, cur.y, next.x, next.y);
  if (!bit) return false;
  return Boolean((curTile.road & bit) && (nextTile.road & OPPOSITE[bit]));
}

/** Credit a trip's cargo and/or crew/machinery to its physical destination upon arrival. */
function deliverOnArrival(state, trip, summary) {
  const target = trip.target;
  if (!target) return;
  const vehSpec = resolveVehicleSpec(trip.vehicleType);

  if (target.kind === 'site') {
    const b = findCityBuilding(state, target.id);
    if (!b || !b.site || b.stage >= 3) return;
    if (trip.resId && trip.loadedQty > 0) {
      const got = creditSite(state, b, trip.resId, trip.loadedQty);
      if (got > 0) {
        trip.loadedQty = round3(Math.max(0, trip.loadedQty - got));
        summary.deliveredQty = round3(summary.deliveredQty + got);
      }
    }
    const deliversLabor =
      trip.workers > 0 ||
      (Number.isFinite(trip.workUnits) && trip.workUnits > 0) ||
      trip.role === 'workers' ||
      trip.role === 'machinery';
    if (deliversLabor) {
      const eff = Number.isFinite(trip.machineryEfficiency)
        ? trip.machineryEfficiency
        : (vehSpec && Number.isFinite(vehSpec.efficiency) ? vehSpec.efficiency : 0.4);
      const workUnits = Number.isFinite(trip.workUnits) && trip.workUnits > 0
        ? trip.workUnits
        : round3(Math.max(1, (trip.workers || 0) * 0.25 + eff * 2));
      const credited = creditSiteLabor(state, b, workUnits, eff);
      if (credited > 0) {
        summary.deliveredLabor = round3(summary.deliveredLabor + credited);
      }
    }
    return;
  }

  if (target.kind === 'infra_job') {
    const jobs = state && state.construction && Array.isArray(state.construction.jobs)
      ? state.construction.jobs
      : null;
    if (!jobs || !trip.resId || !(trip.loadedQty > 0)) return;
    let job = null;
    for (let i = 0; i < jobs.length; i++) {
      if (jobs[i] && jobs[i].id === target.id) {
        job = jobs[i];
        break;
      }
    }
    if (!job || job.status === 'done' || !job.materials || !job.materials.required) return;
    const need = job.materials.required[trip.resId] || 0;
    if (!(need > 0)) return;
    if (!job.materials.delivered || typeof job.materials.delivered !== 'object') {
      job.materials.delivered = {};
    }
    const have = job.materials.delivered[trip.resId] || 0;
    const remaining = Math.max(0, need - have);
    if (!(remaining > 0)) return;
    const take = round3(Math.min(remaining, trip.loadedQty));
    if (take > 0) {
      job.materials.delivered[trip.resId] = round3(have + take);
      trip.loadedQty = round3(Math.max(0, trip.loadedQty - take));
      summary.deliveredQty = round3(summary.deliveredQty + take);
    }
    return;
  }

  // Generic building / warehouse / shop / depot storage target
  if (trip.resId && trip.loadedQty > 0 && target.id != null) {
    const b = findCityBuilding(state, target.id);
    if (!b) return;
    const added = addToBuildingStorage(state, b, trip.resId, trip.loadedQty);
    if (added > 0) {
      trip.loadedQty = round3(Math.max(0, trip.loadedQty - added));
      summary.deliveredQty = round3(summary.deliveredQty + added);
    }
  }
}

/** Finalize a trip (refund leftover cargo and free CO vehicle). */
function finishTrip(state, trip) {
  refundTripCargo(state, trip);
  if (trip.domain === 'co' && trip.officeId != null && trip.officeVehicleId != null) {
    setCoVehicleStatus(state, trip.officeId, trip.officeVehicleId, 'idle', null);
  }
}

/** Resolve the destination endpoint object for a trip's current movement phase. */
function legDestinationOf(trip) {
  if (trip.phase === 'to_source') return trip.source;
  if (trip.phase === 'to_target') return trip.target;
  if (trip.phase === 'returning') return trip.officePos;
  return null;
}

/**
 * Advance all active physical dispatch trips by one simulation tick.
 * O(1) early return when `state.dispatchTrips?.trips` is absent or empty.
 *
 * @param {object} state game state
 * @returns {{active:number, completed:number, aborted:number, deliveredQty:number, deliveredLabor:number}}
 */
export function tickDispatchTrips(state) {
  const summary = { active: 0, completed: 0, aborted: 0, deliveredQty: 0, deliveredLabor: 0 };
  if (!state || !state.dispatchTrips || !Array.isArray(state.dispatchTrips.trips) || state.dispatchTrips.trips.length === 0) {
    return summary;
  }

  const trips = state.dispatchTrips.trips;
  const map = state.map;

  // Keep deterministic ascending id order.
  trips.sort((a, b) => ((a && a.id) || 0) - ((b && b.id) || 0));

  const remaining = [];
  for (let i = 0; i < trips.length; i++) {
    const trip = trips[i];
    if (!trip || !map) continue;

    // 1. Dwell phases: loading at source or unloading at target.
    if (trip.phase === 'loading') {
      if (trip.dwellTicks > 0) {
        trip.dwellTicks--;
        remaining.push(trip);
        continue;
      }
      // Pull cargo from source building storage if not already loaded.
      if (trip.resId && trip.qty > 0 && !(trip.loadedQty > 0)) {
        if (trip.source && trip.source.kind === 'building' && trip.source.id != null) {
          const srcBuilding = findCityBuilding(state, trip.source.id);
          if (srcBuilding) {
            trip.loadedQty = takeFromBuildingStorage(srcBuilding, trip.resId, trip.qty);
          }
        }
      }

      const curPos = { x: Math.round(trip.x), y: Math.round(trip.y) };
      const hasPayload = !(trip.resId && trip.qty > 0) || trip.loadedQty > 0;
      const toTargetPath = hasPayload ? findRoadPath(map, curPos, trip.target) : null;
      if (toTargetPath) {
        trip.phase = 'to_target';
        trip.path = toTargetPath;
        trip.pathIndex = 0;
        trip.progress = 0;
        trip.x = toTargetPath[0].x;
        trip.y = toTargetPath[0].y;
        if (toTargetPath.length >= 2) {
          const d = dirBetween(toTargetPath[0].x, toTargetPath[0].y, toTargetPath[1].x, toTargetPath[1].y);
          if (d) trip.dir = d;
        }
        remaining.push(trip);
      } else {
        const retPath = findRoadPath(map, curPos, trip.officePos);
        if (retPath) {
          trip.phase = 'returning';
          trip.path = retPath;
          trip.pathIndex = 0;
          trip.progress = 0;
          remaining.push(trip);
        } else {
          finishTrip(state, trip);
          summary.aborted++;
        }
      }
      continue;
    }

    if (trip.phase === 'unloading') {
      if (trip.dwellTicks > 0) {
        trip.dwellTicks--;
        remaining.push(trip);
        continue;
      }
      deliverOnArrival(state, trip, summary);
      const curPos = { x: Math.round(trip.x), y: Math.round(trip.y) };
      const retPath = findRoadPath(map, curPos, trip.officePos);
      if (retPath) {
        trip.phase = 'returning';
        trip.path = retPath;
        trip.pathIndex = 0;
        trip.progress = 0;
        trip.x = retPath[0].x;
        trip.y = retPath[0].y;
        if (retPath.length >= 2) {
          const d = dirBetween(retPath[0].x, retPath[0].y, retPath[1].x, retPath[1].y);
          if (d) trip.dir = d;
        }
        remaining.push(trip);
      } else {
        finishTrip(state, trip);
        summary.completed++;
      }
      continue;
    }

    // 2. Movement phases: to_source, to_target, returning.
    if (!isPathStepIntact(map, trip.path, trip.pathIndex)) {
      const dest = legDestinationOf(trip);
      const curPos = { x: Math.round(trip.x), y: Math.round(trip.y) };
      const reroute = dest ? findRoadPath(map, curPos, dest) : null;
      if (reroute) {
        trip.path = reroute;
        trip.pathIndex = 0;
        trip.progress = 0;
      } else {
        finishTrip(state, trip);
        summary.aborted++;
        continue;
      }
    }

    const curNode = trip.path[trip.pathIndex];
    const curTile = getTile(map, curNode.x, curNode.y);
    const vehSpec = resolveVehicleSpec(trip.vehicleType);
    const fuelPerTile = vehSpec && Number.isFinite(vehSpec.fuelPerTile) ? vehSpec.fuelPerTile : 0.08;
    const step = effectiveStepSpeed(state, trip, curTile);

    trip.progress = round3((trip.progress || 0) + step);
    trip.fuelBurned = round3((trip.fuelBurned || 0) + step * fuelPerTile);

    let abortedMidStep = false;
    while (trip.progress >= 1 && trip.pathIndex < trip.path.length - 1) {
      trip.progress = round3(trip.progress - 1);
      trip.pathIndex++;
      if (!isPathStepIntact(map, trip.path, trip.pathIndex)) {
        const dest = legDestinationOf(trip);
        const node = trip.path[trip.pathIndex] || curNode;
        const reroute = dest ? findRoadPath(map, node, dest) : null;
        if (reroute) {
          trip.path = reroute;
          trip.pathIndex = 0;
          trip.progress = 0;
        } else {
          finishTrip(state, trip);
          summary.aborted++;
          abortedMidStep = true;
        }
        break;
      }
    }
    if (abortedMidStep) continue;

    if (trip.pathIndex < trip.path.length - 1) {
      const a = trip.path[trip.pathIndex];
      const b = trip.path[trip.pathIndex + 1];
      trip.x = round3(a.x + (b.x - a.x) * trip.progress);
      trip.y = round3(a.y + (b.y - a.y) * trip.progress);
      const d = dirBetween(a.x, a.y, b.x, b.y);
      if (d) trip.dir = d;
      remaining.push(trip);
      continue;
    }

    // Reached end of current path leg.
    const last = trip.path[trip.path.length - 1];
    trip.x = last.x;
    trip.y = last.y;
    trip.progress = 0;

    if (trip.phase === 'to_source') {
      trip.phase = 'loading';
      trip.dwellTicks = DEFAULT_DWELL_TICKS;
      remaining.push(trip);
    } else if (trip.phase === 'to_target') {
      trip.phase = 'unloading';
      trip.dwellTicks = DEFAULT_DWELL_TICKS;
      remaining.push(trip);
    } else {
      // Finished returning to office.
      finishTrip(state, trip);
      summary.completed++;
    }
  }

  state.dispatchTrips.trips = remaining;
  summary.active = remaining.length;
  return summary;
}

/**
 * Return read-only render descriptors for all active physical dispatch trips, ordered by ascending id.
 *
 * @param {object} state
 * @returns {object[]}
 */
export function getDispatchTripRenderSegments(state) {
  const trips = state && state.dispatchTrips && Array.isArray(state.dispatchTrips.trips)
    ? state.dispatchTrips.trips
    : null;
  if (!trips || trips.length === 0) return [];

  const out = [];
  for (let i = 0; i < trips.length; i++) {
    const t = trips[i];
    if (!t) continue;
    const spec = resolveVehicleSpec(t.vehicleType);
    out.push({
      id: t.id,
      domain: t.domain,
      officeId: t.officeId,
      vehicleType: t.vehicleType,
      role: t.role,
      phase: t.phase,
      x: t.x,
      y: t.y,
      dir: t.dir,
      resId: t.resId,
      loadedQty: t.loadedQty,
      qty: t.qty,
      workers: t.workers,
      body: spec && spec.body ? spec.body : '#f59e0b',
      accent: spec && spec.accent ? spec.accent : '#334155',
      anim: spec && spec.anim ? spec.anim : 'hauling',
    });
  }
  out.sort((a, b) => (a.id || 0) - (b.id || 0));
  return out;
}

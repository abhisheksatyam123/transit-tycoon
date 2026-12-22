/**
 * Wave 18 Track 18-3 — Technical Services Office & Dispatched Municipal Fleets.
 * Pure deterministic simulation module — ZERO DOM, ZERO Math.random, ZERO circular imports.
 *
 * Strictly gated on `getSetting(state, 'republicMode') === true`. In Classic Mode every entry
 * point is an inert no-op and `state.technicalServices` is never allocated.
 *
 * Dispatched fleet roles (routed over the road graph via `findPath` and advanced tile-by-tile):
 *  - `snowplow`: patrols snowy road tiles within `TECH_SERVICE_RADIUS` (20) and sets
 *    `tile.snowClearedUntil = state.tick + 3 * TICKS_PER_DAY` (simulation/transport/vehicles/movement.js skips snow penalty).
 *  - `garbage`: routes `office -> highest-waste building -> nearest recycling_plant/recycling_center -> office`,
 *    collecting up to `25` waste units and crediting `state.technicalServices.collectedWasteCycle`.
 *  - `firetruck`: dispatches from `fire_station` or `technical_services_office` to buildings with
 *    `b.onFire === true`, extinguishing `b.onFire = false` on arrival and preventing `b.damaged = true`.
 *  - `water_tanker` / `sewage_tanker`: delivers emergency water to unpiped dry buildings
 *    (`tankerWaterUntil[b.id] = state.tick + 5 * TICKS_PER_DAY`) or services untreated sewage.
 */
import { DIRS, TICKS_PER_DAY, dirBetween } from '../../core/constants.js';
import { getSetting } from '../../core/settings.js';
import { findPath } from '../../transport/routing/pathfinder.js';
import { getTile, inBounds } from '../../world/map.js';
import { manhattan } from '../../core/state.js';
import { isArctic, snowLineOf } from '../../world/climate.js';
import { workforceEnabled, staffingRatio } from '../../industry/workforce.js';
import {
  FIRE_STATION_ID,
  SERVICE_BUILDING_BY_ID,
  TECHNICAL_SERVICES_OFFICE_ID,
} from '../../../config/city/serviceBuildings.js';
import { CITY_BUILDING_BY_ID } from '../../../config/city/cityBuildings.js';
import { tickActiveFires } from '../publicServices.js';

/** Default Manhattan service radius (tiles) for Technical Services Offices and fire dispatch. */
export const TECH_SERVICE_RADIUS = 20;

/** Duration (ticks) a snowplow keeps a cleared road tile snow-free (3 days). */
export const SNOW_CLEAR_TICKS = 3 * TICKS_PER_DAY;

/** Maximum municipal waste units collected per garbage truck trip. */
export const GARBAGE_TRUCK_CAPACITY = 25;

/** Duration (ticks) an emergency water/sewage tanker delivery keeps an unpiped building supplied (5 days). */
export const TANKER_WATER_TICKS = 5 * TICKS_PER_DAY;

/** Default fleet slots for a Technical Services Office when spec omits `fleetSlots`. */
export const DEFAULT_FLEET_SLOTS = 6;

/** Default fleet slots for a Fire Station dispatching firetrucks. */
export const FIRE_STATION_FLEET_SLOTS = 2;

/** Dispatch cadence in ticks for routine snow/garbage/tanker scans. */
const DISPATCH_INTERVAL_TICKS = 8;

/** Movement speed (tiles/tick) for routine service trucks vs emergency firetrucks. */
const DEFAULT_SERVICE_SPEED = 0.09;
const FIRETRUCK_SPEED = 0.14;

/** Work dwell ticks when collecting waste at a building. */
const GARBAGE_WORK_TICKS = 4;

function round3(x) {
  return Math.round(x * 1000) / 1000;
}

/** True only when Republic Mode is active (Classic Mode stays 100% inert). */
export function technicalServicesEnabled(state) {
  return !!state && getSetting(state, 'republicMode') === true;
}

/** Lazily initialize `state.technicalServices` (only when Republic Mode is active). */
function ensureTechnicalServices(state) {
  if (!technicalServicesEnabled(state)) return null;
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
  if (!Number.isFinite(ts.nextTripId) || ts.nextTripId < 1) ts.nextTripId = 1;
  if (!Array.isArray(ts.trips)) ts.trips = [];
  if (!ts.wasteByBuilding || typeof ts.wasteByBuilding !== 'object') ts.wasteByBuilding = {};
  if (!Number.isFinite(ts.collectedWasteCycle)) ts.collectedWasteCycle = 0;
  if (!ts.tankerWaterUntil || typeof ts.tankerWaterUntil !== 'object') ts.tankerWaterUntil = {};
  if (!ts.tankerSewageUntil || typeof ts.tankerSewageUntil !== 'object') ts.tankerSewageUntil = {};
  if (!Number.isFinite(ts.lastDispatchTick)) ts.lastDispatchTick = -1;
  return ts;
}

function originOf(building) {
  if (!building) return null;
  const x = typeof building.originX === 'number' ? building.originX : (typeof building.x === 'number' ? building.x : null);
  const y = typeof building.originY === 'number' ? building.originY : (typeof building.y === 'number' ? building.y : null);
  return x === null || y === null ? null : { x, y };
}

function specOf(building) {
  if (!building || !building.buildingId) return null;
  return SERVICE_BUILDING_BY_ID[building.buildingId] || CITY_BUILDING_BY_ID[building.buildingId] || null;
}

function footprintTilesOf(building) {
  if (Array.isArray(building.tiles) && building.tiles.length > 0) return building.tiles;
  const o = originOf(building);
  if (!o) return [];
  const spec = specOf(building);
  const w = Number.isInteger(building.w) && building.w > 0 ? building.w : (spec && spec.w > 0 ? spec.w : 1);
  const h = Number.isInteger(building.h) && building.h > 0 ? building.h : (spec && spec.h > 0 ? spec.h : 1);
  const tiles = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      tiles.push({ x: o.x + dx, y: o.y + dy });
    }
  }
  return tiles;
}

/** Deterministic list of road tiles on or orthogonally adjacent to a building's footprint. */
function adjacentRoadTiles(map, building) {
  if (!map || !map.tiles || !building) return [];
  const fp = footprintTilesOf(building);
  const seen = new Set();
  const out = [];
  const pushIfRoad = (x, y) => {
    if (!inBounds(map, x, y)) return;
    const key = y * map.width + x;
    if (seen.has(key)) return;
    const t = getTile(map, x, y);
    if (!t || !(t.road > 0)) return;
    seen.add(key);
    out.push({ x, y });
  };
  for (let i = 0; i < fp.length; i++) {
    const { x, y } = fp[i];
    pushIfRoad(x, y);
    for (let di = 0; di < DIRS.length; di++) {
      pushIfRoad(x + DIRS[di].dx, y + DIRS[di].dy);
    }
  }
  out.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  return out;
}

/** Find a road path between two sets of road tiles (deterministic start order). */
function findRoadPathBetween(map, starts, goals) {
  if (!map || !starts.length || !goals.length) return null;
  for (let i = 0; i < starts.length; i++) {
    const path = findPath(map, starts[i], goals, 'road');
    if (path && path.length > 0) return path;
  }
  return null;
}

function isSnowyTile(state, tile) {
  if (!tile) return false;
  return tile.terrain === 'snow' || (isArctic(state) && (tile.height | 0) >= snowLineOf(state));
}

function isRecyclingSink(b) {
  return !!b && b.stage === 3 && (b.buildingId === 'recycling_plant' || b.buildingId === 'recycling_center');
}

function findBuildingById(state, id) {
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    if (buildings[i] && buildings[i].id === id) return buildings[i];
  }
  return null;
}

function officeRadiusOf(office) {
  const spec = specOf(office);
  if (office && Number.isFinite(office.serviceRadius) && office.serviceRadius > 0) return office.serviceRadius;
  if (spec && Number.isFinite(spec.serviceRadius) && spec.serviceRadius > 0) return spec.serviceRadius;
  return TECH_SERVICE_RADIUS;
}

function fleetSlotsOf(state, provider) {
  const spec = specOf(provider);
  const base = provider && Number.isFinite(provider.fleetSlots) && provider.fleetSlots > 0
    ? provider.fleetSlots
    : (spec && Number.isFinite(spec.fleetSlots) && spec.fleetSlots > 0
      ? spec.fleetSlots
      : (provider && provider.buildingId === FIRE_STATION_ID ? FIRE_STATION_FLEET_SLOTS : DEFAULT_FLEET_SLOTS));
  if (workforceEnabled(state) && state.workforce) {
    const ratio = typeof provider.staffingRatio === 'number'
      ? Math.max(0, Math.min(1, provider.staffingRatio))
      : Math.max(0, Math.min(1, staffingRatio(state, provider.id)));
    if (!(ratio > 0)) return 0;
    return Math.max(1, Math.round(base * ratio));
  }
  return base;
}

function activeTripsForOffice(ts, officeId) {
  let count = 0;
  for (let i = 0; i < ts.trips.length; i++) {
    if (ts.trips[i] && ts.trips[i].officeId === officeId) count++;
  }
  return count;
}

function hasActiveTrip(ts, role, targetBuildingId) {
  for (let i = 0; i < ts.trips.length; i++) {
    const tr = ts.trips[i];
    if (tr && tr.role === role && tr.targetBuildingId === targetBuildingId) return true;
  }
  return false;
}

function createTrip(ts, opts) {
  const path = opts.path;
  const start = path[0];
  const next = path.length > 1 ? path[1] : null;
  const trip = {
    id: ts.nextTripId++,
    officeId: opts.officeId,
    role: opts.role,
    phase: 'outbound',
    path,
    pathIndex: 0,
    progress: 0,
    x: start.x,
    y: start.y,
    dir: next ? dirBetween(start.x, start.y, next.x, next.y) : 0,
    speed: opts.speed || DEFAULT_SERVICE_SPEED,
    targetBuildingId: opts.targetBuildingId ?? null,
    sinkBuildingId: opts.sinkBuildingId ?? null,
    payload: 0,
    workTicksLeft: 0,
    ownerId: opts.ownerId ?? null,
  };
  ts.trips.push(trip);
  return trip;
}

/**
 * Dispatch a snowplow from `office` to clear snowy road tiles within `TECH_SERVICE_RADIUS`.
 * @returns {object|null} created trip or null when no snowy uncleared road is reachable
 */
export function dispatchSnowplow(state, office) {
  const ts = ensureTechnicalServices(state);
  if (!ts || !office || !state.map || !state.map.tiles) return null;
  const o = originOf(office);
  if (!o) return null;
  const starts = adjacentRoadTiles(state.map, office);
  if (!starts.length) return null;

  const tick = typeof state.tick === 'number' ? state.tick : 0;
  const radius = officeRadiusOf(office);
  const { width, height } = state.map;
  const minX = Math.max(0, o.x - radius);
  const maxX = Math.min(width - 1, o.x + radius);
  const minY = Math.max(0, o.y - radius);
  const maxY = Math.min(height - 1, o.y + radius);

  // Collect targeted endpoints of active snowplows so multiple plows spread out.
  const activeEnds = new Set();
  for (let i = 0; i < ts.trips.length; i++) {
    const tr = ts.trips[i];
    if (tr && tr.role === 'snowplow' && tr.phase === 'outbound' && tr.path && tr.path.length > 0) {
      const end = tr.path[tr.path.length - 1];
      activeEnds.add(end.y * width + end.x);
    }
  }

  const candidates = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const d = manhattan(o.x, o.y, x, y);
      if (d > radius) continue;
      const t = getTile(state.map, x, y);
      if (!t || !(t.road > 0)) continue;
      if (!isSnowyTile(state, t)) continue;
      if (typeof t.snowClearedUntil === 'number' && t.snowClearedUntil > tick) continue;
      if (activeEnds.has(y * width + x)) continue;
      candidates.push({ x, y, d });
    }
  }
  if (!candidates.length) return null;

  // Prefer farther uncleared snowy road tiles first so a single sweep clears an entire corridor.
  candidates.sort((a, b) => (b.d - a.d) || (a.y - b.y) || (a.x - b.x));
  const limit = Math.min(candidates.length, 16);
  for (let i = 0; i < limit; i++) {
    const target = candidates[i];
    const path = findRoadPathBetween(state.map, starts, [{ x: target.x, y: target.y }]);
    if (path) {
      // Clear the starting road tile immediately if snowy.
      const stTile = getTile(state.map, path[0].x, path[0].y);
      if (stTile && isSnowyTile(state, stTile)) {
        stTile.snowClearedUntil = tick + SNOW_CLEAR_TICKS;
      }
      return createTrip(ts, {
        officeId: office.id,
        role: 'snowplow',
        path,
        speed: DEFAULT_SERVICE_SPEED,
        targetBuildingId: null,
        sinkBuildingId: null,
        ownerId: office.ownerId ?? null,
      });
    }
  }
  return null;
}

/**
 * Dispatch a garbage truck from `office`:
 * `office -> highest-waste building -> nearest recycling_plant/recycling_center -> office`.
 * @returns {object|null} created trip or null when no waste/recycling route is available
 */
export function dispatchGarbageTruck(state, office) {
  const ts = ensureTechnicalServices(state);
  if (!ts || !office || !state.map || !state.map.tiles) return null;
  const o = originOf(office);
  if (!o) return null;
  const starts = adjacentRoadTiles(state.map, office);
  if (!starts.length) return null;

  const radius = officeRadiusOf(office);
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];

  // Find candidate waste buildings within radius with positive accumulated waste.
  const wasteTargets = [];
  const sinks = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    if (isRecyclingSink(b)) {
      const so = originOf(b);
      if (so) sinks.push({ b, x: so.x, y: so.y, id: typeof b.id === 'number' ? b.id : Infinity });
      continue;
    }
    const w = ts.wasteByBuilding[b.id] || 0;
    if (!(w > 0)) continue;
    if (hasActiveTrip(ts, 'garbage', b.id)) continue;
    const bo = originOf(b);
    if (!bo) continue;
    const d = manhattan(o.x, o.y, bo.x, bo.y);
    if (d > radius) continue;
    wasteTargets.push({ b, waste: w, x: bo.x, y: bo.y, id: typeof b.id === 'number' ? b.id : Infinity });
  }
  if (!wasteTargets.length || !sinks.length) return null;

  // Highest waste first, ties by ascending building id.
  wasteTargets.sort((a, b) => (b.waste - a.waste) || (a.id - b.id));

  for (let i = 0; i < wasteTargets.length; i++) {
    const wt = wasteTargets[i];
    const targetRoads = adjacentRoadTiles(state.map, wt.b);
    if (!targetRoads.length) continue;
    const pathToTarget = findRoadPathBetween(state.map, starts, targetRoads);
    if (!pathToTarget) continue;

    // Pick nearest reachable recycling_plant / recycling_center from target building.
    const sortedSinks = sinks
      .map((s) => ({ s, d: manhattan(wt.x, wt.y, s.x, s.y) }))
      .sort((a, b) => (a.d - b.d) || (a.s.id - b.s.id));

    const targetEnd = pathToTarget[pathToTarget.length - 1];
    let chosenSink = null;
    for (let si = 0; si < sortedSinks.length; si++) {
      const sinkRoads = adjacentRoadTiles(state.map, sortedSinks[si].s.b);
      if (!sinkRoads.length) continue;
      if (findPath(state.map, targetEnd, sinkRoads, 'road')) {
        chosenSink = sortedSinks[si].s.b;
        break;
      }
    }
    if (!chosenSink) continue;

    return createTrip(ts, {
      officeId: office.id,
      role: 'garbage',
      path: pathToTarget,
      speed: DEFAULT_SERVICE_SPEED,
      targetBuildingId: wt.b.id,
      sinkBuildingId: chosenSink.id,
      ownerId: office.ownerId ?? null,
    });
  }
  return null;
}

/**
 * Dispatch a firetruck from `provider` (`fire_station` or `technical_services_office`)
 * to the nearest burning building (`b.onFire === true`) within service radius.
 * @returns {object|null} created trip or null
 */
export function dispatchFiretruck(state, provider) {
  const ts = ensureTechnicalServices(state);
  if (!ts || !provider || !state.map || !state.map.tiles) return null;
  const o = originOf(provider);
  if (!o) return null;
  const starts = adjacentRoadTiles(state.map, provider);
  if (!starts.length) return null;

  const radius = officeRadiusOf(provider);
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const burning = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.onFire !== true) continue;
    if (hasActiveTrip(ts, 'firetruck', b.id)) continue;
    const bo = originOf(b);
    if (!bo) continue;
    const d = manhattan(o.x, o.y, bo.x, bo.y);
    if (d > radius) continue;
    burning.push({ b, d, id: typeof b.id === 'number' ? b.id : Infinity });
  }
  if (!burning.length) return null;

  burning.sort((a, b) => (a.d - b.d) || (a.id - b.id));
  for (let i = 0; i < burning.length; i++) {
    const target = burning[i].b;
    const goals = adjacentRoadTiles(state.map, target);
    if (!goals.length) continue;
    const path = findRoadPathBetween(state.map, starts, goals);
    if (path) {
      return createTrip(ts, {
        officeId: provider.id,
        role: 'firetruck',
        path,
        speed: FIRETRUCK_SPEED,
        targetBuildingId: target.id,
        sinkBuildingId: null,
        ownerId: provider.ownerId ?? null,
      });
    }
  }
  return null;
}

/**
 * Dispatch a water (or sewage) tanker from `office` to the nearest unpiped dry consumer
 * building within `TECH_SERVICE_RADIUS`.
 * @returns {object|null} created trip or null
 */
export function dispatchTanker(state, office) {
  const ts = ensureTechnicalServices(state);
  if (!ts || !office || !state.map || !state.map.tiles) return null;
  const o = originOf(office);
  if (!o) return null;
  const starts = adjacentRoadTiles(state.map, office);
  if (!starts.length) return null;

  const tick = typeof state.tick === 'number' ? state.tick : 0;
  const radius = officeRadiusOf(office);
  const wn = state.waterNetwork && typeof state.waterNetwork === 'object' ? state.waterNetwork : null;
  const byBld = wn && wn.byBuilding ? wn.byBuilding : null;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];

  // 1. Emergency water tanker for dry unpiped buildings (ratio <= 0 or expiring tanker buffer).
  const dryTargets = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.id === office.id) continue;
    if (hasActiveTrip(ts, 'water_tanker', b.id)) continue;
    const until = ts.tankerWaterUntil[b.id] || 0;
    if (until > tick + TICKS_PER_DAY) continue;
    const ratio = byBld && Object.prototype.hasOwnProperty.call(byBld, b.id) ? byBld[b.id] : null;
    if (ratio !== 0 && !(until > 0 && ratio !== null && ratio <= 0.65)) continue;
    const bo = originOf(b);
    if (!bo) continue;
    const d = manhattan(o.x, o.y, bo.x, bo.y);
    if (d > radius) continue;
    dryTargets.push({ b, d, id: typeof b.id === 'number' ? b.id : Infinity });
  }
  dryTargets.sort((a, b) => (a.d - b.d) || (a.id - b.id));

  for (let i = 0; i < dryTargets.length; i++) {
    const target = dryTargets[i].b;
    const goals = adjacentRoadTiles(state.map, target);
    if (!goals.length) continue;
    const path = findRoadPathBetween(state.map, starts, goals);
    if (path) {
      return createTrip(ts, {
        officeId: office.id,
        role: 'water_tanker',
        path,
        speed: DEFAULT_SERVICE_SPEED,
        targetBuildingId: target.id,
        sinkBuildingId: null,
        ownerId: office.ownerId ?? null,
      });
    }
  }

  // 2. Fallback: sewage tanker when untreated sewage exists in the water network.
  if (wn && Number.isFinite(wn.untreatedSewage) && wn.untreatedSewage > 0) {
    const sewageTargets = [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.stage !== 3 || b.id === office.id) continue;
      if (hasActiveTrip(ts, 'sewage_tanker', b.id)) continue;
      if ((ts.tankerSewageUntil[b.id] || 0) > tick + TICKS_PER_DAY) continue;
      if (!byBld || !Object.prototype.hasOwnProperty.call(byBld, b.id)) continue;
      const bo = originOf(b);
      if (!bo) continue;
      const d = manhattan(o.x, o.y, bo.x, bo.y);
      if (d > radius) continue;
      sewageTargets.push({ b, d, id: typeof b.id === 'number' ? b.id : Infinity });
    }
    sewageTargets.sort((a, b) => (a.d - b.d) || (a.id - b.id));
    for (let i = 0; i < sewageTargets.length; i++) {
      const target = sewageTargets[i].b;
      const goals = adjacentRoadTiles(state.map, target);
      if (!goals.length) continue;
      const path = findRoadPathBetween(state.map, starts, goals);
      if (path) {
        return createTrip(ts, {
          officeId: office.id,
          role: 'sewage_tanker',
          path,
          speed: DEFAULT_SERVICE_SPEED,
          targetBuildingId: target.id,
          sinkBuildingId: null,
          ownerId: office.ownerId ?? null,
        });
      }
    }
  }

  return null;
}

/** Route a trip back to its home office (or return false if unreachable). */
function startReturnLeg(state, trip) {
  const office = findBuildingById(state, trip.officeId);
  if (!office || !state.map) return false;
  const goals = adjacentRoadTiles(state.map, office);
  if (!goals.length) return false;
  const path = findPath(state.map, { x: trip.x, y: trip.y }, goals, 'road');
  if (!path || path.length === 0) return false;
  trip.phase = 'returning';
  trip.path = path;
  trip.pathIndex = 0;
  trip.progress = 0;
  trip.dir = path.length > 1 ? dirBetween(path[0].x, path[0].y, path[1].x, path[1].y) : trip.dir;
  return true;
}

/** Handle arrival at the end of a trip leg. Returns true if the trip should be removed. */
function onTripLegEnd(state, ts, trip) {
  const tick = typeof state.tick === 'number' ? state.tick : 0;

  if (trip.phase === 'returning') return true;

  if (trip.role === 'snowplow') {
    const t = state.map && getTile(state.map, trip.x, trip.y);
    if (t && isSnowyTile(state, t)) {
      t.snowClearedUntil = tick + SNOW_CLEAR_TICKS;
    }
    return !startReturnLeg(state, trip);
  }

  if (trip.role === 'firetruck') {
    const target = findBuildingById(state, trip.targetBuildingId);
    if (target && target.onFire === true) {
      target.onFire = false;
      target.fireTicksRemaining = 0;
    }
    return !startReturnLeg(state, trip);
  }

  if (trip.role === 'water_tanker') {
    if (trip.targetBuildingId != null) {
      ts.tankerWaterUntil[trip.targetBuildingId] = tick + TANKER_WATER_TICKS;
    }
    return !startReturnLeg(state, trip);
  }

  if (trip.role === 'sewage_tanker') {
    if (trip.targetBuildingId != null) {
      ts.tankerSewageUntil[trip.targetBuildingId] = tick + TANKER_WATER_TICKS;
    }
    return !startReturnLeg(state, trip);
  }

  if (trip.role === 'garbage') {
    if (trip.phase === 'outbound') {
      trip.phase = 'working';
      trip.workTicksLeft = GARBAGE_WORK_TICKS;
      return false;
    }
    if (trip.phase === 'to_sink') {
      if (trip.payload > 0) {
        ts.collectedWasteCycle = round3((ts.collectedWasteCycle || 0) + trip.payload);
        trip.payload = 0;
      }
      return !startReturnLeg(state, trip);
    }
  }

  return true;
}

/** Advance all active trips by one tick. */
function advanceTrips(state, ts) {
  const tick = typeof state.tick === 'number' ? state.tick : 0;
  const remaining = [];

  for (let i = 0; i < ts.trips.length; i++) {
    const trip = ts.trips[i];
    if (!trip) continue;

    if (trip.phase === 'working') {
      trip.workTicksLeft = (trip.workTicksLeft || 0) - 1;
      if (trip.workTicksLeft > 0) {
        remaining.push(trip);
        continue;
      }
      // Garbage truck finishes loading waste and heads to nearest recycling plant.
      if (trip.role === 'garbage') {
        const avail = trip.targetBuildingId != null ? (ts.wasteByBuilding[trip.targetBuildingId] || 0) : 0;
        if (avail <= 0) {
          trip.payload = 0;
          if (startReturnLeg(state, trip)) remaining.push(trip);
          continue;
        }
        const take = round3(Math.min(GARBAGE_TRUCK_CAPACITY, Math.max(0, avail)));
        if (trip.targetBuildingId != null && take > 0) {
          ts.wasteByBuilding[trip.targetBuildingId] = round3(Math.max(0, avail - take));
        }
        trip.payload = take;
        const sink = findBuildingById(state, trip.sinkBuildingId);
        const sinkRoads = sink && state.map ? adjacentRoadTiles(state.map, sink) : [];
        const pathToSink = sinkRoads.length > 0 ? findPath(state.map, { x: trip.x, y: trip.y }, sinkRoads, 'road') : null;
        if (pathToSink && pathToSink.length > 0) {
          trip.phase = 'to_sink';
          trip.path = pathToSink;
          trip.pathIndex = 0;
          trip.progress = 0;
          trip.dir = pathToSink.length > 1
            ? dirBetween(pathToSink[0].x, pathToSink[0].y, pathToSink[1].x, pathToSink[1].y)
            : trip.dir;
          remaining.push(trip);
        } else {
          if (trip.payload > 0 && trip.targetBuildingId != null && findBuildingById(state, trip.targetBuildingId)) {
            ts.wasteByBuilding[trip.targetBuildingId] = round3(
              (ts.wasteByBuilding[trip.targetBuildingId] || 0) + trip.payload,
            );
          }
          trip.payload = 0;
          if (startReturnLeg(state, trip)) {
            remaining.push(trip);
          }
        }
        continue;
      }
      if (startReturnLeg(state, trip)) remaining.push(trip);
      continue;
    }

    if (!Array.isArray(trip.path) || trip.path.length === 0) continue;

    if (trip.pathIndex >= trip.path.length - 1) {
      if (!onTripLegEnd(state, ts, trip)) remaining.push(trip);
      continue;
    }

    trip.progress += trip.speed || DEFAULT_SERVICE_SPEED;
    let done = false;
    while (trip.progress >= 1 && trip.pathIndex < trip.path.length - 1) {
      trip.progress -= 1;
      trip.pathIndex++;
      const cur = trip.path[trip.pathIndex];
      trip.x = cur.x;
      trip.y = cur.y;
      if (trip.pathIndex + 1 < trip.path.length) {
        const nxt = trip.path[trip.pathIndex + 1];
        trip.dir = dirBetween(cur.x, cur.y, nxt.x, nxt.y);
      }
      if (trip.role === 'snowplow' && state.map) {
        const tile = getTile(state.map, cur.x, cur.y);
        if (tile && isSnowyTile(state, tile)) {
          tile.snowClearedUntil = tick + SNOW_CLEAR_TICKS;
        }
      }
      if (trip.pathIndex >= trip.path.length - 1) {
        trip.progress = 0;
        done = onTripLegEnd(state, ts, trip);
        break;
      }
    }
    if (!done) remaining.push(trip);
  }

  ts.trips = remaining;
}

/**
 * Advance Technical Services by one simulation tick:
 *  1. Advance all active dispatched fleet trips tile-by-tile.
 *  2. Advance active building fire timers (after firetrucks had a chance to extinguish on arrival).
 *  3. Periodically dispatch idle fleet slots from `technical_services_office` and `fire_station` buildings.
 *
 * Pure no-op returning `null` outside Republic Mode.
 *
 * @param {object} state game state
 * @returns {object|null} `state.technicalServices` or `null` when disabled
 */
export function tickTechnicalServices(state) {
  const ts = ensureTechnicalServices(state);
  if (!ts) return null;

  const tick = typeof state.tick === 'number' ? state.tick : 0;

  // 1. Move all active dispatched trucks/plows/firetrucks/tankers.
  advanceTrips(state, ts);

  // 2. Count down active building fires (extinguished fires were already cleared above).
  tickActiveFires(state, 1);

  // 3. Dispatch pass: immediate if any building is onFire, else every DISPATCH_INTERVAL_TICKS.
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  let anyFire = false;
  for (let i = 0; i < buildings.length; i++) {
    if (buildings[i] && buildings[i].stage === 3 && buildings[i].onFire === true) {
      anyFire = true;
      break;
    }
  }

  const dueRoutine = ts.lastDispatchTick < 0 || tick - ts.lastDispatchTick >= DISPATCH_INTERVAL_TICKS;
  if (!anyFire && !dueRoutine) return ts;

  const offices = [];
  const fireStations = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    if (b.buildingId === TECHNICAL_SERVICES_OFFICE_ID) {
      offices.push({ b, id: typeof b.id === 'number' ? b.id : Infinity, order: i });
    } else if (b.buildingId === FIRE_STATION_ID) {
      fireStations.push({ b, id: typeof b.id === 'number' ? b.id : Infinity, order: i });
    }
  }
  offices.sort((a, b) => (a.id - b.id) || (a.order - b.order));
  fireStations.sort((a, b) => (a.id - b.id) || (a.order - b.order));

  // Fire stations respond to fires first.
  if (anyFire) {
    for (let i = 0; i < fireStations.length; i++) {
      const st = fireStations[i].b;
      const slots = fleetSlotsOf(state, st);
      while (activeTripsForOffice(ts, st.id) < slots) {
        if (!dispatchFiretruck(state, st)) break;
      }
    }
  }

  // Technical Services Offices dispatch: firetrucks -> snowplows -> garbage -> tankers.
  for (let i = 0; i < offices.length; i++) {
    const office = offices[i].b;
    const slots = fleetSlotsOf(state, office);
    let active = activeTripsForOffice(ts, office.id);

    if (anyFire && active < slots) {
      while (active < slots && dispatchFiretruck(state, office)) {
        active++;
      }
    }
    if (!dueRoutine || active >= slots) continue;

    while (active < slots) {
      const dispatched =
        dispatchSnowplow(state, office) ||
        dispatchGarbageTruck(state, office) ||
        dispatchTanker(state, office);
      if (!dispatched) break;
      active++;
    }
  }

  if (dueRoutine) ts.lastDispatchTick = tick;
  return ts;
}

/**
 * Read-only inspector snapshot for a Technical Services Office, Fire Station, or serviced building.
 * Never mutates `state`.
 *
 * @param {object} state game state
 * @param {number} buildingId city building id
 * @returns {object}
 */
export function technicalServicesStatus(state, buildingId) {
  if (!technicalServicesEnabled(state)) {
    return {
      enabled: false,
      kind: 'none',
      activeTrips: 0,
      fleetSlots: 0,
      collectedWasteCycle: 0,
      waste: 0,
      tankerWaterActive: false,
      tankerSewageActive: false,
      onFire: false,
      fireTicksRemaining: 0,
    };
  }
  const tick = typeof state.tick === 'number' ? state.tick : 0;
  const ts = state.technicalServices && typeof state.technicalServices === 'object' ? state.technicalServices : null;
  const b = findBuildingById(state, buildingId);
  const trips = ts && Array.isArray(ts.trips) ? ts.trips : [];

  if (b && (b.buildingId === TECHNICAL_SERVICES_OFFICE_ID || b.buildingId === FIRE_STATION_ID)) {
    const officeTrips = trips.filter((tr) => tr && tr.officeId === b.id);
    return {
      enabled: true,
      kind: b.buildingId === TECHNICAL_SERVICES_OFFICE_ID ? 'office' : 'fire_station',
      activeTrips: officeTrips.length,
      fleetSlots: fleetSlotsOf(state, b),
      collectedWasteCycle: ts && Number.isFinite(ts.collectedWasteCycle) ? ts.collectedWasteCycle : 0,
      waste: 0,
      tankerWaterActive: false,
      tankerSewageActive: false,
      onFire: b.onFire === true,
      fireTicksRemaining: Number.isFinite(b.fireTicksRemaining) ? b.fireTicksRemaining : 0,
    };
  }

  return {
    enabled: true,
    kind: b ? 'consumer' : 'none',
    activeTrips: trips.length,
    fleetSlots: 0,
    collectedWasteCycle: ts && Number.isFinite(ts.collectedWasteCycle) ? ts.collectedWasteCycle : 0,
    waste: ts && ts.wasteByBuilding && Number.isFinite(ts.wasteByBuilding[buildingId]) ? ts.wasteByBuilding[buildingId] : 0,
    tankerWaterActive: !!(ts && ts.tankerWaterUntil && ts.tankerWaterUntil[buildingId] > tick),
    tankerSewageActive: !!(ts && ts.tankerSewageUntil && ts.tankerSewageUntil[buildingId] > tick),
    onFire: !!(b && b.onFire === true),
    fireTicksRemaining: b && Number.isFinite(b.fireTicksRemaining) ? b.fireTicksRemaining : 0,
  };
}

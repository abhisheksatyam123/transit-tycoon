/**
 * R4.1 local distribution offices (Workers & Resources style automatic short-range trucking).
 * Pure simulation module — no DOM, no Math.random, deterministic id order.
 *
 * Gated by the `distributionOffices` setting AND the `physicalResources` setting. When either is
 * off this module does nothing and never creates `state.distribution` or `building.storage`, so
 * baseline worlds and saves stay byte-identical.
 *
 * A completed distribution office (stage 3) runs three deterministic passes over the completed
 * buildings within its Manhattan radius (from building origins), in ascending building id order:
 *   1. producers -> consumers: outputs move to consumers that use them as recipe inputs and have room;
 *   2. producers -> warehouses: the remaining output surplus fills nearby warehouses (own cap);
 *   3. warehouses -> consumers: consumers are topped up from warehouse stock.
 * The total moved by one office per supply cycle is capped by its trucking capacity, scaled by the
 * office's staffing ratio when the `workforce` setting is on.
 *
 * Stage 4 (Republic Mode): when `republicMode` is active, distribution offices require physical road
 * connectivity (BFS over road tiles from the office to both source and sink), scale capacity by the
 * office's operational truck fleet, staffing, and fuel availability (no free teleportation across grass),
 * and enforce source reserve (> 30%) and sink headroom (< 70%) thresholds to smoothly balance buffers.
 */
import { BUILDING_RECIPES, SUPPLY_RESOURCE_BY_ID } from '../../config/industry/supplyChain.js';
import { FUEL_BUILDING_BY_ID, FUEL_DEPOT_ID, GAS_STATION_ID, FUEL_RADIUS } from '../../config/city/fuelBuildings.js';
import { REPAIR_WORKSHOP_ID, SERVICE_BUILDING_BY_ID } from '../../config/city/serviceBuildings.js';
import { MODEL_BY_ID } from '../../config/transport/vehicles.js';
import { needsEnabled, SHOP_RESOURCES, findShopsNear } from '../city/citizenNeeds.js';
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { DIST_CAPACITY, DIST_RADIUS, LOGISTICS_BUILDING_BY_ID } from '../../config/industry/supplyBuildings.js';
import {
  STORAGE_CAP,
  SUPPLY_CYCLE_TICKS,
  physicalResourcesEnabled,
  recomputeStockpileAggregate,
} from './supplyChain.js';
import { isStorageBuilding, canStoreResource, freeStorageRoom } from './storage.js';
import { isConduitSupplied } from './factoryConduits.js';
import { workforceEnabled, staffingRatio } from './workforce.js';
import { powerGridEnabled, powerRatio } from '../city/utilities/powerGrid.js';
import { fuelActive } from '../transport/vehicles/fuel.js';
import { getSetting } from '../core/settings.js';
import { manhattan } from '../core/state.js';
import { getTile, inBounds } from '../world/map.js';
import { DIRS, OPPOSITE } from '../core/constants.js';
import { buildCityBuildingIndex, queryRadius } from '../world/cityBuildingSpatialIndex.js';
import { ownerMismatch, RIVAL_OWNED } from '../core/owner.js';
import {
  physicalDispatchEnabled,
  spawnDispatchTrip,
  activeTripsForOffice,
  inFlightQtyForTarget,
} from '../transport/routing/dispatchTrips.js';

const OFFICE_ID = 'distribution_office';

/** Default Republic Mode source reserve threshold: pull only when source stored > 30% of cap. */
export const DEFAULT_SOURCE_MIN_RATIO = 0.3;
/** Default Republic Mode sink headroom threshold: push only while sink stored < 70% of cap. */
export const DEFAULT_SINK_MAX_RATIO = 0.7;
/** Default per-truck cycle capacity when an office declares an integer `trucks` count. */
export const DEFAULT_TRUCK_CYCLE_CAPACITY = 10;

/** True when distribution offices are enabled for this state (setting on AND physical resources on). */
export function distributionEnabled(state) {
  return !!state && !!getSetting(state, 'distributionOffices') && physicalResourcesEnabled(state);
}

/** True when strict Republic Mode road-connected, fleet-limited, threshold-balanced DO rules apply. */
export function strictDistributionEnabled(state, opts = null) {
  if (opts && opts.strict === true) return true;
  if (opts && opts.strict === false) return false;
  return !!state && (getSetting(state, 'republicMode') === true || getSetting(state, 'strictDistribution') === true);
}

/** Lazily create and return a building's own storage object. */
function ensureStorage(building) {
  if (!building.storage || typeof building.storage !== 'object') building.storage = {};
  return building.storage;
}

/** Existing storage object of a building, or null (does not create one). */
function storageOf(building) {
  return building.storage && typeof building.storage === 'object' ? building.storage : null;
}

/** Stored quantity of `resId` (0 when the building has no storage). */
function stored(building, resId) {
  const s = storageOf(building);
  if (!s) return 0;
  const qty = s[resId];
  return typeof qty === 'number' && qty > 0 ? qty : 0;
}

/** Accepted service-buffer resource caps for non-recipe sinks (`repair_workshop`, `gas_station`, `fuel_depot`). */
function serviceBufferAccepts(building) {
  if (!building || !building.buildingId) return null;
  if (building.buildingId === REPAIR_WORKSHOP_ID) {
    const spec = SERVICE_BUILDING_BY_ID[REPAIR_WORKSHOP_ID];
    return spec && spec.accepts && typeof spec.accepts === 'object' ? spec.accepts : null;
  }
  if (building.buildingId === GAS_STATION_ID || building.buildingId === FUEL_DEPOT_ID) {
    const spec = FUEL_BUILDING_BY_ID[building.buildingId];
    return spec && spec.accepts && typeof spec.accepts === 'object' ? spec.accepts : null;
  }
  return null;
}

/** Effective storage cap of a building: its own/spec `totalStorageCap` or `storageCap`, else STORAGE_CAP. */
function capOf(building) {
  if (typeof building.totalStorageCap === 'number' && building.totalStorageCap > 0) return building.totalStorageCap;
  if (typeof building.storageCap === 'number' && building.storageCap > 0) return building.storageCap;
  const spec = LOGISTICS_BUILDING_BY_ID[building.buildingId] || CITY_BUILDING_BY_ID[building.buildingId];
  if (spec && Number.isFinite(spec.totalStorageCap) && spec.totalStorageCap > 0) return spec.totalStorageCap;
  if (spec && Number.isFinite(spec.storageCap) && spec.storageCap > 0) return spec.storageCap;
  return STORAGE_CAP;
}

/** Free room for `resId` in a building's storage (respecting typed storage classes & shared caps). */
function roomFor(state, building, resId) {
  return freeStorageRoom(building, resId, state);
}

/** Add up to `qty`, respecting typed storage class and building cap; returns the units actually stored. */
function addTo(state, building, resId, qty) {
  if (!(qty > 0)) return 0;
  if (!canStoreResource(building, resId, state)) return 0;
  const room = freeStorageRoom(building, resId, state);
  if (!(room > 0)) return 0;
  const add = Math.min(room, qty);
  if (!(add > 0)) return 0;
  const storage = ensureStorage(building);
  const prev = typeof storage[resId] === 'number' && storage[resId] > 0 ? storage[resId] : 0;
  storage[resId] = prev + add;
  return add;
}

/** Remove up to `qty`; returns the units actually removed. */
function takeFrom(building, resId, qty) {
  const storage = storageOf(building);
  if (!storage || !(qty > 0)) return 0;
  const prev = typeof storage[resId] === 'number' && storage[resId] > 0 ? storage[resId] : 0;
  const take = Math.min(prev, qty);
  if (take > 0) storage[resId] = prev - take;
  return take;
}

/** Origin tile of a building (city buildings use originX/originY; tests may use x/y). */
function originOf(building) {
  const x = typeof building.originX === 'number' ? building.originX : (typeof building.x === 'number' ? building.x : null);
  const y = typeof building.originY === 'number' ? building.originY : (typeof building.y === 'number' ? building.y : null);
  return x === null || y === null ? null : { x, y };
}

/** Footprint tiles of a building (uses `building.tiles`, or `originX/Y` + `w/h`, or single origin tile). */
function footprintTilesOf(building) {
  if (Array.isArray(building.tiles) && building.tiles.length > 0) return building.tiles;
  const o = originOf(building);
  if (!o) return [];
  const w = Number.isInteger(building.w) && building.w > 0 ? building.w : 1;
  const h = Number.isInteger(building.h) && building.h > 0 ? building.h : 1;
  const tiles = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      tiles.push({ x: o.x + dx, y: o.y + dy });
    }
  }
  return tiles;
}

/** Unique road tile coordinates orthogonally adjacent to any tile of `building`'s footprint. */
function adjacentRoadTiles(map, building) {
  if (!map || !map.tiles) return [];
  const fp = footprintTilesOf(building);
  const seen = new Set();
  const out = [];
  for (let i = 0; i < fp.length; i++) {
    const { x, y } = fp[i];
    for (let di = 0; di < DIRS.length; di++) {
      const nx = x + DIRS[di].dx;
      const ny = y + DIRS[di].dy;
      if (!inBounds(map, nx, ny)) continue;
      const key = ny * map.width + nx;
      if (seen.has(key)) continue;
      const t = getTile(map, nx, ny);
      if (t && t.road) {
        seen.add(key);
        out.push({ x: nx, y: ny, key });
      }
    }
  }
  return out;
}

/**
 * Deterministic BFS over connected road tiles starting from road tiles adjacent to `office`.
 * Returns a Set of tile indices (`y * map.width + x`) reachable within `maxSteps` road steps.
 */
export function computeReachableRoadTiles(map, office, maxSteps = DIST_RADIUS * 3) {
  const visited = new Set();
  if (!map || !map.tiles || !office) return visited;
  const seeds = adjacentRoadTiles(map, office);
  if (seeds.length === 0) return visited;

  const limit = Number.isFinite(maxSteps) && maxSteps > 0 ? maxSteps : DIST_RADIUS * 3;
  const queue = [];
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    visited.add(s.key);
    queue.push({ x: s.x, y: s.y, dist: 0 });
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (cur.dist >= limit) continue;
    const t = getTile(map, cur.x, cur.y);
    if (!t || !t.road) continue;
    for (let di = 0; di < DIRS.length; di++) {
      const d = DIRS[di];
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      if (!inBounds(map, nx, ny)) continue;
      const nkey = ny * map.width + nx;
      if (visited.has(nkey)) continue;
      const nt = getTile(map, nx, ny);
      if (!nt || !nt.road) continue;
      const bitConnected =
        typeof t.road === 'number' && typeof nt.road === 'number'
          ? Boolean((t.road & d.bit) && (nt.road & OPPOSITE[d.bit]))
          : true;
      if (!bitConnected) continue;
      visited.add(nkey);
      queue.push({ x: nx, y: ny, dist: cur.dist + 1 });
    }
  }
  return visited;
}

/** True when `building` has at least one adjacent road tile inside `reachableRoadSet`. */
function isRoadConnected(map, building, reachableRoadSet) {
  if (!reachableRoadSet || reachableRoadSet.size === 0) return false;
  const adj = adjacentRoadTiles(map, building);
  for (let i = 0; i < adj.length; i++) {
    if (reachableRoadSet.has(adj[i].key)) return true;
  }
  return false;
}

/**
 * Public helper: check whether two buildings are connected by a continuous road path within `maxSteps`.
 */
export function buildingsRoadConnected(map, office, target, maxSteps = DIST_RADIUS * 3) {
  const reachable = computeReachableRoadTiles(map, office, maxSteps);
  return isRoadConnected(map, target, reachable);
}

/**
 * Compute operational fleet capacity (units/cycle) for a Distribution Office in Republic Mode.
 * Checks explicit per-office fleet records first (`office.fleet`, `office.fleetCapacity`, `office.trucks`),
 * and otherwise sums operational freight road trucks in `state.vehicles` (assigned to the office if any
 * carry `officeId === office.id`, else unassigned operational freight trucks within the office's radius),
 * capped at `baseCap`. Returns 0 when no operational trucks exist (no free teleportation).
 */
export function officeFleetCapacity(state, office, baseCap, radius = DIST_RADIUS) {
  if (!office) return 0;

  if (Array.isArray(office.fleet)) {
    let sum = 0;
    for (let i = 0; i < office.fleet.length; i++) {
      const tr = office.fleet[i];
      if (!tr || tr.operational === false || tr.state === 'broken') continue;
      const cap = Number.isFinite(tr.capacity) && tr.capacity > 0 ? tr.capacity : DEFAULT_TRUCK_CYCLE_CAPACITY;
      sum += cap;
    }
    return Math.min(baseCap, Math.max(0, Math.round(sum)));
  }

  if (typeof office.fleetCapacity === 'number' && Number.isFinite(office.fleetCapacity)) {
    return Math.min(baseCap, Math.max(0, Math.round(office.fleetCapacity)));
  }

  if (typeof office.trucks === 'number' && Number.isFinite(office.trucks)) {
    return Math.min(baseCap, Math.max(0, Math.round(office.trucks)) * DEFAULT_TRUCK_CYCLE_CAPACITY);
  }

  const vehicles = Array.isArray(state && state.vehicles) ? state.vehicles : [];
  if (vehicles.length === 0) return 0;

  const isFreightTruck = (v) => {
    if (!v || v.state === 'broken') return false;
    const m = v.modelId ? MODEL_BY_ID[v.modelId] : null;
    if (m) {
      if (m.kind !== 'truck') return false;
    } else if (v.kind !== 'road' || v.cargoId === 'PASS') {
      return false;
    }
    return true;
  };

  const origin = originOf(office);
  let assignedSum = 0;
  let hasAssigned = false;
  let poolSum = 0;

  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!isFreightTruck(v)) continue;
    const cap = Number.isFinite(v.capacity) && v.capacity > 0
      ? v.capacity
      : (v.modelId && MODEL_BY_ID[v.modelId] ? MODEL_BY_ID[v.modelId].capacity || DEFAULT_TRUCK_CYCLE_CAPACITY : DEFAULT_TRUCK_CYCLE_CAPACITY);
    if (v.officeId != null) {
      if (v.officeId === office.id) {
        hasAssigned = true;
        assignedSum += cap;
      }
      continue;
    }
    if (origin && typeof v.tx === 'number' && typeof v.ty === 'number') {
      if (manhattan(origin.x, origin.y, v.tx, v.ty) > radius) continue;
    }
    poolSum += cap;
  }

  const total = hasAssigned ? assignedSum : poolSum;
  return Math.min(baseCap, Math.max(0, Math.round(total)));
}

/**
 * Operational fuel ratio (0..1) for a Distribution Office in Republic Mode.
 * When `fuelActive(state)` is false (fuelSupply off or no fuel depots exist), returns 1.
 * When active, requires fuel in the office's own storage or at a completed `fuel_depot`
 * within `FUEL_RADIUS`; returns 0 if no fuel is available.
 */
function officeFuelRatio(state, office, buildingIdx = null, buildingById = null, unindexed = null) {
  if (!fuelActive(state)) return 1;
  if (stored(office, 'fuel') > 0) return 1;
  const origin = originOf(office);
  if (!origin) return 0;
  const checkBuilding = (b) => {
    if (!b || b.stage !== 3 || !FUEL_BUILDING_BY_ID[b.buildingId]) return false;
    const pos = originOf(b);
    if (!pos) return false;
    if (manhattan(origin.x, origin.y, pos.x, pos.y) > FUEL_RADIUS) return false;
    return stored(b, 'fuel') > 0;
  };
  if (buildingIdx && buildingById) {
    const ids = queryRadius(buildingIdx, origin.x, origin.y, FUEL_RADIUS);
    for (let i = 0; i < ids.length; i++) {
      const entry = buildingById.get(ids[i]);
      if (entry && checkBuilding(entry.b)) return 1;
    }
    if (unindexed) {
      for (let i = 0; i < unindexed.length; i++) {
        if (checkBuilding(unindexed[i].b)) return 1;
      }
    }
    return 0;
  }
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    if (checkBuilding(buildings[i])) return 1;
  }
  return 0;
}

/**
 * Compute Age VI AI Data Center logistics bonus for a company's Distribution Offices.
 * Each operational, completed, powered `ai_data_center` (same owner) grants +25% throughput
 * (capped at +75%) and +4 tile dispatch radius (capped at +12).
 *
 * @param {object} state game state
 * @param {number|null} [ownerId=null] company owner id
 * @returns {{count:number, throughputMult:number, radiusBonus:number}}
 */
export function getDistributionAiBonus(state, ownerId = null) {
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const targetOwner = ownerId ?? null;
  const usePower = powerGridEnabled(state);
  const useWorkforce = workforceEnabled(state);
  let count = 0;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== 'ai_data_center') continue;
    if ((b.ownerId ?? null) !== targetOwner) continue;
    if (b.powered === false) continue;
    if (usePower && !(powerRatio(state, b.id) >= 0.5)) continue;
    if (useWorkforce && !(staffingRatio(state, b.id) > 0)) continue;
    count++;
  }
  return {
    count,
    throughputMult: 1 + Math.min(0.75, count * 0.25),
    radiusBonus: Math.min(12, count * 4),
  };
}

/** Count operational trucks available to a Distribution Office for physical dispatch slot budgeting. */
function officeTruckCount(state, office, radius = DIST_RADIUS) {
  if (!office) return 0;
  if (Array.isArray(office.fleet)) {
    let n = 0;
    for (let i = 0; i < office.fleet.length; i++) {
      const tr = office.fleet[i];
      if (tr && tr.operational !== false && tr.state !== 'broken') n++;
    }
    return n;
  }
  if (typeof office.trucks === 'number' && Number.isFinite(office.trucks)) {
    return Math.max(0, Math.trunc(office.trucks));
  }
  if (typeof office.fleetCapacity === 'number' && Number.isFinite(office.fleetCapacity)) {
    return Math.max(0, Math.ceil(office.fleetCapacity / DEFAULT_TRUCK_CYCLE_CAPACITY));
  }
  const vehicles = Array.isArray(state && state.vehicles) ? state.vehicles : [];
  const origin = originOf(office);
  let assigned = 0;
  let hasAssigned = false;
  let pool = 0;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v || v.state === 'broken') continue;
    const m = v.modelId ? MODEL_BY_ID[v.modelId] : null;
    if (m ? m.kind !== 'truck' : (v.kind !== 'road' || v.cargoId === 'PASS')) continue;
    if (v.officeId != null) {
      if (v.officeId === office.id) {
        hasAssigned = true;
        assigned++;
      }
      continue;
    }
    if (origin && typeof v.tx === 'number' && typeof v.ty === 'number') {
      if (manhattan(origin.x, origin.y, v.tx, v.ty) > radius) continue;
    }
    pool++;
  }
  const count = hasAssigned ? assigned : pool;
  if (count > 0) return count;
  return strictDistributionEnabled(state) ? 0 : Math.max(1, Math.floor(DIST_CAPACITY / DEFAULT_TRUCK_CYCLE_CAPACITY));
}

/** Sanitize and sort a numeric building-id allowlist deterministically. */
function sanitizeRuleIdList(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    const num = typeof raw === 'number'
      ? raw
      : (typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN);
    if (!Number.isFinite(num)) continue;
    const id = Math.trunc(num);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  out.sort((a, b) => a - b);
  return out;
}

/** Sanitize and sort a resource cargo filter against `SUPPLY_RESOURCE_BY_ID`. */
function sanitizeCargoFilter(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const resId = list[i];
    if (typeof resId !== 'string' || !Object.prototype.hasOwnProperty.call(SUPPLY_RESOURCE_BY_ID, resId)) continue;
    if (seen.has(resId)) continue;
    seen.add(resId);
    out.push(resId);
  }
  out.sort();
  return out;
}

/** Clamp a ratio to `[0, 1]`, falling back to `fallback` when non-finite. */
function clampRatio(val, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

/**
 * Configure per-office distribution rules (explicit sources, sinks, cargo filter, and buffer thresholds)
 * on a completed `distribution_office` building (`stage === 3`).
 *
 * @param {object} state game state
 * @param {number} officeId city building id of the distribution office
 * @param {{sources?:number[], sinks?:number[], cargoFilter?:string[], sourceMinRatio?:number, sinkMaxRatio?:number}} rules
 * @param {{owner?:number|null}|null} [opts=null]
 * @returns {{ok:boolean, office?:object, distRules?:object, error?:string}}
 */
export function setDistributionOfficeRules(state, officeId, rules, opts = null) {
  if (!state || !Array.isArray(state.cityBuildings)) {
    return { ok: false, error: 'Distribution Office not found' };
  }
  const office = state.cityBuildings.find((b) => b && b.id === officeId) || null;
  if (!office || office.buildingId !== OFFICE_ID) {
    return { ok: false, error: 'Distribution Office not found' };
  }
  if (office.stage !== 3) {
    return { ok: false, error: 'Distribution Office is not completed' };
  }
  const callerOwner = (opts && opts.owner !== undefined)
    ? (opts.owner ?? null)
    : (state.activeCompanyId != null ? state.activeCompanyId : null);
  if (ownerMismatch(office, { owner: callerOwner })) {
    return { ok: false, error: RIVAL_OWNED };
  }
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
    return { ok: false, error: 'Invalid distribution rules' };
  }

  const prev = office.distRules && typeof office.distRules === 'object' ? office.distRules : null;
  const sources = rules.sources !== undefined
    ? sanitizeRuleIdList(rules.sources)
    : (prev && Array.isArray(prev.sources) ? [...prev.sources] : []);
  const sinks = rules.sinks !== undefined
    ? sanitizeRuleIdList(rules.sinks)
    : (prev && Array.isArray(prev.sinks) ? [...prev.sinks] : []);
  const cargoFilter = rules.cargoFilter !== undefined
    ? sanitizeCargoFilter(rules.cargoFilter)
    : (prev && Array.isArray(prev.cargoFilter) ? [...prev.cargoFilter] : []);

  const defaultSrcMin = Number.isFinite(office.sourceMinRatio)
    ? clampRatio(office.sourceMinRatio, DEFAULT_SOURCE_MIN_RATIO)
    : DEFAULT_SOURCE_MIN_RATIO;
  const defaultSinkMax = Number.isFinite(office.sinkMaxRatio)
    ? clampRatio(office.sinkMaxRatio, DEFAULT_SINK_MAX_RATIO)
    : DEFAULT_SINK_MAX_RATIO;

  const sourceMinRatio = rules.sourceMinRatio !== undefined
    ? clampRatio(rules.sourceMinRatio, defaultSrcMin)
    : (prev && Number.isFinite(prev.sourceMinRatio) ? clampRatio(prev.sourceMinRatio, defaultSrcMin) : defaultSrcMin);
  const sinkMaxRatio = rules.sinkMaxRatio !== undefined
    ? clampRatio(rules.sinkMaxRatio, defaultSinkMax)
    : (prev && Number.isFinite(prev.sinkMaxRatio) ? clampRatio(prev.sinkMaxRatio, defaultSinkMax) : defaultSinkMax);

  const distRules = {
    sources,
    sinks,
    cargoFilter,
    sourceMinRatio,
    sinkMaxRatio,
  };
  office.distRules = distRules;
  office.sourceMinRatio = sourceMinRatio;
  office.sinkMaxRatio = sinkMaxRatio;
  return { ok: true, office, distRules };
}

/** Deterministic ascending order: numeric id first, array index as tie-breaker. */
function sortById(list) {
  list.sort((a, b) => (a.id - b.id) || (a.order - b.order));
  return list;
}

/**
 * Run one distribution cycle (once per supply cycle, after `tickSupplyChain`).
 * No-op returning `{ran:false}` when the setting is off or it is not a cycle tick (`opts.force` skips
 * the tick gate, like `tickSupplyChain`).
 *
 * @param {object} state game state
 * @param {{force?:boolean, strict?:boolean}|null} [opts=null]
 * @returns {{ran:boolean, moved:Record<string,number>, totalMoved:number, byOffice:Record<number,number>}}
 */
export function tickDistribution(state, opts = null) {
  const none = { ran: false, moved: {}, totalMoved: 0, byOffice: {} };
  if (!state || !distributionEnabled(state)) return none;

  const force = !!(opts && opts.force);
  const tick = typeof state.tick === 'number' ? state.tick : 0;
  if (!force && tick % SUPPLY_CYCLE_TICKS !== 0) return none;

  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const offices = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== OFFICE_ID) continue;
    offices.push({ b, id: typeof b.id === 'number' ? b.id : Infinity, order: i });
  }
  if (offices.length === 0) return none; // enabled but no office: keep state.distribution absent
  sortById(offices);

  const strict = strictDistributionEnabled(state, opts);
  const usePhysical = physicalDispatchEnabled(state) && !(opts && opts.instant === true);
  const map = state.map || null;

  const buildingIdx = buildCityBuildingIndex(state);
  const buildingById = new Map();
  const unindexedBuildings = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b) continue;
    const entry = { b, id: typeof b.id === 'number' ? b.id : Infinity, order: i };
    if (b.id != null && buildingIdx.entities.has(b.id) && !buildingById.has(b.id)) {
      buildingById.set(b.id, entry);
    } else {
      unindexedBuildings.push(entry);
    }
  }

  const dist = state.distribution && typeof state.distribution === 'object'
    ? state.distribution
    : (state.distribution = { moved: {}, lastCycleMoved: 0, byOffice: {} });
  dist.moved = {};
  dist.byOffice = {};
  let totalMoved = 0;

  for (let oi = 0; oi < offices.length; oi++) {
    const office = offices[oi].b;
    const origin = originOf(office);
    const officeKey = office.id != null ? office.id : 'office' + oi;
    dist.byOffice[officeKey] = 0;
    if (!origin) continue;

    const spec = LOGISTICS_BUILDING_BY_ID[office.buildingId] || {};
    const aiBonus = getDistributionAiBonus(state, office.ownerId ?? null);
    const baseRadius = Number.isFinite(spec.distRadius) ? spec.distRadius : DIST_RADIUS;
    const radius = baseRadius + aiBonus.radiusBonus;
    const rawBaseCap = Number.isFinite(spec.truckCapacity) ? spec.truckCapacity : DIST_CAPACITY;
    const baseCap = Math.round(rawBaseCap * aiBonus.throughputMult);
    const ratio = workforceEnabled(state) ? staffingRatio(state, office.id) : 1;
    const safeRatio = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 1;

    let effectiveCap = baseCap;
    let reachableRoads = null;
    if (strict) {
      const fleetCap = officeFleetCapacity(state, office, rawBaseCap, radius);
      const fuelRatio = officeFuelRatio(state, office, buildingIdx, buildingById, unindexedBuildings);
      effectiveCap = Math.round(fleetCap * aiBonus.throughputMult * fuelRatio);
      if (effectiveCap <= 0) continue;
      reachableRoads = computeReachableRoadTiles(map, office, Math.max(radius * 3, 48));
      if (reachableRoads.size === 0) continue;
    }

    let budget = Math.max(0, Math.round(effectiveCap * safeRatio));
    if (budget <= 0) continue;

    const rules = office.distRules && typeof office.distRules === 'object' ? office.distRules : null;
    const sourceSet = rules && Array.isArray(rules.sources) && rules.sources.length > 0 ? new Set(rules.sources) : null;
    const sinkSet = rules && Array.isArray(rules.sinks) && rules.sinks.length > 0 ? new Set(rules.sinks) : null;
    const cargoSet = rules && Array.isArray(rules.cargoFilter) && rules.cargoFilter.length > 0 ? new Set(rules.cargoFilter) : null;

    const sourceMinRatio = (rules && Number.isFinite(rules.sourceMinRatio))
      ? Math.max(0, Math.min(1, rules.sourceMinRatio))
      : (strict
        ? (Number.isFinite(office.sourceMinRatio) ? Math.max(0, Math.min(1, office.sourceMinRatio)) : DEFAULT_SOURCE_MIN_RATIO)
        : 0);
    const sinkMaxRatio = (rules && Number.isFinite(rules.sinkMaxRatio))
      ? Math.max(0, Math.min(1, rules.sinkMaxRatio))
      : (strict
        ? (Number.isFinite(office.sinkMaxRatio) ? Math.max(0, Math.min(1, office.sinkMaxRatio)) : DEFAULT_SINK_MAX_RATIO)
        : 1);

    const allowedTransfer = (from, to, resId) => {
      if (!from || !to || from === to) return false;
      if (sourceSet && !sourceSet.has(from.id)) return false;
      if (sinkSet && !sinkSet.has(to.id)) return false;
      if (cargoSet && !cargoSet.has(resId)) return false;
      return true;
    };

    const canReach = (b) => !strict || isRoadConnected(map, b, reachableRoads);

    let freeTrucks = Infinity;
    if (usePhysical) {
      const totalTrucks = officeTruckCount(state, office, radius);
      const activeTrips = activeTripsForOffice(state, 'do', office.id);
      freeTrucks = Math.max(0, totalTrucks - activeTrips.length);
      if (freeTrucks <= 0) continue;
    }

    // Building sets inside the radius via spatial index (Euclidean <= Manhattan, then exact Manhattan filter),
    // sorted in deterministic ascending (id, array index) order.
    const nearbyEntries = [];
    const warehouseEntries = [];
    const producers = [];
    const consumers = [];
    const serviceSinks = [];
    const considerEntry = (entry) => {
      const b = entry.b;
      if (!b || b.stage !== 3) return;
      const pos = originOf(b);
      if (!pos) return;
      if (manhattan(origin.x, origin.y, pos.x, pos.y) > radius) return;
      if (!canReach(b)) return;
      nearbyEntries.push(entry);
      if (isStorageBuilding(b, state)) warehouseEntries.push(entry);
      if (serviceBufferAccepts(b)) serviceSinks.push(entry);
      const recipe = BUILDING_RECIPES[b.buildingId];
      if (!recipe) return;
      if (recipe.outputs && Object.keys(recipe.outputs).length > 0) producers.push(entry);
      if (recipe.inputs && Object.keys(recipe.inputs).length > 0) consumers.push(entry);
    };
    const nearbyIds = queryRadius(buildingIdx, origin.x, origin.y, radius);
    for (let i = 0; i < nearbyIds.length; i++) {
      const entry = buildingById.get(nearbyIds[i]);
      if (entry) considerEntry(entry);
    }
    for (let i = 0; i < unindexedBuildings.length; i++) {
      considerEntry(unindexedBuildings[i]);
    }
    sortById(nearbyEntries);
    sortById(warehouseEntries);
    sortById(producers);
    sortById(consumers);
    sortById(serviceSinks);
    const warehouses = warehouseEntries.map((e) => e.b);

    // Source available above reserve threshold and sink headroom below target threshold.
    const availableFrom = (from, resId) => {
      const have = stored(from, resId);
      if (!strict && !(sourceMinRatio > 0)) return have;
      const reserve = Math.floor(capOf(from) * sourceMinRatio);
      return Math.max(0, have - reserve);
    };

    const headroomFor = (to, resId) => {
      if (!canStoreResource(to, resId, state)) return 0;
      const room = roomFor(state, to, resId);
      if (!(room > 0)) return 0;
      let effRoom = room;
      const svcAccepts = serviceBufferAccepts(to);
      if (svcAccepts && Number.isFinite(svcAccepts[resId]) && svcAccepts[resId] > 0) {
        const resCap = svcAccepts[resId];
        const resTarget = (strict || sinkMaxRatio < 1) ? Math.floor(resCap * sinkMaxRatio) : resCap;
        effRoom = Math.min(effRoom, Math.max(0, resTarget - stored(to, resId)));
      } else if (strict || sinkMaxRatio < 1) {
        const target = Math.floor(capOf(to) * sinkMaxRatio);
        effRoom = Math.min(room, Math.max(0, target - stored(to, resId)));
      }
      if (usePhysical) {
        const inFlight = inFlightQtyForTarget(state, 'building', to.id, resId);
        effRoom = Math.max(0, effRoom - inFlight);
      }
      return effRoom;
    };

    const maxRoadSteps = Math.max(radius * 3, 48);

    // Move `want` units of `resId` from `from` to `to`, charging the office trucking budget
    // (or spawning a physical road-driving dispatch trip when physical dispatch is active).
    const move = (from, to, resId, want) => {
      if (budget <= 0 || !(want > 0)) return 0;
      if (!allowedTransfer(from, to, resId)) return 0;
      if (!canStoreResource(to, resId, state)) return 0;
      if (strict && (!canReach(from) || !canReach(to))) return 0;
      if (usePhysical) {
        if (freeTrucks <= 0) return 0;
        const perTruckCap = Math.min(budget, DEFAULT_TRUCK_CYCLE_CAPACITY);
        const qty = Math.min(want, budget, perTruckCap, availableFrom(from, resId), headroomFor(to, resId));
        if (!(qty > 0)) return 0;
        const fromPos = originOf(from);
        const toPos = originOf(to);
        if (!fromPos || !toPos) return 0;
        const officePos = { x: origin.x, y: origin.y, w: office.w, h: office.h };
        const sourceEp = { kind: 'building', id: from.id, x: fromPos.x, y: fromPos.y, w: from.w, h: from.h };
        const targetEp = { kind: 'building', id: to.id, x: toPos.x, y: toPos.y, w: to.w, h: to.h };
        const res = spawnDispatchTrip(state, {
          domain: 'do',
          officeId: office.id,
          ownerId: office.ownerId ?? null,
          vehicleType: 'dumper',
          role: 'cargo',
          officePos,
          source: sourceEp,
          target: targetEp,
          resId,
          qty,
          maxSteps: maxRoadSteps,
        });
        if (!res || !res.ok) return 0;
        freeTrucks--;
        budget -= qty;
        return qty;
      }
      const qty = Math.min(want, budget, availableFrom(from, resId), headroomFor(to, resId));
      if (!(qty > 0)) return 0;
      const got = addTo(state, to, resId, qty);
      if (got <= 0) return 0;
      takeFrom(from, resId, got);
      budget -= got;
      totalMoved += got;
      dist.moved[resId] = (dist.moved[resId] || 0) + got;
      dist.byOffice[officeKey] += got;
      return got;
    };

    // 1. Producers -> consumers that need the resource as an input and still have headroom.
    for (let ci = 0; ci < consumers.length; ci++) {
      if (budget <= 0) break;
      const consumer = consumers[ci].b;
      const recipe = BUILDING_RECIPES[consumer.buildingId];
      const inputKeys = Object.keys(recipe.inputs || {});
      for (let k = 0; k < inputKeys.length; k++) {
        if (budget <= 0) break;
        const resId = inputKeys[k];
        if (isConduitSupplied(state, consumer.id, resId)) continue;
        let need = headroomFor(consumer, resId);
        for (let pi = 0; pi < producers.length && need > 0 && budget > 0; pi++) {
          const producer = producers[pi].b;
          if (producer === consumer) continue;
          const out = BUILDING_RECIPES[producer.buildingId].outputs || {};
          if (!(out[resId] > 0)) continue;
          need -= move(producer, consumer, resId, need);
        }
      }
    }

    // 1b. Producer surplus -> shops in the office radius (citizenNeeds); shops beat warehouses for food/goods.
    if (needsEnabled(state)) {
      for (let pi = 0; pi < producers.length; pi++) {
        if (budget <= 0) break;
        const producer = producers[pi].b;
        const outKeys = Object.keys(BUILDING_RECIPES[producer.buildingId].outputs || {});
        for (let k = 0; k < outKeys.length; k++) {
          if (budget <= 0) break;
          const resId = outKeys[k];
          if (!SHOP_RESOURCES.includes(resId)) continue;
          let want = availableFrom(producer, resId);
          if (!(want > 0)) continue;
          const shops = findShopsNear(state, origin.x, origin.y, resId, radius);
          for (let si = 0; si < shops.length && want > 0 && budget > 0; si++) {
            if (!canReach(shops[si])) continue;
            want -= move(producer, shops[si], resId, want);
          }
        }
      }
    }

    // 1c. Producers -> service buffer sinks (repair_workshop parts, gas_station / fuel_depot fuel).
    for (let si = 0; si < serviceSinks.length; si++) {
      if (budget <= 0) break;
      const sink = serviceSinks[si].b;
      const accepts = serviceBufferAccepts(sink);
      if (!accepts) continue;
      const accKeys = Object.keys(accepts);
      for (let k = 0; k < accKeys.length; k++) {
        if (budget <= 0) break;
        const resId = accKeys[k];
        if (!(accepts[resId] > 0)) continue;
        if (isConduitSupplied(state, sink.id, resId)) continue;
        let need = headroomFor(sink, resId);
        for (let pi = 0; pi < producers.length && need > 0 && budget > 0; pi++) {
          const producer = producers[pi].b;
          if (producer === sink) continue;
          const out = BUILDING_RECIPES[producer.buildingId].outputs || {};
          if (!(out[resId] > 0)) continue;
          need -= move(producer, sink, resId, need);
        }
      }
    }

    // 2. Producer surplus -> warehouses (their own, larger per-resource cap).
    for (let pi = 0; pi < producers.length; pi++) {
      if (budget <= 0) break;
      const producer = producers[pi].b;
      const outKeys = Object.keys(BUILDING_RECIPES[producer.buildingId].outputs || {});
      for (let k = 0; k < outKeys.length; k++) {
        if (budget <= 0) break;
        const resId = outKeys[k];
        let want = availableFrom(producer, resId);
        for (let wi = 0; wi < warehouses.length && want > 0 && budget > 0; wi++) {
          if (isConduitSupplied(state, warehouses[wi].id, resId)) continue;
          want -= move(producer, warehouses[wi], resId, want);
        }
      }
    }

    // 3. Warehouses -> consumers that still need inputs.
    for (let ci = 0; ci < consumers.length; ci++) {
      if (budget <= 0) break;
      const consumer = consumers[ci].b;
      const inputKeys = Object.keys(BUILDING_RECIPES[consumer.buildingId].inputs || {});
      for (let k = 0; k < inputKeys.length; k++) {
        if (budget <= 0) break;
        const resId = inputKeys[k];
        if (isConduitSupplied(state, consumer.id, resId)) continue;
        let need = headroomFor(consumer, resId);
        for (let wi = 0; wi < warehouses.length && need > 0 && budget > 0; wi++) {
          need -= move(warehouses[wi], consumer, resId, need);
        }
      }
    }

    // 3b. Warehouses / typed storages -> service buffer sinks (repair_workshop steel/electronics, gas_station/fuel_depot fuel).
    for (let si = 0; si < serviceSinks.length; si++) {
      if (budget <= 0) break;
      const sink = serviceSinks[si].b;
      const accepts = serviceBufferAccepts(sink);
      if (!accepts) continue;
      const accKeys = Object.keys(accepts);
      for (let k = 0; k < accKeys.length; k++) {
        if (budget <= 0) break;
        const resId = accKeys[k];
        if (!(accepts[resId] > 0)) continue;
        if (isConduitSupplied(state, sink.id, resId)) continue;
        let need = headroomFor(sink, resId);
        for (let wi = 0; wi < warehouses.length && need > 0 && budget > 0; wi++) {
          if (warehouses[wi] === sink) continue;
          need -= move(warehouses[wi], sink, resId, need);
        }
      }
    }

    // 4. Explicit distRules sources -> sinks pass (covers custom routes such as warehouse -> warehouse/shop).
    if (sourceSet && sinkSet && budget > 0) {
      const explicitSources = nearbyEntries.filter((e) => sourceSet.has(e.b.id)).map((e) => e.b);
      const explicitSinks = nearbyEntries.filter((e) => sinkSet.has(e.b.id)).map((e) => e.b);
      for (let si = 0; si < explicitSources.length && budget > 0; si++) {
        const srcB = explicitSources[si];
        const stg = storageOf(srcB);
        if (!stg) continue;
        const resKeys = Object.keys(stg).sort();
        for (let rk = 0; rk < resKeys.length && budget > 0; rk++) {
          const resId = resKeys[rk];
          if (cargoSet && !cargoSet.has(resId)) continue;
          let want = availableFrom(srcB, resId);
          if (!(want > 0)) continue;
          for (let ti = 0; ti < explicitSinks.length && want > 0 && budget > 0; ti++) {
            const dstB = explicitSinks[ti];
            if (dstB === srcB) continue;
            if (isConduitSupplied(state, dstB.id, resId)) continue;
            want -= move(srcB, dstB, resId, want);
          }
        }
      }
    }
  }

  dist.lastCycleMoved = totalMoved;
  // The stockpile is the aggregate view of all building storages (warehouses included).
  recomputeStockpileAggregate(state);

  return {
    ran: true,
    moved: { ...dist.moved },
    totalMoved,
    byOffice: { ...dist.byOffice },
  };
}

/**
 * Read-only snapshot of the distribution stats for the UI (zeros when the system never ran).
 * @param {object} state game state
 * @returns {{enabled:boolean, moved:Record<string,number>, lastCycleMoved:number, byOffice:Record<string,number>}}
 */
export function getDistributionSnapshot(state) {
  const d = state && state.distribution && typeof state.distribution === 'object' ? state.distribution : null;
  const moved = d && d.moved && typeof d.moved === 'object' ? { ...d.moved } : {};
  const byOffice = d && d.byOffice && typeof d.byOffice === 'object' ? { ...d.byOffice } : {};
  return {
    enabled: distributionEnabled(state),
    moved,
    lastCycleMoved: d && typeof d.lastCycleMoved === 'number' ? d.lastCycleMoved : 0,
    byOffice,
  };
}

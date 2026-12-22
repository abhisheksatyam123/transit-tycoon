/**
 * Supply-Chain Rail & Freight Train Bridge (Round 18 Package 1).
 * Pure deterministic simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * Bridges completed supply-chain city buildings (`state.cityBuildings`) with nearby rail and truck
 * freight stations (`state.stations`), plus — only with the `physicalResources` setting on — ship
 * docks (all bulk resources) and airports (the light high-value `electronics` resource only):
 *  - Outgoing recipe outputs are pushed as real cargo packets into `station.cargo[cargoId]`
 *    via `addWaiting` so player freight trains and cargo trucks can physically haul them.
 *  - Incoming freight deliveries (`onStationSupplyDelivery`) credit, in priority order: an unfinished
 *    construction site that still needs the resource (`materialConstruction`, both storage modes), the
 *    nearest consuming recipe building (`state.supplyChain.stockpile`, or the building's own storage
 *    with `physicalResources` on), and finally a nearby warehouse (`distributionOffices` +
 *    `physicalResources`). Whatever a target cannot take overflows to the next one.
 *  - Nearby sites and warehouses also make a station accept their cargos in `syncSupplyStations`, so
 *    FREIGHT trains/trucks unload there. Warehouse stock is never loaded back onto a station (local
 *    distribution moves it to consumers instead), which would otherwise ping-pong the goods.
 *
 * Cargo ids: with `physicalResources` off the long-standing (lossy) `SUPPLY_TO_CARGO_MAP` is used
 * unchanged. With it on, `SUPPLY_TO_CARGO_MAP_EXACT` gives every supply resource its own cargo id
 * (bauxite is BAUX, never IORE) so a delivery is credited to exactly the resource that arrived.
 *
 * `state.supplyFreight` is initialized lazily only when bridged activity occurs, keeping
 * untouched baseline games completely unchanged.
 */
import { BUILDING_RECIPES } from '../../config/industry/supplyChain.js';
import { needsEnabled, shopAcceptsResource, shopResourcesForState, findShopNear, creditShop } from '../city/citizenNeeds.js';
import {
  ensureSupplyChain,
  MAX_STOCKPILE,
  SUPPLY_CYCLE_TICKS,
  creditBuildingStorage,
  physicalResourcesEnabled,
  recomputeStockpileAggregate,
} from './supplyChain.js';
import { isStorageBuilding, canStoreResource, freeStorageRoom } from './storage.js';
import {
  EXTENDED_SITE_RESOURCES,
  creditSite,
  findSiteNear,
  materialConstructionEnabled,
  siteAcceptsResource,
} from '../city/constructionSites.js';
import { distributionEnabled } from './distribution.js';
import { fuelEnabled, creditDepotFuel } from '../transport/vehicles/fuel.js';
import { FUEL_DEPOT_ID, GAS_STATION_ID, FUEL_BUILDING_BY_ID } from '../../config/city/fuelBuildings.js';
import { REPAIR_WORKSHOP_ID, SERVICE_BUILDING_BY_ID } from '../../config/city/serviceBuildings.js';
import { addWaiting, registerBridgedAcceptanceHook } from '../transport/stations/stations.js';
import { recordCommuterDelivery } from './workforce.js';

/** Manhattan tile radius from a city building anchor to a bridged station (rail/truck, or dock/airport when on). */
export const BRIDGE_RADIUS = 6;

/** Maximum waiting cargo units pushed onto a bridged station per cargo type. */
export const MAX_BRIDGE_WAITING = 240;

/**
 * Mapping from supply-chain resource IDs (`js/config/industry/supplyChain.js`)
 * to real game cargo IDs (`js/config/industry/cargos.js`).
 */
export const SUPPLY_TO_CARGO_MAP = Object.freeze({
  iron_ore: 'IORE',
  bauxite: 'IORE',
  coal: 'COAL',
  crops: 'GRAI',
  steel: 'STEL',
  aluminum: 'STEL',
  concrete: 'BMAT',
  electronics: 'GOOD',
  packaged_food: 'FOOD',
  vehicles: 'GOOD',
  consumer_goods: 'GOOD',
  // Wave 4 Track B: secondary resources mapped to classic freight cargos
  gravel: 'STON',
  wood: 'WOOD',
  boards: 'WOOD',
  bricks: 'BMAT',
  cement: 'BMAT',
  crude_oil: 'OIL',
  bitumen: 'OIL',
  asphalt: 'BMAT',
  chemicals: 'GOOD',
  clothes: 'GOOD',
  robotics: 'GOOD',
});

/**
 * Reverse mapping from real cargo IDs (`js/config/industry/cargos.js`) to candidate
 * supply-chain resource IDs (`js/config/industry/supplyChain.js`), ordered with the
 * primary resource first for deterministic freight delivery matching.
 */
export const CARGO_TO_SUPPLY_MAP = Object.freeze({
  IORE: Object.freeze(['iron_ore', 'bauxite']),
  COAL: Object.freeze(['coal']),
  GRAI: Object.freeze(['crops']),
  STEL: Object.freeze(['steel', 'aluminum']),
  BMAT: Object.freeze(['concrete', 'bricks', 'cement', 'asphalt']),
  FOOD: Object.freeze(['packaged_food']),
  GOOD: Object.freeze(['consumer_goods', 'electronics', 'vehicles', 'clothes', 'chemicals', 'robotics']),
  STON: Object.freeze(['gravel']),
  WOOD: Object.freeze(['wood', 'boards']),
  OIL: Object.freeze(['crude_oil', 'bitumen']),
});

/**
 * Exact resource -> cargo mapping (R3.1), used only while the `physicalResources` setting is on.
 * Every supply-chain resource gets its own cargo id, so the reverse map below is one-to-one and a
 * delivered cargo can never be credited as a different resource. The cargo definitions live in
 * `SUPPLY_ONLY_CARGOS` in `js/config/industry/cargos.js` (outside `CARGOS`, so classic tables are unchanged).
 */
export const SUPPLY_TO_CARGO_MAP_EXACT = Object.freeze({
  iron_ore: 'IORE',
  bauxite: 'BAUX',
  coal: 'COAL',
  crops: 'GRAI',
  steel: 'STEL',
  aluminum: 'ALUM',
  concrete: 'CONC',
  electronics: 'ELEC',
  packaged_food: 'FOOD',
  vehicles: 'VEHI',
  consumer_goods: 'CGDS',
  water: 'WATR',
  sewage: 'SWGE',
  fuel: 'FUEL',
  // Wave 4 Track B: exact 1-to-1 cargo IDs for all 10 secondary resources
  gravel: 'GRVL',
  wood: 'WOOD',
  boards: 'BORD',
  bricks: 'BRCK',
  cement: 'CMNT',
  crude_oil: 'OIL',
  bitumen: 'BITU',
  asphalt: 'ASPH',
  chemicals: 'CHEM',
  clothes: 'CLTH',
  robotics: 'ROBO',
});

/** One-to-one reverse of `SUPPLY_TO_CARGO_MAP_EXACT` (a single candidate resource per cargo). */
export const CARGO_TO_SUPPLY_MAP_EXACT = Object.freeze({
  IORE: Object.freeze(['iron_ore']),
  BAUX: Object.freeze(['bauxite']),
  COAL: Object.freeze(['coal']),
  GRAI: Object.freeze(['crops']),
  STEL: Object.freeze(['steel']),
  ALUM: Object.freeze(['aluminum']),
  CONC: Object.freeze(['concrete']),
  ELEC: Object.freeze(['electronics']),
  FOOD: Object.freeze(['packaged_food']),
  VEHI: Object.freeze(['vehicles']),
  CGDS: Object.freeze(['consumer_goods']),
  WATR: Object.freeze(['water']),
  SWGE: Object.freeze(['sewage']),
  FUEL: Object.freeze(['fuel']),
  GRVL: Object.freeze(['gravel']),
  WOOD: Object.freeze(['wood']),
  BORD: Object.freeze(['boards']),
  BRCK: Object.freeze(['bricks']),
  CMNT: Object.freeze(['cement']),
  OIL: Object.freeze(['crude_oil']),
  BITU: Object.freeze(['bitumen']),
  ASPH: Object.freeze(['asphalt']),
  CHEM: Object.freeze(['chemicals']),
  CLTH: Object.freeze(['clothes']),
  ROBO: Object.freeze(['robotics']),
});

/**
 * Supply resources an airport may bridge. Aircraft carry only light, high-value goods, so airports
 * are limited to electronics (`ELEC`); bulk resources stay on rail, road and ship.
 */
export const AIR_FREIGHT_RESOURCES = Object.freeze(['electronics', 'robotics']);

/** The resource -> cargo map in force for this state (exact only with `physicalResources` on). */
export function supplyCargoMap(state) {
  return physicalResourcesEnabled(state) ? SUPPLY_TO_CARGO_MAP_EXACT : SUPPLY_TO_CARGO_MAP;
}

/** The cargo -> resource map in force for this state (exact only with `physicalResources` on). */
export function cargoSupplyMap(state) {
  return physicalResourcesEnabled(state) ? CARGO_TO_SUPPLY_MAP_EXACT : CARGO_TO_SUPPLY_MAP;
}

/** Lazily initialize `state.supplyFreight` stats container. */
function ensureSupplyFreight(state) {
  if (!state.supplyFreight || typeof state.supplyFreight !== 'object') {
    state.supplyFreight = {
      bridgedStations: 0,
      totalLoadedToRail: 0,
      totalDeliveredFromRail: 0,
    };
    return state.supplyFreight;
  }
  const sf = state.supplyFreight;
  if (typeof sf.bridgedStations !== 'number') sf.bridgedStations = 0;
  if (typeof sf.totalLoadedToRail !== 'number') sf.totalLoadedToRail = 0;
  if (typeof sf.totalDeliveredFromRail !== 'number') sf.totalDeliveredFromRail = 0;
  return sf;
}

/** True when a station has rail or truck freight capability. */
function isFreightStation(st) {
  if (!st || typeof st !== 'object') return false;
  if (st.kinds && typeof st.kinds === 'object') {
    return !!(st.kinds.rail || st.kinds.truck);
  }
  if (Array.isArray(st.tiles) && st.tiles.length > 0) {
    for (let i = 0; i < st.tiles.length; i++) {
      const t = st.tiles[i];
      if (t && (t.kind === 'rail' || t.kind === 'truck')) return true;
    }
  }
  return false;
}

/** True when a station has a ship dock tile (`kind: 'dock'`). */
function isDockStation(st) {
  if (!st || typeof st !== 'object') return false;
  if (st.kinds && typeof st.kinds === 'object' && st.kinds.dock) return true;
  if (Array.isArray(st.tiles)) {
    for (let i = 0; i < st.tiles.length; i++) {
      const t = st.tiles[i];
      if (t && t.kind === 'dock') return true;
    }
  }
  return false;
}

/** True when a station has an airport tile (`kind: 'airport'`). */
function isAirportStation(st) {
  if (!st || typeof st !== 'object') return false;
  if (st.kinds && typeof st.kinds === 'object' && st.kinds.airport) return true;
  if (Array.isArray(st.tiles)) {
    for (let i = 0; i < st.tiles.length; i++) {
      const t = st.tiles[i];
      if (t && t.kind === 'airport') return true;
    }
  }
  return false;
}

/**
 * How a station may be bridged: 'rail' (rail or truck, always allowed), 'dock' (ships, only with
 * `physicalResources` on), 'air' (airports, only with `physicalResources` on and only electronics),
 * or null when the station is not bridged. Rail/truck wins over dock and dock over airport for a
 * merged station, keeping the classic freight semantics.
 */
function bridgeStationMode(st, physical) {
  if (isFreightStation(st)) return 'rail';
  if (!physical) return null;
  if (isDockStation(st)) return 'dock';
  if (isAirportStation(st)) return 'air';
  return null;
}

/** True when a station is part of the supply-freight bridge under `physical`.
 * @param {object} st station record
 * @param {boolean} physical the `physicalResources` setting state
 */
export function isBridgeStation(st, physical = false) {
  return bridgeStationMode(st, physical) !== null;
}

/** Tile kinds whose distance to the building counts for a bridge mode. */
function bridgeTileKinds(mode) {
  if (mode === 'dock') return ['dock'];
  if (mode === 'air') return ['airport'];
  return null; // null = classic rail/truck filter
}

/** Extract anchor coordinates `(x, y)` of a city building record. */
function buildingAnchor(b) {
  if (!b || typeof b !== 'object') return null;
  const x = typeof b.originX === 'number' ? b.originX : (typeof b.x === 'number' ? b.x : null);
  const y = typeof b.originY === 'number' ? b.originY : (typeof b.y === 'number' ? b.y : null);
  if (x === null || y === null) return null;
  return { x, y };
}

/**
 * Compute minimum Manhattan distance from `(bx, by)` to a bridged station's relevant tiles
 * (falling back to `(st.x, st.y)` when `st.tiles` is empty). With `kinds` null the classic
 * rail/truck tile filter applies; otherwise only tiles of the given kinds count.
 */
function stationManhattanDist(st, bx, by, kinds = null) {
  if (Array.isArray(st.tiles) && st.tiles.length > 0) {
    let best = Infinity;
    for (let i = 0; i < st.tiles.length; i++) {
      const t = st.tiles[i];
      if (!t || typeof t.x !== 'number' || typeof t.y !== 'number') continue;
      if (kinds ? !kinds.includes(t.kind) : (t.kind && t.kind !== 'rail' && t.kind !== 'truck')) continue;
      const d = Math.abs(t.x - bx) + Math.abs(t.y - by);
      if (d < best) best = d;
    }
    if (best < Infinity) return best;
  }
  if (typeof st.x === 'number' && typeof st.y === 'number') {
    return Math.abs(st.x - bx) + Math.abs(st.y - by);
  }
  return Infinity;
}

/**
 * Nearest bridged freight station to a building anchor, within `BRIDGE_RADIUS`.
 * Deterministic tie-break: shorter distance, then lower station id, then lower array index.
 */
function nearestFreightEntry(freightStations, anchor, radius = BRIDGE_RADIUS) {
  let bestEntry = null;
  let bestDist = Infinity;
  for (let j = 0; j < freightStations.length; j++) {
    const entry = freightStations[j];
    const d = stationManhattanDist(entry.st, anchor.x, anchor.y, entry.kinds);
    if (d > radius) continue;
    if (
      d < bestDist ||
      (d === bestDist && bestEntry &&
        (((entry.st.id ?? Infinity) < (bestEntry.st.id ?? Infinity)) ||
         ((entry.st.id ?? Infinity) === (bestEntry.st.id ?? Infinity) && entry.order < bestEntry.order)))
    ) {
      bestDist = d;
      bestEntry = entry;
    }
  }
  return bestEntry;
}

/**
 * Tile points of a station that count for a bridge mode. With `kinds` null the classic rail/truck
 * filter applies; the station anchor is the fallback when no tile matches (as in
 * `stationManhattanDist`).
 */
function stationTilePoints(st, kinds) {
  const out = [];
  if (st && Array.isArray(st.tiles)) {
    for (let i = 0; i < st.tiles.length; i++) {
      const t = st.tiles[i];
      if (!t || typeof t.x !== 'number' || typeof t.y !== 'number') continue;
      if (kinds ? !kinds.includes(t.kind) : (t.kind && t.kind !== 'rail' && t.kind !== 'truck')) continue;
      out.push(t);
    }
  }
  if (out.length === 0 && st && typeof st.x === 'number' && typeof st.y === 'number') {
    out.push({ x: st.x, y: st.y });
  }
  return out;
}

/**
 * Call `findAt(x, y)` once per relevant station tile and keep the building nearest to the station,
 * using the min-over-tiles metric of `stationManhattanDist` (a multi-tile station is as close as its
 * closest tile). Deterministic: lower station distance wins, then lower building id.
 */
function findNearestToStation(station, radius, kinds, findAt) {
  const pts = stationTilePoints(station, kinds);
  let best = null;
  let bestDist = Infinity;
  let bestId = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const found = findAt(pts[i].x, pts[i].y);
    if (!found) continue;
    const anchor = buildingAnchor(found);
    if (!anchor) continue;
    const d = stationManhattanDist(station, anchor.x, anchor.y, kinds);
    if (d > radius) continue;
    const id = typeof found.id === 'number' ? found.id : Infinity;
    if (d < bestDist || (d === bestDist && id < bestId)) {
      best = found;
      bestDist = d;
      bestId = id;
    }
  }
  return best;
}

/** Stored quantity of `resId` in a warehouse's own storage (0 when absent). */
function warehouseStored(building, resId) {
  const s = building && building.storage;
  if (!s || typeof s !== 'object') return 0;
  const qty = s[resId];
  return typeof qty === 'number' && qty > 0 ? qty : 0;
}

/**
 * Nearest completed warehouse with free room for `resId`, within `radius` Manhattan tiles of the
 * reference point `(x, y)` measured from the building origin. Ties go to the lower building id.
 * Warehouses are plain `buildingId === 'warehouse'` records with per-resource `storageCap`.
 *
 * @param {object} state game state
 * @param {number|null} x reference tile x (null = lowest id)
 * @param {number|null} y reference tile y
 * @param {string} resId supply-chain resource id
 * @param {number} [radius=Infinity] maximum Manhattan distance
 * @returns {object|null} the matching warehouse building record
 */
/**
 * Nearest finished fuel depot with free room, within `radius` Manhattan tiles of (x, y).
 *
 * @param {object} state game state
 * @param {number} x origin tile x
 * @param {number} y origin tile y
 * @param {number} [radius] Manhattan radius in tiles
 * @returns {object|null} the depot building record
 */
/** True when `b` is a completed or placed fuel refuel station (`fuel_depot` or `gas_station`). */
function isFuelRefuelBuilding(b) {
  return Boolean(b && (b.buildingId === FUEL_DEPOT_ID || b.buildingId === GAS_STATION_ID));
}

/** Return the accepted parts buffer map (`{ steel: 60, electronics: 40 }`) for a `repair_workshop`, or null. */
function repairWorkshopAccepts(b) {
  if (!b || b.buildingId !== REPAIR_WORKSHOP_ID) return null;
  const spec = SERVICE_BUILDING_BY_ID[REPAIR_WORKSHOP_ID];
  return (spec && spec.accepts && typeof spec.accepts === 'object') ? spec.accepts : null;
}

export function findFuelDepotNear(state, x, y, radius = BRIDGE_RADIUS) {
  const buildings = state && Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  let best = null;
  let bestD = Infinity;
  let bestId = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || !isFuelRefuelBuilding(b)) continue;
    const spec = FUEL_BUILDING_BY_ID[b.buildingId];
    const cap = b.storageCap || (spec && spec.storageCap) || 0;
    const stored = b.storage && typeof b.storage.fuel === 'number' ? b.storage.fuel : 0;
    if (cap > 0 && stored >= cap) continue;
    const anchor = buildingAnchor(b);
    if (!anchor) continue;
    const d = Math.abs(anchor.x - x) + Math.abs(anchor.y - y);
    if (!Number.isFinite(d) || d > radius) continue;
    const id = typeof b.id === 'number' ? b.id : Infinity;
    if (d < bestD || (d === bestD && id < bestId)) {
      bestD = d;
      bestId = id;
      best = b;
    }
  }
  return best;
}

/**
 * Nearest completed `repair_workshop` with free room for `resId` (`steel` or `electronics`),
 * within `radius` Manhattan tiles of `(x, y)` using `buildingAnchor(b)`.
 */
export function findRepairWorkshopNear(state, x, y, resId, radius = BRIDGE_RADIUS) {
  const buildings = state && Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  if (!buildings.length || !resId) return null;
  let best = null;
  let bestD = Infinity;
  let bestId = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== REPAIR_WORKSHOP_ID) continue;
    const accepts = repairWorkshopAccepts(b);
    const resCap = accepts && Number.isFinite(accepts[resId]) ? accepts[resId] : 0;
    if (!(resCap > 0)) continue;
    const stored = b.storage && typeof b.storage[resId] === 'number' ? b.storage[resId] : 0;
    if (stored >= resCap) continue;
    if (!(freeStorageRoom(b, resId, state) > 0)) continue;
    const anchor = buildingAnchor(b);
    if (!anchor) continue;
    const d = Math.abs(anchor.x - x) + Math.abs(anchor.y - y);
    if (!Number.isFinite(d) || d > radius) continue;
    const id = typeof b.id === 'number' ? b.id : Infinity;
    if (d < bestD || (d === bestD && id < bestId)) {
      bestD = d;
      bestId = id;
      best = b;
    }
  }
  return best;
}

/** Credit up to `qty` units of an accepted repair part (`steel` / `electronics`) into a `repair_workshop`. */
export function creditRepairWorkshop(state, building, resId, qty) {
  const add = Number(qty);
  if (!building || !resId || !Number.isFinite(add) || add <= 0) return 0;
  const accepts = repairWorkshopAccepts(building);
  const resCap = accepts && Number.isFinite(accepts[resId]) ? accepts[resId] : 0;
  if (!(resCap > 0)) return 0;
  const prev = building.storage && typeof building.storage[resId] === 'number' && building.storage[resId] > 0
    ? building.storage[resId]
    : 0;
  const resRoom = Math.max(0, resCap - prev);
  const totalRoom = freeStorageRoom(building, resId, state);
  const got = Math.min(resRoom, totalRoom, add);
  if (!(got > 0)) return 0;
  if (!building.storage || typeof building.storage !== 'object') building.storage = {};
  building.storage[resId] = prev + got;
  return got;
}

export function findWarehouseNear(state, x, y, resId, radius = Infinity) {
  const buildings = state && Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  if (!buildings.length || !resId) return null;
  const hasPoint = typeof x === 'number' && typeof y === 'number';
  const limit = typeof radius === 'number' ? radius : Infinity;
  let best = null;
  let bestDist = Infinity;
  let bestId = Infinity;
  let bestOrder = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || !isStorageBuilding(b, state)) continue;
    if (!canStoreResource(b, resId, state)) continue;
    if (!(freeStorageRoom(b, resId, state) > 0)) continue;
    const id = typeof b.id === 'number' ? b.id : Infinity;
    if (!hasPoint) {
      if (id < bestId || (id === bestId && i < bestOrder)) {
        best = b;
        bestId = id;
        bestOrder = i;
      }
      continue;
    }
    const anchor = buildingAnchor(b);
    if (!anchor) continue;
    const d = Math.abs(anchor.x - x) + Math.abs(anchor.y - y);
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
 * Add up to `qty` units of `resId` to a warehouse's own storage, capped at its `storageCap`
 * (WAREHOUSE_CAP for the standard warehouse). Returns the units actually stored.
 *
 * @param {object} building warehouse building record
 * @param {string} resId supply-chain resource id
 * @param {number} qty units offered
 * @returns {number} units accepted
 */
export function creditWarehouseStorage(building, resId, qty, state = null) {
  if (!building || !resId) return 0;
  const add = Number(qty);
  if (!Number.isFinite(add) || add <= 0) return 0;
  if (!canStoreResource(building, resId, state)) return 0;
  const room = freeStorageRoom(building, resId, state);
  if (!(room > 0)) return 0;
  const got = Math.min(room, add);
  const prev = warehouseStored(building, resId);
  if (!building.storage || typeof building.storage !== 'object') building.storage = {};
  building.storage[resId] = prev + got;
  return got;
}

/**
 * Deterministically sync completed supply-chain city buildings with nearby
 * rail and truck stations on `state.tick % 24 === 0` (or when `opts.force` is true).
 *
 * Pushes outgoing recipe output units (capped at `MAX_BRIDGE_WAITING` per cargo)
 * into `station.cargo[cargoId]` via `addWaiting`, and marks consumed input cargos
 * as accepted on the bridged station so freight trains/trucks can unload there.
 * With the `physicalResources` setting on it moves only the building's real stored
 * stock (never conjures recipe quantities) and decrements that storage.
 *
 * @param {object} state game state
 * @param {{force?:boolean}|null} [opts=null]
 * @returns {{ran:boolean, bridgedStations:number, loaded:number}}
 */
export function syncSupplyStations(state, opts = null) {
  if (!state) return { ran: false, bridgedStations: 0, loaded: 0 };

  const force = !!(opts && opts.force);
  const tick = typeof state.tick === 'number' ? state.tick : 0;
  if (!force && tick % SUPPLY_CYCLE_TICKS !== 0) {
    return { ran: false, bridgedStations: 0, loaded: 0 };
  }

  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const stations = Array.isArray(state.stations) ? state.stations : [];

  const useStorage = physicalResourcesEnabled(state);

  // Rail/truck stops bridge in every mode. With physical resources on, ship docks (all bulk
  // resources) and airports (electronics only) join in; with it off they are ignored exactly as before.
  const freightStations = [];
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const mode = bridgeStationMode(st, useStorage);
    if (mode) freightStations.push({ st, order: i, mode, kinds: bridgeTileKinds(mode) });
  }

  if (buildings.length === 0 || freightStations.length === 0) {
    if (state.supplyFreight) state.supplyFreight.bridgedStations = 0;
    return { ran: false, bridgedStations: 0, loaded: 0 };
  }

  const bridgedSet = new Set();
  let totalLoaded = 0;
  const toCargo = useStorage ? SUPPLY_TO_CARGO_MAP_EXACT : SUPPLY_TO_CARGO_MAP;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const recipe = BUILDING_RECIPES[b.buildingId];
    if (!recipe) continue;
    const anchor = buildingAnchor(b);
    if (!anchor) continue;

    // Find nearest freight station within BRIDGE_RADIUS (deterministic tie-break by id then index)
    const bestEntry = nearestFreightEntry(freightStations, anchor);
    if (!bestEntry) continue;

    const st = bestEntry.st;
    const air = bestEntry.mode === 'air';

    if (!st.cargo || typeof st.cargo !== 'object') st.cargo = {};
    if (!st.accepts || typeof st.accepts !== 'object') st.accepts = {};

    // Push outgoing recipe outputs onto the bridged station
    let usesStation = false;
    const outputs = recipe.outputs || {};
    const outKeys = Object.keys(outputs);
    for (let k = 0; k < outKeys.length; k++) {
      const resId = outKeys[k];
      // Airports carry only light, high-value goods (electronics), never bulk resources.
      if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
      const cargoId = toCargo[resId];
      if (!cargoId) continue;
      let qty;
      if (useStorage) {
        // Physical resources: only real stock held by the building can be loaded (never conjured).
        qty = b.storage && typeof b.storage === 'object' ? (b.storage[resId] || 0) : 0;
        if (!(qty > 0)) continue;
      } else {
        qty = outputs[resId];
        if (!(qty > 0)) continue;
      }
      usesStation = true;
      const added = addWaiting(st, cargoId, qty, anchor.x, anchor.y, tick, MAX_BRIDGE_WAITING);
      if (useStorage && added > 0) {
        b.storage[resId] = Math.max(0, (b.storage[resId] || 0) - added);
      }
      totalLoaded += added;
    }

    // Mark consumed input cargos as accepted so freight trains/trucks can unload at this station
    const inputs = recipe.inputs || {};
    const inKeys = Object.keys(inputs);
    for (let k = 0; k < inKeys.length; k++) {
      const resId = inKeys[k];
      if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
      const cargoId = toCargo[resId];
      if (cargoId) {
        st.accepts[cargoId] = true;
        usesStation = true;
      }
    }

    // Only count a station as bridged when this building really feeds/fills it (a dock or airport
    // can be in range of a building whose resource it cannot handle).
    if (usesStation) bridgedSet.add(st.id != null ? st.id : `idx:${bestEntry.order}`);
  }

  // Physical resources: nearby construction sites and warehouses also make a station accept the
  // cargos they can take, so freight trains/trucks unload there (sites first in delivery priority;
  // see onStationSupplyDelivery). Warehouses are never *loaded* onto stations here: their stock is
  // moved to consumers by `tickDistribution`, so pushing it to a station would ping-pong the goods.
  if (useStorage) {
    const sitesOn = materialConstructionEnabled(state);
    const warehousesOn = distributionEnabled(state);
    if (sitesOn || warehousesOn) {
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (!b) continue;
        const isWarehouse = warehousesOn && b.stage === 3 && isStorageBuilding(b, state);
        const isSite = sitesOn && b.stage !== 3 && !!b.site;
        if (!isWarehouse && !isSite) continue;
        const anchor = buildingAnchor(b);
        if (!anchor) continue;
        // Sites use the same reach as delivery (BRIDGE_RADIUS + 3, footprint slack); warehouses BRIDGE_RADIUS
        const bestEntry = nearestFreightEntry(freightStations, anchor, isSite ? BRIDGE_RADIUS + 3 : BRIDGE_RADIUS);
        if (!bestEntry) continue;

        const st = bestEntry.st;
        const air = bestEntry.mode === 'air';
        if (!st.accepts || typeof st.accepts !== 'object') st.accepts = {};
        let usesStation = false;

        if (isWarehouse) {
          // A storage building accepts only resources compatible with its storage class.
          const resKeys = Object.keys(toCargo);
          for (let k = 0; k < resKeys.length; k++) {
            const resId = resKeys[k];
            if (!canStoreResource(b, resId, state)) continue;
            if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
            st.accepts[toCargo[resId]] = true;
            usesStation = true;
          }
        } else {
          // Only the resources the site still needs, ordered by EXTENDED_SITE_RESOURCES (plus any extra required keys).
          const required = b.site && b.site.required ? b.site.required : {};
          const reqKeys = Object.keys(required);
          const ordered = [];
          for (let k = 0; k < EXTENDED_SITE_RESOURCES.length; k++) {
            const resId = EXTENDED_SITE_RESOURCES[k];
            if (Object.prototype.hasOwnProperty.call(required, resId)) ordered.push(resId);
          }
          for (let k = 0; k < reqKeys.length; k++) {
            if (!EXTENDED_SITE_RESOURCES.includes(reqKeys[k])) ordered.push(reqKeys[k]);
          }
          for (let k = 0; k < ordered.length; k++) {
            const resId = ordered[k];
            if (!siteAcceptsResource(state, b, resId)) continue;
            if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
            const cargoId = toCargo[resId];
            if (!cargoId) continue;
            st.accepts[cargoId] = true;
            usesStation = true;
          }
        }

        if (usesStation) bridgedSet.add(st.id != null ? st.id : `idx:${bestEntry.order}`);
      }
    }
  }

  // R11 + Wave 18 fuelSupply: a station near a finished fuel depot or gas station accepts FUEL so tankers can unload into it.
  // Depots and gas stations are delivery targets without a recipe (see simulation/transport/vehicles/fuel.js creditDepotFuel), like warehouses.
  if (useStorage && fuelEnabled(state)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.stage !== 3 || !isFuelRefuelBuilding(b)) continue;
      const anchor = buildingAnchor(b);
      if (!anchor) continue;
      const entry = nearestFreightEntry(freightStations, anchor, BRIDGE_RADIUS);
      if (!entry || entry.mode === 'air') continue;
      const cargoId = toCargo.fuel;
      if (!cargoId) continue;
      const st = entry.st;
      if (!st.accepts || typeof st.accepts !== 'object') st.accepts = {};
      st.accepts[cargoId] = true;
      bridgedSet.add(st.id != null ? st.id : `idx:${entry.order}`);
    }
  }

  // Wave 18/19 repair_workshop: a station near a finished repair workshop accepts its repair parts (steel, electronics).
  if (useStorage) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.stage !== 3 || b.buildingId !== REPAIR_WORKSHOP_ID) continue;
      const accepts = repairWorkshopAccepts(b);
      if (!accepts) continue;
      const anchor = buildingAnchor(b);
      if (!anchor) continue;
      const entry = nearestFreightEntry(freightStations, anchor, BRIDGE_RADIUS);
      if (!entry) continue;
      const st = entry.st;
      const air = entry.mode === 'air';
      if (!st.accepts || typeof st.accepts !== 'object') st.accepts = {};
      let used = false;
      const partKeys = Object.keys(accepts);
      for (let k = 0; k < partKeys.length; k++) {
        const resId = partKeys[k];
        if (!(accepts[resId] > 0)) continue;
        if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
        const cargoId = toCargo[resId];
        if (!cargoId) continue;
        st.accepts[cargoId] = true;
        used = true;
      }
      if (used) bridgedSet.add(st.id != null ? st.id : `idx:${entry.order}`);
    }
  }

  // Shops (citizenNeeds): a station near a shop accepts the shop's active resources so trucks can unload.
  if (useStorage && needsEnabled(state)) {
    const shopRes = shopResourcesForState(state);
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.stage !== 3) continue;
      if (!shopRes.some((r) => shopAcceptsResource(state, b, r))) continue;
      const anchor = buildingAnchor(b);
      if (!anchor) continue;
      const entry = nearestFreightEntry(freightStations, anchor, BRIDGE_RADIUS);
      if (!entry) continue;
      const st = entry.st;
      const air = entry.mode === 'air';
      if (!st.accepts || typeof st.accepts !== 'object') st.accepts = {};
      let used = false;
      for (let k = 0; k < shopRes.length; k++) {
        const resId = shopRes[k];
        if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
        const cargoId = toCargo[resId];
        if (!cargoId) continue;
        st.accepts[cargoId] = true;
        used = true;
      }
      if (used) bridgedSet.add(st.id != null ? st.id : `idx:${entry.order}`);
    }
  }

  if (bridgedSet.size === 0) {
    if (state.supplyFreight) state.supplyFreight.bridgedStations = 0;
    return { ran: true, bridgedStations: 0, loaded: 0 };
  }

  if (useStorage) recomputeStockpileAggregate(state);

  const sf = ensureSupplyFreight(state);
  sf.bridgedStations = bridgedSet.size;
  sf.totalLoadedToRail += totalLoaded;

  return {
    ran: true,
    bridgedStations: sf.bridgedStations,
    loaded: totalLoaded,
  };
}

/**
 * Closest completed recipe building within `BRIDGE_RADIUS` of `station` that consumes one of the
 * candidate supply resources, in the classic deterministic order (distance, candidate index, array
 * index). Capacity is not considered here: the caller credits the returned building's storage and
 * overflows what it cannot take.
 *
 * @returns {{resId:string, building:object}|null}
 */
/**
 * Reapply bridged supply-chain cargo acceptances for a single station `st` without pushing cargo.
 * Called by `simulation/transport/stations/stations.js:recomputeAcceptance` so catchment recomputes never wipe bridged acceptances
 * or trigger spurious acceptance-change alerts.
 */
export function applyBridgedAcceptance(state, st) {
  if (!state || !st) return;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  if (buildings.length === 0) return;
  const useStorage = physicalResourcesEnabled(state);
  const mode = bridgeStationMode(st, useStorage);
  if (!mode) return;

  const stations = Array.isArray(state.stations) ? state.stations : [];
  const freightStations = [];
  let hasTarget = false;
  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    const m = bridgeStationMode(s, useStorage);
    if (m) {
      freightStations.push({ st: s, order: i, mode: m, kinds: bridgeTileKinds(m) });
      if (s === st) hasTarget = true;
    }
  }
  if (!hasTarget) {
    freightStations.push({ st, order: stations.length, mode, kinds: bridgeTileKinds(mode) });
  }

  const toCargo = useStorage ? SUPPLY_TO_CARGO_MAP_EXACT : SUPPLY_TO_CARGO_MAP;
  const air = mode === 'air';
  if (!st.accepts || typeof st.accepts !== 'object') st.accepts = {};

  const sitesOn = useStorage && materialConstructionEnabled(state);
  const warehousesOn = useStorage && distributionEnabled(state);
  const fuelOn = useStorage && fuelEnabled(state);
  const shopsOn = useStorage && needsEnabled(state);
  const shopRes = shopsOn ? shopResourcesForState(state) : null;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b) continue;
    const anchor = buildingAnchor(b);
    if (!anchor) continue;

    if (b.stage === 3) {
      const recipe = BUILDING_RECIPES[b.buildingId];
      if (recipe && recipe.inputs) {
        const entry = nearestFreightEntry(freightStations, anchor);
        if (entry && entry.st === st) {
          for (const resId of Object.keys(recipe.inputs)) {
            if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
            const cargoId = toCargo[resId];
            if (cargoId) st.accepts[cargoId] = true;
          }
        }
      }

      if (warehousesOn && isStorageBuilding(b, state)) {
        const entry = nearestFreightEntry(freightStations, anchor, BRIDGE_RADIUS);
        if (entry && entry.st === st) {
          for (const resId of Object.keys(toCargo)) {
            if (!canStoreResource(b, resId, state)) continue;
            if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
            st.accepts[toCargo[resId]] = true;
          }
        }
      }

      if (fuelOn && isFuelRefuelBuilding(b)) {
        const entry = nearestFreightEntry(freightStations, anchor, BRIDGE_RADIUS);
        if (entry && entry.st === st && !air && toCargo.fuel) {
          st.accepts[toCargo.fuel] = true;
        }
      }

      if (useStorage && b.buildingId === REPAIR_WORKSHOP_ID) {
        const accepts = repairWorkshopAccepts(b);
        if (accepts) {
          const entry = nearestFreightEntry(freightStations, anchor, BRIDGE_RADIUS);
          if (entry && entry.st === st) {
            for (const resId of Object.keys(accepts)) {
              if (!(accepts[resId] > 0)) continue;
              if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
              const cargoId = toCargo[resId];
              if (cargoId) st.accepts[cargoId] = true;
            }
          }
        }
      }

      if (shopsOn && shopRes && shopRes.some((r) => shopAcceptsResource(state, b, r))) {
        const entry = nearestFreightEntry(freightStations, anchor, BRIDGE_RADIUS);
        if (entry && entry.st === st) {
          for (const resId of shopRes) {
            if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
            const cargoId = toCargo[resId];
            if (cargoId) st.accepts[cargoId] = true;
          }
        }
      }
    } else if (sitesOn && b.site) {
      const entry = nearestFreightEntry(freightStations, anchor, BRIDGE_RADIUS + 3);
      if (entry && entry.st === st) {
        const required = b.site.required || {};
        for (const resId of Object.keys(required)) {
          if (!siteAcceptsResource(state, b, resId)) continue;
          if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
          const cargoId = toCargo[resId];
          if (cargoId) st.accepts[cargoId] = true;
        }
      }
    }
  }
}

registerBridgedAcceptanceHook(applyBridgedAcceptance);

function findDeliveryConsumer(state, station, candidates, kinds = null) {
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  if (buildings.length === 0) return null;
  let bestMatch = null;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const recipe = BUILDING_RECIPES[b.buildingId];
    if (!recipe || !recipe.inputs) continue;
    const anchor = buildingAnchor(b);
    if (!anchor) continue;

    const dist = stationManhattanDist(station, anchor.x, anchor.y, kinds);
    if (dist > BRIDGE_RADIUS) continue;

    for (let c = 0; c < candidates.length; c++) {
      const resId = candidates[c];
      if (!(recipe.inputs[resId] > 0)) continue;
      if (
        !bestMatch ||
        dist < bestMatch.dist ||
        (dist === bestMatch.dist && c < bestMatch.candIdx) ||
        (dist === bestMatch.dist && c === bestMatch.candIdx && i < bestMatch.order)
      ) {
        bestMatch = { resId, dist, candIdx: c, order: i, building: b };
      }
      break;
    }
  }
  return bestMatch ? { resId: bestMatch.resId, building: bestMatch.building } : null;
}

/**
 * Handle a freight train, truck, ship or aircraft delivering `amount` units of `cargoId` to `station`.
 * A delivery must reach a bridged station (rail/truck always; ship dock or airport only with
 * `physicalResources` on, airports for electronics only). It is then credited, in priority order, to:
 *  1. an unfinished construction site needing one of the cargo's candidate resources within
 *     `BRIDGE_RADIUS + 3` of the station, when the `materialConstruction` setting is on — in both
 *     storage modes (with `physicalResources` off a site can still draw from the global stockpile,
 *     but a delivery that physically arrives should reach the site directly);
 *  2. the closest completed recipe building consuming a candidate resource within `BRIDGE_RADIUS`,
 *     capped at `MAX_STOCKPILE` (or at `STORAGE_CAP` in the consuming building when
 *     `physicalResources` is on);
 *  3. a warehouse within `BRIDGE_RADIUS` when both `distributionOffices` and `physicalResources` are
 *     on, up to that warehouse's own `storageCap`.
 * What a target cannot accept (storage cap reached) overflows to the next target, so cargo is not
 * silently lost while a warehouse has room. With `physicalResources` on the cargo -> resource match
 * is one-to-one, so a BAUX delivery is only ever credited as bauxite (never as iron ore).
 *
 * @param {object} state game state
 * @param {object} station destination station receiving the delivery
 * @param {string} cargoId delivered cargo ID from `js/config/industry/cargos.js`
 * @param {number} amount delivered cargo quantity
 * @returns {{credited:boolean, resourceId:string|null, amount:number, stockpile:number}}
 *   `amount` is the total accepted units; `resourceId` and `stockpile` describe the first (highest
 *   priority) target that took stock and how much of that resource it now holds.
 */
export function onStationSupplyDelivery(state, station, cargoId, amount) {
  const empty = { credited: false, resourceId: null, amount: 0, stockpile: 0 };
  if (!state || !station || !cargoId || typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return empty;
  }

  // Physical passenger commuting: unloading PASS at any player station (bus, tram, rail, dock, air)
  // populates the delivered commuter pool for workplaces in catchment when `workforce` is enabled.
  if (cargoId === 'PASS') {
    const commuter = recordCommuterDelivery(state, station, amount);
    if (commuter.delivered > 0) {
      return {
        credited: true,
        resourceId: 'workers',
        amount: commuter.delivered,
        stockpile: commuter.delivered,
      };
    }
    return empty;
  }
  const physical = physicalResourcesEnabled(state);
  const mode = bridgeStationMode(station, physical);
  if (!mode) return empty;
  const air = mode === 'air';

  const cargoMap = physical ? CARGO_TO_SUPPLY_MAP_EXACT : CARGO_TO_SUPPLY_MAP;
  const mapped = cargoMap[cargoId];
  if (!mapped || mapped.length === 0) return empty;
  // Airports only take light, high-value goods (electronics); bulk resources need land/sea transport.
  const candidates = air ? mapped.filter((r) => AIR_FREIGHT_RESOURCES.includes(r)) : mapped;
  if (candidates.length === 0) return empty;

  const kinds = bridgeTileKinds(mode);
  const units = Math.max(1, Math.round(amount));
  let left = units;
  let total = 0;
  let firstRes = null;
  let firstStock = 0;
  let found = false;

  // Take one accepted chunk: `left` shrinks so the rest can overflow to the next target.
  const take = (resId, got, stock) => {
    if (!(got > 0)) return;
    left -= got;
    total += got;
    if (firstRes === null) {
      firstRes = resId;
      firstStock = typeof stock === 'number' && Number.isFinite(stock) ? stock : 0;
    }
  };

  // 1. Construction sites first (materialConstruction), nearest to the station's own tiles.
  if (materialConstructionEnabled(state)) {
    const siteRadius = BRIDGE_RADIUS + 3;
    for (let c = 0; c < candidates.length && left > 0; c++) {
      const resId = candidates[c];
      const site = findNearestToStation(
        station,
        siteRadius,
        kinds,
        (x, y) => findSiteNear(state, x, y, resId, siteRadius)
      );
      if (!site) continue;
      found = true;
      const got = creditSite(state, site, resId, left);
      take(resId, got, site.site && site.site.delivered ? (site.site.delivered[resId] || 0) : 0);
    }
  }

  // 2. Recipe consumers (long-standing behaviour).
  if (left > 0) {
    const consumer = findDeliveryConsumer(state, station, candidates, kinds);
    if (consumer) {
      found = true;
      if (physical) {
        // Physical resources: the delivery becomes real stock in the consuming building's storage.
        const got = creditBuildingStorage(state, consumer.building, consumer.resId, left);
        take(
          consumer.resId,
          got,
          consumer.building.storage ? (consumer.building.storage[consumer.resId] || 0) : 0
        );
      } else {
        const sc = ensureSupplyChain(state);
        const prev = sc.stockpile[consumer.resId] || 0;
        const next = Math.min(MAX_STOCKPILE, prev + left);
        sc.stockpile[consumer.resId] = next;
        take(consumer.resId, next - prev, next);
      }
    }
  }

  // 2b. Shops (citizenNeeds): food, goods (and clothes in Republic Mode) go into the shop's own storage.
  if (physical && left > 0 && needsEnabled(state)) {
    const shopRes = shopResourcesForState(state);
    for (let c = 0; c < candidates.length && left > 0; c++) {
      const resId = candidates[c];
      if (!shopRes.includes(resId)) continue;
      const shop = findNearestToStation(station, BRIDGE_RADIUS, kinds,
        (x, y) => findShopNear(state, x, y, resId, BRIDGE_RADIUS));
      if (!shop) continue;
      found = true;
      const got = creditShop(state, shop, resId, left);
      take(resId, got, shop.storage ? (shop.storage[resId] || 0) : 0);
    }
  }

  // 2c. Fuel depots & gas stations (fuelSupply): fuel goes into the station's own storage, before warehouses.
  if (physical && left > 0 && fuelEnabled(state)) {
    for (let c = 0; c < candidates.length && left > 0; c++) {
      const resId = candidates[c];
      if (resId !== 'fuel') continue;
      const depot = findNearestToStation(station, BRIDGE_RADIUS, kinds,
        (x, y) => findFuelDepotNear(state, x, y, BRIDGE_RADIUS));
      if (!depot) continue;
      found = true;
      const got = creditDepotFuel(state, depot, left);
      take(resId, got, depot.storage ? (depot.storage[resId] || 0) : 0);
    }
  }

  // 2d. Repair workshops: steel and electronics go into a workshop's own parts buffer, before warehouses.
  if (physical && left > 0) {
    for (let c = 0; c < candidates.length && left > 0; c++) {
      const resId = candidates[c];
      const workshop = findNearestToStation(station, BRIDGE_RADIUS, kinds,
        (x, y) => findRepairWorkshopNear(state, x, y, resId, BRIDGE_RADIUS));
      if (!workshop) continue;
      found = true;
      const got = creditRepairWorkshop(state, workshop, resId, left);
      take(resId, got, workshop.storage ? (workshop.storage[resId] || 0) : 0);
    }
  }

  // 3. Warehouses absorb the overflow (distributionOffices + physicalResources), any supply resource.
  if (physical && left > 0 && distributionEnabled(state)) {
    for (let c = 0; c < candidates.length && left > 0; c++) {
      const resId = candidates[c];
      const warehouse = findNearestToStation(
        station,
        BRIDGE_RADIUS,
        kinds,
        (x, y) => findWarehouseNear(state, x, y, resId, BRIDGE_RADIUS)
      );
      if (!warehouse) continue;
      found = true;
      const got = creditWarehouseStorage(warehouse, resId, left, state);
      take(resId, got, warehouseStored(warehouse, resId));
    }
  }

  if (total > 0) {
    const sf = ensureSupplyFreight(state);
    sf.totalDeliveredFromRail += total;
  }
  if (physical && found) recomputeStockpileAggregate(state);

  return {
    credited: total > 0,
    resourceId: firstRes,
    amount: total,
    stockpile: firstStock,
  };
}

/**
 * Return a read-only snapshot of supply-freight bridge statistics without mutating `state`.
 *
 * @param {object} state game state
 * @returns {{bridgedStations:number, totalLoadedToRail:number, totalDeliveredFromRail:number}}
 */
export function getFreightBridgeStats(state) {
  const sf = state && state.supplyFreight;
  if (!sf || typeof sf !== 'object') {
    return {
      bridgedStations: 0,
      totalLoadedToRail: 0,
      totalDeliveredFromRail: 0,
    };
  }
  return {
    bridgedStations: typeof sf.bridgedStations === 'number' ? sf.bridgedStations : 0,
    totalLoadedToRail: typeof sf.totalLoadedToRail === 'number' ? sf.totalLoadedToRail : 0,
    totalDeliveredFromRail: typeof sf.totalDeliveredFromRail === 'number' ? sf.totalDeliveredFromRail : 0,
  };
}

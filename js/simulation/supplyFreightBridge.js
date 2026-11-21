/**
 * Supply-Chain Rail & Freight Train Bridge (Round 18 Package 1).
 * Pure deterministic simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * Bridges completed supply-chain city buildings (`state.cityBuildings`) with nearby rail
 * and truck freight stations (`state.stations`):
 *  - Outgoing recipe outputs are pushed as real cargo packets into `station.cargo[cargoId]`
 *    via `addWaiting` so player freight trains and cargo trucks can physically haul them.
 *  - Incoming freight deliveries (`onStationSupplyDelivery`) near consuming buildings credit
 *    matching resources directly into `state.supplyChain.stockpile`.
 *
 * `state.supplyFreight` is initialized lazily only when bridged activity occurs, keeping
 * untouched baseline games completely unchanged.
 */
import { BUILDING_RECIPES } from '../config/supplyChain.js';
import { ensureSupplyChain, MAX_STOCKPILE, SUPPLY_CYCLE_TICKS } from './supplyChain.js';
import { addWaiting } from './stations.js';

/** Manhattan tile radius from a city building anchor to a rail/truck station. */
export const BRIDGE_RADIUS = 6;

/** Maximum waiting cargo units pushed onto a bridged station per cargo type. */
export const MAX_BRIDGE_WAITING = 240;

/**
 * Mapping from supply-chain resource IDs (`js/config/supplyChain.js`)
 * to real game cargo IDs (`js/config/cargos.js`).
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
});

/**
 * Reverse mapping from real cargo IDs (`js/config/cargos.js`) to candidate
 * supply-chain resource IDs (`js/config/supplyChain.js`), ordered with the
 * primary resource first for deterministic freight delivery matching.
 */
export const CARGO_TO_SUPPLY_MAP = Object.freeze({
  IORE: Object.freeze(['iron_ore', 'bauxite']),
  COAL: Object.freeze(['coal']),
  GRAI: Object.freeze(['crops']),
  STEL: Object.freeze(['steel', 'aluminum']),
  BMAT: Object.freeze(['concrete']),
  FOOD: Object.freeze(['packaged_food']),
  GOOD: Object.freeze(['consumer_goods', 'electronics', 'vehicles']),
});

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

/** Extract anchor coordinates `(x, y)` of a city building record. */
function buildingAnchor(b) {
  if (!b || typeof b !== 'object') return null;
  const x = typeof b.originX === 'number' ? b.originX : (typeof b.x === 'number' ? b.x : null);
  const y = typeof b.originY === 'number' ? b.originY : (typeof b.y === 'number' ? b.y : null);
  if (x === null || y === null) return null;
  return { x, y };
}

/**
 * Compute minimum Manhattan distance from `(bx, by)` to a freight station's
 * rail/truck tiles (falling back to `(st.x, st.y)` when `st.tiles` is empty).
 */
function stationManhattanDist(st, bx, by) {
  if (Array.isArray(st.tiles) && st.tiles.length > 0) {
    let best = Infinity;
    for (let i = 0; i < st.tiles.length; i++) {
      const t = st.tiles[i];
      if (!t || typeof t.x !== 'number' || typeof t.y !== 'number') continue;
      if (t.kind && t.kind !== 'rail' && t.kind !== 'truck') continue;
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
 * Deterministically sync completed supply-chain city buildings with nearby
 * rail and truck stations on `state.tick % 24 === 0` (or when `opts.force` is true).
 *
 * Pushes outgoing recipe output units (capped at `MAX_BRIDGE_WAITING` per cargo)
 * into `station.cargo[cargoId]` via `addWaiting`, and marks consumed input cargos
 * as accepted on the bridged station so freight trains/trucks can unload there.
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

  const freightStations = [];
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    if (isFreightStation(st)) {
      freightStations.push({ st, order: i });
    }
  }

  if (buildings.length === 0 || freightStations.length === 0) {
    if (state.supplyFreight) state.supplyFreight.bridgedStations = 0;
    return { ran: false, bridgedStations: 0, loaded: 0 };
  }

  const bridgedSet = new Set();
  let totalLoaded = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const recipe = BUILDING_RECIPES[b.buildingId];
    if (!recipe) continue;
    const anchor = buildingAnchor(b);
    if (!anchor) continue;

    // Find nearest freight station within BRIDGE_RADIUS (deterministic tie-break by id then index)
    let bestEntry = null;
    let bestDist = Infinity;
    for (let j = 0; j < freightStations.length; j++) {
      const entry = freightStations[j];
      const d = stationManhattanDist(entry.st, anchor.x, anchor.y);
      if (d > BRIDGE_RADIUS) continue;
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

    if (!bestEntry) continue;

    const st = bestEntry.st;
    bridgedSet.add(st.id != null ? st.id : `idx:${bestEntry.order}`);

    if (!st.cargo || typeof st.cargo !== 'object') st.cargo = {};
    if (!st.accepts || typeof st.accepts !== 'object') st.accepts = {};

    // Push outgoing recipe outputs onto the bridged station
    const outputs = recipe.outputs || {};
    const outKeys = Object.keys(outputs);
    for (let k = 0; k < outKeys.length; k++) {
      const resId = outKeys[k];
      const qty = outputs[resId];
      const cargoId = SUPPLY_TO_CARGO_MAP[resId];
      if (!cargoId || !(qty > 0)) continue;
      const added = addWaiting(st, cargoId, qty, anchor.x, anchor.y, tick, MAX_BRIDGE_WAITING);
      totalLoaded += added;
    }

    // Mark consumed input cargos as accepted so freight trains/trucks can unload at this station
    const inputs = recipe.inputs || {};
    const inKeys = Object.keys(inputs);
    for (let k = 0; k < inKeys.length; k++) {
      const resId = inKeys[k];
      const cargoId = SUPPLY_TO_CARGO_MAP[resId];
      if (cargoId) st.accepts[cargoId] = true;
    }
  }

  if (bridgedSet.size === 0) {
    if (state.supplyFreight) state.supplyFreight.bridgedStations = 0;
    return { ran: true, bridgedStations: 0, loaded: 0 };
  }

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
 * Handle a freight train or truck delivering `amount` units of `cargoId` to `station`.
 * If `station` is a rail/truck station within `BRIDGE_RADIUS` of a completed `cityBuilding`
 * whose recipe consumes a matching supply resource, credits the delivered units (capped at
 * `MAX_STOCKPILE`) directly into `state.supplyChain.stockpile[resId]` and updates
 * `state.supplyFreight.totalDeliveredFromRail`.
 *
 * @param {object} state game state
 * @param {object} station destination station receiving the delivery
 * @param {string} cargoId delivered cargo ID from `js/config/cargos.js`
 * @param {number} amount delivered cargo quantity
 * @returns {{credited:boolean, resourceId:string|null, amount:number, stockpile:number}}
 */
export function onStationSupplyDelivery(state, station, cargoId, amount) {
  const empty = { credited: false, resourceId: null, amount: 0, stockpile: 0 };
  if (!state || !station || !cargoId || typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return empty;
  }
  if (!isFreightStation(station)) return empty;

  const candidates = CARGO_TO_SUPPLY_MAP[cargoId];
  if (!candidates || candidates.length === 0) return empty;

  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  if (buildings.length === 0) return empty;

  // Deterministically find the closest completed building within BRIDGE_RADIUS
  // that consumes one of the candidate supply resources for `cargoId`.
  let bestMatch = null;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const recipe = BUILDING_RECIPES[b.buildingId];
    if (!recipe || !recipe.inputs) continue;
    const anchor = buildingAnchor(b);
    if (!anchor) continue;

    const dist = stationManhattanDist(station, anchor.x, anchor.y);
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
        bestMatch = { resId, dist, candIdx: c, order: i };
      }
      break;
    }
  }

  if (!bestMatch) return empty;

  const units = Math.max(1, Math.round(amount));
  const sc = ensureSupplyChain(state);
  const prev = sc.stockpile[bestMatch.resId] || 0;
  const next = Math.min(MAX_STOCKPILE, prev + units);
  const added = next - prev;
  sc.stockpile[bestMatch.resId] = next;

  const sf = ensureSupplyFreight(state);
  sf.totalDeliveredFromRail += added;

  return {
    credited: added > 0,
    resourceId: bestMatch.resId,
    amount: added,
    stockpile: next,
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

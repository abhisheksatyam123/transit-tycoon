/**
 * Rules deciding whether rail/road bits may be added to a tile.
 */
import { AXIS_BITS } from './constants.js';
import { straightAxis } from './network.js';
import { COSTS } from '../config/costs.js';
import { infiniteMoney } from './settings.js';

/** Error messages shared by commands. */
export const ERR = {
  bounds: 'Out of map bounds',
  water: "Can't build on water",
  slope: 'Track and roads need level ground (build on slopes is off)',
  house: 'Tile occupied by a house',
  industry: 'Tile occupied by an industry',
  station: 'Tile occupied by a station',
  depot: 'Tile occupied by a depot',
  landmark: 'Tile occupied by a landmark',
  building: 'Tile occupied by a building',
  hq: 'Tile occupied by a company HQ',
  crossing: 'Level crossings must be straight and perpendicular',
  money: 'Not enough money',
  built: 'Already built',
  track: 'Track or road in the way',
  railCurve: 'Station needs straight track along one axis (no curves or corners)',
  railAxis: 'Station track runs the other way: build the station along the track',
  vehicle: 'Vehicle in the way',
  tunnel: 'Tunnel in the way: build beside it or at its portals',
  bridge: 'Bridge in the way: build beside it or at its ends',
  object: 'Transmitter or lighthouse in the way: demolish it first',
};

/**
 * OpenTTD object_cmd.cpp ClearTile_Object: transmitters and lighthouses block building until demolished.
 * Owned land is not a blocker: the player's own owned land is cleared when they build on it (see clearTerrain).
 * @returns {boolean}
 */
export function objectBlocks(tile) {
  return !!(tile && tile.object && (tile.object.type === 'transmitter' || tile.object.type === 'lighthouse'));
}

/** Shared build check for a tile (any build command). @returns {string|null} error or null */
export function objectError(tile) {
  return objectBlocks(tile) ? ERR.object : null;
}

/**
 * Check whether `bits` can be added to tile on `layer` ('rail'|'road').
 * @returns {string|null} error message or null when allowed
 */
export function canAddBits(tile, layer, bits, deck = false, crossingTunnels = false) {
  if (!tile) return ERR.bounds;
  if (objectBlocks(tile)) return ERR.object;
  if (tile.overBridge) return ERR.bridge;
  if (tile.terrain === 'water' && !deck) return ERR.water;
  // a tunnel's underground run takes no surface track; a portal only continues along its own axis
  if (tile.playerTunnel && tile.tunnel && bits && !crossingTunnels) return ERR.tunnel;
  if (tile.playerTunnel && tile.tunnelPortal && (bits & ~AXIS_BITS[straightAxis(tile.rail | tile.road) || 'x'])) return ERR.tunnel;
  if (deck && tile.terrain !== 'water') return ERR.water;
  const b = tile.building;
  if (b) {
    if (b.type === 'house') return ERR.house;
    if (b.type === 'industry') return ERR.industry;
    if (b.type === 'station') {
      const ok = layer === 'rail' ? b.kind === 'rail' : b.kind !== 'rail';
      if (!ok || (bits & ~AXIS_BITS[b.axis])) return ERR.station;
      return null;
    }
    if (b.type === 'depot') {
      // tram track may run into a road depot's exit (the depot tile takes the tram bit facing its exit)
      if (layer === 'tram' && b.kind === 'road') return (bits & ~b.dir) ? ERR.depot : null;
      if (b.kind !== layer || (bits & ~b.dir)) return ERR.depot;
      return null;
    }
    // every other building blocks track and road: landmarks (Moscow monuments, Kremlin), city buildings
    // (schools, clinics...), the company HQ. Without this a road (diagonal staircases in particular) was laid
    // UNDER them and drawn through the building.
    if (b.type === 'landmark') return ERR.landmark;
    if (b.type === 'hq') return ERR.hq;
    return ERR.building;
  }
  // tram track lies on road tiles (shared with road traffic) or free land; it never mixes with rail
  if (layer === 'tram') return tile.rail ? ERR.crossing : null;
  const other = layer === 'rail' ? 'road' : 'rail';
  if (layer !== 'rail' && layer !== 'road') return null;
  if (tile[other]) {
    const mine = straightAxis(tile[layer] | bits);
    const theirs = straightAxis(tile[other]);
    if (!mine || !theirs || mine === theirs) return ERR.crossing;
  }
  return null;
}

/** Longest player bridge in tiles, both heads included (TT count; OpenTTD counts only the tiles between heads). */
export const MAX_BRIDGE_LENGTH = 12;
/** Longest player rail tunnel in tiles, both portals included (TT count; OpenTTD counts only the tiles between portals). */
export const MAX_TUNNEL_LENGTH = 16;

/**
 * Extra cost to clear terrain before building (forest/rock), 0 otherwise.
 */
export function clearingCost(tile) {
  if (tile.terrain === 'forest') return COSTS.clearForest;
  if (tile.terrain === 'rock') return COSTS.clearRock;
  if (tile.field !== undefined) return COSTS.clearField; // T29 farm field (opt-in)
  return 0;
}

/** Clear terrain for building (forest/rock -> grass). */
export function clearTerrain(tile) {
  if (tile.object && tile.object.type === 'owned') delete tile.object; // owned land is cleared by building on it (no refund)
  if (tile.terrain === 'forest' || tile.terrain === 'rock') tile.terrain = 'grass';
  if (tile.field !== undefined) delete tile.field; // T29: building over a farm field clears it
}

/**
 * Validate that a value is an integer coordinate pair inside the map.
 */
export function coordsOk(map, ...coords) {
  for (let i = 0; i < coords.length; i += 2) {
    const x = coords[i], y = coords[i + 1];
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  }
  return true;
}

/**
 * Standard money check + result helper.
 * @returns {{ok:false,error:string}|null}
 */
export function checkMoney(state, cost, company = state.company) {
  if (state.editor) return null; // scenario editor is free (scenarioEditor.js)
  if (!infiniteMoney(state) && cost > company.money) return { ok: false, error: ERR.money };
  return null;
}

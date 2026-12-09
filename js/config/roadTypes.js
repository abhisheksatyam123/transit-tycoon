/**
 * Road types and lane geometry (shared by simulation, UI and renderer). Pure data + helpers, no imports.
 * Inspired by Traficity's road palette: the lane count sets the drawn width, so a 2-lane street, a 4-lane
 * avenue and a 6-lane boulevard read differently at a glance.
 *
 * Simulation lane count lives on the tile: `tile.roadLanes` (1..6, see simulation/laneControl.js).
 * Tiles without `roadLanes` fall back to a visual default (highway 4, avenue classes 6/6/4, else 2).
 */

/** Nominal half-lane width in tile units (one tile = 1.0; full drivable lane ~0.130 tiles). */
export const LANE_W = 0.065;
export const MIN_ROAD_LANES = 1;
export const MAX_ROAD_LANES = 6;

/**
 * Buildable road types (Road Builder panel / road tool). Contract (2026-11-30 road-builder P1):
 *  - id: stable string stored on tiles as `tile.roadType`
 *  - lanes: total drawn lanes (written to tile.roadLanes); lanesFwd/lanesBack: per direction
 *    (lanesBack 0 = one-way: the build sets tile.oneWay along the drag direction, see simulation/network.js)
 *  - highway: keeps tile.highway = 1 semantics (expressway speed + highway look)
 *  - category: 'urban' | 'arterial' | 'highway' (junction rules in a later phase)
 *  - median: 'none' | 'paint' | 'planted' | 'barrier'; sidewalk: town kerbs/sidewalks
 *  - speed: km/h shown on the card; costPerTile: extra cost per tile over a plain street (shown on the card)
 *  - steep: OpenLoco 'steep slopes' trait (RoadTraitFlags::steepSlope): the piece builder offers +-2 level slopes only when true
 *    (street/oneway/avenue yes; boulevard and highway no: wide / fast carriageways keep gentle grades)
 *  - key: single-key shortcut inside the Road Builder; desc: card tooltip
 */
export const ROAD_TYPES = Object.freeze([
  Object.freeze({ id: 'street', steep: true, name: 'Street', key: '1', lanes: 2, lanesFwd: 1, lanesBack: 1, highway: false, category: 'urban', median: 'none', sidewalk: true, speed: 50, costPerTile: 0, desc: '2 lanes, kerbs and sidewalks in towns' }),
  Object.freeze({ id: 'oneway', steep: true, name: 'One-way street', key: '2', lanes: 2, lanesFwd: 2, lanesBack: 0, highway: false, category: 'urban', median: 'none', sidewalk: true, speed: 50, costPerTile: 0, desc: '2 lanes, one direction (the way you drag)' }),
  Object.freeze({ id: 'avenue', steep: true, name: 'Avenue', key: '3', lanes: 4, lanesFwd: 2, lanesBack: 2, highway: false, category: 'arterial', median: 'paint', sidewalk: true, speed: 60, costPerTile: 90, desc: '4 lanes, double centre line' }),
  Object.freeze({ id: 'boulevard', steep: false, name: 'Boulevard', key: '4', lanes: 6, lanesFwd: 3, lanesBack: 3, highway: false, category: 'arterial', median: 'planted', sidewalk: true, speed: 60, costPerTile: 180, desc: '6 lanes with a planted median' }),
  Object.freeze({ id: 'highway', steep: false, name: 'Highway', key: '5', lanes: 4, lanesFwd: 2, lanesBack: 2, highway: true, category: 'highway', median: 'barrier', sidewalk: false, speed: 100, costPerTile: 90, desc: '4-lane expressway (highway speed)' }),
]);
export const ROAD_TYPE_IDS = ROAD_TYPES.map((t) => t.id);
/** @param {string} id @returns {typeof ROAD_TYPES[number]|undefined} */
export function roadType(id) { return ROAD_TYPES.find((t) => t.id === id); }

/**
 * Road type of a tile: the stored `tile.roadType` when valid, else derived from the legacy fields
 * (highway -> 'highway'; one-way -> 'oneway'; lanes >= 6 -> 'boulevard'; >= 4 -> 'avenue'; else 'street').
 * Old saves keep working without a migration. Returns null for a tile without road.
 * @param {any} t
 * @returns {string|null}
 */
export function roadTypeOf(t) {
  if (!t || !t.road) return null;
  if (typeof t.roadType === 'string' && roadType(t.roadType)) return t.roadType;
  if (t.highway === 1 || t.roadHighway) return 'highway';
  if (t.oneWay) return 'oneway';
  const l = visualLanes(t);
  return l >= 6 ? 'boulevard' : l >= 4 ? 'avenue' : 'street';
}

/** Visual default lanes for avenue classes (tile.avenue: 1 motorway, 2 primary, 3 secondary). */
const AVENUE_LANES = [2, 6, 6, 4];

/**
 * Lane count used for DRAWING a road tile (0 when the tile has no road).
 * @param {{road?:number, roadLanes?:number, highway?:number, roadHighway?:boolean, avenue?:number}|null|undefined} t
 * @returns {number}
 */
export function visualLanes(t) {
  if (!t || !t.road) return 0;
  if (typeof t.roadLanes === 'number' && t.roadLanes > 0) return Math.max(MIN_ROAD_LANES, Math.min(MAX_ROAD_LANES, Math.floor(t.roadLanes)));
  if (t.highway === 1 || t.roadHighway) return 4;
  return AVENUE_LANES[t.avenue | 0] || 2;
}

/**
 * Carriageway half width table (tile units) indexed by lane count (1..6), keeping drivable lane width
 * consistent (~0.130 tiles/lane) while accounting for centre markings / medians and keeping 6-lane paved
 * roads within <= 0.50 total half-width (0.440 + 0.034 kerb = 0.474, sidewalk capped at 0.50).
 */
const CARRIAGE_HALF = Object.freeze([0, 0.095, 0.150, 0.215, 0.296, 0.368, 0.440]);

/**
 * Carriageway half width (tile units) for a lane count:
 * 1: 0.095, 2: 0.150, 3: 0.215, 4: 0.296, 5: 0.368, 6: 0.440.
 * @param {number} lanes
 * @returns {number}
 */
export function carriageHalfWidth(lanes) {
  const l = Math.max(MIN_ROAD_LANES, Math.min(MAX_ROAD_LANES, lanes | 0 || 2));
  return CARRIAGE_HALF[l];
}

/** True when a road tile carries town sidewalks/kerbs & arterial medians (town roads, avenues, boulevards). */
export function isPavedRoad(t) {
  return !!t && ((t.avenue | 0) > 0 || t.owner === 'town' || t.roadType === 'avenue' || t.roadType === 'boulevard' || (!(t.highway === 1 || t.roadHighway) && visualLanes(t) >= 4));
}

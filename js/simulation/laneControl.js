/**
 * Per-tile variable road lane counts (1-6 lanes) and junction turn restrictions.
 * Pure, deterministic simulation module (no DOM, no Math.random, no UI/renderer imports).
 */
import { inBounds } from './map.js';
import { ERR } from './trackRules.js';
import { constructionTotal } from './prices.js';
import { spend } from './economy.js';

export const MIN_LANES = 1;
export const MAX_LANES = 6;

export const TURN_LEFT = 1;
export const TURN_STRAIGHT = 2;
export const TURN_RIGHT = 4;
export const TURN_ALL = 7;

export const LANE_ADD_COST = 45;
const LANE_REMOVE_COST = 15;

const DIR_ORDER = ['N', 'E', 'S', 'W'];
const BIT_TO_DIR = { 1: 'N', 2: 'E', 4: 'S', 8: 'W' };

/** Normalize a cardinal direction ('N'|'E'|'S'|'W' or bit 1|2|4|8) to 'N'|'E'|'S'|'W', or null. */
function normalizeDir(dir) {
  if (typeof dir === 'string') {
    const u = dir.toUpperCase();
    return DIR_ORDER.includes(u) ? u : null;
  }
  if (typeof dir === 'number') return BIT_TO_DIR[dir] || null;
  return null;
}

/**
 * Current lane count for a road tile (0 if no road).
 * Returns `tile.roadLanes` if set, otherwise 4 for highways (`tile.roadHighway` or `tile.highway === 1`), else 2.
 * @param {object|null|undefined} tile
 * @returns {number}
 */
export function getRoadLaneCount(tile) {
  if (!tile || !tile.road) return 0;
  if (typeof tile.roadLanes === 'number' && tile.roadLanes > 0) {
    return Math.max(MIN_LANES, Math.min(MAX_LANES, Math.floor(tile.roadLanes)));
  }
  return (tile.roadHighway || tile.highway === 1) ? 4 : 2;
}

/**
 * Effective lane capacity for a road tile, including a +1 bonus on roundabouts.
 * @param {object|null|undefined} tile
 * @returns {number}
 */
export function getTileLaneCapacity(tile) {
  const lanes = getRoadLaneCount(tile);
  if (lanes <= 0) return 0;
  const roundaboutBonus = (tile.trafficControl === 'roundabout' || tile.roundabout === 1) ? 1 : 0;
  return lanes + roundaboutBonus;
}

/**
 * Increment a road tile's lane count by 1 up to MAX_LANES.
 * Charges the company via `spend` and sets `tile.roadHighway = true` when lanes >= 4.
 * @param {object} state
 * @param {object|null} company
 * @param {number} x
 * @param {number} y
 * @returns {{ok:true,lanes:number,cost:number}|{ok:false,error:string}}
 */
export function addRoadLane(state, company, x, y) {
  if (!state || !state.map || !inBounds(state.map, x, y)) {
    return { ok: false, error: ERR.bounds };
  }
  const tile = state.map.tiles[y * state.map.width + x];
  if (!tile || !tile.road) {
    return { ok: false, error: 'No road on tile' };
  }
  const current = getRoadLaneCount(tile);
  if (current >= MAX_LANES) {
    return { ok: false, error: 'Maximum road lanes reached' };
  }
  const cost = constructionTotal(state, LANE_ADD_COST);
  const comp = company || state.company;
  if (comp && comp.money < cost) {
    return { ok: false, error: ERR.money };
  }
  if (comp) spend(comp, 'construction', cost);

  const nextLanes = current + 1;
  tile.roadLanes = nextLanes;
  if (nextLanes >= 4) {
    tile.roadHighway = true;
    tile.highway = 1;
  }
  return { ok: true, lanes: nextLanes, cost };
}

/**
 * Decrement a road tile's lane count by 1 down to MIN_LANES.
 * Clears `tile.roadHighway` when lanes < 4 and charges a small demolition cost.
 * @param {object} state
 * @param {object|null} company
 * @param {number} x
 * @param {number} y
 * @returns {{ok:true,lanes:number,cost:number}|{ok:false,error:string}}
 */
export function removeRoadLane(state, company, x, y) {
  if (!state || !state.map || !inBounds(state.map, x, y)) {
    return { ok: false, error: ERR.bounds };
  }
  const tile = state.map.tiles[y * state.map.width + x];
  if (!tile || !tile.road) {
    return { ok: false, error: 'No road on tile' };
  }
  const current = getRoadLaneCount(tile);
  if (current <= MIN_LANES) {
    return { ok: false, error: 'Minimum road lanes reached' };
  }
  const cost = constructionTotal(state, LANE_REMOVE_COST);
  const comp = company || state.company;
  if (comp && comp.money < cost) {
    return { ok: false, error: ERR.money };
  }
  if (comp) spend(comp, 'construction', cost);

  const nextLanes = current - 1;
  tile.roadLanes = nextLanes;
  if (nextLanes < 4) {
    delete tile.roadHighway;
    if (tile.highway === 1) delete tile.highway;
  }
  return { ok: true, lanes: nextLanes, cost };
}

/**
 * Configure allowed turn bitmask for a specific approach direction ('N'|'E'|'S'|'W') on a road tile.
 * Stored lazily on `tile.turnRules` and deleted automatically when all approaches allow TURN_ALL.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {string|number} approachDir
 * @param {number} allowedMask bitmask of TURN_LEFT | TURN_STRAIGHT | TURN_RIGHT
 * @returns {{ok:true,approachDir:string,allowedMask:number}|{ok:false,error:string}}
 */
export function setTurnRestriction(state, x, y, approachDir, allowedMask) {
  if (!state || !state.map || !inBounds(state.map, x, y)) {
    return { ok: false, error: ERR.bounds };
  }
  const tile = state.map.tiles[y * state.map.width + x];
  if (!tile || !tile.road) {
    return { ok: false, error: 'No road on tile' };
  }
  const dir = normalizeDir(approachDir);
  if (!dir) {
    return { ok: false, error: `Invalid approach direction: ${approachDir}` };
  }
  const mask = (allowedMask == null ? TURN_ALL : allowedMask) & TURN_ALL;

  if (mask === TURN_ALL) {
    if (tile.turnRules) {
      delete tile.turnRules[dir];
      if (Object.keys(tile.turnRules).length === 0) {
        delete tile.turnRules;
      }
    }
  } else {
    if (!tile.turnRules) tile.turnRules = {};
    tile.turnRules[dir] = mask;
  }
  return { ok: true, approachDir: dir, allowedMask: mask };
}

/**
 * Evaluate whether turning from approach edge `fromDir` to exit edge `toDir` is permitted
 * by `tile.turnRules[fromDir]`.
 * Compass clockwise order is N(0), E(1), S(2), W(3):
 *  - Entering from N (heading S): E = left (delta 1), S = straight (delta 2), W = right (delta 3), N = U-turn (delta 0).
 * @param {object|null|undefined} tile
 * @param {string|number} fromDir
 * @param {string|number} toDir
 * @returns {boolean}
 */
export function isTurnAllowed(tile, fromDir, toDir) {
  if (!tile || !tile.turnRules) return true;
  const f = normalizeDir(fromDir);
  const t = normalizeDir(toDir);
  if (!f || !t) return true;

  const mask = tile.turnRules[f];
  if (mask === undefined || mask === null) return true;
  if ((mask & TURN_ALL) === TURN_ALL) return true;

  const fi = DIR_ORDER.indexOf(f);
  const ti = DIR_ORDER.indexOf(t);
  const delta = (ti - fi + 4) % 4;

  if (delta === 1) return (mask & TURN_LEFT) !== 0;
  if (delta === 2) return (mask & TURN_STRAIGHT) !== 0;
  if (delta === 3) return (mask & TURN_RIGHT) !== 0;
  // delta === 0: U-turn is disallowed whenever a turn restriction is active on this approach
  return false;
}

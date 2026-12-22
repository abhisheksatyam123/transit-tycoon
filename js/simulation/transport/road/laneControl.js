/**
 * Per-tile variable road lane counts (1-6 lanes) and junction turn restrictions.
 * Pure, deterministic simulation module (no DOM, no Math.random, no UI/renderer imports).
 */
import { inBounds } from '../../world/map.js';
import { ERR } from '../build/trackRules.js';
import { constructionTotal } from '../../company/prices.js';
import { spend } from '../../company/economy.js';
import { campaignRefusal, campaignGoodsBill } from '../../progression/campaignCharge.js';
import { payGoods } from '../../company/campaignEconomy.js';
import { tileOwnerId, RIVAL_OWNED } from '../../core/owner.js';
import { visualLanes } from '../../../config/transport/roadTypes.js';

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
 * Lane count a lane edit starts from: the count the player sees (config/transport/roadTypes.js visualLanes, which also
 * reads `tile.avenue` classes), so widening a 6-lane avenue goes to MAX, not from 2 to 3.
 * @param {object} tile road tile
 * @returns {number}
 */
function editBaseLanes(tile) {
  return Math.max(MIN_LANES, Math.min(MAX_LANES, visualLanes(tile) || getRoadLaneCount(tile)));
}

/** Write a lane count: adding up to 4+ lanes gives highway speed (tile.highway/roadHighway); under 4 clears it. */
function setLanes(tile, lanes, delta) {
  tile.roadLanes = lanes;
  if (lanes >= 4 && delta > 0) {
    tile.roadHighway = true;
    tile.highway = 1;
  } else if (lanes < 4) {
    delete tile.roadHighway;
    if (tile.highway === 1) delete tile.highway;
  }
}

/**
 * Add (`delta` = +1) or remove (`delta` = -1) one lane on every road tile of `coords` (Traficity-style lane drag).
 * Tiles without road, and tiles already at MAX_LANES (adding) or MIN_LANES (removing), are skipped; the edit fails
 * only when no tile can change. Cost: LANE_ADD_COST / LANE_REMOVE_COST per changed tile, charged once.
 * @param {object} state
 * @param {object|null} company payer (defaults to state.company)
 * @param {{x:number,y:number}[]} coords tiles (duplicates counted once)
 * @param {1|-1} delta
 * @param {{dryRun?:boolean}} [opts]
 * @returns {{ok:true,cost:number,changed:number,lanes:number,skipped:number}|{ok:false,error:string}}
 *   `lanes` is the new lane count of the last changed tile (single-tile callers read it)
 */
export function adjustRoadLanes(state, company, coords, delta, opts = {}) {
  if (!state || !state.map) return { ok: false, error: ERR.bounds };
  if (delta !== 1 && delta !== -1) return { ok: false, error: 'Lane change must be +1 or -1' };
  const map = state.map;
  const callerOwner = opts.owner !== undefined ? opts.owner : (state.activeCompanyId ?? null);
  const seen = new Set();
  const targets = [];
  let roads = 0;
  let inside = 0;
  let sawRival = false;
  for (const c of coords || []) {
    if (!c || !inBounds(map, c.x, c.y)) continue;
    inside++;
    const i = c.y * map.width + c.x;
    if (seen.has(i)) continue;
    seen.add(i);
    const tile = map.tiles[i];
    if (!tile || !tile.road) continue;
    const tOwner = tileOwnerId(tile);
    if ((tile.owner === 'rival' && tile.rivalId == null && callerOwner == null) || (tOwner !== undefined && tOwner !== callerOwner)) {
      sawRival = true;
      continue;
    }
    roads++;
    const cur = editBaseLanes(tile);
    const next = cur + delta;
    if (next < MIN_LANES || next > MAX_LANES) continue;
    targets.push({ tile, next });
  }
  if (!inside) return { ok: false, error: ERR.bounds };
  if (!roads) return { ok: false, error: sawRival ? RIVAL_OWNED : 'No road on tile' };
  if (!targets.length) return { ok: false, error: delta > 0 ? 'Maximum road lanes reached' : 'Minimum road lanes reached' };
  const cost = constructionTotal(state, targets.length * (delta > 0 ? LANE_ADD_COST : LANE_REMOVE_COST));
  const comp = company || state.company;
  if (comp && comp.money < cost) return { ok: false, error: ERR.money };
  const lanes = targets[targets.length - 1].next;
  let bill = { goods: null };
  if (delta > 0) {
    // campaign: 3 lanes is an avenue; 4 and more become highway (setLanes)
    const widest = Math.max(...targets.map((t) => t.next));
    const locked = widest >= 3 ? campaignRefusal(state, 'road', widest >= 4 ? 'highway' : 'avenue') : null;
    if (locked) return { ok: false, error: locked, reason: locked };
    bill = campaignGoodsBill(state, targets.length, callerOwner);
    if (!bill.ok) return bill;
  }
  const out = { ok: true, cost, changed: targets.length, lanes, skipped: roads - targets.length };
  if (opts.dryRun) return out;
  if (comp) spend(comp, 'construction', cost);
  if (bill.goods) { payGoods(state, bill.goods); out.goodsPaid = bill.goods; }
  for (const { tile, next } of targets) setLanes(tile, next, delta);
  return out;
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
export function addRoadLane(state, company, x, y, opts = {}) {
  return adjustRoadLanes(state, company, [{ x, y }], 1, opts);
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
export function removeRoadLane(state, company, x, y, opts = {}) {
  return adjustRoadLanes(state, company, [{ x, y }], -1, opts);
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
export function setTurnRestriction(state, x, y, approachDir, allowedMask, opts = {}) {
  if (!state || !state.map || !inBounds(state.map, x, y)) {
    return { ok: false, error: ERR.bounds };
  }
  const tile = state.map.tiles[y * state.map.width + x];
  if (!tile || !tile.road) {
    return { ok: false, error: 'No road on tile' };
  }
  const callerOwner = opts && opts.owner !== undefined ? opts.owner : (state.activeCompanyId ?? null);
  const tOwner = tileOwnerId(tile);
  if ((tile.owner === 'rival' && tile.rivalId == null && callerOwner == null) || (tOwner !== undefined && tOwner !== callerOwner)) {
    return { ok: false, error: RIVAL_OWNED };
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

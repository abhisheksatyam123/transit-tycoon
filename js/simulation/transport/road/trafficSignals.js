/**
 * Trafficity-parity traffic signal simulation: custom phase timers, protected left turns,
 * green-wave corridor synchronization, keep-clear junction boxes, automatic road-hierarchy
 * priority, and deterministic junction crossing physics.
 * Pure & deterministic — no DOM, no Math.random, no UI/renderer imports.
 */
import { campaignMatch } from '../../progression/campaignMatch.js';
import { TRAFFIC_LIGHT_COST } from './trafficInfra.js';
import { constructionTotal } from '../../company/prices.js';
import { checkMoney } from '../build/trackRules.js';
import { spend } from '../../company/economy.js';
import { companyById } from '../../core/owner.js';
import { campaignRefusal } from '../../progression/campaignCharge.js';
import { DIRS, OPPOSITE, dirBetween } from '../../core/constants.js';
import { inBounds, getTile } from '../../world/map.js';
import { tileOwnerId, RIVAL_OWNED } from '../../core/owner.js';
import { roadDegree } from './trafficInfra.js';
import { roadTypeOf, roadType } from '../../../config/transport/roadTypes.js';

export const DEFAULT_SIGNAL_CONFIG = Object.freeze({
  nsTicks: 32,
  ewTicks: 32,
  protectedTurnTicks: 0,
  offsetTicks: 0,
  syncGroup: 0,
});

export const CATEGORY_RANK = Object.freeze({ urban: 1, arterial: 2, highway: 3 });

/** Counter-clockwise (left turn) outgoing direction bit for each incoming travel direction bit. */
const LEFT_OF = { 1: 8, 2: 1, 4: 2, 8: 4 };

/** Clamp a numeric value to an integer within [min, max], falling back to `fallback`. */
function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  const r = Math.round(n);
  return r < min ? min : r > max ? max : r;
}

/** Positive modulo: always returns a value in [0, mod - 1]. */
function posMod(n, mod) {
  return ((n % mod) + mod) % mod;
}

/** Normalize raw tile trafficControl/roundabout flags to canonical junction control mode. */
function normalizeControlMode(tile) {
  if (!tile) return 'none';
  if (tile.roundabout === 1 || tile.trafficControl === 'roundabout') return 'roundabout';
  const raw = tile.trafficControl;
  if (raw === 'lights') return 'lights';
  if (raw === 'ns_priority' || raw === 'priority_ns') return 'ns_priority';
  if (raw === 'ew_priority' || raw === 'priority_ew') return 'ew_priority';
  return 'none';
}

/**
 * Enable or disable a Keep-Clear junction box on a road tile.
 * Stored lazily as `tile.keepClear = 1` when enabled and deleted when disabled.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {boolean} enabled
 * @returns {{ok:true, x:number, y:number, keepClear:boolean}|{ok:false, error:string}}
 */
export function setKeepClear(state, x, y, enabled, opts = {}) {
  if (!state || !state.map || !inBounds(state.map, x, y)) {
    return { ok: false, error: 'Out of bounds' };
  }
  const tile = getTile(state.map, x, y);
  if (!tile || !tile.road) {
    return { ok: false, error: 'Tile has no road' };
  }
  const callerOwner = opts && opts.owner !== undefined ? opts.owner : (state.activeCompanyId ?? null);
  const tOwner = tileOwnerId(tile);
  if ((tile.owner === 'rival' && tile.rivalId == null && callerOwner == null) || (tOwner !== undefined && tOwner !== callerOwner)) {
    return { ok: false, error: RIVAL_OWNED };
  }
  const flag = Boolean(enabled);
  if (flag) {
    tile.keepClear = 1;
  } else {
    delete tile.keepClear;
  }
  return { ok: true, x, y, keepClear: flag };
}

/**
 * Determine automatic road-hierarchy priority at tile (x, y) by comparing the max road
 * category rank of connected N/S neighbors against connected E/W neighbors.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @returns {'ns_priority'|'ew_priority'|'none'}
 */
export function getHierarchyPriority(state, x, y) {
  if (!state || !state.map || !inBounds(state.map, x, y)) return 'none';
  const map = state.map;
  const tile = getTile(map, x, y);
  if (!tile || !tile.road) return 'none';

  let nsRank = 0;
  let ewRank = 0;
  for (const d of DIRS) {
    if ((tile.road & d.bit) === 0) continue;
    const nx = x + d.dx;
    const ny = y + d.dy;
    if (!inBounds(map, nx, ny)) continue;
    const neighbor = getTile(map, nx, ny);
    if (!neighbor || (neighbor.road & OPPOSITE[d.bit]) === 0) continue;
    const rtId = roadTypeOf(neighbor);
    const rt = rtId ? roadType(rtId) : null;
    const rank = rt ? (CATEGORY_RANK[rt.category] || 0) : 0;
    if (d.bit === 1 || d.bit === 4) {
      if (rank > nsRank) nsRank = rank;
    } else {
      if (rank > ewRank) ewRank = rank;
    }
  }

  if (nsRank === 0 || ewRank === 0) return 'none';
  if (nsRank > ewRank) return 'ns_priority';
  if (ewRank > nsRank) return 'ew_priority';
  return 'none';
}

/**
 * Return effective signal configuration for a tile, merging `tile.signalConfig` with defaults.
 * @param {object|null|undefined} tile
 * @returns {{nsTicks:number, ewTicks:number, protectedTurnTicks:number, offsetTicks:number, syncGroup:number}}
 */
export function getSignalConfig(tile) {
  const raw = tile && tile.signalConfig;
  if (!raw) return { ...DEFAULT_SIGNAL_CONFIG };
  return {
    nsTicks: clampInt(raw.nsTicks, 8, 96, DEFAULT_SIGNAL_CONFIG.nsTicks),
    ewTicks: clampInt(raw.ewTicks, 8, 96, DEFAULT_SIGNAL_CONFIG.ewTicks),
    protectedTurnTicks: clampInt(raw.protectedTurnTicks, 0, 32, DEFAULT_SIGNAL_CONFIG.protectedTurnTicks),
    offsetTicks: clampInt(raw.offsetTicks, 0, 128, DEFAULT_SIGNAL_CONFIG.offsetTicks),
    syncGroup: clampInt(raw.syncGroup, 0, 15, DEFAULT_SIGNAL_CONFIG.syncGroup),
  };
}

/**
 * Configure traffic-light timing parameters on a road tile, storing lazily on `tile.signalConfig`.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {object} [opts]
 * @returns {{ok:true, x:number, y:number, config:object}|{ok:false, error:string}}
 */
export function configureTrafficLight(state, x, y, opts = {}) {
  if (!state || !state.map || !inBounds(state.map, x, y)) {
    return { ok: false, error: 'Out of bounds' };
  }
  const tile = getTile(state.map, x, y);
  if (!tile || !tile.road) {
    return { ok: false, error: 'Tile has no road' };
  }
  const callerOwner = opts && opts.owner !== undefined ? opts.owner : (state.activeCompanyId ?? null);
  const tOwner = tileOwnerId(tile);
  if ((tile.owner === 'rival' && tile.rivalId == null && callerOwner == null) || (tOwner !== undefined && tOwner !== callerOwner)) {
    return { ok: false, error: RIVAL_OWNED };
  }
  if (tile.trafficControl !== 'lights') {
    if (opts && opts.enableIfUnset) {
      const locked = campaignRefusal(state, 'road', 'highway');
      if (locked) return { ok: false, error: locked, reason: locked };
      // campaign: new lights are never free (same price as setIntersectionControl)
      if (campaignMatch(state)) {
        const cost = constructionTotal(state, TRAFFIC_LIGHT_COST);
        const money = checkMoney(state, cost, opts.owner);
        if (money) return money;
        spend(companyById(state, opts.owner ?? null), 'construction', cost);
      }
      tile.trafficControl = 'lights';
    } else {
      return { ok: false, error: 'Tile does not have traffic lights enabled' };
    }
  }
  const prev = getSignalConfig(tile);
  const next = {
    nsTicks: opts.nsTicks !== undefined ? clampInt(opts.nsTicks, 8, 96, prev.nsTicks) : prev.nsTicks,
    ewTicks: opts.ewTicks !== undefined ? clampInt(opts.ewTicks, 8, 96, prev.ewTicks) : prev.ewTicks,
    protectedTurnTicks: opts.protectedTurnTicks !== undefined ? clampInt(opts.protectedTurnTicks, 0, 32, prev.protectedTurnTicks) : prev.protectedTurnTicks,
    offsetTicks: opts.offsetTicks !== undefined ? clampInt(opts.offsetTicks, 0, 128, prev.offsetTicks) : prev.offsetTicks,
    syncGroup: opts.syncGroup !== undefined ? clampInt(opts.syncGroup, 0, 15, prev.syncGroup) : prev.syncGroup,
  };
  tile.signalConfig = next;
  return { ok: true, x, y, config: { ...next } };
}

/**
 * Compute the exact deterministic signal phase for a tile at `tick`.
 * Cycle order: 'ns' -> ('ns_left' if protectedTurnTicks > 0) -> 'ew' -> ('ew_left' if protectedTurnTicks > 0).
 * @param {object|null|undefined} tile
 * @param {number} tick
 * @returns {{phase:string, nsGreen:boolean, ewGreen:boolean, nsLeftGreen:boolean, ewLeftGreen:boolean, remainingTicks:number, cycleTicks:number}}
 */
export function getSignalPhase(tile, tick) {
  const cfg = getSignalConfig(tile);
  const ns = cfg.nsTicks;
  const ew = cfg.ewTicks;
  const pt = cfg.protectedTurnTicks;
  const cycleTicks = ns + pt + ew + pt;
  const t = Number.isFinite(tick) ? Math.floor(tick) : 0;
  const pos = posMod(t - cfg.offsetTicks, cycleTicks);

  if (pos < ns) {
    return {
      phase: 'ns',
      nsGreen: true,
      ewGreen: false,
      nsLeftGreen: pt === 0,
      ewLeftGreen: false,
      remainingTicks: ns - pos,
      cycleTicks,
    };
  }
  if (pt > 0 && pos < ns + pt) {
    return {
      phase: 'ns_left',
      nsGreen: false,
      ewGreen: false,
      nsLeftGreen: true,
      ewLeftGreen: false,
      remainingTicks: ns + pt - pos,
      cycleTicks,
    };
  }
  if (pos < ns + pt + ew) {
    return {
      phase: 'ew',
      nsGreen: false,
      ewGreen: true,
      nsLeftGreen: false,
      ewLeftGreen: pt === 0,
      remainingTicks: ns + pt + ew - pos,
      cycleTicks,
    };
  }
  return {
    phase: 'ew_left',
    nsGreen: false,
    ewGreen: false,
    nsLeftGreen: false,
    ewLeftGreen: true,
    remainingTicks: cycleTicks - pos,
    cycleTicks,
  };
}

/**
 * Deterministic BFS along connected road tiles up to `radius` (default 12), applying
 * progressive green-wave `offsetTicks = (baseOffset + dist * stepTicks) % cycleTicks`
 * to all signalized junctions found.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {{radius?:number, stepTicks?:number, baseOffset?:number, syncGroup?:number}} [opts]
 * @returns {{ok:boolean, syncedCount:number, junctions:Array<{x:number,y:number,dist:number,offsetTicks:number,cycleTicks:number,syncGroup:number}>, error?:string}}
 */
export function syncTrafficLightCorridor(state, x, y, opts = {}) {
  if (!state || !state.map || !inBounds(state.map, x, y)) {
    return { ok: false, syncedCount: 0, junctions: [], error: 'Out of bounds' };
  }
  const map = state.map;
  const startTile = getTile(map, x, y);
  if (!startTile || !startTile.road) {
    return { ok: false, syncedCount: 0, junctions: [], error: 'Start tile has no road' };
  }
  const callerOwner = opts && opts.owner !== undefined ? opts.owner : (state.activeCompanyId ?? null);
  const startOwner = tileOwnerId(startTile);
  if ((startTile.owner === 'rival' && startTile.rivalId == null && callerOwner == null) || (startOwner !== undefined && startOwner !== callerOwner)) {
    return { ok: false, syncedCount: 0, junctions: [], error: RIVAL_OWNED };
  }

  const radius = clampInt(opts.radius, 1, 64, 12);
  const stepTicks = clampInt(opts.stepTicks, 1, 32, 4);
  const startCfg = getSignalConfig(startTile);
  const baseOffset = opts.baseOffset !== undefined ? clampInt(opts.baseOffset, 0, 128, 0) : startCfg.offsetTicks;
  const syncGroup = opts.syncGroup !== undefined ? clampInt(opts.syncGroup, 0, 15, startCfg.syncGroup) : startCfg.syncGroup;

  const W = map.width;
  const visited = new Set([y * W + x]);
  const queue = [{ x, y, dist: 0 }];
  let head = 0;
  const junctions = [];

  while (head < queue.length) {
    const cur = queue[head++];
    const tile = map.tiles[cur.y * W + cur.x];

    const curOwner = tileOwnerId(tile);
    if (tile.trafficControl === 'lights' && (curOwner === undefined || curOwner === callerOwner)) {
      const cfg = getSignalConfig(tile);
      const cycleTicks = cfg.nsTicks + cfg.ewTicks + 2 * cfg.protectedTurnTicks;
      const offsetTicks = clampInt(posMod(baseOffset + cur.dist * stepTicks, cycleTicks), 0, 128, 0);
      tile.signalConfig = {
        ...cfg,
        offsetTicks,
        syncGroup,
      };
      junctions.push({
        x: cur.x,
        y: cur.y,
        dist: cur.dist,
        offsetTicks,
        cycleTicks,
        syncGroup,
      });
    }

    if (cur.dist >= radius) continue;

    for (const d of DIRS) {
      if ((tile.road & d.bit) === 0) continue;
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      if (!inBounds(map, nx, ny)) continue;
      const nIdx = ny * W + nx;
      if (visited.has(nIdx)) continue;
      const nextTile = map.tiles[nIdx];
      if (!nextTile || (nextTile.road & OPPOSITE[d.bit]) === 0) continue;
      visited.add(nIdx);
      queue.push({ x: nx, y: ny, dist: cur.dist + 1 });
    }
  }

  return { ok: true, syncedCount: junctions.length, junctions };
}

/**
 * Determine whether a vehicle moving from (fromX, fromY) into junction tile (toX, toY)
 * and continuing toward (nextX, nextY) is allowed to cross on `tick`.
 * @param {object} state
 * @param {number} fromX
 * @param {number} fromY
 * @param {number} toX
 * @param {number} toY
 * @param {number|null|undefined} nextX
 * @param {number|null|undefined} nextY
 * @param {number} tick
 * @param {{exitBlocked?:boolean, useHierarchyPriority?:boolean}} [opts]
 * @returns {{allowed:boolean, reason:string}}
 */
export function canCrossJunction(state, fromX, fromY, toX, toY, nextX, nextY, tick, opts = {}) {
  if (!state || !state.map || !inBounds(state.map, toX, toY)) {
    return { allowed: false, reason: 'out_of_bounds' };
  }
  const tile = getTile(state.map, toX, toY);
  if (!tile || !tile.road) {
    return { allowed: false, reason: 'no_road' };
  }

  if (tile.keepClear === 1 && opts && opts.exitBlocked === true) {
    return { allowed: false, reason: 'keep_clear_blocked' };
  }

  const mode = normalizeControlMode(tile);
  if (mode === 'roundabout') {
    return { allowed: true, reason: 'roundabout_yield' };
  }
  if (mode === 'none') {
    if (opts && opts.useHierarchyPriority === true) {
      const hp = getHierarchyPriority(state, toX, toY);
      if (hp !== 'none') {
        const inDir = dirBetween(fromX, fromY, toX, toY);
        if (!inDir) {
          return { allowed: true, reason: 'non_adjacent' };
        }
        const isNS = inDir === 1 || inDir === 4;
        const t = Number.isFinite(tick) ? Math.floor(tick) : 0;
        if (hp === 'ns_priority') {
          if (isNS) return { allowed: true, reason: 'hierarchy_priority_axis' };
          return posMod(t, 16) >= 10
            ? { allowed: true, reason: 'yield_gap' }
            : { allowed: false, reason: 'hierarchy_yield_to_ns' };
        }
        if (hp === 'ew_priority') {
          if (!isNS) return { allowed: true, reason: 'hierarchy_priority_axis' };
          return posMod(t, 16) >= 10
            ? { allowed: true, reason: 'yield_gap' }
            : { allowed: false, reason: 'hierarchy_yield_to_ew' };
        }
      }
    }
    return { allowed: true, reason: 'uncontrolled' };
  }

  const inDir = dirBetween(fromX, fromY, toX, toY);
  if (!inDir) {
    return { allowed: true, reason: 'non_adjacent' };
  }
  const isNS = inDir === 1 || inDir === 4;
  const t = Number.isFinite(tick) ? Math.floor(tick) : 0;

  if (mode === 'ns_priority') {
    if (isNS) return { allowed: true, reason: 'priority_axis' };
    return posMod(t, 16) >= 10
      ? { allowed: true, reason: 'yield_gap' }
      : { allowed: false, reason: 'yield_to_ns' };
  }

  if (mode === 'ew_priority') {
    if (!isNS) return { allowed: true, reason: 'priority_axis' };
    return posMod(t, 16) >= 10
      ? { allowed: true, reason: 'yield_gap' }
      : { allowed: false, reason: 'yield_to_ew' };
  }

  // mode === 'lights'
  const outDir = Number.isInteger(nextX) && Number.isInteger(nextY)
    ? dirBetween(toX, toY, nextX, nextY)
    : 0;
  const isLeftTurn = outDir !== 0 && LEFT_OF[inDir] === outDir;
  const cfg = getSignalConfig(tile);
  const info = getSignalPhase(tile, t);

  if (isNS) {
    if (isLeftTurn && cfg.protectedTurnTicks > 0) {
      return info.nsLeftGreen
        ? { allowed: true, reason: 'ns_left_green' }
        : { allowed: false, reason: 'ns_left_red' };
    }
    return info.nsGreen
      ? { allowed: true, reason: 'ns_green' }
      : { allowed: false, reason: 'ns_red' };
  }

  if (isLeftTurn && cfg.protectedTurnTicks > 0) {
    return info.ewLeftGreen
      ? { allowed: true, reason: 'ew_left_green' }
      : { allowed: false, reason: 'ew_left_red' };
  }
  return info.ewGreen
    ? { allowed: true, reason: 'ew_green' }
    : { allowed: false, reason: 'ew_red' };
}

/**
 * Return a clean snapshot of junction state, signal config, and live phase for UI inspection.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @returns {object|null}
 */
export function getJunctionInfo(state, x, y) {
  if (!state || !state.map || !inBounds(state.map, x, y)) return null;
  const tile = getTile(state.map, x, y);
  if (!tile) return null;
  const controlMode = normalizeControlMode(tile);
  const degree = roadDegree(tile.road || 0);
  const config = getSignalConfig(tile);
  const tick = Number.isFinite(state.tick) ? state.tick : 0;
  const phase = controlMode === 'lights' ? getSignalPhase(tile, tick) : null;
  return {
    x,
    y,
    hasRoad: Boolean(tile.road),
    roadMask: tile.road | 0,
    degree,
    isJunction: Boolean(tile.road) && degree >= 3,
    highway: tile.highway === 1,
    roundabout: tile.roundabout === 1,
    keepClear: tile.keepClear === 1,
    hierarchyPriority: getHierarchyPriority(state, x, y),
    controlMode,
    rawControl: tile.trafficControl || 'none',
    config,
    phase,
    turnRules: tile.turnRules ? { ...tile.turnRules } : null,
    turnRestrictions: tile.turnRestrictions ? { ...tile.turnRestrictions } : null,
    tick,
  };
}

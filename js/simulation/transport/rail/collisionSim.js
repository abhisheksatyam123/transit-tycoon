/**
 * Deterministic Rail & Road Collision Simulator (opt-in via `realisticCollisions` setting).
 * 100% pure deterministic simulation: zero DOM, zero Math.random().
 *
 * Detects rail head-on, junction-crossing, and rear-end collisions (regardless of ownerId),
 * road head-on/rear-end/junction conflicts, and road-vs-train level-crossing impacts.
 */

import { vehiclesOn, vehicleDir } from '../signals/blocking.js';
import { dirBetween, OPPOSITE } from '../../core/constants.js';
import { isLevelCrossing } from '../road/levelCrossing.js';
import { getTile } from '../../world/map.js';

export const COLLISION_WRECK_TICKS_MAJOR = 192;
export const COLLISION_WRECK_TICKS_MINOR = 48;

const MINOR_ROAD_IMPACT_SPEED = 0.15;

/** Compute deterministic movement direction bit for vehicle v heading into (nx, ny). */
function moveDir(v, nx, ny) {
  const p = v.path;
  const i = v.pathIndex;
  if (p && i >= 1 && p[i - 1]) {
    const d = dirBetween(p[i - 1].x, p[i - 1].y, nx, ny);
    if (d) return d;
  }
  if (Number.isFinite(v.tx) && Number.isFinite(v.ty)) {
    const d = dirBetween(v.tx, v.ty, nx, ny);
    if (d) return d;
  }
  return vehicleDir(v) || (Number.isFinite(v.dir) ? v.dir : 0);
}

/** Determine other vehicle's current direction bit (0 if unknown). */
function otherDir(o) {
  return vehicleDir(o) || (Number.isFinite(o.dir) ? o.dir : 0);
}

/** True when vehicle o is active on the network and eligible for collision checks. */
function isCollidable(o, self) {
  return !!o && o !== self && !o.wrecked && o.state !== 'depot' && o.state !== 'crashed';
}

/** True when an overpass tile separates ground and elevated vehicles via onBridge/overBridge flags. */
function hasDifferentBridgeElevation(tile, v, o) {
  if (!tile || (!tile.overBridge && tile.bridgeDeck === undefined)) return false;
  const vBridge = v.onBridge != null ? v.onBridge : v.overBridge;
  const oBridge = o.onBridge != null ? o.onBridge : o.overBridge;
  return (vBridge != null || oBridge != null) && Boolean(vBridge) !== Boolean(oBridge);
}

/**
 * Check rail occupancy at (nx, ny) regardless of ownerId, plus road occupancy on level-crossing tiles.
 * Returns { hit: boolean, other: object|null, kind: 'rail_head_on'|'rail_rear_end'|'rail_junction'|'rail_crossing_road'|null }.
 */
export function checkRailCollision(ctx, v, nx, ny) {
  if (!ctx || !ctx.realisticCollide || !ctx.occupancy || !v) {
    return { hit: false, other: null, kind: null };
  }
  if (v.wrecked || v.state === 'depot' || v.state === 'crashed') {
    return { hit: false, other: null, kind: null };
  }

  // 1. Level-crossing check against road occupancy
  const tile = ctx.state && ctx.state.map ? getTile(ctx.state.map, nx, ny) : null;
  if (isLevelCrossing(tile) && !tile.overBridge && tile.bridgeDeck === undefined) {
    const roadList = vehiclesOn(ctx, 'road', nx, ny);
    if (roadList) {
      for (const o of roadList) {
        if (!isCollidable(o, v)) continue;
        return { hit: true, other: o, kind: 'rail_crossing_road' };
      }
    }
  }

  // 2. Rail occupancy check against other rail vehicles
  const list = vehiclesOn(ctx, 'rail', nx, ny);
  if (!list || list.length === 0) {
    return { hit: false, other: null, kind: null };
  }

  const vd = moveDir(v, nx, ny);
  for (const o of list) {
    if (!isCollidable(o, v)) continue;
    if (hasDifferentBridgeElevation(tile, v, o)) continue;
    const od = otherDir(o);
    let kind;
    if (vd && od && OPPOSITE[vd] === od) {
      kind = 'rail_head_on';
    } else if (vd && od && vd === od) {
      kind = 'rail_rear_end';
    } else {
      kind = 'rail_junction';
    }
    return { hit: true, other: o, kind };
  }
  return { hit: false, other: null, kind: null };
}

/**
 * Check road occupancy for head-on / rear-end / junction conflicts AND rail occupancy on level-crossing tiles.
 * Returns { hit: boolean, other: object|null, kind: string|null }.
 */
export function checkRoadCollision(ctx, v, nx, ny) {
  if (!ctx || !ctx.realisticCollide || !ctx.occupancy || !v) {
    return { hit: false, other: null, kind: null };
  }
  if (v.wrecked || v.state === 'depot' || v.state === 'crashed') {
    return { hit: false, other: null, kind: null };
  }

  // 1. Level-crossing check against rail occupancy
  const tile = ctx.state && ctx.state.map ? getTile(ctx.state.map, nx, ny) : null;
  if (isLevelCrossing(tile) && !tile.overBridge && tile.bridgeDeck === undefined) {
    const railList = vehiclesOn(ctx, 'rail', nx, ny);
    if (railList) {
      for (const o of railList) {
        if (!isCollidable(o, v)) continue;
        return { hit: true, other: o, kind: 'road_crossing_train' };
      }
    }
  }

  // 2. Road occupancy check against other road vehicles
  const roadList = vehiclesOn(ctx, 'road', nx, ny);
  if (!roadList || roadList.length === 0) {
    return { hit: false, other: null, kind: null };
  }

  const vd = moveDir(v, nx, ny);
  const lanes = tile ? (tile.lanes || 2) : 2;
  const twoWay = !tile || !tile.oneWay;
  const vOvertaking = !!(v.overtaking || v.overtakeId !== undefined);
  for (const o of roadList) {
    if (!isCollidable(o, v)) continue;
    if (hasDifferentBridgeElevation(tile, v, o)) continue;
    const od = otherDir(o);
    const oOvertaking = !!(o.overtaking || o.overtakeId !== undefined);
    let kind;
    if (vd && od && OPPOSITE[vd] === od) {
      if (twoWay && lanes > 1 && !vOvertaking && !oOvertaking) continue;
      kind = 'road_head_on';
    } else if (vd && od && vd === od) {
      if (lanes > 1 && o.lane != null && v.lane != null && o.lane !== v.lane) continue;
      kind = 'road_rear_end';
    } else {
      kind = 'road_junction';
    }
    return { hit: true, other: o, kind };
  }

  return { hit: false, other: null, kind: null };
}

/**
 * Apply deterministic collision impact to v (and other on major impacts), emitting 'crash'.
 */
export function applyCollisionImpact(ctx, v, other, x, y, kind) {
  const impactSpeed = (v.speed || 0) + (other ? Math.abs(other.speed || 0) : 0);
  const isMinorRoad =
    impactSpeed < MINOR_ROAD_IMPACT_SPEED &&
    v.kind === 'road' &&
    (!other || other.kind === 'road');

  let severity;
  if (isMinorRoad) {
    v.state = 'broken';
    v.speed = 0;
    v.wreckTicks = 0;
    v.breakdownTicks = COLLISION_WRECK_TICKS_MINOR;
    severity = 'minor';
  } else {
    v.state = 'crashed';
    v.speed = 0;
    v.wrecked = false;
    v.wreckTicks = COLLISION_WRECK_TICKS_MAJOR;
    if (other && !other.wrecked && other.state !== 'crashed' && other.state !== 'depot') {
      other.state = 'crashed';
      other.speed = 0;
      other.wrecked = false;
      other.wreckTicks = COLLISION_WRECK_TICKS_MAJOR;
    }
    severity = 'major';
  }

  const victims = other ? [v.id, other.id] : [v.id];
  ctx?.emit?.('crash', { x, y, victims, severity, kind, impactSpeed });
  return { severity, impactSpeed, kind };
}

/**
 * Tick a crashed/broken vehicle's wreck timer; queue into ctx.wrecked when expired.
 */
export function tickCrashedVehicle(ctx, v) {
  if (!v || !Number.isFinite(v.wreckTicks)) return false;
  v.wreckTicks -= 1;
  if (v.wreckTicks <= 0) {
    v.wreckTicks = 0;
    v.wrecked = true;
    (ctx.wrecked || (ctx.wrecked = [])).push(v);
    return true;
  }
  return false;
}

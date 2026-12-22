/**
 * Track and road occupancy for vehicle queueing (stage 1 of OpenTTD-style blocking; no signals).
 *
 * ctx.occupancy is a per-tick index: tile key (y * width + x) -> vehicles covering that tile.
 *  - VehicleManager.tick builds it once from state.vehicles (ascending id order) before any vehicle moves;
 *  - after each vehicle's own tick, syncOccupancy re-indexes just that vehicle, so a vehicle entering a
 *    tile is seen by the vehicles processed after it in the same tick (no two vehicles claim one tile);
 *  - the index is derived data: it is never serialized, and ctx.occupancy is cleared at tick end.
 * Body cells: a train covers its whole history (its trailing segments); a road vehicle covers its head
 * tile and the tile it just left (history[0..1]), so a queued truck stops one empty tile behind.
 *
 * Blocking rules (simulation/transport/vehicles/movement.js move):
 *  - trains: only a train moving the same way blocks (head-on trains pass: no signals / passing loops yet);
 *  - road vehicles: only a vehicle moving the same way blocks (oncoming traffic passes), except on a stop tile;
 *  - a vehicle loading at a stop tile blocks the vehicles behind it until it leaves;
 *  - aircraft and vehicles in a depot are not indexed;
 *  - trams are unindexed on their own tram layer, unless the opt-in `tramQueue` setting puts them on the road layer.
 */
import { TICKS_PER_DAY, OPPOSITE, AXIS_BITS, dirBetween } from '../../core/constants.js';
import { blockIndex, guardedBlock } from './signals.js';
import { articSpan } from '../vehicles/articulated.js';
import { getSetting } from '../../core/settings.js';
import { visualLanes } from '../../../config/transport/roadTypes.js';

/** Bitmask popcount for 4-bit road connection masks (N=1, E=2, S=4, W=8). */
const ROAD_DEG = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/** A vehicle blocked this long by a moving (not loading) vehicle turns around / re-plans (3 days). */
export const BLOCK_TIMEOUT_TICKS = 3 * TICKS_PER_DAY;

/**
 * OpenTTD anti-deadlock backup: a road vehicle blocked by a moving vehicle for 1480 OpenTTD ticks drives
 * through it instead of turning around (roadveh_cmd.cpp:698). 1480 ticks / 74 ticks-per-day = 20 OpenTTD
 * days, so in TT ticks (96/day) the equivalent is 20 * TICKS_PER_DAY = 1920 (see the `roadvehDriveThrough`
 * setting; off by default keeps the 3-day turn-around above).
 */
export const DRIVE_THROUGH_TICKS = 20 * TICKS_PER_DAY;

/**
 * Occupancy layer of a vehicle ('rail' for trains, 'road' for road vehicles) or null.
 * Trams are normally unindexed (own tram layer); with `tramQueue` on they join the road layer, so they queue
 * behind buses/trams in the same lane and use the bay logic like any road vehicle (roadveh_cmd.cpp:634-701).
 * Default off = no extra map work for trams (today's behaviour).
 */
export function occupancyLayer(v, state, ctx = null) {
  if (v.kind === 'train') return 'rail';
  if (v.kind !== 'road') return null;
  if (v.roadType !== 'tram') return 'road';
  if ((ctx && ctx.realisticCollide) || getSetting(state, 'realisticCollisions') === true) return 'road';
  return getSetting(state, 'tramQueue') === true ? 'road' : null; // trams: own unindexed layer unless opted in
}

/**
 * Direction (dirBetween bit) a vehicle moves in: from its current path segment while running, else from
 * its last move (history[1] -> history[0]). 0 when unknown.
 */
export function vehicleDir(v) {
  const p = v.path;
  if (v.state === 'running' && p && v.pathIndex < p.length - 1) {
    const a = p[v.pathIndex], b = p[v.pathIndex + 1];
    return dirBetween(a.x, a.y, b.x, b.y);
  }
  const h = v.history;
  if (h && h.length > 1) return dirBetween(h[1].x, h[1].y, h[0].x, h[0].y);
  return 0;
}

/**
 * Body-key array of exactly `n` slots from the index's scratch pool, or null. Only same-length arrays are
 * taken back: a key array's length is fixed once allocated, so reusing it keeps allocation/order unchanged.
 */
function takeKeyArray(pool, n) {
  for (let i = pool.length - 1; i >= 0; i--) {
    if (pool[i].length !== n) continue;
    const arr = pool[i];
    pool[i] = pool[pool.length - 1]; // swap-pop: no splice result array allocated
    pool.pop();
    return arr;
  }
  return null;
}

/** Empty scratch array for a tile's vehicle list (lists are cleared on release, never shared while live). */
function takeList(pool) {
  const a = pool.length ? pool.pop() : [];
  a.length = 0;
  return a;
}

/**
 * Body cells of a vehicle as tile keys (see module comment). `pool` (the occupancy index's scratch pool)
 * supplies a same-length array no longer indexed, so re-indexing a moving vehicle does not allocate; `layer`
 * is the caller's occupancyLayer result (one settings read per vehicle per tick).
 */
function bodyKeys(state, v, pool, layer) {
  if (!layer || v.state === 'depot') return null;
  const w = state.map.width;
  const h = v.history && v.history.length ? v.history : null;
  // no history yet (e.g. just built): a single head cell; both cases below give n = 1 when h.length is 1
  if (!h) {
    const keys = takeKeyArray(pool, 1) || new Array(1);
    keys[0] = v.ty * w + v.tx;
    return keys;
  }
  // articulated road vehicles cover every tile their parts span (simulation/transport/vehicles/articulated.js); plain ones the head and the tile behind
  const span = layer === 'road' ? articSpan(v) : 0;
  const n = layer === 'road' ? Math.min(span ? Math.ceil(span) + 2 : 2, h.length) : h.length;
  const keys = takeKeyArray(pool, n) || new Array(n);
  for (let i = 0; i < n; i++) keys[i] = h[i].y * w + h[i].x;
  return keys;
}

function addTo(map, k, v, pool) {
  const list = map.get(k);
  if (list) { list.push(v); return; }
  const fresh = takeList(pool);
  fresh.push(v);
  map.set(k, fresh);
}

function removeFrom(map, k, v, pool) {
  const list = map.get(k);
  if (!list) return;
  const i = list.indexOf(v);
  if (i >= 0) list.splice(i, 1);
  // the list is empty and no longer reachable from the map: recycle it for a tile added later this tick
  if (!list.length) { map.delete(k); pool.push(list); }
}

/**
 * Pool of occupancy index objects reused across ticks and path searches (this module's only per-tick
 * structure that would otherwise allocate fresh Maps/arrays every time). An index is derived, single-owner
 * scratch data: the tick owns it from beginOccupancy until VehicleManager.tick ends, and a path search owns
 * the search-local index until findPath returns. releaseOccupancy is called at those two points only, so a
 * live index is never handed to anyone else. On release the scratch arrays are harvested and the Maps are
 * cleared in place; the next build re-inserts the same keys in the same order, so reuse cannot change the
 * index (iteration order included) and nothing can leak between ticks or games.
 */
const occPool = [];

/** Empty index with its scratch pools: freed body-key arrays and freed tile vehicle lists. */
function createOcc() {
  return {
    rail: new Map(), road: new Map(), keys: new Map(), blocks: new Map(), blockIds: new Map(),
    keyPool: [], listPool: [],
  };
}

/** Take a pooled (already cleared) index, or a fresh one when no index has been released yet. */
function acquireOccupancy() {
  const occ = occPool.pop();
  if (!occ) return createOcc();
  occ.released = false;
  return occ;
}

/**
 * Return an index once nothing references it any more: harvest its scratch arrays for the next acquire and
 * clear the Maps in place (keeping their capacity). Idempotent; safe to call on a null index.
 */
export function releaseOccupancy(occ) {
  if (!occ || occ.released) return;
  occ.released = true;
  // movement.breaksCycle lazily caches vehicle-id -> vehicle on the index (simulation/transport/vehicles/movement.js blockTS); that cache is
  // only valid for the state snapshot it was built from, so drop it with the rest of the scratch data.
  occ.byId = null;
  for (const keys of occ.keys.values()) occ.keyPool.push(keys);
  for (const ids of occ.blockIds.values()) occ.listPool.push(ids);
  for (const map of [occ.rail, occ.road, occ.blocks]) {
    for (const list of map.values()) { list.length = 0; occ.listPool.push(list); }
    map.clear();
  }
  occ.keys.clear();
  occ.blockIds.clear();
  occPool.push(occ);
}

/**
 * Build the occupancy index for this tick. Called by VehicleManager.tick before vehicles move.
 * @returns {{rail:Map, road:Map, keys:Map}} keys: vehicle -> body keys it is indexed under
 */
export function beginOccupancy(state) {
  const occ = acquireOccupancy();
  for (const v of state.vehicles) {
    const layer = occupancyLayer(v, state);
    const keys = bodyKeys(state, v, occ.keyPool, layer);
    if (!keys) continue;
    occ.keys.set(v, keys);
    for (const k of keys) addTo(occ[layer], k, v, occ.listPool);
    indexBlocks(state, occ, v, keys);
  }
  return occ;
}

/**
 * Signal blocks (signals.js) occupied by a train: occ.blocks maps block id -> trains with a body cell in it,
 * occ.blockIds maps train -> its block ids. Only blocks bounded by a signal are indexed (others: no rule).
 */
function indexBlocks(state, occ, v, keys) {
  if (v.kind !== 'train' || !blockIndex(state)) return;
  const ids = takeList(occ.listPool);
  for (const k of keys) {
    const b = guardedBlock(state, k);
    if (b >= 0 && !ids.includes(b)) ids.push(b);
  }
  if (!ids.length) { occ.listPool.push(ids); return; }
  occ.blockIds.set(v, ids);
  for (const b of ids) addTo(occ.blocks, b, v, occ.listPool);
}

/** Train (not v) with a body cell in signal block `b`, or null. */
export function trainInBlock(ctx, v, b) {
  const occ = indexOf(ctx);
  const list = occ.blocks.get(b);
  if (!list) return null;
  for (const o of list) if (o !== v) return o;
  return null;
}

/** Re-index one vehicle after its body changed (no-op outside a tick). */
export function syncOccupancy(ctx, v) {
  const occ = ctx.occupancy;
  if (!occ) return;
  const layer = occupancyLayer(v, ctx.state, ctx);
  const old = occ.keys.get(v);
  if (old) {
    for (const k of old) removeFrom(occ[layer], k, v, occ.listPool);
    occ.keys.delete(v);
    occ.keyPool.push(old); // no longer indexed: its array can hold the new body cells
  }
  const keys = bodyKeys(ctx.state, v, occ.keyPool, layer);
  const oldBlocks = occ.blockIds.get(v);
  if (oldBlocks) {
    for (const b of oldBlocks) removeFrom(occ.blocks, b, v, occ.listPool);
    occ.blockIds.delete(v);
    occ.listPool.push(oldBlocks);
  }
  if (!keys) return;
  occ.keys.set(v, keys);
  for (const k of keys) addTo(occ[layer], k, v, occ.listPool);
  indexBlocks(ctx.state, occ, v, keys);
}

/**
 * Index for the current call: the tick index, or one built on demand when called outside a tick. The
 * on-demand build is not released (the caller keeps the returned list); it is a one-off derived index, the
 * same as before pooling, and never enters the pool so it cannot be mistaken for a free index.
 */
function indexOf(ctx) {
  return ctx.occupancy || beginOccupancy(ctx.state);
}

/** Vehicles indexed on tile (x,y) of a layer. */
export function vehiclesOn(ctx, layer, x, y) {
  return indexOf(ctx)[layer].get(y * ctx.state.map.width + x) || null;
}

/** Parallel same-direction vehicle capacity per tile for a road tile. */
export function roadDirCapacity(tile) {
  if (!tile || !tile.road || tile.rail) return 1;
  const lanes = visualLanes(tile) || 2;
  if (tile.oneWay) return Math.max(1, lanes);
  if (lanes >= 6) return 3;
  if (lanes >= 4) return 2;
  return 1;
}

/** Speed threshold (tiles/tick, ~83 km/h) above which non-articulated road vehicles prefer the fast lane. */
const FAST_LANE_SPEED_THRESHOLD = 0.095;

/**
 * Preferred cruising lane slot (`0..cap-1`) on multi-lane roads:
 *  - heavy/slower/articulated vehicles prefer the outer cruising lane (`0`);
 *  - faster express vehicles or actively overtaking vehicles prefer the inner fast lane (`1`).
 */
export function preferredRoadLane(v, cap) {
  if (cap <= 1 || !v) return 0;
  if (v.overtakeId !== undefined) return Math.min(1, cap - 1);
  if (articSpan(v) > 0) return 0;
  if ((v.maxSpeed || 0) >= FAST_LANE_SPEED_THRESHOLD) return Math.min(1, cap - 1);
  return 0;
}

/**
 * Inspect occupancy on tile (x,y) for vehicle `v` moving `dir -> outDir`.
 * Returns `{ blocker, freeLane }` where `freeLane` is the lowest/preferred free directional lane
 * slot on multi-lane tiles (`0..cap-1`).
 */
export function scanTileOccupancy(ctx, v, layer, x, y, dir, outDir = dir) {
  const tile = ctx.state.map.tiles[y * ctx.state.map.width + x];
  const stop = layer === 'road' && isStopTile(ctx.state, x, y);
  const deg = layer === 'road' && tile ? ROAD_DEG[(tile.road | 0) & 15] : 0;
  const cap = layer === 'road' && deg <= 2 && !stop && tile && !tile.keepClear ? roadDirCapacity(tile) : 1;
  const ideal = layer === 'road' && cap > 1 ? preferredRoadLane(v, cap) : 0;
  const pref = Number.isInteger(v.lane) && v.lane >= 0 && v.lane < cap ? v.lane : ideal;
  const list = vehiclesOn(ctx, layer, x, y);
  if (!list) return { blocker: null, freeLane: cap > 1 ? ideal : 0, cap };
  const opp = dir ? OPPOSITE[dir] : 0;
  const oppOut = outDir ? OPPOSITE[outDir] : opp;
  let usedMask = 0;
  let firstSame = null;
  let prefBlocker = null;
  for (const o of list) {
    if (o === v) continue;
    if (!dir) return { blocker: o, freeLane: 0, cap };
    if (o.state === 'crashed') return { blocker: o, freeLane: 0, cap };
    // a road stop tile is one bay for whoever stops there (entering it, or loading/stopped in it); only two
    // vehicles that both merely drive straight through it pass in opposite lanes without blocking. If an outgoing
    // vehicle `o` is specifically blocked by `v` itself on the approach, allow the opposite-lane swap to clear it.
    const vStops = !!v.path && v.pathIndex + 1 >= v.path.length - 1;
    const oStops = !!o.path && (o.tx === x && o.ty === y ? o.pathIndex >= o.path.length - 1 : o.pathIndex + 1 >= o.path.length - 1);
    if (stop && (o.state === 'loading' || o.state === 'stopped' || oStops || (vStops && o.state === 'running' && o.blockedBy !== v.id))) {
      return { blocker: o, freeLane: 0, cap };
    }
    const h = o.history;
    const onHead = o.tx === x && o.ty === y;
    let idx = 0;
    let oIn = 0;
    let oOut = 0;
    if (onHead) {
      oOut = vehicleDir(o);
      if (h && h.length > 1) oIn = dirBetween(h[1].x, h[1].y, x, y);
    } else if (h) {
      // Fast check idx=1 first (covers all plain road vehicles and most train segments)
      if (h.length > 1 && h[1].x === x && h[1].y === y) idx = 1;
      else {
        for (let i = 2; i < h.length; i++) {
          if (h[i].x === x && h[i].y === y) { idx = i; break; }
        }
      }
      if (idx > 0) {
        oOut = dirBetween(x, y, h[idx - 1].x, h[idx - 1].y);
        if (idx + 1 < h.length) oIn = dirBetween(h[idx + 1].x, h[idx + 1].y, x, y);
      } else {
        oOut = vehicleDir(o);
      }
    } else {
      oOut = vehicleDir(o);
    }

    // a vehicle that reversed on or beside this tile (history goes there and straight back) has no real entry lane
    if (oIn && oOut && oIn === OPPOSITE[oOut]) oIn = 0;

    if (layer === 'rail') {
      // Block all trains occupying the tile (including oncoming head-on trains): no ghost pass-through
      // and no destruction. Only when destructive vehicleCollisions is explicitly on do oncoming trains enter to crash.
      if (ctx.collide && oOut === opp && (!oIn || oIn === oppOut)) continue;
      return { blocker: o, freeLane: 0, cap };
    }

    // Road layer (non-stop):
    if (deg >= 3) {
      const span = articSpan(o);
      const bodyOnTile = onHead || (span > 0 && idx > 0 && idx <= Math.ceil(span));
      if (!bodyOnTile) {
        // o has already moved past junction (x,y): only block if v enters/exits into o's lane
        if (oOut === dir || oOut === outDir || oIn === dir) return { blocker: o, freeLane: 0, cap };
        continue;
      }
      // o is physically on junction (x,y): only straight opposite-lane through-traffic can pass
      if (dir === outDir && oOut === opp && (!oIn || oIn === opp)) continue;
      return { blocker: o, freeLane: 0, cap };
    }

    // Plain straight or 2-arm corner road: strictly opposite lane passes
    if (oOut === opp && (!oIn || oIn === oppOut)) continue;
    // Plain rigid road vehicle that has already left this tile (history[1], not onHead):
    // do not block the tile behind it once its body has cleared, preventing unnatural 2-tile gaps.
    if (!onHead && !stop && articSpan(o) === 0 && (oOut === dir || oOut === outDir)) continue;
    // Multi-lane road: parallel vehicles moving the same way occupy distinct directional lanes
    if (cap > 1 && oOut === outDir && (!oIn || oIn === dir)) {
      const ol = Number.isInteger(o.lane) ? Math.min(cap - 1, Math.max(0, o.lane)) : 0;
      usedMask |= 1 << ol;
      if (!firstSame) firstSame = o;
      if (ol === pref && !prefBlocker) prefBlocker = o;
      continue;
    }
    return { blocker: o, freeLane: 0, cap };
  }
  if (cap <= 1) return { blocker: null, freeLane: 0, cap };
  if (!(usedMask & (1 << ideal))) return { blocker: null, freeLane: ideal, cap };
  if (!(usedMask & (1 << pref))) return { blocker: null, freeLane: pref, cap };
  // Avoid side-by-side clumps ("elephant races") of identical-speed cruising vehicles in lane 0:
  // follow cleanly behind a moving, unblocked leader of similar/higher maxSpeed instead of swerving into the fast lane.
  if (pref === 0 && Number.isInteger(v.lane) && v.lane === 0 && prefBlocker) {
    const sameSpeedMoving = prefBlocker.state === 'running'
      && (prefBlocker.speed || 0) > 0.01
      && prefBlocker.blockedBy === undefined
      && (prefBlocker.maxSpeed || 0) >= (v.maxSpeed || 0) * 0.95
      && !(prefBlocker.tx === v.tx && prefBlocker.ty === v.ty);
    if (sameSpeedMoving) return { blocker: prefBlocker, freeLane: 0, cap };
  }
  for (let k = 0; k < cap; k++) {
    if (!(usedMask & (1 << k))) return { blocker: null, freeLane: k, cap };
  }
  return { blocker: prefBlocker || firstSame, freeLane: pref, cap };
}

/**
 * First vehicle that blocks `v` from entering tile (x,y) moving in direction `dir` (and exiting in `outDir`), or null.
 */
export function blockerOn(ctx, v, layer, x, y, dir, outDir = dir) {
  return scanTileOccupancy(ctx, v, layer, x, y, dir, outDir).blocker;
}

/** The four orthogonal neighbours of a tile, as [dx, dy]. */
const NEIGHBOURS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/**
 * Cross-traffic entry conflict: another road vehicle on a perpendicular approach to tile (x,y) that would
 * enter it in the same tick as `v`.
 *
 * Why this is needed: a road vehicle's head is drawn `progress` of the way from its current tile centre to
 * the next one, so once progress > 0.5 the body is already inside the next tile, but the occupancy index
 * still keeps it on the previous tile until progress reaches 1. Two vehicles approaching one tile from
 * perpendicular directions (a depot apron, an uncontrolled corner, a junction) therefore both see it as
 * empty and both drive in - e.g. two depot exits converging on one road tile, or a turn crossing a bus
 * leaving a stop. The resulting heads overlap by up to ~1 tile (`roadCloserThanLen` tails).
 *
 * The rule serialises the crossing: of the vehicles about to enter the same tile from perpendicular
 * approaches only the closest to the tile (higher progress, lower id on a tie) proceeds; the others stop
 * at the usual stop line (or wait inside their depot). Same-direction traffic from a single approach is
 * left to the lane/stop-tile rules in scanTileOccupancy, so parallel lanes and oncoming passing are
 * unchanged. The loser sees the winner as a normal blocker, so blockedTicks/blockedBy and the deadlock
 * escape semantics keep working.
 */
export function approachBlocker(ctx, v, layer, x, y, inDir) {
  if (layer !== 'road') return null;
  const occ = indexOf(ctx);
  if (!occ.road.size) return null;
  const W = ctx.state.map.width;
  const vProg = v.progress || 0;
  for (let i = 0; i < NEIGHBOURS.length; i++) {
    const nx = x + NEIGHBOURS[i][0], ny = y + NEIGHBOURS[i][1];
    const arr = occ.road.get(ny * W + nx);
    if (!arr) continue;
    const od = dirBetween(nx, ny, x, y);
    // only perpendicular approaches conflict; the same road and oncoming traffic keep their rules
    if (!((inDir & AXIS_BITS.y) && (od & AXIS_BITS.x)) && !((inDir & AXIS_BITS.x) && (od & AXIS_BITS.y))) continue;
    for (let j = 0; j < arr.length; j++) {
      const o = arr[j];
      if (o === v || o.kind !== 'road' || o.state !== 'running') continue;
      if (o.tx !== nx || o.ty !== ny) continue; // a trailing body cell, not the head on this approach
      const op = o.path;
      if (!op || o.pathIndex + 1 >= op.length) continue;
      const target = op[o.pathIndex + 1];
      if (target.x !== x || target.y !== y) continue; // not about to enter the same tile
      // held at a red light / closed crossing: it cannot legally enter now, so it does not win the tile
      if (o.blockedBy !== undefined && o.blockedBy < 0) continue;
      const oProg = o.progress || 0;
      // A vehicle stopped/blocked on an approach (including one easing back past 0.5) cannot claim the crossing:
      // without this a stopped vehicle would hold every perpendicular approach for as long as it waits or backs up.
      if (o.speed === 0 && o.blockedBy !== undefined) continue;
      if (oProg <= 0.5 && (o.speed === 0 || o.blockedBy !== undefined)) continue;
      if (oProg > vProg + 1e-9 || (oProg >= vProg - 1e-9 && o.id < v.id)) return o;
    }
  }
  return null;
}

/**
 * A same-direction vehicle directly ahead of `v` on v's own tile in the same lane.
 * Prevents two vehicles on the same tile from ever merging or clipping through each other.
 * @returns {object|null} the leader, or null
 */
export function sameTileLeader(ctx, v, layer, x, y, dir) {
  if (layer !== 'road') return null;
  const list = vehiclesOn(ctx, layer, x, y);
  if (!list || list.length < 2) return null;
  const vLane = Number.isInteger(v.lane) ? v.lane : -1;
  const vp = v.progress || 0;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (o === v || o.kind !== 'road' || o.state === 'depot' || o.tx !== x || o.ty !== y) continue;
    const oDir = vehicleDir(o);
    if (oDir !== dir) continue;
    const op = o.progress || 0;
    if (op < vp - 1e-9 || (Math.abs(op - vp) <= 1e-9 && o.id >= v.id)) continue; // behind v on the same tile, not ahead
    if (oLane(o) >= 0 && vLane >= 0 && oLane(o) !== vLane) continue; // legal parallel lane
    return o;
  }
  return null;
}

/** Lane slot of a road vehicle (0 when it has none: single-lane tile or not assigned yet). */
function oLane(o) {
  return Number.isInteger(o.lane) ? o.lane : -1;
}

/**
 * Lane-drop merge lookahead: `v` and a same-direction vehicle `o` are side by side in different lanes of the
 * current tile (ax, ay), and both are about to enter the same single-lane tile b. Once `o` is ahead it owns the
 * merged lane: without this, v keeps its own progress on the wide tile and both overhang b before either is
 * indexed there (an overlap of up to ~0.5 tile at the merge). Parallel lanes on a multi-lane target are legal
 * and stay untouched, as do stop bays / junction tiles (their own rules apply).
 * @returns {object|null} the vehicle ahead in the other lane, or null
 */
export function laneMergeBlocker(ctx, v, layer, ax, ay, b, dir) {
  if (layer !== 'road' || !Number.isInteger(v.lane)) return null;
  if (isStopTile(ctx.state, ax, ay) || isStopTile(ctx.state, b.x, b.y)) return null;
  const W = ctx.state.map.width;
  const ta = ctx.state.map.tiles[ay * W + ax], tb = ctx.state.map.tiles[b.y * W + b.x];
  if (!ta || !tb) return null;
  if (ROAD_DEG[(ta.road | 0) & 15] > 2) return null;
  // Any single-capacity target (2-lane merge, junction with deg > 2, or keepClear box) serializes parallel lanes
  // so two side-by-side vehicles never pull abreast and merge into each other at a crosswalk or merge point.
  const targetIsMultiLane = ROAD_DEG[(tb.road | 0) & 15] <= 2 && !tb.keepClear && roadDirCapacity(tb) > 1;
  if (targetIsMultiLane) return null;
  if (roadDirCapacity(ta) <= 1) return null;
  const list = vehiclesOn(ctx, layer, ax, ay);
  if (!list || list.length < 2) return null;
  const vp = v.progress || 0;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (o === v || o.kind !== 'road' || o.state !== 'running' || o.tx !== ax || o.ty !== ay) continue;
    if (!Number.isInteger(o.lane) || o.lane === v.lane) continue; // same lane follows by the normal rules
    const opProg = o.progress || 0;
    if (opProg < vp - 1e-9 || (Math.abs(opProg - vp) <= 1e-9 && o.id >= v.id)) continue; // behind v on the wide tile, not ahead
    const op = o.path, oi = o.pathIndex;
    if (!op || oi + 1 >= op.length) continue;
    if (op[oi + 1].x !== b.x || op[oi + 1].y !== b.y) continue; // not merging into v's target
    if (vehicleDir(o) !== dir) continue;
    return o;
  }
  return null;
}

/**
 * Assign `v.lane` when entering tile (x,y) on the road layer (`0..cap-1` on multi-lane roads,
 * deleted on 1-2 lane tiles so single-lane saves stay untouched).
 */
export function assignRoadLane(ctx, v, x, y, dir, outDir = dir) {
  const { freeLane, cap } = scanTileOccupancy(ctx, v, 'road', x, y, dir, outDir);
  if (cap > 1) v.lane = freeLane;
  else delete v.lane;
}

/** True when tile (x,y) belongs to a station (a road stop bay or a rail platform). */
function isStopTile(state, x, y) {
  const b = state.map.tiles[y * state.map.width + x].building;
  return !!b && b.type === 'station' && b.kind !== 'waypoint'; // a waypoint is passed through, not a bay
}

/** True when another road vehicle (not v) is loading on tile (x,y): a stop bay in use. */
export function bayInUse(ctx, v, x, y) {
  const list = vehiclesOn(ctx, 'road', x, y);
  return !!list && list.some((o) => o !== v && o.state === 'loading');
}

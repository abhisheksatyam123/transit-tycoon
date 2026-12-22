/**
 * Render-only motion smoothing for Civ-RTS units. Never writes simulation state (multiplayer stays deterministic).
 *
 * The simulation moves units in 40 Hz steps (js/ui/core/loop.js BASE_TPS) while the screen draws at 60+ Hz, so drawing
 * `u.x/u.y` directly stutters (a step on some frames, none on others). It also faced units by their tile-space
 * heading, so a unit walking toward screen-left (+y) faced right, and its walk cycle ran on the global tick even
 * when barely moving (sliding feet). This module keeps a display state per unit:
 *  - position: eased interpolation from where the unit was drawn to its new simulated position, accelerating from
 *    rest and coasting to a stop over ~120 ms (measured from real time between tick changes), snapping on teleports;
 *  - facing: screen-space (iso screen x ~ x - y) from a smoothed heading, with hysteresis so it does not flicker;
 *  - stride: walk-cycle phase driven by distance walked;
 *  - work jitter: tiny separation nudges while chopping/foraging are low-pass filtered.
 */

const WALK_ACTIONS = new Set(['walk', 'haul', 'move', 'attack_move', 'flee', 'patrol', 'charge']);
/** Sim step per tick of a walking villager (civUnits.js speed 0.14 * mults ~ 0.055); one 20-tick walk cycle per 1.1 tiles. */
const STRIDE_TILES_PER_TICK = 0.055;
const SNAP_TILES = 3;
/** Time to ramp the drawn speed up from rest or down to a stop (ms). */
const EASE_MS = 120;
/** Time constant for easing out the remaining distance when the unit has stopped (~120 ms to settle). */
const STOP_TAU_MS = 40;
/** Below this remaining lag (tiles) a stopped unit settles exponentially, so no residue stalls it short of its tile. */
const STOP_SETTLE_TILES = 0.15;
/** Accumulated opposite-direction screen-x motion (tiles) needed before the drawn facing switches sides. */
const FACE_HYST_TILES = 0.05;
/** Sim ticks of stillness before an idle unit re-faces from its tile-space dir (ignores brief pauses). */
const IDLE_FACE_TICKS = 12;
/** Time constant of the smoothed screen-motion vector used for 8-way direction (ms). */
const SCREEN_DIR_TAU_MS = 60;
/** A neighbouring 8-way direction must persist this long before switching (ms). */
const DIR8_HYST_MS = 100;
/** Sector half-width around a direction centre (degrees); boundaries sit at 22.5 deg. */
const DIR8_BOUNDARY_DEG = 22.5;
/** Turning more than this past the sector boundary switches immediately (deg). */
const DIR8_FAST_PAST_BOUNDARY_DEG = 30;
/** Sim tick rate (js/ui/core/loop.js BASE_TPS): the animation clock advances 1/40 s per tick. */
const SIM_TPS = 40;
/** Drawn position is "in transit" while lagging this far behind the sim position (tiles). Work/attack poses wait. */
const TRANSIT_TILES = 0.12;
/** Sim-paused detection: no tick change for this many tick intervals freezes motion and the animation clock. */
const PAUSE_TICK_MULT = 3;
const PAUSE_MIN_MS = 120;
const WORK_ACTIONS_POSE = new Set(['chop', 'mine', 'forage', 'build', 'attack']);

let boundState = null;
/**
 * Per-unit display state: drawn position (px,py), latest sim position (tx,ty), measured sim speed in tiles/ms (v),
 * eased drawn speed (sp) and last cruise speed (cruise), previous action (pa), screen facing (face), facing
 * hysteresis accumulator (fx), idle ticks (idle), distance walked (dist).
 * @type {Map<any, {px:number, py:number, tx:number, ty:number, v:number, sp:number, cruise:number, face:number, fx:number, idle:number, dist:number, seen:number, step:number, pa:any, keys:string[]|null, copy:Function|null}>}
 */
const disp = new Map();
let lastTick = -1;
let lastTickTime = 0;
let lastFrameTime = 0;
let intervalMs = 25;
let frameSerial = 0;
/** Sim-locked animation clock in seconds: advances only while sim ticks arrive (frozen on pause). */
let animSec = 0;
let animPaused = false;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** Math.hypot without its overflow guard (several times faster; tile-sized numbers only). */
const length = (x, y) => Math.sqrt(x * x + y * y);

/** Screen-space facing (+1 right / -1 left) for a tile-space direction index 0..7 (civUnits.js atan2 / 45deg). */
function facingFromDir(dir) {
  if (!Number.isFinite(dir)) return 1;
  const a = dir * (Math.PI / 4);
  const sx = Math.cos(a) - Math.sin(a);
  return sx < -0.01 ? -1 : 1;
}

/**
 * Clockwise screen angle from UP (N) in [0, 360) for a smoothed screen-motion vector
 * (screen x grows right, screen y grows down).
 */
function screenAngleFromVec(vx, vy) {
  let deg = (Math.atan2(vx, -vy) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return deg;
}

/** Convert a screen-space motion vector to an 8-way direction index (0 N, 1 NE, ... 7 NW). */
function dir8FromScreenVec(vx, vy, fallback) {
  if (!(Math.hypot(vx, vy) > 1e-9)) return fallback;
  return Math.round(screenAngleFromVec(vx, vy) / 45) % 8;
}

/** Initial screen-space 8-way direction from the sim's tile-space dir index (iso projection). */
function dir8FromTileDir(dir) {
  if (!Number.isFinite(dir)) return 0;
  const a = dir * (Math.PI / 4);
  const sx = Math.cos(a) - Math.sin(a); // screen x ~ dx - dy
  const sy = (Math.cos(a) + Math.sin(a)) / 2; // screen y ~ (dx + dy) / 2
  return dir8FromScreenVec(sx, sy, 0);
}

/**
 * Call once per rendered frame before drawing units. On a new sim tick it records each unit's new position and
 * speed; every frame it advances the drawn position toward it at that speed (constant on-screen pace whatever
 * the frame/tick timing), catching up if it falls more than ~2 ticks behind.
 * @param {object} state
 * @param {number} [now] performance.now() ms
 */
export function civMotionFrame(state, now = performance.now()) {
  if (!state) return;
  if (state !== boundState) { boundState = state; disp.clear(); lastTick = -1; lastFrameTime = now; }
  let dt = clamp(now - lastFrameTime, 0, 250);
  lastFrameTime = now;
  const units = Array.isArray(state.civUnits) ? state.civUnits : [];
  const tick = Number.isFinite(state.tick) ? state.tick : 0;
  const newTick = tick !== lastTick;
  // Paused sim (speed 0): no tick changes, so motion and the work-animation clock must stop too.
  animPaused = lastTick >= 0 && !newTick && now - lastTickTime > Math.max(PAUSE_TICK_MULT * intervalMs, PAUSE_MIN_MS);
  if (animPaused) dt = 0;
  let ticksAdvanced = 1;
  if (newTick) {
    if (lastTick >= 0) {
      ticksAdvanced = Math.max(1, tick - lastTick);
      const per = (now - lastTickTime) / ticksAdvanced;
      if (per > 0 && per < 500) intervalMs = clamp(intervalMs * 0.85 + per * 0.15, 4, 250);
    }
    lastTick = tick;
    lastTickTime = now;
    frameSerial++;
  }
  // Interpolated sim clock: whole ticks plus the fraction of the current tick interval (capped at 1 => frozen when paused).
  animSec = (tick + clamp((now - lastTickTime) / intervalMs, 0, 1)) / SIM_TPS;
  const svDecay = Math.exp(-dt / SCREEN_DIR_TAU_MS); // same for every unit this frame
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || !Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;
    let d = disp.get(u.id);
    if (!d) {
      const initDir8 = dir8FromTileDir(u.dir);
      d = {
        px: u.x, py: u.y, tx: u.x, ty: u.y, v: 0, sp: 0, cruise: 0,
        face: facingFromDir(u.dir), fx: 0, idle: 0, dist: 0, seen: frameSerial, step: 0, pa: u.action,
        svx: 0, svy: 0, dir8: initDir8, candDir: initDir8, candAt: now, keys: null, copy: null,
      };
      disp.set(u.id, d);
      continue;
    }
    const walking = WALK_ACTIONS.has(u.action);
    if (newTick) {
      d.seen = frameSerial;
      const prevAction = d.pa;
      d.pa = u.action;
      let ux = u.x, uy = u.y;
      if (length(ux - d.px, uy - d.py) > SNAP_TILES) { // teleport (entered a hut, transported): no glide
        d.px = d.tx = ux; d.py = d.ty = uy; d.v = 0; d.sp = 0; d.cruise = 0; d.fx = 0; d.idle = 0;
        d.svx = 0; d.svy = 0; d.candDir = d.dir8; d.candAt = now;
        continue;
      }
      const jump = length(ux - d.tx, uy - d.ty);
      if (!walking && jump < 0.05) { // separation nudges while idle: drift slowly instead of shuffling
        ux = d.tx + (ux - d.tx) * 0.15;
        uy = d.ty + (uy - d.ty) * 0.15;
      }
      const moved = length(ux - d.tx, uy - d.ty);
      // A new walking leg starts on an action transition, one tick before movement begins. Carry the facing
      // across the pause/leg handoff by anticipating the return leg instead of flipping mid-motion later.
      d.step = moved / ticksAdvanced;
      let speed = moved / (ticksAdvanced * intervalMs);
      // Switching between walk/haul can have a single-tick no-move transition: keep cruising instead of braking.
      if (moved <= 0 && walking && WALK_ACTIONS.has(prevAction)) speed = d.v;
      d.v = speed;
      d.tx = ux; d.ty = uy;
      if (moved > 0 && d.v > 0) d.cruise = d.v;
    }
    // Ease the drawn speed toward the simulated speed (accelerate from rest / coast to a stop over EASE_MS)
    const targetV = d.v;
    if (d.sp < targetV) d.sp = Math.min(targetV, d.sp + Math.max(targetV, d.cruise) * dt / EASE_MS);
    else if (d.sp > targetV) d.sp = Math.max(targetV, d.sp - Math.max(d.sp, targetV) * dt / EASE_MS);
    // advance the drawn position toward the latest sim position
    const lx = d.tx - d.px, ly = d.ty - d.py;
    const lag = length(lx, ly);
    if (lag < 1e-6) {
      d.px = d.tx; d.py = d.ty;
      d.svx *= svDecay; d.svy *= svDecay;
      continue;
    }
    let adv = d.sp * dt;
    const catchingUp = d.step > 0 && lag > d.step * 2.5;
    if (catchingUp) adv = Math.max(adv, lag - d.step * 1.5); // fell behind: catch up
    if (targetV <= 0 && !catchingUp) {
      // Stopped: bleed off the remaining lag smoothly (~120ms to settle) instead of snapping.
      const approach = lag * (1 - Math.exp(-dt / STOP_TAU_MS));
      adv = adv > 0 ? Math.min(adv, approach) : approach;
      // Coasting speed decays to 0 before the lag does, which left a ~0.14-tile residue forever. Settle exponentially once close.
      if (lag < STOP_SETTLE_TILES) adv = approach;
    } else {
      if (!(adv > 0)) adv = lag * clamp(dt / EASE_MS, 0, 1); // speed unknown (first step): ease in
      // Never overshoot the true position; ease the final approach smoothly instead of snapping.
      if (adv >= lag) adv = catchingUp ? lag : lag * (1 - Math.exp(-adv / lag));
      else if (!catchingUp && adv > lag * 0.75) adv = lag * (1 - Math.exp(-adv / lag));
    }
    const k = adv / lag;
    const sx = lx * k, sy = ly * k;
    d.px += sx; d.py += sy;
    if (walking) d.dist += length(sx, sy);
    // Smoothed on-screen movement vector (iso screen x ~ dx - dy, screen y ~ (dx + dy) / 2).
    const dsx = sx - sy;
    const dsy = (sx + sy) / 2;
    d.svx = d.svx * svDecay + dsx;
    d.svy = d.svy * svDecay + dsy;
    // Facing from sustained drawn screen-x motion (screen x grows with x - y in the isometric projection).
    // Ignore residual stop/ease-out drift; require hysteresis before switching sides.
    if (walking && targetV > 0) {
      d.idle = 0;
      d.fx = clamp(d.fx + (sx - sy), -FACE_HYST_TILES, FACE_HYST_TILES);
      if (d.fx <= -FACE_HYST_TILES && d.face !== -1) { d.face = -1; d.fx = 0; }
      else if (d.fx >= FACE_HYST_TILES && d.face !== 1) { d.face = 1; d.fx = 0; }

      // 8-way screen direction from the smoothed vector, with hysteresis:
      // neighbouring sectors need ~100ms of persistence; large turns (>30 deg past the
      // 22.5 deg boundary, i.e. >52.5 deg from the current centre) switch immediately.
      if (length(d.svx, d.svy) > 1e-9) {
        const ang = screenAngleFromVec(d.svx, d.svy);
        const newDir = Math.round(ang / 45) % 8;
        if (newDir === d.dir8) {
          d.candDir = newDir;
        } else {
          let diff = Math.abs(ang - d.dir8 * 45);
          if (diff > 180) diff = 360 - diff;
          const pastBoundary = diff > DIR8_BOUNDARY_DEG ? diff - DIR8_BOUNDARY_DEG : 0;
          if (pastBoundary > DIR8_FAST_PAST_BOUNDARY_DEG) {
            d.dir8 = newDir; d.candDir = newDir; d.candAt = now;
          } else if (d.candDir === newDir) {
            if (now - d.candAt >= DIR8_HYST_MS) {
              d.dir8 = newDir; d.candDir = newDir; d.candAt = now;
            }
          } else {
            d.candDir = newDir; d.candAt = now;
          }
        }
      }
    }
  }
  if (newTick) {
    for (let i = 0; i < units.length; i++) { // stationary units face what they work on
      const u = units[i];
      const d = u && disp.get(u.id);
      if (d && !WALK_ACTIONS.has(u.action) && d.step < 0.01) {
        if (++d.idle >= IDLE_FACE_TICKS) {
          d.face = facingFromDir(u.dir); d.fx = 0;
          d.dir8 = dir8FromTileDir(u.dir); d.candDir = d.dir8; d.candAt = now; // GPU sheet uses dir8: face the work tile too
        }
      } else if (d) d.idle = 0;
    }
    if ((frameSerial & 63) === 0) for (const [id, d] of disp) if (frameSerial - d.seen > 120) disp.delete(id);
  }
}

/**
 * Smoothed motion state for a unit (drawn position `px,py`), or null when it has none yet. Cheap: callers cull on
 * the position before building the draw view with civDisplayView.
 * @param {object} u
 */
export function civDisplayState(u) {
  return disp.get(u.id) || null;
}

/** Copy functions by key list: an object literal per unit shape, about ten times faster than `{ ...u }`. */
const copiers = new Map();
function makeCopier(keys) {
  const sig = keys.join();
  let fn = copiers.get(sig);
  if (!fn) {
    const src = keys.map((k) => { const q = JSON.stringify(k); return q + ':u[' + q + ']'; }).join();
    try { fn = new Function('u', 'return {' + src + '}'); } catch { fn = (u) => ({ ...u }); } // no eval under a strict CSP
    copiers.set(sig, fn);
  }
  return fn;
}

/** Shallow copy of `u` (= `{ ...u }`), with the copier remembered on the unit's display state until its keys change. */
function copyUnit(u, d) {
  let keys = d.keys;
  if (keys) {
    let i = 0;
    for (const k in u) if (k !== keys[i++]) { keys = null; break; }
    if (keys && i !== keys.length) keys = null;
  }
  if (!keys) {
    d.keys = Object.keys(u);
    d.copy = makeCopier(d.keys);
  }
  return d.copy(u);
}

/**
 * Draw view of a unit: a shallow copy of the sim unit with the screen facing (`screenFacing`) and distance-driven
 * walk phase (`animTick`) applied; `simUnit` links back to the sim unit for per-unit renderer caches.
 * A copy, not `Object.create(u)`: an object used as a prototype gets its own hidden class in V8, so thousands of
 * units made every property read in the renderer (and in the sim) megamorphic.
 * @param {object} u
 * @param {NonNullable<ReturnType<typeof civDisplayState>>} d
 */
export function civDisplayView(u, d) {
  const view = copyUnit(u, d);
  view.simUnit = u;
  view.screenFacing = d.face;
  view.screenDir8 = d.dir8;
  view.walkDist = d.dist;
  view.sheetTimeSec = animSec;
  // A unit still gliding to its work tile/target must not swing a tool: show the walk pose until it arrives.
  const inTransit = length(d.tx - d.px, d.ty - d.py) > TRANSIT_TILES; // drawn vs sim target (fresh: updated on the tick before drawing)
  if (WORK_ACTIONS_POSE.has(u.action) && inTransit) view.action = 'walk';
  if (WALK_ACTIONS.has(view.action)) view.animTick = d.dist / STRIDE_TILES_PER_TICK;
  return view;
}

/**
 * Smoothed draw state for a unit: `{ x, y, unit }`.
 * @param {object} u
 */
export function civDisplayUnit(u) {
  const d = u ? civDisplayState(u) : null;
  if (!d) return { x: u.x, y: u.y, unit: u };
  return { x: d.px, y: d.py, unit: civDisplayView(u, d) };
}

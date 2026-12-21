/**
 * Sprite-atlas unit renderer (sprite-only; no procedural vector rig).
 *
 * A modular humanoid rig (legs / era-styled torso / arms / head+headgear /
 * tool / basket or quiver) drawn with flat-shaded, outlined Canvas2D paths in
 * a 64x64 logical cell with the feet pivot at (32, 54), then rasterised ONCE
 * per (kind, era, source direction, pose, frame, carry, faction colour) into a
 * cached into a bounded LRU canvas cache and blitted per unit afterwards
 * (`drawImage`). No `Math.random`: every variation is a deterministic
 * function of the pose tables below plus unit fields (`screenDir8`,
 * `walkDist`, `sheetTimeSec`) supplied read-only by civMotion.
 *
 * Directions: five source angles are authored (S, SE, E, NE, N in screen
 * space: screenDir8 4, 3, 2, 1, 0). The remaining three (SW, W, NW) reuse the
 * SE / E / NE rasters mirrored with `scale(-1, 1)` at draw time.
 *
 * Feet stability: at least one foot touches the ground line y=54 in every
 * living frame and no foot ever goes below it (forward steps are clamped to
 * the ground line, swing feet lift by a cosine envelope), so the feet-pivot y
 * is constant across a walk cycle.
 *
 * Death pose & corpse persistence: 6 frames (stagger -> fall -> lie flat)
 * timed by real wall-clock time (`performance.now()`, purely cosmetic and
 * independent of game speed / simulation): ~0.8 s fall, brief rest, then
 * ~2.1 s fade. Because the simulation removes dead units from `state.civUnits`
 * after `DEAD_UNIT_TTL_TICKS`, a bounded render-only corpse Map keeps a
 * snapshot of each dying unit so corpses continue animating and fading in
 * world space until finished, then are deleted (and cleared on state change).
 *
 * Render-only: this module never writes unit/state fields.
 */

import { tileToScreen } from './iso.js';
import { CIV_UNIT_BY_ID, SHAMAN_HEALING_PULSE } from '../config/civUnits.js';
import { glbStats, glbResolve, glbVariantKey, glbSpriteFrameKey, glbUnitSheetFrame, buildGlbUnitSprite, glbSpriteScaleFor, preloadGlbUnits, onGlbUnitsReady, trimSpriteCanvas, setSpriteCacheProbe, glbIndexReady, glbPlanBodyReady, preloadGlbPlan, pinGlbBodyKeys, resetGlbForRetry, glbStateEpoch, GLB_FETCH_TIMEOUT_MS } from './glbUnits.js';
import { loadUnitSpriteAtlas, hasUnitSprite as hasAtlasUnitSprite, getUnitSprite as getAtlasUnitSprite } from './unitSpriteAtlas.js';

/** W3: the sprite cell is 128x128 (pivot 64,108); art is authored in a 64x64 logical space (x VECTOR_ART_SCALE). */
export const VECTOR_CELL_W = 128;
export const VECTOR_CELL_H = 128;
export const VECTOR_PIVOT_X = 64;
export const VECTOR_PIVOT_Y = 108;
/** Logical art units (64 grid) -> cell px. */
export const VECTOR_ART_SCALE = 2;
/** Raster supersample: the 128x128 cell is baked at 256x256 device px (Retina-crisp). */
export const VECTOR_RASTER_SCALE = 2;
/** Cell px -> world px factor (half of the old 0.54 per-64-unit factor, so on-screen size is unchanged). */
export const VECTOR_UNIT_SCALE = 0.27;
// Internal logical (64-grid) pivot used by all rig drawing code.
const LPX = 32;
const LPY = 54;
export const VECTOR_CACHE_MAX = 600;

/** Screen directions authored as source art (screenDir8 values): S, SE, E, NE, N. */
export const VECTOR_SOURCE_DIRS = Object.freeze([4, 3, 2, 1, 0]);

/** Canonical vector unit kinds supported by this rig. */
export const VECTOR_UNIT_KINDS = Object.freeze([
  'villager',
  'warrior',
  'spearman',
  'champion',
  'crossbowman',
  'monk',
  'scholar',
]);

/** Supported era buckets for outfit styling: 0 = Stone, 1 = Bronze, 3 = Medieval. */
export const VECTOR_ERAS = Object.freeze([0, 1, 3]);

/** Canonical poses per vector kind. */
export const VECTOR_POSES_BY_KIND = Object.freeze({
  villager: Object.freeze(['idle', 'walk', 'haul', 'chop', 'mine', 'forage', 'build', 'attack', 'farm', 'death']),
  warrior: Object.freeze(['idle', 'walk', 'attack', 'death']),
  spearman: Object.freeze(['idle', 'walk', 'attack', 'gather', 'death']),
  champion: Object.freeze(['idle', 'walk', 'attack', 'death']),
  crossbowman: Object.freeze(['idle', 'walk', 'attack', 'death']),
  monk: Object.freeze(['idle', 'walk', 'attack', 'death']),
  scholar: Object.freeze(['idle', 'walk', 'attack', 'death']),
});

const TWO_PI = Math.PI * 2;
const INK = 'rgba(52, 30, 14, 0.72)'; // warm dark-umber painted ink contour
const OUTLINE_BOOST = 0.62;
const GROUND_Y = LPY;

const KIND_BY_TYPE = Object.freeze({
  villager: 'villager',
  citizen: 'villager',
  worker: 'villager',
  clubman: 'warrior',
  stone_age_archer: 'crossbowman',
  oldman: 'scholar',
  shaman: 'monk',
  chieftain: 'warrior',
  militia: 'warrior',
  spearman: 'spearman',
  champion: 'champion',
  crossbowman: 'crossbowman',
  monk: 'monk',
  scholar: 'scholar',
});

const VALID_KINDS = new Set(VECTOR_UNIT_KINDS);

const WALK_ACTIONS = new Set(['walk', 'haul', 'move', 'attack_move', 'flee', 'patrol', 'charge']);
const WORK_FRAMES = 4;
/** Interpolated sub-frames between each pair of villager work keys (4 keys x 3 = 12 poses per cycle). */
export const WORK_SUB = 3;
const INTERP_WORK_POSES = new Set(['chop', 'mine', 'build', 'forage']);
/** Villager work bob per key (was frame===1 ? -1.2 : frame===2 ? 0.4 : -0.3; frames 0/3 -0.3). */
const WORK_BOB_KEYS = Object.freeze([-0.3, -1.2, 0.4, -0.3]);
/** Full swing period per work/attack pose (s) on the 4-frame GPU sheets; was 4-6 fps (0.17-1 s per cycle). */
const WORK_CYCLE_SEC = Object.freeze({ chop: 1.8, mine: 1.9, forage: 2.0, gather: 2.0, build: 1.4, attack: 1.0, farm: 0.8 });
const IDLE_FRAMES = 4;
const WALK_FRAMES = 8;
const DEATH_FRAMES = 6;

/**
 * Render-only death timing in real wall-clock ms (cosmetic; never feeds sim):
 * ~0.8 s fall (6 frames) + ~0.8 s resting on ground + ~2.05 s fade (~3.65 s total),
 * ensuring corpses stay visible >= 2 s after the sim removes dead units at 60 ticks
 * (~1.5 s at 1x speed) and are fully gone by 4 s.
 */
const DEATH_FALL_MS = 800;
const DEATH_HOLD_MS = 800;
const DEATH_FADE_MS = 2050;
const VECTOR_CORPSES_MAX = 200;

/** Fallback render-only WeakMap tracking first death timestamp (ms) per sim unit. */
const firstDeadTimeByUnit = new WeakMap();

/**
 * Bounded render-only corpse registry keyed by unit id.
 * @type {Map<string|number, {id:string|number, typeId:string, x:number, y:number, dir:number, screenDir8:number, factionId:any, factionColor:string, eraIndex:number, firstDeadTime:number}>}
 */
const vectorCorpses = new Map();

/** Bound simulation state reference; cleared automatically when state identity changes. */
let boundCorpseState = null;
/** Frame deduplication tokens so detached corpses flush once per rendered frame. */
let lastCorpseFrameToken = NaN;
let lastCorpseFlushMs = -Infinity;
let lastCorpseFlushTick = NaN;
let flushedInUnitPass = false;
let corpseFallbackRafId = 0;
let corpseFallbackTimerId = 0;
let lastFallbackPerfFrame = null;

/* -------------------------------------------------------------------------- */
/* Colour helpers                                                             */
/* -------------------------------------------------------------------------- */

const NAMED_RGB = Object.freeze({
  blue: [59, 130, 246], red: [239, 68, 68], green: [16, 185, 129],
  yellow: [234, 179, 8], amber: [245, 158, 11], white: [248, 250, 252],
  black: [17, 24, 39], orange: [249, 115, 22], purple: [168, 85, 247],
  cyan: [6, 182, 212], teal: [20, 184, 166], pink: [236, 72, 153],
});

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }

/**
 * Per-source-direction anatomy. `stride` = screen move direction, `right` =
 * the figure's anatomical-right screen vector (tool-arm side), `face` =
 * 1 front, 0.85 front-3/4, 0.5 profile, 0.35 back-3/4, 0 back.
 */
const DIR5 = Object.freeze({
  4: { name: 'S', stride: [0, 1], right: [-1, 0], face: 1, shoulderW: 17, hipW: 15, headW: 13, spread: 7 },
  3: { name: 'SE', stride: [0.89, 0.45], right: [-0.45, 0.89], face: 0.85, shoulderW: 15, hipW: 13, headW: 12, spread: 6 },
  2: { name: 'E', stride: [1, 0], right: [0, 1], face: 0.5, shoulderW: 11, hipW: 10, headW: 11.5, spread: 3.4 },
  1: { name: 'NE', stride: [0.89, -0.45], right: [0.45, 0.89], face: 0.35, shoulderW: 14, hipW: 12, headW: 12, spread: 6 },
  0: { name: 'N', stride: [0, -1], right: [1, 0], face: 0, shoulderW: 16, hipW: 14, headW: 12.5, spread: 7 },
});

/** screenDir8 (0 N .. 7 NW) -> { src: sourceDir8, mirror } */
const DIR8_MAP = Object.freeze([
  { src: 0, mirror: false }, // N
  { src: 1, mirror: false }, // NE
  { src: 2, mirror: false }, // E
  { src: 3, mirror: false }, // SE
  { src: 4, mirror: false }, // S
  { src: 3, mirror: true },  // SW  <- mirror SE
  { src: 2, mirror: true },  // W   <- mirror E
  { src: 1, mirror: true },  // NW  <- mirror NE
]);

/* -------------------------------------------------------------------------- */
/* Public kind / era / pose / direction resolution                            */
/* -------------------------------------------------------------------------- */

/** Vector kind for a unit typeId, or null when the unit keeps its old model. */
export function vectorKindForTypeId(typeId) {
  if (typeof typeId !== 'string') return null;
  return KIND_BY_TYPE[typeId] || null;
}

/**
 * Normalize an era index or name into one of the vector outfit buckets:
 * 0 = Stone, 1 = Bronze, 3 = Medieval.
 */
export function normalizeVectorEra(era) {
  if (typeof era === 'string') {
    const s = era.trim().toLowerCase();
    if (s.includes('med') || s.includes('feud')) return 3;
    if (s.includes('bron') || s.includes('iron') || s.includes('class')) return 1;
    const parsed = Number(s);
    if (Number.isFinite(parsed)) return normalizeVectorEra(parsed);
    return 0;
  }
  const n = Number(era);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n >= 3) return 3;
  return 1;
}

/** Read-only era lookup from explicit eraIndex or unit.eraIndex (defaults to 0). */
function resolveUnitEra(unit, explicitEraIndex) {
  if (explicitEraIndex !== null && explicitEraIndex !== undefined && Number.isFinite(Number(explicitEraIndex))) {
    return normalizeVectorEra(Number(explicitEraIndex));
  }
  if (typeof explicitEraIndex === 'string' && explicitEraIndex.length > 0) {
    return normalizeVectorEra(explicitEraIndex);
  }
  if (unit && Number.isFinite(Number(unit.eraIndex))) {
    return normalizeVectorEra(Number(unit.eraIndex));
  }
  return 0;
}

/**
 * Unwrap a civDisplayUnit `Object.create(simUnit)` proxy back to the stable
 * underlying unit object so WeakMap<unit, firstDeadTick> persists across frames
 * without mutating any unit field.
 */
// Safe because unit proxies are created once per sim unit and never re-prototyped (civMotion pools the view
// only while Object.getPrototypeOf(view) === u, creating a new view otherwise); WeakMap dies with the object.
const canonicalUnitCache = new WeakMap();
function canonicalUnitKey(unit) {
  if (!unit || typeof unit !== 'object') return null;
  const cached = canonicalUnitCache.get(unit);
  if (cached !== undefined) return cached;
  let cur = unit;
  while (true) {
    const proto = Object.getPrototypeOf(cur);
    if (!proto || proto === Object.prototype || !Object.prototype.hasOwnProperty.call(proto, 'typeId')) {
      canonicalUnitCache.set(unit, cur);
      return cur;
    }
    cur = proto;
  }
}

export function framesForVectorPose(pose) {
  if (pose === 'death') return DEATH_FRAMES;
  if (pose === 'walk' || pose === 'haul') return WALK_FRAMES;
  if (pose === 'idle') return IDLE_FRAMES;
  return WORK_FRAMES;
}

export function normalizeVectorCarry(carryType) {
  const c = typeof carryType === 'string' ? carryType.toLowerCase() : '';
  if (c === 'stone' || c === 'rock') return 'stone';
  if (c === 'gold') return 'gold';
  if (c === 'iron' || c === 'ore' || c === 'metal' || c === 'coal') return 'ore';
  if (c === 'food' || c === 'berry' || c === 'berries' || c === 'wheat' || c === 'fruit') return 'food';
  return 'wood';
}

/** Canonical vector pose for (kind, raw action/pose name). */
export function normalizeVectorPose(kind, raw) {
  const a = typeof raw === 'string' ? raw : 'idle';
  if (a === 'dead' || a === 'death') return 'death';
  if (a === 'hit') return 'hit'; // flinch: set by vectorPoseForUnit only when the GLB body has a 'hit' clip
  if (WALK_ACTIONS.has(a) && a !== 'haul') return 'walk';
  if (a === 'haul') return kind === 'villager' ? 'haul' : 'walk';
  if (kind === 'monk' && (a === 'heal' || a === 'convert')) return 'attack';
  if (a === 'gather' && kind === 'villager') return 'forage';
  if ((a === 'gather' || a === 'forage') && kind === 'spearman') return 'gather';
  if (a === 'chop' || a === 'mine' || a === 'forage' || a === 'build' || a === 'attack' || a === 'farm') {
    if (kind === 'villager') return a;
    return (a === 'attack' || a === 'chop' || a === 'mine' || a === 'build') ? 'attack' : 'idle';
  }
  return 'idle';
}

/** Tile-space dir (0 E, 1 SE, 2 S, 3 SW, 4 W, 5 NW, 6 N, 7 NE) -> screenDir8. */
function screenDir8FromTileDir(dir) {
  if (!Number.isFinite(dir)) return 3;
  const a = Math.round(dir) * (Math.PI / 4);
  const sx = Math.cos(a) - Math.sin(a);
  const sy = (Math.cos(a) + Math.sin(a)) / 2;
  let deg = (Math.atan2(sx, -sy) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return Math.round(deg / 45) % 8;
}

/**
 * Screen-space 8-way direction (0 N, 1 NE, 2 E, 3 SE, 4 S, 5 SW, 6 W, 7 NW):
 * `screenDir8` when present, else converted from tile-space `dir`, else from
 * `screenFacing`, else SE (a readable front three-quarter).
 */
export function resolveVectorDir8(unit) {
  const u = unit || {};
  const sd = u.screenDir8;
  const sdN = typeof sd === 'number' ? sd : Number(sd);
  if (Number.isFinite(sdN)) {
    const d = Math.round(sdN);
    return ((d % 8) + 8) % 8;
  }
  const dr = u.dir;
  const drN = typeof dr === 'number' ? dr : Number(dr);
  if (Number.isFinite(drN)) return screenDir8FromTileDir(drN);
  if (u.screenFacing === -1) return 6;
  if (u.screenFacing === 1) return 2;
  return 3;
}

function timeSecFor(unit, tick) {
  if (unit && Number.isFinite(Number(unit.sheetTimeSec))) return Number(unit.sheetTimeSec);
  if (unit && Number.isFinite(Number(unit.animTick))) return Number(unit.animTick) / 40;
  return (Number.isFinite(tick) ? tick : 0) / 40;
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function resolveGameState(explicitState = null) {
  if (explicitState) return explicitState;
  try {
    return typeof window !== 'undefined' ? (window.__renderer?.game?.state ?? null) : null;
  } catch {
    return null;
  }
}

function syncCorpseState(state) {
  if (!state) return;
  if (boundCorpseState !== null && state !== boundCorpseState) {
    vectorCorpses.clear();
    lastCorpseFrameToken = NaN;
    lastCorpseFlushMs = -Infinity;
    lastCorpseFlushTick = NaN;
    flushedInUnitPass = false;
    lastFallbackPerfFrame = null;
  }
  boundCorpseState = state;
}

/** Compute death frame (0..5) and fade alpha (0..1) from wall-clock elapsed ms. */
function computeDeathTimingFromStart(firstDeadTime, now) {
  const elapsed = Math.max(0, now - firstDeadTime);
  if (elapsed < DEATH_FALL_MS) {
    return {
      frame: Math.min(DEATH_FRAMES - 1, Math.floor((elapsed / DEATH_FALL_MS) * DEATH_FRAMES)),
      alpha: 1,
      done: false,
    };
  }
  const afterFall = elapsed - DEATH_FALL_MS;
  if (afterFall < DEATH_HOLD_MS) {
    return {
      frame: DEATH_FRAMES - 1,
      alpha: 1,
      done: false,
    };
  }
  const fadeElapsed = afterFall - DEATH_HOLD_MS;
  const fadeProgress = fadeElapsed / DEATH_FADE_MS;
  if (fadeProgress >= 1) {
    return { frame: DEATH_FRAMES - 1, alpha: 0, done: true };
  }
  const alpha = clamp(1 - fadeProgress, 0, 1);
  return { frame: DEATH_FRAMES - 1, alpha, done: alpha <= 0.01 };
}

/** Resolve or initialize the first-dead wall-clock timestamp for a unit. */
function getOrInitFirstDeadTime(unit, now) {
  const key = canonicalUnitKey(unit);
  let firstTime = key ? firstDeadTimeByUnit.get(key) : undefined;
  if (firstTime === undefined && unit && unit.id != null) {
    const existing = vectorCorpses.get(unit.id);
    if (existing) firstTime = existing.firstDeadTime;
  }
  if (firstTime === undefined || now < firstTime) {
    firstTime = now;
  }
  if (key) firstDeadTimeByUnit.set(key, firstTime);
  return firstTime;
}

/** Record (or refresh position/color of) a corpse snapshot keyed by unit id. */
function recordVectorCorpse(unit, factionColor, eraIndex, firstDeadTime, state) {
  syncCorpseState(state);
  if (!unit || unit.id == null) return null;
  const id = unit.id;
  const existing = vectorCorpses.get(id);
  if (existing) {
    if (Number.isFinite(unit.x) && Number.isFinite(unit.y)) {
      existing.x = Number(unit.x);
      existing.y = Number(unit.y);
    }
    if (typeof factionColor === 'string' && factionColor) {
      existing.factionColor = factionColor;
    }
    return existing;
  }
  if (!Number.isFinite(unit.x) || !Number.isFinite(unit.y)) return null;
  const snap = {
    id,
    typeId: typeof unit.typeId === 'string' ? unit.typeId : 'villager',
    carry: workerResource(unit, 'death'),
    x: Number(unit.x),
    y: Number(unit.y),
    dir: Number.isFinite(Number(unit.dir)) ? Number(unit.dir) : 0,
    screenDir8: resolveVectorDir8(unit),
    factionId: unit.factionId ?? null,
    factionColor: typeof factionColor === 'string' && factionColor ? factionColor : '#3b82f6',
    eraIndex: normalizeVectorEra(eraIndex),
    realEra: Number.isFinite(Number(eraIndex)) ? Math.max(0, Math.trunc(Number(eraIndex))) : null,
    firstDeadTime,
  };
  vectorCorpses.set(id, snap);
  while (vectorCorpses.size > VECTOR_CORPSES_MAX) {
    const oldestKey = vectorCorpses.keys().next().value;
    vectorCorpses.delete(oldestKey);
  }
  scheduleCorpseFallbackRaf();
  return snap;
}

/** Compute death frame (0..5), fade alpha (0..1), and firstDeadTime for a dead unit. */
function computeDeathTiming(unit, now) {
  const firstDeadTime = getOrInitFirstDeadTime(unit, now);
  const dt = computeDeathTimingFromStart(firstDeadTime, now);
  return { ...dt, firstDeadTime };
}

/** Sim ticks the 'hit' clip plays after a unit takes damage (unit.lastHitTick, civCombat.js applyUnitDamage). */
export const HIT_FLINCH_TICKS = 16;

/**
 * Flinch progress in [0,1) when the unit was hit less than HIT_FLINCH_TICKS ago and its GLB body has a 'hit' clip
 * (with the same outfit as its current pose), else null. Bodies without the clip keep their normal pose.
 */
function flinchPhase(u, tick, kind, basePose, eraIndex, carry) {
  const rawT0 = u.lastHitTick;
  if (rawT0 === undefined) return null; // Number(undefined) is NaN: same as the finite check below
  const t0 = typeof rawT0 === 'number' ? rawT0 : Number(rawT0);
  const t = typeof tick === 'number' ? tick : Number(tick);
  if (!Number.isFinite(t0) || t0 < 0 || !Number.isFinite(t)) return null;
  const elapsed = t - t0;
  if (elapsed < 0 || elapsed >= HIT_FLINCH_TICKS) return null;
  const era = realUnitEra(u, eraIndex);
  const r = glbResolve({ kind, typeId: u.typeId, variant: u.id, eraIndex: era, pose: 'hit', carry });
  if (!r || r.static) return null;
  const base = glbResolve({ kind, typeId: u.typeId, variant: u.id, eraIndex: era, pose: basePose, carry });
  if (!base || base.entryKey !== r.entryKey) return null;
  return elapsed / HIT_FLINCH_TICKS;
}

/* Chieftain visual gestures (render-only, deterministic from sim tick; no sim writes).
 * rally/command: one-time 0.8s windows (32 ticks @40TPS) after battleLab.startTick while walk/idle.
 * ground_slam: occasional strike variation. civCombat resets attackCooldown to the static period
 * on the strike tick, then decrements it every tick while action stays 'attack', so
 * strikeTick = tick - (period - remaining) and bucket = floor(strikeTick / period) are cycle-stable.
 * Buckets are tick-based, so intermittent combat yields occasional (not literally every-4th) slams.
 * All gated on the same GLB body actually having the clip; hot path checks typeId first. */
const GESTURE_TICKS = 32;
const SLAM_BUCKET_MOD = 4;
function battleElapsed(tick) {
  const start = Number(resolveGameState()?.civRts?.battleLab?.startTick);
  const t = Number(tick);
  return Number.isFinite(start) && Number.isFinite(t) ? t - start : null;
}
function hasClip(u, kind, eraIndex, pose) {
  const r = glbResolve({ kind, typeId: u.typeId, variant: u.id, eraIndex: realUnitEra(u, eraIndex), pose, carry: null });
  return !!r && !r.static && r.clip === pose;
}
/** Returns {pose, phase} for a chieftain gesture, or null. Pose+phase computed together (single timing read). */
function chieftainGesture(u, tick, basePose, eraIndex, kind) {
  if (basePose === 'attack') {
    const period = Math.max(1, Math.round(Number(CIV_UNIT_BY_ID[u.typeId]?.attackCooldown) || 24));
    const remain = Number(u.attackCooldown), t = Number(tick);
    if (!Number.isFinite(remain) || remain <= 0 || !Number.isFinite(t)) return null;
    const elapsed = Math.min(period - 1, Math.max(0, period - Math.round(remain)));
    const strikeTick = t - elapsed;
    if ((((Math.floor(strikeTick / period) % SLAM_BUCKET_MOD) + SLAM_BUCKET_MOD) % SLAM_BUCKET_MOD) !== SLAM_BUCKET_MOD - 1) return null;
    return hasClip(u, kind, eraIndex, 'ground_slam') ? { pose: 'ground_slam', phase: elapsed / period } : null;
  }
  const e = battleElapsed(tick);
  if (e === null || e < 0 || e >= GESTURE_TICKS * 2) return null;
  const pose = e < GESTURE_TICKS ? (basePose === 'walk' ? 'rally' : null) : (basePose === 'walk' || basePose === 'idle' ? 'command' : null);
  return pose && hasClip(u, kind, eraIndex, pose) ? { pose, phase: (e % GESTURE_TICKS) / GESTURE_TICKS } : null;
}


/* Shaman Healing Pulse gesture (render-only, deterministic from sim tick; no sim writes).
 * Civ combat sets unit.shamanCastTick at cast start (absolute tick, 0 is valid) and keeps it
 * through the full castTicks (32 ticks = 0.8s at 40 TPS, the Recover clip); the heal burst lands
 * at castHitTicks (16 = clip midpoint). The Recover clip plays from that real cast tick over
 * idle/walk/attack alike, so ordinary offensive attacks never trigger a false healing animation.
 * Hit flinch and death are prioritized by vectorPoseForUnit before this gesture is consulted.
 * A missing/non-finite cast tick, a tick before the cast, an expired cast, or a body without
 * the clip all fall through to the unit's normal pose. Gated on typeId first (hot path). */
const SHAMAN_CAST_TICKS = Math.max(1, Math.round(Number(SHAMAN_HEALING_PULSE?.castTicks) || 32));
function shamanRecoverGesture(u, tick, basePose, eraIndex, kind) {
  if (basePose === 'death') return null;
  const start = u.shamanCastTick;
  if (!Number.isFinite(start) || start < 0) return null;
  const t = Number(tick);
  if (!Number.isFinite(t)) return null;
  const elapsed = t - start;
  if (elapsed < 0 || elapsed >= SHAMAN_CAST_TICKS) return null;
  return hasClip(u, kind, eraIndex, 'recover') ? { pose: 'recover', phase: elapsed / SHAMAN_CAST_TICKS } : null;
}

function workerResource(unit, pose) {
  if (pose === 'forage') return 'food';
  if (pose === 'haul' || ((pose === 'walk' || pose === 'death') && unit.targetResourceId != null) ||
      (pose === 'death' && unit.carryAmt > 0)) return normalizeVectorCarry(unit.carryType || unit.resourceType);
  return null;
}

/** Pose + frame + carry + direction for a live unit (read-only). */
export function vectorPoseForUnit(unit, tick = 0, now = nowMs(), eraIndex = null, kindOverride = undefined) {
  const u = unit || {};
  const kind = kindOverride !== undefined ? kindOverride : vectorKindForTypeId(u.typeId);
  const basePose = normalizeVectorPose(kind, typeof u.action === 'string' ? u.action : 'idle');
  const baseCarry = kind === 'villager' ? workerResource(u, basePose) : null;
  const hitPhase = basePose === 'death' ? null : flinchPhase(u, tick, kind, basePose, eraIndex, baseCarry);
  const gesture = (hitPhase === null && u.typeId === 'chieftain') ? chieftainGesture(u, tick, basePose, eraIndex, kind)
    : (hitPhase === null && u.typeId === 'shaman') ? shamanRecoverGesture(u, tick, basePose, eraIndex, kind) : null;
  const pose = hitPhase === null ? (gesture?.pose || basePose) : 'hit';
  const frames = (pose === 'rally' || pose === 'command' || pose === 'ground_slam' || pose === 'recover') ? 8 : framesForVectorPose(pose);
  let frame = 0;
  let sub = 0;
  // cycle position in [0,1) for GLB bakes (any baked frame count; see glbFrameIndex); null for death
  let phase = null;
  let deathAlpha = 1;
  let deathDone = false;
  let firstDeadTime = null;

  if (pose === 'death') {
    const dt = computeDeathTiming(u, now);
    frame = dt.frame;
    deathAlpha = dt.alpha;
    deathDone = dt.done;
    firstDeadTime = dt.firstDeadTime;
  } else {
    const key = canonicalUnitKey(u);
    if (key && firstDeadTimeByUnit.has(key)) firstDeadTimeByUnit.delete(key);
    if (u.id != null && vectorCorpses.has(u.id)) vectorCorpses.delete(u.id);
    if (pose === 'hit') {
      phase = hitPhase;
      frame = Math.floor(hitPhase * frames);
    } else if (pose === 'rally' || pose === 'command' || pose === 'ground_slam' || pose === 'recover') {
      phase = gesture?.phase ?? 0;
      frame = Math.floor(phase * 8) % 8;
    } else if (pose === 'walk' || pose === 'haul') {
      let dist = Number(u.walkDist);
      if (!Number.isFinite(dist)) {
        const at = Number(u.animTick);
        dist = Number.isFinite(at) ? at * 0.055 : (Number.isFinite(tick) ? tick * 0.055 : 0);
      }
      frame = Math.floor((dist / 1.1) * WALK_FRAMES) % WALK_FRAMES;
      phase = (((dist / 1.1) % 1) + 1) % 1;
    } else if (pose === 'idle') {
      const _sec = timeSecFor(u, tick);
      frame = Math.floor(_sec * 2) % IDLE_FRAMES;
      phase = (((( _sec * 2) / IDLE_FRAMES) % 1) + 1) % 1;
    } else {
      // Work/attack: one full sheet cycle per action-specific period (slow, readable swings; was 4-6 fps).
      const cycleSec = WORK_CYCLE_SEC[pose] ?? 1.2;
      const sec = timeSecFor(u, tick);
      phase = (((sec % cycleSec) + cycleSec) % cycleSec) / cycleSec;
      const interp = kind === 'villager' && INTERP_WORK_POSES.has(pose);
      const steps = interp ? WORK_FRAMES * WORK_SUB : WORK_FRAMES;
      const idx = Math.floor(phase * steps) % steps;
      frame = interp ? Math.floor(idx / WORK_SUB) : idx;
      sub = interp ? idx % WORK_SUB : 0;
    }
    frame = ((frame % frames) + frames) % frames;
  }

  const dir8 = resolveVectorDir8(u);
  const mapped = DIR8_MAP[dir8];
  const carry = pose === 'hit' ? baseCarry : (kind === 'villager' ? workerResource(u, pose) : null);
  return {
    kind, pose, frame, carry, dir8,
    srcDir: mapped.src, mirror: mapped.mirror, sub, phase,
    deathAlpha, deathDone, firstDeadTime,
  };
}

/* -------------------------------------------------------------------------- */
/* Pose tables: body-basis hand offsets + tool directions per frame           */
/*                                                                            */
/* Hand offset = stride*fwd + sideVec*out + (0,-up). Tool direction is given */
/* in the same basis: {stride, side, up} mixed by (stride, right, up).       */
/* -------------------------------------------------------------------------- */

const SWING_CHOP = [
  { tool: { fwd: -3, up: 8, out: 3 }, off: { fwd: -3, up: 5, out: 5 }, lean: -3, dir: { s: -0.2, side: 0.12, up: 1 } },
  { tool: { fwd: -4, up: 10.5, out: 3 }, off: { fwd: -3, up: 6, out: 5 }, lean: -4, dir: { s: -0.5, side: 0.1, up: 1 } },
  { tool: { fwd: 10, up: -6, out: 4 }, off: { fwd: -5, up: -3, out: 6 }, lean: 4.5, dir: { s: 1, side: 0.1, up: -0.35 } },
  { tool: { fwd: 6, up: 0, out: 3.5 }, off: { fwd: -3, up: 1, out: 5 }, lean: 1.5, dir: { s: 0.5, side: 0.15, up: 0.5 } },
];
const SWING_MINE = [
  { tool: { fwd: -2, up: 5.5, out: 3 }, off: { fwd: -3, up: 3, out: 5 }, lean: -2.5, dir: { s: -0.3, side: 0.15, up: 1 } },
  { tool: { fwd: -3, up: 6.5, out: 3 }, off: { fwd: -3, up: 3.5, out: 5 }, lean: -3, dir: { s: -0.45, side: 0.12, up: 1 } },
  { tool: { fwd: 9, up: -7, out: 4 }, off: { fwd: -5, up: -2, out: 6 }, lean: 4, dir: { s: 0.85, side: 0.1, up: -0.75 } },
  { tool: { fwd: 5, up: -2, out: 3.5 }, off: { fwd: -3, up: 0, out: 5 }, lean: 1.5, dir: { s: 0.55, side: 0.15, up: 0.25 } },
];
const SWING_BUILD = [
  { tool: { fwd: -1, up: 6, out: 3 }, off: { fwd: -1, up: 1, out: 5 }, lean: -1.5, dir: { s: -0.2, side: 0.18, up: 1 } },
  { tool: { fwd: -2, up: 6.5, out: 3 }, off: { fwd: -1, up: 1.5, out: 5 }, lean: -2, dir: { s: -0.3, side: 0.15, up: 1 } },
  { tool: { fwd: 6.5, up: -4.5, out: 4 }, off: { fwd: -3, up: -1, out: 6 }, lean: 3, dir: { s: 0.9, side: 0.12, up: -0.45 } },
  { tool: { fwd: 4, up: -0.5, out: 3.5 }, off: { fwd: -2, up: 0, out: 5 }, lean: 1, dir: { s: 0.55, side: 0.15, up: 0.35 } },
];
const SWING_CLUB = [
  { tool: { fwd: -2, up: 5.5, out: 3 }, off: { fwd: 3, up: -1.5, out: 3 }, lean: -2, dir: { s: -0.3, side: 0.15, up: 1 } },
  { tool: { fwd: -3, up: 6.5, out: 3 }, off: { fwd: 3, up: -1.5, out: 3 }, lean: -2.5, dir: { s: -0.45, side: 0.12, up: 1 } },
  { tool: { fwd: 8.5, up: -6, out: 4 }, off: { fwd: 3.5, up: -1, out: 3 }, lean: 4, dir: { s: 0.95, side: 0.1, up: -0.45 } },
  { tool: { fwd: 5, up: -1, out: 3.5 }, off: { fwd: 3, up: -1.5, out: 3 }, lean: 1.5, dir: { s: 0.6, side: 0.15, up: 0.3 } },
];
const SWING_SWORD = [
  { tool: { fwd: -2.5, up: 6, out: 3.5 }, off: { fwd: 3.2, up: -1, out: 3 }, lean: -2.2, dir: { s: -0.35, side: 0.2, up: 1 } },
  { tool: { fwd: -3.5, up: 7, out: 3 }, off: { fwd: 3.2, up: -1, out: 3 }, lean: -2.8, dir: { s: -0.5, side: 0.15, up: 1 } },
  { tool: { fwd: 9, up: -5.5, out: 4 }, off: { fwd: 3.8, up: -0.5, out: 3 }, lean: 4, dir: { s: 0.98, side: 0.15, up: -0.4 } },
  { tool: { fwd: 5.5, up: -1.5, out: 3.5 }, off: { fwd: 3, up: -1, out: 3 }, lean: 1.5, dir: { s: 0.65, side: 0.15, up: 0.25 } },
];
const THRUST_SPEAR = [
  { tool: { fwd: 1, up: 1, out: 3 }, off: { fwd: 3, up: -1.5, out: 3 }, lean: 0 },
  { tool: { fwd: -2, up: 1, out: 3 }, off: { fwd: 3, up: -1.5, out: 3 }, lean: -0.5 },
  { tool: { fwd: 8, up: 0, out: 3.5 }, off: { fwd: 3.5, up: -1, out: 3 }, lean: 3 },
  { tool: { fwd: 4, up: 0.5, out: 3.5 }, off: { fwd: 3, up: -1.5, out: 3 }, lean: 1.5 },
];
const CROSSBOW_ATTACK = [
  // Frame 0: raise & aim
  { tool: { fwd: 4.5, up: 2.2, out: 2.2 }, off: { fwd: 5.8, up: 2, out: 1 }, lean: 1, crouch: 0, headDown: 0, dir: { s: 1, side: 0.04, up: 0.08 } },
  // Frame 1: shoot / loose bolt
  { tool: { fwd: 3, up: 2.8, out: 2.2 }, off: { fwd: 4.8, up: 2.6, out: 1 }, lean: -0.8, crouch: 0, headDown: 0, dir: { s: 1, side: 0.04, up: 0.14 } },
  // Frame 2: reload — lower crossbow & pull string
  { tool: { fwd: 4.5, up: -4.5, out: 2.5 }, off: { fwd: 3, up: -2, out: 1.8 }, lean: 3, crouch: 2.8, headDown: 1.8, dir: { s: 0.55, side: 0.06, up: -0.85 } },
  // Frame 3: reload — seat bolt & raise
  { tool: { fwd: 4, up: -1, out: 2.4 }, off: { fwd: 4.5, up: 0.5, out: 1.5 }, lean: 1.2, crouch: 1.2, headDown: 0.6, dir: { s: 0.85, side: 0.05, up: -0.25 } },
];
const MONK_CAST = [
  // Raise both arms (heal / convert gesture)
  { tool: { fwd: 2, up: 6.5, out: 3.8 }, off: { fwd: 2, up: 6.5, out: 3.8 }, lean: -0.6, dir: { s: 0.1, side: 0.05, up: 1 } },
  { tool: { fwd: 2.5, up: 9, out: 4.5 }, off: { fwd: 2.5, up: 9, out: 4.5 }, lean: -1.4, dir: { s: 0.05, side: 0.05, up: 1 } },
  { tool: { fwd: 3, up: 10, out: 5 }, off: { fwd: 3, up: 10, out: 5 }, lean: -1.8, dir: { s: 0.08, side: 0.05, up: 1 } },
  { tool: { fwd: 2.5, up: 8.5, out: 4.2 }, off: { fwd: 2.5, up: 8.5, out: 4.2 }, lean: -1.0, dir: { s: 0.05, side: 0.05, up: 1 } },
];
const SCHOLAR_GESTURE = [
  // Frame 0: raise scroll chest-high
  { tool: { fwd: 2.8, up: 2.4, out: 2.6 }, off: { fwd: 2.2, up: 0.8, out: 2.2 }, lean: 0.4, headDown: 0.4, dir: { s: 0.5, side: 0.1, up: 0.85 } },
  // Frame 1: lift scroll high to unfurl
  { tool: { fwd: 3.8, up: 6.2, out: 3.2 }, off: { fwd: 2.8, up: 2.8, out: 2.8 }, lean: -0.6, headDown: -0.4, dir: { s: 0.35, side: 0.12, up: 0.95 } },
  // Frame 2: emphatic forward gesture with unfurled scroll
  { tool: { fwd: 5.6, up: 7.0, out: 3.6 }, off: { fwd: 3.4, up: 4.2, out: 3.4 }, lean: 1.6, headDown: -0.2, dir: { s: 0.72, side: 0.1, up: 0.7 } },
  // Frame 3: lower scroll smoothly
  { tool: { fwd: 3.6, up: 3.4, out: 2.8 }, off: { fwd: 2.4, up: 1.8, out: 2.4 }, lean: 0.6, headDown: 0.2, dir: { s: 0.55, side: 0.1, up: 0.85 } },
];
const FORAGE_FRAMES = [
  { tool: { fwd: 7, up: -9, out: 4 }, off: { fwd: -2, up: 5, out: 5 }, lean: 3.5, crouch: 4.5 },
  { tool: { fwd: 9, up: -11, out: 4 }, off: { fwd: -2, up: 5, out: 5 }, lean: 4, crouch: 6 },
  { tool: { fwd: 7, up: -8, out: 4 }, off: { fwd: -1, up: 6, out: 5 }, lean: 3, crouch: 4 },
  { tool: { fwd: 5, up: -5, out: 4 }, off: { fwd: 0, up: 6, out: 5 }, lean: 2, crouch: 3.5 },
];

/** 6-frame death progression: stagger -> stumble -> fall -> impact -> settle -> lie flat. */
const DEATH_STAGES = [
  { rot: -0.22, cx: 31.2, cy: 36, sy: 0.98, crouch: 2.5, headDown: -1.0, dust: 0, shadowRx: 13.5 },
  { rot: -0.58, cx: 29.8, cy: 40, sy: 0.94, crouch: 3.8, headDown: -0.4, dust: 0, shadowRx: 15 },
  { rot: -1.04, cx: 29.5, cy: 45, sy: 0.86, crouch: 2.6, headDown: 0.4, dust: 0, shadowRx: 17 },
  { rot: -1.40, cx: 30.8, cy: 49.5, sy: 0.76, crouch: 1.0, headDown: 0.8, dust: 1, shadowRx: 19.5 },
  { rot: -1.53, cx: 31.6, cy: 51, sy: 0.70, crouch: 0.2, headDown: 1.0, dust: 0.55, shadowRx: 20.5 },
  { rot: -1.5708, cx: 32, cy: 52, sy: 0.66, crouch: 0, headDown: 1.0, dust: 0, shadowRx: 21 },
];

/**
 * Bake (or fetch) one vector sprite. `srcDir8` is a SOURCE direction
 * (0 N, 1 NE, 2 E, 3 SE, 4 S); mirroring happens at draw time.
 * `eraIndex`: 0 = Stone, 1 = Bronze, 3 = Medieval (normalized & included in cache key).
 */
export function getVectorUnitSprite(kind, srcDir8, pose, frame, teamColor, carryType = null, eraIndex = 0, sub = 0, variant = undefined, typeId = null, realEraIndex = null, zoom = null, phase = null) {
  const k = VALID_KINDS.has(kind) ? kind : (vectorKindForTypeId(kind) || 'villager');
  const era = normalizeVectorEra(eraIndex);
  const dirKey = DIR5[srcDir8] ? Number(srcDir8) : 3;
  const p = normalizeVectorPose(k, pose);
  const frames = framesForVectorPose(p);
  const f = ((Math.round(Number(frame) || 0) % frames) + frames) % frames;
  const carry = carryType || p === 'haul' ? normalizeVectorCarry(carryType) : (p === 'forage' ? 'food' : '');
  const colorKey = typeof teamColor === 'string' && teamColor ? teamColor.toLowerCase() : '#3b82f6';
  // Baked sprite atlas body: used when loaded and supported; missing sprite draws nothing (never a vector figure).
  // realEraIndex = the unit's real era (CIV_ERAS index 0..7) for era-specific index entries; `era` above stays the vector bucket.
  if (glbResolve({ kind: k, typeId, variant, eraIndex: realEraIndex, pose: p, carry })) {
    if (!glbStats.ready) {
      preloadGlbUnits();
      glbStats.fallbacks++;
    } else {
      const sc = glbSpriteScaleFor(zoom);
      // baked frame (not the game frame) in the key: bakes may have more frames than the vector cycle (glbFrameIndex)
      const fk = glbSpriteFrameKey({ kind: k, typeId, variant, eraIndex: realEraIndex, pose: p, carry, frame: f, gameFrames: frames, phase }) || f;
      const gk = 'glb|' + k + '|' + dirKey + '|' + p + '|' + fk + '|' + colorKey + '|e' + (realEraIndex ?? '-') + '|s' + sc + '|' + glbVariantKey(k, variant, typeId, realEraIndex, p, carry);
      const gh = spriteCache.get(gk);
      if (gh) {
        spriteCache.delete(gk);
        spriteCache.set(gk, gh);
        return gh;
      }
      const gs = buildGlbUnitSprite({ kind: k, srcDir: dirKey, pose: p, carry, frame: f, gameFrames: frames, teamColor: colorKey, variant, typeId, eraIndex: realEraIndex, scale: sc, phase });
      if (gs) {
        gs.key = gk;
        putSprite(gk, gs);
        return gs;
      }
    }
  }
  // The vector figure has no flinch pose: stand still while a 'hit' GLB body is not available.
  if (p === 'hit') return getVectorUnitSprite(kind, srcDir8, 'idle', 0, teamColor, carryType, eraIndex, 0, variant, typeId, realEraIndex, zoom, null);
  return null;
}

/** Sprite-cache byte budget (trimmed canvases, RGBA). Count cap VECTOR_CACHE_MAX still applies. */
export const VECTOR_CACHE_MAX_BYTES = 16 * 1024 * 1024;
const spriteCache = new Map();
let spriteCacheBytes = 0;
const spriteBytesOf = (sp) => (sp && sp.canvas ? sp.canvas.width * sp.canvas.height * 4 : 0);

/** LRU insert (bounded by VECTOR_CACHE_MAX and VECTOR_CACHE_MAX_BYTES; evicted canvases are released). */
function putSprite(key, sprite) {
  const prev = spriteCache.get(key);
  if (prev) spriteCacheBytes -= spriteBytesOf(prev);
  spriteCache.set(key, sprite);
  spriteCacheBytes += spriteBytesOf(sprite);
  while (spriteCache.size > VECTOR_CACHE_MAX || (spriteCacheBytes > VECTOR_CACHE_MAX_BYTES && spriteCache.size > 1)) {
    const oldest = spriteCache.keys().next().value;
    const evicted = spriteCache.get(oldest);
    spriteCache.delete(oldest);
    spriteCacheBytes -= spriteBytesOf(evicted);
    if (evicted && evicted.canvas) { evicted.canvas.width = 0; evicted.canvas.height = 0; }
  }
}

export function vectorUnitCacheSize() { return spriteCache.size; }
export function vectorUnitCacheBytes() { return spriteCacheBytes; }
setSpriteCacheProbe(() => ({ count: spriteCache.size, bytes: spriteCacheBytes }));

export function clearVectorUnitCache() {
  for (const s of spriteCache.values()) {
    if (s && s.canvas) { s.canvas.width = 0; s.canvas.height = 0; }
  }
  spriteCache.clear();
  spriteCacheBytes = 0;
}

/**
 * Placement of a cached sprite inside its full cell frame (cellW x scale by cellH x scale; pivot in frame px).
 * Trimmed sprites: the canvas is frame[ox..ox+w, oy..oy+h]. Untrimmed (no `trim`): ox = oy = 0, w/h = frame size.
 * Scale/position: draw or quad size = frame size * (w / full); origin shifted by (ox, oy) in frame px.
 */
export function vectorSpriteLayout(spr) {
  const S = spr.scale || VECTOR_RASTER_SCALE;
  const t = spr.trim || { x: 0, y: 0 };
  return {
    full: (spr.cellW || VECTOR_CELL_W) * S,
    fullH: (spr.cellH || VECTOR_CELL_H) * S,
    ox: t.x, oy: t.y,
    w: spr.canvas.width, h: spr.canvas.height,
    px: (spr.pivotX ?? VECTOR_PIVOT_X) * S, py: (spr.pivotY ?? VECTOR_PIVOT_Y) * S,
  };
}

/** Death fades stay on Canvas. Read the PNG rectangle directly, without trimming a canvas for each frame. */
function drawVectorGroundShadow(ctx, isDeath = false, deathSt = null) {
  if (!ctx) return;
  const rx = deathSt?.shadowRx ?? 19;
  ctx.save();
  ctx.fillStyle = 'rgba(22, 16, 10, 0.30)';
  ctx.beginPath(); ctx.ellipse(isDeath ? rx*0.16+3 : 5.8, isDeath ? 1.5 : 2.2, isDeath ? rx : 14.5, isDeath ? 4.2 : 5.4, 0.12, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = 'rgba(18, 12, 6, 0.52)';
  ctx.beginPath(); ctx.ellipse(0, 0.4, isDeath ? rx*0.62 : 8.6, isDeath ? 2.5 : 3.0, 0, 0, Math.PI*2); ctx.fill();
  ctx.restore();
}
export function drawFootLockedShadow(ctx, feet, mirror = false) {
  if (!ctx || !feet || feet.length === 0) return;
  let mx = 0, my = 0;
  for (const f of feet) { mx += mirror ? -f.x : f.x; my += f.y; }
  mx /= feet.length; my /= feet.length;
  ctx.save();
  ctx.fillStyle = 'rgba(26, 22, 12, 0.24)';
  ctx.beginPath(); ctx.ellipse(mx + 3.5, my + 1.2, 11.5, 4.2, 0.14, 0, Math.PI*2); ctx.fill();
  for (const f of feet) {
    const planted = 1 - Math.min(1, Math.max(0, (f.lift||0) / 5));
    ctx.fillStyle = 'rgba(18, 12, 6, ' + (0.28 + 0.34 * planted).toFixed(3) + ')';
    ctx.beginPath(); ctx.ellipse(mirror ? -f.x : f.x, f.y + 0.2, 3.9 - 0.8 * (1 - planted), 1.7, 0, 0, Math.PI*2); ctx.fill();
  }
  ctx.restore();
}
function drawDeathSheet(ctx, sheet) {
  const f = sheet.frame;
  const w = sheet.width / VECTOR_ART_SCALE, h = sheet.height / VECTOR_ART_SCALE;
  if (sheet.flip) ctx.scale(-1, 1);
  ctx.drawImage(sheet.source, f.x, f.y, f.w, f.h, -sheet.px * w, -sheet.py * h + (sheet.cellH - VECTOR_CELL_H) / VECTOR_ART_SCALE, w, h);
}

/** Draw a cached sprite's canvas in logical (64-grid, feet-anchored) space, as the full-cell draw did. */
function drawSpriteCanvas(ctx, sprite) {
  const L = vectorSpriteLayout(sprite);
  const r = (VECTOR_CELL_W / VECTOR_ART_SCALE) / L.full;
  ctx.drawImage(sprite.canvas, -LPX + L.ox * r, -LPY + L.oy * r, L.w * r, L.h * r);
}

/** Draw an offline-atlas descriptor directly in screen pixels (ctx origin already at feet anchor). */
function drawDirectSprite(ctx, spr, scale) {
  const src = spr && spr.canvas;
  if (!src || !(src.width > 0) || !(spr.worldW > 0) || !(spr.worldH > 0)) return false;
  const w = spr.worldW * scale, h = spr.worldH * scale;
  if (spr.flip) {
    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(src, spr.sx, spr.sy, spr.sw, spr.sh, -spr.pivotX * scale, -spr.pivotY * scale, w, h);
    ctx.restore();
  } else {
    ctx.drawImage(src, spr.sx, spr.sy, spr.sw, spr.sh, -spr.pivotX * scale, -spr.pivotY * scale, w, h);
  }
  return true;
}

// Once the baked bodies are loaded, drop cached vector figures so units switch to them on the next frame.
onGlbUnitsReady(() => clearVectorUnitCache());

export function clearVectorCorpses() {
  vectorCorpses.clear();
  lastCorpseFrameToken = NaN;
  lastCorpseFlushMs = -Infinity;
  lastCorpseFlushTick = NaN;
  flushedInUnitPass = false;
  lastFallbackPerfFrame = null;
}

/** Read-only debug getter: current number of tracked corpses. */
export function vectorCorpseCount() {
  return vectorCorpses.size;
}

/**
 * Read-only debug getter: returns a cloned snapshot array of all tracked
 * corpses along with their current computed animation `frame`, `alpha`,
 * `elapsedMs`, and `done` status.
 */
export function getVectorCorpsesDebug(now = nowMs()) {
  const out = [];
  for (const c of vectorCorpses.values()) {
    const dt = computeDeathTimingFromStart(c.firstDeadTime, now);
    out.push(Object.freeze({
      id: c.id,
      typeId: c.typeId,
      x: c.x,
      y: c.y,
      dir: c.dir,
      screenDir8: c.screenDir8,
      factionId: c.factionId,
      factionColor: c.factionColor,
      eraIndex: c.eraIndex,
      firstDeadTime: c.firstDeadTime,
      elapsedMs: Math.max(0, now - c.firstDeadTime),
      frame: dt.frame,
      alpha: dt.alpha,
      done: dt.done,
    }));
  }
  return Object.freeze(out);
}

/* -------------------------------------------------------------------------- */
/* Corpse world projection & per-frame pass                                   */
/* -------------------------------------------------------------------------- */

function sampleCorpseElevation(state, heights, tx, ty) {
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return 0;
  if (heights && typeof heights.surfaceH === 'function') {
    const h = heights.surfaceH(tx, ty);
    if (Number.isFinite(h)) return h;
  }
  const map = state?.map;
  if (!map || !map.tiles) return 0;
  const W = map.width || 0;
  const H = map.height || 0;
  if (W <= 0 || H <= 0) return 0;
  const ix = clamp(Math.round(tx), 0, W - 1);
  const iy = clamp(Math.round(ty), 0, H - 1);
  if (heights && typeof heights.centerH === 'function') {
    const h = heights.centerH(ix, iy);
    if (Number.isFinite(h)) return h;
  }
  const tile = map.tiles[iy * W + ix];
  return Number.isFinite(tile?.height) ? tile.height : 0;
}

function projectCorpseTile(state, camera, heights, tx, ty) {
  const h = sampleCorpseElevation(state, heights, tx, ty);
  const wp = tileToScreen(tx, ty, h);
  return camera.worldToScreen(wp.x, wp.y);
}

/**
 * Shared helper that prunes expired corpses and draws all detached corpses
 * (those no longer in `state.civUnits`) sorted back-to-front by `x + y`.
 */
function renderDetachedCorpses(ctx, zoom, now, state, renderer) {
  const camera = renderer?.camera || null;
  if (!ctx || !(zoom > 0) || !camera || typeof camera.worldToScreen !== 'function') return 0;

  const liveIds = new Set();
  const units = Array.isArray(state?.civUnits) ? state.civUnits : null;
  if (units) {
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u && u.id != null) liveIds.add(u.id);
    }
  }

  const toDraw = [];
  const expired = [];
  for (const [id, corpse] of vectorCorpses.entries()) {
    const dt = computeDeathTimingFromStart(corpse.firstDeadTime, now);
    if (dt.done) {
      expired.push(id);
      continue;
    }
    if (liveIds.has(id)) {
      // Still in state.civUnits; will be drawn at its exact depth in the live unit pass.
      continue;
    }
    toDraw.push({ corpse, frame: dt.frame, alpha: dt.alpha, depth: corpse.x + corpse.y });
  }
  for (let i = 0; i < expired.length; i++) {
    vectorCorpses.delete(expired[i]);
  }
  if (toDraw.length === 0) return 0;

  toDraw.sort((a, b) => a.depth - b.depth);

  const viewW = Number.isFinite(camera.viewW) ? camera.viewW : (ctx.canvas?.width || 1280);
  const viewH = Number.isFinite(camera.viewH) ? camera.viewH : (ctx.canvas?.height || 720);
  const margin = 64 * zoom;
  const heights = renderer?.heights || null;
  const s = zoom * VECTOR_UNIT_SCALE;

  let drawn = 0;
  for (let i = 0; i < toDraw.length; i++) {
    const entry = toDraw[i];
    const c = entry.corpse;
    const kind = vectorKindForTypeId(c.typeId);
    if (!kind) continue;
    const sp = projectCorpseTile(state, camera, heights, c.x, c.y);
    if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
    if (sp.x < -margin || sp.x > viewW + margin || sp.y < -margin || sp.y > viewH + margin) {
      continue;
    }
    const dir8 = Number.isFinite(c.screenDir8)
      ? ((Math.round(c.screenDir8) % 8) + 8) % 8
      : resolveVectorDir8(c);
    const mapped = DIR8_MAP[dir8];
    const sel = { srcDir: mapped.src, mirror: mapped.mirror, dir8: dir8, pose: 'death', frame: entry.frame, carry: c.carry };
    const sheet = glbUnitSheetFrame(c, sel, c.realEra, DEATH_FRAMES);
    const sprite = sheet ? null : getFinalUnitSprite({ id: c.id, typeId: c.typeId }, sel, c.factionColor, c.realEra ?? null, zoom);
    if (!sheet && !sprite?.canvas) continue;
    const deathSt = { shadowRx: 19 };
    ctx.save();
    ctx.translate(sp.x, sp.y);
    ctx.globalAlpha *= entry.alpha;
    if (sprite && sprite.direct) {
      if (sprite.kind === 'vector') {
        ctx.save();
        ctx.scale(s * VECTOR_ART_SCALE, s * VECTOR_ART_SCALE);
        drawVectorGroundShadow(ctx, true, deathSt);
        ctx.restore();
      }
      drawDirectSprite(ctx, sprite, zoom);
    } else {
      ctx.scale(s * VECTOR_ART_SCALE, s * VECTOR_ART_SCALE);
      drawVectorGroundShadow(ctx, true, deathSt);
      if (sheet) drawDeathSheet(ctx, sheet);
      else {
        if (mapped.mirror) ctx.scale(-1, 1);
        drawSpriteCanvas(ctx, sprite);
      }
    }
    ctx.restore();
    drawn++;
  }
  return drawn;
}

/**
 * Fallback animation-frame guard for the rare case where 0 live units are inside
 * the viewport (e.g. a lone scout died off-village), so `drawCivUnit` is not
 * invoked for that frame. When 1+ live units are visible, `flushVectorCorpsesForFrame`
 * sets `flushedInUnitPass = true` and this callback does nothing.
 */
function scheduleCorpseFallbackRaf() {
  if (corpseFallbackRafId || corpseFallbackTimerId || vectorCorpses.size === 0) return;
  if (typeof requestAnimationFrame !== 'function') return;
  // Defer initial RAF registration via setTimeout(0) so it queues AFTER the game
  // loop's own `requestAnimationFrame(tick)` at the end of the current frame.
  if (typeof setTimeout === 'function') {
    corpseFallbackTimerId = setTimeout(() => {
      corpseFallbackTimerId = 0;
      if (!corpseFallbackRafId && vectorCorpses.size > 0) {
        corpseFallbackRafId = requestAnimationFrame(runCorpseFallbackRaf);
      }
    }, 0);
  } else {
    corpseFallbackRafId = requestAnimationFrame(runCorpseFallbackRaf);
  }
}

function runCorpseFallbackRaf() {
  corpseFallbackRafId = 0;
  try {
    const state = resolveGameState();
    syncCorpseState(state);
    if (vectorCorpses.size === 0) {
      flushedInUnitPass = false;
      return;
    }
    if (flushedInUnitPass) {
      flushedInUnitPass = false;
    } else {
      const renderer = typeof window !== 'undefined' ? window.__renderer : null;
      const ctx = renderer?.ctx || null;
      const camera = renderer?.camera || null;
      if (ctx && camera && state?.settings?.civRtsMode) {
        const now = nowMs();
        const zoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
        const dpr = Number.isFinite(renderer.dpr) && renderer.dpr > 0 ? renderer.dpr : 1;
        // Only draw onto a freshly rendered frame; request a fresh frame if lazy-skipped.
        if (renderer.perfFrame && renderer.perfFrame !== lastFallbackPerfFrame) {
          lastFallbackPerfFrame = renderer.perfFrame;
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderDetachedCorpses(ctx, zoom, now, state, renderer);
          ctx.restore();
        } else {
          // Still prune expired corpses even if the canvas wasn't re-rendered.
          for (const [id, corpse] of vectorCorpses.entries()) {
            if (computeDeathTimingFromStart(corpse.firstDeadTime, now).done) {
              vectorCorpses.delete(id);
            }
          }
        }
        renderer._ovForce = true;
      }
    }
  } catch {
    // Render-only fallback; never throw into RAF.
  }
  if (vectorCorpses.size > 0 && typeof requestAnimationFrame === 'function') {
    corpseFallbackRafId = requestAnimationFrame(runCorpseFallbackRaf);
  }
}

/**
 * Flush all detached corpses (those whose unit is no longer in `state.civUnits`)
 * once per rendered frame, before live units are drawn so live units sit on top.
 * Uses the same world->screen projection and isometric depth order (`x + y`)
 * as live units, and deletes expired corpses when their fade finishes.
 */
export function flushVectorCorpsesForFrame(ctx, zoom, unit = null, tick = 0) {
  try {
    const state = resolveGameState();
    syncCorpseState(state);
    if (!ctx || !(zoom > 0) || vectorCorpses.size === 0) return 0;

    const renderer = typeof window !== 'undefined' ? window.__renderer : null;
    const camera = renderer?.camera || null;
    if (!camera || typeof camera.worldToScreen !== 'function') return 0;

    // Guard against offscreen preview canvases (e.g. model viewer / scratch canvas)
    // whose zoom or dimensions do not match the active world renderer.
    const camZoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
    if (Math.abs(zoom - camZoom) > 1e-3) return 0;
    if (
      renderer.canvas &&
      ctx.canvas &&
      (ctx.canvas.width !== renderer.canvas.width || ctx.canvas.height !== renderer.canvas.height)
    ) {
      return 0;
    }

    const now = nowMs();
    // Deduplicate to once per rendered frame: civDisplayUnit assigns the exact same
    // `sheetTimeSec` (= frameNow / 1000) to every unit drawn in a frame.
    const sheetToken = unit && Number.isFinite(Number(unit.sheetTimeSec)) ? Number(unit.sheetTimeSec) : NaN;
    if (Number.isFinite(sheetToken)) {
      if (sheetToken === lastCorpseFrameToken) return 0;
      lastCorpseFrameToken = sheetToken;
      lastCorpseFlushMs = now;
      lastCorpseFlushTick = tick;
    } else {
      if (tick === lastCorpseFlushTick && now - lastCorpseFlushMs < 8) return 0;
      lastCorpseFlushMs = now;
      lastCorpseFlushTick = tick;
    }

    flushedInUnitPass = true;
    return renderDetachedCorpses(ctx, zoom, now, state, renderer);
  } catch {
    return 0;
  }
}

/* -------------------------------------------------------------------------- */
/* Non-vector units with glb index entries (A4b)                              */
/* -------------------------------------------------------------------------- */

/** Real era index (CIV_ERAS 0..7) of a unit: explicit era argument, else unit.eraIndex; null when unknown. */
export function realUnitEra(unit, explicitEraIndex = null) {
  if (explicitEraIndex !== null && explicitEraIndex !== undefined && Number.isFinite(Number(explicitEraIndex))) {
    return Math.max(0, Math.trunc(Number(explicitEraIndex)));
  }
  const u = unit ? Number(unit.eraIndex) : NaN;
  return Number.isFinite(u) ? Math.max(0, Math.trunc(u)) : null;
}

/** True for a non-vector unit whose typeId has a glb index entry (mounted, siege, naval, air, mech, drones, ...). */
export function glbUnitTypeMapped(unit) {
  if (!unit || typeof unit.typeId !== 'string' || !unit.typeId || vectorKindForTypeId(unit.typeId)) return false;
  return glbResolve({ kind: null, typeId: unit.typeId, variant: unit.id, eraIndex: realUnitEra(unit) }) !== null;
}

const glbTypeDrawCounts = Object.create(null);
/** Debug: glb draws of non-vector units by `typeId:static|anim` (and `gpu:<typeId>:...` from the WebGPU slot path). */
export function getGlbTypeDrawCounts() { return { ...glbTypeDrawCounts }; }
/** Count one glb draw of a non-vector unit in the debug table (called by the GPU slot path too). */
export function noteGlbTypeDraw(key) { glbTypeDrawCounts[key] = (glbTypeDrawCounts[key] || 0) + 1; }
export function resetGlbTypeDrawCounts() { for (const k of Object.keys(glbTypeDrawCounts)) delete glbTypeDrawCounts[k]; }

/**
 * Sprite for a non-vector unit from its index entry: 'static' entries (8-dir vehicles) use sel.dir8 without mirroring,
 * anim entries (riders, animals, mechs) use the same pose / dir / frame mapping as the vector kinds.
 * Returns null while the body is loading or when the type is not mapped.
 */
export function getGlbTypeUnitSprite(unit, sel, teamColor, realEra = null, zoom = null) {
  if (!unit || typeof unit.typeId !== 'string' || !sel) return null;
  const typeId = unit.typeId;
  const r = glbResolve({ kind: null, typeId, variant: unit.id, eraIndex: realEra });
  if (!r) return null;
  if (!glbStats.ready) { preloadGlbUnits(); glbStats.fallbacks++; return null; }
  const colorKey = typeof teamColor === 'string' && teamColor ? teamColor.toLowerCase() : '#3b82f6';
  const sc = glbSpriteScaleFor(zoom);
  const fk = r.static ? '' : (glbSpriteFrameKey({ kind: null, typeId, variant: unit.id, eraIndex: realEra, pose: sel.pose, frame: sel.frame, gameFrames: framesForVectorPose(sel.pose), phase: sel.phase }) || sel.frame);
  const posePart = r.static ? 'd' + sel.dir8 : sel.srcDir + '|' + sel.pose + '|' + fk;
  const gk = 'glbT|' + typeId + '|' + posePart + '|' + colorKey + '|e' + (realEra ?? '-') + '|s' + sc + '|' + glbVariantKey(null, unit.id, typeId, realEra);
  const hit = spriteCache.get(gk);
  if (hit) {
    spriteCache.delete(gk);
    spriteCache.set(gk, hit);
    return hit;
  }
  const gs = buildGlbUnitSprite({
    kind: null, srcDir: sel.srcDir, pose: sel.pose, frame: sel.frame, gameFrames: framesForVectorPose(sel.pose),
    teamColor: colorKey, variant: unit.id, typeId, eraIndex: realEra, dir8: sel.dir8, scale: sc, phase: sel.phase ?? null,
  });
  if (!gs) return null;
  gs.key = gk;
  putSprite(gk, gs);
  return gs;
}

/* -------------------------------------------------------------------------- */
/* T3a: final-sprite lookup (GLB first, offline PNG atlas for uncovered)      */
/* -------------------------------------------------------------------------- */

const OFFLINE_SPRITE_CACHE_MAX = 4096;
const offlineSpriteCache = new Map();

function offlineTypeIdFor(typeId) {
  const t = typeof typeId === 'string' && typeId ? typeId : 'villager';
  return (t === 'worker' || t === 'citizen') ? 'villager' : t;
}

/** Final-sprite descriptor for a unit type NOT covered by a final GLB sheet (sync after preload; null if missing). */
function getOfflineUnitSprite(unit, sel, teamColor, realEra) {
  const typeId = offlineTypeIdFor(unit && unit.typeId);
  const era = Number.isFinite(Number(realEra)) ? Number(realEra) : 0;
  const action = sel && typeof sel.pose === 'string' ? sel.pose : 'idle';
  const dir8 = sel && Number.isFinite(Number(sel.dir8)) ? Number(sel.dir8) : 3;
  const frame = sel && Number.isFinite(Number(sel.frame)) ? Number(sel.frame) : 0;
  const tc = typeof teamColor === 'string' && teamColor ? teamColor.toLowerCase() : '#3b82f6';
  const key = typeId + '|' + era + '|' + action + '|' + dir8 + '|' + frame + '|' + tc;
  const hit = offlineSpriteCache.get(key);
  if (hit && hit.canvas && hit.canvas.width > 0) return hit;
  if (hit) offlineSpriteCache.delete(key);
  const desc = getAtlasUnitSprite(typeId, era, { action, dir8, frame, teamColor: tc });
  if (!desc || !desc.canvas) return null;
  const out = Object.assign({}, desc, { direct: true, static: false });
  if (offlineSpriteCache.size >= OFFLINE_SPRITE_CACHE_MAX) {
    const oldest = offlineSpriteCache.keys().next().value;
    offlineSpriteCache.delete(oldest);
  }
  offlineSpriteCache.set(key, out);
  return out;
}

/**
 * Draw-path sprite for any unit under the sprite-only policy:
 * existing final GLB sheets first (Stone Age), else the offline PNG atlas (T3b) for uncovered types/eras.
 * Never falls back to the procedural vector rig. Returns null only when the final sprite
 * is genuinely unavailable (startup/late-spawn gates prevent this before a unit is drawn).
 */
export function getFinalUnitSprite(unit, sel, teamColor, realEra = null, zoom = null) {
  if (!unit || !sel) return null;
  const typeId = offlineTypeIdFor(typeof unit.typeId === 'string' && unit.typeId ? unit.typeId : 'villager');
  const era = realEra ?? realUnitEra(unit, null);
  const kind = vectorKindForTypeId(typeId);
  if (kind) {
    const glb = getVectorUnitSprite(
      kind, sel.srcDir, sel.pose, sel.frame, teamColor, sel.carry,
      normalizeVectorEra(era ?? 0), sel.sub, unit.id, typeId, era, zoom, sel.phase ?? null,
    );
    if (glb) return glb;
    return getOfflineUnitSprite({ typeId }, sel, teamColor, era);
  }
  const glb = getGlbTypeUnitSprite(Object.assign({}, unit, { typeId }), sel, teamColor, era, zoom);
  if (glb) return glb;
  return getOfflineUnitSprite({ typeId }, sel, teamColor, era);
}

/** Back-compat alias used by the GPU path, death/corpse renderer and tests: always final sprites. */
export function getUnitDrawSprite(unit, sel, teamColor, realEra = null, zoom = null) {
  return getFinalUnitSprite(unit, sel, teamColor, realEra, zoom);
}

/** Convert a legacy GLB/vector sprite object (trimmed cell canvas + pivot) to the uniform portrait descriptor. */
function spriteToPortraitDescriptor(spr, flip = false) {
  if (!spr || !spr.direct) {
    if (!spr || !spr.canvas || !(spr.canvas.width > 0)) return null;
    const L = vectorSpriteLayout(spr);
    const k = ((VECTOR_CELL_W / VECTOR_ART_SCALE) / L.full) * (VECTOR_UNIT_SCALE * VECTOR_ART_SCALE);
    return {
      canvas: spr.canvas, sx: 0, sy: 0, sw: spr.canvas.width, sh: spr.canvas.height,
      worldW: spr.canvas.width * k, worldH: spr.canvas.height * k,
      pivotX: (L.px - L.ox) * k, pivotY: (L.py - L.oy) * k,
      flip: Boolean(flip), kind: 'glb', key: spr.key || 'glb', direct: true,
    };
  }
  if (!spr.canvas || !(spr.canvas.width > 0)) return null;
  return Object.assign({}, spr, { flip: Boolean(flip) || Boolean(spr.flip) });
}

/** Uniform descriptor for UI portraits / model viewer: existing GLB sheet first, else offline atlas; sync after preload. */
export function getFinalUnitSpriteForType(typeId, eraIndex = 0, opts = {}) {
  if (typeof typeId !== 'string' || !typeId) return null;
  const normTypeId = offlineTypeIdFor(typeId);
  const action = opts.action || 'idle';
  const teamColor = opts.teamColor || '#2563eb';
  const frame = Number(opts.frame) || 0;
  const era = Number.isFinite(Number(eraIndex)) ? Math.max(0, Math.trunc(Number(eraIndex))) : 0;
  const d8 = ((Math.round(Number(opts.dir8 ?? 4) || 0) % 8) + 8) % 8;
  const mapped = DIR8_MAP[d8] || DIR8_MAP[4];
  const pose = normalizeVectorPose(vectorKindForTypeId(normTypeId), action);
  const sel = { srcDir: mapped.src, mirror: mapped.mirror, dir8: d8, pose, frame, carry: null, sub: 0, phase: null };
  const spr = getFinalUnitSprite({ id: 0, typeId: normTypeId }, sel, teamColor, era, null);
  if (!spr) return null;
  if (spr.direct) return Object.assign({}, spr, { flip: Boolean(spr.flip) });
  return spriteToPortraitDescriptor(spr, Boolean(mapped.mirror) && !spr.static);
}

/** Portrait descriptor (idle, facing S) for HUD icons: final GLB / offline atlas sprite, or null when not loaded. */
export function getUnitPortraitSprite(typeId, eraIndex = 0, teamColor = '#2563eb') {
  return getFinalUnitSpriteForType(typeId, eraIndex, { action: 'idle', dir8: 4, frame: 0, teamColor });
}

/* -------------------------------------------------------------------------- */
/* T3a: startup readiness / selective preload gate helpers                    */
/* -------------------------------------------------------------------------- */

const ALL_UNIT_POSES = Object.freeze(['idle', 'walk', 'attack', 'death', 'hit', 'gather', 'haul', 'chop', 'mine', 'build', 'forage', 'farm']);
const ALL_UNIT_CARRIES = Object.freeze([null, 'wood', 'stone', 'gold', 'ore', 'food']);

const glbPlansCache = new Map();
const spriteReadyProbeCache = new Map();

function collectGlbPlansFor(descriptor) {
  const typeId = descriptor.typeId;
  const kind = descriptor.kind;
  if (!glbIndexReady()) return new Map();
  const epoch = glbStateEpoch();
  const ck = typeId + '|' + descriptor.era + '|' + (kind || '-');
  const cached = glbPlansCache.get(ck);
  if (cached && cached.epoch === epoch) return cached.plans;
  const plans = new Map();
  for (let v = 0; v < 4; v++) {
    for (let i = 0; i < ALL_UNIT_POSES.length; i++) {
      const pose = ALL_UNIT_POSES[i];
      for (let c = 0; c < ALL_UNIT_CARRIES.length; c++) {
        const r = glbResolve({ kind, typeId, variant: v, eraIndex: descriptor.era, pose, carry: ALL_UNIT_CARRIES[c] });
        if (r) plans.set(r.bodyKey, r);
      }
    }
  }
  if (plans.size) glbPlansCache.set(ck, { epoch, plans });
  return plans;
}

function descriptorForUnit(unit, personaEra) {
  const raw = (unit && typeof unit.typeId === 'string' && unit.typeId) ? unit.typeId : 'villager';
  const typeId = offlineTypeIdFor(raw);
  const era = Number.isFinite(Number(personaEra)) ? Math.max(0, Math.trunc(Number(personaEra))) : 0;
  return { typeId, era, kind: vectorKindForTypeId(typeId), key: typeId + '|' + era };
}

function withBoundedWait(promise, ms, label) {
  const limit = Number.isFinite(ms) && ms > 0 ? ms : GLB_FETCH_TIMEOUT_MS;
  if (typeof setTimeout !== 'function') return promise;
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(String(label || 'load') + ' timed out after ' + limit + 'ms')), limit);
  });
  return Promise.race([promise, timeout]).finally(() => { if (timer) clearTimeout(timer); });
}

async function ensureGlbIndexBounded(timeoutMs, retries) {
  if (glbIndexReady()) return true;
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) resetGlbForRetry();
    try {
      await withBoundedWait(preloadGlbUnits() || Promise.resolve(), timeoutMs, 'GLB asset index');
      if (glbIndexReady()) return true;
      lastErr = new Error(glbStats.lastError || glbStats.error || 'GLB index unavailable');
    } catch (e) { lastErr = e; }
  }
  throw lastErr instanceof Error ? lastErr : new Error('GLB asset index unavailable');
}

async function ensureAtlasKeysBounded(keys, opts) {
  const timeoutMs = opts.timeoutMs;
  const retries = opts.retries;
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await withBoundedWait(
        loadUnitSpriteAtlas(attempt === 0 ? { keys: keys } : { keys: keys, force: true }),
        timeoutMs,
        'unit sprite atlas',
      );
      if (res && res.ok) return res;
      const miss = res && res.missing && res.missing.length ? ('missing sprites: ' + res.missing.join(', ')) : null;
      lastErr = new Error((res && (res.error || miss)) || 'unit sprite atlas failed');
    } catch (e) { lastErr = e; }
  }
  throw lastErr instanceof Error ? lastErr : new Error('unit sprite atlas failed');
}

async function runSpritePreload(descriptors, opts = {}) {
  const timeoutMs = Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0 ? opts.timeoutMs : GLB_FETCH_TIMEOUT_MS;
  const retries = Number.isFinite(opts.retries) ? Math.max(0, Math.trunc(opts.retries)) : 1;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const uniq = new Map();
  for (const d of descriptors) if (d && d.typeId) uniq.set(d.typeId + '|' + d.era, d);
  const list = [...uniq.values()];
  if (onProgress) onProgress('');
  await ensureGlbIndexBounded(timeoutMs, retries);
  const glbPlans = new Map();
  const offlineByKey = new Map();
  for (const d of list) {
    const plans = collectGlbPlansFor(d);
    if (plans.size) { plans.forEach((r, k) => glbPlans.set(k, r)); }
    else offlineByKey.set(d.key, { typeId: offlineTypeIdFor(d.typeId), era: d.era });
  }
  const offlineTypes = new Set();
  offlineByKey.forEach((o) => offlineTypes.add(o.typeId));
  const jobs = [];
  if (glbPlans.size) {
    const planList = [...glbPlans.values()];
    jobs.push((async () => {
      let done = 0;
      await Promise.all(planList.map(async (plan) => {
        await preloadGlbPlan(plan, { retries: retries, timeoutMs: timeoutMs });
        done++;
        if (onProgress) onProgress(done + '/' + planList.length);
      }));
    })());
  }
  if (offlineTypes.size) {
    const keys = [...offlineTypes];
    jobs.push((async () => {
      await ensureAtlasKeysBounded(keys, { timeoutMs: timeoutMs, retries: retries });
      for (const o of offlineByKey.values()) {
        const probe = getAtlasUnitSprite(o.typeId, o.era, { action: 'idle', dir8: 4, frame: 0, teamColor: '#ff00ff' });
        if (!probe || !probe.canvas) throw new Error('Missing unit sprite sheet for ' + o.typeId + ' (era ' + o.era + ')');
      }
    })());
  }
  await Promise.all(jobs);
  return { ok: true, types: list.map((d) => d.key), glbBodies: [...glbPlans.keys()], offline: [...offlineTypes] };
}

/** Preload every final sprite needed for the current state's units (GLB bodies + selective offline atlas keys). */
export function preloadUnitSpritesForState(state, opts = {}) {
  const factions = Array.isArray(state && state.civFactions) ? state.civFactions : [];
  const eraByFaction = new Map();
  for (const f of factions) if (f && Number.isFinite(Number(f.eraIndex))) eraByFaction.set(f.id, Number(f.eraIndex));
  const fallbackEra = Number.isFinite(Number(state && state.civRts && state.civRts.eraIndex)) ? Number(state.civRts.eraIndex) : 0;
  const units = Array.isArray(state && state.civUnits) ? state.civUnits : [];
  const descriptors = [];
  for (const u of units) {
    if (!u) continue;
    const era = eraByFaction.has(u.factionId) ? eraByFaction.get(u.factionId) : fallbackEra;
    descriptors.push(descriptorForUnit(u, era));
  }
  if (Array.isArray(opts.extraTypes)) for (const t of opts.extraTypes) descriptors.push({ typeId: t, era: opts.eraIndex ?? fallbackEra, kind: vectorKindForTypeId(t), key: t + '|' + (opts.eraIndex ?? fallbackEra) });
  return runSpritePreload(descriptors, opts);
}

/** Preload final sprites for arbitrary typeIds at an era (UI portraits, model viewer, tools). */
export function preloadUnitSpritesForTypes(typeIds, eraIndex = 0, opts = {}) {
  const era = Number.isFinite(Number(eraIndex)) ? Math.max(0, Math.trunc(Number(eraIndex))) : 0;
  const descriptors = [];
  for (const t of typeIds || []) {
    if (typeof t === 'string' && t) descriptors.push({ typeId: t, era, kind: vectorKindForTypeId(t), key: t + '|' + era });
  }
  return runSpritePreload(descriptors, opts);
}

/** Sync readiness check for a unit descriptor (used by the late-spawn gate before ticking/rendering). */
export function isUnitSpriteReadyForUnit(unit, eraIndex = null) {
  const d = descriptorForUnit(unit, eraIndex ?? 0);
  const sig = d.typeId + '|' + d.era;
  const epoch = glbStateEpoch();
  if (spriteReadyProbeCache.get(sig) === epoch) return true;
  const plans = collectGlbPlansFor(d);
  if (plans.size) {
    for (const p of plans.values()) if (!glbPlanBodyReady(p)) return false;
    spriteReadyProbeCache.set(sig, epoch);
    return true;
  }
  const tid = offlineTypeIdFor(d.typeId);
  if (!hasAtlasUnitSprite(tid, d.era)) return false;
  const probe = getAtlasUnitSprite(tid, d.era, { action: 'idle', dir8: 4, frame: 0, teamColor: '#ff00ff' });
  if (!probe || !probe.canvas || !(probe.canvas.width > 0)) return false;
  spriteReadyProbeCache.set(sig, epoch);
  return true;
}

/** True when state's unit roster is fully covered by resident final sprites (no new type/era). */
export function isUnitRosterSpriteReady(state) {
  const factions = Array.isArray(state && state.civFactions) ? state.civFactions : [];
  const eraByFaction = new Map();
  for (const f of factions) if (f && Number.isFinite(Number(f.eraIndex))) eraByFaction.set(f.id, Number(f.eraIndex));
  const fallbackEra = Number.isFinite(Number(state && state.civRts && state.civRts.eraIndex)) ? Number(state.civRts.eraIndex) : 0;
  const units = Array.isArray(state && state.civUnits) ? state.civUnits : [];
  for (const u of units) {
    if (!u) continue;
    const era = eraByFaction.has(u.factionId) ? eraByFaction.get(u.factionId) : fallbackEra;
    if (!isUnitSpriteReadyForUnit(u, era)) return false;
  }
  return true;
}

export async function getUnitPortraitSpriteAsync(typeId, eraIndex = 0, teamColor = '#2563eb') {
  await preloadUnitSpritesForTypes([typeId], eraIndex);
  return getUnitPortraitSprite(typeId, eraIndex, teamColor);
}

/* -------------------------------------------------------------------------- */
/* Per-unit draw & debug era telemetry                                        */
/* -------------------------------------------------------------------------- */

const vectorEraDrawCounts = { 0: 0, 1: 0, 3: 0 };
const vectorKindEraDrawCounts = Object.create(null);

/** Read-only debug getter: counts of normalized eraIndex values drawn by `drawVectorUnit`. */
export function getVectorEraDrawCounts() {
  return {
    byEra: { ...vectorEraDrawCounts },
    byKindEra: { ...vectorKindEraDrawCounts },
  };
}

/** Reset the render-only era draw telemetry counters. */
export function resetVectorEraDrawCounts() {
  vectorEraDrawCounts[0] = 0;
  vectorEraDrawCounts[1] = 0;
  vectorEraDrawCounts[3] = 0;
  for (const k of Object.keys(vectorKindEraDrawCounts)) {
    delete vectorKindEraDrawCounts[k];
  }
}

/**
 * Draw a procedural vector unit at screen `(sx, sy)` (its feet anchor).
 * Returns true when the unit has a vector kind and was drawn (caller skips
 * the old model); false to fall through (non-vector kinds, riding/sleep,
 * finished death fade, or no DOM).
 */
export function drawVectorUnit(ctx, sx, sy, zoom, unit, factionColor, tick = 0, alpha = 1, eraIndex = null) {
  try {
    if (!ctx || !unit || !(zoom > 0)) return false;
    const state = resolveGameState();
    syncCorpseState(state);

    const kind = vectorKindForTypeId(unit.typeId);
    const now = nowMs();
    const sel = vectorPoseForUnit(unit, tick, now, eraIndex);
    const era = resolveUnitEra(unit, eraIndex);
    const realEra = realUnitEra(unit, eraIndex);

    if (sel.pose === 'death') {
      if (sel.deathDone) {
        if (unit.id != null) vectorCorpses.delete(unit.id);
        return false;
      }
      if (kind) recordVectorCorpse(unit, factionColor, realEra ?? era, sel.firstDeadTime ?? now, state);
    }

    const baseAlpha = Number.isFinite(alpha) ? clamp(alpha, 0, 1) : 1;
    const finalAlpha = sel.pose === 'death' ? baseAlpha * sel.deathAlpha : baseAlpha;
    if (finalAlpha <= 0.01) return sel.pose === 'death' ? false : true;

    const isDeath = sel.pose === 'death';
    const sheet = isDeath && kind && glbUnitSheetFrame(unit, sel, realEra, DEATH_FRAMES);
    const sprite = sheet ? null : getUnitDrawSprite(unit, sel, factionColor, realEra, zoom);
    if (!sheet && !sprite?.canvas) return false;

    if (kind) {
      vectorEraDrawCounts[era] = (vectorEraDrawCounts[era] || 0) + 1;
      const keKey = kind + ':' + era;
      vectorKindEraDrawCounts[keKey] = (vectorKindEraDrawCounts[keKey] || 0) + 1;
    } else {
      noteGlbTypeDraw(unit.typeId + ':' + (sprite.direct ? 'atlas' : (sprite.static ? 'static' : 'anim')));
    }
    // static 8-dir sprites are drawn as-is (no mirroring); anim sprites use the pose mirror
    const mirror = Boolean(sel.mirror) && !sprite?.static && !sprite?.direct;

    const s = zoom * VECTOR_UNIT_SCALE;
    const deathSt = isDeath ? { shadowRx: 19 } : null;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.globalAlpha *= finalAlpha;
    if (sprite && sprite.direct) {
      // procedural sheets already carry their ground shadow; vector-rig sheets use the shared foot-locked shadow.
      if (sprite.kind === 'vector') {
        ctx.save();
        ctx.scale(s * VECTOR_ART_SCALE, s * VECTOR_ART_SCALE);
        if (isDeath) drawVectorGroundShadow(ctx, isDeath, deathSt);
        else drawFootLockedShadow(ctx, [{x:0,y:0,lift:0}], Boolean(sel.mirror));
        ctx.restore();
      }
      const ok = drawDirectSprite(ctx, sprite, zoom);
      ctx.restore();
      return ok;
    }
    ctx.scale(s * VECTOR_ART_SCALE, s * VECTOR_ART_SCALE);
    // Single shadow source: foot-locked AO + cast for living units; collapse blob for death.
    if (isDeath) drawVectorGroundShadow(ctx, isDeath, deathSt);
    else drawFootLockedShadow(ctx, sprite.feet, mirror);
    if (sheet) drawDeathSheet(ctx, sheet);
    else {
      if (mirror) ctx.scale(-1, 1);
      drawSpriteCanvas(ctx, sprite);
    }
    ctx.restore();
    return true;
  } catch {
    return false;
  }
}

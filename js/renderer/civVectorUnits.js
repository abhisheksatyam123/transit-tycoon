/**
 * Procedural cartoon VECTOR units (render-only).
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
import { featureOn } from '../config/features.js';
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

function parseRgb(color) {
  if (typeof color !== 'string') return null;
  const s = color.trim().toLowerCase();
  if (NAMED_RGB[s]) return NAMED_RGB[s].slice();
  let m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return m[1].split('').map((c) => parseInt(c + c, 16));
  m = s.match(/^#([0-9a-f]{6})$/);
  if (m) return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
  m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

function shadeRgb(rgb, f) {
  return `rgb(${clamp(Math.round(rgb[0] * f), 0, 255)},${clamp(Math.round(rgb[1] * f), 0, 255)},${clamp(Math.round(rgb[2] * f), 0, 255)})`;
}

function paletteFor(teamColor) {
  const raw = typeof teamColor === 'string' && teamColor.length > 0 ? teamColor : '#3b82f6';
  const base = parseRgb(raw) || [59, 130, 246];
  // Gently harmonize digital primary team pigments with warm parchment/mineral tones
  // while keeping faction color unmistakable at a glance.
  const rgb = [
    Math.round(lerp(base[0], 155, 0.12)),
    Math.round(lerp(base[1], 142, 0.12)),
    Math.round(lerp(base[2], 122, 0.12)),
  ];
  return {
    team: shadeRgb(rgb, 1),
    teamLight: shadeRgb(rgb, 1.22),
    teamDark: shadeRgb(rgb, 0.72),
    teamDarker: shadeRgb(rgb, 0.52),
    raw: String(raw).toLowerCase(),
  };
}

const SKIN = '#eebd8f';
const SKIN_DARK = '#cf9257';
const SKIN_LIGHT = '#f7d7ab';
const HAIR = '#33200f';
const HAIR_LIGHT = '#5a3a1e';
const HIDE = '#a06a35';
const HIDE_DARK = '#7c4f24';
const HIDE_LIGHT = '#bd8a52';
const WOOD = '#8a5a2b';
const WOOD_DARK = '#65401d';
const WOOD_LIGHT = '#c99a63';
const STONE = '#9aa7b4';
const STONE_DARK = '#66707c';
const STONE_LIGHT = '#c7d0da';
const GOLD = '#e8b91f';
const GOLD_LIGHT = '#fae17d';
const BERRY_RED = '#c0394f';
const BERRY_PURPLE = '#7d3c98';
const LEAF = '#4d8f3a';

// Bronze era palette (off-white linen + warm bronze metal).
const LINEN = '#efe6d2';
const LINEN_DARK = '#d5c7a9';
const LINEN_LIGHT = '#faf5e8';
const BRONZE = '#c98a36';
const BRONZE_DARK = '#8f5c1e';
const BRONZE_LIGHT = '#e8b65a';

// Medieval / Iron / Mail / Monk palette.
const IRON = '#8a95a3';
const IRON_DARK = '#4d5661';
const IRON_LIGHT = '#d5dee8';
const MAIL = '#9aa3ad';
const MAIL_DARK = '#666f7a';
const WOOL_TUNIC = '#968975';
const WOOL_TUNIC_DARK = '#746858';
const WOOL_TUNIC_LIGHT = '#b0a38e';
const WOOL_HOSE = '#4a3d33';
const WOOL_HOSE_DARK = '#342a22';
const BOOT_LEATHER = '#3b2415';
const BOOT_LEATHER_DARK = '#25160c';
const ROBE = '#6b472b';
const ROBE_DARK = '#4d311c';
const ROBE_LIGHT = '#8a603e';
const ROPE = '#d4be92';
const ROPE_DARK = '#9c865b';
const FEATHER = '#f3efe6';

// Bronze Age Scholar clay tablet & parchment scroll palette.
const CLAY = '#c88355';
const CLAY_DARK = '#945832';
const CLAY_LIGHT = '#e0a578';
const PARCHMENT = '#f5e8c7';
const PARCHMENT_DARK = '#c7b284';
const STONE_TUNIC = '#b69062';
const STONE_TUNIC_DARK = '#8c6a42';
const STONE_TUNIC_LIGHT = '#cfa97a';
const GAMBESON = '#cab894';
const GAMBESON_DARK = '#9e8c6a';
const GAMBESON_LIGHT = '#e0d3b6';

/* -------------------------------------------------------------------------- */
/* Small drawing helpers (logical 64x64 space, origin top-left)               */
/* -------------------------------------------------------------------------- */

function poly(ctx, pts, fill, stroke = INK, lw = 1.5) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke && lw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = lw * OUTLINE_BOOST; ctx.stroke(); }
}

function ellipse(ctx, cx, cy, rx, ry, fill, stroke = INK, lw = 1.35, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.4, rx), Math.max(0.4, ry), rot, 0, TWO_PI);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke && lw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = lw * OUTLINE_BOOST; ctx.stroke(); }
}

function circle(ctx, cx, cy, r, fill, stroke = INK, lw = 1.25) {
  ellipse(ctx, cx, cy, r, r, fill, stroke, lw);
}

function limb(ctx, x1, y1, x2, y2, w1, w2, fill) {
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) { circle(ctx, x1, y1, w1 / 2, fill); return; }
  const px = (-dy / len), py = (dx / len);
  poly(ctx, [
    [x1 + px * w1 * 0.5, y1 + py * w1 * 0.5],
    [x2 + px * w2 * 0.5, y2 + py * w2 * 0.5],
    [x2 - px * w2 * 0.5, y2 - py * w2 * 0.5],
    [x1 - px * w1 * 0.5, y1 - py * w1 * 0.5],
  ], fill, INK, 1.45);
  // Volumetric shading: sunlit NW edge + shaded SE underside (sun from NW).
  const side = (px + py) >= 0 ? -1 : 1; // pick the edge facing up-left
  const hl = side * 0.28, sh = -side * 0.3;
  thickLine(ctx, x1 + px * w1 * hl, y1 + py * w1 * hl, x2 + px * w2 * hl, y2 + py * w2 * hl, Math.max(0.7, w2 * 0.24), 'rgba(255, 240, 205, 0.20)');
  thickLine(ctx, x1 + px * w1 * sh, y1 + py * w1 * sh, x2 + px * w2 * sh, y2 + py * w2 * sh, Math.max(0.8, w2 * 0.3), 'rgba(40, 22, 8, 0.20)');
}

function thickLine(ctx, x1, y1, x2, y2, w, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Direction parameters (source angles only)                                  */
/* -------------------------------------------------------------------------- */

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
  if (!featureOn('glbUnits')) return null;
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
  if (!featureOn('glbUnits')) return false;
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

function defaultWeaponForKind(kind) {
  if (kind === 'warrior') return 'club';
  if (kind === 'spearman') return 'spear';
  if (kind === 'champion') return 'sword';
  if (kind === 'crossbowman') return 'crossbow';
  if (kind === 'monk') return 'staff';
  if (kind === 'scholar') return 'tablet';
  return null;
}

/** Blend two pose keys: numbers lerp, nested objects recurse, anything else (discrete props) takes the nearer key. */
export function blendPoseKeys(a, b, w) {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * w;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) {
    const out = {};
    for (const k of Object.keys(a)) out[k] = k in b ? blendPoseKeys(a[k], b[k], w) : a[k];
    return out;
  }
  return w < 0.5 ? a : b;
}

/** Key `frame` of a 4-key work table, interpolated sub/WORK_SUB of the way to the next key (sub 0 = exact key). */
function workKey(table, frame, sub) {
  const a = table[frame % WORK_FRAMES];
  if (!sub) return a;
  return blendPoseKeys(a, table[(frame + 1) % WORK_FRAMES], sub / WORK_SUB);
}

function poseParams(kind, pose, frame, sub = 0) {
  const base = {
    bob: 0, lean: 0, crouch: 0, headDown: 0,
    legL: { a: -1, lift: 0 }, legR: { a: 1, lift: 0 },
    toolHand: { fwd: 0.6, up: -0.5, out: 2.8 },
    offHand: { fwd: -0.4, up: -0.5, out: 2.8 },
    tool: null, toolType: null,
    deathStage: null,
  };

  if (pose === 'death') {
    const f = clamp(Math.round(frame), 0, DEATH_FRAMES - 1);
    const st = DEATH_STAGES[f];
    base.deathStage = st;
    base.crouch = st.crouch;
    base.headDown = st.headDown;
    base.lean = f < 2 ? -1.8 : 0;
    if (f === 0) {
      base.legL = { a: -2.2, lift: 0 };
      base.legR = { a: 2.4, lift: 0.8 };
      base.toolHand = { fwd: -1.5, up: 3.5, out: 4 };
      base.offHand = { fwd: -1.5, up: 4, out: 4 };
    } else if (f === 1) {
      base.legL = { a: -2.8, lift: 1.5 };
      base.legR = { a: 2.2, lift: 0 };
      base.toolHand = { fwd: -1, up: 4.5, out: 4.2 };
      base.offHand = { fwd: -1, up: 4.8, out: 4.2 };
    } else if (f === 2) {
      base.legL = { a: -2, lift: 2 };
      base.legR = { a: 1.8, lift: 1 };
      base.toolHand = { fwd: 0, up: 2, out: 3.5 };
      base.offHand = { fwd: 0, up: 2.5, out: 3.5 };
    } else {
      // Impact / settle / lie flat: tuck limbs close along body axis for compact flat silhouette.
      base.legL = { a: -1.2, lift: 0 };
      base.legR = { a: 1.4, lift: 0 };
      base.toolHand = { fwd: 0.5, up: -2.5, out: 2.0 };
      base.offHand = { fwd: -0.5, up: -2.8, out: 2.0 };
    }
    const w = defaultWeaponForKind(kind);
    if (w) {
      base.toolType = w;
      base.tool = { s: 0.1, side: 0.05, up: 1 };
    }
    return base;
  }

  if (pose === 'idle') {
    const ph = (frame / IDLE_FRAMES) * TWO_PI;
    base.bob = -0.9 * (0.5 - 0.5 * Math.cos(ph)); // breathing 0..-0.9
    const sway = Math.sin(ph) * 0.8;
    base.toolHand = { fwd: 0.6 + sway, up: -0.5, out: 2.8 };
    base.offHand = { fwd: -0.4 - sway, up: -0.5, out: 2.8 };
    base.legL = { a: -1 - sway * 0.3, lift: 0 };
    base.legR = { a: 1 + sway * 0.3, lift: 0 };
    if (kind === 'warrior') {
      base.toolHand = { fwd: 3, up: -1, out: 3 };
      base.tool = { s: 0.45, side: 0.1, up: -0.65 }; base.toolType = 'club';
      base.offHand = { fwd: 3, up: -1.5, out: 3 };
    } else if (kind === 'spearman') {
      base.toolHand = { fwd: 2.5, up: 1, out: 3 };
      base.tool = { s: 0.35, side: 0.05, up: 1 }; base.toolType = 'spear';
      base.offHand = { fwd: 3, up: -1.5, out: 3 };
    } else if (kind === 'champion') {
      base.toolHand = { fwd: 2.8, up: 0.2, out: 3.2 };
      base.tool = { s: 0.38, side: 0.1, up: 0.82 }; base.toolType = 'sword';
      base.offHand = { fwd: 3.2, up: -1.2, out: 3 };
    } else if (kind === 'crossbowman') {
      base.toolHand = { fwd: 3.4, up: -0.4, out: 2.4 };
      base.tool = { s: 0.92, side: 0.08, up: -0.22 }; base.toolType = 'crossbow';
      base.offHand = { fwd: 4.2, up: -0.8, out: 1.4 };
    } else if (kind === 'monk') {
      base.toolHand = { fwd: 2.2, up: 1.2, out: 3 };
      base.tool = { s: 0.12, side: 0.04, up: 1 }; base.toolType = 'staff';
      base.offHand = { fwd: 1.2, up: 0.2, out: 1.8 };
    } else if (kind === 'scholar') {
      base.headDown = 1.6 + Math.sin(ph) * 0.35;
      base.lean = 0.8;
      base.toolHand = { fwd: 3.6 + sway * 0.25, up: 0.6, out: 1.6 };
      base.tool = { s: 0.48, side: 0.08, up: 0.88 }; base.toolType = 'tablet';
      base.offHand = { fwd: 3.4 - sway * 0.2, up: 0.1, out: 1.4 };
    }
    return base;
  }

  if (pose === 'walk' || pose === 'haul') {
    const p = (frame / WALK_FRAMES) * TWO_PI;
    const swingL = Math.sin(p);
    const swingR = -swingL;
    const amp = pose === 'haul' ? 4.2 : 5;
    base.legL = { a: swingL * amp, lift: 3 * Math.max(0, Math.cos(p)) };
    base.legR = { a: swingR * amp, lift: 3 * Math.max(0, Math.cos(p + Math.PI)) };
    base.bob = -1.3 * (0.5 - 0.5 * Math.cos(p * 2));
    base.lean = pose === 'haul' ? 3 : 0.8;
    if (pose === 'haul') {
      base.toolHand = { fwd: 2, up: 7, out: 4.5 };
      base.offHand = { fwd: -1, up: 7.5, out: 5 };
    } else if (kind === 'warrior') {
      base.toolHand = { fwd: -swingR * 3.5 + 1, up: -1, out: 3 };
      base.tool = { s: 0.5 - swingR * 0.15, side: 0.1, up: -0.6 }; base.toolType = 'club';
      base.offHand = { fwd: 3 + swingL * 0.8, up: -1.5, out: 3 };
    } else if (kind === 'spearman') {
      base.toolHand = { fwd: -swingR * 2 + 2.5, up: 1, out: 3 };
      base.tool = { s: 0.35, side: 0.05, up: 1 }; base.toolType = 'spear';
      base.offHand = { fwd: 3 + swingL * 0.8, up: -1.5, out: 3 };
    } else if (kind === 'champion') {
      base.toolHand = { fwd: -swingR * 2.5 + 2.2, up: 0, out: 3.2 };
      base.tool = { s: 0.42 - swingR * 0.12, side: 0.1, up: 0.78 }; base.toolType = 'sword';
      base.offHand = { fwd: 3.2 + swingL * 0.6, up: -1.2, out: 3 };
    } else if (kind === 'crossbowman') {
      base.toolHand = { fwd: 3.2 + swingL * 0.7, up: -0.6, out: 2.4 };
      base.tool = { s: 0.9, side: 0.06, up: -0.28 }; base.toolType = 'crossbow';
      base.offHand = { fwd: 4 + swingL * 0.7, up: -1, out: 1.4 };
    } else if (kind === 'monk') {
      base.toolHand = { fwd: -swingR * 2 + 2.2, up: 1.2, out: 3 };
      base.tool = { s: 0.14 - swingR * 0.08, side: 0.04, up: 1 }; base.toolType = 'staff';
      base.offHand = { fwd: 1 - swingL * 1.4, up: 0.2, out: 2 };
    } else if (kind === 'scholar') {
      base.toolHand = { fwd: 2.2 - swingR * 1.1, up: 0.2, out: 2.3 };
      base.tool = { s: 0.28, side: 0.08, up: 0.94 }; base.toolType = 'tablet';
      base.offHand = { fwd: -swingL * 2.8, up: -0.5, out: 2.6 };
    } else {
      base.toolHand = { fwd: -swingR * 4, up: -0.5, out: 2.8 };
      base.offHand = { fwd: -swingL * 4, up: -0.5, out: 2.8 };
    }
    return base;
  }

  if (pose === 'forage' || pose === 'gather') {
    const t = workKey(FORAGE_FRAMES, frame, sub);
    base.toolHand = t.tool; base.offHand = t.off; base.lean = t.lean; base.crouch = t.crouch;
    base.headDown = 2;
    base.legL = { a: -2, lift: 0 }; base.legR = { a: 2.2, lift: 0 };
    base.tool = { s: 0.7, side: 0.2, up: -0.7 }; base.toolType = 'berries';
    base.bob = -0.4;
    return base;
  }

  // Work swings & attacks (chop / mine / build / attack).
  let table = SWING_CHOP;
  let toolType = 'axe';
  if (pose === 'mine') { table = SWING_MINE; toolType = 'pick'; }
  else if (pose === 'build') { table = SWING_BUILD; toolType = 'hammer'; }
  else if (pose === 'attack') {
    if (kind === 'spearman' || kind === 'villager') {
      const t = THRUST_SPEAR[frame % WORK_FRAMES];
      base.toolHand = t.tool; base.offHand = t.off; base.lean = t.lean;
      base.legL = { a: -3.5, lift: 0 }; base.legR = { a: frame === 2 ? 5 : 3.5, lift: 0 };
      base.tool = { s: 1, side: 0.05, up: 0.08 }; base.toolType = 'spear';
      base.bob = frame === 2 ? -0.6 : 0;
      return base;
    }
    if (kind === 'champion') {
      table = SWING_SWORD;
      toolType = 'sword';
    } else if (kind === 'crossbowman') {
      const t = CROSSBOW_ATTACK[frame % WORK_FRAMES];
      base.toolHand = t.tool; base.offHand = t.off; base.lean = t.lean;
      base.crouch = t.crouch; base.headDown = t.headDown;
      base.legL = { a: -2.6, lift: 0 }; base.legR = { a: 2.8, lift: 0 };
      base.tool = t.dir; base.toolType = 'crossbow';
      base.bob = frame === 1 ? -0.8 : (frame === 2 ? 0.6 : 0);
      return base;
    } else if (kind === 'monk') {
      const t = MONK_CAST[frame % WORK_FRAMES];
      base.toolHand = t.tool; base.offHand = t.off; base.lean = t.lean;
      base.legL = { a: -1.8, lift: 0 }; base.legR = { a: 1.8, lift: 0 };
      base.tool = t.dir; base.toolType = 'staff';
      base.bob = frame === 2 ? -1.4 : -0.6;
      return base;
    } else if (kind === 'scholar') {
      const t = SCHOLAR_GESTURE[frame % WORK_FRAMES];
      base.toolHand = t.tool; base.offHand = t.off; base.lean = t.lean;
      base.headDown = t.headDown;
      base.legL = { a: -1.6, lift: 0 }; base.legR = { a: 2.0, lift: 0 };
      base.tool = t.dir; base.toolType = 'scroll';
      base.bob = frame === 2 ? -1.0 : -0.4;
      return base;
    } else {
      table = SWING_CLUB;
      toolType = 'club';
    }
  }
  const t = workKey(table, frame, sub);
  base.toolHand = t.tool; base.offHand = t.off; base.lean = t.lean;
  base.legL = { a: -3, lift: 0 }; base.legR = { a: 3.5, lift: 0 };
  base.tool = t.dir; base.toolType = toolType;
  base.bob = blendPoseKeys(WORK_BOB_KEYS[frame % WORK_FRAMES], WORK_BOB_KEYS[(frame + 1) % WORK_FRAMES], sub / WORK_SUB);
  return base;
}

/* -------------------------------------------------------------------------- */
/* Rig pieces                                                                 */
/* -------------------------------------------------------------------------- */

function drawFoot(ctx, fx, contactY, dirP, fill) {
  const cx = fx + dirP.stride[0] * 1.1;
  const cy = contactY - 1.6;
  ellipse(ctx, cx, cy, 3.1, 1.7, fill, INK, 1.1, Math.atan2(dirP.stride[1], dirP.stride[0]) * 0.35);
}

function legColorsFor(kind, era, far) {
  if (kind === 'champion') {
    return { thigh: far ? MAIL_DARK : MAIL, shin: far ? IRON_DARK : IRON, foot: IRON_DARK };
  }
  if (kind === 'crossbowman') {
    return { thigh: far ? WOOL_HOSE_DARK : WOOL_HOSE, shin: far ? WOOL_HOSE_DARK : WOOL_HOSE, foot: HIDE_DARK };
  }
  if (kind === 'monk') {
    return { thigh: far ? ROBE_DARK : ROBE, shin: far ? ROBE_DARK : ROBE, foot: HIDE_DARK };
  }
  if (kind === 'scholar') {
    return { thigh: far ? LINEN_DARK : LINEN, shin: far ? LINEN_DARK : LINEN, foot: HIDE_DARK };
  }
  if (era === 1) {
    // Bronze: linen skirt upper + skin lower + leather sandal.
    return { thigh: far ? LINEN_DARK : LINEN, shin: far ? SKIN_DARK : SKIN, foot: far ? HIDE_DARK : HIDE };
  }
  if (era === 3) {
    // Medieval: dark wool hose upper + dark leather boots.
    return {
      thigh: far ? WOOL_HOSE_DARK : WOOL_HOSE,
      shin: far ? BOOT_LEATHER_DARK : BOOT_LEATHER,
      foot: far ? BOOT_LEATHER_DARK : BOOT_LEATHER,
    };
  }
  // Stone (era 0): hide thigh + bare skin shin & foot (current).
  return { thigh: far ? HIDE_DARK : HIDE, shin: far ? SKIN_DARK : SKIN, foot: far ? SKIN_DARK : SKIN };
}

function drawLeg(ctx, hip, foot, kneeBend, dirP, far, kind, era) {
  const cols = legColorsFor(kind, era, far);
  const knee = [
    (hip[0] + foot[0]) / 2 + dirP.stride[0] * kneeBend,
    (hip[1] + foot[1]) / 2 + dirP.stride[1] * kneeBend * 0.5 + 0.6,
  ];
  limb(ctx, hip[0], hip[1], knee[0], knee[1], 5.6, 4.4, cols.thigh);
  const ankle = [foot[0], foot[1] - 2.4];
  limb(ctx, knee[0], knee[1], ankle[0], ankle[1], 3.9, 3.1, cols.shin);
  drawFoot(ctx, foot[0], foot[1] + 1.2, dirP, cols.foot);
}

function drawArm(ctx, shoulder, hand, dirP, far, sleeve, fullSleeve = false) {
  const elbow = [
    (shoulder[0] + hand[0]) / 2 + dirP.stride[0] * 1.6 + dirP.right[0] * 0.8,
    (shoulder[1] + hand[1]) / 2 + 1.6,
  ];
  limb(ctx, shoulder[0], shoulder[1], elbow[0], elbow[1], 5.2, 4.3, sleeve);
  limb(ctx, elbow[0], elbow[1], hand[0], hand[1], 3.9, 3.2, fullSleeve ? sleeve : (far ? SKIN_DARK : SKIN));
  circle(ctx, hand[0], hand[1], 2.4, far ? SKIN_DARK : SKIN, INK, 1.1);
  return hand;
}

function drawBasket(ctx, cx, cy, w, h, content) {
  const topY = cy - h / 2, botY = cy + h / 2;
  const bw = w * 0.39, tw = w / 2;
  poly(ctx, [[cx - tw, topY], [cx + tw, topY], [cx + bw, botY], [cx - bw, botY]], '#b08245', INK, 1.3);
  // Weave bands + stakes.
  thickLine(ctx, cx - lerp(tw, bw, 0.38), lerp(topY, botY, 0.38), cx + lerp(tw, bw, 0.38), lerp(topY, botY, 0.38), 1.1, HIDE_DARK);
  thickLine(ctx, cx - lerp(tw, bw, 0.7), lerp(topY, botY, 0.7), cx + lerp(tw, bw, 0.7), lerp(topY, botY, 0.7), 1.1, HIDE_DARK);
  for (const fx of [-0.55, -0.18, 0.18, 0.55]) {
    thickLine(ctx, cx + fx * tw, topY + 0.8, cx + fx * bw * 1.05, botY - 0.8, 0.9, HIDE_DARK);
  }
  ellipse(ctx, cx, topY, tw, 2.2, content ? '#4a2f16' : HIDE_LIGHT, INK, 1.1);
  if (!content) return;
  if (content === 'wood') {
    for (let i = 0; i < 3; i++) {
      const ly = topY - 1.6 - i * 2.6;
      poly(ctx, [[cx - tw + 0.6, ly - 1.3], [cx + tw - 2.4, ly - 3.1], [cx + tw - 1.8, ly - 0.6], [cx - tw + 1.2, ly + 1.1]], i === 1 ? WOOD : WOOD_DARK, INK, 1);
      ellipse(ctx, cx + tw - 2.1, ly - 1.8, 1.5, 1.5, WOOD_LIGHT, INK, 0.9);
    }
  } else if (content === 'stone' || content === 'ore' || content === 'gold') {
    const cols = content === 'gold' ? [GOLD, '#c9971c', GOLD] : (content === 'ore' ? ['#7d8ea3', STONE_DARK, '#93a5ba'] : [STONE_LIGHT, STONE, STONE_DARK]);
    poly(ctx, [[cx - 4.6, topY], [cx - 3.4, topY - 3.2], [cx - 0.6, topY - 2.6], [cx + 0.4, topY]], cols[0], INK, 1);
    poly(ctx, [[cx - 1.4, topY], [cx - 0.4, topY - 4.4], [cx + 2.6, topY - 3.8], [cx + 3.8, topY]], cols[1], INK, 1);
    poly(ctx, [[cx + 2.8, topY], [cx + 4.2, topY - 2.6], [cx + 5.4, topY - 1], [cx + 5, topY]], cols[2], INK, 1);
  } else { // food / berries
    const dots = [[-3.4, -2.4, BERRY_RED], [-1.2, -3.6, BERRY_PURPLE], [1.2, -3.4, BERRY_RED], [3.4, -2.2, BERRY_PURPLE], [0, -1.8, BERRY_RED], [-2.2, -1.4, BERRY_PURPLE], [2.2, -1.2, BERRY_RED]];
    ellipse(ctx, cx, topY - 0.6, tw * 0.72, 2.4, '#5d7d33', INK, 1);
    for (const [dx, dy, c] of dots) circle(ctx, cx + dx, topY + dy - 0.4, 1.45, c, INK, 0.8);
  }
}

function drawQuiver(ctx, cx, cy, dirP) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(dirP.face <= 0.4 ? -0.25 : 0.28);
  // Bolt fletching poking out of quiver top.
  for (const ox of [-2, 0, 2]) {
    thickLine(ctx, ox, -5.5, ox * 1.15, -9.5, 1.2, WOOD_DARK);
    poly(ctx, [[ox - 1.1, -8.8], [ox, -10.8], [ox + 1.1, -8.8]], FEATHER, INK, 0.8);
  }
  // Leather quiver tube.
  poly(ctx, [[-3.4, -5.5], [3.4, -5.5], [2.4, 6.2], [-2.4, 6.2]], HIDE, INK, 1.2);
  poly(ctx, [[-3.4, -5.5], [3.4, -5.5], [3.2, -3.2], [-3.2, -3.2]], HIDE_DARK, INK, 1);
  thickLine(ctx, -2.6, 1.2, 2.6, 1.2, 1.1, HIDE_DARK);
  ctx.restore();
}

function drawShield(ctx, cx, cy, dirP, pal, era, compact = false) {
  const rx = (dirP.face <= 0.5 ? 4.6 : (dirP.face < 1 ? 6.2 : 7.2)) * (compact ? 0.8 : 1);
  const ry = 8.2 * (compact ? 0.85 : 1);
  const rimCol = era === 1 ? BRONZE_DARK : (era === 3 ? IRON_DARK : pal.teamDarker);
  const rivetCol = era === 1 ? BRONZE_LIGHT : (era === 3 ? IRON_LIGHT : WOOD_LIGHT);
  const bossOuter = era === 1 ? BRONZE : (era === 3 ? IRON : HIDE_LIGHT);
  const bossInner = era === 1 ? BRONZE_LIGHT : (era === 3 ? IRON_LIGHT : HIDE_DARK);
  const faceCol = era === 3 ? WOOL_TUNIC_DARK : pal.team;
  ellipse(ctx, cx, cy, rx, ry, rimCol, INK, 1.6);
  ellipse(ctx, cx, cy, rx - 1.9, ry - 1.9, faceCol, INK, 1.1);
  if (era === 3) {
    // Iron-banded medieval shield with a narrow team-colour heraldic stripe across the centre.
    const irx = Math.max(1.2, rx - 2.3);
    poly(ctx, [
      [cx - irx, cy - 1.7],
      [cx + irx, cy - 1.7],
      [cx + irx, cy + 1.7],
      [cx - irx, cy + 1.7],
    ], pal.team, INK, 0.7);
  } else {
    ellipse(ctx, cx - rx * 0.3, cy - ry * 0.38, rx * 0.34, ry * 0.22, pal.teamLight, null, 0);
  }
  for (const a of [0, 1.57, 3.14, 4.71]) {
    circle(ctx, cx + Math.cos(a) * (rx - 2.6), cy + Math.sin(a) * (ry - 2.6), 0.9, rivetCol, INK, 0.7);
  }
  circle(ctx, cx, cy, 2.2, bossOuter, INK, 1.1);
  circle(ctx, cx, cy, 1.1, bossInner, null, 0);
}

function drawKiteShield(ctx, cx, cy, dirP, pal, compact = false) {
  const rx = (dirP.face <= 0.5 ? 4.8 : (dirP.face < 1 ? 6.4 : 7.4)) * (compact ? 0.78 : 1);
  const topH = 6.2 * (compact ? 0.85 : 1);
  const botH = 10.5 * (compact ? 0.82 : 1);
  // Pointed Medieval kite shield outline.
  const outer = [
    [cx - rx, cy - topH * 0.45],
    [cx - rx * 0.65, cy - topH],
    [cx, cy - topH * 1.08],
    [cx + rx * 0.65, cy - topH],
    [cx + rx, cy - topH * 0.45],
    [cx + rx * 0.75, cy + botH * 0.3],
    [cx, cy + botH],
    [cx - rx * 0.75, cy + botH * 0.3],
  ];
  poly(ctx, outer, IRON_DARK, INK, 1.5);
  const inner = outer.map(([x, y]) => [lerp(cx, x, 0.78), lerp(cy, y, 0.82)]);
  poly(ctx, inner, pal.team, INK, 1.0);
  // Heraldic golden cross on the kite shield face.
  poly(ctx, [
    [cx - 1.2, cy - topH * 0.75],
    [cx + 1.2, cy - topH * 0.75],
    [cx + 1.0, cy + botH * 0.65],
    [cx - 1.0, cy + botH * 0.65],
  ], GOLD, null, 0);
  poly(ctx, [
    [cx - rx * 0.68, cy - 2.4],
    [cx + rx * 0.68, cy - 2.4],
    [cx + rx * 0.62, cy - 0.2],
    [cx - rx * 0.62, cy - 0.2],
  ], GOLD, null, 0);
  circle(ctx, cx, cy - 1.3, 1.8, IRON_LIGHT, INK, 0.9);
}

function toolMetalFor(era) {
  if (era === 1) return { main: BRONZE, light: BRONZE_LIGHT, dark: BRONZE_DARK, axe: BRONZE_LIGHT };
  if (era === 3) return { main: IRON, light: IRON_LIGHT, dark: IRON_DARK, axe: IRON_LIGHT };
  return { main: STONE, light: STONE_LIGHT, dark: STONE_DARK, axe: '#b9c2cc' };
}

function toolVec(dirP, dirBasis) {
  let vx = dirP.stride[0] * dirBasis.s + dirP.right[0] * dirBasis.side;
  let vy = dirP.stride[1] * dirBasis.s + dirP.right[1] * dirBasis.side - dirBasis.up;
  const len = Math.hypot(vx, vy);
  if (len < 0.15) { vx = 0; vy = -1; return [vx, vy]; }
  return [vx / len, vy / len];
}

function drawTool(ctx, hand, dirVec, toolType, frame, dirP, era = 0, pose = 'idle') {
  const [dx, dy] = dirVec;
  const px = -dy, py = dx;
  const tipAt = (len) => [hand[0] + dx * len, hand[1] + dy * len];
  const metal = toolMetalFor(era);
  let tip = hand;

  if (toolType === 'axe') {
    tip = tipAt(9);
    limb(ctx, hand[0], hand[1], tip[0], tip[1], 2.6, 2.2, WOOD);
    poly(ctx, [
      [tip[0] + px * 3.4 - dx * 0.8, tip[1] + py * 3.4 - dy * 0.8],
      [tip[0] + dx * 3.4 + px * 3.2, tip[1] + dy * 3.4 + py * 3.2],
      [tip[0] + dx * 3.0 - px * 2.6, tip[1] + dy * 3.0 - py * 2.6],
      [tip[0] - px * 2.4 - dx * 0.4, tip[1] - py * 2.4 - dy * 0.4],
    ], metal.axe, INK, 1.2);
    poly(ctx, [
      [tip[0] + dx * 3.4 + px * 3.2, tip[1] + dy * 3.4 + py * 3.2],
      [tip[0] + dx * 3.0 - px * 2.6, tip[1] + dy * 3.0 - py * 2.6],
      [tip[0] + dx * 2.2 - px * 1.2, tip[1] + dy * 2.2 - py * 1.2],
      [tip[0] + dx * 3 + px * 1.8, tip[1] + dy * 3 + py * 1.8],
    ], metal.dark, null, 0);
  } else if (toolType === 'pick') {
    tip = tipAt(8);
    limb(ctx, hand[0], hand[1], tip[0], tip[1], 2.5, 2.1, WOOD);
    const pts = [
      [tip[0] - px * 5 - dx * 0.6, tip[1] - py * 5 - dy * 0.6],
      [tip[0] - px * 2 + dx * 2.2, tip[1] - py * 2 + dy * 2.2],
      [tip[0] + px * 2.4 + dx * 3.2, tip[1] + py * 2.4 + dy * 3.2],
      [tip[0] + px * 5 + dx * 1.2, tip[1] + py * 5 + dy * 1.2],
    ];
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [w, c] of [[3.6, INK], [2.2, metal.main]]) {
      ctx.strokeStyle = c; ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.quadraticCurveTo(pts[1][0], pts[1][1], (pts[1][0] + pts[2][0]) / 2, (pts[1][1] + pts[2][1]) / 2);
      ctx.quadraticCurveTo(pts[2][0], pts[2][1], pts[3][0], pts[3][1]);
      ctx.stroke();
    }
    ctx.restore();
  } else if (toolType === 'hammer') {
    tip = tipAt(9.5);
    limb(ctx, hand[0], hand[1], tip[0], tip[1], 2.4, 2, WOOD);
    poly(ctx, [
      [tip[0] - px * 3.2 - dx * 1.4, tip[1] - py * 3.2 - dy * 1.4],
      [tip[0] + px * 3.2 - dx * 1.4, tip[1] + py * 3.2 - dy * 1.4],
      [tip[0] + px * 3.2 + dx * 1.4, tip[1] + py * 3.2 + dy * 1.4],
      [tip[0] - px * 3.2 + dx * 1.4, tip[1] - py * 3.2 + dy * 1.4],
    ], metal.main, INK, 1.2);
  } else if (toolType === 'club') {
    tip = tipAt(10);
    limb(ctx, hand[0], hand[1], tip[0], tip[1], 3.2, 4.8, era === 3 ? IRON_DARK : WOOD);
    ellipse(ctx, tip[0], tip[1], 3, 3, era === 1 ? BRONZE : (era === 3 ? IRON : HIDE), INK, 1.1);
    if (era === 1 || era === 3) {
      // Bronze / iron head studs for Bronze & Medieval eras.
      circle(ctx, tip[0] + px * 2.2, tip[1] + py * 2.2, 1.0, metal.light, INK, 0.7);
      circle(ctx, tip[0] - px * 2.2, tip[1] - py * 2.2, 1.0, metal.light, INK, 0.7);
      circle(ctx, tip[0] + dx * 2.2, tip[1] + dy * 2.2, 1.0, metal.light, INK, 0.7);
    }
    thickLine(ctx, hand[0] + dx * 2.2 - px * 1.8, hand[1] + dy * 2.2 - py * 1.8, hand[0] + dx * 2.2 + px * 1.8, hand[1] + dy * 2.2 + py * 1.8, 1.4, WOOD_DARK);
  } else if (toolType === 'spear') {
    const butt = [hand[0] - dx * 5.5, hand[1] - dy * 5.5];
    tip = tipAt(13);
    thickLine(ctx, butt[0], butt[1], tip[0], tip[1], 2.2, WOOD_DARK);
    thickLine(ctx, butt[0], butt[1], tip[0], tip[1], 1.2, WOOD_LIGHT);
    poly(ctx, [
      [tip[0] + dx * 2.8, tip[1] + dy * 2.8],
      [tip[0] + px * 1.7, tip[1] + py * 1.7],
      [tip[0] - px * 1.7, tip[1] - py * 1.7],
    ], metal.light, INK, 1.1);
  } else if (toolType === 'sword') {
    const pommel = [hand[0] - dx * 2.6, hand[1] - dy * 2.6];
    const guard = tipAt(2.0);
    tip = tipAt(14.5);
    // Hilt & pommel.
    thickLine(ctx, pommel[0], pommel[1], guard[0], guard[1], 2.2, HIDE_DARK);
    circle(ctx, pommel[0], pommel[1], 1.4, GOLD, INK, 0.9);
    // Steel blade.
    poly(ctx, [
      [guard[0] + px * 1.6, guard[1] + py * 1.6],
      [tip[0] - dx * 2.4 + px * 1.3, tip[1] - dy * 2.4 + py * 1.3],
      [tip[0] + dx * 1.4, tip[1] + dy * 1.4],
      [tip[0] - dx * 2.4 - px * 1.3, tip[1] - dy * 2.4 - py * 1.3],
      [guard[0] - px * 1.6, guard[1] - py * 1.6],
    ], IRON_LIGHT, INK, 1.15);
    thickLine(ctx, guard[0] + dx * 1.2, guard[1] + dy * 1.2, tip[0] - dx * 2.6, tip[1] - dy * 2.6, 0.9, IRON_DARK);
    // Golden crossguard.
    thickLine(ctx, guard[0] - px * 3.4, guard[1] - py * 3.4, guard[0] + px * 3.4, guard[1] + py * 3.4, 2.2, INK);
    thickLine(ctx, guard[0] - px * 3.2, guard[1] - py * 3.2, guard[0] + px * 3.2, guard[1] + py * 3.2, 1.4, GOLD);
    // Slash arc FX on strike frame.
    if (pose === 'attack' && frame === 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(235,244,255,0.85)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(tip[0] - px * 6 - dx * 2, tip[1] - py * 6 - dy * 2);
      ctx.quadraticCurveTo(tip[0] + dx * 4.5, tip[1] + dy * 4.5, tip[0] + px * 5 - dx * 1, tip[1] + py * 5 - dy * 1);
      ctx.stroke();
      ctx.restore();
    }
  } else if (toolType === 'crossbow') {
    const butt = [hand[0] - dx * 3.2, hand[1] - dy * 3.2];
    const prod = tipAt(7.2);
    tip = tipAt(9.4);
    // Wooden stock / tiller.
    limb(ctx, butt[0], butt[1], prod[0], prod[1], 2.6, 2.0, WOOD);
    // Steel bow prod perpendicular at the front.
    const limbL = [prod[0] - px * 5.2 - dx * 1.6, prod[1] - py * 5.2 - dy * 1.6];
    const limbR = [prod[0] + px * 5.2 - dx * 1.6, prod[1] + py * 5.2 - dy * 1.6];
    ctx.save();
    ctx.lineCap = 'round';
    for (const [w, c] of [[3.2, INK], [1.8, IRON_LIGHT]]) {
      ctx.strokeStyle = c; ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(limbL[0], limbL[1]);
      ctx.quadraticCurveTo(prod[0] + dx * 1.4, prod[1] + dy * 1.4, limbR[0], limbR[1]);
      ctx.stroke();
    }
    ctx.restore();
    // Bowstring (drawn back on aim/idle/reload2, snapped forward on shoot, half-drawn on reload1).
    const isAttack = pose === 'attack';
    const stringPull = (isAttack && frame === 1) ? 0.5 : (isAttack && frame === 2 ? -2.2 : -4.2);
    const notch = [prod[0] + dx * stringPull, prod[1] + dy * stringPull];
    thickLine(ctx, limbL[0], limbL[1], notch[0], notch[1], 0.9, '#efe7d6');
    thickLine(ctx, limbR[0], limbR[1], notch[0], notch[1], 0.9, '#efe7d6');
    // Bolt on rail (or flying forward on shoot frame 1).
    if (!(isAttack && frame === 2)) {
      if (isAttack && frame === 1) {
        const boltStart = tipAt(10.5);
        const boltEnd = tipAt(16.5);
        thickLine(ctx, prod[0], prod[1], boltStart[0], boltStart[1], 1.1, 'rgba(248,238,210,0.75)');
        thickLine(ctx, boltStart[0], boltStart[1], boltEnd[0], boltEnd[1], 1.5, IRON_LIGHT);
        poly(ctx, [
          [boltEnd[0] + dx * 2, boltEnd[1] + dy * 2],
          [boltEnd[0] + px * 1.1, boltEnd[1] + py * 1.1],
          [boltEnd[0] - px * 1.1, boltEnd[1] - py * 1.1],
        ], IRON_LIGHT, INK, 0.8);
      } else {
        thickLine(ctx, notch[0], notch[1], tip[0], tip[1], 1.3, IRON_LIGHT);
        poly(ctx, [
          [tip[0] + dx * 1.8, tip[1] + dy * 1.8],
          [tip[0] + px * 1.0, tip[1] + py * 1.0],
          [tip[0] - px * 1.0, tip[1] - py * 1.0],
        ], IRON_LIGHT, INK, 0.8);
      }
    }
  } else if (toolType === 'staff') {
    const butt = [hand[0] - dx * 7.5, hand[1] - dy * 7.5];
    tip = tipAt(12.5);
    thickLine(ctx, butt[0], butt[1], tip[0], tip[1], 2.6, INK);
    thickLine(ctx, butt[0], butt[1], tip[0], tip[1], 1.6, WOOD_LIGHT);
    // Golden relic ring / cross finial at staff top.
    circle(ctx, tip[0] + dx * 1.4, tip[1] + dy * 1.4, 2.3, GOLD, INK, 1.0);
    circle(ctx, tip[0] + dx * 1.4, tip[1] + dy * 1.4, 1.0, GOLD_LIGHT, null, 0);
    thickLine(ctx, tip[0] - px * 2.4, tip[1] - py * 2.4, tip[0] + px * 2.4, tip[1] + py * 2.4, 1.5, GOLD);
    // Radiant golden aura rays when monk raises arms to heal/convert.
    if (pose === 'attack' && frame >= 1) {
      const gx = tip[0] + dx * 1.4, gy = tip[1] + dy * 1.4;
      const r = frame === 2 ? 5.6 : 4.0;
      ellipse(ctx, gx, gy, r, r, 'rgba(250, 225, 125, 0.42)', null, 0);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * TWO_PI + frame * 0.25;
        thickLine(
          ctx,
          gx + Math.cos(ang) * 2.6,
          gy + Math.sin(ang) * 2.6,
          gx + Math.cos(ang) * (r + 1.4),
          gy + Math.sin(ang) * (r + 1.4),
          1.1,
          GOLD_LIGHT,
        );
      }
    }
  } else if (toolType === 'tablet') {
    // Baked terracotta clay tablet with incised cuneiform rows + reed stylus.
    const base = [hand[0] - dx * 0.8, hand[1] - dy * 0.8];
    tip = tipAt(6.4);
    const hw = 3.0;
    poly(ctx, [
      [base[0] - px * hw, base[1] - py * hw],
      [base[0] + px * hw, base[1] + py * hw],
      [tip[0] + px * hw, tip[1] + py * hw],
      [tip[0] - px * hw, tip[1] - py * hw],
    ], CLAY, INK, 1.15);
    // Warm top-left rim highlight.
    thickLine(
      ctx,
      base[0] - px * (hw - 0.8) + dx * 0.7,
      base[1] - py * (hw - 0.8) + dy * 0.7,
      tip[0] - px * (hw - 0.8) - dx * 0.7,
      tip[1] - py * (hw - 0.8) - dy * 0.7,
      1.0,
      CLAY_LIGHT,
    );
    // Incised cuneiform rows across the tablet face.
    for (const frac of [0.28, 0.52, 0.76]) {
      const rx0 = lerp(base[0], tip[0], frac), ry0 = lerp(base[1], tip[1], frac);
      thickLine(
        ctx,
        rx0 - px * (hw - 1.1),
        ry0 - py * (hw - 1.1),
        rx0 + px * (hw - 1.1),
        ry0 + py * (hw - 1.1),
        0.85,
        CLAY_DARK,
      );
    }
    // Thin reed stylus tucked along the tablet side.
    thickLine(
      ctx,
      base[0] + px * (hw + 0.7),
      base[1] + py * (hw + 0.7),
      tip[0] + px * (hw + 0.7) + dx * 1.4,
      tip[1] + py * (hw + 0.7) + dy * 1.4,
      1.0,
      WOOD_LIGHT,
    );
  } else if (toolType === 'scroll') {
    // Unfurled Bronze Age papyrus/parchment scroll between wooden/bronze rollers.
    const base = [hand[0] - dx * 1.4, hand[1] - dy * 1.4];
    tip = tipAt(7.6);
    const hw = 3.5;
    poly(ctx, [
      [base[0] - px * hw, base[1] - py * hw],
      [base[0] + px * hw, base[1] + py * hw],
      [tip[0] + px * hw, tip[1] + py * hw],
      [tip[0] - px * hw, tip[1] - py * hw],
    ], PARCHMENT, INK, 1.1);
    for (const frac of [0.25, 0.45, 0.65, 0.82]) {
      const rx0 = lerp(base[0], tip[0], frac), ry0 = lerp(base[1], tip[1], frac);
      thickLine(
        ctx,
        rx0 - px * (hw - 1.2),
        ry0 - py * (hw - 1.2),
        rx0 + px * (hw - 1.2),
        ry0 + py * (hw - 1.2),
        0.8,
        PARCHMENT_DARK,
      );
    }
    // Top & bottom scroll rollers with bronze end-knobs.
    for (const end of [base, tip]) {
      thickLine(ctx, end[0] - px * (hw + 0.8), end[1] - py * (hw + 0.8), end[0] + px * (hw + 0.8), end[1] + py * (hw + 0.8), 2.1, INK);
      thickLine(ctx, end[0] - px * (hw + 0.7), end[1] - py * (hw + 0.7), end[0] + px * (hw + 0.7), end[1] + py * (hw + 0.7), 1.3, WOOD_LIGHT);
      circle(ctx, end[0] - px * (hw + 1.0), end[1] - py * (hw + 1.0), 0.9, BRONZE_LIGHT, INK, 0.6);
      circle(ctx, end[0] + px * (hw + 1.0), end[1] + py * (hw + 1.0), 0.9, BRONZE_LIGHT, INK, 0.6);
    }
    // Subtle proclamation flourish lines on emphatic gesture frame.
    if (pose === 'attack' && frame === 2) {
      const gx = tip[0] + dx * 2.2, gy = tip[1] + dy * 2.2;
      for (const ang of [-0.65, 0, 0.65]) {
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const rdx = dx * ca - dy * sa, rdy = dx * sa + dy * ca;
        thickLine(ctx, gx + rdx * 0.8, gy + rdy * 0.8, gx + rdx * 3.4, gy + rdy * 3.4, 1.0, GOLD_LIGHT);
      }
    }
  } else if (toolType === 'berries') {
    tip = tipAt(5);
    thickLine(ctx, tip[0], tip[1], tip[0] + dx * 2.4 - px * 1.2, tip[1] + dy * 2.4 - py * 1.2, 1.3, LEAF);
    circle(ctx, tip[0] + dx * 1.6, tip[1] + dy * 1.6, 1.6, BERRY_RED, INK, 0.8);
    circle(ctx, tip[0] + dx * 2.8 - px * 1.4, tip[1] + dy * 2.8 - py * 1.4, 1.45, BERRY_PURPLE, INK, 0.8);
    circle(ctx, tip[0] + dx * 2.8 + px * 1.2, tip[1] + dy * 2.8 + py * 1.2, 1.45, BERRY_RED, INK, 0.8);
  }

  // Impact FX on the strike frame (deterministic offsets, no randomness).
  if (pose !== 'death' && frame === 2 && (toolType === 'axe' || toolType === 'pick' || toolType === 'hammer' || toolType === 'club')) {
    const fx = tip[0] + dx * 3, fy = tip[1] + dy * 3;
    if (toolType === 'axe' || toolType === 'club') {
      poly(ctx, [[fx, fy], [fx + 4.2, fy - 2.6], [fx + 1.6, fy + 0.6]], '#f1d9a4', INK, 0.6);
      poly(ctx, [[fx - 2, fy - 3], [fx + 0.6, fy - 6], [fx + 2.2, fy - 3.4]], '#f6e4b8', INK, 0.6);
      poly(ctx, [[fx + 1, fy + 1], [fx + 4.6, fy + 1.8], [fx + 2.4, fy + 3.4]], '#e3c58a', INK, 0.6);
      poly(ctx, [[fx - 1, fy - 2], [fx + 1.4, fy - 3.4], [fx + 2, fy - 1.6]], WOOD_LIGHT, null, 0);
      poly(ctx, [[fx - 2.4, fy + 0.6], [fx - 0.4, fy - 0.4], [fx - 0.8, fy + 1.6]], HIDE, null, 0);
    } else if (toolType === 'pick') {
      for (const [ox, oy] of [[2.6, -1.8], [3.4, 0.6], [1.2, -3]]) {
        thickLine(ctx, fx, fy, fx + ox, fy + oy, 1.3, '#f6c945');
      }
      circle(ctx, fx + 2.4, fy - 2.2, 1.1, STONE_LIGHT, null, 0);
    } else {
      ellipse(ctx, fx + 1.4, fy - 0.6, 2.6, 1.5, 'rgba(232,220,190,0.85)', null, 0);
      ellipse(ctx, fx + 3.4, fy - 2, 1.8, 1.1, 'rgba(232,220,190,0.7)', null, 0);
    }
  }
  return tip;
}

function drawHead(ctx, cx, cy, dirP, kind, pal, era = 0, closedEyes = false) {
  const rx = dirP.headW / 2;
  const ry = rx + 0.6;
  const face = dirP.face;
  // Neck.
  poly(ctx, [[cx - 2.1, cy + ry - 3.4], [cx + 2.1, cy + ry - 3.4], [cx + 2.4, cy + ry + 1.6], [cx - 2.4, cy + ry + 1.6]], SKIN_DARK, INK, 1);

  // Ears (front/profile, hidden by hood or mail coif).
  const coveredEars = kind === 'champion' || (era === 3 && (kind === 'villager' || kind === 'warrior' || kind === 'spearman'));
  if (!coveredEars && face > 0.4) {
    ellipse(ctx, cx - rx - 0.4, cy + 0.8, 1.5, 2, SKIN, INK, 1);
    if (face > 0.8) ellipse(ctx, cx + rx + 0.4, cy + 0.8, 1.5, 2, SKIN, INK, 1);
  }

  // Face base.
  ellipse(ctx, cx, cy, rx, ry, SKIN, INK, 1.4);
  if (face >= 0.5) {
    // Nose: profile bump or front tick.
    if (face <= 0.6) {
      poly(ctx, [[cx + rx - 0.8, cy - 0.6], [cx + rx + 2.2, cy + 1.2], [cx + rx - 0.6, cy + 2.2]], SKIN, INK, 1.1);
    } else {
      thickLine(ctx, cx + (face >= 1 ? 0 : 1.2), cy + 1.4, cx + (face >= 1 ? 0.4 : 1.6), cy + 3, 1.1, SKIN_DARK);
    }
  }

  if (kind === 'champion') {
    // Mail coif wrapping head and chin, with steel helmet crown + nasal guard.
    const coifPts = face >= 0.8
      ? [
        [cx - rx - 0.8, cy + ry - 0.6], [cx - rx - 0.6, cy - 1], [cx - rx + 0.4, cy - ry - 0.6],
        [cx, cy - ry - 1.4], [cx + rx - 0.4, cy - ry - 0.6], [cx + rx + 0.6, cy - 1],
        [cx + rx + 0.8, cy + ry - 0.6], [cx + rx - 1.4, cy + ry + 0.8],
        [cx + rx - 1.8, cy + 1.4], [cx + rx - 2.4, cy - 1.8], [cx, cy - 2.6],
        [cx - rx + 2.4, cy - 1.8], [cx - rx + 1.8, cy + 1.4], [cx - rx + 1.4, cy + ry + 0.8],
      ]
      : face > 0.4
        ? [
          [cx + rx - 3.2, cy - 2.2], [cx + rx - 1.2, cy - ry - 0.4], [cx - 0.8, cy - ry - 1.3],
          [cx - rx - 0.8, cy - ry + 1.2], [cx - rx - 1.0, cy + ry + 0.2], [cx + 0.5, cy + ry + 0.8],
          [cx + rx - 2.4, cy + ry - 1.8], [cx + rx - 3.2, cy + 0.6],
        ]
        : [
          [cx - rx - 0.8, cy + ry + 0.2], [cx - rx - 0.9, cy - 1.4], [cx - 1.2, cy - ry - 1.3],
          [cx + rx - 0.6, cy - ry - 0.2], [cx + rx + 0.8, cy + 0.4], [cx + rx + 0.5, cy + ry + 0.2],
        ];
    poly(ctx, coifPts, MAIL, INK, 1.25);
    // Steel helmet cap over the coif.
    poly(ctx, [
      [cx - rx - 0.4, cy - 1.8],
      [cx - rx + 0.8, cy - ry - 0.8],
      [cx, cy - ry - 2.2],
      [cx + rx - 0.8, cy - ry - 0.8],
      [cx + rx + 0.4, cy - 1.8],
      [cx, cy - 2.5],
    ], IRON_LIGHT, INK, 1.2);
    // Nasal bar in front views.
    if (face >= 0.7) {
      thickLine(ctx, cx + (face >= 1 ? 0 : 1.0), cy - 2.2, cx + (face >= 1 ? 0 : 1.1), cy + 2.2, 1.5, IRON_DARK);
    }
    // Small chainmail texture pips.
    circle(ctx, cx - rx + 1.6, cy + 2.4, 0.55, MAIL_DARK, null, 0);
    circle(ctx, cx - rx + 1.6, cy + 4.0, 0.55, MAIL_DARK, null, 0);
  } else if (kind === 'crossbowman') {
    // Hair back + wide-brimmed iron kettle hat with team-colour band.
    if (face < 0.8) {
      poly(ctx, [
        [cx - rx - 0.2, cy + ry - 1.2], [cx - rx - 0.4, cy - 1], [cx + rx - 1.8, cy - 1],
        [cx + rx - 2.6, cy + ry - 1.8],
      ], HAIR, INK, 1.0);
    }
    // Kettle hat dome.
    poly(ctx, [
      [cx - rx - 0.4, cy - 1.8],
      [cx - rx + 1.0, cy - ry - 0.6],
      [cx, cy - ry - 1.8],
      [cx + rx - 1.0, cy - ry - 0.6],
      [cx + rx + 0.4, cy - 1.8],
    ], IRON, INK, 1.25);
    thickLine(ctx, cx - rx * 0.4, cy - ry + 0.4, cx - rx * 0.1, cy - 2.6, 1.2, IRON_LIGHT);
    // Wide flared brim.
    ellipse(ctx, cx, cy - 1.6, rx + 2.6, 2.2, IRON_DARK, INK, 1.2);
    ellipse(ctx, cx, cy - 2.0, rx + 1.8, 1.5, pal.team, INK, 0.85);
  } else if (kind === 'monk') {
    // Monastic tonsure: ring of brown hair around a bald skin crown.
    ellipse(ctx, cx, cy - ry * 0.55, rx * 0.62, ry * 0.42, SKIN_LIGHT, null, 0);
    if (face >= 0.8) {
      poly(ctx, [
        [cx - rx - 0.2, cy + 0.2], [cx - rx + 0.3, cy - 2.8], [cx - rx + 2.2, cy - 3.6],
        [cx - rx + 1.8, cy - 1.0], [cx - rx + 0.6, cy + 0.6],
      ], HAIR, INK, 1.0);
      poly(ctx, [
        [cx + rx + 0.2, cy + 0.2], [cx + rx - 0.3, cy - 2.8], [cx + rx - 2.2, cy - 3.6],
        [cx + rx - 1.8, cy - 1.0], [cx + rx - 0.6, cy + 0.6],
      ], HAIR, INK, 1.0);
    } else if (face > 0.4) {
      poly(ctx, [
        [cx - rx - 0.4, cy + 1.4], [cx - rx - 0.3, cy - 2.8], [cx + rx - 3.2, cy - 3.4],
        [cx + rx - 3.6, cy - 1.4], [cx - rx + 1.8, cy + 1.8],
      ], HAIR, INK, 1.05);
    } else {
      // Back view: tonsure ring around bald center.
      poly(ctx, [
        [cx - rx - 0.2, cy + ry - 0.8], [cx - rx - 0.3, cy - 1.6], [cx - rx + 1.2, cy - 3.4],
        [cx + rx - 1.2, cy - 3.4], [cx + rx + 0.3, cy - 1.6], [cx + rx + 0.2, cy + ry - 0.8],
        [cx, cy + ry + 0.2],
      ], HAIR, INK, 1.1);
      ellipse(ctx, cx, cy - 2.4, rx * 0.55, ry * 0.36, SKIN, INK, 0.8);
    }
    // Lowered brown cowl collar around neck.
    ellipse(ctx, cx, cy + ry + 0.5, rx * 0.85, 2.2, ROBE_DARK, INK, 1.0);
  } else if (kind === 'scholar') {
    // Bronze Age scholar: neat dark combed hair + woven team-colour headband with bronze brow clasp + trimmed beard.
    const hairPts = face >= 0.8
      ? [
        [cx - rx - 0.1, cy + 0.4], [cx - rx + 0.5, cy - ry + 0.6], [cx, cy - ry - 0.9],
        [cx + rx - 0.5, cy - ry + 0.6], [cx + rx + 0.1, cy + 0.4],
        [cx + rx - 1.8, cy - 1.8], [cx, cy - 2.6], [cx - rx + 1.8, cy - 1.8],
      ]
      : face > 0.4
        ? [
          [cx + rx - 3.2, cy - 2.0], [cx + rx - 1.2, cy - ry + 0.4], [cx - 1.0, cy - ry - 0.9],
          [cx - rx - 0.3, cy - ry + 1.4], [cx - rx - 0.6, cy + ry - 0.8],
          [cx - rx + 2.0, cy + ry - 2.4], [cx - rx + 0.8, cy - 1.2], [cx - 2.0, cy - 2.4],
        ]
        : [
          [cx - rx - 0.2, cy + ry - 0.4], [cx - rx - 0.3, cy - 1.4], [cx - 1.2, cy - ry - 0.9],
          [cx + rx - 0.8, cy - ry + 0.2], [cx + rx + 0.2, cy + 0.6],
          [cx + rx - 0.3, cy + ry - 0.4], [cx, cy + ry + 0.4],
        ];
    poly(ctx, hairPts, HAIR, INK, 1.2);
    thickLine(ctx, cx - rx * 0.35, cy - ry + 1.4, cx + rx * 0.05, cy - ry + 3.0, 1.0, HAIR_LIGHT);
    // Woven team-colour scholar fillet + gleaming bronze brow ornament.
    const bandY = face <= 0.2 ? cy + ry - 3.8 : cy - 2.3;
    const bw = face <= 0.2 ? rx * 2 - 0.6 : rx * 2 - 1.2;
    poly(ctx, [
      [cx - bw / 2, bandY],
      [cx + bw / 2, bandY],
      [cx + bw / 2, bandY + 2.1],
      [cx - bw / 2, bandY + 2.1],
    ], pal.team, INK, 1.0);
    if (face >= 0.5) {
      const bx = face >= 0.8 ? cx + (face >= 1 ? 0 : 1.0) : cx + rx - 2.2;
      circle(ctx, bx, bandY + 1.05, 1.25, BRONZE_LIGHT, INK, 0.8);
    }
    // Neat short scholar beard on front / 3/4 / profile views.
    if (face >= 0.8) {
      poly(ctx, [
        [cx - rx * 0.52, cy + ry - 2.8],
        [cx + rx * 0.52, cy + ry - 2.8],
        [cx + rx * 0.34, cy + ry + 0.7],
        [cx, cy + ry + 1.4],
        [cx - rx * 0.34, cy + ry + 0.7],
      ], HAIR, INK, 0.9);
    } else if (face > 0.4) {
      poly(ctx, [
        [cx + rx - 3.6, cy + ry - 2.6],
        [cx + rx - 0.4, cy + ry - 2.0],
        [cx + rx - 0.6, cy + ry + 0.6],
        [cx + rx - 2.8, cy + ry + 0.4],
      ], HAIR, INK, 0.9);
    }
  } else if (era === 3) {
    // Medieval villager / warrior / spearman: team-colour wool hood (plus iron cap for warrior/spearman).
    const hoodPts = face >= 0.8
      ? [
        [cx - rx - 1.2, cy + ry + 0.6], [cx - rx - 1.0, cy - 1.2], [cx - rx + 0.4, cy - ry - 1.0],
        [cx, cy - ry - 2.0], [cx + rx - 0.4, cy - ry - 1.0], [cx + rx + 1.0, cy - 1.2],
        [cx + rx + 1.2, cy + ry + 0.6], [cx + rx - 1.6, cy + ry + 0.4],
        [cx + rx - 2.2, cy - 1.4], [cx, cy - 2.8], [cx - rx + 2.2, cy - 1.4], [cx - rx + 1.6, cy + ry + 0.4],
      ]
      : face > 0.4
        ? [
          [cx + rx - 3.0, cy - 2.4], [cx + rx - 1.0, cy - ry - 0.6], [cx - 1.2, cy - ry - 1.8],
          [cx - rx - 2.4, cy - ry + 1.0], [cx - rx - 3.0, cy + 1.8], [cx - rx - 0.8, cy + ry + 0.6],
          [cx + 0.8, cy + ry + 0.6], [cx + rx - 2.6, cy + 1.2], [cx + rx - 3.0, cy - 1.2],
        ]
        : [
          [cx - rx - 1.0, cy + ry + 0.6], [cx - rx - 1.1, cy - 1.4], [cx - 1.4, cy - ry - 1.8],
          [cx + 0.6, cy - ry - 2.4], [cx + rx - 0.4, cy - ry - 0.4], [cx + rx + 1.0, cy + 0.6],
          [cx + rx + 0.6, cy + ry + 0.8], [cx, cy + ry + 1.2],
        ];
    poly(ctx, hoodPts, pal.team, INK, 1.3);
    // Hood fold shadow.
    thickLine(ctx, cx - rx * 0.5, cy - ry + 0.2, cx - rx * 0.7, cy + 2.2, 1.2, pal.teamDark);
    if (kind === 'warrior' || kind === 'spearman') {
      // Iron skullcap over hood for Medieval foot soldiers.
      poly(ctx, [
        [cx - rx - 0.3, cy - 2.0], [cx - rx + 0.8, cy - ry - 1.0],
        [cx, cy - ry - 2.1], [cx + rx - 0.8, cy - ry - 1.0], [cx + rx + 0.3, cy - 2.0],
      ], IRON, INK, 1.15);
    }
  } else {
    // Stone (era 0) & Bronze (era 1): hair mass + Stone headband OR Bronze circlet/helm.
    const hairPts = [];
    if (face >= 0.8) {
      hairPts.push([cx - rx - 0.2, cy + 0.6], [cx - rx + 0.6, cy - ry + 0.8], [cx - 1.5, cy - ry - 0.7], [cx + rx - 0.8, cy - ry + 0.9], [cx + rx + 0.1, cy + 0.4], [cx + rx - 2.2, cy - 1.6], [cx + 0.6, cy - 2.6], [cx - 2.4, cy - 1.4]);
    } else if (face > 0.4) {
      hairPts.push([cx + rx - 3.4, cy - 1.8], [cx + rx - 1.4, cy - ry + 0.6], [cx - 1, cy - ry - 0.7], [cx - rx - 0.2, cy - ry + 1.6], [cx - rx - 0.7, cy + ry - 1], [cx - rx + 1.8, cy + ry - 2.6], [cx - rx + 0.6, cy - 1], [cx - 2.4, cy - 2.4]);
    } else if (face > 0.2) {
      hairPts.push([cx - rx - 0.3, cy + ry - 0.6], [cx - rx - 0.4, cy - 1.4], [cx - 1.6, cy - ry - 0.7], [cx + rx - 3, cy - ry + 0.8], [cx + rx - 2.6, cy + 0.8], [cx + rx - 4.4, cy - 1.6], [cx - 2.8, cy + ry - 2.2]);
    } else {
      hairPts.push([cx - rx - 0.2, cy + ry - 0.4], [cx - rx - 0.3, cy - 1.2], [cx - 1.4, cy - ry - 0.8], [cx + rx - 1, cy - ry + 0.2], [cx + rx + 0.2, cy + 0.8], [cx + rx - 0.4, cy + ry - 0.6], [cx + 1, cy + ry + 0.4]);
    }
    poly(ctx, hairPts, HAIR, INK, 1.2);
    if (era === 1 && (kind === 'warrior' || kind === 'spearman')) {
      // Bronze conical helmet with team crest ribbon.
      poly(ctx, [
        [cx - rx - 0.4, cy - 1.6], [cx - rx + 0.8, cy - ry - 0.4],
        [cx, cy - ry - 2.8], [cx + rx - 0.8, cy - ry - 0.4], [cx + rx + 0.4, cy - 1.6],
      ], BRONZE, INK, 1.2);
      thickLine(ctx, cx - rx * 0.3, cy - ry, cx - rx * 0.1, cy - 2.2, 1.2, BRONZE_LIGHT);
      poly(ctx, [[cx - rx + 0.4, cy - 2.2], [cx + rx - 0.4, cy - 2.2], [cx + rx - 0.4, cy - 0.4], [cx - rx + 0.4, cy - 0.4]], pal.team, INK, 0.9);
    } else {
      if (kind === 'warrior') {
        for (const ox of [-2.6, 0, 2.6]) {
          poly(ctx, [[cx + ox - 1.5, cy - ry + 0.8], [cx + ox, cy - ry - 2.2], [cx + ox + 1.6, cy - ry + 0.9]], HAIR, INK, 1);
        }
      } else if (kind === 'spearman') {
        circle(ctx, cx - rx * 0.55, cy - ry - 0.6, 1.9, HAIR, INK, 1);
      }
      // Hair highlight strands.
      thickLine(ctx, cx - rx * 0.4, cy - ry + 1.6, cx - rx * 0.1, cy - ry + 3.6, 1.1, HAIR_LIGHT);
      // Stone = team headband; Bronze villager = bronze circlet fillet.
      const bandY = face <= 0.2 ? cy + ry - 3.6 : cy - 2.1;
      const bw = face <= 0.2 ? rx * 2 - 0.8 : rx * 2 - 1.4;
      const bandFill = era === 1 ? BRONZE_LIGHT : pal.team;
      poly(ctx, [[cx - bw / 2, bandY], [cx + bw / 2, bandY - (face > 0.4 && face <= 0.6 ? 1.2 : 0)], [cx + bw / 2, bandY + 2.2], [cx - bw / 2, bandY + 2.2]], bandFill, INK, 1.1);
      if (face >= 0.8) {
        poly(ctx, [[cx + bw / 2 - 0.4, bandY + 1], [cx + bw / 2 + 2.2, bandY + 3.4], [cx + bw / 2 + 0.6, bandY + 3.8], [cx + bw / 2 - 0.8, bandY + 2]], pal.teamDark, INK, 0.9);
      }
    }
  }

  // Eyes / mouth (front & profile only; back-3/4 keeps one eye on the sliver).
  ctx.fillStyle = INK;
  if (face >= 0.8) {
    const ex = face >= 1 ? 2.3 : 1.4;
    if (closedEyes) {
      thickLine(ctx, cx - ex - 1, cy + 1, cx - ex + 1, cy + 1, 1.1, INK);
      thickLine(ctx, cx + ex + (face >= 1 ? 0 : 1.2) - 1, cy + 1, cx + ex + (face >= 1 ? 0 : 1.2) + 1, cy + 1, 1.1, INK);
    } else {
      circle(ctx, cx - ex, cy + 1, 0.95, INK, null, 0);
      circle(ctx, cx + ex + (face >= 1 ? 0 : 1.2), cy + 1, 0.95, INK, null, 0);
    }
    thickLine(ctx, cx - 1, cy + 4, cx + 1.2, cy + 4.2, 1, SKIN_DARK);
  } else if (face > 0.4) {
    if (closedEyes) {
      thickLine(ctx, cx + rx - 3.4, cy + 0.4, cx + rx - 1.8, cy + 0.4, 1.1, INK);
    } else {
      circle(ctx, cx + rx - 2.6, cy + 0.4, 0.95, INK, null, 0);
    }
    thickLine(ctx, cx + rx - 1.6, cy + 3.4, cx + rx - 0.2, cy + 3.2, 1, SKIN_DARK);
  } else if (face > 0.2) {
    if (closedEyes) {
      thickLine(ctx, cx + rx - 2.9, cy + 1.2, cx + rx - 1.5, cy + 1.2, 1.0, INK);
    } else {
      circle(ctx, cx + rx - 2.2, cy + 1.2, 0.9, INK, null, 0);
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Torso builders by kind & era                                               */
/* -------------------------------------------------------------------------- */

function drawTorso(ctx, kind, era, dirP, pal, shoulderCx, shoulderY, hipY, pp, showBasket, haul, pose, shOff) {
  const [sx] = dirP.stride;
  const [rxv] = dirP.right;
  const tw = dirP.shoulderW, hw = dirP.hipW;
  const leanOff = sx * pp.lean * 0.3;
  const torso = [
    [shoulderCx - tw / 2, shoulderY],
    [shoulderCx - 2, shoulderY - 1.2],
    [shoulderCx + 2, shoulderY - 1.2],
    [shoulderCx + tw / 2, shoulderY],
    [LPX + hw / 2 + leanOff, hipY + 4.5],
    [LPX - hw / 2 + leanOff, hipY + 4.5],
  ];
  const beltY = hipY + 1.2;
  const beltL = LPX - hw / 2 - 0.4 + leanOff;
  const beltR = LPX + hw / 2 + 0.4 + leanOff;

  if (kind === 'champion') {
    // Forged steel breastplate over mail + team-colour heraldic sash/tabard + iron pauldrons + gold trim.
    poly(ctx, torso, IRON, INK, 1.65);
    poly(ctx, [
      [shoulderCx + 1.2, shoulderY + 0.6],
      [shoulderCx + tw / 2, shoulderY],
      [LPX + hw / 2 + leanOff, hipY + 4.5],
      [LPX + 1.2 + leanOff, hipY + 4.5],
    ], IRON_DARK, null, 0);
    poly(ctx, [
      [shoulderCx - tw / 2 + 1.2, shoulderY + 1.0],
      [shoulderCx - 1.0, shoulderY + 0.6],
      [LPX - 1.4 + leanOff, hipY + 3.8],
      [LPX - hw / 2 + 1.2 + leanOff, hipY + 3.8],
    ], IRON_LIGHT, null, 0);
    // Bold team-colour heraldic chest sash with gold centerline.
    poly(ctx, [
      [shoulderCx - tw * 0.34, shoulderY - 0.3],
      [shoulderCx + tw * 0.14, shoulderY - 0.4],
      [LPX + hw * 0.34 + leanOff, hipY + 4.4],
      [LPX - hw * 0.14 + leanOff, hipY + 4.4],
    ], pal.team, INK, 1.0);
    thickLine(ctx, shoulderCx - tw * 0.10, shoulderY + 0.2, LPX + hw * 0.10 + leanOff, hipY + 3.8, 1.2, GOLD);
    // Iron pauldrons on both shoulders.
    ellipse(ctx, shoulderCx - tw / 2 + 1.2, shoulderY + 1.2, 3.4, 2.5, IRON_LIGHT, INK, 1.2);
    ellipse(ctx, shoulderCx + tw / 2 - 1.2, shoulderY + 1.2, 3.4, 2.5, IRON, INK, 1.2);
    // Sword belt + gold buckle.
    poly(ctx, [[beltL, beltY], [beltR, beltY], [beltR - 0.5, beltY + 3.0], [beltL + 0.5, beltY + 3.0]], HIDE_DARK, INK, 1.15);
    poly(ctx, [[LPX - 2.0 + leanOff, beltY + 0.3], [LPX + 2.0 + leanOff, beltY + 0.3], [LPX + 2.0 + leanOff, beltY + 2.7], [LPX - 2.0 + leanOff, beltY + 2.7]], GOLD, INK, 0.9);
    // Split team-colour surcoat tabard tails.
    poly(ctx, [[beltL + 0.8, hipY + 4.4], [LPX - 0.8 + leanOff, hipY + 4.4], [LPX - 1.2 + leanOff, hipY + 8.6], [beltL + 0.4, hipY + 8.2]], pal.team, INK, 1.1);
    poly(ctx, [[LPX + 0.8 + leanOff, hipY + 4.4], [beltR - 0.8, hipY + 4.4], [beltR - 0.4, hipY + 8.2], [LPX + 1.2 + leanOff, hipY + 8.6]], pal.teamDark, INK, 1.1);
    return;
  }

  if (kind === 'crossbowman') {
    // Natural padded ecru gambeson + team-colour shoulder mantle & skirt band + leather quiver strap.
    poly(ctx, torso, GAMBESON, INK, 1.65);
    poly(ctx, [
      [shoulderCx + 1.2, shoulderY + 0.6],
      [shoulderCx + tw / 2, shoulderY],
      [LPX + hw / 2 + leanOff, hipY + 4.5],
      [LPX + 1.2 + leanOff, hipY + 4.5],
    ], GAMBESON_DARK, null, 0);
    poly(ctx, [
      [shoulderCx - tw / 2 + 0.8, shoulderY + 1.0],
      [shoulderCx - tw / 2 + 3.2, shoulderY + 0.6],
      [LPX - hw / 2 + 3.0 + leanOff, hipY + 4.0],
      [LPX - hw / 2 + 1.0 + leanOff, hipY + 4.0],
    ], GAMBESON_LIGHT, null, 0);
    // Quilted gambeson vertical stitching lines.
    for (const qx of [-0.30, 0, 0.30]) {
      thickLine(ctx, shoulderCx + qx * tw, shoulderY + 1.4, LPX + qx * hw + leanOff, beltY, 0.85, INK);
    }
    // Team-colour shoulder mantle / collar + diagonal team sash.
    poly(ctx, [
      [shoulderCx - tw * 0.46, shoulderY - 0.3],
      [shoulderCx - 2, shoulderY - 1.3],
      [shoulderCx + 2, shoulderY - 1.3],
      [shoulderCx + tw * 0.46, shoulderY - 0.3],
      [shoulderCx, shoulderY + 3.2],
    ], pal.team, INK, 1.05);
    poly(ctx, [
      [shoulderCx - tw * 0.30, shoulderY + 0.4],
      [shoulderCx - tw * 0.08, shoulderY + 0.4],
      [LPX + hw * 0.34 + leanOff, beltY + 0.3],
      [LPX + hw * 0.10 + leanOff, beltY + 0.3],
    ], pal.teamDark, INK, 0.9);
    // Leather quiver cross-strap across chest.
    thickLine(ctx, shoulderCx + tw * 0.32, shoulderY + 0.6, LPX - hw * 0.32 + leanOff, beltY + 0.5, 1.9, HIDE_DARK);
    // Belt + brass buckle.
    poly(ctx, [[beltL, beltY], [beltR, beltY], [beltR - 0.6, beltY + 3.0], [beltL + 0.6, beltY + 3.0]], HIDE_DARK, INK, 1.15);
    poly(ctx, [[LPX - 1.8 + leanOff, beltY + 0.4], [LPX + 1.8 + leanOff, beltY + 0.4], [LPX + 1.8 + leanOff, beltY + 2.6], [LPX - 1.8 + leanOff, beltY + 2.6]], BRONZE_LIGHT, INK, 0.9);
    // Padded gambeson skirt with team trim band.
    poly(ctx, [[beltL + 0.6, hipY + 4.4], [beltR - 0.6, hipY + 4.4], [beltR - 0.2, hipY + 7.4], [beltL + 0.2, hipY + 7.4]], GAMBESON, INK, 1.1);
    thickLine(ctx, beltL + 0.8, hipY + 6.4, beltR - 0.8, hipY + 6.4, 1.3, pal.team);
    return;
  }

  if (kind === 'monk') {
    // Full brown monastic robe flowing down to the ankles + team stole + rope belt.
    const hemY = pose === 'death' ? hipY + 14 : GROUND_Y - 3.5;
    const hemW = hw + 3.5;
    const sway = (pp.legR.a - pp.legL.a) * 0.28;
    poly(ctx, [
      [shoulderCx - tw / 2, shoulderY],
      [shoulderCx - 2, shoulderY - 1.2],
      [shoulderCx + 2, shoulderY - 1.2],
      [shoulderCx + tw / 2, shoulderY],
      [LPX + hemW / 2 + leanOff + sway, hemY],
      [LPX - hemW / 2 + leanOff + sway, hemY],
    ], ROBE, INK, 1.5);
    // Right shade panel & left highlight fold on brown robe.
    poly(ctx, [
      [shoulderCx + 1.4, shoulderY + 0.8],
      [shoulderCx + tw / 2, shoulderY],
      [LPX + hemW / 2 + leanOff + sway, hemY],
      [LPX + 1.4 + leanOff + sway, hemY],
    ], ROBE_DARK, null, 0);
    poly(ctx, [
      [shoulderCx - tw / 2 + 1.0, shoulderY + 1.2],
      [shoulderCx - tw / 2 + 3.6, shoulderY + 0.8],
      [LPX - hemW / 2 + 3.4 + leanOff + sway, hemY - 0.8],
      [LPX - hemW / 2 + 1.2 + leanOff + sway, hemY - 0.8],
    ], ROBE_LIGHT, null, 0);
    // Team-colour monastic stole / scapular sash down center so faction is clear.
    poly(ctx, [
      [shoulderCx - 2.0, shoulderY - 0.4],
      [shoulderCx + 2.0, shoulderY - 0.4],
      [LPX + 2.0 + leanOff + sway * 0.6, hemY - 3.5],
      [LPX - 2.0 + leanOff + sway * 0.6, hemY - 3.5],
    ], pal.team, INK, 0.9);
    // Rope belt + knotted hanging cord.
    poly(ctx, [[beltL, beltY], [beltR, beltY], [beltR - 0.5, beltY + 2.5], [beltL + 0.5, beltY + 2.5]], ROPE, INK, 1.1);
    thickLine(ctx, beltL + 2, beltY + 1.2, beltR - 2, beltY + 1.2, 0.8, ROPE_DARK);
    // Dangling rope cord on the side.
    thickLine(ctx, LPX + 2.2 + leanOff, beltY + 2.0, LPX + 3.4 + leanOff, beltY + 8.5, 1.8, INK);
    thickLine(ctx, LPX + 2.2 + leanOff, beltY + 2.0, LPX + 3.4 + leanOff, beltY + 8.5, 1.1, ROPE);
    circle(ctx, LPX + 2.2 + leanOff, beltY + 1.8, 1.5, ROPE, INK, 0.9);
    return;
  }

  if (kind === 'scholar') {
    // Bronze Age Scholar: long flowing linen robe + team trim/stole + leather shoulder satchel.
    const hemY = pose === 'death' ? hipY + 14 : GROUND_Y - 3.5;
    const hemW = hw + 3.2;
    const sway = (pp.legR.a - pp.legL.a) * 0.26;
    poly(ctx, [
      [shoulderCx - tw / 2, shoulderY],
      [shoulderCx - 2, shoulderY - 1.2],
      [shoulderCx + 2, shoulderY - 1.2],
      [shoulderCx + tw / 2, shoulderY],
      [LPX + hemW / 2 + leanOff + sway, hemY],
      [LPX - hemW / 2 + leanOff + sway, hemY],
    ], LINEN, INK, 1.5);
    // Right shade panel & left highlight fold on long linen robe.
    poly(ctx, [
      [shoulderCx + 1.3, shoulderY + 0.8],
      [shoulderCx + tw / 2, shoulderY],
      [LPX + hemW / 2 + leanOff + sway, hemY],
      [LPX + 1.3 + leanOff + sway, hemY],
    ], LINEN_DARK, null, 0);
    poly(ctx, [
      [shoulderCx - tw / 2 + 1.0, shoulderY + 1.2],
      [shoulderCx - tw / 2 + 3.6, shoulderY + 0.8],
      [LPX - hemW / 2 + 3.2 + leanOff + sway, hemY - 0.8],
      [LPX - hemW / 2 + 1.1 + leanOff + sway, hemY - 0.8],
    ], LINEN_LIGHT, null, 0);
    // Woven team-colour decorative hem band near bottom of robe.
    const bandTop = hemY - 3.4;
    const bandBot = hemY - 1.0;
    const bwHalf = hemW * 0.48;
    poly(ctx, [
      [LPX - bwHalf + leanOff + sway, bandTop],
      [LPX + bwHalf + leanOff + sway, bandTop],
      [LPX + bwHalf + leanOff + sway, bandBot],
      [LPX - bwHalf + leanOff + sway, bandBot],
    ], pal.team, INK, 0.75);
    // Team-colour draped shoulder stole (narrow panel from collar down left side).
    poly(ctx, [
      [shoulderCx - tw * 0.34, shoulderY - 0.5],
      [shoulderCx - tw * 0.08, shoulderY - 0.6],
      [LPX - hw * 0.04 + leanOff + sway * 0.4, beltY + 4.2],
      [LPX - hw * 0.30 + leanOff + sway * 0.4, beltY + 4.2],
    ], pal.team, INK, 0.85);
    // Waist girdle + bronze clasp.
    poly(ctx, [[beltL, beltY], [beltR, beltY], [beltR - 0.5, beltY + 2.4], [beltL + 0.5, beltY + 2.4]], BRONZE_DARK, INK, 1.0);
    poly(ctx, [[LPX - 1.7 + leanOff, beltY + 0.2], [LPX + 1.7 + leanOff, beltY + 0.2], [LPX + 1.7 + leanOff, beltY + 2.2], [LPX - 1.7 + leanOff, beltY + 2.2]], BRONZE_LIGHT, INK, 0.85);
    // Leather shoulder satchel: diagonal strap across chest + hip pouch with rolled scroll.
    const satchelSide = rxv >= 0 ? -1 : 1;
    const strapTopX = shoulderCx - satchelSide * tw * 0.32;
    const satchelX = LPX + satchelSide * (hw * 0.46) + leanOff;
    const satchelY = hipY + 3.4;
    thickLine(ctx, strapTopX, shoulderY + 0.2, satchelX, satchelY - 1.6, 2.0, HIDE_DARK);
    // Small rolled parchment scroll peeking out of satchel top.
    ellipse(ctx, satchelX + satchelSide * 0.4, satchelY - 2.6, 2.4, 1.1, PARCHMENT, INK, 0.85, -0.25 * satchelSide);
    // Leather satchel pouch body + flap + bronze buckle.
    poly(ctx, [
      [satchelX - 3.0, satchelY - 2.0],
      [satchelX + 3.0, satchelY - 2.0],
      [satchelX + 2.7, satchelY + 3.8],
      [satchelX - 2.7, satchelY + 3.8],
    ], HIDE, INK, 1.1);
    poly(ctx, [
      [satchelX - 3.1, satchelY - 2.1],
      [satchelX + 3.1, satchelY - 2.1],
      [satchelX + 2.5, satchelY + 0.8],
      [satchelX, satchelY + 1.5],
      [satchelX - 2.5, satchelY + 0.8],
    ], HIDE_DARK, INK, 0.95);
    circle(ctx, satchelX, satchelY + 0.9, 0.9, BRONZE_LIGHT, INK, 0.65);
    return;
  }

  if (era === 1) {
    // Bronze era (era index 1): off-white linen tunic + team-colour shoulder sash + bronze belt.
    poly(ctx, torso, LINEN, INK, 1.5);
    poly(ctx, [
      [shoulderCx + 1.2, shoulderY + 0.6],
      [shoulderCx + tw / 2, shoulderY],
      [LPX + hw / 2 + leanOff, hipY + 4.5],
      [LPX + 1.2 + leanOff, hipY + 4.5],
    ], LINEN_DARK, null, 0);
    poly(ctx, [
      [shoulderCx - tw / 2 + 0.8, shoulderY + 1],
      [shoulderCx - tw / 2 + 3.6, shoulderY + 0.6],
      [LPX - hw / 2 + 3.2 + leanOff, hipY + 4],
      [LPX - hw / 2 + 1.0 + leanOff, hipY + 4],
    ], LINEN_LIGHT, null, 0);
    // Team-colour narrow shoulder sash for faction readability (keeps linen dominant).
    poly(ctx, [
      [shoulderCx - tw * 0.42, shoulderY - 0.4],
      [shoulderCx - tw * 0.16, shoulderY - 0.5],
      [LPX + hw * 0.34 + leanOff, beltY + 0.4],
      [LPX + hw * 0.10 + leanOff, beltY + 0.4],
    ], pal.team, INK, 0.9);
    // Gleaming bronze belt + embossed bronze buckle.
    poly(ctx, [[beltL, beltY], [beltR, beltY], [beltR - 0.6, beltY + 3.1], [beltL + 0.6, beltY + 3.1]], BRONZE, INK, 1.15);
    thickLine(ctx, beltL + 1.2, beltY + 0.9, beltR - 1.2, beltY + 0.9, 0.85, BRONZE_LIGHT);
    poly(ctx, [[LPX - 2.0 + leanOff, beltY + 0.2], [LPX + 2.0 + leanOff, beltY + 0.2], [LPX + 2.0 + leanOff, beltY + 2.9], [LPX - 2.0 + leanOff, beltY + 2.9]], BRONZE_LIGHT, INK, 0.95);
    // Clean woven linen tunic skirt with team border stripe.
    poly(ctx, [[beltL + 0.6, hipY + 4.4], [beltR - 0.6, hipY + 4.4], [beltR - 0.2, hipY + 7.4], [beltL + 0.2, hipY + 7.4]], LINEN, INK, 1.0);
    thickLine(ctx, beltL + 0.8, hipY + 6.5, beltR - 0.8, hipY + 6.5, 1.2, pal.team);
    if (showBasket && (haul || pose === 'forage')) {
      thickLine(ctx, shOff[0], shOff[1] + 1, LPX + rxv * 3, hipY + 1, 2, HIDE_DARK);
    }
    return;
  }

  if (era === 3) {
    // Medieval era (era index 3): undyed oatmeal/grey-brown wool tunic body,
    // team colour only on hood collar and a narrow sash, dark leather belt + iron buckle.
    poly(ctx, torso, WOOL_TUNIC, INK, 1.5);
    poly(ctx, [
      [shoulderCx + 1.2, shoulderY + 0.6],
      [shoulderCx + tw / 2, shoulderY],
      [LPX + hw / 2 + leanOff, hipY + 4.5],
      [LPX + 1.2 + leanOff, hipY + 4.5],
    ], WOOL_TUNIC_DARK, null, 0);
    poly(ctx, [
      [shoulderCx - tw / 2 + 0.6, shoulderY + 1],
      [shoulderCx - tw / 2 + 3.4, shoulderY + 0.6],
      [LPX - hw / 2 + 3 + leanOff, hipY + 4],
      [LPX - hw / 2 + 0.8 + leanOff, hipY + 4],
    ], WOOL_TUNIC_LIGHT, null, 0);
    // Narrow team-colour hood neckline collar.
    poly(ctx, [
      [shoulderCx - tw * 0.36, shoulderY - 0.3],
      [shoulderCx - 2, shoulderY - 1.3],
      [shoulderCx + 2, shoulderY - 1.3],
      [shoulderCx + tw * 0.36, shoulderY - 0.3],
      [shoulderCx, shoulderY + 2.0],
    ], pal.teamDark, INK, 1.0);
    // Narrow diagonal team-colour sash across chest (keeps undyed wool dominant).
    poly(ctx, [
      [shoulderCx - tw * 0.38, shoulderY + 0.1],
      [shoulderCx - tw * 0.16, shoulderY + 0.0],
      [LPX + hw * 0.34 + leanOff, beltY + 0.2],
      [LPX + hw * 0.12 + leanOff, beltY + 0.2],
    ], pal.team, INK, 0.9);
    // Leather belt + iron buckle.
    poly(ctx, [[beltL, beltY], [beltR, beltY], [beltR - 0.6, beltY + 3.0], [beltL + 0.6, beltY + 3.0]], HIDE_DARK, INK, 1.1);
    poly(ctx, [[LPX - 1.8 + leanOff, beltY + 0.4], [LPX + 1.8 + leanOff, beltY + 0.4], [LPX + 1.8 + leanOff, beltY + 2.6], [LPX - 1.8 + leanOff, beltY + 2.6]], IRON_LIGHT, INK, 0.9);
    // Straight undyed wool tunic skirt with darker woven hem.
    poly(ctx, [[beltL + 0.5, hipY + 4.4], [beltR - 0.5, hipY + 4.4], [beltR - 0.1, hipY + 7.6], [beltL + 0.1, hipY + 7.6]], WOOL_TUNIC, INK, 1.0);
    thickLine(ctx, beltL + 0.7, hipY + 6.8, beltR - 0.7, hipY + 6.8, 1.1, WOOL_TUNIC_DARK);
    if (showBasket && (haul || pose === 'forage')) {
      thickLine(ctx, shOff[0], shOff[1] + 1, LPX + rxv * 3, hipY + 1, 2, HIDE_DARK);
    }
    return;
  }

  // Stone era (era index 0): earthy rawhide/linen tunic + dark fur shoulder pelt + bold team sash & trim.
  poly(ctx, torso, STONE_TUNIC, INK, 1.65);
  poly(ctx, [
    [shoulderCx + 1.2, shoulderY + 0.6],
    [shoulderCx + tw / 2, shoulderY],
    [LPX + hw / 2 + leanOff, hipY + 4.5],
    [LPX + 1.2 + leanOff, hipY + 4.5],
  ], STONE_TUNIC_DARK, null, 0);
  poly(ctx, [
    [shoulderCx - tw / 2 + 0.6, shoulderY + 1],
    [shoulderCx - tw / 2 + 3.4, shoulderY + 0.6],
    [LPX - hw / 2 + 3 + leanOff, hipY + 4],
    [LPX - hw / 2 + 0.8 + leanOff, hipY + 4],
  ], STONE_TUNIC_LIGHT, null, 0);
  // Team-colour woven sash across chest so faction stays instantly readable.
  poly(ctx, [
    [shoulderCx - tw * 0.36, shoulderY - 0.2],
    [shoulderCx - tw * 0.10, shoulderY - 0.3],
    [LPX + hw * 0.38 + leanOff, beltY + 0.3],
    [LPX + hw * 0.12 + leanOff, beltY + 0.3],
  ], pal.team, INK, 0.95);
  // Darker cured hide pelt over the off shoulder, jagged hem.
  const peltX = dirP.face > 0.4 && dirP.face <= 0.6 ? shoulderCx - tw / 2 + 1 : shoulderCx - tw / 2 + 0.4;
  poly(ctx, [
    [peltX, shoulderY - 0.6],
    [peltX + 6, shoulderY - 0.4],
    [peltX + 5.2, shoulderY + 4.6],
    [peltX + 3.6, shoulderY + 3.4],
    [peltX + 2.2, shoulderY + 5.2],
    [peltX + 0.8, shoulderY + 3.6],
  ], HIDE_DARK, INK, 1.25);
  // Belt + team-colour woven clasp.
  poly(ctx, [[beltL, beltY], [beltR, beltY], [beltR - 0.6, beltY + 3], [beltL + 0.6, beltY + 3]], HIDE_DARK, INK, 1.15);
  poly(ctx, [[LPX - 2.0 + leanOff, beltY + 0.3], [LPX + 2.0 + leanOff, beltY + 0.3], [LPX + 2.0 + leanOff, beltY + 2.7], [LPX - 2.0 + leanOff, beltY + 2.7]], pal.team, INK, 0.95);
  // Hem fringe alternating hide and team-dyed strips.
  for (let i = 0; i < 5; i++) {
    const fx0 = lerp(beltL + 1, beltR - 1, i / 5);
    const fx1 = lerp(beltL + 1, beltR - 1, (i + 1) / 5);
    poly(ctx, [[fx0, hipY + 4.4], [fx1, hipY + 4.4], [(fx0 + fx1) / 2, hipY + 7]], i % 2 ? pal.teamDark : HIDE_DARK, INK, 0.85);
  }
  // Basket strap across the chest when hauling / foraging.
  if (showBasket && (haul || pose === 'forage')) {
    thickLine(ctx, shOff[0], shOff[1] + 1, LPX + rxv * 3, hipY + 1, 2, HIDE_DARK);
  }
}

function sleeveColorFor(kind, era, pal, far) {
  if (kind === 'champion') return far ? MAIL_DARK : MAIL;
  if (kind === 'monk') return far ? ROBE_DARK : ROBE;
  if (kind === 'scholar') return far ? LINEN_DARK : LINEN;
  if (kind === 'crossbowman') return far ? WOOL_TUNIC_DARK : WOOL_TUNIC;
  if (era === 1) return far ? LINEN_DARK : LINEN;
  if (era === 3) return far ? WOOL_TUNIC_DARK : WOOL_TUNIC;
  return far ? HIDE_DARK : HIDE;
}

/* -------------------------------------------------------------------------- */
/* Full figure raster (logical coords)                                        */
/* -------------------------------------------------------------------------- */

/**
 * Two-layer grounded shadow in logical cell units (un-mirrored, NW top-left sun):
 *  1) SE-offset directional cast shadow (`rgba(22, 16, 10, 0.30)`)
 *  2) Tight dark foot-contact ambient occlusion (`rgba(18, 12, 6, 0.56)`)
 */
function drawVectorGroundShadow(ctx, isDeath = false, deathSt = null) {
  if (isDeath && deathSt) {
    ellipse(ctx, deathSt.shadowRx * 0.16 + 3.0, 1.5, deathSt.shadowRx, 4.2, 'rgba(22, 16, 10, 0.30)', null, 0, 0.12);
    ellipse(ctx, 0, 0.4, deathSt.shadowRx * 0.62, 2.5, 'rgba(18, 12, 6, 0.52)', null, 0);
  } else {
    ellipse(ctx, 5.8, 2.2, 14.5, 5.4, 'rgba(22, 16, 10, 0.34)', null, 0, 0.16);
    ellipse(ctx, 0, 0.3, 8.6, 3.0, 'rgba(18, 12, 6, 0.58)', null, 0);
  }
}

/**
 * W3 foot-locked grounding. `feet` = [{x,y,lift}] in 64-grid logical coords relative to the sprite pivot
 * (x right of pivot, y below pivot). Contact AO sits exactly under every planted sole (fading while a foot
 * lifts), and a soft cast shadow is anchored at the foot midpoint, extending gently SE (+3.5,+1.2).
 * Drawn un-mirrored at draw time; `mirror` flips only the foot x positions.
 */
export function drawFootLockedShadow(ctx, feet, mirror = false) {
  if (!feet || feet.length === 0) return;
  let mx = 0, my = 0;
  for (const f of feet) { mx += mirror ? -f.x : f.x; my += f.y; }
  mx /= feet.length; my /= feet.length;
  ellipse(ctx, mx + 3.5, my + 1.2, 11.5, 4.2, 'rgba(26, 22, 12, 0.24)', null, 0, 0.14);
  for (const f of feet) {
    const planted = 1 - Math.min(1, Math.max(0, f.lift / 5));
    const fx = mirror ? -f.x : f.x;
    ellipse(ctx, fx, f.y + 0.2, 3.9 - 0.8 * (1 - planted), 1.7, 'rgba(18, 12, 6, ' + (0.28 + 0.34 * planted).toFixed(3) + ')', null, 0);
  }
}

function shadeTorso(ctx, shoulderCx, shoulderY, hipY, dirP, lean) {
  const tw = dirP.shoulderW, hw = dirP.hipW, lo = dirP.stride[0] * lean * 0.3;
  const top = shoulderY, bot = hipY + 4.5;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(shoulderCx - tw / 2, top); ctx.lineTo(shoulderCx - 2, top - 1.2); ctx.lineTo(shoulderCx + 2, top - 1.2);
  ctx.lineTo(shoulderCx + tw / 2, top); ctx.lineTo(LPX + hw / 2 + lo, bot); ctx.lineTo(LPX - hw / 2 + lo, bot);
  ctx.closePath();
  ctx.clip();
  const g = ctx.createLinearGradient(shoulderCx - tw / 2, top, shoulderCx + tw / 2, bot);
  g.addColorStop(0, 'rgba(255, 240, 205, 0.26)');
  g.addColorStop(0.45, 'rgba(255, 240, 205, 0)');
  g.addColorStop(1, 'rgba(36, 20, 8, 0.32)');
  ctx.fillStyle = g;
  ctx.fillRect(shoulderCx - tw, top - 2, tw * 2, bot - top + 4);
  ctx.restore();
}

function drawFigure(ctx, kind, srcDir, pose, frame, teamColor, carry, eraIndex = 0, sub = 0) {
  const dirP = DIR5[srcDir];
  const era = normalizeVectorEra(eraIndex);
  const pp = poseParams(kind, pose, frame, sub);
  const pal = paletteFor(teamColor);
  const [sx, sy] = dirP.stride;
  const [rxv, ryv] = dirP.right;
  const isDeath = pose === 'death';
  const deathSt = pp.deathStage;

  // Ground shadow is painted un-mirrored at draw time (see drawVectorGroundShadow)
  // so NW->SE directional cast shadows never flip when units face West.

  ctx.save();
  if (isDeath && deathSt) {
    // Progressive collapse onto ground around torso center (32, 34), then flattened isometrically.
    ctx.translate(deathSt.cx, deathSt.cy);
    ctx.scale(1, deathSt.sy);
    ctx.rotate(deathSt.rot);
    ctx.translate(-LPX, -34);
  }

  const hipY = 34 + pp.bob + pp.crouch * 0.55;
  const shoulderY = 21 + pp.bob + pp.crouch + sy * pp.lean * 0.2;
  const shoulderCx = LPX + sx * pp.lean;
  const headCx = shoulderCx + sx * 1.6;
  const headCy = shoulderY - 5.8 + pp.headDown;

  const footFor = (sideSign, leg) => {
    const baseX = LPX + rxv * sideSign * dirP.spread * 0.5 + sx * leg.a;
    const rawY = GROUND_Y + sy * leg.a * 0.38 - leg.lift;
    const contactY = Math.min(rawY, GROUND_Y);
    return [baseX, contactY];
  };
  const hipFor = (sideSign) => [LPX + rxv * sideSign * dirP.spread * 0.5 + sx * pp.lean * 0.35, hipY + ryv * sideSign * 1.1];
  const footL = footFor(-1, pp.legL);
  const footR = footFor(1, pp.legR);

  // Far leg first (anatomical left = -right side), then tool-side leg.
  // For robed kinds (monk / scholar), draw sandals/feet below the long robe; for all others, full legs.
  if (kind === 'monk' || kind === 'scholar') {
    drawFoot(ctx, footL[0], footL[1] + 1.0, dirP, HIDE_DARK);
    drawFoot(ctx, footR[0], footR[1] + 1.0, dirP, HIDE);
  } else {
    drawLeg(ctx, hipFor(-1), footL, 2, dirP, true, kind, era);
    drawLeg(ctx, hipFor(1), footR, 2, dirP, false, kind, era);
  }

  const handFrom = (shoulder, sideVec, h) => [
    shoulder[0] + sx * h.fwd + sideVec[0] * h.out,
    shoulder[1] + sy * h.fwd + sideVec[1] * h.out - h.up,
  ];
  const shTool = [shoulderCx + rxv * dirP.shoulderW * 0.5, shoulderY + 1.5 + ryv * dirP.shoulderW * 0.18];
  const shOff = [shoulderCx - rxv * dirP.shoulderW * 0.5, shoulderY + 1.5 - ryv * dirP.shoulderW * 0.18];
  const toolHand = handFrom(shTool, dirP.right, pp.toolHand);
  const offHand = handFrom(shOff, [-rxv, -ryv], pp.offHand);

  const hasRoundShield = kind === 'warrior' || kind === 'spearman';
  const hasKiteShield = kind === 'champion';
  const hasQuiver = kind === 'crossbowman' && !isDeath;

  // Back gear (basket for villager, quiver for crossbowman): behind torso for front/profile views.
  const backGearBehind = dirP.face > 0.4;
  const haul = pose === 'haul';
  const showBasket = !isDeath && kind === 'villager' && (haul || pose === 'forage' || pose === 'idle' || pose === 'walk');
  const basketContent = haul ? carry : (pose === 'forage' ? 'food' : null);
  const basketW = haul ? 15 : 12;
  const basketH = haul ? 12 : 10;
  const basketC = dirP.face <= 0.4
    ? [LPX - sx * 1.5 - rxv * 1, shoulderY + 10]
    : [LPX - sx * 6 - rxv * 2.5, shoulderY + 9];
  const quiverC = dirP.face <= 0.4
    ? [LPX - sx * 1.2 + rxv * 2.2, shoulderY + 7]
    : [LPX - sx * 5.0 - rxv * 2.5, shoulderY + 6];

  if (showBasket && backGearBehind) drawBasket(ctx, basketC[0], basketC[1], basketW, basketH, basketContent);
  if (hasQuiver && backGearBehind) drawQuiver(ctx, quiverC[0], quiverC[1], dirP);

  // Torso (styled per kind & era).
  drawTorso(ctx, kind, era, dirP, pal, shoulderCx, shoulderY, hipY, pp, showBasket, haul, pose, shOff);
  shadeTorso(ctx, shoulderCx, shoulderY, hipY, dirP, pp.lean);

  if (showBasket && !backGearBehind) drawBasket(ctx, basketC[0], basketC[1], basketW, basketH, basketContent);
  if (hasQuiver && !backGearBehind) drawQuiver(ctx, quiverC[0], quiverC[1], dirP);

  const fullSleeve = kind === 'monk' || kind === 'scholar' || kind === 'champion' || kind === 'crossbowman' || era === 3;
  const offSleeve = sleeveColorFor(kind, era, pal, true);
  const toolSleeve = sleeveColorFor(kind, era, pal, false);

  // Off arm (with shield for warriors / spearmen / champions).
  if (hasRoundShield || hasKiteShield) {
    drawArm(ctx, shOff, offHand, dirP, true, offSleeve, fullSleeve);
    const compact = isDeath && frame >= 3;
    const shieldC = compact
      ? [shoulderCx - rxv * 2.2, shoulderY + 7.5]
      : [
        dirP.face <= 0.6 ? shoulderCx - rxv * 2 + sx * 1 : shoulderCx - rxv * 5 + sx * 2.5,
        shoulderY + 9 + pp.bob * 0.4,
      ];
    if (hasKiteShield) {
      drawKiteShield(ctx, shieldC[0], shieldC[1], dirP, pal, compact);
    } else {
      drawShield(ctx, shieldC[0], shieldC[1], dirP, pal, era, compact);
    }
  } else {
    drawArm(ctx, shOff, offHand, dirP, true, offSleeve, fullSleeve);
  }

  // Head.
  drawHead(ctx, headCx, headCy, dirP, kind, pal, era, isDeath && frame >= 3);
  ellipse(ctx, headCx - 1.6, headCy - 2.0, dirP.headW * 0.22, dirP.headW * 0.18, 'rgba(255, 240, 205, 0.16)', null, 0);

  // Tool arm + tool last (in front).
  drawArm(ctx, shTool, toolHand, dirP, false, toolSleeve, fullSleeve);
  if (pp.tool && pp.toolType) {
    // On death frames 3..5 align weapon along body axis so rotating 90 deg lays it flat on the ground.
    const tVec = (isDeath && frame >= 3) ? [0, -1] : toolVec(dirP, pp.tool);
    drawTool(ctx, toolHand, tVec, pp.toolType, frame, dirP, era, pose);
  }

  // Soft golden aura around monk's raised off-hand on heal/convert frames.
  if (kind === 'monk' && pose === 'attack' && frame >= 1) {
    ellipse(ctx, offHand[0], offHand[1] - 1, frame === 2 ? 4.2 : 3.0, frame === 2 ? 4.2 : 3.0, 'rgba(250, 225, 125, 0.38)', null, 0);
  }

  ctx.restore();

  // Impact dust puffs when the fallen body hits the ground (death frames 3-4).
  if (isDeath && deathSt && deathSt.dust > 0) {
    const a = deathSt.dust * 0.65;
    ellipse(ctx, LPX - 13, GROUND_Y - 1, 5.2, 2.2, `rgba(218,205,178,${a})`, null, 0);
    ellipse(ctx, LPX + 12, GROUND_Y, 4.6, 2.0, `rgba(218,205,178,${a * 0.85})`, null, 0);
    ellipse(ctx, LPX - 3, GROUND_Y + 2, 4.0, 1.6, `rgba(218,205,178,${a * 0.7})`, null, 0);
  }
  return { feet: [footL, footR].map((f) => ({ x: f[0] - LPX, y: f[1] - LPY, lift: Math.max(0, GROUND_Y - (f[1])) })) };
}

/* -------------------------------------------------------------------------- */
/* Raster cache                                                               */
/* -------------------------------------------------------------------------- */

const spriteCache = new Map();

function rasterize(kind, srcDir, pose, frame, teamColor, carry, era, sub = 0) {
  try {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const S = VECTOR_RASTER_SCALE;
    const canvas = document.createElement('canvas');
    canvas.width = VECTOR_CELL_W * S;
    canvas.height = VECTOR_CELL_H * S;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(S * VECTOR_ART_SCALE, S * VECTOR_ART_SCALE);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const fig = drawFigure(ctx, kind, srcDir, pose, frame, teamColor, carry, era, sub);
    return {
      feet: fig && fig.feet ? fig.feet : [],
      canvas,
      cellW: VECTOR_CELL_W, cellH: VECTOR_CELL_H,
      pivotX: VECTOR_PIVOT_X, pivotY: VECTOR_PIVOT_Y,
      scale: S, mirrored: false,
    };
  } catch {
    return null;
  }
}

/**
 * Bake (or fetch) one vector sprite. `srcDir8` is a SOURCE direction
 * (0 N, 1 NE, 2 E, 3 SE, 4 S); mirroring happens at draw time.
 * `eraIndex`: 0 = Stone, 1 = Bronze, 3 = Medieval (normalized & included in cache key).
 */
export function getVectorUnitSprite(kind, srcDir8, pose, frame, teamColor, carryType = null, eraIndex = 0, sub = 0, variant = undefined, typeId = null, realEraIndex = null, zoom = null, phase = null, allowVectorFallback = true) {
  const k = VALID_KINDS.has(kind) ? kind : (vectorKindForTypeId(kind) || 'villager');
  const era = normalizeVectorEra(eraIndex);
  const dirKey = DIR5[srcDir8] ? Number(srcDir8) : 3;
  const p = normalizeVectorPose(k, pose);
  const frames = framesForVectorPose(p);
  const f = ((Math.round(Number(frame) || 0) % frames) + frames) % frames;
  const carry = carryType || p === 'haul' ? normalizeVectorCarry(carryType) : (p === 'forage' ? 'food' : '');
  const colorKey = typeof teamColor === 'string' && teamColor ? teamColor.toLowerCase() : '#3b82f6';
  // GLB-baked body (glbUnits feature): used when loaded and the kind/pose/dir is supported, else the vector figure below.
  // realEraIndex = the unit's real era (CIV_ERAS index 0..7) for era-specific index entries; `era` above stays the vector bucket.
  if (featureOn('glbUnits') && glbResolve({ kind: k, typeId, variant, eraIndex: realEraIndex, pose: p, carry })) {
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
  if (p === 'hit') return getVectorUnitSprite(kind, srcDir8, 'idle', 0, teamColor, carryType, eraIndex, 0, variant, typeId, realEraIndex, zoom, null, allowVectorFallback);
  // Runtime sprite-only policy: never rasterize the procedural vector rig for live units.
  // (The default true path stays exported only for the offline sprite baker in tools/sprites.)
  if (!allowVectorFallback) return null;
  const sb = p === 'walk' || p === 'haul' || p === 'death' ? 0 : ((Math.round(Number(sub) || 0) % WORK_SUB) + WORK_SUB) % WORK_SUB;
  const key = `${k}|${era}|${dirKey}|${p}|${f}|${sb}|${carry}|${colorKey}`;
  const hit = spriteCache.get(key);
  if (hit) {
    spriteCache.delete(key);
    spriteCache.set(key, hit);
    return hit;
  }
  const sprite = rasterize(k, dirKey, p, f, colorKey, carry || null, era, sb);
  if (!sprite) return null;
  // trim the 256 px cell to the figure's alpha bbox (sprite.trim = offset in the cell frame; see vectorSpriteLayout)
  const trimmed = trimSpriteCanvas(sprite.canvas);
  sprite.canvas = trimmed.canvas;
  sprite.trim = { x: trimmed.x, y: trimmed.y };
  sprite.key = key;
  putSprite(key, sprite);
  return sprite;
}

/** Sprite-cache byte budget (trimmed canvases, RGBA). Count cap VECTOR_CACHE_MAX still applies. */
export const VECTOR_CACHE_MAX_BYTES = 16 * 1024 * 1024;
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
    const deathSt = poseParams(kind, 'death', entry.frame).deathStage;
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
 * Never falls back to the procedural vector rig or civUnitModels. Returns null only when the final sprite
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
      normalizeVectorEra(era ?? 0), sel.sub, unit.id, typeId, era, zoom, sel.phase ?? null, false,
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
  if (!featureOn('glbUnits') || !glbIndexReady()) return new Map();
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
  if (!featureOn('glbUnits')) return false;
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
  if (featureOn('glbUnits')) await ensureGlbIndexBounded(timeoutMs, retries);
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
    const deathSt = isDeath ? poseParams(kind || 'villager', 'death', sel.frame).deathStage : null;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.globalAlpha *= finalAlpha;
    if (sprite && sprite.direct) {
      // procedural sheets already carry their ground shadow; vector-rig sheets use the shared foot-locked shadow.
      if (sprite.kind === 'vector') {
        ctx.save();
        ctx.scale(s * VECTOR_ART_SCALE, s * VECTOR_ART_SCALE);
        if (isDeath) drawVectorGroundShadow(ctx, isDeath, deathSt);
        else drawFootLockedShadow(ctx, FEET, Boolean(sel.mirror));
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

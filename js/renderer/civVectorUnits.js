/**
 * Procedural cartoon VECTOR units for the Stone Age (render-only).
 *
 * A modular humanoid rig (legs / hide-wrapped torso / arms / head+hair / tool /
 * basket-on-back) drawn with flat-shaded, outlined Canvas2D paths in a 64x64
 * logical cell with the feet pivot at (32, 54), then rasterised ONCE per
 * (kind, source direction, pose, frame, carry, faction colour) into a bounded
 * LRU canvas cache and blitted per unit afterwards (`drawImage`). No
 * `Math.random`, no wall-clock reads: every variation is a deterministic
 * function of the pose tables below plus unit fields (`screenDir8`,
 * `walkDist`, `sheetTimeSec`) supplied read-only by civMotion.
 *
 * Directions: five source angles are authored (S, SE, E, NE, N in screen
 * space: screenDir8 4, 3, 2, 1, 0). The remaining three (SW, W, NW) reuse the
 * SE / E / NE rasters mirrored with `scale(-1, 1)` at draw time.
 *
 * Feet stability: at least one foot touches the ground line y=54 in every
 * frame and no foot ever goes below it (forward steps are clamped to the
 * ground line, swing feet lift by a cosine envelope), so the feet-pivot y is
 * constant across a walk cycle. The soft ground shadow ellipse is identical
 * in every frame.
 *
 * Render-only: this module never writes unit/state fields.
 */

export const VECTOR_CELL_W = 64;
export const VECTOR_CELL_H = 64;
export const VECTOR_PIVOT_X = 32;
export const VECTOR_PIVOT_Y = 54;
/** Raster supersample: the 64x64 logical cell is baked at 128x128 device px. */
export const VECTOR_RASTER_SCALE = 2;
/** Logical cell -> world px factor so the figure (~20 world px tall) matches the other civ units. */
export const VECTOR_UNIT_SCALE = 0.45;
export const VECTOR_CACHE_MAX = 600;

/** Screen directions authored as source art (screenDir8 values): S, SE, E, NE, N. */
export const VECTOR_SOURCE_DIRS = Object.freeze([4, 3, 2, 1, 0]);

const TWO_PI = Math.PI * 2;
const INK = '#2e1c0d';
const GROUND_Y = VECTOR_PIVOT_Y;

const KIND_BY_TYPE = Object.freeze({
  villager: 'villager',
  citizen: 'villager',
  worker: 'villager',
  clubman: 'warrior',
  militia: 'warrior',
  spearman: 'spearman',
});

const WALK_ACTIONS = new Set(['walk', 'haul', 'move', 'attack_move', 'flee', 'patrol', 'charge']);
const WORK_FRAMES = 4;
const IDLE_FRAMES = 4;
const WALK_FRAMES = 8;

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
  const rgb = parseRgb(raw) || [59, 130, 246];
  return {
    team: shadeRgb(rgb, 1),
    teamLight: shadeRgb(rgb, 1.24),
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
const BERRY_RED = '#c0394f';
const BERRY_PURPLE = '#7d3c98';
const LEAF = '#4d8f3a';

/* -------------------------------------------------------------------------- */
/* Small drawing helpers (logical 64x64 space, origin top-left)               */
/* -------------------------------------------------------------------------- */

function poly(ctx, pts, fill, stroke = INK, lw = 1.3) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke && lw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

function ellipse(ctx, cx, cy, rx, ry, fill, stroke = INK, lw = 1.2, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.4, rx), Math.max(0.4, ry), rot, 0, TWO_PI);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke && lw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

function circle(ctx, cx, cy, r, fill, stroke = INK, lw = 1.1) {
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
  ], fill, INK, 1.25);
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
/* Public kind / pose / direction resolution                                  */
/* -------------------------------------------------------------------------- */

/** Vector kind for a unit typeId, or null when the unit keeps its old model. */
export function vectorKindForTypeId(typeId) {
  if (typeof typeId !== 'string') return null;
  return KIND_BY_TYPE[typeId] || null;
}

export function framesForVectorPose(pose) {
  if (pose === 'walk' || pose === 'haul') return WALK_FRAMES;
  if (pose === 'idle') return IDLE_FRAMES;
  return WORK_FRAMES;
}

export function normalizeVectorCarry(carryType) {
  const c = typeof carryType === 'string' ? carryType.toLowerCase() : '';
  if (c === 'stone' || c === 'rock') return 'stone';
  if (c === 'gold') return 'gold';
  if (c === 'iron' || c === 'ore' || c === 'metal') return 'ore';
  if (c === 'food' || c === 'berry' || c === 'berries' || c === 'wheat' || c === 'fruit') return 'food';
  return 'wood';
}

/** Canonical vector pose for (kind, raw action/pose name). */
export function normalizeVectorPose(kind, raw) {
  const a = typeof raw === 'string' ? raw : 'idle';
  if (WALK_ACTIONS.has(a) && a !== 'haul') return 'walk';
  if (a === 'haul') return kind === 'villager' ? 'haul' : 'walk';
  if (a === 'chop' || a === 'mine' || a === 'forage' || a === 'build' || a === 'attack') {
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
  if (Number.isFinite(Number(u.screenDir8))) {
    const d = Math.round(Number(u.screenDir8));
    return ((d % 8) + 8) % 8;
  }
  if (Number.isFinite(Number(u.dir))) return screenDir8FromTileDir(Number(u.dir));
  if (u.screenFacing === -1) return 6;
  if (u.screenFacing === 1) return 2;
  return 3;
}

function timeSecFor(unit, tick) {
  if (unit && Number.isFinite(Number(unit.sheetTimeSec))) return Number(unit.sheetTimeSec);
  if (unit && Number.isFinite(Number(unit.animTick))) return Number(unit.animTick) / 40;
  return (Number.isFinite(tick) ? tick : 0) / 40;
}

/** Pose + frame + carry + direction for a live unit (read-only). */
export function vectorPoseForUnit(unit, tick = 0) {
  const u = unit || {};
  const kind = vectorKindForTypeId(u.typeId);
  const pose = normalizeVectorPose(kind, typeof u.action === 'string' ? u.action : 'idle');
  const frames = framesForVectorPose(pose);
  let frame = 0;
  if (pose === 'walk' || pose === 'haul') {
    let dist = Number(u.walkDist);
    if (!Number.isFinite(dist)) {
      const at = Number(u.animTick);
      dist = Number.isFinite(at) ? at * 0.055 : (Number.isFinite(tick) ? tick * 0.055 : 0);
    }
    frame = Math.floor((dist / 1.1) * WALK_FRAMES) % WALK_FRAMES;
  } else if (pose === 'idle') {
    frame = Math.floor(timeSecFor(u, tick) * 2) % IDLE_FRAMES;
  } else if (pose === 'forage') {
    frame = Math.floor(timeSecFor(u, tick) * 3) % WORK_FRAMES;
  } else {
    frame = Math.floor(timeSecFor(u, tick) * 6) % WORK_FRAMES;
  }
  frame = ((frame % frames) + frames) % frames;
  const dir8 = resolveVectorDir8(u);
  const mapped = DIR8_MAP[dir8];
  const carry = pose === 'haul'
    ? normalizeVectorCarry(u.carryType || u.resourceType)
    : (pose === 'forage' ? 'food' : null);
  return { kind, pose, frame, carry, dir8, srcDir: mapped.src, mirror: mapped.mirror };
}

/* -------------------------------------------------------------------------- */
/* Pose tables: body-basis hand offsets + tool directions per frame           */
/*                                                                            */
/* Hand offset = stride*fwd + sideVec*out + (0,-up). Tool direction is given */
/* in the same basis: {stride, side, up} mixed by (stride, right, up).       */
/* -------------------------------------------------------------------------- */

const SWING_CHOP = [
  { tool: { fwd: -2, up: 5.5, out: 3 }, off: { fwd: -3, up: 2, out: 5 }, lean: -2, dir: { s: -0.25, side: 0.18, up: 1 } },
  { tool: { fwd: -3, up: 6.5, out: 3 }, off: { fwd: -3, up: 3, out: 5 }, lean: -2.5, dir: { s: -0.4, side: 0.15, up: 1 } },
  { tool: { fwd: 8, up: -6, out: 4 }, off: { fwd: -5, up: -2, out: 6 }, lean: 3.5, dir: { s: 0.95, side: 0.12, up: -0.5 } },
  { tool: { fwd: 5, up: -1, out: 3.5 }, off: { fwd: -3, up: 0, out: 5 }, lean: 1.5, dir: { s: 0.6, side: 0.15, up: 0.3 } },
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
const THRUST_SPEAR = [
  { tool: { fwd: 1, up: 1, out: 3 }, off: { fwd: 3, up: -1.5, out: 3 }, lean: 0 },
  { tool: { fwd: -2, up: 1, out: 3 }, off: { fwd: 3, up: -1.5, out: 3 }, lean: -0.5 },
  { tool: { fwd: 8, up: 0, out: 3.5 }, off: { fwd: 3.5, up: -1, out: 3 }, lean: 3 },
  { tool: { fwd: 4, up: 0.5, out: 3.5 }, off: { fwd: 3, up: -1.5, out: 3 }, lean: 1.5 },
];
const FORAGE_FRAMES = [
  { tool: { fwd: 7, up: -9, out: 4 }, off: { fwd: -2, up: 5, out: 5 }, lean: 3.5, crouch: 4.5 },
  { tool: { fwd: 9, up: -11, out: 4 }, off: { fwd: -2, up: 5, out: 5 }, lean: 4, crouch: 6 },
  { tool: { fwd: 7, up: -8, out: 4 }, off: { fwd: -1, up: 6, out: 5 }, lean: 3, crouch: 4 },
  { tool: { fwd: 5, up: -5, out: 4 }, off: { fwd: 0, up: 6, out: 5 }, lean: 2, crouch: 3.5 },
];

function poseParams(kind, pose, frame) {
  const base = {
    bob: 0, lean: 0, crouch: 0, headDown: 0,
    legL: { a: -1, lift: 0 }, legR: { a: 1, lift: 0 },
    toolHand: { fwd: 0.6, up: -0.5, out: 2.8 },
    offHand: { fwd: -0.4, up: -0.5, out: 2.8 },
    tool: null, toolType: null,
  };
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
    } else {
      base.toolHand = { fwd: -swingR * 4, up: -0.5, out: 2.8 };
      base.offHand = { fwd: -swingL * 4, up: -0.5, out: 2.8 };
    }
    return base;
  }
  if (pose === 'forage') {
    const t = FORAGE_FRAMES[frame % WORK_FRAMES];
    base.toolHand = t.tool; base.offHand = t.off; base.lean = t.lean; base.crouch = t.crouch;
    base.headDown = 2;
    base.legL = { a: -2, lift: 0 }; base.legR = { a: 2.2, lift: 0 };
    base.tool = { s: 0.7, side: 0.2, up: -0.7 }; base.toolType = 'berries';
    base.bob = -0.4;
    return base;
  }
  // Work swings (chop / mine / build / attack).
  let table = SWING_CHOP;
  let toolType = 'axe';
  if (pose === 'mine') { table = SWING_MINE; toolType = 'pick'; }
  else if (pose === 'build') { table = SWING_BUILD; toolType = 'hammer'; }
  else if (pose === 'attack') {
    // Spearmen thrust; villagers also stab with a spear when attacking
    // (hunting deer) instead of swinging the club used for other work.
    if (kind === 'spearman' || kind === 'villager') {
      const t = THRUST_SPEAR[frame % WORK_FRAMES];
      base.toolHand = t.tool; base.offHand = t.off; base.lean = t.lean;
      base.legL = { a: -3.5, lift: 0 }; base.legR = { a: frame === 2 ? 5 : 3.5, lift: 0 };
      base.tool = { s: 1, side: 0.05, up: 0.08 }; base.toolType = 'spear';
      base.bob = frame === 2 ? -0.6 : 0;
      return base;
    }
    table = SWING_CLUB;
    toolType = kind === 'villager' ? 'club' : 'club';
  }
  const t = table[frame % WORK_FRAMES];
  base.toolHand = t.tool; base.offHand = t.off; base.lean = t.lean;
  base.legL = { a: -3, lift: 0 }; base.legR = { a: 3.5, lift: 0 };
  base.tool = t.dir; base.toolType = toolType;
  base.bob = frame === 1 ? -1.2 : (frame === 2 ? 0.4 : -0.3);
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

function drawLeg(ctx, hip, foot, kneeBend, dirP, far) {
  const knee = [
    (hip[0] + foot[0]) / 2 + dirP.stride[0] * kneeBend,
    (hip[1] + foot[1]) / 2 + dirP.stride[1] * kneeBend * 0.5 + 0.6,
  ];
  limb(ctx, hip[0], hip[1], knee[0], knee[1], 5.6, 4.4, far ? HIDE_DARK : HIDE);
  const ankle = [foot[0], foot[1] - 2.4];
  limb(ctx, knee[0], knee[1], ankle[0], ankle[1], 3.9, 3.1, far ? SKIN_DARK : SKIN);
  drawFoot(ctx, foot[0], foot[1] + 1.2, dirP, far ? SKIN_DARK : SKIN);
}

function drawArm(ctx, shoulder, hand, dirP, far, sleeve) {
  const elbow = [
    (shoulder[0] + hand[0]) / 2 + dirP.stride[0] * 1.6 + dirP.right[0] * 0.8,
    (shoulder[1] + hand[1]) / 2 + 1.6,
  ];
  limb(ctx, shoulder[0], shoulder[1], elbow[0], elbow[1], 5.2, 4.3, sleeve);
  limb(ctx, elbow[0], elbow[1], hand[0], hand[1], 3.9, 3.2, far ? SKIN_DARK : SKIN);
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

function drawShield(ctx, cx, cy, dirP, pal) {
  const rx = dirP.face <= 0.5 ? 4.6 : (dirP.face < 1 ? 6.2 : 7.2);
  const ry = 8.2;
  ellipse(ctx, cx, cy, rx, ry, pal.teamDarker, INK, 1.6);
  ellipse(ctx, cx, cy, rx - 1.9, ry - 1.9, pal.team, INK, 1.1);
  ellipse(ctx, cx - rx * 0.3, cy - ry * 0.38, rx * 0.34, ry * 0.22, pal.teamLight, null, 0);
  for (const [a] of [[0], [1.57], [3.14], [4.71]]) {
    circle(ctx, cx + Math.cos(a) * (rx - 2.6), cy + Math.sin(a) * (ry - 2.6), 0.9, WOOD_LIGHT, INK, 0.7);
  }
  circle(ctx, cx, cy, 2.2, HIDE_LIGHT, INK, 1.1);
  circle(ctx, cx, cy, 1.1, HIDE_DARK, null, 0);
}

function toolVec(dirP, dirBasis) {
  let vx = dirP.stride[0] * dirBasis.s + dirP.right[0] * dirBasis.side;
  let vy = dirP.stride[1] * dirBasis.s + dirP.right[1] * dirBasis.side - dirBasis.up;
  const len = Math.hypot(vx, vy);
  if (len < 0.15) { vx = 0; vy = -1; return [vx, vy]; }
  return [vx / len, vy / len];
}

function drawTool(ctx, hand, dirVec, toolType, frame, dirP) {
  const [dx, dy] = dirVec;
  const px = -dy, py = dx;
  const tipAt = (len) => [hand[0] + dx * len, hand[1] + dy * len];
  let tip = hand;
  if (toolType === 'axe') {
    tip = tipAt(7.5);
    limb(ctx, hand[0], hand[1], tip[0], tip[1], 2.5, 2.1, WOOD);
    poly(ctx, [
      [tip[0] + px * 3.4 - dx * 0.8, tip[1] + py * 3.4 - dy * 0.8],
      [tip[0] + dx * 3.4 + px * 3.2, tip[1] + dy * 3.4 + py * 3.2],
      [tip[0] + dx * 3.0 - px * 2.6, tip[1] + dy * 3.0 - py * 2.6],
      [tip[0] - px * 2.4 - dx * 0.4, tip[1] - py * 2.4 - dy * 0.4],
    ], '#b9c2cc', INK, 1.2);
    poly(ctx, [
      [tip[0] + dx * 3.4 + px * 3.2, tip[1] + dy * 3.4 + py * 3.2],
      [tip[0] + dx * 3.0 - px * 2.6, tip[1] + dy * 3.0 - py * 2.6],
      [tip[0] + dx * 2.2 - px * 1.2, tip[1] + dy * 2.2 - py * 1.2],
      [tip[0] + dx * 3 + px * 1.8, tip[1] + dy * 3 + py * 1.8],
    ], STONE_DARK, null, 0);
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
    for (const [w, c] of [[3.6, INK], [2.2, STONE]]) {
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
    ], STONE, INK, 1.2);
  } else if (toolType === 'club') {
    tip = tipAt(10);
    limb(ctx, hand[0], hand[1], tip[0], tip[1], 3.2, 4.8, WOOD);
    ellipse(ctx, tip[0], tip[1], 3, 3, HIDE, INK, 1.1);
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
    ], STONE_LIGHT, INK, 1.1);
  } else if (toolType === 'berries') {
    tip = tipAt(5);
    thickLine(ctx, tip[0], tip[1], tip[0] + dx * 2.4 - px * 1.2, tip[1] + dy * 2.4 - py * 1.2, 1.3, LEAF);
    circle(ctx, tip[0] + dx * 1.6, tip[1] + dy * 1.6, 1.6, BERRY_RED, INK, 0.8);
    circle(ctx, tip[0] + dx * 2.8 - px * 1.4, tip[1] + dy * 2.8 - py * 1.4, 1.45, BERRY_PURPLE, INK, 0.8);
    circle(ctx, tip[0] + dx * 2.8 + px * 1.2, tip[1] + dy * 2.8 + py * 1.2, 1.45, BERRY_RED, INK, 0.8);
  }
  // Impact FX on the strike frame (deterministic offsets, no randomness).
  if (frame === 2 && (toolType === 'axe' || toolType === 'pick' || toolType === 'hammer' || toolType === 'club')) {
    const fx = tip[0] + dx * 3, fy = tip[1] + dy * 3;
    if (toolType === 'axe' || toolType === 'club') {
      poly(ctx, [[fx, fy], [fx + 2.6, fy - 1.4], [fx + 1.2, fy + 0.4]], HIDE_LIGHT, null, 0);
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

function drawHead(ctx, cx, cy, dirP, kind, pal) {
  const rx = dirP.headW / 2;
  const ry = rx + 0.6;
  const face = dirP.face;
  // Neck.
  poly(ctx, [[cx - 2.1, cy + ry - 3.4], [cx + 2.1, cy + ry - 3.4], [cx + 2.4, cy + ry + 1.6], [cx - 2.4, cy + ry + 1.6]], SKIN_DARK, INK, 1);
  // Ears (front/profile).
  if (face > 0.4) {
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
  // Hair mass (front cap / profile back sweep / back cover).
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
  if (kind === 'warrior') {
    for (const ox of [-2.6, 0, 2.6]) {
      poly(ctx, [[cx + ox - 1.5, cy - ry + 0.8], [cx + ox, cy - ry - 2.2], [cx + ox + 1.6, cy - ry + 0.9]], HAIR, INK, 1);
    }
  } else if (kind === 'spearman') {
    circle(ctx, cx - rx * 0.55, cy - ry - 0.6, 1.9, HAIR, INK, 1);
  }
  // Hair highlight strands.
  thickLine(ctx, cx - rx * 0.4, cy - ry + 1.6, cx - rx * 0.1, cy - ry + 3.6, 1.1, HAIR_LIGHT);
  // Team headband across the hairline.
  const bandY = face <= 0.2 ? cy + ry - 3.6 : cy - 2.1;
  const bw = face <= 0.2 ? rx * 2 - 0.8 : rx * 2 - 1.4;
  poly(ctx, [[cx - bw / 2, bandY], [cx + bw / 2, bandY - (face > 0.4 && face <= 0.6 ? 1.2 : 0)], [cx + bw / 2, bandY + 2.2], [cx - bw / 2, bandY + 2.2]], pal.team, INK, 1.1);
  if (face >= 0.8) {
    poly(ctx, [[cx + bw / 2 - 0.4, bandY + 1], [cx + bw / 2 + 2.2, bandY + 3.4], [cx + bw / 2 + 0.6, bandY + 3.8], [cx + bw / 2 - 0.8, bandY + 2]], pal.teamDark, INK, 0.9);
  }
  // Eyes / mouth (front & profile only; back-3/4 keeps one eye on the sliver).
  ctx.fillStyle = INK;
  if (face >= 0.8) {
    const ex = face >= 1 ? 2.3 : 1.4;
    circle(ctx, cx - ex, cy + 1, 0.95, INK, null, 0);
    circle(ctx, cx + ex + (face >= 1 ? 0 : 1.2), cy + 1, 0.95, INK, null, 0);
    thickLine(ctx, cx - 1, cy + 4, cx + 1.2, cy + 4.2, 1, SKIN_DARK);
  } else if (face > 0.4) {
    circle(ctx, cx + rx - 2.6, cy + 0.4, 0.95, INK, null, 0);
    thickLine(ctx, cx + rx - 1.6, cy + 3.4, cx + rx - 0.2, cy + 3.2, 1, SKIN_DARK);
  } else if (face > 0.2) {
    circle(ctx, cx + rx - 2.2, cy + 1.2, 0.9, INK, null, 0);
  }
}

/* -------------------------------------------------------------------------- */
/* Full figure raster (logical coords)                                        */
/* -------------------------------------------------------------------------- */

function drawFigure(ctx, kind, srcDir, pose, frame, teamColor, carry) {
  const dirP = DIR5[srcDir];
  const pp = poseParams(kind, pose, frame);
  const pal = paletteFor(teamColor);
  const [sx, sy] = dirP.stride;
  const [rxv, ryv] = dirP.right;

  // Soft ground shadow (identical in every frame).
  ellipse(ctx, VECTOR_PIVOT_X, GROUND_Y, 12.5, 4.6, 'rgba(35,22,8,0.28)', null, 0);
  ellipse(ctx, VECTOR_PIVOT_X, GROUND_Y, 8, 3, 'rgba(35,22,8,0.20)', null, 0);

  const hipY = 34 + pp.bob + pp.crouch * 0.55;
  const shoulderY = 21 + pp.bob + pp.crouch + sy * pp.lean * 0.2;
  const shoulderCx = VECTOR_PIVOT_X + sx * pp.lean;
  const headCx = shoulderCx + sx * 1.6;
  const headCy = shoulderY - 5.8 + pp.headDown;

  const footFor = (sideSign, leg) => {
    const baseX = VECTOR_PIVOT_X + rxv * sideSign * dirP.spread * 0.5 + sx * leg.a;
    const rawY = GROUND_Y + sy * leg.a * 0.38 - leg.lift;
    const contactY = Math.min(rawY, GROUND_Y);
    return [baseX, contactY];
  };
  const hipFor = (sideSign) => [VECTOR_PIVOT_X + rxv * sideSign * dirP.spread * 0.5 + sx * pp.lean * 0.35, hipY + ryv * sideSign * 1.1];
  const footL = footFor(-1, pp.legL);
  const footR = footFor(1, pp.legR);
  // Far leg first (anatomical left = -right side), then tool-side leg.
  drawLeg(ctx, hipFor(-1), footL, 2, dirP, true);
  drawLeg(ctx, hipFor(1), footR, 2, dirP, false);

  const handFrom = (shoulder, sideVec, h) => [
    shoulder[0] + sx * h.fwd + sideVec[0] * h.out,
    shoulder[1] + sy * h.fwd + sideVec[1] * h.out - h.up,
  ];
  const shTool = [shoulderCx + rxv * dirP.shoulderW * 0.5, shoulderY + 1.5 + ryv * dirP.shoulderW * 0.18];
  const shOff = [shoulderCx - rxv * dirP.shoulderW * 0.5, shoulderY + 1.5 - ryv * dirP.shoulderW * 0.18];
  const toolHand = handFrom(shTool, dirP.right, pp.toolHand);
  const offHand = handFrom(shOff, [-rxv, -ryv], pp.offHand);
  const isWarrior = kind === 'warrior' || kind === 'spearman';

  // Basket on the back: behind the torso for front/profile views, over the
  // back for back views.
  const basketBehind = dirP.face > 0.4;
  const haul = pose === 'haul';
  const showBasket = kind === 'villager' && (haul || pose === 'forage' || pose === 'idle' || pose === 'walk');
  const basketContent = haul ? carry : (pose === 'forage' ? 'food' : null);
  const basketW = haul ? 15 : 12;
  const basketH = haul ? 12 : 10;
  const basketC = dirP.face <= 0.4
    ? [VECTOR_PIVOT_X - sx * 1.5 - rxv * 1, shoulderY + 10]
    : [VECTOR_PIVOT_X - sx * 6 - rxv * 2.5, shoulderY + 9];
  if (showBasket && basketBehind) drawBasket(ctx, basketC[0], basketC[1], basketW, basketH, basketContent);

  // Torso: team-coloured hide wrap, darker right panel, brown pelt + belt.
  const tw = dirP.shoulderW, hw = dirP.hipW;
  const torso = [
    [shoulderCx - tw / 2, shoulderY],
    [shoulderCx - 2, shoulderY - 1.2],
    [shoulderCx + 2, shoulderY - 1.2],
    [shoulderCx + tw / 2, shoulderY],
    [VECTOR_PIVOT_X + hw / 2 + sx * pp.lean * 0.3, hipY + 4.5],
    [VECTOR_PIVOT_X - hw / 2 + sx * pp.lean * 0.3, hipY + 4.5],
  ];
  poly(ctx, torso, pal.team, INK, 1.5);
  poly(ctx, [
    [shoulderCx + 1.2, shoulderY + 0.6],
    [shoulderCx + tw / 2, shoulderY],
    [VECTOR_PIVOT_X + hw / 2 + sx * pp.lean * 0.3, hipY + 4.5],
    [VECTOR_PIVOT_X + 1.2 + sx * pp.lean * 0.3, hipY + 4.5],
  ], pal.teamDark, null, 0);
  poly(ctx, [
    [shoulderCx - tw / 2 + 0.6, shoulderY + 1],
    [shoulderCx - tw / 2 + 3.4, shoulderY + 0.6],
    [VECTOR_PIVOT_X - hw / 2 + 3 + sx * pp.lean * 0.3, hipY + 4],
    [VECTOR_PIVOT_X - hw / 2 + 0.8 + sx * pp.lean * 0.3, hipY + 4],
  ], pal.teamLight, null, 0);
  // Brown hide pelt over the off shoulder, jagged hem.
  const peltX = dirP.face > 0.4 && dirP.face <= 0.6 ? shoulderCx - tw / 2 + 1 : shoulderCx - tw / 2 + 0.4;
  poly(ctx, [
    [peltX, shoulderY - 0.6],
    [peltX + 6, shoulderY - 0.4],
    [peltX + 5.2, shoulderY + 4.6],
    [peltX + 3.6, shoulderY + 3.4],
    [peltX + 2.2, shoulderY + 5.2],
    [peltX + 0.8, shoulderY + 3.6],
  ], HIDE, INK, 1.2);
  // Belt + buckle.
  const beltY = hipY + 1.2;
  const beltL = VECTOR_PIVOT_X - hw / 2 - 0.4 + sx * pp.lean * 0.3;
  const beltR = VECTOR_PIVOT_X + hw / 2 + 0.4 + sx * pp.lean * 0.3;
  poly(ctx, [[beltL, beltY], [beltR, beltY], [beltR - 0.6, beltY + 3], [beltL + 0.6, beltY + 3]], HIDE_DARK, INK, 1.1);
  poly(ctx, [[VECTOR_PIVOT_X - 1.8, beltY + 0.4], [VECTOR_PIVOT_X + 1.8, beltY + 0.4], [VECTOR_PIVOT_X + 1.8, beltY + 2.6], [VECTOR_PIVOT_X - 1.8, beltY + 2.6]], pal.teamLight, INK, 0.9);
  // Hem fringe.
  for (let i = 0; i < 5; i++) {
    const fx0 = lerp(beltL + 1, beltR - 1, i / 5);
    const fx1 = lerp(beltL + 1, beltR - 1, (i + 1) / 5);
    poly(ctx, [[fx0, hipY + 4.4], [fx1, hipY + 4.4], [(fx0 + fx1) / 2, hipY + 7]], i % 2 ? pal.teamDarker : HIDE_DARK, INK, 0.8);
  }
  // Basket strap across the chest when hauling / foraging.
  if (showBasket && (haul || pose === 'forage')) {
    thickLine(ctx, shOff[0], shOff[1] + 1, VECTOR_PIVOT_X + rxv * 3, hipY + 1, 2, HIDE_DARK);
  }

  if (showBasket && !basketBehind) drawBasket(ctx, basketC[0], basketC[1], basketW, basketH, basketContent);

  // Off arm (or shield arm for warriors).
  if (isWarrior) {
    drawArm(ctx, shOff, offHand, dirP, true, pal.teamDarker);
    const shieldC = [shoulderCx - rxv * 5 + sx * 2.5, shoulderY + 9 + pp.bob * 0.4];
    if (dirP.face <= 0.6) shieldC[0] = shoulderCx - rxv * 2 + sx * 1;
    drawShield(ctx, shieldC[0], shieldC[1], dirP, pal);
  } else {
    drawArm(ctx, shOff, offHand, dirP, true, pal.teamDark);
  }

  // Head.
  drawHead(ctx, headCx, headCy, dirP, kind, pal);

  // Tool arm + tool last (in front).
  drawArm(ctx, shTool, toolHand, dirP, false, pal.teamDark);
  if (pp.tool && pp.toolType) {
    drawTool(ctx, toolHand, toolVec(dirP, pp.tool), pp.toolType, frame, dirP);
  }
}

/* -------------------------------------------------------------------------- */
/* Raster cache                                                               */
/* -------------------------------------------------------------------------- */

const spriteCache = new Map();

function rasterize(kind, srcDir, pose, frame, teamColor, carry) {
  try {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const S = VECTOR_RASTER_SCALE;
    const canvas = document.createElement('canvas');
    canvas.width = VECTOR_CELL_W * S;
    canvas.height = VECTOR_CELL_H * S;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(S, S);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    drawFigure(ctx, kind, srcDir, pose, frame, teamColor, carry);
    return {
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
 */
export function getVectorUnitSprite(kind, srcDir8, pose, frame, teamColor, carryType = null) {
  const k = KIND_BY_TYPE[kind] ? kind : (vectorKindForTypeId(kind) || String(kind || 'villager'));
  const dirKey = DIR5[srcDir8] ? Number(srcDir8) : 3;
  const p = normalizeVectorPose(k, pose);
  const frames = framesForVectorPose(p);
  const f = ((Math.round(Number(frame) || 0) % frames) + frames) % frames;
  const carry = p === 'haul' ? normalizeVectorCarry(carryType) : (p === 'forage' ? 'food' : '');
  const colorKey = typeof teamColor === 'string' && teamColor ? teamColor.toLowerCase() : '#3b82f6';
  const key = `${k}|${dirKey}|${p}|${f}|${carry}|${colorKey}`;
  const hit = spriteCache.get(key);
  if (hit) {
    spriteCache.delete(key);
    spriteCache.set(key, hit);
    return hit;
  }
  const sprite = rasterize(k, dirKey, p, f, colorKey, carry || null);
  if (!sprite) return null;
  sprite.key = key;
  spriteCache.set(key, sprite);
  while (spriteCache.size > VECTOR_CACHE_MAX) {
    const oldest = spriteCache.keys().next().value;
    const evicted = spriteCache.get(oldest);
    spriteCache.delete(oldest);
    if (evicted && evicted.canvas) { evicted.canvas.width = 0; evicted.canvas.height = 0; }
  }
  return sprite;
}

export function vectorUnitCacheSize() { return spriteCache.size; }

export function clearVectorUnitCache() {
  for (const s of spriteCache.values()) {
    if (s && s.canvas) { s.canvas.width = 0; s.canvas.height = 0; }
  }
  spriteCache.clear();
}

/* -------------------------------------------------------------------------- */
/* Per-unit draw                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Draw a Stone Age vector unit at screen `(sx, sy)` (its feet anchor).
 * Returns true when the unit has a vector kind and was drawn (caller skips
 * the old model); false to fall through (non-Stone-Age kinds, dead, no DOM).
 */
export function drawVectorUnit(ctx, sx, sy, zoom, unit, factionColor, tick = 0, alpha = 1) {
  try {
    if (!ctx || !unit || !(zoom > 0)) return false;
    const kind = vectorKindForTypeId(unit.typeId);
    if (!kind) return false;
    const action = typeof unit.action === 'string' ? unit.action : 'idle';
    if (action === 'dead' || action === 'riding' || action === 'sleep') return false;
    const a = Number.isFinite(alpha) ? clamp(alpha, 0, 1) : 1;
    if (a <= 0.01) return true;
    const sel = vectorPoseForUnit(unit, tick);
    const sprite = getVectorUnitSprite(kind, sel.srcDir, sel.pose, sel.frame, factionColor, sel.carry);
    if (!sprite || !sprite.canvas) return false;
    const s = zoom * VECTOR_UNIT_SCALE;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(sel.mirror ? -s : s, s);
    ctx.globalAlpha *= a;
    ctx.drawImage(sprite.canvas, -VECTOR_PIVOT_X, -VECTOR_PIVOT_Y, VECTOR_CELL_W, VECTOR_CELL_H);
    ctx.restore();
    return true;
  } catch {
    return false;
  }
}

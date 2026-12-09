/**
 * Block signal post (T3b): a small mast with a lamp drawn on a signalled rail tile.
 * Drawn in screen space at the tile centre; supports 'green' | 'amber' | 'red' aspects
 * (and legacy boolean `red` for backward compatibility).
 *
 * OpenGFX wiring (SX4): when the OpenGFX pack is active, block/oneway/path signals blit the
 * base-pack electric light sprites 1275..1290 (light-generic.png, base-1005-rail-infra.pnml
 * `tmpl_signals(10, 50)`; per `rail_cmd.cpp DrawSingleSignal` the normal electric block sprite
 * is SPR_ORIGINAL_SIGNALS_BASE=1275). Frames are (direction pair, [red, green]):
 *   ne-sw 1275/1276, sw-ne 1277/1278, se-nw 1279/1280, nw-se 1281/1282,
 *   e-w 1283/1284, w-e 1285/1286, s-n 1287/1288, n-s 1289/1290.
 * Track tiles in TT are axis-aligned only, so only the four axis pairs are used.
 * Pre-signals (entry/exit/combo) live in extra sets 5088+ (extra-signals.pnml) which are not in
 * the base pack, so they stay procedural. When the pack is off they also stay procedural.
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../iso.js';
import { packActive, packState } from '../pack/state.js';
import { blitPack, blitPackFrom } from '../pack/draw.js';

/** Signal aspect lamp colours (green, amber, red). */
export const ASPECT_COLORS = Object.freeze({
  green: '#22c55e',
  amber: '#f59e0b',
  red: '#ef4444',
});

/**
 * Normalize a signal aspect argument ('green' | 'amber' | 'red' | boolean) to a canonical aspect string.
 * @param {'green'|'amber'|'red'|boolean} [aspect]
 * @returns {'green'|'amber'|'red'}
 */
export function normalizeSignalAspect(aspect) {
  if (aspect === 'red' || aspect === 'amber' || aspect === 'green') return aspect;
  return aspect ? 'red' : 'green';
}

/**
 * Resolve lamp fill colour for a signal aspect ('green' | 'amber' | 'red' | boolean).
 * @param {'green'|'amber'|'red'|boolean} [aspect]
 * @returns {string}
 */
export function aspectLampColor(aspect) {
  return ASPECT_COLORS[normalizeSignalAspect(aspect)];
}

/**
 * Data-driven signal sprite lookup (base OpenGFX electric light signals 1275..1290).
 * Each dir bit maps to {red, green} sprite ids for the axis pair used in TT.
 * dir: 0 (two-way block, axis-neutral) or 1=N, 2=E, 4=S, 8=W (TT DIRS bits).
 * Preserves prior axis mapping: E->e-w, W->w-e, N->n-s, S->s-n, default->e-w.
 */
export const SIGNAL_SPRITES = {
  0: { red: 1283, green: 1284 }, // two-way block (axis-neutral e-w)
  1: { red: 1289, green: 1290 }, // N: n-s
  2: { red: 1283, green: 1284 }, // E: e-w
  4: { red: 1287, green: 1288 }, // S: s-n
  8: { red: 1285, green: 1286 }, // W: w-e
};

/**
 * Resolve the base-pack sprite id for a block/oneway/path signal. PURE (unit-tested).
 * Data-driven via SIGNAL_SPRITES; unknown dirs fall back to the axis-neutral pair.
 * @param {number} dir TT DIRS bit (0,1,2,4,8)
 * @param {boolean} red true=reserved/red lamp, false=green/free
 * @returns {number} OpenGFX sprite id
 */
export function resolveSignalSprite(dir, red) {
  const pair = SIGNAL_SPRITES[dir] || SIGNAL_SPRITES[0];
  return red ? pair.red : pair.green;
}

/**
 * OpenGFX electric light signal sprite id for a (dir, red) pair. PURE (unit-tested).
 * Backward-compatible wrapper over resolveSignalSprite / SIGNAL_SPRITES.
 * dir: 0 (two-way block, no direction) or 1=N, 2=E, 4=S, 8=W (TT DIRS bits).
 * red=true reserved (red lamp), false green (free).
 */
export function signalSpriteId(dir, red) {
  return resolveSignalSprite(dir, red);
}

/**
 * Build the extra-pack sprite key for a pre-signal (entry/exit/combo). PURE (unit-tested).
 * Pre-signals live in EXTRA pack as `presignal_{type}.{frame}` (frames 0..15).
 * @param {'entry'|'exit'|'combo'} type
 * @param {number} dir TT DIRS bit
 * @param {boolean} red
 * @returns {string} sprite key
 */
export function presignalSpriteKey(type, dir, red) {
  return `presignal_${type}.${presignalFrame(dir, red)}`;
}

/**
 * Draw the OpenGFX signal sprite (blitPack, anchored at the tile top corner like every pack
 * sprite). Returns false when the pack is off, the sprite is missing, or the type is a
 * pre-signal (entry/exit/combo: extra set 5088+, not in the base pack).
 */
function drawSignalSprite(ctx, sx, sy, red = false, type = 'block', dir = 0) {
  if (type === 'entry' || type === 'exit' || type === 'combo') {
    // pre-signals live in the EXTRA pack (presignal_{entry,exit,combo}.0..15), not base. Frame = dir axis pair + red/green.
    if (!packActive() || !packState.extra) return false;
    return blitPackFrom(packState.extra, ctx, presignalSpriteKey(type, dir, red), sx, sy - HALF_H);
  }
  if (!packActive()) return false;
  return blitPack(ctx, String(resolveSignalSprite(dir, red)), sx, sy - HALF_H);
}

/** Frame index for presignal sprites (same direction-pair order as signalSpriteId, frames 0..15). PURE. */
export function presignalFrame(dir, red) {
  const c = red ? 0 : 1;
  // axis pairs only: E(2) e-w pair at 8, W(8) w-e at 10, N(1) n-s at 14, S(4) s-n at 12 (tmpl_signal order)
  switch (dir) {
    case 2: return 8 + c; // E: e-w (frames 8/9)
    case 8: return 10 + c; // W: w-e (10/11)
    case 1: return 14 + c; // N: n-s (14/15)
    case 4: return 12 + c; // S: s-n (12/13)
    default: return 8 + c; // two-way
  }
}

/**
 * @param {CanvasRenderingContext2D} ctx world-space context (tile transform active)
 * @param {number} sx tile centre x (iso)
 * @param {number} sy tile centre y (iso)
 * @param {'green'|'amber'|'red'|boolean} [aspect]
 * @param {string} [type]
 * @param {number} [dir]
 * @param {number} [side]
 */
export function drawSignalPost(ctx, sx, sy, aspect = 'green', type = 'block', dir = 0, side = 1) {
  const asp = normalizeSignalAspect(aspect);
  const isRed = asp === 'red';
  const lampColor = ASPECT_COLORS[asp];
  // post beside the track (side +1 = towards the viewer's right, the default; -1 = left), tall enough to read at default zoom
  const px = sx + 6 * side, base = sy + HALF_H * 0.3, top = base - 18;
  // OpenGFX path: blit the electric light sprite; keep distinguishing overlays (path two-lamp
  // head becomes the pair lamp, oneway gets its dir arrow) for parity with procedural.
  // A left-side post mirrors the sprite about the tile centre (the arrows stay put: they show the direction).
  if (side < 0) { ctx.save(); ctx.translate(2 * sx, 0); ctx.scale(-1, 1); }
  const spriteDrawn = drawSignalSprite(ctx, sx, sy, isRed, type, dir);
  if (side < 0) ctx.restore();
  if (spriteDrawn) {
    if (asp === 'amber') {
      ctx.fillStyle = '#111827';
      ctx.beginPath(); ctx.arc(px, top + 0.5, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = ASPECT_COLORS.amber;
      ctx.beginPath(); ctx.arc(px, top + 0.5, 2, 0, Math.PI * 2); ctx.fill();
    }
    if (type === 'path') drawDirArrow(ctx, sx, sy, dir, '#60a5fa');
    if (type === 'oneway') drawDirArrow(ctx, sx, sy, dir, '#f9fafb');
    return;
  }
  if (type === 'entry' || type === 'exit' || type === 'combo') {
    drawPreSignal(ctx, sx, sy, px, base, top, asp, type, dir);
    return;
  }
  if (type === 'path') {
    // path signal (T3c): tall post with two lamps reflecting live aspect
    drawSignalBase(ctx, px, base);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#111827'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(px, base); ctx.lineTo(px, top + 2); ctx.stroke();
    ctx.fillStyle = '#111827'; ctx.fillRect(px - 3.5, top - 6, 7, 13);
    drawSignalLamp(ctx, px, top - 2, 2.2, lampColor);
    drawSignalLamp(ctx, px, top + 3.5, 2.2, lampColor);
    drawDirArrow(ctx, sx, sy, dir, '#60a5fa');
    return;
  }
  if (type === 'oneway') {
    // one-way block (T3c): post with a white plate on the lamp head to tell it from the two-way mast
    drawSignalPost(ctx, sx, sy, asp, 'block', 0, side);
    ctx.fillStyle = '#f9fafb'; ctx.fillRect(px - 2.5, top - 2, 5, 2);
    drawDirArrow(ctx, sx, sy, dir, '#f9fafb');
    return;
  }
  drawSignalBase(ctx, px, base);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.moveTo(px, base); ctx.lineTo(px, top + 4); ctx.stroke();
  ctx.strokeStyle = '#d1d5db';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(px, base); ctx.lineTo(px, top + 4); ctx.stroke();
  // lamp head: dark plate with the lamp + halo + visor hood
  ctx.fillStyle = '#111827';
  ctx.fillRect(px - 3.5, top - 4, 7, 9);
  drawSignalLamp(ctx, px, top + 0.5, 2.6, lampColor);
}

/** Draw concrete base pad (4x2.2), directional mast shadow (-3, +1.5), and relay-box/ladder tick. */
function drawSignalBase(ctx, px, base) {
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(px, base + 0.5);
  ctx.lineTo(px - 3, base + 2.0);
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(px - 2.0, base - 0.6, 4.0, 2.2);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.6;
  ctx.strokeRect(px - 2.0, base - 0.6, 4.0, 2.2);

  // Relay-box / ladder tick at mast base
  ctx.fillStyle = '#64748b';
  ctx.fillRect(px + 1.8, base - 3.6, 2.4, 3.0);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.5;
  ctx.strokeRect(px + 1.8, base - 3.6, 2.4, 3.0);
}

/** Draw emissive glow halo (r=5.2, alpha=0.28), signal lens, and 1.5px dark hood/visor arc. */
function drawSignalLamp(ctx, x, y, r, color) {
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, 5.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, r + 0.6, Math.PI * 1.1, Math.PI * 1.9);
  ctx.stroke();
}

/** Screen-space unit vector of a dirBetween bit (iso: east = right-down, south = left-down). */
const DIR_SCREEN = { 1: [1, -1], 2: [1, 1], 4: [-1, 1], 8: [-1, -1] };

/** Edge midpoint offsets in iso screen space for rail connection bits (1=N, 2=E, 4=S, 8=W). */
const RAIL_EDGE = [
  { bit: 1, dx: HALF_W * 0.5, dy: -HALF_H * 0.5 },
  { bit: 2, dx: HALF_W * 0.5, dy: HALF_H * 0.5 },
  { bit: 4, dx: -HALF_W * 0.5, dy: HALF_H * 0.5 },
  { bit: 8, dx: -HALF_W * 0.5, dy: -HALF_H * 0.5 },
];

/**
 * Draw subtle reserved-track tinting on rails from live `state.resv` entries so players can see
 * active path reservations directly on the track. Render-only; never mutates simulation state.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} state
 * @param {any} heights
 * @param {{x0:number,x1:number,y0:number,y1:number}} [range]
 * @returns {number} number of reserved tiles drawn
 */
export function drawReservedTracks(ctx, state, heights, range) {
  const resv = state && state.resv;
  const map = state && state.map;
  if (!resv || !map || !map.tiles) return 0;
  const keys = Object.keys(resv);
  if (!keys.length) return 0;

  let liveIds = null;
  if (Array.isArray(state.vehicles)) {
    liveIds = new Set();
    for (let i = 0; i < state.vehicles.length; i++) liveIds.add(state.vehicles[i].id);
  }

  const W = map.width;
  const H = map.height;
  const x0 = range ? range.x0 : 0;
  const x1 = range ? range.x1 : W - 1;
  const y0 = range ? range.y0 : 0;
  const y1 = range ? range.y1 : H - 1;

  let drawn = 0;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = 4;
  for (let i = 0; i < keys.length; i++) {
    const k = Number(keys[i]);
    if (!Number.isInteger(k) || k < 0 || k >= map.tiles.length) continue;
    const owner = resv[keys[i]];
    if (owner === undefined || (liveIds && !liveIds.has(owner))) continue;
    const x = k % W;
    const y = (k - x) / W;
    if (x < x0 || x > x1 || y < y0 || y > y1 || y >= H) continue;
    const tile = map.tiles[k];
    if (!tile || !tile.rail) continue;

    const h = heights && typeof heights.centerH === 'function'
      ? heights.centerH(x, y)
      : (tile.height || 0);
    const sx = (x - y) * HALF_W;
    const sy = (x + y) * HALF_H - h * HEIGHT_STEP;

    // Subtle tile wash under the reserved rail segment
    ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
    ctx.beginPath();
    ctx.moveTo(sx, sy - HALF_H * 0.55);
    ctx.lineTo(sx + HALF_W * 0.55, sy);
    ctx.lineTo(sx, sy + HALF_H * 0.55);
    ctx.lineTo(sx - HALF_W * 0.55, sy);
    ctx.closePath();
    ctx.fill();

    // Tinted rail-aligned strokes along connected rail directions
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.38)';
    ctx.beginPath();
    let hasBits = false;
    for (let e = 0; e < RAIL_EDGE.length; e++) {
      const edge = RAIL_EDGE[e];
      if (tile.rail & edge.bit) {
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + edge.dx, sy + edge.dy);
        hasBits = true;
      }
    }
    if (hasBits) ctx.stroke();
    drawn++;
  }
  ctx.restore();
  return drawn;
}

/**
 * Side of the track a signal post stands on: +1 = right (TT's historic fixed side, the default), -1 = left.
 * setting: construction.train_signal_side ('right' | 'left' | 'driving'); 'driving' follows road_side.
 * @param {string} setting
 * @param {string} roadSide 'right' | 'left'
 */
export function signalPostSide(setting, roadSide) {
  if (setting === 'left') return -1;
  if (setting === 'driving') return roadSide === 'left' ? -1 : 1;
  return 1;
}

/** Signal post side for the current frame (set by the renderer from the settings, read by the signal layer). */
export const signalPostSideSign = { value: 1 };

/** Small triangle on the track beside the signal, pointing the way trains may pass (dir bit). */
function drawDirArrow(ctx, sx, sy, dir, color) {
  const v = DIR_SCREEN[dir];
  if (!v) return;
  const ux = v[0] * HALF_H * 0.5, uy = v[1] * HALF_H * 0.5;
  const cx = sx + ux * 0.9, cy = sy + uy * 0.9 + 1;
  const tx = cx + ux * 0.5, ty = cy + uy * 0.5;
  const px = -uy * 0.35, py = ux * 0.35;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(cx + px, cy + py);
  ctx.lineTo(cx - px, cy - py);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.7;
  ctx.stroke();
}

/** Pre-signal post (T3d): yellow lamp housing = entry, orange = exit, split yellow/orange = combo. */
function drawPreSignal(ctx, sx, sy, px, base, top, aspect, type, dir) {
  drawSignalBase(ctx, px, base);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#111827'; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.moveTo(px, base); ctx.lineTo(px, top + 4); ctx.stroke();
  // outer dark plate with coloured pre-signal housing stripes
  ctx.fillStyle = '#111827'; ctx.fillRect(px - 4, top - 5, 8, 11);
  const topColor = type === 'exit' ? '#f97316' : '#facc15';
  const botColor = type === 'entry' ? '#facc15' : '#f97316';
  ctx.fillStyle = topColor;
  ctx.fillRect(px - 3, top - 4, 6, 4);
  ctx.fillStyle = botColor;
  ctx.fillRect(px - 3, top + 1, 6, 4);
  // dark housing bezel behind the lamp for crisp contrast against yellow/orange stripes
  ctx.fillStyle = '#111827';
  ctx.beginPath(); ctx.arc(px, top + 0.5, 3, 0, Math.PI * 2); ctx.fill();
  // crisp 2px lamp in live aspect colour + glow halo + visor hood
  drawSignalLamp(ctx, px, top + 0.5, 2, aspectLampColor(aspect));
  drawDirArrow(ctx, sx, sy, dir, '#f9fafb');
}

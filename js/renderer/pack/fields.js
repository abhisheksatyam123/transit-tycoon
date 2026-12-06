/**
 * OpenGFX farm fields (T-IA). OpenTTD DrawClearLandFence + _clear_land_sprites_farmland (src/clear_cmd.cpp,
 * src/table/clear_land.h): a field tile is one flat farmland sprite (SPR_FARMLAND_BARE 4126, states 4145..4259 in
 * steps of 19, hay packs SPR_FARMLAND_HAYPACKS 4278) plus a hedge fence on each edge that borders a non-field tile.
 * Fence sprite base = SPR_HEDGE_FENCE 4102; flat-tile modifiers NE=0, NW=1, SW=0, SE=1 (_fence_mod_by_tileh_*).
 * Field state is a deterministic function of the tile position (no simulation state).
 */
import { blitPack } from './draw.js';
import { HALF_W, HALF_H } from '../iso.js';
import { groundSvgReady, hash01 } from '../svg/infrastructure/groundSvg.js';

const SPR_FARMLAND_BARE = 4126;
const SPR_FARMLAND_STATE_STEP = 19;
const SPR_FARMLAND_HAYPACKS = 4278;
const SPR_HEDGE_FENCE = 4102;

/** Farmland sprite for a field tile at (x, y): bare soil, one of the 7 growth states, or hay packs. */
function fieldGroundSprite(x, y) {
  const h = ((x * 73856093) ^ (y * 19349663)) >>> 0;
  const k = h % 16;
  if (k === 15) return SPR_FARMLAND_HAYPACKS;
  if (k >= 8) return SPR_FARMLAND_BARE + SPR_FARMLAND_STATE_STEP * (1 + (k % 7));
  return SPR_FARMLAND_BARE;
}

/**
 * Draw one farm field tile (ground + hedge fences on the edges facing non-field tiles).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x tile x
 * @param {number} y tile y
 * @param {number} sx tile centre screen x
 * @param {number} sy tile centre screen y
 * @param {(dx:number, dy:number)=>boolean} isField true when the tile at (x+dx, y+dy) is a field
 * @returns {boolean} false when the pack has no farmland sprite (caller draws procedurally)
 */
export function drawOgfxField(ctx, x, y, sx, sy, isField) {
  if (groundSvgReady()) return drawVectorField(ctx, x, y, sx, sy, isField);
  const topX = sx, topY = sy - HALF_H;
  if (!blitPack(ctx, fieldGroundSprite(x, y), topX, topY)) return false;
  // Diamond edges (tileToScreen: +x is down-right, +y down-left): NW faces (x-1,y), NE faces (x,y-1),
  // SW faces (x,y+1), SE faces (x+1,y). OpenTTD _fence_mod_by_tileh flat values: NW 1, NE 0, SW 0, SE 1.
  if (!isField(-1, 0)) blitPack(ctx, SPR_HEDGE_FENCE + 1, topX, topY);
  if (!isField(0, -1)) blitPack(ctx, SPR_HEDGE_FENCE, topX, topY);
  if (!isField(0, 1)) blitPack(ctx, SPR_HEDGE_FENCE, topX, topY);
  if (!isField(1, 0)) blitPack(ctx, SPR_HEDGE_FENCE + 1, topX, topY);
  return true;
}

/* ------------------------------------------------------- vector fields (T20) */

/**
 * Crop colours for the vector farm-field look: warm/olive base, a darker furrow band and a lighter
 * ridge highlight. Kept in the same muted agricultural range as the meadow palette so a field block
 * reads as worked land rather than a bright patchwork.
 */
const FIELD_CROPS = [
  { base: '#7fa347', row: '#698c34', ridge: '#9aba60' }, // young green crop
  { base: '#c9b357', row: '#ab943c', ridge: '#ddca74' }, // ripening grain
  { base: '#96784f', row: '#7a5e39', ridge: '#ab8b60' }, // tilled / bare soil
  { base: '#6e9545', row: '#587f34', ridge: '#8bb057' }, // leafy rows
];
const HEDGE_DARK = '#3f6128';
const HEDGE_LIGHT = '#6b913f';

/** Path of a (grown by k) tile diamond centred on sx,sy. */
function diamondPath(ctx, sx, sy, k = 1) {
  ctx.beginPath();
  ctx.moveTo(sx, sy - HALF_H * k);
  ctx.lineTo(sx + HALF_W * k, sy);
  ctx.lineTo(sx, sy + HALF_H * k);
  ctx.lineTo(sx - HALF_W * k, sy);
  ctx.closePath();
}

/**
 * Vector farm field: a warm crop-coloured diamond with banded furrows (rows run along the tile's +x or
 * +y edge, like real crop rows on the isometric grid) and a clipped hedge along every edge that
 * borders a non-field tile. The crop and row direction come from a coarse 3x3 patch hash, so adjacent
 * field tiles of the same patch line up instead of forming a per-tile checkerboard.
 */
function drawVectorField(ctx, x, y, sx, sy, isField) {
  const px = Math.floor(x / 3), py = Math.floor(y / 3);
  const ph = hash01(px, py, 201);
  const crop = FIELD_CROPS[Math.min(FIELD_CROPS.length - 1, (ph * FIELD_CROPS.length) | 0)];
  const alongX = ph < 0.5;
  const slope = alongX ? 0.5 : -0.5;
  const spacing = 5.6;
  const phase = hash01(px, py, 211) * spacing;

  diamondPath(ctx, sx, sy);
  ctx.fillStyle = crop.base;
  ctx.fill();

  ctx.save();
  diamondPath(ctx, sx, sy);
  ctx.clip();
  // furrow bands (thick, darker) and the ridge highlight between them (thin, lighter)
  const span = HALF_H + HALF_W * 0.5 + spacing;
  ctx.lineWidth = 4.0;
  ctx.strokeStyle = crop.row;
  ctx.beginPath();
  for (let o = -span + phase; o <= span; o += spacing) {
    ctx.moveTo(sx - HALF_W * 2, sy + slope * (-HALF_W * 2) + o);
    ctx.lineTo(sx + HALF_W * 2, sy + slope * (HALF_W * 2) + o);
  }
  ctx.stroke();
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = crop.ridge;
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  for (let o = -span + spacing / 2 + phase; o <= span; o += spacing) {
    ctx.moveTo(sx - HALF_W * 2, sy + slope * (-HALF_W * 2) + o);
    ctx.lineTo(sx + HALF_W * 2, sy + slope * (HALF_W * 2) + o);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();

  // hedge on edges facing a non-field tile (only that field tile draws it, so no double lines)
  const k = 0.935, hw = HALF_W * k, hh = HALF_H * k;
  const N = [sx, sy - hh], E = [sx + hw, sy], S = [sx, sy + hh], W = [sx - hw, sy];
  const edge = (on, a, b) => {
    if (!on) return false;
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    return true;
  };
  const near = isField || (() => true);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  let any = false;
  any = edge(!near(0, -1), N, E) || any; // NE edge (tile north)
  any = edge(!near(1, 0), E, S) || any;  // SE edge (tile east)
  any = edge(!near(0, 1), S, W) || any;  // SW edge (tile south)
  any = edge(!near(-1, 0), W, N) || any; // NW edge (tile west)
  if (any) {
    ctx.strokeStyle = HEDGE_DARK;
    ctx.lineWidth = 3.6;
    ctx.stroke();
    ctx.strokeStyle = HEDGE_LIGHT;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = 0.9;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  return true;
}

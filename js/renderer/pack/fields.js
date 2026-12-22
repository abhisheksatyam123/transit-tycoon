/**
 * OpenGFX farm fields (T-IA) and Wave 36 vector farm fields.
 * OpenTTD DrawClearLandFence + _clear_land_sprites_farmland (src/clear_cmd.cpp,
 * src/table/clear_land.h): a field tile is one flat farmland sprite (SPR_FARMLAND_BARE 4126, states 4145..4259 in
 * steps of 19, hay packs SPR_FARMLAND_HAYPACKS 4278) plus a hedge fence on each edge that borders a non-field tile.
 * Fence sprite base = SPR_HEDGE_FENCE 4102; flat-tile modifiers NE=0, NW=1, SW=0, SE=1 (_fence_mod_by_tileh_*).
 * Field state is a deterministic function of the tile position (no simulation state).
 */
import { blitPack } from './draw.js';
import { HALF_W, HALF_H } from '../core/iso.js';
import {
  groundArtReady,
  hash01,
  getSeason,
  getWinterBlend,
  normalizeWinterBlend,
} from '../canvasArt/infrastructure/groundArt.js';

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
 * Draw one farm field tile (ground + borders on the edges facing non-field tiles).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x tile x
 * @param {number} y tile y
 * @param {number} sx tile centre screen x
 * @param {number} sy tile centre screen y
 * @param {(dx:number, dy:number)=>boolean} isField true when the tile at (x+dx, y+dy) is a field
 * @returns {boolean} false when the pack has no farmland sprite (caller draws procedurally)
 */
export function drawOgfxField(ctx, x, y, sx, sy, isField, isRoad = null) {
  if (groundArtReady()) return drawVectorField(ctx, x, y, sx, sy, isField, isRoad);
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

/* ------------------------------------------------------- vector fields (T20 / Wave 36) */

/**
 * 6 seasonal agricultural plot palettes: plowed loam, sprouted wheat, ripening golden grain,
 * flowering rapeseed, leafy row crops, and harvested stubble (with miniature round hay bales
 * in late summer/autumn). Kept harmonised with the meadow palette.
 */
export const FIELD_CROPS = [
  { id: 'plowed_loam', base: '#8b6e49', row: '#6e5333', ridge: '#a4865d', hayBales: false },
  { id: 'sprouted_wheat', base: '#7ea546', row: '#658a32', ridge: '#9bc060', hayBales: false },
  { id: 'ripening_grain', base: '#cca94d', row: '#ab8934', ridge: '#e2c56e', hayBales: false },
  { id: 'flowering_rapeseed', base: '#d8be3c', row: '#b89e26', ridge: '#eee066', hayBales: false },
  { id: 'leafy_rows', base: '#5d8b3e', row: '#48722d', ridge: '#78a855', hayBales: false },
  { id: 'harvested_stubble', base: '#bfa86a', row: '#9e884e', ridge: '#d8c58a', hayBales: true },
];

/** 3 deterministic per-patch border styles for non-field edges. */
export const FIELD_BORDER_STYLES = ['hedgerow', 'stone_wall', 'timber_fence'];

const HEDGE_DARK = '#3f6128';
const HEDGE_LIGHT = '#6b913f';
const HEDGE_AUTUMN = '#8d7a36';
const FROST_EARTH = '#b2bec8';
const FROST_SNOW = '#dce6f0';

function parseHex(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(hexA, hexB, t) {
  const a = parseHex(hexA);
  const b = parseHex(hexB);
  const r = Math.round(a[0] + (b[0] - a[0]) * t);
  const g = Math.round(a[1] + (b[1] - a[1]) * t);
  const bl = Math.round(a[2] + (b[2] - a[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

/** Resolve deterministic crop & border metadata for a field tile at (x, y). */
export function fieldPatchMeta(x, y) {
  const px = Math.floor(x / 3);
  const py = Math.floor(y / 3);
  const ph = hash01(px, py, 201);
  const cropIdx = Math.min(FIELD_CROPS.length - 1, Math.floor(ph * FIELD_CROPS.length));
  const borderIdx = Math.min(FIELD_BORDER_STYLES.length - 1, Math.floor(hash01(px, py, 217) * FIELD_BORDER_STYLES.length));
  return {
    px,
    py,
    ph,
    crop: FIELD_CROPS[cropIdx],
    borderStyle: FIELD_BORDER_STYLES[borderIdx],
    alongX: hash01(px, py, 205) < 0.5,
  };
}

/** Path of a (grown by k) tile diamond centred on sx,sy. */
function diamondPath(ctx, sx, sy, k = 1) {
  ctx.beginPath();
  ctx.moveTo(sx, sy - HALF_H * k);
  ctx.lineTo(sx + HALF_W * k, sy);
  ctx.lineTo(sx, sy + HALF_H * k);
  ctx.lineTo(sx - HALF_W * k, sy);
  ctx.closePath();
}

/** Draw miniature round hay bales on harvested stubble plots in late summer / autumn. */
function drawHayBales(ctx, x, y, sx, sy) {
  if (hash01(x, y, 229) >= 0.68) return;
  const hasEllipse = typeof ctx.ellipse === 'function';
  const count = hash01(x, y, 233) < 0.45 ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const ox = (hash01(x, y, 241 + i) - 0.5) * 18;
    const oy = (hash01(x, y, 251 + i) - 0.5) * 7.5;
    const bx = sx + ox;
    const by = sy + oy;

    // Ground shadow
    ctx.fillStyle = 'rgba(36, 28, 16, 0.24)';
    ctx.beginPath();
    if (hasEllipse) ctx.ellipse(bx + 1.0, by + 1.2, 3.3, 1.5, 0, 0, Math.PI * 2);
    else ctx.arc(bx + 1.0, by + 1.2, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Bale cylinder body
    ctx.fillStyle = '#d4b45c';
    ctx.beginPath();
    if (hasEllipse) ctx.ellipse(bx, by - 0.8, 3.0, 1.9, -0.18, 0, Math.PI * 2);
    else ctx.arc(bx, by - 0.8, 2.3, 0, Math.PI * 2);
    ctx.fill();

    // Straw wrap band
    ctx.strokeStyle = '#9c7c32';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(bx - 1.4, by - 2.2);
    ctx.lineTo(bx + 1.2, by + 0.6);
    ctx.stroke();

    // Sunlit spiral end face
    ctx.fillStyle = '#ead282';
    ctx.beginPath();
    if (hasEllipse) ctx.ellipse(bx - 1.5, by - 0.9, 1.2, 1.45, 0, 0, Math.PI * 2);
    else ctx.arc(bx - 1.5, by - 0.9, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Draw one sculpted hedgerow, dry-stone wall, or timber post-and-rail border along an edge. */
function drawBorderEdge(ctx, a, b, style, x, y, edgeIdx, season, wb) {
  const hasEllipse = typeof ctx.ellipse === 'function';
  const snowy = wb >= 0.45;
  if (style === 'stone_wall') {
    // Dry-stone wall: dark mortar base + segmented fieldstone blocks
    ctx.strokeStyle = '#54504a';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();

    for (let k = 0; k < 5; k++) {
      const t = (k + 0.5) / 5;
      const px = a[0] + (b[0] - a[0]) * t;
      const py = a[1] + (b[1] - a[1]) * t;
      ctx.fillStyle = k % 2 === 0 ? '#928c80' : '#aba496';
      ctx.beginPath();
      if (hasEllipse) ctx.ellipse(px, py - 0.5, 2.2, 1.15, 0, 0, Math.PI * 2);
      else ctx.arc(px, py - 0.5, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (snowy) {
      ctx.strokeStyle = 'rgba(232, 242, 250, 0.75)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1] - 1.2);
      ctx.lineTo(b[0], b[1] - 1.2);
      ctx.stroke();
    }
    return;
  }

  if (style === 'timber_fence') {
    // Timber post-and-rail fence: lower & upper rails + vertical posts
    ctx.strokeStyle = '#7c5c3b';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1] - 0.8);
    ctx.lineTo(b[0], b[1] - 0.8);
    ctx.stroke();

    ctx.strokeStyle = snowy ? '#c4cdd6' : '#9a7852';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1] - 2.3);
    ctx.lineTo(b[0], b[1] - 2.3);
    ctx.stroke();

    ctx.strokeStyle = '#5a4028';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      const px = a[0] + (b[0] - a[0]) * t;
      const py = a[1] + (b[1] - a[1]) * t;
      ctx.moveTo(px, py + 0.5);
      ctx.lineTo(px, py - 3.2);
    }
    ctx.stroke();
    return;
  }

  // Default: sculpted shrub hedgerow
  const topCol = snowy ? '#cbd8e2' : season === 'autumn' ? HEDGE_AUTUMN : HEDGE_LIGHT;
  ctx.strokeStyle = HEDGE_DARK;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();

  // Scalloped shrub puffs along the hedge
  for (let k = 0; k < 4; k++) {
    const t = 0.14 + k * 0.24 + (hash01(x, y, 281 + edgeIdx * 7 + k) - 0.5) * 0.06;
    const px = a[0] + (b[0] - a[0]) * t;
    const py = a[1] + (b[1] - a[1]) * t;
    const r = 1.9 + hash01(x, y, 291 + edgeIdx * 5 + k) * 0.9;
    ctx.fillStyle = HEDGE_DARK;
    ctx.beginPath();
    if (hasEllipse) ctx.ellipse(px, py - 0.6, r, r * 0.72, 0, 0, Math.PI * 2);
    else ctx.arc(px, py - 0.6, r * 0.85, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = topCol;
    ctx.beginPath();
    if (hasEllipse) ctx.ellipse(px + 0.3, py - 1.2, r * 0.68, r * 0.48, 0, 0, Math.PI * 2);
    else ctx.arc(px + 0.3, py - 1.2, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Draw a miniature corner sapling where two hedgerow edges meet. */
function drawCornerSapling(ctx, pt, season, wb) {
  const snowy = wb >= 0.45;
  const crown = snowy ? '#d8e4ee' : season === 'autumn' ? '#c28032' : season === 'spring' ? '#82be4a' : '#589438';
  ctx.strokeStyle = '#5a3f26';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(pt[0], pt[1]);
  ctx.lineTo(pt[0], pt[1] - 4.2);
  ctx.stroke();

  ctx.fillStyle = '#365522';
  ctx.beginPath();
  ctx.arc(pt[0], pt[1] - 5.4, 2.7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = crown;
  ctx.beginPath();
  ctx.arc(pt[0] + 0.4, pt[1] - 6.0, 2.1, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Vector farm field: 6 seasonal crop types with banded furrows, late-summer/autumn hay bales on
 * harvested stubble, winter frost/snow blending, and 3 deterministic per-patch border styles
 * (sculpted hedgerow with corner sapling, dry-stone wall, timber post-and-rail fence).
 */

/** Draw a timber farm-gate gap: dirt track apron + 2 gateposts + ajar timber gate bar. */
function drawFarmGate(ctx, a, b, sx, sy, wb) {
  const hasClose = typeof ctx.closePath === 'function';
  const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const g0 = lerp(a, b, 0.34);
  const g1 = lerp(a, b, 0.66);
  const mid = lerp(a, b, 0.50);
  // Inward direction toward tile centre
  const inX = (sx - mid[0]) * 0.34;
  const inY = (sy - mid[1]) * 0.34;

  // Dirt track apron leading into field
  ctx.fillStyle = wb >= 0.45 ? 'rgba(156, 150, 142, 0.58)' : 'rgba(148, 122, 84, 0.62)';
  ctx.beginPath();
  ctx.moveTo(g0[0], g0[1]);
  ctx.lineTo(g1[0], g1[1]);
  ctx.lineTo(g1[0] + inX, g1[1] + inY);
  ctx.lineTo(g0[0] + inX, g0[1] + inY);
  if (hasClose) ctx.closePath();
  ctx.fill();

  // Wheel-rut track hint
  ctx.strokeStyle = 'rgba(104, 84, 56, 0.48)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  const r0 = lerp(g0, g1, 0.28);
  const r1 = lerp(g0, g1, 0.72);
  ctx.moveTo(r0[0], r0[1]);
  ctx.lineTo(r0[0] + inX * 0.9, r0[1] + inY * 0.9);
  ctx.moveTo(r1[0], r1[1]);
  ctx.lineTo(r1[0] + inX * 0.9, r1[1] + inY * 0.9);
  ctx.stroke();

  // 2 timber gateposts flanking the gap
  ctx.strokeStyle = '#5a4028';
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.moveTo(g0[0], g0[1] + 0.6);
  ctx.lineTo(g0[0], g0[1] - 4.2);
  ctx.moveTo(g1[0], g1[1] + 0.6);
  ctx.lineTo(g1[0], g1[1] - 4.2);
  ctx.stroke();

  // Slightly ajar horizontal gate rail swung inward from g0
  ctx.strokeStyle = '#8b6a46';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(g0[0], g0[1] - 2.6);
  ctx.lineTo(g0[0] + (g1[0] - g0[0]) * 0.68 + inX * 0.35, g0[1] - 2.4 + (g1[1] - g0[1]) * 0.68 + inY * 0.35);
  ctx.stroke();
}

/** Draw a rare pastoral micro-prop (~14% deterministic hash): wooden trough or scarecrow silhouette. */
function drawPastoralProp(ctx, x, y, sx, sy, wb) {
  if (wb >= 0.85) return;
  if (hash01(x, y, 277) >= 0.14) return;
  const hasEllipse = typeof ctx.ellipse === 'function';
  const hasClose = typeof ctx.closePath === 'function';
  const px = sx + (hash01(x, y, 281) - 0.5) * 14;
  const py = sy + (hash01(x, y, 285) - 0.5) * 6;

  if (hash01(x, y, 283) < 0.55) {
    // Wooden watering trough
    ctx.fillStyle = 'rgba(28, 24, 16, 0.22)';
    ctx.beginPath();
    if (hasEllipse) ctx.ellipse(px + 0.9, py + 1.0, 4.4, 1.7, 0, 0, Math.PI * 2);
    else ctx.arc(px + 0.9, py + 1.0, 2.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#6e4e2e';
    ctx.beginPath();
    ctx.moveTo(px - 3.6, py - 0.4);
    ctx.lineTo(px + 3.6, py - 1.6);
    ctx.lineTo(px + 3.6, py + 0.6);
    ctx.lineTo(px - 3.6, py + 1.6);
    if (hasClose) ctx.closePath();
    ctx.fill();

    // Trough rim + water glint
    ctx.strokeStyle = '#8b6944';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(px - 3.6, py - 0.4);
    ctx.lineTo(px + 3.6, py - 1.6);
    ctx.stroke();

    ctx.strokeStyle = '#5c92b0';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(px - 2.4, py - 0.3);
    ctx.lineTo(px + 2.2, py - 1.0);
    ctx.stroke();
  } else {
    // Scarecrow silhouette (post, crossbeam, straw tunic & hat)
    ctx.fillStyle = 'rgba(28, 24, 16, 0.22)';
    ctx.beginPath();
    if (hasEllipse) ctx.ellipse(px + 1.8, py + 0.9, 2.8, 1.1, 0, 0, Math.PI * 2);
    else ctx.arc(px + 1.8, py + 0.9, 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#5c4228';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(px, py + 0.4);
    ctx.lineTo(px, py - 7.6);
    ctx.moveTo(px - 3.4, py - 5.2);
    ctx.lineTo(px + 3.4, py - 5.2);
    ctx.stroke();

    // Straw coat & hat
    ctx.fillStyle = '#c8a24a';
    ctx.beginPath();
    ctx.moveTo(px - 1.6, py - 5.4);
    ctx.lineTo(px + 1.6, py - 5.4);
    ctx.lineTo(px + 2.1, py - 2.6);
    ctx.lineTo(px - 2.1, py - 2.6);
    if (hasClose) ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#7c5630';
    ctx.beginPath();
    ctx.arc(px, py - 7.4, 1.35, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawVectorField(ctx, x, y, sx, sy, isField, isRoad = null) {
  const { px, py, crop, borderStyle, alongX } = fieldPatchMeta(x, y);
  const season = getSeason();
  const wb = normalizeWinterBlend(getWinterBlend());

  let baseCol = crop.base;
  let rowCol = crop.row;
  let ridgeCol = crop.ridge;
  if (wb >= 0.45) {
    const frostT = wb >= 0.85 ? 0.72 : 0.46;
    const frostTarget = wb >= 0.85 ? FROST_SNOW : FROST_EARTH;
    baseCol = mixHex(baseCol, frostTarget, frostT);
    rowCol = mixHex(rowCol, FROST_EARTH, frostT * 0.9);
    ridgeCol = mixHex(ridgeCol, FROST_SNOW, frostT);
  }

  const slope = alongX ? 0.5 : -0.5;
  const spacing = 5.6;
  const phase = hash01(px, py, 211) * spacing;

  diamondPath(ctx, sx, sy);
  ctx.fillStyle = baseCol;
  ctx.fill();

  ctx.save();
  diamondPath(ctx, sx, sy);
  ctx.clip();
  // furrow bands (thick, darker) and the ridge highlight between them (thin, lighter)
  const span = HALF_H + HALF_W * 0.5 + spacing;
  ctx.lineWidth = 4.0;
  ctx.strokeStyle = rowCol;
  ctx.beginPath();
  for (let o = -span + phase; o <= span; o += spacing) {
    ctx.moveTo(sx - HALF_W * 2, sy + slope * (-HALF_W * 2) + o);
    ctx.lineTo(sx + HALF_W * 2, sy + slope * (HALF_W * 2) + o);
  }
  ctx.stroke();
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = ridgeCol;
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  for (let o = -span + spacing / 2 + phase; o <= span; o += spacing) {
    ctx.moveTo(sx - HALF_W * 2, sy + slope * (-HALF_W * 2) + o);
    ctx.lineTo(sx + HALF_W * 2, sy + slope * (HALF_W * 2) + o);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();

  // Borders on edges facing a non-field tile
  const k = 0.935, hw = HALF_W * k, hh = HALF_H * k;
  const N = [sx, sy - hh], E = [sx + hw, sy], S = [sx, sy + hh], W = [sx - hw, sy];
  const near = isField || (() => true);
  const roadNear = typeof isRoad === 'function'
    ? isRoad
    : (isField && typeof isField.isRoad === 'function' ? isField.isRoad : null);
  const ne = !near(0, -1); // NE edge (tile north)
  const se = !near(1, 0);  // SE edge (tile east)
  const sw = !near(0, 1);  // SW edge (tile south)
  const nw = !near(-1, 0); // NW edge (tile west)

  // Narrow headland furrow borders inset inside field perimeters
  if (ne || se || sw || nw) {
    const hk = 0.855, hhw = HALF_W * hk, hhh = HALF_H * hk;
    const hN = [sx, sy - hhh], hE = [sx + hhw, sy], hS = [sx, sy + hhh], hW = [sx - hhw, sy];
    ctx.save();
    diamondPath(ctx, sx, sy);
    ctx.clip();
    ctx.lineCap = 'round';
    ctx.strokeStyle = rowCol;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    if (ne) { ctx.moveTo(hN[0], hN[1]); ctx.lineTo(hE[0], hE[1]); }
    if (se) { ctx.moveTo(hE[0], hE[1]); ctx.lineTo(hS[0], hS[1]); }
    if (sw) { ctx.moveTo(hS[0], hS[1]); ctx.lineTo(hW[0], hW[1]); }
    if (nw) { ctx.moveTo(hW[0], hW[1]); ctx.lineTo(hN[0], hN[1]); }
    ctx.stroke();

    ctx.strokeStyle = ridgeCol;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 0.8;
    const ik = 0.825, ihw = HALF_W * ik, ihh = HALF_H * ik;
    const iN = [sx, sy - ihh], iE = [sx + ihw, sy], iS = [sx, sy + ihh], iW = [sx - ihw, sy];
    ctx.beginPath();
    if (ne) { ctx.moveTo(iN[0], iN[1]); ctx.lineTo(iE[0], iE[1]); }
    if (se) { ctx.moveTo(iE[0], iE[1]); ctx.lineTo(iS[0], iS[1]); }
    if (sw) { ctx.moveTo(iS[0], iS[1]); ctx.lineTo(iW[0], iW[1]); }
    if (nw) { ctx.moveTo(iW[0], iW[1]); ctx.lineTo(iN[0], iN[1]); }
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // Miniature round hay bales on harvested stubble in late summer / autumn
  if (crop.hayBales && wb < 0.45 && (season === 'summer' || season === 'autumn')) {
    drawHayBales(ctx, x, y, sx, sy);
  }
  // Rare (~14%) pastoral wooden trough or scarecrow silhouette
  drawPastoralProp(ctx, x, y, sx, sy, wb);

  const lerpPt = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const drawEdgeOrGate = (a, b, edgeIdx, dx, dy) => {
    if (roadNear && roadNear(dx, dy)) {
      drawBorderEdge(ctx, a, lerpPt(a, b, 0.34), borderStyle, x, y, edgeIdx, season, wb);
      drawBorderEdge(ctx, lerpPt(a, b, 0.66), b, borderStyle, x, y, edgeIdx, season, wb);
      drawFarmGate(ctx, a, b, sx, sy, wb);
      return;
    }
    drawBorderEdge(ctx, a, b, borderStyle, x, y, edgeIdx, season, wb);
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (ne) drawEdgeOrGate(N, E, 0, 0, -1);
  if (se) drawEdgeOrGate(E, S, 1, 1, 0);
  if (sw) drawEdgeOrGate(S, W, 2, 0, 1);
  if (nw) drawEdgeOrGate(W, N, 3, -1, 0);

  // Corner sapling where two hedgerow borders meet
  if (borderStyle === 'hedgerow') {
    if (nw && ne) drawCornerSapling(ctx, N, season, wb);
    if (ne && se) drawCornerSapling(ctx, E, season, wb);
    if (se && sw) drawCornerSapling(ctx, S, season, wb);
    if (sw && nw) drawCornerSapling(ctx, W, season, wb);
  }
  return true;
}

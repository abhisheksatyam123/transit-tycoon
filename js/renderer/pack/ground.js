/**
 * OpenGFX ground sprites for OpenTTD-style tiles (no warping).
 * Ported from OpenTTD src/clear_land.h + landscape.cpp (GPL-2.0): flat base sprite per ground type,
 * slope sprite = base + SlopeToSpriteOffset. Our slope bits are OpenTTD's (W=1,S=2,E=4,N=8).
 */
import { blitPack } from './draw.js';
import { HALF_W, HALF_H, TILE_W, TILE_H, HEIGHT_STEP as S } from '../core/iso.js';
import { slopeBits } from './slope.js';
import { packState } from './state.js';
import { drawSloped } from '../terrain/slope.js';
import { makeSprite } from '../sprites/canvas.js';

/**
 * Ground base per terrain kind (clear_land.h). Temperate only: grass uses the full-grass base
 * (SPR_FLAT_GRASS_TILE 3981) for nearly all tiles and rough land (SPR_FLAT_ROUGH_LAND 4000) for a
 * deterministic ~3%. Rock uses SPR_FLAT_ROCKY_LAND_1 (4023). Snow/desert have no temperate sprite
 * and fall back to rough land.
 */
const ROUGH_BASE = 4000;
const GRASS_BASE = 3981;
const ROCK_BASE = 4023;

/**
 * Flat base sprite id for a tile's ground (slope sprite = base + SlopeToSpriteOffset, bits
 * W=1,S=2,E=4,N=8 relative to the minimum corner; landscape.cpp).
 * @param {string} kind terrain kind
 * @param {number} hash tile hash (deterministic)
 * @returns {number} sprite id, or -1 for a kind the pack has no ground for
 */
function groundBaseId(kind, hash) {
  switch (kind) {
    case 'grass': case 'forest': return (hash % 33) === 0 ? ROUGH_BASE : GRASS_BASE;
    case 'rock': return ROCK_BASE;
    case 'water': return 4061; // SPR_FLAT_WATER_TILE (water corners are all at sea level, so flat)
    case 'desert': case 'snow': return ROUGH_BASE;
    default: return -1;
  }
}

/* ---- slope shading normalisation + two-level-step fallback ---- */
/**
 * OpenGFX ships one pre-shaded sprite per slope direction: the baked sun shading makes a
 * north-west face much lighter and a south-east face much darker than the flat tile. In OpenTTD
 * those tiles are short terraces, so the shading reads as relief; over this game's smooth fBm
 * heightfield whole regions are sloped, and the baked shading turns the meadow into a hard
 * light/dark checkerboard of tile diamonds. Sloped ground is therefore drawn from a copy of the
 * slope sprite whose mean colour is matched (almost) to the flat base tile (its internal texture
 * contrast is kept), so the terrain reads as one continuous ground: only the slope silhouette and
 * a faint directional tint vary.
 */
/** @type {object|null} pack the caches below were built for (pack reload invalidates them) */
let cachedPack = null;
/** @type {Map<number, number[]|null>} sprite id -> mean [r,g,b] of its opaque pixels */
let means = new Map();
/**
 * Share of the baked slope shading kept after normalisation: 0 = none (flattest, no relief cue),
 * 1 = the raw OpenGFX shading (hard bands). A small share keeps a hint of the slope direction
 * without the tile-by-tile light/dark patchwork.
 */
const SLOPE_SHADE_KEEP = 0.25;
/** @type {Map<number, {canvas:HTMLCanvasElement, xo:number, yo:number}|null>} slope sprite id -> normalised copy */
let normSlopes = new Map();
/** @type {Map<number, any|null>} base id -> centre-anchored flat-tile sprite (2-level-step fallback) */
let flatTops = new Map();

/** Reset per-pack caches (also handles a reloaded pack with the same shape). */
function syncPackCaches(pack) {
  if (cachedPack === pack) return;
  cachedPack = pack;
  means = new Map();
  normSlopes = new Map();
  flatTops = new Map();
}

/**
 * Mean RGB over the opaque pixels of a pack sprite (null when missing).
 * @param {object} pack
 * @param {number} id
 * @returns {number[]|null}
 */
function spriteMean(pack, id) {
  if (means.has(id)) return means.get(id);
  const s = pack.sprites[id];
  if (!s) { means.set(id, null); return null; }
  const [ai, x0, y0, w0, h0] = s;
  const cv = document.createElement('canvas');
  cv.width = w0; cv.height = h0;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(pack.atlases[ai], x0, y0, w0, h0, 0, 0, w0, h0);
  const d = g.getImageData(0, 0, w0, h0).data;
  let r = 0, gr = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; n++; }
  const m = n ? [r / n, gr / n, b / n] : null;
  means.set(id, m);
  return m;
}

/**
 * Copy of slope sprite `id` scaled most of the way toward the flat base sprite `base`'s mean
 * colour (SLOPE_SHADE_KEEP leaves a hint of the directional shading).
 * @returns {{canvas:HTMLCanvasElement, xo:number, yo:number}|null}
 */
function normalizedSlope(pack, id, base) {
  const hit = normSlopes.get(id);
  if (hit !== undefined) return hit;
  const s = pack.sprites[id];
  const target = spriteMean(pack, base);
  const src = spriteMean(pack, id);
  if (!s || !target || !src) { normSlopes.set(id, null); return null; }
  const [ai, x0, y0, w0, h0, xo, yo] = s;
  const cv = document.createElement('canvas');
  cv.width = w0; cv.height = h0;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(pack.atlases[ai], x0, y0, w0, h0, 0, 0, w0, h0);
  const img = g.getImageData(0, 0, w0, h0);
  const d = img.data;
  // mean of R+G+B is a cheap brightness proxy; keep only SLOPE_SHADE_KEEP of the difference
  const full = (target[0] + target[1] + target[2]) / (src[0] + src[1] + src[2]);
  const k = 1 + (full - 1) * SLOPE_SHADE_KEEP;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    d[i] = Math.min(255, Math.round(d[i] * k));
    d[i + 1] = Math.min(255, Math.round(d[i + 1] * k));
    d[i + 2] = Math.min(255, Math.round(d[i + 2] * k));
  }
  g.putImageData(img, 0, 0);
  const rec = { canvas: cv, xo: xo | 0, yo: yo | 0 };
  normSlopes.set(id, rec);
  return rec;
}

/**
 * Centre-anchored sprite of the flat base tile, used to draw a tile whose corners are two or more
 * levels apart (OpenGFX has no such slope sprite). The planes come from drawSloped, so the ground
 * keeps the pack's texture instead of the much brighter procedural fallback, which used to show up
 * as stray pale / white tile diamonds in the middle of the meadow.
 * @param {number} base
 */
function flatTileSprite(base) {
  if (flatTops.has(base)) return flatTops.get(base);
  const pack = packState.pack;
  if (!pack || !pack.sprites[base]) { flatTops.set(base, null); return null; }
  const spr = makeSprite(TILE_W, TILE_H, HALF_W, HALF_H, (ctx) => {
    ctx.imageSmoothingEnabled = false;
    blitPack(ctx, base, 0, -HALF_H);
  });
  flatTops.set(base, spr);
  return spr;
}

/**
 * Draw OpenGFX ground for a tile. Anchor = tile top corner at the MIN corner height
 * (OpenTTD draws at TileHeight = min), so the flat base sprite sits on the lowest corner.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} kind
 * @param {number} hash
 * @param {number} sx flat tile centre x
 * @param {number} sy flat tile centre y (height 0)
 * @param {number[]} c corner heights
 * @returns {boolean} false if the pack lacks this ground (caller falls back)
 */
export function drawOgfxGround(ctx, kind, hash, sx, sy, c) {
  const pack = packState.pack;
  if (!pack) return false;
  syncPackCaches(pack);
  const base = groundBaseId(kind, hash);
  if (base < 0) return false;
  const min = Math.min(c[0], c[1], c[2], c[3]);
  const bits = slopeBits(c);
  const id = base + bits;
  if (!pack.sprites[id]) {
    // missing slope sprite: draw the flat base on the true planes (no bright procedural patch)
    const spr = flatTileSprite(base);
    if (!spr) return false;
    drawSloped(ctx, spr, sx, sy, c);
    return true;
  }
  if (Math.max(c[0], c[1], c[2], c[3]) - min > 1) {
    // OpenGFX has slope sprites only for corners one level apart; two-level spreads are drawn on
    // the real planes with the flat tile texture so the ground tone stays continuous.
    const spr = flatTileSprite(base);
    if (!spr) return false;
    drawSloped(ctx, spr, sx, sy, c);
    return true;
  }
  if (bits) {
    const n = normalizedSlope(pack, id, base);
    if (n) {
      const prev = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(n.canvas, sx + n.xo, sy - HALF_H - S * min + n.yo);
      ctx.imageSmoothingEnabled = prev;
      return true;
    }
  }
  blitPack(ctx, id, sx, sy - HALF_H - S * min);
  return true;
}

/* ---- compatibility exports used by pack/transport.js (flat tops via packTop) ---- */
const tops = new Map();
/** Tile-top sprite composed of OpenGFX sprites (first = ground, rest overlays), anchored at tile centre. */
export function packTop(ids) {
  const key = ids.join(',');
  let t = tops.get(key);
  if (t !== undefined) return t;
  const pack = packState.pack;
  if (!pack || ids.some((id) => !pack.sprites[id])) { tops.set(key, null); return null; }
  t = makeSprite(TILE_W, TILE_H, TILE_W / 2, TILE_H / 2, (ctx) => {
    ctx.imageSmoothingEnabled = false;
    const [ai0, x0, y0, w0, h0] = pack.sprites[ids[0]];
    ctx.drawImage(pack.atlases[ai0], x0, y0, w0, h0, -TILE_W / 2, -TILE_H / 2, TILE_W, TILE_H);
    const sy = TILE_H / h0;
    for (let i = 1; i < ids.length; i++) {
      const [ai, x, y, w, h, xo, yo] = pack.sprites[ids[i]];
      ctx.drawImage(pack.atlases[ai], x, y, w, h, xo - 1, -TILE_H / 2 + yo * sy, w, h * sy);
    }
  });
  tops.set(key, t);
  return t;
}
/** Drop cached tops (pack reload). */
export function clearPackTops() { tops.clear(); }
/** Flat OpenGFX ground sprite for a terrain kind, or -1. */
export function flatGroundId(kind) {
  switch (kind) {
    case 'grass': case 'forest': return 3981;
    case 'desert': return 3924;
    case 'rock': return 4023;
    default: return -1;
  }
}


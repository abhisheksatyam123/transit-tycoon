/**
 * Modern road surface shading (render-only). Every road pixel is shaded from its signed distance `d`
 * to the road centreline and its arc position `t` (both in tile units), so curves, straights and
 * junctions share one crisp, anti-aliased look: dark asphalt with subtle grain and wear, white edge
 * lines, kerbs and paved sidewalks on town streets, double yellow centre lines on avenues, dashed
 * centre lines on local roads, and zebra crossings + stop lines at town junctions.
 * Pure pixel maths (no canvas), so it runs in groundCache chunk builds and in tests.
 */

import { carriageHalfWidth } from '../../config/transport/roadTypes.js';
import { periodThemeActive, periodEra } from '../effects/periodTheme.js';

/** Persisted style switch: 'modern' (default) or 'classic' (original OpenGFX/procedural textures). */
const KEY = 'tt.roadStyle';
let style = 'modern';
try { if (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'classic') style = 'classic'; } catch { /* private mode */ }

/** @returns {boolean} true when the modern road style is active */
export function modernRoads() { return style === 'modern' && !periodThemeActive(); }

const ASPHALT = [56, 60, 66];
const ASPHALT_WORN = [49, 52, 58];
const LINE_WHITE = [236, 236, 230];
const LINE_YELLOW = [236, 188, 52];
const GUTTER = [40, 42, 46];
const KERB = [204, 201, 192];
const KERB_TOP = [226, 223, 214];
const WALK = [178, 173, 163];
const WALK_JOINT = [150, 146, 138];
const SHOULDER = [124, 114, 96];
// Unsurfaced / stone road palettes (Nation Mode surfaces; missing surface = asphalt)
const DIRT = [139, 111, 71];
const DIRT_RUT = [104, 80, 50];
const DIRT_EDGE = [112, 108, 66];
const COBBLE = [140, 134, 122];
const COBBLE_MORTAR = [96, 92, 84];
const COBBLE_KERB = [168, 162, 150];

/** Road surface of a tile: 'dirt' | 'gravel' | 'cobble' | 'asphalt' (missing/unknown = asphalt). */
export function roadSurfaceOf(tile) {
  const s = tile && tile.roadSurface;
  if (s === 'dirt' || s === 'gravel' || s === 'cobble') return s;
  // pre-industrial period theme: a road with no explicit surface (older saves) is earth / setts, never asphalt
  if (s === undefined && periodThemeActive()) return periodEra() <= 1 ? 'dirt' : 'cobble';
  return 'asphalt';
}

/** Small integer hash -> [-1, 1) grain, stable per pixel. */
function grain(px, py) {
  let h = Math.imul(px | 0, 374761393) ^ Math.imul(py | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 2147483648) - 1;
}

/** Linear blend of colour a toward b by f in [0,1], written to c. */
function mix(c, a, b, f) {
  c[0] = a[0] + (b[0] - a[0]) * f; c[1] = a[1] + (b[1] - a[1]) * f; c[2] = a[2] + (b[2] - a[2]) * f;
}
/** 0 -> 1 ramp across [e0, e1]. */
function ramp(x, e0, e1) { const t = (x - e0) / (e1 - e0); return t <= 0 ? 0 : t >= 1 ? 1 : t; }
/** 1 inside the band [lo, hi] with soft edges of width w. */
function band(x, lo, hi, w) { return Math.min(ramp(x, lo - w, lo + w), 1 - ramp(x, hi - w, hi + w)); }

const tmp = [0, 0, 0];
const col = [0, 0, 0];

/**
 * Shade one road pixel.
 * @param {Uint8ClampedArray} out RGBA buffer
 * @param {number} o byte offset of the pixel
 * @param {number} d signed cross distance to the centreline (tile units)
 * @param {number} t arc length along the road (tile units)
 * @param {{paved:boolean, cls:number, hwy:boolean, aa:number, px:number, py:number,
 *   node?:boolean, s?:number, centre?:boolean, plaza?:boolean, lanes?:number, surface?:string}} p
 *   surface: 'dirt' (ruts, no kerbs/lines) | 'cobble' (setts, no lines) | 'asphalt' (default)
 *   aa: one output pixel in tile units; node/s: junction arm and distance from the junction centre
 * @returns {boolean} true when the pixel was written
 */
export function shadeRoad(out, o, d, t, p) {
  const ad = Math.abs(d);
  const aa = p.aa;
  const surf = p.surface === 'dirt' || p.surface === 'gravel' || p.surface === 'cobble' ? p.surface : 'asphalt';
  const unsurfaced = surf !== 'asphalt';
  const g = surf === 'dirt'
    ? grain(p.px, p.py) * 4.5 + grain(p.px >> 2, p.py >> 2) * 3.5
    : grain(p.px, p.py) * 3.6 + grain(p.px >> 1, p.py >> 1) * 2.2;
  let alpha = 1;
  const nLanes = p.lanes || (p.hwy ? 4 : p.cls > 0 ? (p.cls === 3 ? 4 : 6) : 2);
  const roadHalf = carriageHalfWidth(nLanes);
  if (p.hwy) {
    const O = Math.min(0.5, roadHalf + 0.09);
    const outerEdge = O - 0.026;
    const medianHalf = 0.068;
    const divOff = medianHalf + (outerEdge - medianHalf) / 2;
    if (ad > O + aa) return false;
    mix(col, ASPHALT, ASPHALT_WORN, Math.min(1, band(ad, medianHalf + 0.03, medianHalf + 0.075, 0.02) + band(ad, divOff - 0.06, divOff - 0.025, 0.02) + band(ad, divOff + 0.025, divOff + 0.06, 0.02) + band(ad, outerEdge - 0.065, outerEdge - 0.03, 0.02)));
    let f = ((t % 0.5) + 0.5) % 0.5;
    if (ad < 0.044) mix(col, [86, 132, 54], [86, 132, 54], 1); // grass median
    else mix(col, col, KERB, band(ad, 0.044, medianHalf, aa));
    mix(col, col, LINE_WHITE, band(ad, outerEdge - 0.018, outerEdge, aa * 0.7));
    if (f < 0.22) mix(col, col, LINE_WHITE, band(ad, divOff - 0.007, divOff + 0.007, aa * 0.7));
    alpha = 1 - ramp(ad, O - aa, O + aa);
  } else if (surf === 'dirt') {
    // packed earth: coarse grain, two darker wheel ruts at +-0.25 of the half-width, grassy-brown verges
    const A = roadHalf, outer = Math.min(0.5, A + 0.07);
    if (ad > outer + aa) return false;
    mix(col, DIRT, DIRT_EDGE, ramp(ad, A * 0.9, A + 0.03));
    const rut = band(ad, A * 0.25 - 0.035, A * 0.25 + 0.035, aa);
    mix(col, col, DIRT_RUT, rut * 0.75);
    mix(col, col, DIRT_EDGE, ramp(ad, A + 0.01, outer) * 0.5);
    alpha = 1 - ramp(ad, outer - aa, outer + aa);
  } else if (surf === 'cobble') {
    // stone setts: rows across the road (by signed d) and staggered joints along t, darker mortar
    const A = roadHalf, outer = Math.min(0.5, A + 0.045);
    if (ad > outer + aa) return false;
    const rowH = 0.1, cellL = 0.06;
    const row = Math.floor((d + A) / rowH);
    const rd = (((d + A) % rowH) + rowH) % rowH;
    const off = (row & 1) ? cellL / 2 : 0;
    const jt = (((t + off) % cellL) + cellL) % cellL;
    const joint = Math.max(band(jt, 0, 0.005, aa * 0.5), band(rd, 0, 0.005, aa * 0.5));
    const tone = grain(Math.floor((t + off) / cellL), row) * 7;
    col[0] = COBBLE[0] + tone; col[1] = COBBLE[1] + tone; col[2] = COBBLE[2] + tone;
    mix(col, col, COBBLE_MORTAR, joint * 0.8);
    if (p.paved && ad >= A + 0.012) mix(col, col, COBBLE_KERB, band(ad, A + 0.012, A + 0.03, aa));
    mix(col, col, GUTTER, ramp(ad, A - 0.02, A + 0.004) * 0.3);
    alpha = 1 - ramp(ad, outer - aa, outer + aa);
  } else if (p.paved) {
    const A = roadHalf;
    const kerb0 = A + 0.012, kerb1 = Math.min(0.49, A + 0.042);
    const outer = p.plaza ? 9 : 0.5;
    if (ad > outer + aa) return false;
    if (ad < kerb0) {
      mix(col, ASPHALT, ASPHALT_WORN, Math.min(1, band(ad, A * 0.24, A * 0.38, 0.02) + band(ad, A * 0.56, A * 0.70, 0.02)));
      mix(col, col, GUTTER, ramp(ad, A - 0.03, A + 0.004) * 0.6);
    } else if (ad < kerb1) {
      mix(col, KERB, KERB_TOP, band(ad, kerb0 + 0.006, kerb1 - 0.012, aa));
    } else {
      // sidewalk pavers: joints across the walk every 0.12 along t and a seam along the walk
      const jt = ((t % 0.12) + 0.12) % 0.12;
      const joint = Math.max(band(jt, 0, 0.006, aa * 0.5), band(ad, kerb1 + 0.11, kerb1 + 0.116, aa * 0.5));
      mix(col, WALK, WALK_JOINT, joint * 0.7);
      mix(col, col, GUTTER, (1 - ramp(ad, kerb1, kerb1 + 0.02)) * 0.35); // kerb shadow on the walk
    }
    // soft blend asphalt -> kerb edge
    if (ad >= kerb0 - aa && ad < kerb0 + aa) { mix(tmp, ASPHALT, KERB, ramp(ad, kerb0 - aa, kerb0 + aa)); col[0] = tmp[0]; col[1] = tmp[1]; col[2] = tmp[2]; }
    if (!p.plaza) alpha = 1 - ramp(ad, outer - aa, outer + aa);
  } else {
    const A = roadHalf, outer = Math.min(0.5, A + 0.045);
    if (ad > outer + aa) return false;
    if (ad < A) {
      mix(col, ASPHALT, ASPHALT_WORN, Math.min(1, band(ad, A * 0.22, A * 0.36, 0.02) + band(ad, A * 0.54, A * 0.68, 0.02)));
      mix(col, col, LINE_WHITE, band(ad, A - 0.030, A - 0.018, aa * 0.7) * 0.9);
    } else {
      mix(col, ASPHALT, SHOULDER, ramp(ad, A - aa, A + aa));
    }
    alpha = 1 - ramp(ad, outer - 2 * aa, outer + aa);
  }
  // centre markings (not on highways; not inside a junction box)
  if (!p.hwy && !unsurfaced && p.centre !== false && !(p.node && (p.s ?? 1) < 0.3)) {
    if (nLanes >= 6) {
      if (ad < 0.024) mix(col, col, [86, 132, 54], 1);
      else if (ad < 0.038) mix(col, col, KERB, band(ad, 0.024, 0.038, aa));
    } else if (nLanes >= 4 || p.cls > 0) {
      mix(col, col, LINE_YELLOW, band(ad, 0.005, 0.024, aa * 0.6) * 0.98);
    } else if (nLanes === 2) {
      const tq = ((t % 1) + 1) % 1;
      if (tq > 0.28 && tq < 0.72) mix(col, col, LINE_WHITE, (1 - ramp(ad, 0.008, 0.008 + aa)) * 0.9);
    }
  }
  // town junction arms: zebra crossing then a stop line on the approach lane
  if (p.node && p.paved && !p.hwy && !unsurfaced && p.s !== undefined) {
    const A = roadHalf;
    if (ad < A - 0.02) {
      if (p.s > 0.33 && p.s < 0.45) {
        const z = ((ad % 0.06) + 0.06) % 0.06;
        mix(col, col, LINE_WHITE, band(z, 0.012, 0.042, aa * 0.5) * 0.92);
      } else if (p.s > 0.3 && p.s < 0.322 && d > 0.012) {
        mix(col, col, LINE_WHITE, 0.92);
      }
    }
  }
  out[o] = col[0] + g; out[o + 1] = col[1] + g; out[o + 2] = col[2] + g;
  out[o + 3] = Math.round(255 * (alpha < 0 ? 0 : alpha));
  return out[o + 3] > 0;
}

/** Arm unit vectors in tile space for road mask bits N=1, E=2, S=4, W=8. */
const ARMS = [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]];

/**
 * Shade a junction / dead-end tile (road mask with degree != 2) into an RGBA buffer, W x H, tile-top
 * diamond layout (same as net texTile sprites). Arms run from the tile centre to each connected edge.
 * @param {Uint8ClampedArray} out
 * @param {number} W
 * @param {number} H
 * @param {number} mask road mask N=1,E=2,S=4,W=8
 * @param {boolean} paved
 * @param {number} cls avenue class
 * @param {number} [lanes]
 * @param {string} [surface] 'dirt' | 'cobble' | 'asphalt' (default)
 * @returns {boolean} any pixel written
 */
export function paintJunction(out, W, H, mask, paved, cls, lanes, surface) {
  let any = false;
  const arms = ARMS.filter((a) => mask & a[0]);
  if (!arms.length) return false;
  const aa = 1.2 / W;
  for (let py = 0; py < H; py++) {
    const b = (py + 0.5 - H / 2) / (H / 2);
    for (let px = 0; px < W; px++) {
      const a = (px + 0.5 - W / 2) / (W / 2);
      if (Math.abs(a) + Math.abs(b) > 1) continue;
      const u = (a + b) / 2, v = (b - a) / 2;
      let best = 1e9, bd = 0, bs = 0;
      for (const [, ex, ey] of arms) {
        let s = u * ex + v * ey;
        s = s < 0 ? 0 : s > 0.5 ? 0.5 : s;
        const cx = u - ex * s, cy = v - ey * s;
        const dist = Math.hypot(cx, cy);
        if (dist < best) { best = dist; bs = s; bd = (u * ey - v * ex) >= 0 ? dist : -dist; }
      }
      const o = (py * W + px) * 4;
      if (shadeRoad(out, o, bd, bs, { paved, cls, hwy: false, aa, px, py, node: arms.length > 2, s: bs, centre: arms.length < 3, plaza: paved && arms.length > 2, lanes, surface })) any = true;
    }
  }
  return any;
}

/** Junction sprite cache: mask|paved|cls|lanes|surface -> sprite (built with a canvas factory, see junctionSprite). */
const junctionCache = new Map();

/**
 * Modern junction / dead-end tile-top sprite (cached), for drawSloped.
 * @param {number} mask road mask
 * @param {boolean} paved
 * @param {number} cls avenue class
 * @param {(w:number,h:number,ax:number,ay:number,draw:(ctx:CanvasRenderingContext2D)=>void)=>any} makeSprite
 * @returns {any|null}
 */
export function junctionSprite(mask, paved, cls, makeSprite, lanes, surface) {
  const ln = lanes | 0;
  // asphalt (or missing surface) keeps the original key; dirt/cobble get their own high key range
  const surf = surface === 'dirt' ? 1 : surface === 'cobble' ? 2 : surface === 'gravel' ? 3 : 0;
  const key = (mask * 8 + (paved ? 4 : 0) + Math.min(3, cls | 0)) * 8 + Math.min(7, Math.max(0, ln)) + surf * 4096;
  if (junctionCache.has(key)) return junctionCache.get(key);
  const W = 128, H = 64;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const cx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  const img = cx.createImageData(W, H);
  const any = paintJunction(img.data, W, H, mask, paved, cls | 0, ln || undefined, surf === 1 ? 'dirt' : surf === 2 ? 'cobble' : 'asphalt');
  let sp = null;
  if (any) {
    cx.putImageData(img, 0, 0);
    sp = makeSprite(64, 32, 32, 16, (ctx) => { ctx.imageSmoothingEnabled = true; ctx.drawImage(c, -32, -16, 64, 32); });
  }
  junctionCache.set(key, sp);
  return sp;
}

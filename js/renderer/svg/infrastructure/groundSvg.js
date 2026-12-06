/**
 * SVG-authored ground art (render-only). The meadow / water / sand / rock / snow field is a vector
 * surface, not a mosaic of baked sprites: each tile is filled with a colour that is a pure function of
 * its four CORNER vertices, and the interior is a linear gradient between those corner colours (two
 * triangles, split along the N-S diagonal like slope.js). Because every tile computes the same colour
 * at a shared vertex, adjacent tiles agree exactly along their shared edge, so there are no tile
 * seams and no tile-aligned brightness stripes, only gentle relief.
 *
 * The corner colour combines
 *  - a flat terrain palette (harmonised with svg/roadSvg.js + sprites/palette.js),
 *  - low-frequency value noise sampled on the VERTEX grid (continuous across tiles, very low
 *    amplitude), and
 *  - smooth hill lighting: a Lambert term from the heightfield normal at the corner (sun from the
 *    north-west), which reads as soft shading on slopes instead of the OpenGFX per-slope bands.
 * Water is a clean flat colour with a per-vertex depth tint (gentle shore gradient) and a light foam
 * line along land edges — no checker. Sparse deterministic grass tufts / the odd flower are drawn as
 * tiny vector marks.
 *
 * Style switch mirrors buildings/roads: `groundStyle()` / `setGroundStyle('vector'|'classic')`,
 * persisted in localStorage key `tt.groundStyle`, default 'vector'. Without Path2D or a canvas
 * (bun tests) `groundSvgReady()` is false and callers keep the existing pack/procedural ground.
 * Chunk cache invalidation: `onGroundStyleChange(fn)` is called on a switch (groundCache.js registers
 * `invalidate()`).
 */
import { HALF_W, HALF_H, HEIGHT_STEP as S } from '../../iso.js';

/** Persisted style key (default 'vector'). */
const KEY = 'tt.groundStyle';

/** @returns {'vector'|'classic'} */
export function groundStyle() { return style; }

/** @type {Set<(s:'vector'|'classic')=>void>} change listeners (chunk cache invalidation). */
const listeners = new Set();

/**
 * Subscribe to style changes. Returns an unsubscribe function.
 * @param {(s:'vector'|'classic')=>void} fn
 */
export function onGroundStyleChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/**
 * Switch the ground art style; persisted and broadcast so chunk caches repaint.
 * @param {'vector'|'classic'} s
 */
export function setGroundStyle(s) {
  style = s === 'classic' ? 'classic' : 'vector';
  try { localStorage.setItem(KEY, style); } catch { /* private mode */ }
  for (const fn of listeners) fn(style);
}

let style = 'vector';
try { if (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'classic') style = 'classic'; } catch { /* private mode */ }

/** Whether the vector ground backend can draw here (style on, Path2D + canvas available). */
export function groundSvgReady() {
  return style === 'vector' && typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/* ------------------------------------------------------------------ palette */

/**
 * Flat ground palettes per terrain kind, harmonised with roadSvg.COLORS (meadow verge #5f8f3c,
 * shoulder #8c826c) and sprites/palette.js TERRAIN. base fills the tile; tint warms/cools the noise.
 */
export const GROUND_COLORS = {
  // lush warm meadow: a yellow-green sunlit tone (base) veined with a deeper green (alt), so the broad
  // patches read as living grass rather than one flat industrial green.
  grass: { base: '#71a143', alt: '#93c15e', tuft: '#57852f', tuftLit: '#a9d06e', flower: '#f4edc0', light: 1, tone: 1.15 },
  forest: { base: '#4e7834', alt: '#6b9845', tuft: '#3e6128', tuftLit: '#82ac56', flower: null, light: 0.85, tone: 1.1 },
  desert: { base: '#d9c27b', alt: '#ccb166', tuft: '#bda05a', tuftLit: '#ecdc9f', flower: null, light: 1.1, tone: 1.2 },
  // scrub / bare earth: warm khaki earth mixed with olive scrub (not an alpine grey plate). Kept
  // low-contrast so a large open patch has gentle variation instead of light/dark facets.
  rock: { base: '#9c8a62', alt: '#838357', scrub: '#78813f', tuft: '#746442', tuftLit: '#b7a37a', flower: null, light: 0.6, tone: 1.25 },
  // snow is nearly white: keep its relief almost flat so no triangle facets show on big snowfields
  snow: { base: '#eef3f8', alt: '#dfe9f1', tuft: '#d6e1ec', tuftLit: '#ffffff', flower: null, light: 0.3, tone: 0.6 },
};

/**
 * Water palette: deep open water plus two shallow bands drawn along land edges (a smooth shore
 * gradient that follows the coast, never a per-tile checker) and the foam line.
 */
export const WATER = {
  // slightly greener shallows so the shore sits with the warm meadow instead of reading cyan
  deep: '#2f6fa8', shallow: '#4587ac', shallow2: '#5092b3',
  foam: 'rgba(240,249,252,0.76)', foamGlow: 'rgba(214,238,248,0.17)',
};

/** Value-noise amplitude on the meadow (fraction of brightness, +-). */
export const TONE = 0.022;
/** Lambert strength per level of slope (sun from the north-west). */
export const LIGHT_K = 0.055;
/** Brightness clamp: slopes stay gentle, never hard light/dark bands. */
const LIGHT_MIN = 0.94, LIGHT_MAX = 1.055;

/* --------------------------------------------------------------- colour maths */

/**
 * Deterministic 2D integer hash -> [0, 1).
 * @param {number} x
 * @param {number} y
 * @param {number} seed
 */
export function hash01(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smoothstep (Hermite) curve, 0..1. */
function smooth(t) { return t * t * (3 - 2 * t); }

/**
 * Bilinear value noise on the integer lattice (smoothstep-interpolated), 0..1. Continuous, so it can be
 * sampled at terrain vertices without seams.
 * @param {number} x float lattice coordinate
 * @param {number} y
 * @param {number} [seed]
 */
export function valueNoise(x, y, seed = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = smooth(x - x0), fy = smooth(y - y0);
  const a = hash01(x0, y0, seed), b = hash01(x0 + 1, y0, seed);
  const c = hash01(x0, y0 + 1, seed), d = hash01(x0 + 1, y0 + 1, seed);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

/**
 * Multi-octave meadow noise at a vertex, 0..1. Deliberately LOW frequency (lattice periods of ~7.4 and
 * ~17.5 tiles, not the old 2/4 tiles which showed as large triangle facets): broad soft patches that
 * run continuously across tiles. Fine grain comes from the tufts instead, so the ground never looks
 * like a mosaic of per-tile diamonds.
 */
export function meadowNoise(vx, vy) {
  return valueNoise(vx * 0.135, vy * 0.135, 1) * 0.65 + valueNoise(vx * 0.057, vy * 0.057, 2) * 0.35;
}

/**
 * Lambert-like brightness from a heightfield normal (sun from the north-west in tile space).
 * gx/gy are height changes per tile (levels); a NW-facing slope (gx+gy > 0) is lit, a SE-facing
 * slope is shaded. Clamped so slopes stay gentle, never banded.
 * @param {number} gx
 * @param {number} gy
 * @returns {number} brightness multiplier around 1
 */
export function slopeLight(gx, gy) {
  return Math.max(LIGHT_MIN, Math.min(LIGHT_MAX, 1 + LIGHT_K * (gx + gy)));
}

/**
 * Heightfield slope at a vertex (central differences), in levels per tile.
 * @param {(x:number,y:number)=>number} hAt vertex height (levels), clamped
 * @param {number} vx
 * @param {number} vy
 * @returns {[number, number]} [gx, gy]
 */
export function cornerSlope(hAt, vx, vy) {
  return [(hAt(vx + 1, vy) - hAt(vx - 1, vy)) / 2, (hAt(vx, vy + 1) - hAt(vx, vy - 1)) / 2];
}

/**
 * Slope of a SMOOTHED heightfield (3x3 box average, central difference 2 tiles apart) in levels per
 * tile. The wider stencil turns single-level terraces into one broad lighting wash, so contour lines
 * do not read as stripes; shared vertices still compute identical values (no tile seams).
 * @param {(x:number,y:number)=>number} hAt
 * @param {number} vx
 * @param {number} vy
 * @returns {[number, number]}
 */
export function softSlope(hAt, vx, vy) {
  const blur = (x, y) => {
    let sum = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) sum += hAt(x + dx, y + dy);
    return sum / 25;
  };
  return [(blur(vx + 2, vy) - blur(vx - 2, vy)) / 2, (blur(vx, vy + 2) - blur(vx, vy - 2)) / 2];
}

/**
 * softSlope() on a Heights instance's vertex array directly (no per-vertex method/closure calls: this
 * is the hot loop of a chunk build). Same values as softSlope(heights.cornerH, ...).
 * @param {{data:Float32Array, cw:number, W:number, H:number}} hs
 * @param {number} vx
 * @param {number} vy
 * @returns {[number, number]}
 */
export function slopeOfHeights(hs, vx, vy) {
  const d = hs.data, cw = hs.cw, xMax = hs.W, yMax = hs.H;
  const blur = (x, y) => {
    let sum = 0;
    for (let dy = -2; dy <= 2; dy++) {
      let yy = y + dy;
      yy = yy < 0 ? 0 : yy > yMax ? yMax : yy;
      const row = yy * cw;
      for (let dx = -2; dx <= 2; dx++) {
        let xx = x + dx;
        xx = xx < 0 ? 0 : xx > xMax ? xMax : xx;
        sum += d[row + xx];
      }
    }
    return sum / 25;
  };
  return [(blur(vx + 2, vy) - blur(vx - 2, vy)) / 2, (blur(vx, vy + 2) - blur(vx, vy - 2)) / 2];
}

/** Parse '#rrggbb' -> [r,g,b]. */
export function parseHex(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Clamp + round to a css rgb() string. @param {number[]|Float64Array} c */
function css(c) {
  return `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
}

/** Linear blend of two [r,g,b] colours. */
function mixRgb(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Base colour of a terrain kind (unknown kinds read as meadow). */
export function kindColors(kind) {
  return GROUND_COLORS[kind] || GROUND_COLORS.grass;
}

/**
 * Vertex colour of a land tile: base palette x low-amplitude continuous noise x slope light.
 * @param {string} kind
 * @param {number} vx vertex x (tile/corner grid)
 * @param {number} vy vertex y
 * @param {number} gx slope in levels per tile (x)
 * @param {number} gy slope (y)
 * @returns {number[]} [r,g,b]
 */
export function vertexColor(kind, vx, vy, gx, gy) {
  const pal = kindColors(kind);
  return paletteColor(pal, meadowNoise(vx, vy), slopeLight(gx, gy));
}

/**
 * Palette colour from a noise value and a slope-light multiplier. The noise blends the kind's warm
 * base into its alt tone (both continuous across tiles), then the light is applied per kind and a
 * tiny luminance wobble keeps large patches from looking cell-shaded.
 * @param {object} pal GROUND_COLORS entry
 * @param {number} n meadowNoise 0..1
 * @param {number} light slopeLight() multiplier around 1
 * @returns {number[]} [r,g,b]
 */
function paletteColor(pal, n, light) {
  const base = parseHex(pal.base);
  const alt = pal.alt ? parseHex(pal.alt) : base;
  const t = Math.max(0, Math.min(1, 0.5 + (n - 0.5) * (pal.tone ?? 1)));
  const k = (1 + (light - 1) * (pal.light ?? 1)) * (1 + (n - 0.5) * 2 * TONE);
  return [
    (base[0] + (alt[0] - base[0]) * t) * k,
    (base[1] + (alt[1] - base[1]) * t) * k,
    (base[2] + (alt[2] - base[2]) * t) * k,
  ];
}

/**
 * Water vertex colour from a depth value (0 = at the shore, 1 = open water).
 * @param {number} depth
 * @returns {number[]} [r,g,b]
 */
export function waterColor(depth) {
  const d = Math.max(0, Math.min(1, depth));
  return mixRgb(parseHex(WATER.shallow), parseHex(WATER.deep), d);
}

/* --------------------------------------------------- per-chunk vertex cache */

/**
 * Tone x lighting multiplier of a terrain vertex, cached for the duration of one chunk build. A chunk's
 * tiles share most of their corners (a 16x16 chunk has 17x17 vertices for 256 tiles), and the noise +
 * blurred-slope maths is the expensive part of the vector ground, so caching makes chunk rebuilds ~4x
 * cheaper. The values are pure functions of the heightfield/vertex coordinates; GroundCache calls
 * resetGroundVertexCache() when it starts a chunk, so a terraform or style switch never reuses stale
 * light. (A reset mid-build of another in-flight chunk only costs a recomputation, never a wrong colour.)
 * @type {Map<number, {n:number, light:number}>}
 */
const vertexCache = new Map();
let cacheHeights = null, cacheStride = 0;

/** Palette index of the vector kinds (colours cached per vertex per kind). */
const KIND_IDX = { grass: 0, forest: 1, desert: 2, rock: 3, snow: 4 };

/** Drop the per-chunk vertex cache (called by GroundCache.startJob before a chunk build). */
export function resetGroundVertexCache() {
  vertexCache.clear();
  cacheHeights = null;
  cacheStride = 0;
}

/**
 * Cached {n, light, cols} of a vertex: meadow noise value, slope-light multiplier (Lambert, sun NW)
 * and the resulting per-kind colours. Reused by every tile that shares the corner.
 * @param {{cornerH:(x:number,y:number)=>number}|null} hs
 * @param {number} vx
 * @param {number} vy
 * @param {number} stride vertex-grid row stride
 */
function vertexToneLight(hs, vx, vy, stride = 0) {
  if (hs !== cacheHeights || stride !== cacheStride) {
    vertexCache.clear();
    cacheHeights = hs;
    cacheStride = stride;
  }
  const key = stride ? vy * stride + vx : (vy * 4096 + vx);
  let hit = vertexCache.get(key);
  if (hit) return hit;
  let sl = [0, 0];
  if (hs) sl = hs.data && hs.cw ? slopeOfHeights(hs, vx, vy) : softSlope((x, y) => hs.cornerH(x, y), vx, vy);
  hit = {
    n: meadowNoise(vx, vy),
    light: slopeLight(sl[0], sl[1]),
    cols: new Array(5),
    css: new Array(5),
  };
  vertexCache.set(key, hit);
  return hit;
}

/**
 * Colour of a land vertex from its cached noise/light (same result as vertexColor, but reused by the
 * neighbouring tiles that share the corner). Returns the cached array: callers must not mutate it.
 * @param {string} kind
 * @param {{n:number, light:number, cols:number[][]}} tl
 * @returns {number[]} [r,g,b]
 */
function cachedVertexColor(kind, tl) {
  const idx = KIND_IDX[kind] ?? 0;
  let col = tl.cols[idx];
  if (col) return col;
  const pal = kindColors(kind);
  col = paletteColor(pal, tl.n, tl.light);
  tl.cols[idx] = col;
  return col;
}

/**
 * css rgb() string of a cached vertex colour (cached too: neighbouring tiles reuse it as gradient
 * stops, so a tile build does no per-colour string formatting in the common case).
 * @param {string} kind
 * @param {{cols:number[][], css:string[]}} tl
 * @returns {string}
 */
function cachedVertexCss(kind, tl) {
  const idx = KIND_IDX[kind] ?? 0;
  let str = tl.css[idx];
  if (!str) { str = css(cachedVertexColor(kind, tl)); tl.css[idx] = str; }
  return str;
}

/* --------------------------------------------------------------- tile drawing */

/** True when a tile is water (sea/lake, river or canal). */
function isWaterTile(t) { return t.terrain === 'water' || !!t.river || !!t.canal; }

/** Tile fields that mark a built-up / paved neighbourhood (used to spot town lots). */
function isUrbanTile(t) { return !!(t && (t.road || t.rail || t.tram || t.building)); }

/**
 * Terrain kind a TEMPERATE snow tile renders as. OpenTTD's temperate climate has no snow ground (the
 * classic path draws rough land for terrain 'snow' too), so isolated mapgen snow patches inside towns
 * would glare as flat white diamonds among houses. Near a road/rail/building the tile reads as a town
 * lot (meadow); open high ground reads as bare alpine rock. Arctic games keep the white snow palette.
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {number} x
 * @param {number} y
 * @param {number} [radius]
 * @returns {'grass'|'rock'}
 */
export function temperateSnowKind(map, x, y, radius = 3) {
  const W = map.width, H = map.height, t = map.tiles;
  const x0 = Math.max(0, x - radius), x1 = Math.min(W - 1, x + radius);
  const y0 = Math.max(0, y - radius), y1 = Math.min(H - 1, y + radius);
  for (let ny = y0; ny <= y1; ny++) for (let nx = x0; nx <= x1; nx++) {
    if (isUrbanTile(t[ny * W + nx])) return 'grass';
  }
  return 'rock';
}

/** Tile surface point at fractions (u along +x, v along +y); corners c in heights [N,E,S,W]. */
function surfPt(sx, sy, c, u, v) {
  const N = [sx, sy - HALF_H - S * c[0]], E = [sx + HALF_W, sy - S * c[1]];
  const Sp = [sx, sy + HALF_H - S * c[2]], Wp = [sx - HALF_W, sy - S * c[3]];
  return [
    (1 - u) * (1 - v) * N[0] + u * (1 - v) * E[0] + u * v * Sp[0] + (1 - u) * v * Wp[0],
    (1 - u) * (1 - v) * N[1] + u * (1 - v) * E[1] + u * v * Sp[1] + (1 - u) * v * Wp[1],
  ];
}

/**
 * Fill a triangle with a linear gradient that hits all three corner colours. The gradient runs from
 * corner A to B and gets a third stop where C projects onto that axis, so on any shared edge the
 * interpolation matches the neighbour exactly (C0 continuous across tiles).
 */
function triGradient(ctx, ax, ay, bx, by, cx, cy, ca, cb, cc) {
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy;
  if (L2 < 1e-6) return null;
  const t = ((cx - ax) * dx + (cy - ay) * dy) / L2;
  const tc = Math.max(0.0001, Math.min(0.9999, t));
  const g = ctx.createLinearGradient(ax, ay, bx, by);
  g.addColorStop(0, ca);
  g.addColorStop(tc, cc);
  g.addColorStop(1, cb);
  return g;
}

/**
 * Draw the ground of one tile in the vector style.
 * @param {CanvasRenderingContext2D} ctx world-space context (same origin as groundCache)
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {number} x
 * @param {number} y
 * @param {number} sx tile centre x
 * @param {number} sy tile centre y (height 0)
 * @param {number[]} c corner heights [hN,hE,hS,hW] (levels)
 * @param {{cornerH:(x:number,y:number)=>number}|null} hs heights (vertex normals); null -> flat light
 * @param {boolean} [snowWhite] arctic game: terrain 'snow' keeps the white snow palette; in temperate
 *   games snow patches render as town meadow / bare rock instead (see temperateSnowKind)
 * @returns {boolean} false when the vector backend cannot draw (caller keeps the classic path)
 */
export function drawVectorGround(ctx, map, x, y, sx, sy, c, hs, snowWhite = false) {
  if (!groundSvgReady() || typeof ctx.createLinearGradient !== 'function') return false;
  const tile = map.tiles[y * map.width + x];
  const water = isWaterTile(tile);
  let kind = water ? 'water' : (tile.terrain || 'grass');
  if (!water && kind === 'snow' && !snowWhite) kind = temperateSnowKind(map, x, y);

  // corner vertex ids (N, E, S, W) in the corner grid; out-of-map vertices clamp inside cornerH
  const vx = [x, x + 1, x + 1, x];
  const vy = [y, y, y + 1, y + 1];

  if (water) {
    drawWater(ctx, map, x, y, sx, sy, c, tile);
    return true;
  }

  /** @type {number[][]} corner colours N,E,S,W and their cached tone/light */
  const cols = new Array(4), tl = new Array(4);
  const stride = map.width + 1;
  let lmin = Infinity, lmax = -Infinity;
  for (let i = 0; i < 4; i++) {
    tl[i] = vertexToneLight(hs, vx[i], vy[i], stride);
    cols[i] = cachedVertexColor(kind, tl[i]);
    if (tl[i].light < lmin) lmin = tl[i].light;
    if (tl[i].light > lmax) lmax = tl[i].light;
  }

  // diamond corners, grown by ~0.8 px in the flat plane so neighbouring tiles overlap instead of
  // leaving AA hairlines; the height offsets are exact, so shared vertices match across tiles.
  const kx = 1 + 0.8 / HALF_W, ky = 1 + 0.8 / HALF_H;
  const N = [sx, sy - HALF_H * ky - S * c[0]];
  const E = [sx + HALF_W * kx, sy - S * c[1]];
  const Sp = [sx, sy + HALF_H * ky - S * c[2]];
  const Wp = [sx - HALF_W * kx, sy - S * c[3]];

  const avg = [(cols[0][0] + cols[1][0] + cols[2][0] + cols[3][0]) / 4,
    (cols[0][1] + cols[1][1] + cols[2][1] + cols[3][1]) / 4,
    (cols[0][2] + cols[1][2] + cols[2][2] + cols[3][2]) / 4];

  // Flat tiles (the great majority of a map, and nearly all of a city plain) take one solid fill with
  // the average corner colour: the corner lights differ so little that the shading is invisible, and a
  // single fill costs a fraction of two triangle gradients. Sloped tiles get the full interpolation.
  const pal = kindColors(kind);
  // close-up detail LOD: scale-2 chunk rasters are used above zoom 1.1, where a denser grass grain is
  // wanted; a scale-1 raster (wide views) keeps the sparse, calm tufts. ctx.getTransform is absent in
  // the bun mocks, so tests always take the calm branch.
  const detail = typeof ctx.getTransform === 'function' && Math.abs(ctx.getTransform().a) >= 1.5 ? 2 : 1;
  if ((lmax - lmin) * Math.abs(pal.light ?? 1) <= 0.012) {
    ctx.beginPath();
    ctx.moveTo(N[0], N[1]); ctx.lineTo(E[0], E[1]); ctx.lineTo(Sp[0], Sp[1]); ctx.lineTo(Wp[0], Wp[1]);
    ctx.closePath();
    ctx.fillStyle = css(avg);
    ctx.fill();
    drawTufts(ctx, tile, x, y, sx, sy, c, cols, kind, detail);
    return true;
  }

  // sloped: a flat underlay (hides the triangle seam / AA gaps) + two corner-colour gradients
  ctx.beginPath();
  ctx.moveTo(N[0], N[1]); ctx.lineTo(E[0], E[1]); ctx.lineTo(Sp[0], Sp[1]); ctx.lineTo(Wp[0], Wp[1]);
  ctx.closePath();
  ctx.fillStyle = css(avg);
  ctx.fill();

  const cN = cachedVertexCss(kind, tl[0]), cE = cachedVertexCss(kind, tl[1]);
  const cS = cachedVertexCss(kind, tl[2]), cW = cachedVertexCss(kind, tl[3]);
  // triangle N-E-S: gradient N -> E, S projected between them
  let g = triGradient(ctx, N[0], N[1], E[0], E[1], Sp[0], Sp[1], cN, cE, cS);
  if (g) {
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(N[0], N[1]); ctx.lineTo(E[0], E[1]); ctx.lineTo(Sp[0], Sp[1]); ctx.closePath(); ctx.fill();
  }
  // triangle N-S-W: gradient N -> W, S projected between them
  g = triGradient(ctx, N[0], N[1], Wp[0], Wp[1], Sp[0], Sp[1], cN, cW, cS);
  if (g) {
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(N[0], N[1]); ctx.lineTo(Sp[0], Sp[1]); ctx.lineTo(Wp[0], Wp[1]); ctx.closePath(); ctx.fill();
  }

  drawTufts(ctx, tile, x, y, sx, sy, c, cols, kind, detail);
  return true;
}

/**
 * Water: one clean flat fill plus shallow bands and a foam line drawn along land edges (clipped to the
 * tile), so the shore reads as a gentle depth gradient with no checker and no per-tile fan artefacts.
 */
function drawWater(ctx, map, x, y, sx, sy, c, tile) {
  void tile;
  const N = [sx, sy - HALF_H - S * c[0]], E = [sx + HALF_W, sy - S * c[1]];
  const Sp = [sx, sy + HALF_H - S * c[2]], Wp = [sx - HALF_W, sy - S * c[3]];
  // the FILL is grown by ~0.8 px so neighbouring water tiles overlap instead of leaving AA hairlines
  // (a visible tile grid over open water); the shore bands are clipped to the same grown diamond so
  // the round caps at shared corners are not cut into visible notches.
  const kx = 1 + 0.8 / HALF_W, ky = 1 + 0.8 / HALF_H;
  const gN = [sx, sy - HALF_H * ky - S * c[0]], gE = [sx + HALF_W * kx, sy - S * c[1]];
  const gS = [sx, sy + HALF_H * ky - S * c[2]], gW = [sx - HALF_W * kx, sy - S * c[3]];
  ctx.beginPath();
  ctx.moveTo(gN[0], gN[1]); ctx.lineTo(gE[0], gE[1]);
  ctx.lineTo(gS[0], gS[1]); ctx.lineTo(gW[0], gW[1]);
  ctx.closePath();
  ctx.fillStyle = WATER.deep;
  ctx.fill();

  const W = map.width, H = map.height, t = map.tiles;
  const land = (nx, ny) => nx >= 0 && ny >= 0 && nx < W && ny < H && !isWaterTile(t[ny * W + nx]);
  const n = land(x, y - 1), e = land(x + 1, y), s = land(x, y + 1), w = land(x - 1, y);
  if (!(n || e || s || w)) return;

  ctx.save();
  // clip the bands to the (grown) tile so they never bleed onto the (already drawn) land or neighbours
  ctx.beginPath();
  ctx.moveTo(gN[0], gN[1]); ctx.lineTo(gE[0], gE[1]); ctx.lineTo(gS[0], gS[1]); ctx.lineTo(gW[0], gW[1]);
  ctx.closePath();
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Chain consecutive land edges into one polyline: separate segments used to end in round caps that
  // the diamond clip cut at every tile corner (a notched / sawtooth coast). One chained stroke turns
  // those corners into round joins, and neighbouring water tiles agree on the shared vertex.
  const chain = (pts, on) => {
    ctx.beginPath();
    let drawing = false;
    for (let i = 0; i < 4; i++) {
      if (!on[i]) { drawing = false; continue; }
      const a = pts[i], b = pts[(i + 1) % 4];
      if (drawing) ctx.lineTo(a[0], a[1]); else ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      drawing = true;
    }
  };
  const edgePath = () => chain([N, E, Sp, Wp], [n, e, s, w]);
  edgePath(); ctx.strokeStyle = WATER.shallow2; ctx.lineWidth = 14; ctx.stroke();
  edgePath(); ctx.strokeStyle = WATER.shallow; ctx.lineWidth = 7; ctx.stroke();
  // foam: a soft glow and a crisp light line just inside the water edge
  const inset = 0.945;
  const cy = sy - S * (c[0] + c[1] + c[2] + c[3]) / 4;
  const pt = (px, py) => [sx + (px - sx) * inset, cy + (py - cy) * inset];
  const fN = pt(N[0], N[1]), fE = pt(E[0], E[1]), fS = pt(Sp[0], Sp[1]), fW = pt(Wp[0], Wp[1]);
  chain([fN, fE, fS, fW], [n, e, s, w]);
  ctx.strokeStyle = WATER.foamGlow; ctx.lineWidth = 3.4; ctx.stroke();
  ctx.strokeStyle = WATER.foam; ctx.lineWidth = 1.3; ctx.stroke();
  ctx.restore();
}

/**
 * Sparse deterministic grass tufts / the odd flower, drawn as tiny vector marks on grass and forest
 * tiles (a handful per tile at most; none on desert/rock/snow). `detail` 2 is the close-up raster:
 * more clumps and slightly stronger blades so the meadow gains grain above zoom 1, while the wide-view
 * raster stays calm.
 */
function drawTufts(ctx, tile, x, y, sx, sy, c, cols, kind, detail = 1) {
  const pal = kindColors(kind);
  const h = hash01(x, y, 7);
  if (kind === 'rock') {
    // a scrub patch gets sparse olive bushes; dry rock gets faint pebbles / cracks. Both are tiny
    // vector marks, so a warm earth patch never reads as a flat grey plate.
    if (h < 0.2) {
      ctx.strokeStyle = pal.scrub || pal.tuft;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const p = surfPt(sx, sy, c, 0.16 + hash01(x, y, 61 + i) * 0.68, 0.16 + hash01(x, y, 63 + i) * 0.68);
        const len = 1.2 + hash01(x, y, 65 + i) * 1.6;
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(p[0] - 0.7, p[1] - len);
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(p[0] + 0.6, p[1] - len * 0.7);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }
    if (h > 0.44) return;
    ctx.strokeStyle = pal.tuft;
    ctx.globalAlpha = 0.36;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 2; i++) {
      const p = surfPt(sx, sy, c, 0.2 + hash01(x, y, 71 + i) * 0.6, 0.2 + hash01(x, y, 73 + i) * 0.6);
      ctx.moveTo(p[0] - 1.5, p[1]);
      ctx.lineTo(p[0] + 1.5, p[1] + 0.6);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }
  if (kind === 'desert') {
    // faint dune ripples
    if (h > 0.32) return;
    ctx.strokeStyle = pal.tuft;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const p = surfPt(sx, sy, c, 0.18 + hash01(x, y, 81 + i) * 0.62, 0.2 + hash01(x, y, 83 + i) * 0.6);
      const w = 3 + hash01(x, y, 85 + i) * 3;
      ctx.moveTo(p[0] - w, p[1]);
      ctx.quadraticCurveTo(p[0], p[1] - 0.8, p[0] + w, p[1]);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }
  if (kind !== 'grass' && kind !== 'forest') return;
  const near = detail === 2;
  if (h > (near ? 0.72 : kind === 'forest' ? 0.46 : 0.55)) return; // most tiles carry short grass
  // 2-3 clumps per tile wide, 3-4 close up; each clump is a few blades leaning a deterministic way.
  // At zoom 1 the ~1 px strokes read as a low-contrast grain; close up they give a soft grass texture.
  const count = near ? 3 + ((h * 17) | 0) % 2 : 2 + ((h * 13) | 0) % 2;
  const phase = hash01(x, y, 91) * 6.283;
  for (let i = 0; i < count; i++) {
    const u = 0.14 + hash01(x, y, 11 + i) * 0.72;
    const v = 0.14 + hash01(x, y, 23 + i) * 0.72;
    const p = surfPt(sx, sy, c, u, v);
    const dark = hash01(x, y, 31 + i) < 0.5;
    const len = (near ? 2.0 : 1.7) + hash01(x, y, 41 + i) * (near ? 1.8 : 1.5);
    const lean = Math.cos(phase + i) * 0.9;
    ctx.strokeStyle = dark ? pal.tuft : pal.tuftLit;
    ctx.globalAlpha = near ? 0.52 : 0.42;
    ctx.lineWidth = near ? 0.85 : 0.75;
    // narrow, nearly vertical blades (a wide fan read as tiny triangles at zoom 4)
    ctx.beginPath();
    ctx.moveTo(p[0] - 0.45, p[1]);
    ctx.lineTo(p[0] - 0.55 + lean * 0.3, p[1] - len);
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(p[0] + lean * 0.35, p[1] - len * 1.18);
    ctx.moveTo(p[0] + 0.45, p[1]);
    ctx.lineTo(p[0] + 0.55 + lean * 0.3, p[1] - len * 0.85);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // rare tiny flower
  if (kind === 'grass' && pal.flower && hash01(x, y, 53) < 0.08) {
    const p = surfPt(sx, sy, c, 0.3 + hash01(x, y, 57) * 0.4, 0.3 + hash01(x, y, 59) * 0.4);
    ctx.fillStyle = pal.flower;
    ctx.globalAlpha = 0.7;
    ctx.fillRect(p[0], p[1] - 0.5, 1.2, 1.2);
    ctx.globalAlpha = 1;
  }
}

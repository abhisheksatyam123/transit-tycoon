/**
 * Path2D procedural ground art (render-only). The meadow / water / sand / rock / snow field is a vector
 * surface, not a mosaic of baked sprites: each tile is filled with a colour that is a pure function of
 * its four CORNER vertices, and the interior is a linear gradient between those corner colours (two
 * triangles, split along the N-S diagonal like slope.js). Because every tile computes the same colour
 * at a shared vertex, adjacent tiles agree exactly along their shared edge, so there are no tile
 * seams and no tile-aligned brightness stripes, only gentle relief.
 *
 * The corner colour combines
 *  - a flat terrain palette (harmonised with canvasArt/roadArt.js + sprites/palette.js),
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
 * (bun tests) `groundArtReady()` is false and callers keep the existing pack/procedural ground.
 * Chunk cache invalidation: `onGroundStyleChange(fn)` is called on a switch (groundCache.js registers
 * `invalidate()`).
 */
import { HALF_W, HALF_H, HEIGHT_STEP as S } from '../../core/iso.js';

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
export function groundArtReady() {
  return style === 'vector' && typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/* ------------------------------------------------ campaign (history10k) palette switch
 * The Singularity campaign (state.history10k.enabled, set from the civ world
 * overlay) uses the bright Stone-Age cartoon ground: saturated greens like
 * #7a9a48/#6c8c3e, clean blue water (#2f8fd0), sandy dirt and tan rock, with no
 * winter/season desaturation. Every other game keeps the palettes below
 * untouched. Flipping the switch also notifies the ground-style listeners so
 * GroundCache invalidates its chunks and they repaint with the new palette. */
let campaignGround = false;

/** Whether the bright campaign ground palette is active. */
export function campaignGroundEnabled() { return campaignGround; }

/**
 * Switch the campaign ground palette on/off (called per frame from the civ
 * world overlay with `state.history10k?.enabled === true`; a no-op when the
 * switch already has that value, so non-campaign games never repaint).
 * @param {boolean} on
 * @returns {boolean} true when the palette actually switched
 */
export function setCampaignGround(on) {
  const next = !!on;
  if (next === campaignGround) return false;
  campaignGround = next;
  resetGroundVertexCache();
  for (const fn of listeners) fn(style);
  return true;
}

/* ------------------------------------------------------------------ palette */

/**
 * Flat ground palettes per terrain kind, harmonised with roadArt.COLORS (meadow verge #5f8f3c,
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
  snow: { base: '#eef3f8', alt: '#dfe9f1', tuft: '#d6e1ec', tuftLit: '#ffffff', flower: null, light: 0.55, tone: 0.6 },
};

/**
 * Water palette: deep open water plus two shallow bands drawn along land edges (a smooth shore
 * gradient that follows the coast, never a per-tile checker) and the foam line.
 */
export const WATER = {
  // slightly greener shallows so the shore sits with the warm meadow instead of reading cyan
  deep: '#2f6fa8', shallow: '#4587ac', shallow2: '#5092b3',
  foam: 'rgba(240,249,252,0.32)', foamGlow: 'rgba(214,238,248,0.12)',
};

/**
 * Campaign (history10k) ground palette: bright saturated cartoon greens
 * (#7a9a48/#6c8c3e), sandy-brown dirt/desert, tan rock. Used only while
 * `campaignGroundEnabled()`; snow keeps the standard palette.
 */
export const CAMPAIGN_GROUND_COLORS = {
  // Rich earthy painted meadow harmonised with assets/sprites/buildings/ PNGs & interactive groves
  grass: { base: '#799945', alt: '#6b8a3d', tuft: '#3f5b25', tuftLit: '#a8c26d', flower: '#f6ecc4', light: 1.04, tone: 1.15 },
  forest: { base: '#557333', alt: '#637f39', tuft: '#385222', tuftLit: '#8aa55a', flower: null, light: 0.94, tone: 1.15 },
  desert: { base: '#d3b67c', alt: '#c2a165', tuft: '#a8874c', tuftLit: '#f3dfae', flower: null, light: 1.05, tone: 1.15 },
  rock: { base: '#b89c70', alt: '#9f855e', scrub: '#849050', tuft: '#8d7552', tuftLit: '#dec79d', flower: null, light: 0.85, tone: 1.2 },
  snow: { base: '#eef3f8', alt: '#dfe9f1', tuft: '#d6e1ec', tuftLit: '#ffffff', flower: null, light: 0.55, tone: 0.6 },
};

/** Campaign water palette: painterly cerulean deep to warm turquoise-aqua shallows. */
export const CAMPAIGN_WATER = {
  deep: '#336b8e', shallow: '#4d8da2', shallow2: '#7cb2ba',
  foam: 'rgba(244,250,252,0.46)', foamGlow: 'rgba(208,238,246,0.22)',
};

/** Value-noise amplitude on the meadow (fraction of brightness, +-). */
export const TONE = 0.022;
/** Lambert strength per level of slope (sun from the north-west). */
export const LIGHT_K = 0.055;
/** Brightness clamp: slopes stay gentle, never hard light/dark bands. */
const LIGHT_MIN = 0.90, LIGHT_MAX = 1.095;

/** Temperate winter snow tint target (#dbe7f0) and discrete season blend tiers (0 | 0.45 | 0.85). */
export const WINTER_SNOW_HEX = '#dbe7f0';
export const WINTER_FROST_HEX = '#d8e4dc';
export const TUNDRA_OUTER_HEX = '#7b845c';
export const TUNDRA_INNER_HEX = '#a8b8b6';
const WINTER_SNOW_RGB = [0xdb, 0xe7, 0xf0];
const WINTER_FROST_RGB = [0xd8, 0xe4, 0xdc];
const TUNDRA_OUTER_RGB = [0x7b, 0x84, 0x5c];
const TUNDRA_INNER_RGB = [0xa8, 0xb8, 0xb6];
const AUTUMN_GRASS_RGB = [0x9b, 0xa4, 0x48];
const SPRING_GRASS_RGB = [0x82, 0xb8, 0x4a];
const VALID_SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);
let winterBlend = 0;
let currentSeason = 'summer';
const winterListeners = new Set();
const seasonListeners = new Set();

/** Normalize a season string to 'spring' | 'summer' | 'autumn' | 'winter'. */
export function normalizeSeason(s) {
  return typeof s === 'string' && VALID_SEASONS.has(s) ? s : 'summer';
}

/**
 * Compute discrete temperate season ('spring' | 'summer' | 'autumn' | 'winter') from game state.
 * @param {any} state
 * @returns {'spring'|'summer'|'autumn'|'winter'}
 */
export function computeSeason(state) {
  const s = state && state.state ? state.state : state;
  if (!s || typeof s !== 'object') return 'summer';
  const climate = s.climate || (s.mapgen && s.mapgen.climate) || null;
  if (climate === 'tropic' || climate === 'toyland') return 'summer';
  if (s.activeCityEvent && s.activeCityEvent.id === 'heavy_blizzard') return 'winter';
  let m = 0;
  if (s.month !== undefined && s.month !== null) {
    m = Math.floor(Number(s.month));
  } else if (s.date && s.date.month !== undefined && s.date.month !== null) {
    const dm = Math.floor(Number(s.date.month));
    m = dm === 12 ? 12 : (dm >= 0 && dm <= 11 ? dm + 1 : dm);
  } else if (typeof s.season === 'string') {
    return normalizeSeason(s.season);
  }
  if (m === 3 || m === 4 || m === 5) return 'spring';
  if (m === 6 || m === 7 || m === 8) return 'summer';
  if (m === 9 || m === 10 || m === 11) return 'autumn';
  if (m === 12 || m === 1 || m === 2) return 'winter';
  return 'summer';
}

/** Current active season ('spring' | 'summer' | 'autumn' | 'winter'). */
export function getSeason() { return currentSeason; }

/** Subscribe to season transitions (for chunk cache invalidation). */
export function onSeasonChange(fn) {
  seasonListeners.add(fn);
  return () => seasonListeners.delete(fn);
}

/** Update the active season; notifies listeners only on transition. */
export function setSeason(s) {
  const next = normalizeSeason(s);
  if (next === currentSeason) return false;
  currentSeason = next;
  resetGroundVertexCache();
  for (const fn of seasonListeners) fn(currentSeason);
  return true;
}

/** Snap any numeric blend to one of the 3 discrete tiers: 0, 0.45, or 0.85. */
export function normalizeWinterBlend(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n >= 0.65) return 0.85;
  if (n >= 0.2) return 0.45;
  return 0;
}

/**
 * Compute discrete temperate winter snow ground tint tier (`0 | 0.45 | 0.85`) from
 * `state.month` (1..12) / `state.date.month` (0..11 or 12) and `state.activeCityEvent?.id === 'heavy_blizzard'`.
 * @param {any} state
 * @returns {0 | 0.45 | 0.85}
 */
export function computeWinterBlend(state) {
  const s = state && state.state ? state.state : state;
  if (!s || typeof s !== 'object') return 0;
  const climate = s.climate || (s.mapgen && s.mapgen.climate) || null;
  if (climate === 'tropic' || climate === 'toyland') return 0;
  if (s.activeCityEvent && s.activeCityEvent.id === 'heavy_blizzard') return 0.85;
  let m = 0;
  if (s.month !== undefined && s.month !== null) {
    m = Math.floor(Number(s.month));
  } else if (s.date && s.date.month !== undefined && s.date.month !== null) {
    const dm = Math.floor(Number(s.date.month));
    m = dm === 12 ? 12 : (dm >= 0 && dm <= 11 ? dm + 1 : dm);
  }
  if (m === 12 || m === 1 || m === 2) return 0.45;
  return 0;
}

/** Current discrete temperate winter snow blend (`0 | 0.45 | 0.85`). */
export function getWinterBlend() { return winterBlend; }

/** Subscribe to discrete winter blend tier transitions (for chunk cache invalidation). */
export function onWinterBlendChange(fn) {
  winterListeners.add(fn);
  return () => winterListeners.delete(fn);
}

/** Update the active discrete winter blend tier; notifies listeners only on tier transition. */
export function setWinterBlend(v) {
  const next = normalizeWinterBlend(v);
  if (next === winterBlend) return false;
  winterBlend = next;
  resetGroundVertexCache();
  for (const fn of winterListeners) fn(winterBlend);
  return true;
}

/**
 * Apply seasonal grass harmony (spring +8% toward #82b84a, autumn +12% toward #9ba448) and
 * noise-modulated winter frost pocket blending toward `#dbe7f0` for `grass`, `forest`, and `rock`.
 */
export function blendWinterRgb(rgb, kind, blend = winterBlend, noise = 0.5, season = currentSeason, elev = 0) {
  // Campaign ground stays bright saturated green in every season (the Stone-Age
  // reference look); winter/season blends only apply to non-campaign games.
  if (campaignGround) return rgb;
  let out = rgb;
  const s = normalizeSeason(season);
  if (kind === 'grass') {
    if (s === 'autumn') out = mixRgb(out, AUTUMN_GRASS_RGB, 0.12);
    else if (s === 'spring') out = mixRgb(out, SPRING_GRASS_RGB, 0.08);
  }
  const b = normalizeWinterBlend(blend);
  if (b <= 0 || (kind !== 'grass' && kind !== 'forest' && kind !== 'rock')) return out;
  const n = Number.isFinite(noise) ? noise : 0.5;
  const elevFactor = Number.isFinite(elev) ? Math.max(0, Math.min(1, elev / 4)) : 0;
  // Temperate winter grass: frosty hilltops vs warmer dormant valleys
  if (kind === 'grass' && b === 0.45) {
    const frostWeight = Math.max(0, Math.min(1, n * 0.65 + elevFactor * 0.45));
    const frostAlpha = 0.22 + frostWeight * 0.16; // 0.22..0.38
    return mixRgb(out, WINTER_FROST_RGB, frostAlpha);
  }
  const eff = Math.max(0, Math.min(0.92, b * (0.65 + 0.7 * n + elevFactor * 0.28)));
  return mixRgb(out, WINTER_SNOW_RGB, eff);
}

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
  const blur5 = (x, y) => {
    let sum = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) sum += hAt(x + dx, y + dy);
    return sum / 25;
  };
  const blur3 = (x, y) => {
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += hAt(x + dx, y + dy);
    return sum / 9;
  };
  const s5x = (blur5(vx + 2, vy) - blur5(vx - 2, vy)) / 2;
  const s5y = (blur5(vx, vy + 2) - blur5(vx, vy - 2)) / 2;
  const s3x = (blur3(vx + 1, vy) - blur3(vx - 1, vy));
  const s3y = (blur3(vx, vy + 1) - blur3(vx, vy - 1));
  return [s5x * 0.65 + s3x * 0.35, s5y * 0.65 + s3y * 0.35];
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
  const blur5 = (x, y) => {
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
  const blur3 = (x, y) => {
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++) {
      let yy = y + dy;
      yy = yy < 0 ? 0 : yy > yMax ? yMax : yy;
      const row = yy * cw;
      for (let dx = -1; dx <= 1; dx++) {
        let xx = x + dx;
        xx = xx < 0 ? 0 : xx > xMax ? xMax : xx;
        sum += d[row + xx];
      }
    }
    return sum / 9;
  };
  const s5x = (blur5(vx + 2, vy) - blur5(vx - 2, vy)) / 2;
  const s5y = (blur5(vx, vy + 2) - blur5(vx, vy - 2)) / 2;
  const s3x = (blur3(vx + 1, vy) - blur3(vx - 1, vy));
  const s3y = (blur3(vx, vy + 1) - blur3(vx, vy - 1));
  return [s5x * 0.65 + s3x * 0.35, s5y * 0.65 + s3y * 0.35];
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
  if (campaignGround) return CAMPAIGN_GROUND_COLORS[kind] || CAMPAIGN_GROUND_COLORS.grass;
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
export function vertexColor(kind, vx, vy, gx, gy, blend = winterBlend, season = currentSeason) {
  const pal = kindColors(kind);
  const n = meadowNoise(vx, vy);
  return blendWinterRgb(paletteColor(pal, n, slopeLight(gx, gy)), kind, blend, n, season);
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
  const pal = campaignGround ? CAMPAIGN_WATER : WATER;
  return mixRgb(parseHex(pal.shallow), parseHex(pal.deep), d);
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
let cacheHeights = null, cacheStride = 0, cacheWinter = 0, cacheSeason = 'summer';

/** Palette index of the vector kinds (colours cached per vertex per kind). */
const KIND_IDX = { grass: 0, forest: 1, desert: 2, rock: 3, snow: 4 };

/** Drop the per-chunk vertex cache (called by GroundCache.startJob before a chunk build). */
export function resetGroundVertexCache() {
  vertexCache.clear();
  cacheHeights = null;
  cacheStride = 0;
  cacheWinter = winterBlend;
  cacheSeason = currentSeason;
}

/**
 * Cached {n, light, cols} of a vertex: meadow noise value, slope-light multiplier (Lambert, sun NW)
 * and the resulting per-kind colours. Reused by every tile that shares the corner.
 * @param {{cornerH:(x:number,y:number)=>number}|null} hs
 * @param {number} vx
 * @param {number} vy
 * @param {number} stride vertex-grid row stride
 * @param {number} [blend=winterBlend]
 * @param {string} [season=currentSeason]
 */
function vertexToneLight(hs, vx, vy, stride = 0, blend = winterBlend, season = currentSeason) {
  if (hs !== cacheHeights || stride !== cacheStride || blend !== cacheWinter || season !== cacheSeason) {
    vertexCache.clear();
    cacheHeights = hs;
    cacheStride = stride;
    cacheWinter = blend;
    cacheSeason = season;
  }
  const key = stride ? vy * stride + vx : (vy * 4096 + vx);
  let hit = vertexCache.get(key);
  if (hit) return hit;
  let sl = [0, 0];
  if (hs) sl = hs.data && hs.cw ? slopeOfHeights(hs, vx, vy) : softSlope((x, y) => hs.cornerH(x, y), vx, vy);
  const h = hs && typeof hs.cornerH === 'function' ? hs.cornerH(vx, vy) : 0;
  hit = {
    n: meadowNoise(vx, vy),
    light: slopeLight(sl[0], sl[1]),
    h: Number.isFinite(h) ? h : 0,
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
function cachedVertexColor(kind, tl, blend = winterBlend, season = currentSeason) {
  const idx = KIND_IDX[kind] ?? 0;
  let col = tl.cols[idx];
  if (col) return col;
  const pal = kindColors(kind);
  col = blendWinterRgb(paletteColor(pal, tl.n, tl.light), kind, blend, tl.n, season, tl.h || 0);
  tl.cols[idx] = col;
  return col;
}

/**
 * Average vertex RGB across up to 4 incident land tiles sharing corner vertex (vx, vy),
 * producing C0-continuous biome border transitions without hard diamond edges.
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {number} vx
 * @param {number} vy
 * @param {string} ownKind
 * @param {{n:number, light:number, cols:number[][]}} tl
 * @param {number} [effWinter=winterBlend]
 * @param {boolean} [snowWhite=false]
 * @param {string} [season=currentSeason]
 * @returns {number[]}
 */
/**
 * Continuous 2-tile Arctic Frostline tundra ecotone (#7b845c outer -> #a8b8b6 inner),
 * modulated by deterministic value noise so snow never meets grass along a straight seam.
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {number} vx
 * @param {number} vy
 * @param {number[]} baseRgb
 * @param {number} [light=1]
 * @returns {number[]}
 */
export function arcticFrostlineEcotone(map, vx, vy, baseRgb, light = 1) {
  const W = map.width, H = map.height, tiles = map.tiles;
  let minDist = Infinity;
  const y0 = Math.max(0, vy - 2), y1 = Math.min(H - 1, vy + 1);
  const x0 = Math.max(0, vx - 2), x1 = Math.min(W - 1, vx + 1);
  for (let ty = y0; ty <= y1; ty++) {
    const row = ty * W;
    for (let tx = x0; tx <= x1; tx++) {
      const nt = tiles[row + tx];
      if (!nt || nt.terrain !== 'snow' || isWaterTile(nt)) continue;
      const dx = vx < tx ? tx - vx : (vx > tx + 1 ? vx - (tx + 1) : 0);
      const dy = vy < ty ? ty - vy : (vy > ty + 1 ? vy - (ty + 1) : 0);
      const d = Math.hypot(dx, dy);
      if (d < minDist) minDist = d;
    }
  }
  if (minDist > 2.25) return baseRgb;
  const n = valueNoise(vx * 0.31, vy * 0.31, 61);
  const effD = minDist + (n - 0.5) * 0.85;
  if (effD >= 2.2) return baseRgb;
  const t = Math.max(0, Math.min(1, 1 - effD / 2.2));
  const st = smooth(t);
  const tundra = mixRgb(TUNDRA_OUTER_RGB, TUNDRA_INNER_RGB, st);
  const k = 1 + (light - 1) * 0.65;
  const litTundra = [tundra[0] * k, tundra[1] * k, tundra[2] * k];
  return mixRgb(baseRgb, litTundra, 0.25 + st * 0.65);
}

export function cornerBiomeColor(map, vx, vy, ownKind, tl, effWinter = winterBlend, snowWhite = false, season = currentSeason) {
  const W = map.width, H = map.height, tiles = map.tiles;
  let r = 0, g = 0, b = 0, cnt = 0, allSame = true, hasNonSnow = false;
  for (let dy = -1; dy <= 0; dy++) {
    const ty = vy + dy;
    if (ty < 0 || ty >= H) continue;
    const row = ty * W;
    for (let dx = -1; dx <= 0; dx++) {
      const tx = vx + dx;
      if (tx < 0 || tx >= W) continue;
      const nt = tiles[row + tx];
      if (!nt || isWaterTile(nt)) continue;
      let nk = nt.terrain || 'grass';
      if (nk === 'snow' && !snowWhite) nk = temperateSnowKind(map, tx, ty);
      if (nk !== 'snow') hasNonSnow = true;
      if (nk !== ownKind) allSame = false;
      const c = cachedVertexColor(nk, tl, effWinter, season);
      r += c[0]; g += c[1]; b += c[2];
      cnt++;
    }
  }
  const base = (cnt === 0 || allSame) ? cachedVertexColor(ownKind, tl, effWinter, season) : [r / cnt, g / cnt, b / cnt];
  if (snowWhite && hasNonSnow) {
    return arcticFrostlineEcotone(map, vx, vy, base, tl ? tl.light : 1);
  }
  return base;
}

/**
 * css rgb() string of a cached vertex colour (cached too: neighbouring tiles reuse it as gradient
 * stops, so a tile build does no per-colour string formatting in the common case).
 * @param {string} kind
 * @param {{cols:number[][], css:string[]}} tl
 * @param {number} [blend=winterBlend]
 * @returns {string}
 */
function cachedVertexCss(kind, tl, blend = winterBlend) {
  const idx = KIND_IDX[kind] ?? 0;
  let str = tl.css[idx];
  if (!str) { str = css(cachedVertexColor(kind, tl, blend)); tl.css[idx] = str; }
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
export function drawVectorGround(ctx, map, x, y, sx, sy, c, hs, snowWhite = false, wb = winterBlend) {
  if (!groundArtReady() || typeof ctx.createLinearGradient !== 'function') return false;
  const tile = map.tiles[y * map.width + x];
  const water = isWaterTile(tile);
  let kind = water ? 'water' : (tile.terrain || 'grass');
  if (!water && kind === 'snow' && !snowWhite) kind = temperateSnowKind(map, x, y);
  // Campaign ground never takes the winter/season desaturation pass.
  const effWinter = campaignGround || snowWhite ? 0 : normalizeWinterBlend(wb);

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
  const season = currentSeason;
  let lmin = Infinity, lmax = -Infinity;
  for (let i = 0; i < 4; i++) {
    tl[i] = vertexToneLight(hs, vx[i], vy[i], stride, effWinter, season);
    cols[i] = cornerBiomeColor(map, vx[i], vy[i], kind, tl[i], effWinter, snowWhite, season);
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

  let maxCornerDiff = 0;
  for (let i = 0; i < 4; i++) {
    const dr = Math.abs(cols[i][0] - avg[0]);
    const dg = Math.abs(cols[i][1] - avg[1]);
    const db = Math.abs(cols[i][2] - avg[2]);
    if (dr > maxCornerDiff) maxCornerDiff = dr;
    if (dg > maxCornerDiff) maxCornerDiff = dg;
    if (db > maxCornerDiff) maxCornerDiff = db;
  }

  // Flat uniform tiles take one solid fill with the average corner colour. Sloped tiles and
  // biome-border tiles (where any vertex colour differs from avg by > 2 RGB units) get the full
  // corner-interpolated triangle gradients so biome edges dissolve organically.
  const pal = kindColors(kind);
  // close-up detail LOD: scale-2 chunk rasters are used above zoom 1.1, where a denser grass grain is
  // wanted; a scale-1 raster (wide views) keeps the sparse, calm tufts. ctx.getTransform is absent in
  // the bun mocks, so tests always take the calm branch.
  const detail = typeof ctx.getTransform === 'function' && Math.abs(ctx.getTransform().a) >= 1.5 ? 2 : 1;
  if ((lmax - lmin) * Math.abs(pal.light ?? 1) <= 0.012 && maxCornerDiff <= 2) {
    ctx.beginPath();
    ctx.moveTo(N[0], N[1]); ctx.lineTo(E[0], E[1]); ctx.lineTo(Sp[0], Sp[1]); ctx.lineTo(Wp[0], Wp[1]);
    ctx.closePath();
    ctx.fillStyle = css(avg);
    ctx.fill();
    drawMicroTexture(ctx, tile, x, y, sx, sy, c, kind, detail, effWinter);
    drawTufts(ctx, tile, x, y, sx, sy, c, cols, kind, detail);
    return true;
  }

  // sloped or biome-blended: flat underlay (hides triangle seam / AA gaps) + two corner-colour gradients
  ctx.beginPath();
  ctx.moveTo(N[0], N[1]); ctx.lineTo(E[0], E[1]); ctx.lineTo(Sp[0], Sp[1]); ctx.lineTo(Wp[0], Wp[1]);
  ctx.closePath();
  ctx.fillStyle = css(avg);
  ctx.fill();

  const cN = css(cols[0]), cE = css(cols[1]);
  const cS = css(cols[2]), cW = css(cols[3]);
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

  drawMicroTexture(ctx, tile, x, y, sx, sy, c, kind, detail, effWinter);
  drawTufts(ctx, tile, x, y, sx, sy, c, cols, kind, detail);
  return true;
}

/**
 * Water: one clean flat fill plus shallow bands and a foam line drawn along land edges (clipped to the
 * tile), so the shore reads as a gentle depth gradient with no checker and no per-tile fan artefacts.
 */
/**
 * Continuous land-distance water depth (0 = shore vertex, 1 = open deep water >= 3 tiles offshore)
 * sampled at corner vertex (vx, vy) over a 3-tile radius so adjacent water tiles share exact colours.
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {number} vx
 * @param {number} vy
 * @returns {number}
 */
export function waterCornerDepth(map, vx, vy) {
  const W = map.width, H = map.height, t = map.tiles;
  const x0 = Math.max(0, vx - 3), x1 = Math.min(W - 1, vx + 2);
  const y0 = Math.max(0, vy - 3), y1 = Math.min(H - 1, vy + 2);
  let minDist = 3;
  for (let ty = y0; ty <= y1; ty++) {
    const row = ty * W;
    for (let tx = x0; tx <= x1; tx++) {
      const nt = t[row + tx];
      if (!nt || isWaterTile(nt)) continue;
      const dx = vx < tx ? tx - vx : (vx > tx + 1 ? vx - (tx + 1) : 0);
      const dy = vy < ty ? ty - vy : (vy > ty + 1 ? vy - (ty + 1) : 0);
      const d = Math.hypot(dx, dy);
      if (d === 0) return 0;
      if (d < minDist) minDist = d;
    }
  }
  return Math.max(0, Math.min(1, minDist / 3));
}

function drawWater(ctx, map, x, y, sx, sy, c, tile) {
  void tile;
  const WP = campaignGround ? CAMPAIGN_WATER : WATER;
  const N = [sx, sy - HALF_H - S * c[0]], E = [sx + HALF_W, sy - S * c[1]];
  const Sp = [sx, sy + HALF_H - S * c[2]], Wp = [sx - HALF_W, sy - S * c[3]];
  // the FILL is grown by ~0.8 px so neighbouring water tiles overlap instead of leaving AA hairlines
  // (a visible tile grid over open water); the shore bands are clipped to the same grown diamond so
  // the round caps at shared corners are not cut into visible notches.
  const kx = 1 + 0.8 / HALF_W, ky = 1 + 0.8 / HALF_H;
  const gN = [sx, sy - HALF_H * ky - S * c[0]], gE = [sx + HALF_W * kx, sy - S * c[1]];
  const gS = [sx, sy + HALF_H * ky - S * c[2]], gW = [sx - HALF_W * kx, sy - S * c[3]];

  // Smooth corner-interpolated water bathymetry (0..1 over 3-tile radius)
  const dN = waterCornerDepth(map, x, y);
  const dE = waterCornerDepth(map, x + 1, y);
  const dS = waterCornerDepth(map, x + 1, y + 1);
  const dW = waterCornerDepth(map, x, y + 1);
  const colN = waterColor(dN), colE = waterColor(dE), colS = waterColor(dS), colW = waterColor(dW);
  const avgCol = [
    (colN[0] + colE[0] + colS[0] + colW[0]) * 0.25,
    (colN[1] + colE[1] + colS[1] + colW[1]) * 0.25,
    (colN[2] + colE[2] + colS[2] + colW[2]) * 0.25,
  ];
  const depthSpan = Math.max(dN, dE, dS, dW) - Math.min(dN, dE, dS, dW);

  ctx.beginPath();
  ctx.moveTo(gN[0], gN[1]); ctx.lineTo(gE[0], gE[1]);
  ctx.lineTo(gS[0], gS[1]); ctx.lineTo(gW[0], gW[1]);
  ctx.closePath();
  ctx.fillStyle = depthSpan <= 0.01 && dN >= 0.99 ? WP.deep : css(avgCol);
  ctx.fill();

  if (depthSpan > 0.01 && typeof ctx.createLinearGradient === 'function') {
    const cN = css(colN), cE = css(colE), cS = css(colS), cW = css(colW);
    let g = triGradient(ctx, gN[0], gN[1], gE[0], gE[1], gS[0], gS[1], cN, cE, cS);
    if (g) {
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(gN[0], gN[1]); ctx.lineTo(gE[0], gE[1]); ctx.lineTo(gS[0], gS[1]); ctx.closePath(); ctx.fill();
    }
    g = triGradient(ctx, gN[0], gN[1], gW[0], gW[1], gS[0], gS[1], cN, cW, cS);
    if (g) {
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(gN[0], gN[1]); ctx.lineTo(gS[0], gS[1]); ctx.lineTo(gW[0], gW[1]); ctx.closePath(); ctx.fill();
    }
  }

  const W = map.width, H = map.height, t = map.tiles;
  const land = (nx, ny) => nx >= 0 && ny >= 0 && nx < W && ny < H && !isWaterTile(t[ny * W + nx]);
  const n = land(x, y - 1), e = land(x + 1, y), s = land(x, y + 1), w = land(x - 1, y);
  const coastal = n || e || s || w;
  const hasXform = typeof ctx.getTransform === 'function';

  ctx.save();
  // clip the bands & texture to the (grown) tile so they never bleed onto neighbouring tiles
  ctx.beginPath();
  ctx.moveTo(gN[0], gN[1]); ctx.lineTo(gE[0], gE[1]); ctx.lineTo(gS[0], gS[1]); ctx.lineTo(gW[0], gW[1]);
  ctx.closePath();
  ctx.clip();

  // deterministic depth-noise modulation dabs (fillRect keeps fill() count at 1 for unit tests)
  const dn = valueNoise(x * 0.27, y * 0.27, 19);
  for (let i = 0; i < 4; i++) {
    const pt = surfPt(sx, sy, c, 0.16 + hash01(x, y, 201 + i) * 0.68, 0.16 + hash01(x, y, 211 + i) * 0.68);
    ctx.fillStyle = (i + (dn > 0.5 ? 1 : 0)) % 2 === 0
      ? (campaignGround ? 'rgba(38, 120, 182, 0.16)' : 'rgba(26, 78, 130, 0.16)')
      : (campaignGround ? 'rgba(110, 200, 242, 0.18)' : 'rgba(68, 138, 178, 0.14)');
    ctx.fillRect(pt[0] - 4.2, pt[1] - 1.6, 8.4, 3.2);
  }

  // deterministic open-water & coastal ripple strokes (enabled on real canvas contexts)
  const hasQuad = typeof ctx.quadraticCurveTo === 'function';
  const hasArc = typeof ctx.arc === 'function';
  if (hasXform) {
    ctx.lineCap = 'round';
    if (campaignGround) {
      // Painterly curved wave glints & gentle dark troughs on campaign water
      ctx.strokeStyle = 'rgba(220, 244, 252, 0.21)';
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const pt = surfPt(sx, sy, c, 0.18 + hash01(x, y, 221 + i) * 0.64, 0.18 + hash01(x, y, 231 + i) * 0.64);
        const rw = 3.2 + hash01(x, y, 241 + i) * 3.8;
        const arch = (hash01(x, y, 251 + i) - 0.35) * 1.4;
        ctx.moveTo(pt[0] - rw, pt[1]);
        if (hasQuad) ctx.quadraticCurveTo(pt[0], pt[1] - arch, pt[0] + rw, pt[1] + 0.25);
        else ctx.lineTo(pt[0] + rw, pt[1]);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(22, 62, 92, 0.15)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      const tp = surfPt(sx, sy, c, 0.24 + hash01(x, y, 257) * 0.52, 0.24 + hash01(x, y, 259) * 0.52);
      ctx.moveTo(tp[0] - 4.2, tp[1] + 0.6);
      if (hasQuad) ctx.quadraticCurveTo(tp[0], tp[1] + 1.5, tp[0] + 4.2, tp[1] + 0.6);
      else ctx.lineTo(tp[0] + 4.2, tp[1] + 0.6);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(208, 236, 248, 0.18)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const pt = surfPt(sx, sy, c, 0.18 + hash01(x, y, 221 + i) * 0.64, 0.18 + hash01(x, y, 231 + i) * 0.64);
        const rw = 3.0 + hash01(x, y, 241 + i) * 3.5;
        ctx.moveTo(pt[0] - rw, pt[1]);
        ctx.lineTo(pt[0] + rw, pt[1] + (hash01(x, y, 251 + i) - 0.5) * 0.8);
      }
      ctx.stroke();
    }
  }

  // Campaign coastal water: multi-band shallow coastal glow, headland corner arcs & scalloped ripples
  if (campaignGround) {
    const diagLand = [
      !w && !n && land(x - 1, y - 1), // corner N
      !n && !e && land(x + 1, y - 1), // corner E
      !e && !s && land(x + 1, y + 1), // corner S
      !s && !w && land(x - 1, y + 1), // corner W
    ];
    const hasDiag = diagLand[0] || diagLand[1] || diagLand[2] || diagLand[3];
    if (!coastal && !hasDiag) { ctx.restore(); return; }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const pts4 = [N, E, Sp, Wp];
    const on4 = [n, e, s, w];
    const cy = sy - S * (c[0] + c[1] + c[2] + c[3]) / 4;

    if (coastal) {
      const chain = (pts, on) => {
        ctx.beginPath();
        if (on[0] && on[1] && on[2] && on[3]) {
          ctx.moveTo(pts[0][0], pts[0][1]);
          ctx.lineTo(pts[1][0], pts[1][1]);
          ctx.lineTo(pts[2][0], pts[2][1]);
          ctx.lineTo(pts[3][0], pts[3][1]);
          ctx.closePath();
          return;
        }
        let start = 0;
        for (let i = 0; i < 4; i++) {
          if (on[i] && !on[(i + 3) % 4]) { start = i; break; }
        }
        let drawing = false;
        for (let k = 0; k < 4; k++) {
          const i = (start + k) % 4;
          if (!on[i]) { drawing = false; continue; }
          const a = pts[i], b = pts[(i + 1) % 4];
          if (!drawing) ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          drawing = true;
        }
      };
      const edgePath = () => chain(pts4, on4);
      // Multi-band shallow coastal water glow (outer turquoise shoal -> mid aqua -> inner warm sand-aqua shelf)
      edgePath(); ctx.strokeStyle = 'rgba(104, 174, 186, 0.26)'; ctx.lineWidth = 22; ctx.stroke();
      edgePath(); ctx.strokeStyle = WP.shallow2; ctx.lineWidth = 13.5; ctx.stroke();
      edgePath(); ctx.strokeStyle = 'rgba(176, 218, 204, 0.38)'; ctx.lineWidth = 5.5; ctx.stroke();

      // Noise-modulated submerged sandbar tint along coastal water
      const shoal = valueNoise(x * 0.34, y * 0.34, 73);
      if (shoal > 0.34) {
        const shoalAlpha = +(0.10 + (shoal - 0.34) * 0.22).toFixed(3);
        edgePath();
        ctx.strokeStyle = 'rgba(166, 204, 172, ' + shoalAlpha + ')';
        ctx.lineWidth = 10;
        ctx.stroke();
      }

      // Scalloped curved shoreline foam & secondary offshore ripple
      const buildScallopPath = (insetK, amp) => {
        ctx.beginPath();
        const fPts = pts4.map((p) => [sx + (p[0] - sx) * insetK, cy + (p[1] - cy) * insetK]);
        for (let ei = 0; ei < 4; ei++) {
          if (!on4[ei]) continue;
          const prevOn = on4[(ei + 3) % 4];
          const nextOn = on4[(ei + 1) % 4];
          const a0 = fPts[ei], b0 = fPts[(ei + 1) % 4];
          const trimA = prevOn ? 0.14 : 0.03;
          const trimB = nextOn ? 0.14 : 0.03;
          const ax = a0[0] + (b0[0] - a0[0]) * trimA, ay = a0[1] + (b0[1] - a0[1]) * trimA;
          const bx = a0[0] + (b0[0] - a0[0]) * (1 - trimB), by = a0[1] + (b0[1] - a0[1]) * (1 - trimB);
          const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
          const inX = sx - mx, inY = cy - my;
          const inLen = Math.hypot(inX, inY) || 1;
          const nx = inX / inLen, ny = inY / inLen;
          const segs = 2;
          let px = ax, py = ay;
          ctx.moveTo(px, py);
          for (let k = 0; k < segs; k++) {
            const t1 = (k + 1) / segs;
            const qx = ax + (bx - ax) * t1, qy = ay + (by - ay) * t1;
            const wave = (0.55 + hash01(x, y, 281 + ei * 7 + k) * 0.75) * amp;
            const cxp = (px + qx) * 0.5 + nx * wave;
            const cyp = (py + qy) * 0.5 + ny * wave;
            if (hasQuad) ctx.quadraticCurveTo(cxp, cyp, qx, qy);
            else ctx.lineTo(qx, qy);
            px = qx; py = qy;
          }
          // Smooth curved fillet bridging inner cove corner to next active edge
          if (nextOn) {
            const nA = fPts[(ei + 1) % 4], nB = fPts[(ei + 2) % 4];
            const nx0 = nA[0] + (nB[0] - nA[0]) * 0.14;
            const ny0 = nA[1] + (nB[1] - nA[1]) * 0.14;
            const fx = b0[0] + (sx - b0[0]) * 0.08;
            const fy = b0[1] + (cy - b0[1]) * 0.08;
            if (hasQuad) ctx.quadraticCurveTo(fx, fy, nx0, ny0);
            else ctx.lineTo(nx0, ny0);
          }
        }
      };

      buildScallopPath(0.93, 1.35);
      ctx.strokeStyle = WP.foamGlow; ctx.lineWidth = 3.0; ctx.stroke();
      buildScallopPath(0.93, 1.35);
      ctx.strokeStyle = WP.foam; ctx.lineWidth = 1.25; ctx.stroke();
      if (hasXform) {
        buildScallopPath(0.82, 1.8);
        ctx.strokeStyle = 'rgba(232, 248, 254, 0.25)'; ctx.lineWidth = 0.9; ctx.stroke();
      }
    }

    // Diagonal-only headland corners: wrap concentric shallow coastal glow & delicate ripple around convex land tips
    if (hasDiag && hasArc) {
      const bands = [
        { r: 13.5, col: 'rgba(104, 174, 186, 0.24)', lw: 6.5 },
        { r: 8.0, col: 'rgba(124, 178, 186, 0.44)', lw: 5.5 },
        { r: 3.4, col: 'rgba(176, 218, 204, 0.42)', lw: 3.6 },
      ];
      for (let ci = 0; ci < 4; ci++) {
        if (!diagLand[ci]) continue;
        const cp = pts4[ci];
        for (let bi = 0; bi < bands.length; bi++) {
          ctx.strokeStyle = bands[bi].col;
          ctx.lineWidth = bands[bi].lw;
          ctx.beginPath();
          ctx.arc(cp[0], cp[1], bands[bi].r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.strokeStyle = WP.foam;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(cp[0], cp[1], 4.8, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  if (!coastal) { ctx.restore(); return; }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Chain consecutive land edges into one polyline: separate segments used to end in round caps that
  // the diamond clip cut at every tile corner (a notched / sawtooth coast). One chained stroke turns
  // those corners into round joins, and neighbouring water tiles agree on the shared vertex.
  const chain = (pts, on) => {
    ctx.beginPath();
    if (on[0] && on[1] && on[2] && on[3]) {
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[2][0], pts[2][1]);
      ctx.lineTo(pts[3][0], pts[3][1]);
      ctx.closePath();
      return;
    }
    let start = 0;
    for (let i = 0; i < 4; i++) {
      if (on[i] && !on[(i + 3) % 4]) { start = i; break; }
    }
    let drawing = false;
    for (let k = 0; k < 4; k++) {
      const i = (start + k) % 4;
      if (!on[i]) { drawing = false; continue; }
      const a = pts[i], b = pts[(i + 1) % 4];
      if (!drawing) ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      drawing = true;
    }
  };
  const edgePath = () => chain([N, E, Sp, Wp], [n, e, s, w]);
  edgePath(); ctx.strokeStyle = WP.shallow2; ctx.lineWidth = 14; ctx.stroke();
  edgePath(); ctx.strokeStyle = WP.shallow; ctx.lineWidth = 7; ctx.stroke();
  // subtle noise-modulated submerged sandbar / shoal tint along coastal water tiles (dist === 1)
  const shoal = valueNoise(x * 0.34, y * 0.34, 73);
  if (shoal > 0.34) {
    const shoalAlpha = +(0.09 + (shoal - 0.34) * 0.24).toFixed(3);
    edgePath();
    ctx.strokeStyle = `rgba(156, 192, 166, ${shoalAlpha})`;
    ctx.lineWidth = 10.5;
    ctx.stroke();
    for (let i = 0; i < 2; i++) {
      const sp = surfPt(sx, sy, c, 0.20 + hash01(x, y, 261 + i) * 0.60, 0.20 + hash01(x, y, 271 + i) * 0.60);
      ctx.fillStyle = `rgba(176, 198, 162, ${+(shoalAlpha * 0.85).toFixed(3)})`;
      ctx.fillRect(sp[0] - 4.8, sp[1] - 1.8, 9.6, 3.6);
    }
  }
  // foam: a soft glow and a crisp light line just inside the water edge
  const inset = 0.945;
  const cy = sy - S * (c[0] + c[1] + c[2] + c[3]) / 4;
  const pt = (px, py) => [sx + (px - sx) * inset, cy + (py - cy) * inset];
  const fN = pt(N[0], N[1]), fE = pt(E[0], E[1]), fS = pt(Sp[0], Sp[1]), fW = pt(Wp[0], Wp[1]);
  if (hasXform) {
    edgePath(); ctx.strokeStyle = 'rgba(88, 156, 184, 0.24)'; ctx.lineWidth = 19; ctx.stroke();
  }
  // Organic broken night-safe foam segments along land edges
  const fPts = [fN, fE, fS, fW];
  const fOn = [n, e, s, w];
  const brokenFoamPath = () => {
    ctx.beginPath();
    for (let ei = 0; ei < 4; ei++) {
      if (!fOn[ei]) continue;
      const a = fPts[ei], b = fPts[(ei + 1) % 4];
      const segs = 3;
      for (let k = 0; k < segs; k++) {
        const j0 = (hash01(x, y, 281 + ei * 11 + k) - 0.5) * 0.08;
        const j1 = (hash01(x, y, 293 + ei * 11 + k) - 0.5) * 0.08;
        const t0 = Math.max(0.02, k / segs + 0.05 + j0);
        const t1 = Math.min(0.98, (k + 1) / segs - 0.06 + j1);
        if (t1 <= t0 + 0.04) continue;
        ctx.moveTo(a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0);
        ctx.lineTo(a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1);
      }
    }
  };
  brokenFoamPath();
  ctx.strokeStyle = WP.foamGlow; ctx.lineWidth = 2.8; ctx.stroke();
  brokenFoamPath();
  ctx.strokeStyle = WP.foam; ctx.lineWidth = 1.2; ctx.stroke();
  if (hasXform) {
    // subtle secondary coastal foam flecks
    const inset2 = 0.88;
    const pt2 = (px, py) => [sx + (px - sx) * inset2, cy + (py - cy) * inset2];
    const sPts = [pt2(N[0], N[1]), pt2(E[0], E[1]), pt2(Sp[0], Sp[1]), pt2(Wp[0], Wp[1])];
    ctx.beginPath();
    for (let ei = 0; ei < 4; ei++) {
      if (!fOn[ei]) continue;
      const a = sPts[ei], b = sPts[(ei + 1) % 4];
      const t0 = 0.16 + hash01(x, y, 307 + ei) * 0.16;
      const t1 = Math.min(0.88, t0 + 0.34);
      ctx.moveTo(a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0);
      ctx.lineTo(a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1);
    }
    ctx.strokeStyle = 'rgba(232, 246, 252, 0.22)';
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Deterministic multi-frequency micro-noise / painterly dab pass on flat and sloped land tiles.
 * Uses fillRect / stroke so base polygon fill() and gradient counts stay untouched.
 */
function drawMicroTexture(ctx, tile, x, y, sx, sy, c, kind, detail, wb) {
  if (tile && (tile.road || tile.rail || tile.building)) return;
  const near = detail === 2;
  const grain = valueNoise(x * 0.24, y * 0.24, 41);
  const count = (kind === 'grass' || kind === 'forest')
    ? (near ? Math.round(4 + grain * 3) : (grain < 0.34 ? 0 : grain < 0.62 ? 2 : 4))
    : (near ? Math.round(4 + grain * 3) : Math.round(2 + grain * 3));
  if (count <= 0) return;
  ctx.save();
  if (kind === 'snow' || (wb >= 0.45 && (kind === 'grass' || kind === 'forest' || kind === 'rock'))) {
    const str = kind === 'snow' ? 1 : wb;
    for (let i = 0; i < count; i++) {
      const pt = surfPt(sx, sy, c, 0.14 + hash01(x, y, 301 + i) * 0.72, 0.14 + hash01(x, y, 311 + i) * 0.72);
      ctx.fillStyle = i % 2 === 0
        ? `rgba(197, 214, 228, ${+(0.24 * str).toFixed(3)})`
        : `rgba(244, 248, 252, ${+(0.34 * str).toFixed(3)})`;
      ctx.fillRect(pt[0] - 1.6, pt[1] - 0.6, 3.2, 1.2);
    }
    // Subtle NE-SW wind-carved sastrugi drift ribbons (shadow + leeward tint + sunlit crest)
    const ribbonCount = near ? 3 : 2;
    const pts = [];
    for (let i = 0; i < ribbonCount; i++) {
      const pt = surfPt(sx, sy, c, 0.18 + hash01(x, y, 321 + i) * 0.64, 0.18 + hash01(x, y, 331 + i) * 0.64);
      const len = 3.2 + hash01(x, y, 335 + i) * 2.4;
      pts.push([pt[0], pt[1], len]);
    }
    // Leeward shadow stroke
    ctx.strokeStyle = 'rgba(136,166,204,0.22)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const [px, py, len] = pts[i];
      ctx.moveTo(px - len + 0.5, py + len * 0.42 + 0.9);
      ctx.lineTo(px + len + 0.5, py - len * 0.42 + 0.9);
    }
    ctx.stroke();
    // Cool sculpted drift body (#c5d6e4)
    ctx.globalAlpha = +(0.52 * str).toFixed(3);
    ctx.strokeStyle = '#c5d6e4';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const [px, py, len] = pts[i];
      ctx.moveTo(px - len * 0.9, py + len * 0.38 + 0.4);
      ctx.lineTo(px + len * 0.9, py - len * 0.38 + 0.4);
    }
    ctx.stroke();
    // Sunlit sastrugi crest highlight (#f4f8fc)
    ctx.globalAlpha = +(0.68 * str).toFixed(3);
    ctx.strokeStyle = '#f4f8fc';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const [px, py, len] = pts[i];
      ctx.moveTo(px - len, py + len * 0.42);
      ctx.lineTo(px + len, py - len * 0.42);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();
    return;
  }
  if (kind === 'desert') {
    for (let i = 0; i < count; i++) {
      const pt = surfPt(sx, sy, c, 0.15 + hash01(x, y, 341 + i) * 0.7, 0.15 + hash01(x, y, 351 + i) * 0.7);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(186, 156, 92, 0.22)' : 'rgba(240, 224, 168, 0.24)';
      ctx.fillRect(pt[0] - 1.4, pt[1] - 0.5, 2.8, 1.0);
    }
    ctx.strokeStyle = 'rgba(176, 146, 82, 0.24)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let i = 0; i < 2; i++) {
      const pt = surfPt(sx, sy, c, 0.22 + hash01(x, y, 361 + i) * 0.56, 0.22 + hash01(x, y, 371 + i) * 0.56);
      ctx.moveTo(pt[0] - 3.2, pt[1]);
      ctx.lineTo(pt[0] + 3.2, pt[1] - 0.6);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (kind === 'rock') {
    for (let i = 0; i < count; i++) {
      const pt = surfPt(sx, sy, c, 0.14 + hash01(x, y, 381 + i) * 0.72, 0.14 + hash01(x, y, 391 + i) * 0.72);
      ctx.fillStyle = i % 3 === 0 ? 'rgba(184, 168, 134, 0.24)' : i % 3 === 1 ? 'rgba(98, 86, 60, 0.22)' : 'rgba(124, 124, 88, 0.20)';
      ctx.fillRect(pt[0] - 1.1, pt[1] - 0.7, 2.2, 1.4);
    }
    ctx.restore();
    return;
  }
  // grass & forest: warm/cool soil & grass-blade grain + mineral flecks
  const isForest = kind === 'forest';
  for (let i = 0; i < count; i++) {
    const pt = surfPt(sx, sy, c, 0.12 + hash01(x, y, 401 + i) * 0.76, 0.12 + hash01(x, y, 411 + i) * 0.76);
    const pick = i % 3;
    ctx.fillStyle = isForest
      ? (pick === 0 ? 'rgba(54, 88, 34, 0.22)' : pick === 1 ? 'rgba(96, 138, 62, 0.20)' : 'rgba(92, 74, 48, 0.18)')
      : (pick === 0 ? 'rgba(84, 130, 44, 0.20)' : pick === 1 ? 'rgba(154, 194, 96, 0.20)' : 'rgba(116, 98, 66, 0.16)');
    ctx.fillRect(pt[0] - 1.3, pt[1] - 0.6, 2.6, 1.2);
  }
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

/**
 * Hand-inked painterly interactive tree grove art (render-only).
 *
 * Each (species, variant, stage, season, scaleBand) grove is rasterised once
 * onto an offscreen canvas and then drawn with a single drawImage call.
 * NW sun: sunlit lobes upper-left, deep shade lower-right, SE cast shadow,
 * dark root AO at the trunk base so nothing floats. Deterministic, no Math.random.
 */

import { getStaticSprite, drawSpriteTree } from '../core/staticSprites.js';
import { onSpriteUnitsReady } from '../core/spriteAtlases.js';
import { TREES } from '../../../assets/trees/catalog.js';

const TAU = Math.PI * 2;
const INK = '#2e1c0d';
const INK2 = '#261b10';
const AO = 'rgba(28, 22, 14, 0.28)';
const CAST = 'rgba(26, 20, 14, 0.16)';
const SPR_W = 150;
const SPR_H = 150;
const ANCHOR_X = 75;
const ANCHOR_Y = 108;
const BANDS = [0.5, 0.75, 1, 1.5, 2];

const PAL = {
  oak: { hi: '#7b994c', mid: '#5a7638', lo: '#384e24' },
  pine: { hi: '#4c6d45', mid: '#334e32', lo: '#203320' },
  birch: { hi: '#94a664', mid: '#6f8248', lo: '#48592f' },
};
const SEASON_SHIFT = {
  summer: null,
  spring: { hi: '#98bf55', mid: '#6b9340', lo: '#42652b' },
  autumn: {
    oak: { hi: '#d49a3a', mid: '#b0661f', lo: '#74391a' },
    birch: { hi: '#e3c04a', mid: '#bd8f2c', lo: '#7d5a1c' },
    pine: { hi: '#5a7f45', mid: '#3a5c33', lo: '#22381f' },
  },
  winter: {
    oak: { hi: '#a9b79a', mid: '#7b8a70', lo: '#4b5646' },
    birch: { hi: '#b9c2aa', mid: '#8b9680', lo: '#5a6350' },
    pine: { hi: '#6f8f78', mid: '#466049', lo: '#26382a' },
  },
};

const MAX_SPRITE_CACHE = 128;
const cache = new Map();
const metrics = { hits: 0, misses: 0, size: 0, directDraws: 0 };

const LIVE_TREES = TREES.filter((t) => !t.legacy);
const TREE_HEIGHT = new Map(LIVE_TREES.map((t) => [t.id, t.height]));
/** Shrinks catalog heights so neighbouring crowns do not close into a wall. */
const SPRITE_TREE_SCALE = 0.9;

// Warm every live tree atlas as soon as the sprite index is in, so groves switch from painted art together.
onSpriteUnitsReady(() => {
  for (const t of LIVE_TREES) getStaticSprite('trees', t.id);
});

/* ---------------------------------------------------------------------------------------------------------------- */
/* Wind (render-only): subtle root-anchored sway from assets/trees/wind.js. No caches keyed by time: the sway is a   */
/* draw-time shear of cached art (Canvas ctx.transform / GPU per-instance shear), never a re-raster.                  */
/* ---------------------------------------------------------------------------------------------------------------- */
/** Shared wind clock (seconds) so Canvas and GPU trees agree within a frame. */
export function treeWindTime() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() / 1000 : Date.now() / 1000;
}
/** Tree wind sway disabled for now: always returns 0 (kept exported for API compatibility). */
export function treeWindShear() {
  return 0;
}
/** Below this zoom one tree's sway is under ~1/3 px, so callers may skip per-tree work (GPU path). */
export const TREE_SWAY_MIN_ZOOM = 0.6;

function instSeed(seed, idx) {
  let h = (Math.imul((seed >>> 0) ^ 0x5bd1e995, 0x27d4eb2d) + Math.imul(idx + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) || 1;
}

function coarseHash(ix, iy, salt) {
  let h = (Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(salt | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Catalog model id for one tree of a grove (assets/trees/catalog.js; same answer for Canvas and GPU).
 * Each 6x6-tile patch has a dominant model of its family; broadleaf colour accents follow the season (accentModel),
 * 'mixed' groves follow the tree's kind (oak/pine/birch) or go palm/cycad/willow on the shore, dead trees are rare,
 * and the frosted pine appears only when season is 'winter'. Deterministic.
 */
export function groveTreeModel(species, kind, seed, idx, tx = null, ty = null, shore = false, season = 'summer') {
  const s = instSeed(seed, idx);
  const r = (s >>> 8) % 100;
  const hasPos = Number.isFinite(tx) && Number.isFinite(ty);
  const patchX = hasPos ? Math.floor(tx / 6) : ((seed >>> 16) & 15);
  const patchY = hasPos ? Math.floor(ty / 6) : ((seed >>> 20) & 15);
  const patchR = coarseHash(patchX, patchY, 71);

  if (species === 'mixed' && shore) {
    // Each shore patch leans to palm or willow, with cycads mixed in.
    if (patchR < 0.55) return r < 62 ? 'tropical_palm' : r < 88 ? 'primeval_cycad_palm' : 'drooping_willow';
    return r < 68 ? 'drooping_willow' : r < 86 ? 'tropical_palm' : 'primeval_cycad_palm';
  }
  const family = species === 'mixed' ? kind : species;
  // Snags: about 1 tree in 80, none in birch stands.
  if (family !== 'birch' && h01(s, 1900) < 0.012) return (s & 1) ? 'dead_gnarled_tree' : 'twisted_dead_tree';
  const lead = (patchR < 0.5) === (r < 78);
  if (family === 'pine') {
    if (season === 'winter' && h01(s, 1901) < 0.75) return 'frosted_snow_pine';
    return lead ? 'tall_pine_conifer' : 'deep_green_pine';
  }
  if (family === 'birch') return lead ? 'birch_tree' : 'pale_silver_birch';
  if (shore && h01(s, 1902) < 0.3) return 'drooping_willow';
  const accent = accentModel(seed, idx, tx, ty, patchX, patchY, r, season);
  return accent || (lead ? 'ancient_oak_tree' : 'lush_emerald_oak');
}

/**
 * Colour accent for one broadleaf tree, or null. Autumn (golden/maple) and spring (cherry) get clustered 4x4-tile
 * pockets. Summer has only lone trees: at most one per grove, on every other tile each way so two groves never touch.
 */
function accentModel(seed, idx, tx, ty, patchX, patchY, r, season) {
  const hasPos = Number.isFinite(tx) && Number.isFinite(ty);
  if (season === 'autumn' || season === 'spring') {
    const ax = hasPos ? Math.floor(tx / 4) : patchX;
    const ay = hasPos ? Math.floor(ty / 4) : patchY;
    if (coarseHash(ax, ay, 131) <= 0.78 || r >= 65) return null;
    if (season === 'spring') return 'pink_cherry_blossom';
    return coarseHash(ax, ay, 197) < 0.55 ? 'golden_autumn_oak' : 'crimson_red_maple';
  }
  if (season !== 'summer' || (hasPos && ((tx | ty) & 1))) return null;
  if (h01(seed, 1910) >= (hasPos ? 0.048 : 0.012) || idx !== (seed >>> 3) % 3) return null;
  const c = h01(seed, 1911);
  return c < 0.5 ? 'golden_autumn_oak' : c < 0.75 ? 'crimson_red_maple' : 'pink_cherry_blossom';
}

function h01(seed, salt) {
  let h = (Math.imul((seed ^ salt) | 0, 0x27d4eb2d) ^ (salt << 7)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

function palFor(kind, season) {
  const s = SEASON_SHIFT[season];
  if (!s) return PAL[kind];
  if (s[kind]) return s[kind];
  return kind === 'pine' ? PAL.pine : s;
}

function ell(ctx, x, y, rx, ry, fill, rot) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot || 0, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

function groundAO(ctx, bx, by, r) {
  ell(ctx, bx + r * 0.75, by + r * 0.2, r * 1.9, r * 0.62, CAST, -0.12);
  ell(ctx, bx, by + 1, r * 1.15, r * 0.36, AO);
  ell(ctx, bx - 0.5, by + 0.5, r * 0.68, r * 0.22, 'rgba(24, 18, 12, 0.22)');
}

function groundSprigs(ctx, bx, by, seed, n, scale = 1) {
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const a = h01(seed, 1400 + i) * TAU;
    const d = (6 + h01(seed, 1440 + i) * 18) * scale;
    const x = bx + Math.cos(a) * d;
    const y = by + 2 + Math.sin(a) * d * 0.42;
    const h = (3.2 + h01(seed, 1480 + i) * 2.8) * scale;
    ctx.strokeStyle = i % 3 === 0 ? '#4d6a2e' : '#3d5824';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(x - 1.2, y);
    ctx.quadraticCurveTo(x - 2.0, y - h * 0.6, x - 2.4, y - h * 0.9);
    ctx.moveTo(x + 1.0, y);
    ctx.quadraticCurveTo(x + 1.7, y - h * 0.55, x + 2.1, y - h * 0.85);
    ctx.stroke();
    ctx.strokeStyle = i % 2 === 0 ? '#7fa04e' : '#6f8f42';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 0.2, y - h * 0.6, x + 0.5, y - h * 1.1);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

function mossBed(ctx, bx, by, rx, ry, seed) {
  ell(ctx, bx, by + 4, rx, ry, 'rgba(66, 86, 38, 0.24)', -0.08);
  ell(ctx, bx - rx * 0.22, by + 3, rx * 0.58, ry * 0.62, 'rgba(54, 72, 30, 0.20)', 0.12);
  if (h01(seed, 1520) > 0.35) {
    ell(ctx, bx + rx * 0.28, by + 5, rx * 0.42, ry * 0.48, 'rgba(84, 70, 42, 0.18)', -0.15);
  }
}

function litter(ctx, bx, by, seed, pal, n) {
  for (let i = 0; i < n; i++) {
    const a = h01(seed, 900 + i) * TAU;
    const d = 5 + h01(seed, 940 + i) * 11;
    ell(ctx, bx + Math.cos(a) * d, by + 1 + Math.sin(a) * d * 0.4, 1.3, 0.7, i % 3 === 0 ? '#6a5a2a' : pal.mid);
  }
}

function roots(ctx, bx, by, w) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.fillStyle = '#4a3220';
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(bx + d * w * 0.4, by - 4);
    ctx.quadraticCurveTo(bx + d * w * 1.1, by - 1, bx + d * w * 1.7, by + 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(bx + w * 0.3, by - 3);
  ctx.quadraticCurveTo(bx + w * 0.8, by + 2, bx + w * 1.2, by + 4);
  ctx.stroke();
}

function trunk(ctx, bx, by, h, w, bark, birch) {
  roots(ctx, bx, by, w);
  ctx.beginPath();
  ctx.moveTo(bx - w * 1.1, by + 1);
  ctx.quadraticCurveTo(bx - w * 0.5, by - 4, bx - w * 0.5, by - h);
  ctx.lineTo(bx + w * 0.5, by - h);
  ctx.quadraticCurveTo(bx + w * 0.5, by - 4, bx + w * 1.1, by + 1);
  ctx.closePath();
  ctx.fillStyle = bark;
  ctx.fill();
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = 'rgba(30, 18, 8, 0.35)';
  ctx.fillRect(bx + w * 0.1, by - h, w * 0.4, h - 2);
  if (birch) {
    ctx.fillStyle = INK2;
    for (let i = 0; i < 5; i++) ctx.fillRect(bx - w * 0.4 + (i % 2) * w * 0.5, by - 6 - i * (h / 6), w * 0.4, 1.4);
  }
}

function scallop(ctx, x, y, r, n, seed, squash) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU;
    const a1 = ((i + 1) / n) * TAU;
    const rr = r * (0.9 + h01(seed, 300 + i) * 0.2);
    const x0 = x + Math.cos(a0) * rr;
    const y0 = y + Math.sin(a0) * rr * squash;
    const x1 = x + Math.cos(a1) * rr;
    const y1 = y + Math.sin(a1) * rr * squash;
    const am = (a0 + a1) / 2;
    const bump = rr * (1.28 + h01(seed, 330 + i) * 0.12);
    if (i === 0) ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x + Math.cos(am) * bump, y + Math.sin(am) * bump * squash, x1, y1);
  }
  ctx.closePath();
}

function lobe(ctx, x, y, r, pal, seed) {
  const sd = (seed || 0) + Math.round(x * 3 + y * 5);
  const n = 9;
  // layered shadow underside, SE-offset
  scallop(ctx, x + r * 0.12, y + r * 0.14, r * 0.95, n, sd, 0.85);
  ctx.fillStyle = pal.lo;
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = INK;
  ctx.stroke();
  // mid-tone body
  scallop(ctx, x - r * 0.08, y - r * 0.08, r * 0.78, 8, sd + 7, 0.82);
  ctx.fillStyle = pal.mid;
  ctx.fill();
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = 'rgba(38, 27, 16, 0.55)';
  ctx.stroke();
  // recessed branch-gap pockets
  for (let i = 0; i < 3; i++) {
    const a = 0.6 + i * 1.9 + h01(sd, 400 + i);
    ell(ctx, x + Math.cos(a) * r * 0.35 + r * 0.1, y + Math.sin(a) * r * 0.3 + r * 0.2, r * 0.16, r * 0.1, 'rgba(30, 20, 10, 0.55)', a);
  }
  // sunlit NW leafy tufts
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * (1.0 + i * 0.16) + h01(sd, 420 + i) * 0.3;
    const d = r * (0.3 + h01(sd, 440 + i) * 0.25);
    scallop(ctx, x + Math.cos(a) * d - r * 0.1, y + Math.sin(a) * d * 0.85 - r * 0.1, r * 0.2, 5, sd + i, 0.8);
    ctx.fillStyle = pal.hi;
    ctx.fill();
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = 'rgba(38, 27, 16, 0.5)';
    ctx.stroke();
  }
}

function oakTree(ctx, bx, by, s, seed, pal) {
  groundAO(ctx, bx, by, 8 * s);
  const th = 22 * s;
  trunk(ctx, bx, by, th, 3.6 * s, '#6b4a2b', false);
  const cy = by - th - 8 * s;
  lobe(ctx, bx + 8 * s, cy + 5 * s, 11 * s, pal, seed);
  lobe(ctx, bx - 9 * s, cy + 4 * s, 11 * s, pal, seed + 1);
  lobe(ctx, bx + 1 * s, cy - 6 * s, 14 * s, pal, seed + 2);
}

function birchTree(ctx, bx, by, s, seed, pal) {
  groundAO(ctx, bx, by, 6 * s);
  const th = 32 * s;
  trunk(ctx, bx, by, th, 2.4 * s, '#d8ccb4', true);
  const cy = by - th - 4 * s;
  lobe(ctx, bx + 5 * s, cy + 6 * s, 8 * s, pal, seed);
  lobe(ctx, bx - 6 * s, cy + 3 * s, 8 * s, pal, seed + 1);
  lobe(ctx, bx, cy - 5 * s, 9 * s, pal, seed + 2);
}

function pineTree(ctx, bx, by, s, seed, pal) {
  groundAO(ctx, bx, by, 6.5 * s);
  const th = 12 * s;
  trunk(ctx, bx, by, th, 2.6 * s, '#5c3d24', false);
  for (let i = 0; i < 4; i++) {
    const w = (17 - i * 3.4) * s;
    const y = by - th + 2 * s - i * 11 * s;
    ctx.beginPath();
    ctx.moveTo(bx, y - 15 * s);
    ctx.lineTo(bx + w, y);
    ctx.quadraticCurveTo(bx, y + 4 * s, bx - w, y);
    ctx.closePath();
    ctx.fillStyle = pal.lo;
    ctx.fill();
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx, y - 15 * s);
    ctx.lineTo(bx - w, y);
    ctx.quadraticCurveTo(bx - w * 0.3, y + 2 * s, bx - w * 0.05, y);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? pal.mid : pal.hi;
    ctx.fill();
  }
}

function bush(ctx, x, y, r, pal) {
  ell(ctx, x + r * 0.5, y + 1, r * 1.3, r * 0.4, CAST);
  ell(ctx, x, y - r * 0.3, r, r * 0.7, pal.mid);
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ell(ctx, x - r * 0.3, y - r * 0.55, r * 0.55, r * 0.35, pal.hi);
}

function stump(ctx, bx, by, r, fresh) {
  groundAO(ctx, bx, by, r * 1.3);
  const h = r * 0.9;
  ctx.beginPath();
  ctx.moveTo(bx - r, by - h);
  ctx.lineTo(bx - r * 1.15, by);
  ctx.quadraticCurveTo(bx, by + r * 0.6, bx + r * 1.15, by);
  ctx.lineTo(bx + r, by - h);
  ctx.closePath();
  ctx.fillStyle = '#5a3d24';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ell(ctx, bx, by - h, r, r * 0.5, fresh ? '#e0c28a' : '#b79866');
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = 'rgba(90, 55, 25, 0.8)';
  for (const k of [0.65, 0.35]) {
    ctx.beginPath();
    ctx.ellipse(bx, by - h, r * k, r * k * 0.5, 0, 0, TAU);
    ctx.stroke();
  }
}

function chips(ctx, bx, by, seed, n) {
  for (let i = 0; i < n; i++) {
    const x = bx + (h01(seed, 1200 + i) - 0.5) * 36;
    const y = by + 2 + (h01(seed, 1250 + i) - 0.3) * 10;
    ell(ctx, x, y, 2.2, 1, '#d9bd84', h01(seed, 1300 + i) * 3);
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
}

function fallenBranch(ctx, x, y) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.4;
  ctx.beginPath();
  ctx.moveTo(x - 10, y + 1);
  ctx.lineTo(x + 10, y - 2);
  ctx.stroke();
  ctx.strokeStyle = '#7a5532';
  ctx.lineWidth = 2.6;
  ctx.stroke();
}

function axeMark(ctx, x, y) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 7, y - 5);
  ctx.stroke();
  ell(ctx, x + 7, y - 5, 2.6, 1.6, '#8c9298', -0.6);
  ctx.lineWidth = 1;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

const MIX_PAIRS = [
  ['oak', 'pine'],
  ['oak', 'birch'],
  ['pine', 'birch'],
  ['pine', 'oak'],
];

function kindAt(species, seed, i) {
  if (species === 'mixed') {
    const pair = MIX_PAIRS[Math.floor(h01(seed, 50) * MIX_PAIRS.length)];
    return pair[i % 2];
  }
  return species;
}

function treeOf(ctx, kind, x, y, s, seed, season) {
  const pal = palFor(kind, season);
  if (kind === 'pine') pineTree(ctx, x, y, s, seed, pal);
  else if (kind === 'birch') birchTree(ctx, x, y, s, seed, pal);
  else oakTree(ctx, x, y, s, seed, pal);
}

const LAYOUTS = [
  [[-16, -6, 0.95], [14, -3, 1.0], [0, 8, 1.1]],
  [[-10, -8, 1.0], [10, 2, 1.05], [-6, 9, 0.85]],
  [[0, -7, 1.1], [-17, 5, 0.9], [15, 7, 0.95]],
  [[-14, 0, 1.05], [4, -9, 0.95], [16, 6, 0.9]],
];

function crownTop(kind, y, sc) {
  if (kind === 'pine') return y - 12 * sc + 2 * sc - 33 * sc - 15 * sc;
  if (kind === 'birch') return y - 32 * sc - 4 * sc - 5 * sc - 9 * sc * 1.35;
  return y - 22 * sc - 8 * sc - 6 * sc - 14 * sc * 1.35;
}

/** Local-px y of the tallest crown tip (negative = above the anchor) for a sprite; 0 for felled stumps. */
export function crownApexY(species, variant, stage, shore = false) {
  if (stage <= 0) return 0;
  const seed = variant * 7919 + 13;
  const base = LAYOUTS[variant % LAYOUTS.length];
  const lay = shore ? base.map((t) => [t[0] * 0.7, t[1] * 0.8, t[2]]) : base;
  const items = lay.map((t, i) => ({ x: t[0], y: t[1], s: t[2], k: kindAt(species, seed, i) })).sort((a, b) => a.y - b.y);
  const n = stage === 3 ? 3 : stage === 2 ? 2 : 1;
  let top = 0;
  for (let i = 0; i < n; i++) {
    const t = items[i];
    const sc = stage === 1 ? t.s * 0.75 : stage === 2 && i === 1 ? t.s * 0.9 : t.s;
    top = Math.min(top, crownTop(t.k, t.y, sc));
  }
  return top;
}

/**
 * Sprite trees drawn for a grove: a fixed per-grove density (1-3 at full stage, fewer in pine stands) that drops as
 * the grove is chopped. Drawing only: wood amounts and stages are untouched.
 */
function spriteTreeCount(species, groveSeed, stage) {
  const d = h01(groveSeed, 1920);
  const [one, two] = species === 'pine' ? [0.65, 0.97] : [0.45, 0.92];
  const full = d < one ? 1 : d < two ? 2 : 3;
  return Math.max(1, full - (3 - Math.min(3, stage)));
}

/**
 * A4a: per-tree instances of a grove, in layout slots of paintSprite (back to front; a lower stage keeps a prefix).
 * Returns [{ x, y, h, kind, idx, model, frame, swaySeed }] in grove local px: x/y = trunk base, h = base-to-crown-apex
 * height (the model's catalog height), kind = procedural kind, idx = layout slot, model = catalog tree id
 * (groveTreeModel), frame = SPRITE yaw variant (wraps over the baked frames), swaySeed = per-tree wind seed.
 * `groveSeed` (the grove's full uint32 seed) only feeds model/frame/wind choice; defaults to `variant`.
 */
export function treeInstances(species, variant, stage, shore = false, groveSeed = variant, tx = null, ty = null, season = 'summer') {
  if (!(stage > 0)) return [];
  const seed = variant * 7919 + 13;
  const gs = Number.isFinite(groveSeed) ? groveSeed >>> 0 : variant;
  const base = LAYOUTS[variant % LAYOUTS.length];
  const lay = shore ? base.map((t) => [t[0] * 0.7, t[1] * 0.8, t[2]]) : base;
  const items = lay.map((t, i) => ({ x: t[0], y: t[1], s: t[2], k: kindAt(species, seed, i), i })).sort((a, b) => a.y - b.y);
  // Some groves are young: one small tree, which opens real gaps in the middle of a forest.
  const young = h01(gs, 1923) < 0.3;
  const n = young ? 1 : spriteTreeCount(species, gs, stage);
  const groveScale = young ? SPRITE_TREE_SCALE * 0.65 : SPRITE_TREE_SCALE;
  // Loosen the tile grid so ground shows between groves: spread the slots and shift the whole grove a little.
  const jx = shore ? 0 : (h01(gs, 1921) - 0.5) * 24;
  const jy = shore ? 0 : (h01(gs, 1922) - 0.5) * 12;
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = items[i];
    const sizeVar = 0.85 + h01(gs, 600 + t.i * 17) * 0.3;
    const sc = (stage === 1 ? t.s * 0.78 : stage === 2 && i === 1 ? t.s * 0.92 : t.s) * sizeVar;
    const model = groveTreeModel(species, t.k, gs, t.i, tx, ty, shore, season);
    out.push({
      x: t.x * 1.15 + jx, y: t.y * 1.1 + jy, h: TREE_HEIGHT.get(model) * sc * groveScale, kind: t.k, idx: t.i,
      model, frame: variant + t.i, swaySeed: (gs + t.i * 7919) >>> 0,
    });
  }
  return out;
}

/**
 * SPRITE sprites for every standing tree of a grove, or null unless ALL are ready (a grove never mixes SPRITE and painted
 * trees; it keeps the painted art until the last needed atlas has loaded, or for good when one is missing). Starts loads
 * as a side effect (never blocks).
 */
export function groveSprites(insts) {
  if (!insts.length) return null;
  let out = null;
  let ready = true;
  for (let i = 0; i < insts.length; i++) {
    const t = insts[i];
    const s = getStaticSprite('trees', t.model, t.frame);
    if (!s) { ready = false; continue; }
    (out || (out = []))[i] = s;
  }
  return ready ? out : null;
}

function paintSprite(ctx, species, variant, stage, season, shore, shadowPull = false, noTrees = false) {
  const seed = variant * 7919 + 13;
  const lay = shore ? LAYOUTS[variant % LAYOUTS.length].map((t) => [t[0] * 0.7, t[1] * 0.8, t[2]]) : LAYOUTS[variant % LAYOUTS.length];
  const pal = palFor(species === 'mixed' ? 'oak' : species, season);
  const kinds = lay.map((_, i) => kindAt(species, seed, i));
  if (shore && shadowPull) ell(ctx, 1, 4, 28 * 0.65, 9, CAST, -0.1);
  else if (shore) ell(ctx, 6, 5, 28, 11, CAST, -0.1);
  else ell(ctx, 12, 6, 36, 14, CAST, -0.1);
  if (stage <= 0) {
    mossBed(ctx, 0, 3, shore ? 22 : 28, shore ? 9 : 11, seed);
    groundSprigs(ctx, 0, 5, seed, shore ? 4 : 6, 0.9);
    stump(ctx, shore ? -6 : -9, 3, 7.2, false);
    stump(ctx, shore ? 7 : 11, 8, 5.5, false);
    litter(ctx, 0, 4, seed, pal, 6);
    chips(ctx, 0, 6, seed, 5);
    if (!shore) axeMark(ctx, 15, 2);
    return;
  }
  const items = lay.map((t, i) => ({ x: t[0], y: t[1], s: t[2], k: kinds[i] })).sort((a, b) => a.y - b.y);
  mossBed(ctx, 0, 3, shore ? 26 : 36, shore ? 10 : 14, seed);
  if (stage === 3) {
    if (!noTrees) for (const t of items) treeOf(ctx, t.k, t.x, t.y, t.s, seed, season);
    if (!shore) {
      bush(ctx, -21, 9, 5.2, pal);
      bush(ctx, 21, 10, 4.6, pal);
      if (h01(seed, 711) > 0.35) bush(ctx, -2, 13, 3.8, pal);
    }
    groundSprigs(ctx, 0, 8, seed, shore ? 4 : 7, 1.0);
    litter(ctx, 0, 6, seed, pal, 14);
  } else if (stage === 2) {
    if (!noTrees) {
      treeOf(ctx, kinds[0], items[0].x, items[0].y, items[0].s, seed, season);
      treeOf(ctx, kinds[1], items[1].x, items[1].y, items[1].s * 0.9, seed, season);
    }
    stump(ctx, items[2].x, items[2].y + 2, 7, true);
    litter(ctx, 0, 6, seed, pal, 8);
    chips(ctx, items[2].x, items[2].y + 3, seed, 7);
  } else {
    if (!noTrees) treeOf(ctx, kinds[0], items[0].x + 4, items[0].y, items[0].s * 0.75, seed, season);
    stump(ctx, shore ? -9 : -14, 8, 6.5, true);
    stump(ctx, shore ? 8 : 12, 9, 6, false);
    if (!shore) fallenBranch(ctx, -2, 12);
    litter(ctx, 0, 6, seed, pal, 6);
    chips(ctx, 0, 8, seed, 7);
  }
}

function makeCanvas(w, h) {
  try {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined' && document.createElement) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }
  } catch {
    /* fall through */
  }
  return null;
}

function bandOf(zoom) {
  let best = BANDS[0];
  for (const b of BANDS) if (Math.abs(b - zoom) < Math.abs(best - zoom)) best = b;
  return best;
}

function getSprite(species, variant, stage, season, band, shore, pull = false, ground = false) {
  const key = species + '|' + variant + '|' + stage + '|' + season + '|' + band + (shore ? '|s' : '') + (pull ? 'p' : '') + (ground ? '|g' : '');
  const hit = cache.get(key);
  if (hit) {
    // refresh LRU order
    cache.delete(key);
    cache.set(key, hit);
    metrics.hits++;
    return hit;
  }
  metrics.misses++;
  const dpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 1 ? Math.min(2, devicePixelRatio) : 1;
  const k = band * dpr;
  const cv = makeCanvas(Math.ceil(SPR_W * k), Math.ceil(SPR_H * k));
  const c2 = cv && cv.getContext ? cv.getContext('2d') : null;
  if (!c2) return null;
  c2.scale(k, k);
  c2.translate(ANCHOR_X, ANCHOR_Y);
  c2.lineJoin = 'round';
  paintSprite(c2, species, variant, stage, season, shore, pull, ground);
  const spr = { canvas: cv, k, w: SPR_W, h: SPR_H };
  cache.set(key, spr);
  if (cache.size > MAX_SPRITE_CACHE) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  metrics.size = cache.size;
  return spr;
}

function normStage(grove) {
  if (Number.isFinite(grove.stage)) return Math.max(0, Math.min(3, Math.round(grove.stage)));
  const max = grove.maxAmount > 0 ? grove.maxAmount : 0;
  if (!max) return 3;
  const p = (grove.amount || 0) / max;
  return p > 0.66 ? 3 : p > 0.33 ? 2 : p > 0 ? 1 : 0;
}

/**
 * Inland nudge (local px) for a shoreline grove. Bits: 1 = ty-1 (screen up-right), 2 = tx+1 (down-right),
 * 4 = ty+1 (down-left), 8 = tx-1 (up-left); iso axes from renderer/core/iso.js tileToScreen.
 */
export function shoreOffset(mask) {
  let x = 0;
  let y = 0;
  if (mask & 1) { x -= 7; y += 3.5; }
  if (mask & 2) { x -= 7; y -= 3.5; }
  if (mask & 4) { x += 7; y -= 3.5; }
  if (mask & 8) { x += 7; y += 3.5; }
  if (mask & 16) { x -= 4; y += 2; }
  if (mask & 32) { x -= 4; y -= 2; }
  if (mask & 64) { x += 4; y -= 2; }
  if (mask & 128) { x += 4; y += 2; }
  return { x, y };
}

function ring(ctx, r, fill, stroke, lw) {
  ctx.beginPath();
  ctx.ellipse(0, 2, r, r * 0.5, 0, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

/**
 * Normalised render look of a grove (shared by the Canvas path and the GPU instancer path in civWorldLayer).
 * @returns {{species:string, seed:number, variant:number, stage:number, season:string, mask:number, shore:boolean, pull:boolean}}
 */
export function groveLook(grove, opts = {}) {
  const species = PAL[grove.species] || grove.species === 'mixed' ? grove.species : 'oak';
  const seed = Number.isFinite(grove.seed) ? grove.seed >>> 0 : 0;
  const mask = (opts.waterMask | 0) & 255;
  return {
    species, seed, variant: seed % 4, stage: normStage(grove),
    season: SEASON_SHIFT[opts.season] !== undefined ? opts.season : 'summer',
    mask, shore: mask !== 0, pull: (mask & (2 | 4 | 32)) !== 0,
    // Materialised (being harvested) groves are resources carrying treeTileX/Y: same position, same trees.
    tx: Number.isFinite(grove.tx) ? grove.tx : Number.isFinite(grove.treeTileX) ? grove.treeTileX : null,
    ty: Number.isFinite(grove.ty) ? grove.ty : Number.isFinite(grove.treeTileY) ? grove.treeTileY : null,
  };
}

/** Painted ground layer of a grove (cast shadow, stumps, litter, bushes; no standing trees), cached per look/band. */
export function groveGroundSprite(look, zoom) {
  return getSprite(look.species, look.variant, look.stage, look.season, bandOf(zoom), look.shore, look.pull, true);
}

/** Painted sprite canvas layout: anchor (grove base) inside the SPR_W x SPR_H local-px canvas. */
export const TREE_SPRITE_LAYOUT = Object.freeze({ w: SPR_W, h: SPR_H, anchorX: ANCHOR_X, anchorY: ANCHOR_Y });

/**
 * Draw one grove with its base at screen (sx, sy).
 * Standing trees sway gently in the wind about their own root (assets/trees/wind.js): SPRITE trees per tree (model,
 * yaw frame and phase per tree), the painted fallback grove as one subtle shear about its base. The sway is a draw-time
 * transform only; cached art is never re-rasterised per frame.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx
 * @param {number} sy
 * @param {number} zoom
 * @param {{species?:string, stage?:number, seed?:number, amount?:number, maxAmount?:number}} grove
 * @param {{hovered?:boolean, selected?:boolean, showBar?:boolean, waterMask?:number, season?:string,
 *   time?:number, still?:boolean, part?:'ground'}} [opts] time = wind clock seconds (default treeWindTime());
 *   still = no sway (bakes); part 'ground' = only the painted ground layer (GPU per-tree path).
 */
export function drawInteractiveTreeGrove(ctx, sx, sy, zoom, grove, opts = {}) {
  if (!ctx || !grove || !(zoom > 0) || !Number.isFinite(sx) || !Number.isFinite(sy)) return;
  const look = groveLook(grove, opts);
  const { species, seed, variant, stage, season, mask, shore, pull, tx, ty } = look;
  const groundOnly = opts.part === 'ground';
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(zoom, zoom);
  if (shore) {
    const o = shoreOffset(mask);
    ctx.translate(o.x, o.y);
  }
  if (groundOnly) {
    const g = groveGroundSprite(look, zoom);
    if (g) ctx.drawImage(g.canvas, -ANCHOR_X, -ANCHOR_Y, g.w, g.h);
    ctx.restore();
    return;
  }
  if (opts.hovered && !opts.selected) {
    ring(ctx, 37, 'rgba(244, 214, 140, 0.28)', 'rgba(244, 214, 140, 0.7)', 1.5);
  }
  if (opts.selected) {
    ring(ctx, 37, 'rgba(255, 224, 140, 0.22)', INK, 4);
    ring(ctx, 37, null, '#f2c85a', 2.2);
  }
  // SPRITE static trees (trees/<catalog id>) per grove instance over the painted ground layer (stumps/litter/shadow);
  // the painted grove stays until every needed atlas is ready.
  const insts = stage > 0 ? treeInstances(species, variant, stage, shore, seed, tx, ty, season) : [];
  const spriteS = groveSprites(insts);
  if (spriteS) {
    const g = groveGroundSprite(look, zoom);
    if (g) ctx.drawImage(g.canvas, -ANCHOR_X, -ANCHOR_Y, g.w, g.h);
    for (let i = 0; i < insts.length; i++) {
      const t = insts[i];
      ctx.save();
      ctx.translate(t.x, t.y);
      drawSpriteTree(ctx, spriteS[i], t.h);
      ctx.restore();
    }
  } else {
    const spr = getSprite(species, variant, stage, season, bandOf(zoom), shore, pull);
    if (spr) {
      ctx.drawImage(spr.canvas, -ANCHOR_X, -ANCHOR_Y, spr.w, spr.h);
    } else {
      metrics.directDraws++;
      ctx.lineJoin = 'round';
      paintSprite(ctx, species, variant, stage, season, shore, pull);
    }
  }
  const max = grove.maxAmount > 0 ? grove.maxAmount : 0;
  const amt = Number(grove.amount) || 0;
  if (max > 0 && stage > 0 && amt > 0 && (opts.hovered || opts.selected || opts.showBar)) {
    const p = Math.max(0, Math.min(1, amt / max));
    const apex = spriteS ? Math.min(...insts.map((t) => t.y - t.h)) : crownApexY(species, variant, stage, shore);
    const y = Math.round(apex) - 13;
    ctx.fillStyle = 'rgba(38, 27, 16, 0.75)';
    ctx.fillRect(-15, y, 30, 4);
    ctx.fillStyle = '#c9a24a';
    ctx.fillRect(-14, y + 1, 28 * p, 2);
  }
  ctx.restore();
}

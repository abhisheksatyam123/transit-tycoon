/**
 * SVG-authored tree art (render-only). Forest-tile trees are described as small SVG scenes in sprite
 * space (origin = tree base on the tile plane, y up = negative) and rasterised synchronously with
 * `new Path2D(d)` into a sprite canvas (`sprites/canvas.js` makeSprite) — the same approach as
 * svg/roadSvg.js and svg/buildingSvg.js: no <img> decoding, no per-frame path building.
 *
 * Design: flat-shaded, crisp 1px darker outlines, soft elliptical ground shadows, palette harmonised
 * with the road art (`COLORS.median` green family) and the forest ground. Three temperate archetypes —
 * deciduous (2-3 overlapping round canopy blobs + top-left highlight + bottom-right shade, thin brown
 * trunk), conifer (stacked shaded triangles) and a low toyland puff — plus the climate variants the
 * classic renderer supports: snow-capped conifers (sub-arctic, snow density >= 2, matching
 * pack/trees.js) and tropical palms / desert cacti (tropic zones, matching pack/trees.js). Variants are
 * deterministic per tile hash, so only the look changes; placement/count reuse the classic OpenTTD
 * layout (`treeSlots()` in pack/trees.js).
 *
 * Style switch mirrors roads/houses: `treeStyle()` / `setTreeStyle('vector'|'classic')`, persisted in
 * localStorage key `tt.treeStyle`, default 'vector'. Without Path2D (bun tests) or in classic mode
 * `drawVectorTrees()` returns false and the caller falls back to the existing pack / procedural trees.
 */
import { HALF_H, HEIGHT_STEP } from '../../iso.js';
import { makeSprite, texRng, blit, spritePixelScale } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';
import { treeSlots } from '../../pack/trees.js';
import { arcticState } from '../../pack/arctic.js';
import { tropicState } from '../../pack/tropic.js';
import { toylandState } from '../../pack/toyland.js';
import { snowDensity, tropicZoneAt } from '../../../simulation/climate.js';

/** Style switch storage key (default 'vector'). */
const KEY = 'tt.treeStyle';

/** Sprite box (logical world px) and anchor: base of the trunk, a little above the bottom edge. */
export const TREE_W = 44;
export const TREE_H = 52;
export const TREE_AX = 22;
export const TREE_AY = 46;

/** Foliage palette, close to roadSvg.COLORS.median '#5f8f3c' and the terrain grass/forest greens. */
export const LEAF = ['#5f9b3f', '#66a546', '#57943a', '#6faa4a', '#5a9d3e'];
const CONIFER_LEAF = ['#3f7f37', '#478a3c', '#387433', '#4a8f41'];
const PALM_LEAF = ['#4f9a45', '#57a44b', '#468f3e'];
const CACTUS_LEAF = ['#659a5b', '#5c8f52'];
const TOY_LEAF = ['#5fae43', '#69b64a', '#56a63d'];
/** Trunk / detail colours. */
const TRUNK = '#6f4c2e';
const TRUNK_DARK = '#46301c';
const SNOW = '#eef3f7';
const SNOW_DARK = '#c3d1d8';

/** SVG coordinate rounding. */
const f1 = (n) => Math.round(n * 10) / 10;

/** Even cubic-bezier arc constant for an ellipse quarter. */
const K = 0.5522847498;

/**
 * Path data for an axis-aligned ellipse.
 * @param {number} cx @param {number} cy @param {number} rx @param {number} ry
 */
export function ellipseD(cx, cy, rx, ry) {
  const kx = rx * K, ky = ry * K;
  return `M${f1(cx - rx)} ${f1(cy)}`
    + `C${f1(cx - rx)} ${f1(cy - ky)} ${f1(cx - kx)} ${f1(cy - ry)} ${f1(cx)} ${f1(cy - ry)}`
    + `C${f1(cx + kx)} ${f1(cy - ry)} ${f1(cx + rx)} ${f1(cy - ky)} ${f1(cx + rx)} ${f1(cy)}`
    + `C${f1(cx + rx)} ${f1(cy + ky)} ${f1(cx + kx)} ${f1(cy + ry)} ${f1(cx)} ${f1(cy + ry)}`
    + `C${f1(cx - kx)} ${f1(cy + ry)} ${f1(cx - rx)} ${f1(cy + ky)} ${f1(cx - rx)} ${f1(cy)}Z`;
}

/** Closed polygon path from [x,y] pairs. */
function polyD(pts) {
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) d += `L${f1(pts[i][0])} ${f1(pts[i][1])}`;
  return d + 'Z';
}

/** Rounded rectangle path. */
function roundRectD(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  return `M${f1(x + rr)} ${f1(y)}L${f1(x + w - rr)} ${f1(y)}`
    + `Q${f1(x + w)} ${f1(y)} ${f1(x + w)} ${f1(y + rr)}`
    + `L${f1(x + w)} ${f1(y + h - rr)}Q${f1(x + w)} ${f1(y + h)} ${f1(x + w - rr)} ${f1(y + h)}`
    + `L${f1(x + rr)} ${f1(y + h)}Q${f1(x)} ${f1(y + h)} ${f1(x)} ${f1(y + h - rr)}`
    + `L${f1(x)} ${f1(y + rr)}Q${f1(x)} ${f1(y)} ${f1(x + rr)} ${f1(y)}Z`;
}

/**
 * A smooth lumpy closed blob (round canopy silhouette): a ring of jittered radii joined with
 * Catmull-Rom -> cubic segments, so the outline is one crisp vector path instead of overlapping arcs.
 */
function blobD(cx, cy, r, n, jitter, rnd) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (1 + (rnd() - 0.5) * jitter);
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)} ${f1(p1[1] + (p2[1] - p0[1]) / 6)}`
      + ` ${f1(p2[0] - (p3[0] - p1[0]) / 6)} ${f1(p2[1] - (p3[1] - p1[1]) / 6)}`
      + ` ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return d + 'Z';
}

/** Lanceolate (pointed leaf) path from base at (x,y) in direction `a`. */
function leafD(x, y, a, len, wid) {
  const dx = Math.cos(a), dy = Math.sin(a);
  const tx = x + dx * len, ty = y + dy * len;
  const mx = x + dx * len * 0.5, my = y + dy * len * 0.5;
  const px = -dy * wid, py = dx * wid;
  return `M${f1(x)} ${f1(y)}Q${f1(mx + px)} ${f1(my + py)} ${f1(tx)} ${f1(ty)}`
    + `Q${f1(mx - px)} ${f1(my - py)} ${f1(x)} ${f1(y)}Z`;
}

/**
 * Seed for a kind/variant pair: deterministic scenes (stable look between reloads).
 * @param {string} kind @param {number} variant @param {boolean} snowy
 */
function seedFor(kind, variant, snowy) {
  const base = { broadleaf: 1301, conifer: 2207, palm: 3301, cactus: 4409, toy: 5501 }[kind] || 1301;
  return base + variant * 131 + (snowy ? 7 : 0);
}

/** Soft elliptical ground shadow (two flattened ellipses: wide faint halo + tighter core). */
function shadow(items) {
  items.push({ d: ellipseD(1.2, 1.2, 11, 4), fill: 'rgba(24,36,20,0.07)' });
  items.push({ d: ellipseD(1.2, 1.2, 8.6, 3.1), fill: 'rgba(24,36,20,0.14)' });
}

/** Thin tapered trunk from the base up to height h. */
function trunk(items, sx, h, w) {
  const wt = w * 0.62;
  items.push({
    d: polyD([[sx - w / 2, 0], [sx + w / 2, 0], [sx + wt / 2, -h], [sx - wt / 2, -h]]),
    fill: TRUNK, stroke: TRUNK_DARK, w: 0.8,
  });
}

/**
 * Deciduous tree: 2-3 overlapping lumpy canopy blobs (each flat filled + 1px darker outline), a
 * lighter top-left highlight and a darker bottom-right shade inside the main silhouette.
 */
function broadleafScene(variant, snowy, leaf) {
  const r = texRng(seedFor('broadleaf', variant, snowy));
  const items = [];
  shadow(items);
  const th = 7 + r() * 3;
  trunk(items, 0, th, 2.2 + r() * 0.6);
  const col = leaf[variant % leaf.length];
  const dark = shade(col, 0.55);
  const cy = -th - 5 - r() * 2;
  const R = 8.4 + r() * 2.4;
  const jitter = 0.26;
  // two back bobs first, then the main silhouette
  const lx = -R * 0.5, ly = cy + 1.4, lr = R * 0.62;
  items.push({ d: blobD(lx, ly, lr, 6, jitter, r), fill: shade(col, 0.86), stroke: dark, w: 1 });
  const rx = R * 0.52, ry = cy + 1, rr = R * 0.6;
  items.push({ d: blobD(rx, ry, rr, 6, jitter, r), fill: shade(col, 0.92), stroke: dark, w: 1 });
  items.push({ d: blobD(0, cy, R, 7, jitter, r), fill: col, stroke: dark, w: 1 });
  // top-left highlight and bottom-right shade (both inside the main blob, no outline)
  items.push({ d: ellipseD(-R * 0.34, cy - R * 0.42, R * 0.34, R * 0.2), fill: shade(col, 1.14) });
  items.push({ d: ellipseD(R * 0.24, cy + R * 0.44, R * 0.36, R * 0.2), fill: shade(col, 0.85) });
  return items;
}

/**
 * Conifer: stacked triangles, each tier its own flat shade + dark outline; snowy variants get a white
 * cap hugging the tip of every tier (matches the classic snow-capped sub-arctic trees).
 */
function coniferScene(variant, snowy) {
  const r = texRng(seedFor('conifer', variant, snowy));
  const items = [];
  shadow(items);
  const base = CONIFER_LEAF[variant % CONIFER_LEAF.length];
  const dark = shade(base, 0.5);
  const th = 6 + r() * 2;
  trunk(items, 0, th, 2);
  const tiers = 3 + (variant % 2);
  let y = -th + 1.5;
  for (let i = 0; i < tiers; i++) {
    const w = 9.6 - i * 2.05;
    const h = 9.6 - i * 0.8;
    items.push({ d: polyD([[-w, y], [0, y - h], [w, y]]), fill: shade(base, 0.9 + i * 0.055), stroke: dark, w: 1 });
    if (snowy) {
      items.push({
        d: polyD([[-w * 0.56, y - h * 0.42], [0, y - h], [w * 0.56, y - h * 0.42]]),
        fill: SNOW, stroke: SNOW_DARK, w: 0.7,
      });
    }
    y -= h * 0.6;
  }
  return items;
}

/** Palm (sub-tropical / rainforest): curved trunk + a fan of pointed fronds. */
function palmScene(variant, snowy) {
  const r = texRng(seedFor('palm', variant, snowy));
  const items = [];
  shadow(items);
  const th = 19 + r() * 4;
  const lean = 0.8 + r() * 1.1;
  items.push({ d: `M0 0Q${f1(lean * 1.6)} ${f1(-th * 0.45)} ${f1(lean)} ${f1(-th)}`, stroke: TRUNK_DARK, w: 3.6 });
  items.push({ d: `M0 0Q${f1(lean * 1.6)} ${f1(-th * 0.45)} ${f1(lean)} ${f1(-th)}`, stroke: TRUNK, w: 2 });
  const cx = lean, cy = -th;
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = -2.5 + (i / (n - 1)) * 1.9;
    const len = 11.5 + r() * 3;
    const col = PALM_LEAF[(i + variant) % PALM_LEAF.length];
    items.push({ d: leafD(cx, cy, a, len, 3), fill: col, stroke: shade(col, 0.55), w: 0.9 });
  }
  items.push({ d: ellipseD(cx, cy, 1.5, 1.5), fill: shade(PALM_LEAF[0], 0.8) });
  return items;
}

/** Desert cactus: rounded column with two raised arms, lighter left stripe. */
function cactusScene(variant, snowy) {
  const r = texRng(seedFor('cactus', variant, snowy));
  const items = [];
  shadow(items);
  const col = CACTUS_LEAF[variant % CACTUS_LEAF.length];
  const dark = shade(col, 0.55);
  const h = 16 + r() * 4;
  // arms first so the body covers their joins
  items.push({ d: roundRectD(2.2, -h * 0.55, 5.6, 3, 1.4), fill: shade(col, 0.92), stroke: dark, w: 0.9 });
  items.push({ d: roundRectD(5.2, -h * 0.78, 2.9, 5.6, 1.4), fill: shade(col, 0.92), stroke: dark, w: 0.9 });
  items.push({ d: roundRectD(-5.6, -h * 0.42, 5.2, 3, 1.4), fill: shade(col, 0.86), stroke: dark, w: 0.9 });
  items.push({ d: roundRectD(-5.9, -h * 0.62, 2.9, 4.6, 1.4), fill: shade(col, 0.86), stroke: dark, w: 0.9 });
  items.push({ d: roundRectD(-3.3, -h, 6.6, h, 2.8), fill: col, stroke: dark, w: 1 });
  items.push({ d: ellipseD(-1.2, -h * 0.58, 0.9, h * 0.3), fill: shade(col, 1.2) });
  return items;
}

/**
 * Tree scene for a kind/variant. Kinds: broadleaf, conifer, palm, cactus, toy.
 * @param {string} kind
 * @param {number} variant 0..7
 * @param {boolean} [snowy] snow-capped conifer
 * @returns {{kind:string, snowy:boolean, w:number, h:number, ax:number, ay:number,
 *   items:{d:string, fill?:string, stroke?:string, w?:number}[]}}
 */
export function treeScene(kind, variant, snowy = false) {
  const v = ((variant | 0) % 8 + 8) % 8;
  const k = ['broadleaf', 'conifer', 'palm', 'cactus', 'toy'].includes(kind) ? kind : 'broadleaf';
  let items;
  if (k === 'broadleaf') items = broadleafScene(v, false, LEAF);
  else if (k === 'conifer') items = coniferScene(v, !!snowy);
  else if (k === 'palm') items = palmScene(v, false);
  else if (k === 'cactus') items = cactusScene(v, false);
  else items = broadleafScene(v, false, TOY_LEAF);
  return { kind: k, snowy: !!snowy, w: TREE_W, h: TREE_H, ax: TREE_AX, ay: TREE_AY, items };
}

/** Standalone SVG document of a tree scene (inspection / tests), sprite space with y down. */
export function treeSceneSvg(scene) {
  let body = '';
  for (const it of scene.items) {
    const stroke = it.stroke ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round"` : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/** Whether the synchronous Path2D backend is available (browser). */
export function treeSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/** @returns {'vector'|'classic'} */
export function treeStyle() { return style; }

/**
 * Switch the tree art style. The sprite cache is cleared so the next frame repaints.
 * @param {'vector'|'classic'} s
 */
export function setTreeStyle(s) {
  style = s === 'classic' ? 'classic' : 'vector';
  try { localStorage.setItem(KEY, style); } catch { /* private mode */ }
  sprites.clear();
}

/** Persisted style: 'vector' by default, 'classic' only when the user opted out. */
let style = 'vector';
try { if (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'classic') style = 'classic'; } catch { /* private mode */ }

/** Draw a tree scene onto a sprite context (origin = tree base). Returns false without Path2D. */
export function drawTreeScene(ctx, scene) {
  if (!treeSvgReady()) return false;
  const paths = new Map();
  for (const it of scene.items) {
    let p = paths.get(it.d);
    if (!p) { p = new Path2D(it.d); paths.set(it.d, p); }
    if (it.fill) { ctx.fillStyle = it.fill; ctx.fill(p); }
    if (it.stroke) { ctx.strokeStyle = it.stroke; ctx.lineWidth = it.w || 1; ctx.stroke(p); }
  }
  return true;
}

/** Sprite cache, keyed by kind:variant:snow. */
const sprites = new Map();

/**
 * Vector tree sprite, or null when the caller must use the classic renderer (classic style, no
 * Path2D/document).
 * @param {string} kind @param {number} variant @param {boolean} [snowy]
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorTreeSprite(kind, variant, snowy = false) {
  if (style !== 'vector' || !treeSvgReady()) return null;
  // source resolution follows the camera: 2x is already 1:1 at zoom 2 (and at zoom 1 with dpr 2), 4x only
  // when the device actually shows more than 2 world px per world unit (MAX_ZOOM = 4)
  const scale = spritePixelScale() > 2.2 ? 4 : 2;
  const key = `${kind}:${((variant | 0) % 8 + 8) % 8}:${snowy ? 1 : 0}:${scale}`;
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = treeScene(kind, variant, snowy);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawTreeScene(ctx, scene), scale);
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the sprite cache (tests / after a palette change). */
export function clearTreeSprites() { sprites.clear(); }

/**
 * Species -> kind for one climate. Species indexes come from the classic tree picker
 * (`treeSpeciesCount`): 9 temperate, 8 sub-arctic, 4 tropic, 9 toyland.
 */
const TEMPERATE_KINDS = ['broadleaf', 'conifer', 'broadleaf', 'conifer', 'broadleaf',
  'conifer', 'broadleaf', 'broadleaf', 'conifer'];

/**
 * Kind for one tree slot.
 * @param {number} seed deterministic per-slot seed
 * @param {number|undefined} species planted species (tile.tree) or undefined for the hash pick
 * @param {{arctic?:boolean, snow?:boolean, tropic?:number, toyland?:boolean}} climate
 */
export function treeKindFor(seed, species, climate = {}) {
  if ('tropic' in climate) {
    const z = climate.tropic | 0;
    if (z === 1) return 'cactus';
    if (z === 2) return 'broadleaf';
    return seed % 3 === 0 ? 'broadleaf' : 'palm';
  }
  if (climate.arctic) return 'conifer';
  if (climate.toyland) return 'toy';
  if (species !== undefined) return TEMPERATE_KINDS[((species | 0) % 9 + 9) % 9];
  return seed % 5 < 3 ? 'broadleaf' : 'conifer';
}

/**
 * Deterministic tree placement for a forest tile. Reuses the classic OpenTTD slot layout, count and
 * depth order (pack/trees.js `treeSlots`), so the same hash keeps the same positions within the tile
 * and only the species/look changes.
 * @param {number} hash tile hash
 * @param {number} [species] planted species (tile.tree)
 * @param {{arctic?:boolean, snow?:boolean, tropic?:number, toyland?:boolean}} [climate]
 * @returns {{X:number, Y:number, kind:string, variant:number, snowy:boolean, d:number}[]}
 */
export function forestPlan(hash, species, climate = {}) {
  const h = hash >>> 0;
  const slots = treeSlots(h);
  const out = [];
  for (let i = 0; i < slots.count; i++) {
    const X = slots.pos[i][0], Y = slots.pos[i][1];
    // mix the slot index into the hash so the trees of one tile differ but stay deterministic
    const seed = (Math.imul(h ^ (i * 2654435761 + 0x9e3779b9), 1274126177) >>> 0);
    const kind = treeKindFor(seed, species, climate);
    out.push({ X, Y, kind, variant: (seed >>> 7) % 6, snowy: !!climate.snow && kind === 'conifer', d: X + Y });
  }
  out.sort((a, b) => a.d - b.d);
  return out;
}

/** Climate descriptor of a tile for tree picking (mirrors pack/trees.js DrawTile_Trees). */
function climateAt(x, y, min) {
  if (toylandState.on) return { toyland: true };
  if (arcticState.on) return { arctic: true, snow: snowDensity(min, arcticState.line) >= 2 };
  if (tropicState.on && tropicState.map) return { tropic: tropicZoneAt(tropicState.map, x, y) };
  return {};
}

/**
 * Draw every tree of one forest tile with vector sprites. Positions/count are identical to
 * `drawOgfxTrees` (pack/trees.js): same layout slot, same tile-plane projection, same depth order.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x tile x @param {number} y tile y
 * @param {number} hash tile hash
 * @param {number} sx screen x of the flat tile centre
 * @param {number} sy screen y of the tile centre at its MEAN height
 * @param {number} [species] planted species (tile.tree)
 * @returns {boolean} false when the classic renderer must draw the trees
 */
export function drawVectorTrees(ctx, x, y, hash, sx, sy, species) {
  if (style !== 'vector' || !treeSvgReady()) return false;
  // tile top corner at the MIN corner height (OpenTTD TileHeight = min), see pack/trees.js
  const mean = ((x + y) * HALF_H - sy) / HEIGHT_STEP;
  const min = Math.floor(mean + 1e-6);
  const topX = sx, topY = (x + y) * HALF_H - HALF_H - HEIGHT_STEP * min;
  const plan = forestPlan(hash, species, climateAt(x, y, min));
  for (const p of plan) {
    const sp = vectorTreeSprite(p.kind, p.variant, p.snowy);
    if (sp) blit(ctx, sp, topX + 2 * (p.Y - p.X), topY + (p.X + p.Y));
  }
  return true;
}

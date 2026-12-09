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
import { getSeason, getWinterBlend } from './groundSvg.js';

/** Style switch storage key (default 'vector'). */
const KEY = 'tt.treeStyle';

/** Sprite box (logical world px) and anchor: base of the trunk, a little above the bottom edge. */
export const TREE_W = 44;
export const TREE_H = 52;
export const TREE_AX = 22;
export const TREE_AY = 46;

/** Foliage palette, close to roadSvg.COLORS.median '#5f8f3c' and the terrain grass/forest greens. */
export const LEAF = ['#5f9b3f', '#66a546', '#57943a', '#6faa4a', '#5a9d3e'];
/** 4-season temperate broadleaf palettes: fresh spring chartreuse, deep summer, warm autumn, frost-olive winter. */
export const SEASON_LEAF = {
  spring: ['#78b842', '#86c24a', '#6eb03c', '#8dc854', '#74b440'],
  summer: ['#4f8c34', '#58963c', '#47822e', '#619d42', '#4c8832'],
  autumn: ['#c88430', '#b56a28', '#d4a038', '#9e5426', '#8d8c38'],
  winter: ['#687856', '#728060', '#5e6e4e', '#788668', '#647454'],
};
const BLOSSOM_MAIN = '#f5b8c8';
const BLOSSOM_LIGHT = '#fde8ef';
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
  const base = { broadleaf: 1301, conifer: 2207, birch: 6607, poplar: 7703, palm: 3301, cactus: 4409, toy: 5501 }[kind] || 1301;
  return base + variant * 131 + (snowy ? 7 : 0);
}

/** Soft elliptical ground shadow offset SE away from upper-left NW key-light (+3.5, +1.8). */
function shadow(items, snowy = false) {
  const outerFill = snowy ? 'rgba(30, 48, 72, 0.10)' : 'rgba(24,36,20,0.07)';
  const coreFill = snowy ? 'rgba(30, 48, 72, 0.22)' : 'rgba(24,36,20,0.14)';
  items.push({ d: ellipseD(3.5, 1.8, 11, 4), fill: outerFill });
  items.push({ d: ellipseD(3.5, 1.8, 8.6, 3.1), fill: coreFill });
}

/** Tapered trunk with root flare and vertical bark striations. */
function trunk(items, sx, h, w) {
  const wt = w * 0.6;
  const flare = w * 0.28;
  items.push({
    d: polyD([
      [sx - w / 2 - flare, 0.3],
      [sx + w / 2 + flare, 0.3],
      [sx + w / 2, -1.6],
      [sx + wt / 2, -h],
      [sx - wt / 2, -h],
      [sx - w / 2, -1.6],
    ]),
    fill: TRUNK, stroke: TRUNK_DARK, w: 0.8,
  });
  // Shaded right (SE) bark edge + sunlit left (NW) vertical bark grain striations
  items.push({
    d: `M${f1(sx + w * 0.16)} -0.6L${f1(sx + wt * 0.18)} ${f1(-h + 1)}`,
    stroke: TRUNK_DARK, w: 0.5,
  });
  items.push({
    d: `M${f1(sx - w * 0.15)} -1.1L${f1(sx - wt * 0.14)} ${f1(-h * 0.65)}`,
    stroke: shade(TRUNK, 1.22), w: 0.45,
  });
}

/**
 * Volumetric deciduous tree: multi-tiered scalloped leaf-cluster sub-lobes progressing from
 * deep under-canopy shadow -> mid-tone foliage mass -> sunlit upper-right rim-light clusters,
 * with interior branch hints peeking from the trunk.
 */
function broadleafScene(variant, snowy, leaf, season = 'summer', allowSeasonalAccents = true) {
  const r = texRng(seedFor('broadleaf', variant, snowy));
  const items = [];
  shadow(items, !!snowy);
  const th = 7.2 + r() * 2.8;
  const tw = 2.3 + r() * 0.6;
  trunk(items, 0, th, tw);
  const col = leaf[variant % leaf.length];
  const canopyStroke = 'rgba(36, 50, 28, 0.42)';
  const deepShadow = shade(col, 0.68);
  const midShadow = shade(col, 0.84);
  const rimLight = shade(col, 1.18);
  const sunPeak = shade(col, 1.28);
  const cy = -th - 5.2 - r() * 2;
  const R = 8.6 + r() * 2.2;
  const jitter = 0.28;

  // Deep under-canopy shadow sub-lobes (SE shaded right & lower skirt)
  items.push({ d: blobD(R * 0.52, cy + 2.0, R * 0.60, 7, jitter, r), fill: deepShadow, stroke: canopyStroke, w: 0.85 });
  items.push({ d: blobD(-R * 0.48, cy + 1.8, R * 0.56, 7, jitter, r), fill: midShadow, stroke: canopyStroke, w: 0.85 });

  // Subtle forked interior branch hints emerging into lower canopy
  items.push({
    d: `M0 ${f1(-th + 0.8)}L${f1(-R * 0.26)} ${f1(cy + R * 0.34)}M0 ${f1(-th + 0.8)}L${f1(R * 0.24)} ${f1(cy + R * 0.28)}`,
    stroke: TRUNK_DARK, w: 0.85,
  });

  // Main scalloped mid-tone foliage mass + flanking leaf-cluster sub-lobes
  items.push({ d: blobD(R * 0.36, cy - 0.6, R * 0.64, 8, jitter, r), fill: midShadow, stroke: canopyStroke, w: 0.85 });
  items.push({ d: blobD(0, cy, R * 0.94, 9, jitter, r), fill: col, stroke: canopyStroke, w: 0.85 });
  items.push({ d: blobD(-R * 0.34, cy - 1.2, R * 0.58, 7, jitter, r), fill: shade(col, 1.06), stroke: canopyStroke, w: 0.85 });

  // Sunlit upper-left (NW) rim-light leaf clusters (unstroked painterly volume)
  items.push({ d: blobD(-R * 0.26, cy - R * 0.38, R * 0.44, 6, 0.22, r), fill: rimLight });
  items.push({ d: blobD(R * 0.14, cy - R * 0.48, R * 0.34, 6, 0.2, r), fill: rimLight });
  items.push({ d: ellipseD(-R * 0.30, cy - R * 0.46, R * 0.24, R * 0.16), fill: sunPeak });
  // Lower-right (SE) dappled under-canopy pocket
  items.push({ d: ellipseD(R * 0.22, cy + R * 0.40, R * 0.34, R * 0.18), fill: deepShadow });
  if (allowSeasonalAccents && season === 'spring' && variant % 5 === 0) {
    // Rare spring cherry/apple blossom clusters on sunlit upper-left (NW) crown
    items.push({ d: ellipseD(-R * 0.22, cy - R * 0.42, R * 0.28, R * 0.18), fill: BLOSSOM_MAIN });
    items.push({ d: ellipseD(R * 0.18, cy - R * 0.36, R * 0.22, R * 0.15), fill: BLOSSOM_MAIN });
    items.push({ d: ellipseD(-R * 0.34, cy - R * 0.12, R * 0.20, R * 0.14), fill: BLOSSOM_LIGHT });
    items.push({ d: ellipseD(-R * 0.14, cy - R * 0.50, R * 0.16, R * 0.11), fill: BLOSSOM_LIGHT });
  }
  if (allowSeasonalAccents && snowy) {
    // Snow-dusted upper crown clusters hugging top canopy lobes
    items.push({ d: ellipseD(-R * 0.20, cy - R * 0.46, R * 0.36, R * 0.18), fill: SNOW, stroke: SNOW_DARK, w: 0.55 });
    items.push({ d: ellipseD(R * 0.24, cy - R * 0.42, R * 0.32, R * 0.16), fill: SNOW, stroke: SNOW_DARK, w: 0.55 });
    items.push({ d: ellipseD(0.0, cy - R * 0.56, R * 0.24, R * 0.13), fill: SNOW });
  }
  return items;
}

/**
 * Conifer: stacked serrated bough tiers with needle-cluster shading, upper-right rim highlights,
 * and hugging snow caps on sub-arctic variants.
 */
function coniferScene(variant, snowy) {
  const r = texRng(seedFor('conifer', variant, snowy));
  const items = [];
  shadow(items, !!snowy);
  const base = CONIFER_LEAF[variant % CONIFER_LEAF.length];
  const dark = shade(base, 0.48);
  const th = 6 + r() * 2;
  trunk(items, 0, th, 2.1);
  const tiers = 3 + (variant % 2);
  let y = -th + 1.6;
  for (let i = 0; i < tiers; i++) {
    const w = 9.8 - i * 2.0;
    const h = 9.8 - i * 0.8;
    const col = shade(base, 0.88 + i * 0.06);
    // Serrated lower bough skirt
    const pts = [
      [-w, y],
      [-w * 0.62, y - h * 0.34],
      [-w * 0.72, y - h * 0.38],
      [0, y - h],
      [w * 0.72, y - h * 0.38],
      [w * 0.62, y - h * 0.34],
      [w, y],
      [w * 0.45, y - 0.9],
      [0, y + 0.5],
      [-w * 0.45, y - 0.9],
    ];
    items.push({ d: polyD(pts), fill: col, stroke: dark, w: 0.95 });
    // Sunlit upper-left (NW) bough facet
    items.push({
      d: polyD([[0, y - h + 0.6], [-w * 0.62, y - h * 0.34], [-w * 0.82, y - 0.4], [-0.6, y - 1.4]]),
      fill: shade(col, 1.15),
    });
    // Under-bough shadow band
    items.push({
      d: `M${f1(-w * 0.72)} ${f1(y - 0.7)}L0 ${f1(y + 0.2)}L${f1(w * 0.72)} ${f1(y - 0.7)}`,
      stroke: shade(col, 0.68), w: 0.7,
    });
    if (snowy) {
      items.push({
        d: polyD([
          [-w * 0.58, y - h * 0.42],
          [-w * 0.24, y - h * 0.34],
          [0, y - h],
          [w * 0.24, y - h * 0.34],
          [w * 0.58, y - h * 0.42],
        ]),
        fill: SNOW, stroke: SNOW_DARK, w: 0.7,
      });
      // Frosted pine tips along outer bough edges
      items.push({ d: ellipseD(-w * 0.82, y - 0.5, 1.4, 0.75), fill: SNOW });
      items.push({ d: ellipseD(w * 0.82, y - 0.5, 1.4, 0.75), fill: SNOW });
    }
    y -= h * 0.58;
  }
  return items;
}


/**
 * Silver birch: slender pale #d8d5cc bark with #4a4640 striations and airy #8eb05c (autumn #d8a642) foliage,
 * lit from NW with softened canopy stroke.
 */
function birchScene(variant, snowy, season = 'summer') {
  const r = texRng(seedFor('birch', variant, snowy));
  const items = [];
  shadow(items, !!snowy);
  const th = 10.5 + r() * 2.5;
  const tw = 1.65 + r() * 0.35;
  const wt = tw * 0.58;
  // Slender pale birch trunk (#d8d5cc) with dark lenticel striations (#4a4640)
  items.push({
    d: polyD([
      [-tw * 0.72, 0.25],
      [tw * 0.72, 0.25],
      [tw * 0.5, -1.5],
      [wt * 0.5, -th],
      [-wt * 0.5, -th],
      [-tw * 0.5, -1.5],
    ]),
    fill: '#d8d5cc', stroke: '#4a4640', w: 0.65,
  });
  for (let k = 1; k <= 4; k++) {
    const sy = -th * (k * 0.20);
    const half = tw * (0.48 - k * 0.05);
    items.push({
      d: `M${f1(-half)} ${f1(sy)}L${f1(half * 0.75)} ${f1(sy + 0.25)}`,
      stroke: '#4a4640', w: 0.55,
    });
  }
  const baseLeaf = season === 'autumn' ? '#d8a642'
    : season === 'spring' ? '#9ec464'
    : season === 'winter' ? '#8a967a'
    : '#8eb05c';
  const canopyStroke = 'rgba(36, 50, 28, 0.42)';
  const deepShadow = shade(baseLeaf, 0.70);
  const rimLight = shade(baseLeaf, 1.18);
  const sunPeak = shade(baseLeaf, 1.28);
  const cy = -th - 5.0 - r() * 1.6;
  const R = 6.8 + r() * 1.4;

  // Airy multi-cluster birch crown (smaller open lobes, NW lit)
  items.push({ d: blobD(R * 0.44, cy + 1.6, R * 0.54, 7, 0.26, r), fill: deepShadow, stroke: canopyStroke, w: 0.85 });
  items.push({ d: blobD(-R * 0.42, cy + 1.1, R * 0.52, 7, 0.26, r), fill: shade(baseLeaf, 0.92), stroke: canopyStroke, w: 0.85 });
  items.push({ d: blobD(0, cy - 0.6, R * 0.82, 8, 0.28, r), fill: baseLeaf, stroke: canopyStroke, w: 0.85 });
  items.push({ d: blobD(-R * 0.22, cy - R * 0.52, R * 0.48, 6, 0.24, r), fill: rimLight });
  items.push({ d: ellipseD(-R * 0.28, cy - R * 0.56, R * 0.24, R * 0.16), fill: sunPeak });
  if (snowy) {
    items.push({ d: ellipseD(-R * 0.16, cy - R * 0.58, R * 0.34, R * 0.16), fill: SNOW, stroke: SNOW_DARK, w: 0.5 });
    items.push({ d: ellipseD(R * 0.20, cy - R * 0.44, R * 0.28, R * 0.14), fill: SNOW });
  }
  return items;
}

/**
 * Lombardy poplar: tall, narrow columnar #6f9448 / #476432 crown, NW lit with softened canopy stroke.
 */
function poplarScene(variant, snowy, season = 'summer') {
  const r = texRng(seedFor('poplar', variant, snowy));
  const items = [];
  shadow(items, !!snowy);
  const th = 5.5 + r() * 1.5;
  trunk(items, 0, th, 1.8);
  const litCol = season === 'autumn' ? '#c89a38' : season === 'winter' ? '#627456' : '#6f9448';
  const shadeCol = season === 'autumn' ? '#8f6824' : season === 'winter' ? '#44543c' : '#476432';
  const rimLight = shade(litCol, 1.18);
  const canopyStroke = 'rgba(36, 50, 28, 0.42)';
  const baseY = -th - 1.5;
  const colH = 22 + r() * 3.5;

  // Stacked narrow columnar tiers tapering to a spire
  items.push({ d: ellipseD(0.9, baseY - colH * 0.34, 4.6, colH * 0.36), fill: shadeCol, stroke: canopyStroke, w: 0.85 });
  items.push({ d: ellipseD(-0.3, baseY - colH * 0.46, 4.4, colH * 0.44), fill: litCol, stroke: canopyStroke, w: 0.85 });
  items.push({ d: ellipseD(-0.6, baseY - colH * 0.72, 3.1, colH * 0.30), fill: litCol, stroke: canopyStroke, w: 0.85 });
  items.push({ d: ellipseD(-0.8, baseY - colH * 0.88, 1.9, colH * 0.18), fill: rimLight });
  // NW sunlit vertical highlight rib
  items.push({ d: ellipseD(-1.9, baseY - colH * 0.56, 1.5, colH * 0.30), fill: rimLight });
  // SE shaded vertical flank
  items.push({ d: ellipseD(1.8, baseY - colH * 0.42, 1.4, colH * 0.28), fill: shadeCol });
  if (snowy) {
    items.push({ d: ellipseD(-0.4, baseY - colH * 0.90, 2.0, 2.2), fill: SNOW, stroke: SNOW_DARK, w: 0.5 });
    items.push({ d: ellipseD(-1.4, baseY - colH * 0.64, 1.4, 1.8), fill: SNOW });
  }
  return items;
}

/** Palm (sub-tropical / rainforest): curved ringed trunk + fan of serrated leaflet fronds. */
function palmScene(variant, snowy) {
  const r = texRng(seedFor('palm', variant, snowy));
  const items = [];
  shadow(items);
  const th = 19 + r() * 4;
  const lean = 0.8 + r() * 1.1;
  items.push({ d: `M0 0Q${f1(lean * 1.6)} ${f1(-th * 0.45)} ${f1(lean)} ${f1(-th)}`, stroke: TRUNK_DARK, w: 3.6 });
  items.push({ d: `M0 0Q${f1(lean * 1.6)} ${f1(-th * 0.45)} ${f1(lean)} ${f1(-th)}`, stroke: TRUNK, w: 2 });
  // Ring-scar notches along curved trunk
  for (let k = 1; k <= 5; k++) {
    const t = k / 6;
    const rx = (1 - t) * (1 - t) * 0 + 2 * (1 - t) * t * (lean * 1.6) + t * t * lean;
    const ry = -th * (2 * (1 - t) * t * 0.45 + t * t);
    items.push({ d: `M${f1(rx - 1.2)} ${f1(ry)}L${f1(rx + 1.2)} ${f1(ry + 0.3)}`, stroke: TRUNK_DARK, w: 0.6 });
  }
  const cx = lean, cy = -th;
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = -2.5 + (i / (n - 1)) * 1.9;
    const len = 11.5 + r() * 3;
    const col = PALM_LEAF[(i + variant) % PALM_LEAF.length];
    items.push({ d: leafD(cx, cy, a, len, 3), fill: col, stroke: shade(col, 0.55), w: 0.85 });
    // Central frond midrib + serrated leaflet ticks
    const dx = Math.cos(a), dy = Math.sin(a);
    const nx = -dy, ny = dx;
    items.push({
      d: `M${f1(cx)} ${f1(cy)}L${f1(cx + dx * len * 0.88)} ${f1(cy + dy * len * 0.88)}`,
      stroke: shade(col, 1.18), w: 0.55,
    });
    for (const f of [0.35, 0.62]) {
      const mx = cx + dx * len * f, my = cy + dy * len * f;
      items.push({
        d: `M${f1(mx - nx * 2.2)} ${f1(my - ny * 2.2)}L${f1(mx + nx * 2.2)} ${f1(my + ny * 2.2)}`,
        stroke: shade(col, 0.62), w: 0.45,
      });
    }
  }
  items.push({ d: ellipseD(cx, cy, 1.6, 1.6), fill: shade(PALM_LEAF[0], 0.8) });
  return items;
}

/** Desert cactus: pleated rounded column with two raised arms, vertical ribs & spine ticks. */
function cactusScene(variant, snowy) {
  const r = texRng(seedFor('cactus', variant, snowy));
  const items = [];
  shadow(items);
  const col = CACTUS_LEAF[variant % CACTUS_LEAF.length];
  const dark = shade(col, 0.52);
  const ribCol = shade(col, 0.72);
  const spineCol = '#e6ebd8';
  const h = 16 + r() * 4;
  // arms first so the body covers their joins
  items.push({ d: roundRectD(2.2, -h * 0.55, 5.6, 3, 1.4), fill: shade(col, 0.92), stroke: dark, w: 0.9 });
  items.push({ d: roundRectD(5.2, -h * 0.78, 2.9, 5.6, 1.4), fill: shade(col, 0.92), stroke: dark, w: 0.9 });
  items.push({ d: roundRectD(-5.6, -h * 0.42, 5.2, 3, 1.4), fill: shade(col, 0.86), stroke: dark, w: 0.9 });
  items.push({ d: roundRectD(-5.9, -h * 0.62, 2.9, 4.6, 1.4), fill: shade(col, 0.86), stroke: dark, w: 0.9 });
  items.push({ d: roundRectD(-3.3, -h, 6.6, h, 2.8), fill: col, stroke: dark, w: 1 });
  // Vertical pleat ribs on main column and arms
  items.push({
    d: `M-1.2 ${f1(-h + 2)}V-1M1.2 ${f1(-h + 2)}V-1M6.6 ${f1(-h * 0.74)}V${f1(-h * 0.46)}M-4.5 ${f1(-h * 0.58)}V${f1(-h * 0.34)}`,
    stroke: ribCol, w: 0.55,
  });
  // Sunlit highlight ridge + tiny spine ticks
  items.push({ d: ellipseD(-1.2, -h * 0.58, 0.8, h * 0.28), fill: shade(col, 1.2) });
  items.push({
    d: `M-3.4 ${f1(-h * 0.8)}L-4.3 ${f1(-h * 0.82)}M3.4 ${f1(-h * 0.68)}L4.3 ${f1(-h * 0.7)}M-3.4 ${f1(-h * 0.3)}L-4.3 ${f1(-h * 0.32)}`,
    stroke: spineCol, w: 0.5,
  });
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
export function treeScene(kind, variant, snowy = false, season = 'summer') {
  const v = ((variant | 0) % 8 + 8) % 8;
  const k = ['broadleaf', 'conifer', 'birch', 'poplar', 'palm', 'cactus', 'toy'].includes(kind) ? kind : 'broadleaf';
  let isSnowy = false;
  let effSeason = season;
  if (snowy && typeof snowy === 'object') {
    isSnowy = !!snowy.snowy;
    if (snowy.season) effSeason = snowy.season;
  } else {
    isSnowy = !!snowy;
  }
  const s = SEASON_LEAF[effSeason] ? effSeason : 'summer';
  let items;
  if (k === 'broadleaf') items = broadleafScene(v, isSnowy, SEASON_LEAF[s], s, true);
  else if (k === 'conifer') items = coniferScene(v, isSnowy);
  else if (k === 'birch') items = birchScene(v, isSnowy, s);
  else if (k === 'poplar') items = poplarScene(v, isSnowy, s);
  else if (k === 'palm') items = palmScene(v, false);
  else if (k === 'cactus') items = cactusScene(v, false);
  else items = broadleafScene(v, false, TOY_LEAF, 'summer', false);
  return { kind: k, snowy: isSnowy, season: s, w: TREE_W, h: TREE_H, ax: TREE_AX, ay: TREE_AY, items };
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
export function vectorTreeSprite(kind, variant, snowy = false, season = getSeason()) {
  if (style !== 'vector' || !treeSvgReady()) return null;
  // source resolution follows the camera: 2x is already 1:1 at zoom 2 (and at zoom 1 with dpr 2), 4x only
  // when the device actually shows more than 2 world px per world unit (MAX_ZOOM = 4)
  const scale = spritePixelScale() > 2.2 ? 4 : 2;
  const s = SEASON_LEAF[season] ? season : 'summer';
  const key = `${kind}:${((variant | 0) % 8 + 8) % 8}:${snowy ? 1 : 0}:${s}:${scale}`;
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = treeScene(kind, variant, snowy, s);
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
const TEMPERATE_KINDS = ['broadleaf', 'conifer', 'birch', 'conifer', 'broadleaf',
  'poplar', 'broadleaf', 'birch', 'conifer'];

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
  const m = seed % 10;
  if (m < 4) return 'broadleaf';
  if (m < 7) return 'conifer';
  if (m < 9) return 'birch';
  return 'poplar';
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
  const climate = climateAt(x, y, min);
  const season = getSeason();
  const wb = getWinterBlend();
  const frostSnow = !('tropic' in climate) && !climate.toyland && wb >= 0.45;
  const plan = forestPlan(hash, species, climate);
  for (const p of plan) {
    const snowy = p.snowy || (frostSnow && (p.kind === 'broadleaf' || p.kind === 'conifer' || p.kind === 'birch' || p.kind === 'poplar'));
    const sp = vectorTreeSprite(p.kind, p.variant, snowy, season);
    if (sp) blit(ctx, sp, topX + 2 * (p.Y - p.X), topY + (p.X + p.Y));
  }
  return true;
}

/**
 * SVG-authored town-house art (render-only). Ordinary 1x1 town houses / apartment blocks are described
 * as small SVG scenes in sprite space (origin = tile centre, y up negative) and rasterised synchronously
 * with `new Path2D(d)` into a sprite canvas (sprites/canvas.js `makeSprite`), the same approach as
 * svg/roadSvg.js — no <img> decoding, no per-frame path building.
 *
 * Design: detailed isometric architecture on a 64x32 tile. Each variant has a deterministic palette
 * and window pattern (seeded by level + variant), grounded plots with directional contact shadows,
 * stone foundation plinths, recessed framed windows with sills/lintels/reflective glass glints and
 * warm night-glow compatibility, shutters or balconies, pitched gable/hip roofs with eaves, ridge
 * trim, dormers and brick chimneys with pots (levels 1-2), or flat parapet roofs with coping stones,
 * penthouse stairs, HVAC chillers, water towers and solar panels (levels 3-4). Multi-tile footprints
 * share the same projection and architectural vocabulary; unknown styles and toyland stay classic.
 *
 * Style switch mirrors roads: `buildingStyle()` / `setBuildingStyle('vector'|'classic')`, persisted in
 * localStorage key `tt.buildingStyle`, default 'vector'. Without Path2D (bun tests) or in classic mode
 * `vectorHouseSprite()` returns null and the caller falls back to the existing house renderer.
 */
import { HALF_W, HALF_H, TILE_W, TILE_H } from '../../iso.js';
import { makeSprite, texRng } from '../../sprites/canvas.js';

/** Style switch storage key (default 'vector'). */
const KEY = 'tt.buildingStyle';
/** Tallest sprite needed (level 4 tower + rooftop unit fits inside). */
export const TALL = 132;

/** Warm, realistic architectural wall palette (brick, limestone, slate, sage, ochre, travertine). */
export const WALLS = ['#b66b50', '#eadfc8', '#7d90a1', '#699187', '#d8bc8b', '#dcd4c4', '#a45d47', '#94a1ab'];
/** Roof palette: warm terracotta, architectural slate, deep charcoal, cedar umber, copper-slate, sienna. */
export const ROOFS = ['#9b4c36', '#4a5766', '#3b4754', '#725140', '#50726a', '#894734'];

/** Ground / detail colours (harmonised with roadSvg.COLORS and the terrain palette). */
const GROUND = {
  garden: '#6e9e49',
  lawn: '#629140',
  hedge: '#3f7231',
  hedgeLight: '#50883e',
  path: '#bfb9aa',
  paving: '#b5afa2',
  pavingJoint: '#9d978c',
  kerb: '#dcd8ce',
  stone: '#a8a296',
  stoneLight: '#ded8cc',
  sill: '#efeae0',
  door: '#4f3829',
  doorFrame: '#e9e2d3',
  unit: '#8c949d',
  unitDark: '#5b636d',
  lit: '#f4c86e',
  litCore: '#fde8ad',
  glass: '#283e54',
  glassLight: '#375470',
  glint: '#7aa4c7',
  glintRight: '#96bede',
  shadow: 'rgba(20, 26, 34, 0.22)',
  eaveShadow: 'rgba(18, 22, 28, 0.26)',
  solar: '#234469',
  solarGrid: '#6c93ba',
  pot: '#b46244',
  awningA: ['#b84638', '#2f6594', '#397553', '#b86c2c'],
  awningB: '#f6f0e3',
  shutter: ['#3c5848', '#3c4e61', '#6e4235', '#4f5d52'],
};

/** Deterministic integer hash -> colour index. */
function mix(v, n) { return ((v % n) + n) % n; }

/** SVG coordinate rounding. */
const f1 = (n) => Math.round(n * 10) / 10;

/** Parse '#rrggbb' and multiply channels by k (0..1 darker, >1 lighter). */
export function shade(hex, k) {
  const n = parseInt(String(hex).slice(1), 16);
  const cl = (c) => Math.max(0, Math.min(255, Math.round(c * k)));
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map((c) => cl(c).toString(16).padStart(2, '0')).join('');
}

/** Project a tile-space point (u along +x, v along +y, z up in px) to sprite px. */
function P(u, v, z = 0) { return [(u - v) * HALF_W, (u + v) * HALF_H - z]; }

/** Path data for a closed polygon given as [x,y] pairs. */
function polyD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  return d + 'Z';
}

/** Path data for a polygon in tile space (flat [u,v,z, ...]). */
function tileD(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 3) pts.push(P(flat[i], flat[i + 1], flat[i + 2]));
  return polyD(pts);
}

/** A filled face with optional crisp ~1px outline (the item shape used by drawHouseScene / houseSceneSvg). */
function face(items, flat, fill, outline = null, w = 0.9) {
  const d = tileD(flat);
  if (outline) items.push({ d, fill, stroke: outline, w });
  else items.push({ d, fill });
}

/** Stroked 3D line segment in tile space. */
function line(items, a, b, stroke, w = 0.85) {
  const p = P(a[0], a[1], a[2]);
  const q = P(b[0], b[1], b[2]);
  items.push({ d: 'M' + f1(p[0]) + ' ' + f1(p[1]) + 'L' + f1(q[0]) + ' ' + f1(q[1]), stroke, w });
}

/** Rounded-rect path in local face coordinates (rx in tile units, ry in px). */
function roundRectD(x, y, w, h, rx, ry) {
  const X = (n) => f1(n), Y = (n) => f1(n);
  return `M${X(x + rx)} ${Y(y)}H${X(x + w - rx)}Q${X(x + w)} ${Y(y)} ${X(x + w)} ${Y(y + ry)}`
    + `V${Y(y + h - ry)}Q${X(x + w)} ${Y(y + h)} ${X(x + w - rx)} ${Y(y + h)}`
    + `H${X(x + rx)}Q${X(x)} ${Y(y + h)} ${X(x)} ${Y(y + h - ry)}`
    + `V${Y(y + ry)}Q${X(x)} ${Y(y)} ${X(x + rx)} ${Y(y)}Z`;
}

/** Simple crisp rectangle path in local face coordinates. */
function rectD(x, y, w, h) {
  return `M${f1(x)} ${f1(y)}H${f1(x + w)}V${f1(y + h)}H${f1(x)}Z`;
}

/** Face matrices (sprite px): left face (v = v1) and right face (u = u1), local x in tile units, y in px. */
function faceMats(u0, v0, u1, v1) {
  return {
    left: [HALF_W, HALF_H, 0, -1, (u0 - v1) * HALF_W, (u0 + v1) * HALF_H],
    right: [-HALF_W, HALF_H, 0, -1, (u1 - v0) * HALF_W, (u1 + v0) * HALF_H],
  };
}

/** Two-layer directional AO + cast shadow (sun upper-right -> shadow falls toward -u, +v), clamped to plot. */
function groundShadow(items, u0, v0, u1, v1, minU = -0.45, maxV = 0.45, spread = 0.08) {
  const su0 = Math.max(minU, u0 - spread);
  const sv1 = Math.min(maxV, v1 + spread * 0.85);
  face(items, [su0, v0 + 0.02, 0.05, u1 + 0.02, v0 + 0.02, 0.05, u1 + 0.02, sv1, 0.05, su0, sv1, 0.05], 'rgba(15, 23, 42, 0.14)');
  const aoSpread = Math.min(0.028, spread * 0.38);
  const aoU0 = Math.max(minU, u0 - aoSpread);
  const aoV1 = Math.min(maxV, v1 + aoSpread * 0.85);
  face(items, [aoU0, v0 + 0.008, 0.06, u1 + 0.015, v0 + 0.008, 0.06, u1 + 0.015, aoV1, 0.06, aoU0, aoV1, 0.06], 'rgba(15, 23, 42, 0.30)');
}

/**
 * Draw one detailed architectural window in local face coordinates:
 * recessed frame/reveal, pale lintel & projecting sill, optional shutters, reflective glass with
 * subtle top-glint highlight (or warm lit amber core), and horizontal sash bar.
 */
function drawWindow(items, x, z, ww, wh, mat, o) {
  const lit = !!o.lit;
  const side = o.side || 'left';
  const glass = o.glass || (side === 'left' ? GROUND.glass : GROUND.glassLight);
  const glint = o.glint || (side === 'left' ? GROUND.glint : GROUND.glintRight);
  const sillCol = o.sill || (side === 'left' ? shade(GROUND.sill, 0.88) : GROUND.sill);
  const frameCol = o.frame || (side === 'left' ? '#1c2a38' : '#25384a');

  // Optional flanking shutters (cottages / townhouses)
  if (o.shutter) {
    const sw = Math.min(0.022, ww * 0.34);
    const shCol = side === 'left' ? shade(o.shutter, 0.86) : o.shutter;
    items.push({ d: rectD(x - sw - 0.004, z + 0.1, sw, wh - 0.1), fill: shCol, m: mat });
    items.push({ d: rectD(x + ww + 0.004, z + 0.1, sw, wh - 0.1), fill: shCol, m: mat });
  }
  // Optional surround trim (pale stucco/limestone casing)
  if (o.trim) {
    const tCol = side === 'left' ? shade(o.trim, 0.88) : o.trim;
    items.push({ d: roundRectD(x - 0.007, z - 0.35, ww + 0.014, wh + 0.75, 0.008, 0.45), fill: tCol, m: mat });
  }
  // Pale stone lintel (top), projecting window sill (bottom) & 0.45px sill cast drop-shadow
  items.push({ d: rectD(x - 0.009, z + wh + 0.05, ww + 0.018, 0.55), fill: sillCol, m: mat });
  items.push({ d: rectD(x - 0.011, z - 1.10, ww + 0.022, 0.45), fill: 'rgba(15, 23, 42, 0.24)', m: mat });
  items.push({ d: rectD(x - 0.011, z - 0.65, ww + 0.022, 0.65), fill: shade(sillCol, 1.04), m: mat });
  // Recessed dark frame + glass pane
  items.push({ d: roundRectD(x - 0.004, z - 0.05, ww + 0.008, wh + 0.1, 0.006, 0.35), fill: frameCol, m: mat });
  items.push({ d: roundRectD(x, z, ww, wh, 0.005, 0.3), fill: lit ? GROUND.lit : glass, m: mat });
  // 0.55px dark recessed head-shadow bar inside top edge of glass
  items.push({ d: rectD(x, z + wh - 0.55, ww, 0.55), fill: 'rgba(15, 23, 42, 0.42)', m: mat });

  if (lit) {
    // Warm interior glow core for night-window compatibility
    items.push({ d: rectD(x + ww * 0.18, z + wh * 0.22, ww * 0.64, wh * 0.54), fill: GROUND.litCore, m: mat });
  } else {
    // Subtle top-glint sky reflection strip
    items.push({ d: rectD(x + ww * 0.08, z + wh * 0.56, ww * 0.84, wh * 0.24), fill: glint, m: mat });
  }
  // Crisp horizontal sash bar & vertical center mullion on tall windows
  if (wh >= 3.0) {
    items.push({ d: rectD(x, z + wh * 0.48, ww, 0.32), fill: sillCol, m: mat });
  }
  if (wh >= 3.8) {
    const mw = Math.max(0.004, ww * 0.06);
    items.push({ d: rectD(x + ww * 0.5 - mw * 0.5, z, mw, wh), fill: sillCol, m: mat });
  }
}

/** Brick chimney with overhanging stone cap and terracotta chimney pots. */
function chimney(items, u, v, z0, z1, brickCol = '#9d5c48') {
  const hw = 0.036;
  box(items, u - hw, v - hw, u + hw, v + hw, z0, z1, brickCol, 0.75);
  // stone cap
  box(items, u - hw - 0.008, v - hw - 0.008, u + hw + 0.008, v + hw + 0.008, z1, z1 + 1.0, '#d8d2c6', 0.65);
  // terracotta chimney pot(s)
  box(items, u - 0.014, v - 0.014, u + 0.014, v + 0.014, z1 + 1.0, z1 + 2.6, GROUND.pot, 0.6);
}

/** Striped sloped storefront awning along left (v=wallCoord) or right (u=wallCoord) wall. */
function awning(items, a0, a1, wallCoord, zTop, depth, drop, stripes, colA, colB, side = 'left') {
  const step = (a1 - a0) / stripes;
  for (let i = 0; i < stripes; i++) {
    const t0 = a0 + i * step;
    const t1 = t0 + step;
    const col = i % 2 === 0 ? colA : colB;
    const e = shade(col, 0.48);
    if (side === 'left') {
      face(items, [t0, wallCoord, zTop, t1, wallCoord, zTop, t1, wallCoord + depth, zTop - drop, t0, wallCoord + depth, zTop - drop], shade(col, 0.96), e, 0.6);
      face(items, [t0, wallCoord + depth, zTop - drop, t1, wallCoord + depth, zTop - drop, t1, wallCoord + depth, zTop - drop - 1.1, t0, wallCoord + depth, zTop - drop - 1.1], shade(col, 0.74), e, 0.55);
    } else {
      face(items, [wallCoord, t0, zTop, wallCoord, t1, zTop, wallCoord + depth, t1, zTop - drop, wallCoord + depth, t0, zTop - drop], shade(col, 1.04), e, 0.6);
      face(items, [wallCoord + depth, t0, zTop - drop, wallCoord + depth, t1, zTop - drop, wallCoord + depth, t1, zTop - drop - 1.1, wallCoord + depth, t0, zTop - drop - 1.1], shade(col, 0.84), e, 0.55);
    }
  }
}

/** Compact rooftop water tower on steel legs (for classic mid-rise apartments). */
function waterTower(items, u, v, z) {
  const r = 0.068;
  const legH = 3.2;
  const tankH = 5.2;
  for (const [du, dv] of [[-r * 0.7, -r * 0.7], [r * 0.7, -r * 0.7], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7]]) {
    line(items, [u + du, v + dv, z], [u + du, v + dv, z + legH], '#525a63', 0.85);
  }
  box(items, u - r, v - r, u + r, v + r, z + legH, z + legH + tankH, '#9b7b5c', 0.7);
  // steel hoops
  line(items, [u - r, v + r, z + legH + tankH * 0.35], [u + r, v + r, z + legH + tankH * 0.35], '#4b5563', 0.65);
  line(items, [u + r, v - r, z + legH + tankH * 0.35], [u + r, v + r, z + legH + tankH * 0.35], '#4b5563', 0.65);
  // conical roof cap
  const apex = P(u, v, z + legH + tankH + 2.6);
  const c1 = P(u - r, v + r, z + legH + tankH);
  const c2 = P(u + r, v + r, z + legH + tankH);
  const c3 = P(u + r, v - r, z + legH + tankH);
  items.push({ d: polyD([c1, c2, apex]), fill: '#6c757e', stroke: '#3c434a', w: 0.65 });
  items.push({ d: polyD([c2, c3, apex]), fill: '#828b94', stroke: '#3c434a', w: 0.65 });
}

/** Tilted rooftop solar panel array (for modern apartments / towers). */
function solarPanels(items, u0, v0, u1, v1, z, count = 2) {
  const step = (u1 - u0) / count;
  const gap = 0.018;
  for (let i = 0; i < count; i++) {
    const a = u0 + i * step + gap;
    const b = u0 + (i + 1) * step - gap;
    if (b <= a + 0.02) continue;
    // angled panel tilted up toward -v (facing sun)
    face(items, [a, v0, z + 1.8, b, v0, z + 1.8, b, v1, z + 0.4, a, v1, z + 0.4], GROUND.solar, '#172c45', 0.65);
    const um = (a + b) / 2;
    line(items, [um, v0, z + 1.8], [um, v1, z + 0.4], GROUND.solarGrid, 0.55);
    const vm = (v0 + v1) / 2;
    line(items, [a, vm, z + 1.1], [b, vm, z + 1.1], GROUND.solarGrid, 0.55);
  }
}

/** Projecting balcony with concrete slab and railing bars on left (v=vFace) or right (u=vFace) face. */
function balcony(items, a0, a1, wallCoord, z, depth, slabCol, railCol, side = 'left') {
  const e = shade(railCol, 0.5);
  if (side === 'left') {
    box(items, a0, wallCoord, a1, wallCoord + depth, z, z + 0.9, slabCol, 0.55);
    face(items, [a0, wallCoord + depth, z + 0.9, a1, wallCoord + depth, z + 0.9, a1, wallCoord + depth, z + 2.7, a0, wallCoord + depth, z + 2.7], shade(railCol, 0.86), e, 0.55);
    line(items, [a0, wallCoord + depth, z + 2.8], [a1, wallCoord + depth, z + 2.8], shade(railCol, 1.18), 0.7);
  } else {
    box(items, wallCoord, a0, wallCoord + depth, a1, z, z + 0.9, slabCol, 0.55);
    face(items, [wallCoord + depth, a0, z + 0.9, wallCoord + depth, a1, z + 0.9, wallCoord + depth, a1, z + 2.7, wallCoord + depth, a0, z + 2.7], shade(railCol, 0.98), e, 0.55);
    line(items, [wallCoord + depth, a0, z + 2.8], [wallCoord + depth, a1, z + 2.8], shade(railCol, 1.22), 0.7);
  }
}

/** Half extents and height per level. */
const SIZE = [
  null,
  { u: 0.29, v: 0.27, h: 14 },
  { u: 0.34, v: 0.30, h: 24 },
  { u: 0.38, v: 0.34, h: 38 },
  { u: 0.40, v: 0.36, h: 62 },
  { u: 0.40, v: 0.36, h: 86 },
];

/** Windows per face and floor rows per level. */
const GRID = [
  null,
  { cols: 2, rows: 1, step: 8, wh: 3.8 },
  { cols: 3, rows: 2, step: 8.5, wh: 3.8 },
  { cols: 4, rows: 4, step: 9.5, wh: 4.2 },
  { cols: 5, rows: 6, step: 10, wh: 4.5 },
  { cols: 5, rows: 8, step: 10, wh: 4.5 },
];

/**
 * Build the SVG scene of one house variant.
 * @param {number} level 1..4
 * @param {number} variant 0..15
 * @param {{climate?: 'arctic'|'tropic'|null, snowy?: boolean}} [opts]
 * @returns {{w:number,h:number,ax:number,ay:number,items:object[]}} deterministic scene
 */
export function houseScene(level, variant, opts = {}) {
  const lv = Math.max(1, Math.min(5, level | 0));
  const v = Math.abs(variant | 0) % 16;
  const climate = opts.climate || null;
  const snowy = !!opts.snowy;
  const S = SIZE[lv], G = GRID[lv];
  const r = texRng(lv * 101 + v * 7);
  const wall = climate === 'tropic'
    ? mixHex(WALLS[mix(v + lv * 3, WALLS.length)], '#f2e8d4', 0.25)
    : WALLS[mix(v + lv * 3, WALLS.length)];
  const roofBase = ROOFS[mix(v * 5 + lv, ROOFS.length)];
  const roofC = climate === 'arctic' && snowy ? mixHex(roofBase, '#eef3f6', 0.75) : roofBase;
  const H = S.h + Math.floor(r() * 3) * (lv >= 3 ? 4 : 2);
  const u0 = -S.u, u1 = S.u, v0 = -S.v, v1 = S.v;
  const items = [];
  const edge = shade(wall, 0.46);
  const roofEdge = shade(roofC, 0.44);
  const M = faceMats(u0, v0, u1, v1);

  // --- plot: garden for cottages, paved forecourt for blocks (matches the road sidewalk palette).
  // items[0] MUST remain the centred ground plot polygon [-0.46..0.46] for anchor/bounds contracts.
  const groundClimate = climate === 'arctic' && !snowy ? null : climate;
  const garden = groundClimate === 'arctic' ? '#e7edf2' : groundClimate === 'tropic' ? '#a8b46a' : GROUND.garden;
  const paving = groundClimate === 'arctic' ? '#e2e8ee' : groundClimate === 'tropic' ? '#d6c59b' : GROUND.paving;
  const path = groundClimate === 'arctic' ? '#cfd8e0' : groundClimate === 'tropic' ? '#c9b88c' : GROUND.path;
  if (lv <= 2) {
    const plotBorder = snowy ? 'rgba(148, 163, 184, 0.28)' : shade(garden, 0.72);
    face(items, [-0.46, -0.46, 0, 0.46, -0.46, 0, 0.46, 0.46, 0, -0.46, 0.46, 0], garden, plotBorder);
    // inner lawn inset for subtle border depth
    if (!groundClimate) {
      face(items, [-0.41, -0.41, 0.04, 0.41, -0.41, 0.04, 0.41, 0.41, 0.04, -0.41, 0.41, 0.04], GROUND.lawn);
    }
    // front stone walkway + stepping stones from the door to the tile edge
    const doorCenterU = u0 + (u1 - u0) * 0.22;
    face(items, [doorCenterU - 0.065, v1, 0.12, doorCenterU + 0.065, v1, 0.12, doorCenterU + 0.065, 0.45, 0.12, doorCenterU - 0.065, 0.45, 0.12], path, shade(path, 0.74), 0.65);
    line(items, [doorCenterU - 0.055, v1 + 0.07, 0.16], [doorCenterU + 0.055, v1 + 0.07, 0.16], shade(path, 0.78), 0.55);
    line(items, [doorCenterU - 0.055, v1 + 0.13, 0.16], [doorCenterU + 0.055, v1 + 0.13, 0.16], shade(path, 0.78), 0.55);
    // tidy front hedge along the right-front yard edge
    if (!snowy) {
      const hCol = groundClimate === 'tropic' ? '#6d8f44' : GROUND.hedge;
      box(items, 0.06, 0.39, 0.41, 0.44, 0, 2.4, hCol, 0.6);
    }
  } else {
    face(items, [-0.46, -0.46, 0, 0.46, -0.46, 0, 0.46, 0.46, 0, -0.46, 0.46, 0], paving, shade(paving, 0.68));
    // kerb ring & courtyard paving joint lines
    const kerbCol = groundClimate === 'arctic' ? '#eef3f7' : GROUND.kerb;
    face(items, [-0.44, -0.44, 0.12, 0.44, -0.44, 0.12, 0.44, -0.37, 0.12, -0.44, -0.37, 0.12], kerbCol);
    face(items, [-0.44, 0.38, 0.12, 0.44, 0.38, 0.12, 0.44, 0.44, 0.12, -0.44, 0.44, 0.12], kerbCol);
    line(items, [-0.44, 0.38, 0.15], [0.44, 0.38, 0.15], GROUND.pavingJoint, 0.55);
    // Deterministic street-edge micro-props along v = 0.40
    if (v % 2 === 0) {
      // Boxed planter / street shrub + bollard pair
      box(items, -0.35, 0.37, -0.25, 0.43, 0.12, 1.7, '#8c7a68', 0.5);
      box(items, -0.33, 0.38, -0.27, 0.42, 1.7, 3.2, snowy ? '#dce4ec' : GROUND.hedgeLight, 0.45);
      line(items, [0.24, 0.40, 0.12], [0.24, 0.40, 1.65], '#334155', 1.15);
      line(items, [0.33, 0.40, 0.12], [0.33, 0.40, 1.65], '#334155', 1.15);
    } else {
      // Bike-rack tick + boxed planter
      line(items, [-0.33, 0.40, 0.12], [-0.33, 0.40, 1.4], '#475569', 0.8);
      line(items, [-0.25, 0.40, 0.12], [-0.25, 0.40, 1.4], '#475569', 0.8);
      line(items, [-0.33, 0.40, 1.4], [-0.25, 0.40, 1.4], '#64748b', 0.85);
      box(items, 0.25, 0.37, 0.35, 0.43, 0.12, 1.7, '#8c7a68', 0.5);
      box(items, 0.27, 0.38, 0.33, 0.42, 1.7, 3.2, snowy ? '#dce4ec' : GROUND.hedgeLight, 0.45);
    }
  }

  // --- Level 5: Age VI Smart-City Town Tower (titanium-glass eco-tower, cantilevered sky-gardens, cyan LED ribs, rooftop eVTOL pad) ---
  if (lv === 5) {
    groundShadow(items, u0, v0, u1, v1, -0.45, 0.45, 0.055);
    const h5 = 82 + (v % 4) * 6;
    const tiWall = ['#cbd5e1', '#b8c7d9', '#c2d2dc', '#b4c2d0'][v % 4];
    const glassL = '#16283d', glassR = '#1f3b57';
    const cyan = '#06b6d4', cyanHi = '#22d3ee', violet = '#8b5cf6';

    // Titanium-slate podium base
    box(items, u0 - 0.015, v0 - 0.015, u1 + 0.015, v1 + 0.015, 0, 10, '#334155', 0.75);
    face(items, [u0 - 0.015, v1 + 0.018, 2.2, u1 + 0.015, v1 + 0.018, 2.2, u1 + 0.015, v1 + 0.018, 7.6, u0 - 0.015, v1 + 0.018, 7.6], '#0f172a', cyan, 0.55);
    face(items, [u1 + 0.018, v0 - 0.015, 2.2, u1 + 0.018, v1 + 0.015, 2.2, u1 + 0.018, v1 + 0.015, 7.6, u1 + 0.018, v0 - 0.015, 7.6], '#1e293b', cyan, 0.55);

    // Lower curtain-wall shaft (z: 10..h5*0.58)
    const zMid = Math.round(h5 * 0.58);
    face(items, [u0, v1, 10, u1, v1, 10, u1, v1, zMid, u0, v1, zMid], glassL, '#0f172a', 0.8);
    face(items, [u1, v0, 10, u1, v1, 10, u1, v1, zMid, u1, v0, zMid], glassR, '#0f172a', 0.8);
    // Horizontal titanium floor spandrels & lit eco-windows
    for (let z = 14; z < zMid - 2; z += 6.5) {
      line(items, [u0, v1 + 0.004, z], [u1, v1 + 0.004, z], tiWall, 1.0);
      line(items, [u1 + 0.004, v0, z], [u1 + 0.004, v1, z], shade(tiWall, 1.08), 1.0);
      if (r() < 0.45) line(items, [u0 + 0.08, v1 + 0.005, z + 2.8], [u1 - 0.08, v1 + 0.005, z + 2.8], '#67e8f9', 1.1);
      if (r() < 0.35) line(items, [u1 + 0.005, v0 + 0.08, z + 2.8], [u1 + 0.005, v1 - 0.08, z + 2.8], '#bae6fd', 1.0);
    }

    // Cantilevered mid-tower sky-garden terrace
    const sgU0 = u0 - 0.035, sgU1 = u1 + 0.035, sgV0 = v0 - 0.035, sgV1 = v1 + 0.035;
    box(items, sgU0, sgV0, sgU1, sgV1, zMid, zMid + 2.8, tiWall, 0.65);
    face(items, [sgU0 + 0.03, sgV0 + 0.03, zMid + 2.9, sgU1 - 0.03, sgV0 + 0.03, zMid + 2.9, sgU1 - 0.03, sgV1 - 0.03, zMid + 2.9, sgU0 + 0.03, sgV1 - 0.03, zMid + 2.9], '#22c55e', '#15803d', 0.55);
    // Cantilevered lush planter tufts on front corners
    box(items, sgU0 + 0.03, sgV1 - 0.14, sgU0 + 0.18, sgV1 - 0.02, zMid + 2.8, zMid + 6.2, '#16a34a', 0.45);
    box(items, sgU1 - 0.18, sgV1 - 0.14, sgU1 - 0.03, sgV1 - 0.02, zMid + 2.8, zMid + 6.0, '#22c55e', 0.45);

    // Upper setback titanium-glass tower shaft (zMid+2.8 .. h5)
    const uu0 = u0 * 0.78, uu1 = u1 * 0.78, uv0 = v0 * 0.78, uv1 = v1 * 0.78;
    face(items, [uu0, uv1, zMid + 2.8, uu1, uv1, zMid + 2.8, uu1, uv1, h5, uu0, uv1, h5], shade(glassL, 1.08), '#0f172a', 0.75);
    face(items, [uu1, uv0, zMid + 2.8, uu1, uv1, zMid + 2.8, uu1, uv1, h5, uu1, uv0, h5], shade(glassR, 1.08), '#0f172a', 0.75);
    for (let z = zMid + 8; z < h5 - 2; z += 6.5) {
      line(items, [uu0, uv1 + 0.004, z], [uu1, uv1 + 0.004, z], tiWall, 0.9);
      line(items, [uu1 + 0.004, uv0, z], [uu1 + 0.004, uv1, z], shade(tiWall, 1.1), 0.9);
    }

    // Glowing electric-cyan & neural-violet vertical LED ribs
    line(items, [u0, v1 + 0.006, 10], [u0, v1 + 0.006, zMid], cyan, 1.35);
    line(items, [u1 + 0.006, v1 + 0.006, 10], [u1 + 0.006, v1 + 0.006, zMid], cyanHi, 1.45);
    line(items, [uu1 + 0.006, uv1 + 0.006, zMid + 2.8], [uu1 + 0.006, uv1 + 0.006, h5], cyanHi, 1.35);
    line(items, [uu1 + 0.006, uv0, zMid + 2.8], [uu1 + 0.006, uv0, h5], violet, 1.1);

    // Rooftop eVTOL landing pad + cyan illuminated ring + neural beacon spire
    face(items, [uu0, uv0, h5, uu1, uv0, h5, uu1, uv1, h5, uu0, uv1, h5], '#1e293b', tiWall, 0.85);
    const [cx, cy] = P(0, 0, h5 + 0.4);
    items.push({ d: ellipseD(cx, cy, 5.4, 2.7), fill: '#0f172a', stroke: cyanHi, w: 1.0 });
    items.push({ d: ellipseD(cx, cy, 2.6, 1.3), fill: 'none', stroke: violet, w: 0.7 });
    const [sx0, sy0] = P(uu0 + 0.07, uv0 + 0.07, h5);
    const [sx1, sy1] = P(uu0 + 0.07, uv0 + 0.07, h5 + 14);
    items.push({ d: 'M' + f1(sx0) + ' ' + f1(sy0) + 'L' + f1(sx1) + ' ' + f1(sy1), stroke: '#94a3b8', w: 1.1 });
    items.push({ d: circleD(sx1, sy1, 1.4), fill: cyanHi });

    return { w: TILE_W, h: TILE_H + TALL, ax: HALF_W, ay: HALF_H + TALL, items };
  }

  // --- soft directional ground contact shadow ---
  groundShadow(items, u0, v0, u1, v1, -0.45, 0.45, lv >= 3 ? 0.06 : 0.08);

  // --- dressed stone foundation plinth (slightly oversailing base course) ---
  const px0 = u0 - 0.022, px1 = u1 + 0.022, py0 = v0 - 0.022, py1 = v1 + 0.022, PZ = lv >= 3 ? 2.4 : 2.0;
  const plinthCol = mixHex(wall, GROUND.stone, 0.45);
  face(items, [px0, py1, 0, px1, py1, 0, px1, py1, PZ, px0, py1, PZ], shade(plinthCol, 0.62), shade(plinthCol, 0.34), 0.8);
  face(items, [px1, py0, 0, px1, py1, 0, px1, py1, PZ, px1, py0, PZ], shade(plinthCol, 0.78), shade(plinthCol, 0.38), 0.8);
  face(items, [px0, py0, PZ, px1, py0, PZ, px1, py1, PZ, px0, py1, PZ], shade(plinthCol, 1.02));

  // --- walls: left face darkest (0.74), right face mid (0.88) (sun from upper right) ---
  face(items, [u0, v1, PZ, u1, v1, PZ, u1, v1, H, u0, v1, H], shade(wall, 0.74), edge);
  face(items, [u1, v0, PZ, u1, v1, PZ, u1, v1, H, u1, v0, H], shade(wall, 0.88), edge);

  // --- corner masonry quoins / pilasters on lv >= 2 ---
  if (lv >= 2) {
    const quoinColL = shade(GROUND.stoneLight, 0.82);
    const quoinColR = shade(GROUND.stoneLight, 0.96);
    const qStep = lv >= 3 ? 4.2 : 3.4;
    const qStart = lv >= 3 ? 9.4 : PZ + 0.4;
    let qi = 0;
    for (let qz = qStart; qz + 2.0 < H - 1.2; qz += qStep, qi++) {
      const qw = qi % 2 === 0 ? 0.042 : 0.026;
      const qh = 2.0;
      face(items, [u1 - qw, v1 + 0.004, qz, u1 + 0.004, v1 + 0.004, qz, u1 + 0.004, v1 + 0.004, qz + qh, u1 - qw, v1 + 0.004, qz + qh], quoinColL);
      face(items, [u1 + 0.004, v1 - qw, qz, u1 + 0.004, v1 + 0.004, qz, u1 + 0.004, v1 + 0.004, qz + qh, u1 + 0.004, v1 - qw, qz + qh], quoinColR);
      // Outer flank corner pilaster ticks
      face(items, [u0, v1 + 0.004, qz, u0 + qw * 0.8, v1 + 0.004, qz, u0 + qw * 0.8, v1 + 0.004, qz + qh, u0, v1 + 0.004, qz + qh], quoinColL);
    }
  }

  // --- ground-floor commercial / lobby base treatment on level 3-5 blocks ---
  const mixedUse = lv >= 3 && (v % 2 === 0);
  if (lv >= 3) {
    const baseZ = 8.4;
    const baseCol = mixHex(wall, '#8b7b6b', 0.35);
    face(items, [u0, v1 + 0.003, PZ, u1, v1 + 0.003, PZ, u1, v1 + 0.003, baseZ, u0, v1 + 0.003, baseZ], shade(baseCol, 0.72), shade(baseCol, 0.45), 0.7);
    face(items, [u1 + 0.003, v0, PZ, u1 + 0.003, v1, PZ, u1 + 0.003, v1, baseZ, u1 + 0.003, v0, baseZ], shade(baseCol, 0.86), shade(baseCol, 0.48), 0.7);
    // stone belt course above ground floor
    face(items, [u0 - 0.008, v1 + 0.01, baseZ, u1 + 0.01, v1 + 0.01, baseZ, u1 + 0.01, v1 + 0.01, baseZ + 0.9, u0 - 0.008, v1 + 0.01, baseZ + 0.9], shade(GROUND.stoneLight, 0.86));
    face(items, [u1 + 0.01, v0 - 0.008, baseZ, u1 + 0.01, v1 + 0.01, baseZ, u1 + 0.01, v1 + 0.01, baseZ + 0.9, u1 + 0.01, v0 - 0.008, baseZ + 0.9], GROUND.stoneLight);
    if (mixedUse) {
      // glowing ground-floor display windows + signage fascia band + vertical display mullions + striped shopfront awning(s)
      const awCol = GROUND.awningA[v % GROUND.awningA.length];
      const fasciaCol = shade(awCol, 0.62);
      const winZ0 = PZ + 0.6, winZ1 = baseZ - 1.4;
      face(items, [u0 + 0.06, v1 + 0.005, winZ0, u1 - 0.06, v1 + 0.005, winZ0, u1 - 0.06, v1 + 0.005, winZ1, u0 + 0.06, v1 + 0.005, winZ1], GROUND.lit, '#59442c', 0.65);
      face(items, [u1 + 0.005, v0 + 0.08, winZ0, u1 + 0.005, v1 - 0.08, winZ0, u1 + 0.005, v1 - 0.08, winZ1, u1 + 0.005, v0 + 0.08, winZ1], shade(GROUND.lit, 0.92), '#59442c', 0.65);
      // Signage fascia band above display glass
      face(items, [u0 + 0.04, v1 + 0.007, winZ1, u1 - 0.04, v1 + 0.007, winZ1, u1 - 0.04, v1 + 0.007, baseZ - 0.15, u0 + 0.04, v1 + 0.007, baseZ - 0.15], fasciaCol, shade(fasciaCol, 0.55), 0.5);
      face(items, [u1 + 0.007, v0 + 0.06, winZ1, u1 + 0.007, v1 - 0.06, winZ1, u1 + 0.007, v1 - 0.06, baseZ - 0.15, u1 + 0.007, v0 + 0.06, baseZ - 0.15], shade(fasciaCol, 1.12), shade(fasciaCol, 0.55), 0.5);
      // 2-3 vertical display mullions across storefront windows
      const mullCount = (v % 4 === 0) ? 3 : 2;
      for (let m = 1; m <= mullCount; m++) {
        const mf = m / (mullCount + 1);
        const mu = (u0 + 0.06) + ((u1 - 0.06) - (u0 + 0.06)) * mf;
        line(items, [mu, v1 + 0.008, winZ0], [mu, v1 + 0.008, winZ1], '#4a3a2a', 0.65);
        const mv = (v0 + 0.08) + ((v1 - 0.08) - (v0 + 0.08)) * mf;
        line(items, [u1 + 0.008, mv, winZ0], [u1 + 0.008, mv, winZ1], '#4a3a2a', 0.65);
      }
      // Striped awning on front-left; wrap onto BOTH street-facing sides on corner variants (v % 4 === 0)
      awning(items, u0 + 0.03, u1 - 0.03, v1, baseZ - 0.3, 0.085, 2.0, 5, awCol, GROUND.awningB, 'left');
      if (v % 4 === 0) {
        awning(items, v0 + 0.05, v1 - 0.03, u1, baseZ - 0.3, 0.085, 2.0, 5, awCol, GROUND.awningB, 'right');
      }
    } else {
      // recessed lobby entrance with glazed door + projecting canopy
      const entU0 = -0.11, entU1 = 0.11;
      face(items, [entU0, v1 + 0.005, PZ, entU1, v1 + 0.005, PZ, entU1, v1 + 0.005, baseZ - 0.8, entU0, v1 + 0.005, baseZ - 0.8], GROUND.lit, '#3b2e23', 0.65);
      line(items, [0, v1 + 0.007, PZ], [0, v1 + 0.007, baseZ - 0.8], '#3b2e23', 0.7);
      box(items, entU0 - 0.03, v1, entU1 + 0.03, v1 + 0.075, baseZ - 1.1, baseZ - 0.1, shade(roofC, 0.95), 0.6);
    }
  }

  // --- rich fenestration: framed windows with sills, lintels, reflective glints & shutters ---
  const glassL = shade(GROUND.glass, lv >= 3 ? 0.96 : 0.92);
  const glassR = shade(GROUND.glassLight, lv >= 3 ? 0.98 : 0.92);
  const cols = G.cols, step = G.step, ww = lv >= 3 ? 0.068 : 0.064;
  const rows = G.rows;
  const z0 = lv >= 3 ? 10.6 : 5.6;
  const usable = Math.max(6, H - 5.2 - z0);
  const rowH = lv >= 3 ? usable / rows : step + G.wh;
  const wh = lv >= 3 ? Math.min(4.6, rowH * 0.54) : G.wh;
  const shutterCol = lv <= 2 && (v % 2 === 0) ? GROUND.shutter[v % GROUND.shutter.length] : null;
  const trimCol = lv <= 2 && (v % 2 === 1) ? GROUND.sill : null;
  const railCol = mixHex(roofC, '#4e5b68', 0.5);

  for (let row = 0; row < rows; row++) {
    const zb = z0 + row * rowH;
    // floor-slab stringcourses on BOTH visible faces for multi-story blocks
    if (lv >= 3 && row > 0) {
      const sz = zb - 1.4;
      face(items, [u0 - 0.005, v1 + 0.008, sz, u1 + 0.008, v1 + 0.008, sz, u1 + 0.008, v1 + 0.008, sz + 0.75, u0 - 0.005, v1 + 0.008, sz + 0.75], shade(wall, 0.92));
      face(items, [u1 + 0.008, v0 - 0.005, sz, u1 + 0.008, v1 + 0.008, sz, u1 + 0.008, v1 + 0.008, sz + 0.75, u1 + 0.008, v0 - 0.005, sz + 0.75], shade(wall, 1.04));
    }
    for (let c = 0; c < cols; c++) {
      const litL = r() < (0.14 + row * 0.015);
      const litR = r() < (0.14 + row * 0.015);
      const t = (c + 0.5) / cols;
      // On level 1-2 ground floor, skip the leftmost window bay where the front door sits
      const skipDoorBay = lv <= 2 && row === 0 && c === 0;
      const lx = (u1 - u0) * (0.12 + 0.76 * t) - ww * 0.5;
      if (!skipDoorBay) {
        drawWindow(items, lx, zb, ww, wh, M.left, {
          lit: litL, side: 'left', glass: glassL, shutter: shutterCol, trim: trimCol,
        });
      }
      const rx = (v1 - v0) * (0.12 + 0.76 * t) - ww * 0.5;
      drawWindow(items, rx, zb, ww, wh, M.right, {
        lit: litR, side: 'right', glass: glassR, shutter: shutterCol, trim: trimCol,
      });
    }
    // balconies with railings on mid/high-rise apartment blocks (alternate bays/floors)
    if (lv >= 3 && row >= 1 && (row % 2 === 1 || lv === 4)) {
      const balU0 = u0 + (u1 - u0) * 0.24;
      const balU1 = u0 + (u1 - u0) * 0.76;
      balcony(items, balU0, balU1, v1, zb - 0.9, 0.052, shade(wall, 0.96), railCol, 'left');
      if (lv === 4 && row % 2 === 1) {
        const balV0 = v0 + (v1 - v0) * 0.26;
        const balV1 = v0 + (v1 - v0) * 0.74;
        balcony(items, balV0, balV1, u1, zb - 0.9, 0.052, shade(wall, 1.02), railCol, 'right');
      }
    }
  }

  // --- distinct front entrance with stoop, framed paneled door & porch canopy (levels 1-2) ---
  if (lv <= 2) {
    const dx = (u1 - u0) * 0.14;
    const dw = 0.095, dh = 6.2;
    // pale door surround frame + timber door + transom fanlight
    items.push({ d: roundRectD(dx - 0.01, PZ, dw + 0.02, dh + 0.5, 0.01, 0.5), fill: GROUND.doorFrame, m: M.left });
    items.push({ d: roundRectD(dx, PZ, dw, dh, 0.008, 0.45), fill: shade(GROUND.door, 1.05), m: M.left });
    items.push({ d: rectD(dx + 0.014, PZ + dh - 1.5, dw - 0.028, 1.05), fill: GROUND.lit, m: M.left });
    // stone stoop steps
    const du0 = u0 + dx - 0.02, du1 = u0 + dx + dw + 0.02;
    box(items, du0, v1, du1, v1 + 0.068, 0, 1.3, GROUND.stone, 0.6);
    box(items, du0 + 0.008, v1 + 0.04, du1 - 0.008, v1 + 0.105, 0, 0.65, GROUND.stoneLight, 0.5);
    // pitched door canopy
    face(items, [du0 - 0.01, v1, PZ + dh + 1.0, du1 + 0.01, v1, PZ + dh + 1.0, du1 + 0.01, v1 + 0.075, PZ + dh + 0.1, du0 - 0.01, v1 + 0.075, PZ + dh + 0.1], shade(roofC, 0.96), roofEdge, 0.65);
  }

  // --- roofline & architectural silhouette ---
  if (lv <= 2) {
    // eave shadow + pale fascia cornice band under the roof overhang
    face(items, [u0, v1, H - 1.8, u1, v1, H - 1.8, u1, v1, H, u0, v1, H], GROUND.eaveShadow);
    face(items, [u1, v0, H - 1.8, u1, v1, H - 1.8, u1, v1, H, u1, v0, H], GROUND.eaveShadow);
    face(items, [u0, v1 + 0.004, H - 0.7, u1 + 0.004, v1 + 0.004, H - 0.7, u1 + 0.004, v1 + 0.004, H + 0.1, u0, v1 + 0.004, H + 0.1], shade(GROUND.sill, 0.88));
    face(items, [u1 + 0.004, v0, H - 0.7, u1 + 0.004, v1 + 0.004, H - 0.7, u1 + 0.004, v1 + 0.004, H + 0.1, u1 + 0.004, v0, H + 0.1], GROUND.sill);

    const o = 0.042, rh = lv === 1 ? 9.0 : 11.0, eave = H;
    const ru0 = u0 - o, ru1 = u1 + o, rv0 = v0 - o, rv1 = v1 + o;
    const gable = shade(wall, 0.82);
    const mansard = lv === 2 && v % 4 === 3;
    const hipped = !mansard && v % 3 === 2;
    const ridgeTrim = snowy ? '#f8fafc' : shade(roofC, 1.24);
    const courseCol = shade(roofC, 0.72);

    if (mansard) {
      // --- mansardRoof archetype: steep slate curb with 2 inset dormers + flat crown ---
      const slateCol = snowy ? mixHex('#4a5568', '#eef3f6', 0.55) : '#475569';
      const slateEdge = shade(slateCol, 0.45);
      const curbH = 7.4;
      const ins = 0.095;
      const mu0 = u0 + ins, mu1 = u1 - ins, mv0 = v0 + ins, mv1 = v1 - ins;
      // Steep curb slopes (back, front-left, front-right)
      face(items, [ru0, rv0, eave, ru1, rv0, eave, mu1, mv0, eave + curbH, mu0, mv0, eave + curbH], shade(slateCol, 1.12), slateEdge);
      face(items, [ru0, rv1, eave, ru1, rv1, eave, mu1, mv1, eave + curbH, mu0, mv1, eave + curbH], shade(slateCol, 0.86), slateEdge);
      face(items, [ru1, rv0, eave, ru1, rv1, eave, mu1, mv1, eave + curbH, mu1, mv0, eave + curbH], shade(slateCol, 0.98), slateEdge);
      // Flat crown deck with cornice rim
      face(items, [mu0, mv0, eave + curbH, mu1, mv0, eave + curbH, mu1, mv1, eave + curbH, mu0, mv1, eave + curbH], snowy ? '#edf2f7' : shade(slateCol, 1.18), slateEdge);
      // 2 inset mansard dormers on front curb slope
      for (const frac of [0.30, 0.70]) {
        const du = u0 + (u1 - u0) * frac;
        box(items, du - 0.052, mv1 - 0.02, du + 0.052, rv1 - 0.025, eave + 1.0, eave + 5.2, wall, 0.55);
        face(items, [du - 0.032, rv1 - 0.021, eave + 1.6, du + 0.032, rv1 - 0.021, eave + 1.6, du + 0.032, rv1 - 0.021, eave + 4.4, du - 0.032, rv1 - 0.021, eave + 4.4], r() < 0.35 ? GROUND.lit : GROUND.glass, GROUND.sill, 0.5);
        face(items, [du - 0.058, mv1 - 0.02, eave + 5.2, du + 0.058, mv1 - 0.02, eave + 5.2, du + 0.058, rv1 - 0.015, eave + 5.0, du - 0.058, rv1 - 0.015, eave + 5.0], snowy ? '#f8fafc' : shade(slateCol, 1.08), slateEdge, 0.5);
      }
      if (snowy) {
        line(items, [mu0, mv1, eave + curbH + 0.25], [mu1, mv1, eave + curbH + 0.25], '#f8fafc', 1.35);
        line(items, [ru0, rv1, eave + 0.2], [ru1, rv1, eave + 0.2], '#f8fafc', 1.3);
        line(items, [ru1, rv0, eave + 0.2], [ru1, rv1, eave + 0.2], '#f8fafc', 1.3);
      }
    } else if (hipped) {
      // --- hipped roof with ridge cap & tile courses ---
      const inset = 0.14;
      const vm = (v0 + v1) / 2;
      const hu0 = u0 + inset, hu1 = u1 - inset;
      // back slope, front slope, right hip triangle
      face(items, [ru0, rv0, eave, ru1, rv0, eave, hu1, vm, eave + rh, hu0, vm, eave + rh], shade(roofC, 1.14), roofEdge);
      face(items, [ru0, rv1, eave, ru1, rv1, eave, hu1, vm, eave + rh, hu0, vm, eave + rh], shade(roofC, 0.90), roofEdge);
      face(items, [ru1, rv0, eave, ru1, rv1, eave, hu1, vm, eave + rh], shade(roofC, 1.02), roofEdge);
      // roof tile course lines on front slope
      for (const f of [0.35, 0.68]) {
        line(items, [ru0 + (hu0 - ru0) * f, rv1 + (vm - rv1) * f, eave + rh * f], [ru1 + (hu1 - ru1) * f, rv1 + (vm - rv1) * f, eave + rh * f], courseCol, 0.55);
      }
      // crisp ridge cap trim (+ snow-drift eave lips when snowy)
      line(items, [hu0, vm, eave + rh + 0.3], [hu1, vm, eave + rh + 0.3], ridgeTrim, 1.35);
      if (snowy) {
        line(items, [ru0, rv1, eave + 0.2], [ru1, rv1, eave + 0.2], '#f8fafc', 1.3);
        line(items, [ru1, rv0, eave + 0.2], [ru1, rv1, eave + 0.2], '#f8fafc', 1.3);
      }
    } else if (v % 2 === 0) {
      // --- pitched gable roof (ridge along u) ---
      const vm = (v0 + v1) / 2;
      face(items, [ru0, rv0, eave, ru1, rv0, eave, ru1, vm, eave + rh, ru0, vm, eave + rh], shade(roofC, 1.14), roofEdge);
      face(items, [ru0, vm, eave + rh, ru1, vm, eave + rh, ru1, rv1, eave, ru0, rv1, eave], shade(roofC, 0.90), roofEdge);
      // tile/slate course lines on visible front slope
      for (const f of [0.33, 0.66]) {
        const vv = rv1 + (vm - rv1) * f;
        line(items, [ru0, vv, eave + rh * f], [ru1, vv, eave + rh * f], courseCol, 0.55);
      }
      // flush glazed roof skylight on standard pitched gables (v % 3 === 1)
      if (v % 3 === 1) {
        const sf0 = 0.26, sf1 = 0.62;
        const sv0 = rv1 + (vm - rv1) * sf0, sv1 = rv1 + (vm - rv1) * sf1;
        const sz0 = eave + rh * sf0 + 0.25, sz1 = eave + rh * sf1 + 0.25;
        const su0 = u0 + (u1 - u0) * 0.28, su1 = u0 + (u1 - u0) * 0.56;
        face(items, [su0, sv0, sz0, su1, sv0, sz0, su1, sv1, sz1, su0, sv1, sz1], '#7db5d8', '#334155', 0.65);
        line(items, [(su0 + su1) * 0.5, sv0, sz0], [(su0 + su1) * 0.5, sv1, sz1], '#cbd5e1', 0.45);
      }
      // ridge trim cap (+ snow-drift eave lip when snowy)
      line(items, [ru0, vm, eave + rh + 0.3], [ru1, vm, eave + rh + 0.3], ridgeTrim, 1.35);
      if (snowy) {
        line(items, [ru0, rv1, eave + 0.2], [ru1, rv1, eave + 0.2], '#f8fafc', 1.3);
      }
      // right gable triangle with attic oculus/vent
      face(items, [u1, v0, eave, u1, v1, eave, u1, vm, eave + rh], gable, edge);
      const [ox, oy] = P(u1 + 0.004, vm, eave + rh * 0.44);
      items.push({ d: circleD(ox, oy, 1.5), fill: GROUND.glassLight, stroke: GROUND.sill, w: 0.65 });
      // dormer window on front slope for level 2 (and alternating level 1)
      if (lv === 2 || v % 4 === 0) {
        const du = (u0 + u1) / 2;
        box(items, du - 0.065, 0.02, du + 0.065, v1 - 0.03, eave + 1.4, eave + 5.8, wall, 0.65);
        face(items, [du - 0.038, v1 - 0.026, eave + 2.2, du + 0.038, v1 - 0.026, eave + 2.2, du + 0.038, v1 - 0.026, eave + 5.0, du - 0.038, v1 - 0.026, eave + 5.0], r() < 0.35 ? GROUND.lit : GROUND.glass, GROUND.sill, 0.55);
        pitched(items, du - 0.072, 0.01, du + 0.072, v1 - 0.02, eave + 5.8, 2.8, 'v', roofC);
      }
    } else {
      // --- pitched gable roof (ridge along v) ---
      const um = (u0 + u1) / 2;
      face(items, [ru0, rv0, eave, um, rv0, eave + rh, um, rv1, eave + rh, ru0, rv1, eave], shade(roofC, 1.14), roofEdge);
      face(items, [um, rv0, eave + rh, ru1, rv0, eave, ru1, rv1, eave, um, rv1, eave + rh], shade(roofC, 0.90), roofEdge);
      for (const f of [0.33, 0.66]) {
        const uu = ru1 + (um - ru1) * f;
        line(items, [uu, rv0, eave + rh * f], [uu, rv1, eave + rh * f], courseCol, 0.55);
      }
      // flush glazed roof skylight on standard pitched gables (v % 3 === 1)
      if (v % 3 === 1) {
        const sf0 = 0.26, sf1 = 0.62;
        const su0 = ru1 + (um - ru1) * sf0, su1 = ru1 + (um - ru1) * sf1;
        const sz0 = eave + rh * sf0 + 0.25, sz1 = eave + rh * sf1 + 0.25;
        const sv0 = v0 + (v1 - v0) * 0.28, sv1 = v0 + (v1 - v0) * 0.58;
        face(items, [su0, sv0, sz0, su0, sv1, sz0, su1, sv1, sz1, su1, sv0, sz1], '#8dc5e6', '#334155', 0.65);
        line(items, [su0, (sv0 + sv1) * 0.5, sz0], [su1, (sv0 + sv1) * 0.5, sz1], '#cbd5e1', 0.45);
      }
      line(items, [um, rv0, eave + rh + 0.3], [um, rv1, eave + rh + 0.3], ridgeTrim, 1.35);
      if (snowy) {
        line(items, [ru1, rv0, eave + 0.2], [ru1, rv1, eave + 0.2], '#f8fafc', 1.3);
      }
      // front gable triangle with attic window
      face(items, [u0, v1, eave, u1, v1, eave, um, v1, eave + rh], gable, edge);
      const [ox, oy] = P(um, v1 + 0.004, eave + rh * 0.44);
      items.push({ d: circleD(ox, oy, 1.5), fill: GROUND.glass, stroke: shade(GROUND.sill, 0.88), w: 0.65 });
    }
    // brick chimney with stone cap and chimney pot
    if (v % 4 !== 3) {
      const cu = v % 4 === 0 ? u0 + 0.12 : u1 - 0.13;
      const cv = v % 2 ? v1 - 0.14 : v0 + 0.12;
      chimney(items, cu, cv, eave + rh * 0.42, eave + rh * 0.42 + 5.2, '#9e5b46');
    }
  } else {
    // --- flat roof: top cornice, light roof deck inset behind parapet ring with pale coping stones ---
    const pw = 3.2;
    const coping = snowy ? '#f8fafc' : GROUND.stoneLight;
    const deckCol = snowy ? '#edf2f7' : shade(roofC, 0.98);
    const deckInner = snowy ? '#f8fafc' : shade(roofC, 1.12);
    // decorative top cornice band
    face(items, [u0 - 0.012, v1 + 0.012, H - 1.2, u1 + 0.012, v1 + 0.012, H - 1.2, u1 + 0.012, v1 + 0.012, H + 0.1, u0 - 0.012, v1 + 0.012, H + 0.1], shade(GROUND.stoneLight, 0.84), shade(GROUND.stoneLight, 0.48), 0.65);
    face(items, [u1 + 0.012, v0 - 0.012, H - 1.2, u1 + 0.012, v1 + 0.012, H - 1.2, u1 + 0.012, v1 + 0.012, H + 0.1, u1 + 0.012, v0 - 0.012, H + 0.1], GROUND.stoneLight, shade(GROUND.stoneLight, 0.52), 0.65);
    // roof membrane deck
    face(items, [u0, v0, H, u1, v0, H, u1, v1, H, u0, v1, H], deckCol, shade(roofC, 0.58));
    face(items, [u0 + 0.04, v0 + 0.04, H + 0.05, u1 - 0.04, v0 + 0.04, H + 0.05, u1 - 0.04, v1 - 0.04, H + 0.05, u0 + 0.04, v1 - 0.04, H + 0.05], deckInner);
    // parapet walls
    face(items, [u0, v1, H, u1, v1, H, u1, v1, H + pw, u0, v1, H + pw], shade(wall, 0.68), edge);
    face(items, [u1, v0, H, u1, v1, H, u1, v1, H + pw, u1, v0, H + pw], shade(wall, 0.82), edge);
    face(items, [u0, v0, H, u1, v0, H, u1, v0, H + pw * 0.75, u0, v0, H + pw * 0.75], shade(wall, 0.96), edge);
    // pale stone coping caps along the parapet ring (#f8fafc when snowy)
    face(items, [u0, v1, H + pw, u1, v1, H + pw, u1, v1 - 0.022, H + pw, u0, v1 - 0.022, H + pw], snowy ? '#f8fafc' : shade(coping, 0.96), shade(coping, 0.55), 0.55);
    face(items, [u1, v0, H + pw, u1, v1, H + pw, u1 - 0.022, v1, H + pw, u1 - 0.022, v0, H + pw], coping, shade(coping, 0.55), 0.55);
    face(items, [u0, v0, H + pw * 0.75, u1, v0, H + pw * 0.75, u1, v0 + 0.022, H + pw * 0.75, u0, v0 + 0.022, H + pw * 0.75], coping);

    // rooftop penthouse stair headhouse + door
    const uz = H + 0.3, ux = u1 - 0.21, uy = v0 + 0.15;
    box(items, ux - 0.11, uy - 0.09, ux + 0.11, uy + 0.09, uz, uz + 6.8, shade(wall, 0.92), 0.75);
    if (snowy) {
      face(items, [ux - 0.11, uy - 0.09, uz + 6.85, ux + 0.11, uy - 0.09, uz + 6.85, ux + 0.11, uy + 0.09, uz + 6.85, ux - 0.11, uy + 0.09, uz + 6.85], '#f8fafc');
    }
    face(items, [ux - 0.04, uy + 0.093, uz + 0.3, ux + 0.04, uy + 0.093, uz + 0.3, ux + 0.04, uy + 0.093, uz + 4.8, ux - 0.04, uy + 0.093, uz + 4.8], GROUND.unitDark);

    // 4 deterministic flat-roof archetypes dispatched by v % 4
    const roofArchetype = v % 4;
    if (roofArchetype === 0) {
      // 0: Water-tower & vent stack
      box(items, u0 + 0.09, v0 + 0.08, u0 + 0.23, v0 + 0.19, uz, uz + 3.4, GROUND.unit, 0.65);
      if (snowy) {
        face(items, [u0 + 0.09, v0 + 0.08, uz + 3.45, u0 + 0.23, v0 + 0.08, uz + 3.45, u0 + 0.23, v0 + 0.19, uz + 3.45, u0 + 0.09, v0 + 0.19, uz + 3.45], '#f8fafc');
      } else {
        face(items, [u0 + 0.11, v0 + 0.10, uz + 3.5, u0 + 0.21, v0 + 0.10, uz + 3.5, u0 + 0.21, v0 + 0.17, uz + 3.5, u0 + 0.11, v0 + 0.17, uz + 3.5], GROUND.unitDark);
      }
      waterTower(items, u0 + 0.16, v1 - 0.16, uz);
      // Galvanized exhaust vent stack with rain cap
      box(items, u1 - 0.16, v1 - 0.17, u1 - 0.10, v1 - 0.11, uz, uz + 5.4, '#94a3b8', 0.55);
      box(items, u1 - 0.175, v1 - 0.185, u1 - 0.085, v1 - 0.095, uz + 5.4, uz + 6.1, snowy ? '#f8fafc' : '#64748b', 0.5);
    } else if (roofArchetype === 1) {
      // 1: Rooftop sedum garden + timber pergola + cafe dot (frosted snow beds when snowy)
      const bedCol = snowy ? '#e2e8f0' : '#5f8f47';
      const bedEdge = snowy ? '#cbd5e1' : '#3d612e';
      face(items, [u0 + 0.07, v0 + 0.07, uz + 0.15, u0 + 0.30, v0 + 0.07, uz + 0.15, u0 + 0.30, v1 - 0.08, uz + 0.15, u0 + 0.07, v1 - 0.08, uz + 0.15], bedCol, bedEdge, 0.55);
      // Timber pergola posts + slatted canopy over front terrace
      const pu0 = u0 + 0.08, pu1 = u1 - 0.14, pv0 = v1 - 0.24, pv1 = v1 - 0.09;
      for (const [pu, pv] of [[pu0, pv0], [pu1, pv0], [pu1, pv1], [pu0, pv1]]) {
        line(items, [pu, pv, uz], [pu, pv, uz + 4.2], '#7c5338', 0.9);
      }
      for (let s = 0; s <= 3; s++) {
        const su = pu0 + (pu1 - pu0) * (s / 3);
        line(items, [su, pv0, uz + 4.2], [su, pv1, uz + 4.2], snowy ? '#f8fafc' : '#9a6b49', 0.85);
      }
      line(items, [pu0, pv0, uz + 4.2], [pu1, pv0, uz + 4.2], '#7c5338', 0.8);
      line(items, [pu0, pv1, uz + 4.2], [pu1, pv1, uz + 4.2], '#7c5338', 0.8);
      // Cafe umbrella / table dot on terrace
      const [cx, cy] = P((pu0 + pu1) * 0.52, (pv0 + pv1) * 0.5, uz + 1.6);
      items.push({ d: circleD(cx, cy, 2.1), fill: snowy ? '#f8fafc' : '#d97706', stroke: '#78350f', w: 0.55 });
    } else if (roofArchetype === 2) {
      // 2: Glazed sawtooth / clerestory skylight monitor + solar pair
      const su0 = u0 + 0.08, su1 = u0 + 0.34, sv0 = v0 + 0.08, sv1 = v0 + 0.24;
      box(items, su0, sv0, su1, sv1, uz, uz + 3.2, '#cbd5e1', 0.6);
      // Sloped glazed sawtooth face
      face(items, [su0, sv0, uz + 3.2, su1, sv0, uz + 3.2, su1, sv1, uz + 1.2, su0, sv1, uz + 1.2], '#7db5d8', '#334155', 0.65);
      line(items, [(su0 + su1) * 0.5, sv0, uz + 3.2], [(su0 + su1) * 0.5, sv1, uz + 1.2], '#e2e8f0', 0.5);
      solarPanels(items, u0 + 0.08, v1 - 0.21, u1 - 0.09, v1 - 0.08, uz, 2);
    } else {
      // 3: Twin louvered HVAC chillers + 3-panel solar array + safety parapet railing
      for (const [hu0, hu1] of [[u0 + 0.08, u0 + 0.21], [u0 + 0.24, u0 + 0.37]]) {
        box(items, hu0, v0 + 0.08, hu1, v0 + 0.21, uz, uz + 3.6, GROUND.unit, 0.6);
        if (snowy) {
          face(items, [hu0, v0 + 0.08, uz + 3.65, hu1, v0 + 0.08, uz + 3.65, hu1, v0 + 0.21, uz + 3.65, hu0, v0 + 0.21, uz + 3.65], '#f8fafc');
        } else {
          face(items, [hu0 + 0.02, v0 + 0.10, uz + 3.65, hu1 - 0.02, v0 + 0.10, uz + 3.65, hu1 - 0.02, v0 + 0.19, uz + 3.65, hu0 + 0.02, v0 + 0.19, uz + 3.65], GROUND.unitDark);
        }
        line(items, [hu0 + 0.02, v0 + 0.213, uz + 1.2], [hu1 - 0.02, v0 + 0.213, uz + 1.2], '#475569', 0.55);
        line(items, [hu0 + 0.02, v0 + 0.213, uz + 2.3], [hu1 - 0.02, v0 + 0.213, uz + 2.3], '#475569', 0.55);
      }
      solarPanels(items, u0 + 0.07, v1 - 0.21, u1 - 0.08, v1 - 0.08, uz, 3);
      // Safety parapet handrail around roof perimeter
      const rz = H + pw + 1.6;
      line(items, [u0 + 0.02, v1 - 0.02, rz], [u1 - 0.02, v1 - 0.02, rz], '#64748b', 0.65);
      line(items, [u1 - 0.02, v0 + 0.02, rz], [u1 - 0.02, v1 - 0.02, rz], '#64748b', 0.65);
      for (const ru of [u0 + 0.02, (u0 + u1) * 0.5, u1 - 0.02]) {
        line(items, [ru, v1 - 0.02, H + pw], [ru, v1 - 0.02, rz], '#64748b', 0.55);
      }
    }

    if (lv >= 4) { // antenna mast with crossbar + warning beacon
      const ax = P(u0 + 0.11, v1 - 0.11, H);
      const bx = P(u0 + 0.11, v1 - 0.11, H + 15);
      items.push({ d: 'M' + f1(ax[0]) + ' ' + f1(ax[1]) + 'L' + f1(bx[0]) + ' ' + f1(bx[1]), stroke: '#6d737a', w: 1.15 });
      items.push({ d: 'M' + f1(ax[0] - 3.2) + ' ' + f1(bx[1] + 5) + 'L' + f1(ax[0] + 3.2) + ' ' + f1(bx[1] + 5), stroke: '#6d737a', w: 0.95 });
      items.push({ d: circleD(bx[0], bx[1], 1.2), fill: '#ef4444' });
    }
  }

  return { w: TILE_W, h: TILE_H + TALL, ax: HALF_W, ay: HALF_H + TALL, items };
}

/** Deterministic seed from box geometry. */
function boxSeed(u0, v0, u1, v1, z0, z1) {
  return ((Math.round(u0 * 997) * 73856093) ^ (Math.round(v0 * 991) * 19349663)
    ^ (Math.round(u1 * 983) * 83492791) ^ (Math.round((z0 + z1) * 97) * 2654435761)) >>> 0;
}

/** Axis-aligned box in tile space (three faces + subtle masonry/stucco micro-texture). */
function box(items, u0, v0, u1, v1, z0, z1, color, w = 0.9) {
  const edge = shade(color, 0.46);
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, 0.74), edge, w);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, 0.88), edge, w);
  face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], shade(color, 1.1), edge, w);
  const du = u1 - u0, dv = v1 - v0, dz = z1 - z0;
  if (du >= 0.16 && dv >= 0.16 && dz >= 6) {
    const r = texRng(boxSeed(u0, v0, u1, v1, z0, z1));
    const mortarL = shade(color, 0.62);
    const fleckR = shade(color, 0.96);
    const courses = Math.min(4, Math.max(2, Math.floor(dz / 5)));
    for (let c = 0; c < courses; c++) {
      const zz = z0 + 1.5 + (dz - 2.6) * ((c + 0.5) / courses);
      const tu0 = u0 + du * (0.14 + (c % 2) * 0.22 + r() * 0.18);
      const tu1 = Math.min(u1 - 0.03, tu0 + Math.min(0.14, du * 0.22));
      if (tu1 > tu0 + 0.02) line(items, [tu0, v1 + 0.002, zz], [tu1, v1 + 0.002, zz], mortarL, 0.38);
      const tv0 = v0 + dv * (0.14 + ((c + 1) % 2) * 0.22 + r() * 0.18);
      const tv1 = Math.min(v1 - 0.03, tv0 + Math.min(0.14, dv * 0.22));
      if (tv1 > tv0 + 0.02) line(items, [u1 + 0.002, tv0, zz], [u1 + 0.002, tv1, zz], fleckR, 0.38);
    }
  }
}

/* ---------------------------------------------------------------------------------------------- *
 * Multi-tile footprints.
 *
 * Climate: the same builders take `climate` ('arctic' | 'tropic' | null) and `snowy` (arctic tile at
 * or above the snow line) and swap the ground / roof palette, so snowy roofs and palm-friendly light
 * palettes come from one scene builder. Toyland stays on the classic renderer.
 *
 * Multi-tile houses (largeHouses setting): the whole footprint is authored as one scene and drawn
 * from the front-most part (max x+y), which is the last footprint tile in the renderer's diagonal
 * depth order, so the building cannot be overdrawn by its own other parts. The sprite anchor is the
 * front tile centre; the scene's ax/ay encode the footprint offset up-screen.
 * ---------------------------------------------------------------------------------------------- */

/** Mix two '#rrggbb' colours (t = 0 -> a, t = 1 -> b). */
function mixHex(a, b, t) {
  const na = parseInt(a.slice(1), 16), nb = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((na >> s) & 255) * (1 - t) + ((nb >> s) & 255) * t);
  return '#' + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('');
}

/** Full circle as two arc commands (Path2D friendly). */
function circleD(cx, cy, r) {
  return `M${f1(cx - r)} ${f1(cy)}A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx + r)} ${f1(cy)}`
    + `A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx - r)} ${f1(cy)}Z`;
}

/** Full axis-aligned ellipse as two arc commands (Path2D friendly). */
function ellipseD(cx, cy, rx, ry) {
  return `M${f1(cx - rx)} ${f1(cy)}A${f1(rx)} ${f1(ry)} 0 1 0 ${f1(cx + rx)} ${f1(cy)}`
    + `A${f1(rx)} ${f1(ry)} 0 1 0 ${f1(cx - rx)} ${f1(cy)}Z`;
}

/** Scene palettes. */
const PAL = {
  stucco: ['#e9c46a', '#f3e6a2', '#a8d5ba', '#f2b5c4', '#f5f0e6', '#f4d19b'],
  roofCool: ['#3d6b4f', '#6b7280', '#7a4b3a', '#4b5563'],
  cream: ['#e8dcc0', '#d9c9a3', '#ece3cf', '#d2c2a0'],
  khrush: ['#d8c7b0', '#e3cfc4', '#cfc6b8', '#e6d6c0', '#d9b8a6'],
  panel: ['#eef0f2', '#e4e7eb', '#dfe6ea', '#ece8df'],
  stripe: ['#3b6fb6', '#b5573a'],
  modernAccent: ['#b91c1c', '#1d4ed8', '#d6c7a8', '#0f766e', '#f59e0b', '#7c3aed'],
  glass: ['#3e6b7a', '#2f5b6e', '#4b7f86', '#5a7e88'],
  cottage: ['#e8dcc4', '#c2a27a', '#f1ede4', '#a86b4c', '#9db0a5', '#d7c3a4'],
  cottageRoof: ['#7a3b2a', '#3b5b6e', '#4a5a3a', '#8a5a2a'],
  shed: ['#8c9399', '#b26b3a', '#6b7b8c', '#a3a48e'],
  warehouse: ['#8fa3b5', '#9aa0a6', '#7f93a6', '#a9b3bb'],
  mall: ['#ece5d6', '#e0d7c4', '#d9e4ea', '#f1d7c4'],
  cars: ['#dc2626', '#f8fafc', '#334155', '#facc15'],
};
const pickPal = (arr, i) => arr[mix(i, arr.length)];

/** Flat plot under a house; climate swaps the palette (snow / sand). */
function plot(items, u0, v0, u1, v1, kind, climate, snowy = false) {
  const snow = climate === 'arctic' && snowy;
  const c = snow ? '#e7edf2'
    : climate === 'tropic' ? (kind === 'garden' ? '#a8b46a' : '#d6c59b')
      : kind === 'garden' ? GROUND.garden : kind === 'yard' ? '#a9a48f' : GROUND.paving;
  face(items, [u0, v0, 0, u1, v0, 0, u1, v1, 0, u0, v1, 0], c, shade(c, 0.76));
  if (!snow && kind === 'paved') {
    // subtle courtyard kerb border
    const m = 0.04;
    face(items, [u0 + m, v0 + m, 0.06, u1 - m, v0 + m, 0.06, u1 - m, v1 - m, 0.06, u0 + m, v1 - m, 0.06], shade(c, 1.04));
  }
}

/** Two visible wall faces plus an oversailing stone foundation base course. */
function body(items, u0, v0, u1, v1, z0, z1, wall, plinth = true) {
  const edge = shade(wall, 0.46);
  if (plinth) {
    const PZ = z0 + 1.8, o = 0.02;
    const pCol = mixHex(wall, GROUND.stone, 0.45);
    face(items, [u0 - o, v1, z0, u1 + o, v1, z0, u1 + o, v1, PZ, u0 - o, v1, PZ], shade(pCol, 0.62), shade(pCol, 0.34), 0.75);
    face(items, [u1, v0 - o, z0, u1, v1, z0, u1, v1, PZ, u1, v0 - o, PZ], shade(pCol, 0.78), shade(pCol, 0.38), 0.75);
    face(items, [u0 - o, v0 - o, PZ, u1 + o, v0 - o, PZ, u1 + o, v1, PZ, u0 - o, v1, PZ], shade(pCol, 1.0));
  }
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(wall, 0.74), edge);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(wall, 0.88), edge);
}

/** Detailed window / sill / glint / ledge grid on both visible faces. */
function facade(items, u0, v0, u1, v1, z0, z1, o) {
  const floor = o.floor || 3.3, bay = o.bay || 0.12;
  const winH = o.winH || 1.6, litP = o.litP ?? 0.14;
  const glass = o.glass || GROUND.glass, glassRight = o.glassRight || GROUND.glassLight;
  const M = faceMats(u0, v0, u1, v1);
  const nu = Math.max(1, Math.round((u1 - u0) / bay));
  const nv = Math.max(1, Math.round((v1 - v0) / bay));
  const cu = (u1 - u0) / nu, cv = (v1 - v0) / nv;
  const wwU = Math.min(o.ww || 0.075, cu * 0.58), wwV = Math.min(o.ww || 0.075, cv * 0.58);
  for (let z = z0 + floor * 0.55; z + winH < z1 - 0.5; z += floor) {
    for (let i = 0; i < nu; i++) {
      const lx = i * cu + (cu - wwU) / 2;
      const lit = o.r() < litP;
      drawWindow(items, lx, z, wwU, winH, M.left, {
        lit, side: 'left', glass, trim: o.trim, shutter: o.shutter,
      });
    }
    for (let i = 0; i < nv; i++) {
      const lx = i * cv + (cv - wwV) / 2;
      const lit = o.r() < litP;
      drawWindow(items, lx, z, wwV, winH, M.right, {
        lit, side: 'right', glass: glassRight, trim: o.trim, shutter: o.shutter,
      });
    }
    if (o.ledge) {
      face(items, [u0, v1, z - 0.9, u1, v1, z - 0.9, u1, v1 + 0.012, z - 0.9, u0, v1 + 0.012, z - 0.9], o.ledge);
      face(items, [u1 - 0.012, v0, z - 0.9, u1, v0, z - 0.9, u1, v1, z - 0.9, u1 - 0.012, v1, z - 0.9], shade(o.ledge, 0.94));
    }
  }
}

/** Proud horizontal band wrapping the two visible faces (accent stripes, cornices, signage). */
function band(items, u0, v0, u1, v1, z0, z1, color) {
  face(items, [u0, v1 + 0.004, z0, u1, v1 + 0.004, z0, u1, v1 + 0.004, z1, u0, v1 + 0.004, z1], shade(color, 0.74), shade(color, 0.5));
  face(items, [u1 + 0.004, v0, z0, u1 + 0.004, v1, z0, u1 + 0.004, v1, z1, u1 + 0.004, v0, z1], shade(color, 0.88), shade(color, 0.55));
}

/** Pitched gable roof (ridge along u or v), overhanging the walls, with ridge cap and tile courses. */
function pitched(items, u0, v0, u1, v1, eave, rh, ridge, roofC) {
  const o = 0.035;
  const ru0 = u0 - o, ru1 = u1 + o, rv0 = v0 - o, rv1 = v1 + o;
  const roofEdge = shade(roofC, 0.46);
  const gable = shade(roofC, 0.72);
  const ridgeTrim = shade(roofC, 1.24);
  const courseCol = shade(roofC, 0.72);
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [ru0, rv0, eave, ru1, rv0, eave, ru1, vm, eave + rh, ru0, vm, eave + rh], shade(roofC, 1.12), roofEdge);
    face(items, [ru0, vm, eave + rh, ru1, vm, eave + rh, ru1, rv1, eave, ru0, rv1, eave], shade(roofC, 0.92), roofEdge);
    line(items, [ru0, (rv1 + vm) / 2, eave + rh * 0.5], [ru1, (rv1 + vm) / 2, eave + rh * 0.5], courseCol, 0.55);
    const ribs = Math.max(2, Math.floor((ru1 - ru0) / 0.16));
    for (let i = 1; i < ribs; i++) {
      const uu = ru0 + (ru1 - ru0) * (i / ribs);
      const f = i % 2 === 0 ? 0.28 : 0.52;
      line(items, [uu, rv1 + (vm - rv1) * f, eave + rh * f], [uu, rv1 + (vm - rv1) * (f + 0.26), eave + rh * (f + 0.26)], courseCol, 0.42);
    }
    line(items, [ru0, vm, eave + rh + 0.25], [ru1, vm, eave + rh + 0.25], ridgeTrim, 1.15);
    face(items, [u1, v0, eave, u1, v1, eave, u1, vm, eave + rh], gable, roofEdge);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [ru0, rv0, eave, um, rv0, eave + rh, um, rv1, eave + rh, ru0, rv1, eave], shade(roofC, 1.12), roofEdge);
    face(items, [um, rv0, eave + rh, ru1, rv0, eave, ru1, rv1, eave, um, rv1, eave + rh], shade(roofC, 0.92), roofEdge);
    line(items, [(ru1 + um) / 2, rv0, eave + rh * 0.5], [(ru1 + um) / 2, rv1, eave + rh * 0.5], courseCol, 0.55);
    const ribs = Math.max(2, Math.floor((rv1 - rv0) / 0.16));
    for (let i = 1; i < ribs; i++) {
      const vv = rv0 + (rv1 - rv0) * (i / ribs);
      const f = i % 2 === 0 ? 0.28 : 0.52;
      line(items, [ru1 + (um - ru1) * f, vv, eave + rh * f], [ru1 + (um - ru1) * (f + 0.26), vv, eave + rh * (f + 0.26)], courseCol, 0.42);
    }
    line(items, [um, rv0, eave + rh + 0.25], [um, rv1, eave + rh + 0.25], ridgeTrim, 1.15);
    face(items, [u0, v1, eave, u1, v1, eave, um, v1, eave + rh], gable, roofEdge);
  }
}

/** Flat roof: deck behind a parapet ring with pale stone coping caps. */
function roofDeck(items, u0, v0, u1, v1, H, o) {
  const wall = o.wall || '#c9c6bd', roofC = o.roof || '#6b7280', pw = o.parapet ?? 3;
  const edge = shade(wall, 0.46);
  const coping = GROUND.stoneLight;
  face(items, [u0, v0, H, u1, v0, H, u1, v1, H, u0, v1, H], shade(roofC, 0.92), shade(roofC, 0.5));
  if ((u1 - u0) > 0.5 && (v1 - v0) > 0.32) {
    face(items, [u0 + 0.035, v0 + 0.035, H + 0.05, u1 - 0.035, v0 + 0.035, H + 0.05, u1 - 0.035, v1 - 0.035, H + 0.05, u0 + 0.035, v1 - 0.035, H + 0.05], shade(roofC, 1.12));
    const r = texRng(boxSeed(u0, v0, u1, v1, H, H));
    line(items, [(u0 + u1) * 0.5, v0 + 0.04, H + 0.08], [(u0 + u1) * 0.5, v1 - 0.04, H + 0.08], shade(roofC, 0.88), 0.45);
    for (let i = 0; i < 4; i++) {
      const su = u0 + 0.05 + (u1 - u0 - 0.1) * (0.15 + r() * 0.7);
      const sv = v0 + 0.05 + (v1 - v0 - 0.1) * (0.15 + r() * 0.7);
      const pt = P(su, sv, H + 0.1);
      items.push({ d: circleD(pt[0], pt[1], 0.65), fill: shade(roofC, i % 2 ? 0.80 : 1.18) });
    }
  }
  if (pw <= 0) return;
  face(items, [u0, v1, H, u1, v1, H, u1, v1, H + pw, u0, v1, H + pw], shade(wall, 0.68), edge);
  face(items, [u1, v0, H, u1, v1, H, u1, v1, H + pw, u1, v0, H + pw], shade(wall, 0.82), edge);
  face(items, [u0, v0, H, u1, v0, H, u1, v0, H + pw * 0.75, u0, v0, H + pw * 0.75], shade(wall, 0.96), edge);
  face(items, [u0, v1, H + pw, u1, v1, H + pw, u1, v1 - 0.018, H + pw, u0, v1 - 0.018, H + pw], shade(coping, 0.95));
  face(items, [u1, v0, H + pw, u1, v1, H + pw, u1 - 0.018, v1, H + pw, u1 - 0.018, v0, H + pw], coping);
}

/** Small round / conifer tree on the plot (temperate) or a palm (tropic). */
function plotTree(items, u, v, z, climate, leafy) {
  const [tx, ty] = P(u, v, z);
  items.push({ d: `M${f1(tx)} ${f1(ty)}L${f1(tx)} ${f1(ty - (climate === 'tropic' ? 9 : 6))}`, stroke: '#6b4a2f', w: 1.8 });
  if (climate === 'tropic') {
    items.push({
      d: `M${f1(tx)} ${f1(ty - 9)}L${f1(tx - 7)} ${f1(ty - 14)}M${f1(tx)} ${f1(ty - 9)}L${f1(tx + 7)} ${f1(ty - 14)}`
        + `M${f1(tx)} ${f1(ty - 9)}L${f1(tx - 5)} ${f1(ty - 15)}M${f1(tx)} ${f1(ty - 9)}L${f1(tx + 5)} ${f1(ty - 15)}`
        + `M${f1(tx)} ${f1(ty - 9)}L${f1(tx)} ${f1(ty - 16)}`,
      stroke: '#3f7a34', w: 1.5,
    });
    return;
  }
  const rr = leafy ? 5.6 : 4.6;
  items.push({ d: circleD(tx, ty - 6 - rr * 0.5, rr), fill: '#4e7f34', stroke: '#33541f', w: 0.9 });
  items.push({ d: circleD(tx - rr * 0.35, ty - 6 - rr * 0.9, rr * 0.62), fill: '#5d9440' });
}

/** Footprint dimensions of a largeHouse (`size` strings: '2x2' = 2x2, '1x2' = 2 wide x 1 deep). */
function largeDims(size) { return size === '2x2' ? [2, 2] : [2, 1]; }

/** Front-most part of a largeHouse footprint (max x+y; drawn last by the diagonal depth sort). */
export function largeFrontTile(size, ax, ay) {
  const [w, h] = largeDims(size);
  return [ax + w - 1, ay + h - 1];
}

/**
 * Build the SVG scene of a multi-tile house (2x1 or 2x2 footprint). The scene is authored from the
 * front tile's centre; ax/ay shift it so the footprint lands on the right tiles.
 * @param {string} size '2x2' or '1x2' (2 wide x 1 deep)
 * @param {number} variant 0..15
 * @param {'arctic'|'tropic'|null} [climate]
 * @param {boolean} [snowy]
 */
export function largeHouseScene(size, variant, climate = null, snowy = false) {
  const [w, h] = largeDims(size);
  const v = Math.abs(variant | 0) % 16;
  const r = texRng(7000 + w * 31 + h * 17 + v * 7);
  const items = [];
  const u0 = -(w - 1) - 0.46, u1 = 0.46, v0 = -(h - 1) - 0.46, v1 = 0.46;
  const paved = v % 3 === 0;
  plot(items, u0, v0, u1, v1, paved ? 'paved' : 'garden', climate, snowy);
  const kind = v % 4;
  const wallA = pickPal(WALLS, v), wallB = pickPal(WALLS, v + 3);
  const snowyRoof = (c) => (snowy ? mixHex(c, '#eef3f6', 0.72) : c);

  if (kind === 0) {
    // terrace of attached town houses, pitched roofs running front-to-back, stoops & chimneys
    const n = w === 2 ? 4 : 3;
    const bu0 = u0 + 0.10, bu1 = u1 - 0.10, bv0 = v0 + 0.16, bv1 = v1 - 0.14;
    const seg = (bu1 - bu0) / n;
    groundShadow(items, bu0, bv0, bu1, bv1, u0 + 0.02, v1 - 0.02, 0.08);
    // front walkway strip
    face(items, [bu0, bv1 + 0.02, 0.1, bu1, bv1 + 0.02, 0.1, bu1, v1 - 0.03, 0.1, bu0, v1 - 0.03, 0.1], GROUND.path, shade(GROUND.path, 0.76), 0.6);
    for (let i = 0; i < n; i++) {
      const a = bu0 + i * seg, b = a + seg;
      const wall = i % 2 ? wallA : wallB;
      const hh = 13 + ((v + i) % 3) * 2;
      body(items, a + 0.004, bv0, b - 0.004, bv1, 0, hh, wall);
      facade(items, a + 0.004, bv0, b - 0.004, bv1, 3.2, hh - 0.5, {
        r, floor: 4.4, bay: 0.15, winH: 2.0, ww: 0.056, litP: 0.18, glass: GROUND.glass, trim: GROUND.sill,
        shutter: i % 2 === 0 ? GROUND.shutter[(v + i) % GROUND.shutter.length] : null,
      });
      // front stoop, timber door & canopy
      const du = a + seg * 0.28;
      box(items, du - 0.015, bv1, du + 0.095, bv1 + 0.07, 0, 1.2, GROUND.stone, 0.55);
      face(items, [du, bv1 + 0.004, 1.2, du + 0.08, bv1 + 0.004, 1.2, du + 0.08, bv1 + 0.004, 5.2, du, bv1 + 0.004, 5.2], GROUND.door, '#2e2017', 0.55);
      const rCol = snowyRoof(pickPal(ROOFS, v + i));
      face(items, [du - 0.015, bv1, 5.6, du + 0.095, bv1, 5.6, du + 0.095, bv1 + 0.06, 4.9, du - 0.015, bv1 + 0.06, 4.9], shade(rCol, 0.94), shade(rCol, 0.48), 0.55);
      pitched(items, a + 0.01, bv0 - 0.02, b - 0.01, bv1 + 0.02, hh, 6.8 + ((v + i) % 2), 'v', rCol);
      if (i % 2 === 0) chimney(items, (a + b) / 2, bv0 + 0.12, hh + 3.5, hh + 8.5, '#9d5b48');
    }
    if (climate === 'tropic' && w === 2) plotTree(items, u1 - 0.18, v1 - 0.14, 0, climate, true);
  } else if (kind === 1) {
    // long flat-roof apartment slab with balconies, entrance canopy, penthouse & rooftop units
    const bu0 = u0 + 0.10, bu1 = u1 - 0.10, bv0 = v0 + 0.14, bv1 = v1 - 0.14;
    const hh = 24 + (v % 4) * 4;
    const wall = climate === 'tropic' ? mixHex(wallA, '#f1e8d4', 0.2) : wallA;
    groundShadow(items, bu0, bv0, bu1, bv1, u0 + 0.02, v1 - 0.02, 0.08);
    body(items, bu0, bv0, bu1, bv1, 0, hh, wall);
    facade(items, bu0, bv0, bu1, bv1, 4.5, hh - 1.0, {
      r, floor: 4.2, bay: 0.14, winH: 2.0, ww: 0.064, litP: 0.16, glass: '#284566', ledge: shade(wall, 0.92),
    });
    // repeating balconies across upper floors
    const railCol = pickPal(PAL.stripe, v);
    for (let bz = 8.4; bz < hh - 3.5; bz += 8.4) {
      balcony(items, bu0 + 0.14, bu0 + 0.52, bv1, bz, 0.055, shade(wall, 0.96), railCol, 'left');
      balcony(items, bu1 - 0.52, bu1 - 0.14, bv1, bz, 0.055, shade(wall, 0.96), railCol, 'left');
    }
    band(items, bu0, bv0, bu1, bv1, hh - 1.8, hh, GROUND.stoneLight);
    roofDeck(items, bu0, bv0, bu1, bv1, hh, { wall: shade(wall, 0.85), roof: snowy ? '#e2eaf0' : '#7f8a96', parapet: 1.8 });
    // stairwell penthouse + rooftop HVAC + solar panels
    box(items, bu1 - 0.52, bv0 + 0.18, bu1 - 0.26, bv0 + 0.42, hh + 0.3, hh + 5.8, shade(wall, 0.92), 0.7);
    solarPanels(items, bu0 + 0.16, bv0 + 0.16, bu0 + 0.72, bv0 + 0.38, hh + 0.3, 3);
    // glazed entrance lobby + cantilevered canopy
    face(items, [bu0 + 0.36, bv1 + 0.005, 0.4, bu0 + 0.62, bv1 + 0.005, 0.4, bu0 + 0.62, bv1 + 0.005, 4.6, bu0 + 0.36, bv1 + 0.005, 4.6], GROUND.lit, '#4a3d30', 0.6);
    box(items, bu0 + 0.28, bv1, bu0 + 0.70, bv1 + 0.12, 4.6, 5.4, railCol, 0.65);
  } else if (kind === 2) {
    // L-shaped block: main wing along the back, taller return wing on the right with balconies & water tower
    const bu0 = u0 + 0.10, bu1 = u1 - 0.12, bv0 = v0 + 0.12, bv1 = v1 - 0.12;
    const hMain = 18 + (v % 3) * 3, hWing = hMain + 7;
    const wall = climate === 'tropic' ? mixHex(wallA, '#f1e8d4', 0.2) : wallA;
    const depth = (bv1 - bv0) * 0.46;
    groundShadow(items, bu0, bv0, bu1, bv0 + depth, u0 + 0.02, v1 - 0.02, 0.07);
    body(items, bu0, bv0, bu1, bv0 + depth, 0, hMain, wall);
    facade(items, bu0, bv0, bu1, bv0 + depth, 2.5, hMain - 0.8, {
      r, floor: 4.0, bay: 0.15, winH: 1.9, ww: 0.062, litP: 0.16, glass: GROUND.glass, ledge: shade(wall, 0.92),
    });
    roofDeck(items, bu0, bv0, bu1, bv0 + depth, hMain, { wall: shade(wall, 0.85), roof: snowy ? '#e2eaf0' : '#85909c', parapet: 1.6 });
    solarPanels(items, bu0 + 0.12, bv0 + 0.08, bu0 + 0.56, bv0 + depth - 0.08, hMain + 0.2, 2);

    const wx0 = bu1 - 0.62;
    groundShadow(items, wx0, bv0 + depth, bu1, bv1, u0 + 0.02, v1 - 0.02, 0.07);
    body(items, wx0, bv0 + depth, bu1, bv1, 0, hWing, wallB);
    facade(items, wx0, bv0 + depth, bu1, bv1, 2.5, hWing - 0.8, {
      r, floor: 4.0, bay: 0.14, winH: 1.9, ww: 0.062, litP: 0.18, glass: GROUND.glass, ledge: shade(wallB, 0.92),
    });
    balcony(items, wx0 + 0.10, bu1 - 0.10, bv1, hMain - 2.0, 0.055, shade(wallB, 0.96), pickPal(PAL.stripe, v + 1), 'left');
    roofDeck(items, wx0, bv0 + depth, bu1, bv1, hWing, { wall: shade(wallB, 0.85), roof: snowy ? '#e2eaf0' : '#85909c', parapet: 1.6 });
    band(items, wx0, bv0 + depth, bu1, bv1, hWing - 3.0, hWing - 1.8, pickPal(PAL.stripe, v + 1));
    waterTower(items, wx0 + 0.22, bv0 + depth + 0.18, hWing + 0.2);
    if (climate === 'tropic') plotTree(items, bu0 + 0.3, bv1 - 0.2, 0, climate, true);
  } else {
    // courtyard block (2x2) / garden-fronted slab fallback (2x1)
    if (h === 2) {
      const bv0 = v0 + 0.10, bv1 = v1 - 0.10;
      const mid = (bv0 + bv1) / 2;
      const bu0 = u0 + 0.12, bu1 = u1 - 0.12;
      const hh = 15 + (v % 3) * 2;
      // paved central walkway across courtyard
      face(items, [bu0, mid - 0.14, 0.08, bu1, mid - 0.14, 0.08, bu1, mid + 0.14, 0.08, bu0, mid + 0.14, 0.08], GROUND.path);
      const slabs = [[bv0, mid - 0.16, wallA], [mid + 0.16, bv1, wallB]];
      for (const [i, [za, zb, wall]] of slabs.entries()) {
        groundShadow(items, bu0, za, bu1, zb, u0 + 0.02, v1 - 0.02, 0.06);
        body(items, bu0, za, bu1, zb, 0, hh, wall);
        facade(items, bu0, za, bu1, zb, 2.4, hh - 0.6, {
          r, floor: 4.0, bay: 0.14, winH: 1.9, ww: 0.062, litP: 0.16, glass: GROUND.glass, trim: GROUND.sill,
        });
        roofDeck(items, bu0, za, bu1, zb, hh, { wall: shade(wall, 0.9), roof: snowy ? '#e2eaf0' : pickPal(ROOFS, v), parapet: 1.8 });
        if (i === 0) {
          box(items, bu0 + 0.16, za + 0.08, bu0 + 0.36, za + 0.24, hh + 0.2, hh + 3.4, GROUND.unit, 0.65);
          plotTree(items, 0.0, (bv0 + bv1) / 2, 0, climate, true);
          if (!snowy) plotTree(items, -0.75, (bv0 + bv1) / 2, 0, climate, false);
        } else {
          // entrance canopy on front slab
          box(items, -0.62, zb, -0.32, zb + 0.08, 4.4, 5.2, pickPal(PAL.stripe, v), 0.6);
        }
      }
    } else {
      // 2x1 courtyard fallback: one garden-fronted slab with entrance canopy & hedge
      const bu0 = u0 + 0.10, bu1 = u1 - 0.12, bv0 = v0 + 0.14, bv1 = v1 - 0.16;
      const hh = 16 + (v % 2) * 3;
      groundShadow(items, bu0, bv0, bu1, bv1, u0 + 0.02, v1 - 0.02, 0.07);
      body(items, bu0, bv0, bu1, bv1, 0, hh, wallA);
      facade(items, bu0, bv0, bu1, bv1, 2.5, hh - 0.6, {
        r, floor: 4.0, bay: 0.14, winH: 1.9, ww: 0.062, litP: 0.16, glass: GROUND.glass, trim: GROUND.sill,
      });
      box(items, -0.64, bv1, -0.34, bv1 + 0.09, 4.5, 5.3, pickPal(PAL.stripe, v), 0.6);
      roofDeck(items, bu0, bv0, bu1, bv1, hh, { wall: shade(wallA, 0.9), roof: snowy ? '#e2eaf0' : pickPal(ROOFS, v), parapet: 1.6 });
      solarPanels(items, bu0 + 0.16, bv0 + 0.10, bu0 + 0.64, bv0 + 0.34, hh + 0.2, 2);
      if (climate === 'tropic') plotTree(items, 0.0, v1 - 0.16, 0, climate, true);
    }
  }
  const W = (w + h) * HALF_W, H = (w + h) * HALF_H + TALL;
  return { w: W, h: H, ax: w * HALF_W, ay: (w + h - 1) * HALF_H + TALL, items };
}

/** True when the vector backend should draw houses (style 'vector' + Path2D available). */
export function vectorHouseActive() { return style === 'vector' && buildingSvgReady(); }

/** Cache for multi-tile house sprites, keyed by size|variant|climate|snow. */
const largeSprites = new Map();

/**
 * Vector sprite for a multi-tile house (draw from the front part only), or null for the classic path.
 * @param {string} size '2x2' or '1x2'
 * @param {number} variant
 * @param {'arctic'|'tropic'|null} [climate]
 * @param {boolean} [snowy]
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorLargeHouseSprite(size, variant, climate = null, snowy = false) {
  if (!vectorHouseActive()) return null;
  if (size !== '2x2' && size !== '1x2') return null;
  const v = Math.abs(variant | 0) % 16;
  const key = `l|${size}|${v}|${climate || ''}|${snowy ? 1 : 0}`;
  let sp = largeSprites.get(key);
  if (sp === undefined) {
    const scene = largeHouseScene(size, v, climate, snowy);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawHouseScene(ctx, scene));
    largeSprites.set(key, sp);
  }
  return sp;
}

/**
 * Standalone SVG document of a house scene (inspection / tests), sprite space with y down.
 * @param {object} scene
 * @returns {string}
 */
export function houseSceneSvg(scene) {
  let body = '';
  for (const it of scene.items) {
    const m = it.m ? ` transform="matrix(${it.m.map(f1).join(' ')})"` : '';
    const stroke = it.stroke ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round"` : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${m}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/** Whether the synchronous Path2D backend is available (browser). */
export function buildingSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/** @returns {'vector'|'classic'} */
export function buildingStyle() { return style; }

/**
 * Switch the town-house art style. The sprite cache is cleared so the next frame repaints.
 * @param {'vector'|'classic'} s
 */
export function setBuildingStyle(s) {
  style = s === 'classic' ? 'classic' : 'vector';
  try { localStorage.setItem(KEY, style); } catch { /* private mode */ }
  clearHouseSprites();
}

/** Persisted style: 'vector' by default, 'classic' only when the user opted out. */
let style = 'vector';
try { if (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'classic') style = 'classic'; } catch { /* private mode */ }

/** Draw a scene onto a sprite context (origin = tile centre). Returns false without Path2D. */
export function drawHouseScene(ctx, scene) {
  if (!buildingSvgReady()) return false;
  const paths = new Map();
  let lastM = null;
  ctx.save();
  for (const it of scene.items) {
    // transform switches rarely (left/right face windows alternate): only touch the ctx when it changes
    if (it.m !== lastM) {
      ctx.restore();
      ctx.save();
      if (it.m) ctx.transform(it.m[0], it.m[1], it.m[2], it.m[3], it.m[4], it.m[5]);
      lastM = it.m;
    }
    let p = paths.get(it.d);
    if (!p) { p = new Path2D(it.d); paths.set(it.d, p); }
    if (it.fill) { ctx.fillStyle = it.fill; ctx.fill(p); }
    if (it.stroke) { ctx.strokeStyle = it.stroke; ctx.lineWidth = it.w || 1; ctx.stroke(p); }
  }
  ctx.restore();
  return true;
}

/** Sprite cache (4 levels x 16 variants). */
const sprites = new Map();

/**
 * Vector house sprite for a town-house tile, or null when the caller must use the classic renderer
 * (classic style, no Path2D/document, or unsupported level).
 * @param {number} level 1..4
 * @param {number} variant 0..15
 * @param {'arctic'|'tropic'|null} [climate]
 * @param {boolean} [snowy]
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorHouseSprite(level, variant, climate = null, snowy = false) {
  if (style !== 'vector' || !buildingSvgReady()) return null;
  const lv = Math.max(1, Math.min(5, level | 0));
  const v = Math.abs(variant | 0) % 16;
  const key = `${lv}|${v}|${climate || ''}|${snowy ? 1 : 0}`;
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = houseScene(lv, v, { climate, snowy });
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawHouseScene(ctx, scene));
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the sprite caches (tests / after a palette change). */
export function clearHouseSprites() { sprites.clear(); largeSprites.clear(); }

/**
 * SVG-authored town-house art (render-only). Ordinary 1x1 town houses / apartment blocks are described
 * as small SVG scenes in sprite space (origin = tile centre, y up negative) and rasterised synchronously
 * with `new Path2D(d)` into a sprite canvas (sprites/canvas.js `makeSprite`), the same approach as
 * svg/roadSvg.js — no <img> decoding, no per-frame path building.
 *
 * Design: clean isometric boxes on a 64x32 tile. Each variant has a deterministic palette and window
 * pattern (seeded by level + variant), flat-shaded faces (left face darkest, right face mid, roof light),
 * crisp 1px outlines one shade darker than the face, rounded-rect windows in rows and either a pitched
 * gable roof (levels 1-2) or a flat roof with parapet + rooftop unit (levels 3-4). The palette is muted
 * and shared with the road art (warm brick / cream / slate / teal, terracotta / slate roofs, warm lit
 * windows). Styled (Moscow / modern) houses and multi-tile footprints use their own scene builders
 * below (still the same projection / palette family); unknown styles and toyland stay classic.
 *
 * Style switch mirrors roads: `buildingStyle()` / `setBuildingStyle('vector'|'classic')`, persisted in
 * localStorage key `tt.buildingStyle`, default 'vector'. Without Path2D (bun tests) or in classic mode
 * `vectorHouseSprite()` returns null and the caller falls back to the existing house renderer.
 */
import { HALF_W, HALF_H, TILE_W, TILE_H } from '../iso.js';
import { makeSprite, texRng } from '../sprites/canvas.js';

/** Style switch storage key (default 'vector'). */
const KEY = 'tt.buildingStyle';
/** Tallest sprite needed (level 4 tower + rooftop unit fits inside). */
export const TALL = 110;

/** Muted wall palette shared with the road art. */
export const WALLS = ['#a9664f', '#e0d5bd', '#7c8794', '#5c8b86', '#cbb58f', '#cfc6b8', '#9b5f4a', '#8f9aa4'];
/** Roof palette: terracotta, slates, weathered brown / teal-slate. */
export const ROOFS = ['#8a4c3a', '#4d5762', '#3f4a54', '#6b5346', '#5d6f6a', '#7c4a3b'];

/** Ground / detail colours (kept close to roadSvg.COLORS and the terrain palette). */
const GROUND = {
  garden: '#6f9f48',
  path: '#b9b4a6',
  paving: '#b3ada1',
  pavingJoint: '#9d978c',
  kerb: '#d9d5cb',
  door: '#4a3a2f',
  unit: '#8d949b',
  unitDark: '#697079',
  lit: '#f0c579',
  glass: '#3d4d5c',
  glassLight: '#4d6072',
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

/** A filled face with a crisp 1px outline (the item shape used by drawHouseScene / houseSceneSvg). */
function face(items, flat, fill, outline = null) {
  const d = tileD(flat);
  if (outline) items.push({ d, fill, stroke: outline, w: 0.9 });
  else items.push({ d, fill });
}

/** Rounded-rect path in local face coordinates (rx in tile units, ry in px). */
function roundRectD(x, y, w, h, rx, ry) {
  const X = (n) => f1(n), Y = (n) => f1(n);
  return `M${X(x + rx)} ${Y(y)}H${X(x + w - rx)}Q${X(x + w)} ${Y(y)} ${X(x + w)} ${Y(y + ry)}`
    + `V${Y(y + h - ry)}Q${X(x + w)} ${Y(y + h)} ${X(x + w - rx)} ${Y(y + h)}`
    + `H${X(x + rx)}Q${X(x)} ${Y(y + h)} ${X(x)} ${Y(y + h - ry)}`
    + `V${Y(y + ry)}Q${X(x)} ${Y(y)} ${X(x + rx)} ${Y(y)}Z`;
}

/** Face matrices (sprite px): left face (v = v1) and right face (u = u1), local x in tile units, y in px. */
function faceMats(u0, v0, u1, v1) {
  return {
    left: [HALF_W, HALF_H, 0, -1, (u0 - v1) * HALF_W, (u0 + v1) * HALF_H],
    right: [-HALF_W, HALF_H, 0, -1, (u1 - v0) * HALF_W, (u1 + v0) * HALF_H],
  };
}

/** Half extents and height per level. */
const SIZE = [
  null,
  { u: 0.29, v: 0.27, h: 14 },
  { u: 0.34, v: 0.30, h: 24 },
  { u: 0.38, v: 0.34, h: 38 },
  { u: 0.40, v: 0.36, h: 62 },
];

/** Windows per face and floor rows per level. */
const GRID = [
  null,
  { cols: 2, rows: 1, step: 8, wh: 3.6 },
  { cols: 3, rows: 2, step: 8.5, wh: 3.6 },
  { cols: 4, rows: 4, step: 9.5, wh: 4.2 },
  { cols: 5, rows: 6, step: 10, wh: 4.6 },
];

/**
 * Build the SVG scene of one house variant.
 * @param {number} level 1..4
 * @param {number} variant 0..15
 * @param {{climate?: 'arctic'|'tropic'|null, snowy?: boolean}} [opts]
 * @returns {{w:number,h:number,ax:number,ay:number,items:object[]}} deterministic scene
 */
export function houseScene(level, variant, opts = {}) {
  const lv = Math.max(1, Math.min(4, level | 0));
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
  const roofEdge = shade(roofC, 0.46);
  const M = faceMats(u0, v0, u1, v1);

  // --- plot: garden for cottages, paved forecourt for blocks (matches the road sidewalk palette).
  // climate swaps the ground: snow in the arctic, pale sand / dry grass in the tropics.
  // arctic ground is snow only at/above the snow line; below it the usual garden/paving stays
  const groundClimate = climate === 'arctic' && !snowy ? null : climate;
  const garden = groundClimate === 'arctic' ? '#e7edf2' : groundClimate === 'tropic' ? '#a8b46a' : GROUND.garden;
  const paving = groundClimate === 'arctic' ? '#e2e8ee' : groundClimate === 'tropic' ? '#d6c59b' : GROUND.paving;
  const path = groundClimate === 'arctic' ? '#cfd8e0' : groundClimate === 'tropic' ? '#c9b88c' : GROUND.path;
  if (lv <= 2) {
    face(items, [-0.46, -0.46, 0, 0.46, -0.46, 0, 0.46, 0.46, 0, -0.46, 0.46, 0], garden, shade(garden, 0.72));
    // front path from the door to the tile edge
    face(items, [-0.06, v1, 0.2, 0.08, v1, 0.2, 0.08, 0.46, 0.2, -0.06, 0.46, 0.2], path, shade(path, 0.74));
  } else {
    face(items, [-0.46, -0.46, 0, 0.46, -0.46, 0, 0.46, 0.46, 0, -0.46, 0.46, 0], paving, shade(paving, 0.68));
    // kerb ring (thin lighter band inside the tile edge)
    face(items, [-0.44, -0.44, 0.2, 0.44, -0.44, 0.2, 0.44, -0.36, 0.2, -0.44, -0.36, 0.2], groundClimate === 'arctic' ? '#eef3f7' : GROUND.kerb);
  }

  // --- plinth (slightly oversailing base course) ---
  const px0 = u0 - 0.02, px1 = u1 + 0.02, py0 = v0 - 0.02, py1 = v1 + 0.02, PZ = 1.8;
  face(items, [px0, py1, 0, px1, py1, 0, px1, py1, PZ, px0, py1, PZ], shade(wall, 0.60), shade(wall, 0.32));
  face(items, [px1, py0, 0, px1, py1, 0, px1, py1, PZ, px1, py0, PZ], shade(wall, 0.74), shade(wall, 0.36));
  face(items, [px0, py0, PZ, px1, py0, PZ, px1, py1, PZ, px0, py1, PZ], shade(wall, 0.94));

  // --- walls: left face darkest, right face mid (sun from the upper right) ---
  face(items, [u0, v1, PZ, u1, v1, PZ, u1, v1, H, u0, v1, H], shade(wall, 0.74), edge);
  face(items, [u1, v0, PZ, u1, v1, PZ, u1, v1, H, u1, v0, H], shade(wall, 0.88), edge);

  // --- windows: rounded rects in rows, a few warm lit ones per variant ---
  const glass = shade(GROUND.glass, lv >= 3 ? 0.95 : 0.9);
  const glassRight = shade(GROUND.glassLight, lv >= 3 ? 0.95 : 0.85);
  const cols = G.cols, step = G.step, ww = lv >= 3 ? 0.07 : 0.062;
  // blocks spread their window rows evenly over the available wall height (dense, regular grids);
  // cottages use the classic row height so the storey spacing reads naturally
  const rows = G.rows;
  const z0 = lv >= 3 ? 5.5 : 6;
  const usable = Math.max(6, H - 6.5 - z0);
  const rowH = lv >= 3 ? usable / rows : step + G.wh;
  const wh = lv >= 3 ? Math.min(4.8, rowH * 0.52) : G.wh;
  for (let row = 0; row < rows; row++) {
    const zb = z0 + row * rowH;
    for (let c = 0; c < cols; c++) {
      const lit = r() < (0.10 + row * 0.012);
      const t = (c + 0.5) / cols;
      // left face (u varies)
      const lx = (u1 - u0) * (0.14 + 0.72 * t);
      items.push({
        d: roundRectD(lx, zb, ww, wh, 0.012, 0.7),
        fill: lit ? GROUND.lit : glass,
        m: M.left,
      });
      // right face (v varies); flipped order keeps the pattern symmetric
      const rx = (v1 - v0) * (0.14 + 0.72 * t);
      items.push({
        d: roundRectD(rx, zb, ww, wh, 0.012, 0.7),
        fill: lit ? GROUND.lit : glassRight,
        m: M.right,
      });
    }
    // floor ledge / string course for blocks
    if (lv >= 3 && row > 0) {
      const z = zb - 1.2;
      face(items, [u0, v1, z, u1, v1, z, u1, v1 + 0.012, z, u0, v1 + 0.012, z], shade(wall, 0.94));
    }
  }

  // --- door on the left face for cottages / town houses ---
  if (lv <= 2) {
    const dx = (u1 - u0) * 0.12;
    items.push({
      d: roundRectD(dx, PZ, 0.1, 5.6, 0.012, 0.7),
      fill: shade(GROUND.door, 1.05),
      m: M.left,
    });
    // step
    face(items, [u0 + dx - 0.015, v1 + 0.005, 0, u0 + dx + 0.115, v1 + 0.005, 0, u0 + dx + 0.115, v1 + 0.055, 0.6, u0 + dx - 0.015, v1 + 0.055, 0.6], GROUND.path);
  }

  if (lv <= 2) {
    // eave shadow: a dark band under the roof line grounds the overhang
    face(items, [u0, v1, H - 1.6, u1, v1, H - 1.6, u1, v1, H, u0, v1, H], shade(wall, 0.5));
    face(items, [u1, v0, H - 1.6, u1, v1, H - 1.6, u1, v1, H, u1, v0, H], shade(wall, 0.58));
    // --- pitched gable roof (ridge along u or v), overhanging the walls ---
    const o = 0.035, rh = lv === 1 ? 8.5 : 10.5, eave = H;
    const ru0 = u0 - o, ru1 = u1 + o, rv0 = v0 - o, rv1 = v1 + o;
    const gable = shade(wall, 0.82);
    if (v % 2 === 0) {
      const vm = (v0 + v1) / 2;
      face(items, [ru0, rv0, eave, ru1, rv0, eave, ru1, vm, eave + rh, ru0, vm, eave + rh], shade(roofC, 1.12), roofEdge);
      face(items, [ru0, vm, eave + rh, ru1, vm, eave + rh, ru1, rv1, eave, ru0, rv1, eave], shade(roofC, 0.92), roofEdge);
      face(items, [u1, v0, eave, u1, v1, eave, u1, vm, eave + rh], gable, edge);
    } else {
      const um = (u0 + u1) / 2;
      face(items, [ru0, rv0, eave, um, rv0, eave + rh, um, rv1, eave + rh, ru0, rv1, eave], shade(roofC, 1.12), roofEdge);
      face(items, [um, rv0, eave + rh, ru1, rv0, eave, ru1, rv1, eave, um, rv1, eave + rh], shade(roofC, 0.92), roofEdge);
      face(items, [u0, v1, eave, u1, v1, eave, um, v1, eave + rh], gable, edge);
    }
    // chimney on some variants
    if (v % 3 !== 1) {
      const cu = v % 4 === 0 ? u0 + 0.12 : u1 - 0.13, cv = v % 2 ? v1 - 0.14 : v0 + 0.12;
      box(items, cu - 0.035, cv - 0.035, cu + 0.035, cv + 0.035, eave + rh * 0.4, eave + rh * 0.4 + 5, '#9d8f80');
    }
  } else {
    // --- flat roof: light roof deck inset behind a parapet ring, rooftop unit ---
    const pw = 3.2;
    face(items, [u0, v0, H, u1, v0, H, u1, v1, H, u0, v1, H], shade(roofC, 1.0), shade(roofC, 0.6)); // deck
    // inner deck (lighter) leaves a darker walkway strip behind the parapet
    face(items, [u0 + 0.035, v0 + 0.035, H + 0.05, u1 - 0.035, v0 + 0.035, H + 0.05, u1 - 0.035, v1 - 0.035, H + 0.05, u0 + 0.035, v1 - 0.035, H + 0.05], shade(roofC, 1.12));
    // parapets: front (v1) and right (u1) in front, back (v0) on the skyline; caps close the ring
    face(items, [u0, v1, H, u1, v1, H, u1, v1, H + pw, u0, v1, H + pw], shade(wall, 0.68), edge);
    face(items, [u1, v0, H, u1, v1, H, u1, v1, H + pw, u1, v0, H + pw], shade(wall, 0.82), edge);
    face(items, [u0, v0, H, u1, v0, H, u1, v0, H + pw * 0.75, u0, v0, H + pw * 0.75], shade(wall, 0.96), edge);
    face(items, [u0, v1, H + pw, u1, v1, H + pw, u1, v1 - 0.012, H + pw, u0, v1 - 0.012, H + pw], shade(wall, 1.04));
    face(items, [u1, v0, H + pw, u1, v1, H + pw, u1 - 0.012, v1, H + pw, u1 - 0.012, v0, H + pw], shade(wall, 0.96));
    face(items, [u0, v0, H + pw * 0.75, u1, v0, H + pw * 0.75, u1, v0 + 0.012, H + pw * 0.75, u0, v0 + 0.012, H + pw * 0.75], shade(wall, 1.06));
    // rooftop unit (plant room) with its own shading + a vent
    const uz = H + 0.4, ux = u1 - 0.20, uy = v0 + 0.14;
    box(items, ux - 0.11, uy - 0.10, ux + 0.11, uy + 0.10, uz, uz + 7, GROUND.unit);
    face(items, [ux - 0.08, uy, uz + 7.2, ux + 0.08, uy, uz + 7.2, ux + 0.08, uy + 0.055, uz + 7.2, ux - 0.08, uy + 0.055, uz + 7.2], GROUND.unitDark);
    if (lv === 4) { // antenna mast
      const ax = P(u0 + 0.1, v1 - 0.1, H);
      const bx = P(u0 + 0.1, v1 - 0.1, H + 14);
      items.push({ d: 'M' + f1(ax[0]) + ' ' + f1(ax[1]) + 'L' + f1(bx[0]) + ' ' + f1(bx[1]), stroke: '#6d737a', w: 1.1 });
      items.push({ d: 'M' + f1(ax[0] - 3) + ' ' + f1(bx[1] + 5) + 'L' + f1(ax[0] + 3) + ' ' + f1(bx[1] + 5), stroke: '#6d737a', w: 1 });
    }
  }

  return { w: TILE_W, h: TILE_H + TALL, ax: HALF_W, ay: HALF_H + TALL, items };
}

/** Axis-aligned box in tile space (three faces, same shading convention as the walls). */
function box(items, u0, v0, u1, v1, z0, z1, color) {
  const edge = shade(color, 0.46);
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, 0.74), edge);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, 0.88), edge);
  face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], shade(color, 1.1), edge);
}

/* ---------------------------------------------------------------------------------------------- *
 * Styled houses (Moscow / modern architectural styles) and multi-tile footprints.
 *
 * The styled scenes reuse the same 64x32 tile projection and flat-shaded faces / crisp outlines as
 * the ordinary vector houses, but mirror the character of the classic drawings in
 * sprites/housesMoscow.js + sprites/housesModern.js: pastel stucco, Stalinist cornices and spires,
 * five-storey khrushchyovkas, Brezhnev panel towers, modern accent-striped high-rises, glass
 * curtain-wall offices, dachas, saw-tooth sheds, corrugated warehouses and malls.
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

/** Style palettes (kept close to sprites/housesMoscow.js and sprites/housesModern.js). */
const PAL = {
  stucco: ['#e9c46a', '#f3e6a2', '#a8d5ba', '#f2b5c4', '#f5f0e6', '#f4d19b'],
  roofMoscow: ['#3d6b4f', '#6b7280', '#7a4b3a', '#4b5563'],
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
}

/** Two visible wall faces plus an oversailing base course. */
function body(items, u0, v0, u1, v1, z0, z1, wall, plinth = true) {
  const edge = shade(wall, 0.46);
  if (plinth) {
    const PZ = z0 + 1.6, o = 0.02;
    face(items, [u0 - o, v1, z0, u1 + o, v1, z0, u1 + o, v1, PZ, u0 - o, v1, PZ], shade(wall, 0.60), shade(wall, 0.32));
    face(items, [u1, v0 - o, z0, u1, v1, z0, u1, v1, PZ, u1, v0 - o, PZ], shade(wall, 0.74), shade(wall, 0.36));
    face(items, [u0 - o, v0 - o, PZ, u1 + o, v0 - o, PZ, u1 + o, v1, PZ, u0 - o, v1, PZ], shade(wall, 0.94));
  }
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(wall, 0.74), edge);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(wall, 0.88), edge);
}

/** Window / trim / ledge grid on both visible faces. */
function facade(items, u0, v0, u1, v1, z0, z1, o) {
  const floor = o.floor || 3.3, bay = o.bay || 0.12;
  const winH = o.winH || 1.5, litP = o.litP ?? 0.12;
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
      if (o.trim) items.push({ d: roundRectD(lx - 0.007, z - 0.35, wwU + 0.014, winH + 0.7, 0.012, 0.6), fill: o.trim, m: M.left });
      items.push({ d: roundRectD(lx, z, wwU, winH, 0.008, 0.55), fill: lit ? GROUND.lit : glass, m: M.left });
    }
    for (let i = 0; i < nv; i++) {
      const lx = i * cv + (cv - wwV) / 2;
      const lit = o.r() < litP;
      if (o.trim) items.push({ d: roundRectD(lx - 0.007, z - 0.35, wwV + 0.014, winH + 0.7, 0.012, 0.6), fill: o.trim, m: M.right });
      items.push({ d: roundRectD(lx, z, wwV, winH, 0.008, 0.55), fill: lit ? GROUND.lit : glassRight, m: M.right });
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

/** Pitched gable roof (ridge along u or v), overhanging the walls. */
function pitched(items, u0, v0, u1, v1, eave, rh, ridge, roofC) {
  const o = 0.035;
  const ru0 = u0 - o, ru1 = u1 + o, rv0 = v0 - o, rv1 = v1 + o;
  const roofEdge = shade(roofC, 0.46);
  const gable = shade(roofC, 0.7);
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [ru0, rv0, eave, ru1, rv0, eave, ru1, vm, eave + rh, ru0, vm, eave + rh], shade(roofC, 1.12), roofEdge);
    face(items, [ru0, vm, eave + rh, ru1, vm, eave + rh, ru1, rv1, eave, ru0, rv1, eave], shade(roofC, 0.92), roofEdge);
    face(items, [u1, v0, eave, u1, v1, eave, u1, vm, eave + rh], gable, roofEdge);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [ru0, rv0, eave, um, rv0, eave + rh, um, rv1, eave + rh, ru0, rv1, eave], shade(roofC, 1.12), roofEdge);
    face(items, [um, rv0, eave + rh, ru1, rv0, eave, ru1, rv1, eave, um, rv1, eave + rh], shade(roofC, 0.92), roofEdge);
    face(items, [u0, v1, eave, u1, v1, eave, um, v1, eave + rh], gable, roofEdge);
  }
}

/** Flat roof: deck behind a parapet ring (colour swapped for snow). */
function roofDeck(items, u0, v0, u1, v1, H, o) {
  const wall = o.wall || '#c9c6bd', roofC = o.roof || '#6b7280', pw = o.parapet ?? 3;
  const edge = shade(wall, 0.46);
  face(items, [u0, v0, H, u1, v0, H, u1, v1, H, u0, v1, H], shade(roofC, 0.9), shade(roofC, 0.5));
  // inner deck leaves a darker service walkway behind the parapet (same trick as the ordinary blocks)
  if ((u1 - u0) > 0.5 && (v1 - v0) > 0.32) {
    face(items, [u0 + 0.035, v0 + 0.035, H + 0.05, u1 - 0.035, v0 + 0.035, H + 0.05, u1 - 0.035, v1 - 0.035, H + 0.05, u0 + 0.035, v1 - 0.035, H + 0.05], shade(roofC, 1.12));
  }
  if (pw <= 0) return;
  face(items, [u0, v1, H, u1, v1, H, u1, v1, H + pw, u0, v1, H + pw], shade(wall, 0.68), edge);
  face(items, [u1, v0, H, u1, v1, H, u1, v1, H + pw, u1, v0, H + pw], shade(wall, 0.82), edge);
  face(items, [u0, v0, H, u1, v0, H, u1, v0, H + pw * 0.75, u0, v0, H + pw * 0.75], shade(wall, 0.96), edge);
  face(items, [u0, v1, H + pw, u1, v1, H + pw, u1, v1 - 0.012, H + pw, u0, v1 - 0.012, H + pw], shade(wall, 1.04));
  face(items, [u1, v0, H + pw, u1, v1, H + pw, u1 - 0.012, v1, H + pw, u1 - 0.012, v0, H + pw], shade(wall, 0.96));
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

/* --- one scene builder per style (items in tile space relative to the tile centre) --------------- */

function svgHistoric(items, v, r, climate, snowy) {
  const wall0 = pickPal(PAL.stucco, v);
  const wall = climate === 'tropic' ? shade(wall0, 1.05) : wall0;
  const along = v % 2 === 0;
  const u0 = -0.44, v0 = -0.30, u1 = along ? 0.44 : 0.10, v1 = along ? 0.10 : 0.44;
  const fl = 3 + (v % 3), z1 = fl * 5.2;
  plot(items, -0.46, -0.46, 0.46, 0.46, 'paved', climate, snowy);
  body(items, u0, v0, u1, v1, 0, z1, wall);
  facade(items, u0, v0, u1, v1, 0, z1, { r, floor: 5.2, bay: 0.16, winH: 2.3, ww: 0.075, litP: 0.12, trim: '#f8fafc', glass: '#34404e' });
  band(items, u0, v0, u1, v1, z1, z1 + 1.4, '#f4f1e8');
  if (v % 3 === 0) {
    let roofC = pickPal(PAL.roofMoscow, v >> 1);
    if (snowy) roofC = mixHex(roofC, '#eef3f6', 0.72);
    pitched(items, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, z1 + 1.4, 7, along ? 'u' : 'v', roofC);
  } else {
    roofDeck(items, u0, v0, u1, v1, z1 + 1.4, { wall, roof: snowy ? '#dde6ec' : '#8c8f97', parapet: 1.2 });
  }
}

function svgStalinka(items, v, r, climate, snowy) {
  const cream0 = pickPal(PAL.cream, v);
  const cream = climate === 'tropic' ? shade(cream0, 1.03) : cream0;
  const s = 0.42, fl = 7 + (v % 6), h1 = fl * 4;
  plot(items, -0.46, -0.46, 0.46, 0.46, 'paved', climate, snowy);
  body(items, -s, -s, s, s, 0, h1, cream);
  facade(items, -s, -s, s, s, 0, h1, { r, floor: 4, bay: 0.15, winH: 1.9, ww: 0.07, litP: 0.1, glass: '#3e4a5c', ledge: shade(cream, 0.9) });
  band(items, -s, -s, s, s, h1, h1 + 2.4, shade(cream, 1.05));
  band(items, -s, -s, s, s, h1 + 2.4, h1 + 3.4, shade(cream, 0.9));
  const tx = s - 0.09, ty = -s + 0.09, tz = h1 + 3.4, th = 8 + (v % 3) * 3;
  if (v % 3 === 0) roofDeck(items, -s, -s, s, s, tz, { wall: cream, roof: snowy ? '#e2eaf0' : '#b7a98c', parapet: 1.6 });
  box(items, tx - 0.075, ty - 0.075, tx + 0.075, ty + 0.075, tz, tz + th, cream);
  box(items, tx - 0.085, ty - 0.085, tx + 0.085, ty + 0.085, tz + th, tz + th + 1.5, shade(cream, 0.9));
  if (v % 3 === 0) {
    const zt = tz + th + 1.5;
    const b1 = P(tx - 0.07, ty - 0.07, zt), b2 = P(tx + 0.07, ty - 0.07, zt);
    const b3 = P(tx + 0.07, ty + 0.07, zt), b4 = P(tx - 0.07, ty + 0.07, zt);
    const apex = P(tx, ty, zt + 14);
    items.push({ d: polyD([b1, b2, apex]), fill: '#c9b98f', stroke: shade('#c9b98f', 0.5), w: 0.9 });
    items.push({ d: polyD([b2, b3, apex]), fill: shade('#c9b98f', 0.82), stroke: shade('#c9b98f', 0.5), w: 0.9 });
    items.push({ d: polyD([b3, b4, apex]), fill: shade('#c9b98f', 0.7) });
    items.push({ d: 'M' + f1(apex[0]) + ' ' + f1(apex[1]) + 'L' + f1(apex[0]) + ' ' + f1(apex[1] - 4), stroke: '#dc2626', w: 1.4 });
  } else {
    const roofC = snowy ? mixHex('#8a6d52', '#eef3f6', 0.72) : '#8a6d52';
    pitched(items, -s + 0.1, -s + 0.1, s - 0.1, s - 0.1, h1 + 3.4, 4, 'u', roofC);
  }
}

function svgKhrush(items, v, r, climate, snowy) {
  const color0 = pickPal(PAL.khrush, v);
  const color = climate === 'tropic' ? shade(color0, 1.04) : color0;
  const along = v % 2 === 0;
  const hu = along ? 0.46 : 0.22, hv = along ? 0.22 : 0.46;
  const z1 = 15;
  plot(items, -0.46, -0.46, 0.46, 0.46, 'yard', climate, snowy);
  body(items, -hu, -hv, hu, hv, 0, z1, color);
  facade(items, -hu, -hv, hu, hv, 0, z1, { r, floor: 3, bay: 0.09, winH: 1.05, ww: 0.05, litP: 0.05, glass: '#34404e' });
  for (let z = 6; z < z1 - 2; z += 6) {
    for (let u = -hu + 0.12; u < hu - 0.1; u += 0.3) {
      if (r() < 0.35) box(items, u, hv, u + 0.22, hv + 0.07, z, z + 0.12, '#b8b2a8');
    }
  }
  const n = 3 + (v % 2);
  for (let i = 0; i < n; i++) {
    const u = -hu + 0.1 + i * ((2 * hu - 0.2) / Math.max(1, n - 1));
    box(items, u - 0.03, hv, u + 0.07, hv + 0.09, 0, 2.2, '#8e8a84');
    box(items, u - 0.07, hv, u + 0.11, hv + 0.14, 2.2, 2.4, '#6b6f75');
  }
  roofDeck(items, -hu, -hv, hu, hv, z1, { wall: '#9a9d9f', roof: snowy ? '#e2eaf0' : '#9a9d9f', parapet: 0.7 });
  if (v % 3 === 0) box(items, hu - 0.14, -0.06, hu - 0.04, 0.06, z1 + 0.7, z1 + 2.5, '#9ca3af');
}

function svgPanel(items, v, r, climate, snowy) {
  const color0 = pickPal(PAL.panel, v);
  const color = climate === 'tropic' ? mixHex(color0, '#f1e8d4', 0.25) : color0;
  const fl = 9 + (v % 9), z1 = fl * 3.3;
  const tower = v % 3 === 0, along = v % 2 === 0;
  const hu = tower ? 0.3 : 0.45, hv = tower ? 0.3 : 0.22;
  const u = along ? hu : hv, vv = along ? hv : hu;
  plot(items, -0.46, -0.46, 0.46, 0.46, 'yard', climate, snowy);
  body(items, -u, -vv, u, vv, 0, z1, color);
  facade(items, -u, -vv, u, vv, 0, z1, { r, floor: 3.3, bay: 0.14, winH: 1.45, ww: 0.055, litP: 0.15, glass: '#2f4f74' });
  const seam = shade(color, 0.88);
  for (let x = -u + 0.14; x < u - 0.05; x += 0.14) face(items, [x, vv + 0.002, 0, x + 0.008, vv + 0.002, 0, x + 0.008, vv + 0.002, z1, x, vv + 0.002, z1], seam);
  for (let y = -vv + 0.14; y < vv - 0.05; y += 0.14) face(items, [u + 0.002, y, 0, u + 0.002, y + 0.008, 0, u + 0.002, y + 0.008, z1, u + 0.002, y, z1], seam);
  const stripe = pickPal(PAL.stripe, v);
  band(items, -u, -vv, u, vv, z1 - 3.3, z1 - 2.1, stripe);
  band(items, -u, -vv, u, vv, z1 * 0.5, z1 * 0.5 + 0.7, stripe);
  face(items, [-u + 0.02, vv + 0.006, 0, -u + 0.18, vv + 0.006, 0, -u + 0.18, vv + 0.006, z1 - 1, -u + 0.02, vv + 0.006, z1 - 1], '#7fa6c4', shade('#7fa6c4', 0.6));
  for (let z = 3; z < z1 - 1; z += 6.6) face(items, [-u + 0.2, vv + 0.02, z, u - 0.02, vv + 0.02, z, u - 0.02, vv + 0.02, z + 0.25, -u + 0.2, vv + 0.02, z + 0.25], '#cbd2da');
  roofDeck(items, -u, -vv, u, vv, z1, { wall: '#9aa3ad', roof: snowy ? '#e2eaf0' : '#9aa3ad', parapet: 1.0 });
  box(items, -0.12, -0.08, 0.1, 0.08, z1 + 1.0, z1 + 2.8, '#a7b0ba');
  if (tower) box(items, 0.16, 0.1, 0.24, 0.2, z1 + 1.3, z1 + 5, '#7d8790');
}

function svgModern(items, v, r, climate, snowy) {
  const accent = pickPal(PAL.modernAccent, v);
  const base0 = v % 2 ? '#e5e7eb' : '#d6d3cd';
  const base = climate === 'tropic' ? mixHex(base0, '#f3ead6', 0.3) : base0;
  const fl = 20 + (v % 11), z1 = fl * 3.1, s = 0.26;
  plot(items, -0.46, -0.46, 0.46, 0.46, 'paved', climate, snowy);
  body(items, -s, -s, s, s, 0, z1, base);
  facade(items, -s, -s, s, s, 0, z1, { r, floor: 3.1, bay: 0.1, winH: 1.8, ww: 0.055, litP: 0.2, glass: '#334e6e' });
  for (let z = 12; z < z1 - 4; z += 18) band(items, -s, -s, s, s, z, z + 1.2, accent);
  roofDeck(items, -s, -s, s, s, z1, { wall: '#c7c4bd', roof: snowy ? '#e2eaf0' : '#b8b5ae', parapet: 1 });
  box(items, -0.07, -0.07, 0.07, 0.07, z1 + 1, z1 + 9, '#94a3b8');
}

function svgGlass(items, v, r, climate, snowy) {
  const col0 = pickPal(PAL.glass, v);
  const col = climate === 'tropic' ? mixHex(col0, '#6f8f7a', 0.25) : col0;
  const fl = 14 + (v % 9), z1 = fl * 3.4, s = 0.36;
  plot(items, -0.46, -0.46, 0.46, 0.46, 'paved', climate, snowy);
  box(items, -0.44, -0.44, 0.44, 0.44, 0, 4, '#b8bec6');
  body(items, -s, -s, s, s, 4, z1, col, false);
  const mull = '#9fc3cf';
  facade(items, -s, -s, s, s, 4, z1, { r, floor: 3.4, bay: 0.09, winH: 2.6, ww: 0.06, litP: 0.08, glass: '#a8ccd8' });
  for (let z = 4; z < z1; z += 8) band(items, -s, -s, s, s, z, z + 0.3, mull);
  for (let x = -s + 0.09; x < s - 0.05; x += 0.09) face(items, [x, s + 0.002, 4, x + 0.006, s + 0.002, 4, x + 0.006, s + 0.002, z1, x, s + 0.002, z1], mull);
  for (let y = -s + 0.09; y < s - 0.05; y += 0.09) face(items, [s + 0.002, y, 4, s + 0.002, y + 0.006, 4, s + 0.002, y + 0.006, z1, s + 0.002, y, z1], mull);
  roofDeck(items, -s, -s, s, s, z1, { wall: shade(col, 1.1), roof: snowy ? '#e2eaf0' : '#8fb4c4', parapet: 1 });
  box(items, -0.12, -0.12, 0.12, 0.12, z1 + 1, z1 + 5, '#7c838c');
}

function svgCottage(items, v, r, climate, snowy) {
  const wall0 = pickPal(PAL.cottage, v);
  const wall = climate === 'tropic' ? mixHex(wall0, '#e9dcc0', 0.35) : wall0;
  const roof0 = pickPal(PAL.cottageRoof, v);
  const roof = snowy ? mixHex(roof0, '#eef3f6', 0.75) : roof0;
  const two = v % 4 === 0, h = two ? 12 : 7;
  const along = v % 2 === 0;
  const hu = along ? 0.32 : 0.22, hv = along ? 0.22 : 0.32;
  plot(items, -0.46, -0.46, 0.46, 0.46, 'garden', climate, snowy);
  body(items, -hu, -hv, hu, hv, 0, h, wall, false);
  facade(items, -hu, -hv, hu, hv, 0, h, { r, floor: two ? 5.4 : 5, bay: 0.14, winH: 1.9, ww: 0.06, litP: 0.18, glass: '#34404e', trim: '#f4f1e8' });
  box(items, -0.05, hv, 0.05, hv + 0.08, 0, 4.5, '#5b4636');
  box(items, -0.08, hv, 0.08, hv + 0.12, 4.5, 4.8, shade(roof, 1.05));
  pitched(items, -hu - 0.03, -hv - 0.03, hu + 0.03, hv + 0.03, h, 8, along ? 'u' : 'v', roof);
  if (v % 3 !== 2) plotTree(items, 0.36, 0.34, 0, climate, v % 2 === 1);
}

function svgIndustrial(items, v, r, climate, snowy) {
  const color0 = pickPal(PAL.shed, v);
  const color = climate === 'tropic' ? mixHex(color0, '#cbbfa6', 0.35) : color0;
  const h = 9 + (v % 3) * 2;
  plot(items, -0.46, -0.46, 0.46, 0.46, 'yard', climate, snowy);
  body(items, -0.45, -0.30, 0.45, 0.30, 0, h, color);
  face(items, [-0.45, -0.30, h, 0.45, -0.30, h, 0.45, 0.30, h, -0.45, 0.30, h], snowy ? '#e7edf2' : shade(color, 0.92), shade(color, 0.5));
  const saw = snowy ? '#eef3f6' : '#d7dde2';
  for (let u = -0.42; u < 0.42; u += 0.21) {
    face(items, [u, -0.30, h, u + 0.21, -0.30, h, u + 0.21, -0.30, h + 4, u, -0.30, h + 0.6], saw, shade(saw, 0.6));
  }
  for (let u = -0.4; u < 0.4; u += 0.2) {
    face(items, [u + 0.04, 0.30 + 0.002, 0, u + 0.15, 0.30 + 0.002, 0, u + 0.15, 0.30 + 0.002, 5, u + 0.04, 0.30 + 0.002, 5], '#3f4650');
  }
  box(items, 0.28, -0.22, 0.36, -0.14, h, 20 + (v % 3) * 4, '#9e9e9e');
}

function svgWarehouse(items, v, r, climate, snowy) {
  const color0 = pickPal(PAL.warehouse, v);
  const color = climate === 'tropic' ? mixHex(color0, '#cbbfa6', 0.3) : color0;
  const along = v % 2 === 0;
  const hu = along ? 0.46 : 0.22, hv = along ? 0.22 : 0.46;
  const h = 7 + (v % 2) * 1.5;
  plot(items, -0.46, -0.46, 0.46, 0.46, 'yard', climate, snowy);
  body(items, -hu, -hv, hu, hv, 0, h, color);
  const rib = shade(color, 0.85);
  for (let u = -hu + 0.05; u < hu; u += 0.09) face(items, [u, hv + 0.002, 0.5, u + 0.03, hv + 0.002, 0.5, u + 0.03, hv + 0.002, h - 0.5, u, hv + 0.002, h - 0.5], rib);
  for (let y = -hv + 0.05; y < hv; y += 0.09) face(items, [hu + 0.002, y, 0.5, hu + 0.002, y + 0.03, 0.5, hu + 0.002, y + 0.03, h - 0.5, hu + 0.002, y, h - 0.5], rib);
  for (let i = 0; i < 4; i++) {
    const a = -hu + 0.07 + i * ((2 * hu - 0.14) / 4);
    face(items, [a, hv + 0.004, 0, a + 0.1, hv + 0.004, 0, a + 0.1, hv + 0.004, 4.2, a, hv + 0.004, 4.2], '#3f4650');
  }
  face(items, [-hu - 0.01, -hv - 0.01, h, hu + 0.01, -hv - 0.01, h, hu + 0.01, hv + 0.01, h, -hu - 0.01, hv + 0.01, h], snowy ? '#eef3f6' : shade(color, 1.12), shade(color, 0.6));
  box(items, -hu - 0.01, -hv - 0.01, hu + 0.01, hv + 0.01, h, h + 0.8, '#6b7280');
}

function svgMall(items, v, r, climate, snowy) {
  const color0 = pickPal(PAL.mall, v);
  const color = climate === 'tropic' ? mixHex(color0, '#f4ead4', 0.4) : color0;
  const sign = v % 2 ? '#1d4ed8' : '#dc2626';
  plot(items, -0.46, -0.46, 0.46, 0.46, 'paved', climate, snowy);
  body(items, -0.44, -0.30, 0.44, 0.30, 0, 7, color);
  face(items, [-0.44, 0.303, 1, 0.44, 0.303, 1, 0.44, 0.303, 5.5, -0.44, 0.303, 5.5], '#5d8fb0');
  for (let u = -0.42; u < 0.42; u += 0.12) face(items, [u, 0.305, 1.2, u + 0.006, 0.305, 1.2, u + 0.006, 0.305, 5.3, u, 0.305, 5.3], '#9cc3d8');
  band(items, -0.44, -0.30, 0.44, 0.30, 7, 10.5, sign);
  for (let i = 0; i < 6; i++) {
    const u = -0.37 + i * 0.125;
    face(items, [u, 0.308, 8, u + 0.085, 0.308, 8, u + 0.085, 0.308, 9.5, u, 0.308, 9.5], '#f8fafc');
  }
  for (let i = 0; i < 6; i++) {
    const u = -0.42 + i * 0.14;
    face(items, [u, 0.36, 0.25, u + 0.01, 0.36, 0.25, u + 0.01, 0.44, 0.25, u, 0.44, 0.25], '#f8fafc');
  }
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 4; i++) {
      const u = -0.4 + i * 0.2;
      box(items, u, 0.33 + row * 0.05, u + 0.12, 0.35 + row * 0.05, 0, 2.2, pickPal(PAL.cars, v + i + row));
    }
  }
  if (snowy) face(items, [-0.44, -0.30, 10.5, 0.44, -0.30, 10.5, 0.44, 0.30, 10.5, -0.44, 0.30, 10.5], '#e6edf2');
}

/** Style id -> vector scene builder. */
const STYLE_SCENES = {
  historic: svgHistoric,
  stalinka: svgStalinka,
  khrushchyovka: svgKhrush,
  panel: svgPanel,
  modern: svgModern,
  glass: svgGlass,
  cottage: svgCottage,
  industrial: svgIndustrial,
  warehouse: svgWarehouse,
  mall: svgMall,
};

/** Style ids with a vector scene (mirrors renderer/sprites/houses.js STYLES, minus the generic ''). */
export const STYLED_STYLES = Object.keys(STYLE_SCENES);

/**
 * Build the SVG scene of a styled (Moscow / modern) house.
 * @param {string} style one of STYLED_STYLES
 * @param {number} level 1..4 (accepted for API symmetry; the style itself drives the storey count)
 * @param {number} variant 0..15
 * @param {{climate?: 'arctic'|'tropic'|null, snowy?: boolean}} [opts]
 * @returns {{w:number,h:number,ax:number,ay:number,items:object[]}|null}
 */
export function styledHouseScene(style, level, variant, opts = {}) {
  const fn = STYLE_SCENES[style];
  if (!fn) return null;
  if (!(level > 0)) return null;
  const v = Math.abs(variant | 0) % 16;
  const climate = opts.climate || null;
  // level is clamped by the simulation to the style's allowed range, so style + variant fully
  // determine the drawing (one cached sprite per style / variant / climate instead of four)
  const r = texRng(STYLED_STYLES.indexOf(style) * 977 + v * 17 + 3);
  const items = [];
  fn(items, v, r, climate, !!opts.snowy);
  return { w: TILE_W, h: TILE_H + TALL, ax: HALF_W, ay: HALF_H + TALL, items };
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
  // front path / forecourt between the building and the street edge
  const kind = v % 4;
  const wallA = pickPal(WALLS, v), wallB = pickPal(WALLS, v + 3);
  const snowyRoof = (c) => (snowy ? mixHex(c, '#eef3f6', 0.72) : c);
  if (kind === 0) {
    // terrace of attached town houses, pitched roofs running front-to-back
    const n = w === 2 ? 4 : 3;
    const bu0 = u0 + 0.10, bu1 = u1 - 0.10, bv0 = v0 + 0.16, bv1 = v1 - 0.12;
    const seg = (bu1 - bu0) / n;
    for (let i = 0; i < n; i++) {
      const a = bu0 + i * seg, b = a + seg;
      const wall = i % 2 ? wallA : wallB;
      const hh = 11 + ((v + i) % 3) * 2;
      body(items, a + 0.004, bv0, b - 0.004, bv1, 0, hh, wall);
      facade(items, a + 0.004, bv0, b - 0.004, bv1, 0, hh, { r, floor: 4.2, bay: 0.14, winH: 1.7, ww: 0.055, litP: 0.16, glass: '#34404e', trim: '#f4f1e8' });
      box(items, a + seg * 0.28, bv1, a + seg * 0.28 + 0.09, bv1 + 0.06, 0, 4.2, '#5b4636');
      pitched(items, a + 0.01, bv0 - 0.02, b - 0.01, bv1 + 0.02, hh, 6.5 + ((v + i) % 2), 'v', snowyRoof(pickPal(ROOFS, v + i)));
    }
    if (climate === 'tropic' && w === 2) plotTree(items, u1 - 0.18, v1 - 0.14, 0, climate, true);
  } else if (kind === 1) {
    // long flat-roof apartment slab with a regular window grid and roof plant
    const bu0 = u0 + 0.10, bu1 = u1 - 0.10, bv0 = v0 + 0.14, bv1 = v1 - 0.12;
    const hh = 22 + (v % 4) * 4;
    const wall = climate === 'tropic' ? mixHex(wallA, '#f1e8d4', 0.2) : wallA;
    body(items, bu0, bv0, bu1, bv1, 0, hh, wall);
    facade(items, bu0, bv0, bu1, bv1, 0, hh, { r, floor: 3.4, bay: 0.13, winH: 1.5, ww: 0.06, litP: 0.12, glass: '#2f4f74', ledge: shade(wall, 0.92) });
    band(items, bu0, bv0, bu1, bv1, hh * 0.52, hh * 0.52 + 1.2, pickPal(PAL.stripe, v));
    roofDeck(items, bu0, bv0, bu1, bv1, hh, { wall: shade(wall, 0.85), roof: snowy ? '#e2eaf0' : '#9aa3ad', parapet: 1.2 });
    box(items, bu1 - 0.5, bv0 + 0.22, bu1 - 0.3, bv0 + 0.42, hh + 1.2, hh + 3.4, '#a7b0ba');
    box(items, bu0 + 0.3, bv1 - 0.02, bu0 + 0.62, bv1 + 0.16, 0, 4.6, shade(wall, 0.8)); // entrance porch
    box(items, bu0 + 0.24, bv1, bu0 + 0.68, bv1 + 0.22, 4.6, 5.1, '#6b6f75');
  } else if (kind === 2) {
    // L-shaped block: main wing along the back, return wing on the right
    const bu0 = u0 + 0.10, bu1 = u1 - 0.12, bv0 = v0 + 0.12, bv1 = v1 - 0.12;
    const hMain = 16 + (v % 3) * 3, hWing = hMain + 6;
    const wall = climate === 'tropic' ? mixHex(wallA, '#f1e8d4', 0.2) : wallA;
    const depth = (bv1 - bv0) * 0.46;
    body(items, bu0, bv0, bu1, bv0 + depth, 0, hMain, wall);
    facade(items, bu0, bv0, bu1, bv0 + depth, 0, hMain, { r, floor: 3.4, bay: 0.14, winH: 1.4, ww: 0.06, litP: 0.14, glass: '#34404e' });
    roofDeck(items, bu0, bv0, bu1, bv0 + depth, hMain, { wall: shade(wall, 0.85), roof: snowy ? '#e2eaf0' : '#9aa3ad', parapet: 1 });
    const wx0 = bu1 - 0.62;
    body(items, wx0, bv0 + depth, bu1, bv1, 0, hWing, wallB);
    facade(items, wx0, bv0 + depth, bu1, bv1, 0, hWing, { r, floor: 3.4, bay: 0.13, winH: 1.4, ww: 0.06, litP: 0.16, glass: '#34404e' });
    roofDeck(items, wx0, bv0 + depth, bu1, bv1, hWing, { wall: shade(wallB, 0.85), roof: snowy ? '#e2eaf0' : '#9aa3ad', parapet: 1 });
    band(items, wx0, bv0 + depth, bu1, bv1, hWing - 3.2, hWing - 2.0, pickPal(PAL.stripe, v + 1));
    if (climate === 'tropic') plotTree(items, bu0 + 0.3, bv1 - 0.2, 0, climate, true);
  } else {
    // courtyard block (2x2) / terrace fallback (2x1): two parallel slabs with a garden between
    if (h === 2) {
      const bv0 = v0 + 0.10, bv1 = v1 - 0.10;
      const mid = (bv0 + bv1) / 2;
      const bu0 = u0 + 0.12, bu1 = u1 - 0.12;
      const hh = 13 + (v % 3) * 2;
      const slabs = [[bv0, mid - 0.16, wallA], [mid + 0.16, bv1, wallB]];
      for (const [i, [za, zb, wall]] of slabs.entries()) {
        body(items, bu0, za, bu1, zb, 0, hh, wall);
        facade(items, bu0, za, bu1, zb, 0, hh, { r, floor: 3.4, bay: 0.13, winH: 1.4, ww: 0.06, litP: 0.14, glass: '#34404e', trim: '#f4f1e8' });
        roofDeck(items, bu0, za, bu1, zb, hh, { wall: shade(wall, 0.9), roof: snowy ? '#e2eaf0' : pickPal(ROOFS, v), parapet: 1.6 });
        // courtyard tree sits between the two slabs: draw it after the back slab and before the front one
        if (i === 0) plotTree(items, 0.0, (bv0 + bv1) / 2, 0, climate, true);
      }
    } else {
      // 2x1 courtyard fallback: one garden-fronted slab
      const bu0 = u0 + 0.10, bu1 = u1 - 0.12, bv0 = v0 + 0.14, bv1 = v1 - 0.16;
      const hh = 14 + (v % 2) * 3;
      body(items, bu0, bv0, bu1, bv1, 0, hh, wallA);
      facade(items, bu0, bv0, bu1, bv1, 0, hh, { r, floor: 3.4, bay: 0.13, winH: 1.5, ww: 0.06, litP: 0.15, glass: '#34404e', trim: '#f4f1e8' });
      roofDeck(items, bu0, bv0, bu1, bv1, hh, { wall: shade(wallA, 0.9), roof: snowy ? '#e2eaf0' : pickPal(ROOFS, v), parapet: 1.4 });
      if (climate === 'tropic') plotTree(items, 0.0, v1 - 0.16, 0, climate, true);
    }
  }
  const W = (w + h) * HALF_W, H = (w + h) * HALF_H + TALL;
  return { w: W, h: H, ax: w * HALF_W, ay: (w + h - 1) * HALF_H + TALL, items };
}

/** True when the vector backend should draw houses (style 'vector' + Path2D available). */
export function vectorHouseActive() { return style === 'vector' && buildingSvgReady(); }

/** Cache for styled house sprites, keyed by style|level|variant|climate|snow. */
const styledSprites = new Map();
/** Cache for multi-tile house sprites, keyed by size|variant|climate|snow. */
const largeSprites = new Map();

/**
 * Vector sprite for a styled house, or null when the caller must use the classic renderer.
 * @param {string} style
 * @param {number} level
 * @param {number} variant
 * @param {'arctic'|'tropic'|null} [climate]
 * @param {boolean} [snowy]
 * @returns {import('../sprites/canvas.js').Sprite|null}
 */
export function vectorStyledHouseSprite(style, level, variant, climate = null, snowy = false) {
  if (!vectorHouseActive() || !STYLE_SCENES[style]) return null;
  const v = Math.abs(variant | 0) % 16;
  const key = `s|${style}|${v}|${climate || ''}|${snowy ? 1 : 0}`;
  let sp = styledSprites.get(key);
  if (sp === undefined) {
    const scene = styledHouseScene(style, level, v, { climate, snowy });
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawHouseScene(ctx, scene));
    styledSprites.set(key, sp);
  }
  return sp;
}

/**
 * Vector sprite for a multi-tile house (draw from the front part only), or null for the classic path.
 * @param {string} size '2x2' or '1x2'
 * @param {number} variant
 * @param {'arctic'|'tropic'|null} [climate]
 * @param {boolean} [snowy]
 * @returns {import('../sprites/canvas.js').Sprite|null}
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
 * @returns {import('../sprites/canvas.js').Sprite|null}
 */
export function vectorHouseSprite(level, variant, climate = null, snowy = false) {
  if (style !== 'vector' || !buildingSvgReady()) return null;
  const lv = Math.max(1, Math.min(4, level | 0));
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
export function clearHouseSprites() { sprites.clear(); styledSprites.clear(); largeSprites.clear(); }

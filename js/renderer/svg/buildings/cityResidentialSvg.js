/**
 * Pure-code isometric SVG assets for all 15 Residential & Commercial City Buildings
 * in `js/config/cityBuildings.js` (render-only module).
 *
 * Each building is authored as a deterministic isometric SVG scene in sprite space
 * (origin = front-most tile centre, y up = negative) and rasterised synchronously via
 * `new Path2D(d)` into a sprite canvas (`makeSprite`), matching `buildingSvg.js` and
 * `industrySvg.js` — zero raster images, zero `<img>` decoding, zero per-frame path work.
 *
 * Projection: `P(u, v, z) = [(u - v) * HALF_W, (u + v) * HALF_H - z]` (HALF_W=32, HALF_H=16).
 * Lighting: directional shading (left face dark 0.74, right face mid 0.88, top/roof light 1.10)
 * with crisp ~1px outlines, directional ground contact shadows, stone plinths, recessed framed
 * windows with sills/lintels/glints, warm night-glow compatibility, and detailed rooflines.
 */
import { HALF_W, HALF_H } from '../../iso.js';
import { makeSprite, texRng } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';

/** Ordered list of all 15 residential & commercial city building IDs covered by this module. */
export const CITY_RES_SVG_IDS = Object.freeze([
  // Residential (9)
  'cottage',
  'suburban_villa',
  'townhouse',
  'duplex_homes',
  'midrise_apts',
  'courtyard_apts',
  'highrise_res',
  'penthouse_condo',
  'sky_residences',
  // Commercial (6)
  'corner_shop',
  'bakery_cafe',
  'retail_strip',
  'office_block',
  'shopping_mall',
  'mega_tower',
]);

/** Shared environmental & detail colours harmonised with roadSvg / buildingSvg. */
const ENV = {
  garden: '#6e9e49',
  lawn: '#629140',
  hedge: '#3f7230',
  path: '#bfb8a8',
  paving: '#b5afa2',
  pavingJoint: '#9d978c',
  plaza: '#c5bfb2',
  asphalt: '#686e75',
  kerb: '#dcd8ce',
  stone: '#a8a296',
  stoneLight: '#e0dad0',
  sill: '#f0ebe1',
  door: '#4c3628',
  wood: '#8b5e3c',
  unit: '#8d959e',
  unitDark: '#5b636d',
  litWarm: '#f5cb73',
  litCore: '#fde8ad',
  litCool: '#d8f1ff',
  litShop: '#fde68a',
  glassDark: '#263d52',
  glassRight: '#365470',
  glintL: '#79a3c7',
  glintR: '#98c1e0',
  glassBlue: '#3e789c',
  glassBlueR: '#5694b8',
  glassSky: '#7ec8e3',
  pool: '#22a7d0',
  poolLight: '#67d4f2',
  white: '#f4f2ec',
  cream: '#efe6d5',
  metal: '#7c8794',
  beacon: '#ef4444',
  shadow: 'rgba(20, 26, 34, 0.22)',
  eaveShadow: 'rgba(18, 22, 28, 0.25)',
  solar: '#234469',
  solarGrid: '#6c93ba',
  pot: '#b46244',
};

/** SVG coordinate rounding to 0.1px. */
const f1 = (n) => Math.round(n * 10) / 10;

/** Normalise variant into deterministic 0..3 range. */
function normVariant(variant) {
  return ((Math.trunc(Number(variant) || 0) % 4) + 4) % 4;
}

/** Project tile-space point (u along +x, v along +y, z up in px) to sprite px. */
function P(u, v, z = 0) {
  return [(u - v) * HALF_W, (u + v) * HALF_H - z];
}

/** Closed polygon SVG path from [x, y] pairs. */
function polyD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  return d + 'Z';
}

/** Closed polygon SVG path from flat tile-space [u, v, z, ...] array. */
function tileD(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 3) pts.push(P(flat[i], flat[i + 1], flat[i + 2]));
  return polyD(pts);
}

/** Push a filled face with optional crisp ~1px outline. */
function face(items, flat, fill, outline = null, w = 0.9) {
  const d = tileD(flat);
  if (outline) items.push({ d, fill, stroke: outline, w });
  else items.push({ d, fill });
}

/** Push a stroked 3D line segment in tile space. */
function line(items, a, b, stroke, w = 1.0) {
  const p = P(a[0], a[1], a[2]);
  const q = P(b[0], b[1], b[2]);
  items.push({ d: 'M' + f1(p[0]) + ' ' + f1(p[1]) + 'L' + f1(q[0]) + ' ' + f1(q[1]), stroke, w });
}

/** Rounded rectangle path in local face space (rx in tile units, ry in px). */
function roundRectD(x, y, w, h, rx, ry) {
  const X = f1, Y = f1;
  return `M${X(x + rx)} ${Y(y)}H${X(x + w - rx)}Q${X(x + w)} ${Y(y)} ${X(x + w)} ${Y(y + ry)}`
    + `V${Y(y + h - ry)}Q${X(x + w)} ${Y(y + h)} ${X(x + w - rx)} ${Y(y + h)}`
    + `H${X(x + rx)}Q${X(x)} ${Y(y + h)} ${X(x)} ${Y(y + h - ry)}`
    + `V${Y(y + ry)}Q${X(x)} ${Y(y)} ${X(x + rx)} ${Y(y)}Z`;
}

/** Simple crisp rectangle path in local face space. */
function rectD(x, y, w, h) {
  return `M${f1(x)} ${f1(y)}H${f1(x + w)}V${f1(y + h)}H${f1(x)}Z`;
}

/** Circle path in sprite space (Path2D friendly). */
function circleD(cx, cy, r) {
  return `M${f1(cx - r)} ${f1(cy)}A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx + r)} ${f1(cy)}`
    + `A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx - r)} ${f1(cy)}Z`;
}

/** Horizontal ellipse polygon in a constant-z plane. */
function uvEllipseD(u, v, z, rx, ry = rx, n = 16) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u + rx * Math.cos(t), v + ry * Math.sin(t), z));
  }
  return polyD(pts);
}

/** Affine face transform matrices for left (v = v1) and right (u = u1) walls. */
function faceMats(u0, v0, u1, v1) {
  return {
    left: [HALF_W, HALF_H, 0, -1, (u0 - v1) * HALF_W, (u0 + v1) * HALF_H],
    right: [-HALF_W, HALF_H, 0, -1, (u1 - v0) * HALF_W, (u1 + v0) * HALF_H],
  };
}

/** Flat ground plot pad across [u0..u1, v0..v1]. */
/** Street-facing stone planter with lush shrub & seasonal bloom. */
function streetPlanter(items, u, v, z = 0.15, bloom = '#f43f5e') {
  box(items, u - 0.05, v - 0.04, u + 0.05, v + 0.04, z, z + 1.6, ENV.stone, 0.55);
  items.push({ d: uvEllipseD(u, v, z + 2.1, 0.042, 0.034, 10), fill: ENV.garden, stroke: ENV.hedge, w: 0.45 });
  items.push({ d: uvEllipseD(u + 0.01, v - 0.005, z + 2.5, 0.016, 0.013, 8), fill: bloom });
}

/** Courtyard/sidewalk bench. */
function courtyardBench(items, u, v, z = 0.15) {
  box(items, u - 0.055, v - 0.022, u + 0.055, v + 0.022, z + 0.7, z + 1.5, ENV.wood, 0.5);
  line(items, [u - 0.045, v - 0.02, z], [u - 0.045, v - 0.02, z + 0.8], '#334155', 0.8);
  line(items, [u + 0.045, v - 0.02, z], [u + 0.045, v - 0.02, z + 0.8], '#334155', 0.8);
}

/** Sidewalk bollard with reflective cap. */
function sidewalkBollard(items, u, v, z = 0.15) {
  line(items, [u, v, z], [u, v, z + 2.3], '#334155', 1.4);
  const pt = P(u, v, z + 2.4);
  items.push({ d: circleD(pt[0], pt[1], 0.8), fill: '#e2e8f0', stroke: '#334155', w: 0.4 });
}

function plot(items, u0, v0, u1, v1, color, insetColor = null) {
  face(items, [u0, v0, 0, u1, v0, 0, u1, v1, 0, u0, v1, 0], color, shade(color, 0.72), 0.8);
  if (insetColor) {
    const m = 0.05;
    face(items, [u0 + m, v0 + m, 0.1, u1 - m, v0 + m, 0.1, u1 - m, v1 - m, 0.1, u0 + m, v1 - m, 0.1], insetColor);
  }
}

/** Soft directional ground contact shadow cast toward -u, +v (sun upper-right), clamped to plot bounds. */
function groundShadow(items, u0, v0, u1, v1, minU = -0.45, maxV = 0.45, spread = 0.08) {
  const su0 = Math.max(minU, u0 - spread);
  const sv1 = Math.min(maxV, v1 + spread * 0.85);
  face(items, [su0, v0 + 0.02, 0.12, u1 + 0.02, v0 + 0.02, 0.12, u1 + 0.02, sv1, 0.12, su0, sv1, 0.12], ENV.shadow);
}

/** Deterministic seed from geometry bounds for wall/roof micro-paths. */
function boxSeed(u0, v0, u1, v1, z0, z1) {
  return ((Math.round(u0 * 997) * 73856093) ^ (Math.round(v0 * 991) * 19349663)
    ^ (Math.round(u1 * 983) * 83492791) ^ (Math.round((z0 + z1) * 97) * 2654435761)) >>> 0;
}

/** Complete axis-aligned box (left dark, right mid, top light) with subtle masonry/stucco micro-texture. */
function box(items, u0, v0, u1, v1, z0, z1, color, w = 0.9) {
  const e = shade(color, 0.45);
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, 0.74), e, w);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, 0.88), e, w);
  face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], shade(color, 1.10), e, w);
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

/** Building wall body (two visible faces + optional oversailing stone foundation plinth, no top face). */
function body(items, u0, v0, u1, v1, z0, z1, wall, plinth = true) {
  const e = shade(wall, 0.45);
  if (plinth) {
    const pz = z0 + 2.0;
    const o = 0.02;
    face(items, [u0 - o, v1 + o, z0, u1 + o, v1 + o, z0, u1 + o, v1 + o, pz, u0 - o, v1 + o, pz], shade(ENV.stone, 0.68), shade(ENV.stone, 0.36), 0.75);
    face(items, [u1 + o, v0 - o, z0, u1 + o, v1 + o, z0, u1 + o, v1 + o, pz, u1 + o, v0 - o, pz], shade(ENV.stone, 0.84), shade(ENV.stone, 0.40), 0.75);
    face(items, [u0 - o, v0 - o, pz, u1 + o, v0 - o, pz, u1 + o, v1 + o, pz, u0 - o, v1 + o, pz], ENV.stoneLight);
  }
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(wall, 0.74), e, 0.9);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(wall, 0.88), e, 0.9);
}

/** Proud horizontal band wrapping both visible faces (cornice, accent stripe, signage). */
function band(items, u0, v0, u1, v1, z0, z1, color) {
  const o = 0.006;
  face(items, [u0, v1 + o, z0, u1 + o, v1 + o, z0, u1 + o, v1 + o, z1, u0, v1 + o, z1], shade(color, 0.76), shade(color, 0.48), 0.75);
  face(items, [u1 + o, v0, z0, u1 + o, v1 + o, z0, u1 + o, v1 + o, z1, u1 + o, v0, z1], shade(color, 0.90), shade(color, 0.52), 0.75);
}

/** Pitched gable roof overhanging the walls along ridge 'u' or 'v', with eaves shadow, ridge trim & courses. */
function pitched(items, u0, v0, u1, v1, eave, rh, ridge, roofC, wallC = null) {
  const o = 0.038;
  const ru0 = u0 - o, ru1 = u1 + o, rv0 = v0 - o, rv1 = v1 + o;
  const re = shade(roofC, 0.44);
  const gableFill = wallC ? shade(wallC, 0.84) : shade(roofC, 0.72);
  const gableEdge = wallC ? shade(wallC, 0.46) : re;
  const ridgeTrim = shade(roofC, 1.24);
  const courseCol = shade(roofC, 0.70);
  // subtle eave shadow under overhang
  face(items, [u0, v1, eave - 1.5, u1, v1, eave - 1.5, u1, v1, eave, u0, v1, eave], ENV.eaveShadow);
  face(items, [u1, v0, eave - 1.5, u1, v1, eave - 1.5, u1, v1, eave, u1, v0, eave], ENV.eaveShadow);
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [ru0, rv0, eave, ru1, rv0, eave, ru1, vm, eave + rh, ru0, vm, eave + rh], shade(roofC, 1.12), re, 0.9);
    face(items, [ru0, vm, eave + rh, ru1, vm, eave + rh, ru1, rv1, eave, ru0, rv1, eave], shade(roofC, 0.88), re, 0.9);
    for (const f of [0.34, 0.67]) {
      const vv = rv1 + (vm - rv1) * f;
      line(items, [ru0, vv, eave + rh * f], [ru1, vv, eave + rh * f], courseCol, 0.55);
    }
    const ribs = Math.max(2, Math.floor((ru1 - ru0) / 0.16));
    for (let i = 1; i < ribs; i++) {
      const uu = ru0 + (ru1 - ru0) * (i / ribs);
      const frac = i % 2 === 0 ? 0.34 : 0.67;
      line(items, [uu, rv1 + (vm - rv1) * frac, eave + rh * frac], [uu, rv1 + (vm - rv1) * Math.min(1, frac + 0.28), eave + rh * Math.min(1, frac + 0.28)], courseCol, 0.45);
    }
    line(items, [ru0, vm, eave + rh + 0.25], [ru1, vm, eave + rh + 0.25], ridgeTrim, 1.25);
    face(items, [u1, v0, eave, u1, v1, eave, u1, vm, eave + rh], gableFill, gableEdge, 0.9);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [ru0, rv0, eave, um, rv0, eave + rh, um, rv1, eave + rh, ru0, rv1, eave], shade(roofC, 1.10), re, 0.9);
    face(items, [um, rv0, eave + rh, ru1, rv0, eave, ru1, rv1, eave, um, rv1, eave + rh], shade(roofC, 0.88), re, 0.9);
    for (const f of [0.34, 0.67]) {
      const uu = ru1 + (um - ru1) * f;
      line(items, [uu, rv0, eave + rh * f], [uu, rv1, eave + rh * f], courseCol, 0.55);
    }
    const ribs = Math.max(2, Math.floor((rv1 - rv0) / 0.16));
    for (let i = 1; i < ribs; i++) {
      const vv = rv0 + (rv1 - rv0) * (i / ribs);
      const frac = i % 2 === 0 ? 0.34 : 0.67;
      line(items, [ru1 + (um - ru1) * frac, vv, eave + rh * frac], [ru1 + (um - ru1) * Math.min(1, frac + 0.28), vv, eave + rh * Math.min(1, frac + 0.28)], courseCol, 0.45);
    }
    line(items, [um, rv0, eave + rh + 0.25], [um, rv1, eave + rh + 0.25], ridgeTrim, 1.25);
    face(items, [u0, v1, eave, u1, v1, eave, um, v1, eave + rh], gableFill, gableEdge, 0.9);
  }
}

/** Flat roof deck behind a crisp parapet ring with pale coping stones. */
function roofDeck(items, u0, v0, u1, v1, H, wall, roofC, pw = 2.4) {
  const e = shade(wall, 0.46);
  const coping = ENV.stoneLight;
  face(items, [u0, v0, H, u1, v0, H, u1, v1, H, u0, v1, H], shade(roofC, 0.96), shade(roofC, 0.55), 0.8);
  if ((u1 - u0) > 0.35 && (v1 - v0) > 0.35) {
    const m = 0.04;
    face(items, [u0 + m, v0 + m, H + 0.05, u1 - m, v0 + m, H + 0.05, u1 - m, v1 - m, H + 0.05, u0 + m, v1 - m, H + 0.05], shade(roofC, 1.10));
    const r = texRng(boxSeed(u0, v0, u1, v1, H, H));
    line(items, [(u0 + u1) * 0.5, v0 + m, H + 0.08], [(u0 + u1) * 0.5, v1 - m, H + 0.08], shade(roofC, 0.88), 0.45);
    for (let i = 0; i < 4; i++) {
      const su = u0 + m + (u1 - u0 - m * 2) * (0.15 + r() * 0.7);
      const sv = v0 + m + (v1 - v0 - m * 2) * (0.15 + r() * 0.7);
      const pt = P(su, sv, H + 0.1);
      items.push({ d: circleD(pt[0], pt[1], 0.65), fill: shade(roofC, i % 2 ? 0.80 : 1.18) });
    }
  }
  if (pw <= 0) return;
  face(items, [u0, v1, H, u1, v1, H, u1, v1, H + pw, u0, v1, H + pw], shade(wall, 0.68), e, 0.85);
  face(items, [u1, v0, H, u1, v1, H, u1, v1, H + pw, u1, v0, H + pw], shade(wall, 0.82), e, 0.85);
  face(items, [u0, v0, H, u1, v0, H, u1, v0, H + pw * 0.7, u0, v0, H + pw * 0.7], shade(wall, 0.96), e, 0.7);
  face(items, [u0, v1, H + pw, u1, v1, H + pw, u1, v1 - 0.018, H + pw, u0, v1 - 0.018, H + pw], shade(coping, 0.96), shade(coping, 0.55), 0.5);
  face(items, [u1, v0, H + pw, u1, v1, H + pw, u1 - 0.018, v1, H + pw, u1 - 0.018, v0, H + pw], coping, shade(coping, 0.55), 0.5);
}

/** Detailed architectural window in local face space: frame, sill/lintel, optional shutters, glint/warm glow. */
function drawWin(items, x, z, ww, wh, mat, o) {
  const side = o.side || 'left';
  const lit = !!o.lit;
  const glass = o.glass || (side === 'left' ? ENV.glassDark : ENV.glassRight);
  const glint = side === 'left' ? ENV.glintL : ENV.glintR;
  const sillCol = side === 'left' ? shade(ENV.sill, 0.88) : ENV.sill;
  const frameCol = side === 'left' ? '#1c2b3a' : '#263a4d';
  if (o.shutter) {
    const sw = Math.min(0.022, ww * 0.34);
    const shCol = side === 'left' ? shade(o.shutter, 0.85) : o.shutter;
    items.push({ d: rectD(x - sw - 0.004, z + 0.1, sw, wh - 0.1), fill: shCol, m: mat });
    items.push({ d: rectD(x + ww + 0.004, z + 0.1, sw, wh - 0.1), fill: shCol, m: mat });
  }
  if (o.trim) {
    const tCol = side === 'left' ? shade(o.trim, 0.9) : o.trim;
    items.push({ d: roundRectD(x - 0.008, z - 0.35, ww + 0.016, wh + 0.7, 0.009, 0.45), fill: tCol, m: mat });
  }
  // pale lintel + projecting sill + 0.45px sill cast drop-shadow (unless curtain-wall glass tower)
  if (!o.curtain) {
    items.push({ d: rectD(x - 0.009, z + wh + 0.05, ww + 0.018, 0.5), fill: sillCol, m: mat });
    items.push({ d: rectD(x - 0.011, z - 1.05, ww + 0.022, 0.45), fill: 'rgba(15, 23, 42, 0.24)', m: mat });
    items.push({ d: rectD(x - 0.011, z - 0.6, ww + 0.022, 0.6), fill: shade(sillCol, 1.04), m: mat });
  }
  // recessed dark reveal + glass pane + 0.55px dark recessed head-shadow inside top edge
  items.push({ d: roundRectD(x - 0.004, z - 0.05, ww + 0.008, wh + 0.1, 0.006, 0.35), fill: frameCol, m: mat });
  items.push({ d: roundRectD(x, z, ww, wh, 0.006, 0.35), fill: lit ? (o.litCol || ENV.litWarm) : glass, m: mat });
  items.push({ d: rectD(x, z + wh - 0.55, ww, 0.55), fill: 'rgba(15, 23, 42, 0.42)', m: mat });
  if (lit) {
    items.push({ d: rectD(x + ww * 0.18, z + wh * 0.22, ww * 0.64, wh * 0.52), fill: o.litCol === ENV.litCool ? '#eef8ff' : ENV.litCore, m: mat });
  } else {
    items.push({ d: rectD(x + ww * 0.08, z + wh * 0.56, ww * 0.84, wh * 0.24), fill: glint, m: mat });
  }
  if (!o.curtain && wh >= 3.2) {
    items.push({ d: rectD(x, z + wh * 0.48, ww, 0.3), fill: sillCol, m: mat });
  }
  if (!o.curtain && wh >= 3.8) {
    const mw = Math.max(0.004, ww * 0.06);
    items.push({ d: rectD(x + ww * 0.5 - mw * 0.5, z, mw, wh), fill: sillCol, m: mat });
  }
}

/** Regular detailed window grid on both visible faces of a volume. */
function facade(items, u0, v0, u1, v1, z0, z1, o) {
  const floor = o.floor || 4.8;
  const bay = o.bay || 0.16;
  const winH = o.winH || 2.2;
  const litP = o.litP ?? 0.22;
  const litCol = o.litCol || ENV.litWarm;
  const glassL = o.glassL || ENV.glassDark;
  const glassR = o.glassR || ENV.glassRight;
  const M = faceMats(u0, v0, u1, v1);
  const nu = Math.max(1, Math.round((u1 - u0) / bay));
  const nv = Math.max(1, Math.round((v1 - v0) / bay));
  const cu = (u1 - u0) / nu;
  const cv = (v1 - v0) / nv;
  const wwU = Math.min(o.ww || 0.08, cu * 0.62);
  const wwV = Math.min(o.ww || 0.08, cv * 0.62);
  for (let z = z0 + (o.startOffset ?? floor * 0.45); z + winH <= z1 - 0.8; z += floor) {
    if (!o.skipLeft) {
      for (let i = 0; i < nu; i++) {
        const lx = i * cu + (cu - wwU) / 2;
        const lit = o.r() < litP;
        drawWin(items, lx, z, wwU, winH, M.left, {
          lit, litCol, side: 'left', glass: glassL, trim: o.trim, shutter: o.shutter, curtain: o.curtain,
        });
      }
    }
    if (!o.skipRight) {
      for (let i = 0; i < nv; i++) {
        const rx = i * cv + (cv - wwV) / 2;
        const lit = o.r() < litP;
        drawWin(items, rx, z, wwV, winH, M.right, {
          lit, litCol, side: 'right', glass: glassR, trim: o.trim, shutter: o.shutter, curtain: o.curtain,
        });
      }
    }
    if (o.ledge) {
      face(items, [u0, v1, z - 0.7, u1, v1, z - 0.7, u1, v1 + 0.014, z - 0.7, u0, v1 + 0.014, z - 0.7], o.ledge);
      face(items, [u1, v0, z - 0.7, u1, v1, z - 0.7, u1 + 0.014, v1, z - 0.7, u1 + 0.014, v0, z - 0.7], shade(o.ledge, 0.94));
    }
  }
}

/** Brick chimney with stone cap and twin terracotta chimney pots. */
function chimney(items, u, v, z0, z1, brickCol = '#9d5b48', hw = 0.045) {
  box(items, u - hw, v - hw, u + hw, v + hw, z0, z1, brickCol, 0.75);
  box(items, u - hw - 0.01, v - hw - 0.01, u + hw + 0.01, v + hw + 0.01, z1, z1 + 1.2, '#dad3c7', 0.65);
  box(items, u - hw * 0.45, v - 0.014, u - hw * 0.05, v + 0.014, z1 + 1.2, z1 + 2.9, ENV.pot, 0.55);
  box(items, u + hw * 0.05, v - 0.014, u + hw * 0.45, v + 0.014, z1 + 1.2, z1 + 2.9, ENV.pot, 0.55);
}

/** Tilted rooftop solar panel array for modern residential & commercial flat roofs. */
function solarArray(items, u0, v0, u1, v1, z, count = 2) {
  const step = (u1 - u0) / count;
  const gap = 0.02;
  for (let i = 0; i < count; i++) {
    const a = u0 + i * step + gap;
    const b = u0 + (i + 1) * step - gap;
    if (b <= a + 0.02) continue;
    face(items, [a, v0, z + 2.0, b, v0, z + 2.0, b, v1, z + 0.4, a, v1, z + 0.4], ENV.solar, '#162b42', 0.65);
    const um = (a + b) / 2;
    const vm = (v0 + v1) / 2;
    line(items, [um, v0, z + 2.0], [um, v1, z + 0.4], ENV.solarGrid, 0.55);
    line(items, [a, vm, z + 1.2], [b, vm, z + 1.2], ENV.solarGrid, 0.55);
  }
}

/** Striped sloped storefront awning along left (v=v1) or right (u=u1) wall. */
function awning(items, a0, a1, wallCoord, zTop, depth, drop, stripes, colA, colB, side = 'left') {
  const step = (a1 - a0) / stripes;
  for (let i = 0; i < stripes; i++) {
    const t0 = a0 + i * step;
    const t1 = t0 + step;
    const col = i % 2 === 0 ? colA : colB;
    const e = shade(col, 0.48);
    if (side === 'left') {
      face(items, [t0, wallCoord, zTop, t1, wallCoord, zTop, t1, wallCoord + depth, zTop - drop, t0, wallCoord + depth, zTop - drop], shade(col, 0.96), e, 0.65);
      // scalloped front valance
      face(items, [t0, wallCoord + depth, zTop - drop, t1, wallCoord + depth, zTop - drop, t1, wallCoord + depth, zTop - drop - 1.4, t0, wallCoord + depth, zTop - drop - 1.4], shade(col, 0.74), e, 0.55);
    } else {
      face(items, [wallCoord, t0, zTop, wallCoord, t1, zTop, wallCoord + depth, t1, zTop - drop, wallCoord + depth, t0, zTop - drop], shade(col, 1.04), e, 0.65);
      face(items, [wallCoord + depth, t0, zTop - drop, wallCoord + depth, t1, zTop - drop, wallCoord + depth, t1, zTop - drop - 1.4, wallCoord + depth, t0, zTop - drop - 1.4], shade(col, 0.84), e, 0.55);
    }
  }
}

/** Volumetric multi-cluster leafy isometric tree with bark trunk, shadow lobes & sunlit crown. */
function tree(items, u, v, z = 0, scale = 1.0, col = '#4b8234') {
  const [tx, ty] = P(u, v, z);
  const th = 5.6 * scale;
  const r = 4.6 * scale;
  const cy = ty - th - r * 0.55;
  const dark = shade(col, 0.52);
  items.push({ d: uvEllipseD(u + 0.015, v + 0.015, z + 0.1, 0.08 * scale, 0.065 * scale, 10), fill: 'rgba(22,34,20,0.22)' });
  items.push({ d: `M${f1(tx)} ${f1(ty)}L${f1(tx)} ${f1(ty - th)}`, stroke: '#63462c', w: 1.7 * scale });
  items.push({ d: `M${f1(tx - 0.5 * scale)} ${f1(ty - 0.4)}L${f1(tx - 0.5 * scale)} ${f1(ty - th * 0.85)}`, stroke: '#3f2b1a', w: 0.5 * scale });
  items.push({ d: circleD(tx - r * 0.44, cy + r * 0.24, r * 0.62), fill: shade(col, 0.72), stroke: dark, w: 0.7 });
  items.push({ d: circleD(tx + r * 0.44, cy + r * 0.18, r * 0.58), fill: shade(col, 0.86), stroke: dark, w: 0.7 });
  items.push({ d: circleD(tx, cy, r * 0.88), fill: col, stroke: dark, w: 0.8 });
  items.push({ d: circleD(tx + r * 0.24, cy - r * 0.34, r * 0.52), fill: shade(col, 1.15) });
  items.push({ d: circleD(tx + r * 0.30, cy - r * 0.44, r * 0.30), fill: shade(col, 1.24) });
}

/** Rooftop HVAC chiller box with dark fan grille and side louver lines. */
function hvacUnit(items, u, v, z, du = 0.16, dv = 0.14, h = 4.5, col = ENV.unit) {
  box(items, u - du / 2, v - dv / 2, u + du / 2, v + dv / 2, z, z + h, col, 0.75);
  items.push({ d: uvEllipseD(u, v, z + h + 0.1, du * 0.28, dv * 0.28, 12), fill: ENV.unitDark, stroke: shade(ENV.unitDark, 0.6), w: 0.5 });
  line(items, [u - du * 0.35, v + dv / 2 + 0.004, z + h * 0.35], [u + du * 0.35, v + dv / 2 + 0.004, z + h * 0.35], ENV.unitDark, 0.6);
  line(items, [u - du * 0.35, v + dv / 2 + 0.004, z + h * 0.65], [u + du * 0.35, v + dv / 2 + 0.004, z + h * 0.65], ENV.unitDark, 0.6);
}

/** Classic rooftop water tank on steel legs with iron bands and conical cap. */
function waterTank(items, u, v, z) {
  const r = 0.085;
  const legH = 4.5;
  const tankH = 7.5;
  for (const [du, dv] of [[-r * 0.7, -r * 0.7], [r * 0.7, -r * 0.7], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7]]) {
    line(items, [u + du, v + dv, z], [u + du, v + dv, z + legH], '#525a63', 0.9);
  }
  box(items, u - r, v - r, u + r, v + r, z + legH, z + legH + tankH, '#9b7b5c', 0.75);
  for (const frac of [0.32, 0.68]) {
    const hz = z + legH + tankH * frac;
    line(items, [u - r, v + r + 0.004, hz], [u + r, v + r + 0.004, hz], '#4b5563', 0.7);
    line(items, [u + r + 0.004, v - r, hz], [u + r + 0.004, v + r, hz], '#4b5563', 0.7);
  }
  const apex = P(u, v, z + legH + tankH + 3.5);
  const c1 = P(u - r, v + r, z + legH + tankH);
  const c2 = P(u + r, v + r, z + legH + tankH);
  const c3 = P(u + r, v - r, z + legH + tankH);
  items.push({ d: polyD([c1, c2, apex]), fill: '#6c757e', stroke: '#3c434a', w: 0.7 });
  items.push({ d: polyD([c2, c3, apex]), fill: '#828b94', stroke: '#3c434a', w: 0.7 });
}

/** Outdoor café umbrella with pole and table. */
function umbrella(items, u, v, z, rad, colA, colB) {
  items.push({ d: uvEllipseD(u, v, z + 2.2, rad * 0.62, rad * 0.62, 10), fill: ENV.cream, stroke: '#8c8274', w: 0.6 });
  line(items, [u, v, z], [u, v, z + 6.5], '#5c4b3c', 1.0);
  const apex = P(u, v, z + 8.0);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const p0 = P(u + rad * Math.cos(a0), v + rad * Math.sin(a0), z + 5.6);
    const p1 = P(u + rad * Math.cos(a1), v + rad * Math.sin(a1), z + 5.6);
    const col = i % 2 === 0 ? colA : colB;
    items.push({ d: polyD([p0, p1, apex]), fill: col, stroke: shade(col, 0.55), w: 0.55 });
  }
}

/** Compact isometric parked car for commercial parking aprons. */
function parkedCar(items, u, v, z, along, color) {
  const du = along === 'u' ? 0.14 : 0.08;
  const dv = along === 'u' ? 0.08 : 0.14;
  box(items, u - du, v - dv, u + du, v + dv, z + 0.4, z + 2.4, color, 0.6);
  box(items, u - du * 0.6, v - dv * 0.65, u + du * 0.55, v + dv * 0.65, z + 2.4, z + 4.1, shade(color, 1.12), 0.55);
}

/** Rooftop swimming pool with stone coping and turquoise water shimmer. */
function roofPool(items, u0, v0, u1, v1, z) {
  const m = 0.04;
  face(items, [u0 - m, v0 - m, z + 0.1, u1 + m, v0 - m, z + 0.1, u1 + m, v1 + m, z + 0.1, u0 - m, v1 + m, z + 0.1], '#e6e1d5', '#9e9789', 0.7);
  face(items, [u0, v0, z + 0.2, u1, v0, z + 0.2, u1, v1, z + 0.2, u0, v1, z + 0.2], ENV.pool, shade(ENV.pool, 0.58), 0.75);
  const s1 = u0 + (u1 - u0) * 0.22;
  const s2 = u0 + (u1 - u0) * 0.76;
  const vm = (v0 + v1) / 2;
  line(items, [s1, vm - 0.06, z + 0.3], [s2, vm - 0.06, z + 0.3], ENV.poolLight, 1.1);
  line(items, [s1 + 0.08, vm + 0.05, z + 0.3], [s2 - 0.05, vm + 0.05, z + 0.3], '#b5ecfa', 0.9);
}

/** Curved vaulted glass skylight atrium dome (for shopping_mall). */
function glassAtriumDome(items, u0, v0, u1, v1, z, rise, glassCol, ribCol) {
  const segs = 6;
  const vm = (v0 + v1) / 2;
  const vr = (v1 - v0) / 2;
  for (let i = 0; i < segs; i++) {
    const a0 = Math.PI - (i / segs) * Math.PI;
    const a1 = Math.PI - ((i + 1) / segs) * Math.PI;
    const va = vm - Math.cos(a0) * vr;
    const vb = vm - Math.cos(a1) * vr;
    const za = z + Math.sin(a0) * rise;
    const zb = z + Math.sin(a1) * rise;
    const litFactor = 0.84 + 0.28 * Math.sin((a0 + a1) / 2);
    face(items, [u0, va, za, u1, va, za, u1, vb, zb, u0, vb, zb], shade(glassCol, litFactor), shade(ribCol, 0.72), 0.7);
  }
  // crisp sunlit ridge spine along apex
  line(items, [u0, vm, z + rise + 0.3], [u1, vm, z + rise + 0.3], '#d8f2fc', 1.2);
  const endPts = [];
  for (let i = 0; i <= segs; i++) {
    const a = Math.PI - (i / segs) * Math.PI;
    endPts.push(P(u1, vm - Math.cos(a) * vr, z + Math.sin(a) * rise));
  }
  items.push({ d: polyD(endPts), fill: shade(glassCol, 0.92), stroke: ribCol, w: 0.85 });
  const ribs = 4;
  for (let k = 1; k < ribs; k++) {
    const uk = u0 + ((u1 - u0) * k) / ribs;
    let d = '';
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI - (i / segs) * Math.PI;
      const pt = P(uk, vm - Math.cos(a) * vr, z + Math.sin(a) * rise);
      d += (i === 0 ? 'M' : 'L') + f1(pt[0]) + ' ' + f1(pt[1]);
    }
    items.push({ d, stroke: ribCol, w: 0.95 });
  }
}

/** Tapered architectural spire with crossbars and beacon tip. */
function spire(items, u, v, z0, z1, col = '#b8c4d0', beacon = ENV.beacon) {
  const base = 0.045;
  const hMid = z0 + (z1 - z0) * 0.42;
  const apex = P(u, v, z1);
  const pL = P(u - base, v + base, z0);
  const pF = P(u + base, v + base, z0);
  const pR = P(u + base, v - base, z0);
  const mP = P(u, v, hMid);
  items.push({ d: polyD([pL, pF, mP]), fill: shade(col, 0.76), stroke: shade(col, 0.45), w: 0.7 });
  items.push({ d: polyD([pF, pR, mP]), fill: shade(col, 0.96), stroke: shade(col, 0.45), w: 0.7 });
  line(items, [u, v, hMid - 1], [u, v, z1], col, 1.4);
  line(items, [u, v, hMid + 4], [u, v, z1], shade(col, 1.18), 0.8);
  const cbZ = z0 + (z1 - z0) * 0.68;
  const cb = P(u, v, cbZ);
  items.push({ d: `M${f1(cb[0] - 3.5)} ${f1(cb[1])}L${f1(cb[0] + 3.5)} ${f1(cb[1])}`, stroke: col, w: 0.9 });
  items.push({ d: circleD(apex[0], apex[1], 1.5), fill: beacon });
}

/* ============================================================================================== *
 * Variant Palettes (4 deterministic variants per building ID; variant 0 matches cityBuildings.js)
 * ============================================================================================== */

const PALETTES = {
  cottage: [
    { wall: '#e8d8c3', roof: '#9c4a38', accent: '#6b4f3a', trim: '#f6f0e4', shutter: '#3e5c4a' },
    { wall: '#dfd0b8', roof: '#4e6357', accent: '#7c5338', trim: '#f2eadc', shutter: '#6e4334' },
    { wall: '#eddcc4', roof: '#7d4436', accent: '#5a6b4e', trim: '#faf5ea', shutter: '#3c5063' },
    { wall: '#d8cfc4', roof: '#525d68', accent: '#8a523b', trim: '#f0ece4', shutter: '#4f634c' },
  ],
  suburban_villa: [
    { wall: '#f3e8d9', roof: '#a8553a', accent: '#5b8a72', garage: '#c8bfb0' },
    { wall: '#eae4da', roof: '#4b5966', accent: '#4f7a8a', garage: '#b9c0c7' },
    { wall: '#f0dec6', roof: '#8c4b32', accent: '#6b8e5a', garage: '#d1c2ab' },
    { wall: '#e4e7eb', roof: '#3d4c59', accent: '#b46542', garage: '#bcc3cb' },
  ],
  townhouse: [
    { wallA: '#d9c5b2', wallB: '#b56d53', wallC: '#e6d8c3', roof: '#5a4e48', accent: '#7c5338', shutter: '#3c5646' },
    { wallA: '#c97e63', wallB: '#e3d6c1', wallC: '#b0644a', roof: '#475059', accent: '#5b4636', shutter: '#3b4e63' },
    { wallA: '#d6cbb8', wallB: '#9e8f80', wallC: '#e5d4b7', roof: '#6b4c3d', accent: '#4d6658', shutter: '#664034' },
    { wallA: '#b87058', wallB: '#d8cfc4', wallC: '#c9886b', roof: '#4e5863', accent: '#7c4836', shutter: '#3e544c' },
  ],
  duplex_homes: [
    { wallA: '#e6d7c3', wallB: '#dfd0bc', roof: '#57534e', accent: '#b45309', shutter: '#3e5c4a' },
    { wallA: '#d9ccb8', wallB: '#cfc2ae', roof: '#7a4536', accent: '#3d6b59', shutter: '#3d5166' },
    { wallA: '#ebe2d3', wallB: '#e2d7c5', roof: '#475569', accent: '#9a5232', shutter: '#5e4538' },
    { wallA: '#d5cdc2', wallB: '#cbc3b8', roof: '#634f45', accent: '#3b6ea5', shutter: '#465e4c' },
  ],
  midrise_apts: [
    { wall: '#d6cfc4', roof: '#545d66', accent: '#4a7c9b', brick: '#b8765c' },
    { wall: '#c98268', roof: '#49525c', accent: '#e2d6c3', brick: '#b06b52' },
    { wall: '#dfd5c3', roof: '#5c534c', accent: '#56806c', brick: '#c7b89e' },
    { wall: '#cdd4dc', roof: '#44505c', accent: '#b85c42', brick: '#9ea8b3' },
  ],
  courtyard_apts: [
    { wall: '#e5ddd0', roof: '#6b5b50', accent: '#16a34a', wing: '#dccfb9' },
    { wall: '#e8cfa6', roof: '#8f4d3b', accent: '#2f7a46', wing: '#dec194' },
    { wall: '#ded7cb', roof: '#54606b', accent: '#3c854e', wing: '#d1c9bc' },
    { wall: '#ebd8c3', roof: '#7c4838', accent: '#287d44', wing: '#dfc7ae' },
  ],
  highrise_res: [
    { wall: '#cbd5e1', roof: '#334155', accent: '#3b82f6', balc: '#94a3b8' },
    { wall: '#d9d4c7', roof: '#3f4750', accent: '#0ea5e9', balc: '#b5afa2' },
    { wall: '#d4dce6', roof: '#2d3a4a', accent: '#14b8a6', balc: '#9ba8b8' },
    { wall: '#e0d9ce', roof: '#3b424c', accent: '#d97706', balc: '#b8b0a3' },
  ],
  penthouse_condo: [
    { stone: '#e2d7c5', glass: '#4c88a8', roof: '#334155', accent: '#0284c7' },
    { stone: '#e6dfd3', glass: '#3f7c94', roof: '#3f4b57', accent: '#0d9488' },
    { stone: '#dccab0', glass: '#487696', roof: '#475569', accent: '#2563eb' },
    { stone: '#e2e8f0', glass: '#5289a6', roof: '#2d3b4d', accent: '#0891b2' },
  ],
  sky_residences: [
    { glass: '#9ec4d8', frame: '#cbd5e1', roof: '#1e293b', accent: '#38bdf8' },
    { glass: '#8ebcd1', frame: '#d8dee6', roof: '#243244', accent: '#22d3ee' },
    { glass: '#a8cddb', frame: '#c9d2dc', roof: '#1c2b3a', accent: '#60a5fa' },
    { glass: '#96c2cc', frame: '#dbe2e8', roof: '#22303c', accent: '#34d399' },
  ],
  corner_shop: [
    { wall: '#e5d5b5', roof: '#4e5d6c', accent: '#c94c3e', stripeB: '#f7f1e3', shutter: '#3c5848' },
    { wall: '#dfd6c8', roof: '#475569', accent: '#2563eb', stripeB: '#f8fafc', shutter: '#3a4f66' },
    { wall: '#eadac0', roof: '#5a5049', accent: '#15803d', stripeB: '#f5efe0', shutter: '#694436' },
    { wall: '#e2d2be', roof: '#49525e', accent: '#b45309', stripeB: '#faf4e6', shutter: '#42584f' },
  ],
  bakery_cafe: [
    { wall: '#f5e6d3', roof: '#8c4a32', accent: '#d97706', stripeB: '#fff7eb', shutter: '#4a6648' },
    { wall: '#f2e0c9', roof: '#9a4f36', accent: '#b91c1c', stripeB: '#fdf4e7', shutter: '#3e5363' },
    { wall: '#efe2ce', roof: '#7c4432', accent: '#0f766e', stripeB: '#faf3e6', shutter: '#6b4736' },
    { wall: '#f6ead9', roof: '#854c38', accent: '#c2410c', stripeB: '#fff8ed', shutter: '#445e52' },
  ],
  retail_strip: [
    { wall: '#ece4d8', roof: '#475569', bands: ['#d97706', '#0284c7', '#16a34a'] },
    { wall: '#e6dfd4', roof: '#3f4c5c', bands: ['#dc2626', '#2563eb', '#eab308'] },
    { wall: '#ede6dc', roof: '#525b66', bands: ['#0d9488', '#ea580c', '#6366f1'] },
    { wall: '#e2dcd2', roof: '#475569', bands: ['#e11d48', '#0891b2', '#65a30d'] },
  ],
  office_block: [
    { wall: '#94a3b8', glass: '#3b82a6', roof: '#1e293b', accent: '#0ea5e9' },
    { wall: '#a3aebd', glass: '#2f6f91', roof: '#273445', accent: '#38bdf8' },
    { wall: '#8f9ba8', glass: '#3a7d8c', roof: '#1e2d3b', accent: '#14b8a6' },
    { wall: '#9ea6b0', glass: '#467ca3', roof: '#24303e', accent: '#60a5fa' },
  ],
  shopping_mall: [
    { wall: '#e2dcd2', roof: '#475569', accent: '#0284c7', bannerB: '#f59e0b', dome: '#7cc4e0' },
    { wall: '#e8e0d3', roof: '#3f4d5e', accent: '#dc2626', bannerB: '#38bdf8', dome: '#86cce6' },
    { wall: '#dcd8cf', roof: '#4b5563', accent: '#0d9488', bannerB: '#f97316', dome: '#75bfd9' },
    { wall: '#e5dfd6', roof: '#44505e', accent: '#4f46e5', bannerB: '#eab308', dome: '#82c8e4' },
  ],
  mega_tower: [
    { steel: '#64748b', glass: '#387699', roof: '#0f172a', accent: '#38bdf8', crown: '#7dd3fc' },
    { steel: '#718096', glass: '#2e6a8f', roof: '#131f33', accent: '#60a5fa', crown: '#93c5fd' },
    { steel: '#5d6d7e', glass: '#357a8a', roof: '#0f1d29', accent: '#22d3ee', crown: '#67e8f9' },
    { steel: '#6b7280', glass: '#407094', roof: '#182230', accent: '#f59e0b', crown: '#fde68a' },
  ],
};

/* ============================================================================================== *
 * 15 Building Scene Builders
 * Footprints match `js/config/cityBuildings.js`:
 *   u spans [-(fw - 1) - 0.46 .. 0.46], v spans [-(fh - 1) - 0.46 .. 0.46]
 * ============================================================================================== */

const BUILDERS = {
  /** 1. Small Cottage (1x1): pitched roof, dormer, chimney with pots, shutters, porch & garden. */
  cottage: {
    fw: 1, fh: 1, tall: 64,
    build(items, v, r) {
      const p = PALETTES.cottage[v];
      plot(items, -0.46, -0.46, 0.46, 0.46, ENV.garden, ENV.lawn);
      // stone garden path from front door to tile edge
      face(items, [-0.08, 0.24, 0.15, 0.08, 0.24, 0.15, 0.08, 0.46, 0.15, -0.08, 0.46, 0.15], ENV.path, shade(ENV.path, 0.72), 0.65);
      face(items, [-0.06, 0.30, 0.2, 0.06, 0.30, 0.2, 0.06, 0.34, 0.2, -0.06, 0.34, 0.2], '#d2cbbd');
      face(items, [-0.06, 0.38, 0.2, 0.06, 0.38, 0.2, 0.06, 0.42, 0.2, -0.06, 0.42, 0.2], '#d2cbbd');
      // low wooden garden fence along front-right edge
      line(items, [0.12, 0.44, 0.2], [0.44, 0.44, 0.2], p.accent, 1.0);
      line(items, [0.12, 0.44, 2.2], [0.44, 0.44, 2.2], p.accent, 0.9);
      for (const fu of [0.14, 0.28, 0.42]) line(items, [fu, 0.44, 0], [fu, 0.44, 2.8], p.accent, 1.0);
      // back garden tree
      tree(items, -0.34, -0.32, 0, 0.78, '#467d30');
      // directional ground contact shadow
      const u0 = -0.30, u1 = 0.28, v0 = -0.24, v1 = 0.24, H = 13.5;
      groundShadow(items, u0, v0, u1, v1, -0.45, 0.45, 0.08);
      // main cottage body with stone plinth
      body(items, u0, v0, u1, v1, 0, H, p.wall);
      // framed windows with cream trim, sills, glints & shutters
      facade(items, u0, v0, u1, v1, 2, H - 1, {
        r, floor: 8.5, bay: 0.24, winH: 4.0, ww: 0.085, litP: 0.45, trim: p.trim, shutter: p.shutter, startOffset: 3.4,
      });
      // front porch, framed timber door with fanlight & porch posts
      const M = faceMats(u0, v0, u1, v1);
      items.push({ d: roundRectD(0.23, 1.8, 0.13, 6.6, 0.012, 0.55), fill: p.trim, m: M.left });
      items.push({ d: roundRectD(0.24, 1.8, 0.11, 6.2, 0.01, 0.5), fill: ENV.door, m: M.left });
      items.push({ d: rectD(0.255, 6.3, 0.08, 1.1), fill: ENV.litWarm, m: M.left });
      box(items, -0.09, v1, 0.09, v1 + 0.09, 0, 1.2, ENV.path, 0.65);
      line(items, [-0.08, v1 + 0.09, 1.2], [-0.08, v1 + 0.09, 7.6], p.trim, 0.85);
      line(items, [0.08, v1 + 0.09, 1.2], [0.08, v1 + 0.09, 7.6], p.trim, 0.85);
      face(items, [-0.11, v1, 8.6, 0.11, v1, 8.6, 0.11, v1 + 0.11, 7.6, -0.11, v1 + 0.11, 7.6], shade(p.roof, 0.95), shade(p.roof, 0.48), 0.7);
      // pitched gable roof with ridge trim & tile courses
      pitched(items, u0, v0, u1, v1, H, 10.5, 'u', p.roof, p.wall);
      // attic oculus window in right gable
      const [gx, gy] = P(u1 + 0.004, 0, H + 4.8);
      items.push({ d: circleD(gx, gy, 1.6), fill: ENV.glassRight, stroke: p.trim, w: 0.7 });
      // cozy roof dormer on front slope
      box(items, -0.06, 0.02, 0.08, 0.19, H + 1.4, H + 5.6, p.wall, 0.65);
      face(items, [-0.035, 0.194, H + 2.2, 0.055, 0.194, H + 2.2, 0.055, 0.194, H + 4.8, -0.035, 0.194, H + 4.8], r() < 0.45 ? ENV.litWarm : ENV.glassDark, p.trim, 0.55);
      pitched(items, -0.07, 0.01, 0.09, 0.20, H + 5.6, 2.5, 'v', p.roof, p.wall);
      // brick chimney with stone cap and twin terracotta chimney pots
      const cu = v % 2 === 0 ? -0.15 : 0.13;
      chimney(items, cu, -0.10, H + 4.5, H + 13.8, '#9d5b48', 0.045);
      // front shrub & hedge corner
      tree(items, 0.34, 0.30, 0, 0.52, '#5a9440');
    },
  },

  /** 2. Suburban Villa (1x1): L-shaped modern villa, garage, solar roof, sun terrace & hedge. */
  suburban_villa: {
    fw: 1, fh: 1, tall: 74,
    build(items, v, r) {
      const p = PALETTES.suburban_villa[v];
      plot(items, -0.46, -0.46, 0.46, 0.46, ENV.garden, ENV.lawn);
      // paved driveway to garage + stone patio in the L-nook
      face(items, [0.06, 0.18, 0.15, 0.40, 0.18, 0.15, 0.40, 0.46, 0.15, 0.06, 0.46, 0.15], ENV.paving, shade(ENV.paving, 0.7), 0.7);
      face(items, [-0.38, 0.06, 0.2, 0.04, 0.06, 0.2, 0.04, 0.36, 0.2, -0.38, 0.36, 0.2], '#cfc7b6', '#9e9686', 0.65);
      line(items, [-0.36, 0.21, 0.22], [0.02, 0.21, 0.22], '#a69e8e', 0.55);
      // trimmed green hedge along front-left edge
      box(items, -0.44, 0.38, -0.02, 0.44, 0, 3.6, ENV.hedge, 0.7);
      // ground contact shadow
      groundShadow(items, -0.38, -0.36, 0.38, 0.34, -0.45, 0.45, 0.07);
      // back 2-story main wing (u: -0.38..0.38, v: -0.36..0.04)
      const hMain = 22;
      body(items, -0.38, -0.36, 0.38, 0.04, 0, hMain, p.wall);
      facade(items, -0.38, -0.36, 0.38, 0.04, 2, hMain - 1, {
        r, floor: 9.2, bay: 0.20, winH: 4.0, ww: 0.095, litP: 0.35, glassL: ENV.glassBlue, glassR: ENV.glassBlueR,
      });
      // accent timber/sage cladding band
      band(items, -0.38, -0.36, 0.38, 0.04, 10.6, 12.2, p.accent);
      pitched(items, -0.38, -0.36, 0.38, 0.04, hMain, 8.5, 'u', p.roof, p.wall);
      // rooftop solar panels on front slope of main villa roof
      face(items, [-0.24, -0.14, hMain + 7.2, 0.08, -0.14, hMain + 7.2, 0.08, 0.02, hMain + 2.0, -0.24, 0.02, hMain + 2.0], ENV.solar, '#172c45', 0.65);
      line(items, [-0.08, -0.14, hMain + 7.2], [-0.08, 0.02, hMain + 2.0], ENV.solarGrid, 0.55);
      // right forward garage + terrace wing (u: 0.04..0.38, v: 0.04..0.34)
      const hGar = 12.5;
      body(items, 0.04, 0.04, 0.38, 0.34, 0, hGar, p.wall, false);
      // wide slatted garage door with frame & overhead lamp
      face(items, [0.08, 0.341, 0.2, 0.34, 0.341, 0.2, 0.34, 0.341, 8.5, 0.08, 0.341, 8.5], ENV.stoneLight);
      face(items, [0.09, 0.342, 0.3, 0.33, 0.342, 0.3, 0.33, 0.342, 8.2, 0.09, 0.342, 8.2], p.garage, shade(p.garage, 0.55), 0.75);
      for (const gz of [2.2, 4.2, 6.2]) line(items, [0.09, 0.344, gz], [0.33, 0.344, gz], shade(p.garage, 0.7), 0.6);
      // flat roof deck over garage with coping & glass terrace railing
      roofDeck(items, 0.04, 0.04, 0.38, 0.34, hGar, p.wall, '#a69f92', 2.0);
      line(items, [0.06, 0.33, hGar + 3.2], [0.36, 0.33, hGar + 3.2], ENV.metal, 0.75);
      line(items, [0.37, 0.06, hGar + 3.2], [0.37, 0.33, hGar + 3.2], ENV.metal, 0.75);
      // patio planter & shrub in front-left courtyard
      box(items, -0.30, 0.14, -0.14, 0.26, 0.2, 2.2, p.accent, 0.6);
      tree(items, -0.34, 0.30, 0, 0.56, '#4d8736');
    },
  },

  /** 3. Townhouse Row (1x1): 3 narrow brick/cream townhouses with stoops, shutters, dormers & chimney pots. */
  townhouse: {
    fw: 1, fh: 1, tall: 78,
    build(items, v, r) {
      const p = PALETTES.townhouse[v];
      plot(items, -0.46, -0.46, 0.46, 0.46, ENV.paving, '#c0bab0');
      const walls = [p.wallA, p.wallB, p.wallC];
      const uStart = -0.42, uEnd = 0.42, v0 = -0.26, v1 = 0.26;
      groundShadow(items, uStart, v0, uEnd, v1, -0.45, 0.45, 0.07);
      const seg = (uEnd - uStart) / 3;
      for (let i = 0; i < 3; i++) {
        const a = uStart + i * seg;
        const b = a + seg;
        const h = 22 + ((i + v) % 2) * 2.5;
        const wCol = walls[i];
        body(items, a + 0.004, v0, b - 0.004, v1, 0, h, wCol);
        facade(items, a + 0.004, v0, b - 0.004, v1, 4.5, h - 1, {
          r, floor: 7.5, bay: 0.13, winH: 3.4, ww: 0.06, litP: 0.28, trim: ENV.white,
          shutter: i === 1 ? p.shutter : null, skipRight: i < 2,
        });
        // front stoop steps, iron handrail, framed door with transom & door canopy
        const doorU = a + seg * 0.26;
        box(items, doorU - 0.02, v1, doorU + 0.10, v1 + 0.11, 0, 2.2, '#b9b2a5', 0.65);
        box(items, doorU - 0.01, v1 + 0.06, doorU + 0.09, v1 + 0.15, 0, 1.1, '#c8c2b5', 0.55);
        line(items, [doorU - 0.02, v1, 3.6], [doorU - 0.02, v1 + 0.14, 2.3], '#38414a', 0.7);
        face(items, [doorU - 0.006, v1 + 0.002, 2.2, doorU + 0.086, v1 + 0.002, 2.2, doorU + 0.086, v1 + 0.002, 8.0, doorU - 0.006, v1 + 0.002, 8.0], ENV.white);
        face(items, [doorU, v1 + 0.004, 2.2, doorU + 0.08, v1 + 0.004, 2.2, doorU + 0.08, v1 + 0.004, 7.5, doorU, v1 + 0.004, 7.5], ENV.door, '#2b1e15', 0.6);
        face(items, [doorU + 0.01, v1 + 0.005, 6.4, doorU + 0.07, v1 + 0.005, 6.4, doorU + 0.07, v1 + 0.005, 7.3, doorU + 0.01, v1 + 0.005, 7.3], ENV.litWarm);
        // cornice + pitched roof with courses & ridge cap
        band(items, a + 0.004, v0, b - 0.004, v1, h - 1.2, h, ENV.cream);
        const rCol = i === 1 ? shade(p.roof, 1.12) : p.roof;
        pitched(items, a + 0.005, v0, b - 0.005, v1, h, 8.5, 'u', rCol, wCol);
        // gabled roof dormer on front slope
        const dmU = (a + b) / 2;
        box(items, dmU - 0.05, 0.06, dmU + 0.05, 0.20, h + 1.8, h + 6.0, wCol, 0.65);
        face(items, [dmU - 0.032, 0.203, h + 2.5, dmU + 0.032, 0.203, h + 2.5, dmU + 0.032, 0.203, h + 5.1, dmU - 0.032, 0.203, h + 5.1], r() < 0.35 ? ENV.litWarm : ENV.glassDark, ENV.white, 0.5);
        pitched(items, dmU - 0.055, 0.05, dmU + 0.055, 0.21, h + 6.0, 2.6, 'v', rCol, wCol);
        // slender brick chimney with cap & pots on outer units
        if (i !== 1) {
          chimney(items, dmU, -0.15, h + 5.5, h + 11.4, '#965a46', 0.028);
        }
      }
    },
  },

  /** 4. Twin Duplexes (2x1): paired twin gable homes with shared courtyard, shutters & chimneys with pots. */
  duplex_homes: {
    fw: 2, fh: 1, tall: 84,
    build(items, v, r) {
      const p = PALETTES.duplex_homes[v];
      plot(items, -1.46, -0.46, 0.46, 0.46, ENV.garden, ENV.lawn);
      // shared central paved courtyard & walkways
      face(items, [-0.72, -0.34, 0.15, -0.28, -0.34, 0.15, -0.28, 0.44, 0.15, -0.72, 0.44, 0.15], ENV.path, shade(ENV.path, 0.72), 0.7);
      line(items, [-0.70, 0.18, 0.18], [-0.30, 0.18, 0.18], ENV.pavingJoint, 0.6);
      // low front courtyard hedges
      box(items, -1.40, 0.38, -0.82, 0.44, 0, 2.8, ENV.hedge, 0.65);
      box(items, -0.18, 0.38, 0.40, 0.44, 0, 2.8, ENV.hedge, 0.65);
      // central garden planter & tree in shared courtyard
      box(items, -0.58, -0.14, -0.42, 0.02, 0.2, 2.0, p.accent, 0.65);
      tree(items, -0.50, -0.06, 2.0, 0.78, '#4a8535');
      // two paired twin gable homes: left (-1.38..-0.74), right (-0.26..0.38)
      const units = [
        { u0: -1.38, u1: -0.74, wall: p.wallA },
        { u0: -0.26, u1: 0.38, wall: p.wallB },
      ];
      for (const [idx, u] of units.entries()) {
        const H = 20;
        groundShadow(items, u.u0, -0.32, u.u1, 0.26, -1.45, 0.45, 0.07);
        body(items, u.u0, -0.32, u.u1, 0.26, 0, H, u.wall);
        facade(items, u.u0, -0.32, u.u1, 0.26, 2.5, H - 1, {
          r, floor: 8.2, bay: 0.19, winH: 3.6, ww: 0.08, litP: 0.30, trim: ENV.white, shutter: p.shutter,
        });
        band(items, u.u0, -0.32, u.u1, 0.26, 9.8, 11.2, p.accent);
        // front entry porch with posts & framed door
        const pu = idx === 0 ? u.u1 - 0.24 : u.u0 + 0.08;
        box(items, pu, 0.26, pu + 0.16, 0.37, 0, 1.4, ENV.path, 0.65);
        face(items, [pu + 0.025, 0.262, 1.4, pu + 0.135, 0.262, 1.4, pu + 0.135, 0.262, 7.2, pu + 0.025, 0.262, 7.2], ENV.white);
        face(items, [pu + 0.032, 0.264, 1.4, pu + 0.128, 0.264, 1.4, pu + 0.128, 0.264, 6.9, pu + 0.032, 0.264, 6.9], ENV.door);
        line(items, [pu, 0.36, 1.4], [pu, 0.36, 6.6], ENV.white, 0.8);
        line(items, [pu + 0.16, 0.36, 1.4], [pu + 0.16, 0.36, 6.6], ENV.white, 0.8);
        face(items, [pu - 0.02, 0.26, 7.6, pu + 0.18, 0.26, 7.6, pu + 0.18, 0.38, 6.6, pu - 0.02, 0.38, 6.6], shade(p.roof, 0.92), shade(p.roof, 0.45), 0.7);
        // gable roof with courses, ridge trim & attic oculus
        pitched(items, u.u0, -0.32, u.u1, 0.26, H, 10.5, 'v', p.roof, u.wall);
        const [ox, oy] = P((u.u0 + u.u1) / 2, 0.264, H + 4.8);
        items.push({ d: circleD(ox, oy, 1.7), fill: ENV.glassDark, stroke: ENV.white, w: 0.7 });
        // twin brick chimneys with stone caps & chimney pots
        const cu = idx === 0 ? u.u0 + 0.14 : u.u1 - 0.14;
        chimney(items, cu, -0.14, H + 4, H + 12.8, '#8f5542', 0.04);
      }
    },
  },

  /** 5. Mid-Rise Apartments (2x1): 4-story brick/stucco block with balconies, water tower, HVAC & solar panels. */
  midrise_apts: {
    fw: 2, fh: 1, tall: 112,
    build(items, v, r) {
      const p = PALETTES.midrise_apts[v];
      plot(items, -1.46, -0.46, 0.46, 0.46, ENV.paving, '#c2bcb2');
      const u0 = -1.36, u1 = 0.36, v0 = -0.32, v1 = 0.28, H = 44;
      groundShadow(items, u0, v0, u1, v1, -1.45, 0.45, 0.08);
      body(items, u0, v0, u1, v1, 0, H, p.wall);
      // ground-floor darker brick base band + stone belt course
      band(items, u0, v0, u1, v1, 0, 9.5, p.brick);
      band(items, u0, v0, u1, v1, 9.5, 10.5, ENV.stoneLight);
      // 4 stories of detailed windows with sills & stringcourses
      facade(items, u0, v0, u1, v1, 10.5, H - 1.5, {
        r, floor: 8.2, bay: 0.17, winH: 3.8, ww: 0.08, litP: 0.26, ledge: shade(p.wall, 0.92),
      });
      // protruding balconies with crisp railings & top handrails across floors 2-4
      for (let fl = 0; fl < 3; fl++) {
        const bz = 11.2 + fl * 8.2;
        for (const bu of [-1.18, -0.68, -0.18, 0.10]) {
          const bw = bu > 0 ? 0.20 : 0.34;
          box(items, bu, v1, bu + bw, v1 + 0.085, bz, bz + 1.0, shade(p.wall, 0.96), 0.6);
          face(items, [bu, v1 + 0.085, bz + 1.0, bu + bw, v1 + 0.085, bz + 1.0, bu + bw, v1 + 0.085, bz + 3.4, bu, v1 + 0.085, bz + 3.4], shade(p.accent, 0.85), shade(p.accent, 0.48), 0.65);
          line(items, [bu, v1 + 0.087, bz + 3.5], [bu + bw, v1 + 0.087, bz + 3.5], ENV.stoneLight, 0.7);
        }
      }
      // entrance canopy & glazed lobby doors with mullion
      box(items, -0.64, v1, -0.36, v1 + 0.14, 7.6, 8.8, p.accent, 0.75);
      face(items, [-0.58, v1 + 0.005, 0.4, -0.42, v1 + 0.005, 0.4, -0.42, v1 + 0.005, 7.4, -0.58, v1 + 0.005, 7.4], ENV.litShop, shade(p.brick, 0.5), 0.7);
      line(items, [-0.50, v1 + 0.007, 0.4], [-0.50, v1 + 0.007, 7.4], '#5c4632', 0.75);
      // cornice band + parapet roof deck with coping stones
      band(items, u0, v0, u1, v1, H - 2.0, H, p.accent);
      roofDeck(items, u0, v0, u1, v1, H, p.wall, p.roof, 2.8);
      // stairwell penthouse with door + banded water tank + HVAC chiller + solar array
      box(items, -1.16, -0.18, -0.82, 0.08, H + 0.2, H + 8.5, shade(p.wall, 0.92), 0.8);
      face(items, [-1.04, 0.084, H + 0.4, -0.94, 0.084, H + 0.4, -0.94, 0.084, H + 5.6, -1.04, 0.084, H + 5.6], ENV.unitDark);
      waterTank(items, -0.35, -0.06, H + 0.2);
      hvacUnit(items, 0.08, -0.04, H + 0.2, 0.22, 0.18, 4.8);
      solarArray(items, -0.78, -0.22, -0.50, 0.14, H + 0.2, 2);
      // recessed glazed skylight well on odd variants
      if (v % 2 === 1) {
        box(items, -0.22, 0.08, 0.18, 0.28, H + 0.1, H + 1.9, '#cbd5e1', 0.55);
        face(items, [-0.19, 0.10, H + 1.95, 0.15, 0.10, H + 1.95, 0.15, 0.26, H + 1.95, -0.19, 0.26, H + 1.95], '#7db5d8', '#334155', 0.55);
        line(items, [-0.02, 0.10, H + 1.98], [-0.02, 0.26, H + 1.98], '#e2e8f0', 0.5);
        line(items, [-0.19, 0.18, H + 1.98], [0.15, 0.18, H + 1.98], '#e2e8f0', 0.5);
      }
    },
  },

  /** 6. Courtyard Apartments (2x2): perimeter European block with green inner garden court, dormers & chimneys. */
  courtyard_apts: {
    fw: 2, fh: 2, tall: 118,
    build(items, v, r) {
      const p = PALETTES.courtyard_apts[v];
      plot(items, -1.46, -1.46, 0.46, 0.46, ENV.paving, '#c2bbb0');
      const H = 36;
      groundShadow(items, -1.38, -1.38, 0.38, 0.38, -1.45, 0.45, 0.07);
      // 1) Back wing (u: -1.38..0.38, v: -1.38..-0.92)
      body(items, -1.38, -1.38, 0.38, -0.92, 0, H, p.wall);
      facade(items, -1.38, -1.38, 0.38, -0.92, 3, H - 1, {
        r, floor: 7.8, bay: 0.18, winH: 3.4, ww: 0.075, litP: 0.24, trim: ENV.white,
      });
      pitched(items, -1.38, -1.38, 0.38, -0.92, H, 7.5, 'u', p.roof, p.wall);
      chimney(items, -0.82, -1.20, H + 4, H + 9.5, '#9d5b48', 0.036);
      // 2) Left wing (u: -1.38..-0.92, v: -0.92..0.38)
      body(items, -1.38, -0.92, -0.92, 0.38, 0, H, p.wing);
      facade(items, -1.38, -0.92, -0.92, 0.38, 3, H - 1, {
        r, floor: 7.8, bay: 0.18, winH: 3.4, ww: 0.075, litP: 0.22, trim: ENV.white,
      });
      pitched(items, -1.38, -0.92, -0.92, 0.38, H, 7.5, 'v', p.roof, p.wing);
      // 3) Inner green garden courtyard (u: -0.92..-0.06, v: -0.92..-0.06)
      face(items, [-0.92, -0.92, 0.2, -0.06, -0.92, 0.2, -0.06, -0.06, 0.2, -0.92, -0.06, 0.2], ENV.garden, shade(ENV.garden, 0.72), 0.7);
      face(items, [-0.55, -0.90, 0.28, -0.43, -0.90, 0.28, -0.43, -0.08, 0.28, -0.55, -0.08, 0.28], ENV.path);
      face(items, [-0.90, -0.55, 0.28, -0.08, -0.55, 0.28, -0.08, -0.43, 0.28, -0.90, -0.43, 0.28], ENV.path);
      items.push({ d: uvEllipseD(-0.49, -0.49, 0.5, 0.13, 0.13, 14), fill: ENV.cream, stroke: '#8f887a', w: 0.7 });
      items.push({ d: uvEllipseD(-0.49, -0.49, 0.8, 0.09, 0.09, 14), fill: ENV.pool });
      tree(items, -0.74, -0.72, 0.2, 0.72, '#3f7d32');
      tree(items, -0.24, -0.70, 0.2, 0.68, '#4e8a3a');
      tree(items, -0.72, -0.24, 0.2, 0.65, '#468236');
      // 4) Right wing (u: -0.06..0.38, v: -0.92..0.38)
      body(items, -0.06, -0.92, 0.38, 0.38, 0, H, p.wall);
      facade(items, -0.06, -0.92, 0.38, 0.38, 3, H - 1, {
        r, floor: 7.8, bay: 0.18, winH: 3.4, ww: 0.075, litP: 0.26, trim: ENV.white,
      });
      pitched(items, -0.06, -0.92, 0.38, 0.38, H, 7.5, 'v', p.roof, p.wall);
      chimney(items, 0.16, -0.52, H + 4, H + 9.5, '#9d5b48', 0.036);
      // 5) Lower front gatehouse bridge wing (u: -0.92..-0.06, v: -0.06..0.38)
      const hFront = 22;
      body(items, -0.92, -0.06, -0.06, 0.38, 0, hFront, p.wing);
      facade(items, -0.92, -0.06, -0.06, 0.38, 9.5, hFront - 1, {
        r, floor: 7.2, bay: 0.18, winH: 3.2, ww: 0.075, litP: 0.25, trim: ENV.white, skipRight: true,
      });
      // framed courtyard gateway with stone surround & iron gate bars
      face(items, [-0.64, 0.381, 0.2, -0.34, 0.381, 0.2, -0.34, 0.381, 9.4, -0.64, 0.381, 9.4], ENV.stoneLight);
      face(items, [-0.62, 0.383, 0.2, -0.36, 0.383, 0.2, -0.36, 0.383, 8.8, -0.62, 0.383, 8.8], '#2d3640', '#1d2329', 0.75);
      for (const gu of [-0.56, -0.49, -0.42]) line(items, [gu, 0.385, 0.4], [gu, 0.385, 8.6], '#6b7280', 0.55);
      band(items, -0.92, -0.06, -0.06, 0.38, hFront - 1.5, hFront, p.accent);
      roofDeck(items, -0.92, -0.06, -0.06, 0.38, hFront, p.wing, p.roof, 1.8);
      // front gatehouse rooftop pergola + planter strip
      const pZ = hFront + 0.25;
      box(items, -0.84, 0.20, -0.14, 0.31, pZ, pZ + 1.3, '#8c7a68', 0.5);
      box(items, -0.82, 0.21, -0.16, 0.30, pZ + 1.3, pZ + 2.5, '#4d823b', 0.45);
      for (const [pu, pv] of [[-0.78, 0.01], [-0.22, 0.01], [-0.22, 0.18], [-0.78, 0.18]]) {
        line(items, [pu, pv, pZ], [pu, pv, pZ + 4.0], '#7c5338', 0.85);
      }
      for (let s = 0; s <= 3; s++) {
        const su = -0.78 + 0.56 * (s / 3);
        line(items, [su, 0.01, pZ + 4.0], [su, 0.18, pZ + 4.0], '#9a6b49', 0.75);
      }
      line(items, [-0.78, 0.01, pZ + 4.0], [-0.22, 0.01, pZ + 4.0], '#7c5338', 0.75);
      line(items, [-0.78, 0.18, pZ + 4.0], [-0.22, 0.18, pZ + 4.0], '#7c5338', 0.75);
    },
  },

  /** 7. Residential Tower (2x2): tall residential tower with recessed balcony bands, solar penthouse & spire. */
  highrise_res: {
    fw: 2, fh: 2, tall: 158,
    build(items, v, r) {
      const p = PALETTES.highrise_res[v];
      plot(items, -1.46, -1.46, 0.46, 0.46, ENV.plaza, '#d0cabf');
      // landscaped green podium corners & low hedge
      face(items, [-1.36, 0.04, 0.15, -0.88, 0.04, 0.15, -0.88, 0.38, 0.15, -1.36, 0.38, 0.15], ENV.garden);
      box(items, -1.36, 0.32, -0.90, 0.38, 0.15, 2.4, ENV.hedge, 0.6);
      tree(items, -1.22, 0.24, 0.15, 0.72, '#4a8535');
      // directional ground contact shadow
      groundShadow(items, -1.26, -1.26, 0.26, 0.26, -1.45, 0.45, 0.09);
      // 2-story podium base
      const pH = 14;
      body(items, -1.26, -1.26, 0.26, 0.26, 0, pH, shade(p.wall, 0.92));
      band(items, -1.26, -1.26, 0.26, 0.26, 1.5, 9.5, ENV.glassDark);
      for (const mu of [-0.96, -0.66, -0.36, -0.06]) line(items, [mu, 0.268, 1.5], [mu, 0.268, 9.5], ENV.stoneLight, 0.65);
      roofDeck(items, -1.26, -1.26, 0.26, 0.26, pH, p.wall, p.roof, 1.6);
      // main 8-story residential tower shaft
      const u0 = -1.04, u1 = 0.08, v0 = -1.04, v1 = 0.08, tH = 98;
      body(items, u0, v0, u1, v1, pH, tH, p.wall, false);
      // continuous recessed balcony bands + dark glazing + handrail caps
      for (let z = pH + 4; z < tH - 6; z += 10.5) {
        band(items, u0, v0, u1, v1, z, z + 5.8, '#28394a');
        band(items, u0 - 0.016, v0 - 0.016, u1 + 0.016, v1 + 0.016, z - 1.2, z + 0.4, p.balc);
        band(items, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, z + 0.4, z + 2.8, p.accent);
        line(items, [u0 - 0.014, v1 + 0.018, z + 2.9], [u1 + 0.018, v1 + 0.018, z + 2.9], '#d6e4f0', 0.6);
      }
      // lit apartment windows overlaid inside bands
      facade(items, u0, v0, u1, v1, pH + 5, tH - 5, {
        r, floor: 10.5, bay: 0.18, winH: 3.4, ww: 0.085, litP: 0.30, glassL: '#243545', glassR: '#31465a', curtain: true,
      });
      // vertical architectural accent fins on both faces
      for (const fu of [u0 + 0.34, u0 + 0.76]) {
        face(items, [fu, v1 + 0.015, pH, fu + 0.035, v1 + 0.015, pH, fu + 0.035, v1 + 0.015, tH, fu, v1 + 0.015, tH], shade(p.wall, 0.96), shade(p.wall, 0.55), 0.6);
      }
      for (const fv of [v0 + 0.34, v0 + 0.76]) {
        face(items, [u1 + 0.015, fv, pH, u1 + 0.015, fv + 0.035, pH, u1 + 0.015, fv + 0.035, tH, u1 + 0.015, fv, tH], shade(p.wall, 1.04), shade(p.wall, 0.6), 0.6);
      }
      roofDeck(items, u0, v0, u1, v1, tH, p.wall, p.roof, 2.4);
      // glazed rooftop penthouse + solar panels + HVAC + spire
      box(items, u0 + 0.18, v0 + 0.18, u1 - 0.18, v1 - 0.18, tH + 0.2, tH + 14, ENV.glassBlue, 0.85);
      band(items, u0 + 0.18, v0 + 0.18, u1 - 0.18, v1 - 0.18, tH + 12.2, tH + 14.4, p.wall);
      solarArray(items, u0 + 0.24, v0 + 0.24, u0 + 0.76, v0 + 0.56, tH + 14.4, 2);
      hvacUnit(items, -0.32, -0.32, tH + 14.4, 0.20, 0.18, 4.2);
      spire(items, -0.26, -0.74, tH + 14.2, tH + 30, ENV.metal, ENV.beacon);
      // front lobby canopy & glazed entry
      face(items, [-0.62, 0.266, 0.4, -0.32, 0.266, 0.4, -0.32, 0.266, 7.5, -0.62, 0.266, 7.5], ENV.litShop, '#3d4c5c', 0.65);
      box(items, -0.68, 0.26, -0.26, 0.42, 7.5, 9.0, p.accent, 0.75);
    },
  },

  /** 8. Terraced Condos / Penthouse Condo (2x2): luxury glass-and-sandstone tower with stepped rooftop terrace & blue pool. */
  penthouse_condo: {
    fw: 2, fh: 2, tall: 146,
    build(items, v, r) {
      const p = PALETTES.penthouse_condo[v];
      plot(items, -1.46, -1.46, 0.46, 0.46, ENV.plaza, '#d4cec2');
      groundShadow(items, -1.32, -1.32, 0.32, 0.32, -1.45, 0.45, 0.08);
      // Tier 1: broad sandstone-and-glass podium (floors 1-3)
      const h1 = 34;
      body(items, -1.32, -1.32, 0.32, 0.32, 0, h1, p.stone);
      facade(items, -1.32, -1.32, 0.32, 0.32, 4, h1 - 2, {
        r, floor: 9.0, bay: 0.20, winH: 4.8, ww: 0.12, litP: 0.28, glassL: shade(p.glass, 0.78), glassR: shade(p.glass, 1.02), ledge: shade(p.stone, 0.94),
      });
      band(items, -1.32, -1.32, 0.32, 0.32, h1 - 2.2, h1, p.accent);
      roofDeck(items, -1.32, -1.32, 0.32, 0.32, h1, p.stone, '#cbc3b4', 2.0);
      // Tier 2: stepped-back luxury mid-tower (back-left quadrant, leaving wide front terrace for the blue pool)
      const h2 = 68;
      body(items, -1.24, -1.24, 0.10, -0.18, h1, h2, p.stone, false);
      facade(items, -1.24, -1.24, 0.10, -0.18, h1 + 3, h2 - 2, {
        r, floor: 8.6, bay: 0.18, winH: 4.8, ww: 0.11, litP: 0.32, glassL: shade(p.glass, 0.80), glassR: shade(p.glass, 1.04), ledge: shade(p.stone, 0.94),
      });
      roofDeck(items, -1.24, -1.24, 0.10, -0.18, h2, p.stone, '#c4bdb0', 2.0);
      // Tier 3: crown glass penthouse suite + rooftop solar panels
      const h3 = 96;
      body(items, -1.14, -1.14, -0.14, -0.34, h2, h3, p.glass, false);
      facade(items, -1.14, -1.14, -0.14, -0.34, h2 + 3, h3 - 2, {
        r, floor: 8.5, bay: 0.17, winH: 5.2, ww: 0.11, litP: 0.36, glassL: shade(p.glass, 0.70), glassR: shade(p.glass, 0.96), litCol: ENV.litWarm, curtain: true,
      });
      band(items, -1.14, -1.14, -0.14, -0.34, h3 - 2.5, h3, p.stone);
      roofDeck(items, -1.14, -1.14, -0.14, -0.34, h3, p.stone, p.roof, 2.2);
      solarArray(items, -1.02, -1.02, -0.28, -0.50, h3 + 0.2, 2);
      // upper terrace greenery
      tree(items, -0.02, -0.32, h2 + 0.2, 0.52, '#4a8535');
      // Shimmering blue rooftop swimming pool on the Tier 1 sun terrace + sun umbrella
      roofPool(items, -0.96, -0.06, 0.16, 0.22, h1 + 0.15);
      umbrella(items, -1.10, 0.04, h1 + 0.15, 0.09, p.accent, ENV.white);
      tree(items, -1.18, 0.18, h1 + 0.2, 0.54, '#4e8a38');
      tree(items, 0.20, -0.06, h1 + 0.2, 0.50, '#5a9442');
      // entrance canopy & glazed lobby at street level
      face(items, [-0.58, 0.326, 0.4, -0.22, 0.326, 0.4, -0.22, 0.326, 7.5, -0.58, 0.326, 7.5], ENV.litShop, '#475569', 0.65);
      box(items, -0.64, 0.32, -0.16, 0.45, 7.5, 9.2, p.accent, 0.75);
      streetPlanter(items, -0.76, 0.40, 0.15, '#fbbf24');
      streetPlanter(items, -0.04, 0.40, 0.15, '#fbbf24');
      courtyardBench(items, -1.02, 0.38, 0.15);
      sidewalkBollard(items, -0.64, 0.44, 0.15);
      sidewalkBollard(items, -0.16, 0.44, 0.15);
    },
  },

  /** 9. Skyline Residences (3x2): ultra-tall tapering crystalline residential supertall with sky-garden notch & spire. */
  sky_residences: {
    fw: 3, fh: 2, tall: 214,
    build(items, v, r) {
      const p = PALETTES.sky_residences[v];
      plot(items, -2.46, -1.46, 0.46, 0.46, ENV.plaza, '#d5d0c6');
      roofPool(items, -2.18, 0.08, -1.20, 0.34, 0.1);
      tree(items, -2.30, 0.26, 0, 0.75, '#468034');
      tree(items, 0.28, 0.24, 0, 0.75, '#4c8838');
      streetPlanter(items, -1.78, 0.36, 0.15, '#f43f5e');
      streetPlanter(items, -0.34, 0.36, 0.15, '#38bdf8');
      courtyardBench(items, -1.00, 0.36, 0.15);
      sidewalkBollard(items, -0.78, 0.43, 0.15);
      sidewalkBollard(items, -0.56, 0.43, 0.15);
      groundShadow(items, -2.26, -1.28, 0.26, 0.04, -2.45, 0.45, 0.10);
      // wide 3-story podium
      const pH = 18;
      body(items, -2.26, -1.28, 0.26, 0.04, 0, pH, p.frame);
      facade(items, -2.26, -1.28, 0.26, 0.04, 2.5, pH - 2, {
        r, floor: 7.5, bay: 0.22, winH: 4.5, ww: 0.14, litP: 0.35, glassL: shade(p.glass, 0.72), glassR: shade(p.glass, 0.92), curtain: true,
      });
      roofDeck(items, -2.26, -1.28, 0.26, 0.04, pH, p.frame, p.roof, 1.8);
      // Lower crystalline shaft (pH .. 82)
      const hLow = 82;
      body(items, -1.78, -1.08, -0.22, -0.12, pH, hLow, p.glass, false);
      facade(items, -1.78, -1.08, -0.22, -0.12, pH + 3, hLow - 2, {
        r, floor: 7.5, bay: 0.16, winH: 4.6, ww: 0.10, litP: 0.26, glassL: shade(p.glass, 0.68), glassR: shade(p.glass, 0.88), litCol: ENV.litWarm, curtain: true,
      });
      // crisp vertical curtain-wall mullions
      for (const mu of [-1.42, -1.00, -0.58]) line(items, [mu, -0.114, pH], [mu, -0.114, hLow], shade(p.frame, 0.92), 0.75);
      band(items, -1.78, -1.08, -0.22, -0.12, pH + 30, pH + 32, p.accent);
      // Open Sky-Garden Notch (82 .. 98)
      roofDeck(items, -1.78, -1.08, -0.22, -0.12, hLow, p.frame, '#4c8538', 1.4);
      const hNotch = 98;
      body(items, -1.56, -0.96, -0.44, -0.34, hLow, hNotch, p.frame, false);
      band(items, -1.56, -0.96, -0.44, -0.34, hLow + 2, hNotch - 2, shade(p.glass, 0.75));
      tree(items, -1.64, -0.24, hLow + 0.2, 0.62, '#4a8e3a');
      tree(items, -1.00, -0.20, hLow + 0.2, 0.68, '#529940');
      tree(items, -0.36, -0.24, hLow + 0.2, 0.60, '#448534');
      // Upper tapering crystalline tower (98 .. 152)
      const hMid = 152;
      body(items, -1.66, -1.00, -0.34, -0.20, hNotch, hMid, p.glass, false);
      facade(items, -1.66, -1.00, -0.34, -0.20, hNotch + 3, hMid - 2, {
        r, floor: 7.5, bay: 0.16, winH: 4.6, ww: 0.10, litP: 0.30, glassL: shade(p.glass, 0.72), glassR: shade(p.glass, 0.94), litCol: ENV.litCool, curtain: true,
      });
      for (const mu of [-1.32, -1.00, -0.68]) line(items, [mu, -0.194, hNotch], [mu, -0.194, hMid], shade(p.frame, 0.96), 0.7);
      band(items, -1.66, -1.00, -0.34, -0.20, hMid - 3.5, hMid, p.accent);
      // Tapered crystalline crown (152 .. 176)
      const hCrown = 176;
      const b0 = [-1.66, -1.00], b1 = [-0.34, -0.20];
      const t0 = [-1.42, -0.82], t1 = [-0.58, -0.38];
      const ce = shade(p.glass, 0.48);
      face(items, [b0[0], b1[1], hMid, b1[0], b1[1], hMid, t1[0], t1[1], hCrown, t0[0], t1[1], hCrown], shade(p.glass, 0.80), ce, 0.9);
      face(items, [b1[0], b0[1], hMid, b1[0], b1[1], hMid, t1[0], t1[1], hCrown, t1[0], t0[1], hCrown], shade(p.glass, 1.02), ce, 0.9);
      face(items, [t0[0], t0[1], hCrown, t1[0], t0[1], hCrown, t1[0], t1[1], hCrown, t0[0], t1[1], hCrown], shade(p.accent, 1.15), ce, 0.85);
      // crown structural ribs
      line(items, [-1.00, b1[1], hMid], [-1.00, t1[1], hCrown], p.frame, 0.8);
      spire(items, -1.00, -0.60, hCrown, hCrown + 34, '#d0e6f5', p.accent);
    },
  },

  /** 10. Corner Shop (1x1): 2-story corner storefront with striped awnings, shutters & glowing display windows. */
  corner_shop: {
    fw: 1, fh: 1, tall: 74,
    build(items, v, r) {
      const p = PALETTES.corner_shop[v];
      plot(items, -0.46, -0.46, 0.46, 0.46, ENV.paving, '#c6c0b6');
      const u0 = -0.38, u1 = 0.34, v0 = -0.36, v1 = 0.32, H = 25;
      groundShadow(items, u0, v0, u1, v1, -0.45, 0.45, 0.07);
      body(items, u0, v0, u1, v1, 0, H, p.wall);
      // glowing ground-floor display windows wrapping both street sides with warm highlights
      face(items, [u0 + 0.06, v1 + 0.004, 1.6, u1 - 0.06, v1 + 0.004, 1.6, u1 - 0.06, v1 + 0.004, 9.2, u0 + 0.06, v1 + 0.004, 9.2], ENV.litShop, '#6b5336', 0.75);
      face(items, [u1 + 0.004, v0 + 0.08, 1.6, u1 + 0.004, v1 - 0.08, 1.6, u1 + 0.004, v1 - 0.08, 9.2, u1 + 0.004, v0 + 0.08, 9.2], shade(ENV.litShop, 0.94), '#6b5336', 0.75);
      // window mullions + framed corner door with transom
      for (const mu of [-0.14, 0.08]) line(items, [mu, v1 + 0.006, 1.6], [mu, v1 + 0.006, 9.2], '#5c4630', 0.8);
      line(items, [u1 + 0.006, -0.02, 1.6], [u1 + 0.006, -0.02, 9.2], '#5c4630', 0.8);
      face(items, [-0.12, v1 + 0.007, 0.4, 0.04, v1 + 0.007, 0.4, 0.04, v1 + 0.007, 8.2, -0.12, v1 + 0.007, 8.2], ENV.door, '#33251b', 0.7);
      face(items, [-0.10, v1 + 0.009, 6.2, 0.02, v1 + 0.009, 6.2, 0.02, v1 + 0.009, 7.6, -0.10, v1 + 0.009, 7.6], ENV.litCore);
      // colorful shop signage fascia band
      band(items, u0, v0, u1, v1, 9.4, 12.6, p.accent);
      // wrap-around striped awnings on both front faces
      awning(items, u0 + 0.02, u1 - 0.02, v1, 9.8, 0.13, 2.8, 6, p.accent, p.stripeB, 'left');
      awning(items, v0 + 0.04, v1 - 0.02, u1, 9.8, 0.13, 2.8, 6, p.accent, p.stripeB, 'right');
      // upper-floor apartment windows with shutters & stone sills
      facade(items, u0, v0, u1, v1, 13.5, H - 1.5, {
        r, floor: 9.0, bay: 0.20, winH: 4.2, ww: 0.085, litP: 0.34, trim: ENV.white, shutter: p.shutter, startOffset: 2.2,
      });
      // decorative cornice & flat parapet roof with coping stones
      band(items, u0, v0, u1, v1, H - 1.8, H, ENV.cream);
      roofDeck(items, u0, v0, u1, v1, H, p.wall, p.roof, 2.6);
      hvacUnit(items, -0.12, -0.10, H + 0.2, 0.18, 0.16, 4.0);
    },
  },

  /** 11. Artisan Bakery & Café (1x1): warm cream-and-terracotta café with striped awning, shutters, umbrellas & oven chimney. */
  bakery_cafe: {
    fw: 1, fh: 1, tall: 74,
    build(items, v, r) {
      const p = PALETTES.bakery_cafe[v];
      plot(items, -0.46, -0.46, 0.46, 0.46, '#c7baa5', '#d4c9b6');
      // subtle cobblestone paving lines on café terrace
      line(items, [-0.40, 0.22, 0.13], [0.38, 0.22, 0.13], '#b5a894', 0.55);
      line(items, [-0.04, 0.10, 0.13], [-0.04, 0.42, 0.13], '#b5a894', 0.55);
      const u0 = -0.38, u1 = 0.26, v0 = -0.38, v1 = 0.10, H = 20;
      groundShadow(items, u0, v0, u1, v1, -0.45, 0.45, 0.07);
      body(items, u0, v0, u1, v1, 0, H, p.wall);
      // warm glowing bakery display window with mullions & timber café door
      face(items, [-0.32, v1 + 0.004, 1.8, 0.02, v1 + 0.004, 1.8, 0.02, v1 + 0.004, 8.2, -0.32, v1 + 0.004, 8.2], ENV.litShop, '#754c29', 0.75);
      line(items, [-0.15, v1 + 0.006, 1.8], [-0.15, v1 + 0.006, 8.2], '#754c29', 0.7);
      face(items, [0.06, v1 + 0.004, 0.4, 0.20, v1 + 0.004, 0.4, 0.20, v1 + 0.004, 8.0, 0.06, v1 + 0.004, 8.0], ENV.wood, '#4a321e', 0.7);
      face(items, [0.085, v1 + 0.006, 4.6, 0.175, v1 + 0.006, 4.6, 0.175, v1 + 0.006, 7.2, 0.085, v1 + 0.006, 7.2], ENV.litCore);
      // bakery sign band + striped café awning
      band(items, u0, v0, u1, v1, 8.4, 11.0, p.accent);
      awning(items, u0 + 0.02, u1 - 0.02, v1, 8.8, 0.15, 2.6, 6, p.accent, p.stripeB, 'left');
      // upper-floor windows with shutters
      facade(items, u0, v0, u1, v1, 11.5, H - 1, {
        r, floor: 7.0, bay: 0.20, winH: 3.6, ww: 0.08, litP: 0.38, trim: ENV.white, shutter: p.shutter, startOffset: 2.0,
      });
      // warm terracotta pitched roof + brick oven chimney with stone cap & pots
      pitched(items, u0, v0, u1, v1, H, 9.5, 'u', p.roof, p.wall);
      chimney(items, -0.19, -0.21, H + 4.5, H + 15.0, '#a8553a', 0.048);
      // outdoor café umbrellas on the front terrace
      umbrella(items, -0.22, 0.30, 0.1, 0.13, p.accent, p.stripeB);
      umbrella(items, 0.14, 0.32, 0.1, 0.13, p.accent, p.stripeB);
      // corner potted shrub
      tree(items, 0.36, -0.10, 0.1, 0.48, '#548c3a');
    },
  },

  /** 12. Retail Strip / Plaza (2x1): modern shopping parade with colorful fascia bands, glass storefronts, solar roof & parking. */
  retail_strip: {
    fw: 2, fh: 1, tall: 74,
    build(items, v, r) {
      const p = PALETTES.retail_strip[v];
      plot(items, -1.46, -0.46, 0.46, 0.46, ENV.asphalt);
      // raised concrete sidewalk in front of shops
      face(items, [-1.42, -0.38, 0.2, 0.42, -0.38, 0.2, 0.42, 0.14, 0.2, -1.42, 0.14, 0.2], ENV.paving, shade(ENV.paving, 0.72), 0.7);
      // white parking stall lines on front asphalt apron
      for (let su = -1.32; su <= 0.36; su += 0.28) {
        line(items, [su, 0.17, 0.15], [su, 0.42, 0.15], '#e2e6eb', 0.8);
      }
      // 3 distinct shop units forming a modern retail parade
      const H = 16;
      const uStart = -1.38, uEnd = 0.38, v0 = -0.36, v1 = 0.04;
      groundShadow(items, uStart, v0, uEnd, v1, -1.45, 0.45, 0.07);
      body(items, uStart, v0, uEnd, v1, 0.2, H, p.wall);
      const seg = (uEnd - uStart) / 3;
      for (let i = 0; i < 3; i++) {
        const a = uStart + i * seg;
        const b = a + seg;
        const bCol = p.bands[i];
        const isLit = r() < 0.65;
        face(items, [a + 0.05, v1 + 0.004, 1.0, b - 0.05, v1 + 0.004, 1.0, b - 0.05, v1 + 0.004, 9.2, a + 0.05, v1 + 0.004, 9.2], isLit ? ENV.litShop : ENV.glassSky, '#4c5a66', 0.7);
        // subtle storefront reflection highlight
        if (!isLit) {
          face(items, [a + 0.09, v1 + 0.005, 6.2, b - 0.09, v1 + 0.005, 6.2, b - 0.09, v1 + 0.005, 8.6, a + 0.09, v1 + 0.005, 8.6], '#b8e3f5');
        }
        const mid = (a + b) / 2;
        line(items, [mid, v1 + 0.006, 1.0], [mid, v1 + 0.006, 9.2], '#475569', 0.8);
        // shop entry door
        face(items, [mid - 0.05, v1 + 0.007, 0.4, mid + 0.05, v1 + 0.007, 0.4, mid + 0.05, v1 + 0.007, 7.6, mid - 0.05, v1 + 0.007, 7.6], '#324252', '#1e293b', 0.6);
        // colorful fascia signage band per shop
        face(items, [a + 0.01, v1 + 0.008, 10.6, b - 0.01, v1 + 0.008, 10.6, b - 0.01, v1 + 0.008, 15.2, a + 0.01, v1 + 0.008, 15.2], bCol, shade(bCol, 0.5), 0.75);
        face(items, [a + 0.10, v1 + 0.012, 12.2, b - 0.10, v1 + 0.012, 12.2, b - 0.10, v1 + 0.012, 13.8, a + 0.10, v1 + 0.012, 13.8], ENV.white);
      }
      // overhanging walkway canopy across entire strip
      box(items, uStart - 0.02, v1, uEnd + 0.02, v1 + 0.11, 9.4, 10.6, '#64748b', 0.7);
      // flat roof with coping stones, HVAC units & solar panel array
      roofDeck(items, uStart, v0, uEnd, v1, H, p.wall, p.roof, 1.8);
      hvacUnit(items, -1.04, -0.16, H + 0.2, 0.20, 0.16, 3.8);
      solarArray(items, -0.76, -0.26, -0.26, -0.06, H + 0.2, 2);
      hvacUnit(items, 0.08, -0.16, H + 0.2, 0.20, 0.16, 3.8);
      // parked cars in apron stalls
      const carCols = ['#dc2626', '#2563eb', '#f8fafc', '#eab308', '#334155'];
      for (let i = 0; i < 4; i++) {
        if ((i + v) % 4 === 2) continue;
        parkedCar(items, -1.18 + i * 0.42, 0.30, 0.1, 'v', carCols[(i + v) % carCols.length]);
      }
    },
  },

  /** 13. Office Complex (2x2): blue-glass & concrete mid-rise corporate office with lobby canopy, chillers & solar roof. */
  office_block: {
    fw: 2, fh: 2, tall: 146,
    build(items, v, r) {
      const p = PALETTES.office_block[v];
      plot(items, -1.46, -1.46, 0.46, 0.46, ENV.plaza, '#d2cdc4');
      const u0 = -1.24, u1 = 0.24, v0 = -1.24, v1 = 0.24, lobH = 14, H = 86;
      groundShadow(items, u0, v0, u1, v1, -1.45, 0.45, 0.09);
      body(items, u0, v0, u1, v1, 0, lobH, shade(p.glass, 0.72), false);
      // glowing reception entrance behind lobby columns
      face(items, [-0.70, v1 + 0.004, 0.4, -0.30, v1 + 0.004, 0.4, -0.30, v1 + 0.004, 9.2, -0.70, v1 + 0.004, 9.2], ENV.litShop, '#3b4c5e', 0.65);
      for (const cu of [-1.24, -0.76, -0.28, 0.20]) {
        box(items, cu, v1 - 0.04, cu + 0.06, v1 + 0.04, 0, lobH, p.wall, 0.65);
      }
      // main 7-story blue-glass & concrete office block
      body(items, u0, v0, u1, v1, lobH, H, p.glass, false);
      facade(items, u0, v0, u1, v1, lobH + 2, H - 2, {
        r, floor: 9.8, bay: 0.17, winH: 6.2, ww: 0.115, litP: 0.24,
        glassL: shade(p.glass, 0.74), glassR: shade(p.glass, 1.02), litCol: ENV.litCool, curtain: true,
      });
      for (let z = lobH; z <= H; z += 9.8) {
        band(items, u0, v0, u1, v1, z, z + 2.2, p.wall);
      }
      // crisp concrete corner piers
      box(items, u1 - 0.09, v1 - 0.09, u1 + 0.02, v1 + 0.02, 0, H, p.wall, 0.75);
      // cantilevered glass-and-steel lobby entrance canopy
      box(items, -0.76, v1, -0.24, v1 + 0.20, 9.2, 10.8, p.accent, 0.8);
      // parapet roof deck with coping + elevator overrun + solar array + twin rooftop chillers
      roofDeck(items, u0, v0, u1, v1, H, p.wall, p.roof, 2.8);
      box(items, -0.82, -0.84, -0.22, -0.34, H + 0.2, H + 11.5, shade(p.wall, 0.92), 0.8);
      line(items, [-0.74, -0.335, H + 4.5], [-0.30, -0.335, H + 4.5], ENV.unitDark, 0.7);
      line(items, [-0.74, -0.335, H + 7.5], [-0.30, -0.335, H + 7.5], ENV.unitDark, 0.7);
      solarArray(items, -0.76, -0.78, -0.28, -0.40, H + 11.6, 2);
      hvacUnit(items, -0.96, -0.06, H + 0.2, 0.26, 0.20, 5.2);
      hvacUnit(items, -0.04, -0.92, H + 0.2, 0.22, 0.24, 5.2);
      tree(items, -1.34, 0.32, 0, 0.66, '#488234');
      tree(items, 0.34, 0.32, 0, 0.66, '#4f8c3a');
    },
  },

  /** 14. Shopping Mall (3x2): wide commercial complex with curved glass skylight atrium dome, entrance plaza & banners. */
  shopping_mall: {
    fw: 3, fh: 2, tall: 112,
    build(items, v, r) {
      const p = PALETTES.shopping_mall[v];
      plot(items, -2.46, -1.46, 0.46, 0.46, ENV.plaza, '#d5d0c5');
      face(items, [-1.52, 0.02, 0.15, -0.48, 0.02, 0.15, -0.48, 0.44, 0.15, -1.52, 0.44, 0.15], '#dbd5c8', '#a8a092', 0.7);
      items.push({ d: uvEllipseD(-1.00, 0.26, 0.3, 0.16, 0.11, 14), fill: ENV.pool, stroke: '#7a8a94', w: 0.7 });
      line(items, [-1.06, 0.26, 0.35], [-0.94, 0.26, 0.35], ENV.poolLight, 0.9);
      const H = 28;
      groundShadow(items, -2.36, -1.34, 0.36, 0.04, -2.45, 0.45, 0.09);
      body(items, -2.36, -1.34, 0.36, 0.04, 0, H, p.wall);
      facade(items, -2.36, -1.34, 0.36, 0.04, 3, H - 4, {
        r, floor: 10.5, bay: 0.26, winH: 5.5, ww: 0.16, litP: 0.38,
        glassL: shade(p.dome, 0.76), glassR: shade(p.dome, 0.96), litCol: ENV.litShop, curtain: true,
      });
      band(items, -2.36, -1.34, 0.36, 0.04, H - 4.2, H, p.accent);
      // grand glazed entrance portico with mullions projecting toward front plaza
      box(items, -1.44, 0.04, -0.56, 0.20, 0, 20, shade(p.wall, 0.96), 0.85);
      face(items, [-1.36, 0.204, 0.6, -0.64, 0.204, 0.6, -0.64, 0.204, 15.5, -1.36, 0.204, 15.5], ENV.litShop, '#475569', 0.75);
      for (const mu of [-1.18, -1.00, -0.82]) line(items, [mu, 0.207, 0.6], [mu, 0.207, 15.5], '#475569', 0.7);
      band(items, -1.44, 0.04, -0.56, 0.20, 16.5, 20.2, p.accent);
      // colorful vertical mall banners flanking the entrance
      for (const [idx, bu] of [-2.05, -1.68, -0.32, 0.05].entries()) {
        const bCol = idx % 2 === 0 ? p.accent : p.bannerB;
        face(items, [bu, 0.06, 8, bu + 0.14, 0.06, 8, bu + 0.14, 0.06, 21, bu, 0.06, 21], bCol, shade(bCol, 0.52), 0.7);
      }
      // flat roof deck with coping + HVAC + solar arrays + curved glass skylight atrium dome
      roofDeck(items, -2.36, -1.34, 0.36, 0.04, H, p.wall, p.roof, 2.4);
      hvacUnit(items, -2.06, -0.96, H + 0.2, 0.26, 0.22, 4.5);
      hvacUnit(items, 0.06, -0.96, H + 0.2, 0.26, 0.22, 4.5);
      solarArray(items, -2.22, -0.56, -1.86, -0.14, H + 0.2, 2);
      solarArray(items, -0.14, -0.56, 0.22, -0.14, H + 0.2, 2);
      glassAtriumDome(items, -1.78, -1.06, -0.22, -0.22, H + 0.4, 17, p.dome, '#475569');
      tree(items, -2.28, 0.28, 0, 0.72, '#4a8535');
      tree(items, 0.28, 0.28, 0, 0.72, '#4a8535');
    },
  },

  /** 15. Metro Skyscraper / Mega Tower (3x3): stepped glass-and-steel landmark skyscraper with illuminated crown & twin spires. */
  mega_tower: {
    fw: 3, fh: 3, tall: 242,
    build(items, v, r) {
      const p = PALETTES.mega_tower[v];
      plot(items, -2.46, -2.46, 0.46, 0.46, ENV.plaza, '#d5d0c7');
      roofPool(items, -1.42, 0.02, -0.58, 0.34, 0.1);
      tree(items, -2.26, 0.24, 0, 0.76, '#488234');
      tree(items, 0.24, 0.24, 0, 0.76, '#488234');
      tree(items, 0.24, -2.26, 0, 0.72, '#488234');
      groundShadow(items, -2.14, -2.14, 0.14, 0.14, -2.45, 0.45, 0.11);
      // Tier 1: broad monumental podium & base (floors 1-4)
      const h1 = 44;
      body(items, -2.14, -2.14, 0.14, 0.14, 0, h1, p.steel);
      facade(items, -2.14, -2.14, 0.14, 0.14, 4, h1 - 3, {
        r, floor: 9.0, bay: 0.20, winH: 5.5, ww: 0.125, litP: 0.26,
        glassL: shade(p.glass, 0.72), glassR: shade(p.glass, 0.96), litCol: ENV.litCool, curtain: true,
      });
      // grand entrance canopy on front podium face
      box(items, -1.28, 0.14, -0.72, 0.30, 8.2, 9.8, p.accent, 0.8);
      band(items, -2.14, -2.14, 0.14, 0.14, h1 - 3.0, h1, p.accent);
      roofDeck(items, -2.14, -2.14, 0.14, 0.14, h1, p.steel, p.roof, 2.2);
      // Tier 2: grand mid-shaft setback (44 .. 118)
      const h2 = 118;
      body(items, -1.82, -1.82, -0.18, -0.18, h1, h2, p.glass, false);
      facade(items, -1.82, -1.82, -0.18, -0.18, h1 + 3, h2 - 3, {
        r, floor: 8.6, bay: 0.17, winH: 5.4, ww: 0.11, litP: 0.28,
        glassL: shade(p.glass, 0.70), glassR: shade(p.glass, 0.96), litCol: ENV.litWarm, curtain: true,
      });
      for (const mu of [-1.42, -1.00, -0.58]) {
        face(items, [mu, -0.174, h1, mu + 0.032, -0.174, h1, mu + 0.032, -0.174, h2, mu, -0.174, h2], shade(p.steel, 0.95));
      }
      for (const mv of [-1.42, -1.00, -0.58]) {
        face(items, [-0.174, mv, h1, -0.174, mv + 0.032, h1, -0.174, mv + 0.032, h2, -0.174, mv, h2], shade(p.steel, 1.06));
      }
      band(items, -1.82, -1.82, -0.18, -0.18, h2 - 3.5, h2, p.accent);
      roofDeck(items, -1.82, -1.82, -0.18, -0.18, h2, p.steel, p.roof, 2.0);
      // Tier 3: upper landmark shaft (118 .. 176)
      const h3 = 176;
      body(items, -1.52, -1.52, -0.48, -0.48, h2, h3, p.glass, false);
      facade(items, -1.52, -1.52, -0.48, -0.48, h2 + 3, h3 - 3, {
        r, floor: 8.2, bay: 0.16, winH: 5.2, ww: 0.10, litP: 0.34,
        glassL: shade(p.glass, 0.76), glassR: shade(p.glass, 1.04), litCol: ENV.litCool, curtain: true,
      });
      // Illuminated glowing architectural crown (176 .. 196)
      const hCrown = 196;
      box(items, -1.36, -1.36, -0.64, -0.64, h3, hCrown, p.steel, 0.85);
      band(items, -1.36, -1.36, -0.64, -0.64, h3 + 3.5, h3 + 8.5, p.crown);
      band(items, -1.36, -1.36, -0.64, -0.64, hCrown - 5.5, hCrown - 1.5, p.crown);
      // Iconic twin landmark spires
      spire(items, -1.18, -1.18, hCrown, hCrown + 42, '#d6e2ec', ENV.beacon);
      spire(items, -0.82, -0.82, hCrown, hCrown + 38, '#d6e2ec', p.accent);
    },
  },
};

/**
 * Build the deterministic isometric SVG scene for one residential/commercial city building.
 * @param {string} buildingId one of `CITY_RES_SVG_IDS`
 * @param {number} [variant=0] deterministic variation (0..3)
 * @returns {{id:string, variant:number, w:number, h:number, ax:number, ay:number, footprintW:number, footprintH:number, items:object[]}|null}
 */
export function cityResScene(buildingId, variant = 0) {
  const spec = BUILDERS[buildingId];
  if (!spec) return null;
  const v = normVariant(variant);
  const idx = CITY_RES_SVG_IDS.indexOf(buildingId);
  const r = texRng((idx + 1) * 997 + v * 131 + 17);
  const items = [];
  spec.build(items, v, r);
  const fw = spec.fw;
  const fh = spec.fh;
  const w = (fw + fh) * HALF_W;
  const h = (fw + fh) * HALF_H + spec.tall;
  const ax = fw * HALF_W;
  const ay = (fw + fh - 1) * HALF_H + spec.tall;
  return { id: buildingId, variant: v, w, h, ax, ay, footprintW: fw, footprintH: fh, items };
}

/**
 * Export a scene as a standalone SVG document string with sprite-space viewBox.
 * @param {ReturnType<typeof cityResScene>} scene
 * @returns {string}
 */
export function cityResSceneSvg(scene) {
  if (!scene || !Array.isArray(scene.items)) return '';
  let content = '';
  for (const it of scene.items) {
    const m = it.m ? ` transform="matrix(${it.m.map(f1).join(' ')})"` : '';
    const stroke = it.stroke ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round"` : '';
    content += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${m}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${content}</svg>`;
}

/** Whether the synchronous Path2D + canvas backend is available (browser). */
export function cityResSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/**
 * Rasterise a city building scene synchronously onto a 2D canvas context (origin = anchor).
 * @param {CanvasRenderingContext2D} ctx
 * @param {ReturnType<typeof cityResScene>} scene
 * @returns {boolean}
 */
export function drawCityResScene(ctx, scene) {
  if (!cityResSvgReady() || !scene || !Array.isArray(scene.items)) return false;
  const paths = new Map();
  let lastM = null;
  ctx.save();
  for (const it of scene.items) {
    if (it.m !== lastM) {
      ctx.restore();
      ctx.save();
      if (it.m) ctx.transform(it.m[0], it.m[1], it.m[2], it.m[3], it.m[4], it.m[5]);
      lastM = it.m;
    }
    let p = paths.get(it.d);
    if (!p) {
      p = new Path2D(it.d);
      paths.set(it.d, p);
    }
    if (it.fill) {
      ctx.fillStyle = it.fill;
      ctx.fill(p);
    }
    if (it.stroke) {
      ctx.strokeStyle = it.stroke;
      ctx.lineWidth = it.w || 1;
      ctx.stroke(p);
    }
  }
  ctx.restore();
  return true;
}

/** Sprite cache keyed by `${buildingId}:${variant}`. */
const sprites = new Map();

/**
 * Return a cached synchronous vector sprite for a residential/commercial city building,
 * or `null` if Path2D/document is unavailable or the buildingId is unknown.
 * @param {string} buildingId
 * @param {number} [variant=0]
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorCityResSprite(buildingId, variant = 0) {
  if (!cityResSvgReady() || !BUILDERS[buildingId]) return null;
  const v = normVariant(variant);
  const key = `${buildingId}:${v}`;
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = cityResScene(buildingId, v);
    if (!scene) return null;
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawCityResScene(ctx, scene));
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the cached city residential/commercial building sprites. */
export function clearCityResSprites() {
  sprites.clear();
}

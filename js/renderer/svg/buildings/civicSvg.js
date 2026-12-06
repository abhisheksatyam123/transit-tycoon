/**
 * SVG-authored civic and public-service building art (render-only).
 *
 * Every civic building is described as a deterministic isometric SVG scene in sprite space
 * (origin = front-most tile centre, y up = negative) and rasterised synchronously with
 * `new Path2D(d)` into a cached sprite canvas (`sprites/canvas.js` `makeSprite`), matching
 * `svg/buildingSvg.js` and `svg/industrySvg.js` — zero raster images, zero `<img>` decoding,
 * and zero per-frame path construction.
 *
 * Covers all 11 civic/service buildings:
 *   school, university, research_lab, tech_campus, clinic, hospital,
 *   police_station, fire_station, pocket_park, civic_park, customs_house.
 */
import { HALF_W, HALF_H, TILE_W, TILE_H } from '../../iso.js';
import { makeSprite, texRng } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';

/** Tallest sprite headroom above the back-most tile corner. */
export const TALL = 116;

/** Tile footprints [w, h] matching js/config/cityBuildings.js (kept local: render-only module). */
export const CIVIC_FOOTPRINTS = Object.freeze({
  school: [2, 2],
  university: [3, 2],
  research_lab: [2, 2],
  tech_campus: [3, 3],
  clinic: [2, 1],
  hospital: [3, 3],
  police_station: [2, 2],
  fire_station: [2, 2],
  pocket_park: [1, 1],
  civic_park: [2, 2],
  customs_house: [3, 2],
});

/** All 11 civic/service building IDs with pure-code isometric SVG scenes. */
export const CIVIC_SVG_IDS = Object.freeze(Object.keys(CIVIC_FOOTPRINTS));

/** Harmonised muted-modern architectural palette (aligned with buildingSvg & industrySvg). */
const PAL = {
  // Ground & landscaping
  lawn: '#6c9c49',
  lawnBright: '#7aad54',
  paving: '#b5afa3',
  pavingLight: '#c8c2b6',
  pavingDark: '#969084',
  kerb: '#dad5ca',
  water: '#4f92b5',
  waterLight: '#7ab8d4',
  // Masonry & walls
  brick: '#a95f4a',
  brickRed: '#a64238',
  stone: '#d8cfbc',
  stoneWarm: '#dfd5c0',
  limestone: '#d6d0c4',
  white: '#eceee9',
  clinicalWhite: '#eef2f3',
  aluminum: '#c6ced4',
  concrete: '#9ea3a8',
  // Roofs
  terracotta: '#8e4d3b',
  slate: '#4b5663',
  copper: '#589483',
  roofDeck: '#8f969e',
  solar: '#273a52',
  // Accents & glass
  glass: '#3c5368',
  glassRight: '#4f6b84',
  glassCurtain: '#6395b2',
  glassBright: '#8cc4dc',
  cyanGlow: '#5fd4ea',
  cyanBright: '#a2eefc',
  lit: '#f2c97d',
  teal: '#1b7f79',
  navy: '#253d5b',
  policeBlue: '#2b6cb0',
  beaconBlue: '#38bdf8',
  redCross: '#cc2e2e',
  amber: '#eab308',
  wood: '#7a5234',
  darkMetal: '#3a424b',
  whitePure: '#f8fafc',
};

/** SVG coordinate rounding to 0.1px. */
const f1 = (n) => Math.round(n * 10) / 10;

/** Project tile-space point (u along +x, v along +y, z up in px) to sprite px. */
function P(u, v, z = 0) {
  return [(u - v) * HALF_W, (u + v) * HALF_H - z];
}

/** Closed polygon path data from [x, y] pairs. */
function polyD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  return d + 'Z';
}

/** Closed polygon path data from flat tile-space [u, v, z, ...] triples. */
function tileD(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 3) pts.push(P(flat[i], flat[i + 1], flat[i + 2]));
  return polyD(pts);
}

/** Push a filled polygon face with optional crisp 1px outline. */
function face(items, flat, fill, outline = null, w = 0.85) {
  const d = tileD(flat);
  if (outline) items.push({ d, fill, stroke: outline, w });
  else items.push({ d, fill });
}

/** Push a stroked line between two [u, v, z] tile-space points. */
function line(items, a, b, stroke, w = 1.0) {
  const p = P(a[0], a[1], a[2]);
  const q = P(b[0], b[1], b[2]);
  items.push({ d: 'M' + f1(p[0]) + ' ' + f1(p[1]) + 'L' + f1(q[0]) + ' ' + f1(q[1]), stroke, w });
}

/** Rounded-rect path in local face coordinates (rx in tile units, ry in px). */
function roundRectD(x, y, w, h, rx, ry) {
  const rX = Math.min(rx, w * 0.45);
  const rY = Math.min(ry, h * 0.45);
  return `M${f1(x + rX)} ${f1(y)}H${f1(x + w - rX)}Q${f1(x + w)} ${f1(y)} ${f1(x + w)} ${f1(y + rY)}`
    + `V${f1(y + h - rY)}Q${f1(x + w)} ${f1(y + h)} ${f1(x + w - rX)} ${f1(y + h)}`
    + `H${f1(x + rX)}Q${f1(x)} ${f1(y + h)} ${f1(x)} ${f1(y + h - rY)}`
    + `V${f1(y + rY)}Q${f1(x)} ${f1(y)} ${f1(x + rX)} ${f1(y)}Z`;
}

/** Face affine matrices: left face (v = v1, x along +u) and right face (u = u1, x along +v). */
function faceMats(u0, v0, u1, v1) {
  return {
    left: [HALF_W, HALF_H, 0, -1, (u0 - v1) * HALF_W, (u0 + v1) * HALF_H],
    right: [-HALF_W, HALF_H, 0, -1, (u1 - v0) * HALF_W, (u1 + v0) * HALF_H],
  };
}

/** Horizontal ellipse in a plane of constant z (u-v plane). */
function uvEllipseD(u, v, z, rx, ry = rx, n = 22) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u + rx * Math.cos(t), v + ry * Math.sin(t), z));
  }
  return polyD(pts);
}

/** Vertical ellipse on a left-facing wall (v = const, u-z plane). */
function uEllipseD(u, v, z, ru, rz, n = 18) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u + ru * Math.cos(t), v, z + rz * Math.sin(t)));
  }
  return polyD(pts);
}

/** Vertical ellipse on a right-facing wall (u = const, v-z plane). */
function vEllipseD(u, v, z, rv, rz, n = 18) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u, v + rv * Math.cos(t), z + rz * Math.sin(t)));
  }
  return polyD(pts);
}

/** Screen-space circle as two SVG arcs (Path2D friendly). */
function circleD(cx, cy, r) {
  return `M${f1(cx - r)} ${f1(cy)}A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx + r)} ${f1(cy)}`
    + `A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx - r)} ${f1(cy)}Z`;
}

/** Axis-aligned isometric box: left darkest (0.74), right mid (0.88), roof light (1.10). */
function box(items, u0, v0, u1, v1, z0, z1, color, opts = {}) {
  const edge = opts.edge || shade(color, 0.45);
  const w = opts.w ?? 0.85;
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, opts.leftK ?? 0.74), edge, w);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, opts.rightK ?? 0.88), edge, w);
  if (opts.top !== false) {
    face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], shade(color, opts.topK ?? 1.10), edge, w);
  }
}

/** Proud horizontal band / cornice wrapping both visible faces. */
function band(items, u0, v0, u1, v1, z0, z1, color) {
  const e = shade(color, 0.48);
  face(items, [u0, v1 + 0.005, z0, u1, v1 + 0.005, z0, u1, v1 + 0.005, z1, u0, v1 + 0.005, z1], shade(color, 0.76), e, 0.65);
  face(items, [u1 + 0.005, v0, z0, u1 + 0.005, v1, z0, u1 + 0.005, v1, z1, u1 + 0.005, v0, z1], shade(color, 0.90), e, 0.65);
}

/** Pitched gable roof with optional overhang. */
function gable(items, u0, v0, u1, v1, z, rh, ridge, color, gableColor = null) {
  const o = 0.03;
  const ru0 = u0 - o, ru1 = u1 + o, rv0 = v0 - o, rv1 = v1 + o;
  const e = shade(color, 0.42);
  const gCol = gableColor || shade(color, 0.78);
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [ru0, rv0, z, ru1, rv0, z, ru1, vm, z + rh, ru0, vm, z + rh], shade(color, 1.12), e, 0.85);
    face(items, [ru0, vm, z + rh, ru1, vm, z + rh, ru1, rv1, z, ru0, rv1, z], shade(color, 0.88), e, 0.85);
    face(items, [u1, v0, z, u1, v1, z, u1, vm, z + rh], gCol, shade(gCol, 0.48), 0.8);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [ru0, rv0, z, um, rv0, z + rh, um, rv1, z + rh, ru0, rv1, z], shade(color, 1.10), e, 0.85);
    face(items, [um, rv0, z + rh, ru1, rv0, z, ru1, rv1, z, um, rv1, z + rh], shade(color, 0.90), e, 0.85);
    face(items, [u0, v1, z, u1, v1, z, um, v1, z + rh], gCol, shade(gCol, 0.48), 0.8);
  }
}

/** Flat roof with recessed deck behind a crisp parapet rim. */
function roofDeck(items, u0, v0, u1, v1, z, wallColor, deckColor, parapet = 2.4) {
  const e = shade(wallColor, 0.45);
  face(items, [u0, v0, z, u1, v0, z, u1, v1, z, u0, v1, z], shade(deckColor, 0.95), shade(deckColor, 0.52), 0.75);
  const inset = Math.min(0.05, (u1 - u0) * 0.12, (v1 - v0) * 0.12);
  face(items, [
    u0 + inset, v0 + inset, z + 0.1,
    u1 - inset, v0 + inset, z + 0.1,
    u1 - inset, v1 - inset, z + 0.1,
    u0 + inset, v1 - inset, z + 0.1,
  ], shade(deckColor, 1.08));
  if (parapet <= 0) return;
  face(items, [u0, v0, z, u1, v0, z, u1, v0, z + parapet * 0.8, u0, v0, z + parapet * 0.8], shade(wallColor, 0.96), e, 0.7);
  face(items, [u0, v0, z, u0, v1, z, u0, v1, z + parapet * 0.8, u0, v0, z + parapet * 0.8], shade(wallColor, 0.84), e, 0.7);
  face(items, [u0, v1, z, u1, v1, z, u1, v1, z + parapet, u0, v1, z + parapet], shade(wallColor, 0.72), e, 0.75);
  face(items, [u1, v0, z, u1, v1, z, u1, v1, z + parapet, u1, v0, z + parapet], shade(wallColor, 0.86), e, 0.75);
}

/** Vertical cylinder / frustum with shaded left and sunlit right halves + top cap. */
function cyl(items, u, v, r0, z0, z1, color, r1 = r0, opts = {}) {
  const e = shade(color, 0.44);
  const arc = (a0, a1, rad, z) => {
    const out = [];
    for (let i = 0; i <= 8; i++) {
      const t = ((a0 + (a1 - a0) * (i / 8)) * Math.PI) / 180;
      out.push(u + rad * Math.cos(t), v + rad * Math.sin(t), z);
    }
    return out;
  };
  const rb = arc(-45, 45, r0, z0);
  const rt = arc(45, -45, r1, z1);
  face(items, [...rb, ...rt], shade(color, 0.90), e, 0.75);
  const lb = arc(45, 135, r0, z0);
  const lt = arc(135, 45, r1, z1);
  face(items, [...lb, ...lt], shade(color, 0.70), e, 0.75);
  if (opts.top !== false) {
    items.push({ d: uvEllipseD(u, v, z1, r1), fill: shade(color, 1.14), stroke: e, w: 0.75 });
  }
}

/** Layered ribbed isometric dome (e.g., copper-verdigris collegiate dome). */
function dome(items, u, v, r, z0, h, color, steps = 5) {
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const a0 = t0 * (Math.PI * 0.48);
    const a1 = t1 * (Math.PI * 0.48);
    const rad0 = r * Math.cos(a0);
    const rad1 = r * Math.cos(a1);
    const zz0 = z0 + h * Math.sin(a0);
    const zz1 = z0 + h * Math.sin(a1);
    cyl(items, u, v, rad0, zz0, zz1, shade(color, 0.96 + t0 * 0.14), Math.max(0.02, rad1), { top: i === steps - 1 });
  }
}

/** Rounded-rect window grids on left and/or right faces via affine face matrices. */
function windowGrid(items, u0, v0, u1, v1, z0, z1, colsU, colsV, rows, r, opts = {}) {
  const M = faceMats(u0, v0, u1, v1);
  const lit = opts.lit || PAL.lit;
  const glassL = opts.glassL || PAL.glass;
  const glassR = opts.glassR || PAL.glassRight;
  const litP = opts.litP ?? 0.18;
  const usable = Math.max(3, z1 - z0);
  const rowH = usable / Math.max(1, rows);
  const wh = Math.min(opts.wh ?? 3.6, rowH * 0.58);
  const du = u1 - u0;
  const dv = v1 - v0;
  const wwU = Math.min(opts.ww ?? 0.085, (du * 0.78) / Math.max(1, colsU) * 0.62);
  const wwV = Math.min(opts.ww ?? 0.085, (dv * 0.78) / Math.max(1, colsV) * 0.62);

  for (let row = 0; row < rows; row++) {
    const zb = z0 + row * rowH + (rowH - wh) * 0.45;
    if (colsU > 0) {
      for (let c = 0; c < colsU; c++) {
        const t = (c + 0.5) / colsU;
        const lx = du * (0.09 + 0.82 * t) - wwU / 2;
        const isLit = r() < litP;
        if (opts.trim) {
          items.push({ d: roundRectD(lx - 0.008, zb - 0.35, wwU + 0.016, wh + 0.7, 0.01, 0.5), fill: opts.trim, m: M.left });
        }
        items.push({ d: roundRectD(lx, zb, wwU, wh, 0.01, 0.55), fill: isLit ? lit : glassL, m: M.left });
      }
    }
    if (colsV > 0) {
      for (let c = 0; c < colsV; c++) {
        const t = (c + 0.5) / colsV;
        const rx = dv * (0.09 + 0.82 * t) - wwV / 2;
        const isLit = r() < litP;
        if (opts.trim) {
          items.push({ d: roundRectD(rx - 0.008, zb - 0.35, wwV + 0.016, wh + 0.7, 0.01, 0.5), fill: opts.trim, m: M.right });
        }
        items.push({ d: roundRectD(rx, zb, wwV, wh, 0.01, 0.55), fill: isLit ? lit : glassR, m: M.right });
      }
    }
  }
}

/** Stylized layered isometric tree (deciduous or conifer) with soft ground shadow. */
function isoTree(items, u, v, z = 0, scale = 1, conifer = false, r = null) {
  const jitter = r ? (r() - 0.5) * 0.1 : 0;
  const baseGreen = shade(conifer ? '#3d7042' : '#4f8a3c', 0.96 + jitter);
  const [tx, ty] = P(u, v, z);
  // Contact shadow
  items.push({ d: uvEllipseD(u + 0.02, v + 0.02, z + 0.15, 0.10 * scale, 0.08 * scale, 14), fill: 'rgba(35,48,30,0.28)' });
  // Trunk
  line(items, [u, v, z], [u, v, z + 7 * scale], '#5e432d', 1.7 * scale);
  if (conifer) {
    for (let i = 0; i < 3; i++) {
      const zz = z + (5.5 + i * 4.2) * scale;
      const rad = (0.14 - i * 0.032) * scale;
      const col = shade(baseGreen, 0.90 + i * 0.14);
      items.push({ d: uvEllipseD(u, v, zz, rad, rad, 14), fill: col, stroke: shade(baseGreen, 0.52), w: 0.65 });
    }
    const peak = P(u, v, z + 19.5 * scale);
    const bl = P(u - 0.06 * scale, v + 0.04 * scale, z + 14 * scale);
    const br = P(u + 0.06 * scale, v - 0.04 * scale, z + 14 * scale);
    items.push({ d: polyD([bl, br, peak]), fill: shade(baseGreen, 1.18), stroke: shade(baseGreen, 0.55), w: 0.6 });
  } else {
    const rr = 6.2 * scale;
    items.push({ d: circleD(tx, ty - 7.5 * scale - rr * 0.45, rr), fill: shade(baseGreen, 0.84), stroke: shade(baseGreen, 0.48), w: 0.8 });
    items.push({ d: circleD(tx - rr * 0.25, ty - 8.5 * scale - rr * 0.72, rr * 0.72), fill: baseGreen });
    items.push({ d: circleD(tx + rr * 0.22, ty - 9.2 * scale - rr * 0.85, rr * 0.46), fill: shade(baseGreen, 1.20) });
  }
}

/** Crisp flagpole with stone base and fluttering two-tone flag. */
function flagpole(items, u, v, z, h, flagColor, accentColor = null) {
  box(items, u - 0.04, v - 0.04, u + 0.04, v + 0.04, z, z + 1.8, PAL.stone);
  line(items, [u, v, z + 1.8], [u, v, z + h], '#d6dce2', 1.15);
  const top = P(u, v, z + h);
  items.push({ d: circleD(top[0], top[1], 1.1), fill: PAL.amber, stroke: shade(PAL.amber, 0.5), w: 0.4 });
  // Fluttering flag banner
  const p0 = P(u, v, z + h - 0.6);
  const p1 = P(u + 0.20, v - 0.04, z + h - 1.4);
  const p2 = P(u + 0.19, v - 0.04, z + h - 5.4);
  const p3 = P(u, v, z + h - 4.6);
  items.push({ d: polyD([p0, p1, p2, p3]), fill: flagColor, stroke: shade(flagColor, 0.48), w: 0.55 });
  if (accentColor) {
    const a0 = P(u, v, z + h - 2.2);
    const a1 = P(u + 0.195, v - 0.04, z + h - 3.0);
    const a2 = P(u + 0.195, v - 0.04, z + h - 4.0);
    const a3 = P(u, v, z + h - 3.2);
    items.push({ d: polyD([a0, a1, a2, a3]), fill: accentColor });
  }
}

/** Isometric red cross emblem on a white plaque, mounted on a left-facing wall (v = const). */
function redCrossLeft(items, u, v, z, du, dz) {
  const vv = v + 0.008;
  // White backing plaque
  face(items, [
    u - du, vv, z - dz,
    u + du, vv, z - dz,
    u + du, vv, z + dz,
    u - du, vv, z + dz,
  ], PAL.whitePure, shade(PAL.limestone, 0.55), 0.65);
  // Vertical bar
  const vu = du * 0.28;
  const vz = dz * 0.72;
  face(items, [u - vu, vv + 0.003, z - vz, u + vu, vv + 0.003, z - vz, u + vu, vv + 0.003, z + vz, u - vu, vv + 0.003, z + vz], PAL.redCross);
  // Horizontal bar
  const hu = du * 0.72;
  const hz = dz * 0.28;
  face(items, [u - hu, vv + 0.003, z - hz, u + hu, vv + 0.003, z - hz, u + hu, vv + 0.003, z + hz, u - hu, vv + 0.003, z + hz], PAL.redCross);
}

/** Wooden-slat park bench oriented along u or v. */
function parkBench(items, u, v, z, axis = 'u') {
  if (axis === 'u') {
    box(items, u - 0.11, v - 0.04, u + 0.11, v + 0.04, z + 0.6, z + 2.0, PAL.wood, { w: 0.55 });
    box(items, u - 0.11, v - 0.04, u + 0.11, v - 0.015, z + 2.0, z + 3.6, shade(PAL.wood, 0.92), { w: 0.55 });
    line(items, [u - 0.09, v + 0.03, z], [u - 0.09, v + 0.03, z + 1.8], PAL.darkMetal, 0.8);
    line(items, [u + 0.09, v + 0.03, z], [u + 0.09, v + 0.03, z + 1.8], PAL.darkMetal, 0.8);
  } else {
    box(items, u - 0.04, v - 0.11, u + 0.04, v + 0.11, z + 0.6, z + 2.0, PAL.wood, { w: 0.55 });
    box(items, u - 0.04, v - 0.11, u - 0.015, v + 0.11, z + 2.0, z + 3.6, shade(PAL.wood, 0.92), { w: 0.55 });
    line(items, [u + 0.03, v - 0.09, z], [u + 0.03, v - 0.09, z + 1.8], PAL.darkMetal, 0.8);
    line(items, [u + 0.03, v + 0.09, z], [u + 0.03, v + 0.09, z + 1.8], PAL.darkMetal, 0.8);
  }
}

/** Ground plot diamond for a [fw, fh] footprint. */
function groundPlot(items, fw, fh, fill, borderColor = null) {
  const u0 = -(fw - 1) - 0.48;
  const u1 = 0.48;
  const v0 = -(fh - 1) - 0.48;
  const v1 = 0.48;
  face(items, [u0, v0, 0, u1, v0, 0, u1, v1, 0, u0, v1, 0], fill, borderColor || shade(fill, 0.72), 0.75);
  return { u0, u1, v0, v1 };
}

/** Helper to map normalized [0..1] coordinates into [a..b]. */
const lerp = (a, b, t) => a + (b - a) * t;

/* ============================================================================================== *
 * 11 Civic / Service Building Scene Builders
 * ============================================================================================== */

/**
 * 1. SCHOOL (2x2)
 * Warm-brick U-shaped schoolhouse, pitched terracotta/slate roof, central clock tower with clock
 * face & cupola, entrance steps, courtyard with sports court lines, flagpole, bright windows.
 */
function buildSchool(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.paving, shade(PAL.paving, 0.68));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);
  const brick = v % 2 === 0 ? PAL.brick : '#b0654d';
  const roof = v % 2 === 0 ? PAL.terracotta : PAL.slate;

  // Perimeter lawn strips & kerb
  face(items, [U(0.03), V(0.03), 0.15, U(0.97), V(0.03), 0.15, U(0.97), V(0.97), 0.15, U(0.03), V(0.97), 0.15], PAL.pavingLight);
  face(items, [U(0.04), V(0.84), 0.2, U(0.32), V(0.84), 0.2, U(0.32), V(0.95), 0.2, U(0.04), V(0.95), 0.2], PAL.lawn, shade(PAL.lawn, 0.72), 0.6);
  face(items, [U(0.68), V(0.84), 0.2, U(0.96), V(0.84), 0.2, U(0.96), V(0.95), 0.2, U(0.68), V(0.95), 0.2], PAL.lawn, shade(PAL.lawn, 0.72), 0.6);

  // Courtyard sports court (muted green-slate surface with crisp white court lines)
  const cu0 = U(0.30), cu1 = U(0.70), cv0 = V(0.46), cv1 = V(0.86);
  face(items, [cu0, cv0, 0.25, cu1, cv0, 0.25, cu1, cv1, 0.25, cu0, cv1, 0.25], '#577b68', '#e6ebe8', 0.85);
  // Inner sports key & center line
  const cMidU = (cu0 + cu1) / 2;
  const cMidV = (cv0 + cv1) / 2;
  line(items, [cMidU, cv0 + 0.02, 0.3], [cMidU, cv1 - 0.02, 0.3], '#eef2f0', 0.75);
  items.push({ d: uvEllipseD(cMidU, cMidV, 0.3, 0.09, 0.09, 16), stroke: '#eef2f0', w: 0.7 });
  face(items, [cu0 + 0.02, cv0 + 0.11, 0.3, cu0 + 0.14, cv0 + 0.11, 0.3, cu0 + 0.14, cv1 - 0.11, 0.3, cu0 + 0.02, cv1 - 0.11, 0.3], '#c46c4e', '#eef2f0', 0.6);
  face(items, [cu1 - 0.14, cv0 + 0.11, 0.3, cu1 - 0.02, cv0 + 0.11, 0.3, cu1 - 0.02, cv1 - 0.11, 0.3, cu1 - 0.14, cv1 - 0.11, 0.3], '#c46c4e', '#eef2f0', 0.6);

  // Back main wing of U-shaped schoolhouse
  const H = 19;
  box(items, U(0.08), V(0.08), U(0.92), V(0.38), 0, 2.2, PAL.limestone);
  box(items, U(0.09), V(0.09), U(0.91), V(0.37), 2.2, H, brick);
  band(items, U(0.09), V(0.09), U(0.91), V(0.37), H - 1.5, H, PAL.stone);
  windowGrid(items, U(0.09), V(0.09), U(0.91), V(0.37), 3.6, H - 2.2, 6, 2, 2, r, {
    litP: 0.35, trim: PAL.stoneWarm, wh: 3.8, ww: 0.085,
  });
  gable(items, U(0.09), V(0.09), U(0.91), V(0.37), H, 9.5, 'u', roof, shade(brick, 0.84));

  // Entrance steps & double school doorway at center of main wing
  const eu0 = U(0.42), eu1 = U(0.58);
  box(items, eu0 - 0.04, V(0.37), eu1 + 0.04, V(0.45), 0, 1.2, PAL.stone);
  box(items, eu0 - 0.02, V(0.37), eu1 + 0.02, V(0.42), 1.2, 2.4, PAL.stoneWarm);
  face(items, [eu0 + 0.04, V(0.374), 2.4, eu1 - 0.04, V(0.374), 2.4, eu1 - 0.04, V(0.374), 10.5, eu0 + 0.04, V(0.374), 10.5], PAL.wood, shade(PAL.wood, 0.45), 0.75);
  line(items, [(eu0 + eu1) / 2, V(0.376), 2.4], [(eu0 + eu1) / 2, V(0.376), 10.5], PAL.stoneWarm, 0.7);
  // Entrance stone pediment hood
  box(items, eu0 - 0.02, V(0.36), eu1 + 0.02, V(0.41), 10.5, 12.2, PAL.stoneWarm);

  // Central clock tower with clock face & cupola
  const tu0 = U(0.42), tu1 = U(0.58), tv0 = V(0.14), tv1 = V(0.34);
  const tBase = H + 5;
  const tTop = 41;
  box(items, tu0, tv0, tu1, tv1, tBase, tTop, brick);
  band(items, tu0, tv0, tu1, tv1, tTop - 1.8, tTop, PAL.stoneWarm);
  // Clock face on front-left wall (v = tv1)
  const cU = (tu0 + tu1) / 2;
  const cZ = tTop - 6.8;
  items.push({ d: uEllipseD(cU, tv1 + 0.006, cZ, 0.095, 3.8, 16), fill: PAL.whitePure, stroke: PAL.darkMetal, w: 0.85 });
  line(items, [cU, tv1 + 0.01, cZ], [cU, tv1 + 0.01, cZ + 2.5], PAL.darkMetal, 0.85);
  line(items, [cU, tv1 + 0.01, cZ], [cU + 0.055, tv1 + 0.01, cZ + 0.8], PAL.darkMetal, 0.75);
  // Cupola belfry + pointed roof & finial
  const cuA = U(0.455), cuB = U(0.545), cvA = V(0.18), cvB = V(0.30);
  box(items, cuA, cvA, cuB, cvB, tTop, tTop + 6.5, PAL.stoneWarm);
  face(items, [cuA + 0.02, cvB + 0.004, tTop + 1.2, cuB - 0.02, cvB + 0.004, tTop + 1.2, cuB - 0.02, cvB + 0.004, tTop + 5.2, cuA + 0.02, cvB + 0.004, tTop + 5.2], PAL.darkMetal);
  face(items, [cuB + 0.004, cvA + 0.02, tTop + 1.2, cuB + 0.004, cvB - 0.02, tTop + 1.2, cuB + 0.004, cvB - 0.02, tTop + 5.2, cuB + 0.004, cvA + 0.02, tTop + 5.2], PAL.darkMetal);
  // Pyramid cupola spire
  const apex = P((cuA + cuB) / 2, (cvA + cvB) / 2, tTop + 15.5);
  const p1 = P(cuA - 0.02, cvA - 0.02, tTop + 6.5);
  const p2 = P(cuB + 0.02, cvA - 0.02, tTop + 6.5);
  const p3 = P(cuB + 0.02, cvB + 0.02, tTop + 6.5);
  const p4 = P(cuA - 0.02, cvB + 0.02, tTop + 6.5);
  const cupCol = PAL.copper;
  items.push({ d: polyD([p1, p2, apex]), fill: shade(cupCol, 1.12), stroke: shade(cupCol, 0.45), w: 0.75 });
  items.push({ d: polyD([p2, p3, apex]), fill: shade(cupCol, 0.92), stroke: shade(cupCol, 0.45), w: 0.75 });
  items.push({ d: polyD([p3, p4, apex]), fill: shade(cupCol, 0.74), stroke: shade(cupCol, 0.45), w: 0.75 });
  line(items, [(cuA + cuB) / 2, (cvA + cvB) / 2, tTop + 15.5], [(cuA + cuB) / 2, (cvA + cvB) / 2, tTop + 19.5], PAL.amber, 1.1);

  // Left U-arm (smaller u, extends toward front-left)
  box(items, U(0.08), V(0.36), U(0.28), V(0.79), 0, 2.2, PAL.limestone);
  box(items, U(0.09), V(0.37), U(0.27), V(0.78), 2.2, 16.5, brick);
  windowGrid(items, U(0.09), V(0.37), U(0.27), V(0.78), 3.4, 15, 2, 3, 2, r, {
    litP: 0.32, trim: PAL.stoneWarm, wh: 3.4, ww: 0.075,
  });
  gable(items, U(0.09), V(0.37), U(0.27), V(0.78), 16.5, 7.5, 'v', roof, shade(brick, 0.84));

  // Flagpole in front courtyard
  flagpole(items, U(0.49), V(0.90), 0.2, 22, v % 2 === 0 ? '#2b6cb0' : '#b83c3c', PAL.amber);

  // Right U-arm (larger u, extends toward front-right — drawn after courtyard)
  box(items, U(0.72), V(0.36), U(0.92), V(0.79), 0, 2.2, PAL.limestone);
  box(items, U(0.73), V(0.37), U(0.91), V(0.78), 2.2, 16.5, brick);
  windowGrid(items, U(0.73), V(0.37), U(0.91), V(0.78), 3.4, 15, 2, 3, 2, r, {
    litP: 0.34, trim: PAL.stoneWarm, wh: 3.4, ww: 0.075,
  });
  gable(items, U(0.73), V(0.37), U(0.91), V(0.78), 16.5, 7.5, 'v', roof, shade(brick, 0.84));

  // Front corner trees
  isoTree(items, U(0.14), V(0.89), 0.2, 0.85, false, r);
  isoTree(items, U(0.86), V(0.89), 0.2, 0.88, false, r);
}

/**
 * 2. UNIVERSITY (3x2)
 * Grand stone collegiate hall with copper-verdigris dome, pillared portico, flanking library
 * wings, and manicured quad lawn.
 */
function buildUniversity(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 3, 2, PAL.lawn, shade(PAL.lawn, 0.72));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);
  const stone = v % 2 === 0 ? PAL.stone : PAL.stoneWarm;
  const domeCol = PAL.copper;

  // Manicured quad lawn walkways & central paved oval
  face(items, [U(0.04), V(0.56), 0.15, U(0.96), V(0.56), 0.15, U(0.96), V(0.64), 0.15, U(0.04), V(0.64), 0.15], PAL.pavingLight, shade(PAL.paving, 0.75), 0.55);
  face(items, [U(0.45), V(0.54), 0.18, U(0.55), V(0.54), 0.18, U(0.55), V(0.96), 0.18, U(0.45), V(0.96), 0.18], PAL.pavingLight, shade(PAL.paving, 0.75), 0.55);
  items.push({ d: uvEllipseD(U(0.50), V(0.78), 0.22, 0.26, 0.15, 20), fill: PAL.paving, stroke: PAL.kerb, w: 0.75 });
  items.push({ d: uvEllipseD(U(0.50), V(0.78), 0.26, 0.15, 0.08, 18), fill: PAL.lawnBright, stroke: shade(PAL.lawn, 0.7), w: 0.5 });

  // Left flanking library wing
  box(items, U(0.05), V(0.14), U(0.32), V(0.52), 0, 2.4, shade(stone, 0.90));
  box(items, U(0.06), V(0.15), U(0.31), V(0.51), 2.4, 20, stone);
  band(items, U(0.06), V(0.15), U(0.31), V(0.51), 18.4, 20, shade(stone, 1.06));
  windowGrid(items, U(0.06), V(0.15), U(0.31), V(0.51), 4.2, 17.5, 4, 2, 2, r, {
    litP: 0.28, wh: 4.2, ww: 0.08, trim: shade(stone, 1.08),
  });
  gable(items, U(0.06), V(0.15), U(0.31), V(0.51), 20, 7.5, 'u', PAL.slate, shade(stone, 0.85));

  // Central grand collegiate hall
  const cU0 = U(0.30), cU1 = U(0.70), cV0 = V(0.08), cV1 = V(0.50);
  const hallH = 26;
  box(items, cU0 - 0.02, cV0 - 0.02, cU1 + 0.02, cV1 + 0.02, 0, 3.0, shade(stone, 0.88));
  box(items, cU0, cV0, cU1, cV1, 3.0, hallH, stone);
  band(items, cU0, cV0, cU1, cV1, hallH - 2.2, hallH, shade(stone, 1.06));
  windowGrid(items, cU0, cV0, cU1, cV1, 5.2, hallH - 3.2, 5, 3, 2, r, {
    litP: 0.25, wh: 4.8, ww: 0.085, trim: shade(stone, 1.08),
  });
  roofDeck(items, cU0, cV0, cU1, cV1, hallH, stone, PAL.slate, 2.2);

  // Copper-verdigris collegiate dome on an octagonal/cylindrical drum
  const dU = U(0.50), dV = V(0.28);
  box(items, dU - 0.34, dV - 0.28, dU + 0.34, dV + 0.28, hallH, hallH + 4.5, stone);
  cyl(items, dU, dV, 0.30, hallH + 4.5, hallH + 12.5, shade(stone, 1.02), 0.29);
  // Clerestory drum windows
  for (let i = -2; i <= 2; i++) {
    const wu = dU + i * 0.095;
    face(items, [wu - 0.025, dV + 0.27, hallH + 6.2, wu + 0.025, dV + 0.27, hallH + 6.2, wu + 0.025, dV + 0.27, hallH + 10.6, wu - 0.025, dV + 0.27, hallH + 10.6], PAL.glass);
  }
  dome(items, dU, dV, 0.30, hallH + 12.5, 16.5, domeCol, 5);
  // Lantern cupola & spire
  cyl(items, dU, dV, 0.075, hallH + 28.5, hallH + 34, stone, 0.07);
  dome(items, dU, dV, 0.08, hallH + 34, 4.5, domeCol, 3);
  line(items, [dU, dV, hallH + 38.5], [dU, dV, hallH + 43], PAL.amber, 1.1);

  // Pillared portico on front-left facade (v = cV1)
  const pU0 = U(0.38), pU1 = U(0.62);
  // Wide grand steps
  box(items, pU0 - 0.05, cV1, pU1 + 0.05, V(0.60), 0, 1.4, shade(stone, 0.92));
  box(items, pU0 - 0.03, cV1, pU1 + 0.03, V(0.57), 1.4, 2.8, stone);
  // Recessed dark doorway behind columns
  face(items, [U(0.46), cV1 + 0.005, 2.8, U(0.54), cV1 + 0.005, 2.8, U(0.54), cV1 + 0.005, 13, U(0.46), cV1 + 0.005, 13], PAL.wood, shade(PAL.wood, 0.45), 0.7);
  // 5 classical columns
  for (let i = 0; i < 5; i++) {
    const cu = lerp(pU0 + 0.04, pU1 - 0.04, i / 4);
    cyl(items, cu, V(0.54), 0.032, 2.8, 17.5, PAL.stoneWarm, 0.028);
  }
  // Portico entablature & triangular pediment
  box(items, pU0 - 0.02, cV1, pU1 + 0.02, V(0.57), 17.5, 19.6, PAL.stoneWarm);
  const pedL = P(pU0 - 0.03, V(0.57), 19.6);
  const pedR = P(pU1 + 0.03, V(0.57), 19.6);
  const pedTop = P(U(0.50), V(0.57), 26.5);
  const pedBackTop = P(U(0.50), cV1, 26.5);
  const pedBackR = P(pU1 + 0.03, cV1, 19.6);
  items.push({ d: polyD([pedTop, pedR, pedBackR, pedBackTop]), fill: shade(PAL.slate, 1.02), stroke: shade(PAL.slate, 0.45), w: 0.75 });
  items.push({ d: polyD([pedL, pedR, pedTop]), fill: shade(stone, 0.80), stroke: shade(stone, 0.45), w: 0.85 });

  // Right flanking library wing (drawn after central hall)
  box(items, U(0.68), V(0.14), U(0.95), V(0.52), 0, 2.4, shade(stone, 0.90));
  box(items, U(0.69), V(0.15), U(0.94), V(0.51), 2.4, 20, stone);
  band(items, U(0.69), V(0.15), U(0.94), V(0.51), 18.4, 20, shade(stone, 1.06));
  windowGrid(items, U(0.69), V(0.15), U(0.94), V(0.51), 4.2, 17.5, 4, 2, 2, r, {
    litP: 0.28, wh: 4.2, ww: 0.08, trim: shade(stone, 1.08),
  });
  gable(items, U(0.69), V(0.15), U(0.94), V(0.51), 20, 7.5, 'u', PAL.slate, shade(stone, 0.85));

  // Manicured quad trees (sorted back-to-front)
  const trees = [
    [U(0.16), V(0.72), 0.9],
    [U(0.84), V(0.72), 0.9],
    [U(0.24), V(0.88), 0.82],
    [U(0.76), V(0.88), 0.82],
  ];
  trees.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
  for (const [tu, tv, sc] of trees) isoTree(items, tu, tv, 0.15, sc, false, r);
}

/**
 * 3. RESEARCH LAB (2x2)
 * Sleek white-and-glass cantilevered R&D facility with rooftop cleanroom vents, dish antenna,
 * and glowing cyan lab atrium.
 */
function buildResearchLab(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.paving, shade(PAL.paving, 0.68));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Modern architectural plaza grid
  face(items, [U(0.04), V(0.04), 0.15, U(0.96), V(0.04), 0.15, U(0.96), V(0.96), 0.15, U(0.04), V(0.96), 0.15], '#cfd4d8');
  for (let i = 1; i <= 3; i++) {
    line(items, [U(i * 0.25), V(0.04), 0.2], [U(i * 0.25), V(0.96), 0.2], '#b6bdc4', 0.55);
    line(items, [U(0.04), V(i * 0.25), 0.2], [U(0.96), V(i * 0.25), 0.2], '#b6bdc4', 0.55);
  }

  // Ground-floor dark recessed plinth / core (supports the cantilever)
  box(items, U(0.18), V(0.16), U(0.84), V(0.66), 0, 11, '#586776');
  windowGrid(items, U(0.18), V(0.16), U(0.84), V(0.66), 2.2, 9.6, 4, 3, 1, r, {
    litP: 0.45, lit: PAL.cyanGlow, glassL: '#2c4154', glassR: '#3a5368', wh: 5.0, ww: 0.11,
  });

  // Structural pilotis supporting the front-left cantilevered volume
  for (const t of [0.16, 0.34, 0.52]) {
    cyl(items, U(t), V(0.80), 0.032, 0.2, 11.5, PAL.aluminum, 0.03);
  }

  // Glowing cyan lab atrium protruding on the front-right/center
  const aU0 = U(0.54), aU1 = U(0.90), aV0 = V(0.48), aV1 = V(0.86);
  box(items, aU0, aV0, aU1, aV1, 0.2, 18.5, PAL.cyanGlow, {
    leftK: 0.88, rightK: 1.0, topK: 1.15, edge: '#267d96',
  });
  // Bright inner cyan glow panes & diagonal structural mullions
  face(items, [aU0 + 0.04, aV1 + 0.004, 2.0, aU1 - 0.04, aV1 + 0.004, 2.0, aU1 - 0.04, aV1 + 0.004, 16.5, aU0 + 0.04, aV1 + 0.004, 16.5], PAL.cyanBright);
  face(items, [aU1 + 0.004, aV0 + 0.04, 2.0, aU1 + 0.004, aV1 - 0.04, 2.0, aU1 + 0.004, aV1 - 0.04, 16.5, aU1 + 0.004, aV0 + 0.04, 16.5], PAL.cyanBright);
  for (let i = 1; i <= 3; i++) {
    const mu = lerp(aU0, aU1, i / 4);
    line(items, [mu, aV1 + 0.006, 0.4], [mu, aV1 + 0.006, 18.5], PAL.white, 0.85);
    const mv = lerp(aV0, aV1, i / 4);
    line(items, [aU1 + 0.006, mv, 0.4], [aU1 + 0.006, mv, 18.5], PAL.white, 0.85);
  }
  line(items, [aU0, aV1 + 0.006, 9.5], [aU1, aV1 + 0.006, 9.5], PAL.white, 0.9);
  line(items, [aU1 + 0.006, aV0, 9.5], [aU1 + 0.006, aV1, 9.5], PAL.white, 0.9);

  // Sleek white-and-glass cantilevered upper R&D block (overhanging front-left)
  const cU0 = U(0.08), cU1 = U(0.86), cV0 = V(0.10), cV1 = V(0.84);
  const zLow = 11, zHigh = 27;
  box(items, cU0, cV0, cU1, cV1, zLow, zHigh, PAL.clinicalWhite);
  // Ribbon glass band wrapping the cantilevered block
  band(items, cU0, cV0, cU1, cV1, zLow + 3.2, zHigh - 3.6, PAL.glassCurtain);
  // Glowing cyan lab segments inside the ribbon glass
  for (let i = 0; i < 6; i++) {
    const gu0 = lerp(cU0 + 0.05, cU1 - 0.14, i / 5);
    const isCyan = (i + v) % 2 === 0 || r() < 0.35;
    face(items, [gu0, cV1 + 0.008, zLow + 3.8, gu0 + 0.11, cV1 + 0.008, zLow + 3.8, gu0 + 0.11, cV1 + 0.008, zHigh - 4.2, gu0, cV1 + 0.008, zHigh - 4.2], isCyan ? PAL.cyanGlow : PAL.glass);
  }
  for (let i = 0; i < 4; i++) {
    const gv0 = lerp(cV0 + 0.06, cV1 - 0.16, i / 3);
    const isCyan = (i + v) % 2 === 1;
    face(items, [cU1 + 0.008, gv0, zLow + 3.8, cU1 + 0.008, gv0 + 0.12, zLow + 3.8, cU1 + 0.008, gv0 + 0.12, zHigh - 4.2, cU1 + 0.008, gv0, zHigh - 4.2], isCyan ? PAL.cyanGlow : PAL.glassRight);
  }
  // Crisp cyan LED accent strip under the roof fascia
  band(items, cU0, cV0, cU1, cV1, zHigh - 1.2, zHigh - 0.3, PAL.cyanGlow);
  roofDeck(items, cU0, cV0, cU1, cV1, zHigh, PAL.clinicalWhite, '#b6bfc8', 1.8);

  // Rooftop cleanroom HEPA vents & ductwork
  box(items, U(0.16), V(0.18), U(0.42), V(0.42), zHigh + 0.4, zHigh + 6.5, PAL.aluminum);
  // Louver slots on cleanroom box
  for (let k = 0; k < 3; k++) {
    line(items, [U(0.20), V(0.425), zHigh + 2.0 + k * 1.4], [U(0.38), V(0.425), zHigh + 2.0 + k * 1.4], PAL.darkMetal, 0.75);
  }
  cyl(items, U(0.22), V(0.56), 0.075, zHigh + 0.4, zHigh + 7.5, PAL.aluminum, 0.068);
  cyl(items, U(0.38), V(0.56), 0.075, zHigh + 0.4, zHigh + 7.5, PAL.aluminum, 0.068);
  line(items, [U(0.22), V(0.56), zHigh + 5.0], [U(0.28), V(0.42), zHigh + 5.0], PAL.concrete, 2.0);
  line(items, [U(0.38), V(0.56), zHigh + 5.0], [U(0.35), V(0.42), zHigh + 5.0], PAL.concrete, 2.0);

  // Parabolic telemetry dish antenna on roof
  const du = U(0.68), dv = V(0.28);
  line(items, [du - 0.06, dv + 0.05, zHigh + 0.4], [du, dv, zHigh + 8.5], PAL.darkMetal, 1.1);
  line(items, [du + 0.06, dv + 0.05, zHigh + 0.4], [du, dv, zHigh + 8.5], PAL.darkMetal, 1.1);
  line(items, [du, dv - 0.06, zHigh + 0.4], [du, dv, zHigh + 8.5], PAL.darkMetal, 1.1);
  const dishC = P(du, dv, zHigh + 12.2);
  items.push({ d: uEllipseD(du, dv, zHigh + 12.2, 0.16, 6.2, 18), fill: PAL.whitePure, stroke: PAL.darkMetal, w: 0.85 });
  items.push({ d: uEllipseD(du + 0.015, dv, zHigh + 12.4, 0.10, 3.8, 16), fill: '#dce5ec' });
  const feed = P(du + 0.09, dv + 0.05, zHigh + 14.5);
  items.push({ d: `M${f1(dishC[0])} ${f1(dishC[1])}L${f1(feed[0])} ${f1(feed[1])}`, stroke: PAL.darkMetal, w: 0.9 });
  items.push({ d: circleD(feed[0], feed[1], 1.2), fill: PAL.cyanGlow, stroke: PAL.darkMetal, w: 0.5 });

  // Landscaped planter boxes at front-left
  box(items, U(0.08), V(0.88), U(0.36), V(0.95), 0.15, 2.2, PAL.concrete);
  face(items, [U(0.10), V(0.89), 2.3, U(0.34), V(0.89), 2.3, U(0.34), V(0.94), 2.3, U(0.10), V(0.94), 2.3], PAL.lawnBright);
  isoTree(items, U(0.14), V(0.91), 2.2, 0.65, false, r);
}

/**
 * 4. TECH CAMPUS (3x3)
 * Futuristic circular/ring glass-and-aluminum campus with solar roof panels, lush inner courtyard
 * garden, and glass skybridge.
 */
function buildTechCampus(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 3, 3, PAL.lawn, shade(PAL.lawn, 0.72));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);
  const cu = U(0.50), cv = V(0.50);

  // Subtle paved campus ring plaza around the circular building
  items.push({ d: uvEllipseD(cu, cv, 0.18, 1.32, 1.32, 32), fill: PAL.pavingLight, stroke: PAL.kerb, w: 0.85 });
  // Entrance plaza path toward front-left
  face(items, [cu - 0.22, cv + 0.9, 0.2, cu + 0.22, cv + 0.9, 0.2, cu + 0.22, v1 - 0.02, 0.2, cu - 0.22, v1 - 0.02, 0.2], PAL.pavingLight, PAL.kerb, 0.6);

  // Ring parameters: outer radius R0, inner courtyard radius R1, height H
  const R0 = 1.12;
  const R1 = 0.66;
  const H = 18;
  const N = 24;
  const ringPt = (rad, idx, z) => {
    const a = (idx / N) * Math.PI * 2;
    return [cu + rad * Math.cos(a), cv + rad * Math.sin(a), z];
  };

  // Back half of ring (angles where u + v <= cu + cv, i.e., cos(a)+sin(a) <= 0 => a in [135deg..315deg])
  // Draw back inner wall & back outer wall, then courtyard garden, then skybridge, then front ring walls & roof!
  for (let i = 0; i < N; i++) {
    const aMid = ((i + 0.5) / N) * Math.PI * 2;
    const depth = Math.cos(aMid) + Math.sin(aMid);
    if (depth > 0.02) continue; // front half drawn later
    const p0 = ringPt(R1, i, 0), p1 = ringPt(R1, i + 1, 0);
    const p2 = ringPt(R1, i + 1, H), p3 = ringPt(R1, i, H);
    // Inner glass wall visible from across courtyard
    const k = 0.84 + 0.14 * Math.cos(aMid - Math.PI * 0.25);
    face(items, [...p0, ...p1, ...p2, ...p3], shade(PAL.glassCurtain, k), shade(PAL.aluminum, 0.55), 0.65);
    // Aluminum floor fins
    line(items, [p0[0], p0[1], H * 0.36], [p1[0], p1[1], H * 0.36], PAL.aluminum, 1.1);
    line(items, [p0[0], p0[1], H * 0.68], [p1[0], p1[1], H * 0.68], PAL.aluminum, 1.1);
  }

  // Lush inner courtyard garden (lawn, pond, winding path, and layered isometric trees)
  items.push({ d: uvEllipseD(cu, cv, 0.25, R1 - 0.01, R1 - 0.01, 24), fill: PAL.lawnBright, stroke: shade(PAL.lawn, 0.72), w: 0.7 });
  items.push({ d: uvEllipseD(cu, cv, 0.3, 0.38, 0.38, 20), stroke: PAL.pavingLight, w: 2.2 });
  items.push({ d: uvEllipseD(cu + 0.04, cv - 0.04, 0.32, 0.22, 0.16, 18), fill: PAL.water, stroke: PAL.kerb, w: 0.75 });
  items.push({ d: uvEllipseD(cu + 0.02, cv - 0.06, 0.36, 0.11, 0.07, 14), fill: PAL.waterLight });

  // Courtyard trees (sorted back-to-front)
  const courtTrees = [
    [cu - 0.34, cv - 0.22, 0.82, false],
    [cu + 0.28, cv - 0.32, 0.78, true],
    [cu - 0.30, cv + 0.24, 0.80, false],
    [cu + 0.34, cv + 0.20, 0.85, false],
  ];
  courtTrees.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
  for (const [tu, tv, sc, con] of courtTrees) isoTree(items, tu, tv, 0.3, sc, con, r);

  // Glass skybridge spanning across the inner courtyard
  const bZ0 = 9.5, bZ1 = 15.2;
  box(items, cu - 0.66, cv - 0.09, cu + 0.66, cv + 0.09, bZ0, bZ0 + 1.1, PAL.aluminum, { w: 0.65 });
  box(items, cu - 0.66, cv - 0.08, cu + 0.66, cv + 0.08, bZ0 + 1.1, bZ1 - 0.9, PAL.glassBright, {
    leftK: 0.88, rightK: 0.96, top: false, edge: '#46748c', w: 0.65,
  });
  box(items, cu - 0.66, cv - 0.09, cu + 0.66, cv + 0.09, bZ1 - 0.9, bZ1, PAL.aluminum, { w: 0.65 });
  for (let i = -3; i <= 3; i++) {
    line(items, [cu + i * 0.18, cv + 0.085, bZ0 + 1.1], [cu + i * 0.18, cv + 0.085, bZ1 - 0.9], PAL.whitePure, 0.7);
  }

  // Front half of ring outer facade (camera-facing)
  const frontSegs = [];
  for (let i = 0; i < N; i++) {
    const aMid = ((i + 0.5) / N) * Math.PI * 2;
    const depth = Math.cos(aMid) + Math.sin(aMid);
    if (depth <= 0.02) continue;
    frontSegs.push({ i, aMid, depth });
  }
  frontSegs.sort((a, b) => a.depth - b.depth);
  for (const { i, aMid } of frontSegs) {
    const p0 = ringPt(R0, i, 0), p1 = ringPt(R0, i + 1, 0);
    const p2 = ringPt(R0, i + 1, H), p3 = ringPt(R0, i, H);
    // Shading smoothly transitions from darker front-left (+v) to brighter front-right (+u)
    const litK = 0.74 + 0.18 * (0.5 + 0.5 * Math.cos(aMid));
    face(items, [...p0, ...p1, ...p2, ...p3], shade(PAL.glassCurtain, litK), shade(PAL.darkMetal, 0.75), 0.65);
    // Horizontal aluminum sunshade fins
    for (const frac of [0.06, 0.36, 0.66, 0.96]) {
      line(items, [p0[0], p0[1], H * frac], [p1[0], p1[1], H * frac], shade(PAL.aluminum, litK + 0.14), 1.35);
    }
  }

  // Ring roof deck (annular segments around full 360°) with solar roof panels
  for (let i = 0; i < N; i++) {
    const o0 = ringPt(R0, i, H), o1 = ringPt(R0, i + 1, H);
    const i1 = ringPt(R1, i + 1, H), i0 = ringPt(R1, i, H);
    face(items, [...o0, ...o1, ...i1, ...i0], PAL.aluminum, shade(PAL.aluminum, 0.55), 0.65);
    // Solar panel arrays on alternating/most roof segments
    if ((i + v) % 3 !== 0) {
      const s0 = ringPt(R0 - 0.09, i + 0.14, H + 0.8);
      const s1 = ringPt(R0 - 0.09, i + 0.86, H + 0.8);
      const s2 = ringPt(R1 + 0.09, i + 0.86, H + 1.8);
      const s3 = ringPt(R1 + 0.09, i + 0.14, H + 1.8);
      face(items, [...s0, ...s1, ...s2, ...s3], PAL.solar, '#587898', 0.6);
      // Solar cell grid line
      const m0 = [(s0[0] + s3[0]) / 2, (s0[1] + s3[1]) / 2, (s0[2] + s3[2]) / 2];
      const m1 = [(s1[0] + s2[0]) / 2, (s1[1] + s2[1]) / 2, (s1[2] + s2[2]) / 2];
      line(items, m0, m1, '#4c6d8e', 0.45);
    }
  }

  // Perimeter campus trees outside the ring
  isoTree(items, U(0.11), V(0.88), 0.15, 0.85, false, r);
  isoTree(items, U(0.88), V(0.88), 0.15, 0.85, true, r);
}

/**
 * 5. CLINIC (2x1)
 * Crisp white-and-teal neighborhood clinic with bold red cross emblem, ambulance drop-off canopy,
 * and landscaped planters.
 */
function buildClinic(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 1, PAL.paving, shade(PAL.paving, 0.68));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);
  const teal = v % 2 === 0 ? PAL.teal : '#156f7a';

  // Paved forecourt & ambulance bay markings
  face(items, [U(0.04), V(0.05), 0.12, U(0.96), V(0.05), 0.12, U(0.96), V(0.95), 0.12, U(0.04), V(0.95), 0.12], PAL.pavingLight);
  face(items, [U(0.08), V(0.66), 0.18, U(0.42), V(0.66), 0.18, U(0.42), V(0.92), 0.18, U(0.08), V(0.92), 0.18], '#899096', PAL.whitePure, 0.75);

  // Main crisp white-and-teal clinic block
  const bU0 = U(0.10), bU1 = U(0.92), bV0 = V(0.10), bV1 = V(0.68);
  const H = 16.5;
  box(items, bU0, bV0, bU1, bV1, 0, 1.8, PAL.concrete);
  box(items, bU0, bV0, bU1, bV1, 1.8, H, PAL.clinicalWhite);
  // Teal accent bands
  band(items, bU0, bV0, bU1, bV1, H - 2.6, H - 0.4, teal);
  band(items, bU0, bV0, bU1, bV1, 1.8, 3.0, teal);
  windowGrid(items, bU0, bV0, bU1, bV1, 4.4, H - 3.6, 5, 2, 1, r, {
    litP: 0.4, lit: '#e8f7f5', glassL: PAL.glass, glassR: PAL.glassRight, wh: 5.4, ww: 0.11,
  });
  roofDeck(items, bU0, bV0, bU1, bV1, H, PAL.clinicalWhite, '#b8c4c8', 1.6);
  // Rooftop HVAC unit
  box(items, U(0.66), V(0.22), U(0.84), V(0.50), H + 0.3, H + 4.2, PAL.aluminum);

  // Bold red cross emblem on prominent upper parapet sign
  box(items, U(0.46), V(0.58), U(0.64), V(0.69), H, H + 6.5, PAL.whitePure);
  redCrossLeft(items, U(0.55), V(0.69), H + 3.2, 0.11, 2.4);

  // Ambulance drop-off canopy on the left front bay
  const cU0 = U(0.09), cU1 = U(0.42), cV0 = V(0.68), cV1 = V(0.93);
  line(items, [cU0 + 0.03, cV1 - 0.03, 0.2], [cU0 + 0.03, cV1 - 0.03, 9.2], PAL.aluminum, 1.6);
  line(items, [cU1 - 0.03, cV1 - 0.03, 0.2], [cU1 - 0.03, cV1 - 0.03, 9.2], PAL.aluminum, 1.6);
  box(items, cU0, cV0, cU1, cV1, 9.0, 10.6, PAL.clinicalWhite);
  band(items, cU0, cV0, cU1, cV1, 9.0, 9.9, teal);
  // Glass sliding entrance doors under canopy
  face(items, [U(0.18), bV1 + 0.005, 1.8, U(0.34), bV1 + 0.005, 1.8, U(0.34), bV1 + 0.005, 8.6, U(0.18), bV1 + 0.005, 8.6], PAL.glassBright, teal, 0.75);

  // Landscaped planters along the front-right edge
  for (const [pu0, pu1] of [[U(0.50), U(0.70)], [U(0.74), U(0.92)]]) {
    box(items, pu0, V(0.76), pu1, V(0.92), 0.15, 2.2, PAL.stone);
    face(items, [pu0 + 0.02, V(0.78), 2.3, pu1 - 0.02, V(0.78), 2.3, pu1 - 0.02, V(0.90), 2.3, pu0 + 0.02, V(0.90), 2.3], PAL.lawn);
    for (let k = 0; k < 3; k++) {
      const fu = lerp(pu0 + 0.05, pu1 - 0.05, k / 2);
      items.push({ d: uvEllipseD(fu, V(0.84), 3.1, 0.04, 0.035, 10), fill: k === 1 ? '#e27d60' : PAL.lawnBright, stroke: shade(PAL.lawn, 0.55), w: 0.45 });
    }
  }
}

/**
 * 6. HOSPITAL (3x3)
 * Multi-wing modern medical center with upper rooftop helipad (circle + H), prominent red cross
 * badge on facade, glass entrance atrium, and emergency wing.
 */
function buildHospital(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 3, 3, PAL.paving, shade(PAL.paving, 0.68));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);
  const accent = v % 2 === 0 ? PAL.teal : '#2563eb';

  // Paved medical campus with perimeter green strips
  face(items, [U(0.03), V(0.03), 0.15, U(0.97), V(0.03), 0.15, U(0.97), V(0.97), 0.15, U(0.03), V(0.97), 0.15], PAL.pavingLight);
  face(items, [U(0.05), V(0.78), 0.2, U(0.28), V(0.78), 0.2, U(0.28), V(0.94), 0.2, U(0.05), V(0.94), 0.2], PAL.lawn, shade(PAL.lawn, 0.7), 0.6);
  face(items, [U(0.74), V(0.78), 0.2, U(0.95), V(0.78), 0.2, U(0.95), V(0.94), 0.2, U(0.74), V(0.94), 0.2], PAL.lawn, shade(PAL.lawn, 0.7), 0.6);

  // Back-left ward wing
  const wingH = 26;
  box(items, U(0.08), V(0.14), U(0.40), V(0.56), 0, wingH, PAL.clinicalWhite);
  band(items, U(0.08), V(0.14), U(0.40), V(0.56), wingH - 2.2, wingH - 0.6, accent);
  windowGrid(items, U(0.08), V(0.14), U(0.40), V(0.56), 4, wingH - 3.5, 4, 4, 3, r, {
    litP: 0.30, wh: 3.8, ww: 0.09,
  });
  roofDeck(items, U(0.08), V(0.14), U(0.40), V(0.56), wingH, PAL.clinicalWhite, '#a8b4bc', 1.8);

  // Tall central clinical tower
  const tU0 = U(0.28), tU1 = U(0.74), tV0 = V(0.10), tV1 = V(0.56);
  const towerH = 50;
  box(items, tU0, tV0, tU1, tV1, 0, towerH, PAL.clinicalWhite);
  band(items, tU0, tV0, tU1, tV1, towerH - 2.6, towerH - 0.5, accent);
  band(items, tU0, tV0, tU1, tV1, 24, 25.4, accent);
  windowGrid(items, tU0, tV0, tU1, tV1, 5, towerH - 4.5, 6, 6, 5, r, {
    litP: 0.32, wh: 4.0, ww: 0.085,
  });
  roofDeck(items, tU0, tV0, tU1, tV1, towerH, PAL.clinicalWhite, '#8a959e', 2.2);

  // Prominent red cross badge on upper tower facade
  redCrossLeft(items, U(0.51), tV1, towerH - 11.5, 0.17, 5.8);

  // Upper rooftop helipad (raised circular pad + yellow safety ring + crisp isometric 'H')
  const hU = U(0.51), hV = V(0.33), hZ = towerH + 3.2;
  cyl(items, hU, hV, 0.44, towerH + 0.4, hZ, '#5b6570', 0.44);
  items.push({ d: uvEllipseD(hU, hV, hZ + 0.1, 0.41, 0.41, 24), fill: '#47515c', stroke: PAL.amber, w: 1.35 });
  items.push({ d: uvEllipseD(hU, hV, hZ + 0.15, 0.34, 0.34, 24), stroke: PAL.whitePure, w: 0.75 });
  // Crisp isometric 'H' in helipad center
  line(items, [hU - 0.13, hV - 0.16, hZ + 0.25], [hU - 0.13, hV + 0.16, hZ + 0.25], PAL.whitePure, 2.2);
  line(items, [hU + 0.13, hV - 0.16, hZ + 0.25], [hU + 0.13, hV + 0.16, hZ + 0.25], PAL.whitePure, 2.2);
  line(items, [hU - 0.13, hV, hZ + 0.25], [hU + 0.13, hV, hZ + 0.25], PAL.whitePure, 2.2);

  // Right ward wing
  box(items, U(0.64), V(0.24), U(0.93), V(0.68), 0, wingH + 4, PAL.clinicalWhite);
  band(items, U(0.64), V(0.24), U(0.93), V(0.68), wingH + 1.8, wingH + 3.4, accent);
  windowGrid(items, U(0.64), V(0.24), U(0.93), V(0.68), 4, wingH + 0.5, 4, 5, 3, r, {
    litP: 0.28, wh: 3.8, ww: 0.085,
  });
  roofDeck(items, U(0.64), V(0.24), U(0.93), V(0.68), wingH + 4, PAL.clinicalWhite, '#a8b4bc', 1.8);

  // Emergency wing (front-left) with red emergency canopy & ambulance bay
  const eU0 = U(0.08), eU1 = U(0.42), eV0 = V(0.54), eV1 = V(0.76);
  box(items, eU0, eV0, eU1, eV1, 0, 14, PAL.clinicalWhite);
  band(items, eU0, eV0, eU1, eV1, 11.4, 13.4, PAL.redCross);
  // Ambulance bay doors
  face(items, [U(0.12), eV1 + 0.004, 0.2, U(0.24), eV1 + 0.004, 0.2, U(0.24), eV1 + 0.004, 8.2, U(0.12), eV1 + 0.004, 8.2], '#374151', PAL.whitePure, 0.65);
  face(items, [U(0.27), eV1 + 0.004, 0.2, U(0.39), eV1 + 0.004, 0.2, U(0.39), eV1 + 0.004, 8.2, U(0.27), eV1 + 0.004, 8.2], '#374151', PAL.whitePure, 0.65);
  // Emergency drop-off canopy
  line(items, [U(0.11), V(0.86), 0.2], [U(0.11), V(0.86), 9.2], PAL.aluminum, 1.4);
  line(items, [U(0.39), V(0.86), 0.2], [U(0.39), V(0.86), 9.2], PAL.aluminum, 1.4);
  box(items, U(0.09), eV1, U(0.41), V(0.88), 9.0, 10.6, PAL.clinicalWhite);
  band(items, U(0.09), eV1, U(0.41), V(0.88), 9.0, 9.9, PAL.redCross);

  // Glass entrance atrium (front-center)
  const aU0 = U(0.42), aU1 = U(0.72), aV0 = V(0.56), aV1 = V(0.84);
  box(items, aU0, aV0, aU1, aV1, 0.2, 19, PAL.glassBright, {
    leftK: 0.80, rightK: 0.94, topK: 1.08, edge: '#345e78',
  });
  for (let i = 1; i <= 4; i++) {
    const mu = lerp(aU0, aU1, i / 5);
    line(items, [mu, aV1 + 0.005, 0.3], [mu, aV1 + 0.005, 19], PAL.clinicalWhite, 0.85);
  }
  for (let i = 1; i <= 3; i++) {
    const mv = lerp(aV0, aV1, i / 4);
    line(items, [aU1 + 0.005, mv, 0.3], [aU1 + 0.005, mv, 19], PAL.clinicalWhite, 0.85);
  }
  line(items, [aU0, aV1 + 0.005, 9.5], [aU1, aV1 + 0.005, 9.5], PAL.clinicalWhite, 1.0);
  // Entrance canopy
  box(items, U(0.47), aV1, U(0.67), V(0.92), 7.5, 8.8, accent);

  // Campus trees
  isoTree(items, U(0.14), V(0.89), 0.2, 0.82, false, r);
  isoTree(items, U(0.86), V(0.86), 0.2, 0.86, false, r);
}

/**
 * 7. POLICE STATION (2x2)
 * Authoritative limestone-and-navy police headquarters with blue beacon dome, wide front steps,
 * blue accent band, and patrol bay.
 */
function buildPoliceStation(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.paving, shade(PAL.paving, 0.68));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);
  const stone = v % 2 === 0 ? PAL.limestone : PAL.stone;

  // Paved station yard & patrol apron
  face(items, [U(0.04), V(0.04), 0.15, U(0.96), V(0.04), 0.15, U(0.96), V(0.96), 0.15, U(0.04), V(0.96), 0.15], PAL.pavingLight);
  face(items, [U(0.62), V(0.56), 0.2, U(0.94), V(0.56), 0.2, U(0.94), V(0.93), 0.2, U(0.62), V(0.93), 0.2], '#81878e', PAL.whitePure, 0.65);

  // Main authoritative limestone-and-navy headquarters block
  const bU0 = U(0.08), bU1 = U(0.68), bV0 = V(0.10), bV1 = V(0.70);
  const H = 26;
  // Heavy navy-stone base plinth
  box(items, bU0 - 0.02, bV0 - 0.02, bU1 + 0.02, bV1 + 0.02, 0, 4.2, PAL.navy);
  box(items, bU0, bV0, bU1, bV1, 4.2, H, stone);
  // Crisp police blue accent band & navy cornice
  band(items, bU0, bV0, bU1, bV1, H - 4.2, H - 2.0, PAL.policeBlue);
  band(items, bU0, bV0, bU1, bV1, H - 2.0, H, PAL.navy);
  windowGrid(items, bU0, bV0, bU1, bV1, 6.2, H - 5.2, 4, 4, 2, r, {
    litP: 0.28, wh: 4.4, ww: 0.085, trim: shade(stone, 1.08),
  });
  roofDeck(items, bU0, bV0, bU1, bV1, H, stone, PAL.slate, 2.4);

  // Blue beacon dome on rooftop communications penthouse
  const pU0 = U(0.24), pU1 = U(0.52), pV0 = V(0.24), pV1 = V(0.52);
  box(items, pU0, pV0, pU1, pV1, H + 0.4, H + 7.2, PAL.navy);
  cyl(items, U(0.38), V(0.38), 0.14, H + 7.2, H + 9.2, PAL.darkMetal, 0.13);
  dome(items, U(0.38), V(0.38), 0.125, H + 9.2, 6.8, PAL.beaconBlue, 4);
  // Subtle bright highlight on beacon dome
  const bTop = P(U(0.36), V(0.36), H + 13.8);
  items.push({ d: circleD(bTop[0], bTop[1], 2.0), fill: '#bae6fd' });
  // Radio antenna beside penthouse
  line(items, [U(0.18), V(0.22), H + 0.5], [U(0.18), V(0.22), H + 15.5], '#cbd5e1', 1.1);

  // Wide front steps & authoritative entrance portal (front-left)
  const eU0 = U(0.20), eU1 = U(0.56);
  box(items, eU0 - 0.05, bV1, eU1 + 0.05, V(0.84), 0, 1.4, shade(stone, 0.90));
  box(items, eU0 - 0.03, bV1, eU1 + 0.03, V(0.80), 1.4, 2.8, stone);
  box(items, eU0 - 0.01, bV1, eU1 + 0.01, V(0.76), 2.8, 4.2, shade(stone, 1.05));
  // Entrance doors & blue shield plaque above
  face(items, [U(0.30), bV1 + 0.006, 4.2, U(0.46), bV1 + 0.006, 4.2, U(0.46), bV1 + 0.006, 13.2, U(0.30), bV1 + 0.006, 13.2], PAL.navy, PAL.whitePure, 0.7);
  box(items, eU0, bV1, eU1, V(0.75), 13.2, 15.4, PAL.policeBlue);
  // Twin blue precinct globe lamps flanking the steps
  for (const lu of [eU0 - 0.03, eU1 + 0.03]) {
    line(items, [lu, V(0.83), 0.2], [lu, V(0.83), 7.2], PAL.darkMetal, 1.2);
    const lp = P(lu, V(0.83), 7.6);
    items.push({ d: circleD(lp[0], lp[1], 2.0), fill: PAL.beaconBlue, stroke: PAL.navy, w: 0.55 });
  }

  // Patrol bay wing on the right
  const gU0 = U(0.66), gU1 = U(0.94), gV0 = V(0.18), gV1 = V(0.60);
  box(items, gU0, gV0, gU1, gV1, 0, 14, stone);
  band(items, gU0, gV0, gU1, gV1, 11.4, 13.6, PAL.policeBlue);
  roofDeck(items, gU0, gV0, gU1, gV1, 14, stone, PAL.slate, 1.5);
  // Twin patrol garage doors on front-left wall of garage wing
  for (const [du0, du1] of [[U(0.69), U(0.79)], [U(0.81), U(0.91)]]) {
    face(items, [du0, gV1 + 0.005, 0.2, du1, gV1 + 0.005, 0.2, du1, gV1 + 0.005, 9.2, du0, gV1 + 0.005, 9.2], '#2c3746', PAL.whitePure, 0.65);
    for (let z = 2.4; z < 8.5; z += 2.2) {
      line(items, [du0, gV1 + 0.007, z], [du1, gV1 + 0.007, z], '#475569', 0.55);
    }
  }
  // Stylized parked patrol cruiser on the patrol bay apron
  box(items, U(0.72), V(0.70), U(0.86), V(0.86), 0.2, 3.0, PAL.whitePure);
  box(items, U(0.73), V(0.73), U(0.85), V(0.82), 3.0, 4.8, PAL.navy);
  box(items, U(0.76), V(0.76), U(0.82), V(0.79), 4.8, 5.6, PAL.beaconBlue);
}

/**
 * 8. FIRE STATION (2x2)
 * Classic red-brick firehouse with twin arched red apparatus bay doors, tall brick hose-drying
 * tower, and yellow/red roof beacon.
 */
function buildFireStation(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.paving, shade(PAL.paving, 0.68));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);
  const brick = v % 2 === 0 ? PAL.brickRed : '#9c3c34';

  // Paved apparatus apron with red/yellow safety striping
  face(items, [U(0.04), V(0.04), 0.15, U(0.96), V(0.04), 0.15, U(0.96), V(0.96), 0.15, U(0.04), V(0.96), 0.15], '#9d988e');
  face(items, [U(0.14), V(0.72), 0.2, U(0.84), V(0.72), 0.2, U(0.84), V(0.94), 0.2, U(0.14), V(0.94), 0.2], '#7f7d78', PAL.amber, 0.75);
  line(items, [U(0.49), V(0.73), 0.25], [U(0.49), V(0.93), 0.25], PAL.amber, 0.85);

  // Tall brick hose-drying tower at the back-right corner
  const tU0 = U(0.68), tU1 = U(0.92), tV0 = V(0.08), tV1 = V(0.32);
  const towerH = 44;
  box(items, tU0, tV0, tU1, tV1, 0, towerH, brick);
  band(items, tU0, tV0, tU1, tV1, towerH - 2.4, towerH, PAL.stone);
  // Tall narrow hose-tower slit windows
  for (const z of [24, 33]) {
    face(items, [U(0.77), tV1 + 0.005, z, U(0.83), tV1 + 0.005, z, U(0.83), tV1 + 0.005, z + 6.5, U(0.77), tV1 + 0.005, z + 6.5], PAL.glass, PAL.stoneWarm, 0.65);
    face(items, [tU1 + 0.005, V(0.17), z, tU1 + 0.005, V(0.23), z, tU1 + 0.005, V(0.23), z + 6.5, tU1 + 0.005, V(0.17), z + 6.5], PAL.glassRight, PAL.stoneWarm, 0.65);
  }
  gable(items, tU0, tV0, tU1, tV1, towerH, 8.5, 'u', PAL.slate, shade(brick, 0.82));

  // Main classic red-brick firehouse hall
  const bU0 = U(0.10), bU1 = U(0.86), bV0 = V(0.20), bV1 = V(0.70);
  const H = 24;
  box(items, bU0 - 0.02, bV0 - 0.02, bU1 + 0.02, bV1 + 0.02, 0, 2.0, PAL.limestone);
  box(items, bU0, bV0, bU1, bV1, 2.0, H, brick);
  // Limestone cornice & second-floor belt course
  band(items, bU0, bV0, bU1, bV1, 13.5, 14.8, PAL.stone);
  band(items, bU0, bV0, bU1, bV1, H - 2.2, H, PAL.stoneWarm);
  // Second-floor dormitory windows
  windowGrid(items, bU0, bV0, bU1, bV1, 15.6, H - 3.0, 4, 3, 1, r, {
    litP: 0.40, wh: 4.5, ww: 0.09, trim: PAL.stoneWarm,
  });
  roofDeck(items, bU0, bV0, bU1, bV1, H, brick, PAL.slate, 2.8);

  // Twin arched red apparatus bay doors on front-left facade (v = bV1)
  for (const [du0, du1] of [[U(0.17), U(0.45)], [U(0.51), U(0.79)]]) {
    const mid = (du0 + du1) / 2;
    const rad = (du1 - du0) / 2;
    // Limestone arch surround
    face(items, [du0 - 0.02, bV1 + 0.004, 0.2, du1 + 0.02, bV1 + 0.004, 0.2, du1 + 0.02, bV1 + 0.004, 9.6, du0 - 0.02, bV1 + 0.004, 9.6], PAL.stoneWarm);
    items.push({ d: uEllipseD(mid, bV1 + 0.005, 9.6, rad + 0.02, 3.6, 16), fill: PAL.stoneWarm, stroke: shade(PAL.stone, 0.5), w: 0.7 });
    // Vivid red arched apparatus door
    face(items, [du0, bV1 + 0.007, 0.2, du1, bV1 + 0.007, 0.2, du1, bV1 + 0.007, 9.4, du0, bV1 + 0.007, 9.4], '#c92a2a', '#5c1414', 0.75);
    items.push({ d: uEllipseD(mid, bV1 + 0.008, 9.4, rad, 3.1, 16), fill: '#c92a2a', stroke: '#5c1414', w: 0.7 });
    // Glass transom panes & door slats
    for (let k = 0; k < 3; k++) {
      const pu0 = lerp(du0 + 0.03, du1 - 0.09, k / 2);
      face(items, [pu0, bV1 + 0.01, 6.4, pu0 + 0.06, bV1 + 0.01, 6.4, pu0 + 0.06, bV1 + 0.01, 8.8, pu0, bV1 + 0.01, 8.8], PAL.lit);
    }
    line(items, [du0 + 0.01, bV1 + 0.01, 3.6], [du1 - 0.01, bV1 + 0.01, 3.6], '#7a1b1b', 0.65);
    line(items, [mid, bV1 + 0.01, 0.2], [mid, bV1 + 0.01, 9.4], '#7a1b1b', 0.75);
  }

  // Yellow/red roof beacon on the front parapet centerpiece
  box(items, U(0.41), V(0.62), U(0.55), V(0.71), H, H + 4.8, PAL.stoneWarm);
  cyl(items, U(0.48), V(0.66), 0.065, H + 4.8, H + 6.4, PAL.darkMetal, 0.06);
  dome(items, U(0.48), V(0.66), 0.06, H + 6.4, 4.2, '#ef4444', 3);
  const bPt = P(U(0.48), V(0.66), H + 9.4);
  items.push({ d: circleD(bPt[0], bPt[1], 2.1), fill: PAL.amber, stroke: '#b91c1c', w: 0.6 });
}

/**
 * 9. POCKET PARK (1x1)
 * Urban mini-park with paved path, central stone fountain/bench, colorful flowerbeds, and
 * stylized layered isometric trees.
 */
function buildPocketPark(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 1, 1, PAL.lawn, shade(PAL.lawn, 0.70));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Crisp stone kerb border
  face(items, [U(0.04), V(0.04), 0.15, U(0.96), V(0.04), 0.15, U(0.96), V(0.96), 0.15, U(0.04), V(0.96), 0.15], PAL.lawnBright, PAL.kerb, 1.1);

  // Crossed paved paths + central circular stone plaza pad
  face(items, [U(0.42), V(0.04), 0.22, U(0.58), V(0.04), 0.22, U(0.58), V(0.96), 0.22, U(0.42), V(0.96), 0.22], PAL.pavingLight);
  face(items, [U(0.04), V(0.42), 0.22, U(0.96), V(0.42), 0.22, U(0.96), V(0.58), 0.22, U(0.04), V(0.58), 0.22], PAL.pavingLight);
  items.push({ d: uvEllipseD(0, 0, 0.28, 0.28, 0.28, 20), fill: PAL.paving, stroke: PAL.kerb, w: 0.75 });

  // Colorful flowerbeds in two opposite quadrants
  const flowers = ['#e0635a', '#f2b84b', '#c572b8', '#f08c4b'];
  const beds = [
    [U(0.12), V(0.64), U(0.36), V(0.88)],
    [U(0.64), V(0.12), U(0.88), V(0.36)],
  ];
  for (let b = 0; b < beds.length; b++) {
    const [bu0, bv0, bu1, bv1] = beds[b];
    face(items, [bu0, bv0, 0.3, bu1, bv0, 0.3, bu1, bv1, 0.3, bu0, bv1, 0.3], '#5c4b3b', PAL.kerb, 0.65);
    for (let i = 0; i < 6; i++) {
      const fu = lerp(bu0 + 0.04, bu1 - 0.04, (i % 3) / 2);
      const fv = lerp(bv0 + 0.05, bv1 - 0.05, Math.floor(i / 3));
      const fc = flowers[(i + b + v) % flowers.length];
      items.push({ d: uvEllipseD(fu, fv, 1.1, 0.036, 0.032, 10), fill: fc, stroke: shade(fc, 0.55), w: 0.4 });
    }
  }

  // Back tree (smallest u + v)
  isoTree(items, U(0.22), V(0.22), 0.2, 0.92, v % 2 === 1, r);

  // Central stone fountain (tiered basin with sparkling blue water)
  cyl(items, 0, 0, 0.17, 0.3, 2.8, PAL.stone, 0.18);
  items.push({ d: uvEllipseD(0, 0, 2.9, 0.145, 0.145, 18), fill: PAL.water, stroke: PAL.stoneWarm, w: 0.65 });
  cyl(items, 0, 0, 0.04, 2.8, 6.2, PAL.stoneWarm, 0.032);
  items.push({ d: uvEllipseD(0, 0, 6.2, 0.08, 0.08, 14), fill: PAL.waterLight, stroke: PAL.stone, w: 0.6 });
  line(items, [0, 0, 6.2], [0, 0, 9.2], '#cbeeff', 1.1);

  // Park benches flanking the fountain
  parkBench(items, U(0.24), V(0.50), 0.25, 'v');
  parkBench(items, U(0.50), V(0.78), 0.25, 'u');

  // Front-right tree (largest u + v)
  isoTree(items, U(0.78), V(0.76), 0.2, 0.84, false, r);
}

/**
 * 10. CIVIC PARK (2x2)
 * Grand civic plaza park with central octagonal gazebo/monument, radiating stone paths,
 * reflective pond, benches, and layered trees.
 */
function buildCivicPark(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.lawn, shade(PAL.lawn, 0.70));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);
  const cu = U(0.50), cv = V(0.50);

  // Inner manicured lawn + stone kerb
  face(items, [U(0.03), V(0.03), 0.15, U(0.97), V(0.03), 0.15, U(0.97), V(0.97), 0.15, U(0.03), V(0.97), 0.15], PAL.lawnBright, PAL.kerb, 1.0);

  // Radiating stone paths (cardinal + diagonal stone plaza)
  face(items, [U(0.45), V(0.03), 0.22, U(0.55), V(0.03), 0.22, U(0.55), V(0.97), 0.22, U(0.45), V(0.97), 0.22], PAL.pavingLight, shade(PAL.paving, 0.78), 0.55);
  face(items, [U(0.03), V(0.45), 0.22, U(0.97), V(0.45), 0.22, U(0.97), V(0.55), 0.22, U(0.03), V(0.55), 0.22], PAL.pavingLight, shade(PAL.paving, 0.78), 0.55);
  items.push({ d: uvEllipseD(cu, cv, 0.28, 0.44, 0.44, 24), fill: PAL.paving, stroke: PAL.kerb, w: 0.85 });

  // Reflective pond in the right-front quadrant
  items.push({ d: uvEllipseD(U(0.75), V(0.26), 0.26, 0.28, 0.22, 20), fill: PAL.kerb, stroke: shade(PAL.stone, 0.65), w: 0.7 });
  items.push({ d: uvEllipseD(U(0.75), V(0.26), 0.30, 0.24, 0.18, 20), fill: PAL.water, stroke: shade(PAL.water, 0.65), w: 0.6 });
  items.push({ d: uvEllipseD(U(0.72), V(0.23), 0.34, 0.13, 0.08, 16), fill: PAL.waterLight });
  // Lily pads on pond
  items.push({ d: uvEllipseD(U(0.81), V(0.30), 0.36, 0.035, 0.028, 10), fill: '#4f9c42' });
  items.push({ d: uvEllipseD(U(0.78), V(0.33), 0.36, 0.028, 0.022, 10), fill: '#5fb04f' });

  // Ornamental flowerbeds in front-left quadrant
  const flowerCols = ['#df6159', '#f0b848', '#b96db5', '#e88b48'];
  face(items, [U(0.14), V(0.64), 0.25, U(0.38), V(0.64), 0.25, U(0.38), V(0.86), 0.25, U(0.14), V(0.86), 0.25], '#634f3d', PAL.kerb, 0.7);
  for (let i = 0; i < 8; i++) {
    const fu = lerp(U(0.18), U(0.34), (i % 4) / 3);
    const fv = lerp(V(0.69), V(0.81), Math.floor(i / 4));
    const fc = flowerCols[(i + v) % flowerCols.length];
    items.push({ d: uvEllipseD(fu, fv, 1.0, 0.035, 0.03, 10), fill: fc });
  }

  // Back-side trees (drawn behind gazebo)
  isoTree(items, U(0.20), V(0.18), 0.2, 1.0, false, r);
  isoTree(items, U(0.32), V(0.26), 0.2, 0.82, true, r);
  isoTree(items, U(0.16), V(0.34), 0.2, 0.86, false, r);

  // Central octagonal gazebo / civic monument
  const gR = 0.25;
  // Stepped octagonal base
  cyl(items, cu, cv, gR + 0.04, 0.3, 2.2, PAL.stone, gR + 0.03);
  cyl(items, cu, cv, gR, 2.2, 4.0, PAL.stoneWarm, gR);
  // 8 slender gazebo columns
  const colPts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    colPts.push([cu + (gR - 0.03) * Math.cos(a), cv + (gR - 0.03) * Math.sin(a)]);
  }
  colPts.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
  for (const [pu, pv] of colPts) {
    line(items, [pu, pv, 4.0], [pu, pv, 15.5], PAL.whitePure, 1.5);
  }
  // Octagonal gazebo cornice & verdigris copper roof
  cyl(items, cu, cv, gR + 0.04, 15.2, 16.8, PAL.stoneWarm, gR + 0.04);
  const roofApex = P(cu, cv, 26.5);
  const octPts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    octPts.push(P(cu + (gR + 0.06) * Math.cos(a), cv + (gR + 0.06) * Math.sin(a), 16.8));
  }
  for (let i = 0; i < 8; i++) {
    const aMid = ((i + 0.5) / 8) * Math.PI * 2;
    const k = 0.78 + 0.34 * (0.5 + 0.5 * Math.cos(aMid - Math.PI * 0.25));
    items.push({ d: polyD([octPts[i], octPts[(i + 1) % 8], roofApex]), fill: shade(PAL.copper, k), stroke: shade(PAL.copper, 0.45), w: 0.7 });
  }
  line(items, [cu, cv, 26.5], [cu, cv, 30.5], PAL.amber, 1.15);

  // Park benches along the radiating paths
  parkBench(items, U(0.32), V(0.56), 0.25, 'u');
  parkBench(items, U(0.68), V(0.56), 0.25, 'u');
  parkBench(items, U(0.56), V(0.76), 0.25, 'v');

  // Front-side trees (drawn in front of gazebo)
  isoTree(items, U(0.76), V(0.76), 0.2, 0.96, false, r);
  isoTree(items, U(0.86), V(0.64), 0.2, 0.80, true, r);
  isoTree(items, U(0.24), V(0.88), 0.2, 0.82, false, r);
}

/**
 * 11. CUSTOMS HOUSE (3x2)
 * Neoclassical stone customs hall with triangular pediment, columns, dual flagpoles, and
 * vehicle inspection canopy.
 */
function buildCustomsHouse(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 3, 2, PAL.paving, shade(PAL.paving, 0.68));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);
  const stone = v % 2 === 0 ? PAL.limestone : PAL.stone;

  // Paved border/port inspection plaza & vehicle lane markings
  face(items, [U(0.03), V(0.04), 0.14, U(0.97), V(0.04), 0.14, U(0.97), V(0.96), 0.14, U(0.03), V(0.96), 0.14], PAL.pavingLight);
  // Inspection roadway strip along the right/front-right side
  face(items, [U(0.66), V(0.06), 0.20, U(0.95), V(0.06), 0.20, U(0.95), V(0.94), 0.20, U(0.66), V(0.94), 0.20], '#7c838a', '#5f666e', 0.65);
  line(items, [U(0.805), V(0.08), 0.25], [U(0.805), V(0.92), 0.25], PAL.amber, 0.85);

  // Neoclassical stone customs hall (left/center 2/3 of footprint)
  const bU0 = U(0.06), bU1 = U(0.62), bV0 = V(0.10), bV1 = V(0.62);
  const H = 25;
  // Rusticated stone plinth
  box(items, bU0 - 0.02, bV0 - 0.02, bU1 + 0.02, bV1 + 0.02, 0, 4.0, shade(stone, 0.86));
  box(items, bU0, bV0, bU1, bV1, 4.0, H, stone);
  band(items, bU0, bV0, bU1, bV1, H - 2.4, H, shade(stone, 1.08));
  band(items, bU0, bV0, bU1, bV1, 13.8, 14.8, shade(stone, 1.04));
  windowGrid(items, bU0, bV0, bU1, bV1, 5.6, H - 3.2, 6, 3, 2, r, {
    litP: 0.25, wh: 4.5, ww: 0.08, trim: shade(stone, 1.08),
  });
  // Hipped/gable slate roof + low stone parapet
  roofDeck(items, bU0, bV0, bU1, bV1, H, stone, PAL.slate, 2.0);
  gable(items, bU0 + 0.06, bV0 + 0.06, bU1 - 0.06, bV1 - 0.06, H + 1.8, 7.5, 'u', PAL.slate, shade(stone, 0.88));

  // Grand neoclassical portico with 6 columns & triangular pediment
  const pU0 = U(0.16), pU1 = U(0.52);
  // Steps
  box(items, pU0 - 0.04, bV1, pU1 + 0.04, V(0.76), 0, 1.4, shade(stone, 0.90));
  box(items, pU0 - 0.02, bV1, pU1 + 0.02, V(0.72), 1.4, 2.8, stone);
  box(items, pU0, bV1, pU1, V(0.68), 2.8, 4.0, shade(stone, 1.04));
  // Recessed bronze entrance doors
  face(items, [U(0.28), bV1 + 0.006, 4.0, U(0.40), bV1 + 0.006, 4.0, U(0.40), bV1 + 0.006, 13.5, U(0.28), bV1 + 0.006, 13.5], PAL.wood, shade(PAL.wood, 0.45), 0.7);
  // 6 classical stone columns
  for (let i = 0; i < 6; i++) {
    const cu = lerp(pU0 + 0.04, pU1 - 0.04, i / 5);
    cyl(items, cu, V(0.66), 0.032, 4.0, 19.2, PAL.stoneWarm, 0.028);
  }
  // Entablature + triangular pediment
  box(items, pU0 - 0.02, bV1, pU1 + 0.02, V(0.70), 19.2, 21.4, PAL.stoneWarm);
  const pedL = P(pU0 - 0.03, V(0.70), 21.4);
  const pedR = P(pU1 + 0.03, V(0.70), 21.4);
  const pedTop = P(U(0.34), V(0.70), 28.5);
  const pedBackTop = P(U(0.34), bV1, 28.5);
  const pedBackR = P(pU1 + 0.03, bV1, 21.4);
  items.push({ d: polyD([pedTop, pedR, pedBackR, pedBackTop]), fill: shade(PAL.slate, 1.04), stroke: shade(PAL.slate, 0.45), w: 0.75 });
  items.push({ d: polyD([pedL, pedR, pedTop]), fill: shade(stone, 0.80), stroke: shade(stone, 0.45), w: 0.85 });
  // Tympanum emblem disc inside pediment
  const tymp = P(U(0.34), V(0.705), 24.0);
  items.push({ d: circleD(tymp[0], tymp[1], 2.2), fill: PAL.amber, stroke: shade(PAL.amber, 0.5), w: 0.55 });

  // Dual flagpoles flanking the grand front steps
  flagpole(items, U(0.12), V(0.84), 0.2, 24, '#1d4ed8', PAL.amber);
  flagpole(items, U(0.56), V(0.84), 0.2, 24, '#0f766e', PAL.whitePure);

  // Vehicle inspection booth & overhead inspection canopy spanning the right lane
  const cU0 = U(0.64), cU1 = U(0.96), cV0 = V(0.28), cV1 = V(0.72);
  // Central customs inspection booth
  box(items, U(0.64), V(0.42), U(0.73), V(0.58), 0.2, 8.8, PAL.stoneWarm);
  face(items, [U(0.65), V(0.584), 3.6, U(0.72), V(0.584), 3.6, U(0.72), V(0.584), 7.6, U(0.65), V(0.584), 7.6], PAL.glassBright);
  // Striped red/white barrier arm across the lane
  line(items, [U(0.73), V(0.56), 3.4], [U(0.92), V(0.56), 3.4], PAL.whitePure, 2.0);
  line(items, [U(0.76), V(0.56), 3.4], [U(0.80), V(0.56), 3.4], PAL.redCross, 2.0);
  line(items, [U(0.85), V(0.56), 3.4], [U(0.89), V(0.56), 3.4], PAL.redCross, 2.0);
  // Canopy support columns
  for (const [pu, pv] of [[cU0 + 0.03, cV0 + 0.03], [cU1 - 0.03, cV0 + 0.03], [cU0 + 0.03, cV1 - 0.03], [cU1 - 0.03, cV1 - 0.03]]) {
    line(items, [pu, pv, 0.2], [pu, pv, 12.2], PAL.darkMetal, 1.8);
  }
  // Overhead inspection canopy roof with civic blue fascia
  box(items, cU0, cV0, cU1, cV1, 12.0, 14.4, PAL.clinicalWhite);
  band(items, cU0, cV0, cU1, cV1, 12.0, 13.4, PAL.policeBlue);
}

/** Map of civic building ID -> scene builder function. */
const BUILDERS = {
  school: buildSchool,
  university: buildUniversity,
  research_lab: buildResearchLab,
  tech_campus: buildTechCampus,
  clinic: buildClinic,
  hospital: buildHospital,
  police_station: buildPoliceStation,
  fire_station: buildFireStation,
  pocket_park: buildPocketPark,
  civic_park: buildCivicPark,
  customs_house: buildCustomsHouse,
};

/* ============================================================================================== *
 * Public Scene, SVG Export, Drawing & Sprite Cache API
 * ============================================================================================== */

/**
 * Build the deterministic isometric SVG scene for a civic/service building.
 * @param {string} buildingId one of CIVIC_SVG_IDS
 * @param {number} [variant=0] deterministic variant seed (0..7)
 * @returns {{w:number,h:number,ax:number,ay:number,items:object[]}|null}
 */
export function civicScene(buildingId, variant = 0) {
  const fn = BUILDERS[buildingId];
  if (!fn) return null;
  const [fw, fh] = CIVIC_FOOTPRINTS[buildingId];
  const v = Math.abs(variant | 0) % 8;
  const idx = CIVIC_SVG_IDS.indexOf(buildingId);
  const r = texRng(3100 + idx * 137 + v * 29);
  const items = [];
  fn(items, v, r);
  const w = (fw + fh) * HALF_W;
  const h = (fw + fh) * HALF_H + TALL;
  const ax = fw * HALF_W;
  const ay = (fw + fh - 1) * HALF_H + TALL;
  return { w, h, ax, ay, items };
}

/**
 * Render a civic scene into a standalone SVG document string (sprite space, y down).
 * @param {{w:number,h:number,ax:number,ay:number,items:object[]}|null} scene
 * @returns {string}
 */
export function civicSceneSvg(scene) {
  if (!scene || !Array.isArray(scene.items)) return '';
  let body = '';
  for (const it of scene.items) {
    const m = it.m ? ` transform="matrix(${it.m.map(f1).join(' ')})"` : '';
    const stroke = it.stroke
      ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round" stroke-linecap="round"`
      : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${m}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/** Whether the synchronous Path2D + canvas backend is available (browser). */
export function civicSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/**
 * Draw a civic scene onto a sprite 2D context (origin = anchor). Returns false without Path2D.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{w:number,h:number,ax:number,ay:number,items:object[]}|null} scene
 * @returns {boolean}
 */
export function drawCivicScene(ctx, scene) {
  if (!civicSvgReady() || !scene) return false;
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

/** Sprite cache keyed by "buildingId|variant". */
const sprites = new Map();

/**
 * Build or fetch the cached synchronous vector sprite for a civic building.
 * Returns null when Path2D/document is unavailable or buildingId is unknown.
 * @param {string} buildingId
 * @param {number} [variant=0]
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorCivicSprite(buildingId, variant = 0) {
  if (!civicSvgReady() || !BUILDERS[buildingId]) return null;
  const v = Math.abs(variant | 0) % 8;
  const key = `${buildingId}|${v}`;
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = civicScene(buildingId, v);
    if (!scene) return null;
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawCivicScene(ctx, scene));
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the civic sprite cache. */
export function clearCivicSprites() {
  sprites.clear();
}

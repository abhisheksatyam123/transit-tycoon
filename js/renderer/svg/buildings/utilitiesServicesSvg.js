/**
 * Pure-code isometric SVG buildings for Utilities (`utilities`) and Public Services (`services`).
 *
 * Every building is authored as a deterministic isometric SVG scene in sprite space
 * (origin = front-most tile centre, y up = negative) and rasterised synchronously with
 * `new Path2D(d)` into a cached sprite canvas (`sprites/canvas.js` `makeSprite`), matching
 * `svg/civicSvg.js` — zero raster images, zero `<img>` decoding, and zero per-frame path
 * construction.
 *
 * Covers 8 buildings across 2 categories:
 *   Utilities: solar_plant (2×2), wind_turbine (1×1), water_tower (1×1), recycling_plant (2×2)
 *   Services:  fire_station (2×2), police_hq (2×2), post_office (1×1), city_hall (3×2)
 */
import { HALF_W, HALF_H, TILE_W, TILE_H } from '../../iso.js';
import { makeSprite } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';

/** Sprite headroom above the back-most tile corner (fits wind turbine & City Hall finial). */
export const TALL = 128;

/** Ordered frozen list of all 8 Utilities & Public Services building IDs. */
export const UTILITIES_SERVICES_IDS = Object.freeze([
  'solar_plant',
  'wind_turbine',
  'water_tower',
  'recycling_plant',
  'fire_station',
  'police_hq',
  'post_office',
  'city_hall',
]);

/** Frozen metadata catalog for all 8 Utilities & Public Services buildings. */
export const UTILITIES_SERVICES_META = Object.freeze({
  solar_plant: Object.freeze({
    id: 'solar_plant',
    name: 'Solar Power Plant',
    category: 'utilities',
    w: 2,
    h: 2,
    desc: 'Tilted deep-blue photovoltaic solar panel arrays in crisp aluminum frames, transformer substation, battery storage cabinets & chain-link perimeter.',
  }),
  wind_turbine: Object.freeze({
    id: 'wind_turbine',
    name: 'Wind Turbine',
    category: 'utilities',
    w: 1,
    h: 1,
    desc: 'Tall sleek tapered white wind turbine tower with hub nacelle, 3 angled aerodynamic blades, concrete foundation pad & access path.',
  }),
  water_tower: Object.freeze({
    id: 'water_tower',
    name: 'Municipal Water Tower',
    category: 'utilities',
    w: 1,
    h: 1,
    desc: 'Classic elevated steel-lattice municipal water tower with banded cylindrical tank, conical roof, ladder & brick pump house below.',
  }),
  recycling_plant: Object.freeze({
    id: 'recycling_plant',
    name: 'Recycling Center',
    category: 'utilities',
    w: 2,
    h: 2,
    desc: 'Modern eco-industrial sorting facility with green roof, bright sorting bay doors, conveyor chute, baled recycling stacks & clean filtered exhaust stack.',
  }),
  fire_station: Object.freeze({
    id: 'fire_station',
    name: 'Metropolitan Fire Station',
    category: 'services',
    w: 2,
    h: 2,
    desc: 'Red-brick & glass metropolitan firehouse with twin arched red apparatus bay doors, parked red fire engine nose peeking out, brick hose-drying tower & apron.',
  }),
  police_hq: Object.freeze({
    id: 'police_hq',
    name: 'Police Headquarters',
    category: 'services',
    w: 2,
    h: 2,
    desc: 'Crisp limestone & cobalt-blue glass police headquarters with columned badge entrance, blue accent lightbar trim & rooftop helipad (H).',
  }),
  post_office: Object.freeze({
    id: 'post_office',
    name: 'Heritage Post Office',
    category: 'services',
    w: 1,
    h: 1,
    desc: 'Heritage stone-and-brick post office with arched windows, clock pediment, red/blue mail drop boxes & delivery bay.',
  }),
  city_hall: Object.freeze({
    id: 'city_hall',
    name: 'City Hall',
    category: 'services',
    w: 3,
    h: 2,
    desc: 'Grand municipal City Hall with wide ceremonial granite steps, classical portico columns, symmetrical limestone wings, domed council chamber & golden finial.',
  }),
});

/** Harmonised muted-modern architectural & utility palette. */
const PAL = {
  // Ground & paving
  lawn: '#689948',
  lawnBright: '#7aad56',
  lawnDark: '#4d7535',
  gravel: '#b8b2a5',
  paving: '#b9b3a7',
  pavingLight: '#cfc9bc',
  pavingDark: '#8f897d',
  asphalt: '#4d545e',
  concrete: '#a8aeb4',
  concreteLight: '#c6ccd1',
  concreteDark: '#7b828a',
  kerb: '#ded9ce',
  // Masonry, stone & metals
  brick: '#a84a3d',
  brickWarm: '#b85a48',
  brickDark: '#7d342b',
  limestone: '#ddd6c7',
  limestoneLight: '#ece6da',
  granite: '#9a968f',
  graniteLight: '#bbb6ad',
  white: '#eef2f5',
  whitePure: '#f8fafc',
  aluminum: '#cfd7df',
  steel: '#7d8a96',
  steelLight: '#a6b3bf',
  steelDark: '#3f4852',
  iron: '#283038',
  // Roofs & domes
  slate: '#475462',
  slateDark: '#343f4b',
  copperDome: '#599688',
  copperLight: '#76b3a5',
  greenRoof: '#528f48',
  greenRoofHi: '#6aad5c',
  // Photovoltaic & glass
  solarDeep: '#1a3663',
  solarMid: '#244b85',
  solarGlint: '#5f8fd1',
  glassDark: '#2c445c',
  glassMid: '#3d5e7a',
  cobaltGlass: '#26599c',
  cobaltBright: '#4785cc',
  skyGlass: '#72b4d9',
  litWarm: '#f4ce7c',
  // Service & utility accents
  fireRed: '#cc2929',
  fireRedBright: '#e63939',
  policeBlue: '#2563eb',
  beaconCyan: '#38bdf8',
  waterBlue: '#4f8db8',
  waterBand: '#2e5d82',
  ecoGreen: '#2e9e5b',
  plasticAmber: '#e6a825',
  cardboard: '#b88c5a',
  gold: '#e6b83c',
  goldBright: '#fce16b',
  wood: '#754e32',
  clockCream: '#fcf6df',
  postBlue: '#255399',
  postRed: '#c72c2c',
  hazardYellow: '#eab308',
};

/** SVG coordinate rounding to 0.1px. */
const f1 = (n) => Math.round(n * 10) / 10;

/** Linear interpolation. */
const lerp = (a, b, t) => a + (b - a) * t;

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

/** Push a filled polygon face with optional crisp outline. */
function face(items, flat, fill, outline = null, w = 0.8) {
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

/** Screen-space circle as two SVG arcs (Path2D friendly). */
function circleD(cx, cy, r) {
  return `M${f1(cx - r)} ${f1(cy)}A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx + r)} ${f1(cy)}`
    + `A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx - r)} ${f1(cy)}Z`;
}

/** Axis-aligned isometric box: left darkest (0.74), right mid (0.88), roof light (1.10). */
function box(items, u0, v0, u1, v1, z0, z1, color, opts = {}) {
  const edge = opts.edge || shade(color, 0.45);
  const w = opts.w ?? 0.8;
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, opts.leftK ?? 0.74), edge, w);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, opts.rightK ?? 0.88), edge, w);
  if (opts.top !== false) {
    face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], shade(color, opts.topK ?? 1.10), edge, w);
  }
}

/** Proud horizontal band / cornice wrapping both visible faces. */
function band(items, u0, v0, u1, v1, z0, z1, color) {
  const e = shade(color, 0.48);
  face(items, [u0, v1 + 0.006, z0, u1, v1 + 0.006, z0, u1, v1 + 0.006, z1, u0, v1 + 0.006, z1], shade(color, 0.78), e, 0.65);
  face(items, [u1 + 0.006, v0, z0, u1 + 0.006, v1, z0, u1 + 0.006, v1, z1, u1 + 0.006, v0, z1], shade(color, 0.92), e, 0.65);
}

/** Pitched gable roof with optional overhang. */
function gable(items, u0, v0, u1, v1, z, rh, ridge, color, gableColor = null) {
  const o = 0.03;
  const ru0 = u0 - o, ru1 = u1 + o, rv0 = v0 - o, rv1 = v1 + o;
  const e = shade(color, 0.42);
  const gCol = gableColor || shade(color, 0.78);
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [ru0, rv0, z, ru1, rv0, z, ru1, vm, z + rh, ru0, vm, z + rh], shade(color, 1.12), e, 0.8);
    face(items, [ru0, vm, z + rh, ru1, vm, z + rh, ru1, rv1, z, ru0, rv1, z], shade(color, 0.88), e, 0.8);
    face(items, [u1, v0, z, u1, v1, z, u1, vm, z + rh], gCol, shade(gCol, 0.48), 0.75);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [ru0, rv0, z, um, rv0, z + rh, um, rv1, z + rh, ru0, rv1, z], shade(color, 1.10), e, 0.8);
    face(items, [um, rv0, z + rh, ru1, rv0, z, ru1, rv1, z, um, rv1, z + rh], shade(color, 0.90), e, 0.8);
    face(items, [u0, v1, z, u1, v1, z, um, v1, z + rh], gCol, shade(gCol, 0.48), 0.75);
  }
}

/** Hipped / mansard frustum roof. */
function hipRoof(items, u0, v0, u1, v1, z0, z1, insetU, insetV, color) {
  const e = shade(color, 0.42);
  const iu0 = u0 + insetU, iu1 = u1 - insetU;
  const iv0 = v0 + insetV, iv1 = v1 - insetV;
  // Back slopes
  face(items, [u0, v0, z0, u1, v0, z0, iu1, iv0, z1, iu0, iv0, z1], shade(color, 1.06), e, 0.7);
  face(items, [u0, v0, z0, u0, v1, z0, iu0, iv1, z1, iu0, iv0, z1], shade(color, 0.96), e, 0.7);
  // Front-left & front-right slopes
  face(items, [u0, v1, z0, u1, v1, z0, iu1, iv1, z1, iu0, iv1, z1], shade(color, 0.78), e, 0.8);
  face(items, [u1, v0, z0, u1, v1, z0, iu1, iv1, z1, iu1, iv0, z1], shade(color, 0.92), e, 0.8);
  // Flat crown
  face(items, [iu0, iv0, z1, iu1, iv0, z1, iu1, iv1, z1, iu0, iv1, z1], shade(color, 1.12), e, 0.75);
}

/** Vertical cylinder / frustum with shaded left and sunlit right halves + optional top cap. */
function cyl(items, u, v, r0, z0, z1, color, r1 = r0, opts = {}) {
  const e = opts.edge || shade(color, 0.44);
  const w = opts.w ?? 0.75;
  const segs = opts.segs ?? 8;
  const arc = (a0, a1, rad, z) => {
    const out = [];
    for (let i = 0; i <= segs; i++) {
      const t = ((a0 + (a1 - a0) * (i / segs)) * Math.PI) / 180;
      out.push(u + rad * Math.cos(t), v + rad * Math.sin(t), z);
    }
    return out;
  };
  const rb = arc(-45, 45, r0, z0);
  const rt = arc(45, -45, r1, z1);
  face(items, [...rb, ...rt], shade(color, opts.rightK ?? 0.92), e, w);
  const lb = arc(45, 135, r0, z0);
  const lt = arc(135, 45, r1, z1);
  face(items, [...lb, ...lt], shade(color, opts.leftK ?? 0.72), e, w);
  if (opts.top !== false && r1 > 0.005) {
    items.push({ d: uvEllipseD(u, v, z1, r1, r1, 20), fill: shade(color, opts.topK ?? 1.12), stroke: e, w });
  }
}

/** Rectangular window grid on left (v = v1) and/or right (u = u1) walls. */
function windowGrid(items, u0, v0, u1, v1, z0, z1, nU, nV, floors, opts = {}) {
  const glassL = opts.glassL || PAL.glassDark;
  const glassR = opts.glassR || PAL.glassMid;
  const lit = opts.lit || PAL.litWarm;
  const trim = opts.trim || null;
  const wFrac = opts.wFrac ?? 0.52;
  const hFrac = opts.hFrac ?? 0.56;
  const floorH = (z1 - z0) / floors;

  if (nU > 0) {
    const du = (u1 - u0) / nU;
    for (let f = 0; f < floors; f++) {
      const wz0 = z0 + f * floorH + floorH * (1 - hFrac) * 0.5;
      const wz1 = wz0 + floorH * hFrac;
      for (let i = 0; i < nU; i++) {
        const wu0 = u0 + i * du + du * (1 - wFrac) * 0.5;
        const wu1 = wu0 + du * wFrac;
        const isLit = opts.litMod && ((i * 3 + f * 5) % opts.litMod === 0);
        const col = isLit ? lit : glassL;
        face(items, [wu0, v1 + 0.006, wz0, wu1, v1 + 0.006, wz0, wu1, v1 + 0.006, wz1, wu0, v1 + 0.006, wz1], col, trim || shade(col, 0.55), 0.55);
      }
    }
  }
  if (nV > 0) {
    const dv = (v1 - v0) / nV;
    for (let f = 0; f < floors; f++) {
      const wz0 = z0 + f * floorH + floorH * (1 - hFrac) * 0.5;
      const wz1 = wz0 + floorH * hFrac;
      for (let j = 0; j < nV; j++) {
        const wv0 = v0 + j * dv + dv * (1 - wFrac) * 0.5;
        const wv1 = wv0 + dv * wFrac;
        const isLit = opts.litMod && ((j * 5 + f * 3 + 1) % opts.litMod === 0);
        const col = isLit ? lit : glassR;
        face(items, [u1 + 0.006, wv0, wz0, u1 + 0.006, wv1, wz0, u1 + 0.006, wv1, wz1, u1 + 0.006, wv0, wz1], col, trim || shade(col, 0.55), 0.55);
      }
    }
  }
}

/** Arched window or doorway on left wall (v = const). */
function archedOpeningLeft(items, uCenter, v, z0, z1, halfW, fill, trim) {
  const archBase = z1 - (z1 - z0) * 0.28;
  const pts = [P(uCenter - halfW, v, z0), P(uCenter + halfW, v, z0)];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    pts.push(P(uCenter + Math.cos(a) * halfW, v, archBase + Math.sin(a) * (z1 - archBase)));
  }
  items.push({ d: polyD(pts), fill, stroke: trim, w: 0.7 });
}

/** Arched window or doorway on right wall (u = const). */
function archedOpeningRight(items, u, vCenter, z0, z1, halfW, fill, trim) {
  const archBase = z1 - (z1 - z0) * 0.28;
  const pts = [P(u, vCenter - halfW, z0), P(u, vCenter + halfW, z0)];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    pts.push(P(u, vCenter + Math.cos(a) * halfW, archBase + Math.sin(a) * (z1 - archBase)));
  }
  items.push({ d: polyD(pts), fill, stroke: trim, w: 0.7 });
}

/** Ornamental plaza tree (compact multi-lobe canopy + trunk). */
function tree(items, u, v, z, r = 0.14, h = 11) {
  line(items, [u, v, z], [u, v, z + h * 0.45], PAL.wood, 1.8);
  const c0 = P(u, v, z + h * 0.65);
  const c1 = P(u - r * 0.35, v + r * 0.25, z + h * 0.56);
  const c2 = P(u + r * 0.32, v - r * 0.22, z + h * 0.78);
  items.push({ d: circleD(c1[0], c1[1], r * 26), fill: PAL.lawnDark, stroke: shade(PAL.lawnDark, 0.55), w: 0.6 });
  items.push({ d: circleD(c0[0], c0[1], r * 30), fill: PAL.lawn, stroke: shade(PAL.lawn, 0.55), w: 0.6 });
  items.push({ d: circleD(c2[0], c2[1], r * 20), fill: PAL.lawnBright });
}

/** Ground plot diamond for a [fw, fh] footprint anchored at front-most tile (0, 0). */
function groundPlot(items, fw, fh, fill, borderColor = null) {
  const u0 = -(fw - 1) - 0.48;
  const u1 = 0.48;
  const v0 = -(fh - 1) - 0.48;
  const v1 = 0.48;
  face(items, [u0, v0, 0, u1, v0, 0, u1, v1, 0, u0, v1, 0], fill, borderColor || shade(fill, 0.72), 0.75);
  return { u0, u1, v0, v1 };
}

/* ============================================================================================== *
 * 1. SOLAR POWER PLANT (solar_plant, utilities, 2×2)
 * ============================================================================================== */

function buildSolarPlant(items) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.gravel, PAL.pavingDark);
  // Inner paved utility apron & service lane
  face(items, [u0 + 0.08, v0 + 0.08, 0.2, u1 - 0.08, v0 + 0.08, 0.2, u1 - 0.08, v1 - 0.08, 0.2, u0 + 0.08, v1 - 0.08, 0.2], PAL.pavingLight, PAL.pavingDark, 0.6);
  face(items, [-0.30, v0 + 0.10, 0.3, 0.38, v0 + 0.10, 0.3, 0.38, v1 - 0.10, 0.3, -0.30, v1 - 0.10, 0.3], PAL.concrete, PAL.concreteDark, 0.55);

  // Back chain-link perimeter fence (along u = u0 + 0.05 and v = v0 + 0.05)
  const fz = 6.5;
  const fu0 = u0 + 0.04, fu1 = u1 - 0.04, fv0 = v0 + 0.04, fv1 = v1 - 0.04;
  line(items, [fu0, fv0, fz], [fu1, fv0, fz], PAL.steelLight, 0.9);
  line(items, [fu0, fv0, fz * 0.5], [fu1, fv0, fz * 0.5], PAL.steel, 0.6);
  line(items, [fu0, fv0, fz], [fu0, fv1, fz], PAL.steelLight, 0.9);
  line(items, [fu0, fv0, fz * 0.5], [fu0, fv1, fz * 0.5], PAL.steel, 0.6);
  for (let i = 0; i <= 5; i++) {
    const pu = lerp(fu0, fu1, i / 5);
    const pv = lerp(fv0, fv1, i / 5);
    line(items, [pu, fv0, 0.2], [pu, fv0, fz + 0.8], PAL.steelDark, 0.9);
    line(items, [fu0, pv, 0.2], [fu0, pv, fz + 0.8], PAL.steelDark, 0.9);
  }

  // Transformer substation in back-left corner
  box(items, -1.36, -1.36, -0.78, -0.82, 0.3, 1.8, PAL.concreteDark, { w: 0.65 });
  box(items, -1.30, -1.30, -0.88, -0.90, 1.8, 12.5, PAL.steel, { w: 0.75 });
  band(items, -1.30, -1.30, -0.88, -0.90, 3.0, 4.4, PAL.hazardYellow);
  // Cooling fins on substation front-right face
  for (let i = 0; i < 4; i++) {
    const fv = lerp(-1.26, -0.94, i / 3);
    line(items, [-0.87, fv, 3.2], [-0.87, fv, 11.4], PAL.steelDark, 1.1);
  }
  // High-voltage ceramic insulator bushings & overhead busbar
  for (const [bu, bv] of [[-1.20, -1.16], [-1.08, -1.16], [-0.96, -1.16]]) {
    cyl(items, bu, bv, 0.032, 12.5, 18.5, PAL.white, 0.024, { w: 0.55, segs: 6 });
    line(items, [bu, bv, 18.5], [bu, bv, 20.5], PAL.gold, 1.0);
  }
  line(items, [-1.20, -1.16, 20.2], [-0.96, -1.16, 20.2], PAL.steelDark, 0.9);

  // Battery Energy Storage System (BESS) cabinets along back-right
  for (let i = 0; i < 3; i++) {
    const bv0 = -1.30 + i * 0.34;
    const bv1 = bv0 + 0.28;
    box(items, -0.18, bv0, 0.30, bv1, 0.4, 11.0, PAL.white, { w: 0.7 });
    // Blue/green charge LED indicator & vent louvres
    face(items, [0.306, bv0 + 0.05, 8.2, 0.306, bv0 + 0.13, 8.2, 0.306, bv0 + 0.13, 9.6, 0.306, bv0 + 0.05, 9.6], PAL.ecoGreen, PAL.steelDark, 0.45);
    line(items, [0.306, bv0 + 0.17, 3.0], [0.306, bv0 + 0.24, 3.0], PAL.steelDark, 0.8);
    line(items, [0.306, bv0 + 0.17, 5.0], [0.306, bv0 + 0.24, 5.0], PAL.steelDark, 0.8);
    line(items, [0.306, bv0 + 0.17, 7.0], [0.306, bv0 + 0.24, 7.0], PAL.steelDark, 0.8);
  }

  // Tilted deep-blue photovoltaic solar panel arrays in crisp aluminum frames (3 rows × 2 cols)
  const panelRows = [
    { u0: -1.32, u1: -0.92, v0: -0.62, v1: 0.32 },
    { u0: -0.78, u1: -0.38, v0: -0.62, v1: 0.32 },
    { u0: -0.22, u1: 0.24, v0: -0.16, v1: 0.34 },
  ];
  for (const row of panelRows) {
    const midV = (row.v0 + row.v1) * 0.5;
    const subs = (row.v1 - row.v0) > 0.65
      ? [[row.v0, midV - 0.04], [midV + 0.04, row.v1]]
      : [[row.v0, row.v1]];
    for (const [sv0, sv1] of subs) {
      // Aluminum support stanchions
      line(items, [row.u0 + 0.06, sv0 + 0.06, 0.3], [row.u0 + 0.06, sv0 + 0.06, 9.8], PAL.steelDark, 1.3);
      line(items, [row.u0 + 0.06, sv1 - 0.06, 0.3], [row.u0 + 0.06, sv1 - 0.06, 9.8], PAL.steelDark, 1.3);
      line(items, [row.u1 - 0.05, sv0 + 0.06, 0.3], [row.u1 - 0.05, sv0 + 0.06, 3.6], PAL.steelDark, 1.2);
      line(items, [row.u1 - 0.05, sv1 - 0.06, 0.3], [row.u1 - 0.05, sv1 - 0.06, 3.6], PAL.steelDark, 1.2);
      // Crisp aluminum panel frame backing
      face(items, [
        row.u0, sv0, 10.6,
        row.u1, sv0, 3.4,
        row.u1, sv1, 3.4,
        row.u0, sv1, 10.6,
      ], PAL.aluminum, PAL.steelDark, 0.9);
      // Deep-blue photovoltaic cell glass inset
      const pad = 0.025;
      face(items, [
        row.u0 + pad, sv0 + pad, 10.3,
        row.u1 - pad, sv0 + pad, 3.7,
        row.u1 - pad, sv1 - pad, 3.7,
        row.u0 + pad, sv1 - pad, 10.3,
      ], PAL.solarDeep, PAL.aluminum, 0.65);
      // Diagonal sky-reflection glint stripe
      face(items, [
        lerp(row.u0, row.u1, 0.16), sv0 + pad, 9.2,
        lerp(row.u0, row.u1, 0.42), sv0 + pad, 7.4,
        lerp(row.u0, row.u1, 0.42), sv1 - pad, 7.4,
        lerp(row.u0, row.u1, 0.16), sv1 - pad, 9.2,
      ], PAL.solarMid);
      // Silver photovoltaic cell grid lines
      for (const t of [0.33, 0.67]) {
        const gu = lerp(row.u0 + pad, row.u1 - pad, t);
        const gz = lerp(10.3, 3.7, t);
        line(items, [gu, sv0 + pad, gz], [gu, sv1 - pad, gz], PAL.solarGlint, 0.55);
      }
      for (const s of [0.25, 0.5, 0.75]) {
        const gv = lerp(sv0 + pad, sv1 - pad, s);
        line(items, [row.u0 + pad, gv, 10.3], [row.u1 - pad, gv, 3.7], PAL.solarGlint, 0.55);
      }
    }
  }

  // Front chain-link perimeter fence with open-style steel entry gate
  line(items, [fu0, fv1, fz], [fu1, fv1, fz], PAL.steelLight, 0.85);
  line(items, [fu0, fv1, fz * 0.5], [fu1, fv1, fz * 0.5], PAL.steel, 0.55);
  line(items, [fu1, fv0, fz], [fu1, -0.20, fz], PAL.steelLight, 0.85);
  line(items, [fu1, 0.18, fz], [fu1, fv1, fz], PAL.steelLight, 0.85);
  for (let i = 0; i <= 5; i++) {
    const pu = lerp(fu0, fu1, i / 5);
    line(items, [pu, fv1, 0.2], [pu, fv1, fz + 0.8], PAL.steelDark, 0.85);
  }
  for (const pv of [fv0, -0.82, -0.20, 0.18, fv1]) {
    line(items, [fu1, pv, 0.2], [fu1, pv, fz + 0.8], PAL.steelDark, 0.9);
  }
}

/* ============================================================================================== *
 * 2. WIND TURBINE (wind_turbine, utilities, 1×1)
 * ============================================================================================== */

function buildWindTurbine(items) {
  groundPlot(items, 1, 1, PAL.lawn, PAL.lawnDark);
  // Subtle meadow highlight & gravel access path from front-right edge
  face(items, [-0.42, -0.42, 0.1, 0.42, -0.42, 0.1, 0.42, 0.42, 0.1, -0.42, 0.42, 0.1], PAL.lawnBright);
  face(items, [0.02, -0.09, 0.2, 0.48, -0.09, 0.2, 0.48, 0.11, 0.2, 0.02, 0.11, 0.2], PAL.gravel, PAL.pavingDark, 0.6);

  // Poured concrete circular foundation pad + bolt ring
  cyl(items, 0, 0, 0.25, 0.2, 2.8, PAL.concreteLight, 0.24, { w: 0.75, segs: 10 });
  items.push({ d: uvEllipseD(0, 0, 2.9, 0.17, 0.17, 16), fill: PAL.concrete, stroke: PAL.steelDark, w: 0.65 });

  // Ground-level electrical inverter cabinet beside tower base
  box(items, -0.34, -0.26, -0.18, -0.10, 0.3, 6.2, PAL.concreteLight, { w: 0.65 });
  face(items, [-0.175, -0.22, 4.0, -0.175, -0.15, 4.0, -0.175, -0.15, 5.2, -0.175, -0.22, 5.2], PAL.ecoGreen, PAL.steelDark, 0.45);

  // Tall sleek tapered white steel tower (3 stacked frustums for subtle flange rings)
  cyl(items, 0, 0, 0.13, 2.8, 28, PAL.white, 0.105, { top: false, w: 0.75 });
  cyl(items, 0, 0, 0.105, 28, 54, PAL.white, 0.082, { top: false, w: 0.75 });
  cyl(items, 0, 0, 0.082, 54, 76, PAL.white, 0.064, { top: true, w: 0.75 });

  // Maintenance door at tower base (front-right facing)
  face(items, [0.10, -0.05, 3.0, 0.10, 0.05, 3.0, 0.10, 0.05, 8.8, 0.10, -0.05, 8.8], PAL.steelDark, PAL.aluminum, 0.6);
  // Subtle tower seam bands
  items.push({ d: uvEllipseD(0, 0, 28, 0.106, 0.106, 16), fill: 'none', stroke: PAL.steel, w: 0.6 });
  items.push({ d: uvEllipseD(0, 0, 54, 0.083, 0.083, 16), fill: 'none', stroke: PAL.steel, w: 0.6 });

  // Sleek hub nacelle housing atop tower
  box(items, -0.12, -0.08, 0.16, 0.08, 74.5, 82.5, PAL.white, { w: 0.75 });
  // Rear cooling vent & red aviation warning light on nacelle top
  face(items, [-0.10, -0.06, 82.7, -0.01, -0.06, 82.7, -0.01, 0.06, 82.7, -0.10, 0.06, 82.7], PAL.steelLight, PAL.steelDark, 0.5);
  line(items, [-0.06, 0, 82.5], [-0.06, 0, 86.0], PAL.steelDark, 1.0);
  const beaconPt = P(-0.06, 0, 86.5);
  items.push({ d: circleD(beaconPt[0], beaconPt[1], 1.7), fill: PAL.fireRedBright, stroke: PAL.brickDark, w: 0.5 });

  // Rotor hub centre in sprite screen space (projecting forward along +u)
  const hub = P(0.19, 0, 78.5);
  const hx = hub[0], hy = hub[1];

  // 3 angled aerodynamic blades (120° apart, kept cleanly within 64px sprite width)
  const bladeAngles = [-98, 22, 142];
  const bladeLen = 28;
  for (const deg of bladeAngles) {
    const rad = (deg * Math.PI) / 180;
    const dx = Math.cos(rad), dy = Math.sin(rad);
    const nx = -dy, ny = dx; // perpendicular
    const pRootA = [hx + nx * 2.1, hy + ny * 2.1];
    const pRootB = [hx - nx * 1.4, hy - ny * 1.4];
    const pMidA = [hx + dx * 10 + nx * 2.8, hy + dy * 10 + ny * 2.8];
    const pMidB = [hx + dx * 10 - nx * 1.1, hy + dy * 10 - ny * 1.1];
    const pTip = [hx + dx * bladeLen, hy + dy * bladeLen];
    items.push({
      d: polyD([pRootA, pMidA, pTip, pMidB, pRootB]),
      fill: PAL.whitePure,
      stroke: PAL.steelDark,
      w: 0.75,
    });
    // Shaded trailing edge ridge
    items.push({
      d: polyD([pRootB, pMidB, pTip]),
      fill: PAL.aluminum,
    });
    // Aviation red safety tip stripe
    const pStripeA = [hx + dx * (bladeLen - 5.5) + nx * 0.9, hy + dy * (bladeLen - 5.5) + ny * 0.9];
    const pStripeB = [hx + dx * (bladeLen - 5.5) - nx * 0.6, hy + dy * (bladeLen - 5.5) - ny * 0.6];
    items.push({
      d: polyD([pStripeA, pTip, pStripeB]),
      fill: PAL.fireRed,
      stroke: PAL.brickDark,
      w: 0.45,
    });
  }

  // Conical white nose spinner over blade roots
  items.push({ d: circleD(hx, hy, 4.1), fill: PAL.whitePure, stroke: PAL.steelDark, w: 0.85 });
  items.push({ d: circleD(hx + 1.0, hy - 0.8, 1.8), fill: PAL.aluminum });
}

/* ============================================================================================== *
 * 3. MUNICIPAL WATER TOWER (water_tower, utilities, 1×1)
 * ============================================================================================== */

function buildWaterTower(items) {
  groundPlot(items, 1, 1, PAL.paving, PAL.pavingDark);
  // Concrete utility pad & subtle green perimeter strip
  face(items, [-0.44, -0.44, 0.15, 0.44, -0.44, 0.15, 0.44, 0.44, 0.15, -0.44, 0.44, 0.15], PAL.concreteLight, PAL.concreteDark, 0.65);

  // Brick pump house tucked underneath the steel lattice legs
  box(items, -0.22, -0.22, 0.22, 0.22, 0.2, 14.5, PAL.brick, { w: 0.75 });
  band(items, -0.23, -0.23, 0.23, 0.23, 13.5, 15.2, PAL.limestone);
  // Steel service door & louvered vent on pump house
  face(items, [-0.08, 0.226, 0.5, 0.08, 0.226, 0.5, 0.08, 0.226, 9.5, -0.08, 0.226, 9.5], PAL.steelDark, PAL.limestone, 0.6);
  face(items, [0.226, -0.10, 5.5, 0.226, 0.10, 5.5, 0.226, 0.10, 10.5, 0.226, -0.10, 10.5], PAL.glassDark, PAL.limestone, 0.55);

  // 4 concrete leg footings + angled steel lattice legs rising from z=1 to z=47
  const legs = [
    { bu: -0.34, bv: -0.34, tu: -0.22, tv: -0.22 }, // back
    { bu: -0.34, bv: 0.34, tu: -0.22, tv: 0.22 },   // left
    { bu: 0.34, bv: -0.34, tu: 0.22, tv: -0.22 },   // right
    { bu: 0.34, bv: 0.34, tu: 0.22, tv: 0.22 },     // front
  ];
  for (const l of legs) {
    box(items, l.bu - 0.05, l.bv - 0.05, l.bu + 0.05, l.bv + 0.05, 0.2, 3.0, PAL.concreteDark, { w: 0.55 });
  }

  // Central vertical riser standpipe from pump house into tank bottom
  cyl(items, 0, 0, 0.075, 14.5, 48, PAL.steel, 0.075, { top: false, w: 0.7 });

  // Draw lattice cross-bracing between adjacent legs at 2 tiers (z=16..31 and z=31..46)
  const legPt = (l, t) => [lerp(l.bu, l.tu, t), lerp(l.bv, l.tv, t), lerp(2.5, 47, t)];
  const pairs = [[0, 1], [0, 2], [1, 3], [2, 3]];
  for (const [i, j] of pairs) {
    const a = legs[i], b = legs[j];
    for (const [t0, t1] of [[0.28, 0.62], [0.62, 0.96]]) {
      const a0 = legPt(a, t0), a1 = legPt(a, t1);
      const b0 = legPt(b, t0), b1 = legPt(b, t1);
      line(items, a0, b0, PAL.steelDark, 0.9);
      line(items, a0, b1, PAL.steel, 0.8);
      line(items, b0, a1, PAL.steel, 0.8);
    }
  }
  // Main 4 steel columns
  for (const l of legs) {
    line(items, [l.bu, l.bv, 2.5], [l.tu, l.tv, 47.5], PAL.steelDark, 2.1);
    line(items, [l.bu, l.bv, 2.5], [l.tu, l.tv, 47.5], PAL.steelLight, 0.8);
  }

  // Maintenance catwalk ring & safety handrail at z = 47..51
  items.push({ d: uvEllipseD(0, 0, 47.5, 0.39, 0.39, 22), fill: PAL.steel, stroke: PAL.steelDark, w: 0.85 });
  items.push({ d: uvEllipseD(0, 0, 51.0, 0.39, 0.39, 22), fill: 'none', stroke: PAL.steelDark, w: 0.8 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rx = Math.cos(a) * 0.38, ry = Math.sin(a) * 0.38;
    line(items, [rx, ry, 47.5], [rx, ry, 51.0], PAL.steelDark, 0.75);
  }

  // Banded cylindrical municipal water tank (z = 48..76)
  cyl(items, 0, 0, 0.32, 48, 76, PAL.waterBlue, 0.32, { top: true, w: 0.85, segs: 12 });
  // Riveted horizontal steel bands & darker municipal center stripe
  for (const bz of [53, 60, 67, 73]) {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const t = ((-45 + 180 * (i / 14)) * Math.PI) / 180;
      pts.push(P(0.325 * Math.cos(t), 0.325 * Math.sin(t), bz));
    }
    let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
    for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
    items.push({ d, stroke: PAL.waterBand, w: bz === 60 || bz === 67 ? 1.5 : 0.9 });
  }

  // Conical municipal roof & finial lightning rod (z = 76..99)
  cyl(items, 0, 0, 0.35, 75.5, 91, PAL.slate, 0.03, { top: false, w: 0.8, segs: 12 });
  cyl(items, 0, 0, 0.05, 90, 93, PAL.steelLight, 0.02, { top: true, w: 0.6, segs: 6 });
  line(items, [0, 0, 93], [0, 0, 100], PAL.steelDark, 1.1);

  // Caged steel access ladder up front-right leg to catwalk and tank top
  line(items, [0.37, 0.16, 2.5], [0.27, 0.11, 47.5], PAL.iron, 0.9);
  line(items, [0.37, 0.23, 2.5], [0.27, 0.18, 47.5], PAL.iron, 0.9);
  for (let i = 1; i <= 9; i++) {
    const t = i / 10;
    line(items, [lerp(0.37, 0.27, t), lerp(0.16, 0.11, t), lerp(2.5, 47.5, t)],
      [lerp(0.37, 0.27, t), lerp(0.23, 0.18, t), lerp(2.5, 47.5, t)], PAL.iron, 0.7);
  }
}

/* ============================================================================================== *
 * 4. RECYCLING CENTER (recycling_plant, utilities, 2×2)
 * ============================================================================================== */

function buildRecyclingPlant(items) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.concrete, PAL.concreteDark);
  // Concrete sorting apron & painted yellow safety staging zone
  face(items, [u0 + 0.08, v0 + 0.08, 0.2, u1 - 0.08, v0 + 0.08, 0.2, u1 - 0.08, v1 - 0.08, 0.2, u0 + 0.08, v1 - 0.08, 0.2], PAL.concreteLight, PAL.concreteDark, 0.6);
  face(items, [-0.12, -0.22, 0.3, 0.38, -0.22, 0.3, 0.38, 0.38, 0.3, -0.12, 0.38, 0.3], PAL.paving, PAL.hazardYellow, 0.85);
  // Eco greenery border strip along front-left
  face(items, [-1.42, 0.26, 0.25, -0.34, 0.26, 0.25, -0.34, 0.42, 0.25, -1.42, 0.42, 0.25], PAL.lawn, PAL.lawnDark, 0.6);

  // Clean filtered exhaust stack (back-left corner)
  cyl(items, -1.18, -1.18, 0.15, 0.5, 58, PAL.white, 0.11, { top: true, w: 0.8 });
  cyl(items, -1.18, -1.18, 0.135, 39, 45, PAL.ecoGreen, 0.13, { top: false, w: 0.65 });
  cyl(items, -1.18, -1.18, 0.13, 58, 63, PAL.steelLight, 0.13, { top: true, w: 0.7 });

  // Main eco-industrial sorting hall (back-left to centre)
  box(items, -1.32, -1.26, -0.14, 0.12, 0.4, 29, PAL.white, { w: 0.85 });
  // Emerald eco-stripe fascia & upper clerestory glass strip
  band(items, -1.33, -1.27, -0.13, 0.13, 24.5, 27.5, PAL.ecoGreen);
  windowGrid(items, -1.26, -1.20, -0.20, 0.06, 18.0, 23.8, 5, 4, 1, {
    glassL: PAL.skyGlass, glassR: PAL.cobaltBright, trim: PAL.steelDark, wFrac: 0.72, hFrac: 0.75,
  });

  // Living green roof with planter parapet & skylights
  box(items, -1.34, -1.28, -0.12, 0.14, 29.0, 31.8, PAL.concrete, { w: 0.75 });
  face(items, [-1.26, -1.20, 32.0, -0.20, -1.20, 32.0, -0.20, 0.06, 32.0, -1.26, 0.06, 32.0], PAL.greenRoof, PAL.lawnDark, 0.7);
  face(items, [-1.18, -1.12, 32.2, -0.78, -1.12, 32.2, -0.78, -0.42, 32.2, -1.18, -0.42, 32.2], PAL.greenRoofHi);
  face(items, [-0.66, -0.68, 32.2, -0.28, -0.68, 32.2, -0.28, -0.04, 32.2, -0.66, -0.04, 32.2], PAL.greenRoofHi);
  // Rooftop glass skylights
  for (const su of [-1.02, -0.52]) {
    box(items, su - 0.14, -0.24, su + 0.14, -0.04, 32.0, 34.4, PAL.skyGlass, { w: 0.65 });
  }

  // 3 bright color-coded sorting bay doors on front-left facade (paper blue, plastic amber, glass green)
  const baySpecs = [
    { u0: -1.22, u1: -0.92, col: PAL.policeBlue },
    { u0: -0.86, u1: -0.56, col: PAL.plasticAmber },
    { u0: -0.50, u1: -0.20, col: PAL.ecoGreen },
  ];
  for (const b of baySpecs) {
    // Overhead protective awning
    box(items, b.u0 - 0.02, 0.12, b.u1 + 0.02, 0.22, 13.8, 15.2, b.col, { w: 0.6 });
    // Rolled sorting bay shutter door
    face(items, [b.u0, 0.128, 0.6, b.u1, 0.128, 0.6, b.u1, 0.128, 13.5, b.u0, 0.128, 13.5], shade(b.col, 0.82), PAL.steelDark, 0.75);
    for (const sz of [3.5, 6.5, 9.5, 12.0]) {
      line(items, [b.u0 + 0.02, 0.132, sz], [b.u1 - 0.02, 0.132, sz], shade(b.col, 0.52), 0.65);
    }
  }

  // Elevated intake hopper & inclined enclosed conveyor chute on right side
  box(items, 0.06, -1.16, 0.38, -0.76, 0.4, 10.5, PAL.steel, { w: 0.75 });
  box(items, 0.04, -1.18, 0.40, -0.74, 10.5, 13.2, PAL.ecoGreen, { w: 0.7 });
  // Inclined steel-and-glass conveyor gallery connecting hopper to upper hall
  face(items, [-0.14, -0.90, 22.5, 0.20, -0.90, 12.2, 0.20, -0.90, 16.5, -0.14, -0.90, 26.8], PAL.steelLight, PAL.steelDark, 0.8);
  face(items, [-0.14, -1.04, 26.8, 0.20, -1.04, 16.5, 0.20, -0.90, 16.5, -0.14, -0.90, 26.8], PAL.aluminum, PAL.steelDark, 0.75);
  face(items, [-0.10, -0.895, 22.8, 0.16, -0.895, 14.8, 0.16, -0.895, 16.2, -0.10, -0.895, 24.4], PAL.skyGlass, PAL.steelDark, 0.55);

  // Baled recycling stacks staged in front-right yard (cardboard, blue plastic, silver aluminum)
  const bales = [
    [-0.04, -0.12, 0.10, 0.02, 0.4, 4.6, PAL.cardboard],
    [-0.04, -0.12, 0.10, 0.02, 4.6, 8.6, PAL.cardboard],
    [0.14, -0.12, 0.28, 0.02, 0.4, 4.6, PAL.cobaltBright],
    [0.14, -0.12, 0.28, 0.02, 4.6, 8.4, PAL.cobaltBright],
    [-0.04, 0.08, 0.10, 0.22, 0.4, 4.4, PAL.aluminum],
    [0.14, 0.08, 0.28, 0.22, 0.4, 4.6, PAL.ecoGreen],
  ];
  for (const [bu0, bv0, bu1, bv1, bz0, bz1, col] of bales) {
    box(items, bu0, bv0, bu1, bv1, bz0, bz1, col, { w: 0.65 });
    line(items, [bu0, bv1 + 0.005, (bz0 + bz1) * 0.5], [bu1, bv1 + 0.005, (bz0 + bz1) * 0.5], PAL.iron, 0.6);
  }
  tree(items, -1.32, 0.34, 0.3, 0.12, 9.5);
}

/* ============================================================================================== *
 * 5. METROPOLITAN FIRE STATION (fire_station, services, 2×2)
 * ============================================================================================== */

function buildFireStation(items) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.paving, PAL.pavingDark);
  // Concrete apparatus apron with red/white safety edge
  face(items, [u0 + 0.06, -0.10, 0.2, u1 - 0.06, -0.10, 0.2, u1 - 0.06, v1 - 0.06, 0.2, u0 + 0.06, v1 - 0.06, 0.2], PAL.concreteLight, PAL.concreteDark, 0.65);
  line(items, [u0 + 0.10, v1 - 0.08, 0.3], [u1 - 0.10, v1 - 0.08, 0.3], PAL.fireRed, 1.4);

  // Tall brick hose-drying tower at back-left corner
  box(items, -1.36, -1.36, -0.86, -0.86, 0.4, 62, PAL.brick, { w: 0.85 });
  band(items, -1.38, -1.38, -0.84, -0.84, 59.5, 62.8, PAL.limestone);
  band(items, -1.37, -1.37, -0.85, -0.85, 34.0, 36.2, PAL.limestone);
  // Vertical narrow drying-tower ventilation slits
  for (const su of [-1.22, -1.02]) {
    face(items, [su - 0.03, -0.854, 40, su + 0.03, -0.854, 40, su + 0.03, -0.854, 56, su - 0.03, -0.854, 56], PAL.iron, PAL.limestone, 0.5);
  }
  for (const sv of [-1.22, -1.02]) {
    face(items, [-0.854, sv - 0.03, 40, -0.854, sv + 0.03, 40, -0.854, sv + 0.03, 56, -0.854, sv - 0.03, 56], PAL.iron, PAL.limestone, 0.5);
  }
  // Siren / antenna mast with red beacon on hose tower roof
  line(items, [-1.11, -1.11, 62.5], [-1.11, -1.11, 72.5], PAL.steelDark, 1.2);
  const sirenPt = P(-1.11, -1.11, 73.2);
  items.push({ d: circleD(sirenPt[0], sirenPt[1], 2.0), fill: PAL.fireRedBright, stroke: PAL.brickDark, w: 0.55 });

  // Main red-brick & glass metropolitan firehouse
  box(items, -1.30, -1.16, 0.08, -0.02, 0.4, 33, PAL.brickWarm, { w: 0.85 });
  band(items, -1.32, -1.18, 0.10, 0.00, 16.5, 18.6, PAL.limestone);
  band(items, -1.32, -1.18, 0.10, 0.00, 31.2, 33.8, PAL.limestone);
  // Bright red metropolitan firehouse fascia strip
  band(items, -1.31, -1.17, 0.09, -0.01, 18.6, 20.6, PAL.fireRed);
  // Recessed flat roof deck
  face(items, [-1.24, -1.10, 33.8, 0.02, -1.10, 33.8, 0.02, -0.08, 33.8, -1.24, -0.08, 33.8], PAL.slate, PAL.steelDark, 0.65);

  // Upper crew-quarters glass windows
  windowGrid(items, -1.22, -1.08, 0.00, -0.08, 21.5, 30.2, 4, 3, 1, {
    glassL: PAL.glassDark, glassR: PAL.glassMid, lit: PAL.litWarm, litMod: 3, trim: PAL.limestone, wFrac: 0.64, hFrac: 0.72,
  });

  // Glass-walled dispatch & reception wing on front-right
  box(items, 0.08, -0.96, 0.36, -0.08, 0.4, 18.5, PAL.limestone, { w: 0.75 });
  face(items, [0.366, -0.88, 1.5, 0.366, -0.16, 1.5, 0.366, -0.16, 16.2, 0.366, -0.88, 16.2], PAL.skyGlass, PAL.steelDark, 0.7);
  for (const mv of [-0.64, -0.40]) {
    line(items, [0.368, mv, 1.5], [0.368, mv, 16.2], PAL.aluminum, 0.75);
  }
  band(items, 0.07, -0.97, 0.37, -0.07, 16.5, 18.8, PAL.fireRed);

  // Twin arched red apparatus bay doors on front-left facade (v = -0.02)
  for (const bayU of [-0.94, -0.34]) {
    // Limestone arch surround
    archedOpeningLeft(items, bayU, -0.012, 0.4, 15.6, 0.25, PAL.limestone, PAL.brickDark);
    // Dark recessed apparatus bay interior
    archedOpeningLeft(items, bayU, -0.008, 0.4, 14.8, 0.21, PAL.iron, PAL.fireRed);
    // Upper red rolled bay door header
    face(items, [bayU - 0.19, -0.005, 10.6, bayU + 0.19, -0.005, 10.6, bayU + 0.19, -0.005, 13.8, bayU - 0.19, -0.005, 13.8], PAL.fireRed, PAL.brickDark, 0.65);
  }

  // Parked red fire engine nose peeking out of the right-hand apparatus bay onto the apron!
  box(items, -0.49, -0.04, -0.19, 0.28, 1.6, 9.2, PAL.fireRedBright, { w: 0.75 });
  // Windshield glass on cab front
  face(items, [-0.46, 0.286, 5.4, -0.22, 0.286, 5.4, -0.22, 0.286, 8.3, -0.46, 0.286, 8.3], PAL.skyGlass, PAL.iron, 0.65);
  // Chrome radiator grille, yellow safety stripe & headlights
  face(items, [-0.43, 0.286, 2.5, -0.25, 0.286, 2.5, -0.25, 0.286, 4.7, -0.43, 0.286, 4.7], PAL.aluminum, PAL.steelDark, 0.6);
  line(items, [-0.48, 0.288, 2.0], [-0.20, 0.288, 2.0], PAL.hazardYellow, 1.3);
  const hlL = P(-0.45, 0.29, 3.3), hlR = P(-0.23, 0.29, 3.3);
  items.push({ d: circleD(hlL[0], hlL[1], 1.3), fill: PAL.litWarm, stroke: PAL.steelDark, w: 0.4 });
  items.push({ d: circleD(hlR[0], hlR[1], 1.3), fill: PAL.litWarm, stroke: PAL.steelDark, w: 0.4 });
  // Roof red/blue emergency lightbar on fire truck cab
  box(items, -0.44, 0.10, -0.34, 0.18, 9.2, 10.6, PAL.fireRedBright, { w: 0.45 });
  box(items, -0.34, 0.10, -0.24, 0.18, 9.2, 10.6, PAL.beaconCyan, { w: 0.45 });

  // Classic red fire hydrant on front-right corner curb
  cyl(items, 0.34, 0.30, 0.04, 0.3, 4.6, PAL.fireRedBright, 0.036, { top: true, w: 0.55, segs: 6 });
}

/* ============================================================================================== *
 * 6. POLICE HEADQUARTERS (police_hq, services, 2×2)
 * ============================================================================================== */

function buildPoliceHq(items) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.pavingLight, PAL.granite);
  // Formal granite civic plaza terrace
  face(items, [u0 + 0.06, v0 + 0.06, 0.3, u1 - 0.06, v0 + 0.06, 0.3, u1 - 0.06, v1 - 0.06, 0.3, u0 + 0.06, v1 - 0.06, 0.3], PAL.graniteLight, PAL.granite, 0.65);

  // Main limestone & cobalt-blue glass headquarters tower
  box(items, -1.28, -1.28, 0.24, 0.14, 0.4, 44, PAL.limestone, { w: 0.85 });
  // Rusticated granite plinth
  band(items, -1.30, -1.30, 0.26, 0.16, 0.4, 6.5, PAL.granite);
  // Crisp cobalt-blue accent lightbar trim wrapping the upper cornice
  band(items, -1.30, -1.30, 0.26, 0.16, 40.2, 42.4, PAL.policeBlue);
  band(items, -1.31, -1.31, 0.27, 0.17, 42.4, 43.3, PAL.beaconCyan);
  band(items, -1.30, -1.30, 0.26, 0.16, 43.3, 45.2, PAL.limestoneLight);

  // Recessed cobalt-blue glass curtain-wall bays on both facades
  windowGrid(items, -1.20, -1.20, 0.16, 0.06, 18.0, 39.2, 5, 5, 3, {
    glassL: PAL.cobaltGlass, glassR: PAL.cobaltBright, lit: PAL.skyGlass, litMod: 4, trim: PAL.limestoneLight, wFrac: 0.68, hFrac: 0.72,
  });
  // Ground-floor flank windows
  windowGrid(items, -1.22, -1.20, -0.84, 0.06, 7.5, 16.5, 1, 4, 1, {
    glassL: PAL.cobaltGlass, glassR: PAL.cobaltBright, trim: PAL.limestoneLight, wFrac: 0.68, hFrac: 0.72,
  });
  windowGrid(items, -0.18, -1.20, 0.18, 0.06, 7.5, 16.5, 1, 0, 1, {
    glassL: PAL.cobaltGlass, trim: PAL.limestoneLight, wFrac: 0.68, hFrac: 0.72,
  });

  // Projecting columned badge entrance portico on front-left facade
  // Stepped granite entry stairs
  box(items, -0.86, 0.14, -0.16, 0.40, 0.3, 2.0, PAL.graniteLight, { w: 0.65 });
  box(items, -0.82, 0.14, -0.20, 0.34, 2.0, 3.6, PAL.limestoneLight, { w: 0.65 });
  // Dark cobalt glazed revolving doors behind columns
  face(items, [-0.74, 0.148, 3.6, -0.28, 0.148, 3.6, -0.28, 0.148, 14.5, -0.74, 0.148, 14.5], PAL.glassDark, PAL.aluminum, 0.7);
  // 4 fluted limestone portico columns
  for (const cu of [-0.78, -0.60, -0.42, -0.24]) {
    cyl(items, cu, 0.28, 0.038, 3.6, 16.2, PAL.limestoneLight, 0.035, { top: false, w: 0.55, segs: 6 });
  }
  // Portico entablature roof + blue lightbar trim
  box(items, -0.84, 0.12, -0.18, 0.34, 16.0, 19.6, PAL.limestoneLight, { w: 0.75 });
  band(items, -0.85, 0.11, -0.17, 0.35, 16.6, 17.8, PAL.policeBlue);
  // Golden police shield badge emblem centered on portico entablature
  const bp = P(-0.51, 0.35, 18.2);
  items.push({
    d: polyD([
      [bp[0], bp[1] - 4.4],
      [bp[0] + 3.4, bp[1] - 2.6],
      [bp[0] + 2.6, bp[1] + 2.0],
      [bp[0], bp[1] + 4.0],
      [bp[0] - 2.6, bp[1] + 2.0],
      [bp[0] - 3.4, bp[1] - 2.6],
    ]),
    fill: PAL.gold,
    stroke: PAL.policeBlue,
    w: 0.85,
  });

  // Rooftop Helipad ('H') on flat roof deck (z = 45.2)
  face(items, [-1.22, -1.22, 45.3, 0.18, -1.22, 45.3, 0.18, 0.08, 45.3, -1.22, 0.08, 45.3], PAL.slate, PAL.steelDark, 0.7);
  const hu = -0.52, hv = -0.57, hz = 45.6;
  // Circular dark landing pad + yellow safety perimeter ring
  items.push({ d: uvEllipseD(hu, hv, hz, 0.48, 0.48, 24), fill: PAL.asphalt, stroke: PAL.hazardYellow, w: 1.4 });
  items.push({ d: uvEllipseD(hu, hv, hz + 0.1, 0.40, 0.40, 22), fill: 'none', stroke: PAL.whitePure, w: 0.65 });
  // Crisp isometric 'H' marking inside the helipad circle
  line(items, [hu - 0.18, hv - 0.20, hz + 0.2], [hu - 0.18, hv + 0.20, hz + 0.2], PAL.hazardYellow, 2.2);
  line(items, [hu + 0.18, hv - 0.20, hz + 0.2], [hu + 0.18, hv + 0.20, hz + 0.2], PAL.hazardYellow, 2.2);
  line(items, [hu - 0.18, hv, hz + 0.2], [hu + 0.18, hv, hz + 0.2], PAL.hazardYellow, 2.2);

  // Rooftop radio mast & twin blue beacon domes on front corners
  line(items, [-1.14, -1.14, 45.3], [-1.14, -1.14, 62.0], PAL.steelDark, 1.1);
  line(items, [-1.22, -1.14, 56.0], [-1.06, -1.14, 56.0], PAL.steelLight, 0.9);
  const b1 = P(-1.22, 0.10, 46.2), b2 = P(0.18, 0.10, 46.2);
  items.push({ d: circleD(b1[0], b1[1], 1.8), fill: PAL.beaconCyan, stroke: PAL.policeBlue, w: 0.6 });
  items.push({ d: circleD(b2[0], b2[1], 1.8), fill: PAL.beaconCyan, stroke: PAL.policeBlue, w: 0.6 });

  // Security bollards along front plaza edge
  for (const bu of [-1.16, -0.96, -0.06, 0.16]) {
    cyl(items, bu, 0.36, 0.025, 0.3, 3.0, PAL.steelDark, 0.025, { top: true, w: 0.45, segs: 6 });
  }
}

/* ============================================================================================== *
 * 7. HERITAGE POST OFFICE (post_office, services, 1×1)
 * ============================================================================================== */

function buildPostOffice(items) {
  groundPlot(items, 1, 1, PAL.paving, PAL.pavingDark);
  // Warm flagstone forecourt & cobblestone side delivery apron
  face(items, [-0.44, -0.44, 0.15, 0.44, -0.44, 0.15, 0.44, 0.44, 0.15, -0.44, 0.44, 0.15], PAL.pavingLight, PAL.pavingDark, 0.6);

  // Heritage stone-and-brick post office main block
  box(items, -0.38, -0.38, 0.24, 0.22, 0.2, 11.5, PAL.limestone, { w: 0.8 });
  box(items, -0.38, -0.38, 0.24, 0.22, 11.5, 27.5, PAL.brickWarm, { w: 0.8 });
  // Stone belt course & classical cornice
  band(items, -0.39, -0.39, 0.25, 0.23, 10.8, 12.6, PAL.limestoneLight);
  band(items, -0.40, -0.40, 0.26, 0.24, 26.2, 28.4, PAL.limestoneLight);

  // Slate hipped roof
  hipRoof(items, -0.40, -0.40, 0.26, 0.24, 28.4, 38.5, 0.15, 0.15, PAL.slate);

  // Central heritage clock pediment rising on front-left facade (v = 0.22)
  face(items, [
    -0.26, 0.245, 27.8,
    0.12, 0.245, 27.8,
    -0.07, 0.245, 41.5,
  ], PAL.limestoneLight, PAL.granite, 0.9);
  face(items, [
    -0.21, 0.25, 29.0,
    0.07, 0.25, 29.0,
    -0.07, 0.25, 39.2,
  ], PAL.limestone, PAL.granite, 0.6);
  // Circular clock face & hands inside pediment
  items.push({ d: uEllipseD(-0.07, 0.256, 33.4, 0.068, 3.6, 16), fill: PAL.clockCream, stroke: PAL.gold, w: 0.9 });
  line(items, [-0.07, 0.26, 33.4], [-0.07, 0.26, 35.8], PAL.iron, 0.85);
  line(items, [-0.07, 0.26, 33.4], [-0.02, 0.26, 34.4], PAL.iron, 0.85);

  // Arched heritage windows along both facades
  for (const wu of [-0.26, -0.07, 0.12]) {
    archedOpeningLeft(items, wu, 0.228, 14.2, 23.6, 0.065, PAL.glassDark, PAL.limestoneLight);
    line(items, [wu, 0.232, 14.2], [wu, 0.232, 23.2], PAL.limestoneLight, 0.5);
  }
  for (const wv of [-0.24, -0.02, 0.14]) {
    archedOpeningRight(items, 0.248, wv, 14.2, 23.6, 0.06, PAL.glassMid, PAL.limestoneLight);
  }

  // Front arched timber entrance doorway & stone steps
  box(items, -0.18, 0.22, 0.04, 0.34, 0.2, 1.8, PAL.limestoneLight, { w: 0.6 });
  archedOpeningLeft(items, -0.07, 0.228, 1.8, 10.6, 0.085, PAL.wood, PAL.limestoneLight);
  line(items, [-0.07, 0.232, 1.8], [-0.07, 0.232, 10.2], PAL.gold, 0.6);

  // Side delivery bay on front-right facade (u = 0.24) with striped awning & parcels
  face(items, [0.246, -0.26, 0.4, 0.246, 0.04, 0.4, 0.246, 0.04, 9.5, 0.246, -0.26, 9.5], PAL.steelDark, PAL.limestone, 0.65);
  // Sloped blue-and-white delivery awning
  face(items, [0.24, -0.28, 10.6, 0.38, -0.28, 8.2, 0.38, 0.06, 8.2, 0.24, 0.06, 10.6], PAL.postBlue, PAL.steelDark, 0.7);
  // Stacked brown postal parcels on delivery bay apron
  box(items, 0.28, -0.22, 0.38, -0.10, 0.3, 3.6, PAL.cardboard, { w: 0.55 });
  box(items, 0.29, -0.08, 0.39, 0.02, 0.3, 2.8, shade(PAL.cardboard, 1.1), { w: 0.55 });
  box(items, 0.29, -0.18, 0.36, -0.10, 3.6, 6.0, PAL.cardboard, { w: 0.5 });

  // Classic red & blue street mail drop boxes flanking the entrance steps
  cyl(items, -0.28, 0.34, 0.045, 0.3, 6.2, PAL.postRed, 0.045, { top: true, w: 0.6, segs: 8 });
  box(items, 0.08, 0.30, 0.18, 0.39, 0.3, 6.2, PAL.postBlue, { w: 0.6 });
  face(items, [0.09, 0.395, 4.2, 0.17, 0.395, 4.2, 0.17, 0.395, 5.2, 0.09, 0.395, 5.2], PAL.whitePure);
}

/* ============================================================================================== *
 * 8. GRAND MUNICIPAL CITY HALL (city_hall, services, 3×2)
 * ============================================================================================== */

function buildCityHall(items) {
  const { u0, u1, v0, v1 } = groundPlot(items, 3, 2, PAL.graniteLight, PAL.granite);
  // Ceremonial civic granite plaza & symmetrical manicured lawn parterres
  face(items, [u0 + 0.06, v0 + 0.06, 0.3, u1 - 0.06, v0 + 0.06, 0.3, u1 - 0.06, v1 - 0.06, 0.3, u0 + 0.06, v1 - 0.06, 0.3], PAL.pavingLight, PAL.granite, 0.65);
  // Left & right symmetrical lawn beds in front of wings
  face(items, [-2.36, -0.02, 0.4, -1.62, -0.02, 0.4, -1.62, 0.38, 0.4, -2.36, 0.38, 0.4], PAL.lawn, PAL.lawnDark, 0.6);
  face(items, [-0.38, -0.02, 0.4, 0.36, -0.02, 0.4, 0.36, 0.38, 0.4, -0.38, 0.38, 0.4], PAL.lawn, PAL.lawnDark, 0.6);

  // Raised granite podium plinth beneath entire City Hall
  box(items, -2.34, -1.26, 0.34, -0.14, 0.3, 6.5, PAL.granite, { w: 0.8 });

  // Symmetrical Left Limestone Wing (u = -2.30..-1.46)
  box(items, -2.30, -1.20, -1.46, -0.20, 6.5, 34.5, PAL.limestone, { w: 0.8 });
  band(items, -2.32, -1.22, -1.44, -0.18, 19.5, 21.4, PAL.limestoneLight);
  band(items, -2.32, -1.22, -1.44, -0.18, 33.2, 35.6, PAL.limestoneLight);
  windowGrid(items, -2.24, -1.14, -1.52, -0.26, 9.0, 32.2, 3, 3, 2, {
    glassL: PAL.glassDark, glassR: PAL.glassMid, lit: PAL.litWarm, litMod: 4, trim: PAL.limestoneLight, wFrac: 0.54, hFrac: 0.66,
  });
  hipRoof(items, -2.30, -1.20, -1.46, -0.20, 35.6, 43.0, 0.16, 0.16, PAL.slate);

  // Central Grand Civic Pavilion (u = -1.52..-0.48)
  box(items, -1.52, -1.28, -0.48, -0.12, 6.5, 42.5, PAL.limestoneLight, { w: 0.85 });
  band(items, -1.54, -1.30, -0.46, -0.10, 40.8, 43.6, PAL.white);

  // Symmetrical Right Limestone Wing (u = -0.54..0.30)
  box(items, -0.54, -1.20, 0.30, -0.20, 6.5, 34.5, PAL.limestone, { w: 0.8 });
  band(items, -0.56, -1.22, 0.32, -0.18, 19.5, 21.4, PAL.limestoneLight);
  band(items, -0.56, -1.22, 0.32, -0.18, 33.2, 35.6, PAL.limestoneLight);
  windowGrid(items, -0.48, -1.14, 0.24, -0.26, 9.0, 32.2, 3, 3, 2, {
    glassL: PAL.glassDark, glassR: PAL.glassMid, lit: PAL.litWarm, litMod: 5, trim: PAL.limestoneLight, wFrac: 0.54, hFrac: 0.66,
  });
  hipRoof(items, -0.54, -1.20, 0.30, -0.20, 35.6, 43.0, 0.16, 0.16, PAL.slate);

  // Wide Ceremonial Granite Steps sweeping up to the classical portico (5 terraced risers)
  for (let s = 0; s < 5; s++) {
    const z0 = 0.4 + s * 1.25;
    const z1 = z0 + 1.3;
    const sv1 = 0.42 - s * 0.065;
    const su0 = -1.56 + s * 0.03;
    const su1 = -0.44 - s * 0.03;
    box(items, su0, -0.14, su1, sv1, z0, z1, s % 2 === 0 ? PAL.graniteLight : PAL.limestoneLight, { w: 0.55 });
  }

  // Grand Recessed Portal & Classical Portico Columns (6 fluted columns)
  archedOpeningLeft(items, -1.00, -0.112, 6.8, 22.5, 0.18, PAL.iron, PAL.gold);
  archedOpeningLeft(items, -1.28, -0.112, 8.5, 20.5, 0.09, PAL.glassDark, PAL.limestoneLight);
  archedOpeningLeft(items, -0.72, -0.112, 8.5, 20.5, 0.09, PAL.glassDark, PAL.limestoneLight);
  for (let i = 0; i < 6; i++) {
    const cu = lerp(-1.42, -0.58, i / 5);
    cyl(items, cu, 0.08, 0.038, 6.6, 33.5, PAL.white, 0.033, { top: false, w: 0.6, segs: 6 });
  }
  // Portico Entablature & Sculpted Classical Pediment with Gilded Crest
  box(items, -1.48, -0.14, -0.52, 0.14, 33.5, 37.5, PAL.white, { w: 0.8 });
  gable(items, -1.48, -0.14, -0.52, 0.14, 37.5, 11.5, 'v', PAL.slate, PAL.limestoneLight);
  // Crisp front pediment tympanum & gilded civic medallion
  face(items, [-1.46, 0.148, 37.8, -0.54, 0.148, 37.8, -1.00, 0.148, 48.2], PAL.white, PAL.granite, 0.9);
  face(items, [-1.36, 0.152, 38.8, -0.64, 0.152, 38.8, -1.00, 0.152, 46.6], PAL.limestone, PAL.gold, 0.65);
  const crestPt = P(-1.00, 0.156, 42.2);
  items.push({ d: circleD(crestPt[0], crestPt[1], 2.4), fill: PAL.goldBright, stroke: PAL.gold, w: 0.65 });

  // === DOMED COUNCIL CHAMBER & GOLDEN FINIAL (u = -1.00, v = -0.70) ===
  const du = -1.00, dv = -0.70;
  // Square stone attic drum base (z = 43.6..52)
  box(items, du - 0.44, dv - 0.44, du + 0.44, dv + 0.44, 43.5, 52.0, PAL.limestone, { w: 0.8 });
  band(items, du - 0.46, dv - 0.46, du + 0.46, dv + 0.46, 50.8, 52.6, PAL.white);

  // Circular Colonnaded Drum (z = 52..69)
  cyl(items, du, dv, 0.39, 52.0, 69.0, PAL.limestoneLight, 0.39, { top: true, w: 0.8, segs: 12 });
  // Drum clerestory pilasters & dark arched windows around visible front arc
  for (let i = 0; i < 7; i++) {
    const a = ((-35 + i * 28) * Math.PI) / 180;
    const wu = du + Math.cos(a) * 0.395;
    const wv = dv + Math.sin(a) * 0.395;
    line(items, [wu, wv, 54.0], [wu, wv, 66.5], PAL.glassDark, 2.0);
    line(items, [du + Math.cos(a + 0.24) * 0.40, dv + Math.sin(a + 0.24) * 0.40, 52.5],
      [du + Math.cos(a + 0.24) * 0.40, dv + Math.sin(a + 0.24) * 0.40, 68.5], PAL.white, 1.1);
  }
  // Cornice ring above drum
  cyl(items, du, dv, 0.42, 68.5, 70.8, PAL.white, 0.41, { top: true, w: 0.75, segs: 12 });

  // Ribbed Verdigris-Copper Council Chamber Dome (stacked tapered rings z = 70.8..94)
  const domeRings = [
    [0.39, 0.36, 70.8, 76.5],
    [0.36, 0.30, 76.5, 82.5],
    [0.30, 0.21, 82.5, 88.5],
    [0.21, 0.11, 88.5, 93.5],
  ];
  for (const [r0, r1, z0, z1] of domeRings) {
    cyl(items, du, dv, r0, z0, z1, PAL.copperDome, r1, { top: false, w: 0.65, segs: 12 });
  }
  // Gilded dome ribs climbing the visible hemisphere
  for (const deg of [-30, 10, 48, 86, 122]) {
    const a = (deg * Math.PI) / 180;
    const pts = [
      P(du + Math.cos(a) * 0.39, dv + Math.sin(a) * 0.39, 70.8),
      P(du + Math.cos(a) * 0.34, dv + Math.sin(a) * 0.34, 78.0),
      P(du + Math.cos(a) * 0.24, dv + Math.sin(a) * 0.24, 86.5),
      P(du + Math.cos(a) * 0.11, dv + Math.sin(a) * 0.11, 93.5),
    ];
    let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
    for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
    items.push({ d, stroke: PAL.copperLight, w: 0.85 });
  }

  // Cupola Lantern & Gleaming Golden Finial Spire (z = 93.5..117)
  cyl(items, du, dv, 0.11, 93.5, 101.5, PAL.white, 0.10, { top: true, w: 0.7, segs: 8 });
  cyl(items, du, dv, 0.105, 101.5, 106.5, PAL.gold, 0.03, { top: false, w: 0.65, segs: 8 });
  line(items, [du, dv, 106.0], [du, dv, 117.0], PAL.goldBright, 1.8);
  const orb = P(du, dv, 108.5);
  items.push({ d: circleD(orb[0], orb[1], 2.2), fill: PAL.goldBright, stroke: PAL.gold, w: 0.6 });

  // Symmetrical front ornamental trees & ceremonial flagpoles
  tree(items, -2.12, 0.22, 0.4, 0.14, 11);
  tree(items, 0.12, 0.22, 0.4, 0.14, 11);
  for (const fu of [-1.72, -0.28]) {
    line(items, [fu, 0.30, 0.4], [fu, 0.30, 21.0], PAL.white, 1.1);
    face(items, [fu, 0.30, 16.5, fu + 0.16, 0.26, 16.0, fu + 0.16, 0.26, 20.5, fu, 0.30, 21.0], PAL.policeBlue, PAL.gold, 0.6);
  }
}

/* ============================================================================================== *
 * Public Scene, SVG Export, Drawing & Sprite Cache API
 * ============================================================================================== */

const BUILDERS = Object.freeze({
  solar_plant: buildSolarPlant,
  wind_turbine: buildWindTurbine,
  water_tower: buildWaterTower,
  recycling_plant: buildRecyclingPlant,
  fire_station: buildFireStation,
  police_hq: buildPoliceHq,
  post_office: buildPostOffice,
  city_hall: buildCityHall,
});

/**
 * Build the deterministic isometric SVG scene for a Utilities or Public Services building.
 * @param {string} id one of UTILITIES_SERVICES_IDS
 * @returns {{id:string,name:string,category:string,fw:number,fh:number,w:number,h:number,ax:number,ay:number,items:object[]}|null}
 */
export function utilitiesServicesSvgScene(id) {
  if (typeof id !== 'string') return null;
  const fn = Object.prototype.hasOwnProperty.call(BUILDERS, id) ? BUILDERS[id] : null;
  if (!fn) return null;
  const meta = UTILITIES_SERVICES_META[id];
  const fw = meta.w;
  const fh = meta.h;
  const items = [];
  fn(items);
  const w = (fw + fh) * HALF_W;
  const h = (fw + fh) * HALF_H + TALL;
  const ax = fw * HALF_W;
  const ay = (fw + fh - 1) * HALF_H + TALL;
  return { id: meta.id, name: meta.name, category: meta.category, fw, fh, w, h, ax, ay, items };
}

/**
 * Render a Utilities or Public Services building into a standalone `<svg>` document string
 * (pure vector `<path>` elements only, zero raster images).
 * @param {string} id one of UTILITIES_SERVICES_IDS
 * @returns {string}
 */
export function utilitiesServicesSvgString(id) {
  const scene = utilitiesServicesSvgScene(id);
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

/** Whether the synchronous Path2D + canvas backend is available. */
function svgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/** Draw a scene onto a sprite 2D context (origin = anchor) using synchronous Path2D. */
function drawScene(ctx, scene) {
  if (!svgReady() || !scene) return false;
  const paths = new Map();
  let lastM = null;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const it of scene.items) {
    if (it.m !== lastM) {
      ctx.restore();
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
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

/** Sprite cache keyed by building ID. */
const sprites = new Map();

/**
 * Build or fetch the cached synchronous vector sprite for a Utilities or Public Services building.
 * Returns null when Path2D/document is unavailable or `id` is unknown.
 * @param {string} id one of UTILITIES_SERVICES_IDS
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function getUtilitiesServicesSprite(id) {
  if (!svgReady() || typeof id !== 'string') return null;
  if (!Object.prototype.hasOwnProperty.call(BUILDERS, id)) return null;
  let sp = sprites.get(id);
  if (sp === undefined) {
    const scene = utilitiesServicesSvgScene(id);
    if (!scene) return null;
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawScene(ctx, scene));
    sprites.set(id, sp);
  }
  return sp;
}

/** Clear the Utilities & Public Services sprite cache. */
export function clearUtilitiesServicesSprites() {
  sprites.clear();
}

export { TILE_W, TILE_H };

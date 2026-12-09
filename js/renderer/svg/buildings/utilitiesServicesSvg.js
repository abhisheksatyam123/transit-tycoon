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

/** Additional utility building metadata (kept separate so UTILITIES_SERVICES_META stays at 8 entries). */
const EXTRA_UTILITIES_META = Object.freeze({
  heat_exchanger: Object.freeze({
    id: 'heat_exchanger',
    name: 'District Heat Exchanger',
    category: 'utilities',
    w: 1,
    h: 1,
    desc: 'Compact silver/slate manifold house on a concrete pad with twin cylindrical heat-exchanger drums, flanged #fb923c thermal headers & pressure gauges.',
  }),
  coal_power_plant: Object.freeze({
    id: 'coal_power_plant',
    name: 'Coal Power Plant',
    category: 'industrial',
    w: 3,
    h: 3,
    desc: 'Heavy 3x3 coal-fired power station with twin hyperboloid cooling towers, tall striped smokestack, boiler hall, inclined coal conveyor & transformer yard.',
  }),
  technical_services_office: Object.freeze({
    id: 'technical_services_office',
    name: 'Technical Services Office',
    category: 'civic',
    w: 2,
    h: 2,
    desc: 'Municipal technical services headquarters with brick-and-glass office wing, rooftop telemetry mast, twin-bay utility garage & fleet apron.',
  }),
  repair_workshop: Object.freeze({
    id: 'repair_workshop',
    name: 'Repair Workshop',
    category: 'industrial',
    w: 2,
    h: 2,
    desc: 'Industrial maintenance and repair workshop with clerestory roof monitor, twin service bays, yellow yard gantry crane & spare parts staging.',
  }),
  gas_station: Object.freeze({
    id: 'gas_station',
    name: 'Gas Station',
    category: 'commercial',
    w: 2,
    h: 1,
    desc: 'Roadside fuel station with wide illuminated red-and-white forecourt canopy, twin pump islands, glazed convenience kiosk & price totem.',
  }),
});

/** Deterministic smoke/steam stack anchors (sprite-local tile space relative to front-most tile) for utilities buildings. */
export const UTILITIES_SMOKE_ANCHORS = Object.freeze({
  coal_power_plant: Object.freeze([
    Object.freeze({ u: -1.85, v: -1.75, z: 42.5, kind: 'steam', size: 4.4 }),
    Object.freeze({ u: -0.95, v: -1.90, z: 42.5, kind: 'steam', size: 4.4 }),
    Object.freeze({ u: -2.08, v: -0.55, z: 74.5, kind: 'dark', size: 3.5 }),
  ]),
  heating_plant: Object.freeze([
    Object.freeze({ u: 0.28, v: -0.30, z: 70.5, kind: 'dark', size: 3.1, supplyScale: true }),
    Object.freeze({ u: -0.16, v: -0.14, z: 45.0, kind: 'steam', size: 3.8, supplyScale: true }),
  ]),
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
  glassGlint: '#cde9f7',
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
  thermalOrange: '#fb923c',
  thermalDark: '#c2410c',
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

/** Soft ground contact shadow beneath an isometric mass. */
function contactShadow(items, u0, v0, u1, v1, z = 0.22, pad = 0.04) {
  face(items, [
    u0 - pad * 0.4, v0 + pad * 0.4, z,
    u1 + pad, v0 + pad * 0.4, z,
    u1 + pad, v1 + pad * 1.1, z,
    u0 - pad * 0.4, v1 + pad * 1.1, z,
  ], 'rgba(20,28,36,0.22)');
}

/** Axis-aligned isometric box: left darkest (0.74), right mid (0.88), roof light (1.10). */
function box(items, u0, v0, u1, v1, z0, z1, color, opts = {}) {
  const edge = opts.edge === false ? null : (opts.edge || shade(color, 0.45));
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

/** Alternating corner stone quoins on a masonry building corner (u1, v1). */
function stoneQuoins(items, u1, v1, z0, z1, steps, color, size = 0.028) {
  const dz = (z1 - z0) / steps;
  for (let i = 0; i < steps; i++) {
    if (i % 2 !== 0) continue;
    const qa = z0 + i * dz;
    const qb = qa + dz * 0.86;
    face(items, [u1 - size, v1 + 0.006, qa, u1, v1 + 0.006, qa, u1, v1 + 0.006, qb, u1 - size, v1 + 0.006, qb], shade(color, 0.84), shade(color, 0.50), 0.45);
    face(items, [u1 + 0.006, v1 - size, qa, u1 + 0.006, v1, qa, u1 + 0.006, v1, qb, u1 + 0.006, v1 - size, qb], shade(color, 0.96), shade(color, 0.50), 0.45);
  }
}

/** Corrugated / standing-seam pitched gable roof with ridge cap and eave shadow. */
function gable(items, u0, v0, u1, v1, z, rh, ridge, color, gableColor = null) {
  const o = 0.03;
  const ru0 = u0 - o, ru1 = u1 + o, rv0 = v0 - o, rv1 = v1 + o;
  const e = shade(color, 0.42);
  const gCol = gableColor || shade(color, 0.78);
  const seamCol = shade(color, 0.64);
  face(items, [u0, v1, z - 1.1, u1, v1, z - 1.1, u1, v1, z, u0, v1, z], 'rgba(18,22,28,0.20)');
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [ru0, rv0, z, ru1, rv0, z, ru1, vm, z + rh, ru0, vm, z + rh], shade(color, 1.12), e, 0.8);
    face(items, [ru0, vm, z + rh, ru1, vm, z + rh, ru1, rv1, z, ru0, rv1, z], shade(color, 0.88), e, 0.8);
    const ribs = Math.max(2, Math.floor((ru1 - ru0) / 0.14));
    for (let i = 1; i < ribs; i++) {
      const uu = ru0 + (ru1 - ru0) * (i / ribs);
      line(items, [uu, rv1, z + 0.15], [uu, vm, z + rh - 0.1], seamCol, 0.42);
    }
    line(items, [ru0, vm, z + rh + 0.2], [ru1, vm, z + rh + 0.2], shade(color, 1.24), 1.05);
    face(items, [u1, v0, z, u1, v1, z, u1, vm, z + rh], gCol, shade(gCol, 0.48), 0.75);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [ru0, rv0, z, um, rv0, z + rh, um, rv1, z + rh, ru0, rv1, z], shade(color, 1.10), e, 0.8);
    face(items, [um, rv0, z + rh, ru1, rv0, z, ru1, rv1, z, um, rv1, z + rh], shade(color, 0.90), e, 0.8);
    const ribs = Math.max(2, Math.floor((rv1 - rv0) / 0.14));
    for (let i = 1; i < ribs; i++) {
      const vv = rv0 + (rv1 - rv0) * (i / ribs);
      line(items, [ru1, vv, z + 0.15], [um, vv, z + rh - 0.1], seamCol, 0.42);
    }
    line(items, [um, rv0, z + rh + 0.2], [um, rv1, z + rh + 0.2], shade(color, 1.24), 1.05);
    face(items, [u0, v1, z, u1, v1, z, um, v1, z + rh], gCol, shade(gCol, 0.48), 0.75);
  }
}

/** Hipped / mansard frustum roof. */
function hipRoof(items, u0, v0, u1, v1, z0, z1, insetU, insetV, color) {
  const e = shade(color, 0.42);
  const iu0 = u0 + insetU, iu1 = u1 - insetU;
  const iv0 = v0 + insetV, iv1 = v1 - insetV;
  face(items, [u0, v0, z0, u1, v0, z0, iu1, iv0, z1, iu0, iv0, z1], shade(color, 1.06), e, 0.7);
  face(items, [u0, v0, z0, u0, v1, z0, iu0, iv1, z1, iu0, iv0, z1], shade(color, 0.96), e, 0.7);
  face(items, [u0, v1, z0, u1, v1, z0, iu1, iv1, z1, iu0, iv1, z1], shade(color, 0.78), e, 0.8);
  face(items, [u1, v0, z0, u1, v1, z0, iu1, iv1, z1, iu1, iv0, z1], shade(color, 0.92), e, 0.8);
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

/** Classical fluted column with square plinth base, tapered shaft, and flared capital. */
function classicalColumn(items, u, v, z0, z1, r = 0.036, color = PAL.white) {
  const bH = Math.min(1.8, (z1 - z0) * 0.12);
  const cH = Math.min(1.8, (z1 - z0) * 0.12);
  box(items, u - r * 1.35, v - r * 1.35, u + r * 1.35, v + r * 1.35, z0, z0 + bH, shade(color, 0.94), { w: 0.5 });
  cyl(items, u, v, r, z0 + bH, z1 - cH, color, r * 0.88, { top: false, w: 0.55, segs: 6 });
  line(items, [u + r * 0.35, v + r * 0.35, z0 + bH + 0.4], [u + r * 0.3, v + r * 0.3, z1 - cH - 0.4], PAL.whitePure, 0.55);
  box(items, u - r * 1.45, v - r * 1.45, u + r * 1.45, v + r * 1.45, z1 - cH, z1, shade(color, 1.05), { w: 0.5 });
}

/** Recessed reflective rectangular window grid with sills, glints & mullions. */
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
        if (!isLit) {
          line(items, [lerp(wu0, wu1, 0.18), v1 + 0.008, lerp(wz0, wz1, 0.78)], [lerp(wu0, wu1, 0.82), v1 + 0.008, lerp(wz0, wz1, 0.25)], PAL.glassGlint, 0.5);
        }
        line(items, [wu0, v1 + 0.009, wz0 - 0.15], [wu1, v1 + 0.009, wz0 - 0.15], trim || PAL.limestoneLight, 0.65);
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
        if (!isLit) {
          line(items, [u1 + 0.008, lerp(wv0, wv1, 0.18), lerp(wz0, wz1, 0.78)], [u1 + 0.008, lerp(wv0, wv1, 0.82), lerp(wz0, wz1, 0.25)], PAL.glassGlint, 0.5);
        }
        line(items, [u1 + 0.009, wv0, wz0 - 0.15], [u1 + 0.009, wv1, wz0 - 0.15], trim || PAL.limestoneLight, 0.65);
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

/** Volumetric multi-cluster plaza tree (shadow sub-lobes, mid crown, sunlit rim & bark). */
function tree(items, u, v, z, r = 0.14, h = 11) {
  items.push({ d: uvEllipseD(u + 0.02, v + 0.02, z + 0.1, r * 0.78, r * 0.68, 12), fill: 'rgba(25,38,24,0.24)' });
  line(items, [u, v, z], [u, v, z + h * 0.48], PAL.wood, 1.8);
  line(items, [u - 0.008, v + 0.008, z + 0.3], [u - 0.008, v + 0.008, z + h * 0.44], '#422a18', 0.55);
  const c0 = P(u, v, z + h * 0.66);
  const c1 = P(u - r * 0.36, v + r * 0.26, z + h * 0.55);
  const c3 = P(u + r * 0.30, v + r * 0.18, z + h * 0.57);
  const c2 = P(u + r * 0.28, v - r * 0.24, z + h * 0.80);
  items.push({ d: circleD(c1[0], c1[1], r * 25), fill: PAL.lawnDark, stroke: shade(PAL.lawnDark, 0.55), w: 0.6 });
  items.push({ d: circleD(c3[0], c3[1], r * 23), fill: shade(PAL.lawn, 0.88), stroke: shade(PAL.lawnDark, 0.55), w: 0.6 });
  items.push({ d: circleD(c0[0], c0[1], r * 30), fill: PAL.lawn, stroke: shade(PAL.lawn, 0.52), w: 0.65 });
  items.push({ d: circleD(c2[0], c2[1], r * 20), fill: PAL.lawnBright });
  items.push({ d: circleD(c2[0] + r * 4, c2[1] - r * 3, r * 11), fill: shade(PAL.lawnBright, 1.15) });
}

/** Ground plot diamond for a [fw, fh] footprint anchored at front-most tile (0, 0). */
function groundPlot(items, fw, fh, fill, borderColor = null) {
  const u0 = -(fw - 1) - 0.48;
  const u1 = 0.48;
  const v0 = -(fh - 1) - 0.48;
  const v1 = 0.48;
  face(items, [u0, v0, 0, u1, v0, 0, u1, v1, 0, u0, v1, 0], fill, borderColor || shade(fill, 0.72), 0.75);
  // Concrete yard expansion joints & gravel stipple
  if (fill === PAL.gravel || fill === PAL.concrete || fill === PAL.paving) {
    const jCol = shade(fill, 0.82);
    line(items, [(u0 + u1) * 0.5, v0 + 0.04, 0.04], [(u0 + u1) * 0.5, v1 - 0.04, 0.04], jCol, 0.4);
    line(items, [u0 + 0.04, (v0 + v1) * 0.5, 0.04], [u1 - 0.04, (v0 + v1) * 0.5, 0.04], jCol, 0.4);
    for (let i = 0; i < 4; i++) {
      const gu = lerp(u0 + 0.1, u1 - 0.1, (i * 0.27 + 0.13) % 1);
      const gv = lerp(v0 + 0.1, v1 - 0.1, (i * 0.41 + 0.19) % 1);
      items.push({ d: uvEllipseD(gu, gv, 0.05, 0.018, 0.014, 8), fill: shade(fill, i % 2 ? 0.85 : 1.12) });
    }
  }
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
  // Underground cable trench cover connecting substation to BESS
  line(items, [-0.88, -1.08, 0.35], [-0.18, -1.08, 0.35], PAL.steelDark, 1.3);

  // Back chain-link perimeter fence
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

  // Transformer substation in back-left corner with ribbed ceramic insulators & overhead gantry
  contactShadow(items, -1.36, -1.36, -0.78, -0.82, 0.28, 0.04);
  box(items, -1.36, -1.36, -0.78, -0.82, 0.3, 1.8, PAL.concreteDark, { w: 0.65 });
  box(items, -1.30, -1.30, -0.88, -0.90, 1.8, 12.5, PAL.steel, { w: 0.75 });
  band(items, -1.30, -1.30, -0.88, -0.90, 3.0, 4.4, PAL.hazardYellow);
  for (let i = 0; i < 4; i++) {
    const fv = lerp(-1.26, -0.94, i / 3);
    line(items, [-0.87, fv, 3.2], [-0.87, fv, 11.4], PAL.steelDark, 1.1);
  }
  // High-voltage ribbed ceramic insulator bushings & overhead busbar gantry
  for (const [bu, bv] of [[-1.20, -1.16], [-1.08, -1.16], [-0.96, -1.16]]) {
    cyl(items, bu, bv, 0.032, 12.5, 18.5, PAL.white, 0.024, { w: 0.55, segs: 6 });
    items.push({ d: uvEllipseD(bu, bv, 14.5, 0.036, 0.036, 10), fill: 'none', stroke: PAL.steelDark, w: 0.55 });
    items.push({ d: uvEllipseD(bu, bv, 16.5, 0.032, 0.032, 10), fill: 'none', stroke: PAL.steelDark, w: 0.55 });
    line(items, [bu, bv, 18.5], [bu, bv, 20.5], PAL.gold, 1.0);
  }
  line(items, [-1.20, -1.16, 20.2], [-0.96, -1.16, 20.2], PAL.steelDark, 0.9);
  // Substation lightning arrestor spire
  line(items, [-1.28, -1.28, 12.5], [-1.28, -1.28, 24.5], PAL.steelLight, 0.9);

  // Battery Energy Storage System (BESS) cabinets along back-right
  for (let i = 0; i < 3; i++) {
    const bv0 = -1.30 + i * 0.34;
    const bv1 = bv0 + 0.28;
    contactShadow(items, -0.18, bv0, 0.30, bv1, 0.34, 0.03);
    box(items, -0.18, bv0, 0.30, bv1, 0.4, 11.0, PAL.white, { w: 0.7 });
    face(items, [0.306, bv0 + 0.05, 8.2, 0.306, bv0 + 0.13, 8.2, 0.306, bv0 + 0.13, 9.6, 0.306, bv0 + 0.05, 9.6], PAL.ecoGreen, PAL.steelDark, 0.45);
    line(items, [0.306, bv0 + 0.17, 3.0], [0.306, bv0 + 0.24, 3.0], PAL.steelDark, 0.8);
    line(items, [0.306, bv0 + 0.17, 5.0], [0.306, bv0 + 0.24, 5.0], PAL.steelDark, 0.8);
    line(items, [0.306, bv0 + 0.17, 7.0], [0.306, bv0 + 0.24, 7.0], PAL.steelDark, 0.8);
  }

  // Tilted deep-blue photovoltaic solar panel arrays in crisp aluminum frames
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
      contactShadow(items, row.u0 + 0.03, sv0 + 0.02, row.u1, sv1, 0.30, 0.025);
      line(items, [row.u0 + 0.06, sv0 + 0.06, 0.3], [row.u0 + 0.06, sv0 + 0.06, 9.8], PAL.steelDark, 1.3);
      line(items, [row.u0 + 0.06, sv1 - 0.06, 0.3], [row.u0 + 0.06, sv1 - 0.06, 9.8], PAL.steelDark, 1.3);
      line(items, [row.u1 - 0.05, sv0 + 0.06, 0.3], [row.u1 - 0.05, sv0 + 0.06, 3.6], PAL.steelDark, 1.2);
      line(items, [row.u1 - 0.05, sv1 - 0.06, 0.3], [row.u1 - 0.05, sv1 - 0.06, 3.6], PAL.steelDark, 1.2);
      // Cross brace under solar rack
      line(items, [row.u0 + 0.06, sv0 + 0.06, 3.0], [row.u1 - 0.05, sv0 + 0.06, 3.2], PAL.steel, 0.75);
      face(items, [
        row.u0, sv0, 10.6,
        row.u1, sv0, 3.4,
        row.u1, sv1, 3.4,
        row.u0, sv1, 10.6,
      ], PAL.aluminum, PAL.steelDark, 0.9);
      // Beveled solar frame upper highlight & lower shadow lip
      line(items, [row.u0, sv0, 10.7], [row.u0, sv1, 10.7], PAL.whitePure, 0.7);
      line(items, [row.u1, sv0, 3.3], [row.u1, sv1, 3.3], PAL.steelDark, 0.8);
      const pad = 0.025;
      face(items, [
        row.u0 + pad, sv0 + pad, 10.3,
        row.u1 - pad, sv0 + pad, 3.7,
        row.u1 - pad, sv1 - pad, 3.7,
        row.u0 + pad, sv1 - pad, 10.3,
      ], PAL.solarDeep, PAL.aluminum, 0.65);
      face(items, [
        lerp(row.u0, row.u1, 0.16), sv0 + pad, 9.2,
        lerp(row.u0, row.u1, 0.42), sv0 + pad, 7.4,
        lerp(row.u0, row.u1, 0.42), sv1 - pad, 7.4,
        lerp(row.u0, row.u1, 0.16), sv1 - pad, 9.2,
      ], PAL.solarMid);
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

function buildWindTurbine(items, opts = null) {
  groundPlot(items, 1, 1, PAL.lawn, PAL.lawnDark);
  face(items, [-0.42, -0.42, 0.1, 0.42, -0.42, 0.1, 0.42, 0.42, 0.1, -0.42, 0.42, 0.1], PAL.lawnBright);
  face(items, [0.02, -0.09, 0.2, 0.48, -0.09, 0.2, 0.48, 0.11, 0.2, 0.02, 0.11, 0.2], PAL.gravel, PAL.pavingDark, 0.6);

  // Soft ground contact shadow & poured concrete foundation pad + bolt ring
  items.push({ d: uvEllipseD(0.03, 0.03, 0.18, 0.28, 0.28, 18), fill: 'rgba(22,32,24,0.22)' });
  cyl(items, 0, 0, 0.25, 0.2, 2.8, PAL.concreteLight, 0.24, { w: 0.75, segs: 10 });
  items.push({ d: uvEllipseD(0, 0, 2.9, 0.17, 0.17, 16), fill: PAL.concrete, stroke: PAL.steelDark, w: 0.65 });

  // Ground-level electrical inverter cabinet beside tower base
  box(items, -0.34, -0.26, -0.18, -0.10, 0.3, 6.2, PAL.concreteLight, { w: 0.65 });
  face(items, [-0.175, -0.22, 4.0, -0.175, -0.15, 4.0, -0.175, -0.15, 5.2, -0.175, -0.22, 5.2], PAL.ecoGreen, PAL.steelDark, 0.45);
  line(items, [-0.18, -0.18, 1.4], [-0.12, -0.08, 1.4], PAL.steelDark, 1.0);

  // Tall sleek tapered white steel tower (3 stacked frustums for subtle flange rings)
  cyl(items, 0, 0, 0.13, 2.8, 28, PAL.white, 0.105, { top: false, w: 0.75 });
  cyl(items, 0, 0, 0.105, 28, 54, PAL.white, 0.082, { top: false, w: 0.75 });
  cyl(items, 0, 0, 0.082, 54, 76, PAL.white, 0.064, { top: true, w: 0.75 });

  face(items, [0.10, -0.05, 3.0, 0.10, 0.05, 3.0, 0.10, 0.05, 8.8, 0.10, -0.05, 8.8], PAL.steelDark, PAL.aluminum, 0.6);
  items.push({ d: uvEllipseD(0, 0, 28, 0.106, 0.106, 16), fill: 'none', stroke: PAL.steel, w: 0.6 });
  items.push({ d: uvEllipseD(0, 0, 54, 0.083, 0.083, 16), fill: 'none', stroke: PAL.steel, w: 0.6 });

  // Sleek louvered hub nacelle housing atop tower with rear heat exchanger & anemometer
  box(items, -0.12, -0.08, 0.16, 0.08, 74.5, 82.5, PAL.white, { w: 0.75 });
  for (const lu of [-0.08, -0.03, 0.02]) {
    line(items, [lu, 0.082, 76.2], [lu, 0.082, 80.5], PAL.steelDark, 0.55);
  }
  line(items, [0.06, -0.08, 82.55], [0.06, 0.08, 82.55], PAL.steel, 0.5);
  face(items, [-0.10, -0.06, 82.7, -0.01, -0.06, 82.7, -0.01, 0.06, 82.7, -0.10, 0.06, 82.7], PAL.steelLight, PAL.steelDark, 0.5);
  line(items, [-0.06, 0, 82.5], [-0.06, 0, 86.0], PAL.steelDark, 1.0);
  const beaconPt = P(-0.06, 0, 86.5);
  items.push({ d: circleD(beaconPt[0], beaconPt[1], 1.7), fill: PAL.fireRedBright, stroke: PAL.brickDark, w: 0.5 });

  const hub = P(0.19, 0, 78.5);
  const hx = hub[0], hy = hub[1];

  if (!(opts && opts.omitBlades)) {
    const bladeAngles = [-98, 22, 142];
    const bladeLen = 28;
    for (const deg of bladeAngles) {
      const rad = (deg * Math.PI) / 180;
      const dx = Math.cos(rad), dy = Math.sin(rad);
      const nx = -dy, ny = dx;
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
      items.push({
        d: polyD([pRootB, pMidB, pTip]),
        fill: PAL.aluminum,
      });
      const pStripeA = [hx + dx * (bladeLen - 5.5) + nx * 0.9, hy + dy * (bladeLen - 5.5) + ny * 0.9];
      const pStripeB = [hx + dx * (bladeLen - 5.5) - nx * 0.6, hy + dy * (bladeLen - 5.5) - ny * 0.6];
      items.push({
        d: polyD([pStripeA, pTip, pStripeB]),
        fill: PAL.fireRed,
        stroke: PAL.brickDark,
        w: 0.45,
      });
    }
  }

  items.push({ d: circleD(hx, hy, 4.1), fill: PAL.whitePure, stroke: PAL.steelDark, w: 0.85 });
  items.push({ d: circleD(hx + 1.0, hy - 0.8, 1.8), fill: PAL.aluminum });
}

/* ============================================================================================== *
 * 3. MUNICIPAL WATER TOWER (water_tower, utilities, 1×1)
 * ============================================================================================== */

function buildWaterTower(items) {
  groundPlot(items, 1, 1, PAL.paving, PAL.pavingDark);
  face(items, [-0.44, -0.44, 0.15, 0.44, -0.44, 0.15, 0.44, 0.44, 0.15, -0.44, 0.44, 0.15], PAL.concreteLight, PAL.concreteDark, 0.65);

  // Back perimeter utility fence
  line(items, [-0.43, -0.43, 4.5], [0.43, -0.43, 4.5], PAL.steel, 0.7);
  line(items, [-0.43, -0.43, 4.5], [-0.43, 0.43, 4.5], PAL.steel, 0.7);
  for (const t of [-0.43, -0.14, 0.14, 0.43]) {
    line(items, [t, -0.43, 0.2], [t, -0.43, 5.0], PAL.steelDark, 0.7);
    line(items, [-0.43, t, 0.2], [-0.43, t, 5.0], PAL.steelDark, 0.7);
  }

  // Contact shadow & brick pump house tucked underneath steel lattice legs
  contactShadow(items, -0.22, -0.22, 0.22, 0.22, 0.20, 0.035);
  box(items, -0.23, -0.23, 0.23, 0.23, 0.2, 1.8, PAL.limestone, { w: 0.6 });
  box(items, -0.22, -0.22, 0.22, 0.22, 1.8, 14.5, PAL.brick, { w: 0.75 });
  band(items, -0.23, -0.23, 0.23, 0.23, 13.5, 15.2, PAL.limestone);
  face(items, [-0.08, 0.226, 1.8, 0.08, 0.226, 1.8, 0.08, 0.226, 9.8, -0.08, 0.226, 9.8], PAL.steelDark, PAL.limestone, 0.6);
  face(items, [0.226, -0.10, 5.5, 0.226, 0.10, 5.5, 0.226, 0.10, 10.5, 0.226, -0.10, 10.5], PAL.glassDark, PAL.limestone, 0.55);

  // 4 concrete leg footings + angled steel lattice legs rising from z=1 to z=47
  const legs = [
    { bu: -0.34, bv: -0.34, tu: -0.22, tv: -0.22 },
    { bu: -0.34, bv: 0.34, tu: -0.22, tv: 0.22 },
    { bu: 0.34, bv: -0.34, tu: 0.22, tv: -0.22 },
    { bu: 0.34, bv: 0.34, tu: 0.22, tv: 0.22 },
  ];
  for (const l of legs) {
    box(items, l.bu - 0.05, l.bv - 0.05, l.bu + 0.05, l.bv + 0.05, 0.2, 3.0, PAL.concreteDark, { w: 0.55 });
  }

  // Central vertical riser standpipe with bolted flange collars
  cyl(items, 0, 0, 0.075, 14.5, 48, PAL.steel, 0.075, { top: false, w: 0.7 });
  for (const fz of [24, 36]) {
    items.push({ d: uvEllipseD(0, 0, fz, 0.086, 0.086, 12), fill: 'none', stroke: PAL.steelDark, w: 0.75 });
  }

  // Lattice cross-bracing between adjacent legs at 2 tiers
  const legPt = (l, t) => [lerp(l.bu, l.tu, t), lerp(l.bv, l.tv, t), lerp(2.5, 47, t)];
  const pairs = [[0, 1], [0, 2], [1, 3], [2, 3]];
  for (const [i, j] of pairs) {
    const a = legs[i], b = legs[j];
    for (const [t0, t1] of [[0.28, 0.62], [0.62, 0.96]]) {
      const a0 = legPt(a, t0), a1 = legPt(a, t1);
      const b0 = legPt(b, t0), b1 = legPt(b, t1);
      line(items, a0, b0, PAL.steelDark, 0.95);
      line(items, a0, b1, PAL.steel, 0.85);
      line(items, b0, a1, PAL.steel, 0.85);
    }
  }
  for (const l of legs) {
    line(items, [l.bu, l.bv, 2.5], [l.tu, l.tv, 47.5], PAL.steelDark, 2.1);
    line(items, [l.bu, l.bv, 2.5], [l.tu, l.tv, 47.5], PAL.steelLight, 0.8);
  }

  // Maintenance catwalk ring, radial brackets & safety handrail
  items.push({ d: uvEllipseD(0, 0, 47.5, 0.39, 0.39, 22), fill: PAL.steel, stroke: PAL.steelDark, w: 0.85 });
  items.push({ d: uvEllipseD(0, 0, 51.0, 0.39, 0.39, 22), fill: 'none', stroke: PAL.steelDark, w: 0.8 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rx = Math.cos(a) * 0.38, ry = Math.sin(a) * 0.38;
    line(items, [rx, ry, 47.5], [rx, ry, 51.0], PAL.steelDark, 0.75);
  }

  // Banded cylindrical municipal water tank with specular highlight
  cyl(items, 0, 0, 0.32, 48, 76, PAL.waterBlue, 0.32, { top: true, w: 0.85, segs: 12 });
  line(items, [0.22, -0.12, 49.5], [0.22, -0.12, 74.5], PAL.skyGlass, 1.1);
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

  // Conical municipal roof with standing seams & finial lightning rod
  cyl(items, 0, 0, 0.35, 75.5, 91, PAL.slate, 0.03, { top: false, w: 0.8, segs: 12 });
  for (const deg of [-20, 25, 70, 115]) {
    const rad = (deg * Math.PI) / 180;
    line(items, [0.34 * Math.cos(rad), 0.34 * Math.sin(rad), 75.8], [0, 0, 91.0], PAL.steelLight, 0.55);
  }
  cyl(items, 0, 0, 0.05, 90, 93, PAL.steelLight, 0.02, { top: true, w: 0.6, segs: 6 });
  line(items, [0, 0, 93], [0, 0, 100], PAL.steelDark, 1.1);

  // Caged steel access ladder up front-right leg to catwalk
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
  face(items, [u0 + 0.08, v0 + 0.08, 0.2, u1 - 0.08, v0 + 0.08, 0.2, u1 - 0.08, v1 - 0.08, 0.2, u0 + 0.08, v1 - 0.08, 0.2], PAL.concreteLight, PAL.concreteDark, 0.6);
  face(items, [-0.12, -0.22, 0.3, 0.38, -0.22, 0.3, 0.38, 0.38, 0.3, -0.12, 0.38, 0.3], PAL.paving, PAL.hazardYellow, 0.85);
  face(items, [-1.42, 0.26, 0.25, -0.34, 0.26, 0.25, -0.34, 0.42, 0.25, -1.42, 0.42, 0.25], PAL.lawn, PAL.lawnDark, 0.6);
  contactShadow(items, -1.32, -1.26, -0.14, 0.12, 0.26, 0.045);

  // Clean filtered exhaust stack with baghouse collar
  cyl(items, -1.18, -1.18, 0.15, 0.5, 58, PAL.white, 0.11, { top: true, w: 0.8 });
  cyl(items, -1.18, -1.18, 0.135, 39, 45, PAL.ecoGreen, 0.13, { top: false, w: 0.65 });
  cyl(items, -1.18, -1.18, 0.13, 58, 63, PAL.steelLight, 0.13, { top: true, w: 0.7 });

  // Main eco-industrial sorting hall with concrete plinth
  box(items, -1.33, -1.27, -0.13, 0.13, 0.4, 2.2, PAL.concreteDark, { w: 0.7 });
  box(items, -1.32, -1.26, -0.14, 0.12, 2.2, 29, PAL.white, { w: 0.85 });
  band(items, -1.33, -1.27, -0.13, 0.13, 24.5, 27.5, PAL.ecoGreen);
  windowGrid(items, -1.26, -1.20, -0.20, 0.06, 18.0, 23.8, 5, 4, 1, {
    glassL: PAL.skyGlass, glassR: PAL.cobaltBright, trim: PAL.steelDark, wFrac: 0.72, hFrac: 0.75,
  });

  // Living green roof with planter parapet & skylights
  box(items, -1.34, -1.28, -0.12, 0.14, 29.0, 31.8, PAL.concrete, { w: 0.75 });
  face(items, [-1.26, -1.20, 32.0, -0.20, -1.20, 32.0, -0.20, 0.06, 32.0, -1.26, 0.06, 32.0], PAL.greenRoof, PAL.lawnDark, 0.7);
  face(items, [-1.18, -1.12, 32.2, -0.78, -1.12, 32.2, -0.78, -0.42, 32.2, -1.18, -0.42, 32.2], PAL.greenRoofHi);
  face(items, [-0.66, -0.68, 32.2, -0.28, -0.68, 32.2, -0.28, -0.04, 32.2, -0.66, -0.04, 32.2], PAL.greenRoofHi);
  for (const su of [-1.02, -0.52]) {
    box(items, su - 0.14, -0.24, su + 0.14, -0.04, 32.0, 34.4, PAL.skyGlass, { w: 0.65 });
  }

  // 3 bright color-coded sorting bay roll-up doors with safety bollards
  const baySpecs = [
    { u0: -1.22, u1: -0.92, col: PAL.policeBlue },
    { u0: -0.86, u1: -0.56, col: PAL.plasticAmber },
    { u0: -0.50, u1: -0.20, col: PAL.ecoGreen },
  ];
  for (const b of baySpecs) {
    box(items, b.u0 - 0.02, 0.12, b.u1 + 0.02, 0.22, 13.8, 15.2, b.col, { w: 0.6 });
    face(items, [b.u0, 0.128, 0.6, b.u1, 0.128, 0.6, b.u1, 0.128, 13.5, b.u0, 0.128, 13.5], shade(b.col, 0.82), PAL.steelDark, 0.75);
    for (const sz of [3.5, 6.5, 9.5, 12.0]) {
      line(items, [b.u0 + 0.02, 0.132, sz], [b.u1 - 0.02, 0.132, sz], shade(b.col, 0.52), 0.65);
    }
    cyl(items, b.u0 - 0.02, 0.17, 0.018, 0.3, 2.8, PAL.hazardYellow, 0.018, { top: true, w: 0.45, segs: 6 });
  }

  // Elevated intake hopper & inclined enclosed conveyor chute with support bent
  box(items, 0.06, -1.16, 0.38, -0.76, 0.4, 10.5, PAL.steel, { w: 0.75 });
  box(items, 0.04, -1.18, 0.40, -0.74, 10.5, 13.2, PAL.ecoGreen, { w: 0.7 });
  line(items, [0.02, -0.90, 0.4], [0.02, -0.90, 17.5], PAL.steelDark, 1.3);
  face(items, [-0.14, -0.90, 22.5, 0.20, -0.90, 12.2, 0.20, -0.90, 16.5, -0.14, -0.90, 26.8], PAL.steelLight, PAL.steelDark, 0.8);
  face(items, [-0.14, -1.04, 26.8, 0.20, -1.04, 16.5, 0.20, -0.90, 16.5, -0.14, -0.90, 26.8], PAL.aluminum, PAL.steelDark, 0.75);
  face(items, [-0.10, -0.895, 22.8, 0.16, -0.895, 14.8, 0.16, -0.895, 16.2, -0.10, -0.895, 24.4], PAL.skyGlass, PAL.steelDark, 0.55);

  // Baled recycling stacks staged in front-right yard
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
  face(items, [u0 + 0.06, -0.10, 0.2, u1 - 0.06, -0.10, 0.2, u1 - 0.06, v1 - 0.06, 0.2, u0 + 0.06, v1 - 0.06, 0.2], PAL.concreteLight, PAL.concreteDark, 0.65);
  line(items, [u0 + 0.10, v1 - 0.08, 0.3], [u1 - 0.10, v1 - 0.08, 0.3], PAL.fireRed, 1.4);
  contactShadow(items, -1.30, -1.16, 0.36, -0.02, 0.24, 0.045);

  // Tall brick hose-drying tower at back-left corner with stone quoins
  box(items, -1.36, -1.36, -0.86, -0.86, 0.4, 62, PAL.brick, { w: 0.85 });
  stoneQuoins(items, -0.86, -0.86, 36.4, 59.0, 6, PAL.limestoneLight, 0.024);
  band(items, -1.38, -1.38, -0.84, -0.84, 59.5, 62.8, PAL.limestone);
  band(items, -1.37, -1.37, -0.85, -0.85, 34.0, 36.2, PAL.limestone);
  for (const su of [-1.22, -1.02]) {
    face(items, [su - 0.03, -0.854, 40, su + 0.03, -0.854, 40, su + 0.03, -0.854, 56, su - 0.03, -0.854, 56], PAL.iron, PAL.limestone, 0.5);
  }
  for (const sv of [-1.22, -1.02]) {
    face(items, [-0.854, sv - 0.03, 40, -0.854, sv + 0.03, 40, -0.854, sv + 0.03, 56, -0.854, sv - 0.03, 56], PAL.iron, PAL.limestone, 0.5);
  }
  line(items, [-1.11, -1.11, 62.5], [-1.11, -1.11, 72.5], PAL.steelDark, 1.2);
  const sirenPt = P(-1.11, -1.11, 73.2);
  items.push({ d: circleD(sirenPt[0], sirenPt[1], 2.0), fill: PAL.fireRedBright, stroke: PAL.brickDark, w: 0.55 });

  // Main red-brick & glass metropolitan firehouse with limestone plinth & corner quoins
  box(items, -1.32, -1.18, 0.10, 0.00, 0.4, 2.2, PAL.limestone, { w: 0.7 });
  box(items, -1.30, -1.16, 0.08, -0.02, 2.2, 33, PAL.brickWarm, { w: 0.85 });
  stoneQuoins(items, 0.08, -0.02, 2.6, 31.0, 7, PAL.limestoneLight, 0.028);
  band(items, -1.32, -1.18, 0.10, 0.00, 16.5, 18.6, PAL.limestone);
  band(items, -1.32, -1.18, 0.10, 0.00, 31.2, 33.8, PAL.limestone);
  band(items, -1.31, -1.17, 0.09, -0.01, 18.6, 20.6, PAL.fireRed);
  face(items, [-1.24, -1.10, 33.8, 0.02, -1.10, 33.8, 0.02, -0.08, 33.8, -1.24, -0.08, 33.8], PAL.slate, PAL.steelDark, 0.65);

  windowGrid(items, -1.22, -1.08, 0.00, -0.08, 21.5, 30.2, 4, 3, 1, {
    glassL: PAL.glassDark, glassR: PAL.glassMid, lit: PAL.litWarm, litMod: 3, trim: PAL.limestone, wFrac: 0.64, hFrac: 0.72,
  });

  // Glass-walled dispatch & reception wing on front-right with diagonal glass glint
  box(items, 0.08, -0.96, 0.36, -0.08, 0.4, 18.5, PAL.limestone, { w: 0.75 });
  face(items, [0.366, -0.88, 1.5, 0.366, -0.16, 1.5, 0.366, -0.16, 16.2, 0.366, -0.88, 16.2], PAL.skyGlass, PAL.steelDark, 0.7);
  line(items, [0.368, -0.80, 14.5], [0.368, -0.32, 3.8], PAL.whitePure, 0.95);
  for (const mv of [-0.64, -0.40]) {
    line(items, [0.368, mv, 1.5], [0.368, mv, 16.2], PAL.aluminum, 0.75);
  }
  band(items, 0.07, -0.97, 0.37, -0.07, 16.5, 18.8, PAL.fireRed);

  // Twin arched red apparatus bay doors with limestone keystones & roll-up slat trim
  for (const bayU of [-0.94, -0.34]) {
    archedOpeningLeft(items, bayU, -0.012, 0.4, 15.6, 0.25, PAL.limestone, PAL.brickDark);
    archedOpeningLeft(items, bayU, -0.008, 0.4, 14.8, 0.21, PAL.iron, PAL.fireRed);
    face(items, [bayU - 0.19, -0.005, 10.6, bayU + 0.19, -0.005, 10.6, bayU + 0.19, -0.005, 13.8, bayU - 0.19, -0.005, 13.8], PAL.fireRed, PAL.brickDark, 0.65);
    line(items, [bayU - 0.18, -0.003, 11.7], [bayU + 0.18, -0.003, 11.7], PAL.brickDark, 0.55);
    line(items, [bayU - 0.18, -0.003, 12.8], [bayU + 0.18, -0.003, 12.8], PAL.brickDark, 0.55);
    // Keystone block at arch crown
    face(items, [bayU - 0.025, -0.002, 14.6, bayU + 0.025, -0.002, 14.6, bayU + 0.03, -0.002, 16.2, bayU - 0.03, -0.002, 16.2], PAL.whitePure, PAL.brickDark, 0.45);
  }

  // Parked red fire engine nose peeking out of the right-hand apparatus bay
  box(items, -0.49, -0.04, -0.19, 0.28, 1.6, 9.2, PAL.fireRedBright, { w: 0.75 });
  face(items, [-0.46, 0.286, 5.4, -0.22, 0.286, 5.4, -0.22, 0.286, 8.3, -0.46, 0.286, 8.3], PAL.skyGlass, PAL.iron, 0.65);
  line(items, [-0.43, 0.288, 7.8], [-0.30, 0.288, 5.8], PAL.whitePure, 0.7);
  face(items, [-0.43, 0.286, 2.5, -0.25, 0.286, 2.5, -0.25, 0.286, 4.7, -0.43, 0.286, 4.7], PAL.aluminum, PAL.steelDark, 0.6);
  line(items, [-0.48, 0.288, 2.0], [-0.20, 0.288, 2.0], PAL.hazardYellow, 1.3);
  const hlL = P(-0.45, 0.29, 3.3), hlR = P(-0.23, 0.29, 3.3);
  items.push({ d: circleD(hlL[0], hlL[1], 1.3), fill: PAL.litWarm, stroke: PAL.steelDark, w: 0.4 });
  items.push({ d: circleD(hlR[0], hlR[1], 1.3), fill: PAL.litWarm, stroke: PAL.steelDark, w: 0.4 });
  box(items, -0.44, 0.10, -0.34, 0.18, 9.2, 10.6, PAL.fireRedBright, { w: 0.45 });
  box(items, -0.34, 0.10, -0.24, 0.18, 9.2, 10.6, PAL.beaconCyan, { w: 0.45 });

  // Classic red fire hydrant & flagpole on apron corners
  cyl(items, 0.34, 0.30, 0.04, 0.3, 4.6, PAL.fireRedBright, 0.036, { top: true, w: 0.55, segs: 6 });
  line(items, [-1.32, 0.32, 0.3], [-1.32, 0.32, 20.0], PAL.white, 1.0);
  face(items, [-1.32, 0.32, 15.8, -1.16, 0.28, 15.2, -1.16, 0.28, 19.4, -1.32, 0.32, 20.0], PAL.fireRed, PAL.gold, 0.55);
}

/* ============================================================================================== *
 * 6. POLICE HEADQUARTERS (police_hq, services, 2×2)
 * ============================================================================================== */

function buildPoliceHq(items) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.pavingLight, PAL.granite);
  face(items, [u0 + 0.06, v0 + 0.06, 0.3, u1 - 0.06, v0 + 0.06, 0.3, u1 - 0.06, v1 - 0.06, 0.3, u0 + 0.06, v1 - 0.06, 0.3], PAL.graniteLight, PAL.granite, 0.65);
  contactShadow(items, -1.28, -1.28, 0.24, 0.14, 0.34, 0.045);

  // Main limestone & cobalt-blue glass headquarters tower
  box(items, -1.28, -1.28, 0.24, 0.14, 0.4, 44, PAL.limestone, { w: 0.85 });
  band(items, -1.30, -1.30, 0.26, 0.16, 0.4, 6.5, PAL.granite);
  band(items, -1.30, -1.30, 0.26, 0.16, 40.2, 42.4, PAL.policeBlue);
  band(items, -1.31, -1.31, 0.27, 0.17, 42.4, 43.3, PAL.beaconCyan);
  band(items, -1.30, -1.30, 0.26, 0.16, 43.3, 45.2, PAL.limestoneLight);

  windowGrid(items, -1.20, -1.20, 0.16, 0.06, 18.0, 39.2, 5, 5, 3, {
    glassL: PAL.cobaltGlass, glassR: PAL.cobaltBright, lit: PAL.skyGlass, litMod: 4, trim: PAL.limestoneLight, wFrac: 0.68, hFrac: 0.72,
  });
  windowGrid(items, -1.22, -1.20, -0.84, 0.06, 7.5, 16.5, 1, 4, 1, {
    glassL: PAL.cobaltGlass, glassR: PAL.cobaltBright, trim: PAL.limestoneLight, wFrac: 0.68, hFrac: 0.72,
  });
  windowGrid(items, -0.18, -1.20, 0.18, 0.06, 7.5, 16.5, 1, 0, 1, {
    glassL: PAL.cobaltGlass, trim: PAL.limestoneLight, wFrac: 0.68, hFrac: 0.72,
  });

  // Projecting columned badge entrance portico with classical fluted columns
  box(items, -0.86, 0.14, -0.16, 0.40, 0.3, 2.0, PAL.graniteLight, { w: 0.65 });
  box(items, -0.82, 0.14, -0.20, 0.34, 2.0, 3.6, PAL.limestoneLight, { w: 0.65 });
  face(items, [-0.74, 0.148, 3.6, -0.28, 0.148, 3.6, -0.28, 0.148, 14.5, -0.74, 0.148, 14.5], PAL.glassDark, PAL.aluminum, 0.7);
  for (const cu of [-0.78, -0.60, -0.42, -0.24]) {
    classicalColumn(items, cu, 0.28, 3.6, 16.2, 0.034, PAL.limestoneLight);
  }
  box(items, -0.84, 0.12, -0.18, 0.34, 16.0, 19.6, PAL.limestoneLight, { w: 0.75 });
  band(items, -0.85, 0.11, -0.17, 0.35, 16.6, 17.8, PAL.policeBlue);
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

  // Rooftop Helipad ('H') with perimeter marker dots
  face(items, [-1.22, -1.22, 45.3, 0.18, -1.22, 45.3, 0.18, 0.08, 45.3, -1.22, 0.08, 45.3], PAL.slate, PAL.steelDark, 0.7);
  const hu = -0.52, hv = -0.57, hz = 45.6;
  items.push({ d: uvEllipseD(hu, hv, hz, 0.48, 0.48, 24), fill: PAL.asphalt, stroke: PAL.hazardYellow, w: 1.4 });
  items.push({ d: uvEllipseD(hu, hv, hz + 0.1, 0.40, 0.40, 22), fill: 'none', stroke: PAL.whitePure, w: 0.65 });
  line(items, [hu - 0.18, hv - 0.20, hz + 0.2], [hu - 0.18, hv + 0.20, hz + 0.2], PAL.hazardYellow, 2.2);
  line(items, [hu + 0.18, hv - 0.20, hz + 0.2], [hu + 0.18, hv + 0.20, hz + 0.2], PAL.hazardYellow, 2.2);
  line(items, [hu - 0.18, hv, hz + 0.2], [hu + 0.18, hv, hz + 0.2], PAL.hazardYellow, 2.2);

  // Rooftop radio mast & twin blue beacon domes
  line(items, [-1.14, -1.14, 45.3], [-1.14, -1.14, 62.0], PAL.steelDark, 1.1);
  line(items, [-1.22, -1.14, 56.0], [-1.06, -1.14, 56.0], PAL.steelLight, 0.9);
  const b1 = P(-1.22, 0.10, 46.2), b2 = P(0.18, 0.10, 46.2);
  items.push({ d: circleD(b1[0], b1[1], 1.8), fill: PAL.beaconCyan, stroke: PAL.policeBlue, w: 0.6 });
  items.push({ d: circleD(b2[0], b2[1], 1.8), fill: PAL.beaconCyan, stroke: PAL.policeBlue, w: 0.6 });

  // Ceremonial flagpole & security bollards along front plaza edge
  line(items, [-1.26, 0.34, 0.3], [-1.26, 0.34, 21.0], PAL.white, 1.0);
  face(items, [-1.26, 0.34, 16.8, -1.10, 0.30, 16.2, -1.10, 0.30, 20.4, -1.26, 0.34, 21.0], PAL.policeBlue, PAL.gold, 0.55);
  for (const bu of [-1.16, -0.96, -0.06, 0.16]) {
    cyl(items, bu, 0.36, 0.025, 0.3, 3.0, PAL.steelDark, 0.025, { top: true, w: 0.45, segs: 6 });
  }
}

/* ============================================================================================== *
 * 7. HERITAGE POST OFFICE (post_office, services, 1×1)
 * ============================================================================================== */

function buildPostOffice(items) {
  groundPlot(items, 1, 1, PAL.paving, PAL.pavingDark);
  face(items, [-0.44, -0.44, 0.15, 0.44, -0.44, 0.15, 0.44, 0.44, 0.15, -0.44, 0.44, 0.15], PAL.pavingLight, PAL.pavingDark, 0.6);
  contactShadow(items, -0.38, -0.38, 0.24, 0.22, 0.18, 0.035);

  // Heritage stone-and-brick post office main block with corner stone quoins
  box(items, -0.38, -0.38, 0.24, 0.22, 0.2, 11.5, PAL.limestone, { w: 0.8 });
  box(items, -0.38, -0.38, 0.24, 0.22, 11.5, 27.5, PAL.brickWarm, { w: 0.8 });
  stoneQuoins(items, 0.24, 0.22, 12.6, 26.2, 5, PAL.limestoneLight, 0.024);
  band(items, -0.39, -0.39, 0.25, 0.23, 10.8, 12.6, PAL.limestoneLight);
  band(items, -0.40, -0.40, 0.26, 0.24, 26.2, 28.4, PAL.limestoneLight);

  hipRoof(items, -0.40, -0.40, 0.26, 0.24, 28.4, 38.5, 0.15, 0.15, PAL.slate);

  // Central heritage clock pediment rising on front-left facade
  face(items, [-0.26, 0.245, 27.8, 0.12, 0.245, 27.8, -0.07, 0.245, 41.5], PAL.limestoneLight, PAL.granite, 0.9);
  face(items, [-0.21, 0.25, 29.0, 0.07, 0.25, 29.0, -0.07, 0.25, 39.2], PAL.limestone, PAL.granite, 0.6);
  items.push({ d: uEllipseD(-0.07, 0.256, 33.4, 0.068, 3.6, 16), fill: PAL.clockCream, stroke: PAL.gold, w: 0.9 });
  line(items, [-0.07, 0.26, 33.4], [-0.07, 0.26, 35.8], PAL.iron, 0.85);
  line(items, [-0.07, 0.26, 33.4], [-0.02, 0.26, 34.4], PAL.iron, 0.85);

  // Arched heritage windows with mullions & reflective glints
  for (const wu of [-0.26, -0.07, 0.12]) {
    archedOpeningLeft(items, wu, 0.228, 14.2, 23.6, 0.065, PAL.glassDark, PAL.limestoneLight);
    line(items, [wu, 0.232, 14.2], [wu, 0.232, 23.2], PAL.limestoneLight, 0.5);
    line(items, [wu - 0.03, 0.232, 20.6], [wu + 0.03, 0.232, 16.5], PAL.glassGlint, 0.45);
  }
  for (const wv of [-0.24, -0.02, 0.14]) {
    archedOpeningRight(items, 0.248, wv, 14.2, 23.6, 0.06, PAL.glassMid, PAL.limestoneLight);
  }

  // Front arched timber entrance doorway & stone steps
  box(items, -0.18, 0.22, 0.04, 0.34, 0.2, 1.8, PAL.limestoneLight, { w: 0.6 });
  archedOpeningLeft(items, -0.07, 0.228, 1.8, 10.6, 0.085, PAL.wood, PAL.limestoneLight);
  line(items, [-0.07, 0.232, 1.8], [-0.07, 0.232, 10.2], PAL.gold, 0.6);

  // Side delivery bay with striped blue-and-white awning & parcels
  face(items, [0.246, -0.26, 0.4, 0.246, 0.04, 0.4, 0.246, 0.04, 9.5, 0.246, -0.26, 9.5], PAL.steelDark, PAL.limestone, 0.65);
  face(items, [0.24, -0.28, 10.6, 0.38, -0.28, 8.2, 0.38, 0.06, 8.2, 0.24, 0.06, 10.6], PAL.postBlue, PAL.steelDark, 0.7);
  face(items, [0.24, -0.16, 10.6, 0.38, -0.16, 8.2, 0.38, -0.06, 8.2, 0.24, -0.06, 10.6], PAL.whitePure);
  box(items, 0.28, -0.22, 0.38, -0.10, 0.3, 3.6, PAL.cardboard, { w: 0.55 });
  box(items, 0.29, -0.08, 0.39, 0.02, 0.3, 2.8, shade(PAL.cardboard, 1.1), { w: 0.55 });
  box(items, 0.29, -0.18, 0.36, -0.10, 3.6, 6.0, PAL.cardboard, { w: 0.5 });

  // Classic red & blue street mail drop boxes
  cyl(items, -0.28, 0.34, 0.045, 0.3, 6.2, PAL.postRed, 0.045, { top: true, w: 0.6, segs: 8 });
  box(items, 0.08, 0.30, 0.18, 0.39, 0.3, 6.2, PAL.postBlue, { w: 0.6 });
  face(items, [0.09, 0.395, 4.2, 0.17, 0.395, 4.2, 0.17, 0.395, 5.2, 0.09, 0.395, 5.2], PAL.whitePure);
}

/* ============================================================================================== *
 * 8. GRAND MUNICIPAL CITY HALL (city_hall, services, 3×2)
 * ============================================================================================== */

function buildCityHall(items) {
  const { u0, u1, v0, v1 } = groundPlot(items, 3, 2, PAL.graniteLight, PAL.granite);
  face(items, [u0 + 0.06, v0 + 0.06, 0.3, u1 - 0.06, v0 + 0.06, 0.3, u1 - 0.06, v1 - 0.06, 0.3, u0 + 0.06, v1 - 0.06, 0.3], PAL.pavingLight, PAL.granite, 0.65);
  face(items, [-2.36, -0.02, 0.4, -1.62, -0.02, 0.4, -1.62, 0.38, 0.4, -2.36, 0.38, 0.4], PAL.lawn, PAL.lawnDark, 0.6);
  face(items, [-0.38, -0.02, 0.4, 0.36, -0.02, 0.4, 0.36, 0.38, 0.4, -0.38, 0.38, 0.4], PAL.lawn, PAL.lawnDark, 0.6);
  contactShadow(items, -2.34, -1.26, 0.34, -0.14, 0.34, 0.05);

  // Raised granite podium plinth beneath entire City Hall
  box(items, -2.34, -1.26, 0.34, -0.14, 0.3, 6.5, PAL.granite, { w: 0.8 });

  // Symmetrical Left Limestone Wing
  box(items, -2.30, -1.20, -1.46, -0.20, 6.5, 34.5, PAL.limestone, { w: 0.8 });
  band(items, -2.32, -1.22, -1.44, -0.18, 19.5, 21.4, PAL.limestoneLight);
  band(items, -2.32, -1.22, -1.44, -0.18, 33.2, 35.6, PAL.limestoneLight);
  windowGrid(items, -2.24, -1.14, -1.52, -0.26, 9.0, 32.2, 3, 3, 2, {
    glassL: PAL.glassDark, glassR: PAL.glassMid, lit: PAL.litWarm, litMod: 4, trim: PAL.limestoneLight, wFrac: 0.54, hFrac: 0.66,
  });
  hipRoof(items, -2.30, -1.20, -1.46, -0.20, 35.6, 43.0, 0.16, 0.16, PAL.slate);

  // Central Grand Civic Pavilion
  box(items, -1.52, -1.28, -0.48, -0.12, 6.5, 42.5, PAL.limestoneLight, { w: 0.85 });
  band(items, -1.54, -1.30, -0.46, -0.10, 40.8, 43.6, PAL.white);

  // Symmetrical Right Limestone Wing
  box(items, -0.54, -1.20, 0.30, -0.20, 6.5, 34.5, PAL.limestone, { w: 0.8 });
  stoneQuoins(items, 0.30, -0.20, 7.0, 33.0, 7, PAL.white, 0.028);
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

  // Grand Recessed Portal & 6 Fluted Classical Portico Columns with Capitals
  archedOpeningLeft(items, -1.00, -0.112, 6.8, 22.5, 0.18, PAL.iron, PAL.gold);
  archedOpeningLeft(items, -1.28, -0.112, 8.5, 20.5, 0.09, PAL.glassDark, PAL.limestoneLight);
  archedOpeningLeft(items, -0.72, -0.112, 8.5, 20.5, 0.09, PAL.glassDark, PAL.limestoneLight);
  for (let i = 0; i < 6; i++) {
    const cu = lerp(-1.42, -0.58, i / 5);
    classicalColumn(items, cu, 0.08, 6.6, 33.5, 0.035, PAL.white);
  }
  // Portico Entablature & Sculpted Classical Pediment with Gilded Crest
  box(items, -1.48, -0.14, -0.52, 0.14, 33.5, 37.5, PAL.white, { w: 0.8 });
  gable(items, -1.48, -0.14, -0.52, 0.14, 37.5, 11.5, 'v', PAL.slate, PAL.limestoneLight);
  face(items, [-1.46, 0.148, 37.8, -0.54, 0.148, 37.8, -1.00, 0.148, 48.2], PAL.white, PAL.granite, 0.9);
  face(items, [-1.36, 0.152, 38.8, -0.64, 0.152, 38.8, -1.00, 0.152, 46.6], PAL.limestone, PAL.gold, 0.65);
  const crestPt = P(-1.00, 0.156, 42.2);
  items.push({ d: circleD(crestPt[0], crestPt[1], 2.4), fill: PAL.goldBright, stroke: PAL.gold, w: 0.65 });

  // === DOMED COUNCIL CHAMBER & GOLDEN FINIAL ===
  const du = -1.00, dv = -0.70;
  box(items, du - 0.44, dv - 0.44, du + 0.44, dv + 0.44, 43.5, 52.0, PAL.limestone, { w: 0.8 });
  band(items, du - 0.46, dv - 0.46, du + 0.46, dv + 0.46, 50.8, 52.6, PAL.white);

  cyl(items, du, dv, 0.39, 52.0, 69.0, PAL.limestoneLight, 0.39, { top: true, w: 0.8, segs: 12 });
  for (let i = 0; i < 7; i++) {
    const a = ((-35 + i * 28) * Math.PI) / 180;
    const wu = du + Math.cos(a) * 0.395;
    const wv = dv + Math.sin(a) * 0.395;
    line(items, [wu, wv, 54.0], [wu, wv, 66.5], PAL.glassDark, 2.0);
    line(items, [du + Math.cos(a + 0.24) * 0.40, dv + Math.sin(a + 0.24) * 0.40, 52.5],
      [du + Math.cos(a + 0.24) * 0.40, dv + Math.sin(a + 0.24) * 0.40, 68.5], PAL.white, 1.1);
  }
  cyl(items, du, dv, 0.42, 68.5, 70.8, PAL.white, 0.41, { top: true, w: 0.75, segs: 12 });

  const domeRings = [
    [0.39, 0.36, 70.8, 76.5],
    [0.36, 0.30, 76.5, 82.5],
    [0.30, 0.21, 82.5, 88.5],
    [0.21, 0.11, 88.5, 93.5],
  ];
  for (const [r0, r1, z0, z1] of domeRings) {
    cyl(items, du, dv, r0, z0, z1, PAL.copperDome, r1, { top: false, w: 0.65, segs: 12 });
  }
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

  // Cupola Lantern & Gleaming Golden Finial Spire
  cyl(items, du, dv, 0.11, 93.5, 101.5, PAL.white, 0.10, { top: true, w: 0.7, segs: 8 });
  cyl(items, du, dv, 0.105, 101.5, 106.5, PAL.gold, 0.03, { top: false, w: 0.65, segs: 8 });
  line(items, [du, dv, 106.0], [du, dv, 117.0], PAL.goldBright, 1.8);
  const orb = P(du, dv, 108.5);
  items.push({ d: circleD(orb[0], orb[1], 2.2), fill: PAL.goldBright, stroke: PAL.gold, w: 0.6 });

  // Symmetrical front ornamental trees, formal globe lamps & ceremonial flagpoles
  tree(items, -2.12, 0.22, 0.4, 0.14, 11);
  tree(items, 0.12, 0.22, 0.4, 0.14, 11);
  for (const lu of [-1.58, -0.42]) {
    line(items, [lu, 0.40, 0.4], [lu, 0.40, 7.0], PAL.iron, 1.1);
    const lp = P(lu, 0.40, 7.5);
    items.push({ d: circleD(lp[0], lp[1], 1.6), fill: PAL.litWarm, stroke: PAL.gold, w: 0.45 });
  }
  for (const fu of [-1.72, -0.28]) {
    line(items, [fu, 0.30, 0.4], [fu, 0.30, 21.0], PAL.white, 1.1);
    face(items, [fu, 0.30, 16.5, fu + 0.16, 0.26, 16.0, fu + 0.16, 0.26, 20.5, fu, 0.30, 21.0], PAL.policeBlue, PAL.gold, 0.6);
  }
}

/* ============================================================================================== *
 * Public Scene, SVG Export, Drawing & Sprite Cache API
 * ============================================================================================== */

/* ============================================================================================== *
 * 9. DISTRICT HEAT EXCHANGER (heat_exchanger, utilities, 1x1)
 * ============================================================================================== */

function buildHeatExchanger(items) {
  // Poured concrete utility pad with dark expansion border & service apron
  groundPlot(items, 1, 1, PAL.concrete, PAL.concreteDark);
  face(items, [-0.43, -0.43, 0.2, 0.43, -0.43, 0.2, 0.43, 0.43, 0.2, -0.43, 0.43, 0.2], PAL.concreteLight, PAL.concreteDark, 0.6);
  // Subtle drainage grate strip on front-left apron
  face(items, [-0.36, 0.28, 0.28, 0.14, 0.28, 0.28, 0.14, 0.36, 0.28, -0.36, 0.36, 0.28], PAL.slateDark, PAL.steelDark, 0.45);

  // Back safety perimeter railing
  line(items, [-0.42, -0.42, 4.0], [0.42, -0.42, 4.0], PAL.steelLight, 0.75);
  line(items, [-0.42, -0.42, 4.0], [-0.42, 0.42, 4.0], PAL.steelLight, 0.75);
  for (const t of [-0.42, -0.14, 0.14, 0.42]) {
    line(items, [t, -0.42, 0.2], [t, -0.42, 4.4], PAL.steelDark, 0.7);
    line(items, [-0.42, t, 0.2], [-0.42, t, 4.4], PAL.steelDark, 0.7);
  }

  // Contact shadow & silver/slate manifold house on back-left half
  contactShadow(items, -0.38, -0.38, 0.06, 0.18, 0.26, 0.04);
  box(items, -0.38, -0.38, 0.06, 0.18, 0.25, 2.2, PAL.concreteDark, { w: 0.65 });
  box(items, -0.37, -0.37, 0.05, 0.17, 2.2, 20.5, PAL.aluminum, { w: 0.8 });
  // Slate upper fascia & thermal-orange header stripe
  band(items, -0.37, -0.37, 0.05, 0.17, 17.5, 20.2, PAL.slate);
  band(items, -0.37, -0.37, 0.05, 0.17, 15.2, 17.2, PAL.thermalOrange);
  // Slate parapet roof & rooftop exhaust vent hood
  box(items, -0.39, -0.39, 0.07, 0.19, 20.5, 22.8, PAL.slate, { w: 0.75 });
  box(items, -0.28, -0.28, -0.08, -0.08, 22.8, 26.2, PAL.steelLight, { w: 0.65 });
  // Steel service door on left wall + intake louvers + telemetry panel on right wall
  face(items, [-0.28, 0.176, 2.2, -0.10, 0.176, 2.2, -0.10, 0.176, 11.8, -0.28, 0.176, 11.8], PAL.slateDark, PAL.steelLight, 0.65);
  line(items, [-0.14, 0.18, 6.8], [-0.14, 0.18, 7.6], PAL.thermalOrange, 1.0);
  for (const lz of [4.2, 6.2, 8.2, 10.2]) {
    line(items, [0.056, -0.26, lz], [0.056, -0.02, lz], PAL.slateDark, 0.85);
  }
  // Telemetry status gauge panel on front-left wall
  face(items, [-0.04, 0.176, 7.2, 0.03, 0.176, 7.2, 0.03, 0.176, 12.2, -0.04, 0.176, 12.2], PAL.slateDark, PAL.aluminum, 0.5);
  const gPt = P(-0.005, 0.18, 10.2);
  items.push({ d: circleD(gPt[0], gPt[1], 1.5), fill: PAL.thermalOrange, stroke: PAL.thermalDark, w: 0.45 });

  // Twin cylindrical heat-exchanger drums mounted on concrete saddles (front-right deck)
  const drums = [
    { u: 0.24, v: -0.20 },
    { u: 0.24, v: 0.14 },
  ];
  for (const dr of drums) {
    items.push({ d: uvEllipseD(dr.u + 0.02, dr.v + 0.02, 0.26, 0.13, 0.13, 14), fill: 'rgba(20,28,36,0.22)' });
    // Concrete saddle plinth
    box(items, dr.u - 0.11, dr.v - 0.11, dr.u + 0.11, dr.v + 0.11, 0.25, 2.4, PAL.concreteDark, { w: 0.55 });
    // Silver pressure vessel cylinder
    cyl(items, dr.u, dr.v, 0.115, 2.4, 17.5, PAL.aluminum, 0.115, { top: true, w: 0.75, segs: 10 });
    // Thermal orange insulation collar bands
    cyl(items, dr.u, dr.v, 0.122, 6.0, 8.2, PAL.thermalOrange, 0.122, { top: false, w: 0.55, segs: 10 });
    cyl(items, dr.u, dr.v, 0.122, 12.2, 14.4, PAL.thermalOrange, 0.122, { top: false, w: 0.55, segs: 10 });
    // Domed top pressure cap + relief valve stem
    cyl(items, dr.u, dr.v, 0.11, 17.5, 20.2, PAL.steelLight, 0.045, { top: true, w: 0.6, segs: 8 });
    line(items, [dr.u, dr.v, 20.2], [dr.u, dr.v, 22.8], PAL.thermalDark, 1.1);
    const vPt = P(dr.u, dr.v, 23.0);
    items.push({ d: circleD(vPt[0], vPt[1], 1.3), fill: PAL.thermalOrange, stroke: PAL.thermalDark, w: 0.45 });
  }

  // Orange #fb923c thermal supply & return header pipes linking manifold house <-> twin drums <-> perimeter stubs
  const headerZ1 = 15.8;
  const headerZ2 = 11.0;
  // Longitudinal collector header between twin drums
  line(items, [0.24, -0.20, headerZ1], [0.24, 0.14, headerZ1], PAL.thermalDark, 2.8);
  line(items, [0.24, -0.20, headerZ1], [0.24, 0.14, headerZ1], PAL.thermalOrange, 1.6);
  line(items, [0.24, -0.20, headerZ2], [0.24, 0.14, headerZ2], PAL.thermalDark, 2.4);
  line(items, [0.24, -0.20, headerZ2], [0.24, 0.14, headerZ2], PAL.thermalOrange, 1.3);
  // Cross-headers from manifold house into both drums
  for (const dv of [-0.20, 0.14]) {
    line(items, [0.05, dv, headerZ1], [0.24, dv, headerZ1], PAL.thermalDark, 2.6);
    line(items, [0.05, dv, headerZ1], [0.24, dv, headerZ1], PAL.thermalOrange, 1.5);
    line(items, [0.05, dv, headerZ2], [0.24, dv, headerZ2], PAL.thermalDark, 2.2);
    line(items, [0.05, dv, headerZ2], [0.24, dv, headerZ2], PAL.thermalOrange, 1.2);
  }
  // Outgoing flanged district thermal stub at front-right edge
  line(items, [0.24, 0.14, 5.2], [0.24, 0.40, 5.2], PAL.thermalDark, 2.6);
  line(items, [0.24, 0.14, 5.2], [0.24, 0.40, 5.2], PAL.thermalOrange, 1.5);
  line(items, [0.24, 0.40, 5.2], [0.24, 0.40, 0.4], PAL.thermalDark, 2.4);
  line(items, [0.24, 0.40, 5.2], [0.24, 0.40, 0.4], PAL.thermalOrange, 1.3);
  items.push({ d: uvEllipseD(0.24, 0.40, 5.2, 0.042, 0.042, 10), fill: PAL.steelLight, stroke: PAL.slateDark, w: 0.55 });
}


/* ============================================================================================== *
 * 10. COAL POWER PLANT (coal_power_plant, industrial, 3x3)
 * ============================================================================================== */

function buildCoalPowerPlant(items) {
  groundPlot(items, 3, 3, PAL.asphalt, PAL.concreteDark);
  // Concrete operational apron
  face(items, [-2.4, -2.4, 0.2, 0.4, -2.4, 0.2, 0.4, 0.4, 0.2, -2.4, 0.4, 0.2], PAL.concreteDark, PAL.iron, 0.6);
  // Twin hyperboloid cooling towers (back-left) with ground shadow, V-strut air intakes, formwork ribs & rim collar
  for (const [tu, tv] of [[-1.85, -1.75], [-0.95, -1.90]]) {
    items.push({ d: uvEllipseD(tu + 0.08, tv + 0.08, 0.25, 0.40, 0.40, 14), fill: 'rgba(15,23,42,0.28)' });
    // Dark air-intake plenum & perimeter V-strut columns
    cyl(items, tu, tv, 0.31, 0.2, 4.4, PAL.iron, 0.30, { top: false, w: 0.6, segs: 10 });
    for (let s = 0; s < 6; s++) {
      const a0 = (-40 + s * 32) * Math.PI / 180;
      const a1 = (-40 + (s + 0.5) * 32) * Math.PI / 180;
      const a2 = (-40 + (s + 1) * 32) * Math.PI / 180;
      const b0 = [tu + 0.34 * Math.cos(a0), tv + 0.34 * Math.sin(a0), 0.3];
      const top = [tu + 0.32 * Math.cos(a1), tv + 0.32 * Math.sin(a1), 4.8];
      const b1 = [tu + 0.34 * Math.cos(a2), tv + 0.34 * Math.sin(a2), 0.3];
      line(items, b0, top, PAL.concreteLight, 0.85);
      line(items, b1, top, PAL.concrete, 0.85);
    }
    cyl(items, tu, tv, 0.33, 4.4, 16, PAL.concrete, 0.23, { top: false, w: 0.75, segs: 12 });
    cyl(items, tu, tv, 0.23, 16, 30, PAL.concreteLight, 0.20, { top: false, w: 0.75, segs: 12 });
    cyl(items, tu, tv, 0.20, 30, 42, PAL.concreteLight, 0.24, { top: true, w: 0.75, segs: 12 });
    // Horizontal concrete formwork ribs
    for (const [rz, rr] of [[11, 0.275], [22, 0.215], [32, 0.208], [38, 0.228]]) {
      items.push({ d: uvEllipseD(tu, tv, rz, rr + 0.005, rr + 0.005, 14), stroke: PAL.slateDark, w: 0.45 });
    }
    // Reinforced rim collar + dark throat opening
    items.push({ d: uvEllipseD(tu, tv, 42.0, 0.252, 0.252, 14), fill: PAL.concrete, stroke: PAL.iron, w: 0.65 });
    items.push({ d: uvEllipseD(tu, tv, 42.15, 0.19, 0.19, 14), fill: PAL.iron });
  }
  // Tall red-and-white aviation-banded smokestack with weld rings, soot lip & service ladder
  box(items, -2.28, -0.75, -1.88, -0.35, 0.2, 5.5, PAL.concreteDark, { w: 0.7 });
  cyl(items, -2.08, -0.55, 0.14, 5.5, 42, PAL.brick, 0.11, { top: false, w: 0.7, segs: 10 });
  cyl(items, -2.08, -0.55, 0.11, 42, 50, PAL.fireRed, 0.104, { top: false, w: 0.65, segs: 10 });
  cyl(items, -2.08, -0.55, 0.104, 50, 58, PAL.white, 0.098, { top: false, w: 0.65, segs: 10 });
  cyl(items, -2.08, -0.55, 0.098, 58, 66, PAL.fireRed, 0.092, { top: false, w: 0.65, segs: 10 });
  cyl(items, -2.08, -0.55, 0.092, 66, 72.5, PAL.white, 0.086, { top: false, w: 0.65, segs: 10 });
  cyl(items, -2.08, -0.55, 0.086, 72.5, 74.2, '#1f2937', 0.084, { top: true, w: 0.65, segs: 10 });
  items.push({ d: uvEllipseD(-2.08, -0.55, 74.3, 0.06, 0.06, 10), fill: '#0f172a' });
  // Smokestack weld rings & vertical service ladder
  for (const [rz, rr] of [[18, 0.13], [30, 0.12], [42, 0.11], [58, 0.098]]) {
    items.push({ d: uvEllipseD(-2.08, -0.55, rz, rr + 0.004, rr + 0.004, 10), stroke: '#1e293b', w: 0.45 });
  }
  line(items, [-1.96, -0.49, 5.5], [-1.99, -0.50, 71.0], '#334155', 0.55);
  line(items, [-1.94, -0.51, 5.5], [-1.97, -0.52, 71.0], '#334155', 0.55);
  for (let lz = 10; lz <= 68; lz += 6) {
    const k = (lz - 5.5) / 65.5;
    const lu = -1.96 - 0.03 * k, lv = -0.49 - 0.01 * k;
    line(items, [lu, lv, lz], [lu + 0.02, lv - 0.02, lz], '#64748b', 0.4);
  }
  // Main turbine & boiler hall with concrete plinth, corrugated cladding, mullioned clerestory & ridge vents
  contactShadow(items, -1.55, -0.95, 0.05, 0.10);
  box(items, -1.57, -0.97, 0.07, 0.12, 0.2, 2.8, PAL.concrete, { w: 0.65 });
  box(items, -1.55, -0.95, 0.05, 0.10, 2.8, 26, PAL.steelDark, { w: 0.85 });
  // Vertical corrugated cladding ribs on front & right facades
  for (let u = -1.48; u <= -0.02; u += 0.12) {
    line(items, [u, 0.104, 3.0], [u, 0.104, 24.4], '#1e293b', 0.45);
  }
  for (let v = -0.88; v <= 0.02; v += 0.12) {
    line(items, [0.054, v, 3.0], [0.054, v, 24.4], '#334155', 0.45);
  }
  band(items, -1.57, -0.97, 0.07, 0.12, 24.5, 26.5, PAL.steel);
  box(items, -1.35, -0.75, -0.15, -0.10, 26, 33, PAL.slate, { w: 0.75 });
  // Mullioned clerestory windows on upper monitor + ridge vents
  for (let i = 0; i < 4; i++) {
    const cu = -1.28 + i * 0.28;
    face(items, [cu, -0.096, 27.6, cu + 0.20, -0.096, 27.6, cu + 0.20, -0.096, 31.4, cu, -0.096, 31.4], PAL.litWarm, PAL.iron, 0.45);
    line(items, [cu + 0.10, -0.094, 27.6], [cu + 0.10, -0.094, 31.4], PAL.iron, 0.4);
  }
  for (const vu of [-1.15, -0.75, -0.35]) {
    box(items, vu - 0.10, -0.52, vu + 0.10, -0.32, 33, 35.6, PAL.steelLight, { w: 0.55 });
  }
  // Boiler hall glazed turbine windows with vertical/horizontal mullions
  for (let i = 0; i < 4; i++) {
    const u0 = -1.42 + i * 0.36;
    face(items, [u0, 0.106, 8, u0 + 0.24, 0.106, 8, u0 + 0.24, 0.106, 19, u0, 0.106, 19], PAL.litWarm, PAL.iron, 0.55);
    line(items, [u0 + 0.12, 0.108, 8], [u0 + 0.12, 0.108, 19], PAL.iron, 0.45);
    line(items, [u0, 0.108, 13.5], [u0 + 0.24, 0.108, 13.5], PAL.iron, 0.45);
  }
  // Multi-faceted anthracite coal mound & X-braced inclined truss conveyor (front-left)
  face(items, [-2.26, -0.04, 0.3, -1.78, -0.10, 0.3, -1.94, 0.18, 9.8], '#1f2937', '#0f172a', 0.55);
  face(items, [-1.78, -0.10, 0.3, -1.52, 0.16, 0.3, -1.94, 0.18, 9.8], '#334155', '#0f172a', 0.55);
  face(items, [-2.26, -0.04, 0.3, -1.94, 0.18, 9.8, -1.90, 0.36, 0.3], '#111827', '#090d16', 0.55);
  face(items, [-1.94, 0.18, 9.8, -1.52, 0.16, 0.3, -1.90, 0.36, 0.3], '#273244', '#0f172a', 0.55);
  // X-braced inclined truss gallery
  const cA0 = [-1.88, 0.16, 2.2], cA1 = [-1.24, -0.34, 22.0];
  const cB0 = [-1.88, 0.16, 5.2], cB1 = [-1.24, -0.34, 25.0];
  line(items, cA0, cA1, PAL.hazardYellow, 1.8);
  line(items, cB0, cB1, PAL.steelLight, 1.4);
  for (let s = 0; s < 5; s++) {
    const t0 = s / 5, t1 = (s + 1) / 5;
    const p00 = [lerp(cA0[0], cA1[0], t0), lerp(cA0[1], cA1[1], t0), lerp(cA0[2], cA1[2], t0)];
    const p01 = [lerp(cB0[0], cB1[0], t0), lerp(cB0[1], cB1[1], t0), lerp(cB0[2], cB1[2], t0)];
    const p10 = [lerp(cA0[0], cA1[0], t1), lerp(cA0[1], cA1[1], t1), lerp(cA0[2], cA1[2], t1)];
    const p11 = [lerp(cB0[0], cB1[0], t1), lerp(cB0[1], cB1[1], t1), lerp(cB0[2], cB1[2], t1)];
    line(items, p00, p11, PAL.slateDark, 0.65);
    line(items, p01, p10, PAL.slateDark, 0.65);
    line(items, p00, p01, PAL.steel, 0.65);
  }
  // Support trestle bent under conveyor mid-span
  line(items, [-1.56, -0.09, 0.3], [-1.56, -0.09, 12.0], PAL.slateDark, 1.2);
  // Step-up transformer yard (right)
  box(items, 0.12, -1.65, 0.42, -1.25, 0.2, 9.5, PAL.steel, { w: 0.65 });
  box(items, 0.12, -1.05, 0.42, -0.65, 0.2, 9.5, PAL.steel, { w: 0.65 });
  for (const tv of [-1.45, -0.85]) {
    line(items, [0.27, tv, 9.5], [0.27, tv, 14.5], PAL.whitePure, 1.6);
    line(items, [0.05, tv, 14.5], [0.27, tv, 14.5], PAL.hazardYellow, 1.0);
  }
}

/* ============================================================================================== *
 * 11. TECHNICAL SERVICES OFFICE (technical_services_office, civic, 2x2)
 * ============================================================================================== */

function buildTechnicalServicesOffice(items) {
  groundPlot(items, 2, 2, PAL.paving, PAL.pavingDark);
  // Fleet asphalt apron
  face(items, [-1.4, -0.2, 0.2, 0.4, -0.2, 0.2, 0.4, 0.4, 0.2, -1.4, 0.4, 0.2], PAL.asphalt, PAL.concreteDark, 0.55);
  // Main 2-story municipal office wing (back)
  contactShadow(items, -1.35, -1.35, 0.25, -0.35);
  box(items, -1.35, -1.35, 0.25, -0.35, 0.2, 22, PAL.limestone, { w: 0.8 });
  band(items, -1.37, -1.37, 0.27, -0.33, 11, 12.2, PAL.slate);
  band(items, -1.37, -1.37, 0.27, -0.33, 21.2, 22.8, PAL.slateDark);
  // Office window grid
  for (let fl = 0; fl < 2; fl++) {
    const z0 = 4 + fl * 9.5;
    for (let i = 0; i < 4; i++) {
      const u0 = -1.22 + i * 0.35;
      face(items, [u0, -0.345, z0, u0 + 0.22, -0.345, z0, u0 + 0.22, -0.345, z0 + 5.5, u0, -0.345, z0 + 5.5], PAL.skyGlass, PAL.slateDark, 0.5);
    }
  }
  // Rooftop HVAC & telemetry dish mast
  box(items, -1.15, -1.15, -0.70, -0.75, 22.8, 26.5, PAL.steelLight, { w: 0.6 });
  line(items, [-0.15, -0.95, 22.8], [-0.15, -0.95, 38], PAL.steel, 1.5);
  const dish = P(-0.15, -0.95, 34);
  items.push({ d: circleD(dish[0], dish[1], 3.5), fill: PAL.whitePure, stroke: PAL.policeBlue, w: 0.8 });
  // Adjacent service garage bay (left)
  box(items, -1.35, -0.35, -0.35, 0.15, 0.2, 13.5, PAL.steel, { w: 0.75 });
  face(items, [-1.22, 0.155, 0.4, -0.86, 0.155, 0.4, -0.86, 0.155, 9.5, -1.22, 0.155, 9.5], PAL.iron, PAL.steelLight, 0.6);
  face(items, [-0.76, 0.155, 0.4, -0.44, 0.155, 0.4, -0.44, 0.155, 9.5, -0.76, 0.155, 9.5], PAL.iron, PAL.steelLight, 0.6);
  // Service van parked on apron
  box(items, -0.15, 0.05, 0.25, 0.30, 0.8, 7.2, PAL.hazardYellow, { w: 0.65 });
  face(items, [0.12, 0.05, 4.0, 0.25, 0.05, 4.0, 0.25, 0.30, 4.0, 0.12, 0.30, 4.0], PAL.skyGlass, PAL.iron, 0.4);
}

/* ============================================================================================== *
 * 12. REPAIR WORKSHOP (repair_workshop, industrial, 2x2)
 * ============================================================================================== */

function buildRepairWorkshop(items) {
  groundPlot(items, 2, 2, PAL.concrete, PAL.concreteDark);
  // Main workshop hall with concrete foundation plinth & weathering streaks
  contactShadow(items, -1.35, -1.35, 0.20, -0.10);
  box(items, -1.37, -1.37, 0.22, -0.08, 0.2, 2.4, PAL.concreteDark, { w: 0.65 });
  box(items, -1.35, -1.35, 0.20, -0.10, 2.4, 19, PAL.brickWarm, { w: 0.8 });
  // Subtle industrial weathering drip streaks under eaves
  for (const wu of [-1.26, -0.62, 0.06]) {
    line(items, [wu, -0.094, 18.6], [wu, -0.094, 11.5], 'rgba(30,41,59,0.28)', 0.9);
  }
  for (const wv of [-1.12, -0.64, -0.26]) {
    line(items, [0.205, wv, 18.6], [0.205, wv, 12.0], 'rgba(30,41,59,0.24)', 0.85);
  }
  gable(items, -1.35, -1.35, 0.20, -0.10, 19, 8.5, 'u', PAL.slate, PAL.brick);
  // Clerestory roof monitor
  box(items, -1.10, -0.92, -0.05, -0.52, 24.5, 29.5, PAL.steel, { w: 0.65 });
  face(items, [-1.06, -0.515, 25.5, -0.09, -0.515, 25.5, -0.09, -0.515, 28.5, -1.06, -0.515, 28.5], PAL.litWarm, PAL.slateDark, 0.45);
  // Twin slatted roll-up repair bay doors with overhead shutter hoods
  for (const bu of [-1.18, -0.48]) {
    face(items, [bu, -0.095, 0.3, bu + 0.48, -0.095, 0.3, bu + 0.48, -0.095, 13.5, bu, -0.095, 13.5], PAL.iron, PAL.hazardYellow, 0.75);
    // Overhead roll-up drum hood
    box(items, bu - 0.02, -0.11, bu + 0.50, -0.05, 13.2, 14.8, PAL.steelDark, { w: 0.55 });
    // Partially lowered slatted roll-up shutter
    face(items, [bu + 0.02, -0.092, 6.2, bu + 0.46, -0.092, 6.2, bu + 0.46, -0.092, 13.2, bu + 0.02, -0.092, 13.2], PAL.steel, PAL.iron, 0.5);
    for (const sz of [7.4, 8.6, 9.8, 11.0, 12.2]) {
      line(items, [bu + 0.02, -0.090, sz], [bu + 0.46, -0.090, sz], PAL.steelLight, 0.55);
    }
  }
  // Cross-braced yellow outdoor gantry crane with I-beam bridge & hoist trolley
  for (const gu of [-1.15, 0.15]) {
    line(items, [gu, 0.05, 0.2], [gu, 0.14, 20], PAL.hazardYellow, 2.0);
    line(items, [gu, 0.38, 0.2], [gu, 0.29, 20], PAL.hazardYellow, 2.0);
    // Cross-bracing struts between A-frame legs
    line(items, [gu, 0.07, 4.0], [gu, 0.33, 12.0], PAL.slateDark, 0.85);
    line(items, [gu, 0.36, 4.0], [gu, 0.10, 12.0], PAL.slateDark, 0.85);
    line(items, [gu, 0.10, 12.0], [gu, 0.30, 19.2], PAL.slateDark, 0.8);
    line(items, [gu, 0.33, 12.0], [gu, 0.13, 19.2], PAL.slateDark, 0.8);
  }
  // Overhead box-girder bridge + hoist trolley + hook block
  box(items, -1.20, 0.14, 0.20, 0.30, 19.4, 21.4, PAL.hazardYellow, { w: 0.7 });
  box(items, -0.62, 0.11, -0.38, 0.33, 18.2, 20.6, PAL.steelDark, { w: 0.6 });
  line(items, [-0.52, 0.22, 18.2], [-0.52, 0.22, 10.2], PAL.steelLight, 0.9);
  line(items, [-0.48, 0.22, 18.2], [-0.48, 0.22, 10.2], PAL.steelLight, 0.9);
  box(items, -0.56, 0.18, -0.44, 0.26, 9.2, 10.6, PAL.hazardYellow, { w: 0.55 });
  // Spare wheelset & parts rack
  box(items, -0.70, 0.14, -0.30, 0.32, 0.2, 4.5, PAL.steelDark, { w: 0.6 });
  cyl(items, 0.28, 0.24, 0.08, 0.2, 6.0, PAL.brickDark, 0.08, { w: 0.55 });
}

/* ============================================================================================== *
 * 13. GAS STATION (gas_station, commercial, 2x1)
 * ============================================================================================== */

function buildGasStation(items) {
  groundPlot(items, 2, 1, PAL.asphalt, PAL.concreteDark);
  // Convenience kiosk (left)
  contactShadow(items, -1.42, -0.40, -0.78, 0.28);
  box(items, -1.42, -0.40, -0.78, 0.28, 0.2, 14, PAL.white, { w: 0.75 });
  band(items, -1.44, -0.42, -0.76, 0.30, 12.2, 14.5, PAL.fireRed);
  face(items, [-1.34, 0.285, 2.5, -0.86, 0.285, 2.5, -0.86, 0.285, 10.5, -1.34, 0.285, 10.5], PAL.skyGlass, PAL.slateDark, 0.6);
  face(items, [-0.775, -0.25, 2.5, -0.775, 0.18, 2.5, -0.775, 0.18, 10.5, -0.775, -0.25, 10.5], PAL.litWarm, PAL.slateDark, 0.6);
  // Forecourt fuel pump islands & dispensers
  for (const pu of [-0.42, 0.08]) {
    box(items, pu - 0.14, -0.18, pu + 0.14, 0.22, 0.2, 1.8, PAL.concreteLight, { w: 0.55 });
    box(items, pu - 0.07, -0.06, pu + 0.07, 0.10, 1.8, 7.8, PAL.policeBlue, { w: 0.55 });
    face(items, [pu - 0.05, 0.105, 4.5, pu + 0.05, 0.105, 4.5, pu + 0.05, 0.105, 6.8, pu - 0.05, 0.105, 6.8], PAL.whitePure, PAL.iron, 0.35);
  }
  // Steel canopy support columns
  for (const [cu, cv] of [[-0.58, -0.28], [0.24, -0.28], [-0.58, 0.30], [0.24, 0.30]]) {
    line(items, [cu, cv, 0.2], [cu, cv, 15.5], PAL.whitePure, 2.0);
  }
  // Wide illuminated canopy roof
  box(items, -0.68, -0.36, 0.34, 0.36, 15.0, 18.2, PAL.whitePure, { w: 0.8 });
  band(items, -0.70, -0.38, 0.36, 0.38, 15.8, 17.6, PAL.fireRedBright);
  // Price totem sign (front-right corner)
  line(items, [0.38, 0.34, 0.2], [0.38, 0.34, 24], PAL.steelDark, 1.8);
  box(items, 0.30, 0.26, 0.44, 0.40, 13, 24, PAL.fireRed, { w: 0.6 });
  face(items, [0.32, 0.405, 15, 0.42, 0.405, 15, 0.42, 0.405, 22, 0.32, 0.405, 22], PAL.litWarm, PAL.iron, 0.4);
}

const BUILDERS = Object.freeze({
  solar_plant: buildSolarPlant,
  wind_turbine: buildWindTurbine,
  water_tower: buildWaterTower,
  recycling_plant: buildRecyclingPlant,
  fire_station: buildFireStation,
  police_hq: buildPoliceHq,
  post_office: buildPostOffice,
  city_hall: buildCityHall,
  heat_exchanger: buildHeatExchanger,
  coal_power_plant: buildCoalPowerPlant,
  technical_services_office: buildTechnicalServicesOffice,
  repair_workshop: buildRepairWorkshop,
  gas_station: buildGasStation,
});

/**
 * Build the deterministic isometric SVG scene for a Utilities or Public Services building.
 * @param {string} id one of UTILITIES_SERVICES_IDS
 * @returns {{id:string,name:string,category:string,fw:number,fh:number,w:number,h:number,ax:number,ay:number,items:object[]}|null}
 */
export function utilitiesServicesSvgScene(id, opts = null) {
  if (typeof id !== 'string') return null;
  const fn = Object.prototype.hasOwnProperty.call(BUILDERS, id) ? BUILDERS[id] : null;
  if (!fn) return null;
  const meta = UTILITIES_SERVICES_META[id] || EXTRA_UTILITIES_META[id];
  if (!meta) return null;
  const fw = meta.w;
  const fh = meta.h;
  const items = [];
  fn(items, opts);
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
    if (it.fill && it.fill !== 'none') {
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
export function getUtilitiesServicesSprite(id, opts = null) {
  if (!svgReady() || typeof id !== 'string') return null;
  if (!Object.prototype.hasOwnProperty.call(BUILDERS, id)) return null;
  const omitBlades = Boolean(opts && opts.omitBlades && id === 'wind_turbine');
  const key = omitBlades ? `${id}:noBlades` : id;
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = utilitiesServicesSvgScene(id, omitBlades ? { omitBlades: true } : null);
    if (!scene) return null;
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawScene(ctx, scene));
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the Utilities & Public Services sprite cache. */
export function clearUtilitiesServicesSprites() {
  sprites.clear();
}

export { TILE_W, TILE_H };

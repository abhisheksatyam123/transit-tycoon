/**
 * Pure-code isometric SVG buildings for the Tech, Research & Education (`tech_edu`) category.
 *
 * Every building is authored as a deterministic isometric SVG scene in sprite space
 * (origin = front-most tile centre, y up = negative, TILE_W = 64, TILE_H = 32) and
 * rasterised synchronously with `new Path2D(d)` into a cached sprite canvas via
 * `makeSprite`, matching `svg/civicSvg.js` — zero raster images, zero `<img>`, and
 * zero per-frame path construction.
 *
 * Covers all 4 `tech_edu` buildings:
 *   - `university`  (3x2): Grand collegiate quad campus with red-brick & limestone wings,
 *                          pitched slate roofs, central clocktower hall, arched gate & quad.
 *   - `science_lab` (2x2): Futuristic R&D laboratory campus with faceted cyan-glass geodesic
 *                          biodome, white cleanroom wing, rooftop solar panels & plaza.
 *   - `data_center` (2x2): Sleek dark-anodized steel cloud data center with glowing cyan
 *                          fiber-optic status strips, rooftop HVAC chillers, fence & generators.
 *   - `observatory` (2x2): Crisp white hilltop astronomical observatory with ribbed hemispherical
 *                          dome, dark telescope slit shutter, observation drum & starlight terrace.
 */
import { HALF_W, HALF_H } from '../../iso.js';
import { makeSprite, texRng } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';

/** Tallest sprite headroom above the back-most tile corner (matches civicSvg.js). */
export const TALL = 116;

/** Ordered frozen list of all 4 Tech, Research & Education building IDs. */
export const TECH_EDU_IDS = Object.freeze([
  'university',
  'science_lab',
  'data_center',
  'observatory',
  'ai_data_center',
]);

/** Frozen metadata catalog for all 4 Tech, Research & Education buildings. */
export const TECH_EDU_META = Object.freeze({
  university: Object.freeze({
    id: 'university',
    name: 'University Campus',
    category: 'tech_edu',
    w: 3,
    h: 2,
    desc: 'Grand collegiate quad campus with red-brick & limestone academic wings, pitched slate roofs, central clocktower hall, arched gate & lush green tree-lined quadrangle.',
  }),
  science_lab: Object.freeze({
    id: 'science_lab',
    name: 'Science & R&D Lab',
    category: 'tech_edu',
    w: 2,
    h: 2,
    desc: 'Futuristic R&D laboratory campus featuring a faceted cyan-glass geodesic biodome, white cleanroom lab wing, rooftop solar panels & landscaped plaza.',
  }),
  data_center: Object.freeze({
    id: 'data_center',
    name: 'Cloud Data Center',
    category: 'tech_edu',
    w: 2,
    h: 2,
    desc: 'Sleek dark-anodized steel cloud data center with glowing cyan fiber-optic status strips, rows of rooftop HVAC cooling chillers, security fence & backup generator bay.',
  }),
  observatory: Object.freeze({
    id: 'observatory',
    name: 'Astronomical Observatory',
    category: 'tech_edu',
    w: 2,
    h: 2,
    desc: 'Crisp white hilltop astronomical observatory with ribbed hemispherical dome, dark telescope slit shutter, cylindrical observation drum & starlight stone terrace.',
  }),
  ai_data_center: Object.freeze({
    id: 'ai_data_center',
    name: 'AI Compute Data Center',
    category: 'tech_edu',
    w: 2,
    h: 2,
    desc: 'Age VI dark-titanium neural compute facility with vertical cyan/violet optical fins, twin liquid-cooling towers & photonic interconnect spine.',
  }),
});

/** Harmonised architectural palette for Tech, Research & Education buildings. */
const PAL = {
  // Ground & landscaping
  lawn: '#5f9446',
  lawnBright: '#72aa54',
  hillGrass: '#548244',
  paving: '#bfb8aa',
  pavingLight: '#d3cdc1',
  pavingDark: '#9a9488',
  starlightStone: '#8a95a6',
  starlightLight: '#aeb8c7',
  concrete: '#989fa8',
  asphalt: '#454c56',
  water: '#3d8cb3',
  waterLight: '#7cc7e2',

  // Collegiate masonry & roofs
  redBrick: '#a44b3d',
  redBrickDeep: '#8c3d31',
  limestone: '#ddd5c5',
  limestoneLight: '#ece6d9',
  slate: '#475261',
  slateDark: '#343d49',
  copper: '#539485',
  wood: '#785032',
  gold: '#e5b844',
  crimson: '#9e2a2b',

  // Cleanroom, steel & high-tech materials
  white: '#eef2f5',
  whitePure: '#f8fafc',
  aluminum: '#c3ccd4',
  anodized: '#2b3440',
  anodizedDark: '#1c232d',
  anodizedTrim: '#4c5a6b',
  generatorGrey: '#6b7480',
  safetyAmber: '#eab308',
  hazardRed: '#d63b3b',

  // Glass, solar & luminous accents
  glass: '#375066',
  glassRight: '#4b6b87',
  glassBright: '#8cc9e0',
  glassGlint: '#d4f0fa',
  cyanGlass: '#3bb5d4',
  cyanGlow: '#22d3ee',
  cyanCore: '#a5f3fc',
  solar: '#203654',
  solarFrame: '#cbd5e1',
  litWarm: '#f5cf82',
  nightSlit: '#121926',
  telescopeBlue: '#283d5e',
  iron: '#242b33',
};

/* ============================================================================================== *
 * Isometric Projection & Pure-Code SVG Path Primitives
 * ============================================================================================== */

/** Round SVG coordinates to 0.1px for compact, deterministic path strings. */
const f1 = (n) => Math.round(n * 10) / 10;

/** Linear interpolation helper. */
const lerp = (a, b, t) => a + (b - a) * t;

/** Project tile-space point (u along +x, v along +y, z up in px) to sprite px. */
function P(u, v, z = 0) {
  return [(u - v) * HALF_W, (u + v) * HALF_H - z];
}

/** Closed polygon SVG path string from [x, y] pairs. */
function polyD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  }
  return d + 'Z';
}

/** Closed polygon SVG path string from flat tile-space [u, v, z, ...] triples. */
function tileD(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 3) {
    pts.push(P(flat[i], flat[i + 1], flat[i + 2]));
  }
  return polyD(pts);
}

/** Push a filled polygon face with optional crisp stroke outline. */
function face(items, flat, fill, stroke = null, w = 0.8) {
  const d = tileD(flat);
  if (stroke) items.push({ d, fill, stroke, w });
  else items.push({ d, fill });
}

/** Push a stroked line between two [u, v, z] tile-space points. */
function line(items, a, b, stroke, w = 1.0) {
  const p = P(a[0], a[1], a[2]);
  const q = P(b[0], b[1], b[2]);
  items.push({
    d: 'M' + f1(p[0]) + ' ' + f1(p[1]) + 'L' + f1(q[0]) + ' ' + f1(q[1]),
    stroke,
    w,
  });
}

/** Screen-space circle as two SVG arcs (Path2D friendly). */
function circleD(cx, cy, r) {
  return `M${f1(cx - r)} ${f1(cy)}A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx + r)} ${f1(cy)}`
    + `A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx - r)} ${f1(cy)}Z`;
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

/** Soft ground contact shadow beneath an isometric building volume. */
function contactShadow(items, u0, v0, u1, v1, z = 0.22, pad = 0.04) {
  face(items, [
    u0 - pad * 0.4, v0 + pad * 0.4, z,
    u1 + pad, v0 + pad * 0.4, z,
    u1 + pad, v1 + pad * 1.1, z,
    u0 - pad * 0.4, v1 + pad * 1.1, z,
  ], 'rgba(20,28,38,0.22)');
}

/** Deterministic seed from box bounds. */
function boxSeed(u0, v0, u1, v1, z0, z1) {
  return ((Math.round(u0 * 997) * 73856093) ^ (Math.round(v0 * 991) * 19349663)
    ^ (Math.round(u1 * 983) * 83492791) ^ (Math.round((z0 + z1) * 97) * 2654435761)) >>> 0;
}

/** Axis-aligned isometric box: left darkest (0.74), right mid (0.88), roof light (1.10) + panel/mortar micro-texture. */
function box(items, u0, v0, u1, v1, z0, z1, color, opts = {}) {
  const edge = opts.edge !== undefined ? opts.edge : shade(color, 0.45);
  const w = opts.w ?? 0.8;
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, opts.leftK ?? 0.74), edge, w);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, opts.rightK ?? 0.88), edge, w);
  if (opts.top !== false) {
    face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], shade(color, opts.topK ?? 1.10), edge, w);
  }
  const du = u1 - u0, dv = v1 - v0, dz = z1 - z0;
  if (opts.texture !== false && du >= 0.18 && dv >= 0.18 && dz >= 6) {
    const r = texRng(boxSeed(u0, v0, u1, v1, z0, z1));
    const seamL = shade(color, 0.62);
    const seamR = shade(color, 0.96);
    const courses = Math.min(4, Math.max(2, Math.floor(dz / 5)));
    for (let c = 0; c < courses; c++) {
      const zz = z0 + 1.5 + (dz - 2.6) * ((c + 0.5) / courses);
      const tu0 = u0 + du * (0.14 + (c % 2) * 0.22 + r() * 0.18);
      const tu1 = Math.min(u1 - 0.03, tu0 + Math.min(0.16, du * 0.22));
      if (tu1 > tu0 + 0.02) line(items, [tu0, v1 + 0.002, zz], [tu1, v1 + 0.002, zz], seamL, 0.38);
      const tv0 = v0 + dv * (0.14 + ((c + 1) % 2) * 0.22 + r() * 0.18);
      const tv1 = Math.min(v1 - 0.03, tv0 + Math.min(0.16, dv * 0.22));
      if (tv1 > tv0 + 0.02) line(items, [u1 + 0.002, tv0, zz], [u1 + 0.002, tv1, zz], seamR, 0.38);
    }
  }
}

/** Proud horizontal band / cornice wrapping both visible faces. */
function band(items, u0, v0, u1, v1, z0, z1, color) {
  const e = shade(color, 0.48);
  face(items, [u0, v1 + 0.005, z0, u1, v1 + 0.005, z0, u1, v1 + 0.005, z1, u0, v1 + 0.005, z1], shade(color, 0.76), e, 0.65);
  face(items, [u1 + 0.005, v0, z0, u1 + 0.005, v1, z0, u1 + 0.005, v1, z1, u1 + 0.005, v0, z1], shade(color, 0.90), e, 0.65);
}

/** Alternating corner stone quoins on a masonry building corner (u1, v1). */
function stoneQuoins(items, u1, v1, z0, z1, steps, color, size = 0.03) {
  const dz = (z1 - z0) / steps;
  for (let i = 0; i < steps; i++) {
    if (i % 2 !== 0) continue;
    const qa = z0 + i * dz;
    const qb = qa + dz * 0.86;
    face(items, [u1 - size, v1 + 0.006, qa, u1, v1 + 0.006, qa, u1, v1 + 0.006, qb, u1 - size, v1 + 0.006, qb], shade(color, 0.82), shade(color, 0.50), 0.45);
    face(items, [u1 + 0.006, v1 - size, qa, u1 + 0.006, v1, qa, u1 + 0.006, v1, qb, u1 + 0.006, v1 - size, qb], shade(color, 0.96), shade(color, 0.50), 0.45);
  }
}

/** Pitched gable roof with eave shadow band, standing-seam ribs, and ridge cap. */
function gable(items, u0, v0, u1, v1, z, rh, ridge, color, gableColor = null) {
  const o = 0.025;
  const ru0 = u0 - o, ru1 = u1 + o, rv0 = v0 - o, rv1 = v1 + o;
  const e = shade(color, 0.42);
  const gCol = gableColor || shade(color, 0.78);
  const seamCol = shade(color, 0.68);
  face(items, [u0, v1, z - 1.1, u1, v1, z - 1.1, u1, v1, z, u0, v1, z], 'rgba(18,22,28,0.20)');
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [ru0, rv0, z, ru1, rv0, z, ru1, vm, z + rh, ru0, vm, z + rh], shade(color, 1.12), e, 0.8);
    face(items, [ru0, vm, z + rh, ru1, vm, z + rh, ru1, rv1, z, ru0, rv1, z], shade(color, 0.88), e, 0.8);
    const ribs = Math.max(2, Math.floor((ru1 - ru0) / 0.16));
    for (let i = 1; i < ribs; i++) {
      const uu = ru0 + (ru1 - ru0) * (i / ribs);
      line(items, [uu, rv1, z + 0.15], [uu, vm, z + rh - 0.1], seamCol, 0.42);
    }
    line(items, [ru0, vm, z + rh + 0.2], [ru1, vm, z + rh + 0.2], shade(color, 1.24), 1.1);
    face(items, [u1, v0, z, u1, v1, z, u1, vm, z + rh], gCol, shade(gCol, 0.48), 0.75);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [ru0, rv0, z, um, rv0, z + rh, um, rv1, z + rh, ru0, rv1, z], shade(color, 1.10), e, 0.8);
    face(items, [um, rv0, z + rh, ru1, rv0, z, ru1, rv1, z, um, rv1, z + rh], shade(color, 0.90), e, 0.8);
    const ribs = Math.max(2, Math.floor((rv1 - rv0) / 0.16));
    for (let i = 1; i < ribs; i++) {
      const vv = rv0 + (rv1 - rv0) * (i / ribs);
      line(items, [ru1, vv, z + 0.15], [um, vv, z + rh - 0.1], seamCol, 0.42);
    }
    line(items, [um, rv0, z + rh + 0.2], [um, rv1, z + rh + 0.2], shade(color, 1.24), 1.1);
    face(items, [u0, v1, z, u1, v1, z, um, v1, z + rh], gCol, shade(gCol, 0.48), 0.75);
  }
}

/** Pyramidal spire roof rising from [u0..u1, v0..v1] at z0 to peak at z1. */
function pyramidSpire(items, u0, v0, u1, v1, z0, z1, color) {
  const um = (u0 + u1) / 2;
  const vm = (v0 + v1) / 2;
  const e = shade(color, 0.42);
  face(items, [u0, v1, z0, u1, v1, z0, um, vm, z1], shade(color, 0.78), e, 0.8);
  face(items, [u1, v0, z0, u1, v1, z0, um, vm, z1], shade(color, 0.96), e, 0.8);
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
  ], shade(deckColor, 1.06));
  if ((u1 - u0) > 0.22 && (v1 - v0) > 0.22) {
    const r = texRng(boxSeed(u0, v0, u1, v1, z, z));
    line(items, [(u0 + u1) * 0.5, v0 + inset, z + 0.14], [(u0 + u1) * 0.5, v1 - inset, z + 0.14], shade(deckColor, 0.86), 0.45);
    for (let i = 0; i < 4; i++) {
      const su = u0 + inset + (u1 - u0 - inset * 2) * (0.15 + r() * 0.7);
      const sv = v0 + inset + (v1 - v0 - inset * 2) * (0.15 + r() * 0.7);
      const pt = P(su, sv, z + 0.16);
      items.push({ d: circleD(pt[0], pt[1], 0.65), fill: shade(deckColor, i % 2 ? 0.80 : 1.18) });
    }
  }
  if (parapet <= 0) return;
  face(items, [u0, v0, z, u1, v0, z, u1, v0, z + parapet * 0.8, u0, v0, z + parapet * 0.8], shade(wallColor, 0.96), e, 0.65);
  face(items, [u0, v0, z, u0, v1, z, u0, v1, z + parapet * 0.8, u0, v0, z + parapet * 0.8], shade(wallColor, 0.84), e, 0.65);
  face(items, [u0, v1, z, u1, v1, z, u1, v1, z + parapet, u0, v1, z + parapet], shade(wallColor, 0.72), e, 0.7);
  face(items, [u1, v0, z, u1, v1, z, u1, v1, z + parapet, u1, v0, z + parapet], shade(wallColor, 0.86), e, 0.7);
}

/** Vertical cylinder / frustum with shaded left and sunlit right halves + optional top cap. */
function cyl(items, u, v, r0, z0, z1, color, r1 = r0, opts = {}) {
  const e = opts.edge !== undefined ? opts.edge : shade(color, 0.44);
  const w = opts.w ?? 0.75;
  const arc = (a0, a1, rad, z) => {
    const out = [];
    for (let i = 0; i <= 10; i++) {
      const t = ((a0 + (a1 - a0) * (i / 10)) * Math.PI) / 180;
      out.push(u + rad * Math.cos(t), v + rad * Math.sin(t), z);
    }
    return out;
  };
  const rb = arc(-45, 45, r0, z0);
  const rt = arc(45, -45, r1, z1);
  face(items, [...rb, ...rt], shade(color, opts.rightK ?? 0.94), e, w);
  const lb = arc(45, 135, r0, z0);
  const lt = arc(135, 45, r1, z1);
  face(items, [...lb, ...lt], shade(color, opts.leftK ?? 0.76), e, w);
  if (opts.top !== false) {
    items.push({ d: uvEllipseD(u, v, z1, r1), fill: shade(color, opts.topK ?? 1.12), stroke: e, w });
  }
}

function rectD(x, y, w, h) {
  return `M${f1(x)} ${f1(y)}h${f1(w)}v${f1(h)}h${f1(-w)}Z`;
}

/** Recessed reflective window grids with pale stone lintels, projecting sills, head-shadows, mullions, and diagonal sky glints. */
function windowGrid(items, u0, v0, u1, v1, z0, z1, colsU, colsV, rows, r, opts = {}) {
  const M = faceMats(u0, v0, u1, v1);
  const lit = opts.lit || PAL.litWarm;
  const glassL = opts.glassL || PAL.glass;
  const glassR = opts.glassR || PAL.glassRight;
  const litP = opts.litP ?? 0.22;
  const sillL = shade(opts.trim || '#e5ded0', 0.88);
  const sillR = opts.trim || '#e5ded0';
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
          items.push({ d: roundRectD(lx - 0.008, zb - 0.40, wwU + 0.016, wh + 0.80, 0.01, 0.5), fill: opts.trim, m: M.left });
        }
        if (!opts.curtain) {
          items.push({ d: rectD(lx - 0.008, zb + wh + 0.05, wwU + 0.016, 0.5), fill: sillL, m: M.left });
          items.push({ d: rectD(lx - 0.01, zb - 1.0, wwU + 0.02, 0.45), fill: 'rgba(15, 23, 42, 0.24)', m: M.left });
          items.push({ d: rectD(lx - 0.01, zb - 0.55, wwU + 0.02, 0.55), fill: shade(sillL, 1.04), m: M.left });
        }
        items.push({ d: roundRectD(lx, zb, wwU, wh, 0.01, 0.55), fill: isLit ? lit : glassL, m: M.left });
        if (!opts.curtain) {
          items.push({ d: rectD(lx, zb + wh - 0.55, wwU, 0.55), fill: 'rgba(15, 23, 42, 0.42)', m: M.left });
        }
        if (!isLit) {
          items.push({
            d: `M${f1(lx + wwU * 0.16)} ${f1(zb + wh * 0.78)}L${f1(lx + wwU * 0.82)} ${f1(zb + wh * 0.28)}`,
            stroke: PAL.glassGlint,
            w: 0.55,
            m: M.left,
          });
        }
        if (wh >= 3.4) {
          items.push({
            d: `M${f1(lx)} ${f1(zb + wh * 0.52)}L${f1(lx + wwU)} ${f1(zb + wh * 0.52)}`,
            stroke: opts.trim || shade(glassL, 0.65),
            w: 0.45,
            m: M.left,
          });
        }
      }
    }
    if (colsV > 0) {
      for (let c = 0; c < colsV; c++) {
        const t = (c + 0.5) / colsV;
        const rx = dv * (0.09 + 0.82 * t) - wwV / 2;
        const isLit = r() < litP;
        if (opts.trim) {
          items.push({ d: roundRectD(rx - 0.008, zb - 0.40, wwV + 0.016, wh + 0.80, 0.01, 0.5), fill: opts.trim, m: M.right });
        }
        if (!opts.curtain) {
          items.push({ d: rectD(rx - 0.008, zb + wh + 0.05, wwV + 0.016, 0.5), fill: sillR, m: M.right });
          items.push({ d: rectD(rx - 0.01, zb - 1.0, wwV + 0.02, 0.45), fill: 'rgba(15, 23, 42, 0.24)', m: M.right });
          items.push({ d: rectD(rx - 0.01, zb - 0.55, wwV + 0.02, 0.55), fill: shade(sillR, 1.04), m: M.right });
        }
        items.push({ d: roundRectD(rx, zb, wwV, wh, 0.01, 0.55), fill: isLit ? lit : glassR, m: M.right });
        if (!opts.curtain) {
          items.push({ d: rectD(rx, zb + wh - 0.55, wwV, 0.55), fill: 'rgba(15, 23, 42, 0.42)', m: M.right });
        }
        if (!isLit) {
          items.push({
            d: `M${f1(rx + wwV * 0.16)} ${f1(zb + wh * 0.78)}L${f1(rx + wwV * 0.82)} ${f1(zb + wh * 0.28)}`,
            stroke: PAL.glassGlint,
            w: 0.55,
            m: M.right,
          });
        }
        if (wh >= 3.4) {
          items.push({
            d: `M${f1(rx)} ${f1(zb + wh * 0.52)}L${f1(rx + wwV)} ${f1(zb + wh * 0.52)}`,
            stroke: opts.trim || shade(glassR, 0.65),
            w: 0.45,
            m: M.right,
          });
        }
      }
    }
  }
}

/** Ornamental lamp post with glowing globe. */
function plazaLamp(items, u, v, z, h = 6.5, globeColor = PAL.litWarm) {
  line(items, [u, v, z], [u, v, z + h], PAL.iron, 1.05);
  const lp = P(u, v, z + h + 0.4);
  items.push({ d: circleD(lp[0], lp[1], 2.2), fill: 'rgba(245,207,130,0.26)' });
  items.push({ d: circleD(lp[0], lp[1], 1.35), fill: globeColor, stroke: PAL.iron, w: 0.45 });
}

/** Volumetric multi-cluster isometric tree (deciduous or conifer) with bark & shadow tiers. */
function isoTree(items, u, v, z = 0, scale = 1, conifer = false, r = null) {
  const jitter = r ? (r() - 0.5) * 0.1 : 0;
  const baseGreen = shade(conifer ? '#36683f' : '#4d8a3c', 0.96 + jitter);
  const [tx, ty] = P(u, v, z);
  items.push({ d: uvEllipseD(u + 0.02, v + 0.02, z + 0.15, 0.105 * scale, 0.085 * scale, 14), fill: 'rgba(30,44,28,0.28)' });
  line(items, [u, v, z], [u, v, z + 6.8 * scale], '#5e432d', 1.7 * scale);
  line(items, [u - 0.008 * scale, v + 0.008 * scale, z + 0.4], [u - 0.008 * scale, v + 0.008 * scale, z + 6.0 * scale], '#3e2b1c', 0.5 * scale);
  if (conifer) {
    for (let i = 0; i < 3; i++) {
      const zz = z + (5.0 + i * 4.0) * scale;
      const rad = (0.135 - i * 0.03) * scale;
      const col = shade(baseGreen, 0.88 + i * 0.13);
      items.push({ d: uvEllipseD(u, v, zz, rad, rad, 14), fill: col, stroke: shade(baseGreen, 0.50), w: 0.6 });
      items.push({ d: uvEllipseD(u + rad * 0.22, v - rad * 0.22, zz + 0.6 * scale, rad * 0.55, rad * 0.50, 10), fill: shade(col, 1.15) });
    }
    const peak = P(u, v, z + 18.5 * scale);
    const bl = P(u - 0.055 * scale, v + 0.035 * scale, z + 13.5 * scale);
    const br = P(u + 0.055 * scale, v - 0.035 * scale, z + 13.5 * scale);
    items.push({ d: polyD([bl, br, peak]), fill: shade(baseGreen, 1.16), stroke: shade(baseGreen, 0.52), w: 0.55 });
  } else {
    const rr = 5.8 * scale;
    const cy = ty - 7.0 * scale - rr * 0.48;
    const dark = shade(baseGreen, 0.46);
    items.push({ d: circleD(tx - rr * 0.44, cy + rr * 0.22, rr * 0.60), fill: shade(baseGreen, 0.70), stroke: dark, w: 0.7 });
    items.push({ d: circleD(tx + rr * 0.44, cy + rr * 0.16, rr * 0.56), fill: shade(baseGreen, 0.84), stroke: dark, w: 0.7 });
    items.push({ d: circleD(tx, cy, rr * 0.88), fill: baseGreen, stroke: dark, w: 0.75 });
    items.push({ d: circleD(tx + rr * 0.22, cy - rr * 0.35, rr * 0.52), fill: shade(baseGreen, 1.14) });
    items.push({ d: circleD(tx + rr * 0.30, cy - rr * 0.44, rr * 0.30), fill: shade(baseGreen, 1.24) });
  }
}

/** Wooden-slat courtyard bench oriented along u or v. */
function parkBench(items, u, v, z, axis = 'u') {
  if (axis === 'u') {
    box(items, u - 0.10, v - 0.035, u + 0.10, v + 0.035, z + 0.6, z + 1.9, PAL.wood, { w: 0.5 });
    box(items, u - 0.10, v - 0.035, u + 0.10, v - 0.012, z + 1.9, z + 3.3, shade(PAL.wood, 0.92), { w: 0.5 });
  } else {
    box(items, u - 0.035, v - 0.10, u + 0.035, v + 0.10, z + 0.6, z + 1.9, PAL.wood, { w: 0.5 });
    box(items, u - 0.035, v - 0.10, u - 0.012, v + 0.10, z + 1.9, z + 3.3, shade(PAL.wood, 0.92), { w: 0.5 });
  }
}

/** Ground plot diamond for a [fw, fh] footprint (front-most tile centred at 0, 0). */
function groundPlot(items, fw, fh, fill, borderColor = null) {
  const u0 = -(fw - 1) - 0.48;
  const u1 = 0.48;
  const v0 = -(fh - 1) - 0.48;
  const v1 = 0.48;
  face(items, [u0, v0, 0, u1, v0, 0, u1, v1, 0, u0, v1, 0], fill, borderColor || shade(fill, 0.72), 0.75);
  return { u0, u1, v0, v1 };
}

/* ============================================================================================== *
 * 1. UNIVERSITY CAMPUS (`university`, 3x2)
 * Grand collegiate quad campus with red-brick & limestone academic wings, pitched slate roofs,
 * central clocktower hall with belfry louvers & pinnacles, arched gate & lush quadrangle.
 * ============================================================================================== */
function buildUniversity(items, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 3, 2, PAL.paving, shade(PAL.paving, 0.66));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Lush green collegiate quadrangle lawn & stone cross walkways
  face(items, [U(0.24), V(0.32), 0.25, U(0.76), V(0.32), 0.25, U(0.76), V(0.84), 0.25, U(0.24), V(0.84), 0.25], PAL.lawn, shade(PAL.lawn, 0.65), 0.7);
  face(items, [U(0.46), V(0.30), 0.35, U(0.54), V(0.30), 0.35, U(0.54), V(0.95), 0.35, U(0.46), V(0.95), 0.35], PAL.pavingLight, shade(PAL.paving, 0.74), 0.55);
  face(items, [U(0.22), V(0.54), 0.35, U(0.78), V(0.54), 0.35, U(0.78), V(0.62), 0.35, U(0.22), V(0.62), 0.35], PAL.pavingLight, shade(PAL.paving, 0.74), 0.55);
  // Central circular limestone medallion & bronze collegiate monument plinth
  items.push({ d: uvEllipseD(U(0.50), V(0.58), 0.45, 0.16, 0.14, 20), fill: PAL.limestoneLight, stroke: shade(PAL.limestone, 0.65), w: 0.7 });
  box(items, U(0.48), V(0.555), U(0.52), V(0.605), 0.5, 4.0, PAL.limestone, { w: 0.6 });
  cyl(items, U(0.50), V(0.58), 0.025, 4.0, 9.5, PAL.copper, 0.015, { w: 0.55 });

  // Soft ground contact shadows beneath academic wings
  contactShadow(items, U(0.05), V(0.06), U(0.95), V(0.28), 0.26, 0.035);
  contactShadow(items, U(0.05), V(0.26), U(0.23), V(0.82), 0.26, 0.035);
  contactShadow(items, U(0.77), V(0.26), U(0.95), V(0.78), 0.26, 0.035);

  // === NORTH ACADEMIC HALL (Back Wing) ===
  box(items, U(0.05), V(0.06), U(0.95), V(0.28), 0.3, 25, PAL.redBrick);
  band(items, U(0.048), V(0.058), U(0.952), V(0.282), 0.3, 3.6, PAL.limestone);
  band(items, U(0.048), V(0.058), U(0.952), V(0.282), 13.4, 14.4, PAL.limestoneLight);
  band(items, U(0.048), V(0.058), U(0.952), V(0.282), 23.0, 25.4, PAL.limestoneLight);
  windowGrid(items, U(0.05), V(0.06), U(0.39), V(0.28), 5.5, 22, 4, 0, 2, r, { trim: PAL.limestoneLight, litP: 0.28 });
  windowGrid(items, U(0.61), V(0.06), U(0.95), V(0.28), 5.5, 22, 4, 2, 2, r, { trim: PAL.limestoneLight, litP: 0.28 });
  gable(items, U(0.05), V(0.06), U(0.95), V(0.28), 25.4, 9.5, 'u', PAL.slate, PAL.limestone);
  for (const du of [0.16, 0.29, 0.71, 0.84]) {
    box(items, U(du - 0.025), V(0.20), U(du + 0.025), V(0.27), 26.5, 31.0, PAL.limestone, { w: 0.55 });
    face(items, [U(du - 0.015), V(0.274), 27.4, U(du + 0.015), V(0.274), 27.4, U(du + 0.015), V(0.274), 30.2, U(du - 0.015), V(0.274), 30.2], PAL.glass);
    gable(items, U(du - 0.028), V(0.20), U(du + 0.028), V(0.27), 31.0, 3.2, 'v', PAL.slate, PAL.limestoneLight);
  }
  // Brick chimneys on North Hall roof
  box(items, U(0.09), V(0.11), U(0.13), V(0.16), 31.0, 37.5, PAL.redBrickDeep, { w: 0.55 });
  box(items, U(0.87), V(0.11), U(0.91), V(0.16), 31.0, 37.5, PAL.redBrickDeep, { w: 0.55 });

  // === WEST ACADEMIC WING (Left Library Hall) ===
  box(items, U(0.05), V(0.26), U(0.23), V(0.82), 0.3, 22.5, PAL.redBrick);
  stoneQuoins(items, U(0.23), V(0.82), 3.6, 20.4, 6, PAL.limestoneLight, 0.026);
  band(items, U(0.048), V(0.26), U(0.232), V(0.822), 0.3, 3.4, PAL.limestone);
  band(items, U(0.048), V(0.26), U(0.232), V(0.822), 20.6, 22.8, PAL.limestoneLight);
  windowGrid(items, U(0.05), V(0.26), U(0.23), V(0.82), 5.0, 19.5, 2, 4, 2, r, { trim: PAL.limestoneLight, litP: 0.25 });
  gable(items, U(0.05), V(0.26), U(0.23), V(0.82), 22.8, 8.5, 'v', PAL.slate, PAL.limestone);

  // === CENTRAL CLOCKTOWER HALL (Hero Focal Spire) ===
  box(items, U(0.40), V(0.05), U(0.60), V(0.32), 0.3, 33, PAL.limestone);
  band(items, U(0.398), V(0.048), U(0.602), V(0.322), 14.5, 16.5, PAL.limestoneLight);
  band(items, U(0.398), V(0.048), U(0.602), V(0.322), 31.0, 33.4, PAL.limestoneLight);
  // Grand arched collegiate portal with paneled oak double doors
  face(items, [U(0.46), V(0.324), 1.0, U(0.54), V(0.324), 1.0, U(0.54), V(0.324), 10.5, U(0.50), V(0.324), 13.0, U(0.46), V(0.324), 10.5], PAL.wood, PAL.limestoneLight, 0.8);
  line(items, [U(0.50), V(0.326), 1.0], [U(0.50), V(0.326), 10.5], PAL.gold, 0.7);
  box(items, U(0.45), V(0.32), U(0.55), V(0.37), 0.3, 1.8, PAL.limestoneLight, { w: 0.55 });
  // Tall red-brick & limestone clocktower shaft with corner quoins
  box(items, U(0.43), V(0.09), U(0.57), V(0.27), 33.4, 62, PAL.redBrick);
  stoneQuoins(items, U(0.57), V(0.27), 34.0, 59.8, 8, PAL.limestoneLight, 0.024);
  band(items, U(0.425), V(0.085), U(0.575), V(0.275), 48.0, 50.0, PAL.limestone);
  band(items, U(0.422), V(0.082), U(0.578), V(0.278), 60.0, 62.6, PAL.limestoneLight);
  // Belfry arches with horizontal louvers
  face(items, [U(0.47), V(0.274), 37, U(0.53), V(0.274), 37, U(0.53), V(0.274), 45, U(0.50), V(0.274), 46.8, U(0.47), V(0.274), 45], PAL.slateDark, PAL.limestoneLight, 0.65);
  face(items, [U(0.574), V(0.14), 37, U(0.574), V(0.22), 37, U(0.574), V(0.22), 45, U(0.574), V(0.18), 46.8, U(0.574), V(0.14), 45], PAL.slateDark, PAL.limestoneLight, 0.65);
  for (const lz of [39.2, 41.4, 43.6]) {
    line(items, [U(0.472), V(0.276), lz], [U(0.528), V(0.276), lz], PAL.limestone, 0.45);
    line(items, [U(0.576), V(0.144), lz], [U(0.576), V(0.216), lz], PAL.limestone, 0.45);
  }
  // Dual illuminated ivory clock faces with gold rims & hands
  items.push({ d: uEllipseD(U(0.50), V(0.276), 55.2, 0.13, 3.6, 18), fill: PAL.whitePure, stroke: PAL.gold, w: 0.95 });
  line(items, [U(0.50), V(0.279), 55.2], [U(0.50), V(0.279), 57.6], PAL.iron, 0.8);
  line(items, [U(0.50), V(0.279), 55.2], [U(0.535), V(0.279), 55.5], PAL.iron, 0.75);
  items.push({ d: vEllipseD(U(0.576), V(0.18), 55.2, 0.11, 3.6, 18), fill: PAL.whitePure, stroke: PAL.gold, w: 0.95 });
  line(items, [U(0.579), V(0.18), 55.2], [U(0.579), V(0.18), 57.6], PAL.iron, 0.8);
  line(items, [U(0.579), V(0.18), 55.2], [U(0.579), V(0.21), 55.6], PAL.iron, 0.75);
  // Corner limestone pinnacles at spire base
  for (const [pu, pv] of [[U(0.43), V(0.27)], [U(0.57), V(0.27)], [U(0.57), V(0.09)]]) {
    cyl(items, pu, pv, 0.018, 62.6, 66.8, PAL.limestoneLight, 0.008, { w: 0.5 });
  }
  // Pyramidal slate clocktower spire, copper cupola & university pennant
  pyramidSpire(items, U(0.42), V(0.08), U(0.58), V(0.28), 62.6, 80, PAL.slate);
  cyl(items, U(0.50), V(0.18), 0.045, 79.0, 84.5, PAL.copper, 0.025, { w: 0.6 });
  line(items, [U(0.50), V(0.18), 84.5], [U(0.50), V(0.18), 91.5], PAL.gold, 1.1);
  face(items, [U(0.50), V(0.18), 90.8, U(0.57), V(0.16), 89.2, U(0.50), V(0.18), 87.6], PAL.crimson, PAL.gold, 0.5);

  // === EAST ACADEMIC WING (Right Lecture Hall) ===
  box(items, U(0.77), V(0.26), U(0.95), V(0.78), 0.3, 22.5, PAL.redBrick);
  stoneQuoins(items, U(0.95), V(0.78), 3.6, 20.4, 6, PAL.limestoneLight, 0.026);
  band(items, U(0.768), V(0.26), U(0.952), V(0.782), 0.3, 3.4, PAL.limestone);
  band(items, U(0.768), V(0.26), U(0.952), V(0.782), 20.6, 22.8, PAL.limestoneLight);
  windowGrid(items, U(0.77), V(0.26), U(0.95), V(0.78), 5.0, 19.5, 2, 4, 2, r, { trim: PAL.limestoneLight, litP: 0.25 });
  gable(items, U(0.77), V(0.26), U(0.95), V(0.78), 22.8, 8.5, 'v', PAL.slate, PAL.limestone);
  cyl(items, U(0.86), V(0.52), 0.06, 30.8, 35.5, PAL.copper, 0.04, { w: 0.6 });

  // === TREE-LINED QUADRANGLE, LAMPS & BENCHES ===
  parkBench(items, U(0.37), V(0.49), 0.35, 'u');
  parkBench(items, U(0.63), V(0.49), 0.35, 'u');
  plazaLamp(items, U(0.43), V(0.72), 0.35, 6.2, PAL.litWarm);
  plazaLamp(items, U(0.57), V(0.72), 0.35, 6.2, PAL.litWarm);
  isoTree(items, U(0.30), V(0.42), 0.25, 0.88, false, r);
  isoTree(items, U(0.70), V(0.42), 0.25, 0.85, false, r);
  isoTree(items, U(0.31), V(0.72), 0.25, 0.90, false, r);
  isoTree(items, U(0.69), V(0.72), 0.25, 0.88, false, r);

  // === FRONT ARCHED COLLEGIATE GATE & LOW PERIMETER FENCE ===
  box(items, U(0.10), V(0.90), U(0.41), V(0.94), 0.2, 3.2, PAL.redBrickDeep, { w: 0.55 });
  box(items, U(0.59), V(0.90), U(0.90), V(0.94), 0.2, 3.2, PAL.redBrickDeep, { w: 0.55 });
  line(items, [U(0.11), V(0.92), 6.0], [U(0.40), V(0.92), 6.0], PAL.iron, 0.95);
  line(items, [U(0.60), V(0.92), 6.0], [U(0.89), V(0.92), 6.0], PAL.iron, 0.95);
  box(items, U(0.40), V(0.88), U(0.45), V(0.95), 0.2, 12.5, PAL.limestone, { w: 0.65 });
  box(items, U(0.55), V(0.88), U(0.60), V(0.95), 0.2, 12.5, PAL.limestone, { w: 0.65 });
  const archPts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const au = lerp(U(0.44), U(0.56), t);
    const az = 11.2 + Math.sin(t * Math.PI) * 5.2;
    archPts.push(P(au, V(0.915), az));
  }
  let archD = 'M' + f1(archPts[0][0]) + ' ' + f1(archPts[0][1]);
  for (let i = 1; i < archPts.length; i++) archD += 'L' + f1(archPts[i][0]) + ' ' + f1(archPts[i][1]);
  items.push({ d: archD, stroke: PAL.iron, w: 1.5 });
  const crest = P(U(0.50), V(0.915), 17.0);
  items.push({ d: circleD(crest[0], crest[1], 1.8), fill: PAL.gold, stroke: PAL.iron, w: 0.55 });
}

/* ============================================================================================== *
 * 2. SCIENCE & R&D LAB (`science_lab`, 2x2)
 * Futuristic R&D laboratory campus featuring a faceted cyan-glass geodesic biodome,
 * white cleanroom lab wing with architectural louver fins, rooftop solar panels & plaza.
 * ============================================================================================== */
function buildScienceLab(items, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.pavingLight, shade(PAL.paving, 0.68));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Landscaped plaza lawn strips & recessed water reflection basin
  face(items, [U(0.06), V(0.06), 0.2, U(0.94), V(0.06), 0.2, U(0.94), V(0.94), 0.2, U(0.06), V(0.94), 0.2], PAL.paving, shade(PAL.paving, 0.72), 0.6);
  face(items, [U(0.08), V(0.76), 0.3, U(0.50), V(0.76), 0.3, U(0.50), V(0.91), 0.3, U(0.08), V(0.91), 0.3], PAL.lawnBright, shade(PAL.lawn, 0.65), 0.65);
  face(items, [U(0.54), V(0.80), 0.3, U(0.90), V(0.80), 0.3, U(0.90), V(0.91), 0.3, U(0.54), V(0.91), 0.3], PAL.water, shade(PAL.water, 0.58), 0.65);
  line(items, [U(0.58), V(0.84), 0.45], [U(0.84), V(0.84), 0.45], PAL.waterLight, 0.9);
  contactShadow(items, U(0.08), V(0.08), U(0.90), V(0.42), 0.24, 0.04);
  contactShadow(items, U(0.60), V(0.40), U(0.90), V(0.76), 0.24, 0.035);

  // === WHITE CLEANROOM LAB WING ===
  box(items, U(0.08), V(0.08), U(0.90), V(0.42), 0.3, 25, PAL.white, { edge: shade(PAL.aluminum, 0.52) });
  band(items, U(0.08), V(0.08), U(0.90), V(0.42), 6.0, 11.2, PAL.glass);
  band(items, U(0.08), V(0.08), U(0.90), V(0.42), 15.2, 20.4, PAL.glassRight);
  // Architectural vertical aluminum brise-soleil louver fins & specular glass glints
  for (let i = 1; i <= 7; i++) {
    const lu = lerp(U(0.10), U(0.88), i / 8);
    line(items, [lu, V(0.426), 5.8], [lu, V(0.426), 21.8], PAL.whitePure, 0.9);
  }
  for (let i = 1; i <= 3; i++) {
    const lv = lerp(V(0.10), V(0.40), i / 4);
    line(items, [U(0.906), lv, 5.8], [U(0.906), lv, 21.8], PAL.whitePure, 0.9);
  }
  line(items, [U(0.14), V(0.427), 19.6], [U(0.28), V(0.427), 16.0], PAL.glassGlint, 0.85);
  line(items, [U(0.62), V(0.427), 19.6], [U(0.76), V(0.427), 16.0], PAL.glassGlint, 0.85);
  band(items, U(0.075), V(0.075), U(0.905), V(0.425), 11.2, 12.6, PAL.whitePure);
  band(items, U(0.075), V(0.075), U(0.905), V(0.425), 20.4, 21.8, PAL.whitePure);
  band(items, U(0.078), V(0.078), U(0.902), V(0.422), 23.0, 24.1, PAL.cyanGlow);
  roofDeck(items, U(0.08), V(0.08), U(0.90), V(0.42), 25.0, PAL.white, PAL.aluminum, 2.2);

  // === ROOFTOP SOLAR PANEL ARRAYS (2 rows of 3 tilted photovoltaic panels with struts) ===
  for (const pv of [0.16, 0.30]) {
    for (const pu of [0.18, 0.40, 0.62]) {
      const pU0 = U(pu - 0.08), pU1 = U(pu + 0.08);
      const pV0 = V(pv - 0.045), pV1 = V(pv + 0.045);
      line(items, [pU0 + 0.02, pV0, 25.2], [pU0 + 0.02, pV0, 29.0], PAL.anodizedTrim, 0.75);
      line(items, [pU1 - 0.02, pV0, 25.2], [pU1 - 0.02, pV0, 29.0], PAL.anodizedTrim, 0.75);
      face(items, [pU0, pV0, 29.2, pU1, pV0, 29.2, pU1, pV1, 26.2, pU0, pV1, 26.2], PAL.solar, PAL.solarFrame, 0.75);
      const pm = (pU0 + pU1) * 0.5;
      line(items, [pm, pV0, 29.2], [pm, pV1, 26.2], PAL.glassBright, 0.55);
      line(items, [pU0, (pV0 + pV1) * 0.5, 27.7], [pU1, (pV0 + pV1) * 0.5, 27.7], PAL.glassBright, 0.5);
    }
  }
  // Rooftop cleanroom HEPA filtration box with fan cowl & comms dish
  box(items, U(0.75), V(0.14), U(0.86), V(0.32), 25.2, 30.8, PAL.aluminum, { w: 0.65 });
  items.push({ d: uvEllipseD(U(0.805), V(0.23), 31.0, 0.045, 0.045, 12), fill: PAL.anodizedDark, stroke: PAL.whitePure, w: 0.45 });
  line(items, [U(0.81), V(0.22), 30.8], [U(0.81), V(0.22), 38.5], PAL.anodizedTrim, 1.1);
  items.push({ d: uvEllipseD(U(0.81), V(0.22), 37.5, 0.08, 0.06, 14), fill: PAL.whitePure, stroke: PAL.anodizedTrim, w: 0.65 });

  // === RIGHT R&D LAB ANNEX & GLASS AIRLOCK ENTRANCE ===
  box(items, U(0.60), V(0.40), U(0.90), V(0.76), 0.3, 18.5, PAL.white, { edge: shade(PAL.aluminum, 0.52) });
  windowGrid(items, U(0.60), V(0.40), U(0.90), V(0.76), 3.5, 16.5, 2, 3, 2, r, {
    glassL: PAL.cyanGlass, glassR: PAL.glassBright, lit: PAL.cyanCore, litP: 0.35, trim: PAL.whitePure,
  });
  roofDeck(items, U(0.60), V(0.40), U(0.90), V(0.76), 18.5, PAL.white, PAL.aluminum, 1.8);
  box(items, U(0.46), V(0.46), U(0.62), V(0.58), 1.5, 11.0, PAL.cyanGlass, { edge: PAL.whitePure, w: 0.7 });

  // === FACETED CYAN-GLASS GEODESIC BIODOME ===
  const du = U(0.33);
  const dv = V(0.56);
  const domeR = 0.44;
  items.push({ d: uvEllipseD(du + 0.03, dv + 0.03, 0.28, domeR * 1.07, domeR * 1.07, 20), fill: 'rgba(20,28,38,0.22)' });
  cyl(items, du, dv, domeR * 1.04, 0.3, 4.2, PAL.white, domeR * 1.02, { w: 0.75 });
  items.push({ d: uvEllipseD(du, dv, 4.6, domeR * 0.74, domeR * 0.74, 18), fill: PAL.lawn, stroke: shade(PAL.lawn, 0.6), w: 0.5 });

  const rings = [
    { elev: 0.0, r: domeR, z: 4.2, segs: 12 },
    { elev: 0.38, r: domeR * 0.85, z: 15.5, segs: 12 },
    { elev: 0.72, r: domeR * 0.52, z: 25.0, segs: 12 },
    { elev: 1.0, r: 0.0, z: 30.8, segs: 1 },
  ];
  const strutCol = '#e4f4fa';
  const facetList = [];
  for (let bandIdx = 0; bandIdx < 3; bandIdx++) {
    const r0 = rings[bandIdx];
    const r1 = rings[bandIdx + 1];
    const n = r0.segs;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const aMid = (a0 + a1) * 0.5;
      const p00 = [du + r0.r * Math.cos(a0), dv + r0.r * Math.sin(a0), r0.z];
      const p10 = [du + r0.r * Math.cos(a1), dv + r0.r * Math.sin(a1), r0.z];
      const depth = (p00[0] + p00[1] + p10[0] + p10[1]) * 0.5 + bandIdx * 0.12;
      const sunK = 0.78 + 0.34 * Math.cos(aMid - 0.35) + bandIdx * 0.08;
      const baseGlass = (i + bandIdx) % 3 === 0 ? PAL.glassBright : PAL.cyanGlass;
      const fill = shade(baseGlass, Math.max(0.68, Math.min(1.24, sunK)));
      if (bandIdx < 2) {
        const p01 = [du + r1.r * Math.cos(a0 + Math.PI / n), dv + r1.r * Math.sin(a0 + Math.PI / n), r1.z];
        const p11 = [du + r1.r * Math.cos(a1 + Math.PI / n), dv + r1.r * Math.sin(a1 + Math.PI / n), r1.z];
        facetList.push({ depth, flat: [...p00, ...p10, ...p01], fill });
        facetList.push({ depth: depth + 0.04, flat: [...p10, ...p11, ...p01], fill: shade(fill, 1.07) });
      } else {
        const apex = [du, dv, r1.z];
        facetList.push({ depth: depth + 0.2, flat: [...p00, ...p10, ...apex], fill: shade(PAL.cyanCore, 0.85 + 0.18 * Math.cos(aMid)) });
      }
    }
  }
  facetList.sort((a, b) => a.depth - b.depth);
  for (const f of facetList) {
    face(items, f.flat, f.fill, strutCol, 0.65);
  }
  const apexPt = P(du, dv, 31.1);
  items.push({ d: circleD(apexPt[0], apexPt[1], 2.0), fill: PAL.cyanCore, stroke: PAL.whitePure, w: 0.6 });

  // Landscaped plaza trees & futuristic entrance sign monolith
  isoTree(items, U(0.14), V(0.84), 0.3, 0.78, false, r);
  isoTree(items, U(0.42), V(0.85), 0.3, 0.72, false, r);
  box(items, U(0.62), V(0.75), U(0.66), V(0.79), 0.3, 6.2, PAL.anodized, { w: 0.55 });
  line(items, [U(0.64), V(0.793), 2.0], [U(0.64), V(0.793), 5.6], PAL.cyanGlow, 1.2);
}

/* ============================================================================================== *
 * 3. CLOUD DATA CENTER (`data_center`, 2x2)
 * Sleek dark-anodized steel cloud data center with glowing cyan fiber-optic status strips,
 * rows of rooftop HVAC cooling chillers, security fence & backup generator bay.
 * ============================================================================================== */
function buildDataCenter(items, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.concrete, shade(PAL.concrete, 0.64));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Dark asphalt service road & yellow safety hazard striping along generator bay pad
  face(items, [U(0.06), V(0.76), 0.2, U(0.94), V(0.76), 0.2, U(0.94), V(0.94), 0.2, U(0.06), V(0.94), 0.2], PAL.asphalt, shade(PAL.asphalt, 0.65), 0.6);
  face(items, [U(0.71), V(0.10), 0.25, U(0.94), V(0.10), 0.25, U(0.94), V(0.70), 0.25, U(0.71), V(0.70), 0.25], PAL.pavingDark, PAL.safetyAmber, 0.7);
  contactShadow(items, U(0.10), V(0.10), U(0.68), V(0.72), 0.24, 0.045);

  // Back perimeter security fence
  for (let i = 0; i <= 6; i++) {
    const t = lerp(0.04, 0.94, i / 6);
    line(items, [U(t), V(0.04), 0.2], [U(t), V(0.04), 6.2], PAL.anodizedTrim, 0.8);
    line(items, [U(0.04), V(t), 0.2], [U(0.04), V(t), 6.2], PAL.anodizedTrim, 0.8);
  }
  line(items, [U(0.04), V(0.04), 5.6], [U(0.94), V(0.04), 5.6], PAL.aluminum, 0.75);
  line(items, [U(0.04), V(0.04), 5.6], [U(0.04), V(0.94), 5.6], PAL.aluminum, 0.75);

  // === BACKUP GENERATOR BAY ===
  for (const [gv0, gv1] of [[0.15, 0.36], [0.42, 0.63]]) {
    box(items, U(0.74), V(gv0), U(0.91), V(gv1), 0.4, 11.2, PAL.generatorGrey, { edge: PAL.anodizedDark, w: 0.7 });
    band(items, U(0.738), V(gv0), U(0.912), V(gv1), 1.4, 2.8, PAL.safetyAmber);
    band(items, U(0.738), V(gv0), U(0.912), V(gv1), 6.0, 9.2, PAL.anodizedDark);
    for (let k = 0; k < 3; k++) {
      const lz = 6.6 + k * 1.0;
      line(items, [U(0.914), V(gv0 + 0.03), lz], [U(0.914), V(gv1 - 0.03), lz], PAL.aluminum, 0.45);
    }
    cyl(items, U(0.83), V((gv0 + gv1) * 0.5), 0.032, 11.2, 18.8, PAL.aluminum, 0.028, { w: 0.55 });
  }

  // === MAIN DARK-ANODIZED STEEL DATA CENTER HALL ===
  box(items, U(0.10), V(0.10), U(0.68), V(0.72), 0.3, 30.5, PAL.anodized, { edge: PAL.anodizedDark, w: 0.85 });
  band(items, U(0.098), V(0.098), U(0.682), V(0.722), 0.3, 4.2, PAL.anodizedDark);
  for (let i = 1; i <= 5; i++) {
    const su = lerp(U(0.10), U(0.68), i / 6);
    const sv = lerp(V(0.10), V(0.72), i / 6);
    line(items, [su, V(0.723), 4.5], [su, V(0.723), 29.8], PAL.anodizedTrim, 0.65);
    line(items, [U(0.683), sv, 4.5], [U(0.683), sv, 29.8], PAL.anodizedTrim, 0.65);
  }
  // Recessed intake louver grilles along lower plinth
  for (let i = 0; i < 3; i++) {
    const lu0 = lerp(U(0.42), U(0.64), i / 3);
    line(items, [lu0, V(0.725), 1.6], [lu0 + 0.06, V(0.725), 1.6], PAL.anodizedTrim, 0.7);
    line(items, [lu0, V(0.725), 2.8], [lu0 + 0.06, V(0.725), 2.8], PAL.anodizedTrim, 0.7);
  }
  // === GLOWING CYAN FIBER-OPTIC STATUS STRIPS ===
  band(items, U(0.096), V(0.096), U(0.684), V(0.724), 25.2, 27.0, PAL.cyanGlow);
  band(items, U(0.096), V(0.096), U(0.684), V(0.724), 14.0, 15.2, PAL.cyanGlow);
  line(items, [U(0.10), V(0.728), 26.1], [U(0.68), V(0.728), 26.1], PAL.cyanCore, 1.0);
  line(items, [U(0.688), V(0.10), 26.1], [U(0.688), V(0.72), 26.1], PAL.cyanCore, 1.0);
  for (let i = 1; i <= 4; i++) {
    const su = lerp(U(0.14), U(0.64), i / 5);
    const sv = lerp(V(0.14), V(0.68), i / 5);
    const hLeft = 17.5 + (r() > 0.4 ? 5.5 : 3.0);
    const hRight = 17.5 + (r() > 0.4 ? 5.5 : 3.0);
    line(items, [su, V(0.726), 16.5], [su, V(0.726), hLeft], PAL.cyanCore, 1.15);
    line(items, [U(0.686), sv, 16.5], [U(0.686), sv, hRight], PAL.cyanCore, 1.15);
  }

  // Illuminated Glass NOC Entrance Vestibule with diagonal glass glint
  box(items, U(0.16), V(0.71), U(0.38), V(0.78), 0.3, 10.5, PAL.glass, { edge: PAL.aluminum, w: 0.7 });
  face(items, [U(0.18), V(0.784), 1.5, U(0.36), V(0.784), 1.5, U(0.36), V(0.784), 8.8, U(0.18), V(0.784), 8.8], PAL.cyanGlass, PAL.cyanCore, 0.7);
  line(items, [U(0.20), V(0.786), 8.0], [U(0.32), V(0.786), 2.4], PAL.whitePure, 0.8);
  box(items, U(0.15), V(0.71), U(0.39), V(0.80), 10.2, 11.6, PAL.anodizedTrim, { w: 0.65 });

  // Recessed Rooftop Deck & Parapet
  roofDeck(items, U(0.10), V(0.10), U(0.68), V(0.72), 30.5, PAL.anodized, PAL.anodizedDark, 2.4);

  // === ROWS OF ROOFTOP HVAC COOLING CHILLERS (2 rows x 3 units = 6 chillers) ===
  for (const cu of [0.22, 0.39, 0.56]) {
    for (const cv of [0.26, 0.54]) {
      box(items, U(cu - 0.065), V(cv - 0.085), U(cu + 0.065), V(cv + 0.085), 30.7, 36.2, PAL.aluminum, { edge: PAL.anodizedDark, w: 0.65 });
      // Side louver lines on chiller housing
      line(items, [U(cu - 0.05), V(cv + 0.087), 32.5], [U(cu + 0.05), V(cv + 0.087), 32.5], PAL.anodizedTrim, 0.55);
      line(items, [U(cu - 0.05), V(cv + 0.087), 34.2], [U(cu + 0.05), V(cv + 0.087), 34.2], PAL.anodizedTrim, 0.55);
      // Dark circular HVAC condenser fan shroud on chiller top
      items.push({ d: uvEllipseD(U(cu), V(cv), 36.4, 0.055, 0.055, 14), fill: PAL.anodizedDark, stroke: PAL.anodizedTrim, w: 0.55 });
      line(items, [U(cu - 0.04), V(cv), 36.5], [U(cu + 0.04), V(cv), 36.5], PAL.aluminum, 0.55);
      line(items, [U(cu), V(cv - 0.04), 36.5], [U(cu), V(cv + 0.04), 36.5], PAL.aluminum, 0.55);
    }
  }
  // Chilled-water header pipes connecting chiller rows
  line(items, [U(0.20), V(0.40), 33.2], [U(0.58), V(0.40), 33.2], PAL.cyanGlass, 1.3);
  line(items, [U(0.20), V(0.43), 32.2], [U(0.58), V(0.43), 32.2], PAL.aluminum, 1.0);
  // Rooftop high-speed microwave / fiber telemetry mast
  line(items, [U(0.16), V(0.16), 30.7], [U(0.16), V(0.16), 44.0], PAL.aluminum, 1.1);
  const beacon = P(U(0.16), V(0.16), 44.5);
  items.push({ d: circleD(beacon[0], beacon[1], 1.3), fill: PAL.cyanCore, stroke: PAL.cyanGlow, w: 0.5 });

  // === FRONT SECURITY FENCE, GUARD KIOSK & BARRIER GATE ===
  box(items, U(0.74), V(0.78), U(0.88), V(0.90), 0.3, 8.2, PAL.anodized, { edge: PAL.aluminum, w: 0.65 });
  face(items, [U(0.755), V(0.904), 3.4, U(0.865), V(0.904), 3.4, U(0.865), V(0.904), 6.8, U(0.755), V(0.904), 6.8], PAL.cyanGlow);
  line(items, [U(0.50), V(0.88), 3.2], [U(0.74), V(0.88), 3.2], PAL.whitePure, 1.8);
  line(items, [U(0.54), V(0.88), 3.2], [U(0.59), V(0.88), 3.2], PAL.hazardRed, 1.8);
  line(items, [U(0.64), V(0.88), 3.2], [U(0.69), V(0.88), 3.2], PAL.hazardRed, 1.8);
  for (let i = 0; i <= 4; i++) {
    const tu = lerp(0.05, 0.48, i / 4);
    line(items, [U(tu), V(0.95), 0.2], [U(tu), V(0.95), 6.0], PAL.anodizedTrim, 0.85);
  }
  line(items, [U(0.05), V(0.95), 5.6], [U(0.48), V(0.95), 5.6], PAL.aluminum, 0.8);
  line(items, [U(0.05), V(0.95), 3.0], [U(0.48), V(0.95), 3.0], PAL.anodizedTrim, 0.65);
  for (let i = 0; i <= 4; i++) {
    const tv = lerp(0.06, 0.94, i / 4);
    line(items, [U(0.95), V(tv), 0.2], [U(0.95), V(tv), 6.0], PAL.anodizedTrim, 0.85);
  }
  line(items, [U(0.95), V(0.06), 5.6], [U(0.95), V(0.94), 5.6], PAL.aluminum, 0.8);
}

/* ============================================================================================== *
 * 4. ASTRONOMICAL OBSERVATORY (`observatory`, 2x2)
 * Crisp white hilltop astronomical observatory with ribbed hemispherical dome,
 * dark telescope slit shutter, cylindrical observation drum & starlight stone terrace.
 * ============================================================================================== */
function buildObservatory(items, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.hillGrass, shade(PAL.hillGrass, 0.66));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Hilltop stone retaining plinth & elevated starlight stone terrace
  contactShadow(items, U(0.07), V(0.07), U(0.93), V(0.93), 0.16, 0.04);
  box(items, U(0.07), V(0.07), U(0.93), V(0.93), 0.2, 5.2, PAL.starlightStone, { edge: shade(PAL.starlightStone, 0.50), w: 0.8 });
  face(items, [U(0.10), V(0.10), 5.35, U(0.90), V(0.10), 5.35, U(0.90), V(0.90), 5.35, U(0.10), V(0.90), 5.35], PAL.starlightLight, shade(PAL.starlightStone, 0.62), 0.65);

  // Inlaid golden celestial meridian ring & star compass on front terrace
  items.push({ d: uvEllipseD(U(0.74), V(0.74), 5.45, 0.14, 0.14, 18), fill: PAL.starlightStone, stroke: PAL.gold, w: 0.75 });
  line(items, [U(0.64), V(0.74), 5.5], [U(0.84), V(0.74), 5.5], PAL.gold, 0.7);
  line(items, [U(0.74), V(0.64), 5.5], [U(0.74), V(0.84), 5.5], PAL.gold, 0.7);

  // Rear hilltop conifers flanking the back of the terrace
  isoTree(items, U(0.10), V(0.12), 5.3, 0.78, true, r);
  isoTree(items, U(0.86), V(0.14), 5.3, 0.76, true, r);

  // === ASTRONOMERS' CONTROL & ARCHIVE ANNEX ===
  box(items, U(0.14), V(0.14), U(0.46), V(0.44), 5.3, 18.8, PAL.white, { edge: shade(PAL.aluminum, 0.52) });
  windowGrid(items, U(0.14), V(0.14), U(0.46), V(0.44), 8.5, 16.5, 2, 2, 1, r, {
    glassL: PAL.telescopeBlue, glassR: PAL.glass, lit: PAL.litWarm, litP: 0.45, trim: PAL.whitePure,
  });
  roofDeck(items, U(0.14), V(0.14), U(0.46), V(0.44), 18.8, PAL.white, PAL.aluminum, 1.5);
  line(items, [U(0.22), V(0.22), 19.0], [U(0.22), V(0.22), 30.0], PAL.aluminum, 0.95);
  line(items, [U(0.18), V(0.22), 27.5], [U(0.26), V(0.22), 27.5], PAL.aluminum, 0.75);

  // === CYLINDRICAL OBSERVATION DRUM ===
  const cu = U(0.48);
  const cv = V(0.48);
  const drumR = 0.44;
  items.push({ d: uvEllipseD(cu + 0.03, cv + 0.03, 5.4, drumR * 1.12, drumR * 1.12, 20), fill: 'rgba(20,28,38,0.22)' });
  cyl(items, cu, cv, drumR * 1.07, 5.3, 8.2, PAL.starlightLight, drumR * 1.04, { w: 0.7 });
  cyl(items, cu, cv, drumR, 8.2, 27.2, PAL.whitePure, drumR, { leftK: 0.84, rightK: 0.97, w: 0.75 });
  for (let deg = -30; deg <= 120; deg += 30) {
    const rad = (deg * Math.PI) / 180;
    const fu = cu + drumR * Math.cos(rad);
    const fv = cv + drumR * Math.sin(rad);
    line(items, [fu, fv, 8.5], [fu, fv, 26.8], PAL.aluminum, 0.65);
  }
  // Upper exterior steel observation catwalk gallery ring & handrail stanchions
  cyl(items, cu, cv, drumR * 1.11, 24.0, 25.4, PAL.anodizedTrim, drumR * 1.11, { top: false, w: 0.65 });
  items.push({ d: uvEllipseD(cu, cv, 27.2, drumR * 1.11, drumR * 1.11, 22), fill: 'none', stroke: PAL.anodizedTrim, w: 0.65 });
  for (let deg = -30; deg <= 120; deg += 30) {
    const rad = (deg * Math.PI) / 180;
    line(items, [cu + drumR * 1.10 * Math.cos(rad), cv + drumR * 1.10 * Math.sin(rad), 25.4],
      [cu + drumR * 1.10 * Math.cos(rad), cv + drumR * 1.10 * Math.sin(rad), 27.2], PAL.anodizedTrim, 0.55);
  }
  // Dark steel rotating azimuth dome-track collar
  cyl(items, cu, cv, drumR * 1.01, 27.2, 29.8, PAL.anodized, drumR * 0.99, { top: false, w: 0.75 });
  // Astronomers' entry door on drum face
  face(items, [
    cu + drumR * 0.56, cv + drumR * 0.74, 8.2,
    cu + drumR * 0.74, cv + drumR * 0.56, 8.2,
    cu + drumR * 0.74, cv + drumR * 0.56, 15.8,
    cu + drumR * 0.56, cv + drumR * 0.74, 15.8,
  ], PAL.telescopeBlue, PAL.aluminum, 0.75);

  // === RIBBED HEMISPHERICAL OBSERVATORY DOME ===
  const domeR = drumR * 0.98;
  const domeBaseZ = 29.8;
  const domeH = 28.5;
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const a0 = t0 * (Math.PI * 0.49);
    const a1 = t1 * (Math.PI * 0.49);
    const r0 = domeR * Math.cos(a0);
    const r1 = Math.max(0.03, domeR * Math.cos(a1));
    const zz0 = domeBaseZ + domeH * Math.sin(a0);
    const zz1 = domeBaseZ + domeH * Math.sin(a1);
    cyl(items, cu, cv, r0, zz0, zz1, shade(PAL.whitePure, 0.94 + t0 * 0.08), r1, {
      top: i === steps - 1,
      leftK: 0.85,
      rightK: 0.99,
      edge: '#b8c4d1',
      w: 0.6,
    });
  }

  for (const deg of [-35, -10, 80, 110]) {
    const rad = (deg * Math.PI) / 180;
    const ribPts = [];
    for (let s = 0; s <= 7; s++) {
      const a = (s / 7) * (Math.PI * 0.49);
      const rr = domeR * Math.cos(a);
      const zz = domeBaseZ + domeH * Math.sin(a);
      ribPts.push(P(cu + rr * Math.cos(rad), cv + rr * Math.sin(rad), zz));
    }
    let ribD = 'M' + f1(ribPts[0][0]) + ' ' + f1(ribPts[0][1]);
    for (let s = 1; s < ribPts.length; s++) ribD += 'L' + f1(ribPts[s][0]) + ' ' + f1(ribPts[s][1]);
    items.push({ d: ribD, stroke: '#9aa8b8', w: 0.75 });
  }

  // === DARK TELESCOPE SLIT SHUTTER & OPTICAL TELESCOPE TUBE ===
  const slitL = [];
  const slitR = [];
  const aLeft = (48 * Math.PI) / 180;
  const aRight = (18 * Math.PI) / 180;
  for (let s = 0; s <= 7; s++) {
    const a = (s / 7) * (Math.PI * 0.48);
    const rr = domeR * Math.cos(a) * 1.015;
    const zz = domeBaseZ + domeH * Math.sin(a);
    slitL.push(P(cu + rr * Math.cos(aLeft), cv + rr * Math.sin(aLeft), zz));
    slitR.push(P(cu + rr * Math.cos(aRight), cv + rr * Math.sin(aRight), zz));
  }
  const slitPoly = [...slitL, ...slitR.slice().reverse()];
  items.push({ d: polyD(slitPoly), fill: PAL.nightSlit, stroke: PAL.anodizedTrim, w: 0.9 });

  let railLD = 'M' + f1(slitL[0][0]) + ' ' + f1(slitL[0][1]);
  let railRD = 'M' + f1(slitR[0][0]) + ' ' + f1(slitR[0][1]);
  for (let s = 1; s < slitL.length; s++) {
    railLD += 'L' + f1(slitL[s][0]) + ' ' + f1(slitL[s][1]);
    railRD += 'L' + f1(slitR[s][0]) + ' ' + f1(slitR[s][1]);
  }
  items.push({ d: railLD, stroke: PAL.whitePure, w: 1.3 });
  items.push({ d: railRD, stroke: PAL.whitePure, w: 1.3 });

  const midRad = (33 * Math.PI) / 180;
  const scopeBase = [cu + domeR * 0.45 * Math.cos(midRad), cv + domeR * 0.45 * Math.sin(midRad), domeBaseZ + 12.5];
  const scopeTip = [cu + domeR * 1.12 * Math.cos(midRad), cv + domeR * 1.12 * Math.sin(midRad), domeBaseZ + 25.5];
  line(items, scopeBase, scopeTip, PAL.telescopeBlue, 3.6);
  line(items, scopeBase, scopeTip, PAL.aluminum, 1.0);
  const lensPt = P(scopeTip[0], scopeTip[1], scopeTip[2]);
  items.push({ d: circleD(lensPt[0], lensPt[1], 2.1), fill: PAL.cyanGlow, stroke: PAL.gold, w: 0.75 });

  // === FRONT STARLIGHT TERRACE STAIRS, BALUSTRADE & VIEWING ELEMENTS ===
  box(items, U(0.64), V(0.92), U(0.84), V(0.97), 0.2, 1.8, PAL.starlightLight, { w: 0.55 });
  box(items, U(0.64), V(0.89), U(0.84), V(0.94), 1.8, 3.5, PAL.starlightLight, { w: 0.55 });
  box(items, U(0.10), V(0.89), U(0.58), V(0.92), 5.3, 7.6, PAL.white, { w: 0.55 });
  const tu = U(0.76), tv = V(0.70);
  line(items, [tu - 0.03, tv + 0.03, 5.4], [tu, tv, 9.5], PAL.anodized, 0.75);
  line(items, [tu + 0.03, tv - 0.03, 5.4], [tu, tv, 9.5], PAL.anodized, 0.75);
  line(items, [tu - 0.04, tv - 0.01, 9.0], [tu + 0.05, tv + 0.02, 11.4], PAL.gold, 1.3);
  isoTree(items, U(0.15), V(0.82), 5.3, 0.72, true, r);
}

/** Map of tech_edu building ID -> scene builder function. */

/* ============================================================================================== *
 * Building 5: AI Compute Data Center (`ai_data_center`, 2x2) — Age VI
 * Dark titanium server halls, vertical cyan/violet optical fins, rooftop liquid-cooling towers.
 * ============================================================================================== */
function buildAiDataCenter(items, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, '#1e293b', '#06b6d4');
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Dark titanium plinth apron & glowing fiber conduit perimeter
  face(items, [U(0.05), V(0.05), 0.22, U(0.95), V(0.05), 0.22, U(0.95), V(0.95), 0.22, U(0.05), V(0.95), 0.22], '#141821', '#334155', 0.65);
  line(items, [U(0.08), V(0.91), 0.28], [U(0.91), V(0.91), 0.28], '#06b6d4', 1.0);
  line(items, [U(0.91), V(0.08), 0.28], [U(0.91), V(0.91), 0.28], '#8b5cf6', 1.0);
  contactShadow(items, U(0.10), V(0.10), U(0.86), V(0.84), 0.24, 0.045);

  // Twin dark-titanium neural compute server halls (back wing & front-left wing)
  box(items, U(0.12), V(0.12), U(0.84), V(0.46), 0.3, 36.0, '#1e293b', { edge: '#0f172a', w: 0.85 });
  box(items, U(0.12), V(0.50), U(0.68), V(0.82), 0.3, 31.0, '#273244', { edge: '#0f172a', w: 0.85 });

  // Central photonic interconnect bridge linking the twin server halls
  box(items, U(0.24), V(0.44), U(0.56), V(0.52), 14.0, 26.0, '#334155', { edge: '#06b6d4', w: 0.7 });
  band(items, U(0.238), V(0.438), U(0.562), V(0.522), 18.0, 20.5, '#06b6d4');

  // Vertical electric-cyan & neural-violet optical fins along both facades
  for (let i = 0; i < 6; i++) {
    const fu = lerp(U(0.16), U(0.64), i / 5);
    const col = i % 2 === 0 ? '#22d3ee' : '#8b5cf6';
    line(items, [fu, V(0.825), 4.0], [fu, V(0.825), 29.0], col, 1.45);
    const fu2 = lerp(U(0.18), U(0.80), i / 5);
    line(items, [fu2, V(0.465), 26.0], [fu2, V(0.465), 34.5], col, 1.1);
  }
  for (let i = 0; i < 4; i++) {
    const fv1 = lerp(V(0.16), V(0.42), i / 3);
    const fv2 = lerp(V(0.54), V(0.78), i / 3);
    const col = i % 2 === 0 ? '#06b6d4' : '#a78bfa';
    line(items, [U(0.845), fv1, 4.0], [U(0.845), fv1, 34.0], col, 1.45);
    line(items, [U(0.685), fv2, 4.0], [U(0.685), fv2, 29.0], col, 1.35);
  }

  // Brushed titanium roof trim & horizontal neural crown band
  band(items, U(0.118), V(0.118), U(0.842), V(0.462), 33.2, 35.0, '#cbd5e1');
  band(items, U(0.118), V(0.498), U(0.682), V(0.822), 28.4, 30.0, '#cbd5e1');

  // Rooftop liquid-cooling towers (3 cylindrical cryo-chillers with cyan rings)
  for (let i = 0; i < 3; i++) {
    const cu = lerp(U(0.24), U(0.72), i / 2);
    const cv = V(0.29);
    cyl(items, cu, cv, 0.11, 36.0, 47.5, '#94a3b8', 0.095, { w: 0.65 });
    items.push({ d: uvEllipseD(cu, cv, 47.6, 0.088, 0.088, 16), fill: '#0f172a', stroke: '#22d3ee', w: 0.8 });
    items.push({ d: uvEllipseD(cu, cv, 42.0, 0.105, 0.105, 16), fill: 'none', stroke: '#06b6d4', w: 0.7 });
  }

  // Secondary rooftop quantum radiator array on front hall
  for (let i = 0; i < 3; i++) {
    const ru0 = lerp(U(0.18), U(0.52), i / 2);
    box(items, ru0, V(0.56), ru0 + 0.13, V(0.76), 31.0, 35.5, '#cbd5e1', { edge: '#06b6d4', w: 0.55 });
  }

  // Front-right autonomous power substation pod with glowing status core
  box(items, U(0.73), V(0.56), U(0.89), V(0.80), 0.3, 14.5, '#334155', { edge: '#0f172a', w: 0.7 });
  band(items, U(0.728), V(0.558), U(0.892), V(0.802), 8.5, 10.4, '#8b5cf6');
  const coreZ = 14.5 + (r() > 0.5 ? 2.5 : 2.0);
  cyl(items, U(0.81), V(0.68), 0.05, 14.5, coreZ, '#22d3ee', 0.04, { w: 0.5 });
}

const BUILDERS = Object.freeze({
  university: buildUniversity,
  science_lab: buildScienceLab,
  data_center: buildDataCenter,
  observatory: buildObservatory,
  ai_data_center: buildAiDataCenter,
});

/* ============================================================================================== *
 * Public Scene, SVG Export, Drawing & Sprite Cache API
 * ============================================================================================== */

/**
 * Build the deterministic isometric SVG scene for a Tech, Research & Education building.
 * @param {string} id one of TECH_EDU_IDS
 * @returns {{id:string,w:number,h:number,ax:number,ay:number,items:object[]}|null}
 */
export function techEduSvgScene(id) {
  if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(BUILDERS, id)) return null;
  const meta = TECH_EDU_META[id];
  const idx = TECH_EDU_IDS.indexOf(id);
  const r = texRng(7400 + idx * 193);
  const items = [];
  BUILDERS[id](items, r);
  const fw = meta.w;
  const fh = meta.h;
  const w = (fw + fh) * HALF_W;
  const h = (fw + fh) * HALF_H + TALL;
  const ax = fw * HALF_W;
  const ay = (fw + fh - 1) * HALF_H + TALL;
  return { id, w, h, ax, ay, items };
}

/**
 * Render a Tech, Research & Education building into a standalone pure-vector `<svg>` string.
 * Returns `''` for unknown IDs.
 * @param {string} id one of TECH_EDU_IDS
 * @returns {string}
 */
export function techEduSvgString(id) {
  const scene = techEduSvgScene(id);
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
export function techEduSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/**
 * Draw a Tech, Research & Education scene onto a sprite 2D context (origin = anchor).
 * Returns false without Path2D/document or invalid scene.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{w:number,h:number,ax:number,ay:number,items:object[]}|null} scene
 * @returns {boolean}
 */
export function drawTechEduScene(ctx, scene) {
  if (!techEduSvgReady() || !scene) return false;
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

/** Cached vector sprites keyed by building ID. */
const spriteCache = new Map();

/**
 * Build or fetch the cached synchronous vector sprite (`makeSprite` + `Path2D`) for a `tech_edu` building.
 * Returns null when Path2D/document is unavailable or id is unknown.
 * @param {string} id one of TECH_EDU_IDS
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function getTechEduSprite(id) {
  if (!techEduSvgReady()) return null;
  if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(BUILDERS, id)) return null;
  let sp = spriteCache.get(id);
  if (sp === undefined) {
    const scene = techEduSvgScene(id);
    if (!scene) return null;
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawTechEduScene(ctx, scene));
    spriteCache.set(id, sp);
  }
  return sp;
}

/** Clear the cached Tech, Research & Education sprites. */
export function clearTechEduSprites() {
  spriteCache.clear();
}

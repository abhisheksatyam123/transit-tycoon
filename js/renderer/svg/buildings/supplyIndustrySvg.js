/**
 * Pure-code isometric SVG assets for all 22 Modern Supply-Chain Industries, Mines, Farms, Fuel,
 * & Utility Buildings (render-only module).
 *
 * Every building is authored as an isometric scene in tile/sprite space (origin = tile centre,
 * HALF_W = 32, HALF_H = 16, y up = negative) and rasterised synchronously with `new Path2D(d)`
 * into an offscreen sprite canvas (`sprites/canvas.js` makeSprite) — matching `svg/industrySvg.js`.
 * No raster images, no <img> decoding, no per-frame path building.
 */
import { HALF_W, HALF_H, TILE_W, TILE_H } from '../../iso.js';
import { makeSprite, texRng } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';

/** Tallest sprite headroom above the tile diamond (fits tall stacks, flare, pylons, water tower). */
export const TALL = 104;

/** SVG coordinate rounding to 0.1px for compact, deterministic path strings. */
const f1 = (n) => Math.round(n * 10) / 10;

/** Deterministic string hash for PRNG seeding. */
function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Project a tile-space point (u along +x, v along +y, z up in px) to sprite px. */
function P(u, v, z = 0) { return [(u - v) * HALF_W, (u + v) * HALF_H - z]; }

/** Path data for a closed polygon given as [x, y] pairs. */
function polyD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  return d + 'Z';
}

/** Path data for a closed polygon in tile space (flat [u, v, z, ...]). */
function tileD(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 3) pts.push(P(flat[i], flat[i + 1], flat[i + 2]));
  return polyD(pts);
}

/** Filled face with optional crisp outline. */
function face(items, flat, fill, outline = null, w = 0.85) {
  const d = tileD(flat);
  if (outline) items.push({ d, fill, stroke: outline, w });
  else items.push({ d, fill });
}

/** Stroked tile-space line segment (legs, braces, pipes, wires). */
function line(items, a, b, stroke, w = 1.0) {
  const p = P(a[0], a[1], a[2]), q = P(b[0], b[1], b[2]);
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

/** Face transform matrices for left (v = v1) and right (u = u1) faces. */
function faceMats(u0, v0, u1, v1) {
  return {
    left: [HALF_W, HALF_H, 0, -1, (u0 - v1) * HALF_W, (u0 + v1) * HALF_H],
    right: [-HALF_W, HALF_H, 0, -1, (u1 - v0) * HALF_W, (u1 + v0) * HALF_H],
  };
}

/** Ellipse path in a plane of constant z (u-v plane). */
function uvEllipseD(u, v, z, rx, ry = rx, n = 20) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u + rx * Math.cos(t), v + ry * Math.sin(t), z));
  }
  return polyD(pts);
}

/** Ellipse path in a plane of constant v (u-z plane). */
function uEllipseD(u, v, z, ru, rz, n = 18) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u + ru * Math.cos(t), v, z + rz * Math.sin(t)));
  }
  return polyD(pts);
}

/** Ellipse path in a plane of constant u (v-z plane). */
function vEllipseD(u, v, z, rv, rz, n = 18) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u, v + rv * Math.cos(t), z + rz * Math.sin(t)));
  }
  return polyD(pts);
}

/** Circle in screen-aligned u-z plane, radius in px. */
function discD(u, v, z, r) {
  return uEllipseD(u, v, z, r / HALF_W, r);
}

/** Screen-space circle polygon centered at projected P(u, v, z). */
function screenCircleD(u, v, z, rPx, n = 22) {
  const [cx, cy] = P(u, v, z);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push([cx + rPx * Math.cos(t), cy + rPx * Math.sin(t)]);
  }
  return polyD(pts);
}

/** Standard ground diamond + subtle inner apron pad. */
function pad(items, ground, apron = null) {
  face(items, [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], ground, shade(ground, 0.8), 0.75);
  const ap = apron || shade(ground, 1.05);
  face(items, [-0.44, -0.44, 0.05, 0.44, -0.44, 0.05, 0.44, 0.44, 0.05, -0.44, 0.44, 0.05], ap, shade(ap, 0.86), 0.55);
}

/** Flat-shaded isometric box: left dark (0.72), right mid (0.88), top light (1.14), crisp 1px outline. */
function box(items, u0, v0, u1, v1, z0, z1, color, topColor = null, w = 0.85) {
  const e = shade(color, 0.42);
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, 0.72), e, w);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, 0.88), e, w);
  face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], topColor || shade(color, 1.14), e, w);
}

/** Pitched gable roof over a box footprint. */
function gable(items, u0, v0, u1, v1, z, rh, ridge, color) {
  const e = shade(color, 0.36);
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [u0, v0, z, u1, v0, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 0.98), e);
    face(items, [u1, v0, z, u1, vm, z + rh, u1, v1, z], shade(color, 0.82), e);
    face(items, [u0, v1, z, u1, v1, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 0.70), e);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [u0, v0, z, u0, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 0.70), e);
    face(items, [u0, v1, z, um, v1, z + rh, u1, v1, z], shade(color, 0.80), e);
    face(items, [u1, v0, z, u1, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 0.96), e);
  }
}

/** Vertical cylinder / truncated cone with dark left half, lit right half, and top cap. */
function cyl(items, u, v, r, z0, z1, color, rt = r) {
  const e = shade(color, 0.40);
  const arc = (a0, a1, radius, z) => {
    const out = [];
    for (let i = 0; i <= 8; i++) {
      const t = (a0 + (a1 - a0) * (i / 8)) * Math.PI / 180;
      out.push(u + radius * Math.cos(t), v + radius * Math.sin(t), z);
    }
    return out;
  };
  const rb = arc(-45, 45, r, z0), rt2 = arc(45, -45, rt, z1);
  face(items, [...rb, ...rt2], shade(color, 0.90), e);
  const lb = arc(45, 135, r, z0), lt = arc(135, 45, rt, z1);
  face(items, [...lb, ...lt], shade(color, 0.68), e);
  items.push({ d: uvEllipseD(u, v, z1, rt), fill: shade(color, 1.18), stroke: e, w: 0.8 });
}

/** Horizontal ring band on a cylinder (rim, walkway, hazard collar). */
function cylBand(items, u, v, r, z, color) {
  items.push({ d: uvEllipseD(u, v, z, r), fill: shade(color, 1.05), stroke: shade(color, 0.42), w: 0.75 });
}

/** Painted stripe band around the visible front arc of a cylinder (no top cap). */
function cylStripe(items, u, v, r0, z0, z1, color, r1 = r0) {
  const e = shade(color, 0.45);
  const arc = (a0, a1, radius, z) => {
    const out = [];
    for (let i = 0; i <= 6; i++) {
      const t = (a0 + (a1 - a0) * (i / 6)) * Math.PI / 180;
      out.push(u + radius * Math.cos(t), v + radius * Math.sin(t), z);
    }
    return out;
  };
  face(items, [...arc(-45, 45, r0, z0), ...arc(45, -45, r1, z1)], shade(color, 0.96), e, 0.65);
  face(items, [...arc(45, 135, r0, z0), ...arc(135, 45, r1, z1)], shade(color, 0.74), e, 0.65);
}

/** Faceted mound of bulk material (ore, coal, aggregate). */
function mound(items, r, u, v, rad, h, color) {
  const e = shade(color, 0.44);
  const jx = (r() - 0.5) * rad * 0.22;
  const jy = (r() - 0.5) * rad * 0.16;
  const hh = h * (0.88 + 0.24 * r());
  const cu = u + jx, cv = v + jy;
  const L = [u - rad, v], R = [u + rad, v], F = [u, v + rad * 0.82], B = [u, v - rad * 0.82];
  items.push({ d: uvEllipseD(u, v + rad * 0.05, 0.3, rad * 1.02, rad * 0.78), fill: shade(color, 0.42) });
  face(items, [B[0], B[1], 0.3, R[0], R[1], 0.3, cu, cv, hh], shade(color, 0.62), e, 0.6);
  face(items, [B[0], B[1], 0.3, L[0], L[1], 0.3, cu, cv, hh], shade(color, 0.52), e, 0.6);
  face(items, [L[0], L[1], 0.3, F[0], F[1], 0.3, cu, cv, hh], shade(color, 0.82), e, 0.6);
  face(items, [F[0], F[1], 0.3, R[0], R[1], 0.3, cu, cv, hh], shade(color, 1.08), e, 0.6);
  for (let i = 0; i < 3; i++) {
    const a = (0.35 + i * 0.9 + r() * 0.3) % Math.PI;
    const lu = u + Math.cos(a) * rad * 0.92, lv = v + Math.sin(a) * rad * 0.68;
    const lr = rad * (0.15 + r() * 0.07);
    items.push({ d: uvEllipseD(lu, lv, 0.3, lr, lr * 0.7), fill: shade(color, i % 2 ? 1.12 : 0.94), stroke: e, w: 0.5 });
  }
}

/** Window grid on left and right visible faces of a box. */
function windowGrid(items, u0, v0, u1, v1, z0, z1, cols, rows, r, opts = {}) {
  const M = faceMats(u0, v0, u1, v1);
  const lit = opts.lit || '#f0c579';
  const dark = opts.dark || '#3a4b5c';
  const darkR = opts.darkR || '#4b6074';
  const ww = opts.ww || 0.068;
  const usable = Math.max(3, z1 - z0);
  const rowH = usable / rows;
  const wh = Math.min(opts.wh || 3.2, rowH * 0.56);
  const doLeft = opts.left !== false;
  const doRight = opts.right !== false;
  for (let row = 0; row < rows; row++) {
    const zb = z0 + 1.0 + row * rowH;
    for (let c = 0; c < cols; c++) {
      const t = (c + 0.5) / cols;
      const litHere = r() < (opts.litChance ?? 0.2);
      if (doLeft) {
        items.push({
          d: roundRectD((u1 - u0) * (0.09 + 0.82 * t) - ww / 2, zb, ww, wh, 0.01, 0.5),
          fill: litHere ? lit : dark, m: M.left,
        });
      }
      if (doRight) {
        items.push({
          d: roundRectD((v1 - v0) * (0.09 + 0.82 * t) - ww / 2, zb, ww, wh, 0.01, 0.5),
          fill: litHere ? lit : darkR, m: M.right,
        });
      }
    }
  }
}

/** Northlight sawtooth factory roof. */
function sawtooth(items, u0, v0, u1, v1, z, teeth, rise, roofColor, glass = '#cfe5ee') {
  const du = (u1 - u0) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = u0 + i * du;
    face(items, [a, v0, z, a, v1, z, a, v1, z + rise, a, v0, z + rise], glass, shade(glass, 0.55), 0.7);
    face(items, [a + du, v0, z, a + du, v1, z, a, v1, z + rise, a, v0, z + rise], shade(roofColor, i % 2 ? 0.78 : 0.72), shade(roofColor, 0.36), 0.8);
    face(items, [a, v1, z, a + du, v1, z, a, v1, z + rise], shade(roofColor, 0.64), shade(roofColor, 0.36), 0.7);
  }
}

/** Corrugated roll-up bay door on left (v = fixed) or right (u = fixed) face. */
function rollDoor(items, side, fixed, a0, a1, z0, z1, doorColor = '#b7bec6', openFrac = 0) {
  const dark = '#242b33';
  const outline = '#3a424c';
  const zSplit = z0 + (z1 - z0) * openFrac;
  if (side === 'left') {
    if (openFrac > 0) face(items, [a0, fixed, z0, a1, fixed, z0, a1, fixed, zSplit, a0, fixed, zSplit], dark, outline, 0.6);
    if (openFrac < 1) {
      face(items, [a0, fixed, zSplit, a1, fixed, zSplit, a1, fixed, z1, a0, fixed, z1], shade(doorColor, 0.82), outline, 0.65);
      for (let z = zSplit + 2; z < z1; z += 2.2) line(items, [a0, fixed, z], [a1, fixed, z], shade(doorColor, 0.55), 0.45);
    }
  } else {
    if (openFrac > 0) face(items, [fixed, a0, z0, fixed, a1, z0, fixed, a1, zSplit, fixed, a0, zSplit], dark, outline, 0.6);
    if (openFrac < 1) {
      face(items, [fixed, a0, zSplit, fixed, a1, zSplit, fixed, a1, z1, fixed, a0, z1], shade(doorColor, 0.94), outline, 0.65);
      for (let z = zSplit + 2; z < z1; z += 2.2) line(items, [fixed, a0, z], [fixed, a1, z], shade(doorColor, 0.62), 0.45);
    }
  }
}

/** Tiny isometric car for auto workshop lift & car factory staging lot. */
function miniCar(items, u, v, z, color, axis = 'u') {
  if (axis === 'u') {
    box(items, u - 0.08, v - 0.042, u + 0.08, v + 0.042, z, z + 2.6, color, null, 0.6);
    box(items, u - 0.045, v - 0.036, u + 0.04, v + 0.036, z + 2.6, z + 4.4, '#d9eef7', shade(color, 1.15), 0.55);
  } else {
    box(items, u - 0.042, v - 0.08, u + 0.042, v + 0.08, z, z + 2.6, color, null, 0.6);
    box(items, u - 0.036, v - 0.045, u + 0.036, v + 0.04, z + 2.6, z + 4.4, '#d9eef7', shade(color, 1.15), 0.55);
  }
}

/** Shared architectural palette harmonised with industrySvg.js. */
const PAL = {
  concrete: '#b5afa4',
  concreteLight: '#d2cdc2',
  concreteDark: '#8b867d',
  asphalt: '#686d73',
  steel: '#8f9aa4',
  steelLight: '#bac4cc',
  steelDark: '#5b656e',
  slate: '#47525e',
  brick: '#a85f49',
  barnRed: '#b23228',
  white: '#f2f3ef',
  cream: '#e6e2d6',
  glass: '#bfe1ee',
  glassDark: '#364d61',
  cyan: '#22d3ee',
  cyanGlow: '#67e8f9',
  skyBlue: '#38bdf8',
  waterBlue: '#2980b9',
  turquoise: '#2dd4bf',
  orange: '#ea7528',
  hazardRed: '#dc2626',
  yellow: '#eab308',
  ironOre: '#8c3b27',
  ironOreLight: '#b5543a',
  bauxite: '#c46f32',
  bauxiteLight: '#df9452',
  coal: '#343536',
  coalLight: '#525457',
  wheat: '#d9b44a',
  cropGreen: '#3f9142',
  flame: '#f97316',
  flameCore: '#fde047',
  slag: '#ef4444',
};

/**
 * Per-building isometric SVG scene builders (all 22 Supply-Chain & Utility buildings).
 * @type {Record<string, (items:object[], r:()=>number, variant:number)=>void>}
 */
const BUILDERS = {
  // ============================================================================
  // MANUFACTURING & LOGISTICS (9)
  // ============================================================================

  /** Garage bays + hydraulic car lift + rooftop wrench/tool sign. */
  auto_workshop(items, r, variant) {
    pad(items, '#777c82', '#898e94');
    // yellow bay apron guide lines
    line(items, [-0.34, 0.24, 0.1], [-0.34, 0.42, 0.1], PAL.yellow, 0.7);
    line(items, [-0.10, 0.24, 0.1], [-0.10, 0.42, 0.1], PAL.yellow, 0.7);
    line(items, [0.14, 0.24, 0.1], [0.14, 0.42, 0.1], PAL.yellow, 0.7);
    // main workshop building
    box(items, -0.42, -0.40, 0.20, 0.14, 0, 16, '#cfd4d8', '#b7bec4');
    // red-and-blue service fascia stripe
    face(items, [-0.42, 0.141, 13.5, 0.20, 0.141, 13.5, 0.20, 0.141, 15.8, -0.42, 0.141, 15.8], '#2563eb', '#1e40af', 0.6);
    face(items, [0.201, -0.40, 13.5, 0.201, 0.14, 13.5, 0.201, 0.14, 15.8, 0.201, -0.40, 15.8], '#3b82f6', '#1e40af', 0.6);
    // two garage bays on left face (one open showing interior, one half-open)
    rollDoor(items, 'left', 0.142, -0.36, -0.14, 0.2, 11.5, '#cbd5e1', 0.72);
    rollDoor(items, 'left', 0.142, -0.06, 0.14, 0.2, 11.5, '#cbd5e1', 0.35);
    // office door + window on right face
    face(items, [0.202, -0.30, 0.2, 0.202, -0.18, 0.2, 0.202, -0.18, 9.5, 0.202, -0.30, 9.5], PAL.glassDark, '#1e293b', 0.6);
    face(items, [0.202, -0.12, 4.5, 0.202, 0.08, 4.5, 0.202, 0.08, 10.5, 0.202, -0.12, 10.5], PAL.glass, '#334155', 0.65);
    // rooftop tool sign board with wrench emblem
    line(items, [-0.26, 0.04, 16], [-0.26, 0.04, 21], PAL.steelDark, 1.1);
    line(items, [0.06, 0.04, 16], [0.06, 0.04, 21], PAL.steelDark, 1.1);
    face(items, [-0.30, 0.04, 20, 0.10, 0.04, 20, 0.10, 0.04, 29, -0.30, 0.04, 29], '#1d4ed8', '#0f172a', 0.85);
    face(items, [-0.27, 0.045, 21, 0.07, 0.045, 21, 0.07, 0.045, 28, -0.27, 0.045, 28], PAL.yellow, '#b45309', 0.55);
    // silver wrench glyph across sign
    line(items, [-0.20, 0.05, 22.8], [0.0, 0.05, 26.2], '#334155', 2.0);
    items.push({ d: discD(-0.20, 0.05, 22.8, 1.8), fill: '#334155' });
    items.push({ d: discD(0.0, 0.05, 26.2, 2.0), fill: '#334155' });
    // outdoor hydraulic two-post car lift in front-right yard with elevated car
    const carCols = ['#dc2626', '#2563eb', '#16a34a', '#f59e0b'];
    const liftCarCol = carCols[(variant + 1) % carCols.length];
    box(items, 0.18, 0.12, 0.42, 0.36, 0.05, 1.0, '#94a3b8');
    line(items, [0.22, 0.14, 1.0], [0.22, 0.14, 13.5], '#dc2626', 1.8);
    line(items, [0.38, 0.30, 1.0], [0.38, 0.30, 13.5], '#dc2626', 1.8);
    line(items, [0.22, 0.14, 13.5], [0.38, 0.30, 13.5], '#b91c1c', 1.2);
    // lift platform arms + car suspended at z=6
    face(items, [0.21, 0.16, 5.8, 0.39, 0.16, 5.8, 0.39, 0.30, 5.8, 0.21, 0.30, 5.8], '#475569', '#1e293b', 0.6);
    miniCar(items, 0.30, 0.23, 6.0, liftCarCol, 'u');
    // tire stack & red tool chest beside bay
    cyl(items, -0.36, 0.32, 0.045, 0.1, 3.8, '#262626');
    box(items, -0.24, 0.28, -0.14, 0.36, 0.1, 4.2, '#dc2626');
  },

  /** Sawtooth assembly hall + finished car staging lot + smokestack. */
  car_factory(items, r, variant) {
    pad(items, '#878b8e', '#9ca0a4');
    // tall striped smokestack in back corner
    cyl(items, -0.34, -0.34, 0.09, 0.2, 54, '#a05a46', 0.065);
    cylStripe(items, -0.34, -0.34, 0.072, 44, 49, PAL.white, 0.070);
    cylStripe(items, -0.34, -0.34, 0.070, 49, 53, PAL.hazardRed, 0.066);
    cylBand(items, -0.34, -0.34, 0.068, 54, '#5b656e');
    // main sawtooth assembly hall
    box(items, -0.42, -0.28, 0.34, 0.10, 0, 18, '#6e7e8e');
    windowGrid(items, -0.42, -0.28, 0.34, 0.10, 5, 16, 5, 2, r, { litChance: 0.35, dark: '#2c3d4f', darkR: '#3b5066' });
    sawtooth(items, -0.43, -0.29, 0.35, 0.11, 18, 3, 8, PAL.slate, '#cde4ee');
    // assembly exit door
    rollDoor(items, 'left', 0.102, 0.08, 0.26, 0.2, 10, '#cbd5e1', 0.5);
    // finished car staging lot in foreground with painted stalls
    face(items, [-0.42, 0.16, 0.12, 0.42, 0.16, 0.12, 0.42, 0.44, 0.12, -0.42, 0.44, 0.12], '#5e646b', '#474c52', 0.6);
    for (let i = 0; i <= 4; i++) {
      const u = -0.36 + i * 0.18;
      line(items, [u, 0.20, 0.18], [u, 0.40, 0.18], '#e2e8f0', 0.55);
    }
    const palette = ['#dc2626', '#2563eb', '#f8fafc', '#eab308', '#16a34a'];
    for (let i = 0; i < 4; i++) {
      const u = -0.27 + i * 0.18;
      miniCar(items, u, 0.30, 0.25, palette[(i + variant) % palette.length], 'v');
    }
  },

  /** Clean orange-and-white processing hall + stainless silos + loading bay. */
  food_plant(items, r) {
    pad(items, '#c8c3b8', '#dcd8ce');
    // twin stainless steel ingredient silos in back-left
    cyl(items, -0.32, -0.24, 0.12, 0.2, 34, '#cfd6dc', 0.115);
    cyl(items, -0.32, -0.24, 0.115, 34, 38, '#dce2e8', 0.02);
    cyl(items, -0.10, -0.32, 0.105, 0.2, 30, '#c3cbd2', 0.10);
    cyl(items, -0.10, -0.32, 0.10, 30, 33.5, '#d4dce2', 0.02);
    // connecting stainless transfer pipe & catwalk
    line(items, [-0.32, -0.24, 28], [-0.10, -0.32, 28], '#64748b', 1.4);
    line(items, [-0.10, -0.32, 22], [0.04, -0.14, 18], '#94a3b8', 1.6);
    // clean white processing hall
    box(items, -0.28, -0.14, 0.34, 0.24, 0, 18, PAL.white, '#e9ebe6');
    // signature vibrant orange sanitary fascia band
    face(items, [-0.28, 0.241, 13.5, 0.34, 0.241, 13.5, 0.34, 0.241, 17.2, -0.28, 0.241, 17.2], shade(PAL.orange, 0.85), shade(PAL.orange, 0.45), 0.65);
    face(items, [0.341, -0.14, 13.5, 0.341, 0.24, 13.5, 0.341, 0.24, 17.2, 0.341, -0.14, 17.2], PAL.orange, shade(PAL.orange, 0.45), 0.65);
    // hygienic strip windows
    windowGrid(items, -0.28, -0.14, 0.34, 0.24, 5, 12, 4, 1, r, { litChance: 0.4, dark: '#547387', darkR: '#678ba1', wh: 3.4 });
    // rooftop refrigeration vents
    box(items, -0.14, -0.06, 0.06, 0.12, 18, 22, '#cbd5e1');
    cyl(items, 0.18, 0.04, 0.06, 18, 23, '#b8c2cc');
    // loading bay with orange canopy + shipping crates
    rollDoor(items, 'left', 0.242, 0.02, 0.24, 0.2, 10.5, '#e2e8f0', 0.4);
    face(items, [-0.02, 0.24, 11.2, 0.28, 0.24, 11.2, 0.28, 0.36, 9.6, -0.02, 0.36, 9.6], PAL.orange, shade(PAL.orange, 0.45), 0.7);
    box(items, -0.24, 0.30, -0.12, 0.40, 0.1, 4.2, '#e2b06b');
    box(items, -0.10, 0.32, 0.0, 0.40, 0.1, 3.4, '#d99a4e');
  },

  /** Twin arched glazed glasshouses with visible green crop rows inside. */
  greenhouse_farm(items, r) {
    pad(items, '#658f43', '#759f50');
    // small irrigation tank + utility shed at back corner
    cyl(items, 0.32, -0.34, 0.08, 0.1, 11, '#8fb8c9', 0.075);
    // helper to draw one arched glazed glasshouse with visible crop rows inside
    const drawHouse = (v0, v1) => {
      const u0 = -0.40, u1 = 0.28, vm = (v0 + v1) / 2;
      const baseH = 3.2, archH = 10.5;
      // soil floor inside glasshouse
      face(items, [u0 + 0.02, v0 + 0.02, 0.15, u1 - 0.02, v0 + 0.02, 0.15, u1 - 0.02, v1 - 0.02, 0.15, u0 + 0.02, v1 - 0.02, 0.15], '#5c4938');
      // 3 lush green crop rows visible inside
      for (let row = 0; row < 3; row++) {
        const rv = v0 + 0.055 + row * ((v1 - v0 - 0.11) / 2);
        box(items, u0 + 0.05, rv - 0.024, u1 - 0.05, rv + 0.024, 0.2, 3.6 + (row % 2) * 0.7, PAL.cropGreen, '#56b859', 0.45);
        for (let k = 0; k < 5; k++) {
          const ku = u0 + 0.09 + k * 0.12 + (r() - 0.5) * 0.02;
          items.push({ d: uvEllipseD(ku, rv, 4.2, 0.032, 0.022), fill: k % 2 ? '#62c466' : '#3a8c3d' });
        }
      }
      // low white concrete kneewalls
      face(items, [u0, v1, 0.1, u1, v1, 0.1, u1, v1, baseH, u0, v1, baseH], '#d7ddd8', '#7a8a82', 0.65);
      face(items, [u1, v0, 0.1, u1, v1, 0.1, u1, v1, baseH, u1, v0, baseH], '#e6ece7', '#7a8a82', 0.65);
      // arched glazed roof panels (faceted barrel vault with pale cyan glass tint)
      const segs = 5;
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI, a1 = ((s + 1) / segs) * Math.PI;
        const va = vm - Math.cos(a0) * ((v1 - v0) / 2), za = baseH + Math.sin(a0) * archH;
        const vb = vm - Math.cos(a1) * ((v1 - v0) / 2), zb = baseH + Math.sin(a1) * archH;
        const glassCol = s < 2 ? '#d8f1f8' : s === 2 ? '#eaf8fc' : '#b7dfec';
        face(items, [u0, va, za, u1, va, za, u1, vb, zb, u0, vb, zb], glassCol, '#648b9c', 0.6);
      }
      // arched ribs along length
      for (let i = 0; i <= 4; i++) {
        const ru = u0 + (u1 - u0) * (i / 4);
        for (let s = 0; s < segs; s++) {
          const a0 = (s / segs) * Math.PI, a1 = ((s + 1) / segs) * Math.PI;
          const va = vm - Math.cos(a0) * ((v1 - v0) / 2), za = baseH + Math.sin(a0) * archH;
          const vb = vm - Math.cos(a1) * ((v1 - v0) / 2), zb = baseH + Math.sin(a1) * archH;
          line(items, [ru, va, za], [ru, vb, zb], '#5b7c8a', i === 4 ? 0.9 : 0.6);
        }
      }
      // glazed front gable end + doorway
      const endPts = [];
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI;
        endPts.push(u1, vm - Math.cos(a) * ((v1 - v0) / 2), baseH + Math.sin(a) * archH);
      }
      endPts.push(u1, v1, baseH, u1, v0, baseH);
      face(items, endPts, '#cdebf5', '#5b7c8a', 0.7);
      // visible green crop peek inside doorway
      face(items, [u1 + 0.002, vm - 0.04, 0.2, u1 + 0.002, vm + 0.04, 0.2, u1 + 0.002, vm + 0.04, 7.5, u1 + 0.002, vm - 0.04, 7.5], '#4b9c4e', '#4c6d7a', 0.65);
    };
    drawHouse(-0.36, -0.04);
    drawHouse(0.06, 0.38);
  },

  /** Classic red barn + twin silver grain silos + golden wheat field. */
  grain_farm(items, r) {
    pad(items, '#7fa048', '#8eb054');
    // golden wheat field on right half
    face(items, [0.04, -0.44, 0.12, 0.46, -0.44, 0.12, 0.46, 0.44, 0.12, 0.04, 0.44, 0.12], PAL.wheat, '#a88832', 0.65);
    for (let u = 0.09; u <= 0.42; u += 0.08) line(items, [u, -0.40, 0.2], [u, 0.40, 0.2], '#b59438', 0.75);
    for (let i = 0; i < 14; i++) {
      const wu = 0.08 + r() * 0.34, wv = -0.38 + r() * 0.76;
      line(items, [wu, wv, 0.2], [wu, wv, 3.0], '#f0cf65', 0.75);
    }
    // wooden rail fence bordering the wheat field
    for (let i = 0; i <= 3; i++) line(items, [0.06 + i * 0.13, 0.44, 0.1], [0.06 + i * 0.13, 0.44, 3.2], '#7c5c38', 0.75);
    line(items, [0.06, 0.44, 2.4], [0.45, 0.44, 2.4], '#9c784c', 0.65);
    // twin silver galvanized grain silos behind the barn
    cyl(items, -0.34, -0.30, 0.12, 0.2, 34, '#cbd2d9', 0.115);
    cyl(items, -0.34, -0.30, 0.115, 34, 39, '#dce2e8', 0.02);
    cylBand(items, -0.34, -0.30, 0.118, 22, '#9aa4ae');
    cyl(items, -0.12, -0.34, 0.105, 0.2, 28, '#bcc5ce', 0.10);
    cyl(items, -0.12, -0.34, 0.10, 28, 32, '#d2dae2', 0.02);
    line(items, [-0.34, -0.30, 28], [-0.12, -0.34, 28], '#64748b', 1.0);
    // classic red barn with white trim & X-braced door
    box(items, -0.42, -0.10, -0.02, 0.34, 0, 14, PAL.barnRed);
    face(items, [-0.42, 0.341, 0, -0.02, 0.341, 0, -0.02, 0.341, 1.4, -0.42, 0.341, 1.4], PAL.white);
    face(items, [-0.30, 0.342, 0.2, -0.12, 0.342, 0.2, -0.12, 0.342, 9.2, -0.30, 0.342, 9.2], shade(PAL.barnRed, 0.62), PAL.white, 0.8);
    line(items, [-0.30, 0.343, 0.2], [-0.12, 0.343, 9.2], PAL.white, 0.8);
    line(items, [-0.30, 0.343, 9.2], [-0.12, 0.343, 0.2], PAL.white, 0.8);
    // hayloft window
    face(items, [-0.019, 0.06, 9.5, -0.019, 0.18, 9.5, -0.019, 0.18, 13.0, -0.019, 0.06, 13.0], '#3a221c', PAL.white, 0.65);
    gable(items, -0.45, -0.13, 0.01, 0.37, 14, 9.5, 'u', PAL.slate);
    // hay bales in front of barn
    items.push({ d: uvEllipseD(-0.36, 0.40, 1.8, 0.05, 0.04), fill: '#e0bc56', stroke: '#9e7e2a', w: 0.55 });
    items.push({ d: uvEllipseD(-0.26, 0.41, 1.8, 0.05, 0.04), fill: '#d4ae48', stroke: '#9e7e2a', w: 0.55 });
  },

  /** Large distribution hall with multi-bay truck docks, container stacks & yard markings. */
  logistics_hub(items, r, variant) {
    pad(items, '#6c7278', '#787f86');
    // yellow yard lane & dock markings
    line(items, [-0.42, 0.16, 0.1], [0.42, 0.16, 0.1], PAL.yellow, 0.75);
    for (let i = 0; i < 4; i++) {
      const u = -0.32 + i * 0.20;
      line(items, [u, 0.06, 0.1], [u, 0.22, 0.1], '#f8fafc', 0.6);
    }
    // large modern distribution hall
    box(items, -0.44, -0.42, 0.38, 0.04, 0, 17, '#dce2e8', '#c6ced6');
    // teal-blue corporate roofline trim band
    face(items, [-0.44, 0.041, 14.2, 0.38, 0.041, 14.2, 0.38, 0.041, 16.6, -0.44, 0.041, 16.6], '#0284c7', '#075985', 0.6);
    face(items, [0.381, -0.42, 14.2, 0.381, 0.04, 14.2, 0.381, 0.04, 16.6, 0.381, -0.42, 16.6], '#0ea5e9', '#075985', 0.6);
    // 4 multi-bay truck docks along front face
    for (let i = 0; i < 4; i++) {
      const u0 = -0.38 + i * 0.19;
      rollDoor(items, 'left', 0.042, u0, u0 + 0.13, 1.0, 9.5, '#94a3b8', i % 2 === 0 ? 0.6 : 0.0);
    }
    // cantilevered steel dock canopy
    face(items, [-0.42, 0.04, 10.6, 0.36, 0.04, 10.6, 0.36, 0.13, 9.6, -0.42, 0.13, 9.6], '#475569', '#1e293b', 0.7);
    // rooftop HVAC units
    box(items, -0.24, -0.28, -0.06, -0.14, 17, 20.5, '#94a3b8');
    box(items, 0.08, -0.28, 0.24, -0.14, 17, 20.5, '#94a3b8');
    // intermodal shipping container stacks in yard
    const cCols = ['#dc2626', '#1d4ed8', '#ea580c', '#15803d', '#0891b2'];
    box(items, -0.40, 0.24, -0.12, 0.38, 0.1, 6.2, cCols[variant % cCols.length]);
    box(items, -0.40, 0.24, -0.12, 0.38, 6.2, 12.2, cCols[(variant + 1) % cCols.length]);
    box(items, -0.06, 0.26, 0.22, 0.40, 0.1, 6.2, cCols[(variant + 2) % cCols.length]);
    // parked white delivery trailer at right dock
    box(items, 0.24, 0.14, 0.38, 0.38, 1.2, 8.0, PAL.white, '#e2e8f0', 0.7);
    box(items, 0.25, 0.38, 0.37, 0.45, 0.8, 6.5, '#0284c7', null, 0.65);
  },

  /** Ultra-clean white-and-cyan semiconductor fab with rooftop HEPA ducts & glowing blue cleanroom band. */
  electronics_fab(items, r) {
    pad(items, '#b8c3cc', '#cbd5de');
    // subtle cyan campus perimeter accents
    line(items, [-0.44, 0.44, 0.1], [0.44, 0.44, 0.1], '#38bdf8', 0.75);
    line(items, [0.44, -0.44, 0.1], [0.44, 0.44, 0.1], '#38bdf8', 0.75);
    // ultra-clean white fab main block
    box(items, -0.40, -0.36, 0.36, 0.32, 0, 21, '#f4f7fa', '#e5ecf2');
    // glowing cyan cleanroom window band wrapping both visible faces
    face(items, [-0.40, 0.321, 9.5, 0.36, 0.321, 9.5, 0.36, 0.321, 15.2, -0.40, 0.321, 15.2], '#0891b2', '#0e7490', 0.7);
    face(items, [-0.38, 0.322, 10.6, 0.34, 0.322, 10.6, 0.34, 0.322, 14.0, -0.38, 0.322, 14.0], PAL.cyanGlow);
    face(items, [0.361, -0.36, 9.5, 0.361, 0.32, 9.5, 0.361, 0.32, 15.2, 0.361, -0.36, 15.2], PAL.cyan, '#0e7490', 0.7);
    face(items, [0.362, -0.34, 10.6, 0.362, 0.30, 10.6, 0.362, 0.30, 14.0, 0.362, -0.34, 14.0], '#a5f3fc');
    // vertical cleanroom mullions
    for (let i = 1; i <= 4; i++) {
      const u = -0.40 + i * 0.152;
      line(items, [u, 0.323, 9.5], [u, 0.323, 15.2], '#0e7490', 0.65);
      const v = -0.36 + i * 0.136;
      line(items, [0.363, v, 9.5], [0.363, v, 15.2], '#0e7490', 0.65);
    }
    // rooftop HEPA air-handling units & silver ductwork
    box(items, -0.34, -0.28, -0.06, -0.04, 21, 27, '#d5dee6', '#eef4f8');
    box(items, 0.04, -0.28, 0.28, -0.06, 21, 26, '#cbd6e0', '#e8f0f6');
    // HEPA duct runs across roof
    box(items, -0.30, 0.04, 0.24, 0.14, 21, 24.5, '#b8c7d4');
    box(items, -0.06, -0.20, 0.04, 0.18, 21, 24.5, '#b8c7d4');
    // twin clean-gas scrubber cylinders on roof
    cyl(items, -0.26, 0.20, 0.055, 21, 31, '#dbe6ee', 0.05);
    cyl(items, -0.14, 0.20, 0.055, 21, 29, '#dbe6ee', 0.05);
    // glass airlock entrance canopy
    box(items, 0.06, 0.32, 0.28, 0.42, 0.1, 7.2, '#bae6fd', '#e0f2fe', 0.7);
  },

  /** Corrugated steel storage depot with roll-up dock doors & pallet yard. */
  warehouse(items, r) {
    pad(items, '#96928a', '#a9a59c');
    // corrugated steel depot body
    box(items, -0.42, -0.36, 0.34, 0.12, 0, 15, '#8c96a0');
    // vertical corrugated steel ribbing on both visible faces
    for (let u = -0.38; u <= 0.30; u += 0.075) line(items, [u, 0.121, 0.5], [u, 0.121, 14.5], '#646e78', 0.45);
    for (let v = -0.32; v <= 0.08; v += 0.08) line(items, [0.341, v, 0.5], [0.341, v, 14.5], '#707b86', 0.45);
    // shallow steel gable roof + skylight strip
    gable(items, -0.44, -0.38, 0.36, 0.14, 15, 6.5, 'u', '#5c6670');
    // raised loading dock apron & 3 roll-up doors
    box(items, -0.40, 0.12, 0.32, 0.19, 0.05, 2.0, PAL.concrete);
    for (let i = 0; i < 3; i++) {
      const u0 = -0.34 + i * 0.22;
      rollDoor(items, 'left', 0.122, u0, u0 + 0.15, 2.0, 10.5, '#cbd5e1', i === 1 ? 0.65 : 0.0);
    }
    // pallet yard in foreground with stacked boxes
    const pallets = [[-0.36, 0.26], [-0.16, 0.28], [0.04, 0.28]];
    for (let i = 0; i < pallets.length; i++) {
      const [pu, pv] = pallets[i];
      box(items, pu, pv, pu + 0.14, pv + 0.12, 0.1, 1.2, '#a9763f', null, 0.55);
      box(items, pu + 0.01, pv + 0.01, pu + 0.13, pv + 0.11, 1.2, 5.2 + (i % 2) * 2.2, i % 2 ? '#d4a36a' : '#c48f52', null, 0.6);
    }
    // small yellow forklift in front-right yard
    box(items, 0.24, 0.26, 0.34, 0.36, 0.4, 4.2, PAL.yellow, null, 0.6);
    line(items, [0.22, 0.28, 0.4], [0.22, 0.28, 7.5], '#334155', 1.1);
    line(items, [0.22, 0.34, 0.4], [0.22, 0.34, 7.5], '#334155', 1.1);
  },

  /** Dispatch center with wrap-around glass control room & delivery bay. */
  distribution_office(items, r) {
    pad(items, '#9fa5ab', '#b3b9bf');
    // lower concrete & brick dispatch base
    box(items, -0.38, -0.36, 0.28, 0.14, 0, 10, '#c6bfb2');
    rollDoor(items, 'left', 0.142, -0.30, -0.06, 0.2, 8.2, '#cbd5e1', 0.55);
    // cantilevered glass control room on upper floor
    box(items, -0.40, -0.38, 0.30, 0.16, 10, 19, '#5e6b78', '#8b97a4');
    face(items, [-0.40, 0.161, 11.2, 0.30, 0.161, 11.2, 0.30, 0.161, 17.6, -0.40, 0.161, 17.6], '#38bdf8', '#1e3a5f', 0.7);
    face(items, [0.301, -0.38, 11.2, 0.301, 0.16, 11.2, 0.301, 0.16, 17.6, 0.301, -0.38, 17.6], '#7dd3fc', '#1e3a5f', 0.7);
    for (let i = 1; i <= 3; i++) {
      line(items, [-0.40 + i * 0.175, 0.162, 11.2], [-0.40 + i * 0.175, 0.162, 17.6], '#1e3a5f', 0.6);
      line(items, [0.302, -0.38 + i * 0.135, 11.2], [0.302, -0.38 + i * 0.135, 17.6], '#1e3a5f', 0.6);
    }
    // rooftop communications mast & radar dish
    line(items, [-0.20, -0.20, 19], [-0.20, -0.20, 32], '#475569', 1.3);
    items.push({ d: discD(-0.20, -0.20, 29, 3.2), fill: '#e2e8f0', stroke: '#475569', w: 0.7 });
    // covered delivery bay canopy on front-right
    face(items, [0.02, 0.14, 9.5, 0.36, 0.14, 9.5, 0.36, 0.36, 8.8, 0.02, 0.36, 8.8], '#3b82f6', '#1e3a8a', 0.75);
    line(items, [0.34, 0.34, 0.1], [0.34, 0.34, 8.8], '#475569', 1.1);
    // white delivery van parked at bay
    box(items, 0.10, 0.22, 0.30, 0.34, 0.6, 5.4, PAL.white, '#f8fafc', 0.65);
    box(items, 0.24, 0.23, 0.30, 0.33, 2.8, 5.0, '#7dd3fc', null, 0.5);
    // parcel crates on left apron
    box(items, -0.34, 0.26, -0.22, 0.36, 0.1, 3.6, '#d4a36a');
    box(items, -0.20, 0.28, -0.10, 0.36, 0.1, 2.8, '#c48f52');
  },

  // ============================================================================
  // HEAVY EXTRACTION & SMELTING (6)
  // ============================================================================

  /** Rust-red open pit/ore pile + steel headframe + conveyor. */
  iron_mine(items, r) {
    pad(items, '#8a6c5a', '#7c5d4c');
    // rust-red open ore pit & heaped iron ore on right/front
    face(items, [-0.04, -0.14, 0.1, 0.42, -0.14, 0.1, 0.42, 0.38, 0.1, -0.04, 0.38, 0.1], '#6b3222', '#4d2216', 0.65);
    mound(items, r, 0.20, 0.18, 0.20, 11, PAL.ironOre);
    mound(items, r, 0.04, 0.30, 0.12, 6, PAL.ironOreLight);
    // hoist house at base of headframe
    box(items, -0.42, -0.14, -0.12, 0.14, 0, 11, '#7c6b60');
    gable(items, -0.44, -0.16, -0.10, 0.16, 11, 5, 'u', PAL.slate);
    // steel lattice headframe tower
    const apex = [-0.22, -0.24, 48];
    const legs = [[-0.36, -0.38], [-0.08, -0.38], [-0.36, -0.10], [-0.08, -0.10]];
    for (const [lu, lv] of legs) line(items, [lu, lv, 1], apex, '#444b52', 1.6);
    for (let i = 1; i <= 3; i++) {
      const k = i / 4;
      const u0 = -0.36 + (apex[0] + 0.36) * k, u1 = -0.08 + (apex[0] + 0.08) * k;
      const v0 = -0.38 + (apex[1] + 0.38) * k, v1 = -0.10 + (apex[1] + 0.10) * k;
      const z = 1 + 47 * k;
      line(items, [u0, v0, z], [u1, v0, z], '#5c6670', 0.85);
      line(items, [u0, v1, z], [u1, v1, z], '#5c6670', 0.85);
      line(items, [u0, v0, z], [u0, v1, z], '#5c6670', 0.85);
    }
    // head sheave pulley wheel
    items.push({ d: discD(apex[0], apex[1], apex[2] + 3, 5.5), fill: PAL.steel, stroke: '#333a40', w: 0.95 });
    items.push({ d: discD(apex[0], apex[1], apex[2] + 3, 1.5), fill: '#333a40' });
    // inclined ore belt conveyor to the pile
    const A = [-0.14, -0.10, 8], B = [0.20, 0.16, 16];
    line(items, [0.02, 0.02, 0.2], [0.02, 0.02, 11.5], PAL.steelDark, 1.2);
    line(items, A, B, '#3b4248', 3.4);
    line(items, [A[0], A[1], A[2] + 1.0], [B[0], B[1], B[2] + 1.0], PAL.ironOreLight, 1.4);
    items.push({ d: discD(B[0], B[1], B[2], 2.5), fill: PAL.steel, stroke: '#333a40', w: 0.7 });
  },

  /** Ochre terraced quarry + crusher shed + ore mound. */
  bauxite_mine(items, r) {
    pad(items, '#a87c52', '#9c6e44');
    // multi-level ochre terraced quarry cut
    const levels = [
      { b: 0.42, z: 0.2, col: '#c48347' },
      { b: 0.30, z: -2.8, col: '#b06d33' },
      { b: 0.18, z: -5.8, col: '#945724' },
    ];
    for (let i = 0; i < levels.length; i++) {
      const lv = levels[i];
      if (i > 0) {
        const prev = levels[i - 1];
        face(items, [-lv.b, -lv.b, prev.z, lv.b, -lv.b, prev.z, lv.b, -lv.b, lv.z, -lv.b, -lv.b, lv.z], shade(lv.col, 0.85), shade(lv.col, 0.5), 0.6);
        face(items, [-lv.b, -lv.b, prev.z, -lv.b, lv.b, prev.z, -lv.b, lv.b, lv.z, -lv.b, -lv.b, lv.z], shade(lv.col, 0.72), shade(lv.col, 0.45), 0.6);
      }
      face(items, [-lv.b, -lv.b, lv.z, lv.b, -lv.b, lv.z, lv.b, lv.b, lv.z, -lv.b, lv.b, lv.z], lv.col, shade(lv.col, 0.62), 0.65);
    }
    // crusher shed perched on back-left rim
    box(items, -0.44, -0.42, -0.10, -0.12, 0.2, 14, '#8d8478');
    gable(items, -0.46, -0.44, -0.08, -0.10, 14, 6, 'u', PAL.slate);
    // feed hopper on top of crusher
    box(items, -0.34, -0.34, -0.20, -0.20, 18, 22, '#6c757e');
    // conveyor discharging onto bright ochre bauxite ore mound in foreground
    line(items, [-0.14, -0.14, 9], [0.22, 0.22, 14], '#475569', 3.0);
    line(items, [-0.14, -0.14, 10], [0.22, 0.22, 15], PAL.bauxiteLight, 1.3);
    line(items, [0.06, 0.06, -2.5], [0.06, 0.06, 11.5], '#475569', 1.1);
    mound(items, r, 0.22, 0.24, 0.19, 10, PAL.bauxite);
    mound(items, r, -0.02, 0.32, 0.11, 5.5, PAL.bauxiteLight);
  },

  /** Dark charcoal heap + winding tower + coal hopper. */
  coal_mine(items, r) {
    pad(items, '#6c6862', '#5e5a54');
    // winding tower / steel headframe in back-left
    box(items, -0.42, -0.14, -0.14, 0.10, 0, 11, '#68625c');
    const apex = [-0.22, -0.24, 50];
    const legs = [[-0.36, -0.38], [-0.08, -0.38], [-0.36, -0.10], [-0.08, -0.10]];
    for (const [lu, lv] of legs) line(items, [lu, lv, 1], apex, '#3a3f44', 1.7);
    for (let i = 1; i <= 3; i++) {
      const k = i / 4;
      const u0 = -0.36 + (apex[0] + 0.36) * k, u1 = -0.08 + (apex[0] + 0.08) * k;
      const v0 = -0.38 + (apex[1] + 0.38) * k, v1 = -0.10 + (apex[1] + 0.10) * k;
      line(items, [u0, v0, 1 + 49 * k], [u1, v0, 1 + 49 * k], '#52585e', 0.9);
      line(items, [u0, v1, 1 + 49 * k], [u1, v1, 1 + 49 * k], '#52585e', 0.9);
    }
    items.push({ d: discD(apex[0], apex[1], apex[2] + 3, 5.5), fill: '#88929b', stroke: '#2c3136', w: 0.95 });
    items.push({ d: discD(apex[0], apex[1], apex[2] + 3, 1.5), fill: '#2c3136' });
    // elevated steel coal hopper on stilts (back-right)
    for (const [su, sv] of [[0.10, -0.30], [0.36, -0.30], [0.10, -0.06], [0.36, -0.06]]) {
      line(items, [su, sv, 0.1], [su, sv, 10], '#475058', 1.4);
    }
    box(items, 0.08, -0.32, 0.38, -0.04, 10, 21, '#5b636b');
    face(items, [0.10, -0.30, 21.1, 0.36, -0.30, 21.1, 0.36, -0.06, 21.1, 0.10, -0.06, 21.1], PAL.coal);
    // conveyor from winding house to hopper
    line(items, [-0.14, -0.14, 9], [0.14, -0.18, 22], '#3f474e', 2.8);
    // large dark charcoal coal heaps in foreground
    mound(items, r, -0.12, 0.24, 0.22, 11, PAL.coal);
    mound(items, r, 0.22, 0.22, 0.17, 8, PAL.coalLight);
  },

  /** Heavy blast furnace + red-hot slag glow + twin tall chimneys. */
  steel_mill(items, r) {
    pad(items, '#73706c', '#63605c');
    // twin tall tapered chimneys in back
    cyl(items, -0.34, -0.30, 0.09, 0.2, 66, '#7a5448', 0.06);
    cylStripe(items, -0.34, -0.30, 0.068, 54, 60, '#e5e7eb', 0.063);
    cyl(items, 0.30, -0.32, 0.085, 0.2, 60, '#7a5448', 0.055);
    cylStripe(items, 0.30, -0.32, 0.063, 49, 54, '#e5e7eb', 0.058);
    // heavy furnace plinth
    box(items, -0.36, -0.24, 0.32, 0.26, 0, 7, '#4e5358');
    // central blast furnace stack + hot-blast stove
    cyl(items, -0.06, -0.02, 0.21, 7, 38, '#66574f', 0.15);
    cyl(items, -0.06, -0.02, 0.14, 38, 52, '#474b4f', 0.085);
    cylBand(items, -0.06, -0.02, 0.16, 24, '#8b867e');
    cylBand(items, -0.06, -0.02, 0.095, 52, '#8b867e');
    cyl(items, 0.22, -0.04, 0.095, 7, 32, '#7d7a74', 0.085);
    line(items, [0.22, -0.04, 30], [-0.06, -0.02, 32], '#3f454a', 2.0);
    // red-hot molten slag glow & glowing tap hole + slag channel in foreground
    face(items, [-0.18, 0.262, 2.2, 0.06, 0.262, 2.2, 0.06, 0.262, 6.2, -0.18, 0.262, 6.2], PAL.slag, '#991b1b', 0.65);
    face(items, [-0.14, 0.263, 3.0, 0.02, 0.263, 3.0, 0.02, 0.263, 5.2, -0.14, 0.263, 5.2], PAL.flameCore);
    // molten slag trough on ground pad
    face(items, [-0.22, 0.28, 0.2, 0.12, 0.28, 0.2, 0.22, 0.42, 0.2, -0.12, 0.42, 0.2], PAL.flame, PAL.slag, 0.7);
    face(items, [-0.14, 0.31, 0.25, 0.08, 0.31, 0.25, 0.14, 0.39, 0.25, -0.08, 0.39, 0.25], PAL.flameCore);
  },

  /** Long potline hall + silvery ingot stacks + twin fume scrubbers. */
  aluminum_smelter(items, r) {
    pad(items, '#9a9e9f', '#abb0b2');
    // long potline electrolysis hall with raised roof ventilation monitor
    box(items, -0.44, -0.36, 0.38, 0.04, 0, 15, '#7e8b96');
    windowGrid(items, -0.44, -0.36, 0.38, 0.04, 4, 13, 6, 1, r, { litChance: 0.3, dark: '#2d3b47', darkR: '#3c4f5e', wh: 2.8 });
    gable(items, -0.45, -0.37, 0.39, 0.05, 15, 4.5, 'u', '#56626e');
    // rooftop ventilation monitor ridge
    box(items, -0.38, -0.22, 0.32, -0.10, 18.5, 22.5, '#9aa6b2', '#c8d2dc');
    // twin cylindrical fume scrubber towers + overhead duct manifold (front-left)
    cyl(items, -0.34, 0.22, 0.095, 0.2, 32, '#a7b4c0', 0.085);
    cylBand(items, -0.34, 0.22, 0.092, 24, '#64748b');
    cyl(items, -0.14, 0.24, 0.085, 0.2, 27, '#99a8b5', 0.075);
    line(items, [-0.34, 0.22, 26], [-0.26, 0.04, 14], '#5c6b78', 1.8);
    line(items, [-0.14, 0.24, 22], [-0.10, 0.04, 14], '#5c6b78', 1.8);
    // gleaming silvery aluminum ingot stacks in front-right yard
    for (let s = 0; s < 2; s++) {
      const u0 = 0.04 + s * 0.20;
      for (let k = 0; k < 3; k++) {
        box(items, u0, 0.18, u0 + 0.15, 0.36, 0.2 + k * 2.2, 2.2 + k * 2.2, k % 2 ? '#e2e8f0' : '#cbd5e1', '#f8fafc', 0.6);
      }
    }
  },

  /** Batching tower + twin cement silos + aggregate bins. */
  concrete_plant(items, r) {
    pad(items, '#a8a298', '#b8b2a8');
    // twin tall cement silos in back-left
    cyl(items, -0.34, -0.28, 0.11, 0.2, 44, '#d2d0ca', 0.105);
    cylBand(items, -0.34, -0.28, 0.112, 34, '#8e8c86');
    cyl(items, -0.34, -0.02, 0.10, 0.2, 38, '#c6c4be', 0.095);
    cylBand(items, -0.34, -0.02, 0.102, 28, '#8e8c86');
    // central elevated batching tower with drive-through mixer bay
    for (const [su, sv] of [[-0.14, -0.18], [0.14, -0.18], [-0.14, 0.12], [0.14, 0.12]]) {
      line(items, [su, sv, 0.1], [su, sv, 12], '#4b5563', 1.6);
    }
    box(items, -0.16, -0.20, 0.16, 0.14, 12, 32, '#b0aca2', '#d0ccc2');
    // blue-grey mixer control cabin window
    face(items, [-0.12, 0.141, 21, 0.12, 0.141, 21, 0.12, 0.141, 27, -0.12, 0.141, 27], PAL.glass, '#374151', 0.65);
    // screw auger from silos to batching tower
    line(items, [-0.34, -0.28, 36], [-0.12, -0.12, 29], '#5b656e', 1.6);
    line(items, [-0.34, -0.02, 32], [-0.12, 0.02, 26], '#5b656e', 1.6);
    // stepped aggregate storage bins with sand/gravel mounds (front-right)
    const aggCols = ['#d4b47c', '#9e9a92', '#7c7872'];
    for (let i = 0; i < 3; i++) {
      const v0 = -0.16 + i * 0.19;
      box(items, 0.20, v0, 0.42, v0 + 0.15, 0.1, 5.5, '#8f8b82');
      mound(items, r, 0.31, v0 + 0.075, 0.075, 8.2, aggCols[i]);
    }
    // inclined aggregate conveyor feeding batching tower
    line(items, [0.24, 0.20, 6], [0.08, 0.04, 30], '#475569', 2.4);
  },

  // ============================================================================
  // ENERGY, WATER & FUEL UTILITIES (7)
  // ============================================================================

  /** Hyperbolic cooling tower + turbine hall + tall striped stack. */
  power_plant(items, r) {
    pad(items, '#96948c', '#a6a49c');
    // tall red-and-white striped exhaust stack in back-right
    cyl(items, 0.28, -0.30, 0.10, 0.2, 70, '#c8c4bc', 0.065);
    cylStripe(items, 0.28, -0.30, 0.078, 44, 52, PAL.hazardRed, 0.074);
    cylStripe(items, 0.28, -0.30, 0.074, 52, 60, PAL.white, 0.070);
    cylStripe(items, 0.28, -0.30, 0.070, 60, 68, PAL.hazardRed, 0.066);
    cylBand(items, 0.28, -0.30, 0.068, 70, '#5b656e');
    // hyperbolic cooling tower in back-left
    cyl(items, -0.16, -0.14, 0.28, 0.4, 24, '#cfcbc2', 0.19);
    cyl(items, -0.16, -0.14, 0.19, 24, 44, '#cfcbc2', 0.22);
    cylBand(items, -0.16, -0.14, 0.22, 44.5, '#e6e2da');
    // diagonal base struts on cooling tower
    line(items, [-0.36, -0.14, 0.4], [-0.28, -0.14, 10], '#8a867e', 0.9);
    line(items, [0.04, -0.14, 0.4], [-0.04, -0.14, 10], '#8a867e', 0.9);
    // turbine hall in foreground
    box(items, -0.34, 0.12, 0.34, 0.38, 0, 15, '#7c8792');
    windowGrid(items, -0.34, 0.12, 0.34, 0.38, 4, 13, 4, 1, r, { litChance: 0.4, dark: '#2c3d4f', darkR: '#3e5368' });
    // steam pipe linking turbine hall to cooling tower
    line(items, [-0.12, 0.12, 10], [-0.12, -0.02, 10], PAL.steelDark, 2.2);
    // high-voltage step-up bushings on turbine roof
    for (let i = 0; i < 3; i++) {
      line(items, [0.06 + i * 0.10, 0.22, 15], [0.06 + i * 0.10, 0.22, 21], '#d97706', 1.3);
    }
  },

  /** Fenced transformer yard + high-voltage steel pylons + ceramic insulators. */
  substation(items, r) {
    pad(items, '#8f9290', '#a3a6a2');
    // perimeter fence posts & rails (back two edges)
    for (let i = 0; i <= 4; i++) {
      const t = -0.44 + i * 0.22;
      line(items, [t, -0.44, 0.1], [t, -0.44, 5.5], '#64748b', 0.7);
      line(items, [-0.44, t, 0.1], [-0.44, t, 5.5], '#64748b', 0.7);
    }
    line(items, [-0.44, -0.44, 5.2], [0.44, -0.44, 5.2], '#94a3b8', 0.6);
    line(items, [-0.44, -0.44, 5.2], [-0.44, 0.44, 5.2], '#94a3b8', 0.6);
    // twin high-voltage lattice steel pylons
    const drawPylon = (pu, pv) => {
      line(items, [pu - 0.06, pv - 0.06, 0.2], [pu, pv, 40], '#525d68', 1.3);
      line(items, [pu + 0.06, pv - 0.06, 0.2], [pu, pv, 40], '#525d68', 1.3);
      line(items, [pu - 0.06, pv + 0.06, 0.2], [pu, pv, 40], '#525d68', 1.3);
      line(items, [pu + 0.06, pv + 0.06, 0.2], [pu, pv, 40], '#525d68', 1.3);
      // crossarms
      line(items, [pu - 0.14, pv, 30], [pu + 0.14, pv, 30], '#475569', 1.2);
      line(items, [pu - 0.10, pv, 36], [pu + 0.10, pv, 36], '#475569', 1.1);
      // ceramic insulator strings
      for (const du of [-0.12, 0.12]) {
        line(items, [pu + du, pv, 30], [pu + du, pv, 26.5], '#cbd5e1', 1.6);
        items.push({ d: discD(pu + du, pv, 27.5, 1.3), fill: '#0ea5e9', stroke: '#0369a1', w: 0.45 });
      }
    };
    drawPylon(-0.26, -0.26);
    drawPylon(0.26, -0.26);
    // overhead high-voltage busbar wires between pylons
    line(items, [-0.14, -0.26, 26.5], [0.14, -0.26, 26.5], '#1e293b', 0.75);
    line(items, [-0.26, -0.26, 36], [0.26, -0.26, 36], '#1e293b', 0.7);
    // two oil-cooled transformers with ceramic bushings
    const drawXfmr = (u, v) => {
      box(items, u - 0.11, v - 0.09, u + 0.11, v + 0.09, 0.1, 10, '#6b7c8a');
      for (let i = -1; i <= 1; i++) {
        line(items, [u + i * 0.06, v, 10], [u + i * 0.06, v, 15.5], '#cbd5e1', 1.6);
        items.push({ d: discD(u + i * 0.06, v, 14.5, 1.3), fill: '#b45309' });
      }
    };
    drawXfmr(-0.16, 0.06);
    drawXfmr(0.20, 0.10);
    // relay control hut in front-left
    box(items, -0.38, 0.20, -0.14, 0.36, 0.1, 8, '#cbd2d6');
    // front perimeter fence rails
    for (let i = 0; i <= 4; i++) {
      const t = -0.44 + i * 0.22;
      line(items, [t, 0.44, 0.1], [t, 0.44, 5.5], '#64748b', 0.7);
      line(items, [0.44, t, 0.1], [0.44, t, 5.5], '#64748b', 0.7);
    }
    line(items, [-0.44, 0.44, 5.2], [0.44, 0.44, 5.2], '#94a3b8', 0.65);
    line(items, [0.44, -0.44, 5.2], [0.44, 0.44, 5.2], '#94a3b8', 0.65);
  },

  /** Riverfront/ground pumphouse + blue intake pipes + red valve wheel. */
  water_pump(items, r) {
    pad(items, '#8fa69d', '#9fb4ab');
    // blue riverfront intake channel along front-left edge
    face(items, [-0.46, 0.20, 0.1, 0.46, 0.20, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#2b7cb3', '#1d5680', 0.7);
    line(items, [-0.34, 0.32, 0.2], [0.16, 0.32, 0.2], '#7dd3fc', 0.8);
    line(items, [-0.14, 0.40, 0.2], [0.32, 0.40, 0.2], '#7dd3fc', 0.7);
    // brick & concrete pumphouse
    box(items, -0.36, -0.36, 0.24, 0.12, 0, 15, '#b08f78');
    windowGrid(items, -0.36, -0.36, 0.24, 0.12, 4, 13, 3, 1, r, { litChance: 0.35, dark: '#2f495e', darkR: '#3e5e78' });
    gable(items, -0.40, -0.40, 0.28, 0.16, 15, 7.5, 'u', PAL.slate);
    // heavy blue intake pipes plunging into the water channel
    for (const u of [-0.22, 0.02]) {
      line(items, [u, 0.12, 6], [u, 0.32, 6], '#0284c7', 3.4);
      line(items, [u, 0.32, 6], [u, 0.32, 0.2], '#0369a1', 3.4);
      items.push({ d: uvEllipseD(u, 0.32, 0.2, 0.06, 0.04), fill: '#bae6fd', stroke: '#0369a1', w: 0.55 });
    }
    // discharge manifold pipe + pressure tank on right side
    cyl(items, 0.32, -0.12, 0.085, 0.2, 13, '#38bdf8', 0.08);
    line(items, [0.24, 0.02, 5], [0.42, 0.02, 5], '#0284c7', 2.8);
    // prominent red valve wheel on vertical stem
    line(items, [0.34, 0.08, 5], [0.34, 0.08, 11], '#475569', 1.2);
    items.push({ d: discD(0.34, 0.08, 11, 3.6), fill: '#dc2626', stroke: '#7f1d1d', w: 0.85 });
    items.push({ d: discD(0.34, 0.08, 11, 1.2), fill: '#fca5a5' });
  },

  /** Elevated sky-blue cylindrical tank on cross-braced steel lattice legs. */
  water_tower(items, r) {
    pad(items, '#8fa690', '#a6b5a6');
    // concrete base plinth
    box(items, -0.34, -0.34, 0.34, 0.34, 0, 2.0, PAL.concrete);
    // four tapered steel lattice legs + cross-bracing
    const legs = [[-0.26, -0.26], [0.26, -0.26], [0.26, 0.26], [-0.26, 0.26]];
    const topZ = 34;
    for (const [lu, lv] of legs) line(items, [lu, lv, 2], [lu * 0.68, lv * 0.68, topZ], '#475569', 1.6);
    // central vertical water riser pipe
    cyl(items, 0, 0, 0.05, 2, topZ, '#64748b', 0.05);
    // horizontal girts & X-bracing across 2 tiers
    for (let t = 0; t < 2; t++) {
      const k0 = t / 2, k1 = (t + 1) / 2;
      const z0 = 2 + (topZ - 2) * k0, z1 = 2 + (topZ - 2) * k1;
      for (let e = 0; e < 4; e++) {
        const a = legs[e], b = legs[(e + 1) % 4];
        const s0 = 1 - k0 * 0.32, s1 = 1 - k1 * 0.32;
        line(items, [a[0] * s1, a[1] * s1, z1], [b[0] * s1, b[1] * s1, z1], '#52606d', 0.9);
        line(items, [a[0] * s0, a[1] * s0, z0], [b[0] * s1, b[1] * s1, z1], '#64748b', 0.65);
        line(items, [b[0] * s0, b[1] * s0, z0], [a[0] * s1, a[1] * s1, z1], '#64748b', 0.65);
      }
    }
    // elevated sky-blue cylindrical tank + white trim stripe + conical roof
    cyl(items, 0, 0, 0.29, topZ, topZ + 17, PAL.skyBlue, 0.28);
    cylStripe(items, 0, 0, 0.286, topZ + 6, topZ + 10, PAL.white, 0.284);
    cylBand(items, 0, 0, 0.31, topZ + 0.8, '#94a3b8');
    cyl(items, 0, 0, 0.285, topZ + 17, topZ + 23, '#0284c7', 0.03);
    line(items, [0, 0, topZ + 23], [0, 0, topZ + 29], '#475569', 1.0);
  },

  /** Twin circular turquoise clarifier basins + treatment control building. */
  sewage_plant(items, r) {
    pad(items, '#8f9c96', '#a3afa9');
    // treatment control building in back
    box(items, -0.40, -0.40, 0.22, -0.10, 0, 14, '#c4cac6');
    windowGrid(items, -0.40, -0.40, 0.22, -0.10, 4, 12, 3, 1, r, { litChance: 0.3, dark: '#2d4f56', darkR: '#3a666f' });
    // cylindrical anaerobic digester dome at back-right
    cyl(items, 0.32, -0.26, 0.11, 0.2, 14, '#a6b0ac', 0.105);
    cyl(items, 0.32, -0.26, 0.105, 14, 18, '#8b9994', 0.02);
    // twin circular turquoise clarifier basins in foreground
    const drawBasin = (bu, bv) => {
      cyl(items, bu, bv, 0.20, 0.1, 4.5, '#b6beb9', 0.20);
      items.push({ d: uvEllipseD(bu, bv, 4.5, 0.175), fill: PAL.turquoise, stroke: '#0f766e', w: 0.65 });
      items.push({ d: uvEllipseD(bu, bv, 4.6, 0.10), fill: '#5eead4', stroke: '#14b8a6', w: 0.5 });
      // radial steel scraper bridge across basin
      line(items, [bu - 0.18, bv, 5.2], [bu + 0.18, bv, 5.2], '#475569', 1.6);
      items.push({ d: uvEllipseD(bu, bv, 5.4, 0.03), fill: '#64748b', stroke: '#1e293b', w: 0.55 });
    };
    drawBasin(-0.19, 0.18);
    drawBasin(0.21, 0.18);
    // connecting effluent pipe
    line(items, [-0.08, -0.10, 4], [-0.08, 0.08, 4], '#475569', 1.5);
  },

  /** White cylindrical fuel storage tanks with red hazard stripe + tanker bay. */
  fuel_depot(items, r) {
    pad(items, '#8f918d', '#a2a4a0');
    // concrete containment bund wall
    box(items, -0.44, -0.44, 0.44, 0.06, 0.05, 2.2, '#b6b4ac');
    // helper for white fuel tank with bold red hazard stripe
    const fuelTank = (u, v, rad, h) => {
      cyl(items, u, v, rad, 2.2, h, PAL.white, rad * 0.98);
      cylStripe(items, u, v, rad * 0.99, h * 0.55, h * 0.72, PAL.hazardRed, rad * 0.985);
      cylBand(items, u, v, rad * 0.98, h, '#cbd5e1');
      line(items, [u - rad, v, 2.2], [u - rad, v, h], '#64748b', 0.75);
    };
    fuelTank(-0.22, -0.22, 0.17, 23);
    fuelTank(0.18, -0.22, 0.16, 20);
    fuelTank(-0.24, 0.22, 0.13, 17);
    // connecting fuel pipelines
    line(items, [-0.22, -0.22, 3], [0.18, -0.22, 3], '#475569', 1.5);
    line(items, [-0.22, -0.22, 3], [-0.24, 0.22, 3], '#475569', 1.5);
    // covered tanker loading bay in front-right
    box(items, 0.04, 0.12, 0.42, 0.40, 0.05, 1.0, '#787e85');
    for (const [pu, pv] of [[0.06, 0.14], [0.40, 0.14], [0.06, 0.38], [0.40, 0.38]]) {
      line(items, [pu, pv, 1.0], [pu, pv, 12], '#475569', 1.2);
    }
    box(items, 0.04, 0.12, 0.42, 0.40, 12, 14.2, PAL.white, '#e2e8f0');
    face(items, [0.04, 0.401, 12.2, 0.42, 0.401, 12.2, 0.42, 0.401, 13.8, 0.04, 0.401, 13.8], PAL.hazardRed);
    // fuel tanker truck under canopy
    box(items, 0.12, 0.22, 0.32, 0.32, 1.4, 6.2, '#e2e8f0', '#f8fafc', 0.65);
    box(items, 0.32, 0.23, 0.38, 0.31, 1.2, 5.4, PAL.hazardRed, null, 0.6);
  },

  /** Distillation/cracking column + spherical LPG tank + flare stack + pipe rack. */
  fuel_refinery(items, r) {
    pad(items, '#83878a', '#959a9d');
    // concrete equipment plinth
    box(items, -0.42, -0.40, 0.40, 0.04, 0.05, 2.5, '#7c8185');
    // tall distillation / catalytic cracking column
    cyl(items, -0.22, -0.18, 0.11, 2.5, 58, '#c0c7ce', 0.095);
    for (let z = 14; z <= 50; z += 12) {
      cylBand(items, -0.22, -0.18, 0.12, z, '#7e8891');
      line(items, [-0.34, -0.18, z + 0.5], [-0.10, -0.18, z + 0.5], '#475569', 0.75);
    }
    // secondary fractionator column
    cyl(items, 0.02, -0.24, 0.08, 2.5, 44, '#aeb7c0', 0.072);
    cylBand(items, 0.02, -0.24, 0.085, 30, '#7e8891');
    line(items, [-0.22, -0.18, 42], [0.02, -0.24, 42], '#475569', 1.4);
    // tall flare stack with tripod braces & bright flame (back-right)
    cyl(items, 0.30, -0.28, 0.032, 2.5, 62, '#525b64', 0.024);
    for (const [lu, lv] of [[0.18, -0.20], [0.40, -0.20], [0.30, -0.14]]) {
      line(items, [lu, lv, 2.5], [0.30, -0.28, 40], '#475569', 0.8);
    }
    items.push({ d: uEllipseD(0.30, -0.28, 66, 2.8 / HALF_W, 5.2), fill: PAL.flame, stroke: '#c2410c', w: 0.6 });
    items.push({ d: uEllipseD(0.30, -0.28, 65, 1.3 / HALF_W, 2.6), fill: PAL.flameCore });
    // overhead steel pipe rack across front-left
    for (const pu of [-0.36, -0.18, 0.0]) {
      line(items, [pu, 0.18, 0.1], [pu, 0.18, 10], '#475569', 1.2);
      line(items, [pu, 0.34, 0.1], [pu, 0.34, 10], '#475569', 1.2);
      line(items, [pu, 0.18, 9.5], [pu, 0.34, 9.5], '#475569', 1.0);
    }
    line(items, [-0.38, 0.22, 10.2], [0.04, 0.22, 10.2], '#cbd5e1', 1.6);
    line(items, [-0.38, 0.27, 10.2], [0.04, 0.27, 10.2], '#94a3b8', 1.6);
    line(items, [-0.38, 0.32, 10.2], [0.04, 0.32, 10.2], '#eab308', 1.4);
    // iconic white spherical LPG storage tank on 4 steel legs (front-right)
    const su = 0.22, sv = 0.22, sz = 14;
    for (const [du, dv] of [[-0.10, -0.08], [0.10, -0.08], [-0.10, 0.08], [0.10, 0.08]]) {
      line(items, [su + du, sv + dv, 0.1], [su + du * 0.7, sv + dv * 0.7, sz - 2], '#475569', 1.3);
    }
    items.push({ d: screenCircleD(su, sv, sz, 9.5), fill: '#e8ecef', stroke: '#525d68', w: 0.9 });
    items.push({ d: screenCircleD(su - 0.05, sv - 0.05, sz + 2.2, 4.2), fill: '#ffffff' });
    items.push({ d: uvEllipseD(su, sv, sz, 0.16, 0.16), stroke: '#94a3b8', w: 0.7 });
  },
};

/** Ordered list of all 22 covered Modern Supply-Chain Industry & Utility building IDs. */
export const SUPPLY_IND_SVG_IDS = Object.freeze(Object.keys(BUILDERS));

/**
 * Build the deterministic isometric SVG scene for a supply-chain industry or utility building.
 * @param {string} buildingId one of {@link SUPPLY_IND_SVG_IDS}
 * @param {number} [variant=0] 0..3 deterministic detail variant
 * @returns {{id:string,variant:number,w:number,h:number,ax:number,ay:number,items:object[]}|null}
 */
export function supplyIndScene(buildingId, variant = 0) {
  if (typeof buildingId !== 'string' || !Object.prototype.hasOwnProperty.call(BUILDERS, buildingId)) return null;
  const v = Math.abs(variant | 0) % 4;
  const r = texRng((hashStr(buildingId) ^ Math.imul(v + 1, 2654435761)) >>> 0);
  const items = [];
  BUILDERS[buildingId](items, r, v);
  return { id: buildingId, variant: v, w: TILE_W, h: TILE_H + TALL, ax: HALF_W, ay: HALF_H + TALL, items };
}

/**
 * Serialize a supply-chain industry scene into a valid standalone SVG document string.
 * @param {{w:number,h:number,ax:number,ay:number,items:object[]}|null} scene
 * @returns {string}
 */
export function supplyIndSceneSvg(scene) {
  if (!scene || !Array.isArray(scene.items)) return '';
  let body = '';
  for (const it of scene.items) {
    const m = it.m ? ` transform="matrix(${it.m.map(f1).join(' ')})"` : '';
    const stroke = it.stroke ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round" stroke-linecap="round"` : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${m}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/** Whether the synchronous Path2D + canvas backend is available (browser). */
export function supplyIndSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/**
 * Draw a supply-chain industry scene onto a canvas context synchronously via Path2D.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{items:object[]}|null} scene
 * @returns {boolean}
 */
export function drawSupplyIndScene(ctx, scene) {
  if (!supplyIndSvgReady() || !scene || !Array.isArray(scene.items)) return false;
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
    if (!p) { p = new Path2D(it.d); paths.set(it.d, p); }
    if (it.fill) { ctx.fillStyle = it.fill; ctx.fill(p); }
    if (it.stroke) { ctx.strokeStyle = it.stroke; ctx.lineWidth = it.w || 1; ctx.stroke(p); }
  }
  ctx.restore();
  return true;
}

/** Sprite cache keyed by "buildingId:variant". */
const sprites = new Map();

/**
 * Cached vector sprite for a supply-chain industry or utility building, or null if unsupported/headless.
 * @param {string} buildingId
 * @param {number} [variant=0]
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorSupplyIndSprite(buildingId, variant = 0) {
  if (!supplyIndSvgReady() || typeof buildingId !== 'string' || !Object.prototype.hasOwnProperty.call(BUILDERS, buildingId)) {
    return null;
  }
  const v = Math.abs(variant | 0) % 4;
  const key = buildingId + ':' + v;
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = supplyIndScene(buildingId, v);
    if (!scene) return null;
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawSupplyIndScene(ctx, scene));
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the cached vector sprites. */
export function clearSupplyIndSprites() { sprites.clear(); }

/**
 * Pure-code SVG-authored Toyland industry art (render-only).
 * Covers all 11 Toyland industries from js/config/industries.js so the entire game has 100%
 * pure-code SVG industry coverage with zero raster fallback.
 *
 * Every tile is described as a deterministic SVG scene in sprite space (origin = tile centre,
 * y up = negative) using the same isometric P(u, v, z) projection (HALF_W=32, HALF_H=16),
 * flat-shaded isometric lighting (left dark, right mid, top light), crisp 1px outlines, and
 * synchronous Path2D(d) + makeSprite caching as js/renderer/svg/industrySvg.js.
 */
import { HALF_W, HALF_H, TILE_W, TILE_H } from '../../iso.js';
import { makeSprite, texRng } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';

/** Tallest sprite needed (tall chimneys, domes, bubble plumes fit inside). */
export const TALL = 122;

/** All 11 Toyland industry type IDs covered by this module. */
export const TOYLAND_SVG_IDS = Object.freeze([
  'cotton_candy_forest',
  'sweet_factory',
  'plastic_fountains',
  'toffee_quarry',
  'cola_wells',
  'fizzy_drink_factory',
  'bubble_generator',
  'battery_farm',
  'toy_factory',
  'toy_shop',
  'sugar_mine',
]);

const TOYLAND_ID_SET = new Set(TOYLAND_SVG_IDS);

/** Ground pad tint per Toyland industry type. */
export const TOYLAND_GROUND = Object.freeze({
  cotton_candy_forest: '#7ee0a8',
  sweet_factory: '#f7c5de',
  plastic_fountains: '#9fdcf8',
  toffee_quarry: '#e8c47a',
  cola_wells: '#c9a67c',
  fizzy_drink_factory: '#88e2ba',
  bubble_generator: '#c8e9fc',
  battery_farm: '#bee87c',
  toy_factory: '#e9c2f5',
  toy_shop: '#f3d4f8',
  sugar_mine: '#e7eef4',
});

/** Playful Toyland palette accents harmonised with flat-shaded isometric outlines. */
const PAL = {
  pink: '#f472b6',
  pinkLight: '#fbcfe8',
  magenta: '#d946ef',
  strawberry: '#fb7185',
  cream: '#fff5e4',
  mint: '#6ee7b7',
  mintDark: '#34d399',
  sky: '#38bdf8',
  skyLight: '#bae6fd',
  cyan: '#22d3ee',
  caramel: '#c97b2c',
  amber: '#e59a38',
  toffeeDark: '#8b4513',
  cola: '#5b260c',
  colaFoam: '#f6e7cf',
  colaRed: '#dc2626',
  emerald: '#10b981',
  teal: '#14b8a6',
  silver: '#cbd5e1',
  steel: '#7c8a96',
  lavender: '#c084fc',
  periwinkle: '#818cf8',
  lime: '#84cc16',
  copper: '#d97706',
  yellow: '#facc15',
  slate: '#475569',
  sugar: '#f8fafc',
  sugarIce: '#dbeafe',
  glass: '#bae6fd',
  glassDark: '#3b4f66',
  lit: '#fde68a',
  white: '#ffffff',
};

/** Multi-tile piece layouts per Toyland industry (indexed by dy * w + dx, wrapping). */
export const TOYLAND_LAYOUT = Object.freeze({
  cotton_candy_forest: ['candyTrees', 'candyGrove', 'candySpools', 'candyTrees'],
  sweet_factory: ['sweetHall', 'sweetChimney', 'sweetLollipop', 'sweetYard'],
  plastic_fountains: ['plasticGeyser', 'plasticBasin', 'plasticGeyser'],
  toffee_quarry: ['toffeePit', 'toffeeCrane', 'toffeeBlocks'],
  cola_wells: ['colaPump', 'colaCapTank', 'colaPump', 'colaFizzyVat'],
  fizzy_drink_factory: ['fizzyPlant', 'sodaCanSilo', 'fizzyBottling', 'fizzyCrates'],
  bubble_generator: ['bubbleDome', 'bubbleBlower', 'bubblePool', 'bubbleDome'],
  battery_farm: ['batteryRack', 'batteryCells', 'batteryCharger', 'batteryRack'],
  toy_factory: ['toyBlockHall', 'toyGearTower', 'toyTrainRoof', 'toyYard'],
  toy_shop: ['toyShopFront', 'toyShopStar', 'toyShopCorner', 'toyShopCourtyard'],
  sugar_mine: ['sugarHeadframe', 'sugarMounds', 'sugarConveyor', 'sugarShed'],
});

/** SVG coordinate rounding (1 decimal place). */
const f1 = (n) => Math.round(n * 10) / 10;

/** Project a tile-space point (u along +x, v along +y, z up in px) to sprite px. */
function P(u, v, z = 0) {
  return [(u - v) * HALF_W, (u + v) * HALF_H - z];
}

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

/** Filled face with optional crisp outline. */
function face(items, flat, fill, outline = null, w = 0.85, alpha = null) {
  const it = { d: tileD(flat), fill };
  if (outline) { it.stroke = outline; it.w = w; }
  if (alpha !== null) it.alpha = alpha;
  items.push(it);
}

/** Stroked tile-space line segment. */
function line(items, a, b, stroke, w = 1.1) {
  const p = P(a[0], a[1], a[2]), q = P(b[0], b[1], b[2]);
  items.push({ d: 'M' + f1(p[0]) + ' ' + f1(p[1]) + 'L' + f1(q[0]) + ' ' + f1(q[1]), stroke, w });
}

/** Rounded-rect path in local face coordinates (rx in tile units, ry in px). */
function roundRectD(x, y, w, h, rx, ry) {
  const X = f1, Y = f1;
  return `M${X(x + rx)} ${Y(y)}H${X(x + w - rx)}Q${X(x + w)} ${Y(y)} ${X(x + w)} ${Y(y + ry)}`
    + `V${Y(y + h - ry)}Q${X(x + w)} ${Y(y + h)} ${X(x + w - rx)} ${Y(y + h)}`
    + `H${X(x + rx)}Q${X(x)} ${Y(y + h)} ${X(x)} ${Y(y + h - ry)}`
    + `V${Y(y + ry)}Q${X(x)} ${Y(y)} ${X(x + rx)} ${Y(y)}Z`;
}

/** Face transform matrices for left (v = v1) and right (u = u1) box walls. */
function faceMats(u0, v0, u1, v1) {
  return {
    left: [HALF_W, HALF_H, 0, -1, (u0 - v1) * HALF_W, (u0 + v1) * HALF_H],
    right: [-HALF_W, HALF_H, 0, -1, (u1 - v0) * HALF_W, (u1 + v0) * HALF_H],
  };
}

/** Ellipse path in a horizontal plane of constant z (u-v plane). */
function uvEllipseD(u, v, z, rx, ry = rx, n = 18) {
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

/** Screen-space circle centred at projected P(u, v, z) with pixel radius r. */
function screenDiscD(u, v, z, r, n = 18) {
  const [cx, cy] = P(u, v, z);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
  }
  return polyD(pts);
}

/** Screen-space 5-pointed star centred at P(u, v, z). */
function starD(u, v, z, rOut, rIn = rOut * 0.44) {
  const [cx, cy] = P(u, v, z);
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    const rad = i % 2 === 0 ? rOut : rIn;
    pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
  }
  return polyD(pts);
}

/** Screen-space toothed gear polygon centred at P(u, v, z). */
function gearD(u, v, z, rOut, rIn, teeth = 8) {
  const [cx, cy] = P(u, v, z);
  const pts = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    pts.push([cx + rIn * Math.cos(a), cy + rIn * Math.sin(a)]);
    pts.push([cx + rOut * Math.cos(a + step * 0.16), cy + rOut * Math.sin(a + step * 0.16)]);
    pts.push([cx + rOut * Math.cos(a + step * 0.5), cy + rOut * Math.sin(a + step * 0.5)]);
    pts.push([cx + rIn * Math.cos(a + step * 0.66), cy + rIn * Math.sin(a + step * 0.66)]);
  }
  return polyD(pts);
}

/** Axis-aligned isometric box: left dark (0.72), right mid (0.88), top light (1.14), crisp 1px outline. */
function box(items, u0, v0, u1, v1, z0, z1, color, outlineColor = null) {
  const e = outlineColor || shade(color, 0.44);
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, 0.72), e, 0.85);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, 0.88), e, 0.85);
  face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], shade(color, 1.14), e, 0.85);
}

/** Gable roof over a box footprint. */
function gable(items, u0, v0, u1, v1, z, rh, ridge, color) {
  const e = shade(color, 0.38);
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [u0, v0, z, u1, v0, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 0.98), e, 0.85);
    face(items, [u1, v0, z, u1, vm, z + rh, u1, v1, z], shade(color, 0.82), e, 0.85);
    face(items, [u0, v1, z, u1, v1, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 0.7), e, 0.85);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [u0, v0, z, u0, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 0.7), e, 0.85);
    face(items, [u0, v1, z, um, v1, z + rh, u1, v1, z], shade(color, 0.8), e, 0.85);
    face(items, [u1, v0, z, u1, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 0.96), e, 0.85);
  }
}

/** Vertical cylinder / truncated cone: dark left half, lit right half, light top ellipse. */
function cyl(items, u, v, r, z0, z1, color, rt = r) {
  const e = shade(color, 0.42);
  const arc = (a0, a1, radius, z) => {
    const out = [];
    for (let i = 0; i <= 8; i++) {
      const t = ((a0 + (a1 - a0) * (i / 8)) * Math.PI) / 180;
      out.push(u + radius * Math.cos(t), v + radius * Math.sin(t), z);
    }
    return out;
  };
  const rb = arc(-45, 45, r, z0), rt2 = arc(45, -45, rt, z1);
  face(items, [...rb, ...rt2], shade(color, 0.9), e, 0.85);
  const lb = arc(45, 135, r, z0), lt = arc(135, 45, rt, z1);
  face(items, [...lb, ...lt], shade(color, 0.68), e, 0.85);
  items.push({ d: uvEllipseD(u, v, z1, rt), fill: shade(color, 1.18), stroke: e, w: 0.85 });
}

/** Ring band around a cylinder. */
function cylBand(items, u, v, r, z, color) {
  items.push({ d: uvEllipseD(u, v, z, r), fill: shade(color, 1.05), stroke: shade(color, 0.44), w: 0.8 });
}

/** Window grid on the two visible faces of a box. */
function windowGrid(items, u0, v0, u1, v1, z0, z1, cols, rows, r, opts = {}) {
  const M = faceMats(u0, v0, u1, v1);
  const lit = opts.lit || PAL.lit;
  const dark = opts.dark || PAL.glassDark;
  const darkR = opts.darkR || shade(dark, 1.18);
  const ww = opts.ww || 0.08;
  const usable = Math.max(3, z1 - z0);
  const rowH = usable / rows;
  const wh = Math.min(opts.wh || 3.4, rowH * 0.58);
  for (let row = 0; row < rows; row++) {
    const zb = z0 + 1.1 + row * rowH;
    for (let c = 0; c < cols; c++) {
      const t = (c + 0.5) / cols;
      const litHere = r() < (opts.litChance ?? 0.35);
      items.push({
        d: roundRectD((u1 - u0) * (0.1 + 0.8 * t) - ww / 2, zb, ww, wh, 0.014, 0.6),
        fill: litHere ? lit : dark, m: M.left,
      });
      items.push({
        d: roundRectD((v1 - v0) * (0.1 + 0.8 * t) - ww / 2, zb, ww, wh, 0.014, 0.6),
        fill: litHere ? lit : darkR, m: M.right,
      });
    }
  }
}

/** Sawtooth roof with pastel glazing. */
function sawtooth(items, u0, v0, u1, v1, z, teeth, rise, roofColor, glass = PAL.glass) {
  const du = (u1 - u0) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = u0 + i * du;
    face(items, [a, v0, z, a, v1, z, a, v1, z + rise, a, v0, z + rise], glass, shade(glass, 0.55), 0.7);
    face(items, [a + du, v0, z, a + du, v1, z, a, v1, z + rise, a, v0, z + rise], shade(roofColor, i % 2 ? 0.76 : 0.7), shade(roofColor, 0.4), 0.8);
    face(items, [a, v0, z + rise, a + du, v0, z + rise, a + du, v0, z, a, v0, z], shade(roofColor, 1.02));
  }
}

/** Fluffy cotton-candy tree: paper-cone trunk + layered pastel cloud puffs. */
function candyTree(items, u, v, scale, tint) {
  const e = shade(tint, 0.46);
  // soft shadow on mint turf
  items.push({ d: uvEllipseD(u, v + 0.03, 0.25, 0.11 * scale, 0.08 * scale), fill: '#4db87d' });
  // striped cream-and-pink cone trunk
  line(items, [u, v, 0.3], [u, v, 7.5 * scale], PAL.cream, 2.4 * scale);
  line(items, [u, v, 1.8 * scale], [u, v, 5.5 * scale], shade(tint, 0.75), 1.1 * scale);
  // fluffy layered puffs
  const rMain = 7.4 * scale;
  items.push({ d: screenDiscD(u - 0.06 * scale, v + 0.03 * scale, 9.5 * scale, rMain * 0.72), fill: shade(tint, 0.82), stroke: e, w: 0.75 });
  items.push({ d: screenDiscD(u + 0.06 * scale, v - 0.02 * scale, 10.2 * scale, rMain * 0.75), fill: shade(tint, 0.94), stroke: e, w: 0.75 });
  items.push({ d: screenDiscD(u, v, 12.2 * scale, rMain * 0.84), fill: tint, stroke: e, w: 0.8 });
  // sunlit top highlight puff
  items.push({ d: screenDiscD(u - 0.03 * scale, v - 0.03 * scale, 14.5 * scale, rMain * 0.44), fill: shade(tint, 1.24) });
}

/** Iridescent floating soap bubble with pastel rim and white specular gleam. */
function soapBubble(items, u, v, z, rad, hue) {
  const rim = shade(hue, 0.68);
  items.push({ d: screenDiscD(u, v, z, rad), fill: shade(hue, 1.22), stroke: rim, w: 0.85, alpha: 0.78 });
  items.push({ d: screenDiscD(u - rad * 0.008, v - rad * 0.006, z + rad * 0.32, rad * 0.3), fill: PAL.white, alpha: 0.9 });
  items.push({ d: screenDiscD(u + rad * 0.007, v + rad * 0.005, z - rad * 0.28, rad * 0.14), fill: PAL.pinkLight, alpha: 0.8 });
}

/** Giant AA battery cell standing upright (lime body, copper cap, silver nub). */
function aaBattery(items, u, v, rad, h, bodyColor = PAL.lime) {
  // dark base ring
  cyl(items, u, v, rad, 0.5, 2.2, PAL.slate, rad);
  // lime-green main jacket
  cyl(items, u, v, rad, 2.2, h * 0.72, bodyColor, rad);
  // gleaming copper top section
  cyl(items, u, v, rad, h * 0.72, h, PAL.copper, rad * 0.98);
  // silver positive terminal nub
  cyl(items, u, v, rad * 0.42, h, h + 2.6, PAL.silver, rad * 0.38);
  // bright yellow + charge band on front face
  line(items, [u + rad * 0.65, v + rad * 0.65, h * 0.42], [u + rad * 0.65, v + rad * 0.65, h * 0.58], PAL.yellow, 1.4);
}

/** Faceted sugar-crystal mound with sparkling highlights. */
function sugarMound(items, r, u, v, rad, h) {
  const e = '#94a3b8';
  const jx = (r() - 0.5) * rad * 0.22, jy = (r() - 0.5) * rad * 0.16, hh = h * (0.9 + 0.22 * r());
  const pk = [u + jx, v + jy, hh];
  items.push({ d: uvEllipseD(u, v + rad * 0.05, 0.3, rad * 1.02, rad * 0.78), fill: '#cbd5e1' });
  face(items, [u, v - rad * 0.82, 0.3, u + rad, v, 0.3, pk[0], pk[1], pk[2]], '#dbeafe', e, 0.65);
  face(items, [u, v - rad * 0.82, 0.3, u - rad, v, 0.3, pk[0], pk[1], pk[2]], '#cbd5e1', e, 0.65);
  face(items, [u - rad, v, 0.3, u, v + rad * 0.82, 0.3, pk[0], pk[1], pk[2]], '#e2e8f0', e, 0.65);
  face(items, [u, v + rad * 0.82, 0.3, u + rad, v, 0.3, pk[0], pk[1], pk[2]], PAL.white, e, 0.65);
  // sparkling crystal facet glint near peak
  items.push({ d: starD(pk[0] + 0.03, pk[1], pk[2] - 1.5, 2.4, 0.9), fill: PAL.white, stroke: '#93c5fd', w: 0.45 });
}

/** @type {Record<string, (items: object[], r: () => number) => void>} */
const PIECES = {
  // ── 1. Cotton Candy Forest ──────────────────────────────────────────────────
  candyTrees(items, r) {
    const tints = ['#f9a8d4', '#f472b6', '#f0abfc', '#fda4af'];
    const pts = [];
    for (let i = 0; i < 6; i++) {
      pts.push([(r() - 0.5) * 0.74, (r() - 0.5) * 0.74, 0.68 + r() * 0.42, tints[i % tints.length]]);
    }
    pts.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
    for (const [u, v, s, tint] of pts) candyTree(items, u, v, s, tint);
  },

  candyGrove(items, r) {
    // giant twin pastel-magenta & pink cotton-candy canopy trees with picket fence
    candyTree(items, -0.18, -0.14, 1.32, '#f472b6');
    candyTree(items, 0.2, 0.08, 1.18, '#f0abfc');
    candyTree(items, -0.22, 0.24, 0.78, '#fbcfe8');
    // tiny pastel sugar-blossoms on turf
    for (let i = 0; i < 5; i++) {
      const u = -0.34 + r() * 0.68, v = -0.3 + r() * 0.6;
      items.push({ d: uvEllipseD(u, v, 0.4, 0.025, 0.02), fill: i % 2 ? PAL.pinkLight : PAL.white });
    }
    // cream picket fence along front edges
    for (let i = 0; i <= 4; i++) {
      const t = -0.4 + i * 0.2;
      line(items, [t, 0.42, 0.2], [t, 0.42, 3.4], PAL.cream, 1.1);
      line(items, [0.42, t, 0.2], [0.42, t, 3.4], PAL.cream, 1.1);
    }
    line(items, [-0.4, 0.42, 2.2], [0.42, 0.42, 2.2], '#f9a8d4', 0.8);
    line(items, [0.42, -0.4, 2.2], [0.42, 0.42, 2.2], '#f9a8d4', 0.8);
  },

  candySpools(items, r) {
    // harvested cotton-candy spools & pastel crates on a mint clearing
    face(items, [-0.4, -0.4, 0.15, 0.4, -0.4, 0.15, 0.4, 0.4, 0.15, -0.4, 0.4, 0.15], '#bbf7d0', '#4ade80', 0.7);
    box(items, -0.32, -0.24, -0.04, 0.04, 0.2, 7.5, '#f9a8d4');
    box(items, 0.04, -0.28, 0.32, 0.0, 0.2, 6.5, '#f0abfc');
    // fluffy pink cotton-candy spools resting on crates
    items.push({ d: screenDiscD(-0.18, -0.1, 10.5, 5.2), fill: '#f472b6', stroke: shade('#f472b6', 0.46), w: 0.75 });
    items.push({ d: screenDiscD(0.18, -0.14, 9.5, 4.8), fill: '#fbcfe8', stroke: shade('#f472b6', 0.5), w: 0.75 });
    candyTree(items, -0.2, 0.24, 0.85, '#f472b6');
    candyTree(items, 0.24, 0.22, 0.72, '#fda4af');
    // stray sugar tufts
    for (let i = 0; i < 3; i++) {
      items.push({ d: uvEllipseD(-0.1 + r() * 0.35, 0.12 + r() * 0.2, 0.5, 0.04, 0.03), fill: PAL.pinkLight, stroke: '#ec4899', w: 0.45 });
    }
  },

  // ── 2. Sweet Factory ────────────────────────────────────────────────────────
  sweetHall(items, r) {
    box(items, -0.4, -0.36, 0.36, 0.36, 0, 21, '#fbcfe8');
    // candy-striped vertical pink bands on left & right walls
    for (let i = 0; i < 4; i++) {
      const u = -0.36 + i * 0.19;
      face(items, [u, 0.362, 0.3, u + 0.08, 0.362, 0.3, u + 0.08, 0.362, 20.6, u, 0.362, 20.6], '#ec4899');
      const v = -0.32 + i * 0.18;
      face(items, [0.362, v, 0.3, 0.362, v + 0.08, 0.3, 0.362, v + 0.08, 20.6, 0.362, v, 20.6], '#f472b6');
    }
    windowGrid(items, -0.4, -0.36, 0.36, 0.36, 4, 18, 3, 2, r, { litChance: 0.55, lit: '#fef08a', dark: '#831843' });
    // frosting trim + sawtooth strawberry roof
    face(items, [-0.42, 0.365, 20.2, 0.38, 0.365, 20.2, 0.38, 0.365, 22.4, -0.42, 0.365, 22.4], PAL.white, '#f472b6', 0.6);
    sawtooth(items, -0.42, -0.38, 0.38, 0.38, 21, 3, 7.5, '#ec4899', '#e0f2fe');
  },

  sweetChimney(items, r) {
    box(items, -0.38, -0.34, 0.14, 0.18, 0, 16, '#f9a8d4');
    windowGrid(items, -0.38, -0.34, 0.14, 0.18, 4, 14, 2, 1, r, { litChance: 0.5, dark: '#831843' });
    gable(items, -0.4, -0.36, 0.16, 0.2, 16, 6, 'u', '#db2777');
    // candy-cane striped sugar chimney (classic smoke height ~64px)
    cyl(items, 0.06, 0.06, 0.16, 0.3, 62, PAL.cream, 0.11);
    for (let z = 10; z <= 54; z += 11) {
      cyl(items, 0.06, 0.06, 0.15 - (z / 62) * 0.04, z, z + 5, '#ec4899', 0.15 - ((z + 5) / 62) * 0.04);
    }
    cylBand(items, 0.06, 0.06, 0.125, 63, PAL.white);
    line(items, [0.22, 0.06, 0.6], [0.16, 0.06, 60], '#be185d', 0.9);
  },

  sweetLollipop(items, r) {
    box(items, -0.38, -0.34, 0.34, 0.34, 0, 18, '#fde68a');
    windowGrid(items, -0.38, -0.34, 0.34, 0.34, 4, 15, 3, 1, r, { litChance: 0.5, dark: '#9d174d' });
    // mint striped canopy over door
    face(items, [-0.16, 0.342, 0, 0.16, 0.342, 0, 0.16, 0.342, 9, -0.16, 0.342, 9], '#9d174d', PAL.white, 0.7);
    face(items, [-0.22, 0.34, 9.2, 0.22, 0.34, 9.2, 0.22, 0.44, 7.6, -0.22, 0.44, 7.6], PAL.mint, '#059669', 0.75);
    gable(items, -0.42, -0.38, 0.38, 0.38, 18, 7, 'u', '#f472b6');
    // giant lollipop roof sign
    line(items, [0, 0, 24], [0, 0, 42], PAL.white, 2.4);
    items.push({ d: screenDiscD(0, 0, 48, 10.5), fill: '#ec4899', stroke: '#9d174d', w: 1 });
    items.push({ d: screenDiscD(0, 0, 48, 7.6), fill: PAL.white, stroke: '#f472b6', w: 0.8 });
    items.push({ d: screenDiscD(0, 0, 48, 4.6), fill: '#f472b6', stroke: '#be185d', w: 0.7 });
    items.push({ d: screenDiscD(0, 0, 48, 2.0), fill: PAL.white });
  },

  sweetYard(items, r) {
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#fce7f3', '#f472b6', 0.7);
    const cols = ['#ec4899', '#38bdf8', '#facc15', '#a855f7'];
    for (let i = 0; i < 4; i++) {
      const u = -0.32 + (i % 2) * 0.34, v = -0.28 + Math.floor(i / 2) * 0.32;
      box(items, u, v, u + 0.2, v + 0.18, 0.2, 7 + (i % 2) * 2.5, cols[i]);
    }
    // peppermint syrup drum
    cyl(items, 0.26, 0.24, 0.11, 0.3, 12, '#fb7185', 0.1);
    cylBand(items, 0.26, 0.24, 0.105, 6.5, PAL.white);
    if (r() > 0.5) cylBand(items, 0.26, 0.24, 0.102, 10, PAL.white);
  },

  // ── 3. Plastic Fountains ────────────────────────────────────────────────────
  plasticGeyser(items, r) {
    // sculpted pastel-stone circular basin with sky-blue & magenta bubbling geyser
    cyl(items, 0, 0, 0.42, 0.2, 6.5, '#e2e8f0', 0.4);
    items.push({ d: uvEllipseD(0, 0, 6.6, 0.34), fill: '#38bdf8', stroke: '#0284c7', w: 0.85 });
    items.push({ d: uvEllipseD(0, 0, 6.8, 0.22), fill: '#7dd3fc' });
    // sculpted inner pedestal nozzle
    cyl(items, 0, 0, 0.14, 6.8, 12, '#f0abfc', 0.09);
    // bright sky-blue & magenta geyser plume
    const h = 36 + r() * 7;
    line(items, [0, 0, 12], [0, 0, h], '#38bdf8', 5.2);
    line(items, [0, 0, 14], [0, 0, h - 2], '#e0f2fe', 2.0);
    // arching magenta & cyan splash streams + droplets
    for (const [du, dv, col] of [[-0.18, 0.04, '#ec4899'], [0.18, -0.04, '#22d3ee'], [0.02, 0.18, '#d946ef'], [-0.04, -0.18, '#38bdf8']]) {
      line(items, [0, 0, h - 3], [du, dv, 10], col, 1.5);
      items.push({ d: screenDiscD(du * 0.65, dv * 0.65, h - 5, 2.6), fill: col, stroke: shade(col, 0.5), w: 0.6 });
    }
    // crown splash orb
    items.push({ d: screenDiscD(0, 0, h + 2, 5.4), fill: '#38bdf8', stroke: '#0369a1', w: 0.85 });
    items.push({ d: screenDiscD(-0.04, -0.04, h + 3.5, 2.5), fill: PAL.white });
    items.push({ d: screenDiscD(0.08, 0.06, h - 1, 2.8), fill: '#f472b6', stroke: '#be185d', w: 0.6 });
  },

  plasticBasin(items, r) {
    // dual sculpted pools with magenta & cyan bubbling plastic + chrome collector arch
    cyl(items, -0.18, -0.06, 0.26, 0.2, 6, '#e2e8f0', 0.25);
    items.push({ d: uvEllipseD(-0.18, -0.06, 6.1, 0.2), fill: '#e879f9', stroke: '#a21caf', w: 0.75 });
    cyl(items, 0.18, 0.1, 0.24, 0.2, 6, '#e2e8f0', 0.23);
    items.push({ d: uvEllipseD(0.18, 0.1, 6.1, 0.18), fill: '#38bdf8', stroke: '#0284c7', w: 0.75 });
    // bubbling plastic domes
    for (let i = 0; i < 4; i++) {
      const a = i * 1.6 + r() * 0.4;
      items.push({ d: screenDiscD(-0.18 + Math.cos(a) * 0.08, -0.06 + Math.sin(a) * 0.06, 8 + i * 1.4, 2.3), fill: '#f5d0fe', stroke: '#c026d3', w: 0.6 });
      items.push({ d: screenDiscD(0.18 + Math.cos(a) * 0.07, 0.1 + Math.sin(a) * 0.06, 7.5 + i * 1.2, 2.1), fill: '#bae6fd', stroke: '#0284c7', w: 0.6 });
    }
    // collector manifold pipe bridging the two basins
    line(items, [-0.18, -0.06, 6], [-0.18, -0.06, 18], PAL.steel, 2.2);
    line(items, [0.18, 0.1, 6], [0.18, 0.1, 18], PAL.steel, 2.2);
    line(items, [-0.18, -0.06, 18], [0.18, 0.1, 18], '#cbd5e1', 2.4);
    items.push({ d: screenDiscD(0, 0.02, 20, 3.6), fill: PAL.yellow, stroke: '#a16207', w: 0.75 });
  },

  // ── 4. Toffee Quarry ────────────────────────────────────────────────────────
  toffeePit(items, r) {
    // caramel-gold terraced toffee pit stepping down into glossy butterscotch
    const levels = [
      { b: 0.45, z: 4, col: '#f5c26b' },
      { b: 0.34, z: 0.5, col: '#d98a2b' },
      { b: 0.23, z: -3, col: '#b8651b' },
      { b: 0.12, z: -6.5, col: '#8b4513' },
    ];
    const top = (b, z, col) => face(items, [-b, -b, z, b, -b, z, b, b, z, -b, b, z], col, shade(col, 0.52), 0.75);
    // raised rim sides
    face(items, [-0.45, 0.45, 0, 0.45, 0.45, 0, 0.45, 0.45, 4, -0.45, 0.45, 4], shade('#f5c26b', 0.72), '#78350f', 0.7);
    face(items, [0.45, -0.45, 0, 0.45, 0.45, 0, 0.45, 0.45, 4, 0.45, -0.45, 4], shade('#f5c26b', 0.88), '#78350f', 0.7);
    top(levels[0].b, levels[0].z, levels[0].col);
    for (let i = 1; i < levels.length; i++) {
      const p0 = levels[i - 1], p1 = levels[i];
      const wc = shade(p1.col, 0.92);
      face(items, [-p1.b, -p1.b, p0.z, p1.b, -p1.b, p0.z, p1.b, -p1.b, p1.z, -p1.b, -p1.b, p1.z], wc, shade(wc, 0.55), 0.65);
      face(items, [-p1.b, -p1.b, p0.z, -p1.b, p1.b, p0.z, -p1.b, p1.b, p1.z, -p1.b, -p1.b, p1.z], shade(wc, 0.76), shade(wc, 0.5), 0.65);
      top(p1.b, p1.z, p1.col);
    }
    // shiny amber toffee chunks along the rim
    for (let i = 0; i < 3; i++) {
      const u = -0.34 + i * 0.28 + (r() - 0.5) * 0.04;
      box(items, u, 0.34, u + 0.1, 0.42, 4, 7.5, '#f59e0b', '#78350f');
    }
  },

  toffeeCrane(items, r) {
    // mini quarry crane hoisting a gleaming amber toffee block
    face(items, [-0.44, -0.44, 0.15, 0.44, -0.44, 0.15, 0.44, 0.44, 0.15, -0.44, 0.44, 0.15], '#d99a4e', '#92400e', 0.7);
    // crane base cab
    box(items, -0.36, -0.26, -0.06, 0.04, 0.2, 11, '#facc15', '#854d0e');
    face(items, [-0.32, 0.042, 4.5, -0.12, 0.042, 4.5, -0.12, 0.042, 9, -0.32, 0.042, 9], '#bae6fd', '#854d0e', 0.6);
    // angled jib boom + counterweight
    line(items, [-0.18, -0.1, 10], [0.24, 0.14, 34], '#d97706', 2.8);
    line(items, [-0.22, -0.14, 11], [0.24, 0.14, 34], '#78350f', 1.0);
    // hoist cable & suspended shiny amber block
    const lift = 12 + r() * 4;
    line(items, [0.24, 0.14, 34], [0.24, 0.14, lift + 7], '#475569', 1.1);
    box(items, 0.14, 0.04, 0.34, 0.24, lift, lift + 7, '#f59e0b', '#78350f');
    // specular shine stripe on top of toffee block
    line(items, [0.18, 0.08, lift + 7.2], [0.28, 0.18, lift + 7.2], '#fef3c7', 1.2);
    // resting spare block
    box(items, -0.26, 0.16, -0.02, 0.36, 0.2, 6.5, '#d97706', '#78350f');
  },

  toffeeBlocks(items, r) {
    // neatly cut shiny amber & caramel toffee blocks stacked for shipping
    face(items, [-0.45, -0.45, 0.15, 0.45, -0.45, 0.15, 0.45, 0.45, 0.15, -0.45, 0.45, 0.15], '#eab667', '#92400e', 0.7);
    const cols = ['#f59e0b', '#d97706', '#fbbf24'];
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        const u = -0.34 + col * 0.36, v = -0.3 + row * 0.34;
        const h = 7 + ((row + col) % 2) * 3;
        box(items, u, v, u + 0.26, v + 0.24, 0.2, h, cols[(row * 2 + col) % cols.length], '#78350f');
        line(items, [u + 0.04, v + 0.04, h + 0.2], [u + 0.18, v + 0.16, h + 0.2], '#fef3c7', 1.1);
      }
    }
    // upper stacked caramel cube
    const uTop = -0.28 + (r() > 0.5 ? 0.36 : 0);
    box(items, uTop, -0.24, uTop + 0.2, -0.04, 7.2, 14, '#fbbf24', '#78350f');
    line(items, [uTop + 0.04, -0.2, 14.2], [uTop + 0.15, -0.1, 14.2], '#ffffff', 1.0);
  },

  // ── 5. Cola Wells ───────────────────────────────────────────────────────────
  colaPump(items, r) {
    // fizzy dark-amber cola wellhead pump (playful crimson/cream nodding donkey)
    face(items, [-0.42, -0.42, 0.12, 0.42, -0.42, 0.12, 0.42, 0.42, 0.12, -0.42, 0.42, 0.12], '#b68e65', '#78350f', 0.65);
    box(items, -0.32, -0.18, 0.32, 0.18, 0.15, 2.4, PAL.cream, '#78350f');
    const tilt = (r() - 0.5) * 6;
    // A-frame in cola-red
    line(items, [-0.14, 0.12, 2.4], [0, 0.02, 22], PAL.colaRed, 2.3);
    line(items, [0.14, 0.12, 2.4], [0, 0.02, 22], PAL.colaRed, 2.3);
    line(items, [0, -0.12, 2.4], [0, 0.02, 22], '#991b1b', 1.4);
    // walking beam & horsehead
    line(items, [-0.22, 0.02, 22 - tilt], [0.22, 0.02, 22 + tilt], PAL.cream, 3.2);
    line(items, [-0.22, 0.02, 22 - tilt], [-0.22, 0.02, 29 - tilt], PAL.colaRed, 3.0);
    // wellhead with fizzy dark-amber cola foam collar
    cyl(items, -0.22, 0.02, 0.08, 2.4, 7, PAL.cola, 0.07);
    items.push({ d: uvEllipseD(-0.22, 0.02, 7.2, 0.095), fill: PAL.colaFoam, stroke: '#92400e', w: 0.6 });
    line(items, [-0.22, 0.02, 7.2], [-0.22, 0.02, 22 - tilt], '#451a03', 1.1);
    // counterweight disc
    items.push({ d: screenDiscD(0.22, 0.02, 22 + tilt, 4.4), fill: PAL.colaRed, stroke: '#7f1d1d', w: 0.85 });
    line(items, [-0.3, 0.28, 1.4], [0.34, 0.28, 1.4], PAL.cola, 2.2);
  },

  colaCapTank(items, r) {
    // giant dark-amber cola tank topped with a giant red-and-white crimped bottle cap
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#bfa07a', '#78350f', 0.65);
    cyl(items, -0.04, 0.02, 0.31, 0.4, 21, PAL.cola, 0.3);
    // iconic cream fizz band around tank belly
    cyl(items, -0.04, 0.02, 0.312, 9, 13, PAL.colaFoam, 0.308);
    // giant red bottle-cap lid
    cyl(items, -0.04, 0.02, 0.34, 21, 25.5, PAL.colaRed, 0.33);
    items.push({ d: uvEllipseD(-0.04, 0.02, 25.6, 0.22), fill: PAL.white, stroke: '#991b1b', w: 0.7 });
    items.push({ d: uvEllipseD(-0.04, 0.02, 25.7, 0.12), fill: PAL.colaRed });
    // fizz bubbles rising slightly near cap rim
    if (r() >= 0) {
      items.push({ d: screenDiscD(0.22, 0.18, 27.5, 2.2), fill: PAL.colaFoam, stroke: '#92400e', w: 0.5 });
      items.push({ d: screenDiscD(0.16, 0.22, 31, 1.6), fill: PAL.white, stroke: '#92400e', w: 0.45 });
    }
    line(items, [-0.36, 0.02, 0.6], [-0.36, 0.02, 22], PAL.silver, 1.1);
  },

  colaFizzyVat(items, r) {
    // twin pressurized cola vats with frothy foam crowns
    cyl(items, -0.18, -0.1, 0.2, 0.3, 17, '#7c2d12', 0.19);
    items.push({ d: uvEllipseD(-0.18, -0.1, 17.3, 0.21), fill: PAL.colaFoam, stroke: '#78350f', w: 0.7 });
    cyl(items, 0.18, 0.16, 0.18, 0.3, 14, PAL.cola, 0.17);
    items.push({ d: uvEllipseD(0.18, 0.16, 14.3, 0.19), fill: PAL.colaFoam, stroke: '#78350f', w: 0.7 });
    line(items, [-0.18, -0.1, 10], [0.18, 0.16, 10], PAL.colaRed, 2.0);
    items.push({ d: screenDiscD(0, 0.03, 12.5 + r() * 0.5, 3.2), fill: PAL.colaRed, stroke: '#7f1d1d', w: 0.75 });
  },

  // ── 6. Fizzy Drink Factory ──────────────────────────────────────────────────
  fizzyPlant(items, r) {
    // emerald-and-teal bottling plant hall
    box(items, -0.4, -0.36, 0.36, 0.36, 0, 21, PAL.emerald);
    // teal accent plinth
    face(items, [-0.402, 0.362, 0, 0.362, 0.362, 0, 0.362, 0.362, 4.5, -0.402, 0.362, 4.5], '#0f766e');
    face(items, [0.362, -0.362, 0, 0.362, 0.362, 0, 0.362, 0.362, 4.5, 0.362, -0.362, 4.5], '#0d9488');
    windowGrid(items, -0.4, -0.36, 0.36, 0.36, 5, 19, 4, 2, r, { litChance: 0.45, lit: '#a7f3d0', dark: '#134e4a' });
    sawtooth(items, -0.42, -0.38, 0.38, 0.38, 21, 3, 8, '#0f766e', '#cffafe');
    // rooftop fizz bubbles
    soapBubble(items, -0.14, 0.06, 34, 3.0, '#34d399');
    soapBubble(items, 0.12, -0.06, 38, 2.3, '#22d3ee');
  },

  sodaCanSilo(items, r) {
    // giant upright emerald-and-teal soda-can silo with metallic top lid & pull tab
    box(items, -0.4, -0.36, -0.08, -0.04, 0, 12, '#0d9488');
    cyl(items, 0.06, 0.06, 0.28, 0.4, 5.5, PAL.silver, 0.29);
    cyl(items, 0.06, 0.06, 0.29, 5.5, 44, PAL.emerald, 0.29);
    // diagonal teal & yellow fizz stripe around can body
    cyl(items, 0.06, 0.06, 0.294, 20, 29, PAL.teal, 0.294);
    cyl(items, 0.06, 0.06, 0.296, 24, 26.5, PAL.yellow, 0.296);
    // tapered metallic silver can top + pull tab
    cyl(items, 0.06, 0.06, 0.29, 44, 48, PAL.silver, 0.24);
    items.push({ d: uvEllipseD(0.06, 0.06, 48.2, 0.2), fill: '#94a3b8', stroke: '#475569', w: 0.7 });
    items.push({ d: uvEllipseD(0.11, 0.04, 48.5, 0.07, 0.045), fill: '#e2e8f0', stroke: '#334155', w: 0.65 });
    // fizzy sparkle bubbles above can
    soapBubble(items, 0.04, 0.08, 54 + r() * 2, 3.2, '#6ee7b7');
    soapBubble(items, 0.15, 0.0, 59, 2.2, '#38bdf8');
  },

  fizzyBottling(items, r) {
    // teal bottling annex with bottle line & twin carbonators
    box(items, -0.38, -0.32, 0.12, 0.28, 0, 16, '#14b8a6');
    windowGrid(items, -0.38, -0.32, 0.12, 0.28, 4, 14, 3, 1, r, { litChance: 0.6, lit: '#fef08a', dark: '#115e59' });
    gable(items, -0.4, -0.34, 0.14, 0.3, 16, 6.5, 'u', '#047857');
    cyl(items, 0.28, -0.14, 0.12, 0.3, 24, '#34d399', 0.11);
    cylBand(items, 0.28, -0.14, 0.115, 24.4, PAL.silver);
    cyl(items, 0.28, 0.18, 0.11, 0.3, 20, '#22d3ee', 0.1);
    cylBand(items, 0.28, 0.18, 0.105, 20.4, PAL.silver);
    line(items, [0.12, 0.04, 10], [0.28, -0.14, 10], PAL.silver, 1.8);
  },

  fizzyCrates(items, r) {
    // emerald/cyan/yellow soda crate yard
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#6ee7b7', '#059669', 0.7);
    const cols = ['#10b981', '#06b6d4', '#facc15', '#34d399'];
    for (let i = 0; i < 4; i++) {
      const u = -0.32 + (i % 2) * 0.34, v = -0.28 + Math.floor(i / 2) * 0.32;
      box(items, u, v, u + 0.2, v + 0.2, 0.2, 6 + (i % 2) * 3, cols[i]);
    }
    cyl(items, 0.26, -0.24, 0.09, 0.3, 11 + r() * 2, PAL.silver, 0.085);
  },

  // ── 7. Bubble Generator ─────────────────────────────────────────────────────
  bubbleDome(items, r) {
    // retro-futuristic pastel dome with iridescent floating soap bubbles
    cyl(items, 0, 0, 0.4, 0.2, 9, '#a5b4fc', 0.39);
    // stepped retro-futuristic dome tiers
    cyl(items, 0, 0, 0.36, 9, 17, '#c4b5fd', 0.28);
    cyl(items, 0, 0, 0.28, 17, 24, '#ddd6fe', 0.16);
    cyl(items, 0, 0, 0.16, 24, 28, '#f5d0fe', 0.06);
    // chrome emitter ring & spire
    cylBand(items, 0, 0, 0.39, 9.2, PAL.silver);
    line(items, [0, 0, 28], [0, 0, 38], '#6366f1', 2.0);
    items.push({ d: screenDiscD(0, 0, 39, 3.6), fill: '#38bdf8', stroke: '#4338ca', w: 0.8 });
    // glowing porthole on base
    items.push({ d: screenDiscD(-0.14, 0.32, 5.2, 2.8), fill: '#67e8f9', stroke: '#4338ca', w: 0.7 });
    items.push({ d: screenDiscD(0.26, 0.12, 5.2, 2.8), fill: '#67e8f9', stroke: '#4338ca', w: 0.7 });
    // iridescent floating soap bubbles rising into the air
    const bHues = ['#67e8f9', '#f0abfc', '#93c5fd', '#fbcfe8'];
    for (let i = 0; i < 4; i++) {
      const bu = (r() - 0.5) * 0.44, bv = (r() - 0.5) * 0.4;
      soapBubble(items, bu, bv, 44 + i * 7, 3.4 + (i % 2) * 1.4, bHues[i % bHues.length]);
    }
  },

  bubbleBlower(items, r) {
    // playful pastel trumpet-nozzle bubble blower tower
    box(items, -0.32, -0.28, 0.28, 0.28, 0, 12, '#93c5fd');
    cyl(items, 0, 0, 0.14, 12, 24, '#c084fc', 0.1);
    // flared trumpet bell
    cyl(items, 0, 0, 0.1, 24, 32, '#f472b6', 0.24);
    items.push({ d: uvEllipseD(0, 0, 32.2, 0.18), fill: '#bae6fd', stroke: '#be185d', w: 0.7 });
    // ascending trail of iridescent bubbles
    soapBubble(items, 0.02, -0.02, 39, 4.6, '#67e8f9');
    soapBubble(items, -0.1, 0.06, 48, 3.8, '#f0abfc');
    soapBubble(items, 0.12 + (r() - 0.5) * 0.08, -0.08, 56, 3.0, '#93c5fd');
  },

  bubblePool(items, r) {
    // circular pastel soap-solution basin with shimmering liquid & floating bubbles
    cyl(items, 0, 0, 0.42, 0.2, 5.5, '#e9d5ff', 0.41);
    items.push({ d: uvEllipseD(0, 0, 5.7, 0.35), fill: '#7dd3fc', stroke: '#7c3aed', w: 0.8 });
    items.push({ d: uvEllipseD(0, 0, 5.9, 0.22), fill: '#e0f2fe' });
    // foam bubbles resting on pool & lifting off
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + r() * 0.4;
      soapBubble(items, Math.cos(a) * 0.18, Math.sin(a) * 0.16, 7.5 + (i % 3) * 3.5, 2.5 + (i % 2) * 1.1, i % 2 ? '#f0abfc' : '#67e8f9');
    }
  },

  // ── 8. Battery Farm ─────────────────────────────────────────────────────────
  batteryRack(items, r) {
    // rows of giant lime-green & copper AA battery cells in dark charging racks
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#a3e635', '#4d7c0f', 0.7);
    // charging rack base rails
    box(items, -0.38, -0.34, 0.38, -0.06, 0.2, 3, PAL.slate);
    box(items, -0.38, 0.06, 0.38, 0.34, 0.2, 3, PAL.slate);
    const cols = [PAL.lime, '#65a30d', '#a3e635'];
    for (let row = 0; row < 2; row++) {
      const v = row === 0 ? -0.2 : 0.2;
      for (let col = 0; col < 3; col++) {
        const u = -0.26 + col * 0.26;
        aaBattery(items, u, v, 0.095, 19 + ((row + col) % 2) * 3, cols[(row + col) % cols.length]);
      }
    }
    // yellow power busbar linking the back row
    line(items, [-0.34, -0.32, 3.4 + (r() > 0.5 ? 0.2 : 0)], [0.34, -0.32, 3.4], PAL.yellow, 1.4);
  },

  batteryCells(items, r) {
    // giant hero AA battery towers with copper caps & lightning accent
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#bef264', '#4d7c0f', 0.7);
    aaBattery(items, -0.18, -0.12, 0.15, 32, PAL.lime);
    aaBattery(items, 0.18, 0.14, 0.14, 27 + Math.round(r() * 3), '#65a30d');
    aaBattery(items, 0.16, -0.2, 0.11, 22, '#a3e635');
    // connecting copper bus cable
    line(items, [-0.18, -0.12, 4], [0.18, 0.14, 4], PAL.copper, 2.0);
  },

  batteryCharger(items, r) {
    // charging substation shed with glowing charge-level bars & copper insulators
    box(items, -0.36, -0.32, 0.32, 0.3, 0, 16, '#84cc16');
    gable(items, -0.4, -0.36, 0.36, 0.34, 16, 7, 'u', PAL.slate);
    // glowing amber/green charge-level indicator bars on front wall
    for (let i = 0; i < 3; i++) {
      const z = 4 + i * 3.4;
      face(items, [-0.22, 0.302, z, 0.14, 0.302, z, 0.14, 0.302, z + 2, -0.22, 0.302, z + 2], i === 2 ? PAL.yellow : '#bef264', '#365314', 0.55);
    }
    // twin copper charging coils on roof/yard
    cyl(items, -0.22, -0.1, 0.06, 20, 29, PAL.copper, 0.05);
    cyl(items, 0.12, -0.1, 0.06, 20, 29, PAL.copper, 0.05);
    line(items, [-0.22, -0.1, 28 + (r() > 0.5 ? 0.5 : 0)], [0.12, -0.1, 28], PAL.yellow, 1.2);
  },

  // ── 9. Toy Factory ──────────────────────────────────────────────────────────
  toyBlockHall(items, r) {
    // stacked colorful magenta / yellow / cyan toy-block factory hall
    box(items, -0.4, -0.36, 0.36, 0.36, 0, 13, PAL.magenta);
    box(items, -0.34, -0.3, 0.3, 0.3, 13, 24, PAL.yellow);
    box(items, -0.22, -0.2, 0.2, 0.2, 24, 31, PAL.cyan);
    windowGrid(items, -0.4, -0.36, 0.36, 0.36, 3, 11, 4, 1, r, { litChance: 0.55, lit: '#fef08a', dark: '#581c87' });
    windowGrid(items, -0.34, -0.3, 0.3, 0.3, 15, 22, 3, 1, r, { litChance: 0.45, lit: '#ffffff', dark: '#0369a1' });
    // toy brick studs on top cyan block
    for (const [u, v] of [[-0.1, -0.08], [0.08, -0.08], [-0.1, 0.08], [0.08, 0.08]]) {
      cyl(items, u, v, 0.055, 31, 33.5, PAL.cyan, 0.055);
    }
  },

  toyGearTower(items, r) {
    // cyan-and-magenta wing with giant golden toothed gear & striped chimney
    box(items, -0.38, -0.34, 0.34, 0.34, 0, 20, PAL.cyan);
    gable(items, -0.4, -0.36, 0.36, 0.36, 20, 7, 'v', PAL.magenta);
    // giant mechanical yellow gear mounted on front face
    items.push({ d: gearD(-0.02, 0.345, 11, 9.5, 6.8, 8), fill: PAL.yellow, stroke: '#a16207', w: 0.85 });
    items.push({ d: screenDiscD(-0.02, 0.345, 11, 3.0), fill: '#ec4899', stroke: '#831843', w: 0.7 });
    // playful colorful chimney stack
    cyl(items, 0.22, -0.18, 0.1, 20, 52, '#f43f5e', 0.085);
    cyl(items, 0.22, -0.18, 0.095, 34, 41, PAL.yellow, 0.092);
    cylBand(items, 0.22, -0.18, 0.092, 53 + (r() > 0.5 ? 0.5 : 0), PAL.cyan);
  },

  toyTrainRoof(items, r) {
    // yellow & magenta factory hall crowned with a playful toy-train roof sign
    box(items, -0.4, -0.34, 0.36, 0.34, 0, 18, '#fbbf24');
    windowGrid(items, -0.4, -0.34, 0.36, 0.34, 4, 15, 4, 1, r, { litChance: 0.5, dark: '#701a75' });
    box(items, -0.42, -0.36, 0.38, 0.36, 18, 20.5, PAL.magenta);
    // miniature toy-train locomotive perched on the roof!
    box(items, -0.26, -0.12, 0.04, 0.12, 20.5, 29, '#ef4444'); // red boiler
    box(items, 0.04, -0.14, 0.24, 0.14, 20.5, 34, '#3b82f6');  // blue cab
    box(items, 0.02, -0.16, 0.26, 0.16, 34, 36.2, PAL.yellow); // yellow cab roof
    cyl(items, -0.16, 0, 0.055, 29, 36, PAL.yellow, 0.075);     // flared funnel
    // toy wheels
    for (const u of [-0.18, -0.02, 0.14]) {
      items.push({ d: screenDiscD(u, 0.13, 21.5, 2.8), fill: PAL.yellow, stroke: '#7f1d1d', w: 0.7 });
    }
  },

  toyYard(items, r) {
    // yard with oversized colorful toy blocks & crates
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#f5d0fe', '#c026d3', 0.7);
    box(items, -0.34, -0.28, -0.1, -0.04, 0.2, 10, '#ef4444');
    box(items, -0.04, -0.28, 0.2, -0.04, 0.2, 8.5, '#38bdf8');
    box(items, -0.22, -0.22, 0.02, 0.02, 10.2, 18, PAL.yellow);
    box(items, 0.08, 0.12, 0.34, 0.34, 0.2, 7.5 + (r() > 0.5 ? 2 : 0), PAL.magenta);
    box(items, -0.32, 0.14, -0.1, 0.36, 0.2, 6.5, PAL.mint);
  },

  // ── 10. Toy Shop ────────────────────────────────────────────────────────────
  toyShopFront(items, r) {
    // whimsical striped-awning toy boutique with colorful display windows
    box(items, -0.38, -0.34, 0.36, 0.34, 0, 18, '#fbcfe8');
    // bright cyan display windows with colorful toy shapes inside
    face(items, [-0.3, 0.342, 2.5, -0.06, 0.342, 2.5, -0.06, 0.342, 10.5, -0.3, 0.342, 10.5], '#bae6fd', '#be185d', 0.7);
    face(items, [0.06, 0.342, 2.5, 0.3, 0.342, 2.5, 0.3, 0.342, 10.5, 0.06, 0.342, 10.5], '#bae6fd', '#be185d', 0.7);
    items.push({ d: screenDiscD(-0.18, 0.345, 6, 2.2), fill: '#ef4444' });
    items.push({ d: screenDiscD(0.18, 0.345, 6, 2.2), fill: PAL.yellow });
    // red-and-white striped storefront awning
    for (let i = 0; i < 6; i++) {
      const u0 = -0.38 + i * 0.125, u1 = u0 + 0.125;
      face(items, [u0, 0.34, 12.2, u1, 0.34, 12.2, u1, 0.46, 9.6, u0, 0.46, 9.6], i % 2 === 0 ? '#ef4444' : PAL.white, '#991b1b', 0.55);
    }
    windowGrid(items, -0.38, -0.34, 0.36, 0.34, 12.5, 17, 3, 1, r, { litChance: 0.65, lit: '#fef08a', dark: '#0369a1' });
    gable(items, -0.42, -0.38, 0.4, 0.38, 18, 9, 'u', '#a855f7');
  },

  toyShopStar(items, r) {
    // boutique tower wing topped with a giant golden star sign
    box(items, -0.34, -0.32, 0.32, 0.32, 0, 21, '#67e8f9');
    windowGrid(items, -0.34, -0.32, 0.32, 0.32, 4, 18, 3, 2, r, { litChance: 0.6, lit: '#fef08a', dark: '#0e7490' });
    // pastel striped awning on right face
    for (let i = 0; i < 4; i++) {
      const v0 = -0.28 + i * 0.14, v1 = v0 + 0.14;
      face(items, [0.32, v0, 10.5, 0.32, v1, 10.5, 0.43, v1, 8.2, 0.43, v0, 8.2], i % 2 === 0 ? '#ec4899' : PAL.white, '#9d174d', 0.55);
    }
    gable(items, -0.38, -0.36, 0.36, 0.36, 21, 8, 'v', '#ec4899');
    // giant golden star sign mounted above the gable
    line(items, [0, 0, 28], [0, 0, 38], '#a16207', 2.0);
    items.push({ d: starD(0, 0, 44, 11.5, 5.0), fill: PAL.yellow, stroke: '#b45309', w: 0.95 });
    items.push({ d: starD(0, 0, 44, 5.2, 2.3), fill: '#fef9c3' });
  },

  toyShopCorner(items, r) {
    // cheerful butter-yellow & lilac boutique wing with arched display bay
    box(items, -0.36, -0.32, 0.34, 0.32, 0, 16, '#fde68a');
    windowGrid(items, -0.36, -0.32, 0.34, 0.32, 3.5, 14, 3, 1, r, { litChance: 0.55, lit: '#bae6fd', dark: '#9333ea' });
    gable(items, -0.4, -0.36, 0.38, 0.36, 16, 8, 'u', '#f472b6');
    // colorful pennant bunting across front eave
    line(items, [-0.36, 0.33, 15.5], [0.34, 0.33, 15.5], '#7e22ce', 0.8);
    const flags = ['#ef4444', '#38bdf8', '#facc15', '#10b981'];
    for (let i = 0; i < 4; i++) {
      const u = -0.26 + i * 0.16;
      face(items, [u, 0.33, 15.5, u + 0.1, 0.33, 15.5, u + 0.05, 0.33, 12.6], flags[i], shade(flags[i], 0.5), 0.5);
    }
  },

  toyShopCourtyard(items, r) {
    // boutique gift-box courtyard & pinwheel stand
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#fae8ff', '#d946ef', 0.7);
    // oversized gift-wrapped boxes with ribbons
    box(items, -0.32, -0.22, -0.08, 0.02, 0.2, 8.5, '#f43f5e');
    line(items, [-0.2, -0.22, 8.7], [-0.2, 0.02, 8.7], PAL.yellow, 1.4);
    box(items, 0.08, -0.24, 0.32, 0.0, 0.2, 7.5, '#38bdf8');
    line(items, [0.2, -0.24, 7.7], [0.2, 0.0, 7.7], PAL.pinkLight, 1.4);
    // playful pinwheel post
    line(items, [-0.02, 0.24, 0.2], [-0.02, 0.24, 18], PAL.white, 1.8);
    items.push({ d: starD(-0.02, 0.24, 19 + (r() > 0.5 ? 0.5 : 0), 6.2, 2.5), fill: '#ec4899', stroke: '#831843', w: 0.7 });
  },

  // ── 11. Sugar Mine ──────────────────────────────────────────────────────────
  sugarHeadframe(items, r) {
    // frosted cream winding house + pastel-blue lattice headframe with pink/gold sheave
    box(items, -0.36, 0.08, 0.04, 0.4, 0, 12.5, '#e0f2fe', '#0369a1');
    windowGrid(items, -0.36, 0.08, 0.04, 0.4, 4, 10.5, 2, 1, r, { litChance: 0.5, lit: '#fef08a', dark: '#0369a1' });
    cyl(items, -0.3, 0.34, 0.05, 12.5, 24, '#f9a8d4', 0.045);
    const apex = [-0.14, 0.2, 47];
    const legs = [[-0.28, 0.02], [0.0, 0.02], [-0.28, 0.38], [0.0, 0.38]];
    for (const [u, v] of legs) line(items, [u, v, 2], apex, '#38bdf8', 1.8);
    for (let i = 1; i <= 3; i++) {
      const k = i / 4;
      const u0 = -0.28 + (apex[0] + 0.28) * k, u1 = 0.0 + (apex[0] - 0.0) * k;
      const v0 = 0.02 + (apex[1] - 0.02) * k, v1 = 0.38 + (apex[1] - 0.38) * k;
      const z = 2 + 45 * k;
      line(items, [u0, v0, z], [u1, v0, z], '#7dd3fc', 1.0);
      line(items, [u0, v1, z], [u1, v1, z], '#7dd3fc', 1.0);
      line(items, [u0, v0, z], [u0, v1, z], '#7dd3fc', 1.0);
    }
    // pastel-pink & gold head pulley wheel
    items.push({ d: screenDiscD(apex[0], apex[1], apex[2] + 3, 6.2), fill: '#f472b6', stroke: '#9d174d', w: 1 });
    items.push({ d: screenDiscD(apex[0], apex[1], apex[2] + 3, 2.0), fill: PAL.yellow });
    // inclined skip track
    line(items, [0.26, 0.34, 1], [-0.12, 0.22, 41], '#0284c7', 1.2);
  },

  sugarMounds(items, r) {
    // sparkling white sugar-crystal mounds with faceted sugar-cube prisms
    sugarMound(items, r, -0.14, 0.06, 0.27, 13);
    sugarMound(items, r, 0.22, 0.18, 0.18, 9);
    // giant sparkling sugar-cube crystals at base
    box(items, 0.14, -0.26, 0.3, -0.1, 0.2, 6.5, PAL.white, '#94a3b8');
    box(items, -0.34, 0.24, -0.2, 0.38, 0.2, 5.2, '#f1f5f9', '#94a3b8');
    items.push({ d: starD(0.22, -0.18, 8.2, 2.6, 1.0), fill: PAL.white, stroke: '#38bdf8', w: 0.45 });
  },

  sugarConveyor(items, r) {
    // pastel-teal belt conveyor discharging sparkling white sugar onto a mound
    sugarMound(items, r, 0.12, 0.14, 0.23, 10.5);
    const A = [-0.42, -0.34], B = [0.02, 0.04];
    for (const t of [0.24, 0.52, 0.8]) {
      const u = A[0] + (B[0] - A[0]) * t, v = A[1] + (B[1] - A[1]) * t, z = 2.5 + 12 * t;
      line(items, [u, v, 0], [u, v, z - 1], '#0d9488', 1.3);
      line(items, [u - 0.04, v - 0.03, 0], [u, v, z - 1], '#14b8a6', 0.75);
    }
    line(items, [A[0], A[1], 2.5], [B[0], B[1], 14.5], '#0f766e', 3.6);
    line(items, [A[0], A[1], 3.7], [B[0], B[1], 15.7], PAL.white, 1.6);
    items.push({ d: screenDiscD(B[0], B[1], 14.5, 3.2), fill: '#38bdf8', stroke: '#0369a1', w: 0.8 });
    items.push({ d: screenDiscD(B[0], B[1], 14.5, 1.1), fill: PAL.white });
  },

  sugarShed(items, r) {
    // frosted pastel-lavender & cream sugar-bagging shed with sugar sacks
    box(items, -0.34, -0.3, 0.32, 0.28, 0, 14, '#e0e7ff', '#4f46e5');
    windowGrid(items, -0.34, -0.3, 0.32, 0.28, 4, 12, 2, 1, r, { litChance: 0.45, lit: '#fef08a', dark: '#3730a3' });
    face(items, [-0.12, 0.282, 0, 0.14, 0.282, 0, 0.14, 0.282, 8.5, -0.12, 0.282, 8.5], '#c7d2fe', '#4f46e5', 0.65);
    gable(items, -0.38, -0.34, 0.36, 0.32, 14, 8, 'u', '#38bdf8');
    // stacked white sugar sacks beside loading bay
    for (let i = 0; i < 3; i++) {
      items.push({ d: uvEllipseD(-0.24 + i * 0.12, 0.38, 1.5, 0.055, 0.042), fill: PAL.white, stroke: '#94a3b8', w: 0.55 });
    }
  },
};

/** Normalize a Toyland industry type ID, or return null if not one of the 11 Toyland industries. */
function normalizeToylandId(typeId) {
  const s = String(typeId || '').toLowerCase();
  return TOYLAND_ID_SET.has(s) ? s : null;
}

/**
 * Resolve the piece name for a Toyland industry tile at local offset (dx, dy) in a w-wide footprint.
 * @param {string} typeId
 * @param {number} dx
 * @param {number} dy
 * @param {number} w
 * @returns {string|null}
 */
export function toylandIndPiece(typeId, dx, dy, w) {
  const id = normalizeToylandId(typeId);
  if (!id) return null;
  const layout = TOYLAND_LAYOUT[id];
  const i = dy * Math.max(1, w | 0) + dx;
  return layout[((i % layout.length) + layout.length) % layout.length];
}

/**
 * Build the deterministic SVG scene of one Toyland industry tile.
 * @param {string} typeId one of {@link TOYLAND_SVG_IDS}
 * @param {string} [piece] piece name from {@link TOYLAND_LAYOUT} (defaults to first piece of typeId)
 * @param {number} [variant=0] 0..3 deterministic detail jitter
 * @returns {{w:number,h:number,ax:number,ay:number,items:object[]}|null}
 */
export function toylandIndScene(typeId, piece, variant = 0) {
  const id = normalizeToylandId(typeId);
  if (!id) return null;
  const layout = TOYLAND_LAYOUT[id];
  const resolvedPiece = piece && PIECES[piece] ? piece : layout[0];
  const v = Math.abs(variant | 0) % 4;
  const r = texRng(v * 17 + resolvedPiece.length * 103 + id.length * 11);
  const g = TOYLAND_GROUND[id];
  const items = [];
  // ground pad + subtle pastel apron inset
  face(items, [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], g, shade(g, 0.8), 0.7);
  face(items, [-0.42, -0.42, 0.05, 0.42, -0.42, 0.05, 0.42, 0.42, 0.05, -0.42, 0.42, 0.05], shade(g, 1.05));
  PIECES[resolvedPiece](items, r);
  return { w: TILE_W, h: TILE_H + TALL, ax: HALF_W, ay: HALF_H + TALL, items };
}

/**
 * Standalone SVG document of a Toyland industry scene (inspection / tests).
 * @param {{w:number,h:number,ax:number,ay:number,items:object[]}|null} scene
 * @returns {string}
 */
export function toylandIndSceneSvg(scene) {
  if (!scene || !Array.isArray(scene.items)) return '';
  let body = '';
  for (const it of scene.items) {
    const m = it.m ? ` transform="matrix(${it.m.map(f1).join(' ')})"` : '';
    const stroke = it.stroke
      ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round" stroke-linecap="round"`
      : '';
    const op = it.alpha !== undefined && it.alpha !== null ? ` opacity="${f1(it.alpha)}"` : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${op}${m}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/**
 * Draw a Toyland industry scene onto a sprite context (origin = tile centre).
 * Returns false without Path2D/document or when scene is null.
 */
export function drawToylandIndScene(ctx, scene) {
  if (!toylandIndSvgReady() || !scene) return false;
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
    ctx.globalAlpha = it.alpha !== undefined && it.alpha !== null ? it.alpha : 1;
    let p = paths.get(it.d);
    if (!p) { p = new Path2D(it.d); paths.set(it.d, p); }
    if (it.fill) { ctx.fillStyle = it.fill; ctx.fill(p); }
    if (it.stroke) {
      ctx.strokeStyle = it.stroke;
      ctx.lineWidth = it.w || 1;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke(p);
    }
  }
  ctx.restore();
  return true;
}

/** Whether the synchronous Path2D backend is available (browser). */
export function toylandIndSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/** Sprite cache keyed by "typeId:piece:variant". */
const sprites = new Map();

/**
 * Resolve and draw one Toyland industry tile in pure-code SVG vector style.
 * Matches vectorIndustryTile(typeId, dx, dy, w, variant) contract in js/renderer/svg/industrySvg.js.
 * @param {string} typeId Toyland industry type id (e.g. 'sweet_factory')
 * @param {number} dx local offset in the footprint
 * @param {number} dy local offset in the footprint
 * @param {number} w footprint width
 * @param {number} [variant=0] deterministic detail jitter variant
 * @returns {{sprite:import('../../sprites/canvas.js').Sprite, piece:string}|null}
 */
export function vectorToylandIndustryTile(typeId, dx, dy, w, variant = 0) {
  if (!toylandIndSvgReady()) return null;
  const id = normalizeToylandId(typeId);
  if (!id) return null;
  const piece = toylandIndPiece(id, dx, dy, w);
  const v = Math.abs(variant | 0) % 4;
  const key = id + ':' + piece + ':' + v;
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = toylandIndScene(id, piece, v);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawToylandIndScene(ctx, scene));
    sprites.set(key, sp);
  }
  return sp ? { sprite: sp, piece } : null;
}

/** Clear the Toyland industry sprite cache. */
export function clearToylandIndSprites() {
  sprites.clear();
}

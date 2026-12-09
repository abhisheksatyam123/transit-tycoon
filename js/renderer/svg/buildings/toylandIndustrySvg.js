/**
 * Pure-code SVG-authored Toyland industry art (render-only).
 * Covers all 11 Toyland industries from js/config/industries.js so the entire game has 100%
 * pure-code SVG industry coverage with zero raster fallback.
 *
 * Every tile is described as a deterministic SVG scene in sprite space (origin = tile centre,
 * y up = negative) using the same isometric P(u, v, z) projection (HALF_W=32, HALF_H=16),
 * flat-shaded isometric lighting (left dark, right mid, top light), crisp 1px outlines,
 * soft ground contact shadows, glossy tank/vat speculars, striped awnings, and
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
  shadow: '#1e1b2e',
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
function line(items, a, b, stroke, w = 1.1, alpha = null) {
  const p = P(a[0], a[1], a[2]), q = P(b[0], b[1], b[2]);
  const it = { d: 'M' + f1(p[0]) + ' ' + f1(p[1]) + 'L' + f1(q[0]) + ' ' + f1(q[1]), stroke, w };
  if (alpha !== null) it.alpha = alpha;
  items.push(it);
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
function gearD(u, v, z, rOut, rIn, teeth = 8, phase = 0) {
  const [cx, cy] = P(u, v, z);
  const pts = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = phase + i * step;
    pts.push([cx + rIn * Math.cos(a), cy + rIn * Math.sin(a)]);
    pts.push([cx + rOut * Math.cos(a + step * 0.16), cy + rOut * Math.sin(a + step * 0.16)]);
    pts.push([cx + rOut * Math.cos(a + step * 0.5), cy + rOut * Math.sin(a + step * 0.5)]);
    pts.push([cx + rIn * Math.cos(a + step * 0.66), cy + rIn * Math.sin(a + step * 0.66)]);
  }
  return polyD(pts);
}

/** Soft isometric contact shadow under a box footprint. */
function groundShadow(items, u0, v0, u1, v1, pad = 0.045, alpha = 0.2) {
  face(
    items,
    [u0 - pad, v0 - pad, 0.08, u1 + pad, v0 - pad, 0.08, u1 + pad, v1 + pad, 0.08, u0 - pad, v1 + pad, 0.08],
    PAL.shadow,
    null,
    0,
    alpha,
  );
}

/** Soft elliptical contact shadow under a cylinder or dome. */
function cylShadow(items, u, v, r, alpha = 0.2) {
  items.push({ d: uvEllipseD(u + 0.025, v + 0.03, 0.08, r * 1.12, r * 1.06), fill: PAL.shadow, alpha });
}

/** Axis-aligned isometric box: left dark (0.72), right mid (0.88), top light (1.14), crisp outline. */
function box(items, u0, v0, u1, v1, z0, z1, color, outlineColor = null) {
  const e = outlineColor || shade(color, 0.44);
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, 0.72), e, 0.85);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, 0.88), e, 0.85);
  face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], shade(color, 1.14), e, 0.85);
}

/** Subtle architectural plinth / cornice trim band wrapping the two visible faces of a box. */
function wallBand(items, u0, v0, u1, v1, z0, z1, color, outlineColor = null) {
  const e = outlineColor || shade(color, 0.48);
  face(items, [u0 - 0.006, v1 + 0.006, z0, u1 + 0.006, v1 + 0.006, z0, u1 + 0.006, v1 + 0.006, z1, u0 - 0.006, v1 + 0.006, z1], shade(color, 0.78), e, 0.6);
  face(items, [u1 + 0.006, v0 - 0.006, z0, u1 + 0.006, v1 + 0.006, z0, u1 + 0.006, v1 + 0.006, z1, u1 + 0.006, v0 - 0.006, z1], shade(color, 0.94), e, 0.6);
}

/** Gable roof over a box footprint with crisp ridge cap & eave highlight. */
function gable(items, u0, v0, u1, v1, z, rh, ridge, color) {
  const e = shade(color, 0.38);
  const hi = shade(color, 1.24);
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [u0, v0, z, u1, v0, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 0.98), e, 0.85);
    face(items, [u1, v0, z, u1, vm, z + rh, u1, v1, z], shade(color, 0.82), e, 0.85);
    face(items, [u0, v1, z, u1, v1, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 0.7), e, 0.85);
    // crisp ridge cap & sunlit front eave edge
    line(items, [u0, vm, z + rh + 0.2], [u1, vm, z + rh + 0.2], hi, 1.15);
    line(items, [u0, v1, z + 0.1], [u1, v1, z + 0.1], shade(color, 0.48), 0.9);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [u0, v0, z, u0, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 0.7), e, 0.85);
    face(items, [u0, v1, z, um, v1, z + rh, u1, v1, z], shade(color, 0.8), e, 0.85);
    face(items, [u1, v0, z, u1, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 0.96), e, 0.85);
    line(items, [um, v0, z + rh + 0.2], [um, v1, z + rh + 0.2], hi, 1.15);
    line(items, [u1, v0, z + 0.1], [u1, v1, z + 0.1], shade(color, 0.48), 0.9);
  }
}

/** Vertical cylinder / truncated cone with glossy specular highlight & crisp rim bevel. */
function cyl(items, u, v, r, z0, z1, color, rt = r, opts = {}) {
  const e = opts.outline || shade(color, 0.42);
  const arc = (a0, a1, radius, z, steps = 8) => {
    const out = [];
    for (let i = 0; i <= steps; i++) {
      const t = ((a0 + (a1 - a0) * (i / steps)) * Math.PI) / 180;
      out.push(u + radius * Math.cos(t), v + radius * Math.sin(t), z);
    }
    return out;
  };
  const rb = arc(-45, 45, r, z0), rt2 = arc(45, -45, rt, z1);
  face(items, [...rb, ...rt2], shade(color, 0.9), e, 0.85);
  const lb = arc(45, 135, r, z0), lt = arc(135, 45, rt, z1);
  face(items, [...lb, ...lt], shade(color, 0.68), e, 0.85);
  // glossy specular highlight band on sunlit right-front curve
  if (opts.gloss !== false && (z1 - z0) >= 3.5 && r >= 0.07) {
    const hb = arc(-18, 8, r * 0.99, z0 + 0.8, 4);
    const ht = arc(8, -18, rt * 0.99, z1 - 0.8, 4);
    face(items, [...hb, ...ht], PAL.white, null, 0, opts.glossAlpha ?? 0.34);
  }
  items.push({ d: uvEllipseD(u, v, z1, rt), fill: shade(color, 1.18), stroke: e, w: 0.85 });
  // subtle bright inner specular ring on top lid for larger tanks/vats
  if (opts.gloss !== false && rt >= 0.14) {
    items.push({ d: uvEllipseD(u - rt * 0.14, v - rt * 0.14, z1 + 0.08, rt * 0.56, rt * 0.48), fill: PAL.white, alpha: 0.24 });
  }
}

/** Ring band around a cylinder. */
function cylBand(items, u, v, r, z, color) {
  items.push({ d: uvEllipseD(u, v, z, r), fill: shade(color, 1.05), stroke: shade(color, 0.44), w: 0.8 });
}

/** Striped scalloped storefront / factory awning with cast shadow beneath. */
function stripedAwning(items, side, fixed, a0, a1, zTop, zDrop, depth, stripes, colA, colB, outline = null) {
  const step = (a1 - a0) / stripes;
  const e = outline || shade(colA, 0.48);
  // subtle cast shadow strip on wall below awning
  if (side === 'left') {
    face(items, [a0, fixed + 0.004, zDrop - 1.5, a1, fixed + 0.004, zDrop - 1.5, a1, fixed + 0.004, zTop, a0, fixed + 0.004, zTop], PAL.shadow, null, 0, 0.2);
    for (let i = 0; i < stripes; i++) {
      const u0 = a0 + i * step, u1 = u0 + step;
      const col = i % 2 === 0 ? colA : colB;
      face(items, [u0, fixed, zTop, u1, fixed, zTop, u1, fixed + depth, zDrop, u0, fixed + depth, zDrop], col, e, 0.5);
      // front scalloped valance skirt
      face(items, [u0, fixed + depth, zDrop, u1, fixed + depth, zDrop, u1, fixed + depth, zDrop - 1.4, u0, fixed + depth, zDrop - 1.4], shade(col, 0.82), e, 0.45);
    }
  } else {
    face(items, [fixed + 0.004, a0, zDrop - 1.5, fixed + 0.004, a1, zDrop - 1.5, fixed + 0.004, a1, zTop, fixed + 0.004, a0, zTop], PAL.shadow, null, 0, 0.2);
    for (let i = 0; i < stripes; i++) {
      const v0 = a0 + i * step, v1 = v0 + step;
      const col = i % 2 === 0 ? colA : colB;
      face(items, [fixed, v0, zTop, fixed, v1, zTop, fixed + depth, v1, zDrop, fixed + depth, v0, zDrop], col, e, 0.5);
      face(items, [fixed + depth, v0, zDrop, fixed + depth, v1, zDrop, fixed + depth, v1, zDrop - 1.4, fixed + depth, v0, zDrop - 1.4], shade(col, 0.82), e, 0.45);
    }
  }
}

/** Candy-cane striped tapered smokestack with collar, crown, specular & pastel puffs. */
function candyCaneStack(items, u, v, rBot, rTop, z0, z1, stripeColor = '#ec4899', baseColor = PAL.cream, puffColor = '#fce7f3') {
  cylShadow(items, u, v, rBot * 1.15);
  // flared base plinth collar
  cyl(items, u, v, rBot * 1.18, z0, z0 + 3.2, shade(stripeColor, 0.82), rBot * 1.06, { gloss: false });
  // main cream tapered shaft
  cyl(items, u, v, rBot, z0 + 3, z1, baseColor, rTop, { gloss: true, glossAlpha: 0.36 });
  // alternating peppermint stripes tapering cleanly up the shaft
  const h = z1 - z0;
  const bands = Math.max(3, Math.floor((h - 8) / 10));
  for (let i = 0; i < bands; i++) {
    const zb = z0 + 7 + i * ((h - 13) / bands);
    const zt = zb + 4.4;
    const rb = rBot + (rTop - rBot) * ((zb - z0) / h) + 0.004;
    const rt = rBot + (rTop - rBot) * ((zt - z0) / h) + 0.004;
    cyl(items, u, v, rb, zb, zt, stripeColor, rt, { gloss: true, glossAlpha: 0.26 });
  }
  // flared crown ring & dark inner flue opening
  cylBand(items, u, v, rTop * 1.18, z1 + 0.6, PAL.white);
  items.push({ d: uvEllipseD(u, v, z1 + 0.9, rTop * 0.72), fill: shade(stripeColor, 0.32), stroke: shade(stripeColor, 0.45), w: 0.5 });
  // gentle pastel steam puffs (safely capped below sprite top)
  items.push({ d: screenDiscD(u + 0.04, v - 0.04, z1 + 6.5, 4.2), fill: puffColor, stroke: shade(stripeColor, 0.68), w: 0.55, alpha: 0.85 });
  items.push({ d: screenDiscD(u + 0.11, v - 0.08, z1 + 12.2, 3.0), fill: PAL.white, stroke: shade(stripeColor, 0.75), w: 0.45, alpha: 0.72 });
}

/** Framed window grid with sills and subtle glass sheen on both visible box faces. */
function windowGrid(items, u0, v0, u1, v1, z0, z1, cols, rows, r, opts = {}) {
  const M = faceMats(u0, v0, u1, v1);
  const lit = opts.lit || PAL.lit;
  const dark = opts.dark || PAL.glassDark;
  const darkR = opts.darkR || shade(dark, 1.18);
  const frame = opts.frame || PAL.cream;
  const ww = opts.ww || 0.082;
  const usable = Math.max(3, z1 - z0);
  const rowH = usable / rows;
  const wh = Math.min(opts.wh || 3.4, rowH * 0.58);
  for (let row = 0; row < rows; row++) {
    const zb = z0 + 1.1 + row * rowH;
    for (let c = 0; c < cols; c++) {
      const t = (c + 0.5) / cols;
      const litHere = r() < (opts.litChance ?? 0.35);
      const lx = (u1 - u0) * (0.1 + 0.8 * t) - ww / 2;
      const rx = (v1 - v0) * (0.1 + 0.8 * t) - ww / 2;
      // left wall window + crisp frame
      items.push({
        d: roundRectD(lx, zb, ww, wh, 0.014, 0.55),
        fill: litHere ? lit : dark,
        stroke: frame,
        w: 0.45,
        m: M.left,
      });
      // bottom sill accent
      items.push({
        d: roundRectD(lx - 0.008, zb - 0.45, ww + 0.016, 0.5, 0.005, 0.2),
        fill: shade(frame, 0.86),
        m: M.left,
      });
      // right wall window + crisp frame
      items.push({
        d: roundRectD(rx, zb, ww, wh, 0.014, 0.55),
        fill: litHere ? lit : darkR,
        stroke: frame,
        w: 0.45,
        m: M.right,
      });
      items.push({
        d: roundRectD(rx - 0.008, zb - 0.45, ww + 0.016, 0.5, 0.005, 0.2),
        fill: frame,
        m: M.right,
      });
    }
  }
}

/** Sawtooth roof with pastel skylight glazing, mullions, and ridge trim. */
function sawtooth(items, u0, v0, u1, v1, z, teeth, rise, roofColor, glass = PAL.glass) {
  const du = (u1 - u0) / teeth;
  const e = shade(roofColor, 0.4);
  const glassStroke = shade(glass, 0.55);
  for (let i = 0; i < teeth; i++) {
    const a = u0 + i * du;
    // vertical skylight glazing + mullion bar
    face(items, [a, v0, z, a, v1, z, a, v1, z + rise, a, v0, z + rise], glass, glassStroke, 0.7);
    const vm = (v0 + v1) * 0.5;
    line(items, [a, vm, z + 0.3], [a, vm, z + rise - 0.3], glassStroke, 0.65);
    // sloped roof deck
    face(items, [a + du, v0, z, a + du, v1, z, a, v1, z + rise, a, v0, z + rise], shade(roofColor, i % 2 ? 0.78 : 0.72), e, 0.8);
    // gable side closure
    face(items, [a, v0, z + rise, a + du, v0, z + rise, a + du, v0, z, a, v0, z], shade(roofColor, 1.02), e, 0.55);
    // crisp sunlit ridge highlight
    line(items, [a, v0, z + rise + 0.15], [a, v1, z + rise + 0.15], shade(roofColor, 1.25), 0.95);
  }
}

/** Detailed toothed gear with inner web, axle hub, and specular dot. */
function detailedGear(items, u, v, z, rOut, rIn, teeth, fill, stroke, hubFill, phase = 0) {
  items.push({ d: gearD(u, v, z, rOut, rIn, teeth, phase), fill, stroke, w: 0.85 });
  items.push({ d: screenDiscD(u, v, z, rIn * 0.76), fill: shade(fill, 0.84), stroke, w: 0.6 });
  items.push({ d: screenDiscD(u, v, z, rIn * 0.42), fill: hubFill, stroke: shade(hubFill, 0.45), w: 0.65 });
  items.push({ d: screenDiscD(u - 0.015, v - 0.01, z + 0.8, rIn * 0.15), fill: PAL.white, alpha: 0.8 });
}

/** Inclined Toyland conveyor belt with trestle supports, rails, rollers, and riding items. */
function conveyorBelt(items, A, B, zA, zB, frameCol, beltCol, itemCol) {
  for (const t of [0.2, 0.5, 0.8]) {
    const u = A[0] + (B[0] - A[0]) * t;
    const v = A[1] + (B[1] - A[1]) * t;
    const z = zA + (zB - zA) * t;
    line(items, [u, v, 0.2], [u, v, z - 0.8], shade(frameCol, 0.82), 1.35);
    line(items, [u - 0.045, v - 0.035, 0.2], [u, v, z - 0.8], frameCol, 0.8);
  }
  // dark belt bed + side rail + moving top surface
  line(items, [A[0], A[1], zA], [B[0], B[1], zB], shade(frameCol, 0.68), 4.0);
  line(items, [A[0], A[1], zA + 1.1], [B[0], B[1], zB + 1.1], beltCol, 1.8);
  // product items riding up the conveyor
  for (const t of [0.28, 0.56, 0.82]) {
    const u = A[0] + (B[0] - A[0]) * t;
    const v = A[1] + (B[1] - A[1]) * t;
    const z = zA + (zB - zA) * t + 2.4;
    items.push({ d: screenDiscD(u, v, z, 1.9), fill: itemCol, stroke: shade(itemCol, 0.55), w: 0.55 });
  }
  // end drive roller wheel
  items.push({ d: screenDiscD(B[0], B[1], zB, 3.2), fill: frameCol, stroke: shade(frameCol, 0.45), w: 0.8 });
  items.push({ d: screenDiscD(B[0], B[1], zB, 1.2), fill: PAL.white });
}

/** Fluffy cotton-candy tree: paper-cone trunk + layered pastel cloud puffs with sugar sheen. */
function candyTree(items, u, v, scale, tint) {
  const e = shade(tint, 0.46);
  // soft shadow on mint turf
  items.push({ d: uvEllipseD(u + 0.02, v + 0.035, 0.18, 0.13 * scale, 0.095 * scale), fill: PAL.shadow, alpha: 0.18 });
  // striped cream-and-pink paper cone trunk
  line(items, [u, v, 0.3], [u, v, 7.8 * scale], PAL.cream, 2.5 * scale);
  line(items, [u, v, 1.8 * scale], [u, v, 5.8 * scale], shade(tint, 0.72), 1.15 * scale);
  // fluffy layered puffs
  const rMain = 7.5 * scale;
  items.push({ d: screenDiscD(u - 0.065 * scale, v + 0.03 * scale, 9.4 * scale, rMain * 0.72), fill: shade(tint, 0.82), stroke: e, w: 0.75 });
  items.push({ d: screenDiscD(u + 0.065 * scale, v - 0.02 * scale, 10.2 * scale, rMain * 0.76), fill: shade(tint, 0.94), stroke: e, w: 0.75 });
  items.push({ d: screenDiscD(u, v, 12.2 * scale, rMain * 0.85), fill: tint, stroke: e, w: 0.8 });
  // sunlit top highlight puff & crisp white sugar gleam
  items.push({ d: screenDiscD(u - 0.03 * scale, v - 0.03 * scale, 14.5 * scale, rMain * 0.46), fill: shade(tint, 1.22) });
  items.push({ d: screenDiscD(u - 0.045 * scale, v - 0.04 * scale, 15.6 * scale, rMain * 0.2), fill: PAL.white, alpha: 0.75 });
}

/** Iridescent floating soap bubble with pastel rim and white specular gleam. */
function soapBubble(items, u, v, z, rad, hue) {
  const rim = shade(hue, 0.65);
  items.push({ d: screenDiscD(u, v, z, rad), fill: shade(hue, 1.24), stroke: rim, w: 0.85, alpha: 0.78 });
  items.push({ d: screenDiscD(u - rad * 0.008, v - rad * 0.006, z + rad * 0.32, rad * 0.3), fill: PAL.white, alpha: 0.92 });
  items.push({ d: screenDiscD(u + rad * 0.007, v + rad * 0.005, z - rad * 0.28, rad * 0.15), fill: PAL.pinkLight, alpha: 0.82 });
}

/** Giant AA battery cell standing upright (glossy lime body, copper cap, silver nub, + emblem). */
function aaBattery(items, u, v, rad, h, bodyColor = PAL.lime) {
  cylShadow(items, u, v, rad * 1.15);
  // dark base ring
  cyl(items, u, v, rad, 0.4, 2.2, PAL.slate, rad, { gloss: false });
  // glossy lime-green main jacket
  cyl(items, u, v, rad, 2.2, h * 0.72, bodyColor, rad, { gloss: true, glossAlpha: 0.34 });
  // gleaming copper top section
  cyl(items, u, v, rad, h * 0.72, h, PAL.copper, rad * 0.98, { gloss: true, glossAlpha: 0.38 });
  // metallic rim collar
  cylBand(items, u, v, rad * 0.99, h * 0.72, PAL.yellow);
  // silver positive terminal nub
  cyl(items, u, v, rad * 0.42, h, h + 2.7, PAL.silver, rad * 0.38, { gloss: false });
  // bright yellow + charge emblem on front face
  const fu = u + rad * 0.64, fv = v + rad * 0.64;
  line(items, [fu, fv, h * 0.4], [fu, fv, h * 0.58], PAL.yellow, 1.45);
  line(items, [fu - 0.032, fv + 0.032, h * 0.49], [fu + 0.032, fv - 0.032, h * 0.49], PAL.yellow, 1.25);
}

/** Faceted sugar-crystal mound with soft contact shadow and sparkling highlights. */
function sugarMound(items, r, u, v, rad, h) {
  const e = '#94a3b8';
  const jx = (r() - 0.5) * rad * 0.22, jy = (r() - 0.5) * rad * 0.16, hh = h * (0.9 + 0.22 * r());
  const pk = [u + jx, v + jy, hh];
  items.push({ d: uvEllipseD(u + 0.02, v + rad * 0.06, 0.15, rad * 1.08, rad * 0.84), fill: PAL.shadow, alpha: 0.16 });
  items.push({ d: uvEllipseD(u, v + rad * 0.04, 0.3, rad * 1.0, rad * 0.76), fill: '#cbd5e1' });
  face(items, [u, v - rad * 0.82, 0.3, u + rad, v, 0.3, pk[0], pk[1], pk[2]], '#dbeafe', e, 0.65);
  face(items, [u, v - rad * 0.82, 0.3, u - rad, v, 0.3, pk[0], pk[1], pk[2]], '#cbd5e1', e, 0.65);
  face(items, [u - rad, v, 0.3, u, v + rad * 0.82, 0.3, pk[0], pk[1], pk[2]], '#e2e8f0', e, 0.65);
  face(items, [u, v + rad * 0.82, 0.3, u + rad, v, 0.3, pk[0], pk[1], pk[2]], PAL.white, e, 0.65);
  // crisp sunlit ridge facet line + sparkling crystal glint near peak
  line(items, [u + rad * 0.9, v, 0.5], [pk[0], pk[1], pk[2]], PAL.white, 0.85, 0.8);
  items.push({ d: starD(pk[0] + 0.03, pk[1], pk[2] - 1.5, 2.5, 0.9), fill: PAL.white, stroke: '#93c5fd', w: 0.45 });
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
    for (let i = 0; i < 6; i++) {
      const u = -0.34 + r() * 0.68, v = -0.3 + r() * 0.6;
      items.push({ d: uvEllipseD(u, v, 0.4, 0.025, 0.02), fill: i % 2 ? PAL.pinkLight : PAL.white, stroke: '#f472b6', w: 0.35 });
    }
    // cream picket fence with twin pink rails along front edges
    for (let i = 0; i <= 4; i++) {
      const t = -0.4 + i * 0.2;
      line(items, [t, 0.42, 0.2], [t, 0.42, 3.8], PAL.cream, 1.3);
      line(items, [0.42, t, 0.2], [0.42, t, 3.8], PAL.cream, 1.3);
    }
    line(items, [-0.4, 0.42, 1.5], [0.42, 0.42, 1.5], '#f9a8d4', 0.8);
    line(items, [-0.4, 0.42, 2.8], [0.42, 0.42, 2.8], '#f9a8d4', 0.8);
    line(items, [0.42, -0.4, 1.5], [0.42, 0.42, 1.5], '#f9a8d4', 0.8);
    line(items, [0.42, -0.4, 2.8], [0.42, 0.42, 2.8], '#f9a8d4', 0.8);
  },

  candySpools(items, r) {
    // harvested cotton-candy spools & pastel crates on a mint clearing
    face(items, [-0.4, -0.4, 0.15, 0.4, -0.4, 0.15, 0.4, 0.4, 0.15, -0.4, 0.4, 0.15], '#bbf7d0', '#4ade80', 0.7);
    groundShadow(items, -0.32, -0.24, -0.04, 0.04, 0.03);
    groundShadow(items, 0.04, -0.28, 0.32, 0.0, 0.03);
    box(items, -0.32, -0.24, -0.04, 0.04, 0.2, 7.5, '#f9a8d4');
    box(items, 0.04, -0.28, 0.32, 0.0, 0.2, 6.5, '#f0abfc');
    // fluffy pink cotton-candy spools resting on crates with cream spindle cores & gloss
    items.push({ d: screenDiscD(-0.18, -0.1, 10.6, 5.4), fill: '#f472b6', stroke: shade('#f472b6', 0.46), w: 0.75 });
    items.push({ d: screenDiscD(-0.2, -0.12, 12.2, 2.1), fill: PAL.pinkLight, alpha: 0.85 });
    items.push({ d: screenDiscD(-0.18, -0.1, 10.6, 1.4), fill: PAL.cream, stroke: '#9d174d', w: 0.5 });
    items.push({ d: screenDiscD(0.18, -0.14, 9.6, 4.9), fill: '#fbcfe8', stroke: shade('#f472b6', 0.5), w: 0.75 });
    items.push({ d: screenDiscD(0.16, -0.16, 11.0, 1.8), fill: PAL.white, alpha: 0.8 });
    items.push({ d: screenDiscD(0.18, -0.14, 9.6, 1.3), fill: PAL.cream, stroke: '#be185d', w: 0.5 });
    candyTree(items, -0.2, 0.24, 0.85, '#f472b6');
    candyTree(items, 0.24, 0.22, 0.72, '#fda4af');
    // stray sugar tufts
    for (let i = 0; i < 3; i++) {
      items.push({ d: uvEllipseD(-0.1 + r() * 0.35, 0.12 + r() * 0.2, 0.5, 0.04, 0.03), fill: PAL.pinkLight, stroke: '#ec4899', w: 0.45 });
    }
  },

  // ── 2. Sweet Factory ────────────────────────────────────────────────────────
  sweetHall(items, r) {
    groundShadow(items, -0.4, -0.36, 0.36, 0.36);
    box(items, -0.4, -0.36, 0.36, 0.36, 0, 21, '#fbcfe8');
    // foundation plinth band
    wallBand(items, -0.4, -0.36, 0.36, 0.36, 0, 2.6, '#f472b6');
    // candy-striped vertical pink bands on left & right walls
    for (let i = 0; i < 4; i++) {
      const u = -0.36 + i * 0.19;
      face(items, [u, 0.362, 2.6, u + 0.08, 0.362, 2.6, u + 0.08, 0.362, 20.6, u, 0.362, 20.6], '#ec4899');
      const v = -0.32 + i * 0.18;
      face(items, [0.362, v, 2.6, 0.362, v + 0.08, 2.6, 0.362, v + 0.08, 20.6, 0.362, v, 20.6], '#f472b6');
    }
    windowGrid(items, -0.4, -0.36, 0.36, 0.36, 4.5, 18.5, 3, 2, r, { litChance: 0.55, lit: '#fef08a', dark: '#831843', frame: PAL.white });
    // striped strawberry-and-cream loading canopy on front left
    stripedAwning(items, 'left', 0.362, -0.24, 0.2, 9.2, 7.2, 0.1, 4, '#ec4899', PAL.white, '#9d174d');
    // frosting trim + sawtooth strawberry skylight roof
    wallBand(items, -0.41, -0.37, 0.37, 0.37, 20.0, 21.8, PAL.white, '#f472b6');
    sawtooth(items, -0.42, -0.38, 0.38, 0.38, 21, 3, 7.8, '#ec4899', '#e0f2fe');
  },

  sweetChimney(items, r) {
    groundShadow(items, -0.38, -0.34, 0.14, 0.18);
    box(items, -0.38, -0.34, 0.14, 0.18, 0, 16, '#f9a8d4');
    wallBand(items, -0.38, -0.34, 0.14, 0.18, 0, 2.2, '#ec4899');
    windowGrid(items, -0.38, -0.34, 0.14, 0.18, 4, 14, 2, 1, r, { litChance: 0.5, dark: '#831843', frame: PAL.cream });
    stripedAwning(items, 'left', 0.182, -0.32, 0.08, 8.6, 6.8, 0.09, 4, '#ec4899', PAL.white, '#9d174d');
    gable(items, -0.4, -0.36, 0.16, 0.2, 16, 6.5, 'u', '#db2777');
    // candy-cane striped sugar chimney (classic smoke height ~64px+)
    candyCaneStack(items, 0.06, 0.06, 0.16, 0.11, 0.3, 62, '#ec4899', PAL.cream, '#fce7f3');
    line(items, [0.22, 0.06, 0.6], [0.16, 0.06, 60], '#be185d', 0.85);
  },

  sweetLollipop(items, r) {
    groundShadow(items, -0.38, -0.34, 0.34, 0.34);
    box(items, -0.38, -0.34, 0.34, 0.34, 0, 18, '#fde68a');
    wallBand(items, -0.38, -0.34, 0.34, 0.34, 0, 2.2, '#f59e0b');
    windowGrid(items, -0.38, -0.34, 0.34, 0.34, 4.5, 15.5, 3, 1, r, { litChance: 0.5, dark: '#9d174d', frame: PAL.white });
    // framed confectionery door + mint-and-white striped scalloped canopy
    face(items, [-0.15, 0.342, 0.2, 0.15, 0.342, 0.2, 0.15, 0.342, 8.6, -0.15, 0.342, 8.6], '#9d174d', PAL.white, 0.75);
    face(items, [-0.09, 0.344, 4.2, 0.09, 0.344, 4.2, 0.09, 0.344, 7.6, -0.09, 0.344, 7.6], '#fef08a', PAL.white, 0.45);
    stripedAwning(items, 'left', 0.342, -0.24, 0.24, 9.8, 7.8, 0.11, 6, PAL.mintDark, PAL.white, '#047857');
    gable(items, -0.42, -0.38, 0.38, 0.38, 18, 7.2, 'u', '#f472b6');
    // giant glossy lollipop roof sign with festive bow at base
    line(items, [0, 0, 24], [0, 0, 42], PAL.white, 2.5);
    items.push({ d: screenDiscD(-0.04, 0.04, 28, 2.6), fill: '#ec4899', stroke: '#9d174d', w: 0.55 });
    items.push({ d: screenDiscD(0.04, -0.04, 28, 2.6), fill: '#ec4899', stroke: '#9d174d', w: 0.55 });
    items.push({ d: screenDiscD(0, 0, 48, 10.8), fill: '#ec4899', stroke: '#9d174d', w: 1 });
    items.push({ d: screenDiscD(0, 0, 48, 7.8), fill: PAL.white, stroke: '#f472b6', w: 0.8 });
    items.push({ d: screenDiscD(0, 0, 48, 4.8), fill: '#f472b6', stroke: '#be185d', w: 0.7 });
    items.push({ d: screenDiscD(0, 0, 48, 2.1), fill: PAL.white });
    items.push({ d: screenDiscD(-0.07, -0.05, 52.5, 2.8), fill: PAL.white, alpha: 0.65 });
  },

  sweetYard(items, r) {
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#fce7f3', '#f472b6', 0.7);
    const cols = ['#ec4899', '#38bdf8', '#facc15', '#a855f7'];
    for (let i = 0; i < 4; i++) {
      const u = -0.32 + (i % 2) * 0.34, v = -0.28 + Math.floor(i / 2) * 0.32;
      const h = 7 + (i % 2) * 2.5;
      groundShadow(items, u, v, u + 0.2, v + 0.18, 0.025);
      box(items, u, v, u + 0.2, v + 0.18, 0.2, h, cols[i]);
      // ribbon strap across candy crate top
      line(items, [u + 0.1, v, h + 0.15], [u + 0.1, v + 0.18, h + 0.15], PAL.white, 1.0);
    }
    // glossy peppermint syrup vat with cream rings & sheen
    cylShadow(items, 0.26, 0.24, 0.12);
    cyl(items, 0.26, 0.24, 0.115, 0.3, 12.5, '#fb7185', 0.105, { gloss: true, glossAlpha: 0.4 });
    cylBand(items, 0.26, 0.24, 0.11, 6.5, PAL.white);
    if (r() > 0.5) cylBand(items, 0.26, 0.24, 0.106, 10, PAL.white);
  },

  // ── 3. Plastic Fountains ────────────────────────────────────────────────────
  plasticGeyser(items, r) {
    // sculpted pastel-stone circular basin with sky-blue & magenta bubbling geyser
    cylShadow(items, 0, 0, 0.44);
    cyl(items, 0, 0, 0.42, 0.2, 6.8, '#e2e8f0', 0.4, { gloss: true, glossAlpha: 0.26 });
    cylBand(items, 0, 0, 0.415, 6.6, '#f8fafc');
    items.push({ d: uvEllipseD(0, 0, 6.8, 0.34), fill: '#38bdf8', stroke: '#0284c7', w: 0.85 });
    items.push({ d: uvEllipseD(0, 0, 7.0, 0.23), fill: '#7dd3fc' });
    items.push({ d: uvEllipseD(-0.04, -0.04, 7.1, 0.12, 0.08), fill: '#e0f2fe', alpha: 0.85 });
    // sculpted glossy inner pedestal nozzle
    cyl(items, 0, 0, 0.14, 6.8, 12.5, '#f0abfc', 0.09, { gloss: true, glossAlpha: 0.42 });
    // bright sky-blue & magenta geyser plume
    const h = 36 + r() * 7;
    line(items, [0, 0, 12.5], [0, 0, h], '#38bdf8', 5.4);
    line(items, [0, 0, 14], [0, 0, h - 1.5], '#e0f2fe', 2.2);
    // arching magenta & cyan splash streams + glossy droplets
    for (const [du, dv, col] of [[-0.18, 0.04, '#ec4899'], [0.18, -0.04, '#22d3ee'], [0.02, 0.18, '#d946ef'], [-0.04, -0.18, '#38bdf8']]) {
      line(items, [0, 0, h - 3], [du, dv, 10], col, 1.55);
      items.push({ d: screenDiscD(du * 0.65, dv * 0.65, h - 5, 2.7), fill: col, stroke: shade(col, 0.5), w: 0.6 });
      items.push({ d: screenDiscD(du * 0.65 - 0.015, dv * 0.65 - 0.01, h - 4.2, 0.9), fill: PAL.white, alpha: 0.85 });
    }
    // crown splash orb with bright specular highlight
    items.push({ d: screenDiscD(0, 0, h + 2, 5.6), fill: '#38bdf8', stroke: '#0369a1', w: 0.85 });
    items.push({ d: screenDiscD(-0.04, -0.04, h + 3.6, 2.5), fill: PAL.white });
    items.push({ d: screenDiscD(0.08, 0.06, h - 1, 2.9), fill: '#f472b6', stroke: '#be185d', w: 0.6 });
  },

  plasticBasin(items, r) {
    // dual sculpted pools with magenta & cyan bubbling plastic + chrome collector arch
    cylShadow(items, -0.18, -0.06, 0.27);
    cylShadow(items, 0.18, 0.1, 0.25);
    cyl(items, -0.18, -0.06, 0.26, 0.2, 6.2, '#e2e8f0', 0.25, { gloss: true, glossAlpha: 0.25 });
    items.push({ d: uvEllipseD(-0.18, -0.06, 6.3, 0.2), fill: '#e879f9', stroke: '#a21caf', w: 0.75 });
    items.push({ d: uvEllipseD(-0.21, -0.08, 6.45, 0.09, 0.06), fill: '#f5d0fe', alpha: 0.8 });
    cyl(items, 0.18, 0.1, 0.24, 0.2, 6.2, '#e2e8f0', 0.23, { gloss: true, glossAlpha: 0.25 });
    items.push({ d: uvEllipseD(0.18, 0.1, 6.3, 0.18), fill: '#38bdf8', stroke: '#0284c7', w: 0.75 });
    items.push({ d: uvEllipseD(0.15, 0.08, 6.45, 0.08, 0.055), fill: '#e0f2fe', alpha: 0.8 });
    // bubbling plastic domes with specular glints
    for (let i = 0; i < 4; i++) {
      const a = i * 1.6 + r() * 0.4;
      const u1 = -0.18 + Math.cos(a) * 0.08, v1 = -0.06 + Math.sin(a) * 0.06;
      items.push({ d: screenDiscD(u1, v1, 8 + i * 1.4, 2.4), fill: '#f5d0fe', stroke: '#c026d3', w: 0.6 });
      items.push({ d: screenDiscD(u1 - 0.01, v1 - 0.01, 8.7 + i * 1.4, 0.8), fill: PAL.white, alpha: 0.85 });
      const u2 = 0.18 + Math.cos(a) * 0.07, v2 = 0.1 + Math.sin(a) * 0.06;
      items.push({ d: screenDiscD(u2, v2, 7.5 + i * 1.2, 2.2), fill: '#bae6fd', stroke: '#0284c7', w: 0.6 });
    }
    // collector manifold pipe bridging the two basins + central yellow gauge wheel
    line(items, [-0.18, -0.06, 6.2], [-0.18, -0.06, 18.5], PAL.steel, 2.4);
    line(items, [0.18, 0.1, 6.2], [0.18, 0.1, 18.5], PAL.steel, 2.4);
    line(items, [-0.18, -0.06, 18.5], [0.18, 0.1, 18.5], '#cbd5e1', 2.6);
    line(items, [-0.16, -0.05, 19.3], [0.16, 0.09, 19.3], PAL.white, 0.8, 0.7);
    items.push({ d: screenDiscD(0, 0.02, 20.5, 3.8), fill: PAL.yellow, stroke: '#a16207', w: 0.8 });
    items.push({ d: screenDiscD(0, 0.02, 20.5, 1.4), fill: '#ef4444' });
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
    // glossy butterscotch sheen in pit pool
    line(items, [-0.07, -0.05, -6.2], [0.06, 0.05, -6.2], '#fde68a', 1.2, 0.75);
    // shiny amber toffee chunks along the rim with specular highlights
    for (let i = 0; i < 3; i++) {
      const u = -0.34 + i * 0.28 + (r() - 0.5) * 0.04;
      box(items, u, 0.34, u + 0.1, 0.42, 4, 7.6, '#f59e0b', '#78350f');
      line(items, [u + 0.02, 0.36, 7.8], [u + 0.08, 0.4, 7.8], '#fef3c7', 0.9);
    }
  },

  toffeeCrane(items, r) {
    // mini quarry crane hoisting a gleaming amber toffee block
    face(items, [-0.44, -0.44, 0.15, 0.44, -0.44, 0.15, 0.44, 0.44, 0.15, -0.44, 0.44, 0.15], '#d99a4e', '#92400e', 0.7);
    groundShadow(items, -0.36, -0.26, -0.06, 0.04, 0.04);
    // crane base cab with hazard stripe & framed window
    box(items, -0.36, -0.26, -0.06, 0.04, 0.2, 11.5, '#facc15', '#854d0e');
    wallBand(items, -0.36, -0.26, -0.06, 0.04, 0.4, 2.4, '#78350f');
    face(items, [-0.32, 0.042, 4.5, -0.12, 0.042, 4.5, -0.12, 0.042, 9.2, -0.32, 0.042, 9.2], '#bae6fd', '#854d0e', 0.65);
    line(items, [-0.29, 0.044, 5.2], [-0.19, 0.044, 8.6], PAL.white, 0.7, 0.75);
    // angled trussed jib boom + guy wire + pulley tip
    line(items, [-0.18, -0.1, 10.5], [0.24, 0.14, 34.5], '#d97706', 2.9);
    line(items, [-0.24, -0.16, 11.5], [0.24, 0.14, 34.5], '#78350f', 1.1);
    items.push({ d: screenDiscD(0.24, 0.14, 34.5, 2.2), fill: '#facc15', stroke: '#78350f', w: 0.65 });
    // hoist cable, spreader & suspended shiny amber block
    const lift = 12 + r() * 4;
    line(items, [0.24, 0.14, 34.5], [0.24, 0.14, lift + 7.2], '#475569', 1.15);
    cylShadow(items, 0.24, 0.14, 0.14, 0.18);
    box(items, 0.14, 0.04, 0.34, 0.24, lift, lift + 7.2, '#f59e0b', '#78350f');
    line(items, [0.18, 0.08, lift + 7.4], [0.29, 0.19, lift + 7.4], '#fef3c7', 1.3);
    // resting spare block
    groundShadow(items, -0.26, 0.16, -0.02, 0.36, 0.03);
    box(items, -0.26, 0.16, -0.02, 0.36, 0.2, 6.6, '#d97706', '#78350f');
    line(items, [-0.22, 0.2, 6.8], [-0.08, 0.31, 6.8], '#fef3c7', 1.0);
  },

  toffeeBlocks(items, r) {
    // neatly cut shiny amber & caramel toffee blocks stacked for shipping
    face(items, [-0.45, -0.45, 0.15, 0.45, -0.45, 0.15, 0.45, 0.45, 0.15, -0.45, 0.45, 0.15], '#eab667', '#92400e', 0.7);
    const cols = ['#f59e0b', '#d97706', '#fbbf24'];
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        const u = -0.34 + col * 0.36, v = -0.3 + row * 0.34;
        const h = 7 + ((row + col) % 2) * 3;
        groundShadow(items, u, v, u + 0.26, v + 0.24, 0.028);
        box(items, u, v, u + 0.26, v + 0.24, 0.2, h, cols[(row * 2 + col) % cols.length], '#78350f');
        line(items, [u + 0.04, v + 0.04, h + 0.2], [u + 0.19, v + 0.17, h + 0.2], '#fef3c7', 1.2);
      }
    }
    // upper stacked glossy caramel cube
    const uTop = -0.28 + (r() > 0.5 ? 0.36 : 0);
    box(items, uTop, -0.24, uTop + 0.2, -0.04, 7.2, 14.2, '#fbbf24', '#78350f');
    line(items, [uTop + 0.04, -0.2, 14.4], [uTop + 0.16, -0.09, 14.4], '#ffffff', 1.15);
  },

  // ── 5. Cola Wells ───────────────────────────────────────────────────────────
  colaPump(items, r) {
    // fizzy dark-amber cola wellhead pump (playful crimson/cream nodding donkey)
    face(items, [-0.42, -0.42, 0.12, 0.42, -0.42, 0.12, 0.42, 0.42, 0.12, -0.42, 0.42, 0.12], '#b68e65', '#78350f', 0.65);
    groundShadow(items, -0.32, -0.18, 0.32, 0.18, 0.035);
    box(items, -0.32, -0.18, 0.32, 0.18, 0.15, 2.5, PAL.cream, '#78350f');
    const tilt = (r() - 0.5) * 6;
    // A-frame in cola-red with cross brace
    line(items, [-0.14, 0.12, 2.5], [0, 0.02, 22.5], PAL.colaRed, 2.4);
    line(items, [0.14, 0.12, 2.5], [0, 0.02, 22.5], PAL.colaRed, 2.4);
    line(items, [-0.08, 0.08, 12], [0.08, 0.08, 12], '#991b1b', 1.1);
    line(items, [0, -0.12, 2.5], [0, 0.02, 22.5], '#991b1b', 1.45);
    // walking beam & horsehead
    line(items, [-0.22, 0.02, 22.5 - tilt], [0.22, 0.02, 22.5 + tilt], PAL.cream, 3.3);
    line(items, [-0.22, 0.02, 22.5 - tilt], [-0.22, 0.02, 29.5 - tilt], PAL.colaRed, 3.2);
    items.push({ d: screenDiscD(0, 0.02, 22.5, 2.1), fill: PAL.yellow, stroke: '#7f1d1d', w: 0.6 });
    // wellhead with fizzy dark-amber cola foam collar
    cyl(items, -0.22, 0.02, 0.085, 2.5, 7.2, PAL.cola, 0.075, { gloss: true });
    items.push({ d: uvEllipseD(-0.22, 0.02, 7.4, 0.1), fill: PAL.colaFoam, stroke: '#92400e', w: 0.6 });
    line(items, [-0.22, 0.02, 7.4], [-0.22, 0.02, 22.5 - tilt], '#451a03', 1.15);
    // counterweight disc with inner hub
    items.push({ d: screenDiscD(0.22, 0.02, 22.5 + tilt, 4.6), fill: PAL.colaRed, stroke: '#7f1d1d', w: 0.85 });
    items.push({ d: screenDiscD(0.22, 0.02, 22.5 + tilt, 1.8), fill: PAL.cream });
    // discharge pipeline
    line(items, [-0.3, 0.28, 1.4], [0.34, 0.28, 1.4], PAL.cola, 2.4);
    line(items, [-0.28, 0.28, 2.1], [0.32, 0.28, 2.1], PAL.colaFoam, 0.7, 0.65);
  },

  colaCapTank(items, r) {
    // giant dark-amber cola tank topped with a giant red-and-white crimped bottle cap
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#bfa07a', '#78350f', 0.65);
    cylShadow(items, -0.04, 0.02, 0.34);
    cyl(items, -0.04, 0.02, 0.31, 0.4, 21.2, PAL.cola, 0.3, { gloss: true, glossAlpha: 0.38 });
    // iconic cream fizz band around tank belly with red pinstripe
    cyl(items, -0.04, 0.02, 0.313, 9, 13.2, PAL.colaFoam, 0.31, { gloss: true, glossAlpha: 0.3 });
    cylBand(items, -0.04, 0.02, 0.314, 11.1, PAL.colaRed);
    // giant red bottle-cap lid with emblem
    cyl(items, -0.04, 0.02, 0.345, 21.2, 25.8, PAL.colaRed, 0.335, { gloss: true, glossAlpha: 0.32 });
    items.push({ d: uvEllipseD(-0.04, 0.02, 25.9, 0.23), fill: PAL.white, stroke: '#991b1b', w: 0.7 });
    items.push({ d: uvEllipseD(-0.04, 0.02, 26.0, 0.125), fill: PAL.colaRed });
    // fizz bubbles rising near cap rim
    if (r() >= 0) {
      items.push({ d: screenDiscD(0.22, 0.18, 27.8, 2.3), fill: PAL.colaFoam, stroke: '#92400e', w: 0.5 });
      items.push({ d: screenDiscD(0.16, 0.22, 31.4, 1.7), fill: PAL.white, stroke: '#92400e', w: 0.45 });
    }
    // service ladder on left flank
    line(items, [-0.36, 0.02, 0.6], [-0.36, 0.02, 22], PAL.silver, 1.2);
    line(items, [-0.33, 0.06, 0.6], [-0.33, 0.06, 22], PAL.silver, 1.0);
  },

  colaFizzyVat(items, r) {
    // twin pressurized glossy cola vats with frothy foam crowns & pressure valve
    cylShadow(items, -0.18, -0.1, 0.22);
    cylShadow(items, 0.18, 0.16, 0.2);
    cyl(items, -0.18, -0.1, 0.2, 0.3, 17.5, '#7c2d12', 0.19, { gloss: true, glossAlpha: 0.38 });
    cylBand(items, -0.18, -0.1, 0.198, 9, PAL.colaFoam);
    items.push({ d: uvEllipseD(-0.18, -0.1, 17.8, 0.215), fill: PAL.colaFoam, stroke: '#78350f', w: 0.7 });
    items.push({ d: uvEllipseD(-0.21, -0.12, 18.0, 0.09, 0.07), fill: PAL.white, alpha: 0.75 });
    cyl(items, 0.18, 0.16, 0.18, 0.3, 14.5, PAL.cola, 0.17, { gloss: true, glossAlpha: 0.38 });
    items.push({ d: uvEllipseD(0.18, 0.16, 14.8, 0.195), fill: PAL.colaFoam, stroke: '#78350f', w: 0.7 });
    line(items, [-0.18, -0.1, 10.5], [0.18, 0.16, 10.5], PAL.colaRed, 2.2);
    items.push({ d: screenDiscD(0, 0.03, 12.8 + r() * 0.5, 3.4), fill: PAL.colaRed, stroke: '#7f1d1d', w: 0.8 });
    items.push({ d: screenDiscD(0, 0.03, 12.8, 1.3), fill: PAL.cream });
  },

  // ── 6. Fizzy Drink Factory ──────────────────────────────────────────────────
  fizzyPlant(items, r) {
    // emerald-and-teal bottling plant hall with awning & skylight sawtooth roof
    groundShadow(items, -0.4, -0.36, 0.36, 0.36);
    box(items, -0.4, -0.36, 0.36, 0.36, 0, 21, PAL.emerald);
    wallBand(items, -0.4, -0.36, 0.36, 0.36, 0, 4.2, '#0f766e');
    windowGrid(items, -0.4, -0.36, 0.36, 0.36, 5.2, 19.2, 4, 2, r, { litChance: 0.45, lit: '#a7f3d0', dark: '#134e4a', frame: '#ecfdf5' });
    stripedAwning(items, 'left', 0.362, -0.26, 0.18, 8.8, 6.8, 0.1, 4, '#0d9488', PAL.white, '#134e4a');
    sawtooth(items, -0.42, -0.38, 0.38, 0.38, 21, 3, 8.2, '#0f766e', '#cffafe');
    // rooftop fizz bubbles
    soapBubble(items, -0.14, 0.06, 34.5, 3.1, '#34d399');
    soapBubble(items, 0.12, -0.06, 38.5, 2.4, '#22d3ee');
  },

  sodaCanSilo(items, r) {
    // giant upright glossy emerald-and-teal soda-can silo with metallic top lid & pull tab
    groundShadow(items, -0.4, -0.36, -0.08, -0.04, 0.03);
    box(items, -0.4, -0.36, -0.08, -0.04, 0, 12.5, '#0d9488');
    windowGrid(items, -0.4, -0.36, -0.08, -0.04, 4, 10.5, 1, 1, r, { litChance: 0.6, lit: '#fef08a', dark: '#134e4a', frame: '#ccfbf1' });
    cylShadow(items, 0.06, 0.06, 0.32);
    cyl(items, 0.06, 0.06, 0.28, 0.4, 5.5, PAL.silver, 0.29, { gloss: true, glossAlpha: 0.35 });
    cyl(items, 0.06, 0.06, 0.29, 5.5, 44.5, PAL.emerald, 0.29, { gloss: true, glossAlpha: 0.42 });
    // bold teal & yellow fizz bands around can body
    cyl(items, 0.06, 0.06, 0.294, 20, 29.5, PAL.teal, 0.294, { gloss: true, glossAlpha: 0.34 });
    cyl(items, 0.06, 0.06, 0.297, 24, 26.8, PAL.yellow, 0.297, { gloss: true, glossAlpha: 0.36 });
    // tapered metallic silver can top + recessed lid + pull tab
    cyl(items, 0.06, 0.06, 0.29, 44.5, 48.5, PAL.silver, 0.24, { gloss: true, glossAlpha: 0.4 });
    items.push({ d: uvEllipseD(0.06, 0.06, 48.7, 0.205), fill: '#94a3b8', stroke: '#475569', w: 0.7 });
    items.push({ d: uvEllipseD(0.11, 0.04, 49.0, 0.072, 0.046), fill: '#e2e8f0', stroke: '#334155', w: 0.65 });
    // fizzy sparkle bubbles above can
    soapBubble(items, 0.04, 0.08, 54.5 + r() * 2, 3.3, '#6ee7b7');
    soapBubble(items, 0.15, 0.0, 59.5, 2.3, '#38bdf8');
  },

  fizzyBottling(items, r) {
    // teal bottling annex with striped canopy & twin glossy carbonators
    groundShadow(items, -0.38, -0.32, 0.12, 0.28);
    box(items, -0.38, -0.32, 0.12, 0.28, 0, 16, '#14b8a6');
    wallBand(items, -0.38, -0.32, 0.12, 0.28, 0, 2.2, '#0f766e');
    windowGrid(items, -0.38, -0.32, 0.12, 0.28, 4.2, 14.2, 3, 1, r, { litChance: 0.6, lit: '#fef08a', dark: '#115e59', frame: '#ecfdf5' });
    stripedAwning(items, 'left', 0.282, -0.32, 0.06, 8.2, 6.4, 0.09, 4, '#10b981', PAL.white, '#047857');
    gable(items, -0.4, -0.34, 0.14, 0.3, 16, 6.8, 'u', '#047857');
    cylShadow(items, 0.28, -0.14, 0.13);
    cylShadow(items, 0.28, 0.18, 0.12);
    cyl(items, 0.28, -0.14, 0.12, 0.3, 24.5, '#34d399', 0.11, { gloss: true, glossAlpha: 0.42 });
    cylBand(items, 0.28, -0.14, 0.116, 24.8, PAL.silver);
    cyl(items, 0.28, 0.18, 0.11, 0.3, 20.5, '#22d3ee', 0.1, { gloss: true, glossAlpha: 0.42 });
    cylBand(items, 0.28, 0.18, 0.106, 20.8, PAL.silver);
    line(items, [0.12, 0.04, 10.5], [0.28, -0.14, 10.5], PAL.silver, 2.0);
    line(items, [0.12, 0.08, 13.5], [0.28, 0.18, 13.5], PAL.silver, 1.8);
  },

  fizzyCrates(items, r) {
    // emerald/cyan/yellow soda crate yard
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#6ee7b7', '#059669', 0.7);
    const cols = ['#10b981', '#06b6d4', '#facc15', '#34d399'];
    for (let i = 0; i < 4; i++) {
      const u = -0.32 + (i % 2) * 0.34, v = -0.28 + Math.floor(i / 2) * 0.32;
      const h = 6 + (i % 2) * 3;
      groundShadow(items, u, v, u + 0.2, v + 0.2, 0.025);
      box(items, u, v, u + 0.2, v + 0.2, 0.2, h, cols[i]);
      // bottle-cap dots on crate top
      items.push({ d: screenDiscD(u + 0.07, v + 0.07, h + 0.3, 1.1), fill: PAL.white });
      items.push({ d: screenDiscD(u + 0.14, v + 0.13, h + 0.3, 1.1), fill: PAL.white });
    }
    cylShadow(items, 0.26, -0.24, 0.1);
    cyl(items, 0.26, -0.24, 0.095, 0.3, 11.5 + r() * 2, PAL.silver, 0.085, { gloss: true, glossAlpha: 0.42 });
  },

  // ── 7. Bubble Generator ─────────────────────────────────────────────────────
  bubbleDome(items, r) {
    // retro-futuristic glossy pastel dome with iridescent floating soap bubbles
    cylShadow(items, 0, 0, 0.43);
    cyl(items, 0, 0, 0.4, 0.2, 9.2, '#a5b4fc', 0.39, { gloss: true, glossAlpha: 0.26 });
    // stepped retro-futuristic dome tiers with glossy specular sheen
    cyl(items, 0, 0, 0.36, 9.2, 17.2, '#c4b5fd', 0.28, { gloss: true, glossAlpha: 0.36 });
    cyl(items, 0, 0, 0.28, 17.2, 24.2, '#ddd6fe', 0.16, { gloss: true, glossAlpha: 0.4 });
    cyl(items, 0, 0, 0.16, 24.2, 28.5, '#f5d0fe', 0.06, { gloss: true, glossAlpha: 0.44 });
    // chrome emitter ring & spire
    cylBand(items, 0, 0, 0.395, 9.3, PAL.silver);
    line(items, [0, 0, 28.5], [0, 0, 38.5], '#6366f1', 2.1);
    items.push({ d: screenDiscD(0, 0, 39.5, 3.8), fill: '#38bdf8', stroke: '#4338ca', w: 0.85 });
    items.push({ d: screenDiscD(-0.02, -0.02, 40.5, 1.3), fill: PAL.white, alpha: 0.9 });
    // glowing portholes on base with crisp glass glint
    items.push({ d: screenDiscD(-0.14, 0.32, 5.2, 3.0), fill: '#67e8f9', stroke: '#4338ca', w: 0.75 });
    items.push({ d: screenDiscD(-0.16, 0.31, 6.0, 0.9), fill: PAL.white, alpha: 0.9 });
    items.push({ d: screenDiscD(0.26, 0.12, 5.2, 3.0), fill: '#67e8f9', stroke: '#4338ca', w: 0.75 });
    items.push({ d: screenDiscD(0.24, 0.11, 6.0, 0.9), fill: PAL.white, alpha: 0.9 });
    // iridescent floating soap bubbles rising into the air
    const bHues = ['#67e8f9', '#f0abfc', '#93c5fd', '#fbcfe8'];
    for (let i = 0; i < 4; i++) {
      const bu = (r() - 0.5) * 0.44, bv = (r() - 0.5) * 0.4;
      soapBubble(items, bu, bv, 44.5 + i * 7, 3.5 + (i % 2) * 1.4, bHues[i % bHues.length]);
    }
  },

  bubbleBlower(items, r) {
    // playful pastel trumpet-nozzle bubble blower tower
    groundShadow(items, -0.32, -0.28, 0.28, 0.28);
    box(items, -0.32, -0.28, 0.28, 0.28, 0, 12.2, '#93c5fd');
    wallBand(items, -0.32, -0.28, 0.28, 0.28, 0, 2.2, '#6366f1');
    // pressure dial on front face
    items.push({ d: screenDiscD(-0.02, 0.285, 6.6, 3.2), fill: PAL.white, stroke: '#4338ca', w: 0.75 });
    line(items, [-0.02, 0.288, 6.6], [0.03, 0.288, 8.2], '#ec4899', 0.9);
    cyl(items, 0, 0, 0.14, 12.2, 24.2, '#c084fc', 0.1, { gloss: true, glossAlpha: 0.36 });
    // flared glossy trumpet bell
    cyl(items, 0, 0, 0.1, 24.2, 32.5, '#f472b6', 0.245, { gloss: true, glossAlpha: 0.4 });
    items.push({ d: uvEllipseD(0, 0, 32.7, 0.185), fill: '#bae6fd', stroke: '#be185d', w: 0.75 });
    // ascending trail of iridescent bubbles
    soapBubble(items, 0.02, -0.02, 39.5, 4.7, '#67e8f9');
    soapBubble(items, -0.1, 0.06, 48.5, 3.9, '#f0abfc');
    soapBubble(items, 0.12 + (r() - 0.5) * 0.08, -0.08, 56.5, 3.1, '#93c5fd');
  },

  bubblePool(items, r) {
    // circular pastel soap-solution basin with shimmering liquid & floating bubbles
    cylShadow(items, 0, 0, 0.44);
    cyl(items, 0, 0, 0.42, 0.2, 5.8, '#e9d5ff', 0.41, { gloss: true, glossAlpha: 0.26 });
    items.push({ d: uvEllipseD(0, 0, 6.0, 0.35), fill: '#7dd3fc', stroke: '#7c3aed', w: 0.8 });
    items.push({ d: uvEllipseD(0, 0, 6.15, 0.23), fill: '#e0f2fe' });
    items.push({ d: uvEllipseD(-0.08, -0.06, 6.25, 0.11, 0.07), fill: PAL.white, alpha: 0.8 });
    // foam bubbles resting on pool & lifting off
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + r() * 0.4;
      soapBubble(items, Math.cos(a) * 0.18, Math.sin(a) * 0.16, 7.8 + (i % 3) * 3.5, 2.6 + (i % 2) * 1.1, i % 2 ? '#f0abfc' : '#67e8f9');
    }
  },

  // ── 8. Battery Farm ─────────────────────────────────────────────────────────
  batteryRack(items, r) {
    // rows of giant lime-green & copper AA battery cells in dark charging racks
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#a3e635', '#4d7c0f', 0.7);
    // charging rack base rails with contact shadows
    groundShadow(items, -0.38, -0.34, 0.38, -0.06, 0.025);
    groundShadow(items, -0.38, 0.06, 0.38, 0.34, 0.025);
    box(items, -0.38, -0.34, 0.38, -0.06, 0.2, 3.2, PAL.slate);
    box(items, -0.38, 0.06, 0.38, 0.34, 0.2, 3.2, PAL.slate);
    const cols = [PAL.lime, '#65a30d', '#a3e635'];
    for (let row = 0; row < 2; row++) {
      const v = row === 0 ? -0.2 : 0.2;
      for (let col = 0; col < 3; col++) {
        const u = -0.26 + col * 0.26;
        aaBattery(items, u, v, 0.095, 19 + ((row + col) % 2) * 3, cols[(row + col) % cols.length]);
      }
    }
    // yellow power busbar linking the back row
    line(items, [-0.34, -0.32, 3.6 + (r() > 0.5 ? 0.2 : 0)], [0.34, -0.32, 3.6], PAL.yellow, 1.5);
  },

  batteryCells(items, r) {
    // giant hero AA battery towers with glossy copper caps & power bus cable
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#bef264', '#4d7c0f', 0.7);
    aaBattery(items, -0.18, -0.12, 0.15, 32.5, PAL.lime);
    aaBattery(items, 0.18, 0.14, 0.14, 27.5 + Math.round(r() * 3), '#65a30d');
    aaBattery(items, 0.16, -0.2, 0.11, 22.5, '#a3e635');
    // connecting copper bus cable + glowing terminal spark dot
    line(items, [-0.18, -0.12, 4.2], [0.18, 0.14, 4.2], PAL.copper, 2.2);
    line(items, [-0.18, -0.12, 4.8], [0.18, 0.14, 4.8], PAL.yellow, 0.75);
  },

  batteryCharger(items, r) {
    // charging substation shed with glowing charge-level bars & copper coils
    groundShadow(items, -0.36, -0.32, 0.32, 0.3);
    box(items, -0.36, -0.32, 0.32, 0.3, 0, 16, '#84cc16');
    wallBand(items, -0.36, -0.32, 0.32, 0.3, 0, 2.4, '#365314');
    gable(items, -0.4, -0.36, 0.36, 0.34, 16, 7.2, 'u', PAL.slate);
    // recessed charge-level bezel + glowing amber/green indicator bars on front wall
    face(items, [-0.26, 0.301, 3.2, 0.18, 0.301, 3.2, 0.18, 0.301, 13.8, -0.26, 0.301, 13.8], '#1e293b', '#365314', 0.65);
    for (let i = 0; i < 3; i++) {
      const z = 4.2 + i * 3.2;
      face(items, [-0.22, 0.303, z, 0.14, 0.303, z, 0.14, 0.303, z + 2.1, -0.22, 0.303, z + 2.1], i === 2 ? PAL.yellow : '#bef264', '#365314', 0.5);
    }
    // twin glossy copper charging coils on roof with live yellow spark arc
    cyl(items, -0.22, -0.1, 0.065, 20, 29.5, PAL.copper, 0.055, { gloss: true });
    cyl(items, 0.12, -0.1, 0.065, 20, 29.5, PAL.copper, 0.055, { gloss: true });
    items.push({ d: screenDiscD(-0.22, -0.1, 30.2, 1.9), fill: PAL.yellow, stroke: '#b45309', w: 0.5 });
    items.push({ d: screenDiscD(0.12, -0.1, 30.2, 1.9), fill: PAL.yellow, stroke: '#b45309', w: 0.5 });
    line(items, [-0.22, -0.1, 29.5 + (r() > 0.5 ? 0.5 : 0)], [0.12, -0.1, 29.5], PAL.yellow, 1.35);
  },

  // ── 9. Toy Factory ──────────────────────────────────────────────────────────
  toyBlockHall(items, r) {
    // stacked colorful magenta / yellow / cyan toy-block factory hall
    groundShadow(items, -0.4, -0.36, 0.36, 0.36);
    box(items, -0.4, -0.36, 0.36, 0.36, 0, 13.5, PAL.magenta);
    wallBand(items, -0.4, -0.36, 0.36, 0.36, 0, 2.0, '#86198f');
    box(items, -0.34, -0.3, 0.3, 0.3, 13.5, 24.5, PAL.yellow);
    box(items, -0.22, -0.2, 0.2, 0.2, 24.5, 31.5, PAL.cyan);
    windowGrid(items, -0.4, -0.36, 0.36, 0.36, 3.2, 11.5, 4, 1, r, { litChance: 0.55, lit: '#fef08a', dark: '#581c87', frame: PAL.white });
    windowGrid(items, -0.34, -0.3, 0.3, 0.3, 15.5, 22.5, 3, 1, r, { litChance: 0.45, lit: '#ffffff', dark: '#0369a1', frame: '#fef9c3' });
    // striped canopy over lower front entrance
    stripedAwning(items, 'left', 0.362, -0.2, 0.16, 7.8, 6.0, 0.09, 4, '#ef4444', PAL.white, '#991b1b');
    // toy brick studs on top cyan block with crisp highlights
    for (const [u, v] of [[-0.1, -0.08], [0.08, -0.08], [-0.1, 0.08], [0.08, 0.08]]) {
      cyl(items, u, v, 0.056, 31.5, 34.2, PAL.cyan, 0.056, { gloss: false });
    }
  },

  toyGearTower(items, r) {
    // cyan-and-magenta wing with meshing golden gears, sawtooth roof & striped chimney
    groundShadow(items, -0.38, -0.34, 0.34, 0.34);
    box(items, -0.38, -0.34, 0.34, 0.34, 0, 20, PAL.cyan);
    wallBand(items, -0.38, -0.34, 0.34, 0.34, 0, 2.4, '#0e7490');
    sawtooth(items, -0.4, -0.36, 0.36, 0.36, 20, 2, 7.2, PAL.magenta, '#fef9c3');
    // giant mechanical yellow gear + meshing mini-gear mounted on front face
    detailedGear(items, -0.04, 0.345, 11.2, 9.6, 6.9, 8, PAL.yellow, '#a16207', '#ec4899', 0.15);
    detailedGear(items, 0.22, 0.345, 6.2, 5.2, 3.6, 6, '#fb7185', '#9d174d', PAL.yellow, 0.4);
    // playful striped chimney stack with glossy sheen & steam puff
    cyl(items, 0.22, -0.18, 0.105, 20, 52.5, '#f43f5e', 0.085, { gloss: true, glossAlpha: 0.36 });
    cyl(items, 0.22, -0.18, 0.098, 34, 41.5, PAL.yellow, 0.094, { gloss: true, glossAlpha: 0.3 });
    cylBand(items, 0.22, -0.18, 0.096, 53.2 + (r() > 0.5 ? 0.5 : 0), PAL.cyan);
    items.push({ d: screenDiscD(0.26, -0.22, 58.5, 3.5), fill: PAL.white, stroke: '#94a3b8', w: 0.45, alpha: 0.82 });
  },

  toyTrainRoof(items, r) {
    // yellow & magenta factory hall crowned with a playful toy-train roof sign
    groundShadow(items, -0.4, -0.34, 0.36, 0.34);
    box(items, -0.4, -0.34, 0.36, 0.34, 0, 18, '#fbbf24');
    wallBand(items, -0.4, -0.34, 0.36, 0.34, 0, 2.2, '#b45309');
    windowGrid(items, -0.4, -0.34, 0.36, 0.34, 4.2, 15.5, 4, 1, r, { litChance: 0.5, dark: '#701a75', frame: PAL.cream });
    stripedAwning(items, 'left', 0.342, -0.26, 0.18, 8.2, 6.3, 0.09, 4, PAL.magenta, PAL.white, '#701a75');
    box(items, -0.42, -0.36, 0.38, 0.36, 18, 20.6, PAL.magenta);
    // miniature toy-train locomotive perched on the roof
    box(items, -0.26, -0.12, 0.04, 0.12, 20.6, 29.2, '#ef4444'); // red boiler
    box(items, 0.04, -0.14, 0.24, 0.14, 20.6, 34.4, '#3b82f6');  // blue cab
    // cab window
    face(items, [0.08, 0.142, 27.5, 0.2, 0.142, 27.5, 0.2, 0.142, 32.2, 0.08, 0.142, 32.2], '#fef08a', '#1e3a8a', 0.55);
    box(items, 0.02, -0.16, 0.26, 0.16, 34.4, 36.6, PAL.yellow); // yellow cab roof
    cyl(items, -0.16, 0, 0.055, 29.2, 36.4, PAL.yellow, 0.078, { gloss: false }); // flared funnel
    // tiny puff of white steam above toy funnel
    items.push({ d: screenDiscD(-0.18, -0.02, 40.5, 3.0), fill: PAL.white, stroke: '#cbd5e1', w: 0.45, alpha: 0.85 });
    // golden toy wheels with red hubs
    for (const u of [-0.18, -0.02, 0.14]) {
      items.push({ d: screenDiscD(u, 0.13, 21.6, 2.9), fill: PAL.yellow, stroke: '#7f1d1d', w: 0.7 });
      items.push({ d: screenDiscD(u, 0.13, 21.6, 1.0), fill: '#ef4444' });
    }
  },

  toyYard(items, r) {
    // yard with oversized colorful toy blocks, studs & mini conveyor
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#f5d0fe', '#c026d3', 0.7);
    groundShadow(items, -0.34, -0.28, -0.1, -0.04, 0.025);
    groundShadow(items, -0.04, -0.28, 0.2, -0.04, 0.025);
    groundShadow(items, 0.08, 0.12, 0.34, 0.34, 0.025);
    groundShadow(items, -0.32, 0.14, -0.1, 0.36, 0.025);
    box(items, -0.34, -0.28, -0.1, -0.04, 0.2, 10, '#ef4444');
    box(items, -0.04, -0.28, 0.2, -0.04, 0.2, 8.5, '#38bdf8');
    box(items, -0.22, -0.22, 0.02, 0.02, 10.2, 18, PAL.yellow);
    cyl(items, -0.1, -0.1, 0.05, 18, 20.2, PAL.yellow, 0.05, { gloss: false });
    box(items, 0.08, 0.12, 0.34, 0.34, 0.2, 7.5 + (r() > 0.5 ? 2 : 0), PAL.magenta);
    box(items, -0.32, 0.14, -0.1, 0.36, 0.2, 6.5, PAL.mint);
  },

  // ── 10. Toy Shop ────────────────────────────────────────────────────────────
  toyShopFront(items, r) {
    // whimsical striped-awning toy boutique with colorful display windows
    groundShadow(items, -0.38, -0.34, 0.36, 0.34);
    box(items, -0.38, -0.34, 0.36, 0.34, 0, 18.2, '#fbcfe8');
    wallBand(items, -0.38, -0.34, 0.36, 0.34, 0, 2.2, '#db2777');
    // bright cyan display windows with glass glint & colorful toy shapes inside
    face(items, [-0.3, 0.342, 2.4, -0.06, 0.342, 2.4, -0.06, 0.342, 10.5, -0.3, 0.342, 10.5], '#bae6fd', '#be185d', 0.75);
    face(items, [0.06, 0.342, 2.4, 0.3, 0.342, 2.4, 0.3, 0.342, 10.5, 0.06, 0.342, 10.5], '#bae6fd', '#be185d', 0.75);
    items.push({ d: screenDiscD(-0.18, 0.345, 5.8, 2.3), fill: '#ef4444', stroke: '#991b1b', w: 0.45 });
    items.push({ d: screenDiscD(0.18, 0.345, 5.8, 2.3), fill: PAL.yellow, stroke: '#a16207', w: 0.45 });
    line(items, [-0.26, 0.346, 3.6], [-0.14, 0.346, 9.6], PAL.white, 0.75, 0.7);
    line(items, [0.1, 0.346, 3.6], [0.22, 0.346, 9.6], PAL.white, 0.75, 0.7);
    // red-and-white striped scalloped storefront awning
    stripedAwning(items, 'left', 0.342, -0.38, 0.36, 12.2, 9.8, 0.12, 6, '#ef4444', PAL.white, '#991b1b');
    windowGrid(items, -0.38, -0.34, 0.36, 0.34, 12.6, 17.2, 3, 1, r, { litChance: 0.65, lit: '#fef08a', dark: '#0369a1', frame: PAL.white });
    gable(items, -0.42, -0.38, 0.4, 0.38, 18.2, 9.2, 'u', '#a855f7');
  },

  toyShopStar(items, r) {
    // boutique tower wing topped with a giant golden star sign
    groundShadow(items, -0.34, -0.32, 0.32, 0.32);
    box(items, -0.34, -0.32, 0.32, 0.32, 0, 21, '#67e8f9');
    wallBand(items, -0.34, -0.32, 0.32, 0.32, 0, 2.4, '#0891b2');
    windowGrid(items, -0.34, -0.32, 0.32, 0.32, 4.2, 18.5, 3, 2, r, { litChance: 0.6, lit: '#fef08a', dark: '#0e7490', frame: PAL.white });
    // pastel pink-and-white scalloped striped awning on right face
    stripedAwning(items, 'right', 0.322, -0.28, 0.28, 10.6, 8.4, 0.11, 4, '#ec4899', PAL.white, '#9d174d');
    gable(items, -0.38, -0.36, 0.36, 0.36, 21, 8.2, 'v', '#ec4899');
    // giant golden star sign mounted above the gable
    line(items, [0, 0, 28], [0, 0, 38.5], '#a16207', 2.1);
    items.push({ d: starD(0, 0, 44.5, 11.8, 5.1), fill: PAL.yellow, stroke: '#b45309', w: 0.95 });
    items.push({ d: starD(0, 0, 44.5, 5.6, 2.4), fill: '#fef9c3' });
  },

  toyShopCorner(items, r) {
    // cheerful butter-yellow & lilac boutique wing with striped canopy & pennant bunting
    groundShadow(items, -0.36, -0.32, 0.34, 0.32);
    box(items, -0.36, -0.32, 0.34, 0.32, 0, 16.2, '#fde68a');
    wallBand(items, -0.36, -0.32, 0.34, 0.32, 0, 2.2, '#d97706');
    windowGrid(items, -0.36, -0.32, 0.34, 0.32, 3.8, 14.2, 3, 1, r, { litChance: 0.55, lit: '#bae6fd', dark: '#9333ea', frame: PAL.white });
    stripedAwning(items, 'right', 0.342, -0.24, 0.24, 9.2, 7.2, 0.1, 4, '#a855f7', PAL.white, '#6b21a8');
    gable(items, -0.4, -0.36, 0.38, 0.36, 16.2, 8.2, 'u', '#f472b6');
    // colorful pennant bunting across front eave
    line(items, [-0.36, 0.33, 15.6], [0.34, 0.33, 15.6], '#7e22ce', 0.85);
    const flags = ['#ef4444', '#38bdf8', '#facc15', '#10b981'];
    for (let i = 0; i < 4; i++) {
      const u = -0.26 + i * 0.16;
      face(items, [u, 0.33, 15.6, u + 0.1, 0.33, 15.6, u + 0.05, 0.33, 12.6], flags[i], shade(flags[i], 0.5), 0.5);
    }
  },

  toyShopCourtyard(items, r) {
    // boutique gift-box courtyard & pinwheel stand
    face(items, [-0.45, -0.45, 0.12, 0.45, -0.45, 0.12, 0.45, 0.45, 0.12, -0.45, 0.45, 0.12], '#fae8ff', '#d946ef', 0.7);
    groundShadow(items, -0.32, -0.22, -0.08, 0.02, 0.025);
    groundShadow(items, 0.08, -0.24, 0.32, 0.0, 0.025);
    // oversized gift-wrapped boxes with crossed ribbons & top bow
    box(items, -0.32, -0.22, -0.08, 0.02, 0.2, 8.5, '#f43f5e');
    line(items, [-0.2, -0.22, 8.7], [-0.2, 0.02, 8.7], PAL.yellow, 1.45);
    line(items, [-0.32, -0.1, 8.7], [-0.08, -0.1, 8.7], PAL.yellow, 1.45);
    items.push({ d: screenDiscD(-0.2, -0.1, 9.8, 2.0), fill: PAL.yellow, stroke: '#b45309', w: 0.45 });
    box(items, 0.08, -0.24, 0.32, 0.0, 0.2, 7.5, '#38bdf8');
    line(items, [0.2, -0.24, 7.7], [0.2, 0.0, 7.7], PAL.pinkLight, 1.45);
    line(items, [0.08, -0.12, 7.7], [0.32, -0.12, 7.7], PAL.pinkLight, 1.45);
    // playful pinwheel post
    line(items, [-0.02, 0.24, 0.2], [-0.02, 0.24, 18.5], PAL.white, 1.9);
    items.push({ d: starD(-0.02, 0.24, 19.4 + (r() > 0.5 ? 0.5 : 0), 6.5, 2.6), fill: '#ec4899', stroke: '#831843', w: 0.75 });
    items.push({ d: screenDiscD(-0.02, 0.24, 19.4, 1.8), fill: PAL.yellow, stroke: '#831843', w: 0.45 });
  },

  // ── 11. Sugar Mine ──────────────────────────────────────────────────────────
  sugarHeadframe(items, r) {
    // frosted cream winding house + pastel-blue lattice headframe with pink/gold sheave
    groundShadow(items, -0.36, 0.08, 0.04, 0.4, 0.035);
    box(items, -0.36, 0.08, 0.04, 0.4, 0, 12.6, '#e0f2fe', '#0369a1');
    wallBand(items, -0.36, 0.08, 0.04, 0.4, 0, 2.0, '#38bdf8');
    windowGrid(items, -0.36, 0.08, 0.04, 0.4, 4, 10.8, 2, 1, r, { litChance: 0.5, lit: '#fef08a', dark: '#0369a1', frame: PAL.white });
    cyl(items, -0.3, 0.34, 0.052, 12.6, 24.5, '#f9a8d4', 0.046, { gloss: false });
    const apex = [-0.14, 0.2, 47.5];
    const legs = [[-0.28, 0.02], [0.0, 0.02], [-0.28, 0.38], [0.0, 0.38]];
    for (const [u, v] of legs) line(items, [u, v, 2], apex, '#38bdf8', 1.85);
    for (let i = 1; i <= 3; i++) {
      const k = i / 4;
      const u0 = -0.28 + (apex[0] + 0.28) * k, u1 = 0.0 + (apex[0] - 0.0) * k;
      const v0 = 0.02 + (apex[1] - 0.02) * k, v1 = 0.38 + (apex[1] - 0.38) * k;
      const z = 2 + 45.5 * k;
      line(items, [u0, v0, z], [u1, v0, z], '#7dd3fc', 1.0);
      line(items, [u0, v1, z], [u1, v1, z], '#7dd3fc', 1.0);
      line(items, [u0, v0, z], [u0, v1, z], '#7dd3fc', 1.0);
    }
    // spoked pastel-pink & gold head pulley wheel
    detailedGear(items, apex[0], apex[1], apex[2] + 3, 6.4, 5.2, 8, '#f472b6', '#9d174d', PAL.yellow, 0);
    // inclined skip track & sugar skip cart
    line(items, [0.26, 0.34, 1], [-0.12, 0.22, 41.5], '#0284c7', 1.3);
    box(items, 0.1, 0.24, 0.22, 0.35, 1.5, 5.5, PAL.white, '#0284c7');
  },

  sugarMounds(items, r) {
    // sparkling white sugar-crystal mounds with faceted sugar-cube prisms
    sugarMound(items, r, -0.14, 0.06, 0.27, 13.5);
    sugarMound(items, r, 0.22, 0.18, 0.18, 9.5);
    // giant sparkling sugar-cube crystals at base with contact shadows
    groundShadow(items, 0.14, -0.26, 0.3, -0.1, 0.025);
    groundShadow(items, -0.34, 0.24, -0.2, 0.38, 0.025);
    box(items, 0.14, -0.26, 0.3, -0.1, 0.2, 6.8, PAL.white, '#94a3b8');
    box(items, -0.34, 0.24, -0.2, 0.38, 0.2, 5.4, '#f1f5f9', '#94a3b8');
    items.push({ d: starD(0.22, -0.18, 8.4, 2.7, 1.0), fill: PAL.white, stroke: '#38bdf8', w: 0.45 });
  },

  sugarConveyor(items, r) {
    // pastel-teal belt conveyor discharging sparkling white sugar onto a mound
    sugarMound(items, r, 0.12, 0.14, 0.23, 10.8);
    conveyorBelt(items, [-0.42, -0.34], [0.02, 0.04], 2.5, 14.8, '#0d9488', PAL.white, '#e0f2fe');
  },

  sugarShed(items, r) {
    // frosted pastel-lavender & cream sugar-bagging shed with striped canopy & sugar sacks
    groundShadow(items, -0.34, -0.3, 0.32, 0.28);
    box(items, -0.34, -0.3, 0.32, 0.28, 0, 14.2, '#e0e7ff', '#4f46e5');
    wallBand(items, -0.34, -0.3, 0.32, 0.28, 0, 2.0, '#6366f1');
    windowGrid(items, -0.34, -0.3, 0.32, 0.28, 4.2, 12.2, 2, 1, r, { litChance: 0.45, lit: '#fef08a', dark: '#3730a3', frame: PAL.white });
    face(items, [-0.12, 0.282, 0.2, 0.14, 0.282, 0.2, 0.14, 0.282, 8.4, -0.12, 0.282, 8.4], '#c7d2fe', '#4f46e5', 0.65);
    stripedAwning(items, 'left', 0.282, -0.18, 0.2, 9.2, 7.4, 0.09, 4, '#38bdf8', PAL.white, '#0369a1');
    gable(items, -0.38, -0.34, 0.36, 0.32, 14.2, 8.2, 'u', '#38bdf8');
    // stacked white sugar sacks beside loading bay
    for (let i = 0; i < 3; i++) {
      items.push({ d: uvEllipseD(-0.24 + i * 0.12, 0.385, 0.6, 0.06, 0.046), fill: PAL.shadow, alpha: 0.18 });
      items.push({ d: uvEllipseD(-0.24 + i * 0.12, 0.38, 1.6, 0.056, 0.043), fill: PAL.white, stroke: '#94a3b8', w: 0.55 });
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

/**
 * SVG-authored road-vehicle art (render-only). Town cars, player buses / trolleybuses / trams and
 * player trucks are described as small SVG scenes in sprite space (origin = tile centre, y up =
 * negative) and rasterised synchronously with `new Path2D(d)` into a sprite canvas
 * (`sprites/canvas.js` makeSprite) — the same approach as svg/roadSvg.js, svg/buildingSvg.js and
 * svg/treeSvg.js: no <img> decoding, no per-frame path building.
 *
 * Geometry is identical to the classic sprites (`sprites/cars.js` SPEC, `sprites/vehicles.js`
 * segment bodies): the same tile-space boxes, the same 4 travel directions (dir bits N=1, E=2,
 * S=4, W=8), the same sprite sizes/anchors (40x40 @ 20,28 for town cars; 56x56 @ 28,36.96 for
 * vehicle segments), so vehicles sit in the road lanes exactly as before. The look is the clean
 * vector style of the rest of the art: flat-shaded faces (top light, sides darker), crisp darker
 * outlines one shade below the face, dark glass with a light top reflection, tiny head/tail lamps
 * and a soft elliptical ground shadow. Sprites are cached per (type, colour, direction) at 2x (4x
 * when the camera is zoomed past 2x, like the vector trees).
 *
 * Vehicle types: all 20 town-car body types from `CAR_TYPES` (hatch, sedan, lada, suv, taxi, van,
 * truck, minibus, police, ambulance, coupe, pickup, electric_ev, microcar, limo, suv_luxury,
 * fire_truck, box_truck, tanker_truck, city_shuttle), city / coach / articulated buses with the
 * company livery colour and a windows band, trolleybuses, trams (company colour + cream band,
 * pantograph on electric models) and trucks whose cab carries the player paint and whose cargo body
 * is coloured by cargo type / fill. Trains, ships and aircraft stay classic.
 *
 * Night: the renderer draws animated headlight cones and the night tint in
 * `layers/atmosphere.js` (a separate screen-space pass), so the sprites themselves stay daylight
 * sprites; the lamp faces are kept bright so they read at dusk.
 *
 * Style switch mirrors roads/houses/trees: `vehicleStyle()` / `setVehicleStyle('vector'|'classic')`,
 * persisted in localStorage key `tt.vehicleStyle`, default 'vector'. Without Path2D (bun tests) or
 * in classic mode the `vector*Sprite()` calls return null and the caller falls back to the existing
 * classic sprite.
 */
import { HALF_W, HALF_H } from '../iso.js';
import { makeSprite, spritePixelScale } from '../sprites/canvas.js';
import { shade, playerVehicleColour } from '../palette.js';
import { SPEC, CAR_TYPES, CAR_PALETTE } from '../sprites/cars.js';
import { orient } from '../sprites/iso3d.js';
import { cargoColor } from '../sprites/cargoColors.js';

/** Style switch storage key (default 'vector'). */
const KEY = 'tt.vehicleStyle';

/** Sprite boxes/anchors — identical to the classic sprites. */
const CAR_SIZE = 40, CAR_AX = 20, CAR_AY = 28;
const VEH_SIZE = 56, VEH_AX = 28, VEH_AY = 36.96;

/** Crisp outline ink and dark glass. */
const INK = '#12171f';
const GLASS = '#243244';
const GLASS_TOP = '#3d5875';

/** Mosgortrans-style bus liveries, same list as sprites/buses.js: [body, stripe]. */
const BUS_LIVERIES = [['#f8fafc', '#1d4ed8'], ['#f8fafc', '#15803d'], ['#fde047', '#1f2937'], ['#e2e8f0', '#dc2626']];
/** Player truck cab paint picks, same list as sprites/vehicles.js. */
const CAB_COLORS = ['#1e6fd9', '#f2c230', '#b91c1c', '#e5e7eb', '#166534'];
/** Model id -> truck body, same map as sprites/vehicles.js. */
const TRUCK_BODY = { trk_tanker: 'tank', trk_bulk: 'bulk', trk_log: 'logs', trk_goods: 'box', trk_mail: 'box', trk_steel: 'flat', trk_cattle: 'cattle', trk_heavy: 'flat', trk_armoured: 'box' };
/** Model id -> bus variant, same map as sprites/vehicles.js. */
const BUS_VARIANT = { bus_city: 0, bus_express: 1, bus_modern: 2, bus_artic: 2 };

/** SVG coordinate rounding (0.1 px is plenty at 2x/4x source resolution). */
const f1 = (n) => Math.round(n * 10) / 10;

/** Even cubic-bezier arc constant for an ellipse quarter. */
const K = 0.5522847498;

/**
 * Path data for an axis-aligned ellipse.
 * @param {number} cx @param {number} cy @param {number} rx @param {number} ry
 */
function ellipseD(cx, cy, rx, ry) {
  const kx = rx * K, ky = ry * K;
  return `M${f1(cx - rx)} ${f1(cy)}`
    + `C${f1(cx - rx)} ${f1(cy - ky)} ${f1(cx - kx)} ${f1(cy - ry)} ${f1(cx)} ${f1(cy - ry)}`
    + `C${f1(cx + kx)} ${f1(cy - ry)} ${f1(cx + rx)} ${f1(cy - ky)} ${f1(cx + rx)} ${f1(cy)}`
    + `C${f1(cx + rx)} ${f1(cy + ky)} ${f1(cx + kx)} ${f1(cy + ry)} ${f1(cx)} ${f1(cy + ry)}`
    + `C${f1(cx - kx)} ${f1(cy + ry)} ${f1(cx - rx)} ${f1(cy + ky)} ${f1(cx - rx)} ${f1(cy)}Z`;
}

/**
 * Project flat tile-space triples [u,v,z,...] to a closed sprite-space path.
 * @param {number[]} pts
 */
function projD(pts) {
  let d = '';
  for (let i = 0; i < pts.length; i += 3) {
    const x = (pts[i] - pts[i + 1]) * HALF_W;
    const y = (pts[i] + pts[i + 1]) * HALF_H - pts[i + 2];
    d += (i ? 'L' : 'M') + f1(x) + ' ' + f1(y);
  }
  return d + 'Z';
}

/**
 * Push one flat-shaded, outlined face.
 * @param {object[]} items scene items
 * @param {number[]} pts flat tile-space triples
 * @param {string} fill
 * @param {string} [stroke]
 * @param {number} [w]
 */
function face(items, pts, fill, stroke = INK, w = 0.55) {
  items.push({ d: projD(pts), fill, stroke, w });
}

/**
 * Oriented box with three visible faces (front-left darkest, right mid, top light) — the vector
 * twin of `obox()` in sprites/iso3d.js, with a crisp outline instead of a translucent hairline.
 * @param {object[]} items
 * @param {'u'|'v'} axis
 * @param {number} a0 @param {number} a1 along-axis range
 * @param {number} b0 @param {number} b1 across range
 * @param {number} z0 @param {number} z1 height range (px)
 * @param {string} color @param {string} [top] @param {string} [edge]
 */
function vbox(items, axis, a0, a1, b0, b1, z0, z1, color, top, edge) {
  const [u0, u1, v0, v1] = axis === 'u' ? [a0, a1, b0, b1] : [b0, b1, a0, a1];
  const e = edge || shade(color, 0.5);
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, 0.82), e);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, 0.66), e);
  face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], top || shade(color, 1.12), e);
}

/** Dark glass box (top face defaults to the same dark glass so window bands never read as a bright slab). */
function glassBox(items, axis, a0, a1, b0, b1, z0, z1, top) {
  vbox(items, axis, a0, a1, b0, b1, z0, z1, GLASS, top || GLASS, '#0e1722');
}

/** Soft two-pass elliptical ground shadow (replaces the classic hard diamond). */
function softShadow(items, len, w) {
  const rx = (len + w) * HALF_W, ry = (len + w) * HALF_H;
  items.push({ d: ellipseD(0, 1.1, rx * 0.96, ry * 0.84), fill: 'rgba(12,18,28,0.14)' });
  items.push({ d: ellipseD(0, 0.5, rx * 0.74, ry * 0.62), fill: 'rgba(12,18,28,0.17)' });
}

/** Four wheels on both sides (same fractions as sprites/iso3d.js wheels()). */
function wheels(items, axis, len, w, r, wheelLen) {
  for (const a of [-len * 0.62, len * 0.62]) {
    for (const b of [-w, w]) {
      vbox(items, axis, a - wheelLen / 2, a + wheelLen / 2, b - 0.012, b + 0.012, 0, r, '#141a20', '#202934', '#0a0e13');
    }
  }
}

/** Small lamp patch on the front/rear end face. */
function lamp(items, axis, sgn, end, b0, b1, z0, z1, color) {
  const a = sgn * end;
  vbox(items, axis, a - 0.006, a + 0.006, b0, b1, z0, z1, color, color, shade(color, 0.62));
}

/** Strip along the sides (a0..a1) that oversails the body by a hair. */
function sideStrip(items, axis, a0, a1, w, z0, z1, color) {
  vbox(items, axis, a0, a1, -w - 0.003, w + 0.003, z0, z1, color, shade(color, 1.1));
}

// ---------------------------------------------------------------------------------------------
// Town cars (20 body types, same SPEC geometry as sprites/cars.js)
// ---------------------------------------------------------------------------------------------

/**
 * Draw one car body into an item list (vector twin of drawCar in sprites/cars.js).
 * @param {object[]} items
 * @param {string} name body type
 * @param {string} col body colour
 * @param {'u'|'v'} axis
 * @param {number} s travel sign
 */
function carItems(items, name, col, axis, s) {
  const sp = SPEC[name] || SPEC.sedan;
  const L = sp.L, W = sp.W;
  const bodyDark = shade(col, 0.80);
  const trim = shade(col, 1.16);
  /** Map vehicle-local [-1=rear, +1=front] span [f0, f1] to ordered [a0, a1]. */
  const span = (f0, f1) => (s > 0 ? [f0 * L, f1 * L] : [-f1 * L, -f0 * L]);

  softShadow(items, L + 0.022, W + 0.032);
  wheels(items, axis, L, W, 2.7, 0.052);
  // chassis / lower trim, then the painted body with a side accent line
  vbox(items, axis, -L, L, -W * 0.98, W * 0.98, 1.2, 2.2, '#1f2937', '#2b3947');
  vbox(items, axis, -L, L, -W, W, 2.0, sp.h, col, trim);
  sideStrip(items, axis, -L * 0.92, L * 0.92, W, sp.h * 0.55, sp.h * 0.55 + 0.8, bodyDark);
  if (sp.cab) {
    const [c0, c1] = sp.cab;
    const [a0, a1] = span(c0, c1);
    glassBox(items, axis, a0, a1, -W * sp.cw, W * sp.cw, sp.h, sp.ch, trim);
    // roof and a pillar divider, like the classic cabin
    vbox(items, axis, a0 + 0.008, a1 - 0.008, -W * (sp.cw - 0.05), W * (sp.cw - 0.05), sp.ch - 0.4, sp.ch, trim);
    const mid = (a0 + a1) / 2;
    vbox(items, axis, mid - 0.006, mid + 0.006, -W * sp.cw - 0.002, W * sp.cw + 0.002, sp.h, sp.ch - 0.2, col);
  }
  // front grille / bumper
  vbox(items, axis, s > 0 ? L - 0.012 : -L - 0.004, s > 0 ? L + 0.004 : -L + 0.012, -W * 0.55, W * 0.55, 2.3, 3.4, '#374151', '#48586a');

  if (name === 'minibus') {
    glassBox(items, axis, -L * 0.9, L * 0.35, -W - 0.003, W + 0.003, sp.h * 0.42, sp.h - 0.8);
    vbox(items, axis, -L, L, -W, W, sp.h - 0.6, sp.h, shade(col, 1.08));
    vbox(items, axis, s > 0 ? L * 0.55 : -L * 0.55, s > 0 ? L * 0.72 : -L * 0.38, -W - 0.003, W + 0.003, 2.4, sp.h * 0.45, '#64748b');
  }
  if (name === 'ambulance') {
    glassBox(items, axis, -L * 0.95, L * 0.25, -W - 0.003, W + 0.003, sp.h * 0.45, sp.h - 1);
    sideStrip(items, axis, -L, L, W, 2.6, 4.2, '#dc2626');
    sideStrip(items, axis, -L * 0.45, -L * 0.25, W + 0.001, sp.h * 0.55, sp.h * 0.82, '#dc2626');
    sideStrip(items, axis, -L * 0.42, -L * 0.28, W + 0.001, sp.h * 0.62, sp.h * 0.75, '#f8fafc');
    sideStrip(items, axis, -L * 0.38, -L * 0.32, W + 0.001, sp.h * 0.58, sp.h * 0.79, '#f8fafc');
  }
  if (name === 'van') {
    glassBox(items, axis, -L * 0.75, L * 0.3, -W - 0.003, W + 0.003, sp.h * 0.45, sp.h - 1.2);
    vbox(items, axis, -L, L, -W, W, sp.h - 0.5, sp.h, shade(col, 1.06));
  }
  if (name === 'truck') {
    const [b0, b1] = span(-1, 0.42);
    vbox(items, axis, b0, b1, -W, W, 3.2, 11.5, '#e7e5e4', '#f5f5f4');
    sideStrip(items, axis, b0 + 0.01, b1 - 0.01, W, 5.5, 8.5, '#64748b');
    vbox(items, axis, b0, b1, -W * 0.96, W * 0.96, 11.5, 12.1, '#d4d4d8');
    vbox(items, axis, s > 0 ? b0 - 0.006 : b1 - 0.002, s > 0 ? b0 + 0.002 : b1 + 0.006, -W * 0.35, W * 0.35, 1.2, 3.2, '#27272a');
  }
  if (name === 'taxi') {
    // roof sign and the black checker band along the doors
    vbox(items, axis, -0.04, 0.04, -0.022, 0.022, sp.ch, sp.ch + 2.2, '#facc15', '#fef08a', '#8a6d05');
    sideStrip(items, axis, -L, L, W, 2.2, 3.1, '#111827');
    sideStrip(items, axis, -L * 0.25, L * 0.25, W, sp.h - 0.3, sp.h, '#111827');
  }
  if (name === 'police') {
    sideStrip(items, axis, -L, L, W, 2.8, 4.3, '#1d4ed8');
    sideStrip(items, axis, -L * 0.9, L * 0.9, W, 4.3, 4.8, '#e5e7eb');
    vbox(items, axis, -0.055, 0.055, -0.032, 0.032, sp.ch, sp.ch + 1.8, '#1e293b');
    vbox(items, axis, -0.055, -0.005, -0.032, 0.032, sp.ch + 1.8, sp.ch + 3.1, '#2563eb', '#60a5fa');
    vbox(items, axis, 0.005, 0.055, -0.032, 0.032, sp.ch + 1.8, sp.ch + 3.1, '#ef4444', '#f87171');
  }
  if (name === 'coupe') {
    const [sp0, sp1] = span(-0.98, -0.80);
    vbox(items, axis, sp0, sp1, -W * 0.92, W * 0.92, sp.h + 0.4, sp.h + 1.3, '#111827', '#374151');
    const [hd0, hd1] = span(0.26, 0.90);
    vbox(items, axis, hd0, hd1, -W * 0.28, W * 0.28, sp.h, sp.h + 0.25, bodyDark, trim);
  }
  if (name === 'pickup') {
    // open bed with a dark recessed liner and side rails
    const [b0, b1] = span(-0.96, -0.09);
    vbox(items, axis, b0, b1, -W * 0.80, W * 0.80, sp.h - 0.5, sp.h + 0.15, '#1e293b', '#0f172a');
    vbox(items, axis, b0, b1, -W, -W * 0.78, sp.h - 0.1, sp.h + 0.9, col, trim);
    vbox(items, axis, b0, b1, W * 0.78, W, sp.h - 0.1, sp.h + 0.9, col, trim);
    const [tg0, tg1] = span(-1.0, -0.92);
    vbox(items, axis, tg0, tg1, -W, W, sp.h - 0.1, sp.h + 0.85, bodyDark, trim);
  }
  if (name === 'electric_ev') {
    sideStrip(items, axis, -L * 0.96, L * 0.96, W, 1.8, 2.6, '#06b6d4');
    const [rf0, rf1] = span(-0.38, 0.26);
    vbox(items, axis, rf0, rf1, -W * 0.76, W * 0.76, sp.ch - 0.3, sp.ch + 0.15, '#0f172a', '#1e293b');
    const [lb0, lb1] = span(0.92, 1.01);
    vbox(items, axis, lb0, lb1, -W * 0.62, W * 0.62, 3.0, 3.6, '#22d3ee', '#67e8f9');
  }
  if (name === 'microcar') {
    const [c0, c1] = span(-0.62, 0.42);
    vbox(items, axis, c0, c1, -W * 0.92, W * 0.92, sp.ch - 0.5, sp.ch + 0.25, '#334155', '#e2e8f0');
    sideStrip(items, axis, -L * 0.75, L * 0.75, W, 2.2, 2.9, '#cbd5e1');
  }
  if (name === 'limo') {
    const [c0, c1] = span(-0.56, 0.38);
    vbox(items, axis, c0 + 0.006, c1 - 0.006, -W * sp.cw - 0.002, W * sp.cw + 0.002, sp.h + 0.2, sp.ch - 0.5, '#0f172a', '#1e293b');
    sideStrip(items, axis, -L * 0.96, L * 0.96, W, sp.h - 0.5, sp.h + 0.15, '#cbd5e1');
    for (const frac of [-0.30, 0.06]) {
      const [p0, p1] = span(frac - 0.03, frac + 0.03);
      vbox(items, axis, p0, p1, -W * sp.cw - 0.003, W * sp.cw + 0.003, sp.h, sp.ch - 0.2, col);
    }
  }
  if (name === 'suv_luxury') {
    sideStrip(items, axis, -L * 0.95, L * 0.95, W, sp.h - 0.6, sp.h + 0.1, '#cbd5e1');
    const [r0, r1] = span(-0.50, 0.26);
    vbox(items, axis, r0, r1, -W * 0.84, -W * 0.70, sp.ch, sp.ch + 0.85, '#94a3b8', '#e2e8f0');
    vbox(items, axis, r0, r1, W * 0.70, W * 0.84, sp.ch, sp.ch + 0.85, '#94a3b8', '#e2e8f0');
  }
  if (name === 'fire_truck') {
    sideStrip(items, axis, -L, L, W, 3.2, 4.4, '#f8fafc');
    const [eq0, eq1] = span(-0.88, 0.36);
    sideStrip(items, axis, eq0, eq1, W, 4.8, 7.6, '#94a3b8');
    const [ld0, ld1] = span(-0.94, 0.40);
    vbox(items, axis, ld0, ld1, -W * 0.52, -W * 0.28, sp.h, sp.h + 1.9, '#e2e8f0', '#ffffff');
    vbox(items, axis, ld0, ld1, W * 0.28, W * 0.52, sp.h, sp.h + 1.9, '#e2e8f0', '#ffffff');
    vbox(items, axis, ld0 + 0.015, ld1 - 0.015, -W * 0.32, W * 0.32, sp.h + 0.5, sp.h + 1.3, '#cbd5e1', '#f8fafc');
    const [eb0, eb1] = span(0.64, 0.84);
    vbox(items, axis, eb0, eb1, -W * 0.78, W * 0.78, sp.ch, sp.ch + 1.2, '#1e293b');
    vbox(items, axis, eb0, eb1, -W * 0.78, -W * 0.16, sp.ch + 1.2, sp.ch + 2.4, '#ef4444', '#f87171');
    vbox(items, axis, eb0, eb1, -W * 0.16, W * 0.16, sp.ch + 1.2, sp.ch + 2.4, '#f8fafc', '#ffffff');
    vbox(items, axis, eb0, eb1, W * 0.16, W * 0.78, sp.ch + 1.2, sp.ch + 2.4, '#ef4444', '#f87171');
  }
  if (name === 'box_truck') {
    const [b0, b1] = span(-1.0, 0.44);
    vbox(items, axis, b0, b1, -W * 1.02, W * 1.02, 3.3, 12.2, '#f1f5f9', '#ffffff');
    sideStrip(items, axis, b0 + 0.012, b1 - 0.012, W * 1.02, 6.2, 8.6, '#3b82f6');
    vbox(items, axis, b0, b1, -W * 0.98, W * 0.98, 12.2, 12.7, '#cbd5e1', '#e2e8f0');
    const [mf0, mf1] = span(-1.02, -0.96);
    vbox(items, axis, mf0, mf1, -W * 0.45, W * 0.45, 1.2, 3.3, '#27272a');
  }
  if (name === 'tanker_truck') {
    const [b0, b1] = span(-0.98, 0.44);
    vbox(items, axis, b0 + 0.01, b1 - 0.01, -W * 0.72, W * 0.72, 3.2, 4.4, '#334155');
    vbox(items, axis, b0, b1, -W * 0.94, W * 0.94, 4.4, 9.2, '#cbd5e1', '#e2e8f0');
    vbox(items, axis, b0 + 0.008, b1 - 0.008, -W * 0.70, W * 0.70, 9.2, 10.9, '#e2e8f0', '#f8fafc');
    for (const frac of [-0.62, -0.25, 0.12]) {
      const [r0, r1] = span(frac - 0.025, frac + 0.025);
      vbox(items, axis, r0, r1, -W * 0.96, W * 0.96, 4.4, 9.4, '#64748b');
      vbox(items, axis, r0, r1, -W * 0.34, W * 0.34, 10.9, 11.7, '#94a3b8', '#cbd5e1');
    }
  }
  if (name === 'city_shuttle') {
    const [w0, w1] = span(-0.90, 0.42);
    glassBox(items, axis, w0, w1, -W - 0.003, W + 0.003, sp.h * 0.44, sp.h - 0.8);
    sideStrip(items, axis, -L, L, W, 2.3, 3.9, '#0d9488');
    sideStrip(items, axis, -L * 0.96, L * 0.96, W, sp.h - 0.7, sp.h + 0.1, '#2dd4bf');
    const [ac0, ac1] = span(-0.55, 0.25);
    vbox(items, axis, ac0, ac1, -W * 0.62, W * 0.62, sp.h, sp.h + 1.4, '#e2e8f0', '#f8fafc');
    vbox(items, axis, ac0 + 0.01, ac1 - 0.01, -W * 0.64, W * 0.64, sp.h + 0.3, sp.h + 0.8, '#14b8a6');
  }
  // headlights (front) and brake/tail lights (rear)
  lamp(items, axis, s, L, -W * 0.72, -W * 0.35, 2.4, 3.8, '#fff3b0');
  lamp(items, axis, s, L, W * 0.35, W * 0.72, 2.4, 3.8, '#fff3b0');
  lamp(items, axis, -s, L, -W * 0.72, -W * 0.35, 2.4, 3.7, '#e5484d');
  lamp(items, axis, -s, L, W * 0.35, W * 0.72, 2.4, 3.7, '#e5484d');
}

/** Normalise a dir bit to the four supported ones (same fallback as cars.js). */
function normDir(dir) {
  return dir === 1 || dir === 2 || dir === 4 || dir === 8 ? dir : 2;
}

/** @param {number} type @param {number} color @param {number} dir */
export function carScene(type, color, dir) {
  const t = ((type | 0) % CAR_TYPES.length + CAR_TYPES.length) % CAR_TYPES.length;
  const c = ((color | 0) % CAR_PALETTE.length + CAR_PALETTE.length) % CAR_PALETTE.length;
  const dd = normDir(dir);
  const { axis, s } = orient(dd);
  const items = [];
  carItems(items, CAR_TYPES[t], CAR_PALETTE[c], axis, s);
  return { kind: 'car', type: t, color: c, dir: dd, w: CAR_SIZE, h: CAR_SIZE, ax: CAR_AX, ay: CAR_AY, items };
}

// ---------------------------------------------------------------------------------------------
// Player road vehicles (buses / trolleybuses / trams / trucks) — same bodies as sprites/buses.js
// ---------------------------------------------------------------------------------------------

/** City bus body: painted body, window band, livery stripe, windscreen and lamps. */
function busItems(items, axis, s, L, W, H, body, stripe, articulated) {
  softShadow(items, L + 0.02, W + 0.03);
  wheels(items, axis, L, W, 2.6, 0.06);
  vbox(items, axis, -L, L, -W * 0.88, W * 0.88, 1.0, 1.8, '#1b2430');
  if (articulated) {
    vbox(items, axis, -L, -0.02, -W, W, 1.5, H, body, shade(body, 1.06));
    vbox(items, axis, 0.01, L, -W * 0.9, W * 0.9, 2, H - 1.5, body, shade(body, 1.06));
    vbox(items, axis, -0.03, 0.03, -W * 0.8, W * 0.8, 1.5, H - 1, '#374151', '#4b5563');
  } else {
    vbox(items, axis, -L, L, -W, W, 1.5, H, body, shade(body, 1.08));
  }
  // window band and livery stripe along both sides
  glassBox(items, axis, -L * 0.82, L * 0.82, -W - 0.004, W + 0.004, H * 0.45, H * 0.82);
  sideStrip(items, axis, -L, L, W, H * 0.3, H * 0.36, stripe);
  // windscreen on the leading end
  glassBox(items, axis, s > 0 ? L - 0.01 : -L - 0.005, s > 0 ? L + 0.005 : -L + 0.01, -W * 0.75, W * 0.75, 2.5, H * 0.8);
  // roof equipment pod (reads as AC / batteries) and a thin roof highlight
  vbox(items, axis, -L * 0.42, L * 0.22, -W * 0.5, W * 0.5, H, H + 0.9, '#d7dde5', '#eef2f6');
  lamp(items, axis, s, L, -W * 0.7, -W * 0.3, 2, 3.5, '#fff3b0');
  lamp(items, axis, s, L, W * 0.3, W * 0.7, 2, 3.5, '#fff3b0');
  lamp(items, axis, -s, L, -W * 0.7, -W * 0.3, 2, 3.5, '#e5484d');
  lamp(items, axis, -s, L, W * 0.3, W * 0.7, 2, 3.5, '#e5484d');
}

/** @param {number} dir @param {number} variant 0 city / 1 coach / 2 articulated @param {number} livery @param {string} [override] */
export function busScene(dir, variant, livery, override) {
  const [body0, stripe] = BUS_LIVERIES[livery % BUS_LIVERIES.length];
  const body = override || body0;
  const { axis, s } = orient(normDir(dir));
  const items = [];
  if (variant === 1) {
    busItems(items, axis, s, 0.25, 0.085, 9, body, '#1e3a8a', false);
    vbox(items, axis, -0.12, 0.12, -0.06, 0.06, 9, 10.5, '#94a3b8', '#cbd5e1');
  } else if (variant === 2) {
    busItems(items, axis, s, 0.27, 0.088, 10, body, stripe, true);
  } else {
    busItems(items, axis, s, 0.23, 0.092, 9, body, stripe, false);
  }
  return { kind: 'bus', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

/** Trolleybus: city bus body plus two poles to the overhead wire. */
export function trolleyScene(dir, livery) {
  const [body, stripe] = BUS_LIVERIES[livery % BUS_LIVERIES.length];
  const { axis, s } = orient(normDir(dir));
  const items = [];
  busItems(items, axis, s, 0.25, 0.09, 9.5, body, stripe, false);
  vbox(items, axis, -0.05, -0.02, -0.01, 0.01, 9.5, 13, '#4b5563', '#6b7280');
  vbox(items, axis, 0.02, 0.05, -0.01, 0.01, 9.5, 13, '#4b5563', '#6b7280');
  vbox(items, axis, -0.06, 0.06, -0.005, 0.005, 13, 13.5, '#111827');
  return { kind: 'bus', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

/** Tram: two car bodies joined over the bogie, company colour + cream band, pantograph if electric. */
export function tramScene(dir, electric, liv) {
  const body = liv && liv[0] === '#' ? liv : '#b91c1c';
  const { axis, s } = orient(normDir(dir));
  const items = [];
  const L = 0.36, W = 0.075, H = 11;
  softShadow(items, L + 0.02, W + 0.03);
  wheels(items, axis, L, W, 2.4, 0.05);
  vbox(items, axis, -L, -0.03, -W, W, 1.5, H, body, shade(body, 1.08));
  vbox(items, axis, 0.03, L, -W, W, 1.5, H, body, shade(body, 1.08));
  vbox(items, axis, -0.035, 0.035, -W * 0.8, W * 0.8, 1.5, H - 2.5, '#374151', '#4b5563');
  glassBox(items, axis, -L * 0.86, -0.07, -W - 0.004, W + 0.004, H * 0.5, H * 0.8);
  glassBox(items, axis, 0.07, L * 0.86, -W - 0.004, W + 0.004, H * 0.5, H * 0.8);
  sideStrip(items, axis, -L, L, W, H * 0.28, H * 0.34, '#f8fafc');
  glassBox(items, axis, s > 0 ? L - 0.01 : -L - 0.005, s > 0 ? L + 0.005 : -L + 0.01, -W * 0.75, W * 0.75, 2.5, H * 0.8);
  lamp(items, axis, s, L, -W * 0.7, -W * 0.3, 2, 3.5, '#fff3b0');
  lamp(items, axis, s, L, W * 0.3, W * 0.7, 2, 3.5, '#fff3b0');
  lamp(items, axis, -s, L, -W * 0.7, -W * 0.3, 2, 3.5, '#e5484d');
  lamp(items, axis, -s, L, W * 0.3, W * 0.7, 2, 3.5, '#e5484d');
  if (electric) {
    vbox(items, axis, -0.012, 0.012, -0.004, 0.004, H, H + 7, '#111827');
    vbox(items, axis, -0.05, 0.05, -W * 0.5, W * 0.5, H + 7, H + 8, '#111827');
  } else {
    vbox(items, axis, -0.08, 0.08, -W * 0.4, W * 0.4, H, H + 1.5, '#9ca3af', '#cbd5e1');
  }
  return { kind: 'tram', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

/** Truck cab + chassis (front) shared by every truck body. */
function truckFrame(items, axis, s, L, W, cabCol) {
  softShadow(items, L + 0.022, W + 0.032);
  wheels(items, axis, L, W, 2.7, 0.062);
  const cab0 = s > 0 ? L * 0.5 : -L, cab1 = s > 0 ? L : -L * 0.5;
  vbox(items, axis, -L, L, -W * 0.9, W * 0.9, 1.4, 3.6, '#27272a', '#333338');
  vbox(items, axis, cab0, cab1, -W, W, 3.2, 9.4, cabCol, shade(cabCol, 1.14));
  glassBox(items, axis, s > 0 ? L * 0.76 : -L * 0.94, s > 0 ? L * 0.94 : -L * 0.76, -W * 0.82, W * 0.82, 5.2, 8.2);
  sideStrip(items, axis, cab0, cab1, W, 3.2, 4.2, shade(cabCol, 0.78));
  vbox(items, axis, s > 0 ? L - 0.012 : -L - 0.004, s > 0 ? L + 0.004 : -L + 0.012, -W * 0.5, W * 0.5, 3.4, 4.8, '#374151', '#48586a');
  lamp(items, axis, s, L, -W * 0.72, -W * 0.38, 3.2, 5.2, '#fff3b0');
  lamp(items, axis, s, L, W * 0.38, W * 0.72, 3.2, 5.2, '#fff3b0');
  lamp(items, axis, -s, L, -W * 0.72, -W * 0.38, 3.2, 4.6, '#e5484d');
  lamp(items, axis, -s, L, W * 0.38, W * 0.72, 3.2, 4.6, '#e5484d');
}

/** Player truck: cab painted per vehicle, cargo body coloured by cargo type / fill. */
export function truckScene(dir, body, cargo, fill, cabCol) {
  const { axis, s } = orient(normDir(dir));
  const items = [];
  const L = 0.13, W = 0.045;
  truckFrame(items, axis, s, L, W, cabCol);
  const bed0 = s > 0 ? -L : L * 0.5, bed1 = s > 0 ? L * 0.5 : L;
  const bedA0 = s > 0 ? -L + 0.005 : L * 0.5 + 0.005, bedA1 = s > 0 ? L * 0.5 - 0.005 : L - 0.005;
  const cargoCol = cargoColor(cargo);
  if (body === 'tank') {
    vbox(items, axis, bedA0, bedA1, -W * 0.85, W * 0.85, 4, 8.5, '#e5e7eb', '#f8fafc');
    vbox(items, axis, bedA0 + 0.02, bedA1 - 0.02, -W * 0.85, W * 0.85, 8.5, 9.5, '#94a3b8', '#cbd5e1');
    if (fill > 0) vbox(items, axis, bedA0 + 0.02, bedA1 - 0.02, -W * 0.75, W * 0.75, 4.5, 5 + 3 * fill, cargoCol);
  } else if (body === 'bulk') {
    vbox(items, axis, bed0, bed1, -W, W, 3, 6.5, '#71717a', '#8a8a93');
    if (fill > 0) vbox(items, axis, bed0 + 0.02, bed1 - 0.02, -W + 0.01, W - 0.01, 6.5, 6.5 + 2 * fill, cargoCol);
  } else if (body === 'logs') {
    vbox(items, axis, bedA0, bedA1, -W, W, 3, 4, '#5b4636', '#6d5542');
    for (let i = 0; i < 4; i++) vbox(items, axis, bedA0 + 0.02, bedA1 - 0.02, -W + 0.01 + i * 0.012, -W + 0.02 + i * 0.012, 4, 8 + (i % 2), '#b08968', '#c9a47f');
    vbox(items, axis, bedA0, bedA0 + 0.01, -W - 0.005, W + 0.005, 3, 8, '#5b4636');
    vbox(items, axis, bedA1 - 0.01, bedA1, -W - 0.005, W + 0.005, 3, 8, '#5b4636');
  } else if (body === 'box') {
    vbox(items, axis, bedA0, bedA1, -W, W, 3, 12, '#f1f5f9', '#ffffff');
    sideStrip(items, axis, bedA0, bedA1, W, 6, 8, cargoCol);
  } else if (body === 'flat') {
    vbox(items, axis, bedA0, bedA1, -W, W, 3, 4, '#3f3f46', '#52525b');
    if (fill > 0) vbox(items, axis, bedA0 + 0.01, bedA1 - 0.01, -W * 0.7, W * 0.7, 4, 5 + 3 * fill, cargoCol, '#cbd5e1');
  } else if (body === 'cattle') {
    vbox(items, axis, bedA0, bedA1, -W, W, 3, 10, '#d6d3d1', '#a8a29e');
    for (let i = 0; i < 5; i++) {
      const a = bedA0 + 0.02 + i * (bedA1 - bedA0 - 0.04) / 5;
      vbox(items, axis, a, a + 0.008, -W - 0.004, W + 0.004, 3, 10, '#78716c');
    }
  } else {
    vbox(items, axis, bedA0, bedA1, -W, W, 3, 6, '#6b7280', '#3f3f46');
    if (fill > 0) vbox(items, axis, bed0 + 0.02, bed1 - 0.02, -W + 0.02, W - 0.02, 6, 6 + 3 * fill, cargoCol);
  }
  return { kind: 'truck', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

/**
 * Stable small int from a string and a number (same hash as sprites/vehicles.js).
 * @param {string} str @param {number} n
 */
function hash2(str, n) {
  let h = n | 0;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
  h ^= h >>> 15;
  return ((Math.imul(h, 0x2c1b3c6d) ^ (h >>> 9)) >>> 0);
}

/**
 * Scene for one player road-vehicle segment (bus / trolley / tram / truck), or null for the parts
 * that stay classic (locomotives, wagons, ships).
 * @param {'loco'|'wagon'|'bus'|'truck'} part
 * @param {number} dir travel direction bit
 * @param {string} cargo
 * @param {number} fill 0..1 (quantised to quarters)
 * @param {any} [info] owning vehicle (modelId, id, livery, roadType, ownerId)
 * @param {string} [gc] group livery colour '#rrggbb'
 * @returns {object|null}
 */
export function vehicleScene(part, dir, cargo, fill, info, gc) {
  if (part !== 'bus' && part !== 'truck') return null;
  const mid = info && info.modelId ? info.modelId : '';
  const hv = hash2(mid || part, info && info.id !== undefined ? info.id : 0);
  const liv = info && info.colour && info.ownerId == null ? info.colour
    : info && info.livery && info.livery[0] === '#' ? info.livery
      : gc || (info && info.ownerId == null ? playerVehicleColour() || undefined : undefined);
  if (part === 'bus') {
    if (info && info.roadType === 'tram') return tramScene(dir, mid === 'tram_electric' || mid === 'tram_artic', liv);
    if (info && info.livery === 'trolley') return trolleyScene(dir, hv % 4);
    return busScene(dir, BUS_VARIANT[mid] !== undefined ? BUS_VARIANT[mid] : 0, hv % 4, liv);
  }
  const body = TRUCK_BODY[mid] || (cargo === 'WOOD' ? 'logs' : cargo === 'LVST' ? 'cattle' : cargo === 'OIL' ? 'tank' : 'bulk');
  const q = Math.round(Math.max(0, Math.min(1, fill || 0)) * 4) / 4;
  return truckScene(dir, body, cargo, q, CAB_COLORS[hv % CAB_COLORS.length]);
}

// ---------------------------------------------------------------------------------------------
// Style switch, sprite caches and the synchronous Path2D backend
// ---------------------------------------------------------------------------------------------

/** Persisted style: 'vector' by default, 'classic' only when the user opted out. */
let style = 'vector';
try { if (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'classic') style = 'classic'; } catch { /* private mode */ }

/** Whether the synchronous Path2D backend is available (browser). */
export function vehicleSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/** @returns {'vector'|'classic'} */
export function vehicleStyle() { return style; }

/**
 * Switch the road-vehicle art style. Sprite caches are cleared so the next frame repaints.
 * @param {'vector'|'classic'} s
 */
export function setVehicleStyle(s) {
  style = s === 'classic' ? 'classic' : 'vector';
  try { localStorage.setItem(KEY, style); } catch { /* private mode */ }
  carSprites.clear();
  vehSprites.clear();
}

/** Sprite caches, keyed by type/colour/direction/livery and source scale. */
const carSprites = new Map();
const vehSprites = new Map();

/** Draw a scene onto a sprite context (origin = tile centre). Returns false without Path2D. */
export function drawVehicleScene(ctx, scene) {
  if (!vehicleSvgReady()) return false;
  const paths = new Map();
  for (const it of scene.items) {
    let p = paths.get(it.d);
    if (!p) { p = new Path2D(it.d); paths.set(it.d, p); }
    if (it.fill) { ctx.fillStyle = it.fill; ctx.fill(p); }
    if (it.stroke) { ctx.strokeStyle = it.stroke; ctx.lineWidth = it.w || 1; ctx.stroke(p); }
  }
  return true;
}

/** Source resolution follows the camera (2x normally, 4x past 2.2 device px per world px). */
function spriteScale() { return spritePixelScale() > 2.2 ? 4 : 2; }

/**
 * Cached vector sprite for a town car, or null when the caller must use the classic sprite
 * (classic style, no Path2D/document, or unknown type/colour).
 * @param {number} type index into CAR_TYPES
 * @param {number} color index into CAR_PALETTE
 * @param {number} dir direction bit
 * @returns {import('../sprites/canvas.js').Sprite|null}
 */
export function vectorCarSprite(type, color, dir) {
  if (style !== 'vector' || !vehicleSvgReady()) return null;
  const t = ((type | 0) % CAR_TYPES.length + CAR_TYPES.length) % CAR_TYPES.length;
  const c = ((color | 0) % CAR_PALETTE.length + CAR_PALETTE.length) % CAR_PALETTE.length;
  const dd = normDir(dir);
  const scale = spriteScale();
  const key = `c:${t}:${c}:${dd}:${scale}`;
  let sp = carSprites.get(key);
  if (!sp) {
    const scene = carScene(t, c, dd);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawVehicleScene(ctx, scene), scale);
    carSprites.set(key, sp);
  }
  return sp;
}

/**
 * Cached vector sprite for a player road-vehicle segment (bus / trolley / tram / truck), or null
 * when the caller must use the classic sprite (classic style, no Path2D/document, or rail/ship
 * parts that stay classic).
 * @param {'loco'|'wagon'|'bus'|'truck'} part
 * @param {number} dir
 * @param {string} cargo
 * @param {number} fill
 * @param {any} [info]
 * @param {string} [gc]
 * @returns {import('../sprites/canvas.js').Sprite|null}
 */
export function vectorVehicleSprite(part, dir, cargo, fill, info, gc) {
  if (style !== 'vector' || !vehicleSvgReady()) return null;
  if (part !== 'bus' && part !== 'truck') return null;
  const q = Math.round(Math.max(0, Math.min(1, fill || 0)) * 4) / 4;
  const dd = normDir(dir);
  const mid = info && info.modelId ? info.modelId : '';
  const mode = info && info.roadType === 'tram' ? 'tram' : info && info.livery === 'trolley' ? 'trolley' : 'bus';
  const key = `v:${part}:${dd}:${cargo}:${q}:${mid}:${mode}:${info && info.id !== undefined ? info.id : ''}:${gc || ''}:${info && info.colour ? info.colour : ''}:${style === 'vector' ? spriteScale() : 0}`;
  let sp = vehSprites.get(key);
  if (!sp) {
    const scene = vehicleScene(part, dd, cargo, q, info, gc);
    if (!scene) return null;
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawVehicleScene(ctx, scene), spriteScale());
    vehSprites.set(key, sp);
  }
  return sp;
}

/** Clear both sprite caches (tests / palette change). */
export function clearVehicleSprites() { carSprites.clear(); vehSprites.clear(); }

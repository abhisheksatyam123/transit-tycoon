/**
 * SVG-authored road-vehicle art (render-only). Town cars, player buses / trolleybuses / trams and
 * player trucks are described as small SVG scenes in sprite space (origin = tile centre, y up =
 * negative) and rasterised synchronously with `new Path2D(d)` into a sprite canvas
 * (`sprites/canvas.js` makeSprite) — the same approach as svg/roadSvg.js, svg/buildingSvg.js and
 * svg/treeSvg.js: no <img> decoding, no per-frame path building.
 *
 * Rail geometry follows the classic sprites; road vehicles (cars, buses, trams, trucks) use their own
 * low/long proportions (ROAD_CARS and the road* builders: convex solids with back-face culling and
 * normal shading, decals only on the camera-facing side). Same 4 travel directions (dir bits N=1,
 * E=2, S=4, W=8), the same sprite sizes/anchors (40x40 @ 20,28 for town cars; 56x56 @ 28,36.96 for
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
 * is coloured by cargo type / fill. Rail vehicles: locomotives per engine family (small/big steam,
 * diesel, electric, HST power car), wagons per cargo (coach, mail, tank, flat, cattle, van, hopper with
 * fill-dependent load) and metro cars with the line-colour stripe — same geometry as
 * sprites/trains.js. Ships live in svg/shipSvg.js (same style switch); aircraft stay classic.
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
import { HALF_W, HALF_H } from '../../iso.js';
import { makeSprite, spritePixelScale } from '../../sprites/canvas.js';
import { shade, playerVehicleColour } from '../../palette.js';
import { SPEC, CAR_TYPES, CAR_PALETTE } from '../../sprites/cars.js';
import { orient } from '../../sprites/iso3d.js';
import { cargoColor } from '../../sprites/cargoColors.js';
import { MODEL_BY_ID } from '../../../config/vehicles.js';
import { HEADING_STEPS, resolveHeadingAngle, angleToBin, binToAngle, isoRotPt, rotBox, rotPoly, rotShadow, rotEndPatch, rotSidePatch } from '../isoAngle.js';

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

/** SVG coordinate rounding (0.1 px is plenty at 2x/4x source resolution). */
const f1 = (n) => Math.round(n * 10) / 10;

/** Even cubic-bezier arc constant for an ellipse quarter. */
const K = 0.5522847498;

/**
 * Path data for an axis-aligned ellipse.
 * @param {number} cx @param {number} cy @param {number} rx @param {number} ry
 */
export function ellipseD(cx, cy, rx, ry) {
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
export function projD(pts) {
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
export function face(items, pts, fill, stroke = INK, w = 0.55) {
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
export function vbox(items, axis, a0, a1, b0, b1, z0, z1, color, top, edge) {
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
// Road-vehicle geometry (road* helpers). Vehicle-local coordinates: f = along the travel axis in
// tile units (+ = front), b = across in tile units (+ = the camera-facing side), z = height in
// screen px. Every part is a convex solid whose back faces are culled against the iso view ray
// and whose faces are shaded from their normal, so parts never paint their hidden faces (the old
// box-per-detail approach drew the tops/backs of side strips and window bands over the body).
// Parts are drawn far-to-near by the callers.
// ---------------------------------------------------------------------------------------------

/** Screen px covered by one tile step along u or v (sizes round parts in tile units). */
const ROAD_PX = Math.hypot(HALF_W, HALF_H);
/** Tile -> height-px scale used for face-shading normals only. */
const ROAD_NS = 29;
/** View ray towards the camera in (u, v, z px): moving along it keeps the screen point. */
const ROAD_VIEW_Z = 2 * HALF_H;
const ROAD_TYRE = '#1b2027';
const ROAD_HUB = '#9aa4b1';
const ROAD_HEAD = '#fff6c7';
const ROAD_TAIL = '#e5484d';

/** Road drawing context for a direction bit: items, travel axis, travel sign. */
function roadCtx(items, dir) {
  const { axis, s } = orient(normDir(dir));
  return { items, axis, s, vis: s > 0 ? 1 : -1 };
}

/** Vehicle-local [f, b, z] -> tile-space [u, v, z]. */
function roadW(R, p) {
  const a = R.s * p[0];
  return R.axis === 'u' ? [a, p[1], p[2]] : [p[1], a, p[2]];
}

/** Flat face from local points (no culling/shading) — decals on body faces. */
function roadFace(R, pts, fill, stroke, w) {
  const flat = [];
  for (const p of pts) flat.push(...roadW(R, p));
  face(R.items, flat, fill, stroke === undefined ? shade(fill, 0.62) : stroke, w || 0.35);
}

/** Light factor for an outward normal in (u, v, z px) covector units. */
function roadLight(nx, ny, nz) {
  const x = nx / ROAD_NS, y = ny / ROAD_NS;
  const m = Math.hypot(x, y, nz) || 1;
  const X = x / m, Y = y / m, Z = nz / m;
  return 1.12 * Math.max(0, Z) ** 2 + 0.84 * Math.max(0, Y) ** 2 + 0.68 * Math.max(0, X) ** 2
    + 0.97 * (Math.min(0, X) ** 2 + Math.min(0, Y) ** 2) + 0.5 * Math.min(0, Z) ** 2;
}

/**
 * Convex solid: faces [{p: [[f,b,z],...], c: colour}], back faces culled, front faces shaded.
 * @param {object} R road context @param {object[]} faces @param {{edge?:string,w?:number,flat?:boolean}} [o]
 */
function roadSolid(R, faces, o = {}) {
  const ws = faces.map((fc) => fc.p.map((p) => roadW(R, p)));
  let cx = 0, cy = 0, cz = 0, n = 0;
  for (const w of ws) for (const q of w) { cx += q[0]; cy += q[1]; cz += q[2]; n++; }
  cx /= n; cy /= n; cz /= n;
  ws.forEach((w, i) => {
    let nx = 0, ny = 0, nz = 0, mx = 0, my = 0, mz = 0;
    for (let j = 0; j < w.length; j++) {
      const a = w[j], b = w[(j + 1) % w.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
      mx += a[0]; my += a[1]; mz += a[2];
    }
    mx /= w.length; my /= w.length; mz /= w.length;
    if (nx * (mx - cx) + ny * (my - cy) + nz * (mz - cz) < 0) { nx = -nx; ny = -ny; nz = -nz; }
    if (nx + ny + nz * ROAD_VIEW_Z <= 1e-7) return;
    const c = faces[i].c;
    const fill = o.flat ? c : shade(c, roadLight(nx, ny, nz));
    face(R.items, w.flat(), fill, o.edge || shade(c, 0.58), o.w || 0.4);
  });
}

/**
 * Tapered box: bottom rectangle f0..f1 x ±w0 at z0, top rectangle g0..g1 x ±w1 at z1.
 * o: {top, front, rear, side} colour overrides, plus roadSolid options.
 */
function roadPrism(R, f0, f1, w0, z0, g0, g1, w1, z1, col, o = {}) {
  const B = [[f0, -w0, z0], [f1, -w0, z0], [f1, w0, z0], [f0, w0, z0]];
  const T = [[g0, -w1, z1], [g1, -w1, z1], [g1, w1, z1], [g0, w1, z1]];
  roadSolid(R, [
    { p: [B[0], B[3], T[3], T[0]], c: o.rear || col },
    { p: [B[1], B[2], T[2], T[1]], c: o.front || col },
    { p: [B[0], B[1], T[1], T[0]], c: o.side || col },
    { p: [B[3], B[2], T[2], T[3]], c: o.side || col },
    { p: T, c: o.top || col },
  ], o);
}

/** Straight box (vertical sides). */
function roadBox(R, f0, f1, w, z0, z1, col, o) {
  roadPrism(R, f0, f1, w, z0, f0, f1, w, z1, col, o);
}

/** Box with a softly rounded top: vertical body plus a thin inset roof cap. */
function roadRoundBox(R, f0, f1, w, z0, z1, col, o = {}) {
  const r = o.round || 0.5;
  roadBox(R, f0, f1, w, z0, z1 - r, col, o);
  const ins = o.inset || 0.006;
  roadPrism(R, f0, f1, w, z1 - r, f0 + ins, f1 - ins, w - ins * 0.8, z1, o.top || col, { ...o, top: o.top || col });
}

/** Cylinder along f (octagonal), radius rb across (tile) and rz up (px) around height zc. */
function roadTube(R, f0, f1, rb, zc, rz, col, o = {}) {
  const n = o.n || 8, ring = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n * Math.PI * 2;
    ring.push([Math.cos(t) * rb + (o.b || 0), zc + Math.sin(t) * rz]);
  }
  const faces = [];
  for (let i = 0; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n];
    faces.push({ p: [[f0, p[0], p[1]], [f1, p[0], p[1]], [f1, q[0], q[1]], [f0, q[0], q[1]]], c: col });
  }
  faces.push({ p: ring.map(([b, z]) => [f0, b, z]), c: o.cap || col });
  faces.push({ p: ring.map(([b, z]) => [f1, b, z]), c: o.cap || col });
  roadSolid(R, faces, o);
}

/** Decal quad on a vertical side plane b (f0..f1, z0..z1). */
function roadSide(R, f0, f1, b, z0, z1, fill, stroke) {
  roadFace(R, [[f0, b, z0], [f1, b, z0], [f1, b, z1], [f0, b, z1]], fill, stroke);
}

/** Decal quad on an end plane f (b0..b1, z0..z1). */
function roadEnd(R, f, b0, b1, z0, z1, fill, stroke) {
  roadFace(R, [[f, b0, z0], [f, b1, z0], [f, b1, z1], [f, b0, z1]], fill, stroke);
}

/** Decal quad on a horizontal plane z. */
function roadTop(R, f0, f1, b0, b1, z, fill, stroke) {
  roadFace(R, [[f0, b0, z], [f1, b0, z], [f1, b1, z], [f0, b1, z]], fill, stroke);
}

/** Thin bar between two local points (a pole/arm), drawn as a ribbon `t` px thick. */
function roadBar(R, p0, p1, t, fill) {
  roadFace(R, [p0, p1, [p1[0], p1[1], p1[2] + t], [p0[0], p0[1], p0[2] + t]], fill, shade(fill, 0.6), 0.3);
}

/** Wheel disc in the side plane b, centre f, radius r px (sitting on the ground). */
function roadWheel(R, f, b, r, hub = true) {
  const k = r / ROAD_PX, pts = [], hp = [];
  for (let i = 0; i < 10; i++) {
    const t = i / 10 * Math.PI * 2;
    pts.push([f + Math.cos(t) * k, b, r + Math.sin(t) * r]);
    hp.push([f + Math.cos(t) * k * 0.45, b + 0.0005, r + Math.sin(t) * r * 0.45]);
  }
  roadFace(R, pts, ROAD_TYRE, '#0b0e12', 0.35);
  if (hub) roadFace(R, hp, ROAD_HUB, '#5b6470', 0.25);
}

/** Wheel arch shadow (upper half disc) behind a near wheel. */
function roadArch(R, f, b, r, col) {
  const k = r / ROAD_PX, pts = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6 * Math.PI;
    pts.push([f + Math.cos(t) * k, b, r * 0.85 + Math.sin(t) * r]);
  }
  roadFace(R, pts, col, null);
}

/** Far-side then near-side wheel sets. `which`: 'far' | 'near'. */
function roadWheels(R, fs, W, r, which, archCol) {
  for (const f of fs) {
    if (which === 'far') roadWheel(R, f, -W + 0.004, r, false);
    else {
      if (archCol) roadArch(R, f, W + 0.0008, r * 1.22, archCol);
      roadWheel(R, f, W + 0.0016, r);
    }
  }
}

/**
 * Head/tail lamps on the camera-facing end plus small corner markers on the near side so the
 * travel direction reads from every view.
 */
function roadLamps(R, L, W, z0, z1, opt = {}) {
  // opt.f1 / opt.f0: front / rear end positions (default ±L); opt.front / opt.rear === false: that end
  // is an articulation joint (no lamps)
  const fEnd = opt.f1 != null ? opt.f1 : L, rEnd = opt.f0 != null ? opt.f0 : -L;
  const front = opt.front !== false, rear = opt.rear !== false;
  const col = R.vis > 0 ? (opt.head || ROAD_HEAD) : (opt.tail || ROAD_TAIL);
  const i0 = opt.in != null ? opt.in : 0.42, i1 = opt.out != null ? opt.out : 0.86;
  if (R.vis > 0 ? front : rear) {
    const fv = R.vis > 0 ? fEnd + 0.0008 : rEnd - 0.0008;
    roadEnd(R, fv, W * i0, W * i1, z0, z1, col, shade(col, 0.55));
    roadEnd(R, fv, -W * i1, -W * i0, z0, z1, col, shade(col, 0.55));
  }
  const m = opt.marker != null ? opt.marker : 0.012;
  if (front) roadSide(R, fEnd - m, fEnd, W + 0.0012, z0, z1, opt.head || ROAD_HEAD, null);
  if (rear) roadSide(R, rEnd, rEnd + m, W + 0.0012, z0, z1, opt.tail || ROAD_TAIL, null);
}

/** Sort parts far-to-near along the travel axis: parts = [[fCentre, drawFn], ...]. */
function roadOrder(R, parts) {
  parts.sort((p, q) => R.s * p[0] - R.s * q[0]);
  for (const p of parts) p[1]();
}

/** Point on a quad side face given its 4 corners (rear-bottom, front-bottom, front-top, rear-top). */
function roadLerpQuad(Q, u, v) {
  const lerp = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
  return lerp(lerp(Q[0], Q[1], u), lerp(Q[3], Q[2], u), v);
}

// ---------------------------------------------------------------------------------------------
// Town cars (20 body types). Vector proportions (ROAD_CARS) are lower, wider and a little longer
// than the classic SPEC boxes (whose cabin tops of 8-11 px on a 2.6 px wide body read as chairs).
// ---------------------------------------------------------------------------------------------

/**
 * Vector car geometry: L/W half length/width (tile), h body top, ch roof (px), cab = greenhouse
 * span as fractions of L (rear, front), rf/rr windscreen/back-light rake (tile), wr wheel radius.
 */
const ROAD_CARS = {
  hatch: { L: 0.058, W: 0.026, h: 1.9, cab: [-0.86, 0.26], ch: 3.4, rf: 0.022, rr: 0.006, wr: 0.75 },
  sedan: { L: 0.072, W: 0.027, h: 1.8, cab: [-0.52, 0.28], ch: 3.3, rf: 0.022, rr: 0.017, wr: 0.75 },
  lada: { L: 0.068, W: 0.027, h: 2.0, cab: [-0.5, 0.3], ch: 3.5, rf: 0.013, rr: 0.01, wr: 0.75, boxy: true },
  suv: { L: 0.069, W: 0.029, h: 2.3, cab: [-0.88, 0.34], ch: 4.0, rf: 0.02, rr: 0.005, wr: 0.9 },
  taxi: { L: 0.072, W: 0.027, h: 1.8, cab: [-0.52, 0.28], ch: 3.3, rf: 0.022, rr: 0.017, wr: 0.75 },
  van: { L: 0.075, W: 0.029, h: 1.8, ch: 4.1, wr: 0.85 },
  truck: { L: 0.092, W: 0.03, h: 1.7, ch: 4.2, wr: 0.9 },
  minibus: { L: 0.082, W: 0.029, h: 1.8, ch: 4.4, wr: 0.85 },
  police: { L: 0.072, W: 0.027, h: 1.8, cab: [-0.52, 0.28], ch: 3.3, rf: 0.022, rr: 0.017, wr: 0.75 },
  ambulance: { L: 0.08, W: 0.029, h: 1.8, ch: 4.5, wr: 0.85 },
  coupe: { L: 0.07, W: 0.027, h: 1.7, cab: [-0.46, 0.16], ch: 3.0, rf: 0.026, rr: 0.025, wr: 0.75 },
  pickup: { L: 0.076, W: 0.029, h: 2.1, cab: [-0.1, 0.42], ch: 3.8, rf: 0.017, rr: 0.003, wr: 0.9 },
  electric_ev: { L: 0.07, W: 0.027, h: 1.8, cab: [-0.66, 0.42], ch: 3.2, rf: 0.03, rr: 0.022, wr: 0.75 },
  microcar: { L: 0.044, W: 0.024, h: 1.8, cab: [-0.9, 0.46], ch: 3.4, rf: 0.017, rr: 0.005, wr: 0.65 },
  limo: { L: 0.102, W: 0.028, h: 1.8, cab: [-0.62, 0.38], ch: 3.3, rf: 0.022, rr: 0.018, wr: 0.75 },
  suv_luxury: { L: 0.075, W: 0.03, h: 2.4, cab: [-0.86, 0.32], ch: 4.2, rf: 0.022, rr: 0.008, wr: 0.9 },
  fire_truck: { L: 0.098, W: 0.031, h: 1.7, ch: 4.6, wr: 0.9 },
  box_truck: { L: 0.094, W: 0.031, h: 1.7, ch: 4.3, wr: 0.9 },
  tanker_truck: { L: 0.096, W: 0.031, h: 1.7, ch: 4.3, wr: 0.9 },
  city_shuttle: { L: 0.084, W: 0.029, h: 1.8, ch: 4.4, wr: 0.8 },
};

/** Saloon-type car: lower body, glass greenhouse, roof, pillars, wheels, lamps. */
function roadSaloon(R, sp, col, name) {
  const { L, W, h, ch, rf, rr, wr } = sp;
  const trim = shade(col, 0.5);
  const wf = [-L * 0.64, L * 0.62];
  softShadow(R.items, L + 0.016, W + 0.03);
  roadWheels(R, wf, W, wr, 'far');
  // lower body: vertical flanks, bonnet/boot edges rounded in
  const nose = sp.boxy ? 0.006 : 0.012, tail = sp.boxy ? 0.004 : 0.008;
  roadPrism(R, -L, L, W, 0.8, -L + tail, L - nose, W, h, col);
  // side rubbing strip
  roadSide(R, -L + 0.01, L - 0.012, W + 0.0008, 1.55, 1.95, shade(col, 0.62), null);
  // greenhouse: glass sides/ends, painted roof
  const c0 = sp.cab[0] * L, c1 = sp.cab[1] * L;
  const gw0 = W * 0.9, gw1 = W * 0.7;
  roadPrism(R, c0, c1, gw0, h, c0 + rr, c1 - rf, gw1, ch, GLASS, { top: col, edge: shade(col, 0.55), w: 0.45 });
  // near-side pillars and a glass reflection streak
  const Q = [[c0, gw0, h], [c1, gw0, h], [c1 - rf, gw1, ch], [c0 + rr, gw1, ch]];
  const pill = (u0, u1) => roadFace(R, [roadLerpQuad(Q, u0, 0), roadLerpQuad(Q, u1, 0), roadLerpQuad(Q, u1, 1), roadLerpQuad(Q, u0, 1)], shade(col, 0.8), null);
  if (name === 'limo') { pill(0.3, 0.35); pill(0.62, 0.67); } else if (name !== 'coupe' && name !== 'microcar') pill(0.5, 0.56);
  roadFace(R, [roadLerpQuad(Q, 0.16, 0.1), roadLerpQuad(Q, 0.25, 0.1), roadLerpQuad(Q, 0.31, 0.88), roadLerpQuad(Q, 0.22, 0.88)], GLASS_TOP, null);
  roadWheels(R, wf, W, wr, 'near', trim);
  roadLamps(R, L, W, 1.9, 2.6);
  // grille on the visible front
  if (R.vis > 0) roadEnd(R, L + 0.0008, -W * 0.36, W * 0.36, 1.2, 2.0, '#2b3440', null);
  else roadEnd(R, -L - 0.0008, -W * 0.4, W * 0.4, 1.0, 1.5, '#2b3440', null);
}

/** One-box van/minibus/ambulance/shuttle: short bonnet, tall body with raked windscreen. */
function roadVan(R, sp, col, name) {
  const { L, W, h, ch, wr } = sp;
  const wf = [-L * 0.62, L * 0.6];
  const bonnet = name === 'city_shuttle' ? 0.004 : 0.026;
  const fTop = L - bonnet - 0.032, fBot = L - bonnet;
  softShadow(R.items, L + 0.016, W + 0.03);
  roadWheels(R, wf, W, wr, 'far');
  roadPrism(R, -L, L, W, 0.8, -L + 0.004, L - 0.008, W, h, col);
  // upper body (vertical sides), sloping windscreen, rounded roof
  roadPrism(R, -L, fBot, W, h, -L, fTop, W, ch - 0.5, col, { front: GLASS, edge: shade(col, 0.55) });
  roadPrism(R, -L, fTop, W, ch - 0.5, -L + 0.006, fTop - 0.008, W - 0.006, ch, col);
  const at = (z) => fBot + (fTop - fBot) * (z - h) / (ch - 0.5 - h);
  const zw0 = h + 0.7, zw1 = ch - 1.0;
  // cab side window
  roadFace(R, [[L * 0.34, W + 0.0008, zw0], [at(zw0) - 0.006, W + 0.0008, zw0], [at(zw1) - 0.004, W + 0.0008, zw1], [L * 0.34, W + 0.0008, zw1]], GLASS, shade(col, 0.55));
  if (name === 'minibus' || name === 'city_shuttle') {
    const n = name === 'minibus' ? 4 : 3, a0 = -L + 0.014, a1 = L * 0.28, step = (a1 - a0) / n;
    for (let i = 0; i < n; i++) roadSide(R, a0 + i * step + 0.003, a0 + (i + 1) * step - 0.003, W + 0.0008, zw0, zw1, GLASS, shade(col, 0.55));
  } else if (name === 'ambulance') {
    roadSide(R, -L + 0.012, L * 0.25, W + 0.0008, zw0 + 0.4, zw1, GLASS, shade(col, 0.55));
  } else {
    roadSide(R, -L + 0.012, -L * 0.62, W + 0.0008, zw0, zw1, GLASS, shade(col, 0.55));
  }
  if (name === 'ambulance') {
    roadSide(R, -L, at(2.4), W + 0.0012, 1.9, 2.8, '#dc2626', null);
    roadSide(R, -L * 0.5, -L * 0.3, W + 0.0014, 3.9, 5.5, '#dc2626', null);
    roadSide(R, -L * 0.45 - 0.004, -L * 0.35 + 0.004, W + 0.0016, 4.4, 5.0, '#f8fafc', null);
    // light bar
    roadBox(R, L * 0.18, L * 0.32, W * 0.7, ch, ch + 0.9, '#ef4444');
    roadBox(R, -L * 0.98, -L * 0.88, W * 0.6, ch, ch + 0.7, '#3b82f6');
  }
  if (name === 'city_shuttle') {
    roadSide(R, -L, L, W + 0.0012, 1.4, 2.3, '#0d9488', null);
    roadBox(R, -L * 0.5, L * 0.2, W * 0.62, ch, ch + 1.0, '#e2e8f0', { top: '#f1f5f9' });
  }
  if (name === 'van') roadSide(R, -L * 0.2, -L * 0.17, W + 0.0008, h + 0.2, ch - 0.8, shade(col, 0.62), null);
  roadWheels(R, wf, W, wr, 'near', shade(col, 0.5));
  roadLamps(R, L, W, 1.8, 2.6);
  if (R.vis > 0) roadEnd(R, L + 0.0008, -W * 0.36, W * 0.36, 1.1, 2.0, '#2b3440', null);
}

/**
 * Truck cab (cab-over, front of the vehicle, from f0 to L) with chassis, wheels and lamps; the
 * cargo body callback is drawn in the right painter order around the cab.
 */
function roadTruck(R, L, W, f0, ch, cabCol, wr, body, wheelsAt, o = {}) {
  const wf = wheelsAt || [-L * 0.68, -L * 0.36, L * 0.66];
  const fTop = L - 0.016;
  const rear = o.rear != null ? o.rear : -L + 0.004;
  roadShadow(R, rear - 0.004, L, W);
  roadWheels(R, wf, W, wr, 'far');
  roadBox(R, rear, L - 0.004, W * 0.82, 1.1, 2.1, '#2a2f36');
  const cab = () => {
    roadPrism(R, f0, L, W, 1.3, f0, fTop, W, ch - 0.6, cabCol, { edge: shade(cabCol, 0.5) });
    roadPrism(R, f0, fTop, W, ch - 0.6, f0 + 0.005, fTop - 0.006, W - 0.006, ch, cabCol, { edge: shade(cabCol, 0.5) });
    const at = (z) => L + (fTop - L) * (z - 1.3) / (ch - 0.6 - 1.3);
    const zw0 = ch * 0.5, zw1 = ch - 1.1;
    roadFace(R, [[f0 + (L - f0) * 0.3, W + 0.0008, zw0], [at(zw0) - 0.006, W + 0.0008, zw0], [at(zw1) - 0.004, W + 0.0008, zw1], [f0 + (L - f0) * 0.3, W + 0.0008, zw1]], GLASS, shade(cabCol, 0.5));
    if (R.vis > 0) {
      roadFace(R, [[at(zw0) + 0.0008, -W * 0.86, zw0], [at(zw0) + 0.0008, W * 0.86, zw0], [at(zw1) + 0.0008, W * 0.86, zw1], [at(zw1) + 0.0008, -W * 0.86, zw1]], GLASS, shade(cabCol, 0.5));
      roadEnd(R, L + 0.0008, -W * 0.5, W * 0.5, 1.5, 2.6, '#2b3440', null);
      roadEnd(R, L + 0.0008, -W * 0.92, W * 0.92, 1.1, 1.5, '#3a434f', null);
    }
    roadSide(R, f0 + 0.004, L - 0.002, W + 0.0012, 1.3, 1.9, shade(cabCol, 0.66), null);
  };
  roadOrder(R, [[(f0 + L) / 2, cab], [(f0 + rear) / 2, body]]);
  roadWheels(R, wf, W, wr, 'near', null);
  roadLamps(R, L, W, 1.9, 2.6, { marker: 0.008, f0: rear, rear: o.rearLamps !== false });
}

/**
 * Draw one town car body into an item list.
 * @param {object[]} items @param {string} name body type @param {string} col body colour @param {number} dir
 */
function roadCarItems(items, name, col, dir) {
  const R = roadCtx(items, dir);
  const sp = ROAD_CARS[name] || ROAD_CARS.sedan;
  const { L, W } = sp;
  if (sp.cab) {
    if (name === 'pickup') {
      roadSaloon(R, sp, col, name);
      // open bed: dark liner sunk into the deck, tailgate rim
      const b0 = -L + 0.008, b1 = sp.cab[0] * L - 0.006;
      roadTop(R, b0, b1, -W + 0.006, W - 0.006, sp.h + 0.01, '#1f2933', shade(col, 0.5));
      roadTop(R, b0 + 0.006, b1 - 0.004, -W + 0.012, W - 0.012, sp.h + 0.02, '#2f3a46', null);
      return;
    }
    roadSaloon(R, sp, col, name);
    if (name === 'taxi') {
      roadSide(R, -L * 0.5, L * 0.3, W + 0.0012, 2.0, 2.5, '#111827', null);
      roadSide(R, -L * 0.5, L * 0.3, W + 0.0012, 2.0, 2.25, '#f8fafc', null);
      roadBox(R, -0.016, 0.016, W * 0.4, sp.ch, sp.ch + 1.2, '#facc15', { edge: '#8a6d05' });
    } else if (name === 'police') {
      roadSide(R, -L * 0.62, L * 0.4, W + 0.0012, 1.4, 2.6, '#1d4ed8', null);
      roadBox(R, -0.02, 0.0, W * 0.62, sp.ch, sp.ch + 0.9, '#2563eb', { edge: '#1e3a8a' });
      roadBox(R, 0.0, 0.02, W * 0.62, sp.ch, sp.ch + 0.9, '#ef4444', { edge: '#7f1d1d' });
    } else if (name === 'electric_ev') {
      roadSide(R, -L + 0.008, L - 0.01, W + 0.0012, 1.0, 1.4, '#06b6d4', null);
      if (R.vis > 0) roadEnd(R, L + 0.0012, -W * 0.8, W * 0.8, 2.3, 2.6, '#67e8f9', null);
    } else if (name === 'microcar') {
      roadSide(R, -L + 0.006, L - 0.006, W + 0.0012, 1.4, 1.8, '#e2e8f0', null);
    } else if (name === 'limo') {
      roadSide(R, -L + 0.008, L - 0.008, W + 0.0012, sp.h - 0.4, sp.h - 0.2, '#cbd5e1', null);
    } else if (name === 'suv_luxury' || name === 'suv') {
      const c0 = sp.cab[0] * L + sp.rr + 0.006, c1 = sp.cab[1] * L - sp.rf - 0.004;
      roadBox(R, c0, c1, W * 0.66, sp.ch, sp.ch + 0.5, name === 'suv' ? '#3b4450' : '#cbd5e1', { top: name === 'suv' ? '#4b5563' : '#e2e8f0' });
    } else if (name === 'coupe') {
      // rear spoiler
      roadBox(R, -L + 0.002, -L + 0.012, W * 0.9, sp.h + 0.5, sp.h + 0.9, '#111827');
    }
    return;
  }
  if (name === 'van' || name === 'minibus' || name === 'ambulance' || name === 'city_shuttle') {
    roadVan(R, sp, col, name);
    return;
  }
  // trucks
  const f0 = L * 0.42;
  const bodyF0 = -L + 0.004, bodyF1 = f0 - 0.006;
  let body;
  if (name === 'truck' || name === 'box_truck') {
    const boxCol = name === 'truck' ? '#e7e5e4' : '#f1f5f9';
    body = () => {
      roadRoundBox(R, bodyF0, bodyF1, W * 1.02, 2.2, 8.2, boxCol, { round: 0.4, inset: 0.004 });
      roadSide(R, bodyF0 + 0.008, bodyF1 - 0.008, W * 1.02 + 0.001, 4.2, 6.0, name === 'truck' ? '#64748b' : '#3b82f6', null);
      if (R.vis < 0) roadEnd(R, -L - 0.001 + 0.004, -0.0015, 0.0015, 2.4, 7.8, '#9ca3af', null);
    };
  } else if (name === 'tanker_truck') {
    body = () => {
      roadBox(R, bodyF0, bodyF1, W * 0.8, 1.6, 2.6, '#334155');
      roadTube(R, bodyF0 + 0.004, bodyF1 - 0.004, W * 0.98, 5.0, 2.8, col === CAR_PALETTE[0] || col === CAR_PALETTE[2] ? '#d8dee6' : col, { n: 10 });
      roadBox(R, (bodyF0 + bodyF1) / 2 - 0.012, (bodyF0 + bodyF1) / 2 + 0.012, W * 0.35, 7.6, 8.4, '#64748b');
    };
  } else {
    // fire truck: red equipment body, white band, ladder on top
    body = () => {
      roadRoundBox(R, bodyF0, bodyF1, W, 2.0, 6.4, col, { round: 0.4, inset: 0.004 });
      roadSide(R, bodyF0, bodyF1, W + 0.001, 3.0, 3.7, '#f8fafc', null);
      for (let i = 0; i < 3; i++) {
        const a = bodyF0 + 0.01 + i * (bodyF1 - bodyF0 - 0.014) / 3;
        roadSide(R, a, a + (bodyF1 - bodyF0 - 0.03) / 3, W + 0.001, 4.1, 5.9, shade(col, 0.72), null);
      }
    };
  }
  const cabCol = name === 'fire_truck' ? col : name === 'tanker_truck' ? '#e5e7eb' : col;
  roadTruck(R, L, W, f0, sp.ch, cabCol, sp.wr, body);
  if (name === 'fire_truck') {
    // ladder rails + rungs and the cab beacon bar
    const l0 = -L * 0.98, l1 = L * 0.62, zl = 6.8;
    roadBox(R, l0, l1, W * 0.55, 6.4, zl, '#9ca3af');
    roadTop(R, l0, l1, -W * 0.5, -W * 0.3, zl + 0.01, '#f8fafc', '#94a3b8');
    roadTop(R, l0, l1, W * 0.3, W * 0.5, zl + 0.01, '#f8fafc', '#94a3b8');
    for (let i = 1; i < 8; i++) {
      const a = l0 + (l1 - l0) * i / 8;
      roadTop(R, a - 0.002, a + 0.002, -W * 0.3, W * 0.3, zl + 0.01, '#e2e8f0', null);
    }
    roadBox(R, L * 0.72, L * 0.86, W * 0.7, sp.ch, sp.ch + 0.8, '#ef4444', { top: '#f87171' });
  }
}

/** Normalise a dir bit to the four supported ones (same fallback as cars.js). */
function normDir(dir) {
  return dir === 1 || dir === 2 || dir === 4 || dir === 8 ? dir : 2;
}

/** Map a cardinal heading bin (0, 4, 8, 12) back to its direction bit (2=E, 4=S, 8=W, 1=N). */
function binToCardinalDir(bin) {
  const b = ((bin % HEADING_STEPS) + HEADING_STEPS) % HEADING_STEPS;
  if (b === 0) return 2;
  if (b === 4) return 4;
  if (b === 8) return 8;
  return 1;
}

/** @param {number} type @param {number} color @param {number} dir @param {number} [angleRad] */
export function carScene(type, color, dir, angleRad) {
  const t = ((type | 0) % CAR_TYPES.length + CAR_TYPES.length) % CAR_TYPES.length;
  const c = ((color | 0) % CAR_PALETTE.length + CAR_PALETTE.length) % CAR_PALETTE.length;
  const hasAng = typeof angleRad === 'number' && Number.isFinite(angleRad);
  const bin = angleToBin(resolveHeadingAngle(normDir(dir), hasAng ? angleRad : undefined));
  if (!hasAng || bin % 4 === 0) {
    const dd = hasAng ? binToCardinalDir(bin) : normDir(dir);
    const items = [];
    roadCarItems(items, CAR_TYPES[t], CAR_PALETTE[c], dd);
    return { kind: 'car', type: t, color: c, dir: dd, w: CAR_SIZE, h: CAR_SIZE, ax: CAR_AX, ay: CAR_AY, items };
  }
  const ang = binToAngle(bin);
  const items = [];
  rotCarItems(items, CAR_TYPES[t], CAR_PALETTE[c], ang);
  return { kind: 'car', type: t, color: c, dir: normDir(dir), bin, ang, w: CAR_SIZE, h: CAR_SIZE, ax: CAR_AX, ay: CAR_AY, items };
}

// ---------------------------------------------------------------------------------------------
// Player road vehicles (buses / trolleybuses / trams / trucks)
// ---------------------------------------------------------------------------------------------

/** Row of side windows on the near side between f0..f1 (n panes) from z0 to z1. */
function roadWindowRow(R, f0, f1, W, z0, z1, n, edge) {
  const step = (f1 - f0) / n;
  for (let i = 0; i < n; i++) roadSide(R, f0 + i * step + 0.0035, f0 + (i + 1) * step - 0.0035, W + 0.0008, z0, z1, GLASS, edge);
}

/**
 * One bus/tram body section f0..f1: body, roof cap, skirt, livery stripe, windows, doors and the
 * glazed end(s). `ends`: which ends of this section are vehicle ends ('front'/'rear') to glaze.
 */
function roadCoachBody(R, f0, f1, W, H, body, stripe, o = {}) {
  const edge = shade(body, 0.5);
  const rf = o.front ? (o.rake || 0.012) : 0, rb = o.rear ? 0.004 : 0;
  roadPrism(R, f0, f1, W, 0.9, f0 + rb, f1 - rf, W, H - 0.6, body, { edge });
  roadPrism(R, f0 + rb, f1 - rf, W, H - 0.6, f0 + rb + 0.006, f1 - rf - 0.006, W - 0.006, H, o.roof || shade(body, 1.04), { edge });
  const at = (z) => f1 - rf * (z - 0.9) / (H - 0.6 - 0.9);
  // skirt and livery stripe on the near side
  roadSide(R, f0 + rb, f1, W + 0.0008, 0.9, 1.8, '#2a313b', null);
  if (stripe) roadSide(R, f0 + rb, at(2.8), W + 0.0008, 2.1, 2.9, stripe, null);
  const zw0 = o.zw0 || 3.4, zw1 = H - (o.zwTop || 1.1);
  const wf0 = f0 + (o.rear ? 0.012 : 0.006), wf1 = at(zw1) - (o.front ? 0.022 : 0.006);
  if (o.band) {
    roadSide(R, wf0, wf1, W + 0.0008, zw0, zw1, GLASS, edge);
    const n = Math.max(2, Math.round((wf1 - wf0) / 0.07));
    for (let i = 1; i < n; i++) {
      const a = wf0 + (wf1 - wf0) * i / n;
      roadSide(R, a - 0.002, a + 0.002, W + 0.001, zw0, zw1, shade(body, 0.86), null);
    }
  } else {
    roadWindowRow(R, wf0, wf1, W, zw0, zw1, Math.max(2, Math.round((wf1 - wf0) / 0.05)), edge);
  }
  if (o.deck2) {
    // upper deck: livery band between the decks, second window row
    const [u0, u1] = o.deck2;
    if (stripe) roadSide(R, f0 + rb, at(u0 - 0.6), W + 0.0008, zw1 + 0.5, u0 - 0.6, stripe, null);
    const uf1 = at(u1) - (o.front ? 0.012 : 0.006);
    if (o.band) roadSide(R, wf0, uf1, W + 0.0008, u0, u1, GLASS, edge);
    else roadWindowRow(R, wf0, uf1, W, u0, u1, Math.max(2, Math.round((uf1 - wf0) / 0.05)), edge);
  }
  const dz1 = o.doorTop || zw1;
  for (const d of o.doors || []) {
    roadSide(R, d - 0.011, d + 0.011, W + 0.0012, 1.2, dz1, o.doorCol || '#1b2735', edge);
    if (o.doorCol) roadSide(R, d - 0.0006, d + 0.0006, W + 0.0016, 1.4, dz1 - 0.2, edge, null);
  }
  // glazed ends (only the camera-facing end is visible)
  if (o.front && R.vis > 0) {
    const g0 = o.tallFront ? 1.8 : 2.6;
    roadFace(R, [[at(g0) + 0.0008, -W * 0.86, g0], [at(g0) + 0.0008, W * 0.86, g0], [at(zw1 + 0.3) + 0.0008, W * 0.86, zw1 + 0.3], [at(zw1 + 0.3) + 0.0008, -W * 0.86, zw1 + 0.3]], GLASS, edge);
    const s0 = zw1 + 0.5, s1 = o.deck2 ? o.deck2[0] - 0.3 : H - 0.8;
    if (s1 > s0 + 0.2) roadFace(R, [[at(s0) + 0.0008, -W * 0.6, s0], [at(s0) + 0.0008, W * 0.6, s0], [at(s1) + 0.0008, W * 0.6, s1], [at(s1) + 0.0008, -W * 0.6, s1]], '#f59e0b', '#7c4a03');
    if (o.deck2) {
      const [u0, u1] = o.deck2;
      roadFace(R, [[at(u0) + 0.0008, -W * 0.86, u0], [at(u0) + 0.0008, W * 0.86, u0], [at(u1) + 0.0008, W * 0.86, u1], [at(u1) + 0.0008, -W * 0.86, u1]], GLASS, edge);
    }
    roadEnd(R, f1 + 0.0008, -W * 0.92, W * 0.92, 0.9, 1.5, '#2a313b', null);
  }
  if (o.rear && R.vis < 0) {
    roadEnd(R, f0 - 0.0008, -W * 0.78, W * 0.78, zw0 + 0.6, zw1, GLASS, edge);
    roadEnd(R, f0 - 0.0008, -W * 0.5, W * 0.5, 1.5, 2.6, '#2a313b', null);
  }
  return at;
}

/** Ground shadow under a body spanning f0..f1 (half width w), centred on that span (same size as softShadow). */
function roadShadow(R, f0, f1, w) {
  const [u, v] = roadW(R, [(f0 + f1) / 2, 0, 0]);
  const k = (f1 - f0) / 2 + w + 0.046, rx = k * HALF_W, ry = k * HALF_H;
  const x = (u - v) * HALF_W, y = (u + v) * HALF_H;
  R.items.push({ d: ellipseD(x, y + 1.1, rx * 0.96, ry * 0.84), fill: 'rgba(12,18,28,0.14)' });
  R.items.push({ d: ellipseD(x, y + 0.5, rx * 0.74, ry * 0.62), fill: 'rgba(12,18,28,0.17)' });
}

/** General box f0..f1 x b0..b1 x z0..z1 (off-centre parts: offset cabs, crates, legs). */
function roadBoxB(R, f0, f1, b0, b1, z0, z1, col, o = {}) {
  const B = [[f0, b0, z0], [f1, b0, z0], [f1, b1, z0], [f0, b1, z0]];
  const T = [[f0, b0, z1], [f1, b0, z1], [f1, b1, z1], [f0, b1, z1]];
  roadSolid(R, [
    { p: [B[0], B[3], T[3], T[0]], c: o.rear || col },
    { p: [B[1], B[2], T[2], T[1]], c: o.front || col },
    { p: [B[0], B[1], T[1], T[0]], c: o.side || col },
    { p: [B[3], B[2], T[2], T[3]], c: o.side || col },
    { p: T, c: o.top || col },
  ], o);
}

/** Convex loft between two rings ([[b, z], ...], same count) at f0 and f1, with end caps. */
function roadLoft(R, f0, ring0, f1, ring1, col, o = {}) {
  const n = ring0.length, faces = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push({ p: [[f0, ...ring0[i]], [f1, ...ring1[i]], [f1, ...ring1[j]], [f0, ...ring0[j]]], c: col });
  }
  faces.push({ p: ring0.map((q) => [f0, ...q]), c: o.cap0 || col });
  faces.push({ p: ring1.map((q) => [f1, ...q]), c: o.cap1 || col });
  roadSolid(R, faces, o);
}

/** Elliptic ring (n points) of half width rb (tile) and half height rz (px) around (b, zc). */
function roadRing(b, zc, rb, rz, n = 10) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n * Math.PI * 2;
    out.push([b + Math.cos(t) * rb, zc + Math.sin(t) * rz]);
  }
  return out;
}

/** Articulation bellows (dark concertina) spanning f0..f1. */
function roadBellows(R, f0, f1, W, z0, z1) {
  roadBox(R, f0, f1, W * 0.9, z0, z1, '#3a414b', { edge: '#1f242b' });
  const n = 3;
  for (let i = 1; i <= n; i++) {
    const a = f0 + (f1 - f0) * i / (n + 1);
    roadSide(R, a - 0.0007, a + 0.0007, W * 0.9 + 0.0008, z0 + 0.2, z1 - 0.3, '#1f242b', null);
  }
}

/** Gap (tile units) between two articulated sections; the following section carries the bellows. */
const ARTIC_GAP = 0.018;

/**
 * Body span of section k of an articulated road vehicle whose parts are `n` sections of length
 * 2*half (tiles): consecutive part centres are 2*half apart, so the bodies tile the path. The head
 * section is glazed at the front, the last one at the rear; each follower carries the bellows that
 * bridge the gap to the section ahead.
 */
function articSpan(k, n, half) {
  const front = k === 0, rear = k === n - 1;
  return {
    f0: -half + (rear ? 0 : ARTIC_GAP / 2), f1: half - (front ? 0 : ARTIC_GAP / 2),
    front, rear, bellows: front ? null : [half - ARTIC_GAP / 2, half + ARTIC_GAP / 2],
  };
}

/** Roof equipment: AC pod, EV battery packs, hydrogen tanks. */
function roadBusRoof(R, a0, a1, W, H, roof, accent) {
  if (roof === 'battery') {
    roadBox(R, a0, a1, W * 0.72, H, H + 1.0, '#cbd5e1', { top: '#e2e8f0' });
    roadSide(R, a0 + 0.004, a1 - 0.004, W * 0.72 + 0.0008, H + 0.25, H + 0.75, accent || '#0d9488', null);
  } else if (roof === 'h2') {
    roadBox(R, a0, a1, W * 0.78, H, H + 0.5, '#94a3b8');
    for (const b of [-W * 0.38, W * 0.38]) roadTube(R, a0 + 0.006, a1 - 0.006, W * 0.3, H + 1.4, 1.0, '#e5e7eb', { n: 8, b, cap: '#cbd5e1' });
    roadSide(R, a0, a1, W * 0.78 + 0.0008, H + 0.05, H + 0.45, accent || '#0284c7', null);
  } else if (roof === 'ac') {
    roadBox(R, a0, a1, W * 0.62, H, H + 1.0, '#d7dde5', { top: '#eef2f6' });
  } else if (roof === 'hatch') {
    roadBox(R, a0, a1, W * 0.56, H, H + 0.9, '#cfd6de');
  }
}

/**
 * Bus body styles by model id. kind: city (1920s omnibus look) / coach (window band) / modern
 * (low floor, glazing down to the skirt, light doors) / mini (midibus) / dd (double-decker).
 * artic: drawn as a bendy bus in one sprite (models without `parts`) or one section per segment.
 */
const BUS_MODELS = {
  bus_city: { kind: 'city', roof: 'hatch' },
  bus_express: { kind: 'coach' },
  bus_modern: { kind: 'modern', roof: 'ac' },
  bus_artic: { kind: 'city', artic: true, roof: 'hatch' },
  bus_artic_brt: { kind: 'modern', artic: true, roof: 'ac', L: 0.3 },
  bus_minishuttle: { kind: 'mini', roof: 'ac' },
  bus_doubledecker: { kind: 'dd' },
  bus_lowfloor_ev: { kind: 'modern', roof: 'battery', accent: '#0d9488' },
  bus_express_coach: { kind: 'coach', big: true },
  bus_hydrogen: { kind: 'modern', roof: 'h2', accent: '#0284c7' },
  bus_ploddy1: { kind: 'mini', roof: 'hatch' },
  bus_ploddy2: { kind: 'city', roof: 'hatch' },
  bus_ploddy3: { kind: 'dd' },
};
/** Legacy variant index (busScene) -> spec. */
const BUS_VARIANT_SPEC = [BUS_MODELS.bus_city, BUS_MODELS.bus_express, BUS_MODELS.bus_artic];

/** Body options for roadCoachBody per bus kind. */
function busBodyOpts(kind, big, L) {
  if (kind === 'coach') return { rake: 0.01, band: true, zw0: big ? 2.1 : 1.9, zwTop: 0.7 };
  if (kind === 'modern') return { rake: 0.005, band: true, zw0: 1.8, zwTop: 0.7, tallFront: true, doorCol: '#64748b' };
  if (kind === 'dd') return { rake: 0.004, zw0: 1.9, zwTop: 4.2, deck2: [4.6, 7.0], doorTop: 3.6 };
  return { zw0: 1.9, zwTop: 0.75 };
}

/** Bus dimensions per kind: [L half length, W half width, H height px] sized realistically for multi-lane traffic. */
function busDims(spec) {
  if (spec.kind === 'coach') return [spec.big ? 0.12 : 0.114, 0.029, spec.big ? 4.8 : 4.5];
  if (spec.kind === 'modern') return [spec.L ? Math.min(spec.L, 0.13) : 0.106, 0.029, 4.4];
  if (spec.kind === 'mini') return [0.085, 0.027, 4.0];
  if (spec.kind === 'dd') return [0.108, 0.029, 7.7];
  return [spec.L ? Math.min(spec.L, 0.13) : 0.102, 0.029, 4.3];
}

/**
 * Whole bus in one sprite: city / coach / modern / mini / double-decker, or an articulated bus
 * (front + rear body over a bellows) for single-segment bendy models.
 */
function roadBusItems(R, spec, body, stripe) {
  const [L0, W, H] = busDims(spec);
  const L = spec.artic ? Math.max(L0 + 0.016, 0.132) : L0;
  const wr = spec.kind === 'mini' ? 0.78 : 0.85;
  const op = busBodyOpts(spec.kind, spec.big, L);
  const st = spec.accent || stripe;
  const wf = spec.artic ? [-L * 0.78, -L * 0.05, L * 0.66] : spec.kind === 'coach' && spec.big ? [-L * 0.7, -L * 0.5, L * 0.66] : [-L * 0.62, L * 0.66];
  roadShadow(R, -L, L, W);
  roadWheels(R, wf, W, wr, 'far');
  if (spec.artic) {
    const j = 0.016;
    roadOrder(R, [
      [-L / 2, () => roadCoachBody(R, -L, -j, W, H, body, st, { ...op, rear: true, doors: [-L * 0.45] })],
      [0, () => roadBellows(R, -j - 0.002, j + 0.002, W, 1.4, H - 0.4)],
      [L / 2, () => roadCoachBody(R, j, L, W, H, body, st, { ...op, front: true, doors: [L - 0.03, L * 0.3] })],
    ]);
    roadOrder(R, [[-L * 0.5, () => roadBusRoof(R, -L * 0.7, -L * 0.36, W, H, spec.roof, spec.accent)],
      [L * 0.5, () => roadBusRoof(R, L * 0.34, L * 0.66, W, H, spec.roof, spec.accent)]]);
  } else {
    const doors = spec.kind === 'mini' ? [L - 0.03] : spec.kind === 'coach' ? [L - 0.034] : [L - 0.03, -L * 0.1];
    roadCoachBody(R, -L, L, W, H, body, st, { ...op, front: true, rear: true, doors });
    if (spec.kind === 'coach') roadBox(R, -L * 0.3, L * 0.05, W * 0.5, H, H + 0.6, '#cbd5e1');
    else if (spec.roof) roadBusRoof(R, spec.roof === 'hatch' ? -L * 0.62 : -L * 0.7, spec.roof === 'hatch' ? -L * 0.12 : L * 0.1, W, H, spec.roof, spec.accent);
  }
  roadWheels(R, wf, W, wr, 'near', '#1f2630');
  roadLamps(R, L, W, 1.9, 2.7, { in: 0.5, out: 0.86, marker: 0.008 });
}

/** One section (k of n) of an articulated bus whose parts are `half`*2 tiles long. */
function roadBusSection(R, spec, body, stripe, k, n, half) {
  const [, W, H] = busDims(spec);
  const sp = articSpan(k, n, half);
  const op = busBodyOpts(spec.kind, spec.big, half);
  const st = spec.accent || stripe;
  const wr = 0.85;
  const wf = sp.front ? [sp.f0 + (sp.f1 - sp.f0) * 0.18, sp.f1 - 0.042] : [sp.f0 + 0.042];
  roadShadow(R, sp.f0, sp.bellows ? sp.bellows[1] : sp.f1, W);
  roadWheels(R, wf, W, wr, 'far');
  const doors = sp.front ? [sp.f1 - 0.03, (sp.f0 + sp.f1) / 2] : [(sp.f0 + sp.f1) / 2 + 0.02];
  const parts = [[(sp.f0 + sp.f1) / 2, () => {
    roadCoachBody(R, sp.f0, sp.f1, W, H, body, st, { ...op, front: sp.front, rear: sp.rear, doors });
    roadBusRoof(R, sp.f0 + (sp.f1 - sp.f0) * 0.2, sp.f0 + (sp.f1 - sp.f0) * 0.6, W, H, spec.roof, spec.accent);
  }]];
  if (sp.bellows) parts.push([sp.bellows[0] + 0.01, () => roadBellows(R, sp.bellows[0] - 0.002, sp.bellows[1] + 0.002, W, 1.4, H - 0.4)]);
  roadOrder(R, parts);
  roadWheels(R, wf, W, wr, 'near', '#1f2630');
  roadLamps(R, 0, W, 1.9, 2.7, { in: 0.5, out: 0.86, marker: 0.008, f0: sp.f0, f1: sp.f1, front: sp.front, rear: sp.rear });
}

/** @param {number} dir @param {number} variant 0 city / 1 coach / 2 articulated @param {number} livery @param {string} [override] */
export function busScene(dir, variant, livery, override) {
  return busModelScene(dir, BUS_VARIANT_SPEC[variant] || BUS_VARIANT_SPEC[0], livery, override);
}

/**
 * Bus by spec (BUS_MODELS entry). `section` = {k, n, half} draws one articulated section.
 * @param {number} dir @param {object} spec @param {number} livery @param {string} [override] @param {{k:number,n:number,half:number}} [section]
 */
export function busModelScene(dir, spec, livery, override, section) {
  const [body0, stripe] = BUS_LIVERIES[livery % BUS_LIVERIES.length];
  const body = override || body0;
  const items = [];
  const R = roadCtx(items, dir);
  if (section) roadBusSection(R, spec, body, stripe, section.k, section.n, section.half);
  else roadBusItems(R, spec, body, stripe);
  return { kind: 'bus', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

/** Trolleybus: city bus body plus two trailing poles up to the overhead wire. */
export function trolleyScene(dir, livery) {
  const [body, stripe] = BUS_LIVERIES[livery % BUS_LIVERIES.length];
  const items = [];
  const R = roadCtx(items, dir);
  const [L, W, H] = busDims(BUS_MODELS.bus_city);
  roadBusItems(R, BUS_MODELS.bus_city, body, stripe);
  roadBox(R, L * 0.02, L * 0.22, W * 0.5, H, H + 0.7, '#4b5563');
  for (const b of [-W * 0.28, W * 0.28]) {
    roadBar(R, [L * 0.12, b, H + 0.7], [-L * 0.85, b, H + 6.2], 0.45, '#374151');
    roadBar(R, [-L * 0.85, b, H + 6.2], [-L * 0.97, b, H + 6.4], 0.6, '#111827');
  }
  return { kind: 'bus', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

/**
 * Tram styles by model id. style: horse (single open car + horse) / heritage (single car,
 * clerestory roof, trolley pole) / classic (cream belt, pantograph) / modern (low floor, glazing to
 * the skirt, raked nose, multi-section). n sections over L half length (tiles).
 */
const TRAM_MODELS = {
  tram_horse: { style: 'horse', n: 1, L: 0.12 },
  tram_heritage: { style: 'heritage', n: 1, L: 0.145 },
  tram_electric: { style: 'classic', n: 2, L: 0.19 },
  tram_artic: { style: 'classic', n: 2, L: 0.19 },
  tram_lowfloor: { style: 'modern', n: 3, L: 0.22 },
  tram_metro_lrt: { style: 'modern', n: 3, L: 0.24, H: 5.4 },
  tram_highcap: { style: 'modern', n: 4, L: 0.27 },
};

/** Pantograph on the roof at f (base, two arm pairs, collector head). */
function roadPantograph(R, f, W, H) {
  const zb = H + 0.4;
  roadBox(R, f - 0.03, f + 0.03, W * 0.5, H, zb, '#4b5563');
  for (const b of [-W * 0.3, W * 0.3]) {
    roadBar(R, [f - 0.026, b, zb], [f + 0.012, b, zb + 3.4], 0.4, '#1f2937');
    roadBar(R, [f + 0.012, b, zb + 3.4], [f - 0.01, b, zb + 6.2], 0.4, '#1f2937');
  }
  roadBox(R, f - 0.016, f - 0.004, W * 0.62, zb + 6.0, zb + 6.6, '#111827');
}

/** Body options per tram style. */
function tramBodyOpts(style) {
  if (style === 'modern') return { rake: 0.02, band: true, zw0: 2.4, zwTop: 1.0, tallFront: true, doorCol: '#64748b', roof: '#cbd2da' };
  if (style === 'heritage') return { rake: 0.004, zw0: 2.9, zwTop: 1.2, roof: '#57534e' };
  return { rake: 0.014, zw0: 2.8, zwTop: 1.0, roof: '#d4d8de' };
}

/** Horse for the horse tram (about a third of the car length): legs, barrel, neck, head, mane, shafts to the car at fCar. */
function roadHorse(R, fc, fCar) {
  // proportions vs the 8.4 px / 0.4 tile car: ~0.13 tile long, back at ~4.6 px, head at ~6.6 px
  const brown = '#a0673a', dark = '#5a3620', o = { edge: dark };
  const leg = (df, b) => roadBoxB(R, fc + df - 0.004, fc + df + 0.004, b - 0.004, b + 0.004, 0, 2.8, '#6b4226', { edge: dark });
  // far legs and shaft, barrel, tail, neck + head + mane, near legs and shaft
  leg(-0.046, -0.011); leg(0.046, -0.011);
  roadBar(R, [fCar, -0.026, 2.4], [fc + 0.03, -0.026, 3.4], 0.4, '#3f3f46');
  roadBoxB(R, fc - 0.064, fc + 0.058, -0.017, 0.017, 2.6, 4.7, brown, o);
  roadBoxB(R, fc - 0.07, fc - 0.062, -0.004, 0.004, 2.4, 4.4, dark);
  roadPrism(R, fc + 0.036, fc + 0.07, 0.012, 3.8, fc + 0.06, fc + 0.082, 0.01, 6.4, brown, o);
  roadBoxB(R, fc + 0.036, fc + 0.06, -0.004, 0.004, 4.6, 6.8, dark);
  roadPrism(R, fc + 0.06, fc + 0.082, 0.011, 5.4, fc + 0.064, fc + 0.11, 0.008, 6.7, brown, o);
  leg(-0.046, 0.011); leg(0.046, 0.011);
  roadBar(R, [fCar, 0.026, 2.4], [fc + 0.03, 0.026, 3.4], 0.4, '#3f3f46');
}

/**
 * Tram by spec. `section` = {k, n, half}: one section of an articulated tram (one segment per
 * part); otherwise the whole tram (spec.n sections over the articulations).
 */
function roadTramItems(R, spec, body, electric, section) {
  const W = 0.031, H = Math.min(spec.H || 4.8, 5.4), j = 0.01;
  const st = spec.style;
  const band = st === 'modern' ? null : '#f3ead2';
  const op = tramBodyOpts(st);
  const doorsFor = (a, b, front) => st === 'modern' ? [a + (b - a) * 0.3, a + (b - a) * 0.75] : front ? [b - (b - a) * 0.2] : [a + (b - a) * 0.4];
  let secs, carL;
  if (section) {
    const sp = articSpan(section.k, section.n, section.half);
    secs = [{ a: sp.f0, b: sp.f1, front: sp.front, rear: sp.rear, bellows: sp.bellows }];
    carL = section.half;
  } else {
    const L = st === 'horse' ? spec.L : spec.L, n = spec.n;
    const len = (2 * L - (n - 1) * 2 * j) / n;
    secs = [];
    for (let i = 0; i < n; i++) {
      const a = -L + i * (len + 2 * j);
      secs.push({ a, b: a + len, front: i === n - 1, rear: i === 0, bellows: i < n - 1 ? [a + len, a + len + 2 * j] : null });
    }
    carL = L;
  }
  const f0 = secs[0].a, f1 = secs[secs.length - 1].b;
  const shadowEnd = st === 'horse' ? f1 + 0.22 : secs[secs.length - 1].bellows ? secs[secs.length - 1].bellows[1] : f1;
  roadShadow(R, Math.min(f0, -carL), shadowEnd, W);
  // bogies under a skirt: dark frames near each section end
  for (const s of secs) {
    const m = Math.min(0.03, (s.b - s.a) * 0.2);
    for (const f of (s.b - s.a) > 0.3 ? [s.a + 0.06, s.b - 0.06] : [(s.a + s.b) / 2]) roadBox(R, f - m, f + m, W * 0.8, 0.2, 1.2, '#22272e');
  }
  const parts = [];
  for (const s of secs) {
    parts.push([(s.a + s.b) / 2, () => {
      roadCoachBody(R, s.a, s.b, W, H, body, band, { ...op, front: s.front, rear: s.rear, doors: doorsFor(s.a, s.b, s.front) });
      if (st === 'heritage') roadBox(R, s.a + 0.03, s.b - 0.03, W * 0.5, H, H + 1.1, '#78716c', { top: '#a8a29e' });
      else if (st === 'modern') roadBox(R, s.a + (s.b - s.a) * 0.25, s.a + (s.b - s.a) * 0.7, W * 0.6, H, H + 0.9, '#d7dde5', { top: '#eef2f6' });
      else if (st === 'horse') roadBox(R, s.a + 0.01, s.b - 0.01, W * 1.08, H, H + 0.5, '#57534e');
    }]);
    if (s.bellows && !section) parts.push([(s.bellows[0] + s.bellows[1]) / 2, () => roadBellows(R, s.bellows[0] - 0.002, s.bellows[1] + 0.002, W * 0.96, 1.4, H - 0.6)]);
    if (s.bellows && section) parts.push([s.bellows[0] + 0.01, () => roadBellows(R, s.bellows[0] - 0.002, s.bellows[1] + 0.002, W * 0.96, 1.4, H - 0.6)]);
  }
  if (st === 'horse') parts.push([f1 + 0.11, () => roadHorse(R, f1 + 0.11, f1)]);
  roadOrder(R, parts);
  if (electric && st !== 'horse') {
    if (st === 'heritage') {
      // single trolley pole trailing back to the wire
      roadBox(R, -0.02, 0.02, W * 0.4, H + 1.1, H + 1.6, '#4b5563');
      roadBar(R, [0, 0, H + 1.6], [-carL * 0.9, 0, H + 7.0], 0.45, '#374151');
      roadBar(R, [-carL * 0.9, 0, H + 7.0], [-carL, 0, H + 7.2], 0.6, '#111827');
    } else {
      const s = section ? secs[0] : secs[Math.floor((secs.length - 1) / 2) + (secs.length > 2 ? 0 : 1)];
      if (!section || section.k === 0) roadPantograph(R, s.a + (s.b - s.a) * 0.55, W, H);
    }
  }
  const s0 = secs[0], s1 = secs[secs.length - 1];
  roadLamps(R, 0, W, 1.9, 2.7, { in: 0.5, out: 0.86, marker: 0.008, f0: s0.a, f1: s1.b, front: s1.front, rear: s0.rear });
}

/** Tram: company colour; spec from TRAM_MODELS (default: two-section classic). */
export function tramScene(dir, electric, liv, spec, section) {
  const body = liv && liv[0] === '#' ? liv : '#b91c1c';
  const items = [];
  const R = roadCtx(items, dir);
  roadTramItems(R, spec || (electric ? TRAM_MODELS.tram_electric : { style: 'classic', n: 2, L: 0.19 }), body, electric, section);
  return { kind: 'tram', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

/** Shipping container colours (container semis pick one per vehicle). */
const CONTAINER_COLORS = ['#b45309', '#1d4ed8', '#15803d', '#b91c1c', '#0f766e', '#7c3aed'];

/**
 * Truck models: cargo body + chassis. body: tank / bulk (tipper) / covered (tarp tipper) / logs /
 * box / reefer / crates / flat / cattle / armoured / container (semi) / mixer / dumper / van.
 * L/W: half length/width (tiles), axles: 3 adds a rear tandem; 'byCargo' picks the body per load.
 */
const TRUCK_MODELS = {
  trk_mail: { body: 'box' }, trk_bulk: { body: 'bulk' }, trk_tanker: { body: 'tank' }, trk_log: { body: 'logs' },
  trk_goods: { body: 'box' }, trk_steel: { body: 'flat' }, trk_cattle: { body: 'cattle' },
  trk_heavy: { body: 'byCargo', L: 0.106, W: 0.032, axles: 3 }, trk_armoured: { body: 'armoured' },
  trk_water: { body: 'tank' }, trk_rubber: { body: 'tank' }, trk_fruit: { body: 'crates' }, trk_maize: { body: 'covered' },
  trk_copper: { body: 'bulk' }, trk_diamonds: { body: 'armoured' }, trk_stone: { body: 'bulk' }, trk_food: { body: 'reefer' },
  trk_sweets: { body: 'box' }, trk_sugar: { body: 'covered' }, trk_toys: { body: 'box' }, trk_batteries: { body: 'crates' },
  trk_candyfloss: { body: 'box' }, trk_toffee: { body: 'covered' }, trk_cola: { body: 'tank' }, trk_bubbles: { body: 'box' },
  trk_plastic: { body: 'tank' }, trk_fizzy: { body: 'crates' },
  trk_reefer_food: { body: 'reefer', L: 0.102, axles: 3 }, trk_mining_dumper: { body: 'dumper' },
  trk_steel_flatbed: { body: 'flat', L: 0.114, axles: 3 }, trk_concrete_mixer: { body: 'mixer', L: 0.098, axles: 3 },
  trk_container_semi: { body: 'container', L: 0.132 }, trk_ev_courier: { body: 'van' },
  trk_artic: { body: 'semi' },
};

/** Body for a cargo when the model has no fixed body. */
function truckBodyForCargo(cargo) {
  switch (cargo) {
    case 'OIL': case 'WATER': case 'RUBBER': case 'COLA': case 'PLASTIC': return 'tank';
    case 'WOOD': return 'logs';
    case 'LVST': return 'cattle';
    case 'STEL': return 'flat';
    case 'GOOD': case 'MAIL': case 'TOYS': case 'SWEETS': return 'box';
    case 'FOOD': return 'reefer';
    case 'VALU': case 'DIAMONDS': return 'armoured';
    case 'GRAI': case 'MAIZE': case 'SUGAR': case 'TOFFEE': return 'covered';
    case 'FRUIT': case 'BATTERIES': case 'FIZZY_DRINKS': return 'crates';
    default: return 'bulk';
  }
}

/** Truck model id + cargo -> body name (exported for tests / classic parity checks). */
export function truckBodyFor(modelId, cargo) {
  const m = TRUCK_MODELS[modelId];
  if (!m || m.body === 'byCargo') return truckBodyForCargo(cargo);
  return m.body;
}

/**
 * Cargo body drawer for a bed f-range b0..b1 (half width W). Returns a draw function.
 * opt.hv: per-vehicle hash (container colour), opt.long: longer beds get more ribs/crates.
 */
function truckBody(R, body, cargo, fill, b0, b1, W, opt = {}) {
  const cargoCol = cargoColor(cargo);
  const bed = () => roadBox(R, b0, b1, W, 2.1, 2.7, '#3f3f46');
  const len = b1 - b0;
  const ribs = (z0, z1, col, n) => {
    for (let i = 1; i < n; i++) {
      const a = b0 + len * i / n;
      roadSide(R, a - 0.0015, a + 0.0015, W + 0.0008, z0, z1, col, null);
    }
  };
  switch (body) {
    case 'tank': return () => {
      bed();
      roadTube(R, b0 + 0.004, b1 - 0.002, W * 0.96, 5.2, 2.6, '#dfe4ea', { n: 10, cap: '#c7ced8' });
      roadSide(R, b0 + 0.01, b1 - 0.01, W * 0.96 + 0.001, 4.4, 5.2, cargoCol, null);
      for (const a of [b0 + len * 0.33, b0 + len * 0.66]) roadBox(R, a - 0.01, a + 0.01, W * 0.3, 7.6, 8.3, '#64748b');
      roadBar(R, [b0 + 0.008, W * 0.5, 7.9], [b1 - 0.008, W * 0.5, 7.9], 0.3, '#94a3b8');
    };
    case 'bulk': case 'other': return () => {
      // tipper: open box with walls, cargo heap inside when loaded
      roadBox(R, b0, b1, W, 2.1, 5.8, '#8a8f98', { edge: '#4b5058' });
      roadTop(R, b0 + 0.005, b1 - 0.005, -W + 0.005, W - 0.005, 5.8, '#3a3f47', null);
      if (fill > 0) roadPrism(R, b0 + 0.006, b1 - 0.006, W - 0.006, 5.8 - 2.6 * (1 - fill), b0 + 0.02, b1 - 0.02, W * 0.5, 5.8 + 0.8 * fill, cargoCol);
      ribs(2.1, 5.8, '#6b7079', Math.max(4, Math.round(len / 0.03)));
    };
    case 'covered': return () => {
      // tipper with a tarpaulin roof over hoops; the cargo shows through a gap at the top when loaded
      roadBox(R, b0, b1, W, 2.1, 4.9, '#8a8f98', { edge: '#4b5058' });
      const tarp = fill > 0 ? '#6b7f4e' : '#7d8b67';
      roadPrism(R, b0 + 0.002, b1 - 0.002, W, 4.9, b0 + 0.006, b1 - 0.006, W * 0.55, 7.1, tarp, { edge: '#3f4a2c' });
      for (let i = 1; i < 4; i++) {
        const a = b0 + len * i / 4;
        roadSide(R, a - 0.0015, a + 0.0015, W + 0.0008, 2.4, 4.9, '#4b5058', null);
      }
      roadSide(R, b0 + 0.004, b1 - 0.004, W + 0.0009, 3.2, 3.9, cargoCol, null);
    };
    case 'logs': return () => {
      bed();
      const ring = [[-W * 0.5, 3.8], [W * 0.5, 3.8], [0, 5.6]];
      for (const [bb, z] of ring) roadTube(R, b0 + 0.003, b1 - 0.003, W * 0.48, z, 1.0, '#9c6b43', { n: 6, cap: '#e0b886', b: bb });
      for (const a of [b0 + 0.006, (b0 + b1) / 2, b1 - 0.006]) roadSide(R, a - 0.002, a + 0.002, W + 0.002, 2.1, 6.4, '#3f3f46', null);
    };
    case 'box': return () => {
      roadRoundBox(R, b0, b1, W * 1.02, 2.1, 8.0, '#f1f5f9', { round: 0.4, inset: 0.004 });
      roadSide(R, b0 + 0.008, b1 - 0.008, W * 1.02 + 0.001, 3.6, 6.2, cargoCol, null);
      if (R.vis < 0) {
        // rear doors: centre seam and hinges
        roadEnd(R, b0 - 0.0008, -0.0006, 0.0006, 2.4, 7.6, '#94a3b8', null);
        roadEnd(R, b0 - 0.0008, -W * 0.9, W * 0.9, 2.1, 2.5, '#64748b', null);
      }
    };
    case 'reefer': return () => {
      roadRoundBox(R, b0, b1, W * 1.02, 2.1, 8.0, '#f8fafc', { round: 0.4, inset: 0.004 });
      roadSide(R, b0 + 0.006, b1 - 0.006, W * 1.02 + 0.001, 2.5, 3.0, '#38bdf8', null);
      roadSide(R, b0 + 0.014, b0 + len * 0.55, W * 1.02 + 0.001, 4.0, 6.4, cargoCol, null);
      // fridge unit on the front wall, above the cab roof
      roadBox(R, b1 - 0.002, b1 + 0.007, W * 0.62, 5.4, 7.7, '#94a3b8', { front: '#64748b', edge: '#334155' });
      for (const z of [5.9, 6.6, 7.2]) roadSide(R, b1 - 0.001, b1 + 0.006, W * 0.62 + 0.0008, z, z + 0.25, '#334155', null);
    };
    case 'crates': return () => {
      bed();
      for (const a of [b0 + 0.003, b1 - 0.003]) roadBox(R, a - 0.002, a + 0.002, W, 2.7, 4.6, '#52525b');
      const n = Math.max(3, Math.round(len / 0.032)), step = (len - 0.012) / n;
      const rows = fill <= 0 ? 0 : fill > 0.6 ? 2 : 1;
      const crates = [];
      for (let i = 0; i < n; i++) {
        const c0 = b0 + 0.006 + i * step + 0.0015, c1 = c0 + step - 0.003;
        for (let r = 0; r < rows; r++) {
          if (r === 1 && i === n - 1 && fill < 0.95) continue;
          crates.push([(c0 + c1) / 2, () => roadBox(R, c0, c1, W * 0.88, 2.7 + r * 2.1, 2.7 + (r + 1) * 2.1 - 0.1, '#b7864f', { top: '#d4a373', edge: '#6b4a26' })]);
        }
      }
      roadOrder(R, crates);
      if (rows) roadSide(R, b0 + 0.008, b0 + 0.008 + step - 0.004, W * 0.88 + 0.0008, 3.2, 4.2, cargoCol, null);
    };
    case 'flat': return () => {
      bed();
      if (fill > 0) {
        const n = fill > 0.5 ? (len > 0.2 ? 3 : 2) : 1, seg = (len - 0.012) / Math.max(2, n);
        const loads = [];
        for (let i = 0; i < n; i++) {
          const a0 = b0 + 0.004 + i * (seg + 0.004);
          loads.push([a0 + seg / 2, () => roadBox(R, a0, a0 + seg, W * 0.8, 2.7, 2.7 + 1.6 + 1.6 * fill, cargoCol, { top: shade(cargoCol, 1.15) })]);
        }
        roadOrder(R, loads);
      }
      for (const a of [b0 + 0.004, b1 - 0.004]) roadSide(R, a - 0.002, a + 0.002, W + 0.002, 2.1, 4.4, '#52525b', null);
    };
    case 'cattle': return () => {
      roadRoundBox(R, b0, b1, W, 2.1, 7.2, '#a8a29e', { round: 0.4, inset: 0.004 });
      for (let i = 0; i < 4; i++) roadSide(R, b0 + 0.006, b1 - 0.006, W + 0.0008, 3.2 + i * 1.0, 3.6 + i * 1.0, '#57534e', null);
    };
    case 'armoured': return () => {
      const steel = '#4b5563';
      roadRoundBox(R, b0, b1, W * 1.02, 2.1, 7.4, steel, { round: 0.5, inset: 0.005, edge: '#1f2937' });
      roadSide(R, b0 + 0.006, b1 - 0.006, W * 1.02 + 0.001, 3.0, 3.5, '#d4a017', null);
      for (const a of [b0 + len * 0.3, b0 + len * 0.7]) roadSide(R, a - 0.007, a + 0.007, W * 1.02 + 0.001, 5.2, 6.4, GLASS, '#111827');
      roadBox(R, b0 + len * 0.4, b0 + len * 0.6, W * 0.4, 7.4, 7.9, '#374151');
    };
    case 'container': return () => {
      // semi-trailer: chassis + shipping container with corrugation ribs
      const cc = CONTAINER_COLORS[(opt.hv || 0) % CONTAINER_COLORS.length];
      bed();
      if (fill > 0 || opt.alwaysLoaded) {
        roadBox(R, b0 + 0.004, b1 - 0.004, W * 0.98, 2.7, 8.2, cc, { edge: shade(cc, 0.5) });
        ribs(2.9, 8.0, shade(cc, 0.8), Math.max(6, Math.round(len / 0.018)));
        roadSide(R, b0 + 0.004, b1 - 0.004, W * 0.98 + 0.001, 7.6, 8.0, shade(cc, 0.7), null);
      }
    };
    case 'mixer': return () => {
      bed();
      // rotating drum tilted up towards the rear, striped
      const mid = b0 + len * 0.45;
      const r0 = roadRing(0, 6.6, W * 0.55, 2.0), r1 = roadRing(0, 5.6, W * 0.96, 3.0), r2 = roadRing(0, 5.0, W * 0.6, 2.1);
      const drum = '#e5e7eb', stripe = cargoColor(cargo) === '#9ca3af' ? '#f97316' : cargoColor(cargo);
      roadOrder(R, [
        [(b0 + mid) / 2, () => roadLoft(R, b0 + 0.006, r0, mid, r1, drum, { cap0: '#9ca3af' })],
        [(mid + b1) / 2, () => roadLoft(R, mid, r1, b1 - 0.004, r2, stripe, { cap1: '#9ca3af' })],
      ]);
      roadBar(R, [b0 + 0.004, W * 0.4, 7.4], [b0 - 0.012, W * 0.4, 5.0], 0.5, '#6b7280');
    };
    default: return () => {
      roadBox(R, b0, b1, W, 2.1, 4.6, '#6b7280');
      if (fill > 0) roadTop(R, b0 + 0.006, b1 - 0.006, -W + 0.006, W - 0.006, 4.6 + 0.01, cargoCol, null);
    };
  }
}

/** Mining dump truck: huge wheels, V-shaped body over an offset cab with a canopy. */
function roadDumper(R, cargo, fill, cabCol) {
  const L = 0.102, W = 0.036, wr = 1.45;
  const bodyCol = '#d4a017', cargoCol = cargoColor(cargo);
  const wf = [-L * 0.55, L * 0.58];
  roadShadow(R, -L, L, W);
  roadWheels(R, wf, W, wr, 'far');
  roadBox(R, -L * 0.8, L * 0.9, W * 0.7, 1.6, 3.2, '#2a2f36');
  const cab = () => {
    roadBoxB(R, L * 0.6, L, W * 0.05, W, 3.2, 8.0, cabCol, { edge: shade(cabCol, 0.5) });
    roadSide(R, L * 0.68, L * 0.95, W + 0.0008, 5.4, 7.4, GLASS, shade(cabCol, 0.5));
    if (R.vis > 0) roadEnd(R, L + 0.0008, W * 0.15, W * 0.9, 5.4, 7.4, GLASS, shade(cabCol, 0.5));
    roadBoxB(R, L * 0.6, L * 0.98, -W * 0.9, W * 0.05, 3.2, 4.6, '#3f3f46');
  };
  const dump = () => {
    roadPrism(R, -L + 0.006, L * 0.5, W * 0.62, 3.4, -L - 0.004, L * 0.6, W, 9.2, bodyCol, { edge: '#7a5c0a', top: '#3a3f47' });
    roadPrism(R, L * 0.5, L * 0.6, W, 9.2, L * 0.5, L + 0.006, W, 9.6, bodyCol, { edge: '#7a5c0a' });
    if (fill > 0) roadPrism(R, -L + 0.004, L * 0.55, W - 0.006, 9.2 - 3 * (1 - fill), -L + 0.03, L * 0.4, W * 0.5, 9.2 + 1.2 * fill, cargoCol);
  };
  roadOrder(R, [[L * 0.8, cab], [-L * 0.1, dump]]);
  roadWheels(R, wf, W, wr, 'near', '#1f2630');
  roadLamps(R, L, W, 3.4, 4.2, { marker: 0.008 });
}

/** Panel van (courier): low van body in the company colour stripe, plug flap on the near side. */
function roadCourierVan(R, cabCol) {
  roadVan(R, { L: 0.082, W: 0.03, h: 1.8, ch: 4.8, wr: 0.85 }, '#f1f5f9', 'van');
  roadSide(R, -0.075, 0.05, 0.03 + 0.0012, 2.2, 2.9, cabCol, null);
  roadSide(R, -0.062, -0.052, 0.03 + 0.0014, 3.2, 3.8, '#16a34a', '#14532d');
}

/** Player truck: cab painted per vehicle, cargo body by model / cargo, load by fill. */
export function truckScene(dir, body, cargo, fill, cabCol, spec = {}) {
  const items = [];
  const R = roadCtx(items, dir);
  if (body === 'dumper') roadDumper(R, cargo, fill, cabCol);
  else if (body === 'van') roadCourierVan(R, cabCol);
  else if (body === 'container') {
    // tractor + container semi-trailer in one sprite
    const L = spec.L || 0.132, W = spec.W || 0.03, f0 = L * 0.56;
    const b0 = -L + 0.004, b1 = f0 - 0.01;
    const draw = truckBody(R, 'container', cargo, fill, b0, b1, W, { hv: spec.hv, alwaysLoaded: true });
    roadTruck(R, L, W, f0, 4.9, cabCol, 0.9, draw, [-L * 0.82, -L * 0.62, L * 0.28, L * 0.76]);
  } else {
    const L = spec.L || 0.09, W = spec.W || 0.029, f0 = L - Math.min(0.052, L * 0.6);
    const b0 = -L + 0.004, b1 = f0 - 0.005;
    const wheelsAt = spec.axles === 3 ? [-L * 0.74, -L * 0.48, L * 0.68] : undefined;
    roadTruck(R, L, W, f0, 4.7, cabCol, 0.9, truckBody(R, body, cargo, fill, b0, b1, W, spec), wheelsAt);
  }
  return { kind: 'truck', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

/**
 * Articulated lorry section: k=0 tractor unit (cab, fifth wheel), k>0 semi-trailer (tipper with
 * the load, rear tandem, landing legs). Trailer bodies reach forward over the tractor's fifth wheel.
 */
export function semiSectionScene(dir, k, n, half, cargo, fill, cabCol) {
  const items = [];
  const R = roadCtx(items, dir);
  const W = 0.031;
  if (k === 0) {
    const L = half, f0 = L - 0.065;
    const plate = () => {
      roadBox(R, -L * 0.48, f0 - 0.01, W * 0.62, 1.8, 2.3, '#3f3f46');
      roadBox(R, -L * 0.36, -L * 0.04, W * 0.5, 2.3, 2.6, '#1f2937');
    };
    roadTruck(R, L, W, f0, 4.9, cabCol, 0.9, plate, [-L * 0.36, -L * 0.04, L * 0.72], { rear: -L * 0.5, rearLamps: false });
  } else {
    const b0 = -half + 0.004, b1 = half + 0.1;
    const wf = [-half * 0.72, -half * 0.44];
    roadShadow(R, b0, b1, W);
    roadWheels(R, wf, W, 0.9, 'far');
    const legs = () => { for (const b of [-W * 0.7, W * 0.7]) roadBoxB(R, b1 - 0.07, b1 - 0.062, b - 0.003, b + 0.003, 0.2, 2.1, '#52525b'); };
    roadOrder(R, [[b1 - 0.066, legs], [(b0 + b1) / 2, () => {
      roadBox(R, b0, b1 - 0.004, W * 0.82, 1.4, 2.1, '#2a2f36');
      truckBody(R, 'bulk', cargo, fill, b0, b1, W)();
    }]]);
    roadWheels(R, wf, W, 1.45, 'near', null);
    roadLamps(R, 0, W, 1.9, 2.6, { marker: 0.008, f0: b0, f1: b1, front: false, rear: k === n - 1 });
  }
  return { kind: 'truck', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

/**
 * Stable small int from a string and a number (same hash as sprites/vehicles.js).
 * @param {string} str @param {number} n
 */
/** Metro trains carry a line livery / metroLine (same test as sprites/vehicles.js). */
function isMetro(info) {
  return !!info && info.kind === 'train' && !!(info.metroLine || info.livery);
}

function hash2(str, n) {
  let h = n | 0;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
  h ^= h >>> 15;
  return ((Math.imul(h, 0x2c1b3c6d) ^ (h >>> 9)) >>> 0);
}

/**
 * Scene for one player vehicle segment (bus / trolley / tram / truck / loco / wagon), or null for
 * parts drawn elsewhere (ships, aircraft).
 * @param {'loco'|'wagon'|'bus'|'truck'} part
 * @param {number} dir travel direction bit
 * @param {string} cargo
 * @param {number} fill 0..1 (quantised to quarters)
 * @param {any} [info] owning vehicle (modelId, id, livery, roadType, ownerId)
 * @param {string} [gc] group livery colour '#rrggbb'
 * @param {number} [sec] articulated part index (segments of models with `parts`); the whole
 *   vehicle is drawn when omitted
 * @returns {object|null}
 */
export function vehicleScene(part, dir, cargo, fill, info, gc, sec, angleRad) {
  if (part !== 'bus' && part !== 'truck' && part !== 'loco' && part !== 'wagon') return null;
  const hasAng = typeof angleRad === 'number' && Number.isFinite(angleRad);
  const bin = angleToBin(resolveHeadingAngle(normDir(dir), hasAng ? angleRad : undefined));
  const useRot = hasAng && bin % 4 !== 0;
  const dd = hasAng && !useRot ? binToCardinalDir(bin) : normDir(dir);
  const mid = info && info.modelId ? info.modelId : '';
  const hv = hash2(mid || part, info && info.id !== undefined ? info.id : 0);
  const liv = info && info.colour && info.ownerId == null ? info.colour
    : info && info.livery && info.livery[0] === '#' ? info.livery
      : gc || (info && info.ownerId == null ? playerVehicleColour() || undefined : undefined);
  const q = Math.round(Math.max(0, Math.min(1, fill || 0)) * 4) / 4;
  if (!useRot) {
    if (part === 'loco' || part === 'wagon') {
      if (isMetro(info)) return metroScene(dd, liv, part === 'loco');
      if (part === 'loco') return engineScene(dd, ENGINE_FAMILY[mid] || 'diesel', hv % 2);
      return wagonScene(dd, cargo, q);
    }
    const ap = MODEL_BY_ID[mid] && MODEL_BY_ID[mid].parts && MODEL_BY_ID[mid].parts.length > 1 ? MODEL_BY_ID[mid].parts : null;
    const k = ap ? Math.max(0, Math.min(ap.length - 1, sec | 0)) : 0;
    const section = ap ? { k, n: ap.length, half: (ap[k].length || 0.5) / 2 } : undefined;
    if (part === 'bus') {
      if (info && info.roadType === 'tram') {
        return tramScene(dd, mid !== 'tram_horse', liv, TRAM_MODELS[mid] || TRAM_MODELS.tram_electric, section);
      }
      if (info && info.livery === 'trolley') return trolleyScene(dd, hv % 4);
      return busModelScene(dd, BUS_MODELS[mid] || BUS_MODELS.bus_city, hv % 4, liv, section);
    }
    const cab = CAB_COLORS[hv % CAB_COLORS.length];
    const body = truckBodyFor(mid, cargo);
    if (body === 'semi') return semiSectionScene(dd, section ? k : 0, section ? section.n : 2, section ? section.half : 0.25, cargo, q, cab);
    return truckScene(dd, body, cargo, q, cab, { ...(TRUCK_MODELS[mid] || {}), hv });
  }
  const ang = binToAngle(bin);
  const items = [];
  if (part === 'loco' || part === 'wagon') {
    if (isMetro(info)) {
      rotMetroItems(items, liv, part === 'loco', ang);
      return { kind: part, dir: dd, bin, ang, w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
    }
    if (part === 'loco') {
      rotEngineItems(items, ENGINE_FAMILY[mid] || 'diesel', hv % 2, ang);
      return { kind: 'loco', dir: dd, bin, ang, w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
    }
    rotWagonItems(items, cargo, q, ang);
    return { kind: 'wagon', dir: dd, bin, ang, w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
  }
  const ap = MODEL_BY_ID[mid] && MODEL_BY_ID[mid].parts && MODEL_BY_ID[mid].parts.length > 1 ? MODEL_BY_ID[mid].parts : null;
  const k = ap ? Math.max(0, Math.min(ap.length - 1, sec | 0)) : 0;
  const section = ap ? { k, n: ap.length, half: (ap[k].length || 0.5) / 2 } : undefined;
  if (part === 'bus') {
    if (info && info.roadType === 'tram') {
      const tramBody = liv && liv[0] === '#' ? liv : '#b91c1c';
      rotTramItems(items, TRAM_MODELS[mid] || TRAM_MODELS.tram_electric, tramBody, mid !== 'tram_horse', ang, section);
      return { kind: 'tram', dir: dd, bin, ang, w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
    }
    if (info && info.livery === 'trolley') {
      const [body, stripe] = BUS_LIVERIES[(hv % 4) % BUS_LIVERIES.length];
      rotTrolleyItems(items, body, stripe, ang);
      return { kind: 'bus', dir: dd, bin, ang, w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
    }
    const [body0, stripe] = BUS_LIVERIES[(hv % 4) % BUS_LIVERIES.length];
    rotBusItems(items, BUS_MODELS[mid] || BUS_MODELS.bus_city, liv || body0, stripe, ang, section);
    return { kind: 'bus', dir: dd, bin, ang, w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
  }
  const cab = CAB_COLORS[hv % CAB_COLORS.length];
  const body = truckBodyFor(mid, cargo);
  if (body === 'semi') {
    rotSemiSectionItems(items, section ? k : 0, section ? section.n : 2, section ? section.half : 0.25, cargo, q, cab, ang);
  } else {
    rotTruckItems(items, body, cargo, q, cab, { ...(TRUCK_MODELS[mid] || {}), hv }, ang);
  }
  return { kind: 'truck', dir: dd, bin, ang, w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

// ---------------------------------------------------------------------------------------------
// Rail vehicles (same geometry as sprites/trains.js: locos per engine family, wagons per cargo,
// metro cars) — vector twins with crisp outlines, soft shadow, bogies and lamps
// ---------------------------------------------------------------------------------------------

/** Engine families keyed by model id (same map as sprites/trains.js ENGINE_FAMILY). */
const ENGINE_FAMILY = {
  eng_puffer: 'steam_small',
  eng_ploddy_choo: 'steam_small',
  eng_powernaut_choo: 'steam_small',
  eng_mighty_choo: 'steam_small',
  eng_comet: 'steam_big',
  eng_thunder: 'diesel',
  eng_twin_thunder: 'diesel',
  eng_powernaut_diesel: 'diesel',
  eng_ploddy_diesel: 'diesel',
  eng_arrow: 'electric',
  eng_volt: 'electric',
  eng_spark: 'electric',
  eng_heavy_freight: 'electric',
  eng_metro_emu: 'electric',
  eng_bolt: 'hst',
  eng_shinkansen: 'hst',
  eng_mono_x2001: 'hst',
  eng_mono_z99: 'hst',
  eng_mono_z1: 'hst',
  eng_maglev_lev1: 'hst',
  eng_maglev_lev2: 'hst',
  eng_maglev_lev3: 'hst',
  eng_maglev_x: 'hst',
};
const BOGIE = '#262626';

/**
 * Flat panel on the visible long side (axis 'u': the +v face; axis 'v': the +u face), lit like
 * that vbox face. Rail details (stripes, windows, vents, doors) are drawn as these panels rather than
 * thin boxes: a box drawn inside a taller body paints its top face over the body.
 * @param {object[]} items @param {'u'|'v'} axis @param {number} a0 @param {number} a1 along-axis range
 * @param {number} w body half width @param {number} z0 @param {number} z1 @param {string} color
 */
function sidePanel(items, axis, a0, a1, w, z0, z1, color) {
  const b = w + 0.002;
  const pts = axis === 'u' ? [a0, b, z0, a1, b, z0, a1, b, z1, a0, b, z1] : [b, a0, z0, b, a1, z0, b, a1, z1, b, a0, z1];
  face(items, pts, shade(color, axis === 'u' ? 0.82 : 0.66), shade(color, 0.5), 0.35);
}

/** Glass window band on the long side with a lighter reflection line along its top. */
function sideGlass(items, axis, a0, a1, w, z0, z1) {
  sidePanel(items, axis, a0, a1, w, z0, z1, GLASS);
  sidePanel(items, axis, a0, a1, w, z1 - 0.45, z1, GLASS_TOP);
}

/**
 * Flat panel on an end face (sgn*end along the axis), drawn only when that end faces the viewer
 * (the +axis end); the far end is hidden behind the body.
 */
function endPanel(items, axis, sgn, end, b0, b1, z0, z1, color) {
  if (sgn < 0) return;
  const a = end + 0.002;
  const pts = axis === 'u' ? [a, b0, z0, a, b1, z0, a, b1, z1, a, b0, z1] : [b0, a, z0, b1, a, z0, b1, a, z1, b0, a, z1];
  face(items, pts, shade(color, axis === 'u' ? 0.66 : 0.82), shade(color, 0.5), 0.35);
}

/** Chassis, bogies with wheel sets and couplers common to every rail vehicle. */
function railChassis(items, axis, L, W) {
  softShadow(items, L + 0.015, W + 0.022);
  for (const a of [-L * 0.68, L * 0.68]) {
    vbox(items, axis, a - 0.045, a + 0.045, -W - 0.012, W + 0.012, 0, 1.6, '#111827', '#1f2937', '#05080d');
    vbox(items, axis, a - 0.055, a - 0.035, -W - 0.014, W + 0.014, 0, 1.8, '#0a0a0a', '#262626', '#000000');
    vbox(items, axis, a + 0.035, a + 0.055, -W - 0.014, W + 0.014, 0, 1.8, '#0a0a0a', '#262626', '#000000');
  }
  vbox(items, axis, -L, L, -W, W, 0.8, 2.8, BOGIE, '#333333', '#0d0d0d');
  vbox(items, axis, -L - 0.015, -L + 0.004, -0.02, 0.02, 1.2, 2.2, '#374151');
  vbox(items, axis, L - 0.004, L + 0.015, -0.02, 0.02, 1.2, 2.2, '#374151');
}

/** Head/tail lamps on both ends. */
function railLamps(items, axis, s, L, b0, b1, z0, z1) {
  for (const [sg, col, top] of [[s, '#fef9c3', z1], [-s, '#ef4444', z1 - 0.4]]) {
    endPanel(items, axis, sg, L, -b1, -b0, z0, top, col);
    endPanel(items, axis, sg, L, b0, b1, z0, top, col);
  }
}

/** Ordered along-axis span for a vehicle-local range [f0,f1] (−1 rear .. +1 front). */
const fspan = (s, L, f0, f1) => (s > 0 ? [f0 * L, f1 * L] : [-f1 * L, -f0 * L]);

// --- rail solids: convex prisms / lofts with automatic back-face culling and normal-based shading ---

/** View direction (towards the camera) in (u, v, z px) sprite-space coordinates. */
const RAIL_VIEW_Z = 2 * HALF_H;

/** Vehicle-local (along a, across b, height z) -> tile-space [u, v, z]. */
const railUV = (axis, a, b, z) => (axis === 'u' ? [a, b, z] : [b, a, z]);

/**
 * Draw the camera-facing faces of a convex solid. Each face is a list of [u,v,z] points; `c` is an
 * interior point used to orient the Newell normals outward. Faces are lit like vbox (top 1.12,
 * +v side 0.82, +u side 0.66) by blending on the normal; `opt.soft` strokes facets in their own
 * fill (curved surfaces), else a crisp edge one shade darker.
 */
function railSolid(items, faces, c, color, opt = {}) {
  for (const f of faces) {
    let nx = 0, ny = 0, nz = 0, mx = 0, my = 0, mz = 0;
    const n = f.length;
    for (let i = 0; i < n; i++) {
      const p = f[i], q = f[(i + 1) % n];
      nx += (p[1] - q[1]) * (p[2] + q[2]);
      ny += (p[2] - q[2]) * (p[0] + q[0]);
      nz += (p[0] - q[0]) * (p[1] + q[1]);
      mx += p[0]; my += p[1]; mz += p[2];
    }
    if (nx * (mx / n - c[0]) + ny * (my / n - c[1]) + nz * (mz / n - c[2]) < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const cu = nx, cv = ny, cz = nz * RAIL_VIEW_Z;
    if (cu + cv + cz <= 1e-9) continue;
    const pu = Math.max(0, cu), pv = Math.max(0, cv), pz = Math.max(0, cz);
    const neg = Math.max(0, -cu) + Math.max(0, -cv) + Math.max(0, -cz);
    let k = (0.66 * pu + 0.82 * pv + (opt.top || 1.12) * pz) / (pu + pv + pz) - 0.45 * neg / (pu + pv + pz);
    k = Math.max(0.42, k);
    const fill = shade(color, k);
    const pts = [];
    for (const p of f) pts.push(p[0], p[1], p[2]);
    if (opt.soft) face(items, pts, fill, opt.edge || fill, opt.edge ? 0.3 : 0.25);
    else face(items, pts, fill, opt.edge || shade(color, 0.5), opt.w || 0.5);
  }
}

/**
 * Loft between two cross-sections (same point count) placed by `pt(t, x, y)` at t0 and t1.
 * Section points [x, y] go round the outline in order; side faces + both caps are emitted.
 */
function railLoft(items, pt, t0, sec0, t1, sec1, color, opt) {
  const n = sec0.length;
  const P0 = sec0.map(([x, y]) => pt(t0, x, y)), P1 = sec1.map(([x, y]) => pt(t1, x, y));
  const faces = opt && opt.noCaps ? [] : [P0, P1];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push([P0[i], P1[i], P1[j], P0[j]]);
  }
  const c = [0, 0, 0];
  for (const p of [...P0, ...P1]) { c[0] += p[0] / (2 * n); c[1] += p[1] / (2 * n); c[2] += p[2] / (2 * n); }
  railSolid(items, faces, c, color, opt);
}

/** Prism (constant section) between t0 and t1. */
function railPrism(items, pt, t0, t1, sec, color, opt) { railLoft(items, pt, t0, sec, t1, sec, color, opt); }

/** Elliptic cross-section points [x, y] (n facets, rotated by `ph` facets). */
function railEll(xc, yc, rx, ry, n = 10, ph = 0.5) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = ((i + ph) / n) * Math.PI * 2;
    out.push([xc + rx * Math.cos(t), yc + ry * Math.sin(t)]);
  }
  return out;
}

/** Arched roof section: flat base at z0 across ±w, rising to z0+h along the centre line. */
function railArch(w, z0, h, n = 6) {
  const out = [[-w, z0]];
  for (let i = 0; i <= n; i++) {
    const t = Math.PI - (i / n) * Math.PI;
    out.push([w * Math.cos(t), z0 + h * Math.pow(Math.sin(t), 0.6)]);
  }
  out.push([w, z0]);
  return out;
}

/** Point mappers: extrude along the travel axis, across it, or vertically. */
const railAlong = (axis) => (t, b, z) => railUV(axis, t, b, z);
const railAcross = (axis) => (t, a, z) => railUV(axis, a, t, z);
const railUp = (axis) => (t, a, b) => railUV(axis, a, b, t);

/** Thin band options: soft facets, no end caps (a ring round a boiler / tank). */
const RAIL_RING = { soft: true, noCaps: true };

/** Horizontal cylinder along the travel axis (boilers, tanks, logs). */
function railCyl(items, axis, a0, a1, bc, zc, rb, rz, color, n = 10, opt = { soft: true, edge: shade(color, 0.78) }) {
  railPrism(items, railAlong(axis), a0, a1, railEll(bc, zc, rb, rz, n), color, opt);
}

/** Vertical round post (chimney, dome, fans, pantograph insulators). */
function railPost(items, axis, ac, bc, r, z0, z1, color, n = 8, r1) {
  railLoft(items, railUp(axis), z0, railEll(ac, bc, r, r, n), z1, railEll(ac, bc, r1 ?? r, r1 ?? r, n), color, { soft: true, edge: shade(color, 0.7) });
}

/** Flat polygon in the plane b = const (near side), points [a, z]. */
function railSideShape(items, axis, b, pts2, fill, stroke, w = 0.3) {
  const pts = [];
  for (const [a, z] of pts2) pts.push(...railUV(axis, a, b, z));
  face(items, pts, fill, stroke || shade(fill, 0.6), w);
}

/**
 * Wheel on the near (+b) side: an extruded disc (tyre thickness reads as the rim), a painted
 * centre and a bright hub; `spokes` adds a crank pin for coupling rods.
 */
function railWheel(items, axis, a, b, r, ra, centre = '#27303b', crank = false) {
  railPrism(items, railAcross(axis), b - 0.01, b + 0.006, railEll(a, r, ra, r, 12, 0), '#151a21', { soft: true, edge: '#0b0e12' });
  const disc = (k, kz) => railEll(a, r, ra * k, r * kz, 12, 0);
  railSideShape(items, axis, b + 0.0065, disc(0.8, 0.8), centre, shade(centre, 0.55), 0.3);
  railSideShape(items, axis, b + 0.007, disc(0.22, 0.22), '#cbd5e1', '#475569', 0.25);
  if (crank) railSideShape(items, axis, b + 0.0075, railEll(a - ra * 0.45, r * 0.75, ra * 0.16, r * 0.16, 6, 0), '#e5e7eb', '#475569', 0.2);
}

/** Thin bar (rods, pantograph arms) in the plane b = const from (a0,z0) to (a1,z1), t px thick. */
function railBar(items, axis, b, a0, z0, a1, z1, t, color) {
  railSideShape(items, axis, b, [[a0, z0 - t / 2], [a1, z1 - t / 2], [a1, z1 + t / 2], [a0, z0 + t / 2]], color, shade(color, 0.55), 0.2);
}

/** Flat panel on the +axis-facing end of a part whose near end sits at a. */
function railEndAt(items, axis, a, b0, b1, z0, z1, color, stroke) {
  const pts = [...railUV(axis, a + 0.002, b0, z0), ...railUV(axis, a + 0.002, b1, z0), ...railUV(axis, a + 0.002, b1, z1), ...railUV(axis, a + 0.002, b0, z1)];
  face(items, pts, shade(color, axis === 'u' ? 0.66 : 0.82), stroke || shade(color, 0.5), 0.3);
}

/** Window with a light reflection strip along its top, on the near side. */
function railWin(items, axis, a0, a1, w, z0, z1) {
  sidePanel(items, axis, a0, a1, w, z0, z1, GLASS);
  sidePanel(items, axis, a0 + (a1 - a0) * 0.12, a1, w + 0.001, z1 - Math.min(0.7, (z1 - z0) * 0.3), z1 - 0.15, '#6b8fb3');
}

/** Run a list of [a-key, draw] parts far-to-near (the +axis end is nearer the camera). */
function railByDepth(parts) {
  parts.sort((x, y) => x[0] - y[0]);
  for (const [, fn] of parts) fn();
}

/** Buffers + coupler on both ends of a rail vehicle at half length e. */
function railBuffers(items, axis, e, W, z = 2.6) {
  for (const sg of [-1, 1]) {
    for (const b of [-W * 0.62, W * 0.62]) railCyl(items, axis, sg > 0 ? e : -e - 0.022, sg > 0 ? e + 0.022 : -e, b, z, 0.014, 0.7, '#1f2937', 6, { soft: true, edge: '#0b0e12' });
  }
}

/** Flat polygon in the plane a = const (an end face), points [b, z]. */
function railEndShape(items, axis, a, pts2, fill, stroke, w = 0.3) {
  const pts = [];
  for (const [b, z] of pts2) pts.push(...railUV(axis, a, b, z));
  face(items, pts, fill, stroke || shade(fill, 0.6), w);
}

/** Steam livery picks per family (variant): [body, lining]. */
const RAIL_STEAM_SMALL = [['#1f6f43', '#e8c25a'], ['#7f1d1d', '#e8c25a'], ['#0f5f73', '#f1f5f9']];
const RAIL_STEAM_BIG = [['#1e4fb8', '#f1d27a'], ['#8f1d1d', '#f1d27a'], ['#14532d', '#f1d27a']];

/**
 * Steam tank engine (0-6-0T): running board, round boiler with bands, black smokebox with door,
 * chimney and brass dome, side tanks, cab with spectacle windows and arched roof, three big
 * driving wheels with coupling rod and front cylinders.
 */
function railSteamTank(items, axis, s, L, W, variant) {
  const [body, line] = RAIL_STEAM_SMALL[variant % RAIL_STEAM_SMALL.length];
  const A = (f) => s * f * L;
  const sp = (f0, f1) => fspan(s, L, f0, f1);
  softShadow(items, L + 0.015, W + 0.022);
  railBuffers(items, axis, L * 0.97, W, 2.6);
  vbox(items, axis, -L * 0.96, L * 0.96, -W * 0.62, W * 0.62, 0.9, 3.0, '#1b1f26', '#2a313b', '#07090c');
  // drivers: upper parts hidden behind the running board / tanks drawn after them
  const R = 2.35, RA = 0.064;
  for (const f of [0.52, 0.02, -0.48]) railWheel(items, axis, A(f), W * 0.9, R, RA, body, true);
  vbox(items, axis, -L * 0.98, L * 0.98, -W, W, 3.0, 3.7, '#20252d', '#3a424d', '#07090c');
  const zc = 6.9, rz = 3.2;
  railByDepth([
    [A(-0.64), () => {
      const [c0, c1] = sp(-0.98, -0.3);
      vbox(items, axis, c0, c1, -W, W, 3.7, 11.0, body, shade(body, 1.15));
      sidePanel(items, axis, c0 + 0.008, c1 - 0.008, W, 4.4, 4.8, line);
      railWin(items, axis, ...sp(-0.78, -0.5), W, 7.6, 10.0);
      railEndAt(items, axis, c1, -W * 0.8, -W * 0.18, 8.2, 10.2, GLASS);
      railEndAt(items, axis, c1, W * 0.18, W * 0.8, 8.2, 10.2, GLASS);
      railPrism(items, railAlong(axis), c0 - 0.008, c1 + 0.008, railArch(W * 1.08, 11.0, 1.3, 5), '#2b2f36');
    }],
    [A(0.2), () => {
      railCyl(items, axis, ...sp(-0.32, 0.74), 0, zc, W * 0.72, rz, body, 10);
      for (const f of [-0.02, 0.4]) { const a = A(f); railCyl(items, axis, a - 0.006, a + 0.006, 0, zc, W * 0.75, rz * 1.04, line, 10, RAIL_RING); }
      const [t0, t1] = sp(-0.3, 0.6);
      vbox(items, axis, t0, t1, -W, W, 3.7, 8.0, body, shade(body, 1.12));
      sidePanel(items, axis, t0 + 0.012, t1 - 0.012, W, 4.4, 7.3, shade(body, 0.92));
      sidePanel(items, axis, t0 + 0.012, t1 - 0.012, W + 0.001, 7.1, 7.35, line);
      sidePanel(items, axis, t0 + 0.012, t1 - 0.012, W + 0.001, 4.4, 4.65, line);
      railPost(items, axis, A(0.12), 0, 0.03, zc + rz - 0.4, zc + rz + 2.0, '#c99a2e', 8, 0.024);
    }],
    [A(0.86), () => {
      const [m0, m1] = sp(0.74, 0.98);
      railCyl(items, axis, m0, m1, 0, zc, W * 0.76, rz * 1.06, '#24282e', 10, { soft: true, edge: '#0b0d10' });
      if (s > 0) {
        railEndShape(items, axis, m1 + 0.003, railEll(0, zc, W * 0.55, rz * 0.8, 10), '#2f343b', '#0b0d10');
        railEndShape(items, axis, m1 + 0.004, railEll(0, zc, W * 0.08, rz * 0.12, 6), '#cbd5e1', '#475569');
      }
      railPost(items, axis, A(0.86), 0, 0.022, zc + rz - 0.5, zc + rz + 4.6, '#1a1d22', 8);
      railPost(items, axis, A(0.86), 0, 0.032, zc + rz + 4.0, zc + rz + 4.9, '#2a2e35', 8);
      // buffer beam
      const e = s > 0 ? L * 0.96 : -L;
      vbox(items, axis, e, e + 0.012 + (s > 0 ? 0 : 0.01), -W, W, 1.6, 3.4, '#b91c1c', '#dc2626');
    }],
  ]);
  // cylinder, piston rod and coupling rod on the near side
  railCyl(items, axis, ...sp(0.7, 0.94), W * 0.92, 3.0, 0.022, 1.4, '#2a2f36', 8);
  railBar(items, axis, W * 0.9 + 0.012, A(0.52), R * 0.75, A(-0.48), R * 0.75, 0.55, '#d4d9e0');
  railBar(items, axis, W * 0.9 + 0.012, A(0.78), 3.0, A(0.52), R * 0.75, 0.45, '#aab2bd');
  // lamps: one headlamp over the buffer beam, red tail on the bunker
  if (s > 0) railEndShape(items, axis, L * 0.98, railEll(0, 4.6, 0.018, 0.7, 6), '#fef9c3', '#a16207');
  else railEndShape(items, axis, L * 0.99, railEll(0, 9.2, 0.016, 0.6, 6), '#ef4444', '#7f1d1d');
}

/**
 * Express tender engine (4-4-0 with tender): pony truck, two big drivers with splasher-height
 * valance, coupling rods, long boiler with bands, smokebox door, chimney, dome and safety valve,
 * cab with windows and roof, six-wheel tender heaped with coal.
 */
function railSteamTender(items, axis, s, L, W, variant) {
  const [body, line] = RAIL_STEAM_BIG[variant % RAIL_STEAM_BIG.length];
  const A = (f) => s * f * L;
  const sp = (f0, f1) => fspan(s, L, f0, f1);
  softShadow(items, L + 0.02, W + 0.022);
  railBuffers(items, axis, L * 0.97, W, 2.6);
  vbox(items, axis, ...sp(-0.98, 0.96), -W * 0.6, W * 0.6, 0.9, 3.2, '#1b1f26', '#2a313b', '#07090c');
  const zc = 7.8, rz = 3.1, R = 2.7, RA = 0.066;
  railByDepth([
    [A(-0.68), () => {
      const [t0, t1] = sp(-0.99, -0.4);
      for (const f of [-0.52, -0.7, -0.88]) railWheel(items, axis, A(f), W * 0.86, 1.5, 0.036, '#2a313b');
      vbox(items, axis, t0, t1, -W, W, 2.9, 9.2, body, shade(body, 1.1));
      sidePanel(items, axis, t0 + 0.01, t1 - 0.01, W, 3.6, 8.5, shade(body, 0.93));
      sidePanel(items, axis, t0 + 0.01, t1 - 0.01, W + 0.001, 8.3, 8.55, line);
      sidePanel(items, axis, t0 + 0.01, t1 - 0.01, W + 0.001, 3.6, 3.85, line);
      vbox(items, axis, t0 - 0.004, t1 + 0.004, -W * 1.02, W * 1.02, 9.2, 9.7, shade(body, 0.7), shade(body, 0.95));
      railPrism(items, railAlong(axis), t0 + 0.02, t1 - 0.02, railArch(W * 0.86, 9.7, 1.8, 4), '#1c1c1f', { top: 1.5 });
    }],
    [A(-0.2), () => {
      const [c0, c1] = sp(-0.36, -0.02);
      vbox(items, axis, c0, c1, -W, W, 4.0, 12.0, body, shade(body, 1.15));
      sidePanel(items, axis, c0 + 0.006, c1 - 0.006, W, 4.6, 4.85, line);
      railWin(items, axis, ...sp(-0.3, -0.08), W, 8.4, 10.8);
      railEndAt(items, axis, c1, -W * 0.82, -W * 0.22, 9.0, 11.0, GLASS);
      railEndAt(items, axis, c1, W * 0.22, W * 0.82, 9.0, 11.0, GLASS);
      railPrism(items, railAlong(axis), c0 - 0.012, c1 + 0.006, railArch(W * 1.1, 12.0, 1.1, 5), '#2b2f36');
    }],
    [A(0.36), () => {
      vbox(items, axis, ...sp(-0.02, 0.98), -W, W, 3.6, 4.1, '#20252d', '#3a424d', '#07090c');
      railCyl(items, axis, ...sp(-0.02, 0.76), 0, zc, W * 0.7, rz, body, 10);
      for (const f of [0.18, 0.5]) { const a = A(f); railCyl(items, axis, a - 0.006, a + 0.006, 0, zc, W * 0.73, rz * 1.04, line, 10, RAIL_RING); }
      railPost(items, axis, A(0.34), 0, 0.03, zc + rz - 0.4, zc + rz + 1.8, '#c99a2e', 8, 0.023);
      railPost(items, axis, A(0.06), 0, 0.016, zc + rz - 0.3, zc + rz + 1.4, '#c99a2e', 6);
    }],
    [A(0.87), () => {
      const [m0, m1] = sp(0.76, 0.97);
      railCyl(items, axis, m0, m1, 0, zc, W * 0.74, rz * 1.06, '#24282e', 10, { soft: true, edge: '#0b0d10' });
      if (s > 0) {
        railEndShape(items, axis, m1 + 0.003, railEll(0, zc, W * 0.54, rz * 0.8, 10), '#2f343b', '#0b0d10');
        railEndShape(items, axis, m1 + 0.004, railEll(0, zc, W * 0.08, rz * 0.12, 6), '#cbd5e1', '#475569');
      }
      railPost(items, axis, A(0.87), 0, 0.022, zc + rz - 0.5, zc + rz + 3.4, '#1a1d22', 8, 0.026);
      railPost(items, axis, A(0.87), 0, 0.03, zc + rz + 2.8, zc + rz + 3.6, '#2a2e35', 8);
      const e = s > 0 ? L * 0.95 : -L * 0.98;
      vbox(items, axis, e, e + 0.012 + (s > 0 ? 0.004 : 0), -W, W, 1.8, 3.6, '#b91c1c', '#dc2626');
    }],
  ]);
  // running gear on the near side: pony truck, two drivers, cylinder, rods, valance
  railWheel(items, axis, A(0.8), W * 0.86, 1.5, 0.036, '#2a313b');
  for (const f of [0.42, -0.08]) railWheel(items, axis, A(f), W * 0.9, R, RA, '#7f1d1d', true);
  sidePanel(items, axis, ...sp(-0.36, 0.98), W + 0.008, 3.4, 4.1, '#2a2f36');
  railCyl(items, axis, ...sp(0.62, 0.9), W * 0.95, 3.1, 0.024, 1.5, '#2a2f36', 8);
  railBar(items, axis, W * 0.9 + 0.012, A(0.42), R * 0.72, A(-0.08), R * 0.72, 0.6, '#d4d9e0');
  railBar(items, axis, W * 0.9 + 0.012, A(0.7), 3.1, A(0.42), R * 0.72, 0.45, '#aab2bd');
  if (s > 0) railEndShape(items, axis, L * 0.97, railEll(0, 4.8, 0.018, 0.7, 6), '#fef9c3', '#a16207');
  else railEndShape(items, axis, L * 1.0, railEll(W * 0.5, 4.6, 0.014, 0.6, 6), '#ef4444', '#7f1d1d');
}

/** Diesel liveries: [body, stripe, roof]. */
const RAIL_DIESEL = [['#b91c1c', '#f8e16c', '#4b5563'], ['#1d4ed8', '#f8fafc', '#475569'], ['#2f6b3a', '#f2c230', '#4b5563']];

/** Roof fan: dark ring with a grille disc on a horizontal top plane. */
function railFan(items, axis, a, z, r) {
  const ring = railEll(a, 0, r, r, 10).map(([x, y]) => railUV(axis, x, y, z + 0.05)).flat();
  face(items, ring, '#2b3038', '#11151a', 0.3);
  const hub = railEll(a, 0, r * 0.62, r * 0.62, 8).map(([x, y]) => railUV(axis, x, y, z + 0.1)).flat();
  face(items, hub, '#4b5563', '#1f2937', 0.25);
}

/**
 * Hood-unit diesel: walkway with handrail, long hood with louvre grilles and roof fans + exhaust,
 * tall cab with wrap windows and an overhanging roof, short nose with headlight, three-axle bogies.
 */
function railDiesel(items, axis, s, L, W, variant) {
  const [body, stripe, roof] = RAIL_DIESEL[variant % RAIL_DIESEL.length];
  const A = (f) => s * f * L;
  const sp = (f0, f1) => fspan(s, L, f0, f1);
  railChassis(items, axis, L, W);
  vbox(items, axis, -L, L, -W, W, 2.8, 3.6, '#2a2f36', '#596270', '#0b0e12');
  sidePanel(items, axis, -L * 0.98, L * 0.98, W, 2.9, 3.5, stripe);
  const hw = W * 0.74;
  railByDepth([
    [A(-0.3), () => {
      const [h0, h1] = sp(-0.97, 0.38);
      vbox(items, axis, h0, h1, -hw, hw, 3.6, 9.8, body, shade(body, 1.12));
      for (let i = 0; i < 5; i++) {
        const [g0, g1] = sp(-0.9 + i * 0.25, -0.74 + i * 0.25);
        sidePanel(items, axis, g0, g1, hw, 5.6, 8.8, shade(body, 0.62));
        for (const k of [0.25, 0.5, 0.75]) sidePanel(items, axis, g0 + (g1 - g0) * k - 0.002, g0 + (g1 - g0) * k + 0.002, hw + 0.001, 5.8, 8.6, shade(body, 1.25));
      }
      sidePanel(items, axis, h0 + 0.004, h1 - 0.004, hw + 0.002, 4.2, 4.8, stripe);
      for (const f of [-0.72, -0.36]) railFan(items, axis, A(f), 9.8, 0.042);
      railPost(items, axis, A(0.12), 0, 0.016, 9.6, 11.2, '#1f2329', 6);
    }],
    [A(0.58), () => {
      const [c0, c1] = sp(0.38, 0.76);
      vbox(items, axis, c0, c1, -W, W, 3.6, 12.2, body, shade(body, 1.12));
      sidePanel(items, axis, c0 + 0.003, c1 - 0.003, W, 4.2, 4.8, stripe);
      railWin(items, axis, ...sp(0.46, 0.7), W, 8.6, 11.2);
      railEndAt(items, axis, c1, -W * 0.86, -W * 0.06, 8.6, 11.4, GLASS);
      railEndAt(items, axis, c1, W * 0.06, W * 0.86, 8.6, 11.4, GLASS);
      vbox(items, axis, c0 - 0.006, c1 + 0.006, -W * 1.04, W * 1.04, 12.2, 12.8, roof, shade(roof, 1.25));
      railPost(items, axis, A(0.56), -W * 0.4, 0.008, 12.8, 14.0, '#cbd5e1', 4);
    }],
    [A(0.88), () => {
      const [n0, n1] = sp(0.76, 0.99);
      vbox(items, axis, n0, n1, -W * 0.7, W * 0.7, 3.6, 8.4, body, shade(body, 1.12));
      sidePanel(items, axis, n0 + 0.002, n1 - 0.002, W * 0.7 + 0.001, 4.2, 4.8, stripe);
      if (s > 0) {
        railEndAt(items, axis, n1, -W * 0.5, W * 0.5, 3.8, 5.2, stripe);
        railEndShape(items, axis, n1 + 0.004, railEll(0, 7.0, 0.02, 0.8, 8), '#fef9c3', '#a16207');
      }
    }],
  ]);
  // handrail along the walkway (near side)
  railBar(items, axis, W + 0.004, A(-0.95), 6.2, A(0.36), 6.2, 0.35, '#e5e7eb');
  for (const f of [-0.95, -0.3, 0.36]) railBar(items, axis, W + 0.004, A(f), 3.6, A(f), 6.2, 0.35, '#e5e7eb');
  if (s < 0) for (const b of [-W * 0.5, W * 0.5]) railEndShape(items, axis, L * 0.97 + 0.004, railEll(b, 5.0, 0.012, 0.6, 6), '#ef4444', '#7f1d1d');
}

/** Electric liveries: [body, band, roof]. */
const RAIL_ELECTRIC = [['#1f6f43', '#f2c230', '#6b7280'], ['#1e4fb8', '#f8fafc', '#6b7280'], ['#8f1d1d', '#f8fafc', '#6b7280']];

/** One single-arm pantograph on the roof at a, raised to the contact wire. */
function railPantograph(items, axis, a, sg, z) {
  for (const b of [-0.035, 0.035]) railPost(items, axis, a, b, 0.008, z, z + 1.0, '#e5e7eb', 4);
  vbox(items, axis, a - 0.03, a + 0.03, -0.045, 0.045, z + 1.0, z + 1.4, '#374151', '#4b5563');
  const k = a + sg * 0.045, h = a - sg * 0.012;
  for (const b of [-0.03, 0.03]) {
    railBar(items, axis, b, a - sg * 0.02, z + 1.4, k, z + 4.0, 0.45, '#1f2937');
    railBar(items, axis, b, k, z + 4.0, h, z + 6.6, 0.4, '#1f2937');
  }
  vbox(items, axis, h - 0.008, h + 0.008, -0.07, 0.07, z + 6.4, z + 6.9, '#9ca3af', '#d1d5db', '#1f2937');
}

/**
 * Boxcab electric: full-width body with cab windows at both ends, side doors, louvred machine-room
 * grilles, livery band, roof equipment and two raised single-arm pantographs.
 */
function railElectric(items, axis, s, L, W, variant) {
  const [body, band, roof] = RAIL_ELECTRIC[variant % RAIL_ELECTRIC.length];
  const sp = (f0, f1) => fspan(s, L, f0, f1);
  railChassis(items, axis, L, W);
  vbox(items, axis, -L, L, -W, W, 2.8, 12.2, body, shade(body, 1.1));
  sidePanel(items, axis, -L, L, W, 2.8, 3.8, shade(body, 0.6));
  sidePanel(items, axis, -L, L, W + 0.001, 4.6, 5.4, band);
  for (const [f0, f1] of [[0.74, 0.94], [-0.94, -0.74]]) railWin(items, axis, ...sp(f0, f1), W, 8.6, 10.8);
  for (const [f0, f1] of [[0.52, 0.66], [-0.66, -0.52]]) {
    const [d0, d1] = sp(f0, f1);
    sidePanel(items, axis, d0, d1, W, 5.8, 11.0, shade(body, 0.9));
    railWin(items, axis, d0 + 0.006, d1 - 0.006, W + 0.001, 9.0, 10.6);
  }
  for (let i = 0; i < 4; i++) {
    const a = -L * 0.4 + i * L * 0.27;
    sidePanel(items, axis, a - L * 0.1, a + L * 0.1, W, 7.2, 10.8, '#3b4451');
    for (const k of [-0.05, 0, 0.05]) sidePanel(items, axis, a + k * L - 0.002, a + k * L + 0.002, W + 0.001, 7.4, 10.6, '#7b8594');
  }
  // visible end: twin windscreens, band, lamps
  railEndAt(items, axis, L, -W * 0.86, -W * 0.08, 8.4, 11.0, GLASS);
  railEndAt(items, axis, L, W * 0.08, W * 0.86, 8.4, 11.0, GLASS);
  railEndAt(items, axis, L, -W, W, 4.6, 5.4, band);
  for (const b of [-W * 0.6, W * 0.6]) railEndShape(items, axis, L + 0.004, railEll(b, 6.6, 0.011, 0.55, 6), s > 0 ? '#fef9c3' : '#ef4444', s > 0 ? '#a16207' : '#7f1d1d');
  // roof: rounded cover, equipment and pantographs
  railPrism(items, railAlong(axis), -L, L, railArch(W, 12.2, 0.9, 5), roof);
  vbox(items, axis, -L * 0.22, L * 0.22, -W * 0.5, W * 0.5, 12.9, 13.9, '#4b5563', '#6b7280');
  railPantograph(items, axis, -L * 0.6, -1, 13.0);
  railPantograph(items, axis, L * 0.6, 1, 13.0);
}

/**
 * HST power car: long white body with a dark window band and livery stripe, a lofted wedge nose
 * (yellow) with a raked windscreen and headlights, roof grilles, and a flat tail with a gangway.
 */
function railHst(items, axis, s, L, W, variant) {
  const sp = (f0, f1) => fspan(s, L, f0, f1);
  const band = ['#1e3a8a', '#b91c1c'][variant % 2];
  railChassis(items, axis, L * 0.94, W * 0.95);
  const [b0, b1] = sp(-1, 0.46);
  const draw = [];
  draw.push([s * -0.27 * L, () => {
    vbox(items, axis, b0, b1, -W, W, 2.8, 11.0, '#f1f5f9', '#e2e8f0');
    sidePanel(items, axis, b0, b1, W, 2.8, 4.4, '#334155');
    sidePanel(items, axis, b0, b1, W + 0.001, 6.4, 8.6, band);
    railWin(items, axis, ...sp(0.18, 0.4), W + 0.002, 7.0, 8.4);
    for (let i = 0; i < 3; i++) { const [g0, g1] = sp(-0.86 + i * 0.3, -0.66 + i * 0.3); sidePanel(items, axis, g0, g1, W + 0.002, 7.0, 8.2, '#475569'); }
    railPrism(items, railAlong(axis), b0, b1, railArch(W, 11.0, 0.9, 5), '#cbd5e1');
    if (s < 0) { railEndAt(items, axis, b1, -W * 0.35, W * 0.35, 3.2, 10.2, '#334155'); }
  }]);
  draw.push([s * 0.73 * L, () => {
    const pt = railAlong(axis);
    const sec0 = [[-W, 2.8], [W, 2.8], [W, 11.0], [W * 0.6, 11.7], [-W * 0.6, 11.7], [-W, 11.0]];
    const sec1 = [[-W * 0.55, 2.8], [W * 0.55, 2.8], [W * 0.55, 4.6], [W * 0.3, 5.6], [-W * 0.3, 5.6], [-W * 0.55, 4.6]];
    if (s > 0) railLoft(items, pt, b1, sec0, L, sec1, '#f1f5f9');
    else railLoft(items, pt, -L, sec1, b0, sec0, '#f1f5f9');
    const lerp = (t, p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const along = (t) => (s > 0 ? b1 + (L - b1) * t : b0 + (-L - b0) * t);
    // windscreen: on the sloped top between the shoulder edges
    const ws = [];
    for (const [t, side] of [[0.18, -1], [0.18, 1], [0.5, 1], [0.5, -1]]) {
      const p = lerp(t, sec0[side > 0 ? 3 : 4], sec1[side > 0 ? 3 : 4]);
      ws.push(...railUV(axis, along(t), p[0] * 1.05, p[1] + 0.12));
    }
    if (s > 0) face(items, ws, GLASS, '#0e1722', 0.3);
    // near-side nose flank in yellow
    const fl = [];
    for (const [t, z0] of [[0.3, 2.9], [1, 2.9], [1, 4.5], [0.3, 7.2]]) {
      const p = lerp(t, sec0[2], sec1[2]);
      fl.push(...railUV(axis, along(t), p[0] + 0.002, z0));
    }
    face(items, fl, shade('#facc15', 0.82), '#a16207', 0.3);
    if (s > 0) {
      railEndAt(items, axis, L, -W * 0.55, W * 0.55, 2.8, 4.6, '#facc15', '#a16207');
      for (const b of [-W * 0.36, W * 0.36]) railEndShape(items, axis, L + 0.004, railEll(b, 3.8, 0.012, 0.5, 6), '#fef9c3', '#a16207');
    }
  }]);
  railByDepth(draw);
}

/** Visible-end gangway (rubber bellows + door) on coaches, vans and metro cars. */
function railGangway(items, axis, L, W, z0, z1, body) {
  railEndAt(items, axis, L, -W * 0.42, W * 0.42, z0, z1, '#22272e', '#0b0d10');
  railEndAt(items, axis, L + 0.001, -W * 0.26, W * 0.26, z0 + 0.6, z1 - 0.8, shade(body, 0.8));
  railEndAt(items, axis, L + 0.002, -W * 0.18, W * 0.18, z1 - 3.4, z1 - 1.4, GLASS);
}

/** Open-hopper / covered-hopper side profile (a, z): straight top, sloping discharge ends. */
function railHopperSec(L, zTop, zKnee, zBot, k) {
  return [[-L, zTop], [L, zTop], [L, zKnee], [L * k, zBot], [-L * k, zBot], [-L, zKnee]];
}

/** Cargo heap in an open wagon: a ridge lofted from both ends; height h above the rim zt. */
function railHeap(items, axis, L, W, zt, h, color) {
  const pt = railAlong(axis);
  const low = [[-W * 0.86, zt], [W * 0.86, zt], [W * 0.5, zt + h * 0.35], [-W * 0.5, zt + h * 0.35]];
  const high = [[-W * 0.86, zt], [W * 0.86, zt], [W * 0.28, zt + h], [-W * 0.28, zt + h]];
  const opt = { edge: shade(color, 0.6), w: 0.3 };
  railLoft(items, pt, -L * 0.9, low, -L * 0.45, high, color, opt);
  railPrism(items, pt, -L * 0.45, L * 0.45, high, color, opt);
  railLoft(items, pt, L * 0.45, high, L * 0.9, low, color, opt);
}

/** Coach / van body with an arched roof: returns nothing, draws body + roof. */
function railVanBody(items, axis, L, W, z0, z1, body, roof, rh = 1.1) {
  vbox(items, axis, -L, L, -W, W, z0, z1, body, shade(body, 1.1));
  railPrism(items, railAlong(axis), -L - 0.004, L + 0.004, railArch(W * 1.04, z1, rh, 5), roof);
}

/**
 * Locomotive scene (same footprint as drawEngine in sprites/trains.js): steam tank engine, steam
 * tender engine, hood-unit diesel, boxcab electric with pantographs, streamlined HST power car.
 * @param {number} dir
 * @param {string} family steam_small | steam_big | diesel | electric | hst
 * @param {number} variant livery variant
 */
export function engineScene(dir, family, variant) {
  const { axis, s } = orient(normDir(dir));
  const items = [];
  const L = 0.23, W = 0.076;
  if (family === 'steam_small') railSteamTank(items, axis, s, L, W, variant);
  else if (family === 'steam_big') railSteamTender(items, axis, s, L, W, variant);
  else if (family === 'electric') railElectric(items, axis, s, L, W, variant);
  else if (family === 'hst') railHst(items, axis, s, L, W, variant);
  else railDiesel(items, axis, s, L, W, variant);
  return { kind: 'loco', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

/**
 * Metro car (81-717 style): blue body with the line-colour stripe, four double doors with
 * windows, window bays between them, arched roof, gangway end; the lead car adds a driver's cab
 * (windscreen, headlights, cab side window).
 * @param {number} dir @param {string} [line] '#rrggbb' line colour @param {boolean} [isEngine]
 */
export function metroScene(dir, line, isEngine) {
  const { axis, s } = orient(normDir(dir));
  const items = [];
  const L = 0.23, W = 0.068;
  railChassis(items, axis, L, W);
  const body = '#2a5bb5';
  const stripe = line && /^#[0-9a-fA-F]{6}$/.test(line) ? line : '#dc2626';
  const sp = (f0, f1) => fspan(s, L, f0, f1);
  railVanBody(items, axis, L, W, 2.6, 10.8, body, '#a3adba', 1.0);
  sidePanel(items, axis, -L, L, W, 2.6, 3.4, '#1e3a8a');
  sidePanel(items, axis, -L, L, W + 0.001, 3.6, 4.6, stripe);
  sidePanel(items, axis, -L, L, W + 0.001, 5.4, 5.8, '#e2e8f0');
  const doors = [-0.66, -0.22, 0.22, 0.66];
  for (const f of doors) {
    const [d0, d1] = sp(f - 0.085, f + 0.085);
    sidePanel(items, axis, d0, d1, W + 0.002, 3.0, 10.0, '#c7d2e0');
    railWin(items, axis, d0 + 0.004, (d0 + d1) / 2 - 0.002, W + 0.003, 6.4, 9.4);
    railWin(items, axis, (d0 + d1) / 2 + 0.002, d1 - 0.004, W + 0.003, 6.4, 9.4);
  }
  const bays = [[-0.54, -0.34], [-0.1, 0.1], [0.34, 0.54], [-0.94, -0.78]];
  bays.push(isEngine ? [0.8, 0.9] : [0.78, 0.94]);
  for (const [f0, f1] of bays) railWin(items, axis, ...sp(f0, f1), W + 0.002, 6.6, 9.4);
  if (isEngine) {
    const [n0, n1] = sp(0.92, 1);
    sidePanel(items, axis, n0, n1, W + 0.002, 3.0, 10.0, '#1e3a8a');
  }
  if (isEngine && s > 0) {
    railEndAt(items, axis, L, -W, W, 2.6, 10.8, '#1e3a8a');
    railEndAt(items, axis, L + 0.001, -W * 0.9, W * 0.9, 6.4, 9.8, GLASS);
    railEndAt(items, axis, L + 0.002, -W * 0.8, W * 0.2, 8.8, 9.5, '#6b8fb3');
    railEndAt(items, axis, L + 0.001, -W, W, 3.6, 4.6, stripe);
    for (const b of [-W * 0.6, W * 0.6]) railEndShape(items, axis, L + 0.004, railEll(b, 5.4, 0.012, 0.55, 6), '#fef9c3', '#a16207');
    railEndAt(items, axis, L + 0.002, -W * 0.3, W * 0.3, 10.0, 10.6, '#111827');
  } else {
    railGangway(items, axis, L, W, 3.0, 9.8, body);
  }
  return { kind: isEngine ? 'loco' : 'wagon', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

/**
 * Wagon by cargo (same footprint as drawWagon): passenger coach, mail van, tank wagon, stake wagon
 * with logs (WOOD), coil carrier (STEL), slatted cattle van, boxcar (GOOD), covered grain hopper,
 * open hopper with a cargo heap (coal / ore / other bulk). Load follows fill (quarters).
 * @param {number} dir @param {string} cargo @param {number} fill 0..1
 */
export function wagonScene(dir, cargo, fill) {
  const { axis } = orient(normDir(dir));
  const items = [];
  const L = 0.225, W = 0.074;
  const q = Math.max(0, Math.min(1, fill || 0));
  railChassis(items, axis, L, W);
  if (cargo === 'PASS') {
    const body = '#1f6f43';
    railVanBody(items, axis, L, W, 2.8, 10.4, body, '#545c66', 1.2);
    sidePanel(items, axis, -L, L, W, 2.8, 4.0, shade(body, 0.75));
    sidePanel(items, axis, -L, L, W + 0.001, 9.0, 9.35, '#e8c25a');
    sidePanel(items, axis, -L, L, W + 0.001, 4.6, 4.95, '#e8c25a');
    for (const a of [-L * 0.93, L * 0.79]) {
      sidePanel(items, axis, a, a + L * 0.14, W + 0.001, 3.2, 9.6, shade(body, 1.12));
      railWin(items, axis, a + L * 0.03, a + L * 0.11, W + 0.002, 7.0, 8.8);
    }
    for (let i = 0; i < 6; i++) {
      const a = -L * 0.7 + i * L * 0.25;
      railWin(items, axis, a, a + L * 0.18, W + 0.001, 6.2, 8.6);
    }
    railGangway(items, axis, L, W, 3.2, 10.0, body);
  } else if (cargo === 'MAIL') {
    const body = '#b91c1c';
    railVanBody(items, axis, L, W, 2.8, 10.4, body, '#3f444c', 1.1);
    sidePanel(items, axis, -L, L, W, 2.8, 3.8, '#1f2329');
    sidePanel(items, axis, -L, L, W + 0.001, 4.4, 4.8, '#f2c230');
    sidePanel(items, axis, -L * 0.26, L * 0.26, W + 0.001, 3.6, 9.6, shade(body, 0.85));
    sidePanel(items, axis, -0.002, 0.002, W + 0.002, 3.6, 9.6, shade(body, 0.55));
    sidePanel(items, axis, -L * 0.3, L * 0.3, W + 0.002, 9.8, 10.1, '#9ca3af');
    sidePanel(items, axis, -L * 0.16, -L * 0.06, W + 0.002, 6.4, 6.9, '#f2c230');
    for (const a of [-L * 0.85, -L * 0.62, L * 0.44, L * 0.67]) railWin(items, axis, a, a + L * 0.16, W + 0.001, 7.0, 8.8);
    railGangway(items, axis, L, W, 3.2, 10.0, body);
  } else if (cargo === 'OIL') {
    const tank = '#d6dce4';
    vbox(items, axis, -L, L, -W * 0.72, W * 0.72, 2.8, 3.6, '#2a2f36', '#3f4650');
    for (const a of [-L * 0.55, L * 0.55]) vbox(items, axis, a - 0.012, a + 0.012, -W * 0.8, W * 0.8, 3.6, 4.6, '#2a2f36', '#3f4650');
    railCyl(items, axis, -L * 0.95, L * 0.95, 0, 7.2, W * 0.86, 3.4, tank, 12);
    for (const a of [-L * 0.55, L * 0.55]) railCyl(items, axis, a - 0.006, a + 0.006, 0, 7.2, W * 0.89, 3.5, '#4b5563', 12, RAIL_RING);
    railEndShape(items, axis, L * 0.95 + 0.002, railEll(0, 7.2, W * 0.3, 1.1, 8), '#e85d04', '#7c2d12');
    railPost(items, axis, 0, 0, 0.04, 10.0, 11.6, '#9aa4b1', 8, 0.034);
    railBar(items, axis, W * 0.9, -0.02, 4.0, -0.02, 10.0, 0.35, '#475569');
    railBar(items, axis, W * 0.9, 0.02, 4.0, 0.02, 10.0, 0.35, '#475569');
  } else if (cargo === 'WOOD') {
    const deck = '#5b4636';
    vbox(items, axis, -L, L, -W, W, 2.8, 3.7, deck, shade(deck, 1.2));
    const stakes = [-L * 0.86, -L * 0.3, L * 0.3, L * 0.86];
    for (const a of stakes) vbox(items, axis, a - 0.006, a + 0.006, -W - 0.004, -W + 0.006, 3.7, 8.6, '#3b2f26');
    const c = cargoColor('WOOD') === '#9ca3af' ? '#8b5a2b' : cargoColor('WOOD');
    const n = Math.ceil(q * 6 - 1e-9);
    const logs = [[-0.62, 0], [0, 0], [0.62, 0], [-0.31, 1], [0.31, 1], [0, 2]].slice(0, n);
    const r = W * 0.33, rz = 1.2;
    for (const [bf, row] of logs) {
      const b = bf * W, zc = 3.7 + rz + row * rz * 1.75;
      railCyl(items, axis, -L * 0.92, L * 0.92, b, zc, r, rz, c, 7, { soft: true, edge: shade(c, 0.6) });
      railEndShape(items, axis, L * 0.92 + 0.002, railEll(b, zc, r * 0.8, rz * 0.8, 7), '#d9b382', '#7a5230', 0.25);
    }
    for (const a of stakes) vbox(items, axis, a - 0.006, a + 0.006, W - 0.006, W + 0.004, 3.7, 8.6, '#3b2f26', '#57463a');
  } else if (cargo === 'STEL') {
    const deck = '#3f4650';
    vbox(items, axis, -L, L, -W, W, 2.8, 3.8, deck, shade(deck, 1.25));
    sidePanel(items, axis, -L, L, W + 0.001, 3.0, 3.5, '#f2c230');
    const c = cargoColor('STEL') === '#9ca3af' ? '#8b95a5' : cargoColor('STEL');
    const n = Math.ceil(q * 3 - 1e-9);
    for (const f of [-0.6, 0, 0.6]) vbox(items, axis, f * L - 0.03, f * L + 0.03, -W * 0.7, W * 0.7, 3.8, 4.4, '#2a2f36', '#4b5563');
    for (const f of [-0.6, 0, 0.6].slice(0, n)) {
      const a = f * L, rz = 2.5, ra = 0.05;
      railPrism(items, railAcross(axis), -W * 0.72, W * 0.72, railEll(a, 4.2 + rz, ra, rz, 12), c, { soft: true, edge: shade(c, 0.7) });
      railSideShape(items, axis, W * 0.72 + 0.002, railEll(a, 4.2 + rz, ra * 0.4, rz * 0.4, 10), '#2a2f36', '#11151a', 0.25);
      railSideShape(items, axis, W * 0.72 + 0.002, railEll(a, 4.2 + rz, ra * 0.75, rz * 0.75, 12).slice(0, 7), shade(c, 1.15), shade(c, 0.7), 0.2);
    }
    for (const a of [-L * 0.95, L * 0.95]) vbox(items, axis, a - 0.008, a + 0.008, -W * 0.9, W * 0.9, 3.8, 6.4, '#2a2f36', '#4b5563');
  } else if (cargo === 'LVST') {
    const body = '#8a4b2a';
    railVanBody(items, axis, L, W, 2.8, 10.2, body, '#d4cfc4', 0.9);
    sidePanel(items, axis, -L * 0.96, L * 0.96, W + 0.001, 4.0, 9.6, '#2a1a10');
    for (let i = 0; i < 6; i++) sidePanel(items, axis, -L * 0.96, L * 0.96, W + 0.002, 4.0 + i * 0.98, 4.6 + i * 0.98, shade(body, 1.15));
    for (const f of [-0.96, -0.5, 0, 0.5, 0.92]) sidePanel(items, axis, f * L, f * L + 0.012, W + 0.003, 2.8, 10.2, shade(body, 0.7));
    sidePanel(items, axis, -L * 0.22, L * 0.22, W + 0.003, 9.6, 9.9, '#3f444c');
  } else if (cargo === 'GOOD') {
    const body = '#a8501f';
    railVanBody(items, axis, L, W, 2.8, 10.6, body, '#9a948a', 0.9);
    for (let i = 0; i < 8; i++) { const a = -L * 0.94 + i * L * 0.268; sidePanel(items, axis, a, a + 0.005, W + 0.001, 2.9, 10.5, shade(body, 0.8)); }
    sidePanel(items, axis, -L * 0.24, L * 0.24, W + 0.002, 3.4, 10.0, shade(body, 0.88));
    for (const k of [-0.12, 0.12]) sidePanel(items, axis, k * L - 0.003, k * L + 0.003, W + 0.003, 3.6, 9.8, shade(body, 0.62));
    sidePanel(items, axis, -L * 0.5, L * 0.5, W + 0.003, 10.0, 10.3, '#3f444c');
    sidePanel(items, axis, -L * 0.5, L * 0.5, W + 0.003, 3.0, 3.3, '#3f444c');
    railEndAt(items, axis, L, -W, W, 9.2, 10.0, shade(body, 0.8));
  } else if (cargo === 'GRAI') {
    const body = '#d8c08a';
    railPrism(items, railAcross(axis), -W, W, railHopperSec(L, 10.6, 5.6, 2.8, 0.55), body);
    for (const f of [-0.66, -0.33, 0, 0.33, 0.66]) sidePanel(items, axis, f * L - 0.003, f * L + 0.003, W + 0.001, 5.6, 10.5, shade(body, 0.82));
    for (const f of [-0.5, 0, 0.5]) vbox(items, axis, f * L - 0.022, f * L + 0.022, -W * 0.45, W * 0.45, 10.6, 11.2, '#8f8063', '#b6a57f');
    railBar(items, axis, W + 0.001, -L * 0.98, 9.8, L * 0.98, 9.8, 0.3, '#6b5c41');
  } else { // open hopper: coal / ore / other bulk; load surface + heap follow fill
    const body = cargo === 'IORE' ? '#4f5a68' : '#6b7280';
    railPrism(items, railAcross(axis), -W, W, railHopperSec(L, 8.4, 5.2, 2.8, 0.6), body);
    for (const f of [-0.6, -0.2, 0.2, 0.6]) sidePanel(items, axis, f * L - 0.004, f * L + 0.004, W + 0.001, 5.2, 8.4, shade(body, 0.7));
    sidePanel(items, axis, -L, L, W + 0.001, 7.8, 8.4, shade(body, 1.2));
    const c = cargoColor(cargo);
    const rim = [...railUV(axis, -L * 0.93, -W * 0.86, 8.42), ...railUV(axis, L * 0.93, -W * 0.86, 8.42), ...railUV(axis, L * 0.93, W * 0.86, 8.42), ...railUV(axis, -L * 0.93, W * 0.86, 8.42)];
    face(items, rim, q > 0 ? shade(c, 0.9) : '#16191e', q > 0 ? shade(c, 0.6) : '#0b0d10', 0.3);
    if (q > 0.3) railHeap(items, axis, L * 0.98, W, 8.42, (q - 0.25) * (cargo === 'IORE' ? 2.4 : 3.4), c);
  }
  return { kind: 'wagon', dir: normDir(dir), w: VEH_SIZE, h: VEH_SIZE, ax: VEH_AX, ay: VEH_AY, items };
}

// ---------------------------------------------------------------------------------------------
// Smooth 16-angle (22.5-degree) rotated 3D isometric vehicle builders (Track 1)
// Used for diagonal and curved road/rail headings (bins 1,2,3,5,6,7,9,10,11,13,14,15).
// Exact cardinal headings (bins 0,4,8,12) stay on the classic cardinal builders above.
// ---------------------------------------------------------------------------------------------

/** Sort along-axis parts far-to-near for camera at (+1, +1, +z). */
function rotOrder(ang, parts) {
  const depthDir = Math.cos(ang) + Math.sin(ang);
  parts.sort((p, q) => (p[0] - q[0]) * depthDir);
  for (const [, fn] of parts) fn();
}

/** Thin ribbon bar between two 3D local points [a, b, z] at heading `ang`. */
function rotBar(items, ang, p0, p1, t, fill) {
  rotPoly(items, ang, [p0, p1, [p1[0], p1[1], p1[2] + t], [p0[0], p0[1], p0[2] + t]], fill, shade(fill, 0.55), 0.3);
}

/** Draw rotated wheel blocks on either the far or near side of a vehicle. */
function rotWheels(items, ang, axles, W, r, which, wLen = 0.036) {
  const nearSign = (Math.cos(ang) - Math.sin(ang)) >= 0 ? 1 : -1;
  const s = which === 'near' ? nearSign : -nearSign;
  const b0 = s > 0 ? W - 0.004 : -W - 0.008;
  const b1 = s > 0 ? W + 0.008 : -W + 0.004;
  for (const a of axles) {
    rotBox(items, ang, a - wLen / 2, a + wLen / 2, b0, b1, 0, Math.max(1.1, r * 1.45), ROAD_TYRE, '#2a313b', '#0b0e12', 0.35);
    if (which === 'near') {
      const [hx, hy] = isoRotPt(a, s * (W + 0.009), r * 0.72, ang);
      items.push({ d: ellipseD(hx, hy, 0.55, 0.55), fill: ROAD_HUB, stroke: null, w: 0 });
    }
  }
}

/** Headlamps (+a) and tail lamps (-a) plus small side corner markers. */
function rotLamps(items, ang, f0, f1, W, z0, z1, opt = {}) {
  const front = opt.front !== false, rear = opt.rear !== false;
  const head = opt.head || ROAD_HEAD, tail = opt.tail || ROAD_TAIL;
  const i0 = opt.in != null ? opt.in : 0.42, i1 = opt.out != null ? opt.out : 0.86;
  if (front) {
    rotEndPatch(items, ang, true, f1 + 0.001, -W * i1, -W * i0, z0, z1, head, shade(head, 0.55));
    rotEndPatch(items, ang, true, f1 + 0.001, W * i0, W * i1, z0, z1, head, shade(head, 0.55));
    rotSidePatch(items, ang, f1 - 0.01, f1, W + 0.0012, z0, z1, head, null);
  }
  if (rear) {
    rotEndPatch(items, ang, false, f0 - 0.001, -W * i1, -W * i0, z0, z1, tail, shade(tail, 0.55));
    rotEndPatch(items, ang, false, f0 - 0.001, W * i0, W * i1, z0, z1, tail, shade(tail, 0.55));
    rotSidePatch(items, ang, f0, f0 + 0.01, W + 0.0012, z0, z1, tail, null);
  }
}

/** Rotated 3D isometric town car / supply truck (all 20 CAR_TYPES). */
function rotCarItems(items, name, col, ang) {
  const sp = ROAD_CARS[name] || ROAD_CARS.sedan;
  const { L, W, h, ch, wr } = sp;
  if (sp.cab) {
    const wf = [-L * 0.64, L * 0.62];
    rotShadow(items, ang, L + 0.016, W + 0.024);
    rotWheels(items, ang, wf, W, wr, 'far');
    rotBox(items, ang, -L, L, -W, W, 0.8, h, col, shade(col, 1.08), shade(col, 0.55), 0.45);
    rotSidePatch(items, ang, -L + 0.01, L - 0.012, W + 0.001, 1.55, 1.95, shade(col, 0.62));
    const c0 = sp.cab[0] * L, c1 = sp.cab[1] * L;
    const gw = W * 0.86;
    rotBox(items, ang, c0, c1, -gw, gw, h, ch, GLASS, col, shade(col, 0.55), 0.45);
    rotSidePatch(items, ang, c0 + 0.008, c1 - 0.008, gw + 0.001, ch - 0.6, ch - 0.15, GLASS_TOP);
    if (name === 'pickup') {
      const b0 = -L + 0.008, b1 = c0 - 0.006;
      rotPoly(items, ang, [[b0, -W + 0.006, h + 0.05], [b1, -W + 0.006, h + 0.05], [b1, W - 0.006, h + 0.05], [b0, W - 0.006, h + 0.05]], '#1f2933', shade(col, 0.5), 0.35);
    } else if (name === 'taxi') {
      rotSidePatch(items, ang, -L * 0.5, L * 0.3, W + 0.0014, 2.0, 2.5, '#111827');
      rotSidePatch(items, ang, -L * 0.5, L * 0.3, W + 0.0016, 2.0, 2.25, '#f8fafc');
      rotBox(items, ang, -0.016, 0.016, -W * 0.4, W * 0.4, ch, ch + 1.2, '#facc15', '#fef08a', '#8a6d05', 0.35);
    } else if (name === 'police') {
      rotSidePatch(items, ang, -L * 0.62, L * 0.4, W + 0.0014, 1.4, 2.6, '#1d4ed8');
      rotBox(items, ang, -0.02, 0.0, -W * 0.62, W * 0.62, ch, ch + 0.9, '#2563eb', '#60a5fa', '#1e3a8a', 0.35);
      rotBox(items, ang, 0.0, 0.02, -W * 0.62, W * 0.62, ch, ch + 0.9, '#ef4444', '#f87171', '#7f1d1d', 0.35);
    } else if (name === 'electric_ev') {
      rotSidePatch(items, ang, -L + 0.008, L - 0.01, W + 0.0014, 1.0, 1.4, '#06b6d4');
      rotEndPatch(items, ang, true, L + 0.0014, -W * 0.8, W * 0.8, 2.3, 2.6, '#67e8f9');
    } else if (name === 'microcar') {
      rotSidePatch(items, ang, -L + 0.006, L - 0.006, W + 0.0014, 1.4, 1.8, '#e2e8f0');
    } else if (name === 'limo') {
      rotSidePatch(items, ang, -L + 0.008, L - 0.008, W + 0.0014, h - 0.4, h - 0.2, '#cbd5e1');
    } else if (name === 'suv' || name === 'suv_luxury') {
      rotBox(items, ang, c0 + 0.01, c1 - 0.01, -W * 0.64, W * 0.64, ch, ch + 0.5, name === 'suv' ? '#3b4450' : '#cbd5e1', name === 'suv' ? '#4b5563' : '#e2e8f0', '#1f2937', 0.3);
    } else if (name === 'coupe') {
      rotBox(items, ang, -L + 0.002, -L + 0.014, -W * 0.88, W * 0.88, h + 0.4, h + 0.9, '#111827', '#1f2937', '#05080d', 0.3);
    }
    rotWheels(items, ang, wf, W, wr, 'near');
    rotLamps(items, ang, -L, L, W, 1.9, 2.6);
    rotEndPatch(items, ang, true, L + 0.0012, -W * 0.36, W * 0.36, 1.2, 2.0, '#2b3440');
    rotEndPatch(items, ang, false, -L - 0.0012, -W * 0.4, W * 0.4, 1.0, 1.5, '#2b3440');
    return;
  }
  if (name === 'van' || name === 'minibus' || name === 'ambulance' || name === 'city_shuttle') {
    const wf = [-L * 0.62, L * 0.6];
    rotShadow(items, ang, L + 0.016, W + 0.024);
    rotWheels(items, ang, wf, W, wr, 'far');
    rotBox(items, ang, -L, L, -W, W, 0.8, ch, col, shade(col, 1.08), shade(col, 0.55), 0.45);
    const zw0 = h + 0.7, zw1 = ch - 1.0;
    rotEndPatch(items, ang, true, L + 0.001, -W * 0.84, W * 0.84, zw0, zw1 + 0.2, GLASS, shade(col, 0.55));
    rotSidePatch(items, ang, L * 0.34, L * 0.86, W + 0.001, zw0, zw1, GLASS, shade(col, 0.55));
    if (name === 'minibus' || name === 'city_shuttle') {
      rotSidePatch(items, ang, -L + 0.014, L * 0.28, W + 0.001, zw0, zw1, GLASS, shade(col, 0.55));
    } else if (name === 'ambulance') {
      rotSidePatch(items, ang, -L + 0.012, L * 0.25, W + 0.001, zw0 + 0.4, zw1, GLASS, shade(col, 0.55));
      rotSidePatch(items, ang, -L, L * 0.9, W + 0.0014, 1.9, 2.8, '#dc2626');
      rotBox(items, ang, L * 0.18, L * 0.32, -W * 0.7, W * 0.7, ch, ch + 0.9, '#ef4444', '#f87171', '#7f1d1d', 0.3);
      rotBox(items, ang, -L * 0.98, -L * 0.88, -W * 0.6, W * 0.6, ch, ch + 0.7, '#3b82f6', '#60a5fa', '#1e3a8a', 0.3);
    } else {
      rotSidePatch(items, ang, -L + 0.012, -L * 0.62, W + 0.001, zw0, zw1, GLASS, shade(col, 0.55));
    }
    if (name === 'city_shuttle') {
      rotSidePatch(items, ang, -L, L, W + 0.0014, 1.4, 2.3, '#0d9488');
      rotBox(items, ang, -L * 0.5, L * 0.2, -W * 0.62, W * 0.62, ch, ch + 1.0, '#e2e8f0', '#f1f5f9', '#64748b', 0.3);
    }
    rotWheels(items, ang, wf, W, wr, 'near');
    rotLamps(items, ang, -L, L, W, 1.8, 2.6);
    rotEndPatch(items, ang, true, L + 0.0012, -W * 0.36, W * 0.36, 1.1, 2.0, '#2b3440');
    return;
  }
  // Town & supply trucks (truck, box_truck, tanker_truck, fire_truck)
  const f0 = L * 0.42;
  const bodyF0 = -L + 0.004, bodyF1 = f0 - 0.006;
  const wf = [-L * 0.68, -L * 0.36, L * 0.66];
  const cabCol = name === 'fire_truck' ? col : name === 'tanker_truck' ? '#e5e7eb' : col;
  rotShadow(items, ang, L + 0.016, W + 0.024);
  rotWheels(items, ang, wf, W, wr, 'far');
  rotBox(items, ang, bodyF0, L - 0.004, -W * 0.82, W * 0.82, 1.1, 2.1, '#2a2f36', '#3a424d', '#11151a', 0.35);
  const drawCab = () => {
    rotBox(items, ang, f0, L, -W, W, 1.3, ch, cabCol, shade(cabCol, 1.08), shade(cabCol, 0.5), 0.45);
    const zw0 = ch * 0.5, zw1 = ch - 1.0;
    rotSidePatch(items, ang, f0 + (L - f0) * 0.28, L - 0.006, W + 0.001, zw0, zw1, GLASS, shade(cabCol, 0.5));
    rotEndPatch(items, ang, true, L + 0.001, -W * 0.86, W * 0.86, zw0, zw1, GLASS, shade(cabCol, 0.5));
    rotEndPatch(items, ang, true, L + 0.001, -W * 0.5, W * 0.5, 1.5, 2.6, '#2b3440');
    if (name === 'fire_truck') {
      rotBox(items, ang, L * 0.72, L * 0.86, -W * 0.7, W * 0.7, ch, ch + 0.8, '#ef4444', '#f87171', '#7f1d1d', 0.3);
    }
  };
  const drawBody = () => {
    if (name === 'truck' || name === 'box_truck') {
      const boxCol = name === 'truck' ? '#e7e5e4' : '#f1f5f9';
      rotBox(items, ang, bodyF0, bodyF1, -W * 1.02, W * 1.02, 2.2, 8.2, boxCol, shade(boxCol, 1.04), shade(boxCol, 0.55), 0.45);
      rotSidePatch(items, ang, bodyF0 + 0.008, bodyF1 - 0.008, W * 1.02 + 0.001, 4.2, 6.0, name === 'truck' ? '#64748b' : '#3b82f6');
    } else if (name === 'tanker_truck') {
      const tCol = col === CAR_PALETTE[0] || col === CAR_PALETTE[2] ? '#d8dee6' : col;
      rotBox(items, ang, bodyF0, bodyF1, -W * 0.8, W * 0.8, 1.6, 2.6, '#334155', '#475569');
      rotBox(items, ang, bodyF0 + 0.004, bodyF1 - 0.004, -W * 0.96, W * 0.96, 2.6, 7.6, tCol, shade(tCol, 1.12), shade(tCol, 0.55), 0.45);
      rotBox(items, ang, (bodyF0 + bodyF1) / 2 - 0.012, (bodyF0 + bodyF1) / 2 + 0.012, -W * 0.35, W * 0.35, 7.6, 8.4, '#64748b', '#94a3b8');
    } else {
      rotBox(items, ang, bodyF0, bodyF1, -W, W, 2.0, 6.4, col, shade(col, 1.08), shade(col, 0.5), 0.45);
      rotSidePatch(items, ang, bodyF0, bodyF1, W + 0.001, 3.0, 3.7, '#f8fafc');
      rotBox(items, ang, -L * 0.96, L * 0.55, -W * 0.52, W * 0.52, 6.4, 6.9, '#9ca3af', '#e2e8f0', '#475569', 0.3);
    }
  };
  rotOrder(ang, [[(f0 + L) / 2, drawCab], [(bodyF0 + bodyF1) / 2, drawBody]]);
  rotWheels(items, ang, wf, W, wr, 'near');
  rotLamps(items, ang, bodyF0, L, W, 1.9, 2.6);
}

/** One rotated bus/tram coach body section a0..a1. */
function rotCoachSection(items, ang, a0, a1, W, H, body, stripe, o = {}) {
  const edge = shade(body, 0.5);
  rotBox(items, ang, a0, a1, -W, W, 0.9, H, body, o.roof || shade(body, 1.06), edge, 0.45);
  rotSidePatch(items, ang, a0, a1, W + 0.001, 0.9, 1.8, '#2a313b');
  if (stripe) rotSidePatch(items, ang, a0, a1, W + 0.001, 2.1, 2.9, stripe);
  const zw0 = o.zw0 || 3.4, zw1 = H - (o.zwTop || 1.1);
  const wf0 = a0 + (o.rear ? 0.012 : 0.006), wf1 = a1 - (o.front ? 0.018 : 0.006);
  rotSidePatch(items, ang, wf0, wf1, W + 0.001, zw0, zw1, GLASS, edge);
  rotSidePatch(items, ang, wf0 + 0.004, wf1 - 0.004, W + 0.0013, zw1 - 0.5, zw1 - 0.1, GLASS_TOP);
  if (o.deck2) {
    const [u0, u1] = o.deck2;
    if (stripe) rotSidePatch(items, ang, a0, a1, W + 0.001, zw1 + 0.5, u0 - 0.6, stripe);
    rotSidePatch(items, ang, wf0, wf1, W + 0.001, u0, u1, GLASS, edge);
  }
  if (o.front) {
    const g0 = o.tallFront ? 1.8 : 2.6;
    rotEndPatch(items, ang, true, a1 + 0.001, -W * 0.86, W * 0.86, g0, zw1 + 0.3, GLASS, edge);
    const s0 = zw1 + 0.45, s1 = o.deck2 ? o.deck2[0] - 0.3 : H - 0.7;
    if (s1 > s0 + 0.2) rotEndPatch(items, ang, true, a1 + 0.0012, -W * 0.6, W * 0.6, s0, s1, '#f59e0b', '#7c4a03');
    if (o.deck2) rotEndPatch(items, ang, true, a1 + 0.001, -W * 0.86, W * 0.86, o.deck2[0], o.deck2[1], GLASS, edge);
    rotEndPatch(items, ang, true, a1 + 0.001, -W * 0.92, W * 0.92, 0.9, 1.5, '#2a313b');
  }
  if (o.rear) {
    rotEndPatch(items, ang, false, a0 - 0.001, -W * 0.78, W * 0.78, zw0 + 0.6, zw1, GLASS, edge);
    rotEndPatch(items, ang, false, a0 - 0.001, -W * 0.5, W * 0.5, 1.5, 2.6, '#2a313b');
  }
}

/** Rotated roof equipment for buses. */
function rotBusRoof(items, ang, a0, a1, W, H, roof, accent) {
  if (roof === 'battery') {
    rotBox(items, ang, a0, a1, -W * 0.72, W * 0.72, H, H + 1.0, '#cbd5e1', '#e2e8f0', '#475569', 0.35);
    rotSidePatch(items, ang, a0 + 0.004, a1 - 0.004, W * 0.72 + 0.001, H + 0.25, H + 0.75, accent || '#0d9488');
  } else if (roof === 'h2') {
    rotBox(items, ang, a0, a1, -W * 0.78, W * 0.78, H, H + 1.4, '#e5e7eb', '#f8fafc', '#64748b', 0.35);
    rotSidePatch(items, ang, a0, a1, W * 0.78 + 0.001, H + 0.1, H + 0.5, accent || '#0284c7');
  } else if (roof === 'ac') {
    rotBox(items, ang, a0, a1, -W * 0.62, W * 0.62, H, H + 1.0, '#d7dde5', '#eef2f6', '#64748b', 0.35);
  } else if (roof === 'hatch') {
    rotBox(items, ang, a0, a1, -W * 0.56, W * 0.56, H, H + 0.9, '#cfd6de', '#e2e8f0', '#64748b', 0.35);
  }
}

/** Rotated player bus (single body, articulated single sprite, or articulated section). */
function rotBusItems(items, spec, body, stripe, ang, section) {
  const [L0, W, H] = busDims(spec);
  const op = busBodyOpts(spec.kind, spec.big, L0);
  const st = spec.accent || stripe;
  const wr = spec.kind === 'mini' ? 0.78 : 0.85;
  if (section) {
    const sp = articSpan(section.k, section.n, section.half);
    const wf = sp.front ? [sp.f0 + (sp.f1 - sp.f0) * 0.18, sp.f1 - 0.036] : [sp.f0 + 0.036];
    rotShadow(items, ang, section.half + 0.015, W + 0.016);
    rotWheels(items, ang, wf, W, wr, 'far');
    const parts = [[(sp.f0 + sp.f1) / 2, () => {
      rotCoachSection(items, ang, sp.f0, sp.f1, W, H, body, st, { ...op, front: sp.front, rear: sp.rear });
      rotBusRoof(items, ang, sp.f0 + (sp.f1 - sp.f0) * 0.2, sp.f0 + (sp.f1 - sp.f0) * 0.6, W, H, spec.roof, spec.accent);
    }]];
    if (sp.bellows) {
      parts.push([sp.bellows[0] + 0.01, () => rotBox(items, ang, sp.bellows[0] - 0.002, sp.bellows[1] + 0.002, -W * 0.9, W * 0.9, 1.2, H - 0.3, '#3a414b', '#4b5563', '#1f242b', 0.35)]);
    }
    rotOrder(ang, parts);
    rotWheels(items, ang, wf, W, wr, 'near');
    rotLamps(items, ang, sp.f0, sp.f1, W, 1.4, 2.0, { in: 0.5, out: 0.86, front: sp.front, rear: sp.rear });
    return;
  }
  const L = spec.artic ? Math.max(L0 + 0.016, 0.132) : L0;
  const wf = spec.artic ? [-L * 0.78, -L * 0.05, L * 0.66] : spec.kind === 'coach' && spec.big ? [-L * 0.7, -L * 0.5, L * 0.66] : [-L * 0.62, L * 0.66];
  rotShadow(items, ang, L + 0.02, W + 0.025);
  rotWheels(items, ang, wf, W, wr, 'far');
  if (spec.artic) {
    const j = 0.016;
    rotOrder(ang, [
      [-L / 2, () => {
        rotCoachSection(items, ang, -L, -j, W, H, body, st, { ...op, rear: true });
        rotBusRoof(items, ang, -L * 0.7, -L * 0.36, W, H, spec.roof, spec.accent);
      }],
      [0, () => rotBox(items, ang, -j - 0.002, j + 0.002, -W * 0.9, W * 0.9, 1.4, H - 0.4, '#3a414b', '#4b5563', '#1f242b', 0.35)],
      [L / 2, () => {
        rotCoachSection(items, ang, j, L, W, H, body, st, { ...op, front: true });
        rotBusRoof(items, ang, L * 0.34, L * 0.66, W, H, spec.roof, spec.accent);
      }],
    ]);
  } else {
    rotCoachSection(items, ang, -L, L, W, H, body, st, { ...op, front: true, rear: true });
    if (spec.kind === 'coach') rotBox(items, ang, -L * 0.3, L * 0.05, -W * 0.5, W * 0.5, H, H + 0.6, '#cbd5e1', '#e2e8f0');
    else if (spec.roof) rotBusRoof(items, ang, spec.roof === 'hatch' ? -L * 0.62 : -L * 0.7, spec.roof === 'hatch' ? -L * 0.12 : L * 0.1, W, H, spec.roof, spec.accent);
  }
  rotWheels(items, ang, wf, W, wr, 'near');
  rotLamps(items, ang, -L, L, W, 1.9, 2.7, { in: 0.5, out: 0.86 });
}

/** Rotated trolleybus: city bus body + two trailing overhead poles. */
function rotTrolleyItems(items, body, stripe, ang) {
  const [L, W, H] = busDims(BUS_MODELS.bus_city);
  rotBusItems(items, BUS_MODELS.bus_city, body, stripe, ang);
  rotBox(items, ang, L * 0.02, L * 0.22, -W * 0.5, W * 0.5, H, H + 0.7, '#4b5563', '#6b7280');
  for (const b of [-W * 0.28, W * 0.28]) {
    rotBar(items, ang, [L * 0.12, b, H + 0.7], [-L * 0.85, b, H + 6.2], 0.45, '#374151');
    rotBar(items, ang, [-L * 0.85, b, H + 6.2], [-L * 0.97, b, H + 6.4], 0.6, '#111827');
  }
}

/** Rotated pantograph on a tram or electric locomotive roof. */
function rotPantograph(items, ang, f, W, H) {
  const zb = H + 0.4;
  rotBox(items, ang, f - 0.03, f + 0.03, -W * 0.5, W * 0.5, H, zb, '#4b5563', '#6b7280', '#1f2937', 0.35);
  for (const b of [-W * 0.3, W * 0.3]) {
    rotBar(items, ang, [f - 0.026, b, zb], [f + 0.012, b, zb + 3.4], 0.4, '#1f2937');
    rotBar(items, ang, [f + 0.012, b, zb + 3.4], [f - 0.01, b, zb + 6.0], 0.4, '#1f2937');
  }
  rotBox(items, ang, f - 0.014, f - 0.002, -W * 0.62, W * 0.62, zb + 5.8, zb + 6.4, '#111827', '#374151', '#05080d', 0.3);
}

/** Rotated tram (horse / heritage / classic / modern, single or multi-section). */
function rotTramItems(items, spec, body, electric, ang, section) {
  const W = 0.031, H = Math.min(spec.H || 4.8, 5.4), j = 0.01;
  const st = spec.style;
  const band = st === 'modern' ? null : '#f3ead2';
  const op = tramBodyOpts(st);
  let secs, carL;
  if (section) {
    const sp = articSpan(section.k, section.n, section.half);
    secs = [{ a: sp.f0, b: sp.f1, front: sp.front, rear: sp.rear, bellows: sp.bellows }];
    carL = section.half;
  } else {
    const L = spec.L, n = spec.n;
    const len = (2 * L - (n - 1) * 2 * j) / n;
    secs = [];
    for (let i = 0; i < n; i++) {
      const a = -L + i * (len + 2 * j);
      secs.push({ a, b: a + len, front: i === n - 1, rear: i === 0, bellows: i < n - 1 ? [a + len, a + len + 2 * j] : null });
    }
    carL = L;
  }
  rotShadow(items, ang, carL + (st === 'horse' ? 0.14 : 0.02), W + 0.022);
  for (const s of secs) {
    const m = Math.min(0.03, (s.b - s.a) * 0.2);
    for (const f of (s.b - s.a) > 0.3 ? [s.a + 0.06, s.b - 0.06] : [(s.a + s.b) / 2]) {
      rotBox(items, ang, f - m, f + m, -W * 0.8, W * 0.8, 0.2, 1.2, '#22272e', '#334155', '#0b0e12', 0.3);
    }
  }
  const parts = [];
  for (const s of secs) {
    parts.push([(s.a + s.b) / 2, () => {
      rotCoachSection(items, ang, s.a, s.b, W, H, body, band, { ...op, front: s.front, rear: s.rear });
      if (st === 'heritage') rotBox(items, ang, s.a + 0.03, s.b - 0.03, -W * 0.5, W * 0.5, H, H + 1.1, '#78716c', '#a8a29e');
      else if (st === 'modern') rotBox(items, ang, s.a + (s.b - s.a) * 0.25, s.a + (s.b - s.a) * 0.7, -W * 0.6, W * 0.6, H, H + 0.9, '#d7dde5', '#eef2f6');
      else if (st === 'horse') rotBox(items, ang, s.a + 0.01, s.b - 0.01, -W * 1.06, W * 1.06, H, H + 0.5, '#57534e', '#78716c');
    }]);
    if (s.bellows) {
      parts.push([(s.bellows[0] + s.bellows[1]) / 2, () => rotBox(items, ang, s.bellows[0] - 0.002, s.bellows[1] + 0.002, -W * 0.94, W * 0.94, 1.4, H - 0.6, '#3a414b', '#4b5563', '#1f242b', 0.35)]);
    }
  }
  const s0 = secs[0], s1 = secs[secs.length - 1];
  if (st === 'horse') {
    const fc = s1.b + 0.11;
    parts.push([fc, () => {
      rotBox(items, ang, fc - 0.06, fc + 0.055, -0.018, 0.018, 2.4, 4.7, '#a0673a', '#b57a4a', '#5a3620', 0.35);
      rotBox(items, ang, fc + 0.04, fc + 0.085, -0.012, 0.012, 4.2, 6.6, '#a0673a', '#b57a4a', '#5a3620', 0.35);
      rotBar(items, ang, [s1.b, -0.024, 2.4], [fc + 0.03, -0.024, 3.4], 0.4, '#3f3f46');
      rotBar(items, ang, [s1.b, 0.024, 2.4], [fc + 0.03, 0.024, 3.4], 0.4, '#3f3f46');
    }]);
  }
  rotOrder(ang, parts);
  if (electric && st !== 'horse') {
    if (st === 'heritage') {
      rotBox(items, ang, -0.02, 0.02, -W * 0.4, W * 0.4, H + 1.1, H + 1.6, '#4b5563', '#6b7280');
      rotBar(items, ang, [0, 0, H + 1.6], [-carL * 0.9, 0, H + 6.8], 0.45, '#374151');
    } else {
      const s = section ? secs[0] : secs[Math.floor((secs.length - 1) / 2) + (secs.length > 2 ? 0 : 1)];
      if (!section || section.k === 0) rotPantograph(items, ang, s.a + (s.b - s.a) * 0.55, W, H);
    }
  }
  rotLamps(items, ang, s0.a, s1.b, W, 1.9, 2.7, { in: 0.5, out: 0.86, front: s1.front, rear: s0.rear });
}

/** Rotated cargo bed drawer for player trucks & semi-trailers. */
function rotTruckCargoBody(items, ang, body, cargo, fill, b0, b1, W, opt = {}) {
  const cargoCol = cargoColor(cargo);
  const len = b1 - b0;
  const bed = () => rotBox(items, ang, b0, b1, -W, W, 2.1, 2.7, '#3f3f46', '#52525b', '#1f242b', 0.35);
  switch (body) {
    case 'tank':
      bed();
      rotBox(items, ang, b0 + 0.004, b1 - 0.002, -W * 0.94, W * 0.94, 2.7, 7.6, '#dfe4ea', '#f1f5f9', '#64748b', 0.4);
      rotSidePatch(items, ang, b0 + 0.01, b1 - 0.01, W * 0.94 + 0.001, 4.4, 5.4, cargoCol);
      rotBox(items, ang, b0 + len * 0.35, b0 + len * 0.65, -W * 0.3, W * 0.3, 7.6, 8.3, '#64748b', '#94a3b8');
      break;
    case 'bulk': case 'other':
      rotBox(items, ang, b0, b1, -W, W, 2.1, 5.8, '#8a8f98', '#3a3f47', '#4b5058', 0.4);
      if (fill > 0) {
        rotBox(items, ang, b0 + 0.008, b1 - 0.008, -W * 0.82, W * 0.82, 5.2, 5.8 + 1.2 * fill, cargoCol, shade(cargoCol, 1.12), shade(cargoCol, 0.6), 0.35);
      }
      break;
    case 'covered':
      rotBox(items, ang, b0, b1, -W, W, 2.1, 4.9, '#8a8f98', '#6b7280', '#4b5058', 0.4);
      rotBox(items, ang, b0 + 0.003, b1 - 0.003, -W * 0.92, W * 0.92, 4.9, 7.1, fill > 0 ? '#6b7f4e' : '#7d8b67', shade(fill > 0 ? '#6b7f4e' : '#7d8b67', 1.1), '#3f4a2c', 0.4);
      rotSidePatch(items, ang, b0 + 0.004, b1 - 0.004, W + 0.001, 3.2, 3.9, cargoCol);
      break;
    case 'logs':
      bed();
      rotBox(items, ang, b0 + 0.004, b1 - 0.004, -W * 0.88, W * 0.88, 2.7, 5.2, '#9c6b43', '#b88255', '#5a3620', 0.4);
      rotBox(items, ang, b0 + 0.006, b1 - 0.006, -W * 0.5, W * 0.5, 5.2, 6.4, '#8b5a2b', '#b88255', '#5a3620', 0.35);
      break;
    case 'box':
      rotBox(items, ang, b0, b1, -W * 1.02, W * 1.02, 2.1, 8.0, '#f1f5f9', '#f8fafc', '#64748b', 0.4);
      rotSidePatch(items, ang, b0 + 0.008, b1 - 0.008, W * 1.02 + 0.001, 3.6, 6.2, cargoCol);
      break;
    case 'reefer':
      rotBox(items, ang, b0, b1, -W * 1.02, W * 1.02, 2.1, 8.0, '#f8fafc', '#ffffff', '#64748b', 0.4);
      rotSidePatch(items, ang, b0 + 0.006, b1 - 0.006, W * 1.02 + 0.001, 2.5, 3.0, '#38bdf8');
      rotSidePatch(items, ang, b0 + 0.014, b0 + len * 0.55, W * 1.02 + 0.001, 4.0, 6.4, cargoCol);
      rotBox(items, ang, b1 - 0.002, b1 + 0.008, -W * 0.62, W * 0.62, 5.4, 7.7, '#94a3b8', '#cbd5e1', '#334155', 0.35);
      break;
    case 'crates':
      bed();
      if (fill > 0) {
        const hTop = fill > 0.6 ? 6.8 : 4.8;
        rotBox(items, ang, b0 + 0.006, b1 - 0.006, -W * 0.88, W * 0.88, 2.7, hTop, '#b7864f', '#d4a373', '#6b4a26', 0.4);
        rotSidePatch(items, ang, b0 + 0.01, b0 + len * 0.45, W * 0.88 + 0.001, 3.2, 4.2, cargoCol);
      }
      break;
    case 'flat':
      bed();
      if (fill > 0) {
        rotBox(items, ang, b0 + 0.008, b1 - 0.008, -W * 0.8, W * 0.8, 2.7, 2.7 + 1.6 + 1.6 * fill, cargoCol, shade(cargoCol, 1.15), shade(cargoCol, 0.55), 0.4);
      }
      break;
    case 'cattle':
      rotBox(items, ang, b0, b1, -W, W, 2.1, 7.2, '#a8a29e', '#d6d3d1', '#57534e', 0.4);
      for (let i = 0; i < 3; i++) rotSidePatch(items, ang, b0 + 0.006, b1 - 0.006, W + 0.001, 3.2 + i * 1.2, 3.7 + i * 1.2, '#57534e');
      break;
    case 'armoured':
      rotBox(items, ang, b0, b1, -W * 1.02, W * 1.02, 2.1, 7.4, '#4b5563', '#6b7280', '#1f2937', 0.4);
      rotSidePatch(items, ang, b0 + 0.006, b1 - 0.006, W * 1.02 + 0.001, 3.0, 3.5, '#d4a017');
      rotBox(items, ang, b0 + len * 0.4, b0 + len * 0.6, -W * 0.4, W * 0.4, 7.4, 7.9, '#374151', '#4b5563');
      break;
    case 'container': {
      const cc = CONTAINER_COLORS[(opt.hv || 0) % CONTAINER_COLORS.length];
      bed();
      if (fill > 0 || opt.alwaysLoaded) {
        rotBox(items, ang, b0 + 0.004, b1 - 0.004, -W * 0.98, W * 0.98, 2.7, 8.2, cc, shade(cc, 1.08), shade(cc, 0.5), 0.4);
        rotSidePatch(items, ang, b0 + 0.006, b1 - 0.006, W * 0.98 + 0.001, 7.5, 8.0, shade(cc, 0.72));
      }
      break;
    }
    case 'mixer': {
      bed();
      const mid = b0 + len * 0.45;
      const stripe = cargoCol === '#9ca3af' ? '#f97316' : cargoCol;
      rotOrder(ang, [
        [(b0 + mid) / 2, () => rotBox(items, ang, b0 + 0.006, mid, -W * 0.9, W * 0.9, 3.2, 8.0, '#e5e7eb', '#f8fafc', '#64748b', 0.4)],
        [(mid + b1) / 2, () => rotBox(items, ang, mid, b1 - 0.004, -W * 0.85, W * 0.85, 3.0, 7.4, stripe, shade(stripe, 1.1), shade(stripe, 0.55), 0.4)],
      ]);
      break;
    }
    default:
      rotBox(items, ang, b0, b1, -W, W, 2.1, 4.6, '#6b7280', '#9ca3af');
      if (fill > 0) rotBox(items, ang, b0 + 0.006, b1 - 0.006, -W * 0.86, W * 0.86, 4.6, 5.4, cargoCol, shade(cargoCol, 1.1));
      break;
  }
}

/** Rotated player truck cab + cargo body. */
function rotTruckItems(items, body, cargo, fill, cabCol, spec, ang) {
  if (body === 'dumper') {
    const L = 0.102, W = 0.036, wr = 1.45;
    const cargoCol = cargoColor(cargo);
    const wf = [-L * 0.55, L * 0.58];
    rotShadow(items, ang, L + 0.016, W + 0.016);
    rotWheels(items, ang, wf, W, wr, 'far', 0.028);
    rotBox(items, ang, -L * 0.8, L * 0.9, -W * 0.7, W * 0.7, 1.2, 2.3, '#2a2f36', '#3a424d');
    rotOrder(ang, [
      [L * 0.8, () => {
        rotBox(items, ang, L * 0.6, L, -W * 0.9, W, 2.3, 5.4, cabCol, shade(cabCol, 1.08), shade(cabCol, 0.5), 0.4);
        rotEndPatch(items, ang, true, L + 0.001, -W * 0.5, W * 0.9, 3.6, 4.9, GLASS, shade(cabCol, 0.5));
      }],
      [-L * 0.1, () => {
        rotBox(items, ang, -L + 0.004, L * 0.58, -W, W, 2.4, 6.0, '#d4a017', '#3a3f47', '#7a5c0a', 0.4);
        if (fill > 0) rotBox(items, ang, -L + 0.012, L * 0.5, -W * 0.82, W * 0.82, 5.5, 6.0 + 0.9 * fill, cargoCol, shade(cargoCol, 1.12));
      }],
    ]);
    rotWheels(items, ang, wf, W, wr, 'near', 0.028);
    rotLamps(items, ang, -L, L, W, 2.4, 3.0);
    return;
  }
  if (body === 'van') {
    rotCarItems(items, 'van', '#f1f5f9', ang);
    rotSidePatch(items, ang, -0.072, 0.05, 0.03, 2.2, 2.9, cabCol);
    rotSidePatch(items, ang, -0.062, -0.048, 0.0305, 3.2, 3.8, '#16a34a');
    return;
  }
  const isCont = body === 'container';
  const L = isCont ? (spec.L || 0.132) : (spec.L || 0.09);
  const W = isCont ? (spec.W || 0.03) : (spec.W || 0.029);
  const f0 = isCont ? L * 0.56 : L - Math.min(0.052, L * 0.6);
  const ch = isCont ? 4.9 : 4.7;
  const b0 = -L + 0.004, b1 = f0 - (isCont ? 0.01 : 0.005);
  const wf = isCont ? [-L * 0.82, -L * 0.62, L * 0.28, L * 0.76]
    : spec.axles === 3 ? [-L * 0.74, -L * 0.48, L * 0.68] : [-L * 0.68, -L * 0.36, L * 0.66];
  rotShadow(items, ang, L + 0.014, W + 0.016);
  rotWheels(items, ang, wf, W, 0.9, 'far');
  rotBox(items, ang, b0, L - 0.004, -W * 0.82, W * 0.82, 0.9, 1.6, '#2a2f36', '#3a424d');
  const drawCab = () => {
    rotBox(items, ang, f0, L, -W, W, 1.0, ch, cabCol, shade(cabCol, 1.08), shade(cabCol, 0.5), 0.45);
    const zw0 = ch * 0.5, zw1 = ch - 0.7;
    rotSidePatch(items, ang, f0 + (L - f0) * 0.28, L - 0.005, W + 0.001, zw0, zw1, GLASS, shade(cabCol, 0.5));
    rotEndPatch(items, ang, true, L + 0.001, -W * 0.86, W * 0.86, zw0, zw1, GLASS, shade(cabCol, 0.5));
    rotEndPatch(items, ang, true, L + 0.001, -W * 0.5, W * 0.5, 1.2, 2.0, '#2b3440');
  };
  rotOrder(ang, [
    [(f0 + L) / 2, drawCab],
    [(b0 + b1) / 2, () => rotTruckCargoBody(items, ang, body, cargo, fill, b0, b1, W, isCont ? { hv: spec.hv, alwaysLoaded: true } : spec)],
  ]);
  rotWheels(items, ang, wf, W, 0.9, 'near');
  rotLamps(items, ang, b0, L, W, 1.4, 2.0);
}

/** Rotated articulated semi-trailer section (k=0 tractor, k>0 trailer). */
function rotSemiSectionItems(items, k, n, half, cargo, fill, cabCol, ang) {
  const W = 0.031;
  if (k === 0) {
    const L = half, f0 = L - 0.065;
    const wf = [-L * 0.36, -L * 0.04, L * 0.72];
    rotShadow(items, ang, L + 0.012, W + 0.014);
    rotWheels(items, ang, wf, W, 0.9, 'far');
    rotBox(items, ang, -L * 0.5, L - 0.004, -W * 0.82, W * 0.82, 0.9, 1.6, '#2a2f36', '#3a424d');
    rotOrder(ang, [
      [(f0 + L) / 2, () => {
        rotBox(items, ang, f0, L, -W, W, 1.0, 4.9, cabCol, shade(cabCol, 1.08), shade(cabCol, 0.5), 0.45);
        rotSidePatch(items, ang, f0 + 0.02, L - 0.005, W + 0.001, 2.6, 4.3, GLASS, shade(cabCol, 0.5));
        rotEndPatch(items, ang, true, L + 0.001, -W * 0.86, W * 0.86, 2.6, 4.3, GLASS, shade(cabCol, 0.5));
      }],
      [-L * 0.25, () => {
        rotBox(items, ang, -L * 0.48, f0 - 0.01, -W * 0.62, W * 0.62, 1.6, 2.0, '#3f3f46', '#52525b');
        rotBox(items, ang, -L * 0.36, -L * 0.04, -W * 0.5, W * 0.5, 2.0, 2.3, '#1f2937', '#374151');
      }],
    ]);
    rotWheels(items, ang, wf, W, 0.9, 'near');
    rotLamps(items, ang, -L * 0.5, L, W, 1.4, 2.0, { rear: false });
    return;
  }
  const b0 = -half + 0.004, b1 = half + 0.1;
  const wf = [-half * 0.72, -half * 0.44];
  rotShadow(items, ang, (b1 - b0) / 2 + 0.014, W + 0.014);
  rotWheels(items, ang, wf, W, 0.9, 'far');
  rotBox(items, ang, b0, b1 - 0.004, -W * 0.82, W * 0.82, 1.1, 1.6, '#2a2f36', '#3a424d');
  rotTruckCargoBody(items, ang, 'bulk', cargo, fill, b0, b1, W);
  rotWheels(items, ang, wf, W, 0.9, 'near');
  rotLamps(items, ang, b0, b1, W, 1.4, 2.0, { front: false, rear: k === n - 1 });
}

/** Local [a,b,z] rotated by heading `ang` into tile-space [u,v,z]. */
function rotUV(ang, a, b, z) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [a * c - b * s, a * s + b * c, z];
}

/** Camera-facing side sign (+1 starboard, -1 port, 0 end-on). */
function rotNearSign(ang) {
  const d = Math.cos(ang) - Math.sin(ang);
  return Math.abs(d) <= 1e-6 ? 0 : d > 0 ? 1 : -1;
}

/** Convex 3D solid rotated by `ang`, with exact Newell back-face culling and normal lighting. */
function rotSolid(items, ang, facesLocal, cLocal, color, opt = {}) {
  const cUV = rotUV(ang, cLocal[0], cLocal[1], cLocal[2]);
  for (const fLocal of facesLocal) {
    const f = fLocal.map(([a, b, z]) => rotUV(ang, a, b, z));
    let nx = 0, ny = 0, nz = 0, mx = 0, my = 0, mz = 0;
    const n = f.length;
    for (let i = 0; i < n; i++) {
      const p = f[i], q = f[(i + 1) % n];
      nx += (p[1] - q[1]) * (p[2] + q[2]);
      ny += (p[2] - q[2]) * (p[0] + q[0]);
      nz += (p[0] - q[0]) * (p[1] + q[1]);
      mx += p[0]; my += p[1]; mz += p[2];
    }
    if (nx * (mx / n - cUV[0]) + ny * (my / n - cUV[1]) + nz * (mz / n - cUV[2]) < 0) {
      nx = -nx; ny = -ny; nz = -nz;
    }
    const cu = nx, cv = ny, cz = nz * RAIL_VIEW_Z;
    if (cu + cv + cz <= 1e-9) continue;
    const pu = Math.max(0, cu), pv = Math.max(0, cv), pz = Math.max(0, cz);
    const neg = Math.max(0, -cu) + Math.max(0, -cv) + Math.max(0, -cz);
    const k = Math.max(0.42, (0.66 * pu + 0.82 * pv + (opt.top || 1.12) * pz) / (pu + pv + pz) - 0.45 * neg / (pu + pv + pz));
    const fill = shade(color, k);
    if (opt.soft) rotPoly(items, ang, fLocal, fill, opt.edge || fill, opt.edge ? 0.28 : 0.22);
    else rotPoly(items, ang, fLocal, fill, opt.edge || shade(color, 0.5), opt.w || 0.45);
  }
}

const rotPtAlong = (t, b, z) => [t, b, z];
const rotPtAcross = (t, a, z) => [a, t, z];
const rotPtUp = (t, a, b) => [a, b, t];

/** Rotated loft between two 2D cross-sections along local mapping `pt(t, x, y)`. */
function rotLoft(items, ang, pt, t0, sec0, t1, sec1, color, opt) {
  const n = sec0.length;
  const P0 = sec0.map(([x, y]) => pt(t0, x, y));
  const P1 = sec1.map(([x, y]) => pt(t1, x, y));
  const faces = opt && opt.noCaps ? [] : [P0, P1];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push([P0[i], P1[i], P1[j], P0[j]]);
  }
  const c = [0, 0, 0];
  for (const p of [...P0, ...P1]) { c[0] += p[0] / (2 * n); c[1] += p[1] / (2 * n); c[2] += p[2] / (2 * n); }
  rotSolid(items, ang, faces, c, color, opt);
}

/** Rotated constant-section prism between t0 and t1. */
function rotPrism(items, ang, pt, t0, t1, sec, color, opt) {
  rotLoft(items, ang, pt, t0, sec, t1, sec, color, opt);
}

/** Rotated horizontal cylinder along vehicle axis (boilers, tank cars, logs, buffers). */
function rotCyl(items, ang, a0, a1, bc, zc, rb, rz, color, n = 10, opt = { soft: true, edge: shade(color, 0.78) }) {
  rotPrism(items, ang, rotPtAlong, a0, a1, railEll(bc, zc, rb, rz, n), color, opt);
}

/** Rotated vertical/tapered round post (chimney, dome, roof fan, insulator). */
function rotPost(items, ang, ac, bc, r, z0, z1, color, n = 8, r1) {
  rotLoft(items, ang, rotPtUp, z0, railEll(ac, bc, r, r, n), z1, railEll(ac, bc, r1 ?? r, r1 ?? r, n), color, {
    soft: true, edge: shade(color, 0.7),
  });
}

/** Flat polygon on the camera-facing side plane at distance `halfB` (points [a, z]). */
function rotRailSideShape(items, ang, halfB, pts2, fill, stroke, w = 0.28) {
  const sgn = rotNearSign(ang);
  if (sgn === 0) return;
  const b = sgn * halfB;
  rotPoly(items, ang, pts2.map(([a, z]) => [a, b, z]), fill, stroke || shade(fill, 0.6), w);
}

/** Flat polygon on the front (+a) or rear (-a) end plane when visible (points [b, z]). */
function rotRailEndShape(items, ang, isFront, a, pts2, fill, stroke, w = 0.28) {
  const sgn = isFront ? 1 : -1;
  if (sgn * (Math.cos(ang) + Math.sin(ang)) <= 1e-6) return;
  rotPoly(items, ang, pts2.map(([b, z]) => [a, b, z]), fill, stroke || shade(fill, 0.6), w);
}

/** Circular wheel on the camera-facing side (or both sides when end-on) with hub + optional crank pin. */
function rotRailWheel(items, ang, a, halfB, r, ra, centre = '#27303b', crank = false) {
  const sgn = rotNearSign(ang);
  if (sgn === 0) {
    for (const bs of [-1, 1]) {
      const b = bs * halfB;
      rotPrism(items, ang, rotPtAcross, b - 0.008, b + 0.008, railEll(a, r, ra, r, 10, 0), '#151a21', { soft: true, edge: '#0b0e12' });
    }
    return;
  }
  const bIn = sgn * (halfB - 0.01), bOut = sgn * (halfB + 0.006);
  rotPrism(items, ang, rotPtAcross, Math.min(bIn, bOut), Math.max(bIn, bOut), railEll(a, r, ra, r, 12, 0), '#151a21', { soft: true, edge: '#0b0e12' });
  const disc = (k) => railEll(a, r, ra * k, r * k, 12, 0);
  rotRailSideShape(items, ang, halfB + 0.0065, disc(0.78), centre, shade(centre, 0.55), 0.28);
  rotRailSideShape(items, ang, halfB + 0.007, disc(0.22), '#cbd5e1', '#475569', 0.22);
  if (crank) {
    rotRailSideShape(items, ang, halfB + 0.0075, railEll(a - ra * 0.44, r * 0.74, ra * 0.16, r * 0.16, 6, 0), '#e5e7eb', '#475569', 0.2);
  }
}

/** Thin coupling/handrail bar on the camera-facing side plane. */
function rotRailSideBar(items, ang, halfB, a0, z0, a1, z1, t, color) {
  const dz = Math.abs(a1 - a0) < 0.001 ? 0 : t / 2;
  const da = Math.abs(a1 - a0) < 0.001 ? t * 0.012 : 0;
  rotRailSideShape(items, ang, halfB, [[a0 - da, z0 - dz], [a1 - da, z1 - dz], [a1 + da, z1 + dz], [a0 + da, z0 + dz]], color, shade(color, 0.55), 0.2);
}

/** Arched-roof coach/van body rotated by `ang`. */
function rotVanBody(items, ang, a0, a1, W, z0, z1, body, roof, rh = 1.1) {
  rotBox(items, ang, a0, a1, -W, W, z0, z1, body, shade(body, 1.08), shade(body, 0.5), 0.45);
  rotPrism(items, ang, rotPtAlong, a0 - 0.004, a1 + 0.004, railArch(W * 1.04, z1, rh, 5), roof, { soft: true, edge: shade(roof, 0.58) });
}

/** Buffers + central couplers on both ends of a rotated rail vehicle. */
function rotBuffers(items, ang, e, W, z = 2.6) {
  const parts = [];
  for (const sg of [-1, 1]) {
    for (const b of [-W * 0.62, W * 0.62]) {
      const a0 = sg > 0 ? e : -e - 0.018;
      const a1 = sg > 0 ? e + 0.018 : -e;
      parts.push([sg * (e + 0.01), () => rotCyl(items, ang, a0, a1, b, z, 0.013, 0.65, '#1f2937', 6, { soft: true, edge: '#0b0e12' })]);
    }
  }
  rotOrder(ang, parts);
}

/** Shared rotated rail chassis: shadow, twin bogies with round wheelsets, underframe, couplers. */
function rotRailChassis(items, ang, L, W) {
  rotShadow(items, ang, L + 0.016, W + 0.022);
  rotOrder(ang, [-L * 0.64, L * 0.64].map((a) => [a, () => {
    rotBox(items, ang, a - 0.044, a + 0.044, -W - 0.01, W + 0.01, 0.2, 1.7, '#111827', '#1f2937', '#05080d', 0.35);
    for (const dx of [-0.032, 0.032]) rotRailWheel(items, ang, a + dx, W + 0.004, 1.1, 0.024, '#334155');
  }]));
  rotBox(items, ang, -L, L, -W, W, 0.8, 2.8, BOGIE, '#333333', '#0d0d0d', 0.45);
  rotBox(items, ang, -L - 0.015, -L + 0.004, -0.02, 0.02, 1.2, 2.2, '#374151', '#4b5563', '#0d0d0d', 0.3);
  rotBox(items, ang, L - 0.004, L + 0.015, -0.02, 0.02, 1.2, 2.2, '#374151', '#4b5563', '#0d0d0d', 0.3);
}

/** Rotated single-arm pantograph on an electric locomotive roof. */
function rotPantograph(items, ang, a, sg, z) {
  rotPost(items, ang, a, -0.032, 0.007, z, z + 0.9, '#e5e7eb', 4);
  rotPost(items, ang, a, 0.032, 0.007, z, z + 0.9, '#e5e7eb', 4);
  rotBox(items, ang, a - 0.026, a + 0.026, -0.042, 0.042, z + 0.85, z + 1.2, '#374151', '#4b5563', '#111827', 0.3);
  const k = a + sg * 0.04, h = a - sg * 0.01;
  for (const b of [-0.028, 0.028]) {
    rotBar(items, ang, [a - sg * 0.018, b, z + 1.2], [k, b, z + 3.6], 0.42, '#1f2937');
    rotBar(items, ang, [k, b, z + 3.6], [h, b, z + 6.0], 0.38, '#1f2937');
  }
  rotBox(items, ang, h - 0.008, h + 0.008, -0.065, 0.065, z + 5.8, z + 6.3, '#9ca3af', '#e5e7eb', '#1f2937', 0.3);
}

/** Rotated roof fan disc on diesel locomotives. */
function rotRailFan(items, ang, a, z, r) {
  const ring = railEll(a, 0, r, r, 10).map(([x, y]) => [x, y, z + 0.06]);
  rotPoly(items, ang, ring, '#2b3038', '#11151a', 0.28);
  const hub = railEll(a, 0, r * 0.6, r * 0.6, 8).map(([x, y]) => [x, y, z + 0.12]);
  rotPoly(items, ang, hub, '#4b5563', '#1f2937', 0.22);
}

/** Rotated lofted cargo heap in an open hopper wagon. */
function rotRailHeap(items, ang, L, W, zt, h, color) {
  const low = [[-W * 0.84, zt], [W * 0.84, zt], [W * 0.48, zt + h * 0.35], [-W * 0.48, zt + h * 0.35]];
  const high = [[-W * 0.84, zt], [W * 0.84, zt], [W * 0.26, zt + h], [-W * 0.26, zt + h]];
  const opt = { edge: shade(color, 0.6), w: 0.28 };
  rotLoft(items, ang, rotPtAlong, -L * 0.9, low, -L * 0.45, high, color, opt);
  rotPrism(items, ang, rotPtAlong, -L * 0.45, L * 0.45, high, color, opt);
  rotLoft(items, ang, rotPtAlong, L * 0.45, high, L * 0.9, low, color, opt);
}

/** Rotated rail locomotives (steam_small, steam_big, diesel, electric, hst) with full 3D geometry. */
function rotEngineItems(items, family, variant, ang) {
  const L = 0.23, W = 0.076;
  if (family === 'steam_small') {
    const [body, line] = RAIL_STEAM_SMALL[variant % RAIL_STEAM_SMALL.length];
    rotShadow(items, ang, L + 0.015, W + 0.022);
    rotBuffers(items, ang, L * 0.97, W, 2.6);
    rotBox(items, ang, -L * 0.96, L * 0.96, -W * 0.62, W * 0.62, 0.9, 3.0, '#1b1f26', '#2a313b', '#07090c', 0.4);
    const R = 2.35, RA = 0.056;
    rotOrder(ang, [0.52, 0.02, -0.48].map((f) => [f * L, () => rotRailWheel(items, ang, f * L, W * 0.88, R, RA, body, true)]));
    rotBox(items, ang, -L * 0.98, L * 0.98, -W, W, 3.0, 3.7, '#20252d', '#3a424d', '#07090c', 0.4);
    const zc = 6.9, rz = 3.1;
    rotOrder(ang, [
      [-L * 0.64, () => {
        rotBox(items, ang, -L * 0.98, -L * 0.3, -W, W, 3.7, 11.0, body, shade(body, 1.15), shade(body, 0.5), 0.45);
        rotSidePatch(items, ang, -L * 0.92, -L * 0.34, W + 0.001, 4.4, 4.8, line);
        rotSidePatch(items, ang, -L * 0.78, -L * 0.5, W + 0.001, 7.6, 10.0, GLASS);
        rotEndPatch(items, ang, true, -L * 0.3 + 0.001, -W * 0.8, -W * 0.18, 8.2, 10.2, GLASS);
        rotEndPatch(items, ang, true, -L * 0.3 + 0.001, W * 0.18, W * 0.8, 8.2, 10.2, GLASS);
        rotPrism(items, ang, rotPtAlong, -L * 0.99, -L * 0.29, railArch(W * 1.08, 11.0, 1.3, 5), '#2b2f36', { soft: true, edge: '#11151a' });
      }],
      [L * 0.2, () => {
        rotCyl(items, ang, -L * 0.32, L * 0.74, 0, zc, W * 0.72, rz, body, 10);
        for (const f of [-0.02, 0.4]) rotCyl(items, ang, f * L - 0.005, f * L + 0.005, 0, zc, W * 0.75, rz * 1.04, line, 10, RAIL_RING);
        rotBox(items, ang, -L * 0.3, L * 0.6, -W, W, 3.7, 8.0, body, shade(body, 1.12), shade(body, 0.5), 0.45);
        rotSidePatch(items, ang, -L * 0.26, L * 0.56, W + 0.001, 7.1, 7.35, line);
        rotSidePatch(items, ang, -L * 0.26, L * 0.56, W + 0.001, 4.4, 4.65, line);
        rotPost(items, ang, L * 0.12, 0, 0.028, zc + rz - 0.4, zc + rz + 2.0, '#c99a2e', 8, 0.022);
      }],
      [L * 0.86, () => {
        rotCyl(items, ang, L * 0.74, L * 0.98, 0, zc, W * 0.76, rz * 1.06, '#24282e', 10, { soft: true, edge: '#0b0d10' });
        rotRailEndShape(items, ang, true, L * 0.98 + 0.002, railEll(0, zc, W * 0.55, rz * 0.8, 10), '#2f343b', '#0b0d10');
        rotPost(items, ang, L * 0.86, 0, 0.021, zc + rz - 0.5, zc + rz + 4.5, '#1a1d22', 8);
        rotPost(items, ang, L * 0.86, 0, 0.03, zc + rz + 3.9, zc + rz + 4.8, '#2a2e35', 8);
        rotBox(items, ang, L * 0.95, L * 1.0, -W, W, 1.6, 3.4, '#b91c1c', '#dc2626', '#7f1d1d', 0.35);
      }],
    ]);
    rotCyl(items, ang, L * 0.7, L * 0.94, rotNearSign(ang) * W * 0.92, 3.0, 0.02, 1.35, '#2a2f36', 8);
    rotRailSideBar(items, ang, W * 0.92, L * 0.52, R * 0.75, -L * 0.48, R * 0.75, 0.55, '#d4d9e0');
    rotRailSideBar(items, ang, W * 0.92, L * 0.78, 3.0, L * 0.52, R * 0.75, 0.45, '#aab2bd');
    rotRailEndShape(items, ang, true, L * 0.99 + 0.002, railEll(0, 4.6, 0.017, 0.7, 6), '#fef9c3', '#a16207');
    rotRailEndShape(items, ang, false, -L * 0.99 - 0.002, railEll(0, 9.2, 0.015, 0.6, 6), '#ef4444', '#7f1d1d');
    return;
  }
  if (family === 'steam_big') {
    const [body, line] = RAIL_STEAM_BIG[variant % RAIL_STEAM_BIG.length];
    rotShadow(items, ang, L + 0.02, W + 0.022);
    rotBuffers(items, ang, L * 0.97, W, 2.6);
    rotBox(items, ang, -L * 0.98, L * 0.96, -W * 0.6, W * 0.6, 0.9, 3.2, '#1b1f26', '#2a313b', '#07090c', 0.4);
    const zc = 7.8, rz = 3.0, R = 2.7, RA = 0.056;
    rotOrder(ang, [
      [-L * 0.68, () => {
        for (const f of [-0.52, -0.7, -0.88]) rotRailWheel(items, ang, f * L, W * 0.86, 1.45, 0.032, '#2a313b');
        rotBox(items, ang, -L * 0.99, -L * 0.4, -W, W, 2.9, 9.2, body, shade(body, 1.1), shade(body, 0.5), 0.45);
        rotSidePatch(items, ang, -L * 0.95, -L * 0.44, W + 0.001, 8.2, 8.5, line);
        rotSidePatch(items, ang, -L * 0.95, -L * 0.44, W + 0.001, 3.6, 3.9, line);
        rotBox(items, ang, -L * 1.0, -L * 0.39, -W * 1.02, W * 1.02, 9.2, 9.7, shade(body, 0.7), shade(body, 0.95), shade(body, 0.45), 0.35);
        rotPrism(items, ang, rotPtAlong, -L * 0.94, -L * 0.44, railArch(W * 0.86, 9.7, 1.8, 4), '#1c1c1f', { top: 1.5, soft: true, edge: '#090a0c' });
      }],
      [-L * 0.2, () => {
        rotBox(items, ang, -L * 0.36, -L * 0.02, -W, W, 4.0, 12.0, body, shade(body, 1.15), shade(body, 0.5), 0.45);
        rotSidePatch(items, ang, -L * 0.32, -L * 0.05, W + 0.001, 4.6, 4.85, line);
        rotSidePatch(items, ang, -L * 0.3, -L * 0.08, W + 0.001, 8.4, 10.8, GLASS);
        rotEndPatch(items, ang, true, -L * 0.02 + 0.001, -W * 0.82, -W * 0.22, 9.0, 11.0, GLASS);
        rotEndPatch(items, ang, true, -L * 0.02 + 0.001, W * 0.22, W * 0.82, 9.0, 11.0, GLASS);
        rotPrism(items, ang, rotPtAlong, -L * 0.37, -L * 0.01, railArch(W * 1.1, 12.0, 1.1, 5), '#2b2f36', { soft: true, edge: '#11151a' });
      }],
      [L * 0.36, () => {
        rotBox(items, ang, -L * 0.02, L * 0.98, -W, W, 3.6, 4.1, '#20252d', '#3a424d', '#07090c', 0.4);
        rotCyl(items, ang, -L * 0.02, L * 0.76, 0, zc, W * 0.7, rz, body, 10);
        for (const f of [0.18, 0.5]) rotCyl(items, ang, f * L - 0.005, f * L + 0.005, 0, zc, W * 0.73, rz * 1.04, line, 10, RAIL_RING);
        rotPost(items, ang, L * 0.34, 0, 0.026, zc + rz - 0.4, zc + rz + 1.8, '#c99a2e', 8, 0.021);
        rotPost(items, ang, L * 0.06, 0, 0.015, zc + rz - 0.3, zc + rz + 1.3, '#c99a2e', 6);
      }],
      [L * 0.87, () => {
        rotCyl(items, ang, L * 0.76, L * 0.97, 0, zc, W * 0.74, rz * 1.06, '#24282e', 10, { soft: true, edge: '#0b0d10' });
        rotRailEndShape(items, ang, true, L * 0.97 + 0.002, railEll(0, zc, W * 0.54, rz * 0.8, 10), '#2f343b', '#0b0d10');
        rotRailEndShape(items, ang, true, L * 0.97 + 0.003, railEll(0, zc, W * 0.08, rz * 0.12, 6), '#cbd5e1', '#475569');
        rotPost(items, ang, L * 0.87, 0, 0.02, zc + rz - 0.5, zc + rz + 3.4, '#1a1d22', 8, 0.024);
        rotPost(items, ang, L * 0.87, 0, 0.028, zc + rz + 2.8, zc + rz + 3.6, '#2a2e35', 8);
        rotBox(items, ang, L * 0.95, L * 1.0, -W, W, 1.8, 3.6, '#b91c1c', '#dc2626', '#7f1d1d', 0.35);
      }],
    ]);
    rotOrder(ang, [0.8, 0.42, -0.08].map((f) => [f * L, () => rotRailWheel(items, ang, f * L, f === 0.8 ? W * 0.86 : W * 0.9, f === 0.8 ? 1.45 : R, f === 0.8 ? 0.032 : RA, f === 0.8 ? '#2a313b' : '#7f1d1d', f !== 0.8)]));
    rotCyl(items, ang, L * 0.62, L * 0.9, rotNearSign(ang) * W * 0.95, 3.1, 0.022, 1.4, '#2a2f36', 8);
    rotRailSideBar(items, ang, W * 0.92, L * 0.42, R * 0.72, -L * 0.08, R * 0.72, 0.58, '#d4d9e0');
    rotRailSideBar(items, ang, W * 0.92, L * 0.7, 3.1, L * 0.42, R * 0.72, 0.45, '#aab2bd');
    rotRailEndShape(items, ang, true, L * 0.98 + 0.002, railEll(0, 4.8, 0.017, 0.7, 6), '#fef9c3', '#a16207');
    rotRailEndShape(items, ang, false, -L * 1.0 - 0.002, railEll(W * 0.5, 4.6, 0.014, 0.6, 6), '#ef4444', '#7f1d1d');
    return;
  }
  if (family === 'diesel') {
    const [body, stripe, roof] = RAIL_DIESEL[variant % RAIL_DIESEL.length];
    rotRailChassis(items, ang, L, W);
    rotBox(items, ang, -L, L, -W, W, 2.8, 3.6, '#2a2f36', '#596270', '#0b0e12', 0.4);
    rotSidePatch(items, ang, -L * 0.98, L * 0.98, W + 0.001, 2.9, 3.5, stripe);
    const hw = W * 0.74;
    rotOrder(ang, [
      [-L * 0.3, () => {
        rotBox(items, ang, -L * 0.97, L * 0.38, -hw, hw, 3.6, 9.8, body, shade(body, 1.12), shade(body, 0.5), 0.45);
        for (let i = 0; i < 4; i++) {
          const g0 = (-0.88 + i * 0.3) * L, g1 = g0 + 0.16 * L;
          rotSidePatch(items, ang, g0, g1, hw + 0.001, 5.6, 8.8, shade(body, 0.62));
        }
        rotSidePatch(items, ang, -L * 0.92, L * 0.34, hw + 0.0015, 4.2, 4.8, stripe);
        for (const f of [-0.72, -0.36]) rotRailFan(items, ang, f * L, 9.8, 0.036);
        rotPost(items, ang, L * 0.12, 0, 0.014, 9.6, 11.2, '#1f2329', 6);
      }],
      [L * 0.58, () => {
        rotBox(items, ang, L * 0.38, L * 0.76, -W, W, 3.6, 12.2, body, roof, shade(body, 0.5), 0.45);
        rotSidePatch(items, ang, L * 0.4, L * 0.74, W + 0.001, 4.2, 4.8, stripe);
        rotSidePatch(items, ang, L * 0.46, L * 0.7, W + 0.001, 8.6, 11.2, GLASS);
        rotEndPatch(items, ang, true, L * 0.76 + 0.001, -W * 0.84, -W * 0.06, 8.6, 11.4, GLASS);
        rotEndPatch(items, ang, true, L * 0.76 + 0.001, W * 0.06, W * 0.84, 8.6, 11.4, GLASS);
        rotBox(items, ang, L * 0.35, L * 0.79, -W * 1.04, W * 1.04, 12.2, 12.8, roof, shade(roof, 1.25), '#1f2329', 0.35);
      }],
      [L * 0.88, () => {
        rotBox(items, ang, L * 0.76, L * 0.99, -W * 0.7, W * 0.7, 3.6, 8.4, body, shade(body, 1.12), shade(body, 0.5), 0.45);
        rotSidePatch(items, ang, L * 0.78, L * 0.97, W * 0.7 + 0.001, 4.2, 4.8, stripe);
        rotEndPatch(items, ang, true, L * 0.99 + 0.001, -W * 0.5, W * 0.5, 3.8, 5.2, stripe);
        rotRailEndShape(items, ang, true, L * 0.99 + 0.003, railEll(0, 7.0, 0.018, 0.75, 8), '#fef9c3', '#a16207');
      }],
    ]);
    rotRailSideBar(items, ang, W + 0.004, -L * 0.95, 6.2, L * 0.36, 6.2, 0.35, '#e5e7eb');
    for (const f of [-0.95, -0.3, 0.36]) rotRailSideBar(items, ang, W + 0.004, f * L, 3.6, f * L, 6.2, 0.35, '#e5e7eb');
    rotEndPatch(items, ang, false, -L * 0.97 - 0.001, -W * 0.5, W * 0.5, 4.6, 5.4, '#ef4444', '#7f1d1d');
    return;
  }
  if (family === 'electric') {
    const [body, band, roof] = RAIL_ELECTRIC[variant % RAIL_ELECTRIC.length];
    rotRailChassis(items, ang, L, W);
    rotBox(items, ang, -L, L, -W, W, 2.8, 12.2, body, shade(body, 1.08), shade(body, 0.5), 0.45);
    rotSidePatch(items, ang, -L, L, W + 0.001, 2.8, 3.8, shade(body, 0.6));
    rotSidePatch(items, ang, -L, L, W + 0.0012, 4.6, 5.4, band);
    rotSidePatch(items, ang, L * 0.74, L * 0.94, W + 0.0012, 8.6, 10.8, GLASS);
    rotSidePatch(items, ang, -L * 0.94, -L * 0.74, W + 0.0012, 8.6, 10.8, GLASS);
    for (let i = 0; i < 4; i++) {
      const a = (-0.4 + i * 0.27) * L;
      rotSidePatch(items, ang, a - L * 0.09, a + L * 0.09, W + 0.0012, 7.2, 10.8, '#3b4451');
    }
    rotEndPatch(items, ang, true, L + 0.001, -W * 0.86, -W * 0.08, 8.4, 11.0, GLASS);
    rotEndPatch(items, ang, true, L + 0.001, W * 0.08, W * 0.86, 8.4, 11.0, GLASS);
    rotEndPatch(items, ang, true, L + 0.001, -W, W, 4.6, 5.4, band);
    rotEndPatch(items, ang, false, -L - 0.001, -W * 0.86, -W * 0.08, 8.4, 11.0, GLASS);
    rotEndPatch(items, ang, false, -L - 0.001, W * 0.08, W * 0.86, 8.4, 11.0, GLASS);
    rotEndPatch(items, ang, false, -L - 0.001, -W, W, 4.6, 5.4, band);
    rotLamps(items, ang, -L, L, W, 6.0, 7.1, { head: '#fef9c3', tail: '#ef4444' });
    rotPrism(items, ang, rotPtAlong, -L, L, railArch(W, 12.2, 0.9, 5), roof, { soft: true, edge: shade(roof, 0.55) });
    rotBox(items, ang, -L * 0.22, L * 0.22, -W * 0.5, W * 0.5, 12.9, 13.9, '#4b5563', '#6b7280', '#1f2937', 0.3);
    // Asymmetric single-arm pantographs (both knees point forward) + cab roof horn so 180° headings are distinct
    rotOrder(ang, [
      [-L * 0.6, () => rotPantograph(items, ang, -L * 0.6, 1, 13.0)],
      [L * 0.6, () => rotPantograph(items, ang, L * 0.6, 1, 13.0)],
    ]);
    rotPost(items, ang, L * 0.82, 0, 0.011, 12.8, 13.8, '#e5e7eb', 4);
    return;
  }
  // HST power car (lofted wedge nose, arched roof, yellow nose flank)
  const band = ['#1e3a8a', '#b91c1c'][variant % 2];
  rotRailChassis(items, ang, L * 0.94, W * 0.95);
  rotOrder(ang, [
    [-L * 0.27, () => {
      rotVanBody(items, ang, -L, L * 0.46, W, 2.8, 11.0, '#f1f5f9', '#cbd5e1', 0.9);
      rotSidePatch(items, ang, -L, L * 0.46, W + 0.001, 2.8, 4.4, '#334155');
      rotSidePatch(items, ang, -L, L * 0.46, W + 0.0012, 6.4, 8.6, band);
      rotSidePatch(items, ang, L * 0.18, L * 0.4, W + 0.0015, 7.0, 8.4, GLASS);
      rotEndPatch(items, ang, false, -L - 0.001, -W * 0.35, W * 0.35, 3.2, 10.2, '#334155');
    }],
    [L * 0.73, () => {
      const sec0 = [[-W, 2.8], [W, 2.8], [W, 11.0], [W * 0.6, 11.7], [-W * 0.6, 11.7], [-W, 11.0]];
      const sec1 = [[-W * 0.55, 2.8], [W * 0.55, 2.8], [W * 0.55, 4.6], [W * 0.3, 5.6], [-W * 0.3, 5.6], [-W * 0.55, 4.6]];
      rotLoft(items, ang, rotPtAlong, L * 0.46, sec0, L, sec1, '#f1f5f9', { edge: '#64748b', w: 0.4 });
      const lerp = (t, p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      const along = (t) => L * 0.46 + (L - L * 0.46) * t;
      const ws = [];
      for (const [t, side] of [[0.18, -1], [0.18, 1], [0.5, 1], [0.5, -1]]) {
        const p = lerp(t, sec0[side > 0 ? 3 : 4], sec1[side > 0 ? 3 : 4]);
        ws.push([along(t), p[0] * 1.05, p[1] + 0.14]);
      }
      rotPoly(items, ang, ws, GLASS, '#0e1722', 0.3);
      const sgn = rotNearSign(ang);
      if (sgn !== 0) {
        const fl = [];
        for (const [t, z0] of [[0.3, 2.9], [1, 2.9], [1, 4.5], [0.3, 7.2]]) {
          const p = lerp(t, sec0[2], sec1[2]);
          fl.push([along(t), sgn * (p[0] + 0.002), z0]);
        }
        rotPoly(items, ang, fl, shade('#facc15', 0.82), '#a16207', 0.3);
      }
      rotEndPatch(items, ang, true, L + 0.001, -W * 0.55, W * 0.55, 2.8, 4.6, '#facc15', '#a16207');
      for (const b of [-W * 0.36, W * 0.36]) rotRailEndShape(items, ang, true, L + 0.002, railEll(b, 3.8, 0.011, 0.5, 6), '#fef9c3', '#a16207');
    }],
  ]);
}

/** Rotated metro car with arched roof, line-colour stripe, and cab windscreen. */
function rotMetroItems(items, line, isEngine, ang) {
  const L = 0.23, W = 0.068;
  const body = '#2a5bb5';
  const stripe = line && /^#[0-9a-fA-F]{6}$/.test(line) ? line : '#dc2626';
  rotRailChassis(items, ang, L, W);
  rotVanBody(items, ang, -L, L, W, 2.6, 10.8, body, '#a3adba', 1.0);
  rotSidePatch(items, ang, -L, L, W + 0.001, 2.6, 3.4, '#1e3a8a');
  rotSidePatch(items, ang, -L, L, W + 0.0012, 3.6, 4.6, stripe);
  rotSidePatch(items, ang, -L, L, W + 0.0012, 5.4, 5.8, '#e2e8f0');
  rotSidePatch(items, ang, -L * 0.92, L * 0.9, W + 0.0012, 6.6, 9.4, GLASS);
  rotSidePatch(items, ang, -L * 0.9, L * 0.88, W + 0.0015, 8.9, 9.3, GLASS_TOP);
  for (const f of [-0.66, -0.22, 0.22, 0.66]) {
    rotSidePatch(items, ang, (f - 0.06) * L, (f + 0.06) * L, W + 0.0014, 3.0, 6.5, '#c7d2e0');
  }
  if (isEngine) {
    rotEndPatch(items, ang, true, L + 0.001, -W, W, 2.6, 10.8, '#1e3a8a');
    rotEndPatch(items, ang, true, L + 0.0014, -W * 0.88, W * 0.88, 6.4, 9.8, GLASS);
    rotEndPatch(items, ang, true, L + 0.0014, -W, W, 3.6, 4.6, stripe);
    rotEndPatch(items, ang, true, L + 0.0016, -W * 0.72, -W * 0.45, 5.0, 5.9, '#fef9c3', '#a16207');
    rotEndPatch(items, ang, true, L + 0.0016, W * 0.45, W * 0.72, 5.0, 5.9, '#fef9c3', '#a16207');
  } else {
    rotEndPatch(items, ang, true, L + 0.001, -W * 0.42, W * 0.42, 3.0, 9.8, '#22272e');
  }
  rotEndPatch(items, ang, false, -L - 0.001, -W * 0.42, W * 0.42, 3.0, 9.8, '#22272e');
}

/** Rotated rail wagon (coach, mail, tank, wood, steel, livestock, boxcar, grain, open hopper). */
function rotWagonItems(items, cargo, fill, ang) {
  const L = 0.225, W = 0.074;
  const q = Math.max(0, Math.min(1, fill || 0));
  rotRailChassis(items, ang, L, W);
  if (cargo === 'PASS') {
    const body = '#1f6f43';
    rotVanBody(items, ang, -L, L, W, 2.8, 10.4, body, '#545c66', 1.2);
    rotSidePatch(items, ang, -L, L, W + 0.001, 2.8, 4.0, shade(body, 0.75));
    rotSidePatch(items, ang, -L, L, W + 0.0012, 9.0, 9.35, '#e8c25a');
    rotSidePatch(items, ang, -L, L, W + 0.0012, 4.6, 4.95, '#e8c25a');
    rotSidePatch(items, ang, -L * 0.88, L * 0.88, W + 0.0012, 6.2, 8.6, GLASS);
    rotEndPatch(items, ang, true, L + 0.001, -W * 0.42, W * 0.42, 3.2, 10.0, '#22272e');
    rotEndPatch(items, ang, false, -L - 0.001, -W * 0.42, W * 0.42, 3.2, 10.0, '#22272e');
  } else if (cargo === 'MAIL') {
    const body = '#b91c1c';
    rotVanBody(items, ang, -L, L, W, 2.8, 10.4, body, '#3f444c', 1.1);
    rotSidePatch(items, ang, -L, L, W + 0.001, 2.8, 3.8, '#1f2329');
    rotSidePatch(items, ang, -L, L, W + 0.0012, 4.4, 4.8, '#f2c230');
    rotSidePatch(items, ang, -L * 0.26, L * 0.26, W + 0.0012, 3.6, 9.6, shade(body, 0.84));
    rotSidePatch(items, ang, -L * 0.85, -L * 0.45, W + 0.0012, 7.0, 8.8, GLASS);
    rotSidePatch(items, ang, L * 0.45, L * 0.85, W + 0.0012, 7.0, 8.8, GLASS);
    rotEndPatch(items, ang, true, L + 0.001, -W * 0.42, W * 0.42, 3.2, 10.0, '#22272e');
    rotEndPatch(items, ang, false, -L - 0.001, -W * 0.42, W * 0.42, 3.2, 10.0, '#22272e');
  } else if (cargo === 'OIL') {
    rotBox(items, ang, -L, L, -W * 0.72, W * 0.72, 2.8, 3.6, '#2a2f36', '#3f4650');
    for (const a of [-L * 0.55, L * 0.55]) rotBox(items, ang, a - 0.012, a + 0.012, -W * 0.8, W * 0.8, 3.6, 4.6, '#2a2f36', '#3f4650');
    rotCyl(items, ang, -L * 0.95, L * 0.95, 0, 7.2, W * 0.86, 3.4, '#d6dce4', 12);
    for (const a of [-L * 0.55, L * 0.55]) rotCyl(items, ang, a - 0.006, a + 0.006, 0, 7.2, W * 0.89, 3.5, '#4b5563', 12, RAIL_RING);
    rotPost(items, ang, 0, 0, 0.036, 10.0, 11.6, '#9aa4b1', 8, 0.03);
    rotRailEndShape(items, ang, true, L * 0.95 + 0.002, railEll(0, 7.2, W * 0.3, 1.1, 8), '#e85d04', '#7c2d12');
    rotRailEndShape(items, ang, false, -L * 0.95 - 0.002, railEll(0, 7.2, W * 0.3, 1.1, 8), '#e85d04', '#7c2d12');
  } else if (cargo === 'WOOD') {
    const deck = '#5b4636';
    rotBox(items, ang, -L, L, -W, W, 2.8, 3.7, deck, shade(deck, 1.2));
    const stakes = [-L * 0.86, -L * 0.3, L * 0.3, L * 0.86];
    const sgn = rotNearSign(ang);
    if (sgn !== 0) {
      for (const a of stakes) rotBox(items, ang, a - 0.006, a + 0.006, -sgn * W - 0.004, -sgn * W + 0.006, 3.7, 8.6, '#3b2f26');
    }
    const c = cargoColor('WOOD') === '#9ca3af' ? '#8b5a2b' : cargoColor('WOOD');
    const n = Math.ceil(q * 6 - 1e-9);
    const logs = [[-0.62, 0], [0, 0], [0.62, 0], [-0.31, 1], [0.31, 1], [0, 2]].slice(0, n);
    const r = W * 0.33, rz = 1.2;
    for (const [bf, row] of logs) {
      const b = bf * W, zc = 3.7 + rz + row * rz * 1.75;
      rotCyl(items, ang, -L * 0.92, L * 0.92, b, zc, r, rz, c, 7, { soft: true, edge: shade(c, 0.6) });
      rotRailEndShape(items, ang, true, L * 0.92 + 0.002, railEll(b, zc, r * 0.8, rz * 0.8, 7), '#d9b382', '#7a5230', 0.22);
      rotRailEndShape(items, ang, false, -L * 0.92 - 0.002, railEll(b, zc, r * 0.8, rz * 0.8, 7), '#d9b382', '#7a5230', 0.22);
    }
    if (sgn !== 0) {
      for (const a of stakes) rotBox(items, ang, a - 0.006, a + 0.006, sgn * W - 0.006, sgn * W + 0.004, 3.7, 8.6, '#3b2f26', '#57463a');
    }
  } else if (cargo === 'STEL') {
    rotBox(items, ang, -L, L, -W, W, 2.8, 3.8, '#3f4650', '#525b68');
    rotSidePatch(items, ang, -L, L, W + 0.001, 3.0, 3.5, '#f2c230');
    const c = cargoColor('STEL') === '#9ca3af' ? '#8b95a5' : cargoColor('STEL');
    const n = Math.ceil(q * 3 - 1e-9);
    for (const f of [-0.6, 0, 0.6]) rotBox(items, ang, f * L - 0.028, f * L + 0.028, -W * 0.7, W * 0.7, 3.8, 4.4, '#2a2f36', '#4b5563');
    rotOrder(ang, [-0.6, 0, 0.6].slice(0, n).map((f) => [f * L, () => {
      const a = f * L, rz = 2.4, ra = 0.044;
      rotPrism(items, ang, rotPtAcross, -W * 0.72, W * 0.72, railEll(a, 4.2 + rz, ra, rz, 12), c, { soft: true, edge: shade(c, 0.7) });
      rotRailSideShape(items, ang, W * 0.72 + 0.002, railEll(a, 4.2 + rz, ra * 0.4, rz * 0.4, 10), '#2a2f36', '#11151a', 0.25);
    }]));
    for (const a of [-L * 0.95, L * 0.95]) rotBox(items, ang, a - 0.008, a + 0.008, -W * 0.9, W * 0.9, 3.8, 6.4, '#2a2f36', '#4b5563');
  } else if (cargo === 'LVST') {
    const body = '#8a4b2a';
    rotVanBody(items, ang, -L, L, W, 2.8, 10.2, body, '#d4cfc4', 0.9);
    rotSidePatch(items, ang, -L * 0.94, L * 0.94, W + 0.001, 4.0, 9.6, '#2a1a10');
    for (let i = 0; i < 4; i++) rotSidePatch(items, ang, -L * 0.94, L * 0.94, W + 0.0014, 4.2 + i * 1.35, 4.9 + i * 1.35, shade(body, 1.15));
  } else if (cargo === 'GOOD') {
    const body = '#a8501f';
    rotVanBody(items, ang, -L, L, W, 2.8, 10.6, body, '#9a948a', 0.9);
    rotSidePatch(items, ang, -L * 0.24, L * 0.24, W + 0.001, 3.4, 10.0, shade(body, 0.85));
    rotSidePatch(items, ang, -L * 0.5, L * 0.5, W + 0.0014, 10.0, 10.3, '#3f444c');
    rotSidePatch(items, ang, -L * 0.5, L * 0.5, W + 0.0014, 3.0, 3.3, '#3f444c');
  } else if (cargo === 'GRAI') {
    const body = '#d8c08a';
    rotPrism(items, ang, rotPtAcross, -W, W, railHopperSec(L, 10.6, 5.6, 2.8, 0.55), body);
    for (const f of [-0.5, 0, 0.5]) rotBox(items, ang, f * L - 0.02, f * L + 0.02, -W * 0.45, W * 0.45, 10.6, 11.2, '#8f8063', '#b6a57f');
  } else {
    const body = cargo === 'IORE' ? '#4f5a68' : '#6b7280';
    const c = cargoColor(cargo);
    rotPrism(items, ang, rotPtAcross, -W, W, railHopperSec(L, 8.4, 5.2, 2.8, 0.6), body);
    rotSidePatch(items, ang, -L, L, W + 0.001, 7.8, 8.4, shade(body, 1.2));
    rotPoly(items, ang, [[-L * 0.93, -W * 0.86, 8.42], [L * 0.93, -W * 0.86, 8.42], [L * 0.93, W * 0.86, 8.42], [-L * 0.93, W * 0.86, 8.42]], q > 0 ? shade(c, 0.9) : '#16191e', q > 0 ? shade(c, 0.6) : '#0b0d10', 0.3);
    if (q > 0.3) rotRailHeap(items, ang, L * 0.96, W, 8.42, (q - 0.25) * (cargo === 'IORE' ? 2.4 : 3.4), c);
  }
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
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorCarSprite(type, color, dir, angleRad) {
  if (style !== 'vector' || !vehicleSvgReady()) return null;
  const t = ((type | 0) % CAR_TYPES.length + CAR_TYPES.length) % CAR_TYPES.length;
  const c = ((color | 0) % CAR_PALETTE.length + CAR_PALETTE.length) % CAR_PALETTE.length;
  const dd = normDir(dir);
  const hasAng = typeof angleRad === 'number' && Number.isFinite(angleRad);
  const bin = angleToBin(resolveHeadingAngle(dd, hasAng ? angleRad : undefined));
  const scale = spriteScale();
  const key = `c:${t}:${c}:${bin}:${scale}`;
  let sp = carSprites.get(key);
  if (!sp) {
    const scene = carScene(t, c, dd, hasAng ? angleRad : undefined);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawVehicleScene(ctx, scene), scale);
    carSprites.set(key, sp);
  }
  return sp;
}

/**
 * Cached vector sprite for a player road-vehicle segment (bus / trolley / tram / truck), or null
 * when the caller must use the classic sprite (classic style, no Path2D/document, or ship parts
 * that stay classic).
 * @param {'loco'|'wagon'|'bus'|'truck'} part
 * @param {number} dir
 * @param {string} cargo
 * @param {number} fill
 * @param {any} [info]
 * @param {string} [gc]
 * @param {number} [sec] articulated part index
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorVehicleSprite(part, dir, cargo, fill, info, gc, sec, angleRad) {
  if (style !== 'vector' || !vehicleSvgReady()) return null;
  if (part !== 'bus' && part !== 'truck' && part !== 'loco' && part !== 'wagon') return null;
  const q = Math.round(Math.max(0, Math.min(1, fill || 0)) * 4) / 4;
  const dd = normDir(dir);
  const hasAng = typeof angleRad === 'number' && Number.isFinite(angleRad);
  const bin = angleToBin(resolveHeadingAngle(dd, hasAng ? angleRad : undefined));
  const mid = info && info.modelId ? info.modelId : '';
  const mode = info && info.roadType === 'tram' ? 'tram' : info && info.livery === 'trolley' ? 'trolley' : 'bus';
  const key = `v:${part}:${bin}:${cargo}:${q}:${mid}:${mode}:${info && info.id !== undefined ? info.id : ''}:${gc || ''}:${info && info.colour ? info.colour : ''}:${info && info.livery ? info.livery : ''}:${info && info.metroLine ? info.metroLine : ''}:${info && info.kind ? info.kind : ''}:${sec | 0}:${style === 'vector' ? spriteScale() : 0}`;
  let sp = vehSprites.get(key);
  if (!sp) {
    const scene = vehicleScene(part, dd, cargo, q, info, gc, sec, hasAng ? angleRad : undefined);
    if (!scene) return null;
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawVehicleScene(ctx, scene), spriteScale());
    vehSprites.set(key, sp);
  }
  return sp;
}

/** Clear both sprite caches (tests / palette change). */
export function clearVehicleSprites() { carSprites.clear(); vehSprites.clear(); }

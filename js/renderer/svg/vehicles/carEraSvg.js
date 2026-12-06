/**
 * SVG-authored Multi-Generation Car & Truck art (render-only, Track 9 + Track 4 16-angle rotation).
 *
 * Fifteen real-life-inspired isometric vehicle generations spanning 1930s Art Deco classics
 * through 2030s electric vehicles and autonomous robotaxis are described as deterministic SVG
 * scenes in sprite space (origin = tile centre, y up negative) and rasterised synchronously with
 * `new Path2D(d)` into a sprite canvas (`sprites/canvas.js` makeSprite) — matching
 * `svg/vehicleSvg.js` with zero raster assets and zero per-frame path construction.
 *
 * Geometry & lighting:
 *  - Smooth 16-angle (22.5-degree) isometric rotation via `./isoAngle.js` (`HEADING_STEPS = 16`),
 *    supporting both legacy 4-direction cardinal bits (1=N, 2=E, 4=S, 8=W) and arbitrary radians.
 *  - Exact sprite anchors: 40x40 (ax=20, ay=28) for cars; 56x56 (ax=28, ay=36.96) for trucks.
 *  - Flat-shaded convex 3D solids with exact back-face culling against the isometric view ray and
 *    directional normal lighting, crisp dark outlines, dark glass with specular highlights,
 *    era-authentic details (fenders, tailfins, wooden stakes, roof racks, spoilers, LED lightbars,
 *    LiDAR domes), and soft rotated ground shadows.
 */
import { HALF_W, HALF_H } from '../../iso.js';
import { makeSprite, spritePixelScale } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';
import {
  HEADING_STEPS,
  resolveHeadingAngle,
  angleToBin,
  binToAngle,
  isoRotPt,
  rotBox,
  rotPoly,
  rotShadow,
  rotEndPatch,
  rotSidePatch,
} from '../isoAngle.js';

/** Sprite boxes/anchors — identical to `svg/vehicleSvg.js`. */
const CAR_SIZE = 40, CAR_AX = 20, CAR_AY = 28;
const TRUCK_SIZE = 56, TRUCK_AX = 28, TRUCK_AY = 36.96;

/** Shared material & lighting colours. */
const INK = '#12171f';
const GLASS = '#243244';
const GLASS_DARK = '#172230';
const GLASS_TOP = '#426080';
const CHROME = '#dde5ee';
const CHROME_EDGE = '#6e7c8c';
const TYRE = '#1b2027';
const HUB = '#9aa4b1';
const WHITEWALL = '#efe9d8';
const HEAD_WARM = '#fff4bd';
const HEAD_LED = '#e4f9ff';
const TAIL_RED = '#e5484d';
const TAIL_LED = '#ff364a';
const CYAN_GLOW = '#22d3ee';
const CYAN_BRIGHT = '#a5f3fc';
const DEFAULT_COLOR = '#3b82f6';

/** Ordered list of all 15 car & truck generation IDs. */
export const CAR_ERA_IDS = Object.freeze([
  // Gen 1 (1930s–1950s Classic)
  'car_1930s_coupe',
  'car_1950s_cruiser',
  'truck_1940s_flatbed',
  // Gen 2 (1960s–1980s Retro)
  'car_1970s_sedan',
  'car_1970s_hatch',
  'car_1980s_wagon',
  'truck_1970s_cabover',
  // Gen 3 (1990s–2010s Modern)
  'car_2000s_sedan',
  'car_2000s_suv',
  'car_2000s_sports',
  'truck_modern_semi',
  // Gen 4 (2020s–2030s Electric & Autonomous)
  'car_2025_ev_sedan',
  'car_2025_ev_suv',
  'car_2030_robotaxi',
  'truck_ev_semi',
]);

/** Metadata mapping each generation ID to { era, year, name, kind }. */
export const CAR_ERA_META = Object.freeze({
  car_1930s_coupe: Object.freeze({ era: 'gen1', year: 1936, name: '1930s Art Deco Coupe', kind: 'car' }),
  car_1950s_cruiser: Object.freeze({ era: 'gen1', year: 1957, name: '1950s Chrome Cruiser', kind: 'car' }),
  truck_1940s_flatbed: Object.freeze({ era: 'gen1', year: 1946, name: '1940s Stake Flatbed', kind: 'truck' }),
  car_1970s_sedan: Object.freeze({ era: 'gen2', year: 1975, name: '1970s Boxy Sedan', kind: 'car' }),
  car_1970s_hatch: Object.freeze({ era: 'gen2', year: 1978, name: '1970s Compact Hatch', kind: 'car' }),
  car_1980s_wagon: Object.freeze({ era: 'gen2', year: 1984, name: '1980s Family Wagon', kind: 'car' }),
  truck_1970s_cabover: Object.freeze({ era: 'gen2', year: 1976, name: '1970s Cab-Over Truck', kind: 'truck' }),
  car_2000s_sedan: Object.freeze({ era: 'gen3', year: 2004, name: '2000s Aero Sedan', kind: 'car' }),
  car_2000s_suv: Object.freeze({ era: 'gen3', year: 2008, name: '2000s Crossover SUV', kind: 'car' }),
  car_2000s_sports: Object.freeze({ era: 'gen3', year: 2006, name: '2000s Wedge Sports Coupe', kind: 'car' }),
  truck_modern_semi: Object.freeze({ era: 'gen3', year: 2008, name: '2000s Sleeper Semi-Truck', kind: 'truck' }),
  car_2025_ev_sedan: Object.freeze({ era: 'gen4', year: 2025, name: '2025 Fastback EV Sedan', kind: 'car' }),
  car_2025_ev_suv: Object.freeze({ era: 'gen4', year: 2026, name: '2025 Geometric EV SUV', kind: 'car' }),
  car_2030_robotaxi: Object.freeze({ era: 'gen4', year: 2030, name: '2030 Autonomous Robotaxi', kind: 'car' }),
  truck_ev_semi: Object.freeze({ era: 'gen4', year: 2028, name: '2030 Electric Aero Semi', kind: 'truck' }),
});

// ---------------------------------------------------------------------------------------------
// Low-level isometric projection & convex-solid helpers (aligned with svg/vehicleSvg.js)
// ---------------------------------------------------------------------------------------------

/** SVG coordinate rounding (0.1 px is plenty at 2x/4x source resolution). */
const f1 = (n) => Math.round(n * 10) / 10;

/** Screen px covered by one tile step along u or v. */
const ROAD_PX = Math.hypot(HALF_W, HALF_H);
/** Tile -> height-px scale used for face-shading normals. */
const ROAD_NS = 29;
/** View ray towards the camera in (u, v, z px). */
const ROAD_VIEW_Z = 2 * HALF_H;

/** Normalise a dir bit to the four supported travel directions (1=N, 2=E, 4=S, 8=W). */
function normDir(dir) {
  return dir === 1 || dir === 2 || dir === 4 || dir === 8 ? dir : 2;
}

/** Validate a '#rrggbb' colour string with safe fallback. */
function normColor(color) {
  return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : DEFAULT_COLOR;
}

/** Road drawing context for an arbitrary quantized heading angle (16 bins = 22.5-deg steps). */
function roadCtx(items, dir, angleRad = null) {
  const rawAng = resolveHeadingAngle(normDir(dir), angleRad);
  const bin = angleToBin(rawAng, HEADING_STEPS);
  const ang = binToAngle(bin, HEADING_STEPS);
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const endVis = cos + sin;   // >0 front visible, <0 rear visible, ~0 pure side profile
  const sideVis = cos - sin;  // >0 starboard (+b) visible, <0 port (-b) visible, ~0 head/tail-on
  const vis = endVis > 1e-6 ? 1 : endVis < -1e-6 ? -1 : 0;
  const sideSign = sideVis >= -1e-6 ? 1 : -1;
  const sideVisible = Math.abs(sideVis) > 1e-6;
  return { items, ang, bin, cos, sin, endVis, sideVis, vis, sideSign, sideVisible };
}

/** Vehicle-local [f, b, z] -> tile-space [u, v, z]. (+f = front, +b = camera-facing side). */
function roadW(R, p) {
  const a = p[0];
  const b = p[1] * R.sideSign;
  return [a * R.cos - b * R.sin, a * R.sin + b * R.cos, p[2]];
}

/** Project a vehicle-local [f, b, z] point to isometric sprite-space [sx, sy]. */
function roadPt(R, p) {
  return isoRotPt(p[0], p[1] * R.sideSign, p[2], R.ang);
}

/** Flat decal face from vehicle-local points (no culling/shading). */
function roadFace(R, pts, fill, stroke, w) {
  const truePts = pts.map(([f, b, z]) => [f, b * R.sideSign, z]);
  rotPoly(R.items, R.ang, truePts, fill, stroke === undefined ? shade(fill, 0.62) : stroke, w || 0.35);
}

/** Directional light factor for an outward face normal in (u, v, z px). */
function roadLight(nx, ny, nz) {
  const x = nx / ROAD_NS, y = ny / ROAD_NS;
  const m = Math.hypot(x, y, nz) || 1;
  const X = x / m, Y = y / m, Z = nz / m;
  return 1.12 * Math.max(0, Z) ** 2 + 0.84 * Math.max(0, Y) ** 2 + 0.68 * Math.max(0, X) ** 2
    + 0.97 * (Math.min(0, X) ** 2 + Math.min(0, Y) ** 2) + 0.5 * Math.min(0, Z) ** 2;
}

/**
 * Convex 3D solid with exact back-face culling and normal-based flat shading at any heading angle.
 * @param {object} R road context
 * @param {Array<{p:number[][],c:string}>} faces
 * @param {{edge?:string,w?:number,flat?:boolean}} [o]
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
    const truePts = faces[i].p.map(([f, b, z]) => [f, b * R.sideSign, z]);
    rotPoly(R.items, R.ang, truePts, fill, o.edge || shade(c, 0.58), o.w || 0.4);
  });
}

/** Tapered rectangular prism: bottom f0..f1 x ±w0 at z0, top g0..g1 x ±w1 at z1. */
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

/** Straight axis-aligned box symmetric in b (delegates to shared `rotBox`). */
function roadBox(R, f0, f1, w, z0, z1, col, o = {}) {
  if (o.flat || o.front || o.rear || o.side) {
    roadPrism(R, f0, f1, w, z0, f0, f1, w, z1, col, o);
    return;
  }
  const topCol = o.top ? shade(o.top, 1.1) : undefined;
  rotBox(R.items, R.ang, f0, f1, -w, w, z0, z1, col, topCol, o.edge || shade(col, 0.58), o.w || 0.4);
}

/** Off-centre box f0..f1 x b0..b1 x z0..z1 (delegates to shared `rotBox`). */
function roadBoxB(R, f0, f1, b0, b1, z0, z1, col, o = {}) {
  if (o.flat || o.front || o.rear || o.side) {
    const B = [[f0, b0, z0], [f1, b0, z0], [f1, b1, z0], [f0, b1, z0]];
    const T = [[f0, b0, z1], [f1, b0, z1], [f1, b1, z1], [f0, b1, z1]];
    roadSolid(R, [
      { p: [B[0], B[3], T[3], T[0]], c: o.rear || col },
      { p: [B[1], B[2], T[2], T[1]], c: o.front || col },
      { p: [B[0], B[1], T[1], T[0]], c: o.side || col },
      { p: [B[3], B[2], T[2], T[3]], c: o.side || col },
      { p: T, c: o.top || col },
    ], o);
    return;
  }
  const sb0 = b0 * R.sideSign;
  const sb1 = b1 * R.sideSign;
  const topCol = o.top ? shade(o.top, 1.1) : undefined;
  rotBox(R.items, R.ang, f0, f1, Math.min(sb0, sb1), Math.max(sb0, sb1), z0, z1, col, topCol, o.edge || shade(col, 0.58), o.w || 0.4);
}

/** Off-centre tapered prism (for sculpted fenders, sloped fins, wing pylons). */
function roadPrismB(R, f0, f1, b0, b1, z0, g0, g1, c0, c1, z1, col, o = {}) {
  const B = [[f0, b0, z0], [f1, b0, z0], [f1, b1, z0], [f0, b1, z0]];
  const T = [[g0, c0, z1], [g1, c0, z1], [g1, c1, z1], [g0, c1, z1]];
  roadSolid(R, [
    { p: [B[0], B[3], T[3], T[0]], c: o.rear || col },
    { p: [B[1], B[2], T[2], T[1]], c: o.front || col },
    { p: [B[0], B[1], T[1], T[0]], c: o.side || col },
    { p: [B[3], B[2], T[2], T[3]], c: o.side || col },
    { p: T, c: o.top || col },
  ], o);
}

/** Box with softly bevelled/rounded top cap. */
function roadRoundBox(R, f0, f1, w, z0, z1, col, o = {}) {
  const r = o.round || 0.45;
  roadBox(R, f0, f1, w, z0, z1 - r, col, o);
  const ins = o.inset || 0.005;
  roadPrism(R, f0, f1, w, z1 - r, f0 + ins, f1 - ins, w - ins * 0.8, z1, o.top || col, { ...o, top: o.top || col });
}

/** Horizontal cylinder along f (n-gon), radius rb across and rz up around zc. */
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

/** Vertical cylinder/turret (for LiDAR dome, sensor pods, exhaust stacks). */
function roadPost(R, fc, bc, rf, rb, z0, z1, col, o = {}) {
  const n = o.n || 10;
  const bot = [], top = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n * Math.PI * 2;
    const f = fc + Math.cos(t) * rf;
    const b = bc + Math.sin(t) * rb;
    bot.push([f, b, z0]);
    top.push([f, b, z1]);
  }
  const faces = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push({ p: [bot[i], bot[j], top[j], top[i]], c: col });
  }
  faces.push({ p: top, c: o.top || col });
  roadSolid(R, faces, o);
}

/** Decal quad on the camera-facing vertical side plane at half-width |b| (culled when edge-on). */
function roadSide(R, f0, f1, b, z0, z1, fill, stroke) {
  const st = stroke === undefined ? shade(fill, 0.62) : stroke;
  rotSidePatch(R.items, R.ang, f0, f1, Math.abs(b), z0, z1, fill, st);
}

/** Decal quad on a vertical end plane f (culled unless that end faces the camera). */
function roadEnd(R, f, b0, b1, z0, z1, fill, stroke) {
  const st = stroke === undefined ? shade(fill, 0.62) : stroke;
  const isFront = f >= 0;
  const sb0 = b0 * R.sideSign;
  const sb1 = b1 * R.sideSign;
  rotEndPatch(R.items, R.ang, isFront, f, Math.min(sb0, sb1), Math.max(sb0, sb1), z0, z1, fill, st);
}

/** Decal quad on a horizontal plane z. */
function roadTop(R, f0, f1, b0, b1, z, fill, stroke, w) {
  roadFace(R, [[f0, b0, z], [f1, b0, z], [f1, b1, z], [f0, b1, z]], fill, stroke, w);
}

/** Thin ribbon bar between two local points. */
function roadBar(R, p0, p1, t, fill) {
  if (!R.sideVisible) return;
  roadFace(R, [p0, p1, [p1[0], p1[1], p1[2] + t], [p0[0], p0[1], p0[2] + t]], fill, shade(fill, 0.6), 0.3);
}

/** Soft two-pass rotated elliptical ground shadow centred on the vehicle. */
function roadShadow(R, f0, f1, w) {
  const halfLen = (f1 - f0) / 2 + 0.026;
  const halfWid = w + 0.020;
  rotShadow(R.items, R.ang, halfLen * 1.08, halfWid * 1.15, 'rgba(12,18,28,0.14)');
  rotShadow(R.items, R.ang, halfLen * 0.88, halfWid * 0.90, 'rgba(12,18,28,0.18)');
}

/** Wheel disc in side plane b, centre f, radius r px. style: 'std' | 'whitewall' | 'alloy' | 'aero'. */
function roadWheel(R, f, b, r, hub = true, style = 'std') {
  const k = r / ROAD_PX;
  // Sanity-check screen projection of wheel centre via isoRotPt
  const [cx] = roadPt(R, [f, b, r]);
  if (!Number.isFinite(cx)) return;
  const pts = [], wp = [], hp = [];
  for (let i = 0; i < 10; i++) {
    const t = i / 10 * Math.PI * 2;
    const cf = Math.cos(t) * k, sz = Math.sin(t) * r;
    pts.push([f + cf, b, r + sz]);
    wp.push([f + cf * 0.68, b + 0.0004, r + sz * 0.68]);
    hp.push([f + cf * (style === 'aero' ? 0.58 : 0.44), b + 0.0007, r + sz * (style === 'aero' ? 0.58 : 0.44)]);
  }
  roadFace(R, pts, TYRE, '#0b0e12', 0.35);
  if (!hub) return;
  if (style === 'whitewall') {
    roadFace(R, wp, WHITEWALL, '#bdb5a1', 0.2);
    roadFace(R, hp, CHROME, '#5b6470', 0.25);
  } else if (style === 'aero') {
    roadFace(R, hp, '#334155', '#94a3b8', 0.28);
    // central aero hub dot
    const cp = [];
    for (let i = 0; i < 6; i++) {
      const t = i / 6 * Math.PI * 2;
      cp.push([f + Math.cos(t) * k * 0.22, b + 0.0009, r + Math.sin(t) * r * 0.22]);
    }
    roadFace(R, cp, '#cbd5e1', null);
  } else if (style === 'alloy') {
    roadFace(R, hp, '#cbd5e1', '#475569', 0.25);
  } else {
    roadFace(R, hp, HUB, '#5b6470', 0.25);
  }
}

/** Wheel arch shadow behind a near wheel. */
function roadArch(R, f, b, r, col) {
  const k = r / ROAD_PX, pts = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6 * Math.PI;
    pts.push([f + Math.cos(t) * k, b, r * 0.85 + Math.sin(t) * r]);
  }
  roadFace(R, pts, col, null);
}

/** Far-side or near-side wheel sets (switches to symmetric tyre treads at head/tail-on angles). */
function roadWheels(R, fs, W, r, which, archCol, style = 'std') {
  if (!R.sideVisible) {
    if (which !== 'far') return;
    const k = r / ROAD_PX;
    const tw = Math.min(0.014, W * 0.26);
    for (const f of fs) {
      rotBox(R.items, R.ang, f - k * 0.8, f + k * 0.8, -W - 0.001, -W + tw, 0, r * 1.45, TYRE, TYRE, '#0b0e12', 0.3);
      rotBox(R.items, R.ang, f - k * 0.8, f + k * 0.8, W - tw, W + 0.001, 0, r * 1.45, TYRE, TYRE, '#0b0e12', 0.3);
    }
    return;
  }
  for (const f of fs) {
    if (which === 'far') roadWheel(R, f, -W + 0.004, r, false, style);
    else {
      if (archCol) roadArch(R, f, W + 0.0008, r * 1.22, archCol);
      roadWheel(R, f, W + 0.0016, r, true, style);
    }
  }
}

/** Head/tail lamps on the camera-facing end plus corner side markers. */
function roadLamps(R, L, W, z0, z1, opt = {}) {
  const fEnd = opt.f1 != null ? opt.f1 : L;
  const rEnd = opt.f0 != null ? opt.f0 : -L;
  const headCol = opt.head || HEAD_WARM;
  const tailCol = opt.tail || TAIL_RED;
  const i0 = opt.in != null ? opt.in : 0.42;
  const i1 = opt.out != null ? opt.out : 0.86;
  if (R.vis !== 0) {
    const isFront = R.vis > 0;
    const col = isFront ? headCol : tailCol;
    const fv = isFront ? fEnd + 0.0009 : rEnd - 0.0009;
    const st = shade(col, 0.55);
    if (opt.lightbar) {
      rotEndPatch(R.items, R.ang, isFront, fv, -W * i1, W * i1, z0, z1, col, st);
    } else {
      rotEndPatch(R.items, R.ang, isFront, fv, W * i0, W * i1, z0, z1, col, st);
      rotEndPatch(R.items, R.ang, isFront, fv, -W * i1, -W * i0, z0, z1, col, st);
    }
  }
  const m = opt.marker != null ? opt.marker : 0.011;
  rotSidePatch(R.items, R.ang, fEnd - m, fEnd, W + 0.0014, z0, z1, headCol, null);
  rotSidePatch(R.items, R.ang, rEnd, rEnd + m, W + 0.0014, z0, z1, tailCol, null);
}

/** Sort parts far-to-near along travel axis: parts = [[fCentre, drawFn], ...]. */
function roadOrder(R, parts) {
  parts.sort((p, q) => (p[0] - q[0]) * R.endVis);
  for (const p of parts) p[1]();
}

/** Bilinear point on a quad (rear-bottom, front-bottom, front-top, rear-top). */
function roadLerpQuad(Q, u, v) {
  const lerp = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
  return lerp(lerp(Q[0], Q[1], u), lerp(Q[3], Q[2], u), v);
}

/** Specular glass highlight streak on a sloped greenhouse quad Q. */
function glassSheen(R, Q, u0 = 0.16, u1 = 0.25) {
  if (!R.sideVisible) return;
  roadFace(R, [
    roadLerpQuad(Q, u0, 0.1),
    roadLerpQuad(Q, u1, 0.1),
    roadLerpQuad(Q, u1 + 0.06, 0.88),
    roadLerpQuad(Q, u0 + 0.06, 0.88),
  ], GLASS_TOP, null);
}

/** Painted pillar bar across a sloped greenhouse quad Q. */
function quadPillar(R, Q, u0, u1, col) {
  if (!R.sideVisible) return;
  roadFace(R, [
    roadLerpQuad(Q, u0, 0),
    roadLerpQuad(Q, u1, 0),
    roadLerpQuad(Q, u1, 1),
    roadLerpQuad(Q, u0, 1),
  ], col, null);
}

// ---------------------------------------------------------------------------------------------
// Gen 1 (1930s–1950s Classic)
// ---------------------------------------------------------------------------------------------

/**
 * 1930s Art Deco Coupe:
 * Sculpted curved fenders, dark running boards, tall narrow chrome radiator grille,
 * protruding bullet headlamps, rounded teardrop cabin, whitewall tires.
 */
function build1930sCoupe(R, col) {
  const L = 0.118, W = 0.047, wr = 1.32;
  const wf = [-L * 0.62, L * 0.62];
  const fenderCol = shade(col, 0.86);
  roadShadow(R, -L, L, W + 0.005);
  roadWheels(R, wf, W, wr, 'far', null, 'whitewall');

  // Far-side curved fenders & running board
  roadPrismB(R, L * 0.34, L * 0.90, -W, -W * 0.56, 0.9, L * 0.42, L * 0.82, -W * 0.96, -W * 0.56, 2.55, fenderCol);
  roadPrismB(R, -L * 0.92, -L * 0.32, -W, -W * 0.56, 0.9, -L * 0.84, -L * 0.38, -W * 0.96, -W * 0.56, 2.55, fenderCol);
  roadBoxB(R, -L * 0.36, L * 0.36, -W * 0.98, -W * 0.58, 0.78, 1.18, '#232830');

  // Narrow Art Deco central body & tall sculpted hood
  roadPrism(R, -L * 0.84, L * 0.86, W * 0.62, 1.0, -L * 0.76, L * 0.84, W * 0.56, 3.35, col);
  // Sculpted hood crown
  roadPrism(R, 0.0, L * 0.84, W * 0.56, 3.35, 0.02, L * 0.80, W * 0.36, 3.72, shade(col, 1.05));
  // Tall narrow chrome radiator grille at the nose
  roadPrism(R, L * 0.84, L * 0.94, W * 0.46, 1.05, L * 0.82, L * 0.91, W * 0.40, 3.62, CHROME, { edge: CHROME_EDGE });
  // Rounded teardrop cabin & sloping fastback tail
  roadPrism(R, -L * 0.62, L * 0.14, W * 0.60, 3.25, -L * 0.42, -L * 0.02, W * 0.46, 5.75, GLASS, { top: col, edge: shade(col, 0.5) });
  // Fastback teardrop tail bustle behind cabin
  roadPrism(R, -L * 0.86, -L * 0.56, W * 0.58, 2.6, -L * 0.66, -L * 0.42, W * 0.44, 4.3, col);
  // Roof crown & chrome spine
  roadPrism(R, -L * 0.42, -L * 0.02, W * 0.46, 5.75, -L * 0.36, -L * 0.06, W * 0.32, 6.05, shade(col, 1.06));
  const Q = [[-L * 0.62, W * 0.60, 3.25], [L * 0.14, W * 0.60, 3.25], [-L * 0.02, W * 0.46, 5.75], [-L * 0.42, W * 0.46, 5.75]];
  glassSheen(R, Q, 0.22, 0.32);

  // Near-side running board & sculpted curved fenders
  roadBoxB(R, -L * 0.36, L * 0.36, W * 0.58, W * 0.98, 0.78, 1.18, '#232830');
  roadPrismB(R, L * 0.34, L * 0.90, W * 0.56, W, 0.9, L * 0.42, L * 0.82, W * 0.56, W * 0.96, 2.55, fenderCol);
  roadPrismB(R, -L * 0.92, -L * 0.32, W * 0.56, W, 0.9, -L * 0.84, -L * 0.38, W * 0.56, W * 0.96, 2.55, fenderCol);
  // Hood side louvers
  for (let i = 0; i < 3; i++) {
    const f = L * (0.28 + i * 0.14);
    roadSide(R, f, f + 0.004, W * 0.60 + 0.001, 2.1, 3.0, shade(col, 0.55), null);
  }

  // Chrome bumpers front & rear
  roadBox(R, L * 0.93, L * 1.0, W * 0.92, 0.95, 1.45, CHROME, { edge: CHROME_EDGE });
  roadBox(R, -L * 1.0, -L * 0.92, W * 0.90, 0.95, 1.45, CHROME, { edge: CHROME_EDGE });

  // Protruding bullet headlamps
  for (const b of [-W * 0.62, W * 0.62]) {
    roadTube(R, L * 0.74, L * 0.92, 0.008, 2.75, 0.48, CHROME, { b, n: 6, cap: HEAD_WARM, edge: CHROME_EDGE });
  }
  if (R.vis > 0) {
    // Radiator vertical slats
    for (const b of [-W * 0.24, 0, W * 0.24]) {
      roadEnd(R, L * 0.94 + 0.0008, b - 0.0015, b + 0.0015, 1.45, 3.45, '#3b4452', null);
    }
  } else if (R.vis < 0) {
    roadEnd(R, -L * 0.92 - 0.0008, -W * 0.76, -W * 0.52, 1.85, 2.35, TAIL_RED, '#7f1d1d', 0.25);
    roadEnd(R, -L * 0.92 - 0.0008, W * 0.52, W * 0.76, 1.85, 2.35, TAIL_RED, '#7f1d1d', 0.25);
  }
  roadWheels(R, wf, W, wr, 'near', '#161b22', 'whitewall');
}

/**
 * 1950s Chrome Cruiser (Bel Air / Volga inspired):
 * Two-tone cream roof, flared rear tailfins, heavy chrome bumpers & side spear,
 * wide wraparound windshield, whitewall tires.
 */
function build1950sCruiser(R, col) {
  const L = 0.130, W = 0.049, wr = 1.24;
  const wf = [-L * 0.62, L * 0.62];
  const cream = '#f5efe0';
  roadShadow(R, -L, L, W + 0.004);
  roadWheels(R, wf, W, wr, 'far', null, 'whitewall');

  // Long sculpted cruiser body
  roadPrism(R, -L, L, W, 0.85, -L + 0.005, L - 0.012, W, 3.05, col);
  // Two-tone cream lower rear-quarter insert & chrome side spear
  roadSide(R, -L * 0.94, L * 0.12, W + 0.0007, 1.35, 2.25, cream, null);
  roadSide(R, -L * 0.96, L * 0.90, W + 0.0011, 2.25, 2.55, CHROME, CHROME_EDGE, 0.2);

  // Far-side flared rear tailfin
  roadPrismB(R, -L, -L * 0.34, -W, -W * 0.76, 2.95, -L - 0.004, -L * 0.42, -W * 1.02, -W * 0.82, 4.35, col);
  // Wide wraparound greenhouse with two-tone cream roof
  const c0 = -L * 0.44, c1 = L * 0.30;
  roadPrism(R, c0, c1, W * 0.92, 3.05, c0 + 0.020, c1 - 0.032, W * 0.76, 5.35, GLASS, { top: cream, edge: CHROME_EDGE, w: 0.45 });
  roadPrism(R, c0 + 0.020, c1 - 0.032, W * 0.76, 5.35, c0 + 0.028, c1 - 0.040, W * 0.66, 5.65, cream, { edge: '#b5ac96' });
  const Q = [[c0, W * 0.92, 3.05], [c1, W * 0.92, 3.05], [c1 - 0.032, W * 0.76, 5.35], [c0 + 0.020, W * 0.76, 5.35]];
  quadPillar(R, Q, 0.48, 0.53, CHROME);
  quadPillar(R, Q, 0.92, 0.97, CHROME);
  glassSheen(R, Q, 0.16, 0.26);

  // Near-side flared rear tailfin with chrome top ridge
  roadPrismB(R, -L, -L * 0.34, W * 0.76, W, 2.95, -L - 0.004, -L * 0.42, W * 0.82, W * 1.02, 4.35, col);
  roadBar(R, [-L - 0.004, W * 0.98, 4.3], [-L * 0.42, W * 0.94, 4.15], 0.28, CHROME);

  // Heavy wraparound chrome bumpers
  roadBox(R, L - 0.002, L + 0.009, W * 1.02, 0.95, 1.65, CHROME, { edge: CHROME_EDGE });
  roadBox(R, -L - 0.009, -L + 0.002, W * 1.02, 0.95, 1.65, CHROME, { edge: CHROME_EDGE });

  // Chrome eggcrate grille & lamps
  if (R.vis > 0) {
    roadEnd(R, L + 0.001, -W * 0.52, W * 0.52, 1.65, 2.55, CHROME, '#475569', 0.25);
    roadEnd(R, L + 0.0014, -W * 0.44, W * 0.44, 1.80, 2.40, '#2c3642', null);
  } else if (R.vis < 0) {
    // Fin-tip taillights
    roadEnd(R, -L - 0.0045, -W * 1.0, -W * 0.78, 3.1, 4.1, TAIL_RED, '#7f1d1d', 0.25);
    roadEnd(R, -L - 0.0045, W * 0.78, W * 1.0, 3.1, 4.1, TAIL_RED, '#7f1d1d', 0.25);
  }
  roadLamps(R, L, W, 2.0, 2.75, { head: HEAD_WARM, tail: TAIL_RED, in: 0.56, out: 0.92 });
  roadWheels(R, wf, W, wr, 'near', shade(col, 0.48), 'whitewall');
}

/**
 * 1940s Vintage Stake Flatbed Truck:
 * Conventional rounded hood cab, vertical chrome radiator grille, front fenders,
 * wooden planked flatbed with stake side rails and strapped cargo crates.
 */
function build1940sFlatbed(R, col) {
  const L = 0.215, W = 0.064, wr = 1.85;
  const wf = [-L * 0.64, L * 0.68];
  const wood = '#8f6138';
  const woodDark = '#5c3c1e';
  const woodLight = '#b58352';

  roadShadow(R, -L, L, W + 0.006);
  roadWheels(R, wf, W, wr, 'far');
  // Steel ladder chassis
  roadBox(R, -L * 0.94, L * 0.94, W * 0.74, 1.2, 2.15, '#272c33');

  const cab = () => {
    // Far front fender
    roadPrismB(R, L * 0.54, L * 0.94, -W, -W * 0.62, 1.3, L * 0.60, L * 0.88, -W * 0.96, -W * 0.62, 3.2, shade(col, 0.84));
    // Rounded vintage hood (narrower than cab)
    roadPrism(R, L * 0.54, L * 0.96, W * 0.64, 2.15, L * 0.54, L * 0.93, W * 0.56, 4.95, col);
    roadPrism(R, L * 0.54, L * 0.93, W * 0.56, 4.95, L * 0.54, L * 0.89, W * 0.40, 5.45, shade(col, 1.06));
    // Upright rounded cab behind hood
    roadRoundBox(R, L * 0.16, L * 0.56, W * 0.92, 2.15, 7.65, col, { round: 0.65, inset: 0.008 });
    // Cab side window
    roadSide(R, L * 0.22, L * 0.50, W * 0.92 + 0.001, 4.85, 6.75, GLASS, shade(col, 0.5));
    // Split front windshield & sun visor
    if (R.vis > 0) {
      roadEnd(R, L * 0.56 + 0.001, -W * 0.80, -W * 0.05, 5.15, 6.85, GLASS, shade(col, 0.5));
      roadEnd(R, L * 0.56 + 0.001, W * 0.05, W * 0.80, 5.15, 6.85, GLASS, shade(col, 0.5));
      // Tall chrome vertical radiator grille
      roadEnd(R, L * 0.96 + 0.001, -W * 0.46, W * 0.46, 2.25, 4.85, CHROME, CHROME_EDGE, 0.3);
      roadEnd(R, L * 0.96 + 0.0015, -W * 0.36, W * 0.36, 2.45, 4.65, '#2b3440', null);
      for (const b of [-W * 0.18, 0, W * 0.18]) {
        roadEnd(R, L * 0.96 + 0.002, b - 0.0015, b + 0.0015, 2.45, 4.65, CHROME, null);
      }
    }
    // Near front fender & running board
    roadBoxB(R, L * 0.18, L * 0.56, W * 0.66, W * 0.98, 1.25, 1.75, '#262b32');
    roadPrismB(R, L * 0.54, L * 0.94, W * 0.62, W, 1.3, L * 0.60, L * 0.88, W * 0.62, W * 0.96, 3.2, shade(col, 0.84));
    // Round fender headlamps & front steel bumper
    for (const b of [-W * 0.72, W * 0.72]) {
      roadTube(R, L * 0.82, L * 0.96, 0.009, 3.35, 0.55, CHROME, { b, n: 6, cap: HEAD_WARM, edge: CHROME_EDGE });
    }
    roadBox(R, L * 0.95, L * 1.0, W * 0.96, 1.45, 2.15, '#475569');
  };

  const bed = () => {
    const b0 = -L, b1 = L * 0.12;
    // Wooden planked flatbed deck
    roadBox(R, b0, b1, W * 1.04, 2.15, 2.95, wood, { top: woodLight, edge: woodDark });
    // Far-side wooden stakes & horizontal rails
    const stakes = [b0 + 0.008, b0 + (b1 - b0) * 0.34, b0 + (b1 - b0) * 0.67, b1 - 0.008];
    for (const f of stakes) {
      roadBoxB(R, f - 0.005, f + 0.005, -W * 1.04, -W * 0.94, 2.95, 5.75, woodDark);
    }
    for (const z of [3.4, 4.35, 5.25]) {
      roadBoxB(R, b0 + 0.004, b1 - 0.004, -W * 1.04, -W * 0.96, z, z + 0.42, wood, { edge: woodDark });
    }
    // Stacked cargo crates in painter order
    const crateSpecs = [
      [b0 + 0.018, b0 + 0.088, 2.95, 5.35, '#c28d53'],
      [b0 + 0.096, b0 + 0.162, 2.95, 5.85, '#b07b42'],
      [b0 + 0.170, b1 - 0.016, 2.95, 4.95, '#cc9a62'],
    ];
    roadOrder(R, crateSpecs.map(([c0, c1, z0, z1, cc]) => [
      (c0 + c1) / 2,
      () => roadBox(R, c0, c1, W * 0.80, z0, z1, cc, { top: shade(cc, 1.14), edge: '#634321' }),
    ]));
    // Near-side wooden stakes & slatted rails
    for (const f of stakes) {
      roadBoxB(R, f - 0.005, f + 0.005, W * 0.94, W * 1.04, 2.95, 5.75, woodDark);
    }
    for (const z of [3.4, 4.35, 5.25]) {
      roadBoxB(R, b0 + 0.004, b1 - 0.004, W * 0.96, W * 1.04, z, z + 0.42, wood, { edge: woodDark });
    }
    if (R.vis < 0) {
      roadEnd(R, b0 - 0.001, -W * 0.85, -W * 0.60, 2.25, 2.85, TAIL_RED, '#7f1d1d', 0.25);
      roadEnd(R, b0 - 0.001, W * 0.60, W * 0.85, 2.25, 2.85, TAIL_RED, '#7f1d1d', 0.25);
    }
  };

  roadOrder(R, [[L * 0.56, cab], [-L * 0.44, bed]]);
  roadWheels(R, wf, W, wr, 'near', null);
}

// ---------------------------------------------------------------------------------------------
// Gen 2 (1960s–1980s Retro)
// ---------------------------------------------------------------------------------------------

/**
 * 1970s Boxy 3-Box Sedan (Volvo 240 / Lada / Mercedes W123):
 * Crisp rectilinear proportions, upright glasshouse, chrome beltline & bumpers.
 */
function build1970sSedan(R, col) {
  const L = 0.116, W = 0.046, wr = 1.15;
  const wf = [-L * 0.62, L * 0.62];
  roadShadow(R, -L, L, W + 0.003);
  roadWheels(R, wf, W, wr, 'far');

  // Crisp flat-topped 3-box lower body
  roadPrism(R, -L, L, W, 0.85, -L + 0.004, L - 0.006, W, 3.1, col);
  // Chrome beltline molding & lower sill trim
  roadSide(R, -L + 0.006, L - 0.008, W + 0.0009, 2.68, 2.94, CHROME, null);
  roadSide(R, -L + 0.012, L - 0.012, W + 0.0008, 1.1, 1.38, '#2b313a', null);

  // Upright rectilinear glasshouse
  const c0 = -L * 0.52, c1 = L * 0.28;
  roadPrism(R, c0, c1, W * 0.90, 3.1, c0 + 0.014, c1 - 0.018, W * 0.78, 5.6, GLASS, { top: col, edge: shade(col, 0.52), w: 0.45 });
  const Q = [[c0, W * 0.90, 3.1], [c1, W * 0.90, 3.1], [c1 - 0.018, W * 0.78, 5.6], [c0 + 0.014, W * 0.78, 5.6]];
  quadPillar(R, Q, 0.49, 0.55, shade(col, 0.86));
  quadPillar(R, Q, 0.0, 0.11, shade(col, 0.86));
  glassSheen(R, Q, 0.18, 0.27);

  // Protruding chrome-and-rubber bumpers
  roadBox(R, L - 0.002, L + 0.008, W * 1.0, 1.05, 1.55, '#232830', { top: CHROME });
  roadBox(R, -L - 0.008, -L + 0.002, W * 1.0, 1.05, 1.55, '#232830', { top: CHROME });

  if (R.vis > 0) {
    roadEnd(R, L + 0.0009, -W * 0.44, W * 0.44, 1.65, 2.65, '#222830', CHROME_EDGE, 0.25);
    roadEnd(R, L + 0.0012, -W * 0.04, W * 0.04, 1.70, 2.60, CHROME, null);
  } else if (R.vis < 0) {
    roadEnd(R, -L - 0.0009, -W * 0.42, W * 0.42, 1.65, 2.35, '#1e242c', null);
  }
  roadLamps(R, L, W, 1.85, 2.65, { head: HEAD_WARM, tail: TAIL_RED, in: 0.46, out: 0.90 });
  roadWheels(R, wf, W, wr, 'near', shade(col, 0.48));
}

/**
 * 1970s Compact Hatch (VW Golf Mk1 / Civic):
 * Short crisp body, angled rear hatch, matte black plastic bumpers & slatted grille.
 */
function build1970sHatch(R, col) {
  const L = 0.095, W = 0.045, wr = 1.12;
  const wf = [-L * 0.62, L * 0.62];
  roadShadow(R, -L, L, W + 0.003);
  roadWheels(R, wf, W, wr, 'far');

  // Compact lower body
  roadPrism(R, -L, L, W, 0.8, -L + 0.004, L - 0.007, W, 2.95, col);
  // Black plastic rubbing strip
  roadSide(R, -L + 0.008, L - 0.008, W + 0.0009, 1.65, 2.02, '#1f242c', null);

  // Upright greenhouse with crisp angled rear hatch
  const c0 = -L * 0.92, c1 = L * 0.24;
  roadPrism(R, c0, c1, W * 0.90, 2.95, c0 + 0.022, c1 - 0.024, W * 0.76, 5.45, GLASS, { top: col, edge: shade(col, 0.52), w: 0.45 });
  const Q = [[c0, W * 0.90, 2.95], [c1, W * 0.90, 2.95], [c1 - 0.024, W * 0.76, 5.45], [c0 + 0.022, W * 0.76, 5.45]];
  quadPillar(R, Q, 0.0, 0.14, shade(col, 0.85));
  quadPillar(R, Q, 0.50, 0.56, '#1f242c');
  glassSheen(R, Q, 0.20, 0.29);

  // Matte black bumpers
  roadBox(R, L - 0.002, L + 0.007, W * 1.0, 0.95, 1.48, '#232830');
  roadBox(R, -L - 0.007, -L + 0.002, W * 1.0, 0.95, 1.48, '#232830');

  if (R.vis > 0) {
    roadEnd(R, L + 0.0009, -W * 0.86, W * 0.86, 1.75, 2.55, '#1c2128', null);
  }
  roadLamps(R, L, W, 1.85, 2.50, { head: HEAD_WARM, tail: TAIL_RED, in: 0.50, out: 0.86 });
  roadWheels(R, wf, W, wr, 'near', shade(col, 0.48));
}

/**
 * 1980s Family Estate Wagon:
 * Extended boxy roofline to vertical tailgate, 3 window bays including rear cargo glass,
 * roof rack with longitudinal rails and crossbars.
 */
function build1980sWagon(R, col) {
  const L = 0.130, W = 0.047, wr = 1.15;
  const wf = [-L * 0.62, L * 0.62];
  roadShadow(R, -L, L, W + 0.003);
  roadWheels(R, wf, W, wr, 'far');

  // Long boxy estate lower body
  roadPrism(R, -L, L, W, 0.85, -L + 0.004, L - 0.008, W, 3.05, col);
  // 1980s black side trim molding
  roadSide(R, -L + 0.006, L - 0.008, W + 0.0009, 1.65, 2.05, '#252b34', null);

  // Long estate greenhouse all the way to the rear
  const c0 = -L * 0.94, c1 = L * 0.26;
  roadPrism(R, c0, c1, W * 0.90, 3.05, c0 + 0.012, c1 - 0.026, W * 0.78, 5.55, GLASS, { top: col, edge: shade(col, 0.52), w: 0.45 });
  const Q = [[c0, W * 0.90, 3.05], [c1, W * 0.90, 3.05], [c1 - 0.026, W * 0.78, 5.55], [c0 + 0.012, W * 0.78, 5.55]];
  // 3 window bays: C-pillar (separating rear cargo glass) + B-pillar
  quadPillar(R, Q, 0.31, 0.37, shade(col, 0.85));
  quadPillar(R, Q, 0.64, 0.69, shade(col, 0.85));
  glassSheen(R, Q, 0.10, 0.18);

  // Roof rack: two longitudinal rails + 3 crossbars
  const r0 = c0 + 0.020, r1 = c1 - 0.036;
  roadBoxB(R, r0, r1, -W * 0.68, -W * 0.58, 5.55, 6.0, '#2e3540');
  for (const t of [0.12, 0.50, 0.88]) {
    const f = r0 + (r1 - r0) * t;
    roadBox(R, f - 0.003, f + 0.003, W * 0.62, 5.75, 6.02, '#475569');
  }
  roadBoxB(R, r0, r1, W * 0.58, W * 0.68, 5.55, 6.0, '#2e3540');

  // Chunky 80s bumpers
  roadBox(R, L - 0.002, L + 0.008, W * 1.0, 0.95, 1.55, '#252b34');
  roadBox(R, -L - 0.008, -L + 0.002, W * 1.0, 0.95, 1.55, '#252b34');

  if (R.vis > 0) {
    roadEnd(R, L + 0.0009, -W * 0.46, W * 0.46, 1.70, 2.60, '#222830', null);
  }
  roadLamps(R, L, W, 1.85, 2.65, { head: HEAD_WARM, tail: TAIL_RED });
  roadWheels(R, wf, W, wr, 'near', shade(col, 0.48));
}

/**
 * 1970s Cab-Over Truck (KamAZ / Mercedes NG):
 * Flat-front square cab-over cab, split windshield, bumper-mounted headlamps,
 * twin rear axles, and olive/khaki canvas-covered cargo bed over hoops.
 */
function build1970sCabover(R, col) {
  const L = 0.225, W = 0.066, wr = 1.85;
  const wf = [-L * 0.74, -L * 0.44, L * 0.68];
  roadShadow(R, -L, L, W + 0.005);
  roadWheels(R, wf, W, wr, 'far');
  // Heavy chassis frame
  roadBox(R, -L * 0.96, L * 0.96, W * 0.78, 1.25, 2.25, '#262b32');

  const fCab0 = L * 0.42;
  const cab = () => {
    // Flat-front square cab-over body
    roadPrism(R, fCab0, L, W, 1.5, fCab0, L - 0.010, W, 7.45, col, { edge: shade(col, 0.5) });
    roadPrism(R, fCab0, L - 0.010, W, 7.45, fCab0 + 0.006, L - 0.016, W - 0.007, 8.05, col, { edge: shade(col, 0.5) });
    // Cab side window & door line
    roadSide(R, fCab0 + 0.016, L - 0.018, W + 0.001, 4.75, 6.85, GLASS, shade(col, 0.5));
    roadSide(R, fCab0 + 0.006, L - 0.006, W + 0.001, 1.65, 2.25, shade(col, 0.65), null);
    // Roof clearance amber lamps
    roadBox(R, L - 0.028, L - 0.018, W * 0.42, 8.05, 8.45, '#f59e0b', { edge: '#92400e' });
    if (R.vis > 0) {
      // Split windshield
      roadEnd(R, L - 0.007, -W * 0.86, -W * 0.05, 4.85, 6.95, GLASS, shade(col, 0.5));
      roadEnd(R, L - 0.007, W * 0.05, W * 0.86, 4.85, 6.95, GLASS, shade(col, 0.5));
      // Wide dark radiator grille
      roadEnd(R, L + 0.0009, -W * 0.74, W * 0.74, 2.35, 4.15, '#1f252d', '#475569', 0.25);
      // Heavy steel front bumper
      roadBox(R, L - 0.002, L + 0.010, W * 1.0, 1.35, 2.15, '#374151');
    }
  };

  const cargo = () => {
    const b0 = -L, b1 = fCab0 - 0.012;
    const len = b1 - b0;
    // Steel dropside cargo bed
    roadBox(R, b0, b1, W * 1.02, 2.25, 4.75, '#7c848e', { edge: '#3f454d' });
    for (let i = 1; i < 5; i++) {
      const a = b0 + len * i / 5;
      roadSide(R, a - 0.0018, a + 0.0018, W * 1.02 + 0.001, 2.35, 4.7, '#464d56', null);
    }
    // Arched khaki/olive canvas tarpaulin canopy over hoops
    const tarp = '#6e7e52';
    const tarpEdge = '#3f4a2e';
    roadPrism(R, b0 + 0.002, b1 - 0.002, W * 1.01, 4.75, b0 + 0.004, b1 - 0.004, W * 0.90, 7.45, tarp, { edge: tarpEdge });
    roadPrism(R, b0 + 0.004, b1 - 0.004, W * 0.90, 7.45, b0 + 0.008, b1 - 0.008, W * 0.54, 8.35, shade(tarp, 1.08), { edge: tarpEdge });
    // Canvas hoop rib ridges
    for (let i = 1; i < 4; i++) {
      const a = b0 + len * i / 4;
      roadSide(R, a - 0.0015, a + 0.0015, W * 0.96 + 0.001, 4.85, 7.35, shade(tarp, 0.78), null);
    }
    if (R.vis < 0) {
      roadEnd(R, b0 - 0.001, -W * 0.82, W * 0.82, 4.85, 7.25, shade(tarp, 0.72), tarpEdge, 0.25);
    }
  };

  roadOrder(R, [[(fCab0 + L) / 2, cab], [(-L + fCab0) / 2, cargo]]);
  roadWheels(R, wf, W, wr, 'near', null);
  roadLamps(R, L, W, 1.55, 2.15, { head: HEAD_WARM, tail: TAIL_RED, in: 0.54, out: 0.92, marker: 0.010 });
}

// ---------------------------------------------------------------------------------------------
// Gen 3 (1990s–2010s Modern)
// ---------------------------------------------------------------------------------------------

/**
 * 2000s Aerodynamic Modern Sedan:
 * Smoothly tapered hood, flush swept-back headlights, sleek raked windshield & C-pillar,
 * body-coloured bumpers, alloy wheels.
 */
function build2000sSedan(R, col) {
  const L = 0.118, W = 0.047, wr = 1.18;
  const wf = [-L * 0.63, L * 0.62];
  roadShadow(R, -L, L, W + 0.003);
  roadWheels(R, wf, W, wr, 'far', null, 'alloy');

  // Rounded aerodynamic lower body
  roadPrism(R, -L, L, W, 0.78, -L + 0.010, L - 0.016, W * 0.98, 2.95, col);
  // Subtle sculpted character crease
  roadSide(R, -L + 0.014, L - 0.018, W + 0.0007, 2.25, 2.48, shade(col, 1.14), null);
  roadSide(R, -L + 0.016, L - 0.018, W + 0.0007, 1.30, 1.55, shade(col, 0.74), null);

  // Sleek raked greenhouse with curved C-pillar & softly arched roof
  const c0 = -L * 0.56, c1 = L * 0.30;
  roadPrism(R, c0, c1, W * 0.90, 2.95, c0 + 0.032, c1 - 0.040, W * 0.72, 5.05, GLASS, { top: col, edge: shade(col, 0.52), w: 0.42 });
  roadPrism(R, c0 + 0.032, c1 - 0.040, W * 0.72, 5.05, c0 + 0.038, c1 - 0.046, W * 0.60, 5.32, shade(col, 1.06));
  const Q = [[c0, W * 0.90, 2.95], [c1, W * 0.90, 2.95], [c1 - 0.040, W * 0.72, 5.05], [c0 + 0.032, W * 0.72, 5.05]];
  quadPillar(R, Q, 0.48, 0.53, '#1e2530');
  glassSheen(R, Q, 0.16, 0.25);

  if (R.vis > 0) {
    roadEnd(R, L - 0.002, -W * 0.38, W * 0.38, 1.45, 2.15, '#1f2630', CHROME_EDGE, 0.2);
  }
  roadLamps(R, L, W, 1.85, 2.50, { head: HEAD_LED, tail: TAIL_RED, in: 0.46, out: 0.90, marker: 0.016 });
  roadWheels(R, wf, W, wr, 'near', shade(col, 0.5), 'alloy');
}

/**
 * 2000s Crossover SUV:
 * Tall stance, dark charcoal lower cladding, brushed aluminum roof rails, wide rear glass.
 */
function build2000sSuv(R, col) {
  const L = 0.118, W = 0.052, wr = 1.44;
  const wf = [-L * 0.62, L * 0.62];
  const clad = '#282f38';
  roadShadow(R, -L, L, W + 0.004);
  roadWheels(R, wf, W, wr, 'far', null, 'alloy');

  // Dark lower protective cladding band
  roadPrism(R, -L, L, W * 1.01, 1.15, -L + 0.004, L - 0.006, W * 1.01, 2.0, clad, { edge: '#14181e' });
  // Upper painted SUV body
  roadPrism(R, -L + 0.004, L - 0.006, W, 2.0, -L + 0.009, L - 0.015, W * 0.98, 3.7, col);

  // Tall crossover cabin with wide rear cargo glass
  const c0 = -L * 0.88, c1 = L * 0.32;
  roadPrism(R, c0, c1, W * 0.90, 3.7, c0 + 0.014, c1 - 0.032, W * 0.74, 6.45, GLASS, { top: col, edge: shade(col, 0.52), w: 0.45 });
  const Q = [[c0, W * 0.90, 3.7], [c1, W * 0.90, 3.7], [c1 - 0.032, W * 0.74, 6.45], [c0 + 0.014, W * 0.74, 6.45]];
  quadPillar(R, Q, 0.30, 0.36, '#1c222b');
  quadPillar(R, Q, 0.62, 0.67, '#1c222b');
  glassSheen(R, Q, 0.12, 0.20);

  // Brushed aluminum roof rails
  const r0 = c0 + 0.020, r1 = c1 - 0.038;
  roadBoxB(R, r0, r1, -W * 0.66, -W * 0.56, 6.45, 6.92, '#cbd5e1', { edge: '#64748b' });
  roadBoxB(R, r0, r1, W * 0.56, W * 0.66, 6.45, 6.92, '#cbd5e1', { edge: '#64748b' });

  if (R.vis > 0) {
    roadEnd(R, L - 0.001, -W * 0.46, W * 0.46, 2.1, 3.1, '#1e242c', CHROME_EDGE, 0.25);
    roadEnd(R, L + 0.0005, -W * 0.55, W * 0.55, 1.25, 1.75, '#94a3b8', null);
  } else if (R.vis < 0) {
    roadEnd(R, -L - 0.0005, -W * 0.55, W * 0.55, 1.25, 1.75, '#94a3b8', null);
  }
  roadLamps(R, L, W, 2.45, 3.20, { head: HEAD_LED, tail: TAIL_RED, in: 0.50, out: 0.92, marker: 0.015 });
  roadWheels(R, wf, W, wr, 'near', clad, 'alloy');
}

/**
 * 2000s Wedge Sports Coupe:
 * Low-slung wide wedge body, steeply raked windshield, side air intake,
 * raised rear wing spoiler on pylons, and twin chrome tailpipes.
 */
function build2000sSports(R, col) {
  const L = 0.122, W = 0.050, wr = 1.15;
  const wf = [-L * 0.62, L * 0.62];
  roadShadow(R, -L, L, W + 0.004);
  roadWheels(R, wf, W, wr, 'far', null, 'alloy');

  // Low-slung wedge lower body (tapered sharply toward the nose)
  roadPrism(R, -L, L, W, 0.65, -L + 0.006, L - 0.022, W * 0.96, 2.45, col);
  // Carbon side skirt & side air intake vent
  roadSide(R, -L * 0.52, L * 0.48, W + 0.0009, 0.65, 1.05, '#181c22', null);
  roadSide(R, -L * 0.42, -L * 0.16, W + 0.0011, 1.25, 2.05, '#161b22', shade(col, 0.45), 0.25);

  // Compact fastback wedge greenhouse
  const c0 = -L * 0.58, c1 = L * 0.24;
  roadPrism(R, c0, c1, W * 0.86, 2.45, c0 + 0.044, c1 - 0.048, W * 0.64, 4.35, GLASS_DARK, { top: col, edge: shade(col, 0.5), w: 0.4 });
  const Q = [[c0, W * 0.86, 2.45], [c1, W * 0.86, 2.45], [c1 - 0.048, W * 0.64, 4.35], [c0 + 0.044, W * 0.64, 4.35]];
  glassSheen(R, Q, 0.20, 0.30);

  // Raised rear wing spoiler on dual dark pylons
  const spF0 = -L - 0.002, spF1 = -L + 0.018;
  roadBoxB(R, spF0 + 0.004, spF1 - 0.004, -W * 0.58, -W * 0.44, 2.45, 3.25, '#181c22');
  roadBoxB(R, spF0 + 0.004, spF1 - 0.004, W * 0.44, W * 0.58, 2.45, 3.25, '#181c22');
  roadBox(R, spF0, spF1, W * 0.98, 3.22, 3.58, shade(col, 0.82), { top: col, edge: '#11151c' });

  if (R.vis > 0) {
    // Low front splitter & intake
    roadEnd(R, L + 0.0005, -W * 0.68, W * 0.68, 0.72, 1.35, '#161b22', null);
  } else if (R.vis < 0) {
    // Rear diffuser + twin chrome exhaust tailpipes
    roadEnd(R, -L - 0.0008, -W * 0.74, W * 0.74, 0.70, 1.35, '#161b22', null);
    roadEnd(R, -L - 0.0014, -W * 0.44, -W * 0.24, 0.85, 1.22, CHROME, '#475569', 0.2);
    roadEnd(R, -L - 0.0014, W * 0.24, W * 0.44, 0.85, 1.22, CHROME, '#475569', 0.2);
  }
  roadLamps(R, L, W, 1.60, 2.15, { head: HEAD_LED, tail: TAIL_LED, in: 0.48, out: 0.90, marker: 0.016 });
  roadWheels(R, wf, W, wr, 'near', '#161b22', 'alloy');
}

/**
 * 2000s Modern Sleeper Semi-Truck:
 * Aerodynamic sleeper-cab tractor with sloped hood, chrome exhaust stacks, tall roof wind
 * deflector, and full enclosed freight trailer with company colour stripe.
 */
function buildModernSemi(R, col) {
  const L = 0.275, W = 0.070, wr = 1.85;
  const wf = [-L * 0.80, -L * 0.58, L * 0.26, L * 0.80];
  roadShadow(R, -L, L, W + 0.005);
  roadWheels(R, wf, W, wr, 'far');
  // Tractor-trailer frame
  roadBox(R, -L * 0.96, L * 0.94, W * 0.78, 1.3, 2.25, '#272d35');

  const tractor = () => {
    // Sloped aero hood
    roadPrism(R, L * 0.66, L, W * 0.82, 1.6, L * 0.66, L - 0.022, W * 0.74, 4.7, col, { edge: shade(col, 0.5) });
    // Sleeper cab body
    roadPrism(R, L * 0.22, L * 0.68, W * 0.96, 1.6, L * 0.22, L * 0.62, W * 0.92, 7.15, col, { edge: shade(col, 0.5) });
    // Tall aerodynamic roof wind deflector fairing up to trailer height
    roadPrism(R, L * 0.22, L * 0.62, W * 0.90, 7.15, L * 0.22, L * 0.34, W * 0.86, 9.35, col, { edge: shade(col, 0.5) });
    // Chrome fuel tank under cab & vertical chrome exhaust stack
    roadTube(R, L * 0.32, L * 0.60, 0.012, 2.05, 0.72, CHROME, { b: W * 0.84, n: 8, edge: CHROME_EDGE });
    roadPost(R, L * 0.24, W * 0.92, 0.005, 0.005, 2.4, 9.5, CHROME, { n: 6, edge: CHROME_EDGE });
    // Cab side window & sleeper bunk window
    roadSide(R, L * 0.44, L * 0.62, W * 0.95 + 0.001, 4.75, 6.55, GLASS, shade(col, 0.5));
    roadSide(R, L * 0.28, L * 0.39, W * 0.95 + 0.001, 5.05, 6.25, GLASS, shade(col, 0.5));
    if (R.vis > 0) {
      // Raked windshield
      roadFace(R, [
        [L * 0.66 + 0.001, -W * 0.80, 4.75],
        [L * 0.66 + 0.001, W * 0.80, 4.75],
        [L * 0.62 + 0.001, W * 0.76, 6.75],
        [L * 0.62 + 0.001, -W * 0.76, 6.75],
      ], GLASS, shade(col, 0.5));
      // Chrome grille & aero bumper
      roadEnd(R, L + 0.001, -W * 0.48, W * 0.48, 2.15, 4.15, CHROME, CHROME_EDGE, 0.25);
      roadEnd(R, L + 0.0014, -W * 0.38, W * 0.38, 2.35, 3.95, '#2b3440', null);
      roadBox(R, L - 0.004, L + 0.009, W * 0.94, 1.35, 2.05, CHROME, { edge: CHROME_EDGE });
    }
  };

  const trailer = () => {
    const b0 = -L, b1 = L * 0.18;
    const len = b1 - b0;
    const boxCol = '#f1f5f9';
    roadRoundBox(R, b0, b1, W * 1.04, 2.25, 9.55, boxCol, { round: 0.4, inset: 0.004, edge: '#64748b' });
    // Company livery stripe along trailer flank
    roadSide(R, b0 + 0.010, b1 - 0.010, W * 1.04 + 0.001, 4.8, 6.6, col, null);
    roadSide(R, b0 + 0.006, b1 - 0.006, W * 1.04 + 0.001, 2.45, 2.80, '#ef4444', null);
    // Subtle vertical trailer panel seams
    for (let i = 1; i < 6; i++) {
      const a = b0 + len * i / 6;
      roadSide(R, a - 0.001, a + 0.001, W * 1.04 + 0.0008, 2.9, 9.1, '#cbd5e1', null);
    }
    if (R.vis < 0) {
      // Rear trailer barn doors
      roadEnd(R, b0 - 0.001, -0.0012, 0.0012, 2.5, 9.2, '#64748b', null);
      roadEnd(R, b0 - 0.001, -W * 0.92, W * 0.92, 2.25, 2.75, '#475569', null);
    }
  };

  roadOrder(R, [[L * 0.60, tractor], [-L * 0.41, trailer]]);
  roadWheels(R, wf, W, wr, 'near', null, 'alloy');
  roadLamps(R, L, W, 2.0, 2.65, { head: HEAD_LED, tail: TAIL_RED, in: 0.56, out: 0.90, marker: 0.010 });
}

// ---------------------------------------------------------------------------------------------
// Gen 4 (2020s–2030s Electric & Autonomous)
// ---------------------------------------------------------------------------------------------

/**
 * 2025 Fastback EV Sedan (Tesla / Lucid style):
 * Grille-less aero nose, panoramic dark glass roof, flush handles, aero wheels,
 * full-width front & rear LED lightbars.
 */
function build2025EvSedan(R, col) {
  const L = 0.122, W = 0.048, wr = 1.20;
  const wf = [-L * 0.63, L * 0.63];
  roadShadow(R, -L, L, W + 0.003);
  roadWheels(R, wf, W, wr, 'far', null, 'aero');

  // Sleek seamless fastback lower body
  roadPrism(R, -L, L, W, 0.72, -L + 0.012, L - 0.020, W * 0.96, 2.85, col);
  // Subtle lower cyan EV rocker accent & flush dark door handles
  roadSide(R, -L * 0.78, L * 0.78, W + 0.0008, 0.85, 1.18, CYAN_GLOW, null);
  roadSide(R, -L * 0.24, -L * 0.12, W + 0.001, 2.28, 2.46, '#1e293b', null);
  roadSide(R, L * 0.08, L * 0.20, W + 0.001, 2.28, 2.46, '#1e293b', null);

  // Sweeping panoramic dark glass canopy (dark glass top, not painted metal!)
  const c0 = -L * 0.70, c1 = L * 0.40;
  roadPrism(R, c0, c1, W * 0.90, 2.85, c0 + 0.052, c1 - 0.054, W * 0.68, 4.95, GLASS_DARK, { top: '#182433', edge: '#0f172a', w: 0.42 });
  // Panoramic roof sky sheen strip
  roadTop(R, c0 + 0.060, c1 - 0.062, -W * 0.44, W * 0.44, 4.97, '#2c425c', null);
  const Q = [[c0, W * 0.90, 2.85], [c1, W * 0.90, 2.85], [c1 - 0.054, W * 0.68, 4.95], [c0 + 0.052, W * 0.68, 4.95]];
  glassSheen(R, Q, 0.18, 0.30);

  // Full-width front & rear LED lightbars
  roadLamps(R, L, W, 2.15, 2.52, { head: HEAD_LED, tail: TAIL_LED, out: 0.90, lightbar: true, marker: 0.018 });
  if (R.vis > 0) {
    roadEnd(R, L + 0.0012, -W * 0.86, W * 0.86, 2.22, 2.44, CYAN_BRIGHT, null);
  }
  roadWheels(R, wf, W, wr, 'near', '#161c24', 'aero');
}

/**
 * 2025 Geometric EV SUV:
 * Angular modern electric SUV with sharp chamfered facets, illuminated LED brow,
 * dark aero cladding, floating dark roof pillars, and geometric aero wheels.
 */
function build2025EvSuv(R, col) {
  const L = 0.122, W = 0.052, wr = 1.48;
  const wf = [-L * 0.62, L * 0.62];
  const clad = '#1e242d';
  roadShadow(R, -L, L, W + 0.004);
  roadWheels(R, wf, W, wr, 'far', null, 'aero');

  // Sharp angular lower aero cladding
  roadPrism(R, -L, L, W * 1.02, 1.05, -L + 0.004, L - 0.004, W * 1.02, 1.92, clad, { edge: '#0f1318' });
  // Faceted geometric upper body
  roadPrism(R, -L + 0.004, L - 0.004, W, 1.92, -L + 0.008, L - 0.012, W * 0.94, 3.75, col);
  // Crisp geometric shoulder chamfer accent
  roadSide(R, -L * 0.88, L * 0.84, W + 0.0009, 3.15, 3.42, shade(col, 1.15), null);
  roadSide(R, -L * 0.60, L * 0.60, W + 0.001, 1.25, 1.50, CYAN_GLOW, null);

  // Floating-roof geometric dark glasshouse
  const c0 = -L * 0.88, c1 = L * 0.34;
  roadPrism(R, c0, c1, W * 0.90, 3.75, c0 + 0.018, c1 - 0.036, W * 0.74, 6.45, GLASS_DARK, { top: '#18212e', edge: '#0f172a', w: 0.45 });
  roadTop(R, c0 + 0.026, c1 - 0.044, -W * 0.56, W * 0.56, 6.47, '#2a3d54', null);
  const Q = [[c0, W * 0.90, 3.75], [c1, W * 0.90, 3.75], [c1 - 0.036, W * 0.74, 6.45], [c0 + 0.018, W * 0.74, 6.45]];
  glassSheen(R, Q, 0.14, 0.24);

  // Illuminated full-width front LED brow & rear pixel LED bar
  roadLamps(R, L, W, 3.10, 3.55, { head: HEAD_LED, tail: TAIL_LED, out: 0.92, lightbar: true, marker: 0.018 });
  if (R.vis > 0) {
    roadEnd(R, L + 0.0012, -W * 0.88, W * 0.88, 3.18, 3.45, CYAN_BRIGHT, null);
  }
  roadWheels(R, wf, W, wr, 'near', clad, 'aero');
}

/**
 * 2030 Autonomous Robotaxi (Waymo / Zoox pod shuttle):
 * Bi-directional symmetric pod silhouette, sliding central doors, panoramic wrap glass,
 * corner sensor pods, and rooftop LiDAR sensor dome with glowing cyan status ring.
 */
function build2030Robotaxi(R, col) {
  const L = 0.114, W = 0.052, wr = 1.24;
  const wf = [-L * 0.66, L * 0.66];
  roadShadow(R, -L, L, W + 0.004);
  roadWheels(R, wf, W, wr, 'far', null, 'aero');

  // Symmetric lower pod chassis & body
  roadPrism(R, -L, L, W, 0.85, -L + 0.008, L - 0.008, W, 2.75, col);
  // Central sliding double-door frame & cyan entry bar
  roadSide(R, -L * 0.34, L * 0.34, W + 0.0009, 1.05, 2.75, shade(col, 0.86), shade(col, 0.5), 0.25);
  roadSide(R, -0.0012, 0.0012, W + 0.0012, 1.05, 6.15, '#0f172a', null);
  roadSide(R, -L * 0.30, L * 0.30, W + 0.0012, 2.45, 2.72, CYAN_GLOW, null);

  // Panoramic wrap-around glass canopy (symmetric front & rear rakes)
  const c0 = -L + 0.008, c1 = L - 0.008;
  roadPrism(R, c0, c1, W * 0.96, 2.75, c0 + 0.022, c1 - 0.022, W * 0.80, 6.25, GLASS_DARK, { top: '#e2e8f0', edge: '#0f172a', w: 0.45 });
  roadPrism(R, c0 + 0.022, c1 - 0.022, W * 0.80, 6.25, c0 + 0.032, c1 - 0.032, W * 0.68, 6.75, '#f1f5f9', { edge: '#64748b' });
  const Q = [[c0, W * 0.96, 2.75], [c1, W * 0.96, 2.75], [c1 - 0.022, W * 0.80, 6.25], [c0 + 0.022, W * 0.80, 6.25]];
  glassSheen(R, Q, 0.14, 0.22);
  glassSheen(R, Q, 0.72, 0.80);

  // Rooftop LiDAR sensor dome + glowing cyan status ring
  roadBox(R, -0.028, 0.028, W * 0.46, 6.75, 7.15, '#334155', { edge: '#0f172a' });
  roadPost(R, 0, 0, 0.022, 0.022, 7.15, 7.62, CYAN_GLOW, { top: CYAN_BRIGHT, edge: '#0891b2', flat: true, n: 10 });
  roadPost(R, 0, 0, 0.019, 0.019, 7.62, 8.45, '#1e293b', { top: '#334155', edge: '#0f172a', n: 10 });

  // Corner radar pods & glowing cyan fascia status strips
  roadLamps(R, L, W, 1.95, 2.38, { head: CYAN_BRIGHT, tail: TAIL_LED, out: 0.86, lightbar: true, marker: 0.015 });
  roadWheels(R, wf, W, wr, 'near', '#141a22', 'aero');
}

/**
 * 2030 Electric Aero Semi-Truck:
 * Futuristic monolithic wedge-nose electric tractor, wraparound cockpit glass,
 * streamlined aero side fairings, glowing cyan LED lightbar, and flush aero freight trailer.
 */
function buildEvSemi(R, col) {
  const L = 0.280, W = 0.070, wr = 1.82;
  const wf = [-L * 0.80, -L * 0.58, L * 0.28, L * 0.78];
  roadShadow(R, -L, L, W + 0.005);
  roadWheels(R, wf, W, wr, 'far', null, 'aero');

  const tractor = () => {
    // Lower aero wedge chassis skirt
    roadPrism(R, L * 0.24, L, W * 0.96, 1.25, L * 0.24, L - 0.010, W * 0.94, 3.65, col, { edge: shade(col, 0.5) });
    // Steeply raked monolithic aerodynamic wedge cab up to full trailer height
    roadPrism(R, L * 0.24, L - 0.010, W * 0.94, 3.65, L * 0.24, L * 0.52, W * 0.88, 9.35, col, { edge: shade(col, 0.5) });
    // Wraparound dark cockpit glass following the exact wedge slope
    const fBase = L - 0.012, fTop = L * 0.52;
    const at = (z) => fBase + (fTop - fBase) * (z - 3.65) / (9.35 - 3.65);
    const z0 = 4.25, z1 = 7.95;
    // Near-side wraparound cockpit glass
    if (R.sideVisible) {
      roadFace(R, [
        [L * 0.42, W * 0.93 + 0.001, z0],
        [at(z0) - 0.004, W * 0.93 + 0.001, z0],
        [at(z1) - 0.004, W * 0.89 + 0.001, z1],
        [L * 0.42, W * 0.89 + 0.001, z1],
      ], GLASS_DARK, '#0f172a', 0.35);
    }
    if (R.vis > 0) {
      // Swept wraparound front windshield
      roadFace(R, [
        [at(z0) + 0.001, -W * 0.84, z0],
        [at(z0) + 0.001, W * 0.84, z0],
        [at(z1) + 0.001, W * 0.78, z1],
        [at(z1) + 0.001, -W * 0.78, z1],
      ], GLASS_DARK, '#0f172a', 0.35);
      // Glowing cyan LED front lightbar across wedge nose
      roadEnd(R, L + 0.001, -W * 0.88, W * 0.88, 2.75, 3.32, CYAN_BRIGHT, '#0891b2', 0.25);
      roadEnd(R, L + 0.0014, -W * 0.74, W * 0.74, 2.90, 3.18, '#ffffff', null);
    }
    // Illuminated cyan aero side accent
    roadSide(R, L * 0.26, L - 0.010, W * 0.95 + 0.001, 2.55, 2.95, CYAN_GLOW, null);
  };

  const trailer = () => {
    const b0 = -L, b1 = L * 0.22;
    // Flush aerodynamic freight trailer matching tractor height
    roadRoundBox(R, b0, b1, W * 1.02, 2.25, 9.40, '#eef2f7', { round: 0.45, inset: 0.005, edge: '#475569' });
    // Streamlined lower aero side skirt fairing
    roadBox(R, b0 + 0.015, b1 - 0.010, W * 0.98, 1.30, 2.35, '#1e293b', { edge: '#0f172a' });
    // Sleek company colour + cyan EV stripe along trailer
    roadSide(R, b0 + 0.012, b1 - 0.012, W * 1.02 + 0.001, 4.9, 6.5, col, null);
    roadSide(R, b0 + 0.012, b1 - 0.012, W * 1.02 + 0.0012, 4.45, 4.80, CYAN_GLOW, null);
    if (R.vis < 0) {
      // Rear glowing LED perimeter bar
      roadEnd(R, b0 - 0.001, -W * 0.92, W * 0.92, 2.45, 2.90, TAIL_LED, '#991b1b', 0.25);
      roadEnd(R, b0 - 0.001, -W * 0.92, -W * 0.82, 2.90, 8.95, TAIL_LED, null);
      roadEnd(R, b0 - 0.001, W * 0.82, W * 0.92, 2.90, 8.95, TAIL_LED, null);
    }
  };

  roadOrder(R, [[L * 0.62, tractor], [-L * 0.39, trailer]]);
  roadWheels(R, wf, W, wr, 'near', '#141a22', 'aero');
}

/** Dispatch table mapping each generation ID to its scene builder. */
const BUILDERS = {
  car_1930s_coupe: build1930sCoupe,
  car_1950s_cruiser: build1950sCruiser,
  truck_1940s_flatbed: build1940sFlatbed,
  car_1970s_sedan: build1970sSedan,
  car_1970s_hatch: build1970sHatch,
  car_1980s_wagon: build1980sWagon,
  truck_1970s_cabover: build1970sCabover,
  car_2000s_sedan: build2000sSedan,
  car_2000s_suv: build2000sSuv,
  car_2000s_sports: build2000sSports,
  truck_modern_semi: buildModernSemi,
  car_2025_ev_sedan: build2025EvSedan,
  car_2025_ev_suv: build2025EvSuv,
  car_2030_robotaxi: build2030Robotaxi,
  truck_ev_semi: buildEvSemi,
};

// ---------------------------------------------------------------------------------------------
// Public API: scene builder, SVG serialiser, Path2D rasteriser, and sprite cache
// ---------------------------------------------------------------------------------------------

/**
 * Build a deterministic isometric SVG scene for any of the 15 car/truck generations.
 * @param {string} eraId one of CAR_ERA_IDS (falls back to 'car_1970s_sedan' if unknown)
 * @param {number} [dir=2] travel direction bit (1=N, 2=E, 4=S, 8=W)
 * @param {string} [color='#3b82f6'] primary body paint '#rrggbb'
 * @param {number|null} [angleRad=null] optional heading angle in tile-space radians (quantized to 16 bins)
 */
export function carEraScene(eraId, dir = 2, color = DEFAULT_COLOR, angleRad = null) {
  const id = Object.prototype.hasOwnProperty.call(BUILDERS, eraId) ? eraId : 'car_1970s_sedan';
  const meta = CAR_ERA_META[id];
  const dd = normDir(dir);
  const col = normColor(color);
  const items = [];
  const R = roadCtx(items, dd, angleRad);
  BUILDERS[id](R, col);
  const isTruck = meta.kind === 'truck';
  return {
    eraId: id,
    era: meta.era,
    year: meta.year,
    name: meta.name,
    kind: meta.kind,
    dir: dd,
    bin: R.bin,
    angleRad: R.ang,
    color: col,
    w: isTruck ? TRUCK_SIZE : CAR_SIZE,
    h: isTruck ? TRUCK_SIZE : CAR_SIZE,
    ax: isTruck ? TRUCK_AX : CAR_AX,
    ay: isTruck ? TRUCK_AY : CAR_AY,
    items,
  };
}

/**
 * Export a car/truck era scene as a valid standalone SVG document.
 * @param {{w:number,h:number,ax:number,ay:number,items:object[]}} scene
 * @returns {string}
 */
export function carEraSceneSvg(scene) {
  let body = '';
  for (const it of scene.items) {
    const stroke = it.stroke
      ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round"`
      : '';
    const op = it.opacity != null ? ` opacity="${f1(it.opacity)}"` : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${op}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/** Whether the synchronous Path2D backend is available (browser). */
export function carEraSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/**
 * Draw a car/truck era scene onto a sprite canvas context (origin = tile centre).
 * Returns false when Path2D is unavailable.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{items:object[]}} scene
 * @returns {boolean}
 */
export function drawCarEraScene(ctx, scene) {
  if (!carEraSvgReady()) return false;
  const paths = new Map();
  ctx.save();
  ctx.lineJoin = 'round';
  for (const it of scene.items) {
    let p = paths.get(it.d);
    if (!p) { p = new Path2D(it.d); paths.set(it.d, p); }
    const prevAlpha = ctx.globalAlpha;
    if (it.opacity != null) ctx.globalAlpha = it.opacity;
    if (it.fill) { ctx.fillStyle = it.fill; ctx.fill(p); }
    if (it.stroke) { ctx.strokeStyle = it.stroke; ctx.lineWidth = it.w || 1; ctx.stroke(p); }
    if (it.opacity != null) ctx.globalAlpha = prevAlpha;
  }
  ctx.restore();
  return true;
}

/** Source resolution follows camera zoom (2x normally, 4x past 2.2 device px per world px). */
function spriteScale() { return spritePixelScale() > 2.2 ? 4 : 2; }

/** Sprite cache keyed by (eraId, headingBin, color, scale). */
const sprites = new Map();

/**
 * Cached vector sprite for a car/truck era generation, or null when Path2D is unavailable
 * or the eraId is unknown.
 * @param {string} eraId
 * @param {number} [dir=2]
 * @param {string} [color='#3b82f6']
 * @param {number|null} [angleRad=null]
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorCarEraSprite(eraId, dir = 2, color = DEFAULT_COLOR, angleRad = null) {
  if (!carEraSvgReady() || !Object.prototype.hasOwnProperty.call(BUILDERS, eraId)) return null;
  const dd = normDir(dir);
  const col = normColor(color);
  const bin = angleToBin(resolveHeadingAngle(dd, angleRad), HEADING_STEPS);
  const scale = spriteScale();
  const key = `${eraId}:${bin}:${col}:${scale}`;
  let sp = sprites.get(key);
  if (!sp) {
    const scene = carEraScene(eraId, dd, col, binToAngle(bin, HEADING_STEPS));
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawCarEraScene(ctx, scene), scale);
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the car/truck era sprite cache. */
export function clearCarEraSprites() { sprites.clear(); }

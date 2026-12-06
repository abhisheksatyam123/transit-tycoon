/**
 * Multi-generation isometric SVG bus & tram art (1930s–2030s, render-only).
 *
 * Pure-code scenes in sprite space (origin = tile centre, y up = negative), rasterised
 * synchronously via `new Path2D(d)` into offscreen sprite canvases (`sprites/canvas.js`
 * makeSprite) — identical to `svg/vehicleSvg.js`: no raster images, no <img> decoding,
 * no per-frame path building.
 *
 * Supports smooth 16-angle (22.5-degree) isometric rotation (`HEADING_STEPS = 16`) as
 * well as legacy 4-direction cardinal bits (`dir` 1=N, 2=E, 4=S, 8=W), the 56x56
 * vehicle sprite anchor (`ax=28, ay=36.96`), true 3D isometric lighting with exact
 * back-face culling, customizable company livery colour, heading-bin sprite caching,
 * and standalone `<svg>` export via `busEraSceneSvg(scene)`.
 *
 * 10 real-life-inspired historical generations (`BUS_ERA_IDS`):
 *   Gen 1 (1930s–1950s): bus_vintage_nose, bus_routemaster
 *   Gen 2 (1960s–1980s): bus_ikarus, bus_coach_classic
 *   Gen 3 (1990s–2010s): bus_lowfloor, bus_articulated, bus_double_modern
 *   Gen 4 (2020s+ & LRV): bus_electric_brt, tram_heritage, tram_modern_lrv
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

/** Sprite box & anchor — identical to `vehicleSvg.js` road/rail vehicle segments. */
const VEH_SIZE = 56;
const VEH_AX = 28;
const VEH_AY = 36.96;

/** Shared inks, glazing, lamps, tyres and trim colours. */
const INK = '#12171f';
const GLASS = '#202e40';
const GLASS_DARK = '#16202e';
const GLASS_TOP = '#466586';
const TYRE = '#1b2027';
const HUB = '#9aa4b1';
const HEAD_WARM = '#fff6c7';
const HEAD_LED = '#e0f2fe';
const TAIL = '#e5484d';
const AMBER = '#f59e0b';
const DEFAULT_LIVERY = '#2563eb';

/** Tile-to-screen geometry constants matching `vehicleSvg.js`. */
const ROAD_PX = Math.hypot(HALF_W, HALF_H);
const ROAD_NS = 29;
const ROAD_VIEW_Z = 2 * HALF_H;

/** Ordered list of all 10 bus & tram era asset IDs. */
export const BUS_ERA_IDS = [
  'bus_vintage_nose',
  'bus_routemaster',
  'bus_ikarus',
  'bus_coach_classic',
  'bus_lowfloor',
  'bus_articulated',
  'bus_double_modern',
  'bus_electric_brt',
  'tram_heritage',
  'tram_modern_lrv',
];

/** Metadata for every generation: era bucket, iconic introduction year, display name, kind. */
export const BUS_ERA_META = {
  bus_vintage_nose: { era: 'gen1', year: 1935, name: '1930s Bonneted Classic Bus', kind: 'bus' },
  bus_routemaster: { era: 'gen1', year: 1956, name: '1950s Routemaster Double-Decker', kind: 'bus' },
  bus_ikarus: { era: 'gen2', year: 1973, name: '1970s Ikarus Classic City Bus', kind: 'bus' },
  bus_coach_classic: { era: 'gen2', year: 1975, name: '1970s Scenicruiser Intercity Coach', kind: 'bus' },
  bus_lowfloor: { era: 'gen3', year: 1998, name: 'Low-Floor Urban Transit Bus', kind: 'bus' },
  bus_articulated: { era: 'gen3', year: 2005, name: 'Articulated BRT Bendy Bus', kind: 'bus' },
  bus_double_modern: { era: 'gen3', year: 2012, name: 'Modern Panoramic Double-Decker', kind: 'bus' },
  bus_electric_brt: { era: 'gen4', year: 2024, name: 'Zero-Emission Electric BRT', kind: 'bus' },
  tram_heritage: { era: 'gen4', year: 1936, name: 'Heritage PCC / Tatra Streetcar', kind: 'tram' },
  tram_modern_lrv: { era: 'gen4', year: 2026, name: 'Modern Low-Floor LRV', kind: 'tram' },
};

// ---------------------------------------------------------------------------------------------
// Low-level isometric projection, shading & convex-solid primitives (matching vehicleSvg.js)
// ---------------------------------------------------------------------------------------------

/** SVG coordinate rounding (0.1 px precision). */
const f1 = (n) => Math.round(n * 10) / 10;

/** Normalise direction bit to 1 (N), 2 (E), 4 (S), or 8 (W). */
function normDir(dir) {
  return dir === 1 || dir === 2 || dir === 4 || dir === 8 ? dir : 2;
}

/** Normalise livery hex colour, falling back to default transit blue. */
function normLivery(livery) {
  return typeof livery === 'string' && /^#[0-9a-f]{6}$/i.test(livery) ? livery : DEFAULT_LIVERY;
}

/** Vehicle-local drawing context for an arbitrary tile-space heading angle `ang` (radians). */
function roadCtx(items, ang) {
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const endVis = cos + sin;   // >0: front (+f) camera-facing, <0: rear (-f) camera-facing
  const sideVis = cos - sin;  // >0: starboard (+b) camera-facing, <0: port (-b) camera-facing
  return {
    items,
    ang,
    cos,
    sin,
    endVis,
    sideVis,
    sideSign: sideVis >= 0 ? 1 : -1,
    frontVis: endVis > 1e-6,
    rearVis: endVis < -1e-6,
    hasSide: Math.abs(sideVis) > 1e-6,
  };
}

/** Vehicle-local [f, b, z] -> rotated tile-space [u, v, z]. */
function roadW(R, p) {
  return [
    p[0] * R.cos - p[1] * R.sin,
    p[0] * R.sin + p[1] * R.cos,
    p[2],
  ];
}

/** Project one vehicle-local point [f, b, z] to sprite-space [sx, sy] via isoAngle. */
function roadPt(R, f, b, z) {
  return isoRotPt(f, b, z, R.ang);
}

/** Unculled flat decal polygon in vehicle-local coordinates, projected at R.ang. */
function roadFace(R, pts, fill, stroke, w) {
  rotPoly(R.items, R.ang, pts, fill, stroke === undefined ? shade(fill, 0.62) : stroke, w || 0.35);
}

/** Flat-shaded isometric light factor from outward face normal. */
function roadLight(nx, ny, nz) {
  const x = nx / ROAD_NS;
  const y = ny / ROAD_NS;
  const m = Math.hypot(x, y, nz) || 1;
  const X = x / m;
  const Y = y / m;
  const Z = nz / m;
  return 1.12 * Math.max(0, Z) ** 2 + 0.84 * Math.max(0, Y) ** 2 + 0.68 * Math.max(0, X) ** 2
    + 0.97 * (Math.min(0, X) ** 2 + Math.min(0, Y) ** 2) + 0.5 * Math.min(0, Z) ** 2;
}

/** Convex solid with exact arbitrary-angle back-face culling and normal-based flat shading. */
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
    rotPoly(R.items, R.ang, faces[i].p, fill, o.edge || shade(c, 0.56), o.w || 0.4);
  });
}

/** Tapered rectangular prism (symmetric across b = ±w). */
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

/** Axis-aligned box symmetric across b = ±w using shared rotBox back-face culling. */
function roadBox(R, f0, f1, w, z0, z1, col, o = {}) {
  if (!o.flat && !o.front && !o.rear && !o.side) {
    rotBox(R.items, R.ang, f0, f1, -w, w, z0, z1, col, o.top, o.edge || shade(col, 0.56), o.w || 0.4);
    return;
  }
  roadPrism(R, f0, f1, w, z0, f0, f1, w, z1, col, o);
}

/** Off-centre box spanning f0..f1 x b0..b1 x z0..z1 using shared rotBox. */
function roadBoxB(R, f0, f1, b0, b1, z0, z1, col, o = {}) {
  if (!o.flat && !o.front && !o.rear && !o.side) {
    rotBox(R.items, R.ang, f0, f1, b0, b1, z0, z1, col, o.top, o.edge || shade(col, 0.56), o.w || 0.4);
    return;
  }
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

/** Decal quad on the camera-facing vertical side plane (±b), culled head-on/tail-on. */
function roadSide(R, f0, f1, b, z0, z1, fill, stroke, w) {
  if (!R.hasSide) return;
  const st = stroke === undefined ? shade(fill, 0.62) : stroke;
  if (w && st) {
    const sb = R.sideSign * b;
    rotPoly(R.items, R.ang, [[f0, sb, z0], [f1, sb, z0], [f1, sb, z1], [f0, sb, z1]], fill, st, w);
  } else {
    rotSidePatch(R.items, R.ang, f0, f1, b, z0, z1, fill, st);
  }
}

/** Decal quad on a camera-facing front (f >= 0) or rear (f < 0) end plane. */
function roadEnd(R, f, b0, b1, z0, z1, fill, stroke, w) {
  const isFront = f >= 0;
  const st = stroke === undefined ? shade(fill, 0.62) : stroke;
  if (w && st) {
    if (isFront ? !R.frontVis : !R.rearVis) return;
    rotPoly(R.items, R.ang, [[f, b0, z0], [f, b1, z0], [f, b1, z1], [f, b0, z1]], fill, st, w);
  } else {
    rotEndPatch(R.items, R.ang, isFront, f, b0, b1, z0, z1, fill, st);
  }
}

/** Decal quad on a horizontal plane z. */
function roadTop(R, f0, f1, b0, b1, z, fill, stroke, w) {
  roadFace(R, [[f0, b0, z], [f1, b0, z], [f1, b1, z], [f0, b1, z]], fill, stroke, w);
}

/** Thin ribbon bar between two 3D vehicle-local points (poles, pantograph arms, railings). */
function roadBar(R, p0, p1, t, fill) {
  roadFace(R, [p0, p1, [p1[0], p1[1], p1[2] + t], [p0[0], p0[1], p0[2] + t]], fill, shade(fill, 0.55), 0.3);
}

/** Soft two-pass rotated elliptical ground shadow centred on f0..f1. */
function roadShadow(R, f0, f1, w) {
  const halfLen = (f1 - f0) / 2;
  rotShadow(R.items, R.ang, halfLen + 0.044, w + 0.044, 'rgba(12,18,28,0.14)');
  rotShadow(R.items, R.ang, halfLen + 0.018, w + 0.018, 'rgba(12,18,28,0.18)');
}

/** Wheel disc in side plane b, centre f, radius r px. */
function roadWheel(R, f, b, r, opt = {}) {
  const k = r / ROAD_PX;
  const pts = [];
  const hp = [];
  const hubRatio = opt.aero ? 0.74 : 0.46;
  const outSign = b >= 0 ? 1 : -1;
  for (let i = 0; i < 10; i++) {
    const t = (i / 10) * Math.PI * 2;
    pts.push([f + Math.cos(t) * k, b, r + Math.sin(t) * r]);
    hp.push([f + Math.cos(t) * k * hubRatio, b + outSign * 0.0005, r + Math.sin(t) * r * hubRatio]);
  }
  roadFace(R, pts, TYRE, '#0b0e12', 0.35);
  if (opt.hub !== false && R.hasSide) {
    roadFace(R, hp, opt.hubCol || HUB, opt.hubEdge || '#4b5563', 0.25);
  }
}

/** Wheel arch recess behind a near wheel. */
function roadArch(R, f, b, r, col) {
  if (!R.hasSide) return;
  const k = r / ROAD_PX;
  const pts = [];
  for (let i = 0; i <= 6; i++) {
    const t = (i / 6) * Math.PI;
    pts.push([f + Math.cos(t) * k, b, r * 0.85 + Math.sin(t) * r]);
  }
  roadFace(R, pts, col, null);
}

/** Draw far-side or near-side wheel sets in painter's order for any heading angle. */
function roadWheels(R, fs, W, r, which, opt = {}) {
  // Sort wheel stations far-to-near along vehicle axis for crisp head-on/diagonal overlap
  const ordered = [...fs].sort((a, b) => a * R.endVis - b * R.endVis);
  const farB = -R.sideSign * (W - 0.004);
  const nearB = R.sideSign * (W + 0.0016);
  const archB = R.sideSign * (W + 0.0008);
  for (const f of ordered) {
    if (!R.hasSide) {
      // Head-on / tail-on: render symmetric under-fender tyres on both sides
      if (which === 'near') {
        const [sx, sy] = roadPt(R, f, 0, r);
        if (Number.isFinite(sx) && Number.isFinite(sy)) {
          roadBoxB(R, f - 0.012, f + 0.012, -W - 0.002, -W + 0.016, 0.1, r * 1.9, TYRE, { edge: '#0b0e12', w: 0.3 });
          roadBoxB(R, f - 0.012, f + 0.012, W - 0.016, W + 0.002, 0.1, r * 1.9, TYRE, { edge: '#0b0e12', w: 0.3 });
        }
      }
      continue;
    }
    if (which === 'far') {
      roadWheel(R, f, farB, r, { hub: false });
    } else {
      if (opt.archCol) roadArch(R, f, archB, r * 1.22, opt.archCol);
      roadWheel(R, f, nearB, r, opt);
    }
  }
}

/** Sort parts far-to-near along travel axis (or [f, fn] / [f, b, fn]) and invoke each callback. */
function roadOrder(R, parts) {
  parts.sort((p, q) => {
    const dp = p.length === 3 ? p[0] * R.endVis + p[1] * R.sideVis : p[0] * R.endVis;
    const dq = q.length === 3 ? q[0] * R.endVis + q[1] * R.sideVis : q[0] * R.endVis;
    return dp - dq;
  });
  for (const p of parts) p[p.length - 1]();
}

/** Head/tail lamps on camera-facing end plus subtle side corner markers. */
function roadLamps(R, f0, f1, W, z0, z1, opt = {}) {
  const head = opt.head || HEAD_WARM;
  const tail = opt.tail || TAIL;
  const i0 = opt.in != null ? opt.in : 0.48;
  const i1 = opt.out != null ? opt.out : 0.84;
  if (R.frontVis && opt.front !== false) {
    const fv = f1 + 0.0009;
    rotEndPatch(R.items, R.ang, true, fv, W * i0, W * i1, z0, z1, head, shade(head, 0.55));
    rotEndPatch(R.items, R.ang, true, fv, -W * i1, -W * i0, z0, z1, head, shade(head, 0.55));
  } else if (R.rearVis && opt.rear !== false) {
    const fv = f0 - 0.0009;
    rotEndPatch(R.items, R.ang, false, fv, W * i0, W * i1, z0, z1, tail, shade(tail, 0.55));
    rotEndPatch(R.items, R.ang, false, fv, -W * i1, -W * i0, z0, z1, tail, shade(tail, 0.55));
  }
  const m = opt.marker != null ? opt.marker : 0.009;
  if (opt.front !== false) roadSide(R, f1 - m, f1, W + 0.0012, z0, z1, head, null);
  if (opt.rear !== false) roadSide(R, f0, f0 + m, W + 0.0012, z0, z1, tail, null);
}

/** Diagonal glass sheen streak across the camera-facing side window band. */
function glassSheen(R, f, b, z0, z1, span = 0.018) {
  if (!R.hasSide) return;
  const sb = R.sideSign * b;
  roadFace(R, [
    [f, sb, z0 + 0.2],
    [f + span, sb, z0 + 0.2],
    [f + span + 0.012, sb, z1 - 0.2],
    [f + 0.012, sb, z1 - 0.2],
  ], GLASS_TOP, null);
}

/** Row of individual framed side windows with subtle reflection highlights. */
function windowRow(R, f0, f1, b, z0, z1, n, edge, glassCol = GLASS) {
  if (!R.hasSide) return;
  const step = (f1 - f0) / n;
  const pad = Math.min(0.004, step * 0.11);
  for (let i = 0; i < n; i++) {
    const a0 = f0 + i * step + pad;
    const a1 = f0 + (i + 1) * step - pad;
    roadSide(R, a0, a1, b, z0, z1, glassCol, edge, 0.3);
    if (i % 2 === 0 && a1 - a0 > 0.022) {
      roadSide(R, a0 + 0.003, a0 + (a1 - a0) * 0.34, b + 0.0003, z1 - (z1 - z0) * 0.28, z1 - 0.18, GLASS_TOP, null);
    }
  }
}

/** Articulation accordion bellows with vertical concertina ribs. */
function roadBellows(R, f0, f1, W, z0, z1, ribs = 4) {
  roadBox(R, f0, f1, W * 0.92, z0, z1, '#2d343e', { top: '#3a424e', edge: '#161b22' });
  for (let i = 1; i <= ribs; i++) {
    const a = f0 + ((f1 - f0) * i) / (ribs + 1);
    roadSide(R, a - 0.0012, a + 0.0012, W * 0.92 + 0.0008, z0 + 0.15, z1 - 0.25, '#11161d', null);
    roadTop(R, a - 0.0012, a + 0.0012, -W * 0.9, W * 0.9, z1 + 0.02, '#1a2029', null);
  }
}

/** Amber or cyan LED destination display on a sloped/vertical front face. */
function ledSign(R, fAt, bHalf, z0, z1, textCol = AMBER) {
  if (!R.frontVis) return;
  const f0 = fAt(z0) + 0.001;
  const f1 = fAt(z1) + 0.001;
  roadFace(R, [
    [f0, -bHalf, z0], [f0, bHalf, z0], [f1, bHalf, z1], [f1, -bHalf, z1],
  ], '#0f172a', '#020617', 0.25);
  const zm = (z0 + z1) / 2;
  const fm = fAt(zm) + 0.0013;
  roadFace(R, [
    [fm, -bHalf * 0.78, zm - (z1 - z0) * 0.22],
    [fm, bHalf * 0.78, zm - (z1 - z0) * 0.22],
    [fm, bHalf * 0.78, zm + (z1 - z0) * 0.22],
    [fm, -bHalf * 0.78, zm + (z1 - z0) * 0.22],
  ], textCol, null);
}

// ---------------------------------------------------------------------------------------------
// Gen 1 (1930s–1950s Vintage)
// ---------------------------------------------------------------------------------------------

/**
 * 1. `bus_vintage_nose` — 1930s bonneted classic bus.
 * Projecting rounded engine hood, chrome radiator grille, split windshield,
 * cream roof with rooftop luggage rack & suitcases, brass headlights.
 */
function buildVintageNose(R, livery) {
  const L = 0.255;
  const W = 0.078;
  const H = 8.4;
  const cabF = 0.125;
  const cream = '#f5efe0';
  const brass = '#d97706';
  const chrome = '#e2e8f0';
  const edge = shade(livery, 0.5);
  const wf = [-L * 0.62, L * 0.68];

  roadShadow(R, -L, L, W);
  roadWheels(R, wf, W, 1.65, 'far');

  // Rear passenger saloon + cab
  const drawBody = () => {
    // Lower livery hull
    roadBox(R, -L, cabF, W, 1.1, 4.1, livery, { edge });
    // Upper cream window body + domed cream roof
    roadPrism(R, -L, cabF, W, 4.1, -L + 0.004, cabF - 0.008, W - 0.003, H - 0.8, cream, { edge: shade(cream, 0.6) });
    roadPrism(R, -L + 0.004, cabF - 0.008, W - 0.003, H - 0.8, -L + 0.014, cabF - 0.018, W - 0.014, H, cream, { top: '#faf6ec', edge: shade(cream, 0.65) });
    // Chrome waist beltline + dark running board skirt
    roadSide(R, -L, cabF, W + 0.0009, 1.1, 1.6, '#27272a', null);
    roadSide(R, -L, cabF, W + 0.001, 3.85, 4.25, chrome, shade(chrome, 0.55), 0.25);
    // 5 vintage framed side windows
    windowRow(R, -L + 0.016, cabF - 0.042, W + 0.0009, 4.5, 7.2, 5, shade(cream, 0.52));
    // Front folding door just behind cab pillar
    roadSide(R, cabF - 0.036, cabF - 0.01, W + 0.0012, 1.5, 7.1, shade(livery, 0.78), edge, 0.3);
    roadSide(R, cabF - 0.033, cabF - 0.013, W + 0.0015, 4.6, 6.8, GLASS, edge, 0.25);

    // Split windshield on cab front (visible when heading toward camera)
    if (R.frontVis) {
      roadEnd(R, cabF - 0.003, -W * 0.82, -W * 0.08, 4.6, 7.2, GLASS, shade(cream, 0.55), 0.3);
      roadEnd(R, cabF - 0.003, W * 0.08, W * 0.82, 4.6, 7.2, GLASS, shade(cream, 0.55), 0.3);
      roadEnd(R, cabF - 0.002, -W * 0.08, W * 0.08, 4.5, 7.3, cream, null);
      // Vintage destination board above windshield
      roadEnd(R, cabF - 0.007, -W * 0.52, W * 0.52, 7.35, 7.95, '#1e293b', '#0f172a', 0.25);
      roadEnd(R, cabF - 0.006, -W * 0.4, W * 0.4, 7.5, 7.8, '#fef3c7', null);
    } else if (R.rearVis) {
      // Rear window & spare wheel silhouette
      roadEnd(R, -L - 0.0008, -W * 0.65, W * 0.65, 4.6, 7.0, GLASS, shade(cream, 0.55), 0.3);
      roadEnd(R, -L - 0.0009, -W * 0.86, W * 0.86, 1.1, 1.7, chrome, '#475569', 0.3);
    }

    // Rooftop luggage rack + vintage leather suitcases
    const r0 = -L + 0.025;
    const r1 = cabF - 0.06;
    const rw = W * 0.64;
    roadTop(R, r0, r1, -rw, rw, H + 0.04, '#78716c', '#44403c', 0.3);
    roadBar(R, [r0, rw, H + 0.7], [r1, rw, H + 0.7], 0.28, '#52525b');
    roadBar(R, [r0, -rw, H + 0.7], [r1, -rw, H + 0.7], 0.28, '#52525b');
    // Suitcases inside the rack (depth-ordered for all 16 headings)
    roadOrder(R, [
      [r0 + 0.05, -rw * 0.3, () => roadBoxB(R, r0 + 0.015, r0 + 0.085, -rw * 0.75, rw * 0.15, H, H + 1.15, '#92400e', { top: '#b45309', edge: '#451a03' })],
      [r0 + 0.1375, rw * 0.29, () => roadBoxB(R, r0 + 0.10, r0 + 0.175, -rw * 0.2, rw * 0.78, H, H + 0.95, '#a16207', { top: '#ca8a04', edge: '#422006' })],
    ]);
  };

  // Projecting rounded engine bonnet / nose + chrome grille + brass headlights
  const drawBonnet = () => {
    const bw = W * 0.62;
    // Lower chassis apron & mudguards
    roadBox(R, cabF - 0.004, L, W * 0.96, 1.0, 2.2, shade(livery, 0.72), { edge });
    // Tapered engine hood
    roadPrism(R, cabF - 0.004, L - 0.012, bw, 2.0, cabF - 0.004, L - 0.024, bw * 0.82, 4.7, livery, { top: shade(livery, 1.15), edge });
    // Side engine louvres
    for (let i = 0; i < 4; i++) {
      const a = cabF + 0.018 + i * 0.018;
      roadSide(R, a, a + 0.006, bw + 0.0008, 2.4, 3.8, shade(livery, 0.55), null);
    }
    // Chrome front bumper & vertical radiator grille + brass headlamps
    if (R.frontVis) {
      roadEnd(R, L - 0.011, -bw * 0.72, bw * 0.72, 2.0, 4.4, '#cbd5e1', '#475569', 0.35);
      for (const b of [-bw * 0.42, 0, bw * 0.42]) {
        roadEnd(R, L - 0.01, b - 0.003, b + 0.003, 2.1, 4.3, '#475569', null);
      }
      roadEnd(R, L + 0.001, -W * 0.94, W * 0.94, 1.1, 1.65, chrome, '#475569', 0.3);
      // Brass round headlight pods on fenders
      for (const b of [-W * 0.72, W * 0.72]) {
        roadBoxB(R, L - 0.036, L - 0.008, b - 0.013, b + 0.013, 2.3, 3.35, brass, { edge: '#78350f' });
        roadEnd(R, L - 0.007, b - 0.011, b + 0.011, 2.4, 3.25, HEAD_WARM, '#92400e', 0.25);
      }
    }
    // Side lamp markers
    roadSide(R, L - 0.024, L - 0.008, W * 0.96 + 0.001, 2.4, 3.2, HEAD_WARM, '#92400e', 0.25);
    roadSide(R, -L, -L + 0.012, W + 0.0012, 1.8, 2.5, TAIL, null);
  };

  roadOrder(R, [
    [(-L + cabF) / 2, drawBody],
    [(cabF + L) / 2, drawBonnet],
  ]);

  roadWheels(R, wf, W, 1.65, 'near', { archCol: '#1f2630', hubCol: '#d6d3d1' });
}

/**
 * 2. `bus_routemaster` — 1950s iconic double-decker.
 * Two full window tiers, rounded red/livery roof, recessed half-cab with bonnet nose,
 * and rear open boarding platform with vertical chrome grab pole.
 */
function buildRoutemaster(R, livery) {
  const L = 0.245;
  const W = 0.08;
  const H = 13.1;
  const deckSplit = 6.7;
  const platF = -0.175;
  const cabF = 0.175;
  const cream = '#f7f3e6';
  const edge = shade(livery, 0.48);
  const wf = [-L * 0.56, L * 0.66];

  roadShadow(R, -L, L, W);
  roadWheels(R, wf, W, 1.58, 'far');

  // Lower deck sections in painter's order
  const drawRearPlatform = () => {
    // Open boarding platform floor + back wall + vertical chrome pole (depth-ordered across b)
    roadBox(R, -L, platF, W * 0.96, 0.9, 1.55, '#27272a', { top: '#3f3f46', edge: '#09090b' });
    roadOrder(R, [
      [(-L + platF) / 2, -W * 0.5, () => roadBoxB(R, -L, platF, -W, 0.006, 1.55, deckSplit, livery, { edge })],
      [platF, W * 0.45, () => roadEnd(R, platF - 0.001, 0.006, W * 0.92, 1.55, deckSplit - 0.2, '#1e293b', null)],
      [-L + 0.012, W * 0.86, () => roadBoxB(R, -L + 0.008, -L + 0.016, W * 0.82, W * 0.90, 1.5, deckSplit, '#e2e8f0', { top: '#f8fafc', edge: '#64748b', w: 0.25 })],
    ]);
    // Rear tail lights
    if (R.rearVis) {
      roadEnd(R, -L - 0.0008, -W * 0.82, -W * 0.5, 1.8, 2.5, TAIL, '#7f1d1d', 0.25);
      roadEnd(R, -L - 0.0008, W * 0.5, W * 0.82, 1.8, 2.5, TAIL, '#7f1d1d', 0.25);
    }
  };

  const drawMainLower = () => {
    roadBox(R, platF, cabF, W, 1.0, deckSplit, livery, { edge });
    roadSide(R, platF, cabF, W + 0.0009, 1.0, 1.65, '#262b33', null);
    // Cream waist band between decks
    roadSide(R, platF, cabF, W + 0.001, deckSplit - 0.55, deckSplit + 0.25, cream, null);
    // Lower deck 4 classic windows
    windowRow(R, platF + 0.012, cabF - 0.01, W + 0.0009, 3.25, 5.95, 4, edge);
  };

  const drawFrontHalfCab = () => {
    // Recessed driver half-cab (-b) + engine bonnet (+b), depth-ordered across b
    roadOrder(R, [
      [(cabF + L) / 2, -W * 0.5, () => roadBoxB(R, cabF, L - 0.012, -W, 0.006, 1.1, deckSplit, livery, { edge })],
      [(cabF + L) / 2, W * 0.5, () => roadBoxB(R, cabF, L, 0.006, W * 0.94, 1.1, 4.4, livery, { edge })],
    ]);
    roadSide(R, cabF + 0.006, L - 0.012, W * 0.94 + 0.0009, 1.1, 1.65, '#262b33', null);
    // Driver side window
    if (R.frontVis) {
      roadEnd(R, L - 0.011, -W * 0.88, -0.004, 4.2, 6.2, GLASS, edge, 0.3);
      // Classic Routemaster vertical chrome grille on bonnet
      roadEnd(R, L + 0.0008, 0.014, W * 0.78, 1.6, 4.1, '#d1d5db', '#475569', 0.3);
      for (const z of [2.1, 2.8, 3.5]) {
        roadEnd(R, L + 0.001, 0.018, W * 0.74, z, z + 0.2, '#475569', null);
      }
      // Classic round headlamps
      roadEnd(R, L + 0.0009, -W * 0.82, -W * 0.54, 1.9, 2.75, HEAD_WARM, '#92400e', 0.25);
      roadEnd(R, L + 0.0009, W * 0.62, W * 0.88, 1.9, 2.75, HEAD_WARM, '#92400e', 0.25);
    }
    roadSide(R, L - 0.012, L, W * 0.94 + 0.0012, 1.9, 2.7, HEAD_WARM, null);
  };

  roadOrder(R, [
    [(-L + platF) / 2, drawRearPlatform],
    [(platF + cabF) / 2, drawMainLower],
    [(cabF + L) / 2, drawFrontHalfCab],
  ]);

  // Full-length upper deck overhanging both platform and half-cab
  const u0 = -L + 0.006;
  const u1 = L - 0.01;
  roadBox(R, u0, u1, W, deckSplit, H - 1.1, livery, { edge });
  // Rounded Routemaster dome roof
  roadPrism(R, u0, u1, W, H - 1.1, u0 + 0.012, u1 - 0.014, W - 0.014, H, shade(livery, 1.06), { top: shade(livery, 1.16), edge });
  // Cream upper beltline + 5 upper deck windows
  roadSide(R, u0, u1, W + 0.001, deckSplit, deckSplit + 0.55, cream, null);
  windowRow(R, u0 + 0.014, u1 - 0.014, W + 0.0009, 7.65, 11.45, 5, edge);

  // Upper deck front / rear glazing & classic route blind
  if (R.frontVis) {
    roadEnd(R, u1 + 0.0008, -W * 0.84, W * 0.84, 7.9, 11.4, GLASS, edge, 0.3);
    // Classic black/white destination blind between decks
    roadEnd(R, u1 + 0.001, -W * 0.58, W * 0.58, 6.75, 7.65, '#111827', '#020617', 0.25);
    roadEnd(R, u1 + 0.0013, -W * 0.44, W * 0.44, 7.0, 7.4, '#f8fafc', null);
  } else if (R.rearVis) {
    roadEnd(R, u0 - 0.0008, -W * 0.78, W * 0.78, 7.9, 11.3, GLASS, edge, 0.3);
    roadEnd(R, u0 - 0.001, -W * 0.36, W * 0.36, 6.85, 7.55, '#111827', null);
  }

  roadWheels(R, wf, W, 1.58, 'near', { archCol: '#1f2630', hubCol: '#cbd5e1' });
}

// ---------------------------------------------------------------------------------------------
// Gen 2 (1960s–1980s Classic Transit)
// ---------------------------------------------------------------------------------------------

/**
 * 3. `bus_ikarus` — 1970s Ikarus / classic European city bus.
 * Crisp boxy silhouette, deep panoramic side windows with thin pillars & upper vent transoms,
 * rooftop ventilation hatches, wraparound dark bumper.
 */
function buildIkarus(R, livery) {
  const L = 0.265;
  const W = 0.08;
  const H = 8.4;
  const cream = '#f1efe8';
  const edge = shade(livery, 0.5);
  const wf = [-L * 0.62, L * 0.64];

  roadShadow(R, -L, L, W);
  roadWheels(R, wf, W, 1.5, 'far');

  // Crisp boxy body (very subtle front rake)
  roadPrism(R, -L, L, W, 1.0, -L + 0.002, L - 0.006, W, 3.5, livery, { edge });
  roadPrism(R, -L + 0.002, L - 0.006, W, 3.5, -L + 0.003, L - 0.011, W, H - 0.45, cream, { edge: shade(cream, 0.62) });
  // Crisp flat roof cap
  roadPrism(R, -L + 0.003, L - 0.011, W, H - 0.45, -L + 0.007, L - 0.015, W - 0.005, H, '#e5e7eb', { top: '#f3f4f6', edge: '#64748b' });

  // Wraparound dark rubber bumper + chrome belt molding
  roadSide(R, -L, L, W + 0.0009, 1.0, 1.65, '#1f2937', null);
  roadSide(R, -L + 0.002, L - 0.006, W + 0.001, 3.3, 3.65, '#cbd5e1', '#475569', 0.25);

  // Deep panoramic side windows with thin pillars & upper sliding-vent bar
  const wf0 = -L + 0.014;
  const wf1 = L - 0.036;
  roadSide(R, wf0, wf1, W + 0.0009, 3.75, 7.35, GLASS, shade(cream, 0.55), 0.35);
  const bays = 6;
  for (let i = 1; i < bays; i++) {
    const a = wf0 + ((wf1 - wf0) * i) / bays;
    roadSide(R, a - 0.0022, a + 0.0022, W + 0.0011, 3.7, 7.4, cream, null);
  }
  // Upper sliding transom vent rail across all panes
  roadSide(R, wf0, wf1, W + 0.0012, 6.45, 6.65, '#94a3b8', null);
  glassSheen(R, -0.14, W + 0.0013, 3.8, 6.4, 0.02);
  glassSheen(R, 0.04, W + 0.0013, 3.8, 6.4, 0.02);

  // Two classic folding transit doors (front & center)
  for (const d of [-0.02, L - 0.024]) {
    roadSide(R, d - 0.013, d + 0.013, W + 0.0013, 1.3, 7.3, shade(livery, 0.8), edge, 0.3);
    roadSide(R, d - 0.01, d + 0.01, W + 0.0015, 3.8, 7.0, GLASS_DARK, null);
    roadSide(R, d - 0.0009, d + 0.0009, W + 0.0017, 1.4, 7.2, '#1f2937', null);
  }

  // Front & rear faces
  if (R.frontVis) {
    roadFace(R, [
      [L - 0.005, -W * 0.88, 3.6], [L - 0.005, W * 0.88, 3.6],
      [L - 0.01, W * 0.88, 7.2], [L - 0.01, -W * 0.88, 7.2],
    ], GLASS, shade(cream, 0.55), 0.3);
    // Classic split-centre windshield wiper post
    roadEnd(R, L - 0.007, -0.0025, 0.0025, 3.6, 7.2, '#334155', null);
    // Illuminated route number box
    roadEnd(R, L - 0.009, -W * 0.56, W * 0.56, 7.3, 7.88, '#111827', '#020617', 0.25);
    roadEnd(R, L - 0.0085, -W * 0.42, W * 0.42, 7.44, 7.74, '#fde68a', null);
    // Dark front radiator grille + wraparound bumper
    roadEnd(R, L + 0.0008, -W * 0.52, W * 0.52, 1.75, 2.7, '#1f2937', '#0f172a', 0.25);
    roadEnd(R, L + 0.001, -W * 0.96, W * 0.96, 1.0, 1.62, '#1f2937', '#0f172a', 0.25);
  } else if (R.rearVis) {
    roadEnd(R, -L - 0.0008, -W * 0.82, W * 0.82, 4.0, 7.1, GLASS, shade(cream, 0.55), 0.3);
    roadEnd(R, -L - 0.0009, -W * 0.65, W * 0.65, 1.75, 2.8, '#27272a', null);
    roadEnd(R, -L - 0.001, -W * 0.96, W * 0.96, 1.0, 1.62, '#1f2937', null);
  }

  // 3 raised rooftop ventilation hatches (depth-ordered)
  roadOrder(R, [-0.15, 0.0, 0.14].map((hf) => [
    hf,
    () => roadBox(R, hf - 0.032, hf + 0.032, W * 0.5, H, H + 0.72, '#cbd5e1', { top: '#f1f5f9', edge: '#64748b' }),
  ]));

  roadWheels(R, wf, W, 1.5, 'near', { archCol: '#1f2630' });
  roadLamps(R, -L, L, W, 1.9, 2.65, { in: 0.56, out: 0.88 });
}

/**
 * 4. `bus_coach_classic` — 1970s Greyhound / Setra Scenicruiser intercity coach.
 * Elevated upper rear deck, fluted silver lower body, slanted scenic windows,
 * underfloor luggage doors, tandem rear axles.
 */
function buildCoachClassic(R, livery) {
  const L = 0.285;
  const W = 0.082;
  const Hlow = 8.3;
  const Hhi = 10.2;
  const stepF = 0.075;
  const silver = '#cbd5e1';
  const edge = shade(livery, 0.5);
  const wf = [-L * 0.72, -L * 0.46, L * 0.66];

  roadShadow(R, -L, L, W);
  roadWheels(R, wf, W, 1.5, 'far');

  // Elevated rear scenic section
  const drawRearDeck = () => {
    // Fluted silver lower baggage hull
    roadBox(R, -L, stepF + 0.01, W, 1.1, 3.8, silver, { edge: '#64748b' });
    // Upper livery scenic deck
    roadBox(R, -L, stepF + 0.01, W, 3.8, Hhi - 0.7, livery, { edge });
    roadPrism(R, -L, stepF + 0.01, W, Hhi - 0.7, -L + 0.01, stepF, W - 0.01, Hhi, '#f1f5f9', { top: '#f8fafc', edge: '#64748b' });

    // Metallic fluting grooves along silver lower body
    for (const z of [1.7, 2.35, 3.0]) {
      roadSide(R, -L + 0.006, stepF + 0.004, W + 0.0009, z, z + 0.2, '#94a3b8', null);
    }
    // Underfloor luggage bay doors (3 bays with vertical seams + chrome latches)
    for (let i = 0; i < 3; i++) {
      const a = -0.10 + i * 0.058;
      roadSide(R, a, a + 0.002, W + 0.0011, 1.25, 3.55, '#475569', null);
      roadSide(R, a + 0.022, a + 0.036, W + 0.0011, 2.55, 2.85, '#f8fafc', '#475569', 0.2);
    }
    // Elevated scenic window band with slanted parallelogram pillars
    const wf0 = -L + 0.018;
    const wf1 = stepF - 0.012;
    roadSide(R, wf0, wf1, W + 0.0009, 5.2, 8.75, GLASS, edge, 0.35);
    if (R.hasSide) {
      const pb = R.sideSign * (W + 0.0011);
      for (let i = 1; i < 4; i++) {
        const a = wf0 + ((wf1 - wf0) * i) / 4;
        roadFace(R, [
          [a - 0.005, pb, 5.15],
          [a + 0.003, pb, 5.15],
          [a + 0.016, pb, 8.8],
          [a + 0.008, pb, 8.8],
        ], '#e2e8f0', null);
      }
    }
    // Skylight glass strip along upper shoulder
    roadSide(R, wf0 + 0.01, wf1 - 0.008, W - 0.003, Hhi - 0.65, Hhi - 0.12, GLASS_TOP, '#334155', 0.25);
    glassSheen(R, -0.18, W + 0.0012, 5.3, 8.6, 0.024);

    // Forward-facing elevated panoramic brow window above lower deck
    if (R.frontVis) {
      roadEnd(R, stepF + 0.0108, -W * 0.82, W * 0.82, Hlow + 0.1, Hhi - 0.8, GLASS, edge, 0.3);
    } else if (R.rearVis) {
      roadEnd(R, -L - 0.0008, -W * 0.78, W * 0.78, 5.4, 8.6, GLASS, edge, 0.3);
      roadEnd(R, -L - 0.0009, -W * 0.68, W * 0.68, 1.8, 3.2, '#475569', null);
    }
  };

  // Lower front driver/lounge deck
  const drawFrontDeck = () => {
    const rake = 0.022;
    roadPrism(R, stepF, L, W, 1.1, stepF, L - rake * 0.35, W, 3.8, silver, { edge: '#64748b' });
    roadPrism(R, stepF, L - rake * 0.35, W, 3.8, stepF, L - rake, W, Hlow - 0.55, livery, { edge });
    roadPrism(R, stepF, L - rake, W, Hlow - 0.55, stepF, L - rake - 0.008, W - 0.008, Hlow, '#f1f5f9', { top: '#f8fafc', edge: '#64748b' });
    // Fluted silver grooves continuing forward
    for (const z of [1.7, 2.35, 3.0]) {
      roadSide(R, stepF, L - 0.012, W + 0.0009, z, z + 0.2, '#94a3b8', null);
    }
    // Lower front panoramic side window & passenger entry door
    roadSide(R, stepF + 0.008, L - 0.054, W + 0.0009, 4.3, 7.35, GLASS, edge, 0.3);
    roadSide(R, L - 0.044, L - 0.018, W + 0.0012, 1.4, 7.2, '#334155', edge, 0.3);
    roadSide(R, L - 0.04, L - 0.022, W + 0.0015, 4.3, 6.9, GLASS_DARK, null);

    // Raked front windshield & chrome bumper
    if (R.frontVis) {
      const at = (z) => L - rake * (z - 1.1) / (Hlow - 0.55 - 1.1);
      roadFace(R, [
        [at(3.9) + 0.0008, -W * 0.86, 3.9], [at(3.9) + 0.0008, W * 0.86, 3.9],
        [at(7.3) + 0.0008, W * 0.86, 7.3], [at(7.3) + 0.0008, -W * 0.86, 7.3],
      ], GLASS, edge, 0.35);
      // Chrome bumper & emblem grille
      roadEnd(R, L + 0.0009, -W * 0.94, W * 0.94, 1.1, 1.75, '#e2e8f0', '#64748b', 0.3);
      roadEnd(R, L + 0.0008, -W * 0.44, W * 0.44, 2.1, 3.0, '#334155', null);
    }
  };

  roadOrder(R, [
    [(-L + stepF) / 2, drawRearDeck],
    [(stepF + L) / 2, drawFrontDeck],
  ]);

  // Rooftop AC unit on elevated deck
  roadBox(R, -0.16, -0.02, W * 0.52, Hhi, Hhi + 0.7, '#cbd5e1', { top: '#f1f5f9', edge: '#64748b' });

  roadWheels(R, wf, W, 1.5, 'near', { archCol: '#1f2630', hubCol: '#e2e8f0' });
  roadLamps(R, -L, L, W, 1.95, 2.75, { in: 0.48, out: 0.88 });
}

// ---------------------------------------------------------------------------------------------
// Gen 3 (1990s–2010s Modern Transit)
// ---------------------------------------------------------------------------------------------

/**
 * 5. `bus_lowfloor` — Mercedes Citaro / Solaris low-floor urban bus.
 * Sleek dark-tinted continuous window band, amber LED destination sign,
 * slim rooftop AC unit, low boarding step.
 */
function buildLowFloor(R, livery) {
  const L = 0.265;
  const W = 0.08;
  const H = 8.5;
  const rake = 0.012;
  const edge = shade(livery, 0.48);
  const wf = [-L * 0.62, L * 0.64];

  roadShadow(R, -L, L, W);
  roadWheels(R, wf, W, 1.45, 'far');

  // Low-floor chassis drops down to z = 0.65
  roadPrism(R, -L, L, W, 0.65, -L + 0.004, L - rake, W, H - 0.55, livery, { edge });
  roadPrism(R, -L + 0.004, L - rake, W, H - 0.55, -L + 0.01, L - rake - 0.008, W - 0.007, H, shade(livery, 1.08), { top: '#e2e8f0', edge });

  const at = (z) => L - rake * (z - 0.65) / (H - 0.55 - 0.65);

  // Low charcoal skirt & modern silver accent stripe
  roadSide(R, -L + 0.003, L, W + 0.0008, 0.65, 1.35, '#1e293b', null);
  roadSide(R, -L + 0.005, at(2.5), W + 0.0009, 2.05, 2.55, '#f8fafc', null);

  // Continuous flush dark-tinted window band
  const wf0 = -L + 0.012;
  const wf1 = at(7.4) - 0.018;
  roadSide(R, wf0, wf1, W + 0.0009, 2.95, 7.45, GLASS_DARK, '#0b121c', 0.35);
  // Subtle dark flush glazing seams
  for (let i = 1; i < 5; i++) {
    const a = wf0 + ((wf1 - wf0) * i) / 5;
    roadSide(R, a - 0.0012, a + 0.0012, W + 0.0011, 2.95, 7.45, '#0b121c', null);
  }
  glassSheen(R, -0.16, W + 0.0012, 3.1, 7.3, 0.022);
  glassSheen(R, 0.06, W + 0.0012, 3.1, 7.3, 0.02);

  // Side amber LED route indicator
  roadSide(R, 0.075, 0.135, W + 0.0013, 6.7, 7.25, '#0f172a', null);
  roadSide(R, 0.083, 0.127, W + 0.0015, 6.85, 7.1, AMBER, null);

  // Low boarding double-leaf glazed doors (center & front)
  for (const d of [-0.015, L - 0.032]) {
    roadSide(R, d - 0.015, d + 0.015, W + 0.0013, 0.85, 7.35, '#334155', '#0f172a', 0.3);
    roadSide(R, d - 0.012, d + 0.012, W + 0.0015, 1.5, 7.05, GLASS, null);
    roadSide(R, d - 0.0009, d + 0.0009, W + 0.0017, 0.9, 7.3, '#0f172a', null);
  }

  // Tall panoramic front windshield & amber LED destination header
  if (R.frontVis) {
    roadFace(R, [
      [at(2.1) + 0.0008, -W * 0.88, 2.1], [at(2.1) + 0.0008, W * 0.88, 2.1],
      [at(7.05) + 0.0008, W * 0.88, 7.05], [at(7.05) + 0.0008, -W * 0.88, 7.05],
    ], GLASS_DARK, edge, 0.35);
    ledSign(R, at, W * 0.72, 7.15, 7.9, AMBER);
    roadEnd(R, L + 0.0008, -W * 0.94, W * 0.94, 0.7, 1.35, '#1e293b', null);
  } else if (R.rearVis) {
    roadEnd(R, -L - 0.0008, -W * 0.78, W * 0.78, 3.8, 7.1, GLASS_DARK, edge, 0.3);
    roadEnd(R, -L - 0.0009, -W * 0.56, W * 0.56, 1.35, 2.6, '#1e293b', null);
  }

  // Slim streamlined rooftop AC unit
  roadPrism(R, -0.14, 0.11, W * 0.64, H, -0.11, 0.08, W * 0.54, H + 0.9, '#dbe2ea', { top: '#f1f5f9', edge: '#64748b' });
  roadSide(R, -0.10, 0.06, W * 0.61 + 0.0008, H + 0.22, H + 0.62, '#475569', null);

  roadWheels(R, wf, W, 1.45, 'near', { archCol: '#111827', hubCol: '#cbd5e1' });
  roadLamps(R, -L, L, W, 1.45, 2.15, { in: 0.52, out: 0.88, head: HEAD_LED });
}

/**
 * 6. `bus_articulated` — Bendy articulated BRT bus.
 * Modern front cab + flexible dark corrugated accordion bellows + trailing section,
 * multi-door side profile, dual rooftop AC pods, 3 axles.
 */
function buildArticulated(R, livery) {
  const L = 0.34;
  const W = 0.08;
  const H = 8.5;
  const j = 0.026;
  const rake = 0.014;
  const edge = shade(livery, 0.48);
  const wf = [-L * 0.74, -L * 0.04, L * 0.72];

  roadShadow(R, -L, L, W);
  roadWheels(R, wf, W, 1.45, 'far');

  const drawSection = (f0, f1, isFront, isRear, doors) => {
    const rf = isFront ? rake : 0;
    const rb = isRear ? 0.004 : 0;
    roadPrism(R, f0, f1, W, 0.68, f0 + rb, f1 - rf, W, H - 0.52, livery, { edge });
    roadPrism(R, f0 + rb, f1 - rf, W, H - 0.52, f0 + rb + 0.006, f1 - rf - 0.006, W - 0.006, H, shade(livery, 1.08), { top: '#e2e8f0', edge });

    const at = (z) => f1 - rf * (z - 0.68) / (H - 0.52 - 0.68);
    roadSide(R, f0 + rb, f1, W + 0.0008, 0.68, 1.35, '#1e293b', null);
    roadSide(R, f0 + rb, at(2.5), W + 0.0009, 2.0, 2.55, '#f8fafc', null);

    // Continuous dark tinted window band
    const wf0 = f0 + (isRear ? 0.012 : 0.006);
    const wf1 = at(7.4) - (isFront ? 0.018 : 0.006);
    roadSide(R, wf0, wf1, W + 0.0009, 2.95, 7.45, GLASS_DARK, '#0b121c', 0.35);
    const segs = 3;
    for (let i = 1; i < segs; i++) {
      const a = wf0 + ((wf1 - wf0) * i) / segs;
      roadSide(R, a - 0.0012, a + 0.0012, W + 0.0011, 2.95, 7.45, '#0b121c', null);
    }
    glassSheen(R, (wf0 + wf1) * 0.5 - 0.02, W + 0.0012, 3.1, 7.3, 0.02);

    // Multi-door BRT sliding doors
    for (const d of doors) {
      roadSide(R, d - 0.014, d + 0.014, W + 0.0013, 0.85, 7.35, '#334155', '#0f172a', 0.3);
      roadSide(R, d - 0.011, d + 0.011, W + 0.0015, 1.5, 7.05, GLASS, null);
      roadSide(R, d - 0.0008, d + 0.0008, W + 0.0017, 0.9, 7.3, '#0f172a', null);
    }

    // Glazed front/rear ends
    if (isFront && R.frontVis) {
      roadFace(R, [
        [at(2.1) + 0.0008, -W * 0.88, 2.1], [at(2.1) + 0.0008, W * 0.88, 2.1],
        [at(7.05) + 0.0008, W * 0.88, 7.05], [at(7.05) + 0.0008, -W * 0.88, 7.05],
      ], GLASS_DARK, edge, 0.35);
      ledSign(R, at, W * 0.72, 7.15, 7.9, AMBER);
      roadEnd(R, f1 + 0.0008, -W * 0.94, W * 0.94, 0.7, 1.35, '#1e293b', null);
    }
    if (isRear && R.rearVis) {
      roadEnd(R, f0 - 0.0008, -W * 0.78, W * 0.78, 3.8, 7.1, GLASS_DARK, edge, 0.3);
      roadEnd(R, f0 - 0.0009, -W * 0.56, W * 0.56, 1.35, 2.6, '#1e293b', null);
    }

    // Rooftop AC pod per section
    const mid = (f0 + f1) / 2;
    roadPrism(R, mid - 0.068, mid + 0.068, W * 0.62, H, mid - 0.056, mid + 0.056, W * 0.52, H + 0.88, '#dbe2ea', { top: '#f1f5f9', edge: '#64748b' });
  };

  roadOrder(R, [
    [(-L - j) / 2, () => drawSection(-L, -j, false, true, [-L * 0.48])],
    [0, () => roadBellows(R, -j - 0.003, j + 0.003, W, 1.15, H - 0.35, 5)],
    [(j + L) / 2, () => drawSection(j, L, true, false, [L * 0.32, L - 0.03])],
  ]);

  roadWheels(R, wf, W, 1.45, 'near', { archCol: '#111827', hubCol: '#cbd5e1' });
  roadLamps(R, -L, L, W, 1.45, 2.15, { in: 0.52, out: 0.88, head: HEAD_LED });
}

/**
 * 7. `bus_double_modern` — Modern Enviro400 / Berlin double-decker.
 * Flush panoramic upper-deck front glass, sleek flat roof, LED route display,
 * modern two-tone livery.
 */
function buildDoubleModern(R, livery) {
  const L = 0.25;
  const W = 0.082;
  const H = 13.0;
  const rake = 0.01;
  const edge = shade(livery, 0.48);
  const accent = '#f1f5f9';
  const wf = [-L * 0.6, L * 0.64];

  roadShadow(R, -L, L, W);
  roadWheels(R, wf, W, 1.5, 'far');

  // Modern flat-sided two-tone body (low-floor skirt at z=0.7)
  roadPrism(R, -L, L, W, 0.7, -L + 0.003, L - rake, W, H - 0.45, livery, { edge });
  // Sleek flat roof cap
  roadPrism(R, -L + 0.003, L - rake, W, H - 0.45, -L + 0.008, L - rake - 0.006, W - 0.006, H, accent, { top: '#f8fafc', edge: '#64748b' });

  const at = (z) => L - rake * (z - 0.7) / (H - 0.45 - 0.7);

  // Dark skirt + two-tone inter-deck contrast band
  roadSide(R, -L + 0.003, L, W + 0.0008, 0.7, 1.35, '#1e293b', null);
  roadSide(R, -L + 0.003, at(6.8), W + 0.0009, 6.25, 7.15, accent, null);

  // Flush dark-tinted lower & upper window bands
  const wf0 = -L + 0.012;
  const wf1 = at(6.0) - 0.016;
  const uf1 = at(12.0) - 0.012;
  roadSide(R, wf0, wf1, W + 0.0009, 2.75, 6.05, GLASS_DARK, '#0b121c', 0.35);
  roadSide(R, wf0, uf1, W + 0.0009, 7.45, 11.95, GLASS_DARK, '#0b121c', 0.35);
  for (let i = 1; i < 5; i++) {
    const a = wf0 + ((uf1 - wf0) * i) / 5;
    roadSide(R, a - 0.0012, a + 0.0012, W + 0.0011, 7.45, 11.95, '#0b121c', null);
    if (a < wf1 - 0.01) roadSide(R, a - 0.0012, a + 0.0012, W + 0.0011, 2.75, 6.05, '#0b121c', null);
  }
  // Diagonal staircase glass highlight + sky reflection
  glassSheen(R, -0.05, W + 0.0012, 7.6, 11.8, 0.025);
  glassSheen(R, 0.08, W + 0.0012, 2.9, 5.9, 0.018);

  // Two modern low-floor glazed doors
  for (const d of [-0.03, L - 0.032]) {
    roadSide(R, d - 0.014, d + 0.014, W + 0.0013, 0.9, 6.0, '#334155', '#0f172a', 0.3);
    roadSide(R, d - 0.011, d + 0.011, W + 0.0015, 1.45, 5.75, GLASS, null);
    roadSide(R, d - 0.0008, d + 0.0008, W + 0.0017, 0.95, 5.95, '#0f172a', null);
  }

  // Front panoramic upper-deck glass, LED route display, lower windshield
  if (R.frontVis) {
    // Lower deck windshield
    roadFace(R, [
      [at(2.1) + 0.0008, -W * 0.88, 2.1], [at(2.1) + 0.0008, W * 0.88, 2.1],
      [at(6.1) + 0.0008, W * 0.88, 6.1], [at(6.1) + 0.0008, -W * 0.88, 6.1],
    ], GLASS_DARK, edge, 0.35);
    // Amber LED route display between decks
    ledSign(R, at, W * 0.74, 6.3, 7.25, AMBER);
    // Flush panoramic upper-deck front glass
    roadFace(R, [
      [at(7.45) + 0.0008, -W * 0.9, 7.45], [at(7.45) + 0.0008, W * 0.9, 7.45],
      [at(12.25) + 0.0008, W * 0.88, 12.25], [at(12.25) + 0.0008, -W * 0.88, 12.25],
    ], GLASS_DARK, '#0b121c', 0.35);
    // Subtle upper-glass reflection bar
    roadFace(R, [
      [at(11.1) + 0.0011, -W * 0.75, 11.1], [at(11.1) + 0.0011, W * 0.35, 11.1],
      [at(11.9) + 0.0011, W * 0.35, 11.9], [at(11.9) + 0.0011, -W * 0.75, 11.9],
    ], GLASS_TOP, null);
    roadEnd(R, L + 0.0008, -W * 0.94, W * 0.94, 0.75, 1.35, '#1e293b', null);
  } else if (R.rearVis) {
    roadEnd(R, -L - 0.0008, -W * 0.82, W * 0.82, 7.8, 11.7, GLASS_DARK, edge, 0.3);
    roadEnd(R, -L - 0.0009, -W * 0.6, W * 0.6, 1.5, 3.0, '#1e293b', null);
  }

  // Twin low-profile roof HVAC pods (depth-ordered)
  roadOrder(R, [
    [-0.085, () => roadBox(R, -0.15, -0.02, W * 0.56, H, H + 0.62, '#cbd5e1', { top: '#e2e8f0', edge: '#64748b' })],
    [0.09, () => roadBox(R, 0.04, 0.14, W * 0.52, H, H + 0.52, '#cbd5e1', { top: '#e2e8f0', edge: '#64748b' })],
  ]);

  roadWheels(R, wf, W, 1.5, 'near', { archCol: '#111827', hubCol: '#cbd5e1' });
  roadLamps(R, -L, L, W, 1.45, 2.05, { in: 0.54, out: 0.88, head: HEAD_LED });
}

// ---------------------------------------------------------------------------------------------
// Gen 4 (2020s+ Electric & Light Rail)
// ---------------------------------------------------------------------------------------------

/**
 * 8. `bus_electric_brt` — Sleek BYD / Volvo zero-emission electric BRT.
 * Sculpted aero front fascia, full-length rooftop battery fairing, glowing emerald/cyan
 * EV accent strip, aerodynamic wheel covers.
 */
function buildElectricBrt(R, livery) {
  const L = 0.28;
  const W = 0.082;
  const H = 8.6;
  const rake = 0.03;
  const evEmerald = '#10b981';
  const evCyan = '#22d3ee';
  const edge = shade(livery, 0.46);
  const wf = [-L * 0.62, L * 0.62];

  roadShadow(R, -L, L, W);
  roadWheels(R, wf, W, 1.45, 'far');

  // Sculpted aero body with pronounced sloped nose
  roadPrism(R, -L, L, W, 0.65, -L + 0.008, L - rake, W, H - 0.5, livery, { edge });
  roadPrism(R, -L + 0.008, L - rake, W, H - 0.5, -L + 0.016, L - rake - 0.01, W - 0.008, H, '#e2e8f0', { top: '#f8fafc', edge: '#64748b' });

  const at = (z) => L - rake * (z - 0.65) / (H - 0.5 - 0.65);

  // Dark aero lower skirt + glowing emerald/cyan EV accent strip
  roadSide(R, -L + 0.004, L, W + 0.0008, 0.65, 1.35, '#0f172a', null);
  roadSide(R, -L + 0.008, at(1.9), W + 0.001, 1.38, 1.85, evEmerald, null);
  roadSide(R, -L + 0.012, at(2.0), W + 0.0012, 1.72, 1.94, evCyan, null);

  // Huge frameless continuous dark glazing
  const wf0 = -L + 0.016;
  const wf1 = at(7.6) - 0.01;
  roadSide(R, wf0, wf1, W + 0.0009, 2.55, 7.65, GLASS_DARK, '#090e17', 0.3);
  glassSheen(R, -0.16, W + 0.0012, 2.7, 7.5, 0.028);
  glassSheen(R, 0.04, W + 0.0012, 2.7, 7.5, 0.024);

  // Flush BRT sliding doors
  for (const d of [-0.02, L - 0.052]) {
    roadSide(R, d - 0.015, d + 0.015, W + 0.0013, 0.85, 7.55, '#1e293b', '#090e17', 0.25);
    roadSide(R, d - 0.012, d + 0.012, W + 0.0015, 1.35, 7.25, GLASS, null);
    roadSide(R, d - 0.0008, d + 0.0008, W + 0.0017, 0.9, 7.45, evCyan, null);
  }

  // Sculpted rooftop battery fairing with emerald/cyan EV stripe
  roadPrism(R, -L + 0.022, L - 0.068, W * 0.78, H, -L + 0.044, L - 0.095, W * 0.66, H + 1.2, '#e2e8f0', { top: '#f8fafc', edge: '#64748b' });
  roadSide(R, -L + 0.036, L - 0.084, W * 0.74 + 0.0008, H + 0.28, H + 0.68, evEmerald, null);
  roadSide(R, -L + 0.042, L - 0.09, W * 0.74 + 0.001, H + 0.66, H + 0.84, evCyan, null);

  // Aerodynamic front fascia with wraparound glass, cyan DRL bar & LED route matrix
  if (R.frontVis) {
    roadFace(R, [
      [at(2.0) + 0.0008, -W * 0.9, 2.0], [at(2.0) + 0.0008, W * 0.9, 2.0],
      [at(7.3) + 0.0008, W * 0.88, 7.3], [at(7.3) + 0.0008, -W * 0.88, 7.3],
    ], GLASS_DARK, '#090e17', 0.35);
    ledSign(R, at, W * 0.7, 7.35, 8.0, evCyan);
    // Glowing full-width cyan/LED DRL lightbar
    roadFace(R, [
      [at(1.65) + 0.0011, -W * 0.88, 1.65], [at(1.65) + 0.0011, W * 0.88, 1.65],
      [at(2.05) + 0.0011, W * 0.88, 2.05], [at(2.05) + 0.0011, -W * 0.88, 2.05],
    ], evCyan, '#0891b2', 0.25);
  } else if (R.rearVis) {
    roadEnd(R, -L - 0.0008, -W * 0.82, W * 0.82, 3.2, 7.2, GLASS_DARK, '#090e17', 0.3);
    roadEnd(R, -L - 0.001, -W * 0.86, W * 0.86, 1.85, 2.25, TAIL, '#7f1d1d', 0.25);
  }

  // Wheels with sleek aerodynamic wheel covers
  roadWheels(R, wf, W, 1.45, 'near', { archCol: '#0f172a', aero: true, hubCol: '#e2e8f0', hubEdge: evEmerald });
  // Subtle aero upper wheel-arch fairing over each near wheel
  for (const f of wf) {
    roadSide(R, f - 0.032, f + 0.032, W + 0.0022, 1.65, 2.35, shade(livery, 0.92), edge, 0.25);
  }
  roadLamps(R, -L, L, W, 1.5, 2.05, { in: 0.56, out: 0.88, head: evCyan });
}

/**
 * 9. `tram_heritage` — 1930s PCC / Tatra heritage streetcar.
 * Rounded cream-and-livery body, curved bow windows, clerestory monitor roof,
 * trailing trolley pole / bow collector, iconic central headlight.
 */
function buildTramHeritage(R, livery) {
  const L = 0.27;
  const W = 0.075;
  const H = 8.5;
  const cream = '#f6eedb';
  const gold = '#eab308';
  const roofCol = '#6b655e';
  const edge = shade(livery, 0.48);

  roadShadow(R, -L, L, W);

  // Steel rail bogies beneath skirt (depth-ordered)
  roadOrder(R, [-L * 0.56, L * 0.56].map((bf) => [
    bf,
    () => roadBox(R, bf - 0.042, bf + 0.042, W * 0.82, 0.15, 1.35, '#22272e', { edge: '#0b0e12' }),
  ]));

  // Rounded cream-and-livery streetcar body (slightly tapered bow ends)
  roadPrism(R, -L, L, W, 1.15, -L + 0.008, L - 0.008, W, 4.15, livery, { edge });
  roadPrism(R, -L + 0.008, L - 0.008, W, 4.15, -L + 0.012, L - 0.012, W - 0.003, H - 0.75, cream, { edge: shade(cream, 0.6) });
  // Rounded roof cap + raised clerestory monitor
  roadPrism(R, -L + 0.012, L - 0.012, W - 0.003, H - 0.75, -L + 0.024, L - 0.024, W - 0.013, H, roofCol, { top: '#857e76', edge: '#3f3a36' });
  roadPrism(R, -L + 0.048, L - 0.048, W * 0.54, H, -L + 0.056, L - 0.056, W * 0.46, H + 1.15, '#78716c', { top: '#a8a29e', edge: '#44403c' });
  // Clerestory side transom lights
  roadSide(R, -L + 0.06, L - 0.06, W * 0.52 + 0.0008, H + 0.25, H + 0.82, '#fef3c7', '#44403c', 0.25);

  // Dark rail bumper skirt + gold pinstripe beltline
  roadSide(R, -L + 0.004, L - 0.004, W + 0.0008, 1.15, 1.7, '#27272a', null);
  roadSide(R, -L + 0.007, L - 0.007, W + 0.001, 3.85, 4.2, gold, null);

  // Curved bow side windows + classic PCC standee transom windows above
  windowRow(R, -L + 0.036, L - 0.046, W + 0.0009, 4.45, 6.75, 5, shade(cream, 0.52));
  windowRow(R, -L + 0.036, L - 0.046, W + 0.0009, 6.95, 7.55, 5, shade(cream, 0.55), GLASS_TOP);

  // Heritage bi-fold boarding doors near front and center
  for (const d of [-0.015, L - 0.036]) {
    roadSide(R, d - 0.012, d + 0.012, W + 0.0012, 1.45, 7.35, shade(livery, 0.8), edge, 0.3);
    roadSide(R, d - 0.009, d + 0.009, W + 0.0015, 4.5, 6.95, GLASS, null);
  }

  // Curved bow front/rear glazing & iconic single central round headlight
  if (R.frontVis) {
    roadEnd(R, L - 0.009, -W * 0.8, W * 0.8, 4.4, 7.25, GLASS, shade(cream, 0.55), 0.3);
    // Bow window mullions (3-pane wrap)
    roadEnd(R, L - 0.0085, -W * 0.3, -W * 0.26, 4.4, 7.25, cream, null);
    roadEnd(R, L - 0.0085, W * 0.26, W * 0.3, 4.4, 7.25, cream, null);
    // Iconic central round brass headlight
    roadEnd(R, L + 0.0008, -W * 0.26, W * 0.26, 2.0, 3.35, '#b45309', '#78350f', 0.3);
    roadEnd(R, L + 0.0011, -W * 0.19, W * 0.19, 2.18, 3.17, '#fef08a', '#d97706', 0.25);
    // Vintage cowcatcher / fender bar
    roadEnd(R, L + 0.0009, -W * 0.88, W * 0.88, 1.0, 1.6, '#3f3f46', '#18181b', 0.3);
  } else if (R.rearVis) {
    roadEnd(R, -L + 0.009, -W * 0.78, W * 0.78, 4.4, 7.15, GLASS, shade(cream, 0.55), 0.3);
    roadEnd(R, -L - 0.0008, -W * 0.72, -W * 0.44, 2.1, 2.8, TAIL, '#7f1d1d', 0.25);
    roadEnd(R, -L - 0.0008, W * 0.44, W * 0.72, 2.1, 2.8, TAIL, '#7f1d1d', 0.25);
  }
  // Subtle corner side markers
  roadSide(R, L - 0.016, L - 0.005, W + 0.0011, 2.2, 2.9, '#fef08a', null);
  roadSide(R, -L + 0.005, -L + 0.016, W + 0.0011, 2.2, 2.9, TAIL, null);

  // Rooftop trolley pole & bow collector trailing back to overhead wire
  const zb = H + 1.15;
  roadBox(R, -0.018, 0.022, W * 0.36, zb, zb + 0.55, '#4b5563', { edge: '#1f2937' });
  roadBar(R, [0.002, 0, zb + 0.55], [-L * 0.88, 0, zb + 5.6], 0.45, '#374151');
  // Bow collector shoe at the tip
  roadBox(R, -L * 0.94, -L * 0.84, W * 0.52, zb + 5.45, zb + 5.95, '#111827', { top: '#4b5563' });
}

/**
 * 10. `tram_modern_lrv` — Alstom Citadis / Siemens Combino modern low-floor LRV.
 * Multi-section low-floor articulated body, aerodynamic sloped cab, huge frameless dark
 * windows, rooftop inverter modules & single-arm Z-pantograph.
 */
function buildTramModernLrv(R, livery) {
  const L = 0.365;
  const W = 0.076;
  const H = 8.7;
  const j = 0.022;
  const rakeF = 0.04;
  const rakeR = 0.026;
  const edge = shade(livery, 0.46);

  roadShadow(R, -L, L, W);

  // Recessed rail bogies hidden beneath low-floor skirt (depth-ordered)
  roadOrder(R, [-L * 0.58, L * 0.58].map((bf) => [
    bf,
    () => roadBox(R, bf - 0.042, bf + 0.042, W * 0.78, 0.12, 1.0, '#181c22', { edge: '#090b0f' }),
  ]));

  const drawModule = (f0, f1, isFront, isRear) => {
    const rf = isFront ? rakeF : 0;
    const rb = isRear ? rakeR : 0;
    // Sleek low-floor module body
    roadPrism(R, f0, f1, W, 0.65, f0 + rb, f1 - rf, W, H - 0.5, livery, { edge });
    roadPrism(R, f0 + rb, f1 - rf, W, H - 0.5, f0 + rb + 0.008, f1 - rf - 0.008, W - 0.007, H, '#cbd5e1', { top: '#e2e8f0', edge: '#475569' });

    const atF = (z) => f1 - rf * (z - 0.65) / (H - 0.5 - 0.65);
    const atR = (z) => f0 + rb * (z - 0.65) / (H - 0.5 - 0.65);

    // Dark low skirt + sleek silver waist accent
    roadSide(R, f0 + rb * 0.15, f1 - rf * 0.15, W + 0.0008, 0.65, 1.4, '#0f172a', null);
    roadSide(R, atR(1.9), atF(1.9), W + 0.0009, 1.5, 1.95, '#e2e8f0', null);

    // Huge frameless dark tinted window band
    const wf0 = atR(7.6) + (isRear ? 0.014 : 0.005);
    const wf1 = atF(7.6) - (isFront ? 0.014 : 0.005);
    roadSide(R, wf0, wf1, W + 0.0009, 2.35, 7.65, GLASS_DARK, '#090e17', 0.3);
    // Wide modern flush sliding doors
    const mid = (wf0 + wf1) / 2;
    roadSide(R, mid - 0.022, mid + 0.022, W + 0.0012, 0.85, 7.55, '#1e293b', '#090e17', 0.25);
    roadSide(R, mid - 0.018, mid + 0.018, W + 0.0014, 1.4, 7.25, GLASS, null);
    roadSide(R, mid - 0.0009, mid + 0.0009, W + 0.0016, 0.9, 7.45, '#090e17', null);
    glassSheen(R, wf0 + 0.018, W + 0.0013, 2.5, 7.5, 0.022);

    // Aerodynamic sloped cab windshield, LED destination sign & DRLs
    if (isFront && R.frontVis) {
      roadFace(R, [
        [atF(2.1) + 0.0008, -W * 0.88, 2.1], [atF(2.1) + 0.0008, W * 0.88, 2.1],
        [atF(7.2) + 0.0008, W * 0.86, 7.2], [atF(7.2) + 0.0008, -W * 0.86, 7.2],
      ], GLASS_DARK, '#090e17', 0.35);
      ledSign(R, atF, W * 0.68, 7.25, 7.95, AMBER);
      // Sleek white/cyan LED headlamps
      roadFace(R, [
        [atF(1.35) + 0.001, -W * 0.86, 1.35], [atF(1.35) + 0.001, -W * 0.44, 1.35],
        [atF(1.85) + 0.001, -W * 0.44, 1.85], [atF(1.85) + 0.001, -W * 0.86, 1.85],
      ], HEAD_LED, '#0284c7', 0.25);
      roadFace(R, [
        [atF(1.35) + 0.001, W * 0.44, 1.35], [atF(1.35) + 0.001, W * 0.86, 1.35],
        [atF(1.85) + 0.001, W * 0.86, 1.85], [atF(1.85) + 0.001, W * 0.44, 1.85],
      ], HEAD_LED, '#0284c7', 0.25);
    }
    if (isRear && R.rearVis) {
      roadFace(R, [
        [atR(2.3) - 0.0008, -W * 0.84, 2.3], [atR(2.3) - 0.0008, W * 0.84, 2.3],
        [atR(7.2) - 0.0008, W * 0.82, 7.2], [atR(7.2) - 0.0008, -W * 0.82, 7.2],
      ], GLASS_DARK, '#090e17', 0.35);
      roadEnd(R, f0 - 0.0009, -W * 0.84, -W * 0.46, 1.4, 2.0, TAIL, '#7f1d1d', 0.25);
      roadEnd(R, f0 - 0.0009, W * 0.46, W * 0.84, 1.4, 2.0, TAIL, '#7f1d1d', 0.25);
    }

    // Rooftop inverter & HVAC equipment shrouds
    const rm = (f0 + f1) / 2;
    roadPrism(R, rm - 0.095, rm + 0.095, W * 0.72, H, rm - 0.082, rm + 0.082, W * 0.62, H + 0.95, '#cbd5e1', { top: '#e2e8f0', edge: '#475569' });
    roadSide(R, rm - 0.075, rm + 0.075, W * 0.68 + 0.0008, H + 0.22, H + 0.65, '#475569', null);
  };

  roadOrder(R, [
    [(-L - j) / 2, () => drawModule(-L, -j, false, true)],
    [0, () => roadBellows(R, -j - 0.003, j + 0.003, W * 0.96, 1.0, H - 0.4, 4)],
    [(j + L) / 2, () => drawModule(j, L, true, false)],
  ]);

  // Modern single-arm Z-pantograph mounted on the lead module roof
  const pf = 0.16;
  const zb = H + 0.95;
  roadBox(R, pf - 0.032, pf + 0.032, W * 0.46, zb, zb + 0.45, '#475569', { edge: '#1e293b' });
  for (const b of [-W * 0.26, W * 0.26]) {
    // Lower arm angled backward, upper arm angled forward (classic single-arm Z)
    roadBar(R, [pf + 0.018, b, zb + 0.45], [pf - 0.048, b, zb + 2.85], 0.38, '#1e293b');
    roadBar(R, [pf - 0.048, b, zb + 2.85], [pf + 0.008, b, zb + 5.05], 0.38, '#334155');
  }
  // Carbon collector bow head
  roadBox(R, pf - 0.006, pf + 0.014, W * 0.64, zb + 4.95, zb + 5.45, '#0f172a', { top: '#64748b' });

  // Side corner markers
  roadSide(R, L - 0.016, L - 0.003, W + 0.0012, 1.4, 1.95, HEAD_LED, null);
  roadSide(R, -L + 0.003, -L + 0.016, W + 0.0012, 1.4, 1.95, TAIL, null);
}

/** Builder lookup table indexed by BUS_ERA_IDS. */
const BUILDERS = {
  bus_vintage_nose: buildVintageNose,
  bus_routemaster: buildRoutemaster,
  bus_ikarus: buildIkarus,
  bus_coach_classic: buildCoachClassic,
  bus_lowfloor: buildLowFloor,
  bus_articulated: buildArticulated,
  bus_double_modern: buildDoubleModern,
  bus_electric_brt: buildElectricBrt,
  tram_heritage: buildTramHeritage,
  tram_modern_lrv: buildTramModernLrv,
};

// ---------------------------------------------------------------------------------------------
// Scene builder, standalone SVG serialiser, Path2D rasteriser & sprite cache
// ---------------------------------------------------------------------------------------------

/**
 * Build a pure-code isometric SVG scene for one bus/tram generation at any heading angle
 * (quantized to 16 heading bins = 22.5-degree steps). Backward-compatible with 3 args.
 * Returns null for unknown eraId.
 * @param {string} eraId one of BUS_ERA_IDS
 * @param {number} [dir=2] travel direction bit (1=N, 2=E, 4=S, 8=W)
 * @param {string} [livery='#2563eb'] hex livery colour
 * @param {number|null} [angleRad=null] optional tile-space heading angle in radians
 * @returns {{eraId:string, kind:'bus'|'tram', dir:number, headingBin:number, angle:number, livery:string, w:number, h:number, ax:number, ay:number, items:object[]}|null}
 */
export function busEraScene(eraId, dir = 2, livery = DEFAULT_LIVERY, angleRad = null) {
  const build = BUILDERS[eraId];
  const meta = BUS_ERA_META[eraId];
  if (!build || !meta) return null;
  const dd = normDir(dir);
  const liv = normLivery(livery);
  const rawAngle = resolveHeadingAngle(dd, angleRad);
  const headingBin = angleToBin(rawAngle, HEADING_STEPS);
  const angle = binToAngle(headingBin, HEADING_STEPS);
  const items = [];
  const R = roadCtx(items, angle);
  build(R, liv);
  return {
    eraId,
    kind: meta.kind,
    dir: dd,
    headingBin,
    angle,
    livery: liv,
    w: VEH_SIZE,
    h: VEH_SIZE,
    ax: VEH_AX,
    ay: VEH_AY,
    items,
  };
}

/**
 * Serialise a scene into a standalone `<svg xmlns="http://www.w3.org/2000/svg" viewBox="...">...</svg>` string.
 * @param {{w:number,h:number,ax:number,ay:number,items:object[]}|null} scene
 * @returns {string}
 */
export function busEraSceneSvg(scene) {
  if (!scene || !Array.isArray(scene.items)) return '';
  let body = '';
  for (const it of scene.items) {
    const stroke = it.stroke
      ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round"`
      : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/** Whether synchronous Path2D + canvas rasterisation is available (browser). */
export function busEraSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/**
 * Draw a bus/tram era scene onto a 2D sprite context (origin = tile centre).
 * Returns false when Path2D is unavailable or scene is invalid.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{items:object[]}|null} scene
 * @returns {boolean}
 */
export function drawBusEraScene(ctx, scene) {
  if (!busEraSvgReady() || !scene || !Array.isArray(scene.items)) return false;
  const paths = new Map();
  ctx.save();
  ctx.lineJoin = 'round';
  for (const it of scene.items) {
    let p = paths.get(it.d);
    if (!p) { p = new Path2D(it.d); paths.set(it.d, p); }
    if (it.fill) { ctx.fillStyle = it.fill; ctx.fill(p); }
    if (it.stroke) { ctx.strokeStyle = it.stroke; ctx.lineWidth = it.w || 1; ctx.stroke(p); }
  }
  ctx.restore();
  return true;
}

/** Source resolution follows camera zoom (2x normally, 4x past 2.2 device px per world px). */
function spriteScale() {
  return spritePixelScale() > 2.2 ? 4 : 2;
}

/** Sprite cache keyed by eraId, quantized heading bin (0..15), livery, and scale. */
const eraSprites = new Map();

/**
 * Cached vector sprite for a bus/tram era asset at any heading angle (16 quantized bins),
 * or null when Path2D is unavailable or eraId is unknown. Backward-compatible with 3 args.
 * @param {string} eraId one of BUS_ERA_IDS
 * @param {number} [dir=2] travel direction bit (1=N, 2=E, 4=S, 8=W)
 * @param {string} [livery='#2563eb'] hex livery colour
 * @param {number|null} [angleRad=null] optional tile-space heading angle in radians
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorBusEraSprite(eraId, dir = 2, livery = DEFAULT_LIVERY, angleRad = null) {
  if (!busEraSvgReady() || !BUILDERS[eraId]) return null;
  const dd = normDir(dir);
  const liv = normLivery(livery);
  const rawAngle = resolveHeadingAngle(dd, angleRad);
  const bin = angleToBin(rawAngle, HEADING_STEPS);
  const scale = spriteScale();
  const key = `${eraId}:b${bin}:${liv}:${scale}`;
  let sp = eraSprites.get(key);
  if (!sp) {
    const scene = busEraScene(eraId, dd, liv, binToAngle(bin, HEADING_STEPS));
    if (!scene) return null;
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawBusEraScene(ctx, scene), scale);
    eraSprites.set(key, sp);
  }
  return sp;
}

/** Clear the bus/tram era sprite cache (tests / palette changes). */
export function clearBusEraSprites() {
  eraSprites.clear();
}

/**
 * SVG-authored multi-generation isometric train art (render-only).
 *
 * Pure-code isometric SVG scenes for 11 real-life-inspired locomotive generations from 1920s Steam
 * to 2030s Maglev, matching `js/renderer/svg/vehicleSvg.js`:
 *  - Smooth 16-angle (22.5-degree) 3D isometric rotation via `./isoAngle.js`, with full backward
 *    compatibility for cardinal direction bits (1=N, 2=E, 4=S, 8=W)
 *  - Exact 56x56 sprite box and anchor (`ax = 28, ay = 36.96`)
 *  - Exact 3D back-face culling, directional normal shading, and back-to-front painter's ordering
 *  - Synchronous `new Path2D(d)` + `makeSprite` rasterisation (no raster images, no <img> decode)
 *
 * Generations (`TRAIN_ERA_IDS`):
 *  - Gen 1 (Steam, 1920s-1940s): steam_tank, steam_pacific, steam_streamliner
 *  - Gen 2 (Classic Diesel & Early Electric, 1950s-1970s): diesel_bulldog, diesel_hood, electric_crocodile
 *  - Gen 3 (Modern Electric & High-Speed Rail, 1980s-2000s): electric_taurus, hst_shinkansen, hst_tgv
 *  - Gen 4 (Monorail & Maglev, 2000s-2030s+): monorail_straddle, maglev_transrapid
 */
import { HALF_H } from '../../iso.js';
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
  verticalLight,
} from '../isoAngle.js';

/** Sprite box and anchor — identical to vehicleSvg.js rail sprites. */
const VEH_SIZE = 56;
const VEH_AX = 28;
const VEH_AY = 36.96;

/** Shared inks and material tones. */
const GLASS = '#1e2c3d';
const GLASS_TOP = '#5b82a8';
const BOGIE = '#262b33';
const DEFAULT_LIVERY = '#2563eb';

/** Ordered list of all 11 historical locomotive generation IDs. */
export const TRAIN_ERA_IDS = Object.freeze([
  'steam_tank',
  'steam_pacific',
  'steam_streamliner',
  'diesel_bulldog',
  'diesel_hood',
  'electric_crocodile',
  'electric_taurus',
  'hst_shinkansen',
  'hst_tgv',
  'monorail_straddle',
  'maglev_transrapid',
]);

/** Historical metadata for each locomotive generation. */
export const TRAIN_ERA_META = Object.freeze({
  steam_tank: Object.freeze({
    era: 'Gen 1 — Steam Era',
    year: 1922,
    name: '0-6-0T Tank Locomotive',
    track: 'rail',
  }),
  steam_pacific: Object.freeze({
    era: 'Gen 1 — Steam Era',
    year: 1934,
    name: '4-6-2 Express Pacific',
    track: 'rail',
  }),
  steam_streamliner: Object.freeze({
    era: 'Gen 1 — Steam Era',
    year: 1938,
    name: 'Art Deco Streamliner',
    track: 'rail',
  }),
  diesel_bulldog: Object.freeze({
    era: 'Gen 2 — Classic Diesel & Electric',
    year: 1952,
    name: 'EMD F7 Bulldog-Nose Diesel',
    track: 'rail',
  }),
  diesel_hood: Object.freeze({
    era: 'Gen 2 — Classic Diesel & Electric',
    year: 1966,
    name: 'Heavy Freight Hood-Unit Diesel',
    track: 'rail',
  }),
  electric_crocodile: Object.freeze({
    era: 'Gen 2 — Classic Diesel & Electric',
    year: 1950,
    name: 'Articulated Crocodile Electric',
    track: 'elrail',
  }),
  electric_taurus: Object.freeze({
    era: 'Gen 3 — Modern Electric & High-Speed',
    year: 1999,
    name: 'Siemens Taurus Dual-Cab Electric',
    track: 'elrail',
  }),
  hst_shinkansen: Object.freeze({
    era: 'Gen 3 — Modern Electric & High-Speed',
    year: 1985,
    name: 'Shinkansen Bullet Train',
    track: 'elrail',
  }),
  hst_tgv: Object.freeze({
    era: 'Gen 3 — Modern Electric & High-Speed',
    year: 1996,
    name: 'TGV High-Speed Power Car',
    track: 'elrail',
  }),
  monorail_straddle: Object.freeze({
    era: 'Gen 4 — Monorail & Maglev',
    year: 2008,
    name: 'Straddle-Beam Monorail',
    track: 'monorail',
  }),
  maglev_transrapid: Object.freeze({
    era: 'Gen 4 — Monorail & Maglev',
    year: 2027,
    name: 'Transrapid L0 Maglev',
    track: 'maglev',
  }),
});

/** SVG coordinate rounding (0.1 px precision). */
const f1 = (n) => Math.round(n * 10) / 10;

/** View direction Z-scale matching vehicleSvg.js (camera ray in (u,v,z) is (1, 1, 2*HALF_H)). */
const RAIL_VIEW_Z = 2 * HALF_H;

/** Normalise direction bit to one of {1, 2, 4, 8}. */
function normDir(dir) {
  return dir === 1 || dir === 2 || dir === 4 || dir === 8 ? dir : 2;
}

/** Validate a #rrggbb livery colour, falling back to DEFAULT_LIVERY. */
function normLivery(livery) {
  return typeof livery === 'string' && /^#[0-9a-fA-F]{6}$/.test(livery) ? livery : DEFAULT_LIVERY;
}

/** Convert local vehicle point (a=forward, b=starboard, z=up px) to tile-space [u, v, z]. */
function rotUV(ang, a, b, z) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return [a * c - b * s, a * s + b * c, z];
}

/** Camera depth (u + v) of a local vehicle point (a, b); larger = nearer to camera. */
function camDepth(ang, a, b = 0) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return a * (c + s) + b * (c - s);
}

/** Sign (+1 starboard, -1 port) of the camera-facing side, or 0 if edge-on (SE/NW). */
function nearSideSign(ang) {
  const diff = Math.cos(ang) - Math.sin(ang);
  if (diff > 1e-6) return 1;
  if (diff < -1e-6) return -1;
  return 0;
}

/** Oriented 3D box at arbitrary heading `ang` with back-face culling and normal shading. */
function rbox(items, ang, a0, a1, b0, b1, z0, z1, color, top, edge) {
  const loA = Math.min(a0, a1);
  const hiA = Math.max(a0, a1);
  const loB = Math.min(b0, b1);
  const hiB = Math.max(b0, b1);
  rotBox(items, ang, loA, hiA, loB, hiB, z0, z1, color, top || shade(color, 1.12), edge || shade(color, 0.5), 0.5);
}

/** Soft two-pass rotated elliptical ground shadow at z = 0. */
function softShadow(items, ang, len, w, extra = 0) {
  rotShadow(items, ang, len * 1.04 + extra * 0.01, w * 1.18 + extra * 0.01, 'rgba(12,18,28,0.14)');
  rotShadow(items, ang, len * 0.82, w * 0.86, 'rgba(12,18,28,0.18)');
}

/** Flat panel on the camera-facing long side(s) (±halfW), lit to match rotBox. */
function sidePanel(items, ang, a0, a1, halfW, z0, z1, color, stroke) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const loA = Math.min(a0, a1);
  const hiA = Math.max(a0, a1);
  const st = stroke === undefined ? shade(color, 0.5) : stroke;
  if (c - s > 1e-6) {
    rotSidePatch(items, ang, loA, hiA, halfW + 0.002, z0, z1, shade(color, verticalLight(-s, c)), st);
  } else if (s - c > 1e-6) {
    rotSidePatch(items, ang, loA, hiA, halfW + 0.002, z0, z1, shade(color, verticalLight(s, -c)), st);
  }
}

/** Window with a light reflection strip along its top on the camera-facing side. */
function railWin(items, ang, a0, a1, halfW, z0, z1) {
  const loA = Math.min(a0, a1);
  const hiA = Math.max(a0, a1);
  sidePanel(items, ang, loA, hiA, halfW, z0, z1, GLASS);
  sidePanel(
    items,
    ang,
    loA + (hiA - loA) * 0.1,
    hiA,
    halfW + 0.001,
    z1 - Math.min(0.65, (z1 - z0) * 0.28),
    z1 - 0.12,
    GLASS_TOP,
    null
  );
}

/** Flat rectangular panel on the front (+a) or rear (-a) end plane, only when camera-facing. */
function endPanel(items, ang, isFront, endA, b0, b1, z0, z1, color, stroke, shaded = true) {
  const sgn = isFront ? 1 : -1;
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  if (sgn * (c + s) <= 1e-6) return;
  const fill = shaded ? shade(color, verticalLight(sgn * c, sgn * s)) : color;
  const st = stroke === undefined ? shade(color, 0.5) : stroke;
  rotEndPatch(items, ang, isFront, endA + sgn * 0.002, b0, b1, z0, z1, fill, st);
}

/** Flat polygon in the camera-facing side plane b = ±halfW, points [a, z]. */
function sideShape(items, ang, halfW, pts2, fill, stroke, w = 0.28) {
  const sgn = nearSideSign(ang);
  if (sgn === 0) return;
  const b = sgn * halfW;
  const pts3 = pts2.map(([a, z]) => [a, b, z]);
  rotPoly(items, ang, pts3, fill, stroke === undefined ? shade(fill, 0.6) : stroke, w);
}

/** Flat polygon in the front (+a) or rear (-a) end plane a = endA, points [b, z], only when visible. */
function endShape(items, ang, isFront, endA, pts2, fill, stroke, w = 0.28) {
  const sgn = isFront ? 1 : -1;
  if (sgn * (Math.cos(ang) + Math.sin(ang)) <= 1e-6) return;
  const a = endA + sgn * 0.003;
  const pts3 = pts2.map(([b, z]) => [a, b, z]);
  rotPoly(items, ang, pts3, fill, stroke === undefined ? shade(fill, 0.6) : stroke, w);
}

/**
 * Sloped 3D quad (windshield, canopy, numberboard) with exact 3D orthographic back-face culling.
 * `pts3d` are in local [a, b, z] coordinates; `outDir` is +1 for front-sloping, -1 for rear-sloping.
 */
function slopedPatch(items, ang, outDir, pts3d, fill, stroke = '#0e1722', w = 0.3) {
  const uv = pts3d.map(([a, b, z]) => rotUV(ang, a, b, z));
  let nx = 0, ny = 0, nz = 0;
  const n = uv.length;
  for (let i = 0; i < n; i++) {
    const p = uv[i];
    const q = uv[(i + 1) % n];
    nx += (p[1] - q[1]) * (p[2] + q[2]);
    ny += (p[2] - q[2]) * (p[0] + q[0]);
    nz += (p[0] - q[0]) * (p[1] + q[1]);
  }
  // Ensure normal points outward along the vehicle end direction (+a or -a) & upward (+z)
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const dotForward = nx * (outDir * c) + ny * (outDir * s);
  if (dotForward < 0 || (Math.abs(dotForward) < 1e-9 && nz < 0)) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  if (nx + ny + nz * RAIL_VIEW_Z <= 1e-6) return;
  rotPoly(items, ang, pts3d, fill, stroke, w);
}

/**
 * Draw camera-facing faces of a convex 3D solid (in local [a, b, z] coordinates) rotated by `ang`
 * with exact tile-space Newell normal back-face culling and smooth directional shading.
 */
function railSolid(items, ang, facesLocal, cLocal, color, opt = {}) {
  const cUV = rotUV(ang, cLocal[0], cLocal[1], cLocal[2]);
  for (const fLocal of facesLocal) {
    const f = fLocal.map(([a, b, z]) => rotUV(ang, a, b, z));
    let nx = 0, ny = 0, nz = 0, mx = 0, my = 0, mz = 0;
    const n = f.length;
    for (let i = 0; i < n; i++) {
      const p = f[i];
      const q = f[(i + 1) % n];
      nx += (p[1] - q[1]) * (p[2] + q[2]);
      ny += (p[2] - q[2]) * (p[0] + q[0]);
      nz += (p[0] - q[0]) * (p[1] + q[1]);
      mx += p[0];
      my += p[1];
      mz += p[2];
    }
    if (nx * (mx / n - cUV[0]) + ny * (my / n - cUV[1]) + nz * (mz / n - cUV[2]) < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const cu = nx;
    const cv = ny;
    const cz = nz * RAIL_VIEW_Z;
    if (cu + cv + cz <= 1e-9) continue;
    const pu = Math.max(0, cu);
    const pv = Math.max(0, cv);
    const pz = Math.max(0, cz);
    const neg = Math.max(0, -cu) + Math.max(0, -cv) + Math.max(0, -cz);
    let k = (0.66 * pu + 0.82 * pv + (opt.top || 1.12) * pz) / (pu + pv + pz) - 0.45 * neg / (pu + pv + pz);
    k = Math.max(0.42, k);
    const fill = shade(color, k);
    if (opt.soft) rotPoly(items, ang, fLocal, fill, opt.edge || fill, opt.edge ? 0.28 : 0.22);
    else rotPoly(items, ang, fLocal, fill, opt.edge || shade(color, 0.5), opt.w || 0.45);
  }
}

/** Loft between two 2D cross-sections at t0 and t1 along local mapping `pt(t, x, y) -> [a, b, z]`. */
function railLoft(items, ang, pt, t0, sec0, t1, sec1, color, opt) {
  const n = sec0.length;
  const P0 = sec0.map(([x, y]) => pt(t0, x, y));
  const P1 = sec1.map(([x, y]) => pt(t1, x, y));
  const faces = opt && opt.noCaps ? [] : [P0, P1];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push([P0[i], P1[i], P1[j], P0[j]]);
  }
  const c = [0, 0, 0];
  for (const p of [...P0, ...P1]) {
    c[0] += p[0] / (2 * n);
    c[1] += p[1] / (2 * n);
    c[2] += p[2] / (2 * n);
  }
  railSolid(items, ang, faces, c, color, opt);
}

/** Constant-section prism between t0 and t1. */
function railPrism(items, ang, pt, t0, t1, sec, color, opt) {
  railLoft(items, ang, pt, t0, sec, t1, sec, color, opt);
}

/** Elliptic cross-section points [x, y]. */
function railEll(xc, yc, rx, ry, n = 10, ph = 0.5) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = ((i + ph) / n) * Math.PI * 2;
    out.push([xc + rx * Math.cos(t), yc + ry * Math.sin(t)]);
  }
  return out;
}

/** Arched roof section: flat base at z0 across ±w, rising to z0 + h. */
function railArch(w, z0, h, n = 6) {
  const out = [[-w, z0]];
  for (let i = 0; i <= n; i++) {
    const t = Math.PI - (i / n) * Math.PI;
    out.push([w * Math.cos(t), z0 + h * Math.pow(Math.sin(t), 0.6)]);
  }
  out.push([w, z0]);
  return out;
}

const ptAlong = (t, b, z) => [t, b, z];
const ptAcross = (t, a, z) => [a, t, z];
const ptUp = (t, a, b) => [a, b, t];

const RAIL_RING = { soft: true, noCaps: true };

/** Horizontal cylinder along vehicle forward axis. */
function railCyl(items, ang, a0, a1, bc, zc, rb, rz, color, n = 10, opt = { soft: true, edge: shade(color, 0.78) }) {
  railPrism(items, ang, ptAlong, a0, a1, railEll(bc, zc, rb, rz, n), color, opt);
}

/** Vertical cylindrical/tapered post (smokestack, dome, insulator, whistle). */
function railPost(items, ang, ac, bc, r, z0, z1, color, n = 8, r1) {
  railLoft(items, ang, ptUp, z0, railEll(ac, bc, r, r, n), z1, railEll(ac, bc, r1 ?? r, r1 ?? r, n), color, {
    soft: true,
    edge: shade(color, 0.7),
  });
}

/** Extruded rail wheel on camera-facing side(s) with painted centre, hub, and optional crank pin. */
function railWheel(items, ang, a, halfB, r, ra, centre = '#27303b', crank = false) {
  const sgn = nearSideSign(ang);
  if (sgn === 0) {
    // Purely head-on (SE) or tail-on (NW): draw symmetric wheel tires on both sides
    for (const bSign of [-1, 1]) {
      const b = bSign * halfB;
      railPrism(items, ang, ptAcross, b - 0.008, b + 0.008, railEll(a, r, ra, r, 10, 0), '#151a21', {
        soft: true,
        edge: '#0b0e12',
      });
    }
    return;
  }
  const bIn = sgn * (halfB - 0.01);
  const bOut = sgn * (halfB + 0.006);
  railPrism(items, ang, ptAcross, Math.min(bIn, bOut), Math.max(bIn, bOut), railEll(a, r, ra, r, 12, 0), '#151a21', {
    soft: true,
    edge: '#0b0e12',
  });
  const disc = (k) => railEll(a, r, ra * k, r * k, 12, 0);
  sideShape(items, ang, halfB + 0.0065, disc(0.78), centre, shade(centre, 0.55), 0.28);
  sideShape(items, ang, halfB + 0.007, disc(0.24), '#cbd5e1', '#475569', 0.22);
  if (crank) {
    sideShape(items, ang, halfB + 0.0075, railEll(a - ra * 0.44, r * 0.74, ra * 0.16, r * 0.16, 6, 0), '#e5e7eb', '#475569', 0.2);
  }
}

/** Thin bar (coupling rods, handrails) on the camera-facing side plane at ±halfB. */
function railSideBar(items, ang, halfB, a0, z0, a1, z1, t, color) {
  const dz = Math.abs(a1 - a0) < 0.001 ? 0 : t / 2;
  const da = Math.abs(a1 - a0) < 0.001 ? t * 0.012 : 0;
  sideShape(
    items,
    ang,
    halfB,
    [
      [a0 - da, z0 - dz],
      [a1 - da, z1 - dz],
      [a1 + da, z1 + dz],
      [a0 + da, z0 + dz],
    ],
    color,
    shade(color, 0.55),
    0.2
  );
}

/** Thin 3D bar (pantograph arms) at fixed across-axis offset `b`, always visible at all 16 angles. */
function railRoofBar(items, ang, b, a0, z0, a1, z1, t, color) {
  const dz = Math.abs(a1 - a0) < 0.001 ? 0 : t / 2;
  const da = Math.abs(a1 - a0) < 0.001 ? t * 0.012 : 0;
  const p0 = isoRotPt(a0, b, z0, ang);
  const p1 = isoRotPt(a1, b, z1, ang);
  const dx = Math.abs(p1[0] - p0[0]);
  const db = dx < 0.5 ? 0.004 : 0;
  rotPoly(
    items,
    ang,
    [
      [a0 - da, b - db, z0 - dz],
      [a1 - da, b - db, z1 - dz],
      [a1 + da, b + db, z1 + dz],
      [a0 + da, b + db, z0 + dz],
    ],
    color,
    shade(color, 0.55),
    0.28
  );
}

/**
 * Painter's-order helper: draws parts from far to near along the isometric camera ray.
 * Each entry is `[a, fn]` or `[a, b, fn]`.
 */
function railByDepth(ang, parts) {
  const sorted = parts.map((p) => (p.length === 3
    ? [camDepth(ang, p[0], p[1]), p[2]]
    : [camDepth(ang, p[0], 0), p[1]]));
  sorted.sort((x, y) => x[0] - y[0]);
  for (const [, fn] of sorted) fn();
}

/** Standard rail bogie chassis with twin bogies and underframe equipment. */
function railChassis(items, ang, L, W, axlesPerBogie = 2) {
  softShadow(items, ang, L + 0.015, W + 0.022);
  const bogies = [-L * 0.64, L * 0.64].map((a) => [a, () => {
    const bw = axlesPerBogie === 3 ? 0.062 : 0.046;
    rbox(items, ang, a - bw, a + bw, -W - 0.01, W + 0.01, 0.2, 1.7, '#111827', '#1f2937', '#05080d');
    const offsets = axlesPerBogie === 3 ? [-0.048, 0, 0.048] : [-0.036, 0.036];
    railByDepth(ang, offsets.map((dx) => [a + dx, () => {
      rbox(items, ang, a + dx - 0.011, a + dx + 0.011, -W - 0.013, W + 0.013, 0, 1.9, '#0a0d12', '#262d38', '#000000');
    }]));
  }]);
  railByDepth(ang, bogies);
  // Underframe & fuel/transformer tank
  rbox(items, ang, -L * 0.98, L * 0.98, -W * 0.92, W * 0.92, 1.0, 2.7, BOGIE, '#363d47', '#0d1117');
  rbox(items, ang, -L * 0.24, L * 0.24, -W * 0.78, W * 0.78, 0.6, 2.2, '#1f242c', '#2e3540', '#0a0d12');
}

/** Buffers on both ends of European/steam rail stock. */
function railBuffers(items, ang, e, W, z = 2.6) {
  const parts = [];
  for (const sg of [-1, 1]) {
    for (const b of [-W * 0.62, W * 0.62]) {
      const a0 = sg > 0 ? e : -e - 0.02;
      const a1 = sg > 0 ? e + 0.02 : -e;
      parts.push([sg * (e + 0.01), b, () => {
        railCyl(items, ang, a0, a1, b, z, 0.013, 0.65, '#1f2937', 6, { soft: true, edge: '#0b0e12' });
      }]);
    }
  }
  railByDepth(ang, parts);
}

/** Roof cooling fan disc on a horizontal roof plane. */
function railFan(items, ang, a, z, r) {
  const ring = railEll(a, 0, r, r, 10).map(([x, y]) => [x, y, z + 0.06]);
  rotPoly(items, ang, ring, '#2b3038', '#11151a', 0.28);
  const hub = railEll(a, 0, r * 0.58, r * 0.58, 8).map(([x, y]) => [x, y, z + 0.12]);
  rotPoly(items, ang, hub, '#4b5563', '#1f2937', 0.22);
}

/** Single-arm modern pantograph on roof at position a, knee pointing toward sg (+1/-1). */
function singleArmPantograph(items, ang, a, sg, z, raised = true) {
  railByDepth(ang, [-0.032, 0.032].map((b) => [a, b, () => {
    railPost(items, ang, a, b, 0.007, z, z + 0.85, '#f1f5f9', 5);
  }]));
  rbox(items, ang, a - 0.024, a + 0.024, -0.04, 0.04, z + 0.8, z + 1.15, '#374151', '#4b5563');
  const hTop = raised ? z + 5.6 : z + 2.4;
  const hMid = raised ? z + 3.4 : z + 1.8;
  const k = a + sg * (raised ? 0.042 : 0.052);
  const h = a - sg * 0.01;
  railByDepth(ang, [-0.026, 0.026].map((b) => [a, b, () => {
    railRoofBar(items, ang, b, a - sg * 0.018, z + 1.15, k, hMid, 0.4, '#1f2937');
    railRoofBar(items, ang, b, k, hMid, h, hTop, 0.36, '#dc2626');
  }]));
  rbox(items, ang, h - 0.008, h + 0.008, -0.065, 0.065, hTop - 0.15, hTop + 0.3, '#9ca3af', '#e5e7eb', '#1f2937');
}

/** Classic 4-bar diamond scissor pantograph (for early electric / Crocodile). */
function diamondPantograph(items, ang, a, z) {
  const ins = [];
  for (const da of [-0.028, 0.028]) {
    for (const b of [-0.034, 0.034]) {
      ins.push([a + da, b, () => railPost(items, ang, a + da, b, 0.007, z, z + 0.9, '#f8fafc', 5)]);
    }
  }
  railByDepth(ang, ins);
  rbox(items, ang, a - 0.036, a + 0.036, -0.044, 0.044, z + 0.85, z + 1.2, '#374151', '#4b5563');
  const zMid = z + 3.6;
  const zTop = z + 6.0;
  railByDepth(ang, [-0.028, 0.028].map((b) => [a, b, () => {
    railRoofBar(items, ang, b, a - 0.022, z + 1.2, a - 0.055, zMid, 0.38, '#1f2937');
    railRoofBar(items, ang, b, a + 0.022, z + 1.2, a + 0.055, zMid, 0.38, '#1f2937');
    railRoofBar(items, ang, b, a - 0.055, zMid, a, zTop, 0.36, '#1f2937');
    railRoofBar(items, ang, b, a + 0.055, zMid, a, zTop, 0.36, '#1f2937');
  }]));
  rbox(items, ang, a - 0.009, a + 0.009, -0.068, 0.068, zTop - 0.15, zTop + 0.32, '#9ca3af', '#e5e7eb', '#1f2937');
}

// =============================================================================================
// GEN 1 — STEAM ERA (1920s–1940s)
// =============================================================================================

/**
 * 1. steam_tank: Compact 0-6-0T / 2-6-2T tank locomotive.
 * Black cylindrical boiler, livery side water tanks with gold lining, brass steam dome,
 * tall flared smokestack, red buffer beam, 3 driving wheels with coupling & piston rods.
 */
function buildSteamTank(items, ang, livery) {
  const L = 0.27;
  const W = 0.078;
  const A = (f) => f * L;
  const gold = '#e5bd52';

  softShadow(items, ang, L + 0.015, W + 0.022);
  railBuffers(items, ang, L * 0.96, W, 2.5);
  rbox(items, ang, -L * 0.95, L * 0.95, -W * 0.62, W * 0.62, 0.8, 3.0, '#1a1f26', '#2a313b', '#07090c');

  // Three driving wheels
  const R = 2.35;
  const RA = 0.062;
  railByDepth(ang, [0.52, 0.02, -0.48].map((f) => [A(f), () => {
    railWheel(items, ang, A(f), W * 0.9, R, RA, shade(livery, 0.72), true);
  }]));
  // Running board
  rbox(items, ang, -L * 0.97, L * 0.97, -W, W, 3.0, 3.7, '#20252d', '#3a424d', '#07090c');

  const zc = 7.0;
  const rz = 3.1;
  railByDepth(ang, [
    [A(-0.65), () => {
      const c0 = A(-0.97), c1 = A(-0.32);
      rbox(items, ang, c0, c1, -W, W, 3.7, 11.2, livery, shade(livery, 1.15));
      sidePanel(items, ang, c0 + 0.008, c1 - 0.008, W, 4.3, 4.75, gold, null);
      railWin(items, ang, A(-0.78), A(-0.5), W, 7.6, 10.1);
      endPanel(items, ang, true, c1, -W * 0.78, -W * 0.18, 8.2, 10.2, GLASS);
      endPanel(items, ang, true, c1, W * 0.18, W * 0.78, 8.2, 10.2, GLASS);
      railPrism(items, ang, ptAlong, c0 - 0.008, c1 + 0.008, railArch(W * 1.08, 11.2, 1.3, 5), '#2b2f36');
      endShape(items, ang, false, c0, railEll(0, 8.8, 0.016, 0.6, 6), '#ef4444', '#7f1d1d');
    }],
    [A(0.18), () => {
      const t0 = A(-0.32), t1 = A(0.58);
      // Depth-sort port tank, central boiler, and starboard tank so near tank never clips behind boiler
      railByDepth(ang, [
        [A(0.13), -W * 0.74, () => {
          rbox(items, ang, t0, t1, -W, -W * 0.48, 3.7, 8.0, livery, shade(livery, 1.12));
        }],
        [A(0.18), 0, () => {
          // Black cylindrical boiler with brass boiler bands
          railCyl(items, ang, A(-0.34), A(0.72), 0, zc, W * 0.68, rz, '#22272f', 10, { soft: true, edge: '#0d1015' });
          for (const f of [-0.04, 0.38]) {
            const a = A(f);
            railCyl(items, ang, a - 0.005, a + 0.005, 0, zc, W * 0.71, rz * 1.04, gold, 10, RAIL_RING);
          }
          // Brass steam dome
          railPost(items, ang, A(0.14), 0, 0.032, zc + rz - 0.35, zc + rz + 2.2, '#d4a438', 8, 0.023);
        }],
        [A(0.13), W * 0.74, () => {
          rbox(items, ang, t0, t1, W * 0.48, W, 3.7, 8.0, livery, shade(livery, 1.12));
        }],
      ]);
      // Side water tank lining on camera-facing tank
      sidePanel(items, ang, t0 + 0.01, t1 - 0.01, W, 4.3, 7.3, shade(livery, 0.92));
      sidePanel(items, ang, t0 + 0.01, t1 - 0.01, W + 0.001, 7.05, 7.32, gold, null);
      sidePanel(items, ang, t0 + 0.01, t1 - 0.01, W + 0.001, 4.35, 4.62, gold, null);
    }],
    [A(0.85), () => {
      const m0 = A(0.72), m1 = A(0.96);
      railCyl(items, ang, m0, m1, 0, zc, W * 0.73, rz * 1.05, '#1b1f26', 10, { soft: true, edge: '#090b0e' });
      endShape(items, ang, true, m1, railEll(0, zc, W * 0.52, rz * 0.78, 10), '#2c323b', '#090b0e');
      endShape(items, ang, true, m1 + 0.001, railEll(0, zc, W * 0.09, rz * 0.14, 6), '#cbd5e1', '#475569');
      // Tall flared smokestack
      railPost(items, ang, A(0.84), 0, 0.022, zc + rz - 0.4, zc + rz + 4.4, '#181c22', 8, 0.025);
      railPost(items, ang, A(0.84), 0, 0.032, zc + rz + 3.8, zc + rz + 4.7, '#2d333d', 8);
      // Red front buffer beam & headlamp
      rbox(items, ang, A(0.92), A(0.99), -W * 1.02, W * 1.02, 1.5, 3.4, '#dc2626', '#ef4444', '#7f1d1d');
      endShape(items, ang, true, A(0.97), railEll(0, 4.5, 0.018, 0.7, 6), '#fef9c3', '#a16207');
    }],
  ]);

  // Steam cylinder & steel rods on camera-facing side
  const sideSgn = nearSideSign(ang);
  if (sideSgn !== 0) {
    railCyl(items, ang, A(0.68), A(0.92), sideSgn * W * 0.92, 2.9, 0.021, 1.35, '#2a2f36', 8);
    railSideBar(items, ang, W * 0.9 + 0.012, A(0.52), R * 0.74, A(-0.48), R * 0.74, 0.55, '#d4d9e0');
    railSideBar(items, ang, W * 0.9 + 0.012, A(0.76), 2.9, A(0.52), R * 0.74, 0.45, '#aab2bd');
  }
}

/**
 * 2. steam_pacific: Express 4-6-2 Pacific locomotive.
 * Long boiler, Witte smoke deflectors, angled cowcatcher (pilot), brass dome & whistle,
 * enclosed cab, large crimson driving wheels with rods.
 */
function buildSteamPacific(items, ang, livery) {
  const L = 0.305;
  const W = 0.08;
  const A = (f) => f * L;
  const gold = '#eab308';
  const zc = 7.7;
  const rz = 3.1;

  softShadow(items, ang, L + 0.02, W + 0.022);
  rbox(items, ang, -L * 0.96, L * 0.92, -W * 0.58, W * 0.58, 0.9, 3.2, '#1a1e24', '#2b313a', '#07090c');

  railByDepth(ang, [
    [A(-0.78), () => {
      // Enclosed express cab
      const c0 = A(-0.98), c1 = A(-0.54);
      rbox(items, ang, c0, c1, -W, W, 3.8, 12.2, livery, shade(livery, 1.15));
      sidePanel(items, ang, c0 + 0.008, c1 - 0.008, W, 4.5, 4.9, gold, null);
      railWin(items, ang, A(-0.88), A(-0.64), W, 8.2, 10.8);
      endPanel(items, ang, true, c1, -W * 0.82, -W * 0.2, 8.8, 11.0, GLASS);
      endPanel(items, ang, true, c1, W * 0.2, W * 0.82, 8.8, 11.0, GLASS);
      railPrism(items, ang, ptAlong, c0 - 0.01, c1 + 0.008, railArch(W * 1.08, 12.2, 1.2, 5), '#2b2f36');
      endShape(items, ang, false, c0, railEll(W * 0.48, 5.2, 0.015, 0.6, 6), '#ef4444', '#7f1d1d');
    }],
    [A(0.06), () => {
      // Running board & long express boiler
      rbox(items, ang, A(-0.54), A(0.88), -W * 0.98, W * 0.98, 3.6, 4.2, '#20252d', '#3a424d', '#07090c');
      railCyl(items, ang, A(-0.56), A(0.64), 0, zc, W * 0.72, rz, livery, 10);
      for (const f of [-0.3, 0.05, 0.4]) {
        const a = A(f);
        railCyl(items, ang, a - 0.005, a + 0.005, 0, zc, W * 0.75, rz * 1.04, gold, 10, RAIL_RING);
      }
      // Brass steam dome & brass whistle near cab
      railPost(items, ang, A(0.16), 0, 0.032, zc + rz - 0.35, zc + rz + 2.0, '#d4a438', 8, 0.022);
      railPost(items, ang, A(-0.32), W * 0.16, 0.014, zc + rz - 0.2, zc + rz + 1.8, '#facc15', 6, 0.011);
      railPost(items, ang, A(-0.18), 0, 0.02, zc + rz - 0.25, zc + rz + 1.5, '#b48a28', 6, 0.016);
    }],
    [A(0.84), () => {
      const m0 = A(0.64), m1 = A(0.9);
      const d0 = A(0.6), d1 = A(0.92);
      // Depth-sort far smoke deflector, smokebox + chimney, and near smoke deflector
      railByDepth(ang, [
        [A(0.76), -W * 0.99, () => {
          rbox(items, ang, d0, d1, -W * 1.06, -W * 0.92, 4.6, 10.4, '#1b1f26', '#333b47', '#080a0d');
        }],
        [A(0.77), 0, () => {
          railCyl(items, ang, m0, m1, 0, zc, W * 0.76, rz * 1.06, '#1f242c', 10, { soft: true, edge: '#090b0e' });
          endShape(items, ang, true, m1, railEll(0, zc, W * 0.56, rz * 0.8, 10), '#2d333d', '#090b0e');
          endShape(items, ang, true, m1 + 0.001, railEll(0, zc, W * 0.09, rz * 0.14, 6), '#e2e8f0', '#475569');
          // Chimney
          railPost(items, ang, A(0.77), 0, 0.022, zc + rz - 0.4, zc + rz + 3.4, '#171b21', 8, 0.026);
          railPost(items, ang, A(0.77), 0, 0.03, zc + rz + 2.8, zc + rz + 3.6, '#2b313a', 8);
        }],
        [A(0.76), W * 0.99, () => {
          rbox(items, ang, d0, d1, W * 0.92, W * 1.06, 4.6, 10.4, '#1b1f26', '#333b47', '#080a0d');
        }],
      ]);
      sidePanel(items, ang, d0 + 0.005, d1 - 0.005, W * 1.06, 7.2, 7.65, gold, null);
      // Angled cowcatcher (pilot) at front
      const secBase = [[-W * 0.96, 0.9], [W * 0.96, 0.9], [W * 0.9, 3.4], [-W * 0.9, 3.4]];
      const secTip = [[-W * 0.2, 0.8], [W * 0.2, 0.8], [W * 0.15, 1.9], [-W * 0.15, 1.9]];
      railLoft(items, ang, ptAlong, A(0.9), secBase, A(1.04), secTip, '#374151', { edge: '#111827' });
      // Red front buffer beam above cowcatcher & headlamp
      rbox(items, ang, A(0.86), A(0.93), -W * 1.0, W * 1.0, 3.2, 4.1, '#dc2626', '#ef4444', '#7f1d1d');
      endShape(items, ang, true, A(0.92), railEll(0, 10.6, 0.02, 0.8, 8), '#fef9c3', '#a16207');
    }],
  ]);

  // 4-6-2 wheel arrangement: leading pony, 3 big crimson drivers, trailing wheel
  railByDepth(ang, [
    [A(0.8), () => railWheel(items, ang, A(0.8), W * 0.86, 1.45, 0.035, '#2b323d')],
    [A(0.38), () => railWheel(items, ang, A(0.38), W * 0.9, 2.65, 0.064, '#b91c1c', true)],
    [A(0.0), () => railWheel(items, ang, A(0.0), W * 0.9, 2.65, 0.064, '#b91c1c', true)],
    [A(-0.38), () => railWheel(items, ang, A(-0.38), W * 0.9, 2.65, 0.064, '#b91c1c', true)],
    [A(-0.78), () => railWheel(items, ang, A(-0.78), W * 0.86, 1.65, 0.04, '#b91c1c')],
  ]);
  const sideSgn = nearSideSign(ang);
  if (sideSgn !== 0) {
    railCyl(items, ang, A(0.56), A(0.82), sideSgn * W * 0.94, 3.0, 0.024, 1.45, '#2a2f36', 8);
    railSideBar(items, ang, W * 0.9 + 0.012, A(0.38), 1.95, A(-0.38), 1.95, 0.6, '#e2e8f0');
    railSideBar(items, ang, W * 0.9 + 0.012, A(0.68), 3.0, A(0.38), 1.95, 0.45, '#cbd5e1');
  }
}

/**
 * 3. steam_streamliner: 1930s Art Deco streamlined steam (LNER A4 Mallard / Dreyfuss Hudson).
 * Bullet aerodynamic casing, chrome speed-stripes, recessed headlamp, skirted valence over red drivers.
 */
function buildSteamStreamliner(items, ang, livery) {
  const L = 0.315;
  const W = 0.082;
  const A = (f) => f * L;
  const chrome = '#e2e8f0';

  softShadow(items, ang, L + 0.02, W + 0.022);
  rbox(items, ang, -L * 0.95, L * 0.95, -W * 0.65, W * 0.65, 0.9, 3.2, '#181c22', '#262d38', '#07090c');

  // Red driving wheels peeking below the streamlined valence skirt
  railByDepth(ang, [0.34, -0.02, -0.38].map((f) => [A(f), () => {
    railWheel(items, ang, A(f), W * 0.88, 2.45, 0.06, '#b91c1c', true);
  }]));
  railSideBar(items, ang, W * 0.88 + 0.012, A(0.34), 1.8, A(-0.38), 1.8, 0.5, '#e2e8f0');

  const bodySec = [
    [-W, 3.0], [W, 3.0], [W, 8.8], [W * 0.72, 11.4], [0, 12.4], [-W * 0.72, 11.4], [-W, 8.8],
  ];
  const noseMid = [
    [-W * 0.92, 2.4], [W * 0.92, 2.4], [W * 0.86, 6.8], [W * 0.56, 9.2], [0, 10.0], [-W * 0.56, 9.2], [-W * 0.86, 6.8],
  ];
  const noseTip = [
    [-W * 0.58, 1.8], [W * 0.58, 1.8], [W * 0.52, 4.0], [W * 0.3, 5.2], [0, 5.6], [-W * 0.3, 5.2], [-W * 0.52, 4.0],
  ];

  railByDepth(ang, [
    [A(-0.22), () => {
      const b0 = A(-0.98), b1 = A(0.52);
      railPrism(items, ang, ptAlong, b0, b1, bodySec, livery, { soft: true, edge: shade(livery, 0.52) });
      // Cutaway valence skirt & Art Deco chrome speed-stripes
      sidePanel(items, ang, A(-0.96), A(0.52), W, 3.0, 4.2, shade(livery, 0.78));
      sidePanel(items, ang, A(-0.96), A(0.52), W + 0.002, 5.6, 6.3, chrome, '#64748b');
      sidePanel(items, ang, A(-0.96), A(0.52), W + 0.002, 6.7, 7.15, '#f8fafc', null);
      sidePanel(items, ang, A(-0.96), A(0.52), W + 0.002, 4.8, 5.15, '#f8fafc', null);
      // Tapered enclosed cab windows at rear
      railWin(items, ang, A(-0.88), A(-0.62), W + 0.002, 7.6, 9.6);
      // Flush streamlined smokestack cowl on top ridge
      rbox(items, ang, A(0.18), A(0.42), -W * 0.24, W * 0.24, 11.8, 13.1, '#1e242c', '#334155', '#0b0e12');
      // Rear gangway & tail lamp
      endPanel(items, ang, false, b0, -W * 0.4, W * 0.4, 3.6, 10.0, '#1f2937');
      endShape(items, ang, false, b0, railEll(W * 0.55, 5.2, 0.015, 0.6, 6), '#ef4444', '#7f1d1d');
    }],
    [A(0.78), () => {
      // Bullet aerodynamic nose loft (2 smooth stages, depth-sorted)
      railByDepth(ang, [
        [A(0.67), () => railLoft(items, ang, ptAlong, A(0.52), bodySec, A(0.82), noseMid, livery, { soft: true, edge: shade(livery, 0.55) })],
        [A(0.92), () => railLoft(items, ang, ptAlong, A(0.82), noseMid, A(1.02), noseTip, livery, { soft: true, edge: shade(livery, 0.55) })],
      ]);
      // Chrome speed-stripe sweeping down the nose flank
      sideShape(
        items,
        ang,
        W * 0.88,
        [
          [A(0.52), 5.6],
          [A(0.82), 4.4],
          [A(0.82), 5.1],
          [A(0.52), 6.3],
        ],
        chrome,
        '#64748b',
        0.25
      );
      // Recessed chrome-bezel headlamp on front bullet nose
      endShape(items, ang, true, A(1.02), railEll(0, 4.2, 0.025, 1.05, 8), '#94a3b8', '#334155', 0.3);
      endShape(items, ang, true, A(1.02) + 0.001, railEll(0, 4.2, 0.017, 0.72, 8), '#fef9c3', '#a16207', 0.25);
      endPanel(items, ang, true, A(1.02), -W * 0.45, W * 0.45, 2.0, 2.7, chrome, '#64748b');
    }],
  ]);
}

// =============================================================================================
// GEN 2 — CLASSIC DIESEL & EARLY ELECTRIC (1950s–1970s)
// =============================================================================================

/**
 * 4. diesel_bulldog: EMD F7 / Nohab iconic bulldog-nose diesel.
 * Rounded aerodynamic nose, stainless fluted lower body, twin porthole side windows,
 * illuminated numberboard above cab windshield.
 */
function buildDieselBulldog(items, ang, livery) {
  const L = 0.295;
  const W = 0.08;
  const A = (f) => f * L;
  const steel = '#cbd5e1';

  railChassis(items, ang, L * 0.94, W * 0.96, 2);

  railByDepth(ang, [
    [A(-0.18), () => {
      const b0 = A(-0.98), b1 = A(0.62);
      // Carbody: stainless fluted lower + livery upper + arched roof
      rbox(items, ang, b0, b1, -W, W, 2.6, 10.8, livery, shade(livery, 1.12));
      // Stainless fluted lower body with horizontal ribs
      sidePanel(items, ang, b0, b1, W, 2.6, 5.4, steel, '#64748b');
      for (const z of [3.2, 3.9, 4.6]) {
        sidePanel(items, ang, b0 + 0.004, b1 - 0.004, W + 0.001, z, z + 0.25, '#94a3b8', null);
      }
      // Gold/cream accent pinstripe dividing steel and livery
      sidePanel(items, ang, b0, b1, W + 0.001, 5.4, 5.95, '#facc15', null);
      // Twin porthole side windows with chrome rims
      for (const f of [-0.54, -0.14]) {
        sideShape(items, ang, W + 0.003, railEll(A(f), 7.8, 0.024, 1.05, 10), '#e2e8f0', '#475569', 0.25);
        sideShape(items, ang, W + 0.004, railEll(A(f), 7.8, 0.017, 0.74, 10), GLASS, '#0e1722', 0.2);
      }
      // Side ventilation grille near rear & cab side window
      sidePanel(items, ang, A(-0.9), A(-0.7), W + 0.001, 6.8, 9.6, '#334155');
      railWin(items, ang, A(0.28), A(0.56), W + 0.001, 7.6, 9.8);
      // Arched roof with cooling fans
      railPrism(items, ang, ptAlong, b0, b1, railArch(W, 10.8, 1.3, 5), shade(livery, 0.85));
      for (const f of [-0.62, -0.2, 0.14]) railFan(items, ang, A(f), 12.0, 0.036);
      // Rear diaphragm & twin red tail lamps
      endPanel(items, ang, false, b0, -W * 0.35, W * 0.35, 3.0, 10.2, '#27303b');
      for (const b of [-W * 0.58, W * 0.58]) {
        endShape(items, ang, false, b0, railEll(b, 5.0, 0.012, 0.55, 6), '#ef4444', '#7f1d1d');
      }
    }],
    [A(0.82), () => {
      // Iconic bulldog nose: raked cab windshield + rounded protruding lower snout
      const cabBase = [[-W, 2.6], [W, 2.6], [W, 10.8], [W * 0.65, 11.9], [-W * 0.65, 11.9], [-W, 10.8]];
      const browSec = [[-W * 0.94, 2.6], [W * 0.94, 2.6], [W * 0.92, 7.2], [W * 0.62, 8.2], [-W * 0.62, 8.2], [-W * 0.92, 7.2]];
      const snoutTip = [[-W * 0.72, 2.6], [W * 0.72, 2.6], [W * 0.66, 5.8], [W * 0.4, 6.6], [-W * 0.4, 6.6], [-W * 0.66, 5.8]];
      railByDepth(ang, [
        [A(0.73), () => railLoft(items, ang, ptAlong, A(0.62), cabBase, A(0.84), browSec, livery, { soft: true, edge: shade(livery, 0.52) })],
        [A(0.93), () => railLoft(items, ang, ptAlong, A(0.84), browSec, A(1.02), snoutTip, livery, { soft: true, edge: shade(livery, 0.52) })],
      ]);
      // Yellow warbonnet nose flank stripe
      sideShape(
        items,
        ang,
        W * 0.95,
        [
          [A(0.62), 5.3],
          [A(0.86), 4.6],
          [A(0.86), 5.3],
          [A(0.62), 6.0],
        ],
        '#facc15',
        null
      );
      // Sloped twin windshields
      slopedPatch(items, ang, 1, [
        [A(0.76), -W * 0.78, 8.0],
        [A(0.76), -W * 0.1, 8.0],
        [A(0.66), -W * 0.1, 10.4],
        [A(0.66), -W * 0.72, 10.4],
      ], GLASS, '#0e1722', 0.3);
      slopedPatch(items, ang, 1, [
        [A(0.76), W * 0.1, 8.0],
        [A(0.76), W * 0.78, 8.0],
        [A(0.66), W * 0.72, 10.4],
        [A(0.66), W * 0.1, 10.4],
      ], GLASS, '#0e1722', 0.3);
      // Illuminated numberboard above windshield
      slopedPatch(items, ang, 1, [
        [A(0.65), -W * 0.42, 10.7],
        [A(0.65), W * 0.42, 10.7],
        [A(0.63), W * 0.38, 11.45],
        [A(0.63), -W * 0.38, 11.45],
      ], '#fef08a', '#854d0e', 0.3);
      // Nose headlight & chrome pilot grille
      endPanel(items, ang, true, A(1.02), -W * 0.66, W * 0.66, 2.7, 3.8, steel, '#475569');
      endShape(items, ang, true, A(1.02), railEll(0, 5.2, 0.02, 0.85, 8), '#fef9c3', '#a16207');
    }],
  ]);
}

/**
 * 5. diesel_hood: Heavy freight hood-unit locomotive (EMD SD40-2 / GP38).
 * High cab, long narrow engine hood with radiator louvers, safety-striped walkways & handrails.
 */
function buildDieselHood(items, ang, livery) {
  const L = 0.30;
  const W = 0.082;
  const A = (f) => f * L;
  const hazard = '#facc15';
  const hw = W * 0.7;

  railChassis(items, ang, L * 0.96, W * 0.96, 3);
  // Walkway deck with safety-striped sill
  rbox(items, ang, -L, L, -W, W, 2.7, 3.6, '#262b33', '#525b68', '#0b0e12');
  sidePanel(items, ang, -L * 0.98, L * 0.98, W, 2.8, 3.45, hazard, '#1f2937');
  for (let i = -4; i <= 4; i++) {
    const a = i * L * 0.2;
    sidePanel(items, ang, a - 0.012, a + 0.012, W + 0.001, 2.85, 3.4, '#111827', null);
  }
  endPanel(items, ang, false, -L * 0.98, -W * 0.65, W * 0.65, 2.9, 3.8, hazard, '#111827');

  railByDepth(ang, [
    [A(-0.3), () => {
      // Long narrow engine hood with radiator louvers & cooling fans
      const h0 = A(-0.96), h1 = A(0.36);
      rbox(items, ang, h0, h1, -hw, hw, 3.6, 10.0, livery, shade(livery, 1.12));
      for (let i = 0; i < 5; i++) {
        const g0 = A(-0.88 + i * 0.24), g1 = A(-0.72 + i * 0.24);
        sidePanel(items, ang, g0, g1, hw, 5.6, 9.0, shade(livery, 0.56));
        for (const k of [0.25, 0.5, 0.75]) {
          sidePanel(items, ang, g0 + (g1 - g0) * k - 0.002, g0 + (g1 - g0) * k + 0.002, hw + 0.001, 5.8, 8.8, shade(livery, 1.22), null);
        }
      }
      sidePanel(items, ang, h0 + 0.004, h1 - 0.004, hw + 0.002, 4.2, 4.85, hazard, null);
      for (const f of [-0.74, -0.44, -0.14]) railFan(items, ang, A(f), 10.0, 0.036);
      railPost(items, ang, A(0.14), 0, 0.015, 9.8, 11.4, '#1f2329', 6);
      for (const b of [-W * 0.45, W * 0.45]) {
        endShape(items, ang, false, h0, railEll(b, 5.2, 0.013, 0.6, 6), '#ef4444', '#7f1d1d');
      }
    }],
    [A(0.56), () => {
      // High full-width cab with overhanging roof & air horns
      const c0 = A(0.36), c1 = A(0.74);
      rbox(items, ang, c0, c1, -W, W, 3.6, 12.4, livery, shade(livery, 1.14));
      sidePanel(items, ang, c0 + 0.003, c1 - 0.003, W, 4.2, 4.85, hazard, null);
      railWin(items, ang, A(0.44), A(0.68), W, 8.8, 11.3);
      endPanel(items, ang, true, c1, -W * 0.86, -W * 0.08, 8.8, 11.5, GLASS);
      endPanel(items, ang, true, c1, W * 0.08, W * 0.86, 8.8, 11.5, GLASS);
      rbox(items, ang, c0 - 0.006, c1 + 0.006, -W * 1.04, W * 1.04, 12.4, 13.0, '#475569', '#64748b');
      railPost(items, ang, A(0.54), -W * 0.35, 0.008, 13.0, 14.1, '#cbd5e1', 5);
    }],
    [A(0.87), () => {
      // Short low front nose with safety stripes & twin vertical headlights
      const n0 = A(0.74), n1 = A(0.98);
      rbox(items, ang, n0, n1, -W * 0.72, W * 0.72, 3.6, 8.5, livery, shade(livery, 1.12));
      sidePanel(items, ang, n0 + 0.002, n1 - 0.002, W * 0.72 + 0.001, 4.2, 4.85, hazard, null);
      endPanel(items, ang, true, n1, -W * 0.62, W * 0.62, 3.8, 5.2, hazard, '#1f2937');
      endShape(items, ang, true, n1, railEll(0, 7.1, 0.02, 0.78, 8), '#fef9c3', '#a16207');
    }],
  ]);

  // Safety handrails & stanchions along camera-facing walkway
  railSideBar(items, ang, W + 0.004, A(-0.95), 6.2, A(0.35), 6.2, 0.36, '#e5e7eb');
  for (const f of [-0.95, -0.52, -0.08, 0.35]) {
    railSideBar(items, ang, W + 0.004, A(f), 3.6, A(f), 6.2, 0.34, '#e5e7eb');
  }
}

/**
 * 6. electric_crocodile: Classic articulated boxcab/crocodile electric (SBB Ce 6/8 II / E94).
 * Twin low sloping nose hoods, central cab, diamond roof pantograph & ceramic insulators,
 * coupled driving wheels on articulated end frames.
 */
function buildElectricCrocodile(items, ang, livery) {
  const L = 0.31;
  const W = 0.08;
  const A = (f) => f * L;

  softShadow(items, ang, L + 0.018, W + 0.022);
  railBuffers(items, ang, L * 0.97, W, 2.5);
  rbox(items, ang, -L * 0.96, L * 0.96, -W * 0.75, W * 0.75, 1.2, 3.2, '#1f242b', '#333b47', '#090b0e');

  // Coupled driving wheels on both articulated end frames
  for (const grp of [[-0.82, -0.58, -0.34], [0.34, 0.58, 0.82]]) {
    railByDepth(ang, grp.map((f) => [A(f), () => railWheel(items, ang, A(f), W * 0.88, 1.9, 0.044, '#334155', true)]));
    railSideBar(items, ang, W * 0.88 + 0.012, A(grp[0]), 1.4, A(grp[2]), 1.4, 0.45, '#cbd5e1');
  }

  const hoodTall = [[-W * 0.84, 3.2], [W * 0.84, 3.2], [W * 0.84, 8.2], [W * 0.65, 8.8], [-W * 0.65, 8.8], [-W * 0.84, 8.2]];
  const hoodLow = [[-W * 0.84, 3.2], [W * 0.84, 3.2], [W * 0.84, 6.4], [W * 0.65, 7.0], [-W * 0.65, 7.0], [-W * 0.84, 6.4]];

  const drawHood = (isFront) => {
    const aIn = A(isFront ? 0.32 : -0.32);
    const aOut = A(isFront ? 0.96 : -0.96);
    railLoft(items, ang, ptAlong, aIn, hoodTall, aOut, hoodLow, livery, { edge: shade(livery, 0.5) });
    const g0 = A(isFront ? 0.42 : -0.84);
    const g1 = A(isFront ? 0.84 : -0.42);
    sidePanel(items, ang, g0, g1, W * 0.84, 4.4, 6.6, shade(livery, 0.65));
    const col = isFront ? '#fef9c3' : '#ef4444';
    const edge = isFront ? '#a16207' : '#7f1d1d';
    for (const b of [-W * 0.52, W * 0.52]) {
      endShape(items, ang, isFront, aOut, railEll(b, 4.8, 0.013, 0.58, 6), col, edge);
    }
  };

  railByDepth(ang, [
    [A(-0.64), () => drawHood(false)],
    [A(0.0), () => {
      // Tall central cab section with arched roof & diamond pantograph
      const c0 = A(-0.34), c1 = A(0.34);
      rbox(items, ang, c0, c1, -W, W, 3.2, 11.8, livery, shade(livery, 1.12));
      sidePanel(items, ang, c0 + 0.006, c1 - 0.006, W, 4.0, 4.6, '#e5bd52', null);
      railWin(items, ang, A(-0.24), A(-0.05), W, 8.0, 10.6);
      railWin(items, ang, A(0.05), A(0.24), W, 8.0, 10.6);
      // End cab windows overlooking both low hoods
      endPanel(items, ang, true, c1, -W * 0.78, -W * 0.14, 8.8, 11.0, GLASS);
      endPanel(items, ang, true, c1, W * 0.14, W * 0.78, 8.8, 11.0, GLASS);
      endPanel(items, ang, false, c0, -W * 0.78, -W * 0.14, 8.8, 11.0, GLASS);
      endPanel(items, ang, false, c0, W * 0.14, W * 0.78, 8.8, 11.0, GLASS);
      railPrism(items, ang, ptAlong, c0 - 0.008, c1 + 0.008, railArch(W * 1.05, 11.8, 1.1, 5), '#64748b');
      diamondPantograph(items, ang, 0, 12.8);
    }],
    [A(0.64), () => drawHood(true)],
  ]);
}

// =============================================================================================
// GEN 3 — MODERN ELECTRIC & HIGH-SPEED RAIL (1980s–2000s)
// =============================================================================================

/**
 * 7. electric_taurus: Siemens Taurus / EuroSprinter modern dual-cab electric.
 * Sloped aerodynamic cabs at both ends, twin single-arm pantographs, bold livery band, LED headlights.
 */
function buildElectricTaurus(items, ang, livery) {
  const L = 0.295;
  const W = 0.082;
  const A = (f) => f * L;

  railChassis(items, ang, L * 0.92, W * 0.96, 2);

  const midSec = [[-W, 2.6], [W, 2.6], [W, 11.4], [W * 0.74, 12.3], [-W * 0.74, 12.3], [-W, 11.4]];
  const cabTip = [[-W * 0.88, 2.6], [W * 0.88, 2.6], [W * 0.84, 6.2], [W * 0.62, 7.6], [-W * 0.62, 7.6], [-W * 0.84, 6.2]];

  const drawCab = (isFront) => {
    const sgn = isFront ? 1 : -1;
    const aIn = A(sgn * 0.68);
    const aOut = A(sgn * 1.0);
    railLoft(items, ang, ptAlong, aIn, midSec, aOut, cabTip, livery, { soft: true, edge: shade(livery, 0.52) });
    // Sloped modern windscreen
    slopedPatch(items, ang, sgn, [
      [A(sgn * 0.9), -W * 0.74, 7.2],
      [A(sgn * 0.9), W * 0.74, 7.2],
      [A(sgn * 0.74), W * 0.72, 11.0],
      [A(sgn * 0.74), -W * 0.72, 11.0],
    ], GLASS, '#0e1722', 0.3);
    // White contrast band & modern LED headlights / tail lights
    endPanel(items, ang, isFront, aOut, -W * 0.86, W * 0.86, 4.4, 5.2, '#f8fafc', null);
    const led = isFront ? '#e0f2fe' : '#ef4444';
    const ledEdge = isFront ? '#0284c7' : '#7f1d1d';
    for (const b of [-W * 0.56, W * 0.56]) {
      endShape(items, ang, isFront, aOut, railEll(b, 4.8, 0.015, 0.52, 6), led, ledEdge);
    }
    if (isFront) {
      endShape(items, ang, true, A(0.73), railEll(0, 11.4, 0.012, 0.42, 6), '#f0f9ff', '#0284c7');
    }
  };

  railByDepth(ang, [
    [A(-0.84), () => drawCab(false)],
    [A(0.0), () => {
      const m0 = A(-0.68), m1 = A(0.68);
      railPrism(items, ang, ptAlong, m0, m1, midSec, livery, { soft: true, edge: shade(livery, 0.52) });
      // Dark lower skirt & bold crisp white/silver livery band
      sidePanel(items, ang, m0, m1, W, 2.6, 3.8, '#1e293b');
      sidePanel(items, ang, m0, m1, W + 0.001, 4.4, 5.3, '#f8fafc', null);
      // Side cab windows & ventilation grilles
      railWin(items, ang, A(0.42), A(0.64), W + 0.001, 8.2, 10.6);
      railWin(items, ang, A(-0.64), A(-0.42), W + 0.001, 8.2, 10.6);
      for (let i = 0; i < 3; i++) {
        const a = -L * 0.24 + i * L * 0.24;
        sidePanel(items, ang, a - 0.025, a + 0.025, W + 0.001, 7.4, 10.4, shade(livery, 0.64));
      }
      // Roof equipment bay + twin single-arm pantographs (depth-sorted)
      railByDepth(ang, [
        [-L * 0.46, () => singleArmPantograph(items, ang, -L * 0.46, -1, 12.2, true)],
        [0, () => rbox(items, ang, -L * 0.28, L * 0.28, -W * 0.48, W * 0.48, 12.1, 13.0, '#475569', '#64748b')],
        [L * 0.46, () => singleArmPantograph(items, ang, L * 0.46, 1, 12.2, true)],
      ]);
    }],
    [A(0.84), () => drawCab(true)],
  ]);
}

/**
 * 8. hst_shinkansen: Shinkansen 0 / N700 bullet train.
 * Long smooth white aerodynamic nose cone, wrap-around cockpit glass, continuous livery side stripe,
 * flush aero skirt.
 */
function buildHstShinkansen(items, ang, livery) {
  const L = 0.33;
  const W = 0.08;
  const A = (f) => f * L;
  const white = '#f8fafc';

  softShadow(items, ang, L + 0.018, W + 0.022);
  // Flush aero skirt hiding bogies
  rbox(items, ang, -L * 0.96, L * 0.88, -W * 0.98, W * 0.98, 1.1, 3.0, '#cbd5e1', '#e2e8f0', '#64748b');
  for (const f of [-0.58, 0.24]) {
    sidePanel(items, ang, A(f) - 0.036, A(f) + 0.036, W * 0.98, 1.1, 2.2, '#334155', null);
  }

  const bodySec = [
    [-W, 2.8], [W, 2.8], [W, 9.0], [W * 0.72, 11.0], [0, 11.8], [-W * 0.72, 11.0], [-W, 9.0],
  ];
  const noseMid = [
    [-W * 0.88, 2.6], [W * 0.88, 2.6], [W * 0.82, 6.2], [W * 0.54, 7.8], [0, 8.4], [-W * 0.54, 7.8], [-W * 0.82, 6.2],
  ];
  const noseTip = [
    [-W * 0.48, 2.4], [W * 0.48, 2.4], [W * 0.42, 4.0], [W * 0.22, 4.8], [0, 5.1], [-W * 0.22, 4.8], [-W * 0.42, 4.0],
  ];

  railByDepth(ang, [
    [A(-0.34), () => {
      const b0 = A(-0.98), b1 = A(0.34);
      railPrism(items, ang, ptAlong, b0, b1, bodySec, white, { soft: true, edge: '#94a3b8' });
      // Continuous livery side stripe (classic Shinkansen blue/livery band)
      sidePanel(items, ang, b0, b1, W + 0.001, 5.6, 6.7, livery, null);
      sidePanel(items, ang, b0, b1, W + 0.001, 4.7, 5.1, livery, null);
      // Flush passenger windows
      for (const [f0, f1] of [[-0.86, -0.66], [-0.56, -0.36], [-0.26, -0.06], [0.04, 0.24]]) {
        railWin(items, ang, A(f0), A(f1), W + 0.002, 7.2, 8.8);
      }
      // Low-profile aero pantograph fairing & roof cable shrouds
      rbox(items, ang, A(-0.72), A(-0.36), -W * 0.42, W * 0.42, 11.4, 12.6, '#cbd5e1', '#e2e8f0', '#64748b');
      rbox(items, ang, A(-0.22), A(0.14), -W * 0.24, W * 0.24, 11.5, 12.1, '#e2e8f0', '#f8fafc', '#94a3b8');
      endPanel(items, ang, false, b0, -W * 0.38, W * 0.38, 3.0, 10.2, '#334155');
      endPanel(items, ang, false, b0 - 0.001, -W * 0.84, W * 0.84, 5.4, 6.4, livery, null);
      for (const b of [-W * 0.62, W * 0.62]) {
        endShape(items, ang, false, b0, railEll(b, 4.4, 0.012, 0.45, 6), '#ef4444', '#7f1d1d');
      }
    }],
    [A(0.68), () => {
      // Long smooth multi-stage bullet nose cone (depth-sorted)
      railByDepth(ang, [
        [A(0.54), () => railLoft(items, ang, ptAlong, A(0.34), bodySec, A(0.74), noseMid, white, { soft: true, edge: '#94a3b8' })],
        [A(0.88), () => railLoft(items, ang, ptAlong, A(0.74), noseMid, A(1.03), noseTip, white, { soft: true, edge: '#94a3b8' })],
      ]);
      // Livery stripe tapering smoothly down the nose flank
      sideShape(
        items,
        ang,
        W * 0.88,
        [
          [A(0.34), 5.6],
          [A(0.76), 4.2],
          [A(0.76), 5.0],
          [A(0.34), 6.7],
        ],
        livery,
        null
      );
      // Wrap-around dark cockpit glass canopy + glint
      slopedPatch(items, ang, 1, [
        [A(0.68), -W * 0.66, 7.0],
        [A(0.68), W * 0.66, 7.0],
        [A(0.42), W * 0.74, 10.2],
        [A(0.42), -W * 0.74, 10.2],
      ], GLASS, '#0e1722', 0.3);
      slopedPatch(items, ang, 1, [
        [A(0.56), -W * 0.4, 8.6],
        [A(0.56), W * 0.2, 8.6],
        [A(0.46), W * 0.25, 9.7],
        [A(0.46), -W * 0.4, 9.7],
      ], GLASS_TOP, null, 0);
      // Recessed headlamps
      for (const b of [-W * 0.28, W * 0.28]) {
        endShape(items, ang, true, A(1.03), railEll(b, 3.6, 0.012, 0.45, 6), '#fef9c3', '#a16207');
      }
    }],
  ]);
}

/**
 * 9. hst_tgv: TGV Duplex / Eurostar wedged high-speed power car.
 * Sharply raked wedge nose, recessed pantograph well, aggressive diagonal livery stripe.
 */
function buildHstTgv(items, ang, livery) {
  const L = 0.32;
  const W = 0.08;
  const A = (f) => f * L;
  const silver = '#e2e8f0';

  railChassis(items, ang, L * 0.94, W * 0.95, 2);

  const bodySec = [[-W, 2.8], [W, 2.8], [W, 10.8], [W * 0.7, 11.7], [-W * 0.7, 11.7], [-W, 10.8]];
  const wedgeTip = [[-W * 0.62, 2.6], [W * 0.62, 2.6], [W * 0.58, 4.4], [W * 0.36, 5.2], [-W * 0.36, 5.2], [-W * 0.58, 4.4]];

  railByDepth(ang, [
    [A(-0.28), () => {
      const b0 = A(-0.98), b1 = A(0.44);
      railPrism(items, ang, ptAlong, b0, b1, bodySec, silver, { soft: true, edge: '#64748b' });
      // Dark aerodynamic skirt
      sidePanel(items, ang, b0, b1, W, 2.8, 4.2, '#1e293b');
      // Aggressive diagonal livery stripe sweeping across flank
      sideShape(
        items,
        ang,
        W + 0.003,
        [
          [A(0.42), 4.2],
          [A(-0.08), 4.2],
          [A(-0.62), 10.6],
          [A(-0.12), 10.6],
        ],
        livery,
        shade(livery, 0.55),
        0.25
      );
      // Secondary roof-edge livery band & cooling grilles
      sidePanel(items, ang, b0, b1, W + 0.002, 9.6, 10.5, livery, null);
      for (const [f0, f1] of [[-0.86, -0.66], [-0.52, -0.32]]) {
        sidePanel(items, ang, A(f0), A(f1), W + 0.002, 6.4, 8.6, '#475569');
      }
      // Cab side window
      railWin(items, ang, A(0.14), A(0.38), W + 0.002, 7.2, 9.2);
      // Recessed pantograph well in rear roof + compact high-speed single-arm pantograph
      rbox(items, ang, A(-0.88), A(-0.44), -W * 0.62, W * 0.62, 11.2, 11.9, '#1f2937', '#334155', '#0b0e12');
      singleArmPantograph(items, ang, A(-0.66), -1, 11.7, true);
      endPanel(items, ang, false, b0, -W * 0.36, W * 0.36, 3.0, 10.4, '#334155');
    }],
    [A(0.72), () => {
      // Sharply raked wedge nose
      railLoft(items, ang, ptAlong, A(0.44), bodySec, A(1.02), wedgeTip, silver, { soft: true, edge: '#64748b' });
      // Bold livery nose flank slash
      sideShape(
        items,
        ang,
        W * 0.82,
        [
          [A(0.46), 3.2],
          [A(0.96), 2.8],
          [A(0.96), 4.2],
          [A(0.46), 5.6],
        ],
        livery,
        shade(livery, 0.55),
        0.25
      );
      // Steeply raked wedge windscreen
      slopedPatch(items, ang, 1, [
        [A(0.8), -W * 0.56, 6.6],
        [A(0.8), W * 0.56, 6.6],
        [A(0.52), W * 0.66, 10.8],
        [A(0.52), -W * 0.66, 10.8],
      ], GLASS, '#0e1722', 0.3);
      endPanel(items, ang, true, A(1.02), -W * 0.58, W * 0.58, 2.7, 4.4, livery, shade(livery, 0.55));
      for (const b of [-W * 0.38, W * 0.38]) {
        endShape(items, ang, true, A(1.02), railEll(b, 3.6, 0.013, 0.48, 6), '#fef9c3', '#a16207');
      }
    }],
  ]);
}

// =============================================================================================
// GEN 4 — MONORAIL & MAGLEV (2000s–2030s+)
// =============================================================================================

/**
 * 10. monorail_straddle: Hitachi straddle-beam monorail.
 * Deep skirt wrapping the guideway beam, panoramic wrap windshield, bright futuristic stripe.
 */
function buildMonorailStraddle(items, ang, livery) {
  const L = 0.30;
  const W = 0.086;
  const A = (f) => f * L;
  const body = '#f1f5f9';

  softShadow(items, ang, L + 0.015, W + 0.025, 0.4);

  // Deep straddle-beam wrap skirt (no conventional steel bogies)
  rbox(items, ang, -L * 0.96, L * 0.96, -W * 1.02, W * 1.02, 0.4, 3.8, '#334155', '#475569', '#0f172a');
  for (const f of [-0.55, 0, 0.55]) {
    sidePanel(items, ang, A(f) - 0.004, A(f) + 0.004, W * 1.02, 0.6, 3.6, '#1e293b', null);
  }
  sidePanel(items, ang, -L * 0.94, L * 0.94, W * 1.02 + 0.001, 2.6, 3.2, '#64748b', null);

  const mainSec = [[-W, 3.6], [W, 3.6], [W, 11.0], [W * 0.78, 12.2], [-W * 0.78, 12.2], [-W, 11.0]];
  const frontSec = [[-W * 0.92, 3.4], [W * 0.92, 3.4], [W * 0.88, 9.2], [W * 0.64, 10.8], [-W * 0.64, 10.8], [-W * 0.88, 9.2]];

  railByDepth(ang, [
    [A(-0.18), () => {
      const b0 = A(-0.98), b1 = A(0.74);
      railPrism(items, ang, ptAlong, b0, b1, mainSec, body, { soft: true, edge: '#94a3b8' });
      // Bright futuristic livery stripe + glowing cyan accent line
      sidePanel(items, ang, b0, b1, W + 0.001, 4.4, 5.6, livery, null);
      sidePanel(items, ang, b0, b1, W + 0.002, 5.7, 6.1, '#38bdf8', null);
      // Panoramic dark window ribbon with slim mullions
      sidePanel(items, ang, A(-0.92), A(0.68), W + 0.001, 6.8, 10.2, GLASS, '#0e1722');
      sidePanel(items, ang, A(-0.88), A(0.64), W + 0.002, 9.5, 10.0, GLASS_TOP, null);
      for (const f of [-0.54, -0.14, 0.26]) {
        sidePanel(items, ang, A(f) - 0.004, A(f) + 0.004, W + 0.003, 6.8, 10.2, '#cbd5e1', null);
      }
      // Streamlined roof HVAC pods (depth-sorted)
      railByDepth(ang, [[-0.66, -0.22], [0.06, 0.5]].map(([f0, f1]) => [A((f0 + f1) / 2), () => {
        rbox(items, ang, A(f0), A(f1), -W * 0.56, W * 0.56, 12.0, 12.9, '#cbd5e1', '#e2e8f0', '#64748b');
      }]));
      endPanel(items, ang, false, b0, -W * 0.75, W * 0.75, 6.8, 10.2, GLASS);
      endPanel(items, ang, false, b0 - 0.001, -W * 0.85, W * 0.85, 5.5, 6.2, livery, null);
      endPanel(items, ang, false, b0, -W * 0.85, W * 0.85, 4.4, 5.4, '#ef4444', '#7f1d1d', false);
      for (const b of [-W * 0.58, W * 0.58]) {
        endShape(items, ang, false, b0, railEll(b, 4.9, 0.012, 0.42, 6), '#fecaca', '#991b1b');
      }
    }],
    [A(0.88), () => {
      railLoft(items, ang, ptAlong, A(0.74), mainSec, A(1.01), frontSec, body, { soft: true, edge: '#94a3b8' });
      // Panoramic wrap-around windshield + glint
      slopedPatch(items, ang, 1, [
        [A(0.99), -W * 0.82, 5.8],
        [A(0.99), W * 0.82, 5.8],
        [A(0.84), W * 0.76, 10.6],
        [A(0.84), -W * 0.76, 10.6],
      ], GLASS, '#0e1722', 0.3);
      slopedPatch(items, ang, 1, [
        [A(0.92), -W * 0.55, 8.8],
        [A(0.92), W * 0.25, 8.8],
        [A(0.87), W * 0.3, 9.9],
        [A(0.87), -W * 0.55, 9.9],
      ], GLASS_TOP, null, 0);
      // Livery band + glowing LED headlight bar
      endPanel(items, ang, true, A(1.01), -W * 0.88, W * 0.88, 4.3, 5.3, livery, null);
      endPanel(items, ang, true, A(1.01) + 0.002, -W * 0.72, W * 0.72, 3.6, 4.2, '#e0f2fe', '#0284c7', false);
    }],
  ]);
}

/**
 * 11. maglev_transrapid: Transrapid / L0 Series maglev.
 * Ultra-long needle-nose aero fuselage, flush dark-glass cockpit canopy,
 * glowing cyan levitation skirt strip, zero conventional wheels.
 */
function buildMaglevTransrapid(items, ang, livery) {
  const L = 0.34;
  const W = 0.082;
  const A = (f) => f * L;
  const pearl = '#f8fafc';
  const cyanGlow = '#22d3ee';
  const cyanCore = '#a5f3fc';

  // Floating shadow with subtle gap beneath stator skirt
  softShadow(items, ang, L + 0.02, W + 0.022, 0.8);

  // Wrap-around magnetic stator skirt + glowing cyan levitation strip
  rbox(items, ang, -L * 0.96, L * 0.78, -W * 1.0, W * 1.0, 1.4, 3.2, '#1e293b', '#334155', '#0f172a');
  sidePanel(items, ang, -L * 0.95, L * 0.76, W * 1.0 + 0.002, 1.65, 2.55, cyanGlow, '#0891b2');
  sidePanel(items, ang, -L * 0.94, L * 0.74, W * 1.0 + 0.003, 1.9, 2.25, cyanCore, null);

  const fuselageSec = [
    [-W, 3.0], [W, 3.0], [W * 0.96, 7.6], [W * 0.66, 10.4], [0, 11.2], [-W * 0.66, 10.4], [-W * 0.96, 7.6],
  ];
  const needleMid = [
    [-W * 0.78, 2.6], [W * 0.78, 2.6], [W * 0.7, 5.6], [W * 0.44, 7.2], [0, 7.8], [-W * 0.44, 7.2], [-W * 0.7, 5.6],
  ];
  const needleTip = [
    [-W * 0.34, 2.2], [W * 0.34, 2.2], [W * 0.28, 3.4], [W * 0.14, 4.0], [0, 4.2], [-W * 0.14, 4.0], [-W * 0.28, 3.4],
  ];

  railByDepth(ang, [
    [A(-0.4), () => {
      const b0 = A(-0.98), b1 = A(0.22);
      railPrism(items, ang, ptAlong, b0, b1, fuselageSec, pearl, { soft: true, edge: '#94a3b8' });
      // Sleek livery shoulder stripe & flush dark window ribbon
      sidePanel(items, ang, b0, b1, W * 0.98, 4.2, 5.2, livery, null);
      sidePanel(items, ang, A(-0.9), A(0.16), W * 0.98, 6.2, 7.8, GLASS, '#0e1722');
      sidePanel(items, ang, A(-0.88), A(0.14), W * 0.98 + 0.001, 7.2, 7.65, '#38bdf8', null);
      // Dorsal aero spine & rear diaphragm + glowing cyan/red tail markers
      rbox(items, ang, A(-0.84), A(0.08), -W * 0.16, W * 0.16, 10.9, 11.6, '#e2e8f0', '#f8fafc', '#94a3b8');
      endPanel(items, ang, false, b0, -W * 0.52, W * 0.52, 3.4, 9.6, '#1e293b');
      endPanel(items, ang, false, b0 - 0.001, -W * 0.86, W * 0.86, 1.7, 2.5, cyanGlow, '#0891b2', false);
      endPanel(items, ang, false, b0 - 0.002, -W * 0.7, W * 0.7, 4.2, 4.9, '#ef4444', '#7f1d1d', false);
      for (const b of [-W * 0.54, W * 0.54]) {
        endShape(items, ang, false, b0, railEll(b, 5.6, 0.012, 0.42, 6), '#ef4444', '#7f1d1d');
      }
    }],
    [A(0.62), () => {
      // Ultra-long two-stage needle-nose aerodynamic fuselage (depth-sorted)
      railByDepth(ang, [
        [A(0.44), () => railLoft(items, ang, ptAlong, A(0.22), fuselageSec, A(0.66), needleMid, pearl, { soft: true, edge: '#94a3b8' })],
        [A(0.85), () => railLoft(items, ang, ptAlong, A(0.66), needleMid, A(1.04), needleTip, pearl, { soft: true, edge: '#94a3b8' })],
      ]);
      // Sweeping livery & cyan levitation accent into the needle nose
      sideShape(
        items,
        ang,
        W * 0.84,
        [
          [A(0.22), 4.2],
          [A(0.72), 3.1],
          [A(0.72), 3.9],
          [A(0.22), 5.2],
        ],
        livery,
        null
      );
      sideShape(
        items,
        ang,
        W * 0.82,
        [
          [A(0.66), 2.2],
          [A(0.98), 2.0],
          [A(0.98), 2.55],
          [A(0.66), 2.85],
        ],
        cyanGlow,
        null
      );
      // Flush dark-glass cockpit canopy seamlessly integrated into nose contour
      slopedPatch(items, ang, 1, [
        [A(0.64), -W * 0.56, 6.2],
        [A(0.64), W * 0.56, 6.2],
        [A(0.28), W * 0.68, 9.8],
        [A(0.28), -W * 0.68, 9.8],
      ], '#111c2d', '#0b1220', 0.28);
      slopedPatch(items, ang, 1, [
        [A(0.5), -W * 0.34, 7.8],
        [A(0.5), W * 0.18, 7.8],
        [A(0.36), W * 0.24, 9.2],
        [A(0.36), -W * 0.34, 9.2],
      ], '#38bdf8', null, 0);
      // Glowing nose LED blade
      endPanel(items, ang, true, A(1.04) + 0.002, -W * 0.26, W * 0.26, 2.8, 3.6, cyanCore, '#0284c7', false);
    }],
  ]);
}

/** Dispatch table mapping each era ID to its isometric scene builder. */
const BUILDERS = {
  steam_tank: buildSteamTank,
  steam_pacific: buildSteamPacific,
  steam_streamliner: buildSteamStreamliner,
  diesel_bulldog: buildDieselBulldog,
  diesel_hood: buildDieselHood,
  electric_crocodile: buildElectricCrocodile,
  electric_taurus: buildElectricTaurus,
  hst_shinkansen: buildHstShinkansen,
  hst_tgv: buildHstTgv,
  monorail_straddle: buildMonorailStraddle,
  maglev_transrapid: buildMaglevTransrapid,
};

/**
 * Build a deterministic isometric SVG scene for one of the 11 locomotive generations
 * at any tile-space heading angle (quantized to 16 bins = 22.5-degree steps).
 * @param {string} eraId one of TRAIN_ERA_IDS
 * @param {number} [dir=2] travel direction bit (1=N, 2=E, 4=S, 8=W)
 * @param {string} [livery='#2563eb'] '#rrggbb' company livery colour
 * @param {number|null} [angleRad=null] optional tile-space heading angle in radians
 */
export function trainEraScene(eraId, dir = 2, livery = DEFAULT_LIVERY, angleRad = null) {
  const id = Object.prototype.hasOwnProperty.call(BUILDERS, eraId) ? eraId : TRAIN_ERA_IDS[0];
  const dd = normDir(dir);
  const col = normLivery(livery);
  const rawAngle = resolveHeadingAngle(dd, angleRad);
  const bin = angleToBin(rawAngle, HEADING_STEPS);
  const ang = binToAngle(bin, HEADING_STEPS);
  const items = [];
  BUILDERS[id](items, ang, col);
  return {
    kind: 'train_era',
    eraId: id,
    dir: dd,
    bin,
    angle: ang,
    livery: col,
    w: VEH_SIZE,
    h: VEH_SIZE,
    ax: VEH_AX,
    ay: VEH_AY,
    items,
  };
}

/**
 * Export a train-era scene as a standalone SVG document.
 * @param {{w:number,h:number,ax:number,ay:number,items:object[]}} scene
 * @returns {string}
 */
export function trainEraSceneSvg(scene) {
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

/** Whether the synchronous Path2D backend is available (browser). */
export function trainEraSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/**
 * Draw a train-era scene onto a sprite canvas context (origin = tile centre).
 * Returns false when Path2D/document is unavailable.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{items:object[]}} scene
 * @returns {boolean}
 */
export function drawTrainEraScene(ctx, scene) {
  if (!trainEraSvgReady()) return false;
  const paths = new Map();
  for (const it of scene.items) {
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
  return true;
}

/** Sprite cache keyed by (eraId, headingBin, livery, scale). */
const sprites = new Map();

/** Source resolution follows camera zoom (2x normally, 4x past 2.2 device px per world px). */
function spriteScale() {
  return spritePixelScale() > 2.2 ? 4 : 2;
}

/**
 * Cached vector sprite for a multi-generation locomotive at any heading angle,
 * or null without Path2D/document.
 * @param {string} eraId one of TRAIN_ERA_IDS
 * @param {number} [dir=2] travel direction bit (1=N, 2=E, 4=S, 8=W)
 * @param {string} [livery='#2563eb'] '#rrggbb' company livery colour
 * @param {number|null} [angleRad=null] optional tile-space heading angle in radians
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorTrainEraSprite(eraId, dir = 2, livery = DEFAULT_LIVERY, angleRad = null) {
  if (!trainEraSvgReady()) return null;
  const id = Object.prototype.hasOwnProperty.call(BUILDERS, eraId) ? eraId : TRAIN_ERA_IDS[0];
  const dd = normDir(dir);
  const col = normLivery(livery);
  const bin = angleToBin(resolveHeadingAngle(dd, angleRad), HEADING_STEPS);
  const scale = spriteScale();
  const key = `${id}:b${bin}:${col}:${scale}`;
  let sp = sprites.get(key);
  if (!sp) {
    const scene = trainEraScene(id, dd, col, binToAngle(bin, HEADING_STEPS));
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawTrainEraScene(ctx, scene), scale);
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the cached train-era sprites (tests / palette change). */
export function clearTrainEraSprites() {
  sprites.clear();
}

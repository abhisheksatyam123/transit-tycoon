/**
 * SVG-authored isometric aircraft & helicopter art (render-only).
 * Every aircraft model from `config/aircraft.js` across 4 aviation generations (1940s props,
 * 1950s–70s early jets, 1980s–90s narrowbody & widebody jets, 2010s+ next-gen regional jet,
 * plus utility & executive helicopters) is described as a deterministic flat-shaded isometric
 * SVG scene in sprite space (origin = ground anchor, y up = negative) and rasterised
 * synchronously with `new Path2D(d)` into a sprite canvas (`sprites/canvas.js` makeSprite).
 *
 * Eight compass headings: `dirIdx` 0..7 = N, NE, E, SE, S, SW, W, NW.
 * Customizable airline livery colour (`livery = '#2563eb'`) tints the tailfin, fuselage
 * cheatline stripe, and modern wingtip sharklets/winglets.
 */
import { HALF_W, HALF_H } from '../../iso.js';
import { makeSprite, spritePixelScale } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';
import { angleToBin, binToAngle } from '../isoAngle.js';

/** Sprite logical dimensions & anchor (matches sprites/aircraft.js 120x120 @ 60,60). */
const SIZE = 120;
const AX = 60;
const AY = 60;

/** Default altitude lift (px) above the ground shadow anchor. */
const LIFT = 14;
/** View ray Z component in (u, v, z px) space so moving along (1, 1, VIEW_Z) keeps screen (x, y) fixed. */
const VIEW_Z = 2 * HALF_H;
/** Tile-to-height-px scale used for face shading normals. */
const NORM_S = 28;

/** Shared inks, glass, metal, and navigation-light palette. */
const DEFAULT_LIVERY = '#2563eb';
const INK = '#12171f';
const GLASS = '#1e2c3d';
const GLASS_SPEC = '#bae6fd';
const NAV_PORT = '#ef4444';
const NAV_PORT_HI = '#fca5a5';
const NAV_STBD = '#22c55e';
const NAV_STBD_HI = '#86efac';
const METAL_BRIGHT = '#d8e0e8';
const METAL_MID = '#94a3b8';
const METAL_DARK = '#475569';
const ENGINE_CORE = '#111827';
const WHITE_BODY = '#f8fafc';
const BELLY_GREY = '#cbd5e1';

/** Quarter-ellipse cubic-bezier constant. */
const K = 0.5522847498;
/** Round SVG coordinates to 0.1 px. */
const f1 = (n) => Math.round(n * 10) / 10;

/** Compass heading angles in isometric tile (u, v) space: 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW. */
const HEADING_ANGLES = [
  -3 * Math.PI / 4, // 0: N  (screen up)
  -Math.PI / 2,     // 1: NE (screen up-right)
  -Math.PI / 4,     // 2: E  (screen right)
  0,                // 3: SE (screen down-right)
  Math.PI / 4,      // 4: S  (screen down)
  Math.PI / 2,      // 5: SW (screen down-left)
  3 * Math.PI / 4,  // 6: W  (screen left)
  Math.PI,          // 7: NW (screen up-left)
];

/** Normalise heading index into 0..7. */
function normDir(dirIdx) {
  const n = Number.isFinite(dirIdx) ? (dirIdx | 0) : 2;
  return ((n % 8) + 8) % 8;
}

/** Validate a '#rrggbb' livery hex string, falling back to DEFAULT_LIVERY. */
function normLivery(livery) {
  return typeof livery === 'string' && /^#[0-9a-fA-F]{6}$/.test(livery) ? livery : DEFAULT_LIVERY;
}

/** Axis-aligned ellipse SVG path data. */
function ellipseD(cx, cy, rx, ry) {
  const kx = rx * K;
  const ky = ry * K;
  return `M${f1(cx - rx)} ${f1(cy)}`
    + `C${f1(cx - rx)} ${f1(cy - ky)} ${f1(cx - kx)} ${f1(cy - ry)} ${f1(cx)} ${f1(cy - ry)}`
    + `C${f1(cx + kx)} ${f1(cy - ry)} ${f1(cx + rx)} ${f1(cy - ky)} ${f1(cx + rx)} ${f1(cy)}`
    + `C${f1(cx + rx)} ${f1(cy + ky)} ${f1(cx + kx)} ${f1(cy + ry)} ${f1(cx)} ${f1(cy + ry)}`
    + `C${f1(cx - kx)} ${f1(cy + ry)} ${f1(cx - rx)} ${f1(cy + ky)} ${f1(cx - rx)} ${f1(cy)}Z`;
}

/** Build a closed SVG path string from screen-space [x, y] pairs. */
function polyD(pts) {
  let d = '';
  for (let i = 0; i < pts.length; i++) {
    d += (i ? 'L' : 'M') + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  }
  return d + 'Z';
}

/** Build an open SVG polyline path string from screen-space [x, y] pairs. */
function lineD(pts) {
  let d = '';
  for (let i = 0; i < pts.length; i++) {
    d += (i ? 'L' : 'M') + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  }
  return d;
}

/**
 * Create a 3D isometric aircraft frame for a compass heading `dirIdx` (0..7) or an
 * arbitrary continuous tile-space heading `angleRad` quantized to 16 smooth bins (22.5°).
 * Local coordinates: a = forward (+nose, -tail), b = starboard (+right wing, -left wing),
 * z = elevation in px above ground plane z=0.
 */
function makeFrame(dirIdx, angleRad = null) {
  const h = normDir(dirIdx);
  const hasAngle = typeof angleRad === 'number' && Number.isFinite(angleRad);
  const bin = hasAngle ? angleToBin(angleRad) : null;
  const t = hasAngle ? binToAngle(bin) : HEADING_ANGLES[h];
  const fu = Math.cos(t);
  const fv = Math.sin(t);
  // Starboard (+b) is +90 deg clockwise from forward in tile (u, v) space
  const pu = -fv;
  const pv = fu;

  /** Local [a, b, z] -> tile-space [u, v, z]. */
  const toWorld = (p) => [fu * p[0] + pu * p[1], fv * p[0] + pv * p[1], p[2]];
  /** Tile-space [u, v, z] -> sprite-space [x, y]. */
  const worldToScreen = (w) => [(w[0] - w[1]) * HALF_W, (w[0] + w[1]) * HALF_H - w[2]];
  /** Local [a, b, z] -> sprite-space [x, y]. */
  const proj = (p) => worldToScreen(toWorld(p));
  /** Horizontal camera-facing depth of local point (larger = closer to viewer). */
  const depth = (a, b) => (fu + fv) * a + (pu + pv) * b;

  return {
    h: hasAngle ? bin : h,
    bin,
    angleRad: t,
    fu, fv, pu, pv,
    toWorld, worldToScreen, proj, depth,
    /** Sign of camera-facing flank (+1 if starboard +b faces viewer, -1 if port -b faces viewer). */
    nearSide: (pu + pv) >= 0 ? 1 : -1,
    /** True if nose (+a) is closer to viewer than tail (-a). */
    noseNear: (fu + fv) >= 0,
  };
}

/** Directional isometric face lighting from outward normal in (u, v, z px) covector units. */
function isoLight(nx, ny, nz) {
  const x = nx / NORM_S;
  const y = ny / NORM_S;
  const m = Math.hypot(x, y, nz) || 1;
  const X = x / m, Y = y / m, Z = nz / m;
  return 1.12 * Math.max(0, Z) ** 2
    + 0.86 * Math.max(0, Y) ** 2
    + 0.68 * Math.max(0, X) ** 2
    + 0.96 * (Math.min(0, X) ** 2 + Math.min(0, Y) ** 2)
    + 0.52 * Math.min(0, Z) ** 2;
}

/** Push a flat polygon in local [a, b, z] coordinates (no back-face culling). */
function pushPoly(items, F, pts, fill, stroke = null, w = 0.45, opacity = null) {
  const it = { d: polyD(pts.map((p) => F.proj(p))), fill };
  if (stroke) { it.stroke = stroke; it.w = w; }
  if (opacity != null) it.opacity = opacity;
  items.push(it);
}

/** Push an open stroke polyline in local [a, b, z] coordinates. */
function pushLine(items, F, pts, stroke, w = 0.8, opacity = null) {
  const it = { d: lineD(pts.map((p) => F.proj(p))), fill: null, stroke, w, cap: 'round' };
  if (opacity != null) it.opacity = opacity;
  items.push(it);
}

/**
 * Draw a convex 3D solid in local space with back-face culling and isometric normal shading.
 * @param {object[]} items
 * @param {ReturnType<typeof makeFrame>} F
 * @param {{p:number[][], c:string}[]} faces
 * @param {{edge?:string|null, w?:number, flat?:boolean}} [opt]
 */
function pushSolid(items, F, faces, opt = {}) {
  const ws = faces.map((fc) => fc.p.map((p) => F.toWorld(p)));
  let cx = 0, cy = 0, cz = 0, n = 0;
  for (const w of ws) for (const q of w) { cx += q[0]; cy += q[1]; cz += q[2]; n++; }
  if (!n) return;
  cx /= n; cy /= n; cz /= n;

  const visible = [];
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
    if (nx * (mx - cx) + ny * (my - cy) + nz * (mz - cz) < 0) {
      nx = -nx; ny = -ny; nz = -nz;
    }
    if (nx + ny + nz * VIEW_Z <= 1e-7) return;
    const c = faces[i].c;
    const fill = opt.flat ? c : shade(c, isoLight(nx, ny, nz));
    const edge = opt.edge === null ? null : (opt.edge || shade(c, 0.54));
    visible.push({
      depth: mx + my + mz / VIEW_Z,
      d: polyD(w.map((q) => F.worldToScreen(q))),
      fill,
      stroke: edge,
      w: opt.w != null ? opt.w : 0.42,
    });
  });
  visible.sort((a, b) => a.depth - b.depth);
  for (const v of visible) {
    const it = { d: v.d, fill: v.fill };
    if (v.stroke) { it.stroke = v.stroke; it.w = v.w; }
    items.push(it);
  }
}

/** Build an elliptical cross-section ring of `n` points `[b, z]` centred at `(bc, zc)`. */
function ellRing(bc, zc, rb, rz, n = 8) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const ang = ((i + 0.5) / n) * Math.PI * 2;
    pts.push([bc + Math.cos(ang) * rb, zc + Math.sin(ang) * rz]);
  }
  return pts;
}

/**
 * Loft a convex tube between two rings at `a0` and `a1`.
 * Optional `bellyCol` colours the lower half of the ring for two-tone fuselages.
 */
function pushLoft(items, F, a0, r0, a1, r1, col, opt = {}) {
  const n = r0.length;
  const faces = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const zMid = (r0[i][1] + r0[j][1] + r1[i][1] + r1[j][1]) * 0.25;
    const fc = (opt.bellyCol && zMid < opt.bellyZ) ? opt.bellyCol : col;
    faces.push({
      p: [[a0, r0[i][0], r0[i][1]], [a1, r1[i][0], r1[i][1]], [a1, r1[j][0], r1[j][1]], [a0, r0[j][0], r0[j][1]]],
      c: fc,
    });
  }
  if (opt.cap0 !== false) faces.push({ p: r0.map((q) => [a0, q[0], q[1]]), c: opt.cap0 || col });
  if (opt.cap1 !== false) faces.push({ p: r1.map((q) => [a1, q[0], q[1]]), c: opt.cap1 || col });
  pushSolid(items, F, faces, opt);
}

/** Build a multi-station lofted fuselage/pod ordered back-to-front along `a`. */
function pushTubeStations(items, F, stations, col, opt = {}) {
  const segs = [];
  for (let i = 0; i < stations.length - 1; i++) {
    const s0 = stations[i];
    const s1 = stations[i + 1];
    const aMid = (s0.a + s1.a) * 0.5;
    segs.push({
      depth: F.depth(aMid, s0.bc || 0),
      draw: () => pushLoft(items, F, s0.a, s0.ring, s1.a, s1.ring, s0.col || col, {
        ...opt,
        cap0: i === 0 ? (opt.cap0 != null ? opt.cap0 : col) : false,
        cap1: i === stations.length - 2 ? (opt.cap1 != null ? opt.cap1 : col) : false,
      }),
    });
  }
  segs.sort((x, y) => x.depth - y.depth);
  for (const s of segs) s.draw();
}

/** Extruded airfoil/wing or fin slab between two 2D polygons at z0 and z1 (or general prism). */
function pushPrism(items, F, botPts, topPts, col, opt = {}) {
  const n = botPts.length;
  const faces = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push({ p: [botPts[i], botPts[j], topPts[j], topPts[i]], c: opt.side || col });
  }
  faces.push({ p: botPts, c: opt.bot || shade(col, 0.78) });
  faces.push({ p: topPts, c: opt.top || col });
  pushSolid(items, F, faces, opt);
}

/** Sort drawing tasks `[depth, fn]` far-to-near and execute them. */
function drawOrdered(tasks) {
  tasks.sort((x, y) => x[0] - y[0]);
  for (const t of tasks) t[1]();
}

/** Soft two-pass elliptical altitude/ground shadow offset below the lifted aircraft. */
function drawGroundShadow(items, F, rxTiles, ryTiles, yOff = 4.5) {
  // Compute elliptical axes in screen space aligned loosely with the heading footprint
  const [nx, ny] = F.proj([rxTiles, 0, 0]);
  const [wx, wy] = F.proj([0, ryTiles, 0]);
  const rx = Math.max(10, Math.hypot(nx, wx) * 0.88);
  const ry = Math.max(5.5, Math.hypot(ny, wy) * 0.78);
  const cx = 2.0;
  const cy = yOff;
  items.push({ d: ellipseD(cx, cy + 1.2, rx * 1.04, ry * 1.04), fill: 'rgba(12,18,28,0.13)' });
  items.push({ d: ellipseD(cx, cy, rx * 0.76, ry * 0.76), fill: 'rgba(12,18,28,0.17)' });
}

/** Wingtip navigation light (red on port -b, green on starboard +b) with bright core. */
function drawNavLight(items, F, a, b, z, isStarboard) {
  const [x, y] = F.proj([a, b, z]);
  const outer = isStarboard ? NAV_STBD : NAV_PORT;
  const inner = isStarboard ? NAV_STBD_HI : NAV_PORT_HI;
  items.push({ d: ellipseD(x, y, 2.0, 1.5), fill: outer, opacity: 0.35 });
  items.push({ d: ellipseD(x, y, 1.25, 1.0), fill: outer, stroke: shade(outer, 0.55), w: 0.3 });
  items.push({ d: ellipseD(x - 0.25, y - 0.25, 0.5, 0.4), fill: inner });
}

/** Spinning propeller disc (translucent blur ellipse + crisp spinning blade strokes). */
function drawPropDisc(items, F, a, b, z, rSpan, rZ) {
  const pts = [];
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    pts.push([a, b + Math.cos(ang) * rSpan, z + Math.sin(ang) * rZ]);
  }
  pushPoly(items, F, pts, 'rgba(203,213,225,0.34)', 'rgba(51,65,85,0.45)', 0.45);
  pushLine(items, F, [[a, b - rSpan * 0.85, z], [a, b + rSpan * 0.85, z]], 'rgba(241,245,249,0.72)', 0.85);
  pushLine(items, F, [[a, b, z - rZ * 0.85], [a, b, z + rZ * 0.85]], 'rgba(148,163,184,0.65)', 0.75);
  const [hx, hy] = F.proj([a + 0.01, b, z]);
  items.push({ d: ellipseD(hx, hy, 1.2, 1.0), fill: METAL_DARK, stroke: INK, w: 0.35 });
}

/** Underwing or wing-mounted engine nacelle (prop radial or modern high-bypass turbofan). */
function drawWingEngine(items, F, spec, a, b, z, livery) {
  const isProp = spec.engineType === 'prop';
  const r = spec.engR;
  const rz = spec.engRz;
  const len = spec.engLen;
  const cowling = isProp ? METAL_DARK : (spec.engColor || WHITE_BODY);
  const rearCol = METAL_DARK;

  // Pylon connecting engine to wing underside for underwing turbofans
  if (!isProp) {
    const pyBot = z + rz * 0.65;
    const pyTop = spec.wingZ;
    const pBot = [[a - len * 0.25, b - r * 0.3, pyBot], [a + len * 0.35, b - r * 0.3, pyBot], [a + len * 0.35, b + r * 0.3, pyBot], [a - len * 0.25, b + r * 0.3, pyBot]];
    const pTop = [[a - len * 0.45, b - r * 0.26, pyTop], [a + len * 0.15, b - r * 0.26, pyTop], [a + len * 0.15, b + r * 0.26, pyTop], [a - len * 0.45, b + r * 0.26, pyTop]];
    pushPrism(items, F, pBot, pTop, METAL_MID, { w: 0.32 });
  }

  const stations = isProp
    ? [
      { a: a - len * 0.55, bc: b, ring: ellRing(b, z, r * 0.65, rz * 0.65, 8), col: METAL_MID },
      { a: a + len * 0.35, bc: b, ring: ellRing(b, z, r, rz, 8), col: cowling },
      { a: a + len * 0.52, bc: b, ring: ellRing(b, z, r * 0.85, rz * 0.85, 8), col: cowling },
    ]
    : [
      { a: a - len * 0.58, bc: b, ring: ellRing(b, z, r * 0.58, rz * 0.58, 8), col: rearCol },
      { a: a - len * 0.22, bc: b, ring: ellRing(b, z, r * 0.92, rz * 0.92, 8), col: cowling },
      { a: a + len * 0.42, bc: b, ring: ellRing(b, z, r, rz, 8), col: cowling },
      { a: a + len * 0.54, bc: b, ring: ellRing(b, z, r * 0.96, rz * 0.96, 8), col: METAL_BRIGHT },
    ];

  const drawBody = () => {
    pushTubeStations(items, F, stations, cowling, {
      cap0: ENGINE_CORE,
      cap1: ENGINE_CORE,
      w: 0.35,
    });
    if (!isProp && F.noseNear) {
      const [ix, iy] = F.proj([a + len * 0.54, b, z]);
      const rx = Math.max(1.2, r * HALF_W * 0.85);
      const ry = Math.max(1.0, rz * 0.85);
      items.push({ d: ellipseD(ix, iy, rx, ry), fill: null, stroke: METAL_BRIGHT, w: 0.65 });
      items.push({ d: ellipseD(ix, iy, 0.7, 0.6), fill: WHITE_BODY });
    }
    // Livery accent stripe on modern turbofan cowlings
    if (!isProp && spec.gen >= 3) {
      const sgn = F.nearSide;
      pushPoly(items, F, [
        [a - len * 0.18, b + sgn * (r + 0.002), z - rz * 0.2],
        [a + len * 0.34, b + sgn * (r + 0.002), z - rz * 0.2],
        [a + len * 0.34, b + sgn * (r + 0.002), z + rz * 0.25],
        [a - len * 0.18, b + sgn * (r + 0.002), z + rz * 0.25],
      ], livery, null);
    }
  };

  if (isProp) {
    const propA = a + len * 0.58;
    const tasks = [
      [F.depth(a, b), drawBody],
      [F.depth(propA, b), () => drawPropDisc(items, F, propA, b, z, spec.propR, spec.propRz)],
    ];
    drawOrdered(tasks);
  } else {
    drawBody();
  }
}

/** Wing-root buried turbojet intake & exhaust pod (Tu-104 signature). */
function drawWingRootJet(items, F, spec, s, livery) {
  const bIn = s * (spec.rb * 0.72);
  const bOut = s * (spec.rb * 1.48);
  const z0 = spec.wingZ - 1.1;
  const z1 = spec.wingZ + 2.2;
  const a0 = -spec.L * 0.16;
  const a1 = spec.L * 0.16;
  const bot = [[a0, bIn, z0], [a1, bIn, z0], [a1, bOut, z0], [a0, bOut, z0]];
  const top = [[a0, bIn, z1], [a1, bIn, z1], [a1, bOut, z1], [a0, bOut, z1]];
  pushPrism(items, F, bot, top, METAL_BRIGHT, { top: WHITE_BODY, w: 0.38 });
  // Dark intake face on forward end when visible
  if (F.noseNear) {
    pushPoly(items, F, [
      [a1 + 0.004, bIn + s * 0.008, z0 + 0.35],
      [a1 + 0.004, bOut - s * 0.008, z0 + 0.35],
      [a1 + 0.004, bOut - s * 0.008, z1 - 0.35],
      [a1 + 0.004, bIn + s * 0.008, z1 - 0.35],
    ], ENGINE_CORE, METAL_DARK, 0.3);
  } else {
    pushPoly(items, F, [
      [a0 - 0.004, bIn + s * 0.01, z0 + 0.45],
      [a0 - 0.004, bOut - s * 0.01, z0 + 0.45],
      [a0 - 0.004, bOut - s * 0.01, z1 - 0.45],
      [a0 - 0.004, bIn + s * 0.01, z1 - 0.45],
    ], '#1f2937', METAL_DARK, 0.3);
  }
  void livery;
}

/** Rear fuselage-mounted twin turbojet pod (Tu-134 signature). */
function drawRearJetPod(items, F, spec, s, livery) {
  const b = s * (spec.rb * 1.25);
  const aC = -spec.L * 0.3;
  const z = spec.zc + 0.8;
  const r = spec.engR;
  const rz = spec.engRz;
  const len = spec.engLen;
  // Stub pylon to fuselage
  const pBot = [[aC - len * 0.25, s * spec.rb * 0.5, z - 0.7], [aC + len * 0.25, s * spec.rb * 0.5, z - 0.7], [aC + len * 0.25, b, z - 0.7], [aC - len * 0.25, b, z - 0.7]];
  const pTop = [[aC - len * 0.25, s * spec.rb * 0.5, z + 0.7], [aC + len * 0.25, s * spec.rb * 0.5, z + 0.7], [aC + len * 0.25, b, z + 0.7], [aC - len * 0.25, b, z + 0.7]];
  pushPrism(items, F, pBot, pTop, METAL_MID, { w: 0.3 });

  const stations = [
    { a: aC - len * 0.52, bc: b, ring: ellRing(b, z, r * 0.68, rz * 0.68, 8), col: METAL_DARK },
    { a: aC + len * 0.42, bc: b, ring: ellRing(b, z, r, rz, 8), col: METAL_BRIGHT },
    { a: aC + len * 0.54, bc: b, ring: ellRing(b, z, r * 0.9, rz * 0.9, 8), col: livery },
  ];
  pushTubeStations(items, F, stations, METAL_BRIGHT, { cap0: ENGINE_CORE, cap1: ENGINE_CORE, w: 0.34 });
}

/** Draw one wing side (`s = +1` starboard, `-1` port) with optional sharklet/winglet/raked tip & nav light. */
function drawWingSide(items, F, spec, s, livery) {
  const L = spec.L;
  const halfS = spec.S * 0.5;
  const aRootLead = L * spec.wingLead;
  const aRootTrail = aRootLead - L * spec.chordRoot;
  const aTipLead = aRootLead - spec.sweep;
  const aTipTrail = aTipLead - L * spec.chordTip;
  const bRoot = s * (spec.rb * 0.68);
  const bTip = s * halfS;
  const zR = spec.wingZ;
  const zT = spec.wingZ + (spec.dihedral || 1.2);
  const thickR = spec.wingThick || 1.5;
  const thickT = thickR * 0.52;

  const wingCol = spec.wingColor || METAL_BRIGHT;
  const bot = [
    [aRootLead, bRoot, zR],
    [aTipLead, bTip, zT],
    [aTipTrail, bTip, zT],
    [aRootTrail, bRoot, zR],
  ];
  const top = [
    [aRootLead, bRoot, zR + thickR],
    [aTipLead, bTip, zT + thickT],
    [aTipTrail, bTip, zT + thickT],
    [aRootTrail, bRoot, zR + thickR],
  ];

  // Wing-mounted engines on this side
  const wingEngines = () => {
    if (spec.engineMount === 'wing') {
      for (let k = 0; k < spec.nEng; k++) {
        const frac = spec.nEng === 2 ? (k === 0 ? 0.34 : 0.64) : 0.38;
        const eb = s * (spec.rb * 0.8 + (halfS - spec.rb * 0.8) * frac);
        const ea = aRootLead + (aTipLead - aRootLead) * frac + (spec.engFwd || 0.04);
        const ez = spec.engineType === 'prop' ? (zR + (zT - zR) * frac + 0.3) : (zR + (zT - zR) * frac - spec.engRz * 0.95);
        drawWingEngine(items, F, spec, ea, eb, ez, livery);
      }
    } else if (spec.engineMount === 'root') {
      drawWingRootJet(items, F, spec, s, livery);
    }
  };

  const wingSlab = () => {
    pushPrism(items, F, bot, top, wingCol, {
      top: shade(wingCol, 1.08),
      edge: shade(wingCol, 0.56),
      w: 0.4,
    });
    // Subtle flap/aileron panel line on wing upper surface
    pushLine(items, F, [
      [aRootTrail + L * 0.045, bRoot + s * 0.02, zR + thickR + 0.08],
      [aTipTrail + L * 0.025, bTip - s * 0.03, zT + thickT + 0.08],
    ], shade(wingCol, 0.65), 0.38);
    // Leading-edge metallic strip + flap-track fairings on swept-wing jets
    if (spec.engineType === 'jet' || spec.sweep >= 0.08) {
      pushLine(items, F, [
        [aRootLead, bRoot + s * 0.01, zR + thickR + 0.06],
        [aTipLead, bTip - s * 0.01, zT + thickT + 0.06],
      ], '#f1f5f9', 0.78, 0.85);
      for (const frac of [0.28, 0.54, 0.76]) {
        const fa = aRootTrail + (aTipTrail - aRootTrail) * frac;
        const fb = bRoot + (bTip - bRoot) * frac;
        const fz = zR + (zT - zR) * frac + 0.25;
        pushLine(items, F, [[fa + L * 0.015, fb, fz], [fa - L * 0.032, fb, fz - 0.15]], METAL_DARK, 1.05);
      }
    }

    // Wingtip feature: raked tip (B777), sharklet (A320), or canted winglet (SSJ-100)
    if (spec.wingtip === 'raked') {
      const bExt = s * (halfS + 0.065);
      const aExtLead = aTipLead - 0.075;
      const aExtTrail = aTipTrail - 0.045;
      const zExt = zT + 0.6;
      pushPrism(items, F,
        [[aTipLead, bTip, zT], [aExtLead, bExt, zExt], [aExtTrail, bExt, zExt], [aTipTrail, bTip, zT]],
        [[aTipLead, bTip, zT + thickT], [aExtLead, bExt, zExt + 0.45], [aExtTrail, bExt, zExt + 0.45], [aTipTrail, bTip, zT + thickT]],
        wingCol, { top: shade(wingCol, 1.1), w: 0.36 });
      drawNavLight(items, F, aExtLead, bExt, zExt + 0.3, s > 0);
    } else if (spec.wingtip === 'sharklet' || spec.wingtip === 'winglet') {
      const hTip = spec.wingtip === 'sharklet' ? 4.4 : 3.4;
      const bOut = bTip + s * 0.018;
      const tipCol = livery;
      pushPoly(items, F, [
        [aTipLead, bTip, zT + thickT * 0.5],
        [aTipLead - L * 0.045, bOut, zT + hTip],
        [aTipTrail - L * 0.02, bOut, zT + hTip],
        [aTipTrail, bTip, zT + thickT * 0.5],
      ], tipCol, shade(tipCol, 0.52), 0.38);
      drawNavLight(items, F, aTipLead, bTip, zT + thickT * 0.7, s > 0);
    } else {
      drawNavLight(items, F, aTipLead, bTip, zT + thickT * 0.7, s > 0);
    }
  };

  // Underwing turbofans sit below the wing (draw before wing); prop nacelles sit inline/forward (order by depth)
  if (spec.engineMount === 'wing' && spec.engineType === 'jet') {
    wingEngines();
    wingSlab();
  } else {
    wingSlab();
    wingEngines();
  }
}

/** Draw horizontal stabilizer half (`s = +1` starboard, `-1` port). */
function drawHorizTailSide(items, F, spec, s, zStab, spanMult = 1.0) {
  const L = spec.L;
  const halfS = spec.S * 0.21 * spanMult;
  const aRootLead = -L * (spec.tTail ? 0.42 : 0.34);
  const aRootTrail = -L * (spec.tTail ? 0.52 : 0.47);
  const sweep = spec.sweep * 0.55;
  const bRoot = s * (spec.tTail ? 0.01 : spec.rb * 0.36);
  const bTip = s * halfS;
  const zT = zStab + 0.5;
  const col = spec.wingColor || METAL_BRIGHT;
  pushPrism(items, F,
    [[aRootLead, bRoot, zStab], [aRootLead - sweep, bTip, zT], [aRootTrail - sweep * 0.7, bTip, zT], [aRootTrail, bRoot, zStab]],
    [[aRootLead, bRoot, zStab + 0.9], [aRootLead - sweep, bTip, zT + 0.55], [aRootTrail - sweep * 0.7, bTip, zT + 0.55], [aRootTrail, bRoot, zStab + 0.9]],
    col, { top: shade(col, 1.08), w: 0.35 });
}

/** Draw the vertical tailfin with livery fill, accent logo stripe, and optional rounded vintage top. */
function drawVerticalFin(items, F, spec, livery) {
  const L = spec.L;
  const zBase = spec.zc + spec.rz * 0.55;
  const zTop = zBase + spec.finH;
  const aLeadBot = -L * 0.26;
  const aTrailBot = -L * 0.49;
  const aLeadTop = -L * (spec.roundedFin ? 0.38 : 0.44);
  const aTrailTop = -L * (spec.roundedFin ? 0.48 : 0.53);
  const t = 0.008;

  // Build thin 3D fin prism so both left & right headings shade cleanly
  const finColor = spec.vintageFin ? METAL_BRIGHT : livery;
  const outline = spec.roundedFin
    ? [
      [aLeadBot, zBase],
      [aLeadBot - L * 0.06, zBase + spec.finH * 0.62],
      [aLeadTop, zTop],
      [(aLeadTop + aTrailTop) * 0.5, zTop + 1.0],
      [aTrailTop, zTop - 0.5],
      [aTrailBot, zBase],
    ]
    : [
      [aLeadBot, zBase],
      [aLeadTop, zTop],
      [aTrailTop, zTop],
      [aTrailBot, zBase],
    ];

  const leftPts = outline.map(([a, z]) => [a, -t, z]);
  const rightPts = outline.map(([a, z]) => [a, t, z]);
  pushPrism(items, F, leftPts, rightPts, finColor, {
    side: shade(finColor, 0.95),
    bot: shade(finColor, 0.85),
    top: shade(finColor, 1.04),
    edge: shade(finColor, 0.5),
    w: 0.42,
  });

  // Livery band / logo stripe on the camera-facing side of the tailfin
  const s = F.nearSide;
  const bDecal = s * (t + 0.002);
  if (spec.vintageFin) {
    // Retro horizontal livery stripe across polished aluminum fin
    pushPoly(items, F, [
      [aLeadBot - L * 0.05, bDecal, zBase + spec.finH * 0.42],
      [aTrailBot + L * 0.01, bDecal, zBase + spec.finH * 0.42],
      [aTrailBot + L * 0.01, bDecal, zBase + spec.finH * 0.68],
      [aLeadBot - L * 0.07, bDecal, zBase + spec.finH * 0.68],
    ], livery, null);
  } else {
    // Crisp white/bright airline tail emblem chevron
    const zM0 = zBase + spec.finH * 0.34;
    const zM1 = zBase + spec.finH * 0.62;
    pushPoly(items, F, [
      [aLeadBot - L * 0.08, bDecal, zM0],
      [aTrailBot + L * 0.02, bDecal, zM0 + 1.4],
      [aTrailBot + L * 0.02, bDecal, zM1 + 1.4],
      [aLeadBot - L * 0.12, bDecal, zM1],
    ], '#f8fafc', null, 0, 0.88);
  }
}

/** Draw fixed-wing fuselage with nose cone, cockpit glass + specular, cabin windows, and livery cheatline. */
function drawFuselage(items, F, spec, livery) {
  const L = spec.L;
  const rb = spec.rb;
  const rz = spec.rz;
  const zc = spec.zc;
  const bodyCol = spec.bodyColor || WHITE_BODY;
  const bellyCol = spec.bellyColor || BELLY_GREY;

  const stations = [
    { a: -L * 0.50, ring: ellRing(0, zc + rz * 0.28, rb * 0.18, rz * 0.22, 8), col: bodyCol },
    { a: -L * 0.34, ring: ellRing(0, zc + rz * 0.10, rb * 0.72, rz * 0.74, 8), col: bodyCol },
    { a: -L * 0.12, ring: ellRing(0, zc, rb, rz, 8), col: bodyCol },
    { a: L * 0.28, ring: ellRing(0, zc, rb, rz, 8), col: bodyCol },
    { a: L * 0.42, ring: ellRing(0, zc - rz * 0.08, rb * 0.66, rz * 0.66, 8), col: bodyCol },
    { a: L * 0.50, ring: ellRing(0, zc - rz * 0.22, rb * 0.20, rz * 0.22, 8), col: spec.radome ? '#1e293b' : (spec.glassNose ? GLASS : bodyCol) },
  ];

  pushTubeStations(items, F, stations, bodyCol, {
    bellyCol,
    bellyZ: zc - rz * 0.15,
    cap0: METAL_DARK,
    cap1: spec.radome ? '#111827' : (spec.glassNose ? GLASS : shade(bodyCol, 0.92)),
    w: 0.38,
  });

  // Airline livery cheatline stripe along the camera-facing flank
  const s = F.nearSide;
  const bSide = s * (rb + 0.004);
  const stripeZ0 = zc - rz * 0.18;
  const stripeZ1 = zc + rz * 0.12;
  pushPoly(items, F, [
    [-L * 0.33, bSide * 0.76, stripeZ0 + 0.2],
    [-L * 0.12, bSide, stripeZ0],
    [L * 0.28, bSide, stripeZ0],
    [L * 0.41, bSide * 0.70, stripeZ0 - 0.1],
    [L * 0.41, bSide * 0.70, stripeZ1 - 0.1],
    [L * 0.28, bSide, stripeZ1],
    [-L * 0.12, bSide, stripeZ1],
    [-L * 0.33, bSide * 0.76, stripeZ1 + 0.2],
  ], livery, null);

  // Soft dorsal fuselage specular line + cabin door outlines
  pushLine(items, F, [[-L * 0.28, 0, zc + rz * 0.98], [L * 0.32, 0, zc + rz * 0.98]], '#f8fafc', spec.polished ? 1.1 : 0.85, spec.polished ? 0.65 : 0.42);
  const doorCol = shade(bodyCol, 0.62);
  for (const da of [-L * 0.25, L * 0.27]) {
    pushPoly(items, F, [
      [da - L * 0.014, bSide, zc - rz * 0.15],
      [da + L * 0.014, bSide, zc - rz * 0.15],
      [da + L * 0.014, bSide, zc + rz * 0.56],
      [da - L * 0.014, bSide, zc + rz * 0.56],
    ], null, doorCol, 0.42);
  }

  // Cabin window row on the camera-facing flank
  const nWin = spec.nWindows || 7;
  const wA0 = -L * 0.22;
  const wA1 = L * 0.26;
  const step = (wA1 - wA0) / nWin;
  const wz0 = zc + rz * 0.22;
  const wz1 = zc + rz * 0.52;
  for (let i = 0; i < nWin; i++) {
    const a0 = wA0 + i * step + step * 0.22;
    const a1 = wA0 + (i + 1) * step - step * 0.22;
    pushPoly(items, F, [
      [a0, bSide, wz0],
      [a1, bSide, wz0],
      [a1, bSide, wz1],
      [a0, bSide, wz1],
    ], GLASS, null);
  }

  // Cockpit windshield wrap + specular highlight glint
  const ca0 = L * 0.30;
  const ca1 = L * 0.41;
  const cz0 = zc + rz * 0.12;
  const cz1 = zc + rz * 0.66;
  // Upper front windshield arch
  pushPoly(items, F, [
    [ca0, -rb * 0.68, cz1],
    [ca1, -rb * 0.46, cz0],
    [ca1 + L * 0.02, 0, cz0 - 0.15],
    [ca1, rb * 0.46, cz0],
    [ca0, rb * 0.68, cz1],
    [ca0 + L * 0.03, 0, cz1 + 0.35],
  ], GLASS, INK, 0.36);

  // Specular highlight across cockpit glass
  pushLine(items, F, [
    [ca0 + L * 0.025, -rb * 0.38, cz1 - 0.15],
    [ca1 - L * 0.015, rb * 0.22, cz0 + 0.55],
  ], GLASS_SPEC, 0.85, 0.88);

  // Glass navigator nose cone glint (Tu-104 / Tu-134 signature)
  if (spec.glassNose) {
    const na0 = L * 0.44;
    const na1 = L * 0.505;
    pushPoly(items, F, [
      [na0, -rb * 0.36, zc - rz * 0.28],
      [na1, 0, zc - rz * 0.24],
      [na0, rb * 0.36, zc - rz * 0.28],
      [na0, 0, zc + rz * 0.26],
    ], GLASS, INK, 0.3);
    pushLine(items, F, [
      [na0 + 0.008, -rb * 0.14, zc + rz * 0.06],
      [na1 - 0.008, rb * 0.08, zc - rz * 0.14],
    ], GLASS_SPEC, 0.7, 0.85);
  }
}

/** Build a complete fixed-wing aircraft scene (Gen 1–4). */
function buildFixedWing(items, F, spec, livery) {
  // 1. Soft elliptical ground/altitude shadow
  drawGroundShadow(items, F, spec.L * 0.56, spec.S * 0.48, 5.5);

  const farS = -F.nearSide;
  const nearS = F.nearSide;

  // 2. Depth-sorted major assemblies
  const tasks = [];

  // Far wing + far horizontal tail + far rear engine (if Tu-134)
  tasks.push([F.depth(0, farS * spec.S * 0.28), () => drawWingSide(items, F, spec, farS, livery)]);
  if (!spec.tTail) {
    tasks.push([F.depth(-spec.L * 0.40, farS * spec.S * 0.12), () => drawHorizTailSide(items, F, spec, farS, spec.zc + 0.3)]);
  }
  if (spec.engineMount === 'rear') {
    tasks.push([F.depth(-spec.L * 0.30, farS * spec.rb * 1.25), () => drawRearJetPod(items, F, spec, farS, livery)]);
  }

  // Fuselage (centre)
  tasks.push([F.depth(0, 0), () => drawFuselage(items, F, spec, livery)]);

  // Vertical tailfin (+ T-tail horizontal stabilizer on top if Tu-134)
  tasks.push([F.depth(-spec.L * 0.38, 0) + 0.02, () => {
    drawVerticalFin(items, F, spec, livery);
    if (spec.tTail) {
      const zTop = spec.zc + spec.rz * 0.55 + spec.finH - 0.6;
      drawHorizTailSide(items, F, spec, farS, zTop, 0.92);
      drawHorizTailSide(items, F, spec, nearS, zTop, 0.92);
    }
  }]);

  // Near rear engine (if Tu-134)
  if (spec.engineMount === 'rear') {
    tasks.push([F.depth(-spec.L * 0.30, nearS * spec.rb * 1.25), () => drawRearJetPod(items, F, spec, nearS, livery)]);
  }

  // Near horizontal tail (for conventional tail)
  if (!spec.tTail) {
    tasks.push([F.depth(-spec.L * 0.40, nearS * spec.S * 0.12), () => drawHorizTailSide(items, F, spec, nearS, spec.zc + 0.3)]);
  }

  // Near wing
  tasks.push([F.depth(0, nearS * spec.S * 0.28), () => drawWingSide(items, F, spec, nearS, livery)]);

  drawOrdered(tasks);
}

/** Draw one helicopter landing skid assembly (`s = +1` starboard, `-1` port). */
function drawHeliSkid(items, F, spec, s) {
  const b = s * (spec.rb * 1.18);
  const zSkid = LIFT - 4.2;
  const zCab = spec.zc - spec.rz * 0.65;
  const a0 = -spec.L * 0.18;
  const a1 = spec.L * 0.24;
  pushLine(items, F, [[a0, b, zSkid], [a1, b, zSkid], [a1 + 0.04, b, zSkid + 1.2]], METAL_DARK, 1.35);
  pushLine(items, F, [[a0 + 0.06, b, zSkid], [a0 + 0.04, s * spec.rb * 0.65, zCab]], METAL_DARK, 0.95);
  pushLine(items, F, [[a1 - 0.06, b, zSkid], [a1 - 0.08, s * spec.rb * 0.65, zCab]], METAL_DARK, 0.95);
}

/** Build a complete helicopter scene (`ac_tricario` utility / `ac_guru_x2` sleek executive). */
function buildHelicopter(items, F, spec, livery) {
  const L = spec.L;
  const rb = spec.rb;
  const rz = spec.rz;
  const zc = spec.zc;
  const sleek = !!spec.sleek;
  const farS = -F.nearSide;
  const nearS = F.nearSide;

  // 1. Soft elliptical ground/altitude shadow (rotor + cabin footprint)
  drawGroundShadow(items, F, spec.rotor * 0.85, spec.rotor * 0.72, 6.0);

  // 2. Far landing skid
  drawHeliSkid(items, F, spec, farS);

  // 3. Tail boom + tail rotor / fenestron assembly
  const drawTail = () => {
    const boomStations = [
      { a: -L * 0.58, ring: ellRing(0, zc + 1.6, rb * 0.18, rz * 0.22, 6), col: livery },
      { a: -L * 0.14, ring: ellRing(0, zc + 0.8, rb * 0.42, rz * 0.48, 6), col: spec.bodyColor },
    ];
    pushTubeStations(items, F, boomStations, spec.bodyColor, { cap0: livery, cap1: false, w: 0.36 });

    // Small horizontal tailplane finlets on boom
    for (const s of [farS, nearS]) {
      const a0 = -L * 0.44, a1 = -L * 0.52;
      pushPoly(items, F, [
        [a0, s * 0.02, zc + 1.5],
        [a0 - 0.02, s * 0.13, zc + 1.5],
        [a1 - 0.02, s * 0.13, zc + 1.5],
        [a1, s * 0.02, zc + 1.5],
      ], livery, shade(livery, 0.52), 0.34);
    }

    if (sleek) {
      // Sleek shrouded fenestron tailfin (Guru X2 signature)
      const t = 0.01;
      const fin = [
        [-L * 0.50, zc + 1.0],
        [-L * 0.56, zc + 9.2],
        [-L * 0.65, zc + 9.2],
        [-L * 0.62, zc + 0.8],
      ];
      pushPrism(items, F, fin.map(([a, z]) => [a, -t, z]), fin.map(([a, z]) => [a, t, z]), livery, { w: 0.38 });
      // Shrouded duct circle on near side of tailfin
      const [fx, fy] = F.proj([-L * 0.58, nearS * 0.015, zc + 3.4]);
      items.push({ d: ellipseD(fx, fy, 2.6, 2.6), fill: '#0f172a', stroke: METAL_BRIGHT, w: 0.65 });
      items.push({ d: ellipseD(fx, fy, 1.8, 1.8), fill: 'rgba(148,163,184,0.45)' });
      items.push({ d: ellipseD(fx, fy, 0.7, 0.7), fill: METAL_BRIGHT });
    } else {
      // Classic utility vertical tailfin + exposed spinning tail rotor disc (Tricario Mi-8/Bell)
      const t = 0.008;
      const fin = [
        [-L * 0.50, zc + 1.4],
        [-L * 0.56, zc + 8.4],
        [-L * 0.63, zc + 8.0],
        [-L * 0.59, zc + 1.4],
      ];
      pushPrism(items, F, fin.map(([a, z]) => [a, -t, z]), fin.map(([a, z]) => [a, t, z]), livery, { w: 0.38 });
      const trA = -L * 0.58;
      const trB = nearS * 0.045;
      const trZ = zc + 6.4;
      const disc = [];
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        disc.push([trA + Math.cos(ang) * 0.085, trB, trZ + Math.sin(ang) * 3.4]);
      }
      pushPoly(items, F, disc, 'rgba(203,213,225,0.4)', 'rgba(51,65,85,0.5)', 0.4);
      pushLine(items, F, [[trA - 0.07, trB, trZ], [trA + 0.07, trB, trZ]], '#e2e8f0', 0.75);
    }
  };

  // 4. Main helicopter cabin + cockpit glass + side windows + livery stripe + dorsal turbine fairing
  const drawCabin = () => {
    const stations = sleek
      ? [
        { a: -L * 0.18, ring: ellRing(0, zc + 0.3, rb * 0.78, rz * 0.78, 8), col: spec.bodyColor },
        { a: L * 0.16, ring: ellRing(0, zc, rb, rz, 8), col: spec.bodyColor },
        { a: L * 0.34, ring: ellRing(0, zc - 0.8, rb * 0.68, rz * 0.66, 8), col: spec.bodyColor },
        { a: L * 0.44, ring: ellRing(0, zc - 1.6, rb * 0.24, rz * 0.26, 8), col: livery },
      ]
      : [
        { a: -L * 0.20, ring: ellRing(0, zc, rb * 0.84, rz * 0.84, 8), col: spec.bodyColor },
        { a: L * 0.20, ring: ellRing(0, zc, rb, rz, 8), col: spec.bodyColor },
        { a: L * 0.33, ring: ellRing(0, zc - 0.4, rb * 0.82, rz * 0.82, 8), col: spec.bodyColor },
        { a: L * 0.40, ring: ellRing(0, zc - 0.8, rb * 0.42, rz * 0.45, 8), col: spec.bodyColor },
      ];

    pushTubeStations(items, F, stations, spec.bodyColor, {
      bellyCol: sleek ? shade(livery, 0.78) : METAL_MID,
      bellyZ: zc - rz * 0.25,
      cap0: shade(spec.bodyColor, 0.82),
      cap1: sleek ? livery : shade(spec.bodyColor, 0.92),
      w: 0.4,
    });

    // Dorsal twin-turbine engine housing atop cabin
    const eBot = [
      [-L * 0.14, -rb * 0.56, zc + rz * 0.72],
      [L * 0.12, -rb * 0.56, zc + rz * 0.72],
      [L * 0.12, rb * 0.56, zc + rz * 0.72],
      [-L * 0.14, rb * 0.56, zc + rz * 0.72],
    ];
    const eTop = [
      [-L * 0.12, -rb * 0.44, zc + rz * 1.18],
      [L * 0.08, -rb * 0.44, zc + rz * 1.18],
      [L * 0.08, rb * 0.44, zc + rz * 1.18],
      [-L * 0.12, rb * 0.44, zc + rz * 1.18],
    ];
    pushPrism(items, F, eBot, eTop, sleek ? livery : METAL_MID, { w: 0.36 });

    // Livery stripe on camera-facing flank
    const bSide = nearS * (rb + 0.004);
    pushPoly(items, F, [
      [-L * 0.18, bSide * 0.84, zc - rz * 0.22],
      [L * 0.22, bSide, zc - rz * 0.22],
      [L * 0.33, bSide * 0.76, zc - rz * 0.32],
      [L * 0.33, bSide * 0.76, zc + rz * 0.06],
      [L * 0.22, bSide, zc + rz * 0.10],
      [-L * 0.18, bSide * 0.84, zc + rz * 0.10],
    ], livery, null);

    // Side cabin windows (twin/triple panes)
    const nWin = sleek ? 3 : 2;
    const w0 = -L * 0.12, w1 = L * 0.14;
    const step = (w1 - w0) / nWin;
    for (let i = 0; i < nWin; i++) {
      const a0 = w0 + i * step + 0.014;
      const a1 = w0 + (i + 1) * step - 0.014;
      pushPoly(items, F, [
        [a0, bSide, zc + rz * 0.15],
        [a1, bSide, zc + rz * 0.15],
        [a1, bSide, zc + rz * 0.56],
        [a0, bSide, zc + rz * 0.56],
      ], GLASS, INK, 0.28);
    }

    // Panoramic cockpit windshield + specular highlight
    const ca0 = L * 0.18;
    const ca1 = L * (sleek ? 0.36 : 0.34);
    pushPoly(items, F, [
      [ca0, -rb * 0.74, zc + rz * 0.64],
      [ca1, -rb * 0.54, zc - rz * 0.08],
      [ca1 + 0.025, 0, zc - rz * 0.18],
      [ca1, rb * 0.54, zc - rz * 0.08],
      [ca0, rb * 0.74, zc + rz * 0.64],
      [ca0 + 0.03, 0, zc + rz * 0.78],
    ], GLASS, INK, 0.38);

    // Specular highlight glint on cockpit glass
    pushLine(items, F, [
      [ca0 + 0.03, -rb * 0.42, zc + rz * 0.46],
      [ca1 - 0.01, rb * 0.24, zc + rz * 0.06],
    ], GLASS_SPEC, 0.9, 0.88);

    // Port (red) and starboard (green) navigation lights on cabin sponsons
    drawNavLight(items, F, L * 0.04, -rb * 1.12, zc - rz * 0.35, false);
    drawNavLight(items, F, L * 0.04, rb * 1.12, zc - rz * 0.35, true);
  };

  drawOrdered([
    [F.depth(-L * 0.40, 0), drawTail],
    [F.depth(L * 0.06, 0), drawCabin],
  ]);

  // 5. Near landing skid
  drawHeliSkid(items, F, spec, nearS);

  // 6. Rotor mast + spinning main rotor disc & blades (always on top)
  const zMast0 = zc + rz * 1.12;
  const zRotor = zMast0 + 3.4;
  pushLine(items, F, [[0, 0, zMast0], [0, 0, zRotor]], METAL_DARK, 1.8);

  const R = spec.rotor;
  const discPts = [];
  for (let i = 0; i < 20; i++) {
    const ang = (i / 20) * Math.PI * 2;
    discPts.push([Math.cos(ang) * R, Math.sin(ang) * R, zRotor]);
  }
  pushPoly(items, F, discPts, 'rgba(30,41,59,0.16)', 'rgba(100,116,139,0.45)', 0.55);

  // Spinning rotor blades (4 blades for utility, 5/coaxial-style crisp blades for Guru X2)
  const nBlades = sleek ? 5 : 4;
  const phase = F.h * 0.32;
  for (let i = 0; i < nBlades; i++) {
    const ang = phase + (i / nBlades) * Math.PI * 2;
    pushLine(items, F, [
      [0, 0, zRotor],
      [Math.cos(ang) * R * 0.96, Math.sin(ang) * R * 0.96, zRotor],
    ], i % 2 === 0 ? '#cbd5e1' : '#94a3b8', sleek ? 1.05 : 1.2, 0.85);
  }
  // Coaxial upper disc hint on Guru X2
  if (sleek) {
    const upperPts = [];
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      upperPts.push([Math.cos(ang) * R * 0.72, Math.sin(ang) * R * 0.72, zRotor + 1.5]);
    }
    pushPoly(items, F, upperPts, 'rgba(148,163,184,0.12)', 'rgba(203,213,225,0.42)', 0.45);
  }
  const [hx, hy] = F.proj([0, 0, zRotor + (sleek ? 1.5 : 0.2)]);
  items.push({ d: ellipseD(hx, hy, 2.2, 1.3), fill: sleek ? livery : METAL_DARK, stroke: INK, w: 0.4 });
}

/**
 * Real-life-inspired multi-generation geometric specifications for all 10 AIRCRAFT_MODELS.
 *  - Gen 1 (1940s–50s Props): ac_li2 (DC-3/Li-2), ac_il14 (pressurized twin-prop)
 *  - Gen 2 (1950s–70s Early Jets): ac_tu104 (wing-root jets + glass nose), ac_tu134 (T-tail + rear twin jets)
 *  - Gen 3 (1980s–90s Modern & Widebody): ac_il86 (4-engine widebody), ac_a320 (sharklets narrowbody), ac_b777 (oversized twins + raked tips)
 *  - Gen 4 (2010s+ Next-Gen & Helicopters): ac_ssj100 (composite regional winglets), ac_tricario (utility heli), ac_guru_x2 (sleek executive heli)
 */
/**
 * Build a deterministic isometric Age VI quad-rotor shrouded eVTOL / autonomous cargo drone.
 * Features quad cyan-rimmed shrouded ducts on titanium X-arms, underslung passenger/cargo pod,
 * glowing electric-cyan sensor nose, and neural-violet telemetry trim.
 */
function buildEvtol(items, F, spec, livery) {
  const L = spec.L;
  const rb = spec.rb;
  const rz = spec.rz;
  const zc = spec.zc;
  const armSpan = spec.armSpan || 0.38;
  const armFore = spec.armFore || 0.28;
  const ductR = spec.ductR || 0.13;
  const isCargo = !!spec.isCargo;
  const cyan = spec.accentColor || '#06b6d4';
  const violet = '#8b5cf6';
  const zArm = zc + rz * 0.55;

  // 1. Soft altitude shadow
  drawGroundShadow(items, F, armFore + ductR, armSpan + ductR * 0.9, 6.0);

  // Helper to draw a shrouded cyan-rimmed rotor duct at (ra, rbPos)
  const drawShroud = (ra, rbPos) => {
    const outer = [];
    const inner = [];
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      outer.push([ra + Math.cos(ang) * ductR, rbPos + Math.sin(ang) * ductR, zArm + 0.5]);
      inner.push([ra + Math.cos(ang) * (ductR * 0.72), rbPos + Math.sin(ang) * (ductR * 0.72), zArm + 0.65]);
    }
    pushPoly(items, F, outer, '#1e293b', cyan, 0.85);
    pushPoly(items, F, inner, 'rgba(34,211,238,0.22)', 'rgba(103,232,249,0.55)', 0.45);
    // Stator vanes inside shrouded duct
    for (const angOff of [Math.PI * 0.25, Math.PI * 0.75]) {
      const ca = Math.cos(angOff) * ductR * 0.7;
      const sa = Math.sin(angOff) * ductR * 0.7;
      pushLine(items, F, [[ra - ca, rbPos - sa, zArm + 0.6], [ra + ca, rbPos + sa, zArm + 0.6]], '#64748b', 0.45);
    }
    pushLine(items, F, [[ra - ductR * 0.65, rbPos, zArm + 0.8], [ra + ductR * 0.65, rbPos, zArm + 0.8]], '#e2e8f0', 0.8);
    pushLine(items, F, [[ra, rbPos - ductR * 0.65, zArm + 0.8], [ra, rbPos + ductR * 0.65, zArm + 0.8]], '#cbd5e1', 0.7);
    const [hx, hy] = F.proj([ra, rbPos, zArm + 0.9]);
    items.push({ d: ellipseD(hx, hy, 1.3, 1.0), fill: '#22d3ee', stroke: '#0f172a', w: 0.35 });
  };

  // Depth-ordered quad arms + shrouded rotors + central underslung pod
  const rotors = [
    { a: -armFore, b: -armSpan },
    { a: -armFore, b: armSpan },
    { a: armFore, b: -armSpan },
    { a: armFore, b: armSpan },
  ];

  // Draw back rotors first, then central pod, then front rotors by screen Y depth
  const depthOf = (a, b) => F.proj([a, b, zArm])[1];
  const podY = F.proj([0, 0, zc])[1];
  const backRotors = rotors.filter((r) => depthOf(r.a, r.b) < podY);
  const frontRotors = rotors.filter((r) => depthOf(r.a, r.b) >= podY);

  for (const r of backRotors) {
    pushLine(items, F, [[0, 0, zArm], [r.a, r.b, zArm]], '#475569', 2.0);
    pushLine(items, F, [[0, 0, zArm + 0.25], [r.a, r.b, zArm + 0.25]], '#94a3b8', 0.8);
    drawShroud(r.a, r.b);
  }

  // Central underslung titanium pod
  const stations = isCargo
    ? [
      { a: -L * 0.36, ring: ellRing(0, zc, rb * 0.86, rz * 0.92, 8), col: '#94a3b8' },
      { a: -L * 0.26, ring: ellRing(0, zc, rb, rz, 8), col: spec.bodyColor },
      { a: L * 0.26, ring: ellRing(0, zc, rb, rz, 8), col: spec.bodyColor },
      { a: L * 0.38, ring: ellRing(0, zc - 0.3, rb * 0.62, rz * 0.65, 8), col: '#1e293b' },
    ]
    : [
      { a: -L * 0.38, ring: ellRing(0, zc + 0.2, rb * 0.55, rz * 0.58, 8), col: spec.bodyColor },
      { a: -L * 0.12, ring: ellRing(0, zc, rb, rz, 8), col: spec.bodyColor },
      { a: L * 0.18, ring: ellRing(0, zc - 0.1, rb * 0.94, rz * 0.92, 8), col: spec.bodyColor },
      { a: L * 0.40, ring: ellRing(0, zc - 0.7, rb * 0.42, rz * 0.44, 8), col: '#0f172a' },
    ];
  pushTubeStations(items, F, stations, spec.bodyColor, { cap0: '#334155', cap1: cyan, w: 0.42 });
  // Pod panel-seam lines
  for (const pa of [-L * 0.14, L * 0.12]) {
    pushLine(items, F, [[pa, -rb * 0.88, zc], [pa, 0, zc + rz * 0.96], [pa, rb * 0.88, zc]], '#475569', 0.42, 0.65);
  }

  // Panoramic cabin visor / cargo bay stripe + neural-violet trim + livery badge
  const nearS = F.nearSide;
  if (isCargo) {
    pushPoly(items, F, [
      [-L * 0.22, nearS * (rb + 0.004), zc - 0.9],
      [L * 0.22, nearS * (rb + 0.004), zc - 0.9],
      [L * 0.22, nearS * (rb + 0.004), zc + 0.7],
      [-L * 0.22, nearS * (rb + 0.004), zc + 0.7],
    ], '#1e293b', cyan, 0.4);
    pushLine(items, F, [[-L * 0.20, nearS * (rb + 0.006), zc - 1.4], [L * 0.20, nearS * (rb + 0.006), zc - 1.4]], violet, 1.1);
  } else {
    pushPoly(items, F, [
      [-L * 0.04, nearS * (rb + 0.004), zc - 0.2],
      [L * 0.28, nearS * (rb * 0.8 + 0.004), zc - 0.5],
      [L * 0.24, nearS * (rb * 0.75 + 0.004), zc + 1.5],
      [-L * 0.04, nearS * (rb * 0.92 + 0.004), zc + 1.6],
    ], '#0f172a', '#22d3ee', 0.45);
    pushLine(items, F, [[-L * 0.28, nearS * (rb + 0.005), zc - 0.8], [L * 0.26, nearS * (rb * 0.82 + 0.005), zc - 1.0]], livery, 1.15);
  }

  // Glowing cyan sensor nose dot
  const [nx, ny] = F.proj([L * 0.40, 0, zc - 0.5]);
  items.push({ d: ellipseD(nx, ny, 1.6, 1.2), fill: '#22d3ee', stroke: '#0891b2', w: 0.4 });

  for (const r of frontRotors) {
    pushLine(items, F, [[0, 0, zArm], [r.a, r.b, zArm]], '#475569', 2.0);
    pushLine(items, F, [[0, 0, zArm + 0.25], [r.a, r.b, zArm + 0.25]], '#94a3b8', 0.8);
    drawShroud(r.a, r.b);
  }
}

const AIRCRAFT_SPECS = Object.freeze({
  // Gen 1: 1940s-1950s Prop Airliners
  ac_li2: {
    gen: 1, kind: 'fixed',
    L: 0.74, S: 0.90, rb: 0.068, rz: 3.1, zc: LIFT + 3.2,
    wingLead: 0.14, chordRoot: 0.24, chordTip: 0.11, sweep: 0.04, wingZ: LIFT + 1.2, wingThick: 1.4, dihedral: 1.2,
    finH: 9.2, roundedFin: true, vintageFin: true,
    bodyColor: '#cbd5e1', bellyColor: '#94a3b8', wingColor: '#cbd5e1', polished: true,
    engineMount: 'wing', engineType: 'prop', nEng: 1, engR: 0.032, engRz: 1.65, engLen: 0.14, engFwd: 0.06, propR: 0.09, propRz: 3.6,
    nWindows: 6,
  },
  ac_il14: {
    gen: 1, kind: 'fixed',
    L: 0.80, S: 0.94, rb: 0.074, rz: 3.3, zc: LIFT + 3.4,
    wingLead: 0.15, chordRoot: 0.23, chordTip: 0.11, sweep: 0.03, wingZ: LIFT + 1.3, wingThick: 1.4, dihedral: 1.3,
    finH: 10.6, radome: true,
    bodyColor: '#f1f5f9', bellyColor: '#94a3b8', wingColor: '#d4dce4',
    engineMount: 'wing', engineType: 'prop', nEng: 1, engR: 0.034, engRz: 1.7, engLen: 0.17, engFwd: 0.065, propR: 0.095, propRz: 3.8,
    nWindows: 7,
  },

  // Gen 2: 1950s-1970s Early Jets
  ac_tu104: {
    gen: 2, kind: 'fixed',
    L: 0.94, S: 0.84, rb: 0.078, rz: 3.5, zc: LIFT + 3.6,
    wingLead: 0.14, chordRoot: 0.26, chordTip: 0.10, sweep: 0.19, wingZ: LIFT + 1.2, wingThick: 1.45, dihedral: 0.9,
    finH: 12.2, glassNose: true,
    bodyColor: '#f8fafc', bellyColor: '#94a3b8', wingColor: '#cbd5e1',
    engineMount: 'root', engineType: 'jet', nEng: 1,
    nWindows: 8,
  },
  ac_tu134: {
    gen: 2, kind: 'fixed',
    L: 0.90, S: 0.80, rb: 0.074, rz: 3.3, zc: LIFT + 3.5,
    wingLead: 0.10, chordRoot: 0.25, chordTip: 0.095, sweep: 0.18, wingZ: LIFT + 1.1, wingThick: 1.4, dihedral: 0.8,
    finH: 13.0, tTail: true, glassNose: true,
    bodyColor: '#f8fafc', bellyColor: '#cbd5e1', wingColor: '#d4dce4',
    engineMount: 'rear', engineType: 'jet', nEng: 1, engR: 0.032, engRz: 1.6, engLen: 0.18,
    nWindows: 8,
  },

  // Gen 3: 1980s-1990s Widebody & Modern Jets
  ac_il86: {
    gen: 3, kind: 'fixed',
    L: 1.06, S: 1.02, rb: 0.104, rz: 4.5, zc: LIFT + 4.4,
    wingLead: 0.16, chordRoot: 0.26, chordTip: 0.10, sweep: 0.19, wingZ: LIFT + 1.4, wingThick: 1.7, dihedral: 1.4,
    finH: 14.8,
    bodyColor: '#f8fafc', bellyColor: '#cbd5e1', wingColor: '#d8e0e8',
    engineMount: 'wing', engineType: 'jet', nEng: 2, engR: 0.034, engRz: 1.75, engLen: 0.16, engFwd: 0.055, engColor: '#e2e8f0',
    nWindows: 10,
  },
  ac_a320: {
    gen: 3, kind: 'fixed',
    L: 0.94, S: 0.92, rb: 0.082, rz: 3.6, zc: LIFT + 3.8,
    wingLead: 0.14, chordRoot: 0.23, chordTip: 0.09, sweep: 0.15, wingZ: LIFT + 1.5, wingThick: 1.5, dihedral: 1.5,
    finH: 12.6, wingtip: 'sharklet',
    bodyColor: '#f8fafc', bellyColor: '#cbd5e1', wingColor: '#e2e8f0',
    engineMount: 'wing', engineType: 'jet', nEng: 1, engR: 0.040, engRz: 2.0, engLen: 0.16, engFwd: 0.06, engColor: '#f1f5f9',
    nWindows: 9,
  },
  ac_b777: {
    gen: 3, kind: 'fixed',
    L: 1.14, S: 1.08, rb: 0.112, rz: 4.8, zc: LIFT + 4.7,
    wingLead: 0.16, chordRoot: 0.25, chordTip: 0.095, sweep: 0.21, wingZ: LIFT + 1.6, wingThick: 1.85, dihedral: 1.7,
    finH: 15.8, wingtip: 'raked',
    bodyColor: '#f8fafc', bellyColor: '#cbd5e1', wingColor: '#e2e8f0',
    engineMount: 'wing', engineType: 'jet', nEng: 1, engR: 0.056, engRz: 2.7, engLen: 0.21, engFwd: 0.085, engColor: '#f1f5f9',
    nWindows: 11,
  },

  // Gen 4: 2010s+ Next-Gen Regional Jet
  ac_ssj100: {
    gen: 4, kind: 'fixed',
    L: 0.86, S: 0.84, rb: 0.076, rz: 3.4, zc: LIFT + 3.6,
    wingLead: 0.14, chordRoot: 0.22, chordTip: 0.085, sweep: 0.14, wingZ: LIFT + 1.4, wingThick: 1.4, dihedral: 1.4,
    finH: 11.4, wingtip: 'winglet',
    bodyColor: '#ffffff', bellyColor: '#d4dce4', wingColor: '#e2e8f0',
    engineMount: 'wing', engineType: 'jet', nEng: 1, engR: 0.036, engRz: 1.85, engLen: 0.15, engFwd: 0.055, engColor: '#f8fafc',
    nWindows: 8,
  },

  // Helicopters
  ac_tricario: {
    gen: 2, kind: 'heli', sleek: false,
    L: 0.80, rb: 0.092, rz: 4.2, zc: LIFT + 2.4, rotor: 0.44,
    bodyColor: '#f1f5f9',
  },
  ac_guru_x2: {
    gen: 4, kind: 'heli', sleek: true,
    L: 0.86, rb: 0.084, rz: 3.8, zc: LIFT + 2.2, rotor: 0.48,
    bodyColor: '#ffffff',
  },

  // Gen 5 (Age VI): Autonomous Cargo Drone & eVTOL Air Taxi
  air_cargo_drone: {
    gen: 5, kind: 'evtol', shape: 'drone', isCargo: true,
    L: 0.72, rb: 0.095, rz: 3.6, zc: LIFT + 2.2, armSpan: 0.38, armFore: 0.28, ductR: 0.135,
    bodyColor: '#cbd5e1', accentColor: '#06b6d4',
  },
  air_evtol_taxi: {
    gen: 5, kind: 'evtol', shape: 'evtol', isCargo: false,
    L: 0.78, rb: 0.088, rz: 3.5, zc: LIFT + 2.4, armSpan: 0.40, armFore: 0.30, ductR: 0.13,
    bodyColor: '#e2e8f0', accentColor: '#22d3ee',
  },
});

/** Canonical list of all aircraft, helicopter & Age VI eVTOL/drone model IDs. */
export const EXTRA_AIRCRAFT_SPECS = Object.freeze({
  air_turboprop: {
    gen: 3, kind: 'fixed',
    L: 0.78, S: 0.86, rb: 0.072, rz: 3.1, zc: LIFT + 3.3,
    wingLead: 0.12, chordRoot: 0.19, chordTip: 0.095, sweep: 0.05, wingZ: LIFT + 4.8, wingThick: 1.25, dihedral: 0.8,
    finH: 11.5, tTail: true,
    bodyColor: '#f8fafc', bellyColor: '#cbd5e1', wingColor: '#e2e8f0',
    engineMount: 'wing', engineType: 'prop', nEng: 1, engR: 0.028, engRz: 1.4, engLen: 0.14, engFwd: 0.07, propR: 0.09,
    nWindows: 7,
  },
  air_widebody_ng: {
    gen: 4, kind: 'fixed',
    L: 1.12, S: 1.10, rb: 0.110, rz: 4.7, zc: LIFT + 4.7,
    wingLead: 0.16, chordRoot: 0.25, chordTip: 0.095, sweep: 0.22, wingZ: LIFT + 1.6, wingThick: 1.85, dihedral: 1.8,
    finH: 15.6, wingtip: 'raked',
    bodyColor: '#ffffff', bellyColor: '#d4dce4', wingColor: '#e2e8f0',
    engineMount: 'wing', engineType: 'jet', nEng: 1, engR: 0.058, engRz: 2.8, engLen: 0.22, engFwd: 0.088, engColor: '#f8fafc',
    nWindows: 12,
  },
});

export const AIRCRAFT_SVG_IDS = Object.freeze(Object.keys(AIRCRAFT_SPECS));

/**
 * Build a deterministic isometric SVG scene for an aircraft or helicopter.
 * Unknown model IDs fall back gracefully to `ac_a320`.
 * @param {string} modelId
 * @param {number} [dirIdx=2] compass heading 0..7 (N, NE, E, SE, S, SW, W, NW)
 * @param {string} [livery='#2563eb'] '#rrggbb' airline livery colour
 * @param {number|null} [angleRad=null] optional tile-space heading angle (radians, 16-bin smooth rotation)
 */
export function aircraftScene(modelId, dirIdx = 2, livery = DEFAULT_LIVERY, angleRad = null) {
  const knownMain = Object.prototype.hasOwnProperty.call(AIRCRAFT_SPECS, modelId);
  const knownExtra = !knownMain && Object.prototype.hasOwnProperty.call(EXTRA_AIRCRAFT_SPECS, modelId);
  const resolvedId = (knownMain || knownExtra) ? modelId : 'ac_a320';
  const spec = AIRCRAFT_SPECS[resolvedId] || EXTRA_AIRCRAFT_SPECS[resolvedId];
  const h = normDir(dirIdx);
  const lv = normLivery(livery);
  const F = makeFrame(h, angleRad);
  const items = [];

  if (spec.kind === 'evtol') {
    buildEvtol(items, F, spec, lv);
  } else if (spec.kind === 'heli') {
    buildHelicopter(items, F, spec, lv);
  } else {
    buildFixedWing(items, F, spec, lv);
  }

  const scene = {
    kind: 'aircraft',
    model: resolvedId,
    dirIdx: h,
    livery: lv,
    w: SIZE,
    h: SIZE,
    ax: AX,
    ay: AY,
    items,
  };
  if (F.bin !== null) {
    scene.bin = F.bin;
    scene.angleRad = F.angleRad;
  }
  return scene;
}

/**
 * Serialise an aircraft scene to a standalone SVG document string.
 * @param {{w:number,h:number,ax:number,ay:number,items:object[]}} scene
 * @returns {string}
 */
export function aircraftSceneSvg(scene) {
  let body = '';
  for (const it of scene.items) {
    const stroke = it.stroke
      ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round"`
        + (it.cap ? ` stroke-linecap="${it.cap}"` : '')
      : '';
    const op = it.opacity != null ? ` opacity="${f1(it.opacity)}"` : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${op}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/** Whether the synchronous Path2D backend is available (browser). */
export function aircraftSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/**
 * Draw an aircraft scene onto a sprite canvas context (origin = anchor).
 * Returns false when Path2D or document is unavailable.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{items:object[]}} scene
 * @returns {boolean}
 */
export function drawAircraftScene(ctx, scene) {
  if (!aircraftSvgReady()) return false;
  const paths = new Map();
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const it of scene.items) {
    let p = paths.get(it.d);
    if (!p) {
      p = new Path2D(it.d);
      paths.set(it.d, p);
    }
    const prevAlpha = ctx.globalAlpha;
    if (it.opacity != null) ctx.globalAlpha = it.opacity;
    if (it.fill) {
      ctx.fillStyle = it.fill;
      ctx.fill(p);
    }
    if (it.stroke) {
      ctx.strokeStyle = it.stroke;
      ctx.lineWidth = it.w || 1;
      ctx.lineCap = it.cap || 'round';
      ctx.stroke(p);
    }
    if (it.opacity != null) ctx.globalAlpha = prevAlpha;
  }
  ctx.restore();
  return true;
}

/** Cached vector aircraft sprites keyed by (model, heading, livery, pixel scale). */
const sprites = new Map();

/**
 * Cached vector aircraft sprite, or null when Path2D/document is unavailable.
 * @param {string} modelId
 * @param {number} [dirIdx=2]
 * @param {string} [livery='#2563eb']
 * @param {number|null} [angleRad=null] optional tile-space heading angle (radians, 16-bin smooth rotation)
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorAircraftSprite(modelId, dirIdx = 2, livery = DEFAULT_LIVERY, angleRad = null) {
  if (!aircraftSvgReady()) return null;
  const known = Object.prototype.hasOwnProperty.call(AIRCRAFT_SPECS, modelId);
  const resolvedId = known ? modelId : 'ac_a320';
  const h = normDir(dirIdx);
  const lv = normLivery(livery);
  const hasAngle = typeof angleRad === 'number' && Number.isFinite(angleRad);
  const bin = hasAngle ? angleToBin(angleRad) : null;
  const scale = spritePixelScale() > 2.2 ? 4 : 2;
  const key = hasAngle
    ? `${resolvedId}:a${bin}:${lv}:${scale}`
    : `${resolvedId}:${h}:${lv}:${scale}`;
  let sp = sprites.get(key);
  if (!sp) {
    const scene = aircraftScene(resolvedId, h, lv, hasAngle ? angleRad : null);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawAircraftScene(ctx, scene), scale);
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the cached vector aircraft sprites (tests / style or palette reset). */
export function clearAircraftSprites() {
  sprites.clear();
}

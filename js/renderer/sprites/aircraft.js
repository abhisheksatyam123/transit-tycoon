/**
 * Procedural aircraft sprites (top-3/4 isometric). Each model has its own geometry: props
 * (li2, il14), narrow jets with rear engines and T-tail (tu104, tu134, ssj100), wing-mounted
 * narrow-bodies (a320), widebodies (il86, b777). Eight headings (45° steps, 0 = +u) and four
 * liveries. Sprites are anchored at the aircraft centre on the ground plane (z = 0); the body
 * itself is drawn lifted by LIFT px so the renderer can offset it by altitude.
 */
import { makeSprite, SpriteCache, spritePixelScale } from './canvas.js';
import { HALF_W, HALF_H } from '../core/iso.js';

const cache = new SpriteCache();
/** Size (logical px) of an aircraft sprite; anchor at its centre. */
const AIRCRAFT_SIZE = 120;
/** Body lift above the ground anchor (px). */
const LIFT = 12;

/**
 * Model geometry. L fuselage length, S wingspan, fuse fuselage width px, fin height px.
 * kind: 'prop' | 'jet'; eng: 'wing' | 'rear' | 'none'; nEng: engines per side (wing mount);
 * tail: 'fin' | 'T'; sweep: wing sweep (tile units); width: 'narrow' | 'wide'.
 */
const AIRCRAFT_GEOM = {
  ac_li2: { L: 0.52, S: 0.62, fuse: 5, fin: 14, kind: 'prop', eng: 'wing', nEng: 1, tail: 'fin', sweep: 0.02 },
  ac_il14: { L: 0.56, S: 0.64, fuse: 6, fin: 15, kind: 'prop', eng: 'wing', nEng: 1, tail: 'fin', sweep: 0.02 },
  ac_tu104: { L: 0.72, S: 0.58, fuse: 7, fin: 24, kind: 'jet', eng: 'rear', nEng: 1, tail: 'fin', sweep: 0.14 },
  ac_tu134: { L: 0.68, S: 0.56, fuse: 7, fin: 24, kind: 'jet', eng: 'rear', nEng: 1, tail: 'T', sweep: 0.12 },
  ac_il86: { L: 0.84, S: 0.74, fuse: 10, fin: 26, kind: 'jet', eng: 'wing', nEng: 2, tail: 'fin', sweep: 0.12, wide: true },
  ac_b777: { L: 0.92, S: 0.84, fuse: 11, fin: 28, kind: 'jet', eng: 'wing', nEng: 1, tail: 'fin', sweep: 0.13, wide: true, winglet: true },
  ac_a320: { L: 0.74, S: 0.68, fuse: 8, fin: 22, kind: 'jet', eng: 'wing', nEng: 1, tail: 'fin', sweep: 0.1, winglet: true },
  ac_tricario: { L: 0.5, S: 0.5, fuse: 7, fin: 12, kind: 'heli', eng: 'none', nEng: 1, tail: 'fin', sweep: 0, rotor: 0.62 },
  ac_guru_x2: { L: 0.6, S: 0.56, fuse: 8, fin: 14, kind: 'heli', eng: 'none', nEng: 1, tail: 'fin', sweep: 0, rotor: 0.7 },
  ac_ssj100: { L: 0.64, S: 0.6, fuse: 7, fin: 21, kind: 'jet', eng: 'rear', nEng: 1, tail: 'fin', sweep: 0.1, winglet: true },
  air_cargo_drone: { L: 0.48, S: 0.54, fuse: 7, fin: 8, kind: 'evtol', eng: 'none', nEng: 4, tail: 'fin', sweep: 0, armFore: 0.28, armSpan: 0.38, ductR: 0.135 },
  air_evtol_taxi: { L: 0.52, S: 0.58, fuse: 7, fin: 8, kind: 'evtol', eng: 'none', nEng: 4, tail: 'fin', sweep: 0, armFore: 0.30, armSpan: 0.40, ductR: 0.13 },
  air_turboprop: { L: 0.62, S: 0.72, fuse: 6, fin: 18, kind: 'prop', eng: 'wing', nEng: 1, tail: 'T', sweep: 0.04 },
  air_widebody_ng: { L: 0.90, S: 0.86, fuse: 11, fin: 28, kind: 'jet', eng: 'wing', nEng: 1, tail: 'fin', sweep: 0.14, wide: true, winglet: true },
};

/** Liveries: body, cheatline, tail fin, label. */
const LIVERIES = [
  { id: 'aeroflot', body: '#f8fafc', stripe: '#1e3a8a', tail: '#dc2626' },
  { id: 's7', body: '#f8fafc', stripe: '#15803d', tail: '#22c55e' },
  { id: 'pobeda', body: '#f8fafc', stripe: '#6d28d9', tail: '#1d4ed8' },
  { id: 'vintage', body: '#cbd5e1', stripe: '#475569', tail: '#64748b' },
];

/**
 * Geometry for a model id (falls back to a320 for unknown ids).
 * @param {string} id
 */
function aircraftGeom(id) {
  return AIRCRAFT_GEOM[id] || AIRCRAFT_GEOM.ac_a320;
}

/**
 * Stable livery index from model + vehicle id (props favour the silver/vintage scheme).
 * @param {string} modelId
 * @param {number|string} vid
 * @returns {number} index into LIVERIES
 */
export function liveryIndex(modelId, vid) {
  let h = 2166136261;
  const s = `${modelId}:${vid}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h = (h >>> 0) % 100;
  const g = aircraftGeom(modelId);
  if (g.kind === 'prop') return h < 60 ? 3 : 0;
  return h < 50 ? 0 : h < 75 ? 1 : 2;
}

/**
 * Heading index (0..7) from a travel vector in tile space (dx = +u, dy = +v).
 * @param {number} dx
 * @param {number} dy
 */
export function headingIndex(dx, dy) {
  const a = Math.atan2(dy, dx);
  const k = Math.round(a / (Math.PI / 4));
  return ((k % 8) + 8) % 8;
}

/**
 * Aircraft sprite for a model, heading and livery.
 * @param {string} modelId
 * @param {number} heading 0..7 (0 = +u, 2 = +v)
 * @param {number} livery index into LIVERIES
 * @param {boolean} [flat] ground shadow silhouette (no lift, no altitude shading)
 */
export function aircraftSprite(modelId, heading, livery, flat, colour, vec = false) {
  const h = ((heading | 0) % 8 + 8) % 8;
  const lv = ((livery | 0) % LIVERIES.length + LIVERIES.length) % LIVERIES.length;
  // colour: '#rrggbb' type/group colour (renderer s._gc) replaces the livery stripe and tail; else the numbered livery
  // vec: vector style (crisp ink outlines, source resolution follows the camera like the other vector art)
  const scale = vec ? (spritePixelScale() > 2.2 ? 4 : 2) : undefined;
  const key = `ac:${modelId}:${h}:${lv}:${flat ? 1 : 0}:${colour || ''}:${vec ? 'v' + scale : ''}`;
  const L = colour ? { id: 'type', body: '#f8fafc', stripe: colour, tail: colour } : LIVERIES[lv];
  const g = aircraftGeom(modelId);
  return cache.get(key, () => makeSprite(AIRCRAFT_SIZE, AIRCRAFT_SIZE, AIRCRAFT_SIZE / 2, AIRCRAFT_SIZE / 2, (ctx) => {
    if (flat) drawShadow(ctx, g, h);
    else if (g.kind === 'evtol') drawEvtol(ctx, g, h, L, vec);
    else if (g.kind === 'heli') drawHelicopter(ctx, g, h, L, vec);
    else if (vec) drawVectorPlane(ctx, g, h, L);
    else drawPlane(ctx, g, h, L);
  }, scale));
}

/**
 * Sprite-local projection: fuselage-frame (a = along nose, b = right wing, z up) to px.
 * @param {number} f0 cos of heading
 * @param {number} f1 sin of heading
 */
function frame(h) {
  const t = h * Math.PI / 4;
  const fu = Math.cos(t), fv = Math.sin(t);
  const pu = -fv, pv = fu;
  return (a, b, z) => {
    const u = fu * a + pu * b, v = fv * a + pv * b;
    return [(u - v) * HALF_W, (u + v) * HALF_H - z - LIFT];
  };
}

/** Stroke a polyline of frame points. */
function strokePts(ctx, Q, pts, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  pts.forEach(([a, b, z], i) => {
    const [x, y] = Q(a, b, z);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

/** Fill a polygon of frame points. */
function fillPts(ctx, Q, pts, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  pts.forEach(([a, b, z], i) => {
    const [x, y] = Q(a, b, z);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fill();
}

/** Ink used for vector-style outlines (same as svg/vehicleArt.js INK). */
const INK = '#12171f';

/** Stroke a closed polygon of frame points (vector-style outline). */
function outlinePts(ctx, Q, pts, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  pts.forEach(([a, b, z], i) => {
    const [x, y] = Q(a, b, z);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();
}

/** Ground shadow: flat silhouette (wings + fuselage) at z = 0. */
function drawShadow(ctx, g, h) {
  const Q = frame(h);
  const L = g.L, S = g.S;
  ctx.globalAlpha = 1;
  const sh = 'rgba(0,0,0,0.32)';
  if (g.kind === 'evtol') { // quad-rotor shrouded duct + pod shadow
    const af = g.armFore || 0.28;
    const as = g.armSpan || 0.38;
    const dr = g.ductR || 0.13;
    for (const [ra, rb] of [[-af, -as], [-af, as], [af, -as], [af, as]]) {
      strokePts(ctx, Q, [[0, 0, 0], [ra, rb, 0]], sh, 2.2);
      const disc = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        disc.push([ra + Math.cos(a) * dr, rb + Math.sin(a) * dr, 0]);
      }
      fillPts(ctx, Q, disc, sh);
    }
    strokePts(ctx, Q, [[-L * 0.42, 0, 0], [L * 0.42, 0, 0]], sh, g.fuse * 1.05);
    return;
  }
  if (g.kind === 'heli') { // rotor disc shadow
    const R = g.rotor;
    const disc = [];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; disc.push([Math.cos(a) * R, Math.sin(a) * R, 0]); }
    fillPts(ctx, Q, disc, sh);
    return;
  }
  fillPts(ctx, Q, wingPts(g, 1, 0), sh);
  fillPts(ctx, Q, wingPts(g, -1, 0), sh);
  strokePts(ctx, Q, [[-L / 2, 0, 0], [L / 2, 0, 0]], sh, g.fuse * 0.9);
  void S;
}

/**
 * Wing outline on one side (s = +1 right, -1 left) at height z.
 * @returns {number[][]} frame points [a,b,z]
 */
function wingPts(g, s, z) {
  const L = g.L, S = g.S;
  const aR = L * 0.12, chordR = L * 0.24, chordT = L * 0.1;
  const tipA = aR - g.sweep - (g.wide ? 0.0 : 0);
  const bR = 0.05, bT = S / 2;
  return [
    [aR, s * bR, z],
    [tipA, s * bT, z],
    [tipA - chordT, s * bT, z],
    [aR - chordR, s * bR, z],
  ];
}

/** Full plane with livery. */
/**
 * Procedural helicopter: cabin, tail boom, skids and a main rotor disc (drawn edge-on to the view
 * as a thin ellipse so it reads as spinning). Used for helicopter models; OpenGFX has no helicopter
 * sprites in the atlas, so this is the sprite for both render modes.
 */
/** Procedural Age VI quad-rotor eVTOL / autonomous cargo drone fallback. */
function drawEvtol(ctx, g, h, lv, vec = false) {
  const Q = frame(h);
  const L = g.L;
  const af = g.armFore || 0.28;
  const as = g.armSpan || 0.38;
  const dr = g.ductR || 0.13;
  const zc = 8;
  const zArm = 11;
  const rotors = [[-af, -as], [-af, as], [af, -as], [af, as]];
  for (let ri = 0; ri < rotors.length; ri++) {
    const [ra, rb] = rotors[ri];
    strokePts(ctx, Q, [[0, 0, zArm], [ra, rb, zArm]], '#475569', 2.0);
    const disc = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      disc.push([ra + Math.cos(a) * dr, rb + Math.sin(a) * dr, zArm + 0.5]);
    }
    fillPts(ctx, Q, disc, '#1e293b');
    outlinePts(ctx, Q, disc, '#22d3ee', 0.9);
    // Concentric translucent swept rotor blade-blur wedges
    const baseAngle = ri * 0.78 + h * 0.35;
    for (let w = 0; w < 2; w++) {
      const a0 = baseAngle + w * Math.PI;
      const wedge = [[ra, rb, zArm + 0.7]];
      for (let s = 0; s <= 4; s++) {
        const a = a0 + (s / 4) * 0.95;
        wedge.push([ra + Math.cos(a) * dr * 0.88, rb + Math.sin(a) * dr * 0.88, zArm + 0.7]);
      }
      fillPts(ctx, Q, wedge, 'rgba(226,232,240,0.22)');
    }
    const innerRing = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      innerRing.push([ra + Math.cos(a) * dr * 0.52, rb + Math.sin(a) * dr * 0.52, zArm + 0.75]);
    }
    outlinePts(ctx, Q, innerRing, 'rgba(186,230,253,0.26)', 0.55);
    // Dark metallic central hub cap
    const [hx, hy] = Q(ra, rb, zArm + 0.95);
    ctx.fillStyle = '#0f172a';
    if (typeof ctx.arc === 'function') {
      ctx.beginPath();
      ctx.arc(hx, hy, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 0.6;
      ctx.stroke();
    } else if (typeof ctx.fillRect === 'function') {
      ctx.fillRect(hx - 1.5, hy - 1.5, 3, 3);
    }
  }
  if (vec) strokePts(ctx, Q, [[-L * 0.36, 0, zc], [L * 0.36, 0, zc]], INK, g.fuse * 1.45 + 1.2);
  strokePts(ctx, Q, [[-L * 0.36, 0, zc], [L * 0.36, 0, zc]], '#cbd5e1', g.fuse * 1.4);
  // dorsal pod specular highlight
  strokePts(ctx, Q, [[-L * 0.26, 0, zc + g.fuse * 0.45], [L * 0.22, 0, zc + g.fuse * 0.45]], 'rgba(255,255,255,0.55)', 0.9);
  strokePts(ctx, Q, [[-L * 0.24, 0, zc - 1.2], [L * 0.24, 0, zc - 1.2]], lv.stripe, 1.5);
  strokePts(ctx, Q, [[L * 0.24, 0, zc + 1.0], [L * 0.34, 0, zc + 0.4]], '#22d3ee', 2.0);
  // cockpit glass glint on eVTOL canopy
  strokePts(ctx, Q, [[L * 0.24, -0.02, zc + 1.2], [L * 0.32, 0.02, zc + 0.7]], '#bae6fd', 0.95);
}

function drawHelicopter(ctx, g, h, lv, vec = false) {
  const Q = frame(h);
  const L = g.L;
  const zc = 9; // cabin centre height
  const body = lv.body, stripe = lv.stripe;
  // tail boom and tail rotor
  strokePts(ctx, Q, [[-L * 0.1, 0, zc + 1], [-L * 0.62, 0, zc + 2.5]], lv.tail, 2.2);
  strokePts(ctx, Q, [[-L * 0.6, 0, zc + 2.5], [-L * 0.6, 0, zc + 7]], '#334155', 1.2);
  // skids (both sides)
  for (const s of [1, -1]) {
    strokePts(ctx, Q, [[-L * 0.22, s * 0.16, 2], [L * 0.22, s * 0.16, 2]], '#334155', 1.4);
    strokePts(ctx, Q, [[-L * 0.14, s * 0.16, 2], [-L * 0.14, s * 0.16, 5]], '#334155', 1);
    strokePts(ctx, Q, [[L * 0.14, s * 0.16, 2], [L * 0.14, s * 0.16, 5]], '#334155', 1);
  }
  // cabin: rounded body approximated by a stack of ellipses-as-strokes
  if (vec) strokePts(ctx, Q, [[-L * 0.22, 0, zc], [L * 0.28, 0, zc]], INK, g.fuse * 1.5 + 1.2);
  strokePts(ctx, Q, [[-L * 0.22, 0, zc], [L * 0.28, 0, zc]], body, g.fuse * 1.5);
  strokePts(ctx, Q, [[-L * 0.2, 0, zc - 1.6], [L * 0.26, 0, zc - 1.6]], stripe, Math.max(1.4, g.fuse * 0.35));
  // dorsal cabin specular highlight
  strokePts(ctx, Q, [[-L * 0.16, 0, zc + g.fuse * 0.45], [L * 0.18, 0, zc + g.fuse * 0.45]], 'rgba(255,255,255,0.55)', 0.9);
  // windscreen (front) + cockpit glass glint
  strokePts(ctx, Q, [[L * 0.24, 0, zc + 1.4], [L * 0.3, 0, zc + 0.6]], '#0f172a', Math.max(2, g.fuse * 0.5));
  strokePts(ctx, Q, [[L * 0.245, -0.02, zc + 1.6], [L * 0.295, 0.02, zc + 0.9]], '#bae6fd', 0.95);
  // mast and main rotor disc (flat ellipse seen at a slant), plus the blades as a thin line
  strokePts(ctx, Q, [[0, 0, zc + 2], [0, 0, zc + 5]], '#475569', 1.6);
  const R = g.rotor;
  const disc = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    disc.push([Math.cos(a) * R, Math.sin(a) * R * 0.18, zc + 5.5]);
  }
  fillPts(ctx, Q, disc, 'rgba(15,23,42,0.22)');
  // Concentric translucent swept rotor blade-blur wedges
  const innerDisc = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    innerDisc.push([Math.cos(a) * R * 0.62, Math.sin(a) * R * 0.62 * 0.18, zc + 5.55]);
  }
  outlinePts(ctx, Q, innerDisc, 'rgba(226,232,240,0.22)', 0.65);
  for (let w = 0; w < 2; w++) {
    const a0 = h * 0.4 + w * Math.PI;
    const wedge = [[0, 0, zc + 5.6]];
    for (let s = 0; s <= 5; s++) {
      const a = a0 + (s / 5) * 0.85;
      wedge.push([Math.cos(a) * R * 0.96, Math.sin(a) * R * 0.96 * 0.24, zc + 5.6]);
    }
    fillPts(ctx, Q, wedge, 'rgba(226,232,240,0.24)');
  }
  strokePts(ctx, Q, [[-R, 0, zc + 5.65], [R, 0, zc + 5.65]], 'rgba(226,232,240,0.85)', 1.1);
  strokePts(ctx, Q, [[0, -R * 0.9, zc + 5.65], [0, R * 0.9, zc + 5.65]], 'rgba(226,232,240,0.7)', 0.9);
  // Dark metallic central rotor hub cap
  const [mhx, mhy] = Q(0, 0, zc + 6.0);
  ctx.fillStyle = '#1e293b';
  if (typeof ctx.arc === 'function') {
    ctx.beginPath();
    ctx.arc(mhx, mhy, 2.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  } else if (typeof ctx.fillRect === 'function') {
    ctx.fillRect(mhx - 2, mhy - 2, 4, 4);
  }
}

function drawPlane(ctx, g, h, lv, vec = false) {
  const Q = frame(h);
  const L = g.L, S = g.S;
  const zb = 10; // fuselage axis height
  const wingZ = 6;
  const engZ = 4;
  const edge = 'rgba(15,23,42,0.45)';
  void edge;

  // engines behind/under wings (wing-mounted)
  const shade = '#94a3b8';
  if (g.eng === 'wing') {
    const n = g.nEng;
    for (const s of [1, -1]) {
      for (let k = 0; k < n; k++) {
        const b = s * (S * (0.18 + k * 0.2));
        const a0 = L * 0.12 - 0.06;
        if (g.kind === 'prop') {
          strokePts(ctx, Q, [[a0 + 0.04, b, engZ], [a0 + 0.1, b, engZ]], '#1f2937', 5);
          // propeller disc (seen edge-on-ish)
          strokePts(ctx, Q, [[a0 + 0.12, b, engZ + 1.5], [a0 + 0.12, b, engZ - 1.5]], '#e5e7eb', 2);
          strokePts(ctx, Q, [[a0 + 0.13, b, engZ + 6], [a0 + 0.13, b, engZ - 6]], 'rgba(148,163,184,0.7)', 1.2);
        } else {
          if (vec) strokePts(ctx, Q, [[a0 - 0.02, b, engZ], [a0 + 0.1, b, engZ]], INK, 7.2);
          strokePts(ctx, Q, [[a0 - 0.02, b, engZ], [a0 + 0.1, b, engZ]], '#334155', 6);
          strokePts(ctx, Q, [[a0 - 0.02, b, engZ], [a0 + 0.06, b, engZ]], '#94a3b8', 3);
        }
      }
    }
  }

  // wings (light body colour, shaded lower-left) + leading-edge metallic strip, flap seams, and nav lights
  const wcol = lv.body;
  fillPts(ctx, Q, wingPts(g, 1, wingZ), wcol);
  fillPts(ctx, Q, wingPts(g, -1, wingZ), shade);
  if (vec) { outlinePts(ctx, Q, wingPts(g, 1, wingZ), INK, 0.6); outlinePts(ctx, Q, wingPts(g, -1, wingZ), INK, 0.6); }
  for (const s of [1, -1]) {
    const wp = wingPts(g, s, wingZ + 0.15);
    // leading-edge metallic/specular strip
    strokePts(ctx, Q, [wp[0], wp[1]], '#e2e8f0', 0.85);
    // flap/aileron seam line
    const f0 = [wp[3][0] + g.L * 0.04, wp[3][1], wp[3][2]];
    const f1 = [wp[2][0] + g.L * 0.02, wp[2][1], wp[2][2]];
    strokePts(ctx, Q, [f0, f1], 'rgba(15,23,42,0.32)', 0.55);
    // port (red) / starboard (green) wingtip nav-light dot
    const [nx, ny] = Q(wp[1][0] - g.L * 0.02, wp[1][1], wp[1][2] + 0.2);
    ctx.fillStyle = s > 0 ? '#22c55e' : '#ef4444';
    if (typeof ctx.arc === 'function') {
      ctx.beginPath();
      ctx.arc(nx, ny, 1.1, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(nx - 1.1, ny - 1.1, 2.2, 2.2);
    }
  }

  // rear engines (side-mounted on the aft fuselage)
  if (g.eng === 'rear') {
    for (const s of [1, -1]) {
      strokePts(ctx, Q, [[-L * 0.22, s * 0.07, 8], [-L * 0.1, s * 0.07, 8]], '#334155', 5);
    }
  }

  // horizontal tail
  const tailA = -L * 0.44;
  const tailZ = g.tail === 'T' ? g.fin : 9;
  const hs = [[tailA + 0.07, 0, tailZ - 1], [tailA - 0.04, 0.23, tailZ - 1], [tailA - 0.12, 0.23, tailZ - 1], [tailA - 0.06, 0, tailZ - 1]];
  fillPts(ctx, Q, hs, wcol);
  fillPts(ctx, Q, hs.map(([a, b, z]) => [a, -b, z]), shade);
  if (vec) { outlinePts(ctx, Q, hs, INK, 0.5); outlinePts(ctx, Q, hs.map(([a, b, z]) => [a, -b, z]), INK, 0.5); }

  // vertical fin in livery tail colour
  const finTop = g.tail === 'T' ? g.fin + 2 : g.fin;
  const fin = [[tailA + 0.1, 0, zb], [tailA - 0.08, 0, finTop], [tailA - 0.02, 0, zb]];
  fillPts(ctx, Q, fin, lv.tail);
  if (vec) outlinePts(ctx, Q, fin, INK, 0.55);
  // fin is perpendicular to the wings; fallback thin silhouette outline
  strokePts(ctx, Q, [[tailA + 0.1, 0, zb], [tailA - 0.08, 0, finTop]], 'rgba(0,0,0,0.25)', 0.6);

  // fuselage: white body, belly shade underneath, livery stripe along the side
  if (vec) strokePts(ctx, Q, [[-L / 2 + 0.01, 0, zb - 0.7], [L / 2 - 0.03, 0, zb - 0.7]], INK, g.fuse + 2.6);
  strokePts(ctx, Q, [[-L / 2 + 0.02, 0, zb - 1.5], [L / 2 - 0.05, 0, zb - 1.5]], '#94a3b8', g.fuse + 1);
  strokePts(ctx, Q, [[-L / 2, 0, zb], [L / 2 - 0.02, 0, zb]], wcol, g.fuse);
  // dorsal fuselage specular highlight
  strokePts(ctx, Q, [[-L * 0.40, 0, zb + g.fuse * 0.34], [L * 0.36, 0, zb + g.fuse * 0.34]], 'rgba(255,255,255,0.58)', 0.9);
  // livery cheatline (stripe) over the middle of the fuselage
  strokePts(ctx, Q, [[-L / 2 + 0.04, 0, zb + 0.5], [L / 2 - 0.12, 0, zb + 0.5]], lv.stripe, Math.max(1.4, g.fuse * 0.22));
  // windows (dashes)
  const win = '#1e3a5f';
  const n = Math.round(L * 14);
  for (let i = 0; i < n; i++) {
    const a = -L / 2 + 0.1 + (i / n) * (L - 0.24);
    strokePts(ctx, Q, [[a, 0, zb + 2.6], [a + 0.012, 0, zb + 2.6]], win, Math.max(1, g.fuse * 0.22));
  }
  // cockpit windscreen
  strokePts(ctx, Q, [[L / 2 - 0.06, 0, zb + 1.8], [L / 2 - 0.02, 0, zb + 1.5]], '#0f172a', Math.max(1.5, g.fuse * 0.4));

  // jet engine intakes / prop noses drawn on top for the wing engines
  if (g.eng === 'rear') {
    for (const s of [1, -1]) strokePts(ctx, Q, [[-L * 0.22, s * 0.07, 8], [-L * 0.2, s * 0.07, 8]], '#e2e8f0', 3);
  }
}

/** Darken / lighten a '#rrggbb' colour by factor f. */
function tint(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = (k) => Math.max(0, Math.min(255, Math.round(((n >> k) & 255) * f)));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

/**
 * Vector-style plane (vector vehicle style): tapered fuselage extruded as a stack of outlines so it
 * reads as a tube, swept wings with thickness and ink outlines, engine pods, fin and tailplane in the
 * livery, a cheatline and window row on the side turned towards the viewer and a dark windscreen.
 * Same frame / lift / anchor as drawPlane, so altitude, shadow and selection ring are unchanged.
 */
function drawVectorPlane(ctx, g, h, lv) {
  const Q = frame(h);
  const L = g.L;
  const S = g.S * 1.22;
  const gw = { ...g, S };
  const zb = 10, wingZ = 7.2, engZ = 5.2;
  const body = lv.body, belly = '#94a3b8';
  // side of the fuselage facing the viewer (screen-down = +u +v); right wing is +b
  const t = h * Math.PI / 4;
  const vis = (-Math.sin(t) + Math.cos(t)) >= 0 ? 1 : -1;
  const R = g.fuse / 2 / 35.8 * 1.15; // fuselage half width (tile units) from the classic stroke width
  const half = L / 2;
  /** fuselage outline at height z: rounded nose, straight body, tail cone up to the fin */
  const fuseOutline = (z, k = 1) => {
    const pts = [];
    const r = R * k;
    const noseA = half - R * 2.2, tailA = -half + L * 0.24;
    for (let i = 0; i <= 6; i++) { // nose cap (half ellipse), right side to left side
      const th = -Math.PI / 2 + (i / 6) * Math.PI;
      pts.push([noseA + Math.cos(th) * R * 2.2, Math.sin(th) * r, z]);
    }
    pts.push([tailA, r, z], [-half, r * 0.28, z + 1.6], [-half, -r * 0.28, z + 1.6], [tailA, -r, z]);
    return pts;
  };
  const wings = (z) => [wingPts(gw, 1, z), wingPts(gw, -1, z)];
  const near = vis > 0 ? 1 : -1;
  // far wing + engines first, then fuselage, then the near wing (painter order seen from above)
  const wingFill = (side, z) => {
    const w = wingPts(gw, side, z);
    fillPts(ctx, Q, wingPts(gw, side, z - 1), tint('#64748b', 1));
    fillPts(ctx, Q, w, side === near ? body : tint(body.startsWith('#') ? body : '#f8fafc', 0.86));
    outlinePts(ctx, Q, w, INK, 0.55);
    // leading-edge metallic strip, flap seam, and wingtip nav-light dot
    strokePts(ctx, Q, [w[0], w[1]], '#e2e8f0', 0.8);
    strokePts(ctx, Q, [[w[3][0] + L * 0.04, w[3][1], w[3][2] + 0.1], [w[2][0] + L * 0.02, w[2][1], w[2][2] + 0.1]], 'rgba(15,23,42,0.3)', 0.5);
    if (g.winglet) {
      // Subtle upturned swept wingtip winglet for modern/widebody airframes
      const wlet = [
        [w[1][0], w[1][1], z],
        [w[1][0] - L * 0.045, w[1][1] + side * 0.014, z + (g.wide ? 3.4 : 2.8)],
        [w[2][0] - L * 0.025, w[2][1] + side * 0.012, z + (g.wide ? 2.8 : 2.2)],
        [w[2][0], w[2][1], z],
      ];
      fillPts(ctx, Q, wlet, lv.tail);
      outlinePts(ctx, Q, wlet, INK, 0.45);
    }
    const [nx, ny] = Q(w[1][0] - L * 0.02, w[1][1], w[1][2] + 0.25);
    ctx.fillStyle = side > 0 ? '#22c55e' : '#ef4444';
    if (typeof ctx.arc === 'function') {
      ctx.beginPath();
      ctx.arc(nx, ny, 1.05, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(nx - 1.05, ny - 1.05, 2.1, 2.1);
    }
  };
  const engine = (side) => {
    if (g.eng !== 'wing') return;
    for (let k = 0; k < g.nEng; k++) {
      const b = side * (S * (0.17 + k * 0.17));
      const a0 = L * 0.12 - 0.08;
      if (g.kind === 'prop') {
        strokePts(ctx, Q, [[a0, b, engZ + 1], [a0 + 0.12, b, engZ + 1]], INK, 5.4);
        strokePts(ctx, Q, [[a0, b, engZ + 1], [a0 + 0.12, b, engZ + 1]], '#334155', 4);
        strokePts(ctx, Q, [[a0 + 0.14, b - 0.07, engZ + 1], [a0 + 0.14, b + 0.07, engZ + 1]], 'rgba(203,213,225,0.75)', 1.1);
      } else {
        strokePts(ctx, Q, [[a0 - 0.02, b, engZ], [a0 + 0.11, b, engZ]], INK, 6.4);
        strokePts(ctx, Q, [[a0 - 0.02, b, engZ], [a0 + 0.11, b, engZ]], '#475569', 5);
        strokePts(ctx, Q, [[a0 + 0.07, b, engZ], [a0 + 0.11, b, engZ]], '#cbd5e1', 3.4);
        // Metallic engine-intake nacelle rim highlight
        strokePts(ctx, Q, [[a0 + 0.105, b - 0.012, engZ + 0.9], [a0 + 0.115, b + 0.012, engZ + 0.9]], '#f1f5f9', 1.15);
      }
    }
  };
  engine(-near);
  wingFill(-near, wingZ);
  // tailplane (far half), fuselage tube, tailplane (near half)
  const tailA = -L * 0.42;
  const tailZ = g.tail === 'T' ? g.fin + 1 : zb + 1;
  const hs = (side) => [[tailA + 0.06, 0, tailZ], [tailA - 0.05, side * 0.24, tailZ], [tailA - 0.12, side * 0.24, tailZ], [tailA - 0.08, 0, tailZ]];
  if (g.tail !== 'T') { fillPts(ctx, Q, hs(-near), tint('#e2e8f0', 0.9)); outlinePts(ctx, Q, hs(-near), INK, 0.5); }
  // tube: ink silhouette, belly layers, top
  const th = Math.max(3, g.fuse * 0.55);
  fillPts(ctx, Q, fuseOutline(zb - th), INK);
  outlinePts(ctx, Q, fuseOutline(zb - th), INK, 1.2);
  for (let i = 0; i < 4; i++) fillPts(ctx, Q, fuseOutline(zb - th + (i + 0.5) * th / 4), i < 2 ? belly : tint('#e2e8f0', 0.96));
  fillPts(ctx, Q, fuseOutline(zb), body);
  outlinePts(ctx, Q, fuseOutline(zb), INK, 0.6);
  // dorsal fuselage specular highlight
  strokePts(ctx, Q, [[-half + L * 0.18, 0, zb + 0.2], [half - R * 2.2, 0, zb + 0.2]], 'rgba(255,255,255,0.55)', 0.9);
  // cheatline + windows along the visible side
  const sb = vis * R * 0.92;
  strokePts(ctx, Q, [[-half + L * 0.2, sb, zb - th * 0.55], [half - R * 2.4, sb, zb - th * 0.55]], lv.stripe, Math.max(1.2, g.fuse * 0.2));
  const n = Math.round(L * 16);
  for (let i = 0; i < n; i++) {
    const a = -half + L * 0.24 + (i / n) * (L * 0.62);
    strokePts(ctx, Q, [[a, sb, zb - th * 0.2], [a + 0.01, sb, zb - th * 0.2]], '#1e3a5f', Math.max(0.9, g.fuse * 0.16));
  }
  // windscreen on the nose + cockpit glass specular glint (#bae6fd)
  const wa = half - R * 1.2;
  fillPts(ctx, Q, [[wa, -R * 0.7, zb - 0.2], [wa + R * 0.7, -R * 0.5, zb - 0.6], [wa + R * 0.7, R * 0.5, zb - 0.6], [wa, R * 0.7, zb - 0.2]], '#0f172a');
  strokePts(ctx, Q, [[wa + R * 0.12, -R * 0.45, zb - 0.15], [wa + R * 0.55, R * 0.28, zb - 0.45]], '#bae6fd', 0.95);
  // rear engines on the aft fuselage + metallic intake rim highlight
  if (g.eng === 'rear') {
    for (const side of [-near, near]) {
      strokePts(ctx, Q, [[-L * 0.24, side * (R + 0.05), zb - 1], [-L * 0.1, side * (R + 0.05), zb - 1]], INK, 6);
      strokePts(ctx, Q, [[-L * 0.24, side * (R + 0.05), zb - 1], [-L * 0.1, side * (R + 0.05), zb - 1]], '#475569', 4.6);
      strokePts(ctx, Q, [[-L * 0.13, side * (R + 0.05), zb - 1], [-L * 0.1, side * (R + 0.05), zb - 1]], '#cbd5e1', 3);
      strokePts(ctx, Q, [[-L * 0.105, side * (R + 0.05) - 0.01, zb - 0.2], [-L * 0.095, side * (R + 0.05) + 0.01, zb - 0.2]], '#f1f5f9', 1.05);
    }
  }
  if (g.tail !== 'T') { fillPts(ctx, Q, hs(near), '#e2e8f0'); outlinePts(ctx, Q, hs(near), INK, 0.5); }
  // fin (vertical, livery tail colour) and T-tail tailplane on top of it
  const finTop = g.tail === 'T' ? g.fin + 2 : g.fin;
  const fin = [[tailA + 0.12, 0, zb], [tailA - 0.07, 0, finTop], [tailA - 0.13, 0, finTop], [-half + 0.01, 0, zb + 1]];
  fillPts(ctx, Q, fin, lv.tail);
  outlinePts(ctx, Q, fin, INK, 0.6);
  if (g.tail === 'T') for (const side of [-near, near]) { fillPts(ctx, Q, hs(side), '#e2e8f0'); outlinePts(ctx, Q, hs(side), INK, 0.5); }
  engine(near);
  wingFill(near, wingZ);
  void wings;
}

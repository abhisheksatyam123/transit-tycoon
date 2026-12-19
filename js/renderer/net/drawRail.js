/**
 * Continuous rail ribbon (Locomotion/OpenTTD-like): ballast bed, dark sleepers spaced along the arc,
 * two steel rails. Geometry is screen space; sleeper phase uses the edge arc length so sleepers
 * run unbroken across tiles. Layering follows OpenLoco's PaintTrack order (ballast, sleepers, rails);
 * MIT-licensed reference, no OpenLoco graphics used.
 */
import { PX, strokePoly } from './drawRoad.js';

/** Ballast full width (tile units). */
const BALLAST = 0.42;
/** Sleeper spacing (tile units) and half length (tile units). */
const SLEEPER = 0.12, SLEEPER_HALF = 0.14;
/** Rail offset from the centreline (tile units). */
const RAIL_OFF = 0.09;

/**
 * Draw one rail span (screen-space points) for one tile.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{len: Float32Array}} e edge (arc length source)
 * @param {number} i0 index of S[0] in e
 * @param {Float32Array} S flat screen points
 * @param {number} n point count
 * @param {boolean} ogfx OpenGFX palette
 */
export function drawRailSpan(ctx, e, i0, S, n, ogfx) {
  if (n < 2) return;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  // Sloped ballast shoulder + main crushed-stone bed + centre-trough shadow
  strokePoly(ctx, S, n, ogfx ? '#635b4f' : '#6c6252', (BALLAST + 0.06) * PX);
  strokePoly(ctx, S, n, ogfx ? '#7d7466' : '#8a7f6c', BALLAST * PX);
  strokePoly(ctx, S, n, ogfx ? '#696154' : '#736857', 0.14 * PX);
  gravelSpeckle(ctx, S, n);
  sleepers(ctx, e.len, i0, S, n);
  const off = RAIL_OFF * PX;
  for (const side of [-1, 1]) {
    const R = offsetLine(S, n, side * off);
    strokePoly(ctx, R, n, '#33353a', 2.6);
    strokePoly(ctx, R, n, '#624f42', 1.8);
    strokePoly(ctx, R, n, '#e4e8ee', 1.1);
  }
  // Isometric 3D buffer stop at open dead-end endpoints (degree === 1)
  const np = e && e.pts ? (e.pts.length >> 1) : n;
  const deadA = !!(e && (e.freeA || e.deadEndA || e.degA === 1 || e.aDegree === 1 || e.degree === 1));
  const deadB = !!(e && (e.freeB || e.deadEndB || e.degB === 1 || e.bDegree === 1 || e.degree === 1));
  if (i0 === 0 && deadA && n >= 2) {
    drawBufferStop(ctx, S[0], S[1], S[0] - S[2], S[1] - S[3], ogfx);
  }
  if (i0 + n - 1 === np - 1 && deadB && n >= 2) {
    const k = 2 * (n - 1);
    drawBufferStop(ctx, S[k], S[k + 1], S[k] - S[k - 2], S[k + 1] - S[k - 1], ogfx);
  }
}

/**
 * Draw an isometric 3D rail buffer stop at `(x, y)` facing away from `(tx, ty)` (outward dead-end direction):
 * crushed-ballast end mound, angled steel A-frame struts, red/white hazard-striped crossbeam,
 * and twin circular buffer heads.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} tx outward direction x
 * @param {number} ty outward direction y
 * @param {boolean} [ogfx]
 */
export function drawBufferStop(ctx, x, y, tx, ty, ogfx = false) {
  const ln = Math.hypot(tx, ty) || 1;
  const dx = tx / ln;
  const dy = ty / ln;
  const nx = -dy;
  const ny = dx;
  const halfG = 4.2;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Crushed-ballast end mound
  ctx.fillStyle = ogfx ? '#635b4f' : '#6c6252';
  ctx.beginPath();
  ctx.ellipse(x + dx * 2.2, y + dy * 2.2 + 0.5, 5.2, 2.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ogfx ? '#7d7466' : '#8a7f6c';
  ctx.beginPath();
  ctx.ellipse(x + dx * 1.8, y + dy * 1.8, 3.8, 1.9, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Angled steel A-frame struts on both rails
  const beamY = y - 5.4;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (const s of [-1, 1]) {
    const rx = x + nx * s * halfG;
    const ry = y + ny * s * halfG;
    const topX = rx;
    const topY = ry - 5.4;
    // Front strut
    ctx.moveTo(rx - dx * 1.6, ry - dy * 1.6);
    ctx.lineTo(topX, topY);
    // Rear diagonal brace
    ctx.moveTo(rx + dx * 4.2, ry + dy * 4.2);
    ctx.lineTo(topX, topY);
  }
  ctx.stroke();

  // 3. Red/white hazard-striped crossbeam
  const b0x = x - nx * (halfG + 1.4);
  const b0y = beamY - ny * (halfG + 1.4);
  const b1x = x + nx * (halfG + 1.4);
  const b1y = beamY + ny * (halfG + 1.4);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(b0x, b0y);
  ctx.lineTo(b1x, b1y);
  ctx.stroke();

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(b0x, b0y);
  ctx.lineTo(b1x, b1y);
  ctx.stroke();

  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (const f of [-0.65, 0.0, 0.65]) {
    const sx = x + nx * f * halfG;
    const sy = beamY + ny * f * halfG;
    ctx.moveTo(sx - nx * 0.9, sy - ny * 0.9);
    ctx.lineTo(sx + nx * 0.9, sy + ny * 0.9);
  }
  ctx.stroke();

  // 4. Twin circular buffer heads
  for (const s of [-0.72, 0.72]) {
    const hx = x + nx * s * halfG - dx * 0.6;
    const hy = beamY + ny * s * halfG - dy * 0.6;
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(hx, hy, 1.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(hx, hy, 0.85, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/** Deterministic crushed-gravel speckle along the ballast bed. */
export function gravelSpeckle(ctx, S, n) {
  const w = BALLAST * PX;
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
    const tx = S[2 * b] - S[2 * a], ty = S[2 * b + 1] - S[2 * a + 1];
    const ln = Math.hypot(tx, ty) || 1;
    for (let j = 0; j < 2; j++) {
      const r = Math.sin((S[2 * k] * 12.9 + S[2 * k + 1] * 78.2 + j * 37.7) * 4.1) * 43758.5;
      const u = (r - Math.floor(r) - 0.5) * 0.9 * w;
      ctx.fillStyle = j ? 'rgba(235,230,220,0.32)' : 'rgba(25,20,15,0.3)';
      ctx.fillRect(S[2 * k] - (ty / ln) * u, S[2 * k + 1] + (tx / ln) * u, 1.1, 1);
    }
  }
}

/** Sleepers + iron tie-plates at arc positions m*SLEEPER, perpendicular to the local direction. */
function sleepers(ctx, len, i0, S, n) {
  const h = SLEEPER_HALF * PX;
  const ro = RAIL_OFF * PX;
  ctx.strokeStyle = '#4d3320';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  const plates = [];
  for (let k = 0; k + 1 < n; k++) {
    const a0 = len[i0 + k], a1 = len[i0 + k + 1], sl = a1 - a0;
    if (!(sl > 0)) continue;
    const ax = S[2 * k], ay = S[2 * k + 1], dx = S[2 * k + 2] - ax, dy = S[2 * k + 3] - ay;
    const ln = Math.hypot(dx, dy);
    if (!ln) continue;
    const ux = -dy / ln, uy = dx / ln;
    const nx = ux * h, ny = uy * h;
    for (let m = Math.ceil(a0 / SLEEPER - 1e-6); m * SLEEPER < a1; m++) {
      const t = (m * SLEEPER - a0) / sl;
      const px = ax + dx * t, py = ay + dy * t;
      ctx.moveTo(px - nx, py - ny);
      ctx.lineTo(px + nx, py + ny);
      plates.push(px + ux * ro, py + uy * ro, px - ux * ro, py - uy * ro);
    }
  }
  ctx.stroke();
  if (plates.length) {
    ctx.fillStyle = '#2d2c30';
    for (let i = 0; i < plates.length; i += 2) {
      ctx.fillRect(plates[i] - 1.3, plates[i + 1] - 1.3, 2.6, 2.6);
    }
  }
}

/**
 * Polyline offset by `d` px along the screen normal (averaged over neighbouring segments).
 * @returns {Float32Array}
 */
function offsetLine(S, n, d) {
  const R = new Float32Array(2 * n);
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
    const tx = S[2 * b] - S[2 * a], ty = S[2 * b + 1] - S[2 * a + 1];
    const ln = Math.hypot(tx, ty) || 1;
    R[2 * k] = S[2 * k] - (ty / ln) * d;
    R[2 * k + 1] = S[2 * k + 1] + (tx / ln) * d;
  }
  return R;
}

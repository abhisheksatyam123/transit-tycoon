/**
 * Airport sprites: ground tiles per footprint part (runway, apron) and 3-D object sprites for
 * terminal, control tower and hangar. Parts come from station buildings
 * `{ type:'station', kind:'airport', part }` and air depots (`kind:'air'`, hangar).
 */
import { makeSprite, SpriteCache } from './canvas.js';
import { TILE_W, TILE_H, HALF_W, HALF_H } from '../core/iso.js';
import { quad, box, gableRoof, poly } from './shapes.js';
import { shade } from '../core/palette.js';
import { isReduceMotion } from '../transport/vehicleFx.js';

const cache = new SpriteCache();

/**
 * Flat ground sprite for an airport tile.
 * @param {'runway'|'apron'} part
 * @param {'x'|'y'} axis runway direction (x = along +u, y = along +v)
 */
export function airportGround(part, axis) {
  const a = axis === 'y' ? 'y' : 'x';
  return cache.get(`ag:${part}:${a}`, () => makeSprite(TILE_W, TILE_H + 8, HALF_W, HALF_H + 8, (ctx) => {
    if (part === 'runway') drawRunway(ctx, a);
    else if (part === 'helipad') drawHelipad(ctx);
    else if (part === 'vertipad') drawVertipad(ctx);
    else if (part === 'vertideck') drawVertideck(ctx);
    else drawApron(ctx);
  }));
}

/** Age VI Vertiport dark titanium deck with subtle cyan perimeter guidance lines. */
function drawVertideck(ctx) {
  quad(ctx, -0.5, -0.5, 0.5, 0.5, 0, '#1e293b', '#0f172a');
  quad(ctx, -0.45, -0.45, 0.45, 0.45, 0.01, '#263347', '#334155');
  ctx.strokeStyle = 'rgba(34,211,238,0.55)';
  ctx.lineWidth = 0.6;
  line(ctx, -0.42, -0.42, 0.42, -0.42, 0.02);
  line(ctx, -0.42, 0.42, 0.42, 0.42, 0.02);
}

/** Age VI Vertiport pad: dark titanium deck + glowing electric-cyan landing ring + corner beacons. */
function drawVertipad(ctx) {
  drawVertideck(ctx);
  // Dark recessed landing circle deck + glowing electric-cyan ring (2:1 isometric ellipse)
  ctx.save();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.ellipse(0, 0, 15.5, 7.75, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(6,182,212,0.34)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.ellipse(0, 0, 15.5, 7.75, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  ctx.ellipse(0, 0, 15.5, 7.75, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#8b5cf6';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.ellipse(0, 0, 9.2, 4.6, 0, 0, Math.PI * 2);
  ctx.stroke();
  // Stylized V/eVTOL alignment chevron
  ctx.strokeStyle = '#67e8f9';
  ctx.lineWidth = 1.0;
  line(ctx, -0.14, -0.10, 0, 0.14, 0.03);
  line(ctx, 0.14, -0.10, 0, 0.14, 0.03);
  // Corner cyan perimeter beacons
  ctx.fillStyle = '#22d3ee';
  for (const [bu, bv] of [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]]) dot(ctx, bu, bv, 0.045);
  ctx.restore();
}

/** Helipad: painted square with a white H, on apron concrete. */
function drawHelipad(ctx) {
  drawApron(ctx);
  quad(ctx, -0.36, -0.36, 0.36, 0.36, 0.015, '#e5e7eb', '#d1d5db');
  ctx.strokeStyle = '#1e3a8a';
  ctx.lineWidth = 0.9;
  line(ctx, -0.18, -0.2, -0.18, 0.2, 0.03);
  line(ctx, 0.18, -0.2, 0.18, 0.2, 0.03);
  line(ctx, -0.18, 0, 0.18, 0, 0.03);
}

/** @param {CanvasRenderingContext2D} ctx */
function drawApron(ctx) {
  quad(ctx, -0.5, -0.5, 0.5, 0.5, 0, '#b4b1a8', '#9c998f');
  // Concrete expansion-joint grid lines
  ctx.strokeStyle = 'rgba(71,85,105,0.26)';
  ctx.lineWidth = 0.4;
  for (const g of [-0.25, 0, 0.25]) {
    line(ctx, g, -0.48, g, 0.48, 0.01);
    line(ctx, -0.48, g, 0.48, g, 0.01);
  }
  // Subtle oil-stain patches near stand centre
  ctx.fillStyle = 'rgba(28,25,23,0.16)';
  for (const [ou, ov, rx, ry] of [[-0.08, 0.06, 3.2, 1.7], [0.12, -0.1, 2.5, 1.3]]) {
    const ox = (ou - ov) * HALF_W, oy = (ou + ov) * HALF_H;
    ctx.beginPath();
    if (typeof ctx.ellipse === 'function') ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
    else ctx.arc(ox, oy, ry, 0, Math.PI * 2);
    ctx.fill();
  }
  // Painted stand boundary + yellow lead-in T-bars
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 0.65;
  line(ctx, -0.36, -0.36, 0.36, -0.36, 0.02);
  line(ctx, -0.36, -0.36, -0.36, 0.36, 0.02);
  // Lead-in centreline + perpendicular nose-wheel stop T-bar
  line(ctx, -0.28, 0, 0.22, 0, 0.025);
  line(ctx, 0.22, -0.14, 0.22, 0.14, 0.025);
  line(ctx, -0.02, -0.09, -0.02, 0.09, 0.025);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 0.45;
  line(ctx, -0.5, 0, -0.32, 0, 0.02);
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {'x'|'y'} a
 */
function drawRunway(ctx, a) {
  quad(ctx, -0.5, -0.5, 0.5, 0.5, 0, '#3a3d43', '#2a2d33');
  // shoulders
  quad(ctx, -0.5, -0.5, 0.5, -0.4, 0.01, '#8a8780');
  quad(ctx, -0.5, 0.4, 0.5, 0.5, 0.01, '#8a8780');
  // Subtle asphalt grain
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (const [gu, gv] of [[-0.28, -0.18], [-0.12, 0.22], [0.06, -0.24], [0.22, 0.14], [0.34, -0.12], [-0.36, 0.16]]) {
    dot(ctx, gu, gv, 0.018);
  }
  // Longitudinal rubber touchdown skid marks
  ctx.strokeStyle = 'rgba(15,23,42,0.42)';
  ctx.lineWidth = 0.85;
  for (const off of [-0.11, -0.05, 0.05, 0.11]) {
    if (a === 'x') line(ctx, -0.34, off, 0.24, off, 0.02);
    else line(ctx, off, -0.34, off, 0.24, 0.02);
  }
  // edge lines (white)
  ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 0.4;
  if (a === 'x') {
    line(ctx, -0.5, -0.36, 0.5, -0.36, 0.03);
    line(ctx, -0.5, 0.36, 0.5, 0.36, 0.03);
  } else {
    line(ctx, -0.36, -0.5, -0.36, 0.5, 0.03);
    line(ctx, 0.36, -0.5, 0.36, 0.5, 0.03);
  }
  // centreline dashes (along the runway axis)
  ctx.lineWidth = 0.9;
  for (let t = -0.42; t < 0.42; t += 0.2) {
    if (a === 'x') line(ctx, t, 0, t + 0.11, 0, 0.03);
    else line(ctx, 0, t, 0, t + 0.11, 0.03);
  }
  // Aiming-point & touchdown-zone bars
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.1;
  for (const ap of [-0.18, 0.18]) {
    if (a === 'x') {
      line(ctx, -0.18, ap, -0.06, ap, 0.03);
      line(ctx, 0.06, ap, 0.18, ap, 0.03);
    } else {
      line(ctx, ap, -0.18, ap, -0.06, 0.03);
      line(ctx, ap, 0.06, ap, 0.18, 0.03);
    }
  }
  // threshold piano keys at both runway ends of the tile row
  ctx.lineWidth = 0.5;
  const keys = [-0.28, -0.16, -0.04, 0.08, 0.2, 0.32];
  for (const k of keys) {
    if (a === 'x') {
      line(ctx, -0.46, k - 0.03, -0.46, k + 0.03, 0.03);
      line(ctx, 0.46, k - 0.03, 0.46, k + 0.03, 0.03);
    } else {
      line(ctx, k - 0.03, -0.46, k + 0.03, -0.46, 0.03);
      line(ctx, k - 0.03, 0.46, k + 0.03, 0.46, 0.03);
    }
  }
  // White/warm-amber edge lights (#fef3c7)
  ctx.fillStyle = '#fef3c7';
  for (const e of [-0.44, 0.0, 0.44]) {
    dot(ctx, a === 'x' ? e : -0.43, a === 'x' ? -0.43 : e, 0.035);
    dot(ctx, a === 'x' ? e : 0.43, a === 'x' ? 0.43 : e, 0.035);
  }
  // Green threshold dots (#22c55e)
  ctx.fillStyle = '#22c55e';
  for (const tk of [-0.26, 0, 0.26]) {
    dot(ctx, a === 'x' ? -0.48 : tk, a === 'x' ? tk : -0.48, 0.03);
    dot(ctx, a === 'x' ? 0.48 : tk, a === 'x' ? tk : 0.48, 0.03);
  }
  // 4-dot PAPI glideslope (2 red #ef4444, 2 white #f8fafc)
  const papiCols = ['#ef4444', '#ef4444', '#f8fafc', '#f8fafc'];
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = papiCols[i];
    const pOff = -0.34 + i * 0.065;
    dot(ctx, a === 'x' ? -0.22 : pOff, a === 'x' ? pOff : -0.22, 0.028);
  }
}

/** Draw a ground-level line segment in tile space. */
function line(ctx, u0, v0, u1, v1, z) {
  const a = [(u0 - v0) * HALF_W, (u0 + v0) * HALF_H - z];
  const b = [(u1 - v1) * HALF_W, (u1 + v1) * HALF_H - z];
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
}

/** Small light dot at ground level. */
function dot(ctx, u, v, r) {
  const x = (u - v) * HALF_W, y = (u + v) * HALF_H;
  ctx.beginPath();
  ctx.arc(x, y, r * HALF_W, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * 3-D airport object for a footprint part on a single tile (terminal, tower, hangar).
 * @param {'terminal'|'tower'|'hangar'} part
 * @param {number} variant small hash variant (colour / window variation)
 */
export function airportObject(part, variant) {
  const v = variant & 1;
  return cache.get(`ao:${part}:${v}`, () => makeSprite(TILE_W + 16, 90, (TILE_W + 16) / 2, 80, (ctx) => {
    if (part === 'terminal') drawTerminal(ctx, v);
    else if (part === 'tower') drawTower(ctx);
    else if (part === 'verti_terminal') drawVertiTerminal(ctx, v);
    else if (part === 'verti_hangar') drawVertiHangar(ctx, v);
    else drawHangar(ctx, v);
  }));
}

/** Long glass-and-concrete terminal with jet bridge. */
function drawTerminal(ctx, v) {
  const wall = v ? '#e2e8f0' : '#d6dce4';
  box(ctx, -0.46, -0.44, 0.46, 0.2, 0, 16, wall, '#f1f5f9');
  // glass band on the two visible faces
  const edge = 'rgba(0,0,0,0)';
  poly(ctx, [-0.46, 0.2, 5, 0.46, 0.2, 5, 0.46, 0.2, 11, -0.46, 0.2, 11], 'rgba(56,189,248,0.75)', edge);
  poly(ctx, [0.46, -0.44, 5, 0.46, 0.2, 5, 0.46, 0.2, 11, 0.46, -0.44, 11], 'rgba(30,64,110,0.8)', edge);
  // roof cornice
  box(ctx, -0.48, -0.46, 0.48, 0.22, 16, 18, '#94a3b8');
  // jet bridge arms towards the apron
  box(ctx, 0.2, 0.22, 0.46, 0.34, 0, 8, '#cbd5e1', '#e2e8f0');
  box(ctx, -0.2, 0.22, 0.04, 0.34, 0, 8, '#cbd5e1', '#e2e8f0');
}

/** Control tower: slim shaft with glazed cab. */
function drawTower(ctx) {
  box(ctx, -0.12, -0.12, 0.12, 0.12, 0, 40, '#d6d3cd', '#f5f5f4');
  box(ctx, -0.22, -0.22, 0.22, 0.22, 40, 50, '#334155', '#0f172a');
  // glazing band
  poly(ctx, [-0.22, 0.22, 42, 0.22, 0.22, 42, 0.22, 0.22, 48, -0.22, 0.22, 48], 'rgba(125,211,252,0.85)');
  poly(ctx, [0.22, -0.22, 42, 0.22, 0.22, 42, 0.22, 0.22, 48, 0.22, -0.22, 48], 'rgba(56,189,248,0.8)');
  box(ctx, -0.25, -0.25, 0.25, 0.25, 50, 53, '#cbd5e1');
  // antenna mast
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(0, -53);
  ctx.lineTo(0, -68);
  ctx.stroke();
}

/** Arched hangar with door on the front face. */
function drawHangar(ctx, v) {
  const body = v ? '#e5e7eb' : '#cfd4da';
  box(ctx, -0.46, -0.38, 0.46, 0.38, 0, 10, body, '#f3f4f6');
  gableRoof(ctx, -0.46, -0.38, 0.46, 0.38, 10, 10, 'u', shade(body, 0.95));
  // door on +v face
  poly(ctx, [-0.3, 0.38, 0.5, 0.3, 0.38, 0.5, 0.3, 0.38, 8, -0.3, 0.38, 8], '#334155');
  // a few horizontal ribs
  ctx.strokeStyle = 'rgba(71,85,105,0.5)';
  ctx.lineWidth = 0.35;
  for (let z = 2; z < 8; z += 2) {
    ctx.beginPath();
    ctx.moveTo((-0.3 - 0.38) * HALF_W, (-0.3 + 0.38) * HALF_H - z);
    ctx.lineTo((0.3 - 0.38) * HALF_W, (0.3 + 0.38) * HALF_H - z);
    ctx.stroke();
  }
}

/** Age VI Vertiport modern glass-and-titanium sky-lounge terminal (no jet bridges). */
function drawVertiTerminal(ctx, v) {
  const ti = v ? '#cbd5e1' : '#d8e0e8';
  // Dark slate podium
  box(ctx, -0.44, -0.42, 0.44, 0.42, 0, 4, '#334155', '#475569');
  // Panoramic tinted glass sky-lounge volume
  box(ctx, -0.38, -0.36, 0.38, 0.36, 4, 15, '#16283d', '#1e293b');
  const edge = 'rgba(0,0,0,0)';
  poly(ctx, [-0.38, 0.362, 5.5, 0.38, 0.362, 5.5, 0.38, 0.362, 13.5, -0.38, 0.362, 13.5], 'rgba(34,211,238,0.68)', edge);
  poly(ctx, [0.382, -0.36, 5.5, 0.382, 0.36, 5.5, 0.382, 0.36, 13.5, 0.382, -0.36, 13.5], 'rgba(125,211,252,0.58)', edge);
  // Cantilevered brushed-titanium aerodynamic roof canopy
  box(ctx, -0.46, -0.44, 0.46, 0.44, 15, 17.6, ti, '#f1f5f9');
  // Glowing electric-cyan + neural-violet fascia LED strips
  poly(ctx, [-0.46, 0.442, 15.2, 0.46, 0.442, 15.2, 0.46, 0.442, 16.4, -0.46, 0.442, 16.4], '#06b6d4', edge);
  poly(ctx, [0.462, -0.44, 15.2, 0.462, 0.44, 15.2, 0.462, 0.44, 16.4, 0.462, -0.44, 16.4], '#8b5cf6', edge);
  // Compact rooftop neural air-traffic telemetry mast + cyan beacon
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(0, -17.6);
  ctx.lineTo(0, -31);
  ctx.stroke();
  ctx.fillStyle = '#22d3ee';
  ctx.beginPath();
  ctx.arc(0, -31.5, 1.8, 0, Math.PI * 2);
  ctx.fill();
}

/** Age VI Vertiport sleek titanium eVTOL charging hangar. */
function drawVertiHangar(ctx, v) {
  const ti = v ? '#cbd5e1' : '#bcc8d6';
  // Stepped brushed-titanium charging bay shell
  box(ctx, -0.44, -0.38, 0.44, 0.38, 0, 11.5, ti, '#e2e8f0');
  box(ctx, -0.36, -0.30, 0.36, 0.30, 11.5, 14.8, '#94a3b8', '#cbd5e1');
  const edge = 'rgba(0,0,0,0)';
  // Cyan & violet status fascia strips
  poly(ctx, [-0.44, 0.382, 9.6, 0.44, 0.382, 9.6, 0.44, 0.382, 11.0, -0.44, 0.382, 11.0], '#06b6d4', edge);
  poly(ctx, [0.442, -0.38, 9.6, 0.442, 0.38, 9.6, 0.442, 0.38, 11.0, 0.442, -0.38, 11.0], '#8b5cf6', edge);
  // Dark automated drone bay door on +v face framed by cyan charging rails
  poly(ctx, [-0.30, 0.384, 0.5, 0.30, 0.384, 0.5, 0.30, 0.384, 8.6, -0.30, 0.384, 8.6], '#0f172a', '#22d3ee');
  poly(ctx, [-0.22, 0.386, 1.2, 0.22, 0.386, 1.2, 0.22, 0.386, 2.2, -0.22, 0.386, 2.2], '#22d3ee', edge);
}

/**
 * Animated airport tower / helipad / vertipad overlay (radar bar, obstruction beacon, windsock).
 * Respects `isReduceMotion()`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx
 * @param {number} sy
 * @param {string} part
 * @param {number} [animFrame=0]
 * @param {number} [emissiveStrength=0]
 */
export function drawAirportAnimOverlay(ctx, sx, sy, part, animFrame = 0, emissiveStrength = 0) {
  if (!ctx) return;
  if (part !== 'tower' && part !== 'helipad' && part !== 'vertipad') return;

  const reduceMotion = isReduceMotion();
  const f = reduceMotion ? 0 : (Number(animFrame) || 0);
  const em = Number.isFinite(Number(emissiveStrength)) ? Math.max(0, Math.min(1, Number(emissiveStrength))) : 0;

  ctx.save();
  if (part === 'tower') {
    // Rotating S-band radar bar on tower roof
    const ang = reduceMotion ? 0.35 : f * 0.08;
    const span = 5.5 * Math.cos(ang);
    const ry = sy - 56;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sx - span, ry - 0.6 * Math.sin(ang));
    ctx.lineTo(sx + span, ry + 0.6 * Math.sin(ang));
    ctx.stroke();

    // Pulsing red aviation obstruction beacon with soft halo at mast tip
    const by = sy - 68;
    const pulse = reduceMotion ? 0.75 : (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(f * 0.14)));
    const haloAlpha = +(0.22 + 0.35 * pulse + 0.20 * em).toFixed(3);
    ctx.fillStyle = `rgba(239,68,68,${haloAlpha})`;
    ctx.beginPath();
    ctx.arc(sx, by, 4.5 + pulse * 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(sx, by, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fluttering white/orange windsock near tower or helipad/vertipad
  const wx = sx + (part === 'tower' ? 16 : 18);
  const wy = sy - (part === 'tower' ? 4 : 6);
  const flutter = reduceMotion ? 0 : Math.sin(f * 0.22) * 1.5;
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(wx, wy + 7);
  ctx.lineTo(wx, wy - 4);
  ctx.stroke();

  // Alternating orange (#f97316) and white (#f8fafc) windsock segments
  const segs = [
    { x0: 0, x1: 3.2, y0: -4, y1: -3.2 + flutter * 0.35, col: '#f97316' },
    { x0: 3.2, x1: 6.2, y0: -3.2 + flutter * 0.35, y1: -2.4 + flutter * 0.7, col: '#f8fafc' },
    { x0: 6.2, x1: 9.0, y0: -2.4 + flutter * 0.7, y1: -1.8 + flutter, col: '#f97316' },
  ];
  for (const s of segs) {
    ctx.strokeStyle = s.col;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(wx + s.x0, wy + s.y0);
    ctx.lineTo(wx + s.x1, wy + s.y1);
    ctx.stroke();
  }
  ctx.restore();
}

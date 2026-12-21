/**
 * Dedicated 2.5D Battle Explosions, Hit Sparks & Aura Shockwave VFX.
 *
 * Pure Canvas 2D procedural VFX renderer with zero DOM globals and zero external
 * dependencies. All numeric inputs are guarded against NaN/Infinity, and every
 * ctx.save() is strictly paired with ctx.restore().
 *
 * Exports:
 *  - BATTLE_VFX_KINDS
 *  - drawBattleVfxEvent(ctx, event, opts)
 */

import { tileToScreen, TILE_W } from '../iso.js';
import { getDayHour } from '../../simulation/dayCycle.js';

export const BATTLE_VFX_KINDS = Object.freeze([
  'explosion',
  'hit_spark',
  'heal_pulse',
  'shaman_heal',
  'city_capture',
]);

const TWO_PI = Math.PI * 2;

// ---------------------------------------------------------------------------
// Safe math & color helpers
// ---------------------------------------------------------------------------

function safeNum(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function clamp(v, min, max) {
  const n = safeNum(v, min);
  return n < min ? min : n > max ? max : n;
}

function parseHexColor(hex) {
  if (typeof hex !== 'string') return [59, 130, 246];
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  } else if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return [59, 130, 246];
}

function rgbaFromHex(hex, alpha = 1) {
  const [r, g, b] = parseHexColor(hex);
  const a = clamp(alpha, 0, 1);
  return `rgba(${r},${g},${b},${a.toFixed(3)})`;
}

function drawEllipse(ctx, cx, cy, rx, ry, fill, stroke = null, lineWidth = 1) {
  const arx = Math.max(0.1, safeNum(rx, 1));
  const ary = Math.max(0.1, safeNum(ry, 1));
  ctx.beginPath();
  ctx.ellipse(safeNum(cx, 0), safeNum(cy, 0), arx, ary, 0, 0, TWO_PI);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(0.1, safeNum(lineWidth, 1));
    ctx.stroke();
  }
}

function drawRadialGlow(ctx, cx, cy, r, innerColor, outerColor) {
  const nr = Math.max(0.5, safeNum(r, 4));
  const x = safeNum(cx, 0);
  const y = safeNum(cy, 0);
  const grad = ctx.createRadialGradient(x, y, nr * 0.08, x, y, nr);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(1, outerColor);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, nr, 0, TWO_PI);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// VFX Kind Renderers
// ---------------------------------------------------------------------------

function drawExplosionVfx(ctx, progress, radius, nightAlpha) {
  const fade = clamp(1 - progress, 0, 1);
  const expand = Math.pow(progress, 0.55);
  const r = Math.max(8, radius);

  // Night illumination flash
  if (nightAlpha > 0.1 || progress < 0.65) {
    const glowStrength = clamp((0.55 + nightAlpha * 0.45) * fade, 0, 1);
    drawRadialGlow(
      ctx,
      0,
      -4 * expand,
      r * (1.2 + expand * 0.9),
      `rgba(253,224,71,${glowStrength.toFixed(3)})`,
      'rgba(249,115,22,0)',
    );
  }

  // Outer billowing smoke ring (2.5D isometric foreshortening)
  const smokeR = r * (0.45 + expand * 0.95);
  const smokeAlpha = clamp(Math.sin(progress * Math.PI) * 0.55, 0, 0.7);
  for (let i = 0; i < 6; i++) {
    const a = (i * TWO_PI) / 6 + progress * 0.6;
    const sx = Math.cos(a) * smokeR * 0.55;
    const sy = Math.sin(a) * smokeR * 0.28 - expand * 8.0;
    const puffR = r * (0.24 + expand * 0.28);
    drawEllipse(ctx, sx, sy, puffR, puffR * 0.78, `rgba(71,85,105,${smokeAlpha.toFixed(3)})`);
  }

  // Ground blast shockwave ring
  drawEllipse(
    ctx,
    0,
    1.5,
    r * (0.3 + expand * 1.15),
    r * (0.16 + expand * 0.58),
    null,
    `rgba(251,146,60,${(0.75 * fade).toFixed(3)})`,
    Math.max(0.8, 2.6 * fade),
  );

  // Layered orange fireball & white-hot expanding core
  if (progress < 0.85) {
    const coreScale = Math.sin(clamp(progress / 0.85, 0, 1) * Math.PI);
    drawEllipse(
      ctx,
      0,
      -3.5 * expand,
      r * 0.52 * coreScale + 2,
      r * 0.42 * coreScale + 2,
      `rgba(249,115,22,${(0.85 * fade).toFixed(3)})`,
    );
    drawEllipse(
      ctx,
      0,
      -4.0 * expand,
      r * 0.28 * coreScale + 1,
      r * 0.24 * coreScale + 1,
      `rgba(254,249,195,${(0.95 * fade).toFixed(3)})`,
    );
  }

  // Radial fiery debris streaks flying outward
  const debrisCount = 7;
  ctx.lineCap = 'round';
  for (let i = 0; i < debrisCount; i++) {
    const a = -Math.PI * 0.9 + (i / (debrisCount - 1)) * Math.PI * 0.8 - 0.1;
    const dist = r * (0.2 + expand * 1.25);
    const tail = Math.max(0, dist - r * 0.35 * fade);
    const dx1 = Math.cos(a) * tail;
    const dy1 = Math.sin(a) * tail * 0.72 - expand * 4.0;
    const dx2 = Math.cos(a) * dist;
    const dy2 = Math.sin(a) * dist * 0.72 - expand * 4.0;
    ctx.strokeStyle = i % 2 === 0
      ? `rgba(254,240,138,${(0.9 * fade).toFixed(3)})`
      : `rgba(251,146,60,${(0.85 * fade).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.8, 1.8 * fade);
    ctx.beginPath();
    ctx.moveTo(dx1, dy1);
    ctx.lineTo(dx2, dy2);
    ctx.stroke();
  }
}

function drawHitSparkVfx(ctx, progress, radius, accentColor, nightAlpha) {
  const fade = clamp(1 - progress, 0, 1);
  const r = Math.max(6, radius * 0.7);
  const pulse = Math.sin(progress * Math.PI);

  if (nightAlpha > 0.15) {
    drawRadialGlow(
      ctx,
      0,
      -4,
      r * (0.8 + nightAlpha * 0.6) * fade,
      `rgba(254,249,195,${(0.75 * fade).toFixed(3)})`,
      'rgba(250,204,21,0)',
    );
  }

  // Crisp directional golden-white impact star
  const starR = r * (0.45 + 0.55 * pulse);
  ctx.save();
  ctx.translate(0, -4);
  ctx.rotate(progress * 0.45);
  ctx.fillStyle = `rgba(254,249,195,${(0.95 * fade).toFixed(3)})`;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? starR : starR * 0.28;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Flying spark flecks
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI * 0.85 + i * 0.65;
    const d0 = r * (0.25 + progress * 0.75);
    const d1 = d0 + r * 0.38 * fade;
    ctx.strokeStyle = i % 2 === 0
      ? `rgba(253,224,71,${(0.9 * fade).toFixed(3)})`
      : rgbaFromHex(accentColor, 0.85 * fade);
    ctx.lineWidth = Math.max(0.8, 1.5 * fade);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * d0, -4 + Math.sin(a) * d0 * 0.75);
    ctx.lineTo(Math.cos(a) * d1, -4 + Math.sin(a) * d1 * 0.75);
    ctx.stroke();
  }
}

function drawHealPulseVfx(ctx, progress, radius, nightAlpha) {
  const fade = clamp(1 - progress, 0, 1);
  const expand = Math.pow(progress, 0.7);
  const r = Math.max(8, radius);

  // Soft emerald/gold aura glow
  drawRadialGlow(
    ctx,
    0,
    -6 * expand,
    r * (0.85 + expand * 0.55),
    `rgba(110,231,183,${clamp((0.42 + nightAlpha * 0.35) * fade, 0, 0.85).toFixed(3)})`,
    'rgba(16,185,129,0)',
  );

  // Ascending dual isometric rings
  const ringY = 1.0 - expand * 12.0;
  drawEllipse(
    ctx,
    0,
    ringY,
    r * (0.35 + expand * 0.85),
    r * (0.18 + expand * 0.42),
    null,
    `rgba(52,211,153,${(0.85 * fade).toFixed(3)})`,
    Math.max(0.9, 2.2 * fade),
  );
  drawEllipse(
    ctx,
    0,
    ringY - 3.5,
    r * (0.22 + expand * 0.62),
    r * (0.11 + expand * 0.31),
    null,
    `rgba(253,224,71,${(0.78 * fade).toFixed(3)})`,
    Math.max(0.7, 1.4 * fade),
  );

  // Floating '+' sparkles
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + progress * 1.4;
    const px = Math.cos(a) * r * (0.45 + expand * 0.3);
    const py = -4.0 - expand * 16.0 - (i % 2) * 4.5;
    const sz = 2.2 * (0.6 + 0.4 * fade);
    ctx.strokeStyle = i % 2 === 0
      ? `rgba(110,231,183,${(0.95 * fade).toFixed(3)})`
      : `rgba(254,240,138,${(0.95 * fade).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(px - sz, py);
    ctx.lineTo(px + sz, py);
    ctx.moveTo(px, py - sz);
    ctx.lineTo(px, py + sz);
    ctx.stroke();
  }
}

/* Shaman Healing Pulse caster feedback: a compact, cheap teal-green magic burst that reads
 * with the Recover clip's green staff glow. Flat rings / strokes only (no gradients, shadows,
 * or per-patient scaling); event.radius is the pulse's tile radius (4.5), mapped to a small
 * caster ring so one successful pulse draws one readable feedback rather than one per patient. */
function drawShamanHealVfx(ctx, progress, radius, nightAlpha) {
  const fade = clamp(1 - progress, 0, 1);
  const expand = Math.pow(progress, 0.65);
  const r = clamp(radius * 5.5, 18, 40);
  const boost = 0.78 + clamp(nightAlpha, 0, 1) * 0.2;

  // Soft flat teal core (single translucent ellipse, no radial gradient)
  drawEllipse(
    ctx,
    0,
    -3 - expand * 2,
    r * (0.4 + expand * 0.26),
    r * (0.2 + expand * 0.13),
    'rgba(45,212,191,' + (0.15 * fade).toFixed(3) + ')',
  );

  // Expanding green ground ring (isometric 2:1)
  drawEllipse(
    ctx,
    0,
    1.0,
    r * (0.32 + expand * 0.96),
    r * (0.16 + expand * 0.48),
    null,
    'rgba(52,211,153,' + (boost * fade).toFixed(3) + ')',
    Math.max(1.0, 2.4 * fade),
  );

  // Inner teal ring lifting toward the staff head at clip midpoint
  drawEllipse(
    ctx,
    0,
    -4.5 * expand,
    r * (0.2 + expand * 0.62),
    r * (0.1 + expand * 0.31),
    null,
    'rgba(45,212,191,' + (0.82 * boost * fade).toFixed(3) + ')',
    Math.max(0.8, 1.6 * fade),
  );

  // Rising '+' glyphs (flat strokes; mint and teal-green, odd/even alternating)
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI * 0.9 + (i / 4) * Math.PI * 0.8;
    const gx = Math.cos(a) * r * (0.4 + expand * 0.36);
    const gy = -8 - expand * 21 - ((i * 7) % 11) + Math.sin(a) * r * 0.16;
    const gs = 2.1 + (i % 2) * 0.9;
    ctx.strokeStyle = i % 2 === 0
      ? 'rgba(110,231,183,' + (0.95 * fade).toFixed(3) + ')'
      : 'rgba(94,234,212,' + (0.9 * fade).toFixed(3) + ')';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(gx - gs, gy);
    ctx.lineTo(gx + gs, gy);
    ctx.moveTo(gx, gy - gs);
    ctx.lineTo(gx, gy + gs);
    ctx.stroke();
  }
}

function drawCityCaptureVfx(ctx, progress, radius, teamColor, nightAlpha) {
  const fade = clamp(1 - progress, 0, 1);
  const expand = Math.pow(progress, 0.6);
  const r = Math.max(16, radius);

  // Grand radiant team-colored ground glow
  drawRadialGlow(
    ctx,
    0,
    -6 * expand,
    r * (0.9 + expand * 0.9),
    rgbaFromHex(teamColor, clamp((0.45 + nightAlpha * 0.35) * fade, 0, 0.85)),
    rgbaFromHex(teamColor, 0),
  );

  // Primary expanding teamColor shockwave ring
  drawEllipse(
    ctx,
    0,
    1.5,
    r * (0.35 + expand * 1.45),
    r * (0.18 + expand * 0.72),
    null,
    rgbaFromHex(teamColor, 0.92 * fade),
    Math.max(1.2, 3.6 * fade),
  );

  // Secondary inner golden triumph ring
  if (progress > 0.12) {
    const p2 = (progress - 0.12) / 0.88;
    const f2 = 1 - p2;
    drawEllipse(
      ctx,
      0,
      1.0 - p2 * 8.0,
      r * (0.25 + p2 * 1.05),
      r * (0.13 + p2 * 0.52),
      null,
      `rgba(250,204,21,${(0.85 * f2).toFixed(3)})`,
      Math.max(0.8, 2.0 * f2),
    );
  }

  // Rising golden banner sparks
  for (let i = 0; i < 8; i++) {
    const a = (i * TWO_PI) / 8 + progress * 0.9;
    const sx = Math.cos(a) * r * (0.3 + expand * 0.75);
    const sy = -2.0 - expand * (18.0 + (i % 3) * 5.0);
    const s = (1.6 + (i % 2) * 0.7) * fade;
    ctx.fillStyle = i % 3 === 0
      ? rgbaFromHex(teamColor, 0.95 * fade)
      : `rgba(254,240,138,${(0.95 * fade).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(sx, sy - s * 1.5);
    ctx.lineTo(sx + s, sy);
    ctx.lineTo(sx, sy + s * 1.5);
    ctx.lineTo(sx - s, sy);
    ctx.closePath();
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// Public Entry Point
// ---------------------------------------------------------------------------

/**
 * Render an animated 2.5D battle VFX event at `(opts.x, opts.y)`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} event - `{ kind, color, radius, ttl, maxTtl }`
 * @param {{
 *   x?: number,
 *   y?: number,
 *   scale?: number,
 *   nightAlpha?: number,
 *   timeSec?: number,
 * }} [opts]
 */
export function drawBattleVfxEvent(ctx, event, opts = {}) {
  if (!ctx || !event) return;

  const x = safeNum(opts?.x, 0);
  const y = safeNum(opts?.y, 0);
  const scale = safeNum(opts?.scale, 1);
  if (!(scale > 0)) return;

  const maxTtl = safeNum(event.maxTtl, 30);
  const ttl = safeNum(event.ttl, maxTtl * 0.5);
  const progress = maxTtl > 0 ? clamp(1 - ttl / maxTtl, 0, 1) : 0.5;
  if (progress >= 0.999) return;

  const nightAlpha = clamp(safeNum(opts?.nightAlpha, 0), 0, 1);
  const radius = Math.max(4, safeNum(event.radius, 18));
  const color = typeof event.color === 'string' && event.color.length > 0 ? event.color : '#facc15';
  const kind = typeof event.kind === 'string' ? event.kind : 'explosion';

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  switch (kind) {
    case 'explosion':
      drawExplosionVfx(ctx, progress, radius, nightAlpha);
      break;
    case 'hit_spark':
      drawHitSparkVfx(ctx, progress, radius, color, nightAlpha);
      break;
    case 'heal_pulse':
      drawHealPulseVfx(ctx, progress, radius, nightAlpha);
      break;
    case 'shaman_heal':
      drawShamanHealVfx(ctx, progress, radius, nightAlpha);
      break;
    case 'city_capture':
      drawCityCaptureVfx(ctx, progress, radius, color, nightAlpha);
      break;
    default:
      drawExplosionVfx(ctx, progress, radius, nightAlpha);
      break;
  }

  ctx.restore();
}


// ---------------------------------------------------------------------------
// Strategic Missile Arc, Exhaust & Target Reticle Renderer
// ---------------------------------------------------------------------------

function computeNightAlphaFromState(state) {
  if (!state) return 0;
  const h = ((Number(getDayHour(state)) || 12) % 24 + 24) % 24;
  if (h >= 20.5 || h <= 4.5) return 1;
  if (h >= 7.5 && h <= 17.5) return 0;
  if (h > 17.5 && h < 20.5) return (h - 17.5) / 3.0;
  return (7.5 - h) / 3.0;
}

function projectMissileTile(tx, ty, cam, tileSize) {
  const scaleRatio = Number.isFinite(tileSize) && tileSize > 0 ? tileSize / TILE_W : 1;
  const wp = tileToScreen(tx, ty, 0);
  const wx = wp.x * scaleRatio;
  const wy = wp.y * scaleRatio;
  if (cam && typeof cam.worldToScreen === 'function') {
    return cam.worldToScreen(wx, wy);
  }
  const zoom = Number.isFinite(cam?.zoom) && cam.zoom > 0 ? cam.zoom : 1;
  return {
    x: (wx - safeNum(cam?.x, 0)) * zoom + safeNum(cam?.viewW, 1280) * 0.5,
    y: (wy - safeNum(cam?.y, 0)) * zoom + safeNum(cam?.viewH, 720) * 0.5,
  };
}

/**
 * Render an in-flight strategic ballistic missile with parabolic arc elevation,
 * ground shadow, pulsing red/amber target reticle, smoke contrail, oriented
 * rocket body, and glowing exhaust flame.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} missile - `{ startX, startY, x, y, targetX, targetY, splashRadius, progress, intercepted }`
 * @param {object} cam - Camera (`worldToScreen`, `zoom`, `viewW`, `viewH`)
 * @param {number} [tileSize=64] - Reference tile width in world pixels
 * @param {object|null} [state=null] - Simulation state (for deterministic `tick` & night lighting)
 */
export function drawStrategicMissile(ctx, missile, cam, tileSize = TILE_W, state = null) {
  if (!ctx || !missile || missile.intercepted) return;

  const startX = safeNum(missile.startX, safeNum(missile.x, 0));
  const startY = safeNum(missile.startY, safeNum(missile.y, 0));
  const targetX = safeNum(missile.targetX, safeNum(missile.x, 0));
  const targetY = safeNum(missile.targetY, safeNum(missile.y, 0));
  const curX = safeNum(missile.x, startX);
  const curY = safeNum(missile.y, startY);

  const totalDist = Math.hypot(targetX - startX, targetY - startY);
  const curDist = Math.hypot(curX - startX, curY - startY);
  const t = Number.isFinite(missile.progress)
    ? clamp(missile.progress, 0, 1)
    : totalDist > 0.001
      ? clamp(curDist / totalDist, 0, 1)
      : 1;

  const zoom = Number.isFinite(cam?.zoom) && cam.zoom > 0 ? cam.zoom : 1;
  const viewW = Number.isFinite(cam?.viewW) && cam.viewW > 0 ? cam.viewW : 1280;
  const viewH = Number.isFinite(cam?.viewH) && cam.viewH > 0 ? cam.viewH : 720;

  const pStart = projectMissileTile(startX, startY, cam, tileSize);
  const pTarget = projectMissileTile(targetX, targetY, cam, tileSize);
  const pGround = projectMissileTile(curX, curY, cam, tileSize);

  const arcH = clamp(totalDist * 14, 48, 180) * zoom;
  const elevY = 4 * arcH * t * (1 - t);
  const mx = pGround.x;
  const my = pGround.y - elevY;

  // Generous viewport culling: skip only if missile AND target reticle are off-screen
  const margin = 170 * zoom;
  const mOff = mx < -margin || mx > viewW + margin || my < -margin || my > viewH + margin;
  const tOff = pTarget.x < -margin || pTarget.x > viewW + margin || pTarget.y < -margin || pTarget.y > viewH + margin;
  if (mOff && tOff) return;

  const tick = safeNum(state?.tick, 0);
  const timeSec = tick / 60;
  const nightAlpha = computeNightAlphaFromState(state);

  ctx.save();

  // 1. Pulsing red/amber target reticle at (targetX, targetY)
  if (!tOff) {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 8.0);
    const splashTiles = clamp(safeNum(missile.splashRadius, 3.6), 1.5, 8);
    const retRx = clamp(splashTiles * 7.2 * zoom, 12 * zoom, 38 * zoom);
    const retRy = retRx * 0.5;

    // Expanding radar lock ring
    const ringPhase = (timeSec * 1.4) % 1;
    drawEllipse(
      ctx,
      pTarget.x,
      pTarget.y,
      retRx * (0.45 + ringPhase * 0.75),
      retRy * (0.45 + ringPhase * 0.75),
      null,
      `rgba(245,158,11,${((1 - ringPhase) * 0.65).toFixed(3)})`,
      Math.max(1.0, 1.8 * zoom),
    );

    // Outer dashed crimson lock-on ring
    ctx.save();
    ctx.strokeStyle = `rgba(239,68,68,${(0.55 + 0.35 * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.2, 1.9 * zoom);
    ctx.setLineDash([5 * zoom, 4 * zoom]);
    ctx.beginPath();
    ctx.ellipse(pTarget.x, pTarget.y, retRx, retRy, 0, 0, TWO_PI);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Inner amber ring & crosshair ticks
    drawEllipse(
      ctx,
      pTarget.x,
      pTarget.y,
      retRx * 0.42,
      retRy * 0.42,
      `rgba(239,68,68,${(0.12 + 0.1 * pulse).toFixed(3)})`,
      `rgba(251,191,36,${(0.7 + 0.25 * pulse).toFixed(3)})`,
      Math.max(1.0, 1.3 * zoom),
    );

    const ch = retRx * 0.68;
    const chY = retRy * 0.68;
    ctx.strokeStyle = `rgba(254,240,138,${(0.75 + 0.25 * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.0, 1.2 * zoom);
    ctx.beginPath();
    ctx.moveTo(pTarget.x - ch, pTarget.y);
    ctx.lineTo(pTarget.x - ch * 0.35, pTarget.y);
    ctx.moveTo(pTarget.x + ch * 0.35, pTarget.y);
    ctx.lineTo(pTarget.x + ch, pTarget.y);
    ctx.moveTo(pTarget.x, pTarget.y - chY);
    ctx.lineTo(pTarget.x, pTarget.y - chY * 0.35);
    ctx.moveTo(pTarget.x, pTarget.y + chY * 0.35);
    ctx.lineTo(pTarget.x, pTarget.y + chY);
    ctx.stroke();
  }

  // 2. Ground shadow beneath elevated missile
  const altScale = clamp(1 - (elevY / Math.max(40, arcH)) * 0.42, 0.45, 1);
  drawEllipse(
    ctx,
    pGround.x,
    pGround.y + 2 * zoom,
    9.5 * zoom * altScale,
    4.6 * zoom * altScale,
    `rgba(15,23,42,${(0.32 * altScale).toFixed(3)})`,
  );

  // 3. Smoke contrail along parabolic arc behind missile
  const dxScreen = pTarget.x - pStart.x;
  const dyScreen = pTarget.y - pStart.y;
  for (let i = 1; i <= 9; i++) {
    const bt = Math.max(0, t - i * 0.026);
    if (bt <= 0 && i > 1) break;
    const bx = pStart.x + dxScreen * bt;
    const by = pStart.y + dyScreen * bt - 4 * arcH * bt * (1 - bt);
    const fade = 1 - i / 10;
    const puffR = (2.2 + i * 0.55) * zoom;
    drawEllipse(
      ctx,
      bx,
      by,
      puffR,
      puffR * 0.8,
      `rgba(203,213,225,${(0.45 * fade).toFixed(3)})`,
    );
  }

  // 4. Rocket body oriented along trajectory tangent + glowing exhaust flame
  const dArcDy = -4 * arcH * (1 - 2 * t);
  const angle = Math.atan2(dyScreen + dArcDy, dxScreen);

  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(angle);
  ctx.scale(zoom, zoom);

  // Glowing exhaust flame & night bloom
  const flicker = 0.85 + 0.15 * Math.sin(timeSec * 32.0 + safeNum(missile.id, 0));
  const flameLen = 11.5 * flicker;
  drawRadialGlow(
    ctx,
    -10.5,
    0,
    (11.0 + nightAlpha * 7.5) * flicker,
    'rgba(254,240,138,0.88)',
    'rgba(249,115,22,0)',
  );
  ctx.beginPath();
  ctx.moveTo(-8.0, -2.5);
  ctx.lineTo(-8.0 - flameLen, 0);
  ctx.lineTo(-8.0, 2.5);
  ctx.closePath();
  ctx.fillStyle = '#f97316';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-8.0, -1.3);
  ctx.lineTo(-8.0 - flameLen * 0.62, 0);
  ctx.lineTo(-8.0, 1.3);
  ctx.closePath();
  ctx.fillStyle = '#fef9c3';
  ctx.fill();

  // Tail stabilizing fins
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.moveTo(-8.0, -2.1);
  ctx.lineTo(-10.8, -5.0);
  ctx.lineTo(-4.8, -2.1);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-8.0, 2.1);
  ctx.lineTo(-10.8, 5.0);
  ctx.lineTo(-4.8, 2.1);
  ctx.closePath();
  ctx.fill();

  // Sleek strategic missile fuselage
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(-8.0, -2.3, 14.2, 4.6);
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(-8.0, 0.4, 14.2, 1.9);
  // Crimson hazard band & warhead nosecone
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(1.5, -2.3, 2.2, 4.6);
  ctx.beginPath();
  ctx.moveTo(6.2, -2.3);
  ctx.lineTo(12.2, 0);
  ctx.lineTo(6.2, 2.3);
  ctx.closePath();
  ctx.fillStyle = '#dc2626';
  ctx.fill();
  ctx.strokeStyle = '#7f1d1d';
  ctx.lineWidth = 0.6;
  ctx.stroke();

  ctx.restore();
  ctx.restore();
}


// ---------------------------------------------------------------------------
// Sonar Sweep & Trade Caravan Route VFX
// ---------------------------------------------------------------------------

/**
 * Draw a subtle translucent cyan/teal isometric sonar ring & rotating sweep line
 * for `destroyer`, `air_defense_turret`, and `aircraft_carrier`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Screen X coordinate
 * @param {number} y - Screen Y coordinate
 * @param {number} radiusPx - Outer isometric horizontal radius in screen pixels
 * @param {number} [timeSec=0] - Deterministic animation time in seconds
 */
export function drawSonarSweep(ctx, x, y, radiusPx, timeSec = 0) {
  if (!ctx) return;
  const cx = safeNum(x, 0);
  const cy = safeNum(y, 0);
  const rx = safeNum(radiusPx, 42);
  if (!(rx > 1)) return;
  const ry = rx * 0.5;
  const t = safeNum(timeSec, 0);

  ctx.save();

  // Subtle translucent teal field tint
  drawEllipse(ctx, cx, cy, rx, ry, 'rgba(6,182,212,0.06)', 'rgba(34,211,238,0.28)', 1.0);

  // Inner reference range ring
  drawEllipse(ctx, cx, cy, rx * 0.54, ry * 0.54, null, 'rgba(20,184,166,0.22)', 0.85);

  // Expanding sonar ping wave
  const ping = ((t * 0.55) % 1 + 1) % 1;
  drawEllipse(
    ctx,
    cx,
    cy,
    rx * (0.15 + ping * 0.85),
    ry * (0.15 + ping * 0.85),
    null,
    `rgba(103,232,249,${((1 - ping) * 0.42).toFixed(3)})`,
    1.1,
  );

  // Trailing translucent sweep wedge (projected onto 2:1 iso ellipse)
  const sweepAngle = (t * 1.65) % TWO_PI;
  const wedgeArc = 0.55;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const a = sweepAngle - wedgeArc * (1 - i / steps);
    ctx.lineTo(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(34,211,238,0.14)';
  ctx.fill();

  // Crisp rotating leading sweep line
  const lx = cx + Math.cos(sweepAngle) * rx;
  const ly = cy + Math.sin(sweepAngle) * ry;
  ctx.strokeStyle = 'rgba(103,232,249,0.72)';
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(lx, ly);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draw a subtle animated gold dashed trade caravan route connecting two hub
 * screen points `(fromX, fromY)` and `(toX, toY)`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} fromX - Origin hub screen X
 * @param {number} fromY - Origin hub screen Y
 * @param {number} toX - Destination hub screen X
 * @param {number} toY - Destination hub screen Y
 * @param {number} [timeSec=0] - Deterministic animation time in seconds
 */
export function drawTradeCaravanRoute(ctx, fromX, fromY, toX, toY, timeSec = 0) {
  if (!ctx) return;
  const x0 = safeNum(fromX, 0);
  const y0 = safeNum(fromY, 0);
  const x1 = safeNum(toX, 0);
  const y1 = safeNum(toY, 0);
  if (Math.hypot(x1 - x0, y1 - y0) < 2) return;
  const t = safeNum(timeSec, 0);

  ctx.save();
  ctx.lineCap = 'round';

  // Soft warm gold under-glow
  ctx.strokeStyle = 'rgba(245,158,11,0.18)';
  ctx.lineWidth = 4.0;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();

  // Animated marching gold dashes
  ctx.strokeStyle = 'rgba(250,204,21,0.68)';
  ctx.lineWidth = 1.65;
  ctx.setLineDash([7, 6]);
  ctx.lineDashOffset = -(t * 22.0);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle gold hub endpoint pips
  drawEllipse(ctx, x0, y0, 3.6, 1.9, 'rgba(250,204,21,0.35)', 'rgba(253,224,71,0.8)', 0.9);
  drawEllipse(ctx, x1, y1, 3.6, 1.9, 'rgba(250,204,21,0.35)', 'rgba(253,224,71,0.8)', 0.9);

  ctx.restore();
}

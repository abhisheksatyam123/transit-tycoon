/**
 * Dedicated Rise of Nations 2.5D Unit Models & Animations.
 *
 * Pure Canvas2D procedural art (zero raster assets, zero DOM globals).
 * Supports: `general`, `spy`, `commando`, `supply_wagon`, `flamethrower`,
 * `aa_gun`, `attack_helicopter`, and `aircraft_carrier`.
 *
 * Guarantees balanced ctx.save()/ctx.restore() and finite numeric draw args.
 */

import { computeUnitPose } from '../civAnim.js';

const TWO_PI = Math.PI * 2;

/**
 * Supported Rise of Nations unit model type IDs.
 * @type {ReadonlyArray<string>}
 */
export const RON_UNIT_MODEL_TYPES = Object.freeze([
  'general',
  'spy',
  'commando',
  'supply_wagon',
  'flamethrower',
  'aa_gun',
  'attack_helicopter',
  'aircraft_carrier',
]);

/* -------------------------------------------------------------------------- */
/* Numeric, Color & Drawing Helpers                                           */
/* -------------------------------------------------------------------------- */

function num(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function parseHex(hex) {
  if (typeof hex !== 'string') return null;
  const s = hex.trim();
  if (!s.startsWith('#')) return null;
  if (s.length === 4) {
    const r = parseInt(s[1] + s[1], 16);
    const g = parseInt(s[2] + s[2], 16);
    const b = parseInt(s[3] + s[3], 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return { r, g, b };
  }
  if (s.length === 7) {
    const r = parseInt(s.slice(1, 3), 16);
    const g = parseInt(s.slice(3, 5), 16);
    const b = parseInt(s.slice(5, 7), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return { r, g, b };
  }
  return null;
}

function shade(color, factor) {
  const rgb = parseHex(color);
  if (!rgb) return typeof color === 'string' && color.trim() ? color : '#3b82f6';
  const r = clamp(Math.round(rgb.r * factor), 0, 255);
  const g = clamp(Math.round(rgb.g * factor), 0, 255);
  const b = clamp(Math.round(rgb.b * factor), 0, 255);
  return `rgb(${r},${g},${b})`;
}

function rgbaFromHex(color, alpha) {
  const a = clamp(num(alpha, 1), 0, 1);
  const rgb = parseHex(color);
  if (!rgb) return `rgba(59,130,246,${a.toFixed(3)})`;
  return `rgba(${rgb.r},${rgb.g},${rgb.b},${a.toFixed(3)})`;
}

function drawEllipse(ctx, cx, cy, rx, ry, fill, stroke = null, lineWidth = 1) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TWO_PI);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawGlow(ctx, x, y, radius, innerRgba, outerRgba = 'rgba(255,255,255,0)') {
  const r = Math.max(0.5, radius);
  if (typeof ctx.createRadialGradient === 'function') {
    const grad = ctx.createRadialGradient(x, y, 0.2, x, y, r);
    grad.addColorStop(0, innerRgba);
    grad.addColorStop(1, outerRgba);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = innerRgba;
  }
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TWO_PI);
  ctx.fill();
}

function drawPoly(ctx, pts, fill, stroke = null, lineWidth = 1) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawSpokedWheel(ctx, cx, cy, r, angle, rimCol = '#5c2d0c', spokeCol = '#b45309') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(0.88, 1);

  ctx.strokeStyle = rimCol;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.5, r), 0, TWO_PI);
  ctx.stroke();

  ctx.strokeStyle = spokeCol;
  ctx.lineWidth = 0.85;
  for (let i = 0; i < 6; i++) {
    const a = angle + (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.stroke();
  }
  drawEllipse(ctx, 0, 0, 1.3, 1.3, '#64748b', '#1e293b', 0.5);
  ctx.restore();
}

function drawTireWheel(ctx, cx, cy, r, angle) {
  ctx.save();
  ctx.translate(cx, cy);
  drawEllipse(ctx, 0, 0, r, r, '#1f2937', '#0f172a', 0.9);
  drawEllipse(ctx, 0, 0, r * 0.52, r * 0.52, '#64748b', '#334155', 0.6);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 0.7;
  for (let i = 0; i < 4; i++) {
    const a = angle + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r * 0.48, Math.sin(a) * r * 0.48);
    ctx.stroke();
  }
  ctx.restore();
}

function drawContactShadow(ctx, rx, ry, alpha = 0.32, yOff = 0) {
  drawEllipse(ctx, 0, yOff, rx, ry, `rgba(15,23,42,${clamp(alpha, 0, 1).toFixed(3)})`);
}

function drawSelectionRing(ctx, rx, ry, teamColor, timeSec) {
  const pulse = 0.65 + 0.35 * Math.sin(timeSec * 5.2);
  ctx.save();
  ctx.strokeStyle = rgbaFromHex(teamColor, 0.72 + 0.25 * pulse);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx + 2.2, ry + 1.4, 0, 0, TWO_PI);
  ctx.stroke();
  ctx.strokeStyle = `rgba(255,255,255,${(0.35 + 0.25 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx + 3.4, ry + 2.1, 0, 0, TWO_PI);
  ctx.stroke();
  ctx.restore();
}

function resolveFacing(unit) {
  if (unit && Number.isFinite(unit.facingX) && unit.facingX !== 0) {
    return unit.facingX < 0 ? -1 : 1;
  }
  if (unit && Number.isFinite(unit.vx) && Math.abs(unit.vx) > 0.01) {
    return unit.vx < 0 ? -1 : 1;
  }
  if (unit && Number.isFinite(unit.dir)) {
    const d = ((Math.round(unit.dir) % 8) + 8) % 8;
    if (d >= 3 && d <= 5) return -1;
  }
  return 1;
}

function resolvePoseState(unit, animPose, timeSec) {
  let pose = animPose;
  if (!pose && unit && typeof computeUnitPose === 'function') {
    const tick = Number.isFinite(unit.animTick) ? unit.animTick : Math.floor(timeSec * 20);
    try {
      pose = computeUnitPose(unit, tick);
    } catch {
      pose = null;
    }
  }
  const action = String(unit?.action || unit?.state || pose?.action || 'idle').toLowerCase();
  const isMoving =
    action === 'walk' ||
    action === 'move' ||
    action === 'march' ||
    action === 'patrol' ||
    action === 'haul' ||
    (unit && (Math.abs(num(unit.vx, 0)) > 0.02 || Math.abs(num(unit.vy, 0)) > 0.02));
  const isAttacking =
    action === 'attack' ||
    action === 'fire' ||
    action === 'shoot' ||
    action === 'sabotage' ||
    action === 'scan' ||
    Boolean(pose?.emitMuzzle) ||
    num(pose?.attackPhase, 0) > 0.01;
  const isActive = isAttacking || action === 'ability' || action === 'intel' || action === 'buff';

  const stridePhase = isMoving ? timeSec * 8.5 : timeSec * 1.6;
  const leftLeg = Number.isFinite(pose?.leftLeg)
    ? pose.leftLeg
    : isMoving
      ? Math.sin(stridePhase) * 0.55
      : 0;
  const rightLeg = Number.isFinite(pose?.rightLeg)
    ? pose.rightLeg
    : isMoving
      ? -Math.sin(stridePhase) * 0.55
      : 0;
  const bobY = Number.isFinite(pose?.bobY)
    ? pose.bobY
    : isMoving
      ? Math.abs(Math.sin(stridePhase)) * -1.8
      : Math.sin(timeSec * 2.4) * 0.45;
  const attackPhase = Number.isFinite(pose?.attackPhase)
    ? clamp(pose.attackPhase, 0, 1)
    : isAttacking
      ? (timeSec * 2.2) % 1
      : 0;
  const wheelAngle = isMoving ? timeSec * 6.4 : 0;

  return {
    pose,
    action,
    isMoving,
    isAttacking,
    isActive,
    leftLeg,
    rightLeg,
    bobY,
    attackPhase,
    wheelAngle,
  };
}

/* -------------------------------------------------------------------------- */
/* 1. GENERAL (Mounted Officer + Golden Tactical Aura)                        */
/* -------------------------------------------------------------------------- */

function drawGeneral(ctx, st, opts) {
  const { eraIndex, nightAlpha, timeSec, teamColor, selected } = opts;
  const teamDark = shade(teamColor, 0.65);
  const teamLight = shade(teamColor, 1.25);

  // Pulsing golden tactical aura ring beneath
  const auraPulse = 0.5 + 0.5 * Math.sin(timeSec * 3.4);
  const auraRx = 20 + auraPulse * 3.2;
  const auraRy = 10 + auraPulse * 1.6;
  ctx.save();
  drawEllipse(
    ctx,
    0,
    0,
    auraRx,
    auraRy,
    `rgba(251,191,36,${(0.11 + 0.08 * auraPulse + nightAlpha * 0.08).toFixed(3)})`,
    `rgba(251,191,36,${(0.55 + 0.32 * auraPulse).toFixed(3)})`,
    1.5
  );
  // Subtle rotating golden command ticks on the aura ring
  ctx.strokeStyle = `rgba(254,240,138,${(0.45 + 0.35 * auraPulse).toFixed(3)})`;
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 4; i++) {
    const a = timeSec * 0.9 + (i * Math.PI) / 2;
    const x1 = Math.cos(a) * (auraRx - 2.5);
    const y1 = Math.sin(a) * (auraRy - 1.2);
    const x2 = Math.cos(a) * (auraRx + 1.8);
    const y2 = Math.sin(a) * (auraRy + 0.9);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();

  if (selected) drawSelectionRing(ctx, 15, 7.5, teamColor, timeSec);
  drawContactShadow(ctx, 14, 6.5, 0.34, 0.5);

  const bob = st.bobY * 0.9;
  const gallop = st.isMoving ? Math.sin(timeSec * 10) : Math.sin(timeSec * 2) * 0.12;

  ctx.save();
  ctx.translate(0, bob);

  // Flowing horse tail
  ctx.strokeStyle = '#1e1b18';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-11, -12);
  ctx.quadraticCurveTo(-16, -9 + gallop * 1.8, -14.5, -3.5);
  ctx.stroke();

  // Far-side legs
  ctx.strokeStyle = '#5c3a21';
  ctx.lineWidth = 2.1;
  // Back far leg
  ctx.beginPath();
  ctx.moveTo(-7, -8);
  ctx.lineTo(-8.5 - gallop * 3.2, -1);
  ctx.stroke();
  // Front far leg
  ctx.beginPath();
  ctx.moveTo(6.5, -8.5);
  ctx.lineTo(8.5 + gallop * 3.4, -1);
  ctx.stroke();

  // Warhorse torso
  drawEllipse(ctx, -0.5, -12, 11.5, 5.4, '#784421', '#3b2110', 0.9);

  // Caparison / team barding cloth with gold border
  drawPoly(
    ctx,
    [
      [-10.5, -13],
      [9.5, -13.5],
      [10.5, -7.2],
      [2, -6],
      [-9.5, -7.2],
    ],
    teamColor,
    '#fbbf24',
    1.05
  );
  // Decorative gold chevron on barding
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-4, -9.8);
  ctx.lineTo(0, -8.2);
  ctx.lineTo(4, -9.8);
  ctx.stroke();

  // Near-side legs
  ctx.strokeStyle = '#784421';
  ctx.lineWidth = 2.3;
  // Back near leg
  ctx.beginPath();
  ctx.moveTo(-5.5, -7.8);
  ctx.lineTo(-6.2 + gallop * 3.4, -0.4);
  ctx.stroke();
  // Front near leg
  ctx.beginPath();
  ctx.moveTo(5.2, -8.2);
  ctx.lineTo(6.8 - gallop * 3.5, -0.4);
  ctx.stroke();

  // Horse neck & head
  drawPoly(
    ctx,
    [
      [6.5, -14.5],
      [11.5, -22.5],
      [14.2, -21.2],
      [10.8, -11.5],
    ],
    '#784421',
    '#3b2110',
    0.8
  );
  // Horse head + steel chanfron armor
  drawPoly(
    ctx,
    [
      [10.8, -22.5],
      [17.5, -19.5],
      [16.6, -16.8],
      [11.2, -18.5],
    ],
    '#6b3c1d',
    '#3b2110',
    0.75
  );
  drawPoly(
    ctx,
    [
      [12.2, -22.2],
      [17.2, -19.8],
      [16.2, -18.6],
      [11.8, -20.5],
    ],
    '#cbd5e1',
    '#475569',
    0.6
  );
  // Mane
  ctx.strokeStyle = '#1e1b18';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(7.2, -15.5);
  ctx.lineTo(10.8, -22.2);
  ctx.stroke();

  // Mounted General torso
  drawPoly(
    ctx,
    [
      [-3.8, -15.5],
      [3.8, -15.5],
      [4.5, -25.2],
      [-4.2, -25.2],
    ],
    '#1e293b',
    '#0f172a',
    0.85
  );
  // Team coat lapels & crimson/gold sash
  drawPoly(
    ctx,
    [
      [-2.2, -25],
      [2.6, -25],
      [2.2, -16],
      [-2.2, -16],
    ],
    teamDark,
    null
  );
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-3.2, -24.5);
  ctx.lineTo(3.4, -17);
  ctx.stroke();

  // Golden epaulettes
  drawEllipse(ctx, -4.2, -24.6, 2.2, 1.3, '#f59e0b', '#fef08a', 0.7);
  drawEllipse(ctx, 4.2, -24.6, 2.2, 1.3, '#f59e0b', '#fef08a', 0.7);

  // Officer head
  drawEllipse(ctx, 0.4, -28.4, 3.0, 3.2, '#f1c27d', '#7c4d2b', 0.65);

  // Era-aware headgear: Plumed bicorne (< 5) vs Officer beret (>= 5)
  if (eraIndex < 5) {
    drawPoly(
      ctx,
      [
        [-5.2, -30.2],
        [0.4, -33.6],
        [6.2, -30.2],
        [4.5, -29.2],
        [-3.8, -29.2],
      ],
      '#0f172a',
      '#fbbf24',
      0.85
    );
    // White/gold plume
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0.8, -33.2);
    ctx.quadraticCurveTo(-2.5, -36.8, -5.2, -34.6);
    ctx.stroke();
  } else {
    drawEllipse(ctx, -0.4, -31.2, 4.2, 2.0, teamColor, '#0f172a', 0.75);
    drawEllipse(ctx, 1.8, -31.0, 1.0, 1.0, '#fbbf24');
  }

  // Waving golden command baton arm
  const waveSpeed = st.isAttacking ? 8.5 : 3.2;
  const batonAngle = -0.95 + Math.sin(timeSec * waveSpeed) * (st.isAttacking ? 0.65 : 0.35);
  ctx.save();
  ctx.translate(3.5, -23.5);
  ctx.rotate(batonAngle);
  // Arm
  ctx.strokeStyle = teamLight;
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(6.2, 0);
  ctx.stroke();
  // Golden baton
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(5.6, -0.4);
  ctx.lineTo(13.2, -2.0);
  ctx.stroke();
  // Baton finial orb
  drawEllipse(ctx, 13.5, -2.1, 1.4, 1.4, '#fef08a', '#d97706', 0.6);
  if (nightAlpha > 0.15 || st.isAttacking) {
    drawGlow(ctx, 13.5, -2.1, 6.5, 'rgba(254,240,138,0.55)');
  }
  ctx.restore();

  if (nightAlpha > 0.15) {
    drawGlow(ctx, 0, -14, 18, `rgba(251,191,36,${(nightAlpha * 0.22).toFixed(3)})`);
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 2. SPY (Trenchcoat & Fedora/Hood + Stealth Shimmer + Intel-Scan Ring)      */
/* -------------------------------------------------------------------------- */

function drawSpy(ctx, st, opts) {
  const { eraIndex, nightAlpha, timeSec, teamColor, selected } = opts;

  if (selected) drawSelectionRing(ctx, 10, 5, teamColor, timeSec);
  drawContactShadow(ctx, 7.5, 3.8, 0.25, 0.4);

  // Intel-scan ring pulse when active or attacking
  if (st.isActive) {
    const scanPhase = (timeSec * 1.4) % 1;
    const rx = 8 + scanPhase * 18;
    const ry = 4 + scanPhase * 9;
    const alpha = (1 - scanPhase) * 0.85;
    ctx.save();
    drawEllipse(
      ctx,
      0,
      0,
      rx,
      ry,
      `rgba(56,189,248,${(alpha * 0.14).toFixed(3)})`,
      `rgba(56,189,248,${alpha.toFixed(3)})`,
      1.5
    );
    // Rotating radar sweep wedge
    const sweepAngle = timeSec * 4.5;
    ctx.strokeStyle = `rgba(125,211,252,${(0.55 + nightAlpha * 0.35).toFixed(3)})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(sweepAngle) * rx, Math.sin(sweepAngle) * ry);
    ctx.stroke();
    ctx.restore();
  }

  // Subtle stealth-shimmer opacity
  const shimmer = st.isActive
    ? 0.92
    : 0.64 + 0.18 * Math.sin(timeSec * 3.8) + 0.06 * Math.cos(timeSec * 7.1);

  ctx.save();
  ctx.globalAlpha = clamp(shimmer, 0.45, 1);
  ctx.translate(0, st.bobY);

  // Striding legs
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.8, -6.5);
  ctx.lineTo(-2.5 + st.leftLeg * 5.2, -0.5);
  ctx.moveTo(1.8, -6.5);
  ctx.lineTo(2.5 + st.rightLeg * 5.2, -0.5);
  ctx.stroke();

  // Flowing dark trenchcoat silhouette
  drawPoly(
    ctx,
    [
      [-5.6, -5.2],
      [5.4, -5.2],
      [4.2, -18.2],
      [-4.2, -18.2],
    ],
    '#1e293b',
    '#0f172a',
    0.9
  );
  // Popped coat collar & subtle team-colored lapel stripe
  drawPoly(
    ctx,
    [
      [-4.4, -18.2],
      [-1.5, -20.6],
      [1.8, -20.6],
      [4.5, -18.2],
      [2.6, -15.5],
      [-2.6, -15.5],
    ],
    '#334155',
    '#0f172a',
    0.75
  );
  // Coat belt
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-4.6, -11.5);
  ctx.lineTo(4.6, -11.5);
  ctx.stroke();
  // Subtle team tie/lapel accent
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(0.8, -18.5);
  ctx.lineTo(1.1, -13.2);
  ctx.stroke();

  // Briefcase / intel scanner in front hand
  drawPoly(
    ctx,
    [
      [4.2, -10.8],
      [8.6, -10.8],
      [8.6, -7.2],
      [4.2, -7.2],
    ],
    '#0f172a',
    '#475569',
    0.7
  );
  if (st.isActive || nightAlpha > 0.15) {
    drawEllipse(ctx, 6.4, -9.0, 1.1, 1.1, '#38bdf8');
    drawGlow(ctx, 6.4, -9.0, 5.2, 'rgba(56,189,248,0.55)');
  }

  // Head in shadow
  drawEllipse(ctx, 0.2, -21.8, 2.8, 3.0, '#cbd5e1', '#1e293b', 0.65);

  // Fedora (era < 6) or stealth hood (era >= 6)
  if (eraIndex < 6) {
    // Fedora brim
    drawEllipse(ctx, 0.4, -23.6, 5.6, 1.4, '#0f172a', '#334155', 0.65);
    // Fedora crown
    drawPoly(
      ctx,
      [
        [-3.0, -23.8],
        [-2.2, -27.2],
        [2.6, -27.0],
        [3.3, -23.8],
      ],
      '#1e293b',
      '#0f172a',
      0.7
    );
    // Hatband in team color
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-2.9, -24.3);
    ctx.lineTo(3.1, -24.3);
    ctx.stroke();
  } else {
    drawPoly(
      ctx,
      [
        [-3.8, -20.5],
        [-3.2, -25.6],
        [0.6, -27.2],
        [3.8, -24.5],
        [3.4, -20.5],
      ],
      '#0f172a',
      '#38bdf8',
      0.75
    );
    // Glowing cyan monocle/HUD eye
    drawEllipse(ctx, 1.6, -22.0, 1.0, 0.7, '#38bdf8');
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 3. COMMANDO (Tactical Beret + Night NVG Visor + Suppressed Carbine + C4)   */
/* -------------------------------------------------------------------------- */

function drawCommando(ctx, st, opts) {
  const { nightAlpha, timeSec, teamColor, selected } = opts;

  if (selected) drawSelectionRing(ctx, 10, 5, teamColor, timeSec);
  drawContactShadow(ctx, 8, 4, 0.32, 0.4);

  ctx.save();
  ctx.translate(0, st.bobY);

  // Articulated combat boots & tactical trousers
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-2.0, -7.5);
  ctx.lineTo(-2.8 + st.leftLeg * 5.8, -0.5);
  ctx.moveTo(2.0, -7.5);
  ctx.lineTo(2.8 + st.rightLeg * 5.8, -0.5);
  ctx.stroke();

  // Tactical black-ops vest & torso
  drawPoly(
    ctx,
    [
      [-4.2, -7.5],
      [4.2, -7.5],
      [4.8, -17.5],
      [-4.8, -17.5],
    ],
    '#1f2937',
    '#0f172a',
    0.85
  );
  // Chest rig webbing & team shoulder patch
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-3.5, -14.5);
  ctx.lineTo(3.5, -14.5);
  ctx.moveTo(-3.5, -11.5);
  ctx.lineTo(3.5, -11.5);
  ctx.stroke();
  drawEllipse(ctx, -3.8, -16.2, 1.3, 1.1, teamColor);

  // Head
  drawEllipse(ctx, 0.3, -20.8, 2.9, 3.0, '#d6a57c', '#6b4226', 0.6);

  // Tactical beret (tilted)
  drawPoly(
    ctx,
    [
      [-4.2, -22.2],
      [-2.8, -25.2],
      [2.8, -24.8],
      [3.8, -22.4],
    ],
    shade(teamColor, 0.85),
    '#0f172a',
    0.75
  );

  // Night Vision Goggles (NVG) — glowing green visor at night
  if (nightAlpha > 0.15) {
    drawPoly(
      ctx,
      [
        [0.4, -21.8],
        [4.0, -21.8],
        [4.0, -20.0],
        [0.4, -20.0],
      ],
      '#052e16',
      '#4ade80',
      0.7
    );
    drawEllipse(ctx, 1.7, -20.9, 0.75, 0.65, '#4ade80');
    drawEllipse(ctx, 3.1, -20.9, 0.75, 0.65, '#4ade80');
    drawGlow(ctx, 3.2, -20.9, 7.5, `rgba(74,222,128,${(nightAlpha * 0.55).toFixed(3)})`);
  } else {
    // Sleek tactical eyewear in daytime
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0.4, -21.0);
    ctx.lineTo(3.4, -21.0);
    ctx.stroke();
  }

  // Suppressed carbine
  const recoil = st.isAttacking ? Math.sin(timeSec * 28) * -1.4 : 0;
  ctx.save();
  ctx.translate(recoil, 0);
  // Carbine body
  drawPoly(
    ctx,
    [
      [-1.5, -14.8],
      [8.2, -15.4],
      [8.2, -13.6],
      [-1.5, -13.2],
    ],
    '#0f172a',
    '#475569',
    0.55
  );
  // Cylindrical suppressor
  drawPoly(
    ctx,
    [
      [8.2, -15.2],
      [13.4, -15.2],
      [13.4, -13.8],
      [8.2, -13.8],
    ],
    '#334155',
    '#0f172a',
    0.55
  );
  // Muted tactical muzzle flash on fire
  if (st.isAttacking && Math.sin(timeSec * 32) > 0.25) {
    drawGlow(ctx, 14.2, -14.5, 4.5, 'rgba(253,224,71,0.75)');
  }
  ctx.restore();

  // C4 Satchel charge flash on attack cycle
  if (st.isAttacking) {
    const c4Phase = (timeSec * 1.8) % 1;
    if (c4Phase > 0.55) {
      const blastT = (c4Phase - 0.55) / 0.45;
      const bx = 17;
      const by = -6;
      const r = 4 + blastT * 11;
      const alpha = (1 - blastT) * 0.9;
      drawGlow(ctx, bx, by, r * 1.4, `rgba(251,146,60,${alpha.toFixed(3)})`);
      drawEllipse(
        ctx,
        bx,
        by,
        r * 0.55,
        r * 0.55,
        `rgba(254,240,138,${(alpha * 0.95).toFixed(3)})`,
        `rgba(239,68,68,${(alpha * 0.7).toFixed(3)})`,
        1.2
      );
    } else {
      // Thrown C4 brick arcing forward with blinking red LED
      const arcT = c4Phase / 0.55;
      const cx = 6 + arcT * 11;
      const cy = -13 - Math.sin(arcT * Math.PI) * 7 + arcT * 7;
      drawPoly(
        ctx,
        [
          [cx - 2, cy - 1.5],
          [cx + 2, cy - 1.5],
          [cx + 2, cy + 1.5],
          [cx - 2, cy + 1.5],
        ],
        '#475569',
        '#0f172a',
        0.6
      );
      if (Math.sin(timeSec * 24) > 0) {
        drawEllipse(ctx, cx, cy, 0.9, 0.9, '#ef4444');
      }
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 4. SUPPLY WAGON (Horse Wagon < Era 5, 6x6 Military Truck >= Era 5)         */
/* -------------------------------------------------------------------------- */

function drawSupplyCross(ctx, cx, cy, size = 3.2) {
  drawEllipse(ctx, cx, cy, size + 1.1, size + 1.1, '#ecfdf5', '#059669', 0.75);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(cx - size * 0.3, cy - size * 0.85, size * 0.6, size * 1.7);
  ctx.fillRect(cx - size * 0.85, cy - size * 0.3, size * 1.7, size * 0.6);
}

function drawSupplyWagon(ctx, st, opts) {
  const { eraIndex, nightAlpha, timeSec, teamColor, selected } = opts;
  const isTruck = eraIndex >= 5;

  // Pulsing emerald logistics / supply aura ring
  const auraPulse = 0.5 + 0.5 * Math.sin(timeSec * 2.8);
  const auraRx = 23 + auraPulse * 3.5;
  const auraRy = 11.5 + auraPulse * 1.7;
  drawEllipse(
    ctx,
    0,
    0,
    auraRx,
    auraRy,
    `rgba(16,185,129,${(0.10 + 0.07 * auraPulse + nightAlpha * 0.06).toFixed(3)})`,
    `rgba(52,211,153,${(0.48 + 0.34 * auraPulse).toFixed(3)})`,
    1.5
  );

  if (selected) drawSelectionRing(ctx, 18, 8.5, teamColor, timeSec);
  drawContactShadow(ctx, 17, 7.5, 0.34, 0.6);

  const bob = st.isMoving ? Math.sin(timeSec * 9.5) * 0.8 : 0;

  ctx.save();
  ctx.translate(0, bob);

  if (!isTruck) {
    /* --- Era 0..4: Covered Canvas Supply Wagon + Draft Horse --- */
    const trot = st.isMoving ? Math.sin(timeSec * 9.5) : 0;

    // Draft horse in front (x: +8..+20)
    ctx.strokeStyle = '#6b3e26';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(10, -6.5);
    ctx.lineTo(9.2 - trot * 2.4, -0.5);
    ctx.moveTo(16.5, -6.8);
    ctx.lineTo(17.5 + trot * 2.4, -0.5);
    ctx.stroke();

    drawEllipse(ctx, 13.5, -9.5, 5.8, 3.2, '#8b5a2b', '#4a2c11', 0.8);
    drawPoly(
      ctx,
      [
        [17.2, -10.5],
        [20.2, -15.5],
        [22.4, -13.8],
        [19.2, -8.5],
      ],
      '#8b5a2b',
      '#4a2c11',
      0.7
    );
    // Harness shaft connecting horse to wagon
    ctx.strokeStyle = '#5c2d0c';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(4.5, -8.2);
    ctx.lineTo(15.5, -9.8);
    ctx.stroke();

    // Far wheels
    drawSpokedWheel(ctx, -11.5, -4.5, 4.2, st.wheelAngle, '#451a03', '#92400e');
    drawSpokedWheel(ctx, 1.5, -4.5, 4.0, st.wheelAngle, '#451a03', '#92400e');

    // Wooden wagon bed
    drawPoly(
      ctx,
      [
        [-16, -6.5],
        [6, -6.5],
        [6.5, -11.2],
        [-15.5, -11.2],
      ],
      '#78350f',
      '#451a03',
      0.9
    );
    // Team trim stripe along wooden sideboard
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-15.2, -8.6);
    ctx.lineTo(5.8, -8.6);
    ctx.stroke();

    // Arched canvas canopy
    ctx.fillStyle = '#f5f0e1';
    ctx.strokeStyle = '#a8a29e';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-15.5, -11.0);
    ctx.quadraticCurveTo(-15.5, -21.8, -5.0, -21.8);
    ctx.lineTo(3.5, -21.2);
    ctx.quadraticCurveTo(6.8, -20.5, 6.2, -11.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Canopy wooden ribs
    ctx.strokeStyle = 'rgba(120,113,108,0.45)';
    ctx.lineWidth = 0.8;
    for (const rx of [-11.5, -6.5, -1.5, 3.0]) {
      ctx.beginPath();
      ctx.moveTo(rx, -11.2);
      ctx.quadraticCurveTo(rx - 0.8, -19.5, rx + 0.5, -21.3);
      ctx.stroke();
    }

    // Supply cross crest on canvas side
    drawSupplyCross(ctx, -4.8, -15.4, 3.0);

    // Near wheels
    drawSpokedWheel(ctx, -10.2, -3.8, 4.4, st.wheelAngle);
    drawSpokedWheel(ctx, 2.8, -3.8, 4.2, st.wheelAngle);

    // Hanging night lantern
    if (nightAlpha > 0.15) {
      drawEllipse(ctx, -15.8, -10.5, 1.3, 1.6, '#fef08a', '#d97706', 0.6);
      drawGlow(ctx, -15.8, -10.5, 9.5, `rgba(251,191,36,${(nightAlpha * 0.58).toFixed(3)})`);
    }
  } else {
    /* --- Era 5..7: 6x6 Military Supply Truck --- */
    // Chassis frame
    drawPoly(
      ctx,
      [
        [-16.5, -5.5],
        [16.5, -5.5],
        [16.5, -8.5],
        [-16.5, -8.5],
      ],
      '#334155',
      '#0f172a',
      0.85
    );

    // Covered ribbed cargo bed (rear)
    drawPoly(
      ctx,
      [
        [-16.2, -8.2],
        [5.2, -8.2],
        [5.2, -19.6],
        [-15.2, -19.6],
      ],
      '#4d5d43',
      '#1e293b',
      0.95
    );
    // Canvas top highlight
    drawPoly(
      ctx,
      [
        [-15.0, -19.6],
        [5.0, -19.6],
        [3.6, -21.8],
        [-13.8, -21.8],
      ],
      '#647858',
      '#36432e',
      0.75
    );
    // Team stripe & supply cross on cargo side
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-15.5, -9.8);
    ctx.lineTo(4.6, -9.8);
    ctx.stroke();
    drawSupplyCross(ctx, -5.5, -14.2, 3.2);

    // Armored 6x6 Cab (front)
    drawPoly(
      ctx,
      [
        [5.6, -8.0],
        [16.2, -8.0],
        [15.8, -13.2],
        [12.2, -13.5],
        [10.8, -18.2],
        [5.6, -18.2],
      ],
      '#3f4f38',
      '#0f172a',
      0.9
    );
    // Windshield
    drawPoly(
      ctx,
      [
        [10.6, -17.4],
        [12.0, -13.8],
        [9.4, -13.8],
        [9.4, -17.4],
      ],
      '#93c5fd',
      '#1e3a8a',
      0.6
    );

    // 3x heavy tires (6x6 configuration)
    drawTireWheel(ctx, -12.0, -4.0, 3.8, st.wheelAngle);
    drawTireWheel(ctx, -3.5, -4.0, 3.8, st.wheelAngle);
    drawTireWheel(ctx, 11.2, -4.0, 3.8, st.wheelAngle);

    // Headlights & taillights at night
    if (nightAlpha > 0.15) {
      drawEllipse(ctx, 16.0, -10.5, 1.3, 1.2, '#fef9c3');
      drawGlow(ctx, 18.5, -10.5, 11, `rgba(254,249,195,${(nightAlpha * 0.62).toFixed(3)})`);
      drawEllipse(ctx, -16.2, -9.5, 1.0, 1.0, '#ef4444');
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 5. FLAMETHROWER (Armored Trooper + Twin Tanks + Roaring Flame Jet)         */
/* -------------------------------------------------------------------------- */

function drawFlamethrower(ctx, st, opts) {
  const { nightAlpha, timeSec, teamColor, selected } = opts;

  if (selected) drawSelectionRing(ctx, 10.5, 5.2, teamColor, timeSec);
  drawContactShadow(ctx, 8.5, 4.2, 0.34, 0.4);

  ctx.save();
  ctx.translate(0, st.bobY);

  // Heavy armored legs
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-2.2, -7.2);
  ctx.lineTo(-3.0 + st.leftLeg * 5.0, -0.5);
  ctx.moveTo(2.2, -7.2);
  ctx.lineTo(3.0 + st.rightLeg * 5.0, -0.5);
  ctx.stroke();

  // Twin pressurized fuel tanks on back
  for (const [tx, ty] of [
    [-7.6, -18.5],
    [-5.0, -18.8],
  ]) {
    drawPoly(
      ctx,
      [
        [tx - 1.5, ty],
        [tx + 1.5, ty],
        [tx + 1.5, ty + 9.2],
        [tx - 1.5, ty + 9.2],
      ],
      '#b91c1c',
      '#450a0a',
      0.75
    );
    drawEllipse(ctx, tx, ty, 1.5, 1.0, '#dc2626', '#450a0a', 0.6);
    // Steel hazard band
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(tx - 1.4, ty + 3.2);
    ctx.lineTo(tx + 1.4, ty + 3.2);
    ctx.stroke();
  }

  // Heavy fireproof torso & pauldrons
  drawPoly(
    ctx,
    [
      [-4.8, -7.2],
      [4.8, -7.2],
      [5.5, -18.2],
      [-5.2, -18.2],
    ],
    '#475569',
    '#0f172a',
    0.95
  );
  // Team-colored shoulder pauldrons
  drawEllipse(ctx, -4.6, -17.2, 2.5, 2.0, teamColor, '#0f172a', 0.75);
  drawEllipse(ctx, 4.6, -17.2, 2.5, 2.0, teamColor, '#0f172a', 0.75);

  // Sealed gas-mask helmet
  drawEllipse(ctx, 0.4, -21.4, 3.4, 3.5, '#334155', '#0f172a', 0.85);
  // Reflective amber visor
  drawPoly(
    ctx,
    [
      [0.6, -22.5],
      [3.8, -22.2],
      [3.6, -20.2],
      [0.6, -20.4],
    ],
    '#f59e0b',
    '#78350f',
    0.6
  );

  // Fuel hose from tanks to nozzle
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-5.0, -10.5);
  ctx.quadraticCurveTo(0, -8.5, 6.2, -12.5);
  ctx.stroke();

  // Heavy flamethrower nozzle
  drawPoly(
    ctx,
    [
      [2.0, -14.2],
      [12.8, -14.8],
      [12.8, -12.4],
      [2.0, -12.0],
    ],
    '#1e293b',
    '#64748b',
    0.7
  );
  // Igniter pilot spark at tip
  const pilotFlicker = 0.7 + 0.3 * Math.sin(timeSec * 19);
  drawEllipse(ctx, 13.5, -13.6, 1.3 * pilotFlicker, 1.1 * pilotFlicker, '#fb923c');
  if (nightAlpha > 0.15 && !st.isAttacking) {
    drawGlow(ctx, 13.5, -13.6, 7.5, `rgba(251,146,60,${(nightAlpha * 0.55).toFixed(3)})`);
  }

  // Roaring flickering flame jet & rising embers on attack
  if (st.isAttacking) {
    const f1 = Math.sin(timeSec * 26);
    const f2 = Math.cos(timeSec * 33);
    const jetLen = 24 + f1 * 4.5;

    // Bright night/day flame emissive bloom
    drawGlow(
      ctx,
      13.5 + jetLen * 0.52,
      -13.6,
      jetLen * (0.78 + nightAlpha * 0.38),
      `rgba(251,146,60,${(0.45 + nightAlpha * 0.42).toFixed(3)})`
    );

    // Outer crimson-orange flame envelope
    ctx.fillStyle = 'rgba(234,88,12,0.84)';
    ctx.beginPath();
    ctx.moveTo(13.2, -14.4);
    ctx.quadraticCurveTo(13.2 + jetLen * 0.48, -20.5 + f2 * 2.2, 13.2 + jetLen, -14.0 + f1 * 2.4);
    ctx.quadraticCurveTo(13.2 + jetLen * 0.48, -7.2 - f2 * 2.0, 13.2, -12.8);
    ctx.closePath();
    ctx.fill();

    // Inner yellow-orange flame core
    ctx.fillStyle = 'rgba(250,204,21,0.92)';
    ctx.beginPath();
    ctx.moveTo(13.2, -14.1);
    ctx.quadraticCurveTo(13.2 + jetLen * 0.36, -17.6 + f1 * 1.4, 13.2 + jetLen * 0.72, -13.8 + f2 * 1.3);
    ctx.quadraticCurveTo(13.2 + jetLen * 0.36, -10.0 - f1 * 1.4, 13.2, -13.1);
    ctx.closePath();
    ctx.fill();

    // White-hot nozzle core
    drawEllipse(ctx, 16.0, -13.6, 3.2, 1.4, 'rgba(254,249,195,0.95)');

    // Rising glowing embers
    for (let i = 0; i < 6; i++) {
      const eT = (timeSec * 2.6 + i * 0.17) % 1;
      const ex = 15 + eT * jetLen * 1.05 + Math.sin(timeSec * 9 + i) * 1.6;
      const ey = -13.6 - eT * 11 + Math.cos(timeSec * 11 + i) * 2.2;
      const er = (1 - eT) * 1.5 + 0.4;
      drawEllipse(
        ctx,
        ex,
        ey,
        er,
        er,
        `rgba(253,224,71,${((1 - eT) * 0.95).toFixed(3)})`
      );
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 6. AA GUN (Mobile Flak/SAM Chassis + Spinning Radar + Upward Tracers)      */
/* -------------------------------------------------------------------------- */

function drawAaGun(ctx, st, opts) {
  const { eraIndex, nightAlpha, timeSec, teamColor, selected } = opts;
  const isTracked = eraIndex >= 4;

  if (selected) drawSelectionRing(ctx, 16.5, 8.0, teamColor, timeSec);
  drawContactShadow(ctx, 15.5, 7.2, 0.35, 0.6);

  const bob = st.isMoving ? Math.sin(timeSec * 10) * 0.6 : 0;

  ctx.save();
  ctx.translate(0, bob);

  // Lower chassis: Tracked hull vs wheeled carrier
  if (isTracked) {
    drawPoly(
      ctx,
      [
        [-15, -2.5],
        [15, -2.5],
        [13.5, -7.2],
        [-13.5, -7.2],
      ],
      '#1f2937',
      '#0f172a',
      1.0
    );
    // Road wheels inside track
    for (let i = -2; i <= 2; i++) {
      drawEllipse(ctx, i * 5.2, -4.8, 2.2, 2.2, '#475569', '#0f172a', 0.6);
    }
  } else {
    drawTireWheel(ctx, -10.5, -4.0, 4.0, st.wheelAngle);
    drawTireWheel(ctx, 0.0, -4.0, 4.0, st.wheelAngle);
    drawTireWheel(ctx, 10.5, -4.0, 4.0, st.wheelAngle);
  }

  // Armored upper hull
  drawPoly(
    ctx,
    [
      [-14.2, -7.0],
      [14.5, -7.0],
      [12.8, -12.6],
      [-12.5, -12.6],
    ],
    '#4b5c43',
    '#1e293b',
    0.95
  );
  // Team color armor stripe
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-12.5, -9.2);
  ctx.lineTo(12.8, -9.2);
  ctx.stroke();

  // Turret housing
  drawPoly(
    ctx,
    [
      [-7.5, -12.4],
      [7.8, -12.4],
      [6.2, -18.2],
      [-6.5, -18.2],
    ],
    '#3f4e39',
    '#0f172a',
    0.9
  );

  // Spinning radar dish on rear mast
  const radarSpin = Math.cos(timeSec * 4.2);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-4.2, -18.2);
  ctx.lineTo(-4.2, -23.5);
  ctx.stroke();

  ctx.save();
  ctx.translate(-4.2, -24.2);
  const dishHalfW = Math.max(1.2, Math.abs(radarSpin) * 5.2);
  drawEllipse(ctx, 0, 0, dishHalfW, 2.6, '#cbd5e1', '#334155', 0.8);
  drawEllipse(ctx, 0, 0, 0.9, 0.9, nightAlpha > 0.15 ? '#38bdf8' : '#ef4444');
  ctx.restore();

  // Angled twin AA barrels
  const recoilA = st.isAttacking ? Math.max(0, Math.sin(timeSec * 34)) * -2.2 : 0;
  const recoilB = st.isAttacking ? Math.max(0, -Math.sin(timeSec * 34)) * -2.2 : 0;

  ctx.save();
  ctx.translate(3.5, -16.2);
  ctx.rotate(-0.78); // Aimed sharply upward (~45 deg)

  // Upper barrel
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(recoilA, -1.6);
  ctx.lineTo(14.5 + recoilA, -1.6);
  ctx.stroke();

  // Lower barrel
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(recoilB, 1.4);
  ctx.lineTo(14.5 + recoilB, 1.4);
  ctx.stroke();

  // Rapid alternating upward tracer bursts on attack
  if (st.isAttacking) {
    const fireA = Math.sin(timeSec * 34) > 0;
    const muzzleY = fireA ? -1.6 : 1.4;
    const muzzleX = 15.2 + (fireA ? recoilA : recoilB);
    drawGlow(ctx, muzzleX, muzzleY, 5.8, 'rgba(253,224,71,0.85)');
    drawEllipse(ctx, muzzleX, muzzleY, 2.2, 1.2, '#fef9c3');

    // Flying upward tracer bolts
    for (let i = 0; i < 3; i++) {
      const t = (timeSec * 4.5 + i * 0.33) % 1;
      const bx = 16 + t * 24;
      const by = (i % 2 === 0 ? -1.6 : 1.4);
      ctx.strokeStyle = `rgba(253,224,71,${((1 - t * 0.6) * 0.95).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + 5.5, by);
      ctx.stroke();
    }
  }
  ctx.restore();

  if (nightAlpha > 0.15) {
    drawEllipse(ctx, 13.8, -10.2, 1.2, 1.0, '#fef9c3');
    drawGlow(ctx, 15.5, -10.2, 8.5, `rgba(254,249,195,${(nightAlpha * 0.5).toFixed(3)})`);
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 7. ATTACK HELICOPTER (Gunship + Drop Shadow + Spinning Rotor Discs)        */
/* -------------------------------------------------------------------------- */

function drawAttackHelicopter(ctx, st, opts) {
  const { nightAlpha, timeSec, teamColor, selected } = opts;
  const hoverY = -18 + Math.sin(timeSec * 3.4) * 2.2;

  // Offset ground drop shadow below the hovering gunship
  if (selected) drawSelectionRing(ctx, 17, 8, teamColor, timeSec);
  drawContactShadow(ctx, 16, 6.2, 0.24, 3.5);

  ctx.save();
  ctx.translate(0, hoverY);
  // Subtle forward nose-down pitch when moving or attacking
  const pitch = st.isMoving || st.isAttacking ? 0.10 : 0.02;
  ctx.rotate(pitch);

  // Tail boom
  drawPoly(
    ctx,
    [
      [-23.5, -3.5],
      [-5.5, -1.8],
      [-5.5, 2.2],
      [-22.5, -0.5],
    ],
    '#334155',
    '#0f172a',
    0.85
  );
  // Canted vertical tail fin with team color stripe
  drawPoly(
    ctx,
    [
      [-22.5, -1.2],
      [-25.8, -9.2],
      [-21.2, -8.8],
      [-18.8, -1.5],
    ],
    '#1e293b',
    '#0f172a',
    0.85
  );
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(-23.2, -6.5);
  ctx.lineTo(-20.4, -6.3);
  ctx.stroke();

  // Rapidly spinning translucent tail rotor disc
  drawEllipse(ctx, -23.5, -5.2, 4.2, 4.2, 'rgba(203,213,225,0.22)', 'rgba(148,163,184,0.55)', 0.7);
  const tailA = timeSec * 28;
  ctx.strokeStyle = 'rgba(226,232,240,0.75)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-23.5 - Math.cos(tailA) * 4, -5.2 - Math.sin(tailA) * 4);
  ctx.lineTo(-23.5 + Math.cos(tailA) * 4, -5.2 + Math.sin(tailA) * 4);
  ctx.stroke();

  // Landing skids
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-6, 7.8);
  ctx.lineTo(10, 7.8);
  ctx.moveTo(-3, 4.2);
  ctx.lineTo(-4, 7.8);
  ctx.moveTo(6, 4.2);
  ctx.lineTo(7, 7.8);
  ctx.stroke();

  // Sleek angular gunship fuselage
  drawPoly(
    ctx,
    [
      [-8.5, -3.5],
      [6.5, -4.5],
      [16.8, 0.2],
      [14.2, 4.2],
      [-6.8, 4.4],
    ],
    '#3f4e4f',
    '#0f172a',
    0.95
  );
  // Team trim along fuselage flank
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-6.8, 1.6);
  ctx.lineTo(12.2, 1.6);
  ctx.stroke();

  // Tandem armored tinted canopy
  drawPoly(
    ctx,
    [
      [2.0, -4.2],
      [12.6, -1.2],
      [10.2, 1.4],
      [1.2, 0.6],
    ],
    nightAlpha > 0.15 ? '#0e7490' : '#38bdf8',
    '#0f172a',
    0.8
  );

  // Stub wing + rocket pod
  drawPoly(
    ctx,
    [
      [-2.5, 0.6],
      [5.5, 0.6],
      [4.5, 3.6],
      [-3.2, 3.6],
    ],
    '#1e293b',
    '#0f172a',
    0.75
  );
  drawEllipse(ctx, 5.2, 2.2, 1.4, 1.3, '#64748b', '#0f172a', 0.6);

  // Chin autocannon
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(11.5, 4.0);
  ctx.lineTo(18.5, 6.2);
  ctx.stroke();

  // Chin autocannon flash & rocket burst on attack
  if (st.isAttacking) {
    if (Math.sin(timeSec * 36) > 0) {
      drawGlow(ctx, 19.2, 6.4, 6.2, 'rgba(253,224,71,0.88)');
      ctx.strokeStyle = 'rgba(254,240,138,0.92)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(19.2, 6.4);
      ctx.lineTo(31.0, 10.2);
      ctx.stroke();
    }
    // Periodic rocket pod puff
    const rT = (timeSec * 1.9) % 1;
    if (rT < 0.4) {
      const rx = 6.5 + rT * 38;
      const ry = 2.2 + rT * 8;
      drawGlow(ctx, rx, ry, 5.2, 'rgba(251,146,60,0.85)');
      drawEllipse(ctx, rx + 2, ry + 0.5, 2.0, 0.9, '#fef9c3');
    }
  }

  // Main rotor mast
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(1.5, -4.2);
  ctx.lineTo(1.5, -8.8);
  ctx.stroke();

  // Rapidly spinning translucent main rotor disc
  drawEllipse(
    ctx,
    1.5,
    -9.2,
    24.5,
    5.4,
    'rgba(226,232,240,0.18)',
    'rgba(148,163,184,0.48)',
    0.9
  );
  const mainA = timeSec * 24;
  ctx.strokeStyle = 'rgba(241,245,249,0.68)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 2; i++) {
    const a = mainA + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(1.5 - Math.cos(a) * 23.5, -9.2 - Math.sin(a) * 5.0);
    ctx.lineTo(1.5 + Math.cos(a) * 23.5, -9.2 + Math.sin(a) * 5.0);
    ctx.stroke();
  }
  drawEllipse(ctx, 1.5, -9.2, 2.0, 1.0, '#475569', '#0f172a', 0.6);

  // Night navigation strobes
  if (nightAlpha > 0.15) {
    const blink = Math.sin(timeSec * 8.5) > 0.2;
    drawEllipse(ctx, 5.5, 3.4, 1.1, 1.1, '#22c55e');
    drawGlow(ctx, 5.5, 3.4, 5.5, `rgba(34,197,94,${(nightAlpha * 0.5).toFixed(3)})`);
    if (blink) {
      drawEllipse(ctx, -23.6, -8.8, 1.2, 1.2, '#ef4444');
      drawGlow(ctx, -23.6, -8.8, 7.5, `rgba(239,68,68,${(nightAlpha * 0.72).toFixed(3)})`);
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 8. AIRCRAFT CARRIER (Supercarrier + 3 Jets + Island Radar + Deck Lights)   */
/* -------------------------------------------------------------------------- */

function drawMiniDeckJet(ctx, x, y, teamColor) {
  ctx.save();
  ctx.translate(x, y);
  drawPoly(
    ctx,
    [
      [4.5, 0],
      [-2.8, -3.2],
      [-1.4, 0],
      [-2.8, 3.2],
    ],
    '#94a3b8',
    '#1e293b',
    0.55
  );
  // Tiny canopy & team tail dot
  drawEllipse(ctx, 1.4, 0, 1.0, 0.5, '#38bdf8');
  drawEllipse(ctx, -2.0, 0, 0.75, 0.75, teamColor);
  ctx.restore();
}

function drawAircraftCarrier(ctx, st, opts) {
  const { nightAlpha, timeSec, teamColor, selected } = opts;

  if (selected) drawSelectionRing(ctx, 34, 14.5, teamColor, timeSec);

  const bob = Math.sin(timeSec * 1.6) * 0.85;

  // Animated bow & stern wake foam ripples in water
  const wakePhase = (timeSec * 0.9) % 1;
  ctx.save();
  ctx.strokeStyle = `rgba(224,242,254,${(0.45 * (1 - wakePhase)).toFixed(3)})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(-28 - wakePhase * 12, 3.5, 7 + wakePhase * 8, 2.8 + wakePhase * 2.5, 0, 0, TWO_PI);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(186,230,253,0.42)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(27, 2.5);
  ctx.quadraticCurveTo(33 + Math.sin(timeSec * 3) * 1.5, 4.5, 22, 8.5);
  ctx.stroke();
  ctx.restore();

  // Water hull shadow
  drawContactShadow(ctx, 31, 11.2, 0.34, 3.2);

  ctx.save();
  ctx.translate(0, bob);

  // Lower hull (red-oxide waterline + steel flared sides)
  drawPoly(
    ctx,
    [
      [-29, 3.5],
      [25, 3.5],
      [30.5, -1.8],
      [-26, -1.8],
    ],
    '#7f1d1d',
    '#450a0a',
    0.75
  );
  drawPoly(
    ctx,
    [
      [-30.5, -1.2],
      [29.5, -1.2],
      [32.0, -7.8],
      [-28.5, -7.8],
    ],
    '#475569',
    '#0f172a',
    0.95
  );
  // Team pennant hull stripe
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-27.5, -3.8);
  ctx.lineTo(28.5, -3.8);
  ctx.stroke();

  // Wide angled flat-top tarmac flight deck
  drawPoly(
    ctx,
    [
      [-31.5, -7.5],
      [31.5, -7.5],
      [28.5, -16.8],
      [-26.5, -16.8],
    ],
    '#334155',
    '#0f172a',
    1.0
  );

  // Painted runway perimeter & angled dashed centerline stripes
  ctx.strokeStyle = 'rgba(248,250,252,0.75)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-28.5, -8.8);
  ctx.lineTo(28.5, -8.8);
  ctx.moveTo(-25.0, -15.6);
  ctx.lineTo(26.5, -15.6);
  ctx.stroke();

  ctx.save();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 1.1;
  ctx.setLineDash([4.2, 3.2]);
  ctx.beginPath();
  ctx.moveTo(-27.0, -11.4);
  ctx.lineTo(27.5, -13.0);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 3 miniature parked fighter jets on deck
  drawMiniDeckJet(ctx, -16.5, -13.6, teamColor);
  drawMiniDeckJet(ctx, -4.5, -14.2, teamColor);
  drawMiniDeckJet(ctx, 13.5, -10.8, teamColor);

  // Starboard island superstructure tower (rear-top edge)
  drawPoly(
    ctx,
    [
      [4.5, -15.0],
      [16.5, -15.0],
      [15.5, -24.2],
      [5.8, -24.2],
    ],
    '#64748b',
    '#1e293b',
    0.9
  );
  // Bridge windows
  drawPoly(
    ctx,
    [
      [6.8, -22.2],
      [14.6, -22.2],
      [14.6, -20.2],
      [6.8, -20.2],
    ],
    nightAlpha > 0.15 ? '#fde047' : '#0f172a',
    '#1e293b',
    0.55
  );
  // Island radar mast + spinning radar bar
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(10.5, -24.2);
  ctx.lineTo(10.5, -29.8);
  ctx.stroke();
  const rSpin = Math.cos(timeSec * 3.8);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(10.5 - rSpin * 4.5, -28.6);
  ctx.lineTo(10.5 + rSpin * 4.5, -28.6);
  ctx.stroke();

  // Catapult launch / defensive flare on attack
  if (st.isAttacking) {
    const launchT = (timeSec * 1.5) % 1;
    const lx = 10 + launchT * 26;
    const ly = -12.4 - launchT * 4.5;
    drawGlow(ctx, lx - 3, ly + 0.5, 6.2, 'rgba(251,146,60,0.82)');
    drawMiniDeckJet(ctx, lx, ly, teamColor);
  }

  // Glowing night runway deck lights
  if (nightAlpha > 0.15) {
    const seqIdx = Math.floor(timeSec * 6) % 6;
    for (let i = 0; i < 6; i++) {
      const lx = -24 + i * 9.6;
      const isLit = i === seqIdx;
      const col = isLit ? '#fef9c3' : '#f59e0b';
      drawEllipse(ctx, lx, -8.8, isLit ? 1.3 : 0.9, isLit ? 1.0 : 0.7, col);
      drawEllipse(ctx, lx + 1.2, -15.5, 0.85, 0.65, '#38bdf8');
      if (isLit) {
        drawGlow(ctx, lx, -8.8, 6.0, `rgba(254,249,195,${(nightAlpha * 0.68).toFixed(3)})`);
      }
    }
    drawGlow(ctx, 10.6, -21.2, 8.5, `rgba(253,224,71,${(nightAlpha * 0.48).toFixed(3)})`);
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Public Entry Point                                                         */
/* -------------------------------------------------------------------------- */

const DRAWERS = Object.freeze({
  general: drawGeneral,
  spy: drawSpy,
  commando: drawCommando,
  supply_wagon: drawSupplyWagon,
  flamethrower: drawFlamethrower,
  aa_gun: drawAaGun,
  attack_helicopter: drawAttackHelicopter,
  aircraft_carrier: drawAircraftCarrier,
});

/**
 * Draw a dedicated Rise of Nations 2.5D unit model.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} [unit]
 * @param {object} [opts]
 * @param {number} [opts.x=0]
 * @param {number} [opts.y=0]
 * @param {number} [opts.scale=1]
 * @param {number} [opts.eraIndex=0]
 * @param {number} [opts.nightAlpha=0]
 * @param {number} [opts.timeSec=0]
 * @param {object|null} [opts.animPose=null]
 * @param {string} [opts.teamColor='#3b82f6']
 * @param {boolean} [opts.selected=false]
 */
export function drawRonUnitModel(ctx, unit = {}, opts = {}) {
  if (!ctx || typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') {
    return;
  }

  const safeUnit = unit && typeof unit === 'object' ? unit : {};
  const safeOpts = opts && typeof opts === 'object' ? opts : {};

  const typeId = String(safeUnit.typeId || safeUnit.type || safeOpts.typeId || '').toLowerCase();
  const drawer = DRAWERS[typeId];
  if (!drawer) return;

  const x = num(safeOpts.x, 0);
  const y = num(safeOpts.y, 0);
  const scale = clamp(num(safeOpts.scale, 1), 0.1, 10);
  const eraIndex = clamp(Math.round(num(safeOpts.eraIndex, num(safeUnit.eraIndex, 0))), 0, 7);
  const nightAlpha = clamp(num(safeOpts.nightAlpha, 0), 0, 1);
  const timeSec = num(safeOpts.timeSec, 0);
  const teamColor =
    typeof safeOpts.teamColor === 'string' && safeOpts.teamColor.trim()
      ? safeOpts.teamColor.trim()
      : '#3b82f6';
  const selected = Boolean(safeOpts.selected);
  const facing = resolveFacing(safeUnit);
  const st = resolvePoseState(safeUnit, safeOpts.animPose ?? null, timeSec);

  ctx.save();
  try {
    ctx.translate(x, y);
    ctx.scale(scale * facing, scale);
    drawer(ctx, st, {
      eraIndex,
      nightAlpha,
      timeSec,
      teamColor,
      selected,
    });
  } finally {
    ctx.restore();
  }
}

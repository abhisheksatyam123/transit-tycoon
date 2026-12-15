/**
 * Classic Age of Empires Siege Engine 2.5D Procedural Models & Animations.
 *
 * Pure Canvas2D procedural art (zero raster assets, zero DOM globals).
 * Supports `battering_ram`, `trebuchet`, `mangonel`, and `bombard_cannon`
 * with rolling spoked wheels, team trim/pennants, dramatic siege firing
 * kinematics, and night fire/ember emissives.
 */

import { computeUnitPose } from '../civAnim.js';

const TWO_PI = Math.PI * 2;

/**
 * Supported Age of Empires siege engine model types.
 * @type {ReadonlyArray<string>}
 */
export const AOE_SIEGE_MODEL_TYPES = Object.freeze([
  'battering_ram',
  'trebuchet',
  'mangonel',
  'bombard_cannon',
]);

/* -------------------------------------------------------------------------- */
/* Numeric & Drawing Helpers                                                  */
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
  if (!rgb) return color || '#3b82f6';
  const r = clamp(Math.round(rgb.r * factor), 0, 255);
  const g = clamp(Math.round(rgb.g * factor), 0, 255);
  const b = clamp(Math.round(rgb.b * factor), 0, 255);
  return `rgb(${r},${g},${b})`;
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

function drawSpokedWheel(ctx, cx, cy, r, angle, rimCol = '#5c2d0c', spokeCol = '#a16207') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(0.86, 1);

  ctx.strokeStyle = rimCol;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TWO_PI);
  ctx.stroke();

  ctx.strokeStyle = spokeCol;
  ctx.lineWidth = 0.95;
  for (let i = 0; i < 6; i++) {
    const a = angle + (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.stroke();
  }

  // Iron hubcap
  drawEllipse(ctx, 0, 0, 1.5, 1.5, '#64748b', '#1e293b', 0.5);
  ctx.restore();
}

function resolveSiegePhase(unit, pose, timeSec) {
  const isAttacking =
    unit?.action === 'attack' ||
    pose?.action === 'attack' ||
    num(pose?.attackPhase, 0) > 0.01 ||
    num(pose?.swing, 0) > 0.01;
  const isMoving = unit?.action === 'walk' || pose?.action === 'walk';

  const wheelAngle = Number.isFinite(pose?.wheelAngle) && pose.wheelAngle !== 0
    ? pose.wheelAngle
    : isMoving
      ? (timeSec * 4.2) % TWO_PI
      : 0;

  if (!isAttacking) {
    return { isAttacking: false, phase: 0, wheelAngle };
  }

  const rawPhase = Number.isFinite(pose?.attackPhase)
    ? pose.attackPhase
    : Number.isFinite(pose?.swing)
      ? pose.swing
      : Number.isFinite(pose?.phase)
        ? pose.phase
        : (timeSec * 0.85) % 1;

  return { isAttacking: true, phase: clamp(rawPhase, 0, 1), wheelAngle };
}

/* -------------------------------------------------------------------------- */
/* Individual Siege Engine Models                                             */
/* -------------------------------------------------------------------------- */

/**
 * Battering Ram: reinforced timber-and-iron sloped roof canopy, 4 rolling wheels,
 * and heavy iron ram-head slamming forward with impact dust & sparks.
 */
function drawBatteringRam(ctx, phase, isAttacking, wheelAngle, teamColor, nightAlpha, timeSec) {
  // Ram swing offset: wind-up back (0..0.55), slam forward (0.55..0.72), recover (0.72..1.0)
  let ramShift = 0;
  let impact = false;
  if (isAttacking) {
    if (phase < 0.55) {
      ramShift = -4.8 * (phase / 0.55);
    } else if (phase < 0.72) {
      const s = (phase - 0.55) / 0.17;
      ramShift = -4.8 + s * 11.2;
      impact = s > 0.72;
    } else {
      const r = (phase - 0.72) / 0.28;
      ramShift = 6.4 * (1 - r);
      impact = r < 0.22;
    }
  }

  // Far wheels (2)
  drawSpokedWheel(ctx, -7.5, -4.5, 4.0, wheelAngle, '#451a03', '#78350f');
  drawSpokedWheel(ctx, 6.5, -4.5, 4.0, wheelAngle, '#451a03', '#78350f');

  // Heavy iron-tipped battering ram log visible inside & protruding from front arch
  ctx.save();
  ctx.translate(ramShift, 0);
  ctx.fillStyle = '#78350f';
  ctx.strokeStyle = '#3f2305';
  ctx.lineWidth = 0.8;
  ctx.fillRect(-10.5, -8.5, 22.0, 4.2);
  ctx.strokeRect(-10.5, -8.5, 22.0, 4.2);

  // Sculpted iron ram head at prow
  ctx.fillStyle = '#94a3b8';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(11.0, -9.2);
  ctx.lineTo(15.6, -7.6);
  ctx.lineTo(16.2, -5.2);
  ctx.lineTo(11.0, -3.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Specular ram horn highlight
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(11.6, -8.4, 3.2, 1.2);
  ctx.restore();

  // Reinforced timber-and-iron sloped roof canopy (2.5D gable)
  // Back slope
  ctx.fillStyle = '#5c2d0c';
  ctx.strokeStyle = '#291507';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-12.5, -13.5);
  ctx.lineTo(10.5, -13.5);
  ctx.lineTo(13.0, -7.0);
  ctx.lineTo(-10.0, -7.0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Front visible sloped roof panel
  ctx.fillStyle = '#92400e';
  ctx.beginPath();
  ctx.moveTo(-12.5, -13.5);
  ctx.lineTo(10.5, -13.5);
  ctx.lineTo(11.5, -4.0);
  ctx.lineTo(-13.5, -4.0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Iron reinforcing straps & rivets across canopy
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.6;
  for (const rx of [-9, -2, 5]) {
    ctx.beginPath();
    ctx.moveTo(rx, -13.5);
    ctx.lineTo(rx - 0.5, -4.0);
    ctx.stroke();
  }

  // Team color trim band along lower eaves
  ctx.fillStyle = teamColor;
  ctx.fillRect(-13.0, -6.2, 24.0, 2.2);

  // Near wheels (2)
  drawSpokedWheel(ctx, -8.5, -2.5, 4.4, wheelAngle, '#451a03', '#b45309');
  drawSpokedWheel(ctx, 5.5, -2.5, 4.4, wheelAngle, '#451a03', '#b45309');

  // Impact dust & bright sparks on slam frame
  if (impact) {
    const ix = 16.5 + ramShift;
    ctx.fillStyle = 'rgba(214, 211, 209, 0.72)';
    ctx.beginPath();
    ctx.arc(ix + 1.5, -3.0, 3.8, 0, TWO_PI);
    ctx.arc(ix + 4.5, -6.2, 2.8, 0, TWO_PI);
    ctx.fill();

    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.3;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(ix, -6.4);
      ctx.lineTo(ix + 5.8, -6.4 + i * 2.8);
      ctx.stroke();
    }
  }

  // Night lantern glow on canopy ridge
  if (nightAlpha > 0.15) {
    const fl = 0.85 + 0.15 * Math.sin(timeSec * 12);
    drawGlow(ctx, 9.5, -14.2, 6.2 * fl, `rgba(251, 146, 60, ${(0.58 * nightAlpha).toFixed(3)})`);
    drawEllipse(ctx, 9.5, -14.2, 1.3, 1.6, '#fef08a');
  }
}

/**
 * Trebuchet: tall A-frame timber siege scaffold with team pennant, heavy
 * dropping counterweight box, whipping throwing arm, and flaming stone arc.
 */
function drawTrebuchet(ctx, phase, isAttacking, teamColor, nightAlpha, timeSec) {
  // Arm angle (0 = horizontal right, -PI/2 = straight up)
  // Cocked back: ~ -2.65 rad (tail down-left, counterweight high-right)
  // Whipped up & forward: ~ -0.75 rad (tail high-right, counterweight dropped low)
  let armAngle = -2.55;
  let releaseProg = -1;
  if (isAttacking) {
    if (phase < 0.5) {
      // Slow crank back
      armAngle = -2.35 - (phase / 0.5) * 0.35;
    } else if (phase < 0.72) {
      // Rapid counterweight drop & throwing arm whip
      const s = (phase - 0.5) / 0.22;
      const ease = s * s;
      armAngle = -2.7 + ease * 2.15;
      if (s > 0.65) releaseProg = (s - 0.65) / 0.35;
    } else {
      // Follow-through & reset
      const r = (phase - 0.72) / 0.28;
      armAngle = -0.55 - r * 1.8;
      releaseProg = Math.min(1, 0.35 + r * 1.2);
    }
  }

  // Heavy anchored timber ground skids
  ctx.fillStyle = '#5c2d0c';
  ctx.strokeStyle = '#291507';
  ctx.lineWidth = 0.85;
  ctx.fillRect(-14.5, -3.0, 29.0, 3.6);
  ctx.strokeRect(-14.5, -3.0, 29.0, 3.6);

  // Far A-frame leg
  ctx.strokeStyle = '#5c2d0c';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-10.5, -2.5);
  ctx.lineTo(1.5, -24.5);
  ctx.lineTo(11.5, -2.5);
  ctx.stroke();

  // Pivot axle at (0, -24)
  const pivX = 0;
  const pivY = -24.0;
  const shortLen = 7.2;
  const longLen = 19.5;
  const cosA = Math.cos(armAngle);
  const sinA = Math.sin(armAngle);

  // Short end (counterweight side, opposite to throwing tip)
  const cwX = pivX - cosA * shortLen;
  const cwY = pivY - sinA * shortLen;
  // Long end (throwing tip)
  const tipX = pivX + cosA * longLen;
  const tipY = pivY + sinA * longLen;

  // Throwing beam
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cwX, cwY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();

  // Heavy suspended counterweight box hanging vertically from short end
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cwX, cwY);
  ctx.lineTo(cwX, cwY + 4.0);
  ctx.stroke();

  ctx.fillStyle = '#78350f';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.9;
  ctx.fillRect(cwX - 4.2, cwY + 3.8, 8.4, 7.2);
  ctx.strokeRect(cwX - 4.2, cwY + 3.8, 8.4, 7.2);
  ctx.fillStyle = '#475569';
  ctx.fillRect(cwX - 4.2, cwY + 6.6, 8.4, 1.5);

  // Near A-frame scaffold legs & cross brace
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-12.5, -0.5);
  ctx.lineTo(pivX, pivY);
  ctx.lineTo(10.5, -0.5);
  ctx.stroke();

  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-7.2, -10.5);
  ctx.lineTo(6.2, -10.5);
  ctx.stroke();

  // Iron pivot hub
  drawEllipse(ctx, pivX, pivY, 2.2, 2.2, '#64748b', '#0f172a', 0.7);

  // Fluttering team pennant atop A-frame
  const wave = Math.sin(timeSec * 6) * 1.5;
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(pivX, pivY - 1.5);
  ctx.lineTo(pivX, pivY - 10.5);
  ctx.stroke();
  ctx.fillStyle = teamColor;
  ctx.beginPath();
  ctx.moveTo(pivX, pivY - 10.5);
  ctx.quadraticCurveTo(pivX + 4.5, pivY - 9.2 + wave, pivX + 9.0, pivY - 8.5 - wave * 0.5);
  ctx.lineTo(pivX, pivY - 6.0);
  ctx.closePath();
  ctx.fill();

  // Sling pouch / launched glowing flaming stone arc
  if (releaseProg >= 0 && releaseProg <= 1) {
    const sx = tipX + releaseProg * 20;
    const sy = tipY - Math.sin(releaseProg * Math.PI) * 10 - releaseProg * 6;
    drawGlow(ctx, sx, sy, 6.5 + nightAlpha * 4.5, 'rgba(251, 146, 60, 0.85)');
    drawEllipse(ctx, sx, sy, 2.8, 2.8, '#475569', '#f97316', 1.1);
    drawEllipse(ctx, sx - 0.8, sy - 0.8, 1.3, 1.3, '#fef08a');
  } else {
    // Loaded flaming stone in sling at tip
    const stoneX = tipX - 1.5;
    const stoneY = tipY + 3.5;
    ctx.strokeStyle = '#d6d3d1';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(stoneX, stoneY);
    ctx.stroke();
    if (nightAlpha > 0.15 || isAttacking) {
      drawGlow(ctx, stoneX, stoneY, 5.2 + nightAlpha * 3.5, `rgba(251, 146, 60, ${(0.55 + nightAlpha * 0.4).toFixed(3)})`);
    }
    drawEllipse(ctx, stoneX, stoneY, 2.3, 2.3, '#64748b', '#f97316', 0.8);
  }
}

/**
 * Mangonel: wheeled wooden catapult chassis, twisted torsion rope bundle,
 * spoon-arm snapping forward with flying stone volley on attack.
 */
function drawMangonel(ctx, phase, isAttacking, wheelAngle, teamColor, nightAlpha, timeSec) {
  let armAngle = -2.35; // cocked back
  let volleyProg = -1;
  if (isAttacking) {
    if (phase < 0.55) {
      armAngle = -2.1 - (phase / 0.55) * 0.5;
    } else if (phase < 0.72) {
      const s = (phase - 0.55) / 0.17;
      armAngle = -2.6 + s * 1.45; // snaps forward to -1.15 against crossbar
      if (s > 0.6) volleyProg = (s - 0.6) / 0.4;
    } else {
      const r = (phase - 0.72) / 0.28;
      armAngle = -1.15 - r * 0.95;
      volleyProg = Math.min(1, 0.4 + r * 1.1);
    }
  }

  // Far wheels
  drawSpokedWheel(ctx, -7.5, -4.4, 4.2, wheelAngle, '#451a03', '#78350f');
  drawSpokedWheel(ctx, 7.5, -4.4, 4.2, wheelAngle, '#451a03', '#78350f');

  // Wooden chassis frame
  ctx.fillStyle = '#78350f';
  ctx.strokeStyle = '#3f2305';
  ctx.lineWidth = 0.85;
  ctx.fillRect(-12.5, -7.2, 25.0, 4.2);
  ctx.strokeRect(-12.5, -7.2, 25.0, 4.2);

  // Team color side trim
  ctx.fillStyle = teamColor;
  ctx.fillRect(-11.5, -6.2, 23.0, 1.8);

  // Vertical padded stop crossbar frame
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(4.2, -7.0);
  ctx.lineTo(4.2, -18.5);
  ctx.moveTo(1.5, -17.5);
  ctx.lineTo(6.8, -17.5);
  ctx.stroke();

  // Twisted torsion rope bundle at pivot (1, -6.2)
  const pivX = 1.0;
  const pivY = -6.2;
  drawEllipse(ctx, pivX, pivY, 3.6, 2.2, '#d6a36c', '#78350f', 0.8);
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(pivX - 2.2, pivY - 1.4);
  ctx.lineTo(pivX + 2.2, pivY + 1.4);
  ctx.moveTo(pivX - 1.0, pivY - 1.8);
  ctx.lineTo(pivX + 3.0, pivY + 1.0);
  ctx.stroke();

  // Spoon-arm catapult lever
  const armLen = 15.5;
  const tipX = pivX + Math.cos(armAngle) * armLen;
  const tipY = pivY + Math.sin(armAngle) * armLen;

  ctx.strokeStyle = '#a16207';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pivX, pivY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();

  // Wooden spoon cup
  drawEllipse(ctx, tipX, tipY, 3.2, 2.1, '#78350f', '#3f2305', 0.75);

  // Stone volley in cup or flying outward
  if (volleyProg >= 0 && volleyProg <= 1) {
    const stones = [
      { dx: 18, dy: -12, r: 1.9 },
      { dx: 15, dy: -8, r: 1.6 },
      { dx: 21, dy: -9, r: 1.7 },
    ];
    for (const st of stones) {
      const sx = tipX + volleyProg * st.dx;
      const sy = tipY + volleyProg * st.dy - Math.sin(volleyProg * Math.PI) * 5;
      drawEllipse(ctx, sx, sy, st.r, st.r, '#94a3b8', '#334155', 0.6);
    }
  } else {
    drawEllipse(ctx, tipX - 0.6, tipY - 0.8, 1.5, 1.5, '#94a3b8', '#334155', 0.5);
    drawEllipse(ctx, tipX + 1.0, tipY - 0.6, 1.4, 1.4, '#cbd5e1', '#334155', 0.5);
  }

  // Near wheels
  drawSpokedWheel(ctx, -8.5, -2.5, 4.6, wheelAngle, '#451a03', '#b45309');
  drawSpokedWheel(ctx, 6.5, -2.5, 4.6, wheelAngle, '#451a03', '#b45309');

  if (nightAlpha > 0.15) {
    const fl = 0.86 + 0.14 * Math.sin(timeSec * 11);
    drawGlow(ctx, 4.2, -18.8, 5.5 * fl, `rgba(251, 146, 60, ${(0.52 * nightAlpha).toFixed(3)})`);
  }
}

/**
 * Bombard Cannon: thick ribbed bronze/iron siege barrel on reinforced timber
 * gun carriage with rolling wheels, sharp recoil kickback, bright muzzle blast
 * & billowing black-powder smoke cloud.
 */
function drawBombardCannon(ctx, phase, isAttacking, wheelAngle, teamColor, nightAlpha, timeSec) {
  let recoil = 0;
  let firing = false;
  let smoke = false;
  if (isAttacking) {
    const fireAt = 0.42;
    if (phase >= fireAt && phase < fireAt + 0.16) {
      firing = true;
      smoke = true;
    } else if (phase >= fireAt + 0.16 && phase < fireAt + 0.48) {
      smoke = true;
    }
    if (phase >= fireAt) {
      const p = (phase - fireAt) / (1 - fireAt);
      recoil = Math.exp(-p * 4.2) * 6.2;
    }
  }

  ctx.save();
  ctx.translate(-recoil * 0.55, 0);

  // Far wheel
  drawSpokedWheel(ctx, -2.0, -7.0, 5.6, wheelAngle - recoil * 0.08, '#3f2305', '#78350f');

  // Reinforced heavy timber gun carriage
  ctx.fillStyle = '#78350f';
  ctx.strokeStyle = '#3f2305';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-14.5, -1.5);
  ctx.lineTo(5.0, -8.2);
  ctx.lineTo(6.5, -4.8);
  ctx.lineTo(-12.5, 1.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Team emblem plate on carriage
  ctx.fillStyle = teamColor;
  ctx.fillRect(-5.5, -6.2, 6.2, 2.4);

  // Thick ribbed bronze/iron siege barrel (additional barrel recoil)
  ctx.save();
  ctx.translate(-recoil * 0.55, 0);
  ctx.fillStyle = '#57534e';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(-7.5, -12.6);
  ctx.lineTo(13.5, -14.2);
  ctx.lineTo(13.5, -8.4);
  ctx.lineTo(-7.5, -7.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Forged bronze reinforcing ribs along bombard barrel
  ctx.fillStyle = '#b45309';
  for (const bx of [-4.5, 0.5, 5.5, 10.5]) {
    ctx.fillRect(bx, -13.6, 1.8, 5.8);
  }
  // Top metallic specular highlight
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.48)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-6.2, -11.6);
  ctx.lineTo(12.4, -13.0);
  ctx.stroke();

  // Glowing touch-hole fuse ember at breech
  if (nightAlpha > 0.15 || isAttacking) {
    const fl = 0.8 + 0.2 * Math.sin(timeSec * 16);
    drawGlow(ctx, -6.8, -13.2, 4.5 * fl, `rgba(251, 146, 60, ${(0.6 + nightAlpha * 0.35).toFixed(3)})`);
    drawEllipse(ctx, -6.8, -13.2, 1.2, 1.2, '#fef08a');
  }

  // Billowing black-powder smoke cloud
  if (smoke) {
    const drift = (timeSec * 11) % 4;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.64)';
    ctx.beginPath();
    ctx.arc(17.5 + drift, -11.8, 5.2, 0, TWO_PI);
    ctx.arc(22.0 + drift * 1.2, -14.0, 4.2, 0, TWO_PI);
    ctx.arc(21.2 + drift, -9.2, 3.4, 0, TWO_PI);
    ctx.fill();
  }

  // Bright multi-star muzzle blast
  if (firing) {
    drawGlow(ctx, 16.5, -11.3, 9.5, 'rgba(251, 146, 60, 0.92)');
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.moveTo(13.8, -14.2);
    ctx.lineTo(23.2, -16.4);
    ctx.lineTo(20.0, -12.4);
    ctx.lineTo(26.5, -11.3);
    ctx.lineTo(20.0, -10.2);
    ctx.lineTo(23.2, -6.4);
    ctx.lineTo(13.8, -8.4);
    ctx.closePath();
    ctx.fill();
    drawEllipse(ctx, 18.2, -11.3, 4.2, 2.0, '#fef9c3');
  }
  ctx.restore();

  // Foreground spoked wheel
  drawSpokedWheel(ctx, 0.2, -5.2, 6.2, wheelAngle - recoil * 0.08, '#3f2305', '#d97706');

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Public Entry Point                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Render a classic Age of Empires 2.5D procedural siege engine model.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} [unit] - Unit state (`typeId`, `variant`, `action`, `facingX`, `dir`, `animTick`, `selected`)
 * @param {{
 *   x?: number,
 *   y?: number,
 *   scale?: number,
 *   eraIndex?: number,
 *   nightAlpha?: number,
 *   timeSec?: number,
 *   animPose?: object | null,
 *   teamColor?: string,
 *   selected?: boolean,
 * }} [opts]
 */
export function drawAoeSiegeModel(ctx, unit = {}, opts = {}) {
  if (!ctx) return;

  const x = num(opts.x, 0);
  const y = num(opts.y, 0);
  const scale = num(opts.scale, 1);
  if (!(scale > 0)) return;

  const nightAlpha = clamp(num(opts.nightAlpha, num(unit?.nightAlpha, 0)), 0, 1);
  const timeSec = num(opts.timeSec, 0);
  const teamColor = typeof opts.teamColor === 'string' && opts.teamColor ? opts.teamColor : '#3b82f6';
  const isSelected = Boolean(opts.selected || unit?.selected);

  const rawType = typeof unit?.typeId === 'string' ? unit.typeId : typeof unit?.variant === 'string' ? unit.variant : 'battering_ram';
  const typeId = AOE_SIEGE_MODEL_TYPES.includes(rawType) ? rawType : 'battering_ram';

  const pose = opts.animPose || computeUnitPose({ ...(unit || {}), typeId: 'artillery' }, Math.floor(timeSec * 30));
  const alpha = clamp(num(pose?.alpha, 1), 0, 1);
  if (alpha <= 0.01) return;

  const rawFacing = Number.isFinite(unit?.facingX) ? unit.facingX : num(pose?.facing, 1);
  const facing = rawFacing < 0 ? -1 : 1;
  const collapseAngle = num(pose?.collapseAngle, 0);

  const { isAttacking, phase, wheelAngle } = resolveSiegePhase(unit, pose, timeSec);
  const shadowRx = typeId === 'trebuchet' ? 17.5 : 15.5;
  const shadowRy = shadowRx * 0.46;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha *= alpha;

  // 1. Contact shadow
  drawEllipse(ctx, 0, 1.5, shadowRx, shadowRy, 'rgba(15, 23, 42, 0.35)');

  // 2. Selection ring
  if (isSelected) {
    const pulse = 1 + Math.sin(timeSec * 5.2) * 0.05;
    drawEllipse(ctx, 0, 1.2, (shadowRx + 3.6) * pulse, (shadowRy + 2.0) * pulse, 'rgba(16, 185, 129, 0.16)', '#34d399', 1.5);
    drawEllipse(ctx, 0, 1.2, (shadowRx + 2.0) * pulse, (shadowRy + 1.1) * pulse, null, '#facc15', 0.85);
  }

  // 3. Articulated siege model
  ctx.save();
  if (collapseAngle > 0) {
    ctx.rotate(collapseAngle * facing);
  }
  ctx.scale(facing, 1);

  switch (typeId) {
    case 'trebuchet':
      drawTrebuchet(ctx, phase, isAttacking, teamColor, nightAlpha, timeSec);
      break;
    case 'mangonel':
      drawMangonel(ctx, phase, isAttacking, wheelAngle, teamColor, nightAlpha, timeSec);
      break;
    case 'bombard_cannon':
      drawBombardCannon(ctx, phase, isAttacking, wheelAngle, teamColor, nightAlpha, timeSec);
      break;
    case 'battering_ram':
    default:
      drawBatteringRam(ctx, phase, isAttacking, wheelAngle, teamColor, nightAlpha, timeSec);
      break;
  }

  ctx.restore();
  ctx.restore();
}

/**
 * Pure-code Canvas2D isometric procedural sprite renderer for civilization
 * units, buildings, resource nodes, and projectiles.
 *
 * Requires no raster image assets. Imports kinematic poses from `./civAnim.js`.
 */

import { computeUnitPose } from './civAnim.js';
import { drawCivUnitModel } from './civUnitModels.js';
import { drawResourceNodeModel, drawBattleProjectileModel } from './models/civEnvironmentModels.js';
import { drawGlbResourceNode } from './glbStatics.js';
import { getPaintedUnit, drawPaintedUnit } from './paintedSprites.js';
import {
  drawVectorUnit,
  flushVectorCorpsesForFrame,
  vectorKindForTypeId,
  glbUnitTypeMapped,
} from './civVectorUnits.js';

const TWO_PI = Math.PI * 2;

/* -------------------------------------------------------------------------- */
/* Color & Geometry Helpers                                                   */
/* -------------------------------------------------------------------------- */

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Parse a hex color (#RGB or #RRGGBB) into {r, g, b}.
 * Returns null if not a hex string.
 */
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

/**
 * Lighten or darken a hex color by multiplying RGB channels by `factor`.
 */
function shadeColor(color, factor) {
  const rgb = parseHex(color);
  if (!rgb) return color || '#3b82f6';
  const r = clamp(Math.round(rgb.r * factor), 0, 255);
  const g = clamp(Math.round(rgb.g * factor), 0, 255);
  const b = clamp(Math.round(rgb.b * factor), 0, 255);
  return `rgb(${r},${g},${b})`;
}

/**
 * Draw a filled/stroked ellipse.
 */
function drawEllipse(ctx, cx, cy, rx, ry, fill, stroke, lineWidth = 1) {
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

/**
 * Draw a 2:1 isometric prism (box) whose bottom diamond is centered at (cx, cy).
 * `rx` = half-width along +x/-y iso axis, `ry` = half-depth along +x/+y iso axis, `h` = height.
 */
function drawIsoBox(ctx, cx, cy, rx, ry, h, topCol, leftCol, rightCol, strokeCol = 'rgba(15,23,42,0.35)') {
  const dx1 = rx;
  const dy1 = rx * 0.5;
  const dx2 = -ry;
  const dy2 = ry * 0.5;

  // Base diamond corners: N (back), E (right), S (front), W (left)
  const bxN = cx - dx1 - dx2;
  const byN = cy - dy1 - dy2;
  const bxE = cx + dx1 - dx2;
  const byE = cy + dy1 - dy2;
  const bxS = cx + dx1 + dx2;
  const byS = cy + dy1 + dy2;
  const bxW = cx - dx1 + dx2;
  const byW = cy - dy1 + dy2;

  // Left (SW) face
  ctx.beginPath();
  ctx.moveTo(bxW, byW);
  ctx.lineTo(bxS, byS);
  ctx.lineTo(bxS, byS - h);
  ctx.lineTo(bxW, byW - h);
  ctx.closePath();
  ctx.fillStyle = leftCol;
  ctx.fill();
  if (strokeCol) {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // Right (SE) face
  ctx.beginPath();
  ctx.moveTo(bxS, byS);
  ctx.lineTo(bxE, byE);
  ctx.lineTo(bxE, byE - h);
  ctx.lineTo(bxS, byS - h);
  ctx.closePath();
  ctx.fillStyle = rightCol;
  ctx.fill();
  if (strokeCol) {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // Top face
  ctx.beginPath();
  ctx.moveTo(bxN, byN - h);
  ctx.lineTo(bxE, byE - h);
  ctx.lineTo(bxS, byS - h);
  ctx.lineTo(bxW, byW - h);
  ctx.closePath();
  ctx.fillStyle = topCol;
  ctx.fill();
  if (strokeCol) {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
}

/**
 * Draw a pitched isometric gable roof sitting on top of an iso box of (rx, ry) at base y = cy - h.
 */
function drawIsoGableRoof(ctx, cx, cy, rx, ry, baseH, ridgeH, leftCol, rightCol, strokeCol = 'rgba(15,23,42,0.4)') {
  const dx1 = rx * 1.08;
  const dy1 = dx1 * 0.5;
  const dx2 = -ry * 1.08;
  const dy2 = -dx2 * 0.5;

  const y0 = cy - baseH;
  const bxN = cx - dx1 - dx2;
  const byN = y0 - dy1 - dy2;
  const bxE = cx + dx1 - dx2;
  const byE = y0 + dy1 - dy2;
  const bxS = cx + dx1 + dx2;
  const byS = y0 + dy1 + dy2;
  const bxW = cx - dx1 + dx2;
  const byW = y0 - dy1 + dy2;

  // Ridge runs from mid(N,W) to mid(E,S)
  const rxBack = (bxN + bxW) * 0.5;
  const ryBack = (byN + byW) * 0.5 - ridgeH;
  const rxFront = (bxE + bxS) * 0.5;
  const ryFront = (byE + byS) * 0.5 - ridgeH;

  // Back-right slope (facing NE/E)
  ctx.beginPath();
  ctx.moveTo(rxBack, ryBack);
  ctx.lineTo(bxN, byN);
  ctx.lineTo(bxE, byE);
  ctx.lineTo(rxFront, ryFront);
  ctx.closePath();
  ctx.fillStyle = rightCol;
  ctx.fill();
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Front-left slope (facing SW)
  ctx.beginPath();
  ctx.moveTo(rxBack, ryBack);
  ctx.lineTo(bxW, byW);
  ctx.lineTo(bxS, byS);
  ctx.lineTo(rxFront, ryFront);
  ctx.closePath();
  ctx.fillStyle = leftCol;
  ctx.fill();
  ctx.stroke();

  // Front gable triangle (E-S-ridgeFront)
  ctx.beginPath();
  ctx.moveTo(bxS, byS);
  ctx.lineTo(bxE, byE);
  ctx.lineTo(rxFront, ryFront);
  ctx.closePath();
  ctx.fillStyle = shadeColor(leftCol, 0.78);
  ctx.fill();
  ctx.stroke();
}

/**
 * Draw a waving faction flag on a vertical pole.
 */
function drawFlagpole(ctx, x, y, height, factionColor, tick) {
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - height);
  ctx.stroke();

  const wave = Math.sin(tick * 0.16) * 1.6;
  ctx.fillStyle = factionColor || '#ef4444';
  ctx.beginPath();
  ctx.moveTo(x, y - height);
  ctx.quadraticCurveTo(x + 5, y - height + 1 + wave, x + 10, y - height + 2 - wave * 0.5);
  ctx.lineTo(x + 9, y - height + 6 - wave * 0.4);
  ctx.quadraticCurveTo(x + 4.5, y - height + 5 + wave, x, y - height + 5.5);
  ctx.closePath();
  ctx.fill();
}

/**
 * Draw a warm glowing night window (or dim daytime pane).
 */
function drawWindow(ctx, x, y, w, h, lit, skewY = 0) {
  ctx.save();
  ctx.translate(x, y);
  if (skewY !== 0) ctx.transform(1, skewY, 0, 1, 0, 0);
  if (lit) {
    ctx.fillStyle = 'rgba(253, 224, 71, 0.28)';
    ctx.fillRect(-w * 0.85, -h * 0.85, w * 1.7, h * 1.7);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(-w * 0.3, -h * 0.3, w * 0.6, h * 0.6);
  } else {
    ctx.fillStyle = '#334155';
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
  }
  ctx.restore();
}

/**
 * Draw a flickering campfire / torch glow at night.
 */
function drawTorchFlame(ctx, x, y, tick, scale = 1) {
  const flicker = 0.85 + 0.25 * Math.sin(tick * 0.35 + x);
  const r = 4.2 * scale * flicker;
  const grad = ctx.createRadialGradient(x, y, 0.2, x, y, r * 2.4);
  grad.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
  grad.addColorStop(0.45, 'rgba(251, 146, 60, 0.65)');
  grad.addColorStop(1, 'rgba(251, 146, 60, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.4, 0, TWO_PI);
  ctx.fill();

  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.ellipse(x, y - 0.8 * scale, 1.3 * scale, 2.2 * scale * flicker, 0, 0, TWO_PI);
  ctx.fill();
}

/**
 * Draw a rotating spoked wheel centered at (cx, cy).
 */
function drawSpokedWheel(ctx, cx, cy, radius, wheelAngle, rimColor = '#78350f', spokeColor = '#b45309') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(0.85, 1);
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TWO_PI);
  ctx.stroke();

  ctx.strokeStyle = spokeColor;
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 6; i++) {
    const a = wheelAngle + (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    ctx.stroke();
  }
  drawEllipse(ctx, 0, 0, 1.4, 1.4, '#d97706');
  ctx.restore();
}

/**
 * Draw a horse silhouette with animated galloping legs.
 */
function drawHorse(ctx, cx, cy, facing, horseStride, horseBobY, coatColor = '#92400e', saddleColor = '#2563eb') {
  ctx.save();
  ctx.translate(cx, cy + horseBobY);
  ctx.scale(facing, 1);

  const leg1 = Math.sin(horseStride) * 3.4;
  const leg2 = Math.sin(horseStride + Math.PI * 0.55) * 3.4;
  const leg3 = Math.sin(horseStride + Math.PI) * 3.4;
  const leg4 = Math.sin(horseStride + Math.PI * 1.55) * 3.4;

  // Back legs
  ctx.strokeStyle = shadeColor(coatColor, 0.7);
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-5, -5);
  ctx.lineTo(-5.5 + leg3, 0);
  ctx.moveTo(4, -5);
  ctx.lineTo(4.5 + leg2, 0);
  ctx.stroke();

  // Tail
  ctx.strokeStyle = '#3f2305';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-7.5, -8.5);
  ctx.quadraticCurveTo(-11, -7.5 + leg1 * 0.2, -10.5, -4);
  ctx.stroke();

  // Body
  drawEllipse(ctx, 0, -7.5, 7.8, 3.6, coatColor, '#451a03', 0.6);

  // Saddle / barding
  ctx.fillStyle = saddleColor;
  ctx.beginPath();
  ctx.ellipse(-0.5, -8.5, 3.8, 2.2, 0, 0, TWO_PI);
  ctx.fill();

  // Front legs
  ctx.strokeStyle = coatColor;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(-4, -5);
  ctx.lineTo(-4.2 + leg4, 0.5);
  ctx.moveTo(5, -5);
  ctx.lineTo(5.5 + leg1, 0.5);
  ctx.stroke();

  // Neck & head
  ctx.fillStyle = coatColor;
  ctx.beginPath();
  ctx.moveTo(5, -9.5);
  ctx.lineTo(9, -14.5);
  ctx.lineTo(12.2, -12.5);
  ctx.lineTo(11.4, -10.8);
  ctx.lineTo(8.2, -11.5);
  ctx.lineTo(7, -6.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 0.5;
  ctx.stroke();

  // Mane
  ctx.strokeStyle = '#3f2305';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(5.2, -10);
  ctx.lineTo(8.5, -14.5);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draw muzzle flash & smoke burst at (mx, my) pointed along angle `dirRad`.
 */
function drawMuzzleFx(ctx, mx, my, dirRad, emitMuzzle, emitSmoke, scale = 1, tick = 0) {
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(dirRad);

  if (emitSmoke) {
    const drift = (tick % 6) * 0.8;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.52)';
    ctx.beginPath();
    ctx.arc(3 * scale + drift, -1 * scale, 3.4 * scale, 0, TWO_PI);
    ctx.arc(6 * scale + drift * 1.2, 1.2 * scale, 2.6 * scale, 0, TWO_PI);
    ctx.fill();
  }

  if (emitMuzzle) {
    // Outer orange star
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.moveTo(0, -2.5 * scale);
    ctx.lineTo(7.5 * scale, -4 * scale);
    ctx.lineTo(5 * scale, -1 * scale);
    ctx.lineTo(10.5 * scale, 0);
    ctx.lineTo(5 * scale, 1 * scale);
    ctx.lineTo(7.5 * scale, 4 * scale);
    ctx.lineTo(0, 2.5 * scale);
    ctx.closePath();
    ctx.fill();

    // Inner bright white core
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath();
    ctx.ellipse(3.5 * scale, 0, 3.8 * scale, 1.7 * scale, 0, 0, TWO_PI);
    ctx.fill();
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Unit Renderers                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Draw a visible carried resource bundle on a hauling villager.
 */
function drawCarryBundle(ctx, x, y, carryType) {
  const type = carryType || 'wood';
  ctx.save();
  ctx.translate(x, y);
  if (type === 'wood') {
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === 1 ? '#92400e' : '#78350f';
      ctx.fillRect(-4.5, -2.2 + i * 1.6, 9, 1.5);
      ctx.fillStyle = '#d6a36c';
      ctx.fillRect(3.6, -2.2 + i * 1.6, 1.2, 1.5);
    }
  } else if (type === 'food') {
    // Wicker berry basket
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(-1.4, -0.8, 1.1, 0, TWO_PI);
    ctx.arc(1.2, -0.9, 1.1, 0, TWO_PI);
    ctx.arc(0, -1.6, 1.1, 0, TWO_PI);
    ctx.fill();
  } else if (type === 'stone') {
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 0.7;
    ctx.fillRect(-3.4, -3, 6.8, 5.2);
    ctx.strokeRect(-3.4, -3, 6.8, 5.2);
  } else if (type === 'gold') {
    ctx.fillStyle = '#eab308';
    ctx.strokeStyle = '#854d0e';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(-3.5, 1.5);
    ctx.lineTo(-2, -2.5);
    ctx.lineTo(1.5, -2.8);
    ctx.lineTo(3.5, 1.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // iron / ore
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(-3.5, 1.5);
    ctx.lineTo(-1.8, -2.6);
    ctx.lineTo(2.2, -2.2);
    ctx.lineTo(3.4, 1.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draw humanoid base figure (villager, clubman, spearman, archer, musketeer).
 */
function drawHumanoid(ctx, unit, pose, factionColor, tick) {
  const typeId = pose.typeId;
  const tunic = factionColor || '#3b82f6';
  const tunicDark = shadeColor(tunic, 0.72);
  const skin = '#f5cfa0';

  ctx.save();
  ctx.scale(pose.facing, 1);

  // Footstep dust puff
  if (pose.dustPuff) {
    ctx.fillStyle = 'rgba(214, 211, 209, 0.65)';
    ctx.beginPath();
    ctx.arc(-3.5, 0.5, 2.0, 0, TWO_PI);
    ctx.arc(-5.5, -0.5, 1.4, 0, TWO_PI);
    ctx.fill();
  }

  const crouchY = pose.crouch * 3.2;
  ctx.translate(0, pose.bobY + crouchY);

  // Legs
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.4, -5.5);
  ctx.lineTo(-1.4 + Math.sin(pose.leftLeg) * 3.8, 0);
  ctx.moveTo(1.4, -5.5);
  ctx.lineTo(1.4 + Math.sin(pose.rightLeg) * 3.8, 0);
  ctx.stroke();

  // Torso group with lean
  ctx.save();
  ctx.translate(0, -5.5);
  ctx.rotate(pose.torsoLean);

  // Back arm
  ctx.strokeStyle = tunicDark;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(-1.8, -5.8);
  ctx.lineTo(-1.8 + Math.sin(pose.leftArm) * 4.5, -1.8 + Math.cos(pose.leftArm) * 1.4);
  ctx.stroke();

  // Tunic / Torso
  ctx.fillStyle = tunic;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(-3.2, 0);
  ctx.lineTo(-2.6, -7.2);
  ctx.lineTo(2.6, -7.2);
  ctx.lineTo(3.2, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Musketeer white cross-belt
  if (typeId === 'musketeer') {
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-2.4, -6.8);
    ctx.lineTo(2.4, -0.5);
    ctx.stroke();
  }

  // Archer quiver on back
  if (typeId === 'archer') {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-4.5, -7.2, 2.0, 5.2);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-4.4, -8.3, 1.8, 1.1);
  }

  // Head
  ctx.save();
  ctx.translate(0, -9.4);
  ctx.rotate(pose.headTilt);
  drawEllipse(ctx, 0, 0, 2.5, 2.5, skin, 'rgba(15,23,42,0.35)', 0.55);

  // Headgear per unit class
  if (typeId === 'spearman') {
    // Bronze/steel helmet with plume
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(0, -0.6, 2.7, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = tunic;
    ctx.fillRect(-0.8, -4.3, 1.8, 1.4);
  } else if (typeId === 'archer') {
    // Hood
    ctx.fillStyle = tunicDark;
    ctx.beginPath();
    ctx.arc(-0.4, -0.4, 2.8, Math.PI * 0.75, Math.PI * 2.05);
    ctx.fill();
  } else if (typeId === 'musketeer') {
    // Tricorne hat
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(-4, -1.6);
    ctx.lineTo(0, -4.4);
    ctx.lineTo(4.2, -1.6);
    ctx.closePath();
    ctx.fill();
  } else if (typeId === 'clubman') {
    // Wild hairband / hair
    ctx.fillStyle = '#451a03';
    ctx.beginPath();
    ctx.arc(0, -0.8, 2.5, Math.PI, 0);
    ctx.fill();
  } else {
    // Villager hair cap
    ctx.fillStyle = '#5c4033';
    ctx.beginPath();
    ctx.arc(0, -0.7, 2.4, Math.PI, 0);
    ctx.fill();
  }
  ctx.restore();

  // Spearman shield on off-hand
  if (typeId === 'spearman') {
    drawEllipse(ctx, -3.5, -3.5, 2.3, 3.6, tunic, '#cbd5e1', 0.9);
  }

  // Front arm + weapon / tool
  ctx.save();
  ctx.translate(2.0, -5.8);
  const armAngle =
    pose.action === 'attack'
      ? pose.weaponAngle
      : pose.action === 'chop' || pose.action === 'mine' || pose.action === 'build'
      ? pose.toolAngle
      : pose.rightArm;
  ctx.rotate(armAngle * 0.65);

  ctx.strokeStyle = tunic;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(3.2, 2.6);
  ctx.stroke();

  // Held tool / weapon
  if (typeId === 'villager') {
    if (pose.action === 'chop') {
      // Axe
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(2.8, 2.4);
      ctx.lineTo(7.8, -3.6);
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(6.6, -2.5);
      ctx.lineTo(9.8, -4.5);
      ctx.lineTo(8.5, -0.6);
      ctx.closePath();
      ctx.fill();
    } else if (pose.action === 'mine') {
      // Pickaxe
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(2.8, 2.4);
      ctx.lineTo(7.8, -3.2);
      ctx.stroke();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(7.8, -3.2, 3.4, -2.4, -0.4);
      ctx.stroke();
    } else if (pose.action === 'build') {
      // Hammer
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(2.8, 2.4);
      ctx.lineTo(6.8, -2.4);
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillRect(5.2, -4.2, 3.4, 2.0);
    } else if (pose.action === 'forage') {
      // Basket in hand
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.arc(4.2, 3.8, 2.8, 0, Math.PI);
      ctx.fill();
    }
  } else if (typeId === 'clubman') {
    // Heavy wooden club
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(2.6, 2.2);
    ctx.lineTo(8.5, -2.8);
    ctx.stroke();
    drawEllipse(ctx, 8.8, -3.0, 2.1, 1.5, '#92400e');
  } else if (typeId === 'spearman') {
    // Long spear with thrust offset
    const thrust = pose.weaponThrust * 5.2;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-2 + thrust, 2.5);
    ctx.lineTo(11.5 + thrust, -0.5);
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(11.5 + thrust, -1.6);
    ctx.lineTo(15.2 + thrust, -0.6);
    ctx.lineTo(11.5 + thrust, 0.6);
    ctx.closePath();
    ctx.fill();
  } else if (typeId === 'archer') {
    // Curved bow + string + arrow
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(4.5, 0.5, 5.2, -1.15, 1.15);
    ctx.stroke();

    const pullX = 6.2 - pose.drawPull * 3.8;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(6.6, -4.2);
    ctx.lineTo(pullX, 0.5);
    ctx.lineTo(6.6, 5.2);
    ctx.stroke();

    if (pose.drawPull > 0.05) {
      ctx.strokeStyle = '#d6a36c';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(pullX, 0.5);
      ctx.lineTo(11.2, 0.5);
      ctx.stroke();
    }
  } else if (typeId === 'musketeer') {
    const rec = pose.recoilOffset;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-0.5 - rec, 2.4);
    ctx.lineTo(5.5 - rec, 1.4);
    ctx.stroke();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(4.5 - rec, 1.5);
    ctx.lineTo(12.2 - rec, 0.8);
    ctx.stroke();
    if (pose.emitMuzzle || pose.emitSmoke) {
      drawMuzzleFx(ctx, 12.6 - rec, 0.8, 0, pose.emitMuzzle, pose.emitSmoke, 0.65, tick);
    }
  }
  ctx.restore();

  // Hauling resource bundle on shoulder/back
  if (pose.action === 'haul') {
    drawCarryBundle(ctx, -2.5, -5.2, unit.carryType || unit.resourceType || 'wood');
  }

  ctx.restore(); // end torso lean

  // Impact FX particles (chips, sparks, build dust)
  if (pose.emitChip) {
    ctx.fillStyle = '#d97706';
    ctx.fillRect(8.5, -5.5, 2.2, 1.2);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(10.5, -8.0, 1.8, 1.2);
    ctx.fillRect(7.2, -8.6, 1.5, 1.1);
  }
  if (pose.emitSpark) {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.1;
    for (let i = 0; i < 4; i++) {
      const a = -0.5 - i * 0.55;
      ctx.beginPath();
      ctx.moveTo(9, -4);
      ctx.lineTo(9 + Math.cos(a) * 5.2, -4 + Math.sin(a) * 5.2);
      ctx.stroke();
    }
  }
  if (pose.emitDust) {
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.beginPath();
    ctx.arc(8.5, -3.5, 2.2, 0, TWO_PI);
    ctx.arc(10.8, -5.2, 1.6, 0, TWO_PI);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draw mounted cavalry unit (galloping horse + armored rider with lance/sword).
 */
function drawCavalry(ctx, pose, factionColor) {
  const tunic = factionColor || '#3b82f6';
  drawHorse(ctx, 0, 0, pose.facing, pose.horseStride, pose.horseBobY, '#7c2d12', tunic);

  ctx.save();
  ctx.scale(pose.facing, 1);
  ctx.translate(-0.5, -10.5 + pose.bobY);

  // Rider torso
  ctx.fillStyle = tunic;
  ctx.fillRect(-2.4, -6.5, 4.8, 6.2);
  // Helmeted head
  drawEllipse(ctx, 0, -8.5, 2.3, 2.3, '#f5cfa0');
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.arc(0, -9.0, 2.5, Math.PI, 0);
  ctx.fill();

  // Lance / saber
  ctx.save();
  ctx.translate(1.5, -4.5);
  ctx.rotate(pose.weaponAngle * 0.55);
  const thrust = pose.weaponThrust * 4.5;
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-2 + thrust, 1);
  ctx.lineTo(13 + thrust, -2.5);
  ctx.stroke();
  // Pennant
  ctx.fillStyle = tunic;
  ctx.beginPath();
  ctx.moveTo(9 + thrust, -1.6);
  ctx.lineTo(12 + thrust, -2.2);
  ctx.lineTo(10 + thrust, 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

/**
 * Draw war chariot (horse team + bronze/wood cab + rotating spoked wheels + driver & warrior).
 */
function drawWarChariot(ctx, pose, factionColor) {
  const trim = factionColor || '#dc2626';

  // Lead horse ahead of chariot
  drawHorse(ctx, 9.5 * pose.facing, 0.5, pose.facing, pose.horseStride, pose.horseBobY, '#a16207', trim);

  ctx.save();
  ctx.scale(pose.facing, 1);
  ctx.translate(-3.5, pose.bobY * 0.45);

  // Harness pole connecting cab to horse
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(3, -5.5);
  ctx.lineTo(13, -7);
  ctx.stroke();

  // Back wheel (slightly recessed)
  drawSpokedWheel(ctx, -2.5, -5.2, 4.6, pose.wheelAngle, '#713f12', '#a16207');

  // Chariot cab (bronze & wood curved shield front)
  ctx.fillStyle = '#92400e';
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-6, -4.2);
  ctx.lineTo(4.2, -4.2);
  ctx.lineTo(5.2, -10.8);
  ctx.lineTo(-5.5, -9.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Faction bronze trim stripe
  ctx.fillStyle = trim;
  ctx.fillRect(-5.2, -8.8, 9.5, 2.0);

  // Driver (front)
  ctx.fillStyle = shadeColor(trim, 0.85);
  ctx.fillRect(-0.5, -15, 3.4, 4.8);
  drawEllipse(ctx, 1.2, -16.8, 1.9, 1.9, '#f5cfa0');

  // Archer / Spearman (rear)
  ctx.fillStyle = trim;
  ctx.fillRect(-4.6, -15.5, 3.6, 5.4);
  drawEllipse(ctx, -2.8, -17.3, 2.0, 2.0, '#f5cfa0');
  // Javelin / bow release
  ctx.save();
  ctx.translate(-1.8, -14.2);
  ctx.rotate(pose.weaponAngle * 0.5);
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-2, 0.5);
  ctx.lineTo(9 + pose.weaponThrust * 3.5, -2.2);
  ctx.stroke();
  ctx.restore();

  // Foreground spoked wheel
  drawSpokedWheel(ctx, -0.5, -4.2, 5.0, pose.wheelAngle, '#78350f', '#d97706');

  ctx.restore();
}

/**
 * Draw field_cannon or heavy artillery with wheeled carriage, recoil barrel & muzzle flash.
 */
function drawArtilleryUnit(ctx, pose, factionColor, tick) {
  const isHeavy = pose.typeId === 'artillery';
  const trim = factionColor || '#3b82f6';
  const rec = pose.recoilOffset;

  ctx.save();
  ctx.scale(pose.facing, 1);
  ctx.translate(0, pose.bobY);

  // Trail carriage beam
  ctx.strokeStyle = isHeavy ? '#475569' : '#78350f';
  ctx.lineWidth = isHeavy ? 3.2 : 2.6;
  ctx.beginPath();
  ctx.moveTo(-11, -1.2);
  ctx.lineTo(2, -6.5);
  ctx.stroke();

  // Back wheel
  drawSpokedWheel(ctx, -1.5, -6.5, isHeavy ? 5.6 : 4.8, pose.wheelAngle, '#334155', '#64748b');

  // Gun shield (for artillery)
  if (isHeavy) {
    ctx.fillStyle = shadeColor(trim, 0.78);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.8;
    ctx.fillRect(1.5, -13.5, 3.2, 8.2);
    ctx.strokeRect(1.5, -13.5, 3.2, 8.2);
  }

  // Barrel with recoil kickback
  ctx.save();
  ctx.translate(-rec, 0);
  ctx.fillStyle = isHeavy ? '#334155' : '#57534e';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-4.5, -10.5);
  ctx.lineTo(isHeavy ? 14.5 : 11.2, isHeavy ? -12.6 : -11.4);
  ctx.lineTo(isHeavy ? 14.5 : 11.2, isHeavy ? -9.2 : -8.5);
  ctx.lineTo(-4.5, -7.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Faction stripe on barrel
  ctx.fillStyle = trim;
  ctx.fillRect(0.5, -10.6, 2.4, 2.7);

  if (pose.emitMuzzle || pose.emitSmoke) {
    drawMuzzleFx(
      ctx,
      isHeavy ? 15.2 : 11.8,
      isHeavy ? -11.0 : -10.0,
      -0.1,
      pose.emitMuzzle,
      pose.emitSmoke,
      isHeavy ? 1.15 : 0.9,
      tick
    );
  }
  ctx.restore();

  // Foreground spoked wheel
  drawSpokedWheel(ctx, 0.5, -5.0, isHeavy ? 6.0 : 5.2, pose.wheelAngle, '#1e293b', '#94a3b8');

  ctx.restore();
}

/**
 * Draw armored_car or battle_tank with animated treads/wheels, rotating turret & muzzle flash.
 */
function drawArmoredVehicle(ctx, pose, factionColor, tick) {
  const isTank = pose.typeId === 'battle_tank';
  const base = factionColor || '#4d7c0f';
  const hullTop = shadeColor(base, 1.12);
  const hullLeft = shadeColor(base, 0.85);
  const hullRight = shadeColor(base, 0.65);

  ctx.save();
  ctx.translate(0, pose.bobY);

  // Lower track / wheel assembly
  ctx.save();
  ctx.scale(pose.facing, 1);

  if (isTank) {
    // Tracked chassis with animated tread ticks
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.roundRect(-13, -6.5, 26, 6.2, 2.8);
    ctx.fill();
    ctx.stroke();

    // Animated tread links & road wheels
    const offset = pose.treadPhase * 4.4;
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.0;
    for (let x = -11 + offset; x <= 11; x += 4.4) {
      ctx.beginPath();
      ctx.moveTo(x, -6.4);
      ctx.lineTo(x, -0.4);
      ctx.stroke();
    }
    for (let i = -9; i <= 9; i += 4.5) {
      drawEllipse(ctx, i, -3.4, 1.7, 1.7, '#475569', '#0f172a', 0.6);
    }
  } else {
    // Armored car chassis + rotating wheels
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-10.5, -5.2, 21, 3.2);
    drawSpokedWheel(ctx, -7, -3.2, 3.3, pose.wheelAngle, '#0f172a', '#64748b');
    drawSpokedWheel(ctx, 7, -3.2, 3.3, pose.wheelAngle, '#0f172a', '#64748b');
  }

  // Isometric armored hull
  const hw = isTank ? 12 : 10;
  const hd = isTank ? 8.5 : 6.8;
  drawIsoBox(ctx, 0, -4.5, hw, hd, isTank ? 5.2 : 4.8, hullTop, hullLeft, hullRight);
  ctx.restore();

  // Independent rotating turret aimed toward pose.turretAngle
  const tCos = Math.cos(pose.turretAngle);
  const tSin = Math.sin(pose.turretAngle) * 0.5; // 2:1 iso foreshortening
  const barrelLen = isTank ? 15 : 10.5;
  const rec = pose.recoilOffset;
  const turretY = isTank ? -11.5 : -10.8;

  // Turret body
  drawEllipse(ctx, 0, turretY, isTank ? 6.8 : 5.2, isTank ? 4.2 : 3.4, hullLeft, '#0f172a', 0.8);
  drawEllipse(ctx, 0, turretY - 1.4, isTank ? 5.6 : 4.2, isTank ? 3.2 : 2.5, hullTop, 'rgba(15,23,42,0.4)', 0.6);

  // Cannon barrel with recoil
  const startX = tCos * (3.2 - rec * 0.6);
  const startY = turretY - 1.0 + tSin * (3.2 - rec * 0.6);
  const endX = tCos * (barrelLen - rec);
  const endY = turretY - 1.0 + tSin * (barrelLen - rec);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = isTank ? 2.8 : 2.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = isTank ? 1.4 : 1.0;
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  if (pose.emitMuzzle || pose.emitSmoke) {
    drawMuzzleFx(
      ctx,
      endX,
      endY,
      Math.atan2(endY - startY, endX - startX),
      pose.emitMuzzle,
      pose.emitSmoke,
      isTank ? 1.05 : 0.78,
      tick
    );
  }

  ctx.restore();
}

/**
 * Draw futuristic autonomous_drone or singularity_mech with hover/thruster glow and energy beam.
 */
function drawSciFiUnit(ctx, pose, factionColor, tick) {
  const isMech = pose.typeId === 'singularity_mech';
  const accent = factionColor || '#06b6d4';
  const glowAlpha = 0.35 + pose.thrusterGlow * 0.55;

  ctx.save();
  ctx.scale(pose.facing, 1);

  if (!isMech) {
    // Autonomous Drone: sleek hovering chassis + thruster rings + plasma emitter
    const cy = -14 + pose.hoverY;

    // Cyan/violet thruster glow ring underneath
    drawEllipse(ctx, 0, cy + 5.2, 6.2, 2.6, `rgba(34, 211, 238, ${glowAlpha * 0.45})`);
    drawEllipse(ctx, 0, cy + 4.4, 3.6, 1.5, `rgba(167, 139, 250, ${glowAlpha})`);

    // Twin rotor / ion pods
    drawEllipse(ctx, -7.2, cy + 0.5, 3.2, 1.4, 'rgba(34,211,238,0.28)', '#22d3ee', 0.9);
    drawEllipse(ctx, 7.2, cy + 0.5, 3.2, 1.4, 'rgba(34,211,238,0.28)', '#22d3ee', 0.9);

    // Sleek angular hull
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-8.5, cy);
    ctx.lineTo(0, cy - 4.2);
    ctx.lineTo(9.5, cy);
    ctx.lineTo(0, cy + 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Faction stripe & glowing sensor eye
    drawEllipse(ctx, 0, cy - 0.8, 3.5, 1.6, accent);
    drawEllipse(ctx, 5.2, cy, 1.5, 1.2, '#22d3ee');

    // Energy laser beam flash on attack
    if (pose.beamActive) {
      const len = 18 + pose.beamIntensity * 8;
      ctx.strokeStyle = `rgba(192, 132, 252, ${0.45 + pose.beamIntensity * 0.45})`;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(7.5, cy);
      ctx.lineTo(7.5 + len, cy + 2.5);
      ctx.stroke();

      ctx.strokeStyle = '#ecfeff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(7.5, cy);
      ctx.lineTo(7.5 + len, cy + 2.5);
      ctx.stroke();
    }
  } else {
    // Singularity Mech: towering articulated bipedal walker with plasma core & twin cannons
    ctx.translate(0, pose.bobY);

    // Articulated mech legs
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    const lFoot = Math.sin(pose.leftLeg) * 4.5;
    const rFoot = Math.sin(pose.rightLeg) * 4.5;
    ctx.beginPath();
    ctx.moveTo(-3, -9);
    ctx.lineTo(-4.5 + lFoot * 0.5, -4.5);
    ctx.lineTo(-3 + lFoot, 0);
    ctx.moveTo(3, -9);
    ctx.lineTo(4.5 + rFoot * 0.5, -4.5);
    ctx.lineTo(3 + rFoot, 0);
    ctx.stroke();

    // Back shoulder thruster glow
    drawEllipse(ctx, -6.5, -14.5, 2.8, 2.2, `rgba(167, 139, 250, ${glowAlpha})`);

    // Armored torso
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-6.2, -9.5);
    ctx.lineTo(-7.2, -19.5);
    ctx.lineTo(6.8, -19.5);
    ctx.lineTo(5.8, -9.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Faction shoulder plates
    ctx.fillStyle = accent;
    ctx.fillRect(-7.5, -20.2, 4.2, 3.2);
    ctx.fillRect(3.3, -20.2, 4.2, 3.2);

    // Glowing cyan/violet plasma core & visor
    drawEllipse(ctx, 0.5, -14.2, 2.6, 2.6, `rgba(34, 211, 238, ${glowAlpha})`);
    drawEllipse(ctx, 0.5, -14.2, 1.2, 1.2, '#f0fdfa');
    ctx.fillStyle = '#a855f7';
    ctx.fillRect(-2.5, -22.2, 5.5, 2.2);

    // Arm energy cannon
    ctx.fillStyle = '#475569';
    ctx.fillRect(4.5, -16.2, 7.8, 2.6);

    if (pose.beamActive) {
      const len = 22 + pose.beamIntensity * 10;
      const pulse = 0.6 + 0.4 * Math.sin(tick * 0.8);
      ctx.strokeStyle = `rgba(34, 211, 238, ${0.55 * pulse})`;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(12.2, -14.9);
      ctx.lineTo(12.2 + len, -13.2);
      ctx.stroke();

      ctx.strokeStyle = '#f5f3ff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(12.2, -14.9);
      ctx.lineTo(12.2 + len, -13.2);
      ctx.stroke();
    }
  }

  ctx.restore();
}


/**
 * Draw animated water wake ripples behind a naval vessel.
 */
function drawWaterWake(ctx, cx, cy, length, wakePhase) {
  ctx.save();
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.58)';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 3; i++) {
    const p = (wakePhase + i / 3) % 1;
    const wx = cx - length * (0.4 + p * 0.65);
    const spread = 2.2 + p * 5.2;
    ctx.globalAlpha = (1 - p) * 0.65;
    ctx.beginPath();
    ctx.moveTo(wx + 3.5, cy - spread * 0.35);
    ctx.lineTo(wx, cy - spread);
    ctx.moveTo(wx + 3.5, cy + spread * 0.35);
    ctx.lineTo(wx, cy + spread);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draw naval warships: galley, frigate, and battleship.
 */
function drawNavalUnit(ctx, pose, factionColor, tick) {
  const typeId = pose.typeId;
  const trim = factionColor || '#2563eb';

  ctx.save();
  ctx.translate(0, pose.bobY);

  if (typeId === 'galley') {
    ctx.save();
    ctx.scale(pose.facing, 1);
    ctx.rotate(pose.rollAngle);

    drawWaterWake(ctx, -6, 1.2, 16, pose.wakePhase);

    // Animated rowing oars on far side
    const oarSweep = Math.sin(pose.oarAngle) * 3.8;
    const oarDip = Math.cos(pose.oarAngle) * 1.4;
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.0;
    for (let i = -3; i <= 2; i++) {
      const ox = i * 3.4;
      ctx.beginPath();
      ctx.moveTo(ox, -3.5);
      ctx.lineTo(ox - 2.2 + oarSweep, -7.8 - oarDip * 0.4);
      ctx.stroke();
    }

    // Wooden hull
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-14, -4.5);
    ctx.quadraticCurveTo(0, -1.0, 14, -4.5);
    ctx.lineTo(12, 1.5);
    ctx.quadraticCurveTo(0, 4.2, -12, 1.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Faction shield stripe along gunwale
    ctx.fillStyle = trim;
    ctx.fillRect(-9.5, -3.5, 19, 1.8);

    // Bronze bow ram
    ctx.fillStyle = '#d97706';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(13, -3.8);
    ctx.lineTo(18.5, -1.8);
    ctx.lineTo(12.2, 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Central mast & small square sail
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -3.5);
    ctx.lineTo(0, -16);
    ctx.stroke();
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(-4.5, -14.5);
    ctx.quadraticCurveTo(2.5, -11.5, -4.5, -7.5);
    ctx.lineTo(4.5, -7.8);
    ctx.quadraticCurveTo(7.5, -11.5, 4.5, -14.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Animated rowing oars on near side
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.15;
    for (let i = -3; i <= 2; i++) {
      const ox = i * 3.4;
      ctx.beginPath();
      ctx.moveTo(ox, -0.5);
      ctx.lineTo(ox - 2.5 + oarSweep, 5.2 + oarDip);
      ctx.stroke();
    }

    ctx.restore();
  } else if (typeId === 'frigate') {
    ctx.save();
    ctx.scale(pose.facing, 1);
    ctx.rotate(pose.rollAngle);

    drawWaterWake(ctx, -8, 1.5, 18, pose.wakePhase);

    // Tall wooden multi-deck warship hull
    ctx.fillStyle = '#78350f';
    ctx.strokeStyle = '#3f2305';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-15, -7.2);
    ctx.lineTo(14.5, -6.2);
    ctx.lineTo(17.5, -7.8); // bowsprit base
    ctx.lineTo(12.5, 1.8);
    ctx.quadraticCurveTo(0, 4.8, -13, 1.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gunport stripe & faction trim
    ctx.fillStyle = trim;
    ctx.fillRect(-12, -5.8, 24.5, 2.0);
    ctx.fillStyle = '#1e293b';
    for (let gx = -8; gx <= 8; gx += 4) {
      ctx.fillRect(gx, -2.5, 1.8, 1.5);
    }

    // Twin masts & billowing sails
    const billow = 3.2 + pose.sailBillow * 4.2;
    const masts = [
      { x: -5, h: 21, w: 6.2 },
      { x: 4.5, h: 24, w: 7.0 },
    ];
    for (const m of masts) {
      ctx.strokeStyle = '#713f12';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(m.x, -6.2);
      ctx.lineTo(m.x, -6.2 - m.h);
      ctx.stroke();

      // Main billowing sail
      ctx.fillStyle = '#fffbeb';
      ctx.strokeStyle = '#d6d3d1';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(m.x - m.w * 0.5, -9.5);
      ctx.quadraticCurveTo(m.x + billow, -9.5 - m.h * 0.32, m.x - m.w * 0.35, -9.5 - m.h * 0.65);
      ctx.lineTo(m.x + m.w * 0.45, -9.5 - m.h * 0.65);
      ctx.quadraticCurveTo(m.x + m.w * 0.45 + billow * 0.9, -9.5 - m.h * 0.32, m.x + m.w * 0.4, -9.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Faction pennant at masthead
      ctx.fillStyle = trim;
      ctx.beginPath();
      ctx.moveTo(m.x, -6.2 - m.h);
      ctx.lineTo(m.x + 5.5, -4.8 - m.h);
      ctx.lineTo(m.x, -3.6 - m.h);
      ctx.closePath();
      ctx.fill();
    }

    // Broadside cannon smoke & muzzle flash
    if (pose.emitMuzzle || pose.emitSmoke) {
      drawMuzzleFx(ctx, -4, -1.5, Math.PI * 0.42, pose.emitMuzzle, pose.emitSmoke, 0.95, tick);
      drawMuzzleFx(ctx, 4.5, -1.5, Math.PI * 0.42, pose.emitMuzzle, pose.emitSmoke, 0.95, tick + 2);
    }

    ctx.restore();
  } else {
    // Battleship: armored steel hull + superstructure + twin rotating turrets + heavy salvo
    ctx.save();
    ctx.rotate(pose.rollAngle);

    ctx.save();
    ctx.scale(pose.facing, 1);
    drawWaterWake(ctx, -12, 1.8, 22, pose.wakePhase);

    // Steel dreadnought hull
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(-20, -5.2);
    ctx.lineTo(18, -5.2);
    ctx.lineTo(23, -2.5);
    ctx.lineTo(17, 2.8);
    ctx.lineTo(-18, 2.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Deck top & faction stripe
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-17, -6.2, 33, 2.4);
    ctx.fillStyle = trim;
    ctx.fillRect(-16, -2.2, 32, 1.8);

    // Central bridge superstructure & radar mast
    drawIsoBox(ctx, -1, -6.0, 5.5, 4.2, 7.5, '#cbd5e1', '#94a3b8', '#64748b');
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-1, -13.5);
    ctx.lineTo(-1, -21);
    ctx.moveTo(-4, -18);
    ctx.lineTo(2, -18);
    ctx.stroke();
    ctx.restore();

    // Twin independently rotating heavy gun turrets (fore & aft)
    const turrets = [
      { x: 10.5 * pose.facing, y: -6.8, angle: pose.turretAngle },
      { x: -11.0 * pose.facing, y: -6.8, angle: pose.turretAngle2 },
    ];
    const rec = pose.recoilOffset;
    for (let i = 0; i < turrets.length; i++) {
      const tur = turrets[i];
      const tCos = Math.cos(tur.angle);
      const tSin = Math.sin(tur.angle) * 0.5;
      drawEllipse(ctx, tur.x, tur.y, 4.5, 2.7, '#334155', '#0f172a', 0.8);
      drawEllipse(ctx, tur.x, tur.y - 1.1, 3.6, 2.0, '#64748b');

      // Dual heavy cannon barrels
      const perpX = -tSin * 1.4;
      const perpY = tCos * 0.7;
      const len = 12.5 - rec;
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      for (const side of [-1, 1]) {
        const bx0 = tur.x + perpX * side + tCos * 2.0;
        const by0 = tur.y - 0.8 + perpY * side + tSin * 2.0;
        const bx1 = tur.x + perpX * side + tCos * len;
        const by1 = tur.y - 0.8 + perpY * side + tSin * len;
        ctx.beginPath();
        ctx.moveTo(bx0, by0);
        ctx.lineTo(bx1, by1);
        ctx.stroke();
      }

      if (pose.emitMuzzle || pose.emitSmoke) {
        const mx = tur.x + tCos * (len + 1.5);
        const my = tur.y - 0.8 + tSin * (len + 1.5);
        drawMuzzleFx(ctx, mx, my, Math.atan2(tSin, tCos), pose.emitMuzzle, pose.emitSmoke, 1.1, tick + i * 3);
      }
    }

    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draw modern air units: fighter_jet and stealth_bomber (elevated with ground shadow offset below).
 */
function drawAirUnit(ctx, pose, factionColor, tick) {
  const isBomber = pose.typeId === 'stealth_bomber';
  const trim = factionColor || '#38bdf8';
  const altY = (isBomber ? -22 : -20) + pose.hoverY;
  const glow = clamp(pose.afterburnerGlow, 0.25, 1);

  ctx.save();
  ctx.scale(pose.facing, 1);
  ctx.translate(0, altY);
  ctx.rotate(pose.bankAngle);

  if (!isBomber) {
    // Fighter Jet: swept delta wings, fuselage, cockpit canopy, glowing afterburner
    // Afterburner flame plume
    ctx.fillStyle = `rgba(56, 189, 248, ${0.4 + glow * 0.5})`;
    ctx.beginPath();
    ctx.moveTo(-11, -1.6);
    ctx.lineTo(-18 - glow * 6.5, 0);
    ctx.lineTo(-11, 1.6);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = `rgba(251, 146, 60, ${0.6 + glow * 0.4})`;
    ctx.beginPath();
    ctx.moveTo(-11, -1.0);
    ctx.lineTo(-14.5 - glow * 3.5, 0);
    ctx.lineTo(-11, 1.0);
    ctx.closePath();
    ctx.fill();

    // Swept delta wings
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(7.5, 0);
    ctx.lineTo(-7.5, -11.5);
    ctx.lineTo(-10.5, -9.8);
    ctx.lineTo(-6.2, 0);
    ctx.lineTo(-10.5, 9.8);
    ctx.lineTo(-7.5, 11.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Faction wingtip markings
    ctx.fillStyle = trim;
    ctx.fillRect(-9.2, -10.2, 3.0, 2.2);
    ctx.fillRect(-9.2, 8.0, 3.0, 2.2);

    // Sleek central fuselage
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(3, -2.8);
    ctx.lineTo(-11.5, -2.0);
    ctx.lineTo(-11.5, 2.0);
    ctx.lineTo(3, 2.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glossy canopy
    drawEllipse(ctx, 4.5, 0, 3.6, 1.4, '#38bdf8', '#0284c7', 0.6);

    if (pose.emitMuzzle || pose.emitSmoke) {
      drawMuzzleFx(ctx, 13.5, 0, 0, pose.emitMuzzle, pose.emitSmoke, 0.85, tick);
    }
  } else {
    // Stealth Bomber: dark flying-wing stealth silhouette + twin recessed glowing vents
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-3, -15.5);
    ctx.lineTo(-10.5, -13.5);
    ctx.lineTo(-5.5, -5.5);
    ctx.lineTo(-10.5, 0);
    ctx.lineTo(-5.5, 5.5);
    ctx.lineTo(-10.5, 13.5);
    ctx.lineTo(-3, 15.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Faceted stealth ridge highlight & subtle faction trim
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-4, -12.5);
    ctx.moveTo(10, 0);
    ctx.lineTo(-4, 12.5);
    ctx.stroke();

    ctx.strokeStyle = trim;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-2, -9.5);
    ctx.lineTo(-6.5, -11.2);
    ctx.moveTo(-2, 9.5);
    ctx.lineTo(-6.5, 11.2);
    ctx.stroke();

    // Recessed cockpit slit
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(2.5, -2.0, 3.2, 4.0);

    // Twin recessed exhaust vents pulsing with afterburnerGlow
    drawEllipse(ctx, -6.5, -3.2, 2.2 + glow * 1.2, 1.2, `rgba(167, 139, 250, ${0.45 + glow * 0.5})`);
    drawEllipse(ctx, -6.5, 3.2, 2.2 + glow * 1.2, 1.2, `rgba(167, 139, 250, ${0.45 + glow * 0.5})`);

    if (pose.emitMuzzle) {
      drawEllipse(ctx, 0, 0, 4.5, 3.0, 'rgba(251, 146, 60, 0.75)');
    }
  }

  ctx.restore();
}

/**
 * Draw a tiny amber unsupplied warning icon (crate / exclamation badge) above unsupplied military units.
 */
function drawUnsuppliedBadge(ctx, cx, topY, tick) {
  const pulse = 0.82 + 0.18 * Math.sin(tick * 0.24);
  ctx.save();
  ctx.translate(cx, topY);
  ctx.scale(pulse, pulse);

  // Tiny amber supply-crate / warning badge
  ctx.fillStyle = '#f59e0b';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(0, 0, 3.6, 0, TWO_PI);
  ctx.fill();
  ctx.stroke();

  // Crisp exclamation mark
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-0.65, -2.2, 1.3, 2.4);
  ctx.fillRect(-0.65, 1.0, 1.3, 1.1);
  ctx.restore();
}

/**
 * Draw a crisp floating veterancy chevron badge above a veteran/elite unit.
 * Rank 1 (Veteran): 1 silver chevron (`#e2e8f0`).
 * Rank 2+ (Elite): 2 gold chevrons (`#fbbf24`) + subtle crown pip.
 */
function drawVeterancyBadge(ctx, cx, topY, rank) {
  const isElite = rank >= 2;
  const color = isElite ? '#fbbf24' : '#e2e8f0';
  const count = isElite ? 2 : 1;

  ctx.save();
  ctx.translate(cx, topY);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < count; i++) {
    const oy = -i * 2.6;
    // Dark outline for high contrast over terrain and night skies
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-3.2, oy + 1.4);
    ctx.lineTo(0, oy - 1.3);
    ctx.lineTo(3.2, oy + 1.4);
    ctx.stroke();

    // Metallic chevron stroke
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-3.2, oy + 1.4);
    ctx.lineTo(0, oy - 1.3);
    ctx.lineTo(3.2, oy + 1.4);
    ctx.stroke();
  }

  if (isElite) {
    // Tiny gold star pip above the double chevrons
    ctx.fillStyle = '#fef08a';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.arc(0, -5.8, 1.1, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draw an animated isometric civilization unit at screen coordinates `(sx, sy)`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx - Screen X coordinate
 * @param {number} sy - Screen Y coordinate
 * @param {number} zoom - Camera zoom scale
 * @param {object} unit - Unit state (`typeId`, `action`, `dir`, `animTick`, `selected`, `hp`, `maxHp`, `carryType`)
 * @param {string} factionColor - Primary faction color hex/CSS string
 * @param {number} [tick=0] - Global animation tick
 */
export function drawCivUnit(ctx, sx, sy, zoom, unit, factionColor, tick = 0, extraOpts = null) {
  if (!ctx || !unit || !(zoom > 0)) return;

  // Draw any detached vector corpses (units already removed from state.civUnits)
  // once per frame before live units so live units remain on top.
  flushVectorCorpsesForFrame(ctx, zoom, unit, tick);

  const pose = computeUnitPose(unit, tick);
  const typeId = unit.typeId || pose.typeId || 'villager';
  const isVectorKind = Boolean(vectorKindForTypeId(typeId));
  // A4b: non-vector types with a glb index entry (mounts, siege, naval, air, mech, drones) take the same drawVectorUnit
  // path (glb sprite first); until their body is decoded drawVectorUnit returns false and the old art draws.
  const vectorLike = isVectorKind || glbUnitTypeMapped(unit);
  if (!vectorLike && pose.alpha <= 0.01) return;

  // Procedural vector units (civVectorUnits.js): villager / clubman / spearman /
  // champion / crossbowman / monk / scholar are drawn from the cached vector rig
  // and skip the old model (and painted sheet). Selection ring / HP / badge overlays unchanged.
  let vectorEraIndex = 0;
  if (vectorLike) {
    if (Number.isFinite(extraOpts?.eraIndex)) {
      vectorEraIndex = extraOpts.eraIndex;
    } else if (Number.isFinite(unit.eraIndex)) {
      vectorEraIndex = unit.eraIndex;
    }
  }
  const vectorAlpha = unit.action === 'dead' ? 1 : pose.alpha;
  const vectorDrawn = vectorLike
    ? drawVectorUnit(ctx, sx, sy, zoom, unit, factionColor, tick, vectorAlpha, vectorEraIndex)
    : false;
  if (vectorLike && !vectorDrawn && unit.action === 'dead') return;
  if (!vectorDrawn && pose.alpha <= 0.01) return;
  // Painted-art drop-in hook: ready painted sprite replaces the procedural unit model;
  // overlays (HP, unsupplied, veterancy) below still render. Falls through otherwise.
  const paintedEntry = vectorDrawn ? null : getPaintedUnit(typeId);
  const isAirUnit = typeId === 'fighter_jet' || typeId === 'stealth_bomber';
  const isLarge =
    typeId === 'battle_tank' ||
    typeId === 'war_chariot' ||
    typeId === 'artillery' ||
    typeId === 'singularity_mech' ||
    typeId === 'frigate' ||
    typeId === 'battleship' ||
    typeId === 'stealth_bomber';
  const isMedium =
    typeId === 'cavalry' ||
    typeId === 'field_cannon' ||
    typeId === 'armored_car' ||
    typeId === 'autonomous_drone' ||
    typeId === 'galley' ||
    typeId === 'fighter_jet';

  if (vectorDrawn) {
    // Vector rig already drawn above; fall through to the overlays below.
  } else if (paintedEntry) {
    drawPaintedUnit(ctx, paintedEntry, { sx, sy, zoom, unit, tick, alpha: pose.alpha });
  } else {
    // Delegate 2.5D unit & citizen model rendering to civUnitModels.js
    drawCivUnitModel(ctx, unit, {
      x: sx,
      y: sy,
      scale: zoom,
      eraIndex: Number.isFinite(extraOpts?.eraIndex)
        ? extraOpts.eraIndex
        : Number.isFinite(unit.eraIndex)
          ? unit.eraIndex
          : 0,
      nightAlpha: Number.isFinite(extraOpts?.nightAlpha)
        ? extraOpts.nightAlpha
        : Number.isFinite(unit.nightAlpha)
          ? unit.nightAlpha
          : 0,
      timeSec: Number.isFinite(extraOpts?.timeSec) ? extraOpts.timeSec : tick / 30,
      tick,
      animPose: pose,
      teamColor: factionColor || '#3b82f6',
      selected: Boolean(unit.selected),
    });
  }

  // Unsupplied & veterancy badge overlay (HP bars come from civMarkers.js)
  const hasHp = Number.isFinite(unit.hp) && Number.isFinite(unit.maxHp) && unit.maxHp > 0;
  const barY = isAirUnit ? -36 : isLarge ? -28 : isMedium ? -23 : -20;
  const hpBarShown = hasHp && pose.action !== 'dead' && (unit.selected || unit.hp < unit.maxHp);
  const isMilitary = (typeId !== 'villager' && typeId !== 'citizen') || unit.isMilitary === true;
  const showUnsupplied = isMilitary && unit.supplied === false && pose.action !== 'dead';
  const rawRank = Number.isFinite(unit.veterancyRank) ? unit.veterancyRank : 0;
  const killRank = (unit.kills || 0) >= 6 ? 2 : (unit.kills || 0) >= 3 ? 1 : 0;
  const vetRank = pose.action !== 'dead' ? Math.max(rawRank, killRank) : 0;
  const showVeterancy = vetRank >= 1;

  if (showUnsupplied || showVeterancy) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(zoom, zoom);
    ctx.globalAlpha *= pose.alpha;
    if (showUnsupplied) {
      const badgeY = hpBarShown ? barY - 6.5 : barY - 1.5;
      drawUnsuppliedBadge(ctx, 0, badgeY, tick);
    }
    if (showVeterancy) {
      const vetX = showUnsupplied ? 8.5 : hpBarShown ? (isLarge ? 15.5 : 11.5) : 0;
      const vetY = hpBarShown ? barY + 0.5 : barY - 2.0;
      drawVeterancyBadge(ctx, vetX, vetY, vetRank);
    }
    ctx.restore();
  }
}

/* -------------------------------------------------------------------------- */
/* Building Renderers                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Draw wooden/steel scaffolding around an incomplete building plus a progress bar.
 */
function drawScaffolding(ctx, radius, height, progress) {
  const p = clamp(Number.isFinite(progress) ? progress : 0.45, 0, 1);

  ctx.strokeStyle = '#a16207';
  ctx.lineWidth = 1.2;
  const posts = [-radius, 0, radius];
  for (const px of posts) {
    ctx.beginPath();
    ctx.moveTo(px, 4);
    ctx.lineTo(px, -height - 4);
    ctx.stroke();
  }
  // Cross braces
  ctx.strokeStyle = '#ca8a04';
  ctx.lineWidth = 0.9;
  for (let y = -4; y >= -height; y -= 9) {
    ctx.beginPath();
    ctx.moveTo(-radius, y);
    ctx.lineTo(radius, y);
    ctx.stroke();
  }
  // Diagonal brace
  ctx.beginPath();
  ctx.moveTo(-radius, 2);
  ctx.lineTo(radius, -height);
  ctx.stroke();

  // Construction progress bar
  const barW = 28;
  const barY = -height - 12;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.fillRect(-barW * 0.5 - 1, barY - 1, barW + 2, 5.2);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(-barW * 0.5, barY, barW * p, 3.2);
}

/**
 * Draw an isometric civilization building at screen coordinates `(sx, sy)`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx - Screen X coordinate
 * @param {number} sy - Screen Y coordinate
 * @param {number} zoom - Camera zoom scale
 * @param {object} building - Building state (`typeId`, `era`, `completed`, `progress`, `occupied`, `occupants`, `hp`, `maxHp`)
 * @param {string} factionColor - Primary faction color
 * @param {number} [dayHour=12] - Hour of day (0..24); night lights active when `>= 20 || < 5.5`
 * @param {number} [tick=0] - Global animation tick
 */
export function drawCivBuilding(ctx, sx, sy, zoom, building, factionColor, dayHour = 12, tick = 0) {
  if (!ctx || !building || !(zoom > 0)) return;

  const typeId = building.typeId || 'mud_hut';
  const faction = factionColor || '#3b82f6';
  const isNight = dayHour >= 20 || dayHour < 5.5;
  const isOccupied = building.occupied !== false && (building.occupants == null || building.occupants > 0);
  const lit = isNight && isOccupied;
  const completed = building.completed !== false;
  const buildScaleY = completed ? 1 : 0.35 + 0.65 * clamp(building.progress ?? 0.4, 0, 1);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(zoom, zoom);

  // Ground contact shadow
  const isGrand =
    typeId === 'civic_center' ||
    typeId === 'arcology' ||
    typeId === 'siege_tank_factory' ||
    typeId === 'shipyard' ||
    typeId === 'military_airfield' ||
    typeId === 'singularity_core_site';
  const baseR = isGrand ? 24 : 17;
  drawEllipse(ctx, 0, 4, baseR, baseR * 0.5, 'rgba(15, 23, 42, 0.28)');

  ctx.save();
  if (!completed) {
    ctx.scale(1, buildScaleY);
  }

  let roofHeight = 20;

  switch (typeId) {
    case 'civic_center': {
      const era = Number.isFinite(building.era) ? building.era : 1;
      roofHeight = era >= 3 ? 38 : era >= 2 ? 32 : 26;

      // Stone courtyard plaza base
      drawIsoBox(ctx, 0, 4, 22, 22, 3, '#cbd5e1', '#94a3b8', '#64748b');

      if (era <= 0) {
        // Ancient timber & stone hall
        drawIsoBox(ctx, 0, 1, 14, 12, 11, '#d6b48c', '#b08968', '#8d6e53');
        drawIsoGableRoof(ctx, 0, 1, 14, 12, 11, 9, '#a16207', '#854d0e');
      } else if (era === 1) {
        // Classical/medieval stone hall with twin side wings
        drawIsoBox(ctx, 0, 1, 15, 13, 14, '#e2e8f0', '#cbd5e1', '#94a3b8');
        drawIsoGableRoof(ctx, 0, 1, 15, 13, 14, 9, shadeColor(faction, 0.9), shadeColor(faction, 0.7));
      } else if (era === 2) {
        // Industrial grand hall with clock dome
        drawIsoBox(ctx, 0, 1, 16, 14, 17, '#e2e8f0', '#b91c1c', '#991b1b');
        drawEllipse(ctx, 0, -18, 8.5, 6.5, '#64748b', '#1e293b', 0.8);
        drawEllipse(ctx, 0, -24, 2.2, 2.2, '#facc15');
      } else {
        // Modern / future glass spire hall
        drawIsoBox(ctx, 0, 1, 15, 15, 22, '#7dd3fc', '#0284c7', '#0369a1');
        drawIsoBox(ctx, 0, -21, 8, 8, 12, '#e0f2fe', '#38bdf8', '#0284c7');
      }

      // Warm glowing windows & torches
      drawWindow(ctx, -6, -6, 3.2, 4.0, lit, 0.45);
      drawWindow(ctx, 6, -6, 3.2, 4.0, lit, -0.45);
      drawFlagpole(ctx, 13, -2, 19, faction, tick);

      if (lit) {
        drawTorchFlame(ctx, -11, 4, tick, 0.9);
        drawTorchFlame(ctx, 11, 4, tick, 0.9);
      }
      break;
    }

    case 'mud_hut': {
      roofHeight = 16;
      // Round clay wall cylinder
      ctx.fillStyle = '#c29b6c';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.ellipse(0, 1, 11, 5.8, 0, 0, Math.PI);
      ctx.lineTo(-11, -7);
      ctx.ellipse(0, -7, 11, 5.2, 0, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Doorway / glowing hearth
      ctx.fillStyle = lit ? '#f59e0b' : '#451a03';
      ctx.beginPath();
      ctx.arc(-2.5, 3.5, 2.6, Math.PI, 0);
      ctx.lineTo(0.1, 5.5);
      ctx.lineTo(-5.1, 5.5);
      ctx.closePath();
      ctx.fill();

      // Small round window
      drawWindow(ctx, 4.5, -2.2, 2.6, 2.4, lit, -0.25);

      // Conical thatched straw roof
      ctx.fillStyle = '#ca8a04';
      ctx.strokeStyle = '#713f12';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(-13, -6.5);
      ctx.quadraticCurveTo(0, -19.5, 0, -18.5);
      ctx.lineTo(13, -6.5);
      ctx.quadraticCurveTo(0, -1.5, -13, -6.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Warm campfire outside occupied hut at night
      if (lit) {
        drawTorchFlame(ctx, 11.5, 5.5, tick, 0.85);
      }
      break;
    }

    case 'timber_house': {
      roofHeight = 20;
      drawIsoBox(ctx, 0, 2, 12, 10, 10, '#e7d5b8', '#d6c09d', '#b89f78');
      // Timber beams
      ctx.strokeStyle = '#5c4033';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(-12, 2);
      ctx.lineTo(-12, -8);
      ctx.moveTo(0, 8);
      ctx.lineTo(0, -2);
      ctx.moveTo(10, 2);
      ctx.lineTo(10, -8);
      ctx.stroke();

      drawIsoGableRoof(ctx, 0, 2, 12, 10, 10, 8, '#9a3412', '#7c2d12');
      // Chimney
      drawIsoBox(ctx, -4, -13, 2.2, 2.2, 6, '#94a3b8', '#64748b', '#475569');
      drawWindow(ctx, -5.5, -1.5, 3.0, 3.0, lit, 0.48);
      drawWindow(ctx, 4.8, -1.8, 3.0, 3.0, lit, -0.48);
      break;
    }

    case 'brick_apartment': {
      roofHeight = 28;
      drawIsoBox(ctx, 0, 2, 13, 12, 22, '#94a3b8', '#b91c1c', '#991b1b');
      // Rooftop parapet trim & water tank
      drawIsoBox(ctx, 0, -20, 13.4, 12.4, 1.8, '#cbd5e1', '#94a3b8', '#64748b');
      drawIsoBox(ctx, -4, -22, 3.2, 3.2, 4.5, '#a16207', '#854d0e', '#713f12');

      // 3x2 window grid on both visible walls
      for (let floor = 0; floor < 3; floor++) {
        const wy = -2 - floor * 6.2;
        drawWindow(ctx, -8.2, wy - 1.2, 2.4, 2.8, lit && (floor !== 1 || (tick % 100) < 90), 0.48);
        drawWindow(ctx, -3.5, wy + 1.1, 2.4, 2.8, lit, 0.48);
        drawWindow(ctx, 3.8, wy + 1.0, 2.4, 2.8, lit, -0.48);
        drawWindow(ctx, 8.2, wy - 1.2, 2.4, 2.8, lit && floor !== 2, -0.48);
      }
      break;
    }

    case 'arcology': {
      roofHeight = 44;
      // Tiered futuristic mega-tower with sky gardens
      drawIsoBox(ctx, 0, 3, 18, 18, 12, '#34d399', '#334155', '#1e293b');
      drawIsoBox(ctx, 0, -9, 13, 13, 14, '#10b981', '#0284c7', '#0369a1');
      drawIsoBox(ctx, 0, -23, 8, 8, 14, '#e0f2fe', '#38bdf8', '#0284c7');

      // Spire antenna + pulsing cyan beacon
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -37);
      ctx.lineTo(0, -45);
      ctx.stroke();
      const pulse = 0.55 + 0.45 * Math.sin(tick * 0.18);
      drawEllipse(ctx, 0, -45, 2.4, 2.4, `rgba(34, 211, 238, ${pulse})`);

      // Illuminated glass bands at night
      if (lit) {
        drawWindow(ctx, -6, -14, 7.5, 1.8, true, 0.48);
        drawWindow(ctx, 6, -14, 7.5, 1.8, true, -0.48);
        drawWindow(ctx, -3.8, -28, 4.8, 1.6, true, 0.48);
        drawWindow(ctx, 3.8, -28, 4.8, 1.6, true, -0.48);
      }
      break;
    }

    case 'lumber_camp': {
      roofHeight = 16;
      // Open timber shelter
      drawIsoBox(ctx, -3, 1, 10, 8, 8, '#a16207', '#78350f', '#5c2d0c');
      drawIsoGableRoof(ctx, -3, 1, 10, 8, 8, 5, '#b45309', '#92400e');
      // Stacked log pile
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = '#78350f';
        ctx.fillRect(5, 3 - i * 2.2, 10, 2.0);
        drawEllipse(ctx, 5, 4 - i * 2.2, 1.1, 1.1, '#d6a36c');
      }
      if (lit) drawTorchFlame(ctx, 3, 2, tick, 0.75);
      break;
    }

    case 'granary': {
      roofHeight = 20;
      drawIsoBox(ctx, -2, 2, 11, 9, 9, '#d6b48c', '#b08968', '#8d6e53');
      drawIsoGableRoof(ctx, -2, 2, 11, 9, 9, 6, '#ca8a04', '#a16207');
      // Grain silo cylinder
      ctx.fillStyle = '#d97706';
      ctx.fillRect(6, -12, 7.5, 13);
      drawEllipse(ctx, 9.75, -12, 3.75, 2.0, '#f59e0b', '#92400e', 0.7);
      drawWindow(ctx, -5, -2, 2.6, 2.6, lit, 0.48);
      break;
    }

    case 'quarry_camp': {
      roofHeight = 20;
      // Cut stone blocks
      drawIsoBox(ctx, -5, 3, 6, 5, 5, '#cbd5e1', '#94a3b8', '#64748b');
      drawIsoBox(ctx, 5, 4, 5, 4, 4, '#e2e8f0', '#94a3b8', '#64748b');
      // Timber derrick crane
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, 2);
      ctx.lineTo(0, -18);
      ctx.lineTo(12, -13);
      ctx.stroke();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(10, -13.8);
      ctx.lineTo(10, -4);
      ctx.stroke();
      if (lit) drawTorchFlame(ctx, -10, 4, tick, 0.75);
      break;
    }

    case 'barracks': {
      roofHeight = 22;
      drawIsoBox(ctx, 0, 2, 15, 13, 13, '#94a3b8', '#64748b', '#475569');
      // Corner battlements
      drawIsoBox(ctx, -11, -11, 3.5, 3.5, 4, '#cbd5e1', '#94a3b8', '#64748b');
      drawIsoBox(ctx, 11, -11, 3.5, 3.5, 4, '#cbd5e1', '#94a3b8', '#64748b');
      // Faction banner & gate
      drawFlagpole(ctx, 0, -11, 14, faction, tick);
      drawWindow(ctx, -6, -3, 3.0, 3.5, lit, 0.48);
      drawWindow(ctx, 6, -3, 3.0, 3.5, lit, -0.48);
      break;
    }

    case 'chariot_stable': {
      roofHeight = 18;
      drawIsoBox(ctx, 0, 2, 15, 11, 9, '#b45309', '#92400e', '#78350f');
      drawIsoGableRoof(ctx, 0, 2, 15, 11, 9, 6.5, '#d97706', '#b45309');
      // Arched stall doors
      ctx.fillStyle = '#451a03';
      ctx.fillRect(-7.5, -1, 3.6, 5.2);
      ctx.fillRect(3.8, -1, 3.6, 5.2);
      // Parked chariot wheel outside
      drawSpokedWheel(ctx, 12, 2.5, 3.5, 0, '#78350f', '#ca8a04');
      if (lit) drawTorchFlame(ctx, -11, 3, tick, 0.75);
      break;
    }

    case 'siege_tank_factory': {
      roofHeight = 28;
      drawIsoBox(ctx, 0, 3, 18, 14, 14, '#64748b', '#475569', '#334155');
      // Heavy bay door
      ctx.fillStyle = lit ? '#ea580c' : '#1e293b';
      ctx.fillRect(-8, -3, 7, 8);
      // Twin industrial smokestacks
      drawIsoBox(ctx, 7, -11, 2.4, 2.4, 13, '#475569', '#334155', '#1e293b');
      drawIsoBox(ctx, 12, -8, 2.2, 2.2, 11, '#475569', '#334155', '#1e293b');
      // Animated smoke puffs
      const sOff = (tick * 0.25) % 10;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
      ctx.beginPath();
      ctx.arc(8 + sOff * 0.4, -26 - sOff, 2.6 + sOff * 0.15, 0, TWO_PI);
      ctx.fill();
      drawWindow(ctx, 6, -3, 4.0, 2.8, lit, -0.48);
      break;
    }

    case 'drone_hangar': {
      roofHeight = 20;
      // Hexagonal landing pad
      drawEllipse(ctx, 0, 2, 19, 9.5, '#334155', '#06b6d4', 1.1);
      // Curved sleek hangar dome
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(-3, -2, 11, 10, 0, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Pulsing cyan landing lights
      const glow = 0.45 + 0.55 * Math.sin(tick * 0.22);
      drawEllipse(ctx, 11, 2, 2.2, 1.1, `rgba(34, 211, 238, ${glow})`);
      drawEllipse(ctx, 6, 6, 2.0, 1.0, `rgba(34, 211, 238, ${glow})`);
      drawEllipse(ctx, -3, -6, 3.2, 1.5, faction);
      break;
    }

    case 'watchtower': {
      roofHeight = 32;
      drawIsoBox(ctx, 0, 2, 8, 8, 22, '#94a3b8', '#78716c', '#57534e');
      // Overhanging parapet deck
      drawIsoBox(ctx, 0, -20, 10, 10, 4, '#cbd5e1', '#94a3b8', '#64748b');
      drawFlagpole(ctx, 4, -24, 11, faction, tick);
      if (lit) {
        drawTorchFlame(ctx, -2, -25, tick, 1.05);
      }
      break;
    }

    case 'research_hall': {
      roofHeight = 28;
      drawIsoBox(ctx, 0, 2, 15, 13, 13, '#e2e8f0', '#cbd5e1', '#94a3b8');
      // Observatory dome
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(0, -13, 8.2, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Telescope / dish slit
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(2, -17);
      ctx.lineTo(10, -23);
      ctx.stroke();

      drawWindow(ctx, -6, -3, 3.2, 3.6, lit, 0.48);
      drawWindow(ctx, 6, -3, 3.2, 3.6, lit, -0.48);
      break;
    }

    case 'shipyard': {
      roofHeight = 24;
      // Wooden dock pier & pilings
      ctx.fillStyle = '#5c2d0c';
      for (const px of [-16, -8, 0, 8, 16]) {
        ctx.fillRect(px - 1.2, 2, 2.4, 6);
      }
      drawIsoBox(ctx, 0, 3, 18, 13, 3.2, '#b45309', '#92400e', '#78350f');

      // Angled wooden slipway & ship keel ribs
      ctx.fillStyle = '#a16207';
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(12, 4);
      ctx.lineTo(15, 1.5);
      ctx.lineTo(-7, -3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.2;
      for (let i = -4; i <= 8; i += 3.5) {
        ctx.beginPath();
        ctx.moveTo(i, 0.5);
        ctx.lineTo(i + 1.5, -5.5);
        ctx.stroke();
      }

      // Dock workshop shed
      drawIsoBox(ctx, -9, -1, 7, 6, 8, '#c29b6c', '#92400e', '#78350f');
      drawIsoGableRoof(ctx, -9, -1, 7, 6, 8, 4.5, shadeColor(faction, 0.88), shadeColor(faction, 0.7));

      // Timber gantry crane
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(8, -21);
      ctx.lineTo(-2, -16);
      ctx.stroke();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(0, -17);
      ctx.lineTo(0, -7);
      ctx.stroke();

      drawFlagpole(ctx, -14, -9, 10, faction, tick);
      if (lit) drawTorchFlame(ctx, 13, 2, tick, 0.85);
      break;
    }

    case 'military_airfield': {
      roofHeight = 22;
      // Isometric dark asphalt tarmac runway strip
      drawIsoBox(ctx, 0, 5, 22, 16, 1.8, '#334155', '#1e293b', '#0f172a');

      // White dashed runway centerline
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(-16, 1);
      ctx.lineTo(16, 8);
      ctx.stroke();
      ctx.setLineDash([]);

      // Arched steel aircraft hangar
      ctx.fillStyle = '#64748b';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(-6, -3, 10.5, 8.5, 0, Math.PI, 0);
      ctx.lineTo(4.5, 1.5);
      ctx.lineTo(-16.5, 1.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Hangar bay opening & faction stripe
      ctx.fillStyle = lit ? '#fbbf24' : '#0f172a';
      ctx.fillRect(-12, -4.5, 8, 5.5);
      ctx.fillStyle = faction;
      ctx.fillRect(-15.5, -5.8, 19, 1.6);

      // Control tower + rotating radar dish
      drawIsoBox(ctx, 11, -2, 4.2, 4.2, 13, '#cbd5e1', '#94a3b8', '#64748b');
      drawWindow(ctx, 9.5, -12, 3.2, 2.2, lit, 0.45);
      const radarSweep = Math.sin(tick * 0.14) * 3.5;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(11, -15);
      ctx.lineTo(11, -19.5);
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(11 + radarSweep * 0.25, -20.2, 3.2, Math.PI * 0.8, Math.PI * 2.1);
      ctx.stroke();

      // Runway night edge beacons
      if (lit) {
        const blink = 0.45 + 0.55 * Math.sin(tick * 0.25);
        drawEllipse(ctx, -15, 2, 1.8, 1.0, `rgba(56, 189, 248, ${blink})`);
        drawEllipse(ctx, 0, 6, 1.8, 1.0, `rgba(250, 204, 21, ${blink})`);
        drawEllipse(ctx, 15, 9, 1.8, 1.0, `rgba(56, 189, 248, ${blink})`);
      }
      break;
    }

    case 'singularity_core_site': {
      roofHeight = 46;
      const pulse = 0.55 + 0.45 * Math.sin(tick * 0.14);

      // Monumental octagonal titanium/obsidian pedestal
      drawIsoBox(ctx, 0, 5, 21, 21, 5, '#334155', '#1e293b', '#0f172a');
      drawIsoBox(ctx, 0, 0, 14, 14, 4, '#475569', '#334155', '#1e293b');

      // Four containment pylons around the core
      const pylons = [
        [-12, -2],
        [12, -2],
        [0, -9],
        [0, 5],
      ];
      for (const [px, py] of pylons) {
        drawIsoBox(ctx, px, py, 2.6, 2.6, 15, '#64748b', '#334155', '#1e293b');
        drawEllipse(ctx, px, py - 15.5, 2.0, 1.2, `rgba(34, 211, 238, ${0.5 + pulse * 0.5})`);
      }

      // Multi-ring animated rotating violet/cyan plasma containment rings
      const coreY = -20;
      const rAngle1 = tick * 0.08;
      const rAngle2 = -tick * 0.11;

      ctx.save();
      ctx.translate(0, coreY);

      // Outer violet plasma halo
      const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 16);
      halo.addColorStop(0, 'rgba(240, 253, 250, 0.95)');
      halo.addColorStop(0.35, `rgba(34, 211, 238, ${0.65 * pulse + 0.25})`);
      halo.addColorStop(0.7, `rgba(168, 85, 247, ${0.45 * pulse + 0.15})`);
      halo.addColorStop(1, 'rgba(168, 85, 247, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, TWO_PI);
      ctx.fill();

      // Ring 1 (tilted violet)
      ctx.save();
      ctx.rotate(rAngle1);
      drawEllipse(ctx, 0, 0, 12.5, 5.0, null, '#a855f7', 1.8);
      ctx.restore();

      // Ring 2 (counter-rotating cyan)
      ctx.save();
      ctx.rotate(rAngle2 + Math.PI * 0.35);
      drawEllipse(ctx, 0, 0, 10.5, 4.2, null, '#22d3ee', 1.6);
      ctx.restore();

      // Ring 3 (equatorial gold/faction harmonic)
      drawEllipse(ctx, 0, 0, 8.2, 3.2, null, faction, 1.1);

      // Crackling plasma arcs
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 1.1;
      for (let i = 0; i < 3; i++) {
        const a = rAngle1 * 2 + (i * TWO_PI) / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 4, Math.sin(a) * 3);
        ctx.lineTo(Math.cos(a + 0.25) * 9, Math.sin(a + 0.25) * 6);
        ctx.lineTo(Math.cos(a + 0.4) * 12, Math.sin(a + 0.4) * 5);
        ctx.stroke();
      }

      // Radiant singularity nucleus
      drawEllipse(ctx, 0, 0, 4.6 + pulse * 0.9, 4.6 + pulse * 0.9, '#22d3ee');
      drawEllipse(ctx, 0, 0, 2.4, 2.4, '#ffffff');
      ctx.restore();

      // Towering skyward beacon column when completed!
      if (completed) {
        const beamH = 72;
        const beamGrad = ctx.createLinearGradient(0, coreY, 0, coreY - beamH);
        beamGrad.addColorStop(0, 'rgba(34, 211, 238, 0.72)');
        beamGrad.addColorStop(0.5, 'rgba(168, 85, 247, 0.42)');
        beamGrad.addColorStop(1, 'rgba(168, 85, 247, 0)');
        ctx.fillStyle = beamGrad;
        ctx.fillRect(-5.5, coreY - beamH, 11, beamH);

        ctx.fillStyle = `rgba(240, 253, 250, ${0.45 + pulse * 0.4})`;
        ctx.fillRect(-1.8, coreY - beamH * 0.88, 3.6, beamH * 0.88);
      }
      break;
    }

    default: {
      drawIsoBox(ctx, 0, 2, 12, 12, 12, '#cbd5e1', faction, shadeColor(faction, 0.72));
      drawWindow(ctx, -4, -3, 3, 3, lit, 0.48);
      break;
    }
  }

  ctx.restore(); // end buildScaleY

  // Scaffolding & construction progress bar if incomplete
  if (!completed) {
    drawScaffolding(ctx, baseR * 0.72, roofHeight, building.progress);
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Resource Node Renderer                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Draw an isometric resource node (`wood`, `food`, `stone`, `gold`, `iron`, `oil`)
 * that scales visually as `amount / maxAmount` depletes.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx - Screen X coordinate
 * @param {number} sy - Screen Y coordinate
 * @param {number} zoom - Camera zoom scale
 * @param {object} res - Resource node `{ type, amount, maxAmount }`
 * @param {number} [tick=0] - Global animation tick
 */
export function drawCivResourceNode(ctx, sx, sy, zoom, res, tick = 0) {
  if (!ctx || !res || !(zoom > 0)) return;

  const maxAmt = Number.isFinite(res.maxAmount) && res.maxAmount > 0 ? res.maxAmount : 100;
  const amt = Number.isFinite(res.amount) ? Math.max(0, res.amount) : maxAmt;
  const amountPct = clamp(amt / maxAmt, 0, 1);
  const timeSec = (Number.isFinite(tick) ? tick : 0) / 60;
  const nightAlpha = Number.isFinite(res.nightAlpha) ? clamp(res.nightAlpha, 0, 1) : 0;

  // A4a: GLB deposit ('props/<type>_deposit') when a static entry is ready; procedural node otherwise.
  if (drawGlbResourceNode(ctx, res, sx, sy, zoom)) return;

  drawResourceNodeModel(ctx, res, {
    x: sx,
    y: sy,
    scale: zoom,
    nightAlpha,
    timeSec,
    amountPct,
  });
}

/* -------------------------------------------------------------------------- */
/* Projectile Renderer                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Draw an in-flight projectile between screen points `(sx, sy)` and `(tx, ty)`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx - Start screen X
 * @param {number} sy - Start screen Y
 * @param {number} tx - Target screen X
 * @param {number} ty - Target screen Y
 * @param {number} progress - Normalized flight progress in [0, 1]
 * @param {object} [proj] - Projectile descriptor `{ kind, type, color, arcHeight }`
 * @param {number} [zoom=1] - Camera zoom scale
 */
export function drawCivProjectile(ctx, sx, sy, tx, ty, progress, proj = {}, zoom = 1) {
  if (!ctx || !(zoom > 0)) return;
  const p = clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
  const rawKind = (proj?.kind || proj?.type || 'arrow').toString().toLowerCase();

  const dx = (Number.isFinite(tx) ? tx : 0) - (Number.isFinite(sx) ? sx : 0);
  const dy = (Number.isFinite(ty) ? ty : 0) - (Number.isFinite(sy) ? sy : 0);
  const dist = Math.hypot(dx, dy);

  const isFlat = (
    rawKind === 'laser' || rawKind === 'beam' || rawKind === 'plasma' || rawKind === 'rail_beam' ||
    rawKind === 'bullet' || rawKind === 'musket' || rawKind === 'tracer' || rawKind === 'tank_shell' ||
    rawKind === 'sniper_trace' || rawKind === 'sniper' || rawKind === 'rocket' || rawKind === 'missile' ||
    rawKind === 'flame_jet' || rawKind === 'flame'
  );

  let x;
  let y;
  let angle;

  if (isFlat) {
    x = (Number.isFinite(sx) ? sx : 0) + dx * p;
    y = (Number.isFinite(sy) ? sy : 0) + dy * p;
    angle = Math.atan2(dy, dx);
  } else {
    const isHeavyArc = rawKind === 'cannonball' || rawKind === 'shell' || rawKind === 'artillery' || rawKind === 'boulder' || rawKind === 'rock' || rawKind === 'trebuchet';
    const defaultArc = isHeavyArc
      ? Math.min(70 * zoom, dist * 0.34 + 14 * zoom)
      : Math.min(42 * zoom, dist * 0.22 + 8 * zoom);
    const arcH = Number.isFinite(proj?.arcHeight) ? proj.arcHeight * zoom : defaultArc;
    const arcY = -4 * arcH * p * (1 - p);
    x = (Number.isFinite(sx) ? sx : 0) + dx * p;
    y = (Number.isFinite(sy) ? sy : 0) + dy * p + arcY;
    const dArcDy = -4 * arcH * (1 - 2 * p);
    angle = Math.atan2(dy + dArcDy, dx);
  }

  const timeSec = Number.isFinite(proj?.timeSec) ? proj.timeSec : p * 2.0;
  const nightAlpha = Number.isFinite(proj?.nightAlpha) ? clamp(proj.nightAlpha, 0, 1) : 0;

  drawBattleProjectileModel(ctx, proj || { kind: rawKind }, {
    x,
    y,
    angle,
    scale: zoom,
    nightAlpha,
    timeSec,
  });
}

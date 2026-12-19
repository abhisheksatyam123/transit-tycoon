/**
 * High-Detail 2.5D Isometric Procedural Unit & Citizen Models.
 *
 * Pure Canvas2D procedural art (zero raster images, zero DOM dependencies).
 * Supports era-evolving citizens, infantry, ranged, mounted, heavy armor,
 * artillery, autonomous drones, singularity mechs, naval warships, and air
 * units with directional highlights, contact shadows, team trim, and night
 * emissives (torches/lanterns in early eras; headlights, visors, thrusters,
 * navigation strobes, and plasma cores in modern/AI/Singularity eras).
 */

import { CIV_UNIT_TYPES } from '../config/civUnits.js';
import { getDefaultUnitInventory } from '../config/civUnitInventory.js';
import { computeUnitPose } from './civAnim.js';
import { drawArcherModel } from './models/archerModel.js';
import { drawInfantryModel } from './models/infantryModel.js';
import { FIREARMS_MODEL_TYPES, drawFirearmsModel } from './models/firearmsModel.js';
import { MOUNTED_MODEL_TYPES, drawMountedModel } from './models/mountedModel.js';
import { AOE_SIEGE_MODEL_TYPES, drawAoeSiegeModel } from './models/aoeSiegeModels.js';
import { AOE_COUNTER_MODEL_TYPES, drawAoeCounterModel } from './models/aoeCounterModels.js';
import { AOE_MOUNTED_MODEL_TYPES, drawAoeMountedModel } from './models/aoeMountedModels.js';
import { AOE_NAVAL_MODEL_TYPES, drawAoeNavalModel } from './models/aoeNavalModels.js';
import { RON_UNIT_MODEL_TYPES, drawRonUnitModel } from './models/ronUnitModels.js';

const TWO_PI = Math.PI * 2;
const INK = '#2e1c0d';
const INK_SOFT = 'rgba(46, 28, 13, 0.72)';

const EXTRA_MODEL_IDS = [
  'citizen', 'swordsman', 'musketman', 'infantry',
  'bullock_cart', 'iron_smith', 'merchant_truck', 'scholar',
];

const FIREARMS_DISPATCH_SET = new Set([
  'hand_cannoneer',
  'musketeer',
  'musketman',
  'rifleman',
  'sniper',
  'machine_gunner',
  'rail_sniper',
  ...(Array.isArray(FIREARMS_MODEL_TYPES) ? FIREARMS_MODEL_TYPES : []),
]);

const MOUNTED_DISPATCH_SET = new Set([
  'horse_archer',
  'cavalry',
  'knight',
  'dragoon',
  'mounted_rifleman',
  'mechanized_infantry',
  'hover_cavalry',
  ...(Array.isArray(MOUNTED_MODEL_TYPES) ? MOUNTED_MODEL_TYPES : []),
]);

const MELEE_INFANTRY_DISPATCH_SET = new Set([
  'clubman',
  'spearman',
  'swordsman',
  'infantry',
]);

const AOE_SIEGE_DISPATCH_SET = new Set(
  Array.isArray(AOE_SIEGE_MODEL_TYPES) ? AOE_SIEGE_MODEL_TYPES : []
);
const AOE_COUNTER_DISPATCH_SET = new Set(
  Array.isArray(AOE_COUNTER_MODEL_TYPES) ? AOE_COUNTER_MODEL_TYPES : []
);
const AOE_MOUNTED_DISPATCH_SET = new Set(
  Array.isArray(AOE_MOUNTED_MODEL_TYPES) ? AOE_MOUNTED_MODEL_TYPES : []
);
const AOE_NAVAL_DISPATCH_SET = new Set(
  Array.isArray(AOE_NAVAL_MODEL_TYPES) ? AOE_NAVAL_MODEL_TYPES : []
);
const RON_UNIT_DISPATCH_SET = new Set([
  'general',
  'spy',
  'commando',
  'supply_wagon',
  'flamethrower',
  'aa_gun',
  'attack_helicopter',
  'aircraft_carrier',
  ...(Array.isArray(RON_UNIT_MODEL_TYPES) ? RON_UNIT_MODEL_TYPES : []),
]);

/**
 * All supported unit & citizen model IDs (derived from `js/config/civUnits.js`
 * plus `'citizen'`, infantry, firearms, mounted, and classic AoE variants).
 * @type {ReadonlyArray<string>}
 */
export const UNIT_MODEL_IDS = Object.freeze(
  Array.from(
    new Set([
      ...CIV_UNIT_TYPES.map((u) => u.id),
      ...EXTRA_MODEL_IDS,
      ...FIREARMS_DISPATCH_SET,
      ...MOUNTED_DISPATCH_SET,
      ...AOE_SIEGE_DISPATCH_SET,
      ...AOE_COUNTER_DISPATCH_SET,
      ...AOE_MOUNTED_DISPATCH_SET,
      ...AOE_NAVAL_DISPATCH_SET,
      ...RON_UNIT_DISPATCH_SET,
    ])
  )
);

/* -------------------------------------------------------------------------- */
/* Color & Drawing Primitives                                                 */
/* -------------------------------------------------------------------------- */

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

function drawEllipse(ctx, cx, cy, rx, ry, fill, stroke = null, lineWidth = 1, rotation = 0) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.1, rx), Math.max(0.1, ry), rotation, 0, TWO_PI);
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

function drawIsoBox(ctx, cx, cy, rx, ry, h, topCol, leftCol, rightCol, strokeCol = INK_SOFT) {
  const dx1 = rx;
  const dy1 = rx * 0.5;
  const dx2 = -ry;
  const dy2 = ry * 0.5;

  const bxN = cx - dx1 - dx2;
  const byN = cy - dy1 - dy2;
  const bxE = cx + dx1 - dx2;
  const byE = cy + dy1 - dy2;
  const bxS = cx + dx1 + dx2;
  const byS = cy + dy1 + dy2;
  const bxW = cx - dx1 + dx2;
  const byW = cy - dy1 + dy2;

  // Left face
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
    ctx.lineWidth = 0.65;
    ctx.stroke();
  }

  // Right face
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
    ctx.lineWidth = 0.65;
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
    ctx.lineWidth = 0.65;
    ctx.stroke();
  }
}

function drawGlow(ctx, x, y, radius, innerRgba, outerRgba = 'rgba(255,255,255,0)') {
  const r = Math.max(0.5, radius);
  if (typeof ctx.createRadialGradient === 'function') {
    const g = ctx.createRadialGradient(x, y, 0.2, x, y, r);
    g.addColorStop(0, innerRgba);
    g.addColorStop(1, outerRgba);
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = innerRgba;
  }
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TWO_PI);
  ctx.fill();
}

function drawHeadlightCone(ctx, x, y, dirAngle, nightAlpha, len = 18) {
  if (!(nightAlpha > 0.05)) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(dirAngle);
  ctx.fillStyle = `rgba(254, 249, 195, ${(0.32 * nightAlpha).toFixed(3)})`;
  ctx.beginPath();
  ctx.moveTo(0, -1.2);
  ctx.lineTo(len, -5.2);
  ctx.lineTo(len, 5.2);
  ctx.lineTo(0, 1.2);
  ctx.closePath();
  ctx.fill();
  drawEllipse(ctx, 0.5, 0, 1.5, 1.5, `rgba(255, 255, 255, ${(0.85 * nightAlpha).toFixed(3)})`);
  ctx.restore();
}

function drawTorchEmissive(ctx, x, y, nightAlpha, timeSec, scale = 1) {
  if (!(nightAlpha > 0.05)) return;
  const flick = 0.86 + 0.14 * Math.sin(timeSec * 14 + x);
  drawGlow(
    ctx,
    x,
    y,
    7.5 * scale * flick,
    `rgba(251, 146, 60, ${(0.55 * nightAlpha).toFixed(3)})`,
    'rgba(251, 146, 60, 0)'
  );
  drawEllipse(ctx, x, y, 1.3 * scale, 1.9 * scale * flick, '#fef08a');
}

function drawMuzzleBlast(ctx, mx, my, angleRad, emitMuzzle, emitSmoke, scale = 1, timeSec = 0) {
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(angleRad);
  if (emitSmoke) {
    const drift = (timeSec * 12) % 4;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.55)';
    ctx.beginPath();
    ctx.arc(3 * scale + drift, -1 * scale, 3.3 * scale, 0, TWO_PI);
    ctx.arc(6.5 * scale + drift * 1.1, 1.1 * scale, 2.5 * scale, 0, TWO_PI);
    ctx.fill();
  }
  if (emitMuzzle) {
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.moveTo(0, -2.4 * scale);
    ctx.lineTo(7.5 * scale, -3.8 * scale);
    ctx.lineTo(5 * scale, -0.9 * scale);
    ctx.lineTo(10.8 * scale, 0);
    ctx.lineTo(5 * scale, 0.9 * scale);
    ctx.lineTo(7.5 * scale, 3.8 * scale);
    ctx.lineTo(0, 2.4 * scale);
    ctx.closePath();
    ctx.fill();
    drawEllipse(ctx, 3.4 * scale, 0, 3.6 * scale, 1.5 * scale, '#fef9c3');
  }
  ctx.restore();
}

function drawSpokedWheel(ctx, cx, cy, r, angle, rimCol = '#78350f', spokeCol = '#d97706') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(0.84, 1);
  ctx.strokeStyle = rimCol;
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TWO_PI);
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
  drawEllipse(ctx, 0, 0, 1.4, 1.4, '#f59e0b');
  ctx.restore();
}

function drawWaterWake(ctx, cx, cy, length, wakePhase) {
  ctx.save();
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.62)';
  ctx.lineWidth = 1.15;
  for (let i = 0; i < 3; i++) {
    const p = (wakePhase + i / 3) % 1;
    const wx = cx - length * (0.38 + p * 0.65);
    const spread = 2.4 + p * 5.6;
    ctx.globalAlpha = (1 - p) * 0.68;
    ctx.beginPath();
    ctx.moveTo(wx + 3.8, cy - spread * 0.35);
    ctx.lineTo(wx, cy - spread);
    ctx.moveTo(wx + 3.8, cy + spread * 0.35);
    ctx.lineTo(wx, cy + spread);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHorse(ctx, cx, cy, stride, bobY, coat = '#92400e', saddle = '#2563eb', scale = 1) {
  ctx.save();
  ctx.translate(cx, cy + bobY);
  ctx.scale(scale, scale);

  const l1 = Math.sin(stride) * 3.5;
  const l2 = Math.sin(stride + Math.PI * 0.55) * 3.5;
  const l3 = Math.sin(stride + Math.PI) * 3.5;
  const l4 = Math.sin(stride + Math.PI * 1.55) * 3.5;

  // Far legs
  ctx.strokeStyle = shade(coat, 0.68);
  ctx.lineWidth = 1.65;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-5, -5);
  ctx.lineTo(-5.5 + l3, 0.3);
  ctx.moveTo(4, -5);
  ctx.lineTo(4.5 + l2, 0.3);
  ctx.stroke();

  // Flowing tail
  ctx.strokeStyle = '#3f2305';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-7.5, -8.4);
  ctx.quadraticCurveTo(-11.5, -7.2 + l1 * 0.25, -10.8, -3.6);
  ctx.stroke();

  // Shaded torso + sunlit back highlight
  drawEllipse(ctx, 0, -7.6, 8.0, 3.7, coat, INK, 0.85);
  drawEllipse(ctx, 0.4, -9.0, 5.8, 1.5, shade(coat, 1.2));

  // Team caparison / saddle
  ctx.fillStyle = saddle;
  ctx.beginPath();
  ctx.ellipse(-0.4, -8.5, 4.1, 2.3, 0, 0, TWO_PI);
  ctx.fill();
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 0.5;
  ctx.stroke();

  // Near legs
  ctx.strokeStyle = coat;
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.moveTo(-4, -5);
  ctx.lineTo(-4.2 + l4, 0.6);
  ctx.moveTo(5, -5);
  ctx.lineTo(5.5 + l1, 0.6);
  ctx.stroke();

  // Neck, head & mane
  ctx.fillStyle = coat;
  ctx.beginPath();
  ctx.moveTo(5, -9.5);
  ctx.lineTo(9.2, -14.8);
  ctx.lineTo(12.5, -12.6);
  ctx.lineTo(11.6, -10.8);
  ctx.lineTo(8.3, -11.5);
  ctx.lineTo(7.1, -6.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  ctx.stroke();

  ctx.strokeStyle = '#3f2305';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(5.2, -10.1);
  ctx.lineTo(8.7, -14.7);
  ctx.stroke();

  ctx.restore();
}

function drawCarryBundle(ctx, x, y, carryType) {
  const type = carryType || 'wood';
  ctx.save();
  ctx.translate(x, y);
  if (type === 'wood') {
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === 1 ? '#92400e' : '#78350f';
      ctx.fillRect(-4.6, -2.4 + i * 1.65, 9.2, 1.55);
      ctx.fillStyle = '#e5b887';
      ctx.fillRect(3.6, -2.4 + i * 1.65, 1.3, 1.55);
    }
  } else if (type === 'food' || type === 'wheat') {
    // Golden wheat sheaf / berry basket
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.ellipse(0, -0.5, 4.2, 2.4, -0.25, 0, TWO_PI);
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-3.8, -1.6, 7.6, 1.2);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-0.8, -2.6, 1.6, 4.2);
  } else if (type === 'stone') {
    drawIsoBox(ctx, 0, 1.8, 3.4, 3.0, 3.6, '#cbd5e1', '#94a3b8', '#64748b');
  } else if (type === 'gold') {
    // Gold crate
    drawIsoBox(ctx, 0, 1.8, 3.5, 3.2, 3.8, '#fde047', '#eab308', '#a16207');
  } else {
    // Ore / iron chunk
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-3.6, 1.6);
    ctx.lineTo(-1.9, -2.7);
    ctx.lineTo(2.3, -2.2);
    ctx.lineTo(3.6, 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#93c5fd';
    ctx.fillRect(-1.2, -1.5, 2.0, 1.4);
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Citizen & Humanoid Infantry Models                                         */
/* -------------------------------------------------------------------------- */

function drawCitizenModel(ctx, unit, pose, teamColor, eraIndex, nightAlpha, timeSec) {
  const era = Number.isFinite(eraIndex) ? eraIndex : 0;
  const skin = '#f5cfa0';

  // Era-evolving palette
  let bodyCol = teamColor;
  let trimCol = shade(teamColor, 1.24);
  let legCol = '#334155';
  if (era <= 0) {
    // Stone Age pelts
    bodyCol = '#92400e';
    trimCol = teamColor;
    legCol = '#5c4033';
  } else if (era === 1) {
    // Classical tunic
    bodyCol = '#f8fafc';
    trimCol = teamColor;
    legCol = '#92400e';
  } else if (era === 2) {
    // Medieval undyed wool tunic + team hood/trim
    bodyCol = '#8a7d6a';
    trimCol = teamColor;
    legCol = '#3f2e21';
  } else if (era === 3) {
    // Industrial coat & hat
    bodyCol = '#334155';
    trimCol = teamColor;
    legCol = '#1e293b';
  } else if (era === 4) {
    // Modern jacket
    bodyCol = teamColor;
    trimCol = '#e2e8f0';
    legCol = '#1e293b';
  } else {
    // AI / Singularity visor suit
    bodyCol = '#e2e8f0';
    trimCol = teamColor;
    legCol = '#0f172a';
  }

  ctx.save();
  ctx.scale(pose.facing, 1);

  if (pose.dustPuff) {
    ctx.fillStyle = 'rgba(214, 211, 209, 0.62)';
    ctx.beginPath();
    ctx.arc(-3.6, 0.6, 2.1, 0, TWO_PI);
    ctx.arc(-5.6, -0.4, 1.4, 0, TWO_PI);
    ctx.fill();
  }

  const crouchY = pose.crouch * 3.2;
  ctx.translate(0, pose.bobY + crouchY);

  // Animated legs
  ctx.strokeStyle = legCol;
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.5, -5.8);
  ctx.lineTo(-1.5 + Math.sin(pose.leftLeg) * 3.9, 0.2);
  ctx.moveTo(1.5, -5.8);
  ctx.lineTo(1.5 + Math.sin(pose.rightLeg) * 3.9, 0.2);
  ctx.stroke();

  // Torso group
  ctx.save();
  ctx.translate(0, -5.8);
  ctx.rotate(pose.torsoLean);

  // Back arm
  ctx.strokeStyle = shade(bodyCol, 0.72);
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.moveTo(-1.9, -6.0);
  ctx.lineTo(-1.9 + Math.sin(pose.leftArm) * 4.4, -1.8 + Math.cos(pose.leftArm) * 1.4);
  ctx.stroke();

  // Backpack when idling/walking/foraging in modern+ eras or carrying supplies
  if (era >= 3 && pose.action !== 'haul') {
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.75;
    ctx.fillRect(-4.6, -6.6, 2.3, 4.6);
    ctx.strokeRect(-4.6, -6.6, 2.3, 4.6);
  }

  // Era-styled torso silhouette
  ctx.fillStyle = bodyCol;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  if (era === 2 || era === 3) {
    // Cloak / long coat flare
    ctx.moveTo(-3.8, 1.0);
    ctx.lineTo(-2.7, -7.5);
    ctx.lineTo(2.7, -7.5);
    ctx.lineTo(3.8, 1.0);
  } else {
    ctx.moveTo(-3.2, 0);
    ctx.lineTo(-2.7, -7.4);
    ctx.lineTo(2.7, -7.4);
    ctx.lineTo(3.2, 0);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Directional highlight + team sash / trim
  ctx.fillStyle = trimCol;
  if (era <= 0) {
    // Diagonal pelt sash
    ctx.beginPath();
    ctx.moveTo(-2.6, -7.2);
    ctx.lineTo(-0.5, -7.2);
    ctx.lineTo(2.8, -0.5);
    ctx.lineTo(1.2, -0.5);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillRect(-2.6, -7.2, 5.2, 1.7);
  }

  // Head + era headwear
  ctx.save();
  ctx.translate(0, -9.8);
  ctx.rotate(pose.headTilt);
  drawEllipse(ctx, 0, 0, 2.6, 2.6, skin, INK, 0.8);

  if (era <= 0) {
    // Tribal hair + team headband
    ctx.fillStyle = '#451a03';
    ctx.beginPath();
    ctx.arc(0, -0.6, 2.6, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = teamColor;
    ctx.fillRect(-2.6, -1.3, 5.2, 0.95);
  } else if (era === 1) {
    // Classical laurel/hair
    ctx.fillStyle = '#5c4033';
    ctx.beginPath();
    ctx.arc(0, -0.7, 2.5, Math.PI, 0);
    ctx.fill();
  } else if (era === 2) {
    // Medieval hood
    ctx.fillStyle = shade(teamColor, 0.7);
    ctx.beginPath();
    ctx.arc(-0.3, -0.4, 2.9, Math.PI * 0.78, Math.PI * 2.08);
    ctx.fill();
  } else if (era === 3) {
    // Industrial bowler / top hat
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-3.6, -2.2, 7.2, 1.1);
    ctx.fillRect(-2.3, -4.6, 4.6, 2.5);
  } else if (era === 4) {
    // Modern cap
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.arc(0, -0.8, 2.6, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(0.2, -1.5, 3.2, 0.9);
  } else {
    // AI / Singularity visor helmet + glowing cyan visor
    drawEllipse(ctx, 0, -0.2, 2.8, 2.7, '#f1f5f9', '#334155', 0.6);
    const vGlow = 0.72 + 0.28 * Math.sin(timeSec * 5);
    ctx.fillStyle = `rgba(34, 211, 238, ${vGlow.toFixed(2)})`;
    ctx.fillRect(0.2, -1.2, 2.6, 1.5);
    if (nightAlpha > 0.05) {
      drawGlow(ctx, 1.8, -0.5, 4.5, `rgba(34, 211, 238, ${(0.55 * nightAlpha).toFixed(3)})`);
    }
  }
  ctx.restore();

  // Front arm + active tool
  ctx.save();
  ctx.translate(2.0, -5.9);
  const armAngle =
    pose.action === 'chop' || pose.action === 'mine' || pose.action === 'build' || pose.action === 'forage'
      ? pose.toolAngle
      : pose.rightArm;
  ctx.rotate(armAngle * 0.65);

  ctx.strokeStyle = bodyCol;
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(3.2, 2.5);
  ctx.stroke();

  if (pose.action === 'chop') {
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(2.8, 2.3);
    ctx.lineTo(8.0, -3.7);
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(6.6, -2.5);
    ctx.lineTo(10.0, -4.6);
    ctx.lineTo(8.6, -0.5);
    ctx.closePath();
    ctx.fill();
  } else if (pose.action === 'mine') {
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(2.8, 2.3);
    ctx.lineTo(7.9, -3.2);
    ctx.stroke();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(7.9, -3.2, 3.5, -2.4, -0.4);
    ctx.stroke();
  } else if (pose.action === 'build') {
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(2.8, 2.3);
    ctx.lineTo(6.9, -2.5);
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.fillRect(5.2, -4.3, 3.6, 2.1);
  } else if (pose.action === 'forage') {
    // Curved sickle
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.arc(4.8, 2.6, 2.9, -1.8, 0.9);
    ctx.stroke();
  } else if (nightAlpha > 0.12 && era <= 3) {
    // Early-era lantern / torch at night
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(3.0, 2.4);
    ctx.lineTo(4.6, -1.8);
    ctx.stroke();
    drawTorchEmissive(ctx, 4.8, -2.6, nightAlpha, timeSec, 0.72);
  }
  ctx.restore();

  // Visible carried resource bundle when hauling
  if (pose.action === 'haul' || unit.carryAmount > 0) {
    drawCarryBundle(ctx, -2.6, -5.5, unit.carryType || unit.resourceType || 'wood');
  }

  ctx.restore(); // end torso

  // Impact FX particles
  if (pose.emitChip) {
    ctx.fillStyle = '#d97706';
    ctx.fillRect(8.5, -5.5, 2.3, 1.2);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(10.6, -8.1, 1.9, 1.2);
    ctx.fillRect(7.3, -8.8, 1.6, 1.1);
  }
  if (pose.emitSpark) {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.15;
    for (let i = 0; i < 4; i++) {
      const a = -0.5 - i * 0.55;
      ctx.beginPath();
      ctx.moveTo(9, -4);
      ctx.lineTo(9 + Math.cos(a) * 5.4, -4 + Math.sin(a) * 5.4);
      ctx.stroke();
    }
  }
  if (pose.emitDust) {
    ctx.fillStyle = 'rgba(226, 232, 240, 0.74)';
    ctx.beginPath();
    ctx.arc(8.6, -3.5, 2.2, 0, TWO_PI);
    ctx.arc(10.9, -5.2, 1.6, 0, TWO_PI);
    ctx.fill();
  }

  ctx.restore();
}

function drawMilitaryHumanoid(ctx, typeId, pose, teamColor, nightAlpha, timeSec) {
  const skin = '#f5cfa0';
  const isInfantry = typeId === 'infantry';
  const isMusket = typeId === 'musketeer' || typeId === 'musketman';
  const isArcher = typeId === 'archer';
  const tunic = isInfantry
    ? '#4d7c0f'
    : isArcher
      ? '#6b7048'
      : isMusket
        ? shade(teamColor, 0.88)
        : '#8c7e6a';
  const tunicLight = shade(tunic, 1.18);
  const tunicDark = shade(tunic, 0.72);

  ctx.save();
  ctx.scale(pose.facing, 1);

  if (pose.dustPuff) {
    ctx.fillStyle = 'rgba(214, 211, 209, 0.6)';
    ctx.beginPath();
    ctx.arc(-3.5, 0.5, 2.0, 0, TWO_PI);
    ctx.fill();
  }

  ctx.translate(0, pose.bobY);

  // Legs
  ctx.strokeStyle = typeId === 'infantry' ? '#365314' : '#1e293b';
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.5, -5.8);
  ctx.lineTo(-1.5 + Math.sin(pose.leftLeg) * 3.9, 0.2);
  ctx.moveTo(1.5, -5.8);
  ctx.lineTo(1.5 + Math.sin(pose.rightLeg) * 3.9, 0.2);
  ctx.stroke();

  // Torso group
  ctx.save();
  ctx.translate(0, -5.8);
  ctx.rotate(pose.torsoLean);

  // Back arm
  ctx.strokeStyle = tunicDark;
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.moveTo(-1.9, -6.0);
  ctx.lineTo(-1.9 + Math.sin(pose.leftArm) * 4.4, -1.8 + Math.cos(pose.leftArm) * 1.4);
  ctx.stroke();

  // Archer quiver / Infantry tactical pack
  if (typeId === 'archer') {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-4.8, -7.4, 2.1, 5.4);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-4.7, -8.6, 1.9, 1.2);
  } else if (typeId === 'infantry') {
    ctx.fillStyle = '#3f6212';
    ctx.fillRect(-4.6, -7.0, 2.2, 4.8);
  }

  // Torso body with directional highlight
  ctx.fillStyle = tunic;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-3.3, 0);
  ctx.lineTo(-2.7, -7.5);
  ctx.lineTo(2.7, -7.5);
  ctx.lineTo(3.3, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = tunicLight;
  ctx.fillRect(-2.2, -7.1, 2.1, 6.2);

  if (isMusket) {
    // Crisp white cross-belt
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(-2.5, -7.0);
    ctx.lineTo(2.5, -0.5);
    ctx.moveTo(2.5, -7.0);
    ctx.lineTo(-2.5, -0.5);
    ctx.stroke();
  } else if (typeId === 'infantry') {
    // Team shoulder patch
    ctx.fillStyle = teamColor;
    ctx.fillRect(-2.7, -7.2, 5.4, 1.6);
  } else {
    // Team-colour sash/mantle across earthy wool/leather tunic
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.moveTo(-2.6, -7.3);
    ctx.lineTo(-0.3, -7.3);
    ctx.lineTo(2.9, -0.3);
    ctx.lineTo(0.8, -0.3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.65;
    ctx.stroke();
  }

  // Head & class headwear
  ctx.save();
  ctx.translate(0, -9.8);
  ctx.rotate(pose.headTilt);
  drawEllipse(ctx, 0, 0, 2.55, 2.55, skin, INK, 0.8);

  if (typeId === 'spearman' || typeId === 'swordsman') {
    // Steel helmet + team plume
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(0, -0.6, 2.8, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.ellipse(-0.4, -3.8, 2.3, 1.2, -0.2, 0, TWO_PI);
    ctx.fill();
  } else if (typeId === 'archer') {
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(-0.4, -0.4, 2.95, Math.PI * 0.75, Math.PI * 2.05);
    ctx.fill();
    ctx.stroke();
  } else if (isMusket) {
    // Bicorne / shako hat with gold cockade
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(-4.4, -1.6);
    ctx.lineTo(0, -4.8);
    ctx.lineTo(4.4, -1.6);
    ctx.closePath();
    ctx.fill();
    drawEllipse(ctx, 0.8, -2.8, 0.9, 0.9, '#facc15');
  } else if (typeId === 'infantry') {
    // Tactical helmet + night-vision visor
    ctx.fillStyle = '#365314';
    ctx.beginPath();
    ctx.arc(0, -0.6, 2.9, Math.PI * 0.95, Math.PI * 2.08);
    ctx.fill();
    if (nightAlpha > 0.08) {
      ctx.fillStyle = '#4ade80';
      ctx.fillRect(0.6, -1.1, 2.1, 1.0);
    }
  } else {
    // Clubman wild hair
    ctx.fillStyle = '#451a03';
    ctx.beginPath();
    ctx.arc(0, -0.8, 2.6, Math.PI, 0);
    ctx.fill();
  }
  ctx.restore();

  // Shields for spearman & swordsman
  if (typeId === 'spearman') {
    drawEllipse(ctx, -3.7, -3.6, 2.4, 3.8, teamColor, '#e2e8f0', 0.95);
    drawEllipse(ctx, -3.7, -3.6, 0.9, 0.9, '#facc15');
  } else if (typeId === 'swordsman') {
    // Heater shield with metallic rim & chevron
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-6.0, -6.5);
    ctx.lineTo(-1.4, -6.5);
    ctx.lineTo(-1.6, -2.5);
    ctx.lineTo(-3.7, -0.2);
    ctx.lineTo(-5.8, -2.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Front arm + weapon
  ctx.save();
  ctx.translate(2.1, -5.9);
  const armAngle = pose.action === 'attack' ? pose.weaponAngle : pose.rightArm;
  ctx.rotate(armAngle * 0.65);

  ctx.strokeStyle = tunic;
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(3.2, 2.5);
  ctx.stroke();

  if (typeId === 'clubman') {
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(2.6, 2.2);
    ctx.lineTo(8.8, -3.0);
    ctx.stroke();
    drawEllipse(ctx, 9.0, -3.2, 2.2, 1.6, '#92400e', '#451a03', 0.5);
  } else if (typeId === 'spearman') {
    const thrust = pose.weaponThrust * 5.4;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(-2 + thrust, 2.5);
    ctx.lineTo(11.8 + thrust, -0.5);
    ctx.stroke();
    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.moveTo(11.8 + thrust, -1.7);
    ctx.lineTo(15.6 + thrust, -0.6);
    ctx.lineTo(11.8 + thrust, 0.7);
    ctx.closePath();
    ctx.fill();
  } else if (typeId === 'swordsman') {
    // Gleaming broadsword with crossguard
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(2.4, 0.8);
    ctx.lineTo(4.2, 3.4);
    ctx.stroke();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(3.2, 2.0);
    ctx.lineTo(11.4, -3.6);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(4.2, 1.3);
    ctx.lineTo(11.0, -3.4);
    ctx.stroke();
  } else if (typeId === 'archer') {
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(4.6, 0.5, 5.4, -1.18, 1.18);
    ctx.stroke();
    const pullX = 6.3 - pose.drawPull * 4.0;
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(6.7, -4.4);
    ctx.lineTo(pullX, 0.5);
    ctx.lineTo(6.7, 5.4);
    ctx.stroke();
    if (pose.drawPull > 0.05) {
      ctx.strokeStyle = '#d6a36c';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(pullX, 0.5);
      ctx.lineTo(11.6, 0.5);
      ctx.stroke();
    }
  } else if (isMusket || typeId === 'infantry') {
    const rec = pose.recoilOffset;
    ctx.strokeStyle = isMusket ? '#78350f' : '#1e293b';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(-0.6 - rec, 2.3);
    ctx.lineTo(5.6 - rec, 1.4);
    ctx.stroke();
    ctx.strokeStyle = isMusket ? '#64748b' : '#334155';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(4.6 - rec, 1.5);
    ctx.lineTo((isMusket ? 12.8 : 11.2) - rec, 0.8);
    ctx.stroke();
    if (pose.emitMuzzle || pose.emitSmoke || (typeId === 'infantry' && pose.hitFlash)) {
      drawMuzzleBlast(
        ctx,
        (isMusket ? 13.2 : 11.6) - rec,
        0.8,
        0,
        pose.emitMuzzle || pose.hitFlash,
        pose.emitSmoke || isMusket,
        0.72,
        timeSec
      );
    }
  }
  ctx.restore();

  ctx.restore(); // end torso
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Mounted, Heavy Ground, Drone & Mech Models                                 */
/* -------------------------------------------------------------------------- */

function drawCavalryModel(ctx, pose, teamColor, nightAlpha, timeSec) {
  ctx.save();
  ctx.scale(pose.facing, 1);

  drawHorse(ctx, 0, 0, pose.horseStride, pose.horseBobY, '#7c2d12', teamColor);

  ctx.save();
  ctx.translate(-0.5, -10.8 + pose.bobY);
  // Rider torso: mail/steel breastplate + team heraldic surcoat skirt
  ctx.fillStyle = '#64748b';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.85;
  ctx.fillRect(-2.6, -6.8, 5.2, 6.4);
  ctx.strokeRect(-2.6, -6.8, 5.2, 6.4);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(-2.0, -6.4, 4.0, 3.5);
  ctx.fillStyle = teamColor;
  ctx.fillRect(-2.5, -2.9, 5.0, 2.4);
  // Plumed helm
  drawEllipse(ctx, 0, -8.8, 2.4, 2.4, '#f5cfa0', INK, 0.75);
  ctx.fillStyle = '#94a3b8';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.arc(0, -9.2, 2.6, Math.PI, 0);
  ctx.fill();
  ctx.stroke();
  drawEllipse(ctx, -0.8, -12.0, 2.1, 1.1, teamColor, INK, 0.65);

  // Couched lance + team pennant
  ctx.save();
  ctx.translate(1.6, -4.6);
  ctx.rotate(pose.weaponAngle * 0.55);
  const thrust = pose.weaponThrust * 4.8;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.moveTo(-2 + thrust, 1);
  ctx.lineTo(13.8 + thrust, -2.6);
  ctx.stroke();
  ctx.fillStyle = teamColor;
  ctx.beginPath();
  ctx.moveTo(9.2 + thrust, -1.7);
  ctx.lineTo(12.6 + thrust, -2.3);
  ctx.lineTo(10.2 + thrust, 0.8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  if (nightAlpha > 0.12) {
    drawTorchEmissive(ctx, 4.5, -5.5, nightAlpha, timeSec, 0.65);
  }
  ctx.restore();
  ctx.restore();
}

function drawWarChariotModel(ctx, pose, teamColor, nightAlpha, timeSec) {
  ctx.save();
  ctx.scale(pose.facing, 1);

  // Twin animated horses side-by-side in 2.5D depth
  drawHorse(ctx, 10.5, -2.2, pose.horseStride + 0.55, pose.horseBobY * 0.9, '#78350f', teamColor, 0.92);
  drawHorse(ctx, 9.2, 1.6, pose.horseStride, pose.horseBobY, '#a16207', teamColor, 0.96);

  ctx.save();
  ctx.translate(-4.0, pose.bobY * 0.45);

  // Harness shaft
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(3, -5.8);
  ctx.lineTo(13.5, -7.2);
  ctx.stroke();

  // Far wheel
  drawSpokedWheel(ctx, -2.6, -5.6, 4.6, pose.wheelAngle, '#713f12', '#d97706');

  // Bronze & gold chariot cab
  ctx.fillStyle = '#b45309';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(-6.2, -4.2);
  ctx.lineTo(4.5, -4.2);
  ctx.lineTo(5.6, -11.2);
  ctx.lineTo(-5.8, -10.0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Gold & team trim bands
  ctx.fillStyle = '#facc15';
  ctx.fillRect(-5.6, -10.4, 10.8, 1.4);
  ctx.fillStyle = teamColor;
  ctx.fillRect(-5.4, -8.5, 10.2, 2.2);

  // Driver + warrior archer/javelin thrower
  ctx.fillStyle = shade(teamColor, 0.85);
  ctx.fillRect(-0.5, -15.4, 3.5, 5.0);
  drawEllipse(ctx, 1.2, -17.2, 1.95, 1.95, '#f5cfa0');

  ctx.fillStyle = teamColor;
  ctx.fillRect(-4.8, -16.0, 3.7, 5.6);
  drawEllipse(ctx, -2.9, -17.8, 2.05, 2.05, '#f5cfa0');

  ctx.save();
  ctx.translate(-1.8, -14.5);
  ctx.rotate(pose.weaponAngle * 0.5);
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  ctx.moveTo(-2, 0.5);
  ctx.lineTo(9.5 + pose.weaponThrust * 3.8, -2.3);
  ctx.stroke();
  ctx.restore();

  // Foreground spinning spoked wheel
  drawSpokedWheel(ctx, -0.5, -4.2, 5.2, pose.wheelAngle, '#78350f', '#facc15');

  if (nightAlpha > 0.12) {
    drawTorchEmissive(ctx, 4.8, -11.6, nightAlpha, timeSec, 0.72);
  }
  ctx.restore();
  ctx.restore();
}

function drawArtilleryModel(ctx, typeId, pose, teamColor, nightAlpha, timeSec) {
  const isHeavy = typeId === 'artillery';
  const rec = pose.recoilOffset;

  ctx.save();
  ctx.scale(pose.facing, 1);
  ctx.translate(0, pose.bobY);

  // Carriage trail beam & spade
  ctx.strokeStyle = isHeavy ? '#475569' : '#78350f';
  ctx.lineWidth = isHeavy ? 3.3 : 2.7;
  ctx.beginPath();
  ctx.moveTo(-11.5, -1.0);
  ctx.lineTo(2.2, -6.8);
  ctx.stroke();

  // Far wheel
  drawSpokedWheel(ctx, -1.6, -6.6, isHeavy ? 5.8 : 4.9, pose.wheelAngle, '#334155', '#94a3b8');

  // Gun shield
  if (isHeavy) {
    ctx.fillStyle = shade(teamColor, 0.78);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.85;
    ctx.fillRect(1.5, -14.0, 3.4, 8.6);
    ctx.strokeRect(1.5, -14.0, 3.4, 8.6);
  }

  // Recoiling barrel
  ctx.save();
  ctx.translate(-rec, 0);
  ctx.fillStyle = isHeavy ? '#334155' : '#57534e';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-4.8, -10.8);
  ctx.lineTo(isHeavy ? 15.2 : 11.6, isHeavy ? -12.8 : -11.6);
  ctx.lineTo(isHeavy ? 15.2 : 11.6, isHeavy ? -9.2 : -8.5);
  ctx.lineTo(-4.8, -7.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Metallic barrel highlight & team band
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-3.5, -9.8);
  ctx.lineTo(isHeavy ? 14.0 : 10.6, isHeavy ? -11.8 : -10.8);
  ctx.stroke();

  ctx.fillStyle = teamColor;
  ctx.fillRect(0.6, -10.9, 2.6, 2.9);

  if (pose.emitMuzzle || pose.emitSmoke) {
    drawMuzzleBlast(
      ctx,
      isHeavy ? 15.8 : 12.2,
      isHeavy ? -11.0 : -10.0,
      -0.1,
      pose.emitMuzzle,
      pose.emitSmoke,
      isHeavy ? 1.2 : 0.95,
      timeSec
    );
  }
  ctx.restore();

  // Near wheel
  drawSpokedWheel(ctx, 0.5, -5.0, isHeavy ? 6.2 : 5.3, pose.wheelAngle, '#1e293b', '#cbd5e1');

  if (nightAlpha > 0.12) {
    drawTorchEmissive(ctx, -4.5, -11.5, nightAlpha, timeSec, 0.6);
  }
  ctx.restore();
}

function drawArmoredVehicleModel(ctx, typeId, pose, teamColor, nightAlpha, timeSec) {
  const isTank = typeId === 'battle_tank';
  const hullTop = isTank ? '#7a8370' : '#858d99';
  const hullLeft = isTank ? '#606858' : '#68717d';
  const hullRight = isTank ? '#484f42' : '#4f5661';

  ctx.save();
  ctx.translate(0, pose.bobY);

  ctx.save();
  ctx.scale(pose.facing, 1);

  // Headlight cones at night
  if (nightAlpha > 0.08) {
    drawHeadlightCone(ctx, isTank ? 12.5 : 10.5, -6.5, 0.22, nightAlpha, isTank ? 22 : 18);
  }

  if (isTank) {
    // Track casing + animated tread links + 5 bogie wheels
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(-13.5, -6.8, 27, 6.5, 3.0);
    } else {
      ctx.rect(-13.5, -6.8, 27, 6.5);
    }
    ctx.fill();
    ctx.stroke();

    const offset = pose.treadPhase * 4.2;
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.05;
    for (let x = -11.5 + offset; x <= 11.5; x += 4.2) {
      ctx.beginPath();
      ctx.moveTo(x, -6.6);
      ctx.lineTo(x, -0.4);
      ctx.stroke();
    }
    for (let i = -9.6; i <= 9.6; i += 4.8) {
      drawEllipse(ctx, i, -3.5, 1.85, 1.85, '#475569', INK, 0.75);
      drawEllipse(ctx, i, -3.5, 0.65, 0.65, '#94a3b8');
    }
  } else {
    // Armored car wheels
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-10.8, -5.4, 21.6, 3.4);
    drawSpokedWheel(ctx, -7.2, -3.2, 3.5, pose.wheelAngle, INK, '#64748b');
    drawSpokedWheel(ctx, 7.2, -3.2, 3.5, pose.wheelAngle, INK, '#64748b');
  }

  // Angled isometric armored hull + team livery stripe
  drawIsoBox(ctx, 0, -4.6, isTank ? 12.5 : 10.2, isTank ? 8.8 : 7.0, isTank ? 5.5 : 5.0, hullTop, hullLeft, hullRight);
  ctx.fillStyle = teamColor;
  ctx.fillRect(isTank ? -10.0 : -8.0, -7.8, isTank ? 18.0 : 14.0, 1.8);
  ctx.restore();

  // Independently rotating turret + recoiling cannon
  const tCos = Math.cos(pose.turretAngle);
  const tSin = Math.sin(pose.turretAngle) * 0.5;
  const barrelLen = isTank ? 16.0 : 11.2;
  const rec = pose.recoilOffset;
  const turretY = isTank ? -11.8 : -11.0;

  drawEllipse(ctx, 0, turretY, isTank ? 7.2 : 5.4, isTank ? 4.4 : 3.5, hullLeft, INK, 0.9);
  drawEllipse(ctx, -0.4, turretY - 1.5, isTank ? 5.9 : 4.3, isTank ? 3.3 : 2.5, hullTop, INK_SOFT, 0.6);
  // Team livery collar & turret hatch accent
  drawEllipse(ctx, -0.8, turretY - 1.7, isTank ? 2.6 : 2.0, isTank ? 1.4 : 1.1, teamColor, INK, 0.65);

  const sx = tCos * (3.2 - rec * 0.6);
  const sy = turretY - 1.0 + tSin * (3.2 - rec * 0.6);
  const ex = tCos * (barrelLen - rec);
  const ey = turretY - 1.0 + tSin * (barrelLen - rec);

  ctx.strokeStyle = INK;
  ctx.lineWidth = isTank ? 3.1 : 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = isTank ? 1.5 : 1.0;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  if (pose.emitMuzzle || pose.emitSmoke) {
    drawMuzzleBlast(ctx, ex, ey, Math.atan2(ey - sy, ex - sx), pose.emitMuzzle, pose.emitSmoke, isTank ? 1.12 : 0.82, timeSec);
  }

  ctx.restore();
}

function drawDroneModel(ctx, pose, teamColor, nightAlpha, timeSec) {
  const cy = -16 + pose.hoverY;
  const glow = 0.45 + pose.thrusterGlow * 0.55;
  const rotorSpin = timeSec * 18;

  ctx.save();
  ctx.scale(pose.facing, 1);

  // Quad/hex rotor arms
  const rotors = [
    [-8.5, cy - 2.6],
    [8.5, cy - 2.6],
    [-7.5, cy + 3.0],
    [7.5, cy + 3.0],
  ];
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.5;
  for (const [rx, ry] of rotors) {
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(rx, ry);
    ctx.stroke();
  }

  // Spinning translucent rotor discs
  for (let i = 0; i < rotors.length; i++) {
    const [rx, ry] = rotors[i];
    drawEllipse(ctx, rx, ry, 3.8, 1.65, `rgba(34, 211, 238, ${(0.2 + glow * 0.16).toFixed(2)})`, 'rgba(125,211,252,0.75)', 0.75);
    const blade = Math.cos(rotorSpin + i * 1.4) * 3.4;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(rx - blade, ry);
    ctx.lineTo(rx + blade, ry);
    ctx.stroke();
  }

  // Sleek central fuselage
  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-7.2, cy);
  ctx.lineTo(0, cy - 3.6);
  ctx.lineTo(8.2, cy);
  ctx.lineTo(0, cy + 3.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  drawEllipse(ctx, 0, cy - 0.7, 3.4, 1.5, teamColor);

  // Underslung camera gimbal + cyan/red sensor glow
  drawEllipse(ctx, 3.6, cy + 2.4, 2.0, 1.5, '#1e293b');
  const sensorCol = pose.action === 'attack' ? '#ef4444' : '#22d3ee';
  drawEllipse(ctx, 4.4, cy + 2.5, 1.1, 0.9, sensorCol);
  if (nightAlpha > 0.08 || pose.action === 'attack') {
    drawGlow(ctx, 4.4, cy + 2.5, 5.5, pose.action === 'attack' ? 'rgba(239,68,68,0.55)' : 'rgba(34,211,238,0.55)');
  }

  if (pose.beamActive) {
    const len = 18 + pose.beamIntensity * 9;
    ctx.strokeStyle = `rgba(34, 211, 238, ${(0.48 + pose.beamIntensity * 0.45).toFixed(2)})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(5.2, cy + 2.5);
    ctx.lineTo(5.2 + len, cy + 5.2);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  ctx.restore();
}

function drawSingularityMechModel(ctx, pose, teamColor, nightAlpha, timeSec) {
  const pulse = 0.55 + 0.45 * Math.sin(timeSec * 6.5);
  const glowAlpha = clamp(0.45 + pose.thrusterGlow * 0.5 + nightAlpha * 0.25, 0.3, 1);

  ctx.save();
  ctx.scale(pose.facing, 1);
  ctx.translate(0, pose.bobY);

  // Pulsing violet/cyan energy aura
  drawGlow(ctx, 0, -14, 15 + pulse * 3, `rgba(168, 85, 247, ${(0.28 * glowAlpha).toFixed(3)})`);

  // Articulated bipedal strider legs with knee joints
  const lFoot = Math.sin(pose.leftLeg) * 5.0;
  const rFoot = Math.sin(pose.rightLeg) * 5.0;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3.1;
  ctx.beginPath();
  ctx.moveTo(-3.2, -9.5);
  ctx.lineTo(-5.0 + lFoot * 0.45, -4.8);
  ctx.lineTo(-3.0 + lFoot, 0.2);
  ctx.moveTo(3.2, -9.5);
  ctx.lineTo(5.0 + rFoot * 0.45, -4.8);
  ctx.lineTo(3.0 + rFoot, 0.2);
  ctx.stroke();

  // Glowing knee actuators
  drawEllipse(ctx, -5.0 + lFoot * 0.45, -4.8, 1.3, 1.3, '#22d3ee');
  drawEllipse(ctx, 5.0 + rFoot * 0.45, -4.8, 1.3, 1.3, '#22d3ee');

  // Armored angular torso
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-6.5, -9.8);
  ctx.lineTo(-7.8, -20.5);
  ctx.lineTo(7.4, -20.5);
  ctx.lineTo(6.0, -9.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Twin shoulder rail/energy pods with team armor plates
  ctx.fillStyle = teamColor;
  ctx.fillRect(-9.2, -22.2, 4.8, 3.8);
  ctx.fillRect(4.2, -22.2, 4.8, 3.8);
  ctx.fillStyle = '#475569';
  ctx.fillRect(6.5, -21.2, 6.2, 1.9);
  ctx.fillRect(5.2, -16.4, 7.6, 2.5);

  // Glowing plasma core & head visor
  drawGlow(ctx, 0.4, -14.8, 6.5, `rgba(34, 211, 238, ${glowAlpha.toFixed(2)})`);
  drawEllipse(ctx, 0.4, -14.8, 2.8, 2.8, '#22d3ee');
  drawEllipse(ctx, 0.4, -14.8, 1.3, 1.3, '#ffffff');
  ctx.fillStyle = '#a855f7';
  ctx.fillRect(-2.6, -23.0, 5.8, 2.3);

  // Twin rail/energy beam discharge
  if (pose.beamActive) {
    const len = 24 + pose.beamIntensity * 10;
    ctx.strokeStyle = `rgba(34, 211, 238, ${(0.55 + 0.4 * pulse).toFixed(2)})`;
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.moveTo(12.6, -15.2);
    ctx.lineTo(12.6 + len, -13.4);
    ctx.moveTo(12.5, -20.2);
    ctx.lineTo(12.5 + len * 0.92, -18.5);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Naval & Air Models                                                         */
/* -------------------------------------------------------------------------- */

function drawSubmarineModel(ctx, pose, teamColor, nightAlpha, timeSec, isStealthedSub) {
  ctx.save();
  ctx.translate(0, pose.bobY + (isStealthedSub ? 1.4 : 0));
  ctx.scale(pose.facing, 1);
  ctx.rotate(pose.rollAngle * 0.5);

  if (pose.isMoving) {
    drawWaterWake(ctx, -8, 1.0, 15, pose.wakePhase);
  }

  // Sleek dark-steel submarine hull
  drawEllipse(ctx, 0, -1.2, 14.5, 3.6, '#1e293b', INK, 1.0);
  drawEllipse(ctx, 0.8, -2.0, 11.2, 1.8, '#334155');

  // Team identification stripe along flank
  ctx.fillStyle = teamColor;
  ctx.fillRect(-7.5, -1.7, 14.0, 1.1);

  // Conning tower (sail)
  ctx.fillStyle = '#334155';
  ctx.fillRect(-3.2, -7.2, 6.2, 4.2);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.85;
  ctx.strokeRect(-3.2, -7.2, 6.2, 4.2);
  ctx.fillStyle = teamColor;
  ctx.fillRect(-2.4, -6.5, 4.6, 1.0);

  // Periscope mast
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(0.8, -7.2);
  ctx.lineTo(0.8, -10.2);
  ctx.lineTo(2.4, -10.2);
  ctx.stroke();

  // Aft rudder & propeller
  ctx.fillStyle = '#475569';
  ctx.fillRect(-15.0, -3.6, 2.2, 4.4);

  // Night running light on sail
  if (nightAlpha > 0.15 && !isStealthedSub) {
    drawEllipse(ctx, 2.6, -5.6, 1.8, 1.8, `rgba(253,224,71,${(0.45 * nightAlpha).toFixed(3)})`);
  }

  ctx.restore();
}

function drawNavalModel(ctx, typeId, pose, teamColor, nightAlpha, timeSec) {
  ctx.save();
  ctx.translate(0, pose.bobY);

  if (typeId === 'galley') {
    ctx.save();
    ctx.scale(pose.facing, 1);
    ctx.rotate(pose.rollAngle);
    drawWaterWake(ctx, -6, 1.4, 17, pose.wakePhase);

    const oarSweep = Math.sin(pose.oarAngle) * 4.0;
    const oarDip = Math.cos(pose.oarAngle) * 1.5;

    // Far oars
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.05;
    for (let i = -3; i <= 2; i++) {
      const ox = i * 3.4;
      ctx.beginPath();
      ctx.moveTo(ox, -3.5);
      ctx.lineTo(ox - 2.3 + oarSweep, -8.0 - oarDip * 0.4);
      ctx.stroke();
    }

    // Tiered wooden hull
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-14.5, -4.8);
    ctx.quadraticCurveTo(0, -1.0, 14.5, -4.8);
    ctx.lineTo(12.2, 1.8);
    ctx.quadraticCurveTo(0, 4.6, -12.2, 1.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Team shield row
    ctx.fillStyle = teamColor;
    ctx.fillRect(-10, -3.6, 20, 1.9);

    // Bronze ram prow
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(13.2, -4.0);
    ctx.lineTo(19.2, -1.8);
    ctx.lineTo(12.4, 1.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Mast & square sail
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.55;
    ctx.beginPath();
    ctx.moveTo(0, -3.8);
    ctx.lineTo(0, -16.8);
    ctx.stroke();
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(-4.8, -15.2);
    ctx.quadraticCurveTo(2.8, -12.0, -4.8, -7.8);
    ctx.lineTo(4.8, -8.0);
    ctx.quadraticCurveTo(8.0, -12.0, 4.8, -15.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Near oars
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.2;
    for (let i = -3; i <= 2; i++) {
      const ox = i * 3.4;
      ctx.beginPath();
      ctx.moveTo(ox, -0.4);
      ctx.lineTo(ox - 2.6 + oarSweep, 5.4 + oarDip);
      ctx.stroke();
    }

    if (nightAlpha > 0.1) drawTorchEmissive(ctx, -11.5, -6.0, nightAlpha, timeSec, 0.7);
    ctx.restore();
  } else if (typeId === 'frigate') {
    ctx.save();
    ctx.scale(pose.facing, 1);
    ctx.rotate(pose.rollAngle);
    drawWaterWake(ctx, -8, 1.6, 19, pose.wakePhase);

    // Tall multi-masted hull
    ctx.fillStyle = '#78350f';
    ctx.strokeStyle = '#3f2305';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-15.5, -7.5);
    ctx.lineTo(14.8, -6.4);
    ctx.lineTo(18.2, -8.2);
    ctx.lineTo(12.8, 2.0);
    ctx.quadraticCurveTo(0, 5.0, -13.5, 1.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = teamColor;
    ctx.fillRect(-12.5, -6.0, 25.5, 2.1);

    // Gunports
    ctx.fillStyle = '#1e293b';
    for (let gx = -9; gx <= 9; gx += 4.2) {
      ctx.fillRect(gx, -2.5, 1.9, 1.6);
    }

    // Billowing sails on twin tall masts
    const billow = 3.4 + pose.sailBillow * 4.4;
    for (const m of [{ x: -5.2, h: 21.5, w: 6.4 }, { x: 4.8, h: 25.0, w: 7.2 }]) {
      ctx.strokeStyle = '#713f12';
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      ctx.moveTo(m.x, -6.4);
      ctx.lineTo(m.x, -6.4 - m.h);
      ctx.stroke();

      ctx.fillStyle = '#fffbeb';
      ctx.strokeStyle = '#d6d3d1';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(m.x - m.w * 0.5, -9.6);
      ctx.quadraticCurveTo(m.x + billow, -9.6 - m.h * 0.34, m.x - m.w * 0.35, -9.6 - m.h * 0.68);
      ctx.lineTo(m.x + m.w * 0.46, -9.6 - m.h * 0.68);
      ctx.quadraticCurveTo(m.x + m.w * 0.46 + billow * 0.9, -9.6 - m.h * 0.34, m.x + m.w * 0.4, -9.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = teamColor;
      ctx.beginPath();
      ctx.moveTo(m.x, -6.4 - m.h);
      ctx.lineTo(m.x + 5.8, -5.0 - m.h);
      ctx.lineTo(m.x, -3.7 - m.h);
      ctx.closePath();
      ctx.fill();
    }

    if (pose.emitMuzzle || pose.emitSmoke) {
      drawMuzzleBlast(ctx, -4, -1.5, Math.PI * 0.42, pose.emitMuzzle, pose.emitSmoke, 1.0, timeSec);
      drawMuzzleBlast(ctx, 4.8, -1.5, Math.PI * 0.42, pose.emitMuzzle, pose.emitSmoke, 1.0, timeSec + 0.2);
    }
    if (nightAlpha > 0.1) drawTorchEmissive(ctx, -14.5, -8.5, nightAlpha, timeSec, 0.75);
    ctx.restore();
  } else {
    // Battleship: steel dreadnought hull, radar superstructure, rotating triple-gun turrets
    ctx.save();
    ctx.rotate(pose.rollAngle);

    ctx.save();
    ctx.scale(pose.facing, 1);
    drawWaterWake(ctx, -12.5, 1.9, 23, pose.wakePhase);

    ctx.fillStyle = '#475569';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(-21, -5.4);
    ctx.lineTo(18.5, -5.4);
    ctx.lineTo(24, -2.5);
    ctx.lineTo(17.5, 3.0);
    ctx.lineTo(-19, 3.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.fillRect(-18, -6.5, 34.5, 2.5);
    ctx.fillStyle = teamColor;
    ctx.fillRect(-17, -2.2, 33.5, 1.9);

    // Superstructure bridge & rotating radar tower
    drawIsoBox(ctx, -1, -6.2, 5.8, 4.4, 8.2, '#cbd5e1', '#94a3b8', '#64748b');
    if (nightAlpha > 0.1) {
      ctx.fillStyle = `rgba(253, 224, 71, ${(0.85 * nightAlpha).toFixed(2)})`;
      ctx.fillRect(-3.2, -12.2, 4.4, 1.5);
    }
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-1, -14.4);
    ctx.lineTo(-1, -22.2);
    const rW = Math.cos(timeSec * 3.2) * 3.8;
    ctx.moveTo(-1 - rW, -20.0);
    ctx.lineTo(-1 + rW, -20.0);
    ctx.stroke();
    ctx.restore();

    // Fore & aft rotating triple-gun turrets
    const turrets = [
      { x: 11.0 * pose.facing, y: -7.0, angle: pose.turretAngle },
      { x: -11.5 * pose.facing, y: -7.0, angle: pose.turretAngle2 },
    ];
    const rec = pose.recoilOffset;
    for (let i = 0; i < turrets.length; i++) {
      const tur = turrets[i];
      const tCos = Math.cos(tur.angle);
      const tSin = Math.sin(tur.angle) * 0.5;
      drawEllipse(ctx, tur.x, tur.y, 4.8, 2.9, '#334155', INK, 0.9);
      drawEllipse(ctx, tur.x, tur.y - 1.1, 3.8, 2.1, '#94a3b8');

      const perpX = -tSin * 1.15;
      const perpY = tCos * 0.58;
      const len = 13.0 - rec;
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.55;
      ctx.lineCap = 'round';
      for (const side of [-1.2, 0, 1.2]) {
        ctx.beginPath();
        ctx.moveTo(tur.x + perpX * side + tCos * 2.0, tur.y - 0.8 + perpY * side + tSin * 2.0);
        ctx.lineTo(tur.x + perpX * side + tCos * len, tur.y - 0.8 + perpY * side + tSin * len);
        ctx.stroke();
      }
      if (pose.emitMuzzle || pose.emitSmoke) {
        drawMuzzleBlast(
          ctx,
          tur.x + tCos * (len + 1.5),
          tur.y - 0.8 + tSin * (len + 1.5),
          Math.atan2(tSin, tCos),
          pose.emitMuzzle,
          pose.emitSmoke,
          1.15,
          timeSec + i * 0.2
        );
      }
    }
    ctx.restore();
  }

  ctx.restore();
}

function drawAirModel(ctx, typeId, pose, teamColor, nightAlpha, timeSec) {
  const isBomber = typeId === 'stealth_bomber';
  const altY = (isBomber ? -22 : -20) + pose.hoverY;
  const glow = clamp(pose.afterburnerGlow, 0.25, 1);
  const strobe = Math.sin(timeSec * 8) > 0.35;

  ctx.save();
  ctx.scale(pose.facing, 1);
  ctx.translate(0, altY);
  ctx.rotate(pose.bankAngle);

  if (!isBomber) {
    // Fighter jet: swept delta wings, twin tail fins, canopy, animated afterburner
    ctx.fillStyle = `rgba(56, 189, 248, ${(0.45 + glow * 0.5).toFixed(2)})`;
    ctx.beginPath();
    ctx.moveTo(-11.5, -1.8);
    ctx.lineTo(-19 - glow * 7.0, 0);
    ctx.lineTo(-11.5, 1.8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = `rgba(251, 146, 60, ${(0.65 + glow * 0.35).toFixed(2)})`;
    ctx.beginPath();
    ctx.moveTo(-11.5, -1.0);
    ctx.lineTo(-15.0 - glow * 3.8, 0);
    ctx.lineTo(-11.5, 1.0);
    ctx.closePath();
    ctx.fill();

    // Swept delta wings
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(8.0, 0);
    ctx.lineTo(-7.5, -12.0);
    ctx.lineTo(-11.0, -10.2);
    ctx.lineTo(-6.5, 0);
    ctx.lineTo(-11.0, 10.2);
    ctx.lineTo(-7.5, 12.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Twin canted tail fins
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.moveTo(-7.5, -2.2);
    ctx.lineTo(-12.2, -5.6);
    ctx.lineTo(-11.5, -1.8);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-7.5, 2.2);
    ctx.lineTo(-12.2, 5.6);
    ctx.lineTo(-11.5, 1.8);
    ctx.closePath();
    ctx.fill();

    // Team wingtip trim
    ctx.fillStyle = teamColor;
    ctx.fillRect(-9.6, -10.5, 3.2, 2.2);
    ctx.fillRect(-9.6, 8.3, 3.2, 2.2);

    // Fuselage + canopy
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(14.5, 0);
    ctx.lineTo(3.2, -2.9);
    ctx.lineTo(-12.0, -2.1);
    ctx.lineTo(-12.0, 2.1);
    ctx.lineTo(3.2, 2.9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    drawEllipse(ctx, 4.6, 0, 3.8, 1.45, '#38bdf8', '#0284c7', 0.65);

    if (strobe && nightAlpha > 0.1) {
      drawEllipse(ctx, -9.2, -10.8, 1.2, 1.2, '#ef4444');
      drawEllipse(ctx, -9.2, 10.8, 1.2, 1.2, '#22c55e');
    }
    if (pose.emitMuzzle || pose.emitSmoke) {
      drawMuzzleBlast(ctx, 14.0, 0, 0, pose.emitMuzzle, pose.emitSmoke, 0.9, timeSec);
    }
  } else {
    // Stealth bomber: angular flying-wing silhouette + twin vents + nav strobes
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(11.5, 0);
    ctx.lineTo(-3.0, -16.0);
    ctx.lineTo(-11.0, -14.0);
    ctx.lineTo(-5.8, -5.8);
    ctx.lineTo(-11.0, 0);
    ctx.lineTo(-5.8, 5.8);
    ctx.lineTo(-11.0, 14.0);
    ctx.lineTo(-3.0, 16.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Faceted stealth specular ridges & team trim
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(10.5, 0);
    ctx.lineTo(-4.2, -13.0);
    ctx.moveTo(10.5, 0);
    ctx.lineTo(-4.2, 13.0);
    ctx.stroke();

    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-2.2, -9.8);
    ctx.lineTo(-6.8, -11.5);
    ctx.moveTo(-2.2, 9.8);
    ctx.lineTo(-6.8, 11.5);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(2.6, -2.1, 3.3, 4.2);

    // Twin recessed glowing vents
    drawEllipse(ctx, -6.8, -3.4, 2.3 + glow * 1.2, 1.2, `rgba(167, 139, 250, ${(0.48 + glow * 0.48).toFixed(2)})`);
    drawEllipse(ctx, -6.8, 3.4, 2.3 + glow * 1.2, 1.2, `rgba(167, 139, 250, ${(0.48 + glow * 0.48).toFixed(2)})`);

    // Subtle navigation strobes
    if (strobe) {
      drawEllipse(ctx, -8.5, -14.2, 1.15, 1.15, '#ef4444');
      drawEllipse(ctx, -8.5, 14.2, 1.15, 1.15, '#22c55e');
    }
    if (pose.emitMuzzle) {
      drawEllipse(ctx, 0, 0, 4.6, 3.2, 'rgba(251, 146, 60, 0.78)');
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Public Entry Point                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Render a high-detail 2.5D procedural unit or citizen model.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} unit - Unit or citizen state (`typeId`, `action`, `dir`, `animTick`, `selected`, `carryType`, etc.)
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

/* -------------------------------------------------------------------------- */
/* Non-Combatant Civilization Revenue Agents (Wave 26B)                       */
/* -------------------------------------------------------------------------- */

function drawMiniSpokedWheel(ctx, cx, cy, r, angle, rimCol = '#5c2d0c', spokeCol = '#b45309') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(0.86, 1);
  ctx.strokeStyle = rimCol;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.5, r), 0, TWO_PI);
  ctx.stroke();

  ctx.strokeStyle = spokeCol;
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 6; i++) {
    const a = angle + (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.stroke();
  }
  drawEllipse(ctx, 0, 0, 1.1, 1.1, '#475569', INK, 0.65);
  ctx.restore();
}

function drawOx(ctx, ox, oy, stride, bob, coatCol, darkCol) {
  ctx.save();
  ctx.translate(ox, oy + bob);

  // Animated legs
  ctx.strokeStyle = darkCol;
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-2.6, -2.5);
  ctx.lineTo(-3.0 - stride * 1.9, 1.8);
  ctx.moveTo(2.4, -2.5);
  ctx.lineTo(2.8 + stride * 1.9, 1.8);
  ctx.stroke();

  // Swishing tail
  ctx.strokeStyle = darkCol;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-4.8, -4.4);
  ctx.quadraticCurveTo(-6.6, -3.2 + stride * 1.1, -6.0, -1.2);
  ctx.stroke();

  // Muscular ox body + hump
  drawEllipse(ctx, 0, -4.5, 5.0, 2.7, coatCol, darkCol, 0.7);
  drawEllipse(ctx, 2.4, -6.2, 2.0, 1.4, coatCol, darkCol, 0.55);

  // Head
  drawEllipse(ctx, 5.4, -5.6, 2.1, 1.6, coatCol, darkCol, 0.65);

  // Curved pale horns
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(5.6, -6.8);
  ctx.quadraticCurveTo(6.6, -9.2, 4.8, -9.6);
  ctx.moveTo(6.3, -6.5);
  ctx.quadraticCurveTo(8.0, -8.8, 6.9, -9.4);
  ctx.stroke();

  ctx.restore();
}

/**
 * Bullock Cart: wooden spoked cart with canopy & cargo sacks pulled by two horned oxen.
 */
function drawBullockCartModel(ctx, pose, teamColor, nightAlpha, timeSec) {
  const facing = pose.facing || 1;
  const isMoving = Math.abs(pose.leftLeg || 0) > 0.04 || Math.abs(pose.bobY || 0) > 0.08;
  const walkPhase = isMoving ? timeSec * 7.2 : timeSec * 1.5;
  const strideA = isMoving ? Math.sin(walkPhase) : Math.sin(walkPhase) * 0.08;
  const strideB = isMoving ? Math.sin(walkPhase + Math.PI * 0.85) : Math.cos(walkPhase) * 0.08;
  const bobA = Math.abs(strideA) * -0.75;
  const bobB = Math.abs(strideB) * -0.75;
  const cartBob = isMoving ? Math.sin(walkPhase * 2) * 0.45 : 0;
  const wheelAngle = isMoving ? timeSec * 5.6 : 0;

  ctx.save();
  ctx.scale(facing, 1);

  // Far horned ox
  drawOx(ctx, 8.2, -3.2, strideB, bobB, '#d6c7b2', '#78614a');

  // Timber yoke & shafts connecting oxen to cart
  ctx.strokeStyle = '#6b3e1f';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-2.5, -5.0 + cartBob);
  ctx.lineTo(10.5, -6.6 + bobA * 0.5);
  ctx.moveTo(7.4, -8.5 + bobB * 0.5);
  ctx.lineTo(9.8, -4.6 + bobA * 0.5);
  ctx.stroke();

  // Cart body
  ctx.save();
  ctx.translate(-5.5, cartBob);

  // Far spoked wheel
  drawMiniSpokedWheel(ctx, -1.2, -4.2, 4.3, wheelAngle, '#451a03', '#92400e');

  // Wooden flatbed & slatted sides
  ctx.fillStyle = '#78350f';
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-8.8, -5.2);
  ctx.lineTo(6.2, -5.2);
  ctx.lineTo(6.6, -9.2);
  ctx.lineTo(-8.4, -9.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Team trim stripe
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-8.2, -7.2);
  ctx.lineTo(6.0, -7.2);
  ctx.stroke();

  // Cargo sacks stacked in the rear bed
  drawEllipse(ctx, -6.6, -10.2, 2.7, 2.0, '#d6b683', '#785a32', 0.65);
  drawEllipse(ctx, -4.6, -11.4, 2.4, 1.8, '#e7cca0', '#785a32', 0.65);

  // Arched woven bamboo/canvas canopy
  ctx.fillStyle = '#f5eedc';
  ctx.strokeStyle = '#a89f91';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-5.2, -9.2);
  ctx.quadraticCurveTo(-5.0, -18.2, 1.2, -18.2);
  ctx.quadraticCurveTo(6.6, -17.8, 6.2, -9.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Canopy rib lines
  ctx.strokeStyle = 'rgba(120, 113, 108, 0.45)';
  ctx.lineWidth = 0.7;
  for (const rx of [-2.4, 0.8, 3.6]) {
    ctx.beginPath();
    ctx.moveTo(rx, -9.3);
    ctx.quadraticCurveTo(rx - 0.4, -15.8, rx + 0.4, -17.7);
    ctx.stroke();
  }

  // Near spoked wheel
  drawMiniSpokedWheel(ctx, -0.4, -3.4, 4.5, wheelAngle);

  // Hanging lantern at night
  if (nightAlpha > 0.15) {
    drawEllipse(ctx, -8.8, -8.5, 1.1, 1.3, '#fef08a', '#d97706', 0.55);
    drawGlow(ctx, -8.8, -8.5, 8.5, `rgba(251, 191, 36, ${(0.55 * nightAlpha).toFixed(3)})`);
  }
  ctx.restore();

  // Near horned ox
  drawOx(ctx, 9.6, 0.4, strideA, bobA, '#efe7da', '#7c6550');

  ctx.restore();
}

/**
 * Iron Smith: leather apron, blacksmith hammer swinging onto an anvil with glowing orange forge sparks.
 */
function drawIronSmithModel(ctx, pose, teamColor, nightAlpha, timeSec) {
  const facing = pose.facing || 1;
  const strikeCycle = (timeSec * 2.15) % 1;
  // Wind-up 0..0.62, sharp strike 0.62..0.76, rebound 0.76..1.0
  let hammerAngle;
  let impactFlash = 0;
  if (strikeCycle < 0.62) {
    const t = strikeCycle / 0.62;
    hammerAngle = -0.35 - Math.sin(t * Math.PI * 0.5) * 1.45;
  } else if (strikeCycle < 0.76) {
    const t = (strikeCycle - 0.62) / 0.14;
    hammerAngle = -1.8 + t * 2.15;
    if (t > 0.7) impactFlash = 1;
  } else {
    const t = (strikeCycle - 0.76) / 0.24;
    hammerAngle = 0.35 - t * 0.7;
    impactFlash = Math.max(0, 1 - t * 1.4);
  }

  ctx.save();
  ctx.scale(facing, 1);

  // Anvil & timber stump in front of the smith
  const ax = 6.8;
  // Timber stump
  drawIsoBox(ctx, ax, -0.4, 2.8, 2.2, 4.2, '#78350f', '#5c2d0c', '#451a03');
  // Cast-iron horned anvil
  ctx.fillStyle = '#334155';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(ax - 3.6, -4.6);
  ctx.lineTo(ax + 3.6, -4.6);
  ctx.lineTo(ax + 2.4, -6.5);
  ctx.lineTo(ax + 5.6, -7.8); // Anvil horn
  ctx.lineTo(ax + 2.5, -8.5);
  ctx.lineTo(ax - 4.2, -8.5);
  ctx.lineTo(ax - 2.6, -6.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing hot iron ingot on anvil face
  const ingotGlow = 0.72 + 0.28 * Math.sin(timeSec * 6.5);
  ctx.fillStyle = '#fb923c';
  ctx.fillRect(ax - 2.4, -9.4, 3.8, 1.2);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(ax - 1.6, -9.2, 2.2, 0.7);
  drawGlow(
    ctx,
    ax - 0.5,
    -8.8,
    7.5 + nightAlpha * 4.5,
    `rgba(251, 146, 60, ${((0.28 + 0.35 * nightAlpha) * ingotGlow).toFixed(3)})`
  );

  // Smith body (slight torso lean on strike)
  ctx.save();
  ctx.translate(-2.2, pose.bobY * 0.4);

  // Boots & legs
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.6, -6.2);
  ctx.lineTo(-2.2 + (pose.leftLeg || 0) * 3.5, -0.4);
  ctx.moveTo(1.6, -6.2);
  ctx.lineTo(2.4 + (pose.rightLeg || 0) * 3.5, -0.4);
  ctx.stroke();

  // Tunic with team color sleeves
  ctx.fillStyle = shade(teamColor, 0.85);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(-3.8, -6.2);
  ctx.lineTo(3.8, -6.2);
  ctx.lineTo(4.2, -14.8);
  ctx.lineTo(-4.2, -14.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Heavy brown leather apron + neck strap
  ctx.fillStyle = '#7c2d12';
  ctx.strokeStyle = '#431407';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(-2.8, -4.6);
  ctx.lineTo(2.8, -4.6);
  ctx.lineTo(2.5, -13.6);
  ctx.lineTo(-2.5, -13.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head & dark beard/bandana
  drawEllipse(ctx, 0.3, -17.8, 2.7, 2.8, '#e8b88a', '#7c4d2b', 0.65);
  drawEllipse(ctx, 0.3, -19.6, 2.8, 1.1, shade(teamColor, 0.72), INK, 0.75);

  // Swinging blacksmith hammer arm
  ctx.save();
  ctx.translate(2.4, -13.4);
  ctx.rotate(hammerAngle);
  // Muscular forearm
  ctx.strokeStyle = '#e8b88a';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(4.6, 0);
  ctx.stroke();
  // Wooden hammer handle
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(4.2, 0.4);
  ctx.lineTo(8.8, -3.2);
  ctx.stroke();
  // Heavy iron hammerhead
  ctx.fillStyle = '#475569';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(7.4, -4.8);
  ctx.lineTo(10.6, -2.2);
  ctx.lineTo(9.4, -0.8);
  ctx.lineTo(6.2, -3.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();

  // Glowing orange forge sparks bursting from anvil on hammer strike
  if (impactFlash > 0.05) {
    drawGlow(ctx, ax - 0.4, -9.2, 8.5 * impactFlash, `rgba(253, 186, 116, ${(0.75 * impactFlash).toFixed(3)})`);
    const spread = 1 - impactFlash;
    for (let i = 0; i < 6; i++) {
      const ang = -Math.PI * 0.15 - (i / 5) * Math.PI * 0.85;
      const dist = 2.2 + spread * (6.5 + (i % 3) * 2.4);
      const sx = ax - 0.5 + Math.cos(ang) * dist;
      const sy = -9.2 + Math.sin(ang) * dist + spread * spread * 4.2;
      drawEllipse(
        ctx,
        sx,
        sy,
        0.95 * impactFlash + 0.25,
        0.95 * impactFlash + 0.25,
        i % 2 === 0 ? '#fef08a' : '#f97316'
      );
    }
  }

  ctx.restore();
}

/**
 * Merchant Truck: 2.5D cab + cargo bed with headlights (night emissive) and rolling wheels.
 */
function drawMerchantTruckModel(ctx, pose, teamColor, nightAlpha, timeSec) {
  const facing = pose.facing || 1;
  const isMoving = Math.abs(pose.leftLeg || 0) > 0.04 || Math.abs(pose.bobY || 0) > 0.08;
  const bob = isMoving ? Math.sin(timeSec * 14) * 0.35 : 0;
  const wheelAngle = isMoving ? timeSec * 8.2 : 0;
  const cabTop = shade(teamColor, 1.15);
  const cabSide = shade(teamColor, 0.85);
  const cabDark = shade(teamColor, 0.62);

  ctx.save();
  ctx.scale(facing, 1);
  ctx.translate(0, bob);

  // Chassis beam
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(-13.5, -5.6, 26.5, 2.6);

  // 2.5D Cargo Bed (rear)
  drawIsoBox(ctx, -4.8, -5.2, 8.6, 5.2, 8.2, '#e2e8f0', '#cbd5e1', '#94a3b8');
  // Cargo bed team livery stripe
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-12.2, -7.8);
  ctx.lineTo(2.4, -7.8);
  ctx.stroke();
  // Cargo tarpaulin ribs on top
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.4)';
  ctx.lineWidth = 0.75;
  for (const rx of [-9.0, -5.5, -2.0]) {
    ctx.beginPath();
    ctx.moveTo(rx, -13.0);
    ctx.lineTo(rx + 2.4, -14.2);
    ctx.stroke();
  }

  // 2.5D Armored/Commercial Cab (front)
  drawIsoBox(ctx, 7.6, -5.2, 4.6, 4.4, 7.2, cabTop, cabSide, cabDark);
  // Windshield
  ctx.fillStyle = nightAlpha > 0.2 ? '#38bdf8' : '#bae6fd';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(8.4, -11.2);
  ctx.lineTo(12.2, -9.8);
  ctx.lineTo(12.2, -7.4);
  ctx.lineTo(8.4, -8.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Rolling rubber-treaded wheels
  for (const wx of [-8.8, 7.8]) {
    ctx.save();
    ctx.translate(wx, -3.0);
    drawEllipse(ctx, 0, 0, 3.3, 3.3, '#1f2937', INK, 0.9);
    drawEllipse(ctx, 0, 0, 1.65, 1.65, '#94a3b8', '#334155', 0.55);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 0.75;
    for (let i = 0; i < 4; i++) {
      const a = wheelAngle + (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 1.45, Math.sin(a) * 1.45);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Headlights (night emissive + beam cones) & rear brake lights
  drawEllipse(ctx, 12.6, -6.4, 1.1, 1.0, nightAlpha > 0.08 ? '#fef9c3' : '#e2e8f0', '#475569', 0.5);
  if (nightAlpha > 0.08) {
    drawHeadlightCone(ctx, 13.0, -6.4, 0.08, nightAlpha, 20);
    drawGlow(ctx, 13.0, -6.4, 7.5, `rgba(254, 249, 195, ${(0.65 * nightAlpha).toFixed(3)})`);
    drawEllipse(ctx, -13.4, -6.2, 0.9, 0.9, '#ef4444');
    drawGlow(ctx, -13.4, -6.2, 4.5, `rgba(239, 68, 68, ${(0.45 * nightAlpha).toFixed(3)})`);
  }

  ctx.restore();
}

/**
 * Scholar: academic robe/scroll/satchel (evolving to holographic tablet in later eras)
 * with subtle golden research glow.
 */
function drawScholarModel(ctx, pose, teamColor, eraIndex, nightAlpha, timeSec) {
  const facing = pose.facing || 1;
  const glowPulse = 0.65 + 0.35 * Math.sin(timeSec * 3.1);
  const isHoloEra = eraIndex >= 6;

  // Subtle golden research aura ring & ambient glow
  drawEllipse(
    ctx,
    0,
    0.8,
    9.2 + glowPulse * 1.2,
    4.6 + glowPulse * 0.6,
    `rgba(250, 204, 21, ${(0.08 + 0.06 * glowPulse + nightAlpha * 0.05).toFixed(3)})`,
    `rgba(251, 191, 36, ${(0.35 + 0.25 * glowPulse).toFixed(3)})`,
    1.1
  );

  ctx.save();
  ctx.scale(facing, 1);
  ctx.translate(0, pose.bobY || 0);

  // Subtle golden research halo behind torso
  drawGlow(
    ctx,
    0.8,
    -13.2,
    12.5 + nightAlpha * 4,
    `rgba(253, 224, 71, ${((0.18 + 0.16 * nightAlpha) * glowPulse).toFixed(3)})`
  );

  // Feet peeking under robe
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.5, -3.0);
  ctx.lineTo(-1.8 + (pose.leftLeg || 0) * 3.2, -0.3);
  ctx.moveTo(1.5, -3.0);
  ctx.lineTo(1.8 + (pose.rightLeg || 0) * 3.2, -0.3);
  ctx.stroke();

  // Flowing academic robe
  ctx.fillStyle = isHoloEra ? '#1e293b' : '#312e81';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-4.8, -2.4);
  ctx.lineTo(4.6, -2.4);
  ctx.lineTo(3.6, -15.6);
  ctx.lineTo(-3.6, -15.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Academic team-color stole & golden trim
  ctx.fillStyle = teamColor;
  ctx.beginPath();
  ctx.moveTo(-1.6, -15.6);
  ctx.lineTo(1.8, -15.6);
  ctx.lineTo(2.4, -4.0);
  ctx.lineTo(-1.0, -4.0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(-1.4, -15.4);
  ctx.lineTo(-0.8, -4.0);
  ctx.moveTo(1.6, -15.4);
  ctx.lineTo(2.2, -4.0);
  ctx.stroke();

  // Leather satchel slung on hip
  ctx.fillStyle = '#92400e';
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 0.65;
  ctx.fillRect(-5.2, -9.8, 3.2, 3.6);
  ctx.strokeRect(-5.2, -9.8, 3.2, 3.6);

  // Head
  drawEllipse(ctx, 0.2, -18.6, 2.6, 2.7, '#f1c27d', '#7c4d2b', 0.6);

  // Era-aware academic headgear
  if (!isHoloEra) {
    // Classic academic cap / mortarboard with gold tassel
    ctx.fillStyle = '#1e1b4b';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(-4.2, -20.8);
    ctx.lineTo(0.4, -22.6);
    ctx.lineTo(4.8, -20.8);
    ctx.lineTo(0.2, -19.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(0.4, -20.9);
    ctx.lineTo(4.4, -19.0);
    ctx.stroke();
  } else {
    // Sleek cyber-academic circlet & glowing optical lens
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-2.4, -19.4);
    ctx.lineTo(2.8, -19.4);
    ctx.stroke();
    drawEllipse(ctx, 1.8, -18.5, 0.9, 0.65, '#38bdf8');
  }

  // Held research item: parchment scroll (< era 5) vs holographic tablet (>= era 5)
  if (!isHoloEra) {
    // Unfurled parchment scroll
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(3.2, -12.6);
    ctx.lineTo(8.2, -13.4);
    ctx.lineTo(8.2, -8.8);
    ctx.lineTo(3.2, -8.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Scroll wooden rollers
    drawEllipse(ctx, 3.2, -10.4, 0.8, 2.3, '#92400e', '#451a03', 0.5);
    drawEllipse(ctx, 8.2, -11.1, 0.8, 2.3, '#92400e', '#451a03', 0.5);
    // Golden research shimmer over scroll
    drawGlow(ctx, 5.8, -11.0, 5.5, `rgba(251, 191, 36, ${(0.36 * glowPulse).toFixed(3)})`);
  } else {
    // Sleek holographic tablet
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(3.2, -10.2);
    ctx.lineTo(8.6, -11.4);
    ctx.lineTo(9.2, -9.4);
    ctx.lineTo(3.8, -8.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Floating golden-cyan holographic projection above tablet
    const floatY = Math.sin(timeSec * 4.2) * 0.9;
    drawGlow(ctx, 6.4, -14.2 + floatY, 7.2, `rgba(56, 189, 248, ${(0.38 * glowPulse).toFixed(3)})`);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(6.4, -16.8 + floatY);
    ctx.lineTo(8.4, -14.4 + floatY);
    ctx.lineTo(6.4, -12.0 + floatY);
    ctx.lineTo(4.4, -14.4 + floatY);
    ctx.closePath();
    ctx.stroke();
  }

  ctx.restore();
}

export const CIV_PERSON_PRESENCE = 1.2;

export function drawCivUnitModel(ctx, unit, opts = {}) {
  if (!ctx || !unit) return;

  const x = Number.isFinite(opts.x) ? opts.x : 0;
  const y = Number.isFinite(opts.y) ? opts.y : 0;
  const scale = Number.isFinite(opts.scale) ? opts.scale : 1;
  if (!(scale > 0)) return;

  const eraIndex = Number.isFinite(opts.eraIndex)
    ? opts.eraIndex
    : Number.isFinite(unit.eraIndex)
      ? unit.eraIndex
      : 0;
  const nightAlpha = clamp(Number.isFinite(opts.nightAlpha) ? opts.nightAlpha : 0, 0, 1);
  const timeSec = Number.isFinite(opts.timeSec) ? opts.timeSec : 0;
  const teamColor = opts.teamColor || '#3b82f6';
  const isSelected = Boolean(opts.selected || unit.selected);

  const pose = opts.animPose || computeUnitPose(unit, Math.floor(timeSec * 30));
  if (!pose || pose.alpha <= 0.01) return;

  const typeId = unit.typeId || pose.typeId || 'citizen';
  const isAirUnit = typeId === 'fighter_jet' || typeId === 'stealth_bomber' || typeId === 'attack_helicopter';
  const isNavalUnit =
    typeId === 'galley' ||
    typeId === 'frigate' ||
    typeId === 'battleship' ||
    typeId === 'submarine' ||
    typeId === 'aircraft_carrier' ||
    AOE_NAVAL_DISPATCH_SET.has(typeId);
  const isHoverDrone = typeId === 'autonomous_drone';

  // Helper to paint cohesive two-layer NW->SE cast shadow + tight foot-contact AO
  const paintTwoLayerShadow = (rx, preSubmodel = false) => {
    if (isNavalUnit) {
      drawEllipse(ctx, 0, 1.2, rx, rx * 0.44, 'rgba(15, 23, 42, 0.22)');
      return;
    }
    if (isAirUnit) {
      drawEllipse(ctx, 5.5, 11.5, rx, rx * 0.44, 'rgba(22, 16, 10, 0.24)', null, 0, 0.14);
      return;
    }
    if (isHoverDrone) {
      drawEllipse(ctx, 4.0, 4.8, rx * 0.9, rx * 0.4, 'rgba(22, 16, 10, 0.28)', null, 0, 0.14);
      return;
    }
    // 1. SE-offset directional cast shadow (NW top-left sun)
    drawEllipse(
      ctx,
      rx * 0.38,
      rx * 0.16 + 0.5,
      rx * 1.08,
      rx * 0.45,
      'rgba(22, 16, 10, 0.30)',
      null,
      0,
      0.16
    );
    // 2. Tight dark foot/hoof/wheel contact ambient occlusion
    drawEllipse(
      ctx,
      0,
      0.6,
      rx * 0.68,
      rx * 0.27,
      'rgba(18, 12, 6, 0.56)'
    );
  };

  // Sub-models below render their own body/equipment; pre-layer our unified SE cast shadow
  // + foot-contact AO under non-naval sub-models so every unit grips the ground alike.
  const isDispatchedSubmodel =
    typeId === 'archer' ||
    FIREARMS_DISPATCH_SET.has(typeId) ||
    MOUNTED_DISPATCH_SET.has(typeId) ||
    MELEE_INFANTRY_DISPATCH_SET.has(typeId) ||
    AOE_SIEGE_DISPATCH_SET.has(typeId) ||
    AOE_COUNTER_DISPATCH_SET.has(typeId) ||
    AOE_MOUNTED_DISPATCH_SET.has(typeId) ||
    AOE_NAVAL_DISPATCH_SET.has(typeId) ||
    RON_UNIT_DISPATCH_SET.has(typeId);

  const isElephant = typeId === 'war_elephant' || typeId === 'elephant_archer';
  const isSiegeLarge = AOE_SIEGE_DISPATCH_SET.has(typeId) && typeId !== 'scorpion';
  const isMedSub =
    MOUNTED_DISPATCH_SET.has(typeId) ||
    AOE_MOUNTED_DISPATCH_SET.has(typeId) ||
    typeId === 'scorpion' ||
    typeId === 'general' ||
    typeId === 'supply_wagon' ||
    typeId === 'aa_gun' ||
    typeId === 'attack_helicopter';
  const subRx = isElephant ? 16.0 : isSiegeLarge ? 15.0 : isMedSub ? 11.4 : 6.8;

  if (isDispatchedSubmodel && !isNavalUnit) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.globalAlpha *= pose.alpha;
    paintTwoLayerShadow(subRx, true);
    if (isSelected) {
      const pulse = 1 + Math.sin(timeSec * 4.6) * 0.04;
      const rxSel = (subRx + 3.2) * pulse;
      const rySel = (subRx * 0.48 + 1.8) * pulse;
      drawEllipse(ctx, 0, 1.0, rxSel, rySel, 'rgba(246, 211, 101, 0.22)', 'rgba(42, 27, 14, 0.86)', 2.4);
      drawEllipse(ctx, 0, 1.0, rxSel, rySel, null, '#f6d365', 1.45);
      drawEllipse(ctx, 0, 1.0, (subRx + 1.6) * pulse, (subRx * 0.48 + 0.9) * pulse, null, 'rgba(254, 243, 199, 0.72)', 0.85);
    }
    ctx.restore();
  }

  // Suppress sub-model legacy neon mint selection rings & duplicate internal HP bars
  // (selection cues and HP bars come from civMarkers.js / our warm gold ring above).
  const subUnit = isDispatchedSubmodel
    ? { ...unit, selected: false, maxHp: undefined }
    : unit;
  const subOpts = isDispatchedSubmodel
    ? { ...opts, eraIndex, selected: false, suppressShadow: true }
    : opts;

  if (typeId === 'archer') {
    const inventory = opts.inventory || unit?.inventory || getDefaultUnitInventory('archer', eraIndex);
    drawArcherModel(ctx, subUnit, { ...subOpts, inventory });
    return;
  }
  if (FIREARMS_DISPATCH_SET.has(typeId)) {
    const inventory = opts.inventory || unit?.inventory || getDefaultUnitInventory(typeId, eraIndex);
    drawFirearmsModel(ctx, subUnit, { ...subOpts, inventory });
    return;
  }
  if (MOUNTED_DISPATCH_SET.has(typeId)) {
    const inventory = opts.inventory || unit?.inventory || getDefaultUnitInventory(typeId, eraIndex);
    drawMountedModel(ctx, subUnit, { ...subOpts, inventory });
    return;
  }
  if (MELEE_INFANTRY_DISPATCH_SET.has(typeId)) {
    const inventory = opts.inventory || unit?.inventory || getDefaultUnitInventory(typeId, eraIndex);
    drawInfantryModel(ctx, subUnit, { ...subOpts, inventory });
    return;
  }
  if (AOE_SIEGE_DISPATCH_SET.has(typeId)) {
    drawAoeSiegeModel(ctx, subUnit, subOpts);
    return;
  }
  if (AOE_COUNTER_DISPATCH_SET.has(typeId)) {
    const inventory = opts.inventory || unit?.inventory || getDefaultUnitInventory(typeId, eraIndex);
    drawAoeCounterModel(ctx, subUnit, { ...subOpts, inventory });
    return;
  }
  if (AOE_MOUNTED_DISPATCH_SET.has(typeId)) {
    const inventory = opts.inventory || unit?.inventory || getDefaultUnitInventory(typeId, eraIndex);
    drawAoeMountedModel(ctx, subUnit, { ...subOpts, inventory });
    return;
  }
  if (AOE_NAVAL_DISPATCH_SET.has(typeId)) {
    drawAoeNavalModel(ctx, unit, { ...opts, eraIndex });
    return;
  }
  if (RON_UNIT_DISPATCH_SET.has(typeId)) {
    const inventory = opts.inventory || unit?.inventory || getDefaultUnitInventory(typeId, eraIndex);
    drawRonUnitModel(ctx, subUnit, { ...subOpts, inventory });
    return;
  }

  const isAir = typeId === 'fighter_jet' || typeId === 'stealth_bomber';
  const isNaval = typeId === 'galley' || typeId === 'frigate' || typeId === 'battleship' || typeId === 'submarine';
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
    typeId === 'submarine' ||
    typeId === 'fighter_jet' ||
    typeId === 'bullock_cart' ||
    typeId === 'merchant_truck';

  const shadowRx = isLarge ? 14.8 : isMedium ? 10.8 : 6.4;
  const shadowRy = shadowRx * 0.48;

  ctx.save();
  ctx.translate(x, y);
  // T33: ~20% larger people/infantry/drones; scaled about the foot origin so feet stay on the contact ellipse.
  const presence = isLarge || isMedium ? 1.08 : CIV_PERSON_PRESENCE;
  ctx.scale(scale * presence, scale * presence);
  const currentTick = Number.isFinite(opts.state?.tick)
    ? opts.state.tick
    : Number.isFinite(opts.tick)
      ? opts.tick
      : Math.floor(timeSec * 30);
  const isStealthedSub =
    typeId === 'submarine' &&
    Boolean(unit.isSubmerged && !(unit.revealedUntilTick > currentTick));
  ctx.globalAlpha *= pose.alpha * (isStealthedSub ? 0.55 : 1);

  // 1. Two-layer grounded shadow (SE cast shadow + tight foot-contact AO)
  paintTwoLayerShadow(shadowRx, false);

  // 1b. Subtle sonar-ripple ring for submerged stealthed submarines
  if (isStealthedSub) {
    const sonarPhase = ((timeSec * 0.9 + (unit.id || 0) * 0.17) % 1 + 1) % 1;
    const rMul = 0.85 + sonarPhase * 0.7;
    const sonarAlpha = (1 - sonarPhase) * 0.45;
    drawEllipse(
      ctx,
      0,
      0.6,
      (shadowRx + 2.5) * rMul,
      (shadowRy + 1.4) * rMul,
      null,
      `rgba(56, 189, 248, ${sonarAlpha.toFixed(3)})`,
      1.1,
    );
  }

  // 2. Selection ring (warm sunlit gold with crisp sepia casing)
  if (isSelected) {
    const pulse = 1 + Math.sin(timeSec * 4.6) * 0.04;
    const rxSel = (shadowRx + 3.2) * pulse;
    const rySel = (shadowRy + 1.8) * pulse;
    drawEllipse(ctx, 0, 1.0, rxSel, rySel, 'rgba(246, 211, 101, 0.22)', 'rgba(42, 27, 14, 0.86)', 2.4);
    drawEllipse(ctx, 0, 1.0, rxSel, rySel, null, '#f6d365', 1.45);
    drawEllipse(ctx, 0, 1.0, (shadowRx + 1.6) * pulse, (shadowRy + 0.9) * pulse, null, 'rgba(254, 243, 199, 0.72)', 0.85);
  }

  // 3. Collapse rotation if dying/dead
  ctx.save();
  if (pose.collapseAngle > 0) {
    ctx.rotate(pose.collapseAngle * pose.facing);
  }

  // 4. High-detail 2.5D model dispatch
  switch (typeId) {
    case 'citizen':
    case 'villager':
      drawCitizenModel(ctx, unit, pose, teamColor, eraIndex, nightAlpha, timeSec);
      break;
    case 'bullock_cart':
      drawBullockCartModel(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'iron_smith':
      drawIronSmithModel(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'merchant_truck':
      drawMerchantTruckModel(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'scholar':
      drawScholarModel(ctx, pose, teamColor, eraIndex, nightAlpha, timeSec);
      break;
    case 'clubman':
    case 'spearman':
    case 'swordsman':
    case 'archer':
    case 'musketeer':
    case 'musketman':
    case 'infantry':
      drawMilitaryHumanoid(ctx, typeId, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'cavalry':
      drawCavalryModel(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'war_chariot':
      drawWarChariotModel(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'field_cannon':
    case 'artillery':
      drawArtilleryModel(ctx, typeId, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'armored_car':
    case 'battle_tank':
      drawArmoredVehicleModel(ctx, typeId, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'autonomous_drone':
      drawDroneModel(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'singularity_mech':
      drawSingularityMechModel(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'submarine':
      drawSubmarineModel(ctx, pose, teamColor, nightAlpha, timeSec, isStealthedSub);
      break;
    case 'galley':
    case 'frigate':
    case 'battleship':
      drawNavalModel(ctx, typeId, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'fighter_jet':
    case 'stealth_bomber':
      drawAirModel(ctx, typeId, pose, teamColor, nightAlpha, timeSec);
      break;
    default:
      // Safe fallback for any unknown unit type
      drawCitizenModel(ctx, unit, pose, teamColor, eraIndex, nightAlpha, timeSec);
      break;
  }

  ctx.restore();
  ctx.restore();
}

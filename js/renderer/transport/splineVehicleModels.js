/**
 * Articulated 2.5D Procedural Spline Vehicle Models (Canvas 2D).
 *
 * Pure rendering module (zero simulation imports, zero DOM) providing era-aware
 * 2.5D silhouettes for road & rail vehicles along Layer 2 cubic Bézier splines:
 *   - Road: carriage (eras 0-3), city_bus (era 4), articulated_bus (era 5), auto_shuttle (eras 6-7)
 *   - Rail: steam_train (eras 0-4), diesel_train (era 5), bullet_train (era 6), maglev_train (era 7)
 */

import { getVehicleSprite, drawVehicleSprite } from './vehicleSprites.js';

/** On-screen length (px at zoom 1) of each procedural spline model: the scale reference for its SPRITE replacement (A4c). */
const SPLINE_LENGTH_PX = Object.freeze({
  carriage: 19.5, city_bus: 15.6, articulated_bus: 22.8, cargo_truck: 26, city_car: 15.6, auto_shuttle: 15.2,
  steam_train: 19.6, diesel_train: 20.4, bullet_train: 21.6, maglev_train: 22.4,
});

export const SPLINE_VEHICLE_MODEL_IDS = Object.freeze([
  'carriage',
  'city_bus',
  'articulated_bus',
  'cargo_truck',
  'city_car',
  'auto_shuttle',
  'steam_train',
  'diesel_train',
  'bullet_train',
  'maglev_train',
]);

const MODEL_ID_SET = new Set(SPLINE_VEHICLE_MODEL_IDS);

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Trace a rounded rectangle path centered or anchored at `(x, y)`.
 */
function traceRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Resolve the era-appropriate spline vehicle model ID for a vehicle.
 * Honors an explicit valid `vehicle.modelId` if present.
 *
 * @param {object} vehicle
 * @param {number} [eraIndex=0]
 * @returns {'carriage'|'city_bus'|'articulated_bus'|'auto_shuttle'|'steam_train'|'diesel_train'|'bullet_train'|'maglev_train'}
 */
const VEHICLE_TYPE_FALLBACK = Object.freeze({
  truck: 'cargo_truck',
  cargo_truck: 'cargo_truck',
  car: 'city_car',
  city_car: 'city_car',
  bus: 'city_bus',
  city_bus: 'city_bus',
  train: 'diesel_train',
});

export function resolveSplineVehicleModelId(vehicle, eraIndex = 0) {
  if (vehicle && typeof vehicle.modelId === 'string' && MODEL_ID_SET.has(vehicle.modelId)) {
    return vehicle.modelId;
  }

  const vType = typeof vehicle?.vehicleType === 'string' ? vehicle.vehicleType.toLowerCase() : '';
  if (vType && VEHICLE_TYPE_FALLBACK[vType]) {
    if (vType === 'train') {
      const era = Number.isFinite(eraIndex) ? eraIndex : 0;
      if (era <= 5) return 'steam_train';
      if (era === 6) return 'diesel_train';
      if (era === 7) return 'bullet_train';
      return 'maglev_train';
    }
    return VEHICLE_TYPE_FALLBACK[vType];
  }

  const era = Number.isFinite(eraIndex) ? eraIndex : 0;
  const isRail =
    vehicle?.kind === 'rail' ||
    vehicle?.kind === 'train' ||
    vehicle?.type === 'train' ||
    vehicle?.type === 'rail';

  if (isRail) {
    if (era <= 5) return 'steam_train';
    if (era === 6) return 'diesel_train';
    if (era === 7) return 'bullet_train';
    return 'maglev_train';
  }

  if (era <= 4) return 'carriage';
  if (era === 5) return 'city_bus';
  if (era === 6) return 'articulated_bus';
  return 'auto_shuttle';
}

/**
 * Draw soft offset 2.5D contact shadow beneath a vehicle.
 */
function drawDropShadow(ctx, x, y, w, h, r = 2.5) {
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
  traceRoundedRect(ctx, x + 1.4, y + 2.1, w, h, r);
  ctx.fill();
  ctx.restore();
}

/**
 * Draw forward translucent headlight cones & glowing red taillights when `nightAlpha > 0.15`.
 */
function drawNightLights(ctx, frontX, rearX, halfW, nightAlpha, opts = {}) {
  if (nightAlpha <= 0.15) return;
  const intensity = clamp((nightAlpha - 0.15) / 0.85, 0, 1);
  const coneLen = opts.coneLen || 22;
  const coneSpread = opts.coneSpread || halfW * 2.2;
  const beamColor = opts.beamColor || '254, 240, 138';
  const showHeadlights = opts.showHeadlights !== false;
  const showTaillights = opts.showTaillights !== false;

  ctx.save();

  if (showHeadlights) {
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(frontX, 0, 0.5, frontX + coneLen * 0.55, 0, coneLen);
    grad.addColorStop(0, `rgba(${beamColor}, ${(0.42 * intensity).toFixed(3)})`);
    grad.addColorStop(0.55, `rgba(${beamColor}, ${(0.18 * intensity).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${beamColor}, 0)`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(frontX, -halfW * 0.65);
    ctx.lineTo(frontX + coneLen, -coneSpread);
    ctx.lineTo(frontX + coneLen, coneSpread);
    ctx.lineTo(frontX, halfW * 0.65);
    ctx.closePath();
    ctx.fill();

    // Crisp headlamp diodes
    ctx.fillStyle = `rgba(255, 251, 235, ${(0.95 * intensity).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(frontX + 0.2, -halfW * 0.56, 1.0, 0, Math.PI * 2);
    ctx.arc(frontX + 0.2, halfW * 0.56, 1.0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (showTaillights) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(239, 68, 68, ${(0.92 * intensity).toFixed(3)})`;
    ctx.fillRect(rearX - 0.9, -halfW * 0.72, 1.2, 1.4);
    ctx.fillRect(rearX - 0.9, halfW * 0.72 - 1.4, 1.2, 1.4);

    // Subtle red tail glow
    ctx.fillStyle = `rgba(248, 113, 113, ${(0.32 * intensity).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(rearX - 0.6, -halfW * 0.55, 2.2, 0, Math.PI * 2);
    ctx.arc(rearX - 0.6, halfW * 0.55, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draw passenger window strips along both upper/lower sides (lit warm amber at night).
 */
function drawWindowStrip(ctx, startX, endX, halfW, count, nightAlpha, inset = 0.65) {
  const span = endX - startX;
  if (span <= 1 || count <= 0) return;
  const gap = 0.7;
  const winW = (span - gap * (count - 1)) / count;
  const winH = 1.05;

  const lit = nightAlpha > 0.15;
  const glow = lit ? clamp((nightAlpha - 0.15) / 0.85, 0, 1) : 0;
  const fill = lit
    ? `rgba(253, 224, 71, ${(0.55 + 0.4 * glow).toFixed(3)})`
    : 'rgba(186, 230, 253, 0.72)';

  ctx.fillStyle = fill;
  for (let i = 0; i < count; i++) {
    const wx = startX + i * (winW + gap);
    ctx.fillRect(wx, -halfW + inset, winW, winH);
    ctx.fillRect(wx, halfW - inset - winH, winW, winH);
  }
}

/**
 * Era 0-3 Road: Wooden horse-drawn carriage with spoked wheels & animated horse silhouette.
 */
function drawCarriage(ctx, teamColor, nightAlpha, timeSec) {
  const bob = Math.sin(timeSec * 8.5) * 0.35;

  // Shadow under coach + horse
  drawDropShadow(ctx, -9.5, -3.5, 19.5, 7.0, 2.0);

  // Night lantern glow ahead
  drawNightLights(ctx, 1.8, -9.2, 3.2, nightAlpha, {
    coneLen: 14,
    coneSpread: 5.5,
    beamColor: '251, 191, 36',
    showTaillights: false,
  });

  // Spoked wheels peeking out top & bottom
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 1.1;
  for (const wx of [-6.4, -1.6]) {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(wx - 1.3, -4.1, 2.6, 1.0);
    ctx.fillRect(wx - 1.3, 3.1, 2.6, 1.0);
  }

  // Wooden coach body
  traceRoundedRect(ctx, -9.0, -3.3, 10.6, 6.6, 1.4);
  ctx.fillStyle = '#92400e';
  ctx.fill();
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Coach roof bevel & team trim
  traceRoundedRect(ctx, -7.8, -2.3, 8.2, 4.6, 1.0);
  ctx.fillStyle = '#b45309';
  ctx.fill();
  ctx.fillStyle = teamColor;
  ctx.fillRect(-7.4, -0.55, 7.4, 1.1);

  // Warm cabin windows
  drawWindowStrip(ctx, -6.8, -0.4, 3.2, 2, nightAlpha, 0.45);

  // Harness shafts
  ctx.strokeStyle = '#57361a';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(1.5, -1.4);
  ctx.lineTo(7.4, -1.1 + bob * 0.3);
  ctx.moveTo(1.5, 1.4);
  ctx.lineTo(7.4, 1.1 + bob * 0.3);
  ctx.stroke();

  // Horse silhouette (torso + neck/head + tail)
  ctx.fillStyle = '#5c3a21';
  ctx.beginPath();
  ctx.ellipse(6.4, bob * 0.25, 2.6, 1.35, 0, 0, Math.PI * 2);
  ctx.fill();
  // Head/neck
  ctx.beginPath();
  ctx.ellipse(9.1, bob * 0.5, 1.35, 0.85, 0.12, 0, Math.PI * 2);
  ctx.fill();
  // Mane & tail
  ctx.strokeStyle = '#29170b';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(3.8, bob * 0.2);
  ctx.lineTo(2.5, 0.3 - bob * 0.4);
  ctx.stroke();
}

/**
 * Era 4 Road: Classic rounded-front transit bus with roof vents & side livery stripe.
 */
function drawCityBus(ctx, teamColor, nightAlpha) {
  const len = 15.6;
  const wid = 6.8;
  const hw = wid * 0.5;

  drawDropShadow(ctx, -len * 0.5, -hw, len, wid, 2.2);
  drawNightLights(ctx, len * 0.5, -len * 0.5, hw, nightAlpha, { coneLen: 21 });

  // Main chassis
  traceRoundedRect(ctx, -len * 0.5, -hw, len, wid, 2.2);
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // 2.5D shaded roof deck
  traceRoundedRect(ctx, -len * 0.42, -hw + 1.15, len * 0.76, wid - 2.3, 1.3);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.86)';
  ctx.fill();

  // Side livery stripe
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(-len * 0.42, -hw + 0.35, len * 0.72, 0.55);
  ctx.fillRect(-len * 0.42, hw - 0.9, len * 0.72, 0.55);

  // Rooftop AC / vent hatches
  ctx.fillStyle = '#cbd5e1';
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 0.55;
  for (const vx of [-3.6, 0.8]) {
    ctx.fillRect(vx, -1.4, 2.6, 2.8);
    ctx.strokeRect(vx, -1.4, 2.6, 2.8);
  }

  // Passenger windows + front curved windshield
  drawWindowStrip(ctx, -len * 0.38, len * 0.24, hw, 4, nightAlpha, 0.35);
  traceRoundedRect(ctx, len * 0.27, -hw + 0.9, 2.5, wid - 1.8, 1.0);
  ctx.fillStyle = nightAlpha > 0.15 ? 'rgba(253, 224, 71, 0.75)' : '#bae6fd';
  ctx.fill();
}

/**
 * Era 5 Road: Two-section bendy articulated bus with dark accordion bellows joint.
 */
function drawArticulatedBus(ctx, teamColor, nightAlpha) {
  const totalLen = 22.8;
  const wid = 6.8;
  const hw = wid * 0.5;

  drawDropShadow(ctx, -totalLen * 0.5, -hw, totalLen, wid, 2.0);
  drawNightLights(ctx, totalLen * 0.5, -totalLen * 0.5, hw, nightAlpha, { coneLen: 23 });

  // Rear trailer section
  traceRoundedRect(ctx, -11.4, -hw, 9.6, wid, 1.8);
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Front tractor section
  traceRoundedRect(ctx, 0.9, -hw, 10.5, wid, 2.1);
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.stroke();

  // Dark corrugated accordion bellows joint
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(-2.1, -hw + 0.3, 3.3, wid - 0.6);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.6;
  for (let bx = -1.5; bx <= 0.7; bx += 0.75) {
    ctx.beginPath();
    ctx.moveTo(bx, -hw + 0.4);
    ctx.lineTo(bx, hw - 0.4);
    ctx.stroke();
  }

  // Roof shading on both halves
  ctx.fillStyle = 'rgba(241, 245, 249, 0.82)';
  traceRoundedRect(ctx, -10.5, -hw + 1.2, 7.8, wid - 2.4, 1.0);
  ctx.fill();
  traceRoundedRect(ctx, 1.7, -hw + 1.2, 7.6, wid - 2.4, 1.0);
  ctx.fill();

  // Roof HVAC units
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(-8.0, -1.3, 3.0, 2.6);
  ctx.fillRect(3.6, -1.3, 3.0, 2.6);

  // Passenger windows on both sections + windshield
  drawWindowStrip(ctx, -10.2, -2.6, hw, 3, nightAlpha, 0.35);
  drawWindowStrip(ctx, 1.8, 8.6, hw, 3, nightAlpha, 0.35);

  traceRoundedRect(ctx, 8.9, -hw + 0.9, 2.1, wid - 1.8, 0.9);
  ctx.fillStyle = nightAlpha > 0.15 ? 'rgba(253, 224, 71, 0.78)' : '#bae6fd';
  ctx.fill();
}

/**
 * Era 6-7 Road: Sleek autonomous glass shuttle pod with cyan LiDAR puck & LED lightbar.
 */
function drawAutoShuttle(ctx, teamColor, nightAlpha, timeSec) {
  const len = 15.2;
  const wid = 6.6;
  const hw = wid * 0.5;
  const pulse = 0.65 + 0.35 * Math.sin(timeSec * 5.0);

  drawDropShadow(ctx, -len * 0.5, -hw, len, wid, 3.0);
  drawNightLights(ctx, len * 0.5, -len * 0.5, hw, nightAlpha, {
    coneLen: 24,
    beamColor: '186, 230, 253',
  });

  // Sleek capsule body
  traceRoundedRect(ctx, -len * 0.5, -hw, len, wid, 3.1);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Team accent trim
  traceRoundedRect(ctx, -len * 0.44, -hw + 0.45, len * 0.88, wid - 0.9, 2.6);
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1.0;
  ctx.stroke();

  // Panoramic dark/warm glass dome
  traceRoundedRect(ctx, -len * 0.34, -hw + 1.0, len * 0.68, wid - 2.0, 2.0);
  ctx.fillStyle =
    nightAlpha > 0.15
      ? `rgba(253, 224, 71, ${(0.55 + 0.35 * nightAlpha).toFixed(3)})`
      : '#0f172a';
  ctx.fill();

  // Cyan LED front lightbar
  ctx.fillStyle = `rgba(34, 211, 238, ${(0.75 + 0.25 * pulse).toFixed(3)})`;
  ctx.fillRect(len * 0.43, -hw + 1.3, 1.0, wid - 2.6);

  // Rooftop LiDAR puck with cyan sensor halo
  ctx.fillStyle = `rgba(34, 211, 238, ${(0.28 * pulse).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(0, 0, 3.0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0e7490';
  ctx.strokeStyle = '#67e8f9';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.arc(0, 0, 1.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/**
 * Era 0-4 Rail: Steam locomotive (iron boiler, animated smoke puffs, cab, tender) or classic coach.
 */
function drawSteamTrain(ctx, teamColor, nightAlpha, timeSec, isCarriage) {
  ctx.scale(1.16, 1.16);
  const len = 19.6;
  const wid = 7.2;
  const hw = wid * 0.5;

  drawDropShadow(ctx, -len * 0.5, -hw, len, wid, 1.5);

  if (isCarriage) {
    drawNightLights(ctx, len * 0.5, -len * 0.5, hw, nightAlpha, {
      showHeadlights: false,
      showTaillights: true,
    });
    traceRoundedRect(ctx, -len * 0.5, -hw, len, wid, 1.3);
    ctx.fillStyle = teamColor;
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // Clerestory roof
    ctx.fillStyle = '#334155';
    ctx.fillRect(-len * 0.45, -hw + 1.4, len * 0.9, wid - 2.8);
    ctx.fillStyle = '#475569';
    ctx.fillRect(-len * 0.38, -1.1, len * 0.76, 2.2);

    // Timber panel seams + crimson lower panel + lit windows
    ctx.fillStyle = 'rgba(127, 29, 29, 0.55)';
    ctx.fillRect(-len * 0.48, hw - 1.2, len * 0.96, 0.9);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.5)';
    for (let k = -3; k <= 3; k++) ctx.fillRect(k * len * 0.13, -hw + 0.3, 0.35, wid - 0.6);
    drawWindowStrip(ctx, -len * 0.42, len * 0.42, hw, 5, Math.max(0.3, nightAlpha), 0.35);
    return;
  }

  drawNightLights(ctx, len * 0.5, -len * 0.5, hw, nightAlpha, {
    coneLen: 26,
    beamColor: '254, 240, 138',
    showTaillights: false,
  });

  // Coal tender (rear section)
  traceRoundedRect(ctx, -9.8, -hw + 0.3, 5.4, wid - 0.6, 0.8);
  ctx.fillStyle = '#1f2937';
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Coal heap
  ctx.fillStyle = '#090d16';
  ctx.fillRect(-9.1, -hw + 1.1, 3.8, wid - 2.2);

  // Engineer cab (mid-rear)
  traceRoundedRect(ctx, -4.1, -hw, 4.4, wid, 0.9);
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();
  // Warm firebox/cab windows
  drawWindowStrip(ctx, -3.5, -0.3, hw, 1, Math.max(0.45, nightAlpha), 0.45);

  // Cylindrical iron boiler (front)
  traceRoundedRect(ctx, 0.2, -hw + 0.85, 8.6, wid - 1.7, 1.4);
  ctx.fillStyle = '#1e293b';
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();

  // Metallic boiler highlight & brass bands
  ctx.fillStyle = 'rgba(148, 163, 184, 0.26)';
  ctx.fillRect(0.6, -1.3, 7.6, 1.4);
  ctx.fillStyle = '#d97706';
  ctx.fillRect(2.6, -hw + 0.9, 0.75, wid - 1.8);
  ctx.fillRect(5.6, -hw + 0.9, 0.75, wid - 1.8);

  // Red buffer beam + cab roof
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(8.4, -hw + 0.2, 0.9, wid - 0.4);
  ctx.fillRect(-4.1, -hw, 4.4, 1.0);
  ctx.fillStyle = '#b45309';
  ctx.beginPath();
  ctx.arc(3.6, 0, 1.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fcd34d';
  ctx.fillRect(3.2, -0.6, 0.8, 0.6);

  // Cowcatcher nose
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.moveTo(8.8, -hw + 1.1);
  ctx.lineTo(10.3, 0);
  ctx.lineTo(8.8, hw - 1.1);
  ctx.closePath();
  ctx.fill();

  // Smokestack + animated rising smoke puffs
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(6.1, -0.9);
  ctx.lineTo(7.7, -1.9);
  ctx.lineTo(7.7, 1.9);
  ctx.lineTo(6.1, 0.9);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(6.9, 0, 1.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 0.55;
  ctx.stroke();

  for (let p = 0; p < 3; p++) {
    const phase = (timeSec * 0.95 + p / 3) % 1;
    const px = 6.9 - phase * 11.5;
    const py = Math.sin(phase * 6 + p * 2.1) * 1.4 - phase * 2.2;
    const pr = 1.1 + phase * 2.8;
    const alpha = (1 - phase) * 0.42;
    ctx.fillStyle = `rgba(226, 232, 240, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Era 5 Rail: Heavy chamfered diesel locomotive with cab windows & rooftop exhaust fans.
 */
function drawDieselTrain(ctx, teamColor, nightAlpha, isCarriage) {
  const len = 20.4;
  const wid = 7.4;
  const hw = wid * 0.5;

  drawDropShadow(ctx, -len * 0.5, -hw, len, wid, 1.6);

  if (isCarriage) {
    drawNightLights(ctx, len * 0.5, -len * 0.5, hw, nightAlpha, {
      showHeadlights: false,
      showTaillights: true,
    });
    traceRoundedRect(ctx, -len * 0.5, -hw, len, wid, 1.4);
    ctx.fillStyle = '#cbd5e1';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    ctx.fillStyle = teamColor;
    ctx.fillRect(-len * 0.48, -1.0, len * 0.96, 2.0);
    drawWindowStrip(ctx, -len * 0.43, len * 0.43, hw, 6, nightAlpha, 0.35);
    return;
  }

  drawNightLights(ctx, len * 0.5, -len * 0.5, hw, nightAlpha, { coneLen: 28 });

  // Heavy chamfered hood silhouette
  ctx.beginPath();
  ctx.moveTo(-len * 0.5 + 1.2, -hw);
  ctx.lineTo(len * 0.5 - 2.0, -hw);
  ctx.lineTo(len * 0.5, -hw + 1.5);
  ctx.lineTo(len * 0.5, hw - 1.5);
  ctx.lineTo(len * 0.5 - 2.0, hw);
  ctx.lineTo(-len * 0.5 + 1.2, hw);
  ctx.lineTo(-len * 0.5, hw - 1.2);
  ctx.lineTo(-len * 0.5, -hw + 1.2);
  ctx.closePath();
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.95;
  ctx.stroke();

  // Hood roof walkway & yellow safety stripes
  ctx.fillStyle = '#334155';
  ctx.fillRect(-len * 0.44, -hw + 1.35, len * 0.68, wid - 2.7);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(len * 0.34, -hw + 0.7, 1.1, wid - 1.4);

  // Rooftop circular exhaust fans
  for (const fx of [-6.0, -2.6, 0.8]) {
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(fx, 0, 1.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 0.55;
    ctx.stroke();
  }

  // Cab windows
  ctx.fillStyle = nightAlpha > 0.15 ? 'rgba(253, 224, 71, 0.8)' : '#bae6fd';
  ctx.fillRect(4.8, -hw + 1.1, 2.2, wid - 2.2);
}

/**
 * Era 6 Rail: Aerodynamic tapered bullet train with continuous tinted window band & stripe.
 */
function drawBulletTrain(ctx, teamColor, nightAlpha, isCarriage) {
  const len = 21.6;
  const wid = 7.0;
  const hw = wid * 0.5;

  drawDropShadow(ctx, -len * 0.5, -hw, len, wid, 2.8);

  if (isCarriage) {
    drawNightLights(ctx, len * 0.5, -len * 0.5, hw, nightAlpha, {
      showHeadlights: false,
      showTaillights: true,
    });
    traceRoundedRect(ctx, -len * 0.5, -hw, len, wid, 1.4);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Sleek center stripe
    ctx.fillStyle = teamColor;
    ctx.fillRect(-len * 0.5, -0.75, len, 1.5);

    // Continuous tinted window band
    const winCol = nightAlpha > 0.15 ? `rgba(253, 224, 71, ${(0.6 + 0.35 * nightAlpha).toFixed(3)})` : '#1e293b';
    ctx.fillStyle = winCol;
    ctx.fillRect(-len * 0.45, -hw + 0.55, len * 0.9, 1.1);
    ctx.fillRect(-len * 0.45, hw - 1.65, len * 0.9, 1.1);
    return;
  }

  drawNightLights(ctx, len * 0.5, -len * 0.5, hw, nightAlpha, {
    coneLen: 32,
    beamColor: '224, 242, 254',
    showTaillights: false,
  });

  // Aerodynamic tapered nosecone body
  ctx.beginPath();
  ctx.moveTo(-len * 0.5, -hw);
  ctx.lineTo(len * 0.12, -hw);
  ctx.quadraticCurveTo(len * 0.42, -hw * 0.9, len * 0.54, 0);
  ctx.quadraticCurveTo(len * 0.42, hw * 0.9, len * 0.12, hw);
  ctx.lineTo(-len * 0.5, hw);
  ctx.closePath();
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Sleek aerodynamic livery stripe
  ctx.fillStyle = teamColor;
  ctx.beginPath();
  ctx.moveTo(-len * 0.5, -0.9);
  ctx.lineTo(len * 0.36, -0.5);
  ctx.lineTo(len * 0.48, 0);
  ctx.lineTo(len * 0.36, 0.5);
  ctx.lineTo(-len * 0.5, 0.9);
  ctx.closePath();
  ctx.fill();

  // Continuous tinted passenger window band + cockpit visor
  const winCol = nightAlpha > 0.15 ? `rgba(253, 224, 71, ${(0.6 + 0.35 * nightAlpha).toFixed(3)})` : '#0f172a';
  ctx.fillStyle = winCol;
  ctx.fillRect(-len * 0.46, -hw + 0.55, len * 0.56, 1.1);
  ctx.fillRect(-len * 0.46, hw - 1.65, len * 0.56, 1.1);

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(len * 0.14, -hw + 1.1);
  ctx.quadraticCurveTo(len * 0.34, 0, len * 0.14, hw - 1.1);
  ctx.lineTo(len * 0.24, hw - 1.5);
  ctx.quadraticCurveTo(len * 0.41, 0, len * 0.24, -hw + 1.5);
  ctx.closePath();
  ctx.fill();
}

/**
 * Era 7 Rail: Ultra-sleek levitating maglev train with glowing cyan under-rail aura.
 */
function drawMaglevTrain(ctx, teamColor, nightAlpha, timeSec, isCarriage) {
  const len = 22.4;
  const wid = 7.0;
  const hw = wid * 0.5;
  const pulse = 0.7 + 0.3 * Math.sin(timeSec * 6.0);

  // Glowing cyan under-rail levitation aura
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const auraAlpha = (0.28 + 0.32 * nightAlpha) * pulse;
  ctx.fillStyle = `rgba(34, 211, 238, ${auraAlpha.toFixed(3)})`;
  traceRoundedRect(ctx, -len * 0.52, -hw - 1.8, len * 1.04, wid + 3.6, 4.2);
  ctx.fill();
  ctx.restore();

  // Floating shadow slightly further offset to suggest levitation
  ctx.fillStyle = 'rgba(15, 23, 42, 0.26)';
  traceRoundedRect(ctx, -len * 0.48 + 1.8, -hw + 2.8, len * 0.96, wid, 3.2);
  ctx.fill();

  if (isCarriage) {
    drawNightLights(ctx, len * 0.5, -len * 0.5, hw, nightAlpha, {
      showHeadlights: false,
      showTaillights: true,
    });
    traceRoundedRect(ctx, -len * 0.5, -hw, len, wid, 2.0);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // Luminous cyan roof spine & warm/cyan windows
    ctx.fillStyle = `rgba(34, 211, 238, ${(0.75 * pulse).toFixed(3)})`;
    ctx.fillRect(-len * 0.46, -0.55, len * 0.92, 1.1);
    drawWindowStrip(ctx, -len * 0.43, len * 0.43, hw, 6, Math.max(0.35, nightAlpha), 0.4);
    return;
  }

  drawNightLights(ctx, len * 0.52, -len * 0.5, hw, nightAlpha, {
    coneLen: 36,
    beamColor: '103, 232, 249',
    showTaillights: false,
  });

  // Needle-nose levitating shell
  ctx.beginPath();
  ctx.moveTo(-len * 0.5, -hw);
  ctx.lineTo(len * 0.08, -hw);
  ctx.bezierCurveTo(len * 0.32, -hw, len * 0.48, -1.6, len * 0.56, 0);
  ctx.bezierCurveTo(len * 0.48, 1.6, len * 0.32, hw, len * 0.08, hw);
  ctx.lineTo(-len * 0.5, hw);
  ctx.closePath();
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Tinted glass windscreen strip
  ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.beginPath();
  ctx.moveTo(len * 0.22, -hw + 1.0);
  ctx.lineTo(len * 0.42, -0.9);
  ctx.lineTo(len * 0.42, 0.9);
  ctx.lineTo(len * 0.22, hw - 1.0);
  ctx.closePath();
  ctx.fill();

  // Metallic silver dorsal fairing + teamColor accent
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(-len * 0.46, -hw + 1.4);
  ctx.lineTo(len * 0.16, -hw + 1.6);
  ctx.lineTo(len * 0.42, 0);
  ctx.lineTo(len * 0.16, hw - 1.6);
  ctx.lineTo(-len * 0.46, hw - 1.4);
  ctx.closePath();
  ctx.fill();

  // Glowing cyan trim line
  ctx.fillStyle = `rgba(34, 211, 238, ${(0.85 * pulse).toFixed(3)})`;
  ctx.fillRect(-len * 0.46, -0.45, len * 0.82, 0.9);
  ctx.fillStyle = teamColor;
  ctx.fillRect(-len * 0.44, -1.5, len * 0.45, 0.65);
  ctx.fillRect(-len * 0.44, 0.85, len * 0.45, 0.65);

  drawWindowStrip(ctx, -len * 0.42, len * 0.05, hw, 4, Math.max(0.35, nightAlpha), 0.4);
}

/**
 * Draw an articulated 2.5D spline vehicle model at screen position `(x, y)` rotated by `angle`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} vehicle
 * @param {{
 *   x?: number,
 *   y?: number,
 *   angle?: number,
 *   scale?: number,
 *   eraIndex?: number,
 *   nightAlpha?: number,
 *   timeSec?: number,
 *   teamColor?: string,
 *   isLead?: boolean,
 *   isCarriage?: boolean,
 * }} [opts={}]
 */

/**
 * Draw a 2.5D Cargo Truck (forward cab + articulated cargo box/trailer).
 */
function drawCargoTruck(ctx, teamColor, nightAlpha) {
  drawDropShadow(ctx, -13, -5.2, 26, 10.4, 2.2);

  // Rear cargo box / trailer
  ctx.fillStyle = '#e2e8f0';
  traceRoundedRect(ctx, -13, -4.8, 16.5, 9.6, 1.4);
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Team stripe & roof ribs on trailer
  ctx.fillStyle = teamColor;
  ctx.fillRect(-12, -1.2, 14.5, 2.4);
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.lineWidth = 0.7;
  for (let rx = -9; rx <= 1; rx += 3.2) {
    ctx.beginPath();
    ctx.moveTo(rx, -4.4);
    ctx.lineTo(rx, 4.4);
    ctx.stroke();
  }

  // Hitch gap
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(3.5, -2.2, 1.5, 4.4);

  // Tractor cab
  ctx.fillStyle = teamColor;
  traceRoundedRect(ctx, 4.8, -4.3, 8.2, 8.6, 1.8);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Cab windshield
  ctx.fillStyle = '#bae6fd';
  traceRoundedRect(ctx, 9.2, -3.2, 2.6, 6.4, 0.8);
  ctx.fill();

  // Wheels
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-10.5, -5.4, 3.2, 1.2);
  ctx.fillRect(-10.5, 4.2, 3.2, 1.2);
  ctx.fillRect(-3.5, -5.4, 3.2, 1.2);
  ctx.fillRect(-3.5, 4.2, 3.2, 1.2);
  ctx.fillRect(7.5, -5.0, 3.0, 1.1);
  ctx.fillRect(7.5, 3.9, 3.0, 1.1);

  drawNightLights(ctx, 13, -13, 3.1, nightAlpha);
}

/**
 * Draw a 2.5D Compact City Car (sedan with sloped windshield, roof, and headlights).
 */
function drawCityCar(ctx, teamColor, nightAlpha) {
  drawDropShadow(ctx, -7.8, -4.1, 15.6, 8.2, 2.6);

  // Sedan body
  ctx.fillStyle = teamColor;
  traceRoundedRect(ctx, -7.5, -3.8, 15, 7.6, 2.5);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Cabin glass & roof
  ctx.fillStyle = '#0f172a';
  traceRoundedRect(ctx, -4.2, -2.9, 8.6, 5.8, 1.4);
  ctx.fill();

  // Front windshield
  ctx.fillStyle = '#bae6fd';
  traceRoundedRect(ctx, 1.6, -2.5, 2.4, 5.0, 0.7);
  ctx.fill();

  // Rear window
  ctx.fillStyle = '#94a3b8';
  traceRoundedRect(ctx, -3.9, -2.3, 1.6, 4.6, 0.5);
  ctx.fill();

  // Roof highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  traceRoundedRect(ctx, -2.1, -2.1, 3.4, 4.2, 0.8);
  ctx.fill();

  // Wheels
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-5.2, -4.3, 2.6, 0.9);
  ctx.fillRect(-5.2, 3.4, 2.6, 0.9);
  ctx.fillRect(2.6, -4.3, 2.6, 0.9);
  ctx.fillRect(2.6, 3.4, 2.6, 0.9);

  drawNightLights(ctx, 7.5, -7.5, 2.3, nightAlpha);
}

export function drawSplineVehicleModel(ctx, vehicle, opts = {}) {
  if (!ctx) return;
  const x = Number.isFinite(opts.x) ? opts.x : 0;
  const y = Number.isFinite(opts.y) ? opts.y : 0;
  const angle = Number.isFinite(opts.angle) ? opts.angle : 0;
  const scale = clamp(Number.isFinite(opts.scale) ? opts.scale : 1, 0.3, 2.8);
  const eraIndex = Number.isFinite(opts.eraIndex) ? opts.eraIndex : 0;
  const nightAlpha = clamp(Number.isFinite(opts.nightAlpha) ? opts.nightAlpha : 0, 0, 1);
  const timeSec = Number.isFinite(opts.timeSec) ? opts.timeSec : 0;
  const teamColor = opts.teamColor || vehicle?.color || '#3b82f6';
  const isCarriage = Boolean(opts.isCarriage || opts.isLead === false);

  const modelId = resolveSplineVehicleModelId(vehicle, eraIndex);

  // A4c: SPRITE static 8-dir sprite (vehicles/<vehicle.modelId>) when baked; needs the tile heading. Sloped cars keep the art.
  if (Number.isFinite(opts.headingRad) && !opts.spriteSloped) {
    const g = getVehicleSprite('vehicles', vehicle?.modelId || modelId, opts.headingRad, eraIndex, {
      lengthPx: SPLINE_LENGTH_PX[modelId],
    });
    if (g && drawVehicleSprite(ctx, g, x, y, scale)) return;
  }

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  switch (modelId) {
    case 'carriage':
      drawCarriage(ctx, teamColor, nightAlpha, timeSec);
      break;
    case 'city_bus':
      drawCityBus(ctx, teamColor, nightAlpha);
      break;
    case 'articulated_bus':
      drawArticulatedBus(ctx, teamColor, nightAlpha);
      break;
    case 'cargo_truck':
      drawCargoTruck(ctx, teamColor, nightAlpha);
      break;
    case 'city_car':
      drawCityCar(ctx, teamColor, nightAlpha);
      break;
    case 'auto_shuttle':
      drawAutoShuttle(ctx, teamColor, nightAlpha, timeSec);
      break;
    case 'steam_train':
      drawSteamTrain(ctx, teamColor, nightAlpha, timeSec, isCarriage);
      break;
    case 'diesel_train':
      drawDieselTrain(ctx, teamColor, nightAlpha, isCarriage);
      break;
    case 'bullet_train':
      drawBulletTrain(ctx, teamColor, nightAlpha, isCarriage);
      break;
    case 'maglev_train':
      drawMaglevTrain(ctx, teamColor, nightAlpha, timeSec, isCarriage);
      break;
    default:
      drawCityBus(ctx, teamColor, nightAlpha);
      break;
  }

  ctx.restore();
}

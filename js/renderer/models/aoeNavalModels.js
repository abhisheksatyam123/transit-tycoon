/**
 * Classic Age of Empires Naval 2.5D Models & Animations.
 *
 * Pure Canvas 2D procedural naval renderer (ZERO DOM globals, ZERO raster assets,
 * zero circular dependencies). Renders animated water wake ripples, gentle wave
 * bobbing, directional facing, billowing team-crested sails/banners, night deck
 * lanterns, Greek Fire siphon blasts, and siege cannon muzzle flashes.
 */

const TWO_PI = Math.PI * 2;

/**
 * Supported Age of Empires naval unit model identifiers.
 * @type {ReadonlyArray<string>}
 */
export const AOE_NAVAL_MODEL_TYPES = Object.freeze([
  'fire_ship',
  'cannon_galleon',
  'transport_ship',
]);

/* -------------------------------------------------------------------------- */
/* Numeric, Color & Geometry Helpers                                          */
/* -------------------------------------------------------------------------- */

function safeNum(v, fallback = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function clamp(v, min, max) {
  const n = safeNum(v, min);
  return n < min ? min : n > max ? max : n;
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

function shadeColor(color, factor) {
  const rgb = parseHex(color);
  if (!rgb) return color || '#3b82f6';
  const r = clamp(Math.round(rgb.r * factor), 0, 255);
  const g = clamp(Math.round(rgb.g * factor), 0, 255);
  const b = clamp(Math.round(rgb.b * factor), 0, 255);
  return `rgb(${r},${g},${b})`;
}

function tintColor(color, amount) {
  const rgb = parseHex(color);
  if (!rgb) return color || '#60a5fa';
  const a = clamp(amount, 0, 1);
  const r = clamp(Math.round(rgb.r + (255 - rgb.r) * a), 0, 255);
  const g = clamp(Math.round(rgb.g + (255 - rgb.g) * a), 0, 255);
  const b = clamp(Math.round(rgb.b + (255 - rgb.b) * a), 0, 255);
  return `rgb(${r},${g},${b})`;
}

function drawEllipse(ctx, cx, cy, rx, ry, fill, stroke = null, lineWidth = 1) {
  ctx.beginPath();
  ctx.ellipse(
    safeNum(cx, 0),
    safeNum(cy, 0),
    Math.max(0.1, safeNum(rx, 0.1)),
    Math.max(0.1, safeNum(ry, 0.1)),
    0,
    0,
    TWO_PI,
  );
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

function drawPoly(ctx, pts, fill, stroke = null, lineWidth = 1) {
  if (!Array.isArray(pts) || pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(safeNum(pts[0][0], 0), safeNum(pts[0][1], 0));
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(safeNum(pts[i][0], 0), safeNum(pts[i][1], 0));
  }
  ctx.closePath();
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

function drawRoundedRect(ctx, x, y, w, h, r, fill, stroke = null, lineWidth = 1) {
  const rw = Math.max(0.1, safeNum(w, 0.1));
  const rh = Math.max(0.1, safeNum(h, 0.1));
  const rr = clamp(safeNum(r, 0), 0, Math.min(rw, rh) * 0.5);
  const sx = safeNum(x, 0);
  const sy = safeNum(y, 0);

  ctx.beginPath();
  ctx.moveTo(sx + rr, sy);
  ctx.lineTo(sx + rw - rr, sy);
  ctx.quadraticCurveTo(sx + rw, sy, sx + rw, sy + rr);
  ctx.lineTo(sx + rw, sy + rh - rr);
  ctx.quadraticCurveTo(sx + rw, sy + rh, sx + rw - rr, sy + rh);
  ctx.lineTo(sx + rr, sy + rh);
  ctx.quadraticCurveTo(sx, sy + rh, sx, sy + rh - rr);
  ctx.lineTo(sx, sy + rr);
  ctx.quadraticCurveTo(sx, sy, sx + rr, sy);
  ctx.closePath();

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

/* -------------------------------------------------------------------------- */
/* Naval Pose & Shared Water / Lantern / Banner Primitives                    */
/* -------------------------------------------------------------------------- */

function resolveNavalPose(unit, animPose, timeSec) {
  const action = String(unit?.action || animPose?.action || 'idle');
  const isDead = action === 'dead' || (Number.isFinite(unit?.hp) && unit.hp <= 0);
  const isAttack =
    !isDead &&
    (action === 'attack' ||
      action === 'fire' ||
      safeNum(animPose?.attackPhase, 0) > 0.01);
  const vx = safeNum(unit?.vx, 0);
  const vy = safeNum(unit?.vy, 0);
  const speedSq = vx * vx + vy * vy;
  const isMoving =
    !isDead &&
    (action === 'walk' ||
      action === 'move' ||
      action === 'sail' ||
      action === 'patrol' ||
      speedSq > 0.00004 ||
      Boolean(animPose?.isMoving));

  let facing = 1;
  if (animPose && Number.isFinite(animPose.facing) && animPose.facing !== 0) {
    facing = animPose.facing < 0 ? -1 : 1;
  } else if (Math.abs(vx) > 0.002) {
    facing = vx < 0 ? -1 : 1;
  } else if (Number.isFinite(unit?.dir)) {
    const d = ((Math.round(unit.dir) % 8) + 8) % 8;
    if (d === 3 || d === 4 || d === 5) facing = -1;
  }

  const seed = safeNum(unit?.id, 1) * 1.37;
  const bobFreq = isMoving ? 3.2 : 2.1;
  const bobAmp = isMoving ? 1.25 : 0.85;
  const bobY = Math.sin(timeSec * bobFreq + seed) * bobAmp;
  const pitch = Math.sin(timeSec * (bobFreq * 0.8) + seed * 1.3) * (isMoving ? 0.042 : 0.025);

  const attackPhase = isAttack
    ? Number.isFinite(animPose?.attackPhase)
      ? clamp(animPose.attackPhase, 0, 1)
      : ((timeSec * 2.2 + seed * 0.1) % 1 + 1) % 1
    : 0;

  const deadTicks = safeNum(unit?.deadTicks, 0);
  const sinkFrac = isDead ? clamp(deadTicks / 45, 0, 1) : 0;
  const sinkY = sinkFrac * 7.5;
  const sinkTilt = sinkFrac * 0.32;
  const alpha = isDead ? clamp(1 - sinkFrac * 0.92, 0.08, 1) : 1;

  return {
    action,
    isDead,
    isAttack,
    isMoving,
    facing,
    seed,
    bobY,
    pitch,
    attackPhase,
    sinkY,
    sinkTilt,
    alpha,
  };
}

/**
 * Draw animated water ripples, bow foam wave, and trailing wake chevrons.
 */
function drawWaterWake(ctx, hullRx, hullRy, pose, timeSec, nightAlpha) {
  const rx = Math.max(8, safeNum(hullRx, 18));
  const ry = Math.max(4, safeNum(hullRy, 7));

  // Deep water shadow under hull
  drawEllipse(ctx, 0, 2.2, rx * 1.02, ry * 0.96, 'rgba(7,26,48,0.42)');

  // Pulsing concentric water ripples
  const r1 = (timeSec * 0.65 + pose.seed * 0.2) % 1;
  const r2 = (r1 + 0.5) % 1;
  const rippleBaseAlpha = nightAlpha > 0.4 ? 0.24 : 0.38;

  for (const phase of [r1, r2]) {
    const expand = 1.0 + phase * 0.36;
    const a = (1 - phase) * rippleBaseAlpha;
    ctx.save();
    ctx.strokeStyle = `rgba(186,230,253,${a.toFixed(3)})`;
    ctx.lineWidth = 1.15 - phase * 0.5;
    ctx.beginPath();
    ctx.ellipse(0, 2.0, rx * expand, ry * expand, 0, 0, TWO_PI);
    ctx.stroke();
    ctx.restore();
  }

  // Directional trailing wake & bow foam when sailing
  ctx.save();
  ctx.scale(pose.facing, 1);

  if (pose.isMoving) {
    const wakePulse = (timeSec * 2.8) % 1;
    for (let i = 0; i < 3; i++) {
      const p = (wakePulse + i / 3) % 1;
      const wx = -rx * 0.72 - p * 12.5;
      const spread = ry * (0.45 + p * 0.95);
      const a = (1 - p) * 0.48;
      ctx.strokeStyle = `rgba(224,242,254,${a.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.6, 1.8 - p * 1.1);
      ctx.beginPath();
      ctx.moveTo(wx + 3.2, 1.5 - spread * 0.55);
      ctx.quadraticCurveTo(wx - 1.5, 1.8, wx + 3.2, 2.2 + spread * 0.55);
      ctx.stroke();
    }

    // Bow spray foam
    const sprayJitter = Math.sin(timeSec * 11 + pose.seed) * 0.8;
    ctx.strokeStyle = 'rgba(240,249,255,0.72)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rx * 0.72, 0.2);
    ctx.quadraticCurveTo(rx * 1.05, 1.6 + sprayJitter * 0.3, rx * 0.68, 3.8);
    ctx.stroke();
  }

  // Subtle hull-waterline foam glint
  ctx.strokeStyle = 'rgba(224,242,254,0.42)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-rx * 0.76, 1.8);
  ctx.quadraticCurveTo(0, ry * 0.82 + 1.4, rx * 0.82, 1.2);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draw a fluttering swallowtail team pennant attached at `(px, py)`.
 */
function drawTeamPennant(ctx, px, py, length, height, teamColor, timeSec, seed) {
  const wave1 = Math.sin(timeSec * 6.5 + seed) * (height * 0.32);
  const wave2 = Math.cos(timeSec * 6.5 + seed + 1.1) * (height * 0.42);
  const darkTeam = shadeColor(teamColor, 0.76);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.quadraticCurveTo(px - length * 0.48, py - height * 0.45 + wave1, px - length, py - height * 0.25 + wave2);
  ctx.lineTo(px - length * 0.74, py + height * 0.1 + wave1 * 0.5);
  ctx.lineTo(px - length, py + height * 0.5 + wave2);
  ctx.quadraticCurveTo(px - length * 0.48, py + height * 0.42 + wave1, px, py + height * 0.35);
  ctx.closePath();
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.strokeStyle = darkTeam;
  ctx.lineWidth = 0.65;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draw a warm medieval iron deck lantern with a flickering emissive glow at night.
 */
function drawDeckLantern(ctx, lx, ly, nightAlpha, timeSec, seed, glowRadius = 9.5) {
  const flicker = 0.88 + 0.12 * Math.sin(timeSec * 12.5 + seed * 3.1);

  ctx.save();
  // Emissive night halo + water reflection
  if (nightAlpha > 0.04) {
    const outerA = clamp(0.32 * nightAlpha * flicker, 0, 0.55);
    const innerA = clamp(0.58 * nightAlpha * flicker, 0, 0.85);
    drawEllipse(ctx, lx, ly, glowRadius * flicker, glowRadius * 0.82 * flicker, `rgba(249,115,22,${outerA.toFixed(3)})`);
    drawEllipse(ctx, lx, ly, glowRadius * 0.52 * flicker, glowRadius * 0.45 * flicker, `rgba(253,224,71,${innerA.toFixed(3)})`);
    // Warm shimmer reflected on water below
    const reflA = clamp(0.22 * nightAlpha * flicker, 0, 0.4);
    drawEllipse(ctx, lx, 3.2, glowRadius * 0.62, 2.0, `rgba(251,191,36,${reflA.toFixed(3)})`);
  }

  // Lantern iron bracket & housing
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(lx, ly - 2.6);
  ctx.lineTo(lx, ly - 1.2);
  ctx.stroke();

  const coreColor = nightAlpha > 0.15 ? '#fef08a' : '#f59e0b';
  drawRoundedRect(ctx, lx - 1.3, ly - 1.4, 2.6, 3.1, 0.7, coreColor, '#1e293b', 0.75);
  ctx.fillStyle = '#475569';
  ctx.fillRect(lx - 1.6, ly - 1.8, 3.2, 0.7);
  ctx.fillRect(lx - 1.4, ly + 1.5, 2.8, 0.6);
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 1. Fire Ship (Medieval Byzantine Dromon with Greek Fire Siphon)            */
/* -------------------------------------------------------------------------- */

function drawFireShip(ctx, pose, teamColor, nightAlpha, timeSec) {
  const hullDark = '#4a2c17';
  const hullMid = '#6b3e1f';
  const hullLight = '#8c552c';
  const deckWood = '#a46c3c';
  const bronzeMid = '#b88635';
  const bronzeDark = '#6e4d18';
  const teamDark = shadeColor(teamColor, 0.72);
  const teamLight = tintColor(teamColor, 0.25);

  ctx.save();
  ctx.translate(0, pose.bobY);
  ctx.rotate(pose.pitch);

  // Far-side oar tips peeking behind hull
  const oarRate = pose.isMoving ? 5.8 : 1.8;
  const oarAmp = pose.isMoving ? 1.0 : 0.3;

  // Sleek low-profile dromon hull
  drawPoly(
    ctx,
    [
      [-17.5, -4.5], // curved sternpost tip
      [-14.5, -1.5],
      [-9.5, -2.6],
      [9.5, -2.4],
      [15.8, -1.8],  // prow neck
      [18.8, 0.2],   // ram tip
      [14.5, 2.5],
      [7.0, 3.4],
      [-9.0, 3.2],
      [-15.2, 1.8],
    ],
    hullMid,
    '#2a160a',
    1.1,
  );

  // Lower darkened waterline strake
  drawPoly(
    ctx,
    [
      [-14.8, 1.2],
      [-8.5, 2.3],
      [7.5, 2.4],
      [15.2, 1.2],
      [14.5, 2.5],
      [7.0, 3.4],
      [-9.0, 3.2],
      [-15.2, 1.8],
    ],
    hullDark,
  );

  // Upper deck & gunwale trim
  drawPoly(
    ctx,
    [
      [-14.0, -1.4],
      [-9.0, -2.5],
      [9.2, -2.3],
      [14.2, -1.3],
      [9.0, -0.5],
      [-9.2, -0.6],
    ],
    deckWood,
    hullLight,
    0.7,
  );

  // Team-colored sheer stripe along hull flank
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  ctx.moveTo(-12.5, -0.4);
  ctx.quadraticCurveTo(0, 0.8, 12.6, -0.3);
  ctx.stroke();

  // Ornate curved Byzantine sternpost & aft cabin
  drawRoundedRect(ctx, -14.2, -5.2, 5.2, 3.4, 0.8, hullLight, '#2a160a', 0.85);
  ctx.fillStyle = teamColor;
  ctx.fillRect(-13.4, -4.6, 3.6, 1.2);

  // Midship mast & angled lateen sail
  ctx.strokeStyle = '#3b210e';
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.moveTo(-1.8, -1.8);
  ctx.lineTo(-1.8, -19.2);
  ctx.stroke();

  // Diagonal lateen yardarm
  ctx.strokeStyle = '#5c3416';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(-10.5, -11.5);
  ctx.lineTo(7.2, -19.8);
  ctx.stroke();

  // Billowing triangular lateen sail
  const billow = Math.sin(timeSec * 3.1 + pose.seed) * 0.9;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-10.2, -11.2);
  ctx.lineTo(6.8, -19.4);
  ctx.quadraticCurveTo(3.8 + billow, -11.8, 4.2 + billow * 0.6, -5.8);
  ctx.quadraticCurveTo(-3.4, -7.2, -10.2, -11.2);
  ctx.closePath();
  ctx.fillStyle = '#f8f2e4';
  ctx.fill();
  ctx.strokeStyle = '#9c8b70';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Team diagonal band across lateen sail
  drawPoly(
    ctx,
    [
      [-5.2, -12.6],
      [2.2, -16.2],
      [3.1 + billow * 0.4, -12.2],
      [-3.8, -9.2],
    ],
    teamColor,
    teamDark,
    0.5,
  );
  ctx.restore();

  // Masthead pennant
  drawTeamPennant(ctx, -1.8, -19.4, 6.8, 2.8, teamColor, timeSec, pose.seed);

  // Pressurized copper Greek Fire cauldron & feed pipe on foredeck
  drawEllipse(ctx, 5.2, -2.5, 2.3, 1.8, '#9a4f1c', '#451a03', 0.8);
  drawEllipse(ctx, 5.2, -3.2, 1.4, 0.9, '#fb923c');
  ctx.strokeStyle = bronzeMid;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(6.8, -2.6);
  ctx.lineTo(13.8, -2.6);
  ctx.stroke();

  // Bronze dragon-head siphon at the prow
  drawPoly(
    ctx,
    [
      [12.4, -4.4],
      [16.2, -5.2],
      [19.2, -3.5], // snout
      [17.6, -1.4], // lower jaw
      [13.4, -1.6],
    ],
    bronzeMid,
    bronzeDark,
    0.9,
  );
  // Dragon crest & glowing eye
  drawPoly(
    ctx,
    [
      [12.8, -4.4],
      [11.4, -6.2],
      [14.4, -5.0],
    ],
    '#d97706',
    bronzeDark,
    0.6,
  );
  drawEllipse(ctx, 15.8, -3.9, 0.75, 0.65, pose.isAttack ? '#fef08a' : '#ef4444');
  // Siphon nozzle mouth
  drawEllipse(ctx, 18.8, -2.5, 1.0, 1.2, '#29170a', bronzeMid, 0.65);

  // Animated flanking oars with water dip ripples
  for (let i = 0; i < 5; i++) {
    const ox = -9.5 + i * 4.4;
    const phase = timeSec * oarRate + i * 0.55 + pose.seed;
    const sweepX = Math.cos(phase) * 2.6 * oarAmp;
    const dipY = Math.sin(phase) * 1.4 * oarAmp;
    const tipX = ox - 1.2 + sweepX;
    const tipY = 4.6 + dipY;

    ctx.strokeStyle = '#8b5a2b';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(ox, 0.4);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Oar blade
    ctx.strokeStyle = '#c49058';
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    ctx.moveTo(tipX - 0.5, tipY - 0.5);
    ctx.lineTo(tipX + 0.6, tipY + 0.8);
    ctx.stroke();

    // Small water splash when oar dips
    if (dipY > 0.35 && pose.isMoving) {
      drawEllipse(ctx, tipX + 0.4, tipY + 0.6, 1.7, 0.75, 'rgba(224,242,254,0.55)');
    }
  }

  // Night stern lantern
  drawDeckLantern(ctx, -13.8, -6.2, nightAlpha, timeSec, pose.seed, 8.5);

  // Greek Fire flame cone & glowing ember sparks on attack (emissive at night!)
  if (pose.isAttack) {
    const flick = 0.86 + 0.14 * Math.sin(timeSec * 29 + pose.seed);
    const coneLen = 19.5 * flick;
    const coneSpread = 5.6 * flick;
    const sx = 19.2;
    const sy = -2.5;

    ctx.save();
    // Wide emissive glow aura (stronger at night)
    const glowAlpha = clamp(0.28 + nightAlpha * 0.42, 0.25, 0.72);
    drawEllipse(ctx, sx + coneLen * 0.45, sy, coneLen * 0.68, coneSpread * 1.55, `rgba(249,115,22,${glowAlpha.toFixed(3)})`);
    if (nightAlpha > 0.1) {
      drawEllipse(ctx, sx + coneLen * 0.35, sy + 4.5, coneLen * 0.55, 3.2, `rgba(251,146,60,${(0.32 * nightAlpha).toFixed(3)})`);
    }

    // Outer crimson-orange flame tongue
    ctx.beginPath();
    ctx.moveTo(sx, sy - 0.9);
    ctx.quadraticCurveTo(sx + coneLen * 0.5, sy - coneSpread * 0.95, sx + coneLen, sy - coneSpread * 0.25 + Math.sin(timeSec * 23) * 1.4);
    ctx.quadraticCurveTo(sx + coneLen * 1.08, sy, sx + coneLen * 0.95, sy + coneSpread * 0.45 + Math.cos(timeSec * 21) * 1.2);
    ctx.quadraticCurveTo(sx + coneLen * 0.48, sy + coneSpread * 0.92, sx, sy + 0.9);
    ctx.closePath();
    ctx.fillStyle = 'rgba(234,88,12,0.88)';
    ctx.fill();

    // Mid bright orange-yellow flame
    ctx.beginPath();
    ctx.moveTo(sx, sy - 0.6);
    ctx.quadraticCurveTo(sx + coneLen * 0.42, sy - coneSpread * 0.55, sx + coneLen * 0.78, sy - 0.6 + Math.sin(timeSec * 31) * 0.9);
    ctx.quadraticCurveTo(sx + coneLen * 0.42, sy + coneSpread * 0.55, sx, sy + 0.6);
    ctx.closePath();
    ctx.fillStyle = 'rgba(250,204,21,0.92)';
    ctx.fill();

    // White-hot nozzle core
    drawEllipse(ctx, sx + 3.2, sy, 3.8 * flick, 1.55 * flick, 'rgba(254,249,195,0.96)');

    // Glowing ember sparks
    for (let e = 0; e < 8; e++) {
      const ep = ((timeSec * 3.4 + e * 0.137 + pose.seed) % 1 + 1) % 1;
      const ex = sx + 2.5 + ep * (coneLen + 6.5);
      const spreadSign = e % 2 === 0 ? 1 : -1;
      const ey = sy + spreadSign * (0.8 + ep * coneSpread * 1.15) * Math.sin(e * 1.9 + timeSec * 9);
      const er = Math.max(0.45, (1 - ep) * 1.45);
      const ea = clamp((1 - ep) * 0.95, 0.1, 1);
      drawEllipse(ctx, ex, ey, er, er, `rgba(254,240,138,${ea.toFixed(3)})`);
    }
    ctx.restore();
  }

  // Subtle highlight on bow
  ctx.strokeStyle = teamLight;
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(-11.5, -1.0);
  ctx.lineTo(11.5, -0.9);
  ctx.stroke();

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 2. Cannon Galleon (Heavy Multi-Deck High-Castle Siege Galleon)             */
/* -------------------------------------------------------------------------- */

function drawCannonGalleon(ctx, pose, teamColor, nightAlpha, timeSec) {
  const hullDeep = '#3b2110';
  const hullMid = '#5e351a';
  const hullLight = '#7c4825';
  const trimGold = '#d4a243';
  const teamDark = shadeColor(teamColor, 0.7);
  const teamLight = tintColor(teamColor, 0.25);

  // Subtle recoil kickback during siege volley
  const fireWindow = pose.isAttack && pose.attackPhase < 0.36;
  const recoilX = fireWindow ? -Math.sin((pose.attackPhase / 0.36) * Math.PI) * 1.6 : 0;

  ctx.save();
  ctx.translate(recoilX, pose.bobY);
  ctx.rotate(pose.pitch * 0.85);

  // Heavy deep-draft galleon lower hull
  drawPoly(
    ctx,
    [
      [-17.5, -7.8], // high sterncastle stern
      [-10.0, -7.8],
      [-7.5, -4.6],  // midship waist
      [8.5, -4.6],
      [10.2, -7.0],  // forecastle deck
      [16.6, -6.5],
      [19.2, -3.5],  // bow beakhead
      [15.4, 2.4],
      [8.5, 4.0],
      [-10.5, 3.8],
      [-16.4, 1.8],
    ],
    hullMid,
    '#241207',
    1.2,
  );

  // Dark waterline band
  drawPoly(
    ctx,
    [
      [-16.0, 0.8],
      [-10.2, 2.4],
      [8.5, 2.6],
      [15.6, 1.0],
      [15.4, 2.4],
      [8.5, 4.0],
      [-10.5, 3.8],
      [-16.4, 1.8],
    ],
    hullDeep,
  );

  // Horizontal wale planking & gold trim lines
  ctx.strokeStyle = hullDeep;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-16.2, -1.8);
  ctx.quadraticCurveTo(0, -0.6, 16.2, -1.8);
  ctx.stroke();

  ctx.strokeStyle = trimGold;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-16.8, -4.2);
  ctx.lineTo(-9.5, -4.2);
  ctx.moveTo(9.5, -4.4);
  ctx.lineTo(16.8, -4.4);
  ctx.stroke();

  // High multi-tier sterncastle
  drawRoundedRect(ctx, -17.6, -11.4, 8.2, 4.2, 0.7, hullLight, '#241207', 0.95);
  ctx.fillStyle = teamColor;
  ctx.fillRect(-17.0, -10.8, 7.0, 1.4);

  // Sterncastle gallery windows (warmly lit at night!)
  const winFill = nightAlpha > 0.15 ? '#fde047' : '#334155';
  for (let w = 0; w < 3; w++) {
    const wx = -16.4 + w * 2.2;
    ctx.fillStyle = winFill;
    ctx.fillRect(wx, -8.8, 1.4, 1.8);
    if (nightAlpha > 0.2) {
      drawEllipse(ctx, wx + 0.7, -7.9, 2.6, 2.2, `rgba(251,191,36,${(0.22 * nightAlpha).toFixed(3)})`);
    }
  }

  // Forecastle parapet & bowsprit spar
  drawRoundedRect(ctx, 9.8, -8.4, 6.6, 2.4, 0.5, hullLight, '#241207', 0.85);
  ctx.fillStyle = teamColor;
  ctx.fillRect(10.5, -7.8, 5.2, 1.0);

  // Bowsprit jutting forward
  ctx.strokeStyle = '#4a2a13';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(15.2, -5.8);
  ctx.lineTo(23.2, -10.2);
  ctx.stroke();

  // Rigging shrouds
  ctx.strokeStyle = 'rgba(71,52,36,0.65)';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(-2.2, -25.5);
  ctx.lineTo(-8.5, -4.5);
  ctx.moveTo(-2.2, -25.5);
  ctx.lineTo(3.8, -4.5);
  ctx.moveTo(8.2, -21.0);
  ctx.lineTo(13.5, -6.2);
  ctx.stroke();

  // Foremast & billowing foresail
  const billow = Math.sin(timeSec * 2.8 + pose.seed) * 1.1;
  ctx.strokeStyle = '#3b210e';
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(8.2, -6.2);
  ctx.lineTo(8.2, -22.2);
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(3.8, -19.2);
  ctx.lineTo(12.6, -19.2);
  ctx.quadraticCurveTo(14.5 + billow, -14.0, 12.4 + billow * 0.7, -9.2);
  ctx.lineTo(3.6 + billow * 0.4, -9.2);
  ctx.quadraticCurveTo(5.6 + billow * 0.7, -14.0, 3.8, -19.2);
  ctx.closePath();
  ctx.fillStyle = '#f5efe0';
  ctx.fill();
  ctx.strokeStyle = '#9c8b70';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Team band on foresail
  ctx.fillStyle = teamColor;
  ctx.fillRect(6.9 + billow * 0.35, -18.5, 2.6, 8.6);
  ctx.restore();

  // Mainmast & tall billowing team-crested mainsail
  ctx.strokeStyle = '#3b210e';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(-2.2, -4.8);
  ctx.lineTo(-2.2, -27.2);
  ctx.stroke();

  // Crow's nest
  drawRoundedRect(ctx, -4.4, -24.2, 4.4, 1.7, 0.4, hullLight, '#241207', 0.7);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-8.8, -22.2);
  ctx.lineTo(4.4, -22.2);
  ctx.quadraticCurveTo(7.2 + billow * 1.15, -15.5, 4.6 + billow * 0.75, -8.8);
  ctx.lineTo(-8.6 + billow * 0.4, -8.8);
  ctx.quadraticCurveTo(-5.6 + billow * 0.8, -15.5, -8.8, -22.2);
  ctx.closePath();
  ctx.fillStyle = '#fbf7ec';
  ctx.fill();
  ctx.strokeStyle = '#948367';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Bold team crest (cross + diamond emblem) on mainsail
  const crestX = -1.6 + billow * 0.55;
  const crestY = -15.4;
  ctx.fillStyle = teamColor;
  ctx.fillRect(crestX - 4.4, crestY - 1.1, 8.8, 2.2);
  ctx.fillRect(crestX - 1.1, crestY - 4.6, 2.2, 9.2);
  drawPoly(
    ctx,
    [
      [crestX, crestY - 2.6],
      [crestX + 2.4, crestY],
      [crestX, crestY + 2.6],
      [crestX - 2.4, crestY],
    ],
    teamLight,
    teamDark,
    0.7,
  );
  ctx.restore();

  // Yardarms
  ctx.strokeStyle = '#4a2a13';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-9.4, -22.2);
  ctx.lineTo(5.0, -22.2);
  ctx.moveTo(3.2, -19.2);
  ctx.lineTo(13.2, -19.2);
  ctx.stroke();

  // Masthead team banners
  drawTeamPennant(ctx, -2.2, -27.4, 8.2, 3.2, teamColor, timeSec, pose.seed);
  drawTeamPennant(ctx, 8.2, -22.4, 5.8, 2.4, teamColor, timeSec, pose.seed + 1.4);

  // Broadside siege cannon ports (3 ports along lower deck)
  const portXs = [-6.2, -0.4, 5.4];
  for (let i = 0; i < portXs.length; i++) {
    const px = portXs[i];
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(px - 1.3, -2.6, 2.6, 2.3);
    ctx.strokeStyle = trimGold;
    ctx.lineWidth = 0.55;
    ctx.strokeRect(px - 1.3, -2.6, 2.6, 2.3);
    // Bronze cannon muzzle peeking out
    drawEllipse(ctx, px + 0.3, -1.4, 1.15, 0.85, '#334155', '#94a3b8', 0.45);
  }

  // Heavy bow siege cannon protruding from forecastle
  ctx.save();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(13.8, -5.6);
  ctx.lineTo(19.6, -5.8);
  ctx.stroke();
  ctx.strokeStyle = trimGold;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(15.2, -5.7);
  ctx.lineTo(18.6, -5.8);
  ctx.stroke();
  ctx.restore();

  // Ornate sterncastle poop-deck lantern
  drawDeckLantern(ctx, -17.4, -12.6, nightAlpha, timeSec, pose.seed, 10.5);

  // Siege cannon muzzle flashes & rolling smoke plumes on attack
  if (pose.isAttack) {
    const ap = pose.attackPhase;
    // Bright star muzzle flash early in attack cycle
    if (ap < 0.34) {
      const flashScale = 1 - ap / 0.34;
      const fx = 20.2;
      const fy = -5.8;

      // Night/day emissive muzzle bloom
      drawEllipse(
        ctx,
        fx + 2.0,
        fy,
        (7.5 + nightAlpha * 4.0) * flashScale,
        (5.5 + nightAlpha * 3.0) * flashScale,
        `rgba(251,146,60,${(0.55 * flashScale).toFixed(3)})`,
      );
      drawPoly(
        ctx,
        [
          [fx - 1.0, fy - 1.2],
          [fx + 3.2 * flashScale, fy - 4.2 * flashScale],
          [fx + 3.5 * flashScale, fy - 1.1 * flashScale],
          [fx + 9.2 * flashScale, fy],
          [fx + 3.5 * flashScale, fy + 1.2 * flashScale],
          [fx + 3.0 * flashScale, fy + 4.0 * flashScale],
          [fx - 1.0, fy + 1.2],
        ],
        '#fef08a',
        '#f97316',
        0.7,
      );

      // Broadside secondary muzzle flash
      const bpx = portXs[1];
      drawEllipse(
        ctx,
        bpx + 0.5,
        -0.6,
        3.8 * flashScale,
        2.6 * flashScale,
        `rgba(253,224,71,${(0.85 * flashScale).toFixed(3)})`,
      );
    }

    // Rolling gunpowder smoke plumes drifting outward & upward
    for (let s = 0; s < 4; s++) {
      const sp = (ap + s * 0.14) % 1;
      const sx = 20.0 + sp * 11.5 - s * 0.9;
      const sy = -5.8 - sp * 6.5 + Math.sin(s * 2.1 + timeSec * 4) * 1.1;
      const sr = 2.0 + sp * 4.4;
      const sa = clamp((1 - sp) * 0.56, 0.05, 0.6);
      drawEllipse(ctx, sx, sy, sr, sr * 0.78, `rgba(203,213,225,${sa.toFixed(3)})`);
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 3. Transport Ship (Wide-Beam Medieval Cargo/Troop Transport Cog)           */
/* -------------------------------------------------------------------------- */

function drawTransportShip(ctx, pose, teamColor, nightAlpha, timeSec) {
  const hullDark = '#4d2e18';
  const hullMid = '#754625';
  const hullLight = '#965d34';
  const deckWood = '#b57e4c';
  const teamDark = shadeColor(teamColor, 0.72);
  const teamLight = tintColor(teamColor, 0.25);

  ctx.save();
  ctx.translate(0, pose.bobY);
  ctx.rotate(pose.pitch * 0.9);

  // Wide-beam rounded medieval cog hull
  drawPoly(
    ctx,
    [
      [-15.8, -5.8], // high stern
      [-11.2, -5.8],
      [-9.2, -4.0],
      [9.4, -4.0],
      [11.8, -5.6],  // rounded bow
      [15.8, -4.2],
      [14.2, 2.2],
      [8.8, 4.2],
      [-9.2, 4.2],
      [-14.8, 2.2],
    ],
    hullMid,
    '#2a170a',
    1.15,
  );

  // Clinker-built lower hull shadow
  drawPoly(
    ctx,
    [
      [-14.4, 1.0],
      [-8.8, 2.8],
      [8.6, 2.8],
      [14.0, 1.0],
      [14.2, 2.2],
      [8.8, 4.2],
      [-9.2, 4.2],
      [-14.8, 2.2],
    ],
    hullDark,
  );

  // Stern rudder blade
  ctx.fillStyle = '#3b2110';
  ctx.fillRect(-17.0, -2.5, 2.0, 5.8);

  // Open midship deck well
  drawPoly(
    ctx,
    [
      [-11.5, -4.2],
      [11.2, -4.2],
      [9.6, -1.6],
      [-9.8, -1.6],
    ],
    deckWood,
    hullLight,
    0.75,
  );

  // Visible troop benches & cargo crates inside open deck
  ctx.fillStyle = '#6b3e1f';
  for (let b = 0; b < 4; b++) {
    const bx = -7.6 + b * 4.4;
    ctx.fillRect(bx, -3.7, 1.4, 2.1);
  }
  // Cargo barrel & crate near aft
  drawRoundedRect(ctx, -11.4, -5.6, 3.0, 2.4, 0.5, '#a16207', '#422006', 0.7);
  drawEllipse(ctx, -7.8, -4.5, 1.2, 1.4, '#854d0e', '#422006', 0.65);

  // Central sturdy mast & rigging
  ctx.strokeStyle = '#3b210e';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(0.4, -3.2);
  ctx.lineTo(0.4, -22.8);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(71,52,36,0.6)';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(0.4, -21.0);
  ctx.lineTo(-10.5, -4.5);
  ctx.moveTo(0.4, -21.0);
  ctx.lineTo(11.5, -4.5);
  ctx.stroke();

  // Wide square-rigged billowing team sail
  const billow = Math.sin(timeSec * 2.6 + pose.seed) * 1.05;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-7.6, -19.2);
  ctx.lineTo(8.4, -19.2);
  ctx.quadraticCurveTo(10.8 + billow, -13.2, 8.6 + billow * 0.7, -7.4);
  ctx.lineTo(-7.4 + billow * 0.4, -7.4);
  ctx.quadraticCurveTo(-5.0 + billow * 0.7, -13.2, -7.6, -19.2);
  ctx.closePath();
  ctx.fillStyle = '#f8f3e6';
  ctx.fill();
  ctx.strokeStyle = '#9c8b70';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Team vertical stripes & central chevron on square sail
  ctx.fillStyle = teamColor;
  ctx.fillRect(-3.6 + billow * 0.35, -18.7, 2.4, 10.8);
  ctx.fillRect(2.2 + billow * 0.5, -18.7, 2.4, 10.8);
  ctx.fillStyle = teamLight;
  ctx.fillRect(-0.8 + billow * 0.42, -16.0, 2.6, 5.2);
  ctx.restore();

  // Square yardarm
  ctx.strokeStyle = '#4a2a13';
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.moveTo(-8.4, -19.2);
  ctx.lineTo(9.2, -19.2);
  ctx.stroke();

  // Masthead team pennant
  drawTeamPennant(ctx, 0.4, -23.0, 7.2, 2.9, teamColor, timeSec, pose.seed);

  // Five round heraldic shields lined along the gunwale
  for (let i = 0; i < 5; i++) {
    const sx = -8.4 + i * 4.2;
    const sy = -0.9;
    drawEllipse(ctx, sx, sy, 1.95, 2.05, teamColor, '#cbd5e1', 0.75);
    drawEllipse(ctx, sx, sy, 1.1, 1.15, teamDark);
    drawEllipse(ctx, sx, sy, 0.55, 0.55, '#e2e8f0');
  }

  // Warm hanging deck lantern near sternpost
  drawDeckLantern(ctx, -13.4, -7.2, nightAlpha, timeSec, pose.seed, 9.5);

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Public Entry Point                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Render an Age of Empires 2.5D articulated naval unit (`fire_ship`,
 * `cannon_galleon`, or `transport_ship`) onto a Canvas 2D context.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} unit
 * @param {{
 *   x?: number,
 *   y?: number,
 *   scale?: number,
 *   eraIndex?: number,
 *   nightAlpha?: number,
 *   timeSec?: number,
 *   animPose?: object|null,
 *   teamColor?: string,
 *   selected?: boolean
 * }} [opts={}]
 */
export function drawAoeNavalModel(ctx, unit, opts = {}) {
  if (!ctx) return;

  const x = safeNum(opts?.x, 0);
  const y = safeNum(opts?.y, 0);
  const scale = safeNum(opts?.scale, 1);
  if (!(scale > 0)) return;

  const nightAlpha = clamp(safeNum(opts?.nightAlpha, 0), 0, 1);
  const timeSec = safeNum(opts?.timeSec, 0);
  const teamColor =
    typeof opts?.teamColor === 'string' && opts.teamColor.length > 0
      ? opts.teamColor
      : '#3b82f6';
  const selected = Boolean(opts?.selected || unit?.selected);

  const rawType = unit?.typeId || unit?.type || unit?.id || 'fire_ship';
  const typeId = AOE_NAVAL_MODEL_TYPES.includes(rawType) ? rawType : 'fire_ship';

  const pose = resolveNavalPose(unit, opts?.animPose || null, timeSec);
  if (pose.alpha <= 0.01) return;

  const hullRx = typeId === 'cannon_galleon' ? 20.5 : typeId === 'transport_ship' ? 18.0 : 19.0;
  const hullRy = typeId === 'transport_ship' ? 7.4 : 6.6;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha = clamp(safeNum(ctx.globalAlpha, 1) * pose.alpha, 0, 1);

  // 1. Animated water ripples, contact shadow & sailing wake
  drawWaterWake(ctx, hullRx, hullRy, pose, timeSec, nightAlpha);

  // 2. Optional selection ring
  if (selected) {
    const pulse = 1 + Math.sin(timeSec * 5.0) * 0.05;
    drawEllipse(
      ctx,
      0,
      1.8,
      (hullRx + 3.6) * pulse,
      (hullRy + 2.2) * pulse,
      'rgba(16,185,129,0.16)',
      '#34d399',
      1.5,
    );
    drawEllipse(
      ctx,
      0,
      1.8,
      (hullRx + 1.8) * pulse,
      (hullRy + 1.1) * pulse,
      null,
      '#facc15',
      0.85,
    );
  }

  // 3. Directional facing + sinking transform + naval craft geometry
  ctx.save();
  ctx.scale(pose.facing, 1);
  if (pose.sinkY > 0) {
    ctx.translate(0, pose.sinkY);
    ctx.rotate(pose.sinkTilt);
  }

  if (typeId === 'cannon_galleon') {
    drawCannonGalleon(ctx, pose, teamColor, nightAlpha, timeSec);
  } else if (typeId === 'transport_ship') {
    drawTransportShip(ctx, pose, teamColor, nightAlpha, timeSec);
  } else {
    drawFireShip(ctx, pose, teamColor, nightAlpha, timeSec);
  }

  ctx.restore(); // facing group

  // 4. Health bar above damaged or selected naval unit
  const hasHp = Number.isFinite(unit?.hp) && Number.isFinite(unit?.maxHp) && unit.maxHp > 0;
  if (hasHp && !pose.isDead && (selected || unit.hp < unit.maxHp)) {
    const ratio = clamp(unit.hp / unit.maxHp, 0, 1);
    const barW = typeId === 'cannon_galleon' ? 28 : 24;
    const barY = typeId === 'cannon_galleon' ? -32 : -26;
    ctx.fillStyle = 'rgba(15,23,42,0.85)';
    ctx.fillRect(-barW * 0.5 - 0.8, barY - 0.8, barW + 1.6, 4.6);
    ctx.fillStyle = ratio <= 0.28 ? '#ef4444' : ratio <= 0.6 ? '#facc15' : '#22c55e';
    ctx.fillRect(-barW * 0.5, barY, barW * ratio, 3.0);
  }

  // 5. Passenger count badge on transport_ship when carrying troops
  const passengerCount = Array.isArray(unit?.passengers) ? unit.passengers.length : 0;
  if (typeId === 'transport_ship' && !pose.isDead && passengerCount > 0) {
    const bx = 12.5;
    const by = -18.5 + pose.bobY;
    ctx.save();
    drawRoundedRect(ctx, bx - 6.5, by - 5.0, 13.0, 10.0, 4.5, 'rgba(15,23,42,0.9)', '#fbbf24', 1.0);
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 7.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(passengerCount), bx, by + 0.3);
    ctx.restore();
  }

  ctx.restore();
}

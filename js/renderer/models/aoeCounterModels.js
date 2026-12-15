/**
 * Classic Age of Empires Counter-Infantry, Grenadier & Support 2.5D Models.
 *
 * Self-contained procedural Canvas 2D renderer with zero DOM globals and zero
 * external dependencies. All numeric inputs are guarded against NaN/Infinity,
 * and every ctx.save() is strictly paired with ctx.restore().
 *
 * Supported model types:
 *  - pikeman         (Pikeman / Halberdier)
 *  - champion        (Two-Handed Swordsman / Champion)
 *  - skirmisher      (Javelin Skirmisher)
 *  - crossbowman     (Crossbowman / Arbalester)
 *  - grenadier       (Black-Powder Grenadier)
 *  - anti_tank_squad (Modern Anti-Tank / Bazooka Squad)
 *  - monk            (Priest / Monk)
 *  - trade_cart      (Draft Horse & Merchant Wagon)
 */

export const AOE_COUNTER_MODEL_TYPES = Object.freeze([
  'pikeman',
  'champion',
  'skirmisher',
  'crossbowman',
  'grenadier',
  'anti_tank_squad',
  'monk',
  'trade_cart',
]);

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

function shadeColor(hex, factor, alpha = 1) {
  const [r, g, b] = parseHexColor(hex);
  const f = safeNum(factor, 1);
  const nr = clamp(Math.round(r * f), 0, 255);
  const ng = clamp(Math.round(g * f), 0, 255);
  const nb = clamp(Math.round(b * f), 0, 255);
  const a = clamp(alpha, 0, 1);
  return a < 0.999 ? `rgba(${nr},${ng},${nb},${a.toFixed(3)})` : `rgb(${nr},${ng},${nb})`;
}

// ---------------------------------------------------------------------------
// Low-level Canvas 2D primitives
// ---------------------------------------------------------------------------

function drawEllipse(ctx, cx, cy, rx, ry, fill, stroke = null, lineWidth = 1) {
  const arx = Math.max(0.1, safeNum(rx, 1));
  const ary = Math.max(0.1, safeNum(ry, 1));
  ctx.beginPath();
  ctx.ellipse(safeNum(cx, 0), safeNum(cy, 0), arx, ary, 0, 0, Math.PI * 2);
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

function drawCapsule(ctx, x1, y1, x2, y2, width, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.5, safeNum(width, 2));
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(safeNum(x1, 0), safeNum(y1, 0));
  ctx.lineTo(safeNum(x2, 0), safeNum(y2, 0));
  ctx.stroke();
  ctx.restore();
}

function drawRoundRect(ctx, x, y, w, h, r, fill, stroke = null, lineWidth = 1) {
  const nx = safeNum(x, 0);
  const ny = safeNum(y, 0);
  const nw = Math.max(0.2, safeNum(w, 1));
  const nh = Math.max(0.2, safeNum(h, 1));
  const rad = clamp(safeNum(r, 1), 0, Math.min(nw, nh) * 0.5);
  ctx.beginPath();
  ctx.moveTo(nx + rad, ny);
  ctx.lineTo(nx + nw - rad, ny);
  ctx.quadraticCurveTo(nx + nw, ny, nx + nw, ny + rad);
  ctx.lineTo(nx + nw, ny + nh - rad);
  ctx.quadraticCurveTo(nx + nw, ny + nh, nx + nw - rad, ny + nh);
  ctx.lineTo(nx + rad, ny + nh);
  ctx.quadraticCurveTo(nx, ny + nh, nx, ny + nh - rad);
  ctx.lineTo(nx, ny + rad);
  ctx.quadraticCurveTo(nx, ny, nx + rad, ny);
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

function drawRadialGlow(ctx, cx, cy, r, innerColor, outerColor) {
  const nr = Math.max(0.5, safeNum(r, 4));
  const x = safeNum(cx, 0);
  const y = safeNum(cy, 0);
  const grad = ctx.createRadialGradient(x, y, nr * 0.1, x, y, nr);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(1, outerColor);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, nr, 0, Math.PI * 2);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// Pose normalization (works with or without animPose from civAnim.js)
// ---------------------------------------------------------------------------

function resolvePose(unit, animPose, timeSec) {
  const rawAction = animPose?.action || unit?.action || 'idle';
  const action = typeof rawAction === 'string' ? rawAction : 'idle';
  const isDead = action === 'dead' || (Number.isFinite(unit?.hp) && unit.hp <= 0);
  const isWalk = action === 'walk' || action === 'move' || action === 'patrol' || action === 'trade' || action === 'haul';
  const isHeal = action === 'heal' || action === 'convert' || action === 'cast';
  const isAttack = action === 'attack' || action === 'fire' || action === 'charge' || isHeal;

  const rawFacing = animPose?.facing ?? unit?.facingX ?? unit?.facing ?? 1;
  const facing = safeNum(rawFacing, 1) < 0 ? -1 : 1;

  const walkCycle = timeSec * 8.5;
  const fallbackLeg = isWalk ? Math.sin(walkCycle) * 0.62 : 0;
  const leftLeg = safeNum(animPose?.leftLeg, fallbackLeg);
  const rightLeg = safeNum(animPose?.rightLeg, -fallbackLeg);
  const leftArm = safeNum(animPose?.leftArm, -fallbackLeg * 0.7);
  const rightArm = safeNum(animPose?.rightArm, fallbackLeg * 0.7);
  const bobY = safeNum(
    animPose?.bobY,
    isWalk ? -Math.abs(Math.sin(walkCycle)) * 1.45 : Math.sin(timeSec * 2.6) * 0.35,
  );

  const fallbackAttackPhase = isAttack
    ? clamp(safeNum(unit?.attackPhase, (timeSec * 2.2) % 1), 0, 1)
    : 0;
  const attackPhase = clamp(
    safeNum(animPose?.attackPhase, fallbackAttackPhase),
    0,
    1,
  );

  const weaponAngle = safeNum(
    animPose?.weaponAngle,
    isAttack ? Math.sin(attackPhase * Math.PI * 2) * 0.9 : 0,
  );
  const weaponThrust = clamp(
    safeNum(animPose?.weaponThrust, isAttack ? Math.sin(attackPhase * Math.PI) : 0),
    0,
    1,
  );
  const drawPull = clamp(
    safeNum(animPose?.drawPull, isAttack ? Math.sin(attackPhase * Math.PI) : 0.25),
    0,
    1,
  );
  const recoilOffset = clamp(
    safeNum(animPose?.recoilOffset, isAttack && attackPhase > 0.55 ? (1 - attackPhase) * 2.2 : 0),
    0,
    1.5,
  );
  const torsoLean = safeNum(animPose?.torsoLean, isAttack ? 0.12 * weaponThrust : isWalk ? 0.06 : 0);

  // Draft horse & wagon channels for trade_cart
  const horseStride = safeNum(animPose?.horseStride, isWalk ? Math.sin(timeSec * 8.2) : 0);
  const horseBobY = safeNum(
    animPose?.horseBobY,
    isWalk ? -Math.abs(Math.sin(timeSec * 8.2)) * 1.15 : Math.sin(timeSec * 2.2) * 0.25,
  );
  const wheelAngle = safeNum(animPose?.wheelAngle, isWalk ? timeSec * 5.2 : 0);

  const collapseAngle = isDead
    ? clamp(safeNum(animPose?.collapseAngle, Math.PI * 0.48), 0, Math.PI * 0.52)
    : 0;
  const alpha = isDead
    ? clamp(safeNum(animPose?.alpha, 0.72), 0.05, 1)
    : clamp(safeNum(animPose?.alpha, 1), 0.05, 1);

  return {
    action,
    isDead,
    isWalk,
    isHeal,
    isAttack,
    facing,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    bobY,
    attackPhase,
    weaponAngle,
    weaponThrust,
    drawPull,
    recoilOffset,
    torsoLean,
    horseStride,
    horseBobY,
    wheelAngle,
    collapseAngle,
    alpha,
    emitMuzzle: Boolean(animPose?.emitMuzzle) || (isAttack && attackPhase > 0.42 && attackPhase < 0.74),
    emitSmoke: Boolean(animPose?.emitSmoke) || (isAttack && attackPhase > 0.48),
    dustPuff: Boolean(animPose?.dustPuff) || (isWalk && Math.abs(Math.sin(walkCycle)) > 0.88),
  };
}

// ---------------------------------------------------------------------------
// Shared humanoid limbs & dust helper
// ---------------------------------------------------------------------------

function drawFootDust(ctx, pose, timeSec, offsetX = -3) {
  if (!pose.dustPuff || pose.isDead) return;
  const p = (timeSec * 4.5) % 1;
  drawEllipse(
    ctx,
    offsetX - p * 4.2,
    0.8 - p * 1.4,
    2.2 + p * 1.4,
    1.1 + p * 0.6,
    `rgba(214,196,165,${(0.32 * (1 - p)).toFixed(3)})`,
  );
}

function drawHumanoidLegs(ctx, pose, trouserColor, bootColor, greaveColor = null) {
  const hipY = -7.2 + pose.bobY;
  const lFootX = -2.2 + Math.sin(pose.leftLeg) * 3.8;
  const lFootY = -0.6 - Math.max(0, Math.cos(pose.leftLeg) * 1.2 - 0.5);
  const rFootX = 2.2 + Math.sin(pose.rightLeg) * 3.8;
  const rFootY = -0.6 - Math.max(0, Math.cos(pose.rightLeg) * 1.2 - 0.5);

  // Rear leg
  drawCapsule(ctx, -1.6, hipY, lFootX, lFootY, 2.7, trouserColor);
  if (greaveColor) drawCapsule(ctx, (-1.6 + lFootX) * 0.5, (hipY + lFootY) * 0.5, lFootX, lFootY, 2.3, greaveColor);
  drawEllipse(ctx, lFootX + 0.8, lFootY + 0.3, 2.1, 1.05, bootColor);

  // Front leg
  drawCapsule(ctx, 1.6, hipY, rFootX, rFootY, 2.8, trouserColor);
  if (greaveColor) drawCapsule(ctx, (1.6 + rFootX) * 0.5, (hipY + rFootY) * 0.5, rFootX, rFootY, 2.4, greaveColor);
  drawEllipse(ctx, rFootX + 0.9, rFootY + 0.3, 2.2, 1.1, bootColor);
}

// ---------------------------------------------------------------------------
// 1. PIKEMAN / HALBERDIER
// ---------------------------------------------------------------------------

function drawPikeman(ctx, pose, teamColor, nightAlpha, timeSec) {
  const darkTeam = shadeColor(teamColor, 0.72);
  const lightTeam = shadeColor(teamColor, 1.25);

  drawFootDust(ctx, pose, timeSec, -3);
  drawHumanoidLegs(ctx, pose, '#475569', '#3f2e21', '#94a3b8');

  ctx.save();
  ctx.translate(0, -11.5 + pose.bobY);
  ctx.rotate(pose.torsoLean + (pose.isAttack ? 0.12 : 0));

  // Chainmail hauberk + team surcoat
  drawRoundRect(ctx, -4.4, -4.4, 8.8, 9.2, 2.4, '#94a3b8', '#475569', 0.8);
  // Chainmail texture dots
  ctx.fillStyle = 'rgba(51,65,85,0.45)';
  for (let row = -3; row <= 2; row += 2) {
    for (let col = -2.5; col <= 2.5; col += 2.2) {
      ctx.fillRect(col, row, 0.9, 0.9);
    }
  }
  // Team-colored tabard over chainmail
  drawRoundRect(ctx, -3.1, -3.8, 6.2, 8.6, 1.4, teamColor, darkTeam, 0.7);
  // Leather belt & brass buckle
  drawRoundRect(ctx, -4.5, 1.6, 9.0, 1.5, 0.5, '#5c3d28');
  ctx.fillStyle = '#eab308';
  ctx.fillRect(-0.8, 1.7, 1.6, 1.3);

  // Head + kettle helm
  drawEllipse(ctx, 0.2, -7.2, 3.0, 3.1, '#f1c29b', '#7c5338', 0.6);
  // Kettle helm dome
  ctx.beginPath();
  ctx.arc(0.1, -8.3, 3.4, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = '#cbd5e1';
  ctx.fill();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Wide flared kettle brim
  drawEllipse(ctx, 0.2, -8.1, 5.2, 1.4, '#94a3b8', '#334155', 0.75);
  // Steel highlight on dome
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(-0.5, -8.8, 2.1, Math.PI * 1.15, Math.PI * 1.75);
  ctx.stroke();

  // Extra-long steel halberd/pike
  const thrust = pose.isAttack ? Math.sin(pose.attackPhase * Math.PI) * 9.5 : 0;
  const braceAngle = pose.isAttack ? -0.18 + Math.sin(pose.attackPhase * Math.PI) * 0.24 : -0.68 + pose.rightArm * 0.14;

  ctx.save();
  ctx.translate(1.2 + thrust * 0.45, -1.2);
  ctx.rotate(braceAngle);

  // Rear & front hands gripping shaft
  drawCapsule(ctx, -3.8, 1.6, -2.5, 0.2, 2.1, '#cbd5e1');
  drawCapsule(ctx, 1.2, 1.2, 3.2, 0.1, 2.1, '#cbd5e1');

  // Long ashwood shaft
  drawCapsule(ctx, -9.5, 0, 19.5 + thrust * 0.35, 0, 1.5, '#784c2a');
  // Iron ferrule endcap
  drawCapsule(ctx, -10.2, 0, -8.8, 0, 1.8, '#64748b');

  // Halberd head at tip
  const tipX = 19.5 + thrust * 0.35;
  // Team-colored fluttering tassel below head
  const wave = Math.sin(timeSec * 8.0) * 1.3;
  ctx.beginPath();
  ctx.moveTo(tipX - 2.6, 0.6);
  ctx.quadraticCurveTo(tipX - 4.2, 3.2 + wave * 0.5, tipX - 5.4, 5.2 + wave);
  ctx.lineTo(tipX - 2.4, 4.4 + wave * 0.6);
  ctx.closePath();
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.strokeStyle = lightTeam;
  ctx.lineWidth = 0.6;
  ctx.stroke();

  // Curved steel axe blade
  ctx.beginPath();
  ctx.moveTo(tipX - 2.4, 0);
  ctx.quadraticCurveTo(tipX + 0.5, 5.2, tipX + 3.2, 3.8);
  ctx.quadraticCurveTo(tipX + 1.4, 1.5, tipX + 1.8, 0);
  ctx.closePath();
  ctx.fillStyle = '#e2e8f0';
  ctx.fill();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Rear armor-piercing fluke
  ctx.beginPath();
  ctx.moveTo(tipX - 1.8, 0);
  ctx.lineTo(tipX - 0.6, -3.2);
  ctx.lineTo(tipX + 0.8, 0);
  ctx.closePath();
  ctx.fillStyle = '#cbd5e1';
  ctx.fill();

  // Long top steel pike spike
  ctx.beginPath();
  ctx.moveTo(tipX - 0.6, -1.0);
  ctx.lineTo(tipX + 7.2, 0);
  ctx.lineTo(tipX - 0.6, 1.0);
  ctx.closePath();
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 0.65;
  ctx.stroke();

  // Thrust motion gleam on attack
  if (pose.isAttack && thrust > 3.5) {
    ctx.strokeStyle = 'rgba(248,250,252,0.78)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(tipX + 2.0, -1.4);
    ctx.lineTo(tipX + 11.5, 0);
    ctx.lineTo(tipX + 2.0, 1.4);
    ctx.stroke();
  }

  ctx.restore();

  if (nightAlpha > 0.15) {
    drawRadialGlow(ctx, 1.5, -6.5, 5.0, `rgba(226,232,240,${(0.2 * nightAlpha).toFixed(3)})`, 'rgba(226,232,240,0)');
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// 2. CHAMPION (Two-Handed Swordsman / Champion)
// ---------------------------------------------------------------------------

function drawChampion(ctx, pose, teamColor, nightAlpha, timeSec) {
  const darkTeam = shadeColor(teamColor, 0.68);
  const lightTeam = shadeColor(teamColor, 1.28);

  drawFootDust(ctx, pose, timeSec, -3.5);

  // Flowing team cape behind body
  const capeWave = Math.sin(timeSec * 6.2 + (pose.isWalk ? 1.2 : 0)) * 2.2;
  ctx.save();
  ctx.translate(0, -12.2 + pose.bobY);
  ctx.beginPath();
  ctx.moveTo(-3.2, -3.2);
  ctx.quadraticCurveTo(-8.5 - Math.abs(capeWave) * 0.5, 3.0, -10.2 + capeWave, 10.6);
  ctx.lineTo(-3.4 + capeWave * 0.4, 9.8);
  ctx.quadraticCurveTo(-2.4, 3.2, -1.0, -2.5);
  ctx.closePath();
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.strokeStyle = darkTeam;
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();

  // Full plate armored legs
  drawHumanoidLegs(ctx, pose, '#64748b', '#334155', '#e2e8f0');

  ctx.save();
  ctx.translate(0, -12.0 + pose.bobY);
  ctx.rotate(pose.torsoLean + (pose.isAttack ? 0.16 : 0));

  // Gothic plate cuirass with gold edging
  drawRoundRect(ctx, -4.8, -4.8, 9.6, 9.8, 2.6, '#cbd5e1', '#475569', 0.9);
  // Fluted chest ridge
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(0.4, -4.0);
  ctx.lineTo(0.4, 3.5);
  ctx.stroke();
  // Gold waist trim & team sash
  drawRoundRect(ctx, -4.9, 1.5, 9.8, 1.6, 0.6, '#ca8a04', '#713f12', 0.6);
  drawRoundRect(ctx, -2.0, 2.8, 4.0, 3.4, 0.8, teamColor, darkTeam, 0.6);

  // Layered gothic pauldrons
  drawEllipse(ctx, -4.6, -3.0, 2.8, 2.3, '#e2e8f0', '#475569', 0.8);
  drawEllipse(ctx, 4.6, -3.0, 2.8, 2.3, '#e2e8f0', '#475569', 0.8);
  drawEllipse(ctx, 4.6, -3.0, 1.2, 1.0, lightTeam);

  // Visored gothic armet helmet + team plume
  drawEllipse(ctx, 0.2, -8.2, 3.5, 3.7, '#e2e8f0', '#334155', 0.9);
  // Pointed visor beak
  ctx.beginPath();
  ctx.moveTo(1.2, -9.2);
  ctx.lineTo(4.6, -7.8);
  ctx.lineTo(1.2, -6.4);
  ctx.closePath();
  ctx.fillStyle = '#cbd5e1';
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  // Dark visor slit
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(1.5, -8.2);
  ctx.lineTo(3.9, -7.8);
  ctx.stroke();
  // Plume crest
  ctx.beginPath();
  ctx.moveTo(-0.4, -11.6);
  ctx.quadraticCurveTo(-5.5, -13.5, -7.2 + capeWave * 0.4, -9.5);
  ctx.quadraticCurveTo(-3.8, -10.2, -0.8, -10.0);
  ctx.closePath();
  ctx.fillStyle = teamColor;
  ctx.fill();

  // Giant two-handed greatsword
  const swingPhase = pose.isAttack ? pose.attackPhase : 0;
  const swordAngle = pose.isAttack
    ? -2.1 + swingPhase * 3.35
    : -0.95 + pose.rightArm * 0.22;

  ctx.save();
  ctx.translate(2.4, -1.6);
  ctx.rotate(swordAngle);

  // Gauntleted hands on long hilt
  drawEllipse(ctx, 0, -1.5, 1.7, 1.5, '#cbd5e1', '#334155', 0.6);
  drawEllipse(ctx, 0, 1.6, 1.6, 1.4, '#94a3b8', '#334155', 0.6);

  // Hilt & gold pommel
  drawCapsule(ctx, 0, -3.2, 0, 3.6, 1.6, '#451a03');
  drawEllipse(ctx, 0, 4.2, 1.6, 1.4, '#eab308', '#854d0e', 0.6);

  // Wide ornate crossguard
  drawCapsule(ctx, -4.6, -3.0, 4.6, -3.0, 1.6, '#eab308');

  // Giant broad steel blade
  ctx.beginPath();
  ctx.moveTo(-2.0, -3.2);
  ctx.lineTo(-1.3, -21.5);
  ctx.lineTo(0, -24.5);
  ctx.lineTo(1.3, -21.5);
  ctx.lineTo(2.0, -3.2);
  ctx.closePath();
  ctx.fillStyle = '#f1f5f9';
  ctx.fill();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Central fuller shadow
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(0, -4.5);
  ctx.lineTo(0, -18.5);
  ctx.stroke();

  ctx.restore();

  // Wide gleaming steel slash arc on attack
  if (pose.isAttack && swingPhase > 0.22 && swingPhase < 0.88) {
    const arcAlpha = Math.sin(((swingPhase - 0.22) / 0.66) * Math.PI);
    ctx.save();
    ctx.translate(2.4, -1.6);
    ctx.strokeStyle = `rgba(241,245,249,${(0.75 * arcAlpha).toFixed(3)})`;
    ctx.lineWidth = 4.2 * arcAlpha;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 21.5, -2.2, -2.1 + swingPhase * 3.2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(186,230,253,${(0.55 * arcAlpha).toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 23.0, -1.9, -2.1 + swingPhase * 3.3);
    ctx.stroke();
    ctx.restore();
  }

  if (nightAlpha > 0.15) {
    drawRadialGlow(ctx, 2.0, -6.0, 5.5, `rgba(248,250,252,${(0.22 * nightAlpha).toFixed(3)})`, 'rgba(248,250,252,0)');
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// 3. SKIRMISHER
// ---------------------------------------------------------------------------

function drawSkirmisher(ctx, pose, teamColor, nightAlpha, timeSec) {
  const darkTeam = shadeColor(teamColor, 0.72);
  const lightTeam = shadeColor(teamColor, 1.25);

  drawFootDust(ctx, pose, timeSec, -3);
  drawHumanoidLegs(ctx, pose, '#785a3a', '#452b17');

  ctx.save();
  ctx.translate(0, -11.0 + pose.bobY);
  ctx.rotate(pose.torsoLean + (pose.isAttack ? (pose.attackPhase < 0.45 ? -0.15 : 0.18) : 0));

  // Javelin bundle strapped diagonally on back
  ctx.save();
  ctx.translate(-3.4, -1.2);
  ctx.rotate(-0.42);
  drawRoundRect(ctx, -1.8, -5.2, 3.6, 9.6, 1.2, '#6b4423', '#3b2210', 0.7);
  for (let i = -1; i <= 1; i++) {
    drawCapsule(ctx, i * 1.1, -5.2, i * 1.1, -11.5, 1.0, '#9a6b3e');
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(i * 1.1 - 0.9, -11.4);
    ctx.lineTo(i * 1.1, -13.6);
    ctx.lineTo(i * 1.1 + 0.9, -11.4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Light padded tunic & leather strap
  drawRoundRect(ctx, -3.9, -4.2, 7.8, 8.8, 2.2, '#9c7a54', '#5c4024', 0.75);
  drawRoundRect(ctx, -3.5, -1.5, 7.0, 5.5, 1.4, teamColor, darkTeam, 0.65);
  drawCapsule(ctx, -3.4, -3.8, 3.4, 2.6, 1.3, '#451a03');

  // Head + simple bronze/iron cap helmet
  drawEllipse(ctx, 0.2, -7.2, 2.9, 3.0, '#eab88f', '#7c5338', 0.6);
  ctx.beginPath();
  ctx.arc(0.1, -8.2, 3.2, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = '#b48a54';
  ctx.fill();
  ctx.strokeStyle = '#5c4024';
  ctx.lineWidth = 0.75;
  ctx.stroke();

  // Overhead javelin-throwing arm
  const throwPhase = pose.isAttack ? pose.attackPhase : 0;
  const armAngle = pose.isAttack
    ? (throwPhase < 0.48
      ? -1.6 - (throwPhase / 0.48) * 0.95
      : -2.55 + ((throwPhase - 0.48) / 0.52) * 2.85)
    : -0.75 + pose.rightArm * 0.25;

  ctx.save();
  ctx.translate(1.2, -2.8);
  ctx.rotate(armAngle);
  drawCapsule(ctx, 0, 0, 0, -5.8, 2.2, '#eab88f');

  // Active javelin (in hand until release at throwPhase > 0.68)
  const released = pose.isAttack && throwPhase > 0.68;
  const javOffset = released ? (throwPhase - 0.68) * 34 : 0;
  ctx.save();
  ctx.translate(javOffset, -5.8);
  drawCapsule(ctx, -7.5, 0, 9.5, 0, 1.25, '#8c5a2b');
  ctx.beginPath();
  ctx.moveTo(9.2, -1.2);
  ctx.lineTo(13.2, 0);
  ctx.lineTo(9.2, 1.2);
  ctx.closePath();
  ctx.fillStyle = '#e2e8f0';
  ctx.fill();
  // Release motion streak
  if (released) {
    ctx.strokeStyle = 'rgba(248,250,252,0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-7.5, 0);
    ctx.lineTo(-15.5, 0);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();

  // Oval wicker/bronze shield with team stripe on front offhand
  ctx.save();
  ctx.translate(3.8, -0.4);
  ctx.rotate(pose.isAttack ? -0.18 : 0.08);
  drawEllipse(ctx, 0, 0, 3.7, 5.6, '#c29b61', '#6b4423', 1.1);
  // Diagonal team stripe
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, 3.2, 5.1, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-4, -3.5);
  ctx.lineTo(4, 3.5);
  ctx.stroke();
  ctx.restore();
  // Bronze central boss
  drawEllipse(ctx, 0, 0, 1.2, 1.4, '#eab308', '#713f12', 0.6);
  drawEllipse(ctx, -0.3, -0.4, 0.5, 0.5, lightTeam);
  ctx.restore();

  if (nightAlpha > 0.15) {
    drawRadialGlow(ctx, 3.5, -1.0, 4.2, `rgba(250,204,21,${(0.18 * nightAlpha).toFixed(3)})`, 'rgba(250,204,21,0)');
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// 4. CROSSBOWMAN / ARBALESTER
// ---------------------------------------------------------------------------

function drawCrossbowman(ctx, pose, teamColor, nightAlpha, timeSec) {
  const darkTeam = shadeColor(teamColor, 0.72);

  drawFootDust(ctx, pose, timeSec, -3);
  drawHumanoidLegs(ctx, pose, '#4b5563', '#3b2618');

  ctx.save();
  ctx.translate(-pose.recoilOffset * 1.4, -11.2 + pose.bobY);
  ctx.rotate(pose.torsoLean - pose.recoilOffset * 0.06);

  // Hip bolt quiver
  drawRoundRect(ctx, -5.2, 0.2, 2.8, 5.2, 0.8, '#5c3d28', '#291a0e', 0.6);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-4.4, 0.2);
  ctx.lineTo(-4.8, -1.8);
  ctx.moveTo(-3.4, 0.2);
  ctx.lineTo(-3.4, -2.0);
  ctx.stroke();

  // Quilted gambeson + team trim
  drawRoundRect(ctx, -4.1, -4.3, 8.2, 9.0, 2.2, '#64748b', '#334155', 0.8);
  drawRoundRect(ctx, -3.2, -3.6, 6.4, 7.8, 1.4, teamColor, darkTeam, 0.7);
  // Quilted vertical stitching
  ctx.strokeStyle = 'rgba(15,23,42,0.28)';
  ctx.lineWidth = 0.7;
  for (let x = -1.6; x <= 1.6; x += 1.6) {
    ctx.beginPath();
    ctx.moveTo(x, -3.4);
    ctx.lineTo(x, 3.8);
    ctx.stroke();
  }

  // Head + steel bascinet/sallet helmet
  drawEllipse(ctx, 0.3, -7.2, 2.9, 3.0, '#f1c29b', '#7c5338', 0.6);
  ctx.beginPath();
  ctx.arc(0.1, -8.0, 3.3, Math.PI * 0.95, Math.PI * 0.05);
  ctx.lineTo(3.6, -7.5);
  ctx.lineTo(-3.6, -7.2);
  ctx.closePath();
  ctx.fillStyle = '#94a3b8';
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.75;
  ctx.stroke();

  // Horizontal steel-prod crossbow
  const fired = pose.isAttack && pose.attackPhase > 0.52;
  const pull = fired ? 0.05 : pose.drawPull;
  const aimAngle = pose.isAttack ? -0.06 - pose.recoilOffset * 0.08 : 0.14;

  ctx.save();
  ctx.translate(1.8 - pose.recoilOffset * 1.1, -1.8);
  ctx.rotate(aimAngle);

  // Arms supporting crossbow
  drawCapsule(ctx, -2.0, 1.4, 2.2, 0.4, 2.2, teamColor);
  drawCapsule(ctx, 0.6, 1.5, 5.2, 0.3, 2.0, '#cbd5e1');

  // Wooden tiller/stock
  drawRoundRect(ctx, -2.5, -1.1, 12.2, 2.1, 0.7, '#784c2a', '#3b2210', 0.6);
  // Front foot stirrup
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.arc(10.5, 0, 1.4, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.stroke();

  // Horizontal steel prod (curved bow limbs seen in 2.5D perspective)
  const prodBend = pull * 2.2;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(8.8 - prodBend, -5.6);
  ctx.quadraticCurveTo(10.4, 0, 8.8 - prodBend, 5.6);
  ctx.stroke();

  // Drawn bowstring
  const stringX = 8.4 - pull * 6.2;
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(8.8 - prodBend, -5.6);
  ctx.lineTo(stringX, 0);
  ctx.lineTo(8.8 - prodBend, 5.6);
  ctx.stroke();

  // Steel bolt (loaded or firing streak)
  if (!fired) {
    drawCapsule(ctx, stringX, 0, 12.4, 0, 1.1, '#cbd5e1');
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(12.2, -1.0);
    ctx.lineTo(14.4, 0);
    ctx.lineTo(12.2, 1.0);
    ctx.closePath();
    ctx.fill();
  } else {
    const fly = (pose.attackPhase - 0.52) / 0.48;
    const bx = 12.0 + fly * 18.0;
    ctx.strokeStyle = `rgba(248,250,252,${(0.9 * (1 - fly * 0.6)).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(bx - 6.5, 0);
    ctx.lineTo(bx + 2.5, 0);
    ctx.stroke();
  }

  ctx.restore();

  if (nightAlpha > 0.15) {
    drawRadialGlow(ctx, 8.5, -1.8, 3.8, `rgba(226,232,240,${(0.18 * nightAlpha).toFixed(3)})`, 'rgba(226,232,240,0)');
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// 5. GRENADIER
// ---------------------------------------------------------------------------

function drawGrenadier(ctx, pose, teamColor, nightAlpha, timeSec) {
  const darkTeam = shadeColor(teamColor, 0.68);
  const lightTeam = shadeColor(teamColor, 1.28);

  drawFootDust(ctx, pose, timeSec, -3);
  drawHumanoidLegs(ctx, pose, '#e2e8f0', '#1e293b');

  ctx.save();
  ctx.translate(0, -11.4 + pose.bobY);
  ctx.rotate(pose.torsoLean + (pose.isAttack ? (pose.attackPhase < 0.45 ? -0.14 : 0.16) : 0));

  // Tailored belted uniform coat
  drawRoundRect(ctx, -4.4, -4.5, 8.8, 9.6, 2.2, teamColor, darkTeam, 0.85);
  // White cuffs/lapel trim
  drawRoundRect(ctx, -1.4, -4.2, 2.8, 6.2, 0.6, '#f8fafc');
  // Crossed leather grenade bandolier
  drawCapsule(ctx, -3.8, -4.0, 3.8, 3.4, 1.5, '#f8fafc');
  drawCapsule(ctx, 3.8, -4.0, -3.8, 3.4, 1.2, '#e2e8f0');
  // Belt + brass buckle + grenade pouch
  drawRoundRect(ctx, -4.5, 1.8, 9.0, 1.6, 0.5, '#1e293b');
  ctx.fillStyle = '#eab308';
  ctx.fillRect(-0.9, 1.9, 1.8, 1.4);
  drawRoundRect(ctx, -5.0, 1.4, 2.5, 3.0, 0.6, '#451a03', '#1c1917', 0.6);

  // Spare iron grenades clipped to bandolier
  drawEllipse(ctx, -1.6, -1.0, 1.15, 1.15, '#334155', '#0f172a', 0.5);
  drawEllipse(ctx, 1.4, 0.4, 1.15, 1.15, '#334155', '#0f172a', 0.5);

  // Head
  drawEllipse(ctx, 0.2, -7.2, 2.9, 3.0, '#f1c29b', '#7c5338', 0.6);

  // Tall mitre cap with brass front plate
  ctx.beginPath();
  ctx.moveTo(-3.1, -8.8);
  ctx.lineTo(-2.2, -14.8);
  ctx.lineTo(0.4, -16.4);
  ctx.lineTo(2.9, -14.5);
  ctx.lineTo(3.4, -8.8);
  ctx.closePath();
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.strokeStyle = darkTeam;
  ctx.lineWidth = 0.75;
  ctx.stroke();
  // Brass front shield plate on mitre
  ctx.beginPath();
  ctx.moveTo(-1.2, -9.0);
  ctx.lineTo(0.4, -15.4);
  ctx.lineTo(2.6, -9.0);
  ctx.closePath();
  ctx.fillStyle = '#facc15';
  ctx.fill();
  ctx.strokeStyle = '#854d0e';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  // Pom-pom at apex
  drawEllipse(ctx, 0.4, -16.5, 1.0, 1.0, lightTeam);

  // Overhead grenade lob arm
  const lobPhase = pose.isAttack ? pose.attackPhase : 0;
  const armAngle = pose.isAttack
    ? (lobPhase < 0.46
      ? -1.2 - (lobPhase / 0.46) * 1.35
      : -2.55 + ((lobPhase - 0.46) / 0.54) * 2.75)
    : -0.45 + pose.rightArm * 0.2;

  ctx.save();
  ctx.translate(2.2, -2.5);
  ctx.rotate(armAngle);
  drawCapsule(ctx, 0, 0, 0, -5.6, 2.3, teamColor);

  // Lit iron grenade (in hand or arcing outward after lobPhase > 0.62)
  const thrown = pose.isAttack && lobPhase > 0.62;
  const tArc = thrown ? (lobPhase - 0.62) / 0.38 : 0;
  const gx = thrown ? tArc * 16.0 : 0.4;
  const gy = thrown ? -6.4 - Math.sin(tArc * Math.PI) * 7.5 : -6.4;

  // Smoke puff on release
  if (thrown && tArc < 0.6) {
    drawEllipse(ctx, gx - 3.0, gy + 1.0, 2.6 * (1 - tArc), 2.0 * (1 - tArc), 'rgba(203,213,225,0.45)');
  }

  // Iron grenade sphere
  drawEllipse(ctx, gx, gy, 2.1, 2.1, '#1e293b', '#64748b', 0.7);
  // Fuse cord
  ctx.strokeStyle = '#d6d3d1';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(gx, gy - 2.0);
  ctx.quadraticCurveTo(gx + 1.5, gy - 3.6, gx + 2.4, gy - 3.1);
  ctx.stroke();

  // Crackling lit fuse spark (glows brightly at night!)
  const sparkX = gx + 2.5;
  const sparkY = gy - 3.1;
  const flicker = 0.75 + 0.25 * Math.sin(timeSec * 28.0);
  const glowR = (3.4 + nightAlpha * 5.2) * flicker;
  drawRadialGlow(
    ctx,
    sparkX,
    sparkY,
    glowR,
    `rgba(254,240,138,${(0.85 * flicker).toFixed(3)})`,
    'rgba(249,115,22,0)',
  );
  drawEllipse(ctx, sparkX, sparkY, 1.3 * flicker, 1.3 * flicker, '#fef08a');
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 4; i++) {
    const a = timeSec * 12 + i * (Math.PI * 0.5);
    ctx.beginPath();
    ctx.moveTo(sparkX, sparkY);
    ctx.lineTo(sparkX + Math.cos(a) * 2.5 * flicker, sparkY + Math.sin(a) * 2.5 * flicker);
    ctx.stroke();
  }

  ctx.restore();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 6. ANTI-TANK SQUAD (Modern Bazooka / Rocket Launcher)
// ---------------------------------------------------------------------------

function drawAntiTankSquad(ctx, pose, teamColor, nightAlpha, timeSec) {
  const darkTeam = shadeColor(teamColor, 0.72);

  drawFootDust(ctx, pose, timeSec, -3);
  drawHumanoidLegs(ctx, pose, '#3f4d3a', '#1e293b', '#2d372b');

  ctx.save();
  ctx.translate(-pose.recoilOffset * 1.1, -11.2 + pose.bobY);
  ctx.rotate(pose.torsoLean);

  // Tactical armored flak vest + pouches
  drawRoundRect(ctx, -4.4, -4.4, 8.8, 9.2, 2.0, '#4b5944', '#263022', 0.85);
  // Ballistic chest plate
  drawRoundRect(ctx, -3.2, -3.4, 6.4, 6.2, 1.2, '#334155', '#1e293b', 0.7);
  // Team shoulder patch
  drawRoundRect(ctx, -4.2, -3.6, 2.2, 2.4, 0.6, teamColor, darkTeam, 0.5);
  // Utility belt & spare rocket pouch
  drawRoundRect(ctx, -4.5, 2.0, 9.0, 1.7, 0.5, '#1e293b');
  drawRoundRect(ctx, -3.8, 1.8, 2.0, 2.4, 0.5, '#5c4d35');
  drawRoundRect(ctx, 1.6, 1.8, 2.0, 2.4, 0.5, '#5c4d35');

  // Head + modern combat helmet with goggles
  drawEllipse(ctx, 0.3, -7.2, 2.9, 3.0, '#e8b691', '#7c5338', 0.6);
  ctx.beginPath();
  ctx.arc(0.1, -8.1, 3.5, Math.PI * 0.92, Math.PI * 0.08);
  ctx.lineTo(3.4, -7.2);
  ctx.lineTo(-3.6, -6.9);
  ctx.closePath();
  ctx.fillStyle = '#3f4d3a';
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Tactical goggles on helmet brow
  drawRoundRect(ctx, 0.6, -9.2, 2.9, 1.5, 0.5, '#0f172a', '#94a3b8', 0.5);
  if (nightAlpha > 0.15) {
    drawEllipse(ctx, 2.2, -8.5, 1.1, 0.6, `rgba(56,189,248,${(0.75 * nightAlpha).toFixed(3)})`);
  }

  // Shoulder-mounted bazooka / rocket launcher tube
  const firePhase = pose.isAttack ? pose.attackPhase : 0;
  const firing = pose.isAttack && firePhase > 0.35 && firePhase < 0.88;
  const tubeAngle = pose.isAttack ? -0.08 - pose.recoilOffset * 0.05 : -0.14;

  ctx.save();
  ctx.translate(0.5, -4.4);
  ctx.rotate(tubeAngle);

  // Supporting arms
  drawCapsule(ctx, -1.2, 2.2, 1.6, 0.8, 2.1, '#4b5944');
  drawCapsule(ctx, 2.6, 2.0, 5.2, 0.8, 2.0, '#4b5944');

  // Launcher main olive-drab steel tube
  drawRoundRect(ctx, -11.5, -1.7, 23.0, 3.4, 0.9, '#4d5d42', '#1e293b', 0.8);
  // Team ID stripe around tube
  ctx.fillStyle = teamColor;
  ctx.fillRect(3.2, -1.6, 2.4, 3.2);
  // Flared rear exhaust venturi cone
  ctx.beginPath();
  ctx.moveTo(-11.2, -1.6);
  ctx.lineTo(-14.2, -2.8);
  ctx.lineTo(-14.2, 2.8);
  ctx.lineTo(-11.2, 1.6);
  ctx.closePath();
  ctx.fillStyle = '#334155';
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  // Optical sight mount
  drawRoundRect(ctx, 1.0, -3.5, 3.6, 1.8, 0.5, '#1e293b', '#64748b', 0.5);
  if (nightAlpha > 0.15) {
    drawEllipse(ctx, 4.4, -2.6, 0.8, 0.8, `rgba(34,197,94,${(0.85 * nightAlpha).toFixed(3)})`);
  }

  // Warhead nose protruding from front (when not just fired)
  if (!firing || firePhase < 0.45) {
    ctx.beginPath();
    ctx.moveTo(11.4, -1.5);
    ctx.lineTo(14.8, 0);
    ctx.lineTo(11.4, 1.5);
    ctx.closePath();
    ctx.fillStyle = '#65a30d';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }

  // Fiery backblast cone & exhaust smoke on attack
  if (firing) {
    const f = Math.sin(((firePhase - 0.35) / 0.53) * Math.PI);
    // Expanding grey exhaust smoke puffs behind launcher
    for (let i = 0; i < 3; i++) {
      const dist = 16.0 + i * 4.5 + (firePhase - 0.35) * 14.0;
      const rad = 2.6 + i * 1.4;
      drawEllipse(ctx, -dist, (i - 1) * 1.4, rad, rad * 0.78, `rgba(148,163,184,${(0.42 * f).toFixed(3)})`);
    }
    // Bright fiery backblast cone
    ctx.beginPath();
    ctx.moveTo(-14.2, -1.6);
    ctx.lineTo(-24.5 - f * 5.0, -5.2 * f);
    ctx.lineTo(-22.0 - f * 3.0, 0);
    ctx.lineTo(-24.5 - f * 5.0, 5.2 * f);
    ctx.lineTo(-14.2, 1.6);
    ctx.closePath();
    ctx.fillStyle = `rgba(249,115,22,${(0.88 * f).toFixed(3)})`;
    ctx.fill();
    // Hot yellow-white core
    ctx.beginPath();
    ctx.moveTo(-14.2, -1.0);
    ctx.lineTo(-20.0 - f * 2.5, -2.4 * f);
    ctx.lineTo(-20.0 - f * 2.5, 2.4 * f);
    ctx.lineTo(-14.2, 1.0);
    ctx.closePath();
    ctx.fillStyle = `rgba(254,249,195,${(0.95 * f).toFixed(3)})`;
    ctx.fill();

    // Forward muzzle ignition flash
    drawRadialGlow(
      ctx,
      12.8,
      0,
      6.2 * f,
      `rgba(254,240,138,${(0.9 * f).toFixed(3)})`,
      'rgba(249,115,22,0)',
    );
  }

  ctx.restore();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 7. MONK (Priest / Monk)
// ---------------------------------------------------------------------------

function drawMonk(ctx, pose, teamColor, nightAlpha, timeSec) {
  const darkTeam = shadeColor(teamColor, 0.65);
  const lightTeam = shadeColor(teamColor, 1.25);
  const isCasting = pose.isAttack || pose.isHeal;

  drawFootDust(ctx, pose, timeSec, -2.5);

  // Subtle sandals peeking below robe
  const step = Math.sin(pose.leftLeg) * 2.2;
  drawEllipse(ctx, -1.5 + step, -0.5, 1.9, 0.9, '#5c3d28');
  drawEllipse(ctx, 1.5 - step, -0.5, 1.9, 0.9, '#5c3d28');

  ctx.save();
  ctx.translate(0, -10.8 + pose.bobY);

  // Flowing hooded robe in teamColor
  ctx.beginPath();
  ctx.moveTo(-3.4, -4.6);
  ctx.lineTo(-5.8, 10.4);
  ctx.quadraticCurveTo(0, 11.4, 5.8, 10.4);
  ctx.lineTo(3.4, -4.6);
  ctx.closePath();
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.strokeStyle = darkTeam;
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Gold embroidered hem & vertical stole
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-5.4, 9.6);
  ctx.quadraticCurveTo(0, 10.5, 5.4, 9.6);
  ctx.stroke();
  drawRoundRect(ctx, -1.1, -3.8, 2.2, 12.8, 0.5, '#eab308', '#a16207', 0.4);
  // Rope cord sash
  drawCapsule(ctx, -3.8, 1.4, 3.8, 1.4, 1.3, '#fef08a');

  // Hooded head
  ctx.beginPath();
  ctx.arc(0, -7.8, 3.8, Math.PI * 0.85, Math.PI * 0.15);
  ctx.lineTo(4.0, -4.4);
  ctx.lineTo(-4.0, -4.4);
  ctx.closePath();
  ctx.fillStyle = darkTeam;
  ctx.fill();
  ctx.strokeStyle = lightTeam;
  ctx.lineWidth = 0.7;
  ctx.stroke();
  // Inner face under hood
  drawEllipse(ctx, 0.9, -7.0, 2.1, 2.4, '#eab88f');

  // Ornate golden staff (raised high when healing/attacking)
  const liftY = isCasting ? -5.8 - Math.sin(pose.attackPhase * Math.PI) * 2.2 : 0;
  const staffTilt = isCasting ? 0.08 : 0.14 + pose.rightArm * 0.12;

  ctx.save();
  ctx.translate(4.6, liftY);
  ctx.rotate(staffTilt);

  // Robed arm holding staff
  drawCapsule(ctx, -2.8, -1.2 - liftY * 0.4, 0, -1.0, 2.4, teamColor);

  // Golden staff shaft
  drawCapsule(ctx, 0, 10.2, 0, -10.8, 1.5, '#ca8a04');
  // Ornate sunburst / reliquary finial
  const finY = -12.6;
  drawEllipse(ctx, 0, finY, 2.8, 2.8, '#fde047', '#a16207', 0.8);
  drawEllipse(ctx, 0, finY, 1.3, 1.3, '#fefce8');
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(0, finY - 4.2);
  ctx.lineTo(0, finY + 4.2);
  ctx.moveTo(-4.0, finY);
  ctx.lineTo(4.0, finY);
  ctx.stroke();

  // Night staff radiance even at rest
  if (nightAlpha > 0.15) {
    drawRadialGlow(
      ctx,
      0,
      finY,
      8.5 * nightAlpha + (isCasting ? 6.0 : 0),
      `rgba(254,240,138,${(0.65 * nightAlpha).toFixed(3)})`,
      'rgba(250,204,21,0)',
    );
  }

  // Expanding radiant golden aura rings & floating healing sparkles on heal/attack
  if (isCasting) {
    const pulse = (timeSec * 1.9 + pose.attackPhase) % 1;
    const ring1 = 5.5 + pulse * 13.5;
    const ring2 = 5.5 + ((pulse + 0.5) % 1) * 13.5;
    const a1 = (1 - pulse) * (0.72 + nightAlpha * 0.25);
    const a2 = (1 - ((pulse + 0.5) % 1)) * (0.72 + nightAlpha * 0.25);

    drawRadialGlow(ctx, 0, finY, 12.0, 'rgba(254,249,195,0.55)', 'rgba(250,204,21,0)');

    ctx.strokeStyle = `rgba(253,224,71,${clamp(a1, 0, 1).toFixed(3)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, finY, ring1, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(254,249,195,${clamp(a2, 0, 1).toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, finY, ring2, 0, Math.PI * 2);
    ctx.stroke();

    // Floating healing sparkles
    for (let i = 0; i < 5; i++) {
      const ang = timeSec * 2.6 + i * ((Math.PI * 2) / 5);
      const sx = Math.cos(ang) * (6.5 + (i % 2) * 3.5);
      const sy = finY + Math.sin(ang) * 4.5 - ((timeSec * 8 + i * 3) % 7);
      const sa = 0.65 + 0.35 * Math.sin(timeSec * 9 + i);
      ctx.fillStyle = `rgba(254,249,195,${clamp(sa, 0, 1).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 1.8);
      ctx.lineTo(sx + 1.4, sy);
      ctx.lineTo(sx, sy + 1.8);
      ctx.lineTo(sx - 1.4, sy);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.restore();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 8. TRADE CART (Trotting Draft Horse + 2-Wheeled Merchant Wagon + Lantern)
// ---------------------------------------------------------------------------

function drawSpokedWheel(ctx, cx, cy, r, angle) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  // Iron tire + wooden rim
  drawEllipse(ctx, 0, 0, r, r, null, '#475569', 1.7);
  drawEllipse(ctx, 0, 0, r - 1.0, r - 1.0, null, '#784c2a', 1.3);
  // 6 wooden spokes
  ctx.strokeStyle = '#9a6b3e';
  ctx.lineWidth = 1.0;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * (r - 1.2), Math.sin(a) * (r - 1.2));
    ctx.stroke();
  }
  drawEllipse(ctx, 0, 0, 1.4, 1.4, '#5c3d28', '#eab308', 0.5);
  ctx.restore();
}

function drawTradeCart(ctx, pose, teamColor, nightAlpha, timeSec) {
  const darkTeam = shadeColor(teamColor, 0.72);
  const lightTeam = shadeColor(teamColor, 1.25);

  drawFootDust(ctx, pose, timeSec, -15);
  drawFootDust(ctx, pose, timeSec + 0.3, 6);

  // --- A. Trotting Draft Horse (front, right side x = +6..+18) ---
  ctx.save();
  ctx.translate(10.5, -7.2 + pose.horseBobY);

  const stride = pose.horseStride;
  const fl = stride * 3.4;
  const fr = -stride * 3.4;
  const bl = -stride * 3.2;
  const br = stride * 3.2;

  // Rear legs (darker)
  drawCapsule(ctx, -4.6, 1.8, -5.2 + bl, 7.2, 2.0, '#5c3d28');
  drawCapsule(ctx, 3.8, 1.8, 4.4 + fl, 7.2, 2.0, '#5c3d28');
  // Front legs
  drawCapsule(ctx, -3.4, 2.0, -3.8 + br, 7.4, 2.1, '#85583a');
  drawCapsule(ctx, 4.8, 2.0, 5.2 + fr, 7.4, 2.1, '#85583a');

  // Flowing tail
  const tailWave = Math.sin(timeSec * 6.0) * 1.4;
  ctx.strokeStyle = '#291a0e';
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-6.2, -0.5);
  ctx.quadraticCurveTo(-8.8, 1.5 + tailWave, -8.0, 4.5 + tailWave);
  ctx.stroke();

  // Sturdy draft horse barrel body
  drawEllipse(ctx, 0, 0, 7.0, 3.8, '#85583a', '#4a2e1b', 0.85);
  // Leather draft collar & team-colored harness strap
  drawCapsule(ctx, 4.6, -2.8, 5.4, 2.2, 2.2, '#451a03');
  drawCapsule(ctx, -1.0, -3.4, -1.0, 3.2, 1.6, teamColor);

  // Neck & head
  drawCapsule(ctx, 4.8, -1.8, 7.6, -5.8, 3.4, '#85583a');
  // Flowing mane
  ctx.strokeStyle = '#291a0e';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(4.0, -3.4);
  ctx.lineTo(6.8, -6.8);
  ctx.stroke();
  // Head & muzzle
  drawEllipse(ctx, 8.8, -5.8, 2.8, 1.8, '#85583a', '#4a2e1b', 0.7);
  drawEllipse(ctx, 10.6, -5.1, 1.2, 1.1, '#5c3d28');
  // Ears
  ctx.fillStyle = '#5c3d28';
  ctx.beginPath();
  ctx.moveTo(7.0, -7.2);
  ctx.lineTo(7.8, -9.2);
  ctx.lineTo(8.6, -7.2);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // Wooden wagon shafts connecting horse collar to cart
  drawCapsule(ctx, -2.0, -6.2 + pose.horseBobY * 0.5, 15.2, -6.8 + pose.horseBobY, 1.3, '#6b4423');

  // --- B. 2-Wheeled Wooden Merchant Wagon (rear, left side x = -17..+1) ---
  ctx.save();
  ctx.translate(-8.2, -6.4 + pose.horseBobY * 0.45);

  // Far wheel (partially behind wagon)
  drawSpokedWheel(ctx, -1.8, 2.2, 4.4, pose.wheelAngle + 0.4);

  // Piled cargo: cloth bales, merchant sacks & gold crates
  // Back cloth bale (team color)
  drawRoundRect(ctx, -7.6, -7.4, 6.2, 4.8, 1.6, teamColor, darkTeam, 0.8);
  drawCapsule(ctx, -5.6, -7.4, -5.6, -2.6, 0.9, '#fef08a');
  // Middle rolled silk bale (crimson/amber)
  drawRoundRect(ctx, -2.4, -8.4, 5.4, 4.4, 1.5, '#d97706', '#78350f', 0.75);
  // Gold-rimmed treasure crate on top
  drawRoundRect(ctx, -5.2, -10.8, 5.6, 4.0, 0.7, '#ca8a04', '#713f12', 0.8);
  drawCapsule(ctx, -5.0, -8.8, 0.2, -8.8, 0.9, '#fef08a');
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(-3.0, -9.6, 1.3, 1.6);
  // Front spice sack
  drawEllipse(ctx, 4.2, -4.6, 2.8, 2.5, '#d6b88d', '#785a3a', 0.75);

  // Wooden wagon bed & sideboard slats
  drawRoundRect(ctx, -8.8, -3.6, 16.4, 5.8, 1.0, '#8c5a2b', '#452b17', 0.9);
  ctx.strokeStyle = '#5c3d28';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-8.6, -1.6);
  ctx.lineTo(7.4, -1.6);
  ctx.moveTo(-8.6, 0.4);
  ctx.lineTo(7.4, 0.4);
  ctx.stroke();
  // Team-colored pennant stripe on wagon side
  drawRoundRect(ctx, -6.2, -2.6, 11.2, 2.0, 0.5, teamColor, lightTeam, 0.5);

  // Front lantern post & warm swinging brass lantern
  drawCapsule(ctx, 6.8, -3.2, 7.6, -9.2, 1.1, '#452b17');
  drawCapsule(ctx, 7.6, -9.2, 9.6, -9.2, 1.0, '#452b17');
  const sway = Math.sin(timeSec * 4.8 + pose.horseStride) * 0.26;
  ctx.save();
  ctx.translate(9.4, -9.0);
  ctx.rotate(sway);
  // Lantern hook & brass cage
  drawCapsule(ctx, 0, 0, 0, 1.4, 0.7, '#94a3b8');
  drawRoundRect(ctx, -1.3, 1.4, 2.6, 3.0, 0.6, '#fde68a', '#92400e', 0.75);
  // Warm glowing flame core & night light pool
  const flameAlpha = 0.55 + nightAlpha * 0.45;
  drawEllipse(ctx, 0, 2.9, 0.9, 1.1, `rgba(254,249,195,${flameAlpha.toFixed(3)})`);
  if (nightAlpha > 0.15) {
    const lanternPulse = 0.9 + 0.1 * Math.sin(timeSec * 11.0);
    drawRadialGlow(
      ctx,
      0,
      3.0,
      12.5 * nightAlpha * lanternPulse,
      `rgba(253,224,71,${(0.65 * nightAlpha).toFixed(3)})`,
      'rgba(251,146,60,0)',
    );
  }
  ctx.restore();

  // Near spoked wheel (foreground)
  drawSpokedWheel(ctx, 0.4, 3.2, 4.9, pose.wheelAngle);

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Public Entry Point
// ---------------------------------------------------------------------------

/**
 * Draw a high-detail 2.5D Age of Empires counter-infantry, grenadier, or
 * support unit at `(opts.x, opts.y)`.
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
 *   animPose?: object | null,
 *   teamColor?: string,
 *   selected?: boolean,
 * }} [opts]
 */
export function drawAoeCounterModel(ctx, unit, opts = {}) {
  if (!ctx) return;

  const x = safeNum(opts?.x, 0);
  const y = safeNum(opts?.y, 0);
  const scale = safeNum(opts?.scale, 1);
  if (!(scale > 0)) return;

  const nightAlpha = clamp(safeNum(opts?.nightAlpha, 0), 0, 1);
  const timeSec = safeNum(opts?.timeSec, 0);
  const teamColor = typeof opts?.teamColor === 'string' && opts.teamColor.length > 0
    ? opts.teamColor
    : '#3b82f6';
  const selected = Boolean(opts?.selected || unit?.selected);

  const typeId = unit?.typeId || unit?.type || unit?.id || 'pikeman';
  const pose = resolvePose(unit, opts?.animPose || null, timeSec);
  if (pose.alpha <= 0.01) return;

  const isCart = typeId === 'trade_cart';
  const shadowRx = isCart ? 18.5 : 8.2;
  const shadowRy = isCart ? 7.2 : 3.6;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha = clamp(safeNum(ctx.globalAlpha, 1) * pose.alpha, 0, 1);

  // 1. Soft contact shadow
  drawEllipse(ctx, 0, 1.2, shadowRx, shadowRy, 'rgba(15,23,42,0.34)');

  // 2. Optional selection ring
  if (selected) {
    const pulse = 1 + Math.sin(timeSec * 5.0) * 0.06;
    drawEllipse(
      ctx,
      0,
      1.0,
      (shadowRx + 3.0) * pulse,
      (shadowRy + 1.6) * pulse,
      'rgba(16,185,129,0.16)',
      '#34d399',
      1.4,
    );
    drawEllipse(
      ctx,
      0,
      1.0,
      (shadowRx + 1.5) * pulse,
      (shadowRy + 0.9) * pulse,
      null,
      '#facc15',
      0.75,
    );
  }

  // 3. Directional facing + death collapse
  ctx.save();
  ctx.scale(pose.facing, 1);
  if (pose.collapseAngle > 0) {
    ctx.rotate(pose.collapseAngle);
  }

  switch (typeId) {
    case 'pikeman':
      drawPikeman(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'champion':
      drawChampion(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'skirmisher':
      drawSkirmisher(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'crossbowman':
      drawCrossbowman(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'grenadier':
      drawGrenadier(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'anti_tank_squad':
      drawAntiTankSquad(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'monk':
      drawMonk(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'trade_cart':
      drawTradeCart(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    default:
      drawPikeman(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
  }

  ctx.restore(); // facing group

  // 4. Compact health bar when damaged or selected
  const hasHp = Number.isFinite(unit?.hp) && Number.isFinite(unit?.maxHp) && unit.maxHp > 0;
  if (hasHp && !pose.isDead && (selected || unit.hp < unit.maxHp)) {
    const ratio = clamp(unit.hp / unit.maxHp, 0, 1);
    const barW = isCart ? 26 : 16;
    const barY = isCart ? -22 : -27;
    ctx.fillStyle = 'rgba(15,23,42,0.82)';
    ctx.fillRect(-barW * 0.5 - 0.8, barY - 0.8, barW + 1.6, 3.8);
    ctx.fillStyle = ratio > 0.55 ? '#22c55e' : ratio > 0.25 ? '#eab308' : '#ef4444';
    ctx.fillRect(-barW * 0.5, barY, barW * ratio, 2.2);
  }

  ctx.restore();
}

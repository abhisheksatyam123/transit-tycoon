/**
 * Classic Age of Empires Heavy & Exotic Mounted 2.5D Models & Animations.
 *
 * Pure Canvas 2D procedural unit renderer (ZERO DOM, ZERO raster assets,
 * zero circular dependencies). Renders 5 iconic AoE mounted units with
 * directional facing, articulated galloping/stomping legs, dust puffs,
 * attack animations, and night emissives:
 *   - hussar: Winged Hussar light cavalry with feathered back-wings & saber slash
 *   - paladin: Gold-trimmed barded destrier, plumed helm, heraldic shield & radiant charge
 *   - camel_rider: Articulated dromedary camel with turbaned rider & scimitar/lance thrust
 *   - camel_archer: Dromedary camel with leaning rider drawing a composite bow & quiver
 *   - war_elephant: Massive armored war elephant, stomping legs, flapping ears, brass-tipped
 *     ivory tusks, swinging trunk, wooden howdah tower with archer/mahout & night war-torch
 */

const TWO_PI = Math.PI * 2;

/**
 * Supported Age of Empires heavy & exotic mounted unit types.
 * @type {ReadonlyArray<string>}
 */
export const AOE_MOUNTED_MODEL_TYPES = Object.freeze([
  'hussar',
  'paladin',
  'camel_rider',
  'camel_archer',
  'war_elephant',
]);

/* -------------------------------------------------------------------------- */
/* Numeric, Color & Primitive Helpers                                         */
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

function drawEllipse(ctx, cx, cy, rx, ry, fill, stroke = null, lineWidth = 1) {
  ctx.beginPath();
  ctx.ellipse(
    safeNum(cx),
    safeNum(cy),
    Math.max(0.1, safeNum(rx, 1)),
    Math.max(0.1, safeNum(ry, 1)),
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

function drawCapsule(ctx, x1, y1, x2, y2, width, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.2, safeNum(width, 1));
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(safeNum(x1), safeNum(y1));
  ctx.lineTo(safeNum(x2), safeNum(y2));
  ctx.stroke();
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Animation Pose Resolution                                                  */
/* -------------------------------------------------------------------------- */

function resolvePose(unit, animPose, timeSec) {
  const action = animPose?.action || unit?.action || 'idle';
  const isWalk = action === 'walk' || action === 'move' || action === 'charge';
  const isAttack = action === 'attack';
  const isDead = action === 'dead';

  const gallopCycle = timeSec * 10.5;
  const stompCycle = timeSec * 5.2;
  const atkPhase = ((timeSec * 2.4) % 1 + 1) % 1;

  const stride = animPose && Number.isFinite(animPose.horseStride)
    ? animPose.horseStride
    : isWalk
      ? gallopCycle
      : Math.sin(timeSec * 1.8) * 0.12;

  const bobY = animPose && Number.isFinite(animPose.horseBobY)
    ? animPose.horseBobY
    : isWalk
      ? -Math.abs(Math.sin(gallopCycle)) * 2.1
      : Math.sin(timeSec * 2.1) * 0.35;

  const weaponAngle = animPose && Number.isFinite(animPose.weaponAngle)
    ? animPose.weaponAngle
    : isAttack
      ? Math.sin(atkPhase * TWO_PI) * 1.25 - 0.3
      : -0.12;

  const weaponThrust = animPose && Number.isFinite(animPose.weaponThrust)
    ? animPose.weaponThrust
    : isAttack
      ? Math.max(0, Math.sin(atkPhase * Math.PI))
      : 0;

  const drawPull = animPose && Number.isFinite(animPose.drawPull)
    ? animPose.drawPull
    : isAttack
      ? Math.max(0, Math.sin(atkPhase * Math.PI))
      : 0.22;

  const rawFacing = animPose && Number.isFinite(animPose.facing)
    ? animPose.facing
    : safeNum(unit?.facingX, 1);
  const facing = rawFacing < 0 ? -1 : 1;

  const collapseAngle = animPose && Number.isFinite(animPose.collapseAngle)
    ? animPose.collapseAngle
    : isDead
      ? Math.PI * 0.44
      : 0;

  return {
    action,
    isWalk,
    isAttack,
    isDead,
    stride,
    stompCycle,
    bobY,
    atkPhase,
    weaponAngle,
    weaponThrust,
    drawPull,
    facing,
    collapseAngle,
  };
}

/* -------------------------------------------------------------------------- */
/* Shared Ground FX (Shadow, Selection Ring, Dust Puffs)                      */
/* -------------------------------------------------------------------------- */

function drawContactShadow(ctx, rx, ry, selected, teamColor) {
  ctx.save();
  if (selected) {
    drawEllipse(ctx, 0, 1.2, rx + 2.8, ry + 1.4, null, '#4ade80', 1.6);
    drawEllipse(ctx, 0, 1.2, rx + 1.2, ry + 0.5, null, teamColor, 0.9);
  }
  drawEllipse(ctx, 0.5, 1.5, rx, ry, 'rgba(15, 23, 42, 0.36)');
  ctx.restore();
}

function drawDustPuffs(ctx, active, timeSec, spreadX, puffScale = 1) {
  if (!active) return;
  ctx.save();
  for (let i = 0; i < 3; i++) {
    const p = ((timeSec * 2.4 + i * 0.33) % 1 + 1) % 1;
    const dx = -spreadX * (0.5 + p * 0.95);
    const dy = -p * 3.8 * puffScale;
    const r = (1.3 + p * 2.6) * puffScale;
    const alpha = (1 - p) * 0.34;
    ctx.fillStyle = `rgba(214, 199, 174, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(dx, dy, Math.max(0.2, r), 0, TWO_PI);
    ctx.fill();
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Articulated Quadruped Mount Builders (Horse & Dromedary Camel)             */
/* -------------------------------------------------------------------------- */

function drawHorseMount(ctx, pose, opts) {
  const { coatColor, darkCoat, maneColor, barding, teamColor, goldTrim } = opts;
  const bob = pose.bobY;
  const s = pose.stride;

  const legAmp = pose.isWalk ? 4.8 : 0.6;
  const fL = Math.sin(s) * legAmp;
  const fR = Math.sin(s + Math.PI * 0.85) * legAmp;
  const bL = Math.sin(s + Math.PI * 1.15) * legAmp;
  const bR = Math.sin(s + Math.PI * 0.25) * legAmp;

  // Far-side legs
  drawCapsule(ctx, -6.2, -9.2 + bob, -7.2 + bR * 0.6, -4.6 + bob * 0.4, 2.2, darkCoat);
  drawCapsule(ctx, -7.2 + bR * 0.6, -4.6 + bob * 0.4, -6.4 + bR, -0.4, 1.8, darkCoat);
  drawCapsule(ctx, 5.4, -9.2 + bob, 6.2 + fR * 0.6, -4.6 + bob * 0.4, 2.1, darkCoat);
  drawCapsule(ctx, 6.2 + fR * 0.6, -4.6 + bob * 0.4, 6.8 + fR, -0.4, 1.7, darkCoat);

  // Flowing tail
  ctx.save();
  ctx.strokeStyle = maneColor;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  const tailWave = Math.sin(s * 1.1) * (pose.isWalk ? 2.4 : 0.7);
  ctx.beginPath();
  ctx.moveTo(-8.4, -11.6 + bob);
  ctx.quadraticCurveTo(-12.2, -10.5 + bob + tailWave * 0.4, -13.6, -6.8 + bob + tailWave);
  ctx.stroke();
  ctx.restore();

  // Barrel torso
  drawEllipse(ctx, -0.4, -11.4 + bob, 8.8, 4.4, coatColor, '#1e1b18', 0.85);
  // Subtle dorsal highlight
  drawEllipse(ctx, -0.2, -13.2 + bob, 6.4, 1.6, shadeColor(coatColor, 1.16));

  // Caparison / Steel Barding for Paladin or Saddle Cloth for Hussar
  if (barding) {
    // Flowing team caparison draping over flanks
    ctx.save();
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = goldTrim;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(-8.6, -13.6 + bob);
    ctx.lineTo(7.8, -13.6 + bob);
    ctx.lineTo(8.8, -5.8 + bob);
    ctx.lineTo(3.2, -7.2 + bob);
    ctx.lineTo(-1.0, -5.6 + bob);
    ctx.lineTo(-5.2, -7.2 + bob);
    ctx.lineTo(-9.4, -5.8 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Steel breastplate & crupper plates
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.ellipse(6.5, -11.4 + bob, 3.2, 3.8, -0.2, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-6.8, -11.4 + bob, 3.0, 3.6, 0.15, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else {
    // Light cavalry saddle blanket
    ctx.save();
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = goldTrim;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-4.8, -14.8 + bob);
    ctx.lineTo(3.6, -14.8 + bob);
    ctx.lineTo(4.2, -9.2 + bob);
    ctx.lineTo(-5.2, -9.2 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Near-side legs
  drawCapsule(ctx, -5.2, -8.8 + bob, -6.2 + bL * 0.6, -4.4 + bob * 0.4, 2.3, coatColor);
  drawCapsule(ctx, -6.2 + bL * 0.6, -4.4 + bob * 0.4, -5.4 + bL, -0.2, 1.9, coatColor);
  drawCapsule(ctx, 6.2, -8.8 + bob, 7.2 + fL * 0.6, -4.4 + bob * 0.4, 2.2, coatColor);
  drawCapsule(ctx, 7.2 + fL * 0.6, -4.4 + bob * 0.4, 7.8 + fL, -0.2, 1.8, coatColor);

  // Hooves
  ctx.fillStyle = '#1c1917';
  ctx.fillRect(-6.5 + bL, -0.9, 2.0, 1.1);
  ctx.fillRect(6.9 + fL, -0.9, 2.0, 1.1);

  // Arched neck & head
  const headNod = Math.sin(s) * (pose.isWalk ? 1.1 : 0.35);
  ctx.save();
  ctx.fillStyle = coatColor;
  ctx.strokeStyle = '#1e1b18';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(4.8, -13.6 + bob);
  ctx.quadraticCurveTo(8.4, -18.5 + bob, 10.6, -19.8 + bob + headNod);
  ctx.lineTo(13.6, -16.8 + bob + headNod);
  ctx.lineTo(12.2, -15.2 + bob + headNod);
  ctx.lineTo(9.4, -16.2 + bob + headNod * 0.5);
  ctx.lineTo(7.8, -10.8 + bob);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Mane along crest
  ctx.strokeStyle = maneColor;
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(5.2, -14.2 + bob);
  ctx.quadraticCurveTo(7.4, -18.2 + bob, 9.8, -20.2 + bob + headNod);
  ctx.stroke();

  // Steel chanfron on Paladin horse head
  if (barding) {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(10.4, -19.6 + bob + headNod);
    ctx.lineTo(13.2, -16.8 + bob + headNod);
    ctx.stroke();
    ctx.fillStyle = goldTrim;
    ctx.beginPath();
    ctx.arc(10.8, -19.4 + bob + headNod, 1.0, 0, TWO_PI);
    ctx.fill();
  }
  ctx.restore();
}

function drawCamelMount(ctx, pose, teamColor) {
  const sandCoat = '#d4a36a';
  const darkSand = '#a67744';
  const lightSand = '#e5bc88';
  const bob = pose.bobY * 0.85;
  const s = pose.stride * 0.88;

  const legAmp = pose.isWalk ? 4.4 : 0.5;
  // Camels pace (ipsilateral leg gait)
  const fL = Math.sin(s) * legAmp;
  const bL = Math.sin(s + 0.35) * legAmp;
  const fR = Math.sin(s + Math.PI) * legAmp;
  const bR = Math.sin(s + Math.PI + 0.35) * legAmp;

  // Far-side long jointed legs
  drawCapsule(ctx, -5.6, -10.5 + bob, -6.2 + bR * 0.5, -5.0 + bob * 0.3, 2.0, darkSand);
  drawCapsule(ctx, -6.2 + bR * 0.5, -5.0 + bob * 0.3, -5.8 + bR, -0.4, 1.6, darkSand);
  drawCapsule(ctx, 5.2, -10.5 + bob, 5.8 + fR * 0.5, -5.0 + bob * 0.3, 2.0, darkSand);
  drawCapsule(ctx, 5.8 + fR * 0.5, -5.0 + bob * 0.3, 6.2 + fR, -0.4, 1.6, darkSand);

  // Tufted camel tail
  drawCapsule(ctx, -8.2, -12.6 + bob, -10.4, -9.2 + bob, 1.2, darkSand);

  // Distinct camel torso + prominent single dromedary hump
  drawEllipse(ctx, -0.4, -12.4 + bob, 8.4, 4.2, sandCoat, '#5c3d22', 0.85);
  ctx.save();
  ctx.fillStyle = sandCoat;
  ctx.strokeStyle = '#5c3d22';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-5.8, -14.6 + bob);
  ctx.quadraticCurveTo(-0.5, -22.2 + bob, 4.6, -14.6 + bob);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Patterned desert saddle blanket over hump
  ctx.fillStyle = teamColor;
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-5.2, -15.2 + bob);
  ctx.quadraticCurveTo(-0.5, -20.8 + bob, 4.2, -15.2 + bob);
  ctx.lineTo(4.6, -10.6 + bob);
  ctx.lineTo(-5.6, -10.6 + bob);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Near-side long jointed legs & padded desert feet
  drawCapsule(ctx, -4.6, -10.2 + bob, -5.2 + bL * 0.5, -4.8 + bob * 0.3, 2.1, sandCoat);
  drawCapsule(ctx, -5.2 + bL * 0.5, -4.8 + bob * 0.3, -4.8 + bL, -0.3, 1.7, lightSand);
  drawCapsule(ctx, 6.0, -10.2 + bob, 6.6 + fL * 0.5, -4.8 + bob * 0.3, 2.1, sandCoat);
  drawCapsule(ctx, 6.6 + fL * 0.5, -4.8 + bob * 0.3, 7.0 + fL, -0.3, 1.7, lightSand);

  drawEllipse(ctx, -4.6 + bL, -0.3, 1.6, 0.7, '#78502b');
  drawEllipse(ctx, 7.2 + fL, -0.3, 1.6, 0.7, '#78502b');

  // Iconic long S-curved camel neck & lifted muzzle
  const sway = Math.sin(s) * (pose.isWalk ? 1.2 : 0.35);
  ctx.save();
  ctx.strokeStyle = sandCoat;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(6.4, -12.6 + bob);
  ctx.bezierCurveTo(10.8, -11.4 + bob, 10.6, -18.8 + bob, 12.6, -21.2 + bob + sway);
  ctx.stroke();

  // Camel head & snout
  drawEllipse(ctx, 14.2, -21.0 + bob + sway, 2.6, 1.45, lightSand, '#5c3d22', 0.75);
  // Small ear & dark eye
  drawEllipse(ctx, 12.2, -22.5 + bob + sway, 0.7, 0.9, darkSand);
  ctx.fillStyle = '#1c1917';
  ctx.beginPath();
  ctx.arc(14.5, -21.4 + bob + sway, 0.55, 0, TWO_PI);
  ctx.fill();
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Individual AoE Mounted Unit Renderers                                      */
/* -------------------------------------------------------------------------- */

/**
 * 1. HUSSAR: Fast light cavalry with iconic feathered winged-hussar back-wings & saber slash.
 */
function drawHussar(ctx, pose, teamColor, timeSec) {
  drawDustPuffs(ctx, pose.isWalk || pose.isAttack, timeSec, 11, 0.95);

  drawHorseMount(ctx, pose, {
    coatColor: '#8b4513',
    darkCoat: '#5c2c0c',
    maneColor: '#1c1917',
    barding: false,
    teamColor,
    goldTrim: '#f59e0b',
  });

  const bob = pose.bobY;
  const wingSway = Math.sin(pose.stride * 0.9) * (pose.isWalk ? 0.08 : 0.02);

  // Iconic twin curved feathered Winged-Hussar back-wings
  ctx.save();
  ctx.translate(-3.4, -18.5 + bob);
  ctx.rotate(-0.22 + wingSway);
  for (const offset of [-1.4, 0.6]) {
    ctx.save();
    ctx.translate(offset, 0);
    // Curved dark wooden wing frame
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.quadraticCurveTo(-5.8, -5.5, -2.5, -14.2);
    ctx.stroke();

    // Fanned white/cream ostrich feathers
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.15;
    for (let f = 0; f < 6; f++) {
      const t = f / 5;
      const bx = -1.2 - t * 3.0;
      const by = 0.5 - t * 13.0;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - 4.4 - t * 1.4, by - 1.4 - t * 1.6);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();

  // Rider torso (steel cuirass + team sash)
  drawEllipse(ctx, -0.8, -19.2 + bob, 3.0, 4.0, '#94a3b8', '#1e293b', 0.8);
  ctx.fillStyle = teamColor;
  ctx.fillRect(-3.4, -19.5 + bob, 5.2, 2.2);

  // Steel lobster-tail helmet & head
  drawEllipse(ctx, -0.3, -24.4 + bob, 2.2, 2.2, '#f1c27d', '#1e293b', 0.6);
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.arc(-0.3, -25.0 + bob, 2.4, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = teamColor;
  ctx.fillRect(-1.8, -27.8 + bob, 2.2, 1.3);

  // Curved cavalry saber + metallic slash arc on attack
  ctx.save();
  ctx.translate(1.4, -20.2 + bob);
  ctx.rotate(pose.weaponAngle);
  // Arm
  drawCapsule(ctx, 0, 0, 3.8, -1.6, 1.8, teamColor);
  // Curved steel saber blade
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(3.8, -1.6);
  ctx.quadraticCurveTo(9.2, -5.4, 13.4, -2.0);
  ctx.stroke();
  // Brass handguard
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(3.9, -1.6, 1.1, 0, TWO_PI);
  ctx.fill();
  ctx.restore();

  // Metallic slash arc VFX during attack peak
  if (pose.isAttack && pose.atkPhase > 0.22 && pose.atkPhase < 0.72) {
    const arcAlpha = Math.sin(((pose.atkPhase - 0.22) / 0.5) * Math.PI) * 0.85;
    ctx.save();
    ctx.strokeStyle = `rgba(226, 232, 240, ${arcAlpha.toFixed(3)})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(4.5, -19.5 + bob, 12.2, -1.25, 0.55);
    ctx.stroke();
    ctx.strokeStyle = `rgba(253, 224, 71, ${(arcAlpha * 0.65).toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(4.5, -19.5 + bob, 13.4, -1.1, 0.4);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * 2. PALADIN: Gold-trimmed steel barded destrier, crested plumed helm, heraldic shield & radiant lance/sword.
 */
function drawPaladin(ctx, pose, teamColor, nightAlpha, timeSec) {
  drawDustPuffs(ctx, pose.isWalk || pose.isAttack, timeSec, 12, 1.1);

  drawHorseMount(ctx, pose, {
    coatColor: '#e2e8f0',
    darkCoat: '#94a3b8',
    maneColor: '#f8fafc',
    barding: true,
    teamColor,
    goldTrim: '#facc15',
  });

  const bob = pose.bobY;

  // Flowing royal cape behind rider
  ctx.save();
  ctx.fillStyle = shadeColor(teamColor, 0.85);
  const capeWave = Math.sin(pose.stride) * (pose.isWalk ? 2.4 : 0.6);
  ctx.beginPath();
  ctx.moveTo(-2.6, -22.2 + bob);
  ctx.lineTo(-9.8, -16.5 + bob + capeWave);
  ctx.lineTo(-7.2, -13.0 + bob + capeWave * 0.5);
  ctx.lineTo(-1.4, -17.5 + bob);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Heavy gold-trimmed steel plate torso & pauldrons
  drawEllipse(ctx, -0.6, -19.6 + bob, 3.6, 4.4, '#e2e8f0', '#334155', 0.9);
  drawEllipse(ctx, 1.4, -21.8 + bob, 2.0, 1.6, '#cbd5e1', '#facc15', 0.85);
  // Gold breastplate cross
  ctx.fillStyle = '#facc15';
  ctx.fillRect(-1.1, -21.6 + bob, 1.0, 3.8);
  ctx.fillRect(-2.4, -20.2 + bob, 3.6, 0.9);

  // Crested plumed greathelm
  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(-2.6, -27.2 + bob, 4.6, 4.8, 1.4) : ctx.rect(-2.6, -27.2 + bob, 4.6, 4.8);
  ctx.fill();
  ctx.stroke();
  // Gold visor slit
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(-0.8, -25.1 + bob, 2.8, 0.9);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(-0.8, -26.2 + bob, 2.8, 0.7);
  // Flowing crest plume
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-0.8, -27.2 + bob);
  ctx.quadraticCurveTo(-4.8, -31.2 + bob, -7.8, -27.4 + bob + capeWave * 0.4);
  ctx.stroke();

  // Heraldic kite shield on near flank
  ctx.save();
  ctx.translate(-2.4, -18.2 + bob);
  ctx.fillStyle = teamColor;
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-2.6, -3.2);
  ctx.lineTo(2.6, -3.2);
  ctx.lineTo(2.2, 1.0);
  ctx.lineTo(0, 4.2);
  ctx.lineTo(-2.2, 1.0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#facc15';
  ctx.fillRect(-0.45, -2.5, 0.9, 5.4);
  ctx.fillRect(-1.8, -0.9, 3.6, 0.85);
  ctx.restore();

  // Radiant couched lance / heavy broadsword charge
  const thrust = pose.weaponThrust * 5.2;
  ctx.save();
  ctx.translate(2.0 + thrust * 0.4, -19.8 + bob);
  ctx.rotate(pose.isAttack ? -0.06 + pose.weaponAngle * 0.25 : -0.35);

  // Subtle golden radiance aura during attack or at night
  if (pose.isAttack || nightAlpha > 0.2) {
    const glow = pose.isAttack ? 0.48 : 0.24 * nightAlpha;
    ctx.strokeStyle = `rgba(253, 224, 71, ${glow.toFixed(3)})`;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(2, 0);
    ctx.lineTo(18 + thrust, 0);
    ctx.stroke();
  }

  // Gold-striped tournament lance / radiant blade
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(-4.0, 0);
  ctx.lineTo(17.5 + thrust, 0);
  ctx.stroke();

  // Gold vamplate guard & pennon banner
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(2.5, 0, 1.7, 0, TWO_PI);
  ctx.fill();

  ctx.fillStyle = teamColor;
  ctx.beginPath();
  ctx.moveTo(11.5 + thrust * 0.5, 0.6);
  ctx.lineTo(15.5 + thrust * 0.5, 2.2);
  ctx.lineTo(11.2 + thrust * 0.5, 3.6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * 3. CAMEL RIDER: Dromedary camel with turbaned desert warrior thrusting a curved scimitar/lance.
 */
function drawCamelRider(ctx, pose, teamColor, timeSec) {
  drawDustPuffs(ctx, pose.isWalk || pose.isAttack, timeSec, 11, 1.0);
  drawCamelMount(ctx, pose, teamColor);

  const bob = pose.bobY * 0.85;

  // Desert warrior torso in flowing tunic & sash
  drawEllipse(ctx, -0.5, -21.8 + bob, 3.0, 4.1, '#fef3c7', '#78350f', 0.75);
  ctx.fillStyle = teamColor;
  ctx.fillRect(-3.2, -22.2 + bob, 5.4, 2.4);

  // Head + wrapped desert turban with trailing cloth
  drawEllipse(ctx, -0.2, -27.2 + bob, 2.1, 2.1, '#c68642', '#451a03', 0.6);
  drawEllipse(ctx, -0.4, -28.6 + bob, 3.0, 1.9, '#f8fafc', teamColor, 0.9);
  // Turban tail fluttering behind
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-2.8, -28.2 + bob);
  ctx.quadraticCurveTo(-5.8, -27.4 + bob, -7.2, -24.8 + bob + Math.sin(pose.stride) * 0.9);
  ctx.stroke();

  // Round buckler shield
  drawEllipse(ctx, -2.5, -20.8 + bob, 2.4, 2.6, teamColor, '#f59e0b', 0.9);

  // Curved scimitar / desert lance thrust on attack
  const thrust = pose.weaponThrust * 4.5;
  ctx.save();
  ctx.translate(1.8 + thrust * 0.45, -22.2 + bob);
  ctx.rotate(pose.isAttack ? pose.weaponAngle * 0.55 - 0.15 : -0.35);
  drawCapsule(ctx, 0, 0, 3.6, -1.0, 1.7, '#fef3c7');

  // Gleaming curved scimitar blade
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.85;
  ctx.beginPath();
  ctx.moveTo(3.4, -1.0);
  ctx.quadraticCurveTo(9.5, -5.2, 13.8 + thrust * 0.4, -0.4);
  ctx.stroke();
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(2.8, -2.2, 1.1, 2.4);
  ctx.restore();
}

/**
 * 4. CAMEL ARCHER: Dromedary camel with desert rider leaning in saddle drawing composite bow & quiver.
 */
function drawCamelArcher(ctx, pose, teamColor, timeSec) {
  drawDustPuffs(ctx, pose.isWalk, timeSec, 11, 0.95);
  drawCamelMount(ctx, pose, teamColor);

  const bob = pose.bobY * 0.85;
  const pull = clamp(pose.drawPull, 0, 1);

  // Leather quiver with fletched arrows slung behind rider
  ctx.save();
  ctx.translate(-3.8, -21.2 + bob);
  ctx.rotate(-0.42);
  ctx.fillStyle = '#78350f';
  ctx.fillRect(-1.2, -3.4, 2.4, 6.2);
  // Arrow fletchings poking out
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(-1.1, -4.6, 0.8, 1.3);
  ctx.fillRect(0.2, -4.8, 0.8, 1.5);
  ctx.restore();

  // Rider leaning slightly forward in saddle
  ctx.save();
  ctx.translate(-0.5, -21.6 + bob);
  ctx.rotate(pose.isAttack ? 0.14 : 0.04);
  drawEllipse(ctx, 0, 0, 2.8, 3.9, teamColor, '#1e293b', 0.75);
  // Head & desert keffiyeh/turban
  drawEllipse(ctx, 0.4, -5.3, 2.0, 2.0, '#c68642', '#451a03', 0.6);
  drawEllipse(ctx, 0.2, -6.6, 2.8, 1.7, '#fde68a', teamColor, 0.85);

  // Extended bow arm + recurved composite bow
  const bowX = 6.2;
  const bowY = -1.6;
  drawCapsule(ctx, 1.2, -1.5, bowX, bowY, 1.6, '#fef3c7');

  // Recurved bow limbs
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.moveTo(bowX - 1.6, bowY - 5.4);
  ctx.quadraticCurveTo(bowX + 2.2, bowY, bowX - 1.6, bowY + 5.4);
  ctx.stroke();

  // Bowstring pulled back by draw hand
  const drawX = bowX - 1.8 - pull * 3.8;
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(bowX - 1.6, bowY - 5.4);
  ctx.lineTo(drawX, bowY);
  ctx.lineTo(bowX - 1.6, bowY + 5.4);
  ctx.stroke();

  // Nocked arrow with steel tip
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(drawX, bowY);
  ctx.lineTo(bowX + 4.4 - pull * 1.2, bowY);
  ctx.stroke();
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(bowX + 5.6 - pull * 1.2, bowY);
  ctx.lineTo(bowX + 3.8 - pull * 1.2, bowY - 1.1);
  ctx.lineTo(bowX + 3.8 - pull * 1.2, bowY + 1.1);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * 5. WAR ELEPHANT: Massive armored 2.5D war elephant, 4 stomping legs, flapping ears,
 *    brass-tipped curved ivory tusks, animated trunk, wooden howdah tower with archer/mahout
 *    & glowing war-torch at night.
 */
function drawWarElephant(ctx, pose, teamColor, nightAlpha, timeSec) {
  const stomp = pose.isWalk ? pose.stompCycle : timeSec * 1.4;
  const heavyBob = pose.isWalk ? -Math.abs(Math.sin(stomp)) * 1.7 : Math.sin(timeSec * 1.5) * 0.35;
  const hide = '#6b7280';
  const darkHide = '#4b5563';
  const lightHide = '#9ca3af';

  // Heavy stomp dust puffs
  drawDustPuffs(ctx, pose.isWalk || pose.isAttack, timeSec, 15, 1.45);

  // 4 massive stomping columnar legs
  const legLift = pose.isWalk ? 3.2 : 0.3;
  const fl = Math.max(0, Math.sin(stomp)) * legLift;
  const br = Math.max(0, Math.sin(stomp + 0.4)) * legLift;
  const fr = Math.max(0, Math.sin(stomp + Math.PI)) * legLift;
  const bl = Math.max(0, Math.sin(stomp + Math.PI + 0.4)) * legLift;

  // Far-side heavy legs
  drawCapsule(ctx, -8.8, -11.5 + heavyBob, -9.2, -1.2 - br, 5.2, darkHide);
  drawCapsule(ctx, 6.8, -11.5 + heavyBob, 7.2, -1.2 - fr, 5.2, darkHide);

  // Short tasseled elephant tail
  drawCapsule(ctx, -13.2, -14.2 + heavyBob, -16.0, -9.8 + heavyBob, 1.3, darkHide);

  // Massive rounded elephant body
  drawEllipse(ctx, -1.2, -15.4 + heavyBob, 13.4, 8.6, hide, '#1f2937', 1.1);
  drawEllipse(ctx, -1.0, -19.2 + heavyBob, 10.2, 3.6, lightHide);

  // Draped team-colored armored battle cloth with gold fringe
  ctx.save();
  ctx.fillStyle = teamColor;
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(-11.2, -21.2 + heavyBob);
  ctx.lineTo(8.4, -21.2 + heavyBob);
  ctx.lineTo(9.4, -10.2 + heavyBob);
  ctx.lineTo(4.0, -11.8 + heavyBob);
  ctx.lineTo(-1.4, -9.8 + heavyBob);
  ctx.lineTo(-6.8, -11.8 + heavyBob);
  ctx.lineTo(-11.8, -10.2 + heavyBob);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Steel flank armor plates riveted onto battle cloth
  ctx.fillStyle = '#cbd5e1';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.8;
  ctx.fillRect(-7.5, -18.5 + heavyBob, 4.6, 5.2);
  ctx.strokeRect(-7.5, -18.5 + heavyBob, 4.6, 5.2);
  ctx.fillRect(0.5, -18.5 + heavyBob, 4.6, 5.2);
  ctx.strokeRect(0.5, -18.5 + heavyBob, 4.6, 5.2);
  ctx.restore();

  // Near-side massive stomping legs with armored bronze/steel cuffs
  drawCapsule(ctx, -6.8, -10.8 + heavyBob, -7.2, -0.8 - bl, 5.6, hide);
  drawCapsule(ctx, 8.2, -10.8 + heavyBob, 8.6, -0.8 - fl, 5.6, hide);
  ctx.fillStyle = '#d97706';
  ctx.fillRect(-9.8, -5.2 - bl, 5.2, 1.5);
  ctx.fillRect(6.0, -5.2 - fl, 5.2, 1.5);

  // Wooden Battle Howdah Tower strapped atop back
  ctx.save();
  ctx.translate(-2.2, -23.6 + heavyBob);
  // Howdah timber walls & crenellations
  ctx.fillStyle = '#78350f';
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 1.0;
  ctx.fillRect(-6.8, -7.2, 13.6, 7.6);
  ctx.strokeRect(-6.8, -7.2, 13.6, 7.6);
  // Team banner trim on howdah
  ctx.fillStyle = teamColor;
  ctx.fillRect(-6.4, -5.0, 12.8, 2.4);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(-6.4, -7.2, 12.8, 1.0);

  // Corner posts
  ctx.fillStyle = '#451a03';
  ctx.fillRect(-7.2, -9.2, 1.6, 9.6);
  ctx.fillRect(5.6, -9.2, 1.6, 9.6);

  // Howdah Archer inside tower
  drawEllipse(ctx, -1.2, -9.0, 2.1, 2.6, teamColor, '#1e293b', 0.65);
  drawEllipse(ctx, -1.0, -12.4, 1.7, 1.7, '#c68642', '#1e293b', 0.55);
  drawEllipse(ctx, -1.0, -13.4, 2.2, 1.2, '#f8fafc', teamColor, 0.7);
  // Archer bow
  ctx.strokeStyle = '#b45309';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(2.2, -9.4, 3.4, -1.1, 1.1);
  ctx.stroke();

  // Glowing War-Torch on rear howdah post (always visible, bright firelight aura at night!)
  const flicker = 0.8 + 0.2 * Math.sin(timeSec * 14.0);
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-6.4, -9.2);
  ctx.lineTo(-7.2, -13.2);
  ctx.stroke();

  if (nightAlpha > 0.15) {
    const glowIntensity = clamp((nightAlpha - 0.15) / 0.85, 0, 1) * flicker;
    const grad = ctx.createRadialGradient(-7.2, -14.2, 0.6, -7.2, -14.2, 16);
    grad.addColorStop(0, `rgba(253, 224, 71, ${(0.85 * glowIntensity).toFixed(3)})`);
    grad.addColorStop(0.45, `rgba(249, 115, 22, ${(0.42 * glowIntensity).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(-7.2, -14.2, 16, 0, TWO_PI);
    ctx.fill();
  }
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.arc(-7.2, -14.0, 1.7 * flicker, 0, TWO_PI);
  ctx.fill();
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(-7.2, -14.2, 0.95 * flicker, 0, TWO_PI);
  ctx.fill();
  ctx.restore();

  // Mahout driver seated on elephant neck
  drawEllipse(ctx, 7.6, -23.6 + heavyBob, 2.0, 2.5, shadeColor(teamColor, 0.9), '#1e293b', 0.65);
  drawEllipse(ctx, 7.8, -26.8 + heavyBob, 1.6, 1.6, '#c68642', '#1e293b', 0.55);
  drawEllipse(ctx, 7.7, -27.8 + heavyBob, 2.1, 1.1, '#facc15');

  // Massive Elephant Head + Armored Forehead Plate
  const gore = pose.isAttack ? pose.weaponThrust * 2.6 : 0;
  const headX = 11.4 + gore * 0.5;
  const headY = -18.4 + heavyBob - gore * 0.3;
  drawEllipse(ctx, headX, headY, 6.2, 6.0, hide, '#1f2937', 1.0);
  // Gold-rimmed forehead armor plate
  ctx.fillStyle = '#cbd5e1';
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.ellipse(headX + 2.6, headY - 1.8, 2.6, 3.4, -0.35, 0, TWO_PI);
  ctx.fill();
  ctx.stroke();

  // Flapping Elephant Ear
  const earFlap = Math.sin(timeSec * 3.4) * 1.4;
  ctx.save();
  ctx.fillStyle = darkHide;
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.ellipse(headX - 3.6 - earFlap * 0.4, headY - 0.6, 3.6 + earFlap * 0.3, 5.2, 0.25, 0, TWO_PI);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Animated swinging / curling trunk
  const trunkSwing = pose.isAttack
    ? -4.8 * pose.weaponThrust
    : Math.sin(timeSec * 2.8) * 2.4;
  ctx.save();
  ctx.strokeStyle = hide;
  ctx.lineWidth = 3.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(headX + 4.4, headY + 1.2);
  ctx.bezierCurveTo(
    headX + 8.6 + gore * 0.6,
    headY + 4.2 + trunkSwing * 0.5,
    headX + 9.2 + gore,
    headY + 9.4 + trunkSwing,
    headX + 6.4 + gore * 1.2,
    headY + 11.8 + trunkSwing,
  );
  ctx.stroke();
  ctx.restore();

  // Massive Brass-Tipped Curved Ivory Tusks
  for (const tyOff of [-1.2, 1.4]) {
    ctx.save();
    ctx.strokeStyle = '#fefce8';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(headX + 3.6, headY + 2.6 + tyOff * 0.5);
    ctx.quadraticCurveTo(
      headX + 10.6 + gore,
      headY + 5.2 + tyOff,
      headX + 14.8 + gore * 1.3,
      headY + 0.6 + tyOff - gore * 0.8,
    );
    ctx.stroke();

    // Brass war-tip cap on tusk end
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(headX + 12.6 + gore * 1.1, headY + 2.4 + tyOff - gore * 0.5);
    ctx.lineTo(headX + 15.2 + gore * 1.3, headY + 0.2 + tyOff - gore * 0.9);
    ctx.stroke();
    ctx.restore();
  }
}

/* -------------------------------------------------------------------------- */
/* Public Entry Point                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Draw a classic Age of Empires heavy or exotic mounted 2.5D unit model.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} unit - Unit record (`unit.typeId`, `unit.action`, `unit.facingX`, etc.)
 * @param {{
 *   x?: number,
 *   y?: number,
 *   scale?: number,
 *   eraIndex?: number,
 *   nightAlpha?: number,
 *   timeSec?: number,
 *   animPose?: object|null,
 *   teamColor?: string,
 *   selected?: boolean,
 * }} [opts={}]
 */
export function drawAoeMountedModel(ctx, unit, opts = {}) {
  if (!ctx) return;

  const x = safeNum(opts.x, 0);
  const y = safeNum(opts.y, 0);
  const scale = clamp(safeNum(opts.scale, 1), 0.25, 3.5);
  const nightAlpha = clamp(safeNum(opts.nightAlpha, 0), 0, 1);
  const timeSec = safeNum(opts.timeSec, 0);
  const teamColor = typeof opts.teamColor === 'string' && opts.teamColor ? opts.teamColor : '#3b82f6';
  const selected = Boolean(opts.selected);

  const typeId = unit?.typeId || unit?.type || 'hussar';
  const pose = resolvePose(unit, opts.animPose || null, timeSec);
  const isElephant = typeId === 'war_elephant';

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Ground shadow & selection ring (unflipped)
  drawContactShadow(ctx, isElephant ? 16.5 : 11.2, isElephant ? 6.8 : 4.6, selected, teamColor);

  // Apply facing flip & death collapse tilt
  ctx.scale(pose.facing, 1);
  if (pose.isDead && pose.collapseAngle !== 0) {
    ctx.rotate(pose.collapseAngle);
    ctx.globalAlpha = 0.72;
  }

  switch (typeId) {
    case 'hussar':
      drawHussar(ctx, pose, teamColor, timeSec);
      break;
    case 'paladin':
      drawPaladin(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    case 'camel_rider':
      drawCamelRider(ctx, pose, teamColor, timeSec);
      break;
    case 'camel_archer':
      drawCamelArcher(ctx, pose, teamColor, timeSec);
      break;
    case 'war_elephant':
      drawWarElephant(ctx, pose, teamColor, nightAlpha, timeSec);
      break;
    default:
      drawHussar(ctx, pose, teamColor, timeSec);
      break;
  }

  ctx.restore();
}

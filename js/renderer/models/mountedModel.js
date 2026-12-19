/**
 * Dedicated High-Detail 2.5D Mounted, Cavalry, Mechanized & Hover Models.
 *
 * Pure Canvas 2D procedural unit renderer (ZERO DOM, ZERO raster assets,
 * zero circular dependencies). Covers the full mobile-warfare lineage from
 * Steppe Horse Archers and Heavy Knights to Mechanized IFVs and Antigrav
 * Hover Cavalry, with slot-based visible inventory overrides and night emissives.
 */

const TWO_PI = Math.PI * 2;
const INK = '#2e1c0d';
const INK_SOFT = 'rgba(46, 28, 13, 0.72)';
const SKIN = '#eebd8f';

/**
 * Supported mounted & mobile cavalry unit type identifiers.
 * @type {ReadonlyArray<string>}
 */
export const MOUNTED_MODEL_TYPES = Object.freeze([
  'horse_archer',
  'cavalry',
  'knight',
  'dragoon',
  'mounted_rifleman',
  'mechanized_infantry',
  'hover_cavalry',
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

function mineralTeam(color) {
  const rgb = parseHex(color);
  if (!rgb) return color || '#3b82f6';
  const r = clamp(Math.round(rgb.r * 0.84 + 155 * 0.16), 0, 255);
  const g = clamp(Math.round(rgb.g * 0.84 + 142 * 0.16), 0, 255);
  const b = clamp(Math.round(rgb.b * 0.84 + 122 * 0.16), 0, 255);
  return `rgb(${r},${g},${b})`;
}

function drawEllipse(ctx, cx, cy, rx, ry, fill, stroke = null, lineWidth = 1, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TWO_PI);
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

/* -------------------------------------------------------------------------- */
/* Loadout & Pose Resolution                                                  */
/* -------------------------------------------------------------------------- */

function resolveDefaultLoadout(typeId) {
  switch (typeId) {
    case 'horse_archer':
      return {
        weapon: 'recurve_bow',
        headgear: 'fur_cap',
        armor: 'steppe_tunic',
        offhand: 'none',
        pack: 'quiver',
      };
    case 'knight':
      return {
        weapon: 'jousting_lance',
        headgear: 'greathelm',
        armor: 'heavy_plate',
        offhand: 'kite_shield',
        pack: 'cape',
      };
    case 'dragoon':
      return {
        weapon: 'flintlock_carbine',
        headgear: 'tricorne',
        armor: 'dragoon_coat',
        offhand: 'none',
        pack: 'saddle_holster',
      };
    case 'mounted_rifleman':
      return {
        weapon: 'repeating_rifle',
        headgear: 'campaign_hat',
        armor: 'scout_jacket',
        offhand: 'none',
        pack: 'bedroll',
      };
    case 'mechanized_infantry':
      return {
        weapon: 'autocannon',
        headgear: 'none',
        armor: 'composite_hull',
        offhand: 'none',
        pack: 'comms_array',
      };
    case 'hover_cavalry':
      return {
        weapon: 'plasma_lance',
        headgear: 'exo_visor',
        armor: 'exo_plate',
        offhand: 'holo_shield',
        pack: 'thruster_fins',
      };
    case 'cavalry':
    default:
      return {
        weapon: 'cavalry_saber',
        headgear: 'plumed_helm',
        armor: 'cuirass',
        offhand: 'round_shield',
        pack: 'none',
      };
  }
}

function resolveLoadout(typeId, invOverride) {
  const base = resolveDefaultLoadout(typeId);
  if (!invOverride || typeof invOverride !== 'object') return base;
  return {
    weapon: typeof invOverride.weapon === 'string' ? invOverride.weapon : base.weapon,
    headgear: typeof invOverride.headgear === 'string' ? invOverride.headgear : base.headgear,
    armor: typeof invOverride.armor === 'string' ? invOverride.armor : base.armor,
    offhand: typeof invOverride.offhand === 'string' ? invOverride.offhand : base.offhand,
    pack: typeof invOverride.pack === 'string' ? invOverride.pack : base.pack,
  };
}

function resolvePose(unit, animPose, timeSec) {
  const action = animPose?.action || unit?.action || 'idle';
  const isWalk = action === 'walk' || action === 'move' || action === 'charge';
  const isAttack = action === 'attack';
  const isDead = action === 'dead';

  const gallopCycle = timeSec * 10.5;
  const atkPhase = ((timeSec * 2.5) % 1 + 1) % 1;

  const horseStride = animPose && Number.isFinite(animPose.horseStride)
    ? animPose.horseStride
    : isWalk
      ? gallopCycle
      : Math.sin(timeSec * 2.0) * 0.14;
  const horseBobY = animPose && Number.isFinite(animPose.horseBobY)
    ? animPose.horseBobY
    : isWalk
      ? -Math.abs(Math.sin(gallopCycle)) * 2.2
      : Math.sin(timeSec * 2.2) * 0.4;
  const hoverY = animPose && Number.isFinite(animPose.hoverY)
    ? animPose.hoverY
    : -3.2 + Math.sin(timeSec * 4.2) * 1.4;
  const wheelAngle = animPose && Number.isFinite(animPose.wheelAngle)
    ? animPose.wheelAngle
    : isWalk
      ? timeSec * 9.0
      : 0;
  const turretAngle = animPose && Number.isFinite(animPose.turretAngle)
    ? animPose.turretAngle
    : Math.sin(timeSec * 0.9) * 0.14;

  const weaponAngle = animPose && Number.isFinite(animPose.weaponAngle)
    ? animPose.weaponAngle
    : isAttack
      ? Math.sin(atkPhase * TWO_PI) * 1.15 - 0.25
      : -0.1;
  const weaponThrust = animPose && Number.isFinite(animPose.weaponThrust)
    ? animPose.weaponThrust
    : isAttack
      ? Math.max(0, Math.sin(atkPhase * Math.PI))
      : 0;
  const drawPull = animPose && Number.isFinite(animPose.drawPull)
    ? animPose.drawPull
    : isAttack
      ? Math.max(0, Math.sin(atkPhase * Math.PI))
      : 0.2;
  const recoilOffset = animPose && Number.isFinite(animPose.recoilOffset)
    ? animPose.recoilOffset
    : isAttack && atkPhase < 0.24
      ? (1 - atkPhase / 0.24) * 2.4
      : 0;

  const emitMuzzle = animPose && typeof animPose.emitMuzzle === 'boolean'
    ? animPose.emitMuzzle
    : isAttack && atkPhase < 0.22;
  const emitSmoke = animPose && typeof animPose.emitSmoke === 'boolean'
    ? animPose.emitSmoke
    : isAttack && atkPhase >= 0.12 && atkPhase < 0.68;
  const hitFlash = animPose && typeof animPose.hitFlash === 'boolean'
    ? animPose.hitFlash
    : isAttack && atkPhase > 0.34 && atkPhase < 0.68;

  const rawFacing = animPose && Number.isFinite(animPose.facing)
    ? animPose.facing
    : safeNum(unit?.facingX, 1);
  const facing = rawFacing < 0 ? -1 : 1;

  const collapseAngle = animPose && Number.isFinite(animPose.collapseAngle)
    ? animPose.collapseAngle
    : isDead
      ? Math.PI * 0.45
      : 0;
  const alpha = animPose && Number.isFinite(animPose.alpha) ? clamp(animPose.alpha, 0, 1) : 1;
  const dustPuff = Boolean(animPose?.dustPuff) || (isWalk && Math.abs(Math.sin(gallopCycle)) > 0.85);

  return {
    action,
    isWalk,
    isAttack,
    isDead,
    horseStride,
    horseBobY,
    hoverY,
    wheelAngle,
    turretAngle,
    weaponAngle,
    weaponThrust,
    drawPull,
    recoilOffset,
    emitMuzzle,
    emitSmoke,
    hitFlash,
    facing,
    collapseAngle,
    alpha,
    dustPuff,
  };
}

/* -------------------------------------------------------------------------- */
/* Equestrian Horse Body Renderer                                             */
/* -------------------------------------------------------------------------- */

function drawHorseMount(ctx, typeId, pose, teamColor, timeSec) {
  const coatByType = {
    horse_archer: '#a16207',
    cavalry: '#7c2d12',
    knight: '#451a03',
    dragoon: '#6b3410',
    mounted_rifleman: '#92400e',
  };
  const coat = coatByType[typeId] || '#7c2d12';
  const coatDark = shadeColor(coat, 0.7);
  const isArmored = typeId === 'knight';

  ctx.save();
  ctx.translate(0, pose.horseBobY);

  // Hoof dust particles when galloping
  if (pose.dustPuff) {
    ctx.fillStyle = 'rgba(214,211,209,0.58)';
    ctx.beginPath();
    ctx.arc(-8.5, 0.8, 2.3, 0, TWO_PI);
    ctx.arc(-11.5, -0.5, 1.7, 0, TWO_PI);
    ctx.fill();
  }

  const s = pose.horseStride;
  const leg1 = Math.sin(s) * 4.4;
  const leg2 = Math.sin(s + Math.PI * 0.55) * 4.4;
  const leg3 = Math.sin(s + Math.PI) * 4.4;
  const leg4 = Math.sin(s + Math.PI * 1.55) * 4.4;

  // Far-side legs (back + front)
  ctx.strokeStyle = coatDark;
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-6.2, -5.5);
  ctx.lineTo(-6.5 + leg3, 0.4);
  ctx.moveTo(5.2, -5.5);
  ctx.lineTo(5.8 + leg2, 0.4);
  ctx.stroke();

  // Flowing tail
  const tailWave = Math.sin(timeSec * 6.5 + s * 0.4) * 1.4;
  ctx.strokeStyle = '#291506';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-9.2, -9.2);
  ctx.quadraticCurveTo(-13.5, -8.5 + tailWave, -13.2, -4.0 + tailWave * 0.5);
  ctx.stroke();

  // Horse torso
  drawEllipse(ctx, 0, -8.2, 9.6, 4.4, coat, INK, 0.9);

  // Knight cloth caparison & steel plate barding
  if (isArmored) {
    // Flowing team-colored caparison drape with warm gold border & sepia ink
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-8.8, -9.6);
    ctx.lineTo(8.2, -9.6);
    ctx.lineTo(9.0, -3.4);
    ctx.lineTo(3.5, -4.6);
    ctx.lineTo(-3.5, -4.6);
    ctx.lineTo(-9.4, -3.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#d4a63a';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(-8.8, -4.3);
    ctx.lineTo(-3.5, -5.2);
    ctx.lineTo(3.5, -5.2);
    ctx.lineTo(8.5, -4.1);
    ctx.stroke();

    // Steel crupper & peytral plate barding
    drawEllipse(ctx, 6.2, -8.4, 3.2, 2.8, '#b4bec9', INK, 0.8);
    drawEllipse(ctx, -6.2, -8.6, 3.0, 2.5, '#b4bec9', INK, 0.8);
  } else {
    // Team saddle blanket with sepia ink border
    drawEllipse(ctx, -0.6, -9.2, 4.8, 2.8, teamColor, INK, 0.75);
  }

  // Dragoon leather saddle holsters / scout saddlebag
  if (typeId === 'dragoon' || typeId === 'mounted_rifleman') {
    ctx.fillStyle = '#451a03';
    ctx.fillRect(2.0, -9.6, 2.4, 3.6);
    ctx.fillRect(-5.4, -9.2, 2.6, 3.0);
  }

  // Leather saddle
  drawEllipse(ctx, -0.8, -10.8, 3.2, 1.4, '#451a03', '#78350f', 0.6);

  // Near-side legs
  ctx.strokeStyle = coat;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(-5.2, -5.5);
  ctx.lineTo(-5.0 + leg4, 0.8);
  ctx.moveTo(6.0, -5.5);
  ctx.lineTo(6.6 + leg1, 0.8);
  ctx.stroke();

  // Neck & head
  ctx.fillStyle = coat;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(6.2, -10.4);
  ctx.lineTo(10.6, -16.4);
  ctx.lineTo(14.5, -14.2);
  ctx.lineTo(13.6, -12.2);
  ctx.lineTo(9.8, -13.0);
  ctx.lineTo(8.4, -7.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Steel chanfron head armor for Knight
  if (isArmored) {
    ctx.fillStyle = '#cfd7e0';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(10.6, -16.2);
    ctx.lineTo(14.2, -14.2);
    ctx.lineTo(13.2, -13.2);
    ctx.lineTo(10.2, -14.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Flowing mane & rein
  ctx.strokeStyle = '#291506';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(6.2, -11.0);
  ctx.lineTo(10.0, -16.2);
  ctx.stroke();

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Rider Equipment, Headgear, Offhand & Weapons                               */
/* -------------------------------------------------------------------------- */

function drawRiderPack(ctx, pack, teamColor, timeSec) {
  if (!pack || pack === 'none' || pack === 'saddle_holster') return;

  if (pack === 'quiver') {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-4.8, -7.4, 2.2, 5.4);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-4.7, -8.6, 2.0, 1.2);
  } else if (pack === 'cape') {
    const wave = Math.sin(timeSec * 6.0) * 1.8;
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.moveTo(-2.4, -7.2);
    ctx.quadraticCurveTo(-8.5, -5.5 + wave, -10.5, -1.2 + wave * 0.5);
    ctx.lineTo(-6.2, -0.6);
    ctx.lineTo(-2.4, -3.2);
    ctx.closePath();
    ctx.fill();
  } else if (pack === 'bedroll') {
    ctx.fillStyle = '#d6d3d1';
    ctx.strokeStyle = '#57534e';
    ctx.lineWidth = 0.6;
    drawEllipse(ctx, -4.4, -4.6, 2.2, 1.4, '#d6d3d1', '#57534e', 0.6);
  } else if (pack === 'banner_pole') {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(-3.2, -3.0);
    ctx.lineTo(-4.8, -17.5);
    ctx.stroke();
    const w = Math.sin(timeSec * 5.5) * 1.3;
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(-4.8, -17.5);
    ctx.lineTo(-11.2, -15.5 + w);
    ctx.lineTo(-10.2, -11.0 + w);
    ctx.lineTo(-4.2, -12.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawRiderArmor(ctx, armor, teamColor, nightAlpha) {
  if (armor === 'heavy_plate' || armor === 'horse_barding') {
    ctx.fillStyle = '#b4bec9';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.fillRect(-3.0, -7.6, 6.0, 7.6);
    ctx.strokeRect(-3.0, -7.6, 6.0, 7.6);
    ctx.fillStyle = teamColor;
    ctx.fillRect(-1.2, -7.2, 2.4, 7.0);
    drawEllipse(ctx, -3.0, -7.0, 1.9, 1.5, '#cfd7e0', INK, 0.75);
    drawEllipse(ctx, 2.8, -7.0, 1.9, 1.5, '#cfd7e0', INK, 0.75);
  } else if (armor === 'cuirass' || armor === 'plate_mail') {
    ctx.fillStyle = '#9aa3ad';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.85;
    ctx.fillRect(-2.8, -7.4, 5.6, 7.4);
    ctx.strokeRect(-2.8, -7.4, 5.6, 7.4);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-2.0, -7.0, 2.2, 4.4);
    ctx.fillStyle = teamColor;
    ctx.fillRect(-2.8, -2.2, 5.6, 2.2);
  } else if (armor === 'dragoon_coat' || armor === 'uniform_coat') {
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.85;
    ctx.fillRect(-3.0, -7.4, 6.0, 7.6);
    ctx.strokeRect(-3.0, -7.4, 6.0, 7.6);
    ctx.strokeStyle = '#f5e8c7';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(-2.5, -7.0); ctx.lineTo(2.5, -0.5);
    ctx.stroke();
  } else if (armor === 'exo_plate') {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-3.2, -7.8, 6.4, 7.8);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-2.4, -7.2, 4.8, 4.2);
    ctx.fillStyle = teamColor;
    ctx.fillRect(-3.2, -7.6, 1.3, 2.8);
    ctx.fillRect(1.9, -7.6, 1.3, 2.8);
    drawEllipse(ctx, 0, -5.2, 1.2, 1.2, `rgba(34,211,238,${clamp(0.6 + 0.4 * nightAlpha, 0, 1).toFixed(3)})`);
  } else {
    // steppe_tunic / scout_jacket / leather_tunic default
    ctx.fillStyle = '#8b6a43';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.85;
    ctx.fillRect(-2.8, -7.4, 5.6, 7.4);
    ctx.strokeRect(-2.8, -7.4, 5.6, 7.4);
    ctx.fillStyle = teamColor;
    ctx.fillRect(-2.8, -7.2, 5.6, 1.5);
    ctx.fillStyle = '#4e3118';
    ctx.fillRect(-2.8, -2.0, 5.6, 1.2);
  }
}

function drawRiderHeadgear(ctx, headgear, teamColor, nightAlpha) {
  ctx.save();
  ctx.translate(0, -9.6);
  drawEllipse(ctx, 0, 0, 2.5, 2.5, SKIN, INK, 0.85);
  drawEllipse(ctx, 1.2, -0.1, 0.45, 0.45, INK);

  if (headgear === 'fur_cap') {
    ctx.fillStyle = '#6f421f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(0, -0.8, 2.85, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = teamColor;
    ctx.fillRect(-1.8, -3.6, 3.6, 1.5);
  } else if (headgear === 'plumed_helm') {
    // Open-faced steel nasal/bowl helm so rider face stays clear + sepia ink + team plume
    ctx.fillStyle = '#b4bec9';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0, -0.9, 2.8, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8b95a3';
    ctx.fillRect(0.8, -1.0, 0.95, 1.6);
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(-0.4, -3.5);
    ctx.quadraticCurveTo(-4.4, -6.0, -5.6, -2.0);
    ctx.lineTo(0.8, -3.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (headgear === 'greathelm') {
    // Tapered medieval steel greathelm with brass crown band, sepia ink & team plume
    ctx.fillStyle = '#c5ced8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-2.7, 1.4);
    ctx.lineTo(-2.5, -3.2);
    ctx.lineTo(0, -4.1);
    ctx.lineTo(2.5, -3.2);
    ctx.lineTo(2.7, 1.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Eye slit + brass cross strip
    ctx.fillStyle = '#d4a63a';
    ctx.fillRect(-2.4, -2.2, 4.8, 0.7);
    ctx.fillStyle = INK;
    ctx.fillRect(0.1, -1.2, 2.4, 0.85);
    // Crested plume
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(-0.8, -3.9);
    ctx.quadraticCurveTo(-4.4, -7.2, -6.2, -2.6);
    ctx.lineTo(1.1, -3.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (headgear === 'tricorne') {
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(-4.4, -1.4);
    ctx.lineTo(0, -4.6);
    ctx.lineTo(4.6, -1.4);
    ctx.closePath();
    ctx.fill();
    drawEllipse(ctx, 1.2, -3.2, 1.1, 1.1, teamColor);
  } else if (headgear === 'campaign_hat') {
    ctx.fillStyle = '#92400e';
    ctx.fillRect(-4.6, -1.8, 9.2, 1.1);
    ctx.beginPath();
    ctx.moveTo(-2.6, -1.8);
    ctx.lineTo(0, -4.8);
    ctx.lineTo(2.6, -1.8);
    ctx.closePath();
    ctx.fill();
  } else if (headgear === 'exo_visor') {
    drawEllipse(ctx, 0, -0.2, 3.0, 2.9, '#e2e8f0', '#334155', 0.65);
    ctx.fillStyle = `rgba(34,211,238,${clamp(0.65 + 0.35 * nightAlpha, 0, 1).toFixed(3)})`;
    ctx.fillRect(0.2, -1.5, 3.0, 1.8);
    if (nightAlpha > 0.15) {
      drawEllipse(ctx, 2.2, -0.4, 3.4, 2.0, `rgba(34,211,238,${(0.3 * nightAlpha).toFixed(3)})`);
    }
  }

  ctx.restore();
}

function drawRiderOffhand(ctx, offhand, teamColor, nightAlpha) {
  if (!offhand || offhand === 'none') return;

  ctx.save();
  ctx.translate(-2.4, -3.8);
  if (offhand === 'round_shield') {
    drawEllipse(ctx, 0, 0, 3.1, 4.0, '#9aa3ad', INK, 0.9);
    drawEllipse(ctx, 0, 0, 2.3, 3.1, teamColor, INK, 0.65);
    drawEllipse(ctx, 0, 0, 0.95, 1.2, '#e8b91f', INK, 0.55);
  } else if (offhand === 'kite_shield') {
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(-2.8, -4.0);
    ctx.lineTo(2.8, -4.0);
    ctx.lineTo(2.5, 1.0);
    ctx.lineTo(0, 4.8);
    ctx.lineTo(-2.5, 1.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#e8b91f';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(0, -3.0); ctx.lineTo(0, 3.2);
    ctx.moveTo(-1.8, -1.0); ctx.lineTo(1.8, -1.0);
    ctx.stroke();
  } else if (offhand === 'holo_shield') {
    const a = clamp(0.45 + 0.4 * nightAlpha, 0.35, 0.92);
    ctx.fillStyle = `rgba(34,211,238,${(a * 0.38).toFixed(3)})`;
    ctx.strokeStyle = `rgba(103,232,249,${a.toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -5.0);
    ctx.lineTo(3.0, -2.5);
    ctx.lineTo(3.0, 2.2);
    ctx.lineTo(0, 4.6);
    ctx.lineTo(-3.0, 2.2);
    ctx.lineTo(-3.0, -2.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawRiderWeapon(ctx, weapon, pose, teamColor, nightAlpha, timeSec) {
  ctx.save();
  ctx.translate(2.0, -5.8);

  if (weapon === 'recurve_bow') {
    ctx.rotate(-0.08);
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(4.8, 0.4, 5.4, -1.18, 1.18);
    ctx.stroke();

    const pullX = 6.8 - pose.drawPull * 4.0;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(7.0, -4.4);
    ctx.lineTo(pullX, 0.4);
    ctx.lineTo(7.0, 5.2);
    ctx.stroke();

    // Nocked arrow
    ctx.strokeStyle = '#d6a36c';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(pullX, 0.4);
    ctx.lineTo(12.2, 0.4);
    ctx.stroke();
  } else if (weapon === 'cavalry_saber') {
    ctx.rotate(pose.isAttack ? pose.weaponAngle * 0.85 : -0.35);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(2.0, 2.4); ctx.lineTo(4.6, 0.4);
    ctx.stroke();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(3.6, 1.2);
    ctx.quadraticCurveTo(10.5, -2.5, 13.8, -8.2);
    ctx.stroke();
    if (pose.isAttack && pose.hitFlash) {
      ctx.strokeStyle = 'rgba(226,232,240,0.8)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(4, 1, 13.2, -1.4, 0.4);
      ctx.stroke();
    }
  } else if (weapon === 'jousting_lance' || weapon === 'cavalry_lance') {
    const thrust = pose.weaponThrust * 6.5;
    ctx.rotate(pose.isAttack ? -0.05 : -0.18);
    // Sepia-inked ash wood lance shaft
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4.0 + thrust, 2.6);
    ctx.lineTo(14.8 + thrust, -0.1);
    ctx.stroke();
    ctx.strokeStyle = '#8a5a2b';
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(-3.8 + thrust, 2.55);
    ctx.lineTo(14.6 + thrust, -0.05);
    ctx.stroke();
    // Brass vamplate hand-guard
    drawEllipse(ctx, 2.2 + thrust, 1.7, 1.3, 1.8, '#d4a63a', INK, 0.65);
    // Forged steel lance tip
    ctx.fillStyle = '#d5dee8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(14.2 + thrust, -1.2);
    ctx.lineTo(19.6 + thrust, -0.7);
    ctx.lineTo(14.4 + thrust, 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Fluttering team pennant on lance
    const wave = Math.sin(timeSec * 7.0) * 1.4;
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(11.0 + thrust, 0.4);
    ctx.lineTo(14.8 + thrust, 3.6 + wave);
    ctx.lineTo(14.2 + thrust, -0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (weapon === 'flintlock_carbine' || weapon === 'repeating_rifle') {
    const rec = pose.recoilOffset;
    const isFlintlock = weapon === 'flintlock_carbine';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(-0.8 - rec, 2.2);
    ctx.lineTo(6.0 - rec, 1.2);
    ctx.stroke();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(5.0 - rec, 1.3);
    ctx.lineTo(13.8 - rec, 0.5);
    ctx.stroke();
    if (pose.emitMuzzle) {
      drawEllipse(ctx, 14.8 - rec, 0.4, 3.0, 1.6, '#fb923c');
      drawEllipse(ctx, 14.4 - rec, 0.4, 1.4, 0.9, '#fef9c3');
    }
    if (isFlintlock && pose.emitSmoke) {
      ctx.fillStyle = 'rgba(241,245,249,0.72)';
      ctx.beginPath();
      ctx.arc(16.2 - rec, -0.6, 3.1, 0, TWO_PI);
      ctx.arc(19.0 - rec, -2.0, 2.4, 0, TWO_PI);
      ctx.fill();
    }
  } else if (weapon === 'plasma_lance' || weapon === 'plasma_carbine') {
    // plasma_lance / plasma_carbine
    const thrust = pose.weaponThrust * 4.5;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-2.0 + thrust, 2.2);
    ctx.lineTo(14.5 + thrust, -0.5);
    ctx.stroke();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(6.0 + thrust, 0.8);
    ctx.lineTo(16.5 + thrust, -0.8);
    ctx.stroke();
    if (pose.emitMuzzle || nightAlpha > 0.15) {
      const a = clamp(pose.emitMuzzle ? 0.95 : 0.45 * nightAlpha, 0, 1);
      drawEllipse(ctx, 16.5 + thrust, -0.8, 3.2, 1.8, `rgba(34,211,238,${a.toFixed(3)})`);
      drawEllipse(ctx, 16.5 + thrust, -0.8, 1.3, 0.8, '#ffffff');
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Mechanized Infantry (6-Wheeled IFV/APC) & Hover Cavalry                    */
/* -------------------------------------------------------------------------- */

function drawMechanizedInfantry(ctx, pose, teamColor, nightAlpha, timeSec) {
  const hullCol = '#475569';
  const hullDark = '#334155';
  const hullLight = '#64748b';

  // Sloped 6-wheeled IFV lower chassis
  ctx.fillStyle = hullDark;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-14.5, -2.5);
  ctx.lineTo(-13.5, -9.5);
  ctx.lineTo(7.5, -10.2);
  ctx.lineTo(15.2, -5.8);
  ctx.lineTo(14.6, -2.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Upper sloped armor glacis & team stripe
  ctx.fillStyle = hullLight;
  ctx.beginPath();
  ctx.moveTo(-12.5, -9.5);
  ctx.lineTo(7.0, -10.2);
  ctx.lineTo(13.2, -6.5);
  ctx.lineTo(-11.5, -6.2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = teamColor;
  ctx.fillRect(-10.5, -6.4, 18.0, 2.0);

  // Rear troop ramp seam
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-13.8, -8.8);
  ctx.lineTo(-14.4, -2.8);
  ctx.stroke();

  // 3 visible armored wheels (6x6 configuration) with rotating hubs
  for (const wx of [-9.5, 0.2, 9.6]) {
    drawEllipse(ctx, wx, -1.6, 3.1, 3.1, '#1e293b', '#0f172a', 0.8);
    drawEllipse(ctx, wx, -1.6, 1.5, 1.5, '#64748b');
    const sx = Math.cos(pose.wheelAngle) * 1.4;
    const sy = Math.sin(pose.wheelAngle) * 1.4;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(wx - sx, -1.6 - sy);
    ctx.lineTo(wx + sx, -1.6 + sy);
    ctx.stroke();
  }

  // Comms antenna
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-10.0, -9.8);
  ctx.lineTo(-11.5, -18.5);
  ctx.stroke();

  // Rotating roof autocannon turret
  ctx.save();
  ctx.translate(1.5, -10.5);
  ctx.rotate(pose.turretAngle * 0.45);
  ctx.fillStyle = hullCol;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.75;
  ctx.fillRect(-5.2, -4.4, 9.6, 4.4);
  ctx.strokeRect(-5.2, -4.4, 9.6, 4.4);
  // Autocannon barrel
  const rec = pose.recoilOffset;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(4.0 - rec, -2.4);
  ctx.lineTo(15.5 - rec, -2.8);
  ctx.stroke();
  if (pose.emitMuzzle) {
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.moveTo(15.5 - rec, -4.4);
    ctx.lineTo(22.5 - rec, -2.8);
    ctx.lineTo(15.5 - rec, -1.2);
    ctx.closePath();
    ctx.fill();
    drawEllipse(ctx, 17.0 - rec, -2.8, 2.0, 1.1, '#fef9c3');
  }
  ctx.restore();

  // Night headlights & taillights when nightAlpha > 0.15
  if (nightAlpha > 0.15) {
    const a = clamp(nightAlpha, 0, 1);
    // Headlight cone
    ctx.fillStyle = `rgba(254,249,195,${(0.28 * a).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(14.8, -5.2);
    ctx.lineTo(32.0, -9.5);
    ctx.lineTo(32.0, 0.5);
    ctx.closePath();
    ctx.fill();
    drawEllipse(ctx, 14.6, -5.0, 1.5, 1.5, '#fef08a');
    // Red taillight
    drawEllipse(ctx, -14.2, -5.2, 1.3, 1.3, `rgba(239,68,68,${(0.85 * a).toFixed(3)})`);
  }
}

function drawHoverCavalry(ctx, pose, gear, teamColor, nightAlpha, timeSec) {
  ctx.save();
  ctx.translate(0, pose.hoverY);

  // Pulsing cyan under-thruster glow & exhaust wake
  const pulse = 0.65 + 0.35 * Math.sin(timeSec * 8.0);
  const thrA = clamp(0.45 * pulse + 0.35 * nightAlpha, 0.25, 0.95);
  drawEllipse(ctx, 0, 1.2, 12.5, 3.6, `rgba(34,211,238,${(thrA * 0.45).toFixed(3)})`);
  drawEllipse(ctx, -12.5, -2.4, 4.2 * pulse, 1.8, `rgba(34,211,238,${thrA.toFixed(3)})`);

  // Sleek angled antigrav skimmer chassis
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-12.5, -2.2);
  ctx.lineTo(-9.0, -6.8);
  ctx.lineTo(8.5, -7.2);
  ctx.lineTo(16.2, -3.2);
  ctx.lineTo(10.5, -0.6);
  ctx.lineTo(-10.5, -0.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Aerodynamic nose fairing & team trim
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(2.0, -7.0);
  ctx.lineTo(10.5, -7.2);
  ctx.lineTo(15.6, -3.5);
  ctx.lineTo(4.0, -3.6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = teamColor;
  ctx.fillRect(-7.5, -5.2, 14.0, 2.0);

  // Night nose headlamp beam
  if (nightAlpha > 0.15) {
    ctx.fillStyle = `rgba(34,211,238,${(0.26 * nightAlpha).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(15.8, -3.4);
    ctx.lineTo(33.0, -8.0);
    ctx.lineTo(33.0, 1.2);
    ctx.closePath();
    ctx.fill();
  }

  // Armored exo-rider seated on hover bike
  ctx.save();
  ctx.translate(-1.5, -6.5);
  ctx.rotate(0.12);
  drawRiderArmor(ctx, gear.armor, teamColor, nightAlpha);
  drawRiderHeadgear(ctx, gear.headgear, teamColor, nightAlpha);
  drawRiderOffhand(ctx, gear.offhand, teamColor, nightAlpha);
  drawRiderWeapon(ctx, gear.weapon, pose, teamColor, nightAlpha, timeSec);
  ctx.restore();

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Public Entry Point                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Render an articulated 2.5D mounted, cavalry, mechanized IFV, or hover-cavalry unit.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} unit - Unit state (`typeId`, `facingX`, `action`, `hp`, `maxHp`, `selected`, `inventory`)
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
 *   inventory?: object | null
 * }} [opts]
 */
export function drawMountedModel(ctx, unit, opts = {}) {
  if (!ctx) return;

  const x = safeNum(opts?.x, 0);
  const y = safeNum(opts?.y, 0);
  const scale = safeNum(opts?.scale, 1);
  if (!(scale > 0)) return;

  const eraIndex = clamp(safeNum(opts?.eraIndex, 0), 0, 7);
  const nightAlpha = clamp(safeNum(opts?.nightAlpha, 0), 0, 1);
  const timeSec = safeNum(opts?.timeSec, 0);
  const rawTeamColor = typeof opts?.teamColor === 'string' && opts.teamColor.length > 0
    ? opts.teamColor
    : '#3b82f6';
  const teamColor = mineralTeam(rawTeamColor);
  const selected = Boolean(opts?.selected || unit?.selected);

  const typeId = unit?.typeId || unit?.type || unit?.id || 'cavalry';
  const inventory = opts?.inventory || unit?.inventory || null;
  const gear = resolveLoadout(typeId, inventory);
  const pose = resolvePose(unit, opts?.animPose || null, timeSec);
  if (pose.alpha <= 0.01) return;

  const isVehicle = typeId === 'mechanized_infantry' || typeId === 'hover_cavalry';
  const shadowRx = typeId === 'mechanized_infantry' ? 16.5 : 12.2;
  const shadowRy = shadowRx * 0.46;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha = clamp(safeNum(ctx.globalAlpha, 1) * pose.alpha, 0, 1);

  // 1. Two-layer NW->SE cast shadow + hoof AO (skipped when pre-painted by civUnitModels)
  if (!opts?.suppressShadow) {
    drawEllipse(ctx, shadowRx * 0.36, shadowRy * 0.35 + 0.5, shadowRx * 1.08, shadowRy * 0.96, 'rgba(22, 16, 10, 0.30)', null, 0, 0.16);
    drawEllipse(ctx, 0, 0.6, shadowRx * 0.68, shadowRy * 0.58, 'rgba(18, 12, 6, 0.54)');
  }

  // 2. Optional selection ring (warm sunlit gold + sepia casing)
  if (selected) {
    const pulse = 1 + Math.sin(timeSec * 4.6) * 0.04;
    const rxSel = (shadowRx + 3.4) * pulse;
    const rySel = (shadowRy + 1.8) * pulse;
    drawEllipse(ctx, 0, 1.4, rxSel, rySel, 'rgba(246, 211, 101, 0.22)', 'rgba(42, 27, 14, 0.86)', 2.4);
    drawEllipse(ctx, 0, 1.4, rxSel, rySel, null, '#f6d365', 1.45);
    drawEllipse(ctx, 0, 1.4, (shadowRx + 1.8) * pulse, (shadowRy + 1.0) * pulse, null, 'rgba(254, 243, 199, 0.72)', 0.85);
  }

  // 3. Directional facing + death collapse
  ctx.save();
  ctx.scale(pose.facing, 1);
  if (pose.collapseAngle > 0) {
    ctx.rotate(pose.collapseAngle);
  }

  if (typeId === 'mechanized_infantry') {
    drawMechanizedInfantry(ctx, pose, teamColor, nightAlpha, timeSec);
  } else if (typeId === 'hover_cavalry') {
    drawHoverCavalry(ctx, pose, gear, teamColor, nightAlpha, timeSec);
  } else {
    // Equestrian mount + articulated rider
    drawHorseMount(ctx, typeId, pose, teamColor, timeSec);

    ctx.save();
    ctx.translate(-0.8, -10.8 + pose.horseBobY);
    if (pose.isAttack) ctx.rotate(0.1);
    drawRiderPack(ctx, gear.pack, teamColor, timeSec);
    drawRiderArmor(ctx, gear.armor, teamColor, nightAlpha);
    drawRiderHeadgear(ctx, gear.headgear, teamColor, nightAlpha);
    drawRiderOffhand(ctx, gear.offhand, teamColor, nightAlpha);
    if (nightAlpha > 0.15 && eraIndex < 5) {
      const glint = (0.24 + 0.14 * Math.sin(timeSec * 7.5)) * nightAlpha;
      drawEllipse(ctx, 3.2, -5.0, 4.4, 4.4, `rgba(251,146,60,${glint.toFixed(3)})`);
    }
    drawRiderWeapon(ctx, gear.weapon, pose, teamColor, nightAlpha, timeSec);
    ctx.restore();
  }

  ctx.restore(); // facing group

  // 4. Health bar above damaged or selected mounted unit
  const hasHp = Number.isFinite(unit?.hp) && Number.isFinite(unit?.maxHp) && unit.maxHp > 0;
  if (hasHp && !pose.isDead && (selected || unit.hp < unit.maxHp)) {
    const ratio = clamp(unit.hp / unit.maxHp, 0, 1);
    const barW = isVehicle ? 24 : 20;
    const barY = isVehicle ? -23 : -26;
    ctx.fillStyle = 'rgba(15,23,42,0.84)';
    ctx.fillRect(-barW * 0.5 - 0.8, barY - 0.8, barW + 1.6, 4.6);
    ctx.fillStyle = ratio <= 0.28 ? '#ef4444' : ratio <= 0.6 ? '#facc15' : '#22c55e';
    ctx.fillRect(-barW * 0.5, barY, barW * ratio, 3.0);
  }

  ctx.restore();
}

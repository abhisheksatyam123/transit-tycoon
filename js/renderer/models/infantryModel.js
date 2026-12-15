/**
 * Dedicated High-Detail 2.5D Articulated Infantry Models & Animation Rig.
 *
 * Pure Canvas 2D procedural character renderer (ZERO DOM, ZERO raster assets,
 * zero circular dependencies). Covers the full infantry lineage from Stone Age
 * clubmen to AI/Singularity exo-troopers with slot-based visible inventory
 * overrides, class-specific attack animations, and night emissive lighting.
 */

const TWO_PI = Math.PI * 2;

/**
 * Supported infantry unit type identifiers.
 * @type {ReadonlyArray<string>}
 */
export const INFANTRY_MODEL_TYPES = Object.freeze([
  'clubman',
  'spearman',
  'swordsman',
  'musketeer',
  'musketman',
  'infantry',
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

/* -------------------------------------------------------------------------- */
/* Gear Loadout & Pose Resolution                                             */
/* -------------------------------------------------------------------------- */

function resolveDefaultLoadout(typeId, eraIndex) {
  const era = clamp(Math.floor(eraIndex), 0, 7);
  switch (typeId) {
    case 'clubman':
      return {
        weapon: 'spiked_club',
        headgear: 'headband',
        armor: 'pelt',
        offhand: 'none',
        pack: 'none',
      };
    case 'spearman':
      return {
        weapon: 'bronze_spear',
        headgear: 'bronze_helm',
        armor: 'bronze_cuirass',
        offhand: 'round_shield',
        pack: 'none',
      };
    case 'swordsman':
      return {
        weapon: 'steel_sword',
        headgear: 'plumed_helm',
        armor: 'plate_mail',
        offhand: 'kite_shield',
        pack: 'none',
      };
    case 'musketeer':
    case 'musketman':
      return {
        weapon: 'bayonet_musket',
        headgear: 'shako_hat',
        armor: 'uniform_coat',
        offhand: 'none',
        pack: 'bedroll',
      };
    case 'infantry':
    default:
      if (era >= 6) {
        return {
          weapon: 'pulse_rifle',
          headgear: 'exo_visor',
          armor: 'exo_plate',
          offhand: 'none',
          pack: 'jet_pack',
        };
      }
      return {
        weapon: 'assault_rifle',
        headgear: 'tactical_helmet',
        armor: 'tactical_vest',
        offhand: 'none',
        pack: 'tactical_pack',
      };
  }
}

function resolveLoadout(typeId, eraIndex, invOverride) {
  const base = resolveDefaultLoadout(typeId, eraIndex);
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
  const isWalk = action === 'walk' || action === 'move' || action === 'haul';
  const isAttack = action === 'attack';
  const isDead = action === 'dead';

  const walkCycle = timeSec * 8.5;
  const atkPhase = ((timeSec * 2.6) % 1 + 1) % 1;

  const leftLeg = animPose && Number.isFinite(animPose.leftLeg)
    ? animPose.leftLeg
    : isWalk
      ? Math.sin(walkCycle) * 0.72
      : 0;
  const rightLeg = animPose && Number.isFinite(animPose.rightLeg)
    ? animPose.rightLeg
    : isWalk
      ? -Math.sin(walkCycle) * 0.72
      : 0;
  const leftArm = animPose && Number.isFinite(animPose.leftArm)
    ? animPose.leftArm
    : isWalk
      ? -Math.sin(walkCycle) * 0.55
      : 0.1;
  const rightArm = animPose && Number.isFinite(animPose.rightArm)
    ? animPose.rightArm
    : isWalk
      ? Math.sin(walkCycle) * 0.55
      : -0.1;

  const bobY = animPose && Number.isFinite(animPose.bobY)
    ? animPose.bobY
    : isWalk
      ? -Math.abs(Math.sin(walkCycle)) * 1.4
      : Math.sin(timeSec * 2.5) * 0.45;
  const torsoLean = animPose && Number.isFinite(animPose.torsoLean)
    ? animPose.torsoLean
    : isAttack
      ? 0.18
      : isWalk
        ? 0.08
        : 0;
  const headTilt = animPose && Number.isFinite(animPose.headTilt) ? animPose.headTilt : 0;
  const crouch = animPose && Number.isFinite(animPose.crouch) ? animPose.crouch : 0;

  const weaponAngle = animPose && Number.isFinite(animPose.weaponAngle)
    ? animPose.weaponAngle
    : isAttack
      ? Math.sin(atkPhase * TWO_PI) * 1.35 - 0.35
      : -0.12;
  const weaponThrust = animPose && Number.isFinite(animPose.weaponThrust)
    ? animPose.weaponThrust
    : isAttack
      ? Math.max(0, Math.sin(atkPhase * Math.PI))
      : 0;
  const recoilOffset = animPose && Number.isFinite(animPose.recoilOffset)
    ? animPose.recoilOffset
    : isAttack && atkPhase < 0.25
      ? (1 - atkPhase / 0.25) * 2.4
      : 0;

  const emitMuzzle = animPose && typeof animPose.emitMuzzle === 'boolean'
    ? animPose.emitMuzzle
    : isAttack && atkPhase < 0.22;
  const emitSmoke = animPose && typeof animPose.emitSmoke === 'boolean'
    ? animPose.emitSmoke
    : isAttack && atkPhase >= 0.12 && atkPhase < 0.65;
  const hitFlash = animPose && typeof animPose.hitFlash === 'boolean'
    ? animPose.hitFlash
    : isAttack && atkPhase > 0.35 && atkPhase < 0.68;

  const rawFacing = animPose && Number.isFinite(animPose.facing)
    ? animPose.facing
    : safeNum(unit?.facingX, 1);
  const facing = rawFacing < 0 ? -1 : 1;

  const collapseAngle = animPose && Number.isFinite(animPose.collapseAngle)
    ? animPose.collapseAngle
    : isDead
      ? Math.PI * 0.48
      : 0;
  const alpha = animPose && Number.isFinite(animPose.alpha) ? clamp(animPose.alpha, 0, 1) : 1;
  const dustPuff = Boolean(animPose?.dustPuff) || (isWalk && Math.abs(Math.sin(walkCycle)) > 0.92);

  return {
    action,
    isWalk,
    isAttack,
    isDead,
    atkPhase,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    bobY,
    torsoLean,
    headTilt,
    crouch,
    weaponAngle,
    weaponThrust,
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
/* Back Pack & Banner Slot                                                    */
/* -------------------------------------------------------------------------- */

function drawPackSlot(ctx, pack, teamColor, nightAlpha, timeSec) {
  if (!pack || pack === 'none') return;

  if (pack === 'bedroll') {
    // Rolled canvas blanket & leather pack
    ctx.fillStyle = '#78350f';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 0.65;
    ctx.fillRect(-5.6, -7.2, 3.0, 5.2);
    ctx.strokeRect(-5.6, -7.2, 3.0, 5.2);
    drawEllipse(ctx, -4.1, -7.6, 2.2, 1.3, '#d6d3d1', '#57534e', 0.6);
  } else if (pack === 'banner_pole') {
    // Back-mounted war standard / sashimono banner
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-3.4, -3.0);
    ctx.lineTo(-4.8, -19.5);
    ctx.stroke();

    const wave = Math.sin(timeSec * 5.0) * 1.4;
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.moveTo(-4.8, -19.2);
    ctx.quadraticCurveTo(-8.5, -18.2 + wave, -11.5, -17.0 - wave * 0.5);
    ctx.lineTo(-10.5, -11.2 - wave * 0.4);
    ctx.quadraticCurveTo(-7.5, -12.4 + wave, -4.2, -13.2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  } else if (pack === 'tactical_pack') {
    // Modern military rucksack + radio antenna
    ctx.fillStyle = '#3f6212';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.7;
    ctx.fillRect(-6.0, -7.8, 3.4, 6.2);
    ctx.strokeRect(-6.0, -7.8, 3.4, 6.2);
    ctx.fillStyle = '#4d7c0f';
    ctx.fillRect(-5.7, -4.4, 2.8, 2.2);
    // Comms antenna
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-5.0, -7.8);
    ctx.lineTo(-6.2, -14.5);
    ctx.stroke();
  } else if (pack === 'jet_pack') {
    // Sleek exo thruster pack with glowing cyan/violet exhaust vents
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.75;
    ctx.fillRect(-6.4, -8.4, 3.8, 6.8);
    ctx.strokeRect(-6.4, -8.4, 3.8, 6.8);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-6.0, -7.6, 2.8, 1.8);
    const glow = clamp(0.45 + 0.35 * Math.sin(timeSec * 9.0) + 0.35 * nightAlpha, 0, 1);
    drawEllipse(ctx, -4.6, -1.0, 1.5, 2.2, `rgba(34,211,238,${glow.toFixed(3)})`);
    drawEllipse(ctx, -4.6, -1.3, 0.7, 1.1, '#ffffff');
  }
}

/* -------------------------------------------------------------------------- */
/* Armor & Torso Slot                                                         */
/* -------------------------------------------------------------------------- */

function drawArmorTorso(ctx, armor, teamColor, nightAlpha) {
  const tunicDark = shadeColor(teamColor, 0.72);
  const skin = '#f5cfa0';

  if (armor === 'pelt') {
    // Bare torso + diagonal animal fur pelt sash
    ctx.fillStyle = skin;
    ctx.strokeStyle = 'rgba(15,23,42,0.45)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(-3.4, 0);
    ctx.lineTo(-2.9, -7.8);
    ctx.lineTo(2.9, -7.8);
    ctx.lineTo(3.4, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Fur pelt sash
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.moveTo(-3.2, -7.8);
    ctx.lineTo(0.2, -7.8);
    ctx.lineTo(3.4, -0.6);
    ctx.lineTo(-2.6, -0.2);
    ctx.closePath();
    ctx.fill();
    // Team tribal warp-belt
    ctx.fillStyle = teamColor;
    ctx.fillRect(-3.4, -1.8, 6.8, 1.6);
  } else if (armor === 'bronze_cuirass') {
    // Sculpted bronze breastplate over team tunic skirt
    ctx.fillStyle = teamColor;
    ctx.fillRect(-3.5, -2.0, 7.0, 2.6);
    ctx.fillStyle = '#d97706';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(-3.2, -1.5);
    ctx.lineTo(-3.0, -8.0);
    ctx.lineTo(3.0, -8.0);
    ctx.lineTo(3.2, -1.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Highlight ridge
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(-1.8, -6.2);
    ctx.lineTo(1.8, -6.2);
    ctx.stroke();
  } else if (armor === 'plate_mail') {
    // Polished steel cuirass, pauldrons & team surcoat tabard
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(-3.5, 0);
    ctx.lineTo(-3.2, -8.2);
    ctx.lineTo(3.2, -8.2);
    ctx.lineTo(3.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Team surcoat strip
    ctx.fillStyle = teamColor;
    ctx.fillRect(-1.4, -7.8, 2.8, 7.8);
    // Steel pauldrons
    drawEllipse(ctx, -3.2, -7.4, 2.0, 1.6, '#cbd5e1', '#334155', 0.6);
    drawEllipse(ctx, 3.0, -7.4, 2.0, 1.6, '#cbd5e1', '#334155', 0.6);
  } else if (armor === 'uniform_coat') {
    // Buttoned Napoleonic/colonial coat with white cross-belts & lapels
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = 'rgba(15,23,42,0.5)';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(-3.8, 1.2);
    ctx.lineTo(-3.0, -8.0);
    ctx.lineTo(3.0, -8.0);
    ctx.lineTo(3.8, 1.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // White cross-belts
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-2.6, -7.6);
    ctx.lineTo(2.8, -0.6);
    ctx.moveTo(2.6, -7.6);
    ctx.lineTo(-2.8, -0.6);
    ctx.stroke();
    // Brass buttons
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-0.5, -6.2, 1.0, 1.0);
    ctx.fillRect(-0.5, -4.0, 1.0, 1.0);
    ctx.fillRect(-0.5, -1.8, 1.0, 1.0);
  } else if (armor === 'tactical_vest') {
    // Modern combat fatigues + Kevlar plate carrier + team shoulder patch
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.65;
    ctx.fillRect(-3.4, -8.0, 6.8, 8.0);
    ctx.strokeRect(-3.4, -8.0, 6.8, 8.0);
    // Plate carrier vest
    ctx.fillStyle = '#475569';
    ctx.fillRect(-2.8, -7.2, 5.6, 5.4);
    // Ammo pouches
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-2.4, -3.4, 1.8, 2.0);
    ctx.fillRect(0.4, -3.4, 1.8, 2.0);
    // Team shoulder stripe
    ctx.fillStyle = teamColor;
    ctx.fillRect(-3.4, -7.8, 1.8, 1.8);
    ctx.fillRect(1.6, -7.8, 1.8, 1.8);
  } else if (armor === 'exo_plate') {
    // Sleek sci-fi composite exo-rig with glowing chest core
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(-3.6, 0);
    ctx.lineTo(-3.5, -8.4);
    ctx.lineTo(3.5, -8.4);
    ctx.lineTo(3.6, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // White-ceramic chest plate & team trim
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-2.6, -7.8, 5.2, 4.4);
    ctx.fillStyle = teamColor;
    ctx.fillRect(-3.5, -8.2, 1.4, 3.2);
    ctx.fillRect(2.1, -8.2, 1.4, 3.2);
    // Glowing power core
    const coreA = clamp(0.65 + 0.35 * nightAlpha, 0, 1);
    drawEllipse(ctx, 0, -5.6, 1.4, 1.4, `rgba(34,211,238,${coreA.toFixed(3)})`);
    drawEllipse(ctx, 0, -5.6, 0.6, 0.6, '#ffffff');
  } else {
    // leather_tunic default
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = tunicDark;
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(-3.4, 0);
    ctx.lineTo(-2.8, -7.8);
    ctx.lineTo(2.8, -7.8);
    ctx.lineTo(3.4, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-3.3, -2.0, 6.6, 1.3);
  }
}

/* -------------------------------------------------------------------------- */
/* Headgear Slot                                                              */
/* -------------------------------------------------------------------------- */

function drawHeadAndHeadgear(ctx, headgear, teamColor, nightAlpha, headTilt) {
  ctx.save();
  ctx.translate(0, -10.2);
  ctx.rotate(headTilt);

  // Head base
  drawEllipse(ctx, 0, 0, 2.7, 2.7, '#f5cfa0', 'rgba(15,23,42,0.35)', 0.55);

  if (headgear === 'headband') {
    // Wild hair + team cloth headband with trailing knot
    ctx.fillStyle = '#451a03';
    ctx.beginPath();
    ctx.arc(0, -0.8, 2.7, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = teamColor;
    ctx.fillRect(-2.8, -1.6, 5.6, 1.1);
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(-2.8, -1.1);
    ctx.lineTo(-5.0, -0.2);
    ctx.stroke();
  } else if (headgear === 'bronze_helm') {
    // Crested Corinthian/hoplite bronze helmet
    ctx.fillStyle = '#d97706';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.arc(0, -0.5, 3.0, Math.PI * 0.9, Math.PI * 2.1);
    ctx.fill();
    ctx.stroke();
    // Horsehair team crest
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.moveTo(-2.4, -3.2);
    ctx.quadraticCurveTo(0, -6.2, 2.6, -3.0);
    ctx.closePath();
    ctx.fill();
  } else if (headgear === 'plumed_helm') {
    // Steel knight/swordsman helm with visor slit & sweeping team plume
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.arc(0, -0.4, 3.1, Math.PI * 0.85, Math.PI * 2.15);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0.4, -0.8, 2.4, 0.9);
    // Sweeping team plume
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.moveTo(-0.5, -3.4);
    ctx.quadraticCurveTo(-4.5, -6.2, -6.2, -2.0);
    ctx.quadraticCurveTo(-3.2, -3.6, 0.8, -3.2);
    ctx.closePath();
    ctx.fill();
  } else if (headgear === 'shako_hat') {
    // Tall shako/bicorne hat with brass badge & team cockade
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.6;
    ctx.fillRect(-3.2, -5.6, 6.4, 4.2);
    ctx.strokeRect(-3.2, -5.6, 6.4, 4.2);
    // Peak visor
    ctx.fillRect(-3.0, -1.8, 7.2, 1.0);
    // Brass plate & team pompon
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0.4, -4.4, 1.8, 1.8);
    drawEllipse(ctx, 0.8, -6.2, 1.3, 1.3, teamColor);
  } else if (headgear === 'tactical_helmet') {
    // Modern combat helmet + night-vision visor
    ctx.fillStyle = '#3f6212';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.arc(-0.2, -0.6, 3.2, Math.PI * 0.88, Math.PI * 2.12);
    ctx.fill();
    ctx.stroke();
    // Tactical goggles / NVG visor
    const nvgGlow = nightAlpha > 0.15;
    ctx.fillStyle = nvgGlow ? '#4ade80' : '#0f172a';
    ctx.fillRect(0.4, -1.2, 2.8, 1.4);
    if (nvgGlow) {
      drawEllipse(ctx, 2.2, -0.5, 2.6, 1.8, `rgba(74,222,128,${(0.35 * nightAlpha).toFixed(3)})`);
    }
  } else if (headgear === 'exo_visor') {
    // Sealed futuristic sci-fi exo helmet with glowing cyan/violet visor
    drawEllipse(ctx, 0, -0.2, 3.2, 3.1, '#e2e8f0', '#334155', 0.7);
    const visorAlpha = clamp(0.65 + 0.35 * nightAlpha, 0, 1);
    ctx.fillStyle = `rgba(34,211,238,${visorAlpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(0.2, -1.8);
    ctx.lineTo(3.4, -1.0);
    ctx.lineTo(3.0, 1.0);
    ctx.lineTo(0.2, 0.6);
    ctx.closePath();
    ctx.fill();
    if (nightAlpha > 0.15) {
      drawEllipse(ctx, 2.4, -0.3, 3.8, 2.2, `rgba(34,211,238,${(0.32 * nightAlpha).toFixed(3)})`);
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Offhand Shield Slot                                                        */
/* -------------------------------------------------------------------------- */

function drawOffhandSlot(ctx, offhand, teamColor, nightAlpha, leftArm) {
  if (!offhand || offhand === 'none') return;

  ctx.save();
  ctx.translate(-3.4 + Math.sin(leftArm) * 1.4, -4.0);

  if (offhand === 'wood_buckler') {
    drawEllipse(ctx, 0, 0, 2.8, 3.2, '#92400e', '#451a03', 0.9);
    drawEllipse(ctx, 0, 0, 1.0, 1.1, '#cbd5e1');
  } else if (offhand === 'round_shield') {
    // Hoplite bronze-rimmed round shield with team face
    drawEllipse(ctx, 0, 0, 3.2, 4.4, teamColor, '#d97706', 1.2);
    drawEllipse(ctx, 0, 0, 1.2, 1.6, '#fde68a');
  } else if (offhand === 'kite_shield') {
    // Medieval kite/tower shield with team emblem
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(-3.2, -4.4);
    ctx.lineTo(3.0, -4.4);
    ctx.lineTo(2.8, 1.2);
    ctx.lineTo(-0.1, 5.2);
    ctx.lineTo(-3.0, 1.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Cross emblem
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-0.1, -3.5); ctx.lineTo(-0.1, 3.4);
    ctx.moveTo(-2.1, -1.2); ctx.lineTo(1.9, -1.2);
    ctx.stroke();
  } else if (offhand === 'riot_shield') {
    // Modern ballistic riot shield with transparent viewport
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 0.9;
    ctx.fillRect(-3.0, -5.2, 5.6, 9.6);
    ctx.strokeRect(-3.0, -5.2, 5.6, 9.6);
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(-2.1, -3.8, 3.8, 2.0);
  } else if (offhand === 'holo_shield') {
    // Translucent cyan holographic energy shield
    const a = clamp(0.45 + 0.4 * nightAlpha, 0.35, 0.92);
    ctx.fillStyle = `rgba(34,211,238,${(a * 0.42).toFixed(3)})`;
    ctx.strokeStyle = `rgba(103,232,249,${a.toFixed(3)})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, -5.8);
    ctx.lineTo(3.4, -3.4);
    ctx.lineTo(3.4, 2.6);
    ctx.lineTo(0, 5.4);
    ctx.lineTo(-3.4, 2.6);
    ctx.lineTo(-3.4, -3.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Weapon Slot & Attack Animations                                            */
/* -------------------------------------------------------------------------- */

function drawWeaponSlot(ctx, weapon, pose, teamColor, nightAlpha, timeSec) {
  ctx.save();
  ctx.translate(2.2, -6.2);

  const armRot = pose.isAttack ? pose.weaponAngle * 0.72 : pose.rightArm * 0.65;
  ctx.rotate(armRot);

  // Front arm
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(3.6, 2.4);
  ctx.stroke();

  if (weapon === 'spiked_club') {
    // Heavy spiked wooden/stone club
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(2.8, 2.2);
    ctx.lineTo(10.0, -4.0);
    ctx.stroke();
    drawEllipse(ctx, 10.4, -4.3, 2.7, 2.0, '#92400e', '#451a03', 0.7);
    // Stone spikes
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(11.6, -6.2, 1.5, 1.5);
    ctx.fillRect(8.4, -6.6, 1.4, 1.4);
    ctx.fillRect(11.8, -3.2, 1.5, 1.4);
    if (pose.isAttack && pose.hitFlash) {
      // Overhead smash motion arc
      ctx.strokeStyle = 'rgba(251,191,36,0.58)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(4, 0, 10.5, -1.5, 0.35);
      ctx.stroke();
    }
  } else if (weapon === 'bronze_spear') {
    // Long bronze/iron spear with team pennant thrusting forward
    const thrust = pose.weaponThrust * 6.0;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-3.5 + thrust, 3.0);
    ctx.lineTo(13.5 + thrust, -1.0);
    ctx.stroke();
    // Team pennant near tip
    const wave = Math.sin(timeSec * 6.0) * 1.1;
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.moveTo(9.5 + thrust, -0.1);
    ctx.lineTo(12.2 + thrust, 2.6 + wave);
    ctx.lineTo(11.5 + thrust, -0.5);
    ctx.closePath();
    ctx.fill();
    // Gleaming spearhead
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(13.2 + thrust, -2.2);
    ctx.lineTo(17.8 + thrust, -1.1);
    ctx.lineTo(13.2 + thrust, 0.4);
    ctx.closePath();
    ctx.fill();
  } else if (weapon === 'steel_sword') {
    // Gleaming broadsword / gladius
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(2.4, 3.6);
    ctx.lineTo(5.6, 0.4);
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(4.0, 1.5);
    ctx.lineTo(13.4, -7.2);
    ctx.lineTo(14.8, -6.2);
    ctx.lineTo(5.2, 2.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Translucent metallic slash arc during attack
    if (pose.isAttack && pose.hitFlash) {
      ctx.strokeStyle = 'rgba(226,232,240,0.82)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(4, 1, 13.0, -1.35, 0.45);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(56,189,248,0.45)';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.arc(4, 1, 12.2, -1.2, 0.35);
      ctx.stroke();
    }
  } else if (weapon === 'bayonet_musket') {
    // Long wooden stock + steel barrel + triangular bayonet
    const rec = pose.recoilOffset;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-1.0 - rec, 2.5);
    ctx.lineTo(6.2 - rec, 1.3);
    ctx.stroke();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(5.0 - rec, 1.5);
    ctx.lineTo(14.2 - rec, 0.4);
    ctx.stroke();
    // Steel bayonet
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(13.2 - rec, 1.0);
    ctx.lineTo(17.6 - rec, 0.5);
    ctx.stroke();

    // Flintlock spark + puff of white black-powder smoke on attack
    if (pose.emitMuzzle) {
      drawEllipse(ctx, 15.2 - rec, 0.3, 3.0, 1.8, '#fb923c');
      drawEllipse(ctx, 14.8 - rec, 0.3, 1.5, 1.0, '#fef9c3');
    }
    if (pose.emitSmoke) {
      ctx.fillStyle = 'rgba(241,245,249,0.68)';
      ctx.beginPath();
      ctx.arc(16.5 - rec, -0.5, 3.2, 0, TWO_PI);
      ctx.arc(19.5 - rec, -2.0, 2.5, 0, TWO_PI);
      ctx.fill();
    }
  } else if (weapon === 'assault_rifle') {
    // Modern tactical assault rifle with magazine & optic
    const rec = pose.recoilOffset;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-0.5 - rec, 0.6, 11.5, 2.2);
    ctx.fillStyle = '#334155';
    ctx.fillRect(4.5 - rec, 2.6, 1.6, 2.6); // magazine
    ctx.fillRect(3.2 - rec, -0.6, 3.0, 1.2); // optic
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(11.0 - rec, 1.6);
    ctx.lineTo(14.5 - rec, 1.6);
    ctx.stroke();

    // Night weapon-light cone when nightAlpha > 0.15
    if (nightAlpha > 0.15) {
      ctx.fillStyle = `rgba(254,249,195,${(0.24 * nightAlpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(13.5 - rec, 2.2);
      ctx.lineTo(28 - rec, -2.5);
      ctx.lineTo(28 - rec, 6.8);
      ctx.closePath();
      ctx.fill();
    }
    if (pose.emitMuzzle) {
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.moveTo(14.5 - rec, 0.4);
      ctx.lineTo(20.5 - rec, 1.6);
      ctx.lineTo(14.5 - rec, 2.8);
      ctx.closePath();
      ctx.fill();
      drawEllipse(ctx, 16.0 - rec, 1.6, 1.8, 1.0, '#fef9c3');
    }
  } else if (weapon === 'pulse_rifle') {
    // Sci-fi pulse rifle with cyan plasma rail glow
    const rec = pose.recoilOffset * 0.6;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-0.5 - rec, 0.2, 13.5, 2.8);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(1.5 - rec, -0.4, 9.0, 1.2);
    const coilA = clamp(0.65 + 0.35 * nightAlpha, 0, 1);
    ctx.fillStyle = `rgba(34,211,238,${coilA.toFixed(3)})`;
    ctx.fillRect(4.5 - rec, 1.0, 7.5, 1.1);

    if (nightAlpha > 0.15) {
      ctx.fillStyle = `rgba(34,211,238,${(0.22 * nightAlpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(13.0 - rec, 1.6);
      ctx.lineTo(28 - rec, -2.2);
      ctx.lineTo(28 - rec, 5.4);
      ctx.closePath();
      ctx.fill();
    }
    if (pose.emitMuzzle) {
      drawEllipse(ctx, 15.5 - rec, 1.6, 4.2, 2.2, 'rgba(34,211,238,0.85)');
      drawEllipse(ctx, 15.0 - rec, 1.6, 1.8, 1.0, '#ffffff');
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Public Entry Point                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Render an articulated 2.5D infantry character with class-specific details,
 * inventory slot overrides, attack animations, and night emissive lighting.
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
export function drawInfantryModel(ctx, unit, opts = {}) {
  if (!ctx) return;

  const x = safeNum(opts?.x, 0);
  const y = safeNum(opts?.y, 0);
  const scale = safeNum(opts?.scale, 1);
  if (!(scale > 0)) return;

  const eraIndex = clamp(safeNum(opts?.eraIndex, 0), 0, 7);
  const nightAlpha = clamp(safeNum(opts?.nightAlpha, 0), 0, 1);
  const timeSec = safeNum(opts?.timeSec, 0);
  const teamColor = typeof opts?.teamColor === 'string' && opts.teamColor.length > 0
    ? opts.teamColor
    : '#3b82f6';
  const selected = Boolean(opts?.selected || unit?.selected);

  const typeId = unit?.typeId || unit?.id || 'infantry';
  const inventory = opts?.inventory || unit?.inventory || null;
  const gear = resolveLoadout(typeId, eraIndex, inventory);
  const pose = resolvePose(unit, opts?.animPose || null, timeSec);
  if (pose.alpha <= 0.01) return;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha *= pose.alpha;

  // 1. Contact shadow
  drawEllipse(ctx, 0, 1.4, 6.8, 3.2, 'rgba(15,23,42,0.34)');

  // 2. Optional RTS selection ring
  if (selected) {
    const pulse = 1 + Math.sin(timeSec * 5.0) * 0.06;
    drawEllipse(ctx, 0, 1.2, 9.8 * pulse, 4.9 * pulse, 'rgba(16,185,129,0.18)', '#34d399', 1.4);
    drawEllipse(ctx, 0, 1.2, 8.2 * pulse, 4.1 * pulse, null, '#facc15', 0.8);
  }

  // 3. Directional facing + death collapse + vertical bob
  ctx.save();
  ctx.scale(pose.facing, 1);
  if (pose.collapseAngle > 0) {
    ctx.rotate(pose.collapseAngle);
  }

  // Footstep dust puffs
  if (pose.dustPuff) {
    ctx.fillStyle = 'rgba(214,211,209,0.62)';
    ctx.beginPath();
    ctx.arc(-3.6, 0.6, 2.0, 0, TWO_PI);
    ctx.arc(-5.8, -0.4, 1.3, 0, TWO_PI);
    ctx.fill();
  }

  ctx.translate(0, pose.bobY + pose.crouch * 3.0);

  // 4. Articulated legs & boots/greaves
  const bootCol = gear.armor === 'plate_mail' ? '#64748b' : gear.armor === 'exo_plate' ? '#0f172a' : '#334155';
  const lFootX = -1.6 + Math.sin(pose.leftLeg) * 4.2;
  const rFootX = 1.6 + Math.sin(pose.rightLeg) * 4.2;
  ctx.strokeStyle = bootCol;
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.5, -5.8);
  ctx.lineTo(lFootX, 0.2);
  ctx.moveTo(1.5, -5.8);
  ctx.lineTo(rFootX, 0.2);
  ctx.stroke();

  // 5. Torso group (pack -> back arm -> armor -> head/headgear -> offhand -> weapon)
  ctx.save();
  ctx.translate(0, -5.8);
  ctx.rotate(pose.torsoLean);

  // Pack / Banner slot behind torso
  drawPackSlot(ctx, gear.pack, teamColor, nightAlpha, timeSec);

  // Back arm
  ctx.strokeStyle = shadeColor(teamColor, 0.72);
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-2.0, -6.2);
  ctx.lineTo(-2.0 + Math.sin(pose.leftArm) * 4.2, -2.0 + Math.cos(pose.leftArm) * 1.4);
  ctx.stroke();

  // Layered armor & torso
  drawArmorTorso(ctx, gear.armor, teamColor, nightAlpha);

  // Head & headgear
  drawHeadAndHeadgear(ctx, gear.headgear, teamColor, nightAlpha, pose.headTilt);

  // Offhand shield
  drawOffhandSlot(ctx, gear.offhand, teamColor, nightAlpha, pose.leftArm);

  // Early-era subtle warm ember/torchlight glint at night
  if (nightAlpha > 0.15 && eraIndex < 4) {
    const glint = (0.28 + 0.16 * Math.sin(timeSec * 8.0)) * nightAlpha;
    drawEllipse(ctx, 2.2, -5.2, 4.4, 4.4, `rgba(251,146,60,${glint.toFixed(3)})`);
  }

  // Main weapon & attack animation
  drawWeaponSlot(ctx, gear.weapon, pose, teamColor, nightAlpha, timeSec);

  ctx.restore(); // torso group
  ctx.restore(); // facing group

  // 6. Health bar above damaged or selected infantry
  const hasHp = Number.isFinite(unit?.hp) && Number.isFinite(unit?.maxHp) && unit.maxHp > 0;
  if (hasHp && !pose.isDead && (selected || unit.hp < unit.maxHp)) {
    const ratio = clamp(unit.hp / unit.maxHp, 0, 1);
    const barW = 16;
    const barY = -21;
    ctx.fillStyle = 'rgba(15,23,42,0.82)';
    ctx.fillRect(-barW * 0.5 - 0.8, barY - 0.8, barW + 1.6, 4.6);
    ctx.fillStyle = ratio <= 0.28 ? '#ef4444' : ratio <= 0.6 ? '#facc15' : '#22c55e';
    ctx.fillRect(-barW * 0.5, barY, barW * ratio, 3.0);
  }

  ctx.restore();
}

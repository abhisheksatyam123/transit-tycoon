/**
 * Dedicated High-Detail 2.5D Articulated Archer Model & Animation Rig.
 *
 * Pure Canvas2D procedural art (zero raster assets, zero DOM globals).
 * Supports Era 0..7 visual progression (Stone Hunter -> Recurve Archer ->
 * Medieval Longbowman/Crossbowman -> Marksman -> AI/Singularity Rail-Sniper),
 * explicit inventory gear slot overrides (weapon, headgear, armor, offhand, pack),
 * articulated bow-draw/twang/recoil mechanics, and night emissives.
 */

import { computeUnitPose } from '../civAnim.js';

const TWO_PI = Math.PI * 2;
const INK = '#2e1c0d';
const INK_SOFT = 'rgba(46, 28, 13, 0.72)';
const SKIN = '#eebd8f';

/**
 * Supported Archer visual progression variants across eras.
 * @type {ReadonlyArray<string>}
 */
export const ARCHER_MODEL_VARIANTS = Object.freeze([
  'stone_hunter',
  'recurve_archer',
  'longbowman',
  'crossbowman',
  'marksman',
  'rail_sniper',
]);

/* -------------------------------------------------------------------------- */
/* Numeric & Color Helpers                                                    */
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

/* -------------------------------------------------------------------------- */
/* Loadout Resolution                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Resolve default era-based Archer loadout and apply any explicit inventory overrides.
 */
function resolveLoadout(eraIndex, unit, invOverride) {
  const era = clamp(Math.round(num(eraIndex, 0)), 0, 7);
  const variant = typeof unit?.variant === 'string' ? unit.variant : null;
  let defaults;

  if (variant === 'crossbowman') {
    defaults = {
      variant: 'crossbowman',
      weapon: 'crossbow',
      headgear: 'kettle_helm',
      armor: 'chainmail',
      offhand: 'steel_quiver',
      pack: 'ranger_cloak',
    };
  } else if (era <= 0) {
    defaults = {
      variant: 'stone_hunter',
      weapon: 'shortbow',
      headgear: 'none',
      armor: 'pelt',
      offhand: 'reed_quiver',
      pack: 'none',
    };
  } else if (era <= 2) {
    defaults = {
      variant: 'recurve_archer',
      weapon: 'recurve_bow',
      headgear: 'feathered_cap',
      armor: 'leather_tunic',
      offhand: 'leather_quiver',
      pack: 'none',
    };
  } else if (era === 3) {
    defaults = {
      variant: 'longbowman',
      weapon: 'longbow',
      headgear: 'hood',
      armor: 'chainmail',
      offhand: 'leather_quiver',
      pack: 'ranger_cloak',
    };
  } else if (era <= 5) {
    defaults = {
      variant: 'marksman',
      weapon: 'scoped_rifle',
      headgear: 'feathered_cap',
      armor: 'tactical_vest',
      offhand: 'steel_quiver',
      pack: 'ammo_pack',
    };
  } else {
    defaults = {
      variant: 'rail_sniper',
      weapon: 'plasma_bow',
      headgear: 'optic_visor',
      armor: 'exo_plate',
      offhand: 'energy_cell_pack',
      pack: 'stealth_cape',
    };
  }

  const inv = invOverride || unit?.inventory || null;
  if (!inv || typeof inv !== 'object') return defaults;

  return {
    variant: defaults.variant,
    weapon: typeof inv.weapon === 'string' ? inv.weapon : defaults.weapon,
    headgear: typeof inv.headgear === 'string' ? inv.headgear : defaults.headgear,
    armor: typeof inv.armor === 'string' ? inv.armor : defaults.armor,
    offhand: typeof inv.offhand === 'string' ? inv.offhand : defaults.offhand,
    pack: typeof inv.pack === 'string' ? inv.pack : defaults.pack,
  };
}

/**
 * Derive smooth bow-draw pull (0..1), release twang vibration, and firing flash
 * from `animPose`, `unit.action`, and `timeSec`.
 */
function resolveAttackKinematics(unit, pose, timeSec) {
  const isAttacking =
    unit?.action === 'attack' ||
    pose?.action === 'attack' ||
    num(pose?.drawPull, 0) > 0.01 ||
    num(pose?.attackPhase, 0) > 0.01 ||
    num(pose?.swing, 0) > 0.01;

  if (!isAttacking) {
    return { drawPull: 0, twang: 0, firing: false, recoil: 0 };
  }

  // Prefer explicit attackPhase / swing if provided by caller
  if (Number.isFinite(pose?.attackPhase) || Number.isFinite(pose?.swing)) {
    const p = clamp(num(pose?.attackPhase, num(pose?.swing, 0)), 0, 1);
    if (p < 0.62) {
      const pull = Math.sin((p / 0.62) * (Math.PI * 0.5));
      return { drawPull: pull, twang: 0, firing: false, recoil: 0 };
    }
    const rel = (p - 0.62) / 0.38;
    const twang = Math.exp(-rel * 6) * Math.sin(rel * 28);
    const firing = rel < 0.25;
    const recoil = Math.exp(-rel * 5.5) * 2.4;
    return { drawPull: Math.max(0, 1 - rel * 5), twang, firing, recoil };
  }

  // Otherwise use civAnim's drawPull + phase
  const pull = clamp(num(pose?.drawPull, 0), 0, 1);
  const phase = clamp(num(pose?.phase, (timeSec * 1.2) % 1), 0, 1);
  if (phase >= 0.58 && phase < 0.78) {
    const rel = (phase - 0.58) / 0.2;
    const twang = Math.exp(-rel * 5) * Math.sin(rel * 26);
    return {
      drawPull: pull,
      twang,
      firing: rel < 0.42,
      recoil: num(pose?.recoilOffset, (1 - rel) * 2.0),
    };
  }
  return { drawPull: pull, twang: 0, firing: false, recoil: num(pose?.recoilOffset, 0) };
}

/* -------------------------------------------------------------------------- */
/* Gear & Body Layer Renderers                                                */
/* -------------------------------------------------------------------------- */

function drawBackPackAndCloak(ctx, pack, teamColor, strideSwing, timeSec) {
  if (pack === 'none') return;

  if (pack === 'ranger_cloak' || pack === 'stealth_cape') {
    const isStealth = pack === 'stealth_cape';
    const sway = Math.sin(timeSec * 4.2) * 0.9 + strideSwing * 1.4;
    ctx.fillStyle = isStealth ? '#1e293b' : '#5f5642';
    ctx.strokeStyle = isStealth ? '#38bdf8' : INK;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-2.5, -7.8);
    ctx.lineTo(-6.2 - sway * 0.5, 1.5);
    ctx.quadraticCurveTo(-3.2 - sway * 0.3, 3.0, -0.5, 1.2);
    ctx.lineTo(1.2, -7.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Team trim edge along cloak
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-2.8, -7.2);
    ctx.lineTo(-5.8 - sway * 0.45, 0.8);
    ctx.stroke();
  } else if (pack === 'ammo_pack') {
    ctx.fillStyle = '#6f5134';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.85;
    ctx.fillRect(-5.6, -7.4, 3.0, 5.2);
    ctx.strokeRect(-5.6, -7.4, 3.0, 5.2);
    // Brass ammo clasp
    ctx.fillStyle = '#d4a63a';
    ctx.fillRect(-5.3, -5.2, 2.4, 1.0);
  }
}

function drawOffhandQuiver(ctx, offhand, teamColor, nightAlpha, timeSec) {
  if (!offhand || offhand === 'none') return;

  ctx.save();
  ctx.translate(-3.4, -5.0);
  ctx.rotate(-0.28);

  if (offhand === 'energy_cell_pack') {
    // Sleek glowing cyan power cell pack
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 0.7;
    ctx.fillRect(-1.8, -3.6, 3.4, 6.4);
    ctx.strokeRect(-1.8, -3.6, 3.4, 6.4);

    const pulse = 0.65 + 0.35 * Math.sin(timeSec * 6);
    ctx.fillStyle = `rgba(34, 211, 238, ${pulse.toFixed(2)})`;
    ctx.fillRect(-1.1, -2.6, 2.0, 4.4);
    if (nightAlpha > 0.15) {
      drawGlow(ctx, 0, -0.4, 5.2, `rgba(34, 211, 238, ${(0.5 * nightAlpha).toFixed(3)})`);
    }
  } else {
    // Reed, leather, or steel quiver with individual visible arrow shafts & team fletchings
    const bodyCol =
      offhand === 'reed_quiver'
        ? '#b45309'
        : offhand === 'steel_quiver'
          ? '#64748b'
          : '#78350f';
    const rimCol = offhand === 'steel_quiver' ? '#cbd5e1' : '#d97706';

    ctx.fillStyle = bodyCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-1.5, -3.2);
    ctx.lineTo(1.7, -3.2);
    ctx.lineTo(1.1, 3.2);
    ctx.lineTo(-1.1, 3.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = rimCol;
    ctx.fillRect(-1.6, -3.5, 3.4, 1.0);

    // 3 individual arrow shafts with team-colored fletchings sticking out
    const arrows = [-0.9, 0.1, 1.0];
    for (let i = 0; i < arrows.length; i++) {
      const ax = arrows[i];
      ctx.strokeStyle = '#d6a36c';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(ax, -3.3);
      ctx.lineTo(ax - 0.3, -6.2 - (i % 2) * 0.6);
      ctx.stroke();

      // Team-colored fletching feathers
      ctx.fillStyle = i === 1 ? '#f8fafc' : teamColor;
      ctx.fillRect(ax - 1.0, -6.4 - (i % 2) * 0.6, 1.4, 1.4);
    }
  }

  ctx.restore();
}

function drawArmorTorso(ctx, armor, teamColor) {
  let primary = '#8d806a';
  let highlight = '#a79a82';
  let accent = teamColor;

  if (armor === 'pelt') {
    primary = '#8d6238';
    highlight = '#a97949';
    accent = teamColor;
  } else if (armor === 'leather_tunic') {
    primary = '#8a6943';
    highlight = '#a68258';
    accent = teamColor;
  } else if (armor === 'chainmail') {
    primary = '#9aa3ad';
    highlight = '#bcc4ce';
    accent = teamColor;
  } else if (armor === 'tactical_vest') {
    primary = '#4f6535';
    highlight = '#647d44';
    accent = teamColor;
  } else if (armor === 'exo_plate') {
    primary = '#283344';
    highlight = '#475569';
    accent = '#22d3ee';
  }

  // Torso base silhouette (warm sepia outline)
  ctx.fillStyle = primary;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(-3.4, 0.2);
  ctx.lineTo(-2.9, -7.8);
  ctx.lineTo(2.9, -7.8);
  ctx.lineTo(3.4, 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Sunlit front directional highlight
  ctx.fillStyle = highlight;
  ctx.fillRect(-1.8, -7.4, 2.2, 6.6);

  if (armor === 'pelt') {
    // Diagonal team sash + rawhide belt
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-2.8, -7.5);
    ctx.lineTo(-0.5, -7.5);
    ctx.lineTo(2.8, -0.4);
    ctx.lineTo(1.0, -0.4);
    ctx.closePath();
    ctx.fill();
  } else if (armor === 'chainmail') {
    // Team heraldic sash strip + leather belt
    ctx.fillStyle = accent;
    ctx.fillRect(-1.4, -7.5, 2.8, 7.2);
    ctx.fillStyle = '#4e3118';
    ctx.fillRect(-3.2, -1.8, 6.4, 1.3);
  } else if (armor === 'tactical_vest') {
    // Bandolier strap across chest + team shoulder trim
    ctx.fillStyle = accent;
    ctx.fillRect(-2.9, -7.6, 5.8, 1.5);
    ctx.strokeStyle = '#5c3a1b';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-2.6, -7.2);
    ctx.lineTo(2.6, -0.6);
    ctx.stroke();
  } else if (armor === 'exo_plate') {
    // Team pauldron + sleek cyan chest core line
    ctx.fillStyle = teamColor;
    ctx.fillRect(-3.1, -7.8, 6.2, 2.0);
    ctx.fillStyle = accent;
    ctx.fillRect(-0.8, -5.2, 2.2, 3.2);
  } else {
    // Earthy wool/leather gambeson + bold team collar/sash + stitched leather belt
    ctx.fillStyle = accent;
    ctx.fillRect(-2.8, -7.6, 5.6, 1.6);
    ctx.beginPath();
    ctx.moveTo(-2.6, -7.4);
    ctx.lineTo(-0.4, -7.4);
    ctx.lineTo(2.7, -0.6);
    ctx.lineTo(0.8, -0.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#4e3118';
    ctx.fillRect(-3.2, -1.6, 6.4, 1.3);
  }
}

function drawHeadAndHeadgear(ctx, headgear, teamColor, headTilt, nightAlpha, timeSec) {
  ctx.save();
  ctx.translate(0, -10.2);
  ctx.rotate(headTilt);

  // Warm natural skin head with sepia outline + crisp eye
  drawEllipse(ctx, 0, 0, 2.65, 2.65, SKIN, INK, 0.9);
  drawEllipse(ctx, 1.25, -0.1, 0.48, 0.48, INK);

  if (headgear === 'hood') {
    ctx.fillStyle = teamColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.arc(-0.3, -0.3, 3.05, Math.PI * 0.72, Math.PI * 2.02);
    ctx.lineTo(1.1, -2.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (headgear === 'feathered_cap') {
    ctx.fillStyle = '#5c4b37';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-3.4, -1.4);
    ctx.quadraticCurveTo(0, -4.4, 3.8, -1.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = teamColor;
    ctx.fillRect(-2.6, -2.1, 5.2, 0.9);
    // Plume feather
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-1.2, -3.2);
    ctx.quadraticCurveTo(-3.8, -6.2, -5.0, -4.8);
    ctx.stroke();
  } else if (headgear === 'kettle_helm') {
    // Dark hair back + iron kettle helmet with team band and sepia ink
    ctx.fillStyle = '#3b2412';
    ctx.beginPath();
    ctx.arc(-0.7, 0.2, 2.4, Math.PI * 0.7, Math.PI * 1.4);
    ctx.fill();
    ctx.fillStyle = '#9aa3ad';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0, -1.2, 2.85, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Team band around crown + flared iron brim
    ctx.fillStyle = teamColor;
    ctx.fillRect(-2.8, -2.1, 5.6, 0.95);
    ctx.fillStyle = '#6b7582';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.8;
    ctx.fillRect(-4.1, -1.35, 8.2, 1.05);
    ctx.strokeRect(-4.1, -1.35, 8.2, 1.05);
  } else if (headgear === 'optic_visor') {
    // Sleek sci-fi helmet + glowing cyan optic visor
    drawEllipse(ctx, 0, -0.2, 2.95, 2.85, '#1e293b', INK, 0.8);
    const pulse = 0.78 + 0.22 * Math.sin(timeSec * 6);
    ctx.fillStyle = `rgba(34, 211, 238, ${pulse.toFixed(2)})`;
    ctx.fillRect(0.2, -1.2, 2.8, 1.5);
    drawEllipse(ctx, 2.4, -0.45, 0.9, 0.9, '#ecfeff');
    if (nightAlpha > 0.15) {
      drawGlow(ctx, 2.4, -0.45, 5.5, `rgba(34, 211, 238, ${(0.65 * nightAlpha).toFixed(3)})`);
    }
  } else {
    // Stone hunter hair + team headband
    ctx.fillStyle = '#33200f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(0, -0.6, 2.7, Math.PI, 0);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = teamColor;
    ctx.fillRect(-2.7, -1.4, 5.4, 1.0);
  }

  ctx.restore();
}

function drawWeaponAndArms(ctx, weapon, teamColor, drawPull, twang, firing, recoil, nightAlpha, timeSec, armSwing) {
  const isBow =
    weapon === 'shortbow' ||
    weapon === 'recurve_bow' ||
    weapon === 'longbow' ||
    weapon === 'plasma_bow';
  const isCrossbow = weapon === 'crossbow';
  const isRifle = weapon === 'scoped_rifle';

  const shoulderX = 2.0;
  const shoulderY = -6.2;

  ctx.save();
  ctx.translate(shoulderX, shoulderY);

  if (isBow) {
    const isPlasma = weapon === 'plasma_bow';
    const isLong = weapon === 'longbow';
    const isRecurve = weapon === 'recurve_bow';
    const bowRadius = isLong ? 7.8 : isRecurve ? 6.4 : isPlasma ? 6.8 : 5.4;
    const bowX = 6.2 - recoil * 0.4;
    const bowY = 0.4;

    // Front bow-holding arm with leather bracer
    ctx.strokeStyle = isPlasma ? '#334155' : '#857761';
    ctx.lineWidth = 1.85;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(bowX - 0.5, bowY + 0.5);
    ctx.stroke();

    // Bracer cuff
    ctx.strokeStyle = isPlasma ? '#22d3ee' : '#78350f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(bowX - 2.4, bowY + 0.4);
    ctx.lineTo(bowX - 0.8, bowY + 0.5);
    ctx.stroke();

    // Smoothly flexing bow limbs
    const flexBack = drawPull * 2.2;
    const tipX = bowX - 1.2 - flexBack;
    const topY = bowY - bowRadius;
    const botY = bowY + bowRadius;

    ctx.strokeStyle = isPlasma ? '#38bdf8' : isLong ? '#92400e' : isRecurve ? '#b45309' : '#78350f';
    ctx.lineWidth = isLong ? 1.85 : isPlasma ? 2.0 : 1.65;
    ctx.beginPath();
    ctx.moveTo(tipX, topY);
    if (isRecurve) {
      ctx.bezierCurveTo(bowX + 3.4, topY + 2.2, bowX + 3.4, botY - 2.2, tipX, botY);
    } else {
      ctx.quadraticCurveTo(bowX + 3.0, bowY, tipX, botY);
    }
    ctx.stroke();

    if (isPlasma) {
      // Pulsing charge coil nodes on plasma bow
      const coilPulse = 0.65 + 0.35 * Math.sin(timeSec * 10);
      drawEllipse(ctx, bowX + 1.4, bowY, 1.6, 2.2, `rgba(34, 211, 238, ${coilPulse.toFixed(2)})`);
      if (nightAlpha > 0.15) {
        drawGlow(ctx, bowX + 1.4, bowY, 6.2, `rgba(34, 211, 238, ${(0.55 * nightAlpha).toFixed(3)})`);
      }
    }

    // Pulled bowstring with release twang oscillation
    const stringPullX = tipX - drawPull * 5.2 + twang * 1.8;
    ctx.strokeStyle = isPlasma ? '#67e8f9' : '#e2e8f0';
    ctx.lineWidth = isPlasma ? 1.15 : 0.75;
    ctx.beginPath();
    ctx.moveTo(tipX, topY);
    ctx.lineTo(stringPullX, bowY);
    ctx.lineTo(tipX, botY);
    ctx.stroke();

    // Rear string-drawing arm reaching cleanly to the nock point
    ctx.strokeStyle = '#6f6350';
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    ctx.moveTo(-2.6, 0.2);
    ctx.lineTo(stringPullX * 0.45 - 1.2, bowY + 1.4);
    ctx.lineTo(stringPullX, bowY);
    ctx.stroke();

    // Nocked arrow (visible when drawing or ready)
    if (drawPull > 0.04 || firing) {
      const arrowTailX = stringPullX;
      const arrowTipX = arrowTailX + 11.0;

      ctx.strokeStyle = isPlasma ? '#ecfeff' : '#d6a36c';
      ctx.lineWidth = isPlasma ? 1.3 : 1.0;
      ctx.beginPath();
      ctx.moveTo(arrowTailX, bowY);
      ctx.lineTo(arrowTipX, bowY);
      ctx.stroke();

      // Team-colored fletching
      ctx.strokeStyle = isPlasma ? '#a855f7' : teamColor;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(arrowTailX, bowY);
      ctx.lineTo(arrowTailX - 1.6, bowY - 1.4);
      ctx.moveTo(arrowTailX, bowY);
      ctx.lineTo(arrowTailX - 1.6, bowY + 1.4);
      ctx.stroke();

      // Arrowhead (fire-tipped ember at night for early/medieval bows; plasma tip for sci-fi)
      if (!isPlasma && nightAlpha > 0.15) {
        drawGlow(ctx, arrowTipX, bowY, 4.6, `rgba(251, 146, 60, ${(0.72 * nightAlpha).toFixed(3)})`);
        drawEllipse(ctx, arrowTipX, bowY, 1.35, 1.35, '#fef08a');
      } else {
        ctx.fillStyle = isPlasma ? '#22d3ee' : '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(arrowTipX - 0.6, bowY - 1.3);
        ctx.lineTo(arrowTipX + 2.2, bowY);
        ctx.lineTo(arrowTipX - 0.6, bowY + 1.3);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Rail-sniper firing flash / energy beam on release
    if (isPlasma && firing) {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.72)';
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(bowX + 3, bowY);
      ctx.lineTo(bowX + 26, bowY);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
  } else if (isCrossbow) {
    // Heavy medieval crossbow with prod & stock
    const rec = recoil * 0.5;
    ctx.strokeStyle = '#7e705b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(5.2 - rec, 1.4);
    ctx.stroke();

    // Wooden stock
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(0.8 - rec, 1.6);
    ctx.lineTo(10.2 - rec, 0.8);
    ctx.stroke();

    // Steel cross-prod
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(8.2 - rec, -3.2);
    ctx.lineTo(9.4 - rec, 0.8);
    ctx.lineTo(8.2 - rec, 4.8);
    ctx.stroke();

    // Bolt
    if (drawPull > 0.05) {
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(4.5 - rec, 0.8);
      ctx.lineTo(11.6 - rec, 0.8);
      ctx.stroke();
      if (nightAlpha > 0.15) {
        drawGlow(ctx, 11.6 - rec, 0.8, 4.0, `rgba(251, 146, 60, ${(0.65 * nightAlpha).toFixed(3)})`);
      }
    }
  } else if (isRifle) {
    // Marksman scoped rifle / carbine
    const rec = recoil;
    ctx.strokeStyle = '#3f6212';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(4.6 - rec, 1.6);
    ctx.stroke();

    // Rifle stock & barrel
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-1.0 - rec, 2.0);
    ctx.lineTo(6.0 - rec, 1.2);
    ctx.stroke();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(5.2 - rec, 1.2);
    ctx.lineTo(13.8 - rec, 0.6);
    ctx.stroke();

    // Brass / matte optic scope mounted above receiver
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(3.2 - rec, -0.9, 4.8, 1.4);
    if (nightAlpha > 0.15) {
      drawEllipse(ctx, 8.2 - rec, -0.2, 0.95, 0.95, '#38bdf8');
    }

    if (firing) {
      drawGlow(ctx, 14.5 - rec, 0.6, 5.2, 'rgba(251, 146, 60, 0.85)');
      drawEllipse(ctx, 15.2 - rec, 0.6, 2.8, 1.2, '#fef9c3');
    }
  } else {
    // Safe fallback arm swing
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(3.2 + Math.sin(armSwing) * 2.5, 2.6);
    ctx.stroke();
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Public Entry Point                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Render an ultra-detailed 2.5D articulated Archer model with era progression,
 * visible gear inventory slots, bow-draw/twang kinematics, and night emissives.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} [unit] - Unit state (`action`, `dir`, `facingX`, `animTick`, `selected`, `variant`, `inventory`)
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
 *   inventory?: {
 *     weapon?: string,
 *     headgear?: string,
 *     armor?: string,
 *     offhand?: string,
 *     pack?: string,
 *   } | null,
 * }} [opts]
 */
export function drawArcherModel(ctx, unit = {}, opts = {}) {
  if (!ctx) return;

  const x = num(opts.x, 0);
  const y = num(opts.y, 0);
  const scale = num(opts.scale, 1);
  if (!(scale > 0)) return;

  const eraIndex = num(opts.eraIndex, num(unit?.eraIndex, 0));
  const nightAlpha = clamp(num(opts.nightAlpha, num(unit?.nightAlpha, 0)), 0, 1);
  const timeSec = num(opts.timeSec, 0);
  const rawTeamColor = typeof opts.teamColor === 'string' && opts.teamColor ? opts.teamColor : '#3b82f6';
  const teamColor = mineralTeam(rawTeamColor);
  const isSelected = Boolean(opts.selected || unit?.selected);

  const pose = opts.animPose || computeUnitPose({ ...(unit || {}), typeId: 'archer' }, Math.floor(timeSec * 30));
  const alpha = clamp(num(pose?.alpha, 1), 0, 1);
  if (alpha <= 0.01) return;

  const rawFacing = Number.isFinite(unit?.facingX) ? unit.facingX : num(pose?.facing, 1);
  const facing = rawFacing < 0 ? -1 : 1;

  const loadout = resolveLoadout(eraIndex, unit, opts.inventory);
  const { drawPull, twang, firing, recoil } = resolveAttackKinematics(unit, pose, timeSec);

  const leftLeg = num(pose?.leftLeg, 0);
  const rightLeg = num(pose?.rightLeg, 0);
  const bobY = num(pose?.bobY, Math.sin(timeSec * 3.0) * 0.45);
  const torsoLean = num(pose?.torsoLean, 0);
  const headTilt = num(pose?.headTilt, 0);
  const collapseAngle = num(pose?.collapseAngle, 0);

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha *= alpha;

  // 1. Ground contact + SE cast shadow (skipped when pre-painted by civUnitModels)
  if (!opts.suppressShadow) {
    drawEllipse(ctx, 2.6, 1.6, 7.3, 3.1, 'rgba(22, 16, 10, 0.30)', null, 0, 0.16);
    drawEllipse(ctx, 0, 0.6, 4.6, 1.85, 'rgba(18, 12, 6, 0.54)');
  }

  // 2. Selection ring (warm gold + dark sepia casing)
  if (isSelected) {
    const pulse = 1 + Math.sin(timeSec * 4.6) * 0.04;
    drawEllipse(ctx, 0, 1.0, 10.0 * pulse, 5.0 * pulse, 'rgba(246, 211, 101, 0.22)', 'rgba(42, 27, 14, 0.86)', 2.2);
    drawEllipse(ctx, 0, 1.0, 10.0 * pulse, 5.0 * pulse, null, '#f6d365', 1.35);
    drawEllipse(ctx, 0, 1.0, 8.4 * pulse, 4.1 * pulse, null, 'rgba(254, 243, 199, 0.72)', 0.8);
  }

  // 3. Articulated character rig
  ctx.save();
  if (collapseAngle > 0) {
    ctx.rotate(collapseAngle * facing);
  }
  ctx.scale(facing, 1);
  ctx.translate(0, bobY);

  // Legs & boots
  const legCol = loadout.armor === 'exo_plate' ? '#0f172a' : loadout.armor === 'pelt' ? '#5c4033' : '#4a3d33';
  const bootCol = loadout.armor === 'exo_plate' ? '#38bdf8' : '#451a03';
  const lFootX = -1.6 + Math.sin(leftLeg) * 4.0;
  const rFootX = 1.6 + Math.sin(rightLeg) * 4.0;

  ctx.strokeStyle = legCol;
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.6, -6.0);
  ctx.lineTo(lFootX, 0.1);
  ctx.moveTo(1.6, -6.0);
  ctx.lineTo(rFootX, 0.1);
  ctx.stroke();

  // Boots
  drawEllipse(ctx, lFootX + 0.6, 0.3, 1.7, 0.95, bootCol, INK, 0.75);
  drawEllipse(ctx, rFootX + 0.6, 0.3, 1.7, 0.95, bootCol, INK, 0.75);

  // Upper body group (torso, cloak/pack, quiver, head, arms & weapon)
  ctx.save();
  ctx.translate(0, -6.0);
  ctx.rotate(torsoLean);

  // Back layer: cloak / pack & quiver
  drawBackPackAndCloak(ctx, loadout.pack, teamColor, Math.sin(leftLeg), timeSec);
  drawOffhandQuiver(ctx, loadout.offhand, teamColor, nightAlpha, timeSec);

  // Torso armor
  drawArmorTorso(ctx, loadout.armor, teamColor);

  // Head & headgear
  drawHeadAndHeadgear(ctx, loadout.headgear, teamColor, headTilt, nightAlpha, timeSec);

  // Front bow/weapon & articulated arms
  drawWeaponAndArms(
    ctx,
    loadout.weapon,
    teamColor,
    drawPull,
    twang,
    firing,
    recoil,
    nightAlpha,
    timeSec,
    num(pose?.rightArm, 0)
  );

  ctx.restore(); // end torso
  ctx.restore(); // end character rig
  ctx.restore(); // end root transform
}

/**
 * Dedicated High-Detail 2.5D Articulated Firearms & Sniper Models.
 *
 * Pure Canvas2D procedural art (zero raster assets, zero DOM globals).
 * Supports 7 firearms archetypes (`hand_cannoneer`, `musketeer`, `musketman`,
 * `rifleman`, `sniper`, `machine_gunner`, `rail_sniper`) with stride/aim/recoil
 * kinematics, live inventory slot overrides (`weapon`, `headgear`, `armor`,
 * `offhand`, `pack`), weapon-specific muzzle/smoke/shell/beam FX, and night
 * emissives (match-cord embers, laser-sight beams, optic visors, rail coils).
 */

import { computeUnitPose } from '../civAnim.js';

const TWO_PI = Math.PI * 2;

/**
 * Supported firearms & sniper unit model types.
 * @type {ReadonlyArray<string>}
 */
export const FIREARMS_MODEL_TYPES = Object.freeze([
  'hand_cannoneer',
  'musketeer',
  'musketman',
  'rifleman',
  'sniper',
  'machine_gunner',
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

/* -------------------------------------------------------------------------- */
/* Archetype & Loadout Resolution                                             */
/* -------------------------------------------------------------------------- */

function resolveType(unit, eraIndex) {
  const raw = typeof unit?.typeId === 'string' ? unit.typeId : typeof unit?.variant === 'string' ? unit.variant : '';
  if (FIREARMS_MODEL_TYPES.includes(raw)) return raw;
  const era = clamp(Math.round(num(eraIndex, 3)), 0, 7);
  if (era <= 2) return 'hand_cannoneer';
  if (era === 3) return 'musketeer';
  if (era <= 5) return 'rifleman';
  return 'rail_sniper';
}

function resolveLoadout(typeId, unit, invOverride) {
  let defaults;
  switch (typeId) {
    case 'hand_cannoneer':
      defaults = {
        weapon: 'handgonne',
        headgear: 'kettle_helm',
        armor: 'gambeson',
        offhand: 'powder_horn',
        pack: 'none',
      };
      break;
    case 'musketeer':
    case 'musketman':
      defaults = {
        weapon: 'flintlock_musket',
        headgear: 'bicorne',
        armor: 'uniform_coat',
        offhand: 'cartridge_box',
        pack: 'knapsack',
      };
      break;
    case 'rifleman':
      defaults = {
        weapon: 'service_rifle',
        headgear: 'brodie_helm',
        armor: 'field_uniform',
        offhand: 'ammo_pouches',
        pack: 'field_pack',
      };
      break;
    case 'sniper':
      defaults = {
        weapon: 'sniper_rifle',
        headgear: 'ghillie_hood',
        armor: 'ghillie_suit',
        offhand: 'rangefinder',
        pack: 'ghillie_cloak',
      };
      break;
    case 'machine_gunner':
      defaults = {
        weapon: 'heavy_mg',
        headgear: 'combat_helm',
        armor: 'ballistic_vest',
        offhand: 'ammo_belt',
        pack: 'ammo_box_pack',
      };
      break;
    case 'rail_sniper':
    default:
      defaults = {
        weapon: 'railgun',
        headgear: 'optic_visor',
        armor: 'exo_armor',
        offhand: 'capacitor_cell',
        pack: 'stealth_rig',
      };
      break;
  }

  const inv = invOverride || unit?.inventory || null;
  if (!inv || typeof inv !== 'object') return defaults;

  return {
    weapon: typeof inv.weapon === 'string' ? inv.weapon : defaults.weapon,
    headgear: typeof inv.headgear === 'string' ? inv.headgear : defaults.headgear,
    armor: typeof inv.armor === 'string' ? inv.armor : defaults.armor,
    offhand: typeof inv.offhand === 'string' ? inv.offhand : defaults.offhand,
    pack: typeof inv.pack === 'string' ? inv.pack : defaults.pack,
  };
}

function resolveFireKinematics(typeId, unit, pose, timeSec) {
  const isAttacking =
    unit?.action === 'attack' ||
    pose?.action === 'attack' ||
    Boolean(pose?.emitMuzzle) ||
    num(pose?.attackPhase, 0) > 0.01 ||
    num(pose?.swing, 0) > 0.01;

  if (!isAttacking) {
    return { firing: false, smoke: false, recoil: 0, burstPulse: 0 };
  }

  // Machine gunner fires rapid stuttering bursts
  if (typeId === 'machine_gunner') {
    const stutter = Math.sin(timeSec * 42);
    const firing = stutter > -0.15;
    return {
      firing,
      smoke: true,
      recoil: firing ? 1.6 + Math.abs(stutter) * 1.4 : 0.4,
      burstPulse: clamp((stutter + 1) * 0.5, 0, 1),
    };
  }

  if (Number.isFinite(pose?.attackPhase) || Number.isFinite(pose?.swing)) {
    const p = clamp(num(pose?.attackPhase, num(pose?.swing, 0)), 0, 1);
    const firing = p >= 0.45 && p < 0.65;
    const smoke = p >= 0.45 && p < 0.92;
    const recoil = p >= 0.45 ? Math.exp(-(p - 0.45) * 6.5) * 3.6 : 0;
    return { firing, smoke, recoil, burstPulse: firing ? 1 : 0 };
  }

  const firing = Boolean(pose?.emitMuzzle || pose?.hitFlash);
  const smoke = Boolean(pose?.emitSmoke || firing);
  const recoil = num(pose?.recoilOffset, firing ? 2.8 : 0);
  return { firing, smoke, recoil, burstPulse: firing ? 1 : 0 };
}

/* -------------------------------------------------------------------------- */
/* Back Pack, Armor & Headgear Layers                                         */
/* -------------------------------------------------------------------------- */

function drawPackLayer(ctx, pack, teamColor, strideSwing, timeSec) {
  if (!pack || pack === 'none') return;

  if (pack === 'ghillie_cloak') {
    const sway = Math.sin(timeSec * 3.5) * 0.7 + strideSwing * 1.1;
    ctx.fillStyle = '#365314';
    ctx.strokeStyle = '#1a2e05';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(-2.4, -8.2);
    ctx.lineTo(-6.8 - sway * 0.4, 1.4);
    ctx.lineTo(-4.2 - sway * 0.3, 2.4);
    ctx.lineTo(-1.2, 0.8);
    ctx.lineTo(1.2, -7.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Camo foliage tufts
    ctx.fillStyle = '#4d7c0f';
    ctx.fillRect(-5.8, -5.0, 2.2, 1.6);
    ctx.fillRect(-4.6, -2.0, 2.4, 1.5);
  } else if (pack === 'ammo_box_pack') {
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.7;
    ctx.fillRect(-6.2, -7.6, 3.6, 5.8);
    ctx.strokeRect(-6.2, -7.6, 3.6, 5.8);
    // Brass ammo icon band
    ctx.fillStyle = '#eab308';
    ctx.fillRect(-5.8, -5.6, 2.8, 1.4);
  } else if (pack === 'stealth_rig') {
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 0.7;
    ctx.fillRect(-5.8, -7.8, 3.0, 6.0);
    ctx.strokeRect(-5.8, -7.8, 3.0, 6.0);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(-5.0, -6.4, 1.4, 3.2);
  } else {
    // Knapsack / field pack
    ctx.fillStyle = pack === 'knapsack' ? '#78350f' : '#4d7c0f';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.65;
    ctx.fillRect(-5.4, -7.4, 2.8, 5.0);
    ctx.strokeRect(-5.4, -7.4, 2.8, 5.0);
    ctx.fillStyle = teamColor;
    ctx.fillRect(-5.2, -7.2, 2.4, 1.1);
  }
}

function drawArmorLayer(ctx, armor, teamColor, offhand) {
  let base = teamColor;
  let hi = shade(teamColor, 1.2);

  if (armor === 'gambeson') {
    base = '#b45309';
    hi = '#d97706';
  } else if (armor === 'field_uniform') {
    base = '#4d7c0f';
    hi = '#65a30d';
  } else if (armor === 'ghillie_suit') {
    base = '#365314';
    hi = '#4d7c0f';
  } else if (armor === 'ballistic_vest') {
    base = '#334155';
    hi = '#475569';
  } else if (armor === 'exo_armor') {
    base = '#1e293b';
    hi = '#475569';
  }

  // Torso body
  ctx.fillStyle = base;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(-3.5, 0.2);
  ctx.lineTo(-3.0, -7.9);
  ctx.lineTo(3.0, -7.9);
  ctx.lineTo(3.5, 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Sunlit front edge
  ctx.fillStyle = hi;
  ctx.fillRect(-1.8, -7.5, 2.2, 6.9);

  if (armor === 'gambeson') {
    // Quilted vertical lines + team tabard trim
    ctx.fillStyle = teamColor;
    ctx.fillRect(-1.5, -7.6, 3.0, 7.2);
    ctx.fillStyle = '#451a03';
    ctx.fillRect(-3.4, -1.8, 6.8, 1.3);
  } else if (armor === 'uniform_coat') {
    // Buttoned uniform coat with crisp white X cross-belts
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(-2.7, -7.4);
    ctx.lineTo(2.7, -0.6);
    ctx.moveTo(2.7, -7.4);
    ctx.lineTo(-2.7, -0.6);
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-0.5, -5.8, 1.0, 1.0);
    ctx.fillRect(-0.5, -3.6, 1.0, 1.0);
  } else if (armor === 'field_uniform') {
    ctx.fillStyle = teamColor;
    ctx.fillRect(-2.9, -7.6, 5.8, 1.5);
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-3.4, -1.8, 6.8, 1.3);
  } else if (armor === 'ballistic_vest') {
    // Heavy armor plates + team shoulder patch
    ctx.fillStyle = teamColor;
    ctx.fillRect(-3.2, -7.9, 6.4, 2.0);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-2.2, -5.4, 4.4, 3.8);
  } else if (armor === 'exo_armor') {
    ctx.fillStyle = teamColor;
    ctx.fillRect(-3.2, -7.9, 6.4, 2.0);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(-0.8, -5.4, 2.2, 3.4);
  } else {
    ctx.fillStyle = teamColor;
    ctx.fillRect(-2.8, -7.6, 5.6, 1.3);
  }

  // Offhand hip gear (powder horn / cartridge box)
  if (offhand === 'powder_horn') {
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(-2.6, -1.4, 1.8, 0.3, 2.2);
    ctx.stroke();
  } else if (offhand === 'cartridge_box' || offhand === 'ammo_pouches') {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-3.6, -2.5, 2.2, 1.9);
  }
}

function drawHeadgearLayer(ctx, headgear, teamColor, headTilt, nightAlpha, timeSec) {
  ctx.save();
  ctx.translate(0, -10.3);
  ctx.rotate(headTilt);

  drawEllipse(ctx, 0, 0, 2.65, 2.65, '#f5cfa0', 'rgba(15,23,42,0.42)', 0.55);

  if (headgear === 'kettle_helm') {
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.arc(0, -1.1, 2.9, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-4.3, -1.5, 8.6, 1.1);
  } else if (headgear === 'bicorne') {
    // Bicorne / shako hat with gold cockade
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(-4.6, -1.6);
    ctx.lineTo(0, -5.0);
    ctx.lineTo(4.6, -1.6);
    ctx.closePath();
    ctx.fill();
    drawEllipse(ctx, 0.8, -2.9, 0.95, 0.95, '#facc15');
  } else if (headgear === 'brodie_helm') {
    // Steel Brodie helmet
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.arc(0, -1.0, 2.8, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-4.2, -1.3, 8.4, 1.0);
  } else if (headgear === 'ghillie_hood') {
    ctx.fillStyle = '#365314';
    ctx.strokeStyle = '#1a2e05';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.arc(-0.3, -0.3, 3.2, Math.PI * 0.72, Math.PI * 2.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#65a30d';
    ctx.fillRect(-2.4, -3.4, 2.2, 1.2);
  } else if (headgear === 'combat_helm') {
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.arc(0, -0.6, 3.0, Math.PI * 0.92, Math.PI * 2.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = teamColor;
    ctx.fillRect(-2.6, -1.8, 5.2, 0.9);
  } else if (headgear === 'optic_visor') {
    drawEllipse(ctx, 0, -0.2, 3.0, 2.9, '#0f172a', '#64748b', 0.65);
    const pulse = 0.76 + 0.24 * Math.sin(timeSec * 6.5);
    ctx.fillStyle = `rgba(34, 211, 238, ${pulse.toFixed(2)})`;
    ctx.fillRect(0.2, -1.2, 2.9, 1.5);
    drawEllipse(ctx, 2.5, -0.45, 0.9, 0.9, '#ecfeff');
    if (nightAlpha > 0.15) {
      drawGlow(ctx, 2.5, -0.45, 6.0, `rgba(34, 211, 238, ${(0.68 * nightAlpha).toFixed(3)})`);
    }
  } else {
    ctx.fillStyle = '#451a03';
    ctx.beginPath();
    ctx.arc(0, -0.7, 2.6, Math.PI, 0);
    ctx.fill();
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Weapon & Firing FX Layer                                                   */
/* -------------------------------------------------------------------------- */

function drawFirearmAndFx(ctx, weapon, offhand, teamColor, firing, smoke, recoil, burstPulse, nightAlpha, timeSec) {
  ctx.save();
  ctx.translate(2.0, -6.1);

  // Supporting front arm
  ctx.strokeStyle = weapon === 'railgun' ? '#334155' : teamColor;
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(4.8 - recoil * 0.45, 2.0);
  ctx.stroke();

  if (weapon === 'handgonne') {
    const rec = recoil;
    // Wooden tiller stock
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-1.5 - rec, 2.8);
    ctx.lineTo(6.2 - rec, 1.5);
    ctx.stroke();

    // Heavy brass/iron handgonne barrel
    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 0.75;
    ctx.fillRect(5.2 - rec, -0.3, 6.6, 2.8);
    ctx.strokeRect(5.2 - rec, -0.3, 6.6, 2.8);
    // Iron reinforcing bands
    ctx.fillStyle = '#475569';
    ctx.fillRect(6.5 - rec, -0.4, 1.1, 3.0);
    ctx.fillRect(9.8 - rec, -0.4, 1.1, 3.0);

    // Glowing orange match-cord fuse
    const fuseX = 5.4 - rec;
    const fuseY = -1.2;
    const ember = 0.75 + 0.25 * Math.sin(timeSec * 14);
    drawGlow(ctx, fuseX, fuseY, 3.2 + nightAlpha * 2.5, `rgba(251, 146, 60, ${(0.55 + nightAlpha * 0.4) * ember})`);
    drawEllipse(ctx, fuseX, fuseY, 1.1, 1.1, '#fef08a');

    // Thick black-powder smoke cloud & spark burst on attack
    if (smoke) {
      const drift = (timeSec * 10) % 4;
      ctx.fillStyle = 'rgba(203, 213, 225, 0.62)';
      ctx.beginPath();
      ctx.arc(14.5 - rec + drift, 0.5, 4.4, 0, TWO_PI);
      ctx.arc(18.0 - rec + drift * 1.2, -1.2, 3.4, 0, TWO_PI);
      ctx.arc(17.2 - rec + drift, 2.4, 2.8, 0, TWO_PI);
      ctx.fill();
    }
    if (firing) {
      drawGlow(ctx, 13.0 - rec, 1.0, 6.8, 'rgba(251, 146, 60, 0.9)');
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.1;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(12.2 - rec, 1.0);
        ctx.lineTo(18.5 - rec, 1.0 + i * 2.4);
        ctx.stroke();
      }
    }
  } else if (weapon === 'flintlock_musket') {
    const rec = recoil;
    // Long musket stock & barrel + socket bayonet
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.95;
    ctx.beginPath();
    ctx.moveTo(-1.0 - rec, 2.4);
    ctx.lineTo(6.2 - rec, 1.4);
    ctx.stroke();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(5.2 - rec, 1.4);
    ctx.lineTo(14.2 - rec, 0.7);
    ctx.stroke();
    // Bayonet blade
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(12.6 - rec, 1.5);
    ctx.lineTo(17.2 - rec, 1.2);
    ctx.stroke();

    // Flintlock pan spark + puff of white smoke
    if (smoke) {
      ctx.fillStyle = 'rgba(248, 250, 252, 0.68)';
      ctx.beginPath();
      ctx.arc(16.0 - rec, 0.2, 3.6, 0, TWO_PI);
      ctx.arc(19.0 - rec, -0.8, 2.4, 0, TWO_PI);
      ctx.fill();
    }
    if (firing) {
      drawEllipse(ctx, 5.8 - rec, 0.6, 1.6, 1.6, '#fde047'); // flintlock spark
      drawGlow(ctx, 15.2 - rec, 0.7, 5.5, 'rgba(251, 146, 60, 0.85)');
      drawEllipse(ctx, 15.8 - rec, 0.7, 2.8, 1.3, '#fef9c3');
    }
  } else if (weapon === 'service_rifle') {
    const rec = recoil;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(-1.0 - rec, 2.2);
    ctx.lineTo(6.4 - rec, 1.3);
    ctx.stroke();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(5.6 - rec, 1.3);
    ctx.lineTo(13.6 - rec, 0.8);
    ctx.stroke();
    // Bayonet lug
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(11.4 - rec, 1.5, 1.8, 1.1);

    if (firing) {
      // Crisp directional muzzle flash
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.moveTo(13.8 - rec, 0.8);
      ctx.lineTo(20.5 - rec, -1.6);
      ctx.lineTo(18.2 - rec, 0.8);
      ctx.lineTo(20.5 - rec, 3.2);
      ctx.closePath();
      ctx.fill();
      drawEllipse(ctx, 16.0 - rec, 0.8, 2.2, 1.0, '#ffffff');

      // Ejected brass casing glint
      ctx.fillStyle = '#facc15';
      ctx.fillRect(5.8 - rec, -3.2, 1.7, 0.9);
    }
  } else if (weapon === 'sniper_rifle') {
    const rec = recoil;
    // Extra-long dark sniper rifle + suppressor + optic scope
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-1.2 - rec, 2.0);
    ctx.lineTo(7.4 - rec, 1.2);
    ctx.stroke();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(6.8 - rec, 1.2);
    ctx.lineTo(16.6 - rec, 0.6);
    ctx.stroke();
    // Suppressor cylinder
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(15.2 - rec, -0.3, 3.4, 1.9);
    // Long scope + glint lens
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(3.0 - rec, -1.1, 6.2, 1.5);
    drawEllipse(ctx, 9.4 - rec, -0.35, 1.1, 1.1, '#38bdf8');

    // Subtle red/green night laser-sight beam when nightAlpha > 0.15
    if (nightAlpha > 0.15) {
      ctx.strokeStyle = `rgba(239, 68, 68, ${(0.42 * nightAlpha).toFixed(3)})`;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(18.6 - rec, 0.6);
      ctx.lineTo(40.0 - rec, 0.6);
      ctx.stroke();
      drawEllipse(ctx, 39.5 - rec, 0.6, 1.3, 1.3, `rgba(239, 68, 68, ${(0.8 * nightAlpha).toFixed(3)})`);
    }
    if (firing) {
      drawGlow(ctx, 19.2 - rec, 0.6, 4.6, 'rgba(251, 146, 60, 0.78)');
      drawEllipse(ctx, 19.5 - rec, 0.6, 2.2, 0.95, '#fef9c3');
    }
  } else if (weapon === 'heavy_mg') {
    const rec = recoil;
    // Bipod legs supporting the heavy MG
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(11.0 - rec * 0.4, 2.2);
    ctx.lineTo(13.2, 6.2);
    ctx.moveTo(11.0 - rec * 0.4, 2.2);
    ctx.lineTo(9.4, 6.2);
    ctx.stroke();

    // Heavy receiver + perforated cooling barrel
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(1.5 - rec, 0.0, 9.5, 3.0);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(10.8 - rec, 1.2);
    ctx.lineTo(16.6 - rec, 1.0);
    ctx.stroke();

    // Visible looping brass ammo belt feeding from pack into receiver
    if (offhand === 'ammo_belt' || !offhand) {
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([1.6, 1.0]);
      ctx.beginPath();
      ctx.moveTo(-5.5, 0.5);
      ctx.quadraticCurveTo(-1.0, 5.2, 4.8 - rec, 2.4);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Rapid stuttering multi-star muzzle flash & hot shell-ejection arc
    if (firing) {
      const s = 0.8 + burstPulse * 0.5;
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.moveTo(16.8 - rec, 1.0);
      ctx.lineTo(22.8 * s - rec, -2.5 * s);
      ctx.lineTo(19.8 - rec, 1.0);
      ctx.lineTo(24.2 * s - rec, 1.0);
      ctx.lineTo(19.8 - rec, 1.6);
      ctx.lineTo(22.8 * s - rec, 4.2 * s);
      ctx.closePath();
      ctx.fill();
      drawEllipse(ctx, 18.6 - rec, 1.0, 2.6, 1.3, '#fef9c3');

      // Hot brass shell ejection arc
      ctx.fillStyle = '#facc15';
      const sh = (timeSec * 24) % 3;
      ctx.fillRect(5.0 - rec - sh, -2.5 - sh * 0.8, 1.6, 0.85);
      ctx.fillRect(3.2 - rec - sh * 1.2, -3.6 - sh * 0.5, 1.5, 0.85);
    }
  } else {
    // Rail sniper: long twin-rail electromagnetic rifle + pulsing plasma coils + piercing cyan beam
    const rec = recoil;
    const coilPulse = 0.65 + 0.35 * Math.sin(timeSec * 10);

    // Stock & receiver
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-1.0 - rec, 0.4, 7.6, 2.8);
    // Twin parallel magnetic rails
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(6.2 - rec, 0.3);
    ctx.lineTo(18.5 - rec, 0.0);
    ctx.moveTo(6.2 - rec, 2.6);
    ctx.lineTo(18.5 - rec, 2.3);
    ctx.stroke();

    // Pulsing cyan plasma charge coils between rails
    ctx.fillStyle = `rgba(34, 211, 238, ${coilPulse.toFixed(2)})`;
    for (let cx = 7.8; cx <= 15.8; cx += 2.6) {
      ctx.fillRect(cx - rec, 0.8, 1.6, 1.2);
    }
    if (nightAlpha > 0.15 || firing) {
      drawGlow(ctx, 13.0 - rec, 1.2, 6.5, `rgba(34, 211, 238, ${(0.55 + nightAlpha * 0.35).toFixed(3)})`);
    }

    // Piercing cyan rail-beam flash on attack
    if (firing) {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.78)';
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(18.5 - rec, 1.15);
      ctx.lineTo(46.0 - rec, 1.15);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.35;
      ctx.stroke();
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Public Entry Point                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Render a high-detail 2.5D articulated firearms or sniper soldier model.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} [unit] - Unit state (`typeId`, `variant`, `action`, `facingX`, `dir`, `animTick`, `selected`, `inventory`)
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
export function drawFirearmsModel(ctx, unit = {}, opts = {}) {
  if (!ctx) return;

  const x = num(opts.x, 0);
  const y = num(opts.y, 0);
  const scale = num(opts.scale, 1);
  if (!(scale > 0)) return;

  const eraIndex = num(opts.eraIndex, num(unit?.eraIndex, 3));
  const nightAlpha = clamp(num(opts.nightAlpha, num(unit?.nightAlpha, 0)), 0, 1);
  const timeSec = num(opts.timeSec, 0);
  const teamColor = typeof opts.teamColor === 'string' && opts.teamColor ? opts.teamColor : '#3b82f6';
  const isSelected = Boolean(opts.selected || unit?.selected);

  const typeId = resolveType(unit, eraIndex);
  const pose = opts.animPose || computeUnitPose({ ...(unit || {}), typeId: 'musketeer' }, Math.floor(timeSec * 30));
  const alpha = clamp(num(pose?.alpha, 1), 0, 1);
  if (alpha <= 0.01) return;

  const rawFacing = Number.isFinite(unit?.facingX) ? unit.facingX : num(pose?.facing, 1);
  const facing = rawFacing < 0 ? -1 : 1;

  const loadout = resolveLoadout(typeId, unit, opts.inventory);
  const { firing, smoke, recoil, burstPulse } = resolveFireKinematics(typeId, unit, pose, timeSec);

  const isCrouched = typeId === 'sniper' && (unit?.action === 'attack' || pose?.action === 'attack' || num(pose?.crouch, 0) > 0.1);
  const crouchDrop = isCrouched ? 2.6 : 0;

  const leftLeg = num(pose?.leftLeg, 0);
  const rightLeg = num(pose?.rightLeg, 0);
  const bobY = num(pose?.bobY, Math.sin(timeSec * 3.0) * 0.4) + crouchDrop;
  const torsoLean = num(pose?.torsoLean, isCrouched ? 0.16 : 0);
  const headTilt = num(pose?.headTilt, 0);
  const collapseAngle = num(pose?.collapseAngle, 0);

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha *= alpha;

  // 1. Contact shadow
  drawEllipse(ctx, 0, 1.2, 7.2, 3.3, 'rgba(15, 23, 42, 0.36)');

  // 2. Selection ring
  if (isSelected) {
    const pulse = 1 + Math.sin(timeSec * 5.5) * 0.06;
    drawEllipse(ctx, 0, 1.0, 10.4 * pulse, 5.2 * pulse, 'rgba(16, 185, 129, 0.16)', '#34d399', 1.45);
    drawEllipse(ctx, 0, 1.0, 8.8 * pulse, 4.3 * pulse, null, '#facc15', 0.8);
  }

  // 3. Articulated soldier rig
  ctx.save();
  if (collapseAngle > 0) {
    ctx.rotate(collapseAngle * facing);
  }
  ctx.scale(facing, 1);
  ctx.translate(0, bobY);

  // Legs & boots
  const legCol =
    loadout.armor === 'exo_armor'
      ? '#0f172a'
      : loadout.armor === 'ghillie_suit' || loadout.armor === 'field_uniform'
        ? '#365314'
        : '#1e293b';
  const lFootX = -1.6 + Math.sin(leftLeg) * (isCrouched ? 1.8 : 3.9);
  const rFootX = 1.6 + Math.sin(rightLeg) * (isCrouched ? 1.8 : 3.9);

  ctx.strokeStyle = legCol;
  ctx.lineWidth = 2.15;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.6, -6.0);
  ctx.lineTo(lFootX, 0.1 - crouchDrop * 0.4);
  ctx.moveTo(1.6, -6.0);
  ctx.lineTo(rFootX, 0.1 - crouchDrop * 0.4);
  ctx.stroke();

  drawEllipse(ctx, lFootX + 0.6, 0.3 - crouchDrop * 0.4, 1.65, 0.9, '#1e293b');
  drawEllipse(ctx, rFootX + 0.6, 0.3 - crouchDrop * 0.4, 1.65, 0.9, '#1e293b');

  // Upper body
  ctx.save();
  ctx.translate(0, -6.0);
  ctx.rotate(torsoLean);

  drawPackLayer(ctx, loadout.pack, teamColor, Math.sin(leftLeg), timeSec);
  drawArmorLayer(ctx, loadout.armor, teamColor, loadout.offhand);
  drawHeadgearLayer(ctx, loadout.headgear, teamColor, headTilt, nightAlpha, timeSec);
  drawFirearmAndFx(
    ctx,
    loadout.weapon,
    loadout.offhand,
    teamColor,
    firing,
    smoke,
    recoil,
    burstPulse,
    nightAlpha,
    timeSec
  );

  ctx.restore(); // end torso
  ctx.restore(); // end rig
  ctx.restore(); // end root
}

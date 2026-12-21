/**
 * In-world Civ+RTS feedback markers (screen-space Canvas 2D, render-only).
 *
 * Keeps selection ellipses, HP bars, construction labels and floating resource
 * pills in one place. Nothing here reads or writes simulation state; every
 * function only paints using values passed in by `civWorldLayer.js`.
 */

import { AOE_BUILDING_MODEL_TYPES } from './models/aoeBuildingModels.js';
import { CORE_BUILDING_MODEL_TYPES } from './models/coreBuildingModels.js';
import { RON_BUILDING_MODEL_TYPES } from './models/ronWonderModels.js';

import { formatBuildingHpLabel } from './civSelectionCues.js';
import { roleSilhouetteFor, unitBodyScale } from './roleSilhouette.js';

const AOE_SET = new Set(Array.isArray(AOE_BUILDING_MODEL_TYPES) ? AOE_BUILDING_MODEL_TYPES : []);
const CORE_SET = new Set(Array.isArray(CORE_BUILDING_MODEL_TYPES) ? CORE_BUILDING_MODEL_TYPES : []);
const RON_SET = new Set([
  'air_defense_turret',
  'missile_silo',
  'wonder_pyramids',
  'wonder_colossus',
  'wonder_colosseum',
  'wonder_terracotta_army',
  'wonder_versailles',
  'wonder_supercollider',
  ...(Array.isArray(RON_BUILDING_MODEL_TYPES) ? RON_BUILDING_MODEL_TYPES : []),
]);

const RESIDENTIAL_TYPES = new Set([
  'mud_hut',
  'hut',
  'house',
  'timber_house',
  'brick_apartment',
  'arcology',
]);

const LARGE_UNIT_TYPES = new Set([
  'battle_tank',
  'war_chariot',
  'artillery',
  'singularity_mech',
  'war_elephant',
  'elephant_archer',
  'trebuchet',
  'mangonel',
  'battering_ram',
  'cannon',
  'frigate',
  'battleship',
  'aircraft_carrier',
  'stealth_bomber',
]);

const MEDIUM_UNIT_TYPES = new Set([
  'cavalry',
  'knight',
  'horse_archer',
  'dragoon',
  'mounted_rifleman',
  'mechanized_infantry',
  'hover_cavalry',
  'cataphract',
  'paladin',
  'camel_rider',
  'scorpion',
  'general',
  'supply_wagon',
  'aa_gun',
  'field_cannon',
  'armored_car',
  'autonomous_drone',
  'bullock_cart',
  'merchant_truck',
  'iron_smith',
  'galley',
  'fighter_jet',
  'attack_helicopter',
]);

const RESOURCE_NAMES = Object.freeze({
  wood: 'Wood',
  food: 'Food',
  stone: 'Stone',
  gold: 'Gold',
  iron: 'Iron',
  oil: 'Oil',
  science: 'Science',
  compute: 'Compute',
});

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function traceRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/* -------------------------------------------------------------------------- */
/* 1. Selected Unit Ground Ellipse                                            */
/* -------------------------------------------------------------------------- */

/**
 * Draw a warm sunlit-gold 2:1 isometric ground ellipse under a selected unit.
 * Call right before drawing the unit figure so it sits beneath the model.
 */
export function drawSelectedUnitGroundEllipse(ctx, sx, sy, zoom, timeSec = 0, outlineOnly = false) {
  if (!ctx || !(zoom > 0)) return;
  const pulse = 1 + Math.sin(timeSec * 4.6) * 0.038;
  const rx = 14 * zoom * pulse;
  const ry = rx * 0.5;
  const cy = sy + 1.4 * zoom;
  const lw = Math.max(1.8, Math.min(3, 1.9 * Math.max(0.8, zoom * 0.75)));

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(sx, cy, rx, ry, 0, 0, Math.PI * 2);
  if (!outlineOnly) {
    ctx.fillStyle = 'rgba(246, 211, 101, 0.24)';
    ctx.fill();
  }
  // Crisp dark sepia outer casing keeps the gold ring legible over grass, forest, and stone.
  ctx.strokeStyle = 'rgba(42, 27, 14, 0.88)';
  ctx.lineWidth = lw + 2.2;
  ctx.stroke();
  ctx.strokeStyle = '#f6d365';
  ctx.lineWidth = lw;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(sx, cy, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(254, 243, 199, 0.72)';
  ctx.lineWidth = Math.max(0.85, lw * 0.45);
  ctx.stroke();
  ctx.restore();
}

/**
 * Selected-building footprint. `pts` are 4 screen points (N, E, S, W) projected
 * from the real footprint corners. mode 'fill' paints the ground tint (call before
 * the building model); mode 'edge' paints outline + corner brackets (after it).
 */
export function drawSelectedBuildingFootprint(ctx, pts, zoom, mode, timeSec = 0) {
  if (!ctx || !Array.isArray(pts) || pts.length !== 4 || !(zoom > 0)) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  if (mode === 'fill') {
    ctx.fillStyle = 'rgba(246, 211, 101, 0.18)';
    ctx.fill();
    ctx.restore();
    return;
  }
  const pulse = 0.84 + 0.16 * Math.sin(timeSec * 3.8);
  const lw = Math.max(1.6, 2 * Math.min(1.4, Math.max(0.8, zoom)));
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(42, 27, 14, 0.78)';
  ctx.lineWidth = lw + 2.2;
  ctx.stroke();
  ctx.strokeStyle = `rgba(246, 211, 101, ${(0.82 * pulse).toFixed(3)})`;
  ctx.lineWidth = lw;
  ctx.stroke();
  // Crisp sunlit cream-gold corner brackets with dark sepia casing.
  const t = 0.22;
  ctx.lineCap = 'round';
  const bracket = (style, width) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const c = pts[i];
      const a = pts[(i + 3) % 4];
      const n = pts[(i + 1) % 4];
      ctx.moveTo(c.x + (a.x - c.x) * t, c.y + (a.y - c.y) * t);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(c.x + (n.x - c.x) * t, c.y + (n.y - c.y) * t);
    }
    ctx.stroke();
  };
  bracket('rgba(42, 27, 14, 0.9)', lw + 3.2);
  bracket('#fef3c7', lw + 1);
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 2. HP Bars                                                                 */
/* -------------------------------------------------------------------------- */

function hpBarColor(ratio) {
  if (ratio > 0.6) return '#22c55e';
  if (ratio > 0.3) return '#facc15';
  return '#ef4444';
}

function drawHpBar(ctx, cx, topY, width, height, ratio, border) {
  const clamped = clamp(Number.isFinite(ratio) ? ratio : 0, 0, 1);
  const x = cx - width * 0.5;

  // Dark border + dark track so the bar is readable over bright terrain.
  ctx.fillStyle = 'rgba(2, 6, 23, 0.94)';
  ctx.fillRect(x - border, topY - border, width + border * 2, height + border * 2);
  ctx.fillStyle = 'rgba(30, 41, 59, 0.94)';
  ctx.fillRect(x, topY, width, height);

  const fillW = width * clamped;
  if (fillW > 0) {
    ctx.fillStyle = hpBarColor(clamped);
    ctx.fillRect(x, topY, fillW, height);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(x, topY, fillW, Math.max(1, height * 0.28));
  }
}

export function getUnitHpBarLayout(typeId, zoom) {
  const id = typeId || 'villager';
  const isAir = id === 'fighter_jet' || id === 'stealth_bomber' || id === 'attack_helicopter';
  const isLarge = LARGE_UNIT_TYPES.has(id);
  const isMedium = MEDIUM_UNIT_TYPES.has(id);
  // T4: keep the bar just above the role-scaled head (figure ~26.6px tall at zoom 1,
  // head clearance ~2px). Unmapped roles return height 1 -> unchanged -25 baseline.
  const roleH = roleSilhouetteFor(id, null).height;
  const localY = isAir ? -40 : isLarge ? -34 : isMedium ? -34 : Math.round(-(26.6 * roleH + 2.5));
  return {
    topOffset: localY * zoom * unitBodyScale(id),
    width: Math.max(isLarge ? 22 : 16, (isLarge ? 24 : 16) * zoom),
    height: Math.max(3, 3.2 * zoom),
    border: Math.max(1, 0.8 * zoom),
  };
}

/**
 * Draw a unit HP bar above the figure's head. Returns true when drawn.
 */
export function drawUnitHpBar(ctx, sx, sy, zoom, unit) {
  if (!ctx || !unit || !(zoom > 0)) return false;
  const hp = Number(unit.hp);
  const maxHp = Number(unit.maxHp);
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) return false;

  const layout = getUnitHpBarLayout(unit.typeId, zoom);
  const ratio = clamp(hp / maxHp, 0, 1);
  ctx.save();
  drawHpBar(
    ctx,
    sx,
    sy + layout.topOffset,
    layout.width,
    layout.height,
    ratio,
    layout.border,
  );
  ctx.restore();
  return true;
}

/**
 * The local-space roof height used by `drawCivBuildingModel`. Mirrors its
 * dispatch so building HP bars and construction labels sit right above roofs.
 */
export function estimateBuildingRoofHeight(typeId, eraIndex = 0, constructionPct = 1) {
  const id = typeof typeId === 'string' && typeId ? typeId : 'mud_hut';
  const era = clamp(Number.isFinite(eraIndex) ? eraIndex : 0, 0, 7);
  const pct = clamp(Number.isFinite(constructionPct) ? constructionPct : 1, 0, 1);
  if (pct < 0.34) return 22;

  const isGrand =
    id === 'civic_center' ||
    id === 'arcology' ||
    id === 'siege_tank_factory' ||
    id === 'military_airfield' ||
    id === 'singularity_core_site' ||
    id === 'castle' ||
    id === 'siege_workshop' ||
    id === 'missile_silo' ||
    id.startsWith('wonder_');

  if (id === 'castle') return 60;
  if (id === 'monastery') return 50;
  if (id === 'siege_workshop') return 36;
  if (AOE_SET.has(id)) return isGrand ? 34 : 26;
  if (CORE_SET.has(id)) return isGrand ? 30 : 24;
  if (RON_SET.has(id)) return isGrand ? 34 : 24;

  if (RESIDENTIAL_TYPES.has(id)) {
    const effectiveEra =
      id === 'arcology'
        ? Math.max(6, era)
        : id === 'brick_apartment'
          ? Math.max(4, era)
          : id === 'timber_house'
            ? Math.max(2, era)
            : era;
    if (effectiveEra <= 1 && (id === 'mud_hut' || id === 'hut' || id === 'house')) return 18;
    if (effectiveEra <= 3) return 22;
    if (effectiveEra <= 5) return 30;
    return 47;
  }

  switch (id) {
    case 'civic_center':
      return 46;
    case 'lumber_camp':
      return 17;
    case 'quarry_camp':
    case 'quarry':
      return 22;
    case 'farm':
      return 18;
    case 'granary':
      return 20;
    case 'barracks':
      return 26;
    case 'archery_range':
      return 20;
    case 'chariot_stable':
    case 'stable':
    case 'workshop':
      return 21;
    case 'research_hall':
    case 'research_lab':
      return 28;
    case 'siege_tank_factory':
    case 'factory':
      return 29;
    case 'power_plant':
      return 24;
    case 'watchtower':
    case 'watch_tower':
      return 48;
    case 'palisade_gate':
      return 20;
    case 'palisade_wall':
      return 18;
    case 'storage_pit':
      return 14;
    case 'gatehouse':
      return 34;
    case 'drone_hangar':
      return 22;
    case 'shipyard':
      return 27;
    case 'military_airfield':
      return 24;
    case 'singularity_core_site':
      return 54;
    default:
      return 16;
  }
}

function drawConstructionLabel(ctx, cx, bottomY, zoom, progress) {
  const pct = clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
  const label = `Constructing ${Math.round(pct * 100)}%`;
  const fontPx = Math.round(clamp(11 * Math.pow(clamp(zoom, 0.55, 2), 0.28), 11, 15));

  ctx.save();
  ctx.font = `700 ${fontPx}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const textW =
    typeof ctx.measureText === 'function' ? ctx.measureText(label).width : label.length * fontPx * 0.6;
  const barW = Math.max(60, Math.ceil(textW) + 16);
  const pillH = fontPx + 9;
  const barH = Math.max(4, 4 * clamp(zoom, 0.8, 1.3));
  const gap = 3;

  const barY = bottomY - barH;
  const pillBottom = barY - gap;
  const pillTop = pillBottom - pillH;
  const left = cx - barW * 0.5;

  // Rounded dark label pill
  traceRoundedRect(ctx, left, pillTop, barW, pillH, pillH * 0.5);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.26)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.fillText(label, cx, pillTop + pillH * 0.5 + 0.5);

  // Thin progress bar directly underneath the pill
  traceRoundedRect(ctx, left, barY, barW, barH, barH * 0.5);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fill();

  ctx.save();
  traceRoundedRect(ctx, left, barY, barW, barH, barH * 0.5);
  ctx.clip();
  ctx.fillStyle = '#4ade80';
  ctx.fillRect(left, barY, barW * pct, barH);
  ctx.restore();

  traceRoundedRect(ctx, left, barY, barW, barH, barH * 0.5);
  ctx.strokeStyle = 'rgba(2, 6, 23, 0.88)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draw a building's HP bar and/or construction label above its roof.
 * The construction label stacks cleanly above the HP bar when both are shown.
 */
export function drawBuildingFeedback(ctx, sx, sy, zoom, options = {}) {
  if (!ctx || !(zoom > 0)) return;
  const {
    roofHeight = 22,
    showHp = false,
    hpRatio = 1,
    showConstruction = false,
    constructionPct = 0,
    hpLabel = null,
    minTopY = null,
  } = options || {};

  let baseTopY = sy - (Math.max(0, roofHeight) + 10) * zoom;
  // Tall roofs near the viewport top: keep the bar (and its label pill) below the HUD instead of hidden under it.
  if (Number.isFinite(minTopY)) {
    const labelRoom = showHp && hpLabel && !showConstruction ? Math.max(9, 10 * zoom) + 10 : 0;
    baseTopY = Math.max(baseTopY, minTopY + labelRoom);
  }
  let hpHeight = 0;
  let hpBorder = 0;

  if (showHp) {
    hpHeight = Math.max(3, 3.4 * zoom);
    hpBorder = Math.max(1, 0.9 * zoom);
    const width = Math.max(24, 28 * zoom);
    ctx.save();
    drawHpBar(ctx, sx, baseTopY, width, hpHeight, hpRatio, hpBorder);
    ctx.restore();
    if (hpLabel && !showConstruction) {
      const fs = Math.max(9, 10 * zoom);
      ctx.save();
      ctx.font = `700 ${fs}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(hpLabel).width + 8;
      const ph = fs + 4;
      const py = baseTopY - hpBorder - 3 - ph;
      traceRoundedRect(ctx, sx - tw / 2, py, tw, ph, ph / 2);
      ctx.fillStyle = 'rgba(28, 20, 12, 0.9)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(246, 211, 101, 0.78)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(hpLabel, sx, py + ph / 2 + 0.5);
      ctx.restore();
    }
  }

  if (showConstruction) {
    const bottomY = baseTopY - (showHp ? hpHeight + hpBorder * 2 + 6 : 4);
    drawConstructionLabel(ctx, sx, bottomY, zoom, constructionPct);
  }
}

/* -------------------------------------------------------------------------- */
/* 3. Floating Resource Pills                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Identify a floating-event tag as a resource gain (wood/food/stone/gold/...).
 * Returns `{ resource, label }` with the resource name capitalised, or null.
 */
export function getFloatingResourceInfo(evt) {
  if (!evt) return null;
  const text = typeof evt.text === 'string' ? evt.text.trim() : '';
  const match = text.match(/^\+\s*([\d,]+(?:\.\d+)?)\s+([A-Za-z]+)/);
  let resource = typeof evt.resource === 'string' ? evt.resource.toLowerCase() : '';
  if (!resource && match) resource = match[2].toLowerCase();
  if (!resource || !RESOURCE_NAMES[resource]) return null;

  let amount = match ? match[1] : '';
  if (!amount) {
    const n = Number(evt.amount);
    if (Number.isFinite(n)) {
      amount = Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
    }
  }
  if (!amount) return null;
  if (!(Number(String(amount).replace(/,/g, '')) > 0)) return null;

  return {
    resource,
    label: `+${amount} ${RESOURCE_NAMES[resource]}`,
  };
}

function drawResourceIcon(ctx, resource, cx, cy, scale) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (resource === 'wood') {
    // Brown log with cut end
    ctx.save();
    ctx.rotate(-0.28);
    traceRoundedRect(ctx, -5.2, -2.6, 9.4, 5.2, 2.5);
    ctx.fillStyle = '#b45309';
    ctx.fill();
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(3.8, 0, 1.9, 2.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#fcd34d';
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(3.8, 0, 0.7, 0, Math.PI * 2);
    ctx.fillStyle = '#b45309';
    ctx.fill();
    ctx.restore();
  } else if (resource === 'food') {
    // Red berry/apple with green leaf
    ctx.beginPath();
    ctx.ellipse(2.4, -2.6, 2.6, 1.35, -0.5, 0, Math.PI * 2);
    ctx.fillStyle = '#4ade80';
    ctx.fill();
    ctx.strokeStyle = '#166534';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-0.7, 0.9, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.strokeStyle = '#991b1b';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-1.8, -0.2, 1.05, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(254, 202, 202, 0.85)';
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-0.4, -2.4);
    ctx.lineTo(0.2, -4.1);
    ctx.stroke();
  } else if (resource === 'stone') {
    // Grey faceted rock
    ctx.beginPath();
    ctx.moveTo(-4.6, 2.4);
    ctx.lineTo(-3.4, -1.6);
    ctx.lineTo(0.1, -3.3);
    ctx.lineTo(3.8, -1.5);
    ctx.lineTo(4.7, 2.4);
    ctx.lineTo(-0.9, 3.5);
    ctx.closePath();
    ctx.fillStyle = '#94a3b8';
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-3.4, -1.6);
    ctx.lineTo(0.1, -3.3);
    ctx.lineTo(0.9, -0.2);
    ctx.lineTo(-2.2, 0.8);
    ctx.closePath();
    ctx.fillStyle = '#cbd5e1';
    ctx.fill();
  } else if (resource === 'gold') {
    // Yellow coin
    ctx.beginPath();
    ctx.arc(0, 0, 4.1, 0, Math.PI * 2);
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.strokeStyle = '#a16207';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 2.4, 0, Math.PI * 2);
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  } else if (resource === 'iron') {
    // Steel ingot
    ctx.beginPath();
    ctx.moveTo(-4.4, 2);
    ctx.lineTo(-2.8, -1.6);
    ctx.lineTo(2.8, -1.6);
    ctx.lineTo(4.4, 2);
    ctx.closePath();
    ctx.fillStyle = '#cbd5e1';
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (resource === 'oil') {
    // Dark amber oil drop
    ctx.beginPath();
    ctx.moveTo(0, -4.4);
    ctx.quadraticCurveTo(3.8, 0.2, 0, 3.9);
    ctx.quadraticCurveTo(-3.8, 0.2, 0, -4.4);
    ctx.closePath();
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  } else if (resource === 'science') {
    // Blue science orb/flask
    ctx.beginPath();
    ctx.arc(0, 0.8, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(-1, -4.2, 2, 1.8);
  } else {
    // Compute / generic chip
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(-3.6, -3.6, 7.2, 7.2);
    ctx.strokeStyle = '#0e7490';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(-3.6, -3.6, 7.2, 7.2);
    ctx.fillStyle = '#a5f3fc';
    ctx.fillRect(-1.4, -1.4, 2.8, 2.8);
  }
  ctx.restore();
}

/**
 * Draw a rounded dark pill with a small coloured resource icon + label.
 * Center is `(cx, cy)`; caller owns globalAlpha for rise/fade timing.
 */
/** Font/pill height metrics shared by the pill draw and the stacking pass. */
export function getFloatingResourcePillMetrics(zoom = 1) {
  const fontPx = Math.round(clamp(12.5 * Math.pow(clamp(zoom, 0.55, 2), 0.18), 12, 15));
  return { fontPx, pillH: fontPx + 8 };
}

export function drawFloatingResourcePill(ctx, cx, cy, label, resource, zoom = 1) {
  if (!ctx || !label) return;
  const { fontPx, pillH } = getFloatingResourcePillMetrics(zoom);
  const iconBox = fontPx + 1;
  const gap = 4;
  const padX = 7;

  ctx.save();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.font = `700 ${fontPx}px sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const textW =
    typeof ctx.measureText === 'function' ? ctx.measureText(label).width : label.length * fontPx * 0.6;
  const pillW = Math.ceil(iconBox + gap + textW + padX * 2);
  const x = cx - pillW * 0.5;
  const y = cy - pillH * 0.5;

  traceRoundedRect(ctx, x, y, pillW, pillH, pillH * 0.5);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();

  drawResourceIcon(ctx, resource, x + padX + iconBox * 0.5, cy, iconBox / 12);
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(label, x + padX + iconBox + gap, cy + 0.5);
  ctx.restore();
  return { x, y, w: pillW, h: pillH };
}

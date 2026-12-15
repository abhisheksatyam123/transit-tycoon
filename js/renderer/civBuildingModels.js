/**
 * Era-Evolving 2.5D Isometric Building Models for Civ-RTS Mode.
 *
 * Pure Canvas 2D procedural architecture (ZERO DOM, ZERO raster assets,
 * zero circular dependencies). Provides:
 *  - `BUILDING_MODEL_IDS`: frozen list of all 17 building IDs from `civUnits.js`
 *  - `drawCivBuildingModel(ctx, building, opts)`: 2.5D shaded isometric models
 *    with 8-era architectural evolution, 3-stage construction scaffolding,
 *    damage smoke/fire states, and 24-hour night emissive lighting.
 */

import { CIV_BUILDINGS } from '../config/civUnits.js';
import { AOE_BUILDING_MODEL_TYPES, drawAoeBuildingModel } from './models/aoeBuildingModels.js';
import { CORE_BUILDING_MODEL_TYPES, drawCoreBuildingModel } from './models/coreBuildingModels.js';
import { RON_BUILDING_MODEL_TYPES, drawRonBuildingModel } from './models/ronWonderModels.js';
import { getPaintedBuilding, drawPaintedBuilding } from './paintedSprites.js';

const TWO_PI = Math.PI * 2;

const EXTRA_BUILDING_IDS = [
  'archery_range',
  'siege_workshop',
  'monastery',
  'castle',
  'gunsmith_armory',
  'market',
];

const AOE_BUILDING_DISPATCH_SET = new Set(
  Array.isArray(AOE_BUILDING_MODEL_TYPES) ? AOE_BUILDING_MODEL_TYPES : []
);
const CORE_BUILDING_DISPATCH_SET = new Set(
  Array.isArray(CORE_BUILDING_MODEL_TYPES) ? CORE_BUILDING_MODEL_TYPES : []
);
const RON_BUILDING_DISPATCH_SET = new Set([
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

/**
 * All 31 Civ-RTS building & wonder type IDs (deduplicated across `civUnits.js`
 * and dedicated AoE/Core/RoN building & wonder model modules).
 * @type {ReadonlyArray<string>}
 */
export const BUILDING_MODEL_IDS = Object.freeze(
  Array.from(
    new Set([
      ...CIV_BUILDINGS.map((b) => b.id),
      ...EXTRA_BUILDING_IDS,
      ...AOE_BUILDING_DISPATCH_SET,
      ...CORE_BUILDING_DISPATCH_SET,
      ...RON_BUILDING_DISPATCH_SET,
    ])
  )
);

/* -------------------------------------------------------------------------- */
/* Color & Geometry Helpers                                                   */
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

function shadeColor(color, factor) {
  const rgb = parseHex(color);
  if (!rgb) return color || '#3b82f6';
  const r = clamp(Math.round(rgb.r * factor), 0, 255);
  const g = clamp(Math.round(rgb.g * factor), 0, 255);
  const b = clamp(Math.round(rgb.b * factor), 0, 255);
  return `rgb(${r},${g},${b})`;
}

function rgbaColor(color, alpha) {
  const rgb = parseHex(color);
  const a = clamp(alpha, 0, 1);
  if (!rgb) return `rgba(59,130,246,${a.toFixed(3)})`;
  return `rgba(${rgb.r},${rgb.g},${rgb.b},${a.toFixed(3)})`;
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

/**
 * Draw a 2:1 isometric prism centered at `(cx, cy)` with half-extents `(rx, ry)` and vertical height `h`.
 */
function drawIsoPrism(ctx, cx, cy, rx, ry, h, topCol, leftCol, rightCol, strokeCol = 'rgba(15,23,42,0.36)') {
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

  // Left (SW) wall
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
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // Right (SE) wall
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
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // Top roof plane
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
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
}

/**
 * Draw a shaded isometric gable roof atop an iso prism.
 */
function drawIsoGableRoof(ctx, cx, cy, rx, ry, baseH, ridgeH, leftCol, rightCol, strokeCol = 'rgba(15,23,42,0.4)') {
  const dx1 = rx * 1.08;
  const dy1 = dx1 * 0.5;
  const dx2 = -ry * 1.08;
  const dy2 = -dx2 * 0.5;
  const y0 = cy - baseH;

  const bxN = cx - dx1 - dx2;
  const byN = y0 - dy1 - dy2;
  const bxE = cx + dx1 - dx2;
  const byE = y0 + dy1 - dy2;
  const bxS = cx + dx1 + dx2;
  const byS = y0 + dy1 + dy2;
  const bxW = cx - dx1 + dx2;
  const byW = y0 - dy1 + dy2;

  const rxBack = (bxN + bxW) * 0.5;
  const ryBack = (byN + byW) * 0.5 - ridgeH;
  const rxFront = (bxE + bxS) * 0.5;
  const ryFront = (byE + byS) * 0.5 - ridgeH;

  // Back-right slope
  ctx.beginPath();
  ctx.moveTo(rxBack, ryBack);
  ctx.lineTo(bxN, byN);
  ctx.lineTo(bxE, byE);
  ctx.lineTo(rxFront, ryFront);
  ctx.closePath();
  ctx.fillStyle = rightCol;
  ctx.fill();
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Front-left slope
  ctx.beginPath();
  ctx.moveTo(rxBack, ryBack);
  ctx.lineTo(bxW, byW);
  ctx.lineTo(bxS, byS);
  ctx.lineTo(rxFront, ryFront);
  ctx.closePath();
  ctx.fillStyle = leftCol;
  ctx.fill();
  ctx.stroke();

  // Front gable end
  ctx.beginPath();
  ctx.moveTo(bxS, byS);
  ctx.lineTo(bxE, byE);
  ctx.lineTo(rxFront, ryFront);
  ctx.closePath();
  ctx.fillStyle = shadeColor(leftCol, 0.78);
  ctx.fill();
  ctx.stroke();
}

/**
 * Draw an isometric vertical cylinder (huts, silos, cooling towers).
 */
function drawIsoCylinder(ctx, cx, cy, rx, ry, h, bodyCol, topCol, strokeCol = 'rgba(15,23,42,0.38)') {
  ctx.fillStyle = bodyCol;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI);
  ctx.lineTo(cx - rx, cy - h);
  ctx.ellipse(cx, cy - h, rx, ry, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Right-side shading band
  ctx.fillStyle = 'rgba(15,23,42,0.16)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 0.45);
  ctx.lineTo(cx + rx * 0.15, cy - h);
  ctx.lineTo(cx + rx, cy - h);
  ctx.closePath();
  ctx.fill();

  drawEllipse(ctx, cx, cy - h, rx, ry, topCol, strokeCol, 0.75);
}

/**
 * Draw a flat isometric diamond pad / ground footprint.
 */
function drawIsoDiamond(ctx, cx, cy, rx, ry, fill, stroke = null, lineWidth = 0.8) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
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

/**
 * Draw a waving faction banner on a vertical pole.
 */
function drawTeamBanner(ctx, x, y, poleH, teamColor, timeSec) {
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - poleH);
  ctx.stroke();

  const wave = Math.sin(timeSec * 4.2 + x * 0.1) * 1.8;
  ctx.fillStyle = teamColor || '#3b82f6';
  ctx.beginPath();
  ctx.moveTo(x, y - poleH);
  ctx.quadraticCurveTo(x + 5.5, y - poleH + 1 + wave, x + 11, y - poleH + 2.2 - wave * 0.5);
  ctx.lineTo(x + 9.5, y - poleH + 6.5 - wave * 0.4);
  ctx.quadraticCurveTo(x + 5, y - poleH + 5.5 + wave, x, y - poleH + 6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(15,23,42,0.45)';
  ctx.lineWidth = 0.55;
  ctx.stroke();
}

/**
 * Draw a window that transitions smoothly from daytime glass to warm/sci-fi night glow.
 */
function drawLitWindow(ctx, x, y, w, h, nightAlpha, skewY = 0, glowHex = '#fde047') {
  const n = clamp(nightAlpha, 0, 1);
  ctx.save();
  ctx.translate(x, y);
  if (skewY !== 0) ctx.transform(1, skewY, 0, 1, 0, 0);

  // Daytime glass base
  ctx.fillStyle = '#334155';
  ctx.fillRect(-w * 0.5, -h * 0.5, w, h);

  if (n > 0.04) {
    // Soft bloom halo
    ctx.fillStyle = rgbaColor(glowHex, 0.28 * n);
    ctx.fillRect(-w * 0.9, -h * 0.9, w * 1.8, h * 1.8);
    // Warm / emissive pane
    ctx.fillStyle = rgbaColor(glowHex, clamp(0.3 + 0.7 * n, 0, 1));
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    // Bright core
    ctx.fillStyle = `rgba(255,255,240,${(0.75 * n).toFixed(3)})`;
    ctx.fillRect(-w * 0.28, -h * 0.28, w * 0.56, h * 0.56);
  }
  ctx.restore();
}

/**
 * Draw a flickering campfire/torch glow (intensifies at night).
 */
function drawHearthFire(ctx, x, y, timeSec, nightAlpha, scale = 1) {
  const n = clamp(nightAlpha, 0, 1);
  if (n < 0.08) return;
  const flicker = 0.86 + 0.22 * Math.sin(timeSec * 9.5 + x * 0.7);
  const r = 4.2 * scale * flicker;
  if (typeof ctx.createRadialGradient === 'function') {
    const grad = ctx.createRadialGradient(x, y, 0.2, x, y, r * 2.5);
    grad.addColorStop(0, `rgba(254,240,138,${(0.92 * n).toFixed(3)})`);
    grad.addColorStop(0.45, `rgba(251,146,60,${(0.58 * n).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(251,146,60,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.5, 0, TWO_PI);
    ctx.fill();
  }
  ctx.fillStyle = `rgba(254,240,138,${(0.95 * n).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(x, y - 0.8 * scale, 1.3 * scale, 2.2 * scale * flicker, 0, 0, TWO_PI);
  ctx.fill();
}

/**
 * Draw rising animated smoke puffs (smokestacks, forges, damaged structures).
 */
function drawSmokePlume(ctx, x, y, timeSec, count = 3, dark = false) {
  for (let i = 0; i < count; i++) {
    const phase = ((timeSec * 0.55 + i / count) % 1 + 1) % 1;
    const px = x + Math.sin(timeSec * 1.8 + i * 2.1) * 2.6 + phase * 5.5;
    const py = y - phase * 18;
    const r = 2.0 + phase * 4.2;
    const alpha = (1 - phase) * (dark ? 0.56 : 0.36);
    ctx.fillStyle = dark
      ? `rgba(30,41,59,${alpha.toFixed(3)})`
      : `rgba(203,213,225,${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, TWO_PI);
    ctx.fill();
  }
}

/**
 * Draw a crisp health bar above a damaged building.
 */
function drawHealthBar(ctx, cx, topY, width, hpPct) {
  const ratio = clamp(hpPct, 0, 1);
  const h = 3.4;
  const x = cx - width * 0.5;
  ctx.fillStyle = 'rgba(15,23,42,0.84)';
  ctx.fillRect(x - 0.9, topY - 0.9, width + 1.8, h + 1.8);
  ctx.fillStyle = ratio <= 0.3 ? '#ef4444' : ratio <= 0.65 ? '#facc15' : '#22c55e';
  ctx.fillRect(x, topY, width * ratio, h);
}

/**
 * Draw soft ground shadow & era-appropriate paved/earth pad.
 */
function drawGroundFootprint(ctx, rx, ry, eraIndex) {
  // Soft ambient occlusion shadow
  drawEllipse(ctx, 2, 4.5, rx * 1.06, ry * 1.06, 'rgba(15,23,42,0.28)');
  const padCol =
    eraIndex >= 6
      ? 'rgba(30,41,59,0.52)'
      : eraIndex >= 4
        ? 'rgba(100,116,139,0.38)'
        : eraIndex >= 2
          ? 'rgba(148,163,184,0.34)'
          : 'rgba(146,112,72,0.30)';
  drawIsoDiamond(ctx, 0, 3, rx, ry, padCol, 'rgba(15,23,42,0.22)', 0.7);
}

/* -------------------------------------------------------------------------- */
/* 3-Stage Construction Scaffolding & Damage Overlays                         */
/* -------------------------------------------------------------------------- */

function drawConstructionStage(ctx, baseRx, baseRy, roofH, pct, timeSec) {
  const p = clamp(pct, 0, 1);
  const progressBarY = -Math.max(18, roofH * p) - 14;

  // Stage 1 (0–33%): Foundation pad, corner stakes, perimeter rope & material stacks
  if (p < 0.34) {
    drawIsoDiamond(ctx, 0, 2, baseRx * 0.9, baseRy * 0.9, 'rgba(148,163,184,0.45)', '#a16207', 1.1);
    const stakes = [
      [-baseRx * 0.75, 2],
      [baseRx * 0.75, 2],
      [0, 2 - baseRy * 0.75],
      [0, 2 + baseRy * 0.75],
    ];
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.6;
    for (const [sx, sy] of stakes) {
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, sy - 7);
      ctx.stroke();
    }
    // Timber / stone stack on foundation
    drawIsoPrism(ctx, -4, 3, 5, 3, 2.8, '#d6a36c', '#92400e', '#78350f');
    drawIsoPrism(ctx, 5, 1, 4, 3, 2.5, '#cbd5e1', '#94a3b8', '#64748b');
  } else {
    // Stage 2 (33–66%) & Stage 3 (66–99%): Vertical scaffolding & cross-braces
    const scafH = Math.max(12, roofH * (p < 0.67 ? 0.68 : 0.96));
    const span = baseRx * 0.74;
    ctx.strokeStyle = p >= 0.67 ? '#ca8a04' : '#a16207';
    ctx.lineWidth = 1.3;
    for (const px of [-span, 0, span]) {
      ctx.beginPath();
      ctx.moveTo(px, 4);
      ctx.lineTo(px, -scafH - 3);
      ctx.stroke();
    }
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 0.9;
    for (let y = -3; y >= -scafH; y -= 8) {
      ctx.beginPath();
      ctx.moveTo(-span, y);
      ctx.lineTo(span, y);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-span, 3);
    ctx.lineTo(span, -scafH);
    ctx.stroke();

    // Stage 3 crane boom gently swaying
    if (p >= 0.67) {
      const boomSway = Math.sin(timeSec * 1.4) * 2.2;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(span * 0.85, 2);
      ctx.lineTo(span * 0.85, -scafH - 12);
      ctx.lineTo(span * 0.85 - 14 + boomSway, -scafH - 9);
      ctx.stroke();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(span * 0.85 - 12 + boomSway, -scafH - 9.4);
      ctx.lineTo(span * 0.85 - 12 + boomSway, -scafH + 2);
      ctx.stroke();
    }
  }

  // Construction progress bar
  const barW = 28;
  ctx.fillStyle = 'rgba(15,23,42,0.86)';
  ctx.fillRect(-barW * 0.5 - 1, progressBarY - 1, barW + 2, 5.2);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(-barW * 0.5, progressBarY, barW * p, 3.2);
}

function drawDamageOverlay(ctx, roofH, hpPct, timeSec) {
  if (hpPct >= 0.75) return;

  // Cracks & scorch patches
  ctx.save();
  ctx.strokeStyle = 'rgba(15,23,42,0.78)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-6, -roofH * 0.55);
  ctx.lineTo(-2, -roofH * 0.38);
  ctx.lineTo(-5, -roofH * 0.22);
  ctx.moveTo(5, -roofH * 0.48);
  ctx.lineTo(8, -roofH * 0.30);
  ctx.stroke();

  drawEllipse(ctx, -3, -roofH * 0.35, 4.2, 2.4, 'rgba(15,23,42,0.28)');
  drawSmokePlume(ctx, -2, -roofH * 0.72, timeSec, hpPct < 0.4 ? 4 : 2, true);

  // Flickering fire flames when heavily damaged (< 40% HP)
  if (hpPct < 0.4) {
    drawHearthFire(ctx, -4, -roofH * 0.45, timeSec * 1.4, 1, 1.15);
    drawHearthFire(ctx, 5, -roofH * 0.32, timeSec * 1.6 + 1.1, 1, 0.95);
    drawSmokePlume(ctx, 5, -roofH * 0.55, timeSec + 0.5, 3, true);
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Era-Evolving Core Civic & Housing Models                                   */
/* -------------------------------------------------------------------------- */

function drawCivicCenterModel(ctx, eraIndex, nightAlpha, timeSec, teamColor) {
  const era = clamp(Math.floor(eraIndex), 0, 7);

  if (era <= 1) {
    // Era 0-1 (Stone / Bronze): Timber & thatch longhouse + campfire courtyard
    drawIsoPrism(ctx, 0, 4, 22, 20, 2.5, '#c29b6c', '#9c784c', '#7c5d39');
    drawIsoPrism(ctx, 0, 1, 15, 12, 10, '#d6b48c', '#b08968', '#8d6e53');
    drawIsoGableRoof(ctx, 0, 1, 15, 12, 10, 10, '#ca8a04', '#a16207');
    // Side lean-to & timber totem
    drawIsoPrism(ctx, -12, 3, 5, 5, 6, '#b45309', '#92400e', '#78350f');
    drawLitWindow(ctx, -5.5, -4.5, 3.2, 3.6, nightAlpha, 0.46);
    drawLitWindow(ctx, 5.5, -4.5, 3.2, 3.6, nightAlpha, -0.46);
    drawTeamBanner(ctx, 13, 0, 19, teamColor, timeSec);
    drawHearthFire(ctx, -9, 6, timeSec, nightAlpha, 0.95);
    drawHearthFire(ctx, 10, 5, timeSec + 0.8, nightAlpha, 0.95);
    return 26;
  }

  if (era <= 3) {
    // Era 2-3 (Iron / Medieval): Stone keep / citadel with crenellations & pitched roof
    drawIsoPrism(ctx, 0, 4, 23, 21, 3, '#cbd5e1', '#94a3b8', '#64748b');
    drawIsoPrism(ctx, 0, 1, 15, 14, 15, '#e2e8f0', '#cbd5e1', '#94a3b8');
    // Corner crenellated turrets
    drawIsoPrism(ctx, -12, -1, 4.2, 4.2, 19, '#e2e8f0', '#94a3b8', '#64748b');
    drawIsoPrism(ctx, 12, -1, 4.2, 4.2, 19, '#e2e8f0', '#94a3b8', '#64748b');
    drawIsoGableRoof(ctx, 0, 1, 13, 12, 15, 9, shadeColor(teamColor, 0.95), shadeColor(teamColor, 0.72));
    // Arched keep gate
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(0, 6, 3.8, Math.PI, 0);
    ctx.lineTo(3.8, 9.5);
    ctx.lineTo(-3.8, 9.5);
    ctx.closePath();
    ctx.fill();
    drawLitWindow(ctx, -6.5, -6, 3.0, 4.2, nightAlpha, 0.48);
    drawLitWindow(ctx, 6.5, -6, 3.0, 4.2, nightAlpha, -0.48);
    drawTeamBanner(ctx, 0, -23, 13, teamColor, timeSec);
    drawHearthFire(ctx, -8, 6, timeSec, nightAlpha, 0.85);
    drawHearthFire(ctx, 8, 6, timeSec + 0.7, nightAlpha, 0.85);
    return 33;
  }

  if (era === 4) {
    // Era 4 (Industrial): Brick & iron grand hall with clocktower
    drawIsoPrism(ctx, 0, 4, 23, 21, 3, '#cbd5e1', '#94a3b8', '#64748b');
    drawIsoPrism(ctx, 0, 1, 16, 14, 16, '#94a3b8', '#b91c1c', '#991b1b');
    drawIsoGableRoof(ctx, 0, 1, 16, 14, 16, 7, '#475569', '#334155');
    // Central clocktower
    drawIsoPrism(ctx, 0, -14, 5.5, 5.5, 16, '#cbd5e1', '#b91c1c', '#7f1d1d');
    drawEllipse(ctx, 0, -24, 3.2, 3.2, nightAlpha > 0.2 ? '#fef08a' : '#f8fafc', '#1e293b', 0.9);
    // Clock spire
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(-5, -30);
    ctx.lineTo(0, -39);
    ctx.lineTo(5, -30);
    ctx.closePath();
    ctx.fill();
    for (const wx of [-8, -3, 3, 8]) {
      drawLitWindow(ctx, wx, -5, 2.6, 3.6, nightAlpha, wx < 0 ? 0.45 : -0.45);
    }
    drawTeamBanner(ctx, 13, -15, 14, teamColor, timeSec);
    return 40;
  }

  if (era === 5) {
    // Era 5 (Modern): Glass-and-steel capitol with colonnade & rooftop antenna
    drawIsoPrism(ctx, 0, 4, 24, 22, 3, '#e2e8f0', '#cbd5e1', '#94a3b8');
    drawIsoPrism(ctx, 0, 1, 16, 15, 20, '#bae6fd', '#38bdf8', '#0284c7');
    drawIsoPrism(ctx, 0, -19, 10, 10, 9, '#e0f2fe', '#7dd3fc', '#0369a1');
    // Team accent frieze
    drawIsoPrism(ctx, 0, -17, 16.4, 15.4, 1.8, teamColor, shadeColor(teamColor, 0.85), shadeColor(teamColor, 0.68));
    for (let fl = 0; fl < 3; fl++) {
      const wy = -2 - fl * 5.2;
      drawLitWindow(ctx, -7, wy, 7, 2.0, nightAlpha, 0.48, '#fef08a');
      drawLitWindow(ctx, 7, wy, 7, 2.0, nightAlpha, -0.48, '#fef08a');
    }
    drawTeamBanner(ctx, 14, 0, 20, teamColor, timeSec);
    return 36;
  }

  // Era 6-7 (Silicon / AI & Singularity): Sleek white/obsidian arcology spire with floating holo-rings
  drawIsoPrism(ctx, 0, 4, 24, 22, 3, '#334155', '#1e293b', '#0f172a');
  drawIsoPrism(ctx, 0, 1, 15, 15, 14, '#f8fafc', '#cbd5e1', '#64748b');
  drawIsoPrism(ctx, 0, -13, 10, 10, 16, '#f8fafc', '#0f172a', '#1e293b');
  drawIsoPrism(ctx, 0, -29, 5.5, 5.5, 14, '#e0f2fe', '#38bdf8', '#7c3aed');

  // Floating holographic rings
  const bob = Math.sin(timeSec * 2.4) * 1.8;
  const glow = 0.55 + 0.45 * Math.sin(timeSec * 3.5);
  ctx.save();
  ctx.strokeStyle = `rgba(34,211,238,${clamp(0.45 + 0.45 * nightAlpha + 0.1 * glow, 0, 1).toFixed(3)})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(0, -24 + bob, 16, 6.2, Math.sin(timeSec * 0.8) * 0.12, 0, TWO_PI);
  ctx.stroke();
  ctx.strokeStyle = `rgba(168,85,247,${clamp(0.4 + 0.45 * nightAlpha, 0, 1).toFixed(3)})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(0, -35 - bob * 0.7, 11, 4.2, -Math.sin(timeSec * 0.9) * 0.14, 0, TWO_PI);
  ctx.stroke();
  ctx.restore();

  // Emissive trims
  const sciGlow = era >= 7 ? '#a855f7' : '#22d3ee';
  drawLitWindow(ctx, -5, -18, 6, 1.8, Math.max(0.35, nightAlpha), 0.48, sciGlow);
  drawLitWindow(ctx, 5, -18, 6, 1.8, Math.max(0.35, nightAlpha), -0.48, sciGlow);
  drawEllipse(ctx, 0, -45, 2.8, 2.8, rgbaColor(sciGlow, clamp(0.65 + 0.35 * glow, 0, 1)));
  return 46;
}

function drawResidentialModel(ctx, typeId, eraIndex, nightAlpha, timeSec, teamColor, isOccupied) {
  const winNight = isOccupied ? nightAlpha : nightAlpha * 0.12;
  const effectiveEra =
    typeId === 'arcology'
      ? Math.max(6, eraIndex)
      : typeId === 'brick_apartment'
        ? Math.max(4, eraIndex)
        : typeId === 'timber_house'
          ? Math.max(2, eraIndex)
          : eraIndex;

  if (effectiveEra <= 1 && (typeId === 'mud_hut' || typeId === 'hut' || typeId === 'house')) {
    // Era 0-1: Round mud-brick hut with conical thatched roof & campfire
    drawIsoCylinder(ctx, 0, 2, 10.5, 5.4, 8, '#c29b6c', '#a88255');
    // Arched hearth doorway
    ctx.fillStyle = winNight > 0.2 ? '#f59e0b' : '#451a03';
    ctx.beginPath();
    ctx.arc(-2.5, 3.8, 2.4, Math.PI, 0);
    ctx.lineTo(-0.1, 6);
    ctx.lineTo(-4.9, 6);
    ctx.closePath();
    ctx.fill();
    drawLitWindow(ctx, 4.5, -1.8, 2.4, 2.4, winNight, -0.25);
    // Conical thatched roof
    ctx.fillStyle = '#ca8a04';
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(-12.5, -5.8);
    ctx.quadraticCurveTo(0, -19, 0, -18);
    ctx.lineTo(12.5, -5.8);
    ctx.quadraticCurveTo(0, -1.2, -12.5, -5.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawHearthFire(ctx, 11, 5.5, timeSec, winNight, 0.85);
    return 18;
  }

  if (effectiveEra <= 3) {
    // Era 2-3: Half-timbered stone/plaster house with pitched roof & chimney
    drawIsoPrism(ctx, 0, 2, 12, 10, 10.5, '#e7d5b8', '#d6c09d', '#b89f78');
    ctx.strokeStyle = '#5c4033';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(-12, 2); ctx.lineTo(-12, -8.5);
    ctx.moveTo(0, 8); ctx.lineTo(0, -2.5);
    ctx.moveTo(10, 2); ctx.lineTo(10, -8.5);
    ctx.stroke();
    const roofL = effectiveEra >= 3 ? '#9a3412' : '#b45309';
    const roofR = effectiveEra >= 3 ? '#7c2d12' : '#92400e';
    drawIsoGableRoof(ctx, 0, 2, 12, 10, 10.5, 8.5, roofL, roofR);
    drawIsoPrism(ctx, -4.5, -14, 2.2, 2.2, 6, '#94a3b8', '#64748b', '#475569');
    if (isOccupied) drawSmokePlume(ctx, -4.5, -20, timeSec, 2, false);
    drawLitWindow(ctx, -5.5, -1.5, 3.0, 3.0, winNight, 0.48);
    drawLitWindow(ctx, 4.8, -1.8, 3.0, 3.0, winNight, -0.48);
    return 22;
  }

  if (effectiveEra <= 5) {
    // Era 4-5: Brick apartment block (Era 4) or modern steel-and-glass residence (Era 5)
    const isModern = effectiveEra >= 5;
    const wallL = isModern ? '#64748b' : '#b91c1c';
    const wallR = isModern ? '#475569' : '#991b1b';
    const topC = isModern ? '#cbd5e1' : '#94a3b8';
    drawIsoPrism(ctx, 0, 2, 13.5, 12, 23, topC, wallL, wallR);
    drawIsoPrism(ctx, 0, -21, 14, 12.5, 1.8, '#e2e8f0', '#94a3b8', '#64748b');
    if (!isModern) {
      drawIsoPrism(ctx, -4.5, -23, 3.2, 3.2, 4.8, '#a16207', '#854d0e', '#713f12');
    } else {
      drawIsoPrism(ctx, 0, -23, 6, 5, 3.5, '#38bdf8', '#0284c7', '#0369a1');
    }
    for (let fl = 0; fl < 3; fl++) {
      const wy = -2 - fl * 6.4;
      drawLitWindow(ctx, -8.2, wy - 1.2, 2.6, 2.8, winNight, 0.48);
      drawLitWindow(ctx, -3.5, wy + 1.1, 2.6, 2.8, winNight, 0.48);
      drawLitWindow(ctx, 3.8, wy + 1.0, 2.6, 2.8, winNight, -0.48);
      drawLitWindow(ctx, 8.2, wy - 1.2, 2.6, 2.8, winNight * 0.85, -0.48);
    }
    return 30;
  }

  // Era 6-7: Sleek white/obsidian Arcology megastructure with sky-gardens & glowing holo ring
  drawIsoPrism(ctx, 0, 3, 18, 17, 12, '#34d399', '#f1f5f9', '#cbd5e1');
  drawIsoPrism(ctx, 0, -9, 13, 12.5, 15, '#10b981', '#1e293b', '#0f172a');
  drawIsoPrism(ctx, 0, -24, 8, 8, 14, '#e0f2fe', '#38bdf8', '#0284c7');
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -38);
  ctx.lineTo(0, -47);
  ctx.stroke();
  const pulse = 0.55 + 0.45 * Math.sin(timeSec * 3.8);
  drawEllipse(ctx, 0, -47, 2.5, 2.5, `rgba(34,211,238,${pulse.toFixed(3)})`);
  const sciNight = Math.max(0.3, winNight);
  drawLitWindow(ctx, -6, -15, 7.5, 1.8, sciNight, 0.48, '#22d3ee');
  drawLitWindow(ctx, 6, -15, 7.5, 1.8, sciNight, -0.48, '#22d3ee');
  drawLitWindow(ctx, -3.8, -29, 4.8, 1.6, sciNight, 0.48, '#a855f7');
  drawLitWindow(ctx, 3.8, -29, 4.8, 1.6, sciNight, -0.48, '#a855f7');
  drawTeamBanner(ctx, 13, -9, 10, teamColor, timeSec);
  return 47;
}

/* -------------------------------------------------------------------------- */
/* Distinct Economy, Military, Science & Wonder Building Models               */
/* -------------------------------------------------------------------------- */

function drawLumberCampModel(ctx, nightAlpha, timeSec) {
  // Timber shelter shed
  drawIsoPrism(ctx, -4, 1, 10, 8, 8.5, '#a16207', '#78350f', '#5c2d0c');
  drawIsoGableRoof(ctx, -4, 1, 10, 8, 8.5, 5.5, '#b45309', '#92400e');
  // Sawbuck trestle
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-12, 7); ctx.lineTo(-8, 1);
  ctx.moveTo(-8, 7); ctx.lineTo(-12, 1);
  ctx.stroke();
  // Stacked timber log pile
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i === 1 ? '#92400e' : '#78350f';
    ctx.fillRect(5, 3 - i * 2.3, 11, 2.1);
    drawEllipse(ctx, 5, 4 - i * 2.3, 1.15, 1.15, '#d6a36c');
  }
  drawHearthFire(ctx, 2, 3, timeSec, nightAlpha, 0.75);
  return 17;
}

function drawQuarryModel(ctx, eraIndex, nightAlpha, timeSec) {
  // Stepped isometric excavation pit
  drawIsoDiamond(ctx, 0, 3, 18, 9, '#475569', '#1e293b', 0.9);
  drawIsoDiamond(ctx, 0, 4.5, 12, 6, '#334155', '#1e293b', 0.7);
  // Cut stone blocks
  drawIsoPrism(ctx, -8, 3, 5.5, 4.5, 5, '#cbd5e1', '#94a3b8', '#64748b');
  drawIsoPrism(ctx, 7, 4, 4.8, 4, 4.2, '#e2e8f0', '#94a3b8', '#64748b');
  // Crane derrick (timber in early eras, steel in Era 4+)
  const craneCol = eraIndex >= 4 ? '#f59e0b' : '#78350f';
  const swing = Math.sin(timeSec * 1.1) * 1.6;
  ctx.strokeStyle = craneCol;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(0, -19);
  ctx.lineTo(12 + swing, -14);
  ctx.stroke();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(10 + swing, -14.8);
  ctx.lineTo(10 + swing, -4);
  ctx.stroke();
  drawHearthFire(ctx, -11, 4, timeSec, nightAlpha, 0.75);
  return 22;
}

function drawFarmModel(ctx, nightAlpha, timeSec) {
  // Tilled crop rows swaying with timeSec
  drawIsoDiamond(ctx, -5, 5, 17, 8.5, '#713f12', '#451a03', 0.7);
  const sway = Math.sin(timeSec * 2.6) * 1.4;
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 1.6;
  for (let row = -2; row <= 2; row++) {
    const ox = -5 + row * 3.0;
    const oy = 5 + row * 1.5;
    ctx.beginPath();
    ctx.moveTo(ox - 6, oy + 2.5);
    ctx.lineTo(ox + 6 + sway, oy - 3.5);
    ctx.stroke();
  }
  // Barn & cylindrical grain silo
  drawIsoPrism(ctx, 6, -1, 9, 7.5, 8.5, '#dc2626', '#b91c1c', '#7f1d1d');
  drawIsoGableRoof(ctx, 6, -1, 9, 7.5, 8.5, 5.5, '#78350f', '#5c2d0c');
  drawIsoCylinder(ctx, 15, -2, 3.5, 1.9, 12, '#cbd5e1', '#94a3b8');
  drawLitWindow(ctx, 3.5, -4, 2.6, 2.6, nightAlpha, 0.45);
  return 18;
}

function drawGranaryModel(ctx, nightAlpha) {
  drawIsoPrism(ctx, -4, 2, 11, 9, 9.5, '#d6b48c', '#b08968', '#8d6e53');
  drawIsoGableRoof(ctx, -4, 2, 11, 9, 9.5, 6, '#ca8a04', '#a16207');
  // Twin ribbed grain silos
  drawIsoCylinder(ctx, 8, 1, 4.2, 2.2, 14, '#d97706', '#f59e0b');
  drawIsoCylinder(ctx, 14, 3, 3.6, 1.9, 11, '#b45309', '#d97706');
  // Iron ribs
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 0.7;
  for (const ry of [-4, -8, -11]) {
    ctx.beginPath();
    ctx.ellipse(8, ry, 4.2, 2.0, 0, 0, Math.PI);
    ctx.stroke();
  }
  drawLitWindow(ctx, -7, -2.5, 2.8, 2.8, nightAlpha, 0.48);
  return 20;
}

function drawBarracksModel(ctx, eraIndex, nightAlpha, timeSec, teamColor) {
  const wallTop = eraIndex >= 4 ? '#cbd5e1' : eraIndex >= 2 ? '#94a3b8' : '#b45309';
  const wallL = eraIndex >= 4 ? '#64748b' : eraIndex >= 2 ? '#64748b' : '#92400e';
  const wallR = eraIndex >= 4 ? '#475569' : eraIndex >= 2 ? '#475569' : '#78350f';

  // Fortified main keep & courtyard
  drawIsoPrism(ctx, 0, 2, 16, 12, 13, wallTop, wallL, wallR);
  // Corner battlements
  drawIsoPrism(ctx, -12, -10, 3.8, 3.8, 4.5, '#cbd5e1', '#94a3b8', '#64748b');
  drawIsoPrism(ctx, 12, -10, 3.8, 3.8, 4.5, '#cbd5e1', '#94a3b8', '#64748b');
  // Training dummies in front yard
  for (const dx of [-13, -8]) {
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(dx, 9); ctx.lineTo(dx, 2);
    ctx.moveTo(dx - 2.4, 4.5); ctx.lineTo(dx + 2.4, 4.5);
    ctx.stroke();
    drawEllipse(ctx, dx, 1.5, 1.4, 1.4, '#d6b48c');
  }
  drawTeamBanner(ctx, 0, -11, 15, teamColor, timeSec);
  drawLitWindow(ctx, -6, -3, 3.0, 3.5, nightAlpha, 0.48);
  drawLitWindow(ctx, 6, -3, 3.0, 3.5, nightAlpha, -0.48);
  return 26;
}

function drawArcheryRangeModel(ctx, nightAlpha, timeSec, teamColor) {
  // Timber pavilion awning
  drawIsoPrism(ctx, -6, 1, 9, 8, 8, '#a16207', '#78350f', '#5c2d0c');
  drawIsoGableRoof(ctx, -6, 1, 9, 8, 8, 5, shadeColor(teamColor, 0.9), shadeColor(teamColor, 0.7));
  // Painted bullseye targets along the range
  for (let i = 0; i < 3; i++) {
    const tx = 6 + i * 4.5;
    const ty = 4 - i * 2.2;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(tx, ty + 3); ctx.lineTo(tx, ty - 2);
    ctx.stroke();
    drawEllipse(ctx, tx, ty - 2.5, 2.8, 3.2, '#f8fafc', '#1e293b', 0.6);
    drawEllipse(ctx, tx, ty - 2.5, 1.8, 2.1, '#ef4444');
    drawEllipse(ctx, tx, ty - 2.5, 0.8, 1.0, '#facc15');
  }
  drawTeamBanner(ctx, -6, -12, 10, teamColor, timeSec);
  drawHearthFire(ctx, -1, 5, timeSec, nightAlpha, 0.7);
  return 20;
}

function drawStableOrWorkshopModel(ctx, nightAlpha, timeSec, teamColor) {
  // Main timber-and-stone barn/forge
  drawIsoPrism(ctx, -2, 2, 14, 10, 9.5, '#b45309', '#92400e', '#78350f');
  drawIsoGableRoof(ctx, -2, 2, 14, 10, 9.5, 6.5, '#d97706', '#b45309');
  // Stall doors
  ctx.fillStyle = '#451a03';
  ctx.fillRect(-9, -1, 3.8, 5.4);
  ctx.fillRect(2, -1, 3.8, 5.4);
  // Forge chimney with rising smoke
  drawIsoPrism(ctx, -9, -10, 2.6, 2.6, 9, '#94a3b8', '#64748b', '#475569');
  drawSmokePlume(ctx, -9, -19, timeSec, 3, false);
  // Paddock fence corral + chariot wheel
  ctx.strokeStyle = '#a16207';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(8, 5); ctx.lineTo(16, 1); ctx.lineTo(16, -3);
  ctx.stroke();
  drawEllipse(ctx, 12, 4, 3.2, 3.6, null, '#78350f', 1.4);
  drawTeamBanner(ctx, 6, -11, 10, teamColor, timeSec);
  drawHearthFire(ctx, -12, 4, timeSec, nightAlpha, 0.8);
  return 21;
}

function drawResearchHallModel(ctx, eraIndex, nightAlpha, timeSec, teamColor) {
  const isModern = eraIndex >= 5;
  drawIsoPrism(ctx, 0, 2, 15, 13, 13.5, isModern ? '#e2e8f0' : '#f1f5f9', '#cbd5e1', '#94a3b8');

  if (!isModern) {
    // Observatory dome + brass telescope
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.arc(0, -12, 8.4, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    const angle = Math.sin(timeSec * 0.7) * 0.25;
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(1, -16);
    ctx.lineTo(1 + Math.cos(-0.6 + angle) * 10, -16 + Math.sin(-0.6 + angle) * 10);
    ctx.stroke();
  } else {
    // Rotating radar / satellite dish
    const rot = timeSec * 1.4;
    const dx = Math.cos(rot) * 7.5;
    const dy = Math.sin(rot) * 2.8;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(0, -21);
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(dx * 0.35, -22 + dy * 0.35, 7.5, 4.2, rot * 0.3, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();
    drawEllipse(ctx, dx * 0.5, -23 + dy * 0.5, 1.6, 1.6, '#22d3ee');
  }

  const glowCol = eraIndex >= 6 ? '#38bdf8' : '#fde047';
  drawLitWindow(ctx, -6, -3, 3.4, 3.8, Math.max(eraIndex >= 6 ? 0.3 : 0, nightAlpha), 0.48, glowCol);
  drawLitWindow(ctx, 6, -3, 3.4, 3.8, Math.max(eraIndex >= 6 ? 0.3 : 0, nightAlpha), -0.48, glowCol);
  drawTeamBanner(ctx, -11, -11, 10, teamColor, timeSec);
  return 28;
}

function drawFactoryModel(ctx, nightAlpha, timeSec, teamColor) {
  // Heavy main ordnance / industrial hall
  drawIsoPrism(ctx, 0, 3, 18, 14, 13.5, '#64748b', '#475569', '#334155');
  // Sawtooth industrial roof bays
  for (let i = -1; i <= 1; i++) {
    drawIsoGableRoof(ctx, i * 5.2, 3 - i * 2.2, 5.2, 12, 13.5, 4.5, '#94a3b8', '#475569');
  }
  // Armored bay door (furnace orange glow at night)
  ctx.fillStyle = nightAlpha > 0.25 ? '#ea580c' : '#1e293b';
  ctx.fillRect(-9, -2, 7.5, 8);
  // Twin smokestacks puffing animated smoke
  drawIsoPrism(ctx, 8, -11, 2.4, 2.4, 15, '#475569', '#334155', '#1e293b');
  drawIsoPrism(ctx, 13, -8, 2.2, 2.2, 12, '#475569', '#334155', '#1e293b');
  drawSmokePlume(ctx, 8, -26, timeSec, 3, false);
  drawSmokePlume(ctx, 13, -20, timeSec + 0.45, 3, false);

  drawLitWindow(ctx, 6, -2.5, 4.4, 2.8, nightAlpha, -0.48, '#fb923c');
  drawTeamBanner(ctx, -12, -10, 11, teamColor, timeSec);
  return 29;
}

function drawPowerPlantModel(ctx, eraIndex, nightAlpha, timeSec) {
  if (eraIndex >= 6) {
    // Solar-fusion array with glowing plasma core
    drawIsoPrism(ctx, 0, 3, 18, 15, 6, '#1e293b', '#0f172a', '#020617');
    drawIsoPrism(ctx, -8, -2, 6, 10, 2, '#0284c7', '#0369a1', '#075985');
    drawIsoPrism(ctx, 8, -2, 6, 10, 2, '#0284c7', '#0369a1', '#075985');
    const pulse = 0.65 + 0.35 * Math.sin(timeSec * 4.2);
    drawEllipse(ctx, 0, -9, 6.5, 6.5, `rgba(34,211,238,${(0.35 * pulse).toFixed(3)})`, '#22d3ee', 1.4);
    drawEllipse(ctx, 0, -9, 3.2, 3.2, '#e0f2fe');
    return 22;
  }
  // Cooling towers + turbine hall
  drawIsoPrism(ctx, -6, 3, 10, 9, 10, '#94a3b8', '#64748b', '#475569');
  drawIsoCylinder(ctx, 7, 1, 5.5, 3.0, 17, '#cbd5e1', '#64748b');
  drawIsoCylinder(ctx, 14, 4, 4.5, 2.5, 14, '#cbd5e1', '#64748b');
  drawSmokePlume(ctx, 7, -17, timeSec, 3, false);
  drawSmokePlume(ctx, 14, -11, timeSec + 0.5, 2, false);
  drawLitWindow(ctx, -9, -1, 4.5, 2.8, nightAlpha, 0.48, '#fde047');
  return 24;
}

function drawWatchtowerModel(ctx, eraIndex, nightAlpha, timeSec, teamColor) {
  const isSciFi = eraIndex >= 6;
  const wallL = isSciFi ? '#0f172a' : eraIndex >= 2 ? '#78716c' : '#92400e';
  const wallR = isSciFi ? '#1e293b' : eraIndex >= 2 ? '#57534e' : '#78350f';
  const topC = isSciFi ? '#38bdf8' : '#cbd5e1';

  drawIsoPrism(ctx, 0, 2, 7.5, 7.5, 22, topC, wallL, wallR);
  drawIsoPrism(ctx, 0, -20, 9.8, 9.8, 4, topC, '#94a3b8', '#64748b');
  drawTeamBanner(ctx, 4.5, -24, 11, teamColor, timeSec);
  if (isSciFi) {
    const pulse = 0.55 + 0.45 * Math.sin(timeSec * 4.5);
    drawEllipse(ctx, 0, -27, 3.6, 3.6, `rgba(34,211,238,${pulse.toFixed(3)})`);
  } else {
    drawHearthFire(ctx, -2.5, -25, timeSec, nightAlpha, 1.05);
  }
  return 34;
}


function drawGatehouseModel(ctx, eraIndex, nightAlpha, timeSec, teamColor) {
  const isSciFi = eraIndex >= 6;
  const wallL = isSciFi ? '#1e293b' : '#94a3b8';
  const wallR = isSciFi ? '#0f172a' : '#64748b';
  const topC = isSciFi ? '#38bdf8' : '#cbd5e1';

  // Twin flanking gate towers + stone bridge arch
  drawIsoPrism(ctx, -9, 3, 6.5, 6.5, 18, topC, wallL, wallR);
  drawIsoPrism(ctx, 9, 3, 6.5, 6.5, 18, topC, wallL, wallR);
  drawIsoPrism(ctx, 0, -9, 13, 5.5, 5, topC, '#cbd5e1', '#94a3b8');
  drawTeamBanner(ctx, -9, -16, 10, teamColor, timeSec);
  drawTeamBanner(ctx, 9, -16, 10, teamColor, timeSec);
  drawHearthFire(ctx, 0, -14, timeSec, nightAlpha, 0.9);
  return 28;
}

function drawDroneHangarModel(ctx, nightAlpha, timeSec, teamColor) {
  // Hexagonal composite landing pad
  drawEllipse(ctx, 0, 2, 20, 10, '#334155', '#06b6d4', 1.2);
  // Sleek dome hangar
  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.ellipse(-3, -2, 11.5, 10.5, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Pulsing cyan landing lights
  const glow = clamp(0.45 + 0.55 * Math.sin(timeSec * 4.4) + 0.25 * nightAlpha, 0, 1);
  drawEllipse(ctx, 11.5, 2, 2.3, 1.2, `rgba(34,211,238,${glow.toFixed(3)})`);
  drawEllipse(ctx, 6.5, 6.2, 2.0, 1.0, `rgba(34,211,238,${glow.toFixed(3)})`);
  drawEllipse(ctx, -3, -6, 3.4, 1.6, teamColor);
  return 22;
}

function drawShipyardModel(ctx, eraIndex, nightAlpha, timeSec, teamColor) {
  // Waterfront slipway pier & drydock basin
  drawIsoDiamond(ctx, 2, 4, 21, 10.5, '#0284c7', '#0369a1', 0.9);
  drawIsoPrism(ctx, -8, 2, 10, 7, 4, '#b45309', '#92400e', '#78350f');
  // Hull under construction on stocks
  ctx.fillStyle = eraIndex >= 4 ? '#64748b' : '#78350f';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-4, 4);
  ctx.lineTo(10, -2);
  ctx.lineTo(14, 1);
  ctx.lineTo(2, 7.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Gantry crane spanning slipway
  const craneCol = eraIndex >= 4 ? '#f59e0b' : '#a16207';
  const trolley = Math.sin(timeSec * 1.2) * 5;
  ctx.strokeStyle = craneCol;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(-12, 0); ctx.lineTo(-12, -20);
  ctx.moveTo(8, -8); ctx.lineTo(8, -24);
  ctx.moveTo(-14, -19); ctx.lineTo(11, -24);
  ctx.stroke();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-2 + trolley, -21.5);
  ctx.lineTo(-2 + trolley, -7);
  ctx.stroke();
  drawTeamBanner(ctx, -12, -20, 10, teamColor, timeSec);
  drawHearthFire(ctx, -8, -1, timeSec, nightAlpha, 0.75);
  return 27;
}

function drawMilitaryAirfieldModel(ctx, nightAlpha, timeSec, teamColor) {
  // Paved asphalt runway strip
  ctx.save();
  ctx.fillStyle = '#334155';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-26, 2);
  ctx.lineTo(10, -14);
  ctx.lineTo(24, -7);
  ctx.lineTo(-12, 9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Dashed runway centerline
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(-18, 5);
  ctx.lineTo(16, -10.5);
  ctx.stroke();
  ctx.setLineDash([]);

  // Blinking approach lights (bright at night)
  const blink = Math.sin(timeSec * 5.0) > 0 ? 1 : 0.35;
  const lightAlpha = clamp(0.25 + 0.75 * nightAlpha, 0, 1) * blink;
  const pts = [[-22, 3], [-12, 7.5], [10, -12], [20, -7.5]];
  for (let i = 0; i < pts.length; i++) {
    const [lx, ly] = pts[i];
    drawEllipse(ctx, lx, ly, 1.8, 1.8, i < 2 ? `rgba(250,204,21,${lightAlpha.toFixed(3)})` : `rgba(239,68,68,${lightAlpha.toFixed(3)})`);
  }

  // Arched corrugated hangar
  drawIsoPrism(ctx, -10, -6, 9, 7, 7, '#94a3b8', '#64748b', '#475569');
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.ellipse(-10, -13, 8.5, 4.5, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();

  // ATC Radar tower
  drawIsoPrism(ctx, 13, 3, 4, 4, 15, '#e2e8f0', '#94a3b8', '#64748b');
  drawLitWindow(ctx, 13, -10, 5.5, 2.2, Math.max(0.25, nightAlpha), 0, '#38bdf8');
  const radAngle = timeSec * 2.4;
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(13 - Math.cos(radAngle) * 4.5, -14);
  ctx.lineTo(13 + Math.cos(radAngle) * 4.5, -14);
  ctx.stroke();

  drawTeamBanner(ctx, -18, -11, 10, teamColor, timeSec);
  ctx.restore();
  return 24;
}

function drawSingularityCoreSiteModel(ctx, nightAlpha, timeSec, teamColor) {
  // Grand obsidian containment plinth
  drawIsoPrism(ctx, 0, 5, 26, 24, 5, '#1e293b', '#0f172a', '#020617');
  drawIsoPrism(ctx, 0, 0, 18, 16, 8, '#334155', '#1e293b', '#0f172a');

  // Four glowing containment pylons
  const pylons = [[-16, -2], [16, -2], [0, -12], [0, 8]];
  for (const [px, py] of pylons) {
    drawIsoPrism(ctx, px, py, 2.8, 2.8, 16, '#f8fafc', '#334155', '#0f172a');
    drawEllipse(ctx, px, py - 16, 1.8, 1.8, '#22d3ee');
  }

  // Vertical energy beam
  const pulse = 0.65 + 0.35 * Math.sin(timeSec * 3.6);
  const beamAlpha = clamp(0.25 + 0.35 * pulse + 0.25 * nightAlpha, 0, 0.9);
  ctx.fillStyle = `rgba(34,211,238,${(beamAlpha * 0.45).toFixed(3)})`;
  ctx.fillRect(-3.5, -56, 7, 46);
  ctx.fillStyle = `rgba(224,242,254,${beamAlpha.toFixed(3)})`;
  ctx.fillRect(-1.2, -56, 2.4, 46);

  // Multi-ring levitating energy reactor
  const coreY = -26 + Math.sin(timeSec * 2.2) * 2.2;
  ctx.save();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#22d3ee';
  ctx.beginPath();
  ctx.ellipse(0, coreY, 15, 6.2, timeSec * 0.7, 0, TWO_PI);
  ctx.stroke();

  ctx.strokeStyle = '#a855f7';
  ctx.beginPath();
  ctx.ellipse(0, coreY, 12.5, 5.2, -timeSec * 0.95, 0, TWO_PI);
  ctx.stroke();

  ctx.strokeStyle = teamColor || '#38bdf8';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(0, coreY, 9.5, 4.0, timeSec * 1.4, 0, TWO_PI);
  ctx.stroke();
  ctx.restore();

  // Animated orbital particles
  for (let i = 0; i < 4; i++) {
    const a = timeSec * 2.4 + (i * Math.PI) / 2;
    const ox = Math.cos(a) * 14;
    const oy = coreY + Math.sin(a) * 5.8;
    drawEllipse(ctx, ox, oy, 1.8, 1.8, i % 2 === 0 ? '#67e8f9' : '#d8b4fe');
  }

  // Glowing singularity core
  drawEllipse(ctx, 0, coreY, 6.2 * pulse, 6.2 * pulse, 'rgba(168,85,247,0.38)');
  drawEllipse(ctx, 0, coreY, 3.8, 3.8, '#22d3ee');
  drawEllipse(ctx, 0, coreY, 1.8, 1.8, '#ffffff');
  return 54;
}

/* -------------------------------------------------------------------------- */
/* Public Entry Point                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Draw an era-evolving 2.5D isometric Civ-RTS building model.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} building - Building state (`typeId`, `occupied`, `occupants`, etc.)
 * @param {{
 *   x?: number,
 *   y?: number,
 *   scale?: number,
 *   eraIndex?: number,
 *   nightAlpha?: number,
 *   timeSec?: number,
 *   teamColor?: string,
 *   constructionPct?: number,
 *   hpPct?: number
 * }} [opts]
 */
export function drawCivBuildingModel(ctx, building, opts = {}) {
  if (!ctx || !building) return;

  const {
    x = 0,
    y = 0,
    scale = 1,
    eraIndex = 0,
    nightAlpha = 0,
    timeSec = 0,
    teamColor = '#3b82f6',
    constructionPct = 1,
    hpPct = 1,
  } = opts || {};

  if (!(scale > 0)) return;

  const typeId = building.typeId || building.id || 'mud_hut';
  const pct = clamp(Number.isFinite(constructionPct) ? constructionPct : 1, 0, 1);
  const hpRatio = clamp(Number.isFinite(hpPct) ? hpPct : 1, 0, 1);
  const night = clamp(Number.isFinite(nightAlpha) ? nightAlpha : 0, 0, 1);
  const era = clamp(Number.isFinite(eraIndex) ? eraIndex : 0, 0, 7);
  const isOccupied = building.occupied !== false && (building.occupants == null || building.occupants > 0);
  const isTraining = Boolean(
    opts?.isTraining || building?.trainingQueue?.length || building?.trainQueue?.length || building?.training
  );

  const isGrand =
    typeId === 'civic_center' ||
    typeId === 'arcology' ||
    typeId === 'siege_tank_factory' ||
    typeId === 'military_airfield' ||
    typeId === 'singularity_core_site' ||
    typeId === 'castle' ||
    typeId === 'siege_workshop' ||
    typeId === 'missile_silo' ||
    typeId.startsWith('wonder_');
  const baseRx = isGrand ? 24 : 17;
  const baseRy = baseRx * 0.5;

  // Painted-art drop-in hook: if a ready painted sprite exists, draw it in place
  // of the procedural model while keeping scaffolding, damage, and health overlays.
  const paintedEntry = getPaintedBuilding(typeId, era);
  if (paintedEntry) {
    const roofHeight = drawPaintedBuilding(ctx, paintedEntry, { x, y, scale, constructionPct: pct });
    if (pct < 1 || hpRatio < 0.75 || hpRatio < 1) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      if (pct < 1) drawConstructionStage(ctx, baseRx, baseRy, roofHeight, pct, timeSec);
      if (pct >= 0.34 && hpRatio < 0.75) drawDamageOverlay(ctx, roofHeight, hpRatio, timeSec);
      if (hpRatio < 1) drawHealthBar(ctx, 0, -roofHeight - 10, 28, hpRatio);
      ctx.restore();
    }
    return;
  }

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft ground shadow & footprint pad
  drawGroundFootprint(ctx, baseRx, baseRy, era);

  let roofHeight = 22;

  // Stage 1 construction (< 34%): only foundation + stakes (hide full building silhouette)
  if (pct >= 0.34) {
    ctx.save();
    if (pct < 1) {
      const buildScaleY = 0.45 + 0.55 * clamp((pct - 0.34) / 0.66, 0, 1);
      ctx.scale(1, buildScaleY);
    }

    if (AOE_BUILDING_DISPATCH_SET.has(typeId)) {
      const h = drawAoeBuildingModel(ctx, building, {
        ...opts,
        x: 0,
        y: 0,
        scale: 1,
        eraIndex: era,
        nightAlpha: night,
        timeSec,
        teamColor,
        constructionPct: pct,
        hpPct: hpRatio,
        isTraining,
      });
      roofHeight = Number.isFinite(h) ? h : (isGrand ? 30 : 24);
    } else if (CORE_BUILDING_DISPATCH_SET.has(typeId)) {
      const h = drawCoreBuildingModel(ctx, building, {
        ...opts,
        x: 0,
        y: 0,
        scale: 1,
        eraIndex: era,
        nightAlpha: night,
        timeSec,
        teamColor,
        constructionPct: pct,
        hpPct: hpRatio,
        isTraining,
      });
      roofHeight = Number.isFinite(h) ? h : (isGrand ? 30 : 24);
    } else if (RON_BUILDING_DISPATCH_SET.has(typeId)) {
      const h = drawRonBuildingModel(ctx, building, {
        ...opts,
        x: 0,
        y: 0,
        scale: 1,
        eraIndex: era,
        nightAlpha: night,
        timeSec,
        teamColor,
        constructionPct: pct,
        hpPct: hpRatio,
        isTraining,
      });
      roofHeight = Number.isFinite(h) ? h : (isGrand ? 34 : 24);
    } else switch (typeId) {
      case 'civic_center':
        roofHeight = drawCivicCenterModel(ctx, era, night, timeSec, teamColor);
        break;
      case 'mud_hut':
      case 'hut':
      case 'house':
      case 'timber_house':
      case 'brick_apartment':
      case 'arcology':
        roofHeight = drawResidentialModel(ctx, typeId, era, night, timeSec, teamColor, isOccupied);
        break;
      case 'lumber_camp':
        roofHeight = drawLumberCampModel(ctx, night, timeSec);
        break;
      case 'quarry_camp':
      case 'quarry':
        roofHeight = drawQuarryModel(ctx, era, night, timeSec);
        break;
      case 'farm':
        roofHeight = drawFarmModel(ctx, night, timeSec);
        break;
      case 'granary':
        roofHeight = drawGranaryModel(ctx, night);
        break;
      case 'barracks':
        roofHeight = drawBarracksModel(ctx, era, night, timeSec, teamColor);
        break;
      case 'archery_range':
        roofHeight = drawArcheryRangeModel(ctx, night, timeSec, teamColor);
        break;
      case 'chariot_stable':
      case 'stable':
      case 'workshop':
        roofHeight = drawStableOrWorkshopModel(ctx, night, timeSec, teamColor);
        break;
      case 'research_hall':
      case 'research_lab':
        roofHeight = drawResearchHallModel(ctx, era, night, timeSec, teamColor);
        break;
      case 'siege_tank_factory':
      case 'factory':
        roofHeight = drawFactoryModel(ctx, night, timeSec, teamColor);
        break;
      case 'power_plant':
        roofHeight = drawPowerPlantModel(ctx, era, night, timeSec);
        break;
      case 'watchtower':
        roofHeight = drawWatchtowerModel(ctx, era, night, timeSec, teamColor);
        break;
      case 'gatehouse':
        roofHeight = drawGatehouseModel(ctx, era, night, timeSec, teamColor);
        break;
      case 'drone_hangar':
        roofHeight = drawDroneHangarModel(ctx, night, timeSec, teamColor);
        break;
      case 'shipyard':
        roofHeight = drawShipyardModel(ctx, era, night, timeSec, teamColor);
        break;
      case 'military_airfield':
        roofHeight = drawMilitaryAirfieldModel(ctx, night, timeSec, teamColor);
        break;
      case 'singularity_core_site':
        roofHeight = drawSingularityCoreSiteModel(ctx, night, timeSec, teamColor);
        break;
      default:
        drawIsoPrism(ctx, 0, 2, 13, 12, 13, '#cbd5e1', teamColor, shadeColor(teamColor, 0.72));
        drawLitWindow(ctx, -4, -3, 3, 3, night, 0.48);
        roofHeight = 16;
        break;
    }

    ctx.restore();
  }

  // 3-Stage Construction Scaffolding when incomplete
  if (pct < 1) {
    drawConstructionStage(ctx, baseRx, baseRy, roofHeight, pct, timeSec);
  }

  // Damage cracks, smoke & fire states when HP < 75%
  if (pct >= 0.34 && hpRatio < 0.75) {
    drawDamageOverlay(ctx, roofHeight, hpRatio, timeSec);
  }

  // Health bar when damaged
  if (hpRatio < 1) {
    drawHealthBar(ctx, 0, -roofHeight - 10, 28, hpRatio);
  }

  ctx.restore();
}

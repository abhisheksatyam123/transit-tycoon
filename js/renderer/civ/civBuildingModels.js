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

import { periodThemeActive } from '../effects/periodTheme.js';
import { CIV_BUILDINGS, CIV_BUILDING_BY_ID } from '../../config/civ/civUnits.js';
import { AOE_BUILDING_MODEL_TYPES, drawAoeBuildingModel } from '../models/aoeBuildingModels.js';
import { CORE_BUILDING_MODEL_TYPES, drawCoreBuildingModel } from '../models/coreBuildingModels.js';
import { RON_BUILDING_MODEL_TYPES, drawRonBuildingModel } from '../models/ronWonderModels.js';
import { getPaintedBuilding, drawPaintedBuilding, drawPaintedGrounding, drawPaintedSilhouetteShadow } from '../core/paintedSprites.js';
import { drawSpriteBuilding } from '../core/staticSprites.js';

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
 * Draw soft ground shadow & era-appropriate paved/earth pad.
 */
function drawGroundFootprint(ctx, rx, ry, eraIndex, fw = 0, fh = 0, slopeDrop = 0, seed = '', contactOnly = false) {
  // Warm footprint-scaled courtyard + SE shadow + AO (ctx already translated/scaled).
  const w = fw > 0 ? fw : Math.max(0.5, rx / 22.6);
  const h = fh > 0 ? fh : w;
  drawPaintedGrounding(ctx, { x: 0, y: 0, scale: 1, w, h, eraIndex, slopeDrop, contactOnly, seed: seed || 'proc:' + w + 'x' + h });
}

/* -------------------------------------------------------------------------- */
/* 3-Stage Construction Scaffolding & Damage Overlays                         */
/* -------------------------------------------------------------------------- */

/**
 * T32: baked painted sprites exist only for early eras. Dwellings from Era III onward
 * and the Classical civic centre must draw their era-evolved procedural model instead
 * of falling back to the Stone/Bronze painted PNG/SVG.
 */
export function skipLegacyPainted(typeId, era) {
  const e = Math.round(era);
  if (typeId === 'mud_hut' || typeId === 'hut' || typeId === 'house') return e >= 2;
  if (typeId === 'civic_center') return e === 2 || e === 4;
  if (typeId === 'castle') return e >= 4;
  if (typeId === 'market') return e >= 6;
  if (typeId === 'watchtower') return e >= 6;
  return false;
}

function drawConstructionStage(ctx, baseRx, baseRy, roofH, pct, timeSec) {
  const p = clamp(pct, 0, 1);
  const progressBarY = -Math.max(18, roofH * p) - 14;

  // Grounded foundation slab under every construction stage (matches footprint).
  drawIsoPrism(ctx, 0, 3, baseRx * 0.96, baseRy * 0.96, 2.4, '#b8b2a4', '#8c8576', '#6b6558', 'rgba(15,23,42,0.4)');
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
    if (p >= 0.67 && periodThemeActive()) {
      // period: a lashed timber lifting pole with a hanging stone on rope (no steel crane boom)
      const sw = Math.sin(timeSec * 1.4) * 1.5;
      ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(span * 0.85, 2); ctx.lineTo(span * 0.85, -scafH - 8); ctx.lineTo(span * 0.85 - 10, -scafH - 5); ctx.stroke();
      ctx.strokeStyle = '#c9a66b'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(span * 0.85 - 10, -scafH - 5); ctx.lineTo(span * 0.85 - 10 + sw, -scafH + 1); ctx.stroke();
      ctx.fillStyle = '#9a948a'; ctx.fillRect(span * 0.85 - 12 + sw, -scafH + 1, 4, 3);
    } else if (p >= 0.67) {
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

  if (era === 2) {
    // Era 2 (Classical Iron): Greco-Roman colonnaded forum temple.
    drawEllipse(ctx, 0, 8, 28, 13, 'rgba(15,23,42,0.22)');
    // Three-step marble stylobate
    drawIsoPrism(ctx, 0, 6, 25, 21, 1.6, '#f6f2e8', '#dcd6c8', '#bdb5a3');
    drawIsoPrism(ctx, 0, 4.6, 22.5, 19, 1.6, '#f8f5ec', '#e2dccf', '#c4bcaa');
    drawIsoPrism(ctx, 0, 3.2, 20, 17, 1.6, '#faf7ef', '#e6e0d3', '#cac2b0');
    // Cella with terracotta pitched tile roof
    drawIsoPrism(ctx, 0, 0, 14, 11, 11, '#efe9db', '#d8cfba', '#b8ad94');
    drawIsoGableRoof(ctx, 0, 0, 15, 12, 11, 11, '#c2603a', '#9a4a2b');
    // Fluted marble columns with capitals and bases
    const colX = [-16, -9.6, -3.2, 3.2, 9.6, 16];
    for (const cx of colX) {
      ctx.fillStyle = '#e9e3d4';
      ctx.fillRect(cx - 1.5, -9, 3, 15);
      ctx.fillStyle = '#c9c1ad';
      ctx.fillRect(cx + 0.5, -9, 1, 15);
      ctx.strokeStyle = 'rgba(120,110,90,0.55)';
      ctx.lineWidth = 0.4;
      ctx.beginPath();
      ctx.moveTo(cx - 0.4, -9); ctx.lineTo(cx - 0.4, 6);
      ctx.stroke();
      ctx.fillStyle = '#faf6ea';
      ctx.fillRect(cx - 2.3, -10.4, 4.6, 1.6); // capital
      ctx.fillRect(cx - 2.3, 6, 4.6, 1.2);     // base
    }
    // Entablature + triangular pediment with carved tympanum
    ctx.fillStyle = '#ece6d6';
    ctx.fillRect(-19, -13.6, 38, 3.2);
    ctx.fillStyle = '#f4efe2';
    ctx.strokeStyle = '#b45a35';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-20, -13.6); ctx.lineTo(0, -26); ctx.lineTo(20, -13.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d9c3a4';
    ctx.beginPath();
    ctx.moveTo(-13, -14.6); ctx.lineTo(0, -22.6); ctx.lineTo(13, -14.6);
    ctx.closePath();
    ctx.fill();
    drawEllipse(ctx, 0, -17.4, 2.6, 2.2, '#c9892f', '#8a5a1b', 0.6);
    // Bronze-trimmed central portal
    ctx.fillStyle = '#7a4d22';
    ctx.fillRect(-2.8, -7, 5.6, 13);
    ctx.strokeStyle = '#d4a24c';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(-2.8, -7, 5.6, 13);
    drawLitWindow(ctx, 0, -4, 2.2, 6, nightAlpha, 0, '#fbbf24');
    // Courtyard braziers + banners
    for (const bx of [-23, 23]) {
      ctx.fillStyle = '#8a5a2b';
      ctx.fillRect(bx - 0.6, 3, 1.2, 4);
      drawEllipse(ctx, bx, 3, 2.4, 1.1, '#c9892f', '#5b3a14', 0.5);
      drawHearthFire(ctx, bx, 2.4, timeSec + bx * 0.02, Math.max(nightAlpha, 0.2), 0.7);
    }
    drawTeamBanner(ctx, -20, -2, 14, teamColor, timeSec);
    drawTeamBanner(ctx, 20, -2, 14, teamColor, timeSec + 0.5);
    return 36;
  }

  if (era === 3) {
    // Era 3 (Medieval): guildhall with a steep red tile roof and timber gallery.
    drawIsoPrism(ctx, 0, 4, 23, 21, 3, '#cbd5e1', '#94a3b8', '#64748b');
    drawIsoPrism(ctx, 0, 1, 17, 14, 14, '#e4d6bd', '#b9a27e', '#806c52');
    drawIsoGableRoof(ctx, 0, 1, 17, 14, 14, 12, '#9a3412', '#7c2d12');
    drawIsoPrism(ctx, 0, -11, 4.5, 4.5, 11, '#d6c8ae', '#a68e6b', '#74624c');
    drawIsoGableRoof(ctx, 0, -11, 4.5, 4.5, 11, 6, '#7c2d12', '#5c241d');
    ctx.fillStyle = '#452b20';
    ctx.fillRect(-3.5, 2, 7, 7);
    for (const wx of [-9, -3, 3, 9]) drawLitWindow(ctx, wx, -4, 2.8, 3.4, nightAlpha, wx < 0 ? 0.45 : -0.45);
    ctx.strokeStyle = '#5c4033'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-15, 1); ctx.lineTo(-15, -8); ctx.moveTo(15, 1); ctx.lineTo(15, -8); ctx.stroke();
    drawTeamBanner(ctx, 13, -14, 14, teamColor, timeSec);
    return 35;
  }

  if (era === 4) {
    // Era 4 (Gunpowder & Maritime): Admiralty Governor's Hall - ochre stucco, arcade portico,
    // terracotta hipped roof, dormers, clock cupola and a harbour pennant.
    drawIsoPrism(ctx, 0, 5, 26, 23, 3.5, '#a8a29e', '#78716c', '#57534e');
    drawIsoPrism(ctx, 0, 2, 20, 17, 14, '#f1e3c0', '#d9b878', '#b8924f');
    // Arched arcade portico on both visible faces
    for (const ax of [-12, -6, 0, 6, 12]) {
      ctx.fillStyle = '#5b4630';
      ctx.beginPath();
      ctx.moveTo(ax - 2, 9); ctx.lineTo(ax - 2, 4.5);
      ctx.quadraticCurveTo(ax, 0.5, ax + 2, 4.5); ctx.lineTo(ax + 2, 9);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#f5f0e0'; ctx.lineWidth = 0.8; ctx.stroke();
    }
    drawIsoPrism(ctx, 0, 3, 21, 18, 1.6, '#e7e5e4', '#a8a29e', '#78716c');
    // Hipped terracotta/slate roof
    drawIsoGableRoof(ctx, 0, 1, 20, 17, 14, 9, '#b4533c', '#8f3f2e');
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-20, -10); ctx.lineTo(20, -10); ctx.stroke();
    // Dormers
    for (const dx of [-9, 9]) {
      drawIsoPrism(ctx, dx, -6, 3.2, 3, 4, '#f1e3c0', '#d9b878', '#b8924f');
      drawIsoGableRoof(ctx, dx, -6, 3.2, 3, 4, 3, '#475569', '#334155');
      drawLitWindow(ctx, dx, -9, 1.8, 2.4, nightAlpha, dx < 0 ? 0.45 : -0.45);
    }
    // Clock tower cupola
    drawIsoPrism(ctx, 0, -14, 5, 5, 10, '#f5ead0', '#d9b878', '#a98245');
    drawEllipse(ctx, 0, -22, 2.4, 2.4, nightAlpha > 0.2 ? '#fef08a' : '#f8fafc', '#1e293b', 0.9);
    ctx.fillStyle = '#1e3a5f';
    ctx.beginPath(); ctx.moveTo(-5.5, -28); ctx.lineTo(0, -40); ctx.lineTo(5.5, -28); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(15,23,42,0.5)'; ctx.lineWidth = 0.8; ctx.stroke();
    for (const wx of [-14, -8, 8, 14]) drawLitWindow(ctx, wx, -3, 2.4, 3.2, nightAlpha, wx < 0 ? 0.45 : -0.45);
    drawTeamBanner(ctx, 16, -12, 18, teamColor, timeSec);
    return 44;
  }

  if (era === 5) {
    // Era 5 (Industrial & Steam): Brick & iron grand hall with clocktower
    drawIsoPrism(ctx, 0, 4, 23, 21, 3, '#cbd5e1', '#94a3b8', '#64748b');
    drawIsoPrism(ctx, 0, 1, 16, 14, 16, '#d6cab8', '#9c3f30', '#7a2e23');
    drawIsoGableRoof(ctx, 0, 1, 16, 14, 16, 7, '#3f4652', '#2f3540');
    // Sandstone quoins + cornice, arched windows and a clock pediment
    drawIsoPrism(ctx, 0, -14.6, 16.6, 14.6, 1.6, '#d6cab8', '#bdb09b', '#9b8f7c');
    drawIsoPrism(ctx, -7.6, -1, 1.6, 1.6, 15, '#d6cab8', '#c4b8a4', '#a89c88');
    drawIsoPrism(ctx, 7.6, -1, 1.6, 1.6, 15, '#d6cab8', '#c4b8a4', '#a89c88');
    drawIsoPrism(ctx, 10, -4, 2.4, 2.4, 18, '#5b5f66', '#464a52', '#33363d'); // factory chimney
    // Central clocktower
    drawIsoPrism(ctx, 0, -14, 5.5, 5.5, 16, '#d6cab8', '#9c3f30', '#7a2e23');
    drawEllipse(ctx, 0, -24, 3.2, 3.2, nightAlpha > 0.2 ? '#fef08a' : '#f8fafc', '#1e293b', 0.9);
    // Clock spire
    ctx.fillStyle = '#3f4652';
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

  if (era === 6) {
    // Era 6 (Modern): Municipal Glass Plaza - stepped pale-concrete podium, limestone/slate wings, muted steel-blue curtain wall
    drawIsoPrism(ctx, 0, 6, 27, 23, 2, '#e5e7e4', '#c9ccc8', '#a7ada9');
    drawIsoPrism(ctx, 0, 4, 24.5, 21, 2, '#eceeea', '#d2d5d0', '#aeb4af');
    drawIsoPrism(ctx, -13, 1, 7, 10, 11, '#d9d3c4', '#bdb6a5', '#938d7e'); // limestone west wing
    drawIsoPrism(ctx, 13, 1, 7, 10, 11, '#6f7b88', '#56626f', '#3f4a56'); // slate east wing
    drawIsoPrism(ctx, 0, 1, 15, 14, 19, '#b8c9d6', '#8fa7ba', '#5f7a90'); // muted curtain-wall tower
    // Curtain-wall mullions
    ctx.strokeStyle = 'rgba(226,236,244,0.55)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let m = -6; m <= 6; m += 3) { ctx.moveTo(m - 1, -10 + m * 0.46); ctx.lineTo(m - 1, 2 + m * 0.46); }
    for (let r = 0; r < 4; r++) { ctx.moveTo(-8, -9 + r * 3.2 + 0.4); ctx.lineTo(0, -4.8 + r * 3.2 + 0.4); }
    ctx.stroke();
    // Team accent band + roof plant, helipad and flagpole
    drawIsoPrism(ctx, 0, -17, 15.4, 14.4, 1.4, teamColor, shadeColor(teamColor, 0.85), shadeColor(teamColor, 0.68));
    drawEllipse(ctx, 0, -20, 5.5, 2.8, '#cbd5e1', '#64748b', 0.6);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-1.4, -21.2, 0.8, 2.4); ctx.fillRect(0.6, -21.2, 0.8, 2.4); ctx.fillRect(-1.4, -20.4, 2.8, 0.7);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(6, -19); ctx.lineTo(6, -33); ctx.stroke();
    drawTeamBanner(ctx, 6, -33, 8, teamColor, timeSec);
    for (let fl = 0; fl < 3; fl++) {
      const wy = -2 - fl * 5.2;
      drawLitWindow(ctx, -13, wy, 4.5, 1.8, nightAlpha, 0.48, '#fef3c7');
      drawLitWindow(ctx, 13, wy, 4.5, 1.8, nightAlpha, -0.48, '#fef3c7');
    }
    return 38;
  }

  // Era VIII civic hall: broad, legible public building rather than another tower.
  // A stepped council chamber and open, columned entry create a low civic silhouette.
  drawIsoPrism(ctx, 0, 4, 25, 22, 3, '#d8e1e6', '#82929a', '#5f727d');
  drawIsoPrism(ctx, 0, 1, 20, 16, 12, '#c7d8db', '#70868b', '#50696e');
  drawIsoPrism(ctx, 0, -11, 15, 12, 8, '#e5eceb', '#9cb1ae', '#6b8582');
  drawIsoPrism(ctx, 0, -19, 17, 13, 1.8, '#66a989', shadeColor(teamColor, 0.9), shadeColor(teamColor, 0.68));
  drawIsoPrism(ctx, 0, -21, 8, 6, 6, '#b7ceca', '#718c87', '#526f6c');
  // Canopy and recessed public doors provide an obvious entrance at game scale.
  drawIsoPrism(ctx, 0, 0, 8.5, 5.2, 2.4, shadeColor(teamColor, 1.1), shadeColor(teamColor, 0.8), shadeColor(teamColor, 0.62));
  ctx.fillStyle = '#20363a';
  ctx.fillRect(-4, 0, 3.2, 7);
  ctx.fillRect(0.8, 0, 3.2, 7);
  ctx.strokeStyle = 'rgba(231,245,241,0.72)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-5.5, -4); ctx.lineTo(5.5, -4);
  ctx.moveTo(-5.5, -1); ctx.lineTo(5.5, -1);
  ctx.stroke();
  for (const wx of [-13, -8, 8, 13]) {
    drawLitWindow(ctx, wx, -5, 2.1, 4.4, nightAlpha, wx < 0 ? 0.48 : -0.48, '#a5f3e1');
  }
  drawTeamBanner(ctx, 17, -9, 15, teamColor, timeSec);
  drawEllipse(ctx, 0, -27, 3.2, 1.7, rgbaColor('#7dd3fc', 0.72), '#e0f2fe', 0.7);
  return 34;
}

function drawEraHouse(ctx, era, nightAlpha, timeSec, teamColor, winNight, isOccupied) {
  if (era === 2) {
    // Classical: limestone stucco courtyard villa, hipped terracotta roof, doorway colonnade
    drawIsoDiamond(ctx, 0, 4, 15, 8, '#e5dcc4', 'rgba(120,100,70,0.5)', 0.6);
    drawIsoPrism(ctx, 0, 2, 12.5, 10, 9, '#f2ead6', '#e3d8bd', '#c7b998');
    drawIsoGableRoof(ctx, 0, 2, 13.5, 11, 9, 6, '#c2603a', '#9a4a2b');
    ctx.fillStyle = '#f8f3e4';
    for (const cx of [-4.5, -1.5, 1.5, 4.5]) ctx.fillRect(cx - 0.55, -1, 1.1, 9);
    ctx.fillRect(-6, -2, 12, 1.2);
    ctx.fillStyle = winNight > 0.2 ? '#f59e0b' : '#5b3a22';
    ctx.fillRect(-1.6, 1, 3.2, 6);
    drawLitWindow(ctx, -8.5, -1, 2.4, 2.8, winNight, 0.46);
    drawLitWindow(ctx, 8.5, -1, 2.4, 2.8, winNight, -0.46);
    return 18;
  }
  if (era === 3) {
    // Medieval: stone base, half-timbered upper storey, steep slate roof, chimney
    drawIsoPrism(ctx, 0, 3, 12, 9.5, 4, '#b8b2a6', '#8f897d', '#6f695f');
    drawIsoPrism(ctx, 0, -1, 11.5, 9, 7, '#eadfc4', '#d8c9a6', '#b8a680');
    ctx.strokeStyle = '#4a2f1d';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-11, -1); ctx.lineTo(-11, -8); ctx.moveTo(0, 6); ctx.lineTo(0, -1);
    ctx.moveTo(11, -1); ctx.lineTo(11, -8); ctx.moveTo(-11, -8); ctx.lineTo(0, -1); ctx.moveTo(11, -8); ctx.lineTo(0, -1);
    ctx.stroke();
    drawIsoGableRoof(ctx, 0, -1, 12.5, 10, 7, 11, '#586674', '#3e4955');
    drawIsoPrism(ctx, 5, -17, 2.4, 2.4, 7, '#a8a29e', '#78716c', '#57534e');
    if (isOccupied) drawSmokePlume(ctx, 5, -24, timeSec, 2, false);
    drawLitWindow(ctx, -5, 0, 2.8, 3, winNight, 0.48);
    drawLitWindow(ctx, 5, 0, 2.8, 3, winNight, -0.48);
    return 26;
  }
  if (era === 4) {
    // Gunpowder & Maritime: baroque plaster townhome, red-clay mansard roof, dormers
    drawIsoPrism(ctx, 0, 3, 11.5, 9, 14, '#efdcc2', '#dcc3a0', '#bca07c');
    drawIsoPrism(ctx, 0, -11, 12, 9.5, 1.2, '#f7ecd8', '#d9c4a2', '#b8a07c');
    drawIsoGableRoof(ctx, 0, 3, 12, 10, 15, 8, '#b4533c', '#8f3f2e');
    for (const dx of [-5, 5]) {
      drawIsoPrism(ctx, dx, -10, 2.2, 2, 3.4, '#f1e4cc', '#d8c3a0', '#b8a07c');
      drawIsoGableRoof(ctx, dx, -10, 2.4, 2.2, 3.4, 2.6, '#9a3b27', '#7a2e1e');
    }
    for (const fy of [0, -6]) {
      drawLitWindow(ctx, -5, fy, 2.4, 3, winNight, 0.48, '#fcd34d');
      drawLitWindow(ctx, 5, fy, 2.4, 3, winNight, -0.48, '#fcd34d');
    }
    ctx.fillStyle = '#4a2f1d';
    ctx.fillRect(-1.5, 3, 3, 6);
    return 30;
  }
  if (era === 5) {
    // Industrial: red-brick Victorian rowhouse, slate roof, chimneys, sash windows
    drawIsoPrism(ctx, 0, 3, 14, 10, 15, '#d6cab8', '#9c3f30', '#7a2e23');
    ctx.strokeStyle = 'rgba(60,20,10,0.35)';
    ctx.lineWidth = 0.4;
    for (let by = -10; by < 8; by += 2.4) { ctx.beginPath(); ctx.moveTo(-13, by + 2); ctx.lineTo(0, by + 7); ctx.lineTo(13, by + 2); ctx.stroke(); }
    drawIsoGableRoof(ctx, 0, 3, 14.5, 10.5, 15, 6, '#3f4652', '#2f3540');
    for (const cx of [-8, 8]) drawIsoPrism(ctx, cx, -13, 2.2, 2.2, 7, '#9c3f30', '#7a2e23', '#5f2318');
    if (isOccupied) drawSmokePlume(ctx, -8, -21, timeSec, 2, true);
    for (const fy of [-1, -8]) {
      drawLitWindow(ctx, -7, fy + 1, 2.4, 4.2, winNight, 0.48);
      drawLitWindow(ctx, 6.5, fy, 2.4, 4.2, winNight, -0.48);
    }
    ctx.fillStyle = '#2b1d14';
    ctx.fillRect(-1.6, 3, 3.2, 6);
    return 30;
  }
  if (era === 6) {
    // Modern: concrete-and-glass apartment block with balconies and lit bands
    drawIsoPrism(ctx, 0, 3, 13, 11, 22, '#d4d4d8', '#9ca3af', '#6b7280');
    drawIsoPrism(ctx, 0, -19, 13.5, 11.5, 1.6, '#e5e7eb', '#9ca3af', '#6b7280');
    for (let fl = 0; fl < 4; fl++) {
      const by = 0 - fl * 5;
      ctx.fillStyle = 'rgba(56,189,248,0.75)';
      ctx.fillRect(-11.5, by - 2, 9, 2.6);
      ctx.fillRect(2.5, by - 1, 9, 2.6);
      drawIsoPrism(ctx, -9, by + 3, 3, 1.6, 0.9, '#f3f4f6', '#9ca3af', '#6b7280');
      drawLitWindow(ctx, -7, by - 2, 4, 2.4, winNight, 0.48, '#fde68a');
    }
    drawIsoPrism(ctx, 4, -22, 3, 2.4, 2.2, '#9ca3af', '#6b7280', '#4b5563');
    return 33;
  }
  // Era 7: alabaster-and-titanium eco-pod with sky-garden terrace and cyan glass
  drawIsoDiamond(ctx, 0, 5, 15, 8, '#cfd8d6', 'rgba(71,85,105,0.5)', 0.6);
  drawIsoCylinder(ctx, 0, 3, 12, 6, 12, '#eef2f0', '#cfd8d6');
  drawIsoCylinder(ctx, 0, -9, 8.5, 4.4, 7, '#f6f8f7', '#d8e0de');
  drawEllipse(ctx, 0, -17, 7, 3.4, '#5aa97a', '#2f6b4c', 0.6);
  drawEllipse(ctx, 2, -18, 2.4, 1.4, '#86d6a0');
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.ellipse(0, -2, 12.4, 6.2, 0, 0.1, Math.PI - 0.1); ctx.stroke();
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 2.6);
  const g = Math.max(0.3, winNight);
  drawLitWindow(ctx, -6, -2, 5, 3, g, 0.3, '#67e8f9');
  drawLitWindow(ctx, 3, -2, 5, 3, g, -0.3, '#67e8f9');
  drawLitWindow(ctx, -2, -12, 4, 2.4, g, 0, '#67e8f9');
  drawEllipse(ctx, 0, -20, 1.4, 1.4, 'rgba(34,211,238,' + (0.45 + 0.4 * pulse).toFixed(3) + ')');
  return 30;
}

function drawResidentialModel(ctx, typeId, eraIndex, nightAlpha, timeSec, teamColor, isOccupied) {
  const winNight = isOccupied ? nightAlpha : nightAlpha * 0.12;
  const effectiveEra =
    typeId === 'arcology'
      ? Math.max(7, eraIndex)
      : typeId === 'brick_apartment'
        ? Math.max(5, eraIndex)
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

  if (effectiveEra >= 2 && (typeId === 'mud_hut' || typeId === 'hut' || typeId === 'house')) {
    return drawEraHouse(ctx, Math.min(7, Math.floor(effectiveEra)), nightAlpha, timeSec, teamColor, winNight, isOccupied);
  }

  if (effectiveEra <= 4) {
    // Era 2-4: Half-timbered stone/plaster house with pitched roof & chimney
    drawIsoPrism(ctx, 0, 2, 12, 10, 10.5, '#e7d5b8', '#d6c09d', '#b89f78');
    ctx.strokeStyle = '#5c4033';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(-12, 2); ctx.lineTo(-12, -8.5);
    ctx.moveTo(0, 8); ctx.lineTo(0, -2.5);
    ctx.moveTo(10, 2); ctx.lineTo(10, -8.5);
    ctx.stroke();
    // Era 4 (Gunpowder & Maritime): colonial slate roof over timber-and-masonry walls
    const roofL = effectiveEra >= 4 ? '#475569' : effectiveEra >= 3 ? '#9a3412' : '#b45309';
    const roofR = effectiveEra >= 4 ? '#334155' : effectiveEra >= 3 ? '#7c2d12' : '#92400e';
    drawIsoGableRoof(ctx, 0, 2, 12, 10, 10.5, 8.5, roofL, roofR);
    drawIsoPrism(ctx, -4.5, -14, 2.2, 2.2, 6, '#94a3b8', '#64748b', '#475569');
    if (isOccupied) drawSmokePlume(ctx, -4.5, -20, timeSec, 2, false);
    drawLitWindow(ctx, -5.5, -1.5, 3.0, 3.0, winNight, 0.48);
    drawLitWindow(ctx, 4.8, -1.8, 3.0, 3.0, winNight, -0.48);
    return 22;
  }

  if (effectiveEra <= 6) {
    // Era 5-6: Brick apartment block (Era 5) or modern steel-and-glass residence (Era 6)
    const isModern = effectiveEra >= 6;
    const wallL = isModern ? '#64748b' : '#9c3f30';
    const wallR = isModern ? '#475569' : '#7a2e23';
    const topC = isModern ? '#cbd5e1' : '#d6cab8';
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

  if (typeId === 'brick_apartment' && eraIndex >= 7) {
    // Era VIII: titanium/glass residential mid-rise with balconies and solar roof.
    drawIsoPrism(ctx, 0, 4, 15, 12, 3, '#475569', '#334155', '#1e293b');
    drawIsoPrism(ctx, 0, 1, 13, 10.5, 21, '#e2e8f0', '#b6c2d0', '#8393a7');
    for (let fl = 0; fl < 4; fl++) {
      const by = -2 - fl * 5;
      drawIsoPrism(ctx, 0, by, 14, 11.4, 1, '#f8fafc', '#94a3b8', '#64748b');
      for (const wx of [-8, -2.6, 3, 8]) {
        drawLitWindow(ctx, wx, by + 2.4, 3, 2.6, Math.max(0.3, winNight), wx < 0 ? 0.48 : -0.48, '#fcd9a0');
      }
    }
    drawIsoPrism(ctx, 0, -20, 13.5, 11, 1.6, '#cbd5e1', '#64748b', '#475569');
    drawIsoPrism(ctx, 0, -22, 10, 6, 1, '#1e3a5f', '#0f2742', '#0b1d33');
    drawEllipse(ctx, 0, -23.6, 8, 3.2, null, 'rgba(34,211,238,0.7)', 0.9);
    ctx.fillStyle = '#342c28';
    ctx.fillRect(-2.4, 2.6, 4.8, 6.4);
    ctx.fillStyle = teamColor;
    ctx.fillRect(-3.5, -0.5, 7, 1.6);
    return 30;
  }

  if (typeId === 'brick_apartment') {
    // Compact, L-shaped masonry mid-rise; keep it human-scaled in Era VIII.
    drawIsoPrism(ctx, 0, 3, 14, 11, 20, '#c8b8a0', '#9a4d3e', '#71392f');
    drawIsoPrism(ctx, -9, 2, 5.5, 5, 14, '#d2c2a7', '#a95a45', '#773d32');
    drawIsoPrism(ctx, 0, -17, 14.5, 11.5, 2.1, '#d9d2c5', '#7b746b', '#554f4b');
    for (let fl = 0; fl < 4; fl++) {
      const wy = -1 - fl * 4.7;
      for (const wx of [-8.2, -2.5, 3.4, 8.6]) {
        drawLitWindow(ctx, wx, wy, 2.6, 2.9, winNight, wx < 0 ? 0.48 : -0.48, '#f6cb7a');
      }
    }
    // Deep lobby opening with a clearly visible team-colour lintel.
    ctx.fillStyle = '#342c28';
    ctx.fillRect(-2, 2, 4.8, 7.2);
    ctx.fillStyle = teamColor;
    ctx.fillRect(-3.5, -0.5, 7.8, 1.6);
    drawIsoPrism(ctx, -8, -20, 2.3, 2.3, 5, '#87776a', '#62564d', '#493f39');
    drawIsoPrism(ctx, 7, -20, 2.2, 2.2, 4.2, '#87776a', '#62564d', '#493f39');
    drawEllipse(ctx, 7, -23, 2.2, 0.9, '#67946d');
    return 28;
  }

  // Arcology: tall tapered atrium tower on a broad, inhabited service podium.
  drawIsoPrism(ctx, 0, 4, 20, 18, 5, '#22313d', '#17232d', '#101922');
  drawIsoPrism(ctx, 0, 0, 15, 13, 8, '#b8c9cc', '#627981', '#344b55');
  drawIsoPrism(ctx, 0, -8, 12, 11, 25, '#d8e7e5', '#325968', '#203b49');
  drawIsoPrism(ctx, 0, -33, 7.5, 6.8, 18, '#d8e6e8', '#31768a', '#244c63');
  drawIsoPrism(ctx, 0, -13, 3.2, 2.5, 27, '#91e3d3', '#399b9f', '#236a7b');
  for (const fy of [-5, -13, -21, -29]) {
    const taper = Math.max(0, -fy - 5);
    drawIsoPrism(ctx, 0, fy, 13.2 - taper * 0.18, 11.5 - taper * 0.14, 1.5,
      '#58a984', '#3f826c', '#285a55');
  }
  ctx.fillStyle = '#132b34';
  ctx.fillRect(-4.2, 1, 3.2, 7);
  ctx.fillRect(1, 1, 3.2, 7);
  const pulse = 0.58 + 0.42 * Math.sin(timeSec * 3.8);
  drawEllipse(ctx, 0, -51, 2.2, 2.2, 'rgba(34,211,238,' + pulse.toFixed(3) + ')');
  const sciNight = Math.max(0.24, winNight);
  for (const wx of [-7, 7]) drawLitWindow(ctx, wx, -17, 3, 10, sciNight, wx < 0 ? 0.48 : -0.48, '#7de6ed');
  drawTeamBanner(ctx, 15, -1, 11, teamColor, timeSec);
  return 53;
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
  const craneCol = eraIndex >= 5 ? '#f59e0b' : '#78350f';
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
  const wallTop = eraIndex >= 5 ? '#cbd5e1' : eraIndex >= 2 ? '#94a3b8' : '#b45309';
  const wallL = eraIndex >= 5 ? '#64748b' : eraIndex >= 2 ? '#64748b' : '#92400e';
  const wallR = eraIndex >= 5 ? '#475569' : eraIndex >= 2 ? '#475569' : '#78350f';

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
  const isModern = eraIndex >= 6;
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

  const glowCol = eraIndex >= 7 ? '#38bdf8' : '#fde047';
  drawLitWindow(ctx, -6, -3, 3.4, 3.8, Math.max(eraIndex >= 7 ? 0.3 : 0, nightAlpha), 0.48, glowCol);
  drawLitWindow(ctx, 6, -3, 3.4, 3.8, Math.max(eraIndex >= 7 ? 0.3 : 0, nightAlpha), -0.48, glowCol);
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
  if (eraIndex >= 7) {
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
  if (eraIndex >= 7) {
    // Era VIII: orbital sensor spire - alabaster tapered shaft, titanium base, cyan halo.
    const pulse = 0.55 + 0.45 * Math.sin(timeSec * 3.2);
    drawIsoPrism(ctx, 0, 4, 8.5, 8.5, 4, '#334155', '#1e293b', '#0f172a');
    drawIsoPrism(ctx, 0, 0, 5.8, 5.8, 20, '#f1f5f9', '#cbd5e1', '#94a3b8');
    drawIsoPrism(ctx, 0, -20, 3.6, 3.6, 14, '#e2e8f0', '#b6c4d6', '#7b8aa0');
    drawIsoPrism(ctx, 0, -12, 1.2, 1.2, 26, '#22d3ee', '#0e7490', '#155e75');
    drawEllipse(ctx, 0, -22, 8.4, 4.2, null, 'rgba(34,211,238,' + (0.45 + 0.4 * pulse).toFixed(3) + ')', 1.6);
    drawEllipse(ctx, 0, -35, 4.6, 2.3, 'rgba(15,23,42,0.85)', '#22d3ee', 1);
    drawEllipse(ctx, 0, -38, 2.2, 2.2, 'rgba(34,211,238,' + pulse.toFixed(3) + ')');
    drawTeamBanner(ctx, 3.5, -30, 8, teamColor, timeSec);
    return 42;
  }
  if (eraIndex >= 6) {
    // Era VII: reinforced concrete security tower, radar dish and floodlight beacon.
    drawIsoPrism(ctx, 0, 3, 8, 8, 4, '#9ca3af', '#6b7280', '#4b5563');
    drawIsoPrism(ctx, 0, 0, 5.2, 5.2, 24, '#d1d5db', '#9ca3af', '#6b7280');
    drawIsoPrism(ctx, 0, -24, 8.6, 8.6, 6, '#e5e7eb', '#475569', '#334155');
    drawLitWindow(ctx, -3, -22, 5, 2.4, nightAlpha, 0.48, '#fde68a');
    drawIsoPrism(ctx, 0, -30, 1, 1, 7, '#64748b', '#475569', '#334155');
    drawEllipse(ctx, 2, -37, 5.2, 2.2, '#e2e8f0', '#475569', 0.8);
    const blink = 0.5 + 0.5 * Math.sin(timeSec * 5);
    drawEllipse(ctx, -5, -31, 1.8, 1.8, 'rgba(254,240,138,' + (0.5 + 0.5 * blink).toFixed(3) + ')');
    drawTeamBanner(ctx, 4.5, -31, 9, teamColor, timeSec);
    return 40;
  }
  const isSciFi = eraIndex >= 7;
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
  const isSciFi = eraIndex >= 7;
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
  // Composite landing pad: one centered, borderless slab (no cyan wireframe ring; the ground yard already frames it)
  // T46: pad + dome centred on the footprint centre (model origin), sized to fill the 3x3 yard.
  drawEllipse(ctx, 0, 0, 34, 17, '#3b4658');
  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.ellipse(0, 0, 22, 17, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Pulsing cyan landing lights
  const glow = clamp(0.45 + 0.55 * Math.sin(timeSec * 4.4) + 0.25 * nightAlpha, 0, 1);
  drawEllipse(ctx, 26, 0, 2.6, 1.3, `rgba(34,211,238,${glow.toFixed(3)})`);
  drawEllipse(ctx, -26, 0, 2.6, 1.3, `rgba(34,211,238,${glow.toFixed(3)})`);
  drawEllipse(ctx, 0, -9, 4, 1.9, teamColor);
  return 22;
}

function drawShipyardModel(ctx, eraIndex, nightAlpha, timeSec, teamColor) {
  // Waterfront slipway pier & drydock basin
  drawIsoDiamond(ctx, 2, 4, 21, 10.5, '#0284c7', '#0369a1', 0.9);
  drawIsoPrism(ctx, -8, 2, 10, 7, 4, '#b45309', '#92400e', '#78350f');
  // Hull under construction on stocks
  ctx.fillStyle = eraIndex >= 5 ? '#64748b' : '#78350f';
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
  const craneCol = eraIndex >= 5 ? '#f59e0b' : '#a16207';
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
 *   hpPct?: number,
 *   footprint?: { w: number, h: number },
 *   slopeDrop?: number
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
    typeId === 'brick_apartment' ||
    typeId === 'market' ||
    typeId === 'siege_tank_factory' ||
    typeId === 'military_airfield' ||
    typeId === 'singularity_core_site' ||
    typeId === 'castle' ||
    typeId === 'siege_workshop' ||
    typeId === 'missile_silo' ||
    typeId.startsWith('wonder_');
  // Real tile footprint: opts.footprint, then the building instance, then the catalog def.
  const def = CIV_BUILDING_BY_ID[typeId];
  const pickDim = (...vals) => {
    for (const v of vals) if (Number.isFinite(v) && v > 0) return v;
    return 0;
  };
  const fpSize = pickDim(opts?.footprint?.size, building.size, def?.size);
  const fw = pickDim(opts?.footprint?.w, building.w, def?.footprint?.w, def?.w, fpSize) || (isGrand ? 3 : 2);
  const fh = pickDim(opts?.footprint?.h, building.h, def?.footprint?.h, def?.h, fpSize, fw) || fw;
  // opts.slopeDrop arrives in screen px (already * zoom). Both grounding paths below
  // apply `scale` themselves, so convert to model units once here to avoid double-scaling.
  const slopeDrop = Math.max(0, Number.isFinite(opts?.slopeDrop) ? opts.slopeDrop : 0) / scale;
  const baseRx = clamp(10 + (fw + fh) * 3.5, 17, 48);
  const baseRy = baseRx * 0.5;

  // A4a SPRITE drop-in: finished, undamaged buildings with a ready assets/sprite 'buildings/<typeId>' static entry.
  // Construction and damage overlays keep the existing art; painted/procedural remain the fallback.
  if (pct >= 1 && hpRatio >= 0.75) {
    ctx.save();
    ctx.translate(x, y);
    const spriteDrawn = drawSpriteBuilding(ctx, typeId, era, scale, fw, fh);
    ctx.restore();
    if (spriteDrawn) return;
  }

  // Painted-art drop-in hook: if a ready painted sprite exists, draw it in place
  // of the procedural model while keeping scaffolding, damage, and health overlays.
  const paintedEntry = skipLegacyPainted(typeId, era) ? null : getPaintedBuilding(typeId, era);
  if (paintedEntry) {
    // Ground the painted art (soft contact shadow + worn yard); the construction
    // foundation pad covers the <34% stage, so skip the yard there.
    if (pct >= 0.34) {
      drawPaintedGrounding(ctx, {
        x, y, scale, rx: baseRx, w: fw, h: fh, slopeDrop, eraIndex: era, nightAlpha: night,
        contactOnly: typeId === 'civic_center' || typeId === 'arcology' || typeId === 'brick_apartment' || typeId === 'market',
        seed: `${typeId}:${building.id ?? ''}:${building.tileX ?? building.x ?? ''},${building.tileY ?? building.y ?? ''}`,
      });
    }
    // Stone Age watch tower under construction shows the scaffold-tower
    // drawing instead of the finished tower (procedural scaffold overlay
    // and progress bar below still apply).
    if (pct >= 1) drawPaintedSilhouetteShadow(ctx, paintedEntry, { x, y, scale, alpha: night > 0.5 ? 0.12 : 0.22 });
    const scaffoldEntry = typeId === 'watch_tower' && pct < 1 ? getPaintedBuilding('scaffold_tower', era) : null;
    const roofHeight = scaffoldEntry
      ? drawPaintedBuilding(ctx, scaffoldEntry, { x, y, scale, constructionPct: 1 })
      : drawPaintedBuilding(ctx, paintedEntry, { x, y, scale, constructionPct: pct });
    if (pct < 1 || hpRatio < 0.75) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      if (pct < 1) drawConstructionStage(ctx, baseRx, baseRy, roofHeight, pct, timeSec);
      if (pct >= 0.34 && hpRatio < 0.75) drawDamageOverlay(ctx, roofHeight, hpRatio, timeSec);
      ctx.restore();
    }
    return;
  }

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft ground shadow & footprint pad
  const contactOnly = typeId === 'civic_center' || typeId === 'arcology' || typeId === 'brick_apartment' || typeId === 'market';
  if (!opts?.skipGroundShadow) drawGroundFootprint(ctx, baseRx, baseRy, era, fw, fh, slopeDrop, typeId + ':' + (building.id ?? ''), contactOnly);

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

  ctx.restore();
}

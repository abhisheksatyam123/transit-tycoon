/**
 * Civ+RTS World Renderer Layer (screen-space Canvas 2D pass).
 *
 * Draws national territory borders, depletable resource nodes, depth-sorted
 * buildings and animated units, waiting transit commuter badges, in-flight
 * projectiles, rising floating events, building rally flags, and the RTS
 * marquee selection rectangle.
 *
 * Runs inside `BaseOverlayRenderer` so both WebGPU (`Gpu2DRenderer`) and
 * Canvas 2D renderers display the full Civ+RTS world cleanly without modifying
 * core terrain shaders.
 */

import {
  drawCivResourceNode,
  drawCivProjectile,
} from '../civSprites.js';
import { drawCivBuildingModel } from '../civBuildingModels.js';
import {
  drawBattleVfxEvent,
  drawStrategicMissile,
  drawSonarSweep,
  drawTradeCaravanRoute,
} from '../models/civBattleVfx.js';
import { drawCivUnitLod, CIV_UNIT_LOD_THRESHOLD } from '../civSpriteCache.js';
import { civMotionFrame, civDisplayUnit } from '../civMotion.js';
import {
  appendCivWildlife,
  drawCivWildlife,
  drawCivWildlifeBirds,
} from '../civWildlife.js';
import {
  drawSelectedUnitGroundEllipse,
  drawUnitHpBar,
  drawBuildingFeedback,
  estimateBuildingRoofHeight,
  getFloatingResourceInfo,
  drawFloatingResourcePill,
} from '../civMarkers.js';
import { drawCivResourceArt } from '../civResourceArt.js';
import { setCampaignGround } from '../svg/infrastructure/groundSvg.js';
import { getTerritoryBorderSegments } from '../../simulation/civTerritory.js';
import { getDayHour } from '../../simulation/dayCycle.js';
import { isUnitStealthedTo } from '../../simulation/civNaval.js';
import { tileToScreen, screenToTileFloat, TILE_W } from '../iso.js';

const HIGH_DENSITY_UNIT_COUNT = 250;
const ULTRA_DENSITY_UNIT_COUNT = 500;

const PLAYER_FACTION_ID = 1;
const DEFAULT_FACTION_COLOR = '#3b82f6';

const FACTION_DEFAULT_COLORS = Object.freeze({
  1: '#3b82f6',
  2: '#ef4444',
  3: '#10b981',
  4: '#f59e0b',
  5: '#a855f7',
  6: '#06b6d4',
  player: '#3b82f6',
  blue: '#3b82f6',
  red: '#ef4444',
  green: '#10b981',
  amber: '#f59e0b',
});

function resolveFactionColor(factionId, factionColorById) {
  if (factionColorById && factionColorById.has(factionId)) {
    return factionColorById.get(factionId);
  }
  if (factionId != null && FACTION_DEFAULT_COLORS[factionId]) {
    return FACTION_DEFAULT_COLORS[factionId];
  }
  if (typeof factionId === 'string') {
    const key = factionId.toLowerCase();
    if (FACTION_DEFAULT_COLORS[key]) return FACTION_DEFAULT_COLORS[key];
  }
  return DEFAULT_FACTION_COLOR;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Derive smooth 0..1 night lighting alpha from 24-hour `dayHour`.
 */
function computeNightAlpha(dayHour) {
  const h = ((Number(dayHour) || 0) % 24 + 24) % 24;
  if (h >= 20.5 || h <= 4.5) return 1;
  if (h >= 7.5 && h <= 17.5) return 0;
  if (h > 17.5 && h < 20.5) return (h - 17.5) / 3.0;
  return (7.5 - h) / 3.0;
}

/**
 * Sample terrain elevation at float tile coordinates `(tx, ty)`.
 */
function sampleElevation(state, heights, tx, ty) {
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return 0;
  if (heights && typeof heights.surfaceH === 'function') {
    const h = heights.surfaceH(tx, ty);
    if (Number.isFinite(h)) return h;
  }
  const map = state?.map;
  if (!map || !map.tiles) return 0;
  const W = map.width || 0;
  const H = map.height || 0;
  if (W <= 0 || H <= 0) return 0;
  const ix = clamp(Math.round(tx), 0, W - 1);
  const iy = clamp(Math.round(ty), 0, H - 1);
  if (heights && typeof heights.centerH === 'function') {
    const h = heights.centerH(ix, iy);
    if (Number.isFinite(h)) return h;
  }
  const tile = map.tiles[iy * W + ix];
  return Number.isFinite(tile?.height) ? tile.height : 0;
}

/**
 * Project a tile coordinate `(tx, ty)` to viewport CSS-pixel screen coordinates.
 */
function projectTile(state, camera, heights, tx, ty) {
  const h = sampleElevation(state, heights, tx, ty);
  const wp = tileToScreen(tx, ty, h);
  return camera.worldToScreen(wp.x, wp.y);
}

/**
 * Resolve viewport dimensions from explicit `viewport` arg or `camera`.
 */
function resolveViewport(camera, viewport) {
  const w = Number.isFinite(viewport?.width)
    ? viewport.width
    : Number.isFinite(viewport?.w)
      ? viewport.w
      : Number.isFinite(camera?.viewW)
        ? camera.viewW
        : 1280;
  const h = Number.isFinite(viewport?.height)
    ? viewport.height
    : Number.isFinite(viewport?.h)
      ? viewport.h
      : Number.isFinite(camera?.viewH)
        ? camera.viewH
        : 720;
  return { w, h };
}

/**
 * Compute a generous world-tile bounding box covering the visible camera
 * viewport so off-screen entities can be culled before terrain elevation &
 * screen projection math. Returns null if camera world center is unavailable.
 */
function computeVisibleTileBounds(camera, viewW, viewH) {
  if (!Number.isFinite(camera?.x) || !Number.isFinite(camera?.y)) return null;
  const zoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const worldMargin = 220;
  const hw = (viewW * 0.5) / zoom + worldMargin;
  const hh = (viewH * 0.5) / zoom + worldMargin;
  const x0 = camera.x - hw;
  const x1 = camera.x + hw;
  const y0 = camera.y - hh;
  const y1 = camera.y + hh + 240;

  const c0 = screenToTileFloat(x0, y0);
  const c1 = screenToTileFloat(x1, y0);
  const c2 = screenToTileFloat(x0, y1);
  const c3 = screenToTileFloat(x1, y1);
  if (
    !Number.isFinite(c0?.x) || !Number.isFinite(c0?.y) ||
    !Number.isFinite(c1?.x) || !Number.isFinite(c1?.y) ||
    !Number.isFinite(c2?.x) || !Number.isFinite(c2?.y) ||
    !Number.isFinite(c3?.x) || !Number.isFinite(c3?.y)
  ) {
    return null;
  }

  return {
    minTx: Math.min(c0.x, c1.x, c2.x, c3.x) - 4,
    maxTx: Math.max(c0.x, c1.x, c2.x, c3.x) + 4,
    minTy: Math.min(c0.y, c1.y, c2.y, c3.y) - 4,
    maxTy: Math.max(c0.y, c1.y, c2.y, c3.y) + 4,
  };
}

function isTileOutsideBounds(bounds, tx, ty) {
  return (
    bounds !== null &&
    (tx < bounds.minTx || tx > bounds.maxTx || ty < bounds.minTy || ty > bounds.maxTy)
  );
}

/**
 * Return cached territory border segments, recomputing when territory or building count changes.
 */
function getCachedBorderSegments(state) {
  const dirty = Boolean(state.civTerritoryDirty);
  const bLen = Array.isArray(state.civBuildings) ? state.civBuildings.length : 0;
  const tRef = state.civTerritory || null;
  const cache = state._civBorderCache;

  if (
    cache &&
    !dirty &&
    cache.dirty === false &&
    cache.bLen === bLen &&
    cache.tRef === tRef &&
    Array.isArray(cache.segments)
  ) {
    return cache.segments;
  }

  const segments = getTerritoryBorderSegments(state);
  state._civBorderCache = {
    dirty,
    bLen,
    tRef,
    segments,
  };
  return segments;
}

/**
 * Draw a rounded pill rectangle path.
 */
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

/**
 * Draw Pass 1: crisp semi-transparent glowing faction territory border lines.
 */
function drawTerritoryBordersPass(ctx, state, camera, heights, viewW, viewH, tileBounds) {
  const segments = getCachedBorderSegments(state);
  if (!segments.length) return;

  const zoom = camera.zoom || 1;
  const margin = 72 * zoom;
  /** @type {Map<string|number, Array<[number, number, number, number]>>} */
  const byFaction = new Map();

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const tx = seg.x;
    const ty = seg.y;
    if (isTileOutsideBounds(tileBounds, tx, ty)) continue;
    let ax, ay, bx, by;

    // Tile corners sit ±0.5 around integer tile centers (matching iso.js pickTileQuad)
    switch (seg.edge) {
      case 'N':
        ax = tx - 0.5; ay = ty - 0.5;
        bx = tx + 0.5; by = ty - 0.5;
        break;
      case 'E':
        ax = tx + 0.5; ay = ty - 0.5;
        bx = tx + 0.5; by = ty + 0.5;
        break;
      case 'S':
        ax = tx + 0.5; ay = ty + 0.5;
        bx = tx - 0.5; by = ty + 0.5;
        break;
      case 'W':
      default:
        ax = tx - 0.5; ay = ty + 0.5;
        bx = tx - 0.5; by = ty - 0.5;
        break;
    }

    const p0 = projectTile(state, camera, heights, ax, ay);
    const p1 = projectTile(state, camera, heights, bx, by);
    if (
      (p0.x < -margin && p1.x < -margin) ||
      (p0.x > viewW + margin && p1.x > viewW + margin) ||
      (p0.y < -margin && p1.y < -margin) ||
      (p0.y > viewH + margin && p1.y > viewH + margin)
    ) {
      continue;
    }

    let list = byFaction.get(seg.factionId);
    if (!list) {
      list = [];
      byFaction.set(seg.factionId, list);
    }
    list.push([p0.x, p0.y, p1.x, p1.y]);
  }

  return byFaction;
}

/**
 * Draw subtle green supply-tether pulses around active transit stations in Civ+RTS mode.
 */
function drawStationSupplyPulsesPass(ctx, state, camera, heights, viewW, viewH, tick, tileBounds) {
  if (!state?.settings?.civRtsMode) return;
  const stations = state.stations;
  if (!Array.isArray(stations) || stations.length === 0) return;

  const zoom = camera.zoom || 1;
  const margin = 120 * zoom;

  ctx.save();
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    if (!st || st.deleted || st.active === false) continue;

    const stX = st.signTile
      ? st.signTile.x
      : Number.isFinite(st.x)
        ? st.x
        : st.tiles?.[0]?.x;
    const stY = st.signTile
      ? st.signTile.y
      : Number.isFinite(st.y)
        ? st.y
        : st.tiles?.[0]?.y;
    if (!Number.isFinite(stX) || !Number.isFinite(stY)) continue;
    if (isTileOutsideBounds(tileBounds, stX, stY)) continue;

    const sp = projectTile(state, camera, heights, stX, stY);
    if (sp.x < -margin || sp.x > viewW + margin || sp.y < -margin || sp.y > viewH + margin) {
      continue;
    }

    // Gentle expanding isometric green supply pulse ring
    const phase = ((tick * 0.015 + i * 0.27) % 1 + 1) % 1;
    const rx = (22 + phase * 42) * zoom;
    const ry = rx * 0.5;
    const alpha = (1 - phase) * 0.34;

    ctx.beginPath();
    ctx.ellipse(sp.x, sp.y + 2 * zoom, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(52, 211, 153, ${alpha.toFixed(3)})`;
    ctx.lineWidth = clamp(1.6 * zoom, 1.0, 2.4);
    ctx.stroke();

    // Inner steady tether hub glow
    ctx.beginPath();
    ctx.ellipse(sp.x, sp.y + 2 * zoom, 16 * zoom, 8 * zoom, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw animated gold dashed trade caravan routes connecting active `trade_cart` hubs.
 */
function drawTradeCaravanRoutesPass(ctx, state, camera, heights, viewW, viewH, tileBounds, timeSec) {
  const units = state.civUnits;
  const buildings = state.civBuildings;
  if (!Array.isArray(units) || !Array.isArray(buildings) || units.length === 0 || buildings.length === 0) {
    return;
  }

  /** @type {Map<string|number, object>} */
  const buildingById = new Map();
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b && b.id != null && (!Number.isFinite(b.hp) || b.hp > 0)) {
      buildingById.set(b.id, b);
    }
  }

  const drawnPairs = new Set();
  const zoom = camera.zoom || 1;
  const margin = 120 * zoom;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.typeId !== 'trade_cart' || u.action === 'dead') continue;
    const tr = u.tradeRoute;
    if (!tr || tr.fromId == null || tr.toId == null || tr.fromId === tr.toId) continue;

    const aId = tr.fromId < tr.toId ? tr.fromId : tr.toId;
    const bId = tr.fromId < tr.toId ? tr.toId : tr.fromId;
    const pairKey = `${aId}:${bId}`;
    if (drawnPairs.has(pairKey)) continue;
    drawnPairs.add(pairKey);

    const b0 = buildingById.get(tr.fromId);
    const b1 = buildingById.get(tr.toId);
    if (!b0 || !b1 || !Number.isFinite(b0.x) || !Number.isFinite(b0.y) || !Number.isFinite(b1.x) || !Number.isFinite(b1.y)) {
      continue;
    }

    const x0 = b0.x + ((Number.isFinite(b0.w) && b0.w > 0 ? b0.w : 1) - 1) * 0.5;
    const y0 = b0.y + ((Number.isFinite(b0.h) && b0.h > 0 ? b0.h : 1) - 1) * 0.5;
    const x1 = b1.x + ((Number.isFinite(b1.w) && b1.w > 0 ? b1.w : 1) - 1) * 0.5;
    const y1 = b1.y + ((Number.isFinite(b1.h) && b1.h > 0 ? b1.h : 1) - 1) * 0.5;

    if (
      tileBounds !== null &&
      ((x0 < tileBounds.minTx && x1 < tileBounds.minTx) ||
        (x0 > tileBounds.maxTx && x1 > tileBounds.maxTx) ||
        (y0 < tileBounds.minTy && y1 < tileBounds.minTy) ||
        (y0 > tileBounds.maxTy && y1 > tileBounds.maxTy))
    ) {
      continue;
    }

    const p0 = projectTile(state, camera, heights, x0, y0);
    const p1 = projectTile(state, camera, heights, x1, y1);
    if (
      (p0.x < -margin && p1.x < -margin) ||
      (p0.x > viewW + margin && p1.x > viewW + margin) ||
      (p0.y < -margin && p1.y < -margin) ||
      (p0.y > viewH + margin && p1.y > viewH + margin)
    ) {
      continue;
    }

    drawTradeCaravanRoute(ctx, p0.x, p0.y, p1.x, p1.y, timeSec);
  }
}

/**
 * Draw Pass 4: waiting commuter badge above transit stations with waiting citizens.
 */
function drawWaitingCommutersPass(ctx, state, camera, heights, viewW, viewH, tileBounds) {
  const stations = state.stations;
  if (!Array.isArray(stations) || stations.length === 0) return;

  const zoom = camera.zoom || 1;
  const margin = 80;

  ctx.save();
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const waiting = st?.waitingCitizenIds;
    if (!Array.isArray(waiting) || waiting.length === 0) continue;

    const stX = st.signTile
      ? st.signTile.x
      : Number.isFinite(st.x)
        ? st.x
        : st.tiles?.[0]?.x;
    const stY = st.signTile
      ? st.signTile.y
      : Number.isFinite(st.y)
        ? st.y
        : st.tiles?.[0]?.y;
    if (!Number.isFinite(stX) || !Number.isFinite(stY)) continue;
    if (isTileOutsideBounds(tileBounds, stX, stY)) continue;

    const sp = projectTile(state, camera, heights, stX, stY);
    if (sp.x < -margin || sp.x > viewW + margin || sp.y < -margin || sp.y > viewH + margin) {
      continue;
    }

    const count = waiting.length;
    const label = `🚌 ${count}`;
    const textW = typeof ctx.measureText === 'function' ? ctx.measureText(label).width : label.length * 7;
    const dotCount = Math.min(5, count);
    const dotsW = dotCount * 5 + 2;
    const pillW = Math.max(38, Math.ceil(textW) + dotsW + 14);
    const pillH = 19;
    const bx = sp.x - pillW * 0.5;
    const by = sp.y - 26 * clamp(zoom, 0.7, 1.8) - pillH;

    // Pill background
    traceRoundedRect(ctx, bx, by, pillW, pillH, 9.5);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Label text
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, bx + 7 + textW * 0.5, by + pillH * 0.5 + 0.5);

    // Commuter indicator dots
    const dotStartX = bx + 10 + textW;
    const dotY = by + pillH * 0.5;
    for (let d = 0; d < dotCount; d++) {
      ctx.beginPath();
      ctx.arc(dotStartX + d * 5, dotY, 1.7, 0, Math.PI * 2);
      ctx.fillStyle = d < 3 ? '#facc15' : '#fb923c';
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Pick a high-contrast color for a Civ+RTS floating event.
 */
function floatingEventColor(evt) {
  if (typeof evt.color === 'string' && evt.color.length > 0) return evt.color;
  const kind = evt.kind || evt.type || '';
  if (kind === 'capture' || kind === 'era' || kind === 'victory') return '#facc15';
  if (kind === 'build' || kind === 'train') return '#38bdf8';
  if (kind === 'gather' || kind === 'deposit' || kind === 'resource') return '#4ade80';
  if (kind === 'combat' || kind === 'damage' || kind === 'destroy') return '#f87171';
  return '#f8fafc';
}

/**
 * Draw a small animated rally flag at screen point `(rx, ry)` with a dashed line
 * from the selected building `(bsx, bsy)`.
 */
function drawRallyFlag(ctx, bsx, bsy, rsx, rsy, factionColor, zoom, tick) {
  const s = clamp(zoom, 0.65, 1.8);
  const col = factionColor || '#34d399';

  ctx.save();
  // Dashed rally path line
  ctx.strokeStyle = col;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 1.4;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(bsx, bsy);
  ctx.lineTo(rsx, rsy);
  ctx.stroke();
  ctx.setLineDash([]);

  // Ground target ring
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.ellipse(rsx, rsy, 7 * s, 3.6 * s, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
  ctx.fill();
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Flagpole
  const poleH = 18 * s;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(rsx, rsy);
  ctx.lineTo(rsx, rsy - poleH);
  ctx.stroke();

  // Waving pennant
  const wave = Math.sin(tick * 0.2) * 1.8 * s;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(rsx, rsy - poleH);
  ctx.quadraticCurveTo(rsx + 6 * s, rsy - poleH + 1.5 * s + wave, rsx + 12 * s, rsy - poleH + 3.5 * s - wave * 0.5);
  ctx.lineTo(rsx, rsy - poleH + 7.5 * s);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  ctx.restore();
}

/**
 * Draw the complete Civ+RTS world layer in screen space (CSS pixels).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} state - Game simulation state
 * @param {object} camera - Camera instance (`worldToScreen`, `zoom`, `viewW`, `viewH`)
 * @param {{ width?: number, height?: number, w?: number, h?: number, heights?: object }|null} [viewport]
 * @param {object|null} [overlayState=null] - Renderer overlay state (`rtsMarquee`, `selectedBuildingId`, etc.)
 */

/**
 * Draw a unified Air or Naval craft (`cargo_plane`, `fighter_jet`, `cargo_ship`, `war_galley`).
 */
function drawUnifiedCraft(ctx, craft, sx, sy, groundSx, groundSy, zoom, factionColor, tick) {
  const type = String(craft.craftType || craft.type || 'cargo_plane').toLowerCase();
  const isAir = craft.domain === 'air' || type === 'cargo_plane' || type === 'fighter_jet';
  const scale = clamp(zoom, 0.55, 2.0);
  const angle = Number.isFinite(craft.angle) ? craft.angle : 0;
  // Convert tile-space angle to isometric screen-space heading
  const isoAngle = Math.atan2(
    Math.sin(angle) * 0.5 + Math.cos(angle) * 0.5,
    Math.cos(angle) - Math.sin(angle),
  );

  ctx.save();
  if (isAir) {
    // Ground contact shadow projected at terrain elevation
    ctx.save();
    ctx.translate(groundSx, groundSy);
    ctx.rotate(isoAngle);
    ctx.scale(scale * 0.85, scale * 0.55);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 14, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-1, 0, 4, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Airborne plane silhouette
    ctx.translate(sx, sy);
    ctx.rotate(isoAngle);
    ctx.scale(scale, scale);

    // Subtle contrail behind tail
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.42)';
    ctx.lineWidth = type === 'fighter_jet' ? 1.6 : 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-13, type === 'cargo_plane' ? -4 : 0);
    ctx.lineTo(-28 - (tick % 6) * 0.5, type === 'cargo_plane' ? -4.5 : 0);
    if (type === 'cargo_plane') {
      ctx.moveTo(-13, 4);
      ctx.lineTo(-28 - (tick % 6) * 0.5, 4.5);
    }
    ctx.stroke();

    if (type === 'fighter_jet') {
      // Swept delta wings
      ctx.fillStyle = factionColor;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-7, -11);
      ctx.lineTo(-10, -8);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-10, 8);
      ctx.lineTo(-7, 11);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Sleek fuselage
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-11, -2.6);
      ctx.lineTo(-12, 0);
      ctx.lineTo(-11, 2.6);
      ctx.closePath();
      ctx.fill();

      // Canopy + afterburner glow
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.ellipse(4, 0, 3.6, 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(-12.5, 0, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Cargo plane high-aspect wings
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(4, -2);
      ctx.lineTo(-3, -15);
      ctx.lineTo(-7, -14);
      ctx.lineTo(-2, -2);
      ctx.lineTo(-2, 2);
      ctx.lineTo(-7, 14);
      ctx.lineTo(-3, 15);
      ctx.lineTo(4, 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Tailplane
      ctx.fillStyle = factionColor;
      ctx.beginPath();
      ctx.moveTo(-9, 0);
      ctx.lineTo(-14, -6);
      ctx.lineTo(-15, -4);
      ctx.lineTo(-13, 0);
      ctx.lineTo(-15, 4);
      ctx.lineTo(-14, 6);
      ctx.closePath();
      ctx.fill();

      // Fuselage
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.ellipse(0, 0, 13, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Team livery stripe & cockpit
      ctx.fillStyle = factionColor;
      ctx.fillRect(-9, -1.1, 16, 2.2);
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(9.5, 0, 1.7, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.fill();
    }
  } else {
    // Naval craft (cargo_ship / war_galley)
    ctx.translate(sx, sy);
    ctx.rotate(isoAngle);
    ctx.scale(scale, scale);

    // Animated V-wake on water
    const wakePulse = (tick % 16) / 16;
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.52)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-11, -2);
    ctx.lineTo(-22 - wakePulse * 3, -7);
    ctx.moveTo(-11, 2);
    ctx.lineTo(-22 - wakePulse * 3, 7);
    ctx.stroke();

    if (type === 'war_galley') {
      // Wooden galley hull
      ctx.fillStyle = '#78350f';
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.quadraticCurveTo(6, -5, -12, -3.5);
      ctx.lineTo(-14, 0);
      ctx.lineTo(-12, 3.5);
      ctx.quadraticCurveTo(6, 5, 14, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Oars
      ctx.strokeStyle = '#d6d3d1';
      ctx.lineWidth = 0.85;
      const oarSwing = Math.sin(tick * 0.25) * 1.6;
      for (let oi = -6; oi <= 6; oi += 4) {
        ctx.beginPath();
        ctx.moveTo(oi, -3.5);
        ctx.lineTo(oi - 1.5 + oarSwing, -8.5);
        ctx.moveTo(oi, 3.5);
        ctx.lineTo(oi - 1.5 + oarSwing, 8.5);
        ctx.stroke();
      }

      // Billowing square sail in faction color
      ctx.fillStyle = factionColor;
      ctx.beginPath();
      ctx.ellipse(2, 0, 3.8, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    } else {
      // Cargo ship steel hull
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(10, -5);
      ctx.lineTo(-13, -4.6);
      ctx.lineTo(-14, 0);
      ctx.lineTo(-13, 4.6);
      ctx.lineTo(10, 5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Cargo containers & faction-colored deck accents
      ctx.fillStyle = factionColor;
      ctx.fillRect(-5, -3.2, 6, 2.8);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(2, -3.2, 5.5, 2.8);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(-5, 0.4, 6, 2.8);
      ctx.fillStyle = factionColor;
      ctx.fillRect(2, 0.4, 5.5, 2.8);

      // White bridge superstructure at stern
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-11.5, -3.4, 4.5, 6.8);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-8.2, -2.5, 1.2, 5);
    }
  }
  ctx.restore();
}

/** Offscreen layer for the depth-sorted pass, so occluder erasing only touches Civ buildings/units. */
let occLayer = null;
function getOccLayer(w, h) {
  if (!occLayer) {
    const canvas = document.createElement('canvas');
    occLayer = { canvas, ctx: canvas.getContext('2d') };
  }
  if (occLayer.canvas.width !== w || occLayer.canvas.height !== h) {
    occLayer.canvas.width = w;
    occLayer.canvas.height = h;
  }
  return occLayer;
}

export function drawCivRtsWorld(ctx, state, camera, viewport = null, overlayState = null) {
  if (!ctx || !state?.settings?.civRtsMode || !camera) return;

  const dayHour = getDayHour(state);
  const tick = Number.isFinite(state.tick) ? state.tick : 0;
  const frameNow = performance.now();
  civMotionFrame(state, frameNow);
  const zoom = camera.zoom || 1;
  const { w: viewW, h: viewH } = resolveViewport(camera, viewport);
  const heights = viewport?.heights || overlayState?.heights || null;
  const tileBounds = computeVisibleTileBounds(camera, viewW, viewH);

  // Faction color and era lookup maps
  /** @type {Map<string|number, string>} */
  const factionColorById = new Map();
  /** @type {Map<string|number, number>} */
  const factionEraById = new Map();
  const factions = Array.isArray(state.civFactions) ? state.civFactions : [];
  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (!f) continue;
    factionColorById.set(f.id, f.color || f.colour || resolveFactionColor(f.id, null));
    if (Number.isFinite(f.eraIndex)) {
      factionEraById.set(f.id, f.eraIndex);
    }
  }

  // -------------------------------------------------------------------------
  // Pass 1 — Territory Borders
  // -------------------------------------------------------------------------
  const borderByFaction = drawTerritoryBordersPass(ctx, state, camera, heights, viewW, viewH, tileBounds);
  if (borderByFaction && borderByFaction.size > 0) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [factionId, segs] of borderByFaction.entries()) {
      const col = resolveFactionColor(factionId, factionColorById);

      // Soft translucent outer glow
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.26;
      ctx.lineWidth = clamp(5.5 * zoom, 3.5, 9);
      ctx.beginPath();
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        ctx.moveTo(s[0], s[1]);
        ctx.lineTo(s[2], s[3]);
      }
      ctx.stroke();

      // Crisp inner border edge
      ctx.globalAlpha = 0.78;
      ctx.lineWidth = clamp(2.0 * zoom, 1.4, 3.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Subtle green supply-tether pulses around active transit stations
  drawStationSupplyPulsesPass(ctx, state, camera, heights, viewW, viewH, tick, tileBounds);
  drawTradeCaravanRoutesPass(ctx, state, camera, heights, viewW, viewH, tileBounds, tick / 60);

  // -------------------------------------------------------------------------
  // Pass 2 — Resource Nodes
  // -------------------------------------------------------------------------
  // Campaign (history10k) only: switch the ground to the bright Stone-Age palette
  // (a no-op once switched; cached ground chunks repaint on the switch) and draw
  // resource nodes as cartoon art through civResourceArt.js, depth-sorted with
  // the buildings/units in Pass 3. Other games keep the immediate marker pass.
  const campaign = state.history10k?.enabled === true;
  setCampaignGround(campaign);
  const campaignResources = [];
  const resources = Array.isArray(state.civResources) ? state.civResources : [];
  const resMargin = 64 * zoom;
  for (let i = 0; i < resources.length; i++) {
    const res = resources[i];
    if (!res || !(res.amount > 0)) continue;
    // Carcasses are drawn as dead deer by appendCivWildlife (campaign wildlife).
    if (campaign && res.kind === 'carcass') continue;
    if (!Number.isFinite(res.x) || !Number.isFinite(res.y)) continue;
    if (isTileOutsideBounds(tileBounds, res.x, res.y)) continue;

    const sp = projectTile(state, camera, heights, res.x, res.y);
    if (
      sp.x < -resMargin ||
      sp.x > viewW + resMargin ||
      sp.y < -resMargin ||
      sp.y > viewH + resMargin
    ) {
      continue;
    }
    if (campaign) {
      campaignResources.push({ res, sx: sp.x, sy: sp.y });
    } else {
      drawCivResourceNode(ctx, sp.x, sp.y, zoom, res, tick);
    }
  }

  // -------------------------------------------------------------------------
  // Pass 3 — Depth-Sorted Buildings & Units
  // -------------------------------------------------------------------------
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  const units = Array.isArray(state.civUnits) ? state.civUnits : [];

  // Track active occupants per building so occupied huts glow warmly at night
  /** @type {Map<string|number, number>} */
  const insideCountByBuilding = new Map();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u && u.insideBuildingId != null) {
      insideCountByBuilding.set(
        u.insideBuildingId,
        (insideCountByBuilding.get(u.insideBuildingId) || 0) + 1,
      );
    }
  }

  const selectedBuildingSet = new Set();
  if (overlayState?.selectedBuildingId != null) {
    selectedBuildingSet.add(overlayState.selectedBuildingId);
  }
  if (Array.isArray(overlayState?.selectedBuildingIds)) {
    for (let i = 0; i < overlayState.selectedBuildingIds.length; i++) {
      selectedBuildingSet.add(overlayState.selectedBuildingIds[i]);
    }
  }

  const drawList = [];
  // Campaign resource nodes join the same depth sort as buildings/units (depth = x + y),
  // so a villager south of a berry bush correctly walks in front of it.
  for (let i = 0; i < campaignResources.length; i++) {
    const cr = campaignResources[i];
    drawList.push({
      kind: 'resource',
      depth: cr.res.x + cr.res.y,
      sx: cr.sx,
      sy: cr.sy,
      entity: cr.res,
    });
  }
  const selectedBuildingsForRally = [];
  const bMargin = 110 * zoom;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (Number.isFinite(b.hp) && b.hp <= 0)) continue;
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;

    const bw = Number.isFinite(b.w) && b.w > 0 ? b.w : 1;
    const bh = Number.isFinite(b.h) && b.h > 0 ? b.h : 1;
    const cx = b.x + (bw - 1) * 0.5;
    const cy = b.y + (bh - 1) * 0.5;
    const isSelected = Boolean(b.selected) || selectedBuildingSet.has(b.id);

    if (!isSelected && isTileOutsideBounds(tileBounds, cx, cy)) {
      continue;
    }

    const sp = projectTile(state, camera, heights, cx, cy);

    if (isSelected && Number.isFinite(b.rallyX) && Number.isFinite(b.rallyY)) {
      selectedBuildingsForRally.push({ b, sx: sp.x, sy: sp.y });
    }

    if (
      sp.x < -bMargin ||
      sp.x > viewW + bMargin ||
      sp.y < -bMargin ||
      sp.y > viewH + bMargin
    ) {
      continue;
    }

    const insideCount = insideCountByBuilding.get(b.id) || 0;
    const residentCount = Array.isArray(b.residentIds) ? b.residentIds.length : 0;
    const occupants =
      b.occupants != null
        ? b.occupants
        : insideCount > 0
          ? insideCount
          : b.maxResidents > 0
            ? residentCount
            : 1;
    const progress =
      b.progress != null
        ? b.progress
        : Number.isFinite(b.buildProgress) && Number.isFinite(b.buildWork) && b.buildWork > 0
          ? b.buildProgress / b.buildWork
          : b.completed === false
            ? 0.4
            : 1;
    const era = Number.isFinite(b.era)
      ? b.era
      : (factionEraById.get(b.factionId) ?? state.civRts?.eraIndex ?? 0);
    const constructionPct = b.completed === false ? clamp(progress, 0, 0.99) : 1;
    const hpPct =
      Number.isFinite(b.hp) && Number.isFinite(b.maxHp) && b.maxHp > 0
        ? clamp(b.hp / b.maxHp, 0, 1)
        : 1;

    const drawObj =
      b.progress !== undefined && b.era !== undefined && b.occupants !== undefined
        ? b
        : { ...b, progress, era, occupants };

    drawList.push({
      kind: 'building',
      depth: cx + cy,
      sx: sp.x,
      sy: sp.y,
      entity: drawObj,
      factionId: b.factionId,
      isSelected,
      eraIndex: era,
      constructionPct,
      hpPct,
    });
  }

  const uMargin = 64 * zoom;
  let visibleUnitCount = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'riding' || u.insideBuildingId != null) continue;
    if (u.factionId !== PLAYER_FACTION_ID && isUnitStealthedTo(u, PLAYER_FACTION_ID, state)) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;
    if (isTileOutsideBounds(tileBounds, u.x, u.y)) continue;
    const du = civDisplayUnit(u, frameNow);
    const sp = projectTile(state, camera, heights, du.x, du.y);
    if (
      sp.x < -uMargin ||
      sp.x > viewW + uMargin ||
      sp.y < -uMargin ||
      sp.y > viewH + uMargin
    ) {
      continue;
    }

    visibleUnitCount++;
    drawList.push({
      kind: 'unit',
      depth: du.x + du.y,
      depthX: du.x,
      depthY: du.y,
      sx: sp.x,
      sy: sp.y,
      entity: du.unit,
      factionId: u.factionId,
      isSelected: Boolean(u.selected),
    });
  }

  const unifiedCrafts = Array.isArray(state?.civRts?.unifiedCrafts) ? state.civRts.unifiedCrafts : [];
  const airborneCrafts = [];
  const craftMargin = 72;
  for (let i = 0; i < unifiedCrafts.length; i++) {
    const c = unifiedCrafts[i];
    if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
    if (isTileOutsideBounds(tileBounds, c.x, c.y)) continue;
    const baseH = sampleElevation(state, heights, c.x, c.y);
    const cz = Number.isFinite(c.z) ? c.z : 0;
    const isAir = c.domain === 'air' || c.craftType === 'cargo_plane' || c.craftType === 'fighter_jet' || cz > 0.5;
    const wpAir = tileToScreen(c.x, c.y, baseH + cz);
    const spAir = camera.worldToScreen(wpAir.x, wpAir.y);
    if (spAir.x < -craftMargin || spAir.x > viewW + craftMargin || spAir.y < -craftMargin || spAir.y > viewH + craftMargin) {
      continue;
    }
    const wpGround = tileToScreen(c.x, c.y, baseH);
    const spGround = camera.worldToScreen(wpGround.x, wpGround.y);
    if (isAir) {
      airborneCrafts.push({ c, sx: spAir.x, sy: spAir.y, groundSx: spGround.x, groundSy: spGround.y });
    } else {
      drawList.push({
        kind: 'naval_craft',
        depth: c.x + c.y,
        sx: spAir.x,
        sy: spAir.y,
        groundSx: spGround.x,
        groundSy: spGround.y,
        entity: c,
        factionId: c.factionId,
      });
    }
  }

  // Ambient wildlife (deer herds, boars, birds) in the campaign world:
  // ground animals join the depth-sorted drawList so trees/units sort with them.
  const wildlifeTimeSec = frameNow / 1000;
  const wildlifeBirds =
    state.history10k?.enabled === true && zoom >= CIV_UNIT_LOD_THRESHOLD
      ? appendCivWildlife(state, drawList, {
          camera,
          heights,
          tileBounds,
          viewW,
          viewH,
          zoom,
          timeSec: wildlifeTimeSec,
          units,
          buildings,
          project: (tx, ty) => projectTile(state, camera, heights, tx, ty),
        })
      : [];

  // Trees, houses and industries on tiles in front of a unit are drawn again over it (depth-sorted with the units),
  // so villagers walk behind the forest instead of standing on top of the canopy. The world itself is a GPU layer
  // under this overlay, so without this every unit covered everything.
  const occluderAt = typeof viewport?.occluderAt === 'function' ? viewport.occluderAt : null;
  if (occluderAt && zoom >= CIV_UNIT_LOD_THRESHOLD) {
    const seenOcc = new Set();
    const FRONT = [[1, 0], [0, 1], [1, 1], [2, 0], [0, 2]];
    const n0 = drawList.length;
    for (let i = 0; i < n0; i++) {
      const it = drawList[i];
      if (it.kind !== 'unit' && it.kind !== 'wildlife') continue;
      const rx = Math.round(it.depthX), ry = Math.round(it.depthY);
      for (let k = 0; k < FRONT.length; k++) {
        const tx = rx + FRONT[k][0], ty = ry + FRONT[k][1];
        const key = ty * 65536 + tx;
        if (seenOcc.has(key)) continue;
        seenOcc.add(key);
        const occ = occluderAt(tx, ty);
        if (!occ || !occ.canvas || !(occ.canvas.width > 0) || !occ.rec) continue;
        const p0 = camera.worldToScreen(occ.rec.wx, occ.rec.wy);
        drawList.push({ kind: 'occluder', depth: tx + ty, sx: p0.x, sy: p0.y, w: occ.rec.ww * zoom, h: occ.rec.wh * zoom, canvas: occ.canvas });
      }
    }
  }
  drawList.sort((a, b) => a.depth - b.depth);
  const nightAlpha = computeNightAlpha(dayHour);
  const timeSec = tick / 60;

  // Automatic density LOD: raise strategic LOD zoom threshold when >250 units
  // are visible on screen so massive 500v500+ battles remain smooth.
  const denseLodThreshold = visibleUnitCount > ULTRA_DENSITY_UNIT_COUNT
    ? Math.max(CIV_UNIT_LOD_THRESHOLD, 1.35)
    : visibleUnitCount > HIGH_DENSITY_UNIT_COUNT
      ? Math.max(CIV_UNIT_LOD_THRESHOLD, 0.95)
      : CIV_UNIT_LOD_THRESHOLD;

  const mainCtx = ctx;
  const useOccLayer = drawList.some((it) => it.kind === 'occluder') && mainCtx.canvas && typeof document !== 'undefined';
  if (useOccLayer) {
    const off = getOccLayer(mainCtx.canvas.width, mainCtx.canvas.height);
    off.ctx.setTransform(1, 0, 0, 1, 0, 0);
    off.ctx.clearRect(0, 0, off.canvas.width, off.canvas.height);
    off.ctx.setTransform(mainCtx.getTransform());
    ctx = off.ctx;
  }
  for (let i = 0; i < drawList.length; i++) {
    const item = drawList[i];
    const factionColor = resolveFactionColor(item.factionId, factionColorById);
    if (item.kind === 'occluder') {
      // erase what is already drawn behind this tile's trees/house: the GPU world under the overlay shows through
      // (with its own lighting); units in front are drawn after and stay visible
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(item.canvas, item.sx, item.sy, item.w, item.h);
      ctx.restore();
      continue;
    }
    if (item.kind === 'wildlife') {
      drawCivWildlife(ctx, item.sx, item.sy, zoom, item.animal, nightAlpha);
      continue;
    }
    if (item.kind === 'resource') {
      drawCivResourceArt(ctx, item.sx, item.sy, zoom, item.entity, tick, nightAlpha);
    } else if (item.kind === 'building') {
      if (item.isSelected) {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(item.sx, item.sy + 3 * zoom, 26 * zoom, 13 * zoom, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
        ctx.fill();
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }
      if (item.entity?.typeId === 'air_defense_turret' && item.entity.completed !== false) {
        drawSonarSweep(ctx, item.sx, item.sy + 2 * zoom, 46 * zoom, timeSec);
      }
      drawCivBuildingModel(ctx, item.entity, {
        x: item.sx,
        y: item.sy,
        scale: zoom,
        eraIndex: item.eraIndex,
        nightAlpha,
        timeSec,
        teamColor: factionColor,
        constructionPct: item.constructionPct,
        hpPct: item.hpPct,
        isTraining: Boolean(item.entity?.trainingQueue?.length || item.entity?.trainQueue?.length || item.entity?.training),
      });
    } else if (item.kind === 'naval_craft') {
      drawUnifiedCraft(ctx, item.entity, item.sx, item.sy, item.groundSx, item.groundSy, zoom, factionColor, tick);
    } else {
      if (
        zoom >= CIV_UNIT_LOD_THRESHOLD &&
        (item.isSelected || Boolean(item.entity?.selected))
      ) {
        drawSelectedUnitGroundEllipse(ctx, item.sx, item.sy, zoom, timeSec);
      }
      if (item.entity.typeId === 'destroyer' || item.entity.typeId === 'aircraft_carrier') {
        const sonarR = (item.entity.typeId === 'aircraft_carrier' ? 54 : 42) * zoom;
        drawSonarSweep(ctx, item.sx, item.sy + 2 * zoom, sonarR, timeSec);
      }
      const unitThreshold = item.entity.selected || item.entity.typeId === 'general'
        ? CIV_UNIT_LOD_THRESHOLD
        : denseLodThreshold;
      const unitEraIndex = factionEraById.get(item.factionId);
      drawCivUnitLod(ctx, item.sx, item.sy, zoom, item.entity, factionColor, tick, unitThreshold, unitEraIndex);
    }
  }

  if (wildlifeBirds.length > 0) {
    drawCivWildlifeBirds(ctx, wildlifeBirds, zoom, nightAlpha);
  }

  if (useOccLayer) {
    ctx = mainCtx;
    mainCtx.save();
    mainCtx.setTransform(1, 0, 0, 1, 0, 0);
    mainCtx.drawImage(occLayer.canvas, 0, 0);
    mainCtx.restore();
  }

  // -------------------------------------------------------------------------
  // Pass 3.5 — In-World Feedback Markers (above units & buildings)
  // -------------------------------------------------------------------------
  const markersEnabled = zoom >= CIV_UNIT_LOD_THRESHOLD;
  for (let i = 0; i < drawList.length; i++) {
    const item = drawList[i];
    if (item.kind === 'building') {
      if (!markersEnabled) continue;
      const b = item.entity;
      if (!b) continue;
      const hpFinite = Number.isFinite(b.hp) && Number.isFinite(b.maxHp) && b.maxHp > 0;
      const damaged = hpFinite && b.hp < b.maxHp;
      const showHp = hpFinite && (damaged || item.isSelected);
      const showConstruction = b.completed === false;
      if (!showHp && !showConstruction) continue;

      const roofHeight = estimateBuildingRoofHeight(
        b.typeId || b.id,
        item.eraIndex,
        item.constructionPct ?? 1,
      );
      const hpRatio = hpFinite ? clamp(b.hp / b.maxHp, 0, 1) : 1;
      let constructionPct = clamp(item.constructionPct ?? 0, 0, 1);
      if (
        Number.isFinite(b.buildProgress) &&
        Number.isFinite(b.buildWork) &&
        b.buildWork > 0
      ) {
        constructionPct = clamp(b.buildProgress / b.buildWork, 0, 1);
      }

      drawBuildingFeedback(ctx, item.sx, item.sy, zoom, {
        roofHeight,
        showHp,
        hpRatio,
        showConstruction,
        constructionPct,
      });
    } else if (item.kind === 'unit') {
      const u = item.entity;
      if (!u || u.action === 'dead') continue;
      if (!Number.isFinite(u.hp) || !Number.isFinite(u.maxHp) || !(u.maxHp > 0)) continue;
      const damaged = u.hp < u.maxHp;
      if (!markersEnabled) {
        // Below unit LOD, only keep HP bars for damaged units.
        if (damaged) drawUnitHpBar(ctx, item.sx, item.sy, zoom, u);
        continue;
      }
      const selected = Boolean(item.isSelected || u.selected);
      if (damaged || selected) drawUnitHpBar(ctx, item.sx, item.sy, zoom, u);
    }
  }

  // -------------------------------------------------------------------------
  // Pass 4 — Waiting Transit Passengers Indicator
  // -------------------------------------------------------------------------
  drawWaitingCommutersPass(ctx, state, camera, heights, viewW, viewH, tileBounds);

  // -------------------------------------------------------------------------
  // Pass 5 — Projectiles & Floating Events
  // -------------------------------------------------------------------------
  const projectiles = Array.isArray(state.civProjectiles) ? state.civProjectiles : [];
  const pMargin = 120 * zoom;
  for (let i = 0; i < projectiles.length; i++) {
    const proj = projectiles[i];
    if (
      !proj ||
      !Number.isFinite(proj.fromX) ||
      !Number.isFinite(proj.fromY) ||
      !Number.isFinite(proj.toX) ||
      !Number.isFinite(proj.toY)
    ) {
      continue;
    }
    if (
      tileBounds !== null &&
      ((proj.fromX < tileBounds.minTx && proj.toX < tileBounds.minTx) ||
        (proj.fromX > tileBounds.maxTx && proj.toX > tileBounds.maxTx) ||
        (proj.fromY < tileBounds.minTy && proj.toY < tileBounds.minTy) ||
        (proj.fromY > tileBounds.maxTy && proj.toY > tileBounds.maxTy))
    ) {
      continue;
    }
    const p0 = projectTile(state, camera, heights, proj.fromX, proj.fromY);
    const p1 = projectTile(state, camera, heights, proj.toX, proj.toY);
    if (
      (p0.x < -pMargin && p1.x < -pMargin) ||
      (p0.x > viewW + pMargin && p1.x > viewW + pMargin) ||
      (p0.y < -pMargin && p1.y < -pMargin) ||
      (p0.y > viewH + pMargin && p1.y > viewH + pMargin)
    ) {
      continue;
    }
    drawCivProjectile(ctx, p0.x, p0.y, p1.x, p1.y, proj.progress ?? 0, proj, zoom);
  }

  // -------------------------------------------------------------------------
  // Pass 5.5 — Airborne Unified Crafts (planes rendered above ground/naval, below missiles & floating text)
  // -------------------------------------------------------------------------
  for (let i = 0; i < airborneCrafts.length; i++) {
    const item = airborneCrafts[i];
    const fCol = resolveFactionColor(item.c.factionId, factionColorById);
    drawUnifiedCraft(ctx, item.c, item.sx, item.sy, item.groundSx, item.groundSy, zoom, fCol, tick);
  }

  const missiles = Array.isArray(state.civRts?.missiles) ? state.civRts.missiles : [];
  if (missiles.length > 0) {
    for (let i = 0; i < missiles.length; i++) {
      const m = missiles[i];
      if (!m || m.intercepted) continue;
      drawStrategicMissile(ctx, m, camera, TILE_W, state);
    }
  }

  const vfxEvents = Array.isArray(state.civRts?.vfxEvents) ? state.civRts.vfxEvents : [];
  if (vfxEvents.length > 0) {
    const vMargin = 140 * zoom;
    for (let i = 0; i < vfxEvents.length; i++) {
      const evt = vfxEvents[i];
      if (!evt || !Number.isFinite(evt.x) || !Number.isFinite(evt.y)) continue;
      if (Number.isFinite(evt.ttl) && evt.ttl <= 0) continue;
      if (isTileOutsideBounds(tileBounds, evt.x, evt.y)) continue;

      const sp = projectTile(state, camera, heights, evt.x, evt.y);
      if (
        sp.x < -vMargin ||
        sp.x > viewW + vMargin ||
        sp.y < -vMargin ||
        sp.y > viewH + vMargin
      ) {
        continue;
      }

      drawBattleVfxEvent(ctx, evt, {
        x: sp.x,
        y: sp.y,
        scale: zoom,
        nightAlpha,
        timeSec,
      });
    }
  }

  const events = Array.isArray(state.civFloatingEvents) ? state.civFloatingEvents : [];
  if (events.length > 0) {
    ctx.save();
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 1;
    const eMargin = 100;

    for (let i = 0; i < events.length; i++) {
      const evt = events[i];
      if (!evt || !evt.text || !Number.isFinite(evt.x) || !Number.isFinite(evt.y)) continue;

      let life;
      let elapsed;
      if (Number.isFinite(evt.ttl)) {
        const maxTtl =
          Number.isFinite(evt.maxTtl) && evt.maxTtl > 0
            ? evt.maxTtl
            : evt.type === 'capture'
              ? 90
              : 60;
        life = clamp(evt.ttl / maxTtl, 0, 1);
        elapsed = 1 - life;
      } else {
        const age = Math.max(0, tick - (Number.isFinite(evt.tick) ? evt.tick : tick));
        elapsed = clamp(age / 60, 0, 1);
        life = 1 - elapsed;
      }
      if (life <= 0.02) continue;
      if (isTileOutsideBounds(tileBounds, evt.x, evt.y)) continue;

      const sp = projectTile(state, camera, heights, evt.x, evt.y);
      if (sp.x < -eMargin || sp.x > viewW + eMargin || sp.y < -eMargin || sp.y > viewH + eMargin) {
        continue;
      }

      const riseT = 1 - (1 - elapsed) * (1 - elapsed);
      const riseY = sp.y - 16 * clamp(zoom, 0.75, 1.6) - riseT * 30;
      const fadeIn = clamp(elapsed / 0.12, 0, 1);
      const fadeOut = clamp(life / 0.5, 0, 1);
      const fade = Math.min(fadeIn, fadeOut);
      const info = getFloatingResourceInfo(evt);
      if (info && zoom >= CIV_UNIT_LOD_THRESHOLD) {
        ctx.save();
        ctx.globalAlpha = fade * fade * (3 - 2 * fade);
        drawFloatingResourcePill(ctx, sp.x, riseY, info.label, info.resource, zoom);
        ctx.restore();
        continue;
      }
      ctx.globalAlpha = fade * fade * (3 - 2 * fade);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';
      ctx.strokeText(evt.text, sp.x, riseY);
      ctx.fillStyle = floatingEventColor(evt);
      ctx.fillText(evt.text, sp.x, riseY);
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Pass 6 — Rally Flags & RTS Marquee Selection Box
  // -------------------------------------------------------------------------
  for (let i = 0; i < selectedBuildingsForRally.length; i++) {
    const { b, sx, sy } = selectedBuildingsForRally[i];
    const rp = projectTile(state, camera, heights, b.rallyX, b.rallyY);
    const factionColor = factionColorById.get(b.factionId) || '#34d399';
    drawRallyFlag(ctx, sx, sy, rp.x, rp.y, factionColor, zoom, tick);
  }

  const marquee = overlayState?.rtsMarquee;
  if (
    marquee &&
    Number.isFinite(marquee.x0) &&
    Number.isFinite(marquee.y0) &&
    Number.isFinite(marquee.x1) &&
    Number.isFinite(marquee.y1)
  ) {
    const rx = Math.min(marquee.x0, marquee.x1);
    const ry = Math.min(marquee.y0, marquee.y1);
    const rw = Math.abs(marquee.x1 - marquee.x0);
    const rh = Math.abs(marquee.y1 - marquee.y0);
    if (rw >= 2 || rh >= 2) {
      ctx.save();
      ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
      ctx.fillRect(rx, ry, rw, rh);

      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);

      // Subtle emerald corner accents
      const corner = Math.min(8, rw * 0.25, rh * 0.25);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(rx, ry + corner); ctx.lineTo(rx, ry); ctx.lineTo(rx + corner, ry);
      // Top-right
      ctx.moveTo(rx + rw - corner, ry); ctx.lineTo(rx + rw, ry); ctx.lineTo(rx + rw, ry + corner);
      // Bottom-right
      ctx.moveTo(rx + rw, ry + rh - corner); ctx.lineTo(rx + rw, ry + rh); ctx.lineTo(rx + rw - corner, ry + rh);
      // Bottom-left
      ctx.moveTo(rx + corner, ry + rh); ctx.lineTo(rx, ry + rh); ctx.lineTo(rx, ry + rh - corner);
      ctx.stroke();
      ctx.restore();
    }
  }
}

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
import { drawCivBuildingModel, skipLegacyPainted } from '../civBuildingModels.js';
import { getPaintedBuilding } from '../paintedSprites.js';
import { getStaticSprite, statics as spriteStaticStats } from '../staticSprites.js';
import { spriteVariantKey, spriteFrameKey, spriteUnitSheetFrame } from '../spriteAtlases.js';
import {
  unitSpriteKindForTypeId, unitPoseFor, getUnitSprite, unitSpriteLayout, normalizeUnitSpriteEra,
  resolveUnitDir8,
  SPRITE_CELL_W, SPRITE_CELL_H, UNIT_SPRITE_SCALE, spriteUnitTypeMapped, getUnitDrawSprite, realUnitEra, noteSpriteTypeDraw, framesForUnitPose,
} from '../civUnitSprites.js';
import {
  drawBattleVfxEvent,
  drawStrategicMissile,
  drawSonarSweep,
  drawTradeCaravanRoute,
} from '../civBattleVfx.js';
import { drawCivUnitLod, CIV_UNIT_LOD_THRESHOLD } from '../civSpriteCache.js';
import { attackCueKindFor, attackCueFor, roleSilhouetteFor } from '../roleSilhouette.js';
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
  drawSelectedBuildingFootprint,
  estimateBuildingRoofHeight,
  getFloatingResourceInfo,
  drawFloatingResourcePill,
  getFloatingResourcePillMetrics,
} from '../civMarkers.js';
import {
  getBuildingFootprintCorners,
  formatBuildingHpLabel,
  isOwnSelectableBuilding,
} from '../civSelectionCues.js';
import { drawCivResourceArt } from '../civResourceArt.js';
import { setCampaignGround, getSeason } from '../canvasArt/infrastructure/groundArt.js';
import { sortIsoRenderItems } from '../isoDepthSort.js';
import {
  drawInteractiveTreeGrove, groveLook, treeInstances, groveSprites, treeWindShear, treeWindTime, TREE_SWAY_MIN_ZOOM,
  shoreOffset,
} from '../civTreeArt.js';
import { drawVillageFootpaths } from '../civVillageGround.js';
import { forEachVisibleTreeGrove } from '../../simulation/civTrees.js';
import { drawGroundFloraPass } from '../civGroundFlora.js';
import { getTerritoryBorderSegments } from '../../simulation/civTerritory.js';
import { getDayHour } from '../../simulation/dayCycle.js';
import { isUnitStealthedTo } from '../../simulation/civNaval.js';
import { tileToScreen, screenToTileFloat, TILE_W, HALF_W, HALF_H, HEIGHT_STEP } from '../iso.js';
import { GENERAL_AURA_RADIUS, SHAMAN_HEALING_PULSE } from '../../config/civUnits.js';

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
/** 8-bit water-neighbour mask: 1 = ty-1, 2 = tx+1, 4 = ty+1, 8 = tx-1; diagonals 16 = (+1,-1), 32 = (+1,+1), 64 = (-1,+1), 128 = (-1,-1) (null-safe). */
function waterMaskAt(state, tx, ty) {
  const m = state?.map;
  if (!m || !m.tiles) return 0;
  const w = m.width;
  const wet = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= m.height) return false;
    const t = m.tiles[y * w + x];
    return !!t && t.terrain === 'water';
  };
  return (
    (wet(tx, ty - 1) ? 1 : 0) | (wet(tx + 1, ty) ? 2 : 0) | (wet(tx, ty + 1) ? 4 : 0) | (wet(tx - 1, ty) ? 8 : 0) |
    (wet(tx + 1, ty - 1) ? 16 : 0) | (wet(tx + 1, ty + 1) ? 32 : 0) | (wet(tx - 1, ty + 1) ? 64 : 0) | (wet(tx - 1, ty - 1) ? 128 : 0)
  );
}

function projectTile(state, camera, heights, tx, ty, level = null) {
  // `level` = {x, y}: project at that point's ground height (flat pad); default = own terrain height.
  const h = level ? sampleElevation(state, heights, level.x, level.y) : sampleElevation(state, heights, tx, ty);
  const wp = tileToScreen(tx, ty, h);
  return camera.worldToScreen(wp.x, wp.y);
}

// Support-aura ground ellipses (shaman heal / chieftain-general command aura).
// Radii are simulation truth (tile units, Euclidean in tile space): shaman
// SHAMAN_HEALING_PULSE.healRadius, chieftain GENERAL_AURA_RADIUS. tileToScreen
// is the linear map (x-y)*HALF_W, (x+y)*HALF_H, so a tile circle of radius r
// projects to screen rx = sqrt(2)*r*HALF_W*zoom, ry = sqrt(2)*r*HALF_H*zoom
// (boundary point (r/sqrt2,-r/sqrt2) -> x = sqrt(2)*r*HALF_W, y = 0).
// WebGPU: the main 2D ctx is a DOM overlay ABOVE the GPU world canvas, so
// Canvas2D ellipses land OVER sprites. Instead submit two baked outline
// sprites through the existing WorldInstancer (uploaded once via getSlot;
// per-frame cost is one instance each). Pushed before the depth-sorted loop
// => drawn after terrain, before units, and {shadow:false} keeps them out of
// the sheared-shadow layer. WebGPU-only: no Canvas2D aura pass.
const AURA_SPRITE_W = 512, AURA_SPRITE_H = 256, AURA_SPRITE_RX = 232, AURA_SPRITE_RY = 116;
// Baked ellipse radii are 232/256 = 116/128 of the sprite half-extent, so the
// GPU quad must be expanded by 256/232 for the displayed centerline to land
// exactly on the sim radius in BOTH axes (stroke half-width stays inside the
// 24px/12px transparent padding: 232+1.5 < 256, 116+1.5 < 128).
const AURA_QUAD_EXPAND = 256 / 232;
function auraSpriteSlot(gi, key, rgba) {
  return gi.getSlot(key, () => {
    const cv = gpuMakeCanvas(AURA_SPRITE_W, AURA_SPRITE_H);
    const c = cv && cv.getContext('2d');
    if (!c) return null;
    c.strokeStyle = rgba;
    c.lineWidth = 3; // sprite shader discards alpha<0.36 edge texels: ~2px visible at z1, ~1px at z0.5, ~5px at z2.5
    c.beginPath();
    c.ellipse(AURA_SPRITE_W / 2, AURA_SPRITE_H / 2, AURA_SPRITE_RX, AURA_SPRITE_RY, 0, 0, Math.PI * 2);
    c.stroke();
    return { source: cv, w: AURA_SPRITE_W, h: AURA_SPRITE_H };
  });
}
function gpuAddSupportAuras(gi, state, camera, heights, zoom, tileBounds, viewW, viewH) {
  if (!gi || !camera || !Array.isArray(state?.civUnits)) return false;
  // Selection-only: mirror the selected-unit marker / civGpuBatcher canonical
  // source (state.civSelectedUnitIds, kept in sync with u.selected by
  // rtsSelectTool.syncOverlayAndUnits). Avoid scanning all units when nothing
  // is selected; group selection shows auras only for its shaman/chieftain
  // members, and dead/stealthed/hidden units are filtered below.
  const rawSelectedIds = Array.isArray(state.civSelectedUnitIds) ? state.civSelectedUnitIds : [];
  if (rawSelectedIds.length === 0) return false;
  const selectedIds = new Set(rawSelectedIds);
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const sxFactor = Math.SQRT2 * HALF_W * z;
  const syFactor = Math.SQRT2 * HALF_H * z;
  const slots = {
    shaman: auraSpriteSlot(gi, 'aura:shaman', 'rgba(45,212,191,0.55)'),
    chieftain: auraSpriteSlot(gi, 'aura:chieftain', 'rgba(250,204,21,0.55)'),
  };
  if (!slots.shaman || !slots.chieftain) return false;
  let pushed = 0;
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    let r = 0, slot = null;
    if (!u || (!u.selected && !selectedIds.has(u.id))) continue;
    if (u.typeId === 'shaman') { r = SHAMAN_HEALING_PULSE.healRadius; slot = slots.shaman; }
    else if (u.typeId === 'chieftain') { r = GENERAL_AURA_RADIUS; slot = slots.chieftain; }
    else continue;
    if (!u || u.action === 'dead' || u.action === 'riding' || u.insideBuildingId != null) continue;
    if (u.factionId !== PLAYER_FACTION_ID && isUnitStealthedTo(u, PLAYER_FACTION_ID, state)) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y) || !Number.isFinite(r)) continue;
    if (isTileOutsideBounds(tileBounds, u.x, u.y)) continue;
    const sp = projectTile(state, camera, heights, u.x, u.y);
    const rx = r * sxFactor;
    if (!Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
    if (sp.x + rx < 0 || sp.x - rx > viewW || sp.y + rx * (HALF_H / HALF_W) < 0 || sp.y - rx * (HALF_H / HALF_W) > viewH) continue;
    // pivot (0.5,0.5): anchor is the ellipse center, quad spans sp.y +/- ry.
    const ry = Math.max(1, r * syFactor);
    if (gi.push(slot, sp.x, sp.y, 2 * rx * AURA_QUAD_EXPAND, 2 * ry * AURA_QUAD_EXPAND, 0.5, 0.5, { shadow: false })) pushed++;
  }
  return true;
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

// ---------------------------------------------------------------------------
// Interactive tree groves + unified isometric depth sort helpers
// ---------------------------------------------------------------------------

/** Tight tile bounds {minX,maxX,minY,maxY} of the visible screen rect, padded for tall canopies and terrain lift. */
function computeTreeBounds(camera, viewW, viewH) {
  if (!Number.isFinite(camera?.x) || !Number.isFinite(camera?.y)) return null;
  const zoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const hw = (viewW * 0.5) / zoom + 48; // canopy half-width slack
  const hh = (viewH * 0.5) / zoom;
  const top = camera.y - hh - 24;
  const bot = camera.y + hh + 110; // tall canopies / raised terrain whose base is below the screen edge
  const l = camera.x - hw;
  const r = camera.x + hw;
  const c0 = screenToTileFloat(l, top);
  const c1 = screenToTileFloat(r, top);
  const c2 = screenToTileFloat(l, bot);
  const c3 = screenToTileFloat(r, bot);
  const xs = [c0.x, c1.x, c2.x, c3.x];
  const ys = [c0.y, c1.y, c2.y, c3.y];
  for (let i = 0; i < 4; i++) if (!Number.isFinite(xs[i]) || !Number.isFinite(ys[i])) return null;
  return {
    minX: Math.min(xs[0], xs[1], xs[2], xs[3]) - 1,
    maxX: Math.max(xs[0], xs[1], xs[2], xs[3]) + 1,
    minY: Math.min(ys[0], ys[1], ys[2], ys[3]) - 1,
    maxY: Math.max(ys[0], ys[1], ys[2], ys[3]) + 1,
  };
}

/** True when a hovered/selected tree tile ref ({x,y}|{tx,ty}|[x,y]) matches (tx, ty). Null-safe. */
function treeTileMatches(ref, tx, ty) {
  if (!ref) return false;
  if (Array.isArray(ref)) return ref[0] === tx && ref[1] === ty;
  const rx = ref.x !== undefined ? ref.x : ref.tx;
  const ry = ref.y !== undefined ? ref.y : ref.ty;
  return rx === tx && ry === ty;
}

/** Append every visible (non-materialized) interactive tree grove to `list` as depth-sortable items. */
function collectTreeGroves(list, state, camera, heights, viewW, viewH, zoom, overlayState) {
  const bounds = computeTreeBounds(camera, viewW, viewH);
  if (!bounds || !state?.map) return;
  const hov = overlayState?.hoveredTreeTile || null;
  const sel = overlayState?.selectedTreeTile || null;
  const season = getSeason();
  const mx = 90 * zoom;
  const mapW = state.map.width, mapTiles = state.map.tiles;
  forEachVisibleTreeGrove(state, bounds, (tx, ty, grove) => {
    // Never grow a standard-map tree through a town house / industry / station / depot tile.
    const gt = mapTiles && mapTiles[ty * mapW + tx];
    if (gt && (gt.building || gt.house || gt.industry || gt.station || gt.depot)) return;
    const sp = projectTile(state, camera, heights, tx, ty);
    if (sp.x < -mx || sp.x > viewW + mx || sp.y < -mx * 0.5 || sp.y > viewH + mx * 1.6) return;
    list.push({
      kind: 'tree',
      depth: tx + ty,
      x0: tx, y0: ty, x1: tx, y1: ty, tie: 0,
      sx: sp.x,
      sy: sp.y,
      grove,
      waterMask: waterMaskAt(state, tx, ty),
      hovered: treeTileMatches(hov, tx, ty),
      selected: treeTileMatches(sel, tx, ty),
      season,
    });
  }, { skipMaterialized: true });
}

/** Give every draw item exact iso extents (units/wildlife are points) + a kind tie-break, then sort back-to-front. */
function sortDrawList(list) {
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (it.x0 === undefined) {
      const dx = Number.isFinite(it.depthX) ? it.depthX : it.depth * 0.5;
      const dy = Number.isFinite(it.depthY) ? it.depthY : it.depth * 0.5;
      it.x0 = it.x1 = dx;
      it.y0 = it.y1 = dy;
    }
    if (it.tie === undefined) {
      it.tie = it.kind === 'occluder' ? 0.3 : it.kind === 'resource' ? 0.1 : it.kind === 'building' ? 0.2 : 0.5;
    }
  }
  return sortIsoRenderItems(list);
}

// ---------------------------------------------------------------------------
// W4a — GPU world instancing helpers. Each returns true when the item was handed to the WebGPU WorldInstancer
// (caller then SKIPS its Canvas2D draw); false => caller falls back to the unchanged Canvas2D path.
// ---------------------------------------------------------------------------
const GPU_TREE_RES = 2;
const GPU_TREE_ANCHOR_X = 75, GPU_TREE_ANCHOR_Y = 108, GPU_TREE_SIZE = 150;

function gpuMakeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  return null;
}

/** GPU slot resolution for one SPRITE tree frame: crisp when zoomed in, small (less minification shimmer) zoomed out. */
const GPU_SPRITE_TREE_DIM_NEAR = 192, GPU_SPRITE_TREE_DIM_FAR = 96;
/** Shared screen-rect scratch for the per-tree path's x-ray occluder (union of the grove's tree quads). */
const gpuTreeUnion = { x: 0, y: 0, w: 0, h: 0 };

/**
 * One SPRITE tree frame cropped out of its shared atlas into its own GPU atlas slot. Keys are model/frame/size-band only
 * (13 models x 3 yaw frames x 2 bands max): never time, grove or seed, so wind costs no texture uploads.
 */
function gpuSpriteTreeSlot(gi, s, far) {
  const dim = far ? GPU_SPRITE_TREE_DIM_FAR : GPU_SPRITE_TREE_DIM_NEAR;
  return gi.getSlot('gt:' + s.key + ':' + s.frame + ':' + dim, () => {
    const w = Math.max(1, Math.round(s.sw)), h = Math.max(1, Math.round(s.sh));
    const cv = gpuMakeCanvas(w, h);
    const c = cv && cv.getContext('2d');
    if (!c) return null;
    c.drawImage(s.image, s.sx, s.sy, s.sw, s.sh, 0, 0, w, h);
    return { source: cv, w, h, maxDim: dim };
  });
}

/**
 * Trees on the GPU. SPRITE-ready groves: the painted ground layer (shadow, stumps, litter) as one baked quad plus one quad
 * per standing tree, each with its own root-anchored wind shear (WorldInstancer opts.shear) and silhouette shadow.
 * Otherwise the painted grove bake (one quad, cached per look) sheared gently about its base. Selected/hovered groves
 * return false and are drawn by the Canvas path with the same instances, models and wind.
 */
export function gpuAddTree(gi, grove, item, zoom, windT = treeWindTime()) {
  if (!gi || !grove || item.hovered || item.selected || !(zoom > 0)) return false;
  const season = item.season || 'summer';
  const mask = item.waterMask | 0;
  const look = groveLook(grove, { season, waterMask: mask });
  const insts = look.stage > 0 ? treeInstances(look.species, look.variant, look.stage, look.shore, look.seed, look.tx, look.ty) : [];
  const spriteS = groveSprites(insts);
  if (spriteS) return gpuAddSpriteTrees(gi, grove, item, zoom, windT, look, insts, spriteS);
  const key = 'tree:' + look.species + ':' + look.variant + ':' + look.stage + ':' + look.season + ':' + look.mask;
  const slot = gi.getSlot(key, () => {
    const S = GPU_TREE_SIZE * GPU_TREE_RES;
    const cv = gpuMakeCanvas(S, S);
    const c = cv && cv.getContext('2d');
    if (!c) return null;
    drawInteractiveTreeGrove(c, GPU_TREE_ANCHOR_X * GPU_TREE_RES, GPU_TREE_ANCHOR_Y * GPU_TREE_RES, GPU_TREE_RES, grove, { season, waterMask: mask, alpha: 1, still: true });
    return { source: cv, w: S, h: S, maxDim: 192 };
  });
  if (!slot) return false;
  const sz = GPU_TREE_SIZE * zoom;
  return gi.push(slot, item.sx, item.sy, sz, sz, GPU_TREE_ANCHOR_X / GPU_TREE_SIZE, GPU_TREE_ANCHOR_Y / GPU_TREE_SIZE, null);
}

function gpuAddSpriteTrees(gi, grove, item, zoom, windT, look, insts, spriteS) {
  const season = look.season, mask = look.mask;
  const gkey = 'treeg:' + look.species + ':' + look.variant + ':' + look.stage + ':' + season + ':' + mask;
  const ground = gi.getSlot(gkey, () => {
    const S = GPU_TREE_SIZE * GPU_TREE_RES;
    const cv = gpuMakeCanvas(S, S);
    const c = cv && cv.getContext('2d');
    if (!c) return null;
    drawInteractiveTreeGrove(c, GPU_TREE_ANCHOR_X * GPU_TREE_RES, GPU_TREE_ANCHOR_Y * GPU_TREE_RES, GPU_TREE_RES, grove, { season, waterMask: mask, part: 'ground' });
    return { source: cv, w: S, h: S, maxDim: 192 };
  });
  if (!ground) return false;
  const far = zoom < TREE_SWAY_MIN_ZOOM;
  const slots = new Array(insts.length);
  for (let i = 0; i < insts.length; i++) {
    slots[i] = gpuSpriteTreeSlot(gi, spriteS[i], far);
    if (!slots[i]) return false; // nothing pushed yet: the Canvas path draws the whole grove instead
  }
  const sz = GPU_TREE_SIZE * zoom;
  if (!gi.push(ground, item.sx, item.sy, sz, sz, GPU_TREE_ANCHOR_X / GPU_TREE_SIZE, GPU_TREE_ANCHOR_Y / GPU_TREE_SIZE, { shadow: false })) return false;
  const o = look.shore ? shoreOffset(mask) : null;
  const ox = item.sx + (o ? o.x : 0) * zoom, oy = item.sy + (o ? o.y : 0) * zoom;
  const U = gpuTreeUnion;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, pushed = 0;
  for (let i = 0; i < insts.length; i++) {
    const t = insts[i], s = spriteS[i];
    if (!(t.h > 0) || !(s.pivotY > 0)) continue;
    const k = (t.h / s.pivotY) * zoom; // screen px per atlas px (drawSpriteTree scale)
    if (!gi.push(slots[i], ox + t.x * zoom, oy + t.y * zoom, s.sw * k, s.sh * k, s.pivotX / s.sw, s.pivotY / s.sh, null)) continue;
    pushed++;
    const r = gi.lastRect;
    if (r.x < x0) x0 = r.x;
    if (r.y < y0) y0 = r.y;
    if (r.x + r.w > x1) x1 = r.x + r.w;
    if (r.y + r.h > y1) y1 = r.y + r.h;
  }
  spriteStaticStats.trees += pushed; // same counter as Canvas drawSpriteTree: SPRITE trees actually submitted
  spriteStaticStats.treesGpu += pushed;
  if (x1 > x0 && gi.lastRect) {
    U.x = x0; U.y = y0; U.w = x1 - x0; U.h = y1 - y0;
    Object.assign(gi.lastRect, U); // x-ray occluder = the grove's standing trees, not just the last one pushed
  }
  return true;
}

function gpuAddBuilding(gi, item) {
  const b = item.entity;
  if (!gi || !b) return false;
  const typeId = b.typeId || b.id || 'mud_hut';
  const pct = Number.isFinite(item.constructionPct) ? item.constructionPct : 1;
  const hp = Number.isFinite(item.hpPct) ? item.hpPct : 1;
  if (pct < 1 || hp < 0.75) return false; // scaffolds/damage overlays stay on Canvas2D
  const era = clamp(Number.isFinite(item.eraIndex) ? item.eraIndex : 0, 0, 7);
  if (skipLegacyPainted(typeId, era)) return false;
  // A4a: a ready SPRITE static takes precedence; the procedural bake (gpuAddProceduralBuilding) draws it.
  if (getStaticSprite('buildings', typeId, 0, era)) return false;
  const entry = getPaintedBuilding(typeId, era);
  const img = entry && entry.img;
  const w = img ? Number(img.naturalWidth) || 0 : 0;
  const h = img ? Number(img.naturalHeight) || 0 : 0;
  if (!(w > 0 && h > 0) || img.complete === false || w > 2040 || h > 2040) return false;
  const slot = gi.getSlot('pb:' + typeId + ':' + era, () => ({ source: img, w, h }));
  if (!slot) return false;
  const k = (Number.isFinite(entry.scale) && entry.scale > 0 ? entry.scale : 1) * BUILDING_VISUAL_SCALE * item.zoom;
  const ax = Number.isFinite(Number(entry.anchorX)) ? Number(entry.anchorX) : 0.5;
  const ay = Number.isFinite(Number(entry.anchorY)) ? Number(entry.anchorY) : 0.85;
  return gi.push(slot, item.sx, item.sy, w * k, h * k, ax, ay);
}

/** W6a: completed procedural/era buildings baked ONCE per (type, era, team colour) at 2x and instanced on the GPU. */
const GPU_PROC_BAKE_SCALE = 2;
const BUILDING_VISUAL_SCALE = 1.2;
function gpuAddProceduralBuilding(gi, item, factionColor) {
  const b = item.entity;
  if (!gi || !b || item.hovered || item.isSelected || !(item.zoom > 0)) return false;
  const typeId = b.typeId || b.id || 'mud_hut';
  const pct = Number.isFinite(item.constructionPct) ? item.constructionPct : 1;
  const hp = Number.isFinite(item.hpPct) ? item.hpPct : 1;
  if (pct < 1 || hp < 0.75) return false;
  if (b.completed === false) return false;
  const era = clamp(Number.isFinite(item.eraIndex) ? item.eraIndex : 0, 0, 7);
  const fw = Number(item.bw) || 0, fh = Number(item.bh) || 0;
  const big = Math.max(fw, fh) >= 3;
  const S = big ? 384 : 256;
  const baseY = Math.round(S * (big ? 0.8 : 0.78));
  const baseX = S / 2;
  const spriteTag = getStaticSprite('buildings', typeId, 0, era) ? ':sprite' : '';
  const key = 'proc:' + typeId + ':' + era + ':' + factionColor + ':' + fw + 'x' + fh + spriteTag;
  const slot = gi.getSlot(key, () => {
    const cv = gpuMakeCanvas(S, S);
    const c = cv && cv.getContext('2d');
    if (!c) return null;
    drawCivBuildingModel(c, b, { x: baseX, y: baseY, scale: GPU_PROC_BAKE_SCALE, eraIndex: era, nightAlpha: 0, timeSec: 0, teamColor: factionColor, constructionPct: 1, hpPct: 1, footprint: { w: fw, h: fh }, slopeDrop: 0, isTraining: false, skipGroundShadow: true });
    return { source: cv, w: S, h: S };
  });
  if (!slot) return false;
  const sz = S / GPU_PROC_BAKE_SCALE * BUILDING_VISUAL_SCALE * item.zoom;
  return gi.push(slot, item.sx, item.sy, sz, sz, baseX / S, baseY / S);
}

const GPU_UNIT_SLOT_MAX = 128;
/** Layout of each cached unit sprite (trimmed canvas offset / full frame), keyed by its atlas slot. */
const slotLayouts = new WeakMap();

/** W14a: fraction of a unit's body box a later-sorted (nearer) tree/building box must cover to ghost the unit. */
const XRAY_MIN_COVER = 0.12;
/** Solid core of a tree/building sprite quad (transparent margins of the bake excluded): [x inset, top inset, bottom inset]. */
const XRAY_OCC_CORE = [0.2, 0.08, 0.02];

/** Record the solid core of the sprite just pushed by `gi` (tree/building) as an occluder for units sorted before it. */
export function recordXrayOccluder(gi, list, seq, spBefore) {
  if (!gi || gi.spCount <= spBefore) return;
  const r = gi.lastRect;
  if (!(r.w > 0)) return;
  const ix = r.w * XRAY_OCC_CORE[0];
  list.push({ seq, x0: r.x + ix, x1: r.x + r.w - ix, y0: r.y + r.h * XRAY_OCC_CORE[1], y1: r.y + r.h * (1 - XRAY_OCC_CORE[2]) });
}

/** Overlap area of a unit body box with one occluder box, as a fraction of the unit box. */
function xrayCover(u, o) {
  const w = Math.min(u.x1, o.x1) - Math.max(u.x0, o.x0);
  const h = Math.min(u.y1, o.y1) - Math.max(u.y0, o.y0);
  return w > 0 && h > 0 ? (w * h) / ((u.x1 - u.x0) * (u.y1 - u.y0)) : 0;
}

/**
 * Player-owned units whose GPU sprite sits behind nearer trees/buildings get an occlusion-only ghost (drawn after all
 * sprites). Units not covered are untouched. CPU-only; no GPU readback. Returns the number of ghosts pushed.
 */
export function pushUnitXrays(gi, units, occluders) {
  let n = 0;
  if (!gi || !units.length || !occluders.length) return 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    let cover = 0;
    for (let k = occluders.length - 1; k >= 0 && occluders[k].seq > u.seq; k--) {
      cover += xrayCover(u, occluders[k]);
      if (cover >= XRAY_MIN_COVER) break;
    }
    if (cover >= XRAY_MIN_COVER && gi.pushXray(u.slot, u.sx, u.sy, u.sw, u.sh, u.px, u.py, { flip: u.flip })) n++;
  }
  return n;
}
// Shared push options: worldInstancer.push reads opts synchronously (flip only) and never stores it.
const PUSH_FLIP_OPTS = Object.freeze({ flip: true });
function gpuAddUnit(gi, unit, sx, sy, zoom, factionColor, tick, eraIndex, xrayOut = null, now = performance.now()) {
  if (!gi || !unit || !(zoom > 0)) return false;
  try {
    const kind = unitSpriteKindForTypeId(unit.typeId);
    const action = typeof unit.action === 'string' ? unit.action : 'idle';
    if (action === 'dead') return false;
    const realEra = realUnitEra(unit, Number.isFinite(Number(eraIndex)) ? Number(eraIndex) : null);
    const sel = unitPoseFor(unit, tick, now, realEra, kind);
    if (!sel || sel.pose === 'death') return false;
    const poseFrames = framesForUnitPose(sel.pose);
    const sheet = kind && spriteUnitSheetFrame(unit, sel, realEra, poseFrames);
    if (sheet) {
      const frame = gi.getSheetFrame(sheet.key, sheet.source, sheet.frame);
      if (frame) {
        const k = UNIT_SPRITE_SCALE * zoom;
        return pushUnitFrame(gi, frame, sx, sy, sheet.width * k, sheet.height * k * SPRITE_CELL_H / sheet.cellH, sheet.px, sheet.py, sheet.flip, xrayOut);
      }
    }
    const era = normalizeUnitSpriteEra(realEra ?? 0);
    const key = 'u:' + (kind || unit.typeId) + ':' + sel.srcDir + ':' + sel.dir8 + ':' + sel.pose + ':' + sel.frame + ':' + (sel.sub || 0) + ':' + factionColor + ':' + (sel.carry || '') + ':' + era + ':e' + (realEra ?? '-') + ':' + spriteVariantKey(kind, unit.id, unit.typeId, realEra, sel.pose, sel.carry)
      // baked frame of a SPRITE body: bakes may hold more frames than the vector cycle, so the game frame alone is not unique
      + ':' + (spriteFrameKey({ kind, typeId: unit.typeId, variant: unit.id, eraIndex: realEra, pose: sel.pose, carry: sel.carry, frame: sel.frame, gameFrames: poseFrames, phase: sel.phase }) || '');
    const spr0 = getUnitDrawSprite(unit, sel, factionColor, realEra, zoom);
    if (!spr0 || !spr0.canvas) return false;
    if (spr0.direct) {
      // Offline PNG atlas sprite (T3b): upload the packed cell once and push its source-rect UV frame.
      const frame = gi.getSheetFrame('us:' + key, spr0.canvas, { x: spr0.sx, y: spr0.sy, w: spr0.sw, h: spr0.sh });
      if (!frame) return false;
      const w = spr0.worldW * zoom, h = spr0.worldH * zoom;
      const px = spr0.worldW > 0 ? spr0.pivotX / spr0.worldW : 0.5;
      const py = spr0.worldH > 0 ? spr0.pivotY / spr0.worldH : 1;
      const ok = pushUnitFrame(gi, frame, sx, sy, w, h, px, py, !!spr0.flip, xrayOut);
      if (ok && !kind) noteSpriteTypeDraw('gpu:' + unit.typeId + ':atlas');
      return ok;
    }
    let lay = null;
    const slot = gi.getSlot(key, () => {
      lay = unitSpriteLayout(spr0);
      lay.static = !!spr0.static;
      return { source: spr0.canvas, w: spr0.canvas.width, h: spr0.canvas.height, maxDim: GPU_UNIT_SLOT_MAX };
    });
    if (!slot) return false;
    // trimmed sprites: the quad covers only the canvas (figure bbox) at the same scale; pivot/feet stay on the cell pivot
    if (lay) slotLayouts.set(slot, lay); else lay = slotLayouts.get(slot);
    if (!lay) return false;
    const flip = !!sel.mirror && !lay.static; // 8-dir static sprites are never mirrored
    const sz = SPRITE_CELL_W * UNIT_SPRITE_SCALE * zoom;
    const sh = sz * (SPRITE_CELL_H / SPRITE_CELL_W);
    const qw = sz * lay.w / lay.full, qh = sh * lay.h / lay.fullH;
    const px = (lay.px - lay.ox) / lay.w, py = (lay.py - lay.oy) / lay.h;
    const ok = pushUnitFrame(gi, slot, sx, sy, qw, qh, px, py, flip, xrayOut);
    if (ok && !kind) noteSpriteTypeDraw('gpu:' + unit.typeId + ':' + (lay.static ? 'static' : 'anim'));
    return ok;
  } catch { return false; }
}
function pushUnitFrame(gi, slot, sx, sy, qw, qh, px, py, flip, xrayOut) {
  const ok = gi.push(slot, sx, sy, qw, qh, px, py, flip ? PUSH_FLIP_OPTS : null);
  if (ok && xrayOut) {
    // body box: central 40% width, upper 80% height of the quad
    const r = gi.lastRect;
    xrayOut.push({ slot, sx, sy, sw: qw, sh: qh, px, py, flip, seq: xrayOut.seq, x0: r.x + r.w * 0.3, x1: r.x + r.w * 0.7, y0: r.y + r.h * 0.1, y1: r.y + r.h * 0.9 });
  }
  return ok;
}

/** Basket-fill progress bar over a working/carrying villager + wood-chip flecks while chopping. */
export function drawGatherFeedback(ctx, u, sx, sy, zoom, timeSec) {
  if (!ctx || !u || !(zoom >= 0.6)) return false;
  const act = u.action;
  const working = act === 'chop' || act === 'forage' || act === 'mine';
  const amt = Number(u.carryAmt) || 0;
  if (!working && !(act === 'haul' && amt > 0)) return false;
  const cap = Number(u.carryCap) || 10;
  const frac = Math.max(0, Math.min(1, amt / cap));
  ctx.save();
  if (working || amt > 0) {
    const w = 22 * zoom, h = 3.5 * zoom, x = sx - w / 2, y = sy - 29.5 * zoom; // snug above villager head (-23z) and HP bar (top -25z); bar spans -29.5z..-26z
    ctx.fillStyle = 'rgba(20,14,6,0.55)';
    ctx.fillRect(x - zoom, y - zoom, w + 2 * zoom, h + 2 * zoom);
    ctx.fillStyle = frac >= 0.999 ? '#7bd36b' : '#f0b84a';
    ctx.fillRect(x, y, w * frac, h);
  }
  if (act === 'chop') {
    const t = Number.isFinite(timeSec) ? timeSec : 0;
    ctx.fillStyle = '#e9c98d';
    for (let i = 0; i < 4; i++) {
      const ph = (t * 2.2 + i * 0.27) % 1;
      const dir = i % 2 ? 1 : -1;
      ctx.globalAlpha = 1 - ph;
      ctx.fillRect(sx + dir * (6 + ph * 12) * zoom, sy - (12 + Math.sin(ph * Math.PI) * 4) * zoom, 1.8 * zoom, 1.2 * zoom);
    }
  }
  ctx.restore();
  return true;
}

/**
 * T4 art-directed attack cue for mapped Stone Age roles (archer/spearman only).
 * Brief, event-windowed (attack pose release/thrust), anchored at the weapon side of
 * the figure and aimed along facing. Drawn in the Canvas feedback pass after the unit
 * (both backends: GPU units are instanced first, this overlay paints above). No cost
 * outside the release window; gated like gather feedback (zoom>=0.6).
 */
export function drawRoleAttackCue(ctx, u, sx, sy, zoom, timeSec) {
  if (!ctx || !u || !(zoom >= 0.6)) return false;
  if (u.action !== 'attack') return false;
  const kind = attackCueKindFor(u.typeId);
  if (!kind) return false;
  const sec = Number.isFinite(Number(u.sheetTimeSec)) ? Number(u.sheetTimeSec)
    : Number.isFinite(Number(u.animTick)) ? Number(u.animTick) / 40
    : Number(timeSec);
  if (!Number.isFinite(sec)) return false;
  const phase = ((sec % 1) + 1) % 1; // attack cycle is 1.0s (WORK_CYCLE_SEC.attack)
  const hPx = 26.6 * zoom * roleSilhouetteFor(u.typeId, null).height;
  const cue = attackCueFor(kind, phase, resolveUnitDir8(u), hPx);
  if (!cue) return false;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = cue.alpha;
  ctx.lineCap = 'round';
  {
    // Pale cool spear-tip sweep along the thrust line.
    ctx.strokeStyle = cue.color; ctx.lineWidth = Math.max(1, 1.3 * zoom);
    ctx.beginPath();
    ctx.moveTo(sx + cue.from[0], sy + cue.from[1]);
    ctx.lineTo(sx + cue.to[0], sy + cue.to[1]);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, 0.8 * zoom);
    const tx = sx + cue.to[0], ty = sy + cue.to[1];
    ctx.beginPath();
    ctx.moveTo(tx - 2.4 * zoom, ty); ctx.lineTo(tx + 2.4 * zoom, ty);
    ctx.moveTo(tx, ty - 2.4 * zoom); ctx.lineTo(tx, ty + 2.4 * zoom);
    ctx.stroke();
  }
  ctx.restore();
  return true;
}

function drawTreeItem(ctx, item, zoom, windT = treeWindTime()) {
  drawInteractiveTreeGrove(ctx, item.sx, item.sy, zoom, item.grove, {
    hovered: item.hovered,
    selected: item.selected,
    season: item.season,
    waterMask: item.waterMask | 0,
    alpha: 1,
    time: windT,
  });
}

/**
 * Standard (non-Civ) maps: forest tiles render as the same interactive painterly groves, depth-sorted and
 * viewport-culled. Honors the OpenTTD "trees" transparency toggle (trees hidden).
 */
export function drawStandardMapTrees(ctx, state, camera, viewport = null, overlayState = null) {
  if (!ctx || !camera || !state?.map) return;
  if (viewport?.transparency?.trees) return;
  const zoom = camera.zoom || 1;
  const { w: viewW, h: viewH } = resolveViewport(camera, viewport);
  const heights = viewport?.heights || overlayState?.heights || null;
  const list = [];
  collectTreeGroves(list, state, camera, heights, viewW, viewH, zoom, overlayState);
  if (!list.length) return;
  const sorted = sortDrawList(list);
  const windT = treeWindTime();
  for (let i = 0; i < sorted.length; i++) drawTreeItem(ctx, sorted[i], zoom, windT);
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
  const gi = viewport && viewport.gpuInstancer && viewport.gpuInstancer.device ? viewport.gpuInstancer : null;
  if (gi) gi.beginFrame();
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
    if (res.isTreeGrove && viewport?.transparency?.trees) continue; // OTTD trees-invisible toggle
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
    campaignResources.push({ res, sx: sp.x, sy: sp.y });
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

  // Worn footpaths sit directly on the ground, under every depth-sorted item.
  // W6a: with the WebGPU instancer the plaza/footpath ground decals go to the GPU decal canvas (under shadows+sprites), not the top overlay.
  const decalCtx = gi && viewport?.groundDecalCtx ? viewport.groundDecalCtx : null;
  const decalView = gi && viewport?.groundDecalView;
  // A view without a fresh context means the GPU already has the current decal.
  if (!decalView || decalCtx) {
    drawVillageFootpaths(decalCtx || ctx, state, (tx, ty, level) => projectTile(state, camera, heights, tx, ty, level), zoom, tileBounds, decalView);
  }
  // Support auras on the live main ctx (NOT the camera-cached GPU ground decal,
  // which would burn in moving units): redrawn every frame, under all sprites
  // on both backends, at every zoom (no LOD gate).
  gpuAddSupportAuras(gi, state, camera, heights, zoom, tileBounds, viewW, viewH); // WebGPU-only; no Canvas2D aura pass

  let drawList = [];
  // ALL resource nodes (campaign + standard) join the same depth sort as buildings/units/trees,
  // so a villager south of a berry bush correctly walks in front of it.
  for (let i = 0; i < campaignResources.length; i++) {
    const cr = campaignResources[i];
    const isTreeRes = cr.res.isTreeGrove === true;
    drawList.push({
      kind: 'resource',
      depth: cr.res.x + cr.res.y,
      x0: cr.res.x, y0: cr.res.y, x1: cr.res.x, y1: cr.res.y,
      isTree: isTreeRes,
      waterMask: isTreeRes
        ? waterMaskAt(state, cr.res.treeTileX, cr.res.treeTileY)
        : (cr.res.type === 'fish' ? 0 : waterMaskAt(state, Math.round(cr.res.x), Math.round(cr.res.y))),
      hovered: isTreeRes && treeTileMatches(overlayState?.hoveredTreeTile, cr.res.treeTileX, cr.res.treeTileY),
      selected: isTreeRes && treeTileMatches(overlayState?.selectedTreeTile, cr.res.treeTileX, cr.res.treeTileY),
      season: isTreeRes ? getSeason() : undefined,
      sx: cr.sx,
      sy: cr.sy,
      entity: cr.res,
    });
  }
  if (!viewport?.transparency?.trees) {
    collectTreeGroves(drawList, state, camera, heights, viewW, viewH, zoom, overlayState);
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

    const hA = sampleElevation(state, heights, b.x, b.y);
    const hB = sampleElevation(state, heights, b.x + bw - 1, b.y);
    const hC = sampleElevation(state, heights, b.x, b.y + bh - 1);
    const hD = sampleElevation(state, heights, b.x + bw - 1, b.y + bh - 1);
    const slopeDrop = Math.max(0, (Math.max(hA, hB, hC, hD) - Math.min(hA, hB, hC, hD)) * HEIGHT_STEP * zoom);

    drawList.push({
      kind: 'building',
      depth: cx + cy,
      x0: b.x, y0: b.y, x1: b.x + bw - 1, y1: b.y + bh - 1,
      bw, bh, slopeDrop,
      sx: sp.x,
      sy: sp.y,
      entity: drawObj,
      factionId: b.factionId,
      isSelected,
      footprint: isSelected && isOwnSelectableBuilding(b, PLAYER_FACTION_ID)
        ? (getBuildingFootprintCorners(b) || []).map((c) => projectTile(state, camera, heights, c.x, c.y))
        : null,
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
    const du = civDisplayUnit(u, frameNow);
    if (isTileOutsideBounds(tileBounds, du.x, du.y)) continue;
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
  if (occluderAt && !gi && zoom >= CIV_UNIT_LOD_THRESHOLD) {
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
  drawList = sortDrawList(drawList);
  const nightAlpha = computeNightAlpha(dayHour);
  const timeSec = tick / 60;
  const windT = treeWindTime(); // one wind clock per frame for every tree (GPU and Canvas paths agree)

  // Automatic density LOD: raise strategic LOD zoom threshold when >250 units
  // are visible on screen so massive 500v500+ battles remain smooth.
  const denseLodThreshold = visibleUnitCount > ULTRA_DENSITY_UNIT_COUNT
    ? Math.max(CIV_UNIT_LOD_THRESHOLD, 1.35)
    : visibleUnitCount > HIGH_DENSITY_UNIT_COUNT
      ? Math.max(CIV_UNIT_LOD_THRESHOLD, 0.95)
      : CIV_UNIT_LOD_THRESHOLD;

  const markersEnabled = zoom >= CIV_UNIT_LOD_THRESHOLD;
  const mainCtx = ctx;
  const useOccLayer = drawList.some((it) => it.kind === 'occluder') && mainCtx.canvas && typeof document !== 'undefined';
  if (useOccLayer) {
    const off = getOccLayer(mainCtx.canvas.width, mainCtx.canvas.height);
    off.ctx.setTransform(1, 0, 0, 1, 0, 0);
    off.ctx.clearRect(0, 0, off.canvas.width, off.canvas.height);
    off.ctx.setTransform(mainCtx.getTransform());
    ctx = off.ctx;
  }
  // Ambient meadow grass tufts, forest-edge ferns/shrubs/moss, wildflowers, pebbles & shoreline reeds
  // Drawn beneath all depth-sorted entities so both WebGPU and Canvas2D share rich grounded terrain detail.
  if (campaign || state?.map?.tiles) {
    const floraBounds = computeTreeBounds(camera, viewW, viewH);
    if (floraBounds) {
      let floraOcc = null;
      const cbs = state.civBuildings;
      if (Array.isArray(cbs) && cbs.length && state.map) {
        floraOcc = new Set();
        const fw = state.map.width;
        for (let bi = 0; bi < cbs.length; bi++) {
          const b = cbs[bi];
          if (!b || (Number(b.hp) || 0) <= 0) continue;
          const bw = Math.max(1, Math.floor(Number(b.w) || 1));
          const bh = Math.max(1, Math.floor(Number(b.h) || 1));
          for (let dy = -0; dy < bh; dy++) for (let dx = -0; dx < bw; dx++) {
            floraOcc.add((b.y + dy) * fw + (b.x + dx));
          }
        }
      }
      drawGroundFloraPass(gi, ctx, state, floraBounds, (fx, fy) => projectTile(state, camera, heights, fx, fy), zoom, windT, floraOcc);
    }
  }
  const xrayUnits = [], xrayOccs = [];
  for (let i = 0; i < drawList.length; i++) {
    const item = drawList[i];
    xrayUnits.seq = i;
    const spBefore = gi ? gi.spCount : 0;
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
    if (item.kind === 'tree') {
      if (!(gi && gpuAddTree(gi, item.grove, item, zoom, windT))) drawTreeItem(ctx, item, zoom, windT);
      else recordXrayOccluder(gi, xrayOccs, i, spBefore);
    } else if (item.kind === 'resource') {
      if (item.isTree) {
        if (gi && gpuAddTree(gi, item.entity.grove || item.entity, item, zoom, windT)) recordXrayOccluder(gi, xrayOccs, i, spBefore);
        else drawInteractiveTreeGrove(ctx, item.sx, item.sy, zoom, item.entity.grove || item.entity, {
          hovered: item.hovered, selected: item.selected, season: item.season, alpha: 1,
          waterMask: item.waterMask | 0, time: windT,
        });
      } else if (campaign) {
        drawCivResourceArt(ctx, item.sx, item.sy, zoom, item.entity, tick, nightAlpha, { waterMask: item.waterMask | 0 });
      } else {
        drawCivResourceNode(ctx, item.sx, item.sy, zoom, item.entity, tick);
      }
    } else if (item.kind === 'building') {
      if (item.footprint) drawSelectedBuildingFootprint(ctx, item.footprint, zoom, 'fill', timeSec);
      // Ground-plane selection outline sits UNDER the model (and under anything sorted in front).
      if (item.footprint) drawSelectedBuildingFootprint(ctx, item.footprint, zoom, 'edge', timeSec);
      if (item.entity?.typeId === 'air_defense_turret' && item.entity.completed !== false) {
        drawSonarSweep(ctx, item.sx, item.sy + 2 * zoom, 46 * zoom, timeSec);
      }
      if (!(gi && (gpuAddBuilding(gi, { ...item, zoom }) || gpuAddProceduralBuilding(gi, { ...item, zoom }, factionColor)))) drawCivBuildingModel(ctx, item.entity, {
        x: item.sx,
        y: item.sy,
        scale: zoom * BUILDING_VISUAL_SCALE,
        eraIndex: item.eraIndex,
        nightAlpha,
        timeSec,
        teamColor: factionColor,
        constructionPct: item.constructionPct,
        hpPct: item.hpPct,
        footprint: { w: item.bw, h: item.bh },
        slopeDrop: item.slopeDrop,
        isTraining: Boolean(item.entity?.trainingQueue?.length || item.entity?.trainQueue?.length || item.entity?.training),
      });
      if (gi) recordXrayOccluder(gi, xrayOccs, i, spBefore);
      feedback: {
      const b = item.entity;
      if (!markersEnabled || !b) break feedback;
      const hpFinite = Number.isFinite(b.hp) && Number.isFinite(b.maxHp) && b.maxHp > 0;
      const damaged = hpFinite && b.hp < b.maxHp;
      const showHp = hpFinite && (damaged || item.isSelected);
      const showConstruction = b.completed === false;
      if (!showHp && !showConstruction) break feedback;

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
        hpLabel: item.footprint ? formatBuildingHpLabel(b) : null,
        minTopY: campaign ? 72 : 12,
      });
      }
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
      if (!(gi && gpuAddUnit(gi, item.entity, item.sx, item.sy, zoom, factionColor, tick, unitEraIndex, item.factionId === PLAYER_FACTION_ID ? xrayUnits : null, frameNow))) {
        drawCivUnitLod(ctx, item.sx, item.sy, zoom, item.entity, factionColor, tick, unitThreshold, unitEraIndex);
      }
      { const _eu = item.entity; const _act = _eu.action;
        if (zoom >= 0.6 && (_act === 'chop' || _act === 'forage' || _act === 'mine' || (_act === 'haul' && (Number(_eu.carryAmt) || 0) > 0))) drawGatherFeedback(ctx, _eu, item.sx, item.sy, zoom, timeSec);
        if (zoom >= 0.6 && _act === 'attack' && attackCueKindFor(_eu.typeId)) drawRoleAttackCue(ctx, _eu, item.sx, item.sy, zoom, timeSec);
      }
      // HP bar belongs to the unit's depth slot: anything sorted in front (trees, buildings) occludes both.
      {
        const hu = item.entity;
        if (hu && hu.action !== 'dead' && Number.isFinite(hu.hp) && Number.isFinite(hu.maxHp) && hu.maxHp > 0) {
          const hurt = hu.hp < hu.maxHp;
          if (hurt || (markersEnabled && (item.isSelected || hu.selected))) drawUnitHpBar(ctx, item.sx, item.sy, zoom, hu);
        }
      }
    }
  }

  if (gi && xrayUnits.length && xrayOccs.length) pushUnitXrays(gi, xrayUnits, xrayOccs);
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
  for (let i = 0; i < drawList.length; i++) {
    const item = drawList[i];
    if (item.kind === 'building') {
      // building feedback (HP bar / construction) is drawn in the depth-sorted pass right after the model
    } else if (item.kind === 'unit') {
      const u = item.entity;
      if (!u || u.action === 'dead') continue;
      // Tree/house occluders erase earlier pixels (destination-out); re-trace the selected ring outline
      // so a selected unit stays locatable behind foliage.
      if (useOccLayer && markersEnabled && (item.isSelected || u.selected)) {
        drawSelectedUnitGroundEllipse(ctx, item.sx, item.sy, zoom, timeSec, true);
      }
    }
  }

  if (gi) gi.endFrame();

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
    // Resource gain pills are grouped per tile: identical gains merge into one "×n" pill,
    // different gains at the same tile stack vertically instead of overlapping.
    const resourceGroups = new Map();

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
        const gKey = evt.x + "," + evt.y;
        let group = resourceGroups.get(gKey);
        if (!group) {
          group = { sp, ex: evt.x, ey: evt.y, buckets: new Map() };
          resourceGroups.set(gKey, group);
        }
        const bKey = info.label;
        let bucket = group.buckets.get(bKey);
        if (!bucket) {
          bucket = { info, count: 0, life, elapsed };
          group.buckets.set(bKey, bucket);
        }
        bucket.count += 1;
        // Use the freshest member's timing so a merged pill never fades out early.
        if (life > bucket.life) {
          bucket.life = life;
          bucket.elapsed = elapsed;
        }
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

    // Resource gain pills: one stacked column per tile, newest closest to the tile.
    if (resourceGroups.size > 0) {
      const shownPillAnchors = [];
      for (const group of resourceGroups.values()) {
        // Neighbouring tiles would stack pills into a wall: skip groups crowding an already shown one.
        if (shownPillAnchors.some((a) => Math.abs(a.x - group.sp.x) < 64 && Math.abs(a.y - group.sp.y) < 34)) continue;
        shownPillAnchors.push({ x: group.sp.x, y: group.sp.y });
        const { pillH } = getFloatingResourcePillMetrics(zoom);
        // Gains on a building tile float above its roof instead of covering it.
        let roofLift = 0;
        for (let bi = 0; bi < buildings.length; bi++) {
          const gb = buildings[bi];
          if (!gb || !Number.isFinite(gb.x) || !Number.isFinite(gb.y) || gb.completed === false) continue;
          const gw = Number.isFinite(gb.w) && gb.w > 0 ? gb.w : 1;
          const gh = Number.isFinite(gb.h) && gb.h > 0 ? gb.h : 1;
          if (group.ex >= gb.x - 0.5 && group.ex < gb.x + gw - 0.5 && group.ey >= gb.y - 0.5 && group.ey < gb.y + gh - 0.5) {
            roofLift = estimateBuildingRoofHeight(gb.typeId || gb.id, Number.isFinite(gb.era) ? gb.era : (factionEraById.get(gb.factionId) ?? 0), 1) * zoom;
            break;
          }
        }
        const ordered = [...group.buckets.values()].sort((a, b) => b.life - a.life).slice(0, 2);
        for (let k = 0; k < ordered.length; k++) {
          const bucket = ordered[k];
          const riseT = 1 - (1 - bucket.elapsed) * (1 - bucket.elapsed);
          const fadeIn = clamp(bucket.elapsed / 0.12, 0, 1);
          const fadeOut = clamp(bucket.life / 0.5, 0, 1);
          const fade = Math.min(fadeIn, fadeOut);
          const label = bucket.info.label + (bucket.count > 1 ? ' ×' + bucket.count : '');
          const baseY =
            group.sp.y - roofLift - 16 * clamp(zoom, 0.75, 1.6) - riseT * 30 - k * (pillH + 4);
          ctx.save();
          ctx.globalAlpha = fade * fade * (3 - 2 * fade);
          const bounds = drawFloatingResourcePill(ctx, group.sp.x, baseY, label, bucket.info.resource, zoom);
          if (bounds) viewport?.resourceLabels?.push(bounds);
          ctx.restore();
        }
      }
    }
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

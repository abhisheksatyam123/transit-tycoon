/**
 * High-performance viewport-culled isometric Canvas 2D layer for Stone-Age -> Modern-Age
 * nation buildings and material-gated construction sites.
 *
 * Uses three layered rendering optimizations:
 *   1. Chunked 16x16 spatial hash index (`nationSpatialLod.js`) with O(1) steady-state dirty checks.
 *   2. Zoom-aware 3-tier LOD (`high` animated -> `medium` static -> `strategic` 1-path silhouette).
 *   3. Procedural OffscreenCanvas LRU sprite atlas cache (`nationSpriteCache.js`) with headless fallback.
 */
import { tileToScreen, HALF_W, HALF_H } from '../iso.js';
import { NATION_BUILDING_BY_ID } from '../../simulation/nationConstruction.js';
import { NATION_TECH_BY_ID } from '../../config/nationEras.js';
import { DEPOSIT_BY_ID } from '../../simulation/deposits.js';
import {
  EARLY_ERA_BUILDING_IDS,
  drawEarlyConstructionSite,
  drawEarlyNationBuilding,
} from '../nationArtEarly.js';
import {
  drawModernConstructionSite,
  drawModernNationBuilding,
} from '../nationArtModern.js';
import { createNationSpriteCache } from '../nationSpriteCache.js';
import {
  createNationSpatialIndex,
  getNationLodTier,
  drawStrategicLodBuilding,
} from '../nationSpatialLod.js';

const EARLY_ID_SET = new Set(EARLY_ERA_BUILDING_IDS);
const sharedSpriteCache = createNationSpriteCache();
const sharedSpatialIndex = createNationSpatialIndex();

const CALLOUT_BG = '#23201c';
const CALLOUT_TEXT = '#f3ede0';
const COLOR_VALID = '#2e9b63';
const COLOR_AWAITING = '#e0a12b';
const COLOR_BLOCKED = '#d94826';

function humanizeId(id) {
  if (!id) return '';
  return String(id).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function getTechDisplayName(techId) {
  if (!techId) return 'Locked Technology';
  return NATION_TECH_BY_ID[techId]?.name || humanizeId(techId);
}

function getDepositDisplayName(depositId) {
  if (!depositId) return 'matching';
  return DEPOSIT_BY_ID[depositId]?.name || humanizeId(depositId);
}

/**
 * Sample terrain elevation consistently using `heights.surfaceH(cx, cy)`
 * with `heights.centerH(Math.round(cx), Math.round(cy))` and flat-array fallbacks.
 */
function elevationAt(heights, map, cx, cy) {
  if (!map || !heights || !Number.isFinite(cx) || !Number.isFinite(cy)) return 0;
  const W = map.width;
  const ix = Math.round(cx);
  const iy = Math.round(cy);
  if (ix < 0 || iy < 0 || ix >= W || iy >= map.height) return 0;
  if (typeof heights.surfaceH === 'function') {
    const h = heights.surfaceH(cx, cy);
    if (Number.isFinite(h)) return h;
  }
  if (typeof heights.centerH === 'function') {
    const h = heights.centerH(ix, iy);
    if (Number.isFinite(h)) return h;
  }
  const arr = Array.isArray(heights.data) || ArrayBuffer.isView(heights.data)
    ? heights.data
    : heights;
  const h = arr[iy * W + ix];
  return Number.isFinite(h) ? h : 0;
}

function resolveBuildingFootprint(buildingId, fallbackFootprint = null) {
  const fp = Array.isArray(fallbackFootprint)
    ? fallbackFootprint
    : buildingId && NATION_BUILDING_BY_ID[buildingId]?.footprint;
  const fw = Array.isArray(fp) && Number.isFinite(fp[0]) && fp[0] > 0 ? fp[0] : 1;
  const fh = Array.isArray(fp) && Number.isFinite(fp[1]) && fp[1] > 0 ? fp[1] : 1;
  return [fw, fh];
}

function formatOverlayStatusLabel(preview) {
  const def = preview.buildingDef || null;
  const name = def && def.name ? def.name : humanizeId(preview.buildingId) || 'Building';

  if (!preview.ok) {
    switch (preview.reason) {
      case 'unknown_building':
        return `Unknown building: ${preview.buildingId || ''}`.trim();
      case 'tech_locked': {
        const techLabel = getTechDisplayName(def?.techId);
        return `Requires tech: ${techLabel}`;
      }
      case 'missing_deposit':
      case 'wrong_deposit': {
        const depLabel = getDepositDisplayName(def?.depositRequired);
        return `Requires ${depLabel} deposit`;
      }
      case 'invalid_deposit_type':
        return `Invalid deposit for ${name}`;
      case 'water_tile':
        return 'Cannot build on water';
      case 'tile_occupied':
        return 'Tile is already occupied';
      case 'out_of_bounds':
        return 'Out of map bounds';
      default:
        return preview.reason ? `Cannot place: ${humanizeId(preview.reason)}` : `Cannot place ${name}`;
    }
  }

  const hasRichness =
    typeof preview.depositRichness === 'number' &&
    Number.isFinite(preview.depositRichness) &&
    preview.depositRichness > 0;

  if (hasRichness) {
    const pct = Math.round(preview.depositRichness * 100);
    const depLabel = def?.depositRequired
      ? getDepositDisplayName(def.depositRequired)
      : 'Richness';
    const suffix = preview.canAffordFromStockpile === false ? ' · Needs Mat.' : '';
    return `${depLabel} ${pct}%${suffix}`;
  }

  if (preview.canAffordFromStockpile === false) {
    return 'Needs materials';
  }

  return null;
}

function drawOverlayCalloutTag(ctx, cx, cy, label, accentColor) {
  if (!label) return;
  ctx.save();

  ctx.font = 'bold 11px sans-serif';
  const measuredW =
    typeof ctx.measureText === 'function'
      ? ctx.measureText(label).width
      : label.length * 6.4;
  const padX = 8;
  const tagW = Math.max(48, Math.ceil(measuredW) + padX * 2);
  const tagH = 20;
  const rx = cx - tagW * 0.5;
  const ry = cy - tagH * 0.5;

  ctx.globalAlpha = 0.92;
  ctx.fillStyle = CALLOUT_BG;
  ctx.fillRect(rx, ry, tagW, tagH);

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.4;
  ctx.strokeRect(rx, ry, tagW, tagH);

  ctx.fillStyle = accentColor;
  ctx.fillRect(rx, ry, 3, tagH);

  if (typeof ctx.fillText === 'function') {
    ctx.fillStyle = CALLOUT_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx + 1, cy);
  }

  ctx.restore();
}

/** Expose live render-cache & spatial-index diagnostics for HUD / benchmarks. */
export function getNationRenderStats() {
  return {
    spriteCache: sharedSpriteCache.getStats(),
    spatialIndex: sharedSpatialIndex.getStats(),
  };
}

/**
 * Render a single Nation building or construction site item (either a spatial-index
 * wrapper `{ entity, x, y, isSite, kind, category }` or a raw building/site record).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} item
 * @param {any} map
 * @param {any} heights
 * @param {any} [cam] Camera object (`{ zoom }`) or numeric zoom
 * @param {number} [tick]
 * @param {any} [spriteCache]
 * @param {any} [state]
 */
export function drawNationItemAt(
  ctx,
  item,
  map,
  heights,
  cam = 1,
  tick = null,
  spriteCache = sharedSpriteCache,
  state = null,
) {
  if (!ctx || !item || !map) return;
  const obj = item.entity || item;
  const bid = obj.buildingId || obj.id || '';
  const [fw, fh] = resolveBuildingFootprint(bid, obj.footprint);
  const baseX = Number.isFinite(item.x) ? item.x : (Number.isFinite(obj.x) ? obj.x : 0);
  const baseY = Number.isFinite(item.y) ? item.y : (Number.isFinite(obj.y) ? obj.y : 0);
  const cx = baseX + (fw - 1) * 0.5;
  const cy = baseY + (fh - 1) * 0.5;
  const h = elevationAt(heights, map, cx, cy);
  const p = tileToScreen(cx, cy, h);
  const drawOpts = { footprint: [fw, fh] };

  const rawZoom = typeof cam === 'number' ? cam : (cam && typeof cam.zoom === 'number' ? cam.zoom : 1);
  const lod = getNationLodTier(Number.isFinite(rawZoom) ? rawZoom : 1);
  const effectiveTick = Number.isFinite(tick) ? tick : (Number(state?.tick) || 0);
  const isSite = Boolean(
    item.isSite ||
    item.kind === 'site' ||
    (obj && typeof obj.progress === 'number' && !obj.completedAtTick),
  );
  const category = item.category || NATION_BUILDING_BY_ID[bid]?.category || 'civic';
  const cache = spriteCache || sharedSpriteCache;

  if (lod === 'strategic') {
    drawStrategicLodBuilding(ctx, p.x, p.y, category, isSite, drawOpts);
    return;
  }

  if (isSite) {
    const prog = Number(obj.progress) || 0;
    const siteTick = lod === 'high' ? effectiveTick : 0;
    if (EARLY_ID_SET.has(bid)) {
      drawEarlyConstructionSite(ctx, p.x, p.y, prog, siteTick, drawOpts);
    } else {
      drawModernConstructionSite(ctx, p.x, p.y, prog, siteTick, drawOpts);
    }
  } else {
    const animTick = lod === 'high' ? effectiveTick : 0;
    cache.drawCachedBuilding(ctx, bid, p.x, p.y, animTick, drawOpts);
  }
}

/**
 * Query visible Nation buildings and construction sites grouped by isometric diagonal (`x + y`)
 * for painter's-order interleaving with other map entities.
 *
 * @param {any} game
 * @param {{minX?:number,maxX?:number,minY?:number,maxY?:number,x0?:number,x1?:number,y0?:number,y1?:number}|null} range
 * @returns {Map<number, Array<any>>}
 */
export function getVisibleNationItemsByDiagonal(game, range) {
  const byDiag = new Map();
  const state = game && game.state;
  if (!state || !state.map) return byDiag;
  const sites = state.nationConstructionSites;
  const buildings = state.nationBuildings;
  const hasSites = Array.isArray(sites) && sites.length > 0;
  const hasBuildings = Array.isArray(buildings) && buildings.length > 0;
  if (!hasSites && !hasBuildings) return byDiag;

  const map = state.map;
  const rawMinX = range ? (range.minX ?? range.x0) : 0;
  const rawMaxX = range ? (range.maxX ?? range.x1) : map.width - 1;
  const rawMinY = range ? (range.minY ?? range.y0) : 0;
  const rawMaxY = range ? (range.maxY ?? range.y1) : map.height - 1;
  const minX = (Number.isFinite(rawMinX) ? rawMinX : 0) - 4;
  const maxX = (Number.isFinite(rawMaxX) ? rawMaxX : map.width - 1) + 4;
  const minY = (Number.isFinite(rawMinY) ? rawMinY : 0) - 4;
  const maxY = (Number.isFinite(rawMaxY) ? rawMaxY : map.height - 1) + 4;

  sharedSpatialIndex.syncIfChanged(buildings, sites, state.nationVersion);
  const visible = sharedSpatialIndex.queryRange(minX, maxX, minY, maxY);
  for (let i = 0; i < visible.length; i++) {
    const it = visible[i];
    const obj = it.entity || it;
    const bid = obj.buildingId || obj.id || '';
    const [fw, fh] = resolveBuildingFootprint(bid, obj.footprint);
    const diag = (it.x + fw - 1) + (it.y + fh - 1);
    let bucket = byDiag.get(diag);
    if (!bucket) {
      bucket = [];
      byDiag.set(diag, bucket);
    }
    bucket.push(it);
  }
  return byDiag;
}

/**
 * Draw active nation construction sites and completed nation buildings inside the visible tile range.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game
 * @param {any} heights Heights instance (`surfaceH(cx, cy)` / `centerH(x, y)`) or flat height array
 * @param {{minX?:number,maxX?:number,minY?:number,maxY?:number,x0?:number,x1?:number,y0?:number,y1?:number}|null} range
 * @param {number} [zoom=1]
 */
export function drawNationBuildings(ctx, game, heights, range, zoom = 1) {
  const state = game && game.state;
  if (!state || !state.map) return;
  const sites = state.nationConstructionSites;
  const buildings = state.nationBuildings;
  const hasSites = Array.isArray(sites) && sites.length > 0;
  const hasBuildings = Array.isArray(buildings) && buildings.length > 0;
  if (!hasSites && !hasBuildings) return;

  const map = state.map;
  const tick = Number(state.tick) || 0;
  const rawMinX = range ? (range.minX ?? range.x0) : 0;
  const rawMaxX = range ? (range.maxX ?? range.x1) : map.width - 1;
  const rawMinY = range ? (range.minY ?? range.y0) : 0;
  const rawMaxY = range ? (range.maxY ?? range.y1) : map.height - 1;
  const minX = (Number.isFinite(rawMinX) ? rawMinX : 0) - 4;
  const maxX = (Number.isFinite(rawMaxX) ? rawMaxX : map.width - 1) + 4;
  const minY = (Number.isFinite(rawMinY) ? rawMinY : 0) - 4;
  const maxY = (Number.isFinite(rawMaxY) ? rawMaxY : map.height - 1) + 4;

  sharedSpatialIndex.syncIfChanged(buildings, sites, state.nationVersion);
  const visible = sharedSpatialIndex.queryRange(minX, maxX, minY, maxY);
  if (visible.length === 0) return;

  for (let i = 0; i < visible.length; i++) {
    drawNationItemAt(ctx, visible[i], map, heights, zoom, tick, sharedSpriteCache, state);
  }
}

/**
 * Draw the hover placement ghost for an armed Nation Blueprint (`this.overlay.nationPreview`).
 */
export function drawNationPlacementOverlay(ctx, preview, heights, map, tick = 0) {
  if (!ctx || !preview || !map) return;
  const validColor =
    preview.canAffordFromStockpile === false ? COLOR_AWAITING : COLOR_VALID;
  const color = preview.highlightColor || (preview.ok ? validColor : COLOR_BLOCKED);
  const tiles =
    Array.isArray(preview.footprintTiles) && preview.footprintTiles.length > 0
      ? preview.footprintTiles
      : Number.isFinite(preview.tileX) && Number.isFinite(preview.tileY)
        ? [{ x: preview.tileX, y: preview.tileY }]
        : [];

  if (tiles.length === 0) return;

  const hasPerTileFailure = tiles.some((t) => t && t.valid === false);

  ctx.save();

  let sumX = 0;
  let sumY = 0;
  let sumTileX = 0;
  let sumTileY = 0;
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const h = elevationAt(heights, map, t.x, t.y);
    const p = tileToScreen(t.x, t.y, h);
    sumX += p.x;
    sumY += p.y;
    sumTileX += t.x;
    sumTileY += t.y;

    const tileBlocked =
      typeof t.valid === 'boolean'
        ? (hasPerTileFailure ? !t.valid : !preview.ok)
        : !preview.ok;
    const tileColor = tileBlocked ? COLOR_BLOCKED : validColor;

    ctx.beginPath();
    ctx.moveTo(p.x, p.y - HALF_H);
    ctx.lineTo(p.x + HALF_W, p.y);
    ctx.lineTo(p.x, p.y + HALF_H);
    ctx.lineTo(p.x - HALF_W, p.y);
    ctx.closePath();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = tileColor;
    ctx.fill();
    ctx.globalAlpha = 0.92;
    ctx.strokeStyle = tileColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    if (tileBlocked) {
      const dx = HALF_W * 0.36;
      const dy = HALF_H * 0.36;
      ctx.beginPath();
      ctx.moveTo(p.x - dx, p.y - dy);
      ctx.lineTo(p.x + dx, p.y + dy);
      ctx.moveTo(p.x + dx, p.y - dy);
      ctx.lineTo(p.x - dx, p.y + dy);
      ctx.strokeStyle = tileColor;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  const centerTileX = sumTileX / tiles.length;
  const centerTileY = sumTileY / tiles.length;
  const centerH = elevationAt(heights, map, centerTileX, centerTileY);
  const centerP = tileToScreen(centerTileX, centerTileY, centerH);
  const anchorX = Number.isFinite(centerP.x) ? centerP.x : sumX / tiles.length;
  const anchorY = Number.isFinite(centerP.y) ? centerP.y : sumY / tiles.length;

  if (preview.ok && preview.buildingId) {
    const rawFp = Array.isArray(preview.footprint)
      ? preview.footprint
      : preview.buildingDef?.footprint;
    const footprint =
      Array.isArray(rawFp) &&
      Number.isFinite(rawFp[0]) &&
      rawFp[0] > 0 &&
      Number.isFinite(rawFp[1]) &&
      rawFp[1] > 0
        ? [rawFp[0], rawFp[1]]
        : resolveBuildingFootprint(preview.buildingId);
    const previewOpts = { footprint };

    ctx.save();
    ctx.globalAlpha = 0.65;
    if (EARLY_ID_SET.has(preview.buildingId)) {
      drawEarlyNationBuilding(ctx, preview.buildingId, anchorX, anchorY, tick, previewOpts);
    } else {
      drawModernNationBuilding(ctx, preview.buildingId, anchorX, anchorY, tick, previewOpts);
    }
    ctx.restore();
  }

  const statusLabel = formatOverlayStatusLabel(preview);
  if (statusLabel) {
    drawOverlayCalloutTag(
      ctx,
      anchorX,
      anchorY - (preview.ok ? 40 : 36),
      statusLabel,
      color,
    );
  }

  ctx.restore();
}

/**
 * Gameplay Track A: On-Map Nation Building Placement Tool & Deposit Richness Hover Preview.
 * Pure deterministic logic + Canvas 2D ghost renderer — ZERO Math.random, ZERO DOM creation.
 */
import {
  NATION_BUILDING_BY_ID,
  validateNationBuildingPlacement,
  startNationConstruction,
} from '../../simulation/nationConstruction.js';
import { NATION_TECH_BY_ID } from '../../config/nationEras.js';
import { DEPOSIT_BY_ID } from '../../simulation/deposits.js';
import {
  EARLY_ERA_BUILDING_IDS,
  drawEarlyNationBuilding,
} from '../../renderer/nationArtEarly.js';
import { drawModernNationBuilding } from '../../renderer/nationArtModern.js';
import { tileToScreen, HALF_W, HALF_H } from '../../renderer/iso.js';

/** Railhead Dispatch placement status palette. */
export const PLACEMENT_COLORS = Object.freeze({
  valid: '#2e9b63',
  awaitingMaterials: '#e0a12b',
  blocked: '#d94826',
});

/** Fast membership lookup for early-era procedural building artists. */
const EARLY_ERA_ID_SET = new Set(EARLY_ERA_BUILDING_IDS);

/** Palette constants for diegetic ghost callout tag. */
const CALLOUT_BG = '#23201c';
const CALLOUT_TEXT = '#f3ede0';

/** Round a numeric value cleanly to 3 decimal places. */
function round3(v) {
  return Math.round(v * 1000) / 1000;
}

/** Convert a snake_case identifier to Title Case as a readable fallback. */
function humanizeId(id) {
  if (!id) return '';
  return String(id).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Resolve a human-readable technology name from `NATION_TECH_BY_ID`. */
function getTechDisplayName(techId) {
  if (!techId) return 'Locked Technology';
  return NATION_TECH_BY_ID[techId]?.name || humanizeId(techId);
}

/** Resolve a human-readable deposit name from `DEPOSIT_BY_ID`. */
function getDepositDisplayName(depositId) {
  if (!depositId) return 'matching';
  return DEPOSIT_BY_ID[depositId]?.name || humanizeId(depositId);
}

/** Resolve footprint dimensions `[fw, fh]` for a placed Nation building or site. */
function getExistingItemFootprint(item) {
  if (Array.isArray(item?.footprint) && item.footprint.length >= 2) {
    return [Math.max(1, item.footprint[0] | 0), Math.max(1, item.footprint[1] | 0)];
  }
  const def = item?.buildingId ? NATION_BUILDING_BY_ID[item.buildingId] : null;
  if (Array.isArray(def?.footprint) && def.footprint.length >= 2) {
    return [Math.max(1, def.footprint[0] | 0), Math.max(1, def.footprint[1] | 0)];
  }
  return [1, 1];
}

/** Check if `(tx, ty)` is occupied by any existing Nation building or construction site. */
function isTileOccupiedByNationStructure(state, tx, ty) {
  const lists = [state?.nationBuildings, state?.nationConstructionSites];
  for (let l = 0; l < lists.length; l++) {
    const list = lists[l];
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item) continue;
      const [fw, fh] = getExistingItemFootprint(item);
      if (tx >= item.x && tx < item.x + fw && ty >= item.y && ty < item.y + fh) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Compute footprint tiles with per-tile validity `{ x, y, valid, reason }`
 * for a building definition at `(tileX, tileY)`.
 *
 * Checks map bounds, water terrain, existing `tile.building`/`road`/`rail`/`tram`/`canal`,
 * and overlap with existing Nation buildings or construction sites.
 *
 * @param {object|null} state
 * @param {object|null} buildingDef
 * @param {number} tileX
 * @param {number} tileY
 * @returns {Array<{x:number, y:number, valid:boolean, reason:string|null}>}
 */
function computeFootprintTiles(state, buildingDef, tileX, tileY) {
  if (!buildingDef || !Number.isFinite(tileX) || !Number.isFinite(tileY)) {
    return [];
  }
  const map = state && state.map;
  const fp = Array.isArray(buildingDef.footprint) ? buildingDef.footprint : [1, 1];
  const fw = Math.max(1, fp[0] | 0);
  const fh = Math.max(1, fp[1] | 0);
  const tiles = [];
  for (let dy = 0; dy < fh; dy++) {
    for (let dx = 0; dx < fw; dx++) {
      const tx = tileX + dx;
      const ty = tileY + dy;
      let valid = true;
      let reason = null;

      if (
        !map ||
        !Array.isArray(map.tiles) ||
        !Number.isInteger(tx) ||
        !Number.isInteger(ty) ||
        tx < 0 ||
        ty < 0 ||
        tx >= map.width ||
        ty >= map.height
      ) {
        valid = false;
        reason = 'out_of_bounds';
      } else {
        const tile = map.tiles[ty * map.width + tx];
        if (!tile || tile.terrain === 'water') {
          valid = false;
          reason = 'water_tile';
        } else if (
          tile.building ||
          tile.road ||
          tile.rail ||
          tile.tram ||
          tile.canal ||
          isTileOccupiedByNationStructure(state, tx, ty)
        ) {
          valid = false;
          reason = 'tile_occupied';
        }
      }

      tiles.push({ x: tx, y: ty, valid, reason });
    }
  }
  return tiles;
}

/**
 * Compare `state.nationStockpile` against `buildingDef.materials` to compute deficits.
 *
 * @param {object|null} stockpile
 * @param {object|null} materials
 * @returns {{missingMaterials: Record<string, number>, canAffordFromStockpile: boolean}}
 */
function evaluateStockpileDeficits(stockpile, materials) {
  const missingMaterials = {};
  const stock = stockpile && typeof stockpile === 'object' ? stockpile : {};
  const reqs = materials && typeof materials === 'object' ? materials : {};
  const keys = Object.keys(reqs);
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const needed = reqs[resId];
    if (!(needed > 0)) continue;
    const available = typeof stock[resId] === 'number' && Number.isFinite(stock[resId]) ? stock[resId] : 0;
    if (available < needed) {
      missingMaterials[resId] = round3(needed - available);
    }
  }
  return {
    missingMaterials,
    canAffordFromStockpile: Object.keys(missingMaterials).length === 0,
  };
}

/**
 * Format a clear human-readable reason string for a placement failure.
 *
 * @param {string|null} reason
 * @param {object|null} buildingDef
 * @param {string} buildingId
 * @returns {string}
 */
function formatPlacementFailure(reason, buildingDef, buildingId) {
  const name = buildingDef && buildingDef.name ? buildingDef.name : humanizeId(buildingId);
  switch (reason) {
    case 'unknown_building':
      return `Unknown building: ${buildingId}`;
    case 'tech_locked': {
      const techLabel = getTechDisplayName(buildingDef?.techId);
      return `Requires technology: ${techLabel}`;
    }
    case 'missing_deposit':
    case 'wrong_deposit': {
      const depLabel = getDepositDisplayName(buildingDef?.depositRequired);
      return `Requires ${depLabel} deposit`;
    }
    case 'invalid_deposit_type':
      return `Invalid deposit type for ${name}`;
    case 'water_tile':
      return 'Cannot build on water';
    case 'tile_occupied':
      return 'Tile is already occupied';
    case 'out_of_bounds':
      return 'Placement is out of map bounds';
    default:
      return reason ? `Cannot place ${name}: ${humanizeId(reason)}` : `Cannot place ${name}`;
  }
}

/**
 * Resolve terrain height for tile `(x, y)` from a `Heights` instance, lookup function, or `map`.
 *
 * @param {object|Function|null} heights
 * @param {object|null} map
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
function resolveTileHeight(heights, map, x, y) {
  if (heights) {
    if (typeof heights.surfaceH === 'function') {
      const h = heights.surfaceH(x, y);
      if (typeof h === 'number' && Number.isFinite(h)) return h;
    }
    if (typeof heights.centerH === 'function') {
      const h = heights.centerH(Math.round(x), Math.round(y));
      if (typeof h === 'number' && Number.isFinite(h) && h >= 0) return h;
    } else if (typeof heights === 'function') {
      const h = heights(x, y);
      if (typeof h === 'number' && Number.isFinite(h)) return h;
    }
  }
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (map && Array.isArray(map.tiles) && Number.isInteger(ix) && Number.isInteger(iy)) {
    if (ix >= 0 && iy >= 0 && ix < map.width && iy < map.height) {
      const tile = map.tiles[iy * map.width + ix];
      if (tile && typeof tile.height === 'number' && Number.isFinite(tile.height)) {
        return tile.height;
      }
    }
  }
  return 0;
}

/**
 * Evaluate Nation building placement at `(tileX, tileY)` for hover preview and ghost rendering.
 *
 * @param {object} state
 * @param {string} buildingId
 * @param {number} tileX
 * @param {number} tileY
 * @returns {{
 *   ok: boolean,
 *   reason: string|null,
 *   buildingId: string,
 *   buildingDef: object|null,
 *   tileX: number,
 *   tileY: number,
 *   depositRichness: number|null,
 *   yieldMultiplier: number,
 *   missingMaterials: Record<string, number>,
 *   canAffordFromStockpile: boolean,
 *   footprintTiles: Array<{x:number, y:number, valid:boolean, reason:string|null}>,
 *   highlightColor: string
 * }}
 */
export function getNationPlacementPreview(state, buildingId, tileX, tileY) {
  const buildingDef = NATION_BUILDING_BY_ID[buildingId];
  if (!buildingDef) {
    return {
      ok: false,
      reason: 'unknown_building',
      buildingId,
      buildingDef: null,
      tileX,
      tileY,
      depositRichness: null,
      yieldMultiplier: 0,
      missingMaterials: {},
      canAffordFromStockpile: false,
      footprintTiles: [],
      highlightColor: PLACEMENT_COLORS.blocked,
    };
  }

  const validation = validateNationBuildingPlacement(state, buildingId, tileX, tileY);
  const { missingMaterials, canAffordFromStockpile } = evaluateStockpileDeficits(
    state && state.nationStockpile,
    buildingDef.materials,
  );
  const footprintTiles = computeFootprintTiles(state, buildingDef, tileX, tileY);
  const firstBlockedTile = footprintTiles.find((t) => !t.valid) || null;

  let ok = validation.ok;
  let reason = validation.reason;
  if (ok && firstBlockedTile) {
    ok = false;
    reason = firstBlockedTile.reason || 'tile_occupied';
  }

  let highlightColor = PLACEMENT_COLORS.blocked;
  if (ok) {
    highlightColor = canAffordFromStockpile
      ? PLACEMENT_COLORS.valid
      : PLACEMENT_COLORS.awaitingMaterials;
  }

  return {
    ok,
    reason,
    buildingId,
    buildingDef,
    tileX,
    tileY,
    depositRichness: validation.depositRichness,
    yieldMultiplier: validation.yieldMultiplier,
    missingMaterials,
    canAffordFromStockpile,
    footprintTiles,
    highlightColor,
  };
}

/**
 * Draw a single isometric tile diamond highlight centered at `(sx, sy)`.
 */
function drawFootprintDiamond(ctx, sx, sy, color, isBlocked) {
  ctx.save();

  ctx.beginPath();
  ctx.moveTo(sx, sy - HALF_H);
  ctx.lineTo(sx + HALF_W, sy);
  ctx.lineTo(sx, sy + HALF_H);
  ctx.lineTo(sx - HALF_W, sy);
  ctx.closePath();

  ctx.globalAlpha = 0.28;
  ctx.fillStyle = color;
  ctx.fill();

  ctx.globalAlpha = 0.92;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  if (isBlocked) {
    const dx = HALF_W * 0.36;
    const dy = HALF_H * 0.36;
    ctx.beginPath();
    ctx.moveTo(sx - dx, sy - dy);
    ctx.lineTo(sx + dx, sy + dy);
    ctx.moveTo(sx + dx, sy - dy);
    ctx.lineTo(sx - dx, sy + dy);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draw a compact callout badge above the placement ghost showing deposit richness or block reason.
 */
function drawCalloutTag(ctx, cx, cy, label, accentColor) {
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

  // Left accent bar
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

/**
 * Render the isometric footprint highlights, translucent building preview, and
 * deposit richness / status callout tag onto a Canvas 2D context.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} preview Result from `getNationPlacementPreview`
 * @param {object|Function|null} heights
 * @param {object|null} map
 * @param {number} [tick=0]
 * @returns {boolean}
 */
export function drawNationPlacementGhost(ctx, preview, heights, map, tick = 0) {
  if (!ctx || !preview) return false;

  const safeTick = typeof tick === 'number' && Number.isFinite(tick) ? tick : 0;
  const color = preview.highlightColor || PLACEMENT_COLORS.blocked;
  const validColor =
    preview.canAffordFromStockpile === false
      ? PLACEMENT_COLORS.awaitingMaterials
      : PLACEMENT_COLORS.valid;
  const blockedColor = PLACEMENT_COLORS.blocked;
  const tiles =
    Array.isArray(preview.footprintTiles) && preview.footprintTiles.length > 0
      ? preview.footprintTiles
      : Number.isFinite(preview.tileX) && Number.isFinite(preview.tileY)
        ? [{ x: preview.tileX, y: preview.tileY }]
        : [];

  if (tiles.length === 0) return false;

  const hasPerTileFailure = tiles.some((t) => t && t.valid === false);

  ctx.save();

  let sumX = 0;
  let sumY = 0;
  let sumTileX = 0;
  let sumTileY = 0;
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const h = resolveTileHeight(heights, map, t.x, t.y);
    const pt = tileToScreen(t.x, t.y, h);
    sumX += pt.x;
    sumY += pt.y;
    sumTileX += t.x;
    sumTileY += t.y;
    const tileBlocked =
      typeof t.valid === 'boolean'
        ? (hasPerTileFailure ? !t.valid : !preview.ok)
        : !preview.ok;
    const tileColor = tileBlocked ? blockedColor : validColor;
    drawFootprintDiamond(ctx, pt.x, pt.y, tileColor, tileBlocked);
  }

  const centerTileX = sumTileX / tiles.length;
  const centerTileY = sumTileY / tiles.length;
  const centerH = resolveTileHeight(heights, map, centerTileX, centerTileY);
  const centerPt = tileToScreen(centerTileX, centerTileY, centerH);
  const anchorX = Number.isFinite(centerPt.x) ? centerPt.x : sumX / tiles.length;
  const anchorY = Number.isFinite(centerPt.y) ? centerPt.y : sumY / tiles.length;

  // Translucent procedural building preview when placement is valid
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
        : [1, 1];
    const previewOpts = { footprint };

    ctx.save();
    ctx.globalAlpha = 0.62;
    if (EARLY_ERA_ID_SET.has(preview.buildingId)) {
      drawEarlyNationBuilding(ctx, preview.buildingId, anchorX, anchorY, safeTick, previewOpts);
    } else {
      drawModernNationBuilding(ctx, preview.buildingId, anchorX, anchorY, safeTick, previewOpts);
    }
    ctx.restore();
  }

  // Compact richness or blocked status callout tag above the ghost
  const hasRichness =
    typeof preview.depositRichness === 'number' &&
    Number.isFinite(preview.depositRichness) &&
    preview.depositRichness > 0;

  if (!preview.ok) {
    const statusLabel = formatPlacementFailure(
      preview.reason,
      preview.buildingDef,
      preview.buildingId,
    );
    drawCalloutTag(ctx, anchorX, anchorY - 36, statusLabel, color);
  } else if (hasRichness) {
    const pct = Math.round(preview.depositRichness * 100);
    const mult =
      typeof preview.yieldMultiplier === 'number' && Number.isFinite(preview.yieldMultiplier)
        ? preview.yieldMultiplier.toFixed(2)
        : preview.depositRichness.toFixed(2);
    const suffix = preview.canAffordFromStockpile ? '' : ' · Needs Mat.';
    drawCalloutTag(ctx, anchorX, anchorY - 40, `Richness ${pct}% (${mult}x)${suffix}`, color);
  } else if (preview.canAffordFromStockpile === false) {
    drawCalloutTag(ctx, anchorX, anchorY - 40, 'Needs materials', color);
  }

  ctx.restore();
  return true;
}

/**
 * Commit a Nation building placement on a game controller or raw state object.
 *
 * @param {object} gameOrState
 * @param {string} buildingId
 * @param {number} tileX
 * @param {number} tileY
 * @param {object} [opts={}]
 * @returns {{ok: boolean, site: object|null, reason: string|null, message: string}}
 */
export function commitNationPlacement(gameOrState, buildingId, tileX, tileY, opts = {}) {
  const buildingDef = NATION_BUILDING_BY_ID[buildingId] || null;
  if (!gameOrState) {
    return {
      ok: false,
      site: null,
      reason: 'invalid_state',
      message: `Cannot place ${buildingDef ? buildingDef.name : buildingId}: missing game state`,
    };
  }

  const placementOpts = { pullFromStockpile: false, ...(opts && typeof opts === 'object' ? opts : {}) };
  const result =
    typeof gameOrState.startNationConstruction === 'function'
      ? gameOrState.startNationConstruction(buildingId, tileX, tileY, placementOpts)
      : startNationConstruction(gameOrState, buildingId, tileX, tileY, placementOpts);

  const ok = Boolean(result && result.ok);
  const site = (result && result.site) || null;
  const reason = (result && result.reason) || null;
  const name = buildingDef ? buildingDef.name : buildingId;

  const message = ok
    ? `Construction site placed for ${name}`
    : formatPlacementFailure(reason, buildingDef, buildingId);

  return { ok, site, reason, message };
}

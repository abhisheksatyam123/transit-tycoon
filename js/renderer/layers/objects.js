/**
 * Object layer: buildings, trees, station canopies, depots, vehicles.
 * Objects are depth-sorted by diagonal (x+y) in the renderer.
 */
import { houseSprite, industrySprite, industryStyle, industryPiece, railStationCanopy, roadStopSprite, depotSprite } from '../sprites/buildings.js';
import { fieldSprite } from '../sprites/industries.js';
import { drawOgfxField } from '../pack/fields.js';
import { treeCluster } from '../sprites/terrain.js';
import { styleById } from '../../config/stationTypes.js';
import { metroEntranceSprite } from '../sprites/metro.js';
import { airportObject, drawAirportAnimOverlay } from '../sprites/airport.js';
import { airportTypeId } from '../../simulation/airportTypes.js';
import { hqSprite } from '../sprites/hq.js';
import { vehicleSprite } from '../sprites/vehicles.js';
import { drawConstructionVehicle } from '../sprites/construction.js';
import { playerVehicleColour } from '../palette.js';
import { waypointSprite, roadWaypointSprite } from '../sprites/waypoint.js';
import { shipDockSprite, buoySprite, shipDepotSprite, shipSegmentSprite } from '../sprites/ships.js';
import { vectorShipSprite, vectorDockSprite, vectorShipDepotSprite, vectorBuoySprite } from '../svg/vehicles/shipSvg.js';
import { drawPackSegment } from '../pack/vehicles.js';
import { drawPackShipSegment, drawPackDock, drawPackShipDepot, drawPackBuoy } from '../pack/ships.js';
import { getPoseMap, smoothPose, angleFromBit, poseCovered, poseAtArc, curvatureAtArc } from '../net/pose.js';
import { HALF_W, HALF_H } from '../iso.js';
import { roadLaneOffset, roadSideSign } from '../../config/roadSide.js';
import { OVERTAKE_TIMEOUT_TICKS } from '../../simulation/roadOvertake.js';
import { NATION_BUILDING_BY_ID } from '../../simulation/nationConstruction.js';

/** Ticks to ease the overtaking lane shift in and out (render only). */
const OVERTAKE_EASE_TICKS = 4;
/** Render-only per-map lateral offset smoothing state: WeakMap<map, Map<key, {k, x, y}>>. */
const roadLateralCache = new WeakMap();
/** Exponential smoothing factor per rendered frame (~12-16 frames to glide across a lane). */
const LANE_EASE_ALPHA = 0.18;
/** Snap threshold (tiles) once within sub-pixel distance of target lane offset. */
const LANE_EASE_EPS = 0.002;
/** Distance jump (tiles) treated as teleport/respawn -> snap lateral offset immediately. */
const LANE_TELEPORT_DIST = 1.5;
const HEADLIGHT_PARTS = new Set(['loco', 'railcar', 'bus', 'truck', 'tram', 'trolley']);
const lastVehicleSpeeds = new Map();

/**
 * Smoothly ease a road vehicle's base lateral lane offset over ~12-16 frames (render-only).
 * Resets immediately if the vehicle teleports, respawns, or moves to a new map.
 */
function smoothRoadLaneOffset(map, seg, px, py, targetBaseK) {
  const v = seg._info;
  if (!map || !v || v.id === undefined || v.id === null) return { k: targetBaseK, deltaK: 0 };
  let byVeh = roadLateralCache.get(map);
  if (!byVeh) {
    byVeh = new Map();
    roadLateralCache.set(map, byVeh);
  }
  if (byVeh.size > 2000) byVeh.clear();
  const key = (v.id * 16) + ((seg.artic | 0) & 15);
  const prev = byVeh.get(key);
  if (!prev) {
    byVeh.set(key, { k: targetBaseK, x: px, y: py });
    return { k: targetBaseK, deltaK: 0 };
  }
  const moved = Math.hypot(px - prev.x, py - prev.y);
  if (!Number.isFinite(moved) || moved > LANE_TELEPORT_DIST) {
    prev.k = targetBaseK;
    prev.x = px;
    prev.y = py;
    return { k: targetBaseK, deltaK: 0 };
  }
  const diff = targetBaseK - prev.k;
  const nextK = Math.abs(diff) <= LANE_EASE_EPS ? targetBaseK : prev.k + diff * LANE_EASE_ALPHA;
  const deltaK = nextK - prev.k;
  prev.k = nextK;
  prev.x = px;
  prev.y = py;
  return { k: nextK, deltaK };
}

/** Clear cached render-only lateral lane easing state for `map`. */
export function resetRoadPoseCache(map) {
  if (map) roadLateralCache.delete(map);
}
import { blit, tileHash } from '../sprites/canvas.js';
import { packActive } from '../pack/state.js';
import { drawOgfxBuilding } from '../pack/objects.js';
import {
  vectorHouseSprite, vectorLargeHouseSprite, vectorHouseActive,
} from '../svg/buildings/buildingSvg.js';
import { arcticState } from '../pack/arctic.js';
import { tropicState } from '../pack/tropic.js';
import { toylandState } from '../pack/toyland.js';
import { drawOgfxTrees } from '../pack/trees.js';
import { drawVectorTrees } from '../svg/infrastructure/treeSvg.js';
import { getWinterBlend, normalizeWinterBlend, groundSvgReady } from '../svg/infrastructure/groundSvg.js';
import { vectorVehicleSprite } from '../svg/vehicles/vehicleSvg.js';
import { vectorIndustryTile } from '../svg/buildings/industrySvg.js';
import { vectorToylandIndustryTile } from '../svg/buildings/toylandIndustrySvg.js';
import { vectorRailStationSprite, vectorStopSprite, vectorDepotSprite } from '../svg/infrastructure/stationSvg.js';
import { drawObjectTile } from '../pack/objects2.js';
import { getLastEmissiveStrength } from './colorGradePass.js';
import { computeTrainMotion, drawLocomotiveAnimOverlay, drawRailContactShadow } from '../trainAnim.js';
import { computeShipMotion, drawShipAnimOverlay } from '../shipAnim.js';
import { isReduceMotion, getLastFxFrame } from '../vehicleFx.js';

/** Array memos for the hottest sprites (avoid string keys per tile per frame). */
const houses = new Array(6 * 16);

/** Roof colour of a non-default station style (null for the default, so its sprites are unchanged). */
function stationTint(b) {
  return b.style ? styleById(b.kind, b.style).tint : null;
}
const trees = new Array(12);
/** @type {Map<number, any>} industry sprite memo keyed by numeric hash */
const industries = new Map();
const PIECE_IDS = new Map();

/**
 * @param {string} style
 * @param {string} piece
 * @param {number} variant
 */
function industryMemo(style, piece, variant) {
  const key = `${style}:${piece}`;
  let pid = PIECE_IDS.get(key);
  if (pid === undefined) { pid = PIECE_IDS.size; PIECE_IDS.set(key, pid); }
  const k = pid * 4 + (variant & 3);
  let spr = industries.get(k);
  if (!spr) { spr = industrySprite(style, piece, variant & 3); industries.set(k, spr); }
  return spr;
}

/**
 * Draw the static object (if any) standing on a tile.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} tile
 * @param {number} x
 * @param {number} y
 * @param {number} sx
 * @param {number} sy
 * @param {(id:number)=>any} industryById
 * @returns {string|null} industry piece name (for smoke emitters) or null
 */
/**
 * Draw diegetic surface mineral outcrops on unbuilt `tile.deposit` land tiles,
 * scaled by `deposit.richness` (rendered even when the deposit overlay is off).
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} tile
 * @param {number} x
 * @param {number} y
 * @param {number} sx
 * @param {number} sy
 */
/**
 * Paint a tight feathered disturbed-soil & talus scree apron (1.15–1.35x base + 5–7 mineral
 * gravel chips) beneath an outcrop, plus a leeward SE snow-drift tail (#e8f1f8) when snowy.
 */
function drawDepositApronAndDrift(ctx, px, py, rx, ry, hi, isSnowy, chipCol) {
  const apronScale = 1.15 + ((hi >>> 13) & 3) * 0.065; // 1.15 .. 1.345
  const hasEllipse = typeof ctx.ellipse === 'function';
  const hasArc = typeof ctx.arc === 'function';

  // Feathered disturbed-soil apron
  ctx.globalAlpha = isSnowy ? 0.24 : 0.34;
  ctx.fillStyle = isSnowy ? '#5c6674' : '#4a3c2c';
  if (hasEllipse) {
    ctx.beginPath();
    ctx.ellipse(px, py + 0.8, rx * apronScale, ry * apronScale, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (typeof ctx.fillRect === 'function') {
    ctx.fillRect(px - rx * apronScale, py + 0.8 - ry * apronScale, rx * apronScale * 2, ry * apronScale * 2);
  }

  // 5-7 deterministic mineral gravel chips scattered around the talus apron
  const chipCount = 5 + ((hi >>> 15) % 3); // 5, 6, or 7
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = chipCol;
  for (let c = 0; c < chipCount; c++) {
    const hc = (hi + c * 2654435761) >>> 0;
    const ang = ((hc & 63) / 64) * Math.PI * 2;
    const dist = 0.82 + ((hc >>> 6) & 7) * 0.065;
    const cx = px + Math.cos(ang) * rx * dist;
    const cy = py + 0.8 + Math.sin(ang) * ry * dist;
    const cr = 0.65 + ((hc >>> 10) & 3) * 0.22;
    if (hasArc) {
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fill();
    } else if (typeof ctx.fillRect === 'function') {
      ctx.fillRect(cx - cr, cy - cr, cr * 2, cr * 2);
    }
  }

  // Leeward SE snow-drift tail when snowy
  if (isSnowy) {
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = '#e8f1f8';
    if (hasEllipse) {
      ctx.beginPath();
      ctx.ellipse(px + rx * 0.52, py + ry * 0.42 + 0.6, rx * 0.68, ry * 0.38, 0.32, 0, Math.PI * 2);
      ctx.fill();
    } else if (typeof ctx.fillRect === 'function') {
      ctx.fillRect(px + rx * 0.15, py + ry * 0.2, rx * 0.9, ry * 0.5);
    }
  }
}

export function drawDepositOutcrop(ctx, tile, x, y, sx, sy) {
  const dep = tile.deposit;
  if (!dep || !dep.type || dep.type === 'timber') return;

  const richness = Number.isFinite(dep.richness) ? dep.richness : 50;
  const clamped = Math.max(20, Math.min(100, richness));
  const scale = 0.72 + (clamped / 100) * 0.56; // 0.83 .. 1.28
  const count = clamped >= 75 ? 4 : clamped >= 45 ? 3 : 2;
  const h0 = tileHash(x, y) >>> 0;

  ctx.save();

  const wb = arcticState.on ? 0 : normalizeWinterBlend(getWinterBlend());
  const isSnowyOutcrop = wb >= 0.45 || tile.terrain === 'snow';

  if (dep.type === 'oil') {
    // 1-2 organic seepage stains with feathered dark-earth halo, smaller matte bitumen core, muted sheen
    const seepCount = clamped >= 60 ? 2 : 1;
    for (let i = 0; i < seepCount; i++) {
      const hi = (h0 + i * 7919) >>> 0;
      const ox = ((hi & 31) - 15) * 0.65;
      const oy = (((hi >> 5) & 15) - 7) * 0.50;
      const rx = (3.6 + ((hi >> 9) & 3) * 0.75) * scale;
      const ry = rx * 0.50;
      const px = sx + ox;
      const py = sy + oy;
      const rot = (((hi >> 12) & 7) - 3) * 0.08;

      drawDepositApronAndDrift(ctx, px, py, rx, ry, hi, isSnowyOutcrop, '#44403c');
      // Feathered dark-earth outer halo
      ctx.globalAlpha = 0.30;
      ctx.fillStyle = '#362c22';
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 1.48, ry * 1.48, rot, 0, Math.PI * 2);
      ctx.fill();

      // Inner damp earth stain
      ctx.globalAlpha = 0.44;
      ctx.fillStyle = '#26211c';
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 1.14, ry * 1.14, rot, 0, Math.PI * 2);
      ctx.fill();

      // Smaller matte bitumen core
      ctx.globalAlpha = 0.76;
      ctx.fillStyle = '#1b2028';
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 0.72, ry * 0.72, rot, 0, Math.PI * 2);
      ctx.fill();

      // Muted sheen highlight
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = '#5c7280';
      ctx.beginPath();
      ctx.ellipse(px - rx * 0.18, py - ry * 0.18, rx * 0.30, ry * 0.18, rot - 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    // Survey stake on high-richness (>= 75) oil tiles
    if (clamped >= 75) {
      const stx = sx + 6.5;
      const sty = sy - 1.5;
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = '#6f5236';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(stx, sty);
      ctx.lineTo(stx, sty - 7.5);
      ctx.stroke();

      ctx.fillStyle = '#d9532f';
      ctx.beginPath();
      ctx.moveTo(stx, sty - 7.5);
      ctx.lineTo(stx + 4.2, sty - 6.3);
      ctx.lineTo(stx, sty - 5.0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (dep.type === 'clay') {
    for (let i = 0; i < count; i++) {
      const hi = (h0 + i * 6133) >>> 0;
      const ox = ((hi & 31) - 15) * 0.8;
      const oy = (((hi >> 5) & 15) - 7) * 0.6;
      const w = (5.0 + ((hi >> 9) & 3) * 1.1) * scale;
      const h = (2.8 + ((hi >> 11) & 1) * 0.9) * scale;
      const px = sx + ox;
      const py = sy + oy;

      drawDepositApronAndDrift(ctx, px, py, w, h * 0.58, hi, isSnowyOutcrop, '#9a3412');

      ctx.globalAlpha = 0.28;
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.ellipse(px + 1, py + 1.2, w * 0.95, h * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.95;
      ctx.fillStyle = '#c2410c';
      ctx.beginPath();
      ctx.moveTo(px - w, py);
      ctx.lineTo(px - w * 0.45, py - h);
      ctx.lineTo(px + w * 0.45, py - h * 0.9);
      ctx.lineTo(px + w, py + 0.5);
      ctx.lineTo(px, py + h * 0.45);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.moveTo(px - w * 0.45, py - h);
      ctx.lineTo(px + w * 0.45, py - h * 0.9);
      ctx.lineTo(px + w * 0.1, py - h * 0.25);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (dep.type === 'fertile') {
    for (let i = 0; i < count; i++) {
      const hi = (h0 + i * 4999) >>> 0;
      const ox = ((hi & 31) - 15) * 0.85;
      const oy = (((hi >> 5) & 15) - 7) * 0.65;
      const rx = (3.5 + ((hi >> 9) & 3) * 0.6) * scale;
      const px = sx + ox;
      const py = sy + oy;

      drawDepositApronAndDrift(ctx, px, py, rx, rx * 0.5, hi, isSnowyOutcrop, '#854d0e');

      ctx.globalAlpha = 0.45;
      ctx.fillStyle = '#713f12';
      ctx.beginPath();
      ctx.ellipse(px, py, rx, rx * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px - 1.5, py);
      ctx.lineTo(px - 2.2, py - 2.8 * scale);
      ctx.moveTo(px + 1.2, py);
      ctx.lineTo(px + 1.8, py - 2.5 * scale);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Faceted boulder / seam outcrops: coal, iron, copper, stone, uranium, bauxite
  let baseColor = '#78716c';
  let topColor = '#a8a29e';
  let veinColor = '#d6d3d1';
  let outlineColor = '#44403c';

  switch (dep.type) {
    case 'coal':
      baseColor = '#1e293b';
      topColor = '#334155';
      veinColor = '#475569';
      outlineColor = '#0f172a';
      break;
    case 'iron':
      baseColor = '#57534e';
      topColor = '#78716c';
      veinColor = '#b45309';
      outlineColor = '#292524';
      break;
    case 'copper':
      baseColor = '#78350f';
      topColor = '#92400e';
      veinColor = '#14b8a6';
      outlineColor = '#451a03';
      break;
    case 'stone':
      baseColor = '#a8a29e';
      topColor = '#d6d3d1';
      veinColor = '#e7e5e4';
      outlineColor = '#57534e';
      break;
    case 'uranium':
      baseColor = '#1e293b';
      topColor = '#334155';
      veinColor = '#22c55e';
      outlineColor = '#0f172a';
      break;
    case 'bauxite':
      baseColor = '#9a3412';
      topColor = '#c26d4a';
      veinColor = '#fdba74';
      outlineColor = '#431407';
      break;
  }

  for (let i = 0; i < count; i++) {
    const hi = (h0 + i * 7919) >>> 0;
    const ox = ((hi & 31) - 15) * 0.8;
    const oy = (((hi >> 5) & 15) - 7) * 0.6;
    const r = (3.1 + ((hi >> 9) & 3) * 0.75) * scale;
    const h = r * (0.95 + ((hi >> 11) & 1) * 0.25);
    const px = sx + ox;
    const py = sy + oy;

    // Disturbed-soil & talus scree apron + optional SE snow-drift tail
    drawDepositApronAndDrift(ctx, px, py, r * 1.05, r * 0.52, hi, isSnowyOutcrop, topColor);

    // Ground shadow
    ctx.globalAlpha = 0.26;
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.ellipse(px + 1, py + 1.2, r * 1.05, r * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rock body
    ctx.globalAlpha = 0.96;
    ctx.fillStyle = baseColor;
    ctx.beginPath();
    ctx.moveTo(px - r, py);
    ctx.lineTo(px - r * 0.55, py - h);
    ctx.lineTo(px + r * 0.35, py - h * 1.1);
    ctx.lineTo(px + r, py - h * 0.2);
    ctx.lineTo(px + r * 0.5, py + r * 0.38);
    ctx.lineTo(px - r * 0.45, py + r * 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Lit top facet
    ctx.fillStyle = topColor;
    ctx.beginPath();
    ctx.moveTo(px - r * 0.55, py - h);
    ctx.lineTo(px + r * 0.35, py - h * 1.1);
    ctx.lineTo(px + r * 0.6, py - h * 0.35);
    ctx.lineTo(px - r * 0.15, py - h * 0.25);
    ctx.closePath();
    ctx.fill();

    // Mineral streak / vein
    ctx.strokeStyle = veinColor;
    ctx.lineWidth = dep.type === 'uranium' ? 1.3 : 1.1;
    ctx.beginPath();
    ctx.moveTo(px - r * 0.45, py - h * 0.45);
    ctx.lineTo(px + r * 0.2, py - h * 0.72);
    ctx.lineTo(px + r * 0.52, py - h * 0.15);
    ctx.stroke();

    // Snow-cap facet on mineral outcrops in winter or on snow terrain
    if (isSnowyOutcrop) {
      ctx.fillStyle = tile.terrain === 'snow'
        ? 'rgba(238, 246, 252, 0.88)'
        : `rgba(238, 246, 252, ${wb >= 0.85 ? 0.82 : 0.64})`;
      ctx.beginPath();
      ctx.moveTo(px - r * 0.55, py - h);
      ctx.lineTo(px + r * 0.35, py - h * 1.1);
      ctx.lineTo(px + r * 0.62, py - h * 0.64);
      ctx.lineTo(px - r * 0.05, py - h * 0.54);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Build a fast tile-index Set (`y * map.width + x`) and lightweight change signature for all
 * tiles occupied by placed buildings in `state.nationBuildings` or active sites in
 * `state.nationConstructionSites` (respecting `[fw, fh]` footprints).
 * @param {any} state
 * @param {{width:number,height:number}} map
 * @param {{key:string,tiles:Set<number>}|null} [cache]
 * @returns {{key:string,tiles:Set<number>,changed:boolean}}
 */
export function syncNationOccupancy(state, map, cache = null) {
  const out = cache || { key: '', tiles: new Set() };
  if (!state || !map) {
    const changed = out.key !== '';
    out.key = '';
    out.tiles.clear();
    return { key: out.key, tiles: out.tiles, changed };
  }
  const W = map.width | 0;
  const H = map.height | 0;
  const buildings = Array.isArray(state.nationBuildings) ? state.nationBuildings : null;
  const sites = Array.isArray(state.nationConstructionSites) ? state.nationConstructionSites : null;
  const bLen = buildings ? buildings.length : 0;
  const sLen = sites ? sites.length : 0;
  if (bLen === 0 && sLen === 0) {
    const changed = out.key !== '';
    out.key = '';
    if (out.tiles.size) out.tiles.clear();
    return { key: out.key, tiles: out.tiles, changed };
  }

  const nextTiles = new Set();
  const markList = (list) => {
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || !Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
      const ix = item.x | 0;
      const iy = item.y | 0;
      const fp = Array.isArray(item.footprint) && item.footprint.length >= 2
        ? item.footprint
        : (NATION_BUILDING_BY_ID[item.buildingId]?.footprint || null);
      const fw = fp && Number.isFinite(fp[0]) && fp[0] > 0 ? (fp[0] | 0) : 1;
      const fh = fp && Number.isFinite(fp[1]) && fp[1] > 0 ? (fp[1] | 0) : 1;
      for (let dy = 0; dy < fh; dy++) {
        const ty = iy + dy;
        if (ty < 0 || ty >= H) continue;
        const row = ty * W;
        for (let dx = 0; dx < fw; dx++) {
          const tx = ix + dx;
          if (tx < 0 || tx >= W) continue;
          nextTiles.add(row + tx);
        }
      }
    }
  };
  if (buildings) markList(buildings);
  if (sites) markList(sites);

  let hSum = 0;
  let hXor = 0;
  for (const idx of nextTiles) {
    let v = Math.imul(idx ^ 0x9e3779b9, 0x85ebca6b);
    v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35);
    v ^= v >>> 16;
    hSum = (hSum + v) | 0;
    hXor ^= v;
  }

  const key = nextTiles.size > 0 ? `${W}x${H}:${nextTiles.size}:${hSum}:${hXor}` : '';
  let same = key === out.key && out.tiles.size === nextTiles.size;
  if (same) {
    for (const idx of nextTiles) {
      if (!out.tiles.has(idx)) { same = false; break; }
    }
  }
  if (same) {
    return { key: out.key, tiles: out.tiles, changed: false };
  }

  out.key = key;
  out.tiles.clear();
  for (const idx of nextTiles) out.tiles.add(idx);

  return { key: out.key, tiles: out.tiles, changed: true };
}


/**
 * Deterministic forest-floor undergrowth & dappled canopy shadow base drawn before trees.
 * Renders soft multi-lobe canopy shadows and fern/moss/leaf-litter flecks (or snow-drifted floor when winterBlend > 0).
 */
export function drawForestFloorUndergrowth(ctx, tile, x, y, sx, sy, hash, winterBlend = 0) {
  if (!ctx) return;
  const wb = Number.isFinite(Number(winterBlend)) ? Math.max(0, Math.min(1, Number(winterBlend))) : 0;
  const snowy = wb > 0 || (arcticState.on && tile && tile.height >= arcticState.line - 1);
  const hasMoveTo = typeof ctx.moveTo === 'function';

  ctx.save();
  try {
    // Soft multi-lobe dappled canopy shadow
    ctx.fillStyle = snowy ? 'rgba(54, 78, 108, 0.16)' : 'rgba(18, 34, 16, 0.18)';
    ctx.beginPath();
    const lobes = [
      [-6, -1, 7.2],
      [5, 0, 6.8],
      [0, 3, 6.2],
    ];
    for (let i = 0; i < lobes.length; i++) {
      const lx = sx + lobes[i][0] + (((hash >>> (i * 3)) % 5) - 2);
      const ly = sy + lobes[i][1] + (((hash >>> (i * 3 + 1)) % 3) - 1);
      const lr = lobes[i][2];
      if (hasMoveTo) ctx.moveTo(lx + lr, ly);
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    }
    ctx.fill();

    if (snowy) {
      // Snow-drifted forest floor patches
      const snowAlpha = +(0.32 + wb * 0.34).toFixed(3);
      ctx.fillStyle = `rgba(226, 238, 250, ${snowAlpha})`;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const fx = sx + (((hash >>> (k * 4 + 2)) % 22) - 11);
        const fy = sy + (((hash >>> (k * 4 + 5)) % 10) - 5);
        const fr = 2.6 + ((hash >>> (k + 1)) % 3) * 0.6;
        if (hasMoveTo) ctx.moveTo(fx + fr, fy);
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
      }
      ctx.fill();
    } else {
      // Moss patches on damp forest floor
      ctx.fillStyle = 'rgba(62, 112, 38, 0.46)';
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const fx = sx + (((hash >>> (k * 4 + 1)) % 24) - 12);
        const fy = sy + (((hash >>> (k * 4 + 3)) % 12) - 6);
        const fr = 1.8 + ((hash >>> k) % 2) * 0.6;
        if (hasMoveTo) ctx.moveTo(fx + fr, fy);
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
      }
      ctx.fill();

      // Clustered fern-frond strokes radiating from small floor tufts
      if (hasMoveTo && typeof ctx.lineTo === 'function') {
        ctx.strokeStyle = 'rgba(74, 132, 46, 0.56)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        for (let k = 0; k < 2; k++) {
          const tx = sx + (((hash >>> (k * 6 + 2)) % 20) - 10);
          const ty = sy + (((hash >>> (k * 6 + 4)) % 10) - 5);
          for (let f = -1; f <= 1; f++) {
            ctx.moveTo(tx, ty);
            ctx.lineTo(tx + f * 2.4, ty - 2.2 + Math.abs(f) * 0.5);
          }
        }
        ctx.stroke();
      }

      // Warm fallen leaf-litter flecks
      ctx.fillStyle = 'rgba(138, 96, 52, 0.48)';
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const lx = sx + (((hash >>> (k * 5 + 7)) % 22) - 11);
        const ly = sy + (((hash >>> (k * 5 + 9)) % 10) - 5);
        const lr = 0.9 + (k % 2) * 0.35;
        if (hasMoveTo) ctx.moveTo(lx + lr, ly);
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // Subtle deterministic mossy fallen log or cut stump on ~12% of forest tiles (3 / 25 = 12%)
    if (((hash >>> 12) % 25) < 3) {
      const ox = sx + (((hash >>> 17) % 15) - 7);
      const oy = sy + (((hash >>> 21) % 7) - 3);
      const isLog = (hash & 1) === 0;
      const hasLineTo = hasMoveTo && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function';
      if (isLog) {
        // SE cast shadow under fallen log
        if (hasLineTo) {
          ctx.strokeStyle = snowy ? 'rgba(42, 62, 88, 0.22)' : 'rgba(14, 24, 12, 0.26)';
          ctx.lineWidth = 2.6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(ox - 3.0 + 1.4, oy + 0.8 + 1.1);
          ctx.lineTo(ox + 3.4 + 1.4, oy - 1.2 + 1.1);
          ctx.stroke();

          // Bark cylinder
          ctx.strokeStyle = '#5c4028';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(ox - 3.0, oy + 0.8);
          ctx.lineTo(ox + 3.4, oy - 1.2);
          ctx.stroke();

          // Upper bark highlight
          ctx.strokeStyle = snowy ? '#e8f1f8' : '#7c5a3a';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(ox - 2.6, oy + 0.2);
          ctx.lineTo(ox + 2.8, oy - 1.7);
          ctx.stroke();
        }
        // Cut end-grain + moss tuft
        ctx.fillStyle = '#9e7b56';
        ctx.beginPath();
        ctx.arc(ox + 3.4, oy - 1.2, 1.0, 0, Math.PI * 2);
        ctx.fill();
        if (!snowy) {
          ctx.fillStyle = '#4a7c32';
          ctx.beginPath();
          ctx.arc(ox - 0.4, oy - 0.5, 1.15, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Cut stump with SE cast shadow
        if (typeof ctx.ellipse === 'function') {
          ctx.fillStyle = snowy ? 'rgba(42, 62, 88, 0.22)' : 'rgba(14, 24, 12, 0.26)';
          ctx.beginPath();
          ctx.ellipse(ox + 1.5, oy + 1.1, 2.6, 1.4, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#5c4028';
        ctx.beginPath();
        ctx.arc(ox, oy + 0.3, 2.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = snowy ? '#e8f1f8' : '#b59268';
        ctx.beginPath();
        ctx.arc(ox, oy - 0.5, 1.5, 0, Math.PI * 2);
        ctx.fill();
        if (!snowy) {
          ctx.fillStyle = '#4a7c32';
          ctx.beginPath();
          ctx.arc(ox - 1.2, oy + 0.4, 0.85, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Subtle winter frost-cap tinting hugging upper canopy silhouettes when winterBlend > 0.
 */
export function drawWinterFrostCap(ctx, sx, sy, hash, winterBlend) {
  if (!ctx || !(winterBlend > 0)) return;
  const wb = Math.max(0, Math.min(1, Number(winterBlend)));
  const hasMoveTo = typeof ctx.moveTo === 'function';
  ctx.save();
  try {
    ctx.fillStyle = `rgba(238, 246, 254, ${+(wb * 0.34).toFixed(3)})`;
    ctx.beginPath();
    // Overlapping upper-crown frost lobes hugging the canopy top silhouette
    const caps = [
      { dx: -4.2, dy: -11.5, r: 3.1 },
      { dx: 0.2, dy: -13.8, r: 3.8 },
      { dx: 4.4, dy: -11.8, r: 2.9 },
    ];
    for (let k = 0; k < caps.length; k++) {
      const c = caps[k];
      const cx = sx + c.dx + (((hash >>> (k * 3 + 2)) % 3) - 1);
      const cy = sy + c.dy + (((hash >>> (k * 3 + 4)) % 3) - 1);
      const r = c.r + ((hash >>> k) % 2) * 0.5;
      if (hasMoveTo) ctx.moveTo(cx + r, cy);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
    }
    ctx.fill();
  } finally {
    ctx.restore();
  }
}

export function drawObject(ctx, tile, x, y, sx, sy, industryById, waterAt, fieldIsField, nationOccupiedAt) {
  const b = tile.building;
  // vector house art (svg/buildingSvg.js): ordinary 1x1 town houses
  // houses and multi-tile footprints take precedence over the pack / procedural sprites.
  // Toyland keeps its own art; arctic / tropic tint the shared vector scene builders.
  const climate = toylandState.on ? null : arcticState.on ? 'arctic' : tropicState.on ? 'tropic' : null;
  if (b && b.type === 'house' && !toylandState.on && vectorHouseActive()) {
    const lv = Math.max(1, Math.min(5, b.level | 0));
    const v = Math.abs((b.variant ?? tileHash(x, y)) | 0) % 16;
    const snowy = climate === 'arctic' && tile.height >= arcticState.line - 1;
    if (b.size) {
      // one scene for the whole footprint, drawn once from the front-most part (last in the
      // diagonal depth order); every other part of the house draws nothing
      const [fx, fy] = b.size === '2x2' ? [b.ax + 1, b.ay + 1] : [b.ax + 1, b.ay];
      if (x !== fx || y !== fy) return null;
      const sp = vectorLargeHouseSprite(b.size, v, climate, snowy);
      if (sp) { blit(ctx, sp, sx, sy); return null; }
    } else if (b.lgId === undefined) {
      const sp = vectorHouseSprite(lv, v, climate, snowy);
      if (sp) { blit(ctx, sp, sx, sy); return null; }
    }
  }
  // vector industry art (svg/industrySvg.js): covers the temperate, extra-chain and tropic industry
  // types and takes precedence over the pack / procedural sprites; toyland and uncovered types fall
  // through to the existing renderer. The classic piece name is returned for the smoke emitters.
  if (b && b.type === 'industry' && industryById) {
    const ind = industryById(b.industryId);
    if (ind) {
      const dx = x - ind.x, dy = y - ind.y;
      const variant = (b.industryId | 0) + dx + dy;
      const r = (toylandState.on && vectorToylandIndustryTile(ind.typeId, dx, dy, ind.w || 1, variant))
        || vectorIndustryTile(ind.typeId, dx, dy, ind.w || 1, variant);
      if (r) { blit(ctx, r.sprite, sx, sy); return r.piece; }
    }
  }
  if (b && (b.type === 'house' || b.type === 'industry') && packActive()) {
    const r = drawOgfxBuilding(ctx, tile, x, y, sx, sy, industryById);
    if (r !== false) return r;
  }
  if (!b) {
    const nationOccupied = typeof nationOccupiedAt === 'function' ? !!nationOccupiedAt(x, y) : false;
    if (nationOccupied) return null;
    if (tile.object) { drawObjectTile(ctx, tile.object, x, y, sx, sy); return null; } // cmdObject.js objects
    if (tile.field !== undefined && !tile.rail && !tile.road) { // T29 farm field (opt-in farmFields)
      if ((groundSvgReady() || packActive()) && fieldIsField && drawOgfxField(ctx, x, y, sx, sy, fieldIsField)) return null;
      blit(ctx, fieldSprite(x + y), sx, sy);
      return null;
    }
    if (tile.deposit && tile.terrain !== 'water' && !tile.rail && !tile.road && !tile.building && tile.deposit.type !== 'timber') {
      drawDepositOutcrop(ctx, tile, x, y, sx, sy);
    }
    if ((tile.terrain === 'forest' || (tile.trees | 0) > 0) && !tile.rail && !tile.road && !tile.building) {
      const th = tileHash(x, y);
      const wb = arcticState.on ? 0 : normalizeWinterBlend(getWinterBlend());
      drawForestFloorUndergrowth(ctx, tile, x, y, sx, sy, th, wb);
      // tile.tree (lazy, planted with a chosen type) replaces only the species pick; absent = the original hash pick
      // vector trees (svg/treeSvg.js, default ON): same hash -> same slot layout/count, crisp SVG look
      if (!drawVectorTrees(ctx, x, y, th, sx, sy, tile.tree)) {
        if (!(packActive() && drawOgfxTrees(ctx, x, y, th, sx, sy, tile.tree))) {
          const i = (th % 6) * 2 + (tile.height >= 6 ? 1 : 0);
          blit(ctx, trees[i] || (trees[i] = treeCluster(i >> 1, (i & 1) === 1)), sx, sy);
        }
        if (wb > 0) drawWinterFrostCap(ctx, sx, sy, th, wb);
      }
    }
    return null;
  }
  switch (b.type) {
    case 'house':
      const lv = Math.max(1, Math.min(5, b.level | 0));
      const v = Math.abs((b.variant ?? tileHash(x, y)) | 0) % 16;
      const i = lv * 16 + v;
      blit(ctx, houses[i] || (houses[i] = houseSprite(lv, v)), sx, sy);
      return null;
    case 'industry': {
      const ind = industryById(b.industryId);
      const style = industryStyle(ind ? ind.typeId : '');
      let dx = 0, dy = 0, w = 1;
      if (ind) { dx = x - ind.x; dy = y - ind.y; w = ind.w || 1; }
      else if (typeof b.part === 'number') dx = b.part;
      const piece = industryPiece(style, dx, dy, w);
      blit(ctx, industryMemo(style, piece, (b.industryId | 0) + dx + dy), sx, sy);
      return piece;
    }
    case 'station':
      let vsp = null;
      if (b.kind === 'dock') {
        const wside = !waterAt ? 'S' : waterAt(0, 1) ? 'S' : waterAt(1, 0) ? 'E' : waterAt(0, -1) ? 'N' : waterAt(-1, 0) ? 'W' : 'S';
        const vd = vectorDockSprite(wside);
        if (vd) { blit(ctx, vd, sx, sy); return null; }
        if (packActive() && waterAt) { // quay faces the water side (OpenTTD FLAT_X for N/S water, FLAT_Y for E/W)
          const ns = waterAt(0, -1) || waterAt(0, 1);
          if (drawPackDock(ctx, sx, sy, ns ? 'x' : 'y')) return null;
        }
        blit(ctx, shipDockSprite(), sx, sy); return null;
      }
      if (b.kind === 'waypoint') { blit(ctx, b.road ? roadWaypointSprite() : waypointSprite(), sx, sy); return null; }
      if (b.kind === 'buoy') {
        const vb = vectorBuoySprite();
        if (vb) { blit(ctx, vb, sx, sy); return null; }
        if (packActive() && drawPackBuoy(ctx, sx, sy)) return null;
        blit(ctx, buoySprite(), sx, sy); return null;
      }
      if (b.kind === 'airport') {
        if (b.part === 'terminal' || b.part === 'tower' || b.part === 'hangar') {
          const isVerti = airportTypeId(b) === 'vertiport';
          const objPart = isVerti && b.part === 'terminal' ? 'verti_terminal'
            : isVerti && b.part === 'hangar' ? 'verti_hangar'
              : b.part;
          blit(ctx, airportObject(objPart, (x + y) | 0), sx, sy);
        }
        if (b.part === 'tower' || b.part === 'helipad' || b.part === 'vertipad') {
          drawAirportAnimOverlay(ctx, sx, sy, b.part, getLastFxFrame(), getLastEmissiveStrength() ?? 0);
        }
        return null;
      }
      if (b.kind === 'rail' && b.metro && tile.tunnel) {
        blit(ctx, metroEntranceSprite(b.axis === 'y' ? 'y' : 'x', b.color), sx, sy);
      }
      // vector station art (svg/stationSvg.js): canopies / station house and stop shelters.
      // Docks and buoys: svg/shipSvg.js above. Airports, waypoints and metro entrances stay on their classic sprites.
      else if (b.kind === 'rail' && (vsp = vectorRailStationSprite(tile, b, stationTint(b)))) blit(ctx, vsp, sx, sy);
      else if ((b.kind === 'bus' || b.kind === 'truck' || b.kind === 'tram') && (vsp = vectorStopSprite(b, stationTint(b)))) blit(ctx, vsp, sx, sy);
      else if (b.kind === 'rail' && b.style === 'brick' && packActive()) return null; // OpenGFX station building drawn by transport layer
      else if (b.kind === 'rail') blit(ctx, railStationCanopy(b.axis === 'y' ? 'y' : 'x', stationTint(b), b.style || null), sx, sy);
      else blit(ctx, roadStopSprite(b.kind === 'truck' ? 'truck' : b.kind === 'tram' ? 'tram' : 'bus', b.axis === 'y' ? 'y' : 'x', stationTint(b), b.style || null), sx, sy);
      return null;
    case 'hq': // T31: drawn once from the front tile (dx=dy=1); footprint centre sits half a tile up-screen
      if ((b.dx | 0) === 1 && (b.dy | 0) === 1) blit(ctx, hqSprite(b.level | 0), sx, sy - HALF_H);
      return null;
    case 'depot':
      if (b.kind === 'air') {
        const at = airportTypeId(b);
        if (at !== 'heliport') blit(ctx, airportObject(at === 'vertiport' ? 'verti_hangar' : 'hangar', (x + y) | 0), sx, sy);
        return null;
      }
      if (b.kind === 'ship') {
        const vdp = vectorShipDepotSprite(b.dir || 4);
        if (vdp) { blit(ctx, vdp, sx, sy); return null; }
        if (packActive() && drawPackShipDepot(ctx, b.dir || 4, sx, sy, waterAt)) return null;
        blit(ctx, shipDepotSprite(), sx, sy); return null;
      }
      {
        const dKind = b.kind === 'road' ? 'road' : 'rail';
        const dDir = b.dir || 4;
        const vdp = vectorDepotSprite(dKind, dDir);
        if (vdp) { blit(ctx, vdp, sx, sy); return null; }
        blit(ctx, depotSprite(dKind, dDir), sx, sy);
        return null;
      }
    default:
      return null;
  }
}

/**
 * Draw one vehicle segment.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{part:string,dir:number,cargoId:string,loaded:boolean,fill?:number}} seg
 * @param {number} sx
 * @param {number} sy
 * @param {boolean} [selected]
 */
/**
 * Resolve smooth ribbon pose and directional lane offset for a road vehicle segment (`bus`/`truck`/`trolley`).
 * Populates `_rx`, `_ry` (lane-shifted world coordinates for accurate iso depth sorting), `_dx`, `_dy`,
 * `_pang` (resolved heading), and `_lposed = true` so `drawSegment` skips redundant work.
 */
/**
 * Compute C1-continuous quadratic Bezier turn pose across a non-ribbon 90-degree road junction
 * or corner tile, eliminating 90-degree heading snaps and lateral lane teleports.
 */
function junctionTurnPose(map, seg, lOpt, isTram) {
  const v = seg._info;
  if (!map || !v || v.kind !== 'road' || v.state !== 'running') return null;
  if (seg.artic !== undefined && seg.artic > 0) return null;
  const path = v.path, pi = v.pathIndex;
  if (!path || pi < 0 || pi + 1 >= path.length) return null;
  const prog = v.progress || 0;
  let p0 = null, p1 = null, p2 = null, u = 0;
  if (prog > 0.5 && pi + 2 < path.length) {
    p0 = path[pi]; p1 = path[pi + 1]; p2 = path[pi + 2];
    u = prog - 0.5;
  } else if (prog < 0.5 && v.history && v.history.length > 1) {
    p0 = v.history[1]; p1 = path[pi]; p2 = path[pi + 1];
    u = 0.5 + prog;
  } else {
    return null;
  }
  if (!p0 || !p1 || !p2) return null;
  const ix = p1.x - p0.x, iy = p1.y - p0.y;
  const ox = p2.x - p1.x, oy = p2.y - p1.y;
  if ((Math.abs(ix) + Math.abs(iy)) !== 1 || (Math.abs(ox) + Math.abs(oy)) !== 1) return null;
  if (ix * ox + iy * oy !== 0) return null; // straight or U-turn, not a 90-degree turn
  if (poseCovered(map, 'road', p1.x, p1.y)) return null; // already smoothly posed by net ribbon
  const W = map.width, H = map.height;
  if (p1.x < 0 || p1.y < 0 || p1.x >= W || p1.y >= H) return null;
  const tJ = map.tiles[p1.y * W + p1.x];
  const tIn = (p0.x >= 0 && p0.y >= 0 && p0.x < W && p0.y < H) ? map.tiles[p0.y * W + p0.x] : tJ;
  const tOut = (p2.x >= 0 && p2.y >= 0 && p2.x < W && p2.y < H) ? map.tiles[p2.y * W + p2.x] : tJ;
  const kIn = isTram ? 0 : roadLaneOffset(tIn || tJ, lOpt);
  const kOut = isTram ? 0 : roadLaneOffset(tOut || tJ, lOpt);
  const ax = p1.x - 0.5 * ix - iy * kIn, ay = p1.y - 0.5 * iy + ix * kIn;
  const cx = p1.x + 0.5 * ox - oy * kOut, cy = p1.y + 0.5 * oy + ox * kOut;
  const bx = p1.x - iy * kIn - oy * kOut, by = p1.y + ix * kIn + ox * kOut;
  const om = 1 - u;
  const rx = om * om * ax + 2 * om * u * bx + u * u * cx;
  const ry = om * om * ay + 2 * om * u * by + u * u * cy;
  const tx = 2 * om * (bx - ax) + 2 * u * (cx - bx);
  const ty = 2 * om * (by - ay) + 2 * u * (cy - by);
  const ang = (tx * tx + ty * ty > 1e-9) ? Math.atan2(ty, tx) : angleFromBit(seg.dir);
  return { rx, ry, ang };
}

export function resolveRoadSegmentPose(map, seg) {
  if (seg._lposed) return seg;
  const v = seg._info;
  const isTram = !!(v && v.roadType === 'tram');
  const ctr = v && v.overtakeId !== undefined ? (v.overtakeCtr || 0) : 0;
  const rem = Math.max(0, OVERTAKE_TIMEOUT_TICKS - ctr);
  const otFrac = v && v.overtakeId !== undefined
    ? Math.min(1, ctr / OVERTAKE_EASE_TICKS, rem / OVERTAKE_EASE_TICKS)
    : 0;
  const laneSlot = v && Number.isInteger(v.lane) ? v.lane : 0;
  const baseOpt = { overtakeFrac: 0, sideSign: roadSideSign.value, laneSlot };
  const lOpt = { overtakeFrac: otFrac, sideSign: roadSideSign.value, laneSlot };

  const turn = junctionTurnPose(map, seg, lOpt, isTram);
  if (turn) {
    if (!isTram && map && seg.x !== undefined) {
      const tx = Math.round(turn.rx), ty = Math.round(turn.ry);
      const tile = tx >= 0 && ty >= 0 && tx < map.width && ty < map.height ? map.tiles[ty * map.width + tx] : null;
      smoothRoadLaneOffset(map, seg, seg.x, seg.y, roadLaneOffset(tile, baseOpt));
    }
    seg._rx = turn.rx;
    seg._ry = turn.ry;
    seg._dx = turn.rx - seg.x;
    seg._dy = turn.ry - seg.y;
    seg._pang = turn.ang;
    seg._lposed = true;
    return seg;
  }

  let px = seg.x, py = seg.y;
  const bitAng = angleFromBit(seg.dir);
  let ang = seg.ang !== undefined ? seg.ang : bitAng;
  if (!seg._posed && map && seg.x !== undefined && poseCovered(map, 'road', seg.x, seg.y)) {
    const p = smoothPose(map, 'road', seg.x, seg.y, ang);
    if (p) {
      const w = p.w !== undefined ? p.w : 1;
      px = seg.x + (p.x - seg.x) * w;
      py = seg.y + (p.y - seg.y) * w;
      let da = p.angle - bitAng;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      ang = bitAng + da * w;
    }
  }
  const tx = px !== undefined ? Math.round(px) : -1;
  const ty = py !== undefined ? Math.round(py) : -1;
  const W = map ? map.width : 0, H = map ? map.height : 0;
  const tile = map && tx >= 0 && ty >= 0 && tx < W && ty < H ? map.tiles[ty * W + tx] : null;
  let targetBaseK = isTram ? 0 : roadLaneOffset(tile, baseOpt);
  if (!isTram && tile && map) {
    // Smoothly interpolate lateral offset across differing adjacent road widths (e.g., 4-lane avenue <-> 2-lane junction)
    const cx = Math.cos(ang), sy = Math.sin(ang);
    const sAlong = (px - tx) * cx + (py - ty) * sy;
    if (Math.abs(sAlong) > 0.30) {
      const nx = Math.round(px + (sAlong > 0 ? 0.5 : -0.5) * cx);
      const ny = Math.round(py + (sAlong > 0 ? 0.5 : -0.5) * sy);
      if ((nx !== tx || ny !== ty) && nx >= 0 && ny >= 0 && nx < W && ny < H) {
        const nt = map.tiles[ny * W + nx];
        if (nt && nt.road) {
          const k2 = roadLaneOffset(nt, baseOpt);
          if (Math.abs(k2 - targetBaseK) > 1e-4) targetBaseK += (k2 - targetBaseK) * Math.min(0.5, (Math.abs(sAlong) - 0.30) * 2.5);
        }
      }
    }
  }
  let k = 0;
  if (!isTram) {
    const smoothed = smoothRoadLaneOffset(map, seg, px, py, targetBaseK);
    const smoothBaseK = smoothed.k;
    if (otFrac > 0) {
      const passK = roadLaneOffset(tile, { overtakeFrac: 1, sideSign: roadSideSign.value, laneSlot });
      k = smoothBaseK + (passK - smoothBaseK) * otFrac;
    } else {
      k = smoothBaseK;
    }
    if (v && (v.speed || 0) > 0.005 && Math.abs(smoothed.deltaK) > 0.0015) {
      ang += Math.max(-0.18, Math.min(0.18, smoothed.deltaK * 3.0));
    }
  }
  const ldx = -Math.sin(ang) * k, ldy = Math.cos(ang) * k;
  seg._rx = px + ldx;
  seg._ry = py + ldy;
  seg._dx = (px - seg.x) + ldx;
  seg._dy = (py - seg.y) + ldy;
  seg._pang = ang;
  seg._lposed = true;
  return seg;
}

/**
 * Draw a crisp procedural colored service truck for active technicalServices trips.
 * Roles: snowplow (amber + front blade), garbage (green compactor), firetruck (red + flashing lightbar),
 * water_tanker / sewage_tanker (sky-blue tank).
 */
function drawServiceTripSprite(ctx, sx, sy, trip, frame) {
  const role = (trip && trip.role) || 'snowplow';
  const dir = (trip && trip.dir) || 4;
  const flip = dir === 8 || dir === 1;
  const reduceMotion = isReduceMotion();
  const flash = reduceMotion ? true : (((Math.floor((frame || 0) / 6)) & 1) === 0);

  ctx.save();
  ctx.translate(sx, sy);
  if (flip) ctx.scale(-1, 1);

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath();
  ctx.ellipse(0, 3, 10.5, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Chassis & wheels
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-8, -1, 16, 3.2);
  ctx.beginPath();
  ctx.arc(-5.5, 1.8, 2.1, 0, Math.PI * 2);
  ctx.arc(5.5, 1.8, 2.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.arc(-5.5, 1.8, 0.8, 0, Math.PI * 2);
  ctx.arc(5.5, 1.8, 0.8, 0, Math.PI * 2);
  ctx.fill();

  if (role === 'snowplow') {
    // Amber municipal plow truck + angled front plow blade
    ctx.fillStyle = '#d97706';
    ctx.fillRect(-8.5, -7.5, 10.5, 6.5);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(1.5, -10.5, 6, 9.5);
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(3.2, -9.2, 3.5, 3.2);
    // Front angled plow blade
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(8, -6.5);
    ctx.lineTo(12.2, -4.5);
    ctx.lineTo(11.6, 2.2);
    ctx.lineTo(7.8, 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(11.4, 2.2);
    ctx.lineTo(12.6, 2.2);
    ctx.stroke();
    // Amber strobe beacon (steady static indicator under reduceMotion)
    ctx.fillStyle = reduceMotion ? '#f59e0b' : (flash ? '#fef08a' : '#b45309');
    ctx.beginPath();
    ctx.arc(4.2, -11.8, reduceMotion ? 1.7 : (flash ? 2.1 : 1.4), 0, Math.PI * 2);
    ctx.fill();
  } else if (role === 'garbage') {
    // Green municipal compactor truck
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(-9.5, -9.5, 11.5, 8.5);
    ctx.fillStyle = '#15803d';
    ctx.fillRect(-9.5, -6, 11.5, 2);
    ctx.strokeStyle = '#dcfce7';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-8.5, -7.5);
    ctx.lineTo(1, -7.5);
    ctx.stroke();
    // Cab
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(2, -10, 5.8, 9);
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(2, -4.5, 5.8, 3.5);
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(3.6, -8.8, 3.4, 3.2);
  } else if (role === 'firetruck') {
    // Red fire engine with white stripe, rooftop ladder, and flashing red/blue lightbar
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-9.5, -8.5, 17.5, 7.5);
    ctx.fillRect(1.5, -10.5, 6.5, 9.5);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-9.5, -4.8, 17.5, 1.6);
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(3.5, -9.2, 3.8, 3.2);
    // Silver rooftop ladder
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-8.5, -9.8);
    ctx.lineTo(1.2, -9.8);
    ctx.stroke();
    // Flashing red/blue lightbar (steady static lightbar under reduceMotion)
    ctx.fillStyle = reduceMotion ? '#ef4444' : (flash ? '#ef4444' : '#38bdf8');
    ctx.fillRect(2.6, -12.3, 2.2, 1.8);
    ctx.fillStyle = reduceMotion ? '#38bdf8' : (flash ? '#38bdf8' : '#ef4444');
    ctx.fillRect(4.8, -12.3, 2.2, 1.8);
    if (!reduceMotion) {
      if (flash) {
        ctx.strokeStyle = 'rgba(239,68,68,0.65)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(3.7, -11.4, 4.2, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(56,189,248,0.65)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(5.9, -11.4, 4.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  } else if (role === 'water_tanker' || role === 'sewage_tanker') {
    // Sky-blue cylindrical water/sewage tanker
    const isSewage = role === 'sewage_tanker';
    ctx.fillStyle = isSewage ? '#0284c7' : '#38bdf8';
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(-3.8, -6.2, 6.2, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Tank bands & top hatch
    ctx.strokeStyle = isSewage ? '#cbd5e1' : '#e0f2fe';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-6, -9.6); ctx.lineTo(-6, -2.8);
    ctx.moveTo(-1.8, -9.6); ctx.lineTo(-1.8, -2.8);
    ctx.stroke();
    ctx.fillStyle = '#0369a1';
    ctx.fillRect(-5, -10.8, 2.4, 1.4);
    // Cab
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(2.2, -10, 5.5, 9);
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(3.7, -8.8, 3.2, 3.2);
  } else {
    // Generic municipal service truck fallback
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-8, -8, 15.5, 7);
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(3.2, -7.2, 3.2, 2.8);
  }

  ctx.restore();
}

/**
 * Draw a high-contrast dark-backed dual-stroke selection halo under a selected vehicle or ship.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx
 * @param {number} sy
 * @param {number} [rx=14]
 * @param {number} [ry=7]
 */
export function drawSelectionHalo(ctx, sx, sy, rx = 14, ry = 7) {
  if (!ctx) return;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(20, 19, 17, 0.82)';
  ctx.lineWidth = 3.8;
  ctx.stroke();
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.7;
  ctx.stroke();
  ctx.restore();
}

/**
 * Compute calm deterministic road-vehicle kinetic offsets (render-only, deterministic, no RNG).
 * Zeroed completely when `reduceMotion` is true.
 *   - Subtle ICE idle thrum (±0.16px, skipped for EVs and trams).
 *   - 0.35px forward nose-dip during deceleration.
 *
 * @param {any} v vehicle state
 * @param {any} seg segment record
 * @param {number} frame render frame counter
 * @param {boolean} decelerating
 * @param {boolean} [reduceMotion=false]
 * @returns {{dx:number, dy:number, thrumDy:number, dipDy:number, isEvOrTram:boolean}}
 */
export function computeRoadVehicleMotion(v, seg, frame, decelerating = false, reduceMotion = false) {
  const part = seg && seg.part;
  const modelId = String((v && v.modelId) || '');
  const isEvOrTram = Boolean(
    part === 'tram'
    || part === 'trolley'
    || (v && (v.roadType === 'tram' || v.electric || v.traction === 'electric'))
    || /(ev|elec|e_bus|e_truck|trolley|hyper|autonomous|cyber|drone)|e_bus|e_truck|electric|ev_/i.test(modelId)
  );
  if (reduceMotion) {
    return { dx: 0, dy: 0, thrumDy: 0, dipDy: 0, isEvOrTram };
  }
  const f = Number.isFinite(Number(frame)) ? Number(frame) : 0;
  const vid = Number(v && v.id) || 0;
  const broken = Boolean(v && v.state === 'broken');
  const thrumDy = (isEvOrTram || broken) ? 0 : Math.sin(f * 0.95 + vid * 2.1) * 0.16;
  const dipDy = decelerating ? 0.35 : 0;
  return { dx: 0, dy: thrumDy + dipDy, thrumDy, dipDy, isEvOrTram };
}

export function drawSegment(ctx, seg, sx, sy, selected) {
  const origSeg = seg;
  origSeg._headlight = null;
  const fill = seg.fill !== undefined ? seg.fill : seg.loaded ? 1 : 0;
  const map = getPoseMap();
  if (seg._dispatchConstruction) {
    if (!seg._lposed && map && seg.x !== undefined) resolveRoadSegmentPose(map, seg);
    if (seg._dx !== undefined && seg._dy !== undefined) {
      sx += (seg._dx - seg._dy) * HALF_W;
      sy += (seg._dx + seg._dy) * HALF_H;
    }
    drawConstructionVehicle(ctx, sx, sy, seg._dispatchConstruction);
    return;
  }
  if (seg._serviceTrip) {
    if (!seg._lposed && map && seg.x !== undefined) resolveRoadSegmentPose(map, seg);
    if (seg._dx !== undefined && seg._dy !== undefined) {
      sx += (seg._dx - seg._dy) * HALF_W;
      sy += (seg._dx + seg._dy) * HALF_H;
    }
    const frame = seg._frame !== undefined ? seg._frame : getLastFxFrame();
    drawServiceTripSprite(ctx, sx, sy, seg._serviceTrip, frame);
    return;
  }
  const kind = seg.part === 'loco' || seg.part === 'wagon' ? 'rail' : 'road';
  if (seg.part === 'ship') { // ships: vector art, else OpenGFX ship sprites when the pack is active, else procedural hull
    const frame = seg._frame !== undefined ? seg._frame : getLastFxFrame();
    const rawEm = seg._emissiveStrength !== undefined ? Number(seg._emissiveStrength) : getLastEmissiveStrength();
    const shipEmissive = (rawEm !== null && Number.isFinite(rawEm)) ? Math.max(0, Math.min(1, rawEm)) : 0;
    const shipMotion = computeShipMotion(seg._info, seg, frame, isReduceMotion());
    drawShipAnimOverlay(ctx, sx, sy, seg, shipMotion, frame, shipEmissive, 'under');
    if (selected) drawSelectionHalo(ctx, sx, sy, 18, 9);
    // player ships: group/type colour (seg._gc) else the chosen company colour (palette.js); rivals keep the hull colours
    const shipCol = seg._gc || (seg._info && seg._info.ownerId == null ? playerVehicleColour() || undefined : undefined);
    const vsh = vectorShipSprite(seg._info ? seg._info.modelId : '', seg.dir, shipCol, seg.ang);
    const drawHull = (hx, hy) => {
      if (vsh) { blit(ctx, vsh, hx, hy); return; }
      if (packActive() && drawPackShipSegment(ctx, seg, hx, hy)) return;
      const ms = shipSegmentSprite(seg._info ? seg._info.modelId : '', seg.dir, shipCol);
      blit(ctx, ms, hx, hy);
    };
    if (shipMotion.heaveDy !== 0 || shipMotion.rollRad !== 0) {
      ctx.save();
      ctx.translate(sx, sy + shipMotion.heaveDy);
      if (shipMotion.rollRad) ctx.rotate(shipMotion.rollRad);
      drawHull(0, 0);
      ctx.restore();
    } else {
      drawHull(sx, sy);
    }
    drawShipAnimOverlay(ctx, sx, sy + shipMotion.heaveDy, seg, shipMotion, frame, shipEmissive, 'over');
    return;
  }
  if (seg.part === 'bus' || seg.part === 'truck' || seg.part === 'trolley') {
    if (!seg._lposed) resolveRoadSegmentPose(map, seg);
    sx += (seg._dx - seg._dy) * HALF_W;
    sy += (seg._dx + seg._dy) * HALF_H;
    if (seg._pang !== seg.ang) seg = { ...seg, ang: seg._pang };
  } else if (!seg._posed && map && seg.x !== undefined && poseCovered(map, kind, seg.x, seg.y)) {
    // smooth ribbon pose: shift the sprite onto the centreline and use its tangent heading
    const p = smoothPose(map, kind, seg.x, seg.y, angleFromBit(seg.dir));
    if (p) {
      const dx = p.x - seg.x, dy = p.y - seg.y;
      sx += (dx - dy) * HALF_W; sy += (dx + dy) * HALF_H;
      let curv = seg._curv || 0;
      if (kind === 'rail' && p.edge >= 0) {
        const probe = poseAtArc(map, kind, p.edge, p.s, 1);
        const fSign = probe && Math.cos(p.angle - probe.angle) < 0 ? -1 : 1;
        curv = curvatureAtArc(map, kind, p.edge, p.s, fSign);
      }
      seg = { ...seg, ang: p.angle, _curv: curv };
    }
  }
  // vector art wins over the OpenGFX pack (same precedence as roads / houses / trees); the pack and the
  // procedural sprite stay as the classic fallback when Path2D is missing or vehicleStyle is 'classic'
  const vs = vectorVehicleSprite(seg.part, seg.dir, seg.cargoId, fill, seg._info, seg._gc, seg.artic, seg.ang);
  const s = vs || vehicleSprite(seg.part, seg.dir, seg.cargoId, fill, seg._info, seg._gc);
  if (selected) {
    drawSelectionHalo(ctx, sx, sy, 14, 7);
  }
  const isVehicleLightPart = HEADLIGHT_PARTS.has(seg.part) && (!seg.artic || seg.artic === 0);
  let lightBasis = null;
  let decelerating = false;
  let emissive = null;
  if (isVehicleLightPart && seg._info) {
    const v = seg._info;
    const speed = Number(v.speed) || 0;
    if (v.id !== undefined) {
      const prevSpeed = lastVehicleSpeeds.get(v.id);
      if (prevSpeed !== undefined && speed < prevSpeed - 0.015 && prevSpeed > 0.04) {
        decelerating = true;
      }
      if (lastVehicleSpeeds.size > 2000) lastVehicleSpeeds.clear();
      lastVehicleSpeeds.set(v.id, speed);
    }
    const rawEmissive = seg._emissiveStrength !== undefined
      ? Number(seg._emissiveStrength)
      : getLastEmissiveStrength();
    emissive = (rawEmissive !== null && Number.isFinite(rawEmissive))
      ? Math.max(0, Math.min(1, rawEmissive))
      : null;

    const a = seg.ang !== undefined ? seg.ang : angleFromBit(seg.dir);
    const fx = Math.cos(a), fy = Math.sin(a);
    const isoX = (fx - fy) * HALF_W, isoY = (fx + fy) * HALF_H;
    const len = Math.hypot(isoX, isoY) || 1;
    const ux = isoX / len, uy = isoY / len;
    lightBasis = { ux, uy, nx: -uy, ny: ux };
    if (origSeg._run && speed > 0) {
      const isTrain = seg.part === 'loco' || seg.part === 'railcar';
      const isMaglev = seg.part === 'loco' && Boolean(v.modelId && /maglev/i.test(v.modelId));
      origSeg._headlight = { sx, sy, ux, uy, isTrain, isMaglev };
    }
  }

  const isRailSeg = seg.part === 'loco' || seg.part === 'wagon' || seg.part === 'railcar';
  const isRoadAnimSeg = seg.part === 'bus' || seg.part === 'truck' || seg.part === 'tram' || seg.part === 'trolley';
  const frame = seg._frame !== undefined ? seg._frame : getLastFxFrame();
  const rm = isReduceMotion();
  const trainMotion = isRailSeg && seg._info
    ? computeTrainMotion(seg._info, seg, frame, rm)
    : null;
  const roadMotion = isRoadAnimSeg && seg._info
    ? computeRoadVehicleMotion(seg._info, seg, frame, decelerating, rm)
    : null;
  const mx = trainMotion ? trainMotion.dx : (roadMotion ? roadMotion.dx : 0);
  const my = trainMotion ? (trainMotion.dy + trainMotion.hoverDy) : (roadMotion ? roadMotion.dy : 0);
  const bankRad = trainMotion ? trainMotion.bankRad : 0;

  // Grounded SE-offset contact shadow on rail/maglev BEFORE vertical hover/sway translation
  if (isRailSeg) {
    drawRailContactShadow(ctx, sx, sy, seg, trainMotion);
  }

  if (origSeg._headlight && trainMotion) {
    origSeg._headlight.sx = sx + mx;
    origSeg._headlight.sy = sy + my;
    origSeg._headlight.isMaglev = trainMotion.isMaglev;
    origSeg._headlight.traction = trainMotion.traction;
  }

  if (mx !== 0 || my !== 0 || bankRad !== 0) {
    ctx.save();
    ctx.translate(sx + mx, sy + my);
    if (bankRad) ctx.rotate(bankRad);
    if (vs || !(packActive() && drawPackSegment(ctx, seg, 0, 0, fill))) blit(ctx, s, 0, 0);
    ctx.restore();
  } else {
    if (vs || !(packActive() && drawPackSegment(ctx, seg, sx, sy, fill))) blit(ctx, s, sx, sy);
  }

  // Calm 1.25 Hz warm-amber (#f59e0b) boarding blinkers (loading) & dual-side hazard flashers (broken)
  if (
    lightBasis
    && seg._info
    && (seg.part === 'bus' || seg.part === 'truck' || seg.part === 'tram')
    && (!seg.artic || seg.artic === 0)
  ) {
    const v = seg._info;
    const isBoarding = v.state === 'loading';
    const isBroken = v.state === 'broken';
    if (isBoarding || isBroken) {
      // 1.25 Hz at 60 fps = 48-frame period (24 frames on, 24 frames off); steady under reduceMotion
      const blinkOn = rm ? true : (((Math.floor(frame / 24)) & 1) === 0);
      if (blinkOn) {
        const curbSide = roadSideSign.value >= 0 ? 1 : -1;
        const sides = isBroken ? [-1, 1] : [curbSide];
        const foreDist = 4.8;
        const rearDist = -4.6;
        const sep = 2.0;
        ctx.save();
        ctx.fillStyle = '#f59e0b';
        for (const side of sides) {
          for (const along of [foreDist, rearDist]) {
            const bx = sx + mx + lightBasis.ux * along + lightBasis.nx * sep * side;
            const by = sy + my + lightBasis.uy * along + lightBasis.ny * sep * side - 1.4;
            if (typeof ctx.arc === 'function') {
              ctx.beginPath();
              ctx.arc(bx, by, 1.15, 0, Math.PI * 2);
              ctx.fill();
            } else if (typeof ctx.fillRect === 'function') {
              ctx.fillRect(bx - 1.15, by - 1.15, 2.3, 2.3);
            }
          }
        }
        ctx.restore();
      }
    }
  }

  if (trainMotion && (seg.part === 'loco' || seg.part === 'railcar') && (!seg.artic || seg.artic === 0)) {
    let elecActive = false;
    if (map && seg.x !== undefined && seg.y !== undefined) {
      const tx = Math.round(seg.x), ty = Math.round(seg.y);
      if (tx >= 0 && ty >= 0 && tx < map.width && ty < map.height) {
        const t = map.tiles[ty * map.width + tx];
        elecActive = Boolean(t && t.elec);
      }
    }
    drawLocomotiveAnimOverlay(ctx, sx + mx, sy + my, seg, trainMotion, frame, elecActive, isReduceMotion());
  }
  // Subtle micro brake lights tucked at the rear bumper only when braking/stopped at night
  if (lightBasis && seg._info && (seg._run || seg._info.state === 'running' || seg._info.state === 'loading')) {
    const v = seg._info;
    const speed = Number(v.speed) || 0;
    const isBraking = speed <= 0.01 || Boolean(v.braking) || v.blockedBy != null || decelerating;
    if (isBraking && emissive !== null && emissive > 0.35) {
      const isRail = seg.part === 'loco' || seg.part === 'railcar';
      const rearDist = isRail ? 7 : 5;
      const sep = isRail ? 2.0 : 1.7;
      const rx = sx - lightBasis.ux * rearDist;
      const ry = sy - lightBasis.uy * rearDist - 1.5;
      const alpha = Math.min(0.35, 0.35 * emissive);
      ctx.save();
      ctx.fillStyle = `rgba(239, 68, 68, ${alpha.toFixed(3)})`;
      for (const side of [-1, 1]) {
        const lx = rx + lightBasis.nx * sep * side;
        const ly = ry + lightBasis.ny * sep * side;
        ctx.beginPath();
        ctx.arc(lx, ly, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

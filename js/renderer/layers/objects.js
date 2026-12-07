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
import { airportObject } from '../sprites/airport.js';
import { airportTypeId } from '../../simulation/airportTypes.js';
import { hqSprite } from '../sprites/hq.js';
import { vehicleSprite } from '../sprites/vehicles.js';
import { playerVehicleColour } from '../palette.js';
import { waypointSprite, roadWaypointSprite } from '../sprites/waypoint.js';
import { shipDockSprite, buoySprite, shipDepotSprite, shipSegmentSprite } from '../sprites/ships.js';
import { vectorShipSprite, vectorDockSprite, vectorShipDepotSprite, vectorBuoySprite } from '../svg/vehicles/shipSvg.js';
import { drawPackSegment } from '../pack/vehicles.js';
import { drawPackShipSegment, drawPackDock, drawPackShipDepot, drawPackBuoy } from '../pack/ships.js';
import { getPoseMap, smoothPose, angleFromBit, poseCovered } from '../net/pose.js';
import { HALF_W, HALF_H } from '../iso.js';
import { roadLaneOffset, roadSideSign } from '../../config/roadSide.js';
import { OVERTAKE_TIMEOUT_TICKS } from '../../simulation/roadOvertake.js';
import { NATION_BUILDING_BY_ID } from '../../simulation/nationConstruction.js';

/** Ticks to ease the overtaking lane shift in and out (render only). */
const OVERTAKE_EASE_TICKS = 4;
const HEADLIGHT_PARTS = new Set(['loco', 'railcar', 'bus', 'truck', 'tram', 'trolley']);
const lastVehicleSpeeds = new Map();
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
import { vectorVehicleSprite } from '../svg/vehicles/vehicleSvg.js';
import { vectorIndustryTile } from '../svg/buildings/industrySvg.js';
import { vectorToylandIndustryTile } from '../svg/buildings/toylandIndustrySvg.js';
import { vectorRailStationSprite, vectorStopSprite } from '../svg/infrastructure/stationSvg.js';
import { drawObjectTile } from '../pack/objects2.js';
import { getLastEmissiveStrength } from './colorGradePass.js';

/** Array memos for the hottest sprites (avoid string keys per tile per frame). */
const houses = new Array(5 * 16);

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
function drawDepositOutcrop(ctx, tile, x, y, sx, sy) {
  const dep = tile.deposit;
  if (!dep || !dep.type || dep.type === 'timber') return;

  const richness = Number.isFinite(dep.richness) ? dep.richness : 50;
  const clamped = Math.max(20, Math.min(100, richness));
  const scale = 0.72 + (clamped / 100) * 0.56; // 0.83 .. 1.28
  const count = clamped >= 75 ? 4 : clamped >= 45 ? 3 : 2;
  const h0 = tileHash(x, y) >>> 0;

  ctx.save();

  if (dep.type === 'oil') {
    for (let i = 0; i < count; i++) {
      const hi = (h0 + i * 7919) >>> 0;
      const ox = ((hi & 31) - 15) * 0.85;
      const oy = (((hi >> 5) & 15) - 7) * 0.65;
      const rx = (4.2 + ((hi >> 9) & 3) * 0.9) * scale;
      const ry = rx * 0.52;
      const px = sx + ox;
      const py = sy + oy;

      ctx.globalAlpha = 0.88;
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.globalAlpha = 0.55;
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.ellipse(px - rx * 0.25, py - ry * 0.25, rx * 0.38, ry * 0.28, 0, 0, Math.PI * 2);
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

export function drawObject(ctx, tile, x, y, sx, sy, industryById, waterAt, fieldIsField, nationOccupiedAt) {
  const b = tile.building;
  // vector house art (svg/buildingSvg.js): ordinary 1x1 town houses
  // houses and multi-tile footprints take precedence over the pack / procedural sprites.
  // Toyland keeps its own art; arctic / tropic tint the shared vector scene builders.
  const climate = toylandState.on ? null : arcticState.on ? 'arctic' : tropicState.on ? 'tropic' : null;
  if (b && b.type === 'house' && !toylandState.on && vectorHouseActive()) {
    const lv = Math.max(1, Math.min(4, b.level | 0));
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
      const r = vectorIndustryTile(ind.typeId, dx, dy, ind.w || 1, (b.industryId | 0) + dx + dy);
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
      if (packActive() && fieldIsField && drawOgfxField(ctx, x, y, sx, sy, fieldIsField)) return null; // T-IA OpenGFX field + fences
      blit(ctx, fieldSprite(x + y), sx, sy);
      return null;
    }
    if (tile.deposit && tile.terrain !== 'water' && !tile.rail && !tile.road && !tile.building && tile.deposit.type !== 'timber') {
      drawDepositOutcrop(ctx, tile, x, y, sx, sy);
    }
    if ((tile.terrain === 'forest' || (tile.trees | 0) > 0) && !tile.rail && !tile.road && !tile.building) {
      // tile.tree (lazy, planted with a chosen type) replaces only the species pick; absent = the original hash pick
      // vector trees (svg/treeSvg.js, default ON): same hash -> same slot layout/count, crisp SVG look
      if (drawVectorTrees(ctx, x, y, tileHash(x, y), sx, sy, tile.tree)) return null;
      if (packActive() && drawOgfxTrees(ctx, x, y, tileHash(x, y), sx, sy, tile.tree)) return null;
      const i = (tileHash(x, y) % 6) * 2 + (tile.height >= 6 ? 1 : 0);
      blit(ctx, trees[i] || (trees[i] = treeCluster(i >> 1, (i & 1) === 1)), sx, sy);
    }
    return null;
  }
  switch (b.type) {
    case 'house':
      const lv = Math.max(1, Math.min(4, b.level | 0));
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
        if (b.part === 'terminal' || b.part === 'tower' || b.part === 'hangar') blit(ctx, airportObject(b.part, (x + y) | 0), sx, sy);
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
      if (b.kind === 'air') { if (airportTypeId(b) !== 'heliport') blit(ctx, airportObject('hangar', (x + y) | 0), sx, sy); return null; }
      if (b.kind === 'ship') {
        const vdp = vectorShipDepotSprite(b.dir || 4);
        if (vdp) { blit(ctx, vdp, sx, sy); return null; }
        if (packActive() && drawPackShipDepot(ctx, b.dir || 4, sx, sy, waterAt)) return null;
        blit(ctx, shipDepotSprite(), sx, sy); return null;
      }
      blit(ctx, depotSprite(b.kind === 'road' ? 'road' : 'rail', b.dir || 4), sx, sy);
      return null;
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
  const lOpt = { overtakeFrac: otFrac, sideSign: roadSideSign.value, laneSlot };

  const turn = junctionTurnPose(map, seg, lOpt, isTram);
  if (turn) {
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
  if (map && seg.x !== undefined && poseCovered(map, 'road', seg.x, seg.y)) {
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
  let k = isTram ? 0 : roadLaneOffset(tile, lOpt);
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
          const k2 = roadLaneOffset(nt, lOpt);
          if (Math.abs(k2 - k) > 1e-4) k += (k2 - k) * Math.min(0.5, (Math.abs(sAlong) - 0.30) * 2.5);
        }
      }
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

export function drawSegment(ctx, seg, sx, sy, selected) {
  const fill = seg.fill !== undefined ? seg.fill : seg.loaded ? 1 : 0;
  const map = getPoseMap();
  const kind = seg.part === 'loco' || seg.part === 'wagon' ? 'rail' : 'road';
  if (seg.part === 'ship') { // ships: vector art, else OpenGFX ship sprites when the pack is active, else procedural hull
    // player ships: group/type colour (seg._gc) else the chosen company colour (palette.js); rivals keep the hull colours
    const shipCol = seg._gc || (seg._info && seg._info.ownerId == null ? playerVehicleColour() || undefined : undefined);
    const vsh = vectorShipSprite(seg._info ? seg._info.modelId : '', seg.dir, shipCol, seg.ang);
    if (vsh) { blit(ctx, vsh, sx, sy); return; }
    if (packActive() && drawPackShipSegment(ctx, seg, sx, sy)) return;
    const ms = shipSegmentSprite(seg._info ? seg._info.modelId : '', seg.dir, shipCol);
    blit(ctx, ms, sx, sy);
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
      seg = { ...seg, ang: p.angle };
    }
  }
  // vector art wins over the OpenGFX pack (same precedence as roads / houses / trees); the pack and the
  // procedural sprite stay as the classic fallback when Path2D is missing or vehicleStyle is 'classic'
  const vs = vectorVehicleSprite(seg.part, seg.dir, seg.cargoId, fill, seg._info, seg._gc, seg.artic, seg.ang);
  const s = vs || vehicleSprite(seg.part, seg.dir, seg.cargoId, fill, seg._info, seg._gc);
  if (selected) {
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(sx, sy, 14, 7, 0, 0, Math.PI * 2);
    ctx.stroke();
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

    // Soft fading forward headlight beam (dusk/night only, iso-projected along heading)
    if (seg._run && speed > 0 && emissive !== null && emissive > 0.15) {
      const isRail = seg.part === 'loco' || seg.part === 'railcar';
      const isLoco = seg.part === 'loco';
      const coneAlpha = isLoco ? 0.22 * emissive : 0.18 * emissive;
      if (coneAlpha > 0.01) {
        const ox = sx + ux * (isRail ? 9 : 6);
        const oy = sy + uy * (isRail ? 9 : 6) - (isRail ? 3 : 2);
        const reach = isRail ? 20 : 14;
        const spread = isRail ? 5.5 : 4.2;
        const ex = ox + ux * reach, ey = oy + uy * reach;
        const isMaglev = isLoco && v.modelId && /maglev/i.test(v.modelId);
        const rgbStr = isMaglev ? '56, 189, 248' : '255, 240, 196';
        ctx.save();
        if (typeof ctx.createLinearGradient === 'function') {
          const grad = ctx.createLinearGradient(ox, oy, ex, ey);
          grad.addColorStop(0, `rgba(${rgbStr}, ${coneAlpha.toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(${rgbStr}, ${(coneAlpha * 0.35).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${rgbStr}, 0)`);
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = `rgba(${rgbStr}, ${(coneAlpha * 0.55).toFixed(3)})`;
        }
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ex + lightBasis.nx * spread, ey + lightBasis.ny * spread);
        ctx.lineTo(ex - lightBasis.nx * spread, ey - lightBasis.ny * spread);
        ctx.closePath();
        ctx.fill();
        if (isMaglev) {
          ctx.fillStyle = `rgba(56, 189, 248, ${(0.22 * emissive).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(sx, sy + 1, 12, 5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }
  if (vs || !(packActive() && drawPackSegment(ctx, seg, sx, sy, fill))) blit(ctx, s, sx, sy);
  // Subtle micro brake lights tucked at the rear bumper only when braking/stopped at night
  if (lightBasis && seg._info && (seg._run || seg._info.state === 'running' || seg._info.state === 'loading')) {
    const v = seg._info;
    const speed = Number(v.speed) || 0;
    const isBraking = speed <= 0.01 || Boolean(v.braking) || v.blockedBy != null || decelerating;
    if (isBraking && emissive !== null && emissive > 0.25) {
      const isRail = seg.part === 'loco' || seg.part === 'railcar';
      const rearDist = isRail ? 7 : 5;
      const sep = isRail ? 2.0 : 1.7;
      const rx = sx - lightBasis.ux * rearDist;
      const ry = sy - lightBasis.uy * rearDist - 1.5;
      const alpha = Math.min(0.45, 0.45 * emissive);
      ctx.save();
      ctx.fillStyle = `rgba(239, 68, 68, ${alpha.toFixed(3)})`;
      for (const side of [-1, 1]) {
        const lx = rx + lightBasis.nx * sep * side;
        const ly = ry + lightBasis.ny * sep * side;
        ctx.beginPath();
        ctx.arc(lx, ly, 1.0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

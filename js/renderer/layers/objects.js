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

/** Ticks to ease the overtaking lane shift in (render only). */
const OVERTAKE_EASE_TICKS = 4;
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
export function drawObject(ctx, tile, x, y, sx, sy, industryById, waterAt, fieldIsField) {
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
  if (!b && tile.object) { drawObjectTile(ctx, tile.object, x, y, sx, sy); return null; } // cmdObject.js objects
  if (!b) {
    if (tile.field !== undefined && !tile.rail && !tile.road) { // T29 farm field (opt-in farmFields)
      if (packActive() && fieldIsField && drawOgfxField(ctx, x, y, sx, sy, fieldIsField)) return null; // T-IA OpenGFX field + fences
      blit(ctx, fieldSprite(x + y), sx, sy);
      return null;
    }
    if (tile.terrain === 'forest' && !tile.rail && !tile.road) {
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
export function resolveRoadSegmentPose(map, seg) {
  if (seg._lposed) return seg;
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
  const otFrac = seg._info && seg._info.overtakeId !== undefined
    ? Math.min(1, (seg._info.overtakeCtr || 0) / OVERTAKE_EASE_TICKS)
    : 0;
  const laneSlot = seg._info && Number.isInteger(seg._info.lane) ? seg._info.lane : 0;
  const lOpt = { overtakeFrac: otFrac, sideSign: roadSideSign.value, laneSlot };
  let k = roadLaneOffset(tile, lOpt);
  if (tile && map) {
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
  if (vs || !(packActive() && drawPackSegment(ctx, seg, sx, sy, fill))) blit(ctx, s, sx, sy);
}

/**
 * Transport ground layer: rail, road, level crossings, grade separations, tunnels, rail station
 * platforms, and road under stops/depots. Drawn right after the terrain of each tile.
 * Diagonal staircases: a 2-bit corner that has a corner neighbour across a connected edge is drawn
 * as a 45° chamfer (see sprites/roadDiag.js); isolated turns stay arcs.
 */
import { drawTramPack } from '../pack/extra.js';
import { railSprite, roadSprite, earthRoadSprite, crossingSprite, V_CHAMFER, V_BRIDGE, V_RCHAMFER, V_BARRED } from '../sprites/transport.js';
import { railStationGround } from '../sprites/buildings.js';
import { drawSloped } from '../terrain/slope.js';
import { drawPackTransport } from '../pack/transport.js';
import { isLevelCrossing } from '../../simulation/transport/road/levelCrossing.js';
import { airportGround } from '../sprites/airport.js';
import { airportTypeId } from '../../simulation/transport/air/airportTypes.js';
import { CORNER, BITS, reflectMask } from '../sprites/roadDiag.js';
import { netDrawsSurface } from '../net/drawTile.js';
import { getNet, netCovers } from '../net/index.js';
import { netActive } from '../net/state.js';
import { drawHighSpeedViaductNode } from '../sprites/viaductRail.js';
import { gradeSepSprite } from '../sprites/gradeSep.js';
import { metroPlazaGround } from '../sprites/metroPlaza.js';
import '../sprites/metro.js';
import { makeSprite } from '../sprites/canvas.js';
import { modernRoads, junctionSprite, roadSurfaceOf } from '../net/roadStyle.js';
import { junctionSprite as canvasJunctionSprite, crossingRoadArt, deckRoadArt, roadCanvasReady } from '../canvasArt/infrastructure/roadArt.js';
import { vectorPlatformSprite, stationVectorActive } from '../canvasArt/infrastructure/stationArt.js';
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';
import { visualLanes, isPavedRoad } from '../../config/transport/roadTypes.js';
import { tunnelPortalSprite } from '../sprites/tunnelPortal.js';
import { straightAxis } from '../../simulation/transport/build/network.js';

/** Array memos indexed by mask/class/variant (no per-frame string keys). */
const rails = new Array(16 * 2);
const roads = new Array(16 * 64 * 4);
const crossings = new Array(32 * 256 * 4 * 16);
/** SVG-road level crossing sprites (modern road style). */
const deckCrossings = new Map();
/** SVG-road grade-separation sprites. */
const deckSprites = new Map();

/** Tile indices of level crossings barred this frame (levelCrossing.js; null = barring off). Set by the ground cache. */
let barredSet = null;
export function setBarredTiles(set) { barredSet = set; }
const stationGround = { x: null, y: null };

/** Direction offsets per bit: N, E, S, W. */
const DX = { 1: 0, 2: 1, 4: 0, 8: -1 };
const DY = { 1: -1, 2: 0, 4: 1, 8: 0 };

/**
 * Road class of a tile for drawing: 1 avenue (motorway), 2 primary, 3 secondary/standard,
 * 0 local street (no avenue field).
 * @param {any} tile
 * @returns {number}
 */
function roadClassOf(tile) {
  const a = tile.avenue | 0;
  return a === 1 || a === 2 || a === 3 ? a : 0;
}

/**
 * Whether the road corner at (x,y) is a staircase step: a connected neighbour is its point reflection
 * (N+E pairs with S+W across the shared edge midpoint), so both chamfers form one straight line.
 * @param {any} map
 * @param {number} x
 * @param {number} y
 * @param {number} mask road mask of the tile (a 2-bit corner)
 * @returns {boolean}
 */
function isStaircaseCorner(map, x, y, mask) {
  if (CORNER[mask] === undefined) return false;
  for (const b of BITS) {
    if (!(mask & b)) continue;
    const nx = x + DX[b], ny = y + DY[b];
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
    if ((map.tiles[ny * map.width + nx].road | 0) === reflectMask(mask)) return true;
  }
  return false;
}

/**
 * Draw rail/road for a tile.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} tile
 * @param {number} sx
 * @param {number} sy
 * @param {number[]} c corner heights [hN,hE,hS,hW] (levels)
 * @param {any} [map] map (for neighbour-based corner smoothing and terrain)
 * @param {number} [x] tile x
 * @param {number} [y] tile y
 */
export function drawTransport(ctx, tile, sx, sy, c, map = null, x = 0, y = 0, state = null) {
  drawTransportBase(ctx, tile, sx, sy, c, map, x, y, state);
}

/** Tram rails go on top of every road surface (incl. smooth net ribbons): the ground cache calls this last. */
export function drawTramOverlay(ctx, tile, sx, sy, c) {
  if (tile.tram && !tile.rail && !(tile.building && tile.building.type === 'depot') && (tile.bridgeDeck === undefined || tile.overBridge === 'rail')) {
    // OpenGFX tram overlay (pack/extra.js drawTramPack, TR4); procedural rails when the pack is off or lacks the piece
    if (!drawTramPack(ctx, tile, sx, sy, c)) drawTramRails(ctx, tile, sx, sy, c);
  }
}

/**
 * Monorail / maglev node track (tile.trk, config/transport/railTypes.js): delegates to drawHighSpeedViaductNode
 * at HIGH_SPEED_VIADUCT_LIFT_LEVELS * HEIGHT_STEP (8 px) so curved viaduct spans and junctions/nodes
 * meet seamlessly with zero vertical seam.
 */
function drawTrackTypeRails(ctx, tile, sx, sy, c, x = 0, y = 0) {
  drawHighSpeedViaductNode(ctx, x, y, tile, { tileCorners: () => c, _sx: sx, _sy: sy }, tile.rail | 0);
}

/** Edge (corner pair) per direction bit for the corner heights [hN,hE,hS,hW]. */
const TRAM_EDGE = { 1: [0, 1], 2: [1, 2], 4: [2, 3], 8: [3, 0] };

/** Road mask bits N=1,E=2,S=4,W=8 -> unit arm vectors (tile space). */
const ROAD_ARMS = [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]];

/**
 * Global dash phase (tile units) for a 2-arm node tile's ribbon scene: the arc length of the road net
 * edge at the scene's overhang start, so the dashes on the junction/metro/crossing tile line up with
 * the ribbon of the neighbouring tile instead of restarting at an arbitrary phase.
 * @param {any} map
 * @param {number} x
 * @param {number} y
 * @param {number} mask road mask
 * @returns {number|undefined}
 */
function junctionT0(map, x, y, mask) {
  if (!map) return undefined;
  const arms = ROAD_ARMS.filter((a) => mask & a[0]);
  if (arms.length !== 2) return undefined;
  const list = getNet(map, 'road').byTile[y * map.width + x];
  if (!list || !list.length) return undefined;
  const [, ax, ay] = arms[0];
  // junctionItems' polyline starts R = U/2 + 8 units from the centre: 8 units outside the edge midpoint
  const px = x + 0.5 + ax * (0.5 + 8 / 128), py = y + 0.5 + ay * (0.5 + 8 / 128);
  let best = 1e9, bt = 0;
  for (const sp of list) {
    const e = getNet(map, 'road').edges[sp.e], n = e.pts.length >> 1;
    for (let k = Math.max(0, sp.i0 - 6); k < Math.min(n - 1, sp.i1 + 6); k++) {
      const x0 = e.pts[2 * k], y0 = e.pts[2 * k + 1], dx = e.pts[2 * k + 2] - x0, dy = e.pts[2 * k + 3] - y0;
      const ll = dx * dx + dy * dy;
      let t = ll > 1e-9 ? ((px - x0) * dx + (py - y0) * dy) / ll : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = x0 + dx * t - px, qy = y0 + dy * t - py, d = qx * qx + qy * qy;
      if (d < best) { best = d; bt = e.len[k] + t * Math.sqrt(ll); }
    }
  }
  return best < 0.01 ? bt : undefined; // only trust a phase measured on the actual edge (not a fencepost)
}

/**
 * Tram rails (OpenTTD tram track): two thin dark rails per direction bit, from the tile centre to the
 * tile edge, following the corner heights. (sx,sy) is the iso tile centre at height 0.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} tile
 * @param {number} sx
 * @param {number} sy
 * @param {number[]} [c] corner heights [hN,hE,hS,hW] (levels)
 */
function drawTramRails(ctx, tile, sx, sy, c = [0, 0, 0, 0]) {
  const hc = (c[0] + c[1] + c[2] + c[3]) / 4 * HEIGHT_STEP;
  ctx.save();
  const buildPath = () => {
    ctx.beginPath();
    for (const [bit, dx, dy] of [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]]) {
      if (!(tile.tram & bit)) continue;
      const [a, b] = TRAM_EDGE[bit];
      const he = (c[a] + c[b]) / 2 * HEIGHT_STEP;
      const ex = (dx - dy) * HALF_W / 2, ey = (dx + dy) * HALF_H / 2;
      const len = Math.hypot(ex, ey) || 1;
      const px = -ey / len * 3, py = ex / len * 3; // rail gauge ~6 px
      for (const s of [-1, 1]) {
        ctx.moveTo(sx + s * px, sy - hc + s * py);
        ctx.lineTo(sx + ex + s * px, sy + ey - he + s * py);
      }
    }
  };
  // Groove shadow + steel railhead highlight
  buildPath();
  ctx.strokeStyle = '#25272b';
  ctx.lineWidth = 2.0;
  ctx.stroke();
  buildPath();
  ctx.strokeStyle = '#cfd5dc';
  ctx.lineWidth = 0.85;
  ctx.stroke();
  ctx.restore();
}

/**
 * Modern-style SVG junction route of a road node tile without a building (pure; tests/roadSvgNodes.test.js).
 * 'land': junctionSprite on land, staircase corners included (their corner curve is the SVG arc);
 * 'water': junctionSprite with `bridge` parapets (tile on water, no rail); null: pack/pixel sprite.
 * Staircase corners and water nodes need the SVG canvas (no pack diagonal / water sprite otherwise).
 * @param {any} tile
 * @param {{modern:boolean, canvasReady:boolean, surfaceRoad:boolean, building:boolean, diag:boolean}} f
 * @returns {'land'|'water'|null}
 */
export function roadNodeRoute(tile, f) {
  if (!f.modern || !f.surfaceRoad || f.building || tile.gradeSep || !(tile.road | 0)) return null;
  if (tile.terrain === 'water') return f.canvasReady && !tile.rail ? 'water' : null;
  if (f.diag && !f.canvasReady) return null;
  return 'land';
}

/** Road/rail/station ground of a tile (the body of drawTransport). */
function drawTransportBase(ctx, tile, sx, sy, c, map = null, x = 0, y = 0, state = null) {
  if (tile.overBridge) {
    // deck over ground track: only the ground layer is drawn here, the deck by drawBridgeVectorTile (object chunks)
    return drawTransportBase(ctx, { ...tile, [tile.overBridge]: 0, bridgeDeck: undefined, overBridge: undefined }, sx, sy, c, map, x, y, state);
  }
  if (tile.bridgeDeck !== undefined) return; // drawn as elevated deck by drawBridgeVectorTile (object chunks)
  // vector rail platforms (canvasArt/stationArt.js): drawn before the smooth-net early-out so a station
  // tile always keeps its raised platforms, white edge line and tactile strip. Null = classic.
  const bld = tile.building;
  if (bld && bld.type === 'station' && bld.kind === 'rail' && !(bld.metro && tile.tunnel)) {
    const sp = vectorPlatformSprite(bld.axis === 'y' ? 'y' : 'x', bld.style);
    if (sp) { drawSloped(ctx, sp, sx, sy, c); return; }
  }
  // smooth net ribbons draw this road/rail surface (drawNetTile); terrain already drew the ground
  if (map && netDrawsSurface(map, tile, x, y)) return;
  const b = tile.building;
  const r = tile.road | 0;
  const diag = !!map && !tile.rail && CORNER[r] !== undefined && isStaircaseCorner(map, x, y, r);
  if (b && b.type === 'station' && b.kind === 'rail' && b.metro && tile.tunnel) {
    // metro entrance: paved plaza, no rail; the pavilion is drawn by layers/objects.js
    drawSloped(ctx, metroPlazaGround(), sx, sy, c);
    const st = { paved: (tile.avenue | 0) > 0 || tile.owner === 'town' || tile.owner === 'company', cls: tile.avenue | 0, hwy: false, lanes: visualLanes(tile) };
    const sp = r && modernRoads() ? canvasJunctionSprite(r, st, makeSprite, map ? junctionArms(map, x, y, r) : null, junctionT0(map, x, y, r)) : null;
    if (sp) drawSloped(ctx, sp, sx, sy, c);
    else if (tile.road | 0) drawTransportRoad(ctx, tile, sx, sy, c, map, x, y, false, state);
    return;
  }
  // vector road surface under bus / truck / tram stops (same SVG ribbons as the adjacent road, so
  // the stop tile does not break the vector road look). Null / classic style falls through below.
  if (b && b.type === 'station' && (b.kind === 'bus' || b.kind === 'truck' || b.kind === 'tram')
      && stationVectorActive() && modernRoads() && roadCanvasReady() && tile.terrain !== 'water'
      && tile.bridgeDeck === undefined && !tile.gradeSep && !tile.tunnel) {
    const mask = (tile.road | 0) || (b.axis === 'y' ? 5 : 10);
    const st = { paved: isPavedRoad(tile), cls: tile.avenue | 0, hwy: tile.highway === 1, lanes: visualLanes(tile) };
    const sp = canvasJunctionSprite(mask, st, makeSprite, tile.road && map ? junctionArms(map, x, y, mask) : null, junctionT0(map, x, y, mask));
    if (sp) { drawSloped(ctx, sp, sx, sy, c); return; }
  }
  // monorail / maglev track (tile.trk) has no OpenGFX sprite: skip the pack rail art, draw the procedural track
  const barred = !!barredSet && !!map && isLevelCrossing(tile) && barredSet.has(y * map.width + x);
  // modern road style: plain road junctions / dead ends share the smooth ribbon shading (net/roadStyle.js)
  // (a road over a metro tunnel is a plain surface street; player road tunnels / portals keep their sprites)
  const surfaceRoad = tile.tunnel ? !tile.playerTunnel && !tile.tunnelPortal : !tile.rail;
  const route = roadNodeRoute(tile, { modern: modernRoads(), canvasReady: roadCanvasReady(), surfaceRoad, building: !!b, diag });
  if (route) {
    const paved = isPavedRoad(tile);
    // water node: bridge-style parapets (roadSvg bands, own cache key); land: SVG art, pixel shader fallback
    const st = { paved, cls: tile.avenue | 0, hwy: tile.highway === 1, lanes: visualLanes(tile), surface: tile.roadSurface, ...(route === 'water' ? { bridge: true } : null) };
    // Path2D procedural art (canvasArt/roadArt.js); per-pixel shader fallback without Path2D
    // neighbour road style per connected arm: sidewalks of a paved road entering an unpaved junction, and the
    // per-arm carriageway width (min of own and neighbour lanes; roadSvg.junctionSprite)
    const arms = map ? junctionArms(map, x, y, r) : null;
    const sp = canvasJunctionSprite(r, st, makeSprite, arms, junctionT0(map, x, y, r))
      || (route === 'land' && !diag ? junctionSprite(r, paved, tile.avenue | 0, makeSprite, undefined, tile.roadSurface) : null);
    if (sp) { drawSloped(ctx, sp, sx, sy, c); return; }
  }
  // modern road style: level crossings get the SVG road surface under the (procedural) rails + barriers
  if (modernRoads() && (r === 5 || r === 10) && (tile.rail === 5 || tile.rail === 10) && !tile.trk && !b && !tile.tunnel
      && !tile.gradeSep && tile.terrain !== 'water' && roadCanvasReady()) {
    const paved = isPavedRoad(tile);
    const lanes = visualLanes(tile);
    const key = `${r}:${tile.rail}:${barred ? 1 : 0}:${paved ? 1 : 0}:${tile.avenue | 0}:${lanes}`;
    let sp = deckCrossings.get(key);
    if (!sp) {
      const art = crossingRoadArt(r, { paved, cls: tile.avenue | 0, hwy: false, lanes });
      sp = crossingSprite(r, tile.rail, 0, barred ? V_BARRED : 0, art, 'art:' + key);
      deckCrossings.set(key, sp);
    }
    drawSloped(ctx, sp, sx, sy, c);
    return;
  }
  // unsurfaced / stone land road (dirt, gravel, cobble, or period default): the pack's road sprites are asphalt
  // with lane dashes, so skip them and let drawTransportRoad draw the earthen tile (earthRoadSprite)
  const earthLand = !!(tile.road | 0) && !tile.rail && !b && !tile.tunnel && tile.terrain !== 'water' && tile.bridgeDeck === undefined && roadSurfaceOf(tile) !== 'asphalt';
  if (!earthLand && !tile.trk && drawPackTransport(ctx, tile, sx, sy, c, diag, barred)) return;
  drawTransportRoad(ctx, tile, sx, sy, c, map, x, y, diag, state);
}

/**
 * Dark arch on a player tunnel portal, facing the underground run (sprites/tunnelPortal.js). Drawn in the
 * renderer's object pass (after ground chunks, rails and the smooth-rail net), sy = flat tile centre.
 */
export function drawTunnelPortal(ctx, tile, sx, sy, c, map, x, y) {
  const axis = straightAxis(tile.rail || tile.road) === 'x' ? 'x' : 'y';
  const [ax, ay] = axis === 'x' ? [1, 0] : [0, 1];
  const inside = (dx, dy) => { const n = map.tiles[(y + dy) * map.width + x + dx]; return !!(n && n.tunnel); };
  const side = inside(ax, ay) ? '+' : inside(-ax, -ay) ? '-' : null;
  const kind = tile.rail ? 'rail' : 'road';
  if (side) drawSloped(ctx, tunnelPortalSprite(axis, side, kind), sx, sy, c);
}

/**
 * Road style of each connected arm of a road node tile whose neighbour has road (per arm: paved/cls/hwy/lanes).
 * Null when no arm has road. Feeds junctionSprite's armStyles (per-arm width, 2-arm taper).
 * @param {any} map
 * @param {number} x
 * @param {number} y
 * @param {number} mask road mask of the node tile (N=1,E=2,S=4,W=8)
 * @returns {Object<number, object>|null}
 */
function junctionArms(map, x, y, mask) {
  let arms = null;
  for (const [bit, dx, dy] of [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]]) {
    if (!(mask & bit)) continue;
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
    const nt = map.tiles[ny * map.width + nx];
    if (!nt.road) continue;
    (arms || (arms = {}))[bit] = { paved: isPavedRoad(nt), cls: nt.avenue | 0, hwy: nt.highway === 1, lanes: visualLanes(nt) };
  }
  return arms;
}

/**
 * Procedural road/rail/station ground of a tile (after the OpenGFX attempt).
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} tile
 * @param {number} sx
 * @param {number} sy
 * @param {number[]} c
 * @param {any} map
 * @param {number} x
 * @param {number} y
 * @param {boolean} [diag]
 */
const earthSprites = new Map();
function drawTransportRoad(ctx, tile, sx, sy, c, map, x, y, diag = false, state = null) {
  const b = tile.building && tile.building.kind !== 'waypoint' ? tile.building : null; // waypoint: plain rail ground
  if (b && b.type === 'station' && b.kind === 'rail') {
    const a = b.axis === 'y' ? 'y' : 'x';
    drawSloped(ctx, stationGround[a] || (stationGround[a] = railStationGround(a)), sx, sy, c);
    return;
  }
  if (b && b.type === 'station' && b.kind === 'airport') {
    const isVerti = airportTypeId(b) === 'vertiport';
    const gPart = isVerti
      ? (b.part === 'helipad' ? 'vertipad' : 'vertideck')
      : (b.part === 'runway' || b.part === 'runwayDep' ? 'runway' : b.part === 'helipad' ? 'helipad' : 'apron');
    drawSloped(ctx, airportGround(gPart, 'x'), sx, sy, c);
    return;
  }
  if (b && b.type === 'depot' && b.kind === 'air') {
    const at = airportTypeId(b);
    const gPart = at === 'vertiport' ? 'vertideck' : at === 'heliport' ? 'helipad' : 'apron';
    drawSloped(ctx, airportGround(gPart, 'x'), sx, sy, c);
    return;
  }
  if (b && b.type === 'depot') return; // depot sprite includes its own apron
  const tunnel = tile.tunnel | 0;
  const sep = tile.gradeSep | 0;
  let rail = tile.rail | 0;
  let road = tile.road | 0;
  if (tunnel) rail = 0; // underground rail: no surface rails, ties or barriers
  if (tunnel && tile.playerTunnel) road = 0; // underground road run too (player road tunnel)
  const cls = roadClassOf(tile);
  let v = 0;
  if (rail && road && map && barredSet && barredSet.has(y * map.width + x)) v |= V_BARRED;
  if (road && map) {
    if (isStaircaseCorner(map, x, y, road)) v |= V_CHAMFER;
    if (tile.terrain === 'water') v |= V_BRIDGE;
  }
  if (rail && road && sep) {
    if (modernRoads() && roadCanvasReady() && tile.terrain !== 'water') { // Path2D deck (canvasArt/roadArt.js)
      const paved = isPavedRoad(tile);
      const lanes = visualLanes(tile);
      const key = `svg${road}:${paved ? 1 : 0}:${tile.avenue | 0}:${tile.highway === 1 ? 1 : 0}:${lanes}`;
      let sp = deckSprites.get(key + ':' + rail);
      if (!sp) {
        sp = gradeSepSprite(road, rail, cls, deckRoadArt(road, { paved, cls: tile.avenue | 0, hwy: tile.highway === 1, lanes, bridge: true }, junctionT0(map, x, y, road)), key);
        deckSprites.set(key + ':' + rail, sp);
      }
      drawSloped(ctx, sp, sx, sy, c);
      return;
    }
    drawSloped(ctx, gradeSepSprite(road, rail, cls), sx, sy, c);
    return;
  }
  if (rail && road) {
    if (CORNER[rail] !== undefined && map && isRailStaircase(map, x, y, rail)) {
      v |= V_RCHAMFER;
    }
    const i = (((v * 256 + road) * 16 + rail) * 4) + cls;
    drawSloped(ctx, crossings[i] || (crossings[i] = crossingSprite(road, rail, cls, v)), sx, sy, c);
  } else if (road || (b && b.type === 'station')) {
    const m = road || (b.axis === 'y' ? 5 : 10);
    const surf = road && !b && tile.terrain !== 'water' && tile.bridgeDeck === undefined ? roadSurfaceOf(tile) : 'asphalt';
    if (surf !== 'asphalt') { // dirt / gravel / cobble node, bend or approach: earthen tile, no lane markings
      const ek = surf + ':' + m + ':' + (v & ~V_BRIDGE);
      drawSloped(ctx, earthSprites.get(ek) || (earthSprites.set(ek, earthRoadSprite(m, surf, v & ~V_BRIDGE)), earthSprites.get(ek)), sx, sy, c);
      return;
    }
    const i = ((v * 64 + m) * 4) + cls;
    drawSloped(ctx, roads[i] || (roads[i] = roadSprite(m, cls, v)), sx, sy, c);
  } else if (rail) {
    const rv = map && CORNER[rail] !== undefined && isRailStaircase(map, x, y, rail) ? 1 : 0;
    const i = rail * 2 + rv;
    if (tile.trk) {
      if (map && netActive() && netCovers(map, 'rail', x, y)) return; // smooth viaduct edge drawn in renderer.js
      drawTrackTypeRails(ctx, tile, sx, sy, c, x, y);
      return;
    } // monorail / maglev (config/transport/railTypes.js)
    drawSloped(ctx, rails[i] || (rails[i] = railSprite(rail, rv === 1)), sx, sy, c);
  }
}

/**
 * Rail staircase test: a rail corner with a rail corner neighbour across a connected edge.
 * @param {any} map
 * @param {number} x
 * @param {number} y
 * @param {number} mask
 */
function isRailStaircase(map, x, y, mask) {
  for (const b of BITS) {
    if (!(mask & b)) continue;
    const nx = x + DX[b], ny = y + DY[b];
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
    if ((map.tiles[ny * map.width + nx].rail | 0) === reflectMask(mask)) return true;
  }
  return false;
}

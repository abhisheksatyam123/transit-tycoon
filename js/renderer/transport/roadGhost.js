/**
 * Road Builder drag ghost (T7, P1 render): while the player drags a road, draw the route as a translucent
 * copy of the real road art (svg/roadArt.js junction sprites) in the selected road type's width and markings,
 * instead of plain tile diamonds. Red wash when the route is invalid; white chevrons on one-way types.
 *
 * Contract: `preview = { tiles, ok, label, roadType: <id>, roadSurface?: 'dirt'|'gravel'|'cobble'|'asphalt', path: [{x,y},...] }`
 * (path = route tiles in order; roadSurface picks the earth/gravel/cobble art, asphalt or absent = painted road).
 * Pure part: ghostMasks(map, path). Drawing part: drawRoadGhost(ctx, map, heights, preview).
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';
import { drawSloped } from '../terrain/slope.js';
import { makeSprite } from '../sprites/canvas.js';
import { junctionSprite, roadCanvasReady } from '../canvasArt/infrastructure/roadArt.js';
import { OVERLAY } from '../core/palette.js';
import { tileDiamond } from '../overlays/overlays.js';
import { roadType } from '../../config/transport/roadTypes.js';

/** Road mask bits (N=1, E=2, S=4, W=8) with their tile step. */
const DIRS = [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]];
/** Opposite direction bit: N<->S, E<->W. */
const opposite = (b) => ((b << 2) | (b >> 2)) & 15;
/** Ghost opacity of the road art (the real road under it stays readable). */
const GHOST_ALPHA = 0.6;
/** Unsurfaced road surfaces that change the road art (roadArt.js unsurfacedBands). Asphalt = the default art. */
const ART_SURFACES = new Set(['dirt', 'gravel', 'cobble']);

/**
 * Road art surface of a preview: 'dirt' | 'gravel' | 'cobble' when `surface` names one of them, else undefined
 * (asphalt / era default: the painted carriageway). Pure.
 * @param {any} surface preview.roadSurface (or a plan tile's roadSurface)
 * @returns {'dirt'|'gravel'|'cobble'|undefined}
 */
export function ghostSurface(surface) {
  return ART_SURFACES.has(surface) ? surface : undefined;
}

/**
 * Road mask of every path tile for the ghost: its existing road bits, OR-ed with the links to the previous and
 * next path tile, OR-ed with the bits of any adjacent existing road tile that points back at it (so a route
 * that starts or ends beside a road joins it). Out-of-bounds path tiles get mask 0.
 * Pure: reads map.tiles / map.width / map.height only.
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {{x:number,y:number}[]} path route tiles in order
 * @returns {number[]} one mask (0..15) per path tile
 */
export function ghostMasks(map, path) {
  const W = map.width, H = map.height;
  const inB = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const inPath = new Set();
  const masks = new Array(path.length).fill(0);
  for (const p of path) if (inB(p.x, p.y)) inPath.add(p.y * W + p.x);
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    if (!inB(p.x, p.y)) continue;
    masks[i] = (map.tiles[p.y * W + p.x].road | 0) & 15;
  }
  // links along the route (consecutive tiles must be 4-neighbours; anything else is not a road step)
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i], b = path[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    if (Math.abs(dx) + Math.abs(dy) !== 1 || !inB(a.x, a.y) || !inB(b.x, b.y)) continue;
    const d = DIRS.find((q) => q[0] === dx && q[1] === dy);
    masks[i] |= d[2];
    masks[i + 1] |= opposite(d[2]);
  }
  // joins to existing road tiles outside the route that point back at the route tile
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    if (!inB(p.x, p.y)) continue;
    for (const [dx, dy, bit] of DIRS) {
      const nx = p.x + dx, ny = p.y + dy;
      if (!inB(nx, ny) || inPath.has(ny * W + nx)) continue;
      if ((map.tiles[ny * W + nx].road | 0) & opposite(bit)) masks[i] |= bit;
    }
  }
  return masks;
}

/**
 * Draw the road ghost for a drag preview. Returns false (draws nothing) when the preview has no road type or
 * path, or the SVG road canvas is unavailable; the caller then keeps the plain tile diamonds.
 * @param {CanvasRenderingContext2D} ctx world-space context (camera transform active)
 * @param {any} map
 * @param {any} heights Heights instance (tileCorners) or null for flat tiles
 * @param {{roadType?:string, path?:{x:number,y:number}[], ok?:boolean}} preview
 * @returns {boolean} true when the ghost was drawn
 */
export function drawRoadGhost(ctx, map, heights, preview) {
  const path = preview && preview.path;
  if (!preview || !preview.roadType || !path || !path.length) return false;
  const type = roadType(preview.roadType);
  if (!type || !roadCanvasReady()) return false;
  const style = { paved: !!type.sidewalk, cls: 0, hwy: !!type.highway, lanes: type.lanes, surface: ghostSurface(preview.roadSurface) };
  const masks = ghostMasks(map, path);
  const W = map.width, H = map.height;
  const corners = (x, y) => (heights ? heights.tileCorners(x, y) : [0, 0, 0, 0]);
  const ok = preview.ok !== false;

  ctx.save();
  ctx.globalAlpha = GHOST_ALPHA;
  for (let i = 0; i < path.length; i++) {
    const { x, y } = path[i];
    if (!masks[i] || x < 0 || y < 0 || x >= W || y >= H) continue;
    const sp = junctionSprite(masks[i], style, makeSprite);
    if (!sp) continue;
    drawSloped(ctx, sp, (x - y) * HALF_W, (x + y) * HALF_H, corners(x, y));
  }
  ctx.restore();

  if (!ok) {
    // red wash over the route (same translucent red as the plain invalid diamonds)
    for (const p of path) if (p.x >= 0 && p.y >= 0 && p.x < W && p.y < H) tileDiamond(ctx, map, p.x, p.y, OVERLAY.invalid, null, 0);
  }

  if (type.lanesBack === 0 && path.length > 1) {
    // one-way: white chevron per tile pointing along the route (next tile, or previous for the last one)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      if (p.x < 0 || p.y < 0 || p.x >= W || p.y >= H) continue;
      const q = i + 1 < path.length ? path[i + 1] : path[i - 1];
      const dx = q.x - p.x, dy = q.y - p.y;
      if (dx === 0 && dy === 0) continue;
      // route direction: a step toward the next tile (previous one for the last tile, reversed)
      const sgn = i + 1 < path.length ? 1 : -1;
      const ux = (dx - dy) * HALF_W * sgn, uy = (dx + dy) * HALF_H * sgn;
      const len = Math.hypot(ux, uy) || 1;
      const fx = ux / len, fy = uy / len; // unit screen direction of travel
      const c = corners(p.x, p.y);
      const h = (c[0] + c[1] + c[2] + c[3]) / 4 * HEIGHT_STEP;
      const sx = (p.x - p.y) * HALF_W, sy = (p.x + p.y) * HALF_H - h;
      const tx = sx + fx * 7, ty = sy + fy * 7; // arrow tip
      const bx = -fx * 4, by = -fy * 4, px = -fy * 3, py = fx * 3; // barb back vector and perpendicular
      ctx.beginPath();
      ctx.moveTo(sx - fx * 7, sy - fy * 7); ctx.lineTo(tx, ty);
      ctx.moveTo(tx + bx + px, ty + by + py); ctx.lineTo(tx, ty); ctx.lineTo(tx + bx - px, ty + by - py);
      ctx.stroke();
    }
    ctx.restore();
  }
  return true;
}

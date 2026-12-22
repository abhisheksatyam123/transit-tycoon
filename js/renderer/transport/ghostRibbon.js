/**
 * Smooth preview ribbon for a drawn road path (T2): diagonal / curve / circle drags show the same smoothed
 * centreline the built road gets (net/fit.js smoothPath), not a zig-zag of per-tile junction sprites.
 * ghostRibbonPoints() is pure (tile space); drawGhostRibbon() paints it in the iso world space.
 */
import { smoothPath } from '../net/fit.js';
import { ellipseRun, ellipseLoop, SHAPE_MIN_RUN } from '../net/shapeFit.js';
import { carriageHalfWidth } from '../../config/transport/roadTypes.js';
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';

const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]; // N E S W (same order as net/index.js)
const BIT = [1, 2, 4, 8];
const FREE_BOTH = Object.freeze({ start: true, end: true });

/**
 * Split a 4-connected tile path at intermediate junction/crossing tiles on `map` (existing road with deg !== 2,
 * surface rail crossing, or building) so ghost ribbons don't draw straight across intersections.
 * @param {{x:number,y:number}[]} path
 * @param {any} [map]
 * @returns {{path:{x:number,y:number}[], junctionStart:boolean, junctionEnd:boolean}[]}
 */
export function splitGhostPath(path, map = null) {
  if (!Array.isArray(path) || path.length < 3 || !map || !map.tiles) {
    return [{ path: Array.isArray(path) ? path : [], junctionStart: false, junctionEnd: false }];
  }
  const out = [];
  let startIdx = 0;
  for (let k = 1; k < path.length - 1; k++) {
    const p = path[k], prev = path[k - 1], next = path[k + 1];
    if (p.x < 0 || p.y < 0 || p.x >= map.width || p.y >= map.height) continue;
    const t = map.tiles[p.y * map.width + p.x];
    if (!t) continue;
    const dIn = DX.findIndex((v, i) => v === prev.x - p.x && DY[i] === prev.y - p.y);
    const dOut = DX.findIndex((v, i) => v === next.x - p.x && DY[i] === next.y - p.y);
    const pathMask = (dIn >= 0 ? BIT[dIn] : 0) | (dOut >= 0 ? BIT[dOut] : 0);
    const crossing = (t.rail | 0) !== 0 && !t.tunnel;
    let deg = 2;
    if (t.road | 0) {
      const m = (t.road | 0) | pathMask;
      deg = (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);
    }
    if (crossing || deg !== 2 || t.building) {
      out.push({ path: path.slice(startIdx, k + 1), junctionStart: startIdx > 0, junctionEnd: true });
      startIdx = k;
    }
  }
  out.push({ path: path.slice(startIdx), junctionStart: startIdx > 0, junctionEnd: false });
  return out;
}

/**
 * Which ends of a drag path stay free dead ends once built: the end tile has no existing road neighbour
 * outside the path (and no building). Mirrors net/index.js freeEnd so the ghost matches the built road.
 * @param {any} map @param {{x:number,y:number}[]} path
 * @returns {{start:boolean,end:boolean}}
 */
export function ghostFreeEnds(map, path) {
  if (!map || !Array.isArray(path) || path.length < 2) return { start: false, end: false };
  const on = new Set(path.map((p) => p.x + ',' + p.y));
  const free = (p) => {
    const t = map.tiles[p.y * map.width + p.x];
    if (!t || t.building || (t.rail | 0) || t.terrain === 'water' || t.tunnel) return false;
    for (let d = 0; d < 4; d++) {
      const x = p.x + DX[d], y = p.y + DY[d];
      if (x < 0 || y < 0 || x >= map.width || y >= map.height || on.has(x + ',' + y)) continue;
      const nt = map.tiles[y * map.width + x];
      if (nt && ((nt.road | 0) || nt.building)) return false;
    }
    return true;
  };
  return { start: free(path[0]), end: free(path[path.length - 1]) };
}

/** True when the tiles lie on one row or one column (a straight drag keeps the per-tile look). */
export function isStraightPath(path) {
  if (!Array.isArray(path) || path.length < 2) return true;
  return path.every((p) => p.x === path[0].x) || path.every((p) => p.y === path[0].y);
}

/** Closed ring: the last tile is 4-adjacent to the first (tiles are distinct, so this is a ring, not a stub). */
export function isLoopPath(path) {
  if (!Array.isArray(path) || path.length < 4) return false;
  const a = path[0], b = path[path.length - 1];
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
}

/**
 * Smoothed centreline of a tile path in tile units (flat [x0,y0,...]). Raw points are tile-boundary midpoints
 * (the same convention as net/index.js pathPoints): for each step from tile t to t+d, t + d/2. A loop adds the
 * closing step last -> first.
 * @param {{x:number,y:number}[]} path tile route in order
 * @param {boolean} [loop] closed ring (path[last] adjacent to path[0])
 * @param {number} [lanes] visual lanes for the fillet radius (roadTypes.visualLanes)
 * @param {{start:boolean,end:boolean}} [ends] free ends (dead ends once built, see net/index.js freeEnd): the line keeps
 *   its heading into the end tile like the built ribbon; a non-free end (joins an existing road) gets the axis lead
 * @param {number[]|null} [geom] stored-shape ellipse [cx, cy, a, b] (shapes.js routeFor geom) when the drag keeps it exact
 * @returns {number[]} flat points; a loop's last point equals its first
 */
export function ghostRibbonPoints(path, loop = false, lanes = 2, ends = FREE_BOTH, geom = null, map = null) {
  if (map && !loop && Array.isArray(path) && path.length >= 3) {
    const segs = splitGhostPath(path, map);
    if (segs.length > 1) {
      const out = [];
      for (const seg of segs) {
        if (seg.path.length < 2) continue;
        const segEnds = { start: !seg.junctionStart && !!ends.start, end: !seg.junctionEnd && !!ends.end };
        const pts = ghostRibbonPoints(seg.path, false, lanes, segEnds, geom, null);
        for (let i = 0; i < pts.length; i++) out.push(pts[i]);
      }
      return out;
    }
  }
  const n = path.length;
  const raw = [], steps = [];
  const stepCount = loop ? n : n - 1;
  for (let k = 0; k < stepCount; k++) {
    const a = path[k], b = path[(k + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = DX.findIndex((v, i) => v === dx && DY[i] === dy);
    if (d < 0) throw new Error('ghostRibbonPoints: path is not 4-connected');
    steps.push(d);
    raw.push(a.x + DX[d] * 0.5, a.y + DY[d] * 0.5);
  }
  const fs = !loop && !!ends.start && n >= 3, fe = !loop && !!ends.end && n >= 3;
  // Circle / Curve drawn with "Keep exact shape": the ghost is the exact ellipse the built road will follow
  // (net/shapeFit.js); only when the interior run has >= SHAPE_MIN_RUN tiles, and joined ends pin boundary midpoints
  if (Array.isArray(geom) && geom.length === 4 && n >= 3) {
    if (loop) return ellipseLoop(geom, path.map((p) => [p.x, p.y]));
    const i0 = fs ? 0 : 1, i1 = fe ? n - 1 : n - 2;
    if (i1 - i0 + 1 >= SHAPE_MIN_RUN) {
      const guide = path.slice(i0, i1 + 1).map((p) => [p.x, p.y]);
      const from = fs ? null : [raw[0], raw[1]];
      const to = fe ? null : [raw[raw.length - 2], raw[raw.length - 1]];
      const S = ellipseRun(geom, guide, from, to);
      return [...(fs ? [] : [path[0].x, path[0].y]), ...S, ...(fe ? [] : [path[n - 1].x, path[n - 1].y])];
    }
  }
  const S = smoothPath(raw, { kind: 'road', loop, steps, cls: 0, lanes, freeStart: fs, freeEnd: fe });
  if (loop) return S;
  // open path: the smoothed line runs boundary to boundary; a joined end adds its tile centre so the end tile is
  // covered (axis-aligned, like the node sprite it meets); a free end already reaches into its tile
  return [...(fs ? [] : [path[0].x, path[0].y]), ...S, ...(fe ? [] : [path[n - 1].x, path[n - 1].y])];
}

/** Max spacing (tiles) between draped ghost points, so the ribbon follows the terrain between them. */
const DRAPE_STEP = 0.25;

/**
 * Terrain height under a tile-space point, in levels: the same continuous surface the built road is drawn on
 * (heights.surfaceH; bilinear with vector ground). Rounding to one tile's average height made the ghost jump at
 * every tile edge on slopes (a bumpy, non-round ghost where the built road is smooth).
 */
export function ghostHeightAt(heights, x, y) {
  if (!heights) return 0;
  if (typeof heights.surfaceH === 'function') return heights.surfaceH(x, y);
  const c = heights.tileCorners(Math.round(x), Math.round(y));
  return (c[0] + c[1] + c[2] + c[3]) / 4;
}

/**
 * Ghost centreline in world (iso screen) space, draped on the terrain: segments longer than DRAPE_STEP are
 * subdivided so slope changes inside a segment are followed like the built ribbon.
 * @param {any} heights Heights or null
 * @param {number[]} pts flat tile-space points
 * @param {number|null} [flatH] constant height (levels) instead of the terrain: a level-ground build's road height
 * @returns {number[]} flat screen points
 */
export function drapeGhostPoints(heights, pts, flatH = null) {
  const scr = [];
  const hAt = flatH === null || flatH === undefined ? (x, y) => ghostHeightAt(heights, x, y) : () => flatH;
  const push = (x, y) => scr.push((x - y) * HALF_W, (x + y) * HALF_H - hAt(x, y) * HEIGHT_STEP);
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    if (i > 0) {
      const px = pts[i - 2], py = pts[i - 1];
      const k = Math.ceil(Math.hypot(x - px, y - py) / DRAPE_STEP);
      for (let j = 1; j < k; j++) push(px + ((x - px) * j) / k, py + ((y - py) * j) / k);
    }
    push(x, y);
  }
  return scr;
}

/** Ribbon colours of the unsurfaced road surfaces (same hues as roadArt.js unsurfacedBands). */
const RIBBON_SURFACE = {
  dirt: { body: 'rgba(139,111,71,1)', edge: 'rgba(111,112,70,0.9)' },
  gravel: { body: 'rgba(158,155,144,1)', edge: 'rgba(124,123,103,0.9)' },
  cobble: { body: 'rgba(140,134,121,1)', edge: 'rgba(168,162,148,0.9)' },
};

/**
 * Paint the ribbon in world (iso screen) space: dark asphalt with light edge lines and a dashed centre line,
 * translucent at `alpha` with a soft light-blue glow; red tint when not ok.
 * @param {CanvasRenderingContext2D} ctx world-space context
 * @param {any} heights Heights or null
 * @param {number[]} pts flat tile-space centreline (ghostRibbonPoints)
 * @param {{lanes:number, loop:boolean, ok:boolean, alpha:number, glow:string, flatH?:number|null, surface?:string}} o surface:
 *   'dirt'|'gravel'|'cobble' earth ribbon (asphalt/absent = painted); flatH: draw at
 *   that constant height (level-ground build) instead of draping on the terrain
 */
export function drawGhostRibbon(ctx, heights, pts, o) {
  if (pts.length < 4) return;
  const scr = drapeGhostPoints(heights, pts, o.flatH ?? null);
  // road width: carriage half width A in tile units, widened by the sidewalk/edge margin; 1 tile ~ HALF_W px across
  const A = carriageHalfWidth(o.lanes) + 0.04;
  const width = 2 * A * HALF_W;
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(scr[0], scr[1]);
    for (let i = 2; i < scr.length; i += 2) ctx.lineTo(scr[i], scr[i + 1]);
    if (o.loop) ctx.closePath();
  };
  // earth/gravel/cobble roads (matching roadArt.js unsurfacedBands): their own body colour, no painted edge or
  // centre dash; asphalt (or no surface) keeps the painted carriageway. Invalid previews stay red.
  const earth = o.ok ? RIBBON_SURFACE[o.surface] : null;
  const asphalt = earth ? earth.body : o.ok ? 'rgba(55,60,68,1)' : 'rgba(185,28,28,1)';
  const edge = earth ? earth.edge : o.ok ? 'rgba(226,232,240,0.9)' : 'rgba(254,202,202,1)';
  ctx.save();
  ctx.globalAlpha = o.alpha;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.shadowColor = o.glow; ctx.shadowBlur = 4;
  path(); ctx.strokeStyle = edge; ctx.lineWidth = width + 2.5; ctx.stroke();
  ctx.shadowBlur = 0;
  path(); ctx.strokeStyle = asphalt; ctx.lineWidth = width; ctx.stroke();
  if (o.ok && o.lanes === 2 && !earth) {
    path(); ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();
}

/**
 * Catenary (electrified rail, cmdElectrify.js) and tram overhead wires:
 *  - Smooth curved rail spans (net/index.js): overhead contact wire, messenger wire, and
 *    perpendicularly offset steel masts with cantilever arms follow the exact curved rail
 *    polyline and interpolated terrain heights (`drawCurvedRailCatenary`).
 *  - Node tiles (junctions, switches, crossings, stations, depots) or classic non-net mode:
 *    per-tile mast + height-accurate wires connecting to each electrified neighbour's shared
 *    tile-edge midpoint (`drawCatenary`), joining curved edge wires with zero gap.
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../iso.js';
import { getNet, netCovers } from '../net/index.js';
import { netActive } from '../net/state.js';

const POLE = 13;          // contact wire height above rail surface (px)
const MESSENGER_LIFT = 3.2; // messenger wire height above contact wire at masts (px)
const MAST_STEP = 1.5;    // arc-length spacing between masts along curved rail (tiles)
const MAST_PHASE = 0.5;   // initial arc-length offset for first mast on an edge (tiles)
const MAST_OFFSET = 9.0;  // lateral screen offset of mast foot from rail centreline (px)
const WIRE = '#15151c';
const MESSENGER = '#3b404c';
const POLE_COL = '#5b5f68';

/** Rail direction bits N=1, E=2, S=4, W=8 -> tile delta (dx, dy). */
const RAIL_DIRS = [
  [1, 0, -1],
  [2, 1, 0],
  [4, 0, 1],
  [8, -1, 0],
];

function surfaceLift(heights, px, py, fallbackTile) {
  if (heights && typeof heights.surfaceH === 'function') {
    return heights.surfaceH(px, py) * HEIGHT_STEP;
  }
  return ((fallbackTile && fallbackTile.height) || 0) * HEIGHT_STEP;
}

function isElecAt(map, px, py) {
  const x = Math.round(px);
  const y = Math.round(py);
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  const t = map.tiles[y * map.width + x];
  return !!(t && t.elec && t.rail && !t.tunnel);
}

function canPlaceMastAt(map, px, py) {
  const x = Math.round(px);
  const y = Math.round(py);
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  const t = map.tiles[y * map.width + x];
  return !!(t && t.elec && t.rail && !t.tunnel && !t.building && !t.signal);
}

/**
 * Pure geometry sampler for one smooth rail net edge's curved catenary wires & masts.
 * Used by `drawCurvedRailCatenary` and unit tests.
 * @param {any} map
 * @param {{pts:Float32Array, len:Float32Array, tiles?:Int32Array, a?:number, b?:number}} edge
 * @param {{surfaceH?:(px:number,py:number)=>number}|null} [heights]
 * @returns {{runs:Array<Array<{x:number,y:number,wy:number,my:number}>>, masts:Array<{fx:number,fy:number,wx:number,wy:number,my:number}>}|null}
 */
export function sampleCurvedCatenaryEdge(map, edge, heights = null) {
  if (!map || !edge || !edge.pts || edge.pts.length < 4) return null;
  const tiles = map.tiles;
  let anyElec = false;
  if (edge.tiles) {
    for (let i = 0; i < edge.tiles.length; i++) {
      const t = tiles[edge.tiles[i]];
      if (t && t.elec && t.rail && !t.tunnel) { anyElec = true; break; }
    }
  }
  if (!anyElec && edge.a >= 0 && tiles[edge.a]?.elec) anyElec = true;
  if (!anyElec && edge.b >= 0 && tiles[edge.b]?.elec) anyElec = true;
  if (!anyElec) return null;

  const P = edge.pts;
  const L = edge.len;
  const n = P.length >> 1;
  const sxArr = new Float32Array(n);
  const syArr = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const px = P[2 * k];
    const py = P[2 * k + 1];
    const h = surfaceLift(heights, px, py, null);
    sxArr[k] = (px - py) * HALF_W;
    syArr[k] = (px + py) * HALF_H - h;
  }

  // Group contiguous electrified polyline segments into wire runs
  const runs = [];
  let curRun = null;
  for (let k = 0; k + 1 < n; k++) {
    const mx = (P[2 * k] + P[2 * k + 2]) * 0.5;
    const my = (P[2 * k + 1] + P[2 * k + 3]) * 0.5;
    if (!isElecAt(map, mx, my)) {
      curRun = null;
      continue;
    }
    const sag0 = Math.sin(((L[k] % MAST_STEP) / MAST_STEP) * Math.PI) * 1.4;
    const sag1 = Math.sin(((L[k + 1] % MAST_STEP) / MAST_STEP) * Math.PI) * 1.4;
    if (!curRun) {
      curRun = [{ x: sxArr[k], y: syArr[k], wy: syArr[k] - POLE, my: syArr[k] - POLE - MESSENGER_LIFT + sag0 }];
      runs.push(curRun);
    }
    curRun.push({ x: sxArr[k + 1], y: syArr[k + 1], wy: syArr[k + 1] - POLE, my: syArr[k + 1] - POLE - MESSENGER_LIFT + sag1 });
  }
  if (!runs.length) return null;

  // Sample masts at uniform arc-length intervals along the smooth curve
  const masts = [];
  const totalLen = L[n - 1];
  if (totalLen > 0.25) {
    let seg = 0;
    for (let s = MAST_PHASE; s < totalLen - 0.15; s += MAST_STEP) {
      while (seg + 1 < n - 1 && L[seg + 1] < s) seg++;
      const sl = L[seg + 1] - L[seg];
      const t = sl > 1e-6 ? Math.max(0, Math.min(1, (s - L[seg]) / sl)) : 0;
      const px = P[2 * seg] + (P[2 * seg + 2] - P[2 * seg]) * t;
      const py = P[2 * seg + 1] + (P[2 * seg + 3] - P[2 * seg + 1]) * t;
      if (!canPlaceMastAt(map, px, py)) continue;
      const wx = sxArr[seg] + (sxArr[seg + 1] - sxArr[seg]) * t;
      const gy = syArr[seg] + (syArr[seg + 1] - syArr[seg]) * t;
      const tx = sxArr[seg + 1] - sxArr[seg];
      const ty = syArr[seg + 1] - syArr[seg];
      const tl = Math.hypot(tx, ty) || 1;
      // Normal perpendicular to the curved track in screen space; prefer upper/back visual side (ny <= 0)
      let nx = -ty / tl;
      let ny = tx / tl;
      if (ny > 0) { nx = -nx; ny = -ny; }
      masts.push({
        fx: wx + nx * MAST_OFFSET,
        fy: gy + ny * MAST_OFFSET * 0.55,
        wx,
        wy: gy - POLE,
        my: gy - POLE - MESSENGER_LIFT,
      });
    }
  }

  return { runs, masts };
}

/**
 * Draw curved overhead catenary wires and masts for all visible electrified smooth rail edges.
 * Called once per frame from `renderer.js` when the smooth net renderer is active.
 */
export function drawCurvedRailCatenary(ctx, map, range, heights, r, alpha = 1) {
  if (!map || !netActive() || alpha <= 0) return;
  const net = getNet(map, 'rail');
  if (!net || !net.edges || !net.edges.length) return;

  const W = map.width;
  const H = map.height;
  const x0 = Math.max(0, (range.x0 | 0) - 1);
  const x1 = Math.min(W - 1, (range.x1 | 0) + 1);
  const y0 = Math.max(0, (range.y0 | 0) - 1);
  const y1 = Math.min(H - 1, (range.y1 | 0) + 1);

  const edgeIds = new Set();
  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    for (let x = x0; x <= x1; x++) {
      const list = net.byTile[row + x];
      if (!list) continue;
      for (let i = 0; i < list.length; i++) edgeIds.add(list[i].e);
    }
  }
  if (!edgeIds.size) return;

  ctx.save();
  if (alpha !== 1) ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const ei of edgeIds) {
    const sampled = sampleCurvedCatenaryEdge(map, net.edges[ei], heights);
    if (!sampled) continue;

    // 1. Masts and cantilever arms (behind/beside the curved wire)
    if (sampled.masts.length) {
      ctx.strokeStyle = POLE_COL;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (const m of sampled.masts) {
        if (r && (m.wx < r.x0 - 48 || m.wx > r.x1 + 48 || m.wy < r.y0 - 48 || m.wy > r.y1 + 48)) continue;
        const topY = m.my - 1;
        // vertical steel mast
        ctx.moveTo(m.fx, m.fy);
        ctx.lineTo(m.fx, topY);
        // upper cantilever arm to messenger wire
        ctx.moveTo(m.fx, topY);
        ctx.lineTo(m.wx, m.my);
        // lower registration arm to contact wire
        ctx.moveTo(m.fx, m.wy + 1.5);
        ctx.lineTo(m.wx, m.wy);
      }
      ctx.stroke();
    }

    // 2. Messenger wire (upper catenary curve)
    ctx.strokeStyle = MESSENGER;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (const run of sampled.runs) {
      ctx.moveTo(run[0].x, run[0].my);
      for (let k = 1; k < run.length; k++) ctx.lineTo(run[k].x, run[k].my);
    }
    ctx.stroke();

    // 3. Contact wire (lower wire directly above the curved rail centreline)
    ctx.strokeStyle = WIRE;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (const run of sampled.runs) {
      ctx.moveTo(run[0].x, run[0].wy);
      for (let k = 1; k < run.length; k++) ctx.lineTo(run[k].x, run[k].wy);
    }
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Per-tile catenary for node tiles (junctions, switches, crossings, stations, depots) or
 * non-net classic mode. Skips tiles covered by `drawCurvedRailCatenary`.
 *
 * @param {CanvasRenderingContext2D} ctx world-space context (tile transform active)
 * @param {object} tile the electrified rail tile (tile.elec)
 * @param {object} east neighbour tile at x+1 (or undefined)
 * @param {object} south neighbour tile at y+1 (or undefined)
 * @param {number} sx tile centre x (iso)
 * @param {number} sy tile centre y (iso, already lifted by centre height)
 * @param {number} [alpha] transparency alpha (1 = normal; OpenTTD TO_CATENARY)
 * @param {any} [map] map (enables smooth-net handoff & 4-arm edge-midpoint wires on nodes)
 * @param {number} [x] tile x
 * @param {number} [y] tile y
 * @param {{surfaceH?:(px:number,py:number)=>number}|null} [heights]
 */
export function drawCatenary(ctx, tile, east, south, sx, sy, alpha = 1, map = null, x = 0, y = 0, heights = null) {
  // Smooth rail edge tiles are drawn continuously along the track curve by drawCurvedRailCatenary
  if (map && netActive() && netCovers(map, 'rail', x, y)) return;

  const top = sy - POLE;
  const px = sx + 7;
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha = alpha; // transparency toggle (UI only)

  if (!tile.signal) {
    // Node mast offset beside the track + cantilever arm over tile centre
    ctx.strokeStyle = POLE_COL;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(px, sy + 1);
    ctx.lineTo(px, top - MESSENGER_LIFT);
    ctx.moveTo(px, top - MESSENGER_LIFT);
    ctx.lineTo(sx, top - MESSENGER_LIFT);
    ctx.moveTo(px, top + 1);
    ctx.lineTo(sx, top);
    ctx.stroke();
  }

  if (map && netActive()) {
    // Draw wires from node centre to each connected electrified edge midpoint so they meet curved edges seamlessly
    ctx.strokeStyle = WIRE;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    const W = map.width, H = map.height;
    for (let i = 0; i < RAIL_DIRS.length; i++) {
      const [bit, dx, dy] = RAIL_DIRS[i];
      if (!(tile.rail & bit)) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nt = map.tiles[ny * W + nx];
      if (!nt || !nt.elec || !nt.rail) continue;
      const mx = x + dx * 0.5;
      const my = y + dy * 0.5;
      const mh = surfaceLift(heights, mx, my, tile);
      const ex = (mx - my) * HALF_W;
      const ey = (mx + my) * HALF_H - mh - POLE;
      ctx.moveTo(sx, top);
      ctx.lineTo(ex, ey);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Legacy / non-net fallback: direct contact wires to E and S electrified neighbours
  ctx.strokeStyle = WIRE;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  if (tile.rail & 2 && east && east.elec) { // E bit
    ctx.moveTo(sx, top);
    ctx.lineTo(sx + HALF_W, top + HALF_H);
  }
  if (tile.rail & 4 && south && south.elec) { // S bit
    ctx.moveTo(sx, top);
    ctx.lineTo(sx - HALF_W, top + HALF_H);
  }
  ctx.stroke();
  ctx.restore();
}

/** Tram bit -> [corner a, corner b] (edge), direction offset; matches transport.js TRAM_EDGE. */
const TRAM_DIRS = [[1, 0, -1, 0, 1], [2, 1, 0, 1, 2], [4, 0, 1, 2, 3], [8, -1, 0, 3, 0]];

/**
 * Overhead wires of tram track (OpenTTD electrified tram track): a pole at the tile centre and a wire from
 * the pole top to each track edge, following the corner heights like the tram rails do.
 * @param {CanvasRenderingContext2D} ctx world-space context (tile transform active)
 * @param {object} tile tile.tram (lazy, track bits N=1 E=2 S=4 W=8)
 * @param {number} sx tile centre x (iso)
 * @param {number} sy tile centre y (iso, already lifted by the centre height)
 * @param {number[]} c corner heights [hN,hE,hS,hW] (levels)
 * @param {number} [alpha] transparency alpha (1 = normal; OpenTTD TO_CATENARY)
 */
export function drawTramWires(ctx, tile, sx, sy, c, alpha = 1) {
  const hc = (c[0] + c[1] + c[2] + c[3]) / 4 * HEIGHT_STEP;
  const top = sy - POLE;
  const px = sx + 4;
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha = alpha; // transparency toggle (UI only)
  ctx.strokeStyle = POLE_COL;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, sy + 2);
  ctx.lineTo(px, top);
  ctx.moveTo(px - 3, top + 1);
  ctx.lineTo(px + 3, top - 1);
  ctx.stroke();
  ctx.strokeStyle = WIRE;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const [bit, dx, dy, a, b] of TRAM_DIRS) {
    if (!(tile.tram & bit)) continue;
    const he = (c[a] + c[b]) / 2 * HEIGHT_STEP;
    const ex = (dx - dy) * HALF_W / 2, ey = (dx + dy) * HALF_H / 2;
    ctx.moveTo(px, top);
    ctx.lineTo(sx + ex, sy + ey - (he - hc) - POLE); // edge height relative to the centre
  }
  ctx.stroke();
  ctx.restore();
}

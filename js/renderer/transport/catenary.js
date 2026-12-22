/**
 * Catenary (electrified rail, cmdElectrify.js) and tram overhead wires:
 *  - Smooth curved rail spans (net/index.js): galvanized steel H-beam masts with concrete
 *    plinths, angled cantilever struts, horizontal registration arms, ceramic insulators,
 *    dual-stroke high-contrast contact wire, parallel upper messenger wire, and vertical
 *    dropper hangers following the exact curved rail polyline and terrain heights,
 *    cut into per-tile pieces (`catenaryPiecesByTile`, `drawCatenaryPiece`).
 *  - Node tiles (junctions, switches, crossings, stations, depots) or classic non-net mode:
 *    matching H-beam mast, ceramic insulators, dual-stroke contact + messenger wires, and
 *    dropper hangers connecting to each electrified neighbour's shared tile-edge midpoint
 *    (`drawCatenary`), joining curved edge wires with zero gap.
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';
import { getNet, netCovers } from '../net/index.js';
import { netActive } from '../net/state.js';
import { signalPostSideSign } from './signals.js';

const POLE = 13;            // contact wire height above rail surface (px)
const MESSENGER_LIFT = 4.2; // messenger wire height above contact wire at masts (px)
const MESSENGER_SAG = 1.4;  // max mid-span catenary sag of messenger wire (px)
const MAST_STEP = 1.25;     // arc-length spacing between masts along curved rail (tiles)
const MAST_PHASE = 0.5;     // initial arc-length offset for first mast on an edge (tiles)
const DROPPER_STEP = 0.45;  // arc-length spacing between vertical dropper hangers (tiles)
const MAST_OFFSET = 9.0;    // lateral screen offset of mast foot from rail centreline (px)

// Galvanized steel H-beam masts & portal cantilevers
const MAST_SHADOW = 'rgba(15, 23, 42, 0.35)';
const PLINTH_FILL = '#94a3b8';
const PLINTH_EDGE = '#475569';
const MAST_CORE = '#475569';
const MAST_HIGHLIGHT = '#cbd5e1';
const INSULATOR_OUTER = '#38bdf8';
const INSULATOR_INNER = '#e0f2fe';

// High-contrast dual-stroke overhead wires & vertical dropper hangers
const WIRE_CASING = 'rgba(12, 16, 24, 0.58)';
const WIRE_CORE = '#e2e8f0';
const MESSENGER_CASING = 'rgba(12, 16, 24, 0.36)';
const MESSENGER_CORE = '#94a3b8';
const DROPPER_CASING = 'rgba(12, 16, 24, 0.38)';
const DROPPER_CORE = '#cbd5e1';

// Tram overhead wire palette
const TRAM_POLE_COL = '#5b5f68';
const TRAM_WIRE_COL = '#15151c';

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

function isElecParallel(map, x, y, axisBits) {
  if (!map || !map.tiles || x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  const t = map.tiles[y * map.width + x];
  return !!(t && t.elec && t.rail && !t.tunnel && !t.building && (t.rail & axisBits));
}

/**
 * Messenger wire sag at arc-length `s` along an edge of length `totalLen`.
 * Zero at masts (MAST_PHASE + k * MAST_STEP) and tapered to zero at edge endpoints
 * so the messenger wire meets node tiles and mast insulators cleanly.
 */
function messengerSag(s, totalLen) {
  const phase = (((s - MAST_PHASE) % MAST_STEP) + MAST_STEP) % MAST_STEP;
  const edgeTaper = totalLen > 0.01 ? Math.min(1, s / 0.35, (totalLen - s) / 0.35) : 0;
  return Math.sin((phase / MAST_STEP) * Math.PI) * MESSENGER_SAG * Math.max(0, edgeTaper);
}

/**
 * Draw galvanized steel H-beam masts, concrete base plinths, ground shadows,
 * angled cantilever support struts, and horizontal registration arms for a list of masts.
 */
function drawMastBatch(ctx, masts) {
  if (!masts.length) return;
  const poles = [];
  const singles = [];
  const portals = [];
  for (let i = 0; i < masts.length; i++) {
    const m = masts[i];
    poles.push({ fx: m.fx, fy: m.fy, topY: m.my - 1.4 });
    if (m.isPortal) {
      poles.push({ fx: m.fx2, fy: m.fy2, topY: m.my2 - 1.4 });
      portals.push(m);
    } else {
      singles.push(m);
    }
  }

  // 1. Subtle ground shadow ticks under each mast base
  ctx.strokeStyle = MAST_SHADOW;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let i = 0; i < poles.length; i++) {
    const p = poles[i];
    ctx.moveTo(p.fx, p.fy + 0.4);
    ctx.lineTo(p.fx + 4.4, p.fy + 2.0);
  }
  ctx.stroke();

  // 2. Small concrete base plinths
  ctx.fillStyle = PLINTH_FILL;
  ctx.beginPath();
  for (let i = 0; i < poles.length; i++) {
    const p = poles[i];
    ctx.moveTo(p.fx - 2.1, p.fy - 0.8);
    ctx.lineTo(p.fx + 2.1, p.fy - 0.8);
    ctx.lineTo(p.fx + 2.4, p.fy + 1.3);
    ctx.lineTo(p.fx - 2.4, p.fy + 1.3);
    ctx.closePath();
  }
  ctx.fill();

  ctx.strokeStyle = PLINTH_EDGE;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (let i = 0; i < poles.length; i++) {
    const p = poles[i];
    ctx.moveTo(p.fx - 2.4, p.fy + 1.3);
    ctx.lineTo(p.fx + 2.4, p.fy + 1.3);
  }
  ctx.stroke();

  // 3. Galvanized steel H-beam mast dark core (~2.6px wide)
  ctx.strokeStyle = MAST_CORE;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let i = 0; i < poles.length; i++) {
    const p = poles[i];
    ctx.moveTo(p.fx, p.fy);
    ctx.lineTo(p.fx, p.topY);
  }
  ctx.stroke();

  // 4. Galvanized H-beam bright metallic flange highlight edge
  ctx.strokeStyle = MAST_HIGHLIGHT;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (let i = 0; i < poles.length; i++) {
    const p = poles[i];
    ctx.moveTo(p.fx - 0.75, p.fy - 0.6);
    ctx.lineTo(p.fx - 0.75, p.topY + 0.4);
  }
  ctx.stroke();

  // 5. Single-track cantilever stays + registration arms
  if (singles.length) {
    ctx.strokeStyle = MAST_CORE;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    for (let i = 0; i < singles.length; i++) {
      const m = singles[i];
      const topY = m.my - 1.2;
      ctx.moveTo(m.fx, topY);
      ctx.lineTo(m.wx, m.my);
      ctx.moveTo(m.fx, m.wy + 2.8);
      ctx.lineTo(m.wx, m.my);
      ctx.moveTo(m.fx, m.wy + 0.4);
      ctx.lineTo(m.wx, m.wy);
    }
    ctx.stroke();

    ctx.strokeStyle = MAST_HIGHLIGHT;
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    for (let i = 0; i < singles.length; i++) {
      const m = singles[i];
      const topY = m.my - 1.2;
      ctx.moveTo(m.fx, topY - 0.35);
      ctx.lineTo(m.wx, m.my - 0.35);
      ctx.moveTo(m.fx, m.wy + 0.05);
      ctx.lineTo(m.wx, m.wy - 0.3);
    }
    ctx.stroke();
  }

  // 6. Multi-track overhead portal gantry truss beams & dual drop-insulators
  if (portals.length) {
    ctx.strokeStyle = MAST_CORE;
    ctx.lineWidth = 1.55;
    ctx.beginPath();
    for (let i = 0; i < portals.length; i++) {
      const m = portals[i];
      const t1 = m.my - 2.2;
      const t2 = m.my2 - 2.2;
      // Upper & lower steel truss chords
      ctx.moveTo(m.fx, t1 - 1.6);
      ctx.lineTo(m.fx2, t2 - 1.6);
      ctx.moveTo(m.fx, t1 + 0.6);
      ctx.lineTo(m.fx2, t2 + 0.6);
      // Truss web ticks
      for (let k = 1; k <= 4; k++) {
        const f = k / 5;
        const bx = m.fx + (m.fx2 - m.fx) * f;
        const by = t1 + (t2 - t1) * f;
        ctx.moveTo(bx, by - 1.6);
        ctx.lineTo(bx, by + 0.6);
      }
      // Dual drop-insulator struts to both tracks
      ctx.moveTo(m.wx, m.my - 1.6);
      ctx.lineTo(m.wx, m.wy);
      ctx.moveTo(m.wx2, m.my2 - 1.6);
      ctx.lineTo(m.wx2, m.wy2);
    }
    ctx.stroke();

    ctx.strokeStyle = MAST_HIGHLIGHT;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let i = 0; i < portals.length; i++) {
      const m = portals[i];
      ctx.moveTo(m.fx, m.my - 4.1);
      ctx.lineTo(m.fx2, m.my2 - 4.1);
    }
    ctx.stroke();
  }
}

/**
 * Draw bright sky-blue/white ceramic insulator dots where overhead wires attach to cantilevers/portals.
 */
function drawInsulatorBatch(ctx, masts) {
  if (!masts.length) return;

  ctx.fillStyle = INSULATOR_OUTER;
  ctx.beginPath();
  for (let i = 0; i < masts.length; i++) {
    const m = masts[i];
    ctx.moveTo(m.wx + 1.55, m.my);
    ctx.arc(m.wx, m.my, 1.55, 0, Math.PI * 2);
    ctx.moveTo(m.wx + 1.45, m.wy);
    ctx.arc(m.wx, m.wy, 1.45, 0, Math.PI * 2);
    if (m.isPortal) {
      ctx.moveTo(m.wx2 + 1.55, m.my2);
      ctx.arc(m.wx2, m.my2, 1.55, 0, Math.PI * 2);
      ctx.moveTo(m.wx2 + 1.45, m.wy2);
      ctx.arc(m.wx2, m.wy2, 1.45, 0, Math.PI * 2);
    }
  }
  ctx.fill();

  ctx.fillStyle = INSULATOR_INNER;
  ctx.beginPath();
  for (let i = 0; i < masts.length; i++) {
    const m = masts[i];
    ctx.moveTo(m.wx + 0.85, m.my);
    ctx.arc(m.wx, m.my, 0.85, 0, Math.PI * 2);
    ctx.moveTo(m.wx + 0.8, m.wy);
    ctx.arc(m.wx, m.wy, 0.8, 0, Math.PI * 2);
    if (m.isPortal) {
      ctx.moveTo(m.wx2 + 0.85, m.my2);
      ctx.arc(m.wx2, m.my2, 0.85, 0, Math.PI * 2);
      ctx.moveTo(m.wx2 + 0.8, m.wy2);
      ctx.arc(m.wx2, m.wy2, 0.8, 0, Math.PI * 2);
    }
  }
  ctx.fill();
}

/**
 * Pure geometry sampler for one smooth rail net edge's curved catenary wires, masts, and droppers.
 * Used by `catenaryPiecesByTile`.
 * @param {any} map
 * @param {{pts:Float32Array, len:Float32Array, tiles?:Int32Array, a?:number, b?:number}} edge
 * @param {{surfaceH?:(px:number,py:number)=>number}|null} [heights]
 * @returns {{runs:Array<Array<{x:number,y:number,wy:number,my:number}>>, masts:Array<{fx:number,fy:number,wx:number,wy:number,my:number}>, droppers:Array<{x:number,wy:number,my:number}>}|null}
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
  const totalLen = L[n - 1];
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
  const tileAt = (px, py) => Math.round(py) * map.width + Math.round(px);
  let curRun = null;
  for (let k = 0; k + 1 < n; k++) {
    const mx = (P[2 * k] + P[2 * k + 2]) * 0.5;
    const my = (P[2 * k + 1] + P[2 * k + 3]) * 0.5;
    if (!isElecAt(map, mx, my)) {
      curRun = null;
      continue;
    }
    const sag0 = messengerSag(L[k], totalLen);
    const sag1 = messengerSag(L[k + 1], totalLen);
    if (!curRun) {
      curRun = [{ x: sxArr[k], y: syArr[k], wy: syArr[k] - POLE, my: syArr[k] - POLE - MESSENGER_LIFT + sag0 }];
      runs.push(curRun);
    }
    // `tile`: the tile the piece ending at this point lies on (the depth sort paints wires tile by tile)
    curRun.push({ x: sxArr[k + 1], y: syArr[k + 1], wy: syArr[k + 1] - POLE, my: syArr[k + 1] - POLE - MESSENGER_LIFT + sag1, tile: tileAt(mx, my) });
  }
  if (!runs.length) return null;

  // Sample masts at uniform arc-length intervals along the smooth curve
  const masts = [];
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
      // Check for adjacent parallel electrified track along perpendicular tile axis
      const tdx = P[2 * seg + 2] - P[2 * seg];
      const tdy = P[2 * seg + 3] - P[2 * seg + 1];
      const alongU = Math.abs(tdx) >= Math.abs(tdy);
      const axisBits = alongU ? 10 : 5;
      const pdx = alongU ? 0 : 1;
      const pdy = alongU ? 1 : 0;
      const tx0 = Math.round(px);
      const ty0 = Math.round(py);
      if (isElecParallel(map, tx0 - pdx, ty0 - pdy, axisBits)) continue;
      if (isElecParallel(map, tx0 + pdx, ty0 + pdy, axisBits)) {
        const px2 = px + pdx;
        const py2 = py + pdy;
        const h2 = surfaceLift(heights, px2, py2, null);
        const wx2 = (px2 - py2) * HALF_W;
        const gy2 = (px2 + py2) * HALF_H - h2;
        const ox = wx2 - wx;
        const oy = gy2 - gy;
        const ol = Math.hypot(ox, oy) || 1;
        const ux = ox / ol;
        const uy = oy / ol;
        masts.push({
          tile: tileAt(px, py),
          isPortal: true,
          fx: wx - ux * MAST_OFFSET,
          fy: gy - uy * MAST_OFFSET * 0.55,
          fx2: wx2 + ux * MAST_OFFSET,
          fy2: gy2 + uy * MAST_OFFSET * 0.55,
          wx,
          wy: gy - POLE,
          my: gy - POLE - MESSENGER_LIFT,
          wx2,
          wy2: gy2 - POLE,
          my2: gy2 - POLE - MESSENGER_LIFT,
        });
        continue;
      }
      // Normal perpendicular to the curved track in screen space; prefer upper/back visual side (ny <= 0)
      let nx = -ty / tl;
      let ny = tx / tl;
      if (ny > 0) { nx = -nx; ny = -ny; }
      masts.push({
        tile: tileAt(px, py),
        fx: wx + nx * MAST_OFFSET,
        fy: gy + ny * MAST_OFFSET * 0.55,
        wx,
        wy: gy - POLE,
        my: gy - POLE - MESSENGER_LIFT,
      });
    }
  }

  // Sample vertical dropper hangers connecting messenger wire to contact wire every ~0.45 tiles
  const droppers = [];
  if (totalLen > 0.2) {
    let seg = 0;
    for (let s = DROPPER_STEP * 0.5; s < totalLen - 0.1; s += DROPPER_STEP) {
      while (seg + 1 < n - 1 && L[seg + 1] < s) seg++;
      const sl = L[seg + 1] - L[seg];
      const t = sl > 1e-6 ? Math.max(0, Math.min(1, (s - L[seg]) / sl)) : 0;
      const px = P[2 * seg] + (P[2 * seg + 2] - P[2 * seg]) * t;
      const py = P[2 * seg + 1] + (P[2 * seg + 3] - P[2 * seg + 1]) * t;
      if (!isElecAt(map, px, py)) continue;
      const x = sxArr[seg] + (sxArr[seg + 1] - sxArr[seg]) * t;
      const gy = syArr[seg] + (syArr[seg + 1] - syArr[seg]) * t;
      const sag = messengerSag(s, totalLen);
      droppers.push({
        tile: tileAt(px, py),
        x,
        wy: gy - POLE,
        my: gy - POLE - MESSENGER_LIFT + sag,
      });
    }
  }

  return { runs, masts, droppers };
}

/**
 * Curved catenary of the smooth rail net cut into per-tile pieces, so that wires, droppers and masts can be
 * painted with their tile in the depth-sorted world pass (buildings in front of the track cover them).
 * @param {{x0:number,y0:number,x1:number,y1:number}} area tiles to cover
 * @returns {Map<number, {runs:any[][], masts:any[], droppers:any[]}>|null} tile index -> pieces
 */
export function catenaryPiecesByTile(map, area, heights) {
  if (!map || !netActive()) return null;
  const net = getNet(map, 'rail');
  if (!net?.edges?.length) return null;
  const W = map.width;
  const inArea = (k) => { const x = k % W, y = (k - x) / W; return x >= area.x0 && x <= area.x1 && y >= area.y0 && y <= area.y1; };
  const edgeIds = new Set();
  // one tile of margin: a curve may cross a tile that does not list its edge
  for (let y = Math.max(0, area.y0 - 1); y <= Math.min(map.height - 1, area.y1 + 1); y++) {
    for (let x = Math.max(0, area.x0 - 1); x <= Math.min(W - 1, area.x1 + 1); x++) {
      for (const hit of net.byTile[y * W + x] || []) edgeIds.add(hit.e);
    }
  }
  const out = new Map();
  const at = (k) => {
    let p = out.get(k);
    if (!p) out.set(k, p = { runs: [], masts: [], droppers: [] });
    return p;
  };
  for (const ei of edgeIds) {
    const sampled = sampleCurvedCatenaryEdge(map, net.edges[ei], heights);
    if (!sampled) continue;
    for (const run of sampled.runs) {
      let piece = null, tile = -1;
      for (let k = 1; k < run.length; k++) {
        if (run[k].tile !== tile) {
          tile = run[k].tile;
          piece = inArea(tile) ? [run[k - 1]] : null;
          if (piece) at(tile).runs.push(piece);
        }
        piece?.push(run[k]);
      }
    }
    for (const m of sampled.masts) if (inArea(m.tile)) at(m.tile).masts.push(m);
    for (const d of sampled.droppers) if (inArea(d.tile)) at(d.tile).droppers.push(d);
  }
  return out;
}

/** Paint one tile's pieces of the curved catenary (ctx in world coordinates). */
export function drawCatenaryPiece(ctx, sampled, alpha = 1) {
  if (!sampled || alpha <= 0) return;
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Galvanized steel H-beam masts, plinths, shadows, and portal cantilevers
  if (sampled.masts.length) {
    drawMastBatch(ctx, sampled.masts);
  }

  // 2. Vertical dropper hangers connecting upper messenger wire to lower contact wire
  if (sampled.droppers.length) {
    const visDroppers = sampled.droppers;
    ctx.strokeStyle = DROPPER_CASING;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    for (let i = 0; i < visDroppers.length; i++) {
      const d = visDroppers[i];
      ctx.moveTo(d.x, d.my);
      ctx.lineTo(d.x, d.wy);
    }
    ctx.stroke();

    ctx.strokeStyle = DROPPER_CORE;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < visDroppers.length; i++) {
      const d = visDroppers[i];
      ctx.moveTo(d.x, d.my);
      ctx.lineTo(d.x, d.wy);
    }
    ctx.stroke();
  }

  // 3. Parallel upper catenary messenger wire (subtle dark backing + metallic #94a3b8)
  ctx.strokeStyle = MESSENGER_CASING;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  for (const run of sampled.runs) {
    ctx.moveTo(run[0].x, run[0].my);
    for (let k = 1; k < run.length; k++) ctx.lineTo(run[k].x, run[k].my);
  }
  ctx.stroke();

  ctx.strokeStyle = MESSENGER_CORE;
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  for (const run of sampled.runs) {
    ctx.moveTo(run[0].x, run[0].my);
    for (let k = 1; k < run.length; k++) ctx.lineTo(run[k].x, run[k].my);
  }
  ctx.stroke();

  // 4. Dual-stroke high-contrast contact wire (dark outline + bright copper-silver core)
  ctx.strokeStyle = WIRE_CASING;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (const run of sampled.runs) {
    ctx.moveTo(run[0].x, run[0].wy);
    for (let k = 1; k < run.length; k++) ctx.lineTo(run[k].x, run[k].wy);
  }
  ctx.stroke();

  ctx.strokeStyle = WIRE_CORE;
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  for (const run of sampled.runs) {
    ctx.moveTo(run[0].x, run[0].wy);
    for (let k = 1; k < run.length; k++) ctx.lineTo(run[k].x, run[k].wy);
  }
  ctx.stroke();

  // 5. Sky-blue/white ceramic insulator accents at cantilever wire attachment points
  if (sampled.masts.length) {
    drawInsulatorBatch(ctx, sampled.masts);
  }

  ctx.restore();
}

/**
 * Per-tile catenary for node tiles (junctions, switches, crossings, stations, depots) or
 * non-net classic mode. Skips tiles covered by the curved catenary.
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
  // Smooth rail edge tiles are drawn along the track curve by drawCatenaryPiece
  if (map && netActive() && netCovers(map, 'rail', x, y)) return;

  const top = sy - POLE;
  const mTop = top - MESSENGER_LIFT;
  const mastSide = tile.signal ? -signalPostSideSign.value : 1;
  const px = sx + 7 * mastSide;
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha = alpha; // transparency toggle (UI only)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Legacy minimal call without map (preserves 2-stroke contract for transparency unit tests)
  if (!map) {
    const mast = [{ fx: px, fy: sy + 1, wx: sx, wy: top, my: mTop }];
    if (mast.length) {
      // Concrete plinth (fill)
      ctx.fillStyle = PLINTH_FILL;
      ctx.beginPath();
      ctx.moveTo(px - 2.1, sy + 0.2);
      ctx.lineTo(px + 2.1, sy + 0.2);
      ctx.lineTo(px + 2.4, sy + 2.3);
      ctx.lineTo(px - 2.4, sy + 2.3);
      ctx.closePath();
      ctx.fill();

      // Mast + cantilever + registration arm (1 stroke)
      ctx.strokeStyle = MAST_CORE;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(px, sy + 1);
      ctx.lineTo(px, mTop - 1.2);
      ctx.moveTo(px, mTop - 1.2);
      ctx.lineTo(sx, mTop);
      ctx.moveTo(px, top + 2.6);
      ctx.lineTo(sx, mTop);
      ctx.moveTo(px, top + 0.4);
      ctx.lineTo(sx, top);
      ctx.stroke();
    }

    // Contact wires to E and S electrified neighbours (1 stroke)
    ctx.strokeStyle = WIRE_CORE;
    ctx.lineWidth = 1.35;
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

    if (mast.length) drawInsulatorBatch(ctx, mast);
    ctx.restore();
    return;
  }

  // Full Wave 15B node / junction / station / classic rendering matching curved spans
  let nodeMasts = [{ fx: px, fy: sy + 1, wx: sx, wy: top, my: mTop }];
  if (!tile.signal && (tile.rail === 10 || tile.rail === 5)) {
    const alongU = tile.rail === 10;
    const axisBits = alongU ? 10 : 5;
    const pdx = alongU ? 0 : 1;
    const pdy = alongU ? 1 : 0;
    if (isElecParallel(map, x - pdx, y - pdy, axisBits)) {
      nodeMasts = [];
    } else if (isElecParallel(map, x + pdx, y + pdy, axisBits)) {
      const px2 = x + pdx;
      const py2 = y + pdy;
      const h2 = surfaceLift(heights, px2, py2, map.tiles[py2 * map.width + px2]);
      const sx2 = (px2 - py2) * HALF_W;
      const gy2 = (px2 + py2) * HALF_H - h2;
      const ox = sx2 - sx;
      const oy = gy2 - sy;
      const ol = Math.hypot(ox, oy) || 1;
      const ux = ox / ol;
      const uy = oy / ol;
      nodeMasts = [{
        isPortal: true,
        fx: sx - ux * MAST_OFFSET,
        fy: sy - uy * MAST_OFFSET * 0.55,
        fx2: sx2 + ux * MAST_OFFSET,
        fy2: gy2 + uy * MAST_OFFSET * 0.55,
        wx: sx,
        wy: top,
        my: mTop,
        wx2: sx2,
        wy2: gy2 - POLE,
        my2: gy2 - POLE - MESSENGER_LIFT,
      }];
    }
  }
  if (nodeMasts.length) {
    drawMastBatch(ctx, nodeMasts);
  }

  // Gather connected wire arms (4-way half-tile midpoints in smooth-net mode; E/S full spans in classic mode)
  const arms = [];
  if (netActive()) {
    const W = map.width;
    const H = map.height;
    for (let i = 0; i < RAIL_DIRS.length; i++) {
      const [bit, dx, dy] = RAIL_DIRS[i];
      if (!(tile.rail & bit)) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nt = map.tiles[ny * W + nx];
      if (!nt || !nt.elec || !nt.rail) continue;
      const mx = x + dx * 0.5;
      const my = y + dy * 0.5;
      const mh = surfaceLift(heights, mx, my, tile);
      const ex = (mx - my) * HALF_W;
      const ey = (mx + my) * HALF_H - mh - POLE;
      arms.push({ ex, ey, emy: ey - MESSENGER_LIFT });
    }
  } else {
    if (tile.rail & 2 && east && east.elec) {
      arms.push({ ex: sx + HALF_W, ey: top + HALF_H, emy: mTop + HALF_H });
    }
    if (tile.rail & 4 && south && south.elec) {
      arms.push({ ex: sx - HALF_W, ey: top + HALF_H, emy: mTop + HALF_H });
    }
  }

  if (arms.length) {
    // Vertical dropper hangers at mid-arm
    ctx.strokeStyle = DROPPER_CASING;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i];
      const dx = (sx + a.ex) * 0.5;
      ctx.moveTo(dx, (mTop + a.emy) * 0.5);
      ctx.lineTo(dx, (top + a.ey) * 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = DROPPER_CORE;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i];
      const dx = (sx + a.ex) * 0.5;
      ctx.moveTo(dx, (mTop + a.emy) * 0.5);
      ctx.lineTo(dx, (top + a.ey) * 0.5);
    }
    ctx.stroke();

    // Parallel upper messenger wire
    ctx.strokeStyle = MESSENGER_CASING;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i];
      ctx.moveTo(sx, mTop);
      ctx.lineTo(a.ex, a.emy);
    }
    ctx.stroke();

    ctx.strokeStyle = MESSENGER_CORE;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i];
      ctx.moveTo(sx, mTop);
      ctx.lineTo(a.ex, a.emy);
    }
    ctx.stroke();

    // Dual-stroke high-contrast contact wire
    ctx.strokeStyle = WIRE_CASING;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i];
      ctx.moveTo(sx, top);
      ctx.lineTo(a.ex, a.ey);
    }
    ctx.stroke();

    ctx.strokeStyle = WIRE_CORE;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i];
      ctx.moveTo(sx, top);
      ctx.lineTo(a.ex, a.ey);
    }
    ctx.stroke();
  }

  // Ceramic insulator accents on the node mast cantilever tips
  if (nodeMasts.length) {
    drawInsulatorBatch(ctx, nodeMasts);
  }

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
  ctx.lineCap = 'round';
  // Concrete pole plinth
  ctx.fillStyle = PLINTH_FILL;
  ctx.fillRect(px - 1.8, sy + 0.6, 3.6, 1.8);
  ctx.strokeStyle = PLINTH_EDGE;
  ctx.lineWidth = 0.6;
  ctx.strokeRect(px - 1.8, sy + 0.6, 3.6, 1.8);
  // Tram pole + short cantilever bracket arm
  ctx.strokeStyle = TRAM_POLE_COL;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, sy + 1.5);
  ctx.lineTo(px, top - 1);
  ctx.moveTo(px, top);
  ctx.lineTo(sx, top);
  ctx.moveTo(px, top + 2.8);
  ctx.lineTo(sx + 0.5, top);
  ctx.stroke();

  const wireSegs = [];
  for (const [bit, dx, dy, a, b] of TRAM_DIRS) {
    if (!(tile.tram & bit)) continue;
    const he = (c[a] + c[b]) / 2 * HEIGHT_STEP;
    const ex = (dx - dy) * HALF_W / 2, ey = (dx + dy) * HALF_H / 2;
    wireSegs.push([sx + ex, sy + ey - (he - hc) - POLE]);
  }
  if (wireSegs.length) {
    // Dual-stroke WIRE_CASING + #cbd5e1 WIRE_CORE
    ctx.strokeStyle = WIRE_CASING;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    for (let i = 0; i < wireSegs.length; i++) {
      ctx.moveTo(sx, top);
      ctx.lineTo(wireSegs[i][0], wireSegs[i][1]);
    }
    ctx.stroke();

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    for (let i = 0; i < wireSegs.length; i++) {
      ctx.moveTo(sx, top);
      ctx.lineTo(wireSegs[i][0], wireSegs[i][1]);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** World rect holding everything drawCatenaryPiece paints for one tile's pieces. */
export function catenaryPieceBounds(piece) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const run of piece.runs) for (const p of run) { add(p.x, p.my); add(p.x, p.y); }
  for (const d of piece.droppers) add(d.x, d.my);
  for (const m of piece.masts) {
    add(m.fx, m.fy); add(m.fx, m.my - 4); add(m.wx, m.wy);
    if (m.isPortal) { add(m.fx2, m.fy2); add(m.fx2, m.my2 - 4); add(m.wx2, m.wy2); }
  }
  return { x: x0 - 6, y: y0 - 4, w: x1 - x0 + 12, h: y1 - y0 + 8 };
}

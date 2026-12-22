/**
 * Network graph for the smooth road/rail renderer (render-only; the simulation keeps 4-dir tile bits).
 * getNet(map, kind) traces the tile-bit network into EDGES between NODES and caches the result.
 *  - node tile: connection degree != 2, any building (station/depot/landmark), road+rail crossing,
 *    rail tunnel (bridges over water are edge tiles: the net draws a continuous deck). Nodes keep the old per-tile sprites; edges start/end at the node tile's
 *    edge midpoint, axis-aligned, so ribbons join the node sprites.
 *  - edge: { pts: Float32Array [x0,y0,x1,y1,...] (tile units, tile (x,y) centre = (x,y), edges at ±0.5),
 *            len: Float32Array cumulative arc length per point, tiles: Int32Array interior tile indices in order,
 *            a, b: node tile index at each end (-1 for a closed loop), cls: road class (tile.avenue|0),
 *            lanes: visual lane count of the first tile (config/transport/roadTypes.js visualLanes),
 *            freeA / freeB: true when that end is a free road dead end drawn by the ribbon (round cap, tile covered) }
 *  - road lane change: a degree-2 road tile with a connected neighbour of fewer visual lanes is a node (see laneStep).
 *  - byTile[i]: array of { e, i0, i1 } point-index spans of edges whose ribbon may touch tile i (or undefined).
 *  - covered: Uint8Array, 1 for tiles drawn by the net (edge interior tiles).
 * Raw path = tile-boundary midpoints; fit.js smoothPath() turns it into Locomotion-style geometry.
 */
import { smoothPath } from './fit.js';
import { shapeRuns, shapeKey, ellipseRun, ellipseLoop, ellipsePoint, spurIntoRing } from './shapeFit.js';
import { visualLanes, carriageHalfWidth } from '../../config/transport/roadTypes.js';

const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0], BIT = [1, 2, 4, 8], OPP = [2, 3, 0, 1];
const cache = new WeakMap();
/** Ribbon half-width margin (tile units) used for byTile. */
const RIBBON_MARGIN = 0.6; // > highway half width + parapet (0.53): SVG ribbons must reach every tile they overlap

function bitsOf(t, kind) {
  // OpenTTD-style deck over track (tile.overBridge = deck layer): the deck is drawn apart, the ground track stays
  if (kind === 'rail') return (t.tunnel || (t.bridgeDeck !== undefined && t.overBridge !== 'road')) ? 0 : (t.rail | 0);
  return t.overBridge === 'road' ? 0 : (t.road | 0);
}

/**
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {'road'|'rail'} kind
 */
export function getNet(map, kind) {
  let c = cache.get(map);
  if (!c) { c = {}; cache.set(map, c); }
  return c[kind] || (c[kind] = build(map, kind));
}

/** Drop cached nets (after any build/demolish command). */
export function invalidateNet(map) { if (map) cache.delete(map); }

/**
 * Drop only one kind's cached net (road/rail), e.g. a rail build must not rebuild the road graph.
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {'road'|'rail'} kind
 */
export function invalidateNetKind(map, kind) {
  const c = map && cache.get(map);
  if (c && c[kind]) delete c[kind];
}

/**
 * Net kinds whose tiles are touched by a command area (widened by one tile: a build connects to its
 * neighbours, and the net's node/edge classification reads them). Pure; used to scope invalidation.
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {{x0:number,y0:number,x1:number,y1:number}} area
 * @returns {{road:boolean,rail:boolean}}
 */
export function netKindsInArea(map, area) {
  const out = { road: false, rail: false };
  if (!map || !area) { out.road = out.rail = true; return out; }
  const W = map.width, H = map.height;
  const x0 = Math.max(0, Math.min(area.x0, area.x1) - 1), x1 = Math.min(W - 1, Math.max(area.x0, area.x1) + 1);
  const y0 = Math.max(0, Math.min(area.y0, area.y1) - 1), y1 = Math.min(H - 1, Math.max(area.y0, area.y1) + 1);
  for (let y = y0; y <= y1 && !(out.road && out.rail); y++) {
    for (let x = x0; x <= x1; x++) {
      const t = map.tiles[y * W + x];
      if (!t) continue;
      if (t.road || t.tram) out.road = true;
      if (t.rail || t.tunnelPortal || t.playerTunnel) out.rail = true;
      if (out.road && out.rail) break;
    }
  }
  return out;
}

/** Whether a cached net has edge spans overlapping an area (widened by the ribbon margin/tile). */
function netTouchesArea(net, map, area, pad = 2) {
  if (!net) return false;
  const W = map.width, H = map.height;
  const x0 = Math.max(0, Math.min(area.x0, area.x1) - pad), x1 = Math.min(W - 1, Math.max(area.x0, area.x1) + pad);
  const y0 = Math.max(0, Math.min(area.y0, area.y1) - pad), y1 = Math.min(H - 1, Math.max(area.y0, area.y1) + pad);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      // adjacent node-to-node edges have no interior tile in byTile: check node tiles too
      if ((net.byTile && net.byTile[i]) || (net.nodes && net.nodes[i])) return true;
    }
  }
  return false;
}

/**
 * Tiles of every cached edge (road and rail) whose ribbon touches an area (widened by `pad`), plus their end
 * nodes. A build that adds a junction or extends a dead end re-fits the WHOLE edge (e.g. a straight diagonal
 * gets an axis lead at its new junction, shifting the line along its full length), so the ground chunks of the
 * edge's far tiles must be repainted too, not only the chunks around the build. Reads the cache only (no build).
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {{x0:number,y0:number,x1:number,y1:number}} area
 * @returns {number[]} tile indices (unordered, unique)
 */
export function netEdgeTilesInArea(map, area, pad = 1) {
  const c = map && cache.get(map);
  if (!c || !area) return [];
  const W = map.width, H = map.height;
  const x0 = Math.max(0, Math.min(area.x0, area.x1) - pad), x1 = Math.min(W - 1, Math.max(area.x0, area.x1) + pad);
  const y0 = Math.max(0, Math.min(area.y0, area.y1) - pad), y1 = Math.min(H - 1, Math.max(area.y0, area.y1) + pad);
  const out = new Set();
  for (const kind of ['road', 'rail']) {
    const net = c[kind];
    if (!net) continue;
    const hit = new Set();
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const list = net.byTile[y * W + x];
      if (list) for (const sp of list) hit.add(sp.e);
    }
    for (const ei of hit) {
      const e = net.edges[ei];
      for (const t of e.tiles) out.add(t);
      if (e.a >= 0) out.add(e.a);
      if (e.b >= 0) out.add(e.b);
    }
  }
  return [...out];
}

/** Drop the cached nets touched by an area (road/rail), leaving the other kind cached. */
export function invalidateNetArea(map, area) {
  if (!map || !area) { invalidateNet(map); return; }
  const kinds = netKindsInArea(map, area);
  const c = cache.get(map);
  if (kinds.road || netTouchesArea(c && c.road, map, area)) invalidateNetKind(map, 'road');
  if (kinds.rail || netTouchesArea(c && c.rail, map, area)) invalidateNetKind(map, 'rail');
}

/** Whether tile (x,y) is drawn by the net for `kind`. */
export function netCovers(map, kind, x, y) {
  return getNet(map, kind).covered[y * map.width + x] === 1;
}

function build(map, kind) {
  const W = map.width, H = map.height, n = W * H, T = map.tiles;
  const conn = new Uint8Array(n); // mutual connections
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, b = bitsOf(T[i], kind);
    if (!b) continue;
    let m = 0;
    for (let d = 0; d < 4; d++) {
      if (!(b & BIT[d])) continue;
      const nx = x + DX[d], ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (bitsOf(T[ny * W + nx], kind) & BIT[OPP[d]]) m |= BIT[d];
    }
    conn[i] = m;
  }
  const isNode = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!conn[i]) continue;
    const t = T[i], m = conn[i];
    const deg = (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);
    // Metro tunnels run underground: for the road net a tunnel tile is plain street (otherwise every street over a
    // metro line broke into per-tile sprites and drew staircases); surface road+rail crossings stay nodes.
    const crossing = (t.road | 0) && (t.rail | 0) && (kind === 'rail' || !t.tunnel);
    if (deg !== 2 || t.building || crossing || (kind === 'rail' && t.tunnel)) isNode[i] = 1; // water = bridge: drawn by the net
    else if (kind === 'road' && laneStep(T, W, i, m)) isNode[i] = 1; // lane change: the wider tile hosts the taper
    else if (kind === 'rail' && trkStep(T, W, i, m)) isNode[i] = 1; // track type transition (plain / monorail / maglev)
  }
  // through junctions (road): a junction on a stored Circle / Curve ring (two of its arms lead to tiles of one shape)
  // stays a graph node, but the ring is drawn on its ellipse straight across the tile and the joining roads run
  // into the ring (spurIntoRing), instead of an axis-aligned junction sprite: with roads joining every tile or two,
  // the sprites turned the side of a circle into a straight staircase. thrArms = the two ring arm bits.
  const thrArms = new Uint8Array(n);
  const thrG = new Map(); // tile -> ring ellipse
  if (kind === 'road') {
    for (let i = 0; i < n; i++) {
      const m = conn[i];
      const m1 = m & (m - 1), m2 = m1 & (m1 - 1); // m without its lowest one / two bits
      if (!isNode[i] || !m2) continue; // degree >= 3
      const t = T[i];
      if (t.building || (t.rail | 0) || t.tunnel || t.tunnelPortal || t.playerTunnel || t.bridgeDeck !== undefined || t.overBridge
        || t.gradeSep || t.terrain === 'water' || t.roundaboutIsland) continue;
      const x = i % W, y = (i / W) | 0;
      const arms = new Map(); // shape key -> { bits, g }
      for (let d = 0; d < 4; d++) {
        if (!(m & BIT[d])) continue;
        const nt = T[(y + DY[d]) * W + x + DX[d]];
        const k = shapeKey(nt);
        if (k === null) continue;
        const a = arms.get(k) || { bits: 0, n: 0, g: nt.rshape };
        a.bits |= BIT[d]; a.n++;
        arms.set(k, a);
      }
      const own = shapeKey(t);
      let pick = own !== null ? arms.get(own) : null;
      if (own === null) for (const a of arms.values()) if (a.n === 2) { if (pick) { pick = null; break; } pick = a; }
      if (!pick || pick.n !== 2) continue;
      thrArms[i] = pick.bits;
      thrG.set(i, pick.g);
    }
  }
  // free road dead ends: a plain land road tile with one connection is drawn by the ribbon (round end in the
  // line's own heading) instead of an axis-aligned stub sprite, so a diagonal ends straight, without a hook
  const freeEnd = new Uint8Array(n);
  if (kind === 'road') {
    for (let i = 0; i < n; i++) {
      const m = conn[i];
      if (!m || (m & (m - 1))) continue; // degree 1 only
      const t = T[i];
      if (t.building || (t.rail | 0) || t.tunnel || t.tunnelPortal || t.playerTunnel || t.bridgeDeck !== undefined || t.overBridge
        || t.gradeSep || t.terrain === 'water' || t.tram || t.highway === 1) continue;
      freeEnd[i] = 1;
    }
  }
  const covered = new Uint8Array(n);
  const tileEdge = new Int32Array(n).fill(-1);
  const usedDir = new Uint8Array(n); // per tile, directions already walked
  const edges = [];
  const walk = (start, d0) => {
    // start: node (or loop seed) tile; walk through interior tiles until a node / back to start
    const tiles = []; const steps = [d0];
    let i = start, d = d0;
    usedDir[start] |= BIT[d0];
    for (;;) {
      const x = i % W, y = (i / W) | 0;
      const j = (y + DY[d]) * W + x + DX[d];
      if (isNode[j] || j === start) { usedDir[j] |= BIT[OPP[d]]; return { tiles, steps, end: j }; }
      tiles.push(j); covered[j] = 1;
      const m = conn[j] & ~BIT[OPP[d]];
      usedDir[j] |= conn[j];
      d = m === 1 ? 0 : m === 2 ? 1 : m === 4 ? 2 : 3;
      steps.push(d);
      i = j;
    }
  };
  const addEdge = (start, d0, loop) => {
    const { tiles: walked, steps, end } = walk(start, d0);
    // free dead ends join the edge (covered, ribbon-drawn) when the edge has a real run (>= 2 steps)
    const fs = !loop && steps.length >= 2 && freeEnd[start] === 1;
    const fe = !loop && steps.length >= 2 && freeEnd[end] === 1 && end !== start;
    // a closed loop's seed tile is interior too (the ring's wrap segment runs through it): index it as well
    const tiles = loop ? [start, ...walked] : [...(fs ? [start] : []), ...walked, ...(fe ? [end] : [])];
    if (fs) covered[start] = 1;
    if (fe) covered[end] = 1;
    const raw = pathPoints(start, steps, W);
    const lastD = steps[steps.length - 1];
    // through-junction ends: on the ring (ellipse runs on to the junction) or a road joining the ring there
    const ringA = !loop && thrArms[start] ? (thrArms[start] & BIT[d0]) !== 0 : false;
    const ringB = !loop && thrArms[end] && end !== start ? (thrArms[end] & BIT[OPP[lastD]]) !== 0 : false;
    const spurA = !loop && thrArms[start] && !ringA, spurB = !loop && thrArms[end] && end !== start && !ringB;
    const first = T[walked[0] ?? start];
    const fit = { kind, map, cls: first.avenue | 0, lanes: kind === 'road' ? visualLanes(first) : 0 };
    let pts = ((ringA || ringB) && throughPts(raw, walked, start, end, ringA, ringB, fs, fe, thrG.get(ringA ? start : end), map))
      || (kind === 'road' && shapedPts(raw, steps, walked, start, end, loop, fs, fe, fit))
      || smoothPath(raw, { ...fit, loop, tiles, steps, freeStart: fs, freeEnd: fe });
    if (spurA || spurB) pts = spurPts(pts, start, end, d0, lastD, spurA, spurB, thrG, map, carriageHalfWidth(fit.lanes));
    const trk = kind === 'rail' ? (first.trk | 0) : 0;
    const e = finish(pts, tiles, loop ? -1 : start, loop ? -1 : end, first.avenue | 0, visualLanes(first), trk);
    if (fs) e.freeA = true; // ribbon ends inside tile a (round cap)
    if (fe) e.freeB = true;
    const ei = edges.length;
    edges.push(e);
    for (let k = 0; k < e.tiles.length; k++) tileEdge[e.tiles[k]] = ei;
  };
  for (let i = 0; i < n; i++) {
    if (!isNode[i]) continue;
    for (let d = 0; d < 4; d++) if ((conn[i] & BIT[d]) && !(usedDir[i] & BIT[d])) addEdge(i, d, false);
  }
  for (let i = 0; i < n; i++) { // closed loops without nodes
    if (!conn[i] || isNode[i] || covered[i]) continue;
    const m = conn[i]; const d = m & 1 ? 0 : m & 2 ? 1 : m & 4 ? 2 : 3;
    covered[i] = 1;
    addEdge(i, d, true);
  }
  for (let i = 0; i < n; i++) if (thrArms[i]) covered[i] = 1; // drawn by the ribbons, not a junction sprite
  const byTile = new Array(n);
  edges.forEach((e, ei) => indexEdge(e, ei, byTile, W, H));
  return { kind, edges, byTile, covered, tileEdge, nodes: isNode, through: thrArms };
}

/**
 * Road edge drawn partly / fully on stored Circle / Curve shapes (shapeFit.js): shaped runs follow their exact
 * ellipse (pinned to the node / run boundary points), the other runs keep the generic fit. Null = no shaped run.
 * @param {number[]} raw boundary-midpoint path (pathPoints) @param {number[]} steps @param {number[]} walked
 */
function shapedPts(raw, steps, walked, start, end, loop, fs, fe, fit) {
  const T = fit.map.tiles, W = fit.map.width;
  const ctr = (i) => [i % W, (i / W) | 0];
  if (loop) {
    const ring = [start, ...walked];
    const key = shapeKey(T[start]);
    if (key === null || ring.length < 8 || !ring.every((i) => shapeKey(T[i]) === key)) return null;
    return ellipseLoop(T[start].rshape, ring.map(ctr));
  }
  const runs = shapeRuns(T, walked);
  if (!runs) return null;
  const last = walked.length - 1;
  const P = (k) => [raw[2 * k], raw[2 * k + 1]];
  const out = [];
  const push = (seg) => {
    let k0 = 0;
    if (out.length && Math.hypot(seg[0] - out[out.length - 2], seg[1] - out[out.length - 1]) < 1e-6) k0 = 2;
    for (let k = k0; k < seg.length; k++) out.push(seg[k]);
  };
  for (const r of runs) {
    const atStart = r.j0 === 0 && fs, atEnd = r.j1 === last && fe;
    if (r.g) {
      // free end tile: the ellipse runs on to its centre (round cap); otherwise pin the boundary point
      const guide = [...(atStart ? [ctr(start)] : []), ...walked.slice(r.j0, r.j1 + 1).map(ctr), ...(atEnd ? [ctr(end)] : [])];
      push(ellipseRun(r.g, guide, atStart ? null : P(r.j0), atEnd ? null : P(r.j1 + 1)));
    } else {
      const sub = raw.slice(2 * r.j0, 2 * (r.j1 + 2));
      const tiles = [...(atStart ? [start] : []), ...walked.slice(r.j0, r.j1 + 1), ...(atEnd ? [end] : [])];
      push(smoothPath(sub, { ...fit, tiles, steps: steps.slice(r.j0, r.j1 + 2), freeStart: atStart, freeEnd: atEnd }));
    }
  }
  return out;
}

/**
 * Ring edge with a through-junction end (see build): the ellipse runs on to the junction tile's ellipse point (the
 * neighbouring ring edge starts at the same point with the same tangent, so the ring is one smooth curve), a normal
 * node end keeps its blended boundary pin. Null when an interior tile is not on that ring (generic fit instead).
 */
function throughPts(raw, walked, start, end, ringA, ringB, fs, fe, g, map) {
  const T = map.tiles, W = map.width, key = g ? g.join(',') : null;
  if (key === null || !walked.every((i) => shapeKey(T[i]) === key)) return null;
  const ctr = (i) => [i % W, (i / W) | 0];
  const guide = [...(ringA || fs ? [ctr(start)] : []), ...walked.map(ctr), ...(ringB || fe ? [ctr(end)] : [])];
  const from = ringA || fs ? null : [raw[0], raw[1]];
  const to = ringB || fe ? null : [raw[raw.length - 2], raw[raw.length - 1]];
  if (guide.length + (from ? 1 : 0) + (to ? 1 : 0) < 2) return null;
  const pts = ellipseRun(g, guide, from, to);
  // the ring end sits exactly on the junction's ellipse point (both ring edges share it)
  if (ringA) { const p = ellipsePoint(g, ...ctr(start)); pts[0] = p[0]; pts[1] = p[1]; }
  if (ringB) { const p = ellipsePoint(g, ...ctr(end)); pts[pts.length - 2] = p[0]; pts[pts.length - 1] = p[1]; }
  return pts;
}

/** A road joining a ring at a through junction: run its end(s) on into the ring (spurIntoRing). */
function spurPts(pts, start, end, d0, lastD, spurA, spurB, thrG, map, aSpur) {
  const T = map.tiles, out = Array.from(pts);
  const aOf = (i) => carriageHalfWidth(visualLanes(T[i]));
  if (spurB) {
    const n = out.length;
    out.push(...spurIntoRing(out[n - 2], out[n - 1], DX[lastD], DY[lastD], thrG.get(end), aOf(end), aSpur));
  }
  if (spurA) {
    // the path leaves the start tile along d0: into the tile is the opposite way
    const ext = spurIntoRing(out[0], out[1], -DX[d0], -DY[d0], thrG.get(start), aOf(start), aSpur);
    const pre = [];
    for (let k = ext.length - 2; k >= 0; k -= 2) pre.push(ext[k], ext[k + 1]);
    out.unshift(...pre);
  }
  return out;
}

/** Boundary-midpoint path: start node centre-edge, then each crossed tile boundary. */
function pathPoints(start, steps, W) {
  let x = start % W, y = (start / W) | 0;
  const out = [];
  for (const d of steps) {
    out.push(x + DX[d] * 0.5, y + DY[d] * 0.5);
    x += DX[d]; y += DY[d];
  }
  return out;
}

/**
 * Lane change at a degree-2 road tile: true when a connected road neighbour (bit m, tile i) has FEWER visual
 * lanes than tile i, so tile i becomes a node (drawn with per-arm widths + taper by layers/transport.js).
 * Equal-lane neighbours keep the tile an edge tile.
 */
function laneStep(T, W, i, m) {
  // bridge decks over water stay ribbon tiles: node sprites on water fall back to the old pixel art
  // (layers/transport.js only draws SVG junctions on land), which showed as a dark speckled patch on large maps
  if (T[i].terrain === 'water') return false;
  const own = visualLanes(T[i]);
  const x = i % W, y = (i / W) | 0;
  for (let d = 0; d < 4; d++) {
    if (!(m & BIT[d])) continue;
    const j = (y + DY[d]) * W + x + DX[d];
    if (visualLanes(T[j]) < own) return true;
  }
  return false;
}

/**
 * Track type transition at a degree-2 rail tile: true when a connected rail neighbour (bit m, tile i)
 * has a different `tile.trk` (plain 0 vs Monorail 2 vs Maglev 3), so plain rail and high-speed viaduct
 * edges never merge into the same curve.
 */
function trkStep(T, W, i, m) {
  const own = T[i].trk | 0;
  const x = i % W, y = (i / W) | 0;
  for (let d = 0; d < 4; d++) {
    if (!(m & BIT[d])) continue;
    const j = (y + DY[d]) * W + x + DX[d];
    if ((T[j].trk | 0) !== own) return true;
  }
  return false;
}

function finish(pts, tiles, a, b, cls, lanes, trk = 0) {
  const P = Float32Array.from(pts);
  const len = new Float32Array(P.length / 2);
  for (let k = 1; k < len.length; k++) len[k] = len[k - 1] + Math.hypot(P[2 * k] - P[2 * k - 2], P[2 * k + 1] - P[2 * k - 1]);
  return { pts: P, len, tiles: Int32Array.from(tiles), a, b, cls, lanes, trk };
}

function indexEdge(e, ei, byTile, W, H) {
  const P = e.pts, m = RIBBON_MARGIN;
  let cur = null;
  for (let k = 0; k + 1 < P.length / 2; k++) {
    const x0 = Math.min(P[2 * k], P[2 * k + 2]) - m, x1 = Math.max(P[2 * k], P[2 * k + 2]) + m;
    const y0 = Math.min(P[2 * k + 1], P[2 * k + 3]) - m, y1 = Math.max(P[2 * k + 1], P[2 * k + 3]) + m;
    for (let ty = Math.max(0, Math.round(y0)); ty <= Math.min(H - 1, Math.round(y1)); ty++) {
      for (let tx = Math.max(0, Math.round(x0)); tx <= Math.min(W - 1, Math.round(x1)); tx++) {
        const i = ty * W + tx;
        const list = byTile[i] || (byTile[i] = []);
        const last = list[list.length - 1];
        if (last && last.e === ei && last.i1 >= k) last.i1 = k + 1;
        else list.push({ e: ei, i0: k, i1: k + 1 });
      }
    }
  }
  return cur;
}

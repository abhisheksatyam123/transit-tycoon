/**
 * Locomotion-style path smoothing for the net renderer (render-only).
 * Curve radii are taken from OpenLoco's track/road subposition data (MIT, https://github.com/OpenLoco/OpenLoco;
 * see locoPieces.js / tools/openloco/extract.js): rail curves small 1.41, normal 2.49 tiles, 45° large curve
 * 3.41 tiles; road curve small 1.20 tiles.
 * Steps: (1) keep the exact endpoints on the node tiles' edge midpoints plus a 0.5-tile axis-aligned lead in/out;
 * (2) Douglas-Peucker the boundary-midpoint path (eps ~0.6 tile): staircases become straight 45° diagonals and
 * shallow runs of 1-tile jogs become one straight line instead of a zig-zag; (3) fillet each remaining vertex
 * with a circular arc (OpenLoco radius, limited by half of each adjacent straight); (4) resample at <= 0.125 tile.
 */
import { LOCO_PIECES } from './locoPieces.js';

const pieceRadius = (name, def) => {
  const p = LOCO_PIECES.find((q) => q.name === name);
  return p && Number.isFinite(p.radius) ? p.radius : def;
};
/** OpenLoco radii (tiles). */
export const RADII = {
  railCurve: pieceRadius('T6R0D0', 2.49), // normal 90° curve
  railCurveSmall: pieceRadius('T4R0D0', 1.41),
  railLarge45: pieceRadius('T8R0D0', 3.41), // 45° large curve (straight <-> diagonal)
  roadCurve: pieceRadius('TA0L0T3R0D0', 1.2),
};
const DIR = [[0, -1], [1, 0], [0, 1], [-1, 0]];
/** Smooth 1-tile road S-jogs into clean curves/diagonals instead of zig-zag kinks (render-only). */
const DP_EPS = 0.85;
/** Rail uses a wider DP tolerance so mainline S-wobbles collapse into straight runs (render-only). */
const DP_EPS_RAIL = 0.9;
const STEP = 0.125;

/** Douglas-Peucker on [[x,y],...] keeping endpoints; returns kept points. */
function simplify(pts, eps) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
      if (d > best) { best = d; bi = i; }
    }
    if (best > eps) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Max radius for a turn of angle th (radians) on this kind of path. */
function maxRadius(kind, th, cls, lanes = 2) {
  if (kind === 'rail') return th < 0.9 ? RADII.railLarge45 : RADII.railCurve;
  const r = Math.max(RADII.roadCurve * (cls === 1 ? 1.8 : 1), wideRoadRadius(lanes));
  return th < 0.9 ? r * 1.6 : r;
}

/**
 * Traficity-style wider bends for wider roads: 1-2 lanes keep the OpenLoco radius (1.2 tiles), 4 lanes 1.43,
 * 6 lanes 1.65 (cap). The cap keeps the extra inward cut of a 90° bend small (L-turn centreline distance from
 * the corner tile centre: 2 lanes 1.07, 6 lanes 1.18 tiles) so vehicle poses still project onto the ribbon.
 * @param {number} lanes visual lane count (roadTypes.visualLanes)
 */
export function wideRoadRadius(lanes) {
  if (!(lanes > 2)) return RADII.roadCurve;
  return Math.min(WIDE_RADIUS_MAX, RADII.roadCurve + (lanes - 2) * 0.1125);
}
/** Largest wide-road fillet radius (tiles). */
export const WIDE_RADIUS_MAX = 1.65;

/** Push points from a to b at <= STEP spacing (excluding a, including b). */
function line(out, a, b) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(L / STEP));
  for (let k = 1; k <= n; k++) out.push(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n);
}

/**
 * Smooth a boundary-midpoint path.
 * @param {number[]} raw flat [x0,y0,...]
 * @param {{kind:'road'|'rail', loop?:boolean, steps?:number[], cls?:number}} opts steps = travel direction index
 *   (0 N,1 E,2 S,3 W) of each raw step; steps[0] enters the first tile, steps[last] enters the end node.
 *   freeStart / freeEnd: that end is a dead end drawn by the ribbon (no axis-aligned lead to a node sprite);
 *   the line keeps its own heading and stops FREE_END_EXT inside the end tile.
 * @returns {number[]} flat smoothed points (first/last equal raw first/last)
 */
export function smoothPath(raw, opts = {}) {
  const n = raw.length / 2;
  if (n < 2) return raw.slice();
  const P = [];
  for (let i = 0; i < n; i++) P.push([raw[2 * i], raw[2 * i + 1]]);
  if (opts.loop && n >= 3) return smoothLoop(P, opts);
  const adjBld = opts.kind === 'rail' && opts.map && hasAdjacentBuilding(opts.map, opts.tiles);
  const steps = opts.steps;
  let core = P;
  if (!opts.loop && steps && steps.length >= 2) {
    const d0 = DIR[steps[0]], d1 = DIR[steps[steps.length - 1]];
    const fs = !!opts.freeStart, fe = !!opts.freeEnd;
    const A = [P[0][0] + d0[0] * 0.5, P[0][1] + d0[1] * 0.5]; // first tile centre-line, axis aligned lead
    const B = [P[n - 1][0] - d1[0] * 0.5, P[n - 1][1] - d1[1] * 0.5];
    // a free end (dead end drawn by the ribbon itself, no node sprite to meet) needs no axis-aligned lead:
    // the simplified line runs straight from the end tile's boundary, so a staircase stays one 45° line
    core = [fs ? P[0] : A, ...P.slice(1, n - 1), fe ? P[n - 1] : B];
    core = simplifyChain(core, opts, P, d0, d1, adjBld);
    // free ends: extend the first/last straight half a tile back into the end tile (it ends there, round-capped)
    const ext = (q, r) => { const L = Math.hypot(q[0] - r[0], q[1] - r[1]) || 1; return [q[0] + (q[0] - r[0]) / L * FREE_END_EXT, q[1] + (q[1] - r[1]) / L * FREE_END_EXT]; };
    core = [fs ? ext(core[0], core[1]) : P[0], ...core, fe ? ext(core[core.length - 1], core[core.length - 2]) : P[n - 1]];
  } else {
    core = simplifyChain(P, opts, P, null, null, adjBld);
  }
  // drop duplicate points
  const Q = [core[0]];
  for (let i = 1; i < core.length; i++) {
    const q = Q[Q.length - 1];
    if (Math.hypot(core[i][0] - q[0], core[i][1] - q[1]) > 1e-6) Q.push(core[i]);
  }
  const out = [Q[0][0], Q[0][1]];
  if (Q.length === 2) { line(out, Q[0], Q[1]); return out; }
  const lens = [];
  for (let i = 0; i + 1 < Q.length; i++) lens.push(Math.hypot(Q[i + 1][0] - Q[i][0], Q[i + 1][1] - Q[i][1]));
  // tangent length available at each vertex end of each segment: half the segment, whole lead segments
  const lastSeg = lens.length - 1;
  const share = (si) => {
    const cap = si === 0 || si === lastSeg ? lens[si] : 0.5 * lens[si];
    if (adjBld && ((si === 0 && !opts.freeStart) || (si === lastSeg && !opts.freeEnd))) {
      return Math.max(0, cap - 0.15);
    }
    return cap;
  };
  let cur = Q[0];
  for (let i = 1; i < Q.length - 1; i++) {
    const a = Q[i - 1], v = Q[i], b = Q[i + 1];
    const ux = (v[0] - a[0]) / lens[i - 1], uy = (v[1] - a[1]) / lens[i - 1];
    const wx = (b[0] - v[0]) / lens[i], wy = (b[1] - v[1]) / lens[i];
    const cr = ux * wy - uy * wx, dt = ux * wx + uy * wy;
    const th = Math.atan2(Math.abs(cr), dt);
    if (th < 1e-3) continue;
    const tan2 = Math.tan(th / 2);
    let t = maxRadius(opts.kind, th, opts.cls | 0, opts.lanes | 0) * tan2;
    // gentle road bends between long straights: sweep them with a long arc (Traficity look) instead of
    // the tight OpenLoco radius, which left a visible kink in otherwise straight avenues
    if (opts.kind !== 'rail' && th < GENTLE_TH) t = Math.max(t, GENTLE_RADIUS * tan2);
    t = Math.min(t, share(i - 1), share(i));
    const R = t / tan2;
    const p0 = [v[0] - ux * t, v[1] - uy * t];
    line(out, cur, p0);
    // arc from p0 to p1 around centre c (left normal for cr > 0)
    const s = cr > 0 ? 1 : -1;
    const cx = p0[0] - uy * R * s, cy = p0[1] + ux * R * s;
    const a0 = Math.atan2(p0[1] - cy, p0[0] - cx);
    const arcN = Math.max(2, Math.ceil((R * th) / STEP));
    for (let k = 1; k <= arcN; k++) {
      const ang = a0 + s * th * (k / arcN);
      out.push(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
    }
    cur = [out[out.length - 2], out[out.length - 1]];
  }
  line(out, cur, Q[Q.length - 1]);
  out[out.length - 2] = Q[Q.length - 1][0]; out[out.length - 1] = Q[Q.length - 1][1];
  return relax(out, opts.kind === 'rail' ? SMOOTH_W.rail : SMOOTH_W.road, !!opts.freeStart, !!opts.freeEnd);
}

/**
 * Closed loop (ring of tiles): P is the cyclic boundary-midpoint path (the seam runs through the seed tile, so
 * P[n-1] -> P[0] is a real segment). Douglas-Peucker on the two arcs between P[0] and the farthest point, cyclic
 * corner fillets (same radii as the open path) and a cyclic relaxation. Returns a flat closed polyline whose
 * last point equals its first, so the ring has no gap, kink or seam at the wrap.
 */
function smoothLoop(P, opts) {
  const n = P.length;
  let far = 1, fd = -1;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(P[i][0] - P[0][0], P[i][1] - P[0][1]);
    if (d > fd) { fd = d; far = i; }
  }
  const h1 = simplify(P.slice(0, far + 1), DP_EPS);
  const h2 = simplify([...P.slice(far), P[0]], DP_EPS);
  const V = [...h1.slice(0, -1), ...h2.slice(0, -1)];
  const m = V.length;
  if (m < 3) { const flat = []; for (const p of P) flat.push(p[0], p[1]); flat.push(P[0][0], P[0][1]); return flat; }
  const lens = V.map((v, i) => { const w = V[(i + 1) % m]; return Math.hypot(w[0] - v[0], w[1] - v[1]); });
  const corners = [];
  for (let i = 0; i < m; i++) {
    const a = V[(i - 1 + m) % m], v = V[i], b = V[(i + 1) % m];
    const la = lens[(i - 1 + m) % m], lb = lens[i];
    const none = { p0: v, arc: [] };
    if (!(la > 1e-9) || !(lb > 1e-9)) { corners.push(none); continue; }
    const ux = (v[0] - a[0]) / la, uy = (v[1] - a[1]) / la;
    const wx = (b[0] - v[0]) / lb, wy = (b[1] - v[1]) / lb;
    const cr = ux * wy - uy * wx, dt = ux * wx + uy * wy;
    const th = Math.atan2(Math.abs(cr), dt);
    if (th < 1e-3) { corners.push(none); continue; }
    const tan2 = Math.tan(th / 2);
    let t = maxRadius(opts.kind, th, opts.cls | 0, opts.lanes | 0) * tan2;
    if (opts.kind !== 'rail' && th < GENTLE_TH) t = Math.max(t, GENTLE_RADIUS * tan2);
    t = Math.min(t, 0.5 * la, 0.5 * lb);
    const R = t / tan2;
    const p0 = [v[0] - ux * t, v[1] - uy * t];
    const s = cr > 0 ? 1 : -1;
    const cx = p0[0] - uy * R * s, cy = p0[1] + ux * R * s;
    const a0 = Math.atan2(p0[1] - cy, p0[0] - cx);
    const arcN = Math.max(2, Math.ceil((R * th) / STEP));
    const arc = [];
    for (let k = 1; k <= arcN; k++) {
      const ang = a0 + s * th * (k / arcN);
      arc.push([cx + Math.cos(ang) * R, cy + Math.sin(ang) * R]);
    }
    corners.push({ p0, arc });
  }
  const out = [corners[0].p0[0], corners[0].p0[1]];
  for (let i = 0; i < m; i++) {
    const c = corners[i];
    for (const q of c.arc) out.push(q[0], q[1]);
    const from = c.arc.length ? c.arc[c.arc.length - 1] : c.p0;
    line(out, from, corners[(i + 1) % m].p0);
  }
  out[out.length - 2] = out[0]; out[out.length - 1] = out[1]; // exact closure
  return relaxLoop(out, opts.kind === 'rail' ? SMOOTH_W.rail : SMOOTH_W.road);
}

/**
 * Resample a closed flat polyline (last point == first) at uniform arc length and apply two passes of a cyclic
 * moving average (half-window w tiles). No lead-in is pinned on a loop. Returns a closed flat polyline.
 */
function relaxLoop(C, w) {
  const n = C.length / 2 - 1; // unique vertices
  const cum = [0];
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % (n + 1);
    cum.push(cum[k] + Math.hypot(C[2 * j] - C[2 * k], C[2 * j + 1] - C[2 * k + 1]));
  }
  const Ltot = cum[n];
  if (!(Ltot > 1e-9)) return C;
  const N = Math.max(8, Math.round(Ltot / STEP));
  const sp = Ltot / N;
  let A = [];
  let seg = 0;
  for (let j = 0; j < N; j++) {
    const s = j * sp;
    while (seg < n - 1 && cum[seg + 1] < s) seg++;
    const L = cum[seg + 1] - cum[seg] || 1e-9;
    const f = (s - cum[seg]) / L;
    const a = seg, b = (seg + 1) % (n + 1);
    A.push(C[2 * a] + (C[2 * b] - C[2 * a]) * f, C[2 * a + 1] + (C[2 * b + 1] - C[2 * a + 1]) * f);
  }
  const H = Math.max(1, Math.round(w / sp));
  for (let pass = 0; pass < 2; pass++) {
    const B = A.slice();
    for (let j = 0; j < N; j++) {
      let sx = 0, sy = 0;
      for (let d = -H; d <= H; d++) {
        const q = (j + d + N * 4) % N;
        sx += A[2 * q]; sy += A[2 * q + 1];
      }
      B[2 * j] = sx / (2 * H + 1); B[2 * j + 1] = sy / (2 * H + 1);
    }
    A = B;
  }
  A.push(A[0], A[1]);
  return A;
}

/** Road bends below this angle (rad, ~35°) use the long GENTLE_RADIUS arc (still limited by the straights). */
const GENTLE_TH = 0.6;
const GENTLE_RADIUS = 5;

/**
 * Simplify a centreline. Rail: unchanged (DP_EPS_RAIL). Road: adaptive tolerance so long slanted
 * streets built from 1-tile jogs collapse into straight/gently curved runs, but only while every
 * sampled point of the simplified line stays inside a tile of the chain (|dx|,|dy| <= 0.5 of a centre).
 * @param {number[][]} pts polyline [[x,y],...] to simplify (already includes the lead-ins for non-loops)
 * @param {object} opts smoothPath options (kind, map, tiles, loop)
 * @param {number[][]} P raw boundary-midpoint path (for node-centre bookkeeping)
 * @param {number[]|null} d0 first travel direction vector, d1 last
 */
function hasAdjacentBuilding(map, tiles) {
  if (!map || !tiles || !tiles.length) return false;
  const W = map.width, H = map.height, T = map.tiles;
  for (const ti of tiles) {
    const x = ti % W, y = (ti / W) | 0;
    for (const [dx, dy] of DIR) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (T[ny * W + nx].building) return true;
    }
  }
  return false;
}

function simplifyChain(pts, opts, P, d0, d1, adjBld = false) {
  if (opts.kind === 'rail') {
    if (!opts.map || !adjBld) return simplify(pts, DP_EPS_RAIL);
  } else if (!opts.map) {
    return simplify(pts, DP_EPS);
  }
  const W = opts.map.width;
  const cells = new Set();
  for (const t of opts.tiles || []) cells.add(((t / W) | 0) * 100000 + (t % W));
  // node tile centres at the chain ends (boundary midpoint + half a tile back into the node)
  if (d0) cells.add(Math.round(P[0][1] - d0[1] * 0.5) * 100000 + Math.round(P[0][0] - d0[0] * 0.5));
  if (d1) { const q = P[P.length - 1]; cells.add(Math.round(q[1] + d1[1] * 0.5) * 100000 + Math.round(q[0] + d1[0] * 0.5)); }
  const has = (x, y) => cells.has(Math.round(y) * 100000 + Math.round(x));
  // corridor = chain tiles grown by margin: keeps curves near stations inside the track corridor and clear of buildings
  const M = opts.kind === 'rail' ? 0.35 : CORRIDOR_MARGIN;
  const bldAt = (x, y) => {
    const bx = Math.round(x), by = Math.round(y);
    return bx >= 0 && by >= 0 && bx < W && by < opts.map.height && !!opts.map.tiles[by * W + bx].building;
  };
  const inside = (x, y) => (opts.kind !== 'rail' || !bldAt(x, y))
    && (has(x, y) || has(x + M, y) || has(x - M, y) || has(x, y + M) || has(x, y - M));
  if (!cells.size) return simplify(pts, opts.kind === 'rail' ? DP_EPS_RAIL : DP_EPS);
  const out = corridorSimplify(pts, inside);
  // keep the axis-aligned lead-in / lead-out points so track exits stations/nodes straight before curving
  if (opts.kind === 'rail' && pts.length >= 4 && out.length >= 2) {
    const first = pts[0], second = pts[1], penult = pts[pts.length - 2], last = pts[pts.length - 1];
    if (Math.hypot(out[1][0] - first[0], out[1][1] - first[1]) > Math.hypot(second[0] - first[0], second[1] - first[1]) + 1e-4) {
      out.splice(1, 0, second);
    }
    const ol = out.length;
    if (Math.hypot(out[ol - 2][0] - last[0], out[ol - 2][1] - last[1]) > Math.hypot(penult[0] - last[0], penult[1] - last[1]) + 1e-4) {
      out.splice(ol - 1, 0, penult);
    }
  }
  return out;
}

/** True when the straight a->b stays inside the corridor (sampled every 0.1 tile). */
function segInside(a, b, inside) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(L / 0.1));
  for (let k = 1; k < m; k++) if (!inside(a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m)) return false;
  return true;
}

/** Corridor growth around the chain tiles (tiles). */
const CORRIDOR_MARGIN = 0.3;
/** Lookahead (raw points) past a failed straight before the greedy run stops extending. */
const CORRIDOR_LOOKAHEAD = 4;

/**
 * Greedy corridor simplification (Traficity-style clean roads): from each kept vertex take the FARTHEST
 * point whose straight connection stays inside the chain's tiles. Long OSM staircases with irregular
 * jogs become one straight (or a few long straights) instead of many short DP pieces that the fillets
 * turned into S-bends. Per-segment, so one tight spot no longer forces the whole chain to the finest
 * tolerance (the old global DP ladder did).
 * @param {number[][]} pts @param {(x:number,y:number)=>boolean} inside @returns {number[][]}
 */
function corridorSimplify(pts, inside) {
  const n = pts.length;
  if (n <= 2) return pts.slice();
  const out = [pts[0]];
  let i = 0;
  while (i < n - 1) {
    let best = i + 1, miss = 0;
    for (let j = i + 2; j < n; j++) {
      if (segInside(pts[i], pts[j], inside)) { best = j; miss = 0; } else if (++miss > CORRIDOR_LOOKAHEAD) break;
    }
    out.push(pts[best]);
    i = best;
  }
  return out;
}

/** How far a free (dead-end) ribbon end reaches back into its end tile past the tile boundary (tiles). */
export const FREE_END_EXT = 0.4;

/** Half-window (tiles) of the final centreline relaxation: rounds DP zig-zags on player curves/circles. */
const SMOOTH_W = { road: 1.0, rail: 2.0 };

/**
 * Resample at exactly STEP and apply two passes of a tapered moving average (half-window w tiles,
 * shrinking to 0 at the 0.5-tile lead in/out, which stays exact so tiles still meet axis-aligned). Straight runs and
 * 1:1 staircase diagonals are unchanged; corners and jogs become smooth curves. Render-only.
 * @param {number[]} pts flat points @param {number} w @returns {number[]}
 */
function relax(pts, w, freeStart = false, freeEnd = false) {
  const n = pts.length / 2;
  if (n < 3 || !(w > 0)) return pts;
  const R = [pts[0], pts[1]];
  let carry = 0;
  for (let k = 1; k < n; k++) {
    const ax = pts[2 * k - 2], ay = pts[2 * k - 1], bx = pts[2 * k], by = pts[2 * k + 1];
    const L = Math.hypot(bx - ax, by - ay);
    let s = STEP - carry;
    while (s <= L) { R.push(ax + (bx - ax) * s / L, ay + (by - ay) * s / L); s += STEP; }
    carry = L - (s - STEP);
  }
  if (Math.hypot(R[R.length - 2] - pts[2 * n - 2], R[R.length - 1] - pts[2 * n - 1]) > 1e-6) R.push(pts[2 * n - 2], pts[2 * n - 1]);
  else { R[R.length - 2] = pts[2 * n - 2]; R[R.length - 1] = pts[2 * n - 1]; }
  const m = R.length / 2, H = Math.max(1, Math.round(w / STEP));
  let A = R;
  for (let pass = 0; pass < 2; pass++) {
    const B = A.slice();
    const K = Math.min(Math.round(0.5 / STEP), (m - 1) >> 1); // keep the 0.5-tile lead in/out exact
    // a free end has no lead to keep: the averaging window may shrink to the end point itself
    const K0 = freeStart ? 0 : K, K1 = freeEnd ? 0 : K;
    for (let i = K0 + 1; i < m - 1 - K1; i++) {
      const h = Math.min(H, i - K0, m - 1 - K1 - i);
      let sx = 0, sy = 0;
      for (let j = i - h; j <= i + h; j++) { sx += A[2 * j]; sy += A[2 * j + 1]; }
      B[2 * i] = sx / (2 * h + 1); B[2 * i + 1] = sy / (2 * h + 1);
    }
    A = B;
  }
  return A;
}

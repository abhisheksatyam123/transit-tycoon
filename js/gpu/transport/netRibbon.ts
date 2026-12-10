/**
 * Smooth road / rail ribbons along the canvas net centrelines (netData.ts). Per tile: every span of an edge touching the tile is
 * extruded as constant-width bands (miter normals), clipped to the tile square and draped on the terrain by TileCtx.poly, so the
 * multi-tile curves, diagonals and stored Circle/Curve ellipses look like the canvas renderer's and like the vehicles' poses.
 * Dashes / sleepers / arrows are placed by arc length and owned by the tile containing their centre.
 */
import { toLinear, ROAD_COLORS, BALLAST, RAIL_STEEL } from '../colors.js';
import { visualLanes, carriageHalfWidth, isPavedRoad } from '../../config/roadTypes.js';
import { TileCtx } from './geom.js';
import { E_ROAD, E_MARK, E_TRAM, SIDEWALK, KERB, WHITE, YELLOW, STEEL, ARROW, SW, KW } from './road.js';
import { E_BALLAST, E_SLEEPER, E_STEEL, SLEEPER, HALF_BALLAST, GAUGE } from './rail.js';
import type { ChunkNet, NetEdgeData, NetKindData } from './netData.js';
import type { TileLike } from '../types.js';

const TRIM = 0.22, DASH_PERIOD = 0.24, DASH_ON = 0.12, SLEEPER_STEP = 0.12;

/** What the net drew for a tile (the per-tile builders skip these) and the local track direction for posts. */
export interface NetTileResult { road: boolean; rail: boolean; axis: [number, number] | null }

/** Tiles whose surface is built by dedicated per-tile code (decks, tunnels, grade separation): never covered by ribbons. */
function special(t: TileLike): boolean {
  return t.bridgeDeck !== undefined || !!t.overBridge || !!t.tunnel || !!t.tunnelPortal || !!t.playerTunnel || !!t.gradeSep || !!t.aqueduct;
}

function normals(e: NetEdgeData): void {
  if (e.nx) return;
  const P = e.pts, n = P.length >> 1, nx = new Float32Array(n), ny = new Float32Array(n);
  const sx = new Float32Array(n), sy = new Float32Array(n); // unit left normal per segment k (k..k+1)
  for (let k = 0; k + 1 < n; k++) {
    const dx = P[2 * k + 2] - P[2 * k], dy = P[2 * k + 3] - P[2 * k + 1], l = Math.hypot(dx, dy) || 1;
    sx[k] = -dy / l; sy[k] = dx / l;
  }
  for (let k = 0; k < n; k++) {
    const a = k > 0 ? k - 1 : 0, b = k + 1 < n ? k : n - 2;
    let mx = sx[a] + sx[b], my = sy[a] + sy[b];
    const l = Math.hypot(mx, my);
    if (l < 1e-6) { mx = sx[b]; my = sy[b]; } else { mx /= l; my /= l; }
    const c = Math.max(0.5, mx * sx[b] + my * sy[b]); // miter length factor, capped
    nx[k] = mx / c; ny[k] = my / c;
  }
  e.nx = nx; e.ny = ny;
}

function clipSq(poly: number[][], x0: number, y0: number, x1: number, y1: number): number[][] {
  let out = poly;
  const planes: [number, number, number][] = [[1, 0, -x0], [-1, 0, x1], [0, 1, -y0], [0, -1, y1]]; // a*x + b*y + c >= 0 inside
  for (const [a, b, c] of planes) {
    const inp = out; out = [];
    for (let i = 0; i < inp.length; i++) {
      const p = inp[i], q = inp[(i + 1) % inp.length], dp = a * p[0] + b * p[1] + c, dq = a * q[0] + b * q[1] + c;
      if (dp >= 0) out.push(p);
      if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    if (!out.length) return out;
  }
  return out;
}

/** Point + miter offset at arc position between points k and k+1 (u in 0..1) for lateral offset o. */
function at(e: NetEdgeData, k: number, u: number, o: number): number[] {
  const P = e.pts, nx = e.nx!, ny = e.ny!;
  const x = P[2 * k] + (P[2 * k + 2] - P[2 * k]) * u, y = P[2 * k + 1] + (P[2 * k + 3] - P[2 * k + 1]) * u;
  return [x + (nx[k] + (nx[k + 1] - nx[k]) * u) * o, y + (ny[k] + (ny[k + 1] - ny[k]) * u) * o];
}

/** Band from lateral offset a to b over points i0..i1 (and arc range [sLo,sHi]), clipped to tile (tx,ty), draped on `layer`. */
function band(c: TileCtx, e: NetEdgeData, i0: number, i1: number, a: number, b: number, layer: string, ez: number, rgb: readonly number[], up: number, sLo = -1e9, sHi = 1e9): void {
  const L = e.len, np = e.pts.length >> 1, tx = c.tx, ty = c.ty;
  for (let k = Math.max(0, i0); k < Math.min(np - 1, i1); k++) {
    const s0 = L[k], s1 = L[k + 1];
    if (s1 <= sLo || s0 >= sHi || !(s1 > s0)) continue;
    const u0 = Math.max(0, (sLo - s0) / (s1 - s0)), u1 = Math.min(1, (sHi - s0) / (s1 - s0));
    const q = [at(e, k, u0, a), at(e, k, u0, b), at(e, k, u1, b), at(e, k, u1, a)];
    const cl = clipSq(q, tx - 0.5, ty - 0.5, tx + 0.5, ty + 0.5);
    if (cl.length >= 3) c.poly(cl, layer, ez, rgb, up);
  }
}

/** Position + unit tangent at arc length s within points i0..i1 (null if outside). */
function pose(e: NetEdgeData, i0: number, i1: number, s: number): { x: number; y: number; dx: number; dy: number } | null {
  const L = e.len, P = e.pts, np = e.pts.length >> 1;
  for (let k = Math.max(0, i0); k < Math.min(np - 1, i1); k++) {
    if (s < L[k] || s > L[k + 1] || !(L[k + 1] > L[k])) continue;
    const u = (s - L[k]) / (L[k + 1] - L[k]), dx = P[2 * k + 2] - P[2 * k], dy = P[2 * k + 3] - P[2 * k + 1], l = Math.hypot(dx, dy) || 1;
    return { x: P[2 * k] + dx * u, y: P[2 * k + 1] + dy * u, dx: dx / l, dy: dy / l };
  }
  return null;
}
const inTile = (c: TileCtx, x: number, y: number): boolean => x >= c.tx - 0.5 && x < c.tx + 0.5 && y >= c.ty - 0.5 && y < c.ty + 0.5;

/** Centre pieces (dashes, sleepers) with period `step` starting at `phase`, owned by this tile. */
function pieces(c: TileCtx, e: NetEdgeData, i0: number, i1: number, step: number, phase: number, lo: number, hi: number, f: (p: { x: number; y: number; dx: number; dy: number }) => void): void {
  const s0 = Math.max(e.len[Math.max(0, i0)], lo), s1 = Math.min(e.len[Math.min(e.len.length - 1, i1)], hi);
  for (let s = Math.ceil((s0 - phase) / step) * step + phase; s <= s1; s += step) {
    const p = pose(e, i0, i1, s);
    if (p && inTile(c, p.x, p.y)) f(p);
  }
}

function drawRoadSpan(c: TileCtx, t: TileLike, e: NetEdgeData, i0: number, i1: number): void {
  const st: any = t.road ? t : e.style, L = 'road';
  const surf = st.roadSurface || 'asphalt', lanes = visualLanes(st) || 2, hw = carriageHalfWidth(lanes), asphalt = surf === 'asphalt';
  const col = toLinear(ROAD_COLORS[surf] || ROAD_COLORS.asphalt), paved = isPavedRoad(st) && asphalt;
  const sw = paved ? Math.min(0.5 - hw, SW + 0.02) : 0;
  const end = e.len[e.len.length - 1];
  if (sw > 0) {
    band(c, e, i0, i1, -(hw + sw), hw + sw, L, E_ROAD, SIDEWALK, 0.004);
    for (const s of [-1, 1]) band(c, e, i0, i1, s * (hw + sw) - KW / 2, s * (hw + sw) + KW / 2, L, E_ROAD + 0.01, KERB, 0.006);
  }
  band(c, e, i0, i1, -hw, hw, L, E_ROAD + 0.01, col, 0);
  if (asphalt && lanes >= 2) {
    const lo = TRIM, hi = end - TRIM;
    if (lanes === 2) pieces(c, e, i0, i1, DASH_PERIOD, DASH_ON / 2, lo, hi, (p) => c.rect(p.x, p.y, p.dx, p.dy, DASH_ON, 0.014, L, E_MARK, WHITE));
    else {
      band(c, e, i0, i1, -0.006, 0.006, L, E_MARK, lanes >= 4 ? YELLOW : YELLOW, 0, lo, hi);
      for (const s of [-1, 1]) {
        band(c, e, i0, i1, s * (hw - 0.02) - 0.004, s * (hw - 0.02) + 0.004, L, E_MARK, WHITE, 0, lo, hi);
        if (lanes >= 4) pieces(c, e, i0, i1, DASH_PERIOD, 0.05, lo, hi, (p) => c.rect(p.x - p.dy * s * hw / 2, p.y + p.dx * s * hw / 2, p.dx, p.dy, 0.1, 0.008, L, E_MARK, WHITE));
      }
    }
  }
  if (t.road && t.oneWay && asphalt) {
    // arrow at the point of the span nearest the tile centre, pointing along the one-way direction (+x/+y when oneWay === 1)
    let best: ReturnType<typeof pose> = null, bd = 1e9;
    pieces(c, e, i0, i1, 0.05, 0, 0.1, end - 0.1, (p) => { const d = Math.hypot(p.x - c.tx, p.y - c.ty); if (d < bd) { bd = d; best = p; } });
    const p: any = best;
    if (p) {
      const dom = Math.abs(p.dx) >= Math.abs(p.dy) ? p.dx : p.dy, sg = (t.oneWay === 1 ? 1 : -1) * (dom >= 0 ? 1 : -1);
      const ax = p.dx * sg, ay = p.dy * sg, px = -ay, py = ax, hh = Math.max(0.05, hw * 0.55);
      c.poly([[p.x + ax * 0.14, p.y + ay * 0.14], [p.x - ax * 0.06 + px * hh, p.y - ay * 0.06 + py * hh], [p.x - ax * 0.06 - px * hh, p.y - ay * 0.06 - py * hh]], L, E_MARK + 0.01, ARROW);
      c.rect(p.x - ax * 0.1, p.y - ay * 0.1, ax, ay, 0.12, 0.03, L, E_MARK + 0.01, ARROW);
    }
  }
  if (t.road && t.tram) for (const o of [-0.04, 0.04]) band(c, e, i0, i1, o - 0.006, o + 0.006, L, E_TRAM, STEEL, 0);
}

function drawRailSpan(c: TileCtx, e: NetEdgeData, i0: number, i1: number): void {
  const L = 'rail', ballast = toLinear(BALLAST), steel = toLinear(RAIL_STEEL);
  band(c, e, i0, i1, -HALF_BALLAST, HALF_BALLAST, L, E_BALLAST, ballast, 0);
  pieces(c, e, i0, i1, SLEEPER_STEP, SLEEPER_STEP / 2, 0, 1e9, (p) => c.rect(p.x, p.y, p.dx, p.dy, 0.035, 0.2, L, E_SLEEPER, SLEEPER));
  for (const s of [-1, 1]) band(c, e, i0, i1, s * GAUGE - 0.008, s * GAUGE + 0.008, L, E_STEEL, steel, 0);
}

/** Direction of the first rail/road span at the point nearest the tile centre (for posts / masts). */
function axisOf(c: TileCtx, e: NetEdgeData, i0: number, i1: number): [number, number] | null {
  let best: [number, number] | null = null, bd = 1e9;
  pieces(c, e, i0, i1, 0.05, 0, 0, 1e9, (p) => { const d = Math.hypot(p.x - c.tx, p.y - c.ty); if (d < bd) { bd = d; best = [p.dx, p.dy]; } });
  return best;
}

/**
 * Draw the ribbons of every net edge touching tile i for both kinds; returns which per-tile surfaces the net replaced.
 * A tile's own road/rail is replaced only when the net covers it (edge interior); node tiles keep their per-tile pieces.
 */
export function addNetTile(c: TileCtx, t: TileLike, i: number, net: ChunkNet): NetTileResult {
  const res: NetTileResult = { road: false, rail: false, axis: null };
  if (special(t) || (t.terrain === 'water')) return res;
  const road = (t.road | 0) !== 0, rail = (t.rail | 0) !== 0;
  for (const kind of ['road', 'rail'] as const) {
    const nk: NetKindData = net[kind], sp = nk.spans.get(i), cov = nk.cov.has(i), has = kind === 'road' ? road : rail;
    if (!sp) continue;
    if (road && rail) continue; // crossings are nodes: per-tile pieces
    if (has && !cov) continue; // node tile keeps its per-tile pieces
    let drawn = false;
    for (let q = 0; q < sp.length; q += 3) {
      const e = nk.edges[sp[q]];
      normals(e);
      if (kind === 'road') { drawRoadSpan(c, t, e, sp[q + 1], sp[q + 2]); drawn = true; }
      else if (e.trk < 2) { drawRailSpan(c, e, sp[q + 1], sp[q + 2]); drawn = true; if (!res.axis) res.axis = axisOf(c, e, sp[q + 1], sp[q + 2]); }
    }
    if (drawn && has) res[kind] = true;
  }
  return res;
}

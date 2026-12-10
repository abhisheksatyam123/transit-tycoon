/** Shared geometry helpers for transport builders: terrain-following polygons (split at the tile's N-S diagonal) and boxes. */
import type { MeshBuilder } from '../meshBuilder.js';
import { VSCALE, TOWARD_CAMERA } from '../projection.js';
import type { HeightsLike } from '../types.js';

export type V3 = [number, number, number];
export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const EPS = 1e-4;

/** Surface height (levels) at tile-space point inside tile (tx,ty); clamped just inside so edge points never read the neighbour tile. */
export function sampleH(hs: HeightsLike, tx: number, ty: number, fx: number, fy: number, layer: string): number {
  const cx = Math.max(tx - 0.5 + EPS, Math.min(tx + 0.5 - EPS, fx)), cy = Math.max(ty - 0.5 + EPS, Math.min(ty + 0.5 - EPS, fy));
  return hs.surfaceH(cx, cy, layer);
}

/** Context for one tile: draws coplanar-on-terrain polygons and free boxes. */
export class TileCtx {
  /** extra vertical lift (world units) for every draped vertex, e.g. grade-separated road decks */
  up0 = 0;
  /** local track direction (unit tile-space vector) when a smooth net ribbon passes through the tile, else null (axis from the bit mask) */
  axis: [number, number] | null = null;
  constructor(readonly mb: MeshBuilder, readonly hs: HeightsLike, readonly tx: number, readonly ty: number) {}
  /** world position on the surface of `layer` plus a view-ray lift `e` (depth only) and a vertical offset `up` (world units) */
  pt(fx: number, fy: number, layer: string, e: number, up = 0): V3 {
    const h = sampleH(this.hs, this.tx, this.ty, fx, fy, layer) * VSCALE + up + this.up0;
    return [fx + TOWARD_CAMERA[0] * e, h + TOWARD_CAMERA[1] * e, fy + TOWARD_CAMERA[2] * e];
  }
  /** Convex polygon (tile-space xy) draped over the surface; split along the diagonal u=v so both triangles are followed. */
  poly(pts: number[][], layer: string, e: number, rgb: readonly number[], up = 0): void {
    const d = (p: number[]): number => (p[0] - this.tx) - (p[1] - this.ty);
    let neg = false, pos = false;
    for (const p of pts) { const v = d(p); if (v < -1e-6) neg = true; else if (v > 1e-6) pos = true; }
    if (neg && pos) { this.fan(clip(pts, d, 1), layer, e, rgb, up); this.fan(clip(pts, d, -1), layer, e, rgb, up); } else this.fan(pts, layer, e, rgb, up);
  }
  private fan(pts: number[][], layer: string, e: number, rgb: readonly number[], up: number): void {
    if (pts.length < 3) return;
    const p0 = this.pt(pts[0][0], pts[0][1], layer, e, up);
    let pb = this.pt(pts[1][0], pts[1][1], layer, e, up);
    for (let i = 2; i < pts.length; i++) {
      const pc = this.pt(pts[i][0], pts[i][1], layer, e, up);
      this.mb.tri(p0[0], p0[1], p0[2], pb[0], pb[1], pb[2], pc[0], pc[1], pc[2], rgb[0], rgb[1], rgb[2]);
      pb = pc;
    }
  }
  /** Rectangle centred at (cx,cy), `len` along unit dir (ax,ay), `wid` across. */
  rect(cx: number, cy: number, ax: number, ay: number, len: number, wid: number, layer: string, e: number, rgb: readonly number[], up = 0): void {
    const px = -ay, py = ax, l = len / 2, w = wid / 2;
    this.poly([[cx - ax * l - px * w, cy - ay * l - py * w], [cx + ax * l - px * w, cy + ay * l - py * w], [cx + ax * l + px * w, cy + ay * l + py * w], [cx - ax * l + px * w, cy - ay * l + py * w]], layer, e, rgb, up);
  }
  /** Annular arc strip around (ox,oy) from radius r0 to r1, angles a0..a1, subdivided. */
  arc(ox: number, oy: number, bx: number, by: number, cx2: number, cy2: number, r0: number, r1: number, t0: number, t1: number, layer: string, e: number, rgb: readonly number[], up = 0): void {
    // point(theta,R) = o + R*(cos*b + sin*c)
    const n = Math.max(2, Math.ceil((t1 - t0) / 0.3));
    const P = (t: number, r: number): number[] => [ox + r * (Math.cos(t) * bx + Math.sin(t) * cx2), oy + r * (Math.cos(t) * by + Math.sin(t) * cy2)];
    for (let i = 0; i < n; i++) {
      const a = t0 + (t1 - t0) * i / n, b = t0 + (t1 - t0) * (i + 1) / n;
      this.poly([P(a, r0), P(a, r1), P(b, r1), P(b, r0)], layer, e, rgb, up);
    }
  }
}

function clip(pts: number[][], d: (p: number[]) => number, side: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], da = d(a) * side, db = d(b) * side;
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}

/** Oriented box: base centre (x,y0,z), half extents along unit axis (ax,az) `hl`, across `hw`, height `h` (world units). */
export function box(mb: MeshBuilder, x: number, y0: number, z: number, ax: number, az: number, hl: number, hw: number, h: number, rgb: readonly number[]): void {
  const px = -az, pz = ax;
  const c = (sl: number, sw: number, y: number): V3 => [x + ax * hl * sl + px * hw * sw, y, z + az * hl * sl + pz * hw * sw];
  hexa(mb, [c(-1, -1, y0), c(1, -1, y0), c(1, 1, y0), c(-1, 1, y0), c(-1, -1, y0 + h), c(1, -1, y0 + h), c(1, 1, y0 + h), c(-1, 1, y0 + h)], rgb);
}

/** Box between two world points a→b (square-ish cross-section: horizontal width w, vertical thickness t). */
export function bar(mb: MeshBuilder, a: V3, b: V3, w: number, t: number, rgb: readonly number[]): void {
  const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1e-6;
  const px = -dz / l * w / 2, pz = dx / l * w / 2, ht = t / 2;
  const c = (p: V3, s: number, u: number): V3 => [p[0] + px * s, p[1] + ht * u, p[2] + pz * s];
  hexa(mb, [c(a, -1, -1), c(b, -1, -1), c(b, 1, -1), c(a, 1, -1), c(a, -1, 1), c(b, -1, 1), c(b, 1, 1), c(a, 1, 1)], rgb);
}

/** 8 corners: bottom 0-3 then top 4-7 (same order); faces oriented outward. */
export function hexa(mb: MeshBuilder, v: V3[], rgb: readonly number[]): void {
  let cx = 0, cy = 0, cz = 0;
  for (const p of v) { cx += p[0]; cy += p[1]; cz += p[2]; }
  cx /= 8; cy /= 8; cz /= 8;
  const f = (a: number, b: number, c: number, d: number): void => {
    const q = [v[a], v[b], v[c], v[d]];
    const hx = (q[0][0] + q[2][0]) / 2 - cx, hy = (q[0][1] + q[2][1]) / 2 - cy, hz = (q[0][2] + q[2][2]) / 2 - cz;
    mb.quad(q[0], q[1], q[2], q[3], rgb, hx, hy, hz);
  };
  f(4, 5, 6, 7); f(0, 1, 5, 4); f(1, 2, 6, 5); f(2, 3, 7, 6); f(3, 0, 4, 7); f(0, 3, 2, 1);
}

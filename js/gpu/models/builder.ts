/** Low-poly primitives on top of MeshBuilder. Model space: footprint x,z in [-0.5,0.5], base y=0, +X long axis. */
import { MeshBuilder } from '../meshBuilder.js';
import { toLinear } from '../colors.js';
import type { MeshData } from '../types.js';

export type RGB = readonly number[];
export const C = (hex: string): RGB => toLinear(hex);
export const mul = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

export class Mb {
  mb = new MeshBuilder(1024);
  /** open-bottom box (top + 4 sides) */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: RGB): this {
    const m = this.mb;
    m.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], c, 0, 1, 0);
    m.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], mul(c, 0.9), 0, 0, 1);
    m.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], mul(c, 0.9), 0, 0, -1);
    m.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], mul(c, 0.8), 1, 0, 0);
    m.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], mul(c, 0.8), -1, 0, 0);
    return this;
  }
  /** flat horizontal plate */
  plate(x0: number, z0: number, x1: number, z1: number, y: number, c: RGB): this {
    this.mb.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], c, 0, 1, 0); return this;
  }
  /** gable roof, ridge along X (alongX) or Z */
  gable(x0: number, z0: number, x1: number, z1: number, ye: number, yr: number, c: RGB, alongX = true): this {
    const m = this.mb, xm = (x0 + x1) / 2, zm = (z0 + z1) / 2;
    if (alongX) {
      m.quad([x0, ye, z0], [x1, ye, z0], [x1, yr, zm], [x0, yr, zm], c, 0, 1, -1);
      m.quad([x0, ye, z1], [x1, ye, z1], [x1, yr, zm], [x0, yr, zm], mul(c, 0.85), 0, 1, 1);
      m.tri(x0, ye, z0, x0, ye, z1, x0, yr, zm, ...mul(c, 0.75) as [number, number, number], -1, 0, 0);
      m.tri(x1, ye, z0, x1, ye, z1, x1, yr, zm, ...mul(c, 0.75) as [number, number, number], 1, 0, 0);
    } else {
      m.quad([x0, ye, z0], [x0, ye, z1], [xm, yr, z1], [xm, yr, z0], c, -1, 1, 0);
      m.quad([x1, ye, z0], [x1, ye, z1], [xm, yr, z1], [xm, yr, z0], mul(c, 0.85), 1, 1, 0);
      m.tri(x0, ye, z0, x1, ye, z0, xm, yr, z0, ...mul(c, 0.75) as [number, number, number], 0, 0, -1);
      m.tri(x0, ye, z1, x1, ye, z1, xm, yr, z1, ...mul(c, 0.75) as [number, number, number], 0, 0, 1);
    }
    return this;
  }
  /** pyramid / hip roof (apex scaled by `top` 0..1 of the base: 0 = point) */
  pyramid(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, c: RGB): this {
    const m = this.mb, xm = (x0 + x1) / 2, zm = (z0 + z1) / 2;
    const k = (a: number): [number, number, number] => [c[0] * a, c[1] * a, c[2] * a];
    m.tri(x0, y0, z1, x1, y0, z1, xm, y1, zm, ...k(0.9), 0, 0.5, 1);
    m.tri(x0, y0, z0, x1, y0, z0, xm, y1, zm, ...k(1), 0, 0.5, -1);
    m.tri(x1, y0, z0, x1, y0, z1, xm, y1, zm, ...k(0.8), 1, 0.5, 0);
    m.tri(x0, y0, z0, x0, y0, z1, xm, y1, zm, ...k(0.8), -1, 0.5, 0);
    return this;
  }
  cyl(cx: number, cz: number, r: number, y0: number, y1: number, c: RGB, sides = 8, cap = true, r1 = r): this {
    const m = this.mb;
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2, am = (a0 + a1) / 2;
      const s = 0.8 + 0.2 * Math.max(0, Math.cos(am - 2.3));
      const px = [cx + Math.cos(a0) * r, cx + Math.cos(a1) * r, cx + Math.cos(a1) * r1, cx + Math.cos(a0) * r1];
      const pz = [cz + Math.sin(a0) * r, cz + Math.sin(a1) * r, cz + Math.sin(a1) * r1, cz + Math.sin(a0) * r1];
      m.quad([px[0], y0, pz[0]], [px[1], y0, pz[1]], [px[2], y1, pz[2]], [px[3], y1, pz[3]], mul(c, s), Math.cos(am), 0, Math.sin(am));
      if (cap) m.tri(cx, y1, cz, px[3], y1, pz[3], px[2], y1, pz[2], ...c as [number, number, number], 0, 1, 0);
    }
    return this;
  }
  cone(cx: number, cz: number, r: number, y0: number, y1: number, c: RGB, sides = 6): this {
    const m = this.mb;
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2, am = (a0 + a1) / 2;
      const s = 0.8 + 0.2 * Math.max(0, Math.cos(am - 2.3));
      m.tri(cx + Math.cos(a0) * r, y0, cz + Math.sin(a0) * r, cx + Math.cos(a1) * r, y0, cz + Math.sin(a1) * r, cx, y1, cz, c[0] * s, c[1] * s, c[2] * s, Math.cos(am), 0.4, Math.sin(am));
    }
    return this;
  }
  /** dark window bands wrapped around a box (n rows), offset a hair outside the walls */
  windows(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, rows: number, c: RGB, sides = 4): this {
    const m = this.mb, e = 0.004;
    for (let r = 0; r < rows; r++) {
      const ya = y0 + ((r + 0.3) / rows) * (y1 - y0), yb = y0 + ((r + 0.7) / rows) * (y1 - y0);
      m.quad([x0 + 0.05, ya, z1 + e], [x1 - 0.05, ya, z1 + e], [x1 - 0.05, yb, z1 + e], [x0 + 0.05, yb, z1 + e], c, 0, 0, 1);
      m.quad([x1 + e, ya, z0 + 0.05], [x1 + e, ya, z1 - 0.05], [x1 + e, yb, z1 - 0.05], [x1 + e, yb, z0 + 0.05], c, 1, 0, 0);
      if (sides > 2) {
        m.quad([x0 + 0.05, ya, z0 - e], [x1 - 0.05, ya, z0 - e], [x1 - 0.05, yb, z0 - e], [x0 + 0.05, yb, z0 - e], c, 0, 0, -1);
        m.quad([x0 - e, ya, z0 + 0.05], [x0 - e, ya, z1 - 0.05], [x0 - e, yb, z1 - 0.05], [x0 - e, yb, z0 + 0.05], c, -1, 0, 0);
      }
    }
    return this;
  }
  /** thin crop rows on a plate */
  rows(x0: number, z0: number, x1: number, z1: number, y: number, n: number, c: RGB): this {
    for (let i = 0; i < n; i++) { const z = z0 + ((i + 0.5) / n) * (z1 - z0), h = (z1 - z0) / n * 0.28; this.plate(x0, z - h, x1, z + h, y + 0.004, c); }
    return this;
  }
  done(): MeshData { return this.mb.finish(); }
}

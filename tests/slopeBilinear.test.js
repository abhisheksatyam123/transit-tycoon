import { describe, test, expect } from 'bun:test';
import { drawSloped, drawBilinear, bilinearH, bilinearGrid, smoothSlopes } from '../js/renderer/slope.js';
import { Heights } from '../js/renderer/heights.js';
import { HALF_W, HALF_H, HEIGHT_STEP as S } from '../js/renderer/iso.js';

/** Stub 2D context tracking the current transform, clip triangles and blits. */
function stubCtx() {
  const st = [];
  let m = [1, 0, 0, 1, 0, 0];
  let path = [];
  const ctx = {
    blits: [],
    clips: [],
    imageSmoothingEnabled: true,
    save() { st.push(m.slice()); },
    restore() { m = st.pop(); },
    transform(a, b, c, d, e, f) {
      const [A, B, C, D, E, F] = m;
      m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
    },
    beginPath() { path = []; },
    moveTo(x, y) { path.push([x, y]); },
    lineTo(x, y) { path.push([x, y]); },
    closePath() {},
    clip() { ctx.clips.push(path.slice()); },
    drawImage() { ctx.blits.push(m.slice()); },
  };
  return ctx;
}
const sprite = { canvas: {}, ax: 0, ay: 0, w: 64, h: 32 };
/** apply 2D affine m to flat point */
const ap = (m, x, y) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });

describe('bilinear sloped sprites', () => {
  test('bun has no Path2D: smooth slopes off (classic two-plane fold kept)', () => {
    expect(smoothSlopes()).toBe(false);
  });

  test('bilinearH hits the corners and is linear along tile axes', () => {
    const c = [2, 0, 1, 0];
    expect(bilinearH(c, 0, 0)).toBe(2);
    expect(bilinearH(c, 1, 0)).toBe(0);
    expect(bilinearH(c, 1, 1)).toBe(1);
    expect(bilinearH(c, 0, 1)).toBe(0);
    for (const v of [0.25, 0.5, 0.8]) {
      const a = bilinearH(c, 0, v), b = bilinearH(c, 0.5, v), d = bilinearH(c, 1, v);
      expect(b).toBeCloseTo((a + d) / 2, 12);
    }
  });

  test('grid size keeps the warp error <= 0.5px', () => {
    for (const k of [1, 2, 3, 4]) {
      const n = bilinearGrid(k);
      expect(n).toBeGreaterThanOrEqual(2);
      expect((S * k) / (4 * n * n)).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });

  test('flat and planar tiles are unchanged (single blit, no clip)', () => {
    let ctx = stubCtx();
    drawSloped(ctx, sprite, 100, 50, [1, 1, 1, 1], 0.6, true);
    expect(ctx.blits.length).toBe(1);
    expect(ctx.clips.length).toBe(0);
    ctx = stubCtx();
    drawSloped(ctx, sprite, 100, 50, [1, 1, 0, 0], 0.6, true); // planar incline
    expect(ctx.blits.length).toBe(1);
    expect(ctx.clips.length).toBe(0);
  });

  test('classic path still folds into two triangles', () => {
    const ctx = stubCtx();
    drawSloped(ctx, sprite, 0, 0, [1, 0, 0, 0], 0.6, false);
    expect(ctx.blits.length).toBe(2);
  });

  test('smooth path: every grid triangle maps its vertices onto the bilinear surface', () => {
    const c = [1, 0, 0, 0];
    const sx = 40, sy = 20;
    const ctx = stubCtx();
    const drawn = drawSloped(ctx, sprite, sx, sy, c, 0.6, true) ?? drawBilinear(stubCtx(), sprite, sx, sy, c, 0.6);
    const n = bilinearGrid(1);
    expect(ctx.blits.length).toBe(2 * n * n);
    expect(drawn === undefined || drawn === 2 * n * n).toBe(true);
    // sample flat points inside the tile: some triangle's transform must put each on the exact surface
    // within the documented 0.5px error, and points on the axis line v=0.5 exactly (no kink)
    const inTri = (P, x, y) => {
      const sgn = (a, b) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
      const d1 = sgn(P[0], P[1]), d2 = sgn(P[1], P[2]), d3 = sgn(P[2], P[0]);
      return !((d1 < -1e-9 || d2 < -1e-9 || d3 < -1e-9) && (d1 > 1e-9 || d2 > 1e-9 || d3 > 1e-9));
    };
    // error of the warp at (u,v): worst over the triangles whose clip contains the warped point
    const err = (u, v) => {
      const X = HALF_W * (u - v), Y = HALF_H * (u + v - 1);
      const want = sy + Y - S * bilinearH(c, u, v);
      let worst = 0, hits = 0;
      ctx.blits.forEach((m, t) => {
        const p = ap(m, X, Y);
        expect(p.x).toBeCloseTo(sx + X, 9); // x is never sheared
        if (!inTri(ctx.clips[t], p.x, p.y)) return;
        hits++;
        worst = Math.max(worst, Math.abs(p.y - want));
      });
      expect(hits).toBeGreaterThan(0);
      return worst;
    };
    for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) expect(err(i / 10, j / 10)).toBeLessThanOrEqual(0.6);
    for (let i = 0; i <= 20; i++) expect(err(i / 20, 0.5)).toBeLessThan(0.05); // axis centreline: straight
  });

  test('road centreline across a one-corner slope is straight in smooth mode, kinked in classic', () => {
    const c = [1, 0, 0, 0];
    // screen y of the road centreline (v=0.5) under each model, via Heights.surfaceH-equivalent formulas
    const line = (fn) => [0, 0.25, 0.5, 0.75, 1].map((u) => HALF_H * (u + 0.5 - 1) - S * fn(u, 0.5));
    const bil = line((u, v) => bilinearH(c, u, v));
    const d1 = bil[1] - bil[0], d2 = bil[4] - bil[3];
    expect(d1).toBeCloseTo(d2, 12); // constant slope = straight
    const tri = (u, v) => (u >= v ? c[0] + (c[1] - c[0]) * u + (c[2] - c[1]) * v : c[0] + (c[2] - c[3]) * u + (c[3] - c[0]) * v);
    const cl = line(tri);
    expect(Math.abs((cl[1] - cl[0]) - (cl[4] - cl[3]))).toBeGreaterThan(1); // folded at the N–S diagonal
  });

  test('outer cells overhang the tile edge by the seam', () => {
    const ctx = stubCtx();
    drawBilinear(ctx, sprite, 0, 0, [1, 0, 0, 0], 1.8);
    const xs = ctx.clips.flat().map((p) => p[0]);
    expect(Math.max(...xs)).toBeGreaterThan(HALF_W + 1);
    expect(Math.min(...xs)).toBeLessThan(-HALF_W - 1);
  });

  test('Heights.surfaceH keeps the classic triangle model without Path2D', () => {
    const W = 2, H = 2;
    const tiles = [];
    for (let i = 0; i < W * H; i++) tiles.push({ terrain: 'grass', height: i === 0 ? 1 : 0 });
    const h = new Heights({ width: W, height: H, tiles });
    const c = h.tileCorners(0, 0);
    expect(c).toEqual([1, 0, 0, 0]);
    expect(h.surfaceH(0, 0)).toBeCloseTo(0.5, 12); // two-plane: centre on N–S diagonal = (hN+hS)/2
    expect(h.centerH(0, 0)).toBeCloseTo(0.25, 12);
  });
});

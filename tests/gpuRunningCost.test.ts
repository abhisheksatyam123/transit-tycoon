import { describe, test, expect } from 'bun:test';
import { collectArrows, arrowAngle, arrowMesh, ARROW_LEN, type ArrowPlan } from '../js/gpu/oneWayPlan.ts';
import { inIsoView } from '../js/gpu/cull.ts';
import { fillSmoke, puff, GPU_SMOKE_KINDS, SMOKE_POOL, type SmokeArrays } from '../js/gpu/smokePlan.ts';
import { Smoke, KIND_SMOKE, KIND_SPARK, KIND_DARK } from '../js/renderer/particles.js';
import { HALF_W, HALF_H } from '../js/renderer/iso.js';
import { K } from '../js/gpu/projection.ts';

const E = 2, S = 4, N = 1, W = 8; // road bits (renderer/layers/oneway.js: E|W = x axis, N|S = y axis)

describe('one-way arrows', () => {
  test('angle follows the canvas rule (1 = +axis, 2 = -axis; axis from the road bits)', () => {
    expect(arrowAngle(1, E | W)).toBe(0);
    expect(arrowAngle(2, E | W)).toBe(Math.PI);
    expect(arrowAngle(1, N | S)).toBe(Math.PI / 2);
    expect(arrowAngle(2, N | S)).toBe(-Math.PI / 2);
    expect(arrowAngle(1, E)).toBe(0); // dead end stub counts as x axis
    expect(arrowAngle(1, E | S)).toBe(Math.PI / 2); // not a straight x road -> y axis like the canvas
  });
  test('collects only visible one-way tiles without buildings', () => {
    const Wd = 8, H = 8, tiles: any[] = [];
    for (let i = 0; i < Wd * H; i++) tiles.push({ terrain: 'grass', height: 0, rail: 0, road: 0 });
    const set = (x: number, y: number, t: any) => Object.assign(tiles[y * Wd + x], t);
    set(2, 2, { road: E | W, oneWay: 1 }); set(3, 2, { road: E | W, oneWay: 2 }); set(4, 4, { road: N | S, oneWay: 1, building: { type: 'house' } });
    set(7, 7, { road: N | S, oneWay: 1 }); set(1, 1, { road: N | S });
    const out: ArrowPlan[] = [];
    const n = collectArrows(tiles, Wd, H, { x0: 0, y0: 0, x1: 5, y1: 5 }, out);
    expect(n).toBe(2);
    expect(out.slice(0, n).map((a) => [a.x, a.y, a.ang])).toEqual([[2, 2, 0], [3, 2, Math.PI]]);
    expect(collectArrows(tiles, Wd, H, { x0: -5, y0: -5, x1: 20, y1: 20 }, out)).toBe(3); // clamped to the map, building tile skipped
  });
  test('arrow mesh is a flat +x arrow within a tile', () => {
    const m = arrowMesh();
    expect(m.vertexCount).toBe(9);
    let x0 = 9, x1 = -9, y = 0;
    for (let i = 0; i < m.vertexCount; i++) { x0 = Math.min(x0, m.position[i * 3]); x1 = Math.max(x1, m.position[i * 3]); y = Math.max(y, Math.abs(m.position[i * 3 + 1])); expect(m.normal[i * 3 + 1]).toBe(1); }
    expect(x1).toBeCloseTo(ARROW_LEN / 2); expect(x0).toBeCloseTo(-ARROW_LEN / 2); expect(y).toBe(0);
  });
});

describe('CPU view culling', () => {
  const view = { x0: -400, y0: -300, x1: 400, y1: 300 };
  test('keeps points on screen, drops far ones', () => {
    expect(inIsoView(0, 0, view)).toBe(true);
    expect(inIsoView(10, 10, view)).toBe(true); // sx 0, sy 320 (inside the 340 px height pad)
    expect(inIsoView(100, 0, view)).toBe(false); // sx = 100 * HALF_W
    expect(inIsoView(30, 30, view)).toBe(false); // sy = 60 * HALF_H far below
    expect(inIsoView(-20, -20, view)).toBe(false); // far above
  });
  test('horizontal padding and tall pad below the view', () => {
    const sx = (x: number, y: number) => (x - y) * HALF_W;
    expect(sx(6, 0)).toBeLessThan(view.x1 + 96); expect(inIsoView(6, 0, view)).toBe(true);
    expect(inIsoView(20, 0, view)).toBe(false);
  });
});

function pool(n: number): SmokeArrays {
  return { x: new Float32Array(n), y: new Float32Array(n), age: new Float32Array(n), life: new Float32Array(n).fill(2), size: new Float32Array(n).fill(3), kind: new Uint8Array(n), count: 0 };
}
describe('smoke puffs on the GPU', () => {
  test('puff radius grows, alpha fades with age', () => {
    const a = { r: 0, a: 0, rgb: [1, 1, 1] as [number, number, number] }, b = { ...a };
    puff(KIND_SMOKE, 3, 0, a); puff(KIND_SMOKE, 3, 0.8, b);
    expect(b.r).toBeGreaterThan(a.r); expect(b.a).toBeLessThan(a.a); expect(a.a).toBeGreaterThan(0.3);
    puff(KIND_DARK, 3, 0, b); expect(b.rgb[0]).toBeLessThan(0.1); // dark smoke is dark in linear light
  });
  test('only smoke-like kinds are drawn by the pool; sparks stay on the 2D overlay', () => {
    expect(GPU_SMOKE_KINDS[KIND_SMOKE]).toBe(1); expect(GPU_SMOKE_KINDS[KIND_DARK]).toBe(1); expect(GPU_SMOKE_KINDS[KIND_SPARK]).toBe(0);
  });
  test('fillSmoke places billboards at the iso point, culls outside the view, respects the cap', () => {
    const p = pool(5); p.count = 5;
    const at = (i: number, x: number, y: number, kind = 0, age = 0.5) => { p.x[i] = x; p.y[i] = y; p.kind[i] = kind; p.age[i] = age; };
    at(0, 0, 0); at(1, 5000, 0); at(2, 10, 10, KIND_SPARK); at(3, -20, 30, 1); at(4, 0, 0, 0, 5); // 4: age beyond life -> t clamps to 1 (alpha 0)
    const mat = new Float32Array(16 * 8), al = new Float32Array(8), col = new Float32Array(24);
    const n = fillSmoke(p, { x0: -300, y0: -200, x1: 300, y1: 200 }, 1, mat, al, col);
    expect(n).toBe(3); // 1 culled, 1 spark skipped
    // instance 0 at screen (0, 0): ground tile (0,0) pushed toward the camera; uniform scale = 2r / K
    const t = 0.5 / 2, r = 3 * (1.25 + t * 3.8);
    expect(mat[0]).toBeCloseTo((2 * r) / K, 5); expect(mat[5]).toBe(mat[0]); expect(mat[15]).toBe(1);
    expect(al[0]).toBeGreaterThan(0); expect(al[2]).toBe(0);
    expect(fillSmoke(p, null, 1, mat, al, col, 2)).toBe(2); // cap
    expect(SMOKE_POOL).toBe(1000);
    // linear shade scales the colour (night)
    fillSmoke(p, null, 0.5, mat, al, col); const dim = col[0]; fillSmoke(p, null, 1, mat, al, col); expect(dim).toBeCloseTo(col[0] * 0.5, 6);
    // screen -> world: x = (a + b) / 2 with a = sx / HALF_W, b = sy / HALF_H (before the camera lift)
    const q = pool(1); q.count = 1; q.x[0] = 2 * HALF_W; q.y[0] = 4 * HALF_H; q.life[0] = 2; q.size[0] = 3;
    fillSmoke(q, null, 1, mat, al, col);
    expect(mat[12]).toBeGreaterThan(3); expect(mat[14]).toBeGreaterThan(1); expect(mat[13]).toBeGreaterThan(0);
  });
  test('Smoke.skipDraw advances particles but does not draw them (GPU kinds)', () => {
    const s = new Smoke(); s.add(0, 0, 3, KIND_SMOKE, 2, 0, -10); s.add(0, 0, 3, KIND_SPARK, 2, 0, 0);
    let fills = 0; const ctx: any = new Proxy({}, { get: (_t, k) => (k === 'fill' ? () => { fills++; } : () => {}), set: () => true });
    s.skipDraw = GPU_SMOKE_KINDS; s.draw(ctx, 0.1, null);
    expect(s.count).toBe(2); expect(s.age[0]).toBeCloseTo(0.1); expect(s.y[0]).toBeLessThan(0);
    const withSkip = fills;
    s.skipDraw = null; s.draw(ctx, 0.1, null);
    expect(fills - withSkip).toBeGreaterThan(withSkip); // smoke fills 2 arcs, the spark 2 -> more when nothing is skipped
  });
});

/** Rail tile builder: ballast, sleepers, two rails, arc corners, junctions, signals, catenary, level crossing barriers. */
import { toLinear, BALLAST, RAIL_STEEL } from '../colors.js';
import { VSCALE } from '../projection.js';
import { TileCtx, DX, DY, box, bar, sampleH } from './geom.js';
import { armsOf, bend } from './road.js';
import type { HeightsLike, TileLike } from '../types.js';

export const E_BALLAST = 0.05, E_SLEEPER = 0.07, E_STEEL = 0.09;
export const SLEEPER = toLinear('#4a3a2c'), POLE = toLinear('#6c7077'), WIRE = toLinear('#2b2d31');
const LAMP = { green: toLinear('#3ddc5a'), amber: toLinear('#f0b429'), red: toLinear('#e5483d') };
const BARRIER = toLinear('#e8e8e0'), BARRIER_RED = toLinear('#d23a2f');
export const HALF_BALLAST = 0.17, GAUGE = 0.075;

export function buildRail(c: TileCtx, t: TileLike, mask: number, onRoad: boolean): void {
  const { tx: x, ty: y } = c;
  const ballast = toLinear(BALLAST), steel = toLinear(RAIL_STEEL), L = 'rail';
  const ar = armsOf(mask), n = ar.length;
  if (!n) return;
  if (n === 2 && mask !== 5 && mask !== 10) {
    const f = bend(x, y, ar[0], ar[1]), h = Math.PI / 2;
    if (!onRoad) c.arc(f.ox, f.oy, f.bx, f.by, f.cx, f.cy, 0.5 - HALF_BALLAST, 0.5 + HALF_BALLAST, 0, h, L, E_BALLAST, ballast);
    for (let i = 0; i < 6; i++) { // radial sleepers
      const a = (i + 0.5) * h / 6;
      const P = (aa: number, r: number): number[] => [f.ox + r * (Math.cos(aa) * f.bx + Math.sin(aa) * f.cx), f.oy + r * (Math.cos(aa) * f.by + Math.sin(aa) * f.cy)];
      c.poly([P(a - 0.04, 0.39), P(a - 0.04, 0.61), P(a + 0.04, 0.61), P(a + 0.04, 0.39)], L, E_SLEEPER, SLEEPER);
    }
    for (const s of [-1, 1]) c.arc(f.ox, f.oy, f.bx, f.by, f.cx, f.cy, 0.5 + s * GAUGE - 0.008, 0.5 + s * GAUGE + 0.008, 0, h, L, E_STEEL, steel);
    return;
  }
  const junction = n !== 2;
  for (const d of ar) {
    const ax = DX[d], ay = DY[d], px = -ay, py = ax;
    if (!onRoad) c.rect(x + ax * 0.25, y + ay * 0.25, ax, ay, 0.5, 2 * HALF_BALLAST, L, E_BALLAST, ballast);
    for (const o of [0.08, 0.2, 0.32, 0.44]) c.rect(x + ax * o, y + ay * o, ax, ay, 0.035, 0.2, L, E_SLEEPER, SLEEPER);
    for (const s of [-1, 1]) c.rect(x + ax * 0.25 + px * s * GAUGE, y + ay * 0.25 + py * s * GAUGE, ax, ay, 0.5, 0.016, L, E_STEEL, steel);
  }
  if (junction && !onRoad) c.rect(x, y, 1, 0, 2 * HALF_BALLAST, 2 * HALF_BALLAST, L, E_BALLAST, ballast);
}

/** Level crossing: striped barrier posts at the four corners of the road/rail overlap. */
export function buildCrossing(c: TileCtx, roadHW: number): void {
  const { tx: x, ty: y } = c, vy = sampleH(c.hs, x, y, x, y, 'road') * VSCALE;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const px = x + sx * (roadHW + 0.05), py = y + sy * 0.2;
    box(c.mb, px, vy, py, 1, 0, 0.012, 0.012, 0.09, BARRIER);
    box(c.mb, px, vy + 0.06, py, 1, 0, 0.012, 0.012, 0.03, BARRIER_RED);
  }
}

/** Where the signal post stands: beside the track, ahead of the tile centre (shared by the static post and the live lamp pool). */
export function signalSpot(hs: HeightsLike, t: TileLike, x: number, y: number, mask: number): { x: number; y: number; base: number } {
  const vert = mask & 5, ax = vert ? 0 : 1, ay = vert ? 1 : 0, px = -ay, py = ax;
  const gx = x + px * 0.2 + ax * 0.2, gy = y + py * 0.2 + ay * 0.2;
  return { x: gx, y: gy, base: sampleH(hs, x, y, gx, gy, 'rail') * VSCALE };
}
/** Height of the lamp centre above the post base. */
export const LAMP_RISE = 0.225;
export const LAMP_SIZE = { w: 0.044, h: 0.05 };
/** Lamp colour per aspect (linear rgb); the live aspect is drawn by the instanced lamp pool (signalLamps.ts), not baked in the chunk. */
export const LAMP_RGB = LAMP;

/** Signal post beside the track; the lamp itself is an instance of the per-frame lamp pool (aspect changes never rebuild chunks). */
export function buildSignal(c: TileCtx, t: TileLike, mask: number): void {
  const g = signalSpot(c.hs, t, c.tx, c.ty, mask);
  box(c.mb, g.x, g.base, g.y, 1, 0, 0.012, 0.012, 0.2, POLE);
  box(c.mb, g.x, g.base + 0.2, g.y, 1, 0, 0.026, 0.026, 0.004, POLE); // lamp housing plate under the pooled lamp
}

/** Catenary mast per electrified rail tile plus contact wire along each arm. */
export function buildCatenary(c: TileCtx, mask: number): void {
  const { tx: x, ty: y } = c;
  const vert = mask & 5, ax = c.axis ? c.axis[0] : vert ? 0 : 1, ay = c.axis ? c.axis[1] : vert ? 1 : 0, px = -ay, py = ax;
  const mx = x + px * 0.24, my = y + py * 0.24, base = sampleH(c.hs, x, y, mx, my, 'rail') * VSCALE, top = 0.34;
  box(c.mb, mx, base, my, 1, 0, 0.01, 0.01, top, POLE);
  bar(c.mb, [mx, base + top - 0.01, my], [x, base + top - 0.01, y], 0.012, 0.012, POLE);
  for (const d of armsOf(mask)) {
    const ex = x + DX[d] * 0.5, ey = y + DY[d] * 0.5;
    const b1 = sampleH(c.hs, x, y, x, y, 'rail') * VSCALE, b2 = sampleH(c.hs, x, y, ex, ey, 'rail') * VSCALE;
    bar(c.mb, [x, b1 + top - 0.02, y], [ex, b2 + top - 0.02, ey], 0.006, 0.006, WIRE);
  }
}

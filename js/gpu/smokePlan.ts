/** GPU smoke/steam puffs: pure conversion of the canvas particle pool (renderer/particles.js Smoke) into instance data. */
import { HALF_W, HALF_H } from '../renderer/iso.js';
import { K, TOWARD_CAMERA } from './projection.js';
import { toLinear } from './colors.js';

export interface SmokeArrays { x: Float32Array; y: Float32Array; age: Float32Array; life: Float32Array; size: Float32Array; kind: Uint8Array; count: number }
export interface View { x0: number; y0: number; x1: number; y1: number }

/** particle kinds drawn by the GPU pool (the rest - sparks, wakes, slipstream, leaves - stay on the 2D overlay). */
export const GPU_SMOKE_KINDS = new Uint8Array(16);
for (const k of [0, 1, 4, 9, 12]) GPU_SMOKE_KINDS[k] = 1;
export const SMOKE_POOL = 1000;
/** how far the billboards are pushed toward the camera (depth only; depthTest is off) */
export const LIFT = 40;

const RGB: Record<number, [number, number, number]> = {
  0: toLinear('#e8edf3'), 1: toLinear('#46464c'), 4: toLinear('#9ca3af'), 9: toLinear('#faf8f2'), 12: toLinear('#e6f4fc'),
};
/** radius (canvas px at zoom 1), alpha and colour of one particle at normalised age t */
export function puff(kind: number, size: number, t: number, out: { r: number; a: number; rgb: [number, number, number] }): void {
  const f = 1 - t;
  switch (kind) {
    case 0: case 1: out.r = size * (1.25 + t * 3.8); out.a = 0.62 * f; break; // outer halo 0.34 + core 0.72 merged into one soft disc
    case 9: out.r = size * (1.35 + t * 3.5); out.a = 0.5 * f; break;
    case 12: out.r = size * (1.2 + t * 2.8); out.a = 0.3 * f; break;
    default: out.r = size * (1 + t * 3.5); out.a = 0.45 * f; break;
  }
  out.rgb = RGB[kind] || RGB[4];
}

const tmp = { r: 0, a: 0, rgb: [1, 1, 1] as [number, number, number] };
/**
 * Fill instance matrices (16 floats each: uniform scale + translation), alpha and rgb for the GPU-drawn kinds that are inside `view`
 * (canvas iso px, padded). Returns the number of instances written (<= cap).
 */
export function fillSmoke(sm: SmokeArrays, view: View | null, shade: number, mat: Float32Array, alpha: Float32Array, col: Float32Array, cap = SMOKE_POOL): number {
  let n = 0;
  const pad = 48;
  for (let i = 0; i < sm.count && n < cap; i++) {
    const k = sm.kind[i];
    if (!GPU_SMOKE_KINDS[k]) continue;
    const x = sm.x[i], y = sm.y[i];
    if (view && (x < view.x0 - pad || x > view.x1 + pad || y < view.y0 - pad || y > view.y1 + pad)) continue;
    const life = sm.life[i]; if (!(life > 0)) continue;
    const t = Math.min(1, sm.age[i] / life);
    puff(k, sm.size[i], t, tmp);
    const a = (x / HALF_W), b = (y / HALF_H); // ground-plane tile coords of the screen point
    const s = (2 * tmp.r) / K, o = n * 16;
    mat[o] = s; mat[o + 1] = 0; mat[o + 2] = 0; mat[o + 3] = 0;
    mat[o + 4] = 0; mat[o + 5] = s; mat[o + 6] = 0; mat[o + 7] = 0;
    mat[o + 8] = 0; mat[o + 9] = 0; mat[o + 10] = s; mat[o + 11] = 0;
    mat[o + 12] = (a + b) / 2 + TOWARD_CAMERA[0] * LIFT; mat[o + 13] = TOWARD_CAMERA[1] * LIFT; mat[o + 14] = (b - a) / 2 + TOWARD_CAMERA[2] * LIFT; mat[o + 15] = 1;
    alpha[n] = tmp.a;
    col[n * 3] = tmp.rgb[0] * shade; col[n * 3 + 1] = tmp.rgb[1] * shade; col[n * 3 + 2] = tmp.rgb[2] * shade;
    n++;
  }
  return n;
}

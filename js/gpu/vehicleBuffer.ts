/** Vehicle segments -> instance matrices (pure). Segment shape = the canvas renderer's buckets entries (renderer.collectVehicles). */
import { composeTRS } from './shapes.js';
import { VSCALE } from './projection.js';
import { toLinear } from './colors.js';
import type { HeightsLike } from './types.js';

export const VEHICLE_KINDS = ['train', 'road', 'ship', 'aircraft'] as const;
export type VehicleKind = (typeof VEHICLE_KINDS)[number];
export interface SegLike { x: number; y: number; dir?: number; part?: string; _rx?: number; _ry?: number; _dx?: number; _dy?: number; _alt?: number; _info?: { kind?: string } | null; loaded?: boolean; [k: string]: any }

const DIR_VEC: Record<number, [number, number]> = { 1: [0, -1], 2: [1, 0], 4: [0, 1], 8: [-1, 0] };
/** length (x), height, width (z) in tile units */
const SIZE: Record<string, [number, number, number]> = { loco: [0.46, 0.2, 0.17], wagon: [0.4, 0.17, 0.16], road: [0.26, 0.13, 0.12], ship: [0.8, 0.22, 0.26], aircraft: [0.5, 0.1, 0.5] };
const COL: Record<string, readonly number[]> = {
  loco: toLinear('#c0392b'), wagon: toLinear('#8c96a0'), bus: toLinear('#f2c230'), truck: toLinear('#2f6fd0'), ship: toLinear('#e8e8e8'), aircraft: toLinear('#f5f7fa'),
};

export function vehicleKindOf(s: SegLike): VehicleKind {
  const p = s.part;
  if (p === 'loco' || p === 'wagon') return 'train';
  if (p === 'ship') return 'ship';
  if (p === 'aircraft') return 'aircraft';
  return 'road';
}

export function headingOf(dir: number | undefined): number {
  const v = DIR_VEC[dir ?? 2] || DIR_VEC[2];
  return -Math.atan2(v[1], v[0]);
}

/** Write one segment at slot `i` of (matrices, colours); returns false when the segment is not drawable. */
export function writeSegment(mat: Float32Array, col: Float32Array, i: number, s: SegLike, hs: HeightsLike): boolean {
  if (s._dispatchConstruction || s._serviceTrip) { /* construction/service trips are boxed as road vehicles */ }
  const kind = vehicleKindOf(s);
  const x = (s._rx !== undefined ? s._rx : s.x) + (s._dx || 0), y = (s._ry !== undefined ? s._ry : s.y) + (s._dy || 0);
  const layer = kind === 'train' ? 'rail' : kind === 'road' ? 'road' : null;
  let h = hs.surfaceH(x, y, layer);
  const part = kind === 'train' ? (s.part as string) : kind === 'road' ? (s.part === 'truck' ? 'truck' : 'bus') : kind;
  const size = SIZE[kind === 'road' ? 'road' : part] || SIZE.road;
  if (kind === 'aircraft') h += (s._alt || 0) * 7.5;
  composeTRS(mat, i * 16, x, h * VSCALE + (kind === 'ship' ? -0.02 : 0.03), y, headingOf(s.dir), size[0], size[1], size[2]);
  const c = COL[part] || COL.bus;
  col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  return true;
}

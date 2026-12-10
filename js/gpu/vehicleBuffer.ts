/** Vehicle segments -> poses / instance matrices (pure). Segment shape = the canvas renderer's buckets entries (renderer.collectVehicles). */
import { VSCALE, K, ELEV } from './projection.js';
import { toLinear } from './colors.js';
import { playerVehicleColour } from '../renderer/palette.js';
import { smoothPose, poseCovered, getPoseMap, angleFromBit } from '../renderer/net/pose.js';
import { computeShipMotion } from '../renderer/shipAnim.js';
import { angOf, yawFromAng, familyOfSeg, type Family } from './vehicles/families.js';
import type { HeightsLike } from './types.js';

export const VEHICLE_KINDS = ['train', 'road', 'ship', 'aircraft'] as const;
export type VehicleKind = (typeof VEHICLE_KINDS)[number];
export interface SegLike { x: number; y: number; dir?: number; ang?: number; part?: string; _rx?: number; _ry?: number; _dx?: number; _dy?: number; _pang?: number; _alt?: number; _gang?: number; _info?: { kind?: string } | null; loaded?: boolean; [k: string]: any }

const DIR_VEC: Record<number, [number, number]> = { 1: [0, -1], 2: [1, 0], 4: [0, 1], 8: [-1, 0] };
/** world Y per canvas screen px */
export const PX_Y = 1 / (K * Math.cos(ELEV));
/** aircraft: world px of lift at alt = 1 (layers/air.js ALT_PX) */
export const ALT_PX = 60;

export function vehicleKindOf(s: SegLike): VehicleKind {
  const p = s.part;
  if (p === 'loco' || p === 'wagon') return 'train';
  if (p === 'ship') return 'ship';
  if (p === 'aircraft') return 'aircraft';
  return 'road';
}

/** yaw of a 4-way dir bit (legacy helper) */
export function headingOf(dir: number | undefined): number {
  const v = DIR_VEC[dir ?? 2] || DIR_VEC[2];
  return -Math.atan2(v[1], v[0]);
}

export interface Pose { px: number; py: number; pz: number; yaw: number; pitch: number; roll: number; ang: number; ground: number }
export function newPose(): Pose { return { px: 0, py: 0, pz: 0, yaw: 0, pitch: 0, roll: 0, ang: 0, ground: 0 }; }

/** Pose of one segment: same screen-space centre as the canvas (tile (x,y) height + lane/curve offsets), full heading from ang, slope pitch. */
export function poseOf(s: SegLike, hs: HeightsLike, frame: number, out: Pose = newPose()): Pose {
  const kind = vehicleKindOf(s);
  const layer = kind === 'train' ? 'rail' : kind === 'road' ? 'road' : null;
  let x = s.x, y = s.y, ang = angOf(s);
  if (kind === 'road') {
    if (s._dx !== undefined && s._dy !== undefined) { x += s._dx; y += s._dy; }
    else if (s._rx !== undefined) { x = s._rx; y = s._ry ?? y; }
  } else if (kind === 'train' && !s._posed) {
    const map = getPoseMap();
    if (map && poseCovered(map, 'rail', s.x, s.y)) {
      const p = smoothPose(map, 'rail', s.x, s.y, angleFromBit(s.dir ?? 2));
      if (p) { x = p.x; y = p.y; ang = p.angle; }
    }
  }
  const h = hs.surfaceH(s.x, s.y, layer);
  out.ground = h * VSCALE;
  out.px = x; out.pz = y; out.ang = ang; out.yaw = yawFromAng(ang); out.pitch = 0; out.roll = 0;
  if (kind === 'ship') {
    const m = computeShipMotion(s._info, s, s._frame ?? frame, false);
    out.py = h * VSCALE - 0.02 - m.heaveDy * PX_Y;
    out.roll = m.rollRad;
  } else if (kind === 'aircraft') {
    out.py = h * VSCALE + Math.max(0, Math.min(1, s._alt || 0)) * ALT_PX * PX_Y + 0.03;
  } else {
    const c = Math.cos(ang), n = Math.sin(ang), d = 0.2;
    const dh = (hs.surfaceH(x + c * d, y + n * d, layer) - hs.surfaceH(x - c * d, y - n * d, layer)) * VSCALE;
    out.pitch = Math.atan2(dh, 2 * d);
    out.py = h * VSCALE + 0.03;
  }
  return out;
}

/** column-major 4x4: T(p) * Ry(yaw) Rz(pitch) Rx(roll) * T(0,ly,0) * S(sx,sy,sz) */
export function composePose(m: Float32Array, o: number, px: number, py: number, pz: number, yaw: number, pitch: number, roll: number, sx: number, sy: number, sz: number, ly = 0): void {
  const cy = Math.cos(yaw), sY = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const c0x = cy * cp, c0y = sp, c0z = -sY * cp;
  const c1x = cy * -sp * cr + sY * sr, c1y = cp * cr, c1z = sY * sp * cr + cy * sr;
  const c2x = cy * sp * sr + sY * cr, c2y = -cp * sr, c2z = -sY * sp * sr + cy * cr;
  m[o] = c0x * sx; m[o + 1] = c0y * sx; m[o + 2] = c0z * sx; m[o + 3] = 0;
  m[o + 4] = c1x * sy; m[o + 5] = c1y * sy; m[o + 6] = c1z * sy; m[o + 7] = 0;
  m[o + 8] = c2x * sz; m[o + 9] = c2y * sz; m[o + 10] = c2z * sz; m[o + 11] = 0;
  m[o + 12] = px + c1x * ly; m[o + 13] = py + c1y * ly; m[o + 14] = pz + c1z * ly; m[o + 15] = 1;
}

const CAB = ['#1e6fd9', '#f2c230', '#b91c1c', '#e5e7eb', '#166534'].map((h) => toLinear(h));
const DEFAULT_TINT: Record<string, string> = { loco: '#c0392b', wagon: '#8c96a0', bus: '#f2c230', truck: '#2f6fd0', ship: '#ffffff', aircraft: '#2563eb', tram: '#2f9e6f' };
function hash2(str: string, n: number): number {
  let h = n | 0;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
  h ^= h >>> 15;
  return (Math.imul(h, 0x2c1b3c6d) ^ (h >>> 9)) >>> 0;
}
const hexOk = (h: any): h is string => typeof h === 'string' && h[0] === '#';

/** Livery (tint) colour, canvas precedence: vehicle paint > own livery > group/type colour > company colour; trucks fall back to the hash cab colour. */
export function liveryOf(s: SegLike, fam: Family | string): readonly number[] {
  const v: any = s._info;
  let hex: string | undefined;
  if (v) {
    if (v.colour && v.ownerId == null && hexOk(v.colour)) hex = v.colour;
    else if (hexOk(v.livery)) hex = v.livery;
    else if (hexOk(s._gc)) hex = s._gc;
    else if (v.ownerId == null) hex = playerVehicleColour() || undefined;
  } else if (hexOk(s._gc)) hex = s._gc;
  if (hex) return fam.startsWith('air_') ? mixWhite(toLinear(hex), 0.55) : toLinear(hex);
  if (fam.startsWith('truck') && v) return CAB[hash2(v.modelId || 'truck', v.id | 0) % CAB.length];
  const part = s.part === 'bus' && v && v.roadType === 'tram' ? 'tram' : s.part || 'bus';
  const t = toLinear(DEFAULT_TINT[part] || '#f2c230');
  return fam.startsWith('air_') ? mixWhite(t, 0.55) : t;
}
function mixWhite(c: readonly number[], k: number): number[] { return [c[0] + (1 - c[0]) * k, c[1] + (1 - c[1]) * k, c[2] + (1 - c[2]) * k]; }

/** Back-compat single-slot writer: body matrix + livery colour for segment `s` at slot `i`. */
export function writeSegment(mat: Float32Array, col: Float32Array, i: number, s: SegLike, hs: HeightsLike, frame = 0): boolean {
  const p = poseOf(s, hs, frame);
  composePose(mat, i * 16, p.px, p.py, p.pz, p.yaw, p.pitch, p.roll, 1, 1, 1);
  const c = liveryOf(s, familyOfSeg(s));
  col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  return true;
}

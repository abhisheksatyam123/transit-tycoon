/**
 * Pure data side of the live signal lamps: which tiles carry a signal lamp (per chunk) and the instance matrices / colours for a
 * set of lamps given the current aspects. No three.js; see signalLamps.ts for the instanced pool that draws them.
 */
import { LAMP_RGB, LAMP_RISE, signalSpot } from './rail.js';
import { CHUNK, type HeightsLike, type MapLike } from '../types.js';

export interface Lamp { x: number; y: number; wx: number; wy: number; wz: number }
export type Aspect = 'green' | 'amber' | 'red';

/** Lamps (signals on rail tiles) of chunk (cx,cy), with their world positions on the current terrain. */
export function collectLamps(map: MapLike, hs: HeightsLike, cx: number, cy: number): Lamp[] {
  const W = map.width, x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(W, x0 + CHUNK), y1 = Math.min(map.height, y0 + CHUNK), out: Lamp[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const t = map.tiles[y * W + x];
    if (!t || !t.signal || !(t.rail & 15) || (t.tunnel && !t.tunnelPortal)) continue;
    const g = signalSpot(hs, t, x, y, (t.rail & 15) || 5);
    out.push({ x, y, wx: g.x, wy: g.base + LAMP_RISE, wz: g.y });
  }
  return out;
}

/** Same lamp set? (positions of chunk lamps change only when signals are built / removed / terrain moves). */
export function sameLamps(a: Lamp[], b: Lamp[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i].x !== b[i].x || a[i].y !== b[i].y || Math.abs(a[i].wy - b[i].wy) > 1e-4) return false;
  return true;
}

/** Write instance matrices (16 floats, column-major, translation only) and colours; returns a hash that changes when any lamp or colour changes. */
export function fillLamps(lamps: Lamp[], aspect: (x: number, y: number) => Aspect, mat: Float32Array, col: Float32Array): number {
  let h = lamps.length | 0;
  for (let i = 0; i < lamps.length; i++) {
    const l = lamps[i], a = aspect(l.x, l.y), c = LAMP_RGB[a] || LAMP_RGB.green, o = i * 16;
    mat.fill(0, o, o + 16);
    mat[o] = mat[o + 5] = mat[o + 10] = mat[o + 15] = 1;
    mat[o + 12] = l.wx; mat[o + 13] = l.wy; mat[o + 14] = l.wz;
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    h = (Math.imul(h, 31) + (a === 'red' ? 1 : a === 'amber' ? 2 : 3) + l.x * 7 + l.y * 13) | 0;
  }
  return h;
}

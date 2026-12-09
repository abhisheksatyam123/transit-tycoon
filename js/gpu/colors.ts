import { TERRAIN } from '../renderer/palette.js';

const cache = new Map<string, [number, number, number]>();
const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** '#rrggbb' or 0xrrggbb -> linear-light rgb (vertex/instance colours are consumed in linear space). */
export function toLinear(hex: string | number): [number, number, number] {
  const key = String(hex);
  let v = cache.get(key);
  if (v) return v;
  const n = typeof hex === 'number' ? hex : parseInt(hex.replace('#', ''), 16);
  v = [lin(((n >> 16) & 255) / 255), lin(((n >> 8) & 255) / 255), lin((n & 255) / 255)];
  cache.set(key, v);
  return v;
}

/** Per-tile ground colour: the canvas palette's 4 variants picked by a tile hash. */
export function terrainColor(terrain: string, x: number, y: number): [number, number, number] {
  const set: string[] = (TERRAIN as Record<string, string[]>)[terrain] || TERRAIN.grass;
  return toLinear(set[((x * 7 + y * 13) ^ (x >> 2)) & 3]);
}

export const ROAD_COLORS: Record<string, string> = { dirt: '#8a6d48', cobble: '#8d8577', asphalt: '#45484e' };
export const BALLAST = '#8b8174';
export const RAIL_STEEL = '#33343a';

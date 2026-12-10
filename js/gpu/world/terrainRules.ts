/**
 * Pure terrain colour rules for the GPU ground mesh (no three.js, no DOM): deterministic per-corner noise, biome blending,
 * beach at shores, snow (terrain "snow", arctic snow line), seasonal grass tint and temperate winter cover. Mirrors
 * renderer/svg/infrastructure/groundSvg.js (GROUND_COLORS, blendWinterRgb, waterCornerDepth).
 */
import { blendWinterRgb, waterCornerDepth, GROUND_COLORS, WATER, computeSeason, computeWinterBlend } from '../../renderer/svg/infrastructure/groundSvg.js';
import { isArctic, snowLineOf } from '../../simulation/climate.js';
import type { MapLike, TileLike } from '../types.js';

export interface WorldStyle { season: 'spring' | 'summer' | 'autumn' | 'winter'; winter: number; arctic: boolean; snowLine: number }
export const DEFAULT_STYLE: WorldStyle = { season: 'summer', winter: 0, arctic: false, snowLine: 5 };
let style: WorldStyle = DEFAULT_STYLE;
export function getWorldStyle(): WorldStyle { return style; }
/** Derive the style from a game state (season from month, winter tier, arctic climate). */
export function styleOf(state: any): WorldStyle {
  if (!state) return DEFAULT_STYLE;
  return { season: computeSeason(state), winter: computeWinterBlend(state), arctic: isArctic(state), snowLine: snowLineOf(state) };
}
export const styleKey = (s: WorldStyle): string => [s.season, s.winter, s.arctic ? 1 : 0, s.snowLine].join('|');
/** Sets the style used by the next chunk builds; returns true when it changed (caller invalidates the ground). */
export function setWorldStyle(s: WorldStyle): boolean {
  if (styleKey(s) === styleKey(style)) return false;
  style = s;
  return true;
}

export type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export const SAND: RGB = hex('#d9c88a');
export const ROCK: RGB = hex('#7d7a70');
export const CLIFF: RGB = hex('#6e5c44');
export const SNOW: RGB = hex('#eef3f8');
const KINDS: Record<string, string> = { grass: 'grass', forest: 'forest', desert: 'desert', rock: 'rock', snow: 'snow' };
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Deterministic hash noise in [0,1) of an integer lattice point. */
export function hash2(x: number, y: number, s = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) % 65536) / 65536;
}
/** Smooth value noise (bilinear of hash2) at fractional coords. */
export function vnoise(x: number, y: number, s = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export const isWaterTile = (t: TileLike | undefined): boolean => !!t && t.terrain === 'water';

/** Effective biome kind of a land tile (arctic tiles at/above the snow line count as snow). */
export function tileKind(t: TileLike, st: WorldStyle): string {
  if (t.terrain === 'snow') return 'snow';
  if (st.arctic && (t.height | 0) >= st.snowLine && t.terrain !== 'water') return 'snow';
  return KINDS[t.terrain] || 'grass';
}

/** Base 0..255 colour of a biome at lattice noise value n (0..1), seasonally tinted. */
export function biomeRgb(kind: string, n: number, vx: number, vy: number, st: WorldStyle, elev = 0): RGB {
  const g: any = (GROUND_COLORS as any)[kind] || (GROUND_COLORS as any).grass;
  let c = mix(hex(g.base), hex(g.alt), Math.max(0, Math.min(1, n * 1.3 - 0.15)));
  const tone = 1 + (n - 0.5) * 0.12 * (kind === 'snow' ? 0.4 : 1);
  c = [c[0] * tone, c[1] * tone, c[2] * tone];
  const wn = vnoise(vx * 0.35, vy * 0.35, 7);
  const out = blendWinterRgb(c, kind, st.arctic ? 0 : st.winter, wn, st.arctic ? 'summer' : st.season, elev) as number[];
  return [out[0], out[1], out[2]];
}

/** Land colour (0..255) of corner (vx,vy): average of the adjacent land tiles' biomes, sand where it touches water. */
export function cornerRgb(map: MapLike, vx: number, vy: number, cornerH: number, st: WorldStyle): RGB {
  const W = map.width, H = map.height;
  let r = 0, g = 0, b = 0, n = 0, water = 0, snow = 0;
  for (let j = vy - 1; j <= vy; j++) for (let i = vx - 1; i <= vx; i++) {
    if (i < 0 || j < 0 || i >= W || j >= H) continue;
    const t = map.tiles[j * W + i];
    if (isWaterTile(t)) { water++; continue; }
    const k = tileKind(t, st);
    if (k === 'snow') snow++;
    const c = biomeRgb(k, hash2(i, j, 1) * 0.5 + vnoise(vx * 0.6, vy * 0.6, 3) * 0.5, vx, vy, st, t.height);
    r += c[0]; g += c[1]; b += c[2]; n++;
  }
  if (!n) return hex(WATER.deep);
  let c: RGB = [r / n, g / n, b / n];
  if (water > 0 && cornerH <= 1.01 && snow === 0) c = mix(c, SAND, Math.min(0.85, 0.45 + 0.2 * water));
  return c;
}

/** Is the land tile at the shore (any 4-neighbour is water)? */
export function isShoreTile(map: MapLike, x: number, y: number): boolean {
  const W = map.width, H = map.height;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const i = x + dx, j = y + dy;
    if (i >= 0 && j >= 0 && i < W && j < H && isWaterTile(map.tiles[j * W + i])) return true;
  }
  return false;
}

/** Steepness-based rock/cliff blend (0..1) from the triangle normal's y component. */
export function cliffAmount(ny: number): number { return Math.max(0, Math.min(1, (0.93 - ny) / 0.3)); }

/** Apply cliff colouring to a land colour (0..255) given the triangle's up-normal and terrain kind. */
export function withCliff(c: RGB, ny: number, kind: string): RGB {
  const a = cliffAmount(ny);
  if (a <= 0) return c;
  return mix(c, kind === 'snow' ? ROCK : CLIFF, a * 0.9);
}

/** Water depth 0 (shore) .. 1 (open) at a corner; shares waterCornerDepth with the canvas. */
export function waterDepth(map: MapLike, vx: number, vy: number): number { return waterCornerDepth(map, vx, vy); }

/** 0..255 colour -> linear-light (per channel, un-cached). */
export function toLin(c: RGB): RGB {
  const f = (v: number): number => { v = Math.max(0, Math.min(255, v)) / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return [f(c[0]), f(c[1]), f(c[2])];
}

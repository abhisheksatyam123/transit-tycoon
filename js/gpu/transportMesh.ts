/**
 * Pure per-tile transport mesh builders (no three.js): road + rail ribbons drawn into the chunk's land mesh.
 * Owned by the transport track of P2 (bridges, tunnels, rail curves, signals, markings live here / next to it).
 */
import { MeshBuilder } from './meshBuilder.js';
import { VSCALE, TOWARD_CAMERA } from './projection.js';
import { toLinear, ROAD_COLORS, BALLAST, RAIL_STEEL } from './colors.js';
import { visualLanes, carriageHalfWidth } from '../config/roadTypes.js';
import type { HeightsLike, TileLike } from './types.js';

const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]; // bit 1,2,4,8 = N,E,S,W (simulation/constants.js DIRS)
// Ribbons are lifted along the VIEW ray (depth-only: no screen shift) so they win the depth test over terrain, also where a ribbon quad crosses
// the N-S triangle split of a sloped tile (non-planar; P2: clip ribbons per triangle).
const ROAD_LIFT = 0.12, RAIL_LIFT = 0.15, STEEL_LIFT = 0.18;
const lifted = (x: number, h: number, y: number, e: number): number[] => [x + TOWARD_CAMERA[0] * e, h * VSCALE + TOWARD_CAMERA[1] * e, y + TOWARD_CAMERA[2] * e];

/** Ribbon from the tile centre toward one edge, `off`-shifted sideways, half width `hw`, at surface + lift. */
function arm(mb: MeshBuilder, hs: HeightsLike, cx: number, cy: number, dir: number, off: number, hw: number, lift: number, rgb: readonly number[], layer: string): void {
  const dx = DX[dir], dy = DY[dir], px = -dy, py = dx;
  const ex = cx + dx * 0.5, ey = cy + dy * 0.5;
  const p = (x: number, y: number): number[] => lifted(x, hs.surfaceH(x, y, layer), y, lift);
  const o0 = off - hw, o1 = off + hw;
  mb.quad(p(cx + px * o0, cy + py * o0), p(cx + px * o1, cy + py * o1), p(ex + px * o1, ey + py * o1), p(ex + px * o0, ey + py * o0), rgb);
}

function centre(mb: MeshBuilder, hs: HeightsLike, cx: number, cy: number, hw: number, lift: number, rgb: readonly number[], layer: string): void {
  const p = (x: number, y: number): number[] => lifted(x, hs.surfaceH(x, y, layer), y, lift);
  mb.quad(p(cx - hw, cy - hw), p(cx + hw, cy - hw), p(cx + hw, cy + hw), p(cx - hw, cy + hw), rgb);
}

export function roadHalfWidth(t: TileLike): number { return carriageHalfWidth(visualLanes(t)); }

export function addRoad(mb: MeshBuilder, hs: HeightsLike, t: TileLike, x: number, y: number): void {
  const hw = roadHalfWidth(t);
  const rgb = toLinear(ROAD_COLORS[t.roadSurface || 'asphalt'] || ROAD_COLORS.asphalt);
  let arms = 0;
  for (let d = 0; d < 4; d++) if (t.road & (1 << d)) { arm(mb, hs, x, y, d, 0, hw, ROAD_LIFT, rgb, 'road'); arms++; }
  if (arms !== 2 || !((t.road & 5) === 5 || (t.road & 10) === 10)) centre(mb, hs, x, y, hw, ROAD_LIFT, rgb, 'road'); // junctions, corners, dead ends
}

export function addRail(mb: MeshBuilder, hs: HeightsLike, t: TileLike, x: number, y: number): void {
  const ballast = toLinear(BALLAST), steel = toLinear(RAIL_STEEL);
  let arms = 0;
  for (let d = 0; d < 4; d++) if (t.rail & (1 << d)) {
    arm(mb, hs, x, y, d, 0, 0.17, RAIL_LIFT, ballast, 'rail');
    arm(mb, hs, x, y, d, -0.075, 0.016, STEEL_LIFT, steel, 'rail');
    arm(mb, hs, x, y, d, 0.075, 0.016, STEEL_LIFT, steel, 'rail');
    arms++;
  }
  if (arms) centre(mb, hs, x, y, 0.17, RAIL_LIFT, ballast, 'rail');
}


/**
 * Pure per-chunk ground mesh builders (no three.js): terrain from corner heights, water, road + rail ribbons.
 * Tile (x,y) is the diamond whose corners [N,E,S,W] are heights.tileCorners(x,y); N=(x-.5,y-.5), E=(x+.5,y-.5),
 * S=(x+.5,y+.5), W=(x-.5,y+.5) in tile space. Classic ground split: triangles N-E-S and N-S-W (heights.js surfaceH).
 */
import { MeshBuilder } from './meshBuilder.js';
import { VSCALE, TOWARD_CAMERA } from './projection.js';
import { terrainColor, toLinear, ROAD_COLORS, BALLAST, RAIL_STEEL } from './colors.js';
import { visualLanes, carriageHalfWidth } from '../config/roadTypes.js';
import { CHUNK, type HeightsLike, type MapLike, type MeshData, type TileLike } from './types.js';

const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]; // bit 1,2,4,8 = N,E,S,W (simulation/constants.js DIRS)
// Ribbons are lifted along the VIEW ray (depth-only: no screen shift) so they win the depth test over terrain, also where a ribbon quad crosses
// the N-S triangle split of a sloped tile (non-planar; P2: clip ribbons per triangle).
const ROAD_LIFT = 0.12, RAIL_LIFT = 0.15, STEEL_LIFT = 0.18;
const lifted = (x: number, h: number, y: number, e: number): number[] => [x + TOWARD_CAMERA[0] * e, h * VSCALE + TOWARD_CAMERA[1] * e, y + TOWARD_CAMERA[2] * e];

export interface GroundChunk { ground: MeshData; water: MeshData }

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

function addRoad(mb: MeshBuilder, hs: HeightsLike, t: TileLike, x: number, y: number): void {
  const hw = roadHalfWidth(t);
  const rgb = toLinear(ROAD_COLORS[t.roadSurface || 'asphalt'] || ROAD_COLORS.asphalt);
  let arms = 0;
  for (let d = 0; d < 4; d++) if (t.road & (1 << d)) { arm(mb, hs, x, y, d, 0, hw, ROAD_LIFT, rgb, 'road'); arms++; }
  if (arms !== 2 || !((t.road & 5) === 5 || (t.road & 10) === 10)) centre(mb, hs, x, y, hw, ROAD_LIFT, rgb, 'road'); // junctions, corners, dead ends
}

function addRail(mb: MeshBuilder, hs: HeightsLike, t: TileLike, x: number, y: number): void {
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

/** Terrain + transport (one mesh, vertex colours) and water (separate mesh) of chunk (cx,cy). */
export function buildGroundChunk(map: MapLike, hs: HeightsLike, cx: number, cy: number): GroundChunk {
  const W = map.width, H = map.height;
  const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(W, x0 + CHUNK), y1 = Math.min(H, y0 + CHUNK);
  const land = new MeshBuilder(CHUNK * CHUNK * 6 * 2), water = new MeshBuilder(256);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const t = map.tiles[y * W + x];
      const [hN, hE, hS, hW] = hs.tileCorners(x, y);
      const isWater = t.terrain === 'water';
      const mb = isWater ? water : land;
      const c = isWater ? toLinear('#2e6f9e') : terrainColor(t.terrain, x, y);
      const N = [x - 0.5, hN * VSCALE, y - 0.5], E = [x + 0.5, hE * VSCALE, y - 0.5], S = [x + 0.5, hS * VSCALE, y + 0.5], Wv = [x - 0.5, hW * VSCALE, y + 0.5];
      mb.tri(N[0], N[1], N[2], E[0], E[1], E[2], S[0], S[1], S[2], c[0], c[1], c[2]);
      mb.tri(N[0], N[1], N[2], S[0], S[1], S[2], Wv[0], Wv[1], Wv[2], c[0], c[1], c[2]);
      if (t.road) addRoad(land, hs, t, x, y);
      if (t.rail) addRail(land, hs, t, x, y);
    }
  }
  return { ground: land.finish(), water: water.finish() };
}

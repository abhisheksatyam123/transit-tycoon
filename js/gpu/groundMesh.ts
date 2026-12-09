/**
 * Pure per-chunk ground mesh builders (no three.js): terrain from corner heights and water; transport ribbons
 * come from transportMesh.ts.
 * Tile (x,y) is the diamond whose corners [N,E,S,W] are heights.tileCorners(x,y); N=(x-.5,y-.5), E=(x+.5,y-.5),
 * S=(x+.5,y+.5), W=(x-.5,y+.5) in tile space. Classic ground split: triangles N-E-S and N-S-W (heights.js surfaceH).
 */
import { MeshBuilder } from './meshBuilder.js';
import { VSCALE } from './projection.js';
import { addRoad, addRail } from './transportMesh.js';
export { roadHalfWidth } from './transportMesh.js';
import { terrainColor, toLinear } from './colors.js';
import { CHUNK, type HeightsLike, type MapLike, type MeshData } from './types.js';

export interface GroundChunk { ground: MeshData; water: MeshData }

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

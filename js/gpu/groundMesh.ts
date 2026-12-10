/**
 * Pure per-chunk ground mesh builders (no three.js): terrain from corner heights and water; transport ribbons
 * come from transportMesh.ts.
 * Tile (x,y) is the diamond whose corners [N,E,S,W] are heights.tileCorners(x,y); N=(x-.5,y-.5), E=(x+.5,y-.5),
 * S=(x+.5,y+.5), W=(x-.5,y+.5) in tile space. Classic ground split: triangles N-E-S and N-S-W (heights.js surfaceH).
 * Terrain vertex colours come from world/terrainRules.ts (per-corner, so neighbouring tiles blend smoothly; slopes are
 * lit by the real triangle normals; steep triangles turn to cliff rock). Water vertices carry depth in colour.r
 * (0 shore .. 1 open) for the water node material.
 */
import { MeshBuilder } from './meshBuilder.js';
import { VSCALE } from './projection.js';
import { addTransport } from './transportMesh.js';
import type { ChunkNet } from './transport/netData.js';
export { roadHalfWidth } from './transportMesh.js';
import { CHUNK, type HeightsLike, type MapLike, type MeshData } from './types.js';
import { cornerRgb, getWorldStyle, isWaterTile, tileKind, toLin, waterDepth, withCliff } from './world/terrainRules.js';

/** ACES tone mapping desaturates; pre-boost terrain saturation so the final colours land near the canvas palette. */
const SAT = 1.3;
function satBoost(c: [number, number, number]): [number, number, number] {
  const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  return [l + (c[0] - l) * SAT, l + (c[1] - l) * SAT, l + (c[2] - l) * SAT];
}

export interface GroundChunk { ground: MeshData; water: MeshData }

/** Terrain + transport (one mesh, vertex colours) and water (separate mesh) of chunk (cx,cy). */
export function buildGroundChunk(map: MapLike, hs: HeightsLike, cx: number, cy: number, net: ChunkNet | null = null): GroundChunk {
  const W = map.width, H = map.height, st = getWorldStyle();
  const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(W, x0 + CHUNK), y1 = Math.min(H, y0 + CHUNK);
  const land = new MeshBuilder(CHUNK * CHUNK * 6 * 2), water = new MeshBuilder(256);
  const cc = new Map<number, number[]>(), dc = new Map<number, number>();
  const corner = (vx: number, vy: number, h: number): number[] => {
    const k = vy * (W + 2) + vx;
    let c = cc.get(k);
    if (!c) { const r = cornerRgb(map, vx, vy, h, st); c = [r[0], r[1], r[2]]; cc.set(k, c); }
    return c;
  };
  const depth = (vx: number, vy: number): number => {
    const k = vy * (W + 2) + vx;
    let d = dc.get(k);
    if (d === undefined) { d = waterDepth(map, vx, vy); dc.set(k, d); }
    return d;
  };
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const t = map.tiles[y * W + x];
      const [hN, hE, hS, hW] = hs.tileCorners(x, y);
      const N = [x - 0.5, hN * VSCALE, y - 0.5], E = [x + 0.5, hE * VSCALE, y - 0.5], S = [x + 0.5, hS * VSCALE, y + 0.5], Wv = [x - 0.5, hW * VSCALE, y + 0.5];
      if (isWaterTile(t)) {
        const dN = depth(x, y), dE = depth(x + 1, y), dS = depth(x + 1, y + 1), dW = depth(x, y + 1);
        water.triC(N, E, S, [dN, 0, 0], [dE, 0, 0], [dS, 0, 0]);
        water.triC(N, S, Wv, [dN, 0, 0], [dS, 0, 0], [dW, 0, 0]);
      } else {
        const kind = tileKind(t, st);
        const cN = corner(x, y, hN), cE = corner(x + 1, y, hE), cS = corner(x + 1, y + 1, hS), cW = corner(x, y + 1, hW);
        const tri = (a: number[], b: number[], c: number[], ca: number[], cb: number[], cd: number[]): void => {
          const ny = Math.abs((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]));
          const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
          const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
          const up = ny / (Math.hypot(nx, ny, nz) || 1);
          const f = (v: number[]): number[] => toLin(satBoost(withCliff([v[0], v[1], v[2]], up, kind)));
          land.triC(a, b, c, f(ca), f(cb), f(cd));
        };
        tri(N, E, S, cN, cE, cS);
        tri(N, S, Wv, cN, cS, cW);
      }
      if (t.road || t.rail || t.bridgeDeck !== undefined || t.tunnelPortal || t.aqueduct || (net && (net.road.spans.has(y * W + x) || net.rail.spans.has(y * W + x)))) addTransport(land, hs, t, x, y, net, W);
    }
  }
  return { ground: land.finish(), water: water.finish() };
}

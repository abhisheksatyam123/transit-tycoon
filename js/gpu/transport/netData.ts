/**
 * Plain-data view of the canvas renderer's smooth road/rail network (js/renderer/net/index.js getNet) for one chunk. The net
 * graph is global and built on the main thread; every chunk build (worker or sync) receives only the edges that touch the
 * chunk, so the GPU ribbons follow exactly the centrelines the canvas draws (smoothPath fits, stored Circle/Curve ellipses).
 */
import { getNet } from '../../renderer/net/index.js';
import { CHUNK, type MapLike } from '../types.js';

export interface NetEdgeData {
  /** smoothed centreline, tile units [x0,y0,x1,y1,...] (tile centre = integer coords) */
  pts: Float32Array;
  /** cumulative arc length per point */
  len: Float32Array;
  trk: number;
  /** style fields of the edge's first tile (road style of spill-over tiles) */
  style: Record<string, any>;
  /** lazily computed per-point miter normals (left of travel) */
  nx?: Float32Array; ny?: Float32Array;
}
export interface NetKindData {
  edges: NetEdgeData[];
  /** tile index (y*W+x) -> flat [edge, i0, i1, ...] spans whose ribbon may touch the tile */
  spans: Map<number, number[]>;
  /** tile indices drawn by the net (edge interior tiles) */
  cov: Set<number>;
}
export interface ChunkNet { road: NetKindData; rail: NetKindData }

const STYLE_KEYS = ['road', 'roadSurface', 'roadLanes', 'roadHighway', 'highway', 'avenue', 'owner', 'roadType', 'terrain'];

function kindData(map: MapLike, kind: 'road' | 'rail', cx: number, cy: number): NetKindData {
  const net: any = getNet(map as any, kind);
  const W = map.width, x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(W, x0 + CHUNK), y1 = Math.min(map.height, y0 + CHUNK);
  const local = new Map<number, number>(), edges: NetEdgeData[] = [], spans = new Map<number, number[]>(), cov = new Set<number>();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * W + x;
    if (net.covered[i] === 1) cov.add(i);
    const list = net.byTile[i];
    if (!list) continue;
    const out: number[] = [];
    for (const sp of list) {
      let le = local.get(sp.e);
      if (le === undefined) {
        const e = net.edges[sp.e], ft: any = map.tiles[(e.tiles.length ? e.tiles[0] : e.a >= 0 ? e.a : i)] || {}, style: Record<string, any> = {};
        for (const k of STYLE_KEYS) if (ft[k] !== undefined) style[k] = ft[k];
        le = edges.length; local.set(sp.e, le);
        edges.push({ pts: e.pts, len: e.len, trk: e.trk | 0, style });
      }
      out.push(le, sp.i0, sp.i1);
    }
    spans.set(i, out);
  }
  return { edges, spans, cov };
}

/** Net data of chunk (cx,cy); needs the full map (main thread). */
export function extractChunkNet(map: MapLike, cx: number, cy: number): ChunkNet {
  return { road: kindData(map, 'road', cx, cy), rail: kindData(map, 'rail', cx, cy) };
}

/** Cheap hash of the net geometry touching a chunk (changes when an edge is re-fitted); folded into the object signature. */
export function netSignature(map: MapLike, cx: number, cy: number): number {
  const W = map.width, x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(W, x0 + CHUNK), y1 = Math.min(map.height, y0 + CHUNK);
  let h = 17;
  // static signal posts / catenary baked in the chunk mesh (the canvas ground signature does not cover them)
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const t: any = map.tiles[y * W + x]; if (t && (t.signal || t.elec)) h = (Math.imul(h, 31) + (t.signal ? 3 : 0) + (t.elec ? 5 : 0) + x * 7 + y) | 0; }
  for (const kind of ['road', 'rail'] as const) {
    const net: any = getNet(map as any, kind);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * W + x, list = net.byTile[i];
      h = (Math.imul(h, 31) + net.covered[i]) | 0;
      if (!list) continue;
      for (const sp of list) {
        const P = net.edges[sp.e].pts;
        for (let k = sp.i0; k <= sp.i1; k++) h = (Math.imul(h, 31) + Math.round(P[2 * k] * 32) * 7 + Math.round(P[2 * k + 1] * 32)) | 0;
      }
    }
  }
  return h;
}

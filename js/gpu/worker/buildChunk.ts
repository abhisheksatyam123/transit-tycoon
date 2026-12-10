/**
 * Pure chunk build shared by the worker and the synchronous fallback: ground+water+transport mesh data and object instances of
 * one chunk. The worker receives only the chunk's tile window (+BORDER tiles) and the vertex-height window, and rebuilds a sparse
 * map / Heights stand-in from them (the builders only read tiles/heights around the chunk).
 */
import { buildGroundChunk } from '../groundMesh.js';
import { buildObjectChunk, type ChunkObjects } from '../objectMesh.js';
import { setWorldStyle, type WorldStyle } from '../world/terrainRules.js';
import { Heights } from '../../renderer/heights.js';
import { extractChunkNet, type ChunkNet } from '../transport/netData.js';
import type { ObjCtx } from '../models/context.js';
import { CHUNK, type HeightsLike, type MapLike, type MeshData } from '../types.js';

/** tiles of margin around the chunk sent to the worker (waterCornerDepth reads vertex-3..+2 tiles around corners up to 16 tiles out: needs >=3) */
export const BORDER = 4;

export interface BuildResult { ground: MeshData; water: MeshData | null; objs: ChunkObjects }
/** ObjCtx reduced to plain data: only the industries referenced in the window and the nation entries anchored in the chunk */
export interface WireCtx { industries: Record<number, any>; nation: any[]; season: string; climate: string; eraIndex: number | null; key: number }
export interface BuildRequest {
  id: number; cx: number; cy: number; W: number; H: number;
  /** tile window, inclusive: x in [x0,x1], y in [y0,y1], row-major */
  x0: number; y0: number; x1: number; y1: number;
  tiles: any[];
  /** vertex heights for vertices x0..x1+1, y0..y1+1, row-major */
  hdata: Float32Array;
  style: WorldStyle;
  ctx: WireCtx | null;
  /** smooth road/rail net of the chunk (main-thread getNet) */
  net: ChunkNet | null;
}

export function buildChunkData(map: MapLike, hs: HeightsLike, cx: number, cy: number, ctx: ObjCtx | null, net?: ChunkNet | null): BuildResult {
  const g = buildGroundChunk(map, hs, cx, cy, net === undefined ? safeNet(map, cx, cy) : net);
  return { ground: g.ground, water: g.water, objs: buildObjectChunk(map, hs, cx, cy, ctx) };
}

function safeNet(map: MapLike, cx: number, cy: number): ChunkNet | null {
  try { return extractChunkNet(map, cx, cy); } catch (e) { return null; }
}

/** Main thread: snapshot everything a worker needs for chunk (cx,cy). */
export function makeRequest(id: number, map: MapLike, hs: any, cx: number, cy: number, style: WorldStyle, ctx: ObjCtx | null): BuildRequest {
  const W = map.width, H = map.height;
  const x0 = Math.max(0, cx * CHUNK - BORDER), y0 = Math.max(0, cy * CHUNK - BORDER);
  const x1 = Math.min(W - 1, cx * CHUNK + CHUNK - 1 + BORDER), y1 = Math.min(H - 1, cy * CHUNK + CHUNK - 1 + BORDER);
  const tw = x1 - x0 + 1, th = y1 - y0 + 1, tiles = new Array(tw * th);
  const inds: Record<number, any> = {};
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const t = map.tiles[y * W + x]; tiles[(y - y0) * tw + (x - x0)] = t;
    const iid = t && t.building && t.building.industryId;
    if (ctx && iid != null && !(iid in inds)) { const ind = ctx.industry(iid | 0); if (ind) inds[iid | 0] = ind; }
  }
  const vw = tw + 1, vh = th + 1, hdata = new Float32Array(vw * vh);
  for (let y = 0; y < vh; y++) for (let x = 0; x < vw; x++) hdata[y * vw + x] = hs.cornerH(x0 + x, y0 + y);
  const wire: WireCtx | null = ctx ? { industries: inds, nation: ctx.nationIn(cx, cy), season: ctx.season, climate: ctx.climate, eraIndex: ctx.eraIndex, key: ctx.key } : null;
  return { id, cx, cy, W, H, x0, y0, x1, y1, tiles, hdata, style, ctx: wire, net: safeNet(map, cx, cy) };
}

let heightsData: Float32Array | null = null;
/** Worker side: rebuild the sparse map/Heights stand-ins and run the builders. */
export function runRequest(q: BuildRequest): BuildResult {
  const tw = q.x1 - q.x0 + 1;
  const tiles: any[] = new Array(q.W * q.H);
  for (let y = q.y0; y <= q.y1; y++) for (let x = q.x0; x <= q.x1; x++) tiles[y * q.W + x] = q.tiles[(y - q.y0) * tw + (x - q.x0)];
  const map: MapLike = { width: q.W, height: q.H, tiles };
  const cw = q.W + 1, n = cw * (q.H + 1);
  if (!heightsData || heightsData.length !== n) heightsData = new Float32Array(n);
  const vw = tw + 1, vh = q.y1 - q.y0 + 2;
  for (let y = 0; y < vh; y++) for (let x = 0; x < vw; x++) heightsData[(q.y0 + y) * cw + q.x0 + x] = q.hdata[y * vw + x];
  const hs: any = Object.create((Heights as any).prototype);
  hs.map = map; hs.W = q.W; hs.H = q.H; hs.cw = cw; hs.data = heightsData;
  setWorldStyle(q.style);
  const c = q.ctx;
  const ctx: ObjCtx | null = c ? { industry: (id) => c.industries[id], nationIn: () => c.nation, season: c.season, climate: c.climate, eraIndex: c.eraIndex, key: c.key } : null;
  return buildChunkData(map, hs, q.cx, q.cy, ctx, q.net);
}

export function transferList(r: BuildResult): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  const md = (d: MeshData | null): void => { if (d) out.push(d.position.buffer as ArrayBuffer, d.normal.buffer as ArrayBuffer, d.color.buffer as ArrayBuffer); };
  md(r.ground); md(r.water);
  for (const k in r.objs) out.push(r.objs[k].matrices.buffer as ArrayBuffer, r.objs[k].colors.buffer as ArrayBuffer);
  return out;
}

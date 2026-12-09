/**
 * Pure per-chunk static object instances (trees, houses, industries, stations, depots) as TRS matrices + colours.
 * One InstancedMesh per kind consumes these (see ChunkManager).
 */
import { composeTRS } from './shapes.js';
import { VSCALE } from './projection.js';
import { toLinear } from './colors.js';
import { CHUNK, type HeightsLike, type InstanceData, type MapLike, type TileLike } from './types.js';

export const OBJECT_KINDS = ['tree', 'house', 'industry', 'station', 'depot'] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];
export type ChunkObjects = Record<ObjectKind, InstanceData>;

const HOUSE_COLORS = ['#e8d3b0', '#d9a679', '#c9b8a0', '#e3c48e', '#b9805e', '#dcdcd2'].map(toLinear);
const IND_COLORS = ['#8f98a3', '#b09a7a', '#7f8d9c', '#a86b5a', '#9aa08a', '#6f7f95'].map(toLinear);
const STATION = toLinear('#d8dde4'), DEPOT = toLinear('#9a6b3d');

class Acc {
  m = new Float32Array(16 * 64); c = new Float32Array(3 * 64); n = 0;
  add(px: number, py: number, pz: number, yaw: number, sx: number, sy: number, sz: number, rgb: readonly number[], tint = 1): void {
    if ((this.n + 1) * 16 > this.m.length) {
      const m = new Float32Array(this.m.length * 2); m.set(this.m); this.m = m;
      const c = new Float32Array(this.c.length * 2); c.set(this.c); this.c = c;
    }
    composeTRS(this.m, this.n * 16, px, py, pz, yaw, sx, sy, sz);
    const o = this.n * 3; this.c[o] = rgb[0] * tint; this.c[o + 1] = rgb[1] * tint; this.c[o + 2] = rgb[2] * tint;
    this.n++;
  }
  done(): InstanceData { return { matrices: this.m.slice(0, this.n * 16), colors: this.c.slice(0, this.n * 3), count: this.n }; }
}

export const tileHash = (x: number, y: number): number => { let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663); h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); return (h ^ (h >>> 15)) >>> 0; };

/** Instances of one chunk. `industryTall` optionally gives a per-industry height (tiles). */
export function buildObjectChunk(map: MapLike, hs: HeightsLike, cx: number, cy: number): ChunkObjects {
  const W = map.width, H = map.height;
  const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(W, x0 + CHUNK), y1 = Math.min(H, y0 + CHUNK);
  const acc: Record<ObjectKind, Acc> = { tree: new Acc(), house: new Acc(), industry: new Acc(), station: new Acc(), depot: new Acc() };
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const t: TileLike = map.tiles[y * W + x];
      const b = t.building;
      if (b) {
        const [hN, hE, hS, hW] = hs.tileCorners(x, y);
        const lo = Math.min(hN, hE, hS, hW), hi = Math.max(hN, hE, hS, hW);
        const base = lo * VSCALE, slope = (hi - lo) * VSCALE, hh = tileHash(x, y);
        if (b.type === 'house') {
          const lv = Math.max(1, (b.level ?? 0) || 1);
          acc.house.add(x, base, y, 0, 0.74, slope + 0.35 + lv * 0.22 + (hh & 3) * 0.04, 0.74, HOUSE_COLORS[((b.variant ?? 0) + (hh >>> 4)) % HOUSE_COLORS.length]);
        } else if (b.type === 'industry') {
          acc.industry.add(x, base, y, 0, 0.98, slope + 0.9 + ((b.industryId ?? 0) % 3) * 0.25, 0.98, IND_COLORS[(b.industryId ?? 0) % IND_COLORS.length]);
        } else if (b.type === 'station') {
          acc.station.add(x, base, y, 0, 0.86, slope + 0.22, 0.86, STATION);
        } else if (b.type === 'depot') {
          acc.depot.add(x, base, y, 0, 0.8, slope + 0.34, 0.8, DEPOT);
        }
        continue;
      }
      if (t.road || t.rail || t.terrain === 'water') continue;
      if (t.terrain === 'forest' || (t.trees ?? 0) > 0) {
        const h = tileHash(x, y), n = 2 + (h & 1);
        for (let i = 0; i < n; i++) {
          const r = tileHash(x * 5 + i, y * 3 + i * 7);
          const fx = x + ((r & 255) / 255 - 0.5) * 0.7, fy = y + (((r >> 8) & 255) / 255 - 0.5) * 0.7;
          const s = 0.75 + ((r >> 16) & 63) / 63 * 0.6;
          acc.tree.add(fx, hs.surfaceH(fx, fy) * VSCALE, fy, 0, s * 0.8, s * 1.1, s * 0.8, [1, 1, 1], 0.8 + ((r >> 22) & 31) / 31 * 0.4);
        }
      }
    }
  }
  const out = {} as ChunkObjects;
  for (const k of OBJECT_KINDS) out[k] = acc[k].done();
  return out;
}

/** Hash of the object-relevant fields of a chunk (the ground signature does not see house level / variant / industry id). */
export function objectSignature(map: MapLike, cx: number, cy: number): number {
  const W = map.width, H = map.height;
  const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(W, x0 + CHUNK), y1 = Math.min(H, y0 + CHUNK);
  let h = 7;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const t = map.tiles[y * W + x], b = t.building;
      h = (Math.imul(h, 31) + (b ? (b.type.charCodeAt(0) * 17 + (b.level ?? 0) * 5 + (b.variant ?? 0) * 3 + ((b.industryId ?? 0) | 0)) : 0) + ((t.trees ?? 0) * 131)) | 0;
    }
  }
  return h;
}

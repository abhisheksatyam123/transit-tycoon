/**
 * Pure per-chunk static object instances as TRS matrices + colours, grouped by MODEL id (models/library.ts): one InstancedMesh per
 * model variant consumes them (see ChunkManager). Multi-tile footprints are ONE instance at the footprint centre scaled to w x h.
 */
import { netSignature } from './transport/netData.js';
import { composeTRS } from './shapes.js';
import { VSCALE } from './projection.js';
import { toLinear } from './colors.js';
import { CHUNK, type HeightsLike, type InstanceData, type MapLike, type TileLike } from './types.js';
import type { ObjCtx } from './models/context.js';
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { DEPOSIT_BY_ID } from '../simulation/deposits.js';
import { cityModelId, depositModel, depotModelId, industryModel, isTallModel, nationModel, NATION_TALL, stationModelId, treeKind, treeModelId } from './models/mapping.js';

/** model id -> instances */
export type ChunkObjects = Record<string, InstanceData>;

const HOUSE_COLORS = ['#e8d3b0', '#d9a679', '#c9b8a0', '#e3c48e', '#b9805e', '#dcdcd2'].map(toLinear);
const IND_COLORS = ['#8f98a3', '#b09a7a', '#7f8d9c', '#a86b5a', '#9aa08a', '#6f7f95'].map(toLinear);
const WHITE = [1, 1, 1] as const;
const HOUSE_BY_LEVEL = ['house_cottage', 'house_cottage', 'house_pitched', 'house_flat', 'house_block', 'house_tower'];
const HOUSE_Y = [0.6, 0.6, 0.85, 0.95, 1.2, 2.0];

class Acc {
  m = new Float32Array(16 * 16); c = new Float32Array(3 * 16); n = 0;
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
const YAW_DIR: Record<number, number> = { 1: 0, 2: Math.PI / 2, 4: Math.PI, 8: -Math.PI / 2 };
const hexLin = (h: string | undefined, fb: readonly number[]): readonly number[] => (h ? toLinear(h) : fb);

/** Instances of one chunk. `ctx` (industries, nation, season, climate) is optional: without it industries are drawn per tile as sheds. */
export function buildObjectChunk(map: MapLike, hs: HeightsLike, cx: number, cy: number, ctx: ObjCtx | null = null): ChunkObjects {
  const W = map.width, H = map.height;
  const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(W, x0 + CHUNK), y1 = Math.min(H, y0 + CHUNK);
  const acc = new Map<string, Acc>();
  const put = (id: string): Acc => { let a = acc.get(id); if (!a) acc.set(id, a = new Acc()); return a; };
  const season = ctx ? ctx.season : 'summer', climate = ctx ? ctx.climate : 'temperate';
  const lowOf = (x: number, y: number): number => { const c = hs.tileCorners(x, y); return Math.min(c[0], c[1], c[2], c[3]); };
  /** lowest corner over a footprint (VSCALE applied) */
  const footBase = (ox: number, oy: number, w: number, h: number): number => { let lo = 1e9; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const tx = ox + i, ty = oy + j; if (tx >= 0 && ty >= 0 && tx < W && ty < H) lo = Math.min(lo, lowOf(tx, ty)); } return (lo === 1e9 ? 0 : lo) * VSCALE; };
  const wallTint = (c: { wall?: string } | undefined, k: number): readonly number[] => { const t = c && c.wall ? toLinear(c.wall) : WHITE; return [Math.min(1, t[0] * k), Math.min(1, t[1] * k), Math.min(1, t[2] * k)]; };

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const t: TileLike = map.tiles[y * W + x];
      const b = t.building;
      if (b) {
        const hh = tileHash(x, y);
        const base = lowOf(x, y) * VSCALE;
        switch (b.type) {
          case 'house': {
            const lv = Math.max(1, Math.min(5, (b.level ?? 0) | 0 || 1)), v = Math.abs(((b as any).variant ?? hh) | 0);
            const col = HOUSE_COLORS[(v + (hh >>> 4)) % HOUSE_COLORS.length], bb: any = b;
            if (bb.size) {
              if (x !== bb.ax || y !== bb.ay) break;
              const [w, h] = bb.size === '2x2' ? [2, 2] : [2, 1];
              put(lv >= 4 ? 'house_block' : 'house_pitched').add(x + (w - 1) / 2, footBase(x, y, w, h), y + (h - 1) / 2, 0, w * 0.9, 0.9 + lv * 0.2, h * 0.9, col);
            } else put(HOUSE_BY_LEVEL[lv]).add(x, base, y, ((hh >>> 8) & 1) * Math.PI / 2, 0.82, HOUSE_Y[lv] * (0.92 + (hh & 7) * 0.02), 0.82, col);
            break;
          }
          case 'city': {
            const bb: any = b;
            if (bb.anchor !== true) break;
            const spec: any = CITY_BUILDING_BY_ID[bb.buildingId || bb.specId || bb.id] || bb.spec || {};
            const w = Math.max(1, Math.round(Number(bb.w ?? spec.w ?? 1)) || 1), h = Math.max(1, Math.round(Number(bb.h ?? spec.h ?? 1)) || 1);
            const floors = Math.max(0, Number(bb.floors ?? spec.floors ?? 2) || 0), vs = Number(bb.visualScale ?? spec.visualScale ?? 1) || 1;
            const ox = bb.originX ?? x, oy = bb.originY ?? y;
            let stage = 3; if (typeof bb.stage === 'number') stage = Math.max(0, Math.min(3, bb.stage | 0)); else if (typeof bb.stage === 'string') stage = ({ excavation: 0, foundation: 1, frame: 2, complete: 3 } as any)[bb.stage] ?? 3;
            const px = ox + (w - 1) / 2, pz = oy + (h - 1) / 2, by = footBase(ox, oy, w, h), tallH = Math.min(4.5, 0.3 + floors * 0.17 * vs);
            if (stage < 3) { put('scaf' + stage).add(px, by, pz, 0, w * 0.95, Math.max(0.5, tallH * 0.8), h * 0.95, WHITE); break; }
            const id = cityModelId(bb.style ?? spec.style, bb.category ?? spec.category, floors), s = (w + h) / 2;
            const tint = wallTint(bb.colors || spec.colors, 1.12);
            if (isTallModel(id)) put(id).add(px, by, pz, 0, w * 0.92, id === 'cb_spire' || id === 'cb_tower' ? Math.max(tallH, 0.8) : Math.max(0.35, tallH * 0.7), h * 0.92, tint);
            else put(id).add(px, by, pz, 0, w * 0.95, s * (id === 'cb_wind' ? 1.6 : 1), h * 0.95, tint);
            break;
          }
          case 'industry': {
            const ind = ctx ? ctx.industry((b.industryId ?? -1) | 0) : undefined;
            if (!ind) { put('cb_shed').add(x, base, y, 0, 0.98, 1.2 + ((b.industryId ?? 0) % 3) * 0.3, 0.98, IND_COLORS[(b.industryId ?? 0) % IND_COLORS.length]); break; }
            if (x !== ind.x || y !== ind.y) break;
            const w = ind.w || 1, h = ind.h || 1, [id, tint] = industryModel(ind.typeId), s = (w + h) / 2;
            put(id).add(ind.x + (w - 1) / 2, footBase(ind.x, ind.y, w, h), ind.y + (h - 1) / 2, 0, w * 0.97, Math.max(1, s * 0.9), h * 0.97, hexLin(tint ?? undefined, WHITE), 0.9 + ((b.industryId ?? 0) % 4) * 0.04);
            break;
          }
          case 'station': {
            const bb: any = b, id = stationModelId(bb);
            if (!id) break;
            let yaw = bb.axis === 'y' ? Math.PI / 2 : 0;
            if (bb.kind === 'dock') { const wt = (dx: number, dy: number): boolean => { const q = map.tiles[(y + dy) * W + x + dx]; return !!q && q.terrain === 'water'; }; yaw = wt(1, 0) ? 0 : wt(-1, 0) ? Math.PI : wt(0, 1) ? -Math.PI / 2 : wt(0, -1) ? Math.PI / 2 : 0; }
            const tint = bb.kind === 'airport' || bb.kind === 'buoy' || bb.kind === 'dock' ? WHITE : stationTint(bb);
            put(id).add(x, base, y, yaw, 0.98, 1, 0.98, tint);
            break;
          }
          case 'depot': {
            const bb: any = b;
            const yaw = bb.kind === 'air' ? 0 : YAW_DIR[bb.dir | 0] ?? Math.PI;
            if (bb.kind === 'air' && bb.airportType === 'heliport') break;
            put(depotModelId(bb.kind)).add(x, base, y, yaw, 0.98, 1, 0.98, WHITE);
            break;
          }
          case 'hq': {
            const bb: any = b;
            if ((bb.dx | 0) !== 0 || (bb.dy | 0) !== 0) break;
            put('hq').add(x + 0.5, footBase(x, y, 2, 2), y + 0.5, 0, 1.9, 1.3 + ((bb.level | 0) * 0.12), 1.9, WHITE);
            break;
          }
          default: break; // nation / nation_site footprints are drawn from the entity lists below
        }
        continue;
      }
      if (t.road || t.rail || t.terrain === 'water') continue;
      if (t.object) { const ty = (t.object as any).type; put(ty === 'lighthouse' ? 'ob_lighthouse' : ty === 'transmitter' ? 'ob_transmitter' : 'ob_owned').add(x, lowOf(x, y) * VSCALE, y, 0, 0.98, 1.4, 0.98, WHITE); continue; }
      if (t.field !== undefined) { const f = (tileHash(x >> 1, y >> 1) % 3); put('field' + f).add(x, lowOf(x, y) * VSCALE, y, ((x + y) & 1) * Math.PI / 2, 1, 1, 1, WHITE); continue; }
      const dep = t.deposit as any;
      if (dep && dep.type !== 'timber' && (ctx == null || ctx.eraIndex == null || ((DEPOSIT_BY_ID[dep.type]?.eraMin | 0) <= ctx.eraIndex))) {
        const dm = depositModel(dep.type);
        if (dm) put(dm[0]).add(x, lowOf(x, y) * VSCALE, y, (tileHash(x, y) & 3) * 1.57, 0.9, 1, 0.9, toLinear(dm[1]));
      }
      if (t.terrain === 'forest' || (t.trees ?? 0) > 0) {
        const h = tileHash(x, y), n = 2 + (h & 1);
        for (let i = 0; i < n; i++) {
          const r = tileHash(x * 5 + i, y * 3 + i * 7);
          const fx = x + ((r & 255) / 255 - 0.5) * 0.7, fy = y + (((r >> 8) & 255) / 255 - 0.5) * 0.7;
          const s = 0.75 + ((r >> 16) & 63) / 63 * 0.6, kind = treeKind(r >>> 3, t.tree as number | undefined, climate);
          put(treeModelId(kind, season)).add(fx, hs.surfaceH(fx, fy) * VSCALE, fy, ((r >> 4) & 7) * 0.8, s * 0.8, s * 1.1, s * 0.8, WHITE, 0.82 + ((r >> 22) & 31) / 31 * 0.36);
        }
      }
    }
  }
  if (ctx) for (const e of ctx.nationIn(cx, cy)) {
    const bid = e.buildingId || e.id || '', fp = e.footprint && e.footprint.length >= 2 ? e.footprint : null;
    const w = fp && fp[0] > 0 ? fp[0] : 1, h = fp && fp[1] > 0 ? fp[1] : 1, s = (w + h) / 2, px = e.x + (w - 1) / 2, pz = e.y + (h - 1) / 2, by = footBase(e.x | 0, e.y | 0, w, h);
    if (e.isSite) { put((e.progress ?? 0) > 0.5 ? 'scaf2' : (e.progress ?? 0) > 0.1 ? 'scaf1' : 'scaf0').add(px, by, pz, 0, w * 0.95, 0.9, h * 0.95, WHITE); continue; }
    const id = nationModel(bid);
    put(id).add(px, by, pz, 0, w * 0.95, NATION_TALL.has(bid) ? Math.max(1, s * 1.3) : Math.max(0.8, s * 0.9), h * 0.95, WHITE);
  }
  const out: ChunkObjects = {};
  for (const [k, a] of acc) out[k] = a.done();
  return out;
}

function stationTint(b: any): readonly number[] { return b.style === 'wooden' ? [0.8, 0.62, 0.45] : b.style === 'brick' ? [0.85, 0.6, 0.55] : b.style === 'modern' ? [0.7, 0.78, 0.9] : WHITE; }

/** Hash of every tile field the objects read (the ground signature does not see these) + the context key (season, climate, era, nation, industries). */
export function objectSignature(map: MapLike, cx: number, cy: number, ctx: ObjCtx | null = null): number {
  const W = map.width, H = map.height;
  const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(W, x0 + CHUNK), y1 = Math.min(H, y0 + CHUNK);
  let h = 7 + (ctx ? ctx.key : 0);
  const s = (v: unknown): number => (typeof v === 'number' ? v | 0 : typeof v === 'string' ? v.length * 3 + v.charCodeAt(0) : v ? 1 : 0);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const t: any = map.tiles[y * W + x], b = t.building;
      let v = (t.trees ?? 0) * 131 + s(t.tree) * 7 + (t.field !== undefined ? 977 : 0) + (t.object ? 1553 + s(t.object.type) : 0) + (t.deposit ? 2111 + s(t.deposit.type) : 0);
      if (b) v += b.type.charCodeAt(0) * 17 + s(b.level) * 5 + s(b.variant) * 3 + s(b.industryId) + s(b.kind) * 11 + s(b.axis) * 13 + s(b.dir) * 19 + s(b.part) * 23 + s(b.style) * 29 + s(b.stage) * 31 + s(b.buildingId) * 37 + s(b.floors) * 41 + s(b.size) * 43 + s(b.anchor) * 47 + s(b.dx) * 53;
      h = (Math.imul(h, 31) + v) | 0;
    }
  }
  let ns = 0;
  try { ns = netSignature(map, cx, cy); } catch (e) { /* no smooth net for this map */ }
  return (h ^ ns) | 0;
}

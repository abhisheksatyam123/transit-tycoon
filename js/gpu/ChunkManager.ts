/**
 * Owns the per-chunk GPU resources. Visible chunks get a ground mesh (terrain + roads + rail, vertex colours), a water mesh and
 * per-kind object instance lists; the instance lists of all visible chunks are packed into one InstancedMesh per kind.
 * Invalidation: the canvas renderer's GroundCache.signature(cx,cy) (+ objectSignature) is polled on a few visible chunks per frame
 * and renderer.invalidateGround(area) marks chunks dirty immediately. Rebuilds are budgeted per frame.
 */
import { Group, Mesh, type MeshLambertMaterial } from 'three/webgpu';
import { concatMeshData } from './meshBuilder.js';
import { objectSignature, type ChunkObjects } from './objectMesh.js';
import { buildChunkData, makeRequest, type BuildResult } from './worker/buildChunk.js';
import { MeshPool } from './worker/pool.js';
import { getWorldStyle } from './world/terrainRules.js';
import { getModel } from './models/library.js';
import { makeObjCtx } from './models/ctxFromState.js';
import { InstancePool, geometryFrom, lambert, partLambert, treeLambert } from './pools.js';
import { createWaterMaterial } from './world/waterMaterial.js';
import { CHUNK, type HeightsLike, type InstanceData, type MapLike, type MeshData } from './types.js';

/** a chunk's CPU-side mesh data (cached) and instances; GPU meshes are per SUPER x SUPER chunk block (fewer draw calls) */
interface Rec { idx: number; cx: number; cy: number; sig: number; osig: number; gdata: MeshData | null; wdata: MeshData | null; objs: ChunkObjects | null; dirty: boolean; used: number; inflight: boolean }
interface Super { sx: number; sy: number; ground: Mesh | null; water: Mesh | null; stale: boolean; seen: number }
/** chunks per super-chunk edge */
const SUPER = 4;
export interface SigSource { signature(cx: number, cy: number): number }
/** chunk records kept (CPU mesh data); the cap grows with the visible set so a zoomed-out view never thrashes */
const MIN_CHUNKS = 300;
/** frames a super-chunk's GPU meshes stay alive after leaving the view */
const SUPER_KEEP = 90;
const SIG_CHECKS_PER_FRAME = 12;

export class ChunkManager {
  readonly root = new Group();
  private recs = new Map<number, Rec>();
  private map: MapLike | null = null;
  private hs: HeightsLike | null = null;
  private sig: SigSource | null = null;
  private cols = 0;
  private rows = 0;
  private groundMat: MeshLambertMaterial = lambert();
  private waterMat: any = createWaterMaterial();
  /** one InstancePool (= one draw call) per model variant, created on first use */
  private pools = new Map<string, InstancePool>();
  private objMat: MeshLambertMaterial = partLambert();
  private treeMat: MeshLambertMaterial = treeLambert();
  private state: any = null;
  private supers = new Map<number, Super>();
  private scols = 0;
  private visKey = '';
  private visible: Rec[] = [];
  private repack = true;
  private rr = 0;
  private pool: MeshPool | null = null;
  private epoch = 0;
  private tick = 0;
  private nextId = 1;
  private ready: { r: Rec; epoch: number; res: BuildResult; sig: number; osig: number }[] = [];
  private cam = { x: 0, y: 0 };
  /** set false to force synchronous builds on the main thread */
  useWorkers = typeof window !== 'undefined' && typeof Worker !== 'undefined' && !/[?&]workers=0\b/.test(location.search);
  stats = { chunks: 0, visible: 0, built: 0, buildMs: 0, instances: 0, meshes: 0, modelDraws: 0, pending: 0, water: 0 };
  /** bumped whenever anything drawn changed (chunk installed, super-chunk re-assembled, instance buffers repacked, view set changed): render-on-demand dirty flag */
  version = 0;

  constructor() {
  }

  private getPool(): MeshPool | null {
    if (!this.useWorkers) return null;
    if (!this.pool) this.pool = new MeshPool();
    return this.pool.available() ? this.pool : null;
  }

  reset(map: MapLike, hs: HeightsLike, sig: SigSource, state: any = null): void {
    this.disposeAll();
    this.epoch++; this.ready = [];
    this.state = state;
    this.map = map; this.hs = hs; this.sig = sig;
    this.cols = Math.ceil(map.width / CHUNK); this.rows = Math.ceil(map.height / CHUNK); this.scols = Math.ceil(this.cols / SUPER);
    this.visKey = ''; this.repack = true;
  }

  /** Mark chunks intersecting a tile rect (+1 tile margin) dirty (same convention as GroundCache.invalidate). No area = all. */
  invalidate(area?: { x0: number; y0: number; x1: number; y1: number } | null): void {
    if (!area) { for (const r of this.recs.values()) r.dirty = true; return; }
    const cx0 = Math.max(0, Math.floor((Math.min(area.x0, area.x1) - 1) / CHUNK)), cy0 = Math.max(0, Math.floor((Math.min(area.y0, area.y1) - 1) / CHUNK));
    const cx1 = Math.min(this.cols - 1, Math.floor((Math.max(area.x0, area.x1) + 1) / CHUNK)), cy1 = Math.min(this.rows - 1, Math.floor((Math.max(area.y0, area.y1) + 1) / CHUNK));
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) { const r = this.recs.get(cy * this.cols + cx); if (r) r.dirty = true; }
  }

  private superOf(r: Rec): Super {
    const sx = Math.floor(r.cx / SUPER), sy = Math.floor(r.cy / SUPER), k = sy * this.scols + sx;
    let sp = this.supers.get(k);
    if (!sp) { sp = { sx, sy, ground: null, water: null, stale: true, seen: 0 }; this.supers.set(k, sp); }
    return sp;
  }

  /** Install a finished build (from the worker or the synchronous path). */
  private install(r: Rec, res: BuildResult, sig: number, osig: number): void {
    r.gdata = res.ground; r.wdata = res.water; r.objs = res.objs;
    r.sig = sig; r.osig = osig;
    this.superOf(r).stale = true;
    this.repack = true; this.version++;
  }

  /** Synchronous build on the main thread (fallback: no Worker, tests). */
  private buildSync(r: Rec): void {
    const ctx = makeObjCtx(this.state);
    r.dirty = false;
    this.install(r, buildChunkData(this.map!, this.hs!, r.cx, r.cy, ctx), this.sig!.signature(r.cx, r.cy), objectSignature(this.map!, r.cx, r.cy, ctx));
  }

  /** Hand a chunk to the worker pool; the result is applied on a later frame. */
  private buildAsync(r: Rec, pool: MeshPool): void {
    const ctx = makeObjCtx(this.state);
    const sig = this.sig!.signature(r.cx, r.cy), osig = objectSignature(this.map!, r.cx, r.cy, ctx);
    const req = makeRequest(this.nextId++, this.map!, this.hs, r.cx, r.cy, getWorldStyle(), ctx);
    r.dirty = false; r.inflight = true;
    const epoch = this.epoch;
    pool.build(req).then((res) => { this.ready.push({ r, epoch, res, sig, osig }); }, (e) => { console.error('mesh worker build failed', e); r.inflight = false; r.dirty = false; if (!r.objs) this.fallbackSync(r, epoch); });
  }
  private fallbackSync(r: Rec, epoch: number): void { if (epoch === this.epoch && this.recs.get(r.idx) === r) this.buildSync(r); }

  /** Re-assemble a super-chunk's meshes from its chunks' cached data. */
  private assemble(sp: Super): void {
    const gp: MeshData[] = [], wp: MeshData[] = [];
    for (let cy = sp.sy * SUPER; cy < Math.min(this.rows, (sp.sy + 1) * SUPER); cy++) for (let cx = sp.sx * SUPER; cx < Math.min(this.cols, (sp.sx + 1) * SUPER); cx++) {
      const r = this.recs.get(cy * this.cols + cx);
      if (r && r.gdata) { gp.push(r.gdata); if (r.wdata) wp.push(r.wdata); }
    }
    const make = (old: Mesh | null, parts: MeshData[], mat: any): Mesh | null => {
      if (old) { this.root.remove(old); old.geometry.dispose(); }
      const d = concatMeshData(parts);
      if (!d.vertexCount) return null;
      const m = new Mesh(geometryFrom(d), mat);
      m.matrixAutoUpdate = false;
      this.root.add(m);
      return m;
    };
    sp.ground = make(sp.ground, gp, this.groundMat);
    sp.water = make(sp.water, wp, this.waterMat);
    sp.stale = false; this.version++;
  }

  /** Drop the chunk records farthest from the camera beyond the cap; free GPU meshes of super-chunks that left the view. */
  private evict(frame: number, vis: Rec[]): void {
    const cap = Math.max(MIN_CHUNKS, vis.length * 3);
    if (this.recs.size > cap) {
      const cx = this.cam.x, cy = this.cam.y;
      const arr = [...this.recs.values()].filter((r) => r.used < frame && !r.inflight).sort((a, b) => Math.hypot(b.cx - cx, b.cy - cy) - Math.hypot(a.cx - cx, a.cy - cy));
      for (let i = 0; i < arr.length && this.recs.size > cap * 0.8; i++) this.drop(arr[i]);
    }
    for (const [k, sp] of this.supers) {
      if (sp.seen >= frame - SUPER_KEEP) continue;
      for (const m of [sp.ground, sp.water]) if (m) { this.root.remove(m); m.geometry.dispose(); }
      sp.ground = sp.water = null; sp.stale = true; this.version++;
      let any = false;
      for (let cy = sp.sy * SUPER; cy < Math.min(this.rows, (sp.sy + 1) * SUPER) && !any; cy++) for (let cx = sp.sx * SUPER; cx < Math.min(this.cols, (sp.sx + 1) * SUPER); cx++) if (this.recs.has(cy * this.cols + cx)) { any = true; break; }
      if (!any) this.supers.delete(k);
    }
  }
  private drop(r: Rec): void {
    const sp = this.superOf(r);
    sp.stale = true;
    this.recs.delete(r.idx);
  }
  private disposeAll(): void {
    this.recs.clear(); this.visible = [];
    for (const sp of this.supers.values()) for (const m of [sp.ground, sp.water]) if (m) { this.root.remove(m); m.geometry.dispose(); }
    this.supers.clear();
  }

  /** @param range visible tile range (camera.visibleTileRange()) */
  update(range: { x0: number; y0: number; x1: number; y1: number }, _gameFrame: number, budgetMs = 6): void {
    if (!this.map) return;
    const frame = ++this.tick; // own monotonic clock: the renderer's frame counter stops while the game is paused
    const cx0 = Math.max(0, Math.floor(range.x0 / CHUNK) - 1), cy0 = Math.max(0, Math.floor(range.y0 / CHUNK) - 1);
    const cx1 = Math.min(this.cols - 1, Math.floor(range.x1 / CHUNK) + 1), cy1 = Math.min(this.rows - 1, Math.floor(range.y1 / CHUNK) + 1);
    const key = cx0 + ',' + cy0 + ',' + cx1 + ',' + cy1;
    if (key !== this.visKey) {
      this.visKey = key; this.repack = true; this.version++;
      for (const sp of this.supers.values()) { if (sp.ground) sp.ground.visible = false; if (sp.water) sp.water.visible = false; }
      this.visible = [];
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const idx = cy * this.cols + cx;
        let r = this.recs.get(idx);
        if (!r) { r = { idx, cx, cy, sig: 0, osig: 0, gdata: null, wdata: null, objs: null, dirty: true, used: frame, inflight: false }; this.recs.set(idx, r); }
        this.visible.push(r);
      }
      const mx = (cx0 + cx1) / 2, my = (cy0 + cy1) / 2;
      this.visible.sort((a, b) => Math.hypot(a.cx - mx, a.cy - my) - Math.hypot(b.cx - mx, b.cy - my));
    }
    const vis = this.visible;
    this.cam.x = (cx0 + cx1) / 2; this.cam.y = (cy0 + cy1) / 2;
    for (const r of vis) r.used = frame;
    // apply finished worker builds (cheap: data only; GPU upload happens in assemble below)
    for (const q of this.ready) {
      q.r.inflight = false;
      if (q.epoch !== this.epoch || this.recs.get(q.r.idx) !== q.r) continue;
      this.install(q.r, q.res, q.sig, q.osig);
    }
    this.ready.length = 0;
    // poll signatures round-robin on built chunks
    for (let i = 0, n = vis.length; i < SIG_CHECKS_PER_FRAME && n > 0; i++) {
      const r = vis[this.rr++ % n];
      if (!r.dirty && !r.inflight && r.objs && (this.sig!.signature(r.cx, r.cy) !== r.sig || objectSignature(this.map, r.cx, r.cy, makeObjCtx(this.state)) !== r.osig)) r.dirty = true;
    }
    // build within budget (always at least one)
    const t0 = performance.now(); let built = 0;
    const pool = this.getPool();
    for (const r of vis) {
      if (r.inflight || (!r.dirty && r.objs)) continue;
      if (pool) { if (!pool.hasSlot()) break; this.buildAsync(r, pool); built++; if (performance.now() - t0 > budgetMs) break; continue; }
      this.buildSync(r); built++;
      if (performance.now() - t0 > budgetMs) break;
    }
    this.stats.built = built; this.stats.buildMs = performance.now() - t0;
    // super-chunk meshes: re-assemble stale ones that touch the view, show only those
    let meshes = 0, waterMeshes = 0;
    for (let sy = Math.floor(cy0 / SUPER); sy <= Math.floor(cy1 / SUPER); sy++) for (let sx = Math.floor(cx0 / SUPER); sx <= Math.floor(cx1 / SUPER); sx++) {
      const sp = this.supers.get(sy * this.scols + sx);
      if (!sp) continue;
      sp.seen = frame;
      if (sp.stale && performance.now() - t0 < budgetMs * 2) this.assemble(sp);
      if (sp.ground) { sp.ground.visible = true; meshes++; }
      if (sp.water) { sp.water.visible = true; meshes++; waterMeshes++; }
    }
    this.stats.meshes = meshes; this.stats.water = waterMeshes;
    if (this.repack) {
      this.repack = false; this.version++;
      let total = 0;
      const keys = new Set<string>(this.pools.keys());
      for (const r of vis) if (r.objs) for (const k in r.objs) keys.add(k);
      let draws = 0;
      for (const k of keys) {
        const parts: InstanceData[] = [];
        for (const r of vis) { const p = r.objs && r.objs[k]; if (p && p.count) parts.push(p); }
        let pool = this.pools.get(k);
        if (!pool) { if (!parts.length) continue; pool = new InstancePool(geometryFrom(getModel(k)), k.startsWith('tree_') ? this.treeMat : this.objMat, this.root, k.startsWith('tree_') ? 8192 : 1024, false, k.startsWith('tree_')); this.pools.set(k, pool); }
        pool.fill(parts);
        if (parts.length) draws++;
        for (const p of parts) total += p.count;
      }
      this.stats.modelDraws = draws;
      this.stats.instances = total;
    }
    this.evict(frame, vis);
    let pend = 0; for (const r of vis) if (!r.objs || r.inflight) pend++;
    this.stats.pending = pend;
    this.stats.chunks = this.recs.size; this.stats.visible = vis.length;
  }
}

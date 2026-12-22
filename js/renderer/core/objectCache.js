/**
 * Static object chunk cache. drawObject() output (houses, trees, industry, fields, ...) of 8x8 tile
 * blocks is pre-rendered into offscreen canvases, so a frame costs one drawImage per visible chunk
 * instead of one sprite draw per tile. Same idea as renderer/terrain/groundCache.js: zoom-quantised raster scale,
 * signature invalidation, stale chunks drawn scaled until rebuilt, LRU release.
 *
 * Depth order: every visible chunk is drawn from cache before the vehicle loop. Objects that can
 * stand in front of a vehicle (tiles up to FRONT_R tiles south/east of a vehicle segment) are
 * redrawn by the loop after that vehicle, so vehicles stay behind the buildings in front of them.
 * Chunks not built yet are drawn live by the loop, so nothing goes missing from the screen.
 */
import { hasTrackDecor } from '../transport/trackDecor.js';
import { periodThemeActive } from '../effects/periodTheme.js';
import { HALF_W, HALF_H, HEIGHT_STEP } from './iso.js';
import { setSpriteLod } from '../sprites/canvas.js';
import { buildBands, drawChunkBands } from './paintBands.js';
import { getChunkVersion } from '../../simulation/world/map.js';

export const OBJ_CHUNK = 8;
/** Hard cap on cached chunk canvases (sized for wide/zoomed-out 1080p+ viewports without thrashing). */
const MAX_CHUNKS = 192;
/** Soft pixel budget (sum of canvas width*height) bounding memory at high zoom. */
const MAX_PIXELS = 192 * 1500 * 1100;
/** Per-frame build budget (ms). The first build of a frame always runs. */
const BUILD_BUDGET_MS = 10;
/** Padding (world px) around a chunk's tile diamonds for tall sprites and wide art. */
export const PAD_TOP = 340;
const PAD_X = 48, PAD_BOTTOM = 24;
/** Re-hash chunk signatures every N frames (cheap insurance for changes that bypass invalidate()). */
const SIG_EVERY = 32;
/** Tiles south/east of a vehicle whose objects are redrawn over it (tall sprites reach ~4 tiles). */
const FRONT_R = 4;

/** Raster scale for a device pixel scale (zoom * dpr): same bands as groundCache. */
function scaleFor(z) { return z <= 0.55 ? 0.5 : z <= 1.45 ? 1 : 2; }

function mix(h, v) { return (Math.imul(h, 31) + (v | 0)) | 0; }
function strH(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 131) + s.charCodeAt(i)) | 0; return h; }

/**
 * Combined write-side chunk version for all 16x16 map version chunks overlapped by object chunk (cx, cy)
 * plus its 1-tile halo. Returns -1 when `map._chunkVersions` is absent so callers keep periodic polling.
 */
function objectChunkVersion(map, cx, cy) {
  if (!map || !(map._chunkVersions instanceof Uint32Array)) return -1;
  const W = map.width, H = map.height;
  const x0 = cx * OBJ_CHUNK, y0 = cy * OBJ_CHUNK;
  const x1 = Math.min(W, x0 + OBJ_CHUNK), y1 = Math.min(H, y0 + OBJ_CHUNK);
  const hx0 = Math.max(0, x0 - 1), hy0 = Math.max(0, y0 - 1);
  const hx1 = Math.min(W - 1, x1), hy1 = Math.min(H - 1, y1);
  const vcx0 = hx0 >> 4, vcx1 = hx1 >> 4;
  const vcy0 = hy0 >> 4, vcy1 = hy1 >> 4;
  let v = 1;
  for (let vy = vcy0; vy <= vcy1; vy++) {
    for (let vx = vcx0; vx <= vcx1; vx++) {
      v = (Math.imul(v, 31) + getChunkVersion(map, vx, vy)) | 0;
    }
  }
  return v;
}

export class ObjectChunkCache {
  constructor() {
    /** false = every object is drawn live (the previous path). */
    this.enabled = true;
    this.map = null;
    this.cols = 0; this.rows = 0;
    /** @type {Map<number, any>} chunk index -> record */
    this.recs = new Map();
    this.frame = 0;
    this.key = '';
    /** chunk indices drawn from cache in the current frame */
    this.cachedNow = new Set();
    this.liveSet = new Set();
    /** tile indices redrawn live this frame (in front of a vehicle) */
    this.front = new Set();
    /** last frame's counts, for the perf overlay / logs */
    this.stats = { built: 0, drawn: 0, live: 0, stale: 0 };
  }

  bind(map) {
    if (this.map === map) return;
    this.releaseAll();
    this.map = map;
    this.cols = Math.ceil(map.width / OBJ_CHUNK);
    this.rows = Math.ceil(map.height / OBJ_CHUNK);
  }

  releaseAll() {
    for (const r of this.recs.values()) if (r.canvas) r.canvas.width = 0;
    this.recs.clear();
    this.cachedNow.clear();
  }

  /** Mark chunks touching `area` (+1 tile margin) for rebuild; no area = every chunk. */
  invalidate(area) {
    if (!area) { for (const r of this.recs.values()) r.dirty = true; return; }
    if (!this.map) return;
    const W = this.map.width, H = this.map.height;
    const cx0 = Math.floor(Math.max(0, area.x0 - 1) / OBJ_CHUNK), cx1 = Math.floor(Math.min(W - 1, area.x1 + 1) / OBJ_CHUNK);
    const cy0 = Math.floor(Math.max(0, area.y0 - 1) / OBJ_CHUNK), cy1 = Math.floor(Math.min(H - 1, area.y1 + 1) / OBJ_CHUNK);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const r = this.recs.get(cy * this.cols + cx); if (r) r.dirty = true;
    }
  }

  /** Tiles whose objects must be redrawn over a vehicle: up to FRONT_R tiles south/east of each segment. */
  frontFromBuckets(buckets) {
    const front = this.front; front.clear();
    const W = this.map.width, H = this.map.height;
    for (const b of buckets) for (const s of b) {
      const x = Math.round(s.x), y = Math.round(s.y);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      for (let dy = 0; dy <= FRONT_R; dy++) for (let dx = 0; dx <= FRONT_R; dx++) {
        if (dx + dy === 0) continue;
        const tx = x + dx, ty = y + dy;
        if (tx < W && ty < H) front.add(ty * W + tx);
      }
    }
    return front;
  }

  /** True when the loop must skip drawObject for (x,y): its chunk came from cache and no vehicle is behind it. */
  isCached(x, y) {
    if (this.cachedNow.size === 0 || !this.cachedNow.has(((y / OBJ_CHUNK) | 0) * this.cols + ((x / OBJ_CHUNK) | 0))) return false;
    return !this.front.has(y * this.map.width + x);
  }

  /** True when (x,y) was drawn from cache AND is redrawn live (smoke must come from one place only). */
  isRedrawn(x, y) {
    return this.front.has(y * this.map.width + x)
      && this.cachedNow.has(((y / OBJ_CHUNK) | 0) * this.cols + ((x / OBJ_CHUNK) | 0));
  }

  /** Hash of everything a chunk's objects read: its tiles plus a 1-tile halo (water/field edges). */
  signature(cx, cy) {
    const m = this.map, W = m.width, H = m.height;
    const x0 = cx * OBJ_CHUNK, y0 = cy * OBJ_CHUNK;
    const x1 = Math.min(W, x0 + OBJ_CHUNK), y1 = Math.min(H, y0 + OBJ_CHUNK);
    const hx0 = Math.max(0, x0 - 1), hy0 = Math.max(0, y0 - 1), hx1 = Math.min(W - 1, x1), hy1 = Math.min(H - 1, y1);
    let h = periodThemeActive() ? 19 : 17;
    for (let y = hy0; y <= hy1; y++) for (let x = hx0; x <= hx1; x++) {
      const t = m.tiles[y * W + x];
      h = mix(h, t.height);
      h = mix(h, t.field !== undefined ? 3 + (typeof t.field === 'number' ? t.field : 1) : 0);
      if (t.terrain) h = mix(h, strH(String(t.terrain)));
      if (t.bridgeDeck !== undefined) h = mix(h, 977 + (t.bridgeDeck * 8 | 0) * 31 + (t.bridgeRamp ? 7 : 0) + (t.road | 0) * 131 + (t.rail | 0) * 17 + strH(String(t.bridgeType || '')));
      if (t.road || t.rail || t.tram) h = mix(h, (t.road | 0) + (t.rail | 0) * 16 + (t.tram | 0) * 256 + (t.elec ? 4096 : 0) + (t.oneWay | 0) * 8192 + (t.trk | 0) * 131072);
      if (t.aqueduct) h = mix(h, strH(t.aqueduct.id + t.aqueduct.role) + t.aqueduct.level);
      if (t.object) h = mix(h, strH(String(t.object.id ?? t.object.name ?? t.object.type ?? 'o')));
      const b = t.building;
      if (b) {
        h = mix(h, strH(String(b.type || '') + (b.kind || '')));
        h = mix(h, strH(String(b.id ?? b.industryId ?? b.buildingId ?? b.specId ?? '')));
        h = mix(h, (b.level | 0) * 13 + (b.variant | 0) * 7 + (b.floors | 0) * 3 + (b.w | 0) * 5 + (b.h | 0) * 11);
        h = mix(h, (b.ax | 0) * 17 + (b.ay | 0) * 19 + (b.anchor ? 1 : 0) + (b.front ? 4 : 0));
        h = mix(h, typeof b.stage === 'number' ? b.stage * 101 : strH(String(b.stage ?? '')));
        if (b.size) h = mix(h, strH(String(b.size)));
        if (b.style) h = mix(h, strH(typeof b.style === 'string' ? b.style : JSON.stringify(b.style)));
      }
    }
    return h;
  }

  /**
   * Draw the cached chunks of the visible range. Call once per frame before the diagonal loop,
   * with the world transform already set.
   * @param {CanvasRenderingContext2D} ctx
   * @param {{x0:number,y0:number,x1:number,y1:number}} range visible tiles
   * @param {number} pixelScale zoom * dpr (restored after any rebuild)
   * @param {{key:string, buckets:any[][], smokeOn:boolean, frame:number,
   *          drawTile:(c:CanvasRenderingContext2D,x:number,y:number)=>({piece:string,sx:number,sy:number}|null),
   *          emit:(sx:number,sy:number,piece:string,x:number,y:number)=>void,
   *          beforeTiles?:(c:CanvasRenderingContext2D,x0:number,y0:number,x1:number,y1:number)=>void,
   *          afterTiles?:()=>void}} o
   */
  draw(ctx, range, pixelScale, o) {
    this.frame++;
    this.cachedNow.clear();
    this.stats = { built: 0, drawn: 0, live: 0, stale: 0, front: 0 };
    const acc = this.perf = { n: 0, px: 0, op: 0, built: 0, buildMs: 0, tilesMs: 0, bandsMs: 0, missing: 0 };
    if (!this.enabled || !this.map) return;
    if (o.key !== this.key) { this.key = o.key; for (const r of this.recs.values()) r.dirty = true; }
    const scale = scaleFor(pixelScale);
    const front = this.frontFromBuckets(o.buckets);
    if (o.extraFront) for (const i of o.extraFront) front.add(i);
    const cx0 = Math.floor(range.x0 / OBJ_CHUNK), cy0 = Math.floor(range.y0 / OBJ_CHUNK);
    const cx1 = Math.min(Math.floor(range.x1 / OBJ_CHUNK), this.cols - 1);
    const cy1 = Math.min(Math.floor(range.y1 / OBJ_CHUNK), this.rows - 1);
    const checkSig = (this.frame % SIG_EVERY) === 0;
    const t0 = performance.now();
    const st = this.stats;
    const view = o.view || null;
    const skipBands = !!o.onDrawChunk && !ctx;
    const budgetMs = o.budgetMs > 0 ? o.budgetMs : BUILD_BUDGET_MS;
    const maxBuilds = o.maxBuilds > 0 ? o.maxBuilds : Infinity;
    const mW = this.map.width, mH = this.map.height;
    // visit chunks in chunk-diagonal order (cx+cy, then cx), like the live loop's tile diagonals, so
    // sprites that overlap across a chunk seam stack in the same order as without the cache
    for (let s = cx0 + cy0; s <= cx1 + cy1; s++) for (let cx = Math.max(cx0, s - cy1); cx <= Math.min(cx1, s - cy0); cx++) {
      const cy = s - cx;
      const idx = cy * this.cols + cx;
      let rec = this.recs.get(idx);
      if (view) {
        let wx, wy, ww, wh;
        if (rec && rec.ww > 0) {
          wx = rec.wx; wy = rec.wy; ww = rec.ww; wh = rec.wh;
        } else {
          const x0 = cx * OBJ_CHUNK, y0 = cy * OBJ_CHUNK;
          const x1 = Math.min(mW, x0 + OBJ_CHUNK) - 1, y1 = Math.min(mH, y0 + OBJ_CHUNK) - 1;
          wx = (x0 - y1) * HALF_W - PAD_X;
          wy = (x0 + y0) * HALF_H - 16 * HEIGHT_STEP - HALF_H - PAD_TOP;
          ww = (x1 - y0) * HALF_W + PAD_X - wx;
          wh = (x1 + y1) * HALF_H + PAD_BOTTOM - wy;
        }
        if (wx > view.x1 || wx + ww < view.x0 || wy > view.y1 || wy + wh < view.y0) continue;
      }
      const cver = objectChunkVersion(this.map, cx, cy);
      const verChanged = cver !== -1 && (!rec || rec.cver !== cver);
      const needSig = !rec || rec.scale !== scale || rec.dirty || verChanged || (cver === -1 && checkSig);
      if (needSig) {
        const sig = this.signature(cx, cy);
        if (!rec || rec.sig !== sig || rec.scale !== scale) {
          const canBuild = st.built < maxBuilds && (st.built === 0 || acc.buildMs < budgetMs); // budget counts build work only
          if (canBuild) {
            const tb = performance.now();
            rec = this.build(cx, cy, scale, sig, pixelScale, o, rec, skipBands);
            acc.buildMs += performance.now() - tb; acc.built++;
            st.built++;
          } else if (!rec || !rec.canvas) { st.live++; acc.missing++; continue; } // never built: live fallback this frame
          rec.dirty = rec.sig !== sig || rec.scale !== scale; // still stale -> retry next frame
          if (rec.dirty) st.stale++;
        } else {
          rec.dirty = false;
          rec.cver = cver;
        }
      }
      if (!rec || !rec.canvas) { st.live++; acc.missing++; continue; }
      rec.used = this.frame;
      this.cachedNow.add(idx);
      if (o.onDrawChunk) o.onDrawChunk(idx, rec);
      else drawChunkBands(ctx, rec, o.view || null, pixelScale, acc); // only the opaque bands (exact paint)
      st.drawn++;
      if (o.smokeOn) for (const e of rec.emitters) {
        if (front.has(e.y * this.map.width + e.x)) continue; // redrawn live: the loop emits its smoke
        if (((e.x * 7 + e.y * 3 + (o.frame >> 3)) % 3) === 0) o.emit(e.sx, e.sy, e.piece, e.x, e.y);
      }
    }
    st.front = front.size;
    this.trim();
  }

  /** Rasterise one chunk. Keeps the old record (and its canvas) when the chunk is too large to cache. */
  build(cx, cy, scale, sig, pixelScale, o, old, skipBands = false) {
    const m = this.map, W = m.width, H = m.height;
    const x0 = cx * OBJ_CHUNK, y0 = cy * OBJ_CHUNK;
    const x1 = Math.min(W, x0 + OBJ_CHUNK) - 1, y1 = Math.min(H, y0 + OBJ_CHUNK) - 1;
    let maxH = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) maxH = Math.max(maxH, m.tiles[y * W + x].height | 0);
    const wx = (x0 - y1) * HALF_W - PAD_X;
    const wy = (x0 + y0) * HALF_H - maxH * HEIGHT_STEP - HALF_H - PAD_TOP;
    const ww = (x1 - y0) * HALF_W + PAD_X - wx;
    const wh = (x1 + y1) * HALF_H + PAD_BOTTOM - wy;
    const cw = Math.ceil(ww * scale), ch = Math.ceil(wh * scale);
    const rec = old || { canvas: null, emitters: [], used: this.frame };
    this.recs.set(cy * this.cols + cx, rec);
    const cver = objectChunkVersion(m, cx, cy);
    // Build-time paint fact (no canvas readback): true iff no tile in this chunk can paint
    // via the caller's drawTile/drawObject path (conservative over-approximation: any
    // building/object/bridge deck, field not under rail/road, or paintable deposit).
    // Describes THIS record's canvas exactly, including while dirty/stale awaiting rebuild,
    // so GPU uploaders can skip known-empty canvases even during dirty zoom transitions.
    let anyPaint = false;
    for (let y = y0; y <= y1 && !anyPaint; y++) for (let x = x0; x <= x1; x++) {
      const t = m.tiles[y * W + x];
      if (!t) continue;
      if (t.bridgeDeck !== undefined || t.building || t.object || hasTrackDecor(t)) { anyPaint = true; break; }
      if (t.field !== undefined && !t.rail && !t.road) { anyPaint = true; break; }
      if (t.deposit && t.terrain !== 'water' && !t.rail && !t.road && t.deposit.type !== 'timber') { anyPaint = true; break; }
    }
    rec.emptyPainted = !anyPaint;
    if (cw * ch > 2600 * 1800) { rec.canvas = null; rec.sig = sig; rec.cver = cver; rec.scale = scale; return rec; }
    if (!rec.canvas) rec.canvas = document.createElement('canvas');
    const canvas = rec.canvas;
    canvas.width = cw; canvas.height = ch;
    const c = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    c.setTransform(scale, 0, 0, scale, -wx * scale, -wy * scale);
    c.imageSmoothingEnabled = true;
    setSpriteLod(scale);
    const tTiles = performance.now();
    const emitters = [];
    o.beforeTiles?.(c, x0, y0, x1, y1);
    // same painter order as the live loop: diagonal by diagonal, then x (overlapping sprites stack identically)
    for (let d = x0 + y0; d <= x1 + y1; d++) {
      const xa = Math.max(x0, d - y1), xb = Math.min(x1, d - y0);
      for (let x = xa; x <= xb; x++) {
        const y = d - x;
        const r = o.drawTile(c, x, y);
        if (r && r.piece) emitters.push({ x, y, sx: r.sx, sy: r.sy, piece: r.piece });
      }
    }
    o.afterTiles?.();
    setSpriteLod(pixelScale); // back to the frame's sprite LOD
    c.setTransform(1, 0, 0, 1, 0, 0);
    const tB = performance.now();
    const paint = skipBands ? null : buildBands(canvas, ww, wh);
    if (this.perf) { this.perf.tilesMs += tB - tTiles; this.perf.bandsMs += performance.now() - tB; }
    Object.assign(rec, { sig, cver, scale, wx, wy, ww, wh, emitters, dirty: false, used: this.frame, paint });
    return rec;
  }

  /** Release least-recently-used chunks (not drawn this frame) beyond the count and pixel budgets. */
  trim() {
    let px = 0;
    for (const r of this.recs.values()) if (r.canvas) px += r.canvas.width * r.canvas.height;
    if (this.recs.size <= MAX_CHUNKS && px <= MAX_PIXELS) return;
    const order = [...this.recs.entries()].filter(([, r]) => r.used < this.frame).sort((a, b) => a[1].used - b[1].used);
    for (const [idx, r] of order) {
      if (this.recs.size <= MAX_CHUNKS && px <= MAX_PIXELS) break;
      if (r.canvas) { px -= r.canvas.width * r.canvas.height; r.canvas.width = 0; }
      this.recs.delete(idx);
    }
  }
}

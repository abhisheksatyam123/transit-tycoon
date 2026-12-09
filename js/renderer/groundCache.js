/**
 * Ground chunk cache: pre-renders ground + transport of 16x16 tile chunks into offscreen canvases
 * so a visible map costs a few dozen drawImage calls per frame instead of per-tile clip/save/restore.
 * Chunk raster scale follows the device pixel scale (0.5 / 1 / 2). Chunks are invalidated by a cheap
 * per-chunk signature of the ground-relevant tile fields. Memory: at most MAX_CHUNKS canvases are kept;
 * the least-recently-drawn ones are released (width = height = 0). Stale-scale chunks are drawn
 * (scaled) until rebuilt, so a zoom change never shows a hole.
 */
import { getNet } from './net/index.js';
import { HALF_W, HALF_H, HEIGHT_STEP } from './iso.js';
import { drawGround } from './layers/terrain.js';
import { drawTransport, drawTramOverlay, setBarredTiles } from './layers/transport.js';
import { drawNetTile } from './net/drawTile.js';
import { setSpriteLod } from './sprites/canvas.js';
import { buildBands, drawChunkBands } from './paintBands.js';
import {
  onGroundStyleChange,
  resetGroundVertexCache,
  getWinterBlend,
  setWinterBlend,
  onWinterBlendChange,
  computeWinterBlend,
  normalizeWinterBlend,
  getSeason,
  setSeason,
  onSeasonChange,
  computeSeason,
  normalizeSeason,
} from './svg/infrastructure/groundSvg.js';

/**
 * Draw a chunk canvas inside a rectangular clip. Measured in the renderer (draw-bench.log): the same
 * drawImage with a clip is about 2.4x faster than without, so every cached chunk draw goes through here.
 */
export function drawChunk(ctx, canvas, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.drawImage(canvas, x, y, w, h);
  ctx.restore();
}

export const CHUNK = 16;
/** Max chunk canvases alive at once (a scale-2 chunk is ~2048x1312 px, ~10 MB). */
export const MAX_CHUNKS = 24;
/** Soft pixel budget for cached chunk canvases (w*h*scale^2). MAX_CHUNKS stays the hard count;
 *  this also caps very wide/tall chunk canvases so memory does not grow past the typical 24 scale-2 chunks. */
export const MAX_CHUNK_PIXELS = MAX_CHUNKS * 2048 * 1312 * 4; // scale-2 pixels (scale^2 in trim)
/** Per-frame time budget (ms) for building chunks: the first one is always built, more only within budget,
 *  so startup / fast pans spread chunk rasterising over frames instead of one 200-300 ms frame. */
const BUILD_BUDGET_MS = 10;
/** Per-frame budget (ms) while visible chunks are still unbuilt (placeholder on screen, e.g. right after boot).
 *  Only applies while something visible is missing, so steady-state frames keep BUILD_BUDGET_MS. */
const BUILD_BUDGET_MISSING_MS = 16;
/** Placeholder fill for a chunk that is still waiting to be built (flat grass diamond). */
const PLACEHOLDER = '#5b7f3a';
/** Placeholder colours for terrain kinds (approximate procedural terrain tops). */
const PLACEHOLDER_COLOUR = {
  forest: '#4a6e30', water: '#2a5a8a', desert: '#d8c27a', rock: '#8a8a82', snow: '#eef3f7',
  river: '#2f6fa8', canal: '#3274ad',
};
const PAD_TOP = HALF_H + 8 * HEIGHT_STEP;
const PAD_BOTTOM = HALF_H + 10 * HEIGHT_STEP;
const TERRAIN_CODE = { grass: 1, forest: 2, desert: 3, rock: 4, snow: 5, water: 6 };

/**
 * Chunk raster scale for a device pixel scale (zoom * dpr).
 * @param {number} z
 */
function chunkScaleFor(z) {
  return z <= 0.55 ? 0.5 : z <= 1.1 ? 1 : 2;
}

/**
 * World-screen rectangle covered by a chunk's canvas (same geometry as startJob/drawImage).
 * @param {number} cx
 * @param {number} cy
 * @param {{width:number,height:number}} map
 * @returns {{wx:number,wy:number,ww:number,wh:number}}
 */
export function chunkWorldRect(cx, cy, map) {
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  const x1 = Math.min(map.width, x0 + CHUNK) - 1, y1 = Math.min(map.height, y0 + CHUNK) - 1;
  const wx = (x0 - y1) * HALF_W - HALF_W;
  const ww = (x1 - x0 + y1 - y0 + 2) * HALF_W;
  const wy = (x0 + y0) * HALF_H - PAD_TOP;
  const wh = (x1 - x0 + y1 - y0) * HALF_H + PAD_TOP + PAD_BOTTOM;
  return { wx, wy, ww, wh };
}

/**
 * Whether a chunk's world rectangle intersects a world viewport rectangle.
 * A null view counts as visible (whole-map export / missing camera rect).
 * @param {number} cx
 * @param {number} cy
 * @param {{width:number,height:number}} map
 * @param {{x0:number,y0:number,x1:number,y1:number}|null} view
 */
export function chunkIntersects(cx, cy, map, view) {
  if (!view) return true;
  const r = chunkWorldRect(cx, cy, map);
  return !(r.wx > view.x1 || r.wx + r.ww < view.x0 || r.wy > view.y1 || r.wy + r.wh < view.y0);
}

/** Cheap deterministic string hash for the few string tile fields in the signature. */
function strHash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h;
}

export class GroundCache {
  constructor() {
    /** @type {any[]} chunk records {canvas, wx, wy, ww, wh, sig, scale, used} or null */
    this.chunks = [];
    this.cols = 0;
    this.rows = 0;
    this.scale = 1;
    this.frame = 0;
    this.map = null;
    /** @type {Map<number, any>} in-progress chunk builds (tile-sliced), keyed by chunk index */
    this.jobs = new Map();
    /** @type {number|null} Optional per-cache override for discrete winter blend (0 | 0.45 | 0.85); null tracks global tier. */
    this.winterBlend = null;
    /** @type {string|null} Optional per-cache override for active season; null tracks global season. */
    this.season = null;
    // ground art style switch (svg/groundSvg.js: vector/classic): repaint every cached chunk
    this._unsubGroundStyle = onGroundStyleChange(() => this.invalidate());
    // discrete temperate winter snow tier switch (0 | 0.45 | 0.85): repaint cached chunks on transition only
    this._unsubWinterBlend = onWinterBlendChange(() => this.invalidate());
    // 4-season palette switch: repaint cached chunks on season transition
    this._unsubSeason = onSeasonChange(() => this.invalidate());
  }

  /** Unsubscribe global style/winter/season listeners and release all cached canvases. */
  dispose() {
    if (this._unsubGroundStyle) { this._unsubGroundStyle(); this._unsubGroundStyle = null; }
    if (this._unsubWinterBlend) { this._unsubWinterBlend(); this._unsubWinterBlend = null; }
    if (this._unsubSeason) { this._unsubSeason(); this._unsubSeason = null; }
    this.releaseAll();
  }

  /** Resolve active discrete winter blend tier (0 | 0.45 | 0.85). */
  activeWinterBlend() {
    return this.winterBlend !== null && this.winterBlend !== undefined
      ? this.winterBlend
      : getWinterBlend();
  }

  /** Set discrete winter blend tier for this cache (0 | 0.45 | 0.85, or null to track global). */
  setWinterBlend(v) {
    const next = (v === null || v === undefined) ? null : normalizeWinterBlend(v);
    if (this.winterBlend === next) return false;
    this.winterBlend = next;
    this.invalidate();
    return true;
  }

  /** Resolve active season ('spring' | 'summer' | 'autumn' | 'winter'). */
  activeSeason() {
    return this.season !== null && this.season !== undefined
      ? this.season
      : getSeason();
  }

  /** Set active season for this cache (or null to track global). */
  setSeason(s) {
    const next = (s === null || s === undefined) ? null : normalizeSeason(s);
    if (this.season === next) return false;
    this.season = next;
    this.invalidate();
    return true;
  }

  /** Sync discrete winter blend and 4-season palette from game state (returns 0 | 0.45 | 0.85). */
  syncWinter(state) {
    const next = computeWinterBlend(state);
    this.setWinterBlend(next);
    setWinterBlend(next);
    const nextSeason = computeSeason(state);
    this.setSeason(nextSeason);
    setSeason(nextSeason);
    return next;
  }

  /** Release every canvas and bind to a map. */
  reset(map, heights) {
    this.releaseAll();
    this.map = map;
    this.heights = heights;
    this.cols = Math.ceil(map.width / CHUNK);
    this.rows = Math.ceil(map.height / CHUNK);
    this.chunks = new Array(this.cols * this.rows).fill(null);
    this.jobs = new Map();
  }

  /** @param {number} i chunk index */
  release(i) {
    const rec = this.chunks[i];
    if (rec && rec.canvas) { rec.canvas.width = 0; rec.canvas.height = 0; }
    this.chunks[i] = null;
  }

  releaseAll() {
    for (let i = 0; i < this.chunks.length; i++) this.release(i);
    for (const j of this.jobs.values()) j.canvas.width = 0;
    this.jobs = new Map();
  }

  /** Mark every chunk dirty (e.g. after a build command). */
  /**
   * Barred level crossings (tile indices, or null). Chunks holding a tile whose state changed are marked for
   * rebuild at once (no need to wait for the periodic signature check).
   */
  setBarred(set) {
    const prev = this.barred || null;
    if (prev === set) return;
    const W = this.map ? this.map.width : 0;
    const mark = (i) => {
      const cx = Math.floor((i % W) / CHUNK), cy = Math.floor(Math.floor(i / W) / CHUNK);
      const rec = this.chunks[cy * this.cols + cx];
      if (rec) rec.sig = -1;
    };
    if (prev) for (const i of prev) if (!set || !set.has(i)) mark(i);
    if (set) for (const i of set) if (!prev || !prev.has(i)) mark(i);
    this.barred = set;
  }

  /**
   * Mark chunks dirty. With an area (tile rect) only the chunks intersecting it (+1 tile margin) are
   * marked; without one every chunk is invalidated (fallback).
   * @param {{x0:number,y0:number,x1:number,y1:number}} [area]
   */
  invalidate(area) {
    if (!area || !this.map) {
      for (const c of this.chunks) if (c) c.sig = -1;
      for (const j of this.jobs.values()) j.stale = true; // finished job will be rebuilt on next check
      return;
    }
    const cx0 = Math.max(0, Math.floor((Math.min(area.x0, area.x1) - 1) / CHUNK));
    const cy0 = Math.max(0, Math.floor((Math.min(area.y0, area.y1) - 1) / CHUNK));
    const cx1 = Math.min(this.cols - 1, Math.floor((Math.max(area.x0, area.x1) + 1) / CHUNK));
    const cy1 = Math.min(this.rows - 1, Math.floor((Math.max(area.y0, area.y1) + 1) / CHUNK));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const rec = this.chunks[cy * this.cols + cx];
        if (rec) rec.sig = -1;
      }
    }
    for (const j of this.jobs.values()) {
      if (j.cx >= cx0 && j.cx <= cx1 && j.cy >= cy0 && j.cy <= cy1) j.stale = true;
    }
  }

  /** Number of live chunk canvases. */
  liveCount() {
    let n = 0;
    for (const c of this.chunks) if (c) n++;
    return n;
  }

  /**
   * Signature of a chunk's ground-relevant content.
   * @param {number} cx
   * @param {number} cy
   * @returns {number}
   */
  signature(cx, cy) {
    const m = this.map;
    let h = 17;
    const W = m.width, H = m.height;
    const cx0 = cx * CHUNK, cy0 = cy * CHUNK;
    const x1 = Math.min(W, (cx + 1) * CHUNK), y1 = Math.min(H, (cy + 1) * CHUNK);
    // chunk tile rect plus a 1-tile halo on every side (clamped): staircase/shore/cliff drawing reads all four
    // neighbours (transport.js isStaircaseCorner reads x+1/y+1), so east/south must be hashed too
    const hx0 = Math.max(0, cx0 - 2), hy0 = Math.max(0, cy0 - 2);
    const hx1 = Math.min(W - 1, x1 + 1), hy1 = Math.min(H - 1, y1 + 1); // 2-tile halo for 2-tile land-distance water tint & neighbour edges
    for (let y = hy0; y <= hy1; y++) {
      for (let x = hx0; x <= hx1; x++) {
        const t = m.tiles[y * W + x];
        const b = t.building;
        const lm = b && b.type === 'landmark' ? 7 + (b.dx | 0) * 3 + (b.dy | 0) * 5 + (b.id ? b.id.length : 0) * 11 : 0;
        const bc = b ? (b.type === 'station' ? (b.kind === 'rail' ? 3 : 4) + (b.axis === 'y' ? 8 : 0) : b.type === 'depot' ? 5 : 1) : 0;
        const bar = this.barred && this.barred.has(y * W + x) ? 1 : 0; // level crossing barriers (levelCrossing.js)
        h = (Math.imul(h, 31) + bar * 33554393 + (TERRAIN_CODE[t.terrain] | 0) * 7 + t.height * 131 + t.rail * 1031 + t.road * 16411 + bc * 262147 + (t.avenue | 0) * 1048583 + lm + (t.tunnel | 0) * 2097143 + (t.gradeSep | 0) * 4194301 + (t.tunnelPortal | 0) * 8388593 + (t.trk | 0) * 16777259 + (t.bridgeDeck !== undefined ? t.bridgeDeck + 1 : 0) * 16777213) | 0;
        // fields the cached chunk draws that the legacy hash omitted (renderer-private signature)
        if (t.tram) h = (Math.imul(h, 31) + 1) | 0;
        if (t.river) h = (Math.imul(h, 31) + 2) | 0;
        if (t.canal) h = (Math.imul(h, 31) + 3) | 0;
        if (t.waterH !== undefined && t.waterH !== null) h = (Math.imul(h, 31) + ((t.waterH | 0) + 1) * 193) | 0;
        if (t.lock) h = (Math.imul(h, 31) + (typeof t.lock === 'number' ? t.lock : 4)) | 0;
        if (t.overBridge) h = (Math.imul(h, 31) + strHash(String(t.overBridge))) | 0;
        if (t.overBits) h = (Math.imul(h, 31) + (t.overBits | 0)) | 0;
        if (t.bridgeRamp) {
          const r = t.bridgeRamp;
          const c = r.corner ? ((r.corner.entry | 0) + 1) * 31 + ((r.corner.exit | 0) + 1) * 97 : 0;
          h = (Math.imul(h, 31) + ((r.dir | 0) * 17 + (r.fromH | 0) * 7 + (r.toH | 0) + c)) | 0;
        }
        if (t.playerTunnel) h = (Math.imul(h, 31) + 5) | 0;
        if (b && b.type === 'station') {
          if (b.kind) h = (Math.imul(h, 31) + strHash(String(b.kind))) | 0;
          if (b.part) h = (Math.imul(h, 31) + strHash(String(b.part))) | 0;
          if (b.metro) h = (Math.imul(h, 31) + strHash(typeof b.metro === 'string' ? b.metro : String(b.metro.color || ''))) | 0;
        }
      }
    }
    // corner heights of the chunk (incl. the shared south/east border) capture neighbour influence;
    // clamp to the vertex grid (the old +1 ran off the grid on the last chunk row -> NaN -> constant 0)
    const hd = this.heights.data, cw = this.heights.cw;
    const hxMax = Math.min(W, x1 + 1), hyMax = Math.min(H, y1 + 1);
    for (let yy = cy0; yy <= hyMax; yy++) {
      for (let xx = cx0; xx <= hxMax; xx++) h = (Math.imul(h, 31) + Math.round(hd[yy * cw + xx] * 64)) | 0;
    }
    const wbTier = Math.round(this.activeWinterBlend() * 100);
    h = (Math.imul(h, 31) + wbTier * 65537) | 0;
    const sHash = strHash(String(this.activeSeason() || 'summer'));
    h = (Math.imul(h, 31) + sHash * 131071) | 0;
    return h;
  }

  /**
   * Start a tile-sliced build of one chunk into a fresh canvas (the displayed chunk is untouched
   * until the job finishes, then swapped in by finishJob).
   * @param {number} cx
   * @param {number} cy
   * @param {number} sig
   */
  startJob(cx, cy, sig) {
    const m = this.map;
    const x0 = cx * CHUNK, y0 = cy * CHUNK;
    const x1 = Math.min(m.width, x0 + CHUNK) - 1, y1 = Math.min(m.height, y0 + CHUNK) - 1;
    // Ensure vertex heights for this chunk and its 1-tile halo match current tile heights/waterH
    // (e.g. when a flood/lake command or script only invalidated a partial area or skipped refreshArea).
    if (this.heights && typeof this.heights.refreshArea === 'function') {
      const hx0 = Math.max(0, x0 - 1), hy0 = Math.max(0, y0 - 1);
      const hx1 = Math.min(m.width - 1, x1 + 1), hy1 = Math.min(m.height - 1, y1 + 1);
      this.heights.refreshArea(hx0, hy0, hx1, hy1);
      sig = this.signature(cx, cy);
    }
    const { wx, wy, ww, wh } = chunkWorldRect(cx, cy, m);
    const scale = this.scale;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(ww * scale);
    canvas.height = Math.ceil(wh * scale);
    const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    ctx.setTransform(scale, 0, 0, scale, -wx * scale, -wy * scale);
    // tile order identical to the one-shot build (diagonals, then x): pixels do not depend on slicing
    const order = [];
    for (let d = x0 + y0; d <= x1 + y1; d++) {
      for (let x = Math.max(x0, d - y1); x <= Math.min(x1, d - y0); x++) order.push(x, d - x);
    }
    // road/rail ribbons are a second pass over the ground (all chunk ground first). A ribbon's sprite
    // overhangs its tile by the SVG pad, so drawing it inside the per-tile loop let a later tile's ground
    // (or the next chunk's canvas, composited on top) hide the overhang: notches at chunk seams and on
    // staircases. Ring tiles one step outside the chunk are included so their overhang lands on top of
    // this chunk's ground too (their own chunk drew them under its ground).
    // keep every tile with a ribbon span (byTile), not just road/rail tiles: ribbons of diagonal roads cross
    // the corners of the grass tiles beside them, and those tiles paint that part of the ribbon
    const roads = []; // interior + one-tile ring, diagonal order
    const rbt = getNet(m, 'road').byTile, gbt = getNet(m, 'rail').byTile;
    const rx0 = Math.max(0, x0 - 1), rx1 = Math.min(m.width - 1, x1 + 1), ry0 = Math.max(0, y0 - 1), ry1 = Math.min(m.height - 1, y1 + 1);
    for (let d = rx0 + ry0; d <= rx1 + ry1; d++) {
      for (let x = Math.max(rx0, d - ry1); x <= Math.min(rx1, d - ry0); x++) {
        const y = d - x, i = y * m.width + x;
        if (rbt[i] || gbt[i]) roads.push(x, y);
      }
    }
    resetGroundVertexCache(); // vector ground vertex light cache is per chunk (see svg/groundSvg.js)
    return { idx: cy * this.cols + cx, cx, cy, sig, scale, wx, wy, ww, wh, canvas, ctx, order, roads, k: 0, r: 0, stale: false, used: this.frame };
  }

  /**
   * Draw tiles of a job until `deadline` (performance.now ms); at least one tile per call.
   * @returns {boolean} true when the job is complete
   */
  stepJob(job, deadline) {
    const m = this.map, ctx = job.ctx, order = job.order;
    setSpriteLod(job.scale);
    // always paint >=1 tile (so a job makes progress), but yield before starting the next if the
    // frame budget is exhausted — a single complex net tile (texTile.paint) can take 100ms+, and
    // the old post-tile check let that overshoot create >100ms startup frames on large maps.
    while (job.k < order.length) {
      if (job.k > 0 && performance.now() >= deadline) break;
      const x = order[job.k], y = order[job.k + 1];
      job.k += 2;
      const tile = m.tiles[y * m.width + x];
      const sx = (x - y) * HALF_W, sy = (x + y) * HALF_H;
      const c = this.heights.tileCorners(x, y);
      drawGround(ctx, m, x, y, sx, sy, 0, c, this.heights, this.activeWinterBlend());
      drawTransport(ctx, tile, sx, sy, c, m, x, y);
      if (tile.tram) drawTramOverlay(ctx, tile, sx, sy, c);
    }
    // ribbons after all ground of the chunk (see startJob)
    const roads = job.roads;
    while (job.k >= order.length && job.r < roads.length) {
      if (job.r > 0 && performance.now() >= deadline) break;
      const x = roads[job.r], y = roads[job.r + 1];
      job.r += 2;
      const sx = (x - y) * HALF_W, sy = (x + y) * HALF_H;
      drawNetTile(ctx, m, x, y, sx, sy, this.heights);
    }
    return job.k >= order.length && job.r >= roads.length;
  }

  /** Swap a finished job in as the chunk's canvas (the old canvas is released). */
  finishJob(job) {
    const old = this.chunks[job.idx];
    if (old && old.canvas) { old.canvas.width = 0; old.canvas.height = 0; }
    this.jobs.delete(job.idx);
    const t0 = performance.now();
    const paint = buildBands(job.canvas, job.ww, job.wh); // exact-paint bands (paintBands.js)
    this.chunks[job.idx] = { canvas: job.canvas, wx: job.wx, wy: job.wy, ww: job.ww, wh: job.wh, sig: job.stale ? -1 : job.sig, scale: job.scale, used: this.frame, paint };
    if (this.perf) { this.perf.built++; this.perf.ms += performance.now() - t0; }
    return this.chunks[job.idx];
  }

  /**
   * Ground-coloured stand-in where a not-yet-built chunk goes (avoids holes): one quad per tile following its
   * corner heights, coloured by terrain, batched into one path per colour (no per-tile allocations or fills).
   */
  placeholder(ctx, cx, cy) {
    const m = this.map, hs = this.heights, W = m.width;
    const x0 = cx * CHUNK, y0 = cy * CHUNK;
    const x1 = Math.min(W, x0 + CHUNK), y1 = Math.min(m.height, y0 + CHUNK);
    const paths = {};
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const t = m.tiles[y * W + x];
        const col = t.canal ? PLACEHOLDER_COLOUR.canal : t.river ? PLACEHOLDER_COLOUR.river
          : PLACEHOLDER_COLOUR[t.terrain] || PLACEHOLDER;
        const path = paths[col] || (paths[col] = new Path2D());
        const sx = (x - y) * HALF_W, sy = (x + y) * HALF_H;
        // (sx, sy) is the tile centre (as in stepJob); corners N, E, S, W like iso.js
        path.moveTo(sx, sy - HALF_H - hs.cornerH(x, y) * HEIGHT_STEP);
        path.lineTo(sx + HALF_W, sy - hs.cornerH(x + 1, y) * HEIGHT_STEP);
        path.lineTo(sx, sy + HALF_H - hs.cornerH(x + 1, y + 1) * HEIGHT_STEP);
        path.lineTo(sx - HALF_W, sy - hs.cornerH(x, y + 1) * HEIGHT_STEP);
        path.closePath();
      }
    }
    for (const col in paths) { ctx.fillStyle = col; ctx.fill(paths[col]); }
  }

  /** Sum of cached chunk canvas pixels (w*h*scale^2), the byte-budget metric. */
  livePixels() {
    let px = 0;
    for (const c of this.chunks) if (c) px += c.ww * c.wh * c.scale * c.scale;
    return px;
  }

  /**
   * Release least-recently-drawn chunks (not drawn this frame) until within MAX_CHUNKS and the
   * canvas pixel budget. MAX_CHUNKS remains the hard count cap; MAX_CHUNK_PIXELS is the soft memory cap.
   */
  trim() {
    for (const [idx, j] of this.jobs) if (j.used < this.frame) { j.canvas.width = 0; this.jobs.delete(idx); }
    let live = this.liveCount();
    let px = this.livePixels();
    while (live > MAX_CHUNKS || px > MAX_CHUNK_PIXELS) {
      let best = -1, bestUsed = Infinity;
      for (let i = 0; i < this.chunks.length; i++) {
        const c = this.chunks[i];
        if (c && c.used < this.frame && c.used < bestUsed) { bestUsed = c.used; best = i; }
      }
      if (best < 0) break;
      const c = this.chunks[best];
      px -= c.ww * c.wh * c.scale * c.scale;
      this.release(best);
      live--;
    }
  }

  /**
   * Draw cached ground + transport for the visible tile range.
   * @param {CanvasRenderingContext2D} ctx world-space context
   * @param {{x0:number,y0:number,x1:number,y1:number}} range visible tiles
   * @param {number} pixelScale zoom * dpr
   * @param {boolean} checkSig re-validate signatures this frame
   * @param {number} buildBudget max chunks to rebuild (re-validate) this frame
   * @param {{x0:number,y0:number,x1:number,y1:number}|null} [view] world viewport rect; chunks fully
   *   outside it are skipped (never built/drawn). null = draw every chunk in the tile range (export).
   */
  draw(ctx, range, pixelScale, checkSig, buildBudget = 6, view = null) {
    const scale = chunkScaleFor(pixelScale);
    const acc = this.perf = { n: 0, px: 0, op: 0, built: 0, ms: 0 }; // per-frame telemetry (read by renderer)
    setBarredTiles(this.barred || null);
    this.scale = scale;
    this.frame++;
    const frame = this.frame;
    const cx0 = Math.floor(range.x0 / CHUNK), cx1 = Math.floor(range.x1 / CHUNK);
    const cy0 = Math.floor(range.y0 / CHUNK), cy1 = Math.floor(range.y1 / CHUNK);
    this.pending = 0; // chunks drawn as placeholders this call (whole-map export waits for 0)
    const t0 = performance.now();
    const budgetMs = this.missingLast > 0 ? BUILD_BUDGET_MISSING_MS : BUILD_BUDGET_MS;
    let worked = false;
    let jobSpent = 0; // ms of chunk-job work this frame
    for (let s = cx0 + cy0; s <= cx1 + cy1; s++) {
      for (let cx = Math.max(cx0, s - cy1); cx <= Math.min(cx1, s - cy0); cx++) {
        const cy = s - cx;
        if (view && !chunkIntersects(cx, cy, this.map, view)) continue; // fully off-screen: no build/draw cost
        const idx = cy * this.cols + cx;
        const rec = this.chunks[idx];
        let use = rec;
        let job = this.jobs.get(idx);
        if (job && job.scale !== scale) { job.canvas.width = 0; this.jobs.delete(idx); job = null; }
        if (!job && (!rec || rec.scale !== scale || rec.sig === -1 || checkSig)) {
          const sig = this.signature(cx, cy);
          if (!rec || rec.scale !== scale || rec.sig !== sig) {
            job = this.startJob(cx, cy, sig);
            this.jobs.set(idx, job);
          } else if (rec.scale === scale) {
            rec.sig = sig;
          }
        }
        if (job) {
          job.used = frame;
          // time-sliced: the frame budget is shared by all chunk jobs; the first tile of a frame always runs.
          // The budget counts only job work (jobSpent), not the time spent drawing cached chunks and
          // placeholders before this point: with many visible chunks that drawing used up the whole budget
          // and jobs advanced one tile per frame (zoomed-out views stayed on placeholder grass for minutes).
          if (!worked || jobSpent < budgetMs) {
            worked = true;
            const js = performance.now();
            if (this.stepJob(job, js + Math.max(0, budgetMs - jobSpent))) use = this.finishJob(job);
            jobSpent += performance.now() - js;
          }
          if (use === rec) {
            if (!rec) { this.placeholder(ctx, cx, cy); this.pending++; use = null; } // stale chunk is drawn meanwhile
          }
        }
        if (use) {
          use.used = frame;
          drawChunkBands(ctx, use, view, pixelScale, acc);
        }
      }
    }
    this.missingLast = this.pending; // next frame: larger budget while visible chunks are missing
    this.trim();
    setSpriteLod(pixelScale);
  }
}

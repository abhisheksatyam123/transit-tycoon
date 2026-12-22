/**
 * World art that must not be baked into the cached chunks, returned as textured quads for the GPU pass:
 * rail signals (the lamp follows reservations), reserved track, tunnel mouths (trains pass under them),
 * city buildings (cranes, lamps and smoke move), waiting commuters, pedestrians and night reflections.
 *
 * `under` quads lie on the ground; `byDiag` quads are drawn after the vehicles of their tile diagonal, so
 * trains behind them are covered and trains in front are not. `front` lists tiles whose buildings must be
 * redrawn over them. A per-chunk tile index keeps the cost near zero on maps without any of these things.
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../renderer/core/iso.js';
import { CHUNK_SIZE, getChunkVersion } from '../simulation/world/map.js';
import { signalAspect } from '../simulation/transport/signals/pathSignals.js';
import { drawSignalPost, drawReservedTile, signalPostSideSign } from '../renderer/transport/signals.js';
import { drawTunnelPortal } from '../renderer/transport/transport.js';
import { stationCommuters, sidewalkWalkers, hasAdjacentUrban, drawTinyPerson, drawSuitcase, isHidePeopleSprites } from '../renderer/city/streetLife.js';
import { catenaryPiecesByTile, drawCatenaryPiece, catenaryPieceBounds } from '../renderer/transport/catenary.js';
import { prepareCityBuildingBuckets } from '../renderer/city/cityBuildings.js';
import { waterReflection, drawReflectionRibbons } from '../renderer/layers/waterLife.js';
import { classAlpha } from '../renderer/core/transparency.js';
import { packActive } from '../renderer/pack/state.js';
import { getSeason } from '../renderer/canvasArt/infrastructure/groundArt.js';

/** Re-read a chunk's tiles after this many frames even without an invalidation (sim-side changes). */
const INDEX_TTL = 90;
/** Tiles south/east (dx, dy) whose buildings can stand in front of a low sprite. */
const FRONT = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [2, 2]];

export class WorldSprites {
  constructor() {
    this.index = new Map();
    this.sprites = new Map();
    this.city = new Map(); // building tile -> atlas key it showed last
    this.cityPending = 0;
    this.cityFront = null; // tiles in front of the city buildings of this frame
    this.generation = 0;
    this.paintCanvas = null;
    this.cutCanvas = null;
    this.aspects = new Map();
    this.aspectTick = -1;
    this.frame = 0;
    this.under = [];
    this.byDiag = new Map();
    this.front = new Set();
    this.map = null;
    this.scale = 0;
  }

  /** Forget what the tiles held (after a build command or a new game). */
  invalidate() {
    this.generation++;
    this.index.clear();
    this.city.clear();
    this.aspects.clear();
    this.aspectTick = -1;
  }

  chunk(map, cx, cy) {
    const cols = Math.ceil(map.width / CHUNK_SIZE), id = cy * cols + cx;
    const ver = getChunkVersion(map, cx, cy);
    let c = this.index.get(id);
    if (c && c.ver === ver && this.frame - c.born < INDEX_TTL) return c;
    // spread the periodic re-reads of the chunks over different frames
    c = { ver, born: this.frame - (c ? 0 : id % INDEX_TTL), signals: [], portals: [], stations: [], walks: [], water: [] };
    const W = map.width, x1 = Math.min(W, (cx + 1) * CHUNK_SIZE), y1 = Math.min(map.height, (cy + 1) * CHUNK_SIZE);
    for (let y = cy * CHUNK_SIZE; y < y1; y++) {
      for (let x = cx * CHUNK_SIZE; x < x1; x++) {
        const k = y * W + x, t = map.tiles[k];
        if (t.signal && !t.building) c.signals.push(k);
        if (t.tunnelPortal) c.portals.push(k);
        const b = t.building;
        if (b && b.type === 'station' && !t.tunnel && b.kind !== 'airport' && b.kind !== 'dock') c.stations.push(k);
        else if (t.road && !b && t.bridgeDeck === undefined && !t.tunnel && hasAdjacentUrban(t, x, y, map)) c.walks.push(k);
        const r = (t.terrain === 'water' || t.river || t.canal) && waterReflection(map, x, y);
        if (r) c.water.push({ k, tone: r.tone, dist: r.dist });
      }
    }
    this.index.set(id, c);
    return c;
  }

  /** Canvas of the world rect (x0, y0, w, h) painted by `paint`, made once per key. */
  sprite(key, x0, y0, w, h, paint) {
    let s = this.sprites.get(key);
    if (s) return s;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * 2);
    canvas.height = Math.ceil(h * 2);
    const c = canvas.getContext('2d');
    c.setTransform(2, 0, 0, 2, -x0 * 2, -y0 * 2);
    paint(c);
    s = { key: 'w:' + key, canvas, x: x0, y: y0, w, h };
    if (this.sprites.size > 512) this.sprites.clear();
    this.sprites.set(key, s);
    return s;
  }

  push(d, s, sx, sy, alpha = 1) {
    const q = { key: s.key, canvas: s.canvas, x: sx + s.x, y: sy + s.y, w: s.w, h: s.h, a: alpha };
    if (d === null) { this.under.push(q); return; }
    let list = this.byDiag.get(d);
    if (!list) this.byDiag.set(d, list = []);
    list.push(q);
  }

  coverFront(map, x, y) {
    for (const [dx, dy] of FRONT) {
      const tx = x + dx, ty = y + dy;
      if (tx >= map.width || ty >= map.height) continue;
      const t = map.tiles[ty * map.width + tx];
      if (t.building || t.object) this.front.add(ty * map.width + tx);
    }
  }

  person(d, q, sx, sy) {
    const stride = Math.round(q.stride);
    const s = this.sprite('man:' + q.coat + ':' + stride, -5, -9, 10, 12, (c) => drawTinyPerson(c, 0, 0, q.coat, 0, stride));
    this.push(d, s, q.px, q.py + q.bob);
    if (q.case) this.push(d, this.sprite('case:' + q.case, 0, -3, 5, 4, (c) => drawSuitcase(c, 0, 0, q.case)), q.px, q.py);
  }

  /**
   * Fill `under`, `byDiag` and `front` for the visible tiles.
   * @param {any} o {game, state, heights, range, zoom, animFrame, emissive, tr, smoke, smokeOn, reduceMotion, overlay}
   */
  collect(o) {
    const { state, heights, range, tr } = o;
    const map = state.map, W = map.width;
    if (map !== this.map) { this.map = map; this.invalidate(); }
    this.frame++;
    this.under.length = 0;
    this.byDiag.clear();
    this.front.clear();
    const dMin = range.x0 + range.y0, dMax = range.x1 + range.y1;
    const people = o.zoom >= 0.65;
    const anim = o.reduceMotion ? 0 : o.animFrame;
    const signAlpha = classAlpha(tr, 'signs');
    const tick = state.tick | 0;
    if (tick !== this.aspectTick) { this.aspects.clear(); this.aspectTick = tick; }
    const diag = (x, y) => Math.max(dMin, Math.min(dMax, x + y));
    const flatY = (x, y) => (x + y) * HALF_H;
    const groundY = (x, y) => flatY(x, y) - heights.centerH(x, y) * HEIGHT_STEP;

    const cx0 = Math.max(0, Math.floor(range.x0 / CHUNK_SIZE)), cx1 = Math.floor(Math.min(W - 1, range.x1) / CHUNK_SIZE);
    const cy0 = Math.max(0, Math.floor(range.y0 / CHUNK_SIZE)), cy1 = Math.floor(Math.min(map.height - 1, range.y1) / CHUNK_SIZE);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = this.chunk(map, cx, cy);
        for (const k of c.signals) {
          const x = k % W, y = (k - x) / W, sig = map.tiles[k].signal;
          if (!sig || signAlpha === 0 || x < range.x0 || x > range.x1 || y < range.y0 || y > range.y1) continue;
          let aspect = this.aspects.get(k);
          if (!aspect) this.aspects.set(k, aspect = signalAspect(state, x, y));
          const type = typeof sig === 'object' ? sig.type : 'block', dir = typeof sig === 'object' ? sig.dir : 0;
          const side = signalPostSideSign.value;
          const s = this.sprite('sig:' + aspect + type + dir + ':' + side + (packActive() ? 'p' : ''), -24, -30, 48, 46,
            (g) => drawSignalPost(g, 0, 0, aspect, type, dir, side));
          this.push(diag(x, y), s, (x - y) * HALF_W, groundY(x, y), signAlpha);
          this.coverFront(map, x, y);
        }
        for (const k of c.portals) {
          const x = k % W, y = (k - x) / W, t = map.tiles[k];
          if (!t.tunnelPortal || x < range.x0 || x > range.x1 || y < range.y0 || y > range.y1) continue;
          const corners = heights.tileCorners(x, y), base = Math.min(...corners), rel = corners.map((h) => h - base);
          const inside = (dx, dy) => !!map.tiles[(y + dy) * W + x + dx]?.tunnel;
          const key = 'tp:' + (t.rail | 0) + ':' + (t.road | 0) + ':' + rel.join('') + (inside(1, 0) ? 1 : 0) + (inside(-1, 0) ? 1 : 0) + (inside(0, 1) ? 1 : 0) + (inside(0, -1) ? 1 : 0);
          const s = this.sprite(key, -34, -56, 68, 80, (g) => drawTunnelPortal(g, t, 0, 0, rel, map, x, y));
          this.push(diag(x, y), s, (x - y) * HALF_W, flatY(x, y) - base * HEIGHT_STEP);
        }
        if (people) {
          for (const k of c.stations) {
            const x = k % W, y = (k - x) / W, t = map.tiles[k];
            if (!t.building || isHidePeopleSprites() || x < range.x0 || x > range.x1 || y < range.y0 || y > range.y1) continue;
            for (const q of stationCommuters(t, x, y, (x - y) * HALF_W, groundY(x, y), anim)) this.person(diag(x, y), q);
            this.coverFront(map, x, y);
          }
          for (const k of c.walks) {
            const x = k % W, y = (k - x) / W, t = map.tiles[k];
            if (isHidePeopleSprites() || !t.road || t.building || x < range.x0 || x > range.x1 || y < range.y0 || y > range.y1) continue;
            for (const q of sidewalkWalkers(t, x, y, (x - y) * HALF_W, groundY(x, y), anim)) this.person(diag(x, y), q);
            this.coverFront(map, x, y);
          }
        }
        if (o.emissive > 0.35) {
          for (const r of c.water) {
            const x = r.k % W, y = (r.k - x) / W;
            if (x < range.x0 || x > range.x1 || y < range.y0 || y > range.y1) continue;
            const n = 3 + ((x * 7 + y * 13) % 3);
            const s = this.sprite('refl:' + r.tone + r.dist + n, -14, -8, 28, 16, (g) => drawReflectionRibbons(g, r.tone, r.dist, n));
            const shimmer = o.reduceMotion ? 0 : Math.sin(o.animFrame * 0.12 + r.k) * 2.5;
            this.push(null, s, (x - y) * HALF_W + shimmer, groundY(x, y), Math.min(1, o.emissive));
          }
        }
      }
    }

    const resv = state.resv;
    if (resv) {
      let live = null;
      for (const key in resv) {
        const k = Number(key), t = map.tiles[k];
        if (!t || !t.rail) continue;
        const x = k % W, y = (k - x) / W;
        if (x < range.x0 || x > range.x1 || y < range.y0 || y > range.y1) continue;
        live = live || new Set(state.vehicles.map((v) => v.id));
        if (!live.has(resv[key])) continue;
        const rail = t.rail & 15;
        const s = this.sprite('resv:' + rail, -HALF_W, -HALF_H, HALF_W * 2, HALF_H * 2, (g) => drawReservedTile(g, rail, 0, 0));
        this.push(null, s, (x - y) * HALF_W, groundY(x, y));
      }
    }
  }

  /**
   * City buildings as quads of the shared city atlas (`o.atlas`), one look painted once however many buildings
   * have it. Painting is budgeted per frame; `cityPending` counts the buildings still waiting for their new look.
   * Adds their front tiles to `front`.
   * @returns {Map<number, {tex:any,x:number,y:number,w:number,h:number,u0:number,v0:number,u1:number,v1:number}[]>|null} by front diagonal
   */
  cityBuildings(o) {
    const { state, heights, range, atlas } = o;
    this.cityPending = 0;
    this.cityFront = null;
    if (!state.cityBuildings?.length || !atlas) return null;
    const pass = prepareCityBuildingBuckets(o.game, heights, range, {
      zoom: o.zoom, utilityOverlay: !!o.overlay.utilityOverlay, nightDarkness: o.emissive,
      reduceMotion: o.reduceMotion, smoke: o.smoke, smokeOn: o.smokeOn,
    });
    if (!pass.count) return null;
    for (const i of pass.extraFront) this.front.add(i);
    this.cityFront = pass.extraFront;
    const scale = rasterScale(o.pixelScale);
    const season = getSeason();
    const dMin = range.x0 + range.y0, dMax = range.x1 + range.y1;
    const out = new Map();
    const t0 = performance.now(), budgetMs = o.budgetMs ?? 8;
    let built = 0;
    const add = (item) => {
      const { ox, oy, frontD } = item;
      const id = oy * state.map.width + ox;
      const look = pass.lookOf(item);
      const key = scale + '|' + season + '|' + look.key;
      let e = atlas.get(key);
      if (!e && (built === 0 || performance.now() - t0 < budgetMs)) {
        e = this.paintLook(atlas, key, look, item.meta, scale);
        built++;
      }
      if (!e) {
        // keep showing the previous frame of this building until its new one is painted
        this.cityPending++;
        const last = this.city.get(id);
        e = last !== undefined ? atlas.get(last) : undefined;
      } else this.city.set(id, key);
      if (!e?.tex) return;
      const d = Math.max(dMin, Math.min(dMax, frontD));
      let list = out.get(d);
      if (!list) out.set(d, list = []);
      list.push({
        tex: e.tex, u0: e.u0, v0: e.v0, u1: e.u1, v1: e.v1, w: e.ww, h: e.wh,
        x: e.wx + (ox - oy - (look.cox - look.coy)) * HALF_W,
        y: e.wy + (ox + oy - (look.cox + look.coy)) * HALF_H - pass.elevAt(ox, oy) * HEIGHT_STEP,
      });
    };
    for (const list of pass.buckets.values()) for (const it of list) add(it);
    for (const it of pass.foreground) add(it);
    return out;
  }

  /**
   * Curved catenary that has to be painted again above something drawn after the object chunks: the trains under
   * it, and city buildings standing behind it. The rest is part of the chunks (drawCatenaryPiece there).
   * @param {Iterable<number>} trainTiles tiles with rail vehicles
   * @returns {Map<number, any[]>} atlas quads by diagonal
   */
  wires(o, trainTiles) {
    const { state, heights, range, atlas, wireAlpha } = o;
    const out = new Map();
    const map = state.map, W = map.width;
    if (!atlas || !(wireAlpha > 0)) return out;
    const scale = rasterScale(o.pixelScale);
    const tiles = new Set(trainTiles);
    for (const k of this.cityFront || []) if (map.tiles[k].elec) tiles.add(k);
    for (const k of tiles) {
      const t = map.tiles[k];
      if (!t?.elec || !t.rail) continue;
      const x = k % W, y = (k - x) / W;
      if (x < range.x0 || x > range.x1 || y < range.y0 || y > range.y1) continue;
      const key = 'wire|' + this.generation + '|' + getChunkVersion(map, x >> 4, y >> 4) + '|' + scale + '|' + wireAlpha + '|' + k;
      const e = atlas.get(key) || this.paintWires(atlas, key, map, x, y, heights, scale, wireAlpha);
      if (!e.tex) continue;
      let list = out.get(x + y);
      if (!list) out.set(x + y, list = []);
      list.push({ tex: e.tex, u0: e.u0, v0: e.v0, u1: e.u1, v1: e.v1, x: e.wx, y: e.wy, w: e.ww, h: e.wh });
      this.coverFront(map, x, y);
    }
    return out;
  }

  paintWires(atlas, key, map, x, y, heights, scale, alpha) {
    const piece = catenaryPiecesByTile(map, { x0: x, y0: y, x1: x, y1: y }, heights)?.get(y * map.width + x);
    if (!piece) return atlas.add(key, null, 0, 0, {});
    const b = catenaryPieceBounds(piece);
    const w = Math.ceil(b.w * scale) + 2, h = Math.ceil(b.h * scale) + 2;
    const canvas = this.workCanvas('paintCanvas', w, h);
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.setTransform(scale, 0, 0, scale, 1 - b.x * scale, 1 - b.y * scale);
    drawCatenaryPiece(g, piece, alpha);
    return atlas.add(key, canvas, w, h, { wx: b.x - 1 / scale, wy: b.y - 1 / scale, ww: w / scale, wh: h / scale });
  }

  workCanvas(name, w, h) {
    const canvas = this[name] || (this[name] = document.createElement('canvas'));
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }

  /** Paint one look, cut it to its opaque pixels and put it into the atlas. */
  paintLook(atlas, key, look, meta, scale) {
    const { cox, coy } = look;
    const x0 = (cox - coy - meta.h) * HALF_W - 48, x1 = (cox + meta.w - coy) * HALF_W + 48;
    const y0 = (cox + coy) * HALF_H - HALF_H - 260;
    const y1 = (cox + coy + meta.w + meta.h) * HALF_H + 24;
    // very large footprints are painted at a lower resolution so that they fit an atlas page
    const s = Math.min(scale, (atlas.size - 64) / (x1 - x0), (atlas.size - 64) / (y1 - y0));
    const W = Math.ceil((x1 - x0) * s), H = Math.ceil((y1 - y0) * s);
    const canvas = this.workCanvas('paintCanvas', W, H);
    const g = canvas.getContext('2d');
    g.setTransform(s, 0, 0, s, -x0 * s, -y0 * s);
    look.paint(g);
    const box = opaqueBox(g.getImageData(0, 0, W, H).data, W, H);
    if (!box) return atlas.add(key, null, 0, 0, {});
    // transparent border against bleeding from atlas neighbours; the cut starts and ends on whole multiples of
    // four texels so that minified art samples the same texel phase wherever the opaque pixels begin
    const bx = Math.floor((box.x - 1) / 4) * 4, by = Math.floor((box.y - 1) / 4) * 4;
    const w = Math.ceil((box.x + box.w + 1 - bx) / 4) * 4, h = Math.ceil((box.y + box.h + 1 - by) / 4) * 4;
    const cut = this.workCanvas('cutCanvas', w, h);
    cut.getContext('2d').drawImage(canvas, -bx, -by);
    return atlas.add(key, cut, w, h, { wx: x0 + bx / s, wy: y0 + by / s, ww: w / s, wh: h / s });
  }
}

/** Resolution of the atlas art for the current zoom. */
const rasterScale = (pixelScale) => (pixelScale <= 0.55 ? 0.5 : pixelScale <= 1.45 ? 1 : 2);

/** Smallest rectangle holding every visible pixel of RGBA data, or null. */
function opaqueBox(data, width, height) {
  const px = new Uint32Array(data.buffer, data.byteOffset, width * height);
  const alpha = 0xff000000;
  let top = -1, bottom = -1, left = width, right = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let a = 0;
    while (a < width && !(px[row + a] & alpha)) a++;
    if (a === width) continue;
    let b = width - 1;
    while (!(px[row + b] & alpha)) b--;
    if (top < 0) top = y;
    bottom = y;
    if (a < left) left = a;
    if (b > right) right = b;
  }
  return top < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

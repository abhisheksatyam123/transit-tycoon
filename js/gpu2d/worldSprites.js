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
    this.city = new Map();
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
   * City buildings, one canvas each, redrawn only when their look changes. Adds their front tiles to `front`.
   * @returns {Map<number, {key:string, canvas:any, sig:number, scale:number, rec:any}[]>|null} by front diagonal
   */
  cityBuildings(o) {
    const { state, heights, range } = o;
    if (!state.cityBuildings?.length) return null;
    const pass = prepareCityBuildingBuckets(o.game, heights, range, {
      zoom: o.zoom, utilityOverlay: !!o.overlay.utilityOverlay, nightDarkness: o.emissive,
      reduceMotion: o.reduceMotion, smoke: o.smoke, smokeOn: o.smokeOn,
    });
    if (!pass.count) return null;
    for (const i of pass.extraFront) this.front.add(i);
    const scale = o.pixelScale <= 0.55 ? 0.5 : o.pixelScale <= 1.45 ? 1 : 2;
    const dMin = range.x0 + range.y0, dMax = range.x1 + range.y1;
    const look = scale + ':' + Math.round(o.emissive * 4) + ':' + getSeason();
    const out = new Map();
    const add = (item) => {
      const { ox, oy, meta, b } = item;
      const id = oy * state.map.width + ox;
      // moving parts (cranes, lamps, doors) advance every 8 ticks, staggered over the buildings
      const beat = o.reduceMotion ? 0 : ((state.tick | 0) + id) >> 3;
      const key = look + ':' + meta.stage + ':' + meta.floors + ':' + beat + ':' + (b.powerRatio ?? '') + ':' + (b.bottleneck ?? '');
      let e = this.city.get(id);
      if (!e || e.look !== key || e.b !== b) {
        const elev = heights.tileH ? heights.tileH(ox, oy) : state.map.tiles[id].height;
        const x0 = (ox - oy - meta.h) * HALF_W - 24, x1 = (ox + meta.w - oy) * HALF_W + 24;
        const y0 = (ox + oy) * HALF_H - elev * HEIGHT_STEP - HALF_H - 220;
        const y1 = (ox + oy + meta.w + meta.h) * HALF_H - elev * HEIGHT_STEP + 16;
        const canvas = e?.canvas || document.createElement('canvas');
        canvas.width = Math.ceil((x1 - x0) * scale);
        canvas.height = Math.ceil((y1 - y0) * scale);
        const g = canvas.getContext('2d');
        g.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
        pass.drawItem(g, item);
        e = { look: key, b, canvas, key: 'c:' + id, scale, sig: ((e?.sig || 0) + 1) | 0, rec: { wx: x0, wy: y0, ww: x1 - x0, wh: y1 - y0 } };
        this.city.set(id, e);
      }
      const d = Math.max(dMin, Math.min(dMax, item.frontD));
      let list = out.get(d);
      if (!list) out.set(d, list = []);
      list.push(e);
    };
    for (const list of pass.buckets.values()) for (const it of list) add(it);
    for (const it of pass.foreground) add(it);
    return out;
  }
}

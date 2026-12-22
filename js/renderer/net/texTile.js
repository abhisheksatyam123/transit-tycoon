/**
 * OpenGFX-textured net tiles: for one map tile, every pixel near a smooth road/rail centreline (net/index.js)
 * is sampled from the OpenGFX STRAIGHT road/rail sprite at (cross distance, arc length), i.e. the straight
 * sprite is bent along the Locomotion-style curve. Result: a tile-top sprite (transparent where no ribbon)
 * drawn with drawSloped so it follows the terrain. Ground chunks are cached, so this runs once per chunk build.
 */
import { makeSprite } from '../sprites/canvas.js';
import { TILE_W, TILE_H, HALF_W, HALF_H } from '../core/iso.js';
import { packState } from '../pack/state.js';
import { roadSprite } from '../pack/road.js';
import { getNet } from './index.js';
import { visualLanes, isPavedRoad } from '../../config/transport/roadTypes.js';
import { modernRoads, shadeRoad, roadSurfaceOf } from './roadStyle.js';
import { periodThemeActive } from '../effects/periodTheme.js';
import { U, ribbonItems, drawItems, roadCanvasReady, ROAD_SEAM, ROAD_PAD_X, ROAD_PAD_Y } from '../canvasArt/infrastructure/roadArt.js';
import { railRibbonItems } from '../canvasArt/infrastructure/railArt.js';

let bxBuf = new Float32Array(64);
const BBOX_M = 0.55; // > sqrt(0.27): span bbox margin for paint()
const RAIL_X = 1012; // OpenGFX straight rail along our y (N|S)
const pixCache = new Map();
let tmp = null, tmpCtx = null, img = null;

function spritePixels(id) {
  if (pixCache.has(id)) return pixCache.get(id);
  const pack = packState.pack;
  const s = pack && pack.sprites[id];
  let r = null;
  if (s) {
    const [ai, x, y, w, h] = s;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.drawImage(pack.atlases[ai], x, y, w, h, 0, 0, w, h);
    r = { w, h, d: g.getImageData(0, 0, w, h).data };
  }
  pixCache.set(id, r);
  return r;
}

/** Drop sampled sprites (pack reload). */

/** Whether OpenGFX sprites needed for textured net tiles are available. */
let _netTexReady = false, _netTexPack = undefined;
export function netTexReady() {
  if (packState.pack === _netTexPack) return _netTexReady;
  _netTexPack = packState.pack;
  _netTexReady = !!(packState.pack && spritePixels(RAIL_X) && spritePixels(roadSprite(5, true)) && spritePixels(roadSprite(5, false)));
  return _netTexReady;
}


/** Procedural (non-OpenGFX) straight road/rail sources in the same 64x31 straight-sprite layout. */
const procCache = new Map();
/** Procedural highway strip: full-tile-width dark asphalt with a grass median + dashes. */
function procHwy() {
  if (procCache.has('roadH')) return procCache.get('roadH');
  const w = 64, h = 31, d = new Uint8ClampedArray(w * h * 4);
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const a = (px + 0.5 - w / 2) / (w / 2), b = (py + 0.5 - h / 2) / (h / 2);
    const uu = (a + b) / 2, vv = (b - a) / 2, au = Math.abs(uu);
    const g = (rnd() - 0.5) * 5;
    let c = [62 + g, 65 + g, 70 + g];
    let f = ((vv + 0.5) * 4) % 1; if (f < 0) f += 1;
    if (au < 0.05) c = [88 + g, 140 + g, 52 + g];          // median grass
    else if (au < 0.085) c = [150, 150, 144];                 // median kerb
    else if (au > 0.455 && au < 0.49) c = [236, 236, 228];    // solid outer edge line
    else if (au > 0.2 && au < 0.225 && f < 0.5) c = [236, 236, 228]; // dashed lane divider
    const o = (py * w + px) * 4;
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
  }
  const r = { w, h, d };
  procCache.set('roadH', r);
  return r;
}
function procSprite(kind, paved, hwy, surface = 'asphalt') {
  if (kind === 'road' && hwy) return procHwy();
  const surf = kind === 'road' && surface !== 'asphalt' ? surface : 'asphalt';
  const key = kind + (paved ? 'p' : 'g') + (surf === 'asphalt' ? '' : '.' + surf);
  if (procCache.has(key)) return procCache.get(key);
  const w = 64, h = 31, d = new Uint8ClampedArray(w * h * 4);
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const a = (px + 0.5 - w / 2) / (w / 2), b = (py + 0.5 - h / 2) / (h / 2);
    const uu = (a + b) / 2, vv = (b - a) / 2, au = Math.abs(uu);
    let c = [70, 140, 52];
    const g = (rnd() - 0.5) * 5;
    if (surf === 'dirt') { // packed earth with two wheel ruts, grassy verge
      if (au < 0.25) c = Math.abs(au - 0.0625) < 0.022 ? [104 + g * 0.5, 80 + g * 0.5, 50] : [139 + g * 2, 111 + g * 2, 71 + g * 2];
      else if (au < 0.29) c = [112, 108, 66];
    } else if (surf === 'cobble') { // grey-beige setts with staggered joints
      if (au < 0.25) {
        const row = Math.floor((uu + 0.5) * 8);
        const jv = ((vv + 0.5 + (row & 1 ? 0.0625 : 0)) * 8) % 1, ju = ((uu + 0.5) * 8) % 1;
        const joint = (jv < 0.09 || ju < 0.09 || ju > 0.91);
        c = joint ? [96 + g * 0.5, 92 + g * 0.5, 84] : [140 + g * 2, 134 + g * 2, 122 + g * 2];
      } else if (au < 0.29 && paved) c = [168, 162, 150];
      else if (au < 0.29) c = [112, 108, 66];
    } else if (kind === 'road') {
      let f = ((vv + 0.5) * 4) % 1; if (f < 0) f += 1;
      if (au < 0.25) c = au < 0.022 && f < 0.5 ? [236, 236, 228] : [62 + g, 65 + g, 70 + g];
      else if (au < 0.29) c = [188, 186, 178];
      else if (paved) c = [176 + g, 172 + g, 164 + g];
    } else {
      let f = ((vv + 0.5) * 8) % 1; if (f < 0) f += 1;
      if (au < 0.22) c = [138 + g, 129 + g, 114 + g];
      if (au < 0.17 && f < 0.42) c = [92 + g * 0.5, 70, 50];
      if (au > 0.065 && au < 0.1) c = au < 0.08 ? [214, 214, 214] : [96, 96, 100];
    }
    const o = (py * w + px) * 4;
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
  }
  const r = { w, h, d };
  procCache.set(key, r);
  return r;
}

const isGreen = (r, g, b) => g > r + 12 && g > b + 8;

/** Per-segment data of an edge (built once; edges are immutable): x0,y0,dx,dy,ll,minx,maxx,miny,maxy. */
const segCache = new WeakMap();
function segData(e) {
  let G = segCache.get(e);
  if (G) return G;
  const P = e.pts, n = P.length / 2 - 1;
  G = new Float64Array(Math.max(0, n) * 9);
  for (let k = 0; k < n; k++) {
    const x0 = P[2 * k], y0 = P[2 * k + 1], x1 = P[2 * k + 2], y1 = P[2 * k + 3];
    const dx = x1 - x0, dy = y1 - y0, o = 9 * k;
    G[o] = x0; G[o + 1] = y0; G[o + 2] = dx; G[o + 3] = dy; G[o + 4] = dx * dx + dy * dy || 1e-9;
    G[o + 5] = Math.min(x0, x1); G[o + 6] = Math.max(x0, x1);
    G[o + 7] = Math.min(y0, y1); G[o + 8] = Math.max(y0, y1);
  }
  segCache.set(e, G);
  return G;
}

/**
 * Fill `out` (RGBA, W x H) with the ribbons of one kind touching tile i. Returns true if any pixel was set.
 */
function paint(out, W, H, map, kind, x, y, ogfx) {
  const net = getNet(map, kind);
  const i = y * map.width + x;
  const list = net.byTile[i];
  if (!list) return false;
  const t = map.tiles[i];
  const bits = kind === 'rail' ? (t.tunnel ? 0 : t.rail | 0) : (t.road | 0);
  if (bits && !net.covered[i]) return false; // node tile: keeps its own sprite
  const surf = kind === 'road' ? roadSurfaceOf(t) : 'asphalt'; // this tile's surface (dirt/cobble/asphalt)
  let any = false;
  const ef_ = new Map(); // per-edge paved/hwy flags (constant within one paint call)
  // per-span bounding boxes (tile units): a span whose box is > BBOX_M away from the pixel has every
  // centreline point farther than the 0.27 (squared, ~0.52) cut-off, so skipping it cannot change the result
  const nb = list.length;
  if (bxBuf.length < nb * 4) bxBuf = new Float32Array(nb * 8);
  const bx = bxBuf;
  for (let q = 0; q < nb; q++) {
    const sp = list[q], P = net.edges[sp.e].pts;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let k = sp.i0; k <= sp.i1; k++) {
      const px = P[2 * k], py = P[2 * k + 1];
      if (px < x0) x0 = px; if (px > x1) x1 = px;
      if (py < y0) y0 = py; if (py > y1) y1 = py;
    }
    bx[4 * q] = x0 - BBOX_M; bx[4 * q + 1] = x1 + BBOX_M; bx[4 * q + 2] = y0 - BBOX_M; bx[4 * q + 3] = y1 + BBOX_M;
  }
  const modern = modernRoads();
  const aa = 1.2 / W; // one output pixel in tile units (anti-aliasing width)
  for (let py = 0; py < H; py++) {
    const b = (py + 0.5 - H / 2) / (H / 2);
    for (let px = 0; px < W; px++) {
      const a = (px + 0.5 - W / 2) / (W / 2);
      if (Math.abs(a) + Math.abs(b) > 1) continue;
      const u = x + (a + b) / 2, v = y + (b - a) / 2;
      // nearest centreline point over the spans
      let best = 1e9, bd = 0, bt = 0, be = null;
      for (let q = 0; q < nb; q++) {
        if (u < bx[4 * q] || u > bx[4 * q + 1] || v < bx[4 * q + 2] || v > bx[4 * q + 3]) continue;
        const sp = list[q];
        const e = net.edges[sp.e], L = e.len, G = segData(e);
        for (let k = sp.i0; k < sp.i1; k++) {
          const o = 9 * k;
          // skip a segment whose box is clearly farther than the current best: its nearest point cannot
          // update best (the margin keeps this exact against rounding), so the result is unchanged
          const gx = u < G[o + 5] ? G[o + 5] - u : u > G[o + 6] ? u - G[o + 6] : 0;
          const gy = v < G[o + 7] ? G[o + 7] - v : v > G[o + 8] ? v - G[o + 8] : 0;
          if (gx * gx + gy * gy > best * (1 + 1e-9) + 1e-12) continue;
          const x0 = G[o], y0 = G[o + 1], dx = G[o + 2], dy = G[o + 3], ll = G[o + 4];
          let s = ((u - x0) * dx + (v - y0) * dy) / ll;
          s = s < 0 ? 0 : s > 1 ? 1 : s;
          const qx = x0 + dx * s - u, qy = y0 + dy * s - v;
          const dist = qx * qx + qy * qy;
          if (dist < best) {
            best = dist; be = e;
            const sl = Math.sqrt(ll);
            bd = ((u - x0) * dy - (v - y0) * dx) / sl; // signed cross distance
            bt = L[k] + s * sl;
          }
        }
      }
      if (!be || best > 0.27) continue; // |d| > ~0.52
      let ef = ef_.get(be);
      if (ef === undefined) { ef = (kind === 'road' ? (isPaved(map, be) ? 1 : 0) | (isHwy(map, be) ? 2 : 0) | (edgeLanes(map, be) << 2) : 0); ef_.set(be, ef); }
      const paved = kind === 'road' && (ef & 1) !== 0;
      const hwy = kind === 'road' && (ef & 2) !== 0;
      const lanes = ef >> 2;
      if (kind === 'road' && modern) {
        const o = (py * W + px) * 4;
        const onWaterM = map.tiles[i].terrain === 'water';
        const adm = Math.abs(bd);
        if (onWaterM) { // bridge deck: plain carriageway between dark parapets, water beyond
          if (adm > 0.4) continue;
          if (adm > 0.32) { const sh = adm > 0.37 ? 52 : 92; out[o] = sh; out[o + 1] = sh; out[o + 2] = sh + 4; out[o + 3] = 255; any = true; continue; }
          const painted = shadeRoad(out, o, bd, bt, { paved: false, cls: be.cls | 0, hwy, lanes, aa, px, py, surface: surf });
          if (!painted) { out[o] = 96; out[o + 1] = 90; out[o + 2] = 84; out[o + 3] = 255; }
          any = true;
          continue;
        }
        if (shadeRoad(out, o, bd, bt, { paved, cls: be.cls | 0, hwy, lanes, aa, px, py, surface: surf })) any = true;
        continue;
      }
      // highway tiles sample the procedural highway strip even in OpenGFX mode (no matching pack sprite)
  const src = hwy ? procHwy()
    : (ogfx && surf === 'asphalt' ? spritePixels(kind === 'rail' ? RAIL_X : roadSprite(5, paved)) : procSprite(kind, paved, false, surf));
      if (!src) continue;
      let d = bd;
      const ad = Math.abs(d);
      const onWater = map.tiles[i].terrain === 'water';
      if (onWater && kind === 'road' && !hwy && periodThemeActive()) {
        // Medieval timber crossing: handrail with posts, edge beams, cross planking (T20b); other modes unchanged
        if (ad > 0.4) continue;
        const o = (py * W + px) * 4;
        let tq = bt % 0.25; if (tq < 0) tq += 0.25;
        let c;
        if (ad > 0.37) c = tq < 0.05 ? [150, 112, 70] : [58, 40, 24]; // rail posts on a dark rail
        else if (ad > 0.31) c = [104, 72, 42]; // edge beam
        else { let tp = bt % 0.125; if (tp < 0) tp += 0.125; c = tp < 0.012 ? [70, 48, 28] : (Math.floor(bt / 0.125) & 1 ? [150, 112, 72] : [136, 100, 62]); }
        out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255; any = true;
        continue;
      }
      if (onWater) { // bridge deck: road/track surface + dark parapets, water beyond
        if (ad > 0.4) continue;
        if (ad > 0.32) {
          const o = (py * W + px) * 4, sh = ad > 0.37 ? 52 : 92;
          out[o] = sh; out[o + 1] = sh; out[o + 2] = sh + 4; out[o + 3] = 255; any = true;
          continue;
        }
      }
      if (kind === 'road' && hwy && ad > 0.52 && !onWater) { any = true; continue; }
      // local-road centre dashes are kept mid-tile only: near tile corners they wrapped into rings
      if (kind === 'road' && !hwy && surf === 'asphalt' && ad < 0.03) {
        let tq = bt % 1; if (tq < 0) tq += 1;
        if (tq < 0.2 || tq > 0.8) {
          const o = (py * W + px) * 4;
          out[o] = 62; out[o + 1] = 65; out[o + 2] = 70; out[o + 3] = 255; any = true;
          continue;
        }
      }
      if (kind === 'road' && paved && !hwy) {
        if (ad > 0.5) continue;
        if (ad > 0.3) { const q = (ad - 0.3) % 0.28; d = Math.sign(d) * (0.3 + (q < 0.14 ? q : 0.28 - q)); }
      } else if (ad > 0.45 && !hwy) continue;
      let tv = bt % 1; if (tv < 0) tv += 1;
      const uu = d, vv = tv - 0.5;
      const sx = Math.round((uu - vv) * (src.w / 2) + src.w / 2 - 0.5);
      const sy = Math.round((uu + vv) * (src.h / 2) + src.h / 2 - 0.5);
      const si = (Math.max(0, Math.min(src.h - 1, sy)) * src.w + Math.max(0, Math.min(src.w - 1, sx))) * 4;
      const r = src.d[si], g = src.d[si + 1], bb = src.d[si + 2], al = src.d[si + 3];
      if (!al) continue;
      if (isGreen(r, g, bb)) { // grass verge / outside: terrain shows through (bridge: deck colour)
        if (!onWater) continue;
        const o = (py * W + px) * 4;
        out[o] = 96; out[o + 1] = 90; out[o + 2] = 84; out[o + 3] = 255; any = true;
        continue;
      }
      const o = (py * W + px) * 4;
      out[o] = r; out[o + 1] = g; out[o + 2] = bb; out[o + 3] = 255;
      any = true;
    }
  }
  return any;
}

/**
 * True when the edge overlays a highway tile (tile.highway on + road).
 */
function isHwy(map, e) {
  const ti = e.tiles.length ? e.tiles[0] : e.a;
  const t = ti >= 0 ? map.tiles[ti] : null;
  return !!t && t.highway === 1 && !!t.road;
}

function isPaved(map, e) {
  const ti = e.tiles.length ? e.tiles[0] : e.a;
  return isPavedRoad(ti >= 0 ? map.tiles[ti] : null);
}

/** Visual lane count (config/transport/roadTypes.js) of the edge's first tile: the width the edge's ribbon is drawn at. */
function edgeLanes(map, e) {
  const ti = e.tiles.length ? e.tiles[0] : e.a;
  return ti >= 0 ? visualLanes(map.tiles[ti]) : 0;
}

/**
 * Textured tile-top sprite for tile (x,y) (road then rail), or null when nothing to draw.
 * @returns {any|null} sprite for drawSloped
 */
/**
 * Memo of netTileSprite results (W7d). Chunks are rebuilt on zoom / lowRes / invalidate and the same tile
 * was painted up to 3x in the first 10 s on large maps. Keyed on the road+rail net objects: invalidateNet()
 * (called by every ground invalidation) replaces them, which drops the memo. Holds the sprite itself.
 */
const memo = new WeakMap(); // road net -> { rail: railNet, m: Map<key, {sig, s}> }

export function netTileSprite(map, x, y, ogfx = true) {
  const rn = getNet(map, 'road'), gn = getNet(map, 'rail');
  let mm = memo.get(rn);
  if (!mm || mm.rail !== gn) { mm = { rail: gn, m: new Map() }; memo.set(rn, mm); }
  const key = ((y * map.width + x) * 2 + (ogfx ? 1 : 0)) * 2 + (modernRoads() ? 1 : 0);
  const pt = periodThemeActive();
  // tile fields paint() reads directly; they can change without a net rebuild (owner, terrain from sim)
  const t = map.tiles[y * map.width + x];
  let sig = (t.road | 0) + ',' + (t.rail | 0) + ',' + (t.tunnel | 0) + ',' + t.terrain + ',' + (t.roadLanes | 0) + ',' + roadSurfaceOf(t) + (pt ? ',pt' : '');
  // isPaved/isHwy read the attributes of the edge's first tile: every edge listed for this tile
  for (const kind of ['road', 'rail']) {
    const list = getNet(map, kind).byTile[y * map.width + x];
    if (!list) continue;
    for (const sp of list) {
      const e = getNet(map, kind).edges[sp.e];
      const ti = e.tiles.length ? e.tiles[0] : e.a;
      const et = ti >= 0 ? map.tiles[ti] : null;
      sig += '|' + ti + ':' + (et ? (et.avenue | 0) + ',' + (et.highway | 0) + ',' + (et.road | 0) + ',' + et.owner + ',' + (et.roadType || '') + ',' + (et.roadLanes | 0) + ',' + visualLanes(et) : '-');
    }
  }
  const hit = mm.m.get(key);
  if (hit && hit.sig === sig) return hit.s;
  const s = netTileSprite0(map, x, y, ogfx);
  mm.m.set(key, { sig, s });
  return s;
}

function netTileSprite0(map, x, y, ogfx) {
  const i = y * map.width + x;
  if (!getNet(map, 'road').byTile[i] && !getNet(map, 'rail').byTile[i]) return null;
  // modern roads paint at the sprite canvas resolution (SPRITE_SCALE 2): crisp, no nearest upscaling
  const modern = modernRoads();
  const W = modern ? 128 : 64, H = modern ? 64 : 32;
  if (!tmp || tmp.width !== W) { tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H; tmpCtx = tmp.getContext('2d'); img = tmpCtx.createImageData(W, H); }
  img.data.fill(0);
  // modern roads + vector rail: SVG-authored vector ribbons (roadArt.js + railArt.js)
  if (modern && roadCanvasReady()) {
    const onWater = map.tiles[i].terrain === 'water';
    const roadScene = svgRoadScene(map, x, y, onWater);
    const railScene = svgRailScene(map, x, y, onWater);
    if (roadScene && railScene) {
      return svgSpriteFor({ items: [...roadScene.items, ...railScene.items], key: roadScene.key + '||' + railScene.key });
    }
    if (roadScene) return svgSpriteFor(roadScene);
    if (railScene) return svgSpriteFor(railScene);
    const b = paint(img.data, W, H, map, 'rail', x, y, ogfx);
    if (!b) return null;
    tmpCtx.putImageData(img, 0, 0);
    const sp = makeSprite(TILE_W + 2 * ROAD_PAD_X, TILE_H + 2 * ROAD_PAD_Y, HALF_W + ROAD_PAD_X, HALF_H + ROAD_PAD_Y, (ctx) => {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tmp, -TILE_W / 2, -TILE_H / 2, TILE_W, TILE_H);
    });
    return sp;
  }
  const a = paint(img.data, W, H, map, 'road', x, y, ogfx);
  const b = paint(img.data, W, H, map, 'rail', x, y, ogfx);
  if (!a && !b) return null;
  tmpCtx.putImageData(img, 0, 0);
  const sp = makeSprite(TILE_W, TILE_H, TILE_W / 2, TILE_H / 2, (ctx) => {
    ctx.imageSmoothingEnabled = modern;
    ctx.drawImage(tmp, -TILE_W / 2, -TILE_H / 2, TILE_W, TILE_H);
  });
  sp.pixel = !modern; // classic: nearest-scaled content; skip mip generation in blit/drawSloped
  return sp;
}

/** Shared SVG ribbon sprites by scene key (straight runs reuse one sprite). Bounded LRU with canvas disposal. */
const svgSprites = new Map();
export const SVG_SPRITES_MAX = 2048;

function disposeTexSprite(sp) {
  if (!sp) return;
  if (sp.canvas) { sp.canvas.width = 0; sp.canvas.height = 0; }
  if (sp.low) { sp.low.width = 0; sp.low.height = 0; }
}

export function clearTexTileSprites() {
  for (const sp of svgSprites.values()) disposeTexSprite(sp);
  svgSprites.clear();
}

function svgSpriteFor(scene) {
  if (svgSprites.has(scene.key)) {
    const hit = svgSprites.get(scene.key);
    svgSprites.delete(scene.key);
    svgSprites.set(scene.key, hit);
    return hit;
  }
  while (svgSprites.size >= SVG_SPRITES_MAX) {
    const oldestKey = svgSprites.keys().next().value;
    const oldest = svgSprites.get(oldestKey);
    svgSprites.delete(oldestKey);
    disposeTexSprite(oldest);
  }
  const sp = makeSprite(TILE_W + 2 * ROAD_PAD_X, TILE_H + 2 * ROAD_PAD_Y, HALF_W + ROAD_PAD_X, HALF_H + ROAD_PAD_Y, (ctx) => drawItems(ctx, scene.items));
  sp.seam = ROAD_SEAM;
  svgSprites.set(scene.key, sp);
  return sp;
}

// canonical straight-line extent beyond the tile (SVG units). It must exceed the widest ribbon half width
// (0.55 tile incl. bridge parapets): a diagonal line cut closer ends in a butt cap whose corner leaves
// wedge-shaped gaps in the neighbouring tile corners (visible on 4+ lane staircase diagonals)
const BOX = Math.ceil(0.6 * U);
/** Road mask bits N=1,E=2,S=4,W=8 -> unit arm vectors (tile space). */
const ARMS = [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]];
/** f1: quantise SVG path numbers to 0.1 units (same as roadSvg.polyD). */
const f1 = (v) => (Math.round(v * 10) / 10).toString();

/**
 * Straight polylines are re-cut to the canonical box [-BOX, U+BOX]^2 so every straight tile of a run gets
 * the same path data (and shares a sprite); t0 shifts by the cut so dashes stay continuous.
 */
function canonical(p, t0) {
  const n = p.length >> 1;
  const x0 = p[0], y0 = p[1], x1 = p[2 * n - 2], y1 = p[2 * n - 1];
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
  if (L < 1) return { p, t0 };
  for (let k = 1; k < n - 1; k++) {
    if (Math.abs((p[2 * k] - x0) * dy - (p[2 * k + 1] - y0) * dx) / L > 0.15) return { p, t0 };
  }
  const ux = dx / L, uy = dy / L;
  let s0 = -Infinity, s1 = Infinity;
  for (const [o, u] of [[x0, ux], [y0, uy]]) {
    if (Math.abs(u) < 1e-6) { if (o < -BOX || o > U + BOX) return { p, t0 }; continue; }
    let a = (-BOX - o) / u, b = (U + BOX - o) / u;
    if (a > b) { const tt = a; a = b; b = tt; }
    s0 = Math.max(s0, a); s1 = Math.min(s1, b);
  }
  // only when the polyline crosses the whole box (otherwise it ends inside: keep its real end)
  if (!(s0 > 0 && s1 < L)) return { p, t0 };
  return { p: [x0 + ux * s0, y0 + uy * s0, x0 + ux * s1, y0 + uy * s1], t0: t0 + s0 / U };
}

/**
 * SVG road scene of a net tile: tile-local polylines of every road span touching it, grouped by style.
 * @returns {{items:object[], key:string}|null}
 */
function svgRoadScene(map, x, y, bridge) {
  const net = getNet(map, 'road');
  const i = y * map.width + x;
  const list = net.byTile[i];
  if (!list) return null;
  const t = map.tiles[i];
  if ((t.road | 0) && !net.covered[i]) return null; // node tile: drawn by layers/transport.js
  const groups = new Map();
  for (const sp of list) {
    const e = net.edges[sp.e];
    const style = { paved: isPaved(map, e), cls: e.cls | 0, hwy: isHwy(map, e), lanes: edgeLanes(map, e), bridge };
    const sk = (bridge ? 'b' : '') + (style.hwy ? 'h' : style.paved ? 'p' : 'r') + style.cls + 'l' + style.lanes;
    const np = e.pts.length >> 1;
    // extend the span by ~0.75 tile of arc each way: strokes end in butt caps, so a span cut at the tile's
    // index range left short square-ended bars and gaps where a wide ribbon passes near a tile corner
    const i0 = Math.max(0, sp.i0 - 6), i1 = Math.min(np - 1, sp.i1 + 6);
    const P = e.pts, raw = [];
    for (let k = i0; k <= i1; k++) raw.push((P[2 * k] - x + 0.5) * U, (P[2 * k + 1] - y + 0.5) * U);
    if (raw.length < 4) continue;
    let g = groups.get(sk);
    if (!g) { g = { style, polys: [] }; groups.set(sk, g); }
    const q = canonical(raw, e.len[i0]);
    // the span reaches a free dead end of the edge: round the ribbon's end there (the far end is clipped away)
    if ((e.freeA && i0 === 0) || (e.freeB && i1 === np - 1)) q.round = true;
    g.polys.push(q);
  }
  if (!groups.size) return null;
  const items = [];
  // bridge abutments: where a road bridge deck meets a land road (either side of the shoreline), cap the
  // deck with a stone block across the carriageway; without it the parapets end in mid-air at the shore
  if (t.road) {
    const c = U / 2, s0 = 0.40, s1 = 0.50, hw = 0.57;
    for (const [bit, ax, ay] of ARMS) {
      if (!(t.road & bit)) continue;
      const nx = x + ax, ny = y + ay;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      const nt = map.tiles[ny * map.width + nx];
      if (!nt.road) continue;
      // only the deck side carries the abutment: the land tile's own road overhang would cover half of it
      if (!bridge || nt.terrain === 'water') continue;
      const ux = -ay, uy = ax; // perpendicular
      const P = (s, w) => [(c + ax * s * U + ux * w * U), (c + ay * s * U + uy * w * U)];
      const q = [P(s0, -hw), P(s0, hw), P(s1, hw), P(s1, -hw)];
      items.push({ d: 'M' + q.map((p) => f1(p[0]) + ' ' + f1(p[1])).join('L') + 'Z', fill: '#6b675f' });
      // Ashlar stone joint lines (mortar courses + staggered block joints)
      let joints = '';
      for (const sm of [0.435, 0.47]) {
        const j0 = P(sm, -hw * 0.96), j1 = P(sm, hw * 0.96);
        joints += 'M' + f1(j0[0]) + ' ' + f1(j0[1]) + 'L' + f1(j1[0]) + ' ' + f1(j1[1]);
      }
      for (const wm of [-0.36, -0.12, 0.12, 0.36]) {
        const j0 = P(s0 + 0.01, wm * hw), j1 = P(s1 - 0.01, wm * hw);
        joints += 'M' + f1(j0[0]) + ' ' + f1(j0[1]) + 'L' + f1(j1[0]) + ' ' + f1(j1[1]);
      }
      items.push({ d: joints, stroke: '#4a4640', w: 1.0, cap: 'butt' });
      const sEdge0 = P(s0 + 0.008, -hw * 0.92), sEdge1 = P(s0 + 0.008, hw * 0.92);
      items.push({ d: 'M' + f1(sEdge0[0]) + ' ' + f1(sEdge0[1]) + 'L' + f1(sEdge1[0]) + ' ' + f1(sEdge1[1]), stroke: '#44403a', w: 1.4, cap: 'butt' });
      const h1 = P(0.455, -hw * 0.90), h2 = P(0.455, hw * 0.90);
      items.push({ d: 'M' + f1(h1[0]) + ' ' + f1(h1[1]) + 'L' + f1(h2[0]) + ' ' + f1(h2[1]), stroke: '#b9b3a7', w: 2.2, cap: 'butt' });
    }
  }
  let key = '';
  for (const [sk, g] of groups) {
    const it = ribbonItems(g.polys, g.style);
    for (const q of it) items.push(q);
    key += sk + ':';
    for (const q of it) if (q.dash || q === it[0]) key += q.d + '|' + (q.off || 0) + (q.cap === 'round' ? 'r' : '') + ';';
  }
  return { items, key };
}

/**
 * SVG rail scene of a net tile: tile-local polylines of every rail span touching it.
 * @returns {{items:object[], key:string}|null}
 */
export function svgRailScene(map, x, y, bridge) {
  const net = getNet(map, 'rail');
  const i = y * map.width + x;
  const list = net.byTile[i];
  if (!list) return null;
  const t = map.tiles[i];
  const bits = t.tunnel ? 0 : (t.rail | 0);
  if (bits && !net.covered[i]) return null;
  const polys = [];
  let concrete = false;
  for (const sp of list) {
    const e = net.edges[sp.e];
    if (e.trk) concrete = true;
    const np = e.pts.length >> 1;
    const i0 = Math.max(0, sp.i0 - 6), i1 = Math.min(np - 1, sp.i1 + 6);
    const P = e.pts, raw = [];
    for (let k = i0; k <= i1; k++) raw.push((P[2 * k] - x + 0.5) * U, (P[2 * k + 1] - y + 0.5) * U);
    if (raw.length < 4) continue;
    const q = canonical(raw, e.len[i0]);
    if ((e.freeA && i0 === 0) || (e.freeB && i1 === np - 1)) q.round = true;
    polys.push(q);
  }
  if (!polys.length) return null;
  const items = [];
  if (t.rail && bridge) {
    const c = U / 2, s0 = 0.40, s1 = 0.50, hw = 0.30;
    for (const [bit, ax, ay] of ARMS) {
      if (!(t.rail & bit)) continue;
      const nx = x + ax, ny = y + ay;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      const nt = map.tiles[ny * map.width + nx];
      if (!nt.rail || nt.terrain === 'water') continue;
      const ux = -ay, uy = ax;
      const P = (s, w) => [(c + ax * s * U + ux * w * U), (c + ay * s * U + uy * w * U)];
      const q = [P(s0, -hw), P(s0, hw), P(s1, hw), P(s1, -hw)];
      items.push({ d: 'M' + q.map((p) => f1(p[0]) + ' ' + f1(p[1])).join('L') + 'Z', fill: '#6b675f' });
      const j0 = P(0.45, -hw * 0.94), j1 = P(0.45, hw * 0.94);
      items.push({ d: 'M' + f1(j0[0]) + ' ' + f1(j0[1]) + 'L' + f1(j1[0]) + ' ' + f1(j1[1]), stroke: '#b9b3a7', w: 2.0, cap: 'butt' });
    }
  }
  const railIt = railRibbonItems(polys, { bridge, concrete });
  for (const q of railIt) items.push(q);
  let key = 'rail:' + (bridge ? 'b' : 'l') + (concrete ? 'c' : 't') + ':';
  for (const q of railIt) {
    if (q.role === 'sleeper' || q.role === 'ballast' || q.role === 'deck') key += q.d + '|' + (q.off || 0) + ';';
  }
  return { items, key };
}

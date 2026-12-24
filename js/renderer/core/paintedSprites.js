/**
 * Painted-art drop-in sprite pipeline for civilization buildings and units.
 *
 * Loads `assets/sprites/buildings/manifest.json` exactly once (fetch failures are ignored),
 * preloads every referenced image with `new Image()`, and exposes:
 *   - `getPaintedBuilding(typeId, eraIndex)` -> ready image entry or null
 *   - `getPaintedUnit(typeId)`              -> ready image entry or null
 *
 * Lookups never block and never throw. If no ready painted entry exists, callers
 * fall through to the existing procedural Canvas2D art unchanged.
 *
 * Manifest format:
 * {
 *   "buildings": {
 *     "<typeId>": {
 *       "src": "assets/sprites/buildings/x.png",
 *       "anchorX": 0.5, "anchorY": 0.85, "scale": 1.0,
 *       "eras": { "<eraIndex>": "assets/sprites/buildings/x-era.png" }
 *     }
 *   },
 *   "units": {
 *     "<typeId>": {
 *       "src": "assets/sprites/buildings/y.png",
 *       "anchorX": 0.5, "anchorY": 0.95, "scale": 1.0,
 *       "frames": 1, "flipForFacing": true
 *     }
 *   }
 * }
 */

import { packedEarthStamp } from './packedEarth.js';

const MANIFEST_URL = 'assets/sprites/buildings/manifest.json';

const state = {
  started: false,
  loaded: false,
  manifest: { buildings: {}, units: {} },
  /** @type {Map<string, HTMLImageElement>} */
  buildingImages: new Map(),
  /** @type {Map<string, HTMLImageElement>} */
  unitImages: new Map(),
};

const manifestWaiters = new Set();

function isObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function finiteOr(v, fallback) {
  return Number.isFinite(v) ? v : fallback;
}

function isImageReady(img) {
  return Boolean(img) && img.complete === true && img.naturalWidth > 0 && img.naturalHeight > 0;
}

function preload(map, key, src) {
  if (typeof src !== 'string' || src.length === 0) return;
  const existing = map.get(key);
  if (existing) {
    if (existing.__paintedSrc === src) return;
  }
  if (typeof Image !== 'function') return;
  try {
    const img = new Image();
    img.__paintedSrc = src;
    img.decoding = 'async';
    img.src = src;
    map.set(key, img);
  } catch {
    // ignore image construction failures
  }
}

function preloadEntry(map, typeId, entry) {
  if (!isObject(entry)) return;
  const baseKey = `${typeId}|${typeof entry.src === 'string' ? entry.src : ''}`;
  if (typeof entry.src === 'string' && entry.src.length > 0) {
    preload(map, baseKey, entry.src);
  }
  if (isObject(entry.eras)) {
    for (const eraKey of Object.keys(entry.eras)) {
      const src = entry.eras[eraKey];
      if (typeof src === 'string' && src.length > 0) {
        preload(map, `${typeId}|${src}`, src);
      }
    }
  }
  if (isObject(entry.sheets)) {
    for (const kind of Object.keys(entry.sheets)) {
      const sheet = entry.sheets[kind];
      if (isObject(sheet) && typeof sheet.src === 'string' && sheet.src.length > 0) {
        preload(map, `${typeId}|${sheet.src}`, sheet.src);
      }
    }
  }
}

function loadManifestOnce() {
  if (state.started) return;
  state.started = true;
  if (typeof fetch !== 'function') return;
  try {
    const p = fetch(MANIFEST_URL, { cache: 'no-cache' });
    if (!p || typeof p.then !== 'function') return;
    p.then((res) => {
      if (!res || !res.ok) return null;
      return res.json();
    })
      .then((data) => {
        if (!isObject(data)) return;
        // W8: code-registered static sprites (registerStaticSprite) survive the manifest load and win over it.
        state.manifest = {
          buildings: { ...(isObject(data.buildings) ? data.buildings : {}), ...registered.buildings },
          units: { ...(isObject(data.units) ? data.units : {}), ...registered.units },
        };
        for (const typeId of Object.keys(state.manifest.buildings)) {
          preloadEntry(state.buildingImages, typeId, state.manifest.buildings[typeId]);
        }
        for (const typeId of Object.keys(state.manifest.units)) {
          preloadEntry(state.unitImages, typeId, state.manifest.units[typeId]);
        }
        state.loaded = true;
        for (const cb of [...manifestWaiters]) { try { cb(); } catch { /* ignore */ } manifestWaiters.delete(cb); }
      })
      .catch(() => {
        // fetch/parse failures are ignored; game keeps procedural art
      });
  } catch {
    // ignore synchronous fetch failures
  }
}

/** Sprite files accepted by the painted pipeline: any raster/vector format the browser can decode into an <img>. */
export const PAINTED_IMAGE_EXTENSIONS = Object.freeze(['png', 'webp', 'svg', 'jpg', 'jpeg', 'avif', 'gif']);

/** @param {string} url @returns {string} lower-case extension without dot ('' when none; query/hash ignored; data: URLs use the mime subtype) */
export function paintedImageExtension(url) {
  if (typeof url !== 'string') return '';
  const d = /^data:image\/([a-z0-9.+-]+)/i.exec(url);
  if (d) return d[1].toLowerCase().replace('svg+xml', 'svg');
  const m = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(url);
  return m ? m[1].toLowerCase() : '';
}

/** Code-registered static sprites, merged over the JSON manifest. */
const registered = { buildings: {}, units: {} };

/**
 * One-line drop-in for a static isometric PNG / WebP / SVG sprite (any aspect ratio: draw size comes from the image's
 * natural size). `category` 'units' registers a unit; every other category ('buildings', 'trees', 'landmarks', ...) is
 * served by getPaintedBuilding(key, era). opts: { anchorX=0.5, anchorY=0.85, scale=1, eras?: {eraIndex: url} }.
 * @param {string} category @param {string} key @param {string} url
 * @param {{anchorX?:number, anchorY?:number, scale?:number, eras?:Record<string,string>}} [opts]
 * @returns {boolean} true when registered
 */
export function registerStaticSprite(category, key, url, opts = {}) {
  if (typeof key !== 'string' || !key || typeof url !== 'string' || !url) return false;
  const cat = category === 'units' ? 'units' : 'buildings';
  const entry = { src: url };
  if (Number.isFinite(opts.anchorX)) entry.anchorX = opts.anchorX;
  if (Number.isFinite(opts.anchorY)) entry.anchorY = opts.anchorY;
  if (Number.isFinite(opts.scale) && opts.scale > 0) entry.scale = opts.scale;
  if (isObject(opts.eras)) entry.eras = { ...opts.eras };
  registered[cat][key] = entry;
  state.manifest[cat][key] = entry;
  preloadEntry(cat === 'units' ? state.unitImages : state.buildingImages, key, entry);
  state.loaded = true;
  return true;
}

// Kick off loading as soon as the module is imported.
loadManifestOnce();

/** Highest era at which a type's painted art may be shown; later eras use procedural models. */
export const PAINTED_MAX_ERA = Object.freeze({ civic_center: 3 });

/**
 * Return a ready painted entry for a building type (optionally era-specific), or null.
 *
 * @param {string} typeId
 * @param {number} [eraIndex=0]
 * @returns {{ img: HTMLImageElement, src: string, anchorX: number, anchorY: number, scale: number, typeId: string, eraIndex: number } | null}
 */
export function getPaintedBuilding(typeId, eraIndex = 0) {
  try {
    if (typeof typeId !== 'string' || typeId.length === 0) return null;
    if (!state.loaded) return null;
    const entry = state.manifest.buildings[typeId];
    if (!isObject(entry)) return null;
    const era = finiteOr(Number(eraIndex), 0);
    // Beyond the last intentionally shared painted variant, fall through to the
    // procedural era model (e.g. Era IV+ Town Center, not a Medieval castle).
    const cap = PAINTED_MAX_ERA[typeId];
    if (cap !== undefined && Math.round(era) > cap) return null;
    const eraKey = String(Math.round(era));
    let src = entry.src;
    let variantKey = null;
    if (isObject(entry.eras)) {
      // Never revert an upgraded building to its Stone Age base when this era has no variant.
      for (let idx = Math.min(7, Number(eraKey)); idx >= 0; idx--) {
        const candidate = entry.eras[idx];
        if (typeof candidate === 'string' && candidate) { src = candidate; variantKey = String(idx); break; }
      }
    }
    if (typeof src !== 'string' || src.length === 0) return null;
    const img = state.buildingImages.get(typeId + '|' + src);
    if (!isImageReady(img)) return null;
    // Optional per-era framing override (manifest `eraFraming`): a redrawn
    // variant with a different canvas size centres/scales itself without
    // changing the later-era images that share this type. Default is the
    // entry's single anchorX/anchorY/scale.
    const framing = variantKey !== null && isObject(entry.eraFraming) && isObject(entry.eraFraming[variantKey])
      ? entry.eraFraming[variantKey]
      : null;
    const anchorX = framing && Number.isFinite(Number(framing.anchorX))
      ? Number(framing.anchorX)
      : finiteOr(Number(entry.anchorX), 0.5);
    const anchorY = framing && Number.isFinite(Number(framing.anchorY))
      ? Number(framing.anchorY)
      : finiteOr(Number(entry.anchorY), 0.85);
    const scale = framing && Number.isFinite(Number(framing.scale)) && Number(framing.scale) > 0
      ? Number(framing.scale)
      : (Number.isFinite(entry.scale) && entry.scale > 0 ? Number(entry.scale) : 1);
    return {
      img,
      src,
      typeId,
      eraIndex: era,
      anchorX,
      anchorY,
      scale,
    };
  } catch {
    return null;
  }
}

/**
 * Manifest src for a building (HUD thumbnails): highest era variant <= requested,
 * else the lowest available variant, else the base src. Returns null before the
 * manifest loads or beyond PAINTED_MAX_ERA. Unlike getPaintedBuilding this does
 * not require the decoded image to be ready — the <img> loads it itself.
 */
export function getPaintedBuildingSrc(typeId, eraIndex = 0) {
  try {
    if (typeof typeId !== 'string' || !typeId || !state.loaded) return null;
    const entry = state.manifest.buildings[typeId];
    if (!isObject(entry)) return null;
    const era = Math.round(finiteOr(Number(eraIndex), 0));
    const cap = PAINTED_MAX_ERA[typeId];
    if (cap !== undefined && era > cap) return null;
    if (era > 3) return null;
    const eraRec = isObject(entry.eras) ? entry.eras : null;
    let src = null;
    if (eraRec) {
      const keys = Object.keys(eraRec).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
      for (const k of keys) if (k <= era) src = eraRec[k];
      if (!src && keys.length) src = eraRec[keys[0]];
    }
    if (typeof src !== 'string' || !src) src = typeof entry.src === 'string' ? entry.src : null;
    return src;
  } catch { return null; }
}

/** Call cb once the building manifest has loaded (immediately if already loaded). */
export function onPaintedManifestLoaded(cb) {
  if (typeof cb !== 'function') return () => {};
  if (state.loaded) { cb(); return () => {}; }
  manifestWaiters.add(cb);
  return () => manifestWaiters.delete(cb);
}

/**
 * Normalize a ready sheet image + manifest sheet descriptor into draw-ready fields.
 * Canonical layout: `directions` rows in direction-index order (0 N, 1 NE, ... 7 NW),
 * `frames` columns per row, every cell `cellW x cellH`; `pivotX/pivotY` is the feet contact.
 */
function makeSheetEntry(typeId, kind, sheet, img) {
  const w = Number(img.naturalWidth) || 0;
  const h = Number(img.naturalHeight) || 0;
  const src = typeof sheet.src === 'string' ? sheet.src : '';
  const directions = Number.isFinite(sheet.directions) ? Math.max(1, Math.floor(sheet.directions)) : 8;
  const frames = Number.isFinite(sheet.frames) ? Math.max(1, Math.floor(sheet.frames)) : 1;
  const cellW = Number.isFinite(sheet.cellW) && sheet.cellW > 0 ? Number(sheet.cellW) : Math.max(1, w / frames);
  const cellH = Number.isFinite(sheet.cellH) && sheet.cellH > 0 ? Number(sheet.cellH) : Math.max(1, h / directions);
  return {
    kind,
    img,
    src,
    typeId,
    cellW,
    cellH,
    pivotX: finiteOr(Number(sheet.pivotX), cellW * 0.5),
    pivotY: finiteOr(Number(sheet.pivotY), cellH * 0.9),
    directions,
    frames,
    fps: Number.isFinite(sheet.fps) && sheet.fps > 0 ? Number(sheet.fps) : 12,
    strideTiles: Number.isFinite(sheet.strideTiles) && sheet.strideTiles > 0 ? Number(sheet.strideTiles) : 1.1,
  };
}

/**
 * Return a ready painted entry for a unit type, or null.
 *
 * Supports both the legacy single-image / horizontal-strip format (`src`, `frames`)
 * and the directional sheet format (`sheets: { walk, idle, work }`).
 *
 * @param {string} typeId
 * @returns {{
 *   img: HTMLImageElement,
 *   src: string,
 *   anchorX: number,
 *   anchorY: number,
 *   scale: number,
 *   frames: number,
 *   flipForFacing: boolean,
 *   typeId: string,
 *   sheets: Record<string, { kind: string, img: HTMLImageElement, src: string, typeId: string, cellW: number, cellH: number, pivotX: number, pivotY: number, directions: number, frames: number, fps: number, strideTiles: number }>
 * } | null}
 */
export function getPaintedUnit(typeId) {
  try {
    if (typeof typeId !== 'string' || typeId.length === 0) return null;
    if (!state.loaded) return null;
    const entry = state.manifest.units[typeId];
    if (!isObject(entry)) return null;

    const legacySrc = typeof entry.src === 'string' && entry.src.length > 0 ? entry.src : '';
    const legacyImg = legacySrc ? state.unitImages.get(`${typeId}|${legacySrc}`) : null;
    const legacyReady = isImageReady(legacyImg);

    /** @type {Record<string, any>} */
    const sheets = {};
    let anySheet = false;
    if (isObject(entry.sheets)) {
      for (const kind of Object.keys(entry.sheets)) {
        const sheet = entry.sheets[kind];
        if (!isObject(sheet) || typeof sheet.src !== 'string' || sheet.src.length === 0) continue;
        const img = state.unitImages.get(`${typeId}|${sheet.src}`);
        if (!isImageReady(img)) continue;
        sheets[kind] = makeSheetEntry(typeId, kind, sheet, img);
        anySheet = true;
      }
    }

    if (!legacyReady && !anySheet) return null;

    const firstSheet = sheets.walk || sheets.idle || sheets.work || sheets[Object.keys(sheets)[0]];
    const img = legacyReady ? legacyImg : firstSheet.img;
    const src = legacyReady ? legacySrc : firstSheet.src;
    const frames = legacyReady && Number.isFinite(entry.frames) ? Math.max(1, Math.floor(entry.frames)) : 1;
    return {
      img,
      src,
      typeId,
      anchorX: finiteOr(Number(entry.anchorX), 0.5),
      anchorY: finiteOr(Number(entry.anchorY), 0.95),
      scale: Number.isFinite(entry.scale) && entry.scale > 0 ? Number(entry.scale) : 1,
      frames,
      flipForFacing: entry.flipForFacing !== false,
      sheets,
    };
  } catch {
    return null;
  }
}

/**
 * Draw a ready painted building image at the building's screen anchor/scale.
 * Mirrors the procedural model's local origin: `(x, y)` is the building anchor,
 * and image pixels are world units at `scale = 1`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ img: HTMLImageElement, anchorX: number, anchorY: number, scale: number }} entry
 * @param {{ x?: number, y?: number, scale?: number, constructionPct?: number }} [opts]
 * @returns {number} approximate roof height in local (unscaled) world units, for overlays
 */
export function drawPaintedBuilding(ctx, entry, opts = {}) {
  if (!ctx || !entry || !entry.img) return 0;
  const img = entry.img;
  const w = Number(img.naturalWidth) || 0;
  const h = Number(img.naturalHeight) || 0;
  if (!(w > 0 && h > 0)) return 0;

  const { x = 0, y = 0, scale = 1, constructionPct = 1 } = opts || {};
  if (!(scale > 0)) return 0;

  const pct = Math.min(1, Math.max(0, Number.isFinite(constructionPct) ? constructionPct : 1));
  const anchorX = finiteOr(Number(entry.anchorX), 0.5);
  const anchorY = finiteOr(Number(entry.anchorY), 0.85);
  const spriteScale = Number.isFinite(entry.scale) && entry.scale > 0 ? Number(entry.scale) : 1;

  const localHeightAboveAnchor = h * anchorY * spriteScale;
  // Match the procedural model where the full silhouette only appears from 34% built.
  if (pct >= 0.34) {
    const rise = pct < 1 ? 0.45 + 0.55 * Math.min(1, Math.max(0, (pct - 0.34) / 0.66)) : 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.scale(spriteScale, spriteScale * rise);
    ctx.drawImage(img, -w * anchorX, -h * anchorY, w, h);
    ctx.restore();
  }
  return Math.max(18, localHeightAboveAnchor);
}

const silhouetteCache = new WeakMap();

/**
 * Warm-dark tinted copy of a painted sprite's alpha silhouette, baked ONCE per entry
 * (offscreen canvas, `source-in`) and cached. Returns null when no canvas is available.
 */
export function getPaintedSilhouette(entry) {
  if (!entry || !entry.img) return null;
  if (silhouetteCache.has(entry)) return silhouetteCache.get(entry);
  let out = null;
  try {
    const w = Number(entry.img.naturalWidth) || 0, h = Number(entry.img.naturalHeight) || 0;
    if (w > 0 && h > 0 && typeof document !== 'undefined' && document.createElement) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      if (g) {
        g.drawImage(entry.img, 0, 0, w, h);
        g.globalCompositeOperation = 'source-in';
        g.fillStyle = 'rgb(24, 28, 16)';
        g.fillRect(0, 0, w, h);
        out = c;
      }
    }
  } catch { out = null; }
  silhouetteCache.set(entry, out);
  return out;
}

/**
 * True shape-matched cast shadow: the cached silhouette sheared SE and squashed onto the ground,
 * pinned at the sprite's ground baseline so posts/stones/eaves cast shadow touching their base.
 * Draw BEFORE the sprite. Returns true when drawn.
 */
export function drawPaintedSilhouetteShadow(ctx, entry, opts = {}) {
  try {
    if (!ctx) return false;
    const sil = getPaintedSilhouette(entry);
    if (!sil) return false;
    const { x = 0, y = 0, scale = 1, alpha = 0.22 } = opts;
    const w = sil.width, h = sil.height;
    const anchorX = finiteOr(Number(entry.anchorX), 0.5);
    const anchorY = finiteOr(Number(entry.anchorY), 0.85);
    const ss = Number.isFinite(entry.scale) && entry.scale > 0 ? Number(entry.scale) : 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale * ss, scale * ss);
    ctx.globalAlpha *= alpha;
    // x' = px - 0.42*py, y' = -0.12*py  (py is negative above the baseline): height casts SE, flattened.
    ctx.transform(1, 0, -0.42, -0.12, 0, 0);
    ctx.drawImage(sil, -w * anchorX, -h * anchorY, w, h);
    ctx.restore();
    return true;
  } catch { return false; }
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

const GROUND_HALF_W = 32;
const GROUND_HALF_H = 16;

/**
 * Footprint-conforming grounding under a building: (a) feathered era-appropriate
 * courtyard / packed-earth apron following the true (w,h) tile diamond,
 * (b) directional SE cast shadow (NW sun), (c) tight dark base AO crease,
 * (d) slope foundation skirt when `slopeDrop > 0`. Deterministic per `seed`.
 *
 * Call forms:
 *  - `drawPaintedGrounding(ctx, { x, y, scale, w, h, rx, eraIndex, seed, nightAlpha, slopeDrop, tileHalfW, tileHalfH })`
 *  - legacy numeric `drawPaintedGrounding(ctx, sx, sy, radiusOrW, zoom, eraIndex, seed, opts)`
 *    where `radiusOrW` is an old pixel radius (or a tile width when `opts.w`/`opts.h` given).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object|number} a
 */
export function drawPaintedGrounding(ctx, a = {}, sy, radiusOrW, zoom, eraIndex, seed, extra) {
  if (!ctx) return;
  let o;
  if (typeof a === 'number') {
    o = { ...(extra || {}), x: a, y: sy, scale: zoom ?? 1, eraIndex, seed };
    if (o.w == null && o.h == null) o.rx = radiusOrW;
    else if (o.w == null) o.w = radiusOrW;
  } else {
    o = a || {};
  }
  const { x = 0, y = 0, scale = 1, eraIndex: eraRaw = 0, seed: seedRaw = '', nightAlpha = 0 } = o;
  const hw = finiteOr(Number(o.tileHalfW), GROUND_HALF_W);
  const hh = finiteOr(Number(o.tileHalfH), GROUND_HALF_H);
  let fw = Number(o.w), fh = Number(o.h);
  if (!(fw > 0) && !(fh > 0)) {
    const rx = finiteOr(Number(o.rx), 17);
    fw = fh = Math.max(0.5, rx / 22.6);
  } else {
    if (!(fw > 0)) fw = fh;
    if (!(fh > 0)) fh = fw;
  }
  if (!(scale > 0)) return;
  const slope = Math.max(0, finiteOr(Number(o.slopeDrop), 0));
  const era = Math.round(finiteOr(Number(eraRaw), 0));
  const night = Math.min(1, Math.max(0, finiteOr(Number(nightAlpha), 0)));
  // era palette: earth / worn cobble / paved stone
  const tint = era >= 6 ? [118, 122, 128] : era >= 5 ? [109, 112, 116] : era >= 3 ? [132, 120, 98] : [124, 106, 74];
  const rnd = (() => { let s = hashSeed(String(seedRaw)) || 1; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  const dim = 1 - 0.3 * night;
  // Civic buildings and later housing use a tighter, quieter contact footprint.
  // Other painted sprites retain the established broad village-apron treatment.
  const restrained = o.contactOnly === true;
  const tight = !restrained && era >= 5; // Era V+: crisp footprint contact, no broad dark/green halo
  const apronAlpha = restrained ? 0.16 : tight ? 0.30 : 0.62;
  const shadowAlpha = restrained ? 0.18 : tight ? 0.20 : 0.28;
  const aoAlpha = restrained ? 0.22 : tight ? 0.30 : 0.48;
  const col = (c, al) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (al * dim).toFixed(3) + ')';
  // footprint ellipse in tile space -> iso screen (px, scaled)
  const U = fw * 0.5, V = fh * 0.5;
  const pt = (ang, k, wob) => {
    const u = Math.cos(ang) * U * k * wob, v = Math.sin(ang) * V * k * wob;
    return [(u - v) * hw * scale, (u + v) * hh * scale];
  };
  const outline = (k, wobAmt, ox, oy, local) => {
    const n = 20, ph = local();
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const ang = ((i % n) / n) * 6.283185;
      const wob = 1 + wobAmt * (Math.sin(ang * 3 + ph * 6.28) * 0.6 + (local() - 0.5) * 0.8);
      const p = pt(ang, k, wob);
      if (i === 0) ctx.moveTo(p[0] + ox, p[1] + oy); else ctx.lineTo(p[0] + ox, p[1] + oy);
    }
    ctx.closePath();
  };
  const extent = Math.max((U + V) * hw, (U + V) * hh * 2) * scale * 0.72;
  ctx.save();
  ctx.translate(x, y + 3 * scale);
  // (a) courtyard / packed-earth apron, radially feathered to transparent
  // iso squash for the circular gradients below
  const yk = Math.min(1, Math.max(0.2, hh / hw));
  const earth = era < 5 ? packedEarthStamp(hashSeed(String(seedRaw))) : null;
  outline(restrained ? 0.94 : 1.12, restrained ? 0.035 : 0.07, 0, 0, rnd); // also advances rnd for the layers below
  if (earth) {
    // cached ragged patch of packed earth, laid into the iso plane of the footprint
    const half = earth.width / 2, k = (restrained ? 1.1 : 1.45) * scale / half;
    ctx.save();
    ctx.transform(U * hw * k, U * hh * k, -V * hw * k, V * hh * k, 0, 0);
    ctx.globalAlpha *= (restrained ? 0.3 : era >= 3 ? 0.6 : 0.75) * dim;
    ctx.drawImage(earth, -half, -half);
    ctx.restore();
  } else {
  // Gradient is squashed to the iso aspect (hh/hw) so it reaches alpha 0 at the outline's short (vertical) axis too;
  // a circular gradient left a visible hard rectangular/diamond edge on wide footprints.
  ctx.save();
  ctx.scale(1, yk);
  const g = ctx.createRadialGradient(0, 0, extent * 0.1, 0, 0, extent * 1.08);
  g.addColorStop(0, col(tint, apronAlpha));
  g.addColorStop(0.55, col(tint, restrained ? 0.10 : 0.42));
  g.addColorStop(0.85, col(tint, restrained ? 0.025 : 0.14));
  g.addColorStop(1, col(tint, 0));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
  }
  // (b) directional SE cast shadow, shifted lower-right
  // W3: compact base-hugging contact shadow (was 0.2/0.34 + 0.95 extent: a giant oval floating below the front posts).
  const sdx = (U + V) * hw * scale * 0.04, sdy = (U + V) * hh * scale * 0.06;
  outline(0.66, 0.03, sdx, sdy, rnd);
  ctx.save();
  ctx.translate(sdx, sdy);
  ctx.scale(1, yk);
  const sg = ctx.createRadialGradient(0, 0, extent * 0.1, 0, 0, extent * 0.62);
  sg.addColorStop(0, `rgba(24,28,16,${shadowAlpha})`);
  sg.addColorStop(0.7, `rgba(24,28,16,${restrained ? 0.08 : 0.14})`);
  sg.addColorStop(1, 'rgba(24,28,16,0)');
  ctx.fillStyle = sg;
  ctx.fill();
  ctx.restore();
  // (d) slope foundation skirt: dark plinth on the downhill (south) faces
  if (slope > 0) {
    // Soft earthen terrace lip (fades out downward) - a flat dark slab read as an empty box under gates.
    const d = Math.min(12, slope * 1.6) * scale;
    const e = pt(0, 0.8, 1), s = pt(1.5708, 0.8, 1), w = pt(3.14159, 0.8, 1), n2 = pt(4.7124, 0.8, 1);
    // corners of the diamond: e=(+u), s=(+v), w=(-u), n2=(-v); south corner is largest y
    const pts = [e, s, w, n2].sort((p, q) => q[1] - p[1]);
    const bottom = pts[0], left = [e, s, w, n2].reduce((m, p) => (p[0] < m[0] ? p : m)), right = [e, s, w, n2].reduce((m, p) => (p[0] > m[0] ? p : m));
    for (const side of [left, right]) {
      ctx.beginPath();
      ctx.moveTo(side[0], side[1]);
      ctx.lineTo(bottom[0], bottom[1]);
      ctx.lineTo(bottom[0], bottom[1] + d);
      ctx.lineTo(side[0], side[1] + d * 0.9);
      ctx.closePath();
      const lg = ctx.createLinearGradient(0, bottom[1] - 2 * scale, 0, bottom[1] + d);
      lg.addColorStop(0, side === left ? 'rgba(70,56,38,0.34)' : 'rgba(52,40,28,0.38)');
      lg.addColorStop(1, 'rgba(52,40,28,0)');
      ctx.fillStyle = lg;
      ctx.fill();
    }
  }
  // (c) tight dark AO crease directly under the walls
  outline(0.62, 0.03, 0, 1.2 * scale, rnd);
  const ag = ctx.createRadialGradient(0, 0, extent * 0.2, 0, 0, extent * 0.68);
  ag.addColorStop(0, `rgba(24,28,16,${aoAlpha})`);
  ag.addColorStop(0.7, `rgba(24,28,16,${restrained ? 0.12 : 0.3})`);
  ag.addColorStop(1, 'rgba(24,28,16,0)');
  ctx.fillStyle = ag;
  ctx.fill();
  // pebble / stone / grass transition accents around the apron rim
  if (scale >= 0.4 && !restrained) {
    const cnt = tight ? Math.min(8, 3 + Math.round(fw * fh)) : Math.min(34, 10 + Math.round(fw * fh * 2));
    for (let i = 0; i < cnt; i++) {
      const ang = rnd() * 6.283185, k = tight ? 0.6 + rnd() * 0.35 : 0.7 + rnd() * 0.55;
      const p = pt(ang, k, 1);
      const rim = k > 1.0;
      ctx.fillStyle = rim
        ? 'rgba(86,110,52,0.30)'
        : col([tint[0] - 36, tint[1] - 36, tint[2] - 32], 0.26 + rnd() * 0.12);
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], (0.8 + rnd() * 1.5) * scale * 1.3, (0.5 + rnd() * 0.8) * scale, 0, 0, 6.283185);
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Draw a ready painted unit image at `(sx, sy)` (its feet/ground anchor).
 * Supports horizontal sprite strips via `frames`, horizontal mirroring for
 * left-facing units, and a subtle walking bob.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ img: HTMLImageElement, anchorX: number, anchorY: number, scale: number, frames: number, flipForFacing: boolean }} entry
 * @param {{ sx?: number, sy?: number, zoom?: number, unit?: object | null, tick?: number, alpha?: number }} [opts]
 */
const WALK_SHEET_ACTIONS = new Set(['walk', 'haul', 'move', 'attack_move', 'flee', 'patrol', 'charge']);
const WORK_SHEET_ACTIONS = new Set(['chop', 'forage', 'mine', 'build']);

/**
 * Pick the directional sheet layer for a unit action. Returns null when the
 * entry has no ready sheet layers.
 */
function pickUnitSheet(entry, u) {
  const sheets = entry && isObject(entry.sheets) ? entry.sheets : null;
  if (!sheets) return null;
  const action = typeof u.action === 'string' ? u.action : 'idle';
  const moving = WALK_SHEET_ACTIONS.has(action);
  const working = WORK_SHEET_ACTIONS.has(action);

  if (moving && sheets.walk) return { sheet: sheets.walk, kind: 'walk', forceFirst: false };
  if (working && sheets.work) return { sheet: sheets.work, kind: 'work', forceFirst: false };
  if (sheets.idle) return { sheet: sheets.idle, kind: 'idle', forceFirst: false };
  // No idle sheet: hold frame 0 of the walk sheet for stationary/work actions.
  if (sheets.walk) return { sheet: sheets.walk, kind: 'walk', forceFirst: !moving };
  if (sheets.work) return { sheet: sheets.work, kind: 'work', forceFirst: false };
  const keys = Object.keys(sheets);
  if (keys.length === 0) return null;
  const kind = keys[0];
  return { sheet: sheets[kind], kind, forceFirst: false };
}

function drawPaintedUnitSheet(ctx, entry, pick, opts) {
  const { sx, sy, zoom, unit, tick, alpha, spriteScale } = opts;
  const sheet = pick.sheet;
  const img = sheet.img;
  const w = Number(img.naturalWidth) || 0;
  const h = Number(img.naturalHeight) || 0;
  if (!(w > 0 && h > 0)) return;

  const u = unit || {};
  const action = typeof u.action === 'string' ? u.action : 'idle';
  const moving = WALK_SHEET_ACTIONS.has(action);
  const frames = Number.isFinite(sheet.frames) ? Math.max(1, Math.floor(sheet.frames)) : 1;
  const directions = Number.isFinite(sheet.directions) ? Math.max(1, Math.floor(sheet.directions)) : 8;
  const cellW = sheet.cellW;
  const cellH = sheet.cellH;

  // Direction row from the on-screen movement direction (0 N ... 7 NW), supplied by civMotion's view.
  const rawDir8 = Number(u.screenDir8);
  let dir8 = Number.isFinite(rawDir8) ? Math.round(rawDir8) : 0;
  dir8 = ((dir8 % 8) + 8) % 8;
  const row = directions === 8 ? dir8 : Math.round((dir8 / 8) * directions) % directions;

  // Frame selection: walk uses distance walked so feet do not slide; idle/work run at fps.
  let frame = 0;
  if (frames > 1) {
    if (moving && pick.kind === 'walk') {
      const stride = Number.isFinite(sheet.strideTiles) && sheet.strideTiles > 0 ? sheet.strideTiles : 1.1;
      let dist = Number(u.walkDist);
      if (!Number.isFinite(dist)) {
        const animTick = Number(u.animTick);
        dist = Number.isFinite(animTick) ? animTick * 0.055 : 0;
      }
      frame = Math.floor((dist / stride) * frames) % frames;
    } else if (pick.forceFirst) {
      frame = 0;
    } else {
      const t = Number.isFinite(u.animTick) ? u.animTick : Number.isFinite(tick) ? tick : 0;
      const sec = Number.isFinite(Number(u.sheetTimeSec)) ? Number(u.sheetTimeSec) : t / 40;
      const fps = Number.isFinite(sheet.fps) && sheet.fps > 0 ? sheet.fps : 12;
      frame = Math.floor(sec * fps) % frames;
    }
    frame = ((frame % frames) + frames) % frames;
  }

  const a = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 1;
  if (a <= 0.01) return;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(zoom, zoom);
  ctx.scale(spriteScale, spriteScale);
  ctx.globalAlpha *= a;
  // Directional sheets are drawn as authored: pivot lands on the feet anchor, no mirroring/bob.
  ctx.drawImage(
    img,
    frame * cellW,
    row * cellH,
    cellW,
    cellH,
    -sheet.pivotX,
    -sheet.pivotY,
    cellW,
    cellH
  );
  ctx.restore();
}

export function drawPaintedUnit(ctx, entry, opts = {}) {
  if (!ctx || !entry) return;
  const { sx = 0, sy = 0, zoom = 1, unit = null, tick = 0, alpha = 1 } = opts || {};
  if (!(zoom > 0)) return;
  const spriteScale = Number.isFinite(entry.scale) && entry.scale > 0 ? Number(entry.scale) : 1;
  const u = unit || {};

  // Directional 8-way sheets take precedence over the legacy strip image.
  const pick = pickUnitSheet(entry, u);
  if (pick && pick.sheet && pick.sheet.img) {
    drawPaintedUnitSheet(ctx, entry, pick, { sx, sy, zoom, unit, tick, alpha, spriteScale });
    return;
  }

  if (!entry.img) return;
  const img = entry.img;
  const w = Number(img.naturalWidth) || 0;
  const h = Number(img.naturalHeight) || 0;
  if (!(w > 0 && h > 0)) return;

  const frames = Number.isFinite(entry.frames) ? Math.max(1, Math.floor(entry.frames)) : 1;
  const frameW = w / frames;
  const anchorX = finiteOr(Number(entry.anchorX), 0.5);
  const anchorY = finiteOr(Number(entry.anchorY), 0.95);

  const action = typeof u.action === 'string' ? u.action : 'idle';
  const t = Number.isFinite(u.animTick) ? u.animTick : Number.isFinite(tick) ? tick : 0;
  const moving = action === 'walk';

  // Mirror horizontally when the unit faces left (screenFacing === -1 or dir 3..5).
  const rawDir = Number.isFinite(Number(u.dir)) ? Math.round(Number(u.dir)) : 0;
  const dir = ((rawDir % 8) + 8) % 8;
  const facesLeft = u.screenFacing === -1 || (dir >= 3 && dir <= 5);
  const flip = entry.flipForFacing !== false && facesLeft;

  // Subtle walking bob (matches procedural stride cadence: 20-tick cycle).
  const bob = moving ? -Math.abs(Math.sin((t * Math.PI) / 10)) * 1.6 : 0;
  const frame = frames > 1 ? Math.floor(t / 6) % frames : 0;

  const a = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 1;
  if (a <= 0.01) return;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(zoom, zoom);
  ctx.translate(0, bob);
  ctx.scale(spriteScale, spriteScale);
  if (flip) ctx.scale(-1, 1);
  ctx.globalAlpha *= a;
  ctx.drawImage(img, frame * frameW, 0, frameW, h, -frameW * anchorX, -h * anchorY, frameW, h);
  ctx.restore();
}

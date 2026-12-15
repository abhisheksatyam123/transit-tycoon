/**
 * Painted-art drop-in sprite pipeline for civilization buildings and units.
 *
 * Loads `assets/painted/manifest.json` exactly once (fetch failures are ignored),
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
 *       "src": "assets/painted/x.png",
 *       "anchorX": 0.5, "anchorY": 0.85, "scale": 1.0,
 *       "eras": { "<eraIndex>": "assets/painted/x-era.png" }
 *     }
 *   },
 *   "units": {
 *     "<typeId>": {
 *       "src": "assets/painted/y.png",
 *       "anchorX": 0.5, "anchorY": 0.95, "scale": 1.0,
 *       "frames": 1, "flipForFacing": true
 *     }
 *   }
 * }
 */

const MANIFEST_URL = 'assets/painted/manifest.json';

const state = {
  started: false,
  loaded: false,
  manifest: { buildings: {}, units: {} },
  /** @type {Map<string, HTMLImageElement>} */
  buildingImages: new Map(),
  /** @type {Map<string, HTMLImageElement>} */
  unitImages: new Map(),
};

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
        state.manifest = {
          buildings: isObject(data.buildings) ? data.buildings : {},
          units: isObject(data.units) ? data.units : {},
        };
        for (const typeId of Object.keys(state.manifest.buildings)) {
          preloadEntry(state.buildingImages, typeId, state.manifest.buildings[typeId]);
        }
        for (const typeId of Object.keys(state.manifest.units)) {
          preloadEntry(state.unitImages, typeId, state.manifest.units[typeId]);
        }
        state.loaded = true;
      })
      .catch(() => {
        // fetch/parse failures are ignored; game keeps procedural art
      });
  } catch {
    // ignore synchronous fetch failures
  }
}

// Kick off loading as soon as the module is imported.
loadManifestOnce();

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
    const eraKey = String(Math.round(era));
    let src = entry.src;
    if (isObject(entry.eras) && typeof entry.eras[eraKey] === 'string' && entry.eras[eraKey].length > 0) {
      src = entry.eras[eraKey];
    }
    if (typeof src !== 'string' || src.length === 0) return null;
    const img = state.buildingImages.get(`${typeId}|${src}`);
    if (!isImageReady(img)) return null;
    return {
      img,
      src,
      typeId,
      eraIndex: era,
      anchorX: finiteOr(Number(entry.anchorX), 0.5),
      anchorY: finiteOr(Number(entry.anchorY), 0.85),
      scale: Number.isFinite(entry.scale) && entry.scale > 0 ? Number(entry.scale) : 1,
    };
  } catch {
    return null;
  }
}

/**
 * Return a ready painted entry for a unit type, or null.
 *
 * @param {string} typeId
 * @returns {{ img: HTMLImageElement, src: string, anchorX: number, anchorY: number, scale: number, frames: number, flipForFacing: boolean, typeId: string } | null}
 */
export function getPaintedUnit(typeId) {
  try {
    if (typeof typeId !== 'string' || typeId.length === 0) return null;
    if (!state.loaded) return null;
    const entry = state.manifest.units[typeId];
    if (!isObject(entry)) return null;
    const src = entry.src;
    if (typeof src !== 'string' || src.length === 0) return null;
    const img = state.unitImages.get(`${typeId}|${src}`);
    if (!isImageReady(img)) return null;
    const frames = Number.isFinite(entry.frames) ? Math.max(1, Math.floor(entry.frames)) : 1;
    return {
      img,
      src,
      typeId,
      anchorX: finiteOr(Number(entry.anchorX), 0.5),
      anchorY: finiteOr(Number(entry.anchorY), 0.95),
      scale: Number.isFinite(entry.scale) && entry.scale > 0 ? Number(entry.scale) : 1,
      frames,
      flipForFacing: entry.flipForFacing !== false,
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

/**
 * Draw a ready painted unit image at `(sx, sy)` (its feet/ground anchor).
 * Supports horizontal sprite strips via `frames`, horizontal mirroring for
 * left-facing units, and a subtle walking bob.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ img: HTMLImageElement, anchorX: number, anchorY: number, scale: number, frames: number, flipForFacing: boolean }} entry
 * @param {{ sx?: number, sy?: number, zoom?: number, unit?: object | null, tick?: number, alpha?: number }} [opts]
 */
export function drawPaintedUnit(ctx, entry, opts = {}) {
  if (!ctx || !entry || !entry.img) return;
  const { sx = 0, sy = 0, zoom = 1, unit = null, tick = 0, alpha = 1 } = opts || {};
  if (!(zoom > 0)) return;

  const img = entry.img;
  const w = Number(img.naturalWidth) || 0;
  const h = Number(img.naturalHeight) || 0;
  if (!(w > 0 && h > 0)) return;

  const frames = Number.isFinite(entry.frames) ? Math.max(1, Math.floor(entry.frames)) : 1;
  const frameW = w / frames;
  const anchorX = finiteOr(Number(entry.anchorX), 0.5);
  const anchorY = finiteOr(Number(entry.anchorY), 0.95);
  const spriteScale = Number.isFinite(entry.scale) && entry.scale > 0 ? Number(entry.scale) : 1;

  const u = unit || {};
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

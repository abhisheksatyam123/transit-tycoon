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

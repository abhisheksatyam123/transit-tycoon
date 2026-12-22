/**
 * SPRITE static 8-direction sprites for transport and construction vehicles (A4c, sprite-atlases/1).
 *
 * Entries: assets/sprites/index.json `entries['vehicles/<id>' | 'ships/<id>' | 'aircraft/<id>']` with kind 'static' and the
 * 8 dirs S,SW,W,NW,N,NE,E,SE baked offline by the sprite pipeline (front +Z; dir S = camera at +Z, az = k*PI/4, no mirroring).
 *
 * Heading: `headingRad` is the game's tile-space heading (same convention as js/renderer/canvasArt/isoAngle.js: 0 = +u,
 * PI/2 = +v; tile x -> SPRITE x, tile y -> SPRITE z). The game camera is the 2:1 iso camera at SPRITE az = PI/4.
 *   front relative to camera  phi = atan2(m.right, m.toCam) = PI/2 - (h + PI/4)
 *   baked dir k (az_k = k*PI/4) has front relative to camera phi_k = -az_k
 *   -> pick k minimising |wrap(phi - phi_k)|.  Check: h = -PI/4 (screen right) -> phi = PI/2 -> 'E' (front points right).
 *
 * Scale: lengthPx (on-screen length at zoom 1 of the art this replaces) / (SPRITE length in units * pxPerUnit).
 * SPRITE length = worldSize z (front axis, +Z) from the index. No slope views are baked: callers keep current art on slopes.
 *
 * Cache: decoded atlases go through spriteUnits.js shared LRU (spriteBodyLoad / spriteBodyPeek, same 24 MB budget).
 * Everything returns null (= caller keeps its current art) when the index is off, not loaded, the entry is missing,
 * not a dir8 static entry, or its atlas is still loading.
 */
import { spriteIndexState, spriteEraId, preloadSpriteUnits, spriteBodyLoad, spriteBodyPeek, spriteBodyFailed, spriteDecodeCanvas, spriteFetchBuf, spriteParseJson } from '../core/spriteAtlases.js';

export const SPRITE_VEHICLE_CATEGORIES = Object.freeze(['vehicles', 'ships', 'aircraft']);
export const DIR8_NAMES = Object.freeze(['S', 'SW', 'W', 'NW', 'N', 'NE', 'E', 'SE']);
const TAU = Math.PI * 2;
const GAME_AZ = Math.PI / 4; // game iso camera azimuth in SPRITE space (bake: SW view = game tile axes)

/** Default on-screen length (px at zoom 1) of the current procedural art, per category. Callers pass opts.lengthPx to override. */
export const SPRITE_VEHICLE_LENGTH_PX = Object.freeze({ vehicles: 20, ships: 40, aircraft: 36 });

const stats = { hits: 0, misses: 0, notReady: 0 };
export function spriteVehicleStats() { return { ...stats }; }
// Debug: window.__spriteAtlasesStats.vehicles mirrors these counters (live object).
if (typeof window !== 'undefined' && window.__spriteAtlasesStats) window.__spriteAtlasesStats.vehicles = stats;

/** Sprite metadata per entry key (json frames by dir); the atlas canvas lives in the shared LRU body. */
const meta = new Map();

const wrap = (a) => { const t = ((a + Math.PI) % TAU + TAU) % TAU; return t - Math.PI; };

/** Baked dir index 0..7 (S,SW,W,NW,N,NE,E,SE) for a tile-space heading; -1 for non-finite input. */
export function pickDir8(headingRad) {
  if (!Number.isFinite(headingRad)) return -1;
  const phi = Math.PI / 2 - (headingRad + GAME_AZ);
  let best = 0;
  let bestD = Infinity;
  for (let k = 0; k < 8; k++) {
    const d = Math.abs(wrap(phi - -(k * Math.PI / 4)));
    if (d < bestD - 1e-12) { bestD = d; best = k; }
  }
  return best;
}

/** Index entry for category/id when it is a usable dir8 static entry, else null. */
export function vehicleSpriteEntry(category, modelId, eraIdx = null) {
  const st = spriteIndexState();
  if (!st.enabled || !st.index || !st.index.entries || typeof modelId !== 'string' || !modelId) return null;
  const key = category + '/' + modelId;
  if (!Object.prototype.hasOwnProperty.call(st.index.entries, key)) return null;
  const e = st.index.entries[key];
  if (!e || e.kind !== 'static' || typeof e.dir !== 'string') return null;
  if (Array.isArray(e.dirs) && !DIR8_NAMES.every((n) => e.dirs.includes(n))) return null;
  if (e.era && e.era !== spriteEraId(eraIdx)) return null;
  return { key, entry: e, indexUrl: st.indexUrl };
}

function loadAtlas(key, e, indexUrl) {
  const bodyKey = 'static:' + key;
  spriteBodyLoad(bodyKey, async () => {
    const base = new URL(e.dir, indexUrl);
    const json = spriteParseJson(await spriteFetchBuf(new URL('atlas.json', base)));
    const canvas = await spriteDecodeCanvas(await spriteFetchBuf(new URL('atlas.png', base)), 'image/png');
    const frames = new Map();
    for (const f of json.frames || []) if (f && f.clip === 'static' && !frames.has(f.dir)) frames.set(f.dir, f);
    const body = {
      key: bodyKey, atlas: canvas, maskR: null, frames: null, counts: {}, weaponFrames: new Map(), order: [],
      partCanvases: [], tints: new Map(), baseBytes: canvas.width * canvas.height * 4,
    };
    meta.set(key, { frames, pxPerUnit: Number(json.pxPerUnit) || Number(e.pxPerUnit) || 100 });
    return body;
  }).catch(() => {});
}

/**
 * Baked sprite for a vehicle/ship/aircraft at a tile heading, or null (= draw the current art).
 * @returns {{image, sx, sy, sw, sh, pivotX, pivotY, scale, dir, drawW, drawH}|null}
 *   image: atlas canvas; (sx,sy,sw,sh): frame rect; (pivotX,pivotY): ground centre inside the rect (source px);
 *   scale: multiply source px by this to get screen px at zoom 1; draw with drawVehicleSprite.
 */
export function getVehicleSprite(category, modelId, headingRad, eraIdx = null, opts = {}) {
  if (!SPRITE_VEHICLE_CATEGORIES.includes(category)) return null;
  const st = spriteIndexState();
  if (!st.enabled) return null;
  if (!st.index) { preloadSpriteUnits(); stats.notReady++; return null; }
  const found = vehicleSpriteEntry(category, modelId, eraIdx);
  if (!found) { stats.misses++; return null; }
  const bodyKey = 'static:' + found.key;
  if (spriteBodyFailed(bodyKey)) { stats.misses++; return null; }
  const body = spriteBodyPeek(bodyKey);
  const m = meta.get(found.key);
  if (!body || !m || body.atlas.width <= 0) {
    if (!body || body.atlas.width <= 0) loadAtlas(found.key, found.entry, found.indexUrl);
    stats.notReady++;
    return null;
  }
  const k = pickDir8(headingRad);
  if (k < 0) { stats.misses++; return null; }
  const dir = DIR8_NAMES[k];
  const f = m.frames.get(dir);
  if (!f) { stats.misses++; return null; }
  const ws = Array.isArray(found.entry.worldSize) ? found.entry.worldSize : null;
  // Length = longest horizontal SPRITE extent (A5b): the front axis is +Z in the pipeline, but a model whose long side is X
  // (or any box-like placeholder) must not be scaled from its narrow side. Falls back to Z when X is missing.
  const lenUnits = ws ? Math.max(Number(ws[0]) || 0, Number(ws[2]) || 0) : 0;
  const lengthPx = Number.isFinite(opts.lengthPx) ? opts.lengthPx : SPRITE_VEHICLE_LENGTH_PX[category];
  if (!(lenUnits > 0) || !(lengthPx > 0)) { stats.misses++; return null; }
  const scale = lengthPx / (lenUnits * m.pxPerUnit);
  stats.hits++;
  return {
    image: body.atlas, sx: f.x, sy: f.y, sw: f.w, sh: f.h,
    pivotX: f.pivotInRect ? f.pivotInRect.x : f.w / 2, pivotY: f.pivotInRect ? f.pivotInRect.y : f.h / 2,
    scale, dir, drawW: f.w * scale, drawH: f.h * scale,
  };
}

/** Draw a sprite from getVehicleSprite with its ground centre at (x,y); zoom multiplies the screen size. */
export function drawVehicleSprite(ctx, g, x, y, zoom = 1) {
  if (!ctx || !g || !g.image) return false;
  const s = g.scale * (Number.isFinite(zoom) && zoom > 0 ? zoom : 1);
  ctx.drawImage(g.image, g.sx, g.sy, g.sw, g.sh, x - g.pivotX * s, y - g.pivotY * s, g.sw * s, g.sh * s);
  return true;
}

/** Test hook (bun tests only; nothing on the page calls it): primes a decoded atlas for key 'category/id' via the shared LRU. */
export const __vehicleSpritesTest = {
  prime(key, atlas, frames, pxPerUnit = 100) {
    const bodyKey = 'static:' + key;
    const fm = new Map();
    for (const f of frames) if (!fm.has(f.dir)) fm.set(f.dir, f);
    meta.set(key, { frames: fm, pxPerUnit });
    return spriteBodyLoad(bodyKey, async () => ({
      key: bodyKey, atlas, maskR: null, frames: null, counts: {}, weaponFrames: new Map(), order: [], partCanvases: [],
      tints: new Map(), baseBytes: atlas.width * atlas.height * 4,
    }));
  },
  reset() { meta.clear(); stats.hits = 0; stats.misses = 0; stats.notReady = 0; },
};

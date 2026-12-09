/**
 * Creative Performance Track A: Procedural Isometric Sprite Atlas Cache
 *
 * Bakes procedural Canvas 2D Nation Buildings (from `nationArtEarly.js` and
 * `nationArtModern.js`) into offscreen sprite canvases keyed by
 * `${buildingId}@${fw}x${fh}@p${phase}@s${scaleBucket}` so steady-state frames
 * execute a single `ctx.drawImage(...)` blit instead of 40-80 Canvas path
 * calls per building every frame.
 *
 * Design guarantees:
 * - Zero external images, zero `Math.random`.
 * - Works in browsers via `OffscreenCanvas` or `document.createElement('canvas')`.
 * - Supports injectable `canvasFactory` for Node/Bun unit tests.
 * - Falls back gracefully to direct procedural drawing in headless runtimes.
 */

import {
  EARLY_ERA_BUILDING_IDS,
  drawEarlyNationBuilding,
} from './nationArtEarly.js';
import {
  MODERN_ERA_BUILDING_IDS,
  drawModernNationBuilding,
} from './nationArtModern.js';

const DEFAULT_TILE_W = 64;
const DEFAULT_TILE_H = 32;

const FOOTPRINT_SPRITE_SPECS = Object.freeze({
  '1x1': Object.freeze({ w: 112, h: 120, anchorY: 88 }),
  '2x1': Object.freeze({ w: 160, h: 136, anchorY: 96 }),
  '1x2': Object.freeze({ w: 160, h: 136, anchorY: 96 }),
  '2x2': Object.freeze({ w: 192, h: 176, anchorY: 124 }),
  '3x2': Object.freeze({ w: 224, h: 192, anchorY: 140 }),
  '2x3': Object.freeze({ w: 224, h: 192, anchorY: 140 }),
  '3x3': Object.freeze({ w: 256, h: 216, anchorY: 156 }),
});

const EARLY_BUILDING_SET = new Set(EARLY_ERA_BUILDING_IDS);
const MODERN_BUILDING_SET = new Set(MODERN_ERA_BUILDING_IDS);

/**
 * Building IDs that have tick-driven procedural animations and therefore
 * bake into quantized animation phases rather than a single static frame.
 */
export const ANIMATED_NATION_BUILDINGS = new Set([
  'elder_circle',
  'bronze_foundry',
  'coal_shaft',
  'iron_mine',
  'grain_farm',
  'sawmill',
  'brickworks',
  'blast_furnace',
  'steel_mill',
  'oil_derrick',
  'oil_refinery',
  'power_substation',
  'coal_power_plant',
  'oil_power_plant',
  'nuclear_power_plant',
  'uranium_mine',
  'concrete_plant',
  'prefab_factory',
  'vehicle_factory',
  'consumer_goods_factory',
  'electronics_fab',
  'brick_apartments',
  'prefab_panel_block',
  'modern_highrise',
  'technical_university',
  'research_institute',
  'nuclear_research_lab',
  'water_pump_tower',
  'district_heating_plant',
  'construction_office',
  'water_treatment_plant',
  'bauxite_mine',
  'aluminum_smelter',
  'bakery_food_factory',
  'chemical_plant',
  'solar_wind_farm',
]);

/** Resolve a positive finite scale from numeric `scale` or `{ scale, tileW, tileH }`. */
function resolveScale(scaleOrOpts) {
  if (typeof scaleOrOpts === 'number') {
    return Number.isFinite(scaleOrOpts) && scaleOrOpts > 0 ? scaleOrOpts : 1;
  }
  if (scaleOrOpts && typeof scaleOrOpts === 'object') {
    if (typeof scaleOrOpts.scale === 'number' && Number.isFinite(scaleOrOpts.scale) && scaleOrOpts.scale > 0) {
      return scaleOrOpts.scale;
    }
    if (typeof scaleOrOpts.tileW === 'number' && Number.isFinite(scaleOrOpts.tileW) && scaleOrOpts.tileW > 0) {
      return scaleOrOpts.tileW / DEFAULT_TILE_W;
    }
    if (typeof scaleOrOpts.tileH === 'number' && Number.isFinite(scaleOrOpts.tileH) && scaleOrOpts.tileH > 0) {
      return scaleOrOpts.tileH / DEFAULT_TILE_H;
    }
  }
  return 1;
}

/** Resolve `[fw, fh]` footprint and whether it was explicitly provided in `scaleOrOpts`. */
function resolveFootprint(scaleOrOpts) {
  if (scaleOrOpts && typeof scaleOrOpts === 'object' && Array.isArray(scaleOrOpts.footprint)) {
    const rawW = scaleOrOpts.footprint[0];
    const rawH = scaleOrOpts.footprint[1];
    const fw = typeof rawW === 'number' && Number.isFinite(rawW) && rawW > 0 ? Math.round(rawW) : 1;
    const fh = typeof rawH === 'number' && Number.isFinite(rawH) && rawH > 0 ? Math.round(rawH) : 1;
    return { fw, fh, explicit: true };
  }
  return { fw: 1, fh: 1, explicit: false };
}

/** Resolve base sprite canvas dimensions & anchor for a given footprint. */
function resolveFootprintDimensions(fw, fh) {
  const preset = FOOTPRINT_SPRITE_SPECS[`${fw}x${fh}`];
  if (preset) {
    return {
      w: preset.w,
      h: preset.h,
      anchorX: preset.w * 0.5,
      anchorY: preset.anchorY,
    };
  }
  const span = fw + fh;
  const w = Math.max(112, 64 + span * 32);
  const h = Math.max(120, 72 + span * 24);
  return {
    w,
    h,
    anchorX: w * 0.5,
    anchorY: Math.round(h * 0.72),
  };
}

/** Quantize scale deterministically to avoid floating-point key churn. */
function toScaleBucket(scale) {
  const s = resolveScale(scale);
  return Math.round(s * 100) / 100;
}

/** Dispatch directly to the appropriate early or modern procedural renderer. */
function drawProceduralBuilding(ctx, buildingId, sx, sy, tick, opts) {
  if (EARLY_BUILDING_SET.has(buildingId)) {
    return drawEarlyNationBuilding(ctx, buildingId, sx, sy, tick, opts);
  }
  if (MODERN_BUILDING_SET.has(buildingId)) {
    return drawModernNationBuilding(ctx, buildingId, sx, sy, tick, opts);
  }
  return false;
}

/**
 * Create an LRU offscreen sprite cache for procedural Nation Buildings.
 *
 * @param {object} [opts={}]
 * @param {number} [opts.spriteW=96]
 * @param {number} [opts.spriteH=96]
 * @param {number} [opts.anchorX=48]
 * @param {number} [opts.anchorY=66]
 * @param {number} [opts.animPhases=8]
 * @param {number} [opts.animStepTicks=4]
 * @param {number} [opts.maxEntries=440]
 * @param {((w: number, h: number) => any) | null} [opts.canvasFactory=null]
 */
export function createNationSpriteCache(opts = {}) {
  const spriteW = typeof opts.spriteW === 'number' && Number.isFinite(opts.spriteW) && opts.spriteW > 0
    ? opts.spriteW
    : 96;
  const spriteH = typeof opts.spriteH === 'number' && Number.isFinite(opts.spriteH) && opts.spriteH > 0
    ? opts.spriteH
    : 96;
  const anchorX = typeof opts.anchorX === 'number' && Number.isFinite(opts.anchorX)
    ? opts.anchorX
    : 48;
  const anchorY = typeof opts.anchorY === 'number' && Number.isFinite(opts.anchorY)
    ? opts.anchorY
    : 66;
  const animPhases = typeof opts.animPhases === 'number' && Number.isFinite(opts.animPhases) && opts.animPhases >= 1
    ? Math.floor(opts.animPhases)
    : 8;
  const animStepTicks = typeof opts.animStepTicks === 'number' && Number.isFinite(opts.animStepTicks) && opts.animStepTicks > 0
    ? opts.animStepTicks
    : 4;
  const maxEntries = typeof opts.maxEntries === 'number' && Number.isFinite(opts.maxEntries) && opts.maxEntries >= 1
    ? Math.min(1024, Math.floor(opts.maxEntries))
    : 440;
  const hasCustomFactory = typeof opts.canvasFactory === 'function';
  const canvasFactory = hasCustomFactory ? opts.canvasFactory : null;

  /** @type {Map<string, { canvas: any, anchorX: number, anchorY: number }>} */
  const cache = new Map();

  let hits = 0;
  let misses = 0;
  let evictions = 0;
  let directFallbacks = 0;

  function createOffscreenCanvas(w, h) {
    if (hasCustomFactory) {
      const created = canvasFactory(w, h);
      return created || null;
    }
    if (typeof OffscreenCanvas === 'function') {
      return new OffscreenCanvas(w, h);
    }
    if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
      const el = document.createElement('canvas');
      if (el) {
        el.width = w;
        el.height = h;
        return el;
      }
    }
    return null;
  }

  function computePhase(buildingId, tick) {
    if (!ANIMATED_NATION_BUILDINGS.has(buildingId)) return 0;
    const safeTick = typeof tick === 'number' && Number.isFinite(tick) ? tick : 0;
    const raw = Math.floor(safeTick / animStepTicks);
    return ((raw % animPhases) + animPhases) % animPhases;
  }

  function getOrBake(buildingId, tick = 0, scaleOrOpts = 1) {
    if (typeof buildingId !== 'string') return null;
    if (!EARLY_BUILDING_SET.has(buildingId) && !MODERN_BUILDING_SET.has(buildingId)) {
      return null;
    }

    const isAnimated = ANIMATED_NATION_BUILDINGS.has(buildingId);
    const phase = computePhase(buildingId, tick);
    const scaleBucket = toScaleBucket(scaleOrOpts);
    const { fw, fh, explicit } = resolveFootprint(scaleOrOpts);
    const key = `${buildingId}@${fw}x${fh}@p${phase}@s${scaleBucket}`;

    if (cache.has(key)) {
      const existing = cache.get(key);
      // Refresh LRU recency
      cache.delete(key);
      cache.set(key, existing);
      hits++;
      return {
        canvas: existing.canvas,
        anchorX: existing.anchorX,
        anchorY: existing.anchorY,
        scale: existing.scale,
        hit: true,
      };
    }

    const dims = explicit
      ? resolveFootprintDimensions(fw, fh)
      : { w: spriteW, h: spriteH, anchorX, anchorY };

    const w = Math.max(1, Math.ceil(dims.w * scaleBucket));
    const h = Math.max(1, Math.ceil(dims.h * scaleBucket));
    const ax = dims.anchorX * scaleBucket;
    const ay = dims.anchorY * scaleBucket;

    const canvas = createOffscreenCanvas(w, h);
    if (!canvas || typeof canvas.getContext !== 'function') {
      return null;
    }

    const offCtx = canvas.getContext('2d');
    if (!offCtx) {
      return null;
    }

    if (typeof offCtx.clearRect === 'function') {
      offCtx.clearRect(0, 0, w, h);
    }

    const bakeTick = isAnimated ? phase * animStepTicks : 0;
    const bakeOpts =
      scaleOrOpts && typeof scaleOrOpts === 'object'
        ? { ...scaleOrOpts, scale: scaleBucket, footprint: [fw, fh] }
        : { scale: scaleBucket, footprint: [fw, fh] };
    const drawn = drawProceduralBuilding(offCtx, buildingId, ax, ay, bakeTick, bakeOpts);
    if (!drawn) {
      return null;
    }

    misses++;
    const entry = { canvas, anchorX: ax, anchorY: ay, scale: scaleBucket };
    cache.set(key, entry);

    while (cache.size > maxEntries) {
      const oldestKey = cache.keys().next().value;
      const oldest = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (oldest && oldest.canvas) { oldest.canvas.width = 0; oldest.canvas.height = 0; }
      evictions++;
    }

    return {
      canvas: entry.canvas,
      anchorX: entry.anchorX,
      anchorY: entry.anchorY,
      scale: entry.scale,
      hit: false,
    };
  }

  function drawCachedBuilding(ctx, buildingId, sx, sy, tick = 0, drawOpts = {}) {
    if (!ctx || typeof buildingId !== 'string') {
      return { drawn: false, mode: 'direct', hit: false };
    }

    if (typeof ctx.drawImage === 'function') {
      const entry = getOrBake(buildingId, tick, drawOpts);
      if (entry) {
        const s = entry.scale || 1;
        ctx.drawImage(
          entry.canvas,
          sx - entry.anchorX / s,
          sy - entry.anchorY / s,
          entry.canvas.width / s,
          entry.canvas.height / s,
        );
        return { drawn: true, mode: 'cached', hit: entry.hit };
      }
    }

    const drawn = drawProceduralBuilding(ctx, buildingId, sx, sy, tick, drawOpts);
    if (drawn) {
      directFallbacks++;
    }
    return { drawn, mode: 'direct', hit: false };
  }

  function clear() {
    for (const entry of cache.values()) {
      if (entry && entry.canvas) { entry.canvas.width = 0; entry.canvas.height = 0; }
    }
    cache.clear();
    hits = 0;
    misses = 0;
    evictions = 0;
    directFallbacks = 0;
  }

  function getStats() {
    const total = hits + misses;
    return {
      entries: cache.size,
      hits,
      misses,
      hitRate: total > 0 ? hits / total : 0,
      evictions,
      directFallbacks,
    };
  }

  return {
    getOrBake,
    drawCachedBuilding,
    clear,
    getStats,
  };
}

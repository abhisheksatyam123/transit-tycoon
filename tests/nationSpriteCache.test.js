import { describe, test, expect } from 'bun:test';
import {
  ANIMATED_NATION_BUILDINGS,
  createNationSpriteCache,
} from '../js/renderer/nationSpriteCache.js';
import { EARLY_ERA_BUILDING_IDS } from '../js/renderer/nationArtEarly.js';
import { MODERN_ERA_BUILDING_IDS } from '../js/renderer/nationArtModern.js';

/**
 * Lightweight CanvasRenderingContext2D mock for testing offscreen sprite baking
 * and `drawImage` blits in Node/Bun without browser DOM APIs.
 */
function createMockCtx() {
  const calls = [];
  const ctx = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    calls,
  };

  const methods = [
    'save',
    'restore',
    'beginPath',
    'moveTo',
    'lineTo',
    'closePath',
    'arc',
    'ellipse',
    'quadraticCurveTo',
    'bezierCurveTo',
    'rect',
    'fill',
    'stroke',
    'fillRect',
    'strokeRect',
    'clearRect',
    'setLineDash',
    'translate',
    'rotate',
    'scale',
    'drawImage',
  ];

  for (const name of methods) {
    ctx[name] = (...args) => {
      calls.push({ op: name, args });
    };
  }

  return ctx;
}

/** Injectable offscreen canvas factory for deterministic unit tests. */
function createMockCanvasFactory() {
  const created = [];
  const factory = (w, h) => {
    const ctx = createMockCtx();
    const canvas = {
      width: w,
      height: h,
      ctx,
      getContext(type) {
        return type === '2d' ? ctx : null;
      },
    };
    created.push(canvas);
    return canvas;
  };
  return { factory, created };
}

describe('nationSpriteCache — exports & configuration', () => {
  test('ANIMATED_NATION_BUILDINGS contains all 36 expected animated building IDs', () => {
    const expected = [
      'elder_circle',
      'grain_farm',
      'sawmill',
      'brickworks',
      'bronze_foundry',
      'coal_shaft',
      'iron_mine',
      'coal_power_plant',
      'blast_furnace',
      'steel_mill',
      'concrete_plant',
      'vehicle_factory',
      'oil_derrick',
      'oil_refinery',
      'oil_power_plant',
      'prefab_factory',
      'consumer_goods_factory',
      'prefab_panel_block',
      'modern_highrise',
      'electronics_fab',
      'technical_university',
      'research_institute',
      'nuclear_research_lab',
      'nuclear_power_plant',
      'brick_apartments',
      'power_substation',
      'uranium_mine',
      'water_pump_tower',
      'district_heating_plant',
      'construction_office',
      'water_treatment_plant',
      'bauxite_mine',
      'aluminum_smelter',
      'bakery_food_factory',
      'chemical_plant',
      'solar_wind_farm',
    ];
    expect(ANIMATED_NATION_BUILDINGS instanceof Set).toBe(true);
    expect(ANIMATED_NATION_BUILDINGS.size).toBe(expected.length);
    for (const id of expected) {
      expect(ANIMATED_NATION_BUILDINGS.has(id)).toBe(true);
    }
    expect(ANIMATED_NATION_BUILDINGS.has('mudbrick_huts')).toBe(false);
    expect(ANIMATED_NATION_BUILDINGS.has('stone_granary')).toBe(false);
  });
});

describe('nationSpriteCache — static building caching', () => {
  test('mudbrick_huts bakes once across ticks 0..40 and hits cache on every subsequent frame', () => {
    const { factory, created } = createMockCanvasFactory();
    const cache = createNationSpriteCache({ canvasFactory: factory });
    const screenCtx = createMockCtx();

    for (let tick = 0; tick <= 40; tick++) {
      const res = cache.drawCachedBuilding(screenCtx, 'mudbrick_huts', 200, 150, tick);
      expect(res.drawn).toBe(true);
      expect(res.mode).toBe('cached');
      expect(res.hit).toBe(tick > 0);
    }

    const stats = cache.getStats();
    expect(stats.entries).toBe(1);
    expect(stats.misses).toBe(1);
    expect(stats.hits).toBe(40);
    expect(stats.hits).toBeGreaterThanOrEqual(39);
    expect(stats.evictions).toBe(0);
    expect(stats.directFallbacks).toBe(0);
    expect(created.length).toBe(1);

    // Every screen frame used a single drawImage blit at (sx - anchorX, sy - anchorY)
    const drawImageCalls = screenCtx.calls.filter((c) => c.op === 'drawImage');
    expect(drawImageCalls.length).toBe(41);
    expect(drawImageCalls[0].args[1]).toBe(200 - 48);
    expect(drawImageCalls[0].args[2]).toBe(150 - 66);
  });

  test('stone_granary bakes once across ticks 0..40 and hits cache on every subsequent frame', () => {
    const { factory, created } = createMockCanvasFactory();
    const cache = createNationSpriteCache({ canvasFactory: factory });
    const screenCtx = createMockCtx();

    for (let tick = 0; tick <= 40; tick++) {
      const res = cache.drawCachedBuilding(screenCtx, 'stone_granary', 320, 240, tick);
      expect(res.drawn).toBe(true);
      expect(res.mode).toBe('cached');
      expect(res.hit).toBe(tick > 0);
    }

    const stats = cache.getStats();
    expect(stats.entries).toBe(1);
    expect(stats.misses).toBe(1);
    expect(stats.hits).toBe(40);
    expect(stats.hits).toBeGreaterThanOrEqual(39);
    expect(created.length).toBe(1);
  });
});

describe('nationSpriteCache — dynamic per-footprint sizing', () => {
  test('bakes [1,1], [2,1], [2,2], [3,2], and [3,3] footprints into exact unclipped canvas dimensions & anchors', () => {
    const { factory } = createMockCanvasFactory();
    const cache = createNationSpriteCache({ canvasFactory: factory });

    const cases = [
      { id: 'mudbrick_huts', footprint: [1, 1], w: 112, h: 120, anchorX: 56, anchorY: 88 },
      { id: 'bronze_foundry', footprint: [2, 1], w: 160, h: 136, anchorX: 80, anchorY: 96 },
      { id: 'blast_furnace', footprint: [2, 2], w: 192, h: 176, anchorX: 96, anchorY: 124 },
      { id: 'steel_mill', footprint: [3, 2], w: 224, h: 192, anchorX: 112, anchorY: 140 },
      { id: 'nuclear_research_lab', footprint: [3, 3], w: 256, h: 216, anchorX: 128, anchorY: 156 },
    ];

    for (const c of cases) {
      const baked = cache.getOrBake(c.id, 0, { footprint: c.footprint });
      expect(baked).not.toBeNull();
      expect(baked.hit).toBe(false);
      expect(baked.canvas.width).toBe(c.w);
      expect(baked.canvas.height).toBe(c.h);
      expect(baked.anchorX).toBe(c.anchorX);
      expect(baked.anchorY).toBe(c.anchorY);

      const screenCtx = createMockCtx();
      const res = cache.drawCachedBuilding(screenCtx, c.id, 400, 300, 0, { footprint: c.footprint });
      expect(res).toEqual({ drawn: true, mode: 'cached', hit: true });
      const blit = screenCtx.calls.find((call) => call.op === 'drawImage');
      expect(blit.args[1]).toBe(400 - c.anchorX);
      expect(blit.args[2]).toBe(300 - c.anchorY);
    }
  });

  test('differentiates cache keys by footprint and scales [2,2] / [3,3] canvases cleanly', () => {
    const { factory, created } = createMockCanvasFactory();
    const cache = createNationSpriteCache({ canvasFactory: factory });

    const entry1x1 = cache.getOrBake('steel_mill', 0, { footprint: [1, 1] });
    const entry2x2 = cache.getOrBake('steel_mill', 0, { footprint: [2, 2] });
    const entry3x3 = cache.getOrBake('steel_mill', 0, { footprint: [3, 3] });
    const entry2x2Scaled = cache.getOrBake('steel_mill', 0, { footprint: [2, 2], scale: 2 });

    expect(created.length).toBe(4);
    expect(entry1x1.canvas.width).toBe(112);
    expect(entry2x2.canvas.width).toBe(192);
    expect(entry2x2.canvas.height).toBe(176);
    expect(entry3x3.canvas.width).toBe(256);
    expect(entry3x3.canvas.height).toBe(216);
    expect(entry2x2Scaled.canvas.width).toBe(384);
    expect(entry2x2Scaled.canvas.height).toBe(352);
    expect(entry2x2Scaled.anchorX).toBe(192);
    expect(entry2x2Scaled.anchorY).toBe(248);

    // Repeat lookup hits the matching footprint+scale bucket
    expect(cache.getOrBake('steel_mill', 0, { footprint: [3, 3] }).hit).toBe(true);
    expect(cache.getStats().entries).toBe(4);
  });
});

describe('nationSpriteCache — animated building quantization', () => {
  test('oil_derrick quantizes into 8 distinct baked phases and exceeds 90% hit rate over 100 frames', () => {
    const { factory, created } = createMockCanvasFactory();
    const cache = createNationSpriteCache({
      animPhases: 8,
      animStepTicks: 4,
      canvasFactory: factory,
    });
    const screenCtx = createMockCtx();

    for (let tick = 0; tick < 100; tick++) {
      const res = cache.drawCachedBuilding(screenCtx, 'oil_derrick', 180, 120, tick);
      expect(res.drawn).toBe(true);
      expect(res.mode).toBe('cached');
    }

    const stats = cache.getStats();
    expect(stats.entries).toBe(8);
    expect(stats.misses).toBe(8);
    expect(stats.hits).toBe(92);
    expect(stats.hitRate).toBeGreaterThan(0.9);
    expect(created.length).toBe(8);
  });

  test('bronze_foundry quantizes into 8 distinct baked phases and exceeds 90% hit rate over 100 frames', () => {
    const { factory, created } = createMockCanvasFactory();
    const cache = createNationSpriteCache({
      animPhases: 8,
      animStepTicks: 4,
      canvasFactory: factory,
    });
    const screenCtx = createMockCtx();

    for (let tick = 0; tick < 100; tick++) {
      const res = cache.drawCachedBuilding(screenCtx, 'bronze_foundry', 220, 140, tick);
      expect(res.drawn).toBe(true);
      expect(res.mode).toBe('cached');
    }

    const stats = cache.getStats();
    expect(stats.entries).toBe(8);
    expect(stats.misses).toBe(8);
    expect(stats.hits).toBe(92);
    expect(stats.hitRate).toBeGreaterThan(0.9);
    expect(created.length).toBe(8);
  });
});

describe('nationSpriteCache — LRU eviction & clear', () => {
  test('evicts oldest entries cleanly to cap entries <= maxEntries', () => {
    const { factory } = createMockCanvasFactory();
    const maxEntries = 5;
    const cache = createNationSpriteCache({ maxEntries, canvasFactory: factory });
    const allIds = [...EARLY_ERA_BUILDING_IDS, ...MODERN_ERA_BUILDING_IDS];

    for (const id of allIds) {
      const entry = cache.getOrBake(id, 0, 1);
      expect(entry).not.toBeNull();
      expect(cache.getStats().entries).toBeLessThanOrEqual(maxEntries);
    }

    const stats = cache.getStats();
    expect(stats.entries).toBe(maxEntries);
    expect(stats.misses).toBe(allIds.length);
    expect(stats.evictions).toBe(allIds.length - maxEntries);

    // Most recently baked building should still be a cache hit
    const lastId = allIds[allIds.length - 1];
    const recent = cache.getOrBake(lastId, 0, 1);
    expect(recent.hit).toBe(true);

    // Oldest building should have been evicted (miss)
    const oldest = cache.getOrBake(allIds[0], 0, 1);
    expect(oldest.hit).toBe(false);
    expect(cache.getStats().entries).toBe(maxEntries);

    // clear() empties the cache and resets stats
    cache.clear();
    const cleared = cache.getStats();
    expect(cleared.entries).toBe(0);
    expect(cleared.hits).toBe(0);
    expect(cleared.misses).toBe(0);
    expect(cleared.evictions).toBe(0);
    expect(cleared.directFallbacks).toBe(0);
  });
});

describe('nationSpriteCache — headless direct-draw fallback', () => {
  test('falls back smoothly to direct procedural drawing when canvasFactory returns null', () => {
    const cache = createNationSpriteCache({ canvasFactory: () => null });
    const screenCtx = createMockCtx();

    expect(cache.getOrBake('mudbrick_huts', 0, 1)).toBeNull();

    const earlyRes = cache.drawCachedBuilding(screenCtx, 'mudbrick_huts', 100, 100, 5);
    expect(earlyRes).toEqual({ drawn: true, mode: 'direct', hit: false });

    const modernRes = cache.drawCachedBuilding(screenCtx, 'oil_derrick', 140, 120, 12);
    expect(modernRes).toEqual({ drawn: true, mode: 'direct', hit: false });

    const unknownRes = cache.drawCachedBuilding(screenCtx, 'nonexistent_building', 100, 100, 0);
    expect(unknownRes).toEqual({ drawn: false, mode: 'direct', hit: false });

    // Procedural drawing primitives were invoked directly on screenCtx, with zero drawImage blits
    expect(screenCtx.calls.length).toBeGreaterThan(20);
    expect(screenCtx.calls.some((c) => c.op === 'drawImage')).toBe(false);

    const stats = cache.getStats();
    expect(stats.entries).toBe(0);
    expect(stats.directFallbacks).toBe(2);
  });
});

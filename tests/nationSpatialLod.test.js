/**
 * Tests for Creative Performance Track B:
 * Chunked Spatial Hash Index & Zoom-Aware Procedural LOD Renderer
 * (js/renderer/nationSpatialLod.js).
 */
import { describe, test, expect } from 'bun:test';
import {
  CHUNK_SIZE,
  LOD_CATEGORY_COLORS,
  LOD_CATEGORY_SHADES,
  getNationLodTier,
  createNationSpatialIndex,
  drawStrategicLodBuilding,
} from '../js/renderer/nationSpatialLod.js';

/**
 * Lightweight Canvas 2D call-recording mock for verifying draw call counts,
 * finite coordinates, fill colors, and balanced save/restore pairs.
 */
function createMockCtx() {
  const calls = [];
  const stateStack = [];
  const ctx = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
    calls,
  };

  function record(op, args = []) {
    for (const a of args) {
      if (typeof a === 'number' && !Number.isFinite(a)) {
        throw new Error(`Non-finite numeric arg in ${op}: ${a}`);
      }
    }
    calls.push({
      op,
      args,
      fillStyle: ctx.fillStyle,
      strokeStyle: ctx.strokeStyle,
      lineWidth: ctx.lineWidth,
      globalAlpha: ctx.globalAlpha,
    });
  }

  ctx.save = () => {
    stateStack.push({
      fillStyle: ctx.fillStyle,
      strokeStyle: ctx.strokeStyle,
      lineWidth: ctx.lineWidth,
      globalAlpha: ctx.globalAlpha,
    });
    record('save');
  };
  ctx.restore = () => {
    const prev = stateStack.pop();
    if (!prev) throw new Error('Unbalanced restore() call');
    ctx.fillStyle = prev.fillStyle;
    ctx.strokeStyle = prev.strokeStyle;
    ctx.lineWidth = prev.lineWidth;
    ctx.globalAlpha = prev.globalAlpha;
    record('restore');
  };
  ctx.beginPath = () => record('beginPath');
  ctx.moveTo = (x, y) => record('moveTo', [x, y]);
  ctx.lineTo = (x, y) => record('lineTo', [x, y]);
  ctx.closePath = () => record('closePath');
  ctx.fill = () => record('fill');
  ctx.stroke = () => record('stroke');

  ctx.getDepth = () => stateStack.length;
  return ctx;
}

/** Deterministic PRNG (Mulberry32) for reproducible 2,000-building megacity layout. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('nationSpatialLod constants & getNationLodTier', () => {
  test('exports CHUNK_SIZE = 16 and exact Railhead Dispatch LOD_CATEGORY_COLORS', () => {
    expect(CHUNK_SIZE).toBe(16);
    expect(LOD_CATEGORY_COLORS).toEqual({
      housing: '#d4b572',
      extraction: '#c77d4b',
      industry: '#a34230',
      education: '#4a6b7c',
      research: '#e0a12b',
      utilities: '#2e9b63',
      site: '#b8ad9b',
    });
  });

  test('getNationLodTier returns high, medium, and strategic across exact zoom boundaries', () => {
    expect(getNationLodTier(2.0)).toBe('high');
    expect(getNationLodTier(1.0)).toBe('high');
    expect(getNationLodTier(0.95)).toBe('high');

    expect(getNationLodTier(0.949)).toBe('medium');
    expect(getNationLodTier(0.75)).toBe('medium');
    expect(getNationLodTier(0.62)).toBe('medium');

    expect(getNationLodTier(0.619)).toBe('strategic');
    expect(getNationLodTier(0.5)).toBe('strategic');
    expect(getNationLodTier(0.2)).toBe('strategic');
  });
});

describe('createNationSpatialIndex', () => {
  test('indexes 2,000 buildings on a 256x256 map, returns only viewport subset sorted by x + y, skipping >90% offscreen', () => {
    const rng = mulberry32(1337);
    const categories = ['housing', 'extraction', 'industry', 'education', 'research', 'utilities'];
    const buildings = [];

    for (let i = 0; i < 2000; i++) {
      const x = Math.floor(rng() * 256);
      const y = Math.floor(rng() * 256);
      buildings.push({
        id: `nb_${i + 1}`,
        buildingId: 'mudbrick_huts',
        x,
        y,
        category: categories[i % categories.length],
      });
    }

    const index = createNationSpatialIndex(CHUNK_SIZE);
    index.rebuild(buildings, []);

    const stats = index.getStats();
    expect(stats.totalEntities).toBe(2000);
    expect(stats.chunkCount).toBeGreaterThan(100);
    expect(stats.rebuildCount).toBe(1);
    expect(stats.skippedSyncs).toBe(0);

    const visible = index.queryRange(0, 31, 0, 31);
    const expectedCount = buildings.filter(
      (b) => b.x >= 0 && b.x <= 31 && b.y >= 0 && b.y <= 31,
    ).length;

    expect(visible.length).toBe(expectedCount);
    expect(visible.length).toBeGreaterThan(0);
    // Skips >90% of offscreen entities (32x32 is 1/64 = ~1.56% of 256x256)
    expect(visible.length).toBeLessThan(200);

    // Every returned entity lies inside [0..31, 0..31] and is sorted in painter's depth order (x + y)
    for (let i = 0; i < visible.length; i++) {
      const item = visible[i];
      expect(item.x).toBeGreaterThanOrEqual(0);
      expect(item.x).toBeLessThanOrEqual(31);
      expect(item.y).toBeGreaterThanOrEqual(0);
      expect(item.y).toBeLessThanOrEqual(31);
      if (i > 0) {
        expect(item.x + item.y).toBeGreaterThanOrEqual(visible[i - 1].x + visible[i - 1].y);
      }
    }
  });

  test('syncIfChanged skips rebuilds when inputs are unchanged and rebuilds when a building or site is added', () => {
    const buildings = [
      { id: 'nb_1', buildingId: 'mudbrick_huts', x: 4, y: 6, category: 'housing' },
      { id: 'nb_2', buildingId: 'timber_camp', x: 20, y: 12, category: 'extraction' },
    ];
    const sites = [
      { id: 'ns_1', buildingId: 'clay_pit', x: 10, y: 10, progress: 0.25 },
    ];

    const index = createNationSpatialIndex();

    // First sync builds index
    expect(index.syncIfChanged(buildings, sites)).toBe(true);
    expect(index.getStats()).toEqual({
      totalEntities: 3,
      chunkCount: 2,
      rebuildCount: 1,
      skippedSyncs: 0,
    });

    // Repeated steady-state frames skip rebuilds in O(1)
    expect(index.syncIfChanged(buildings, sites)).toBe(false);
    expect(index.syncIfChanged(buildings, sites)).toBe(false);
    expect(index.syncIfChanged(buildings, sites)).toBe(false);
    expect(index.getStats()).toEqual({
      totalEntities: 3,
      chunkCount: 2,
      rebuildCount: 1,
      skippedSyncs: 3,
    });

    // Adding a new completed building triggers rebuild
    buildings.push({ id: 'nb_3', buildingId: 'elder_circle', x: 48, y: 48, category: 'research' });
    expect(index.syncIfChanged(buildings, sites)).toBe(true);
    expect(index.getStats().rebuildCount).toBe(2);
    expect(index.getStats().totalEntities).toBe(4);
    expect(index.getStats().skippedSyncs).toBe(3);

    // Adding a new construction site triggers rebuild
    sites.push({ id: 'ns_2', buildingId: 'stone_granary', x: 64, y: 64, progress: 0.1 });
    expect(index.syncIfChanged(buildings, sites)).toBe(true);
    expect(index.getStats().rebuildCount).toBe(3);
    expect(index.getStats().totalEntities).toBe(5);

    // Mutating last site's progress also triggers rebuild
    sites[sites.length - 1].progress = 0.75;
    expect(index.syncIfChanged(buildings, sites)).toBe(true);
    expect(index.getStats().rebuildCount).toBe(4);

    // Unchanged again -> skips
    expect(index.syncIfChanged(buildings, sites)).toBe(false);
    expect(index.getStats().rebuildCount).toBe(4);
    expect(index.getStats().skippedSyncs).toBe(4);
  });

  test('resolves categories from NATION_BUILDING_BY_ID and tags construction sites with isSite=true', () => {
    const buildings = [
      { id: 'nb_10', buildingId: 'bronze_foundry', x: 3, y: 5 },
    ];
    const sites = [
      { id: 'ns_10', buildingId: 'mudbrick_huts', x: 3, y: 4, progress: 0.4 },
    ];

    const index = createNationSpatialIndex();
    index.rebuild(buildings, sites);

    const items = index.queryRange(0, 15, 0, 15);
    expect(items.length).toBe(2);
    // Painter's depth: mudbrick_huts (1x1 at 3,4 -> 7) before bronze_foundry (2x1 at 3,5 -> (3+1)+5=9)
    expect(items[0].id).toBe('ns_10');
    expect(items[0].isSite).toBe(true);
    expect(items[0].category).toBe('site');

    expect(items[1].id).toBe('nb_10');
    expect(items[1].isSite).toBe(false);
    expect(items[1].category).toBe('industry');
  });

  test('sorts multi-tile buildings by front-most corner (x + fw - 1) + (y + fh - 1)', () => {
    const buildings = [
      // [2,2] footprint at (2, 2) -> front-most corner (3, 3) => depth = 6
      { id: 'nb_2x2', buildingId: 'blast_furnace', x: 2, y: 2 },
      // [1,1] footprint at (3, 2) -> depth = 5 (behind 2x2 front corner)
      { id: 'nb_front_behind', buildingId: 'mudbrick_huts', x: 3, y: 2 },
      // [1,1] footprint at (3, 4) -> depth = 7 (in front of 2x2)
      { id: 'nb_front_after', buildingId: 'mudbrick_huts', x: 3, y: 4 },
    ];

    const index = createNationSpatialIndex();
    index.rebuild(buildings, []);

    const items = index.queryRange(0, 15, 0, 15);
    expect(items.map((it) => it.id)).toEqual([
      'nb_front_behind',
      'nb_2x2',
      'nb_front_after',
    ]);
    expect(items[1].depth).toBe(6);
  });
});

describe('drawStrategicLodBuilding', () => {
  test('emits minimal valid Canvas 2D draw calls with balanced save/restore for each category', () => {
    for (const [category, expectedColor] of Object.entries(LOD_CATEGORY_COLORS)) {
      const ctx = createMockCtx();
      drawStrategicLodBuilding(ctx, 120, 80, category, false);

      expect(ctx.getDepth()).toBe(0);
      const saves = ctx.calls.filter((c) => c.op === 'save').length;
      const restores = ctx.calls.filter((c) => c.op === 'restore').length;
      expect(saves).toBe(1);
      expect(restores).toBe(1);

      const beginPaths = ctx.calls.filter((c) => c.op === 'beginPath').length;
      const fills = ctx.calls.filter((c) => c.op === 'fill');
      expect(beginPaths).toBe(4);
      expect(fills.length).toBe(3);
      const shades = LOD_CATEGORY_SHADES[category];
      expect(fills[0].fillStyle).toBe(shades.top);
      expect(fills[1].fillStyle).toBe(shades.left);
      expect(fills[2].fillStyle).toBe(shades.right);

      // Compact draw call budget (3-face NW-lit isometric prism + outline)
      expect(ctx.calls.length).toBeLessThanOrEqual(36);
    }
  });

  test('renders construction sites using site color and balanced state restore', () => {
    const ctx = createMockCtx();
    drawStrategicLodBuilding(ctx, 200, 140, 'industry', true);

    expect(ctx.getDepth()).toBe(0);
    expect(ctx.globalAlpha).toBe(1);
    const fillCall = ctx.calls.find((c) => c.op === 'fill');
    expect(fillCall).toBeDefined();
    expect(fillCall.fillStyle).toBe(LOD_CATEGORY_SHADES.site.top);
    expect(fillCall.globalAlpha).toBeLessThan(1);
  });

  test('scales strategic LOD diamond span cleanly for multi-tile [2,1], [2,2], and [3,3] footprints', () => {
    function measureXSpan(footprint) {
      const ctx = createMockCtx();
      drawStrategicLodBuilding(ctx, 200, 150, 'industry', false, { footprint });
      expect(ctx.getDepth()).toBe(0);
      expect(ctx.calls.length).toBeLessThanOrEqual(36);
      const xs = ctx.calls
        .filter((c) => c.op === 'moveTo' || c.op === 'lineTo')
        .map((c) => c.args[0]);
      return Math.max(...xs) - Math.min(...xs);
    }

    const span1x1 = measureXSpan([1, 1]);
    const span2x1 = measureXSpan([2, 1]);
    const span2x2 = measureXSpan([2, 2]);
    const span3x3 = measureXSpan([3, 3]);

    expect(span2x1).toBeCloseTo(span1x1 * 1.5, 5);
    expect(span2x2).toBeCloseTo(span1x1 * 2, 5);
    expect(span3x3).toBeCloseTo(span1x1 * 3, 5);
  });
});

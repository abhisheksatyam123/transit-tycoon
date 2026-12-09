/**
 * Package 2 tests: Multi-Tile Scaled Building Renderer (4 construction stages)
 * and Smart Placement Preview Renderer.
 */
import { describe, test, expect } from 'bun:test';
import { drawCityBuildings, resolveCityBuildingMeta, projectFootprint } from '../js/renderer/layers/cityBuildings.js';
import { drawPlacementPreview, formatPreviewLabel } from '../js/renderer/layers/placementPreview.js';

/** Build a lightweight recording mock Canvas2D context. */
function makeMockCtx() {
  const ops = [];
  const fills = [];
  const strokes = [];
  const texts = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const track = (x, y) => {
    if (Number.isFinite(x)) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
    if (Number.isFinite(y)) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  };
  return {
    ops,
    fills,
    strokes,
    texts,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    bounds: () => ({ minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY }),
    save() { ops.push('save'); },
    restore() { ops.push('restore'); },
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo(x, y) { track(x, y); ops.push(['moveTo', x, y]); },
    lineTo(x, y) { track(x, y); ops.push(['lineTo', x, y]); },
    arc(x, y, r) { track(x - r, y - r); track(x + r, y + r); ops.push(['arc', x, y, r]); },
    fillRect(x, y, w, h) {
      track(x, y);
      track(x + w, y + h);
      fills.push(this.fillStyle);
      ops.push(['fillRect', x, y, w, h]);
    },
    strokeRect(x, y, w, h) {
      track(x, y);
      track(x + w, y + h);
      strokes.push(this.strokeStyle);
      ops.push(['strokeRect', x, y, w, h]);
    },
    fill() { fills.push(this.fillStyle); ops.push('fill'); },
    stroke() { strokes.push(this.strokeStyle); ops.push('stroke'); },
    setLineDash(d) { ops.push(['setLineDash', d]); },
    measureText(str) { return { width: String(str).length * 6.5 }; },
    fillText(str, x, y) {
      track(x, y);
      texts.push({ str, x, y });
      ops.push(['fillText', str, x, y]);
    },
  };
}

/** Build a minimal flat map game object for renderer tests. */
function makeMockGame(width = 16, height = 16, tick = 0) {
  const tiles = Array.from({ length: width * height }, () => ({ height: 0, road: 0, building: null }));
  return {
    state: {
      tick,
      map: { width, height, tiles },
    },
    tile(x, y) {
      return tiles[y * width + x];
    },
  };
}

/** Place a multi-tile city building on the mock map. */
function placeCityBuilding(game, ox, oy, spec) {
  const w = spec.w || 1;
  const h = spec.h || 1;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      game.tile(ox + dx, oy + dy).building = {
        type: 'city',
        anchor: dx === 0 && dy === 0,
        originX: ox,
        originY: oy,
        ...spec,
      };
    }
  }
}

const flatHeights = { tileH: () => 0 };
const fullRange = { x0: 0, y0: 0, x1: 15, y1: 15 };

describe('cityBuildings renderer layer', () => {
  test('renders all 4 construction stages (0 excavation, 1 foundation, 2 frame, 3 complete) cleanly without mutating state', () => {
    for (const stage of [0, 1, 2, 3]) {
      const game = makeMockGame(16, 16, 12);
      placeCityBuilding(game, 5, 5, {
        w: 2,
        h: 2,
        floors: 4,
        visualScale: 1,
        stage,
        category: 'commercial',
        colors: { wall: '#94a3b8', roof: '#475569', accent: '#38bdf8' },
      });
      const before = JSON.stringify(game.tile(5, 5).building);
      const ctx = makeMockCtx();

      drawCityBuildings(ctx, game, flatHeights, fullRange);

      expect(ctx.fills.length + ctx.strokes.length).toBeGreaterThan(4);
      expect(JSON.stringify(game.tile(5, 5).building)).toBe(before);
    }
  });

  test('Stage 2 frame animates rotating yellow tower crane across ticks', () => {
    const g1 = makeMockGame(16, 16, 0);
    const g2 = makeMockGame(16, 16, 25);
    const spec = { w: 2, h: 2, floors: 5, visualScale: 1.1, stage: 2 };
    placeCityBuilding(g1, 6, 6, spec);
    placeCityBuilding(g2, 6, 6, spec);

    const ctx1 = makeMockCtx();
    const ctx2 = makeMockCtx();
    drawCityBuildings(ctx1, g1, flatHeights, fullRange);
    drawCityBuildings(ctx2, g2, flatHeights, fullRange);

    expect(ctx1.strokes).toContain('#facc15');
    expect(ctx2.strokes).toContain('#facc15');
    // Jib endpoint coordinates differ between tick 0 and tick 25
    expect(JSON.stringify(ctx1.ops)).not.toBe(JSON.stringify(ctx2.ops));
  });

  test('scales footprints proportionally across 1x1, 2x1, 2x2, and 3x3 and extrudes height by floors * visualScale', () => {
    const configs = [
      { label: '1x1 cottage', w: 1, h: 1, floors: 1, visualScale: 1.0 },
      { label: '2x1 midrise', w: 2, h: 1, floors: 3, visualScale: 1.0 },
      { label: '2x2 office', w: 2, h: 2, floors: 6, visualScale: 1.1 },
      { label: '3x3 skyscraper', w: 3, h: 3, floors: 12, visualScale: 1.2 },
    ];
    const results = configs.map((cfg) => {
      const game = makeMockGame(16, 16, 0);
      placeCityBuilding(game, 4, 4, { ...cfg, stage: 3 });
      const ctx = makeMockCtx();
      drawCityBuildings(ctx, game, flatHeights, fullRange);
      return ctx.bounds();
    });

    // Widths grow with footprint span (w + h)
    expect(results[1].width).toBeGreaterThan(results[0].width);
    expect(results[2].width).toBeGreaterThan(results[1].width);
    expect(results[3].width).toBeGreaterThan(results[2].width);

    // Heights grow proportionally with floors * visualScale
    expect(results[1].height).toBeGreaterThan(results[0].height);
    expect(results[2].height).toBeGreaterThan(results[1].height);
    expect(results[3].height).toBeGreaterThan(results[2].height);
  });

  test('renders 0-floor park as a landscaped green plaza with trees and paths', () => {
    const game = makeMockGame(16, 16, 0);
    placeCityBuilding(game, 5, 5, {
      w: 2,
      h: 2,
      floors: 0,
      visualScale: 1,
      category: 'park',
      stage: 3,
      colors: { wall: '#4f9d4a', roof: '#3f8340', accent: '#d6cfc2' },
    });
    const ctx = makeMockCtx();
    drawCityBuildings(ctx, game, flatHeights, fullRange);

    // Park draws grass turf, pathways, central fountain arcs, and tree canopies
    expect(ctx.fills).toContain('#4f9d4a');
    // canopy palette of drawParkTree (cityBuildings.js) after the e67f3fa landscaped-park rewrite (old '#4caf50' turf is gone)
    const canopy = ['#2f7033', '#3f8c43', '#5bb95e', '#7cd175'];
    expect(ctx.fills.some((f) => canopy.includes(f))).toBe(true);
    const arcCount = ctx.ops.filter((op) => Array.isArray(op) && op[0] === 'arc').length;
    expect(arcCount).toBeGreaterThanOrEqual(6);
  });

  test('gracefully applies safe defaults when optional fields are omitted and resolves from catalog', () => {
    const metaDefault = resolveCityBuildingMeta({ type: 'city', anchor: true });
    expect(metaDefault.w).toBe(1);
    expect(metaDefault.h).toBe(1);
    expect(metaDefault.floors).toBe(2);
    expect(metaDefault.visualScale).toBe(1);
    expect(metaDefault.stage).toBe(3);
    expect(typeof metaDefault.colors.wall).toBe('string');

    const mockCatalog = {
      hospital_3x3: {
        w: 3,
        h: 3,
        floors: 5,
        visualScale: 1.15,
        category: 'civic',
        colors: { wall: '#f1f5f9', roof: '#64748b', accent: '#ef4444' },
      },
    };
    const metaFromCat = resolveCityBuildingMeta({ type: 'city', anchor: true, buildingId: 'hospital_3x3', stage: 'frame' }, mockCatalog);
    expect(metaFromCat.w).toBe(3);
    expect(metaFromCat.h).toBe(3);
    expect(metaFromCat.floors).toBe(5);
    expect(metaFromCat.stage).toBe(2);
    expect(metaFromCat.colors.accent).toBe('#ef4444');

    // Non-anchor tiles and out-of-range tiles are ignored
    const game = makeMockGame(16, 16, 0);
    game.tile(10, 10).building = { type: 'city', anchor: false, w: 1, h: 1 };
    const ctx = makeMockCtx();
    drawCityBuildings(ctx, game, flatHeights, { x0: 0, y0: 0, x1: 5, y1: 5 });
    expect(ctx.fills.length).toBe(0);

    // Footprint projection helper sanity check
    const fp = projectFootprint(2, 2, 2, 1, 0);
    expect(fp.E.x).toBeGreaterThan(fp.N.x);
    expect(fp.W.x).toBeLessThan(fp.N.x);
  });
});

describe('placementPreview renderer layer', () => {
  test('renders ideal (green) placement with road-access indicator and formatted world-space label pill', () => {
    const game = makeMockGame(16, 16, 0);
    // Adjacent road along x = 6
    game.tile(6, 4).road = 5;
    game.tile(6, 5).road = 5;

    const preview = {
      ok: true,
      suitability: 'ideal',
      w: 2,
      h: 2,
      cost: 12000,
      tiles: [
        { x: 4, y: 4 },
        { x: 5, y: 4 },
        { x: 4, y: 5 },
        { x: 5, y: 5 },
      ],
    };
    const ctx = makeMockCtx();
    drawPlacementPreview(ctx, game, flatHeights, preview);

    // Translucent green fill for each of the 4 tiles
    const greenFills = ctx.fills.filter((f) => f === 'rgba(34,197,94,0.34)');
    expect(greenFills.length).toBe(4);
    // Crisp green perimeter outline
    expect(ctx.strokes).toContain('#22c55e');
    // Road-access indicator dots/arrows (sky blue #38bdf8)
    expect(ctx.fills).toContain('#38bdf8');
    // Label pill text includes size, cost, and suitability
    expect(ctx.texts.length).toBe(1);
    expect(ctx.texts[0].str).toContain('2×2');
    expect(ctx.texts[0].str).toContain('12,000');
    expect(ctx.texts[0].str).toContain('ideal');
  });

  test('renders fair (amber) placement with amber fill and border', () => {
    const game = makeMockGame(16, 16, 0);
    const preview = {
      ok: true,
      suitability: 'fair',
      w: 2,
      h: 1,
      cost: 4500,
      tiles: [
        { x: 3, y: 3 },
        { x: 4, y: 3 },
      ],
    };
    const ctx = makeMockCtx();
    drawPlacementPreview(ctx, game, flatHeights, preview);

    expect(ctx.fills.filter((f) => f === 'rgba(245,158,11,0.34)').length).toBe(2);
    expect(ctx.strokes).toContain('#f59e0b');
    expect(ctx.texts[0].str).toBe(formatPreviewLabel(preview, 2, 1));
    expect(ctx.texts[0].str).toContain('fair');
  });

  test('renders invalid (!ok) placement in red with error message and safely no-ops on null preview', () => {
    const game = makeMockGame(16, 16, 0);
    const preview = {
      ok: false,
      w: 3,
      h: 3,
      error: 'Blocked by water',
      tiles: [
        { x: 2, y: 2 },
        { x: 3, y: 2 },
        { x: 4, y: 2 },
        { x: 2, y: 3 },
        { x: 3, y: 3 },
        { x: 4, y: 3 },
        { x: 2, y: 4 },
        { x: 3, y: 4 },
        { x: 4, y: 4 },
      ],
    };
    const ctx = makeMockCtx();
    drawPlacementPreview(ctx, game, flatHeights, preview);

    expect(ctx.fills.filter((f) => f === 'rgba(239,68,68,0.38)').length).toBe(9);
    expect(ctx.strokes).toContain('#ef4444');
    expect(ctx.texts[0].str).toContain('3×3');
    expect(ctx.texts[0].str).toContain('Blocked by water');

    // Null / empty preview is a safe no-op
    const emptyCtx = makeMockCtx();
    drawPlacementPreview(emptyCtx, game, flatHeights, null);
    drawPlacementPreview(emptyCtx, game, flatHeights, { ok: true, tiles: [] });
    expect(emptyCtx.ops.length).toBe(0);
  });
});

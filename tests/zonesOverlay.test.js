/**
 * Package 3 (Round 11) tests:
 *   - R/C/I Zone Overlay Renderer (`js/renderer/layers/zonesOverlay.js`)
 */
import { describe, test, expect } from 'bun:test';
import { ZONE_COLORS, drawZonesOverlay } from '../js/renderer/layers/zonesOverlay.js';

/** Build a lightweight recording mock Canvas2D context. */
function makeMockCtx() {
  const ops = [];
  const fills = [];
  const strokes = [];
  const texts = [];
  const dashes = [];
  const arcs = [];
  const moves = [];
  return {
    ops,
    fills,
    strokes,
    texts,
    dashes,
    arcs,
    moves,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() { ops.push('save'); },
    restore() { ops.push('restore'); },
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo(x, y) { moves.push({ x, y }); ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    arc(x, y, r) { arcs.push({ x, y, r, fillStyle: this.fillStyle }); ops.push(['arc', x, y, r]); },
    fill() { fills.push(this.fillStyle); ops.push('fill'); },
    stroke() { strokes.push(this.strokeStyle); ops.push('stroke'); },
    setLineDash(d) { dashes.push(Array.isArray(d) ? [...d] : d); ops.push(['setLineDash', d]); },
    fillText(str, x, y) {
      texts.push({ str, x, y, fillStyle: this.fillStyle });
      ops.push(['fillText', str, x, y]);
    },
  };
}

/** Build a minimal flat map game object for renderer tests. */
function makeMockGame(width = 64, height = 64, tick = 0) {
  const tiles = Array.from({ length: width * height }, () => ({
    height: 0,
    road: 0,
    building: null,
  }));
  return {
    state: {
      tick,
      map: { width, height, tiles },
      cityBuildings: [],
    },
    tile(x, y) {
      return tiles[y * width + x];
    },
  };
}

/** Register a city building on both `state.cityBuildings` and `map.tiles`. */
function addCityBuilding(game, buildingId, ox, oy, w = 2, h = 2, stage = 3) {
  const id = game.state.cityBuildings.length + 1;
  game.state.cityBuildings.push({
    id,
    buildingId,
    originX: ox,
    originY: oy,
    w,
    h,
    stage,
  });
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      game.tile(ox + dx, oy + dy).building = {
        type: 'city',
        id,
        buildingId,
        originX: ox,
        originY: oy,
        w,
        h,
        anchor: dx === 0 && dy === 0,
        stage,
      };
    }
  }
}

const flatHeights = { tileH: () => 0 };

describe('zonesOverlay renderer layer', () => {
  test('exports exact ZONE_COLORS palette for R, C, and I', () => {
    expect(ZONE_COLORS.R).toEqual({ fill: 'rgba(34, 197, 94, 0.28)', stroke: '#16a34a', label: 'R' });
    expect(ZONE_COLORS.C).toEqual({ fill: 'rgba(56, 189, 248, 0.28)', stroke: '#0284c7', label: 'C' });
    expect(ZONE_COLORS.I).toEqual({ fill: 'rgba(245, 158, 11, 0.28)', stroke: '#d97706', label: 'I' });
  });

  test('draws R/C/I diamonds, dashed borders, and micro-labels while skipping developed tiles and out-of-range tiles', () => {
    const game = makeMockGame(16, 16, 0);
    game.tile(2, 2).zone = 'R';
    game.tile(3, 2).zone = 'C';
    game.tile(4, 2).zone = 'I';
    // Developed zoned tile must be skipped
    game.tile(5, 2).zone = 'R';
    game.tile(5, 2).building = { type: 'city', buildingId: 'cottage', stage: 3 };
    // Out-of-range zoned tile must be skipped
    game.tile(14, 14).zone = 'I';

    const before = JSON.stringify(game.state);
    const ctx = makeMockCtx();

    drawZonesOverlay(ctx, game, flatHeights, { x0: 0, y0: 0, x1: 8, y1: 8 });

    // Exactly 3 undeveloped zoned tiles inside range
    expect(ctx.texts.map((t) => t.str)).toEqual(['R', 'C', 'I']);
    expect(ctx.fills).toContain(ZONE_COLORS.R.fill);
    expect(ctx.fills).toContain(ZONE_COLORS.C.fill);
    expect(ctx.fills).toContain(ZONE_COLORS.I.fill);
    expect(ctx.strokes).toContain(ZONE_COLORS.R.stroke);
    expect(ctx.strokes).toContain(ZONE_COLORS.C.stroke);
    expect(ctx.strokes).toContain(ZONE_COLORS.I.stroke);
    expect(ctx.dashes.some((d) => Array.isArray(d) && d.length === 2 && d[0] > 0)).toBe(true);

    // Zero state mutation
    expect(JSON.stringify(game.state)).toBe(before);
  });

  test('respects heights.tileH elevation offset when projecting diamonds', () => {
    const game = makeMockGame(8, 8, 0);
    game.tile(3, 3).zone = 'C';

    const ctxFlat = makeMockCtx();
    const ctxHigh = makeMockCtx();

    drawZonesOverlay(ctxFlat, game, { tileH: () => 0 }, { x0: 0, y0: 0, x1: 7, y1: 7 });
    drawZonesOverlay(ctxHigh, game, { tileH: () => 2 }, { x0: 0, y0: 0, x1: 7, y1: 7 });

    expect(ctxFlat.texts.length).toBe(1);
    expect(ctxHigh.texts.length).toBe(1);
    expect(ctxHigh.texts[0].x).toBe(ctxFlat.texts[0].x);
    expect(ctxHigh.texts[0].y).toBe(ctxFlat.texts[0].y - 16); // 2 * HEIGHT_STEP (8)
  });
});

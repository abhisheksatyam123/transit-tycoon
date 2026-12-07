import { describe, test, expect } from 'bun:test';
import {
  EARLY_ERA_BUILDING_IDS,
  drawIsoBox,
  drawEarlyConstructionSite,
  drawEarlyNationBuilding,
} from '../js/renderer/nationArtEarly.js';

const EXPECTED_EARLY_IDS = [
  'timber_camp',
  'flint_quarry',
  'clay_pit',
  'mudbrick_huts',
  'elder_circle',
  'copper_mine',
  'bronze_foundry',
  'stone_granary',
  'coal_shaft',
  'iron_mine',
  'masonry_school',
  'grain_farm',
  'sawmill',
  'brickworks',
  'water_well',
  'village_market',
  'storage_yard',
  'water_pump_tower',
  'bakery_food_factory',
];

const ALLOWED_METHODS = new Set([
  'save',
  'restore',
  'beginPath',
  'moveTo',
  'lineTo',
  'closePath',
  'arc',
  'ellipse',
  'rect',
  'fill',
  'stroke',
  'fillRect',
  'strokeRect',
]);

/**
 * Lightweight CanvasRenderingContext2D call-recording mock.
 * Tracks every method invocation, numeric argument validity, alpha changes, and save/restore balance.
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
    if (prev) {
      ctx.fillStyle = prev.fillStyle;
      ctx.strokeStyle = prev.strokeStyle;
      ctx.lineWidth = prev.lineWidth;
      ctx.globalAlpha = prev.globalAlpha;
    }
    record('restore');
  };
  ctx.beginPath = () => record('beginPath');
  ctx.moveTo = (x, y) => record('moveTo', [x, y]);
  ctx.lineTo = (x, y) => record('lineTo', [x, y]);
  ctx.closePath = () => record('closePath');
  ctx.arc = (x, y, r, sa, ea, ccw) => record('arc', [x, y, r, sa, ea, !!ccw]);
  ctx.ellipse = (x, y, rx, ry, rot, sa, ea, ccw) =>
    record('ellipse', [x, y, rx, ry, rot, sa, ea, !!ccw]);
  ctx.rect = (x, y, w, h) => record('rect', [x, y, w, h]);
  ctx.fill = () => record('fill');
  ctx.stroke = () => record('stroke');
  ctx.fillRect = (x, y, w, h) => record('fillRect', [x, y, w, h]);
  ctx.strokeRect = (x, y, w, h) => record('strokeRect', [x, y, w, h]);

  return ctx;
}

/** Serialize recorded geometry & alpha calls for deterministic frame comparison. */
function snapshotCalls(calls) {
  return JSON.stringify(
    calls.map((c) => ({
      op: c.op,
      args: c.args.map((a) => (typeof a === 'number' ? Math.round(a * 1000) / 1000 : a)),
      alpha: Math.round(c.globalAlpha * 1000) / 1000,
    })),
  );
}

describe('nationArtEarly — Art Track A isometric renderer', () => {
  test('EARLY_ERA_BUILDING_IDS exports all 19 early-era building IDs', () => {
    expect(Array.isArray(EARLY_ERA_BUILDING_IDS)).toBe(true);
    expect(EARLY_ERA_BUILDING_IDS.length).toBe(19);
    expect([...EARLY_ERA_BUILDING_IDS]).toEqual(EXPECTED_EARLY_IDS);
  });

  test('drawIsoBox emits 3 isometric faces with valid path, fill, and stroke operations', () => {
    const ctx = createMockCtx();
    drawIsoBox(ctx, 120, 80, 24, 20, 14, '#cdc4b4', '#b8ad9b', '#8c816f', '#23201c');

    const fills = ctx.calls.filter((c) => c.op === 'fill');
    const strokes = ctx.calls.filter((c) => c.op === 'stroke');
    const begins = ctx.calls.filter((c) => c.op === 'beginPath');

    expect(fills.length).toBe(3);
    expect(strokes.length).toBe(3);
    expect(begins.length).toBe(3);
    for (const c of ctx.calls) {
      expect(ALLOWED_METHODS.has(c.op)).toBe(true);
    }
  });

  test('every ID in EARLY_ERA_BUILDING_IDS returns true and emits valid Canvas2D ops', () => {
    for (const id of EARLY_ERA_BUILDING_IDS) {
      const ctx = createMockCtx();
      const drawn = drawEarlyNationBuilding(ctx, id, 200, 150, 0);
      expect(drawn).toBe(true);

      const paintOps = ctx.calls.filter(
        (c) => c.op === 'fill' || c.op === 'stroke' || c.op === 'fillRect' || c.op === 'strokeRect',
      );
      const pathOps = ctx.calls.filter((c) => c.op === 'beginPath');
      const saves = ctx.calls.filter((c) => c.op === 'save').length;
      const restores = ctx.calls.filter((c) => c.op === 'restore').length;

      expect(paintOps.length).toBeGreaterThan(5);
      expect(pathOps.length).toBeGreaterThan(3);
      expect(saves).toBe(restores);

      for (const c of ctx.calls) {
        expect(ALLOWED_METHODS.has(c.op)).toBe(true);
      }
    }
  });

  test('unknown or modern building IDs return false without drawing', () => {
    for (const badId of ['blast_furnace', 'modern_highrise', 'steel_mill', 'nonexistent', '', null]) {
      const ctx = createMockCtx();
      const drawn = drawEarlyNationBuilding(ctx, badId, 100, 100, 0);
      expect(drawn).toBe(false);
      expect(ctx.calls.length).toBe(0);
    }
  });

  test('animated buildings produce measurably different geometry/alpha at tick 0 vs tick 15', () => {
    for (const id of ['elder_circle', 'bronze_foundry', 'coal_shaft', 'iron_mine', 'grain_farm', 'sawmill', 'brickworks']) {
      const ctx0 = createMockCtx();
      const ctx15 = createMockCtx();

      expect(drawEarlyNationBuilding(ctx0, id, 160, 120, 0)).toBe(true);
      expect(drawEarlyNationBuilding(ctx15, id, 160, 120, 15)).toBe(true);

      expect(snapshotCalls(ctx0.calls)).not.toBe(snapshotCalls(ctx15.calls));
    }
  });

  test('drawEarlyConstructionSite renders all 4 phases with increasing geometry complexity', () => {
    const stages = [0.1, 0.4, 0.7, 0.95];
    const opCounts = [];

    for (const progress of stages) {
      const ctx = createMockCtx();
      drawEarlyConstructionSite(ctx, 180, 140, progress, 6);

      const saves = ctx.calls.filter((c) => c.op === 'save').length;
      const restores = ctx.calls.filter((c) => c.op === 'restore').length;
      expect(saves).toBe(restores);

      // Diegetic progress bar uses fillRect/strokeRect
      const rectOps = ctx.calls.filter((c) => c.op === 'fillRect' || c.op === 'strokeRect');
      expect(rectOps.length).toBeGreaterThanOrEqual(4);

      for (const c of ctx.calls) {
        expect(ALLOWED_METHODS.has(c.op)).toBe(true);
      }

      opCounts.push(ctx.calls.length);
    }

    // Strictly increasing geometry complexity across the 4 construction stages
    expect(opCounts[1]).toBeGreaterThan(opCounts[0]);
    expect(opCounts[2]).toBeGreaterThan(opCounts[1]);
    expect(opCounts[3]).toBeGreaterThan(opCounts[2]);
  });

  test('supports parameterized tileW/tileH and scale options without error', () => {
    const ctxDefault = createMockCtx();
    const ctxScaled = createMockCtx();

    expect(drawEarlyNationBuilding(ctxDefault, 'stone_granary', 100, 100, 0)).toBe(true);
    expect(
      drawEarlyNationBuilding(ctxScaled, 'stone_granary', 100, 100, 0, { tileW: 96, tileH: 48 }),
    ).toBe(true);

    expect(snapshotCalls(ctxDefault.calls)).not.toBe(snapshotCalls(ctxScaled.calls));
  });

  test('scales [2, 1] and [2, 2] building plinths cleanly via opts.footprint', () => {
    for (const id of ['timber_camp', 'flint_quarry', 'clay_pit', 'copper_mine', 'bronze_foundry', 'masonry_school', 'grain_farm', 'sawmill', 'brickworks']) {
      const ctx1x1 = createMockCtx();
      const ctx2x1 = createMockCtx();
      const ctx2x2 = createMockCtx();

      expect(drawEarlyNationBuilding(ctx1x1, id, 200, 150, 0, { footprint: [1, 1] })).toBe(true);
      expect(drawEarlyNationBuilding(ctx2x1, id, 200, 150, 0, { footprint: [2, 1] })).toBe(true);
      expect(drawEarlyNationBuilding(ctx2x2, id, 200, 150, 0, { footprint: [2, 2] })).toBe(true);

      expect(snapshotCalls(ctx2x1.calls)).not.toBe(snapshotCalls(ctx1x1.calls));
      expect(snapshotCalls(ctx2x2.calls)).not.toBe(snapshotCalls(ctx2x1.calls));
    }
  });
});

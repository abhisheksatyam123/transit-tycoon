import { describe, test, expect } from 'bun:test';
import {
  drawWarmEmissivePools,
  drawTimeOfDayColorGrade,
  nightEmissiveFactor,
} from '../js/renderer/layers/colorGradePass.js';
import { sampleTimeOfDayGrade } from '../js/renderer/timeOfDayGrade.js';

/**
 * Lightweight recording Canvas 2D mock context.
 * Tracks save/restore stack balance, composite operations, gradient creation, and draw calls.
 */
function createRecordingCtx({ withGradients = true } = {}) {
  const stack = [];
  const ops = [];

  const ctx = {
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '#000',
    saveCount: 0,
    restoreCount: 0,
    ops,
    save() {
      this.saveCount++;
      stack.push({
        globalCompositeOperation: this.globalCompositeOperation,
        globalAlpha: this.globalAlpha,
        fillStyle: this.fillStyle,
      });
      ops.push({ op: 'save' });
    },
    restore() {
      this.restoreCount++;
      const prev = stack.pop();
      if (prev) {
        this.globalCompositeOperation = prev.globalCompositeOperation;
        this.globalAlpha = prev.globalAlpha;
        this.fillStyle = prev.fillStyle;
      }
      ops.push({ op: 'restore' });
    },
    beginPath() {
      ops.push({ op: 'beginPath' });
    },
    moveTo(x, y) {
      ops.push({ op: 'moveTo', x, y });
    },
    lineTo(x, y) {
      ops.push({ op: 'lineTo', x, y });
    },
    quadraticCurveTo(cpx, cpy, x, y) {
      ops.push({ op: 'quadraticCurveTo', cpx, cpy, x, y });
    },
    closePath() {
      ops.push({ op: 'closePath' });
    },
    arc(x, y, r, s, e) {
      ops.push({ op: 'arc', x, y, r, s, e, gco: this.globalCompositeOperation, fillStyle: this.fillStyle });
    },
    fill() {
      ops.push({ op: 'fill', gco: this.globalCompositeOperation, fillStyle: this.fillStyle, alpha: this.globalAlpha });
    },
    fillRect(x, y, w, h) {
      ops.push({ op: 'fillRect', x, y, w, h, gco: this.globalCompositeOperation, fillStyle: this.fillStyle, alpha: this.globalAlpha });
    },
  };

  if (withGradients) {
    ctx.createLinearGradient = (x0, y0, x1, y1) => {
      const grad = { type: 'linear', x0, y0, x1, y1, stops: [] };
      grad.addColorStop = (offset, color) => { grad.stops.push({ offset, color }); };
      ops.push({ op: 'createLinearGradient', grad });
      return grad;
    };
    ctx.createRadialGradient = (x0, y0, r0, x1, y1, r1) => {
      const grad = { type: 'radial', x0, y0, r0, x1, y1, r1, stops: [] };
      grad.addColorStop = (offset, color) => { grad.stops.push({ offset, color }); };
      ops.push({ op: 'createRadialGradient', grad });
      return grad;
    };
  }

  return ctx;
}

const NIGHT_GRADE = {
  ambientRgb: [28, 44, 84],
  ambientAlpha: 0.42,
  keyLightRgb: [255, 198, 132],
  keyAlpha: 0.14,
  shadowRgb: [16, 24, 48],
  neutralWashRgb: [120, 126, 138],
  neutralWashAlpha: 0.06,
  vignetteAlpha: 0.34,
  keyAngleRad: Math.PI * 0.25,
  emissiveStrength: 1.0,
};

function makeState() {
  return {
    map: {
      width: 32,
      height: 32,
      tiles: new Array(32 * 32).fill(null).map(() => ({ height: 0 })),
    },
    nationBuildings: [
      { id: 101, buildingId: 'forge', x: 5, y: 6 },
      { id: 102, buildingId: 'granary', x: 8, y: 8 },
      { id: 103, buildingId: 'forge', x: 25, y: 25 }, // outside [0..12] range
    ],
    vehicles: [
      { id: 1, kind: 'train', state: 'running', tx: 6, ty: 7 },
      { id: 2, kind: 'road', state: 'running', x: 9, y: 9 },
      { id: 3, kind: 'train', state: 'depot', tx: 6, ty: 7 }, // in depot -> skipped
      { id: 4, kind: 'aircraft', state: 'running', tx: 7, ty: 7 }, // aircraft -> skipped
      { id: 5, kind: 'road', state: 'running', tx: 28, ty: 28 }, // outside range -> skipped
    ],
  };
}

function mockProfileFn(bid) {
  if (bid === 'forge') {
    return { colorRgb: [255, 168, 72], radius: 34, intensity: 0.85, flicker: 0.12 };
  }
  return null; // unlit buildings (e.g. granary)
}

describe('drawTimeOfDayColorGrade', () => {
  test('applies 4 split-tone layers + nocturnal lunar sheen (5 at emissive 1.0) with multiply/soft-light blend modes (no source-over haze) and balanced save/restore', () => {
    const ctx = createRecordingCtx({ withGradients: true });
    const res = drawTimeOfDayColorGrade(ctx, NIGHT_GRADE, { width: 1280, height: 720 });

    // Night (emissive > 0.45, not overcast, not horizon) adds the Wave 38 lunar rim-light sheen layer (bf331fe).
    expect(res).toEqual({ applied: true, layers: 5 });
    expect(ctx.saveCount).toBe(1);
    expect(ctx.restoreCount).toBe(1);
    expect(ctx.globalCompositeOperation).toBe('source-over');
    expect(ctx.globalAlpha).toBe(1);

    const rects = ctx.ops.filter((o) => o.op === 'fillRect');
    expect(rects.length).toBe(5);
    expect(rects[0].gco).toBe('multiply');
    expect(rects[1].gco).toBe('soft-light');
    expect(rects[1].fillStyle.type).toBe('linear');
    expect(rects[2].gco).toBe('soft-light');
    expect(rects[2].fillStyle.type).toBe('linear'); // lunar rim-light sheen
    expect(rects[3].gco).toBe('soft-light'); // neutral wash
    expect(rects[4].gco).toBe('multiply');
    expect(rects[4].fillStyle.type).toBe('radial');

    // Never use milky source-over washes that lift dark asphalt into grey/purple
    for (const r of rects) {
      expect(r.gco).not.toBe('source-over');
    }

    // Ambient shadow should never crush to pure black
    expect(rects[0].fillStyle).not.toContain('rgba(0, 0, 0');
  });

  test('safely no-ops on zero-size or invalid viewports and missing inputs', () => {
    const ctx = createRecordingCtx();
    expect(drawTimeOfDayColorGrade(ctx, NIGHT_GRADE, { width: 0, height: 720 })).toEqual({ applied: false, layers: 0 });
    expect(drawTimeOfDayColorGrade(ctx, NIGHT_GRADE, { width: 1280, height: 0 })).toEqual({ applied: false, layers: 0 });
    expect(drawTimeOfDayColorGrade(ctx, NIGHT_GRADE, { width: -10, height: 500 })).toEqual({ applied: false, layers: 0 });
    expect(drawTimeOfDayColorGrade(ctx, null, { width: 1280, height: 720 })).toEqual({ applied: false, layers: 0 });
    expect(drawTimeOfDayColorGrade(null, NIGHT_GRADE, { width: 1280, height: 720 })).toEqual({ applied: false, layers: 0 });

    expect(ctx.saveCount).toBe(0);
    expect(ctx.restoreCount).toBe(0);
    expect(ctx.ops.length).toBe(0);
  });

  test('supports minimal mock contexts without gradient helpers and partial grade defaults', () => {
    const ctx = createRecordingCtx({ withGradients: false });
    const res = drawTimeOfDayColorGrade(ctx, { ambientAlpha: 0.25 }, { width: 800, height: 600 });

    expect(res).toEqual({ applied: true, layers: 4 });
    expect(ctx.saveCount).toBe(1);
    expect(ctx.restoreCount).toBe(1);
    expect(ctx.ops.filter((o) => o.op === 'fillRect').length).toBe(4);
  });
});

describe('drawWarmEmissivePools', () => {
  test('skips drawing when emissiveStrength <= 0.05 (midday)', () => {
    const ctx = createRecordingCtx();
    const state = makeState();
    const range = { x0: 0, x1: 31, y0: 0, y1: 31 };

    const r1 = drawWarmEmissivePools(ctx, state, null, range, { emissiveStrength: 0 }, mockProfileFn, 10);
    const r2 = drawWarmEmissivePools(ctx, state, null, range, { emissiveStrength: 0.05 }, mockProfileFn, 10);

    expect(r1).toEqual({ poolsDrawn: 0 });
    expect(r2).toEqual({ poolsDrawn: 0 });
    expect(ctx.saveCount).toBe(0);
    expect(ctx.restoreCount).toBe(0);
    expect(ctx.ops.length).toBe(0);
  });

  test('draws warm pools for lit nation buildings and running ground vehicles at night with range culling', () => {
    const ctx = createRecordingCtx({ withGradients: true });
    const state = makeState();
    const range = { x0: 0, x1: 12, y0: 0, y1: 12 };

    const res = drawWarmEmissivePools(ctx, state, null, range, NIGHT_GRADE, mockProfileFn, 42);

    // 1 visible lit forge + 1 visible running train + 1 visible running road vehicle = 3 pools
    // (granary is unlit, depot train & aircraft skipped, far forge & far road vehicle culled)
    expect(res).toEqual({ poolsDrawn: 3 });
    expect(ctx.saveCount).toBe(1);
    expect(ctx.restoreCount).toBe(1);
    expect(ctx.globalCompositeOperation).toBe('source-over');
    expect(ctx.globalAlpha).toBe(1);

    const fills = ctx.ops.filter((o) => o.op === 'fill');
    expect(fills.length).toBe(3);
    for (const f of fills) {
      expect(f.gco).toBe('lighter');
      expect(f.fillStyle.type).toBe('radial');
    }
    // Headlamp pools should use warm [242, 212, 146]
    expect(fills[1].fillStyle.stops[0].color).toContain('rgba(242, 212, 146');
    expect(fills[2].fillStyle.stops[0].color).toContain('rgba(242, 212, 146');
  });

  test('supports minX/maxX/minY/maxY range format and minimal arc-only fallback context', () => {
    const ctx = createRecordingCtx({ withGradients: false });
    const state = makeState();
    const range = { minX: 0, maxX: 12, minY: 0, maxY: 12 };

    const res = drawWarmEmissivePools(ctx, state, null, range, NIGHT_GRADE, mockProfileFn, 15);

    expect(res).toEqual({ poolsDrawn: 3 });
    expect(ctx.saveCount).toBe(1);
    expect(ctx.restoreCount).toBe(1);
    expect(ctx.globalCompositeOperation).toBe('source-over');
    // Fallback draws 2 layered translucent arcs per pool
    expect(ctx.ops.filter((o) => o.op === 'arc').length).toBe(6);
    expect(ctx.ops.filter((o) => o.op === 'fill').length).toBe(6);
  });

  test('uses deterministic tick flicker without randomness', () => {
    const state = {
      map: { width: 16, height: 16, tiles: new Array(256).fill({ height: 0 }) },
      nationBuildings: [{ id: 7, buildingId: 'forge', x: 4, y: 4 }],
      vehicles: [],
    };
    const range = { x0: 0, x1: 15, y0: 0, y1: 15 };

    const ctxA = createRecordingCtx({ withGradients: true });
    const ctxB = createRecordingCtx({ withGradients: true });
    const ctxC = createRecordingCtx({ withGradients: true });

    drawWarmEmissivePools(ctxA, state, null, range, NIGHT_GRADE, mockProfileFn, 20);
    drawWarmEmissivePools(ctxB, state, null, range, NIGHT_GRADE, mockProfileFn, 20);
    drawWarmEmissivePools(ctxC, state, null, range, NIGHT_GRADE, mockProfileFn, 27);

    const stopA = ctxA.ops.find((o) => o.op === 'fill').fillStyle.stops[0].color;
    const stopB = ctxB.ops.find((o) => o.op === 'fill').fillStyle.stops[0].color;
    const stopC = ctxC.ops.find((o) => o.op === 'fill').fillStyle.stops[0].color;

    expect(stopA).toBe(stopB);
    expect(stopA).not.toBe(stopC);
  });

  test('emits pools only at night (zero pools during dawn, morning, midday, and golden hour sunset)', () => {
    const state = makeState();
    const range = { x0: 0, x1: 12, y0: 0, y1: 12 };

    for (const hour of [5.5, 9.0, 13.0, 17.5, 18.5]) {
      expect(nightEmissiveFactor(hour)).toBe(0);
      const ctx = createRecordingCtx({ withGradients: true });
      const grade = sampleTimeOfDayGrade(hour);
      const res = drawWarmEmissivePools(ctx, state, null, range, grade, mockProfileFn, 10);
      expect(res.poolsDrawn).toBe(0);
    }

    for (const hour of [20.0, 0.0, 2.0]) {
      expect(nightEmissiveFactor(hour)).toBe(1);
      const ctx = createRecordingCtx({ withGradients: true });
      const grade = sampleTimeOfDayGrade(hour);
      const res = drawWarmEmissivePools(ctx, state, null, range, grade, mockProfileFn, 10);
      expect(res.poolsDrawn).toBeGreaterThan(0);
    }
  });

  test('draws directional linear-gradient headlight cones onto road/track from leadSegments at night', () => {
    const state = {
      map: { width: 16, height: 16, tiles: new Array(256).fill({ height: 0 }) },
      nationBuildings: [],
      vehicles: [],
    };
    const range = { x0: 0, x1: 15, y0: 0, y1: 15 };
    const ctx = createRecordingCtx({ withGradients: true });
    const res = drawWarmEmissivePools(ctx, state, null, range, NIGHT_GRADE, mockProfileFn, 10, {
      leadSegments: [
        { sx: 100, sy: 100, ux: 0.89, uy: 0.45, isTrain: false, isMaglev: false },
        { sx: 160, sy: 120, ux: -0.89, uy: 0.45, isTrain: true, isMaglev: false },
      ],
    });

    // Per segment: one directional cone (linear gradient) + one rear tail-light radial pool.
    expect(res).toEqual({ poolsDrawn: 4 });
    const fills = ctx.ops.filter((o) => o.op === 'fill');
    const cones = fills.filter((f) => f.fillStyle.type === 'linear');
    expect(cones.length).toBe(2);
    for (const f of cones) {
      expect(f.gco).toBe('lighter');
    }
    expect(ctx.ops.filter((o) => o.op === 'moveTo').length).toBe(2);
  });
});

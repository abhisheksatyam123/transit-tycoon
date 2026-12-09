/**
 * Vector farm fields (js/renderer/pack/fields.js): in vector ground style a field tile is a crop-coloured
 * diamond with banded furrow rows and a hedge only on edges that border a non-field tile (no pack sprite).
 */
import { test, expect, describe } from 'bun:test';
import { drawOgfxField } from '../js/renderer/pack/fields.js';
import { setGroundStyle } from '../js/renderer/svg/infrastructure/groundSvg.js';

/** Minimal recording 2D context for the vector field path. */
function mockCtx() {
  const calls = { fills: 0, strokes: 0, clips: 0, saves: 0, restores: 0, strokeStyles: [] };
  return {
    calls,
    fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1,
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, fillRect() {}, arc() {},
    save() { calls.saves++; }, restore() { calls.restores++; }, clip() { calls.clips++; },
    fill() { calls.fills++; }, stroke() { calls.strokes++; calls.strokeStyles.push(this.strokeStyle); },
  };
}

function withVectorGround(fn) {
  const savedP = globalThis.Path2D, savedD = globalThis.document;
  globalThis.Path2D = class { constructor(d) { this.d = d; } };
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => mockCtx() }) };
  try {
    setGroundStyle('vector');
    return fn();
  } finally {
    setGroundStyle('vector');
    if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
    if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
  }
}

describe('vector farm fields', () => {
  test('interior field: crop fill + furrow rows, no hedge (neighbours are fields too)', () => {
    withVectorGround(() => {
      const ctx = mockCtx();
      expect(drawOgfxField(ctx, 10, 10, 0, 0, () => true)).toBe(true);
      expect(ctx.calls.fills).toBeGreaterThanOrEqual(1); // crop base diamond (+ optional props/bales)
      expect(ctx.calls.strokes).toBeGreaterThanOrEqual(2); // furrow bands + ridge highlights
      expect(ctx.calls.clips).toBeGreaterThanOrEqual(1); // rows clipped to the diamond
      // no hedge/border colours on an interior tile (hedgerow dark/light, stone wall, timber fence)
      const borderColours = ['#3f6128', '#6b913f', '#54504a', '#7c5c3b', '#9a7852'];
      expect(ctx.calls.strokeStyles.filter((c) => borderColours.includes(c))).toEqual([]);
      expect(ctx.calls.saves).toBe(1);
      expect(ctx.calls.restores).toBe(1);
    });
  });

  test('boundary field: one non-field edge adds the dark+light hedge strokes', () => {
    withVectorGround(() => {
      const ctx = mockCtx();
      // the tile east (+x) is not a field; all others are
      const isField = (dx, dy) => !(dx === 1 && dy === 0);
      expect(drawOgfxField(ctx, 4, 7, 0, 0, isField)).toBe(true);
      expect(ctx.calls.fills).toBeGreaterThanOrEqual(1);
      // the non-field east edge adds border strokes (headland furrow + inset ridge) beyond the 2 furrow passes
      const interior = mockCtx();
      drawOgfxField(interior, 4, 7, 0, 0, () => true);
      expect(ctx.calls.strokes).toBeGreaterThan(interior.calls.strokes);
    });
  });

  test('without a vector backend and without a pack sprite, the classic path reports false', () => {
    const ctx = mockCtx();
    expect(drawOgfxField(ctx, 0, 0, 0, 0, () => true)).toBe(false);
    expect(ctx.calls.fills).toBe(0);
  });
});

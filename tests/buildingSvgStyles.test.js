import { test, expect, describe } from 'bun:test';
import {
  largeHouseScene, largeFrontTile, houseScene, houseSceneSvg,
  vectorLargeHouseSprite, vectorHouseActive, buildingSvgReady,
  setBuildingStyle, clearHouseSprites, TALL,
} from '../js/renderer/svg/buildings/buildingSvg.js';

/** Numeric [x, y] pairs of a path's data (face-matrices excluded: they are local face coords). */
function points(scene, skipMatrices = true) {
  const out = [];
  for (const it of scene.items) {
    if (skipMatrices && it.m) continue;
    // arc ('A') parameters are rx ry rot large sweep x y: only the endpoint is a coordinate
    for (const cmd of it.d.matchAll(/([MLQCAZ])([^MLQCAZ]*)/g)) {
      const nums = (cmd[2].match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
      const step = cmd[1] === 'A' ? 7 : 2;
      for (let k = 0; k + step <= nums.length; k += step) out.push([nums[k + step - 2], nums[k + step - 1]]);
    }
  }
  return out;
}

describe('vector multi-tile houses', () => {
  test('scene dimensions / anchors cover the whole footprint', () => {
    const a = largeHouseScene('2x2', 1);
    expect(a.w).toBe(128); expect(a.h).toBe(64 + TALL);
    expect(a.ax).toBe(64); expect(a.ay).toBe(48 + TALL);
    const b = largeHouseScene('1x2', 1);
    expect(b.w).toBe(96); expect(b.h).toBe(48 + TALL);
    expect(b.ax).toBe(64); expect(b.ay).toBe(32 + TALL);
    // the ground tile corners stay inside the sprite (anchor at the front-tile centre)
    for (const s of [a, b]) {
      for (const [x, y] of points(s)) {
        expect(x).toBeGreaterThanOrEqual(-s.ax - 0.5);
        expect(x).toBeLessThanOrEqual(s.w - s.ax + 0.5);
        expect(y).toBeGreaterThanOrEqual(-s.ay - 0.5);
        expect(y).toBeLessThanOrEqual(s.h - s.ay + 0.5);
      }
    }
  });

  test('variants are deterministic and differ; the scene is one building (anchor + front tile)', () => {
    for (const size of ['2x2', '1x2']) {
      const seen = new Set();
      for (let v = 0; v < 16; v++) {
        const s = largeHouseScene(size, v);
        expect(JSON.stringify(s)).toBe(JSON.stringify(largeHouseScene(size, v)));
        seen.add(JSON.stringify(s.items));
        expect(s.items.length).toBeGreaterThan(14);
      }
      expect(seen.size).toBeGreaterThanOrEqual(3);
      expect(largeFrontTile(size, 10, 20)).toEqual([11, size === '2x2' ? 21 : 20]);
    }
  });

  test('climate palettes differ but footprint stays the same', () => {
    const n = largeHouseScene('2x2', 2), ar = largeHouseScene('2x2', 2, 'arctic', true), tr = largeHouseScene('2x2', 2, 'tropic');
    expect(ar.w).toBe(n.w); expect(tr.ax).toBe(n.ax);
    expect(JSON.stringify(ar)).not.toBe(JSON.stringify(n));
    expect(JSON.stringify(tr)).not.toBe(JSON.stringify(n));
  });
});

describe('multi-tile sprite wiring', () => {
  test('vectorHouseActive reflects the style switch; sprites need Path2D', () => {
    setBuildingStyle('vector');
    expect(vectorHouseActive()).toBe(buildingSvgReady());
    expect(vectorLargeHouseSprite('2x2', 3)).toBe(null);
    setBuildingStyle('classic');
    expect(vectorHouseActive()).toBe(false);
    setBuildingStyle('vector');
    clearHouseSprites();
  });

  test('stubbed Path2D/document: large sprites build and cache', () => {
    const savedP = globalThis.Path2D, savedD = globalThis.document;
    const g = {
      canvas: { width: 0, height: 0 }, scale() {}, translate() {}, save() {}, restore() {}, transform() {},
      fill() {}, stroke() {}, fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '', lineCap: '',
    };
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => g }) };
    try {
      clearHouseSprites();
      setBuildingStyle('vector');
      const b = vectorLargeHouseSprite('2x2', 5);
      expect(b).not.toBe(null);
      expect(b.w).toBe(128);
      expect(b).toBe(vectorLargeHouseSprite('2x2', 5));
      expect(vectorLargeHouseSprite('3x3', 5)).toBe(null);
    } finally {
      setBuildingStyle('vector');
      clearHouseSprites();
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});

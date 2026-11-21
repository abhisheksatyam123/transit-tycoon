import { test, expect, describe } from 'bun:test';
import {
  STYLED_STYLES, styledHouseScene, largeHouseScene, largeFrontTile, houseScene, houseSceneSvg,
  vectorStyledHouseSprite, vectorLargeHouseSprite, vectorHouseActive, buildingSvgReady,
  setBuildingStyle, clearHouseSprites, TALL,
} from '../js/renderer/svg/buildingSvg.js';

/** Numeric [x, y] pairs of a path's data (face-matrices excluded: they are local face coords). */
function points(scene, skipMatrices = true) {
  const out = [];
  for (const it of scene.items) {
    if (skipMatrices && it.m) continue;
    for (const m of it.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)) out.push([Number(m[1]), Number(m[2])]);
  }
  return out;
}

describe('vector styled houses (Moscow / modern)', () => {
  test('covers every style used by the classic renderer', () => {
    for (const s of ['historic', 'stalinka', 'khrushchyovka', 'panel', 'modern', 'glass', 'cottage', 'industrial', 'warehouse', 'mall']) {
      expect(STYLED_STYLES).toContain(s);
    }
    expect(styledHouseScene('nonsense', 1, 0)).toBe(null);
  });

  test('scenes are deterministic, well formed and tile-anchored', () => {
    for (const style of STYLED_STYLES) {
      for (let lv = 1; lv <= 4; lv++) {
        const v = (STYLED_STYLES.indexOf(style) * 7 + lv) % 16;
        const a = styledHouseScene(style, lv, v);
        expect(JSON.stringify(a)).toBe(JSON.stringify(styledHouseScene(style, lv, v)));
        expect(JSON.stringify(a)).not.toBe(JSON.stringify(styledHouseScene(style, lv, (v + 1) % 16)));
        expect(a.w).toBe(64);
        expect(a.h).toBe(32 + TALL);
        expect(a.ax).toBe(32);
        expect(a.ay).toBe(16 + TALL);
        expect(a.items.length).toBeGreaterThan(8);
        for (const it of a.items) {
          expect(typeof it.d).toBe('string');
          expect(it.d.startsWith('M')).toBe(true);
          expect(it.fill || it.stroke).toBeTruthy();
        }
      }
    }
  });

  test('all scene geometry fits the 64px-wide, TALL-tall sprite', () => {
    for (const style of STYLED_STYLES) {
      for (let v = 0; v < 16; v++) {
        for (const climate of [null, 'arctic', 'tropic']) {
          const s = styledHouseScene(style, 1 + (v % 4), v, { climate, snowy: climate === 'arctic' });
          for (const [x, y] of points(s)) {
            expect(Math.abs(x)).toBeLessThanOrEqual(32.5);
            expect(y).toBeGreaterThanOrEqual(-TALL - 0.5);
            expect(y).toBeLessThanOrEqual(16.5 + TALL - TALL); // ground half-tile below the centre
          }
        }
      }
    }
    expect(() => houseSceneSvg(styledHouseScene('panel', 2, 3))).not.toThrow();
  });

  test('styles are visually distinct from each other and from the generic house', () => {
    const shape = (s) => JSON.stringify(styledHouseScene(s, 3, 2).items.map((i) => i.d + (i.m ? i.m.join(',') : '')));
    const shapes = STYLED_STYLES.map(shape);
    expect(new Set(shapes).size).toBe(STYLED_STYLES.length);
    const generic = JSON.stringify(houseScene(3, 2).items.map((i) => i.d + (i.m ? i.m.join(',') : '')));
    for (const sh of shapes) expect(sh).not.toBe(generic);
  });

  test('arctic snowy scenes swap the palette; tropic scenes differ too', () => {
    for (const style of STYLED_STYLES) {
      const normal = styledHouseScene(style, 2, 4);
      const arctic = styledHouseScene(style, 2, 4, { climate: 'arctic', snowy: true });
      const tropic = styledHouseScene(style, 2, 4, { climate: 'tropic' });
      expect(JSON.stringify(arctic)).not.toBe(JSON.stringify(normal));
      expect(JSON.stringify(tropic)).not.toBe(JSON.stringify(normal));
      // same building geometry: only the palette (and the tropical palm) changes
      // snow caps / the tropical palm add or merge a couple of detail paths
      expect(Math.abs(arctic.items.length - normal.items.length)).toBeLessThanOrEqual(2);
      expect(Math.abs(tropic.items.length - normal.items.length)).toBeLessThanOrEqual(2);
      const ds = (sc) => new Set(sc.items.map((i) => i.d));
      const base = ds(normal);
      for (const climate of [arctic, tropic]) {
        const shared = [...ds(climate)].filter((d) => base.has(d)).length;
        expect(shared / Math.max(base.size, ds(climate).size)).toBeGreaterThan(0.9);
        expect(climate.ax).toBe(normal.ax);
      }
    }
  });
});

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

describe('styled / multi-tile sprite wiring', () => {
  test('vectorHouseActive reflects the style switch; sprites need Path2D', () => {
    setBuildingStyle('vector');
    expect(vectorHouseActive()).toBe(buildingSvgReady());
    expect(vectorStyledHouseSprite('panel', 2, 3)).toBe(null);
    expect(vectorLargeHouseSprite('2x2', 3)).toBe(null);
    setBuildingStyle('classic');
    expect(vectorHouseActive()).toBe(false);
    setBuildingStyle('vector');
    clearHouseSprites();
  });

  test('stubbed Path2D/document: styled and large sprites build and cache', () => {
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
      const a = vectorStyledHouseSprite('stalinka', 4, 2);
      expect(a).not.toBe(null);
      expect(a).toBe(vectorStyledHouseSprite('stalinka', 4, 2));
      expect(a.w).toBe(64);
      const snowy = vectorStyledHouseSprite('khrushchyovka', 2, 1, 'arctic', true);
      expect(snowy).not.toBe(a);
      const b = vectorLargeHouseSprite('2x2', 5);
      expect(b).not.toBe(null);
      expect(b.w).toBe(128);
      expect(b).toBe(vectorLargeHouseSprite('2x2', 5));
      expect(vectorLargeHouseSprite('3x3', 5)).toBe(null);
      expect(vectorStyledHouseSprite('nonsense', 1, 0)).toBe(null);
    } finally {
      setBuildingStyle('vector');
      clearHouseSprites();
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});

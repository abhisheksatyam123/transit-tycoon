import { test, expect, describe } from 'bun:test';
import {
  houseScene, houseSceneSvg, buildingSvgReady, buildingStyle, setBuildingStyle,
  vectorHouseSprite, clearHouseSprites, TALL, WALLS, shade,
} from '../js/renderer/svg/buildings/buildingSvg.js';

describe('SVG town-house art', () => {
  test('scene generation is deterministic per level/variant', () => {
    const a = houseScene(3, 7);
    const b = houseScene(3, 7);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(houseScene(3, 8)));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(houseScene(4, 7)));
  });

  test('scenes are well-formed path data on a tile-sized sprite', () => {
    for (let lv = 1; lv <= 4; lv++) {
      for (let v = 0; v < 16; v++) {
        const s = houseScene(lv, v);
        expect(s.w).toBe(64);
        expect(s.h).toBe(32 + TALL);
        expect(s.items.length).toBeGreaterThan(12);
        for (const it of s.items) {
          expect(typeof it.d).toBe('string');
          expect(it.d.startsWith('M')).toBe(true);
          expect(it.d.endsWith('Z') || /L/.test(it.d)).toBe(true);
          expect(it.fill || it.stroke).toBeTruthy();
        }
        // windows carry face matrices; all matrices are finite
        const withM = s.items.filter((i) => i.m);
        expect(withM.length).toBeGreaterThanOrEqual(4);
        for (const it of withM) expect(it.m.every(Number.isFinite)).toBe(true);
      }
    }
  });

  test('levels grow in wall height; variants stay in the shared palette family', () => {
    const minY = (scene) => Math.min(...scene.items.flatMap((it) => {
      const ys = [...it.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[2]));
      return ys.length ? ys : [0];
    }));
    // sprite-space y grows downward: level 4 towers reach higher (smaller y) than cottages
    expect(minY(houseScene(4, 3))).toBeLessThan(minY(houseScene(1, 3)) - 30);
    expect(Number.isFinite(minY(houseScene(3, 0)))).toBe(true);
    // faces are shades of a WALLS colour (left 0.74, right 0.88, plinth 0.6)
    const fills = houseScene(2, 5).items.map((i) => i.fill).filter(Boolean);
    expect(WALLS.some((w) => fills.includes(shade(w, 0.74)) && fills.includes(shade(w, 0.88)))).toBe(true);
  });

  test('ground plot is centred on the tile anchor (no sprite offset)', () => {
    const s = houseScene(1, 2);
    expect(s.ax).toBe(32); // HALF_W: anchor at the tile centre
    expect(s.ay).toBe(32 / 2 + TALL); // HALF_H + TALL
    expect(s.h - s.ay).toBe(16); // half a tile below the anchor, like other tile sprites
    const pts = [...s.items[0].d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    expect(Math.min(...xs)).toBeCloseTo(-Math.max(...xs), 5);
    expect(Math.min(...ys)).toBeCloseTo(-Math.max(...ys), 5);
    expect(Math.max(...ys)).toBeCloseTo(14.7, 1);
  });

  test('standalone SVG export has sprite-space viewBox and paths', () => {
    const svg = houseSceneSvg(houseScene(2, 1));
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('viewBox="-32 -126 64 142"');
    expect(svg).toContain('transform="matrix(');
    expect((svg.match(/<path /g) || []).length).toBeGreaterThan(15);
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  test('no Path2D (bun): backend unavailable, sprites fall back to classic (null)', () => {
    expect(buildingStyle()).toBe('vector'); // default style
    expect(buildingSvgReady()).toBe(false);
    expect(vectorHouseSprite(2, 3)).toBe(null);
    if (typeof Path2D === 'undefined') return;
    expect(buildingSvgReady()).toBe(true);
  });

  test('style switch: classic disables vector sprites, vector re-enables the cache', () => {
    setBuildingStyle('classic');
    expect(buildingStyle()).toBe('classic');
    expect(vectorHouseSprite(1, 0)).toBe(null);
    setBuildingStyle('vector');
    expect(buildingStyle()).toBe('vector');
    clearHouseSprites();
    if (!buildingSvgReady()) expect(vectorHouseSprite(1, 0)).toBe(null);
  });
});

describe('vector sprite wiring (stubbed Path2D/document)', () => {
  test('builds a cached makeSprite-shaped sprite, classic returns null', () => {
    const savedP = globalThis.Path2D, savedD = globalThis.document;
    const calls = { fill: 0, stroke: 0 };
    const g = {
      canvas: { width: 0, height: 0 },
      scale() {}, translate() {}, save() {}, restore() {}, transform() {},
      fill() { calls.fill++; }, stroke() { calls.stroke++; },
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '', lineCap: '',
    };
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => g }) };
    try {
      clearHouseSprites();
      setBuildingStyle('vector');
      const a = vectorHouseSprite(2, 3);
      const b = vectorHouseSprite(2, 3);
      expect(a).not.toBe(null);
      expect(a).toBe(b); // cached per level/variant
      expect(a.w).toBe(64);
      expect(a.h).toBe(32 + TALL);
      expect(a.ax).toBe(32);
      expect(calls.fill).toBeGreaterThan(10);
      expect(calls.stroke).toBeGreaterThan(3); // crisp face outlines
      setBuildingStyle('classic');
      expect(vectorHouseSprite(2, 3)).toBe(null);
    } finally {
      setBuildingStyle('vector');
      clearHouseSprites();
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});

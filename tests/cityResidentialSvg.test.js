import { test, expect, describe } from 'bun:test';
import { CITY_BUILDING_BY_ID } from '../js/config/cityBuildings.js';
import {
  CITY_RES_SVG_IDS,
  cityResScene,
  cityResSceneSvg,
  drawCityResScene,
  cityResSvgReady,
  vectorCityResSprite,
  clearCityResSprites,
} from '../js/renderer/svg/buildings/cityResidentialSvg.js';

const EXPECTED_IDS = [
  // Residential (9)
  'cottage',
  'suburban_villa',
  'townhouse',
  'duplex_homes',
  'midrise_apts',
  'courtyard_apts',
  'highrise_res',
  'penthouse_condo',
  'sky_residences',
  // Commercial (6)
  'corner_shop',
  'bakery_cafe',
  'retail_strip',
  'office_block',
  'shopping_mall',
  'mega_tower',
];

describe('cityResidentialSvg — pure-code isometric SVG city buildings', () => {
  test('exports all 15 residential & commercial building IDs matching cityBuildings.js footprints', () => {
    expect(CITY_RES_SVG_IDS.length).toBe(15);
    expect([...CITY_RES_SVG_IDS]).toEqual(EXPECTED_IDS);
    for (const id of CITY_RES_SVG_IDS) {
      const spec = CITY_BUILDING_BY_ID[id];
      expect(spec).toBeTruthy();
      const scene = cityResScene(id, 0);
      expect(scene).not.toBe(null);
      expect(scene.footprintW).toBe(spec.w);
      expect(scene.footprintH).toBe(spec.h);
      expect(scene.w).toBe((spec.w + spec.h) * 32);
      expect(scene.ax).toBe(spec.w * 32);
      expect(scene.h - scene.ay).toBe(16);
    }
  });

  test('variant determinism across 0..3 and modular wrapping', () => {
    for (const id of CITY_RES_SVG_IDS) {
      const a0 = cityResScene(id, 0);
      const b0 = cityResScene(id, 0);
      const w4 = cityResScene(id, 4);
      const neg = cityResScene(id, -1);
      const v3 = cityResScene(id, 3);
      expect(JSON.stringify(a0)).toBe(JSON.stringify(b0));
      expect(JSON.stringify(a0)).toBe(JSON.stringify(w4));
      expect(JSON.stringify(neg)).toBe(JSON.stringify(v3));

      const svgs = [0, 1, 2, 3].map((v) => cityResSceneSvg(cityResScene(id, v)));
      // All 4 variants should produce distinct SVGs (palette & lit-window variations)
      expect(new Set(svgs).size).toBe(4);
    }
  });

  test('all 15 buildings x 4 variants produce rich, valid standalone SVG documents', () => {
    for (const id of CITY_RES_SVG_IDS) {
      for (let v = 0; v < 4; v++) {
        const scene = cityResScene(id, v);
        expect(scene).not.toBe(null);
        expect(scene.items.length).toBeGreaterThanOrEqual(15);
        for (const it of scene.items) {
          expect(typeof it.d).toBe('string');
          expect(it.d.startsWith('M')).toBe(true);
          expect(it.d).not.toContain('NaN');
          expect(it.d).not.toContain('Infinity');
          expect(it.fill || it.stroke).toBeTruthy();
          if (it.m) expect(it.m.every(Number.isFinite)).toBe(true);
        }
        const svg = cityResSceneSvg(scene);
        expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
        expect(svg).toContain(`viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}"`);
        expect(svg.endsWith('</svg>')).toBe(true);
        expect((svg.match(/<path /g) || []).length).toBe(scene.items.length);
      }
    }
  });

  test('taller landmarks rise higher (smaller minY) than low-rise cottages', () => {
    const minY = (scene) => Math.min(...scene.items.flatMap((it) => {
      const ys = [...it.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[2]));
      return ys.length ? ys : [0];
    }));
    const cottageTop = minY(cityResScene('cottage', 0));
    const midriseTop = minY(cityResScene('midrise_apts', 0));
    const skyTop = minY(cityResScene('sky_residences', 0));
    const megaTop = minY(cityResScene('mega_tower', 0));
    expect(midriseTop).toBeLessThan(cottageTop - 15);
    expect(skyTop).toBeLessThan(midriseTop - 80);
    expect(megaTop).toBeLessThan(skyTop - 15);
  });

  test('unknown building IDs and null scenes are handled safely', () => {
    expect(cityResScene('unknown_building')).toBe(null);
    expect(cityResScene('')).toBe(null);
    expect(cityResScene(null)).toBe(null);
    expect(cityResSceneSvg(null)).toBe('');
    expect(vectorCityResSprite('unknown_building', 0)).toBe(null);
  });

  test('gracefully reports unavailable backend when Path2D/document are absent', () => {
    if (typeof Path2D === 'undefined' || typeof document === 'undefined') {
      expect(cityResSvgReady()).toBe(false);
      expect(vectorCityResSprite('cottage', 0)).toBe(null);
      expect(drawCityResScene({}, cityResScene('cottage', 0))).toBe(false);
    }
  });

  test('vectorCityResSprite builds and caches synchronous Path2D sprites when backend is present', () => {
    const savedP = globalThis.Path2D;
    const savedD = globalThis.document;
    const calls = { fill: 0, stroke: 0 };
    const ctxStub = {
      canvas: { width: 0, height: 0 },
      scale() {},
      translate() {},
      save() {},
      restore() {},
      transform() {},
      fill() { calls.fill++; },
      stroke() { calls.stroke++; },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineJoin: '',
      lineCap: '',
    };
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }) };
    try {
      clearCityResSprites();
      expect(cityResSvgReady()).toBe(true);
      const sp1 = vectorCityResSprite('mega_tower', 1);
      const sp2 = vectorCityResSprite('mega_tower', 1);
      const sp3 = vectorCityResSprite('mega_tower', 2);
      expect(sp1).not.toBe(null);
      expect(sp1).toBe(sp2); // cached instance
      expect(sp1).not.toBe(sp3); // distinct variant
      expect(sp1.w).toBe(192);
      expect(sp1.ax).toBe(96);
      expect(calls.fill).toBeGreaterThan(40);
      expect(calls.stroke).toBeGreaterThan(10);
      expect(vectorCityResSprite('not_a_building', 0)).toBe(null);
      clearCityResSprites();
      const spAfterClear = vectorCityResSprite('mega_tower', 1);
      expect(spAfterClear).not.toBe(sp1);
    } finally {
      clearCityResSprites();
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});

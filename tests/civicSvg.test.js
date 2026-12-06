import { test, expect, describe } from 'bun:test';
import {
  CIVIC_SVG_IDS,
  CIVIC_FOOTPRINTS,
  TALL,
  civicScene,
  civicSceneSvg,
  drawCivicScene,
  civicSvgReady,
  vectorCivicSprite,
  clearCivicSprites,
} from '../js/renderer/svg/buildings/civicSvg.js';

const EXPECTED_IDS = [
  'school',
  'university',
  'research_lab',
  'tech_campus',
  'clinic',
  'hospital',
  'police_station',
  'fire_station',
  'pocket_park',
  'civic_park',
  'customs_house',
];

describe('SVG civic building art: coverage & scene structure', () => {
  test('CIVIC_SVG_IDS covers all 11 civic and service buildings', () => {
    expect(CIVIC_SVG_IDS.length).toBe(11);
    for (const id of EXPECTED_IDS) {
      expect(CIVIC_SVG_IDS).toContain(id);
    }
  });

  test('every civic building builds a well-formed, rich isometric scene', () => {
    for (const id of CIVIC_SVG_IDS) {
      const [fw, fh] = CIVIC_FOOTPRINTS[id];
      const scene = civicScene(id, 0);
      expect(scene).not.toBe(null);
      expect(scene.w).toBe((fw + fh) * 32);
      expect(scene.h).toBe((fw + fh) * 16 + TALL);
      expect(scene.ax).toBe(fw * 32);
      expect(scene.ay).toBe((fw + fh - 1) * 16 + TALL);
      expect(scene.items.length).toBeGreaterThan(25);

      for (const it of scene.items) {
        expect(typeof it.d).toBe('string');
        expect(it.d.startsWith('M')).toBe(true);
        expect(it.d.endsWith('Z') || /L/.test(it.d)).toBe(true);
        expect(it.d).not.toMatch(/NaN|Infinity|undefined/);
        expect(it.fill || it.stroke).toBeTruthy();
        if (it.m) {
          expect(it.m.length).toBe(6);
          expect(it.m.every(Number.isFinite)).toBe(true);
        }
      }
    }
  });

  test('scene generation is deterministic per buildingId and variant', () => {
    for (const id of CIVIC_SVG_IDS) {
      const a0 = civicScene(id, 0);
      const b0 = civicScene(id, 0);
      expect(JSON.stringify(a0)).toBe(JSON.stringify(b0));

      const a3 = civicScene(id, 3);
      const b3 = civicScene(id, 3);
      expect(JSON.stringify(a3)).toBe(JSON.stringify(b3));
    }
    // Distinct variants produce deterministic variations
    expect(JSON.stringify(civicScene('school', 0))).not.toBe(JSON.stringify(civicScene('school', 1)));
    expect(JSON.stringify(civicScene('hospital', 0))).not.toBe(JSON.stringify(civicScene('hospital', 1)));
    expect(JSON.stringify(civicScene('pocket_park', 0))).not.toBe(JSON.stringify(civicScene('pocket_park', 1)));
  });

  test('unknown building IDs return null', () => {
    expect(civicScene('not_a_civic_building')).toBe(null);
    expect(civicScene('')).toBe(null);
    expect(civicScene(null)).toBe(null);
    expect(civicScene(undefined)).toBe(null);
    expect(vectorCivicSprite('unknown_building')).toBe(null);
  });
});

describe('SVG civic building art: standalone SVG export', () => {
  test('civicSceneSvg emits valid standalone SVG with viewBox and paths for all 11 buildings', () => {
    for (const id of CIVIC_SVG_IDS) {
      const scene = civicScene(id, 0);
      const svg = civicSceneSvg(scene);
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
      expect(svg).toContain(`viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}"`);
      expect((svg.match(/<path /g) || []).length).toBe(scene.items.length);
      expect(svg.endsWith('</svg>')).toBe(true);
      expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    }
    expect(civicSceneSvg(null)).toBe('');
  });
});

describe('SVG civic building art: synchronous Path2D + makeSprite caching', () => {
  test('without Path2D/document: backend unavailable and returns null/false', () => {
    if (typeof Path2D !== 'undefined' && typeof document !== 'undefined') return;
    expect(civicSvgReady()).toBe(false);
    expect(vectorCivicSprite('school', 0)).toBe(null);
    expect(drawCivicScene({}, civicScene('school', 0))).toBe(false);
  });

  test('with stubbed Path2D/document: builds cached makeSprite objects and clears cache', () => {
    const savedP = globalThis.Path2D;
    const savedD = globalThis.document;
    const calls = { fill: 0, stroke: 0 };
    const ctx = {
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
    globalThis.Path2D = class {
      constructor(d) { this.d = d; }
    };
    globalThis.document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
    };
    try {
      clearCivicSprites();
      expect(civicSvgReady()).toBe(true);

      const sp1 = vectorCivicSprite('hospital', 0);
      const sp2 = vectorCivicSprite('hospital', 0);
      expect(sp1).not.toBe(null);
      expect(sp1).toBe(sp2); // cached instance
      expect(sp1.w).toBe((3 + 3) * 32);
      expect(sp1.h).toBe((3 + 3) * 16 + TALL);
      expect(sp1.ax).toBe(3 * 32);
      expect(calls.fill).toBeGreaterThan(25);
      expect(calls.stroke).toBeGreaterThan(10);

      // Unknown ID still returns null even when Path2D is available
      expect(vectorCivicSprite('nonexistent_civic', 0)).toBe(null);

      // Clearing cache rebuilds a fresh sprite instance
      clearCivicSprites();
      const sp3 = vectorCivicSprite('hospital', 0);
      expect(sp3).not.toBe(null);
      expect(sp3).not.toBe(sp1);
    } finally {
      clearCivicSprites();
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});

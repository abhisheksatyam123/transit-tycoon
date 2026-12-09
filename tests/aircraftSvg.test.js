import { describe, test, expect } from 'bun:test';
import { AIRCRAFT_MODELS } from '../js/config/aircraft.js';
import { binToAngle, HEADING_STEPS } from '../js/renderer/svg/isoAngle.js';
import {
  AIRCRAFT_SVG_IDS,
  aircraftScene,
  aircraftSceneSvg,
  drawAircraftScene,
  aircraftSvgReady,
  vectorAircraftSprite,
  clearAircraftSprites,
} from '../js/renderer/svg/vehicles/aircraftSvg.js';

const EXPECTED_IDS = [
  'ac_li2',
  'ac_il14',
  'ac_tu104',
  'ac_tu134',
  'ac_il86',
  'ac_a320',
  'ac_ssj100',
  'ac_tricario',
  'ac_guru_x2',
  'ac_b777',
];

/** Extract all numeric coordinate pairs from a scene's SVG path strings. */
function coords(scene) {
  const out = [];
  for (const it of scene.items) {
    const nums = (it.d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    for (let i = 0; i + 1 < nums.length; i += 2) {
      out.push([nums[i], nums[i + 1]]);
    }
  }
  return out;
}

describe('vector aircraft & helicopter SVGs', () => {
  test('AIRCRAFT_SVG_IDS matches all 12 AIRCRAFT_MODELS', () => {
    expect(AIRCRAFT_SVG_IDS.length).toBe(12);
    for (const m of AIRCRAFT_MODELS) {
      expect(AIRCRAFT_SVG_IDS).toContain(m.id);
    }
    expect(AIRCRAFT_SVG_IDS).toContain('air_cargo_drone');
    expect(AIRCRAFT_SVG_IDS).toContain('air_evtol_taxi');
    for (const id of EXPECTED_IDS) {
      expect(AIRCRAFT_SVG_IDS).toContain(id);
    }
  });

  test('every model renders finite, bounded geometry and valid SVG across all 8 compass headings', () => {
    for (const id of AIRCRAFT_SVG_IDS) {
      for (let dirIdx = 0; dirIdx < 8; dirIdx++) {
        const scene = aircraftScene(id, dirIdx);
        expect(scene.kind).toBe('aircraft');
        expect(scene.model).toBe(id);
        expect(scene.dirIdx).toBe(dirIdx);
        expect([scene.w, scene.h, scene.ax, scene.ay]).toEqual([120, 120, 60, 60]);
        expect(scene.items.length).toBeGreaterThan(15);

        const pts = coords(scene);
        expect(pts.length).toBeGreaterThan(30);
        for (const [x, y] of pts) {
          expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
          expect(x).toBeGreaterThanOrEqual(-scene.ax);
          expect(x).toBeLessThanOrEqual(scene.w - scene.ax);
          expect(y).toBeGreaterThanOrEqual(-scene.ay);
          expect(y).toBeLessThanOrEqual(scene.h - scene.ay);
        }

        const svg = aircraftSceneSvg(scene);
        expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
        expect(svg.includes('viewBox="-60 -60 120 120"')).toBe(true);
        expect(svg.endsWith('</svg>')).toBe(true);
        expect(svg.includes('NaN')).toBe(false);
        expect(svg.includes('undefined')).toBe(false);
        expect((svg.match(/<path /g) || []).length).toBe(scene.items.length);
      }
    }
  });

  test('every model renders finite, bounded geometry and 16 distinct scenes across all 16 smooth headings', () => {
    for (const id of AIRCRAFT_SVG_IDS) {
      const unique = new Set();
      for (let bin = 0; bin < HEADING_STEPS; bin++) {
        const ang = binToAngle(bin);
        const scene = aircraftScene(id, 2, '#2563eb', ang);
        expect(scene.kind).toBe('aircraft');
        expect(scene.model).toBe(id);
        expect(scene.bin).toBe(bin);
        expect([scene.w, scene.h, scene.ax, scene.ay]).toEqual([120, 120, 60, 60]);
        expect(scene.items.length).toBeGreaterThan(15);

        const pts = coords(scene);
        expect(pts.length).toBeGreaterThan(30);
        for (const [x, y] of pts) {
          expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
          expect(x).toBeGreaterThanOrEqual(-scene.ax);
          expect(x).toBeLessThanOrEqual(scene.w - scene.ax);
          expect(y).toBeGreaterThanOrEqual(-scene.ay);
          expect(y).toBeLessThanOrEqual(scene.h - scene.ay);
        }

        const svg = aircraftSceneSvg(scene);
        expect(svg.includes('NaN')).toBe(false);
        expect(svg.includes('undefined')).toBe(false);
        unique.add(svg);
      }
      expect(unique.size).toBe(16);
    }
  });

  test('omitting angleRad or passing null/NaN stays backward-compatible with dirIdx 0..7', () => {
    for (let h = 0; h < 8; h++) {
      const base = aircraftSceneSvg(aircraftScene('ac_a320', h, '#2563eb'));
      expect(aircraftSceneSvg(aircraftScene('ac_a320', h, '#2563eb', null))).toBe(base);
      expect(aircraftSceneSvg(aircraftScene('ac_a320', h, '#2563eb', Number.NaN))).toBe(base);
    }
  });

  test('all 12 aircraft models produce distinct scenes', () => {
    const unique = new Set(AIRCRAFT_SVG_IDS.map((id) => aircraftSceneSvg(aircraftScene(id, 2))));
    expect(unique.size).toBe(12);
  });

  test('all 8 headings produce distinct scenes for fixed-wing and helicopter models', () => {
    for (const id of ['ac_a320', 'ac_tu134', 'ac_tricario', 'ac_guru_x2']) {
      const unique = new Set();
      for (let h = 0; h < 8; h++) {
        unique.add(aircraftSceneSvg(aircraftScene(id, h)));
      }
      expect(unique.size).toBe(8);
    }
  });

  test('livery tinting updates SVG output and invalid hex falls back to default #2563eb', () => {
    const defSvg = aircraftSceneSvg(aircraftScene('ac_a320', 2));
    const redSvg = aircraftSceneSvg(aircraftScene('ac_a320', 2, '#dc2626'));
    const greenSvg = aircraftSceneSvg(aircraftScene('ac_b777', 3, '#16a34a'));
    const badSvg = aircraftSceneSvg(aircraftScene('ac_a320', 2, 'not-a-hex'));

    expect(redSvg).not.toBe(defSvg);
    expect(redSvg.includes('#dc2626')).toBe(true);
    expect(greenSvg.includes('#16a34a')).toBe(true);
    expect(badSvg).toBe(defSvg);
  });

  test('navigation lights and cockpit specular highlight appear in all classic models', () => {
    for (const id of EXPECTED_IDS) {
      const svg = aircraftSceneSvg(aircraftScene(id, 2));
      expect(svg.includes('#ef4444')).toBe(true); // port red nav light
      expect(svg.includes('#22c55e')).toBe(true); // starboard green nav light
      expect(svg.includes('#bae6fd')).toBe(true); // cockpit specular highlight
    }
  });

  test('unknown model ID falls back gracefully to ac_a320 and normalises out-of-range headings', () => {
    const fallback = aircraftScene('ac_nonexistent_model', 2);
    const ref = aircraftScene('ac_a320', 2);
    expect(fallback.model).toBe('ac_a320');
    expect(aircraftSceneSvg(fallback)).toBe(aircraftSceneSvg(ref));

    expect(aircraftScene('ac_li2', -1).dirIdx).toBe(7);
    expect(aircraftScene('ac_li2', 10).dirIdx).toBe(2);
    expect(aircraftSceneSvg(aircraftScene('ac_li2', 10))).toBe(aircraftSceneSvg(aircraftScene('ac_li2', 2)));
  });

  test('headless fallback without Path2D/document returns false/null cleanly', () => {
    expect(aircraftSvgReady()).toBe(false);
    expect(drawAircraftScene({}, aircraftScene('ac_a320', 2))).toBe(false);
    expect(vectorAircraftSprite('ac_a320', 2)).toBe(null);
    expect(vectorAircraftSprite('ac_a320', 2, '#2563eb', Math.PI / 8)).toBe(null);
    expect(() => clearAircraftSprites()).not.toThrow();
  });

  test('vectorAircraftSprite caches and clears sprites across 8-dir and 16-angle bins when Path2D and document exist', () => {
    const prevPath2D = globalThis.Path2D;
    const prevDoc = globalThis.document;
    let fillCount = 0;
    let strokeCount = 0;

    globalThis.Path2D = class MockPath2D {
      constructor(d) { this.d = d; }
    };
    globalThis.document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          lineJoin: '',
          lineCap: '',
          lineWidth: 1,
          strokeStyle: '',
          fillStyle: '',
          globalAlpha: 1,
          scale() {},
          translate() {},
          save() {},
          restore() {},
          fill() { fillCount++; },
          stroke() { strokeCount++; },
        }),
      }),
    };

    try {
      clearAircraftSprites();
      expect(aircraftSvgReady()).toBe(true);
      const sp1 = vectorAircraftSprite('ac_b777', 2, '#dc2626');
      const sp2 = vectorAircraftSprite('ac_b777', 2, '#dc2626');
      const sp3 = vectorAircraftSprite('ac_b777', 2, '#16a34a');
      expect(sp1).not.toBe(null);
      expect(sp1).toBe(sp2);
      expect(sp3).not.toBe(sp1);
      expect([sp1.w, sp1.h, sp1.ax, sp1.ay]).toEqual([120, 120, 60, 60]);
      expect(fillCount).toBeGreaterThan(20);
      expect(strokeCount).toBeGreaterThan(10);

      // 16-angle quantized caching: nearby angles in the same 22.5° bin reuse the same sprite
      const a1 = vectorAircraftSprite('ac_a320', 2, '#2563eb', binToAngle(3));
      const a2 = vectorAircraftSprite('ac_a320', 2, '#2563eb', binToAngle(3) + 0.05);
      const a3 = vectorAircraftSprite('ac_a320', 2, '#2563eb', binToAngle(4));
      expect(a1).not.toBe(null);
      expect(a1).toBe(a2);
      expect(a3).not.toBe(a1);

      clearAircraftSprites();
      const sp4 = vectorAircraftSprite('ac_b777', 2, '#dc2626');
      expect(sp4).not.toBe(sp1);
    } finally {
      clearAircraftSprites();
      if (prevPath2D === undefined) delete globalThis.Path2D; else globalThis.Path2D = prevPath2D;
      if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    }
  });
});

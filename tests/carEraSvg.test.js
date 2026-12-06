// Track 9 + Track 4: Multi-Generation Cars & Trucks isometric SVG art with 16-angle rotation (js/renderer/svg/carEraSvg.js).
import { describe, test, expect } from 'bun:test';
import {
  CAR_ERA_IDS,
  CAR_ERA_META,
  carEraScene,
  carEraSceneSvg,
  drawCarEraScene,
  carEraSvgReady,
  vectorCarEraSprite,
  clearCarEraSprites,
} from '../js/renderer/svg/vehicles/carEraSvg.js';
import { HEADING_STEPS, binToAngle } from '../js/renderer/svg/isoAngle.js';

const DIRS = [1, 2, 4, 8];
const PATH_RE = /^M-?[\d.]+ -?[\d.]+(?:[LC][-\d.\s]+)+Z$/;
const COLOR_RE = /^(#[0-9a-f]{6}|rgba?\([\d.,\s]+\))$/i;

/** Extract all numeric [x, y] pairs from every path in a scene and validate syntax/colours. */
function sceneCoords(scene) {
  const pts = [];
  for (const it of scene.items) {
    expect(it.d).toMatch(PATH_RE);
    expect(it.fill).toMatch(COLOR_RE);
    if (it.stroke) expect(it.stroke).toMatch(COLOR_RE);
    const nums = it.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    for (let i = 0; i < nums.length; i += 2) {
      expect(Number.isFinite(nums[i])).toBe(true);
      expect(Number.isFinite(nums[i + 1])).toBe(true);
      pts.push([nums[i], nums[i + 1]]);
    }
  }
  return pts;
}

function expectInsideSprite(scene) {
  const x0 = -scene.ax - 0.6;
  const x1 = scene.w - scene.ax + 0.6;
  const y0 = -scene.ay - 0.6;
  const y1 = scene.h - scene.ay + 0.6;
  for (const [x, y] of sceneCoords(scene)) {
    expect(x).toBeGreaterThanOrEqual(x0);
    expect(x).toBeLessThanOrEqual(x1);
    expect(y).toBeGreaterThanOrEqual(y0);
    expect(y).toBeLessThanOrEqual(y1);
  }
}

describe('carEraSvg catalog and metadata', () => {
  test('exports all 15 iconic car & truck generations across 4 eras', () => {
    expect(CAR_ERA_IDS.length).toBe(15);
    expect(new Set(CAR_ERA_IDS).size).toBe(15);
    const eras = new Set();
    let cars = 0, trucks = 0;
    for (const id of CAR_ERA_IDS) {
      const meta = CAR_ERA_META[id];
      expect(meta).toBeDefined();
      expect(['gen1', 'gen2', 'gen3', 'gen4']).toContain(meta.era);
      expect(typeof meta.year).toBe('number');
      expect(meta.year).toBeGreaterThanOrEqual(1930);
      expect(meta.year).toBeLessThanOrEqual(2035);
      expect(typeof meta.name).toBe('string');
      expect(meta.name.length).toBeGreaterThan(3);
      expect(['car', 'truck']).toContain(meta.kind);
      eras.add(meta.era);
      if (meta.kind === 'car') cars++;
      else trucks++;
    }
    expect(eras.size).toBe(4);
    expect(cars).toBe(11);
    expect(trucks).toBe(4);
  });
});

describe('carEraSvg geometry across all 15 generations x 4 directions', () => {
  test('every generation renders a bounded, rich scene in all 4 directions with exact anchors', () => {
    for (const id of CAR_ERA_IDS) {
      const meta = CAR_ERA_META[id];
      for (const dir of DIRS) {
        const scene = carEraScene(id, dir, '#3b82f6');
        expect(scene.eraId).toBe(id);
        expect(scene.dir).toBe(dir);
        expect(scene.kind).toBe(meta.kind);
        expect(scene.items.length).toBeGreaterThanOrEqual(15);
        if (meta.kind === 'truck') {
          expect([scene.w, scene.h, scene.ax, scene.ay]).toEqual([56, 56, 28, 36.96]);
        } else {
          expect([scene.w, scene.h, scene.ax, scene.ay]).toEqual([40, 40, 20, 28]);
        }
        expectInsideSprite(scene);
      }
    }
  });

  test('scenes are deterministic and produce 4 distinct directional views per model', () => {
    for (const id of CAR_ERA_IDS) {
      expect(carEraScene(id, 2, '#dc2626')).toEqual(carEraScene(id, 2, '#dc2626'));
      const sigs = DIRS.map((d) => JSON.stringify(carEraScene(id, d, '#dc2626').items.map((it) => it.d)));
      expect(new Set(sigs).size).toBe(4);
    }
  });

  test('every one of the 15 generations has a unique visual silhouette', () => {
    const sigs = CAR_ERA_IDS.map((id) => JSON.stringify(carEraScene(id, 2, '#3b82f6').items.map((it) => it.d)));
    expect(new Set(sigs).size).toBe(15);
  });

  test('invalid direction or unknown eraId fall back safely', () => {
    const badDir = carEraScene('car_1950s_cruiser', 99, '#3b82f6');
    expect(badDir.dir).toBe(2);
    expectInsideSprite(badDir);
    const badId = carEraScene('unknown_model', 4, '#3b82f6');
    expect(badId.eraId).toBe('car_1970s_sedan');
    expectInsideSprite(badId);
  });
});

describe('carEraSvg smooth 16-angle rotation across all 15 generations x 16 heading bins', () => {
  test('every generation renders bounded, valid SVG across all 16 heading bins (0..15)', () => {
    expect(HEADING_STEPS).toBe(16);
    for (const id of CAR_ERA_IDS) {
      const meta = CAR_ERA_META[id];
      const pathSigs = new Set();
      const svgSigs = new Set();
      const cardinalSigs = new Set();

      for (let bin = 0; bin < HEADING_STEPS; bin++) {
        const ang = binToAngle(bin, HEADING_STEPS);
        const scene = carEraScene(id, 2, '#3b82f6', ang);
        expect(scene.eraId).toBe(id);
        expect(scene.bin).toBe(bin);
        expect(scene.items.length).toBeGreaterThanOrEqual(15);
        if (meta.kind === 'truck') {
          expect([scene.w, scene.h, scene.ax, scene.ay]).toEqual([56, 56, 28, 36.96]);
        } else {
          expect([scene.w, scene.h, scene.ax, scene.ay]).toEqual([40, 40, 20, 28]);
        }
        expectInsideSprite(scene);

        const svg = carEraSceneSvg(scene);
        expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
        expect(svg.includes(`viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}"`)).toBe(true);
        expect(svg.endsWith('</svg>')).toBe(true);
        expect((svg.match(/<path /g) || []).length).toBe(scene.items.length);

        const pathSig = JSON.stringify(scene.items.map((it) => it.d));
        pathSigs.add(pathSig);
        svgSigs.add(svg);
        if (bin % 4 === 0) cardinalSigs.add(pathSig);
      }

      // All 16 heading bins produce distinct silhouettes and SVGs (including curved/diagonal angles)
      expect(pathSigs.size).toBe(16);
      expect(svgSigs.size).toBe(16);
      expect(cardinalSigs.size).toBe(4);
    }
  });

  test('3-arg cardinal calls match corresponding 4-arg heading bins and angles quantize to nearest bin', () => {
    const dirToBin = { 2: 0, 4: 4, 8: 8, 1: 12 };
    for (const id of CAR_ERA_IDS) {
      for (const dir of DIRS) {
        const expectedBin = dirToBin[dir];
        const s3 = carEraScene(id, dir, '#2563eb');
        const s4 = carEraScene(id, dir, '#2563eb', binToAngle(expectedBin, HEADING_STEPS));
        expect(s3.bin).toBe(expectedBin);
        expect(s3).toEqual(s4);
      }
      // Small perturbation within bin 3 (67.5 deg) quantizes identically to canonical bin 3
      const bin3Ang = binToAngle(3, HEADING_STEPS);
      const exact = carEraScene(id, 2, '#f59e0b', bin3Ang);
      const nudged = carEraScene(id, 2, '#f59e0b', bin3Ang + 0.05);
      expect(nudged.bin).toBe(3);
      expect(nudged).toEqual(exact);
    }
  });
});

describe('carEraSvg color tinting and standalone SVG serialisation', () => {
  test('custom colour tints every generation and invalid colour falls back to default', () => {
    for (const id of CAR_ERA_IDS) {
      const blue = carEraScene(id, 2, '#2563eb');
      const red = carEraScene(id, 2, '#dc2626');
      expect(blue.items).not.toEqual(red.items);
      const fallback = carEraScene(id, 2, 'not-a-hex');
      expect(fallback.color).toBe('#3b82f6');
      expect(fallback.items).toEqual(carEraScene(id, 2, '#3b82f6').items);
    }
  });

  test('carEraSceneSvg returns a valid standalone SVG document for every generation and direction', () => {
    for (const id of CAR_ERA_IDS) {
      for (const dir of DIRS) {
        const scene = carEraScene(id, dir, '#10b981');
        const svg = carEraSceneSvg(scene);
        expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
        expect(svg.includes(`viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}"`)).toBe(true);
        expect(svg.endsWith('</svg>')).toBe(true);
        const pathCount = (svg.match(/<path /g) || []).length;
        expect(pathCount).toBe(scene.items.length);
      }
    }
  });
});

describe('carEraSvg headless Path2D fallback & cache clearing', () => {
  test('without Path2D/document, carEraSvgReady is false and sprite helpers fail safely', () => {
    expect(carEraSvgReady()).toBe(false);
    expect(vectorCarEraSprite('car_2030_robotaxi', 2, '#3b82f6')).toBeNull();
    expect(vectorCarEraSprite('car_2030_robotaxi', 2, '#3b82f6', Math.PI / 4)).toBeNull();
    expect(vectorCarEraSprite('nonexistent', 2, '#3b82f6')).toBeNull();
    expect(drawCarEraScene(null, carEraScene('car_1930s_coupe', 2))).toBe(false);
    expect(() => clearCarEraSprites()).not.toThrow();
  });
});

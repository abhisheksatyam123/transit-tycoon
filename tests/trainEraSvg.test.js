// Pure-code isometric SVG multi-generation train art (js/renderer/svg/trainEraSvg.js).
import { describe, test, expect } from 'bun:test';
import {
  TRAIN_ERA_IDS,
  TRAIN_ERA_META,
  trainEraScene,
  trainEraSceneSvg,
  drawTrainEraScene,
  trainEraSvgReady,
  vectorTrainEraSprite,
  clearTrainEraSprites,
} from '../js/renderer/svg/vehicles/trainEraSvg.js';
import { HEADING_STEPS, binToAngle } from '../js/renderer/svg/isoAngle.js';

const DIRS = [1, 2, 4, 8];
const PATH_RE = /^M-?[\d.]+ -?[\d.]+(?:[LC][-\d.\s]+)+Z$/;
const COLOR_RE = /^(#[0-9a-f]{6}|rgba?\([\d.,\s]+\))$/i;

/** Extract all [x, y] coordinate pairs from a scene and validate path/color syntax. */
function validateAndExtractCoords(scene) {
  const out = [];
  for (const it of scene.items) {
    expect(it.d).toMatch(PATH_RE);
    expect(COLOR_RE.test(it.fill)).toBe(true);
    if (it.stroke) expect(COLOR_RE.test(it.stroke)).toBe(true);
    const nums = it.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    for (let i = 0; i < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
  }
  return out;
}

/** Verify every vertex lies within the 56x56 sprite box around anchor (28, 36.96). */
function expectInsideSprite(scene) {
  const x0 = -scene.ax - 0.6;
  const x1 = scene.w - scene.ax + 0.6;
  const y0 = -scene.ay - 0.6;
  const y1 = scene.h - scene.ay + 0.6;
  for (const [x, y] of validateAndExtractCoords(scene)) {
    expect(Number.isFinite(x)).toBe(true);
    expect(Number.isFinite(y)).toBe(true);
    expect(x).toBeGreaterThanOrEqual(x0);
    expect(x).toBeLessThanOrEqual(x1);
    expect(y).toBeGreaterThanOrEqual(y0);
    expect(y).toBeLessThanOrEqual(y1);
  }
}

describe('trainEraSvg metadata & catalog', () => {
  test('exports all 11 iconic train generations with complete metadata', () => {
    expect(TRAIN_ERA_IDS.length).toBe(11);
    const expectedIds = [
      'steam_tank',
      'steam_pacific',
      'steam_streamliner',
      'diesel_bulldog',
      'diesel_hood',
      'electric_crocodile',
      'electric_taurus',
      'hst_shinkansen',
      'hst_tgv',
      'monorail_straddle',
      'maglev_transrapid',
    ];
    expect([...TRAIN_ERA_IDS]).toEqual(expectedIds);

    const validTracks = new Set(['rail', 'elrail', 'monorail', 'maglev']);
    for (const id of TRAIN_ERA_IDS) {
      const meta = TRAIN_ERA_META[id];
      expect(meta).toBeDefined();
      expect(typeof meta.era).toBe('string');
      expect(meta.era.length).toBeGreaterThan(0);
      expect(typeof meta.year).toBe('number');
      expect(meta.year).toBeGreaterThanOrEqual(1920);
      expect(meta.year).toBeLessThanOrEqual(2035);
      expect(typeof meta.name).toBe('string');
      expect(meta.name.length).toBeGreaterThan(0);
      expect(validTracks.has(meta.track)).toBe(true);
    }
  });
});

describe('trainEraSvg isometric scenes across all 11 generations x 4 directions', () => {
  test('every generation renders a rich, bounded 56x56 scene in all 4 directions', () => {
    for (const id of TRAIN_ERA_IDS) {
      for (const dir of DIRS) {
        const scene = trainEraScene(id, dir, '#2563eb');
        expect(scene.kind).toBe('train_era');
        expect(scene.eraId).toBe(id);
        expect(scene.dir).toBe(dir);
        expect(scene.w).toBe(56);
        expect(scene.h).toBe(56);
        expect(scene.ax).toBe(28);
        expect(scene.ay).toBe(36.96);
        expect(scene.items.length).toBeGreaterThanOrEqual(20);
        expectInsideSprite(scene);
      }
    }
  });

  test('scenes are deterministic and visually distinct across all 4 directions', () => {
    for (const id of TRAIN_ERA_IDS) {
      expect(trainEraScene(id, 2, '#dc2626')).toEqual(trainEraScene(id, 2, '#dc2626'));
      const sigs = DIRS.map((d) => JSON.stringify(trainEraScene(id, d, '#2563eb').items.map((it) => it.d)));
      expect(new Set(sigs).size).toBe(4);
    }
  });

  test('every one of the 11 generations has a unique silhouette', () => {
    const sigs = TRAIN_ERA_IDS.map((id) =>
      JSON.stringify(trainEraScene(id, 2, '#2563eb').items.map((it) => it.d))
    );
    expect(new Set(sigs).size).toBe(11);
  });

  test('invalid dir, livery, or unknown eraId gracefully fall back to defaults', () => {
    const fallback = trainEraScene('unknown_train', 99, 'not-a-hex');
    expect(fallback.eraId).toBe('steam_tank');
    expect(fallback.dir).toBe(2);
    expect(fallback.livery).toBe('#2563eb');
    expect(fallback).toEqual(trainEraScene('steam_tank', 2, '#2563eb'));
  });
});

describe('trainEraSvg 16-heading smooth rotation across all 11 generations', () => {
  test('all 11 generations render bounded, valid scenes across all 16 heading bins (0..15)', () => {
    expect(HEADING_STEPS).toBe(16);
    for (const id of TRAIN_ERA_IDS) {
      for (let bin = 0; bin < HEADING_STEPS; bin++) {
        const ang = binToAngle(bin, HEADING_STEPS);
        const scene = trainEraScene(id, 2, '#2563eb', ang);
        expect(scene.kind).toBe('train_era');
        expect(scene.eraId).toBe(id);
        expect(scene.bin).toBe(bin);
        expect(scene.angle).toBeCloseTo(ang, 10);
        expect(scene.w).toBe(56);
        expect(scene.h).toBe(56);
        expect(scene.items.length).toBeGreaterThanOrEqual(16);
        expectInsideSprite(scene);
      }
    }
  });

  test('all 16 heading bins produce distinct silhouettes including diagonal/curved angles', () => {
    for (const id of TRAIN_ERA_IDS) {
      const sigs = [];
      for (let bin = 0; bin < HEADING_STEPS; bin++) {
        const scene = trainEraScene(id, 2, '#2563eb', binToAngle(bin, HEADING_STEPS));
        sigs.push(JSON.stringify(scene.items.map((it) => it.d)));
      }
      expect(new Set(sigs).size).toBe(HEADING_STEPS);
      // Confirm diagonal/curved bins (e.g. bin 1 = 22.5°, bin 2 = 45°, bin 3 = 67.5°) differ from cardinals (0, 4, 8, 12)
      const cardinalSet = new Set([sigs[0], sigs[4], sigs[8], sigs[12]]);
      for (const diagBin of [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15]) {
        expect(cardinalSet.has(sigs[diagBin])).toBe(false);
      }
    }
  });

  test('cardinal dir bits align with quantized bins 0, 4, 8, 12 and nearby angles quantize identically', () => {
    const dirToBin = [
      [2, 0],
      [4, 4],
      [8, 8],
      [1, 12],
    ];
    for (const [dir, expectedBin] of dirToBin) {
      const fromDir = trainEraScene('hst_shinkansen', dir, '#2563eb');
      const fromAng = trainEraScene('hst_shinkansen', dir, '#2563eb', binToAngle(expectedBin));
      expect(fromDir.bin).toBe(expectedBin);
      expect(fromDir).toEqual(fromAng);
    }
    // Slight perturbation within the same 22.5-degree sector quantizes to the exact same scene
    const a0 = binToAngle(3);
    const s0 = trainEraScene('steam_pacific', 2, '#dc2626', a0);
    const s1 = trainEraScene('steam_pacific', 2, '#dc2626', a0 + 0.05);
    expect(s1.bin).toBe(3);
    expect(s1).toEqual(s0);
  });

  test('trainEraSceneSvg produces valid standalone <svg> for all 11 generations x 16 heading bins', () => {
    for (const id of TRAIN_ERA_IDS) {
      for (let bin = 0; bin < HEADING_STEPS; bin++) {
        const scene = trainEraScene(id, 2, '#2563eb', binToAngle(bin, HEADING_STEPS));
        const svg = trainEraSceneSvg(scene);
        expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
        expect(svg.endsWith('</svg>')).toBe(true);
        expect(svg).toContain('viewBox="-28 -36.96 56 56"');
        expect(svg).toContain('width="56" height="56"');
        const pathMatches = svg.match(/<path d="/g) || [];
        expect(pathMatches.length).toBe(scene.items.length);
      }
    }
  });
});

describe('trainEraSvg livery tinting', () => {
  test('changing livery colour tints every one of the 11 generations', () => {
    for (const id of TRAIN_ERA_IDS) {
      const blue = trainEraScene(id, 2, '#2563eb');
      const crimson = trainEraScene(id, 2, '#dc2626');
      const emerald = trainEraScene(id, 2, '#059669');
      expect(JSON.stringify(blue.items)).not.toBe(JSON.stringify(crimson.items));
      expect(JSON.stringify(blue.items)).not.toBe(JSON.stringify(emerald.items));
      expect(JSON.stringify(crimson.items)).not.toBe(JSON.stringify(emerald.items));
    }
  });
});

describe('trainEraSvg standalone SVG output & headless fallback', () => {
  test('trainEraSceneSvg returns a valid standalone SVG document for every generation & direction', () => {
    for (const id of TRAIN_ERA_IDS) {
      for (const dir of DIRS) {
        const scene = trainEraScene(id, dir, '#2563eb');
        const svg = trainEraSceneSvg(scene);
        expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
        expect(svg.endsWith('</svg>')).toBe(true);
        expect(svg).toContain('viewBox="-28 -36.96 56 56"');
        expect(svg).toContain('width="56" height="56"');
        const pathMatches = svg.match(/<path d="/g) || [];
        expect(pathMatches.length).toBe(scene.items.length);
      }
    }
  });

  test('headless environment without Path2D/document safely returns false/null', () => {
    expect(trainEraSvgReady()).toBe(false);
    expect(drawTrainEraScene(null, trainEraScene('steam_tank', 2))).toBe(false);
    expect(vectorTrainEraSprite('maglev_transrapid', 2, '#2563eb')).toBeNull();
    expect(vectorTrainEraSprite('maglev_transrapid', 2, '#2563eb', Math.PI / 4)).toBeNull();
    expect(() => clearTrainEraSprites()).not.toThrow();
  });
});

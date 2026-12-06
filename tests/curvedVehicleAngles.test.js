// Track 1: Smooth 16-angle curved road & curved rail vehicle rendering (js/renderer/svg/vehicleSvg.js).
import { describe, test, expect } from 'bun:test';
import {
  carScene,
  vehicleScene,
  vectorCarSprite,
  vectorVehicleSprite,
  clearVehicleSprites,
} from '../js/renderer/svg/vehicles/vehicleSvg.js';
import {
  HEADING_STEPS,
  angleToBin,
  binToAngle,
} from '../js/renderer/svg/isoAngle.js';
import { CAR_TYPES, CAR_PALETTE } from '../js/renderer/sprites/cars.js';
import { setCargoColorMap } from '../js/renderer/sprites/cargoColors.js';

setCargoColorMap({ COAL: '#26262b', WOOD: '#8b5a2b', STEL: '#8b95a5', OIL: '#1f2937', IORE: '#8c3b2b', GOOD: '#d97706', GRAI: '#eab308', FOOD: '#22c55e' });

const PATH_RE = /^M-?[\d.]+ -?[\d.]+(?:[LC][-\d.\s]+)+Z$/;
const COLOR_RE = /^(#[0-9a-f]{6}|rgba?\([\d.,\s]+\))$/i;

const ALL_BINS = Array.from({ length: HEADING_STEPS }, (_, i) => i);
const CARDINAL_BINS = [0, 4, 8, 12];
const DIAG_BINS = [2, 6, 10, 14];
const CURVE_MID_BINS = [1, 3, 5, 7, 9, 11, 13, 15];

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

const sceneSig = (scene) => scene.items.map((it) => it.d).join('|');

describe('16-angle curved town cars & supply trucks', () => {
  test('all 20 CAR_TYPES render bounded valid geometry across all 16 bins (cardinal, 45° diagonal, 22.5° curve mid)', () => {
    for (let t = 0; t < CAR_TYPES.length; t++) {
      const sigs = new Set();
      for (const bin of ALL_BINS) {
        const ang = binToAngle(bin);
        const sc = carScene(t, t % CAR_PALETTE.length, 2, ang);
        expect(sc.kind).toBe('car');
        expect([sc.w, sc.h, sc.ax, sc.ay]).toEqual([40, 40, 20, 28]);
        expect(sc.items.length).toBeGreaterThan(5);
        expectInsideSprite(sc);
        sigs.add(sceneSig(sc));
      }
      expect(sigs.size).toBe(HEADING_STEPS);
    }
  });

  test('cardinal bins (0, 4, 8, 12) match legacy cardinal builders identically', () => {
    const map = [[0, 2], [4, 4], [8, 8], [12, 1]];
    for (const [bin, dir] of map) {
      const legacy = carScene(1, 3, dir);
      const angled = carScene(1, 3, 2, binToAngle(bin));
      expect(angled).toEqual(legacy);
    }
  });

  test('diagonal (45°) and curve mid-angles (22.5°) attach bin and ang metadata', () => {
    for (const bin of [...DIAG_BINS, ...CURVE_MID_BINS]) {
      const sc = carScene(CAR_TYPES.indexOf('box_truck'), 2, 2, binToAngle(bin));
      expect(sc.bin).toBe(bin);
      expect(sc.ang).toBeCloseTo(binToAngle(bin), 6);
    }
  });
});

describe('16-angle curved buses, trolleybuses, and trams', () => {
  const cases = [
    { label: 'city bus', info: { modelId: 'bus_city', id: 1, kind: 'road', roadType: 'bus', ownerId: null } },
    { label: 'express coach', info: { modelId: 'bus_express_coach', id: 2, kind: 'road', roadType: 'bus', ownerId: null } },
    { label: 'double-decker bus', info: { modelId: 'bus_doubledecker', id: 3, kind: 'road', roadType: 'bus', ownerId: null } },
    { label: 'articulated bus', info: { modelId: 'bus_artic', id: 4, kind: 'road', roadType: 'bus', ownerId: null } },
    { label: 'lowfloor EV bus', info: { modelId: 'bus_lowfloor_ev', id: 5, kind: 'road', roadType: 'bus', ownerId: null } },
    { label: 'trolleybus', info: { modelId: 'bus_city', id: 6, kind: 'road', roadType: 'bus', livery: 'trolley', ownerId: null } },
    { label: 'electric tram', info: { modelId: 'tram_electric', id: 7, kind: 'road', roadType: 'tram', ownerId: null } },
    { label: 'modern lowfloor tram', info: { modelId: 'tram_lowfloor', id: 8, kind: 'road', roadType: 'tram', ownerId: null } },
    { label: 'horse tram', info: { modelId: 'tram_horse', id: 9, kind: 'road', roadType: 'tram', ownerId: null } },
  ];

  for (const tc of cases) {
    test(`${tc.label} produces 16 distinct bounded scenes across all 16 bins`, () => {
      const sigs = new Set();
      for (const bin of ALL_BINS) {
        const sc = vehicleScene('bus', 2, 'PASS', 0.5, tc.info, '#1d4ed8', undefined, binToAngle(bin));
        expect(sc).not.toBeNull();
        expect([sc.w, sc.h, sc.ax, sc.ay]).toEqual([56, 56, 28, 36.96]);
        expect(sc.items.length).toBeGreaterThan(8);
        expectInsideSprite(sc);
        sigs.add(sceneSig(sc));
      }
      expect(sigs.size).toBe(HEADING_STEPS);
    });
  }
});

describe('16-angle curved trucks & semi-trailers', () => {
  const cases = [
    { label: 'bulk tipper', cargo: 'COAL', info: { modelId: 'trk_bulk', id: 10, kind: 'road', roadType: 'road' } },
    { label: 'box truck', cargo: 'GOOD', info: { modelId: 'trk_goods', id: 11, kind: 'road', roadType: 'road' } },
    { label: 'tanker truck', cargo: 'OIL', info: { modelId: 'trk_tanker', id: 12, kind: 'road', roadType: 'road' } },
    { label: 'log truck', cargo: 'WOOD', info: { modelId: 'trk_log', id: 13, kind: 'road', roadType: 'road' } },
    { label: 'container semi', cargo: 'GOOD', info: { modelId: 'trk_container_semi', id: 14, kind: 'road', roadType: 'road' } },
    { label: 'mining dumper', cargo: 'IORE', info: { modelId: 'trk_mining_dumper', id: 15, kind: 'road', roadType: 'road' } },
    { label: 'artic semi tractor', cargo: 'COAL', sec: 0, info: { modelId: 'trk_artic', id: 16, kind: 'road', roadType: 'road' } },
    { label: 'artic semi trailer', cargo: 'COAL', sec: 1, info: { modelId: 'trk_artic', id: 16, kind: 'road', roadType: 'road' } },
  ];

  for (const tc of cases) {
    test(`${tc.label} produces 16 distinct bounded scenes and respects cargo fill`, () => {
      const sigs = new Set();
      for (const bin of ALL_BINS) {
        const sc = vehicleScene('truck', 2, tc.cargo, 1, tc.info, undefined, tc.sec, binToAngle(bin));
        expect(sc.kind).toBe('truck');
        expectInsideSprite(sc);
        sigs.add(sceneSig(sc));
      }
      expect(sigs.size).toBe(HEADING_STEPS);
    });
  }

  test('diagonal truck reflects fill=0 vs fill=1', () => {
    const empty = vehicleScene('truck', 2, 'COAL', 0, { modelId: 'trk_bulk', id: 10 }, undefined, undefined, binToAngle(2));
    const full = vehicleScene('truck', 2, 'COAL', 1, { modelId: 'trk_bulk', id: 10 }, undefined, undefined, binToAngle(2));
    expect(full.items.length).toBeGreaterThan(empty.items.length);
  });
});

describe('16-angle curved rail locomotives, metro cars, and rail wagons', () => {
  const locos = [
    { label: 'steam_small', modelId: 'eng_puffer' },
    { label: 'steam_big', modelId: 'eng_comet' },
    { label: 'diesel', modelId: 'eng_thunder' },
    { label: 'electric', modelId: 'eng_arrow' },
    { label: 'volt_electric', modelId: 'eng_volt' },
    { label: 'heavy_freight_electric', modelId: 'eng_heavy_freight' },
    { label: 'hst', modelId: 'eng_bolt' },
    { label: 'shinkansen', modelId: 'eng_shinkansen' },
    { label: 'maglev', modelId: 'eng_maglev_x' },
  ];

  for (const l of locos) {
    test(`locomotive (${l.label}) produces 16 distinct bounded scenes`, () => {
      const sigs = new Set();
      for (const bin of ALL_BINS) {
        const sc = vehicleScene('loco', 2, '', 0, { modelId: l.modelId, id: 20 }, undefined, undefined, binToAngle(bin));
        expect(sc.kind).toBe('loco');
        expectInsideSprite(sc);
        sigs.add(sceneSig(sc));
      }
      expect(sigs.size).toBe(HEADING_STEPS);
    });
  }

  test('metro lead car and passenger car produce 16 distinct bounded scenes with line stripe', () => {
    for (const part of ['loco', 'wagon']) {
      const sigs = new Set();
      for (const bin of ALL_BINS) {
        const sc = vehicleScene(part, 2, 'PASS', 1, { kind: 'train', metroLine: 'L1', livery: '#16a34a', id: 30 }, undefined, undefined, binToAngle(bin));
        expect(sc.kind).toBe(part);
        expectInsideSprite(sc);
        sigs.add(sceneSig(sc));
      }
      expect(sigs.size).toBe(HEADING_STEPS);
    }
    const green = vehicleScene('loco', 2, 'PASS', 1, { kind: 'train', metroLine: 'L1', livery: '#16a34a', id: 30 }, undefined, undefined, binToAngle(3));
    const red = vehicleScene('loco', 2, 'PASS', 1, { kind: 'train', metroLine: 'L1', livery: '#dc2626', id: 30 }, undefined, undefined, binToAngle(3));
    expect(JSON.stringify(green.items)).not.toBe(JSON.stringify(red.items));
  });

  const wagonCargos = ['PASS', 'MAIL', 'OIL', 'WOOD', 'STEL', 'LVST', 'GOOD', 'GRAI', 'COAL', 'IORE'];
  for (const cargo of wagonCargos) {
    test(`rail wagon (${cargo}) renders bounded valid geometry across all 16 bins`, () => {
      const sigs = new Set();
      for (const bin of ALL_BINS) {
        const sc = vehicleScene('wagon', 2, cargo, 1, { modelId: 'wag_hopper', id: 40 }, undefined, undefined, binToAngle(bin));
        expect(sc.kind).toBe('wagon');
        expectInsideSprite(sc);
        sigs.add(sceneSig(sc));
      }
      // Symmetric wagons can share geometry across opposite headings (180°), so >= 8 distinct orientations
      expect(sigs.size).toBeGreaterThanOrEqual(8);
    });
  }

  test('open hopper wagon reflects fill=0 vs fill=1 on curved rail', () => {
    const empty = vehicleScene('wagon', 2, 'COAL', 0, { modelId: 'wag_hopper' }, undefined, undefined, binToAngle(5));
    const full = vehicleScene('wagon', 2, 'COAL', 1, { modelId: 'wag_hopper' }, undefined, undefined, binToAngle(5));
    expect(full.items.length).toBeGreaterThan(empty.items.length);
  });

  test('sprite cache helpers gracefully return null without Path2D and accept angleRad', () => {
    clearVehicleSprites();
    expect(vectorCarSprite(0, 0, 2, binToAngle(3))).toBeNull();
    expect(vectorVehicleSprite('loco', 2, '', 0, { modelId: 'eng_thunder' }, undefined, undefined, binToAngle(7))).toBeNull();
    for (const bin of CARDINAL_BINS) {
      expect(angleToBin(binToAngle(bin))).toBe(bin);
    }
  });
});

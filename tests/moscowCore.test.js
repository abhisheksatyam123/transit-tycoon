/**
 * Moscow core crop (focus mode, js/config/features.js moscowFullMap off): cropBakedMap is pure and
 * exact on a hand-made fixture; the real build on the cropped 160 x 160 core is playable and stays inside
 * its map. The preload (bunfig.toml) turns every flag on; this file switches moscowFullMap off and back on.
 */
import '../js/simulation/scenarios/moscowData.js'; // registers the Moscow data (Node: no dynamic import)
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { encodeRLE, decodeRLE } from '../js/config/maps/rle.js';
import { cropBakedMap, MOSCOW_CORE } from '../js/simulation/scenarios/moscowCrop.js';
import { Game } from '../js/simulation/game.js';
import { findVehiclePath } from '../js/simulation/routing.js';
import { drawLm3dObjects } from '../js/renderer/sprites/lm3d.js';
import { LM3D } from '../js/simulation/scenarios/moscowRegistry.js';
import { HALF_W, HALF_H } from '../js/renderer/iso.js';
import { setFeatures } from '../js/config/features.js';

/** Hand-made 6 x 5 baked fixture: layer chars are row-major, one per tile. */
function fixture() {
  const rows = ['gggwww', 'g1234a', 'gggppp', 'wwwfff', 'ggggg1'];
  const flat = rows.join('');
  const roadRows = ['000000', '011100', '000100', '000000', '000000'];
  return {
    name: 'Fixture', attribution: 'test', tileMeters: 100,
    width: 6, height: 5,
    bbox: { s: 10, w: 20, n: 15, e: 30 },
    terrain: encodeRLE(flat),
    road: encodeRLE(roadRows.join('')),
    roadClass: encodeRLE('-'.repeat(30)),
    density: encodeRLE('0'.repeat(30)),
    districts: [{ name: 'in', nameEn: 'in', x: 2, y: 2 }, { name: 'out', nameEn: 'out', x: 0, y: 0 }],
    landmarks: [{ id: 'k', name: 'K', x: 3, y: 3 }, { id: 'far', name: 'F', x: 5, y: 4 }],
    airports: [
      { id: 'A', name: 'a', nameEn: 'a', x: 2, y: 2, w: 2, h: 2, runways: [{ x1: 2, y1: 2, x2: 3, y2: 3 }] },
      { id: 'B', name: 'b', nameEn: 'b', x: 4, y: 3, w: 2, h: 2, runways: [] },
    ],
    metroLines: [
      { ref: '1', name: 'L1', nameEn: 'L1', color: '#fff', stations: [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 5, y: 4 }] },
      { ref: '2', name: 'L2', nameEn: 'L2', color: '#fff', stations: [{ x: 0, y: 0 }, { x: 5, y: 0 }] },
    ],
    railStations: [],
  };
}

describe('moscowCrop: RLE codec', () => {
  test('decode(encode(s)) === s for runs, single chars and mixed alphabets', () => {
    const samples = ['', 'a', 'aaaa', 'abcabc', 'g'.repeat(100) + 'w'.repeat(3) + 'p', '0123456789abcdefghijklmnopqrstuvwxyz'.repeat(3), '-'.repeat(1000)];
    for (const s of samples) expect(decodeRLE(encodeRLE(s), s.length)).toBe(s);
  });
  test('encode output matches the baked format (char + base-36 count, "." separated)', () => {
    expect(encodeRLE('gggw')).toBe('g3.w1');
    expect(encodeRLE('g'.repeat(56))).toBe('g1k');
  });
});

describe('moscowCrop: cropBakedMap on a fixture', () => {
  const base = fixture();
  const snapshot = JSON.stringify(base);
  const rect = { x0: 1, y0: 1, w: 3, h: 3 };
  const out = cropBakedMap(base, rect);
  const W = base.width;

  test('size, crop record and kept metadata', () => {
    expect(out.width).toBe(3);
    expect(out.height).toBe(3);
    expect(out.crop).toEqual({ x0: 1, y0: 1, w: 3, h: 3 });
    expect(out.name).toBe('Fixture');
    expect(out.attribution).toBe('test');
    expect(out.tileMeters).toBe(100);
  });

  test('RLE layers are cropped row by row', () => {
    const flat = ['gggwww', 'g1234a', 'gggppp', 'wwwfff', 'ggggg1'].join('');
    let want = '';
    for (let y = 1; y < 4; y++) want += flat.slice(y * W + 1, y * W + 4);
    expect(decodeRLE(out.terrain, 9)).toBe(want);
    // baked road rows: '000000', '011100', '000100', ... -> cropped rows '111', '001', '000'
    expect(decodeRLE(out.road, 9)).toBe('111' + '001' + '000');
  });

  test('point lists are shifted by (-x0,-y0) and filtered to the rect', () => {
    expect(out.districts).toEqual([{ name: 'in', nameEn: 'in', x: 1, y: 1 }]);
    expect(out.landmarks).toEqual([{ id: 'k', name: 'K', x: 2, y: 2 }]);
    // airport A (2..3, 2..3) fits after the shift; airport B (4..5, 3..4) does not fit in 3x3
    expect(out.airports.map((a) => a.id)).toEqual(['A']);
    expect(out.airports[0]).toMatchObject({ x: 1, y: 1, w: 2, h: 2 });
    expect(out.airports[0].runways).toEqual([{ x1: 1, y1: 1, x2: 2, y2: 2 }]);
  });

  test('metro lines keep only inside stations and drop lines with fewer than two', () => {
    expect(out.metroLines.map((l) => l.ref)).toEqual(['1']);
    expect(out.metroLines[0].stations).toEqual([{ x: 0, y: 0 }, { x: 1, y: 1 }]);
  });

  test('bbox is cropped linearly from the baked bbox', () => {
    // lon per tile = (30-20)/6, lat per tile = (15-10)/5
    expect(out.bbox.w).toBeCloseTo(20 + 1 * 10 / 6, 4);
    expect(out.bbox.e).toBeCloseTo(20 + 4 * 10 / 6, 4);
    expect(out.bbox.n).toBeCloseTo(15 - 1, 4);
    expect(out.bbox.s).toBeCloseTo(15 - 4, 4);
  });

  test('the input is never mutated', () => {
    expect(JSON.stringify(base)).toBe(snapshot);
    expect(out).not.toBe(base);
  });

  test('rejects a rect outside the map', () => {
    expect(() => cropBakedMap(base, { x0: 4, y0: 0, w: 3, h: 1 })).toThrow();
  });
});

describe('moscowCrop: Moscow core build with moscowFullMap off', () => {
  let game;
  beforeAll(() => {
    setFeatures({ moscowFullMap: false });
    game = Game.create({ scenario: 'moscow', seed: 1 });
  }, 240000);
  afterAll(() => {
    setFeatures({ moscowFullMap: true });
  });

  test('the map is the 160 x 160 core and records its crop', () => {
    expect(game.state.map.width).toBe(160);
    expect(game.state.map.height).toBe(160);
    expect(game.state.map.width).toBe(MOSCOW_CORE.w);
    expect(game.state.scenarioMeta.crop).toEqual(MOSCOW_CORE);
  });

  test('towns, population and vehicles are present', () => {
    const s = game.state;
    expect(s.towns.length).toBeGreaterThan(10);
    expect(s.towns.reduce((a, t) => a + (t.population || 0), 0)).toBeGreaterThan(0);
    expect(s.vehicles.length).toBeGreaterThan(0);
  });

  test('every station, town, industry, depot and vehicle lies inside the map', () => {
    const s = game.state, W = s.map.width, H = s.map.height;
    const inside = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < W && y < H;
    for (const st of s.stations) for (const t of st.tiles) expect(inside(t.x, t.y)).toBe(true);
    for (const t of s.towns) expect(inside(t.x, t.y)).toBe(true);
    for (const i of s.industries || []) expect(inside(i.x, i.y) && inside(i.x + i.w - 1, i.y + i.h - 1)).toBe(true);
    for (const d of s.depots || []) expect(inside(d.x, d.y)).toBe(true);
    for (const v of s.vehicles) {
      expect(inside(v.tx, v.ty)).toBe(true);
      for (const p of v.path || []) expect(inside(p.x, p.y)).toBe(true);
    }
  });

  test('the Kremlin landmark is stamped on the core map', () => {
    const tiles = game.state.map.tiles.filter((t) => t.building?.type === 'landmark' && t.building.id === 'kremlin');
    expect(tiles.length).toBeGreaterThan(0);
  });

  test('steps 30 days without throwing and save/load keeps the crop', () => {
    game.stepDays(30);
    const back = Game.deserialize(game.serialize());
    expect(back.state.map.width).toBe(160);
    expect(back.state.map.height).toBe(160);
    expect(back.state.scenarioMeta.crop).toEqual(MOSCOW_CORE);
    expect(back.state.vehicles.length).toBe(game.state.vehicles.length);
 }, 240000);
});

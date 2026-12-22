// Rendering regressions that can be checked without a GPU: city-building textures, climate flags.
import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { WorldSprites } from '../js/gpu2d/worldSprites.js';
import { Gpu2DRenderer } from '../js/gpu2d/Gpu2DRenderer.js';
import { BaseOverlayRenderer } from '../js/renderer/core/baseOverlayRenderer.js';
import { toylandState } from '../js/renderer/pack/toyland.js';
import { tropicState } from '../js/renderer/pack/tropic.js';
import { arcticState } from '../js/renderer/pack/arctic.js';
import { fakeCanvas, fakeBackend } from './fixtures/fakeGpu.js';
import { catenaryPiecesByTile, sampleCurvedCatenaryEdge } from '../js/renderer/transport/catenary.js';
import { getNet } from '../js/renderer/net/index.js';
import { spawnGeneratorBubbles, liveBubbles, clearBubbles } from '../js/renderer/effects/bubbles.js';
import { CityAtlas } from '../js/gpu2d/cityAtlas.js';
import { prepareCityBuildingBuckets, CITY_CRANE_FRAMES } from '../js/renderer/city/cityBuildings.js';

let oldDocument, oldPath2D, canvases;
beforeAll(() => {
  oldPath2D = globalThis.Path2D;
  globalThis.Path2D = class { moveTo() {} lineTo() {} arc() {} ellipse() {} rect() {} closePath() {} quadraticCurveTo() {} bezierCurveTo() {} addPath() {} };
  oldDocument = globalThis.document;
  globalThis.document = { createElement: () => { canvases++; return fakeCanvas(); } };
});
afterAll(() => { globalThis.document = oldDocument; globalThis.Path2D = oldPath2D; });

function cottageTown(n) {
  const map = { width: 64, height: 64, tiles: [] };
  for (let i = 0; i < 64 * 64; i++) map.tiles.push({ terrain: 'grass', height: 1 });
  let placed = 0;
  for (let y = 4; y < 60 && placed < n; y++) {
    for (let x = 4; x < 60 && placed < n; x++, placed++) {
      map.tiles[y * 64 + x].building = { type: 'city', id: 'b' + placed, buildingId: 'cottage', anchor: true, originX: x, originY: y, w: 1, h: 1, stage: 'complete' };
    }
  }
  return { map, tick: 0, cityBuildings: [{ id: 'b0' }] };
}

describe('city building textures', () => {
  test('identical buildings share art: painting and uploads do not grow with the count or with time', () => {
    canvases = 0;
    const state = cottageTown(320);
    const sprites = new WorldSprites();
    const backend = fakeBackend();
    const atlas = new CityAtlas(backend);
    const o = { game: { state }, state, heights: { tileH: () => 1 }, range: { x0: 0, y0: 0, x1: 63, y1: 63 }, zoom: 0.6, pixelScale: 0.6, emissive: 0, reduceMotion: false, overlay: {}, smoke: null, smokeOn: false, atlas };
    const run = (tick) => { state.tick = tick; atlas?.beginFrame(); const out = sprites.cityBuildings(o); let n = 0; for (const l of out.values()) n += l.length; return n; };
    let drawn = 0;
    for (let f = 0; f < 20; f++) drawn = run(0);
    expect(drawn).toBe(320); // every building is still drawn
    for (let t = 0; t < 400; t += 4) run(t);
    expect(canvases).toBeLessThanOrEqual(8); // two working canvases and the cottage sprites, not one per building
    expect(backend.textures).toBeLessThanOrEqual(2);
    expect(backend.uploads).toBeLessThanOrEqual(8); // at most one per orientation variant and frame of animation
  });
});

describe('climate flags', () => {
  for (const [climate, stateOf] of [['toyland', toylandState], ['tropic', tropicState], ['arctic', arcticState]]) {
    test(climate + ' visuals turn on for a ' + climate + ' game', () => {
      const game = Game.create({ seed: 4, width: 64, height: 64, mapgen: { climate } });
      const setBase = BaseOverlayRenderer.prototype.setGame;
      BaseOverlayRenderer.prototype.setGame = () => {};
      try {
        const noop = () => {};
        Gpu2DRenderer.prototype.setGame.call({ heights: null, _groundCache: { reset: noop }, _objCache: { bind: noop }, _clearOccluders: noop, _worldSprites: { invalidate: noop }, invalidateGround: noop }, game);
      } finally { BaseOverlayRenderer.prototype.setGame = setBase; }
      expect(stateOf.on).toBe(true);
    });
  }
});

describe('city building looks', () => {
  const looks = (mutate, tick = 0) => {
    const state = cottageTown(2);
    state.tick = tick;
    const b = state.map.tiles[4 * 64 + 5].building;
    b.originY = 4;
    mutate?.(b);
    const pass = prepareCityBuildingBuckets({ state }, { tileH: () => 1 }, { x0: 0, y0: 0, x1: 63, y1: 63 }, { zoom: 1, reduceMotion: false });
    const items = [...pass.buckets.values()].flat();
    return pass.lookOf(items.find((it) => it.ox === 5));
  };

  test('the key covers definition, stage, floors, rotation and look', () => {
    const base = looks().key;
    for (const change of [{ buildingId: 'townhouse' }, { stage: 'frame' }, { floors: 7 }, { rot: 1 }, { variant: 2 }, { powerRatio: 0 }]) {
      const key = looks((b) => Object.assign(b, change)).key;
      expect(key).not.toBe(base);
    }
  });

  test('a still building keeps its key over time, an animated one cycles through few frames', () => {
    expect(new Set([0, 8, 80, 800].map((t) => looks(null, t).key)).size).toBe(1);
    const cranes = new Set();
    for (let t = 0; t < 4000; t += 8) cranes.add(looks((b) => { b.stage = 'frame'; }, t).key);
    expect(cranes.size).toBe(CITY_CRANE_FRAMES);
  });
});

describe('city atlas', () => {
  const sprite = fakeCanvas();
  test('never drops a look that is in use, and stops uploading once the working set fits', () => {
    const backend = fakeBackend();
    const atlas = new CityAtlas(backend, { size: 256, maxPages: 2 });
    const want = Array.from({ length: 20 }, (_, i) => 'k' + i); // needs five pages of four
    for (let f = 0; f < 30; f++) {
      atlas.beginFrame();
      for (const k of want) if (!atlas.get(k)) atlas.add(k, sprite, 100, 100, {});
      for (const k of want) expect(atlas.get(k)).toBeDefined();
    }
    expect(backend.uploads).toBe(20);
    expect(backend.destroyed).toBe(0);
  });

  test('reuses the textures of looks no longer drawn and releases overflow pages', () => {
    const backend = fakeBackend();
    const atlas = new CityAtlas(backend, { size: 256, maxPages: 2 });
    for (let f = 0; f < 50; f++) {
      atlas.beginFrame();
      for (let i = 0; i < 4; i++) atlas.add(f + ':' + i, sprite, 100, 100, {});
    }
    expect(backend.textures).toBeLessThanOrEqual(3);
    for (let f = 0; f < 700; f++) atlas.beginFrame();
    expect(atlas.pages.length).toBeLessThanOrEqual(2);
  });
});

describe('curved catenary in the depth-sorted pass', () => {
  test('cutting the wires into tile pieces loses and duplicates nothing', () => {
    const game = Game.create({ seed: 5, width: 64, height: 64, startYear: 2060 });
    const map = game.state.map;
    for (const t of map.tiles) Object.assign(t, { terrain: 'grass', height: 1, road: 0, rail: 0, owner: null, building: undefined, object: undefined });
    game.state.company.money = 1e12;
    expect(game.buildRailPath(Array.from({ length: 11 }, (_, i) => ({ x: 15 + i, y: 20 })), { electric: true }).ok).toBe(true);
    const net = getNet(map, 'rail');
    const whole = net.edges.map((e) => sampleCurvedCatenaryEdge(map, e)).filter(Boolean);
    const pieces = [...catenaryPiecesByTile(map, { x0: 0, y0: 0, x1: 63, y1: 63 }, null).entries()];
    const count = (list, key) => list.reduce((n, s) => n + s[key].length, 0);
    const spans = (list) => list.reduce((n, s) => n + s.runs.reduce((m, r) => m + r.length - 1, 0), 0);
    const cut = pieces.map(([, p]) => p);
    expect(spans(cut)).toBe(spans(whole));
    expect(spans(cut)).toBeGreaterThan(0);
    expect(count(cut, 'masts')).toBe(count(whole, 'masts'));
    expect(count(cut, 'droppers')).toBe(count(whole, 'droppers'));
    for (const [k] of pieces) expect(map.tiles[k].elec).toBeTruthy();
  });
});

describe('toyland bubbles', () => {
  const run = (frames, over = {}) => {
    clearBubbles();
    const game = Game.create({ seed: 4, width: 64, height: 64, mapgen: { climate: 'toyland' } });
    const state = game.state;
    expect(state.industries.some((i) => i.typeId === 'bubble_generator')).toBe(true);
    const before = JSON.stringify(state.industries) + state.tick;
    const view = { x0: 0, y0: 0, x1: 63, y1: 63, ...over };
    for (let f = 1; f <= frames; f++) spawnGeneratorBubbles(state, view, f, { centerH: () => 1 });
    expect(JSON.stringify(state.industries) + state.tick).toBe(before); // a visual update only
    return liveBubbles();
  };

  test('visible generators emit while frames advance, without any chunk being painted', () => {
    expect(run(2)).toBe(0);
    expect(run(60)).toBeGreaterThan(0);
  });

  test('generators outside the view emit nothing', () => {
    expect(run(60, { x1: -1, y1: -1 })).toBe(0);
  });
});

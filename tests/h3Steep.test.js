/**
 * H3 steep land (OpenLoco double-height slopes), behind the steepLand feature (config/features.js).
 * Flag off: classic 1-level cascade. Flag on: neighbours may differ by 2 (not 3); steep tiles refuse track,
 * road-stops and stations. The test preload turns every feature on, so flag-off cases set it explicitly.
 */
import { test, expect, describe, beforeAll, afterAll } from 'bun:test';
import { flatGame } from './helpers.js';
import { currentFeatures, setFeatures, featureOn } from '../js/config/features.js';
import { isSteepTile, tileCorners, steepRefused, maxStep, STEEP_MAX_STEP } from '../js/simulation/steep.js';
import { Heights } from '../js/renderer/heights.js';
import { bilinearH } from '../js/renderer/slope.js';

const R = (x0, y0, x1 = x0, y1 = y0) => ({ x0, y0, x1, y1 });
const h = (g, x, y) => g.tile(x, y).height;
const setH = (g, x, y, v) => { g.tile(x, y).height = v; };
const flag = (on) => setFeatures({ steepLand: on });
let saved;
beforeAll(() => { saved = currentFeatures(); });
afterAll(() => setFeatures(saved));

/** neighbour difference between (x,y) and its 8 neighbours, max */
function maxNbDiff(g, x, y) {
  let m = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= g.state.map.width || ny >= g.state.map.height) continue;
    m = Math.max(m, Math.abs(h(g, nx, ny) - h(g, x, y)));
  }
  return m;
}

describe('steep: cascade', () => {
  test('flag off: raising a tile by 2 pulls neighbours up to within 1 (unchanged rule)', () => {
    flag(false);
    const g = flatGame();
    expect(maxStep()).toBe(1);
    const r = g.terraform('raise', R(30, 24));
    expect(r.ok).toBe(true);
    expect(maxNbDiff(g, 30, 24)).toBeLessThanOrEqual(1);
  });

  test('flag on: maxStep is 2 and a single raise keeps neighbours within 2', () => {
    flag(true);
    const g = flatGame();
    expect(maxStep()).toBe(STEEP_MAX_STEP);
    const r = g.terraform('raise', R(30, 24));
    expect(r.ok).toBe(true);
    expect(h(g, 30, 24)).toBe(2);
    expect(maxNbDiff(g, 30, 24)).toBeLessThanOrEqual(2);
    expect(h(g, 29, 24)).toBe(1); // neighbour not forced up: 2-1 = 1 <= 2
  });

  test('flag on: a step of 3 between neighbours is never produced', () => {
    flag(true);
    const g = flatGame();
    for (let i = 0; i < 4; i++) g.terraform('raise', R(30, 24));
    expect(maxNbDiff(g, 30, 24)).toBeLessThanOrEqual(2);
    for (let y = 20; y <= 28; y++) for (let x = 26; x <= 34; x++) {
      expect(maxNbDiff(g, x, y)).toBeLessThanOrEqual(2);
    }
  });

  test('flag on: lowering a plateau pushes a neighbour down only to 2 below', () => {
    flag(true);
    const g = flatGame();
    for (let y = 20; y <= 28; y++) for (let x = 26; x <= 34; x++) setH(g, x, y, 3); // valid base (within 2)
    for (let y = 22; y <= 26; y++) for (let x = 28; x <= 32; x++) setH(g, x, y, 4);
    const r = g.terraform('lower', R(30, 24));
    expect(r.ok).toBe(true);
    expect(h(g, 30, 24)).toBe(3);
    for (let y = 21; y <= 27; y++) for (let x = 27; x <= 33; x++) {
      expect(maxNbDiff(g, x, y)).toBeLessThanOrEqual(2);
    }
  });
});

describe('steep: isSteepTile / refusal', () => {
  test('tileCorners and isSteepTile: span of 2 is steep, span of 1 is not', () => {
    const g = flatGame();
    setH(g, 31, 24, 3); // corners of tile (30,24): [N,E,S,W] = [1,3,1,1] -> span 2
    expect(tileCorners(g.state.map, 30, 24)).toEqual([1, 3, 1, 1]);
    expect(isSteepTile(g.state.map, 30, 24)).toBe(true);
    setH(g, 31, 24, 2); // span 1
    expect(isSteepTile(g.state.map, 30, 24)).toBe(false);
    expect(isSteepTile(g.state.map, -1, 0)).toBe(false);
  });

  test('steepRefused: only when the flag is on', () => {
    const g = flatGame();
    setH(g, 31, 24, 3);
    flag(false);
    expect(steepRefused(g.state.map, [{ x: 30, y: 24 }])).toBe(false);
    flag(true);
    expect(steepRefused(g.state.map, [{ x: 30, y: 24 }])).toBe(true);
    expect(steepRefused(g.state.map, [{ x: 10, y: 20 }])).toBe(false);
  });

  test('flag on: rail is refused on a steep tile, accepted on a flat one', () => {
    flag(true);
    const g = flatGame();
    setH(g, 31, 24, 3);
    expect(g.buildRail(30, 24, 30, 24).ok).toBe(false);
    expect(g.buildRail(10, 20, 12, 20).ok).toBe(true);
  });

  test('flag on: rail station and road stop refused on a steep tile', () => {
    flag(true);
    const g = flatGame();
    setH(g, 31, 24, 3);
    expect(g.buildRailStation(30, 24, 'x', 1).ok).toBe(false);
    expect(g.buildRoadStop(30, 24, 'bus').ok).toBe(false);
  });

  test('flag off: rail on the same tile is not refused by steep rules', () => {
    flag(false);
    const g = flatGame();
    setH(g, 31, 24, 3);
    expect(g.buildRail(30, 24, 30, 24).error).not.toBe('Cannot build on steep slopes');
  });
});

describe('steep: renderer corner heights (pure)', () => {
  test('Heights: corners of a steep tile follow the vertex model', () => {
    const g = flatGame();
    setH(g, 31, 24, 3);
    const hs = new Heights(g.state.map);
    // tile (30,24) corners [N,E,S,W] = [h(30,24), h(31,24), h(31,25), h(30,25)] = [1,3,1,1]
    expect([hs.cornerH(30, 24), hs.cornerH(31, 24), hs.cornerH(31, 25), hs.cornerH(30, 25)]).toEqual([1, 3, 1, 1]);
  });

  test('bilinearH on a one-corner steep shape hits corners and stays in range', () => {
    const c = [0, 2, 0, 0]; // E corner 2 above the rest
    expect(bilinearH(c, 0, 0)).toBeCloseTo(0);
    expect(bilinearH(c, 1, 0)).toBeCloseTo(2);
    expect(bilinearH(c, 0, 1)).toBeCloseTo(0);
    expect(bilinearH(c, 0.5, 0.5)).toBeGreaterThanOrEqual(0);
    expect(bilinearH(c, 0.5, 0.5)).toBeLessThanOrEqual(2);
  });
});

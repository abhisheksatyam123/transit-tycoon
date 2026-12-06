import { test, expect, describe } from 'bun:test';
import { TILE_W, TILE_H, HALF_W, HALF_H } from '../js/renderer/iso.js';
import { COLORS as ROAD } from '../js/renderer/svg/infrastructure/roadSvg.js';
import {
  platformScene, railStationScene, stopScene, stationSceneSvg,
  stationSvgReady, stationStyle, setStationStyle, stationVectorActive,
  vectorPlatformSprite, vectorRailStationSprite, vectorStopSprite,
  clearStationSprites, railStationLevel, railStationStart, TALL,
} from '../js/renderer/svg/infrastructure/stationSvg.js';

const pathOk = (it) => {
  expect(typeof it.d).toBe('string');
  expect(it.d.startsWith('M')).toBe(true);
  expect(it.d.endsWith('Z') || /[LHQAa]/.test(it.d)).toBe(true);
  expect(it.fill || it.stroke).toBeTruthy();
};

describe('SVG station art', () => {
  test('platform scene is deterministic and keeps the classic tile footprint/anchor', () => {
    for (const axis of ['x', 'y']) {
      const a = platformScene(axis);
      const b = platformScene(axis);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(a.w).toBe(TILE_W);
      expect(a.h).toBe(TILE_H + 8);
      expect(a.ax).toBe(HALF_W);
      expect(a.ay).toBe(HALF_H + 8);
      expect(a.items.length).toBeGreaterThan(18);
      a.items.forEach(pathOk);
    }
    expect(JSON.stringify(platformScene('x'))).not.toBe(JSON.stringify(platformScene('y')));
  });

  test('platform top uses the road sidewalk colour, white safety line and tactile strip', () => {
    const items = platformScene('x').items;
    const fills = items.map((i) => i.fill);
    const strokes = items.map((i) => i.stroke);
    expect(fills).toContain(ROAD.walk);
    expect(strokes).toContain(ROAD.white);
    expect(strokes).toContain(ROAD.yellow);
    // two platforms, two safety lines and two tactile strips
    expect(strokes.filter((c) => c === ROAD.white).length).toBe(2);
    expect(strokes.filter((c) => c === ROAD.yellow).length).toBe(2);
  });

  test('rail scenes are tile-sized with the canopy/house sprite anchor and grow with the level', () => {
    for (const axis of ['x', 'y']) {
      for (let lv = 1; lv <= 3; lv++) {
        const s = railStationScene(axis, lv, 'standard', null, true);
        expect(s.w).toBe(TILE_W);
        expect(s.h).toBe(TILE_H + TALL);
        expect(s.ax).toBe(HALF_W);
        expect(s.ay).toBe(HALF_H + TALL);
        expect(s.items.length).toBeGreaterThan(10);
        s.items.forEach(pathOk);
      }
    }
    const minY = (scene) => Math.min(...scene.items.map((it) => {
      const ys = [...it.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[2]));
      return ys.length ? Math.min(...ys) : 0;
    }));
    expect(minY(railStationScene('x', 3, 'brick', null, true)))
      .toBeLessThan(minY(railStationScene('x', 1, 'brick', null, true)) - 4);
  });

  test('station level / start come from the station rail bits per axis', () => {
    // x: neg bit 8, pos bit 2; 3-tile station bits are 2 / 6 / 8
    expect(railStationLevel({ rail: 0 }, 'x')).toBe(1);
    expect(railStationLevel({ rail: 2 }, 'x')).toBe(2);
    expect(railStationLevel({ rail: 10 }, 'x')).toBe(3);
    expect(railStationStart({ rail: 2 }, 'x')).toBe(true); // build starts at the west end
    expect(railStationStart({ rail: 8 }, 'x')).toBe(false);
    expect(railStationStart({ rail: 10 }, 'x')).toBe(false);
    // y: neg bit 1, pos bit 4
    expect(railStationLevel({ rail: 4 }, 'y')).toBe(2);
    expect(railStationStart({ rail: 4 }, 'y')).toBe(true);
    expect(railStationStart({ rail: 1 }, 'y')).toBe(false);
  });

  test('stop shelters keep the classic road-stop footprint and get a kind pictogram', () => {
    for (const kind of ['bus', 'truck', 'tram']) {
      for (const axis of ['x', 'y']) {
        const s = stopScene(kind, axis, 'standard', null);
        expect(s.w).toBe(TILE_W);
        expect(s.h).toBe(TILE_H + 40);
        expect(s.ax).toBe(HALF_W);
        expect(s.ay).toBe(HALF_H + 40);
        expect(s.items.length).toBeGreaterThan(8);
        s.items.forEach(pathOk);
      }
    }
    const fills = (s) => s.items.map((i) => i.fill);
    expect(fills(stopScene('bus', 'x'))).toContain('#1e6fd9');
    expect(fills(stopScene('truck', 'x'))).toContain('#d97706');
    expect(fills(stopScene('tram', 'x'))).toContain('#0f766e');
  });

  test('every station style produces a distinct but well-formed scene', () => {
    const styles = ['standard', 'wooden', 'brick', 'shed', 'modern'];
    const bodies = styles.map((st) => JSON.stringify(railStationScene('x', 2, st, null, true)));
    expect(new Set(bodies).size).toBe(styles.length);
    const platBodies = styles.map((st) => JSON.stringify(platformScene('x', st)));
    expect(new Set(platBodies).size).toBe(styles.length);
    for (const st of styles) {
      for (const it of platformScene('x', st).items) pathOk(it);
      for (const it of railStationScene('x', 2, st, null, true).items) pathOk(it);
      if (st !== 'shed') {
        for (const it of stopScene('bus', 'x', st === 'brick' ? 'standard' : st, null).items) pathOk(it);
      }
    }
    for (const st of ['standard', 'shelter', 'modern']) {
      expect(stopScene('bus', 'x', st, null).items.length).toBeGreaterThan(6);
    }
    expect(stopScene('truck', 'x', 'covered', null).items.length).toBeGreaterThan(6);
  });

  test('standalone SVG export has a sprite-space viewBox and paths', () => {
    const svg = stationSceneSvg(railStationScene('x', 2, 'standard', null, true));
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain(`viewBox="-${HALF_W} -${HALF_H + TALL} ${TILE_W} ${TILE_H + TALL}"`);
    expect((svg.match(/<path /g) || []).length).toBeGreaterThan(10);
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  test('no Path2D (bun): backend unavailable, every sprite falls back (null)', () => {
    expect(stationStyle()).toBe('vector'); // default style
    expect(stationSvgReady()).toBe(false);
    expect(stationVectorActive()).toBe(false);
    expect(vectorPlatformSprite('x')).toBe(null);
    expect(vectorRailStationSprite({ rail: 6 }, { kind: 'rail', axis: 'x' })).toBe(null);
    expect(vectorStopSprite({ kind: 'bus', axis: 'x' })).toBe(null);
  });

  test('style switch: classic disables vector sprites, vector re-enables the cache', () => {
    setStationStyle('classic');
    expect(stationStyle()).toBe('classic');
    expect(stationVectorActive()).toBe(false);
    expect(vectorPlatformSprite('x')).toBe(null);
    setStationStyle('vector');
    expect(stationStyle()).toBe('vector');
    clearStationSprites();
    if (!stationSvgReady()) expect(vectorPlatformSprite('x')).toBe(null);
  });
});

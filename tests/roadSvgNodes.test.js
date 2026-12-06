// T4: road node tiles use SVG junction art in modern style (staircase corners on land, water nodes with
// bridge parapets); classic style and the no-SVG fallback keep the pack sprites.
import { test, expect, describe } from 'bun:test';
import { roadNodeRoute } from '../js/renderer/layers/transport.js';
import { svgJunctionSprite, junctionItems, roadBands } from '../js/renderer/svg/infrastructure/roadSvg.js';

const LAND = { road: 6, terrain: 'land' };
const WATER = { road: 6, terrain: 'water' };
const base = { modern: true, svgReady: true, surfaceRoad: true, building: false, diag: false };

describe('roadNodeRoute (render path of a road node tile)', () => {
  test('modern + SVG: land node and staircase corner both take the SVG junction', () => {
    expect(roadNodeRoute(LAND, base)).toBe('land');
    expect(roadNodeRoute(LAND, { ...base, diag: true })).toBe('land');
  });

  test('water node takes the bridge-style SVG junction (no rail, no building)', () => {
    expect(roadNodeRoute(WATER, base)).toBe('water');
    expect(roadNodeRoute(WATER, { ...base, diag: true })).toBe('water');
    expect(roadNodeRoute({ ...WATER, rail: 5 }, base)).toBe(null);
  });

  test('classic style: never SVG', () => {
    expect(roadNodeRoute(LAND, { ...base, modern: false })).toBe(null);
    expect(roadNodeRoute(WATER, { ...base, modern: false })).toBe(null);
    expect(roadNodeRoute(LAND, { ...base, modern: false, diag: true })).toBe(null);
  });

  test('no SVG canvas: staircase corners and water nodes keep the pack sprites', () => {
    expect(roadNodeRoute(LAND, { ...base, svgReady: false, diag: true })).toBe(null);
    expect(roadNodeRoute(WATER, { ...base, svgReady: false })).toBe(null);
    // plain land junction keeps its existing fallback (pixel junctionSprite) -> route stays 'land'
    expect(roadNodeRoute(LAND, { ...base, svgReady: false })).toBe('land');
  });

  test('buildings, grade separations, non-surface roads and empty tiles are not node routes', () => {
    expect(roadNodeRoute(LAND, { ...base, building: true })).toBe(null);
    expect(roadNodeRoute({ ...LAND, gradeSep: 1 }, base)).toBe(null);
    expect(roadNodeRoute(LAND, { ...base, surfaceRoad: false })).toBe(null);
    expect(roadNodeRoute({ road: 0, terrain: 'land' }, base)).toBe(null);
  });
});

describe('water node junction art', () => {
  const TOWN = { paved: true, cls: 0, hwy: false, lanes: 2 };
  test('bridge style draws parapets; land style does not', () => {
    const PARAPET = '#2f3237';
    expect(JSON.stringify(junctionItems(5, { ...TOWN, bridge: true })).includes(PARAPET)).toBe(true);
    expect(JSON.stringify(junctionItems(5, TOWN)).includes(PARAPET)).toBe(false);
    expect(roadBands({ ...TOWN, bridge: true })[0].role).toBe('parapet');
  });

  test('sprite cache key separates bridge from land (same mask and style)', () => {
    const hadPath2D = typeof globalThis.Path2D !== 'undefined';
    if (!hadPath2D) globalThis.Path2D = class {};
    try {
      const mk = () => ({ made: true });
      const land = svgJunctionSprite(5, TOWN, mk);
      const water = svgJunctionSprite(5, { ...TOWN, bridge: true }, mk);
      expect(land).toBeTruthy();
      expect(water).toBeTruthy();
      expect(water).not.toBe(land);
      expect(svgJunctionSprite(5, { ...TOWN, bridge: true }, mk)).toBe(water); // cached
      expect(svgJunctionSprite(5, TOWN, mk)).toBe(land); // land cache untouched
    } finally {
      if (!hadPath2D) delete globalThis.Path2D;
    }
  });
});

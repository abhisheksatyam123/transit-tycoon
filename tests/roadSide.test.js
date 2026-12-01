import { describe, expect, test } from 'bun:test';
import { roadSideSign } from '../js/config/roadSide.js';
import { DEFAULT_SETTINGS, getSetting, setSetting, roadSideLocked } from '../js/simulation/settings.js';

/** Road driving side (settings roadSide) and the render sign that mirrors road-vehicle lanes. Lane geometry for
 * player road vehicles is drawn in js/renderer/layers/objects.js (LANE_OFFSET / HWY_LANE_OFFSET in config/roadSide.js). */
describe('road driving side', () => {
  test('default is right-hand traffic', () => {
    expect(DEFAULT_SETTINGS.roadSide).toBe('right');
  });

  test('getSetting falls back to right; roadSideLocked only when a road vehicle exists', () => {
    expect(getSetting({}, 'roadSide')).toBe('right');
    const st = {};
    setSetting(st, 'roadSide', 'left');
    expect(getSetting(st, 'roadSide')).toBe('left');
    expect(roadSideLocked({ vehicles: [] })).toBe(false);
    expect(roadSideLocked({ vehicles: [{ kind: 'rail' }] })).toBe(false);
    expect(roadSideLocked({ vehicles: [{ kind: 'rail' }, { kind: 'road' }] })).toBe(true);
  });

  test('renderer side sign is a plain module value (default right)', () => {
    expect(roadSideSign.value).toBe(1);
  });
});

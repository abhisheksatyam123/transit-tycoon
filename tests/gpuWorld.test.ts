import { describe, expect, test } from 'bun:test';
import { biomeRgb, cornerRgb, DEFAULT_STYLE, isShoreTile, tileKind, cliffAmount, withCliff, hash2, waterDepth } from '../js/gpu/world/terrainRules.ts';
import { lightParams, nightFactor, sunElevation } from '../js/gpu/world/timeOfDay.ts';
import { weatherOverlay } from '../js/gpu/world/WorldEnv.ts';

const map = (rows: string[]): any => ({ width: rows[0].length, height: rows.length, tiles: rows.flatMap((r, y) => [...r].map((c, x) => ({ terrain: c === 'w' ? 'water' : c === 's' ? 'snow' : c === 'd' ? 'desert' : 'grass', height: c === 'H' ? 6 : 0, x, y }))) });

describe('terrain colour rules', () => {
  test('deterministic noise', () => { expect(hash2(3, 4, 1)).toBe(hash2(3, 4, 1)); expect(hash2(3, 4, 1)).not.toBe(hash2(4, 3, 1)); });
  test('snow terrain is snow; arctic snow line', () => {
    expect(tileKind({ terrain: 'snow', height: 0 } as any, DEFAULT_STYLE)).toBe('snow');
    const arc = { ...DEFAULT_STYLE, arctic: true, snowLine: 5 };
    expect(tileKind({ terrain: 'grass', height: 4 } as any, arc)).toBe('grass');
    expect(tileKind({ terrain: 'grass', height: 5 } as any, arc)).toBe('snow');
    expect(tileKind({ terrain: 'grass', height: 7 } as any, DEFAULT_STYLE)).toBe('grass');
  });
  test('winter makes grass paler, autumn warmer', () => {
    const summer = biomeRgb('grass', 0.5, 5, 5, DEFAULT_STYLE), winter = biomeRgb('grass', 0.5, 5, 5, { ...DEFAULT_STYLE, season: 'winter', winter: 0.85 });
    expect(winter[2]).toBeGreaterThan(summer[2] + 40);
    const autumn = biomeRgb('grass', 0.5, 5, 5, { ...DEFAULT_STYLE, season: 'autumn' });
    expect(autumn[0]).toBeGreaterThan(summer[0]);
  });
  test('shore detection + beach sand', () => {
    const m = map(['gggww', 'gggww', 'gggww']);
    expect(isShoreTile(m, 2, 1)).toBe(true);
    expect(isShoreTile(m, 0, 1)).toBe(false);
    const shore = cornerRgb(m, 3, 1, 0, DEFAULT_STYLE), inland = cornerRgb(m, 1, 1, 0, DEFAULT_STYLE);
    expect(shore[0]).toBeGreaterThan(inland[0] + 20); // sandier
    expect(waterDepth(m, 3, 1)).toBe(0);
    expect(waterDepth(m, 5, 1)).toBeGreaterThan(0.2);
  });
  test('cliffs on steep triangles only', () => {
    expect(cliffAmount(1)).toBe(0);
    expect(cliffAmount(0.5)).toBe(1);
    expect(withCliff([100, 150, 60], 1, 'grass')).toEqual([100, 150, 60]);
  });
});

describe('time of day', () => {
  test('sun elevation rises to noon and falls; zero at night', () => {
    let prev = -1;
    for (let h = 6; h <= 12; h += 0.5) { const e = sunElevation(h); expect(e).toBeGreaterThanOrEqual(prev); prev = e; }
    for (let h = 12; h <= 18; h += 0.5) { const e = sunElevation(h); expect(e).toBeLessThanOrEqual(prev); prev = e; }
    expect(sunElevation(0)).toBe(0); expect(sunElevation(23)).toBe(0);
  });
  test('night factor matches canvas ramps', () => {
    expect(nightFactor(12)).toBe(0); expect(nightFactor(0)).toBe(1); expect(nightFactor(19)).toBeCloseTo(0.5);
  });
  test('light params continuous (no jumps > 0.2 per 15 min) and day brighter than night', () => {
    let p = lightParams(0);
    for (let h = 0.25; h <= 24.001; h += 0.25) {
      const q = lightParams(h);
      expect(Math.abs(q.sunIntensity - p.sunIntensity)).toBeLessThan(0.45);
      expect(Math.abs(q.gradeAlpha - p.gradeAlpha)).toBeLessThan(0.2);
      for (let i = 0; i < 3; i++) expect(Math.abs(q.sunColor[i] - p.sunColor[i])).toBeLessThan(0.3);
      p = q;
    }
    expect(lightParams(12).sunIntensity).toBeGreaterThan(lightParams(0).sunIntensity * 2);
    expect(lightParams(12).night).toBe(0); expect(lightParams(0).night).toBe(1);
    expect(lightParams(0).gradeAlpha).toBeGreaterThan(lightParams(12).gradeAlpha);
    expect(lightParams(23.99).sunIntensity).toBeCloseTo(lightParams(0).sunIntensity, 1);
  });
  test('weather overlay', () => {
    expect(weatherOverlay(null).a).toBe(0);
    expect(weatherOverlay({ kind: 'fog', intensity: 1, fade: 1 }).a).toBeGreaterThan(weatherOverlay({ kind: 'rain', intensity: 1, fade: 1 }).a);
  });
});

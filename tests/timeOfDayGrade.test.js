/**
 * Tests for the Marco Bucci / Aladdin-Inspired Time-of-Day Color Grading Engine
 * (js/renderer/timeOfDayGrade.js).
 */
import { describe, test, expect } from 'bun:test';
import {
  TIME_OF_DAY_KEYFRAMES,
  TIME_OF_DAY_PRESETS,
  hourFromTick,
  rgbToCss,
  rgbToHex,
  sampleTimeOfDayGrade,
  getBuildingEmissiveProfile,
} from '../js/renderer/timeOfDayGrade.js';

/** Rec. 709 relative luminance helper for RGB [0..255] triples. */
function luminance(rgb) {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** Shortest angular distance between two angles in radians. */
function angularDistance(a, b) {
  let diff = Math.abs(a - b) % (Math.PI * 2);
  if (diff > Math.PI) diff = Math.PI * 2 - diff;
  return diff;
}

describe('TIME_OF_DAY_KEYFRAMES & TIME_OF_DAY_PRESETS', () => {
  test('defines 6 strictly ordered keyframes across 0..24 hours', () => {
    expect(TIME_OF_DAY_KEYFRAMES.length).toBe(6);
    expect(TIME_OF_DAY_KEYFRAMES.map((k) => k.id)).toEqual([
      'deep_night',
      'dawn',
      'morning',
      'midday',
      'golden_hour',
      'blue_hour',
    ]);
    for (let i = 1; i < TIME_OF_DAY_KEYFRAMES.length; i++) {
      expect(TIME_OF_DAY_KEYFRAMES[i].hour).toBeGreaterThan(TIME_OF_DAY_KEYFRAMES[i - 1].hour);
    }
  });

  test('exports expected presets including auto: null and all 6 phases', () => {
    expect(TIME_OF_DAY_PRESETS).toEqual({
      auto: null,
      dawn: 5.5,
      morning: 9.0,
      midday: 13.0,
      golden_hour: 17.5,
      blue_hour: 20.0,
      deep_night: 0.5,
    });
  });
});

describe('hourFromTick', () => {
  test('maps ticks smoothly into [0, 24) and wraps cleanly for positive and negative ticks', () => {
    expect(hourFromTick(0)).toBe(0);
    expect(hourFromTick(60, 240)).toBeCloseTo(6, 6);
    expect(hourFromTick(120, 240)).toBeCloseTo(12, 6);
    expect(hourFromTick(240, 240)).toBe(0);
    expect(hourFromTick(360, 240)).toBeCloseTo(12, 6);
    expect(hourFromTick(-60, 240)).toBeCloseTo(18, 6);
    expect(hourFromTick(-240, 240)).toBe(0);
    expect(hourFromTick(-540, 240)).toBeCloseTo(18, 6);

    for (const tick of [-1000, -1, -0.0001, 0, 1, 239.999, 240, 99999]) {
      const h = hourFromTick(tick, 240);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(24);
    }
  });

  test('supports custom ticksPerDay and guards against non-finite inputs', () => {
    expect(hourFromTick(50, 100)).toBeCloseTo(12, 6);
    expect(hourFromTick(Number.NaN, 240)).toBe(0);
    expect(hourFromTick(120, 0)).toBeCloseTo(12, 6);
  });
});

describe('rgbToCss & rgbToHex', () => {
  test('formats RGB triples as CSS rgb/rgba and lowercase hex', () => {
    expect(rgbToCss([20, 30, 52])).toBe('rgb(20, 30, 52)');
    expect(rgbToCss([20, 30, 52], 0.46)).toBe('rgba(20, 30, 52, 0.46)');
    expect(rgbToCss([300, -10, 127.6], 1.5)).toBe('rgb(255, 0, 128)');
    expect(rgbToHex([20, 30, 52])).toBe('#141e34');
    expect(rgbToHex([228, 194, 134])).toBe('#e4c286');
    expect(rgbToHex([-5, 260, 15])).toBe('#00ff0f');
  });
});

describe('sampleTimeOfDayGrade', () => {
  test('wraps smoothly at hour = 0, hour = 24, and hour = 23.9 with no jumps', () => {
    const at0 = sampleTimeOfDayGrade(0);
    const at24 = sampleTimeOfDayGrade(24);
    const at239 = sampleTimeOfDayGrade(23.9);
    const at01 = sampleTimeOfDayGrade(0.1);

    expect(at0.hour).toBe(0);
    expect(at24.hour).toBe(0);
    expect(at24).toEqual(at0);

    expect(at239.phaseId).toBe('deep_night');
    expect(at0.phaseId).toBe('deep_night');
    expect(at01.phaseId).toBe('deep_night');

    // No discontinuous jumps across midnight wrap-around
    for (let c = 0; c < 3; c++) {
      expect(Math.abs(at239.ambientRgb[c] - at0.ambientRgb[c])).toBeLessThanOrEqual(2);
      expect(Math.abs(at239.keyLightRgb[c] - at0.keyLightRgb[c])).toBeLessThanOrEqual(2);
      expect(Math.abs(at239.contextualWhiteRgb[c] - at0.contextualWhiteRgb[c])).toBeLessThanOrEqual(2);
    }
    expect(Math.abs(at239.ambientAlpha - at0.ambientAlpha)).toBeLessThan(0.01);
    expect(Math.abs(at239.emissiveStrength - at0.emissiveStrength)).toBeLessThan(0.01);
    expect(Math.abs(at239.vignetteAlpha - at0.vignetteAlpha)).toBeLessThan(0.01);
    expect(angularDistance(at239.keyAngleRad, at0.keyAngleRad)).toBeLessThan(0.05);
  });

  test('midday has emissiveStrength === 0 and low ambientAlpha while deep_night has emissiveStrength === 1.0 and warm-key / cool-shadow split', () => {
    const midday = sampleTimeOfDayGrade(13.0);
    expect(midday.phaseId).toBe('midday');
    expect(midday.phaseLabel).toBe('Midday');
    expect(midday.emissiveStrength).toBe(0);
    expect(midday.ambientAlpha).toBeCloseTo(0.03, 6);

    const night = sampleTimeOfDayGrade(0);
    expect(night.phaseId).toBe('deep_night');
    expect(night.phaseLabel).toBe('Deep Night');
    expect(night.emissiveStrength).toBe(1.0);
    expect(night.ambientAlpha).toBeCloseTo(0.56, 6);

    // Marco Bucci warm-key / cool-shadow temperature split
    expect(night.ambientRgb[2]).toBeGreaterThan(night.ambientRgb[0]); // cool blue-dominant shadow
    expect(night.keyLightRgb[0]).toBeGreaterThan(night.keyLightRgb[2]); // warm red-dominant key light
  });

  test('maintains cool-shadow / warm-key split and avoids pure black or pure white across all 24 hours', () => {
    for (let h = 0; h < 24; h += 0.5) {
      const g = sampleTimeOfDayGrade(h);
      // Cool ambient & cast shadow (B > R), never crushed [0, 0, 0]
      expect(g.ambientRgb[2]).toBeGreaterThan(g.ambientRgb[0]);
      expect(g.shadowRgb[2]).toBeGreaterThan(g.shadowRgb[0]);
      expect(g.shadowRgb[0] + g.shadowRgb[1] + g.shadowRgb[2]).toBeGreaterThan(0);

      // Warm key light (R > B)
      expect(g.keyLightRgb[0]).toBeGreaterThan(g.keyLightRgb[2]);

      // Contextual white never pure [255, 255, 255]
      expect(g.contextualWhiteRgb).not.toEqual([255, 255, 255]);
      expect(Math.max(...g.contextualWhiteRgb)).toBeLessThan(255);

      // All numeric fields are finite
      expect(Number.isFinite(g.ambientAlpha)).toBe(true);
      expect(Number.isFinite(g.keyAlpha)).toBe(true);
      expect(Number.isFinite(g.neutralWashAlpha)).toBe(true);
      expect(Number.isFinite(g.emissiveStrength)).toBe(true);
      expect(Number.isFinite(g.vignetteAlpha)).toBe(true);
      expect(Number.isFinite(g.keyAngleRad)).toBe(true);
    }
  });

  test('contextual white is warmer and lower-luminance at night than at midday', () => {
    const night = sampleTimeOfDayGrade(0);
    const midday = sampleTimeOfDayGrade(13.0);

    const nightWarmth = night.contextualWhiteRgb[0] - night.contextualWhiteRgb[2];
    const middayWarmth = midday.contextualWhiteRgb[0] - midday.contextualWhiteRgb[2];

    expect(nightWarmth).toBeGreaterThan(middayWarmth);
    expect(luminance(night.contextualWhiteRgb)).toBeLessThan(luminance(midday.contextualWhiteRgb));
    expect(night.contextualWhiteRgb).not.toEqual([255, 255, 255]);
    expect(midday.contextualWhiteRgb).not.toEqual([255, 255, 255]);
  });

  test('uses smoothstep easing between keyframes', () => {
    // Between dawn (5.5) and morning (9.0): quarter-way is 5.5 + 3.5 * 0.25 = 6.375
    // smoothstep(0.25) = 0.0625 * (3 - 0.5) = 0.15625
    const q = sampleTimeOfDayGrade(6.375);
    const expectedAmbientAlpha = 0.16 + (0.06 - 0.16) * 0.15625;
    expect(q.ambientAlpha).toBeCloseTo(expectedAmbientAlpha, 6);
  });

  test('morning, evening, and night palettes have zero magenta/purple cast and restrained contrast-preserving alphas', () => {
    for (let h = 0; h < 24; h += 0.5) {
      const g = sampleTimeOfDayGrade(h);
      // Cool ambient & cast shadow stay pure blue/slate (B > G >= R, never purple/plum)
      expect(g.ambientRgb[2]).toBeGreaterThan(g.ambientRgb[1]);
      expect(g.ambientRgb[1]).toBeGreaterThanOrEqual(g.ambientRgb[0]);
      expect(g.shadowRgb[2]).toBeGreaterThan(g.shadowRgb[1]);
      expect(g.shadowRgb[1]).toBeGreaterThanOrEqual(g.shadowRgb[0]);

      // Warm key light stays clean golden-ivory / golden-amber (R >= G > B, never pink/magenta)
      expect(g.keyLightRgb[0]).toBeGreaterThanOrEqual(g.keyLightRgb[1]);
      expect(g.keyLightRgb[1]).toBeGreaterThan(g.keyLightRgb[2]);

      // Neutral wash never dips into magenta/plum (G must never be strictly below both R and B)
      expect(g.neutralWashRgb[1]).toBeGreaterThanOrEqual(
        Math.min(g.neutralWashRgb[0], g.neutralWashRgb[2]),
      );

      // Restrained glaze & key alphas preserve crisp contrast on dark asphalt
      expect(g.neutralWashAlpha).toBeLessThanOrEqual(0.08);
      expect(g.keyAlpha).toBeLessThanOrEqual(0.30);
    }

    // Golden hour specifically: true amber-gold key (R > G >> B) and cool slate ambient
    const golden = sampleTimeOfDayGrade(17.5);
    expect(golden.keyLightRgb[0]).toBeGreaterThan(golden.keyLightRgb[1]);
    expect(golden.keyLightRgb[1] - golden.keyLightRgb[2]).toBeGreaterThanOrEqual(80);

    // Deep night specifically: crisp midnight navy-blue (B > G > R) with subtle glaze
    const night = sampleTimeOfDayGrade(0.0);
    expect(night.ambientRgb[2]).toBeGreaterThan(night.ambientRgb[1]);
    expect(night.ambientRgb[1]).toBeGreaterThan(night.ambientRgb[0]);
    expect(night.neutralWashAlpha).toBeLessThanOrEqual(0.06);
  });
});

describe('getBuildingEmissiveProfile', () => {
  test('returns distinct era-appropriate warm profiles for lit buildings', () => {
    const campfire = getBuildingEmissiveProfile('elder_circle');
    const furnace = getBuildingEmissiveProfile('blast_furnace');
    const foundry = getBuildingEmissiveProfile('bronze_foundry');
    const steelMill = getBuildingEmissiveProfile('steel_mill');
    const flare = getBuildingEmissiveProfile('oil_refinery');
    const apartments = getBuildingEmissiveProfile('brick_apartments');
    const panelBlock = getBuildingEmissiveProfile('prefab_panel_block');
    const highrise = getBuildingEmissiveProfile('modern_highrise');
    const uni = getBuildingEmissiveProfile('technical_university');
    const institute = getBuildingEmissiveProfile('research_institute');
    const nucLab = getBuildingEmissiveProfile('nuclear_research_lab');

    expect(campfire.colorRgb).toEqual([242, 144, 58]);
    expect(foundry.colorRgb).toEqual([245, 112, 48]);
    expect(furnace.colorRgb).toEqual([245, 112, 48]);
    expect(steelMill.colorRgb).toEqual([245, 112, 48]);
    expect(flare.colorRgb).toEqual([248, 156, 62]);
    expect(apartments.colorRgb).toEqual([236, 198, 128]);
    expect(panelBlock.colorRgb).toEqual([236, 198, 128]);
    expect(highrise.colorRgb).toEqual([236, 198, 128]);
    expect(uni.colorRgb).toEqual([228, 206, 152]);
    expect(institute.colorRgb).toEqual([228, 206, 152]);
    expect(nucLab.colorRgb).toEqual([228, 206, 152]);

    // Distinct palettes across campfire, furnace, flare, residential tungsten, and drafting lamps
    const hexes = new Set([
      rgbToHex(campfire.colorRgb),
      rgbToHex(furnace.colorRgb),
      rgbToHex(flare.colorRgb),
      rgbToHex(apartments.colorRgb),
      rgbToHex(uni.colorRgb),
    ]);
    expect(hexes.size).toBe(5);

    // Fire/furnace/flare flicker more strongly than steady residential/research electric lighting
    expect(campfire.flicker).toBeGreaterThan(apartments.flicker);
    expect(furnace.flicker).toBeGreaterThan(uni.flicker);
    expect(flare.flicker).toBeGreaterThan(highrise.flicker);

    for (const p of [campfire, furnace, flare, apartments, uni]) {
      expect(p.radius).toBeGreaterThan(0);
      expect(p.intensity).toBeGreaterThan(0);
      expect(p.intensity).toBeLessThanOrEqual(1);
      expect(p.colorRgb[0]).toBeGreaterThan(p.colorRgb[2]); // warm emissive bias
    }
  });

  test('returns null for unlit raw quarries, pits, mines, and unknown IDs', () => {
    for (const id of [
      'flint_quarry',
      'clay_pit',
      'timber_camp',
      'copper_mine',
      'coal_shaft',
      'iron_mine',
      'uranium_mine',
      'oil_derrick',
      'unknown_building',
      '',
      null,
      undefined,
    ]) {
      expect(getBuildingEmissiveProfile(id)).toBeNull();
    }
  });
});

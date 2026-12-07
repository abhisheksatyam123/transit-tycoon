/**
 * Tests for pure-code SVG UI illustrations (js/ui/illustrations.js).
 */
import { describe, test, expect } from 'bun:test';
import { MODEL_BY_ID } from '../js/config/vehicles.js';
import { QUICK_START_STEPS } from '../js/ui/quickStartGuide.js';
import { TOP_WINDOWS } from '../js/ui/toolbar.js';
import {
  titleHeroSvg,
  vehicleIllustrationSvg,
  quickStartStepSvg,
  cargoIconSvg,
} from '../js/ui/illustrations.js';

describe('Pure-code SVG UI illustrations', () => {
  test('titleHeroSvg renders valid inline SVG hero banner', () => {
    const svg = titleHeroSvg();
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.includes('</svg>')).toBe(true);
    expect(svg.includes('viewBox="0 0 360 104"')).toBe(true);
  });

  test('vehicleIllustrationSvg renders distinct SVG art for every vehicle class and traction type', () => {
    const samples = [
      MODEL_BY_ID.eng_puffer,
      MODEL_BY_ID.eng_thunder,
      MODEL_BY_ID.eng_volt,
      MODEL_BY_ID.eng_maglev_x,
      MODEL_BY_ID.wag_coach,
      MODEL_BY_ID.bus_city,
      MODEL_BY_ID.tram_electric,
      MODEL_BY_ID.trk_bulk,
      { id: 'ship_ferry', kind: 'ship', name: 'Ferry' },
      { id: 'air_jet', kind: 'aircraft', name: 'Jetliner' },
      { id: 'air_heli', kind: 'aircraft', name: 'Helicopter' },
    ];
    const seen = new Set();
    for (const m of samples) {
      const svg = vehicleIllustrationSvg(m);
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg.includes('</svg>')).toBe(true);
      seen.add(svg);
    }
    expect(seen.size).toBe(samples.length);
  });

  test('quickStartStepSvg produces valid SVG thumbnails for every Quick-Start onboarding step', () => {
    for (const step of QUICK_START_STEPS) {
      const svg = quickStartStepSvg(step.id);
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg.includes('</svg>')).toBe(true);
    }
  });

  test('cargoIconSvg produces valid 16x16 SVG icons for standard cargos', () => {
    for (const id of ['PASS', 'MAIL', 'COAL', 'OIL', 'WOOD', 'GRAI', 'FOOD', 'GOOD', 'VALU']) {
      const svg = cargoIconSvg(id);
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg.includes('viewBox="0 0 16 16"')).toBe(true);
    }
  });
});

describe('Toolbar top-level Buildings & Vehicles access', () => {
  test('TOP_WINDOWS exposes both buildingCatalog (Buildings) and vehicles (Vehicles) directly on the toolbar', () => {
    expect(TOP_WINDOWS).toContain('buildingCatalog');
    expect(TOP_WINDOWS).toContain('vehicles');
  });
});

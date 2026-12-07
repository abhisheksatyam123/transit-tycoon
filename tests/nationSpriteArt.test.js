/**
 * Tests for Art Track C: Pure-Code SVG Era Logistics Vehicles, Material Cargo Badges,
 * and Citizen Education Tier Icons (js/ui/nationSpriteArt.js).
 */
import { describe, test, expect } from 'bun:test';
import {
  NATION_LOGISTICS_VEHICLE_IDS,
  getNationVehicleSvg,
  NATION_RESOURCE_ICON_IDS,
  getResourceCargoSvg,
  getCitizenTierIconSvg,
} from '../js/ui/nationSpriteArt.js';

const RAILHEAD_CORE_PALETTE = [
  '#1c1a17',
  '#23201c',
  '#f3ede0',
  '#a69d8f',
  '#e0a12b',
  '#d94826',
  '#2e9b63',
];

function assertValidPureSvg(svg, expectedViewBox) {
  expect(typeof svg).toBe('string');
  expect(svg.startsWith('<svg')).toBe(true);
  expect(svg.endsWith('</svg>')).toBe(true);
  if (expectedViewBox) {
    expect(svg.includes(`viewBox="${expectedViewBox}"`)).toBe(true);
  }
  expect(svg.includes('data:image/')).toBe(false);
  expect(svg.includes('<image')).toBe(false);
  expect(/href\s*=\s*["']https?:\/\//i.test(svg)).toBe(false);
  expect(/xlink:href\s*=\s*["']https?:\/\//i.test(svg)).toBe(false);
  expect(/url\(\s*["']?https?:\/\//i.test(svg)).toBe(false);
}

describe('NATION_LOGISTICS_VEHICLE_IDS & getNationVehicleSvg', () => {
  test('exports the exact 10 ordered nation logistics vehicle IDs', () => {
    expect(NATION_LOGISTICS_VEHICLE_IDS).toEqual([
      'hand_cart',
      'ox_wagon',
      'river_barge',
      'steam_traction',
      'coal_lorry',
      'dump_truck',
      'concrete_mixer',
      'heavy_crane',
      'panel_transporter',
      'electric_freight',
    ]);
  });

  test('renders 10 distinct, valid 96x44 pure SVGs across all logistics vehicles', () => {
    const seen = new Set();
    for (const id of NATION_LOGISTICS_VEHICLE_IDS) {
      const svg = getNationVehicleSvg(id);
      assertValidPureSvg(svg, '0 0 96 44');
      expect(svg.includes(`data-vehicle="${id}"`)).toBe(true);
      seen.add(svg);
    }
    expect(seen.size).toBe(10);
  });

  test('is deterministic and falls back cleanly for unknown or missing vehicle IDs', () => {
    for (const id of NATION_LOGISTICS_VEHICLE_IDS) {
      expect(getNationVehicleSvg(id)).toBe(getNationVehicleSvg(id));
    }
    const fallbackUnknown = getNationVehicleSvg('hover_train_9000');
    const fallbackNull = getNationVehicleSvg(null);
    const fallbackEmpty = getNationVehicleSvg('');
    assertValidPureSvg(fallbackUnknown, '0 0 96 44');
    expect(fallbackUnknown).toBe(fallbackNull);
    expect(fallbackUnknown).toBe(fallbackEmpty);
    for (const id of NATION_LOGISTICS_VEHICLE_IDS) {
      expect(fallbackUnknown).not.toBe(getNationVehicleSvg(id));
    }
  });
});

describe('NATION_RESOURCE_ICON_IDS & getResourceCargoSvg', () => {
  test('exports all 19 raw, refined, and power nation material IDs', () => {
    expect(NATION_RESOURCE_ICON_IDS).toEqual([
      'timber',
      'stone',
      'clay',
      'food',
      'copper_ore',
      'bronze',
      'coal',
      'iron_ore',
      'steel',
      'bricks',
      'concrete',
      'oil',
      'fuel',
      'uranium',
      'electronics',
      'prefab_panels',
      'vehicles',
      'consumer_goods',
      'electricity',
      'bauxite',
      'aluminum',
      'chemicals',
    ]);
    expect(NATION_RESOURCE_ICON_IDS.length).toBe(22);
  });

  test('renders 19 distinct, valid 20x20 pure SVGs across all resource IDs', () => {
    const seen = new Set();
    for (const id of NATION_RESOURCE_ICON_IDS) {
      const svg = getResourceCargoSvg(id);
      assertValidPureSvg(svg, '0 0 20 20');
      expect(svg.includes(`data-resource="${id}"`)).toBe(true);
      seen.add(svg);
    }
    expect(seen.size).toBe(22);
  });

  test('resolves common material aliases and falls back safely for unknown IDs', () => {
    expect(getResourceCargoSvg('wood')).toBe(getResourceCargoSvg('timber'));
    expect(getResourceCargoSvg('grain')).toBe(getResourceCargoSvg('food'));
    expect(getResourceCargoSvg('crops')).toBe(getResourceCargoSvg('food'));
    expect(getResourceCargoSvg('iron')).toBe(getResourceCargoSvg('iron_ore'));
    expect(getResourceCargoSvg('copper')).toBe(getResourceCargoSvg('copper_ore'));
    expect(getResourceCargoSvg('uranium_ore')).toBe(getResourceCargoSvg('uranium'));
    expect(getResourceCargoSvg('electricity')).not.toBe(getResourceCargoSvg('electronics'));

    const fallback = getResourceCargoSvg('unobtainium_xyz');
    assertValidPureSvg(fallback, '0 0 20 20');
    for (const id of NATION_RESOURCE_ICON_IDS) {
      expect(fallback).not.toBe(getResourceCargoSvg(id));
    }
  });
});

describe('getCitizenTierIconSvg', () => {
  test('renders 3 distinct, valid 20x20 pure SVG badges for education tiers', () => {
    const tiers = ['uneducated', 'basic', 'university'];
    const seen = new Set();
    for (const tier of tiers) {
      const svg = getCitizenTierIconSvg(tier);
      assertValidPureSvg(svg, '0 0 20 20');
      expect(svg.includes(`data-tier="${tier}"`)).toBe(true);
      seen.add(svg);
    }
    expect(seen.size).toBe(3);

    const fallback = getCitizenTierIconSvg('unknown_tier');
    assertValidPureSvg(fallback, '0 0 20 20');
    for (const tier of tiers) {
      expect(fallback).not.toBe(getCitizenTierIconSvg(tier));
    }
  });
});

describe('Railhead Dispatch palette & determinism', () => {
  test('adheres to Railhead Dispatch palette across vehicles, resources, and tiers', () => {
    const combined = [
      ...NATION_LOGISTICS_VEHICLE_IDS.map((id) => getNationVehicleSvg(id)),
      ...NATION_RESOURCE_ICON_IDS.map((id) => getResourceCargoSvg(id)),
      getCitizenTierIconSvg('uneducated'),
      getCitizenTierIconSvg('basic'),
      getCitizenTierIconSvg('university'),
    ].join('\n');

    for (const hex of RAILHEAD_CORE_PALETTE) {
      expect(combined.includes(hex)).toBe(true);
    }
  });

  test('is 100% deterministic across repeated invocations', () => {
    for (const id of NATION_RESOURCE_ICON_IDS) {
      expect(getResourceCargoSvg(id)).toBe(getResourceCargoSvg(id));
    }
    for (const tier of ['uneducated', 'basic', 'university']) {
      expect(getCitizenTierIconSvg(tier)).toBe(getCitizenTierIconSvg(tier));
    }
  });
});

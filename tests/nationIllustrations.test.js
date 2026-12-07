/**
 * Tests for Phase 4 Pure-Code SVG Nation Illustrations (js/ui/nationIllustrations.js).
 */
import { describe, test, expect } from 'bun:test';
import {
  getEraBannerSvg,
  getNationBuildingSvg,
  getDepositIconSvg,
  getEraProgressionStripSvg,
} from '../js/ui/nationIllustrations.js';

const SIX_ERAS = [
  'stone',
  'bronze_iron',
  'medieval_steam',
  'industrial',
  'electrical_oil',
  'modern',
];

const TWENTY_BUILDINGS = [
  'timber_camp',
  'flint_quarry',
  'clay_pit',
  'mudbrick_huts',
  'elder_circle',
  'copper_mine',
  'bronze_foundry',
  'coal_shaft',
  'iron_mine',
  'blast_furnace',
  'brick_apartments',
  'prefab_panel_block',
  'modern_highrise',
  'masonry_school',
  'technical_university',
  'research_institute',
  'oil_derrick',
  'oil_refinery',
  'uranium_mine',
  'nuclear_research_lab',
  'grain_farm',
  'sawmill',
  'brickworks',
  'stone_granary',
  'steel_mill',
  'power_substation',
  'coal_power_plant',
  'oil_power_plant',
  'nuclear_power_plant',
  'concrete_plant',
  'prefab_factory',
  'vehicle_factory',
  'consumer_goods_factory',
  'electronics_fab',
];

const SIX_CATEGORIES = [
  'housing',
  'extraction',
  'industry',
  'education',
  'research',
  'utilities',
];

const EIGHT_DEPOSITS = [
  'coal',
  'iron_ore',
  'oil',
  'stone',
  'timber',
  'clay',
  'copper_ore',
  'uranium',
];

function assertValidPureSvg(svg, expectedViewBox) {
  expect(typeof svg).toBe('string');
  expect(svg.startsWith('<svg')).toBe(true);
  expect(svg.endsWith('</svg>')).toBe(true);
  if (expectedViewBox) {
    expect(svg.includes(`viewBox="${expectedViewBox}"`)).toBe(true);
  }
  expect(svg.includes('data:image/png')).toBe(false);
  expect(svg.includes('data:image/jpeg')).toBe(false);
  expect(svg.includes('data:image/webp')).toBe(false);
  expect(svg.includes('<image')).toBe(false);
  expect(/href\s*=\s*["']https?:\/\//i.test(svg)).toBe(false);
  expect(/xlink:href\s*=\s*["']https?:\/\//i.test(svg)).toBe(false);
}

describe('getEraBannerSvg', () => {
  test('renders valid 320x88 SVG with distinct artwork for all 6 era IDs', () => {
    const seen = new Set();
    for (const eraId of SIX_ERAS) {
      const svg = getEraBannerSvg(eraId);
      assertValidPureSvg(svg, '0 0 320 88');
      seen.add(svg);
    }
    expect(seen.size).toBe(6);
  });

  test('falls back safely for unknown or missing era IDs and supports opts', () => {
    const fallbackUnknown = getEraBannerSvg('space_age_999');
    const fallbackNull = getEraBannerSvg(null);
    const fallbackEmpty = getEraBannerSvg('');
    assertValidPureSvg(fallbackUnknown, '0 0 320 88');
    expect(fallbackUnknown).toBe(fallbackNull);
    expect(fallbackUnknown).toBe(fallbackEmpty);
    for (const eraId of SIX_ERAS) {
      expect(fallbackUnknown).not.toBe(getEraBannerSvg(eraId));
    }

    const withOpts = getEraBannerSvg('industrial', {
      className: 'custom-banner',
      title: 'Iron & Steam <1890>',
    });
    assertValidPureSvg(withOpts, '0 0 320 88');
    expect(withOpts.includes('class="custom-banner"')).toBe(true);
    expect(withOpts.includes('<title>Iron &amp; Steam &lt;1890&gt;</title>')).toBe(true);
  });

  test('maps nationEras.js canonical IDs cleanly to the 6 era banners', () => {
    expect(getEraBannerSvg('stone_age')).toBe(getEraBannerSvg('stone'));
    expect(getEraBannerSvg('coal_steam')).toBe(getEraBannerSvg('medieval_steam'));
    expect(getEraBannerSvg('oil_electric')).toBe(getEraBannerSvg('electrical_oil'));
    expect(getEraBannerSvg('modern_industrial')).toBe(getEraBannerSvg('industrial'));
    expect(getEraBannerSvg('information_age')).toBe(getEraBannerSvg('modern'));
  });
});

describe('getNationBuildingSvg', () => {
  test('renders valid 64x64 distinct isometric SVGs for all 34 key nation buildings', () => {
    const seen = new Set();
    for (const bId of TWENTY_BUILDINGS) {
      const svg = getNationBuildingSvg(bId);
      assertValidPureSvg(svg, '0 0 64 64');
      seen.add(svg);
    }
    expect(seen.size).toBe(TWENTY_BUILDINGS.length);
  });

  test('renders distinct category-based fallbacks for unknown building IDs', () => {
    const seen = new Set();
    for (const cat of SIX_CATEGORIES) {
      const svg = getNationBuildingSvg('unknown_structure', cat);
      assertValidPureSvg(svg, '0 0 64 64');
      seen.add(svg);
    }
    expect(seen.size).toBe(SIX_CATEGORIES.length);

    const unknownCat = getNationBuildingSvg('unknown_structure', 'mystical_other');
    assertValidPureSvg(unknownCat, '0 0 64 64');
  });
});

describe('getDepositIconSvg', () => {
  test('renders valid 24x24 distinct geological survey badges for all 8 deposit IDs', () => {
    const seen = new Set();
    for (const depId of EIGHT_DEPOSITS) {
      const svg = getDepositIconSvg(depId);
      assertValidPureSvg(svg, '0 0 24 24');
      seen.add(svg);
    }
    expect(seen.size).toBe(EIGHT_DEPOSITS.length);
  });

  test('handles aliases and unknown deposit IDs cleanly', () => {
    expect(getDepositIconSvg('iron')).toBe(getDepositIconSvg('iron_ore'));
    expect(getDepositIconSvg('copper')).toBe(getDepositIconSvg('copper_ore'));
    const fallback = getDepositIconSvg('unobtanium');
    assertValidPureSvg(fallback, '0 0 24 24');
  });
});

describe('getEraProgressionStripSvg', () => {
  test('renders all 6 era nodes in 420x44 and reflects current, completed, and locked states', () => {
    const svg = getEraProgressionStripSvg('industrial', ['stone', 'bronze_iron', 'medieval_steam']);
    assertValidPureSvg(svg, '0 0 420 44');

    for (const eraId of SIX_ERAS) {
      expect(svg.includes(`data-era="${eraId}"`)).toBe(true);
    }

    // Completed eras in signal green (#2e9b63)
    expect(svg.includes('data-era="stone" data-state="completed"')).toBe(true);
    expect(svg.includes('data-era="bronze_iron" data-state="completed"')).toBe(true);
    expect(svg.includes('data-era="medieval_steam" data-state="completed"')).toBe(true);
    expect(svg.includes('#2e9b63')).toBe(true);

    // Current era in timetable brass (#e0a12b)
    expect(svg.includes('data-era="industrial" data-state="current"')).toBe(true);
    expect(svg.includes('#e0a12b')).toBe(true);

    // Locked future eras in muted charcoal
    expect(svg.includes('data-era="electrical_oil" data-state="locked"')).toBe(true);
    expect(svg.includes('data-era="modern" data-state="locked"')).toBe(true);
    expect(svg.includes('#23201c')).toBe(true);
  });

  test('updates strip cleanly across era transitions', () => {
    const startStrip = getEraProgressionStripSvg('stone', []);
    const endStrip = getEraProgressionStripSvg('modern', [
      'stone',
      'bronze_iron',
      'medieval_steam',
      'industrial',
      'electrical_oil',
    ]);
    assertValidPureSvg(startStrip, '0 0 420 44');
    assertValidPureSvg(endStrip, '0 0 420 44');
    expect(startStrip.includes('data-era="stone" data-state="current"')).toBe(true);
    expect(startStrip.includes('data-state="completed"')).toBe(false);
    expect(endStrip.includes('data-era="modern" data-state="current"')).toBe(true);
    expect(endStrip.includes('data-state="locked"')).toBe(false);
  });
});

describe('Railhead Dispatch palette & determinism guarantees', () => {
  test('uses Railhead Dispatch palette, zero neon cyan, and deterministic pure output', () => {
    const bundle = [
      ...SIX_ERAS.map((e) => getEraBannerSvg(e)),
      ...TWENTY_BUILDINGS.map((b) => getNationBuildingSvg(b)),
      ...EIGHT_DEPOSITS.map((d) => getDepositIconSvg(d)),
      getEraProgressionStripSvg('industrial', ['stone', 'bronze_iron']),
    ].join('\n');

    // Core Railhead Dispatch palette colors present
    expect(bundle.includes('#1c1a17')).toBe(true);
    expect(bundle.includes('#23201c')).toBe(true);
    expect(bundle.includes('#141311')).toBe(true);
    expect(bundle.includes('#f3ede0')).toBe(true);
    expect(bundle.includes('#a69d8f')).toBe(true);
    expect(bundle.includes('#e0a12b')).toBe(true);
    expect(bundle.includes('#d94826')).toBe(true);
    expect(bundle.includes('#2e9b63')).toBe(true);

    // No neon cyan or raster/external image references
    expect(/#00ffff|#0ff\b|#06b6d4|#22d3ee/i.test(bundle)).toBe(false);
    expect(bundle.includes('data:image/png')).toBe(false);
    expect(bundle.includes('data:image/jpeg')).toBe(false);
    expect(/href\s*=\s*["']https?:\/\//i.test(bundle)).toBe(false);

    // Deterministic output across repeated calls
    expect(getEraBannerSvg('modern')).toBe(getEraBannerSvg('modern'));
    expect(getNationBuildingSvg('blast_furnace')).toBe(getNationBuildingSvg('blast_furnace'));
    expect(getDepositIconSvg('uranium')).toBe(getDepositIconSvg('uranium'));
  });
});

/**
 * Verification suite for the 11 playable city building categories and 20 expanded buildings
 * in `js/config/cityBuildings.js`.
 *
 * Runnable directly via: node tests/cityBuildingCategories.test.js
 */
import assert from 'node:assert/strict';
import {
  TILE_UNIT_METERS,
  CITY_BUILDINGS,
  CITY_BUILDING_BY_ID,
  CITY_BUILDING_CATEGORIES,
  CITY_BUILDINGS_BY_CATEGORY,
  rotatedFootprint,
} from '../js/config/cityBuildings.js';

const EXPECTED_CATEGORIES = [
  'residential',
  'commercial',
  'office',
  'industrial',
  'civic',
  'agriculture',
  'utilities',
  'services',
  'culture',
  'hospitality',
  'tech_edu',
];

const REQUESTED_20_BUILDINGS = [
  // utilities
  { id: 'solar_plant', w: 2, h: 2, category: 'utilities' },
  { id: 'wind_turbine', w: 1, h: 1, category: 'utilities' },
  { id: 'water_tower', w: 1, h: 1, category: 'industrial' }, // preserved from WATER_BUILDINGS
  { id: 'recycling_plant', w: 2, h: 2, category: 'utilities' },
  // services
  { id: 'fire_station', w: 2, h: 2, category: 'civic' }, // preserved from SERVICE_BUILDINGS
  { id: 'police_hq', w: 2, h: 2, category: 'services' },
  { id: 'post_office', w: 1, h: 1, category: 'services' },
  { id: 'city_hall', w: 3, h: 2, category: 'services' },
  // culture
  { id: 'art_museum', w: 2, h: 2, category: 'culture' },
  { id: 'concert_hall', w: 2, h: 2, category: 'culture' },
  { id: 'stadium', w: 3, h: 3, category: 'culture' },
  { id: 'cinema_plaza', w: 2, h: 1, category: 'culture' },
  // hospitality
  { id: 'boutique_hotel', w: 1, h: 1, category: 'hospitality' },
  { id: 'grand_hotel', w: 2, h: 2, category: 'hospitality' },
  { id: 'night_market', w: 2, h: 1, category: 'hospitality' },
  { id: 'resort_spa', w: 2, h: 2, category: 'hospitality' },
  // tech_edu
  { id: 'university', w: 3, h: 2, category: 'education' }, // preserved from SUPPLY_AND_RESEARCH_BUILDINGS
  { id: 'science_lab', w: 2, h: 2, category: 'tech_edu' },
  { id: 'data_center', w: 2, h: 2, category: 'tech_edu' },
  { id: 'observatory', w: 2, h: 2, category: 'tech_edu' },
];

const EXISTING_CORE_IDS = [
  'cottage', 'townhouse', 'corner_shop', 'pocket_park',
  'midrise_apts', 'retail_strip', 'clinic',
  'highrise_res', 'office_block', 'school', 'civic_park',
  'shopping_mall', 'hospital', 'mega_tower',
  'auto_workshop', 'car_factory', 'bakery_cafe', 'food_plant',
  'greenhouse_farm', 'grain_farm', 'logistics_hub', 'electronics_fab',
  'suburban_villa', 'duplex_homes', 'courtyard_apts', 'penthouse_condo', 'sky_residences',
  'iron_mine', 'bauxite_mine', 'coal_mine', 'steel_mill', 'aluminum_smelter', 'concrete_plant',
  'university', 'research_lab', 'tech_campus',
  'warehouse', 'distribution_office',
  'coal_power_plant', 'substation',
  'water_pump', 'water_tower', 'sewage_plant',
  'police_station', 'fire_station',
  'fuel_depot', 'fuel_refinery',
  'customs_house',
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

console.log('Running cityBuildingCategories tests...');

check('TILE_UNIT_METERS remains 16 and no duplicate IDs exist in CITY_BUILDINGS', () => {
  assert.equal(TILE_UNIT_METERS, 16);
  assert.equal(
    CITY_BUILDINGS.length,
    89,
    'expected 48 existing + 17 net-new + 1 construction_office + 4 typed storage + 8 secondary production + 4 Age VI + 2 Wave 17 + 3 Wave 18 + 2 Wave 20 buildings',
  );

  const ids = CITY_BUILDINGS.map((b) => b.id);
  const uniqueIds = new Set(ids);
  assert.equal(uniqueIds.size, CITY_BUILDINGS.length, 'duplicate building ID found in CITY_BUILDINGS');
  assert.equal(Object.keys(CITY_BUILDING_BY_ID).length, CITY_BUILDINGS.length);
});

check('all 11 playable categories exist in CITY_BUILDINGS, CITY_BUILDING_CATEGORIES, and CITY_BUILDINGS_BY_CATEGORY', () => {
  assert.deepEqual(CITY_BUILDING_CATEGORIES, EXPECTED_CATEGORIES);
  const presentCategories = new Set(CITY_BUILDINGS.map((b) => b.category));
  for (const cat of EXPECTED_CATEGORIES) {
    assert.ok(presentCategories.has(cat), `missing category in CITY_BUILDINGS: ${cat}`);
    assert.ok(Array.isArray(CITY_BUILDINGS_BY_CATEGORY[cat]), `missing category bucket: ${cat}`);
    assert.ok(CITY_BUILDINGS_BY_CATEGORY[cat].length > 0, `empty category bucket: ${cat}`);
  }
});

check('all 20 requested buildings resolve cleanly in CITY_BUILDING_BY_ID with valid schema, footprints, costs, and colors', () => {
  for (const expected of REQUESTED_20_BUILDINGS) {
    const spec = CITY_BUILDING_BY_ID[expected.id];
    assert.ok(spec, `missing building in CITY_BUILDING_BY_ID: ${expected.id}`);
    assert.equal(spec.id, expected.id);
    assert.equal(spec.category, expected.category, `unexpected category for ${expected.id}`);
    assert.equal(typeof spec.name, 'string');
    assert.ok(spec.name.length > 0);
    assert.equal(spec.w, expected.w, `width mismatch for ${expected.id}`);
    assert.equal(spec.h, expected.h, `height mismatch for ${expected.id}`);
    assert.equal(typeof spec.rotatable, 'boolean');
    assert.equal(spec.rotatable, spec.w !== spec.h, `rotatable mismatch for ${expected.id}`);
    assert.equal(typeof spec.cost, 'number');
    assert.ok(spec.cost > 0, `invalid cost for ${expected.id}`);
    assert.equal(typeof spec.pop, 'number');
    assert.ok(spec.pop >= 0);
    assert.equal(typeof spec.jobs, 'number');
    assert.ok(spec.jobs >= 0);
    assert.equal(typeof spec.noiseDelta, 'number');
    assert.equal(typeof spec.pollutionDelta, 'number');
    assert.equal(typeof spec.requiresRoadAccess, 'boolean');
    assert.equal(typeof spec.maxNoiseTolerance, 'number');
    assert.equal(typeof spec.buildTicks, 'number');
    assert.ok(spec.buildTicks > 0);
    assert.equal(typeof spec.visualScale, 'number');
    assert.ok(spec.visualScale > 0);
    assert.equal(typeof spec.floors, 'number');
    assert.ok(spec.floors >= 0);
    assert.equal(typeof spec.style, 'string');
    assert.ok(spec.style.length > 0);
    assert.ok(spec.colors && typeof spec.colors === 'object', `missing colors for ${expected.id}`);
    assert.match(spec.colors.wall, HEX_COLOR_RE, `invalid wall color for ${expected.id}`);
    assert.match(spec.colors.roof, HEX_COLOR_RE, `invalid roof color for ${expected.id}`);
    assert.match(spec.colors.accent, HEX_COLOR_RE, `invalid accent color for ${expected.id}`);

    const fp0 = rotatedFootprint(spec, 10, 10, 0);
    assert.equal(fp0.w, expected.w);
    assert.equal(fp0.h, expected.h);
    assert.equal(fp0.tiles.length, expected.w * expected.h);

    const fp1 = rotatedFootprint(spec, 10, 10, 1);
    assert.equal(fp1.tiles.length, expected.w * expected.h);
    if (spec.rotatable) {
      assert.equal(fp1.w, expected.h);
      assert.equal(fp1.h, expected.w);
    } else {
      assert.equal(fp1.w, expected.w);
      assert.equal(fp1.h, expected.h);
    }
  }
});

check('all 48 pre-existing building IDs remain intact and resolve in CITY_BUILDING_BY_ID', () => {
  for (const id of EXISTING_CORE_IDS) {
    const spec = CITY_BUILDING_BY_ID[id];
    assert.ok(spec, `existing building ID broken/missing: ${id}`);
    assert.equal(spec.id, id);
  }
});

console.log(`All ${passed} checks passed!`);

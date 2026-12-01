/**
 * Package 1 tests: Tile-Scaled Building Construction & Placement system.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  TILE_UNIT_METERS,
  CITY_BUILDINGS,
  CITY_BUILDING_BY_ID,
  rotatedFootprint,
} from '../js/config/cityBuildings.js';
import {
  BUILDING_STAGES,
  validateBuildingPlacement,
  placeCityBuilding,
  tickCityBuildingConstruction,
  demolishCityBuilding,
} from '../js/simulation/cityBuildings.js';

describe('cityBuildings config catalog & rotatedFootprint', () => {
  test('catalog defines TILE_UNIT_METERS = 16 and all 14 required building entries with complete fields', () => {
    expect(TILE_UNIT_METERS).toBe(16);
    expect(CITY_BUILDINGS.length).toBe(48) // 27 city + 9 supply/research + 2 logistics (warehouse, distribution_office) + 2 power + 3 water + 2 service (police_station, fire_station) + 2 fuel (fuel_depot, fuel_refinery) + 1 customs (customs_house)

    const expectedIds = [
      'cottage', 'townhouse', 'corner_shop', 'pocket_park',
      'midrise_apts', 'retail_strip', 'clinic',
      'highrise_res', 'office_block', 'school', 'civic_park',
      'shopping_mall', 'hospital', 'mega_tower',
    ];
    for (const id of expectedIds) {
      const spec = CITY_BUILDING_BY_ID[id];
      expect(spec).toBeTruthy();
      expect(typeof spec.name).toBe('string');
      expect(['residential', 'commercial', 'office', 'civic']).toContain(spec.category);
      expect(typeof spec.w).toBe('number');
      expect(typeof spec.h).toBe('number');
      expect(typeof spec.rotatable).toBe('boolean');
      expect(typeof spec.cost).toBe('number');
      expect(typeof spec.pop).toBe('number');
      expect(typeof spec.jobs).toBe('number');
      expect(typeof spec.noiseDelta).toBe('number');
      expect(typeof spec.pollutionDelta).toBe('number');
      expect(typeof spec.requiresRoadAccess).toBe('boolean');
      expect(typeof spec.maxNoiseTolerance).toBe('number');
      expect(typeof spec.buildTicks).toBe('number');
      expect(typeof spec.visualScale).toBe('number');
      expect(typeof spec.floors).toBe('number');
      expect(spec.colors && typeof spec.colors.wall).toBe('string');
      expect(spec.colors && typeof spec.colors.roof).toBe('string');
      expect(spec.colors && typeof spec.colors.accent).toBe('string');
    }

    expect(BUILDING_STAGES).toEqual(['excavation', 'foundation', 'frame', 'complete']);
  });

  test('rotatedFootprint swaps w and h for rotatable buildings on odd rotations and preserves non-rotatable', () => {
    const midrise = CITY_BUILDING_BY_ID.midrise_apts;
    const fp0 = rotatedFootprint(midrise, 10, 20, 0);
    expect(fp0.w).toBe(2);
    expect(fp0.h).toBe(1);
    expect(fp0.tiles).toEqual([{ x: 10, y: 20 }, { x: 11, y: 20 }]);

    const fp1 = rotatedFootprint(midrise, 10, 20, 1);
    expect(fp1.w).toBe(1);
    expect(fp1.h).toBe(2);
    expect(fp1.tiles).toEqual([{ x: 10, y: 20 }, { x: 10, y: 21 }]);

    const mall = CITY_BUILDING_BY_ID.shopping_mall;
    const mfp1 = rotatedFootprint(mall, 5, 5, 1);
    expect(mfp1.w).toBe(2);
    expect(mfp1.h).toBe(3);
    expect(mfp1.tiles.length).toBe(6);

    const cottage = CITY_BUILDING_BY_ID.cottage;
    const cfp1 = rotatedFootprint(cottage, 10, 20, 1);
    expect(cfp1.w).toBe(1);
    expect(cfp1.h).toBe(1);
    expect(cfp1.tiles).toEqual([{ x: 10, y: 20 }]);
  });
});

describe('cityBuildings placement validation across footprint sizes and rotations', () => {
  test('validates and places 1x1, 2x1 (rot=0 & rot=1), 2x2, 3x2, and 3x3 buildings adjacent to road', () => {
    const g = flatGame();
    const state = g.state;
    const company = state.company;
    // Build a straight east-west road along y=20 from x=10 to x=45
    expect(g.buildRoad(10, 20, 45, 20).ok).toBe(true);

    const moneyStart = company.money;

    // 1x1 cottage at (12, 19)
    const r1 = placeCityBuilding(state, company, 'cottage', 12, 19);
    expect(r1.ok).toBe(true);
    expect(r1.tiles.length).toBe(1);
    expect(r1.cost).toBe(1200);
    expect(g.tile(12, 19).building.anchor).toBe(true);
    expect(g.tile(12, 19).building.stage).toBe(3);
    expect(g.tile(12, 19).building.progress).toBe(100);

    // 2x1 midrise_apts (rot=0) at (15, 19) -> (15,19), (16,19)
    const r2a = placeCityBuilding(state, company, 'midrise_apts', 15, 19, 0);
    expect(r2a.ok).toBe(true);
    expect(r2a.building.w).toBe(2);
    expect(r2a.building.h).toBe(1);
    expect(r2a.tiles.length).toBe(2);
    expect(g.tile(15, 19).building.anchor).toBe(true);
    expect(g.tile(16, 19).building.anchor).toBe(false);

    // 2x1 retail_strip (rot=1) at (19, 18) -> (19,18), (19,19) touching road at (19,20)
    const r2b = placeCityBuilding(state, company, 'retail_strip', 19, 18, 1);
    expect(r2b.ok).toBe(true);
    expect(r2b.building.w).toBe(1);
    expect(r2b.building.h).toBe(2);
    expect(r2b.tiles).toEqual([{ x: 19, y: 18 }, { x: 19, y: 19 }]);
    expect(g.tile(19, 18).building.anchor).toBe(true);
    expect(g.tile(19, 19).building.anchor).toBe(false);

    // 2x2 office_block at (22, 18) -> x=22..23, y=18..19
    const r3 = placeCityBuilding(state, company, 'office_block', 22, 18);
    expect(r3.ok).toBe(true);
    expect(r3.tiles.length).toBe(4);

    // 3x2 shopping_mall (rot=0) at (26, 18) -> x=26..28, y=18..19
    const r4 = placeCityBuilding(state, company, 'shopping_mall', 26, 18, 0);
    expect(r4.ok).toBe(true);
    expect(r4.tiles.length).toBe(6);

    // 3x3 hospital at (31, 17) -> x=31..33, y=17..19
    const r5 = placeCityBuilding(state, company, 'hospital', 31, 17);
    expect(r5.ok).toBe(true);
    expect(r5.tiles.length).toBe(9);

    const totalCost = r1.cost + r2a.cost + r2b.cost + r3.cost + r4.cost + r5.cost;
    expect(company.money).toBe(moneyStart - totalCost);
    expect(state.cityBuildings.length).toBe(6);
  });

  test('enforces road-access requirement for normal buildings while allowing parks without road access', () => {
    const g = flatGame();
    const state = g.state;
    const company = state.company;

    // Far from any road inside cleared flat area (x=25, y=24)
    const vCottage = validateBuildingPlacement(state, 'cottage', 25, 24);
    expect(vCottage.ok).toBe(false);
    expect(vCottage.hasRoadAccess).toBe(false);
    expect(vCottage.error).toContain('road');

    // Pocket park (1x1) and Central Park (2x2) do NOT require road access
    const vPocket = validateBuildingPlacement(state, 'pocket_park', 25, 24);
    expect(vPocket.ok).toBe(true);
    expect(vPocket.hasRoadAccess).toBe(false);
    expect(placeCityBuilding(state, company, 'pocket_park', 25, 24).ok).toBe(true);

    const vCentral = validateBuildingPlacement(state, 'civic_park', 28, 24);
    expect(vCentral.ok).toBe(true);
    expect(placeCityBuilding(state, company, 'civic_park', 28, 24).ok).toBe(true);
  });

  test('rejects water, steep slopes (>1 elevation delta), rail/road overlap, existing buildings, and objectBlocks', () => {
    const g = flatGame();
    const state = g.state;
    const company = state.company;
    expect(g.buildRoad(10, 22, 40, 22).ok).toBe(true);

    // Water rejection
    g.tile(12, 21).terrain = 'water';
    const vWater = validateBuildingPlacement(state, 'cottage', 12, 21);
    expect(vWater.ok).toBe(false);
    expect(vWater.error.toLowerCase()).toContain('water');

    // Slope rejection: 2x2 footprint with elevation delta = 2 (height 1 vs 3)
    g.tile(16, 20).height = 3;
    const vSlope = validateBuildingPlacement(state, 'highrise_res', 16, 20);
    expect(vSlope.ok).toBe(false);
    expect(vSlope.error.toLowerCase()).toContain('slope');

    // Elevation delta = 1 is allowed
    g.tile(16, 20).height = 2;
    const vGentle = validateBuildingPlacement(state, 'highrise_res', 16, 20);
    expect(vGentle.ok).toBe(true);

    // Road overlap rejection
    const vRoad = validateBuildingPlacement(state, 'cottage', 20, 22);
    expect(vRoad.ok).toBe(false);
    expect(vRoad.error.toLowerCase()).toContain('road');

    // Rail overlap rejection
    g.tile(22, 21).rail = 5;
    const vRail = validateBuildingPlacement(state, 'cottage', 22, 21);
    expect(vRail.ok).toBe(false);
    expect(vRail.error.toLowerCase()).toContain('rail');

    // Transmitter / lighthouse obstruction via objectBlocks
    g.tile(25, 21).object = { type: 'transmitter' };
    const vObj = validateBuildingPlacement(state, 'cottage', 25, 21);
    expect(vObj.ok).toBe(false);

    // Existing building overlap rejection
    expect(placeCityBuilding(state, company, 'townhouse', 28, 21).ok).toBe(true);
    const vDup = validateBuildingPlacement(state, 'corner_shop', 28, 21);
    expect(vDup.ok).toBe(false);

    // Out-of-bounds rejection
    const vOob = validateBuildingPlacement(state, 'hospital', state.map.width - 1, state.map.height - 1);
    expect(vOob.ok).toBe(false);
  });

  test('evaluates live noise & pollution suitability and checks insufficient funds', () => {
    const g = flatGame();
    const state = g.state;
    const company = state.company;
    expect(g.buildRoad(10, 22, 30, 22).ok).toBe(true);

    // Place a polluting heavy industry right next to (18, 20)
    g.tile(18, 19).building = { type: 'industry', industryType: 'coal_mine' };
    g.tile(19, 19).building = { type: 'industry', industryType: 'steel_mill' };
    g.tile(17, 19).building = { type: 'industry', industryType: 'power_station' };

    const vPolluted = validateBuildingPlacement(state, 'cottage', 18, 21);
    expect(vPolluted.ok).toBe(true);
    expect(vPolluted.avgPollution).toBeGreaterThan(25);
    expect(['fair', 'poor']).toContain(vPolluted.suitability);
    expect(vPolluted.warnings.length).toBeGreaterThan(0);

    // Insufficient funds rejected unless opts.free is true
    company.money = 100;
    const failFunds = placeCityBuilding(state, company, 'mega_tower', 12, 19);
    expect(failFunds.ok).toBe(false);
    expect(failFunds.error).toBe('Not enough money');

    const freePlace = placeCityBuilding(state, company, 'mega_tower', 12, 19, 0, { free: true });
    expect(freePlace.ok).toBe(true);
    expect(freePlace.cost).toBe(0);
    expect(company.money).toBe(100);
  });
});

describe('cityBuildings staged construction, demolition, and deterministic replay', () => {
  test('staged construction advances deterministically 0 -> 1 -> 2 -> 3 and syncs all footprint tiles', () => {
    const g = flatGame();
    const state = g.state;
    const company = state.company;
    expect(g.buildRoad(10, 22, 30, 22).ok).toBe(true);

    // midrise_apts has buildTicks = 40 (2.5% per tick)
    const placed = placeCityBuilding(state, company, 'midrise_apts', 15, 21, 0, { staged: true });
    expect(placed.ok).toBe(true);
    expect(placed.building.stage).toBe(0);
    expect(placed.building.progress).toBe(0);
    expect(g.tile(15, 21).building.stage).toBe(0);
    expect(g.tile(16, 21).building.stage).toBe(0);

    // After 9 ticks -> 22.5% -> still stage 0
    for (let i = 0; i < 9; i++) tickCityBuildingConstruction(state);
    expect(placed.building.stage).toBe(0);

    // Tick 10 -> 25% -> stage 1 (foundation)
    tickCityBuildingConstruction(state);
    expect(placed.building.stage).toBe(1);
    expect(BUILDING_STAGES[placed.building.stage]).toBe('foundation');
    expect(g.tile(15, 21).building.stage).toBe(1);
    expect(g.tile(16, 21).building.stage).toBe(1);

    // Advance 14 more ticks (total 24 ticks -> 60%) -> stage 2 (frame)
    for (let i = 0; i < 14; i++) tickCityBuildingConstruction(state);
    expect(placed.building.stage).toBe(2);
    expect(BUILDING_STAGES[placed.building.stage]).toBe('frame');
    expect(g.tile(16, 21).building.stage).toBe(2);

    // Advance 16 more ticks (total 40 ticks -> 100%) -> stage 3 (complete)
    for (let i = 0; i < 16; i++) tickCityBuildingConstruction(state);
    expect(placed.building.stage).toBe(3);
    expect(placed.building.progress).toBe(100);
    expect(BUILDING_STAGES[placed.building.stage]).toBe('complete');
    expect(g.tile(15, 21).building.stage).toBe(3);
    expect(g.tile(16, 21).building.progress).toBe(100);

    // Further ticks do not alter completed building
    const extra = tickCityBuildingConstruction(state);
    expect(extra.advanced).toBe(0);
    expect(placed.building.stage).toBe(3);
    expect(placed.building.progress).toBe(100);
  });

  test('demolishCityBuilding clears every tile of a multi-tile building from any footprint tile', () => {
    const g = flatGame();
    const state = g.state;
    const company = state.company;
    expect(g.buildRoad(10, 22, 30, 22).ok).toBe(true);

    const placed = placeCityBuilding(state, company, 'hospital', 15, 19);
    expect(placed.ok).toBe(true);
    expect(placed.tiles.length).toBe(9);

    // Demolish by targeting a non-anchor tile (17, 21)
    const demo = demolishCityBuilding(state, company, 17, 21);
    expect(demo.ok).toBe(true);
    expect(demo.id).toBe(placed.id);
    expect(demo.tilesCleared).toBe(9);
    expect(state.cityBuildings.length).toBe(0);

    for (const { x, y } of placed.tiles) {
      expect(g.tile(x, y).building).toBe(null);
    }

    // Demolishing an empty tile fails cleanly
    const emptyDemo = demolishCityBuilding(state, company, 17, 21);
    expect(emptyDemo.ok).toBe(false);
  });

  test('deterministic replay produces identical state across two independent runs', () => {
    function runScenario() {
      const g = flatGame(123);
      const s = g.state;
      const c = s.company;
      g.buildRoad(10, 22, 35, 22);
      placeCityBuilding(s, c, 'cottage', 12, 21, 0, { staged: true });
      placeCityBuilding(s, c, 'shopping_mall', 15, 19, 1, { staged: true });
      placeCityBuilding(s, c, 'civic_park', 25, 25, 0, { staged: true });
      for (let t = 0; t < 50; t++) tickCityBuildingConstruction(s);
      demolishCityBuilding(s, c, 12, 21);
      return {
        money: c.money,
        buildings: s.cityBuildings,
        sampleTile: g.tile(15, 19).building,
      };
    }

    const a = runScenario();
    const b = runScenario();
    expect(a).toEqual(b);
  });
});

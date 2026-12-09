/**
 * Round 8 Track A tests: Lively Industry & Diverse Housing Expansion.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  TILE_UNIT_METERS,
  CITY_BUILDINGS,
  CITY_BUILDING_BY_ID,
  rotatedFootprint,
} from '../js/config/cityBuildings.js';
import { placeCityBuilding, validateBuildingPlacement } from '../js/simulation/cityBuildings.js';
import { paintZoneRect, tickZoning } from '../js/simulation/zoning.js';
import { computeEnvironmentMap } from '../js/simulation/environment.js';

describe('Round 8 Track A: 27-building catalog completeness & footprints', () => {
  test('catalog defines all 27 buildings with valid 1x1..3x3 footprints and complete required fields', () => {
    expect(TILE_UNIT_METERS).toBe(16);
    expect(CITY_BUILDINGS.length).toBeGreaterThanOrEqual(65);
    const requiredIds = [
      'cottage', 'townhouse', 'midrise_apts', 'highrise_res', 'mega_tower',
      'auto_workshop', 'car_factory', 'bakery_cafe', 'food_plant', 'greenhouse_farm',
      'logistics_hub', 'electronics_fab', 'warehouse', 'distribution_office',
      'police_station', 'fire_station', 'fuel_depot', 'fuel_refinery', 'customs_house',
    ];
    for (const id of requiredIds) expect(CITY_BUILDING_BY_ID[id]).toBeTruthy();

    const validCategories = ['residential', 'commercial', 'office', 'civic', 'industrial', 'agriculture', 'education', 'utilities', 'services', 'culture', 'hospitality', 'tech_edu'];
    const seenIds = new Set();

    for (const spec of CITY_BUILDINGS) {
      expect(typeof spec.id).toBe('string');
      expect(seenIds.has(spec.id)).toBe(false);
      seenIds.add(spec.id);
      expect(CITY_BUILDING_BY_ID[spec.id]).toBe(spec);

      expect(typeof spec.name).toBe('string');
      expect(validCategories).toContain(spec.category);
      expect(spec.w).toBeGreaterThanOrEqual(1);
      expect(spec.w).toBeLessThanOrEqual(3);
      expect(spec.h).toBeGreaterThanOrEqual(1);
      expect(spec.h).toBeLessThanOrEqual(3);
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
      expect(typeof spec.style).toBe('string');
      expect(spec.style.length).toBeGreaterThan(0);
    }

    // Verify industry kinds cover cars, food, farming, logistics, and tech
    const industryKinds = new Set(CITY_BUILDINGS.map((b) => b.industryKind).filter(Boolean));
    expect(industryKinds.has('cars')).toBe(true);
    expect(industryKinds.has('food')).toBe(true);
    expect(industryKinds.has('farming')).toBe(true);
    expect(industryKinds.has('logistics')).toBe(true);
    expect(industryKinds.has('tech')).toBe(true);
  });

  test('new industry, agriculture, food, logistics, tech, and residential buildings place cleanly', () => {
    const g = flatGame(42);
    const state = g.state;
    const company = state.company;
    company.money = 1_000_000;

    // Two long roads inside the cleared flat rectangle (x 4..60, y 14..34)
    expect(g.buildRoad(5, 19, 55, 19).ok).toBe(true);
    expect(g.buildRoad(5, 29, 55, 29).ok).toBe(true);

    // Industry & food & farming & logistics & tech placements along y = 19 (north side y = 17..18)
    expect(placeCityBuilding(state, company, 'auto_workshop', 6, 18).ok).toBe(true);
    expect(placeCityBuilding(state, company, 'car_factory', 9, 17, 0).ok).toBe(true);
    expect(placeCityBuilding(state, company, 'bakery_cafe', 14, 18).ok).toBe(true);
    expect(placeCityBuilding(state, company, 'food_plant', 17, 17).ok).toBe(true);
    expect(placeCityBuilding(state, company, 'greenhouse_farm', 21, 17, 1).ok).toBe(true); // 1x2 rotated
    expect(placeCityBuilding(state, company, 'logistics_hub', 25, 17, 0).ok).toBe(true);
    expect(placeCityBuilding(state, company, 'electronics_fab', 30, 17).ok).toBe(true);

    // Grain & Dairy Farm does NOT require road access (place in open grass away from roads at x=46..48, y=22..24)
    const vFarm = validateBuildingPlacement(state, 'grain_farm', 46, 22);
    expect(vFarm.ok).toBe(true);
    expect(vFarm.hasRoadAccess).toBe(false);
    const rFarm = placeCityBuilding(state, company, 'grain_farm', 46, 22);
    expect(rFarm.ok).toBe(true);
    expect(rFarm.tiles.length).toBe(9);

    // Diverse residential placements along y = 29 (north side y = 27..28)
    expect(placeCityBuilding(state, company, 'suburban_villa', 6, 28).ok).toBe(true);
    const rDuplex = placeCityBuilding(state, company, 'duplex_homes', 9, 27, 1); // 1x2 rotated
    expect(rDuplex.ok).toBe(true);
    expect(rDuplex.building.w).toBe(1);
    expect(rDuplex.building.h).toBe(2);
    expect(placeCityBuilding(state, company, 'courtyard_apts', 13, 27).ok).toBe(true);
    expect(placeCityBuilding(state, company, 'penthouse_condo', 17, 27).ok).toBe(true);
    const rSky = placeCityBuilding(state, company, 'sky_residences', 21, 27, 0);
    expect(rSky.ok).toBe(true);
    expect(rSky.tiles.length).toBe(6);

    // Rotated footprint sanity check on car_factory
    const cfRot = rotatedFootprint(CITY_BUILDING_BY_ID.car_factory, 10, 10, 1);
    expect(cfRot.w).toBe(2);
    expect(cfRot.h).toBe(3);
    expect(cfRot.tiles.length).toBe(6);
  });
});

describe('Round 8 Track A: city building environment radiation & damping', () => {
  test('car_factory raises local pollution & noise while civic_park and greenhouse_farm damp it', () => {
    const buildBaseline = () => {
      const g = flatGame(42);
      const s = g.state;
      const c = s.company;
      c.money = 1_000_000;
      // Road along y = 24 inside cleared area
      expect(g.buildRoad(10, 24, 34, 24).ok).toBe(true);
      return g;
    };

    // Baseline with only road
    const gRoadOnly = buildBaseline();
    const envRoadOnly = computeEnvironmentMap(gRoadOnly.state);
    const W = gRoadOnly.state.map.width;
    const sampleIdx = 21 * W + 21; // just north of car_factory footprint (20..22, 22..23)

    // With car_factory at (20, 22) -> tiles x=20..22, y=22..23
    const gFactory = buildBaseline();
    expect(placeCityBuilding(gFactory.state, gFactory.state.company, 'car_factory', 20, 22, 0).ok).toBe(true);
    const envFactory = computeEnvironmentMap(gFactory.state);

    expect(envFactory.pollution[sampleIdx]).toBeGreaterThan(envRoadOnly.pollution[sampleIdx]);
    expect(envFactory.noise[sampleIdx]).toBeGreaterThan(envRoadOnly.noise[sampleIdx]);

    // Adding a civic_park nearby at (20, 19) damps both pollution and noise at sampleIdx
    const gWithPark = buildBaseline();
    expect(placeCityBuilding(gWithPark.state, gWithPark.state.company, 'car_factory', 20, 22, 0).ok).toBe(true);
    expect(placeCityBuilding(gWithPark.state, gWithPark.state.company, 'civic_park', 20, 19, 0).ok).toBe(true);
    const envWithPark = computeEnvironmentMap(gWithPark.state);

    expect(envWithPark.pollution[sampleIdx]).toBeLessThan(envFactory.pollution[sampleIdx]);
    expect(envWithPark.noise[sampleIdx]).toBeLessThan(envFactory.noise[sampleIdx]);

    // Adding a greenhouse_farm adjacent to the road at (23, 23) damps nearby pollution
    const gWithGreenhouse = buildBaseline();
    expect(placeCityBuilding(gWithGreenhouse.state, gWithGreenhouse.state.company, 'car_factory', 20, 22, 0).ok).toBe(true);
    expect(placeCityBuilding(gWithGreenhouse.state, gWithGreenhouse.state.company, 'greenhouse_farm', 23, 23, 0).ok).toBe(true);
    const envWithGreenhouse = computeEnvironmentMap(gWithGreenhouse.state);

    const ghSampleIdx = 22 * W + 23; // right next to greenhouse_farm and car_factory
    expect(envWithGreenhouse.pollution[ghSampleIdx]).toBeLessThan(envFactory.pollution[ghSampleIdx]);

    // No tile ever goes negative
    for (let i = 0; i < envWithPark.pollution.length; i++) {
      expect(envWithPark.pollution[i]).toBeGreaterThanOrEqual(0);
      expect(envWithPark.noise[i]).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('Round 8 Track A: deterministic organic zoning diversity', () => {
  test('tickZoning organically spawns diverse housing, commercial, and industrial buildings deterministically', () => {
    const runZoningSimulation = () => {
      const g = flatGame(42);
      const s = g.state;
      s.seed = 2026;

      // Build three parallel roads inside cleared rectangle (x 4..60, y 14..34)
      for (let x = 6; x <= 56; x++) {
        g.tile(x, 16).road = 10;
        g.tile(x, 23).road = 10;
        g.tile(x, 30).road = 10;
      }

      // Paint multiple separated R blocks: 2x2, 2x1, and 1x1
      for (let i = 0; i < 6; i++) {
        const bx = 6 + i * 3;
        paintZoneRect(s, bx, 17, bx + 1, 18, 'R'); // 2x2 R blocks
      }
      for (let i = 0; i < 6; i++) {
        const bx = 26 + i * 3;
        paintZoneRect(s, bx, 17, bx + 1, 17, 'R'); // 2x1 R blocks
      }
      for (let i = 0; i < 6; i++) {
        paintZoneRect(s, 6 + i * 2, 15, 6 + i * 2, 15, 'R'); // 1x1 R lots
      }

      // Paint separated C 1x1 lots along y = 22
      for (let i = 0; i < 6; i++) {
        paintZoneRect(s, 6 + i * 2, 22, 6 + i * 2, 22, 'C');
      }

      // Paint separated I blocks: 2x2, 2x1, and 1x1 along y = 29 & y = 31
      for (let i = 0; i < 6; i++) {
        const bx = 6 + i * 3;
        paintZoneRect(s, bx, 31, bx + 1, 32, 'I'); // 2x2 I blocks
      }
      for (let i = 0; i < 4; i++) {
        const bx = 26 + i * 3;
        paintZoneRect(s, bx, 31, bx + 1, 31, 'I'); // 2x1 I blocks
      }
      for (let i = 0; i < 4; i++) {
        paintZoneRect(s, 6 + i * 2, 29, 6 + i * 2, 29, 'I'); // 1x1 I lots
      }

      // Run 25 zoning cycles
      for (let cycle = 1; cycle <= 25; cycle++) {
        s.tick = cycle * 48;
        tickZoning(s);
      }
      return s.cityBuildings.map((b) => ({
        buildingId: b.buildingId,
        originX: b.originX,
        originY: b.originY,
        rot: b.rot,
      }));
    };

    const runA = runZoningSimulation();
    const runB = runZoningSimulation();

    // 100% deterministic across independent runs
    expect(runA).toEqual(runB);

    const spawned = new Set(runA.map((b) => b.buildingId));
    // Diverse residential types spawned
    const newResSpawned = ['suburban_villa', 'duplex_homes', 'courtyard_apts', 'penthouse_condo']
      .filter((id) => spawned.has(id));
    expect(newResSpawned.length).toBeGreaterThanOrEqual(2);

    // Diverse industrial/agriculture types spawned
    const newIndSpawned = ['auto_workshop', 'greenhouse_farm', 'food_plant', 'electronics_fab']
      .filter((id) => spawned.has(id));
    expect(newIndSpawned.length).toBeGreaterThanOrEqual(3);

    // Commercial diversity includes bakery_cafe or corner_shop
    expect(spawned.has('bakery_cafe') || spawned.has('corner_shop')).toBe(true);
  });
});

/**
 * Wave 3 Track B: Municipal Solid Waste & Recycling Loop tests.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import {
  wasteEnabled,
  tickWasteNetwork,
  wasteStatus,
  RESIDENTIAL_WASTE_PER_POP,
  RESIDENTIAL_WASTE_DEFAULT_POP,
  COMMERCIAL_INDUSTRIAL_WASTE_PER_JOB,
  RECYCLING_CENTER_CAPACITY,
  RECYCLING_SCRAP_RECOVERY_RATE,
} from '../js/simulation/wasteNetwork.js';
import {
  updateCitizenNeeds,
  creditShop,
  cityNeedsScore,
  townNeedsScore,
  happinessProductivityFactor,
  WASTE_PENALTY_MAX,
  WASTE_PENALTY_THRESHOLD,
} from '../js/simulation/citizenNeeds.js';
import { computeCityHappiness } from '../js/simulation/cityServices.js';
import { serializeState, parseState } from '../js/simulation/save.js';

function makeRoadGame(seed = 42) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
  return g;
}

describe('Wave 3 Track B: wasteEnabled & Classic Mode no-op', () => {
  test('wasteEnabled is true when republicMode or wasteManagement is true, false otherwise', () => {
    const g = makeRoadGame(1);
    expect(wasteEnabled(null)).toBe(false);
    expect(wasteEnabled(g.state)).toBe(false);

    setSetting(g.state, 'wasteManagement', true);
    expect(wasteEnabled(g.state)).toBe(true);

    setSetting(g.state, 'wasteManagement', false);
    expect(wasteEnabled(g.state)).toBe(false);

    setSetting(g.state, 'republicMode', true);
    expect(wasteEnabled(g.state)).toBe(true);
  });

  test('Classic Mode tickWasteNetwork is a pure no-op and wasteStatus never mutates state', () => {
    const g = makeRoadGame(2);
    const res = placeCityBuilding(g.state, g.state.company, 'midrise_apts', 14, 21, 0);
    expect(res.ok).toBe(true);

    expect(tickWasteNetwork(g.state)).toBe(null);
    expect(g.state.wasteNetwork).toBeUndefined();

    const snap = wasteStatus(g.state);
    expect(snap).toEqual({
      enabled: false,
      generated: 0,
      capacity: 0,
      processed: 0,
      uncollectedWaste: 0,
      wasteRatio: 1,
      centers: 0,
      overflow: false,
    });
    expect(g.state.wasteNetwork).toBeUndefined();

    // Stepping a Classic Mode game does not create state.wasteNetwork
    g.stepDays(2);
    expect(g.state.wasteNetwork).toBeUndefined();
  });
});

describe('Wave 3 Track B: Waste generation & recycling loop', () => {
  test('completed residential (0.08 * pop/cap/10) and industrial/commercial (0.15 * jobs) generate exact waste; unfinished ignored', () => {
    const g = makeRoadGame(3);
    setSetting(g.state, 'wasteManagement', true);

    g.state.cityBuildings = [
      // Residential with pop 100 -> 8.0
      { id: 1, buildingId: 'custom_res_pop', category: 'residential', stage: 3, pop: 100 },
      // Residential with capacity 50 (no pop) -> 4.0
      { id: 2, buildingId: 'custom_res_cap', category: 'residential', stage: 3, capacity: 50 },
      // Residential with neither pop nor capacity -> fallback 10 -> 0.8
      { id: 3, buildingId: 'custom_res_default', category: 'residential', stage: 3 },
      // Unfinished residential -> ignored
      { id: 4, buildingId: 'custom_res_wip', category: 'residential', stage: 1, pop: 500 },
      // Commercial with jobs 40 -> 6.0
      { id: 5, buildingId: 'custom_shop', category: 'commercial', stage: 3, jobs: 40 },
      // Industrial with jobs 200 -> 30.0
      { id: 6, buildingId: 'custom_factory', category: 'industrial', stage: 3, jobs: 200 },
      // Unfinished industrial -> ignored
      { id: 7, buildingId: 'custom_factory_wip', category: 'industrial', stage: 2, jobs: 300 },
    ];

    const expectedGen =
      RESIDENTIAL_WASTE_PER_POP * (100 + 50 + RESIDENTIAL_WASTE_DEFAULT_POP) +
      COMMERCIAL_INDUSTRIAL_WASTE_PER_JOB * (40 + 200);
    // 12.8 + 36 = 48.8
    const wn = tickWasteNetwork(g.state);
    expect(wn.generated).toBeCloseTo(expectedGen, 6);
    expect(wn.capacity).toBe(0);
    expect(wn.processed).toBe(0);
    expect(wn.uncollectedWaste).toBeCloseTo(expectedGen, 6);
    expect(wn.wasteRatio).toBe(0);
    expect(wn.centers).toBe(0);
    expect(wn.overflow).toBe(true);
    expect(g.state.wasteNetwork).toEqual(wn);
  });

  test('recycling_center processes up to 120 units/cycle scaled by staffing & power and recovers 15% steel scrap respecting storage cap', () => {
    const g = makeRoadGame(4);
    setSetting(g.state, 'republicMode', true);

    const center = {
      id: 10,
      buildingId: 'recycling_center',
      stage: 3,
      staffingRatio: 0.5,
      powerRatio: 0.5,
      storageCap: 20,
    };
    g.state.cityBuildings = [
      // Industrial generating 0.15 * 400 = 60 waste
      { id: 1, buildingId: 'heavy_ind', category: 'industrial', stage: 3, jobs: 400 },
      center,
    ];

    // Effective capacity = 120 * 0.5 * 0.5 = 30
    const wn1 = tickWasteNetwork(g.state);
    expect(wn1.generated).toBe(60);
    expect(wn1.capacity).toBe(RECYCLING_CENTER_CAPACITY * 0.25); // 30
    expect(wn1.processed).toBe(30);
    expect(wn1.uncollectedWaste).toBe(30);
    expect(wn1.wasteRatio).toBe(0.5);
    expect(wn1.centers).toBe(1);
    expect(wn1.overflow).toBe(true);
    // Recovered steel = 30 * 0.15 = 4.5
    expect(center.storage.steel).toBeCloseTo(30 * RECYCLING_SCRAP_RECOVERY_RATE, 6);

    // Full staffing & power + garbage truck haulage -> capacity 120 >= 60 -> full coverage, steel += 60 * 0.15 = 9 (total 13.5)
    center.staffingRatio = 1;
    center.powerRatio = 1;
    g.state.technicalServices.collectedWasteCycle = 30;
    const wn2 = tickWasteNetwork(g.state);
    expect(wn2.capacity).toBe(120);
    expect(wn2.processed).toBe(60);
    expect(wn2.uncollectedWaste).toBe(0);
    expect(wn2.wasteRatio).toBe(1);
    expect(wn2.overflow).toBe(false);
    expect(center.storage.steel).toBeCloseTo(13.5, 6);

    // Run again with garbage truck haulage: 13.5 + 9 = 22.5, capped at storageCap = 20
    g.state.technicalServices.collectedWasteCycle = 30;
    tickWasteNetwork(g.state);
    expect(center.storage.steel).toBe(20);

    // Stopped center (lastRan: false) does not process waste or recover scrap
    center.storage.steel = 0;
    center.lastRan = false;
    const wnStopped = tickWasteNetwork(g.state);
    expect(wnStopped.capacity).toBe(0);
    expect(wnStopped.processed).toBe(0);
    expect(wnStopped.overflow).toBe(true);
    expect(center.storage.steel).toBe(0);
  });

  test('recycling_plant (catalog Recycling Center) also processes waste and recovers steel scrap', () => {
    const g = makeRoadGame(5);
    setSetting(g.state, 'wasteManagement', true);

    const res = placeCityBuilding(g.state, g.state.company, 'midrise_apts', 14, 21, 0);
    expect(res.ok).toBe(true); // pop 140 -> 11.2 waste
    const rc = placeCityBuilding(g.state, g.state.company, 'recycling_plant', 18, 20, 0);
    expect(rc.ok).toBe(true);

    const wn = tickWasteNetwork(g.state);
    expect(wn.centers).toBe(1);
    expect(wn.generated).toBeCloseTo(140 * 0.08, 6);
    expect(wn.capacity).toBe(120);
    expect(wn.processed).toBeCloseTo(11.2, 6);
    expect(wn.wasteRatio).toBe(1);
    expect(wn.overflow).toBe(false);
    expect(rc.building.storage.steel).toBeCloseTo(11.2 * 0.15, 3);
  });

  test('Game.stepDays runs tickWasteNetwork on supply cycles when wasteEnabled is true', () => {
    const g = makeRoadGame(6);
    setSetting(g.state, 'wasteManagement', true);
    const res = placeCityBuilding(g.state, g.state.company, 'midrise_apts', 14, 21, 0);
    expect(res.ok).toBe(true);

    expect(g.state.wasteNetwork).toBeUndefined();
    g.stepDays(2);
    expect(g.state.wasteNetwork).toBeDefined();
    expect(g.state.wasteNetwork.generated).toBeCloseTo(140 * 0.08, 6);
    expect(g.state.wasteNetwork.overflow).toBe(true);

    const status = wasteStatus(g.state);
    expect(status.enabled).toBe(true);
    expect(status.generated).toBe(g.state.wasteNetwork.generated);
    expect(status.overflow).toBe(true);
  });
});

describe('Wave 3 Track B: citizenNeeds waste penalty & determinism', () => {
  test('Republic Mode applies wastePenalty = Math.round((1 - wasteRatio) * 12) to happiness, healthPenalty, and productivityFactor', () => {
    const g = makeRoadGame(7);
    setSetting(g.state, 'republicMode', true);
    setSetting(g.state, 'citizenNeeds', true);
    setSetting(g.state, 'physicalResources', true);
    g.state.date.month = 6; // July (non-winter, isolates waste penalty)

    const res = placeCityBuilding(g.state, g.state.company, 'midrise_apts', 14, 21, 0);
    expect(res.ok).toBe(true);
    const shop = placeCityBuilding(g.state, g.state.company, 'corner_shop', 17, 21, 0);
    expect(shop.ok).toBe(true);
    creditShop(g.state, shop.building, 'packaged_food', 100);
    creditShop(g.state, shop.building, 'consumer_goods', 100);

    // 1a) Small starter waste (<= WASTE_PENALTY_THRESHOLD = 25) does not trigger wastePenalty
    tickWasteNetwork(g.state);
    expect(g.state.wasteNetwork.generated).toBeLessThanOrEqual(WASTE_PENALTY_THRESHOLD);
    expect(updateCitizenNeeds(g.state).wastePenalty).toBe(0);

    // 1b) Above WASTE_PENALTY_THRESHOLD with no recycling centers -> wasteRatio = 0 -> wastePenalty = 12
    res.building.pop = 300;
    tickWasteNetwork(g.state);
    expect(g.state.wasteNetwork.generated).toBeGreaterThan(WASTE_PENALTY_THRESHOLD);
    expect(g.state.wasteNetwork.wasteRatio).toBe(0);

    const overflowRec = updateCitizenNeeds(g.state);
    expect(overflowRec.wasteRatio).toBe(0);
    expect(overflowRec.wastePenalty).toBe(WASTE_PENALTY_MAX); // 12
    expect(overflowRec.healthPenalty).toBe(12);
    expect(cityNeedsScore(g.state)).toBe(88);
    expect(overflowRec.productivityFactor).toBeCloseTo(happinessProductivityFactor(88), 6);
    const overflowHappiness = computeCityHappiness(g.state, { force: true });

    // 2) Partial recycling coverage -> wasteRatio = 0.5 -> wastePenalty = 6
    g.state.wasteNetwork = {
      generated: 100,
      capacity: 50,
      processed: 50,
      uncollectedWaste: 50,
      wasteRatio: 0.5,
      centers: 1,
      overflow: true,
    };
    const partialRec = updateCitizenNeeds(g.state);
    expect(partialRec.wasteRatio).toBe(0.5);
    expect(partialRec.wastePenalty).toBe(6);
    expect(partialRec.healthPenalty).toBe(6);
    expect(cityNeedsScore(g.state)).toBe(94);

    // 3) Full recycling coverage (with garbage truck haulage in Republic Mode) -> wasteRatio = 1 -> wastePenalty = 0
    g.state.cityBuildings.push({
      id: 900,
      buildingId: 'recycling_center',
      stage: 3,
      staffingRatio: 1,
      powerRatio: 1,
    });
    g.state.technicalServices.collectedWasteCycle = 60;
    tickWasteNetwork(g.state);
    expect(g.state.wasteNetwork.wasteRatio).toBe(1);

    const cleanRec = updateCitizenNeeds(g.state);
    expect(cleanRec.wasteRatio).toBe(1);
    expect(cleanRec.wastePenalty).toBe(0);
    expect(cleanRec.healthPenalty).toBe(0);
    expect(cityNeedsScore(g.state)).toBe(100);
    expect(cleanRec.productivityFactor).toBeCloseTo(1.0, 6);
    const cleanHappiness = computeCityHappiness(g.state, { force: true });
    expect(cleanHappiness.overall).toBeGreaterThan(overflowHappiness.overall);
  });

  test('townNeedsScore applies wastePenalty under republicMode and ignores it outside republicMode', () => {
    const g = makeRoadGame(8);
    g.state.map.tiles[21 * g.state.map.width + 15].building = { type: 'house', level: 2, variant: 0, townId: 1 };
    g.state.towns = [{ id: 1, name: 'WasteTown', x: 15, y: 21, population: 300, houses: [{ x: 15, y: 21 }] }];
    setSetting(g.state, 'citizenNeeds', true);
    setSetting(g.state, 'physicalResources', true);
    setSetting(g.state, 'republicMode', false);
    setSetting(g.state, 'wasteManagement', true);
    g.state.date.month = 6;

    const res = placeCityBuilding(g.state, g.state.company, 'midrise_apts', 12, 21, 0);
    expect(res.ok).toBe(true);
    res.building.pop = 300;
    const shop = placeCityBuilding(g.state, g.state.company, 'corner_shop', 17, 21, 0);
    expect(shop.ok).toBe(true);
    creditShop(g.state, shop.building, 'packaged_food', 100);
    creditShop(g.state, shop.building, 'consumer_goods', 100);

    tickWasteNetwork(g.state);
    expect(g.state.wasteNetwork.generated).toBeGreaterThan(WASTE_PENALTY_THRESHOLD);
    expect(g.state.wasteNetwork.wasteRatio).toBe(0);

    // Outside republicMode: citizenNeeds does not expose wastePenalty
    const nonRepRec = updateCitizenNeeds(g.state);
    expect('wasteRatio' in nonRepRec).toBe(false);
    expect('wastePenalty' in nonRepRec).toBe(false);
    expect(townNeedsScore(g.state, 1)).toBe(100);

    // Under republicMode: wastePenalty applies to townNeedsScore
    setSetting(g.state, 'republicMode', true);
    const repRec = updateCitizenNeeds(g.state);
    expect(repRec.wastePenalty).toBe(12);
    expect(townNeedsScore(g.state, 1)).toBe(88);
  });

  test('determinism and save/load JSON round-trip preserve state.wasteNetwork', () => {
    const run = () => {
      const g = makeRoadGame(99);
      for (const [k, v] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, v);
      g.state.cityBuildings = [
        { id: 2, buildingId: 'res_a', category: 'residential', stage: 3, pop: 200 },
        { id: 1, buildingId: 'ind_a', category: 'industrial', stage: 3, jobs: 100 },
        { id: 3, buildingId: 'recycling_center', stage: 3, staffingRatio: 0.75, powerRatio: 1 },
      ];
      tickWasteNetwork(g.state);
      return g.state;
    };
    const s1 = run();
    const s2 = run();
    expect(s1.wasteNetwork).toEqual(s2.wasteNetwork);

    const restored = parseState(serializeState(s1));
    expect(restored.wasteNetwork).toEqual(s1.wasteNetwork);
  });
});

/**
 * Gameplay Track B tests:
 *   - Automatic Construction Logistics & Era-Scaled Freight Convoy Bridge
 *     (`js/simulation/nationLogistics.js`)
 */
import { describe, test, expect } from 'bun:test';
import {
  ERA_CONVOY_SPECS,
  getEraConvoySpec,
  initNationLogistics,
  planConstructionDeliveries,
  tickNationLogisticsDaily,
  getLogisticsSummary,
} from '../js/simulation/nationLogistics.js';
import {
  initNationConstruction,
  startNationConstruction,
  tickNationConstructionDaily,
} from '../js/simulation/nationConstruction.js';
import { initNationProgress } from '../js/simulation/nationProgress.js';

/** Build a small deterministic land map for logistics tests. */
function makeTestMap(width = 24, height = 24) {
  const tiles = new Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      tiles[y * width + x] = {
        terrain: x === 0 ? 'water' : 'grass',
        height: x === 0 ? 0 : 1,
        deposit: null,
        building: null,
      };
    }
  }
  return { width, height, tiles };
}

/** Build a fresh Nation Mode state with construction & logistics initialized. */
function makeNationState(era = 'stone_age', map = makeTestMap()) {
  const state = { map };
  initNationProgress(state);
  state.nation.era = era;
  initNationConstruction(state);
  initNationLogistics(state);
  return state;
}

describe('ERA_CONVOY_SPECS & getEraConvoySpec', () => {
  test('maps all 11 era IDs and monotonically scales vehicle, capacity, and speed from Stone Age to Modern Age', () => {
    const requiredEraIds = [
      'stone',
      'stone_age',
      'bronze_iron',
      'medieval_steam',
      'coal_steam',
      'industrial',
      'electrical_oil',
      'oil_electric',
      'modern',
      'modern_industrial',
      'information_age',
    ];
    for (const eraId of requiredEraIds) {
      expect(ERA_CONVOY_SPECS[eraId]).toBeDefined();
      expect(typeof ERA_CONVOY_SPECS[eraId].vehicleId).toBe('string');
      expect(ERA_CONVOY_SPECS[eraId].capacity).toBeGreaterThan(0);
      expect(ERA_CONVOY_SPECS[eraId].tilesPerDay).toBeGreaterThan(0);
    }

    const progression = [
      { era: 'stone_age', vehicleId: 'hand_cart', capacity: 4, tilesPerDay: 6 },
      { era: 'bronze_iron', vehicleId: 'ox_wagon', capacity: 10, tilesPerDay: 8 },
      { era: 'coal_steam', vehicleId: 'steam_traction', capacity: 20, tilesPerDay: 12 },
      { era: 'industrial', vehicleId: 'coal_lorry', capacity: 32, tilesPerDay: 18 },
      { era: 'oil_electric', vehicleId: 'dump_truck', capacity: 48, tilesPerDay: 26 },
      { era: 'modern_industrial', vehicleId: 'electric_freight', capacity: 80, tilesPerDay: 40 },
    ];

    let prevCap = 0;
    let prevSpeed = 0;
    for (const step of progression) {
      const state = makeNationState(step.era);
      const spec = getEraConvoySpec(state);
      expect(spec.vehicleId).toBe(step.vehicleId);
      expect(spec.capacity).toBe(step.capacity);
      expect(spec.tilesPerDay).toBe(step.tilesPerDay);
      expect(spec.capacity).toBeGreaterThan(prevCap);
      expect(spec.tilesPerDay).toBeGreaterThan(prevSpeed);
      prevCap = spec.capacity;
      prevSpeed = spec.tilesPerDay;
    }

    // Aliases resolve cleanly too
    expect(getEraConvoySpec({ nation: { era: 'stone' } }).vehicleId).toBe('hand_cart');
    expect(getEraConvoySpec({ nation: { era: 'medieval_steam' } }).vehicleId).toBe('steam_traction');
    expect(getEraConvoySpec({ nation: { era: 'electrical_oil' } }).vehicleId).toBe('dump_truck');
    expect(getEraConvoySpec({ nation: { era: 'modern' } }).vehicleId).toBe('electric_freight');
    expect(getEraConvoySpec({ nation: { era: 'information_age' } }).vehicleId).toBe('electric_freight');

    // Missing/unknown state defaults safely to Stone Age hand_cart
    expect(getEraConvoySpec(null).vehicleId).toBe('hand_cart');
    expect(getEraConvoySpec({}).vehicleId).toBe('hand_cart');
  });
});

describe('initNationLogistics idempotency', () => {
  test('initializes nationConvoys and nextNationConvoyId without overwriting existing entries', () => {
    const state = {};
    initNationLogistics(state);
    expect(state.nationConvoys).toEqual([]);
    expect(state.nextNationConvoyId).toBe(1);

    state.nationConvoys.push({ id: 'nc_1', siteId: 'nb_1', resourceId: 'timber', qty: 4, daysRemaining: 2 });
    state.nextNationConvoyId = 5;

    initNationLogistics(state);
    expect(state.nationConvoys.length).toBe(1);
    expect(state.nextNationConvoyId).toBe(5);
  });
});

describe('planConstructionDeliveries', () => {
  test('generates deterministic delivery legs for unmet site materials and uses extractor locations via kernel', () => {
    const state = makeNationState('stone_age');
    // Start mudbrick_huts at (12, 6) requiring { timber: 6, clay: 8 } without pulling from stockpile
    const startRes = startNationConstruction(state, 'mudbrick_huts', 12, 6, {
      pullFromStockpile: false,
    });
    expect(startRes.ok).toBe(true);
    const site = startRes.site;

    // Without buildings, distance is Manhattan from central hub (0, 0) = 18
    const planNoBuildings = planConstructionDeliveries(state);
    expect(planNoBuildings.length).toBe(2);

    const timberLeg = planNoBuildings.find((p) => p.resourceId === 'timber');
    const clayLeg = planNoBuildings.find((p) => p.resourceId === 'clay');
    expect(timberLeg).toEqual({
      siteId: site.id,
      buildingId: 'mudbrick_huts',
      resourceId: 'timber',
      qty: 4, // Stone Age hand_cart capacity = 4
      distance: 18,
      travelDays: 3, // ceil(18 / 6) = 3
      vehicleId: 'hand_cart',
    });
    expect(clayLeg).toEqual({
      siteId: site.id,
      buildingId: 'mudbrick_huts',
      resourceId: 'clay',
      qty: 4,
      distance: 18,
      travelDays: 3,
      vehicleId: 'hand_cart',
    });

    // Planning is read-only: stockpile unchanged
    expect(state.nationStockpile.timber).toBe(30);
    expect(state.nationStockpile.clay).toBe(15);

    // Add a completed timber_camp nearby at (10, 6) -> distance for timber drops to 2 (1 day)
    state.nationBuildings.push({
      id: 'nb_ext_1',
      buildingId: 'timber_camp',
      x: 10,
      y: 6,
      stage: 3,
    });

    const planWithExtractor = planConstructionDeliveries(state);
    const nearTimberLeg = planWithExtractor.find((p) => p.resourceId === 'timber');
    expect(nearTimberLeg.distance).toBe(2);
    expect(nearTimberLeg.travelDays).toBe(1);
    expect(nearTimberLeg.qty).toBe(4);
  });

  test('never double-books quantities already in-transit in state.nationConvoys', () => {
    const state = makeNationState('stone_age');
    const { site } = startNationConstruction(state, 'mudbrick_huts', 6, 4, {
      pullFromStockpile: false,
    });
    // Site needs timber: 6, clay: 8

    // Put 4 timber and 8 clay already in-transit
    state.nationConvoys.push(
      {
        id: 'nc_1',
        siteId: site.id,
        buildingId: site.buildingId,
        resourceId: 'timber',
        qty: 4,
        distance: 10,
        travelDays: 2,
        daysRemaining: 2,
        vehicleId: 'hand_cart',
      },
      {
        id: 'nc_2',
        siteId: site.id,
        buildingId: site.buildingId,
        resourceId: 'clay',
        qty: 8,
        distance: 10,
        travelDays: 2,
        daysRemaining: 1,
        vehicleId: 'hand_cart',
      },
    );

    const plan = planConstructionDeliveries(state);
    // Clay is 100% covered in-transit (0 legs); timber has only 2 remaining unmet
    expect(plan.length).toBe(1);
    expect(plan[0].resourceId).toBe('timber');
    expect(plan[0].qty).toBe(2);

    // Add the remaining 2 timber in-transit -> nothing left to plan
    state.nationConvoys.push({
      id: 'nc_3',
      siteId: site.id,
      buildingId: site.buildingId,
      resourceId: 'timber',
      qty: 2,
      distance: 10,
      travelDays: 2,
      daysRemaining: 2,
      vehicleId: 'hand_cart',
    });

    expect(planConstructionDeliveries(state)).toEqual([]);
  });
});

describe('tickNationLogisticsDaily end-to-end multi-day loop', () => {
  test('dispatches convoys, deducts from stockpile, and physically delivers materials over multiple days', () => {
    const state = makeNationState('stone_age');
    const initialTimber = state.nationStockpile.timber; // 30
    const initialClay = state.nationStockpile.clay; // 15

    // Start mudbrick_huts at (12, 6): required { timber: 6, clay: 8 }, distance 18, travelDays 3
    const { ok, site } = startNationConstruction(state, 'mudbrick_huts', 12, 6, {
      pullFromStockpile: false,
    });
    expect(ok).toBe(true);
    expect(site.delivered).toEqual({ timber: 0, clay: 0 });

    // Day 1: dispatches wave 1 (timber: 4, clay: 4) with travelDays = 3
    const day1 = tickNationLogisticsDaily(state);
    expect(day1.delivered.length).toBe(0);
    expect(day1.dispatched.length).toBe(2);
    expect(day1.activeConvoys).toBe(2);
    expect(state.nationStockpile.timber).toBe(initialTimber - 4);
    expect(state.nationStockpile.clay).toBe(initialClay - 4);
    expect(site.delivered).toEqual({ timber: 0, clay: 0 });

    // Day 2: wave 1 advances (daysRemaining -> 2); wave 2 dispatches remaining (timber: 2, clay: 4)
    const day2 = tickNationLogisticsDaily(state);
    expect(day2.delivered.length).toBe(0);
    expect(day2.dispatched.length).toBe(2);
    expect(day2.activeConvoys).toBe(4);
    expect(state.nationStockpile.timber).toBe(initialTimber - 6);
    expect(state.nationStockpile.clay).toBe(initialClay - 8);

    // Day 3: all required materials are already in-transit -> 0 new dispatches, still in transit
    const day3 = tickNationLogisticsDaily(state);
    expect(day3.delivered.length).toBe(0);
    expect(day3.dispatched.length).toBe(0);
    expect(day3.activeConvoys).toBe(4);

    // Day 4: wave 1 arrives and physically delivers timber: 4, clay: 4 via deliverMaterialsToSite
    const day4 = tickNationLogisticsDaily(state);
    expect(day4.delivered.length).toBe(2);
    expect(day4.dispatched.length).toBe(0);
    expect(day4.activeConvoys).toBe(2);
    expect(site.delivered).toEqual({ timber: 4, clay: 4 });

    // Day 5: wave 2 arrives and delivers remaining timber: 2, clay: 4 -> site 100% supplied
    const day5 = tickNationLogisticsDaily(state);
    expect(day5.delivered.length).toBe(2);
    expect(day5.dispatched.length).toBe(0);
    expect(day5.activeConvoys).toBe(0);
    expect(site.delivered).toEqual({ timber: 6, clay: 8 });

    // Running construction ticks (with pullFromStockpile: false) now completes the building!
    tickNationConstructionDaily(state, { pullFromStockpile: false });
    const buildDay2 = tickNationConstructionDaily(state, { pullFromStockpile: false });
    expect(buildDay2.completed.length).toBe(1);
    expect(buildDay2.completed[0].buildingId).toBe('mudbrick_huts');
  });

  test('respects opts.maxActiveConvoys concurrency cap and scales speed/capacity in Modern Age', () => {
    const stoneState = makeNationState('stone_age');
    startNationConstruction(stoneState, 'mudbrick_huts', 12, 6, { pullFromStockpile: false });
    const stoneDay1 = tickNationLogisticsDaily(stoneState, { maxActiveConvoys: 1 });
    expect(stoneDay1.dispatched.length).toBe(1);
    expect(stoneDay1.activeConvoys).toBe(1);

    // Modern Age: electric_freight (cap 80, speed 40) supplies mudbrick_huts at (12, 6) in 1 day
    const modernState = makeNationState('modern_industrial');
    const { site } = startNationConstruction(modernState, 'mudbrick_huts', 12, 6, {
      pullFromStockpile: false,
    });

    const mDay1 = tickNationLogisticsDaily(modernState);
    expect(mDay1.dispatched.length).toBe(2);
    expect(mDay1.dispatched[0].vehicleId).toBe('electric_freight');
    expect(mDay1.dispatched[0].travelDays).toBe(1);
    expect(mDay1.activeConvoys).toBe(2);

    const mDay2 = tickNationLogisticsDaily(modernState);
    expect(mDay2.delivered.length).toBe(2);
    expect(mDay2.activeConvoys).toBe(0);
    expect(site.delivered).toEqual({ timber: 6, clay: 8 });
  });
});

describe('getLogisticsSummary', () => {
  test('accurately reports activeConvoys, inTransitTons, pendingSites, convoyVehicleId, and convoyCapacity', () => {
    const state = makeNationState('bronze_iron');
    // Before any sites
    expect(getLogisticsSummary(state)).toEqual({
      activeConvoys: 0,
      inTransitTons: 0,
      pendingSites: 0,
      convoyVehicleId: 'ox_wagon',
      convoyCapacity: 10,
    });

    // Add a site at (16, 0) -> distance 16, ox_wagon speed 8 => travelDays 2, cap 10
    startNationConstruction(state, 'mudbrick_huts', 16, 0, { pullFromStockpile: false });

    const beforeTick = getLogisticsSummary(state);
    expect(beforeTick.pendingSites).toBe(1);
    expect(beforeTick.activeConvoys).toBe(0);
    expect(beforeTick.inTransitTons).toBe(0);

    // Day 1: dispatches timber (6) and clay (8) -> 2 convoys, 14 tons in transit
    tickNationLogisticsDaily(state);
    const midTransit = getLogisticsSummary(state);
    expect(midTransit).toEqual({
      activeConvoys: 2,
      inTransitTons: 14,
      pendingSites: 1,
      convoyVehicleId: 'ox_wagon',
      convoyCapacity: 10,
    });

    // Day 2 (daysRemaining -> 1) and Day 3 (arrives)
    tickNationLogisticsDaily(state);
    tickNationLogisticsDaily(state);
    const afterDelivery = getLogisticsSummary(state);
    expect(afterDelivery).toEqual({
      activeConvoys: 0,
      inTransitTons: 0,
      pendingSites: 0,
      convoyVehicleId: 'ox_wagon',
      convoyCapacity: 10,
    });
  });
});

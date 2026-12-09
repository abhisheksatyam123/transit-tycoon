/**
 * Wave 10 Track A — Republic Economy, Customs Export/Radius, Winter Heating,
 * `dryRun` & Road Spine Fixes.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting, DEFAULT_SETTINGS, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';
import { CUSTOMS_HOUSE_ID, CUSTOMS_RADIUS } from '../js/config/customsBuildings.js';
import {
  isCustomsStation,
  ensureDualBlocCustoms,
  refreshCustomsPrices,
  settleVehicleExport,
  tickCustoms,
} from '../js/simulation/customs.js';
import { unload } from '../js/simulation/orders.js';
import { HEATING_PLANT_CAPACITY, updateCitizenNeeds } from '../js/simulation/citizenNeeds.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';

describe('Wave 10 Track A: placeCityBuilding dryRun immutability', () => {
  test('placeCityBuilding(..., { dryRun: true }) prices placement without mutating state.cityBuildings, tiles, or company.money', () => {
    const g = flatGame(101);
    expect(g.buildRoad(10, 30, 20, 30).ok).toBe(true);
    const moneyBefore = g.state.company.money;
    const buildingsBefore = (g.state.cityBuildings || []).length;
    const tileBefore = g.tile(12, 31).building || null;

    const res = placeCityBuilding(g.state, g.state.company, 'warehouse', 12, 31, 0, { dryRun: true });
    expect(res.ok).toBe(true);
    expect(res.id).toBeNull();
    expect(res.building).toBeNull();
    expect(res.cost).toBeGreaterThan(0);
    expect(Array.isArray(res.tiles) && res.tiles.length > 0).toBe(true);

    // State must remain completely untouched
    expect(g.state.company.money).toBe(moneyBefore);
    expect((g.state.cityBuildings || []).length).toBe(buildingsBefore);
    for (const t of res.tiles) {
      expect(g.tile(t.x, t.y).building || null).toBe(tileBefore);
    }
  });
});

describe('Wave 10 Track A: CUSTOMS_RADIUS & domestic construction precedence', () => {
  test('CUSTOMS_RADIUS does not hijack a domestic construction drop-off 6 tiles away from border Customs', () => {
    expect(CUSTOMS_RADIUS).toBeLessThanOrEqual(4);

    const g = flatGame(102);
    for (const [k, val] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, val);
    g.state.company.money = 50000;

    // Border customs house at (1, 15) (3x2 footprint: x=1..3, y=15..16)
    g.state.cityBuildings = [
      { id: 1, buildingId: CUSTOMS_HOUSE_ID, originX: 1, originY: 15, w: 3, h: 2, stage: 3, customsBloc: 'west' },
      { id: 2, buildingId: 'open_storage', originX: 8, originY: 15, stage: 3, storage: {} },
    ];

    // Domestic construction drop-off 6 tiles away from customs origin: (7, 15)
    const domesticSt = {
      id: 701,
      name: 'Domestic Construction Drop-off',
      x: 7,
      y: 15,
      tiles: [{ x: 7, y: 15, kind: 'truck' }],
      cargo: {},
      accepts: { STEL: true },
    };
    g.state.stations.push(domesticSt);

    expect(isCustomsStation(g.state, domesticSt)).toBe(false);

    const v = {
      id: 601,
      kind: 'road',
      modelId: 'trk_bulk',
      cargoId: 'STEL',
      capacity: 20,
      load: { amount: 12, fromStationId: 99, sourceX: 20, sourceY: 20, sinceTick: 0 },
      orders: [{ stationId: domesticSt.id, full: false }],
      orderIndex: 0,
      profitThisYear: 0,
      age: 0,
    };
    const ctx = { state: g.state, emit() {} };
    unload(ctx, v, domesticSt);

    // Must deliver domestically to warehouse, NOT export via customs
    expect(v.load.amount).toBe(0);
    expect(g.state.customs).toBeUndefined();
    expect(g.state.cityBuildings[1].storage.steel).toBe(12);
  });

  test('non-adjacent domestic consumer station inside CUSTOMS_RADIUS delivers domestically instead of re-exporting', () => {
    const g = flatGame(103);
    for (const [k, val] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, val);
    g.state.company.money = 50000;

    // Customs house at (1, 15) (3x2 footprint x=1..3, y=15..16)
    // Station at (5, 15) is distance 4 from origin (inside CUSTOMS_RADIUS=4) but distance 2 from footprint edge (not adjacent)
    g.state.cityBuildings = [
      { id: 1, buildingId: CUSTOMS_HOUSE_ID, originX: 1, originY: 15, w: 3, h: 2, stage: 3, customsBloc: 'west' },
      { id: 2, buildingId: 'open_storage', originX: 6, originY: 15, stage: 3, storage: {} },
    ];
    const edgeSt = {
      id: 702,
      name: 'Near-Border Domestic Drop-off',
      x: 5,
      y: 15,
      tiles: [{ x: 5, y: 15, kind: 'truck' }],
      cargo: {},
      accepts: { STEL: true },
    };
    g.state.stations.push(edgeSt);

    const v = {
      id: 602,
      kind: 'road',
      modelId: 'trk_bulk',
      cargoId: 'STEL',
      capacity: 20,
      load: { amount: 10, fromStationId: 99, sourceX: 20, sourceY: 20, sinceTick: 0 },
      orders: [{ stationId: edgeSt.id, full: false }],
      orderIndex: 0,
      profitThisYear: 0,
      age: 0,
    };
    const ctx = { state: g.state, emit() {} };
    const pay = unload(ctx, v, edgeSt);

    expect(pay).toBe(0); // Domestic delivery in Republic Mode prints no external cash
    expect(v.load.amount).toBe(0);
    expect(g.state.customs).toBeUndefined();
    expect(g.state.cityBuildings[1].storage.steel).toBe(10);
  });
});

describe('Wave 10 Track A: Western Bloc Customs vehicle profit & hard-currency insolvency protection', () => {
  test('Western Customs export credits v.profitThisYear (> 0) and emits income event', () => {
    const g = flatGame(104);
    for (const [k, val] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, val);
    g.state.company.money = 10000;

    const { west } = ensureDualBlocCustoms(g.state);
    const westSt = {
      id: 810,
      name: 'West Border Terminal',
      x: Math.min(g.state.map.width - 1, west.originX + 3),
      y: west.originY,
      tiles: [{ x: Math.min(g.state.map.width - 1, west.originX + 3), y: west.originY, kind: 'rail' }],
      cargo: {},
      accepts: {},
    };
    g.state.stations.push(westSt);

    const prices = refreshCustomsPrices(g.state);
    const expectedHard = prices.export.steel * 15;

    const v = {
      id: 610,
      kind: 'train',
      modelId: 'eng_puffer',
      cargoId: 'STEL',
      capacity: 20,
      load: { amount: 15, fromStationId: 12, sourceX: 20, sourceY: 20, sinceTick: 0 },
      orders: [{ stationId: westSt.id, full: false }],
      orderIndex: 0,
      profitThisYear: 0,
      age: 0,
    };
    const events = [];
    const ctx = { state: g.state, emit(ev, payload) { events.push({ ev, payload }); } };

    const pay = unload(ctx, v, westSt);
    expect(pay).toBe(expectedHard);
    expect(v.profitThisYear).toBe(expectedHard);
    expect(v.profitThisYear).toBeGreaterThan(0);
    expect(g.state.customs.hardCurrency).toBe(expectedHard);
    expect(events.some((e) => e.ev === 'income' && e.payload.amount === expectedHard && e.payload.units === 15)).toBe(true);
  });

  test('Republic Mode enforces strict Ruble/Dollar non-convertibility (no silent hardCurrency spillover)', () => {
    const g = flatGame(105);
    for (const [k, val] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, val);
    g.state.company.money = -500;

    const { west } = ensureDualBlocCustoms(g.state);
    const westSt = {
      id: 811,
      name: 'West Border Terminal',
      x: Math.min(g.state.map.width - 1, west.originX + 3),
      y: west.originY,
      tiles: [{ x: Math.min(g.state.map.width - 1, west.originX + 3), y: west.originY, kind: 'rail' }],
      cargo: {},
      accepts: {},
    };
    g.state.stations.push(westSt);

    const exp = settleVehicleExport(g.state, 'STEL', 20, westSt);
    expect(exp.ok).toBe(true);
    expect(exp.hard).toBeGreaterThan(500);
    // Under Wave 17 strict dual-currency non-convertibility, hardCurrency stays strictly separate
    expect(g.state.company.money).toBe(-500);
    expect(g.state.customs.hardCurrency).toBe(exp.hard);

    g.state.date.month += 1;
    tickCustoms(g.state);
    expect(g.state.company.money).toBe(-500);
    expect(g.state.customs.hardCurrency).toBe(exp.hard);
  });
});

describe('Wave 10 Track A: Winter heating demand scoped to Republic residential buildings', () => {
  test('heatingRatio === 1.0 with 1 coal_power_plant even on a map with 6,000+ background town population', () => {
    expect(HEATING_PLANT_CAPACITY).toBe(1500);

    const state = {
      settings: { republicMode: true, citizenNeeds: true, physicalResources: true },
      date: { year: 1960, month: 0 }, // January (winter)
      towns: [
        { id: 1, x: 5, y: 5, population: 3500 },
        { id: 2, x: 40, y: 40, population: 3435 }, // 6,935 total background town residents
      ],
      cityBuildings: [
        { id: 10, buildingId: 'coal_power_plant', originX: 15, originY: 15, stage: 3, staffingRatio: 1, lastRan: true },
      ],
    };

    // Case 1: 0 Republic residential cityBuildings -> fallback floor 1500 -> 1 coal_power_plant gives 1.0
    const recStarter = updateCitizenNeeds(state);
    expect(recStarter.winter).toBe(true);
    expect(recStarter.heatingRatio).toBe(1);
    expect(recStarter.winterColdPenalty).toBe(0);

    // Case 2: 1,200 Republic residential cityBuildings pop + 6,935 town pop -> still 1.0
    state.cityBuildings.push({
      id: 11,
      buildingId: 'starter_res',
      category: 'residential',
      originX: 12,
      originY: 12,
      stage: 3,
      pop: 1200,
    });
    const recSmallRep = updateCitizenNeeds(state);
    expect(recSmallRep.heatingRatio).toBe(1);

    // Case 3: 3,000 Republic residential cityBuildings pop with 1 coal_power_plant -> 0.5
    state.cityBuildings.push({
      id: 12,
      buildingId: 'starter_res',
      category: 'residential',
      originX: 12,
      originY: 14,
      stage: 3,
      pop: 1800,
    });
    const recLargeRep = updateCitizenNeeds(state);
    expect(recLargeRep.heatingRatio).toBe(0.5);
  });
});

describe('Wave 10 Track A: Republic road spine drive-through setting', () => {
  test('REPUBLIC_MODE_SETTINGS enables roadvehDriveThrough while DEFAULT_SETTINGS stays false', () => {
    expect(REPUBLIC_MODE_SETTINGS.roadvehDriveThrough).toBe(true);
    expect(DEFAULT_SETTINGS.roadvehDriveThrough).toBe(false);
  });
});

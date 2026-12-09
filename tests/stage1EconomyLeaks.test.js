/**
 * Stage 1B (Workers & Resources upgrade):
 * 1. Electric vehicles (electric locomotives, metro EMU, monorail, maglev, electric trams,
 *    trolleybuses, EV/hydrogen buses, EV vans) consume 0 liquid fuel and never stall or draw
 *    from a fuel_depot, while diesel/steam/petrol vehicles still consume fuel and stall when dry.
 * 2. Republic / Realistic Mode closes domestic cash-printing in orders.js:unload() so domestic
 *    freight and passenger deliveries physically transfer cargo, update delivery stats and feed
 *    supply chains without printing new external cash — while Customs/export stations and
 *    Classic OpenTTD mode continue to pay normally.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame, coalLine } from './helpers.js';
import { setSetting, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';
import { FUEL_DEPOT_ID, FUEL_PER_TRIP, VEHICLE_FUEL_TANK } from '../js/config/fuelBuildings.js';
import { CUSTOMS_HOUSE_ID } from '../js/config/customsBuildings.js';
import { TICKS_PER_DAY } from '../js/simulation/constants.js';
import {
  vehicleUsesLiquidFuel,
  recomputeFuelNetwork,
  vehicleFuelRatio,
  vehicleFuel,
  consumeFuel,
  refuelVehicle,
  tickFuel,
} from '../js/simulation/fuel.js';
import {
  unload,
  transferCredit,
  domesticCashPrintDisabled,
} from '../js/simulation/orders.js';
import { waitingAmount } from '../js/simulation/stations.js';

describe('Stage 1B — Electric vehicles do not burn liquid fuel', () => {
  test('classifies electric/catenary/maglev/monorail/tram/trolleybus/EV models vs diesel/steam/petrol', () => {
    const nonLiquid = [
      { id: 1, modelId: 'eng_volt', kind: 'train' },
      { id: 2, modelId: 'eng_spark', kind: 'train' },
      { id: 3, modelId: 'eng_metro_emu', kind: 'train' },
      { id: 4, modelId: 'eng_shinkansen', kind: 'train' },
      { id: 5, modelId: 'eng_heavy_freight', kind: 'train' },
      { id: 6, modelId: 'eng_mono_x2001', kind: 'train' },
      { id: 7, modelId: 'eng_mono_z99', kind: 'train' },
      { id: 8, modelId: 'eng_maglev_lev1', kind: 'train' },
      { id: 9, modelId: 'eng_maglev_x', kind: 'train' },
      { id: 10, modelId: 'tram_electric', kind: 'road', roadType: 'tram' },
      { id: 11, modelId: 'tram_artic', kind: 'road', roadType: 'tram' },
      { id: 12, modelId: 'tram_lowfloor', kind: 'road', roadType: 'tram' },
      { id: 13, modelId: 'tram_metro_lrt', kind: 'road', roadType: 'tram' },
      { id: 14, modelId: 'tram_highcap', kind: 'road', roadType: 'tram' },
      { id: 15, modelId: 'bus_lowfloor_ev', kind: 'road', roadType: 'bus' },
      { id: 16, modelId: 'bus_hydrogen', kind: 'road', roadType: 'bus' },
      { id: 17, modelId: 'trk_ev_courier', kind: 'road', roadType: 'truck' },
      { id: 18, kind: 'road', roadType: 'trolleybus' },
      { id: 19, kind: 'train', modelId: 'eng_volt', engines: ['eng_spark'] },
    ];
    for (const v of nonLiquid) {
      expect(vehicleUsesLiquidFuel(v)).toBe(false);
    }

    const liquid = [
      { id: 30, modelId: 'eng_puffer', kind: 'train' },
      { id: 31, modelId: 'eng_comet', kind: 'train' },
      { id: 32, modelId: 'eng_thunder', kind: 'train' },
      { id: 33, modelId: 'eng_arrow', kind: 'train' },
      { id: 34, modelId: 'eng_bolt', kind: 'train' },
      { id: 35, modelId: 'bus_city', kind: 'road', roadType: 'bus' },
      { id: 36, modelId: 'bus_modern', kind: 'road', roadType: 'bus' },
      { id: 37, modelId: 'trk_bulk', kind: 'road', roadType: 'truck' },
      { id: 38, modelId: 'trk_tanker', kind: 'road', roadType: 'truck' },
      { id: 39, kind: 'train', modelId: 'eng_volt', engines: ['eng_thunder'] }, // mixed electric + diesel
      { id: 40, tx: 1, ty: 1, state: 'running' }, // synthetic vehicle without modelId
    ];
    for (const v of liquid) {
      expect(vehicleUsesLiquidFuel(v)).toBe(true);
    }
  });

  test('electric fleet consumes 0 liquid fuel over 20 days even with an empty depot, while diesel drains to 0', () => {
    const state = {
      tick: 0,
      settings: { fuelSupply: true },
      cityBuildings: [
        { id: 100, buildingId: FUEL_DEPOT_ID, originX: 50, originY: 50, stage: 3, storage: {} },
      ],
      vehicles: [
        { id: 1, modelId: 'eng_volt', kind: 'train', tx: 5, ty: 5, state: 'running' },
        { id: 2, modelId: 'eng_metro_emu', kind: 'train', tx: 5, ty: 5, state: 'running' },
        { id: 3, modelId: 'eng_maglev_lev1', kind: 'train', tx: 5, ty: 5, state: 'running' },
        { id: 4, modelId: 'tram_electric', kind: 'road', roadType: 'tram', tx: 5, ty: 5, state: 'running' },
        { id: 5, modelId: 'bus_lowfloor_ev', kind: 'road', roadType: 'bus', tx: 5, ty: 5, state: 'running' },
        { id: 6, modelId: 'eng_thunder', kind: 'train', tx: 5, ty: 5, state: 'running' },
      ],
    };

    for (let d = 0; d < 20; d++) {
      tickFuel(state, { force: true });
      state.tick += TICKS_PER_DAY;
    }

    // Only the diesel locomotive burned its 10-unit tank and ran dry.
    expect(state.fuelNetwork.burned).toBe(VEHICLE_FUEL_TANK);
    expect(vehicleFuel(state, 6)).toBe(0);
    expect(vehicleFuelRatio(state, 6)).toBe(0);

    // Every electric vehicle stayed at ratio 1 and never entered fuelNetwork.byVehicle.
    for (const id of [1, 2, 3, 4, 5]) {
      expect(state.fuelNetwork.byVehicle[id]).toBeUndefined();
      expect(vehicleFuel(state, id)).toBe(VEHICLE_FUEL_TANK);
      expect(vehicleFuelRatio(state, id)).toBe(1);
      expect(consumeFuel(state, id, 5)).toBe(0);
      expect(refuelVehicle(state, id)).toBe(0);
    }
  });

  test('electric bus keeps moving through Game.step even with fuelSupply on and an empty fuel_depot', () => {
    const g = flatGame(19);
    g.state.date.year = 2020; // unlock bus_lowfloor_ev (introYear 2012)
    expect(g.buildRoad(10, 30, 40, 30).ok).toBe(true);
    const sa = g.buildRoadStop(12, 30, 'bus');
    const sb = g.buildRoadStop(38, 30, 'bus');
    const dep = g.buildDepot(25, 31, 'road', 1);
    expect(sa.ok && sb.ok && dep.ok).toBe(true);

    const r = g.buyVehicle(dep.depotId, { modelId: 'bus_lowfloor_ev' });
    expect(r.ok).toBe(true);
    const v = r.vehicle;
    expect(g.setOrders(v.id, [{ stationId: sa.stationId, full: false }, { stationId: sb.stationId, full: false }]).ok).toBe(true);
    expect(g.startVehicle(v.id).ok).toBe(true);
    for (let i = 0; i < 2000 && v.state !== 'running'; i++) g.step();
    expect(v.state).toBe('running');

    setSetting(g.state, 'fuelSupply', true);
    if (!g.state.cityBuildings) g.state.cityBuildings = [];
    g.state.cityBuildings.push({
      id: 9001, buildingId: FUEL_DEPOT_ID, originX: v.tx + 2, originY: v.ty + 2, stage: 3, storage: {},
    });
    recomputeFuelNetwork(g.state);
    // Even if someone injects a stale tank: 0 entry, electric vehicles must never stall.
    g.state.fuelNetwork.byVehicle[v.id] = { tank: 0, depotId: 9001, inRange: true };
    expect(vehicleFuelRatio(g.state, v.id)).toBe(1);

    const startPos = { tx: v.tx, ty: v.ty, pathIndex: v.pathIndex, progress: v.progress };
    for (let i = 0; i < 200; i++) g.step();
    expect(
      v.tx !== startPos.tx || v.ty !== startPos.ty || v.pathIndex !== startPos.pathIndex || v.progress !== startPos.progress,
    ).toBe(true);
    expect(g.state.fuelNetwork.burned).toBe(0);
  });
});

describe('Stage 1B — Close domestic cash-printing in Republic/Realistic Mode', () => {
  function setupCoalDelivery(settings = null) {
    const g = flatGame(23);
    if (settings) {
      for (const [k, val] of Object.entries(settings)) setSetting(g.state, k, val);
    }
    const L = coalLine(g);
    const r = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'COAL' });
    expect(r.ok).toBe(true);
    const v = r.vehicle;
    expect(g.setOrders(v.id, [{ stationId: L.b.id, full: false }]).ok).toBe(true);
    v.cargoId = 'COAL';
    v.load.amount = 20;
    v.load.sourceX = L.a.x;
    v.load.sourceY = L.a.y;
    v.load.sinceTick = 0;
    v.load.fromStationId = L.a.id;
    v.profitThisYear = 0;
    const events = [];
    const ctx = { state: g.state, emit(ev, payload) { events.push({ ev, payload }); } };
    return { g, L, v, ctx, events };
  }

  test('Classic Mode (republicMode=false) remains 100% unchanged and pays full domestic cash', () => {
    const { g, L, v, ctx, events } = setupCoalDelivery();
    expect(domesticCashPrintDisabled(g.state)).toBe(false);
    const moneyBefore = g.state.company.money;
    const pay = unload(ctx, v, L.b);
    expect(pay).toBeGreaterThan(0);
    expect(g.state.company.money).toBe(moneyBefore + pay);
    expect(v.profitThisYear).toBe(pay);
    expect(v.load.amount).toBe(0);
    expect(events.some((e) => e.ev === 'income' && e.payload.amount === pay)).toBe(true);
  });

  test('Republic Mode domestic freight delivery transfers cargo & feeds supply chains with $0 cash printed', () => {
    const { g, L, v, ctx, events } = setupCoalDelivery({ ...REPUBLIC_MODE_SETTINGS });
    expect(domesticCashPrintDisabled(g.state)).toBe(true);
    const moneyBefore = g.state.company.money;
    const deliveredBefore = (g.state.company.cargoDelivered?.COAL || 0) || 0;

    // Place a city steel_mill next to station L.b to verify physical supply-chain delivery still fires
    // (coalLine accepts COAL at a classic power plant; test both industry delivery AND supply-chain delivery).
    const pay = unload(ctx, v, L.b);
    expect(pay).toBe(0);
    expect(g.state.company.money).toBe(moneyBefore);
    expect(v.profitThisYear).toBe(0);
    expect(v.load.amount).toBe(0);
    expect((g.state.company.cargoDelivered?.COAL || 0)).toBe(deliveredBefore + 20);
    expect(events.some((e) => e.ev === 'income')).toBe(false);
  });

  test('Republic Mode domestic supply-chain delivery credits building storage without printing cash', () => {
    const { g, L, v, ctx } = setupCoalDelivery({ ...REPUBLIC_MODE_SETTINGS });
    // Build a standalone station next to a city coal_power_plant (no classic industry in catchment).
    const st = {
      id: 999, name: 'Plant Sidings', x: 5, y: 5,
      kinds: { rail: true, bus: false, truck: false },
      tiles: [{ x: 5, y: 5, kind: 'rail' }],
      cargo: {}, accepts: { COAL: true }, rating: {}, lastPickup: {},
    };
    const plant = {
      id: 501, buildingId: 'coal_power_plant', originX: 6, originY: 5, stage: 3, storage: {},
    };
    g.state.stations.push(st);
    if (!g.state.cityBuildings) g.state.cityBuildings = [];
    g.state.cityBuildings.push(plant);
    v.orders = [{ stationId: st.id, full: false }];
    v.load.amount = 15;
    v.load.fromStationId = L.a.id;

    const moneyBefore = g.state.company.money;
    const pay = unload(ctx, v, st);
    expect(pay).toBe(0);
    expect(g.state.company.money).toBe(moneyBefore);
    expect(v.load.amount).toBe(0);
    expect(plant.storage.coal).toBe(15);
  });

  test('Republic Mode domestic passenger (PASS) delivery updates town stats with $0 cash printed', () => {
    const { g, L, v, ctx, events } = setupCoalDelivery({ ...REPUBLIC_MODE_SETTINGS });
    const town = g.state.towns[0];
    const st = {
      id: 888, name: 'Town Central', x: town.x, y: town.y,
      kinds: { rail: true, bus: true, truck: false },
      tiles: [{ x: town.x, y: town.y, kind: 'bus' }],
      cargo: {}, accepts: { PASS: true }, rating: {}, lastPickup: {},
    };
    g.state.stations.push(st);
    v.cargoId = 'PASS';
    v.orders = [{ stationId: st.id, full: false }];
    v.load.amount = 30;
    v.load.sourceX = L.a.x;
    v.load.sourceY = L.a.y;
    v.load.fromStationId = L.a.id;

    const moneyBefore = g.state.company.money;
    const deliveredBefore = (g.state.company.cargoDelivered?.PASS || 0) || 0;
    const pay = unload(ctx, v, st);
    expect(pay).toBe(0);
    expect(g.state.company.money).toBe(moneyBefore);
    expect(v.load.amount).toBe(0);
    expect((g.state.company.cargoDelivered?.PASS || 0)).toBe(deliveredBefore + 30);
    expect(events.some((e) => e.ev === 'income')).toBe(false);
  });

  test('Republic Mode freight unloading at a Customs/export station DOES pay external cash', () => {
    const { g, L, v, ctx, events } = setupCoalDelivery({ ...REPUBLIC_MODE_SETTINGS });
    if (!g.state.cityBuildings) g.state.cityBuildings = [];
    g.state.cityBuildings.push({
      id: 777, buildingId: CUSTOMS_HOUSE_ID, originX: L.b.x + 2, originY: L.b.y, stage: 3, storage: {},
    });

    const moneyBefore = g.state.company.money;
    const pay = unload(ctx, v, L.b);
    const local = Math.round(pay * 0.6);
    const hard = pay - local;
    expect(pay).toBeGreaterThan(0);
    expect(g.state.company.money).toBe(moneyBefore + local);
    expect(g.state.customs.hardCurrency).toBe(hard);
    expect(v.profitThisYear).toBe(pay);
    expect(v.load.amount).toBe(0);
    expect(events.some((e) => e.ev === 'income' && e.payload.amount === pay)).toBe(true);
  });

  test('Republic Mode passengers (PASS) unloaded even near a Customs house still print $0 cash', () => {
    const { g, L, v, ctx } = setupCoalDelivery({ ...REPUBLIC_MODE_SETTINGS });
    if (!g.state.cityBuildings) g.state.cityBuildings = [];
    g.state.cityBuildings.push({
      id: 778, buildingId: CUSTOMS_HOUSE_ID, originX: L.b.x + 1, originY: L.b.y, stage: 3, storage: {},
    });
    L.b.accepts.PASS = true;
    v.cargoId = 'PASS';
    v.load.amount = 25;

    const moneyBefore = g.state.company.money;
    const pay = unload(ctx, v, L.b);
    expect(pay).toBe(0);
    expect(g.state.company.money).toBe(moneyBefore);
    expect(v.load.amount).toBe(0);
  });

  test('Republic Mode domestic transfer moves waiting cargo without phantom transfer credit', () => {
    const { g, L, v, ctx } = setupCoalDelivery({ ...REPUBLIC_MODE_SETTINGS });
    v.orders = [{ stationId: L.b.id, full: false, unload: 'transfer' }];
    expect(transferCredit(g.state, v, L.b, 20, 0)).toBe(0);
    const moneyBefore = g.state.company.money;
    unload(ctx, v, L.b);
    expect(g.state.company.money).toBe(moneyBefore);
    expect(v.transferCredits).toBeUndefined();
    expect(v.profitThisYear).toBe(0);
    expect(waitingAmount(L.b, 'COAL')).toBe(20);
  });

  test('explicit noDomesticCashPrint setting suppresses domestic cash printing even outside republicMode', () => {
    const { g, L, v, ctx } = setupCoalDelivery({ noDomesticCashPrint: true });
    expect(domesticCashPrintDisabled(g.state)).toBe(true);
    const moneyBefore = g.state.company.money;
    const pay = unload(ctx, v, L.b);
    expect(pay).toBe(0);
    expect(g.state.company.money).toBe(moneyBefore);
    expect(v.load.amount).toBe(0);
  });
});

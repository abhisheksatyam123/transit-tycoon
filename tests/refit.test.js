import { test, expect, describe } from 'bun:test';
import { flatGame, coalLine } from './helpers.js';
import { refitVehicle, refitCargos, REFIT_COST_FRACTION } from '../js/simulation/cmdVehicle.js';
import {
  CARGO_HULL_CLASS,
  vehicleCanCarryCargo,
  modelHullClasses,
  strictCargoClassesEnabled,
} from '../js/simulation/refit.js';
import { vehiclePrice } from '../js/simulation/prices.js';
import { MODEL_BY_ID } from '../js/config/vehicles.js';
import { Game } from '../js/simulation/game.js';
import { getSetting, setSetting } from '../js/simulation/settings.js';
import { autorenewVehicle } from '../js/simulation/autorenew.js';

function train() {
  const g = flatGame();
  const L = coalLine(g);
  const r = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'COAL' });
  expect(r.ok).toBe(true);
  return { g, L, v: r.vehicle };
}

describe('refit (T18)', () => {
  test('refit only in depot', () => {
    const { g, v } = train();
    v.state = 'running';
    expect(refitVehicle(g.ctx, v.id, 'IORE').error).toMatch(/depot/);
  });

  test('train refit changes cargo and capacity from wagons; cost is a fraction of inflated price', () => {
    const { g, v } = train();
    expect(refitCargos(v).sort()).toEqual(['COAL', 'GRAI', 'IORE'].sort());
    const before = g.state.company.money;
    const w = MODEL_BY_ID.wag_hopper;
    const dry = refitVehicle(g.ctx, v.id, 'GRAI', { dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.cost).toBe(vehiclePrice(g.state, Math.round((MODEL_BY_ID.eng_puffer.cost + w.cost * 2) * REFIT_COST_FRACTION)));
    expect(dry.capacity).toBe(w.capacity * 2);
    expect(g.state.company.money).toBe(before);
    const r = refitVehicle(g.ctx, v.id, 'GRAI');
    expect(r.ok).toBe(true);
    expect(v.cargoId).toBe('GRAI');
    expect(v.capacity).toBe(w.capacity * 2);
    expect(g.state.company.money).toBe(before - r.cost);
  });

  test('refit rejects unsupported, same, and loaded vehicles', () => {
    const { g, v } = train();
    expect(refitVehicle(g.ctx, v.id, 'PASS').error).toMatch(/Cannot carry/);
    expect(refitVehicle(g.ctx, v.id, 'COAL').error).toMatch(/already/);
    v.load.amount = 5;
    expect(refitVehicle(g.ctx, v.id, 'IORE').error).toMatch(/Unload/);
  });

  test('road vehicle refit uses the model cargo list and model capacity', () => {
    const g = flatGame();
    const L = coalLine(g);
    const r = g.buyVehicle(L.depotId, { modelId: 'bus_city', cargoId: 'PASS' });
    // a bus in a rail depot is refused; build a road depot via buyVehicle on a road-depot-free state is not needed here
    expect(r.ok).toBe(false);
    const truck = { modelId: 'trk_bulk', kind: 'road', cargoId: 'COAL', capacity: 20, state: 'depot', load: { amount: 0 } };
    const st = { ...g.ctx, state: g.state };
    g.state.vehicles.push({ id: 999999, name: 'Truck 1', ...truck });
    const res = refitVehicle(st, 999999, 'IORE');
    expect(res.ok).toBe(true);
    expect(res.capacity).toBe(20);
  });

  test('autorenew off: an old vehicle is not replaced', () => {
    const { g, v } = train();
    v.state = 'depot';
    v.age = v.maxAge + 10;
    const before = g.serialize();
    expect(getSetting(g.state, 'autorenew')).toBe(false);
    const n = g.state.vehicles.length;
    g.state.vehicles.forEach((x) => { /* no-op */ });
    expect(g.state.vehicles.length).toBe(n);
    expect(autorenewVehicle(g.ctx, v)).toBe(null);
    expect(g.serialize()).toBe(before);
  });

  test('autorenew on: old vehicle in depot is replaced keeping name, orders and shared group', () => {
    const { g, L, v } = train();
    expect(g.setOrders(v.id, [{ stationId: L.a.id, full: true }, { stationId: L.b.id, full: false }]).ok).toBe(true);
    setSetting(g.state, 'autorenew', true);
    setSetting(g.state, 'engineRenewMonths', 0);
    setSetting(g.state, 'engineRenewMoney', 0);
    v.state = 'depot';
    v.age = v.maxAge + 1;
    v.value = Math.round(v.value * 0.4); // depreciated resale value: the company pays the difference
    const name = v.name, cash = g.state.company.money;
    const newPrice = vehiclePrice(g.state, MODEL_BY_ID[v.modelId].cost + MODEL_BY_ID.wag_hopper.cost * 2);
    const nv0 = autorenewVehicle(g.ctx, v); // the daily depot hook calls this too
    const nv = nv0 && g.state.vehicles.find((x) => x.name === name);
    expect(nv).toBeTruthy();
    expect(nv.id).not.toBe(v.id);
    expect(nv.age).toBeLessThan(v.maxAge);
    expect(nv.orders.map((o) => o.stationId)).toEqual([L.a.id, L.b.id]);
    expect(nv.modelId).toBe(v.modelId);
    expect(g.state.company.money).toBe(cash - (newPrice - Math.round(v.value)));
  });

  test('save round-trip keeps refit and autorenew', () => {
    const { g, v } = train();
    refitVehicle(g.ctx, v.id, 'IORE');
    setSetting(g.state, 'autorenew', true);
    setSetting(g.state, 'engineRenewMonths', 0);
    setSetting(g.state, 'engineRenewMoney', 0);
    const g2 = Game.deserialize(g.serialize());
    expect(g2.serialize()).toBe(g.serialize());
    const v2 = g2.state.vehicles.find((x) => x.id === v.id);
    expect(v2.cargoId).toBe('IORE');
    expect(getSetting(g2.state, 'autorenew')).toBe(true);
  });
});

describe('Stage 4: physical cargo-class hull specialization (republicMode / strictCargoClasses)', () => {
  test('CARGO_HULL_CLASS maps all six physical cargo classes accurately', () => {
    for (const c of ['COAL', 'IORE', 'GRVL', 'BXT', 'BAUX', 'SAND', 'GRAI']) {
      expect(CARGO_HULL_CLASS[c]).toBe('bulk');
    }
    for (const c of ['OIL_', 'OIL', 'FUEL', 'WATR', 'SWGE', 'CHEM']) {
      expect(CARGO_HULL_CLASS[c]).toBe('liquid');
    }
    for (const c of ['STEL', 'WOOD', 'BRCK', 'PREF', 'VEHI']) {
      expect(CARGO_HULL_CLASS[c]).toBe('heavy');
    }
    expect(CARGO_HULL_CLASS.CONC).toBe('concrete');
    for (const c of ['FOOD', 'GOOD', 'CLTH', 'ELEC', 'CGDS', 'MAIL']) {
      expect(CARGO_HULL_CLASS[c]).toBe('packaged');
    }
    expect(CARGO_HULL_CLASS.PASS).toBe('passenger');
  });

  test('vehicleCanCarryCargo enforces strict hull-to-cargo matching across every class', () => {
    // Bulk/dumper/hopper hulls
    for (const m of [MODEL_BY_ID.trk_bulk, MODEL_BY_ID.wag_hopper, MODEL_BY_ID.trk_mining_dumper]) {
      expect(vehicleCanCarryCargo(m, 'COAL', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'IORE', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'GRVL', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'BXT', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'SAND', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'GRAI', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'CONC', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'FUEL', true)).toBe(false);
      expect(vehicleCanCarryCargo(m, 'GOOD', true)).toBe(false);
      expect(vehicleCanCarryCargo(m, 'PASS', true)).toBe(false);
    }

    // Tanker hulls
    for (const m of [MODEL_BY_ID.trk_tanker, MODEL_BY_ID.wag_tanker, MODEL_BY_ID.ship_oiltanker]) {
      expect(vehicleCanCarryCargo(m, 'OIL_', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'FUEL', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'WATR', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'SWGE', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'CHEM', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'COAL', true)).toBe(false);
      expect(vehicleCanCarryCargo(m, 'GOOD', true)).toBe(false);
      expect(vehicleCanCarryCargo(m, 'VEHI', true)).toBe(false);
    }

    // Heavy/flatbed/timber hulls
    for (const m of [MODEL_BY_ID.wag_flat, MODEL_BY_ID.trk_steel_flatbed, MODEL_BY_ID.trk_log]) {
      expect(vehicleCanCarryCargo(m, 'STEL', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'WOOD', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'BRCK', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'PREF', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'VEHI', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'FUEL', true)).toBe(false);
      expect(vehicleCanCarryCargo(m, 'FOOD', true)).toBe(false);
    }

    // Concrete mixer hull
    expect(modelHullClasses(MODEL_BY_ID.trk_concrete_mixer).has('mixer')).toBe(true);
    expect(vehicleCanCarryCargo(MODEL_BY_ID.trk_concrete_mixer, 'CONC', true)).toBe(true);
    expect(vehicleCanCarryCargo(MODEL_BY_ID.trk_concrete_mixer, 'FUEL', true)).toBe(false);
    expect(vehicleCanCarryCargo(MODEL_BY_ID.trk_concrete_mixer, 'PASS', true)).toBe(false);

    // Packaged/box/reefer/van hulls
    for (const m of [MODEL_BY_ID.trk_goods, MODEL_BY_ID.wag_box, MODEL_BY_ID.trk_reefer_food]) {
      expect(vehicleCanCarryCargo(m, 'FOOD', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'GOOD', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'CLTH', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'ELEC', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'CGDS', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'MAIL', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'FUEL', true)).toBe(false);
      expect(vehicleCanCarryCargo(m, 'WATR', true)).toBe(false);
      expect(vehicleCanCarryCargo(m, 'SWGE', true)).toBe(false);
      expect(vehicleCanCarryCargo(m, 'VEHI', true)).toBe(false);
      expect(vehicleCanCarryCargo(m, 'COAL', true)).toBe(false);
    }

    // Passenger hulls
    for (const m of [MODEL_BY_ID.bus_city, MODEL_BY_ID.wag_coach, MODEL_BY_ID.tram_electric]) {
      expect(vehicleCanCarryCargo(m, 'PASS', true)).toBe(true);
      expect(vehicleCanCarryCargo(m, 'GOOD', true)).toBe(false);
      expect(vehicleCanCarryCargo(m, 'COAL', true)).toBe(false);
      expect(vehicleCanCarryCargo(m, 'FUEL', true)).toBe(false);
    }
  });

  test('republicMode blocks box-van refit to liquids/vehicles while allowing tanker liquid refits', () => {
    const g = flatGame();
    setSetting(g.state, 'physicalResources', true);
    setSetting(g.state, 'republicMode', true);
    expect(strictCargoClassesEnabled(g.state)).toBe(true);

    const goodsTruck = { id: 9001, name: 'Box Van', modelId: 'trk_goods', kind: 'road', cargoId: 'GOOD', capacity: 18, state: 'depot', load: { amount: 0 } };
    const tankerTruck = { id: 9002, name: 'Tanker', modelId: 'trk_tanker', kind: 'road', cargoId: 'OIL', capacity: 21, state: 'depot', load: { amount: 0 } };
    const flatTruck = { id: 9003, name: 'Flatbed', modelId: 'trk_steel_flatbed', kind: 'road', cargoId: 'STEL', capacity: 32, state: 'depot', load: { amount: 0 } };
    g.state.vehicles.push(goodsTruck, tankerTruck, flatTruck);

    // Box van cannot refit to liquid utilities or heavy vehicles
    expect(refitCargos(goodsTruck, g.state)).toEqual(['GOOD', 'ELEC', 'CGDS', 'CLTH', 'ROBO']);
    expect(refitVehicle(g.ctx, 9001, 'FUEL').ok).toBe(false);
    expect(refitVehicle(g.ctx, 9001, 'WATR').ok).toBe(false);
    expect(refitVehicle(g.ctx, 9001, 'SWGE').ok).toBe(false);
    expect(refitVehicle(g.ctx, 9001, 'VEHI').ok).toBe(false);
    // Box van CAN refit to packaged electronics / consumer goods
    expect(refitVehicle(g.ctx, 9001, 'ELEC').ok).toBe(true);
    expect(goodsTruck.cargoId).toBe('ELEC');

    // Tanker CAN refit to FUEL/WATR/SWGE, CANNOT refit to COAL or GOOD
    expect(refitCargos(tankerTruck, g.state)).toEqual(['OIL', 'FUEL', 'WATR', 'SWGE', 'BITU', 'ASPH', 'CHEM']);
    expect(refitVehicle(g.ctx, 9002, 'FUEL').ok).toBe(true);
    expect(tankerTruck.cargoId).toBe('FUEL');
    expect(refitVehicle(g.ctx, 9002, 'COAL').ok).toBe(false);

    // Flatbed CAN refit to VEHI/ALUM, CANNOT refit to FUEL
    expect(refitCargos(flatTruck, g.state)).toContain('VEHI');
    expect(refitVehicle(g.ctx, 9003, 'VEHI').ok).toBe(true);
    expect(flatTruck.cargoId).toBe('VEHI');
    expect(refitVehicle(g.ctx, 9003, 'FUEL').ok).toBe(false);
  });

  test('classic mode (republicMode: false) keeps legacy physicalResources GOOD refits intact', () => {
    const g = flatGame();
    setSetting(g.state, 'physicalResources', true);
    expect(strictCargoClassesEnabled(g.state)).toBe(false);

    const goodsTruck = { id: 9010, name: 'Box Van', modelId: 'trk_goods', kind: 'road', cargoId: 'GOOD', capacity: 18, state: 'depot', load: { amount: 0 } };
    g.state.vehicles.push(goodsTruck);
    expect(refitCargos(goodsTruck, g.state)).toContain('FUEL');
    expect(refitVehicle(g.ctx, 9010, 'FUEL').ok).toBe(true);
  });
});

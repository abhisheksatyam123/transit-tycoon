/**
 * T1b: the fleet can carry the supply-only cargos (BAUX, ALUM, CONC, ELEC, VEHI, CGDS) by cargo class
 * while the `physicalResources` setting is on, without changing the static vehicle catalogue.
 *
 * Class mapping (js/simulation/refit.js SUPPLY_CARGO_EXTRAS): COAL/IORE -> BAUX + CONC, STEL -> ALUM,
 * GOOD -> ELEC + VEHI + CGDS. With the setting off the refit/buy/UI lists are byte-identical.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { MODEL_BY_ID } from '../js/config/vehicles.js';
import { getSetting, setSetting } from '../js/simulation/settings.js';
import {
  supplyCargoExtras, effectiveCargos, refitCargos, SUPPLY_CARGO_EXTRAS,
} from '../js/simulation/refit.js';
import { refitVehicle, buyVehicle } from '../js/simulation/cmdVehicle.js';
import { resolvePurchase } from '../js/simulation/vehicles.js';
import { autoRefitTarget, loadCargo, unload } from '../js/simulation/orders.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { syncSupplyStations } from '../js/simulation/supplyFreightBridge.js';
import { waitingAmount } from '../js/simulation/stations.js';
import { parseState } from '../js/simulation/save.js';
import { COST_INDEX, calculateDeliveredCargoPayment } from '../js/simulation/loco/economy.js';
import { cargoName, cargoColor } from '../js/ui/cargo.js';
import { cargoFilterOptions, filterModelsByCargo } from '../js/ui/buyFilter.js';

const SUPPLY = ['BAUX', 'ALUM', 'CONC', 'ELEC', 'VEHI', 'CGDS'];

/** Rail line at y=24 (stations x=10 and x=40, depot 20,25): the coalLine layout from helpers.js. */
function railLine(g) {
  const s = g.state;
  const r = [
    g.buildRailStation(10, 24, 'x', 3), g.buildRailStation(40, 24, 'x', 3),
    g.buildRail(13, 24, 39, 24), g.buildDepot(20, 25, 'rail', 1),
  ];
  for (const x of r) expect(x.ok).toBe(true);
  return { a: s.stations[s.stations.length - 2], b: s.stations[s.stations.length - 1], depotId: s.depots[s.depots.length - 1].id };
}

/** A hopper train bought for COAL (the classic cargo) in a flat game. */
function hopperTrain() {
  const g = flatGame(7);
  const L = railLine(g);
  const r = buyVehicle(g.ctx, L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'COAL' });
  expect(r.ok).toBe(true);
  return { g, L, v: r.vehicle };
}

const onState = () => ({ settings: { physicalResources: true } });
const offState = () => ({ settings: { physicalResources: false } });

describe('supply cargo class mapping', () => {
  test('the extras a cargo class adds are fixed and deterministic', () => {
    expect(SUPPLY_CARGO_EXTRAS).toEqual({
      IORE: ['BAUX', 'CONC', 'GRVL', 'CMNT'],
      COAL: ['BAUX', 'CONC', 'GRVL', 'CMNT'],
      STON: ['BAUX', 'CONC', 'GRVL', 'CMNT'],
      OIL: ['FUEL', 'WATR', 'SWGE', 'BITU', 'ASPH', 'CHEM'],
      STEL: ['ALUM', 'BORD', 'BRCK'],
      WOOD: ['ALUM', 'BORD', 'BRCK'],
      BMAT: ['CONC', 'BORD', 'BRCK', 'CMNT'],
      GOOD: ['ELEC', 'VEHI', 'CGDS', 'WATR', 'SWGE', 'FUEL', 'CLTH', 'CHEM', 'ROBO'],
    });
    expect(supplyCargoExtras(['COAL', 'IORE', 'GRAI'])).toEqual(['COAL', 'IORE', 'GRAI', 'BAUX', 'CONC', 'GRVL', 'CMNT']);
    expect(supplyCargoExtras(['GOOD', 'GRAI'])).toEqual(['GOOD', 'GRAI', 'ELEC', 'VEHI', 'CGDS', 'WATR', 'SWGE', 'FUEL', 'CLTH', 'CHEM', 'ROBO']);
    expect(supplyCargoExtras(['WOOD', 'STEL'])).toEqual(['WOOD', 'STEL', 'ALUM', 'BORD', 'BRCK']);
  });

  test('extras deduplicate across classes and keep the base order', () => {
    expect(supplyCargoExtras(['IORE', 'COAL'])).toEqual(['IORE', 'COAL', 'BAUX', 'CONC', 'GRVL', 'CMNT']);
    const heavy = MODEL_BY_ID.trk_heavy.cargos.slice();
    expect(supplyCargoExtras(heavy)).toEqual([...heavy, 'BAUX', 'CONC', 'GRVL', 'CMNT', 'ALUM', 'BORD', 'BRCK']);
  });

  test('a list without a mapped class is returned unchanged (same array object)', () => {
    const pass = MODEL_BY_ID.bus_city.cargos;
    expect(supplyCargoExtras(pass)).toBe(pass);
    expect(effectiveCargos(pass, onState())).toBe(pass);
    const cattle = MODEL_BY_ID.wag_cattle.cargos;
    expect(supplyCargoExtras(cattle)).toBe(cattle);
    expect(effectiveCargos(cattle, onState())).toBe(cattle);
  });

  test('effectiveCargos turns the extras on only with a state and the setting on', () => {
    const hopper = MODEL_BY_ID.wag_hopper.cargos;
    expect(effectiveCargos(hopper, null)).toBe(hopper);
    expect(effectiveCargos(hopper, offState())).toBe(hopper);
    expect(effectiveCargos(hopper, onState())).toEqual([...hopper, 'BAUX', 'CONC', 'GRVL', 'CMNT']);
    // DEFAULT_SETTINGS has it off
    const g = flatGame(1);
    expect(getSetting(g.state, 'physicalResources')).toBe(false);
    expect(effectiveCargos(hopper, g.state)).toBe(hopper);
  });
});

describe('off: the refit/buy fleet is exactly as before', () => {
  test('refitCargos returns the static model array (same object, same ids)', () => {
    const { g, v } = hopperTrain();
    expect(refitCargos(v)).toBe(MODEL_BY_ID.wag_hopper.cargos);
    expect(refitCargos(v, g.state)).toBe(MODEL_BY_ID.wag_hopper.cargos);
    for (const id of SUPPLY) expect(refitCargos(v, g.state)).not.toContain(id);
    // copy before sorting: refitCargos returns the catalogue array itself when off
    expect([...refitCargos(v, g.state)].sort()).toEqual(['COAL', 'GRAI', 'IORE'].sort());
  });

  test('refitting to a supply cargo fails', () => {
    const { g, v } = hopperTrain();
    const r = refitVehicle(g.ctx, v.id, 'BAUX');
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Cannot carry BAUX/);
    expect(v.cargoId).toBe('COAL');
  });

  test('buying with a supply cargo fails', () => {
    const { g } = hopperTrain();
    const road = resolvePurchase({ kind: 'road' }, { modelId: 'trk_bulk', cargoId: 'BAUX' }, 1950, false, 12, null, 0, g.state);
    expect(road.ok).toBe(false);
    expect(road.error).toBe('Bulk Truck cannot carry BAUX');
    const rail = resolvePurchase({ kind: 'rail' }, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'CONC' }, 1950, false, 12, null, 0, g.state);
    expect(rail.ok).toBe(false);
    expect(rail.error).toBe('Hopper Wagon cannot carry CONC');
  });

  test('the buy-window filter list is the static one', () => {
    const carriers = [MODEL_BY_ID.wag_hopper, MODEL_BY_ID.wag_box];
    expect(cargoFilterOptions(carriers)).toEqual(['COAL', 'GOOD', 'GRAI', 'IORE']);
    expect(filterModelsByCargo(carriers, 'BAUX')).toEqual([]);
  });
});

describe('on: freight vehicles carry the supply cargos by class', () => {
  test('refitCargos appends the class extras for wagons and road vehicles', () => {
    const state = onState();
    const { g, v } = hopperTrain();
    setSetting(g.state, 'physicalResources', true);
    expect(refitCargos(v, g.state)).toEqual([...MODEL_BY_ID.wag_hopper.cargos, 'BAUX', 'CONC', 'GRVL', 'CMNT']);
    // flat/steel -> ALUM/BORD/BRCK; box/goods -> ELEC/VEHI/CGDS/WATR/SWGE/FUEL/CLTH/CHEM
    const flat = { modelId: 'wag_flat', cargoId: 'WOOD' };
    const box = { modelId: 'wag_box', cargoId: 'GOOD' };
    expect(refitCargos(flat, state)).toEqual([...MODEL_BY_ID.wag_flat.cargos, 'ALUM', 'BORD', 'BRCK']);
    expect(refitCargos(box, state)).toEqual(['GOOD', 'GRAI', 'ELEC', 'VEHI', 'CGDS', 'WATR', 'SWGE', 'FUEL', 'CLTH', 'CHEM', 'ROBO']);
    // bulk truck and the goods truck
    expect(refitCargos({ modelId: 'trk_bulk' }, state)).toEqual([...MODEL_BY_ID.trk_bulk.cargos, 'BAUX', 'CONC', 'GRVL', 'CMNT']);
    expect(refitCargos({ modelId: 'trk_goods' }, state)).toEqual(['GOOD', 'ELEC', 'VEHI', 'CGDS', 'WATR', 'SWGE', 'FUEL', 'CLTH', 'CHEM', 'ROBO']);
    // the cargo ship (GOOD) takes the light goods and utilities, and the oil tanker takes liquid supply cargos
    expect(refitCargos({ modelId: 'ship_cargo' }, state)).toEqual(['GOOD', 'ELEC', 'VEHI', 'CGDS', 'WATR', 'SWGE', 'FUEL', 'CLTH', 'CHEM', 'ROBO']);
    expect(refitCargos({ modelId: 'ship_oiltanker' }, state)).toEqual(['OIL', 'FUEL', 'WATR', 'SWGE', 'BITU', 'ASPH', 'CHEM']);
    // buses/aircraft (PASS/MAIL) are untouched
    expect(refitCargos({ modelId: 'bus_city' }, state)).toBe(MODEL_BY_ID.bus_city.cargos);
  });

  test('the player can refit a hopper train to BAUX and CONC', () => {
    const { g, v } = hopperTrain();
    setSetting(g.state, 'physicalResources', true);
    const b = refitVehicle(g.ctx, v.id, 'BAUX', { dryRun: true });
    expect(b.ok).toBe(true);
    expect(b.capacity).toBe(MODEL_BY_ID.wag_hopper.capacity * 2);
    const real = refitVehicle(g.ctx, v.id, 'BAUX');
    expect(real.ok).toBe(true);
    expect(v.cargoId).toBe('BAUX');
    expect(refitVehicle(g.ctx, v.id, 'CONC').ok).toBe(true);
    expect(v.cargoId).toBe('CONC');
  });

  test('the player can refit road vehicles by class', () => {
    const g = flatGame(3);
    const depot = { kind: 'road' };
    const bulk = resolvePurchase(depot, { modelId: 'trk_bulk', cargoId: 'BAUX' }, 1950, false, 12, null, 0, g.state);
    expect(bulk.ok).toBe(false); // off
    setSetting(g.state, 'physicalResources', true);
    const on = resolvePurchase(depot, { modelId: 'trk_bulk', cargoId: 'BAUX' }, 1950, false, 12, null, 0, g.state);
    expect(on.ok).toBe(true);
    expect(on.template.cargoId).toBe('BAUX');
    const steel = resolvePurchase(depot, { modelId: 'trk_steel', cargoId: 'ALUM' }, 1950, false, 12, null, 0, g.state);
    expect(steel.ok).toBe(true);
    const goods = resolvePurchase(depot, { modelId: 'trk_goods', cargoId: 'ELEC' }, 1950, false, 12, null, 0, g.state);
    expect(goods.ok).toBe(true);
    expect(resolvePurchase(depot, { modelId: 'trk_tanker', cargoId: 'CONC' }, 1950, false, 12, null, 0, g.state).ok).toBe(false);
  });

  test('a real purchase in a depot writes the supply cargo on the vehicle', () => {
    const g = flatGame(4);
    setSetting(g.state, 'physicalResources', true);
    for (const x of [g.buildRoad(8, 22, 30, 22)]) expect(x.ok).toBe(true);
    expect(g.buildRoadStop(10, 23, 'truck').ok).toBe(true);
    expect(g.buildDepot(20, 23, 'road', 1).ok).toBe(true);
    const depotId = g.state.depots[g.state.depots.length - 1].id;
    const r = buyVehicle(g.ctx, depotId, { modelId: 'trk_bulk', cargoId: 'BAUX' });
    expect(r.ok).toBe(true);
    expect(r.vehicle.cargoId).toBe('BAUX');
    expect(r.vehicle.capacity).toBe(MODEL_BY_ID.trk_bulk.capacity);
  });

  test('a depot refit order to a supply cargo validates when on and fails when off', () => {
    const { g, L, v } = hopperTrain();
    const off = g.setOrders(v.id, [{ depotId: L.depotId, refit: 'BAUX' }]);
    expect(off.ok).toBe(false);
    expect(off.error).toMatch(/Cannot refit/);
    setSetting(g.state, 'physicalResources', true);
    const on = g.setOrders(v.id, [{ depotId: L.depotId, refit: 'BAUX' }]);
    expect(on.ok).toBe(true);
    expect(v.orders[0].refit).toBe('BAUX');
  });

  test('auto refit at a station can pick a waiting supply cargo', () => {
    const { g, L, v } = hopperTrain();
    const A = g.state.stations.find((s) => s.id === L.a.id);
    A.cargo.BAUX = [{ amount: 6, sourceX: A.x, sourceY: A.y, sinceTick: 0 }];
    expect(g.setOrders(v.id, [{ stationId: L.b.id }]).ok).toBe(true);
    expect(autoRefitTarget(g.state, v, A)).toBe(null);
    setSetting(g.state, 'physicalResources', true);
    expect(autoRefitTarget(g.state, v, A)).toBe('BAUX');
  });

  test('the buy-window filter offers the supply cargos for the right classes', () => {
    const state = onState();
    const cargosOf = (m) => effectiveCargos((m && m.cargos) || [], state);
    const carriers = [MODEL_BY_ID.wag_hopper, MODEL_BY_ID.wag_box, MODEL_BY_ID.wag_tanker];
    const opts = cargoFilterOptions(carriers, cargosOf);
    expect(opts).toContain('BAUX');
    expect(opts).toContain('ELEC');
    expect(opts).not.toContain('ALUM');
    expect(filterModelsByCargo(carriers, 'BAUX', cargosOf)).toEqual([MODEL_BY_ID.wag_hopper]);
    expect(filterModelsByCargo(carriers, 'VEHI', cargosOf)).toEqual([MODEL_BY_ID.wag_box]);
  });

  test('the UI resolves names and colours of the new cargo ids', () => {
    expect(cargoName('BAUX')).toBe('Bauxite');
    expect(cargoName('ALUM')).toBe('Aluminium');
    expect(cargoName('CGDS')).toBe('Consumer Goods');
    expect(cargoColor('BAUX')).toBe('#c26d4a');
    expect(cargoColor('ELEC')).toBe('#06b6d4');
  });
});

describe('on: end-to-end hauling of a supply cargo', () => {
  test('a hopper train moves BAUX from a bauxite producer to a consuming smelter', () => {
    const g = flatGame(7);
    g.state.towns = [];
    setSetting(g.state, 'physicalResources', true);
    const L = railLine(g);
    // city buildings need adjacent road access; y=22 runs along the buildings at y=20..21
    expect(g.buildRoad(8, 22, 45, 22).ok).toBe(true);
    const mine = placeCityBuilding(g.state, g.state.company, 'bauxite_mine', 11, 20, 0, { free: true });
    expect(mine.ok).toBe(true);
    const smelter = placeCityBuilding(g.state, g.state.company, 'aluminum_smelter', 39, 20, 0, { free: true });
    expect(smelter.ok).toBe(true);

    // real stock at the producer -> bridge pushes it onto station A as BAUX and marks B as accepting BAUX
    mine.building.storage = { bauxite: 6 };
    const sync = syncSupplyStations(g.state, { force: true });
    expect(sync.loaded).toBeGreaterThan(0);
    expect(waitingAmount(L.a, 'BAUX')).toBe(6);
    expect(L.b.accepts.BAUX).toBe(true);

    // buy a hopper train for BAUX (would fail with the setting off) and load it at A
    const r = buyVehicle(g.ctx, L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'BAUX' });
    expect(r.ok).toBe(true);
    const v = r.vehicle;
    expect(v.cargoId).toBe('BAUX');
    const got = loadCargo(g.ctx, v, L.a);
    expect(got).toBe(6);
    expect(v.load.amount).toBe(6);
    expect(waitingAmount(L.a, 'BAUX')).toBe(0);

    // unload at the consumer station: BAUX is credited as bauxite into the smelter's storage, and paid
    const income = g.state.company.ledger.current.income;
    const before = (smelter.building.storage && smelter.building.storage.bauxite) || 0;
    const pay = unload(g.ctx, v, L.b);
    expect(pay).toBeGreaterThan(0);
    expect(v.load.amount).toBe(0);
    expect(smelter.building.storage.bauxite).toBe(before + 6);
    expect(g.state.company.ledger.current.income).toBe(income + pay);
    // the payment uses the BAUX cargo table (CARGO_BY_ID) with a safe COST_INDEX fallback
    expect(COST_INDEX.cargo.BAUX).toBe(3);
    expect(calculateDeliveredCargoPayment(g.state, 'BAUX', 6, 30, 0)).toBeGreaterThan(0);
  });

  test('a vehicle refitted to a supply cargo survives a save/load round trip', () => {
    const { g, v } = hopperTrain();
    setSetting(g.state, 'physicalResources', true);
    expect(refitVehicle(g.ctx, v.id, 'BAUX').ok).toBe(true);
    const loaded = parseState(g.serialize());
    const lv = loaded.vehicles.find((x) => x.id === v.id);
    expect(lv).toBeTruthy();
    expect(lv.cargoId).toBe('BAUX');
    expect(lv.capacity).toBe(MODEL_BY_ID.wag_hopper.capacity * 2);
    expect(getSetting(loaded, 'physicalResources')).toBe(true);
    expect(refitCargos(lv, loaded)).toContain('BAUX');
  });
});

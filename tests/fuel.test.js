/**
 * R11 Fuel and vehicles: vehicles burn fuel taken from fuel depots. Opt-in `fuelSupply` setting;
 * off (or on with no depot) = every vehicle ratio stays 1, `state.fuelNetwork` is never created.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting, DEFAULT_SETTINGS, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';
import { SUPPLY_RESOURCES, SUPPLY_RESOURCE_BY_ID, BUILDING_RECIPES } from '../js/config/supplyChain.js';
import { CARGOS, CARGO_BY_ID, SUPPLY_ONLY_CARGOS } from '../js/config/cargos.js';
import { SUPPLY_CARGO_EXTRAS, supplyCargoExtras } from '../js/simulation/refit.js';
import {
  SUPPLY_TO_CARGO_MAP,
  CARGO_TO_SUPPLY_MAP,
  SUPPLY_TO_CARGO_MAP_EXACT,
  CARGO_TO_SUPPLY_MAP_EXACT,
} from '../js/simulation/supplyFreightBridge.js';
import {
  FUEL_BUILDINGS,
  FUEL_BUILDING_BY_ID,
  FUEL_DEPOT_ID,
  FUEL_DEPOT_CAPACITY,
  FUEL_RADIUS,
  FUEL_PER_TRIP,
  VEHICLE_FUEL_TANK,
} from '../js/config/fuelBuildings.js';
import {
  syncSupplyStations,
  onStationSupplyDelivery,
} from '../js/simulation/supplyFreightBridge.js';
import {
  fuelEnabled,
  fuelActive,
  recomputeFuelNetwork,
  vehicleFuelRatio,
  vehicleFuel,
  refuelVehicle,
  consumeFuel,
  creditDepotFuel,
  tickFuel,
  vehicleUsesLiquidFuel,
} from '../js/simulation/fuel.js';
import { TICKS_PER_DAY } from '../js/simulation/constants.js';

/** Minimal fuel state: hand-built vehicles/depots (fuel.js only reads id, tx, ty, state). */
function makeState({ tick = 0, vehicles = [], buildings = [], fuelSupply = true } = {}) {
  return { tick, settings: { fuelSupply }, vehicles, cityBuildings: buildings };
}

function makeVehicle(id, tx, ty, state = 'running') {
  return { id, tx, ty, state };
}

function addDepot(s, id, x, y, fuel = 0, stage = 3) {
  const b = { id, buildingId: FUEL_DEPOT_ID, originX: x, originY: y, stage, storage: {} };
  if (fuel > 0) b.storage.fuel = fuel;
  s.cityBuildings.push(b);
  return b;
}

/** One day of fuel bookkeeping at the current tick, then advance the clock TICKS_PER_DAY. */
function dayOf(s) {
  const r = tickFuel(s, { force: true });
  s.tick += TICKS_PER_DAY;
  return r;
}

describe('fuel config, resource, cargo and setting', () => {
  test('fuelSupply defaults off and Republic turns it on; the fuel depot spec is exported', () => {
    expect(DEFAULT_SETTINGS.fuelSupply).toBe(false);
    expect(REPUBLIC_MODE_SETTINGS.fuelSupply).toBe(true);
    // 3 = fuel_depot (R11) + fuel_refinery (T3) + gas_station (Wave 18)
    expect(FUEL_BUILDINGS.length).toBe(3);
    expect(FUEL_BUILDING_BY_ID[FUEL_DEPOT_ID]).toBe(FUEL_BUILDINGS[0]);
    const spec = FUEL_BUILDING_BY_ID.fuel_depot;
    expect(spec.name).toBe('Fuel Depot');
    expect(spec.category).toBe('industrial'); // same tab as the warehouse (no separate logistics tab)
    expect(spec.style).toBe('fuel_depot');
    expect(spec.w).toBe(2);
    expect(spec.h).toBe(2);
    expect(spec.cost).toBe(16000);
    expect(spec.jobs).toBe(12);
    expect(spec.storageCap).toBe(FUEL_DEPOT_CAPACITY);
    expect(FUEL_DEPOT_CAPACITY).toBe(300);
    expect(FUEL_RADIUS).toBe(12);
    expect(FUEL_PER_TRIP).toBe(1);
    expect(VEHICLE_FUEL_TANK).toBe(10);
  });

  test('the fuel resource and the refinery recipe exist; a depot has no recipe (it only stores)', () => {
    const res = SUPPLY_RESOURCE_BY_ID.fuel;
    expect(res).toBeTruthy();
    expect(res.name).toBe('Fuel');
    expect(res.category).toBe('utility');
    expect(SUPPLY_RESOURCES.some((r) => r.id === 'fuel')).toBe(true);
    expect(BUILDING_RECIPES.refinery).toBeTruthy();
    expect(BUILDING_RECIPES.refinery.outputs).toEqual({ fuel: 4 });
    expect(BUILDING_RECIPES[FUEL_DEPOT_ID]).toBeUndefined();
  });

  test('FUEL is a supply-only cargo and the exact bridge maps round-trip it', () => {
    expect(CARGO_BY_ID.FUEL).toBeTruthy();
    expect(CARGO_BY_ID.FUEL.name).toBe('Fuel');
    expect(SUPPLY_ONLY_CARGOS.some((c) => c.id === 'FUEL')).toBe(true);
    expect(CARGOS.some((c) => c.id === 'FUEL')).toBe(false);
    expect(SUPPLY_TO_CARGO_MAP_EXACT.fuel).toBe('FUEL');
    expect([...CARGO_TO_SUPPLY_MAP_EXACT.FUEL]).toEqual(['fuel']);
    // The lossy classic map must stay untouched (fuel is utility, like water/sewage).
    expect(SUPPLY_TO_CARGO_MAP.fuel).toBeUndefined();
    expect(CARGO_TO_SUPPLY_MAP.FUEL).toBeUndefined();
    expect(SUPPLY_CARGO_EXTRAS.GOOD).toContain('FUEL');
    expect(supplyCargoExtras(['GOOD'])).toEqual(['GOOD', 'ELEC', 'VEHI', 'CGDS', 'WATR', 'SWGE', 'FUEL', 'CLTH', 'CHEM', 'ROBO']);
  });
});

describe('fuel network gating and indexing', () => {
  test('setting off: no network is created and the ratio is 1', () => {
    const s = makeState({ fuelSupply: false, vehicles: [makeVehicle(1, 0, 0)] });
    expect(fuelEnabled(s)).toBe(false);
    expect(recomputeFuelNetwork(s)).toBeNull();
    expect(s.fuelNetwork).toBeUndefined();
    expect(vehicleFuelRatio(s, 1)).toBe(1);
  });

  test('setting on with no depot is inert: ratio 1 and tickFuel burns nothing', () => {
    const s = makeState({ vehicles: [makeVehicle(1, 5, 5)] });
    expect(fuelEnabled(s)).toBe(true);
    expect(fuelActive(s)).toBe(false);
    expect(vehicleFuelRatio(s, 1)).toBe(1);
    const r = tickFuel(s, { force: true });
    expect(r.ran).toBe(true);
    expect(r.burned).toBe(0);
    expect(vehicleFuel(s, 1)).toBe(VEHICLE_FUEL_TANK);
  });

  test('recompute indexes finished depots and the vehicles in range, deterministically', () => {
    const s = makeState({
      vehicles: [makeVehicle(7, 10, 10), makeVehicle(3, 90, 90)],
      buildings: [
        { id: 20, buildingId: FUEL_DEPOT_ID, originX: 12, originY: 12, stage: 3, storage: { fuel: 40 } },
        { id: 21, buildingId: FUEL_DEPOT_ID, originX: 0, originY: 0, stage: 2, storage: { fuel: 99 } }, // unfinished
      ],
    });
    const fn = recomputeFuelNetwork(s);
    expect(fn.depots.length).toBe(1);
    expect(fn.depots[0]).toEqual({ id: 20, x: 12, y: 12, stored: 40, capacity: FUEL_DEPOT_CAPACITY });
    expect(fn.byVehicle[7]).toEqual({ tank: VEHICLE_FUEL_TANK, depotId: 20, inRange: true });
    expect(fn.byVehicle[3]).toEqual({ tank: VEHICLE_FUEL_TANK, depotId: null, inRange: false });
    expect(Object.keys(fn.byVehicle).sort()).toEqual(['3', '7']); // every vehicle indexed once
    // Plain JSON: recomputing must not stash building references.
    expect(JSON.parse(JSON.stringify(fn))).toEqual(fn);
  });

  test('a tank carried in the state survives a recompute (no reset to full)', () => {
    const s = makeState({ vehicles: [makeVehicle(1, 0, 0)] });
    addDepot(s, 9, 1, 1, 50);
    recomputeFuelNetwork(s);
    consumeFuel(s, 1, 4);
    expect(vehicleFuel(s, 1)).toBe(6);
    recomputeFuelNetwork(s);
    expect(vehicleFuel(s, 1)).toBe(6);
  });
});

describe('refuelling at a depot', () => {
  test('fills the tank from the nearest depot in range and draws the same units from storage', () => {
    const s = makeState({ vehicles: [makeVehicle(1, 3, 3)] });
    const depot = addDepot(s, 5, 3, 3, 30);
    consumeFuel(s, 1, 8);
    expect(vehicleFuel(s, 1)).toBe(2);
    expect(refuelVehicle(s, 1)).toBe(8);
    expect(vehicleFuel(s, 1)).toBe(VEHICLE_FUEL_TANK);
    expect(depot.storage.fuel).toBe(22);
  });

  test('a vehicle outside FUEL_RADIUS cannot refuel', () => {
    const s = makeState({ vehicles: [makeVehicle(1, 0, 0)] });
    addDepot(s, 1, FUEL_RADIUS + 1, 0, 100);
    recomputeFuelNetwork(s);
    expect(s.fuelNetwork.byVehicle[1].inRange).toBe(false);
    expect(refuelVehicle(s, 1)).toBe(0);
    expect(vehicleFuel(s, 1)).toBe(VEHICLE_FUEL_TANK);
  });

  test('a depot is never over-drawn: refuelling stops exactly at 0', () => {
    const s = makeState({ vehicles: [makeVehicle(1, 2, 2), makeVehicle(2, 3, 3), makeVehicle(3, 4, 4)] });
    const depot = addDepot(s, 1, 2, 2, 15);
    consumeFuel(s, 1, VEHICLE_FUEL_TANK);
    consumeFuel(s, 2, VEHICLE_FUEL_TANK);
    expect(refuelVehicle(s, 1)).toBe(10);
    expect(refuelVehicle(s, 2)).toBe(5);
    expect(refuelVehicle(s, 3)).toBe(0);
    expect(depot.storage.fuel).toBe(0);
    expect(vehicleFuel(s, 3)).toBe(VEHICLE_FUEL_TANK);
  });

  test('creditDepotFuel caps at FUEL_DEPOT_CAPACITY', () => {
    const s = makeState();
    const depot = addDepot(s, 1, 0, 0, 290);
    expect(creditDepotFuel(s, depot, 50)).toBe(10);
    expect(depot.storage.fuel).toBe(FUEL_DEPOT_CAPACITY);
    expect(creditDepotFuel(s, depot, 5)).toBe(0);
    expect(creditDepotFuel(s, { buildingId: 'steel_mill' }, 5)).toBe(0);
  });
});

describe('daily fuel consumption', () => {
  test('burning over N days is exactly FUEL_PER_TRIP * N and floors at 0 (no debt)', () => {
    const s = makeState({ vehicles: [makeVehicle(1, 0, 0)] });
    addDepot(s, 1, 100, 100, 0); // out of range: no refuel
    for (let d = 0; d < 5; d++) dayOf(s);
    expect(vehicleFuel(s, 1)).toBe(VEHICLE_FUEL_TANK - 5 * FUEL_PER_TRIP);
    for (let d = 0; d < 10; d++) dayOf(s);
    expect(vehicleFuel(s, 1)).toBe(0);
    expect(vehicleFuelRatio(s, 1)).toBe(0);
    dayOf(s); // idle day at an empty tank: no fuel debt below 0
    expect(vehicleFuel(s, 1)).toBe(0);
  });

  test('a parked or loading vehicle burns nothing', () => {
    const s = makeState({
      vehicles: [makeVehicle(1, 0, 0, 'loading'), makeVehicle(2, 0, 0, 'depot')],
    });
    addDepot(s, 1, 100, 100, 0);
    dayOf(s);
    expect(vehicleFuel(s, 1)).toBe(VEHICLE_FUEL_TANK);
    expect(vehicleFuel(s, 2)).toBe(VEHICLE_FUEL_TANK);
  });

  test('tickFuel runs once per TICKS_PER_DAY and force bypasses the gate', () => {
    const s = makeState({ vehicles: [makeVehicle(1, 0, 0)] });
    addDepot(s, 1, 100, 100, 0);
    expect(tickFuel(s).ran).toBe(true);
    expect(vehicleFuel(s, 1)).toBe(9);
    expect(tickFuel(s).ran).toBe(false); // same tick
    s.tick += TICKS_PER_DAY - 1;
    expect(tickFuel(s).ran).toBe(false);
    s.tick += 1;
    expect(tickFuel(s).ran).toBe(true);
    expect(vehicleFuel(s, 1)).toBe(8);
    expect(tickFuel(s, { force: true }).ran).toBe(true);
    expect(vehicleFuel(s, 1)).toBe(7);
  });

  test('a stocked depot in range refuels after the daily burn (fleet keeps running)', () => {
    const s = makeState({ vehicles: [makeVehicle(1, 2, 2)] });
    const depot = addDepot(s, 1, 2, 2, 100);
    const r = dayOf(s);
    expect(r.burned).toBe(1);
    expect(r.refuelled).toBe(1);
    expect(vehicleFuel(s, 1)).toBe(VEHICLE_FUEL_TANK);
    expect(depot.storage.fuel).toBe(99);
  });
});

describe('movement gate (real vehicleTick through Game.step)', () => {
  function busLine() {
    const g = flatGame(11);
    expect(g.buildRoad(10, 30, 40, 30).ok).toBe(true);
    const sa = g.buildRoadStop(12, 30, 'bus');
    const sb = g.buildRoadStop(38, 30, 'bus');
    const dep = g.buildDepot(25, 31, 'road', 1);
    expect(sa.ok && sb.ok && dep.ok).toBe(true);
    const r = g.buyVehicle(dep.depotId, { modelId: g.listModels('bus')[0].id });
    expect(r.ok).toBe(true);
    const v = r.vehicle;
    expect(g.setOrders(v.id, [{ stationId: sa.stationId, full: false }, { stationId: sb.stationId, full: false }]).ok).toBe(true);
    expect(g.startVehicle(v.id).ok).toBe(true);
    for (let i = 0; i < 2000 && v.state !== 'running'; i++) g.step();
    expect(v.state).toBe('running');
    return { g, v };
  }

  /** A finished depot beside the vehicle; fuel.js indexes by origin, so placement is symbolic. */
  function depotBeside(g, v, fuel) {
    const b = { id: 9001, buildingId: FUEL_DEPOT_ID, originX: v.tx + 2, originY: v.ty + 2, stage: 3, storage: {} };
    if (fuel > 0) b.storage.fuel = fuel;
    if (!g.state.cityBuildings) g.state.cityBuildings = []; // created lazily by the first placement
    g.state.cityBuildings.push(b);
    return b;
  }

  test('an empty tank holds a running vehicle in place and does not complete its order', () => {
    const { g, v } = busLine();
    setSetting(g.state, 'fuelSupply', true);
    depotBeside(g, v, 0);
    consumeFuel(g.state, v.id, VEHICLE_FUEL_TANK);
    expect(vehicleFuelRatio(g.state, v.id)).toBe(0);
    const at = { tx: v.tx, ty: v.ty, pathIndex: v.pathIndex, orderIndex: v.orderIndex, progress: v.progress };
    for (let i = 0; i < 120; i++) g.step();
    expect(v.state).toBe('running'); // stopped by fuel, not arrived
    expect(v.tx).toBe(at.tx);
    expect(v.ty).toBe(at.ty);
    expect(v.pathIndex).toBe(at.pathIndex);
    expect(v.orderIndex).toBe(at.orderIndex);
    expect(v.progress).toBe(at.progress);
  });

  test('after refuelling at a depot the vehicle advances again', () => {
    const { g, v } = busLine();
    setSetting(g.state, 'fuelSupply', true);
    const depot = depotBeside(g, v, 0);
    consumeFuel(g.state, v.id, VEHICLE_FUEL_TANK);
    for (let i = 0; i < 20; i++) g.step(); // stays put
    const at = { tx: v.tx, ty: v.ty, pathIndex: v.pathIndex };
    creditDepotFuel(g.state, depot, VEHICLE_FUEL_TANK);
    expect(refuelVehicle(g.state, v.id)).toBe(VEHICLE_FUEL_TANK);
    for (let i = 0; i < 200; i++) g.step();
    expect(v.tx !== at.tx || v.ty !== at.ty || v.pathIndex !== at.pathIndex).toBe(true);
    // A full tank refuelled at the depot, minus the fuel burnt while driving the 200 ticks.
    expect(vehicleFuelRatio(g.state, v.id)).toBeGreaterThan(0);
  });

  test('setting off ignores an empty tank and the vehicle keeps moving', () => {
    const { g, v } = busLine();
    const depot = depotBeside(g, v, 0);
    // A stale network with an empty tank must not gate anything while the setting is off.
    g.state.fuelNetwork = {
      depots: [{ id: depot.id, x: depot.originX, y: depot.originY, stored: 0, capacity: FUEL_DEPOT_CAPACITY }],
      byVehicle: { [v.id]: { tank: 0, depotId: depot.id, inRange: true } },
      lastBurnTick: null,
      burned: 0,
    };
    expect(fuelEnabled(g.state)).toBe(false);
    expect(vehicleFuelRatio(g.state, v.id)).toBe(1);
    const at = { tx: v.tx, ty: v.ty, pathIndex: v.pathIndex };
    for (let i = 0; i < 200; i++) g.step();
    expect(v.tx !== at.tx || v.ty !== at.ty || v.pathIndex !== at.pathIndex).toBe(true);
  });
});

describe('fuel depot as a freight delivery target (lead T3 wiring)', () => {
  /** Rail station next to a depot: `physicalResources` + `fuelSupply` on. */
  function depotStation(stored = 0) {
    const depot = { id: 7, buildingId: FUEL_DEPOT_ID, originX: 12, originY: 10, stage: 3, storage: { fuel: stored } };
    const st = {
      id: 1, name: 'Fuel yard', x: 10, y: 10, kinds: { rail: true, bus: false, truck: false },
      tiles: [{ x: 10, y: 10, kind: 'rail' }], cargo: {}, accepts: {}, rating: {}, lastPickup: {},
    };
    const state = {
      tick: 24, settings: { physicalResources: true, fuelSupply: true },
      cityBuildings: [depot], stations: [st], vehicles: [], companies: [], towns: [],
      company: { money: 0 }, date: { year: 1900, month: 1, day: 1 },
    };
    return { state, st, depot };
  }

  test('a station beside a depot accepts FUEL so tankers unload there', () => {
    const { state, st } = depotStation();
    syncSupplyStations(state);
    expect(st.accepts.FUEL).toBe(true);
  });

  test('a FUEL delivery lands in the depot storage, capped at its capacity', () => {
    const { state, st, depot } = depotStation(FUEL_DEPOT_CAPACITY - 5);
    const r = onStationSupplyDelivery(state, st, 'FUEL', 20);
    expect(r.credited).toBe(true);
    expect(r.amount).toBe(5); // only 5 units of room left
    expect(depot.storage.fuel).toBe(FUEL_DEPOT_CAPACITY);
  });

  test('with fuelSupply off the depot is not a delivery target', () => {
    const { state, st, depot } = depotStation();
    setSetting(state, 'fuelSupply', false);
    syncSupplyStations(state);
    expect(st.accepts.FUEL).toBeUndefined();
    expect(onStationSupplyDelivery(state, st, 'FUEL', 10).amount).toBe(0);
    expect(depot.storage.fuel || 0).toBe(0);
  });
});

describe('electric & non-liquid-fuel vehicles (Stage 1B)', () => {
  test('electric trains, metro, monorail, maglev, trams, trolleybuses and EV buses burn 0 liquid fuel', () => {
    const electricIds = [
      'eng_volt', 'eng_spark', 'eng_metro_emu', 'eng_shinkansen', 'eng_heavy_freight',
      'eng_mono_x2001', 'eng_maglev_lev1', 'eng_maglev_x',
      'tram_electric', 'tram_artic', 'tram_lowfloor', 'tram_metro_lrt', 'tram_highcap',
      'bus_lowfloor_ev', 'bus_hydrogen', 'trk_ev_courier',
    ];
    for (const modelId of electricIds) {
      expect(vehicleUsesLiquidFuel({ id: 1, modelId, state: 'running' })).toBe(false);
    }
    expect(vehicleUsesLiquidFuel({ id: 2, roadType: 'trolleybus', state: 'running' })).toBe(false);
    expect(vehicleUsesLiquidFuel({ id: 3, modelId: 'eng_thunder', state: 'running' })).toBe(true);
    expect(vehicleUsesLiquidFuel({ id: 4, modelId: 'eng_puffer', state: 'running' })).toBe(true);
    expect(vehicleUsesLiquidFuel({ id: 5, modelId: 'bus_city', state: 'running' })).toBe(true);
    expect(vehicleUsesLiquidFuel({ id: 6, modelId: 'trk_bulk', state: 'running' })).toBe(true);
  });

  test('electric vehicles never burn fuel, never draw from depots, and stay at ratio 1', () => {
    const s = makeState({
      vehicles: [
        { id: 10, modelId: 'eng_volt', kind: 'train', tx: 2, ty: 2, state: 'running' },
        { id: 11, modelId: 'tram_electric', kind: 'road', roadType: 'tram', tx: 2, ty: 2, state: 'running' },
        { id: 12, modelId: 'bus_lowfloor_ev', kind: 'road', roadType: 'bus', tx: 2, ty: 2, state: 'running' },
        { id: 13, modelId: 'eng_thunder', kind: 'train', tx: 2, ty: 2, state: 'running' },
      ],
    });
    const depot = addDepot(s, 1, 2, 2, 50);
    const r = dayOf(s);
    // Only the diesel locomotive (#13) burned 1 unit and refuelled 1 unit from the depot.
    expect(r.burned).toBe(FUEL_PER_TRIP);
    expect(r.refuelled).toBe(FUEL_PER_TRIP);
    expect(r.empty).toBe(0);
    expect(depot.storage.fuel).toBe(49);
    // Electric vehicles are not indexed for fuel-depot seeking and never lose fuel.
    expect(s.fuelNetwork.byVehicle[10]).toBeUndefined();
    expect(s.fuelNetwork.byVehicle[11]).toBeUndefined();
    expect(s.fuelNetwork.byVehicle[12]).toBeUndefined();
    expect(s.fuelNetwork.byVehicle[13]).toBeDefined();
    expect(consumeFuel(s, 10, 5)).toBe(0);
    expect(refuelVehicle(s, 10)).toBe(0);
    expect(vehicleFuelRatio(s, 10)).toBe(1);
    expect(vehicleFuelRatio(s, 11)).toBe(1);
    expect(vehicleFuelRatio(s, 12)).toBe(1);
  });
});

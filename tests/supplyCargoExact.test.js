/**
 * R3.1 exact supply cargo mapping (W&R Phase A).
 *
 * With `physicalResources` OFF the bridge must behave exactly as before (the lossy
 * SUPPLY_TO_CARGO_MAP). With it ON every supply resource travels as its own cargo id
 * (SUPPLY_TO_CARGO_MAP_EXACT) so a delivery is never credited as another resource, and ship
 * docks (bulk) and airports (electronics only) join the bridge.
 */
import { test, expect, describe } from 'bun:test';
import { CARGOS, CARGO_BY_ID, SUPPLY_ONLY_CARGOS } from '../js/config/cargos.js';
import { SUPPLY_RESOURCES } from '../js/config/supplyChain.js';
import { STORAGE_CAP } from '../js/simulation/supplyChain.js';
import { waitingAmount } from '../js/simulation/stations.js';
import { MODEL_BY_ID } from '../js/config/vehicles.js';
import {
  SUPPLY_TO_CARGO_MAP,
  CARGO_TO_SUPPLY_MAP,
  SUPPLY_TO_CARGO_MAP_EXACT,
  CARGO_TO_SUPPLY_MAP_EXACT,
  AIR_FREIGHT_RESOURCES,
  BRIDGE_RADIUS,
  MAX_BRIDGE_WAITING,
  supplyCargoMap,
  cargoSupplyMap,
  isBridgeStation,
  syncSupplyStations,
  onStationSupplyDelivery,
  getFreightBridgeStats,
} from '../js/simulation/supplyFreightBridge.js';

/** Classic (pre-R3.1) mapping, copied literally so a silent edit of the export fails this test. */
const LEGACY_MAP = {
  iron_ore: 'IORE',
  bauxite: 'IORE',
  coal: 'COAL',
  crops: 'GRAI',
  steel: 'STEL',
  aluminum: 'STEL',
  concrete: 'BMAT',
  electronics: 'GOOD',
  packaged_food: 'FOOD',
  vehicles: 'GOOD',
  consumer_goods: 'GOOD',
  gravel: 'STON',
  wood: 'WOOD',
  boards: 'WOOD',
  bricks: 'BMAT',
  cement: 'BMAT',
  crude_oil: 'OIL',
  bitumen: 'OIL',
  asphalt: 'BMAT',
  chemicals: 'GOOD',
  clothes: 'GOOD',
  robotics: 'GOOD',
};
const LEGACY_REVERSE = {
  IORE: ['iron_ore', 'bauxite'],
  COAL: ['coal'],
  GRAI: ['crops'],
  STEL: ['steel', 'aluminum'],
  BMAT: ['concrete', 'bricks', 'cement', 'asphalt'],
  FOOD: ['packaged_food'],
  GOOD: ['consumer_goods', 'electronics', 'vehicles', 'clothes', 'chemicals', 'robotics'],
  STON: ['gravel'],
  WOOD: ['wood', 'boards'],
  OIL: ['crude_oil', 'bitumen'],
};

function makeBuilding(id, buildingId, originX, originY, stage = 3, storage = null) {
  const b = { id, buildingId, originX, originY, stage };
  if (storage) b.storage = { ...storage };
  return b;
}

function makeStation(id, x, y, kind = 'rail') {
  const kinds = { rail: false, bus: false, truck: false };
  kinds[kind] = true;
  return {
    id,
    name: `Station ${id}`,
    x,
    y,
    kinds,
    tiles: [{ x, y, kind }],
    cargo: {},
    accepts: {},
    rating: {},
    lastPickup: {},
  };
}

const physicalOn = (extra = {}) => ({ tick: 24, settings: { physicalResources: true }, ...extra });
const physicalOff = (extra = {}) => ({ tick: 24, settings: { physicalResources: false }, ...extra });

describe('classic mapping is unchanged with physicalResources off', () => {
  test('SUPPLY_TO_CARGO_MAP and CARGO_TO_SUPPLY_MAP keep their legacy values', () => {
    expect(SUPPLY_TO_CARGO_MAP).toEqual(LEGACY_MAP);
    expect(Object.keys(CARGO_TO_SUPPLY_MAP)).toEqual(Object.keys(LEGACY_REVERSE));
    for (const cargoId of Object.keys(LEGACY_REVERSE)) {
      expect([...CARGO_TO_SUPPLY_MAP[cargoId]]).toEqual(LEGACY_REVERSE[cargoId]);
    }
  });

  test('the map helpers pick the legacy maps while the setting is off', () => {
    const state = physicalOff();
    expect(supplyCargoMap(state)).toBe(SUPPLY_TO_CARGO_MAP);
    expect(cargoSupplyMap(state)).toBe(CARGO_TO_SUPPLY_MAP);
  });

  test('the new cargo ids stay out of CARGOS (classic tables, saves and tests unaffected)', () => {
    for (const c of SUPPLY_ONLY_CARGOS) {
      expect(CARGOS.some((k) => k.id === c.id)).toBe(false);
      expect(CARGO_BY_ID[c.id]).toBe(c);
    }
    // classic cargos are still the same records
    for (const c of CARGOS) expect(CARGO_BY_ID[c.id]).toBe(c);
  });

  test('off: a bauxite mine still pushes IORE and deliveries keep the old lossy matching', () => {
    const st = makeStation(1, 10, 10, 'rail');
    const state = physicalOff({
      cityBuildings: [makeBuilding(1, 'bauxite_mine', 12, 10, 3, { bauxite: 9 })],
      stations: [st],
    });

    const sync = syncSupplyStations(state);
    expect(sync.loaded).toBe(5); // recipe output qty, storage ignored when off
    expect(waitingAmount(st, 'IORE')).toBe(5);
    expect(waitingAmount(st, 'BAUX')).toBe(0);

    // classic lossy GOOD delivery next to a car_factory still guesses electronics (legacy candidate order)
    const mill = makeStation(2, 20, 20, 'rail');
    const s2 = physicalOff({ cityBuildings: [makeBuilding(2, 'car_factory', 22, 20, 3)], stations: [mill] });
    const res = onStationSupplyDelivery(s2, mill, 'GOOD', 12);
    expect(res.resourceId).toBe('electronics');
    expect(s2.supplyChain.stockpile.electronics).toBe(12);
  });

  test('off: ship docks and airports are not bridge stations', () => {
    expect(isBridgeStation(makeStation(1, 5, 5, 'dock'), false)).toBe(false);
    expect(isBridgeStation(makeStation(2, 5, 5, 'airport'), false)).toBe(false);
    expect(isBridgeStation(makeStation(3, 5, 5, 'rail'), false)).toBe(true);
  });
});

describe('exact mapping with physicalResources on', () => {
  test('every supply resource has a distinct cargo id and round-trips to exactly itself', () => {
    expect(supplyCargoMap(physicalOn())).toBe(SUPPLY_TO_CARGO_MAP_EXACT);
    expect(cargoSupplyMap(physicalOn())).toBe(CARGO_TO_SUPPLY_MAP_EXACT);

    const ids = [];
    for (const res of SUPPLY_RESOURCES) {
      const cargoId = SUPPLY_TO_CARGO_MAP_EXACT[res.id];
      expect(typeof cargoId).toBe('string');
      expect(CARGO_BY_ID[cargoId]).toBeDefined();
      expect([...CARGO_TO_SUPPLY_MAP_EXACT[cargoId]]).toEqual([res.id]);
      expect(cargoSupplyMap(physicalOn())[cargoId][0]).toBe(res.id);
      ids.push(cargoId);
    }
    expect(ids.length).toBe(SUPPLY_RESOURCES.length);
    expect(new Set(ids).size).toBe(SUPPLY_RESOURCES.length); // distinct

    // the six resources whose legacy mapping was lossy now own new ids
    expect(SUPPLY_TO_CARGO_MAP_EXACT.bauxite).toBe('BAUX');
    expect(SUPPLY_TO_CARGO_MAP_EXACT.aluminum).toBe('ALUM');
    expect(SUPPLY_TO_CARGO_MAP_EXACT.concrete).toBe('CONC');
    expect(SUPPLY_TO_CARGO_MAP_EXACT.electronics).toBe('ELEC');
    expect(SUPPLY_TO_CARGO_MAP_EXACT.vehicles).toBe('VEHI');
    expect(SUPPLY_TO_CARGO_MAP_EXACT.consumer_goods).toBe('CGDS');
    // exact resources that already had an exact classic cargo keep it (BMAT/FOOD untouched)
    expect(SUPPLY_TO_CARGO_MAP_EXACT.iron_ore).toBe('IORE');
    expect(SUPPLY_TO_CARGO_MAP_EXACT.coal).toBe('COAL');
    expect(SUPPLY_TO_CARGO_MAP_EXACT.crops).toBe('GRAI');
    expect(SUPPLY_TO_CARGO_MAP_EXACT.steel).toBe('STEL');
    expect(SUPPLY_TO_CARGO_MAP_EXACT.packaged_food).toBe('FOOD');
  });

  test('on: a mine loads its real stock as BAUX, never IORE', () => {
    const st = makeStation(1, 10, 10, 'rail');
    const state = physicalOn({
      cityBuildings: [makeBuilding(1, 'bauxite_mine', 12, 10, 3, { bauxite: 4 })],
      stations: [st],
    });

    const sync = syncSupplyStations(state);
    expect(sync.loaded).toBe(4);
    expect(waitingAmount(st, 'BAUX')).toBe(4);
    expect(waitingAmount(st, 'IORE')).toBe(0);
    expect(state.cityBuildings[0].storage.bauxite).toBe(0);
    expect(state.supplyChain.stockpile.bauxite || 0).toBe(0);
  });

  test('on: a BAUX delivery is credited as bauxite, never as iron ore', () => {
    // aluminum_smelter consumes bauxite + coal; a nearby steel_mill consumes iron_ore + coal
    const st = makeStation(1, 20, 20, 'rail');
    const state = physicalOn({
      cityBuildings: [
        makeBuilding(1, 'aluminum_smelter', 23, 21, 3),
        makeBuilding(2, 'steel_mill', 18, 23, 3),
      ],
      stations: [st],
    });

    const res = onStationSupplyDelivery(state, st, 'BAUX', 5);
    expect(res.credited).toBe(true);
    expect(res.resourceId).toBe('bauxite');
    expect(res.stockpile).toBe(5);
    expect(state.cityBuildings[0].storage.bauxite).toBe(5);
    expect(state.cityBuildings[0].storage.iron_ore).toBeUndefined();
    const steelMill = state.cityBuildings[1];
    expect(steelMill.storage).toBeUndefined();

    // an IORE delivery is iron ore stock for the steel mill only — the smelter is not touched
    const iore = onStationSupplyDelivery(state, st, 'IORE', 3);
    expect(iore.resourceId).toBe('iron_ore');
    expect(steelMill.storage.iron_ore).toBe(3);
    expect(state.cityBuildings[0].storage.iron_ore).toBeUndefined();

    // an old-style bauxite-as-IORE delivery would never reach an aluminium smelter any more
    const res2 = onStationSupplyDelivery(state, st, 'BAUX', STORAGE_CAP);
    expect(res2.credited).toBe(true);
    expect(res2.amount).toBe(STORAGE_CAP - 5); // capped by the building's own storage
  });

  test('on: concrete and consumer goods use their own ids', () => {
    const concreteSt = makeStation(1, 10, 10, 'truck');
    const s1 = physicalOn({
      cityBuildings: [makeBuilding(1, 'concrete_plant', 11, 10, 3, { concrete: 5 })],
      stations: [concreteSt],
    });
    expect(syncSupplyStations(s1).loaded).toBe(5);
    expect(waitingAmount(concreteSt, 'CONC')).toBe(5);
    expect(waitingAmount(concreteSt, 'BMAT')).toBe(0);

    const hubSt = makeStation(2, 30, 30, 'rail');
    const s2 = physicalOn({
      cityBuildings: [makeBuilding(2, 'logistics_hub', 31, 30, 3, { consumer_goods: 2 })],
      stations: [hubSt],
    });
    expect(syncSupplyStations(s2).loaded).toBe(2);
    expect(waitingAmount(hubSt, 'CGDS')).toBe(2);
    expect(waitingAmount(hubSt, 'GOOD')).toBe(0);
  });
});

describe('ship docks and airports join the bridge only with physicalResources on', () => {
  test('off: a dock next to a producer is ignored', () => {
    const dock = makeStation(1, 10, 10, 'dock');
    const state = physicalOff({
      cityBuildings: [makeBuilding(1, 'bauxite_mine', 12, 10, 3, { bauxite: 6 })],
      stations: [dock],
    });
    const res = syncSupplyStations(state);
    expect(res.ran).toBe(false);
    expect(res.loaded).toBe(0);
    expect(waitingAmount(dock, 'BAUX')).toBe(0);
    expect(state.supplyFreight).toBeUndefined();
    expect(onStationSupplyDelivery(state, makeStation(2, 10, 10, 'dock'), 'BAUX', 5).credited).toBe(false);
  });

  test('on: a dock next to a producer is loaded with its exact cargo', () => {
    const dock = makeStation(1, 10, 10, 'dock');
    const state = physicalOn({
      cityBuildings: [
        makeBuilding(1, 'bauxite_mine', 12, 10, 3, { bauxite: 6 }),
        makeBuilding(2, 'aluminum_smelter', 10, 13, 3, { aluminum: 3 }),
      ],
      stations: [dock],
    });

    const res = syncSupplyStations(state);
    expect(res.ran).toBe(true);
    expect(res.bridgedStations).toBe(1);
    expect(res.loaded).toBe(9);
    expect(waitingAmount(dock, 'BAUX')).toBe(6);
    expect(waitingAmount(dock, 'ALUM')).toBe(3);
    expect(waitingAmount(dock, 'IORE')).toBe(0);
    expect(waitingAmount(dock, 'STEL')).toBe(0);
    expect(dock.accepts.BAUX).toBe(true); // smelter input (bauxite) accepted at the dock
    expect(dock.accepts.COAL).toBe(true);
    expect(dock.accepts.IORE).toBeUndefined();
  });

  test('on: a dock within radius accepts bulk deliveries one-to-one', () => {
    const dock = makeStation(1, 10, 10, 'dock');
    const state = physicalOn({
      cityBuildings: [makeBuilding(1, 'aluminum_smelter', 11, 10, 3)],
      stations: [dock],
    });
    expect(onStationSupplyDelivery(state, dock, 'BAUX', 4).resourceId).toBe('bauxite');
    expect(state.cityBuildings[0].storage.bauxite).toBe(4);
    expect(onStationSupplyDelivery(state, dock, 'IORE', 4).credited).toBe(false);
  });

  test('on: an airport takes electronics but no bulk resources', () => {
    const airport = makeStation(1, 10, 10, 'airport');
    const state = physicalOn({
      cityBuildings: [
        makeBuilding(1, 'electronics_fab', 12, 10, 3, { electronics: 3 }),
        makeBuilding(2, 'iron_mine', 8, 10, 3, { iron_ore: 6 }),
      ],
      stations: [airport],
    });

    const res = syncSupplyStations(state);
    expect(res.loaded).toBe(3);
    expect(waitingAmount(airport, 'ELEC')).toBe(3);
    expect(waitingAmount(airport, 'IORE')).toBe(0);

    // delivering bulk to an airport is ignored; electronics reaches a consumer of electronics
    expect(onStationSupplyDelivery(state, airport, 'STEL', 4).credited).toBe(false);
    const carFactory = makeBuilding(3, 'car_factory', 10, 13, 3);
    state.cityBuildings.push(carFactory);
    const air = onStationSupplyDelivery(state, airport, 'ELEC', 2);
    expect(air.credited).toBe(true);
    expect(air.resourceId).toBe('electronics');
    expect(carFactory.storage.electronics).toBe(2);
    expect(carFactory.storage.steel).toBeUndefined();
    expect(AIR_FREIGHT_RESOURCES).toEqual(['electronics', 'robotics']);
  });

  test('on: an airport near a bulk-only producer is not counted as bridged', () => {
    const airport = makeStation(1, 10, 10, 'airport');
    const state = physicalOn({
      cityBuildings: [makeBuilding(1, 'iron_mine', 11, 10, 3, { iron_ore: 6 })],
      stations: [airport],
    });
    const res = syncSupplyStations(state);
    expect(res.loaded).toBe(0);
    expect(res.bridgedStations).toBe(0);
    expect(waitingAmount(airport, 'IORE')).toBe(0);
    expect(state.cityBuildings[0].storage.iron_ore).toBe(6);
  });

  test('on: dock/airport bridging stays deterministic', () => {
    function run() {
      const dock = makeStation(1, 10, 10, 'dock');
      const airport = makeStation(2, 30, 30, 'airport');
      const state = physicalOn({
        cityBuildings: [
          makeBuilding(1, 'bauxite_mine', 12, 10, 3, { bauxite: 3 }),
          makeBuilding(2, 'electronics_fab', 31, 30, 3, { electronics: 2 }),
          makeBuilding(3, 'car_factory', 30, 33, 3),
        ],
        stations: [dock, airport],
      });
      syncSupplyStations(state);
      onStationSupplyDelivery(state, airport, 'ELEC', 1);
      return JSON.stringify({ dock: dock.cargo, airport: airport.cargo, stats: getFreightBridgeStats(state) });
    }
    expect(run()).toBe(run());
  });

  test('BRIDGE_RADIUS/MAX_BRIDGE_WAITING are unchanged', () => {
    expect(BRIDGE_RADIUS).toBe(6);
    expect(MAX_BRIDGE_WAITING).toBe(240);
  });
});

describe('vehicle refit coverage for the new cargo ids', () => {
  const carriers = (cargoId) => Object.values(MODEL_BY_ID)
    .filter((m) => Array.isArray(m.cargos) && m.cargos.includes(cargoId))
    .map((m) => m.id);

  test('classic cargo ids reused by the exact map are carriable by existing models', () => {
    for (const cargoId of ['IORE', 'COAL', 'GRAI', 'STEL', 'FOOD']) {
      expect(carriers(cargoId).length).toBeGreaterThan(0);
    }
  });

  test('the new supply-only ids have no carrier yet (fleet config must list them)', () => {
    // js/config/vehicles.js (wagons/trucks) can only refit to exact ids in `cargos`:
    // refit.js:24 (refitCargos reads the model's cargos) and refit.js:69 (`supported.includes`).
    // These files are owned outside this task, so the ids are reported, not added here.
    // Once the fleet lists them, this expectation becomes an empty array.
    // Utility resources (water, sewage, fuel) are hauled by class extras on goods vans, not by a
    // static catalogue entry, so only the six industrial cargos are checked here.
    const missing = SUPPLY_ONLY_CARGOS.map((c) => c.id)
      .filter((id) => id !== 'WATR' && id !== 'SWGE' && id !== 'FUEL')
      .filter((id) => carriers(id).length === 0).sort();
    // Water, sewage and fuel are hauled by goods vans (refit.js SUPPLY_CARGO_EXTRAS.GOOD), so only
    // the original six are still without a static carrier in the vehicle catalogue.
    expect(missing).toEqual(['ALUM', 'ASPH', 'BAUX', 'BITU', 'BORD', 'BRCK', 'CGDS', 'CHEM', 'CLTH', 'CMNT', 'CONC', 'ELEC', 'GRVL', 'ROBO', 'VEHI']);
  });
});

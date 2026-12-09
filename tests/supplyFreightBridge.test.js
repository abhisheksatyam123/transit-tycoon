/**
 * Round 18 Package 1 tests: Supply-Chain Rail & Freight Train Bridge.
 */
import { test, expect, describe } from 'bun:test';
import { CARGO_BY_ID } from '../js/config/cargos.js';
import { SUPPLY_RESOURCES } from '../js/config/supplyChain.js';
import { MAX_STOCKPILE } from '../js/simulation/supplyChain.js';
import { waitingAmount } from '../js/simulation/stations.js';
import {
  SUPPLY_TO_CARGO_MAP,
  CARGO_TO_SUPPLY_MAP,
  BRIDGE_RADIUS,
  MAX_BRIDGE_WAITING,
  syncSupplyStations,
  onStationSupplyDelivery,
  getFreightBridgeStats,
} from '../js/simulation/supplyFreightBridge.js';

function makeBuilding(id, buildingId, originX, originY, stage = 3) {
  return { id, buildingId, originX, originY, stage };
}

function makeStation(id, x, y, kind = 'rail') {
  return {
    id,
    name: `Station ${id}`,
    x,
    y,
    kinds: { rail: kind === 'rail', bus: kind === 'bus', truck: kind === 'truck' },
    tiles: [{ x, y, kind }],
    cargo: {},
    accepts: {},
    rating: {},
    lastPickup: {},
  };
}

describe('supplyFreightBridge mappings and constants', () => {
  test('maps every supply-chain resource to a valid cargo ID in CARGOS', () => {
    expect(BRIDGE_RADIUS).toBe(6);
    for (const res of SUPPLY_RESOURCES) {
      // Legacy (physicalResources off) map predates the water/sewage utility resources: they are
      // only mapped by SUPPLY_TO_CARGO_MAP_EXACT, so the classic bridge skips them safely.
      if (res.category === 'utility') continue;
      const cargoId = SUPPLY_TO_CARGO_MAP[res.id];
      expect(typeof cargoId).toBe('string');
      expect(CARGO_BY_ID[cargoId]).toBeDefined();
      expect(CARGO_TO_SUPPLY_MAP[cargoId]).toContain(res.id);
    }
  });
});

describe('syncSupplyStations', () => {
  test('loads real cargo packets onto an adjacent rail station from iron_mine and steel_mill', () => {
    const st = makeStation(1, 10, 10, 'rail');
    const state = {
      tick: 24,
      cityBuildings: [
        makeBuilding(1, 'iron_mine', 12, 10, 3),  // dist 2 -> outputs iron_ore: 6 (IORE)
        makeBuilding(2, 'steel_mill', 10, 13, 3), // dist 3 -> outputs steel: 4 (STEL), consumes iron_ore + coal
      ],
      stations: [st],
    };

    const res = syncSupplyStations(state);
    expect(res.ran).toBe(true);
    expect(res.bridgedStations).toBe(1);
    expect(res.loaded).toBe(10);

    expect(waitingAmount(st, 'IORE')).toBe(6);
    expect(waitingAmount(st, 'STEL')).toBe(4);
    expect(st.accepts.IORE).toBe(true);
    expect(st.accepts.COAL).toBe(true);

    const stats = getFreightBridgeStats(state);
    expect(stats).toEqual({
      bridgedStations: 1,
      totalLoadedToRail: 10,
      totalDeliveredFromRail: 0,
    });
  });

  test('respects tick % 24 cadence unless opts.force is true', () => {
    const st = makeStation(1, 10, 10, 'truck');
    const state = {
      tick: 25,
      cityBuildings: [makeBuilding(1, 'iron_mine', 11, 10, 3)],
      stations: [st],
    };

    const skipped = syncSupplyStations(state);
    expect(skipped.ran).toBe(false);
    expect(waitingAmount(st, 'IORE')).toBe(0);
    expect(state.supplyFreight).toBeUndefined();

    const forced = syncSupplyStations(state, { force: true });
    expect(forced.ran).toBe(true);
    expect(waitingAmount(st, 'IORE')).toBe(6);
  });

  test('caps waiting cargo at MAX_BRIDGE_WAITING so stations do not overflow', () => {
    const st = makeStation(1, 10, 10, 'rail');
    const state = {
      tick: 24,
      cityBuildings: [makeBuilding(1, 'iron_mine', 11, 10, 3)],
      stations: [st],
    };

    for (let i = 0; i < 60; i++) {
      state.tick = (i + 1) * 24;
      syncSupplyStations(state);
    }

    expect(waitingAmount(st, 'IORE')).toBe(MAX_BRIDGE_WAITING);
    expect(getFreightBridgeStats(state).totalLoadedToRail).toBe(MAX_BRIDGE_WAITING);
  });

  test('ignores out-of-range stations, incomplete buildings, and bus-only stops without mutating supplyFreight', () => {
    const farRail = makeStation(1, 30, 30, 'rail');
    const nearBus = makeStation(2, 11, 10, 'bus');
    const nearRail = makeStation(3, 12, 10, 'rail');
    const state = {
      tick: 24,
      cityBuildings: [
        makeBuilding(1, 'iron_mine', 10, 10, 2),  // incomplete stage < 3
        makeBuilding(2, 'steel_mill', 10, 10, 3), // completed, near bus & nearRail
      ],
      stations: [farRail, nearBus],
    };

    const res1 = syncSupplyStations(state);
    expect(res1.bridgedStations).toBe(0);
    expect(res1.loaded).toBe(0);
    expect(waitingAmount(farRail, 'STEL')).toBe(0);
    expect(waitingAmount(nearBus, 'STEL')).toBe(0);
    expect(state.supplyFreight).toBeUndefined();

    // Now add nearRail at distance 2 — only completed steel_mill should bridge
    state.stations.push(nearRail);
    const res2 = syncSupplyStations(state);
    expect(res2.bridgedStations).toBe(1);
    expect(waitingAmount(nearRail, 'STEL')).toBe(4);
    expect(waitingAmount(nearRail, 'IORE')).toBe(0);
  });
});

describe('onStationSupplyDelivery', () => {
  test('credits steel into state.supplyChain.stockpile when STEL is delivered near a car_factory', () => {
    const st = makeStation(1, 20, 20, 'rail');
    const state = {
      tick: 48,
      cityBuildings: [makeBuilding(1, 'car_factory', 23, 21, 3)], // dist 4 <= 6
      stations: [st],
    };

    const res = onStationSupplyDelivery(state, st, 'STEL', 30);
    expect(res.credited).toBe(true);
    expect(res.resourceId).toBe('steel');
    expect(res.amount).toBe(30);
    expect(state.supplyChain.stockpile.steel).toBe(30);
    expect(getFreightBridgeStats(state).totalDeliveredFromRail).toBe(30);
  });

  test('credits iron_ore when IORE is delivered near a steel_mill and caps at MAX_STOCKPILE', () => {
    const st = makeStation(1, 20, 20, 'truck');
    const state = {
      tick: 48,
      cityBuildings: [makeBuilding(1, 'steel_mill', 20, 26, 3)], // exact dist 6
      stations: [st],
      supplyChain: { stockpile: { iron_ore: MAX_STOCKPILE - 10 } },
    };

    const res = onStationSupplyDelivery(state, st, 'IORE', 25);
    expect(res.credited).toBe(true);
    expect(res.resourceId).toBe('iron_ore');
    expect(res.amount).toBe(10);
    expect(state.supplyChain.stockpile.iron_ore).toBe(MAX_STOCKPILE);
    expect(getFreightBridgeStats(state).totalDeliveredFromRail).toBe(10);
  });

  test('ignores out-of-range stations and non-consuming cargos', () => {
    const farStation = makeStation(1, 50, 50, 'rail');
    const nearStation = makeStation(2, 20, 20, 'rail');
    const state = {
      tick: 48,
      cityBuildings: [makeBuilding(1, 'car_factory', 22, 20, 3)],
      stations: [farStation, nearStation],
    };

    const outOfRange = onStationSupplyDelivery(state, farStation, 'STEL', 20);
    expect(outOfRange.credited).toBe(false);
    expect(state.supplyChain).toBeUndefined();
    expect(state.supplyFreight).toBeUndefined();

    // car_factory does not consume coal
    const wrongCargo = onStationSupplyDelivery(state, nearStation, 'COAL', 20);
    expect(wrongCargo.credited).toBe(false);
    expect(state.supplyChain).toBeUndefined();
  });

  test('unloading PASS at a bus stop near a workplace populates deliveredWorkers when workforce is enabled', () => {
    const busStop = makeStation(10, 20, 20, 'bus');
    const mine = makeBuilding(5, 'iron_mine', 22, 20, 3);
    const stateOff = {
      tick: 48,
      cityBuildings: [mine],
      stations: [busStop],
    };
    // Workforce off -> no-op
    const offRes = onStationSupplyDelivery(stateOff, busStop, 'PASS', 30);
    expect(offRes.credited).toBe(false);
    expect(mine.deliveredWorkers).toBeUndefined();

    // Workforce on -> credits commuters into building.deliveredWorkers
    const stateOn = {
      tick: 48,
      settings: { workforce: true, republicMode: true },
      cityBuildings: [mine],
      stations: [busStop],
    };
    const onRes = onStationSupplyDelivery(stateOn, busStop, 'PASS', 30);
    expect(onRes.credited).toBe(true);
    expect(onRes.resourceId).toBe('workers');
    expect(onRes.amount).toBe(30);
    expect(mine.deliveredWorkers).toBe(30);
  });

});

describe('determinism', () => {
  test('produces byte-identical state across repeated runs', () => {
    function runScenario() {
      const s1 = makeStation(1, 10, 10, 'rail');
      const s2 = makeStation(2, 25, 25, 'truck');
      const state = {
        tick: 0,
        cityBuildings: [
          makeBuilding(1, 'iron_mine', 12, 11, 3),
          makeBuilding(2, 'steel_mill', 11, 10, 3),
          makeBuilding(3, 'car_factory', 26, 27, 3),
        ],
        stations: [s1, s2],
      };

      for (let t = 0; t <= 96; t += 12) {
        state.tick = t;
        syncSupplyStations(state);
      }
      onStationSupplyDelivery(state, s1, 'IORE', 18);
      onStationSupplyDelivery(state, s2, 'STEL', 42);
      return JSON.stringify({
        s1Cargo: s1.cargo,
        s2Cargo: s2.cargo,
        stockpile: state.supplyChain.stockpile,
        stats: getFreightBridgeStats(state),
      });
    }

    expect(runScenario()).toBe(runScenario());
  });
});

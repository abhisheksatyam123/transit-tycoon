/**
 * Round 21 Track A tests (Dynamic City Events Engine):
 *  - CITY_EVENT_CATALOG validity and exact event definitions
 *  - Zero state mutation when disabled
 *  - triggerCityEvent activation, fields, invalid IDs, and 20-entry history cap
 *  - Expiry on endTick via tickCityEvents and getActiveCityEvent
 *  - Deterministic auto-triggering across two identical states (no Math.random)
 *  - getCityEventMultipliers active vs neutral (1.0) values
 */
import { test, expect, describe } from 'bun:test';
import {
  CITY_EVENT_CATALOG,
  triggerCityEvent,
  tickCityEvents,
  getActiveCityEvent,
  getCityEventMultipliers,
} from '../js/simulation/cityEvents.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import { createTraffic, trafficTick } from '../js/simulation/traffic.js';
import { CAR_SPEED } from '../js/config/traffic.js';
import { DEFAULT_SETTINGS } from '../js/simulation/settings.js';
import { unload } from '../js/simulation/orders.js';
import { distributeTownCargo } from '../js/simulation/cargo.js';

function makeState(overrides = {}) {
  return {
    tick: 0,
    seed: 12345,
    settings: {},
    ...overrides,
  };
}

describe('CITY_EVENT_CATALOG', () => {
  test('contains the 5 expected events with exact multipliers and durations', () => {
    expect(Array.isArray(CITY_EVENT_CATALOG)).toBe(true);
    expect(CITY_EVENT_CATALOG.length).toBe(5);

    const byId = new Map(CITY_EVENT_CATALOG.map((e) => [e.id, e]));

    const expected = {
      stadium_match: {
        name: 'Stadium Match Night',
        passengerDemandMul: 1.45,
        roadSpeedMul: 0.9,
        freightPayoutMul: 1.0,
        factoryOutputMul: 1.0,
        durationTicks: 160,
      },
      tech_expo: {
        name: 'International Tech Expo',
        passengerDemandMul: 1.3,
        roadSpeedMul: 0.95,
        freightPayoutMul: 1.15,
        factoryOutputMul: 1.25,
        durationTicks: 200,
      },
      heavy_blizzard: {
        name: 'Heavy Winter Blizzard',
        passengerDemandMul: 1.15,
        roadSpeedMul: 0.72,
        freightPayoutMul: 1.2,
        factoryOutputMul: 0.9,
        durationTicks: 140,
      },
      steel_boom: {
        name: 'Infrastructure Steel Boom',
        passengerDemandMul: 1.0,
        roadSpeedMul: 1.0,
        freightPayoutMul: 1.35,
        factoryOutputMul: 1.3,
        durationTicks: 220,
      },
      transit_festival: {
        name: 'City Transit Festival',
        passengerDemandMul: 1.35,
        roadSpeedMul: 1.05,
        freightPayoutMul: 1.1,
        factoryOutputMul: 1.0,
        durationTicks: 180,
      },
    };

    for (const [id, spec] of Object.entries(expected)) {
      const ev = byId.get(id);
      expect(ev).toBeDefined();
      expect(ev.name).toBe(spec.name);
      expect(typeof ev.icon).toBe('string');
      expect(ev.icon.length).toBeGreaterThan(0);
      expect(typeof ev.description).toBe('string');
      expect(ev.description.length).toBeGreaterThan(0);
      expect(ev.durationTicks).toBe(spec.durationTicks);
      expect(ev.multipliers).toEqual({
        passengerDemandMul: spec.passengerDemandMul,
        freightPayoutMul: spec.freightPayoutMul,
        roadSpeedMul: spec.roadSpeedMul,
        factoryOutputMul: spec.factoryOutputMul,
      });
    }
  });
});

describe('disabled / baseline determinism guard', () => {
  test('tickCityEvents returns null without mutating state when disabled', () => {
    const state = makeState({ tick: 720, settings: {} });
    const before = JSON.stringify(state);

    const res = tickCityEvents(state);
    expect(res).toBeNull();
    expect(state.cityEvents).toBeUndefined();
    expect(JSON.stringify(state)).toBe(before);
    expect(getActiveCityEvent(state)).toBeNull();
    expect(getCityEventMultipliers(state)).toEqual({
      passengerDemandMul: 1.0,
      freightPayoutMul: 1.0,
      roadSpeedMul: 1.0,
      factoryOutputMul: 1.0,
    });
  });

  test('tickCityEvents with opts.force runs even when settings.cityEvents is falsy', () => {
    const state = makeState({ tick: 360, seed: 99, settings: {} });
    const ev = tickCityEvents(state, { force: true });
    expect(ev).not.toBeNull();
    expect(state.cityEvents).toBeDefined();
    expect(state.cityEvents.active).toEqual(ev);
  });
});

describe('triggerCityEvent and history cap', () => {
  test('lazily initializes state.cityEvents, activates event, and rejects unknown IDs', () => {
    const state = makeState({ tick: 50 });

    const bad = triggerCityEvent(state, 'nonexistent_event');
    expect(bad).toEqual({ ok: false, event: null });
    expect(state.cityEvents).toBeUndefined();

    const res = triggerCityEvent(state, 'tech_expo');
    expect(res.ok).toBe(true);
    expect(res.event).not.toBeNull();
    expect(res.event.id).toBe('tech_expo');
    expect(res.event.name).toBe('International Tech Expo');
    expect(res.event.startTick).toBe(50);
    expect(res.event.endTick).toBe(250);
    expect(res.event.multipliers).toEqual({
      passengerDemandMul: 1.3,
      freightPayoutMul: 1.15,
      roadSpeedMul: 0.95,
      factoryOutputMul: 1.25,
    });
    expect(state.cityEvents.active).toEqual(res.event);
    expect(state.cityEvents.history.length).toBe(1);
    expect(getActiveCityEvent(state)).toEqual(res.event);
  });

  test('caps state.cityEvents.history at 20 entries', () => {
    const state = makeState({ tick: 0 });
    const ids = CITY_EVENT_CATALOG.map((e) => e.id);
    for (let i = 0; i < 28; i++) {
      state.tick = i * 10;
      const res = triggerCityEvent(state, ids[i % ids.length]);
      expect(res.ok).toBe(true);
    }
    expect(state.cityEvents.history.length).toBe(20);
    // Oldest retained entry should be iteration 8 (tick 80)
    expect(state.cityEvents.history[0].startTick).toBe(80);
    expect(state.cityEvents.history[19].startTick).toBe(270);
  });
});

describe('expiry and multipliers', () => {
  test('event expires cleanly at endTick and multipliers return to 1.0', () => {
    const state = makeState({ tick: 100 });
    triggerCityEvent(state, 'heavy_blizzard'); // duration 140 -> endTick 240

    state.tick = 239;
    expect(getActiveCityEvent(state)?.id).toBe('heavy_blizzard');
    expect(getCityEventMultipliers(state)).toEqual({
      passengerDemandMul: 1.15,
      freightPayoutMul: 1.2,
      roadSpeedMul: 0.72,
      factoryOutputMul: 0.9,
    });

    // At exact endTick, getActiveCityEvent and getCityEventMultipliers already treat it as expired
    state.tick = 240;
    expect(getActiveCityEvent(state)).toBeNull();
    expect(getCityEventMultipliers(state)).toEqual({
      passengerDemandMul: 1.0,
      freightPayoutMul: 1.0,
      roadSpeedMul: 1.0,
      factoryOutputMul: 1.0,
    });

    // tickCityEvents clears state.cityEvents.active
    const tickRes = tickCityEvents(state);
    expect(tickRes).toBeNull();
    expect(state.cityEvents.active).toBeNull();
  });
});

describe('deterministic auto-triggering via tickCityEvents', () => {
  test('two identical states produce identical event timelines every 360 ticks', () => {
    const stateA = makeState({ tick: 0, seed: 424242, settings: { cityEvents: true } });
    const stateB = makeState({ tick: 0, seed: 424242, settings: { cityEvents: true } });

    const seenA = [];
    const seenB = [];

    for (let t = 0; t <= 1800; t += 20) {
      stateA.tick = t;
      stateB.tick = t;
      const a = tickCityEvents(stateA);
      const b = tickCityEvents(stateB);
      expect(a).toEqual(b);
      if (a && a.startTick === t) seenA.push({ tick: t, id: a.id, endTick: a.endTick });
      if (b && b.startTick === t) seenB.push({ tick: t, id: b.id, endTick: b.endTick });
    }

    expect(seenA).toEqual(seenB);
    expect(seenA.length).toBeGreaterThanOrEqual(4);
    // Triggers occur on 360-tick intervals starting at tick 360
    expect(seenA[0].tick).toBe(360);
    expect(seenA[1].tick).toBe(720);
    expect(seenA[2].tick).toBe(1080);
    expect(seenA[3].tick).toBe(1440);
    expect(stateA.cityEvents.history).toEqual(stateB.cityEvents.history);
  });

  test('different seeds produce valid catalog events without Math.random', () => {
    const pickedIds = new Set();
    for (let seed = 1; seed <= 50; seed++) {
      const state = makeState({ tick: 360, seed, settings: { cityEvents: true } });
      const ev = tickCityEvents(state);
      expect(ev).not.toBeNull();
      pickedIds.add(ev.id);
    }
    // Across 50 seeds, multiple distinct catalog events should be chosen
    expect(pickedIds.size).toBeGreaterThan(1);
  });
});

describe('Round 22 Track A: Gameplay integration (supplyChain & traffic)', () => {
  test('steel_boom (factoryOutputMul = 1.3) increases tickSupplyChain output vs baseline', () => {
    const makeSupplyState = () => ({
      tick: 24,
      seed: 12345,
      settings: {},
      cityBuildings: [
        { id: 1, buildingId: 'iron_mine', stage: 3 },
        { id: 2, buildingId: 'coal_mine', stage: 3 },
        { id: 3, buildingId: 'steel_mill', stage: 3 },
      ],
    });

    const baseState = makeSupplyState();
    const baseRes = tickSupplyChain(baseState, null, { force: true });
    expect(baseRes.ran).toBe(true);

    const boomState = makeSupplyState();
    const trig = triggerCityEvent(boomState, 'steel_boom');
    expect(trig.ok).toBe(true);
    expect(getCityEventMultipliers(boomState).factoryOutputMul).toBe(1.3);

    const boomRes = tickSupplyChain(boomState, null, { force: true });
    expect(boomRes.ran).toBe(true);

    // Baseline: iron_mine=6, coal_mine=6, steel_mill=4
    // Steel Boom (1.3x): iron_mine=8, coal_mine=8, steel_mill=5
    expect(baseRes.produced.iron_ore).toBe(6);
    expect(baseRes.produced.steel).toBe(4);
    expect(boomRes.produced.iron_ore).toBe(8);
    expect(boomRes.produced.steel).toBe(5);
    expect(boomRes.produced.iron_ore).toBeGreaterThan(baseRes.produced.iron_ore);
    expect(boomRes.produced.steel).toBeGreaterThan(baseRes.produced.steel);
  });

  test('heavy_blizzard (roadSpeedMul = 0.72) reduces traffic car speed vs baseline', () => {
    const makeRoadState = () => {
      const width = 12;
      const height = 4;
      const tiles = [];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const isRoad = y === 1 && x >= 1 && x <= 10;
          tiles.push({
            terrain: 'grass',
            height: 1,
            road: isRoad ? 1 : 0,
          });
        }
      }
      const state = {
        tick: 10,
        seed: 777,
        settings: { townTraffic: true },
        map: { width, height, tiles },
        towns: [],
        vehicles: [],
        stations: [],
      };
      state.traffic = createTraffic(state);
      // Place a single car on a straight horizontal road (row y=1, x=1..10)
      const path = [];
      for (let x = 1; x <= 10; x++) path.push(1 * width + x);
      state.traffic.cars.push({
        id: 1,
        townId: 0,
        path,
        i: 0,
        t: 0,
        speed: CAR_SPEED,
        wait: 0,
        born: 10,
        kind: 'car',
        color: 0,
        purpose: 'commute_work',
      });
      return state;
    };

    const baseState = makeRoadState();
    const blizzardState = makeRoadState();
    const trig = triggerCityEvent(blizzardState, 'heavy_blizzard');
    expect(trig.ok).toBe(true);
    expect(getCityEventMultipliers(blizzardState).roadSpeedMul).toBe(0.72);

    // Advance 6 ticks so both cars settle onto their target speed
    for (let step = 0; step < 6; step++) {
      baseState.tick++;
      blizzardState.tick++;
      trafficTick({ state: baseState });
      trafficTick({ state: blizzardState });
    }

    const baseCar = baseState.traffic.cars[0];
    const blizzardCar = blizzardState.traffic.cars[0];
    expect(baseCar).toBeDefined();
    expect(blizzardCar).toBeDefined();

    // Settled speed ratio should reflect roadSpeedMul = 0.72
    expect(blizzardCar.speed).toBeLessThan(baseCar.speed);
    expect(blizzardCar.speed / baseCar.speed).toBeCloseTo(0.72, 4);

    // Total distance progressed under blizzard should be strictly lower than baseline
    const baseDist = baseCar.i + baseCar.t;
    const blizzardDist = blizzardCar.i + blizzardCar.t;
    expect(blizzardDist).toBeLessThan(baseDist);
  });
});

describe('Round 23 Track A: Economy multipliers & settings default', () => {
  test('DEFAULT_SETTINGS.cityEvents is false by default', () => {
    expect(DEFAULT_SETTINGS.cityEvents).toBe(false);
  });

  test('freightPayoutMul boosts non-passenger freight delivery payout during steel_boom', () => {
    const makeDeliverySetup = (cargoId) => {
      const state = {
        tick: 120,
        seed: 54321,
        settings: {},
        company: {
          money: 100000,
          ledger: {
            current: { income: 0, running: 0, build: 0, interest: 0, byType: {} },
            previous: { income: 0, running: 0, build: 0, interest: 0 },
          },
          cargoDelivered: {},
          stats: { deliveries: 0, units: 0 },
        },
        map: {
          width: 24,
          height: 24,
          tiles: Array.from({ length: 24 * 24 }, () => ({ terrain: 'grass', height: 1 })),
        },
        stations: [],
        towns: [],
        industries: [],
        subsidies: { offers: [], awarded: [] },
        vehicles: [],
        news: [],
      };
      const st = {
        id: 2,
        x: 20,
        y: 10,
        tiles: [{ x: 20, y: 10 }],
        kind: 'rail',
        accepts: { [cargoId]: true },
        cargo: {},
        rating: {},
      };
      state.stations.push(st);
      const v = {
        id: 1,
        kind: 'train',
        modelId: 'eng_comet',
        cargoId,
        capacity: 40,
        orders: [{ stationId: 2, load: 'normal', unload: 'normal' }],
        orderIndex: 0,
        profitThisYear: 0,
        load: {
          amount: 40,
          sourceX: 2,
          sourceY: 10,
          sinceTick: 24,
          fromStationId: 1,
        },
      };
      state.vehicles.push(v);
      const ctx = { state, emit: () => {} };
      return { ctx, state, v, st };
    };

    const baseFreight = makeDeliverySetup('STEL');
    const basePay = unload(baseFreight.ctx, baseFreight.v, baseFreight.st);
    expect(basePay).toBeGreaterThan(0);

    const boomFreight = makeDeliverySetup('STEL');
    const trig = triggerCityEvent(boomFreight.state, 'steel_boom');
    expect(trig.ok).toBe(true);
    expect(getCityEventMultipliers(boomFreight.state).freightPayoutMul).toBe(1.35);

    const boomPay = unload(boomFreight.ctx, boomFreight.v, boomFreight.st);
    expect(boomPay).toBe(Math.round(basePay * 1.35));
    expect(boomPay).toBeGreaterThan(basePay);

    // Passenger deliveries should not be scaled by freightPayoutMul
    const basePass = makeDeliverySetup('PASS');
    const basePassPay = unload(basePass.ctx, basePass.v, basePass.st);
    const boomPass = makeDeliverySetup('PASS');
    triggerCityEvent(boomPass.state, 'steel_boom');
    const boomPassPay = unload(boomPass.ctx, boomPass.v, boomPass.st);
    expect(boomPassPay).toBe(basePassPay);
  });

  test('passengerDemandMul boosts town passenger generation during stadium_match', () => {
    const makeRng = () => {
      let s = 987654321;
      const next = () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 0x100000000;
      };
      return {
        range: (a, b) => a + (b - a) * next(),
        chance: (p) => next() < p,
      };
    };

    const makeTownState = () => {
      const width = 10;
      const height = 10;
      const tiles = Array.from({ length: width * height }, () => ({ terrain: 'grass', height: 1 }));
      const houses = [
        { x: 2, y: 2 },
        { x: 3, y: 2 },
        { x: 4, y: 2 },
        { x: 2, y: 3 },
        { x: 3, y: 3 },
        { x: 4, y: 3 },
      ];
      for (const h of houses) {
        tiles[h.y * width + h.x].building = { type: 'house', level: 2 };
      }
      const st = {
        id: 1,
        x: 3,
        y: 4,
        kind: 'road',
        accepts: { PASS: true, MAIL: true },
        cargo: {},
        rating: { PASS: 100, MAIL: 100 },
        lastPickup: { PASS: 0, MAIL: 0 },
      };
      const coverage = new Map();
      for (const h of houses) {
        coverage.set(h.y * width + h.x, [st.id]);
      }
      const state = {
        tick: 50,
        seed: 24680,
        settings: {},
        map: { width, height, tiles },
        stations: [st],
        towns: [
          {
            id: 1,
            name: 'Testville',
            x: 3,
            y: 3,
            houses,
            passengersThisMonth: 0,
            mailThisMonth: 0,
            transportedThisMonth: 0,
          },
        ],
      };
      return { state, coverage };
    };

    const base = makeTownState();
    distributeTownCargo(base.state, makeRng(), base.coverage);

    const match = makeTownState();
    const trig = triggerCityEvent(match.state, 'stadium_match');
    expect(trig.ok).toBe(true);
    expect(getCityEventMultipliers(match.state).passengerDemandMul).toBe(1.45);
    distributeTownCargo(match.state, makeRng(), match.coverage);

    const basePass = base.state.towns[0].passengersThisMonth;
    const matchPass = match.state.towns[0].passengersThisMonth;
    expect(basePass).toBeGreaterThan(0);
    expect(matchPass).toBeGreaterThan(basePass);
    expect(matchPass / basePass).toBeGreaterThan(1.35);
    expect(matchPass / basePass).toBeLessThan(1.55);

    // Mail generation should be unaffected by passengerDemandMul
    expect(match.state.towns[0].mailThisMonth).toBe(base.state.towns[0].mailThisMonth);
  });
});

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
  CITY_EVENT_CHECK_INTERVAL,
  CITY_EVENT_CHANCE_PERCENT,
  triggerCityEvent,
  tickCityEvents,
  getActiveCityEvent,
  getCityEventMultipliers,
} from '../js/simulation/cityEvents.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import { DEFAULT_SETTINGS } from '../js/simulation/settings.js';
import { TICKS_PER_DAY } from '../js/simulation/constants.js';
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
        durationTicks: 3 * TICKS_PER_DAY,
      },
      tech_expo: {
        name: 'International Tech Expo',
        passengerDemandMul: 1.3,
        roadSpeedMul: 0.95,
        freightPayoutMul: 1.15,
        factoryOutputMul: 1.25,
        durationTicks: 10 * TICKS_PER_DAY,
      },
      heavy_blizzard: {
        name: 'Heavy Winter Blizzard',
        passengerDemandMul: 1.15,
        roadSpeedMul: 0.72,
        freightPayoutMul: 1.2,
        factoryOutputMul: 0.9,
        durationTicks: 7 * TICKS_PER_DAY,
      },
      steel_boom: {
        name: 'Infrastructure Steel Boom',
        passengerDemandMul: 1.0,
        roadSpeedMul: 1.0,
        freightPayoutMul: 1.35,
        factoryOutputMul: 1.3,
        durationTicks: 30 * TICKS_PER_DAY,
      },
      transit_festival: {
        name: 'City Transit Festival',
        passengerDemandMul: 1.35,
        roadSpeedMul: 1.05,
        freightPayoutMul: 1.1,
        factoryOutputMul: 1.0,
        durationTicks: 5 * TICKS_PER_DAY,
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
    const state = makeState({ tick: 0, seed: 99, settings: {} });
    let ev = null;
    for (let k = 1; k <= 24 && !ev; k++) { state.tick = k * CITY_EVENT_CHECK_INTERVAL; ev = tickCityEvents(state, { force: true }); }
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
    expect(res.event.endTick).toBe(50 + 10 * TICKS_PER_DAY);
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
    triggerCityEvent(state, 'heavy_blizzard'); // 7 days -> endTick 100 + 7 * TICKS_PER_DAY
    const endTick = 100 + 7 * TICKS_PER_DAY;

    state.tick = endTick - 1;
    expect(getActiveCityEvent(state)?.id).toBe('heavy_blizzard');
    expect(getCityEventMultipliers(state)).toEqual({
      passengerDemandMul: 1.15,
      freightPayoutMul: 1.2,
      roadSpeedMul: 0.72,
      factoryOutputMul: 0.9,
    });

    // At exact endTick, getActiveCityEvent and getCityEventMultipliers already treat it as expired
    state.tick = endTick;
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
  test('two identical states produce identical event timelines (monthly rolls)', () => {
    const stateA = makeState({ tick: 0, seed: 424242, settings: { cityEvents: true } });
    const stateB = makeState({ tick: 0, seed: 424242, settings: { cityEvents: true } });

    const seenA = [];
    const seenB = [];

    // three game years in 20-tick steps (20 divides the monthly interval)
    for (let t = 0; t <= 36 * CITY_EVENT_CHECK_INTERVAL; t += 20) {
      stateA.tick = t;
      stateB.tick = t;
      const a = tickCityEvents(stateA);
      const b = tickCityEvents(stateB);
      expect(a).toEqual(b);
      if (a && a.startTick === t) seenA.push({ tick: t, id: a.id, endTick: a.endTick });
      if (b && b.startTick === t) seenB.push({ tick: t, id: b.id, endTick: b.endTick });
    }

    expect(seenA).toEqual(seenB);
    // about CITY_EVENT_CHANCE_PERCENT of 36 monthly rolls start an event: occasional, not constant
    expect(seenA.length).toBeGreaterThanOrEqual(4);
    expect(seenA.length).toBeLessThanOrEqual(30);
    // events only start on the monthly roll, and never overlap
    for (const e of seenA) expect(e.tick % CITY_EVENT_CHECK_INTERVAL).toBe(0);
    for (let i = 1; i < seenA.length; i++) expect(seenA[i].tick).toBeGreaterThanOrEqual(seenA[i - 1].endTick);
    expect(stateA.cityEvents.history).toEqual(stateB.cityEvents.history);
  });

  test('different seeds produce valid catalog events without Math.random, at roughly the configured chance', () => {
    const pickedIds = new Set();
    let fired = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const state = makeState({ tick: CITY_EVENT_CHECK_INTERVAL, seed, settings: { cityEvents: true } });
      const ev = tickCityEvents(state);
      if (!ev) continue;
      fired++;
      pickedIds.add(ev.id);
      expect(CITY_EVENT_CATALOG.some((c) => c.id === ev.id)).toBe(true);
    }
    expect(pickedIds.size).toBeGreaterThan(1);
    expect(fired).toBeGreaterThan(200 * (CITY_EVENT_CHANCE_PERCENT - 15) / 100);
    expect(fired).toBeLessThan(200 * (CITY_EVENT_CHANCE_PERCENT + 15) / 100);
  });

  test('no blizzard outside winter months', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const state = makeState({ tick: CITY_EVENT_CHECK_INTERVAL, seed, settings: { cityEvents: true }, date: { year: 1950, month: 6, day: 1 } });
      const ev = tickCityEvents(state);
      if (ev) expect(ev.id).not.toBe('heavy_blizzard');
    }
  });

  test('a started event is announced in the news', () => {
    let announced = null;
    for (let seed = 1; seed <= 50 && !announced; seed++) {
      const state = makeState({ tick: CITY_EVENT_CHECK_INTERVAL, seed, settings: { cityEvents: true }, date: { year: 1950, month: 0, day: 1 }, news: [] });
      const ev = tickCityEvents(state);
      if (ev) announced = { ev, news: state.news };
    }
    expect(announced).not.toBeNull();
    expect(announced.news.length).toBe(1);
    expect(announced.news[0].text).toContain(announced.ev.name);
  });

  test('no two consecutive history entries share an id over a 3-year run', () => {
    for (const useForce of [false, true]) {
      const state = makeState({
        tick: 0,
        seed: 424242,
        settings: useForce ? {} : { cityEvents: true },
      });
      const opts = useForce ? { force: true } : undefined;
      for (let t = 0; t <= 36 * CITY_EVENT_CHECK_INTERVAL; t += 20) {
        state.tick = t;
        tickCityEvents(state, opts);
      }
      const { history } = state.cityEvents;
      expect(history.length).toBeGreaterThanOrEqual(4);
      for (let i = 1; i < history.length; i++) {
        expect(history[i].id).not.toBe(history[i - 1].id);
      }
    }
  });

  test('outside winter, heavy_blizzard is never chosen and selection is uniform over eligible events', () => {
    const nonWinterIds = CITY_EVENT_CATALOG.filter((e) => e.id !== 'heavy_blizzard').map((e) => e.id);

    // Without prior history: uniform across the 4 non-blizzard events (steel_boom is not ~2x)
    const baseCounts = Object.fromEntries(nonWinterIds.map((id) => [id, 0]));
    let baseTotal = 0;
    for (let seed = 1; seed <= 2000; seed++) {
      const state = makeState({
        tick: CITY_EVENT_CHECK_INTERVAL,
        seed,
        settings: { cityEvents: true },
        date: { year: 1950, month: 6, day: 1 },
      });
      const ev = tickCityEvents(state);
      if (!ev) continue;
      expect(ev.id).not.toBe('heavy_blizzard');
      baseCounts[ev.id]++;
      baseTotal++;
    }
    expect(baseTotal).toBeGreaterThan(500);
    for (const id of nonWinterIds) {
      const share = baseCounts[id] / baseTotal;
      expect(share).toBeGreaterThan(0.18);
      expect(share).toBeLessThan(0.32);
    }

    // With a previous event in history: uniform across the 3 remaining non-blizzard events
    for (const prevId of nonWinterIds) {
      const counts = Object.fromEntries(nonWinterIds.map((id) => [id, 0]));
      let total = 0;
      for (let seed = 1; seed <= 1500; seed++) {
        const state = makeState({
          tick: CITY_EVENT_CHECK_INTERVAL,
          seed,
          settings: { cityEvents: true },
          date: { year: 1950, month: 6, day: 1 },
          cityEvents: {
            active: null,
            history: [{ id: prevId }],
            nextCheckTick: CITY_EVENT_CHECK_INTERVAL,
          },
        });
        const ev = tickCityEvents(state);
        if (!ev) continue;
        expect(ev.id).not.toBe('heavy_blizzard');
        expect(ev.id).not.toBe(prevId);
        counts[ev.id]++;
        total++;
      }
      expect(total).toBeGreaterThan(400);
      for (const id of nonWinterIds) {
        if (id === prevId) {
          expect(counts[id]).toBe(0);
        } else {
          const share = counts[id] / total;
          expect(share).toBeGreaterThan(0.25);
          expect(share).toBeLessThan(0.42);
        }
      }
    }
  });
});

describe('Round 22 Track A: Gameplay integration (supplyChain)', () => {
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

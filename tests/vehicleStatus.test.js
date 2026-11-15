/** U2: plain-language vehicle status (js/ui/vehicleStatus.js): text, tone and fallbacks per state. */
import { test, expect, describe } from 'bun:test';
import { vehicleStatusInfo } from '../js/ui/vehicleStatus.js';

const TPD = 96; // TICKS_PER_DAY
const state = {
  tick: 1000,
  stations: [
    { id: 1, name: 'Ashoford Central', tiles: [{ kind: 'station' }] },
    { id: 2, name: 'Millbrook', tiles: [{ kind: 'station' }] },
  ],
  depots: [{ id: 5, x: 3, y: 4 }, { id: 6, x: 9, y: 9, name: 'North Yard' }],
};
const base = (extra) => ({ id: 10, name: 'Bus 1', kind: 'road', state: 'running', orders: [], orderIndex: 0, ...extra });
const toOrder = (stationId) => ({ stationId, stop: 'all' });

describe('vehicleStatusInfo: running', () => {
  test('running to the current order station', () => {
    const r = vehicleStatusInfo(base({ state: 'running', orders: [toOrder(1), toOrder(2)], orderIndex: 0 }), state);
    expect(r.text).toBe('Running to Ashoford Central');
    expect(r.tone).toBe('good');
  });
  test('next order index is used', () => {
    const r = vehicleStatusInfo(base({ state: 'running', orders: [toOrder(1), toOrder(2)], orderIndex: 1 }), state);
    expect(r.text).toBe('Running to Millbrook');
  });
  test('late timetable vehicle is warn with days late', () => {
    const r = vehicleStatusInfo(base({ state: 'running', orders: [toOrder(2)], lateDays: 2 }), state);
    expect(r.text).toBe('Running to Millbrook · 2 days late');
    expect(r.tone).toBe('warn');
  });
  test('running with no orders', () => {
    const r = vehicleStatusInfo(base({ state: 'running', orders: [] }), state);
    expect(r.text).toBe('Running, no orders set');
    expect(r.tone).toBe('warn');
  });
  test('running to a depot it was sent to', () => {
    const r = vehicleStatusInfo(base({ state: 'running', goingToDepot: 6, orders: [toOrder(1)] }), state);
    expect(r.text).toBe('Running to North Yard');
  });
});

describe('vehicleStatusInfo: loading', () => {
  test('loading shows load over capacity and station', () => {
    const r = vehicleStatusInfo(base({ state: 'loading', atStationId: 1, cargoId: 'PASS', load: { amount: 12 }, capacity: 30 }), state);
    expect(r.text).toMatch(/^Loading 12 \/ 30 \w+ at Ashoford Central$/);
    expect(r.tone).toBe('good');
  });
  test('loading without capacity shows the bare amount', () => {
    const r = vehicleStatusInfo(base({ state: 'loading', atStationId: 1, load: { amount: 4 }, capacity: 0 }), state);
    expect(r.text).toBe('Loading 4 at Ashoford Central');
  });
  test('unloading and intermediate stops', () => {
    expect(vehicleStatusInfo(base({ state: 'loading', atStationId: 2, unloadPending: true }), state).text).toBe('Unloading at Millbrook');
    expect(vehicleStatusInfo(base({ state: 'loading', atStationId: 2, intermediate: true }), state).text).toBe('Stopping at Millbrook on the way');
  });
});

describe('vehicleStatusInfo: depot', () => {
  test('in depot with orders shows the next stop', () => {
    const r = vehicleStatusInfo(base({ state: 'depot', depotId: 5, orders: [toOrder(1)] }), state);
    expect(r.text).toBe('In depot, next: Ashoford Central');
    expect(r.tone).toBe('muted');
  });
  test('in depot with no orders is warn', () => {
    const r = vehicleStatusInfo(base({ state: 'depot', depotId: 5, orders: [] }), state);
    expect(r.text).toBe('In depot, no orders set');
    expect(r.tone).toBe('warn');
  });
  test('waiting to unbunch', () => {
    const r = vehicleStatusInfo(base({ state: 'depot', ubHold: true, orders: [toOrder(1)] }), state);
    expect(r.text).toBe('Waiting to unbunch');
    expect(r.tone).toBe('muted');
  });
});

describe('vehicleStatusInfo: broken, lost, condWait, stopped', () => {
  test('broken shows repair days (rounded up)', () => {
    const r = vehicleStatusInfo(base({ state: 'broken', breakdownTicks: 3 * TPD - 10 }), state);
    expect(r.text).toBe('Broken down, repairs 3 days');
    expect(r.tone).toBe('bad');
  });
  test('broken with one day left uses singular', () => {
    expect(vehicleStatusInfo(base({ state: 'broken', breakdownTicks: 5 }), state).text).toBe('Broken down, repairs 1 day');
  });
  test('lost names the destination', () => {
    const r = vehicleStatusInfo(base({ state: 'lost', orders: [toOrder(1)], retryTick: state.tick + 2 * TPD }), state);
    expect(r.text).toBe('Lost: cannot reach Ashoford Central');
    expect(r.tone).toBe('bad');
    expect(r.detail).toBe('Retrying the route in 2 days');
  });
  test('condWait names the station it is at', () => {
    const r = vehicleStatusInfo(base({ state: 'condWait', atStationId: 1, orders: [toOrder(1)], retryTick: state.tick + TPD }), state);
    expect(r.text).toBe('Waiting for a condition at Ashoford Central');
    expect(r.tone).toBe('warn');
  });
  test('stopped with orders, and with none', () => {
    const a = vehicleStatusInfo(base({ state: 'stopped', orders: [toOrder(2)] }), state);
    expect(a.text).toBe('Stopped, next: Millbrook');
    expect(a.tone).toBe('muted');
    const b = vehicleStatusInfo(base({ state: 'stopped', orders: [] }), state);
    expect(b.text).toBe('Stopped, no orders set');
    expect(b.tone).toBe('warn');
  });
});

describe('vehicleStatusInfo: fallbacks', () => {
  test('a removed station is named as removed', () => {
    const r = vehicleStatusInfo(base({ state: 'running', orders: [toOrder(99)] }), state);
    expect(r.text).toBe('Running to Station #99 (removed)');
  });
  test('unknown state shows the raw state, muted, and does not throw', () => {
    const r = vehicleStatusInfo(base({ state: 'flying_saucer' }), state);
    expect(r).toEqual({ text: 'flying_saucer', tone: 'muted', detail: '' });
  });
  test('missing state and missing game state do not throw', () => {
    expect(() => vehicleStatusInfo({}, null)).not.toThrow();
    expect(vehicleStatusInfo(null, null).tone).toBe('muted');
  });
});

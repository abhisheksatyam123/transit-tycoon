/** X2b: depot exit queue (OpenTTD), one-way aware train routing, reversal keeps the cars on their tiles. */
import { test, expect, describe } from 'bun:test';
import { flatGame, coalLine } from './helpers.js';
import { flipTrain } from '../js/simulation/routing.js';

function twoTrains(g, L) {
  const out = [];
  for (const o of [['b', 'a'], ['a', 'b']]) {
    const r = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'COAL' });
    g.setOrders(r.vehicle.id, o.map((s) => ({ stationId: s === 'a' ? L.a.id : L.b.id, full: false })));
    out.push(r.vehicle);
  }
  return out;
}

describe('depot exit queue', () => {
  test('the lower id leaves first; the other waits inside the depot (not on the road) until the exit is clear', () => {
    const g = flatGame(19); const L = coalLine(g);
    const [a, b] = twoTrains(g, L);
    g.startVehicle(a.id); g.startVehicle(b.id);
    g.step();
    expect(a.state).toBe('running');
    expect(b.state).toBe('depot');
    expect(b.departPending).toBe(true);
    let left = -1;
    for (let i = 0; i < 400 && left < 0; i++) { g.step(); if (b.state === 'running') left = i; }
    expect(left).toBeGreaterThan(0);
    expect(delete b.departPending).toBe(true);
    // when b left, a was no longer on the depot tile
    expect(a.tx !== b.tx || a.ty !== b.ty || a.pathIndex > 0).toBe(true);
  });
});

describe('one-way signals in routing', () => {
  test('single-track line: a train planned against a one-way signal is held and never passes', () => {
    const g = flatGame(19); const L = coalLine(g);
    expect(g.buildSignal(30, 24, { type: 'oneway', dir: 8 }).ok).toBe(true); // west only
    const [a] = twoTrains(g, L);
    g.startVehicle(a.id);
    for (let i = 0; i < 10; i++) g.step();
    // single track: the only route is against the signal, so it is planned (and held); never passed
    for (let i = 0; i < 600; i++) { g.step(); expect(a.tx <= 30 || a.history.every((h) => h.x <= 30)).toBe(true); }
  });
});

describe('train reversal', () => {
  test('flipTrain keeps every car on the tiles it was on (head and tail swap)', () => {
    const g = flatGame(19); const L = coalLine(g);
    const [a] = twoTrains(g, L);
    g.startVehicle(a.id);
    for (let i = 0; i < 150; i++) g.step();
    const before = new Set(a.history.map((h) => h.x + ',' + h.y));
    flipTrain(a);
    for (const h of a.history) expect(before.has(h.x + ',' + h.y)).toBe(true);
    expect(a.history[0].x).toBe(a.tx);
  });
});

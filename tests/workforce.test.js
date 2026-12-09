/**
 * Workforce pools (R2): buildings produce only when workers can reach them. Opt-in `workforce` setting.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { setSetting } from '../js/simulation/settings.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import { recomputeWorkforce, staffingRatio, WALK_RADIUS, COMMUTER_RETENTION, recordCommuterDelivery } from '../js/simulation/workforce.js';
import { onStationSupplyDelivery } from '../js/simulation/supplyFreightBridge.js';
import { WORKER_SHARE } from '../js/simulation/cityDemand.js';
import { findStation } from '../js/simulation/state.js';
import { serializeState, parseState } from '../js/simulation/save.js';

const MINE = 'iron_mine';       // no inputs, 6 iron_ore per cycle, 110 jobs
const COTTAGE = 'cottage';      // 18 residents -> round(18 * WORKER_SHARE) = 11 workers

/** Flat map; no towns (so only the buildings under test supply workers); optional workforce setting. */
function setup({ on = true, seed = 42 } = {}) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true); // city buildings need adjacent road access (y=21 / y=20 2x2)
  if (on) setSetting(g.state, 'workforce', true);
  return g;
}

function place(g, id, x, y) {
  const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0);
  expect(r.ok).toBe(true);
  return r.building;
}

function mineRecord(g) {
  return g.state.cityBuildings.find((b) => b.buildingId === MINE);
}

describe('workforce model', () => {
  test('(1) setting off: state.workforce stays undefined and supply-chain output equals the baseline', () => {
    const off = setup({ on: false });
    place(off, COTTAGE, 15, 21);
    place(off, MINE, 20, 20);
    expect(recomputeWorkforce(off.state)).toBe(null);
    const r = tickSupplyChain(off.state, null, { force: true });
    expect(off.state.workforce).toBeUndefined();
    expect(staffingRatio(off.state, mineRecord(off).id)).toBe(1);
    // baseline: the mine produces its full 6 iron_ore with no housing at all
    const bare = setup({ on: false });
    place(bare, MINE, 20, 20);
    const rb = tickSupplyChain(bare.state, null, { force: true });
    expect(r.produced.iron_ore).toBe(6);
    expect(rb.produced.iron_ore).toBe(6);
    expect(off.state.supplyChain.shortages).toEqual([]);
  });

  test('(2) a workplace within walking distance of a residential building gets staffed', () => {
    const g = setup();
    const cottage = place(g, COTTAGE, 15, 21);
    const mine = place(g, MINE, 20, 20);
    expect(Math.abs(cottage.originX - mine.originX) + Math.abs(cottage.originY - mine.originY)).toBeLessThanOrEqual(WALK_RADIUS);
    recomputeWorkforce(g.state);
    const wf = g.state.workforce;
    expect(wf.totalWorkers).toBe(Math.round(18 * WORKER_SHARE));
    expect(wf.byBuilding[mine.id].jobs).toBe(110);
    expect(wf.byBuilding[mine.id].staffed).toBe(11);
    expect(wf.employed).toBe(11);
    expect(wf.unemployed).toBe(0);
    expect(staffingRatio(g.state, mine.id)).toBeCloseTo(11 / 110, 10);
  });

  test('(3) a workplace far from all housing and towns gets 0 staff and produces nothing', () => {
    const g = setup();
    place(g, COTTAGE, 15, 21);
    const far = place(g, MINE, 48, 20);
    recomputeWorkforce(g.state);
    expect(g.state.workforce.byBuilding[far.id]).toEqual({ jobs: 110, staffed: 0 });
    expect(staffingRatio(g.state, far.id)).toBe(0);
    const r = tickSupplyChain(g.state, null, { force: true });
    expect(r.produced.iron_ore).toBeUndefined();
    expect(g.state.supplyChain.stockpile.iron_ore || 0).toBe(0);
    const sh = g.state.supplyChain.shortages.find((s) => s.id === far.id);
    expect(sh).toBeDefined();
    expect(sh.reason).toBe('no workers');
  });

  test('(4) two stations + a vehicle visiting both link far housing and workplace (transit reach)', () => {
    const g = setup();
    place(g, COTTAGE, 15, 21);
    const far = place(g, MINE, 48, 20);
    recomputeWorkforce(g.state);
    expect(g.state.workforce.byBuilding[far.id].staffed).toBe(0);

    // bus stops on the y=22 road: x=16 covers the cottage, x=46 covers the mine (catchment radius 4)
    const a = g.buildRoadStop(16, 22, 'bus');
    const b = g.buildRoadStop(46, 22, 'bus');
    expect(a.ok && b.ok).toBe(true);
    const stA = findStation(g.state, a.stationId);
    const stB = findStation(g.state, b.stationId);
    // A vehicle whose orders visit both stations (a player vehicle: no ownerId)
    g.state.vehicles.push({ id: 900001, cargoId: 'PASS', state: 'running', orders: [{ stationId: stA.id }, { stationId: stB.id }] });

    recomputeWorkforce(g.state); // the monthly recompute
    expect(g.state.workforce.byBuilding[far.id].staffed).toBe(11);
    expect(staffingRatio(g.state, far.id)).toBeCloseTo(11 / 110, 10);
  });

  test('(5) jobs > available workers gives ratio < 1 and proportionally lower output', () => {
    const g = setup();
    // a town of 100 residents: 60 workers for the 110-job mine
    g.state.towns.push({ id: 7001, name: 'T', x: 20, y: 20, population: 100, houses: [] });
    const mine = place(g, MINE, 20, 20);
    recomputeWorkforce(g.state);
    const ratio = staffingRatio(g.state, mine.id);
    expect(ratio).toBeGreaterThan(0);
    expect(ratio).toBeLessThan(1);
    expect(ratio).toBeCloseTo(60 / 110, 10);
    const r = tickSupplyChain(g.state, null, { force: true });
    expect(r.produced.iron_ore).toBe(Math.max(1, Math.round(6 * ratio)));
    expect(r.produced.iron_ore).toBeLessThan(6);
  });

  test('(6) two identical runs give identical state.workforce', () => {
    const run = () => {
      const g = setup({ seed: 99 });
      g.state.towns.push({ id: 7002, name: 'T2', x: 30, y: 25, population: 240, houses: [] });
      place(g, COTTAGE, 15, 21);
      place(g, COTTAGE, 17, 21);
      place(g, MINE, 20, 20);
      place(g, MINE, 33, 20);
      recomputeWorkforce(g.state);
      return JSON.stringify(g.state.workforce);
    };
    const first = run();
    expect(first).toBe(run());
    expect(JSON.parse(first).totalWorkers).toBeGreaterThan(0);
  });
  test('(7) state.workforce survives a save/load round trip', () => {
    const g = setup();
    place(g, COTTAGE, 15, 21);
    const mine = place(g, MINE, 20, 20);
    recomputeWorkforce(g.state);
    const before = JSON.stringify(g.state.workforce);
    const loaded = parseState(serializeState(g.state));
    expect(JSON.stringify(loaded.workforce)).toBe(before);
    expect(staffingRatio(loaded, mine.id)).toBe(staffingRatio(g.state, mine.id));
  });

  test('(8) a coal train or stopped passenger bus does NOT satisfy workplace commuting', () => {
    const g = setup();
    place(g, COTTAGE, 15, 21);
    const far = place(g, MINE, 48, 20);
    const a = g.buildRoadStop(16, 22, 'bus');
    const b = g.buildRoadStop(46, 22, 'bus');
    expect(a.ok && b.ok).toBe(true);
    const stA = findStation(g.state, a.stationId);
    const stB = findStation(g.state, b.stationId);

    // Running coal train whose orders visit both stations must NEVER count for commuting
    g.state.vehicles.push({ id: 900010, cargoId: 'COAL', state: 'running', orders: [{ stationId: stA.id }, { stationId: stB.id }] });
    // Stopped and in-depot passenger buses must NOT count either
    g.state.vehicles.push({ id: 900011, cargoId: 'PASS', state: 'stopped', orders: [{ stationId: stA.id }, { stationId: stB.id }] });
    g.state.vehicles.push({ id: 900012, cargoId: 'PASS', state: 'depot', orders: [{ stationId: stA.id }, { stationId: stB.id }] });
    // Empty locomotive (no wagons / capacity 0) must NOT count
    g.state.vehicles.push({ id: 900013, cargoId: null, capacity: 0, state: 'running', orders: [{ stationId: stA.id }, { stationId: stB.id }] });

    recomputeWorkforce(g.state);
    expect(g.state.workforce.byBuilding[far.id].staffed).toBe(0);
    expect(staffingRatio(g.state, far.id)).toBe(0);
  });

  test('(9) unloading PASS commuters fills deliveredWorkers, boosts staffing, and decays smoothly each shift', () => {
    const g = setup();
    const far = place(g, MINE, 48, 20);
    const b = g.buildRoadStop(46, 22, 'bus');
    expect(b.ok).toBe(true);
    const stB = findStation(g.state, b.stationId);

    recomputeWorkforce(g.state);
    expect(g.state.workforce.byBuilding[far.id].staffed).toBe(0);

    // Physically unload 40 PASS commuters at the workplace bus stop
    const del = onStationSupplyDelivery(g.state, stB, 'PASS', 40);
    expect(del.credited).toBe(true);
    expect(del.resourceId).toBe('workers');
    expect(del.amount).toBe(40);
    expect(far.deliveredWorkers).toBe(40);
    expect(g.state.workforce.deliveredByBuilding[far.id]).toBe(40);

    // First shift uses all 40 delivered commuters, then decays smoothly for the next shift
    recomputeWorkforce(g.state);
    expect(g.state.workforce.byBuilding[far.id].staffed).toBe(40);
    expect(staffingRatio(g.state, far.id)).toBeCloseTo(40 / 110, 10);
    const expectedAfterFirst = Math.floor(40 * COMMUTER_RETENTION);
    expect(far.deliveredWorkers).toBe(expectedAfterFirst);
    expect(g.state.workforce.deliveredByBuilding[far.id]).toBe(expectedAfterFirst);

    // Next shift without new deliveries drops smoothly
    recomputeWorkforce(g.state);
    expect(g.state.workforce.byBuilding[far.id].staffed).toBe(expectedAfterFirst);
    expect(far.deliveredWorkers).toBe(Math.floor(expectedAfterFirst * COMMUTER_RETENTION));

    // After enough shifts with no transit, delivered pool decays all the way to 0
    for (let i = 0; i < 12; i++) recomputeWorkforce(g.state);
    expect(far.deliveredWorkers).toBe(0);
    expect(g.state.workforce.byBuilding[far.id].staffed).toBe(0);
  });

  test('(10) Republic Mode requires physically delivered commuters for distant workplaces while keeping walking radius', () => {
    const g = setup();
    setSetting(g.state, 'republicMode', true);
    place(g, COTTAGE, 15, 21);          // 11 local workers
    const nearMine = place(g, MINE, 20, 20); // within WALK_RADIUS (dist 6)
    const farMine = place(g, MINE, 48, 20);  // far outside WALK_RADIUS

    const a = g.buildRoadStop(16, 22, 'bus');
    const b = g.buildRoadStop(46, 22, 'bus');
    expect(a.ok && b.ok).toBe(true);
    const stA = findStation(g.state, a.stationId);
    const stB = findStation(g.state, b.stationId);

    // Even a running PASS bus with orders linking both stations does NOT teleport workers in Republic Mode
    g.state.vehicles.push({ id: 900020, cargoId: 'PASS', state: 'running', orders: [{ stationId: stA.id }, { stationId: stB.id }] });
    recomputeWorkforce(g.state);
    expect(g.state.workforce.byBuilding[nearMine.id].staffed).toBe(11); // walking radius preserved
    expect(g.state.workforce.byBuilding[farMine.id].staffed).toBe(0);   // distant workplace needs real deliveries

    // Physically deliver 55 PASS commuters to stB -> farMine gets staffed IMMEDIATELY before month-end recompute
    const res = recordCommuterDelivery(g.state, stB, 55);
    expect(res.delivered).toBe(55);
    expect(g.state.workforce.byBuilding[farMine.id].staffed).toBe(55);
    expect(staffingRatio(g.state, farMine.id)).toBeCloseTo(55 / 110, 10);

    // Month-end recompute preserves the delivered staffing
    recomputeWorkforce(g.state);
    expect(g.state.workforce.byBuilding[farMine.id].staffed).toBe(55);
    expect(staffingRatio(g.state, farMine.id)).toBeCloseTo(55 / 110, 10);
  });

  test('(11) recordCommuterDelivery initializes state.workforce.byBuilding immediately when called before first monthly recompute', () => {
    const g = setup();
    const far = place(g, MINE, 48, 20);
    const b = g.buildRoadStop(46, 22, 'bus');
    expect(b.ok).toBe(true);
    const stB = findStation(g.state, b.stationId);
    expect(g.state.workforce).toBeUndefined();

    const res = recordCommuterDelivery(g.state, stB, 33);
    expect(res.delivered).toBe(33);
    expect(g.state.workforce.byBuilding[far.id]).toEqual({ jobs: 110, staffed: 33 });
    expect(staffingRatio(g.state, far.id)).toBeCloseTo(33 / 110, 10);
  });
});

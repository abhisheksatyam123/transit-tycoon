/**
 * Workforce pools (R2): buildings produce only when workers can reach them. Opt-in `workforce` setting.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { setSetting } from '../js/simulation/settings.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import { recomputeWorkforce, staffingRatio, WALK_RADIUS } from '../js/simulation/workforce.js';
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
    g.state.vehicles.push({ id: 900001, orders: [{ stationId: stA.id }, { stationId: stB.id }] });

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
});

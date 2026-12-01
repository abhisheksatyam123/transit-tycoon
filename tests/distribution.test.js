/**
 * R4.1 distribution offices & warehouses (`distributionOffices` + `physicalResources` settings).
 *
 * The two logistics specs are exported from js/config/supplyBuildings.js as LOGISTICS_BUILDINGS and
 * are NOT merged into CITY_BUILDINGS yet (that one-line merge is the lead's change). Tests therefore
 * place them by passing the spec object straight to `placeCityBuilding`, which accepts a spec object
 * as well as an id (js/simulation/cityBuildings.js:88).
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { setSetting } from '../js/simulation/settings.js';
import { tickSupplyChain, recomputeStockpileAggregate } from '../js/simulation/supplyChain.js';
import {
  LOGISTICS_BUILDINGS,
  LOGISTICS_BUILDING_BY_ID,
  WAREHOUSE_CAP,
  DIST_RADIUS,
  DIST_CAPACITY,
} from '../js/config/supplyBuildings.js';
import {
  tickDistribution,
  distributionEnabled,
  getDistributionSnapshot,
} from '../js/simulation/distribution.js';
import { serializeState, parseState } from '../js/simulation/save.js';

const MINE = 'iron_mine';        // no inputs -> 6 iron_ore per cycle
const MILL = 'steel_mill';       // iron_ore 4 + coal 2 -> steel 4
const WAREHOUSE = LOGISTICS_BUILDING_BY_ID.warehouse;
const OFFICE = LOGISTICS_BUILDING_BY_ID.distribution_office;

/** Flat map with a road along y=22 (buildings at y=20/21 need it) and no towns. */
function setup({ distribution = true, physical = true, seed = 42 } = {}) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
  if (physical) setSetting(g.state, 'physicalResources', true);
  if (distribution) setSetting(g.state, 'distributionOffices', true);
  return g;
}

/** Place a city building from an id or a spec object (stage 3 = completed). */
function place(g, idOrSpec, x, y) {
  const r = placeCityBuilding(g.state, g.state.company, idOrSpec, x, y, 0);
  expect(r.ok).toBe(true);
  return r.building;
}

describe('R4.1 logistics config', () => {
  test('two logistics buildings with the expected schema and constants', () => {
    expect(LOGISTICS_BUILDINGS.length).toBe(2);
    expect(LOGISTICS_BUILDINGS.map((b) => b.id)).toEqual(['warehouse', 'distribution_office']);
    const wh = LOGISTICS_BUILDING_BY_ID.warehouse;
    expect(wh).toMatchObject({ category: 'industrial', w: 2, h: 2, requiresRoadAccess: true, storageCap: WAREHOUSE_CAP });
    expect(WAREHOUSE_CAP).toBe(400);
    expect(WAREHOUSE_CAP).toBeGreaterThan(100); // larger than the normal STORAGE_CAP
    const office = LOGISTICS_BUILDING_BY_ID.distribution_office;
    expect(office).toMatchObject({ jobs: 20, w: 2, h: 1, distRadius: DIST_RADIUS, truckCapacity: DIST_CAPACITY });
    expect(DIST_RADIUS).toBe(12);
    expect(DIST_CAPACITY).toBe(40);
    for (const b of LOGISTICS_BUILDINGS) {
      expect(Number.isInteger(b.w) && b.w >= 1).toBe(true);
      expect(Number.isInteger(b.h) && b.h >= 1).toBe(true);
      expect(b.jobs).toBeGreaterThan(0);
      expect(b.colors.wall).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(b.colors.roof).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(b.colors.accent).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(typeof b.style).toBe('string');
      expect(typeof b.industryKind).toBe('string');
    }
  });
});

describe('R4.1 distribution: off = unchanged', () => {
  test('setting off: no state.distribution, nothing moves', () => {
    const g = setup({ distribution: false });
    const office = place(g, OFFICE, 20, 21);
    const mine = place(g, MINE, 14, 20);
    place(g, MILL, 26, 20);
    mine.storage = { iron_ore: 6 };
    expect(distributionEnabled(g.state)).toBe(false);
    const r = tickDistribution(g.state, { force: true });
    expect(r.ran).toBe(false);
    expect(g.state.distribution).toBeUndefined();
    expect(mine.storage.iron_ore).toBe(6);
    expect(office.storage).toBeUndefined();
    expect(getDistributionSnapshot(g.state)).toEqual({ enabled: false, moved: {}, lastCycleMoved: 0, byOffice: {} });
  });

  test('distribution on but physical resources off: still a no-op, no state created', () => {
    const g = setup({ physical: false });
    place(g, OFFICE, 20, 21);
    const mine = place(g, MINE, 14, 20);
    mine.storage = { iron_ore: 6 };
    expect(distributionEnabled(g.state)).toBe(false);
    expect(tickDistribution(g.state, { force: true }).ran).toBe(false);
    expect(g.state.distribution).toBeUndefined();
    expect(mine.storage.iron_ore).toBe(6);
  });

  test('outside a supply-cycle tick and without force: no-op', () => {
    const g = setup();
    place(g, OFFICE, 20, 21);
    g.state.tick = 5;
    expect(tickDistribution(g.state).ran).toBe(false);
    expect(g.state.distribution).toBeUndefined();
    g.state.tick = 24;
    expect(tickDistribution(g.state).ran).toBe(true);
    expect(g.state.distribution).toBeDefined();
  });
});

describe('R4.1 distribution: local trucking', () => {
  test('iron mine -> steel mill within the radius, then the mill produces without player routes', () => {
    const g = setup();
    const office = place(g, OFFICE, 20, 21);
    const mine = place(g, MINE, 14, 20);
    const mill = place(g, MILL, 26, 20);
    mill.storage = { coal: 2 };

    tickSupplyChain(g.state, null, { force: true });
    expect(mine.storage.iron_ore).toBe(6);

    const r = tickDistribution(g.state, { force: true });
    expect(r.ran).toBe(true);
    expect(r.totalMoved).toBe(6);
    expect(r.moved).toEqual({ iron_ore: 6 });
    expect(mill.storage.iron_ore).toBe(6);
    expect(mine.storage.iron_ore).toBe(0);
    expect(g.state.distribution.moved).toEqual({ iron_ore: 6 });
    expect(g.state.distribution.lastCycleMoved).toBe(6);
    expect(g.state.distribution.byOffice[office.id]).toBe(6);

    const sup = tickSupplyChain(g.state, null, { force: true });
    expect(sup.produced.steel).toBe(4);
    expect(mill.storage.steel).toBe(4);
    expect(g.state.supplyChain.shortages.find((s) => s.id === mill.id)).toBeUndefined();
  });

  test('a producer outside DIST_RADIUS is not moved', () => {
    const g = setup();
    place(g, OFFICE, 20, 21);
    const mill = place(g, MILL, 26, 20);
    const farMine = place(g, MINE, 50, 20); // |50-20| + |20-21| = 31 > 12
    farMine.storage = { iron_ore: 6 };
    const r = tickDistribution(g.state, { force: true });
    expect(r.totalMoved).toBe(0);
    expect(mill.storage?.iron_ore || 0).toBe(0);
    expect(farMine.storage.iron_ore).toBe(6);
  });

  test('the trucking capacity caps one office per cycle, consumers in id order', () => {
    const g = setup();
    place(g, OFFICE, 20, 21);
    const mine = place(g, MINE, 14, 20);
    const millA = place(g, MILL, 24, 20);
    const millB = place(g, MILL, 28, 20);
    mine.storage = { iron_ore: 100 };
    const r = tickDistribution(g.state, { force: true });
    expect(r.totalMoved).toBe(DIST_CAPACITY); // 40, not 100
    expect(millA.storage.iron_ore).toBe(40);
    expect(millB.storage?.iron_ore || 0).toBe(0);
    expect(mine.storage.iron_ore).toBe(60);
  });
});

describe('R4.1 distribution: warehouses', () => {
  test('producer surplus goes to a warehouse, which refills a consumer in a later cycle', () => {
    const g = setup();
    place(g, OFFICE, 20, 21);
    const mine = place(g, MINE, 14, 20);
    const wh = place(g, WAREHOUSE, 30, 20);
    mine.storage = { iron_ore: 6 };

    const r1 = tickDistribution(g.state, { force: true });
    expect(r1.totalMoved).toBe(6);
    expect(wh.storage.iron_ore).toBe(6);
    expect(mine.storage.iron_ore).toBe(0);

    // A consumer appears afterwards; with no producer stock left, the warehouse refills it.
    const mill = place(g, MILL, 24, 20);
    const r2 = tickDistribution(g.state, { force: true });
    expect(r2.moved.iron_ore).toBe(6);
    expect(mill.storage.iron_ore).toBe(6);
    expect(wh.storage.iron_ore).toBe(0);
  });

  test('warehouse uses its own cap (400), not the 100-unit building cap', () => {
    const g = setup();
    place(g, OFFICE, 20, 21);
    const mine = place(g, MINE, 14, 20);
    const wh = place(g, WAREHOUSE, 30, 20);
    wh.storage = { iron_ore: 380 };
    mine.storage = { iron_ore: 100 };
    const r = tickDistribution(g.state, { force: true });
    expect(r.totalMoved).toBe(20); // room left = 400 - 380
    expect(wh.storage.iron_ore).toBe(400);
    expect(mine.storage.iron_ore).toBe(80);
  });

  test('the aggregate stockpile counts warehouse storage', () => {
    const g = setup();
    place(g, OFFICE, 20, 21);
    place(g, MINE, 14, 20);
    const wh = place(g, WAREHOUSE, 30, 20);
    wh.storage = { iron_ore: 250, coal: 30 };
    expect(recomputeStockpileAggregate(g.state).iron_ore).toBe(250);
    tickDistribution(g.state, { force: true });
    expect(g.state.supplyChain.stockpile.iron_ore).toBe(250);
    expect(g.state.supplyChain.stockpile.coal).toBe(30);
  });
});

describe('R4.1 distribution: workforce scaling', () => {
  test('capacity scales with the office staffing ratio', () => {
    const g = setup();
    setSetting(g.state, 'workforce', true);
    const office = place(g, OFFICE, 20, 21);
    const mine = place(g, MINE, 14, 20);
    const mill = place(g, MILL, 26, 20);
    mine.storage = { iron_ore: 100 };

    g.state.workforce = { byBuilding: { [office.id]: { jobs: 20, staffed: 10 } } }; // 50% -> cap 20
    const r = tickDistribution(g.state, { force: true });
    expect(r.totalMoved).toBe(20);
    expect(mill.storage.iron_ore).toBe(20);

    g.state.workforce.byBuilding[office.id] = { jobs: 20, staffed: 0 }; // unstaffed -> no trucks
    mine.storage.iron_ore = 100;
    const r2 = tickDistribution(g.state, { force: true });
    expect(r2.totalMoved).toBe(0);
    expect(mill.storage.iron_ore).toBe(20);
    expect(mine.storage.iron_ore).toBe(100);
  });
});

describe('R4.1 distribution: saves and determinism', () => {
  test('distribution stats and building storage survive a save/load round trip', () => {
    const g = setup();
    place(g, OFFICE, 20, 21);
    const mine = place(g, MINE, 14, 20);
    const wh = place(g, WAREHOUSE, 30, 20);
    mine.storage = { iron_ore: 100 };
    tickDistribution(g.state, { force: true });
    expect(wh.storage.iron_ore).toBe(DIST_CAPACITY);
    expect(g.state.distribution.lastCycleMoved).toBe(DIST_CAPACITY);

    const loaded = parseState(serializeState(g.state));
    expect(distributionEnabled(loaded)).toBe(true);
    expect(loaded.distribution).toEqual(g.state.distribution);
    const rec = loaded.cityBuildings.find((b) => b.id === wh.id);
    expect(rec.storage).toEqual({ iron_ore: DIST_CAPACITY });
  });

  test('two identical runs give identical building storages and distribution stats', () => {
    const run = () => {
      const g = setup({ seed: 7 });
      place(g, OFFICE, 20, 21);
      place(g, MINE, 14, 20);
      place(g, MILL, 26, 20);
      place(g, WAREHOUSE, 30, 20);
      for (let i = 0; i < 4; i++) {
        tickSupplyChain(g.state, null, { force: true });
        tickDistribution(g.state, { force: true });
      }
      const storages = g.state.cityBuildings.map((b) => ({ id: b.id, buildingId: b.buildingId, storage: b.storage || {} }));
      return {
        json: JSON.stringify([storages, g.state.distribution, g.state.supplyChain.stockpile]),
        total: g.state.distribution.lastCycleMoved,
      };
    };
    const first = run();
    const second = run();
    expect(first.json).toBe(second.json);
    expect(first.total).toBeGreaterThan(0);
  });
});

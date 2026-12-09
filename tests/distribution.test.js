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
import { FUEL_BUILDING_BY_ID } from '../js/config/fuelBuildings.js';
import {
  tickDistribution,
  distributionEnabled,
  strictDistributionEnabled,
  buildingsRoadConnected,
  officeFleetCapacity,
  DEFAULT_SOURCE_MIN_RATIO,
  DEFAULT_SINK_MAX_RATIO,
  getDistributionSnapshot,
} from '../js/simulation/distribution.js';
import { serializeState, parseState } from '../js/simulation/save.js';

const MINE = 'iron_mine';        // no inputs -> 6 iron_ore per cycle
const MILL = 'steel_mill';       // iron_ore 4 + coal 2 -> steel 4
const WAREHOUSE = LOGISTICS_BUILDING_BY_ID.warehouse;
const OFFICE = LOGISTICS_BUILDING_BY_ID.distribution_office;
const FUEL_DEPOT = FUEL_BUILDING_BY_ID.fuel_depot;

/** Flat map with a road along y=22 (buildings at y=20/21 need it) and no towns. */
function setup({ distribution = true, physical = true, republic = false, seed = 42 } = {}) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
  if (physical) setSetting(g.state, 'physicalResources', true);
  if (distribution) setSetting(g.state, 'distributionOffices', true);
  if (republic) setSetting(g.state, 'republicMode', true);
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
    expect(LOGISTICS_BUILDINGS.length).toBeGreaterThanOrEqual(14);
    const ids = LOGISTICS_BUILDINGS.map((b) => b.id);
    expect(ids).toContain('warehouse');
    expect(ids).toContain('distribution_office');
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

describe('Stage 4: Republic Mode road-connected, fleet-limited, threshold-balanced DOs', () => {
  test('requires road connectivity between office, source, and sink (no grass teleportation)', () => {
    const g = flatGame(42);
    g.state.towns = [];
    setSetting(g.state, 'physicalResources', true);
    setSetting(g.state, 'distributionOffices', true);
    setSetting(g.state, 'republicMode', true);
    expect(strictDistributionEnabled(g.state)).toBe(true);

    // Two separate road segments with a grass gap at x=23..24 (all within Manhattan radius 12)
    expect(g.buildRoad(12, 22, 22, 22).ok).toBe(true);
    expect(g.buildRoad(25, 22, 32, 22).ok).toBe(true);

    const office = place(g, OFFICE, 20, 21);
    office.fleet = [{ capacity: 25, operational: true }];
    const mine = place(g, MINE, 14, 20);
    const isolatedMill = place(g, MILL, 26, 20);
    mine.storage = { iron_ore: 80 };

    expect(buildingsRoadConnected(g.state.map, office, mine)).toBe(true);
    expect(buildingsRoadConnected(g.state.map, office, isolatedMill)).toBe(false);

    // Disconnected sink receives 0 despite being only 7 Manhattan tiles away
    const r1 = tickDistribution(g.state, { force: true });
    expect(r1.totalMoved).toBe(0);
    expect(isolatedMill.storage?.iron_ore || 0).toBe(0);
    expect(mine.storage.iron_ore).toBe(80);

    // Bridge the road gap -> transfers succeed
    expect(g.buildRoad(22, 22, 25, 22).ok).toBe(true);
    expect(buildingsRoadConnected(g.state.map, office, isolatedMill)).toBe(true);
    const r2 = tickDistribution(g.state, { force: true });
    expect(r2.totalMoved).toBe(25);
    expect(isolatedMill.storage.iron_ore).toBe(25);
    expect(mine.storage.iron_ore).toBe(55);
  });

  test('scales transfer capacity by operational fleet, staffing, and fuel availability', () => {
    const g = setup({ republic: true });
    setSetting(g.state, 'workforce', true);
    setSetting(g.state, 'fuelSupply', true);

    const office = place(g, OFFICE, 20, 21);
    const mine = place(g, MINE, 14, 20);
    const mill = place(g, MILL, 26, 20);
    const depot = place(g, FUEL_DEPOT, 18, 20);
    mine.storage = { iron_ore: 100 };
    g.state.workforce = { byBuilding: { [office.id]: { jobs: 20, staffed: 20 } } };

    // 0 trucks -> 0 capacity (no free teleportation)
    expect(officeFleetCapacity(g.state, office, DIST_CAPACITY)).toBe(0);
    expect(tickDistribution(g.state, { force: true }).totalMoved).toBe(0);

    // Add 1 operational bulk truck (capacity 20) in state.vehicles, but fuel depot is empty -> 0 moved
    g.state.vehicles.push({ id: 501, modelId: 'trk_bulk', kind: 'road', cargoId: 'IORE', capacity: 20, tx: 20, ty: 22, state: 'running', officeId: office.id });
    expect(officeFleetCapacity(g.state, office, DIST_CAPACITY)).toBe(20);
    expect(tickDistribution(g.state, { force: true }).totalMoved).toBe(0);

    // Stock fuel depot and drop staffing to 50% -> 20 * 0.5 = 10 units moved
    depot.storage = { fuel: 50 };
    g.state.workforce.byBuilding[office.id] = { jobs: 20, staffed: 10 };
    const r = tickDistribution(g.state, { force: true });
    expect(r.totalMoved).toBe(10);
    expect(mill.storage.iron_ore).toBe(10);
    expect(mine.storage.iron_ore).toBe(90);
  });

  test('enforces source reserve (>30%) and sink headroom (<70%) thresholds', () => {
    expect(DEFAULT_SOURCE_MIN_RATIO).toBe(0.3);
    expect(DEFAULT_SINK_MAX_RATIO).toBe(0.7);

    const g = setup({ republic: true });
    const office = place(g, OFFICE, 20, 21);
    office.trucks = 4; // 4 * 10 = 40 capacity
    const mine = place(g, MINE, 14, 20);
    const mill = place(g, MILL, 26, 20);

    // Source <= 30% (25/100) -> nothing pulled
    mine.storage = { iron_ore: 25 };
    mill.storage = { iron_ore: 0 };
    expect(tickDistribution(g.state, { force: true }).totalMoved).toBe(0);
    expect(mine.storage.iron_ore).toBe(25);

    // Source > 30% (50/100) -> pulls only 20, preserving 30% reserve
    mine.storage.iron_ore = 50;
    const r1 = tickDistribution(g.state, { force: true });
    expect(r1.totalMoved).toBe(20);
    expect(mine.storage.iron_ore).toBe(30);
    expect(mill.storage.iron_ore).toBe(20);

    // Sink at 60/100 (< 70%) -> pushes only 10, stopping cleanly at 70/100 headroom limit
    mine.storage.iron_ore = 100;
    mill.storage.iron_ore = 60;
    const r2 = tickDistribution(g.state, { force: true });
    expect(r2.totalMoved).toBe(10);
    expect(mill.storage.iron_ore).toBe(70);
    expect(mine.storage.iron_ore).toBe(90);

    // Sink >= 70% (75/100) -> pushes 0
    mill.storage.iron_ore = 75;
    const r3 = tickDistribution(g.state, { force: true });
    expect(r3.totalMoved).toBe(0);
    expect(mill.storage.iron_ore).toBe(75);
  });
});

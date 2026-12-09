/**
 * R10 Water network v1: pumps, towers and a sewage plant as a node graph. Opt-in `waterNetwork`
 * setting; off = every production ratio stays 1 and `state.waterNetwork` is never created.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { setSetting, DEFAULT_SETTINGS, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';
import { tickSupplyChain, creditBuildingStorage } from '../js/simulation/supplyChain.js';
import {
  waterEnabled,
  recomputeWaterNetwork,
  waterRatio,
  waterStatus,
  WATER_DEMAND_PER_JOB,
} from '../js/simulation/waterNetwork.js';
import {
  WATER_BUILDINGS,
  WATER_BUILDING_BY_ID,
  WATER_LINK_RANGE,
  WATER_TOWER_RADIUS,
  WATER_PUMP_CAPACITY,
  SEWAGE_PLANT_CAPACITY,
  WATER_TOWER_STORAGE_CAP,
  WATER_PUMP_ID,
  WATER_TOWER_ID,
  SEWAGE_PLANT_ID,
  SUPPLY_AND_RESEARCH_BUILDINGS,
} from '../js/config/supplyBuildings.js';
import { CITY_BUILDINGS, CITY_BUILDING_BY_ID } from '../js/config/cityBuildings.js';
import { BUILDING_RECIPES, SUPPLY_RESOURCE_BY_ID } from '../js/config/supplyChain.js';
import { serializeState, parseState } from '../js/simulation/save.js';

const PUMP = WATER_PUMP_ID;      // 'water_pump': 2x2 node, rated 600 water/cycle, no inputs
const TOWER = WATER_TOWER_ID;    // 'water_tower': 1x1 tower node, radius 8, link range 16, no jobs
const PLANT = SEWAGE_PLANT_ID;   // 'sewage_plant': 2x2 node, eats sewage 2/cycle, rated 600
const MILL = 'steel_mill';       // 3x2, 340 jobs: iron_ore 4 + coal 2 -> steel 4
const SHOP = 'corner_shop';      // 1x1, 24 jobs, no recipe: a pure consumer

/** Flat map with a road along y=22 (city buildings at y=20/21 need it), no towns. */
function setup({ on = true, seed = 42 } = {}) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(6, 22, 58, 22).ok).toBe(true);
  if (on) setSetting(g.state, 'waterNetwork', true);
  return g;
}

function place(g, id, x, y) {
  const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0, { free: true });
  expect(r.ok).toBe(true);
  return r.building;
}

/** No physical resources: the recipe buildings draw from the global stockpile. */
function stock(g, overrides = {}) {
  g.state.supplyChain = {
    stockpile: { coal: 100, iron_ore: 100, crops: 100, ...overrides },
    dailyIn: {},
    dailyOut: {},
    totalProduced: {},
    shortages: [],
    lastCycleTick: 0,
    dailyRevenue: 0,
  };
}

/** Pump at (8,20) and tower at (20,21): 13 tiles apart, within WATER_LINK_RANGE. */
function pumpAndTower(g) {
  const pump = place(g, PUMP, 8, 20);
  const tower = place(g, TOWER, 20, 21);
  return { pump, tower };
}

describe('water network config & setting', () => {
  test('waterNetwork defaults off, Republic turns it on; the three water buildings are merged', () => {
    expect(DEFAULT_SETTINGS.waterNetwork).toBe(false);
    expect(REPUBLIC_MODE_SETTINGS.waterNetwork).toBe(true);
    expect(WATER_BUILDINGS.length).toBe(3);
    expect(WATER_BUILDING_BY_ID[PUMP].waterNode).toBe('pump');
    expect(WATER_BUILDING_BY_ID[TOWER].waterNode).toBe('tower');
    expect(WATER_BUILDING_BY_ID[PLANT].waterNode).toBe('plant');
    expect(WATER_BUILDING_BY_ID[PUMP].waterCapacity).toBe(WATER_PUMP_CAPACITY);
    expect(WATER_BUILDING_BY_ID[PLANT].waterCapacity).toBe(SEWAGE_PLANT_CAPACITY);
    expect(WATER_BUILDING_BY_ID[TOWER].waterServiceRadius).toBe(WATER_TOWER_RADIUS);
    expect(WATER_BUILDING_BY_ID[PUMP].waterLinkRange).toBe(WATER_LINK_RANGE);
    expect(WATER_BUILDING_BY_ID[TOWER].waterStorageCap).toBe(WATER_TOWER_STORAGE_CAP);
    // The 9-entry supply/research catalogue (asserted in tests/supplyChainUi.test.js) is untouched.
    expect(SUPPLY_AND_RESEARCH_BUILDINGS.length).toBe(9);
    // Merged into the placeable catalogue.
    expect(CITY_BUILDINGS.length).toBeGreaterThanOrEqual(65);
    expect(CITY_BUILDING_BY_ID[PUMP]).toBe(WATER_BUILDING_BY_ID[PUMP]);
    expect(CITY_BUILDING_BY_ID[TOWER]).toBe(WATER_BUILDING_BY_ID[TOWER]);
    expect(CITY_BUILDING_BY_ID[PLANT]).toBe(WATER_BUILDING_BY_ID[PLANT]);
    // Recipes: the pump's 6/cycle is the physical stock, the rated 600 is the network supply.
    expect(BUILDING_RECIPES[PUMP].inputs).toEqual({});
    expect(BUILDING_RECIPES[PUMP].outputs).toEqual({ water: 6 });
    expect(BUILDING_RECIPES[PLANT].inputs).toEqual({ sewage: 2 });
    expect(BUILDING_RECIPES[PLANT].outputs).toEqual({});
    expect(SUPPLY_RESOURCE_BY_ID.water).toBeDefined();
    expect(SUPPLY_RESOURCE_BY_ID.sewage).toBeDefined();
    expect(WATER_DEMAND_PER_JOB).toBe(1);
  });
});

describe('water network: setting off', () => {
  test('off: no state.waterNetwork, every ratio 1, and production is identical to a world without water buildings', () => {
    const off = setup({ on: false });
    pumpAndTower(off);
    const mill = place(off, MILL, 24, 20);
    stock(off);
    expect(waterEnabled(off.state)).toBe(false);
    tickSupplyChain(off.state, null, { force: true });
    const r = tickSupplyChain(off.state, null, { force: true });
    expect(off.state.waterNetwork).toBeUndefined();
    expect(waterRatio(off.state, mill.id)).toBe(1);
    expect(waterStatus(off.state, mill.id)).toBe(null);
    expect(r.produced.steel).toBe(4);
    expect(r.produced.water).toBe(6); // the pump recipe still runs; networks do not exist

    const bare = setup({ on: false });
    place(bare, MILL, 24, 20);
    stock(bare);
    tickSupplyChain(bare.state, null, { force: true });
    const rb = tickSupplyChain(bare.state, null, { force: true });
    expect(rb.produced.steel).toBe(r.produced.steel);
    expect(bare.state.waterNetwork).toBeUndefined();
  });
});

describe('water network: coverage and production', () => {
  test('on: a consumer with no tower in reach is dry with reason "no water"', () => {
    const g = setup();
    const mill = place(g, MILL, 24, 20);
    stock(g);
    const r = tickSupplyChain(g.state, null, { force: true });
    expect(r.produced.steel).toBeUndefined();
    const sh = g.state.supplyChain.shortages.find((s) => s.id === mill.id);
    expect(sh).toBeDefined();
    expect(sh.reason).toBe('no water');
    expect(g.state.waterNetwork).toEqual({ networks: [], byBuilding: { [mill.id]: 0 }, dry: 1 });
    expect(waterRatio(g.state, mill.id)).toBe(0);
    const st = waterStatus(g.state, mill.id);
    expect(st.kind).toBe('consumer');
    expect(st.covered).toBe(false);
    expect(st.ratio).toBe(0);
  });

  test('on: a running pump + tower in reach supplies the mill (ratio 1) and production is normal', () => {
    const g = setup();
    const { pump } = pumpAndTower(g);
    const mill = place(g, MILL, 24, 20);
    stock(g);

    // Cycle 1: the pump runs (lastRan) but the network it feeds was computed before it ran, so the
    // mill is still dry for this cycle — the usual one-cycle lag of the supply chain.
    const r1 = tickSupplyChain(g.state, null, { force: true });
    expect(r1.produced.steel).toBeUndefined();
    expect(pump.lastRan).toBe(true);
    expect(r1.produced.water).toBe(6);
    expect(g.state.waterNetwork.networks).toHaveLength(1);
    expect(g.state.waterNetwork.networks[0].supply).toBe(0);

    // Cycle 2: the recompute sees last cycle's run and the mill produces normally.
    const r2 = tickSupplyChain(g.state, null, { force: true });
    expect(waterRatio(g.state, mill.id)).toBe(1);
    expect(r2.produced.steel).toBe(4);
    const net = g.state.waterNetwork.networks[0];
    expect(net.nodes).toEqual([pump.id, g.state.cityBuildings.find((b) => b.buildingId === TOWER).id]);
    expect(net.supply).toBe(WATER_PUMP_CAPACITY);
    expect(net.demand).toBe(340);
    expect(net.ratio).toBe(1);
    expect(g.state.waterNetwork.dry).toBe(0);
    const status = waterStatus(g.state, pump.id);
    expect(status.kind).toBe('pump');
    expect(status.pumping).toBe(WATER_PUMP_CAPACITY);
    expect(status.capacity).toBe(WATER_PUMP_CAPACITY);
  });

  test('on: a tower out of link range of the pump has no supply, so its consumers stay dry', () => {
    const g = setup();
    const pump = place(g, PUMP, 8, 20);
    const tower = place(g, TOWER, 32, 21); // 25 tiles from the pump > WATER_LINK_RANGE
    const mill = place(g, MILL, 28, 20);   // 5 tiles from the tower
    stock(g);
    tickSupplyChain(g.state, null, { force: true });
    const r = tickSupplyChain(g.state, null, { force: true });

    const nets = g.state.waterNetwork.networks;
    expect(nets).toHaveLength(2);
    expect(nets[0].nodes).toEqual([pump.id]);
    expect(nets[0].supply).toBe(WATER_PUMP_CAPACITY);
    expect(nets[0].demand).toBe(0);
    expect(nets[0].ratio).toBe(1);
    expect(nets[1].nodes).toEqual([tower.id]);
    expect(nets[1].supply).toBe(0);
    expect(nets[1].ratio).toBe(0);
    expect(waterRatio(g.state, mill.id)).toBe(0);
    expect(r.produced.steel).toBeUndefined();
    // The mill is covered by a tower, but that tower's network has no pump.
    expect(waterStatus(g.state, mill.id).covered).toBe(true);
    expect(g.state.waterNetwork.dry).toBe(1);
  });
});

describe('water network: shortages', () => {
  test('demand above supply scales every consumer output by supply / demand', () => {
    const g = setup();
    pumpAndTower(g);
    const millA = place(g, MILL, 14, 20); // 7 tiles from the tower
    const millB = place(g, MILL, 24, 20); // 5 tiles from the tower
    const shop = place(g, SHOP, 22, 21);  // 2 tiles from the tower, 24 jobs
    stock(g);
    tickSupplyChain(g.state, null, { force: true });
    const r = tickSupplyChain(g.state, null, { force: true });

    const net = g.state.waterNetwork.networks[0];
    expect(net.supply).toBe(WATER_PUMP_CAPACITY);
    expect(net.demand).toBe(340 + 340 + 24); // two 340-job mills + the 24-job shop
    expect(net.ratio).toBeCloseTo(600 / 704, 10);
    expect(waterRatio(g.state, millA.id)).toBeCloseTo(600 / 704, 10);
    expect(waterRatio(g.state, millB.id)).toBeCloseTo(600 / 704, 10);
    expect(waterRatio(g.state, shop.id)).toBeCloseTo(600 / 704, 10);
    // 4 base steel * 0.852... = 3 per mill (round), 6 in total, instead of 8.
    expect(r.produced.steel).toBe(6);
    expect(g.state.waterNetwork.dry).toBe(0);
  });

  test('on: a sewage plant consumes sewage from its own storage and rates its cleaning capacity', () => {
    const g = setup();
    setSetting(g.state, 'physicalResources', true);
    const plant = place(g, PLANT, 14, 20);
    creditBuildingStorage(g.state, plant, 'sewage', 4);

    // Cycle 1: the plant consumes 2 sewage and runs; the network it feeds was computed before it
    // ran, so its cleaning rating only shows from the next recompute (same one-cycle lag as pumps).
    tickSupplyChain(g.state, null, { force: true });
    expect(plant.storage.sewage).toBe(2);
    expect(plant.lastRan).toBe(true);
    expect(g.state.waterNetwork.networks[0].nodes).toEqual([plant.id]);
    expect(g.state.waterNetwork.networks[0].sewageCapacity).toBe(0);

    // Cycle 2: the recompute sees last cycle's run; the plant burns the last sewage.
    tickSupplyChain(g.state, null, { force: true });
    expect(plant.storage.sewage).toBe(0);
    expect(plant.lastRan).toBe(true);
    expect(g.state.waterNetwork.networks[0].sewageCapacity).toBe(SEWAGE_PLANT_CAPACITY);
    const status = waterStatus(g.state, plant.id);
    expect(status.kind).toBe('plant');
    expect(status.capacity).toBe(SEWAGE_PLANT_CAPACITY);
    expect(status.pumping).toBe(SEWAGE_PLANT_CAPACITY);

    // Cycle 3: without sewage the plant cannot run; its rating disappears from the next recompute.
    tickSupplyChain(g.state, null, { force: true });
    expect(plant.lastRan).toBe(false);
    const shortage = g.state.supplyChain.shortages.find((s) => s.id === plant.id);
    expect(shortage.missing).toEqual(['sewage']);
    expect(g.state.waterNetwork.networks[0].sewageCapacity).toBe(SEWAGE_PLANT_CAPACITY); // last cycle's run
    tickSupplyChain(g.state, null, { force: true });
    expect(g.state.waterNetwork.networks[0].sewageCapacity).toBe(0);
  });

  test('on: a tower reports its stored water', () => {
    const g = setup();
    const { tower } = pumpAndTower(g);
    creditBuildingStorage(g.state, tower, 'water', 25);
    tickSupplyChain(g.state, null, { force: true });
    const st = waterStatus(g.state, tower.id);
    expect(st.kind).toBe('tower');
    expect(st.stored).toBe(25);
    expect(st.capacity).toBe(WATER_TOWER_STORAGE_CAP);
  });
});

describe('water network: saves and determinism', () => {
  test('state.waterNetwork and pump.lastRan survive a save/load round trip', () => {
    const g = setup();
    const { pump } = pumpAndTower(g);
    const mill = place(g, MILL, 24, 20);
    stock(g);
    tickSupplyChain(g.state, null, { force: true });
    tickSupplyChain(g.state, null, { force: true });
    const before = JSON.stringify(g.state.waterNetwork);

    const loaded = parseState(serializeState(g.state));
    expect(waterEnabled(loaded)).toBe(true);
    expect(JSON.stringify(loaded.waterNetwork)).toBe(before);
    expect(waterRatio(loaded, mill.id)).toBe(waterRatio(g.state, mill.id));
    const rec = loaded.cityBuildings.find((b) => b.id === pump.id);
    expect(rec.lastRan).toBe(true);
  });

  test('two identical runs give identical water networks, storages and stockpiles', () => {
    const run = () => {
      const g = setup({ seed: 99 });
      pumpAndTower(g);
      place(g, MILL, 24, 20);
      place(g, SHOP, 22, 21);
      stock(g);
      for (let i = 0; i < 3; i++) tickSupplyChain(g.state, null, { force: true });
      return JSON.stringify([g.state.waterNetwork, g.state.supplyChain, g.state.cityBuildings]);
    };
    const first = run();
    expect(first).toBe(run());
    expect(JSON.parse(first)[0].networks[0].ratio).toBe(1);
  });

  test('recomputeWaterNetwork is a no-op when the setting is off', () => {
    const g = setup({ on: false });
    pumpAndTower(g);
    expect(recomputeWaterNetwork(g.state)).toBe(null);
    expect(g.state.waterNetwork).toBeUndefined();
  });
});

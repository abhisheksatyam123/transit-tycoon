/**
 * R9 Power grid v1: coal plants + substations as a node graph. Opt-in `powerGrid` setting;
 * off = every production ratio stays 1 and `state.powerGrid` is never created.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { setSetting, DEFAULT_SETTINGS } from '../js/simulation/settings.js';
import { tickSupplyChain, creditBuildingStorage } from '../js/simulation/supplyChain.js';
import {
  powerGridEnabled,
  recomputePowerGrid,
  powerRatio,
  powerStatus,
} from '../js/simulation/powerGrid.js';
import {
  POWER_BUILDINGS,
  POWER_BUILDING_BY_ID,
  POWER_LINK_RANGE,
  SUBSTATION_RADIUS,
  POWER_PLANT_CAPACITY,
  POWER_PLANT_ID,
  SUBSTATION_ID,
  SUPPLY_AND_RESEARCH_BUILDINGS,
} from '../js/config/supplyBuildings.js';
import { CITY_BUILDING_BY_ID } from '../js/config/cityBuildings.js';
import { serializeState, parseState } from '../js/simulation/save.js';

const PLANT = POWER_PLANT_ID;   // 'coal_power_plant': burns coal (recipe), 60 jobs, 400 MW
const SUB = SUBSTATION_ID;      // 'substation': 1x1 grid node, 0 jobs
const MILL = 'steel_mill';      // 3x2, 340 jobs: iron_ore 4 + coal 2 -> steel 4

/** Flat map with a road along y=22 (city buildings at y=20/21 need it), no towns. */
function setup({ on = true, seed = 42, roadTo = 58 } = {}) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(10, 22, roadTo, 22).ok).toBe(true);
  if (on) setSetting(g.state, 'powerGrid', true);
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
    stockpile: { coal: 100, iron_ore: 100, ...overrides },
    dailyIn: {},
    dailyOut: {},
    totalProduced: {},
    shortages: [],
    lastCycleTick: 0,
    dailyRevenue: 0,
  };
}

function plantAndGrid(g) {
  const plant = place(g, PLANT, 8, 19);  // 3x3, origin (8,19)
  const sub = place(g, SUB, 20, 21);     // dist 14 <= LINK_RANGE
  return { plant, sub };
}

describe('power grid config & setting', () => {
  test('powerGrid defaults off; the two power buildings are merged into the catalogue but not into the supply 9', () => {
    expect(DEFAULT_SETTINGS.powerGrid).toBe(false);
    expect(POWER_BUILDINGS.length).toBe(2);
    expect(POWER_BUILDING_BY_ID[PLANT].powerNode).toBe('plant');
    expect(POWER_BUILDING_BY_ID[SUB].powerNode).toBe('substation');
    expect(POWER_BUILDING_BY_ID[PLANT].powerCapacity).toBe(POWER_PLANT_CAPACITY);
    expect(POWER_BUILDING_BY_ID[SUB].powerServiceRadius).toBe(SUBSTATION_RADIUS);
    expect(POWER_BUILDING_BY_ID[PLANT].powerLinkRange).toBe(POWER_LINK_RANGE);
    // The 9-entry supply/research catalogue (asserted in tests/supplyChainUi.test.js) is untouched.
    expect(SUPPLY_AND_RESEARCH_BUILDINGS.length).toBe(9);
    // Merged into the placeable catalogue.
    expect(CITY_BUILDING_BY_ID[PLANT]).toBe(POWER_BUILDING_BY_ID[PLANT]);
    expect(CITY_BUILDING_BY_ID[SUB]).toBe(POWER_BUILDING_BY_ID[SUB]);
  });
});

describe('power grid: setting off', () => {
  test('off: no state.powerGrid, every ratio 1, and production is identical to a world without power buildings', () => {
    const off = setup({ on: false });
    const { plant } = plantAndGrid(off);
    const mill = place(off, MILL, 24, 20);
    stock(off);
    expect(powerGridEnabled(off.state)).toBe(false);
    // The plant recipe still consumes its coal when placed, but never changes another building's ratio.
    tickSupplyChain(off.state, null, { force: true });
    const r = tickSupplyChain(off.state, null, { force: true });
    expect(off.state.powerGrid).toBeUndefined();
    expect(powerRatio(off.state, mill.id)).toBe(1);
    expect(powerRatio(off.state, plant.id)).toBe(1);
    expect(powerStatus(off.state, mill.id)).toBe(null);
    expect(r.produced.steel).toBe(4);

    const bare = setup({ on: false });
    place(bare, MILL, 24, 20);
    stock(bare);
    tickSupplyChain(bare.state, null, { force: true });
    const rb = tickSupplyChain(bare.state, null, { force: true });
    expect(rb.produced.steel).toBe(r.produced.steel);
    expect(bare.state.powerGrid).toBeUndefined();
  });
});

describe('power grid: coverage, fuel and production', () => {
  test('on: a consumer with no substation in reach is unpowered with reason "no power"', () => {
    const g = setup();
    const mill = place(g, MILL, 24, 20);
    stock(g);
    const r = tickSupplyChain(g.state, null, { force: true });
    expect(r.produced.steel).toBeUndefined();
    const sh = g.state.supplyChain.shortages.find((s) => s.id === mill.id);
    expect(sh).toBeDefined();
    expect(sh.reason).toBe('no power');
    expect(g.state.powerGrid).toEqual({ networks: [], byBuilding: { [mill.id]: 0 }, unpowered: 1 });
    expect(powerRatio(g.state, mill.id)).toBe(0);
    const st = powerStatus(g.state, mill.id);
    expect(st.kind).toBe('consumer');
    expect(st.covered).toBe(false);
    expect(st.ratio).toBe(0);
  });

  test('on: a fuelled plant + substation in reach powers the mill (ratio 1) and production is normal', () => {
    const g = setup();
    const { plant, sub } = plantAndGrid(g);
    const mill = place(g, MILL, 24, 20);
    stock(g);

    // Cycle 1: the plant runs (lastRan); the grid it fed was computed before it ran, so the mill
    // is still unpowered for this cycle — the usual one-cycle lag of the supply chain.
    const r1 = tickSupplyChain(g.state, null, { force: true });
    expect(r1.produced.steel).toBeUndefined();
    expect(plant.lastRan).toBe(true);
    expect(g.state.powerGrid.networks).toHaveLength(1);
    expect(g.state.powerGrid.networks[0].supply).toBe(0);

    // Cycle 2: the recompute sees last cycle's run and the mill produces normally.
    const r2 = tickSupplyChain(g.state, null, { force: true });
    expect(powerRatio(g.state, mill.id)).toBe(1);
    expect(r2.produced.steel).toBe(4);
    const net = g.state.powerGrid.networks[0];
    expect(net.nodes).toEqual([plant.id, sub.id]);
    expect(net.supply).toBe(POWER_PLANT_CAPACITY);
    expect(net.demand).toBe(340);
    expect(net.ratio).toBe(1);
    expect(g.state.powerGrid.unpowered).toBe(0);
    const status = powerStatus(g.state, plant.id);
    expect(status.kind).toBe('plant');
    expect(status.generating).toBe(POWER_PLANT_CAPACITY);
    expect(status.capacity).toBe(POWER_PLANT_CAPACITY);
  });

  test('on: a plant without coal never runs, so its network generates nothing', () => {
    const g = setup();
    const { plant, sub } = plantAndGrid(g);
    const mill = place(g, MILL, 24, 20);
    stock(g, { coal: 0 });

    tickSupplyChain(g.state, null, { force: true });
    const r = tickSupplyChain(g.state, null, { force: true });
    expect(plant.lastRan).toBe(false);
    expect(r.produced.steel).toBeUndefined();
    const plantSh = g.state.supplyChain.shortages.find((s) => s.id === plant.id);
    expect(plantSh.missing).toEqual(['coal']);
    // The mill is unpowered (and also short of its own coal, checked before power like 'no workers').
    expect(powerRatio(g.state, mill.id)).toBe(0);
    const net = g.state.powerGrid.networks[0];
    expect(net.nodes).toEqual([plant.id, sub.id]);
    expect(net.supply).toBe(0);
    expect(net.ratio).toBe(0);
    expect(g.state.powerGrid.unpowered).toBe(1);
    const status = powerStatus(g.state, plant.id);
    expect(status.generating).toBe(0);
  });

  test('on: physical resources feed the plant and the mill from their own storage', () => {
    const g = setup();
    setSetting(g.state, 'physicalResources', true);
    const { plant } = plantAndGrid(g);
    const mill = place(g, MILL, 24, 20);
    creditBuildingStorage(g.state, plant, 'coal', 10);
    creditBuildingStorage(g.state, mill, 'iron_ore', 4);
    creditBuildingStorage(g.state, mill, 'coal', 2);
    tickSupplyChain(g.state, null, { force: true });
    const r = tickSupplyChain(g.state, null, { force: true });
    expect(r.produced.steel).toBe(4);
    expect(mill.storage.steel).toBe(4);
    // The plant burned 2 coal per cycle from its own storage (not the mill's).
    expect(plant.storage.coal).toBe(6);
    expect(mill.storage.coal).toBe(0);
  });
});

describe('power grid: networks by LINK_RANGE', () => {
  test('two substations within LINK_RANGE are one network; a third out of range is a separate, unpowered one', () => {
    const g = setup();
    const plant = place(g, PLANT, 8, 19);
    const a = place(g, SUB, 20, 21); // plant <-> a = 14 tiles
    const b = place(g, SUB, 36, 21); // a <-> b = 16 = LINK_RANGE
    const c = place(g, SUB, 54, 21); // b <-> c = 18 > LINK_RANGE
    const nearA = place(g, MILL, 24, 20);  // 5 tiles from a
    const nearC = place(g, MILL, 56, 20);  // 3 tiles from c
    stock(g);
    tickSupplyChain(g.state, null, { force: true });
    tickSupplyChain(g.state, null, { force: true });

    const nets = g.state.powerGrid.networks;
    expect(nets).toHaveLength(2);
    expect(nets[0].nodes).toEqual([plant.id, a.id, b.id]);
    expect(nets[0].ratio).toBe(1);
    expect(nets[1].nodes).toEqual([c.id]);
    expect(nets[1].supply).toBe(0);
    expect(nets[1].ratio).toBe(0);
    expect(powerRatio(g.state, nearA.id)).toBe(1);
    expect(powerRatio(g.state, nearC.id)).toBe(0);
    // nearC is covered by a substation, but that network has no plant.
    expect(powerStatus(g.state, nearC.id).covered).toBe(true);
    expect(g.state.powerGrid.unpowered).toBe(1);
  });
});

describe('power grid: brown-outs', () => {
  test('demand above supply scales every consumer output by supply / demand', () => {
    const g = setup();
    const { plant } = plantAndGrid(g);
    const millA = place(g, MILL, 24, 20); // 5 tiles from the substation
    const millB = place(g, MILL, 14, 20); // 7 tiles from the substation
    stock(g);
    tickSupplyChain(g.state, null, { force: true });
    const r = tickSupplyChain(g.state, null, { force: true });

    const net = g.state.powerGrid.networks[0];
    expect(net.supply).toBe(POWER_PLANT_CAPACITY);
    expect(net.demand).toBe(680); // two 340-job mills
    expect(net.ratio).toBeCloseTo(400 / 680, 10);
    expect(powerRatio(g.state, millA.id)).toBeCloseTo(400 / 680, 10);
    expect(powerRatio(g.state, millB.id)).toBeCloseTo(400 / 680, 10);
    // 4 base steel * 0.588... = 2 per mill (round), 4 in total, instead of 8.
    expect(r.produced.steel).toBe(4);
    expect(g.state.powerGrid.unpowered).toBe(0);
    expect(plant.lastRan).toBe(true);
  });
});

describe('power grid: saves and determinism', () => {
  test('state.powerGrid and plant.lastRan survive a save/load round trip', () => {
    const g = setup();
    const { plant } = plantAndGrid(g);
    const mill = place(g, MILL, 24, 20);
    stock(g);
    tickSupplyChain(g.state, null, { force: true });
    tickSupplyChain(g.state, null, { force: true });
    const before = JSON.stringify(g.state.powerGrid);

    const loaded = parseState(serializeState(g.state));
    expect(powerGridEnabled(loaded)).toBe(true);
    expect(JSON.stringify(loaded.powerGrid)).toBe(before);
    expect(powerRatio(loaded, mill.id)).toBe(powerRatio(g.state, mill.id));
    const rec = loaded.cityBuildings.find((b) => b.id === plant.id);
    expect(rec.lastRan).toBe(true);
  });

  test('two identical runs give identical power grids, storages and stockpiles', () => {
    const run = () => {
      const g = setup({ seed: 99 });
      plantAndGrid(g);
      place(g, MILL, 24, 20);
      stock(g);
      for (let i = 0; i < 3; i++) tickSupplyChain(g.state, null, { force: true });
      return JSON.stringify([g.state.powerGrid, g.state.supplyChain, g.state.cityBuildings]);
    };
    const first = run();
    expect(first).toBe(run());
    expect(JSON.parse(first)[0].networks[0].ratio).toBe(1);
  });
});

/**
 * W&R Phase A integration (T4): freight deliveries reach construction sites and warehouses.
 *
 * Covers the three systems wired together:
 *  - supplyFreightBridge.onStationSupplyDelivery priority: construction site (materialConstruction)
 *    -> recipe consumer -> warehouse (distributionOffices + physicalResources), with overflow;
 *  - supplyFreightBridge.syncSupplyStations marking station `accepts` flags for sites/warehouses;
 *  - purposefulTraffic freight_supply trucks dropping their load at a site / consumer / warehouse.
 * Settings off must leave the classic behaviour byte-identical.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  placeCityBuilding,
  tickCityBuildingConstruction,
} from '../js/simulation/cityBuildings.js';
import { setSetting } from '../js/simulation/settings.js';
import { STORAGE_CAP } from '../js/simulation/supplyChain.js';
import { waitingAmount } from '../js/simulation/stations.js';
import { LOGISTICS_BUILDING_BY_ID, WAREHOUSE_CAP } from '../js/config/supplyBuildings.js';
import {
  findWarehouseNear,
  getFreightBridgeStats,
  onStationSupplyDelivery,
  syncSupplyStations,
} from '../js/simulation/supplyFreightBridge.js';
import { serializeState, parseState } from '../js/simulation/save.js';

const OFFICE = 'office_block';  // staged 2x2 -> steel 24 + concrete 24
const AUTO = 'auto_workshop';   // consumes steel 1 -> vehicles 1
const WAREHOUSE = LOGISTICS_BUILDING_BY_ID.warehouse;

/** Flat map with a road along y=22; each setting can be toggled. */
function setup({ physical = true, material = true, distribution = true, seed = 7 } = {}) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
  if (physical) setSetting(g.state, 'physicalResources', true);
  if (material) setSetting(g.state, 'materialConstruction', true);
  if (distribution) setSetting(g.state, 'distributionOffices', true);
  return g;
}

function place(g, idOrSpec, x, y, opts = {}) {
  const r = placeCityBuilding(g.state, g.state.company, idOrSpec, x, y, 0, opts);
  expect(r.ok).toBe(true);
  return r.building;
}

function makeStation(id, x, y, kind = 'rail') {
  const kinds = { rail: false, bus: false, truck: false };
  kinds[kind] = true;
  return {
    id,
    name: `Station ${id}`,
    x,
    y,
    kinds,
    tiles: [{ x, y, kind }],
    cargo: {},
    accepts: {},
    rating: {},
    lastPickup: {},
  };
}

function tickConstruction(g, n) {
  for (let i = 0; i < n; i++) tickCityBuildingConstruction(g.state);
}

describe('Phase A integration: settings off = classic behaviour', () => {
  test('no site/warehouse wiring without the settings; the stockpile path is unchanged', () => {
    const g = setup({ physical: false, material: false, distribution: false });
    const st = makeStation(901, 20, 20, 'rail');
    g.state.stations.push(st);
    const workshop = place(g, AUTO, 22, 21);

    // A hand-made site record on an unfinished building must be inert while materialConstruction is off.
    const ghost = {
      id: 950, buildingId: OFFICE, originX: 18, originY: 20, stage: 0, progress: 0, tiles: [],
      site: { required: { steel: 24, concrete: 24 }, delivered: { steel: 0, concrete: 0 } },
    };
    g.state.cityBuildings.push(ghost);

    const sync = syncSupplyStations(g.state, { force: true });
    expect(sync.ran).toBe(true);
    // recipe behaviour untouched: auto_workshop loads its recipe output and accepts its input cargo
    expect(waitingAmount(st, 'GOOD')).toBe(1);
    expect(st.accepts.STEL).toBe(true);
    // ... but no site/warehouse cargo ids are marked accepted
    expect(st.accepts.CONC).toBeUndefined();
    expect(st.accepts.BAUX).toBeUndefined();

    const r = onStationSupplyDelivery(g.state, st, 'STEL', 12);
    expect(r).toEqual({ credited: true, resourceId: 'steel', amount: 12, stockpile: 12 });
    expect(g.state.supplyChain.stockpile.steel).toBe(12);
    expect(ghost.site.delivered).toEqual({ steel: 0, concrete: 0 });
    expect(workshop.storage).toBeUndefined();
  });
});

describe('Phase A integration: bridge -> construction sites', () => {
  test('a CONC delivery near an unfinished site credits the site and progress can advance', () => {
    const g = setup({ physical: true, material: true, distribution: false });
    const site = place(g, OFFICE, 14, 20, { staged: true });
    const st = makeStation(902, 14, 24, 'rail'); // |14-14| + |20-24| = 4 <= BRIDGE_RADIUS + 3
    g.state.stations.push(st);

    const r = onStationSupplyDelivery(g.state, st, 'CONC', 10);
    expect(r).toEqual({ credited: true, resourceId: 'concrete', amount: 10, stockpile: 10 });
    expect(site.site.delivered).toEqual({ steel: 0, concrete: 10 });

    // Steel is still missing, so the site allowance stays 0 and no work can start.
    tickConstruction(g, 200);
    expect(site.progress).toBe(0);

    const steel = onStationSupplyDelivery(g.state, st, 'STEL', 24);
    expect(steel.resourceId).toBe('steel');
    expect(steel.amount).toBe(24);
    expect(site.site.delivered.steel).toBe(24);

    // Allowance = min(steel 24/24, concrete 10/24) = 10/24 -> progress is capped there.
    tickConstruction(g, 200);
    expect(site.progress).toBeCloseTo((10 / 24) * 100, 6);
    expect(site.stage).toBeLessThan(3);

    // The rest of the concrete unblocks the rest of the build.
    const rest = onStationSupplyDelivery(g.state, st, 'CONC', 14);
    expect(rest.amount).toBe(14);
    tickConstruction(g, 300);
    expect(site.progress).toBe(100);
    expect(site.stage).toBe(3);

    expect(getFreightBridgeStats(g.state).totalDeliveredFromRail).toBe(10 + 24 + 14);
    // the site never became a recipe building, so the aggregate stockpile stays empty
    expect(g.state.supplyChain.stockpile.concrete || 0).toBe(0);
  });

  test('with materialConstruction on but physicalResources off, sites still receive deliveries', () => {
    const g = setup({ physical: false, material: true, distribution: false });
    const site = place(g, OFFICE, 14, 20, { staged: true });
    const workshop = place(g, AUTO, 18, 21);
    const st = makeStation(903, 16, 20, 'rail');
    g.state.stations.push(st);

    const r = onStationSupplyDelivery(g.state, st, 'STEL', 30);
    expect(r.credited).toBe(true);
    expect(r.resourceId).toBe('steel');
    expect(r.amount).toBe(30);
    // first (highest priority) target: the site took its 24 units
    expect(r.stockpile).toBe(24);
    expect(site.site.delivered.steel).toBe(24);
    // overflow goes to the recipe consumer through the classic global stockpile
    expect(g.state.supplyChain.stockpile.steel).toBe(6);
    expect(workshop.storage).toBeUndefined();
  });
});

describe('Phase A integration: delivery priority and overflow', () => {
  test('priority: site > recipe consumer', () => {
    const g = setup({ physical: true, material: true, distribution: false });
    const site = place(g, OFFICE, 14, 20, { staged: true });
    const workshop = place(g, AUTO, 18, 21);
    const st = makeStation(904, 16, 20, 'rail'); // site dist 2 (<= 9), workshop dist 2 (<= 6)
    g.state.stations.push(st);

    const first = onStationSupplyDelivery(g.state, st, 'STEL', 5);
    expect(first).toEqual({ credited: true, resourceId: 'steel', amount: 5, stockpile: 5 });
    expect(site.site.delivered.steel).toBe(5);
    expect(workshop.storage).toBeUndefined();

    // 30 more: the site takes its remaining 19, the consumer gets the leftover 11.
    const second = onStationSupplyDelivery(g.state, st, 'STEL', 30);
    expect(second.resourceId).toBe('steel');
    expect(second.amount).toBe(30);
    expect(site.site.delivered.steel).toBe(24);
    expect(workshop.storage.steel).toBe(11);
  });

  test('overflow: a full consumer passes the remainder to a warehouse', () => {
    const g = setup({ physical: true, material: false, distribution: true });
    const workshop = place(g, AUTO, 18, 21);
    const wh = place(g, WAREHOUSE, 22, 20);
    workshop.storage = { steel: STORAGE_CAP - 2 };
    const st = makeStation(905, 20, 20, 'rail'); // consumer dist 2, warehouse dist 2
    g.state.stations.push(st);

    const r = onStationSupplyDelivery(g.state, st, 'STEL', 10);
    expect(r.resourceId).toBe('steel');
    expect(r.amount).toBe(10);
    expect(workshop.storage.steel).toBe(STORAGE_CAP); // took 2
    expect(wh.storage.steel).toBe(8);                 // overflow 8
    expect(g.state.supplyChain.stockpile.steel).toBe(STORAGE_CAP + 8); // aggregate view
    expect(getFreightBridgeStats(g.state).totalDeliveredFromRail).toBe(10);
  });

  test('warehouse-only target: any supply resource fills the warehouse up to its 400 cap', () => {
    const g = setup({ physical: true, material: false, distribution: true });
    const wh = place(g, WAREHOUSE, 12, 20);
    const st = makeStation(906, 10, 20, 'rail');
    g.state.stations.push(st);

    const r = onStationSupplyDelivery(g.state, st, 'CONC', 30);
    expect(r).toEqual({ credited: true, resourceId: 'concrete', amount: 30, stockpile: 30 });
    expect(wh.storage.concrete).toBe(30);

    wh.storage.concrete = WAREHOUSE_CAP - 5;
    const r2 = onStationSupplyDelivery(g.state, st, 'CONC', 20);
    expect(r2.amount).toBe(5);
    expect(wh.storage.concrete).toBe(WAREHOUSE_CAP);
    expect(g.state.supplyChain.stockpile.concrete).toBe(WAREHOUSE_CAP);

    // Nothing to receive the cargo (no site, no consumer, warehouse full) -> nothing credited.
    const r3 = onStationSupplyDelivery(g.state, st, 'CONC', 20);
    expect(r3).toEqual({ credited: false, resourceId: null, amount: 0, stockpile: 0 });
  });

  test('warehouse lookup is deterministic by distance then id and respects room', () => {
    const g = setup({ physical: true, material: false, distribution: true });
    const a = place(g, WAREHOUSE, 12, 20);
    const b = place(g, WAREHOUSE, 16, 20);
    expect(findWarehouseNear(g.state, 14, 20, 'steel', Infinity)).toBe(a); // tie -> lower id
    b.storage = { steel: WAREHOUSE_CAP };
    expect(findWarehouseNear(g.state, 14, 20, 'steel', Infinity)).toBe(a);
    expect(findWarehouseNear(g.state, 14, 20, 'steel', 1)).toBeNull(); // both are 2 tiles away
  });
});

describe('Phase A integration: station accepts flags', () => {
  test('site needs and warehouse cargos are marked accepted; warehouse stock is not loaded', () => {
    const g = setup({ physical: true, material: true, distribution: true });
    const site = place(g, OFFICE, 14, 20, { staged: true });
    const wh = place(g, WAREHOUSE, 16, 20);
    wh.storage = { steel: 40 };
    const st = makeStation(907, 14, 24, 'rail');
    g.state.stations.push(st);

    const r = syncSupplyStations(g.state, { force: true });
    expect(r.ran).toBe(true);
    expect(r.bridgedStations).toBe(1);
    expect(r.loaded).toBe(0);

    // site: only the resources it still needs
    expect(st.accepts.STEL).toBe(true);
    expect(st.accepts.CONC).toBe(true);
    // warehouse: every supply cargo
    for (const cargoId of ['IORE', 'BAUX', 'COAL', 'GRAI', 'STEL', 'ALUM', 'CONC', 'ELEC', 'FOOD', 'VEHI', 'CGDS']) {
      expect(st.accepts[cargoId]).toBe(true);
    }
    // the warehouse's own stock is NOT pushed onto the station (no ping-pong with tickDistribution)
    expect(waitingAmount(st, 'STEL')).toBe(0);
    expect(wh.storage.steel).toBe(40);
    expect(site.site.delivered).toEqual({ steel: 0, concrete: 0 });
  });
});

describe('Phase A integration: saves and determinism', () => {
  function runScenario(seed) {
    const g = setup({ physical: true, material: true, distribution: true, seed });
    const st = makeStation(1, 19, 21, 'rail'); // 6 from the site (<= 9), 1 from the workshop, 6 from the warehouse
    g.state.stations.push(st);
    const site = place(g, OFFICE, 14, 20, { staged: true });
    place(g, AUTO, 18, 21);
    const wh = place(g, WAREHOUSE, 24, 20);
    syncSupplyStations(g.state, { force: true });
    onStationSupplyDelivery(g.state, st, 'CONC', 10);
    onStationSupplyDelivery(g.state, st, 'STEL', 30);   // site 24 -> consumer 6
    onStationSupplyDelivery(g.state, st, 'STEL', 100);  // consumer fills -> warehouse overflow
    tickConstruction(g, 40);
    return {
      g,
      site,
      wh,
      json: serializeState(g.state),
      summary: JSON.stringify({
        delivered: site.site.delivered,
        progress: site.progress,
        siteStage: site.stage,
        warehouse: wh.storage || {},
        accepts: st.accepts,
        stats: getFreightBridgeStats(g.state),
        stockpile: g.state.supplyChain.stockpile,
      }),
    };
  }

  test('save/load round trip keeps site deliveries, warehouse stock and bridge stats', () => {
    const { g, site, wh } = runScenario(11);
    const loaded = parseState(serializeState(g.state));
    const siteRec = loaded.cityBuildings.find((b) => b && b.id === site.id);
    const whRec = loaded.cityBuildings.find((b) => b && b.id === wh.id);
    expect(siteRec.site).toEqual(site.site);
    expect(whRec.storage).toEqual(wh.storage);
    expect(loaded.supplyFreight).toEqual(g.state.supplyFreight);
    expect(loaded.supplyChain.stockpile).toEqual(g.state.supplyChain.stockpile);
  });

  test('two identical runs serialise identically', () => {
    const a = runScenario(7);
    const b = runScenario(7);
    expect(a.json).toBe(b.json);
    expect(a.summary).toBe(b.summary);
    expect(a.site.site.delivered.concrete).toBe(10);
    expect(a.wh.storage.steel).toBeGreaterThan(0); // overflow really happened
  });
});

/**
 * R12 Customs and trade: exports leave only through a customs house, import/export prices drift
 * monthly from the seed, and the second (hard) currency. Opt-in `customs` setting; off = the
 * historical flat recipe `exportValue` revenue and no `state.customs` at all.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting } from '../js/simulation/settings.js';
import { SUPPLY_CYCLE_TICKS, tickSupplyChain, ensureSupplyChain } from '../js/simulation/supplyChain.js';
import { SUPPLY_RESOURCES, SUPPLY_RESOURCE_BY_ID } from '../js/config/supplyChain.js';
import { IMPORT_MARKUP } from '../js/simulation/constructionSites.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import { openTrade } from '../js/ui/windows/trade.js';
import {
  CUSTOMS_BUILDINGS,
  CUSTOMS_BUILDING_BY_ID,
  CUSTOMS_HOUSE_ID,
  CUSTOMS_RADIUS,
  CUSTOMS_BRIDGE_RADIUS,
  CUSTOMS_IMPORT_MARKUP,
} from '../js/config/customsBuildings.js';
import { setSetting as _setSetting, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';
import { unload, loadCargo } from '../js/simulation/orders.js';
import {
  customsEnabled,
  physicalCustomsOnly,
  BORDER_CUSTOMS_MARGIN,
  CUSTOMS_BAY_CYCLE_TICKS,
  CUSTOMS_BAY_CAPACITY,
  EXPORT_PRICE_TABLE,
  IMPORT_PRICE_TABLE,
  PRICE_DRIFT_MIN,
  PRICE_DRIFT_MAX,
  EXPORT_LOCAL_SHARE,
  isBorderTile,
  ensureBorderCustomsHouse,
  cargoToCustomsResource,
  customsBayCapacity,
  customsBayRemaining,
  consumeCustomsBay,
  computeCustomsPrices,
  refreshCustomsPrices,
  customsHouseNear,
  isCustomsStation,
  customsServingStation,
  settleExport,
  settleBuildingExport,
  settleImport,
  settleVehicleImport,
  settleVehicleExport,
  tickCustoms,
  customsStatus,
  ensureCustoms,
} from '../js/simulation/customs.js';

function makeState(opts = {}) {
  return {
    tick: opts.tick ?? SUPPLY_CYCLE_TICKS,
    seed: opts.seed ?? 7,
    date: opts.date || { year: 1950, month: 0 },
    settings: { customs: opts.customs !== false },
    company: { money: opts.money ?? 10000 },
    cityBuildings: opts.buildings || [],
    stations: opts.stations || [],
  };
}

function addHouse(s, id, x, y, stage = 3) {
  const b = { id, buildingId: CUSTOMS_HOUSE_ID, originX: x, originY: y, stage };
  s.cityBuildings.push(b);
  return b;
}

function addStation(s, id, tiles) {
  const st = { id, x: tiles[0].x, y: tiles[0].y, tiles };
  s.stations.push(st);
  return st;
}

/** Flat export fixture: an auto workshop (exportValue 650, outputs vehicles) with steel in stock. */
function exportFixture(customs, withCustomsHouse) {
  const mill = { id: 1, buildingId: 'auto_workshop', stage: 3, originX: 20, originY: 20 };
  const s = makeState({ customs, buildings: [mill], money: 0 });
  addStation(s, 1, [{ x: 22, y: 20, kind: 'rail' }]);
  if (withCustomsHouse) addHouse(s, 2, 26, 20);
  ensureSupplyChain(s).stockpile.steel = 50;
  return s;
}

describe('customs config catalogue', () => {
  test('exports one customs house spec, its lookup map and the geometry constants', () => {
    expect(CUSTOMS_RADIUS).toBe(4);
    expect(CUSTOMS_BRIDGE_RADIUS).toBe(6);
    expect(CUSTOMS_BUILDINGS.length).toBe(1);
    const spec = CUSTOMS_BUILDING_BY_ID[CUSTOMS_HOUSE_ID];
    expect(spec).toBeTruthy();
    expect(spec.id).toBe('customs_house');
    expect(spec.w).toBe(3);
    expect(spec.h).toBe(2);
    expect(spec.cost).toBe(24000);
    expect(spec.jobs).toBe(24);
    expect(spec.buildTicks).toBe(48);
    expect(spec.category).toBe('industrial');
    expect(spec.requiresRoadAccess).toBe(true);
    expect(spec.style).toBe('customs_house');
    expect(spec.industryKind).toBe('customs');
  });

  test('import markup mirrors the construction-site "pay to build" premium', () => {
    expect(CUSTOMS_IMPORT_MARKUP).toBe(IMPORT_MARKUP);
    expect(CUSTOMS_IMPORT_MARKUP).toBe(1.25);
  });
});

describe('customs setting gate', () => {
  test('off: no state.customs, tickCustoms and settleExport are no-ops', () => {
    const s = makeState({ customs: false });
    expect(customsEnabled(s)).toBe(false);
    expect(tickCustoms(s)).toBeNull();
    expect(s.customs).toBeUndefined();
    expect(settleExport(s, 'steel', 3)).toEqual({ local: 0, hard: 0, price: 0, ok: false });
    expect(settleImport(s, 'steel', 1).ok).toBe(false);
    expect(s.customs).toBeUndefined();
    expect(customsStatus(s)).toBeNull();
  });

  test('off: a fixed export fixture still earns the historical flat exportValue', () => {
    const s = exportFixture(false, true);
    const res = tickSupplyChain(s);
    expect(res.ran).toBe(true);
    expect(res.dailyRevenue).toBe(650);
    expect(s.company.money).toBe(650);
    expect(s.customs).toBeUndefined();
  });
});

describe('customs price tables', () => {
  test('two identical states produce identical prices (seed + month only)', () => {
    const a = computeCustomsPrices(makeState());
    const b = computeCustomsPrices(makeState());
    expect(a).toEqual(b);
    expect(Object.keys(a.export).length).toBe(SUPPLY_RESOURCES.length);
    expect(Object.keys(a.import).length).toBe(SUPPLY_RESOURCES.length);
  });

  test('a different month gives different prices', () => {
    const jan = computeCustomsPrices(makeState({ date: { year: 1950, month: 0 } }));
    const feb = computeCustomsPrices(makeState({ date: { year: 1950, month: 1 } }));
    expect(feb).not.toEqual(jan);
  });

  test('every drifted price is an integer inside the [0.8, 1.25] band around its base', () => {
    for (const month of [0, 1, 5, 11]) {
      const prices = computeCustomsPrices(makeState({ date: { year: 1950, month } }));
      for (const res of SUPPLY_RESOURCES) {
        for (const [side, table] of [['export', EXPORT_PRICE_TABLE], ['import', IMPORT_PRICE_TABLE]]) {
          const base = res.unitValue * (table[res.id] || 1);
          const price = prices[side][res.id];
          expect(Number.isInteger(price)).toBe(true);
          expect(price).toBeGreaterThanOrEqual(Math.ceil(base * PRICE_DRIFT_MIN));
          expect(price).toBeLessThanOrEqual(Math.floor(base * PRICE_DRIFT_MAX));
        }
      }
    }
  });

  test('refreshCustomsPrices stores once per month and reports the month key', () => {
    const s = makeState();
    const p1 = refreshCustomsPrices(s);
    expect(s.customs.monthKey).toBe(s.date.year * 12 + s.date.month);
    const p2 = refreshCustomsPrices(s);
    expect(p2).toBe(p1);
    s.date.month = 1;
    const p3 = refreshCustomsPrices(s);
    expect(p3).not.toBe(p1);
    expect(s.customs.monthKey).toBe(s.date.year * 12 + 1);
  });
});

describe('customs geometry', () => {
  test('customsHouseNear respects the Manhattan radius and ignores unfinished houses', () => {
    const s = makeState({ buildings: [] });
    addHouse(s, 5, 10, 14); // d = 4 from (10, 10)
    addHouse(s, 6, 10, 20, 2); // d = 10, and still a construction site
    expect(customsHouseNear(s, 10, 10).id).toBe(5);
    expect(customsHouseNear(s, 10, 10, 3)).toBeNull();
    expect(customsHouseNear(s, 10, 10, 4).id).toBe(5);
  });

  test('customsHouseNear breaks distance ties by lower building id', () => {
    const s = makeState({ buildings: [] });
    addHouse(s, 9, 10, 8);
    addHouse(s, 3, 10, 12);
    expect(customsHouseNear(s, 10, 10).id).toBe(3);
  });

  test('isCustomsStation covers a station tile within CUSTOMS_RADIUS', () => {
    const s = makeState();
    addHouse(s, 1, 10, 8);
    const st = addStation(s, 1, [{ x: 10, y: 12, kind: 'rail' }]); // d = 4
    expect(isCustomsStation(s, st)).toBe(true);
    expect(isCustomsStation(s, st, 3)).toBe(false);
    const far = addStation(s, 2, [{ x: 30, y: 30, kind: 'truck' }]);
    expect(isCustomsStation(s, far)).toBe(false);
  });

  test('customsServingStation requires a customs station within freight reach of the building', () => {
    const s = makeState();
    const st = addStation(s, 1, [{ x: 22, y: 20, kind: 'rail' }]);
    expect(customsServingStation(s, 20, 20)).toBeNull(); // no customs house yet
    addHouse(s, 2, 26, 20); // 4 tiles from the station tile
    expect(customsServingStation(s, 20, 20)).toBe(st);
    expect(customsServingStation(s, 28, 20)).toBe(st); // exactly CUSTOMS_BRIDGE_RADIUS tiles is served
    expect(customsServingStation(s, 29, 20)).toBeNull(); // one tile further is out of freight reach
  });
});

describe('export settlement', () => {
  test('settleExport splits the value 60/40 local/hard exactly and records the units', () => {
    const s = makeState({ money: 1000 });
    const out = settleExport(s, 'steel', 3);
    const total = out.price * 3;
    expect(out.ok).toBe(true);
    expect(out.local).toBe(Math.round(total * EXPORT_LOCAL_SHARE));
    expect(out.local + out.hard).toBe(total);
    expect(s.company.money).toBe(1000 + out.local);
    expect(s.customs.hardCurrency).toBe(out.hard);
    expect(s.customs.exports.steel).toBe(3);
    expect(s.customs.revenueLocal).toBe(out.local);
    expect(s.customs.revenueHard).toBe(out.hard);
    expect(s.customs.monthExports.steel).toBe(3);
  });

  test('settleBuildingExport blocks exports when the station is not a customs station', () => {
    const s = makeState();
    addStation(s, 1, [{ x: 22, y: 20, kind: 'rail' }]);
    const mill = { id: 7, buildingId: 'auto_workshop', stage: 3, originX: 20, originY: 20 };
    const out = settleBuildingExport(s, mill, 'vehicles', 2);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('no customs');
    expect(s.customs.blockedUnits).toBe(2);
    expect(s.customs.blockedExports.vehicles).toBe(2);
    expect(s.customs.hardCurrency).toBe(0);
  });
});

describe('import settlement', () => {
  test('settleImport spends hard currency first and then the company purse', () => {
    const s = makeState({ money: 10000 });
    ensureCustoms(s);
    const prices = refreshCustomsPrices(s);
    const price = prices.import.steel;
    s.customs.hardCurrency = 100;
    const out = settleImport(s, 'steel', 2);
    const cost = Math.round(price * 2 * CUSTOMS_IMPORT_MARKUP);
    expect(out.ok).toBe(true);
    expect(out.cost).toBe(cost);
    expect(out.hard).toBe(100);
    expect(out.local).toBe(cost - 100);
    expect(s.customs.hardCurrency).toBe(0);
    expect(s.company.money).toBe(10000 - (cost - 100));
    expect(s.customs.imports.steel).toBe(2);
  });

  test('settleImport refuses (and spends nothing) when neither purse covers the cost', () => {
    const s = makeState({ money: 10 });
    ensureCustoms(s);
    refreshCustomsPrices(s);
    s.customs.hardCurrency = 0;
    const out = settleImport(s, 'vehicles', 50);
    expect(out.ok).toBe(false);
    expect(out.cost).toBeGreaterThan(10);
    expect(s.company.money).toBe(10);
    expect(s.customs.hardCurrency).toBe(0);
    expect(s.customs.imports.vehicles).toBeUndefined();
  });

  test('settleImport pays entirely from the company when hard currency is empty', () => {
    const s = makeState({ money: 5000 });
    ensureCustoms(s);
    const price = refreshCustomsPrices(s).import.concrete;
    const cost = Math.round(price * 4 * CUSTOMS_IMPORT_MARKUP);
    const out = settleImport(s, 'concrete', 4);
    expect(out.ok).toBe(true);
    expect(out.hard).toBe(0);
    expect(s.company.money).toBe(5000 - cost);
  });
});

describe('monthly customs tick', () => {
  test('tickCustoms rolls the month up once and extra calls are free', () => {
    const s = makeState();
    const exp = settleExport(s, 'steel', 2);
    const rec = tickCustoms(s);
    expect(rec.tradeBalance.exports).toBe(2);
    expect(rec.tradeBalance.local).toBe(exp.local);
    expect(rec.tradeBalance.hard).toBe(exp.hard);
    expect(rec.monthExports).toEqual({});
    const snapshot = JSON.stringify(s.customs);
    expect(tickCustoms(s)).toBe(rec);
    expect(JSON.stringify(s.customs)).toBe(snapshot);
  });

  test('the trade balance books this month exports and imports at the next month start', () => {
    const s = makeState({ money: 10000 });
    const exp = settleExport(s, 'steel', 2);
    const imp = settleImport(s, 'coal', 1);
    s.date.month = 1;
    const rec = tickCustoms(s);
    expect(rec.tradeBalance).toEqual({
      local: exp.local,
      hard: exp.hard,
      exports: 2,
      imports: 1,
      cost: imp.cost,
      hardCost: imp.hard, // the hard-currency share of the import bill (state budget ledger)
    });
    expect(rec.monthExports).toEqual({});
    expect(rec.monthImports).toEqual({});
    expect(rec.monthImportCost).toBe(0);
  });

  test('customsStatus works before the first tick without creating state.customs', () => {
    const s = makeState();
    expect(s.customs).toBeUndefined();
    const st = customsStatus(s);
    expect(st.enabled).toBe(true);
    expect(Object.keys(st.prices.import).length).toBe(SUPPLY_RESOURCES.length);
    expect(s.customs).toBeUndefined();
  });

  test('customsStatus reports prices, purses and whether a customs house exists', () => {
    const s = makeState({ buildings: [] });
    const st = customsStatus(s);
    expect(st.enabled).toBe(true);
    expect(st.hasCustomsHouse).toBe(false);
    expect(st.hardCurrency).toBe(0);
    expect(Object.keys(st.prices.export).length).toBe(SUPPLY_RESOURCES.length);
    addHouse(s, 1, 5, 5);
    expect(customsStatus(s).customsHouses).toBe(1);
    expect(customsStatus(s).hasCustomsHouse).toBe(true);
  });
});

describe('supply chain export gate (end to end)', () => {
  test('customs on without a customs house earns nothing and books the blocked units', () => {
    const s = exportFixture(true, false);
    const res = tickSupplyChain(s);
    expect(res.ran).toBe(true);
    expect(res.dailyRevenue).toBe(0);
    expect(s.company.money).toBe(0);
    expect(s.customs.blockedExports.vehicles).toBe(1);
    expect(s.customs.lastBlocked.reason).toBe('no customs');
  });

  test('customs on with a customs house + freight station pays the drifted export price', () => {
    const s = exportFixture(true, true);
    const res = tickSupplyChain(s);
    const price = s.customs.prices.export.vehicles;
    const local = Math.round(price * 1 * EXPORT_LOCAL_SHARE);
    expect(res.dailyRevenue).toBe(local);
    expect(s.company.money).toBe(local);
    expect(s.customs.hardCurrency).toBe(price - local);
    expect(s.customs.exports.vehicles).toBe(1);
  });
});

describe('trade window registration', () => {
  test('openTrade registers the trade window and defers all state reads to build()', () => {
    let openedId = null;
    let openedOpts = null;
    const mockApp = {
      wm: {
        open(id, opts) {
          openedId = id;
          openedOpts = opts;
          return { id, opts };
        },
      },
    };
    const win = openTrade(mockApp);
    expect(win.id).toBe('trade');
    expect(openedId).toBe('trade');
    expect(openedOpts.title).toBe('Customs & Trade');
    expect(typeof openedOpts.build).toBe('function');
  });
});

describe('customs save/load', () => {
  test('state.customs survives serializeState/parseState unchanged', () => {
    const game = flatGame(11);
    setSetting(game.state, 'customs', true);
    settleExport(game.state, 'steel', 4);
    tickCustoms(game.state);
    settleImport(game.state, 'coal', 2);
    const before = JSON.parse(JSON.stringify(game.state.customs));
    const back = parseState(serializeState(game.state));
    expect(back.customs).toEqual(before);
    expect(SUPPLY_RESOURCE_BY_ID.steel.name).toBe('Steel');
  });
});

describe('Stage 2 — map-border customs placement & starter helper', () => {
  test('isBorderTile identifies tiles within margin of any map edge', () => {
    const map = { width: 32, height: 24 };
    expect(isBorderTile(map, 0, 10)).toBe(true);
    expect(isBorderTile(map, 2, 10)).toBe(true);
    expect(isBorderTile(map, 3, 10)).toBe(false);
    expect(isBorderTile(map, 28, 10)).toBe(false);
    expect(isBorderTile(map, 29, 10)).toBe(true);
    expect(isBorderTile(map, 15, 0)).toBe(true);
    expect(isBorderTile(map, 15, 2)).toBe(true);
    expect(isBorderTile(map, 15, 3)).toBe(false);
    expect(isBorderTile(map, 15, 21)).toBe(true);
    expect(isBorderTile(map, 15, 20)).toBe(false);
    expect(isBorderTile(map, -1, 0)).toBe(false);
    expect(isBorderTile(map, 32, 0)).toBe(false);
    expect(isBorderTile(map, 4, 10, 5)).toBe(true);
    expect(isBorderTile(map, 5, 10, 5)).toBe(false);
  });

  test('ensureBorderCustomsHouse places a completed border customs_house and is idempotent', () => {
    const g = flatGame(31);
    const house = ensureBorderCustomsHouse(g.state);
    expect(house).toBeTruthy();
    expect(house.buildingId).toBe(CUSTOMS_HOUSE_ID);
    expect(house.stage).toBe(3);
    expect(house.isBorder).toBe(true);
    expect(isBorderTile(g.state.map, house.originX, house.originY, BORDER_CUSTOMS_MARGIN)).toBe(true);
    expect(house.tiles.length).toBe(6); // 3x2 footprint
    for (const t of house.tiles) {
      const tile = g.state.map.tiles[t.y * g.state.map.width + t.x];
      expect(tile.building.buildingId).toBe(CUSTOMS_HOUSE_ID);
      expect(tile.building.id).toBe(house.id);
    }
    // Calling again returns the existing border customs house without duplicating.
    const again = ensureBorderCustomsHouse(g.state);
    expect(again).toBe(house);
    const houses = g.state.cityBuildings.filter((b) => b.buildingId === CUSTOMS_HOUSE_ID);
    expect(houses.length).toBe(1);
  });
});

describe('Stage 2 — physical bay throughput & Republic Mode export gate', () => {
  test('consumeCustomsBay enforces per-cycle bay capacity and resets on the next cycle', () => {
    const s = makeState({ tick: 0 });
    const st = addStation(s, 10, [{ x: 2, y: 10, kind: 'rail' }]);
    addHouse(s, 1, 1, 10);
    expect(customsBayCapacity(s, st)).toBe(CUSTOMS_BAY_CAPACITY);
    expect(customsBayRemaining(s, st)).toBe(CUSTOMS_BAY_CAPACITY);

    const r1 = consumeCustomsBay(s, 45, st);
    expect(r1.granted).toBe(45);
    expect(r1.remaining).toBe(CUSTOMS_BAY_CAPACITY - 45);
    expect(r1.throttled).toBe(0);

    const r2 = consumeCustomsBay(s, 30, st);
    expect(r2.granted).toBe(CUSTOMS_BAY_CAPACITY - 45);
    expect(r2.remaining).toBe(0);
    expect(r2.throttled).toBe(30 - (CUSTOMS_BAY_CAPACITY - 45));
    expect(s.customs.customsQueue.throttledUnits).toBe(r2.throttled);

    // Advance to the next bay cycle -> capacity resets.
    s.tick += CUSTOMS_BAY_CYCLE_TICKS;
    expect(customsBayRemaining(s, st)).toBe(CUSTOMS_BAY_CAPACITY);
    const r3 = consumeCustomsBay(s, 20, st);
    expect(r3.granted).toBe(20);
    expect(r3.throttled).toBe(0);
  });

  test('Republic Mode blocks phantom settleBuildingExport cash payouts in tickSupplyChain', () => {
    const s = exportFixture(true, true);
    s.settings.republicMode = true;
    expect(physicalCustomsOnly(s)).toBe(true);
    const res = tickSupplyChain(s);
    expect(res.ran).toBe(true);
    expect(res.dailyRevenue).toBe(0);
    expect(s.company.money).toBe(0);
    expect(s.customs).toBeUndefined();

    const direct = settleBuildingExport(s, s.cityBuildings[0], 'vehicles', 2);
    expect(direct.ok).toBe(false);
    expect(direct.reason).toBe('physical transport required');
    expect(s.company.money).toBe(0);
  });
});

describe('Stage 2 — physical vehicle import & export at Customs stations', () => {
  function makeRepublicCustomsFixture(opts = {}) {
    const g = flatGame(41);
    for (const [k, val] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, val);
    if (opts.classic) setSetting(g.state, 'republicMode', false);
    g.state.company.money = opts.money ?? 50000;
    const house = ensureBorderCustomsHouse(g.state, opts.bloc ? { bloc: opts.bloc } : null);
    const stX = Math.min(g.state.map.width - 1, house.originX + 3);
    const stY = house.originY;
    const st = {
      id: 901,
      name: 'Border Customs Terminal',
      x: stX,
      y: stY,
      kinds: { rail: true, truck: true, bus: false },
      tiles: [{ x: stX, y: stY, kind: 'rail' }],
      cargo: {},
      accepts: {},
      rating: {},
      lastPickup: {},
      arrived: {},
    };
    g.state.stations.push(st);
    const v = {
      id: 501,
      kind: 'train',
      modelId: 'eng_puffer',
      cargoId: opts.cargoId || 'STEL',
      capacity: opts.capacity ?? 20,
      load: {
        amount: opts.amount ?? 0,
        sourceX: opts.sourceX ?? 20,
        sourceY: opts.sourceY ?? 20,
        sinceTick: 0,
        fromStationId: opts.fromStationId ?? null,
      },
      orders: [{ stationId: st.id, full: false }],
      orderIndex: 0,
      profitThisYear: 0,
      age: 0,
    };
    const events = [];
    const ctx = { state: g.state, emit(ev, payload) { events.push({ ev, payload }); } };
    return { g, house, st, v, ctx, events };
  }

  test('Republic Mode vehicle loading at Customs deducts currency and loads physical cargo', () => {
    const { g, st, v, ctx } = makeRepublicCustomsFixture({ cargoId: 'STEL', capacity: 20, money: 50000, bloc: 'east' });
    expect(isCustomsStation(g.state, st)).toBe(true);
    const moneyBefore = g.state.company.money;
    const prices = refreshCustomsPrices(g.state);
    const expectedCost = Math.round(prices.import.steel * 20 * CUSTOMS_IMPORT_MARKUP);

    const loaded = loadCargo(ctx, v, st);
    expect(loaded).toBe(20);
    expect(v.load.amount).toBe(20);
    expect(v.load.fromStationId).toBe(st.id);
    expect(g.state.company.money).toBe(moneyBefore - expectedCost);
    expect(g.state.customs.imports.steel).toBe(20);
    expect(g.state.customs.monthImports.steel).toBe(20);
    expect(g.state.customs.customsQueue.usedUnits).toBe(20);
  });

  test('Republic Mode vehicle import respects funds and bay capacity bottlenecks', () => {
    const { g, st, v, ctx } = makeRepublicCustomsFixture({ cargoId: 'STEL', capacity: 80, money: 100000, bloc: 'east' });
    // Bay capacity is 60 units/cycle -> 80-capacity train can only load 60 in cycle 0.
    const first = loadCargo(ctx, v, st);
    expect(first).toBe(CUSTOMS_BAY_CAPACITY);
    expect(v.load.amount).toBe(CUSTOMS_BAY_CAPACITY);
    expect(customsBayRemaining(g.state, st)).toBe(0);

    // Same cycle: 0 more units can load.
    expect(loadCargo(ctx, v, st)).toBe(0);

    // Next bay cycle: remaining 20 units load.
    g.state.tick += CUSTOMS_BAY_CYCLE_TICKS;
    const second = loadCargo(ctx, v, st);
    expect(second).toBe(20);
    expect(v.load.amount).toBe(80);

    // With insufficient funds, nothing is loaded and no cash is spent.
    const broke = makeRepublicCustomsFixture({ cargoId: 'STEL', capacity: 20, money: 1, bloc: 'east' });
    expect(loadCargo(broke.ctx, broke.v, broke.st)).toBe(0);
    expect(broke.v.load.amount).toBe(0);
    expect(broke.g.state.company.money).toBe(1);
  });

  test('Republic Mode vehicle unloading freight at Customs sells via settleExport and credits local + hard currency', () => {
    const { g, st, v, ctx, events } = makeRepublicCustomsFixture({
      cargoId: 'COAL',
      capacity: 40,
      amount: 25,
      fromStationId: 12,
      money: 1000,
    });
    const prices = refreshCustomsPrices(g.state);
    const total = prices.export.coal * 25;
    const expectedLocal = Math.round(total * EXPORT_LOCAL_SHARE);
    const expectedHard = total - expectedLocal;

    const pay = unload(ctx, v, st);
    expect(pay).toBe(total);
    expect(v.load.amount).toBe(0);
    expect(g.state.company.money).toBe(1000 + expectedLocal);
    expect(g.state.customs.hardCurrency).toBe(expectedHard);
    expect(g.state.customs.exports.coal).toBe(25);
    expect(g.state.customs.monthExports.coal).toBe(25);
    expect(v.profitThisYear).toBe(total);
    expect(events.some((e) => e.ev === 'income' && e.payload.amount === total && e.payload.units === 25)).toBe(true);
  });

  test('Republic Mode vehicle export respects bay bottleneck and never re-exports freshly imported cargo', () => {
    const { g, st, v, ctx } = makeRepublicCustomsFixture({
      cargoId: 'STEL',
      capacity: 100,
      amount: 80,
      fromStationId: 12,
      money: 0,
    });
    // Only 60 units fit in the first bay cycle; 20 stay aboard until the next cycle.
    const pay1 = unload(ctx, v, st);
    expect(pay1).toBeGreaterThan(0);
    expect(v.load.amount).toBe(20);
    expect(g.state.customs.exports.steel).toBe(60);

    // Same cycle: bay is full, remaining 20 stay aboard.
    expect(unload(ctx, v, st)).toBe(0);
    expect(v.load.amount).toBe(20);

    // Next cycle: remaining 20 export.
    g.state.tick += CUSTOMS_BAY_CYCLE_TICKS;
    const pay2 = unload(ctx, v, st);
    expect(pay2).toBeGreaterThan(0);
    expect(v.load.amount).toBe(0);
    expect(g.state.customs.exports.steel).toBe(80);

    // Cargo loaded AT the Customs station cannot be immediately unloaded back to it.
    g.state.tick += CUSTOMS_BAY_CYCLE_TICKS;
    g.state.company.money = 50000;
    g.state.customs.hardCurrency = 50000;
    delete v._customsExportedCargo;
    expect(loadCargo(ctx, v, st)).toBe(60);
    expect(v.load.fromStationId).toBe(st.id);
    expect(unload(ctx, v, st)).toBe(0);
    expect(v.load.amount).toBe(60);
  });

  test('Classic Mode (republicMode=false) does not perform border auto-import on empty station', () => {
    const { g, st, v, ctx } = makeRepublicCustomsFixture({ classic: true, cargoId: 'STEL', capacity: 20, money: 50000 });
    const moneyBefore = g.state.company.money;
    expect(loadCargo(ctx, v, st)).toBe(0);
    expect(v.load.amount).toBe(0);
    expect(g.state.company.money).toBe(moneyBefore);
  });

  test('cargoToCustomsResource maps exact and classic cargo ids and rejects unmapped/PASS', () => {
    expect(cargoToCustomsResource('STEL')).toBe('steel');
    expect(cargoToCustomsResource('COAL')).toBe('coal');
    expect(cargoToCustomsResource('BMAT')).toBe('concrete');
    expect(cargoToCustomsResource('VEHI')).toBe('vehicles');
    expect(cargoToCustomsResource('steel')).toBe('steel');
    expect(cargoToCustomsResource('PASS')).toBeNull();
    expect(cargoToCustomsResource('UNKNOWN')).toBeNull();
    expect(settleVehicleImport(null, 'STEL', 10).ok).toBe(false);
    expect(settleVehicleExport(null, 'STEL', 10).ok).toBe(false);
  });

  test('Republic Mode customs export does NOT double-count cargo into nearby domestic warehouses or industries', () => {
    const { g, st, v, ctx } = makeRepublicCustomsFixture({
      cargoId: 'STEL',
      capacity: 40,
      amount: 20,
      fromStationId: 12,
      money: 0,
    });
    setSetting(g.state, 'distributionOffices', true);
    // Place a warehouse right next to the customs station
    g.state.cityBuildings.push({
      id: 888,
      buildingId: 'warehouse',
      originX: st.x + 1,
      originY: st.y,
      stage: 3,
      storage: {},
    });
    const pay = unload(ctx, v, st);
    expect(pay).toBeGreaterThan(0);
    expect(g.state.customs.exports.steel).toBe(20);
    // Warehouse must NOT receive exported steel
    const wh = g.state.cityBuildings.find((b) => b.id === 888);
    expect(wh.storage.steel || 0).toBe(0);
  });

  test('creditDelivery still calls onStationSupplyDelivery even when an OpenTTD industry also matches the cargo', () => {
    const g = flatGame(19);
    setSetting(g.state, 'physicalResources', true);
    setSetting(g.state, 'distributionOffices', true);
    setSetting(g.state, 'republicMode', true);
    const st = {
      id: 50,
      x: 20,
      y: 20,
      tiles: [{ x: 20, y: 20, kind: 'rail' }],
      cargo: {},
      accepts: { COAL: true },
    };
    g.state.stations.push(st);
    // OpenTTD power plant industry in catchment accepting COAL
    g.state.industries.push({ id: 901, typeId: 'power_station', name: 'Test Power Plant', x: 21, y: 20, delivered: {}, deliveredThisMonth: {} });
    g.tile(21, 20).building = { type: 'industry', industryId: 901 };
    // Domestic aggregate storage city building also in catchment (coal is aggregate class)
    const wh = { id: 902, buildingId: 'aggregate_yard', originX: 20, originY: 21, stage: 3, storage: {} };
    g.state.cityBuildings = [wh];

    const v = {
      id: 501,
      modelId: 'eng_puffer',
      kind: 'train',
      cargoId: 'COAL',
      capacity: 40,
      load: { amount: 15, fromStationId: 12, sourceX: 5, sourceY: 5, sinceTick: 0 },
      profitThisYear: 0,
      orders: [],
    };
    const ctx = { state: g.state, emit() {} };
    unload(ctx, v, st);
    expect(wh.storage.coal).toBe(15);
  });
});

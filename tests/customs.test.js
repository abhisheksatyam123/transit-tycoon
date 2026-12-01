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
import {
  customsEnabled,
  EXPORT_PRICE_TABLE,
  IMPORT_PRICE_TABLE,
  PRICE_DRIFT_MIN,
  PRICE_DRIFT_MAX,
  EXPORT_LOCAL_SHARE,
  computeCustomsPrices,
  refreshCustomsPrices,
  customsHouseNear,
  isCustomsStation,
  customsServingStation,
  settleExport,
  settleBuildingExport,
  settleImport,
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
    expect(CUSTOMS_RADIUS).toBe(8);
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
    const st = addStation(s, 1, [{ x: 10, y: 15, kind: 'rail' }]); // d = 7
    expect(isCustomsStation(s, st)).toBe(true);
    expect(isCustomsStation(s, st, 6)).toBe(false);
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

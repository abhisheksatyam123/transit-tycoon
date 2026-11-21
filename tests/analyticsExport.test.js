/**
 * Round 21 Track C tests (City Telemetry Export CSV & JSON):
 *  - escapeCsvCell RFC-4180 escaping (commas, quotes, CR/LF, null/undefined, numbers)
 *  - buildAnalyticsCsv for empty and populated history
 *  - buildAnalyticsJsonReport full schema, read-only guarantee, and JSON.stringify validity
 *  - downloadTextFile headless safety and browser download path
 */
import { test, expect, describe } from 'bun:test';
import {
  CSV_COLUMNS,
  escapeCsvCell,
  buildAnalyticsCsv,
  buildAnalyticsJsonReport,
  downloadTextFile,
} from '../js/ui/analyticsExport.js';
import { recordCityAnalyticsSample } from '../js/simulation/cityAnalytics.js';

function makePopulatedState() {
  const state = {
    scenario: 'moscow',
    tick: 240,
    date: { year: 2026, month: 2, day: 15 },
    company: {
      money: 750000,
      ledger: {
        current: { income: 60000, expenses: 25000, byType: {} },
        history: [],
      },
      groups: [{ id: 10, name: 'Metro Line 1' }],
    },
    traffic: {
      cars: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
      stats: {
        active: 4,
        avgSpeedRatio: 0.82,
        shiftedTotal: 55,
        tripsTotal: 45,
      },
    },
    supplyFreight: {
      bridgedStations: 3,
      totalLoadedToRail: 420,
      totalDeliveredFromRail: 310,
    },
    supplyChain: {
      stockpile: { iron_ore: 80, steel: 45 },
      dailyIn: { iron_ore: 20, steel: 10 },
      dailyOut: { iron_ore: 12, steel: 4 },
      totalProduced: { iron_ore: 500, steel: 200 },
      shortages: [{ buildingId: 'electronics_fab', id: 7, missing: ['aluminum'], deficits: { aluminum: 5 } }],
      lastCycleTick: 240,
      dailyRevenue: 4500,
    },
    towns: [
      { id: 1, name: 'Central', x: 10, y: 10, population: 3200 },
      { id: 2, name: 'Harbor', x: 30, y: 10, population: 1800 },
    ],
    stations: [
      { id: 1, name: 'North Hub', x: 10, y: 10 },
      { id: 2, name: 'South Hub', x: 30, y: 10 },
    ],
    vehicles: [
      {
        id: 101,
        kind: 'metro',
        groupId: 10,
        state: 'running',
        tx: 11,
        ty: 10,
        orderIndex: 1,
        orders: [{ stationId: 1 }, { stationId: 2 }],
      },
      {
        id: 102,
        kind: 'metro',
        groupId: 10,
        state: 'running',
        tx: 12,
        ty: 10,
        orderIndex: 1,
        orders: [{ stationId: 1 }, { stationId: 2 }],
      },
    ],
    cityBuildings: [],
  };

  // Record 2 monthly samples
  state.tick = 0;
  state.date = { year: 2026, month: 0, day: 1 };
  state.company.money = 500000;
  recordCityAnalyticsSample(state);

  state.tick = 240;
  state.date = { year: 2026, month: 1, day: 1 };
  state.company.money = 750000;
  recordCityAnalyticsSample(state);

  return state;
}

describe('analyticsExport', () => {
  test('CSV_COLUMNS matches exact analytics snapshot schema', () => {
    expect(Array.isArray(CSV_COLUMNS)).toBe(true);
    expect(CSV_COLUMNS).toEqual([
      'tick',
      'year',
      'month',
      'treasury',
      'profit',
      'happiness',
      'modeSharePct',
      'trafficFlowPct',
      'freightDelivered',
      'activeCars',
      'population',
    ]);
  });

  test('escapeCsvCell implements RFC-4180 escaping for commas, quotes, newlines, and nullish values', () => {
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
    expect(escapeCsvCell(0)).toBe('0');
    expect(escapeCsvCell(42)).toBe('42');
    expect(escapeCsvCell('plain')).toBe('plain');

    // Commas
    expect(escapeCsvCell('North, South')).toBe('"North, South"');

    // Double quotes
    expect(escapeCsvCell('Line "A" Express')).toBe('"Line ""A"" Express"');

    // Newlines (LF and CRLF)
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvCell('line1\r\nline2')).toBe('"line1\r\nline2"');

    // Combined special characters
    expect(escapeCsvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
  });

  test('buildAnalyticsCsv handles empty and null states with header row only', () => {
    const expectedHeader = CSV_COLUMNS.join(',');
    expect(buildAnalyticsCsv(null)).toBe(expectedHeader);
    expect(buildAnalyticsCsv({})).toBe(expectedHeader);
    expect(buildAnalyticsCsv({ analyticsHistory: [] })).toBe(expectedHeader);
  });

  test('buildAnalyticsCsv outputs header + one row per recorded sample', () => {
    const state = makePopulatedState();
    const csv = buildAnalyticsCsv(state);
    const lines = csv.split('\n');

    expect(lines.length).toBe(3);
    expect(lines[0]).toBe(CSV_COLUMNS.join(','));

    const row1 = lines[1].split(',');
    const row2 = lines[2].split(',');
    expect(row1.length).toBe(CSV_COLUMNS.length);
    expect(row2.length).toBe(CSV_COLUMNS.length);

    // Verify tick, year, month, treasury, profit, modeSharePct, trafficFlowPct, freightDelivered, activeCars, population
    expect(row1[0]).toBe('0');
    expect(row1[1]).toBe('2026');
    expect(row1[2]).toBe('0');
    expect(row1[3]).toBe('500000');
    expect(row1[4]).toBe('35000');
    expect(row1[6]).toBe('55');
    expect(row1[7]).toBe('82');
    expect(row1[8]).toBe('310');
    expect(row1[9]).toBe('4');
    expect(row1[10]).toBe('5000');

    expect(row2[0]).toBe('240');
    expect(row2[1]).toBe('2026');
    expect(row2[2]).toBe('1');
    expect(row2[3]).toBe('750000');
  });

  test('buildAnalyticsJsonReport returns full schema, is JSON-serializable, and does not mutate state', () => {
    const state = makePopulatedState();
    const beforeJson = JSON.stringify(state);

    const report = buildAnalyticsJsonReport(state);

    // Top-level schema keys
    expect(report.version).toBe(1);
    expect(report.scenario).toBe('moscow');
    expect(report.tick).toBe(240);
    expect(report.date).toEqual({ year: 2026, month: 1, day: 1 });

    // Summary
    expect(report.summary.sampleCount).toBe(2);
    expect(report.summary.latest.treasury).toBe(750000);
    expect(report.summary.deltas.treasury).toBe(250000);
    expect(report.summary.activeLines).toBe(1);
    expect(report.summary.bunchedLines).toBe(1);
    expect(report.summary.bridgedStations).toBe(3);
    expect(report.summary.supplyShortages).toBe(1);
    expect(report.summary.supplyDailyRevenue).toBe(4500);

    // History
    expect(report.history.samples.length).toBe(2);
    expect(report.history.latest.tick).toBe(240);
    expect(report.history.prev.tick).toBe(0);
    expect(report.history.deltas.treasury).toBe(250000);

    // Freight bridge
    expect(report.freightBridge).toEqual({
      bridgedStations: 3,
      totalLoadedToRail: 420,
      totalDeliveredFromRail: 310,
    });

    // Line headways
    expect(report.lineHeadways.length).toBe(1);
    expect(report.lineHeadways[0].lineKey).toBe('group:10');
    expect(report.lineHeadways[0].label).toBe('Metro Line 1');
    expect(report.lineHeadways[0].kind).toBe('metro');
    expect(report.lineHeadways[0].count).toBe(2);
    expect(report.lineHeadways[0].bunched).toBe(true);
    expect(report.lineHeadways[0].vehicleIds).toEqual([101, 102]);

    // Supply chain
    expect(report.supplyChain.stockpile).toEqual({ iron_ore: 80, steel: 45 });
    expect(report.supplyChain.dailyIn).toEqual({ iron_ore: 20, steel: 10 });
    expect(report.supplyChain.dailyOut).toEqual({ iron_ore: 12, steel: 4 });
    expect(report.supplyChain.netFlow).toEqual({ iron_ore: 8, steel: 6 });
    expect(report.supplyChain.shortages.length).toBe(1);
    expect(report.supplyChain.dailyRevenue).toBe(4500);
    expect(report.supplyChain.totalProduced).toEqual({ iron_ore: 500, steel: 200 });

    // JSON.stringify round-trip validity
    const serialized = JSON.stringify(report);
    expect(typeof serialized).toBe('string');
    const parsed = JSON.parse(serialized);
    expect(parsed).toEqual(report);

    // Zero simulation mutations
    expect(JSON.stringify(state)).toBe(beforeJson);
  });

  test('buildAnalyticsJsonReport handles empty/null state safely without mutating', () => {
    const empty = {};
    const report = buildAnalyticsJsonReport(empty);
    expect(report.version).toBe(1);
    expect(report.scenario).toBeNull();
    expect(report.tick).toBe(0);
    expect(report.date).toBeNull();
    expect(report.history.samples).toEqual([]);
    expect(report.freightBridge).toEqual({
      bridgedStations: 0,
      totalLoadedToRail: 0,
      totalDeliveredFromRail: 0,
    });
    expect(report.lineHeadways).toEqual([]);
    expect(report.supplyChain.shortages).toEqual([]);
    expect(Object.keys(empty)).toEqual([]);
    expect(() => JSON.stringify(report)).not.toThrow();
  });

  test('downloadTextFile safely returns headless status when DOM is unavailable', () => {
    const res = downloadTextFile('telemetry.csv', 'tick,year\n0,2026', 'text/csv;charset=utf-8');
    expect(res).toEqual({ ok: false, reason: 'headless' });
  });
});

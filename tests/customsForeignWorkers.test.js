import { describe, expect, test } from 'bun:test';
import {
  CARGO_TO_CUSTOMS_RESOURCE,
  EXPORT_PRICE_TABLE,
  IMPORT_PRICE_TABLE,
  FOREIGN_WORKER_WAGE_UNSKILLED,
  FOREIGN_WORKER_WAGE_SKILLED,
  cargoToCustomsResource,
  getEffectiveCustomsPrice,
  settleVehicleExport,
  settleVehicleImport,
  importForeignWorkers,
  customsStatus,
} from '../js/simulation/customs.js';
import { createCompany } from '../js/simulation/economy.js';

function makeCustomsState(overrides = {}) {
  const company = createCompany('Border Test Co.');
  company.money = 100000;
  return {
    seed: 12345,
    tick: 10,
    date: { year: 1965, month: 3, day: 1 },
    settings: { customs: true, workforce: true },
    company,
    companies: [],
    cityBuildings: [],
    industries: [],
    stations: [],
    ...overrides,
  };
}

describe('MACH (Machinery) border customs mapping & pricing', () => {
  test('maps MACH -> machinery with export/import prices and anti-arbitrage spread', () => {
    expect(CARGO_TO_CUSTOMS_RESOURCE.MACH).toBe('machinery');
    expect(cargoToCustomsResource('MACH')).toBe('machinery');
    expect(cargoToCustomsResource('machinery')).toBe('machinery');
    expect(EXPORT_PRICE_TABLE.machinery).toBe(950);
    expect(IMPORT_PRICE_TABLE.machinery).toBe(1250);

    const state = makeCustomsState();
    const expPrice = getEffectiveCustomsPrice(state, 'machinery', 'export');
    const impPrice = getEffectiveCustomsPrice(state, 'machinery', 'import');
    expect(expPrice).toBeGreaterThanOrEqual(Math.ceil(950 * 0.8));
    expect(expPrice).toBeLessThanOrEqual(Math.floor(950 * 1.25));
    expect(impPrice).toBeGreaterThanOrEqual(Math.ceil(expPrice * 1.15));
  });

  test('supports physical vehicle export and import of MACH at border customs', () => {
    const state = makeCustomsState();
    const moneyBefore = state.company.money;

    const exp = settleVehicleExport(state, 'MACH', 4);
    expect(exp.ok).toBe(true);
    expect(exp.resId).toBe('machinery');
    expect(exp.units).toBe(4);
    expect(exp.local + exp.hard).toBe(exp.price * 4);
    expect(state.company.money).toBe(moneyBefore + exp.local);
    expect(state.customs.hardCurrency).toBe(exp.hard);

    const imp = settleVehicleImport(state, 'MACH', 2);
    expect(imp.ok).toBe(true);
    expect(imp.resId).toBe('machinery');
    expect(imp.units).toBe(2);
    expect(imp.cost).toBeGreaterThan(0);
  });
});

describe('Foreign / Guest Worker Import via Border Customs', () => {
  test('rejects when customs is disabled or count is non-positive', () => {
    const offState = makeCustomsState({ settings: { customs: false, workforce: true } });
    expect(importForeignWorkers(offState, 10)).toEqual({ ok: false, error: 'Customs not enabled' });

    const onState = makeCustomsState();
    expect(importForeignWorkers(onState, 0).ok).toBe(false);
    expect(importForeignWorkers(onState, -5).ok).toBe(false);
  });

  test('deducts unskilled and skilled wages, tracks customs counters, and fills guest worker pool', () => {
    expect(FOREIGN_WORKER_WAGE_UNSKILLED).toBe(450);
    expect(FOREIGN_WORKER_WAGE_SKILLED).toBe(1100);

    const state = makeCustomsState();
    const startMoney = state.company.money;

    const r1 = importForeignWorkers(state, 10, { skilled: false });
    expect(r1).toEqual({
      ok: true,
      count: 10,
      skilled: false,
      cost: 4500,
      seatsCredited: 0,
    });
    expect(state.company.money).toBe(startMoney - 4500);
    expect(state.company.ledger.current.expenses).toBe(4500);
    expect(state.customs.foreignWorkersImported).toBe(10);
    expect(state.customs.foreignWagesPaid).toBe(4500);
    expect(state.customs.foreignWorkerPool).toBe(10);

    const r2 = importForeignWorkers(state, 10, { skilled: true });
    expect(r2).toEqual({
      ok: true,
      count: 10,
      skilled: true,
      cost: 11000,
      seatsCredited: 0,
    });
    expect(state.company.money).toBe(startMoney - 15500);
    expect(state.customs.foreignWorkersImported).toBe(20);
    expect(state.customs.foreignWagesPaid).toBe(15500);
    expect(state.customs.foreignWorkerPool).toBe(20);

    const status = customsStatus(state);
    expect(status.foreignWorkersImported).toBe(20);
    expect(status.foreignWagesPaid).toBe(15500);
    expect(status.foreignWorkerPool).toBe(20);
  });

  test('rejects when company has insufficient funds without mutating state', () => {
    const state = makeCustomsState();
    state.company.money = 1000;

    const res = importForeignWorkers(state, 10, { skilled: false });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Insufficient funds');
    expect(state.company.money).toBe(1000);
    expect(state.customs).toBeUndefined();
  });

  test('credits commuterSeatsThisMonth += count * 4 to industries covered by opts.station', () => {
    const state = makeCustomsState({
      industries: [
        { id: 'ind_1', typeId: 'coal_mine', x: 10, y: 10, w: 3, h: 3, commuterSeatsThisMonth: 0 },
        { id: 'ind_2', typeId: 'steel_mill', x: 12, y: 11, w: 3, h: 3, commuterSeatsThisMonth: 5 },
        { id: 'ind_far', typeId: 'iron_mine', x: 50, y: 50, w: 3, h: 3, commuterSeatsThisMonth: 0 },
      ],
    });
    const station = {
      id: 'st_border',
      tiles: [{ x: 11, y: 11, kind: 'bus', radius: 3 }],
    };

    const res = importForeignWorkers(state, 10, { skilled: true, station });
    expect(res).toEqual({
      ok: true,
      count: 10,
      skilled: true,
      cost: 11000,
      seatsCredited: 40,
    });
    expect(state.industries[0].commuterSeatsThisMonth).toBe(20);
    expect(state.industries[1].commuterSeatsThisMonth).toBe(25);
    expect(state.industries[2].commuterSeatsThisMonth).toBe(0);
    expect(state.customs.foreignWorkerPool).toBe(0);
    expect(state.customs.foreignWorkersImported).toBe(10);
    expect(state.customs.foreignWagesPaid).toBe(11000);
  });
});

describe('Singularity export revenue linkage in settleVehicleExport', () => {
  test('credits existing state.singularity.totalSalesRevenue and productsSold on vehicle export', () => {
    const state = makeCustomsState({
      singularity: {
        stageIndex: 1,
        achieved: false,
        totalSalesRevenue: 500,
        productsSold: { MACH: 2 },
        unlockedStages: ['precision_machinery'],
      },
    });

    const exp = settleVehicleExport(state, 'MACH', 5);
    expect(exp.ok).toBe(true);
    const revenue = exp.local + exp.hard;
    expect(revenue).toBeGreaterThan(0);
    expect(state.singularity.totalSalesRevenue).toBe(500 + revenue);
    expect(state.singularity.productsSold.MACH).toBe(7);
  });

  test('lazily initializes state.singularity when singularityMode setting is true', () => {
    const state = makeCustomsState({
      settings: { customs: true, singularityMode: true },
    });
    expect(state.singularity).toBeUndefined();

    const exp = settleVehicleExport(state, 'STEL', 10);
    expect(exp.ok).toBe(true);
    expect(state.singularity).toBeDefined();
    expect(state.singularity.totalSalesRevenue).toBe(exp.local + exp.hard);
    expect(state.singularity.productsSold.STEL).toBe(10);
  });

  test('does not create state.singularity when singularityMode is off and state.singularity is absent', () => {
    const state = makeCustomsState();
    const exp = settleVehicleExport(state, 'STEL', 5);
    expect(exp.ok).toBe(true);
    expect(state.singularity).toBeUndefined();
  });
});

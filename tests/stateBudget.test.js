/**
 * R13 State budget (stateBudget.js): the monthly ledger in both currencies, the cash move (`cashNet`), the loan
 * machinery, the bankruptcy counter and save/load determinism. Fixtures are hand-built plain-JSON states (no Game)
 * except the save tests, which need a real serialisable state.
 */
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import { monthlyTaxIncome } from '../js/simulation/cityBudget.js';
import { serviceUpkeep } from '../js/simulation/serviceUpkeep.js';
import { monthlyLoanInterest } from '../js/simulation/economy.js';
import {
  stateBudgetEnabled, budgetMonth, budgetSummary, budgetWages, budgetRetail, budgetUtilities, budgetInterest,
  budgetTrade, noteBudgetSupplyTick, staffedWorkers, budgetHappinessDelta, budgetWarnings, ensureStateBudget,
  borrow, repayBudgetLoan, customsHard,
  WAGE_PER_WORKER_MONTH, WAGE_OCCUPANCY_DEFAULT, RETAIL_MARGIN, LOAN_INTEREST_RATE_MONTH, BANKRUPT_GRACE_MONTHS,
  HARD_CURRENCY_DEBT_LIMIT, BANKRUPT_HAPPINESS_PENALTY, BUDGET_HISTORY_MONTHS,
} from '../js/simulation/stateBudget.js';

/** Hand-built state: a company purse, settings and the city-building lists the ledger reads. */
function makeState(opts = {}) {
  const state = {
    date: opts.date || { year: 1950, month: 0, day: 1 },
    settings: { stateBudget: true, ...(opts.settings || {}) },
    company: {
      money: opts.money ?? 100000,
      loan: opts.loan ?? 50000,
      maxLoan: opts.maxLoan ?? 300000,
      ledger: { current: { income: 0, expenses: 0, byType: { ...(opts.commerce ? { commerce: opts.commerce } : {}) } }, history: [] },
    },
    cityBuildings: opts.cityBuildings || [],
    towns: opts.towns || [],
    stations: opts.stations || [],
  };
  if (opts.workforce) state.workforce = opts.workforce;
  if (opts.citizenNeeds) state.citizenNeeds = opts.citizenNeeds;
  if (opts.supplyChain) state.supplyChain = opts.supplyChain;
  if (opts.customs) state.customs = opts.customs;
  return state;
}

/** A rich fixture with every ledger line non-zero (see the formula test). */
function richState() {
  return makeState({
    settings: { workforce: true, citizenNeeds: true, cityTaxes: true, cityTaxRate: 10, serviceUpkeep: true },
    commerce: 500,
    workforce: { byBuilding: { 1: { jobs: 10, staffed: 8 } } },
    citizenNeeds: { food: { supplied: 10 }, goods: { supplied: 5 } },
    cities: null,
    cityBuildings: [
      { id: 1, buildingId: 'clinic', category: 'civic', stage: 3, cost: 20000 },
      { id: 2, buildingId: 'coal_power_plant', category: 'industrial', stage: 3 },
    ],
    towns: [{ id: 0, x: 50, y: 50, population: 1000 }],
    stations: [{ x: 50, y: 50 }],
  });
}

const months = (state, n) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    state.date.month += 1;
    out.push(budgetMonth(state));
  }
  return out;
};

describe('state budget: setting gate', () => {
  test('off: no record, budgetMonth no-ops, money untouched, summary null', () => {
    const state = makeState({ settings: { stateBudget: false }, commerce: 500 });
    const money0 = state.company.money;
    expect(stateBudgetEnabled(state)).toBe(false);
    expect(budgetMonth(state)).toBeNull();
    expect(state.stateBudget).toBeUndefined();
    expect(state.company.money).toBe(money0);
    expect(budgetSummary(state)).toBeNull();
    expect(budgetHappinessDelta(state)).toBe(0);
  });

  test('on: ensureStateBudget fills an old-save record without losing it', () => {
    const state = makeState();
    state.stateBudget = { bankrupt: true, custom: 7 };
    const rec = ensureStateBudget(state);
    expect(rec.bankrupt).toBe(true);
    expect(rec.custom).toBe(7);
    expect(rec.monthKey).toBe(-1);
    expect(Array.isArray(rec.history)).toBe(true);
  });
});

describe('state budget: ledger lines', () => {
  test('wages = staffed workers x rate when workforce is on; jobs x occupancy when off', () => {
    const on = makeState({ settings: { workforce: true }, workforce: { byBuilding: { 1: { jobs: 9, staffed: 3 } } } });
    expect(staffedWorkers(on)).toBe(3);
    expect(budgetWages(on)).toBe(3 * WAGE_PER_WORKER_MONTH);

    const off = makeState({
      settings: { workforce: false },
      cityBuildings: [{ id: 1, buildingId: 'corner_shop', category: 'commercial', stage: 3 }],
      workforce: { byBuilding: { 1: { jobs: 9, staffed: 3 } } }, // stale record must be ignored when off
    });
    expect(staffedWorkers(off)).toBe(Math.round(24 * WAGE_OCCUPANCY_DEFAULT)); // corner_shop jobs = 24
    expect(budgetWages(off)).toBe(Math.round(24 * WAGE_OCCUPANCY_DEFAULT) * WAGE_PER_WORKER_MONTH);
  });

  test('retail = supplied shop units x unitValue x margin (citizenNeeds only)', () => {
    const state = makeState({
      settings: { citizenNeeds: true },
      citizenNeeds: { food: { supplied: 10 }, goods: { supplied: 5 } },
    });
    // packaged_food unitValue 110, consumer_goods 260 (config/supplyChain.js)
    expect(budgetRetail(state)).toBe(Math.round((10 * 110 + 5 * 260) * RETAIL_MARGIN));
    expect(budgetRetail(makeState({ settings: { citizenNeeds: false }, citizenNeeds: { food: { supplied: 10 }, goods: { supplied: 5 } } }))).toBe(0);
    expect(budgetRetail(makeState({ settings: { citizenNeeds: true } }))).toBe(0);
  });

  test('utilities = completed power/water buildings at 1% of build cost', () => {
    const state = makeState({
      cityBuildings: [
        { id: 1, buildingId: 'coal_power_plant', stage: 3 }, // cost 48000
        { id: 2, buildingId: 'water_tower', stage: 3 },     // cost 8000
        { id: 3, buildingId: 'coal_power_plant', stage: 1 }, // unfinished: no upkeep
        { id: 4, buildingId: 'steel_mill', stage: 3 },       // industry, not a utility
      ],
    });
    expect(budgetUtilities(state)).toBe(480 + 80);
    expect(budgetUtilities(makeState())).toBe(0);
  });

  test('taxes and upkeep come from cityBudget/serviceUpkeep; interest from the loan', () => {
    const state = richState();
    const rec = budgetMonth(state);
    expect(rec.income.taxes).toBe(monthlyTaxIncome(state));
    expect(rec.expense.upkeep).toBe(serviceUpkeep(state));
    // Same formula companyManager.js charges (loanInterestRate setting), so the settled line is the real cash.
    expect(rec.expense.interest).toBe(Math.round(monthlyLoanInterest(state, 50000)));
    expect(budgetInterest(state, 0)).toBe(0);
    expect(budgetInterest(state, 100000)).toBe(Math.round(monthlyLoanInterest(state, 100000)));
    // A bare fixture without settings falls back to LOAN_INTEREST_RATE_MONTH.
    expect(budgetInterest({}, 100000)).toBe(Math.round(100000 * LOAN_INTEREST_RATE_MONTH));
  });

  test('trade comes from the month commerce ledger or the supply-tick accumulator', () => {
    const fromLedger = makeState({ commerce: 500 });
    expect(budgetTrade(fromLedger)).toBe(500);

    const state = makeState({ supplyChain: { dailyRevenue: 30 } });
    expect(budgetTrade(state)).toBe(0);
    expect(noteBudgetSupplyTick(state)).toBe(30);
    state.supplyChain.dailyRevenue = 70;
    expect(noteBudgetSupplyTick(state)).toBe(100);
    expect(budgetTrade(state)).toBe(100);
    const rec = budgetMonth(state);
    expect(rec.income.trade).toBe(100);
    expect(state.stateBudget.tradeAccum).toBe(0); // booked, accumulator reset
    expect(noteBudgetSupplyTick(makeState({ settings: { stateBudget: false }, supplyChain: { dailyRevenue: 5 } }))).toBe(0);
  });

  test('customsHard reads last month\'s customs rollup and the hard purse', () => {
    expect(customsHard(makeState())).toEqual({ income: 0, expense: 0, balance: null });
    // tradeBalance is what tickCustoms rolled up for the month just ended; hardCurrency is the purse.
    expect(customsHard(makeState({ customs: { tradeBalance: { hard: 900, hardCost: 300 }, hardCurrency: 600 } })))
      .toEqual({ income: 900, expense: 300, balance: 600 });
    // Cumulative counters (revenueHard) are lifetime totals and must not be read as a month.
    expect(customsHard(makeState({ customs: { revenueHard: 5000 } })))
      .toEqual({ income: 0, expense: 0, balance: null });
  });
});

describe('state budget: the balance', () => {
  test('net = income - expense; cashNet subtracts the lines the monthly pass settles; money moves by cashNet', () => {
    const state = richState();
    const money0 = state.company.money;
    const rec = budgetMonth(state);

    const incomeTotal = rec.income.trade + rec.income.retail + rec.income.taxes + rec.income.other;
    const expenseTotal = rec.expense.wages + rec.expense.upkeep + rec.expense.utilities + rec.expense.interest + rec.expense.other;
    expect(incomeTotal).toBe(500 + 840 + monthlyTaxIncome(state));
    const interest = Math.round(monthlyLoanInterest(state, 50000));
    expect(expenseTotal).toBe(8 * WAGE_PER_WORKER_MONTH + 200 + 480 + interest);
    expect(rec.net).toBe(incomeTotal - expenseTotal);
    expect(rec.settled).toEqual({ trade: 500, taxes: monthlyTaxIncome(state), upkeep: 200, interest });
    // cashNet removes the settled lines' signed contribution: - trade - taxes (credited) + upkeep + interest (charged)
    expect(rec.cashNet).toBe(rec.net - rec.income.trade - rec.income.taxes + rec.expense.upkeep + rec.expense.interest);
    expect(rec.cashNet).toBe(rec.income.retail - rec.expense.wages - rec.expense.utilities); // only the un-settled lines move
    expect(rec.cashNet).toBe(840 - 96 - 480);
    expect(state.company.money - money0).toBe(rec.cashNet);
    expect(rec.balance.local).toBe(state.company.money);
    expect(rec.balance.hard).toBe(0); // no customs, no hard debt
  });

  test('monthly self-gate: two calls in one month return the same record and charge once', () => {
    const state = richState();
    const first = budgetMonth(state);
    const money1 = state.company.money;
    const second = budgetMonth(state);
    expect(second).toBe(first);
    expect(state.company.money).toBe(money1);
    expect(state.stateBudget.history.length).toBe(1);

    state.date.month = 1;
    const third = budgetMonth(state);
    expect(third).not.toBe(first);
    expect(state.stateBudget.history.length).toBe(2);
    expect(state.stateBudget.monthKey).toBe(1950 * 12 + 1);
  });

  test('the hard-currency side is booked separately from the local balance', () => {
    const state = makeState({ customs: { tradeBalance: { hard: 900, hardCost: 300 }, hardCurrency: 600 } });
    const rec = budgetMonth(state);
    expect(rec.hard).toEqual({ income: 900, expense: 300, net: 600 });
    expect(rec.balance.hard).toBe(600); // purse 600 - no hard debt
    // interest is settled elsewhere, so this month's cash move is 0: the local purse is untouched
    expect(state.company.money).toBe(100000);
  });
});

describe('state budget: loans', () => {
  test('borrow() moves exactly the amount (local) and respects the loan cap', () => {
    const state = makeState();
    const r = borrow(state, 5000);
    expect(r.ok).toBe(true);
    expect(state.company.loan).toBe(55000);
    expect(state.company.money).toBe(105000);
    const tooMuch = borrow(state, 1e9);
    expect(tooMuch.ok).toBe(false);
    expect(state.company.loan).toBe(55000);
    expect(borrow(state, 0).ok).toBe(false);
  });

  test('borrow(..., "hard") refuses without customs (no hard-currency account)', () => {
    const state = makeState();
    expect(borrow(state, 12000, 'hard').ok).toBe(false);
    expect(state.stateBudget ? state.stateBudget.hardDebt || 0 : 0).toBe(0);
  });

  test('borrow(..., "hard") credits the customs purse and raises hardDebt without touching the local purse', () => {
    const state = makeState({ customs: { hardCurrency: 1000 } });
    const r = borrow(state, 12000, 'hard');
    expect(r.ok).toBe(true);
    expect(state.stateBudget.hardDebt).toBe(12000);
    expect(state.customs.hardCurrency).toBe(13000);
    expect(state.company.money).toBe(100000);
    expect(state.company.loan).toBe(50000);
  });

  test('repayBudgetLoan reverses a loan exactly and never goes below zero', () => {
    const state = makeState();
    borrow(state, 20000);
    const r = repayBudgetLoan(state, 5000);
    expect(r.ok).toBe(true);
    expect(state.company.loan).toBe(65000);
    expect(state.company.money).toBe(115000);

    const all = repayBudgetLoan(state, 1e9);
    expect(all.ok).toBe(true);
    expect(state.company.loan).toBe(0);
    expect(state.company.money).toBe(50000); // pays only the debt (115000 - 65000)
    expect(repayBudgetLoan(state, 1000).ok).toBe(false); // nothing left to repay
  });

  test('repaying hard debt clears the over-limit flag', () => {
    const state = makeState({ customs: { hardCurrency: 0 } });
    borrow(state, HARD_CURRENCY_DEBT_LIMIT, 'hard');
    // Simulate capitalized interest pushing hardDebt over HARD_CURRENCY_DEBT_LIMIT (Wave 19 caps direct borrow())
    state.stateBudget.hardDebt = HARD_CURRENCY_DEBT_LIMIT + 10000;
    state.customs.hardCurrency = HARD_CURRENCY_DEBT_LIMIT + 10000;
    const rec = budgetMonth(state);
    const hardInterest = Math.round(monthlyLoanInterest(state, HARD_CURRENCY_DEBT_LIMIT + 10000));
    expect(rec.hard.interest).toBe(hardInterest);
    expect(state.stateBudget.hardBankrupt).toBe(true);
    expect(budgetHappinessDelta(state)).toBe(-BANKRUPT_HAPPINESS_PENALTY);
    const r = repayBudgetLoan(state, 20000, 'hard');
    expect(r.ok).toBe(true);
    expect(state.stateBudget.hardDebt).toBe(HARD_CURRENCY_DEBT_LIMIT - 10000);
    expect(state.customs.hardCurrency).toBe(HARD_CURRENCY_DEBT_LIMIT + 10000 - hardInterest - 20000); // Wave 23: hard-debt interest applies whenever stateBudget is enabled
    expect(state.stateBudget.hardBankrupt).toBe(false);
    expect(budgetHappinessDelta(state)).toBe(0);
  });
});

describe('state budget: bankruptcy', () => {
  const stuckState = () => makeState({ money: -5000, loan: 300000, maxLoan: 300000 });

  test('counter increments monthly and the consequence fires exactly once at the grace month', () => {
    const state = stuckState();
    const recs = months(state, BANKRUPT_GRACE_MONTHS);
    const sb = state.stateBudget;
    expect(recs.length).toBe(BANKRUPT_GRACE_MONTHS);
    expect(sb.bankrupt).toBe(true);
    expect(sb.happinessPenalty).toBe(BANKRUPT_HAPPINESS_PENALTY);
    expect(budgetHappinessDelta(state)).toBe(-BANKRUPT_HAPPINESS_PENALTY);
    // forced emergency borrow clears the negative balance (loan interest is settled elsewhere, so cashNet is 0 here)
    expect(sb.rescue).toBe(5000);
    expect(state.company.money).toBe(0);
    expect(state.company.loan).toBe(305000); // emergency credit goes over the normal ceiling
    expect(recs[recs.length - 1].balance.local).toBe(0);
    expect(sb.bankruptMonth).toBe(state.date.year * 12 + state.date.month);
    expect(recs[recs.length - 1].bankrupt).toEqual({ rescue: 5000 });

    // a second negative episode must not fire again
    state.company.money = -1000;
    const firedMonth = sb.bankruptMonth;
    const firedRescue = sb.rescue;
    months(state, 3);
    expect(sb.bankruptMonth).toBe(firedMonth); // no second rescue
    expect(sb.rescue).toBe(firedRescue);
    expect(sb.happinessPenalty).toBe(BANKRUPT_HAPPINESS_PENALTY); // never stacks
    expect(sb.bankruptMonths).toBe(0);
  });

  test('the bankrupt flag and penalty clear once cash is positive and the loan is back under the ceiling', () => {
    const state = stuckState();
    months(state, BANKRUPT_GRACE_MONTHS);
    const sb = state.stateBudget;
    expect(sb.bankrupt).toBe(true);
    // Still over the ceiling after the emergency loan: no recovery yet.
    months(state, 1);
    expect(sb.bankrupt).toBe(true);
    // Repay the emergency part and hold some cash: the next month recovers.
    state.company.loan = 300000;
    state.company.money = 2000;
    const [rec] = months(state, 1);
    expect(sb.bankrupt).toBe(false);
    expect(rec.recovered).toBe(true);
    expect(sb.happinessPenalty).toBe(0);
    expect(budgetHappinessDelta(state)).toBe(0);
  });

  test('a positive balance resets the counter (and never fires)', () => {
    const state = makeState({ money: 1000, loan: 100000, maxLoan: 300000 });
    months(state, 2);
    expect(state.stateBudget.bankruptMonths).toBe(0);
    expect(state.stateBudget.bankrupt).toBe(false);
    expect(state.stateBudget.happinessPenalty).toBe(0);
  });

  test('negative cash below the loan ceiling does not count as bankruptcy', () => {
    const state = makeState({ money: -1000, loan: 50000, maxLoan: 300000 });
    months(state, 3);
    expect(state.stateBudget.bankruptMonths).toBe(0);
    expect(state.stateBudget.bankrupt).toBe(false);
    expect(state.company.loan).toBe(50000);
  });

  test('hard debt over the limit sets the warning flag and one penalty episode', () => {
    const state = makeState();
    state.stateBudget = { hardDebt: HARD_CURRENCY_DEBT_LIMIT + 1, monthKey: -1, history: [], tradeAccum: 0, bankrupt: false, hardBankrupt: false, bankruptMonths: 0, happinessPenalty: 0 };
    const first = budgetMonth(state);
    expect(first).toBeTruthy();
    expect(state.stateBudget.hardBankrupt).toBe(true);
    expect(budgetHappinessDelta(state)).toBe(-BANKRUPT_HAPPINESS_PENALTY);
    expect(budgetWarnings(state).some((w) => /Hard-currency/.test(w))).toBe(true);
    const month = state.stateBudget.hardBankruptMonth;
    state.date.month += 1;
    budgetMonth(state);
    expect(state.stateBudget.hardBankruptMonth).toBe(month);
    expect(state.stateBudget.happinessPenalty).toBe(BANKRUPT_HAPPINESS_PENALTY);
  });
});

describe('state budget: history and save/load', () => {
  test('history keeps at most 24 plain-JSON entries', () => {
    const state = makeState();
    months(state, BUDGET_HISTORY_MONTHS + 6);
    const hist = state.stateBudget.history;
    expect(hist.length).toBe(BUDGET_HISTORY_MONTHS);
    expect(JSON.parse(JSON.stringify(hist))).toEqual(hist);
    for (const e of hist) {
      expect(Object.keys(e).sort()).toEqual(['balance', 'cashNet', 'expense', 'income', 'month', 'net', 'year']);
      expect(typeof e.net).toBe('number');
    }
    // the ring buffer holds the newest months
    expect(state.stateBudget.thisMonth.month).toBe(state.date.month);
    expect(hist[hist.length - 1].month).toBe(state.date.month);
  });

  test('budgetSummary exposes thisMonth, the 12-month strip, balances, debt and warnings', () => {
    const state = makeState();
    budgetMonth(state);
    const sum = budgetSummary(state);
    expect(sum.enabled).toBe(true);
    expect(sum.thisMonth).toBe(state.stateBudget.thisMonth);
    expect(sum.chart.length).toBe(1);
    expect(sum.balance.local).toBe(state.company.money);
    expect(sum.debt.maxLoan).toBe(300000);
    expect(sum.graceMonths).toBe(BANKRUPT_GRACE_MONTHS);
    expect(sum.settled.interest).toBe(true);
    expect(Array.isArray(sum.warnings)).toBe(true);
  });

  test('state.stateBudget survives serializeState/parseState unchanged', () => {
    const game = Game.create({ seed: 7, width: 64, height: 64, settings: { stateBudget: true, physicalResources: true, citizenNeeds: true } });
    months(game.state, 3);
    const before = JSON.stringify(game.state.stateBudget);
    const loaded = parseState(serializeState(game.state));
    expect(JSON.stringify(loaded.stateBudget)).toBe(before);
    expect(loaded.company.money).toBe(game.state.company.money);
  });

  test('a 12-month run replays identically from a reloaded state', () => {
    const game = Game.create({ seed: 7, width: 64, height: 64, settings: { stateBudget: true } });
    months(game.state, 6);
    const reloaded = parseState(serializeState(game.state));
    months(game.state, 6);
    months(reloaded, 6);
    expect(JSON.stringify(reloaded.stateBudget)).toBe(JSON.stringify(game.state.stateBudget));
    expect(reloaded.company.money).toBe(game.state.company.money);
  });
});

describe('state budget: lead wiring (happiness hook, monthly pass)', () => {
  test('a bankrupt state budget lowers city and town happiness by the penalty; off = unchanged', async () => {
    const { flatGame } = await import('./helpers.js');
    const { computeCityHappiness } = await import('../js/simulation/cityServices.js');
    const { setSetting } = await import('../js/simulation/settings.js');
    const g = flatGame(3);
    const before = computeCityHappiness(g.state, { noCache: true });
    // Setting off: a stale penalty record must not bite.
    g.state.stateBudget = { happinessPenalty: BANKRUPT_HAPPINESS_PENALTY };
    expect(computeCityHappiness(g.state).overall).toBe(before.overall);
    setSetting(g.state, 'stateBudget', true);
    const after = computeCityHappiness(g.state);
    expect(after.overall).toBe(Math.max(0, before.overall - BANKRUPT_HAPPINESS_PENALTY));
    for (let i = 0; i < after.townScores.length; i++) {
      expect(after.townScores[i].overall).toBe(Math.max(0, before.townScores[i].overall - BANKRUPT_HAPPINESS_PENALTY));
    }
  });

  test('the real monthly pass books one ledger per month through Game.stepDays', () => {
    const g = Game.create({ seed: 5, width: 64, height: 64, settings: { stateBudget: true } });
    expect(g.state.settings.stateBudget).toBe(true);
    g.stepDays(65);
    const sb = g.state.stateBudget;
    expect(sb).toBeDefined();
    expect(sb.history.length).toBeGreaterThanOrEqual(2);
    expect(sb.history.length).toBeLessThanOrEqual(3);
    const keys = sb.history.map((h) => h.year * 12 + h.month);
    expect(new Set(keys).size).toBe(keys.length); // never two records for one month
  });

  test('Game.step accumulates supplyChain.dailyRevenue exactly once per supply cycle (no 24x inflation)', async () => {
    const { SUPPLY_CYCLE_TICKS } = await import('../js/simulation/supplyChain.js');
    const g = Game.create({
      seed: 11,
      width: 48,
      height: 48,
      settings: { stateBudget: true, customs: false, physicalResources: false, workforce: false },
    });
    // Minimal vertical food -> consumer_goods chain: logistics_hub exports 580 per supply cycle.
    g.state.cityBuildings = [
      { id: 1, buildingId: 'grain_farm', stage: 3 },
      { id: 2, buildingId: 'food_plant', stage: 3 },
      { id: 3, buildingId: 'logistics_hub', stage: 3 },
    ];
    const cycles = 2;
    for (let i = 0; i < SUPPLY_CYCLE_TICKS * cycles; i++) {
      g.step();
    }
    expect(g.state.supplyChain.dailyRevenue).toBe(580);
    expect(g.state.stateBudget.tradeAccum).toBe(580 * cycles);
    expect(g.state.company.ledger.current.byType.commerce).toBe(580 * cycles);
  });
});

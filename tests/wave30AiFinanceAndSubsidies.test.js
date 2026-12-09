import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { setSetting } from '../js/simulation/settings.js';
import { companyOf } from '../js/simulation/owner.js';
import { createCompany, borrow, spend, upkeepFor } from '../js/simulation/economy.js';
import { listModels } from '../js/simulation/queries.js';
import { updateDaily, updateMonthly1, updateYearly } from '../js/simulation/loco/companyManager.js';
import { ensureCompany } from '../js/simulation/loco/company.js';
import { subsidyMultiplier, updateMonthly as updateSubsidiesMonthly } from '../js/simulation/subsidies.js';
import {
  ensureRivals,
  createHumanRival,
  updateMonthly as updateAiMonthly,
  buildRoute,
  BANKRUPT_MONTHS,
} from '../js/simulation/aiCompanies.js';
import { renewRivalFleet } from '../js/simulation/aiRenew.js';
import { railEngineModel, railRouteBudget, buildRailRoute } from '../js/simulation/aiRail.js';
import { airRouteBudget } from '../js/simulation/aiAir.js';
import { buildFreightRoute } from '../js/simulation/aiFreight.js';
import { buildShipRoute } from '../js/simulation/aiShip.js';
import { companyRows } from '../js/ui/windows/companies.js';
import { infrastructureSummary } from '../js/ui/windows/companyInfrastructure.js';
import { checkBankruptcy } from '../js/ui/bankruptcy.js';
import { COST_INDEX, ensureEconomy } from '../js/simulation/loco/economy.js';

describe('Wave 30 P0: companyOf Ownership Isolation', () => {
  test('host-owned entity (ownerId == null) never falls through to state.activeCompanyId', () => {
    const g = Game.create({ seed: 10, width: 32, height: 32, townCount: 2 });
    const rival = createHumanRival(g.state, 'Guest Co', '#2b7fd9');
    g.state.activeCompanyId = rival.id;

    const hostVeh = { id: 99, kind: 'road' }; // ownerId undefined/null
    const hostStn = { id: 100, ownerId: null };
    const rivalVeh = { id: 101, ownerId: rival.id };

    expect(companyOf(g.state, hostVeh)).toBe(g.state.company);
    expect(companyOf(g.state, hostStn)).toBe(g.state.company);
    expect(companyOf(g.state, rivalVeh)).toBe(rival);
    // When entity == null, activeCompanyId applies
    expect(companyOf(g.state, null)).toBe(rival);

    // When _hostCompany is set (e.g. during commandBus scoping), host entities resolve to _hostCompany
    const realHost = g.state.company;
    const swappedState = { ...g.state, _hostCompany: realHost, company: rival, activeCompanyId: rival.id };
    expect(companyOf(swappedState, hostVeh)).toBe(realHost);
  });
});

describe('Wave 30 P1: Subsidies for Human Rivals & Guards', () => {
  test('human rival (isHuman: true) can win open subsidy offers and uses payee.name in news', () => {
    const g = Game.create({ seed: 11, width: 32, height: 32, townCount: 2 });
    const tA = g.state.towns[0];
    const tB = g.state.towns[1];
    const guest = createHumanRival(g.state, 'Guest Express', '#2b7fd9');
    const ai = ensureRivals(g.state, 1).find((r) => !r.isHuman);

    g.state.subsidies = {
      nextId: 2,
      offers: [
        { id: 1, cargoId: 'PASS', src: { type: 'town', id: tA.id }, dst: { type: 'town', id: tB.id }, expiresMonths: 10 },
      ],
      awarded: [],
    };

    // AI rival cannot win open offer
    const aiMult = subsidyMultiplier(g.state, 'PASS', tA.x, tA.y, { x: tB.x, y: tB.y }, g.ctx, ai);
    expect(aiMult).toBe(1);
    expect(g.state.subsidies.offers.length).toBe(1);

    // Human rival wins open offer and notification uses guest.name
    const mult = subsidyMultiplier(g.state, 'PASS', tA.x, tA.y, { x: tB.x, y: tB.y }, g.ctx, guest);
    expect(mult).toBeGreaterThan(1);
    expect(g.state.subsidies.offers.length).toBe(0);
    expect(g.state.subsidies.awarded.length).toBe(1);
    expect(g.state.subsidies.awarded[0].companyId).toBe(guest.id);
    expect(g.state.news.some((n) => n.text.includes('Guest Express'))).toBe(true);
  });

  test('updateSubsidiesMonthly guards missing INDUSTRY_BY_ID[ind.typeId]', () => {
    const g = Game.create({ seed: 12, width: 32, height: 32, townCount: 2 });
    setSetting(g.state, 'subsidies', true);
    g.state.industries.push({ id: 9999, typeId: 'nonexistent_industry_type', x: 5, y: 5, w: 2, h: 2 });
    expect(() => updateSubsidiesMonthly(g)).not.toThrow();
  });
});

describe('Wave 30 P1: Human Rival Finance, Expenditures & Bankruptcy Parity', () => {
  test('autopayLoan, negativeCashInterest, yearly expenditure rotation, and bankruptcy parity', () => {
    const g = Game.create({ seed: 13, width: 32, height: 32, townCount: 2 });
    setSetting(g.state, 'negativeCashInterest', true);
    setSetting(g.state, 'loanInterestRate', 12);
    const guest = createHumanRival(g.state, 'Guest Rail', '#2b7fd9');
    const ai = ensureRivals(g.state, 1).find((r) => !r.isHuman);

    // autopayLoan in updateDaily
    guest.autopayLoan = true;
    guest.loan = 50000;
    guest.money = 20000;
    updateDaily(g);
    expect(guest.loan).toBe(30000);
    expect(guest.money).toBe(0);

    // negativeCashInterest & numMonthsInTheRed in updateMonthly1
    guest.autopayLoan = false;
    guest.money = -10000;
    const beforeMoney = guest.money;
    updateMonthly1(g);
    expect(guest.money).toBeLessThan(beforeMoney); // charged negativeCashInterest
    expect(guest.numMonthsInTheRed).toBe(1);

    // Yearly expenditure rotation for all rivals
    spend(guest, 'vehicles', 500);
    spend(ai, 'vehicles', 300);
    expect(guest.expenditures[0].vehicles).toBe(-500);
    expect(ai.expenditures[0].vehicles).toBe(-300);
    updateYearly(g);
    expect(guest.expenditures[0]).toEqual({});
    expect(guest.expenditures[1].vehicles).toBe(-500);
    expect(ai.expenditures[0]).toEqual({});
    expect(ai.expenditures[1].vehicles).toBe(-300);

    // Bankruptcy parity stops only guest's vehicles and does not fail host objective
    g.state.objective = { status: 'active', kind: 'profit' };
    g.state.vehicles.push(
      { id: 1, ownerId: guest.id, state: 'running', kind: 'road', x: 0, y: 0 },
      { id: 2, ownerId: null, state: 'running', kind: 'road', x: 1, y: 1 }
    );
    guest.numMonthsInTheRed = 8;
    guest.money = -50000;
    updateMonthly1(g);
    expect(guest.bankrupt).toBe(true);
    expect(g.state.objective.status).toBe('active');
    expect(g.state.vehicles.find((v) => v.id === 1).state).toBe('stopped');
    expect(g.state.vehicles.find((v) => v.id === 2).state).toBe('running');
  });

  test('borrow() rejects bankrupt companies and upkeepFor() returns 0 for bankrupt rivals', () => {
    const g = Game.create({ seed: 14, width: 32, height: 32, townCount: 2 });
    const c = createCompany('Broke Co');
    c.bankrupt = true;
    const res = borrow(c, 10000, g.state);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/bankrupt/i);

    const ai = ensureRivals(g.state, 1).find((r) => !r.isHuman);
    ai.bankrupt = true;
    g.state.map.tiles[0].owner = 'rival';
    g.state.map.tiles[0].rivalId = ai.id;
    g.state.map.tiles[0].rail = 5;
    expect(upkeepFor(g.state, ai.id)).toBe(0);
  });

  test('bankruptcy UI checkBankruptcy reads localCompany(app)', () => {
    const g = Game.create({ seed: 15, width: 32, height: 32, townCount: 2 });
    const guest = createHumanRival(g.state, 'Guest Co', '#2b7fd9');
    ensureCompany(guest);
    guest.numMonthsInTheRed = 3;
    const opened = [];
    const app = {
      localCompanyId: guest.id,
      game: g,
      wm: { open: (id) => { opened.push(id); return { close() {} }; } },
    };
    const stage = checkBankruptcy(app);
    expect(stage).toBe('warn3');
    expect(opened).toContain('bankruptWarning');
  });
});

describe('Wave 30 P1: Companies & Infrastructure UI MP Ownership', () => {
  test('companyRows scopes shares and shareBlock to activeCompanyId', () => {
    const g = Game.create({ seed: 16, width: 32, height: 32, townCount: 2 });
    setSetting(g.state, 'shares', true);
    const guest = createHumanRival(g.state, 'Guest Co', '#2b7fd9');
    const ai = ensureRivals(g.state, 1).find((r) => !r.isHuman);
    ai.companyValue = 100000;
    ai.foundedAt = 0;
    g.state.date.year = 1;
    ai.playerShares = 1;
    ai.sharesByOwner = { [guest.id]: 2 };

    g.state.activeCompanyId = guest.id;
    const rows = companyRows(g.state);
    const aiRow = rows.find((r) => r.id === ai.id);
    expect(aiRow.shares).toBe(2);
    expect(aiRow.buyBlock).toBe('');
    expect(aiRow.sellBlock).toBe('');
  });

  test('infrastructureSummary counts rival tiles (t.owner === rival && t.rivalId === ownerId) and computes monthly upkeep', () => {
    const g = Game.create({ seed: 17, width: 32, height: 32, townCount: 2 });
    setSetting(g.state, 'infraMaintenance', true);
    const guest = createHumanRival(g.state, 'Guest Co', '#2b7fd9');
    for (let i = 0; i < 40; i++) {
      g.state.map.tiles[i].owner = 'rival';
      g.state.map.tiles[i].rivalId = guest.id;
      g.state.map.tiles[i].rail = 0b0101;
      g.state.map.tiles[i].signal = { n: true };
    }
    const summary = infrastructureSummary(g.state, guest.id);
    expect(summary.rail).toBe(80);
    expect(summary.signals).toBe(40);
    expect(summary.monthly).toBeGreaterThan(0);
    expect(summary.maintenanceOff).toBe(false);
  });
});

describe('Wave 30 P1/P2: AI Cleanup, Renewal, Colours & Inflation Budgets', () => {
  test('windUp clears rival tile ownership/rail & vehicle reservations; infiniteMoney skips windUp', () => {
    const g = Game.create({ seed: 18, width: 32, height: 32, townCount: 2 });
    setSetting(g.state, 'aiCompanies', 1);
    const ai = ensureRivals(g.state, 1).find((r) => !r.isHuman);
    const t = g.state.map.tiles[10];
    t.owner = 'rival';
    t.rivalId = ai.id;
    t.rail = 5;
    t.signal = { s: true };
    t.elec = 1;
    g.state.resv = { 10: 777 };
    g.state.vehicles.push({ id: 777, ownerId: ai.id, kind: 'train', state: 'running', resv: [10], profit: [-100] });

    // infiniteMoney skips negValueMonths and windUp
    setSetting(g.state, 'infiniteMoney', true);
    ai.money = -1000000;
    ai.loan = 2000000;
    ai.negValueMonths = BANKRUPT_MONTHS;
    updateAiMonthly(g);
    expect(ai.bankrupt).toBe(false);
    expect(ai.negValueMonths).toBe(0);

    // Disable infiniteMoney and trigger windUp
    setSetting(g.state, 'infiniteMoney', false);
    ai.negValueMonths = BANKRUPT_MONTHS;
    updateAiMonthly(g);
    expect(ai.bankrupt).toBe(true);
    expect(t.owner).toBeNull();
    expect(t.rivalId).toBeUndefined();
    expect(t.rail).toBeUndefined();
    expect(t.signal).toBeUndefined();
    expect(t.elec).toBeUndefined();
    expect(g.state.resv).toBeUndefined();
  });

  test('rivalColour excludes colours already used by existing rivals', () => {
    const g = Game.create({ seed: 19, width: 32, height: 32, townCount: 2 });
    g.state.company.colour = '#d9482b';
    const r1 = createHumanRival(g.state, 'H1');
    const r2 = createHumanRival(g.state, 'H2');
    expect(r1.colour).not.toBe(g.state.company.colour);
    expect(r2.colour).not.toBe(g.state.company.colour);
    expect(r2.colour).not.toBe(r1.colour);
  });

  test('renewRivalFleet uses net replacement cost and restarts depot vehicle when unaffordable', () => {
    const g = Game.create({ seed: 20, width: 32, height: 32, townCount: 2 });
    const ai = ensureRivals(g.state, 1).find((r) => !r.isHuman);
    ai.money = 100; // very low cash, cannot afford full cost, nor net cost
    g.state.depots.push({ id: 50, ownerId: ai.id, kind: 'road', x: 2, y: 2 });
    const busModel = listModels(g.state, 'bus', ai.id)[0];
    const v = {
      id: 51, ownerId: ai.id, kind: 'road', modelId: busModel.id, cargoId: 'PASS',
      state: 'depot', depotId: 50, age: 99999, maxAge: 100, value: 5000,
      orders: [{ stationId: 1 }],
    };
    g.state.vehicles.push(v);

    renewRivalFleet(g.ctx, ai);
    // Vehicle in depot should be restarted rather than stranded when renewal is unaffordable
    expect(v.state).not.toBe('depot');
  });

  test('inflated AI route budgets prevent 0-vehicle routes under high inflation', () => {
    const g = Game.create({ seed: 21, width: 48, height: 48, townCount: 4 });
    ensureEconomy(g.state);
    // Simulate 10x inflation
    g.state.economy.factors[COST_INDEX.vehicles] = g.state.economy.base[COST_INDEX.vehicles] * 20;
    g.state.economy.factors[COST_INDEX.construction] = g.state.economy.base[COST_INDEX.construction] * 20;
    const ai = ensureRivals(g.state, 1).find((r) => !r.isHuman);
    ai.money = 40000; // enough at 1x, NOT enough at 10x

    expect(buildRoute(g.ctx, ai)).toBe(false);
    expect(airRouteBudget(g.state, 10000)).toBeGreaterThan(200000);
    const eng = railEngineModel(g.state, ai.id);
    if (eng) {
      const wagon = { id: 'w', cost: 1000 };
      expect(railRouteBudget(20, eng, wagon, g.state)).toBeGreaterThan(railRouteBudget(20, eng, wagon, null));
    }
    expect(buildFreightRoute(g.ctx, ai)).toBe(false);
    expect(buildShipRoute(g.ctx, ai)).toBe(false);
    expect(buildRailRoute(g.ctx, ai)).toBe(false);
  });

  test('railEngineModel falls back to electric engines when no non-electric standard engines exist', () => {
    const g = Game.create({ seed: 22, width: 32, height: 32, townCount: 2 });
    // Advance to year where electric engines exist and non-electric have expired (or neverExpire off)
    g.state.date.year = 2010;
    const eng = railEngineModel(g.state);
    expect(eng).not.toBeNull();
    expect(eng.kind).toBe('engine');
  });
});

/**
 * Wave 23 Developer Agent 1 tests:
 * AI Competitors, Economy/Customs/Trade & Late-Game Victory (P0/P1/P2 fixes).
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { setSetting } from '../js/simulation/settings.js';
import {
  ensureRivals,
  createHumanRival,
  transferRival,
  updateMonthly as updateAiMonthly,
  BANKRUPT_MONTHS,
} from '../js/simulation/aiCompanies.js';
import { tradeShare, shareBlock, playerSharesOf } from '../js/simulation/shares.js';
import {
  computeCustomsPrices,
  getEffectiveCustomsPrice,
  settleImport,
  settleExport,
  ensureCustoms,
  ensureDualBlocCustoms,
  EXPORT_PRICE_TABLE,
} from '../js/simulation/customs.js';
import { ALL_SUPPLY_RESOURCES } from '../js/config/supplyChain.js';
import { monthlyRunningCost } from '../js/simulation/loco/vehicle.js';
import { tickResearch, getCurrentTechAge, unlockTech, RESEARCH_CYCLE_TICKS } from '../js/simulation/techTree.js';
import { upgradeRivalAirports } from '../js/simulation/aiAirUpgrade.js';
import { buildAirport } from '../js/simulation/cmdAirport.js';
import { renewalModel } from '../js/simulation/aiRenew.js';
import { buildHQ } from '../js/simulation/cmdHQ.js';
import { budgetMonth, budgetSummary, borrow as budgetBorrow } from '../js/simulation/stateBudget.js';
import { noteContractDelivery, updateMonthly as updateContractsMonthly } from '../js/simulation/contracts.js';
import { initMpVictory, evaluateMpVictory, getMpStandings } from '../js/simulation/mpVictory.js';
import { utilityCoverageCount, REPUBLIC_FIVE_YEAR_GOALS } from '../js/simulation/randomGoals.js';
import { companyRows } from '../js/ui/windows/companies.js';
import { basePrice, formatHardCurrency } from '../js/ui/windows/trade.js';
import { openBudget } from '../js/ui/windows/budget.js';

describe('Wave 23 P0: Shares & Companies UI', () => {
  test('tradeShare rejects human multiplayer rivals and accepts optional MP client owner param', () => {
    const g = Game.create({ seed: 11, width: 64, height: 64, townCount: 4 });
    setSetting(g.state, 'shares', true);
    g.state.company.money = 1_000_000;

    const human = createHumanRival(g.state, 'Human Rival', '#cc3333');
    human.companyValue = 100_000;
    human.foundedAt = g.state.date.year * 12 + g.state.date.month - 24;
    human.money = 500_000;

    // Host cannot buy or sell shares in a human rival
    const buyHuman = tradeShare(g.ctx, human.id, 'buy');
    expect(buyHuman.ok).toBe(false);
    expect(shareBlock(g.state, human.id, 'buy')).toMatch(/human/i);

    // Ensure AI rival cap counts only AI rivals (!isHuman)
    ensureRivals(g.state, 2);
    const aiRivals = g.state.rivals.filter((r) => !r.isHuman);
    expect(aiRivals.length).toBe(2);
    expect(g.state.rivals.length).toBe(3);

    const ai = aiRivals[0];
    ai.companyValue = 40_000;
    ai.foundedAt = g.state.date.year * 12 + g.state.date.month - 24;

    // Human MP client can trade shares in an AI rival using optional owner param
    const m0 = human.money;
    const mpBuy = tradeShare(g.ctx, ai.id, 'buy', { owner: human.id });
    expect(mpBuy.ok).toBe(true);
    expect(mpBuy.price).toBe(10_000);
    expect(human.money).toBe(m0 - 10_000);
    expect(playerSharesOf(ai, human.id)).toBe(1);
    expect(playerSharesOf(ai, null)).toBe(0);

    const mpSell = tradeShare(g.ctx, ai.id, 'sell', human.id);
    expect(mpSell.ok).toBe(true);
    expect(human.money).toBe(m0);
    expect(playerSharesOf(ai, human.id)).toBe(0);
  });

  test('companyRows compares last-month profit consistently for player and rivals and flags isHuman', () => {
    const g = Game.create({ seed: 12, width: 64, height: 64, townCount: 4 });
    g.state.company.ledger.history = [
      { year: 1950, month: 0, income: 100_000, expenses: 10_000, byType: {} },
      { year: 1950, month: 1, income: 5_000, expenses: 2_000, byType: {} },
    ];
    const human = createHumanRival(g.state, 'Player 2', '#33aa55');
    human.ledger.history = [
      { year: 1950, month: 0, income: 50_000, expenses: 10_000, byType: {} },
      { year: 1950, month: 1, income: 4_000, expenses: 1_500, byType: {} },
    ];
    const rows = companyRows(g.state);
    expect(rows[0].player).toBe(true);
    expect(rows[0].profit).toBe(3_000); // last month only, not 12-month sum
    const hRow = rows.find((r) => r.id === human.id);
    expect(hRow.isHuman).toBe(true);
    expect(hRow.profit).toBe(2_500);
  });
});

describe('Wave 23 P0: Customs Anti-Arbitrage, Ledger Spend & MP Hard Currency Guard', () => {
  test('importPrice >= Math.ceil(exportPrice * 1.15) holds across months, resources, and blocs', () => {
    const g = Game.create({ seed: 23, width: 64, height: 64, townCount: 4 });
    setSetting(g.state, 'customs', true);
    setSetting(g.state, 'republicMode', true);
    ensureDualBlocCustoms(g.state);

    for (let month = 0; month < 12; month++) {
      g.state.date.month = month;
      const prices = computeCustomsPrices(g.state);
      for (const res of ALL_SUPPLY_RESOURCES) {
        const exp = prices.export[res.id];
        const imp = prices.import[res.id];
        expect(imp).toBeGreaterThanOrEqual(Math.ceil(exp * 1.15));
        for (const bloc of ['east', 'west']) {
          const effExp = getEffectiveCustomsPrice(g.state, res.id, 'export', bloc);
          const effImp = getEffectiveCustomsPrice(g.state, res.id, 'import', bloc);
          expect(effImp).toBeGreaterThanOrEqual(Math.ceil(effExp * 1.15));
        }
      }
    }
  });

  test('settleImport logs local deductions via spend() and guards host hardCurrency from non-host MP rivals', () => {
    const g = Game.create({ seed: 24, width: 64, height: 64, townCount: 4 });
    setSetting(g.state, 'customs', true);
    const cu = ensureCustoms(g.state);
    cu.hardCurrency = 10_000;
    g.state.company.money = 50_000;

    // Host import paid from local currency (east bloc) logs to ledger via spend()
    const hostImp = settleImport(g.state, 'coal', 10, { bloc: 'east' }, null);
    expect(hostImp.ok).toBe(true);
    expect(hostImp.local).toBeGreaterThan(0);
    expect(g.state.company.ledger.current.byType.customsImports).toBe(hostImp.local);
    expect(g.state.company.expenditures[0].customsImports).toBe(-hostImp.local);

    // Non-host MP rival cannot spend or auto-convert host's state.customs.hardCurrency
    const rival = createHumanRival(g.state, 'MP Client', '#cc4444');
    rival.money = -500;
    const hostHardBefore = cu.hardCurrency;

    // Rival export with negative local cash must NOT auto-convert host's hardCurrency
    const rivalExp = settleExport(g.state, 'steel', 5, { bloc: 'west' }, rival.id);
    expect(rivalExp.ok).toBe(true);
    expect(cu.hardCurrency).toBe(hostHardBefore);
    expect(rival.hardCurrency).toBe(rivalExp.hard);

    // Rival import cannot drain host's hardCurrency
    rival.money = 0;
    rival.hardCurrency = 0;
    const rivalImp = settleImport(g.state, 'steel', 5, { bloc: 'west' }, rival.id);
    expect(rivalImp.ok).toBe(false);
    expect(cu.hardCurrency).toBe(hostHardBefore);
  });
});

describe('Wave 23 P0: Vehicle Tech Bonus Owner & AI Companies HQ/WindUp', () => {
  test('monthlyRunningCost looks up tech bonuses using v.ownerId ?? null', () => {
    const g = Game.create({ seed: 31, width: 64, height: 64, townCount: 4 });
    setSetting(g.state, 'techDrivenAges', true);
    const rival = createHumanRival(g.state, 'Tech Rival', '#22aa88');
    // Unlock neural_compute_grid (Age VI, -10% runningCostMult) ONLY for the rival
    unlockTech(g.state, 'neural_compute_grid', { free: true }, rival.id);

    const hostVeh = { id: 1, kind: 'road', modelId: 'bus_early', runningCost: 12000 };
    const rivalVeh = { id: 2, kind: 'road', modelId: 'bus_early', runningCost: 12000, ownerId: rival.id };
    const hostCost = monthlyRunningCost(hostVeh, g.state);
    const rivalCost = monthlyRunningCost(rivalVeh, g.state);
    expect(rivalCost).toBeLessThan(hostCost);
  });

  test('transferRival scopes HQ tile cleanup to r.hq 2x2 footprint and windUp clears rivalId & playerShares', () => {
    const g = Game.create({ seed: 32, width: 64, height: 64, townCount: 4 });
    setSetting(g.state, 'aiCompanies', 2);
    const [r1, r2] = ensureRivals(g.state, 2);
    r1.money = 500_000;
    r2.money = 500_000;

    // Flatten two 2x2 patches and build HQs for both rivals
    const flatten = (ox, oy) => {
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const t = g.state.map.tiles[(oy + dy) * g.state.map.width + (ox + dx)];
          t.terrain = 'grass';
          t.height = 1;
          t.building = null;
          t.road = 0;
          t.rail = 0;
          delete t.object;
        }
      }
    };
    flatten(10, 10);
    flatten(20, 20);
    expect(buildHQ(g.ctx, 10, 10, { owner: r1.id }).ok).toBe(true);
    expect(buildHQ(g.ctx, 20, 20, { owner: r2.id }).ok).toBe(true);

    // Stamp an owner marker on r2's HQ tile to verify transferRival(r1) does NOT touch it
    const r2HqTile = g.state.map.tiles[20 * g.state.map.width + 20];
    r2HqTile.owner = 'rival';
    r2HqTile.rivalId = r2.id;

    transferRival(g.ctx, r1);
    expect(g.state.company.hq).toEqual({ x: 10, y: 10, level: 0 });
    expect(r2HqTile.owner).toBe('rival');
    expect(r2HqTile.rivalId).toBe(r2.id);

    // Wind up r2 and verify rivalId is cleared and playerShares is reset to 0
    const r2RoadTile = g.state.map.tiles[25 * g.state.map.width + 25];
    r2RoadTile.owner = 'rival';
    r2RoadTile.rivalId = r2.id;
    r2.playerShares = 2;
    r2.money = -1_000_000;
    r2.loan = 2_000_000;
    r2.negValueMonths = BANKRUPT_MONTHS;
    updateAiMonthly(g);

    expect(r2.bankrupt).toBe(true);
    expect(r2.playerShares).toBe(0);
    expect(r2RoadTile.rivalId).toBeUndefined();
  });
});

describe('Wave 23 P1: AI Tech Progression, Airport Upgrade & Ship Renewal', () => {
  test('tickResearch advances non-human AI rivals out of Age I when tech gating is active', () => {
    const g = Game.create({ seed: 41, width: 64, height: 64, townCount: 4 });
    setSetting(g.state, 'techDrivenAges', true);
    setSetting(g.state, 'aiCompanies', 1);
    const [ai] = ensureRivals(g.state, 1);

    expect(getCurrentTechAge(g.state, ai.id).index).toBe(0);
    // Step 45 days of daily research ticks (1 RP/day >= 35 RP for Tier 1 tech)
    for (let d = 0; d < 45; d++) {
      g.state.tick = d * RESEARCH_CYCLE_TICKS;
      tickResearch(g.state);
    }
    expect(getCurrentTechAge(g.state, ai.id).index).toBeGreaterThanOrEqual(1);
    expect(ai.research.unlocked.length).toBeGreaterThan(0);
  });

  test('aiAirUpgrade sets rivalId on upgraded airport tiles and persists route.apType = "city"', () => {
    const g = Game.create({ seed: 42, width: 80, height: 80, townCount: 2 });
    setSetting(g.state, 'aiCompanies', 1);
    const [ai] = ensureRivals(g.state, 1);
    ai.money = 2_000_000;
    g.state.date.year = 1970;

    // Flatten two 8x8 regions for small -> city upgrade
    const flatten = (ox, oy, sz = 8) => {
      for (let dy = 0; dy < sz; dy++) {
        for (let dx = 0; dx < sz; dx++) {
          const t = g.state.map.tiles[(oy + dy) * g.state.map.width + (ox + dx)];
          t.terrain = 'grass';
          t.height = 1;
          t.building = null;
          t.road = 0;
          t.rail = 0;
          delete t.object;
        }
      }
    };
    flatten(10, 10, 8);
    flatten(55, 55, 8);

    const a = buildAirport(g.ctx, 10, 10, { type: 'small', owner: ai.id });
    const b = buildAirport(g.ctx, 55, 55, { type: 'small', owner: ai.id });
    expect(a.ok && b.ok).toBe(true);

    g.state.towns[0].population = 1000;
    g.state.towns[1].population = 1000;
    const route = {
      a: a.stationId,
      b: b.stationId,
      depot: a.depotId,
      towns: [g.state.towns[0].id, g.state.towns[1].id],
      air: true,
    };
    ai.routes.push(route);

    const upgraded = upgradeRivalAirports(g.ctx, ai);
    expect(upgraded).toBe(true);
    expect(route.apType).toBe('city');

    const tile = g.state.map.tiles[10 * g.state.map.width + 10];
    expect(tile.owner).toBe('rival');
    expect(tile.rivalId).toBe(ai.id);
  });

  test('renewalModel supports ships and filters by cargoId', () => {
    const g = Game.create({ seed: 43, width: 64, height: 64, townCount: 4 });
    g.state.date.year = 2000;
    const oilShip = { id: 99, kind: 'ship', modelId: 'ship_oiltanker', cargoId: 'OIL' };
    const oilModel = renewalModel(g.state, oilShip, null);
    expect(oilModel).toBeTruthy();
    expect(oilModel.kind).toBe('ship');
    expect(oilModel.cargos).toContain('OIL');

    const goodsShip = { id: 100, kind: 'ship', modelId: 'ship_cargo', cargoId: 'GOOD' };
    const goodsModel = renewalModel(g.state, goodsShip, null);
    expect(goodsModel).toBeTruthy();
    expect(goodsModel.id).toBe('ship_panamax');
    expect(goodsModel.cargos).toContain('GOOD');
  });
});

describe('Wave 23 P1: State Budget, Trade Inflation Scale & Contracts', () => {
  test('stateBudget subtracts hardDebt in budgetSummary and applies hard-debt interest whenever stateBudget is enabled', () => {
    const g = Game.create({ seed: 51, width: 64, height: 64, townCount: 4 });
    setSetting(g.state, 'stateBudget', true);
    setSetting(g.state, 'customs', true);
    // Explicitly keep republicMode OFF to verify hard-debt interest still applies
    setSetting(g.state, 'republicMode', false);
    const cu = ensureCustoms(g.state);
    cu.hardCurrency = 20_000;

    const br = budgetBorrow(g.state, 10_000, 'hard');
    expect(br.ok).toBe(true);
    expect(cu.hardCurrency).toBe(30_000);

    const sumBefore = budgetSummary(g.state);
    expect(sumBefore.hardPurse).toBe(30_000);
    expect(sumBefore.hardDebt).toBe(10_000);
    expect(sumBefore.balance.hard).toBe(20_000);
    expect(sumBefore.hardBalance).toBe(20_000);

    const rec = budgetMonth(g.state);
    expect(rec.hard.interest).toBeGreaterThan(0);
    expect(cu.hardCurrency).toBeLessThan(30_000);
    const sumAfter = budgetSummary(g.state);
    expect(sumAfter.balance.hard).toBe(rec.balance.hard);
  });

  test('budget.js attaches warnWrap and tableWrap to content and trade.js scales basePrice by Republic inflation', () => {
    const g = Game.create({ seed: 52, width: 64, height: 64, townCount: 4 });
    setSetting(g.state, 'stateBudget', true);
    setSetting(g.state, 'customs', true);
    setSetting(g.state, 'republicMode', true);
    g.state.economy = { inflation: 2.0 };

    const scaled = basePrice(EXPORT_PRICE_TABLE, 'steel', g.state);
    const unscaled = basePrice(EXPORT_PRICE_TABLE, 'steel', null);
    expect(scaled).toBe(unscaled * 2);
    expect(formatHardCurrency(1250)).toBe('1,250 HC');

    // Minimal DOM check that openBudget attaches both warnWrap and tableWrap into content
    class FakeNode {}
    const makeNode = (tag) => Object.assign(new FakeNode(), {
      tagName: tag.toUpperCase(),
      style: {},
      children: [],
      className: '',
      textContent: '',
      appendChild(c) { this.children.push(c); return c; },
      append(...cs) { this.children.push(...cs); },
      setAttribute() {},
      addEventListener() {},
    });
    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    globalThis.Node = FakeNode;
    globalThis.document = {
      createElement: (t) => makeNode(t),
      createTextNode: (t) => Object.assign(new FakeNode(), { nodeType: 3, textContent: String(t) }),
    };
    try {
      const rootBody = makeNode('div');
      let renderFn = null;
      const fakeApp = {
        game: g,
        wm: {
          open(_id, opts) {
            renderFn = opts.build(rootBody);
            return {};
          },
        },
      };
      openBudget(fakeApp);
      budgetMonth(g.state);
      renderFn();
      const content = rootBody.children[1];
      const hasTableWrap = content.children.some((c) => c.className && c.className.includes('table-wrap'));
      expect(hasTableWrap).toBe(true);
      // Warnings section heading should be immediately followed by warnWrap containing children
      const warnIdx = content.children.findIndex((c) => c.textContent === 'Warnings');
      expect(warnIdx).toBeGreaterThan(-1);
      expect(content.children[warnIdx + 1].children.length).toBeGreaterThan(0);
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });

  test('contracts.js routes completion/failure via earn()/spend() and guards GOOD/FOOD without producer', () => {
    const g = Game.create({ seed: 53, width: 48, height: 48, townCount: 3, industryCount: 0 });
    setSetting(g.state, 'contracts', true);
    g.state.industries = []; // No industries -> no GOOD or FOOD producers

    for (let m = 0; m < 12; m++) {
      g.state.date.month = m;
      updateContractsMonthly(g);
    }
    const offers = g.state.contracts?.offers || [];
    expect(offers.length).toBeGreaterThan(0);
    for (const o of offers) {
      expect(['PASS', 'MAIL']).toContain(o.cargoId);
    }

    // Test completion via earn() updates expenditures (Yearly Finances)
    const targetTown = g.state.towns[0];
    g.state.contracts.active.push({
      id: 901,
      kind: 'cargo',
      cargoId: 'PASS',
      dst: { type: 'town', id: targetTown.id },
      target: 100,
      progress: 0,
      durationMonths: 12,
      remainingMonths: 12,
      reward: 30_000,
      penalty: 4_500,
    });
    noteContractDelivery(g.ctx, 'PASS', 100, { x: targetTown.x, y: targetTown.y }, null);
    expect(g.state.company.expenditures[0].contracts).toBeGreaterThan(0);

    // Test failure via spend() updates expenditures (Yearly Finances)
    g.state.contracts.active.push({
      id: 902,
      kind: 'cargo',
      cargoId: 'PASS',
      dst: { type: 'town', id: targetTown.id },
      target: 100,
      progress: 0,
      durationMonths: 1,
      remainingMonths: 1,
      reward: 30_000,
      penalty: 4_500,
    });
    updateContractsMonthly(g);
    expect(g.state.company.expenditures[0].contractPenalties).toBeLessThan(0);
  });
});

describe('Wave 23 P1: MP Victory Tie-Breaking & Wind Turbine Utility Goal', () => {
  test('mpVictory excludes bankrupt companies, breaks ties by netWorth, and formats target currency', () => {
    const g = Game.create({ seed: 61, width: 64, height: 64, townCount: 4 });
    g.state.settings = { ...(g.state.settings || {}), currency: 'EUR' };
    g.state.company.money = 6_000_000;
    g.state.company.loan = 0;

    const r1 = createHumanRival(g.state, 'Richer Rival', '#cc2222');
    r1.money = 9_000_000;
    r1.loan = 0;

    const rBankrupt = createHumanRival(g.state, 'Bankrupt Rival', '#555555');
    rBankrupt.money = 50_000_000;
    rBankrupt.bankrupt = true;

    initMpVictory(g.state, { mode: 'net_worth', target: 5_000_000 });
    const standings = getMpStandings(g.state);
    expect(standings.some((s) => s.companyId === rBankrupt.id)).toBe(false);

    const winner = evaluateMpVictory(g.state);
    expect(winner).toBeTruthy();
    expect(winner.companyId).toBe(r1.id); // higher netWorth beats host index 0
    expect(winner.reason).toContain('€'); // active currency formatted instead of hardcoded $
  });

  test('wind_turbine counts toward Republic rep_utilities goal', () => {
    const g = Game.create({ seed: 62, width: 64, height: 64, townCount: 2 });
    setSetting(g.state, 'republicMode', true);
    g.state.cityBuildings = [
      { id: 1, buildingId: 'wind_turbine', stage: 3 },
      { id: 2, buildingId: 'water_pump', stage: 3 },
    ];
    expect(utilityCoverageCount(g.state)).toBe(2);
    const utilGoal = REPUBLIC_FIVE_YEAR_GOALS.find((x) => x.id === 'rep_utilities');
    expect(utilGoal.progress(g.state)).toEqual({ v: 2, t: 2 });
  });
});

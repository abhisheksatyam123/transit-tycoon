/**
 * Wave 19B — Gameplay Depth, Economy Balance & UX Regression Suite.
 *
 * Covers:
 *  1. stateBudget.js borrow(..., 'hard') capping at HARD_CURRENCY_DEBT_LIMIT,
 *     hardBankrupt clearing parity in budgetMonth, Competitive MP retail parity,
 *     and companyManager.js local loan headroom auto-draw under stateBudget.
 *  2. supplyChain.js 0.25 cold-start emergency power floor for coal_mine & water_pump under blackout.
 *  3. customs.js East vs. West bloc price differentiation under republicMode (inert outside republicMode).
 *  4. settings.js REPUBLIC_MODE_SETTINGS / REALISTIC_REPUBLIC_SETTINGS fleet maintenance & asyncWorkerHorizon,
 *     service.js ledger tracking + lastRepairFieldPatch stamping, and diagChecksRepublic.js flagging it.
 *  5. workforce.js Competitive MP human rival commuter delivery & running passenger vehicle parity.
 *  6. hotkeys.js Alt+1..Alt+6 utility lenses & Republic window hotkeys, plus cityHud.js Republic happiness drivers.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  DEFAULT_SETTINGS,
  REPUBLIC_MODE_SETTINGS,
  REALISTIC_REPUBLIC_SETTINGS,
  setSetting,
} from '../js/simulation/settings.js';
import {
  HARD_CURRENCY_DEBT_LIMIT,
  borrow,
  budgetMonth,
  repayBudgetLoan,
} from '../js/simulation/stateBudget.js';
import { updateMonthly1 } from '../js/simulation/loco/companyManager.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import {
  ensureDualBlocCustoms,
  refreshCustomsPrices,
  getEffectiveCustomsPrice,
  blocPriceModifier,
} from '../js/simulation/customs.js';
import {
  servicePerformed,
  computeRepairPartsCost,
} from '../js/simulation/service.js';
import { checkRepublicBottlenecks } from '../js/simulation/diagChecksRepublic.js';
import {
  isRunningPassengerVehicle,
  recordCommuterDelivery,
} from '../js/simulation/workforce.js';
import {
  HOTKEY_ACTIONS,
  READ_ONLY_HOTKEYS,
  defaultKeys,
  bindProblem,
} from '../js/ui/hotkeys.js';
import { createCityHud } from '../js/ui/cityHud.js';

describe('Wave 19B.1 — Dual Bankruptcy Reconciliation, Hard Debt Cap & Competitive MP Retail Parity', () => {
  test('borrow(..., "hard") caps at HARD_CURRENCY_DEBT_LIMIT and budgetMonth clears hardBankrupt <= limit', () => {
    const g = flatGame(1901);
    setSetting(g.state, 'republicMode', true);
    setSetting(g.state, 'stateBudget', true);
    setSetting(g.state, 'customs', true);
    g.state.customs = { hardCurrency: 0 };

    // Borrow up to exact cap succeeds
    const ok1 = borrow(g.state, HARD_CURRENCY_DEBT_LIMIT, 'hard');
    expect(ok1.ok).toBe(true);
    expect(g.state.stateBudget.hardDebt).toBe(HARD_CURRENCY_DEBT_LIMIT);
    expect(g.state.customs.hardCurrency).toBe(HARD_CURRENCY_DEBT_LIMIT);

    // Borrowing 1 unit over cap is rejected
    const over = borrow(g.state, 1, 'hard');
    expect(over.ok).toBe(false);
    expect(g.state.stateBudget.hardDebt).toBe(HARD_CURRENCY_DEBT_LIMIT);

    // Simulate capitalized interest pushing hardDebt over cap -> hardBankrupt becomes true
    g.state.stateBudget.hardDebt = HARD_CURRENCY_DEBT_LIMIT + 500;
    g.state.customs.hardCurrency = 1000;
    g.state.date = { year: 1960, month: 1, day: 1 };
    budgetMonth(g.state);
    expect(g.state.stateBudget.hardBankrupt).toBe(true);

    // Partial repayment brings hardDebt back to <= HARD_CURRENCY_DEBT_LIMIT (still > 0)
    // and next budgetMonth keeps hardBankrupt cleared (parity with repayBudgetLoan)
    const rep = repayBudgetLoan(g.state, 600, 'hard');
    expect(rep.ok).toBe(true);
    expect(g.state.stateBudget.hardDebt).toBeLessThanOrEqual(HARD_CURRENCY_DEBT_LIMIT);
    expect(g.state.stateBudget.hardDebt).toBeGreaterThan(0);
    expect(g.state.stateBudget.hardBankrupt).toBe(false);

    // Also test budgetMonth directly clearing hardBankrupt when hardDebt <= HARD_CURRENCY_DEBT_LIMIT
    g.state.stateBudget.hardBankrupt = true;
    g.state.customs.hardCurrency = 5000; // covers monthly hard interest so debt stays <= limit
    g.state.date = { year: 1960, month: 2, day: 1 };
    budgetMonth(g.state);
    expect(g.state.stateBudget.hardBankrupt).toBe(false);
  });

  test('companyManager auto-draws unused local loan headroom when stateBudget is active', () => {
    const g = flatGame(1902);
    setSetting(g.state, 'stateBudget', true);
    g.state.company.loan = 0;
    g.state.company.money = -5000;
    g.state.date = { year: 1960, month: 2, day: 1 };

    updateMonthly1(g);
    expect(g.state.company.loan).toBeGreaterThanOrEqual(5000);
    expect(g.state.company.money).toBeGreaterThanOrEqual(0);
    expect(g.state.company.numMonthsInTheRed).toBe(0);
    expect(g.state.company.bankrupt).toBe(false);
  });

  test('stateBudget credits Competitive MP human rivals their retail share alongside wages/utilities', () => {
    const g = flatGame(1903);
    setSetting(g.state, 'stateBudget', true);
    setSetting(g.state, 'citizenNeeds', true);
    const guest = g.createHumanCompany('Guest Republic', '#3b82f6');
    guest.money = 10000;
    g.state.company.money = 10000;
    g.state.cityBuildings = [
      { id: 1, buildingId: 'corner_shop', stage: 3, originX: 10, originY: 10, ownerId: null },
      { id: 2, buildingId: 'corner_shop', stage: 3, originX: 20, originY: 10, ownerId: guest.id },
    ];
    g.state.citizenNeeds = {
      food: { demand: 100, supplied: 100 },
      goods: { demand: 100, supplied: 100 },
    };
    g.state.date = { year: 1960, month: 3, day: 1 };

    const rec = budgetMonth(g.state);
    expect(rec).toBeTruthy();
    expect(rec.income.retail).toBeGreaterThan(0);
    // Guest owns 1 of 2 shops -> receives retail share (offsetting modest shop wages)
    expect(guest.ledger.current.byType.retail).toBeGreaterThan(0);
    expect(g.state.company.ledger.current.byType.retail).toBe(guest.ledger.current.byType.retail);
  });
});

describe('Wave 19B.2 — Power/Coal Cold-Start Emergency Floor', () => {
  test('coal_mine and water_pump retain a 0.25 cold-start power floor under blackout while other factories halt', () => {
    const g = flatGame(1904);
    setSetting(g.state, 'republicMode', true);
    setSetting(g.state, 'powerGrid', true);
    setSetting(g.state, 'physicalResources', true);
    setSetting(g.state, 'waterNetwork', false);
    setSetting(g.state, 'workforce', false);

    // Total grid blackout: every building has 0 power
    g.state.powerGrid = { networks: [], byBuilding: { 1: 0, 2: 0, 3: 0 } };
    g.state.cityBuildings = [
      { id: 1, buildingId: 'coal_mine', stage: 3, originX: 10, originY: 10, storage: {} },
      { id: 2, buildingId: 'water_pump', stage: 3, originX: 12, originY: 10, storage: {} },
      { id: 3, buildingId: 'iron_mine', stage: 3, originX: 14, originY: 10, storage: {} },
    ];

    tickSupplyChain(g.state, { force: true });

    // coal_mine produces at >= 0.25 floor (no 'no power' shortage)
    const coalMine = g.state.cityBuildings[0];
    const waterPump = g.state.cityBuildings[1];
    expect(coalMine.storage.coal).toBeGreaterThan(0);
    expect(waterPump.lastRan || (waterPump.storage.water || 0) >= 0).toBe(true);

    const shortages = g.state.supplyChain.shortages || [];
    expect(shortages.some((s) => s.buildingId === 'coal_mine' && s.reason === 'no power')).toBe(false);
    expect(shortages.some((s) => s.buildingId === 'water_pump' && s.reason === 'no power')).toBe(false);
    // Ordinary non-bootstrap mine still halts with 'no power'
    expect(shortages.some((s) => s.buildingId === 'iron_mine' && s.reason === 'no power')).toBe(true);
  });
});

describe('Wave 19B.3 — East vs. West Bloc Price Differentiation', () => {
  test('West pays higher export prices on Tier 2/3 tech goods & cheaper tech imports; East discounts bulk raw imports', () => {
    const g = flatGame(1905);
    for (const [k, val] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, val);
    ensureDualBlocCustoms(g.state);
    refreshCustomsPrices(g.state);

    // West export premium on Tier 2/3 industrial/tech goods
    for (const resId of ['electronics', 'vehicles', 'chemicals', 'clothes', 'robotics']) {
      expect(blocPriceModifier(g.state, resId, 'export', 'west')).toBeGreaterThanOrEqual(1.15);
      const westExp = getEffectiveCustomsPrice(g.state, resId, 'export', 'west');
      const eastExp = getEffectiveCustomsPrice(g.state, resId, 'export', 'east');
      expect(westExp).toBeGreaterThan(eastExp);
    }

    // West import discount modifier on electronics & robotics (Wave 23 anti-arbitrage floor >= 1.15x west export still enforced)
    for (const resId of ['electronics', 'robotics']) {
      expect(blocPriceModifier(g.state, resId, 'import', 'west')).toBeLessThan(1);
      const westExp = getEffectiveCustomsPrice(g.state, resId, 'export', 'west');
      const westImp = getEffectiveCustomsPrice(g.state, resId, 'import', 'west');
      expect(westImp).toBeGreaterThanOrEqual(Math.ceil(westExp * 1.15));
    }

    // East import discount on bulk raw/construction goods
    for (const resId of ['coal', 'gravel', 'steel', 'concrete', 'fuel']) {
      expect(blocPriceModifier(g.state, resId, 'import', 'east')).toBeLessThanOrEqual(0.9);
      const eastImp = getEffectiveCustomsPrice(g.state, resId, 'import', 'east');
      const westImp = getEffectiveCustomsPrice(g.state, resId, 'import', 'west');
      expect(eastImp).toBeLessThan(westImp);
    }

    // Guarded cleanly on republicMode: outside Republic Mode, modifiers stay 1.0
    const classic = flatGame(1906);
    setSetting(classic.state, 'customs', true);
    refreshCustomsPrices(classic.state);
    expect(blocPriceModifier(classic.state, 'electronics', 'export', 'west')).toBe(1);
    expect(blocPriceModifier(classic.state, 'coal', 'import', 'east')).toBe(1);
    expect(getEffectiveCustomsPrice(classic.state, 'electronics', 'export', 'west'))
      .toBe(getEffectiveCustomsPrice(classic.state, 'electronics', 'export', 'east'));
  });
});

describe('Wave 19B.4 — Republic Maintenance Loop, Ledger Tracking, Multi-Core Setting & Diagnostics', () => {
  test('settings presets enable serviceIntervalDays: 180, serviceOnDepotVisit: true, asyncWorkerHorizon: 10', () => {
    expect(DEFAULT_SETTINGS.asyncWorkerHorizon).toBe(0);
    expect(REPUBLIC_MODE_SETTINGS.asyncWorkerHorizon).toBe(10);
    expect(REPUBLIC_MODE_SETTINGS.serviceIntervalDays).toBe(180);
    expect(REPUBLIC_MODE_SETTINGS.serviceOnDepotVisit).toBe(true);
    expect(REALISTIC_REPUBLIC_SETTINGS.asyncWorkerHorizon).toBe(10);
    expect(REALISTIC_REPUBLIC_SETTINGS.serviceIntervalDays).toBe(180);
    expect(REALISTIC_REPUBLIC_SETTINGS.serviceOnDepotVisit).toBe(true);
  });

  test('service.js books repair cash to running ledger, stamps lastRepairFieldPatch on fallback, and diagChecksRepublic flags it', () => {
    const g = flatGame(1907);
    setSetting(g.state, 'republicMode', true);
    g.state.company.money = 100000;

    // Case A: no repair workshop in range -> 25% emergency field-patch + lastRepairFieldPatch flag
    const v = {
      id: 42,
      name: 'Coal Hauler #1',
      tx: 10,
      ty: 10,
      reliability: 40,
      baseReliability: 100,
      wear: 80,
      cost: 20000,
    };
    g.state.vehicles.push(v);
    servicePerformed(g.state, v);
    expect(v.lastRepairFieldPatch).toBe(true);
    expect(v.wear).toBeCloseTo(60, 2);

    const issues = checkRepublicBottlenecks(g.state);
    const patchWarn = issues.find((iss) => iss.id === 'republic-field-patch:42');
    expect(patchWarn).toBeTruthy();
    expect(patchWarn.severity).toBe('warn');
    expect(patchWarn.x).toBe(10);
    expect(patchWarn.y).toBe(10);

    // Case B: stocked Repair Workshop in range -> full repair, ledger 'running' expense booked, flag cleared
    g.state.cityBuildings = g.state.cityBuildings || [];
    g.state.cityBuildings.push({
      id: 99,
      buildingId: 'repair_workshop',
      stage: 3,
      originX: 12,
      originY: 10,
      storage: { steel: 50, electronics: 20 },
    });
    const parts = computeRepairPartsCost(v);
    const runningBefore = g.state.company.ledger.current.byType.running || 0;
    servicePerformed(g.state, v);
    expect(v.lastRepairFieldPatch).toBeUndefined();
    expect(v.wear).toBe(0);
    expect(g.state.company.ledger.current.byType.running).toBe(runningBefore + parts.cash);

    const issuesAfter = checkRepublicBottlenecks(g.state);
    expect(issuesAfter.some((iss) => iss.id === 'republic-field-patch:42')).toBe(false);
  });
});

describe('Wave 19B.5 — Competitive MP Workforce Parity, Hotkeys & City HUD Happiness Drivers', () => {
  test('workforce.js allows human rivals in isRunningPassengerVehicle and recordCommuterDelivery', () => {
    const g = flatGame(1908);
    setSetting(g.state, 'workforce', true);
    setSetting(g.state, 'republicMode', true);
    const guest = g.createHumanCompany('Guest Transit', '#10b981');
    g.state.rivals.push({ id: 999, name: 'AI Rival', isHuman: false });

    const guestBus = { id: 1, ownerId: guest.id, cargoId: 'PASS', capacity: 40, orders: [{ stationId: 10 }], state: 'running' };
    const aiBus = { id: 2, ownerId: 999, cargoId: 'PASS', capacity: 40, orders: [{ stationId: 11 }], state: 'running' };
    expect(isRunningPassengerVehicle(guestBus, g.state)).toBe(true);
    expect(isRunningPassengerVehicle(aiBus, g.state)).toBe(false);

    g.state.cityBuildings = [
      { id: 50, buildingId: 'coal_mine', stage: 3, originX: 15, originY: 15, ownerId: guest.id },
    ];
    const guestStation = { id: 10, ownerId: guest.id, x: 15, y: 15, tiles: [{ x: 15, y: 15, kind: 'bus' }] };
    const aiStation = { id: 11, ownerId: 999, x: 15, y: 15, tiles: [{ x: 15, y: 15, kind: 'bus' }] };

    const aiRes = recordCommuterDelivery(g.state, aiStation, 20);
    expect(aiRes.delivered).toBe(0);

    const guestRes = recordCommuterDelivery(g.state, guestStation, 20);
    expect(guestRes.delivered).toBeGreaterThan(0);
    expect(g.state.cityBuildings[0].deliveredWorkers).toBe(guestRes.delivered);
  });

  test('hotkeys.js documents Alt+1..Alt+6 lenses and assigns non-conflicting Republic window hotkeys', () => {
    const keys = READ_ONLY_HOTKEYS.map((r) => r.keys);
    for (let i = 1; i <= 6; i++) {
      expect(keys).toContain(`Alt+${i}`);
    }
    const defs = defaultKeys();
    for (const id of ['win:trade', 'win:budget', 'win:supplyChain', 'win:simWorkers']) {
      expect(typeof defs[id]).toBe('string');
      expect(defs[id].length).toBe(1);
      expect(bindProblem(defs[id])).toBeNull();
    }
    const allKeys = HOTKEY_ACTIONS.map((a) => a.key);
    expect(new Set(allKeys).size).toBe(allKeys.length);
  });

  test('cityHud.js surfaces Republic citizenNeeds penalties in Happiness pill and routes clicks to issues', () => {
    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    globalThis.Node = class MockNode {};
    const makeEl = (tag) => {
      const classes = new Set();
      const children = [];
      const attrs = {};
      const listeners = {};
      const node = Object.assign(new globalThis.Node(), {
        tagName: tag.toUpperCase(),
        textContent: '',
        style: {},
        children,
        classList: {
          add(...cs) { for (const c of cs) classes.add(c); },
          remove(...cs) { for (const c of cs) classes.delete(c); },
          toggle(c, f) { if (f === undefined ? !classes.has(c) : f) classes.add(c); else classes.delete(c); },
        },
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k]; },
        addEventListener(ev, fn) { listeners[ev] = fn; },
        click() { listeners.click?.(); },
        append(...items) { for (const it of items) if (it && typeof it === 'object') children.push(it); },
        appendChild(ch) { children.push(ch); return ch; },
        removeChild(ch) { const i = children.indexOf(ch); if (i >= 0) children.splice(i, 1); },
      });
      return node;
    };
    globalThis.document = {
      createElement: makeEl,
      createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
      getElementById: () => null,
    };
    try {
      const opened = [];
      const host = makeEl('main');
      const state = {
        tick: 100,
        settings: { republicMode: true },
        citizenNeeds: { winterColdPenalty: 12, blackoutPenalty: 8, waterShortagePenalty: 0, sewagePenalty: 5, wastePenalty: 0 },
      };
      const app = {
        game: {
          state,
          computeCityHappiness: () => ({ overall: 48, rating: 'Struggling' }),
        },
        open: (win) => opened.push(win),
      };
      const hud = createCityHud(app, host);
      const happyBtn = hud.el.children[1];
      const title = happyBtn.getAttribute('title');
      expect(title).toContain('Cold -12');
      expect(title).toContain('Blackout -8');
      expect(title).toContain('Sewage -5');
      expect(title).toContain('Issues');
      happyBtn.click();
      expect(opened).toEqual(['issues']);
      hud.destroy();
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });
});

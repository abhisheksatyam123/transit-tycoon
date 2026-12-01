/** City taxes (cityBudget.js), R/C/I demand (cityDemand.js) and their wiring into happiness, zoning and the ledger. */
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { DEFAULT_SETTINGS, CITY_MODE_SETTINGS } from '../js/simulation/settings.js';
import {
  getTaxRate, taxHappinessDelta, taxBase, monthlyTaxIncome, townServed, collectedTaxRate,
  TAX_RATE_NEUTRAL, TAX_RATE_MAX, TAX_PER_PAYER_PERCENT,
} from '../js/simulation/cityBudget.js';
import { computeRciDemand, rciLabel } from '../js/simulation/cityDemand.js';
import { computeCityHappiness } from '../js/simulation/cityServices.js';
import { paintZoneRect, tickZoning } from '../js/simulation/zoning.js';
import { categoryTotals, yearColumns, INCOME_TYPES } from '../js/ui/windows/finances.js';
import { SETTING_META } from '../js/ui/settingsGroups.js';

const town = { id: 0, x: 50, y: 50, population: 1000 };

describe('city taxes', () => {
  test('off by default; on in the City preset; each setting has one meta entry', () => {
    expect(DEFAULT_SETTINGS.cityTaxes).toBe(false);
    expect(DEFAULT_SETTINGS.rciDemand).toBe(false);
    expect(DEFAULT_SETTINGS.cityTaxRate).toBe(TAX_RATE_NEUTRAL);
    expect(CITY_MODE_SETTINGS.cityTaxes).toBe(true);
    expect(CITY_MODE_SETTINGS.rciDemand).toBe(true);
    for (const k of ['cityTaxes', 'cityTaxRate', 'rciDemand']) expect(SETTING_META.filter((m) => m.key === k).length).toBe(1);
    const state = { settings: {}, towns: [town], stations: [{ x: 52, y: 50 }], cityBuildings: [] };
    expect(monthlyTaxIncome(state)).toBe(0);
    expect(taxHappinessDelta(state)).toBe(0);
  });

  test('rate clamps; happiness falls above neutral and rises below', () => {
    const s = (rate) => ({ settings: { cityTaxes: true, cityTaxRate: rate } });
    expect(getTaxRate(s(99))).toBe(TAX_RATE_MAX);
    expect(getTaxRate(s(-3))).toBe(0);
    expect(getTaxRate({ settings: { cityTaxes: true } })).toBe(TAX_RATE_NEUTRAL);
    expect(taxHappinessDelta(s(TAX_RATE_NEUTRAL))).toBe(0);
    expect(taxHappinessDelta(s(10))).toBe(-8);
    expect(taxHappinessDelta(s(0))).toBe(18);
    // heavy taxes: above 12% each percent costs 4 and only half of it is collected
    expect(taxHappinessDelta(s(12))).toBe(-12);
    expect(taxHappinessDelta(s(20))).toBe(-44);
    expect(collectedTaxRate(10)).toBe(10);
    expect(collectedTaxRate(20)).toBe(16);
  });

  test('only towns with a player station nearby are taxed; city buildings always are', () => {
    const rival = { x: 51, y: 50, ownerId: 7 };
    const far = { x: 90, y: 90 };
    const base = (stations, cityBuildings = []) => taxBase({ settings: {}, towns: [town], stations, cityBuildings });
    expect(base([rival, far]).townResidents).toBe(0);
    expect(townServed({ settings: {}, stations: [{ x: 55, y: 55 }] }, town)).toBe(true);
    const b = base([{ x: 55, y: 55 }], [
      { buildingId: 'cottage', category: 'residential', stage: 3 }, // 18 residents
      { buildingId: 'corner_shop', category: 'commercial', stage: 3 }, // 24 jobs -> 12 business taxpayers
      { buildingId: 'highrise_res', category: 'residential', stage: 1 }, // unfinished: not taxed
    ]);
    expect(b).toEqual({ servedTowns: 1, townResidents: 1000, cityResidents: 18, business: 12, total: 1030 });
    const state = { settings: { cityTaxes: true, cityTaxRate: 10 }, towns: [town], stations: [{ x: 55, y: 55 }], cityBuildings: [] };
    expect(monthlyTaxIncome(state)).toBe(Math.round(1000 * 10 * TAX_PER_PAYER_PERCENT));
  });

  test('tax rate shifts the city score and served towns only (and the cache sees the change)', () => {
    const g = Game.create({ seed: 3, settings: { cityTaxes: true } });
    const neutral = computeCityHappiness(g.state);
    g.state.settings.cityTaxRate = 16;
    const high = computeCityHappiness(g.state);
    expect(high.taxes).toBe(-28);
    expect(high.overall).toBe(Math.max(0, neutral.overall - 28));
    // no stations yet: no town pays tax, so no town's mood changes
    expect(high.townScores[0].taxes).toBe(0);
    expect(high.townScores[0].overall).toBe(neutral.townScores[0].overall);
    // serve town 0 with a stop: its mood drops (cache keyed on the station count)
    const t = g.state.towns[0];
    let built = false;
    for (let r = 0; r < 8 && !built; r++) for (let dy = -r; dy <= r && !built; dy++) for (let dx = -r; dx <= r && !built; dx++) {
      const res = g.buildRoadStop(t.x + dx, t.y + dy, 'bus');
      if (res && res.ok) built = true;
    }
    expect(built).toBe(true);
    const served = computeCityHappiness(g.state);
    const s0 = served.townScores.find((s) => s.id === (t.id != null ? t.id : 0));
    expect(s0.taxes).toBe(-28);
    const n0 = neutral.townScores.find((s) => s.id === s0.id);
    expect(s0.overall).toBe(Math.max(0, n0.overall - 28));
  });

  test('collected monthly in the ledger as taxes once a town is served', () => {
    const g = Game.create({ seed: 2, settings: { cityTaxes: true } });
    const t = g.state.towns[0];
    let built = false;
    for (let r = 0; r < 8 && !built; r++) for (let dy = -r; dy <= r && !built; dy++) for (let dx = -r; dx <= r && !built; dx++) {
      const res = g.buildRoadStop(t.x + dx, t.y + dy, 'bus');
      if (res && res.ok) built = true;
    }
    expect(built).toBe(true);
    expect(taxBase(g.state).servedTowns).toBeGreaterThan(0);
    const before = g.state.company.money;
    g.stepDays(65);
    const months = [g.state.company.ledger.current, ...g.state.company.ledger.history];
    const taxed = months.reduce((a, m) => a + ((m.byType || {}).taxes || 0), 0);
    expect(taxed).toBeGreaterThan(0);
    expect(Number.isFinite(g.state.company.money - before)).toBe(true);
  }, 60000);

  test('finances count taxes and contracts as revenue', () => {
    expect(INCOME_TYPES.has('taxes')).toBe(true);
    expect(categoryTotals({ income: 100, taxes: 50, contracts: 20, running: 30 }).revenue).toBe(170);
    const [col] = yearColumns([{ income: 100, taxes: 40, running: -30 }], 1950);
    expect(col.income).toBe(140);
    expect(col.expenses).toBe(30);
  });

  test('finances count city commerce (supply-chain exports) as revenue, not expense', () => {
    expect(INCOME_TYPES.has('commerce')).toBe(true);
    const [col] = yearColumns([{ commerce: 5000, running: -100 }], 1950);
    expect(col.income).toBe(5000);
    expect(col.expenses).toBe(100);
  });
});

describe('R/C/I demand', () => {
  const st = (cityBuildings, settings = {}) => ({ settings, towns: [], cityBuildings });

  test('an empty city wants all three; jobs attract residents; residents want shops and jobs', () => {
    const empty = computeRciDemand(st([]));
    expect(empty.R).toBeGreaterThan(0);
    expect(empty.C).toBeGreaterThan(0);
    expect(empty.I).toBeGreaterThan(0);
    const houses = Array.from({ length: 3 }, () => ({ buildingId: 'highrise_res', stage: 3 })); // 1080 residents
    const dorm = computeRciDemand(st(houses));
    expect(dorm.R).toBeLessThan(0);
    expect(dorm.C).toBeGreaterThan(0);
    expect(dorm.I).toBeGreaterThan(0);
    const factories = Array.from({ length: 3 }, () => ({ buildingId: 'car_factory', stage: 1 })); // under construction counts
    const jobsOnly = computeRciDemand(st(factories));
    expect(jobsOnly.R).toBeGreaterThan(0);
    expect(jobsOnly.I).toBeLessThan(0);
  });

  test('high taxes and unhappiness lower demand', () => {
    const base = computeRciDemand(st([]));
    const taxed = computeRciDemand(st([], { cityTaxes: true, cityTaxRate: 20 }));
    expect(taxed.R).toBeLessThan(base.R);
    expect(taxed.C).toBeLessThan(base.C);
    expect(computeRciDemand(st([]), { happiness: 10 }).R).toBeLessThan(computeRciDemand(st([]), { happiness: 90 }).R);
    expect(rciLabel({ R: 5, C: -3, I: 0 })).toBe('R +5 · C -3 · I 0');
  });

  test('zoning develops only zone types with positive demand', () => {
    const g = Game.create({ seed: 4, settings: { rciDemand: true } });
    const s = g.state;
    s.cityBuildings ||= [];
    // make residential demand negative: plenty of residents and no jobs
    for (let i = 0; i < 6; i++) s.cityBuildings.push({ id: 90000 + i, buildingId: 'highrise_res', category: 'residential', stage: 3, x: -1, y: -1 });
    expect(computeRciDemand(s, { happiness: computeCityHappiness(s).overall }).R).toBeLessThan(0);
    // paint a residential block next to the first town's roads
    const t = s.towns[0];
    const painted = paintZoneRect(s, t.x - 8, t.y - 8, t.x + 8, t.y + 8, 'R');
    expect(painted.painted).toBeGreaterThan(0);
    const n0 = s.cityBuildings.length;
    for (let k = 0; k < 20; k++) { s.tick = 48 * (k + 1); tickZoning(s); }
    expect(s.cityBuildings.length).toBe(n0);
    // with demand off the same zones develop
    s.settings.rciDemand = false;
    for (let k = 20; k < 40; k++) { s.tick = 48 * (k + 1); tickZoning(s); }
    expect(s.cityBuildings.length).toBeGreaterThan(n0);
  }, 60000);
});

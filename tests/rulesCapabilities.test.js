/**
 * Phase 2C: Tests for `js/simulation/rules.js` capability predicates and leaf-module purity.
 */
import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_SETTINGS,
  CITY_MODE_SETTINGS,
  REPUBLIC_MODE_SETTINGS,
  REALISTIC_REPUBLIC_SETTINGS,
} from '../js/simulation/settings.js';
import { isNationMode, isTechDrivenAges } from '../js/simulation/researchState.js';
import {
  hasRepublicMode,
  hasPhysicalConstruction,
  hasCityServices,
  hasSupplyChain,
  hasTechDrivenAges,
  hasNationMode,
  hasWasteNetwork,
  hasStateBudget,
  hasServiceUpkeep,
  hasCityTaxes,
  hasHappinessGrowth,
  hasWorkforce,
  hasCitizenNeeds,
  getModeCapabilities,
} from '../js/simulation/rules.js';
import { wasteEnabled } from '../js/simulation/wasteNetwork.js';
import { stateBudgetEnabled } from '../js/simulation/stateBudget.js';
import { serviceUpkeep } from '../js/simulation/serviceUpkeep.js';
import { taxHappinessDelta, monthlyTaxIncome } from '../js/simulation/cityBudget.js';
import { applyHappinessGrowth } from '../js/simulation/happinessGrowth.js';
import { computeRciDemand } from '../js/simulation/cityDemand.js';

const ROOT = join(import.meta.dir, '..');

describe('rules.js leaf-module purity & zero circular dependencies', () => {
  test('rules.js only imports from ./settings.js and ./researchState.js and uses no DOM globals', () => {
    const src = readFileSync(join(ROOT, 'js/simulation/rules.js'), 'utf8');
    const imports = [...src.matchAll(/import\s+[^'"]*?from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    expect(imports.sort()).toEqual(['./researchState.js', './settings.js']);
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    expect(/\b(window|document|localStorage|sessionStorage)\b/.test(codeOnly)).toBe(false);
  });

  test('rules.js introduces zero import cycles in js/simulation', async () => {
    // Reuses the simulation import-graph cycle invariant check on rules.js and all refactored modules.
    const { readdirSync, statSync } = await import('node:fs');
    const { dirname, normalize } = await import('node:path');
    const simDir = join(ROOT, 'js/simulation');
    const walk = (d, out = []) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p, out);
        else if (p.endsWith('.js')) out.push(normalize(p));
      }
      return out;
    };
    const files = walk(simDir);
    const fileSet = new Set(files);
    const adj = new Map(files.map((f) => [f, []]));
    const re = /(?:import|export)\s+(?:[^"']*?\s+from\s+)?["'](\.[^"']+)["']/g;
    for (const f of files) {
      for (const m of readFileSync(f, 'utf8').matchAll(re)) {
        const t = normalize(join(dirname(f), m[1]));
        if (fileSet.has(t)) adj.get(f).push(t);
      }
    }
    const rulesPath = normalize(join(simDir, 'rules.js'));
    // Verify rules.js has no path back to itself.
    const seen = new Set();
    const stack = [...adj.get(rulesPath)];
    while (stack.length > 0) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const nxt of adj.get(cur) || []) stack.push(nxt);
    }
    expect(seen.has(rulesPath)).toBe(false);
  });
});

describe('rules.js capabilities across game modes', () => {
  test('null / undefined / Classic (default) state disables all optional mode capabilities', () => {
    for (const state of [null, undefined, {}, { settings: {} }, { settings: { ...DEFAULT_SETTINGS } }]) {
      expect(hasRepublicMode(state)).toBe(false);
      expect(hasPhysicalConstruction(state)).toBe(false);
      expect(hasCityServices(state)).toBe(false);
      expect(hasSupplyChain(state)).toBe(false);
      expect(hasTechDrivenAges(state)).toBe(false);
      expect(hasNationMode(state)).toBe(false);
      expect(hasWasteNetwork(state)).toBe(false);
      expect(hasStateBudget(state)).toBe(false);

      const caps = getModeCapabilities(state);
      expect(Object.isFrozen(caps)).toBe(true);
      expect(caps).toEqual({
        republicMode: false,
        physicalConstruction: false,
        cityServices: false,
        supplyChain: false,
        techDrivenAges: false,
        nationMode: false,
        wasteNetwork: false,
        stateBudget: false,
      });
    }
  });

  test('City mode (CITY_MODE_SETTINGS) enables cityServices only', () => {
    const state = { settings: { ...CITY_MODE_SETTINGS } };
    expect(hasRepublicMode(state)).toBe(false);
    expect(hasPhysicalConstruction(state)).toBe(false);
    expect(hasCityServices(state)).toBe(true);
    expect(hasSupplyChain(state)).toBe(false);
    expect(hasTechDrivenAges(state)).toBe(false);
    expect(hasNationMode(state)).toBe(false);
    expect(hasWasteNetwork(state)).toBe(false);
    expect(hasStateBudget(state)).toBe(false);

    expect(hasServiceUpkeep(state)).toBe(true);
    expect(hasCityTaxes(state)).toBe(true);
    expect(hasHappinessGrowth(state)).toBe(true);
    expect(getModeCapabilities(state)).toEqual({
      republicMode: false,
      physicalConstruction: false,
      cityServices: true,
      supplyChain: false,
      techDrivenAges: false,
      nationMode: false,
      wasteNetwork: false,
      stateBudget: false,
    });
  });

  test('Republic mode (REPUBLIC_MODE_SETTINGS) enables Republic, City Services, Supply Chain, Tech Ages, Waste, and State Budget (without Physical Construction)', () => {
    const state = { settings: { ...REPUBLIC_MODE_SETTINGS } };
    expect(hasRepublicMode(state)).toBe(true);
    expect(hasPhysicalConstruction(state)).toBe(false);
    expect(hasCityServices(state)).toBe(true);
    expect(hasSupplyChain(state)).toBe(true);
    expect(hasTechDrivenAges(state)).toBe(true);
    expect(hasNationMode(state)).toBe(false);
    expect(hasWasteNetwork(state)).toBe(true);
    expect(hasStateBudget(state)).toBe(true);

    expect(hasCityTaxes(state)).toBe(false);
    expect(hasServiceUpkeep(state)).toBe(true);
    expect(hasHappinessGrowth(state)).toBe(true);
    expect(hasWorkforce(state)).toBe(true);
    expect(hasCitizenNeeds(state)).toBe(true);
    expect(getModeCapabilities(state)).toEqual({
      republicMode: true,
      physicalConstruction: false,
      cityServices: true,
      supplyChain: true,
      techDrivenAges: true,
      nationMode: false,
      wasteNetwork: true,
      stateBudget: true,
    });
  });

  test('Realistic Republic mode (REALISTIC_REPUBLIC_SETTINGS) also enables physicalConstruction', () => {
    const state = { settings: { ...REALISTIC_REPUBLIC_SETTINGS } };
    expect(hasRepublicMode(state)).toBe(true);
    expect(hasPhysicalConstruction(state)).toBe(true);
    expect(hasCityServices(state)).toBe(true);
    expect(hasSupplyChain(state)).toBe(true);
    expect(hasTechDrivenAges(state)).toBe(true);
    expect(hasNationMode(state)).toBe(false);
    expect(hasWasteNetwork(state)).toBe(true);
    expect(hasStateBudget(state)).toBe(true);

    expect(getModeCapabilities(state)).toEqual({
      republicMode: true,
      physicalConstruction: true,
      cityServices: true,
      supplyChain: true,
      techDrivenAges: true,
      nationMode: false,
      wasteNetwork: true,
      stateBudget: true,
    });
  });

  test('Nation Mode enables nationMode and mirrors researchState.isNationMode', () => {
    const nationState = { settings: {}, nation: { enabled: true, era: 'stone_age', unlocked: ['foraging_stone'] } };
    expect(hasNationMode(nationState)).toBe(true);
    expect(hasNationMode(nationState)).toBe(isNationMode(nationState));
    expect(hasRepublicMode(nationState)).toBe(false);
    expect(hasPhysicalConstruction(nationState)).toBe(false);
    expect(hasCityServices(nationState)).toBe(false);
    expect(hasSupplyChain(nationState)).toBe(false);
    expect(hasTechDrivenAges(nationState)).toBe(false);
    expect(hasWasteNetwork(nationState)).toBe(false);
    expect(hasStateBudget(nationState)).toBe(false);

    expect(getModeCapabilities(nationState)).toEqual({
      republicMode: false,
      physicalConstruction: false,
      cityServices: false,
      supplyChain: false,
      techDrivenAges: false,
      nationMode: true,
      wasteNetwork: false,
      stateBudget: false,
    });

    expect(hasNationMode({ nation: { enabled: false } })).toBe(false);
  });

  test('standalone flag combinations match exact existing module semantics', () => {
    const wasteOnly = { settings: { wasteManagement: true } };
    expect(hasWasteNetwork(wasteOnly)).toBe(true);
    expect(wasteEnabled(wasteOnly)).toBe(true);
    expect(hasRepublicMode(wasteOnly)).toBe(false);

    const physOnly = { settings: { physicalResources: true } };
    expect(hasSupplyChain(physOnly)).toBe(true);
    expect(hasRepublicMode(physOnly)).toBe(false);

    const techAges = { settings: { techDrivenAges: true } };
    expect(hasTechDrivenAges(techAges)).toBe(isTechDrivenAges(techAges));
    expect(hasTechDrivenAges(techAges)).toBe(true);

    const pubSvc = { settings: { publicServices: true } };
    expect(hasCityServices(pubSvc)).toBe(true);
    expect(hasServiceUpkeep(pubSvc)).toBe(false);

    const budgetOnly = { settings: { stateBudget: true } };
    expect(hasStateBudget(budgetOnly)).toBe(true);
    expect(stateBudgetEnabled(budgetOnly)).toBe(true);

    // Refactored modules retain exact per-setting behavior without cross-enabling each other.
    const happinessOnly = { settings: { happinessGrowth: true }, cityBuildings: [{ buildingId: 'clinic', category: 'civic', stage: 3, cost: 10000 }], towns: [{ id: 0, x: 10, y: 10, population: 1000 }], stations: [{ x: 10, y: 10 }] };
    expect(serviceUpkeep(happinessOnly)).toBe(0);
    expect(monthlyTaxIncome(happinessOnly)).toBe(0);
    expect(taxHappinessDelta(happinessOnly)).toBe(0);

    const repState = { settings: { ...REPUBLIC_MODE_SETTINGS, cityTaxRate: 16 }, towns: [{ id: 0, x: 10, y: 10, population: 1000 }], stations: [{ x: 10, y: 10 }], cityBuildings: [] };
    expect(monthlyTaxIncome(repState)).toBe(0);
    expect(taxHappinessDelta(repState)).toBe(0);
    expect(applyHappinessGrowth({ settings: {} })).toBe(false);
    const dNoTax = computeRciDemand({ settings: { cityTaxes: false, cityTaxRate: 20 }, cityBuildings: [], towns: [] });
    const dTax = computeRciDemand({ settings: { cityTaxes: true, cityTaxRate: 20 }, cityBuildings: [], towns: [] });
    expect(dTax.R).toBeLessThan(dNoTax.R);
  });
});

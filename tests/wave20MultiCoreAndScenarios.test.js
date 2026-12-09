/**
 * Wave 20 Multi-Core Offload Consumption, Story Scenarios UI & Republic Dispatches QA tests.
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import {
  applyCommitsToState,
  getWorkerMetrics,
  getAsyncWorkerHorizon,
  tickMultiCoreWorkers,
  attachSimWorkerPool,
} from '../js/simulation/tick.js';
import { createWorkerOffload } from '../js/simulation/workerOffload.js';
import { hasCachedRoute, getRouteCacheStats } from '../js/simulation/routeCache.js';
import { computeCityHappiness } from '../js/simulation/cityServices.js';
import { getWorkerDiagnosticsSummary, scanIssues } from '../js/ui/diagCache.js';
import { tickRepublicDispatches } from '../js/simulation/republicDispatches.js';
import { ensureRandomGoals, randomGoalSnapshot } from '../js/simulation/randomGoals.js';
import { borrow } from '../js/simulation/stateBudget.js';
import { ensureDualBlocCustoms } from '../js/simulation/customs.js';
import { collectCommandPaletteItems } from '../js/ui/commandPalette.js';
import { ROLE_SPATIAL, ROLE_PATH, createSimWorkerPool } from '../js/workers/simWorkerPool.js';
import { handleEconMessage } from '../js/workers/econWorker.js';
import { handleSpatialMessage } from '../js/workers/spatialWorker.js';
import { handlePathMessage } from '../js/workers/pathWorker.js';

function createMockWorkerFactory() {
  return (role, _url, index) => {
    const localCache = new Map();
    const worker = {
      role,
      index,
      terminated: false,
      onmessage: null,
      onerror: null,
      postMessage(msg) {
        let out;
        if (role === ROLE_SPATIAL) out = handleSpatialMessage(msg, localCache);
        else if (role === ROLE_PATH) out = handlePathMessage(msg, localCache);
        else out = handleEconMessage(msg, localCache);
        if (!worker.terminated && typeof worker.onmessage === 'function') {
          worker.onmessage({ data: out.response });
        }
      },
      terminate() {
        worker.terminated = true;
      },
    };
    return worker;
  };
}

describe('Wave 20 [P0]: Multi-Core Commit Consumption & Non-Enumerable Metrics', () => {
  test('applyCommitsToState feeds setCachedEnvMap & setCachedRoute and keeps workerMetrics non-enumerable', () => {
    const g = Game.create({ seed: 7, width: 16, height: 16, townCount: 1, industryCount: 1 });
    const state = g.state;
    state.settings = { ...(state.settings || {}), asyncWorkerHorizon: 10, environment: true };
    state.tick = 20;

    const cells = state.map.width * state.map.height;
    const highPollution = new Float32Array(cells).fill(95);
    const highNoise = new Float32Array(cells).fill(90);

    const routeKey = 'road|2,2|0|0|5,2';
    const routePath = [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }, { x: 5, y: 2 }];
    const navSig = 123456;

    applyCommitsToState(state, [
      {
        jobId: 1,
        role: ROLE_SPATIAL,
        kind: 'env_grid',
        dispatchTick: 10,
        commitTick: 20,
        signature: 999,
        result: {
          kind: 'env_grid',
          width: state.map.width,
          height: state.map.height,
          noise: highNoise,
          pollution: highPollution,
          maxNoise: 90,
          maxPollution: 95,
        },
      },
      {
        jobId: 2,
        role: ROLE_PATH,
        kind: 'path_batch',
        dispatchTick: 10,
        commitTick: 20,
        signature: navSig,
        result: {
          signature: navSig,
          solvedCount: 1,
          failedCount: 0,
          results: [{ key: routeKey, found: true, steps: 3, path: routePath }],
        },
      },
    ], 20);

    // 1. workerMetrics is readable via property & helper, but non-enumerable (never bloats JSON.stringify)
    expect(state.workerMetrics).toBeDefined();
    expect(getWorkerMetrics(state)).toBe(state.workerMetrics);
    expect(state.workerMetrics.totalCommitted).toBe(2);
    expect(Object.prototype.propertyIsEnumerable.call(state, 'workerMetrics')).toBe(false);
    expect(Object.prototype.propertyIsEnumerable.call(state, '_workerCommits')).toBe(false);
    const serialized = JSON.stringify(state);
    expect(serialized).not.toContain('workerMetrics');
    expect(serialized).not.toContain('_workerCommits');

    // 2. routeCache received the committed path and no unbounded routesByKey object exists
    expect(state._workerCommits.path.routesByKey).toBeUndefined();
    expect(hasCachedRoute(state, navSig, routeKey)).toBe(true);
    expect(getRouteCacheStats(state).size).toBe(1);

    // 3. cityServices computeCityHappiness consumes the worker-cached high-pollution envMap
    const hapCached = computeCityHappiness(state);
    const hapFresh = computeCityHappiness(state, { forceEnv: true });
    expect(hapCached.townScores.length).toBeGreaterThan(0);
    expect(hapCached.townScores[0].environment).toBeLessThan(hapFresh.townScores[0].environment);
  });

  test('workerOffload short-circuits legacy env and route dispatches when asyncWorkerHorizon > 0', () => {
    const g = Game.create({ seed: 7, width: 16, height: 16, townCount: 1, industryCount: 1 });
    g.state.cityBuildings = [{ id: 1, buildingId: 'clinic', stage: 3, x: 4, y: 4 }];
    g.state.vehicles = [{
      id: 1,
      kind: 'road',
      state: 'loading',
      tx: 4,
      ty: 4,
      orderIndex: 0,
      orders: [{ stationId: 1 }, { stationId: 2 }],
    }];

    let envCalls = 0;
    let routeCalls = 0;
    const mockSimPool = {
      computeEnvironmentPacked: () => { envCalls++; return Promise.resolve(null); },
      computeRoutesParallel: () => { routeCalls++; return Promise.resolve({ results: [] }); },
      noteSkippedBatch: () => {},
    };

    const offload = createWorkerOffload();
    const app = { game: g, simPool: mockSimPool, simCache: {} };
    const renderer = { overlay: { environment: true } };

    // With horizon > 0, legacy offload must short-circuit completely
    g.state.settings = { ...(g.state.settings || {}), asyncWorkerHorizon: 10 };
    expect(getAsyncWorkerHorizon(g.state)).toBe(10);
    offload.step(app, renderer, 0, () => true);
    expect(envCalls).toBe(0);
    expect(routeCalls).toBe(0);

    // With horizon === 0 (Classic), legacy offload runs normally
    g.state.settings.asyncWorkerHorizon = 0;
    offload.step(app, renderer, 0, () => true);
    expect(envCalls).toBe(1);
  });

  test('diagCache reuses fresh worker diagnostics summary within 40 ticks when force=false', async () => {
    const g = Game.create({ seed: 7, width: 16, height: 16, townCount: 1, industryCount: 1 });
    g.state.settings = { ...(g.state.settings || {}), asyncWorkerHorizon: 10 };
    g.state.tick = 30;

    applyCommitsToState(g.state, [{
      jobId: 9,
      role: ROLE_SPATIAL,
      kind: 'diagnostics',
      dispatchTick: 20,
      commitTick: 30,
      signature: 42,
      result: {
        kind: 'diagnostics',
        healthScore: 78,
        severityCounts: { error: 1, warn: 1, info: 0 },
        issues: [
          { id: 'republic-blackout:1', severity: 'error', category: 'republic', score: 90, x: 4, y: 4, entityId: 1 },
          { id: 'vehicle-lost:2', severity: 'warn', category: 'vehicles', score: 65, x: 5, y: 5, entityId: 2 },
        ],
        hotspots: [{ id: 'republic-blackout:1', x: 4, y: 4, severity: 'error', score: 90 }],
      },
    }], 30);

    g.state.tick = 55; // 25 ticks old (<= 40) -> fresh
    const summary = getWorkerDiagnosticsSummary(g);
    expect(summary).not.toBeNull();
    expect(summary.healthScore).toBe(78);
    expect(summary.severityCounts).toEqual({ error: 1, warn: 1, info: 0 });
    expect(summary.hotspots.length).toBe(1);

    let scanned = scanIssues(g, false);
    for (let i = 0; i < 100 && scanned.error === 'Loading…'; i++) {
      await new Promise((r) => setTimeout(r, 10));
      scanned = scanIssues(g, false);
    }
    expect(scanned.fromWorker).toBeUndefined();
    expect(Array.isArray(scanned.issues)).toBe(true);

    g.state.tick = 85; // 55 ticks old (> 40) -> stale
    expect(getWorkerDiagnosticsSummary(g)).toBeNull();
  });

  test('full tickMultiCoreWorkers loop stays deterministic and keeps workerMetrics non-enumerable', () => {
    const g = Game.create({ seed: 11, width: 24, height: 24, townCount: 2, industryCount: 2 });
    g.state.settings = { ...(g.state.settings || {}), asyncWorkerHorizon: 10 };
    const pool = createSimWorkerPool({
      enabled: true,
      horizon: 10,
      hardwareConcurrency: 6,
      workerFactory: createMockWorkerFactory(),
    });
    attachSimWorkerPool(g.state, pool);
    for (let i = 0; i < 32; i++) {
      g.step();
      tickMultiCoreWorkers(g.state, pool);
    }
    expect(getWorkerMetrics(g.state).totalCommitted).toBeGreaterThan(0);
    expect(JSON.stringify(g.state)).not.toContain('workerMetrics');
    pool.destroy();
  });
});

describe('Wave 20 [P1]: Republic Dispatches False-Positive Fixes', () => {
  function makeRepublicState(overrides = {}) {
    return {
      tick: 100,
      dayCounter: 10,
      seed: 1960,
      date: { year: 1960, month: 9, day: 15 },
      settings: { republicMode: true, techDrivenAges: true },
      news: [],
      cityBuildings: [],
      towns: [],
      ...overrides,
    };
  }

  test('coal_power_plant counts as heating plant in October frost readiness check', () => {
    const state = makeRepublicState({
      date: { year: 1960, month: 9, day: 15 },
      citizenNeeds: { winter: false, heatingRatio: 1 },
      cityBuildings: [
        { id: 1, buildingId: 'prefab_panel_block', category: 'residential', stage: 3 },
        { id: 2, buildingId: 'coal_power_plant', category: 'industrial', stage: 3 },
      ],
    });
    const fired = tickRepublicDispatches(state);
    expect(fired.map((d) => d.id)).not.toContain('frost_readiness_warning');
  });

  test('hard_currency_crunch ignores East-only monthImportCost and triggers only on Western hard-currency imports', () => {
    // East-only import (monthImportCost > 0, no Western hard-currency import fields) -> NO false positive
    const eastOnly = makeRepublicState({
      date: { year: 1960, month: 5, day: 10 },
      customs: { hardCurrency: 500, monthImportCost: 1500, byBloc: { east: { importCost: 1500 }, west: { importCost: 0 } } },
    });
    expect(tickRepublicDispatches(eastOnly).map((d) => d.id)).not.toContain('hard_currency_crunch');

    // Western hard-currency import via monthImportHard -> fires
    const westHard = makeRepublicState({
      date: { year: 1960, month: 5, day: 10 },
      customs: { hardCurrency: 500, monthImportHard: 400 },
    });
    expect(tickRepublicDispatches(westHard).map((d) => d.id)).toContain('hard_currency_crunch');

    // Western import via byBloc.west.importCost -> fires
    const westBloc = makeRepublicState({
      date: { year: 1960, month: 5, day: 10 },
      customs: { hardCurrency: 500, byBloc: { west: { importCost: 300 } } },
    });
    expect(tickRepublicDispatches(westBloc).map((d) => d.id)).toContain('hard_currency_crunch');

    // Western import via tradeBalance.hardCost -> fires
    const westBalance = makeRepublicState({
      date: { year: 1960, month: 5, day: 10 },
      customs: { hardCurrency: 500, tradeBalance: { hardCost: 250 } },
    });
    expect(tickRepublicDispatches(westBalance).map((d) => d.id)).toContain('hard_currency_crunch');
  });

  test('first_winter_survived requires at least 1 completed residential building during winter', () => {
    // Empty map (0 residential buildings): should NOT fire in April
    const emptyRep = makeRepublicState({
      date: { year: 1961, month: 0, day: 10 },
      citizenNeeds: { winter: true, heatingRatio: 1 },
      cityBuildings: [],
    });
    tickRepublicDispatches(emptyRep);
    emptyRep.date = { year: 1961, month: 3, day: 2 };
    emptyRep.citizenNeeds = { winter: false, heatingRatio: 1 };
    expect(tickRepublicDispatches(emptyRep).map((d) => d.id)).not.toContain('first_winter_survived');

    // With 1 completed residential building during winter & heatingRatio >= 0.85: SHOULD fire in April
    const housedRep = makeRepublicState({
      date: { year: 1961, month: 0, day: 10 },
      citizenNeeds: { winter: true, heatingRatio: 0.92 },
      cityBuildings: [
        { id: 1, buildingId: 'prefab_panel_block', category: 'residential', stage: 3 },
      ],
    });
    tickRepublicDispatches(housedRep);
    housedRep.date = { year: 1961, month: 3, day: 2 };
    housedRep.citizenNeeds = { winter: false, heatingRatio: 0.92 };
    expect(tickRepublicDispatches(housedRep).map((d) => d.id)).toContain('first_winter_survived');
  });
});

describe('Wave 20 [P1]: Five-Year Plan Directives in Story Scenarios & Command Palette Seed', () => {
  test('ensureRandomGoals & randomGoalSnapshot run FYP-01..08 on Story Scenarios without custom goals', () => {
    for (const scId of ['iron_valley_1960', 'krasny_frostline', 'delta_free_port']) {
      const state = {
        scenario: scId,
        settings: { republicMode: scId !== 'delta_free_port', techDrivenAges: true },
        company: { cargoDelivered: {} },
        cityBuildings: [],
        towns: [],
        stations: [],
        vehicles: [],
        news: [],
      };
      const rec = ensureRandomGoals(state);
      expect(rec).not.toBeNull();
      const snap = randomGoalSnapshot({ state });
      expect(snap.total).toBe(8);
      expect(snap.goals[0].directiveCode).toBe('FYP-01');
      expect(snap.goals[7].directiveCode).toBe('FYP-08');
    }

    // Stress tests and custom-goal scenarios remain excluded
    expect(ensureRandomGoals({ scenario: 'stress_s', settings: { republicMode: true } })).toBeNull();
    expect(ensureRandomGoals({ scenario: 'custom_sc', goals: [{ id: 'g1' }], settings: { republicMode: true } })).toBeNull();
  });

  test('commandPalette scenario launch preserves sc.defaults.seed instead of overwriting with seed: 1', () => {
    let capturedOpts = null;
    const mockApp = {
      newGame: (opts) => { capturedOpts = opts; return Promise.resolve(); },
      toast: () => {},
    };
    const items = collectCommandPaletteItems(mockApp);
    const ironValley = items.find((it) => it.id === 'scenario:iron_valley_1960');
    expect(ironValley).toBeDefined();
    ironValley.run();
    expect(capturedOpts).not.toBeNull();
    expect(capturedOpts.scenario).toBe('iron_valley_1960');
    expect(capturedOpts.seed).toBe(1960);
  });
});

describe('Wave 20 [P2]: Day-1 Hard-Currency Borrow Deadlock Fix', () => {
  test('borrow(state, amount, "hard") succeeds on Day 1 when customs: true even before first trade', () => {
    const state = {
      date: { year: 1960, month: 0, day: 1 },
      settings: { stateBudget: true, customs: true },
      company: { money: 100000, loan: 0, maxLoan: 300000 },
    };
    // state.customs is initially undefined (Day 1 before any trade)
    expect(state.customs).toBeUndefined();
    const res = borrow(state, 10000, 'hard');
    expect(res.ok).toBe(true);
    expect(res.hardDebt).toBe(10000);
    expect(state.customs).toBeDefined();
    expect(state.customs.hardCurrency).toBe(10000);

    // When customs is OFF and state.customs is missing, borrow('hard') still rejects cleanly
    const noCustoms = {
      date: { year: 1960, month: 0, day: 1 },
      settings: { stateBudget: true, customs: false },
      company: { money: 100000, loan: 0, maxLoan: 300000 },
    };
    expect(borrow(noCustoms, 10000, 'hard').ok).toBe(false);
  });

  test('ensureDualBlocCustoms initializes state.customs when customs setting is enabled', () => {
    const g = Game.create({ seed: 19, width: 24, height: 24, townCount: 1, industryCount: 1 });
    g.state.settings = { ...(g.state.settings || {}), customs: true };
    delete g.state.customs;
    ensureDualBlocCustoms(g.state);
    expect(g.state.customs).toBeDefined();
    expect(typeof g.state.customs.hardCurrency).toBe('number');
  });
});

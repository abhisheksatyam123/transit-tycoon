import { test, expect, describe, beforeEach, afterEach, afterAll } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import { beginSaveHold, endSaveHold } from '../js/simulation/saveHold.js';
import { buildDiagnosticsSnapshot, buildEconPhaseSnapshot, applyCommitsToState, flushMultiCoreWorkers } from '../js/simulation/tick.js';
import { scanIssues, getWorkerDiagnosticsSummary } from '../js/ui/diagCache.js';
import { compress, decompress } from '../js/ui/lz.js';
import { saveToSlot, slotPresence, readSlot } from '../js/ui/storage.js';
import { resetAutosaveGuard } from '../js/ui/autosaveGuard.js';
import { createSimWorkerPool, ROLE_SPATIAL } from '../js/workers/simWorkerPool.js';
import { recordFrame, flushNow } from '../js/telemetry/perf.js';
import { flatGame } from './helpers.js';

describe('Wave 29: Save Packing, Validation & Diagnostics', () => {
  test('large maps (>= 16384 tiles) auto-pack in serializeState while { pack: false } stays unpacked', () => {
    const large = Game.create({ seed: 7, width: 128, height: 128, townCount: 1, industryCount: 1 });
    const autoPacked = serializeState(large.state);
    expect(autoPacked.includes('tiles-rle-v1')).toBe(true);

    const explicitUnpacked = serializeState(large.state, { pack: false });
    expect(explicitUnpacked.includes('tiles-rle-v1')).toBe(false);

    const back = parseState(autoPacked);
    expect(back.map.tiles.length).toBe(16384);

    const small = flatGame(7);
    expect(serializeState(small.state).includes('tiles-rle-v1')).toBe(false);
    expect(serializeState(small.state, { pack: true }).includes('tiles-rle-v1')).toBe(true);
  });

  test('parseState validates version, rngState, tick, and date before unpacking tiles/stations', () => {
    const base = JSON.parse(serializeState(flatGame(8).state));
    // Put a broken packed tile payload that would fail unpackTiles if reached
    const withBadPackedTiles = (patch) => {
      const s = structuredClone(base);
      s.map.tiles = { format: 'tiles-rle-v1', n: 1, sigs: ['{}'], runs: { rle: 1, w: 99, n: 1, d: 'bad' } };
      return Object.assign(s, patch);
    };

    expect(() => parseState(withBadPackedTiles({ version: 999 }))).toThrow(/Unsupported save version/);
    expect(() => parseState(withBadPackedTiles({ rngState: 'not-a-number' }))).toThrow(/rngState/);
    expect(() => parseState(withBadPackedTiles({ tick: -5 }))).toThrow(/tick/);
    expect(() => parseState(withBadPackedTiles({ date: { year: 1950, month: 13, day: 1 } }))).toThrow(/date/);

    // Deterministic rngState backfill when missing
    const noRng1 = structuredClone(base);
    delete noRng1.rngState;
    const noRng2 = structuredClone(base);
    noRng2.rngState = null;
    const p1 = parseState(noRng1);
    const p2 = parseState(noRng2);
    expect(Number.isInteger(p1.rngState)).toBe(true);
    expect(p1.rngState).toBe(p2.rngState);
  });

  test('migrate() guards null entries in state.vehicles before reading curveLimit', () => {
    const st = structuredClone(flatGame(9).state);
    st.vehicles = [null, { id: 1, curveLimit: null }];
    const loaded = parseState(st);
    expect(loaded.vehicles[0]).toBeNull();
    expect(loaded.vehicles[1].curveLimit).toBe(Infinity);
  });

  test('tick.js sums parcel arrays in buildDiagnosticsSnapshot and reads supplyChain.stockpile', () => {
    const state = {
      vehicles: [],
      stations: [
        {
          id: 1,
          x: 10,
          y: 12,
          cargo: {
            COAL: [{ amount: 12 }, { amount: 8 }],
            OIL_: 5,
            GOODS: { amount: 3 },
          },
        },
      ],
      cityBuildings: [],
      towns: [],
      supplyChain: {
        stockpile: { steel: 42, timber: 17 },
        stockpileCap: 250,
      },
    };

    const diag = buildDiagnosticsSnapshot(state);
    expect(diag.stations[0].waiting).toBe(28);

    const econ1 = buildEconPhaseSnapshot(state, 1);
    expect(econ1.stockpiles).toEqual({ steel: 42, timber: 17 });
    expect(econ1.stockpileCap).toBe(250);
  });

  test('scanIssues() returns diagnostics.js issues even when asyncWorkerHorizon > 0 and workerDiag is fresh', async () => {
    const g = flatGame(10);
    g.state.settings = { ...(g.state.settings || {}), asyncWorkerHorizon: 10 };
    g.state.tick = 35;

    applyCommitsToState(g.state, [{
      jobId: 1,
      role: ROLE_SPATIAL,
      kind: 'diagnostics',
      dispatchTick: 20,
      commitTick: 30,
      signature: 1,
      result: {
        kind: 'diagnostics',
        healthScore: 81,
        severityCounts: { error: 1, warn: 0, info: 0 },
        issues: [{ id: 'worker-only-shape', severity: 'error', category: 'republic' }],
        hotspots: [{ id: 'h1', x: 2, y: 2, severity: 'error', score: 90 }],
      },
    }], 30);

    // HUD summary helper still works
    const hudSummary = getWorkerDiagnosticsSummary(g);
    expect(hudSummary).not.toBeNull();
    expect(hudSummary.healthScore).toBe(81);

    // Prime lazy diagnostics module if not yet loaded, then scanIssues(force=true) runs diagnostics.js
    let scanned = scanIssues(g, true);
    for (let i = 0; i < 100 && scanned.error === 'Loading…'; i++) {
      await new Promise((r) => setTimeout(r, 10));
      scanned = scanIssues(g, true);
    }
    expect(scanned.fromWorker).toBeUndefined();
    expect(Array.isArray(scanned.issues)).toBe(true);
    expect(scanned.issues.some((i) => i.id === 'worker-only-shape')).toBe(false);
  });

  test('Game.executeCommand is guarded while saveHeld() is true', () => {
    const g = flatGame(11);
    beginSaveHold();
    try {
      const blocked = g.executeCommand('borrow', [10000], {});
      expect(blocked.ok).toBe(false);
      expect(blocked.held).toBe(true);
    } finally {
      endSaveHold();
    }
    const allowed = g.executeCommand('borrow', [10000], {});
    expect(allowed.ok).toBe(true);
  });
});

describe('Wave 29: LZ, Storage Quota, Corrupt Slots, Worker Telemetry & Perf Clamping', () => {
  let store;
  const realLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    store = new Map();
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    resetAutosaveGuard();
  });

  afterAll(() => {
    globalThis.localStorage = realLocalStorage;
  });

  test('lz.decompress throws on truncated or corrupt streams', () => {
    const c1 = compress('a');
    expect(() => decompress(c1.slice(0, 1))).toThrow();

    const c2 = compress('hello world from transit tycoon\uffff');
    expect(() => decompress(c2.slice(0, -1))).toThrow();
    expect(() => decompress('\u0001')).toThrow();
    expect(decompress('')).toBe('');
  });

  test('slotPresence detects corrupt payloads and saveToSlot removes stale :meta on QuotaExceededError', () => {
    store.set('tt.save.1', 'Z1:corrupt-payload');
    store.set('tt.save.1:meta', JSON.stringify({ savedAt: 100 }));
    expect(slotPresence('1').state).toBe('corrupt');

    store.set('tt.save.2:meta', JSON.stringify({ savedAt: 200 }));
    globalThis.localStorage.setItem = (k) => {
      if (k === 'tt.save.2') throw Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' });
    };
    const fakeGame = { state: { date: { year: 1950, month: 0, day: 1 }, company: { money: 100 }, seed: 1 }, serialize: () => '{"ok":1}' };
    const res = saveToSlot('2', fakeGame);
    expect(res.ok).toBe(false);
    expect(res.quota).toBe(true);
    expect(store.has('tt.save.2:meta')).toBe(false);
    expect(readSlot('2').status).toBe('empty');
  });

  test('simWorkerPool.getTelemetry() exposes lastError and crashedWorkers, and flushMultiCoreWorkers drains in-flight jobs', () => {
    const workers = [];
    const pool = createSimWorkerPool({
      enabled: true,
      horizon: 4,
      hardwareConcurrency: 2,
      workerFactory: () => {
        const w = {
          onmessage: null,
          onerror: null,
          postMessage() {},
          terminate() {},
        };
        workers.push(w);
        return w;
      },
    });

    // Simulate worker crash
    workers[0].onerror({ message: 'Out of memory' });
    const tel = pool.getTelemetry();
    expect(tel.crashedWorkers).toBe(1);
    expect(tel.lastError).toBe('Out of memory');

    // Schedule a job at tick 10 (commitTick 14) and flush immediately at tick 10
    const g = flatGame(12);
    g.state.tick = 10;
    pool.scheduleJob({
      role: ROLE_SPATIAL,
      kind: 'diagnostics',
      dispatchTick: 10,
      horizon: 4,
      signature: 123,
      payload: buildDiagnosticsSnapshot(g.state),
    });
    expect(pool.getTelemetry().pending).toBe(1);
    const flushed = flushMultiCoreWorkers(g.state, pool);
    expect(flushed.length).toBe(1);
    expect(pool.getTelemetry().pending).toBe(0);
    expect(g.state._workerCommits.spatial.diagnostics).not.toBeNull();

    pool.destroy();
  });

  test('perf.js clamps gapMs per frame to <= 1000 ms', () => {
    const origDesc = Object.getOwnPropertyDescriptor(globalThis.performance, 'now')
      || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(globalThis.performance), 'now');
    let fakeNow = 1000;
    Object.defineProperty(globalThis.performance, 'now', { value: () => fakeNow, configurable: true, writable: true });
    const origFetch = globalThis.fetch;
    const sent = [];
    globalThis.fetch = async (url, init) => {
      sent.push(JSON.parse(init.body));
      return { ok: true };
    };

    try {
      // Flush any prior window
      flushNow();
      sent.length = 0;

      recordFrame({ screenPx: 1000, zoom: 1 }, 5);
      // Simulate a 30-second tab switch gap
      fakeNow += 30000;
      recordFrame({ screenPx: 1000, zoom: 1 }, 5);

      expect(sent.length).toBeGreaterThanOrEqual(1);
      const rec = sent[sent.length - 1];
      // 2 frames, gap clamped to <= 1000 ms => outsideRenderMsAvg <= 500 ms
      expect(rec.outsideRenderMsAvg).toBeLessThanOrEqual(500);
    } finally {
      if (origDesc) Object.defineProperty(globalThis.performance, 'now', origDesc);
      globalThis.fetch = origFetch;
    }
  });
});

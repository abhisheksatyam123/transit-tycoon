import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import {
  attachSimWorkerPool,
  getAsyncWorkerHorizon,
  tickMultiCoreWorkers,
} from '../js/simulation/tick.js';
import {
  createSimWorkerPool,
  ROLE_ECON,
  ROLE_SPATIAL,
  ROLE_PATH,
} from '../js/workers/simWorkerPool.js';
import { handleEconMessage } from '../js/workers/econWorker.js';
import { handleSpatialMessage } from '../js/workers/spatialWorker.js';
import { handlePathMessage } from '../js/workers/pathWorker.js';
import { startLoop } from '../js/ui/loop.js';
import { openSimWorkersWindow, WORKER_HORIZON_OPTIONS } from '../js/ui/windows/simWorkers.js';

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
        if (role === ROLE_ECON) out = handleEconMessage(msg, localCache);
        else if (role === ROLE_SPATIAL) out = handleSpatialMessage(msg, localCache);
        else if (role === ROLE_PATH) out = handlePathMessage(msg, localCache);
        else throw new Error(`Unknown role ${role}`);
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

function createFakeDom() {
  class FakeEl {
    constructor(tag) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.children = [];
      this.className = '';
      this.style = {};
      this.dataset = {};
      this.attributes = {};
      this.listeners = {};
      this.title = '';
      this.disabled = false;
      this._text = '';
      const self = this;
      this.classList = {
        contains(c) { return self.className.split(/\s+/).includes(c); },
        add(c) { if (!this.contains(c)) self.className = (self.className + ' ' + c).trim(); },
        remove(c) { self.className = self.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
        toggle(c, force) {
          const on = force !== undefined ? Boolean(force) : !this.contains(c);
          if (on) this.add(c); else this.remove(c);
          return on;
        },
      };
    }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join(' ');
    }
    set textContent(v) { this._text = String(v ?? ''); this.children = []; }
    append(...nodes) {
      for (const n of nodes) {
        if (n == null) continue;
        this.children.push(typeof n === 'string' ? { textContent: n, children: [], style: {}, classList: { contains: () => false } } : n);
      }
    }
    prepend(...nodes) {
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        if (n == null) continue;
        this.children.unshift(n);
      }
    }
    appendChild(n) { this.children.push(n); return n; }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
    click() {
      if (typeof this.onclick === 'function') this.onclick({ target: this });
      for (const fn of (this.listeners.click || [])) fn({ target: this });
    }
    findAll(pred, out = []) {
      if (pred(this)) out.push(this);
      for (const c of this.children) {
        if (c && typeof c.findAll === 'function') c.findAll(pred, out);
      }
      return out;
    }
  }
  const doc = {
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (t) => { const e = new FakeEl('#text'); e._text = String(t); return e; },
  };
  return { FakeEl, doc };
}

describe('Wave 19B — Multi-Core Tick Loop Integration', () => {
  test('horizon === 0 Classic Mode leaves state untouched and produces zero worker dispatches', () => {
    const gClassic = Game.create({ seed: 7, width: 32, height: 32, townCount: 2, industryCount: 3 });
    const gControl = Game.create({ seed: 7, width: 32, height: 32, townCount: 2, industryCount: 3 });

    const pool = createSimWorkerPool({
      enabled: true,
      horizon: 0,
      hardwareConcurrency: 6,
      workerFactory: createMockWorkerFactory(),
    });
    attachSimWorkerPool(gClassic.state, pool);

    expect(getAsyncWorkerHorizon(gClassic.state)).toBe(0);

    for (let i = 0; i < 60; i++) {
      gClassic.step();
      const res = tickMultiCoreWorkers(gClassic.state, pool);
      expect(res).toBeNull();
      gControl.step();
    }

    const tel = pool.getTelemetry();
    expect(tel.dispatched).toBe(0);
    expect(tel.completed).toBe(0);
    expect(gClassic.state._workerCommits).toBeUndefined();
    expect(gClassic.state.workerMetrics).toBeUndefined();

    // Non-enumerable _simWorkerPool must not pollute JSON.stringify (world-hash safety)
    expect(JSON.stringify(gClassic.state)).toBe(JSON.stringify(gControl.state));
    pool.destroy();
  });

  test('horizon === 10 schedules staggered econ (0/6/12/18), spatial (0/10 mod 20), path (5 mod 10) and commits at T + 10', () => {
    const g = Game.create({ seed: 11, width: 32, height: 32, townCount: 2, industryCount: 3 });
    g.state.settings = { ...(g.state.settings || {}), asyncWorkerHorizon: 10 };


    const pool = createSimWorkerPool({
      enabled: true,
      horizon: 10,
      hardwareConcurrency: 6,
      workerFactory: createMockWorkerFactory(),
    });
    attachSimWorkerPool(g.state, pool);

    const scheduledLog = [];
    const committedLog = [];

    // Run ticks 1..40 (plus check tick 0 explicitly? Game.step increments tick to 1 first; run 40 steps -> ticks 1..40)
    for (let step = 0; step < 40; step++) {
      g.step();
      // Wave 26 skips empty path_batch dispatches; queue a pending path request on path cadence ticks
      if (g.state.tick % 10 === 5) {
        (g.state._pendingPathRequests ||= []).push({
          key: `road:4,4->10,4:${g.state.tick}`,
          layer: 'road',
          start: { x: 4, y: 4 },
          goals: [{ x: 10, y: 4 }],
        });
      }
      const out = tickMultiCoreWorkers(g.state, pool);
      expect(out).not.toBeNull();
      for (const s of out.scheduled) {
        scheduledLog.push({
          role: s.role,
          kind: s.kind,
          dispatchTick: s.dispatchTick,
          commitTick: s.commitTick,
        });
      }
      for (const c of out.committed) {
        committedLog.push({
          role: c.role,
          kind: c.kind,
          dispatchTick: c.dispatchTick,
          commitTick: c.commitTick,
          observedAtTick: out.tick,
        });
      }
    }

    // Verify exact staggered schedule ticks within [1..40]
    const econScheduled = scheduledLog.filter((x) => x.role === ROLE_ECON);
    expect(econScheduled.map((x) => [x.dispatchTick, x.kind])).toEqual([
      [6, 'supply_waste'],
      [12, 'distribution_plan'],
      [18, 'workforce_population'],
      [24, 'power_water'],
      [30, 'supply_waste'],
      [36, 'distribution_plan'],
    ]);

    const spatialScheduled = scheduledLog.filter((x) => x.role === ROLE_SPATIAL);
    expect(spatialScheduled.map((x) => [x.dispatchTick, x.kind])).toEqual([
      [10, 'diagnostics'],
      [20, 'env_grid'],
      [30, 'diagnostics'],
      [40, 'env_grid'],
    ]);

    const pathScheduled = scheduledLog.filter((x) => x.role === ROLE_PATH);
    expect(pathScheduled.map((x) => [x.dispatchTick, x.kind])).toEqual([
      [5, 'path_batch'],
      [15, 'path_batch'],
      [25, 'path_batch'],
      [35, 'path_batch'],
    ]);

    // Every committed job must commit strictly at dispatchTick + 10 and be observed at commitTick
    expect(committedLog.length).toBeGreaterThan(0);
    for (const c of committedLog) {
      expect(c.commitTick).toBe(c.dispatchTick + 10);
      expect(c.observedAtTick).toBe(c.commitTick);
    }

    // Verify commit cache populated on state._workerCommits
    expect(g.state._workerCommits.econ.power_water).not.toBeNull();
    expect(g.state._workerCommits.econ.supply_waste).not.toBeNull();
    expect(g.state._workerCommits.econ.distribution_plan).not.toBeNull();
    expect(g.state._workerCommits.econ.workforce_population).not.toBeNull();
    expect(g.state._workerCommits.spatial.env_grid).not.toBeNull();
    expect(g.state._workerCommits.spatial.diagnostics).not.toBeNull();
    expect(g.state._workerCommits.path.lastBatch).not.toBeNull();

    pool.destroy();
  });

  test('two runs with the same seed and horizon === 10 produce identical commit sequences', () => {
    const runOnce = () => {
      const g = Game.create({ seed: 42, width: 32, height: 32, townCount: 3, industryCount: 4 });
      g.state.settings = { ...(g.state.settings || {}), asyncWorkerHorizon: 10 };
      const pool = createSimWorkerPool({
        enabled: true,
        horizon: 10,
        hardwareConcurrency: 6,
        workerFactory: createMockWorkerFactory(),
      });
      attachSimWorkerPool(g.state, pool);

      const commits = [];
      for (let i = 0; i < 48; i++) {
        g.step();
        const out = tickMultiCoreWorkers(g.state, pool);
        for (const c of out.committed) {
          commits.push({
            jobId: c.jobId,
            role: c.role,
            kind: c.kind,
            dispatchTick: c.dispatchTick,
            commitTick: c.commitTick,
            signature: c.signature,
            result: c.result,
          });
        }
      }
      pool.destroy();
      return commits;
    };

    const runA = runOnce();
    const runB = runOnce();
    expect(runA.length).toBeGreaterThan(8);
    expect(runA).toEqual(runB);
  });

  test('loop.js records lastSimMs, fps, ticksPerFrame and invokes onAfterStep', () => {
    const g = Game.create({ seed: 5, width: 24, height: 24, townCount: 1, industryCount: 1 });
    let now = 0;
    let rafCb = null;
    const afterTicks = [];

    const loop = startLoop({
      getGame: () => g,
      getSpeed: () => 1,
      frame: () => {},
      onAfterStep: (_st, t) => afterTicks.push(t),
      now: () => now,
      raf: (cb) => { rafCb = cb; },
    });

    // Advance 50ms -> 2 ticks at 40 TPS
    now = 50;
    rafCb(50);
    expect(afterTicks).toEqual([1, 2]);
    expect(loop.stats.ticksPerFrame).toBe(2);
    expect(typeof loop.stats.lastSimMs).toBe('number');
    expect(loop.stats.lastSimMs).toBeGreaterThanOrEqual(0);

    loop.stop();
  });

  test('simWorkers UI window renders 3-role telemetry table, cadence summary, and horizon K selector', () => {
    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    const { FakeEl, doc } = createFakeDom();
    globalThis.document = doc;
    globalThis.Node = FakeEl;

    try {
      const pool = createSimWorkerPool({
        enabled: true,
        horizon: 10,
        hardwareConcurrency: 8,
        workerFactory: createMockWorkerFactory(),
      });
      const state = { settings: { asyncWorkerHorizon: 10 } };
      const wm = {
        open(id, opts) {
          const body = new FakeEl('div');
          const refresh = opts.build(body);
          return { id, opts, body, refresh };
        },
      };
      const app = {
        wm,
        game: { state },
        simWorkerPool: pool,
        loopStats: { fps: 60, lastSimMs: 1.25, simMsAvg: 1.4, ticksPerFrame: 1, tps: 40, targetTps: 40 },
        toast: () => {},
      };

      expect(WORKER_HORIZON_OPTIONS).toEqual([0, 4, 10, 20]);
      const win = openSimWorkersWindow(app);
      const text = win.body.textContent;
      expect(text).toContain('Web Workers (8 cores)');
      expect(text).toContain('Econ');
      expect(text).toContain('Spatial');
      expect(text).toContain('Path');
      expect(text).toContain('Main: 60 FPS kinematics');
      expect(text).toContain('Econ: 24-tick staggered');
      expect(text).toContain('Spatial/Diag: 20-tick');
      expect(text).toContain('Path: 10-tick batch');
      expect(text).toContain('60 fps');

      // Click K = 20 button -> updates state.settings.asyncWorkerHorizon and pool.horizon
      const buttons = win.body.findAll((n) => n.tagName === 'BUTTON');
      const btn20 = buttons.find((b) => b.textContent === 'K = 20');
      expect(btn20).toBeDefined();
      btn20.click();
      expect(state.settings.asyncWorkerHorizon).toBe(20);
      expect(pool.getTelemetry().horizon).toBe(20);

      // Click K = 0 (Classic) button -> sets horizon to 0
      const btn0 = buttons.find((b) => b.textContent === 'K = 0 (Classic)');
      expect(btn0).toBeDefined();
      btn0.click();
      expect(state.settings.asyncWorkerHorizon).toBe(0);
      expect(pool.getTelemetry().horizon).toBe(0);

      pool.destroy();
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });
});

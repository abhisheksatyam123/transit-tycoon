/**
 * Track B (Round 10) tests:
 *  - Verifies openSimWorkersWindow exports cleanly and registers the draggable window.
 *  - Verifies mounting against a mock app with and without app.simPool.
 *  - Verifies mode badge, KPIs, thread-count resize buttons, per-worker rows, and benchmark button.
 */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { openSimWorkersWindow, WORKER_THREAD_COUNTS } from '../js/ui/windows/simWorkers.js';

class FakeNode {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this._classes = new Set();
    this._text = '';
    this._listeners = {};
    this.disabled = false;
    this.classList = {
      add: (c) => this._classes.add(c),
      remove: (c) => this._classes.delete(c),
      contains: (c) => this._classes.has(c),
      toggle: (c, on) => {
        const v = on === undefined ? !this._classes.has(c) : !!on;
        if (v) this._classes.add(c); else this._classes.delete(c);
        return v;
      },
    };
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get title() { return this.attrs.title || ''; }
  set title(v) { this.attrs.title = String(v); }
  get firstChild() { return this.children[0] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.children.indexOf(this);
    return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
  }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; }
  set textContent(v) {
    this._text = String(v);
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) { return this.insertBefore(c, null); }
  append(...nodes) {
    for (const n of nodes) {
      if (n instanceof FakeNode) this.appendChild(n);
      else if (n !== null && n !== undefined) {
        const t = new FakeNode('#TEXT');
        t._text = String(n);
        this.appendChild(t);
      }
    }
  }
  insertBefore(c, ref) {
    if (c.parentNode) c.remove();
    c.parentNode = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) this.children.splice(idx, 0, c);
    else this.children.push(c);
    return c;
  }
  removeChild(c) {
    const idx = this.children.indexOf(c);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      c.parentNode = null;
    }
    return c;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  addEventListener(type, fn) {
    (this._listeners[type] ||= []).push(fn);
  }
  click() {
    for (const fn of this._listeners.click || []) fn({ detail: 1 });
  }
  querySelector(sel) {
    if (sel === ':scope > .empty') {
      return this.children.find((c) => c.classList.contains('empty')) || null;
    }
    return null;
  }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this);
    for (const c of this.children) c.findAll(pred, out);
    return out;
  }
}

let origDocument;
let origNode;

beforeEach(() => {
  origDocument = globalThis.document;
  origNode = globalThis.Node;
  globalThis.Node = FakeNode;
  globalThis.document = {
    createElement: (tag) => new FakeNode(tag),
    createTextNode: (text) => {
      const n = new FakeNode('#TEXT');
      n._text = String(text);
      return n;
    },
  };
});

afterEach(() => {
  globalThis.document = origDocument;
  globalThis.Node = origNode;
});

function createMockWm() {
  const opened = [];
  return {
    opened,
    open(id, opts) {
      const body = new FakeNode('div');
      const refresh = opts.build(body);
      const entry = { id, opts, body, refresh };
      opened.push(entry);
      return entry;
    },
  };
}

describe('Parallel City Workers UI window (simWorkers)', () => {
  test('exports openSimWorkersWindow and expected thread counts', () => {
    expect(typeof openSimWorkersWindow).toBe('function');
    expect(WORKER_THREAD_COUNTS).toEqual([1, 2, 4, 6, 8]);
  });

  test('mounts gracefully and shows "Pool not initialized" when simPool is absent', () => {
    const wm = createMockWm();
    const app = { wm, game: { state: {} }, toast: () => {} };
    const win = openSimWorkersWindow(app);

    expect(win.id).toBe('simWorkers');
    expect(win.opts.title).toBe('Parallel City Workers');
    expect(typeof win.refresh).toBe('function');

    const emptyNode = win.body.findAll((n) => n.classList.contains('empty'))[0];
    expect(emptyNode).toBeDefined();
    expect(emptyNode.textContent).toBe('Pool not initialized');
    expect(emptyNode.style.display).toBe('');
  });

  test('renders mode badge, KPIs, per-worker rows, resize buttons, and benchmark results', async () => {
    const wm = createMockWm();
    const toasts = [];
    const resizedTo = [];
    let benchmarkStateArg = null;
    let currentThreads = 4;

    const mockState = { width: 64, height: 64, tick: 100 };
    const app = {
      wm,
      game: { state: mockState },
      toast: (msg, kind) => toasts.push({ msg, kind }),
      simPool: {
        getStats: () => ({
          mode: 'workers',
          usingWorkers: true,
          activeThreads: currentThreads,
          totalTasks: 128,
          avgBatchMs: 3.45,
          workers: Array.from({ length: currentThreads }, (_, i) => ({
            id: i + 1,
            busy: i === 0,
            completed: 32 + i,
            avgMs: 2.1 + i * 0.4,
          })),
        }),
        resize: (n) => {
          resizedTo.push(n);
          currentThreads = n;
        },
        runBenchmark: async (state) => {
          benchmarkStateArg = state;
          return {
            envMs: 4.25,
            routeMs: 6.75,
            totalMs: 11.0,
            tilesProcessed: 4096,
            routesSolved: 240,
          };
        },
      },
    };

    const win = openSimWorkersWindow(app);
    const fullText = win.body.textContent;
    expect(fullText).toContain('Web Workers (Parallel)');
    expect(fullText).toContain('4 / 8');
    expect(fullText).toContain('128');
    expect(fullText).toContain('3.45 ms');
    expect(fullText).toContain('Worker #1');
    expect(fullText).toContain('Worker #4');
    expect(fullText).toContain('Busy');
    expect(fullText).toContain('Idle');

    // Click thread count button "6"
    const buttons = win.body.findAll((n) => n.tagName === 'BUTTON');
    const btn6 = buttons.find((b) => b.textContent === '6');
    expect(btn6).toBeDefined();
    btn6.click();
    expect(resizedTo).toEqual([6]);
    expect(toasts.length).toBe(1);
    expect(toasts[0].msg).toContain('6');
    expect(win.body.textContent).toContain('6 / 8');
    expect(win.body.textContent).toContain('Worker #6');

    // Click "Run Parallel Benchmark"
    const benchBtn = buttons.find((b) => b.textContent === 'Run Parallel Benchmark');
    expect(benchBtn).toBeDefined();
    benchBtn.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(benchmarkStateArg).toBe(mockState);
    const afterBenchText = win.body.textContent;
    expect(afterBenchText).toContain('4.25 ms');
    expect(afterBenchText).toContain('6.75 ms');
    expect(afterBenchText).toContain('11.00 ms');
    expect(afterBenchText).toContain('4,096');
    expect(afterBenchText).toContain('240');
  });

  test('displays Single-Thread Fallback badge when pool runs in fallback mode', () => {
    const wm = createMockWm();
    const app = {
      wm,
      game: { state: {} },
      toast: () => {},
      simPool: {
        getStats: () => ({
          mode: 'fallback',
          usingWorkers: false,
          activeThreads: 1,
          totalTasks: 12,
          avgBatchMs: 8.5,
          workers: [{ id: 1, busy: false, completed: 12, avgMs: 8.5 }],
        }),
        resize: () => {},
        runBenchmark: () => ({ envMs: 1, routeMs: 2, totalMs: 3, tilesProcessed: 100, routesSolved: 10 }),
      },
    };

    const win = openSimWorkersWindow(app);
    expect(win.body.textContent).toContain('Single-Thread Fallback');
    expect(win.body.textContent).toContain('1 / 8');
  });
});

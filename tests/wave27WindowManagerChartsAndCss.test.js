import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { WindowManager } from '../js/ui/windowManager.js';
import { openJoinPicker } from '../js/ui/tools/joinPicker.js';
import { drawChart, niceScale, openGraphs } from '../js/ui/windows/graphs.js';
import { openCityAnalyticsWindow } from '../js/ui/windows/cityAnalytics.js';
import { recordCityAnalyticsSample, getCityAnalyticsHistory } from '../js/simulation/cityAnalytics.js';
import { openConfirm } from '../js/ui/modal.js';
import { openPrompt } from '../js/ui/prompt.js';
import { createCommandPalette } from '../js/ui/commandPalette.js';
import { syncLinkLegend } from '../js/ui/linkLegend.js';
import { createCityHud } from '../js/ui/cityHud.js';

/** Minimal mock DOM environment for headless Node/Bun UI tests. */
function installMockDom() {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    Node: globalThis.Node,
    getComputedStyle: globalThis.getComputedStyle,
  };

  class MockElement {
    constructor(tag = 'div') {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.style = {
        getPropertyValue: () => '',
      };
      this.dataset = {};
      this.attrs = {};
      this._classes = new Set();
      this._text = '';
      this._innerHTML = '';
      this.innerHTMLSets = 0;
      this.textContentSets = 0;
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.checked = false;
      this.isConnected = false;
      this.clientWidth = 0;
      this.clientHeight = 0;
      this.offsetWidth = 0;
      this.offsetHeight = 0;
      this.offsetLeft = 0;
      this.offsetTop = 0;
      this._listeners = new Map();
      this.focusCalls = [];
      this.capturedPointers = [];
      this.releasedPointers = [];
      this.classList = {
        add: (...cs) => cs.forEach((c) => { if (c) this._classes.add(c); }),
        remove: (...cs) => cs.forEach((c) => this._classes.delete(c)),
        contains: (c) => this._classes.has(c),
        toggle: (c, force) => {
          if (force === undefined) {
            if (this._classes.has(c)) { this._classes.delete(c); return false; }
            this._classes.add(c); return true;
          }
          if (force) this._classes.add(c); else this._classes.delete(c);
          return !!force;
        },
      };
    }
    get className() { return [...this._classes].join(' '); }
    set className(v) { this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent || '').join('');
    }
    set textContent(v) {
      this.textContentSets++;
      this._text = String(v ?? '');
      for (const c of this.children) { c.parentNode = null; c._setConnected(false); }
      this.children = [];
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this.innerHTMLSets++;
      this._innerHTML = String(v ?? '');
    }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.children.indexOf(this);
      return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
    }
    _setConnected(flag) {
      this.isConnected = flag;
      for (const c of this.children) c._setConnected(flag);
    }
    appendChild(child) {
      if (!child) return child;
      if (typeof child === 'string') {
        const t = new MockElement('#text');
        t._text = child;
        child = t;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      child._setConnected(this.isConnected);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode) child.parentNode.removeChild(child);
      const idx = this.children.indexOf(ref);
      child.parentNode = this;
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      child._setConnected(this.isConnected);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
        child._setConnected(false);
      }
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) { c.parentNode = null; c._setConnected(false); }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }
    contains(node) {
      if (node === this) return true;
      for (const c of this.children) if (c.contains && c.contains(node)) return true;
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (sel === 'button' && cur.tagName === 'BUTTON') return cur;
        if (sel.startsWith('.') && cur._classes.has(sel.slice(1))) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
    }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? '1' : '0'}`;
      if (!this._listeners.has(key)) this._listeners.set(key, new Set());
      this._listeners.get(key).add(fn);
    }
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? '1' : '0'}`;
      this._listeners.get(key)?.delete(fn);
    }
    dispatchEvent(type, ev = {}, capture = false) {
      const key = `${type}:${capture ? '1' : '0'}`;
      const list = [...(this._listeners.get(key) || [])];
      for (const fn of list) fn(ev);
    }
    focus(opts) {
      this.focusCalls.push(opts || {});
      mockDoc.activeElement = this;
    }
    select() {}
    setPointerCapture(pid) { this.capturedPointers.push(pid); }
    releasePointerCapture(pid) { this.releasedPointers.push(pid); }
    getBoundingClientRect() { return { left: 100, right: 300, top: 200, bottom: 300, width: 200, height: 100 }; }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (sel === '.join-picker' && c._classes.has('join-picker')) out.push(c);
          else if (sel === 'button' && c.tagName === 'BUTTON') out.push(c);
          else if (sel.includes('button') && c.tagName === 'BUTTON' && !c.disabled) out.push(c);
          else if (sel.startsWith('[data-action="space"]') && c.dataset?.action === 'space') out.push(c);
          else if (sel.startsWith('[data-metric=') && c.dataset?.metric) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const body = new MockElement('body');
  body.isConnected = true;
  const docEl = new MockElement('html');
  docEl.isConnected = true;
  const docListeners = new Map();
  const winListeners = new Map();

  const mockDoc = {
    body,
    documentElement: docEl,
    activeElement: body,
    createElement: (tag) => new MockElement(tag),
    createTextNode: (t) => { const n = new MockElement('#text'); n._text = String(t); return n; },
    getElementById: (id) => {
      const find = (node) => {
        if (node.id === id) return node;
        for (const c of node.children) { const r = find(c); if (r) return r; }
        return null;
      };
      return find(body);
    },
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => body.querySelector(sel),
    addEventListener: (type, fn, capture = false) => {
      const key = `${type}:${capture ? '1' : '0'}`;
      if (!docListeners.has(key)) docListeners.set(key, new Set());
      docListeners.get(key).add(fn);
    },
    removeEventListener: (type, fn, capture = false) => {
      const key = `${type}:${capture ? '1' : '0'}`;
      docListeners.get(key)?.delete(fn);
    },
    listenerCount: (type, capture = false) => docListeners.get(`${type}:${capture ? '1' : '0'}`)?.size || 0,
  };

  const mockWin = {
    innerWidth: 1024,
    innerHeight: 768,
    devicePixelRatio: 2,
    addEventListener: (type, fn, capture = false) => {
      const key = `${type}:${capture ? '1' : '0'}`;
      if (!winListeners.has(key)) winListeners.set(key, new Set());
      winListeners.get(key).add(fn);
    },
    removeEventListener: (type, fn, capture = false) => {
      const key = `${type}:${capture ? '1' : '0'}`;
      winListeners.get(key)?.delete(fn);
    },
    listenerCount: (type, capture = false) => winListeners.get(`${type}:${capture ? '1' : '0'}`)?.size || 0,
  };

  globalThis.document = mockDoc;
  globalThis.window = mockWin;
  globalThis.Node = MockElement;
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });

  return {
    MockElement,
    doc: mockDoc,
    win: mockWin,
    restore() {
      globalThis.document = saved.document;
      globalThis.window = saved.window;
      globalThis.Node = saved.Node;
      globalThis.getComputedStyle = saved.getComputedStyle;
    },
  };
}

describe('Wave 27 WindowManager, Modals & JoinPicker ergonomics', () => {
  test('wm.open() unshades existing window, wm.close() hands focus to top window or connected opener, and destroy() cleans up resize listener', () => {
    const env = installMockDom();
    try {
      const openerBtn = env.doc.createElement('button');
      env.doc.body.appendChild(openerBtn);
      openerBtn.focus();

      const container = env.doc.createElement('div');
      container.clientWidth = 1024;
      container.clientHeight = 768;
      env.doc.body.appendChild(container);

      const wm = new WindowManager(container);
      expect(env.win.listenerCount('resize', false)).toBe(1);

      const w1 = wm.open('w1', { title: 'First', width: 300, build: () => {} });
      w1.setShaded(true);
      expect(w1.shaded).toBe(true);

      // Re-opening a shaded window must unshade it
      const reopened = wm.open('w1', { title: 'First', width: 300, build: () => {} });
      expect(reopened).toBe(w1);
      expect(w1.shaded).toBe(false);

      // Open a second window on top
      const w2 = wm.open('w2', { title: 'Second', width: 300, build: () => {} });
      expect(env.doc.activeElement).toBe(w2.root);

      // Closing active w2 hands focus to remaining top window w1 (not opener)
      w1.root.focusCalls.length = 0;
      wm.close('w2');
      expect(env.doc.activeElement).toBe(w1.root);
      expect(w1.root.focusCalls.length).toBeGreaterThan(0);
      expect(w1.root.focusCalls[0].preventScroll).toBe(true);

      // Closing last window restores focus to connected opener
      openerBtn.focusCalls.length = 0;
      wm.close('w1');
      expect(env.doc.activeElement).toBe(openerBtn);
      expect(openerBtn.focusCalls[0].preventScroll).toBe(true);

      // destroy() removes resize listener and closes sticky windows
      const wSticky = wm.open('ws', { title: 'Sticky', width: 260, build: () => {} });
      wSticky.setSticky(true);
      wm.destroy();
      expect(wm.windows.size).toBe(0);
      expect(env.win.listenerCount('resize', false)).toBe(0);
    } finally {
      env.restore();
    }
  });

  test('makeDraggable ignores non-primary buttons and tracks a single pointerId safely', () => {
    const env = installMockDom();
    try {
      const container = env.doc.createElement('div');
      container.clientWidth = 1024;
      container.clientHeight = 768;
      env.doc.body.appendChild(container);
      const wm = new WindowManager(container);
      const w = wm.open('drag1', { title: 'Drag Test', width: 300, build: () => {} }, { x: 100, y: 100 });

      // Right-click (button: 2) must not start dragging
      w.header.dispatchEvent('pointerdown', { button: 2, pointerId: 1, clientX: 100, clientY: 100, target: w.header, preventDefault() {} });
      w.header.dispatchEvent('pointermove', { pointerId: 1, clientX: 250, clientY: 250 });
      expect(w.root.style.left).toBe('100px');

      // Primary button starts drag for pointerId 10; pointerId 11 moves are ignored
      w.header.dispatchEvent('pointerdown', { button: 0, pointerId: 10, clientX: 100, clientY: 100, target: w.header, preventDefault() {} });
      w.header.dispatchEvent('pointermove', { pointerId: 11, clientX: 400, clientY: 400 });
      expect(w.root.style.left).toBe('100px');
      w.header.dispatchEvent('pointermove', { pointerId: 10, clientX: 200, clientY: 150 });
      expect(w.root.style.left).toBe('200px');
      expect(w.root.style.top).toBe('150px');
      w.header.dispatchEvent('pointerup', { pointerId: 10 });
      expect(w.header.releasedPointers).toContain(10);
      wm.destroy();
    } finally {
      env.restore();
    }
  });

  test('joinPicker re-open cleans up document listeners, clamps inside viewport, sets z-index 70, and focuses first button', () => {
    const env = installMockDom();
    try {
      env.win.innerWidth = 600;
      env.win.innerHeight = 400;

      const p1 = openJoinPicker({}, { x: 900, y: 900, choices: [{ id: 1, name: 'North' }], onPick: () => {} });
      expect(env.doc.listenerCount('keydown', true)).toBe(1);
      const pickerEl1 = env.doc.querySelector('.join-picker');
      expect(pickerEl1.style.zIndex).toBe('70');
      expect(parseInt(pickerEl1.style.left, 10)).toBeLessThan(600);
      expect(parseInt(pickerEl1.style.top, 10)).toBeLessThan(400);
      expect(env.doc.activeElement.tagName).toBe('BUTTON');
      expect(env.doc.activeElement.textContent).toBe('North');

      // Re-open without manually closing p1: must invoke activeClose so listener count stays 1
      const p2 = openJoinPicker({}, { x: -50, y: -20, choices: [{ id: 2, name: 'South' }], onPick: () => {} });
      expect(env.doc.listenerCount('keydown', true)).toBe(1);
      const pickerEl2 = env.doc.querySelector('.join-picker');
      expect(parseInt(pickerEl2.style.left, 10)).toBeGreaterThanOrEqual(8);
      expect(parseInt(pickerEl2.style.top, 10)).toBeGreaterThanOrEqual(8);
      expect(env.doc.activeElement.textContent).toBe('South');

      p2.close();
      expect(env.doc.listenerCount('keydown', true)).toBe(0);
      p1.close(); // idempotent
    } finally {
      env.restore();
    }
  });

  test('modal.js, prompt.js, and commandPalette.js guard isConnected and trap Tab focus', () => {
    const env = installMockDom();
    try {
      const btn = env.doc.createElement('button');
      env.doc.body.appendChild(btn);
      btn.focus();

      const c = openConfirm({ question: 'Proceed?', onYes: () => {} });
      // Detach btn before closing: focus must NOT restore to detached element
      btn.remove();
      btn.focusCalls.length = 0;
      c.close();
      expect(btn.focusCalls.length).toBe(0);

      // Re-attach and test prompt restore with preventScroll
      env.doc.body.appendChild(btn);
      btn.focus();
      btn.focusCalls.length = 0;
      const pr = openPrompt({ title: 'Rename', onSubmit: () => ({ ok: true }) });
      pr.close();
      expect(btn.focusCalls.length).toBe(1);
      expect(btn.focusCalls[0].preventScroll).toBe(true);

      // Command palette saves/restores prevFocus and traps Tab
      btn.focus();
      btn.focusCalls.length = 0;
      const palette = createCommandPalette({ game: { state: { towns: [], stations: [] } } }, env.doc.body);
      palette.open();
      const input = palette.el.children[0].children[0].children[0];
      expect(env.doc.activeElement).toBe(input);
      // Dispatch Tab on panel
      const panel = palette.el.children[0];
      panel.dispatchEvent('keydown', { key: 'Tab', shiftKey: false, preventDefault() {}, stopPropagation() {} }, true);
      expect(env.doc.activeElement).not.toBe(input);
      palette.close();
      expect(btn.focusCalls.length).toBe(1);
      expect(btn.focusCalls[0].preventScroll).toBe(true);
      palette.destroy();
    } finally {
      env.restore();
    }
  });
});

describe('Wave 27 Charts, HiDPI & City Analytics', () => {
  test('drawChart sets HiDPI CSS sizing and niceScale guards non-finite values & caps ticks <= 20', () => {
    const env = installMockDom();
    try {
      env.win.devicePixelRatio = 2;
      const sc = niceScale([NaN, Infinity, -Infinity, 10, 50], 100);
      expect(Number.isFinite(sc.min)).toBe(true);
      expect(Number.isFinite(sc.max)).toBe(true);
      expect(Number.isFinite(sc.step)).toBe(true);
      expect(sc.step).toBeGreaterThan(0);
      expect((sc.max - sc.min) / sc.step).toBeLessThanOrEqual(20);

      const fillTexts = [];
      const ctx = {
        setTransform() {},
        clearRect() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
        arc() {},
        fill() {},
        fillRect() {},
        setLineDash() {},
        measureText: (s) => ({ width: String(s).length * 7 }),
        fillText: (t, x, y) => fillTexts.push({ t, x, y }),
      };
      const canvas = {
        width: 0,
        height: 0,
        style: {},
        getContext: () => ctx,
      };
      drawChart(canvas, {
        w: 500,
        h: 200,
        labels: ['Jan', 'Feb', 'Mar'],
        series: [
          { name: 'Income', color: '#4ade80', values: [100, NaN, 500] },
          { name: 'Expenses', color: '#f87171', values: [95, 200, 500] },
        ],
      });
      expect(canvas.width).toBe(1000);
      expect(canvas.height).toBe(400);
      expect(canvas.style.width).toBe('500px');
      expect(canvas.style.height).toBe('auto');
      expect(canvas.style.aspectRatio).toBe('500 / 200');
      expect(fillTexts.length).toBeGreaterThan(0);
    } finally {
      env.restore();
    }
  });

  test('openGraphs resolves local multiplayer company via app.localCompanyId', () => {
    const env = installMockDom();
    try {
      const container = env.doc.createElement('div');
      container.clientWidth = 1024;
      container.clientHeight = 768;
      env.doc.body.appendChild(container);
      const wm = new WindowManager(container);

      const p1 = { id: 'p1', name: 'Host Co', money: 10000, loan: 0, companyValueHistory: [10000], performanceIndex: 100 };
      const p2 = { id: 'p2', isHuman: true, name: 'Guest Co', money: 777000, loan: 0, companyValueHistory: [777000], performanceIndex: 500 };
      const state = {
        date: { year: 1960, month: 1 },
        company: p1,
        rivals: [p2],
        vehicles: [],
        settings: {},
      };
      // Mock canvas getContext on created canvases
      const origCreate = env.doc.createElement;
      env.doc.createElement = (tag) => {
        const el = origCreate(tag);
        if (tag === 'canvas') {
          el.getContext = () => ({
            setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
            stroke() {}, arc() {}, fill() {}, fillRect() {}, setLineDash() {},
            measureText: (s) => ({ width: String(s).length * 7 }), fillText() {},
          });
        }
        return el;
      };

      const app = { wm, localCompanyId: 'p2', game: { state }, open() {} };
      const win = openGraphs(app);
      expect(win.body.textContent).toContain('777,000');
      wm.destroy();
    } finally {
      env.restore();
    }
  });

  test('cityAnalytics memoizes sparklines & headways and records conditional Republic & Age VI metrics', () => {
    const env = installMockDom();
    try {
      // 1. Classic state must NOT get Republic / Age VI fields
      const classicState = { tick: 240, date: { year: 1950, month: 1 }, company: { money: 50000 }, towns: [], settings: {} };
      const classicSnap = recordCityAnalyticsSample(classicState, { force: true });
      expect(classicSnap.hardCurrency).toBeUndefined();
      expect(classicSnap.needs).toBeUndefined();
      expect(classicSnap.dailyRp).toBeUndefined();
      expect(classicSnap.techAgeIndex).toBeUndefined();

      // 2. Republic + Tech-Driven Age state captures hardCurrency, needs, dailyRp, techAgeIndex
      const modeState = {
        tick: 240,
        date: { year: 2045, month: 6 },
        company: { money: 250000 },
        customs: { hardCurrency: 42000 },
        citizenNeeds: { byTown: { t1: { food: 0.84, goods: 0.80 } } },
        towns: [{ population: 1200 }],
        settings: { republicMode: true, customs: true, citizenNeeds: true, techDrivenAges: true },
        tech: { points: 500, dailyRp: 45, unlocked: [], activeTechId: null },
      };
      const modeSnap = recordCityAnalyticsSample(modeState, { force: true });
      expect(modeSnap.hardCurrency).toBe(42000);
      expect(modeSnap.needs).toBe(82);
      expect(typeof modeSnap.dailyRp).toBe('number');
      expect(typeof modeSnap.techAgeIndex).toBe('number');
      const hist = getCityAnalyticsHistory(modeState);
      expect(hist.deltas.hardCurrency).toBe(0);

      // 3. UI window memoization: second refresh with unchanged data must NOT thrash sparkWrap.innerHTML or headwayContainer
      const container = env.doc.createElement('div');
      container.clientWidth = 1024;
      container.clientHeight = 768;
      env.doc.body.appendChild(container);
      const wm = new WindowManager(container);
      const lines = [{ lineKey: 'bus:1', kind: 'bus', label: 'Route 1', count: 3, bunchingRatio: 0.4, bunched: true, vehicleIds: [1] }];
      const app = {
        wm,
        game: {
          state: modeState,
          getAllLineHeadways: () => lines,
        },
      };
      const win = openCityAnalyticsWindow(app);
      expect(win.body.textContent).toContain('Hard Currency');
      expect(win.body.textContent).toContain('Citizen Needs');

      const headwaySection = win.body.children[0].children.find((c) => c.dataset?.section === 'lineHeadways');
      expect(headwaySection).toBeTruthy();
      const beforeTextSets = headwaySection.textContentSets;
      const cardsGrid = win.body.children[0].children.find((c) => c.style?.display === 'grid');
      const firstSparkWrap = cardsGrid.children[0].children[2];
      const beforeSparkSets = firstSparkWrap.innerHTMLSets;

      // Refresh with identical state (e.g. paused tick)
      win.update();
      expect(headwaySection.textContentSets).toBe(beforeTextSets);
      expect(firstSparkWrap.innerHTMLSets).toBe(beforeSparkSets);
      wm.destroy();
    } finally {
      env.restore();
    }
  });
});

describe('Wave 27 CSS stacking, HUD & A11y invariants', () => {
  test('modal & window z-index tiers, Firefox range focus, textarea/summary focus, and HUD cleanup', () => {
    const mainCss = readFileSync('css/main.css', 'utf8');
    const windowsCss = readFileSync('css/windows.css', 'utf8');
    const hudCss = readFileSync('css/hud.css', 'utf8');
    const quickstartCss = readFileSync('css/quickstart.css', 'utf8');
    const paletteCss = readFileSync('css/palette.css', 'utf8');
    const polishCss = readFileSync('css/polish.css', 'utf8');

    const extractZ = (css, selectorRegex) => {
      const m = css.match(new RegExp(selectorRegex.source + '[^}]*z-index:\\s*(\\d+)', 's'));
      return m ? Number(m[1]) : null;
    };

    expect(extractZ(mainCss, /#windows\s*\{/)).toBe(30);
    expect(extractZ(mainCss, /\.join-picker\s*\{/)).toBe(70);
    expect(extractZ(mainCss, /\.tm-overlay\s*\{/)).toBe(9000);
    expect(extractZ(mainCss, /#loading-overlay\s*\{/)).toBe(9200);
    expect(extractZ(mainCss, /\.era-dispatch-overlay\s*\{/)).toBe(9400);
    expect(extractZ(paletteCss, /\.cmd-palette-backdrop\s*\{/)).toBe(9600);
    expect(extractZ(mainCss, /\.prompt-backdrop\s*\{/)).toBe(10000);
    expect(extractZ(paletteCss, /\.cmd-palette-backdrop\s*\{/)).toBeGreaterThan(extractZ(mainCss, /\.era-dispatch-overlay\s*\{/));

    // A11y focus rings
    expect(windowsCss).toContain('input[type="range"]:focus-visible::-moz-range-thumb');
    expect(mainCss).toContain('textarea:focus-visible');
    expect(mainCss).toContain('summary:focus-visible');
    expect(mainCss).toContain('html.hc textarea:focus-visible');

    // Quickstart desktop placement & mobile breakpoint aligned to 640px
    expect(quickstartCss).toMatch(/\.qs-guide\s*\{[^}]*top:\s*10px;[^}]*left:\s*14px;[^}]*right:\s*auto;[^}]*bottom:\s*auto;/s);
    expect(quickstartCss).not.toContain('max-width: 700px');
    expect(quickstartCss).toContain('max-width: 640px');

    // HUD semantic pill classes & short-screen toast offset
    expect(hudCss).toContain('.city-pill-supply');
    expect(hudCss).toContain('.city-pill-workers');
    expect(hudCss).not.toContain('nth-child(4)');
    expect(hudCss).toMatch(/@media\s*\(max-height:\s*500px\)\s*\{\s*#toasts\s*\{\s*bottom:\s*46px;\s*\}\s*\}/);

    // Polish CSS pruned of unused --glass-* tokens & dead superseded rules, .tb-count-badge positioned absolutely
    expect(polishCss).not.toContain('--glass-bg');
    expect(polishCss).not.toContain('.cmd-palette-backdrop');
    expect(polishCss).not.toContain('.qs-guide {');
    expect(polishCss).toMatch(/\.tb-count-badge\s*\{[^}]*position:\s*absolute;/s);
  });

  test('linkLegend uses z-index 8 and theme tokens, and cityHud tags semantic pill classes', () => {
    const env = installMockDom();
    try {
      const renderer = { showLinks: true, game: { state: { stations: [], vehicles: [] } } };
      syncLinkLegend(renderer, renderer.game.state);
      const legend = env.doc.getElementById('linkLegend');
      expect(legend.style.zIndex).toBe('8');
      expect(legend.style.background).toContain('var(--panel');
      expect(legend.style.color).toContain('var(--ink');

      const hud = createCityHud({ game: { state: { settings: {} } } }, env.doc.body);
      const classes = hud.el.children.map((c) => c.className);
      expect(classes.some((c) => c.includes('city-pill-research'))).toBe(true);
      expect(classes.some((c) => c.includes('city-pill-supply'))).toBe(true);
      expect(classes.some((c) => c.includes('city-pill-workers'))).toBe(true);
      hud.destroy();
    } finally {
      env.restore();
    }
  });
});

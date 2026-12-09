/**
 * Wave 33 HUD, Window Chrome, Minimap, Charts & UI Visual Polish test suite.
 */
import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { drawChart, openGraphs } from '../js/ui/windows/graphs.js';
import { buildSparklineSvg, openCityAnalyticsWindow } from '../js/ui/windows/cityAnalytics.js';
import { mountMinimapLensBar } from '../js/ui/minimapLenses.js';
import { Minimap } from '../js/renderer/minimap.js';
import { createStatusbar } from '../js/ui/statusbar.js';
import { createToolbar } from '../js/ui/toolbar.js';
import { openTitleMenu } from '../js/ui/titleMenu.js';
import { WindowManager } from '../js/ui/windowManager.js';

function installMockDom() {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    Node: globalThis.Node,
    getComputedStyle: globalThis.getComputedStyle,
    localStorage: globalThis.localStorage,
    matchMedia: globalThis.matchMedia,
  };

  class MockElement {
    constructor(tag = 'div') {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.style = { getPropertyValue: () => '' };
      this.dataset = {};
      this.attrs = {};
      this._classes = new Set();
      this._text = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.type = '';
      this.title = '';
      this.isConnected = false;
      this.clientWidth = 800;
      this.clientHeight = 600;
      this.offsetWidth = 100;
      this.offsetHeight = 36;
      this._listeners = new Map();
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
      this._text = String(v ?? '');
      for (const c of this.children) c.parentNode = null;
      this.children = [];
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) { this._innerHTML = String(v ?? ''); }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.children.indexOf(this);
      return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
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
      child.isConnected = this.isConnected;
      return child;
    }
    append(...nodes) { for (const n of nodes) this.appendChild(n); }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode) child.parentNode.removeChild(child);
      const idx = this.children.indexOf(ref);
      child.parentNode = this;
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) { this.children.splice(idx, 1); child.parentNode = null; }
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    contains(node) {
      if (node === this) return true;
      for (const c of this.children) if (c.contains && c.contains(node)) return true;
      return false;
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
    }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? '1' : '0'}`;
      if (!this._listeners.has(key)) this._listeners.set(key, new Set());
      this._listeners.get(key).add(fn);
    }
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? '1' : '0'}`;
      this._listeners.get(key)?.delete(fn);
    }
    click() {
      const fns = [...(this._listeners.get('click:0') || [])];
      for (const fn of fns) fn({ target: this, detail: 1, preventDefault() {}, stopPropagation() {} });
    }
    focus() { mockDoc.activeElement = this; }
    getBoundingClientRect() { return { left: 0, right: 100, top: 0, bottom: 40, width: 100, height: 40 }; }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (sel === 'button.tm-btn' && c.tagName === 'BUTTON' && c._classes.has('tm-btn')) out.push(c);
          else if (sel.includes('button') && c.tagName === 'BUTTON' && !c.disabled) out.push(c);
          else if (sel.startsWith('.') && c._classes.has(sel.slice(1))) out.push(c);
          else if (sel === 'svg' && c.tagName === 'SVG') out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getContext() {
      return {
        setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
        closePath() {}, stroke() {}, arc() {}, fill() {}, strokeRect() {}, fillRect() {},
        setLineDash() {}, measureText: (str) => ({ width: String(str).length * 7 }), fillText() {},
      };
    }
  }

  const body = new MockElement('body');
  body.isConnected = true;
  const docEl = new MockElement('html');
  docEl.isConnected = true;

  const mockDoc = {
    body,
    documentElement: docEl,
    activeElement: body,
    createElement: (tag) => new MockElement(tag),
    createElementNS: (_ns, tag) => new MockElement(tag),
    createTextNode: (t) => { const n = new MockElement('#text'); n._text = String(t); return n; },
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    getElementById: () => null,
    querySelector: (sel) => body.querySelector(sel),
  };

  const mockWin = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
  };

  globalThis.document = mockDoc;
  globalThis.window = mockWin;
  globalThis.Node = MockElement;
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

  return {
    doc: mockDoc,
    win: mockWin,
    restore() {
      globalThis.document = saved.document;
      globalThis.window = saved.window;
      globalThis.Node = saved.Node;
      globalThis.getComputedStyle = saved.getComputedStyle;
      globalThis.localStorage = saved.localStorage;
      globalThis.matchMedia = saved.matchMedia;
    },
  };
}

describe('Wave 33 HUD, Window Chrome, Minimap, Charts & UI Beauty', () => {
  test('1. drawChart uses Railhead warm tokens, surface-well backdrop, rounded lineCap/lineJoin, and gradient area fill', () => {
    const env = installMockDom();
    try {
      const gradients = [];
      const fillRects = [];
      const ctx = {
        lineCap: '',
        lineJoin: '',
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        setTransform() {},
        clearRect() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        stroke() {},
        arc() {},
        fill() {},
        strokeRect() {},
        fillRect(x, y, w, h) { fillRects.push({ x, y, w, h, fillStyle: this.fillStyle }); },
        setLineDash() {},
        createLinearGradient(x0, y0, x1, y1) {
          const stops = [];
          const g = { addColorStop: (o, c) => stops.push({ o, c }), stops };
          gradients.push({ x0, y0, x1, y1, g });
          return g;
        },
        measureText: (s) => ({ width: String(s).length * 7 }),
        fillText() {},
      };
      const canvas = { width: 0, height: 0, style: {}, getContext: () => ctx };

      drawChart(canvas, {
        w: 500,
        h: 200,
        labels: ['Jan', 'Feb', 'Mar'],
        series: [{ name: 'Value', color: '#e0a12b', values: [100, 200, 350] }],
      });

      expect(ctx.lineCap).toBe('round');
      expect(ctx.lineJoin).toBe('round');
      expect(fillRects.some((r) => r.fillStyle === '#161513')).toBe(true);
      expect(gradients.length).toBe(1);
      expect(gradients[0].g.stops.length).toBe(2);

      // openGraphs adds .tabs to the tab strip
      const wm = new WindowManager(env.doc.body);
      const win = openGraphs({
        wm,
        open() {},
        game: {
          state: {
            date: { year: 1950, month: 1 },
            company: { name: 'Rail Co', money: 50000, loan: 0, companyValueHistory: [100, 200], ledger: { history: [], current: {} } },
            vehicles: [],
            settings: {},
          },
        },
      });
      const tabStrip = win.body.querySelector('.tabs');
      expect(tabStrip).not.toBeNull();
      expect(tabStrip.classList.contains('btn-row')).toBe(true);
      wm.destroy();
    } finally {
      env.restore();
    }
  });

  test('2. buildSparklineSvg emits linearGradient + baseline rule and cityAnalytics uses .ca-card / .ca-badge classes', () => {
    const env = installMockDom();
    try {
      const svgMulti = buildSparklineSvg([10, 25, 40], { color: '#e0a12b', label: 'Treasury' });
      expect(svgMulti).toContain('<linearGradient');
      expect(svgMulti).toContain('fill="url(#ca-spark-grad-');
      expect(svgMulti).toContain('<line ');

      const svgSingle = buildSparklineSvg([42], { color: '#45c480', label: 'Happiness' });
      expect(svgSingle).toContain('<linearGradient');
      expect(svgSingle).toContain('<line ');

      const wm = new WindowManager(env.doc.body);
      const win = openCityAnalyticsWindow({
        wm,
        game: {
          state: {
            tick: 100,
            date: { year: 1955, month: 3 },
            company: { money: 100000 },
            towns: [{ population: 500 }],
            settings: {},
          },
          getAllLineHeadways: () => [
            { lineKey: 'bus:1', kind: 'bus', label: 'Line 1', count: 2, bunchingRatio: 0.25, bunched: false, vehicleIds: [] },
          ],
        },
      });

      const cards = win.body.querySelectorAll('.ca-card');
      const badges = win.body.querySelectorAll('.ca-badge');
      expect(cards.length).toBe(3);
      expect(cards[2].classList.contains('is-wide')).toBe(true);
      expect(badges.length).toBeGreaterThanOrEqual(3);
      expect(cards[0].style.background).toBeUndefined();
      wm.destroy();
    } finally {
      env.restore();
    }
  });

  test('3. mountMinimapLensBar removes hardcoded cool-slate inline style overrides', () => {
    const env = installMockDom();
    try {
      const wrap = env.doc.createElement('div');
      const minimap = { lens: 'default', _key: null };
      const bar = mountMinimapLensBar(wrap, minimap, {});

      for (const btn of Object.values(bar.buttons)) {
        expect(btn.style.background).toBeUndefined();
        expect(btn.style.color).toBeUndefined();
        expect(btn.style.borderColor).toBeUndefined();
        expect(btn.style.border).toBeUndefined();
      }
      bar.buttons.zones.click();
      expect(bar.buttons.zones.classList.contains('active')).toBe(true);
      expect(bar.buttons.zones.style.background).toBeUndefined();
    } finally {
      env.restore();
    }
  });

  test('4. minimap.js draws vehicle dark contrast halo and two-pass camera viewport rectangle', () => {
    const env = installMockDom();
    try {
      const ops = [];
      const makeCtx = () => ({
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        imageSmoothingEnabled: true,
        setTransform() {},
        clearRect() {},
        drawImage() {},
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
        fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this.fillStyle }); },
        strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
      });

      const baseCanvas = { width: 0, height: 0, getContext: () => makeCtx() };
      const mainCanvas = {
        width: 200,
        height: 110,
        addEventListener() {},
        getContext: () => makeCtx(),
      };
      const origCreate = env.doc.createElement;
      env.doc.createElement = (tag) => (tag === 'canvas' ? baseCanvas : origCreate(tag));

      const renderer = {
        camera: { x: 0, y: 0, zoom: 1, viewW: 800, viewH: 600, worldRect: () => ({ x0: -10, y0: -10, x1: 10, y1: 10 }) },
        game: {
          state: {
            tick: 1,
            map: { width: 4, height: 4, tiles: Array.from({ length: 16 }, () => ({ terrain: 'grass' })) },
            vehicles: [{ tx: 2, ty: 2, state: 'running' }],
          },
        },
      };

      const mm = new Minimap(mainCanvas, renderer);
      mm.rebuildBase(true);
      mm.draw(2000);

      const halos = ops.filter((o) => o.op === 'fillRect' && o.fillStyle === 'rgba(14, 13, 11, 0.85)');
      const dots = ops.filter((o) => o.op === 'fillRect' && o.fillStyle !== 'rgba(14, 13, 11, 0.85)');
      expect(halos.length).toBe(1);
      expect(dots.length).toBe(1);
      expect(halos[0].w).toBeGreaterThan(dots[0].w);

      const strokes = ops.filter((o) => o.op === 'strokeRect');
      expect(strokes.length).toBe(2);
      expect(strokes[0].strokeStyle).toBe('rgba(14, 13, 11, 0.85)');
      expect(strokes[0].lineWidth).toBe(3);
      expect(strokes[1].lineWidth).toBe(1.25);
    } finally {
      env.restore();
    }
  });

  test('5. statusbar.js adds .sb-news-dot + data-kind and data-tool on .sb-mode', () => {
    const env = installMockDom();
    try {
      const root = env.doc.createElement('footer');
      const app = {
        speed: 1,
        tool: { id: 'road', getOptions: () => ({ level: 'normal' }) },
        setSpeed(s) { this.speed = s; },
        open() {},
        game: {
          state: {
            date: { year: 1960, month: 4, day: 1 },
            company: { money: 10000, loan: 0, companyValue: 10000 },
            vehicles: [],
            news: [{ dateStr: 'Apr 1960', text: 'New route opened', kind: 'good' }],
            settings: {},
          },
        },
      };

      const sb = createStatusbar(root, app);
      const newsBtn = root.querySelector('.sb-news');
      const newsDot = newsBtn.querySelector('.sb-news-dot');
      const modeBtn = root.querySelector('.sb-mode');
      const pauseDot = root.querySelector('.sb-pause-dot');

      expect(newsDot).not.toBeNull();
      expect(newsBtn.getAttribute('data-kind')).toBe('good');
      expect(modeBtn.getAttribute('data-tool')).toBe('road');
      expect(pauseDot.classList.contains('is-running')).toBe(true);

      app.speed = 0;
      app.tool = null;
      sb.update();
      expect(modeBtn.getAttribute('data-tool')).toBe('query');
      expect(pauseDot.classList.contains('is-paused')).toBe(true);
    } finally {
      env.restore();
    }
  });

  test('6. toolbar.js renders inline SVG on undoBtn without raw ↩ glyph', () => {
    const env = installMockDom();
    try {
      const root = env.doc.createElement('header');
      createToolbar(root, {
        speed: 1,
        tool: { id: 'query' },
        renderer: {},
        game: { state: { date: { year: 1950, month: 1 }, vehicles: [], settings: {}, undoStack: [] } },
        setSpeed() {},
        setTool() {},
        open() {},
      });

      const undoBtn = root.querySelector('.tb-undo-btn');
      expect(undoBtn).not.toBeNull();
      const svg = undoBtn.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg.getAttribute('stroke')).toBe('currentColor');
      expect(svg.getAttribute('stroke-width')).toBe('1.8');
      expect(undoBtn.textContent).not.toContain('↩');
    } finally {
      env.restore();
    }
  });

  test('7. titleMenu.js applies semantic CSS classes without inline style overrides', () => {
    const env = installMockDom();
    try {
      const handle = openTitleMenu({
        speed: 1,
        setSpeed() {},
        open() {},
        game: { state: { date: { year: 1950, month: 1 }, company: { money: 10000 }, vehicles: [] } },
      });

      const repBtn = env.doc.querySelector('.tm-btn-republic');
      const natBtn = env.doc.querySelector('.tm-btn-nation');
      const storyRow = env.doc.querySelector('.tm-story-scenarios');
      const stressRow = env.doc.querySelector('.tm-stress');

      expect(repBtn).not.toBeNull();
      expect(natBtn).not.toBeNull();
      expect(storyRow).not.toBeNull();
      expect(stressRow).not.toBeNull();
      expect(repBtn.style.cssText).toBeUndefined();
      expect(natBtn.style.cssText).toBeUndefined();
      handle.close();
    } finally {
      env.restore();
    }
  });

  test('8. CSS token deduplication, Railhead Dispatch v2 chrome, and html.hc invariants hold', () => {
    const themeCss = readFileSync('css/theme.css', 'utf8');
    const mainCss = readFileSync('css/main.css', 'utf8');
    const windowsCss = readFileSync('css/windows.css', 'utf8');
    const hudCss = readFileSync('css/hud.css', 'utf8');
    const polishCss = readFileSync('css/polish.css', 'utf8');

    // Deduplicated :root between main.css and theme.css
    const mainRoot = mainCss.match(/:root\s*\{[^}]*\}/s)?.[0] || '';
    expect(mainRoot).not.toContain('--bg:');
    expect(mainRoot).not.toContain('--panel:');
    expect(mainRoot).not.toContain('--accent:');
    expect(themeCss).toContain('--bg:');
    expect(themeCss).toContain('--accent:');

    // Restored 1px machined .tb-sep divider
    expect(themeCss).toMatch(/#toolbar \.tb-sep\s*\{[^}]*width:\s*1px;[^}]*display:\s*block;/s);

    // #minimap-wrap accent top border & titleMenu full-span classes + html.hc
    expect(mainCss).toMatch(/#minimap-wrap\s*\{[^}]*border-top:\s*2px solid var\(--accent\);/s);
    expect(mainCss).toContain('.tm-btn-republic');
    expect(mainCss).toContain('.tm-btn-nation');
    expect(mainCss).toMatch(/\.tm-story-scenarios,\s*\.tm-stress\s*\{[^}]*grid-column:\s*1\s*\/\s*-1;/s);
    expect(mainCss).toContain('html.hc .tm-btn-republic');

    // windows.css chrome polish
    expect(windowsCss).toMatch(/\.win-header\s*\{[^}]*border-left:\s*3px solid var\(--border-strong\);/s);
    expect(windowsCss).toMatch(/\.win\.trouble \.win-header\s*\{[^}]*border-left-color:\s*var\(--signal-red\);/s);
    expect(windowsCss).toMatch(/\.win\.shaded,\s*\.win\.win-shaded\s*\{[^}]*border-radius:\s*var\(--radius-md\);/s);
    expect(windowsCss).toMatch(/\.win-body\s*\{[^}]*box-shadow:\s*inset/s);
    expect(windowsCss.match(/\.table-head,\s*\.table-row\s*\{[^}]*grid-template-columns:/g)?.length).toBe(1);
    expect(windowsCss).toContain('.ca-card');
    expect(windowsCss).toContain('.ca-badge');

    // hud.css statusbar polish
    expect(hudCss).toMatch(/#statusbar\s*\{[^}]*backdrop-filter:\s*var\(--panel-blur\);/s);
    expect(hudCss).toContain('.sb-pause-dot.is-running::before');
    expect(hudCss).toContain('.sb-news-dot');
    expect(hudCss).toContain('.sb-mode[data-tool="demolish"]');

    // polish.css brushed-brass count badge & hc minimap lens overrides
    expect(polishCss).toMatch(/\.tb-count-badge\s*\{[^}]*#ebb243/s);
    expect(polishCss).not.toMatch(/\.tb-count-badge\s*\{[^}]*#d94826/s);
    expect(polishCss).toContain('html.hc .minimap-lens-bar');
    expect(polishCss).toContain('html.hc .minimap-lens-btn');
  });
});

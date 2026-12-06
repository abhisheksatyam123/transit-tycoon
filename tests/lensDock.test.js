/**
 * Node-runnable unit tests for the 1-click Map Lenses Dock (js/ui/lensDock.js).
 * Run with: node tests/lensDock.test.js
 */
import assert from 'node:assert/strict';
import { createLensDock } from '../js/ui/lensDock.js';

class MockNode {}

function makeMockEl(tag = 'div', counters = null) {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const dataset = {};
  let _textContent = '';

  const bump = (kind) => {
    if (counters) counters[kind] = (counters[kind] || 0) + 1;
  };

  const node = Object.assign(new MockNode(), {
    tagName: tag.toUpperCase(),
    id: '',
    type: '',
    hidden: false,
    style: {},
    dataset,
    parentNode: null,
    children,
    offsetHeight: 140,
    get textContent() {
      return _textContent;
    },
    set textContent(v) {
      bump('textContent');
      _textContent = String(v ?? '');
    },
    get firstChild() {
      return children[0] || null;
    },
    get className() {
      return [...classes].join(' ');
    },
    set className(val) {
      bump('className');
      classes.clear();
      for (const c of String(val || '').split(/\s+/).filter(Boolean)) classes.add(c);
    },
    classList: {
      add(...cs) { bump('classList'); for (const c of cs) classes.add(c); },
      remove(...cs) { bump('classList'); for (const c of cs) classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        bump('classList');
        if (force === undefined ? !classes.has(c) : force) classes.add(c);
        else classes.delete(c);
      },
    },
    setAttribute(k, v) {
      bump('setAttribute');
      attrs[k] = String(v);
    },
    getAttribute(k) { return attrs[k]; },
    addEventListener(ev, fn) {
      if (!listeners[ev]) listeners[ev] = [];
      listeners[ev].push(fn);
    },
    click() {
      const ev = { stopPropagation() {}, preventDefault() {} };
      for (const fn of (listeners.click || [])) fn(ev);
    },
    appendChild(ch) {
      if (ch && typeof ch === 'object') {
        ch.parentNode = node;
        children.push(ch);
      }
      return ch;
    },
    append(...items) {
      for (const item of items) {
        if (item && typeof item === 'object') node.appendChild(item);
      }
    },
    removeChild(ch) {
      const i = children.indexOf(ch);
      if (i >= 0) {
        children.splice(i, 1);
        ch.parentNode = null;
      }
      return ch;
    },
    replaceChildren(...items) {
      children.length = 0;
      for (const item of items) {
        if (item && typeof item === 'object') node.appendChild(item);
      }
    },
    getBoundingClientRect() {
      return { left: 1180, right: 1390, top: 700, bottom: 850, width: 210, height: 150 };
    },
  });
  return node;
}

function findButtons(root) {
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.tagName === 'BUTTON') out.push(n);
    for (const ch of (n.children || [])) walk(ch);
  };
  walk(root);
  return out;
}

function findLensButton(root, lensId) {
  return findButtons(root).find((b) => b.getAttribute('data-lens') === lensId) || null;
}

function findCollapseButton(root) {
  return findButtons(root).find((b) => b.getAttribute('data-action') === 'collapse') || null;
}

function createMockApp() {
  let refreshCount = 0;
  const app = {
    renderer: {
      showLinks: false,
      showMetro: false,
      overlay: {
        bottlenecks: false,
        environment: false,
      },
      game: { state: { stations: [], vehicles: [], lines: [] } },
    },
    ui: {
      refreshToolbar() { refreshCount++; },
    },
    get refreshCount() { return refreshCount; },
  };
  return app;
}

const domCounters = { setAttribute: 0, classList: 0, textContent: 0, className: 0 };
const bodyEl = makeMockEl('body');
const byId = new Map();

const prevDoc = globalThis.document;
const prevWin = globalThis.window;
const prevNode = globalThis.Node;

globalThis.Node = MockNode;
globalThis.window = {
  innerWidth: 1400,
  innerHeight: 860,
  matchMedia: () => ({ matches: false }),
};

globalThis.document = {
  body: bodyEl,
  createElement: (tag) => makeMockEl(tag, domCounters),
  createTextNode: (t) => Object.assign(new MockNode(), { nodeType: 3, textContent: String(t) }),
  getElementById: (id) => {
    if (byId.has(id)) return byId.get(id);
    const found = bodyEl.children.find((c) => c.id === id) || null;
    if (found) byId.set(id, found);
    return found;
  },
  querySelectorAll: () => [],
  querySelector: () => null,
};

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok - ${name}`);
  } catch (err) {
    console.error(`  FAIL - ${name}`);
    throw err;
  }
}

try {
  console.log('lensDock.test.js');

  test('mounts #lens-dock with toolbar semantics and 4 lens buttons', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    const dock = createLensDock(viewport, app);

    assert.equal(viewport.children.length, 1);
    assert.equal(dock.el.id, 'lens-dock');
    assert.equal(dock.el.getAttribute('role'), 'toolbar');
    assert.equal(dock.el.getAttribute('aria-label'), 'Map lenses');

    for (const id of ['traffic', 'links', 'metro', 'env']) {
      const btn = findLensButton(dock.el, id);
      assert.ok(btn, `expected button for lens "${id}"`);
      assert.equal(btn.getAttribute('aria-pressed'), 'false');
      assert.equal(btn.classList.contains('active'), false);
    }

    dock.destroy();
    assert.equal(viewport.children.length, 0);
  });

  test('clicking all 4 lens buttons toggles renderer overlay flags and calls refreshToolbar', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    const dock = createLensDock(viewport, app);

    const trafficBtn = findLensButton(dock.el, 'traffic');
    const linksBtn = findLensButton(dock.el, 'links');
    const metroBtn = findLensButton(dock.el, 'metro');
    const envBtn = findLensButton(dock.el, 'env');

    // 1. Traffic (Bottlenecks)
    trafficBtn.click();
    assert.equal(app.renderer.overlay.bottlenecks, true);
    assert.equal(trafficBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(trafficBtn.classList.contains('active'), true);
    assert.equal(app.refreshCount, 1);

    trafficBtn.click();
    assert.equal(app.renderer.overlay.bottlenecks, false);
    assert.equal(trafficBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(trafficBtn.classList.contains('active'), false);

    // 2. Links (Transit Link Graph)
    linksBtn.click();
    assert.equal(app.renderer.showLinks, true);
    assert.equal(linksBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(linksBtn.classList.contains('active'), true);

    linksBtn.click();
    assert.equal(app.renderer.showLinks, false);
    assert.equal(linksBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(linksBtn.classList.contains('active'), false);

    // 3. Metro Overlay
    metroBtn.click();
    assert.equal(app.renderer.showMetro, true);
    assert.equal(metroBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(metroBtn.classList.contains('active'), true);

    metroBtn.click();
    assert.equal(app.renderer.showMetro, false);
    assert.equal(metroBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(metroBtn.classList.contains('active'), false);

    // 4. Env (Noise & Pollution cycles: false -> both -> noise -> pollution -> false)
    envBtn.click();
    assert.equal(app.renderer.overlay.environment, 'both');
    assert.equal(envBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(envBtn.classList.contains('active'), true);

    envBtn.click();
    assert.equal(app.renderer.overlay.environment, 'noise');
    assert.equal(envBtn.getAttribute('aria-pressed'), 'true');

    envBtn.click();
    assert.equal(app.renderer.overlay.environment, 'pollution');
    assert.equal(envBtn.getAttribute('aria-pressed'), 'true');

    envBtn.click();
    assert.equal(app.renderer.overlay.environment, false);
    assert.equal(envBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(envBtn.classList.contains('active'), false);

    assert.equal(app.refreshCount, 10);
    dock.destroy();
  });

  test('update() syncs aria-pressed and .active when overlays change externally (e.g., hotkeys)', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    const dock = createLensDock(viewport, app);

    app.renderer.overlay.bottlenecks = true;
    app.renderer.showLinks = true;
    app.renderer.showMetro = true;
    app.renderer.overlay.environment = 'noise';
    dock.update();

    for (const id of ['traffic', 'links', 'metro', 'env']) {
      const btn = findLensButton(dock.el, id);
      assert.equal(btn.getAttribute('aria-pressed'), 'true', `${id} should be aria-pressed=true`);
      assert.equal(btn.classList.contains('active'), true, `${id} should have .active`);
    }

    app.renderer.showMetro = false;
    app.renderer.overlay.environment = false;
    dock.update();

    assert.equal(findLensButton(dock.el, 'metro').getAttribute('aria-pressed'), 'false');
    assert.equal(findLensButton(dock.el, 'metro').classList.contains('active'), false);
    assert.equal(findLensButton(dock.el, 'env').getAttribute('aria-pressed'), 'false');
    assert.equal(findLensButton(dock.el, 'env').classList.contains('active'), false);
    assert.equal(findLensButton(dock.el, 'traffic').getAttribute('aria-pressed'), 'true');

    dock.destroy();
  });

  test('collapse/expand toggle tucks away and restores the lens list', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    const dock = createLensDock(viewport, app);

    const collapseBtn = findCollapseButton(dock.el);
    assert.ok(collapseBtn, 'expected collapse toggle button');
    assert.equal(dock.el.classList.contains('collapsed'), false);
    assert.equal(collapseBtn.textContent, 'Lenses ▾');
    assert.equal(collapseBtn.getAttribute('aria-expanded'), 'true');

    collapseBtn.click();
    assert.equal(dock.el.classList.contains('collapsed'), true);
    assert.equal(collapseBtn.textContent, 'Lenses ▴');
    assert.equal(collapseBtn.getAttribute('aria-expanded'), 'false');

    collapseBtn.click();
    assert.equal(dock.el.classList.contains('collapsed'), false);
    assert.equal(collapseBtn.textContent, 'Lenses ▾');
    assert.equal(collapseBtn.getAttribute('aria-expanded'), 'true');

    dock.destroy();
  });

  test('update() is memoized and performs zero DOM mutations on unchanged frames', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    const dock = createLensDock(viewport, app);

    const snap = () => ({ ...domCounters });
    const before = snap();

    dock.update();
    dock.update();
    dock.update();
    dock.update();

    const after = snap();
    assert.deepEqual(after, before, 'unchanged frames must not touch DOM attributes or classes');

    app.renderer.showMetro = true;
    dock.update();
    const afterChange = snap();
    assert.ok(
      afterChange.setAttribute > before.setAttribute || afterChange.classList > before.classList,
      'changed state should update DOM'
    );

    dock.update();
    dock.update();
    assert.deepEqual(snap(), afterChange, 'subsequent unchanged frames must not touch DOM');

    dock.destroy();
  });

  console.log(`All ${passed} tests passed.`);
} finally {
  globalThis.document = prevDoc;
  globalThis.window = prevWin;
  globalThis.Node = prevNode;
}

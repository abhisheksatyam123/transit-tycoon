/**
 * Node-runnable tests for the interactive Statusbar (js/ui/statusbar.js)
 * and upgraded Command Palette (js/ui/commandPalette.js).
 */
import assert from 'node:assert/strict';
import { createStatusbar, formatActiveMode } from '../js/ui/statusbar.js';
import { collectCommandPaletteItems, filterCommandItems } from '../js/ui/commandPalette.js';

function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    title: '',
    textContent: '',
    value: '',
    style: {},
    parentNode: null,
    children,
    get firstChild() { return children[0] || null; },
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined ? !classes.has(c) : force) classes.add(c);
        else classes.delete(c);
      },
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener(ev, fn) {
      if (!listeners[ev]) listeners[ev] = [];
      listeners[ev].push(fn);
    },
    removeEventListener(ev, fn) {
      if (!listeners[ev]) return;
      const i = listeners[ev].indexOf(fn);
      if (i >= 0) listeners[ev].splice(i, 1);
    },
    click() {
      const fns = (listeners.click || []).slice();
      for (const fn of fns) fn({ target: node, preventDefault() {} });
    },
    appendChild(ch) {
      if (ch && typeof ch === 'object') {
        ch.parentNode = node;
        children.push(ch);
      }
      return ch;
    },
    append(...items) {
      for (const it of items) node.appendChild(it);
    },
    removeChild(ch) {
      const i = children.indexOf(ch);
      if (i >= 0) {
        children.splice(i, 1);
        if (ch && typeof ch === 'object') ch.parentNode = null;
      }
      return ch;
    },
  });
  return node;
}

function findByAttr(root, attr, val) {
  if (root.getAttribute?.(attr) === val) return root;
  for (const ch of root.children || []) {
    const found = findByAttr(ch, attr, val);
    if (found) return found;
  }
  return null;
}

function findByClass(root, cls) {
  const cn = String(root.className || '');
  if (cn.split(/\s+/).includes(cls) || root.classList?.contains?.(cls)) return root;
  for (const ch of root.children || []) {
    const found = findByClass(ch, cls);
    if (found) return found;
  }
  return null;
}

// =========================================================================
// 1. Statusbar interactive buttons & Active Mode pill
// =========================================================================
{
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  globalThis.Node = class MockNode {};
  globalThis.document = {
    createElement: (tag) => makeMockEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    body: makeMockEl('body'),
  };

  try {
    const opened = [];
    const speeds = [];
    const toolCalls = [];
    const focusedWins = [];
    const windowsMap = new Map();

    const app = {
      speed: 1,
      tool: null,
      wm: {
        windows: windowsMap,
        focus(w) { focusedWins.push(w.id); },
      },
      setSpeed(s) {
        speeds.push(s);
        this.speed = s;
      },
      open(id) {
        opened.push(id);
      },
      setTool(id) {
        toolCalls.push(id);
        this.tool = id ? { id, label: id } : null;
      },
      showNewsPopup() {},
      game: {
        state: {
          date: { year: 1965, month: 6, day: 15 },
          company: { money: 250000, loan: 100000, companyValue: 150000 },
          vehicles: [],
          news: [],
          settings: {},
        },
      },
    };

    const root = makeMockEl('footer');
    const sb = createStatusbar(root, app);

    const dateBtn = findByAttr(root, 'data-sb', 'date');
    const moneyBtn = findByAttr(root, 'data-sb', 'money');
    const loanBtn = findByAttr(root, 'data-sb', 'loan');
    const valueBtn = findByAttr(root, 'data-sb', 'value');
    const modeBtn = findByAttr(root, 'data-sb', 'mode');
    const pauseDot = findByClass(dateBtn, 'sb-pause-dot');

    assert.ok(dateBtn && dateBtn.tagName === 'BUTTON', 'Date readout should be a button');
    assert.ok(moneyBtn && moneyBtn.tagName === 'BUTTON', 'Money readout should be a button');
    assert.ok(loanBtn && loanBtn.tagName === 'BUTTON', 'Loan readout should be a button');
    assert.ok(valueBtn && valueBtn.tagName === 'BUTTON', 'Value readout should be a button');
    assert.ok(modeBtn && modeBtn.tagName === 'BUTTON', 'Active Mode pill should be a button');
    assert.ok(dateBtn.className.includes('sb-btn'), 'Date button should have .sb-btn class');
    assert.ok(moneyBtn.className.includes('sb-btn'), 'Money button should have .sb-btn class');
    assert.ok(loanBtn.className.includes('sb-btn'), 'Loan button should have .sb-btn class');
    assert.ok(valueBtn.className.includes('sb-btn'), 'Value button should have .sb-btn class');
    assert.ok(modeBtn.className.includes('sb-mode'), 'Mode pill should have .sb-mode class');

    // Initial running state: green dot ●
    assert.equal(pauseDot.textContent, '●');
    assert.equal(pauseDot.classList.contains('is-running'), true);
    assert.equal(pauseDot.classList.contains('is-paused'), false);
    assert.equal(dateBtn.getAttribute('aria-pressed'), 'false');

    // Clicking Date pauses (speed 1 -> 0) and switches dot to amber ❚❚
    dateBtn.click();
    assert.deepEqual(speeds, [0]);
    assert.equal(app.speed, 0);
    assert.equal(pauseDot.textContent, '❚❚');
    assert.equal(pauseDot.classList.contains('is-paused'), true);
    assert.equal(pauseDot.classList.contains('is-running'), false);
    assert.equal(dateBtn.classList.contains('is-paused'), true);
    assert.equal(dateBtn.getAttribute('aria-pressed'), 'true');

    // Clicking Date again resumes (speed 0 -> 1)
    dateBtn.click();
    assert.deepEqual(speeds, [0, 1]);
    assert.equal(app.speed, 1);
    assert.equal(pauseDot.textContent, '●');
    assert.equal(pauseDot.classList.contains('is-running'), true);

    // Money and Loan both open 'finances'; Value opens 'graphs'
    moneyBtn.click();
    loanBtn.click();
    valueBtn.click();
    assert.deepEqual(opened, ['finances', 'finances', 'graphs']);

    // Active Mode pill: starts in Inspect
    assert.equal(modeBtn.textContent, 'Inspect');
    assert.equal(modeBtn.classList.contains('is-inspect'), true);

    // Road · Bridge mode -> clicking opens roadBuilder
    app.tool = { id: 'road', getOptions: () => ({ level: 'bridge', shape: 'L' }) };
    sb.update();
    assert.equal(modeBtn.textContent, 'Road · Bridge');
    assert.equal(modeBtn.classList.contains('is-inspect'), false);
    modeBtn.click();
    assert.equal(opened[opened.length - 1], 'roadBuilder');

    // If roadBuilder is already open and shaded, clicking unshades and focuses it
    let roadUnshaded = false;
    windowsMap.set('roadBuilder', {
      id: 'roadBuilder',
      shaded: true,
      setShaded(on) { this.shaded = on; if (!on) roadUnshaded = true; },
    });
    modeBtn.click();
    assert.equal(roadUnshaded, true);
    assert.ok(focusedWins.includes('roadBuilder'));

    // Rail · Curve mode -> clicking opens railBuilder
    app.tool = { id: 'rail', getOptions: () => ({ level: 'normal', shape: 'curve' }) };
    sb.update();
    assert.equal(modeBtn.textContent, 'Rail · Curve');
    modeBtn.click();
    assert.equal(opened[opened.length - 1], 'railBuilder');

    // Non-builder tool -> clicking switches back to query
    app.tool = { id: 'junctionInspector', label: 'Junction Inspector' };
    sb.update();
    assert.equal(modeBtn.textContent, 'Junction Inspector');
    modeBtn.click();
    assert.equal(toolCalls[toolCalls.length - 1], 'query');
    assert.equal(modeBtn.textContent, 'Inspect');
    assert.equal(modeBtn.classList.contains('is-inspect'), true);

    // Extra formatActiveMode checks
    assert.equal(formatActiveMode(null), 'Inspect');
    assert.equal(formatActiveMode({ id: 'query' }), 'Inspect');
    assert.equal(formatActiveMode({ id: 'road', getOptions: () => ({ level: 'tunnel', shape: 'L' }) }), 'Road · Tunnel');
    assert.equal(formatActiveMode({ id: 'road', getOptions: () => ({ level: 'normal', shape: 'grid' }) }), 'Road · Grid');
    assert.equal(formatActiveMode({ id: 'rail', getOptions: () => ({ level: 'bridge', shape: 'L' }) }), 'Rail · Bridge');
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

// =========================================================================
// 2. Command Palette first-class entries & keyword search
// =========================================================================
{
  const openedWindows = [];
  const toolCalls = [];
  const toasts = [];
  let undoResult = { ok: true, label: 'Road (4 tiles)', refunded: 1200 };
  let undoCount = 0;

  const app = {
    tool: null,
    open(id) { openedWindows.push(id); },
    setTool(id) { toolCalls.push(id); this.tool = { id }; },
    toast(msg, kind) { toasts.push({ msg, kind }); },
    game: {
      state: { towns: [], stations: [] },
      undoLastBuild() {
        undoCount++;
        return undoResult;
      },
    },
  };

  const items = collectCommandPaletteItems(app);

  // Title matches
  const roadRes = filterCommandItems(items, 'Road Builder');
  assert.equal(roadRes[0]?.title, 'Road Builder');

  const railRes = filterCommandItems(items, 'Rail Builder');
  assert.equal(railRes[0]?.title, 'Rail Builder');

  const undoRes = filterCommandItems(items, 'Undo Last Build');
  assert.equal(undoRes[0]?.title, 'Undo Last Build');

  const juncRes = filterCommandItems(items, 'Junction Inspector');
  assert.equal(juncRes[0]?.title, 'Junction Inspector');

  // Intuitive keyword / alias matches
  const titlesFor = (q) => filterCommandItems(items, q).map((it) => it.title);

  assert.ok(titlesFor('bridge').includes('Road Builder'), '"bridge" should match Road Builder');
  assert.ok(titlesFor('bridge').includes('Rail Builder'), '"bridge" should match Rail Builder');
  assert.ok(titlesFor('curved').includes('Road Builder'), '"curved" should match Road Builder');
  assert.ok(titlesFor('curved').includes('Rail Builder'), '"curved" should match Rail Builder');
  assert.ok(titlesFor('tunnel').includes('Road Builder'), '"tunnel" should match Road Builder');
  assert.ok(titlesFor('tunnel').includes('Rail Builder'), '"tunnel" should match Rail Builder');
  assert.ok(titlesFor('roundabout').includes('Road Builder'), '"roundabout" should match Road Builder');
  assert.ok(titlesFor('roundabout').includes('Junction Inspector'), '"roundabout" should match Junction Inspector');
  assert.equal(titlesFor('undo')[0], 'Undo Last Build', '"undo" should rank Undo Last Build first');
  assert.ok(titlesFor('track').includes('Rail Builder'), '"track" should match Rail Builder');
  assert.ok(titlesFor('highway').includes('Road Builder'), '"highway" should match Road Builder');

  // Execution behavior
  roadRes[0].run();
  assert.ok(toolCalls.includes('road'), 'Road Builder should activate road tool');
  assert.ok(openedWindows.includes('roadBuilder'), 'Road Builder should open roadBuilder window');

  railRes[0].run();
  assert.ok(toolCalls.includes('rail'), 'Rail Builder should activate rail tool');
  assert.ok(openedWindows.includes('railBuilder'), 'Rail Builder should open railBuilder window');

  juncRes[0].run();
  assert.ok(toolCalls.includes('junctionInspector'), 'Junction Inspector should activate junctionInspector tool');

  undoRes[0].run();
  assert.equal(undoCount, 1);
  assert.equal(toasts[toasts.length - 1].kind, 'good');
  assert.ok(toasts[toasts.length - 1].msg.includes('Road (4 tiles)'));

  undoResult = { ok: false, error: 'Nothing to undo' };
  undoRes[0].run();
  assert.equal(undoCount, 2);
  assert.equal(toasts[toasts.length - 1].kind, 'warn');
  assert.equal(toasts[toasts.length - 1].msg, 'Nothing to undo');
}

console.log('uiStatusbarPalette.test.js: all assertions passed');

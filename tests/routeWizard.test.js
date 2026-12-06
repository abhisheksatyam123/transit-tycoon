/**
 * Node-runnable tests for Quick Route Wizard (js/ui/windows/routeWizard.js)
 * and its Command Palette integration.
 */
import assert from 'node:assert/strict';
import { flatGame, coalLine } from './helpers.js';
import {
  openRouteWizard,
  findNearestDepot,
  computeRouteSummary,
} from '../js/ui/windows/routeWizard.js';
import {
  collectCommandPaletteItems,
  filterCommandItems,
} from '../js/ui/commandPalette.js';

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
    disabled: false,
    hidden: false,
    style: {},
    dataset: {},
    parentNode: null,
    children,
    get firstChild() { return children[0] || null; },
    get options() { return children.filter((c) => c.tagName === 'OPTION'); },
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
      if (node.disabled) return;
      const fns = (listeners.click || []).slice();
      for (const fn of fns) fn({ target: node, preventDefault() {} });
    },
    dispatch(ev, extra = {}) {
      const fns = (listeners[ev] || []).slice();
      for (const fn of fns) fn({ target: node, preventDefault() {}, ...extra });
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

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  globalThis.Node = class MockNode {};
  globalThis.document = {
    createElement: (tag) => makeMockEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    body: makeMockEl('body'),
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

function makeMockApp(game) {
  const opened = [];
  const toasts = [];
  const tools = [];
  let lastWin = null;
  const app = {
    game,
    opened,
    toasts,
    tools,
    open(name, arg) { opened.push({ name, arg }); },
    toast(msg, kind) { toasts.push({ msg, kind }); },
    setTool(id) { tools.push(id); },
    exec(res) {
      if (!res || !res.ok) {
        toasts.push({ msg: (res && res.error) || 'Not possible', kind: 'error' });
        return false;
      }
      return true;
    },
    wm: {
      open(id, opts) {
        const body = makeMockEl('div');
        const win = {
          id,
          title: opts.title,
          width: opts.width,
          body,
          closed: false,
          close() { this.closed = true; },
          setTitle(t) { this.title = t; },
        };
        const refresh = opts.build(body, win);
        win.refresh = refresh;
        lastWin = win;
        return win;
      },
    },
    get lastWin() { return lastWin; },
  };
  return app;
}

// =========================================================================
// 1. Pure helpers: findNearestDepot & computeRouteSummary on a real flatGame
// =========================================================================
{
  const game = flatGame(101);
  assert.equal(game.buildRoad(10, 20, 40, 20).ok, true);
  assert.equal(game.buildRoadStop(12, 20, 'bus').ok, true);
  assert.equal(game.buildRoadStop(38, 20, 'bus').ok, true);
  assert.equal(game.buildDepot(15, 21, 'road', 1).ok, true);
  assert.equal(game.buildDepot(36, 21, 'road', 1).ok, true);

  const [stA, stB] = game.state.stations.slice(-2);
  const [depNearA, depNearB] = game.state.depots.slice(-2);

  // Nearest depot selects closest compatible depot to refStation
  assert.equal(findNearestDepot(game.state, 'road', stA)?.id, depNearA.id);
  assert.equal(findNearestDepot(game.state, 'road', stB)?.id, depNearB.id);
  assert.equal(findNearestDepot(game.state, 'bus', stA)?.id, depNearA.id);
  assert.equal(findNearestDepot(game.state, 'rail', stA), null);

  // Add waiting passengers to verify computeRouteSummary waiting & distance
  stA.cargo = { PASS: [{ amount: 24, origin: stA.id }] };
  stB.cargo = { PASS: [{ amount: 18, origin: stB.id }] };

  const summary = computeRouteSummary(game.state, [stA.id, stB.id]);
  assert.equal(summary.stopCount, 2);
  assert.equal(summary.uniqueStopCount, 2);
  assert.equal(summary.legDistance, 26);
  assert.equal(summary.roundTripDistance, 52);
  assert.equal(summary.totalWaiting, 42);
  assert.equal(summary.estimatedDemand, 42);
  assert.equal(summary.cargoBreakdown.PASS, 42);
}

// =========================================================================
// 2. End-to-end Road Route Wizard: buy, assign 2 stops, start vehicle
// =========================================================================
withMockDom(() => {
  const game = flatGame(202);
  assert.equal(game.buildRoad(10, 20, 32, 20).ok, true);
  assert.equal(game.buildRoadStop(12, 20, 'bus').ok, true);
  assert.equal(game.buildRoadStop(30, 20, 'bus').ok, true);
  assert.equal(game.buildDepot(20, 21, 'road', 1).ok, true);

  const [stA, stB] = game.state.stations.slice(-2);
  const app = makeMockApp(game);
  const win = openRouteWizard(app);

  assert.equal(win.id, 'routeWizard');
  assert.equal(win.title, 'Quick Route Wizard');
  assert.equal(win.width, 380);

  const launchBtn = findByAttr(win.body, 'data-rw', 'launch');
  assert.ok(launchBtn, 'Launch button should exist');
  assert.equal(launchBtn.disabled, true, 'Launch button should be disabled with <2 stops');

  // Add both stops
  const addA = findByAttr(win.body, 'data-rw-add', String(stA.id));
  const addB = findByAttr(win.body, 'data-rw-add', String(stB.id));
  assert.ok(addA && addB, 'Add buttons for both stations should exist');
  addA.click();
  addB.click();

  assert.equal(launchBtn.disabled, false, 'Launch button should be enabled once 2 stops & depot exist');

  const prevVehicleCount = game.state.vehicles.length;
  launchBtn.click();

  assert.equal(game.state.vehicles.length, prevVehicleCount + 1, 'Launching should buy 1 vehicle');
  const v = game.state.vehicles[game.state.vehicles.length - 1];
  assert.deepEqual(
    v.orders.map((o) => o.stationId),
    [stA.id, stB.id],
    'Vehicle should have both stops assigned in sequence',
  );
  assert.notEqual(v.state, 'depot', 'Vehicle should be started immediately');
  assert.notEqual(v.state, 'stopped', 'Vehicle should not remain stopped');

  const lastToast = app.toasts[app.toasts.length - 1];
  assert.ok(lastToast && lastToast.kind === 'good', 'Success toast should be shown');
  assert.match(lastToast.msg, /^Launched .+ on 2-stop route!$/);

  // Inspect button opens vehicle detail window
  const inspectBtn = findByAttr(win.body, 'data-rw', 'inspect-launched');
  assert.ok(inspectBtn, 'Inspect button should appear after launch');
  inspectBtn.click();
  assert.deepEqual(app.opened[app.opened.length - 1], { name: 'vehicle', arg: v.id });
});

// =========================================================================
// 3. End-to-end Rail Route Wizard on coalLine (2 rail stations + 1 rail depot)
// =========================================================================
withMockDom(() => {
  const game = flatGame(303);
  const { a, b } = coalLine(game);
  const app = makeMockApp(game);
  const win = openRouteWizard(app);

  // Switch to rail mode (also auto-selected when only rail stations exist)
  const railModeBtn = findByAttr(win.body, 'data-rw-mode', 'rail');
  assert.ok(railModeBtn);
  railModeBtn.click();

  const addA = findByAttr(win.body, 'data-rw-add', String(a.id));
  const addB = findByAttr(win.body, 'data-rw-add', String(b.id));
  assert.ok(addA && addB, 'Rail stations should be listed');
  addA.click();
  addB.click();

  const launchBtn = findByAttr(win.body, 'data-rw', 'launch');
  assert.equal(launchBtn.disabled, false);
  launchBtn.click();

  const train = game.state.vehicles[game.state.vehicles.length - 1];
  assert.ok(train && train.kind === 'train', 'Should buy a train');
  assert.deepEqual(train.orders.map((o) => o.stationId), [a.id, b.id]);
  assert.notEqual(train.state, 'depot');
  assert.notEqual(train.state, 'stopped');
});

// =========================================================================
// 4. Empty-state quick build buttons (no stations, no depots)
// =========================================================================
withMockDom(() => {
  const game = flatGame(404);
  const app = makeMockApp(game);
  const win = openRouteWizard(app);

  const buildBusBtn = findByAttr(win.body, 'data-rw-build', 'busStop');
  const buildRoadDepotBtn = findByAttr(win.body, 'data-rw-build', 'roadDepot');
  assert.ok(buildBusBtn, 'Empty state should offer + Build Bus Stop');
  assert.ok(buildRoadDepotBtn, 'Empty state should offer + Build Road Depot');

  buildBusBtn.click();
  buildRoadDepotBtn.click();
  assert.deepEqual(app.tools, ['busStop', 'roadDepot']);

  // Switch to rail mode -> offers rail station & rail depot tools
  findByAttr(win.body, 'data-rw-mode', 'rail').click();
  const buildStationBtn = findByAttr(win.body, 'data-rw-build', 'station');
  const buildRailDepotBtn = findByAttr(win.body, 'data-rw-build', 'railDepot');
  assert.ok(buildStationBtn, 'Rail empty state should offer + Build Rail Station');
  assert.ok(buildRailDepotBtn, 'Rail empty state should offer + Build Rail Depot');
  buildStationBtn.click();
  buildRailDepotBtn.click();
  assert.deepEqual(app.tools, ['busStop', 'roadDepot', 'station', 'railDepot']);
});

// =========================================================================
// 5. Command Palette integration & intuitive aliases
// =========================================================================
{
  const opened = [];
  const app = {
    open(id) { opened.push(id); },
    game: { state: { towns: [], stations: [] } },
  };
  const items = collectCommandPaletteItems(app);
  const aliases = ['route', 'line', 'bus line', 'train line', 'orders', 'launch', 'wizard'];
  for (const q of aliases) {
    const res = filterCommandItems(items, q);
    assert.ok(
      res.some((it) => it.id === 'tool:routeWizard'),
      `Command palette query "${q}" should match Quick Route Wizard`,
    );
  }
  const exact = filterCommandItems(items, 'Quick Route Wizard')[0];
  assert.equal(exact?.id, 'tool:routeWizard');
  exact.run();
  assert.deepEqual(opened, ['routeWizard']);
}

console.log('routeWizard.test.js: all assertions passed');

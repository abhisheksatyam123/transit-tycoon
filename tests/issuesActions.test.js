/**
 * Node-runnable tests for City Issues 1-click repair actions (js/ui/windows/issues.js).
 */
import assert from 'node:assert/strict';
import { getIssueAction, openIssues, issueListSignature } from '../js/ui/windows/issues.js';
import { scanIssues } from '../js/ui/diagCache.js';

function makeMockApp(state = null) {
  const calls = {
    centered: [],
    tools: [],
    opened: [],
    started: [],
    toggled: [],
    toasts: [],
  };
  const app = {
    tool: null,
    renderer: { overlay: { selection: null } },
    game: {
      state: state || { vehicles: [], stations: [], depots: [], towns: [], company: { money: 1000 } },
      startVehicle(id) {
        calls.started.push(id);
        return { ok: true, cost: 0 };
      },
    },
    centerOn(x, y) { calls.centered.push([x, y]); },
    setTool(id) {
      calls.tools.push(id);
      this.tool = id ? { id } : null;
    },
    open(name, arg) { calls.opened.push([name, arg]); },
    exec(res) { return !!(res && res.ok); },
    toast(msg, kind) { calls.toasts.push([msg, kind]); },
    findVehicle(id) { return this.game.state.vehicles.find((v) => v.id === id) || null; },
  };
  return { app, calls };
}

// =========================================================================
// 1. getIssueAction coverage across all issue categories
// =========================================================================

// 1a. Stopped vehicle (via vehicle state === 'stopped' and via 'depot')
{
  const state = {
    vehicles: [
      { id: 10, name: 'Bus 10', state: 'stopped' },
      { id: 11, name: 'Train 11', state: 'depot' },
      { id: 12, name: 'Truck 12', state: 'running' },
    ],
  };

  const actStopped = getIssueAction({ id: 'vehicle-stopped:10', category: 'vehicle', message: 'vehicle 10 (Bus 10) is stopped', vehicleId: 10, x: 4, y: 7 }, state);
  assert.ok(actStopped, 'stopped vehicle should have an action');
  assert.equal(actStopped.label, 'Start Vehicle');
  const { app, calls } = makeMockApp(state);
  actStopped.run(app);
  assert.deepEqual(calls.centered, [[4, 7]]);
  assert.deepEqual(calls.started, [10]);
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0][1], 'good');

  // In-depot vehicle with toggleVehicle fallback
  const actDepot = getIssueAction({ id: 'vehicle-idle:11', category: 'vehicle', message: 'vehicle 11 waiting', vehicleId: 11 }, state);
  assert.ok(actDepot, 'in-depot vehicle should have Start Vehicle action');
  assert.equal(actDepot.label, 'Start Vehicle');
  const toggleCalls = [];
  const toggleToasts = [];
  actDepot.run({
    game: { state, toggleVehicle(id) { toggleCalls.push(id); return { ok: true }; } },
    toast(msg, kind) { toggleToasts.push([msg, kind]); },
  });
  assert.deepEqual(toggleCalls, [11]);
  assert.equal(toggleToasts.length, 1);

  // Stuck/idle message even when state is omitted
  const actStuck = getIssueAction({ id: 'vehicle-stuck:12', category: 'vehicle', message: 'vehicle 12 is stuck in traffic', vehicleId: 12 });
  assert.ok(actStuck);
  assert.equal(actStuck.label, 'Start Vehicle');
}

// 1b. Missing orders / route issue takes precedence over stopped state
{
  const state = { vehicles: [{ id: 2, name: 'Bus 2', state: 'stopped', orders: [] }] };
  const actNoOrders = getIssueAction({
    id: 'vehicle-no-orders:2',
    severity: 'warn',
    category: 'vehicle',
    message: 'vehicle 2 (Bus 2) is stopped with no orders',
    vehicleId: 2,
  }, state);
  assert.ok(actNoOrders);
  assert.equal(actNoOrders.label, 'Open Orders');
  const { app, calls } = makeMockApp(state);
  actNoOrders.run(app);
  assert.deepEqual(calls.opened, [['orders', 2]]);
  assert.deepEqual(calls.started, []);

  // Order acceptance issue also opens orders
  const actAcceptor = getIssueAction({
    id: 'vehicle-no-acceptor:2:coal',
    severity: 'warn',
    category: 'vehicle',
    message: 'Bus 2 carries coal but no stop accepts it',
    vehicleId: 2,
  }, state);
  assert.ok(actAcceptor);
  assert.equal(actAcceptor.label, 'Open Orders');
}

// 1c. Electrification / catenary issue
{
  const actElec = getIssueAction({
    id: 'rail-no-elec:12,8',
    severity: 'warn',
    category: 'network',
    message: 'Electric train missing catenary at 12,8',
    x: 12,
    y: 8,
  });
  assert.ok(actElec);
  assert.equal(actElec.label, 'Electrify Tool');
  const { app, calls } = makeMockApp();
  actElec.run(app);
  assert.deepEqual(calls.centered, [[12, 8]]);
  assert.deepEqual(calls.tools, ['electrify']);
  assert.deepEqual(app.renderer.overlay.selection, [{ x: 12, y: 8 }]);
}

// 1d. Signal / deadlock / rail block issue
{
  const actSig = getIssueAction({
    id: 'rail-deadlock:9,14',
    severity: 'error',
    category: 'network',
    message: 'Train deadlock in rail block near 9,14',
    x: 9,
    y: 14,
  });
  assert.ok(actSig);
  assert.equal(actSig.label, 'Signal Tool');
  const { app, calls } = makeMockApp();
  actSig.run(app);
  assert.deepEqual(calls.centered, [[9, 14]]);
  assert.deepEqual(calls.tools, ['signal']);
}

// 1e. Disconnected / isolated road, rail, and bridge issues
{
  const actRoad = getIssueAction({
    id: 'road-half-link:5,6',
    severity: 'warn',
    category: 'network',
    message: 'road at 5,6 links E to 6,6 which has no matching bit',
    x: 5,
    y: 6,
  });
  assert.ok(actRoad);
  assert.equal(actRoad.label, 'Road Tool');
  const { app: appRoad, calls: callsRoad } = makeMockApp();
  actRoad.run(appRoad);
  assert.deepEqual(callsRoad.centered, [[5, 6]]);
  assert.deepEqual(callsRoad.tools, ['road']);

  const actTownUnlinked = getIssueAction({
    id: 'town-unlinked:3',
    severity: 'info',
    category: 'town',
    message: 'Northbrook has no road connection to nearest town Southwick',
    x: 20,
    y: 25,
    townId: 3,
  });
  assert.ok(actTownUnlinked);
  assert.equal(actTownUnlinked.label, 'Road Tool');

  const actBridge = getIssueAction({
    id: 'bridge-isolated:11,4',
    severity: 'warn',
    category: 'network',
    message: 'Disconnected bridge approach at 11,4',
    x: 11,
    y: 4,
  });
  assert.ok(actBridge);
  assert.equal(actBridge.label, 'Road Tool');

  const actRail = getIssueAction({
    id: 'rail-half-link:15,3',
    severity: 'warn',
    category: 'network',
    message: 'rail at 15,3 links N to 15,2 which has no matching bit',
    x: 15,
    y: 3,
  });
  assert.ok(actRail);
  assert.equal(actRail.label, 'Rail Tool');
  const { app: appRail, calls: callsRail } = makeMockApp();
  actRail.run(appRail);
  assert.deepEqual(callsRail.centered, [[15, 3]]);
  assert.deepEqual(callsRail.tools, ['rail']);
}

// 1f. Station issue
{
  const actStation = getIssueAction({
    id: 'station-waiting:7:passengers',
    severity: 'warn',
    category: 'station',
    message: 'station 7 (Central) has 1450 passengers waiting',
    stationId: 7,
    x: 18,
    y: 9,
  });
  assert.ok(actStation);
  assert.equal(actStation.label, 'Inspect Station');
  const { app, calls } = makeMockApp();
  actStation.run(app);
  assert.deepEqual(calls.centered, [[18, 9]]);
  assert.deepEqual(calls.opened, [['station', 7]]);
}

// 1g. Finance issue
{
  const actFin = getIssueAction({
    id: 'finance-negative-money',
    severity: 'warn',
    category: 'finance',
    message: 'company money is negative (-4500)',
  });
  assert.ok(actFin);
  assert.equal(actFin.label, 'Finances');
  const { app, calls } = makeMockApp();
  actFin.run(app);
  assert.deepEqual(calls.opened, [['finances', undefined]]);
}

// 1h. Focus-only / invariant issues return null
{
  assert.equal(getIssueAction({ id: 'invariant-dup-id:5', severity: 'error', category: 'invariant', message: 'id 5 used by both station and vehicle', stationId: 5 }), null);
  assert.equal(getIssueAction({ id: 'vehicle-old:4', severity: 'info', category: 'vehicle', message: 'vehicle 4 (Old Bus) is past max age', vehicleId: 4 }), null);
  assert.equal(getIssueAction(null), null);
}

// =========================================================================
// 2. issueListSignature backward compatibility
// =========================================================================
{
  const sum = { error: 0, warn: 1, info: 0 };
  const a = issueListSignature([{ id: 'x', severity: 'warn', message: 'A' }], sum, null, null, false);
  const b = issueListSignature([{ id: 'x', severity: 'warn', message: 'B' }], sum, null, null, false);
  assert.notEqual(a, b);
  assert.equal(issueListSignature([{ id: 'x', severity: 'warn', message: 'A' }], sum, null, null, false), a);
}

// =========================================================================
// 3. Rendered openIssues DOM interaction & stopPropagation verification
// =========================================================================
function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: tag.toUpperCase(),
    className: '',
    title: '',
    textContent: '',
    style: {},
    dataset: {},
    parentNode: null,
    children,
    get firstChild() { return children[0] || null; },
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      contains(c) { return classes.has(c) || String(node.className).split(/\s+/).includes(c); },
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
    dispatchClick() {
      let stopped = false;
      const ev = {
        target: node,
        stopPropagation() { stopped = true; },
        preventDefault() {},
      };
      let cur = node;
      while (cur) {
        const fns = cur._listeners?.click ? cur._listeners.click.slice() : [];
        for (const fn of fns) fn(ev);
        if (stopped) break;
        cur = cur.parentNode;
      }
      return { stopped };
    },
    _listeners: listeners,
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

function findAllByClass(root, cls, out = []) {
  const cn = String(root.className || '').split(/\s+/);
  if (cn.includes(cls) || root.classList?.contains?.(cls)) out.push(root);
  for (const ch of root.children || []) findAllByClass(ch, cls, out);
  return out;
}

{
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  globalThis.Node = class MockNode {};
  globalThis.document = {
    createElement: (tag) => makeMockEl(tag),
    createTextNode: (t) => Object.assign(new globalThis.Node(), { nodeType: 3, textContent: String(t) }),
  };

  try {
    // Build a minimal real state that triggers real diagnostics:
    // - vehicle-no-orders:1 (vehicle)
    // - station-waiting:1:passengers (station)
    // - finance-negative-money (finance)
    // - rail-half-link:1,1 (network)
    const W = 4, H = 4;
    const tiles = Array.from({ length: W * H }, () => ({ road: 0, rail: 0, height: 0, building: null }));
    tiles[1 * W + 1].rail = 2; // E bit with no matching W bit at (2,1) -> rail-half-link
    tiles[0 * W + 0].building = { type: 'station', stationId: 1 };

    const game = {
      state: {
        date: { year: 1990, month: 1 },
        company: { money: -500, negativeMonths: 1 },
        map: { width: W, height: H, tiles },
        towns: [],
        depots: [],
        stations: [
          { id: 1, name: 'Central', x: 0, y: 0, tiles: [{ x: 0, y: 0 }], cargo: { passengers: [{ amount: 1500 }] }, rating: { passengers: 60 } },
        ],
        vehicles: [
          { id: 1, name: 'Bus 1', state: 'stopped', speed: 0, progress: 0, tx: 0, ty: 0, orders: [], profitLastYear: 0 },
        ],
      },
    };

    // Prime the lazy diagnostics loader in diagCache and wait until the async import settles
    scanIssues(game);
    let seeded = scanIssues(game, true);
    for (let attempt = 0; attempt < 100 && seeded.available && !seeded.issues; attempt++) {
      await new Promise((r) => setTimeout(r, 20));
      seeded = scanIssues(game, true);
    }
    assert.ok(seeded.available && seeded.issues && seeded.issues.length >= 4, 'expected real diagnostic issues');

    const { app, calls } = makeMockApp(game.state);
    app.game = game;

    const body = makeMockEl('div');
    let refreshFn = null;
    app.wm = {
      open(id, opts) {
        assert.equal(id, 'issues');
        refreshFn = opts.build(body);
        refreshFn();
        return { id, body, refresh: refreshFn };
      },
    };

    openIssues(app);

    const rows = findAllByClass(body, 'issue-row');
    assert.ok(rows.length >= 4, `expected at least 4 rendered issue rows, got ${rows.length}`);

    const fixBtns = findAllByClass(body, 'issue-fix-btn');
    assert.ok(fixBtns.length >= 4, `expected action buttons on actionable rows, got ${fixBtns.length}`);

    // Click the "Open Orders" button for vehicle-no-orders:1 and ensure row click does NOT fire ('vehicle' must not open)
    const ordersBtn = fixBtns.find((b) => b.textContent === 'Open Orders');
    assert.ok(ordersBtn, 'expected Open Orders button');
    const resOrders = ordersBtn.dispatchClick();
    assert.equal(resOrders.stopped, true, 'clicking action button must call stopPropagation()');
    assert.deepEqual(calls.opened, [['orders', 1]], 'action button should open orders without firing row focusIssue');

    // Click the "Rail Tool" button for rail-half-link:1,1
    calls.centered.length = 0;
    calls.tools.length = 0;
    const railBtn = fixBtns.find((b) => b.textContent === 'Rail Tool');
    assert.ok(railBtn, 'expected Rail Tool button');
    const resRail = railBtn.dispatchClick();
    assert.equal(resRail.stopped, true);
    assert.deepEqual(calls.centered, [[1, 1]]);
    assert.deepEqual(calls.tools, ['rail']);

    // Click the "Finances" button for finance-negative-money
    calls.opened.length = 0;
    const finBtn = fixBtns.find((b) => b.textContent === 'Finances');
    assert.ok(finBtn, 'expected Finances button');
    finBtn.dispatchClick();
    assert.deepEqual(calls.opened, [['finances', undefined]]);

    // Clicking the station row itself (not the button) should still focus the tile & open station
    calls.centered.length = 0;
    calls.opened.length = 0;
    const stationRow = rows.find((r) => findAllByClass(r, 'issue-fix-btn').some((b) => b.textContent === 'Inspect Station'));
    assert.ok(stationRow, 'expected station issue row');
    stationRow.dispatchClick();
    assert.deepEqual(calls.centered, [[0, 0]]);
    assert.deepEqual(calls.opened, [['station', 1]]);
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

console.log('issuesActions.test.js: ALL PASSED');

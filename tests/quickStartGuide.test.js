/**
 * Tests for the Interactive Quick-Start Onboarding Checklist (js/ui/quickStartGuide.js).
 * The checklist steps are auto-detected from game state; only the optional Ctrl+K step is manual.
 */
import { describe, test, expect } from 'bun:test';
import {
  QUICK_START_STORAGE_KEY,
  QUICK_START_STEPS,
  createQuickStartGuide,
  detectCompletedSteps,
} from '../js/ui/quickStartGuide.js';

function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const dataset = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    style: {},
    dataset,
    parentNode: null,
    children,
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
  Object.defineProperty(node, 'firstChild', { get() { return children[0] || null; } });
  return node;
}

function makeMockStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
  };
}

function findAll(root, predicate, acc = []) {
  if (!root || typeof root !== 'object') return acc;
  if (predicate(root)) acc.push(root);
  if (Array.isArray(root.children)) {
    for (const ch of root.children) findAll(ch, predicate, acc);
  }
  return acc;
}

function byClass(root, cls) {
  return findAll(root, (n) => typeof n.className === 'string' && n.className.split(/\s+/).includes(cls));
}

function withMockEnv(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  const prevStorage = globalThis.localStorage;
  class MockNode {}
  globalThis.Node = MockNode;
  globalThis.document = {
    createElement: (tag) => makeMockEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    getElementById: () => null,
  };
  globalThis.localStorage = makeMockStorage();
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
    globalThis.localStorage = prevStorage;
  }
}

/** A minimal but realistic game state: no player entities, no revenue yet. */
function makeState() {
  return {
    map: { width: 3, height: 1, tiles: [{}, {}, {}] },
    stations: [],
    depots: [],
    vehicles: [],
    company: { ledger: { current: { income: 0, expenses: 0 }, history: [] } },
  };
}

function makeMockApp(state = makeState()) {
  const calls = { tools: [], opened: [], paletteOpened: 0, toasts: [] };
  const app = {
    calls,
    game: { state },
    setTool(id) { calls.tools.push(id); },
    open(name, arg) { calls.opened.push({ name, arg }); },
    commandPalette: {
      open() { calls.paletteOpened++; },
    },
    toast(msg, tone) { calls.toasts.push({ msg, tone }); },
  };
  return app;
}

const ids = QUICK_START_STEPS.map((s) => s.id);

describe('Quick-Start Onboarding Checklist', () => {
  test('exports storage key and a well-defined beginner flow with labels and hints', () => {
    expect(QUICK_START_STORAGE_KEY).toBe('tt.quickStart.v1');
    expect(QUICK_START_STEPS).toHaveLength(8);
    expect(ids).toEqual([
      'build_track',
      'build_station',
      'build_depot',
      'buy_vehicle',
      'set_orders',
      'first_income',
      'build_civic',
      'open_palette',
    ]);
    for (const step of QUICK_START_STEPS) {
      expect(typeof step.label).toBe('string');
      expect(step.label.length).toBeGreaterThan(3);
      expect(typeof step.hint).toBe('string');
      expect(step.hint.length).toBeGreaterThan(10);
      expect(typeof step.action).toBe('function');
    }
  });

  test('detectCompletedSteps reads the correct game-state fields', () => {
    const state = makeState();
    expect(detectCompletedSteps({ state })).toEqual([]);

    // Town roads are not the player's; player-owned road/rail tiles are.
    state.map.tiles[0] = { road: 1, owner: 'town' };
    expect(detectCompletedSteps({ state })).toEqual([]);
    state.map.tiles[1] = { rail: 4, owner: 'company' };
    expect(detectCompletedSteps({ state })).toContain('build_track');

    // Stations: player-owned, waypoints do not count.
    state.stations.push({ id: 1, tiles: [{ kind: 'waypoint' }] });
    expect(detectCompletedSteps({ state })).not.toContain('build_station');
    state.stations.push({ id: 2, tiles: [{ kind: 'bus' }] });
    expect(detectCompletedSteps({ state })).toContain('build_station');

    // Depots (ownerId absent = player; rival-owned excluded).
    state.depots.push({ id: 3, kind: 'road', ownerId: 9 });
    expect(detectCompletedSteps({ state })).not.toContain('build_depot');
    state.depots.push({ id: 4, kind: 'road' });
    expect(detectCompletedSteps({ state })).toContain('build_depot');

    // Vehicles: player-owned only.
    state.vehicles.push({ id: 5, ownerId: 9, orders: [] });
    expect(detectCompletedSteps({ state })).not.toContain('buy_vehicle');
    state.vehicles.push({ id: 6, orders: [] });
    expect(detectCompletedSteps({ state })).toContain('buy_vehicle');
    expect(detectCompletedSteps({ state })).not.toContain('set_orders');

    // Two or more orders = on a line.
    state.vehicles[1].orders = [{ stationId: 2 }, { stationId: 8 }];
    expect(detectCompletedSteps({ state })).toContain('set_orders');

    // Income: current ledger or any closed month.
    expect(detectCompletedSteps({ state })).not.toContain('first_income');
    state.company.ledger.current.income = 120;
    expect(detectCompletedSteps({ state })).toContain('first_income');
    state.company.ledger.current.income = 0;
    state.company.ledger.history.push({ income: 40, expenses: 10 });
    expect(detectCompletedSteps({ state })).toContain('first_income');

    // Civic buildings: scenario-seeded free buildings (cost 0) and non-civic buildings do not count; player-placed civic does.
    state.cityBuildings = [
      { id: 7, buildingId: 'clinic', category: 'civic', cost: 0 },
      { id: 8, buildingId: 'cottage', category: 'residential', cost: 1200 },
    ];
    expect(detectCompletedSteps({ state })).not.toContain('build_civic');
    state.cityBuildings.push({ id: 9, buildingId: 'clinic', category: 'civic', cost: 8500 });
    expect(detectCompletedSteps({ state })).toContain('build_civic');

    // The manual palette step is never auto-detected.
    expect(detectCompletedSteps({ state })).not.toContain('open_palette');
  });

  test('clicking a step runs its action; only the manual palette step self-completes', () => {
    withMockEnv(() => {
      const state = makeState();
      const app = makeMockApp(state);
      const guide = createQuickStartGuide(app, makeMockEl('main'));
      const buttons = findAll(guide.el, (n) => n.dataset && typeof n.dataset.stepId === 'string');
      expect(buttons).toHaveLength(8);

      // Build steps select the matching tool but do NOT claim completion.
      buttons[0].click();
      expect(app.calls.tools).toContain('road');
      expect(guide.getProgress().count).toBe(0);

      buttons[1].click();
      expect(app.calls.tools).toContain('station');
      buttons[2].click();
      expect(app.calls.tools).toContain('roadDepot');

      // A newly built depot is auto-detected without clicking the card.
      state.depots.push({ id: 4, kind: 'road' });
      guide.refresh(true);
      expect(guide.getProgress().completed).toContain('build_depot');

      // Buy vehicle opens the first player depot.
      buttons[3].click();
      expect(app.calls.opened).toContainEqual({ name: 'depot', arg: 4 });

      // Orders opens the Vehicles list when no vehicle exists yet.
      buttons[4].click();
      expect(app.calls.opened).toContainEqual({ name: 'vehicles', arg: undefined });

      // First income opens Finances.
      buttons[5].click();
      expect(app.calls.opened).toContainEqual({ name: 'finances', arg: undefined });

      // Civic step opens Construction Hub on City & Civic filtered to civic, without self-completing.
      buttons[6].click();
      expect(app.calls.opened).toContainEqual({ name: 'construction', arg: { tab: 'city', bldgCat: 'civic' } });
      expect(guide.getProgress().completed).not.toContain('build_civic');

      // Palette opens and is the one manual step.
      buttons[7].click();
      expect(app.calls.paletteOpened).toBe(1);
      expect(guide.getProgress().completed).toContain('open_palette');
      expect(guide.getProgress().count).toBe(2);
    });
  });

  test('refresh() auto-completes steps from live game state and persists them', () => {
    withMockEnv(() => {
      const state = makeState();
      const app = makeMockApp(state);
      const guide = createQuickStartGuide(app, makeMockEl('main'));

      expect(guide.getProgress()).toMatchObject({ count: 0, total: 8, percent: 0 });

      state.map.tiles[0] = { road: 2, owner: 'company' };
      guide.refresh(true);
      expect(guide.getProgress().completed).toContain('build_track');
      expect(guide.getProgress().count).toBe(1);

      state.stations.push({ id: 1, tiles: [{ kind: 'bus' }] });
      state.depots.push({ id: 2, kind: 'road' });
      state.vehicles.push({ id: 3, orders: [{ stationId: 1 }, { stationId: 4 }] });
      state.company.ledger.current.income = 55;
      state.cityBuildings = [{ id: 4, buildingId: 'clinic', category: 'civic', cost: 8500 }];
      guide.refresh(true);

      expect(new Set(guide.getProgress().completed)).toEqual(new Set([
        'build_track', 'build_station', 'build_depot', 'buy_vehicle', 'set_orders', 'first_income', 'build_civic',
      ]));
      expect(guide.getProgress().count).toBe(7);
      expect(guide.getProgress().percent).toBe(88);

      const saved = JSON.parse(globalThis.localStorage.getItem(QUICK_START_STORAGE_KEY));
      expect(saved.completed).toContain('first_income');
      expect(saved.completed).toContain('build_civic');
      expect(saved.dismissed).toBe(false);

      // Polling is throttled unless forced (same state + no force = no work/no throw).
      guide.refresh();
      expect(guide.getProgress().count).toBe(7);
    });
  });

  test('markStep persists, ignores unknown IDs, and restores on re-mount', () => {
    withMockEnv(() => {
      const app = makeMockApp();
      const guide = createQuickStartGuide(app, makeMockEl('main'));

      expect(guide.markStep('nonexistent_step')).toBe(false);
      expect(guide.getProgress().count).toBe(0);

      expect(guide.markStep('build_depot')).toBe(true);
      expect(guide.markStep('build_depot')).toBe(true);
      expect(guide.getProgress().completed).toEqual(['build_depot']);

      const saved = JSON.parse(globalThis.localStorage.getItem(QUICK_START_STORAGE_KEY));
      expect(saved).toEqual({ completed: ['build_depot'], dismissed: false });

      const restored = createQuickStartGuide(app, makeMockEl('main'));
      expect(restored.getProgress().completed).toEqual(['build_depot']);
      expect(restored.getProgress().count).toBe(1);
    });
  });

  test('starts collapsed on phone-width screens (matchMedia) and expands on tap', () => {
    withMockEnv(() => {
      const prev = globalThis.matchMedia;
      globalThis.matchMedia = (q) => ({ matches: /max-width:\s*640px/.test(String(q)), addEventListener() {}, removeEventListener() {} });
      try {
        const guide = createQuickStartGuide(makeMockApp(), makeMockEl('main'));
        const bodyEl = byClass(guide.el, 'qs-body')[0];
        expect(guide.getProgress().collapsed).toBe(true);
        expect(guide.el.classList.contains('is-collapsed')).toBe(true);
        expect(bodyEl.style.display).toBe('none');
        byClass(guide.el, 'qs-toggle')[0].click();
        expect(guide.getProgress().collapsed).toBe(false);
        expect(bodyEl.style.display).toBe('');
      } finally {
        if (prev === undefined) delete globalThis.matchMedia;
        else globalThis.matchMedia = prev;
      }
    });
  });

  test('collapse toggle hides and expands checklist body', () => {
    withMockEnv(() => {
      const host = makeMockEl('main');
      const guide = createQuickStartGuide(makeMockApp(), host);
      const toggleBtn = byClass(guide.el, 'qs-toggle')[0];
      const bodyEl = byClass(guide.el, 'qs-body')[0];

      expect(bodyEl.style.display).toBe('');
      expect(guide.getProgress().collapsed).toBe(false);

      toggleBtn.click();
      expect(bodyEl.style.display).toBe('none');
      expect(guide.el.classList.contains('is-collapsed')).toBe(true);

      toggleBtn.click();
      expect(bodyEl.style.display).toBe('');
      expect(guide.el.classList.contains('is-collapsed')).toBe(false);
    });
  });

  test('auto-collapses with "Quick Start ✓" on 8/8, and dismiss/reset still work', () => {
    withMockEnv(() => {
      const host = makeMockEl('main');
      const guide = createQuickStartGuide(makeMockApp(), host);
      const toggleBtn = byClass(guide.el, 'qs-toggle')[0];
      const bodyEl = byClass(guide.el, 'qs-body')[0];
      const badgeEl = byClass(guide.el, 'qs-badge')[0];
      const titleEl = byClass(guide.el, 'qs-title')[0];

      for (const step of QUICK_START_STEPS.slice(0, 7)) guide.markStep(step.id);
      expect(guide.getProgress().collapsed).toBe(false);
      expect(badgeEl.textContent).toBe('7 / 8');

      guide.markStep(QUICK_START_STEPS[7].id);
      expect(guide.getProgress()).toMatchObject({ count: 8, total: 8, percent: 100, collapsed: true });
      expect(bodyEl.style.display).toBe('none');
      expect(guide.el.classList.contains('is-complete')).toBe(true);
      expect(badgeEl.textContent).toBe('Quick Start ✓');
      expect(titleEl.style.display).toBe('none');

      toggleBtn.click();
      expect(guide.getProgress().collapsed).toBe(false);

      guide.dismiss();
      expect(guide.getProgress().dismissed).toBe(true);
      expect(guide.el.style.display).toBe('none');

      guide.reset();
      expect(guide.getProgress()).toMatchObject({ count: 0, dismissed: false, collapsed: false });
      expect(bodyEl.style.display).toBe('');
      expect(badgeEl.textContent).toBe('0 / 8');
      expect(titleEl.style.display).toBe('');
    });
  });

  test('renders a .qs-hint under every .qs-label', () => {
    withMockEnv(() => {
      const guide = createQuickStartGuide(makeMockApp(), makeMockEl('main'));
      const hints = byClass(guide.el, 'qs-hint');
      expect(hints).toHaveLength(8);
      for (const hint of hints) expect(hint.textContent.length).toBeGreaterThan(10);
      const textEls = byClass(guide.el, 'qs-text');
      expect(textEls).toHaveLength(8);
    });
  });

  test('handles corrupt or throwing localStorage safely and destroy cleans up DOM', () => {
    withMockEnv(() => {
      globalThis.localStorage = {
        getItem() { throw new Error('storage blocked'); },
        setItem() { throw new Error('quota exceeded'); },
      };
      const host = makeMockEl('main');
      const guide = createQuickStartGuide(makeMockApp(), host);

      expect(host.children.length).toBe(1);
      expect(guide.getProgress().count).toBe(0);
      expect(guide.markStep('open_palette')).toBe(true);
      expect(guide.getProgress().count).toBe(1);

      guide.destroy();
      expect(host.children.length).toBe(0);
      expect(guide.el.parentNode).toBeNull();
    });
  });
});

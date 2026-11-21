/**
 * Tests for the Interactive Quick-Start Onboarding Checklist (js/ui/quickStartGuide.js).
 */
import { describe, test, expect } from 'bun:test';
import {
  QUICK_START_STORAGE_KEY,
  QUICK_START_STEPS,
  createQuickStartGuide,
} from '../js/ui/quickStartGuide.js';
import { createCommandPalette } from '../js/ui/commandPalette.js';
import { mountMinimapLensBar } from '../js/ui/minimapLenses.js';
import { openSupplyChainWindow } from '../js/ui/windows/supplyChain.js';
import { openCityAnalyticsWindow } from '../js/ui/windows/cityAnalytics.js';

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

function makeMockApp() {
  const calls = {
    paletteOpened: 0,
    openedWindows: [],
    autoSpaced: 0,
    toasts: [],
  };
  const app = {
    calls,
    commandPalette: {
      open() { calls.paletteOpened++; },
    },
    minimap: {
      lens: 'default',
      _key: 'cached-key',
    },
    openWindow(winId) {
      calls.openedWindows.push(winId);
    },
    toast(msg, tone) {
      calls.toasts.push({ msg, tone });
    },
    game: {
      autoSpaceAllBunchedLines() {
        calls.autoSpaced++;
        return { ok: true, linesSpaced: 2, vehiclesSpaced: 6 };
      },
    },
  };
  return app;
}

describe('Quick-Start Onboarding Checklist', () => {
  test('exports storage key and 5 interactive steps', () => {
    expect(QUICK_START_STORAGE_KEY).toBe('tt.quickStart.v1');
    expect(QUICK_START_STEPS).toHaveLength(5);
    expect(QUICK_START_STEPS.map((s) => s.id)).toEqual([
      'open_palette',
      'switch_lens',
      'open_supply',
      'open_analytics',
      'auto_space',
    ]);
  });

  test('clicking each of the 5 steps runs its action and increments progress', () => {
    withMockEnv(() => {
      const host = makeMockEl('main');
      const app = makeMockApp();
      const guide = createQuickStartGuide(app, host);

      expect(host.children.length).toBe(1);
      expect(guide.getProgress()).toMatchObject({
        count: 0,
        total: 5,
        percent: 0,
        dismissed: false,
      });

      const stepBtns = findAll(guide.el, (n) => n.dataset && typeof n.dataset.stepId === 'string');
      expect(stepBtns).toHaveLength(5);

      const badge = findAll(guide.el, (n) => typeof n.className === 'string' && n.className.includes('qs-badge'))[0];
      const fill = findAll(guide.el, (n) => typeof n.className === 'string' && n.className.includes('qs-progress-fill'))[0];
      expect(badge.textContent).toBe('0 / 5');
      expect(fill.style.width).toBe('0%');

      // Step 1: Open Command Palette
      stepBtns[0].click();
      expect(app.calls.paletteOpened).toBe(1);
      expect(guide.getProgress().count).toBe(1);
      expect(badge.textContent).toBe('1 / 5');
      expect(fill.style.width).toBe('20%');

      // Step 2: Switch Minimap Lens
      stepBtns[1].click();
      expect(app.minimap.lens).toBe('metro');
      expect(app.minimap._key).toBeNull();
      expect(guide.getProgress().count).toBe(2);
      expect(badge.textContent).toBe('2 / 5');

      // Step 3: Open Supply Chains & Tech Tree
      stepBtns[2].click();
      expect(app.calls.openedWindows).toContain('supplyChain');
      expect(guide.getProgress().count).toBe(3);

      // Step 4: Open City Analytics & Trend Charts
      stepBtns[3].click();
      expect(app.calls.openedWindows).toContain('cityAnalytics');
      expect(guide.getProgress().count).toBe(4);

      // Step 5: Auto-Space Bunched Transit Lines + toast
      stepBtns[4].click();
      expect(app.calls.autoSpaced).toBe(1);
      expect(app.calls.toasts.some((t) => t.msg.includes('Auto-spaced 2 lines (6 vehicles)'))).toBe(true);
      expect(guide.getProgress()).toMatchObject({
        count: 5,
        total: 5,
        percent: 100,
      });
      expect(badge.textContent).toBe('Quick Start ✓');
      expect(fill.style.width).toBe('100%');
      expect(guide.el.classList.contains('is-complete')).toBe(true);
    });
  });

  test('markStep updates state, persists to localStorage, and ignores unknown IDs', () => {
    withMockEnv(() => {
      const host = makeMockEl('main');
      const app = makeMockApp();
      const guide = createQuickStartGuide(app, host);

      expect(guide.markStep('nonexistent_step')).toBe(false);
      expect(guide.getProgress().count).toBe(0);

      expect(guide.markStep('open_supply')).toBe(true);
      expect(guide.markStep('open_supply')).toBe(true);
      expect(guide.getProgress().completed).toEqual(['open_supply']);

      const saved = JSON.parse(globalThis.localStorage.getItem(QUICK_START_STORAGE_KEY));
      expect(saved).toEqual({ completed: ['open_supply'], dismissed: false });

      // Re-mounting restores persisted progress
      const host2 = makeMockEl('main');
      const restored = createQuickStartGuide(app, host2);
      expect(restored.getProgress().completed).toEqual(['open_supply']);
      expect(restored.getProgress().count).toBe(1);
    });
  });

  test('collapse toggle hides and expands checklist body', () => {
    withMockEnv(() => {
      const host = makeMockEl('main');
      const guide = createQuickStartGuide(makeMockApp(), host);
      const toggleBtn = findAll(guide.el, (n) => typeof n.className === 'string' && n.className.includes('qs-toggle'))[0];
      const bodyEl = findAll(guide.el, (n) => typeof n.className === 'string' && n.className.includes('qs-body'))[0];

      expect(bodyEl.style.display).toBe('');
      expect(guide.getProgress().collapsed).toBe(false);

      toggleBtn.click();
      expect(bodyEl.style.display).toBe('none');
      expect(guide.el.classList.contains('is-collapsed')).toBe(true);
      expect(guide.getProgress().collapsed).toBe(true);

      toggleBtn.click();
      expect(bodyEl.style.display).toBe('');
      expect(guide.el.classList.contains('is-collapsed')).toBe(false);
      expect(guide.getProgress().collapsed).toBe(false);
    });
  });

  test('auto-collapses guide body with "Quick Start ✓" badge on 5/5 completion while allowing re-expand, dismiss, and reset', () => {
    withMockEnv(() => {
      const host = makeMockEl('main');
      const guide = createQuickStartGuide(makeMockApp(), host);
      const toggleBtn = findAll(guide.el, (n) => typeof n.className === 'string' && n.className.includes('qs-toggle'))[0];
      const bodyEl = findAll(guide.el, (n) => typeof n.className === 'string' && n.className.includes('qs-body'))[0];
      const badgeEl = findAll(guide.el, (n) => typeof n.className === 'string' && n.className.includes('qs-badge'))[0];
      const titleEl = findAll(guide.el, (n) => typeof n.className === 'string' && n.className.includes('qs-title') && !n.className.includes('qs-title-row'))[0];

      // First 4 steps keep the checklist body expanded
      for (const step of QUICK_START_STEPS.slice(0, 4)) {
        guide.markStep(step.id);
      }
      expect(guide.getProgress().collapsed).toBe(false);
      expect(bodyEl.style.display).toBe('');
      expect(badgeEl.textContent).toBe('4 / 5');
      expect(titleEl.style.display).toBe('');

      // Completing the 5th step auto-collapses the body and shows the "Quick Start ✓" badge
      guide.markStep(QUICK_START_STEPS[4].id);
      expect(guide.getProgress()).toMatchObject({ count: 5, total: 5, percent: 100, collapsed: true });
      expect(bodyEl.style.display).toBe('none');
      expect(guide.el.classList.contains('is-collapsed')).toBe(true);
      expect(guide.el.classList.contains('is-complete')).toBe(true);
      expect(badgeEl.textContent).toBe('Quick Start ✓');
      expect(titleEl.style.display).toBe('none');
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');

      // Re-expanding, dismissing, and resetting still work cleanly
      toggleBtn.click();
      expect(guide.getProgress().collapsed).toBe(false);
      expect(bodyEl.style.display).toBe('');

      guide.dismiss();
      expect(guide.getProgress().dismissed).toBe(true);
      expect(guide.el.style.display).toBe('none');

      guide.reset();
      expect(guide.getProgress()).toMatchObject({ count: 0, dismissed: false, collapsed: false });
      expect(bodyEl.style.display).toBe('');
      expect(badgeEl.textContent).toBe('0 / 5');
      expect(titleEl.style.display).toBe('');
    });
  });

  test('dismiss hides and persists, and reset restores all 5 steps', () => {
    withMockEnv(() => {
      const host = makeMockEl('main');
      const app = makeMockApp();
      const guide = createQuickStartGuide(app, host);

      guide.markStep('open_palette');
      guide.markStep('open_analytics');
      guide.dismiss();

      expect(guide.el.style.display).toBe('none');
      expect(guide.el.classList.contains('is-dismissed')).toBe(true);
      expect(guide.getProgress().dismissed).toBe(true);

      // Persisted dismissed state hides newly mounted guide
      const host2 = makeMockEl('main');
      const restored = createQuickStartGuide(app, host2);
      expect(restored.el.style.display).toBe('none');
      expect(restored.getProgress().dismissed).toBe(true);
      expect(restored.getProgress().count).toBe(2);

      // Reset restores visibility and clears all 5 steps
      restored.reset();
      expect(restored.el.style.display).toBe('');
      expect(restored.el.classList.contains('is-dismissed')).toBe(false);
      expect(restored.getProgress()).toMatchObject({
        completed: [],
        count: 0,
        total: 5,
        percent: 0,
        dismissed: false,
        collapsed: false,
      });

      const saved = JSON.parse(globalThis.localStorage.getItem(QUICK_START_STORAGE_KEY));
      expect(saved).toEqual({ completed: [], dismissed: false });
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
      expect(guide.markStep('auto_space')).toBe(true);
      expect(guide.getProgress().count).toBe(1);

      guide.destroy();
      expect(host.children.length).toBe(0);
      expect(guide.el.parentNode).toBeNull();
    });
  });

  test('organic UI actions auto-complete Quick-Start steps without clicking inside the guide', () => {
    withMockEnv(() => {
      const host = makeMockEl('main');
      const app = makeMockApp();
      app.wm = {
        open(id, opts) {
          const body = makeMockEl('div');
          const refresh = opts?.build?.(body);
          return { id, body, refresh };
        },
      };
      app.game.state = { cityAnalytics: { history: [] }, vehicles: [] };
      app.game.getAllLineHeadways = () => [
        { lineKey: 'bus:1', label: 'Line 1', kind: 'bus', count: 3, bunchingRatio: 0.72, bunched: true, vehicleIds: [] },
      ];
      app.game.autoSpaceLine = () => ({ ok: true, spaced: 3 });

      const guide = createQuickStartGuide(app, host);
      app.quickStart = guide;
      expect(guide.getProgress().count).toBe(0);

      // 1. Opening commandPalette organically marks open_palette
      const paletteHost = makeMockEl('div');
      const palette = createCommandPalette(app, paletteHost);
      palette.open();
      expect(guide.getProgress().completed).toContain('open_palette');
      expect(guide.getProgress().count).toBe(1);
      palette.destroy();

      // 2. Switching minimap lens to default does not mark switch_lens; switching to traffic does
      const minimapWrap = makeMockEl('div');
      const lensBar = mountMinimapLensBar(minimapWrap, app.minimap, app);
      lensBar.setLens('default');
      expect(guide.getProgress().completed).not.toContain('switch_lens');
      lensBar.setLens('traffic');
      expect(guide.getProgress().completed).toContain('switch_lens');
      expect(guide.getProgress().count).toBe(2);
      lensBar.destroy();

      // 3. Opening Supply Chain window organically marks open_supply
      openSupplyChainWindow(app);
      expect(guide.getProgress().completed).toContain('open_supply');
      expect(guide.getProgress().count).toBe(3);

      // 4. Opening City Analytics window organically marks open_analytics
      const analyticsWin = openCityAnalyticsWindow(app);
      expect(guide.getProgress().completed).toContain('open_analytics');
      expect(guide.getProgress().count).toBe(4);

      // 5. Clicking Auto-Space Bunched Lines button in City Analytics marks auto_space
      const autoSpaceBtn = findAll(
        analyticsWin.body,
        (n) => n.tagName === 'BUTTON' && n.textContent === 'Auto-Space Bunched Lines',
      )[0];
      expect(autoSpaceBtn).toBeTruthy();
      autoSpaceBtn.click();
      expect(guide.getProgress().completed).toContain('auto_space');
      expect(guide.getProgress().count).toBe(5);
      expect(guide.getProgress().percent).toBe(100);

      // 6. Per-line Space button also marks auto_space after reset
      guide.reset();
      expect(guide.getProgress().count).toBe(0);
      const perLineSpaceBtn = findAll(
        analyticsWin.body,
        (n) => n.tagName === 'BUTTON' && n.dataset?.action === 'space',
      )[0];
      expect(perLineSpaceBtn).toBeTruthy();
      perLineSpaceBtn.click();
      expect(guide.getProgress().completed).toContain('auto_space');
      expect(guide.getProgress().count).toBe(1);
    });
  });
});

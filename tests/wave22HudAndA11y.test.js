/**
 * Wave 22 HUD Layout, OS prefers-reduced-motion, Keyboard/SR Accessibility & High-Contrast CSS suite.
 * Covers:
 *  1. a11yPrefs OS `(prefers-reduced-motion: reduce)` detection, `isEffectiveReduceMotion()`,
 *     `setReduceMotion()` sync, and live `matchMedia` change subscription.
 *  2. Toasts `role="alert"` on error (`role="status"` otherwise), click-to-dismiss, and `dismissTopToast()`.
 *  3. eraDispatchModal focus entry, Tab / Shift+Tab focus trap, and `document.activeElement` restore on close.
 *  4. app.js `playEraAdvanceFanfare(age?.index ?? 1)` & `.age6-unlock-banner` close button + Esc dismiss;
 *     input.js Esc order (banner -> active toast -> tool -> window).
 *  5. CSS assertions for `#toolbar.tb-fit-4` wrapping, `#toasts { bottom: 86px }`, and `html.hc` rules.
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  applyA11y,
  setA11y,
  isEffectiveReduceMotion,
  resetA11yCache,
} from '../js/ui/a11yPrefs.js';
import { isReduceMotion, setReduceMotion } from '../js/renderer/vehicleFx.js';
import { Toasts, dismissTopToast } from '../js/ui/toast.js';
import { openEraDispatchModal, closeEraDispatchModal } from '../js/ui/windows/eraDispatchModal.js';
import { setupInput } from '../js/input/input.js';

/** Minimal fake DOM environment for headless Node/Bun UI testing. */
function createFakeDom() {
  const winListeners = new Map();
  const doc = {
    activeElement: null,
    body: null,
    createElement(tag) {
      return makeNode(String(tag).toUpperCase(), doc);
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text), parentNode: null };
    },
    querySelector(sel) {
      return doc.body ? queryFirst(doc.body, sel) : null;
    },
    querySelectorAll(sel) {
      return doc.body ? queryAll(doc.body, sel) : [];
    },
  };
  doc.body = makeNode('BODY', doc);

  const win = {
    addEventListener(type, fn, capture) {
      const key = `${type}:${capture ? 'c' : 'b'}`;
      if (!winListeners.has(key)) winListeners.set(key, []);
      winListeners.get(key).push(fn);
    },
    removeEventListener(type, fn, capture) {
      const key = `${type}:${capture ? 'c' : 'b'}`;
      const arr = winListeners.get(key);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchKeydown(key, opts = {}) {
      let defaultPrevented = false;
      let stopped = false;
      const ev = {
        key,
        code: opts.code || '',
        shiftKey: Boolean(opts.shiftKey),
        ctrlKey: Boolean(opts.ctrlKey),
        metaKey: Boolean(opts.metaKey),
        altKey: Boolean(opts.altKey),
        repeat: Boolean(opts.repeat),
        target: opts.target || doc.activeElement || doc.body,
        preventDefault() { defaultPrevented = true; },
        stopPropagation() { stopped = true; },
        get defaultPrevented() { return defaultPrevented; },
      };
      for (const phase of ['c', 'b']) {
        const list = (winListeners.get(`keydown:${phase}`) || []).slice();
        for (const fn of list) {
          if (stopped) break;
          fn(ev);
        }
        if (stopped) break;
      }
      return ev;
    },
  };
  return { doc, win };
}

function makeNode(tagName, ownerDoc) {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  const classSet = new Set();

  const node = {
    nodeType: 1,
    tagName,
    parentNode: null,
    children,
    style: {},
    dataset: {},
    textContent: '',
    title: '',
    type: '',
    disabled: false,
    clientWidth: 1280,
    get className() { return Array.from(classSet).join(' '); },
    set className(val) {
      classSet.clear();
      for (const c of String(val || '').split(/\s+/).filter(Boolean)) classSet.add(c);
    },
    classList: {
      add(...cs) { for (const c of cs) classSet.add(c); },
      remove(...cs) { for (const c of cs) classSet.delete(c); },
      contains(c) { return classSet.has(c); },
      toggle(c, force) {
        const on = force === undefined ? !classSet.has(c) : Boolean(force);
        if (on) classSet.add(c); else classSet.delete(c);
        return on;
      },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    appendChild(child) {
      if (child.parentNode && child.parentNode !== node) {
        child.parentNode.removeChild(child);
      }
      child.parentNode = node;
      children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) {
        children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    remove() {
      if (node.parentNode) node.parentNode.removeChild(node);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    click() {
      const ev = { target: node, stopPropagation() {}, preventDefault() {} };
      for (const fn of (listeners.get('click') || []).slice()) fn(ev);
    },
    focus() {
      ownerDoc.activeElement = node;
    },
    querySelectorAll(sel) {
      return queryAll(node, sel);
    },
    querySelector(sel) {
      return queryFirst(node, sel);
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 1280, height: 720 };
    },
    setPointerCapture() {},
  };
  return node;
}

function matchesSimple(node, sel) {
  if (!node || node.nodeType !== 1) return false;
  if (sel.startsWith('.')) return node.classList.contains(sel.slice(1));
  if (sel.startsWith('button')) return node.tagName === 'BUTTON' && !node.disabled;
  return node.tagName === sel.toUpperCase();
}

function queryAll(root, selector) {
  const parts = String(selector).split(',').map((s) => s.trim()).filter(Boolean);
  const out = [];
  const walk = (n) => {
    for (const c of n.children || []) {
      if (c.nodeType === 1) {
        if (parts.some((p) => matchesSimple(c, p))) out.push(c);
        walk(c);
      }
    }
  };
  walk(root);
  return out;
}

function queryFirst(root, selector) {
  return queryAll(root, selector)[0] || null;
}

describe('1. a11yPrefs OS prefers-reduced-motion support', () => {
  const origWindow = globalThis.window;
  const origStorage = globalThis.localStorage;

  beforeEach(() => {
    const store = new Map();
    globalThis.localStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
    };
    resetA11yCache();
    setReduceMotion(false);
  });

  afterEach(() => {
    resetA11yCache();
    setReduceMotion(false);
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
    if (origStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origStorage;
  });

  test('isEffectiveReduceMotion() and applyA11y() honor OS prefers-reduced-motion and react to change events', () => {
    let matches = true;
    const changeListeners = [];
    const mql = {
      get matches() { return matches; },
      addEventListener(type, fn) { if (type === 'change') changeListeners.push(fn); },
      removeEventListener(type, fn) {
        const i = changeListeners.indexOf(fn);
        if (i >= 0) changeListeners.splice(i, 1);
      },
    };
    globalThis.window = { matchMedia: () => mql };

    const cls = new Set();
    const styles = new Map();
    const root = {
      style: { setProperty: (k, v) => styles.set(k, v) },
      classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); } },
    };

    // User pref is false, OS pref is true -> effective is true
    expect(isEffectiveReduceMotion()).toBe(true);
    applyA11y(root);
    expect(isReduceMotion()).toBe(true);
    expect(cls.has('reduce-motion')).toBe(true);
    expect(changeListeners.length).toBe(1);

    // OS toggles prefers-reduced-motion off -> listener updates renderer & root class
    matches = false;
    changeListeners[0]({ matches: false });
    expect(isEffectiveReduceMotion()).toBe(false);
    expect(isReduceMotion()).toBe(false);
    expect(cls.has('reduce-motion')).toBe(false);

    // Explicit user preference still enables reduced motion when OS is false
    setA11y({ reduceMotion: true });
    expect(isEffectiveReduceMotion()).toBe(true);
    expect(isReduceMotion()).toBe(true);
  });
});

describe('2. Toast role="alert", click-to-dismiss & dismissTopToast()', () => {
  const origDoc = globalThis.document;
  const origNode = globalThis.Node;

  beforeEach(() => {
    const { doc } = createFakeDom();
    globalThis.document = doc;
    globalThis.Node = Object;
  });

  afterEach(() => {
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origNode === undefined) delete globalThis.Node;
    else globalThis.Node = origNode;
  });

  test('sets role="alert" on error toasts, role="status" on info/good, supports click dismiss & dismissTopToast()', () => {
    const container = globalThis.document.createElement('div');
    const toasts = new Toasts(container, {
      setTimer: () => 1,
      clearTimer: () => {},
    });

    const errEl = toasts.show('Insufficient funds', 'error');
    const infoEl = toasts.show('Signal placed', 'info');
    const goodEl = toasts.show('Goal reached', 'good');

    expect(errEl.getAttribute('role')).toBe('alert');
    expect(infoEl.getAttribute('role')).toBe('status');
    expect(goodEl.getAttribute('role')).toBe('status');
    expect(container.children.length).toBe(3);

    // dismissTopToast() removes the most recent toast first (goodEl)
    expect(dismissTopToast()).toBe(true);
    expect(container.children.length).toBe(2);
    expect(container.children.includes(goodEl)).toBe(false);

    // Click-to-dismiss removes infoEl
    infoEl.click();
    expect(container.children.length).toBe(1);
    expect(container.children[0]).toBe(errEl);

    // dismissTopToast() removes the last remaining toast, then returns false
    expect(dismissTopToast()).toBe(true);
    expect(container.children.length).toBe(0);
    expect(dismissTopToast()).toBe(false);
  });
});

describe('3. eraDispatchModal focus entry, Tab/Shift+Tab trap & focus restore', () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origNode = globalThis.Node;

  afterEach(() => {
    closeEraDispatchModal();
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origWin === undefined) delete globalThis.window;
    else globalThis.window = origWin;
    if (origNode === undefined) delete globalThis.Node;
    else globalThis.Node = origNode;
  });

  test('moves focus into modal on open, traps Tab/Shift+Tab, and restores activeElement on close', () => {
    const { doc, win } = createFakeDom();
    globalThis.document = doc;
    globalThis.window = win;
    globalThis.Node = Object;

    const triggerBtn = doc.createElement('button');
    triggerBtn.textContent = 'Trigger';
    doc.body.appendChild(triggerBtn);
    triggerBtn.focus();
    expect(doc.activeElement).toBe(triggerBtn);

    const handle = openEraDispatchModal({ game: { state: { date: { year: 1995 } } } }, {
      age: { index: 4, roman: 'V', name: 'Information Age', color: '#3b82b8' },
    });
    expect(handle).not.toBeNull();

    const buttons = doc.querySelectorAll('button').filter((b) => b !== triggerBtn);
    expect(buttons.length).toBe(2);
    const [continueBtn, techTreeBtn] = buttons;

    // Focus moved into the modal on open
    expect(doc.activeElement).toBe(continueBtn);

    // Shift+Tab on first focusable wraps to last focusable
    const shiftTabEv = win.dispatchKeydown('Tab', { shiftKey: true });
    expect(shiftTabEv.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(techTreeBtn);

    // Tab on last focusable wraps back to first focusable
    const tabEv = win.dispatchKeydown('Tab', { shiftKey: false });
    expect(tabEv.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(continueBtn);

    // Escape closes the modal and restores previous activeElement
    const escEv = win.dispatchKeydown('Escape');
    expect(escEv.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(triggerBtn);
  });
});

describe('4. app.js playEraAdvanceFanfare(age.index), Age VI banner Esc & input.js Esc priority', () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origNode = globalThis.Node;

  afterEach(() => {
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origWin === undefined) delete globalThis.window;
    else globalThis.window = origWin;
    if (origNode === undefined) delete globalThis.Node;
    else globalThis.Node = origNode;
  });

  test('app.js passes age?.index ?? 1 to playEraAdvanceFanfare and builds keyboard-accessible Age VI banner', () => {
    const appSrc = readFileSync('js/ui/app.js', 'utf8') + '\n' + readFileSync('js/ui/appEvents.js', 'utf8');
    expect(appSrc).toContain('playEraAdvanceFanfare(age?.index ?? 1)');
    expect(appSrc).toContain('age6-unlock-banner-close');
    expect(appSrc).toContain("ev.key === 'Escape'");
  });

  test('input.js Escape dismisses .age6-unlock-banner and active toasts before closing windows', () => {
    const { doc, win } = createFakeDom();
    globalThis.document = doc;
    globalThis.window = win;
    globalThis.Node = Object;

    const toastContainer = doc.createElement('div');
    const toasts = new Toasts(toastContainer, { setTimer: () => 1, clearTimer: () => {} });
    toasts.show('Build error', 'error');

    let bannerDismissed = false;
    const banner = doc.createElement('div');
    banner.className = 'age6-unlock-banner';
    banner._dismiss = () => {
      bannerDismissed = true;
      banner.remove();
    };
    doc.body.appendChild(banner);

    let closeTopCalls = 0;
    const canvas = doc.createElement('canvas');
    const fakeApp = {
      game: { inBounds: () => true, state: { map: { width: 16, height: 16 } } },
      renderer: {
        camera: { pan() {}, zoomAt() {} },
        overlay: {},
        pickTile: () => ({ x: 0, y: 0 }),
        pickVehicle: () => null,
        invalidateGround() {},
      },
      toasts,
      tool: null,
      wm: {
        closeTop() { closeTopCalls += 1; return true; },
      },
      selectStation() {},
      follow() {},
      setTool() {},
    };

    setupInput(fakeApp, canvas, {});

    // 1st Escape: dismisses .age6-unlock-banner (toast and window untouched)
    win.dispatchKeydown('Escape');
    expect(bannerDismissed).toBe(true);
    expect(toastContainer.children.length).toBe(1);
    expect(closeTopCalls).toBe(0);

    // 2nd Escape: dismisses active toast via dismissTopToast() (window still untouched)
    win.dispatchKeydown('Escape');
    expect(toastContainer.children.length).toBe(0);
    expect(closeTopCalls).toBe(0);

    // 3rd Escape: now closes top window
    win.dispatchKeydown('Escape');
    expect(closeTopCalls).toBe(1);
  });
});

describe('5. CSS toolbar wrap, #toasts bottom offset & html.hc high-contrast rules', () => {
  test('css/polish.css allows #toolbar.tb-fit-4 wrapping and desktop scroll affordance', () => {
    const polish = readFileSync('css/polish.css', 'utf8');
    expect(polish).toMatch(/#toolbar\.tb-fit-4\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(polish).toContain('#toolbar[data-scroll="more"]');
  });

  test('css/hud.css raises #toasts to bottom: 86px and includes html.hc rules for #city-hud, .city-pill & #toasts/.toast', () => {
    const hud = readFileSync('css/hud.css', 'utf8');
    expect(hud).toMatch(/#toasts\s*\{\s*bottom:\s*86px;\s*\}/);
    expect(hud).toContain('html.hc #city-hud');
    expect(hud).toContain('html.hc .city-pill');
    expect(hud).toContain('html.hc #toasts .toast');
  });

  test('css/main.css includes html.hc rules for .cmd-palette, #toasts/.toast, .age6-unlock-banner & .tb-vol-slider', () => {
    const main = readFileSync('css/main.css', 'utf8');
    expect(main).toContain('html.hc .cmd-palette');
    expect(main).toContain('html.hc #toasts .toast');
    expect(main).toContain('html.hc .age6-unlock-banner');
    expect(main).toContain('html.hc .tb-vol-slider');
    expect(main).toContain('.age6-unlock-banner-close');
  });
});

/**
 * City-sim onboarding coverage for Help, Getting Started, and Quick Start Guide.
 * Verifies the rendered DOM includes zoning, civic buildings/happiness, taxes vs upkeep,
 * the Construction Hub, and contracts, and that action buttons target valid UI paths.
 */
import { describe, test, expect } from 'bun:test';
import { openHelp } from '../js/ui/windows/help.js';
import { openGettingStarted } from '../js/ui/windows/gettingStarted.js';
import { createQuickStartGuide } from '../js/ui/quickStartGuide.js';

function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    style: {},
    dataset: {},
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
    addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
    removeEventListener(ev, fn) {
      if (!listeners[ev]) return;
      listeners[ev] = listeners[ev].filter((f) => f !== fn);
    },
    click() {
      for (const fn of (listeners.click || []).slice()) fn({ target: node, preventDefault() {} });
    },
    appendChild(ch) {
      if (ch && typeof ch === 'object') {
        ch.parentNode = node;
        children.push(ch);
      }
      return ch;
    },
    append(...items) {
      for (const it of items) {
        if (typeof it === 'string') node.appendChild(globalThis.document.createTextNode(it));
        else if (it) node.appendChild(it);
      }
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

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  const prevStorage = globalThis.localStorage;
  const prevWin = globalThis.window;
  class MockNode {}
  const store = new Map();
  globalThis.Node = MockNode;
  globalThis.document = {
    createElement: (tag) => makeMockEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t), children: [] }),
    getElementById: () => null,
  };
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  globalThis.window = {};
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
    globalThis.localStorage = prevStorage;
    globalThis.window = prevWin;
  }
}

function collectText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  const own = node.textContent ? [node.textContent] : [];
  const kids = Array.isArray(node.children) ? node.children.map(collectText) : [];
  return [...own, ...kids].join(' ');
}

function findAll(root, pred, out = []) {
  if (!root || typeof root !== 'object') return out;
  if (pred(root)) out.push(root);
  if (Array.isArray(root.children)) {
    for (const ch of root.children) findAll(ch, pred, out);
  }
  return out;
}

describe('City-sim onboarding UI', () => {
  test('Help window renders a City sim section covering civic buildings, upkeep, taxes, zoning, Construction Hub and contracts', () => {
    withMockDom(() => {
      let builtBody = null;
      const app = {
        game: { state: { scenario: 'random' } },
        open() {},
        wm: {
          open(name, spec) {
            expect(name).toBe('help');
            builtBody = makeMockEl('div');
            spec.build(builtBody);
            return { body: builtBody };
          },
        },
      };

      openHelp(app);
      const summaries = findAll(builtBody, (n) => n.tagName === 'SUMMARY').map((n) => collectText(n));
      expect(summaries).toContain('City sim');

      const text = collectText(builtBody);
      for (const term of [
        'City sim',
        'happiness',
        'clinics, schools and parks',
        'Landscape > City Building',
        'Happy',
        'Construction Hub',
        'upkeep',
        'Finances',
        '6%',
        'R/C/I',
        'Landscape > Zone Land',
        'Zone',
        'Stats > Construction',
        'Stats > Contracts',
      ]) {
        expect(text).toContain(term);
      }
    });
  });

  test('Getting Started renders city-sim steps and Show me actions target valid tools and Construction Hub', () => {
    withMockDom(() => {
      let builtBody = null;
      const opened = [];
      const tools = [];
      const closed = [];
      const app = {
        open(name, arg) { opened.push([name, arg]); },
        setTool(id) { tools.push(id); },
        toast() {},
        wm: {
          open(name, spec) {
            expect(name).toBe('gettingStarted');
            builtBody = makeMockEl('div');
            spec.build(builtBody);
            return {};
          },
          close(name) { closed.push(name); },
        },
      };

      openGettingStarted(app);
      const text = collectText(builtBody);
      expect(text).toContain('happiness');
      expect(text).toContain('Keep towns happy');
      expect(text).toContain('Zone');
      expect(text).toContain('Construction Hub');
      expect(text).toContain('Contracts');
      expect(text).toContain('6%');
      expect(text).toContain('upkeep');

      const showButtons = findAll(builtBody, (n) => n.tagName === 'BUTTON' && n.textContent === 'Show me');
      expect(showButtons.length).toBe(7);
      showButtons[5].click();
      showButtons[6].click();
      expect(opened).toContainEqual(['construction', { tab: 'city', bldgCat: 'civic' }]);
      expect(tools).toContain('zone');
      expect(closed).toContain('gettingStarted');
    });
  });

  test('Quick Start renders the civic happiness step and falls back to cityBuilding tool when app.open is absent', () => {
    withMockDom(() => {
      const tools = [];
      const app = {
        game: { state: { map: { tiles: [] }, stations: [], depots: [], vehicles: [], cityBuildings: [] } },
        setTool(id) { tools.push(id); },
      };
      const guide = createQuickStartGuide(app, makeMockEl('main'));
      const text = collectText(guide.el);
      expect(text).toContain('happy');
      expect(text).toContain('clinic');
      expect(text).toContain('upkeep');

      const civicBtn = findAll(guide.el, (n) => n.dataset && n.dataset.stepId === 'build_civic')[0];
      civicBtn.click();
      expect(tools).toEqual(['cityBuilding']);
    });
  });
});

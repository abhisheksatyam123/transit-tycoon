/**
 * Regression tests for three city UI feedback bugs:
 *  (a) cityHud.js R&D pill opens supplyChain on the 'research' tab
 *  (b) town.js shows Happiness and buildSpeed-aware Growth when happinessGrowth is on
 *  (c) simCacheDue.js treats negative tick deltas (loading an earlier save) as due
 */
import { describe, test, expect } from 'bun:test';
import { createCityHud } from '../js/ui/cityHud.js';
import { openSupplyChainWindow } from '../js/ui/windows/supplyChain.js';
import { openTown } from '../js/ui/windows/town.js';
import { isSimCacheDue } from '../js/ui/simCacheDue.js';

function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    value: '',
    hidden: false,
    disabled: false,
    style: {},
    dataset: {},
    parentNode: null,
    children,
    listeners,
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const on = force === undefined ? !classes.has(c) : Boolean(force);
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener(ev, fn) { listeners[ev] = fn; },
    appendChild(ch) {
      if (ch && typeof ch === 'object') { ch.parentNode = node; children.push(ch); }
      return ch;
    },
    append(...items) {
      for (const it of items) {
        if (it && typeof it === 'object') { it.parentNode = node; children.push(it); }
      }
    },
    insertBefore(ch, ref) {
      if (ch && typeof ch === 'object') {
        ch.parentNode = node;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, ch);
        else children.push(ch);
      }
      return ch;
    },
    replaceChildren(...items) {
      children.length = 0;
      node.append(...items);
    },
    removeChild(ch) {
      const i = children.indexOf(ch);
      if (i >= 0) children.splice(i, 1);
    },
    getContext() {
      return {
        setTransform() {},
        clearRect() {},
        fillText() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
        fillRect() {},
        measureText: () => ({ width: 20 }),
      };
    },
  });
  Object.defineProperty(node, 'firstChild', { get() { return children[0] || null; } });
  return node;
}

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  class MockNode {}
  globalThis.Node = MockNode;
  globalThis.document = {
    activeElement: null,
    createElement: (tag) => makeMockEl(tag),
    createTextNode: (t) => Object.assign(new MockNode(), { nodeType: 3, textContent: String(t) }),
    getElementById: () => null,
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

function readKvRows(body) {
  const grid = body.children.find((c) => c.className && c.className.includes('kv-grid'));
  const cells = grid.children.filter((c) => !(c.className && c.className.includes('btn-row')));
  const rows = [];
  for (let i = 0; i < cells.length; i += 2) {
    rows.push([cells[i].textContent, cells[i + 1].textContent]);
  }
  return Object.fromEntries(rows);
}

function buildTownApp({ settings, town }) {
  let refreshFn = null;
  const body = makeMockEl('div');
  const win = { setTitle() {}, close() {} };
  const app = {
    findTown: (id) => (id === town.id ? town : null),
    centerOn() {},
    exec() { return true; },
    game: {
      state: {
        settings,
        editor: false,
        date: { year: 1950, month: 0 },
        map: { width: 16, height: 16, tiles: [] },
        mapgen: { climate: 'temperate' },
        company: { money: 100000 },
        towns: [town],
      },
      townAction() { return { ok: true }; },
      setTownText() { return { ok: true }; },
      expandTown() { return { ok: true }; },
      deleteTown() { return { ok: true }; },
    },
    wm: {
      open(_id, opts) {
        refreshFn = opts.build(body, win);
        refreshFn();
        return { body, refresh: refreshFn };
      },
    },
  };
  return { app, body, getRefresh: () => refreshFn };
}

describe('City feedback UI bug fixes', () => {
  test('(a) R&D pill requests the research tab of supplyChain, while Supply pill opens default supply tab', () => {
    withMockDom(() => {
      const calls = [];
      const host = makeMockEl('main');
      const app = {
        game: { state: { tick: 10, cityBuildings: [{}] } },
        open(name, arg) { calls.push([name, arg]); },
      };
      const hud = createCityHud(app, host);
      const pills = hud.el.children;
      // index 3 = pResearch, index 4 = pSupply (see cityHud.js root.append)
      pills[3].listeners.click();
      pills[4].listeners.click();
      expect(calls[0]).toEqual(['supplyChain', 'research']);
      expect(calls[1]).toEqual(['supplyChain', undefined]);

      // Verify openSupplyChainWindow honours 'research' when passed via app.open arg
      const body = makeMockEl('div');
      const scApp = {
        game: { getSupplyChainSnapshot: () => null, getResearchSnapshot: () => null },
        wm: { open(_id, opts) { opts.build(body); return { body }; } },
      };
      openSupplyChainWindow(scApp, 'research');
      const tabBtns = body.children[0].children;
      expect(tabBtns[0].classList.contains('active')).toBe(false);
      expect(tabBtns[1].classList.contains('active')).toBe(true);
      expect(body.children[1].style.display).toBe('none');
      expect(body.children[2].style.display).toBe('');

      hud.destroy();
    });
  });

  test('(b) town window classic mode keeps Growth wording and omits Happiness row', () => {
    withMockDom(() => {
      const town = {
        id: 1, name: 'Oldtown', x: 4, y: 4, population: 500, houses: [1, 2],
        passengersLastMonth: 10, passengersTransported: 0, goodsDelivered: 0,
        buildSpeed: 0, happiness: 5,
      };
      const { app, body, getRefresh } = buildTownApp({ settings: { happinessGrowth: false }, town });
      openTown(app, 1);

      let kv = readKvRows(body);
      expect('Happiness' in kv).toBe(false);
      expect(kv['Growth']).toBe('Slow (no service)');

      town.passengersTransported = 12;
      getRefresh()();
      kv = readKvRows(body);
      expect(kv['Growth']).toBe('Fast (served)');
    });
  });

  test('(b) town window with happinessGrowth on shows Happiness row and buildSpeed-aware Growth', () => {
    withMockDom(() => {
      const town = {
        id: 2, name: 'Happyville', x: 5, y: 5, population: 800, houses: [1, 2, 3],
        passengersLastMonth: 20, passengersTransported: 0, goodsDelivered: 0,
        buildSpeed: 0, happiness: 6,
      };
      const { app, body, getRefresh } = buildTownApp({ settings: { happinessGrowth: true }, town });
      openTown(app, 2);

      let kv = readKvRows(body);
      expect(kv['Happiness']).toBe('6%');
      expect(kv['Growth']).toBe('Stalled (unhappy: build parks/clinics/schools)');

      town.happiness = 25;
      town.buildSpeed = 1;
      getRefresh()();
      kv = readKvRows(body);
      expect(kv['Happiness']).toBe('25%');
      expect(kv['Growth']).toBe('Slow (no service) · speed 1');

      town.passengersTransported = 45;
      town.happiness = 85;
      town.buildSpeed = 4;
      getRefresh()();
      kv = readKvRows(body);
      expect(kv['Happiness']).toBe('85%');
      expect(kv['Growth']).toBe('Fast (served) · speed 4');

      town.happiness = undefined;
      getRefresh()();
      kv = readKvRows(body);
      expect(kv['Happiness']).toBe('—');
    });
  });

  test('(c) isSimCacheDue treats negative tick delta (earlier-tick save) and >= interval as due', () => {
    expect(isSimCacheDue(0, -999, 48)).toBe(true);
    expect(isSimCacheDue(100, 100, 48)).toBe(false);
    expect(isSimCacheDue(147, 100, 48)).toBe(false);
    expect(isSimCacheDue(148, 100, 48)).toBe(true);
    // Loading an earlier save: state.tick (12) < cached tick (500)
    expect(isSimCacheDue(12, 500, 48)).toBe(true);
    expect(isSimCacheDue(0, 500, 24)).toBe(true);
    expect(isSimCacheDue(Number.NaN, 100, 48)).toBe(false);
  });
});

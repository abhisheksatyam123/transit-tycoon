/**
 * Tests for the Glassmorphic Command Palette (js/ui/commandPalette.js).
 */
import { describe, test, expect } from 'bun:test';
import {
  collectCommandPaletteItems,
  filterCommandItems,
  createCommandPalette,
} from '../js/ui/commandPalette.js';
import { CITY_BUILDINGS } from '../js/config/cityBuildings.js';
import { SCENARIOS } from '../js/simulation/scenarios/index.js';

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
    style: {},
    parentNode: null,
    children,
    focused: false,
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
    dispatch(ev, eventObj = {}) {
      const fns = (listeners[ev] || []).slice();
      for (const fn of fns) fn({ target: node, preventDefault() {}, ...eventObj });
    },
    focus() { node.focused = true; },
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

function makeMockApp() {
  const calls = {
    openedWindows: [],
    tools: [],
    selectedBuildings: [],
    cameraJumps: [],
  };
  const app = {
    calls,
    minimap: { lens: 'default', _key: 'cached', lastBase: 10 },
    tools: {
      cityBuilding: {
        setBuilding(id) { calls.selectedBuildings.push(id); },
      },
    },
    open(winId) { calls.openedWindows.push(winId); },
    setTool(id, opts) { calls.tools.push({ id, opts }); },
    renderer: {
      camera: {
        centerOn(x, y, h) { calls.cameraJumps.push({ x, y, h }); },
      },
    },
    game: {
      state: {
        towns: [
          { id: 2, name: 'Zeta Ridge', x: 40, y: 50, population: 1200 },
          { id: 1, name: 'Alpha Harbor', x: 12, y: 18, population: 3400 },
        ],
        stations: [
          { id: 10, name: 'Central Terminal', kind: 'rail', x: 25, y: 30 },
          { id: 11, name: 'North Bus Hub', kind: 'bus', x: 60, y: 15 },
          { id: 12, name: 'Hidden Waypoint', kind: 'waypoint', x: 5, y: 5 },
        ],
      },
    },
  };
  return app;
}

describe('Command Palette (Ctrl+K)', () => {
  test('collectCommandPaletteItems indexes windows, lenses, all buildings, towns, and stations deterministically', () => {
    const app = makeMockApp();
    const items = collectCommandPaletteItems(app);

    // 1. Windows
    const winTitles = items.filter((it) => it.category === 'Window').map((it) => it.title);
    expect(winTitles).toEqual([
      'Analytics',
      'Customs & Trade', // R12 Trade window
      'State Budget', // R13 Budget window
      'Supply & Tech',
      'Parallel Workers',
      'Construction Hub',
      'Goals',
      'Finances',
      'Vehicles',
    ]);

    // 2. Minimap Lenses
    const lensTitles = items.filter((it) => it.category === 'Lens').map((it) => it.title);
    expect(lensTitles).toEqual(['Map', 'Metro', 'Zones', 'Env']);

    // 3. All CITY_BUILDINGS
    const bldgItems = items.filter((it) => it.category === 'Building');
    expect(bldgItems.length).toBe(CITY_BUILDINGS.length);

    // 4. Towns (sorted deterministically)
    const townItems = items.filter((it) => it.category === 'Town');
    expect(townItems.map((t) => t.title)).toEqual(['Alpha Harbor', 'Zeta Ridge']);

    // 5. Stations (sorted deterministically, excluding waypoints)
    const stationItems = items.filter((it) => it.category === 'Station');
    expect(stationItems.map((s) => s.title)).toEqual(['Central Terminal', 'North Bus Hub']);

    // Verify actions delegate to app hooks without mutating state directly
    items.find((it) => it.id === 'window:cityAnalytics').run();
    expect(app.calls.openedWindows).toEqual(['cityAnalytics']);

    items.find((it) => it.id === 'lens:environment').run();
    expect(app.minimap.lens).toBe('environment');

    const firstBuilding = CITY_BUILDINGS[0];
    items.find((it) => it.id === `building:${firstBuilding.id}`).run();
    expect(app.calls.tools[0]).toEqual({ id: 'cityBuilding', opts: { buildingId: firstBuilding.id } });
    expect(app.calls.selectedBuildings[0]).toBe(firstBuilding.id);

    items.find((it) => it.id === 'town:1').run();
    items.find((it) => it.id === 'station:10').run();
    expect(app.calls.cameraJumps).toEqual([
      { x: 12, y: 18, h: undefined },
      { x: 25, y: 30, h: undefined },
    ]);
  });

  test('filterCommandItems ranks exact and prefix matches first with deterministic tie-breaking', () => {
    const app = makeMockApp();
    const items = collectCommandPaletteItems(app);

    // Default empty query respects limit
    expect(filterCommandItems(items, '', 5).length).toBe(5);

    // The Traffic window and Traffic lens were removed with the private-car simulation
    expect(items.some((it) => it.title === 'Traffic')).toBe(false);
    expect(filterCommandItems(items, 'traffic').some((it) => it.title === 'Traffic')).toBe(false);

    // Exact match 'Metro' ranks first
    const metroRes = filterCommandItems(items, 'metro');
    expect(metroRes[0].title).toBe('Metro');

    // Exact match 'Env' ranks first
    const envRes = filterCommandItems(items, 'env');
    expect(envRes[0].id).toBe('lens:environment');

    // Multi-token case-insensitive matching
    const multiRes = filterCommandItems(items, 'CENTRAL rail');
    expect(multiRes.length).toBe(1);
    expect(multiRes[0].id).toBe('station:10');

    // Prefix boost beats mid-word/keyword match
    const custom = [
      { id: 'b', category: 'Building', title: 'Super Metro Mall', subtitle: '', keywords: ['metro'] },
      { id: 'a', category: 'Lens', title: 'Metro', subtitle: '', keywords: ['lens'] },
      { id: 'c', category: 'Building', title: 'Metro Skyscraper', subtitle: '', keywords: ['office'] },
    ];
    const ranked = filterCommandItems(custom, 'metro');
    expect(ranked.map((x) => x.id)).toEqual(['a', 'c', 'b']);

    // Deterministic tie-breaking
    const tied = [
      { id: 'z', category: 'Window', title: 'Beta', subtitle: '', keywords: [] },
      { id: 'a', category: 'Window', title: 'Beta', subtitle: '', keywords: [] },
    ];
    expect(filterCommandItems(tied, 'beta').map((x) => x.id)).toEqual(['a', 'z']);
  });

  test('createCommandPalette handles open, close, toggle, keyboard nav, click-to-run, and destroy with mock DOM', () => {
    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    class MockNode {}
    globalThis.Node = MockNode;
    globalThis.document = {
      createElement: (tag) => makeMockEl(tag),
      createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
      body: makeMockEl('body'),
    };

    try {
      const host = makeMockEl('main');
      const app = makeMockApp();
      const palette = createCommandPalette(app, host);

      expect(host.children.length).toBe(1);
      expect(palette.el.className).toContain('cmd-palette-backdrop');
      expect(palette.isOpen()).toBe(false);

      // Open via toggle
      expect(palette.toggle()).toBe(true);
      expect(palette.isOpen()).toBe(true);
      expect(palette.el.style.display).toBe('flex');

      const panel = palette.el.children[0];
      expect(panel.className).toContain('cmd-palette');
      const header = panel.children[0];
      const input = header.children[0];
      const listEl = panel.children[1];

      expect(input.focused).toBe(true);
      expect(listEl.children.length).toBe(14); // default limit

      // Filter via input event
      input.value = 'finances';
      input.dispatch('input');
      expect(listEl.children.length).toBe(1);

      // Execute via Enter key
      input.dispatch('keydown', { key: 'Enter' });
      expect(palette.isOpen()).toBe(false);
      expect(app.calls.openedWindows).toContain('finances');

      // Re-open, navigate with ArrowDown/ArrowUp, and execute via click
      palette.open('alpha');
      expect(palette.isOpen()).toBe(true);
      expect(listEl.children.length).toBe(1);
      listEl.children[0].dispatch('click');
      expect(palette.isOpen()).toBe(false);
      expect(app.calls.cameraJumps[0]).toEqual({ x: 12, y: 18, h: undefined });

      // ArrowDown / ArrowUp & Escape
      palette.open('');
      input.dispatch('keydown', { key: 'ArrowDown' });
      expect(listEl.children[1].getAttribute('aria-selected')).toBe('true');
      input.dispatch('keydown', { key: 'ArrowUp' });
      expect(listEl.children[0].getAttribute('aria-selected')).toBe('true');
      input.dispatch('keydown', { key: 'Escape' });
      expect(palette.isOpen()).toBe(false);

      // Destroy unmounts cleanly
      palette.destroy();
      expect(host.children.length).toBe(0);
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });

  test('collectCommandPaletteItems indexes Actions quick actions and executes them cleanly', () => {
    const toasts = [];
    let autoSpaceCalls = 0;
    let activeEvent = {
      id: 'transit_festival',
      name: 'City Transit Festival',
      icon: '🎉',
      description: 'A citywide mobility celebration boosts passenger ridership.',
    };
    let autoSpaceResult = { ok: true, linesSpaced: 2, vehiclesSpaced: 5 };

    const app = makeMockApp();
    app.toast = (msg, kind) => toasts.push({ msg, kind });
    app.game.autoSpaceAllBunchedLines = () => {
      autoSpaceCalls++;
      return autoSpaceResult;
    };
    app.game.getActiveCityEvent = () => activeEvent;
    app.game.state.tick = 420;
    app.game.state.date = { year: 1962, month: 4, day: 12 };
    app.game.state.analyticsHistory = [
        {
          tick: 420,
          year: 1962,
          month: 4,
          treasury: 150000,
          profit: 12000,
          happiness: 84,
          modeSharePct: 62,
          trafficFlowPct: 91,
          freightDelivered: 340,
          activeCars: 18,
          population: 4600,
        },
    ];

    const items = collectCommandPaletteItems(app);
    const actionItems = items.filter((it) => it.category === 'Actions');
    expect(actionItems.map((it) => it.title)).toEqual([
      'Auto-Space All Bunched Lines',
      'Export Analytics CSV',
      'Export Analytics JSON',
      'Inspect Active City Event',
    ]);

    // Filterable by query
    expect(filterCommandItems(items, 'auto-space')[0].id).toBe('action:autoSpaceAllBunchedLines');
    expect(filterCommandItems(items, 'export csv')[0].id).toBe('action:exportAnalyticsCsv');
    expect(filterCommandItems(items, 'export json')[0].id).toBe('action:exportAnalyticsJson');
    expect(filterCommandItems(items, 'city event')[0].id).toBe('action:inspectActiveCityEvent');

    // 1. Auto-Space All Bunched Lines (non-zero & zero)
    actionItems.find((it) => it.id === 'action:autoSpaceAllBunchedLines').run();
    expect(autoSpaceCalls).toBe(1);
    expect(toasts[toasts.length - 1].msg).toContain('2 lines');
    expect(toasts[toasts.length - 1].msg).toContain('5 vehicles');

    autoSpaceResult = { ok: true, linesSpaced: 0, vehiclesSpaced: 0 };
    actionItems.find((it) => it.id === 'action:autoSpaceAllBunchedLines').run();
    expect(autoSpaceCalls).toBe(2);
    expect(toasts[toasts.length - 1].msg).toContain('0 lines');

    // 2 & 3. Export Analytics CSV & JSON (capture downloads via mock DOM + Blob/URL)
    const prevDoc = globalThis.document;
    // Own plain Node class: other test files in the same Bun process can leave a FakeNode with
    // read-only accessors on globalThis, which makeMockEl's Object.assign cannot write through.
    const prevNode = globalThis.Node;
    globalThis.Node = class MockNode {};
    const prevBlob = globalThis.Blob;
    const prevCreateObjUrl = globalThis.URL?.createObjectURL;
    const prevRevokeObjUrl = globalThis.URL?.revokeObjectURL;
    const downloads = [];
    const blobsByUrl = new Map();
    let blobSeq = 0;

    globalThis.Blob = class MockBlob {
      constructor(parts, opts) {
        this.text = parts.join('');
        this.type = opts?.type || '';
      }
    };
    globalThis.URL.createObjectURL = (blob) => {
      const url = `blob:mock-${++blobSeq}`;
      blobsByUrl.set(url, blob);
      return url;
    };
    globalThis.URL.revokeObjectURL = () => {};
    globalThis.document = {
      createElement: (tag) => {
        const node = makeMockEl(tag);
        node.click = () => {
          const blob = blobsByUrl.get(node.href);
          downloads.push({
            download: node.download,
            type: blob?.type,
            content: blob?.text,
          });
        };
        return node;
      },
      body: makeMockEl('body'),
    };

    try {
      actionItems.find((it) => it.id === 'action:exportAnalyticsCsv').run();
      expect(downloads.length).toBe(1);
      expect(downloads[0].download).toBe('transit-tycoon-analytics.csv');
      expect(downloads[0].type).toBe('text/csv;charset=utf-8');
      expect(downloads[0].content).toContain('tick,year,month,treasury');
      expect(downloads[0].content).toContain('420,1962,4,150000');
      expect(toasts[toasts.length - 1].msg).toContain('CSV');

      actionItems.find((it) => it.id === 'action:exportAnalyticsJson').run();
      expect(downloads.length).toBe(2);
      expect(downloads[1].download).toBe('transit-tycoon-analytics.json');
      expect(downloads[1].type).toBe('application/json;charset=utf-8');
      const parsed = JSON.parse(downloads[1].content);
      expect(parsed.version).toBe(1);
      expect(parsed.tick).toBe(420);
      expect(parsed.history.samples.length).toBe(1);
      expect(toasts[toasts.length - 1].msg).toContain('JSON');
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
      globalThis.Blob = prevBlob;
      globalThis.URL.createObjectURL = prevCreateObjUrl;
      globalThis.URL.revokeObjectURL = prevRevokeObjUrl;
    }

    // 4. Inspect Active City Event (active & none)
    actionItems.find((it) => it.id === 'action:inspectActiveCityEvent').run();
    expect(toasts[toasts.length - 1].msg).toContain('City Transit Festival');
    expect(toasts[toasts.length - 1].msg).toContain('boosts passenger ridership');

    activeEvent = null;
    actionItems.find((it) => it.id === 'action:inspectActiveCityEvent').run();
    expect(toasts[toasts.length - 1].msg).toBe('No active city event');
  });

  test('collectCommandPaletteItems indexes all non-random SCENARIOS under Scenarios and executes cleanly', () => {
    const nonRandom = SCENARIOS.filter((s) => s && s.id !== 'random');
    expect(nonRandom.length).toBeGreaterThan(0);

    // 1. Direct app.loadScenario hook
    const loadedIds = [];
    const appWithLoader = makeMockApp();
    appWithLoader.loadScenario = (id) => loadedIds.push(id);

    const items = collectCommandPaletteItems(appWithLoader);
    const scenarioItems = items.filter((it) => it.category === 'Scenarios');

    expect(scenarioItems.length).toBe(nonRandom.length);
    expect(scenarioItems.some((it) => it.id === 'scenario:random')).toBe(false);

    for (let i = 0; i < nonRandom.length; i++) {
      const sc = nonRandom[i];
      const item = scenarioItems[i];
      expect(item.id).toBe(`scenario:${sc.id}`);
      expect(item.category).toBe('Scenarios');
      expect(item.title).toBe(`Launch Scenario: ${sc.name}`);
      expect(item.subtitle).toBe(sc.description);
      expect(item.keywords).toEqual(['scenario', 'map', sc.id, sc.name]);

      // Searchable via filterCommandItems
      const matches = filterCommandItems(items, `scenario ${sc.id}`);
      expect(matches.some((m) => m.id === item.id)).toBe(true);

      item.run();
    }
    expect(loadedIds).toEqual(nonRandom.map((s) => s.id));

    // 2. Fallback via app.newGame + toast when loadScenario is absent
    const newGameCalls = [];
    const newGameToasts = [];
    const appWithNewGame = makeMockApp();
    appWithNewGame.newGame = (opts) => {
      newGameCalls.push(opts);
      return Promise.resolve();
    };
    appWithNewGame.toast = (msg, kind) => newGameToasts.push({ msg, kind });

    const newGameItems = collectCommandPaletteItems(appWithNewGame).filter((it) => it.category === 'Scenarios');
    newGameItems[0].run();
    expect(newGameCalls.length).toBe(1);
    expect(newGameCalls[0].scenario).toBe(nonRandom[0].id);
    expect(newGameToasts[0]).toEqual({ msg: `Switching to ${nonRandom[0].name}...`, kind: 'info' });

    // 3. Fallback via openTitleMenu / open('newGame') + toast when neither loadScenario nor newGame exists
    const fallbackToasts = [];
    const appFallback = makeMockApp();
    appFallback.toast = (msg, kind) => fallbackToasts.push({ msg, kind });
    const fallbackItems = collectCommandPaletteItems(appFallback).filter((it) => it.category === 'Scenarios');
    fallbackItems[0].run();
    expect(appFallback.calls.openedWindows).toContain('newGame');
    expect(fallbackToasts[0]).toEqual({ msg: `Switching to ${nonRandom[0].name}...`, kind: 'info' });

    // 4. Safe with openTitleMenu hook and with null app in headless Node
    let titleMenuOpened = 0;
    const appTitleMenu = { openTitleMenu: () => { titleMenuOpened++; }, toast: () => {} };
    collectCommandPaletteItems(appTitleMenu).filter((it) => it.category === 'Scenarios')[0].run();
    expect(titleMenuOpened).toBe(1);

    const nullAppItems = collectCommandPaletteItems(null).filter((it) => it.category === 'Scenarios');
    expect(nullAppItems.length).toBe(nonRandom.length);
    for (const it of nullAppItems) it.run();
  });
});

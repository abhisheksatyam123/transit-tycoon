/**
 * Wave 25 Developer Agent 2 tests:
 *  - Scenario Editor option alignment ('medium', 'north', 'south,east', 'veryRough'/'verySmooth')
 *  - New Game non-square heightmap rotation safety & fixed 512x512 stress scenario dimensions
 *  - WASD camera pan preserved (Station/Signal tools off unmodified 's', Tab/[ ]/Shift+S cycling, Utility/Conduit Tab/[ ]/X)
 *  - Editable/contentEditable guards, Alt+1..6 in RESERVED_COMBOS, Era Dispatch modal key trap, Command Palette panel/Escape trap
 *  - Multi-touch pointer capture / pinch panMoved+follow(null) / 2->1 pan continuity, right-drag pan vs stationary cancel, blur cancel, diagonal WASD normalization
 *  - Quick Start Guide Nation Mode branch, stage===3 Republic utilities (incl. heat_exchanger/sewage_plant), lensDock sync, Alt+1..6 hint
 *  - Republic Dispatches Day-1 winter_heating_crisis & civic_pride_surge suppression + {x,y} click-to-jump coordinates
 *  - Nation Chronicle (year, month, day) sorting + month names, storyBook nationMilestonesUnlocked, news monotonic non-enumerable id
 */
import { describe, test, expect, afterEach } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createMap, generateTerrain, waterBorderMask } from '../js/simulation/map.js';
import { makeRng } from '../js/simulation/rng.js';
import { openNewGame } from '../js/ui/windows/newGame.js';
import { createStationTool } from '../js/ui/tools/station.js';
import { createSignalTool } from '../js/ui/tools/signal.js';
import { createUtilityLinkTool } from '../js/ui/tools/utilityLink.js';
import { createConduitTool } from '../js/ui/tools/conduit.js';
import { RESERVED_COMBOS, bindProblem, isEditableTarget } from '../js/ui/hotkeys.js';
import { isTypingTarget, runFixedShortcut } from '../js/input/fixedShortcuts.js';
import { openEraDispatchModal, closeEraDispatchModal, isEraDispatchModalOpen } from '../js/ui/windows/eraDispatchModal.js';
import { createCommandPalette } from '../js/ui/commandPalette.js';
import { createLensDock } from '../js/ui/lensDock.js';
import { setupInput } from '../js/input/input.js';
import {
  getQuickStartSteps,
  detectCompletedSteps,
  isNationQuickStart,
  NATION_QUICK_START_STEPS,
  REPUBLIC_QUICK_START_STEPS,
} from '../js/ui/quickStartGuide.js';
import { emitFoundingDispatch, tickRepublicDispatches } from '../js/simulation/republicDispatches.js';
import { summarizeNationChronicle, renderChroniclePane } from '../js/ui/windows/nationChronicleTab.js';
import { pushNews } from '../js/simulation/news.js';

class MockNode {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.id = '';
    this.type = '';
    this.value = '';
    this.title = '';
    this.checked = false;
    this.disabled = false;
    this.hidden = false;
    this.isContentEditable = false;
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this.children = [];
    this.parentNode = null;
    this._classes = new Set();
    this._listeners = new Map();
    this._captureListeners = new Map();
    this._text = '';
    this.focused = false;
    this.classList = {
      add: (...cs) => { for (const c of cs) this._classes.add(c); },
      remove: (...cs) => { for (const c of cs) this._classes.delete(c); },
      contains: (c) => this._classes.has(c),
      toggle: (c, force) => {
        const on = force === undefined ? !this._classes.has(c) : !!force;
        if (on) this._classes.add(c);
        else this._classes.delete(c);
        return on;
      },
    };
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
  get firstChild() { return this.children[0] || null; }
  get options() { return this.children.filter((c) => c.tagName === 'OPTION'); }
  get textContent() {
    return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text;
  }
  set textContent(v) {
    this._text = String(v ?? '');
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === 'value') this.value = String(v);
    if (k === 'disabled') this.disabled = v !== false && v !== 'false';
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(ch) {
    if (ch && typeof ch === 'object') {
      if (ch.parentNode && ch.parentNode !== this) ch.parentNode.removeChild(ch);
      ch.parentNode = this;
      this.children.push(ch);
    }
    return ch;
  }
  append(...items) {
    for (const it of items) {
      if (it instanceof MockNode) this.appendChild(it);
      else if (it !== null && it !== undefined) {
        const t = new MockNode('#TEXT');
        t._text = String(it);
        this.appendChild(t);
      }
    }
  }
  removeChild(ch) {
    const i = this.children.indexOf(ch);
    if (i >= 0) {
      this.children.splice(i, 1);
      ch.parentNode = null;
    }
    return ch;
  }
  contains(node) {
    if (node === this) return true;
    for (const c of this.children) {
      if (c && typeof c.contains === 'function' && c.contains(node)) return true;
    }
    return false;
  }
  focus() { this.focused = true; if (globalThis.document) globalThis.document.activeElement = this; }
  setPointerCapture(id) { (this._captured ||= []).push(id); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; }
  addEventListener(type, fn, capture = false) {
    const map = capture ? this._captureListeners : this._listeners;
    if (!map.has(type)) map.set(type, []);
    map.get(type).push(fn);
  }
  removeEventListener(type, fn, capture = false) {
    const map = capture ? this._captureListeners : this._listeners;
    const arr = map.get(type);
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }
  dispatch(type, init = {}, capture = false) {
    const ev = {
      type,
      target: this,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      repeat: false,
      button: 0,
      pointerType: 'mouse',
      pointerId: 1,
      clientX: 0,
      clientY: 0,
      defaultPrevented: false,
      propagationStopped: false,
      immediatePropagationStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      stopImmediatePropagation() { this.immediatePropagationStopped = true; this.propagationStopped = true; },
      ...init,
    };
    const map = capture ? this._captureListeners : this._listeners;
    for (const fn of [...(map.get(type) || [])]) {
      fn(ev);
      if (ev.immediatePropagationStopped) break;
    }
    return ev;
  }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this);
    for (const c of this.children) if (c instanceof MockNode) c.findAll(pred, out);
    return out;
  }
  querySelectorAll() {
    return this.findAll((n) => n.tagName === 'BUTTON' && !n.disabled);
  }
}

function installMockDom() {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  const prevWin = globalThis.window;
  globalThis.Node = MockNode;
  const body = new MockNode('body');
  const win = new MockNode('window');
  globalThis.window = win;
  globalThis.document = {
    body,
    activeElement: null,
    createElement: (tag) => new MockNode(tag),
    createTextNode: (t) => { const n = new MockNode('#TEXT'); n._text = String(t); return n; },
    getElementById: () => null,
    querySelector: () => null,
  };
  return () => {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
    globalThis.window = prevWin;
  };
}

describe('Wave 25 — 1. Scenario Editor, Map Smoothness & New Game', () => {
  test('scenarioEditor.js uses medium/north/south,east and map.js supports veryRough/verySmooth', () => {
    const src = readFileSync('js/ui/windows/scenarioEditor.js', 'utf8');
    const seaBlock = src.slice(src.indexOf('const SEA_OPTS'), src.indexOf('const RIVERS_OPTS'));
    expect(seaBlock).toContain("['medium', 'Medium']");
    expect(seaBlock).not.toContain("'flowing'");
    const townSizeIdx = src.indexOf('const townSize');
    const townSizeBlock = src.slice(townSizeIdx, townSizeIdx + 350);
    expect(townSizeBlock).toContain("['medium', 'Medium']");
    expect(townSizeBlock).not.toContain("'flowing'");
    expect(src).toContain("['north', 'North edge']");
    expect(src).toContain("['south,east', 'South & East']");
    expect(src).not.toContain("['ne', 'NE edge']");

    expect(waterBorderMask('south,east', 1)).toBe(2 | 4);
    expect(waterBorderMask('north', 1)).toBe(1);

    const mVeryRough = createMap(24, 24);
    const mNormal = createMap(24, 24);
    const mVerySmooth = createMap(24, 24);
    generateTerrain(mVeryRough, makeRng(42), { smoothness: 'veryRough' });
    generateTerrain(mNormal, makeRng(42), { smoothness: 'normal' });
    generateTerrain(mVerySmooth, makeRng(42), { smoothness: 'verySmooth' });
    const hVR = mVeryRough.tiles.map((t) => t.height).join(',');
    const hN = mNormal.tiles.map((t) => t.height).join(',');
    const hVS = mVerySmooth.tiles.map((t) => t.height).join(',');
    expect(hVR).not.toBe(hN);
    expect(hVS).not.toBe(hN);
  });

  test('newGame.js disables swap rotations for non-square maps, guards launchGame, and shows 512x512 for stress_l', async () => {
    const restore = installMockDom();
    try {
      let launchedOpts = null;
      let builtBody = null;
      const app = {
        wm: {
          windows: new Map(),
          close() {},
          open(_id, cfg) {
            builtBody = new MockNode('div');
            cfg.build(builtBody, { close() {} });
            return { body: builtBody };
          },
        },
        async newGame(opts) { launchedOpts = opts; },
        open() {},
        toast() {},
      };
      openNewGame(app);
      // Wait for async loadScenarios() microtask
      await new Promise((r) => setTimeout(r, 20));

      const selects = builtBody.findAll((n) => n.tagName === 'SELECT');
      const scenarioSel = selects.find((s) => s.options.some((o) => o.value === 'random') || s.children.some((c) => c.tagName === 'OPTGROUP'));
      const sizeSel = selects.find((s) => s.options.some((o) => o.value === '64') && s.options.some((o) => o.value === '192'));
      const heightSel = selects.find((s) => s.getAttribute('aria-label') === 'Map height');
      const rotSel = selects.find((s) => s.options.some((o) => o.value === 'rot90'));

      expect(sizeSel).toBeTruthy();
      expect(heightSel).toBeTruthy();
      expect(rotSel).toBeTruthy();

      // Switch to non-square (96 x 64) after selecting rot90
      rotSel.value = 'rot90';
      heightSel.value = '64';
      heightSel.dispatch('change');
      expect(rotSel.value).toBe('none');
      expect(rotSel.options.find((o) => o.value === 'rot90').disabled).toBe(true);
      expect(rotSel.options.find((o) => o.value === 'rot270').disabled).toBe(true);
      expect(rotSel.options.find((o) => o.value === 'transpose').disabled).toBe(true);
      expect(rotSel.options.find((o) => o.value === 'antiTranspose').disabled).toBe(true);
      expect(rotSel.options.find((o) => o.value === 'flipX').disabled).toBe(false);

      // Even if a caller forces rot90 on non-square before clicking Start, launchGame guards it
      rotSel.value = 'rot90';
      const startBtn = builtBody.findAll((n) => n.tagName === 'BUTTON' && n.textContent === 'Start new game')[0];
      startBtn.dispatch('click');
      await new Promise((r) => setTimeout(r, 10));
      expect(launchedOpts).toBeTruthy();
      expect(launchedOpts.width).toBe(96);
      expect(launchedOpts.height).toBe(64);
      expect(launchedOpts.mapgen?.heightmapRotation).toBeUndefined();

      // Select stress_l -> displays fixed 512 x 512 dimensions
      scenarioSel.value = 'stress_l';
      scenarioSel.dispatch('change');
      expect(sizeSel.value).toBe('512');
      expect(sizeSel.disabled).toBe(true);
      expect(heightSel.disabled).toBe(true);
      expect(sizeSel.options.some((o) => o.value === '512' && o.textContent.includes('512 × 512'))).toBe(true);
    } finally {
      restore();
    }
  });
});

describe('Wave 25 — 2. Input, WASD Preservation, Modals, Palette & Multi-Touch', () => {
  afterEach(() => {
    closeEraDispatchModal();
  });

  test('Station and Signal tools never hijack unmodified s (WASD); Tab / Shift+S / [ ] cycle instead', () => {
    const app = {
      game: {
        state: { date: { year: 1980 }, map: { width: 16, height: 16, tiles: [] } },
        buildSignal: () => ({ ok: true, cost: 100 }),
        buildRailStation: () => ({ ok: true, cost: 100 }),
      },
      renderer: { overlay: {} },
      ui: { updateHint() {} },
      exec() {},
      toast() {},
    };
    const st = createStationTool(app);
    const initialStyle = st.getOptions().style;
    expect(st.key({ key: 's', shiftKey: false })).toBe(false);
    expect(st.key({ key: 'S', shiftKey: false })).toBe(false);
    expect(st.getOptions().style).toBe(initialStyle);
    expect(st.key({ key: 'Tab' })).toBe(true);

    const sig = createSignalTool(app);
    expect(sig.getKind()).toBe('block');
    expect(sig.key({ key: 's', shiftKey: false })).toBe(false);
    expect(sig.key({ key: 'S', shiftKey: false })).toBe(false);
    expect(sig.getKind()).toBe('block');
    expect(sig.key({ key: 'Tab' })).toBe(true);
    expect(sig.getKind()).toBe('oneway');
    expect(sig.key({ key: '[' })).toBe(true);
    expect(sig.getKind()).toBe('block');
    expect(sig.key({ key: ']' })).toBe(true);
    expect(sig.getKind()).toBe('oneway');
    expect(sig.key({ key: 'S', shiftKey: true })).toBe(true);
    expect(sig.getKind()).toBe('path');

    const util = createUtilityLinkTool(app);
    expect(util.kind).toBe('power_line');
    expect(util.key({ key: 'Tab' })).toBe(true);
    expect(util.kind).toBe('water_pipe');
    expect(util.key({ key: '[' })).toBe(true);
    expect(util.kind).toBe('power_line');

    const cond = createConduitTool(app);
    expect(cond.kind).toBe('conveyor');
    expect(cond.key({ key: 'Tab' })).toBe(true);
    expect(cond.kind).toBe('pipeline');
    expect(cond.key({ key: ']' })).toBe(true);
    expect(cond.kind).toBe('conveyor');
  });

  test('isEditableTarget and isTypingTarget guard contentEditable elements; Alt+1..6 are in RESERVED_COMBOS', () => {
    const editable = { tagName: 'DIV', isContentEditable: true };
    const plain = { tagName: 'DIV', isContentEditable: false };
    expect(isEditableTarget(editable)).toBe(true);
    expect(isEditableTarget(plain)).toBe(false);
    expect(isTypingTarget(editable)).toBe(true);
    expect(isTypingTarget(plain)).toBe(false);
    let paused = false;
    expect(runFixedShortcut({ togglePause: () => { paused = true; } }, 'f1', { target: editable })).toBe(false);
    expect(paused).toBe(false);

    for (let i = 1; i <= 6; i++) {
      expect(RESERVED_COMBOS).toContain(`alt+${i}`);
      expect(bindProblem(`alt+${i}`)).not.toBeNull();
    }
  });

  test('eraDispatchModal stops key propagation while open and gates lensDock Alt+1..6', () => {
    const restore = installMockDom();
    try {
      const renderer = { overlay: {} };
      const app = { game: { state: { date: { year: 1965 } } }, renderer, open() {} };
      const viewport = new MockNode('div');
      const dock = createLensDock(viewport, app);
      expect(typeof dock.sync).toBe('function');

      expect(isEraDispatchModalOpen()).toBe(false);
      openEraDispatchModal(app, { age: { id: 'steam_age', roman: 'II', name: 'Steam Age' } });
      expect(isEraDispatchModalOpen()).toBe(true);

      // Ordinary key while modal is open stops propagation
      const ev = globalThis.window.dispatch('keydown', { key: 'w' }, true);
      expect(ev.propagationStopped).toBe(true);

      // Alt+1 in lensDock is gated while Era Dispatch modal is open
      globalThis.window.dispatch('keydown', { key: '1', code: 'Digit1', altKey: true });
      expect(renderer.overlay.utilityMode).toBeUndefined();

      closeEraDispatchModal();
      expect(isEraDispatchModalOpen()).toBe(false);
      dock.destroy();
    } finally {
      restore();
    }
  });

  test('commandPalette traps Escape and navigation keys at panel capture level with stopPropagation', () => {
    const restore = installMockDom();
    try {
      const app = { game: { state: { towns: [], stations: [] } }, open() {} };
      const host = new MockNode('div');
      const pal = createCommandPalette(app, host);
      pal.open('');
      expect(pal.isOpen()).toBe(true);

      const backdrop = pal.el;
      const panel = backdrop.children[0];

      const downEv = panel.dispatch('keydown', { key: 'ArrowDown' }, true);
      expect(downEv.defaultPrevented).toBe(true);
      expect(downEv.propagationStopped).toBe(true);

      const escEv = panel.dispatch('keydown', { key: 'Escape' }, true);
      expect(escEv.defaultPrevented).toBe(true);
      expect(escEv.propagationStopped).toBe(true);
      expect(pal.isOpen()).toBe(false);

      pal.destroy();
    } finally {
      restore();
    }
  });

  test('input.js: multi-touch capture/pinch/2->1 pan, right-drag vs click cancel, blur cancel, diagonal WASD norm', () => {
    const restore = installMockDom();
    try {
      const pans = [];
      let followCalls = 0;
      let cancelCalls = 0;
      const tool = {
        move() {}, down() {}, up() {},
        cancel() { cancelCalls++; },
      };
      const app = {
        game: { inBounds: () => true, state: { map: { width: 64, height: 64, tiles: [] } } },
        toasts: { setCursor() {} },
        renderer: {
          pickTile: () => ({ x: 5, y: 5 }),
          pickVehicle: () => null,
          labelHits: [],
          overlay: {},
          camera: {
            pan(dx, dy) { pans.push({ dx, dy }); },
            zoomAt() {},
          },
        },
        follow() { followCalls++; },
        open() {},
        inspectTile() {},
        wm: { closeTop: () => false },
        selectStation() {},
        tool,
        setTool(t) { if (this.tool) this.tool.cancel(); this.tool = t; },
      };
      const canvas = new MockNode('canvas');
      const ctrl = setupInput(app, canvas, {});

      // Multi-touch: both touch pointers captured before 2-finger early return
      canvas.dispatch('pointerdown', { pointerType: 'touch', pointerId: 10, clientX: 100, clientY: 100 });
      canvas.dispatch('pointerdown', { pointerType: 'touch', pointerId: 11, clientX: 200, clientY: 100 });
      expect(canvas._captured).toContain(10);
      expect(canvas._captured).toContain(11);

      // Pinch calls follow(null)
      canvas.dispatch('pointermove', { pointerType: 'touch', pointerId: 11, clientX: 240, clientY: 100 });
      expect(followCalls).toBeGreaterThanOrEqual(1);

      // Lifting 1 of 2 fingers preserves panning = true
      canvas.dispatch('pointerup', { pointerType: 'touch', pointerId: 11, clientX: 240, clientY: 100 });
      const pansBefore = pans.length;
      canvas.dispatch('pointermove', { pointerType: 'touch', pointerId: 10, clientX: 130, clientY: 120 });
      expect(pans.length).toBe(pansBefore + 1);
      canvas.dispatch('pointerup', { pointerType: 'touch', pointerId: 10, clientX: 130, clientY: 120 });

      // Right-drag pans seamlessly and keeps active tool
      canvas.dispatch('pointerdown', { button: 2, pointerId: 2, clientX: 50, clientY: 50 });
      canvas.dispatch('pointermove', { button: 2, pointerId: 2, clientX: 90, clientY: 50 });
      canvas.dispatch('pointerup', { button: 2, pointerId: 2, clientX: 90, clientY: 50 });
      expect(app.tool).toBe(tool);

      // Stationary right-click (panMoved < 4) cancels tool on pointerup
      canvas.dispatch('pointerdown', { button: 2, pointerId: 3, clientX: 50, clientY: 50 });
      canvas.dispatch('pointerup', { button: 2, pointerId: 3, clientX: 51, clientY: 50 });
      expect(app.tool).toBe(null);

      // Blur calls tool.cancel() without clearing app.tool
      app.tool = tool;
      const beforeCancel = cancelCalls;
      globalThis.window.dispatch('blur');
      expect(app.tool).toBe(tool);
      expect(cancelCalls).toBe(beforeCancel + 1);

      // Diagonal WASD vector normalized by 1 / Math.SQRT2
      pans.length = 0;
      globalThis.window.dispatch('keydown', { key: 'w' });
      globalThis.window.dispatch('keydown', { key: 'd' });
      ctrl.update(1);
      expect(pans.length).toBe(1);
      const mag = Math.hypot(pans[0].dx, pans[0].dy);
      expect(Math.abs(mag - 700)).toBeLessThan(1e-6);
    } finally {
      restore();
    }
  });
});

describe('Wave 25 — 3. Quick Start, Republic Dispatches, Chronicle & News', () => {
  test('quickStartGuide branches to Nation Mode, requires stage===3 utilities, supports heat_exchanger/sewage_plant, syncs lensDock, and hints Alt+1..6', () => {
    const nationGame = {
      state: {
        nation: { enabled: true, era: 'stone_age', unlocked: ['foraging_stone'] },
        nationBuildings: [{ buildingId: 'timber_camp', stage: 3 }],
      },
    };
    expect(isNationQuickStart(nationGame)).toBe(true);
    expect(getQuickStartSteps(nationGame)).toBe(NATION_QUICK_START_STEPS);
    expect(detectCompletedSteps(nationGame)).toContain('nat_extractor');

    const repUnderConstruction = {
      state: {
        settings: { republicMode: true },
        cityBuildings: [
          { buildingId: 'cottage', category: 'residential', stage: 2 },
          { buildingId: 'coal_power_plant', stage: 3 },
          { buildingId: 'sewage_plant', stage: 3 },
          { buildingId: 'heat_exchanger', stage: 3 },
        ],
      },
    };
    expect(detectCompletedSteps(repUnderConstruction)).not.toContain('rep_starter_utilities');

    repUnderConstruction.state.cityBuildings[0].stage = 3;
    expect(detectCompletedSteps(repUnderConstruction)).toContain('rep_starter_utilities');

    let synced = 0;
    const mockApp = { renderer: { overlay: {} }, lensDock: { sync() { synced++; } }, open() {} };
    REPUBLIC_QUICK_START_STEPS.find((s) => s.id === 'rep_deposits_trade').action(mockApp);
    expect(mockApp.renderer.overlay.deposits).toBe(true);
    expect(synced).toBe(1);

    const watchStep = REPUBLIC_QUICK_START_STEPS.find((s) => s.id === 'rep_watch_issues');
    expect(watchStep.hint).toContain('Alt+1..6');
  });

  test('republicDispatches suppresses Day-1 winter_heating_crisis/civic_pride_surge without completed residential and attaches {x,y} jump coords', () => {
    const state = {
      tick: 1,
      date: { year: 1960, month: 11, day: 1 },
      settings: { republicMode: true },
      news: [],
      cityBuildings: [],
      towns: [{ name: 'Novograd', x: 30, y: 40 }],
      customs: { houses: [{ x: 2, y: 15 }], queue: { throttledUnits: 25 } },
      citizenNeeds: { winter: true, heatingRatio: 0.1, productivityFactor: 0.95 },
    };

    const founding = emitFoundingDispatch(state);
    expect(founding.x).toBe(2);
    expect(founding.y).toBe(15);

    const day1 = tickRepublicDispatches(state);
    const day1Ids = day1.map((d) => d.id);
    expect(day1Ids).not.toContain('winter_heating_crisis');
    expect(day1Ids).not.toContain('civic_pride_surge');
    expect(day1Ids).toContain('customs_border_gridlock');
    expect(day1.find((d) => d.id === 'customs_border_gridlock').x).toBe(2);

    // Add completed unheated residential -> both winter_heating_crisis and civic_pride_surge fire with coords
    state.cityBuildings.push({ id: 1, buildingId: 'cottage', category: 'residential', stage: 3, originX: 44, originY: 55, heated: false });
    state.date = { year: 1960, month: 11, day: 2 };
    const day2 = tickRepublicDispatches(state);
    const winterCrisis = day2.find((d) => d.id === 'winter_heating_crisis');
    const civicPride = day2.find((d) => d.id === 'civic_pride_surge');
    expect(winterCrisis).toBeTruthy();
    expect(winterCrisis.x).toBe(44);
    expect(winterCrisis.y).toBe(55);
    expect(civicPride).toBeTruthy();
    expect(civicPride.x).toBe(30);
    expect(civicPride.y).toBe(40);
  });

  test('nationChronicleTab sorts by (year, month, day) and renders month names; storyBook uses nationMilestonesUnlocked; news assigns non-enumerable monotonic id', () => {
    const restore = installMockDom();
    try {
      const state = {
        nation: { enabled: true, era: 'bronze_iron', unlocked: [] },
        nationMilestonesUnlocked: ['first_extractor', 'first_housing'],
        nationChronicle: [
          { id: 'first_extractor', title: 'Early', summary: 'Jan', year: 1950, month: 0, day: 25, eraId: 'stone_age', rpBonus: 10 },
          { id: 'first_housing', title: 'Later', summary: 'Mar', year: 1950, month: 2, day: 5, eraId: 'stone_age', rpBonus: 10 },
        ],
      };
      const summary = summarizeNationChronicle(state);
      expect(summary.entries.map((e) => e.id)).toEqual(['first_housing', 'first_extractor']);

      const container = new MockNode('div');
      renderChroniclePane(container, state);
      expect(container.textContent).toContain('Year 1950, Mar Day 5');
      expect(container.textContent).toContain('Year 1950, Jan Day 25');

      const storySrc = readFileSync('js/ui/windows/storyBook.js', 'utf8');
      expect(storySrc).toContain('st?.nationMilestonesUnlocked');
      expect(storySrc).not.toContain('st?.nationMilestones)');

      const newsState = { tick: 10, date: { year: 1950, month: 0, day: 1 }, news: [] };
      const n1 = pushNews(newsState, 'First', 'info');
      const n2 = pushNews(newsState, 'Second', 'good');
      expect(n1.id).toBe(1);
      expect(n2.id).toBe(2);
      expect(Object.keys(n1)).not.toContain('id');
    } finally {
      restore();
    }
  });
});

/**
 * Regression tests for App.exec call sites:
 *  1. Static source check: no `app.exec(() =>` closure arguments under js/ui,
 *     and no `app.exec(res, '` string-option arguments under js/ui.
 *  2. Behavioral tests: contracts, supplyChain (research), constructionManager (pause/resume/rush/cancel),
 *     cityBuilding tools, and trafficInfra tools pass command results and options objects to App.prototype.exec.
 */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { App } from '../js/ui/app.js';
import { Game } from '../js/simulation/game.js';
import { setSetting } from '../js/simulation/settings.js';
import { openContracts } from '../js/ui/windows/contracts.js';
import { openSupplyChainWindow } from '../js/ui/windows/supplyChain.js';
import { openConstructionManager } from '../js/ui/windows/constructionManager.js';
import { createCityBuildingTool, createZoneTool } from '../js/ui/tools/cityBuilding.js';
import {
  createRoundaboutTool,
  createInterchangeTool,
  createTrafficLightsTool,
  createRoundaboutSizedTool,
  createCloverleafTool,
  createTrumpetTool,
  createAddLaneTool,
  createRemoveLaneTool,
} from '../js/ui/tools/trafficInfra.js';
import { flatGame } from './helpers.js';

class FakeNode {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this._classes = new Set();
    this._text = '';
    this._listeners = {};
    this.onclick = null;
    this.ondblclick = null;
    this.classList = {
      add: (c) => this._classes.add(c),
      remove: (c) => this._classes.delete(c),
      contains: (c) => this._classes.has(c),
      toggle: (c, on) => {
        const v = on === undefined ? !this._classes.has(c) : !!on;
        if (v) this._classes.add(c); else this._classes.delete(c);
        return v;
      },
    };
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get title() { return this.attrs.title || ''; }
  set title(v) { this.attrs.title = String(v); }
  get firstChild() { return this.children[0] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.children.indexOf(this);
    return i >= 0 && i + 1 < this.parentNode.children.length ? this.parentNode.children[i + 1] : null;
  }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; }
  set textContent(v) { this._text = String(v); for (const c of this.children) c.parentNode = null; this.children = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) { return this.insertBefore(c, null); }
  append(...items) {
    for (const item of items) {
      if (item === null || item === undefined || item === false) continue;
      this.appendChild(item instanceof FakeNode ? item : globalThis.document.createTextNode(String(item)));
    }
  }
  replaceChildren(...items) {
    for (const c of this.children) c.parentNode = null;
    this.children = [];
    this.append(...items);
  }
  insertBefore(c, ref) {
    if (c.parentNode) c.parentNode.removeChild(c);
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
    c.parentNode = this;
    return c;
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  querySelector(sel) {
    if (sel.startsWith(':scope > .')) {
      const cls = sel.slice(':scope > .'.length);
      return this.children.find((c) => c.classList.contains(cls)) || null;
    }
    const pred = sel.startsWith('.') ? (n) => n.classList.contains(sel.slice(1)) : (n) => n.tagName === sel.toUpperCase();
    for (const c of this.children) {
      if (pred(c)) return c;
      const found = c.querySelector(sel);
      if (found) return found;
    }
    return null;
  }
  addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this._listeners[type] = (this._listeners[type] || []).filter((f) => f !== fn); }
  click() {
    if (typeof this.onclick === 'function') this.onclick({ type: 'click', target: this });
    for (const fn of this._listeners.click || []) fn({ type: 'click', target: this });
  }
}

function findAll(node, pred, out = []) {
  for (const c of node.children) {
    if (pred(c)) out.push(c);
    findAll(c, pred, out);
  }
  return out;
}

function installFakeDom() {
  globalThis.Node = FakeNode;
  const body = new FakeNode('body');
  globalThis.document = {
    body,
    documentElement: new FakeNode('html'),
    createElement: (t) => new FakeNode(t),
    createTextNode: (t) => { const n = new FakeNode('#text'); n._text = String(t); return n; },
  };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
}

function uninstallFakeDom() {
  delete globalThis.Node;
  delete globalThis.document;
  delete globalThis.localStorage;
}

function walkJsFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walkJsFiles(full, out);
    else if (full.endsWith('.js')) out.push(full);
  }
  return out;
}

function makeFakeApp(game) {
  const toasts = [];
  const execCalls = [];
  const bodies = new Map();
  const app = {
    game,
    toasts: {
      show(text, kind, opts) {
        toasts.push({ text, kind, opts });
      },
    },
    toast(text, kind = 'info', nearCursor = false, ms) {
      toasts.push({ text, kind, nearCursor, ms });
    },
    renderer: {
      overlay: {},
      floatingTexts: [],
      addFloatingText(x, y, text, color) {
        this.floatingTexts.push({ x, y, text, color });
      },
      invalidateGround() {},
    },
    minimap: { lastBase: 0 },
    ui: { updateHint() {}, refreshToolbar() {} },
    wm: {
      open(id, opts) {
        const body = new FakeNode('div');
        const refresh = opts.build(body);
        bodies.set(id, { body, refresh, opts });
        if (typeof refresh === 'function') refresh();
        return { id, body, refresh };
      },
      updateAll() {},
    },
    centerOn() {},
    setTool() {},
    exec(res, o) {
      execCalls.push({ res, o });
      return App.prototype.exec.call(this, res, o);
    },
  };
  return { app, toasts, execCalls, bodies };
}

describe('static checks for App.exec call sites under js/ui', () => {
  test('no js/ui file passes a closure or string options to app.exec', () => {
    const uiDir = new URL('../js/ui', import.meta.url).pathname;
    const files = walkJsFiles(uiDir);
    expect(files.length).toBeGreaterThan(10);

    const closureOffenders = [];
    const stringOptionOffenders = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      const rel = file.slice(uiDir.length + 1);
      if (src.includes('app.exec(() =>') || /\bexec\(\s*\(\s*\)\s*=>/.test(src)) {
        closureOffenders.push(rel);
      }
      if (src.includes("app.exec(res, '") || src.includes('app.exec(res, "') || /\bapp\.exec\(\s*[A-Za-z_$][\w$.]*\s*,\s*['"]/.test(src)) {
        stringOptionOffenders.push(rel);
      }
    }
    expect(closureOffenders).toEqual([]);
    expect(stringOptionOffenders).toEqual([]);
  });
});

describe('behavioral App.exec wiring', () => {
  beforeEach(installFakeDom);
  afterEach(uninstallFakeDom);

  test('contracts window Accept button passes acceptContract result to app.exec', () => {
    const g = Game.create({ seed: 3, width: 48, height: 48, townCount: 4, industryCount: 6, settings: { contracts: true } });
    g.stepDays(125);
    const offersBefore = g.listContracts().offers.length;
    expect(offersBefore).toBeGreaterThan(0);

    const { app, toasts, execCalls, bodies } = makeFakeApp(g);
    openContracts(app);
    const { body } = bodies.get('contracts');
    const acceptBtns = findAll(body, (n) => n.tagName === 'BUTTON' && n.textContent === 'Accept');
    expect(acceptBtns.length).toBe(offersBefore);

    acceptBtns[0].click();

    expect(execCalls.length).toBe(1);
    expect(typeof execCalls[0].res).toBe('object');
    expect(execCalls[0].res.ok).toBe(true);
    expect(g.listContracts().active.length).toBe(1);
    expect(toasts.some((t) => t.kind === 'error' && t.text === 'Not possible')).toBe(false);
  });

  test('supplyChain window selectResearch passes result to app.exec and only toasts success when exec returns true', () => {
    const g = flatGame();
    const { app, toasts, execCalls, bodies } = makeFakeApp(g);
    openSupplyChainWindow(app);
    const { body, refresh } = bodies.get('supplyChain');

    // Switch to Tech Tree & Research tab
    const researchTabBtn = findAll(body, (n) => n.tagName === 'BUTTON' && n.textContent === 'Tech Tree & Research')[0];
    expect(researchTabBtn).toBeDefined();
    researchTabBtn.click();
    refresh();

    const availableCards = findAll(body, (n) => n.tagName === 'BUTTON' && !n.disabled && typeof n.onclick === 'function');
    expect(availableCards.length).toBeGreaterThan(0);

    // Success case: clicking an available tech calls selectResearch and passes result object to app.exec
    availableCards[0].click();
    expect(execCalls.length).toBe(1);
    expect(typeof execCalls[0].res).toBe('object');
    expect(execCalls[0].res.ok).toBe(true);
    expect(g.state.research.activeTechId).toBeTruthy();
    expect(toasts.some((t) => t.kind === 'info' && t.text.startsWith('Researching '))).toBe(true);
    expect(toasts.some((t) => t.kind === 'error')).toBe(false);

    // Failure case: when selectResearch fails on an available card, app.exec returns false and does NOT falsely toast success
    toasts.length = 0;
    const origSelect = g.selectResearch.bind(g);
    g.selectResearch = () => ({ ok: false, error: 'Prerequisites not met' });
    const nextAvailable = availableCards[1] || availableCards[0];
    nextAvailable.click();
    g.selectResearch = origSelect;

    expect(execCalls.length).toBe(2);
    expect(execCalls[1].res).toEqual({ ok: false, error: 'Prerequisites not met' });
    expect(toasts.filter((t) => t.kind === 'error').map((t) => t.text)).toEqual(['Prerequisites not met']);
    expect(toasts.some((t) => t.text.startsWith('Researching ') || t.text.startsWith('Unlocked '))).toBe(false);
  });

  test('constructionManager window Pause/Resume/Rush/Cancel buttons pass command results to app.exec', () => {
    const g = flatGame();
    setSetting(g.state, 'stagedConstruction', true);
    const q1 = g.queueConstructionJob({ kind: 'road', layer: 'road', x0: 10, y0: 20, x1: 14, y1: 20 });
    expect(q1.ok).toBe(true);

    const { app, toasts, execCalls, bodies } = makeFakeApp(g);
    openConstructionManager(app);
    const { body, refresh } = bodies.get('construction');

    const crewsTabBtn = findAll(body, (n) => n.tagName === 'BUTTON' && n.textContent.startsWith('Active Crews'))[0];
    expect(crewsTabBtn).toBeDefined();
    crewsTabBtn.click();
    refresh();

    const findJobBtn = (label) => findAll(body, (n) => n.tagName === 'BUTTON' && n.textContent === label)[0];

    // Pause
    findJobBtn('Pause').click();
    expect(execCalls.at(-1).res.ok).toBe(true);
    expect(g.listConstructionJobs().jobs[0].status).toBe('paused');

    // Resume
    refresh();
    findJobBtn('Resume').click();
    expect(execCalls.at(-1).res.ok).toBe(true);
    expect(g.listConstructionJobs().jobs[0].status).toBe('active');

    // Rush
    refresh();
    findJobBtn('Rush').click();
    expect(execCalls.at(-1).res.ok).toBe(true);
    expect(g.listConstructionJobs().jobs.length).toBe(0);
    expect(g.listConstructionJobs().completed).toBe(1);

    // Queue another job and Cancel
    const q2 = g.queueConstructionJob({ kind: 'road', layer: 'road', x0: 10, y0: 22, x1: 14, y1: 22 });
    expect(q2.ok).toBe(true);
    refresh();
    findJobBtn('Cancel').click();
    expect(execCalls.at(-1).res.ok).toBe(true);
    expect(g.listConstructionJobs().jobs.length).toBe(0);
    expect(g.listConstructionJobs().canceled).toBe(1);

    expect(toasts.some((t) => t.kind === 'error' && t.text === 'Not possible')).toBe(false);
  });

  test('cityBuilding and trafficInfra tools pass options object { x, y, sound } to app.exec', () => {
    const g = flatGame();
    const { app, execCalls } = makeFakeApp(g);

    const bldgTool = createCityBuildingTool(app);
    bldgTool.down({ x: 15, y: 20 });
    expect(execCalls.at(-1).o).toEqual({ x: 15, y: 20, sound: 'build' });

    const zoneTool = createZoneTool(app, 'R');
    zoneTool.down({ x: 18, y: 20 });
    zoneTool.up({ x: 20, y: 21 });
    expect(execCalls.at(-1).o).toEqual({ x: 20, y: 21, sound: 'build' });

    const infraTools = [
      createRoundaboutTool(app),
      createInterchangeTool(app),
      createTrafficLightsTool(app),
      createRoundaboutSizedTool(app, 2),
      createRoundaboutSizedTool(app, 5),
      createCloverleafTool(app),
      createTrumpetTool(app),
    ];
    for (const tool of infraTools) {
      const before = execCalls.length;
      tool.down({ x: 25, y: 25 });
      expect(execCalls.length).toBe(before + 1);
      expect(execCalls.at(-1).o).toEqual({ x: 25, y: 25, sound: 'build' });
    }
    // lane tools are drag tools (click = one-tile drag): exec runs on release with the drag area
    for (const tool of [createAddLaneTool(app), createRemoveLaneTool(app)]) {
      const before = execCalls.length;
      tool.down({ x: 25, y: 25 });
      expect(execCalls.length).toBe(before);
      tool.up({ x: 25, y: 25 });
      expect(execCalls.length).toBe(before + 1);
      expect(execCalls.at(-1).o).toEqual({ x: 25, y: 25, sound: 'build', area: { x0: 25, y0: 25, x1: 25, y1: 25 } });
    }
  });
});

import { readFileSync as _readContractsSrc } from 'node:fs';
import { test as _t, expect as _e } from 'bun:test';
_t('contracts window empty-offers hint does not tell the player to enable Contracts when it is already on', () => {
  const src = _readContractsSrc(new URL('../js/ui/windows/contracts.js', import.meta.url), 'utf8');
  _e(src).toContain("getSetting(state, 'contracts') ?");
});

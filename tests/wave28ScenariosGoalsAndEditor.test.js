/**
 * Wave 28 Critic 1 fixes: Story Scenarios, Random Goals, Editor Playability & Victory Flow.
 */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { Game, MAPGEN_DEFAULTS } from '../js/simulation/game.js';
import { ensureRandomGoals, randomGoalSnapshot } from '../js/simulation/randomGoals.js';
import { updateDaily } from '../js/simulation/objective.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { buildLine, convertRoad, buildTunnel } from '../js/simulation/cmdTrack.js';
import { upgradeRoadLine } from '../js/simulation/roadTypeBuild.js';
import { roadType } from '../js/config/roadTypes.js';
import { regenerateEditorTerrain } from '../js/simulation/editorGen.js';
import { SCENARIOS } from '../js/simulation/scenarios/index.js';
import { syncEditorBanner, openScenarioEditor } from '../js/ui/windows/scenarioEditor.js';
import { openNewGame } from '../js/ui/windows/newGame.js';
import { openObjective } from '../js/ui/windows/objective.js';
import { collectCommandPaletteItems } from '../js/ui/commandPalette.js';

class FakeNode {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this._classes = new Set();
    this._text = '';
    this._listeners = {};
    this.disabled = false;
    this.checked = false;
    this._value = '';
    this.id = '';
    this.classList = {
      add: (c) => this._classes.add(c),
      remove: (c) => this._classes.delete(c),
      contains: (c) => this._classes.has(c),
      toggle: (c, on) => {
        const v = on === undefined ? !this._classes.has(c) : !!on;
        if (v) this._classes.add(c);
        else this._classes.delete(c);
        return v;
      },
    };
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get value() { return this._value; }
  set value(v) { this._value = String(v); }
  get options() {
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        if (c.tagName === 'OPTION') out.push(c);
        else if (c.tagName === 'OPTGROUP') walk(c);
      }
    };
    walk(this);
    return out;
  }
  get textContent() {
    return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text;
  }
  set textContent(v) {
    this._text = String(v);
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === 'id') this.id = String(v);
    if (k === 'value') this._value = String(v);
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) {
    if (c.parentNode) {
      const idx = c.parentNode.children.indexOf(c);
      if (idx >= 0) c.parentNode.children.splice(idx, 1);
    }
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n instanceof FakeNode) this.appendChild(n);
      else if (n !== null && n !== undefined) {
        const t = new FakeNode('#TEXT');
        t._text = String(n);
        this.appendChild(t);
      }
    }
  }
  remove() {
    if (this.parentNode) {
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
  }
  addEventListener(ev, fn) {
    (this._listeners[ev] ??= []).push(fn);
  }
  removeEventListener(ev, fn) {
    const arr = this._listeners[ev];
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }
  dispatchEvent(ev) {
    const type = typeof ev === 'string' ? ev : ev?.type;
    const eventObj = typeof ev === 'string' ? { type, target: this } : { target: this, ...ev };
    for (const fn of this._listeners[type] || []) fn(eventObj);
  }
  click() {
    if (typeof this.onclick === 'function') this.onclick({ target: this });
    this.dispatchEvent('click');
  }
  focus() {}
}

function findById(root, id) {
  if (!root) return null;
  if (root.id === id) return root;
  for (const c of root.children || []) {
    const hit = findById(c, id);
    if (hit) return hit;
  }
  return null;
}

function findAll(root, pred, out = []) {
  if (!root) return out;
  if (pred(root)) out.push(root);
  for (const c of root.children || []) findAll(c, pred, out);
  return out;
}

function installFakeDom() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevStorage = globalThis.localStorage;
  const prevNode = globalThis.Node;
  globalThis.Node = FakeNode;
  const body = new FakeNode('BODY');
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  globalThis.document = {
    body,
    activeElement: null,
    createElement: (tag) => new FakeNode(tag),
    createTextNode: (t) => {
      const n = new FakeNode('#TEXT');
      n._text = String(t);
      return n;
    },
    getElementById: (id) => findById(body, id),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  globalThis.window = { __app: null, addEventListener: () => {}, removeEventListener: () => {} };
  return () => {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.localStorage = prevStorage;
    globalThis.Node = prevNode;
  };
}

describe('Wave 28: Scenarios, Random Goals, Editor Playability & Victory Flow', () => {
  let restoreDom = null;
  beforeEach(() => { restoreDom = installFakeDom(); });
  afterEach(() => { if (restoreDom) restoreDom(); restoreDom = null; });

  test('1. Nation Mode on random map never leaks Classic RANDOM_GOALS', () => {
    const g = Game.create({ seed: 11, width: 64, height: 64, nationMode: true, frontier: true });
    expect(g.state.scenario).toBeUndefined();
    expect(g.state.nation?.enabled).toBe(true);
    expect(ensureRandomGoals(g.state)).toBeNull();
    expect(g.state.rgoals).toBeUndefined();
    const snap = randomGoalSnapshot({ state: g.state });
    expect(snap.total).toBe(0);
    expect(snap.goals).toEqual([]);
  });

  test('2 & 3. inferScenarioPlayStyle(krasny_frostline) === realistic_republic and showScenario resets mapgen to MAPGEN_DEFAULTS', async () => {
    let builtBody = null;
    const app = {
      wm: {
        windows: new Map(),
        close: () => {},
        open: (_id, spec) => {
          builtBody = new FakeNode('DIV');
          spec.build(builtBody, { close: () => {} });
        },
      },
      newGame: async () => {},
      open: () => {},
      toast: () => {},
    };
    openNewGame(app);
    // Allow loadScenarios().then(...) microtask to populate scenario options & run initial showScenario()
    await new Promise((r) => setTimeout(r, 20));

    const selects = findAll(builtBody, (n) => n.tagName === 'SELECT');
    const scenarioSel = selects.find((s) => s.options.some((o) => o.value === 'krasny_frostline'));
    const styleSel = selects.find((s) => s.options.some((o) => o.value === 'realistic_republic'));
    const climateSel = selects.find((s) => s.options.some((o) => o.value === 'arctic') && s.options.some((o) => o.value === 'temperate'));
    const snowLineSel = selects.find((s) => s.options.some((o) => o.textContent.includes('no snow')));

    expect(scenarioSel).toBeTruthy();
    expect(styleSel).toBeTruthy();
    expect(climateSel).toBeTruthy();
    expect(snowLineSel).toBeTruthy();

    scenarioSel.value = 'krasny_frostline';
    scenarioSel.dispatchEvent('change');
    expect(styleSel.value).toBe('realistic_republic');
    expect(climateSel.value).toBe('arctic');
    expect(snowLineSel.value).toBe('3');

    // Switching back to random must reset climate & snowLine to MAPGEN_DEFAULTS
    scenarioSel.value = 'random';
    scenarioSel.dispatchEvent('change');
    expect(climateSel.value).toBe(String(MAPGEN_DEFAULTS.climate));
    expect(snowLineSel.value).toBe(String(MAPGEN_DEFAULTS.snowLine));
  });

  test('4. delta_free_port initializes rgoals on Day 1', () => {
    const sc = SCENARIOS.find((s) => s.id === 'delta_free_port');
    expect(sc).toBeTruthy();
    const g = Game.create({
      scenario: sc.id,
      width: 64,
      height: 64,
      startYear: sc.defaults.startYear,
      seed: sc.defaults.seed,
      settings: { ...sc.defaults.settings },
      objective: { ...sc.defaults.objective },
    });
    expect(g.state.rgoals).toBeTruthy();
    expect(g.state.rgoals.index).toBe(0);
    expect(Array.isArray(g.state.rgoals.done)).toBe(true);
  });

  test('5. Unlimited-time cargoDelivery objective evaluates daily in updateDaily', () => {
    const g = Game.create({
      seed: 5,
      width: 64,
      height: 64,
      townCount: 2,
      industryCount: 2,
      objective: { type: 'cargoDelivery', target: 50, timeLimitYears: 0 },
    });
    expect(g.state.objective.timeLimitYears).toBe(0);
    g.state.company.cargoDelivered = { coal: 60 };
    updateDaily(g);
    expect(g.state.objective.status).toBe('won');
    expect(g.state.objective.progress).toBe(60);
  });

  test('6. Scenario Editor build commands are free and never block on $0', () => {
    const g = Game.create({ editor: true, seed: 7, width: 48, height: 48, emptyFlat: true });
    g.state.company.money = 0;

    // placeCityBuilding
    const bRes = placeCityBuilding(g.state, g.state.company, 'pocket_park', 10, 10, 0);
    expect(bRes.ok).toBe(true);
    expect(bRes.cost).toBe(0);
    expect(g.state.company.money).toBe(0);

    // cmdTrack: buildLine (road), upgradeRoadLine, convertRoad, buildTunnel
    const rRes = buildLine(g.ctx, 'road', 15, 15, 20, 15);
    expect(rRes.ok).toBe(true);
    expect(g.state.company.money).toBe(0);

    const uRes = upgradeRoadLine(g.state, [{ x: 15, y: 15 }, { x: 16, y: 15 }, { x: 17, y: 15 }], roadType('avenue'));
    expect(uRes.ok).toBe(true);
    expect(g.state.company.money).toBe(0);

    const r2Res = buildLine(g.ctx, 'road', 15, 18, 18, 18);
    expect(r2Res.ok).toBe(true);
    const cRes = convertRoad(g.ctx, 15, 18, 18, 18, { to: 'tram' });
    expect(cRes.ok).toBe(true);
    expect(g.state.company.money).toBe(0);

    // Raise a 2-tile hill for tunnel
    for (let x = 25; x <= 26; x++) g.state.map.tiles[25 * 48 + x].height = 2;
    const tRes = buildTunnel(g.ctx, 24, 25, 27, 25, { layer: 'rail' });
    expect(tRes.ok).toBe(true);
    expect(g.state.company.money).toBe(0);
  });

  test('7. regenerateEditorTerrain clears signs and constructionSites when arrays', () => {
    const g = Game.create({ editor: true, seed: 7, width: 40, height: 40, emptyFlat: true });
    g.state.signs = [{ id: 1, x: 5, y: 5, text: 'Old Sign' }];
    g.state.constructionSites = [{ id: 1, x: 6, y: 6 }];
    const res = regenerateEditorTerrain(g, { emptyFlat: true });
    expect(res.ok).toBe(true);
    expect(g.state.signs).toEqual([]);
    expect(g.state.constructionSites).toEqual([]);
  });

  test('8. #editor-banner has Open Editor & Play Scenario buttons and commandPalette registers scenarioEditor', () => {
    const g = Game.create({ editor: true, seed: 7, width: 40, height: 40, emptyFlat: true });
    const opened = [];
    let played = false;
    const app = {
      game: g,
      wm: { open: () => {}, closeAll: () => {} },
      open: (id) => opened.push(id),
      setGame: () => { played = true; },
      setSpeed: () => {},
      toast: () => {},
      setTool: () => {},
      renderer: { invalidateAll: () => {} },
      minimap: { rebuildBase: () => {} },
    };
    g.playScenario = () => { delete g.state.editor; return { ok: true, year: 1950 }; };

    // commandPalette entry
    const paletteItems = collectCommandPaletteItems(app);
    const editorEntry = paletteItems.find((i) => i.id === 'window:scenarioEditor');
    expect(editorEntry).toBeTruthy();
    editorEntry.run();
    expect(opened).toContain('scenarioEditor');

    // #editor-banner buttons
    syncEditorBanner(g, app);
    const banner = globalThis.document.getElementById('editor-banner');
    expect(banner).toBeTruthy();
    const btns = findAll(banner, (n) => n.tagName === 'BUTTON');
    const openBtn = btns.find((b) => b.textContent === 'Open Editor');
    const playBtn = btns.find((b) => b.textContent === 'Play Scenario');
    expect(openBtn).toBeTruthy();
    expect(playBtn).toBeTruthy();

    openBtn.click();
    expect(opened.filter((x) => x === 'scenarioEditor').length).toBe(2);

    playBtn.click();
    expect(played).toBe(true);
    expect(globalThis.document.getElementById('editor-banner')).toBeNull();
  });

  test('8b. scenarioEditor shares single active tool button state across tabs', () => {
    const g = Game.create({ editor: true, seed: 7, width: 40, height: 40, emptyFlat: true });
    let builtBody = null;
    const app = {
      game: g,
      wm: {
        open: (_id, spec) => {
          builtBody = new FakeNode('DIV');
          spec.build(builtBody);
        },
      },
      setTool: () => {},
      toast: () => {},
      open: () => {},
      renderer: { invalidateAll: () => {} },
      minimap: { rebuildBase: () => {} },
    };
    openScenarioEditor(app);
    const toolBtns = findAll(builtBody, (n) => n.classList.contains('se-tool-btn'));
    expect(toolBtns.length).toBeGreaterThanOrEqual(6);
    toolBtns[0].click();
    expect(toolBtns[0].classList.contains('active')).toBe(true);
    toolBtns[toolBtns.length - 1].click();
    expect(toolBtns[0].classList.contains('active')).toBe(false);
    expect(toolBtns[toolBtns.length - 1].classList.contains('active')).toBe(true);
  });

  test('9. objective.js shows Retry scenario button only when !won && st.scenario', () => {
    const g = Game.create({
      scenario: 'delta_free_port',
      seed: 1975,
      width: 64,
      height: 64,
      objective: { type: 'companyValue', target: 2000000, timeLimitYears: 10 },
    });
    g.state.objective.status = 'lost';

    let builtBody = null;
    let retriedOpts = null;
    const app = {
      game: g,
      wm: {
        open: (_id, spec) => {
          builtBody = new FakeNode('DIV');
          spec.build(builtBody, { close: () => {} });
        },
      },
      open: () => {},
      newGame: (opts) => { retriedOpts = opts; },
    };

    openObjective(app);
    const retryBtn = findAll(builtBody, (n) => n.tagName === 'BUTTON').find((b) => b.textContent === 'Retry scenario');
    expect(retryBtn).toBeTruthy();
    retryBtn.click();
    expect(retriedOpts).toBeTruthy();
    expect(retriedOpts.scenario).toBe('delta_free_port');

    // When won, no Retry scenario button
    g.state.objective.status = 'won';
    openObjective(app);
    const retryWon = findAll(builtBody, (n) => n.tagName === 'BUTTON').find((b) => b.textContent === 'Retry scenario');
    expect(retryWon).toBeUndefined();
  });
});

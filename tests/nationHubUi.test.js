/**
 * Track C tests: Nation Command Hub UI Window (`js/ui/windows/nationHub.js`).
 * Tests openNationHub(app) with a minimal FakeNode DOM mock across all 3 tabs:
 *   1. Eras & Research (Era banner, RP rate, clicking an available research tech)
 *   2. Geological Deposits (deposit counts & richness summary + Geological Survey overlay toggle)
 *   3. Material Economy (raw & refined stockpiles, workforce summary, Enable Nation Mode button)
 */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { openNationHub, NATION_HUB_TABS } from '../js/ui/windows/nationHub.js';
import { initNationProgress, isNationMode } from '../js/simulation/nationProgress.js';
import { generateDeposits, DEPOSIT_TYPES } from '../js/simulation/deposits.js';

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
  get firstChild() { return this.children[0] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.children.indexOf(this);
    return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
  }
  get textContent() {
    return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text;
  }
  set textContent(v) {
    this._text = String(v);
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) { return this.insertBefore(c, null); }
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
  insertBefore(c, ref) {
    if (c.parentNode) c.remove();
    c.parentNode = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) this.children.splice(idx, 0, c);
    else this.children.push(c);
    return c;
  }
  removeChild(c) {
    const idx = this.children.indexOf(c);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      c.parentNode = null;
    }
    return c;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  addEventListener(type, fn) {
    (this._listeners[type] ||= []).push(fn);
  }
  click() {
    if (this.disabled) return;
    for (const fn of this._listeners.click || []) fn({ detail: 1 });
  }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this);
    for (const c of this.children) c.findAll(pred, out);
    return out;
  }
}

let origDocument;
let origNode;

beforeEach(() => {
  origDocument = globalThis.document;
  origNode = globalThis.Node;
  globalThis.Node = FakeNode;
  globalThis.document = {
    createElement: (tag) => new FakeNode(tag),
    createTextNode: (text) => {
      const n = new FakeNode('#TEXT');
      n._text = String(text);
      return n;
    },
  };
});

afterEach(() => {
  globalThis.document = origDocument;
  globalThis.Node = origNode;
});

function makeTestMap(width = 16, height = 16) {
  const tiles = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const terrain = (x + y) % 5 === 0 ? 'rock' : ((x + y) % 3 === 0 ? 'forest' : 'grass');
      tiles.push({ terrain, height: terrain === 'rock' ? 3 : 1 });
    }
  }
  const map = { width, height, tiles };
  generateDeposits(map, 42);
  return map;
}

function mountNationHub(state, initialTab = 'eras') {
  let openedId = null;
  let openedOpts = null;
  const body = new FakeNode('div');
  const toasts = [];
  const app = {
    wm: {
      open(id, opts) {
        openedId = id;
        openedOpts = opts;
        const refresh = opts.build(body);
        return { id, opts, body, refresh };
      },
    },
    game: { state },
    renderer: {
      overlay: { deposits: false },
      dirty: false,
    },
    toast: (msg) => toasts.push(msg),
  };
  const win = openNationHub(app, initialTab);
  return { app, win, body, openedId, openedOpts, toasts };
}

describe('Nation Command Hub UI Window (Track C)', () => {
  test('registers draggable window nationHub with title, width 560, and 3 tabs', () => {
    const state = { map: makeTestMap() };
    const { openedId, openedOpts, body } = mountNationHub(state);

    expect(openedId).toBe('nationHub');
    expect(openedOpts.title).toBe('Nation & Research');
    expect(openedOpts.width).toBe(560);
    expect(NATION_HUB_TABS.map((t) => t.id)).toEqual(['eras', 'deposits', 'economy', 'chronicle']);

    const tabBtns = body.findAll((n) => n.tagName === 'BUTTON' && n.dataset.tab);
    expect(tabBtns.map((b) => b.dataset.tab)).toEqual(['eras', 'deposits', 'economy', 'chronicle']);
  });

  test('Tab 1 (Eras & Research): renders Era banner, daily RP rate, and lets player click an available tech', () => {
    const state = {
      map: makeTestMap(),
      cityBuildings: [{ buildingId: 'elder_hut', stage: 3 }],
    };
    initNationProgress(state);
    state.nation.rp = 12;

    const { body } = mountNationHub(state, 'eras');

    const eraBanner = body.findAll((n) => n.dataset.role === 'era-banner')[0];
    expect(Boolean(eraBanner)).toBe(true);
    expect(eraBanner.textContent).toContain('Era 1/6');
    expect(eraBanner.textContent).toContain('Stone Age');
    // Baseline 1 RP/d + elder_hut 2 RP/d = 3 RP/day
    expect(eraBanner.textContent).toContain('3 RP/day');

    // foraging_stone is unlocked; carpentry_timber should be available and clickable
    const carpentryBtn = body.findAll((n) => n.dataset.techId === 'carpentry_timber')[0];
    expect(Boolean(carpentryBtn)).toBe(true);
    expect(carpentryBtn.dataset.status).toBe('available');
    expect(carpentryBtn.disabled).toBe(false);

    // Locked tech should be disabled
    const bronzeBtn = body.findAll((n) => n.dataset.techId === 'bronze_smelting')[0];
    expect(Boolean(bronzeBtn)).toBe(true);
    expect(bronzeBtn.dataset.status).toBe('locked');
    expect(bronzeBtn.disabled).toBe(true);

    // Click available tech to start researching
    carpentryBtn.click();
    expect(state.nation.activeTechId).toBe('carpentry_timber');

    const activeCard = body.findAll((n) => n.dataset.role === 'active-research')[0];
    expect(activeCard.textContent).toContain('Timber & Carpentry');
    expect(activeCard.textContent).toContain('12 / 20 RP');

    const updatedCarpentryBtn = body.findAll((n) => n.dataset.techId === 'carpentry_timber')[0];
    expect(updatedCarpentryBtn.dataset.status).toBe('researching');
  });

  test('Tab 2 (Geological Deposits): renders deposit summary and toggles Geological Survey overlay', () => {
    const state = { map: makeTestMap() };
    const { app, body } = mountNationHub(state, 'eras');

    // Switch to Deposits tab
    const depositsTabBtn = body.findAll((n) => n.dataset.tab === 'deposits')[0];
    depositsTabBtn.click();

    const depositsPane = body.findAll((n) => n.dataset.tabPane === 'deposits')[0];
    expect(depositsPane.style.display).toBe('');

    // All DEPOSIT_TYPES rows rendered
    const rows = depositsPane.findAll((n) => n.dataset.depositId);
    expect(rows.length).toBe(DEPOSIT_TYPES.length);
    expect(depositsPane.textContent).toContain('Timber');
    expect(depositsPane.textContent).toContain('Iron Ore');
    expect(depositsPane.textContent).toContain('tiles');

    // Toggle Geological Survey overlay ON then OFF
    expect(app.renderer.overlay.deposits).toBe(false);
    const toggleBtn = depositsPane.findAll((n) => n.dataset.action === 'toggle-deposits-overlay')[0];
    expect(Boolean(toggleBtn)).toBe(true);
    expect(toggleBtn.textContent).toContain('OFF');

    toggleBtn.click();
    expect(app.renderer.overlay.deposits).toBe(true);
    expect(app.renderer.dirty).toBe(true);

    const toggleBtnAfter = depositsPane.findAll((n) => n.dataset.action === 'toggle-deposits-overlay')[0];
    expect(toggleBtnAfter.textContent).toContain('ON');

    toggleBtnAfter.click();
    expect(app.renderer.overlay.deposits).toBe(false);
  });

  test('Tab 3 (Material Economy): displays stockpiles, workforce summary, and Enable Nation Mode button', () => {
    const state = {
      map: makeTestMap(),
      supplyChain: {
        stockpiles: {
          wood: 120,
          iron_ore: 45,
          steel: 30,
          concrete: 65,
        },
      },
      workforce: {
        totalWorkers: 240,
        employed: 195,
        unemployed: 45,
        totalJobs: 210,
      },
    };
    const { body } = mountNationHub(state, 'economy');

    const economyPane = body.findAll((n) => n.dataset.tabPane === 'economy')[0];
    expect(economyPane.style.display).toBe('');

    // Stockpiles rendered in Raw & Refined groups
    const rawGroup = economyPane.findAll((n) => n.dataset.materialGroup === 'raw')[0];
    const refinedGroup = economyPane.findAll((n) => n.dataset.materialGroup === 'refined')[0];
    expect(rawGroup.textContent).toContain('Wood');
    expect(rawGroup.textContent).toContain('120');
    expect(rawGroup.textContent).toContain('Iron Ore');
    expect(rawGroup.textContent).toContain('45');
    expect(refinedGroup.textContent).toContain('Steel');
    expect(refinedGroup.textContent).toContain('30');
    expect(refinedGroup.textContent).toContain('Concrete');
    expect(refinedGroup.textContent).toContain('65');

    // Workforce summary rendered
    expect(economyPane.textContent).toContain('240');
    expect(economyPane.textContent).toContain('195');
    expect(economyPane.textContent).toContain('210');

    // Enable Nation Mode button present when inactive and enables Stone Age on click
    expect(isNationMode(state)).toBe(false);
    const enableBtn = economyPane.findAll((n) => n.dataset.action === 'enable-nation-mode-economy')[0];
    expect(Boolean(enableBtn)).toBe(true);
    expect(enableBtn.textContent).toContain('Enable Nation Mode (Stone Age)');

    enableBtn.click();
    expect(isNationMode(state)).toBe(true);
    expect(state.nation.era).toBe('stone_age');
    expect(economyPane.textContent).toContain('Nation Mode Active');
  });
});

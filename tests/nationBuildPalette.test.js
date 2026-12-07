/**
 * Creative Gameplay UI Track tests: Nation Build Palette Window (`js/ui/windows/nationBuildPalette.js`).
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  PALETTE_CATEGORIES,
  PALETTE_ERAS,
  filterNationBuildings,
  openNationBuildPalette,
} from '../js/ui/windows/nationBuildPalette.js';
import {
  NATION_ERA_BUILDINGS,
  initNationConstruction,
} from '../js/simulation/nationConstruction.js';
import { initNationProgress } from '../js/simulation/nationProgress.js';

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
    this.innerHTML = '';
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

function makeNationState() {
  const state = {};
  initNationProgress(state);
  initNationConstruction(state);
  return state;
}

function mountBuildPalette(state, opts = {}) {
  let openedId = null;
  let openedOpts = null;
  const body = new FakeNode('div');
  const selectedCalls = [];
  const app = {
    selectedNationBuildingId: null,
    onSelectNationBuilding: (id) => selectedCalls.push(id),
    wm: {
      open(id, winOpts) {
        openedId = id;
        openedOpts = winOpts;
        const refresh = winOpts.build(body);
        return { id, opts: winOpts, body, refresh };
      },
    },
    game: { state },
  };
  const win = openNationBuildPalette(app, opts);
  return { app, win, body, openedId, openedOpts, selectedCalls };
}

describe('Nation Build Palette — filterNationBuildings', () => {
  test('exports expected PALETTE_CATEGORIES and PALETTE_ERAS constants', () => {
    expect(PALETTE_CATEGORIES).toEqual([
      'all',
      'extraction',
      'housing',
      'industry',
      'education',
      'research',
      'utilities',
    ]);
    expect(PALETTE_ERAS).toEqual([
      'all',
      'stone',
      'bronze_iron',
      'medieval_steam',
      'industrial',
      'electrical_oil',
      'modern',
    ]);
  });

  test('filters accurately by era, category, and combined criteria across all 23 buildings', () => {
    const state = makeNationState();

    const all = filterNationBuildings(state);
    expect(all.length).toBe(50);
    expect(all.length).toBe(NATION_ERA_BUILDINGS.length);

    const stone = filterNationBuildings(state, { era: 'stone' });
    expect(stone.length).toBe(7);
    expect(stone.every((e) => e.def.eraId === 'stone')).toBe(true);

    const industrial = filterNationBuildings(state, { era: 'industrial' });
    expect(industrial.length).toBe(10);
    expect(industrial.every((e) => e.def.eraId === 'industrial')).toBe(true);

    const extraction = filterNationBuildings(state, { category: 'extraction' });
    expect(extraction.length).toBe(10);
    expect(extraction.every((e) => e.def.category === 'extraction')).toBe(true);

    const stoneExtraction = filterNationBuildings(state, { era: 'stone', category: 'extraction' });
    expect(stoneExtraction.map((e) => e.def.id)).toEqual([
      'timber_camp',
      'flint_quarry',
      'clay_pit',
      'grain_farm',
    ]);
  });

  test('marks Stone-Age starters unlocked while Industrial/Modern buildings remain locked until researched', () => {
    const state = makeNationState();

    const stoneEntries = filterNationBuildings(state, { era: 'stone' });
    expect(stoneEntries.every((e) => e.unlocked)).toBe(true);
    expect(stoneEntries.every((e) => e.canAfford)).toBe(true);

    const industrialBefore = filterNationBuildings(state, { era: 'industrial' });
    expect(industrialBefore.every((e) => e.unlocked === false)).toBe(true);

    const modernBefore = filterNationBuildings(state, { era: 'modern' });
    expect(modernBefore.every((e) => e.unlocked === false)).toBe(true);

    const unlockedOnlyBefore = filterNationBuildings(state, { onlyUnlocked: true });
    expect(unlockedOnlyBefore.length).toBe(7);

    // Research steam_locomotion and computing_networks
    state.nation.unlocked.push('steam_locomotion', 'computing_networks');

    const industrialAfter = filterNationBuildings(state, { era: 'industrial' });
    const blastFurnace = industrialAfter.find((e) => e.def.id === 'blast_furnace');
    const brickApts = industrialAfter.find((e) => e.def.id === 'brick_apartments');
    const steelMill = industrialAfter.find((e) => e.def.id === 'steel_mill');
    expect(blastFurnace.unlocked).toBe(true);
    expect(brickApts.unlocked).toBe(true);
    expect(steelMill.unlocked).toBe(false);

    const modernAfter = filterNationBuildings(state, { era: 'modern' });
    const nuclearLab = modernAfter.find((e) => e.def.id === 'nuclear_research_lab');
    const uraniumMine = modernAfter.find((e) => e.def.id === 'uranium_mine');
    expect(nuclearLab.unlocked).toBe(true);
    expect(nuclearLab.canAfford).toBe(false);
    expect(uraniumMine.unlocked).toBe(false);

    // Classic mode (Nation Mode disabled) unlocks all buildings
    const classicEntries = filterNationBuildings({ nationStockpile: { timber: 100 } });
    expect(classicEntries.every((e) => e.unlocked)).toBe(true);
  });
});

describe('Nation Build Palette — openNationBuildPalette UI Window', () => {
  test('opens draggable window nationBuildPalette with inline SVG artwork on building cards', () => {
    const state = makeNationState();
    const { openedId, openedOpts, body } = mountBuildPalette(state);

    expect(openedId).toBe('nationBuildPalette');
    expect(openedOpts.title).toBe('Nation Blueprints');
    expect(openedOpts.width).toBe(600);

    const eraBtns = body.findAll((n) => n.tagName === 'BUTTON' && n.dataset.eraFilter);
    expect(eraBtns.map((b) => b.dataset.eraFilter)).toEqual(PALETTE_ERAS);

    const catBtns = body.findAll((n) => n.tagName === 'BUTTON' && n.dataset.categoryFilter);
    expect(catBtns.map((b) => b.dataset.categoryFilter)).toEqual(PALETTE_CATEGORIES);

    const cards = body.findAll((n) => n.tagName === 'BUTTON' && n.dataset.buildingId);
    expect(cards.length).toBe(50);

    // Every card has inline <svg> artwork for building, tier icon, and materials
    for (const card of cards) {
      const svgHolders = card.findAll((n) => typeof n.innerHTML === 'string' && n.innerHTML.includes('<svg'));
      expect(svgHolders.length).toBeGreaterThanOrEqual(2);
    }

    // Extractor card displays deposit icon SVG & tag
    const timberCard = cards.find((c) => c.dataset.buildingId === 'timber_camp');
    const depositTag = timberCard.findAll((n) => n.dataset.role === 'deposit-tag')[0];
    expect(Boolean(depositTag)).toBe(true);
    expect(depositTag.textContent).toContain('Timber Deposit');

    // Locked card shows lock badge and is disabled
    const nuclearCard = cards.find((c) => c.dataset.buildingId === 'nuclear_research_lab');
    expect(nuclearCard.disabled).toBe(true);
    expect(nuclearCard.findAll((n) => n.dataset.role === 'lock-badge').length).toBe(1);
  });

  test('filters cards when clicking era and category buttons', () => {
    const state = makeNationState();
    const { body } = mountBuildPalette(state);

    const stoneBtn = body.findAll((n) => n.dataset.eraFilter === 'stone')[0];
    stoneBtn.click();
    let cards = body.findAll((n) => n.dataset.buildingId);
    expect(cards.length).toBe(7);
    expect(cards.every((c) => c.dataset.eraId === 'stone')).toBe(true);

    const housingBtn = body.findAll((n) => n.dataset.categoryFilter === 'housing')[0];
    housingBtn.click();
    cards = body.findAll((n) => n.dataset.buildingId);
    expect(cards.map((c) => c.dataset.buildingId)).toEqual(['mudbrick_huts']);

    const allEraBtn = body.findAll((n) => n.dataset.eraFilter === 'all')[0];
    allEraBtn.click();
    cards = body.findAll((n) => n.dataset.buildingId);
    expect(cards.length).toBe(4);
    expect(cards.every((c) => c.dataset.category === 'housing')).toBe(true);
  });

  test('arms app.selectedNationBuildingId and updates banner when clicking an unlocked card', () => {
    const state = makeNationState();
    const optSelectCalls = [];
    const { app, body, selectedCalls } = mountBuildPalette(state, {
      onSelect: (id) => optSelectCalls.push(id),
    });

    // Clicking a locked card does not arm it
    const lockedCard = body.findAll((n) => n.dataset.buildingId === 'steel_mill')[0];
    lockedCard.click();
    expect(app.selectedNationBuildingId).toBe(null);
    expect(selectedCalls.length).toBe(0);

    // Clicking an unlocked Stone-Age card arms it and triggers callbacks
    const quarryCard = body.findAll((n) => n.dataset.buildingId === 'flint_quarry')[0];
    expect(quarryCard.disabled).toBe(false);
    quarryCard.click();

    expect(app.selectedNationBuildingId).toBe('flint_quarry');
    expect(selectedCalls).toEqual(['flint_quarry']);
    expect(optSelectCalls).toEqual(['flint_quarry']);

    // Selected Blueprint banner displays armed building, deposit SVG, and material SVGs
    const banner = body.findAll((n) => n.dataset.role === 'selected-blueprint-banner')[0];
    expect(banner.dataset.armedBuilding).toBe('flint_quarry');
    expect(banner.textContent).toContain('Flint & Stone Quarry');
    expect(banner.textContent).toContain('Stone Deposit');
    const bannerSvgs = banner.findAll((n) => typeof n.innerHTML === 'string' && n.innerHTML.includes('<svg'));
    expect(bannerSvgs.length).toBeGreaterThanOrEqual(4); // building + deposit + 2 materials
  });

  test('adheres strictly to Railhead Dispatch palette (zero neon cyan, zero backdrop-filter)', () => {
    const source = readFileSync(
      new URL('../js/ui/windows/nationBuildPalette.js', import.meta.url),
      'utf8',
    );
    const lowerSource = source.toLowerCase();

    expect(lowerSource).not.toContain('#00ffff');
    expect(lowerSource).not.toContain('#22d3ee');
    expect(lowerSource).not.toContain('backdrop-filter');
    expect(lowerSource).not.toContain('backdropfilter');

    // Verify Railhead Dispatch palette tokens are present
    expect(lowerSource).toContain('#1c1a17');
    expect(lowerSource).toContain('#23201c');
    expect(lowerSource).toContain('#3a352e');
    expect(lowerSource).toContain('#f3ede0');
    expect(lowerSource).toContain('#e0a12b');
    expect(lowerSource).toContain('#d94826');
    expect(lowerSource).toContain('#2e9b63');

    // Also verify rendered DOM inline styles contain zero neon cyan or backdropFilter
    const state = makeNationState();
    const { body } = mountBuildPalette(state);
    const allNodes = body.findAll(() => true);
    for (const node of allNodes) {
      const styleStr = JSON.stringify(node.style || {}).toLowerCase();
      expect(styleStr).not.toContain('#00ffff');
      expect(styleStr).not.toContain('#22d3ee');
      expect(styleStr).not.toContain('backdropfilter');
      expect(styleStr).not.toContain('backdrop-filter');
    }
  });
});

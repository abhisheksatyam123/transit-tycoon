/**
 * Wave 4 Track D tests:
 *  1. `buildCityBuildingIndex(state)` + spatial index hot-path wiring in `publicServices.js`
 *     and `distribution.js` (determinism, ascending ID order, bit-identical parity).
 *  2. `save.js:migrate()` hardening for `state.customs` (`priceMultipliers`, `byBloc`) and
 *     `state.wasteNetwork` subfields, with Classic Mode saves left completely untouched.
 *  3. Building Inspector Republic diagnostics (`wasteRatio`, `heatingRatio`, `depositRichness`,
 *     `customsBloc`) in `js/ui/windows/buildingInspector.js`.
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import {
  buildCityBuildingIndex,
  queryRadius,
  queryRect,
} from '../js/simulation/spatialIndex.js';
import {
  recomputePublicServices,
  townServiceScore,
} from '../js/simulation/publicServices.js';
import { tickDistribution } from '../js/simulation/distribution.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import { setSetting } from '../js/simulation/settings.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { LOGISTICS_BUILDING_BY_ID } from '../js/config/supplyBuildings.js';
import { FUEL_BUILDING_BY_ID } from '../js/config/fuelBuildings.js';
import { CUSTOMS_BUILDING_BY_ID } from '../js/config/customsBuildings.js';
import { openCityBuildingInspector } from '../js/ui/windows/buildingInspector.js';
import { flatGame } from './helpers.js';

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
        if (v) this._classes.add(c); else this._classes.delete(c);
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
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; }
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
    for (const fn of this._listeners.click || []) fn({ detail: 1 });
  }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this);
    for (const c of this.children) c.findAll(pred, out);
    return out;
  }
}

describe('Spatial Index Hot-Path Wiring', () => {
  test('buildCityBuildingIndex indexes state.cityBuildings cleanly (with or without state.map) and never mutates state', () => {
    const state = {
      map: { width: 32, height: 32 },
      cityBuildings: [
        { id: 40, originX: 15, originY: 15, w: 3, h: 2 },
        { id: 7, originX: 17, originY: 16, w: 1, h: 1 },
        { id: 19, originX: 40, originY: 38, w: 2, h: 2 }, // beyond map bounds -> index expands
      ],
    };
    const snap = JSON.stringify(state);
    const idx = buildCityBuildingIndex(state);
    expect(JSON.stringify(state)).toBe(snap);

    expect(idx.entities.size).toBe(3);
    expect(queryRect(idx, 14, 14, 18, 18)).toEqual([7, 40]);
    expect(queryRadius(idx, 16, 16, 2)).toEqual([7, 40]);
    expect(queryRadius(idx, 40, 38, 1)).toEqual([19]);

    // Works when state.map is omitted
    const idxNoMap = buildCityBuildingIndex({ cityBuildings: state.cityBuildings });
    expect(queryRadius(idxNoMap, 40, 38, 1)).toEqual([19]);
    expect(queryRadius(buildCityBuildingIndex(null), 0, 0, 10)).toEqual([]);
  });

  test('publicServices coverage and townServiceScore are deterministic and order-invariant across shuffled cityBuildings', () => {
    const makeState = (reverse) => {
      const g = flatGame(11);
      setSetting(g.state, 'publicServices', true);
      const list = [
        { id: 101, buildingId: 'police_station', originX: 12, originY: 12, w: 2, h: 2, stage: 3, jobs: 30 },
        { id: 102, buildingId: 'police_station', originX: 18, originY: 12, w: 2, h: 2, stage: 3, jobs: 30 },
        { id: 103, buildingId: 'fire_station', originX: 12, originY: 15, w: 2, h: 2, stage: 3, jobs: 30 },
        { id: 104, buildingId: 'hospital', originX: 15, originY: 15, w: 3, h: 3, stage: 3, jobs: 380 },
        { id: 105, buildingId: 'school', originX: 15, originY: 11, w: 2, h: 2, stage: 3, jobs: 65 },
        { id: 10, buildingId: 'cottage', originX: 13, originY: 12, w: 1, h: 1, stage: 3, pop: 18 },
        { id: 25, buildingId: 'cottage', originX: 15, originY: 12, w: 1, h: 1, stage: 3, pop: 18 }, // equidistant to 101 & 102
        { id: 3, buildingId: 'corner_shop', originX: 17, originY: 13, w: 1, h: 1, stage: 3, jobs: 24 },
        { id: 50, buildingId: 'cottage', originX: 55, originY: 55, w: 1, h: 1, stage: 3, pop: 18 }, // out of range
      ];
      g.state.cityBuildings = reverse ? list.slice().reverse() : list;
      return g.state;
    };

    const s1 = makeState(false);
    const s2 = makeState(true);
    const r1 = recomputePublicServices(s1);
    const r2 = recomputePublicServices(s2);

    expect(r1).toEqual(r2);
    expect(r1.byBuilding[10].police).toBe(1);
    expect(r1.byBuilding[25].police).toBe(1);
    expect(r1.byBuilding[50].police).toBe(0);
    expect(townServiceScore(s1, { x: 14, y: 13 })).toBe(townServiceScore(s2, { x: 14, y: 13 }));
    expect(townServiceScore(s1, { x: 14, y: 13 })).toBeGreaterThan(r1.score);
  });

  test('distribution.js spatial lookup yields identical transfers regardless of cityBuildings array order (classic & strict Republic)', () => {
    const runScenario = (reverse, strict) => {
      const g = flatGame(19);
      g.state.towns = [];
      expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
      setSetting(g.state, 'physicalResources', true);
      setSetting(g.state, 'distributionOffices', true);
      if (strict) {
        setSetting(g.state, 'republicMode', true);
        setSetting(g.state, 'fuelSupply', true);
      }

      const office = placeCityBuilding(g.state, g.state.company, LOGISTICS_BUILDING_BY_ID.distribution_office, 22, 21, 0).building;
      const mine = placeCityBuilding(g.state, g.state.company, 'iron_mine', 16, 20, 0).building;
      const mill = placeCityBuilding(g.state, g.state.company, 'steel_mill', 26, 20, 0).building;
      const wh = placeCityBuilding(g.state, g.state.company, LOGISTICS_BUILDING_BY_ID.warehouse, 30, 20, 0).building;
      const farMine = placeCityBuilding(g.state, g.state.company, 'iron_mine', 46, 20, 0).building;

      mine.storage = { iron_ore: 80 };
      farMine.storage = { iron_ore: 80 };
      if (strict) {
        office.trucks = 4;
        const depot = placeCityBuilding(g.state, g.state.company, FUEL_BUILDING_BY_ID.fuel_depot, 19, 20, 0).building;
        depot.storage = { fuel: 50 };
      }

      if (reverse) {
        g.state.cityBuildings.reverse();
      }

      const res = tickDistribution(g.state, { force: true });
      return {
        res,
        mineOre: mine.storage.iron_ore,
        millOre: (mill.storage && mill.storage.iron_ore) || 0,
        whOre: (wh.storage && wh.storage.iron_ore) || 0,
        farMineOre: farMine.storage.iron_ore,
      };
    };

    const a = runScenario(false, false);
    const b = runScenario(true, false);
    expect(a).toEqual(b);
    expect(a.res.totalMoved).toBeGreaterThan(0);
    expect(a.millOre).toBeGreaterThan(0);
    expect(a.farMineOre).toBe(80); // outside office radius

    const ra = runScenario(false, true);
    const rb = runScenario(true, true);
    expect(ra).toEqual(rb);
    expect(ra.res.totalMoved).toBeGreaterThan(0);
    expect(ra.farMineOre).toBe(80);
  });
});

describe('Save Migration Hardening', () => {
  test('normalizes missing/malformed state.customs.priceMultipliers, state.customs.byBloc, and state.wasteNetwork', () => {
    const g = flatGame(7);
    const raw = JSON.parse(serializeState(g.state));

    raw.customs = {
      monthKey: 5,
      priceMultipliers: { east: { steel: 1.05 }, west: null },
      byBloc: { east: { exports: { steel: 10 }, local: 'bad' } },
    };
    raw.wasteNetwork = {
      generated: -5,
      capacity: 40,
      processed: 'NaN',
      uncollectedWaste: null,
      wasteRatio: 1.7,
      centers: 2.9,
    };

    const migrated = parseState(raw);
    expect(migrated.customs.priceMultipliers).toEqual({ east: { steel: 1.05 }, west: {} });
    expect(migrated.customs.byBloc.east).toEqual({
      exports: { steel: 10 },
      imports: {},
      local: 0,
      hard: 0,
      importCost: 0,
    });
    expect(migrated.customs.byBloc.west).toEqual({
      exports: {},
      imports: {},
      local: 0,
      hard: 0,
      importCost: 0,
    });
    expect(migrated.wasteNetwork).toEqual({
      generated: 0,
      capacity: 40,
      processed: 0,
      uncollectedWaste: 0,
      wasteRatio: 1,
      centers: 2,
      overflow: false,
    });

    // Overflow derived when wasteRatio < 1 and overflow missing
    const rawOverflow = JSON.parse(serializeState(g.state));
    rawOverflow.wasteNetwork = { generated: 50, capacity: 25, processed: 25, uncollectedWaste: 25, wasteRatio: 0.5, centers: 1 };
    const migratedOverflow = parseState(rawOverflow);
    expect(migratedOverflow.wasteNetwork.overflow).toBe(true);
  });

  test('leaves Classic Mode saves completely untouched (byte-identical round-trip)', () => {
    const g = flatGame(13);
    const before = serializeState(g.state);
    const parsed = parseState(before);
    expect(parsed.customs).toBeUndefined();
    expect(parsed.wasteNetwork).toBeUndefined();
    expect(serializeState(parsed)).toBe(before);
  });
});

describe('Building Inspector Republic Diagnostics', () => {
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

  function mountInspector(state, x, y) {
    const body = new FakeNode('div');
    const mockApp = {
      wm: {
        open(id, opts) {
          const refresh = opts.build(body);
          return { id, opts, body, refresh };
        },
      },
      game: { state },
    };
    const win = openCityBuildingInspector(mockApp, x, y);
    return { body, win };
  }

  test('displays wasteRatio, winter heatingRatio, and extractor depositRichness when active', () => {
    const g = flatGame(21);
    expect(g.buildRoad(4, 18, 28, 18).ok).toBe(true);
    const placed = placeCityBuilding(g.state, g.state.company, 'iron_mine', 8, 19, 0, { free: true });
    expect(placed.ok).toBe(true);
    placed.building.depositRichness = 84;
    g.state.wasteNetwork = {
      generated: 100,
      capacity: 72,
      processed: 72,
      uncollectedWaste: 28,
      wasteRatio: 0.72,
      centers: 1,
      overflow: true,
    };
    g.state.citizenNeeds = { winter: true, heatingRatio: 0.65 };

    const { body } = mountInspector(g.state, 8, 19);
    const visibleText = body.textContent;
    expect(visibleText).toContain('Collection 72% (Overflow)');
    expect(visibleText).toContain('Winter thermal 65%');
    expect(visibleText).toContain('Richness: 84%');
    expect(visibleText).not.toContain('Border Bloc:');
  });

  test('displays Border Bloc: East (Local) and West (Hard) on customs_house buildings', () => {
    const g = flatGame(22);
    expect(g.buildRoad(4, 18, 28, 18).ok).toBe(true);
    const eastRes = placeCityBuilding(g.state, g.state.company, CUSTOMS_BUILDING_BY_ID.customs_house, 6, 19, 0, { free: true });
    expect(eastRes.ok).toBe(true);
    eastRes.building.customsBloc = 'east';

    const westRes = placeCityBuilding(g.state, g.state.company, CUSTOMS_BUILDING_BY_ID.customs_house, 14, 19, 0, { free: true });
    expect(westRes.ok).toBe(true);
    westRes.building.customsBloc = 'west';

    const eastView = mountInspector(g.state, 6, 19);
    expect(eastView.body.textContent).toContain('Border Bloc: East (Local)');

    const westView = mountInspector(g.state, 14, 19);
    expect(westView.body.textContent).toContain('Border Bloc: West (Hard)');
  });

  test('keeps all four Republic diagnostic rows hidden in Classic Mode', () => {
    const g = flatGame(23);
    expect(g.buildRoad(4, 18, 28, 18).ok).toBe(true);
    const placed = placeCityBuilding(g.state, g.state.company, 'steel_mill', 8, 19, 0, { free: true });
    expect(placed.ok).toBe(true);

    const { body } = mountInspector(g.state, 8, 19);
    const hiddenRows = body.findAll((n) => n.style && n.style.display === 'none');
    const hiddenLabels = hiddenRows.map((r) => r.textContent);
    expect(hiddenLabels).toContain('Waste');
    expect(hiddenLabels).toContain('Heating');
    expect(hiddenLabels).toContain('Deposit');
    expect(hiddenLabels).toContain('Customs');
    expect(body.textContent).not.toContain('Richness:');
    expect(body.textContent).not.toContain('Border Bloc:');
  });
});

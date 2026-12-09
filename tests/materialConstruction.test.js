/**
 * R4 material construction (Workers & Resources style): staged city-building sites must receive
 * their steel and concrete before crews can make progress. Opt-in `materialConstruction` setting.
 */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  placeCityBuilding,
  tickCityBuildingConstruction,
} from '../js/simulation/cityBuildings.js';
import { setSetting } from '../js/simulation/settings.js';
import {
  materialConstructionEnabled,
  siteRequirements,
  siteAcceptsResource,
  creditSite,
  siteProgressAllowance,
  siteImportCost,
  buyImportsForSite,
  findSiteNear,
  drawSiteFromStorages,
  IMPORT_PRICE,
  SITE_PHASES,
  NO_INSTANT_IMPORT_REASON,
  creditSiteLabor,
  sitePhaseForFraction,
  syncSitePhase,
} from '../js/simulation/constructionSites.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import { openCityBuildingInspector } from '../js/ui/windows/buildingInspector.js';

const OFFICE = 'office_block'; // 2x2 office -> steel 24 + concrete 24
const HIGHRISE = 'highrise_res'; // 2x2 residential -> steel 8 + concrete 16
const COTTAGE = 'cottage'; // 1x1 residential -> steel 2 + concrete 4

/** Flat map with a road along y=22; `material` and `physical` toggle the two settings. */
function setup({ material = true, physical = false, seed = 7, money = 1_000_000 } = {}) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
  if (material) setSetting(g.state, 'materialConstruction', true);
  if (physical) setSetting(g.state, 'physicalResources', true);
  g.state.company.money = money;
  return g;
}

function place(g, id, x, y, opts = { staged: true }) {
  const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0, opts);
  expect(r.ok).toBe(true);
  return r.building;
}

function tick(g, n) {
  for (let i = 0; i < n; i++) tickCityBuildingConstruction(g.state);
}

function give(g, resources) {
  g.state.supplyChain = g.state.supplyChain || {};
  g.state.supplyChain.stockpile = { ...resources };
  g.state.supplyChain.dailyOut = {};
  return g.state.supplyChain.stockpile;
}

describe('material construction: setting & requirements', () => {
  test('setting is off by default (helper reads it) and siteRequirements scales by footprint', () => {
    const off = setup({ material: false });
    expect(materialConstructionEnabled(off.state)).toBe(false);
    expect(materialConstructionEnabled(setup().state)).toBe(true);

    expect(siteRequirements({ buildingId: OFFICE })).toEqual({ steel: 24, concrete: 24 });
    expect(siteRequirements({ buildingId: COTTAGE })).toEqual({ steel: 2, concrete: 4 });
    // total for a 2x2 stays well below the ~60 unit deliverability budget
    const total = Object.values(siteRequirements({ buildingId: OFFICE })).reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(60);
  });

  test('off: staged placement has no site and progresses exactly as before', () => {
    const g = setup({ material: false });
    const b = place(g, HIGHRISE, 14, 20);
    expect(b.site).toBeUndefined();
    tick(g, 10);
    const expected = (100 / 64) * 10;
    expect(b.progress).toBeCloseTo(expected, 10);
    expect(b.stage).toBe(0);
  });

  test('on: staged placement creates a site and skips the old stockpile bonus', () => {
    const g = setup();
    const b = place(g, OFFICE, 14, 20);
    expect(b.site).toEqual({
      required: { steel: 24, concrete: 24 },
      delivered: { steel: 0, concrete: 0 },
      phase: 'groundworks',
      laborRequired: 40,
      laborDelivered: 0,
      machineryEfficiency: 0,
    });
    expect(b.speedMultiplier).toBe(1);
    expect(b.materialsUsed).toBe(false);
    // non-staged or free placements never get a site
    expect(place(g, COTTAGE, 40, 21, {}).site).toBeUndefined();
    expect(place(g, COTTAGE, 44, 21, { staged: true, free: true }).site).toBeUndefined();
  });
});

describe('material construction: progress gating', () => {
  test('no materials -> progress stays 0 across many ticks', () => {
    const g = setup();
    const b = place(g, HIGHRISE, 14, 20);
    tick(g, 200);
    expect(b.progress).toBe(0);
    expect(b.stage).toBe(0);
  });

  test('half the materials -> progress stops at ~50% and resumes when the rest arrives', () => {
    const g = setup();
    const b = place(g, HIGHRISE, 14, 20);
    const req = b.site.required;
    expect(creditSite(g.state, b, 'steel', req.steel / 2)).toBe(req.steel / 2);
    expect(creditSite(g.state, b, 'concrete', req.concrete / 2)).toBe(req.concrete / 2);
    expect(siteProgressAllowance(b)).toBe(0.5);
    tick(g, 200);
    expect(b.progress).toBe(50);
    // still needs both resources; full delivery lifts the cap and the stage completes
    expect(siteAcceptsResource(g.state, b, 'steel')).toBe(true);
    creditSite(g.state, b, 'steel', req.steel / 2);
    creditSite(g.state, b, 'concrete', req.concrete / 2);
    expect(siteProgressAllowance(b)).toBe(1);
    tick(g, 200);
    expect(b.progress).toBe(100);
    expect(b.stage).toBe(3);
  });

  test('full materials -> completes stage 3; the site record stays on the finished building', () => {
    const g = setup();
    const b = place(g, OFFICE, 14, 20);
    const req = b.site.required;
    creditSite(g.state, b, 'steel', req.steel);
    creditSite(g.state, b, 'concrete', req.concrete);
    tick(g, 300);
    expect(b.stage).toBe(3);
    expect(b.site.delivered).toEqual({ steel: 24, concrete: 24 });
    // completed sites accept nothing more
    expect(creditSite(g.state, b, 'steel', 5)).toBe(0);
    expect(siteAcceptsResource(g.state, b, 'steel')).toBe(false);
  });
});

describe('material construction: buy imports', () => {
  test('charges through the construction ledger and fills every requirement', () => {
    const g = setup();
    const b = place(g, OFFICE, 14, 20);
    expect(IMPORT_PRICE.steel).toBe(163);
    expect(IMPORT_PRICE.concrete).toBe(119);
    const cost = siteImportCost(b);
    expect(cost).toBe(24 * 163 + 24 * 119);
    const before = g.state.company.money;
    const res = buyImportsForSite(g.state, b);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(cost);
    expect(res.imported).toEqual({ steel: 24, concrete: 24 });
    expect(g.state.company.money).toBe(before - cost);
    expect(g.state.company.ledger.current.byType.construction).toBeGreaterThanOrEqual(cost);
    expect(siteProgressAllowance(b)).toBe(1);
    expect(siteImportCost(b)).toBe(0);
  });

  test('refuses when broke (leaves money and site untouched), unless infiniteMoney', () => {
    const g = setup();
    const b = place(g, OFFICE, 14, 20);
    const cost = siteImportCost(b);
    g.state.company.money = cost - 1;
    const res = buyImportsForSite(g.state, b);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Not enough money');
    expect(res.cost).toBe(cost);
    expect(g.state.company.money).toBe(cost - 1);
    expect(b.site.delivered).toEqual({ steel: 0, concrete: 0 });

    setSetting(g.state, 'infiniteMoney', true);
    const free = buyImportsForSite(g.state, b);
    expect(free.ok).toBe(true);
    expect(siteProgressAllowance(b)).toBe(1);
  });
});

describe('material construction: delivery integration', () => {
  test('findSiteNear picks the nearest unfinished site needing the resource (ties by id)', () => {
    const g = setup();
    const a = place(g, OFFICE, 14, 20);
    const b = place(g, HIGHRISE, 40, 20);
    expect(findSiteNear(g.state, 30, 20, 'steel', 30)).toBe(b);
    expect(findSiteNear(g.state, 16, 20, 'steel', 30)).toBe(a);
    // equidistant from x=27 -> lower building id (a) wins
    expect(Math.abs(14 - 27)).toBe(Math.abs(40 - 27));
    expect(findSiteNear(g.state, 27, 20, 'steel', 30)).toBe(a);
    // radius filters; no point returns the lowest id
    expect(findSiteNear(g.state, 30, 20, 'steel', 5)).toBeNull();
    expect(findSiteNear(g.state, null, null, 'steel')).toBe(a);
    // a fully delivered site no longer accepts that resource
    const req = a.site.required;
    creditSite(g.state, a, 'steel', req.steel);
    creditSite(g.state, a, 'concrete', req.concrete);
    expect(findSiteNear(g.state, 16, 20, 'steel', 5)).toBeNull();
  });

  test('physicalResources off: drawSiteFromStorages pulls from the global stockpile', () => {
    const g = setup({ physical: false });
    const b = place(g, OFFICE, 14, 20);
    const stock = give(g, { steel: 100, concrete: 100 });
    const r = drawSiteFromStorages(g.state, b);
    expect(r).toEqual({ drawn: { steel: 24, concrete: 24 }, total: 48 });
    expect(stock).toEqual({ steel: 76, concrete: 76 });
    expect(b.site.delivered).toEqual({ steel: 24, concrete: 24 });
    // nothing outstanding -> no further draw
    expect(drawSiteFromStorages(g.state, b).total).toBe(0);
  });

  test('physicalResources on: drawSiteFromStorages is a no-op (vehicles deliver instead)', () => {
    const g = setup({ physical: true });
    const b = place(g, OFFICE, 14, 20);
    give(g, { steel: 100, concrete: 100 });
    expect(drawSiteFromStorages(g.state, b)).toEqual({ drawn: {}, total: 0 });
    expect(g.state.supplyChain.stockpile).toEqual({ steel: 100, concrete: 100 });
    expect(b.site.delivered).toEqual({ steel: 0, concrete: 0 });
  });

  test('per-tick update draws once per supply cycle only when physical resources are off', () => {
    const g = setup({ physical: false });
    const b = place(g, OFFICE, 14, 20);
    give(g, { steel: 100, concrete: 100 });
    g.state.tick = 5; // not a cycle tick
    tickCityBuildingConstruction(g.state);
    expect(b.site.delivered).toEqual({ steel: 0, concrete: 0 });
    expect(g.state.supplyChain.stockpile).toEqual({ steel: 100, concrete: 100 });
    g.state.tick = 24; // supply cycle
    tickCityBuildingConstruction(g.state);
    expect(b.site.delivered).toEqual({ steel: 24, concrete: 24 });
    expect(g.state.supplyChain.stockpile).toEqual({ steel: 76, concrete: 76 });
  });
});

describe('material construction: saves & determinism', () => {
  function runScenario(seed) {
    const g = setup({ physical: false, seed });
    const a = place(g, OFFICE, 14, 20);
    place(g, HIGHRISE, 30, 20);
    give(g, { steel: 60, concrete: 60 });
    g.state.tick = 24;
    tick(g, 30);
    creditSite(g.state, a, 'steel', 10);
    tick(g, 30);
    return serializeState(g.state);
  }

  test('save/load round trip keeps the site record', () => {
    const g = setup();
    const b = place(g, OFFICE, 14, 20);
    creditSite(g.state, b, 'steel', 6);
    const loaded = parseState(serializeState(g.state));
    const rec = loaded.cityBuildings.find((x) => x && x.id === b.id);
    expect(rec.site).toEqual({
      required: { steel: 24, concrete: 24 },
      delivered: { steel: 6, concrete: 0 },
      phase: 'groundworks',
      laborRequired: 40,
      laborDelivered: 0,
      machineryEfficiency: 0,
    });
  });

  test('deterministic: two identical runs serialise identically', () => {
    expect(runScenario(11)).toBe(runScenario(11));
  });
});

// ---------------------------------------------------------------------------------------------
// Inspector UI (fake DOM, mirrors tests/cityServicesAndInspector.test.js)
// ---------------------------------------------------------------------------------------------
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

describe('material construction: building inspector', () => {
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

  function mount(g, x, y) {
    const body = new FakeNode('div');
    const mockApp = {
      wm: {
        open(id, opts) {
          const refresh = opts.build(body);
          return { id, opts, body, refresh };
        },
      },
      game: { state: g.state },
    };
    const win = openCityBuildingInspector(mockApp, x, y);
    return { win, body };
  }

  test('shows the Materials row and a working Buy imports button for an unfinished site', () => {
    const g = setup();
    const b = place(g, OFFICE, 14, 20);
    const { body } = mount(g, 15, 21); // non-anchor footprint tile

    const text = body.textContent;
    expect(text).toContain('Materials');
    expect(text).toContain('Steel 0/24');
    expect(text).toContain('Building Materials 0/24');

    const buyBtn = body.findAll((n) => n.tagName === 'BUTTON' && n.textContent.includes('Buy imports'))[0];
    expect(buyBtn).toBeDefined();
    expect(buyBtn.style.display).not.toBe('none');
    expect(buyBtn.textContent).toBe(`Buy imports ($${siteImportCost(b)})`);

    const cost = siteImportCost(b);
    const before = g.state.company.money;
    buyBtn.click();
    expect(g.state.company.money).toBe(before - cost);
    expect(b.site.delivered).toEqual({ steel: 24, concrete: 24 });
    // refresh hides the completed materials row / button
    expect(buyBtn.style.display).toBe('none');
  });

  test('hides the Materials row when the setting is off', () => {
    const g = setup({ material: false });
    place(g, OFFICE, 14, 20);
    const { body } = mount(g, 15, 21);
    const label = body.findAll((n) => n.textContent === 'Materials')[0];
    // the row exists but is hidden (setting off) -> its value text never contains counts
    expect(label).toBeDefined();
    expect(body.textContent).not.toContain('Steel 0/24');
    const buyBtn = body.findAll((n) => n.tagName === 'BUTTON' && n.textContent.includes('Buy imports'))[0];
    expect(buyBtn.style.display).toBe('none');
  });
});

describe('Stage 5: phased physical construction & Republic Mode enforcement', () => {
  test('explicit phases progress deterministically: groundworks -> structure -> finishing -> complete', () => {
    expect(SITE_PHASES).toEqual(['groundworks', 'structure', 'finishing', 'complete']);
    expect(sitePhaseForFraction(0)).toBe('groundworks');
    expect(sitePhaseForFraction(0.34)).toBe('groundworks');
    expect(sitePhaseForFraction(0.35)).toBe('structure');
    expect(sitePhaseForFraction(0.69)).toBe('structure');
    expect(sitePhaseForFraction(0.70)).toBe('finishing');
    expect(sitePhaseForFraction(0.99)).toBe('finishing');
    expect(sitePhaseForFraction(1)).toBe('complete');

    const g = setup();
    const b = place(g, OFFICE, 14, 20); // steel 24, concrete 24
    expect(b.site.phase).toBe('groundworks');

    // 25% materials -> still groundworks
    creditSite(g.state, b, 'steel', 6);
    creditSite(g.state, b, 'concrete', 6);
    expect(b.site.phase).toBe('groundworks');

    // 50% materials -> structure
    creditSite(g.state, b, 'steel', 6);
    creditSite(g.state, b, 'concrete', 6);
    expect(b.site.phase).toBe('structure');

    // 75% materials -> finishing
    creditSite(g.state, b, 'steel', 6);
    creditSite(g.state, b, 'concrete', 6);
    expect(b.site.phase).toBe('finishing');

    // 100% materials -> complete
    creditSite(g.state, b, 'steel', 6);
    creditSite(g.state, b, 'concrete', 6);
    expect(b.site.phase).toBe('complete');
  });

  test('Republic Mode with noInstantConstruction requires BOTH materials AND labor/machinery to finish', () => {
    const g = setup({ material: true, physical: true });
    setSetting(g.state, 'republicMode', true);
    setSetting(g.state, 'noInstantConstruction', true);

    const b = place(g, OFFICE, 14, 20);
    // Drop 100% of materials, 0 labor/machinery
    creditSite(g.state, b, 'steel', 24);
    creditSite(g.state, b, 'concrete', 24);
    expect(b.site.requireLabor).toBe(true);
    expect(siteProgressAllowance(b, g.state)).toBe(0);
    expect(b.site.phase).toBe('groundworks');
    expect(b.site.stallReason).toBe('out_of_workers_or_machinery');

    // Many ticks with 0 workers/machinery cannot advance or complete the site
    tick(g, 200);
    expect(b.progress).toBe(0);
    expect(b.stage).toBe(0);

    // Supply 50% labor -> phase advances to structure, progress caps at 50%
    const halfLabor = b.site.laborRequired / 2;
    expect(creditSiteLabor(g.state, b, halfLabor, 1.0)).toBe(halfLabor);
    expect(b.site.phase).toBe('structure');
    expect(siteProgressAllowance(b, g.state)).toBe(0.5);
    tick(g, 200);
    expect(b.progress).toBe(50);
    expect(b.stage).toBeLessThan(3);

    // Supply 75% labor -> phase advances to finishing
    creditSiteLabor(g.state, b, b.site.laborRequired * 0.25, 1.0);
    expect(b.site.phase).toBe('finishing');

    // Supply remaining labor -> allowance reaches 1, phase complete, building reaches stage 3
    creditSiteLabor(g.state, b, b.site.laborRequired * 0.25, 1.0);
    expect(b.site.phase).toBe('complete');
    expect(siteProgressAllowance(b, g.state)).toBe(1);
    tick(g, 200);
    expect(b.progress).toBe(100);
    expect(b.stage).toBe(3);
    syncSitePhase(b, g.state);
    expect(b.site.stallReason).toBeNull();
  });

  test('buyImportsForSite is blocked when state.settings.noInstantConstruction === true', () => {
    const g = setup({ material: true, physical: true });
    setSetting(g.state, 'republicMode', true);
    setSetting(g.state, 'noInstantConstruction', true);

    const b = place(g, OFFICE, 14, 20);
    const moneyBefore = g.state.company.money;
    const res = buyImportsForSite(g.state, b);

    expect(res.ok).toBe(false);
    expect(res.reason).toBe(NO_INSTANT_IMPORT_REASON);
    expect(res.reason).toBe('Instant material import disabled in Realistic Mode; haul materials from Customs or domestic industry');
    expect(g.state.company.money).toBe(moneyBefore);
    expect(b.site.delivered).toEqual({ steel: 0, concrete: 0 });
  });
});

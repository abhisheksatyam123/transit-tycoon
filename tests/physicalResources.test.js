/**
 * R3 physical resources (W&R style): each recipe building stores its own goods and only
 * vehicles move them. Opt-in `physicalResources` setting; off = the global stockpile, unchanged.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { setSetting, DEFAULT_SETTINGS } from '../js/simulation/settings.js';
import {
  tickSupplyChain,
  consumeBuildingMaterials,
  creditBuildingStorage,
  recomputeStockpileAggregate,
  physicalResourcesEnabled,
  findConsumerNear,
  STORAGE_CAP,
  MAX_STOCKPILE,
} from '../js/simulation/supplyChain.js';
import { syncSupplyStations, onStationSupplyDelivery, getFreightBridgeStats } from '../js/simulation/supplyFreightBridge.js';
import { waitingAmount } from '../js/simulation/stations.js';
import { serializeState, parseState } from '../js/simulation/save.js';

const MINE = 'iron_mine';        // no inputs -> 6 iron_ore per cycle
const MILL = 'steel_mill';       // iron_ore 4 + coal 2 -> steel 4

/** Flat map with a road along y=22 (city buildings at y=20 need it) and no towns. */
function setup({ on = true, seed = 42 } = {}) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
  if (on) setSetting(g.state, 'physicalResources', true);
  return g;
}

function place(g, id, x, y) {
  const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0);
  expect(r.ok).toBe(true);
  return r.building;
}

function find(g, id) {
  return g.state.cityBuildings.find((b) => b && b.buildingId === id);
}

describe('physical resources: setting', () => {
  test('defaults off; the helper reflects the setting', () => {
    expect(DEFAULT_SETTINGS.physicalResources).toBe(false);
    const off = setup({ on: false });
    expect(physicalResourcesEnabled(off.state)).toBe(false);
    const on = setup({ on: true });
    expect(physicalResourcesEnabled(on.state)).toBe(true);
  });
});

describe('physical resources: production', () => {
  test('(a) off: outputs go to the global stockpile exactly as before, no building storage', () => {
    const g = setup({ on: false });
    const mine = place(g, MINE, 14, 20);
    const r = tickSupplyChain(g.state, null, { force: true });
    expect(r.produced.iron_ore).toBe(6);
    expect(r.consumed).toEqual({});
    expect(g.state.supplyChain.stockpile.iron_ore).toBe(6);
    expect(mine.storage).toBeUndefined();
    const r2 = tickSupplyChain(g.state, null, { force: true });
    expect(r2.produced.iron_ore).toBe(6);
    expect(g.state.supplyChain.stockpile.iron_ore).toBe(12);
  });

  test('(b) on: a raw producer fills its own storage and the stockpile equals the sum', () => {
    const g = setup();
    const a = place(g, MINE, 14, 20);
    const b = place(g, MINE, 30, 20);
    const r = tickSupplyChain(g.state, null, { force: true });
    expect(r.produced.iron_ore).toBe(12); // 6 per mine, bookkeeping as before
    expect(a.storage.iron_ore).toBe(6);
    expect(b.storage.iron_ore).toBe(6);
    expect(g.state.supplyChain.stockpile.iron_ore).toBe(12);
    // aggregate view is the exact sum of all storages
    expect(recomputeStockpileAggregate(g.state).iron_ore).toBe(12);
  });

  test('(c) on: a consumer with empty storage starves even when another building holds the input', () => {
    const g = setup();
    place(g, MINE, 14, 20);
    const mill = place(g, MILL, 24, 20);
    let r = tickSupplyChain(g.state, null, { force: true });
    expect(r.produced.steel).toBeUndefined();
    const sh = g.state.supplyChain.shortages.find((s) => s.id === mill.id);
    expect(sh).toBeDefined();
    expect(sh.missing).toEqual(['iron_ore', 'coal']);
    expect(sh.deficits).toEqual({ iron_ore: 4, coal: 2 });
    // the mine's ore is real stock, but it is not in the mill's storage
    expect(mill.storage.iron_ore || 0).toBe(0);

    // physically deliver the inputs into the mill's storage, then it runs
    expect(creditBuildingStorage(g.state, mill, 'iron_ore', 4)).toBe(4);
    expect(creditBuildingStorage(g.state, mill, 'coal', 2)).toBe(2);
    r = tickSupplyChain(g.state, null, { force: true });
    expect(r.produced.steel).toBe(4);
    expect(mill.storage.steel).toBe(4);
    expect(mill.storage.iron_ore).toBe(0);
    expect(mill.storage.coal).toBe(0);
    expect(g.state.supplyChain.shortages.find((s) => s.id === mill.id)).toBeUndefined();
  });

  test('(d) on: a full output store stops the cycle with a "storage full" shortage', () => {
    const g = setup();
    const mine = place(g, MINE, 14, 20);
    expect(creditBuildingStorage(g.state, mine, 'iron_ore', STORAGE_CAP)).toBe(STORAGE_CAP);
    const r = tickSupplyChain(g.state, null, { force: true });
    expect(r.produced.iron_ore).toBeUndefined();
    expect(mine.storage.iron_ore).toBe(STORAGE_CAP);
    const sh = g.state.supplyChain.shortages.find((s) => s.id === mine.id);
    expect(sh).toBeDefined();
    expect(sh.reason).toBe('storage full');
    expect(sh.missing).toEqual([]);
    expect(sh.deficits).toEqual({});
  });

  test('(e-off) on: the stockpile cap is per building storage, not the global MAX_STOCKPILE', () => {
    expect(STORAGE_CAP).toBeLessThan(MAX_STOCKPILE);
    expect(STORAGE_CAP).toBe(100);
  });
});

describe('physical resources: freight bridge', () => {
  function bridgeState() {
    const st = {
      id: 1, x: 10, y: 10,
      kinds: { rail: true, bus: false, truck: false },
      tiles: [{ x: 10, y: 10, kind: 'rail' }],
      cargo: {}, accepts: {}, rating: {}, lastPickup: {},
    };
    return {
      tick: 24,
      settings: { physicalResources: true },
      cityBuildings: [{ id: 1, buildingId: MINE, originX: 11, originY: 10, stage: 3, storage: { iron_ore: 5 } }],
      stations: [st],
      st,
    };
  }

  test('(e1) on: syncSupplyStations moves real building stock onto the station (nothing conjured)', () => {
    const s = bridgeState();
    const r = syncSupplyStations(s);
    expect(r.ran).toBe(true);
    expect(r.loaded).toBe(5);
    expect(waitingAmount(s.st, 'IORE')).toBe(5);
    expect(s.cityBuildings[0].storage.iron_ore).toBe(0);
    expect(s.supplyChain.stockpile.iron_ore || 0).toBe(0);

    // no stock left: the next sync loads nothing instead of producing cargo from thin air
    s.tick = 48;
    const r2 = syncSupplyStations(s);
    expect(r2.loaded).toBe(0);
    expect(waitingAmount(s.st, 'IORE')).toBe(5);
  });

  test('(e2) on: onStationSupplyDelivery credits the consuming building storage, capped', () => {
    const s = bridgeState();
    s.cityBuildings = [{ id: 2, buildingId: MILL, originX: 10, originY: 13, stage: 3 }];
    const r = onStationSupplyDelivery(s, s.st, 'IORE', 7);
    expect(r.credited).toBe(true);
    expect(r.resourceId).toBe('iron_ore');
    expect(r.amount).toBe(7);
    expect(r.stockpile).toBe(7);
    expect(s.cityBuildings[0].storage.iron_ore).toBe(7);

    const r2 = onStationSupplyDelivery(s, s.st, 'IORE', 200);
    expect(r2.credited).toBe(true);
    expect(r2.amount).toBe(STORAGE_CAP - 7);
    expect(r2.stockpile).toBe(STORAGE_CAP);
    expect(getFreightBridgeStats(s).totalDeliveredFromRail).toBe(STORAGE_CAP);
  });
});

describe('physical resources: construction materials', () => {
  test('(f) consumes steel/concrete from building storages in ascending building id order', () => {
    const state = {
      settings: { physicalResources: true },
      cityBuildings: [
        { id: 9, buildingId: 'auto_workshop', stage: 3, storage: { steel: 5, concrete: 4 } },
        { id: 5, buildingId: 'logistics_hub', stage: 3, storage: { steel: 2, concrete: 1 } },
      ],
      supplyChain: { stockpile: {}, dailyOut: {} },
    };
    expect(recomputeStockpileAggregate(state).steel).toBe(7);
    const r = consumeBuildingMaterials(state, 3, 2);
    expect(r.used).toBe(true);
    expect(r.speedMultiplier).toBeGreaterThan(1);
    // buildings sorted by id: 5 first (2 steel, 1 concrete), then 9 (1 steel, 1 concrete)
    expect(state.cityBuildings[1].storage).toEqual({ steel: 0, concrete: 0 });
    expect(state.cityBuildings[0].storage).toEqual({ steel: 4, concrete: 3 });
    expect(state.supplyChain.stockpile).toEqual({ steel: 4, concrete: 3 });
    expect(state.supplyChain.dailyOut.steel).toBe(3);
    expect(state.supplyChain.dailyOut.concrete).toBe(2);

    const r2 = consumeBuildingMaterials(state, 100, 0);
    expect(r2.used).toBe(false);
    expect(state.cityBuildings[0].storage.steel).toBe(4);
  });
});

describe('physical resources: saves and determinism', () => {
  test('(g) building storage survives a save/load round trip', () => {
    const g = setup();
    const mine = place(g, MINE, 14, 20);
    place(g, MILL, 24, 20);
    tickSupplyChain(g.state, null, { force: true });
    expect(mine.storage.iron_ore).toBe(6);
    const loaded = parseState(serializeState(g.state));
    const rec = loaded.cityBuildings.find((b) => b.id === mine.id);
    expect(rec.storage).toEqual({ iron_ore: 6 });
    expect(loaded.supplyChain.stockpile.iron_ore).toBe(6);
    expect(physicalResourcesEnabled(loaded)).toBe(true);
  });

  test('(h) two identical runs give identical storage and stockpile', () => {
    const run = () => {
      const g = setup({ seed: 7 });
      place(g, MINE, 14, 20);
      place(g, MILL, 24, 20);
      for (let i = 0; i < 3; i++) tickSupplyChain(g.state, null, { force: true });
      return JSON.stringify([g.state.cityBuildings, g.state.supplyChain]);
    };
    const first = run();
    expect(first).toBe(run());
    expect(JSON.parse(first)[1].stockpile.iron_ore).toBeGreaterThan(0);
  });

  test('findConsumerNear: nearest by Manhattan, first by id without coordinates', () => {
    const state = {
      cityBuildings: [
        { id: 7, buildingId: MILL, originX: 40, originY: 20, stage: 3 },
        { id: 3, buildingId: MILL, originX: 12, originY: 20, stage: 3 },
      ],
    };
    expect(findConsumerNear(state, 11, 20, 'iron_ore', 100).id).toBe(3);
    expect(findConsumerNear(state, 38, 20, 'iron_ore', 100).id).toBe(7);
    expect(findConsumerNear(state, null, null, 'iron_ore').id).toBe(3);
    expect(findConsumerNear(state, 11, 20, 'steel', 100)).toBeNull(); // no steel consumer
  });
});

// ---- Inspector UI: the Storage row (tiny fake DOM, same idea as cityServicesAndInspector.test.js) ----
import { openCityBuildingInspector } from '../js/ui/windows/buildingInspector.js';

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
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this);
    for (const c of this.children) c.findAll(pred, out);
    return out;
  }
}

describe('physical resources: inspector Storage row', () => {
  function mount(state, x, y) {
    const origDocument = globalThis.document;
    const origNode = globalThis.Node;
    globalThis.Node = FakeNode;
    globalThis.document = {
      createElement: (tag) => new FakeNode(tag),
      createTextNode: (text) => {
        const n = new FakeNode('#TEXT');
        n._text = String(text);
        return n;
      },
    };
    try {
      const body = new FakeNode('div');
      const app = {
        wm: { open(id, opts) { const refresh = opts.build(body); return { id, opts, body, refresh }; } },
        game: { state },
      };
      const win = openCityBuildingInspector(app, x, y);
      win.refresh();
      return body.textContent;
    } finally {
      globalThis.document = origDocument;
      globalThis.Node = origNode;
    }
  }

  test('shows resource qty/cap for the recipe inputs and outputs when on, hides it when off', () => {
    const on = setup();
    const mine = place(on, MINE, 14, 20);
    tickSupplyChain(on.state, null, { force: true });
    expect(mine.storage.iron_ore).toBe(6);
    const onText = mount(on.state, 15, 21);
    expect(onText).toContain('Storage');
    expect(onText).toContain(`Iron Ore 6/${STORAGE_CAP}`);

    const off = setup({ on: false });
    place(off, MINE, 14, 20);
    tickSupplyChain(off.state, null, { force: true });
    const offText = mount(off.state, 15, 21);
    // the hidden row still holds its label; the value line must stay empty when off
    expect(offText).not.toContain('/' + STORAGE_CAP);
  });
});

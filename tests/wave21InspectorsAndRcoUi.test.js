/**
 * Wave 21 Agent 2 tests:
 *  - tileInfo conduit/utilityLink queries (and Classic Mode cleanliness)
 *  - openTileInfo 1-click Remove wiring for conduits and utility corridors
 *  - STALL_REASON_LABELS in buildingInspector.js and constructionManager.js
 *  - buildingIllustrationSvg & vehicleIllustrationSvg for RCO, utilities, tracklayer_edk, catenary_car
 *  - Building Inspector RCO Fleet & Dispatch, year-round Heat Exchanger/Heating Plant, and Factory Conduits
 *  - Construction Hub utility_link/conduit/RCO quick-link, catenary crew filter, and RCO offices section
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { flatGame } from './helpers.js';
import { tileInfo } from '../js/simulation/queries.js';
import {
  openCityBuildingInspector,
  STALL_REASON_LABELS as BI_STALL_LABELS,
  formatHeatingInspectorStatus,
  getBuildingConduitLinks,
} from '../js/ui/windows/buildingInspector.js';
import {
  openConstructionManager,
  CONSTRUCTION_HUB_TABS,
  CREW_FILTERS,
  STALL_REASON_LABELS as CM_STALL_LABELS,
} from '../js/ui/windows/constructionManager.js';
import { openTileInfo } from '../js/ui/windows/tileInfo.js';
import {
  buildingIllustrationSvg,
  vehicleIllustrationSvg,
} from '../js/ui/illustrations.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import {
  registerRailConstructionOffice,
  assignTracklayerToOffice,
} from '../js/simulation/railConstruction.js';

class FakeNode {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.className = '';
    this.style = {};
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.parentNode = null;
    this.listeners = {};
    this._text = '';
    this.disabled = false;
    this.title = '';
    this.value = '';
    this.checked = false;
    this.onclick = null;
    this.classList = {
      toggle: (cls, force) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        const on = force === undefined ? !set.has(cls) : !!force;
        if (on) set.add(cls);
        else set.delete(cls);
        this.className = [...set].join(' ');
      },
      add: (cls) => this.classList.toggle(cls, true),
      remove: (cls) => this.classList.toggle(cls, false),
      contains: (cls) => this.className.split(/\s+/).includes(cls),
    };
  }
  get firstChild() { return this.children[0] || null; }
  get textContent() {
    if (this.children.length === 0) return this._text;
    return this._text + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(' ');
  }
  set textContent(v) { this._text = String(v ?? ''); this.children = []; }
  appendChild(c) {
    if (c != null) {
      if (typeof c === 'object') c.parentNode = this;
      this.children.push(c);
    }
    return c;
  }
  append(...nodes) { for (const n of nodes) this.appendChild(n); }
  insertBefore(node, ref) {
    if (node && typeof node === 'object') node.parentNode = this;
    const idx = this.children.indexOf(ref);
    if (idx >= 0) this.children.splice(idx, 0, node);
    else this.children.unshift(node);
    return node;
  }
  removeChild(c) {
    const idx = this.children.indexOf(c);
    if (idx >= 0) this.children.splice(idx, 1);
    return c;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  querySelector(sel) {
    const cls = sel && sel.startsWith('.') ? sel.slice(1) : null;
    for (const c of this.children) {
      if (!c || typeof c !== 'object') continue;
      if (cls && c.classList && c.classList.contains(cls)) return c;
      if (typeof c.querySelector === 'function') {
        const hit = c.querySelector(sel);
        if (hit) return hit;
      }
    }
    return null;
  }
  replaceChildren(...nodes) {
    this.children = [];
    for (const n of nodes) this.appendChild(n);
  }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  click() {
    if (this.disabled) return;
    if (typeof this.onclick === 'function') this.onclick();
    for (const fn of this.listeners.click || []) fn();
  }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this);
    for (const c of this.children) {
      if (c && typeof c.findAll === 'function') c.findAll(pred, out);
    }
    return out;
  }
}

describe('Wave 21 — tileInfo conduit & utilityLink queries', () => {
  test('Classic tileInfo omits factoryConduits and utilityLinks when none cross the tile', () => {
    const g = flatGame();
    const info = tileInfo(g.state, 10, 10);
    expect('factoryConduits' in info).toBe(false);
    expect('utilityLinks' in info).toBe(false);
  });

  test('tileInfo attaches matching factoryConduits and utilityLinks only on crossed tiles', () => {
    const g = flatGame();
    g.state.factoryConduits = {
      nextId: 2,
      links: [
        {
          id: 1,
          kind: 'conveyor',
          fromId: 10,
          toId: 11,
          tiles: [{ x: 10, y: 10 }, { x: 11, y: 10 }],
          throughput: 12,
          lastMoved: 6,
          lastResId: 'coal',
        },
      ],
    };
    g.state.utilityLinks = {
      nextId: 2,
      links: [
        {
          id: 1,
          kind: 'heating_pipe',
          x0: 10,
          y0: 10,
          x1: 12,
          y1: 10,
          tiles: [{ x: 10, y: 10 }, { x: 11, y: 10 }, { x: 12, y: 10 }],
        },
      ],
    };

    const hit = tileInfo(g.state, 11, 10);
    expect(hit.factoryConduits).toHaveLength(1);
    expect(hit.factoryConduits[0].id).toBe(1);
    expect(hit.utilityLinks).toHaveLength(1);
    expect(hit.utilityLinks[0].kind).toBe('heating_pipe');
    expect(hit.lines.some((l) => l.includes('Conveyor') && l.includes('coal'))).toBe(true);
    expect(hit.lines.some((l) => l.includes('heating pipe'))).toBe(true);

    const miss = tileInfo(g.state, 20, 20);
    expect('factoryConduits' in miss).toBe(false);
    expect('utilityLinks' in miss).toBe(false);
  });
});

describe('Wave 21 — STALL_REASON_LABELS & Construction Hub config', () => {
  test('buildingInspector and constructionManager expose RCO & material stall reason labels', () => {
    for (const key of [
      'no_rail_connection_to_rco',
      'no_tracklayer_available',
      'no_catenary_car_available',
      'out_of_materials',
    ]) {
      expect(typeof BI_STALL_LABELS[key]).toBe('string');
      expect(BI_STALL_LABELS[key].length).toBeGreaterThan(0);
    }
    for (const key of [
      'no_rail_connection_to_rco',
      'no_tracklayer_available',
      'no_catenary_car_available',
    ]) {
      expect(typeof CM_STALL_LABELS[key]).toBe('string');
      expect(CM_STALL_LABELS[key].length).toBeGreaterThan(0);
    }
  });

  test('CONSTRUCTION_HUB_TABS includes utility_link, conduit, and RCO quick-link; CREW_FILTERS includes catenary', () => {
    const cityTab = CONSTRUCTION_HUB_TABS.find((t) => t.id === 'city');
    const railTab = CONSTRUCTION_HUB_TABS.find((t) => t.id === 'rail');
    expect(cityTab.tools.some((t) => t.id === 'utility_link')).toBe(true);
    expect(cityTab.tools.some((t) => t.id === 'conduit')).toBe(true);
    expect(railTab.tools.some((t) => t.buildingId === 'rail_construction_office')).toBe(true);
    expect(CREW_FILTERS.some(([id]) => id === 'catenary')).toBe(true);
  });
});

describe('Wave 21 — Pure-code SVG illustrations', () => {
  test('buildingIllustrationSvg returns distinct valid SVGs for all 6 utility/RCO buildings', () => {
    const ids = [
      'heat_exchanger',
      'rail_construction_office',
      'heating_plant',
      'power_substation',
      'water_tower',
      'water_pumping_station',
    ];
    const seen = new Set();
    for (const id of ids) {
      const svg = buildingIllustrationSvg(id);
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg.includes('</svg>')).toBe(true);
      expect(svg.includes(`data-building="${id}"`)).toBe(true);
      seen.add(svg);
    }
    expect(seen.size).toBe(ids.length);
  });

  test('vehicleIllustrationSvg renders distinct side-profile SVGs for tracklayer_edk and catenary_car', () => {
    const edk = vehicleIllustrationSvg({ id: 'tracklayer_edk', name: 'EDK-300 Tracklayer Crane' });
    const cat = vehicleIllustrationSvg({ id: 'catenary_car', name: 'Catenary Wiring Car' });
    const truck = vehicleIllustrationSvg({ id: 'trk_bulk', kind: 'truck', name: 'Bulk Truck' });
    expect(edk.startsWith('<svg')).toBe(true);
    expect(edk.includes('</svg>')).toBe(true);
    expect(cat.startsWith('<svg')).toBe(true);
    expect(cat.includes('</svg>')).toBe(true);
    expect(edk).not.toBe(cat);
    expect(edk).not.toBe(truck);
    expect(cat).not.toBe(truck);
  });
});

describe('Wave 21 — Inspector heating & conduit helpers', () => {
  test('formatHeatingInspectorStatus shows year-round for heat_exchanger and highlights >100% overload', () => {
    const state = {
      settings: { physicalUtilityCorridors: true },
      citizenNeeds: { winter: false, heatingRatio: 0.9 },
      heatingNetwork: {
        networks: [{ id: 1, supply: 1200, demand: 960, ratio: 1, nodes: [1, 2] }],
        exchangerLoad: { 2: 1.2 },
        byBuilding: { 99: 0.72 },
        unheated: 0,
      },
    };

    const overloaded = formatHeatingInspectorStatus(state, { id: 2, buildingId: 'heat_exchanger' });
    expect(overloaded.show).toBe(true);
    expect(overloaded.overloaded).toBe(true);
    expect(overloaded.text).toContain('120%');
    expect(overloaded.text).toContain('960 / 800 pop');
    expect(overloaded.text).toContain('Connected — 1200/960 pop');

    const disconnected = formatHeatingInspectorStatus(state, { id: 3, buildingId: 'heat_exchanger' });
    expect(disconnected.show).toBe(true);
    expect(disconnected.overloaded).toBe(false);
    expect(disconnected.text).toContain('No plant connected');
    expect(disconnected.text).toContain('Requires heating pipe');

    const plant = formatHeatingInspectorStatus(state, { id: 1, buildingId: 'heating_plant' });
    expect(plant.show).toBe(true);
    expect(plant.text).toContain('Connected — 1200/960 pop');

    const home = formatHeatingInspectorStatus(state, { id: 99, buildingId: 'cottage' });
    expect(home.show).toBe(true);
    expect(home.text).toContain('72%');
  });

  test('getBuildingConduitLinks returns incoming/outgoing conduit metadata for completed buildings', () => {
    const state = {
      cityBuildings: [
        { id: 1, buildingId: 'coal_mine', stage: 3 },
        { id: 2, buildingId: 'steel_mill', stage: 3 },
      ],
      factoryConduits: {
        links: [
          { id: 7, kind: 'conveyor', fromId: 1, toId: 2, throughput: 15, lastMoved: 10, lastResId: 'coal' },
        ],
      },
    };
    const outLinks = getBuildingConduitLinks(state, state.cityBuildings[0]);
    expect(outLinks).toHaveLength(1);
    expect(outLinks[0].direction).toBe('out');
    expect(outLinks[0].kind).toBe('conveyor');
    expect(outLinks[0].lastResId).toBe('coal');
    expect(outLinks[0].lastMoved).toBe(10);
    expect(outLinks[0].throughput).toBe(15);

    const inLinks = getBuildingConduitLinks(state, state.cityBuildings[1]);
    expect(inLinks).toHaveLength(1);
    expect(inLinks[0].direction).toBe('in');
  });
});

describe('Wave 21 — Mounted UI integration (Building Inspector, Tile Info, Construction Hub)', () => {
  let origDocument;
  let origNode;

  beforeEach(() => {
    origDocument = globalThis.document;
    origNode = globalThis.Node;
    globalThis.Node = FakeNode;
    globalThis.document = {
      createElement: (tag) => new FakeNode(tag),
      createTextNode: (t) => {
        const n = new FakeNode('#text');
        n._text = String(t ?? '');
        return n;
      },
    };
  });

  afterEach(() => {
    globalThis.document = origDocument;
    globalThis.Node = origNode;
  });

  test('openCityBuildingInspector wires RCO Fleet & Dispatch buttons and Factory Conduit Remove', () => {
    const g = flatGame();
    g.state.company.money = 1e6;
    // Provide adjacent road and rail tiles so rail_construction_office passes placement validation
    g.state.map.tiles[9 * g.state.map.width + 10].road = 1;
    g.state.map.tiles[12 * g.state.map.width + 10].rail = 1;
    const placed = placeCityBuilding(g.state, g.state.company, 'rail_construction_office', 10, 10, 0, { free: true });
    expect(placed.ok).toBe(true);
    const rcoBuilding = placed.building;
    const reg = registerRailConstructionOffice(g.state, {
      buildingId: rcoBuilding.id,
      originX: rcoBuilding.originX,
      originY: rcoBuilding.originY,
      w: rcoBuilding.w,
      h: rcoBuilding.h,
    });
    expect(reg.ok).toBe(true);

    // Attach a conduit to test the Factory Conduits section + Remove button
    g.state.factoryConduits = {
      nextId: 2,
      links: [
        {
          id: 42,
          kind: 'pipeline',
          fromId: rcoBuilding.id,
          toId: 999,
          tiles: [{ x: 10, y: 10 }],
          throughput: 20,
          lastMoved: 8,
          lastResId: 'fuel',
        },
      ],
    };

    const assignedCalls = [];
    const removedConduits = [];
    const body = new FakeNode('div');
    const mockApp = {
      wm: {
        open(id, opts) {
          const refresh = opts.build(body);
          return { id, body, refresh };
        },
      },
      game: {
        state: g.state,
        assignTracklayerToOffice(officeId, vehicleType) {
          assignedCalls.push({ officeId, vehicleType });
          return assignTracklayerToOffice(g.state, officeId, vehicleType, { free: true });
        },
        removeFactoryConduit(linkId) {
          removedConduits.push(linkId);
          g.state.factoryConduits.links = g.state.factoryConduits.links.filter((l) => l.id !== linkId);
          return { ok: true };
        },
      },
    };

    openCityBuildingInspector(mockApp, 10, 10);
    expect(body.textContent).toContain('RCO Fleet & Dispatch');
    expect(body.textContent).toContain('0 / 4');
    expect(body.textContent).toContain('Factory Conduits');
    expect(body.textContent).toContain('Pipeline');

    const buttons = body.findAll((n) => n.tagName === 'BUTTON');
    const edkBtn = buttons.find((b) => b.textContent.includes('+EDK-300 Tracklayer'));
    const catBtn = buttons.find((b) => b.textContent.includes('+Catenary Car'));
    const remBtn = buttons.find((b) => b.textContent === 'Remove');
    expect(edkBtn).toBeDefined();
    expect(catBtn).toBeDefined();
    expect(remBtn).toBeDefined();

    edkBtn.click();
    catBtn.click();
    expect(assignedCalls).toEqual([
      { officeId: reg.office.id, vehicleType: 'tracklayer_edk' },
      { officeId: reg.office.id, vehicleType: 'catenary_car' },
    ]);
    expect(body.textContent).toContain('2 / 4');

    remBtn.click();
    expect(removedConduits).toEqual([42]);
  });

  test('openTileInfo displays conduits and utility corridors with 1-click Remove buttons', () => {
    const g = flatGame();
    g.state.factoryConduits = {
      nextId: 2,
      links: [{ id: 5, kind: 'conveyor', fromId: 1, toId: 2, tiles: [{ x: 14, y: 14 }], throughput: 12, lastMoved: 4, lastResId: 'coal' }],
    };
    g.state.utilityLinks = {
      nextId: 2,
      links: [{ id: 9, kind: 'power_line', x0: 14, y0: 14, x1: 15, y1: 14, tiles: [{ x: 14, y: 14 }, { x: 15, y: 14 }] }],
    };

    const calls = [];
    const body = new FakeNode('div');
    const mockApp = {
      wm: {
        close() {},
        open(id, opts) {
          const refresh = opts.build(body);
          refresh();
          return { id, body, refresh };
        },
      },
      game: {
        tileInfo: (x, y) => tileInfo(g.state, x, y),
        removeFactoryConduit: (id) => {
          calls.push(['conduit', id]);
          g.state.factoryConduits.links = [];
          return { ok: true };
        },
        removeUtilityLink: (x, y, kind) => {
          calls.push(['utility', x, y, kind]);
          g.state.utilityLinks.links = [];
          return { ok: true };
        },
      },
    };

    openTileInfo(mockApp, { x: 14, y: 14 });
    expect(body.textContent).toContain('Conveyor');
    expect(body.textContent).toContain('Power Line');

    const removeButtons = body.findAll((n) => n.tagName === 'BUTTON' && n.textContent === 'Remove');
    expect(removeButtons.length).toBe(2);
    removeButtons[0].click();
    const afterFirst = body.findAll((n) => n.tagName === 'BUTTON' && n.textContent === 'Remove');
    expect(afterFirst.length).toBe(1);
    afterFirst[0].click();

    expect(calls).toEqual([
      ['conduit', 5],
      ['utility', 14, 14, 'power_line'],
    ]);
  });

  test('openConstructionManager renders Rail Construction Offices and wires +Tracklayer / +Catenary Car', () => {
    const g = flatGame();
    g.state.company.money = 1e6;
    const reg = registerRailConstructionOffice(g.state, { x: 12, y: 12, name: 'Central RCO' });
    expect(reg.ok).toBe(true);

    const assigned = [];
    const body = new FakeNode('div');
    const mockApp = {
      wm: {
        open(id, opts) {
          const refresh = opts.build(body);
          refresh();
          return { id, body, refresh };
        },
      },
      game: {
        state: g.state,
        assignTracklayerToOffice(officeId, vehicleType) {
          assigned.push({ officeId, vehicleType });
          return assignTracklayerToOffice(g.state, officeId, vehicleType, { free: true });
        },
      },
      renderer: { overlay: {} },
      ui: {},
      setTool() {},
      centerOn() {},
      exec(r) { return r; },
    };

    openConstructionManager(mockApp, { tab: 'crews' });
    expect(body.textContent).toContain('Rail Construction Offices');
    expect(body.textContent).toContain('Central RCO');

    const buttons = body.findAll((n) => n.tagName === 'BUTTON');
    const edkBtn = buttons.find((b) => b.textContent.includes('+Tracklayer'));
    const catBtn = buttons.find((b) => b.textContent.includes('+Catenary Car'));
    expect(edkBtn).toBeDefined();
    expect(catBtn).toBeDefined();
    edkBtn.click();
    catBtn.click();

    expect(assigned).toEqual([
      { officeId: reg.office.id, vehicleType: 'tracklayer_edk' },
      { officeId: reg.office.id, vehicleType: 'catenary_car' },
    ]);
  });
});

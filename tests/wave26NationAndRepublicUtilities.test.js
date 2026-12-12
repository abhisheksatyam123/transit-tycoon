/**
 * Wave 26 — Nation Mode Convoys/Demolition/Milestones, Republic Survival/Utilities,
 * Dispatch Loops, Fuel Accounting & Construction Hub UI tests.
 */
import { describe, test, expect } from 'bun:test';

import { commitNationPlacement } from '../js/ui/tools/nationBuildTool.js';
import {
  initNationConstruction,
  startNationConstruction,
  demolishNationStructure,
} from '../js/simulation/nationConstruction.js';
import { evaluateNationChronicle } from '../js/simulation/nationChronicle.js';
import { recomputeWaterNetwork } from '../js/simulation/waterNetwork.js';
import { tickTechnicalServices } from '../js/simulation/technicalServices.js';
import { recomputeHeatingNetwork } from '../js/simulation/heatingNetwork.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import {
  registerConstructionOffice,
  queueConstructionJob,
  constructionTick,
} from '../js/simulation/constructionManager.js';
import { demolishCityBuilding } from '../js/simulation/cityBuildings.js';
import { tickFuel, refuelVehicleNearTile, recomputeFuelNetwork } from '../js/simulation/fuel.js';
import { VEHICLE_FUEL_TANK } from '../js/config/fuelBuildings.js';
import {
  CREW_FILTERS,
  JOB_KIND_LABELS,
  openConstructionManager,
} from '../js/ui/windows/constructionManager.js';
import { openNewGame } from '../js/ui/windows/newGame.js';
function makeFlatMap(w = 24, h = 24) {
  const tiles = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      tiles.push({ x, y, terrain: 'grass', height: 2, road: 0, rail: 0, building: null, trees: 0 });
    }
  }
  return { width: w, height: h, tiles };
}

function makeNationMap(w = 24, h = 24) {
  const map = makeFlatMap(w, h);
  map.deposits = {};
  return map;
}

function makeNationState(overrides = {}) {
  const state = {
    day: 1,
    year: 1900,
    map: makeNationMap(24, 24),
    nation: {
      enabled: true,
      era: 'stone_age',
      researchPoints: 0,
      unlocked: ['foraging_stone'],
    },
    nationStockpile: { timber: 40, stone: 30, clay: 25, food: 40 },
    nationBuildings: [],
    nationConstructionSites: [],
    ...overrides,
  };
  return state;
}

class FakeNode {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.children = [];
    this.style = {};
    this.textContent = '';
    this.title = '';
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this._classes = new Set();
    this.dataset = {};
    this.parentNode = null;
    this._attrs = {};
    this._listeners = {};
    this.classList = {
      add: (...cs) => { cs.forEach((c) => { if (c) this._classes.add(c); }); },
      remove: (...cs) => { cs.forEach((c) => this._classes.delete(c)); },
      toggle: (c, force) => {
        if (force === undefined) {
          if (this._classes.has(c)) { this._classes.delete(c); return false; }
          this._classes.add(c); return true;
        }
        if (force) this._classes.add(c); else this._classes.delete(c);
        return !!force;
      },
      contains: (c) => this._classes.has(c),
    };
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) {
    this._classes.clear();
    String(v || '').split(/\s+/).filter(Boolean).forEach((c) => this._classes.add(c));
  }
  get firstChild() { return this.children[0] || null; }
  setAttribute(k, v) {
    this._attrs[k] = String(v);
    if (k.startsWith('data-')) {
      const dk = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[dk] = String(v);
    }
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  removeChild(it) {
    const i = this.children.indexOf(it);
    if (i >= 0) this.children.splice(i, 1);
    return it;
  }
  insertBefore(it, ref) {
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i >= 0) this.children.splice(i, 0, it);
    else this.children.push(it);
    return it;
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; }
  append(...items) {
    for (const it of items) {
      if (it != null && typeof it === 'object') this.children.push(it);
      else if (typeof it === 'string') this.textContent += it;
    }
  }
  appendChild(it) {
    if (it != null && typeof it === 'object') this.children.push(it);
    return it;
  }
  replaceChildren(...items) {
    this.children.length = 0;
    this.append(...items);
  }
  addEventListener(ev, fn) {
    if (!this._listeners[ev]) this._listeners[ev] = [];
    this._listeners[ev].push(fn);
  }
  dispatchEvent(ev) {
    const list = this._listeners[ev.type] || [];
    list.forEach((fn) => fn(ev));
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => {
      if (!n || typeof n !== 'object') return;
      if (sel.startsWith('.') && n.classList?.contains(sel.slice(1))) out.push(n);
      else if (sel.startsWith('[') && sel.endsWith(']')) {
        const inner = sel.slice(1, -1);
        const [k, v] = inner.split('=');
        const val = n.getAttribute?.(k);
        if (v ? val === v.replace(/^['"]|['"]$/g, '') : val != null) out.push(n);
      }
      if (Array.isArray(n.children)) n.children.forEach(walk);
    };
    walk(this);
    return out;
  }
  remove() {}
}

function makeFakeDom() {
  const makeNode = (tag) => new FakeNode(tag);
  return {
    createElement(tag) { return makeNode(tag); },
    createTextNode(txt) { const n = new FakeNode('#text'); n.nodeType = 3; n.textContent = String(txt); return n; },
    createDocumentFragment() { return makeNode('fragment'); },
  };
}

describe('Wave 26 — Nation Mode Convoys, Demolition, Day-0 Ratios & Milestones', () => {
  test('commitNationPlacement passes pullFromStockpile: false by default so freight convoys deliver materials', () => {
    const state = makeNationState();
    const beforeTimber = state.nationStockpile.timber;
    const beforeClay = state.nationStockpile.clay;

    const res = commitNationPlacement(state, 'mudbrick_huts', 4, 4);
    expect(res.ok).toBe(true);
    expect(res.site).toBeDefined();
    expect(res.site.status).toBe('awaiting_materials');
    expect(state.nationStockpile.timber).toBe(beforeTimber);
    expect(state.nationStockpile.clay).toBe(beforeClay);
    const totalDelivered = Object.values(res.site.delivered).reduce((a, b) => a + b, 0);
    expect(totalDelivered).toBe(0);
  });

  test('startNationConstruction with pullFromStockpile: true transitions site.status to constructing immediately when materials are complete', () => {
    const state = makeNationState({
      nationStockpile: { timber: 100, stone: 100, clay: 100, food: 100 },
    });
    const res = startNationConstruction(state, 'mudbrick_huts', 6, 6, { pullFromStockpile: true });
    expect(res.ok).toBe(true);
    expect(res.site.status).toBe('constructing');
  });

  test('demolishNationStructure cancels and refunds in-transit nationConvoys and clears staffingByBuildingId', () => {
    const state = makeNationState({
      nationStockpile: { timber: 10, stone: 5, clay: 2 },
      nationPop: {
        total: 30,
        staffingByBuildingId: { nb_completed: { assigned: 4, staffingRatio: 1 }, nb_other: { assigned: 2, staffingRatio: 1 } },
      },
      nationBuildings: [
        { id: 'nb_completed', buildingId: 'mudbrick_huts', x: 2, y: 2, footprint: [1, 1], stage: 3 },
      ],
    });
    const placed = startNationConstruction(state, 'mudbrick_huts', 8, 8, { pullFromStockpile: false });
    expect(placed.ok).toBe(true);
    const siteId = placed.site.id;

    state.nationConvoys = [
      { id: 'nc_1', siteId, cargo: { timber: 7, clay: 3 }, daysRemaining: 2 },
      { id: 'nc_2', siteId, resourceId: 'stone', qty: 4, daysRemaining: 1 },
      { id: 'nc_keep', siteId: 'nb_other_site', cargo: { timber: 9 }, daysRemaining: 3 },
    ];

    const demSite = demolishNationStructure(state, siteId);
    expect(demSite.ok).toBe(true);
    expect(state.nationConvoys.map((c) => c.id)).toEqual(['nc_keep']);
    expect(state.nationStockpile.timber).toBe(17);
    expect(state.nationStockpile.clay).toBe(5);
    expect(state.nationStockpile.stone).toBe(9);

    const demBld = demolishNationStructure(state, 'nb_completed');
    expect(demBld.ok).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(state.nationPop.staffingByBuildingId, 'nb_completed')).toBe(false);
    expect(state.nationPop.staffingByBuildingId.nb_other).toBeDefined();
  });

  test('initNationConstruction initializes Day-0 utility ratios to 1 when pop is 0 and 0 when pop > 0 with 0 supply', () => {
    const emptyState = makeNationState({ nationPop: { total: 0 } });
    initNationConstruction(emptyState);
    expect(emptyState.nationServices.waterRatio).toBe(1);
    expect(emptyState.nationServices.sewageRatio).toBe(1);
    expect(emptyState.nationServices.heatingRatio).toBe(1);
    expect(emptyState.nationServices.healthRatio).toBe(1);

    const popState = makeNationState({ nationPop: { total: 25 } });
    initNationConstruction(popState);
    expect(popState.nationServices.waterDemand).toBe(25);
    expect(popState.nationServices.waterRatio).toBe(0);
    expect(popState.nationServices.sewageRatio).toBe(0);
    expect(popState.nationServices.heatingRatio).toBe(0);
    expect(popState.nationServices.healthRatio).toBe(0);
  });

  test('era_modern milestone requires eraRank >= 5 (information_age), not rank 4 (modern_industrial)', () => {
    const state = makeNationState({
      nation: { enabled: true, era: 'modern_industrial', researchPoints: 0, unlocked: [] },
    });
    const batchRank4 = evaluateNationChronicle(state);
    expect(batchRank4.some((m) => m.id === 'era_industrial')).toBe(true);
    expect(batchRank4.some((m) => m.id === 'era_modern')).toBe(false);

    state.nation.era = 'information_age';
    const batchRank5 = evaluateNationChronicle(state);
    expect(batchRank5.some((m) => m.id === 'era_modern')).toBe(true);
  });

  test('newGame preserves scenarioSettings and allows manualTownEvolutionUntilInfoAge in Nation Mode', async () => {
    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    globalThis.Node = FakeNode;
    globalThis.document = makeFakeDom();
    try {
      let capturedOpts = null;
      const body = globalThis.document.createElement('div');
      const app = {
        wm: {
          windows: new Map(),
          open(_id, cfg) {
            const win = { close() {} };
            cfg.build(body, win);
            return win;
          },
        },
        async newGame(opts) { capturedOpts = opts; },
        open() {},
        game: { state: { nation: { enabled: true } } },
      };

      openNewGame(app);
      // Locate style select, manualTownEvo checkbox, and Start button
      const walk = (n, fn) => {
        if (!n || typeof n !== 'object') return;
        fn(n);
        if (Array.isArray(n.children)) n.children.forEach((c) => walk(c, fn));
      };
      await new Promise((r) => setTimeout(r, 10));
      let styleSel = null;
      let manualChk = null;
      let startBtn = null;
      const textOf = (n) => {
        if (!n || typeof n !== 'object') return '';
        let s = n.textContent || '';
        if (Array.isArray(n.children)) for (const c of n.children) s += ' ' + textOf(c);
        return s;
      };
      walk(body, (n) => {
        if (n.tagName === 'SELECT' && n.children.some((o) => o.value === 'nation' || o.getAttribute?.('value') === 'nation')) styleSel = n;
        if (n.tagName === 'LABEL' && textOf(n).includes('Manual Town Evolution')) {
          walk(n, (c) => { if (c.tagName === 'INPUT' && (c.type === 'checkbox' || c.getAttribute('type') === 'checkbox')) manualChk = c; });
        }
        if (n.tagName === 'BUTTON' && /start new game/i.test(n.textContent)) startBtn = n;
      });

      expect(styleSel).toBeTruthy();
      expect(manualChk).toBeTruthy();
      expect(startBtn).toBeTruthy();

      // The scenario list defaults to the Singularity campaign (which locks the play style); pick a random world.
      let scenarioSel = null;
      walk(body, (n) => { if (n.tagName === 'SELECT' && n.children.some((o) => o.value === 'random' || o.getAttribute?.('value') === 'random')) scenarioSel = scenarioSel || n; });
      if (scenarioSel) { scenarioSel.value = 'random'; scenarioSel.dispatchEvent({ type: 'change' }); }

      styleSel.value = 'nation';
      styleSel.dispatchEvent({ type: 'change' });
      expect(manualChk.disabled).toBe(false);
      manualChk.checked = true;
      manualChk.dispatchEvent({ type: 'change' });

      startBtn.dispatchEvent({ type: 'click' });
      await new Promise((r) => setTimeout(r, 10));
      expect(capturedOpts).toBeTruthy();
      expect(capturedOpts.nationMode).toBe(true);
      expect(capturedOpts.settings?.manualTownEvolutionUntilInfoAge).toBe(true);
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });
});

describe('Wave 26 — Republic Utilities, Technical Services, Construction & Fuel Fixes', () => {
  test('waterNetwork credits tankerSewageUntil >= tick to reduce untreatedSewage', () => {
    const state = {
      tick: 100,
      settings: { waterNetwork: true, republicMode: true },
      cityBuildings: [
        { id: 1, buildingId: 'water_pump', originX: 4, originY: 4, stage: 3, lastRan: true },
        { id: 2, buildingId: 'water_tower', originX: 6, originY: 4, stage: 3 },
        { id: 3, buildingId: 'apartment_block', category: 'residential', originX: 8, originY: 4, stage: 3, pop: 100 },
      ],
      technicalServices: { tankerWaterUntil: {}, tankerSewageUntil: {} },
    };

    const before = recomputeWaterNetwork(state);
    expect(before.untreatedSewage).toBeGreaterThan(0);

    // Activate sewage tanker at exact current tick (>= tick)
    state.technicalServices.tankerSewageUntil[3] = 100;
    const after = recomputeWaterNetwork(state);
    expect(after.untreatedSewage).toBe(0);
    expect(after.networks[0].sewageRatio).toBe(1);
  });

  test('waterNetwork scales water_pump output by powerRatio when powerGrid is enabled', () => {
    const state = {
      tick: 10,
      settings: { waterNetwork: true, powerGrid: true },
      powerGrid: { byBuilding: { 1: 0.5 } },
      cityBuildings: [
        { id: 1, buildingId: 'water_pump', originX: 4, originY: 4, stage: 3, lastRan: true },
        { id: 2, buildingId: 'water_tower', originX: 6, originY: 4, stage: 3 },
      ],
    };

    const brownout = recomputeWaterNetwork(state);
    state.powerGrid.byBuilding[1] = 1;
    const full = recomputeWaterNetwork(state);

    expect(brownout.networks[0].supply).toBeCloseTo(full.networks[0].supply * 0.5, 4);
  });

  test('garbage truck returns early on avail <= 0 and refunds payload when pathToSink is null', () => {
    const map = makeFlatMap(20, 20);
    for (let x = 2; x <= 8; x++) map.tiles[5 * map.width + x].road = 0xF;

    // Case 1: avail === 0 -> immediately returns without driving to sink
    const state1 = {
      tick: 20,
      map,
      settings: { republicMode: true, wasteManagement: true },
      cityBuildings: [
        { id: 1, buildingId: 'technical_services_office', originX: 2, originY: 4, w: 1, h: 1, stage: 3 },
        { id: 2, buildingId: 'apartment_block', originX: 6, originY: 4, w: 1, h: 1, stage: 3 },
        { id: 3, buildingId: 'recycling_plant', originX: 8, originY: 4, w: 2, h: 2, stage: 3 },
      ],
      technicalServices: {
        nextTripId: 2,
        wasteByBuilding: { 2: 0 },
        collectedWasteCycle: 0,
        fires: {},
        tankerWaterUntil: {},
        tankerSewageUntil: {},
        trips: [{
          id: 1,
          officeId: 1,
          role: 'garbage',
          phase: 'working',
          workTicksLeft: 1,
          x: 6,
          y: 5,
          dir: 0,
          progress: 0,
          speed: 0.5,
          path: [{ x: 6, y: 5 }],
          pathIndex: 0,
          targetBuildingId: 2,
          sinkBuildingId: 3,
          payload: 0,
        }],
      },
    };
    tickTechnicalServices(state1);
    expect(state1.technicalServices.trips[0].phase).toBe('returning');
    expect(state1.technicalServices.trips[0].payload).toBe(0);

    // Case 2: avail > 0 but sink demolished (pathToSink is null) -> refunds waste & resets payload
    const state2 = {
      tick: 20,
      map,
      settings: { republicMode: true, wasteManagement: true },
      cityBuildings: [
        { id: 1, buildingId: 'technical_services_office', originX: 2, originY: 4, w: 1, h: 1, stage: 3 },
        { id: 2, buildingId: 'apartment_block', originX: 6, originY: 4, w: 1, h: 1, stage: 3 },
      ],
      technicalServices: {
        nextTripId: 2,
        wasteByBuilding: { 2: 12 },
        collectedWasteCycle: 0,
        fires: {},
        tankerWaterUntil: {},
        tankerSewageUntil: {},
        trips: [{
          id: 1,
          officeId: 1,
          role: 'garbage',
          phase: 'working',
          workTicksLeft: 1,
          x: 6,
          y: 5,
          dir: 0,
          progress: 0,
          speed: 0.5,
          path: [{ x: 6, y: 5 }],
          pathIndex: 0,
          targetBuildingId: 2,
          sinkBuildingId: 999, // missing sink
          payload: 0,
        }],
      },
    };
    tickTechnicalServices(state2);
    expect(state2.technicalServices.wasteByBuilding[2]).toBe(12);
    expect(state2.technicalServices.trips[0].payload).toBe(0);
    expect(state2.technicalServices.trips[0].phase).toBe('returning');
  });

  test('heatingNetwork requires lastRan === true and supplyChain gates coal_power_plant lastRan', () => {
    const plant = { id: 1, buildingId: 'heating_plant', originX: 4, originY: 4, w: 2, h: 2, stage: 3 };
    const home = { id: 2, buildingId: 'apartment_block', category: 'residential', originX: 8, originY: 4, stage: 3, pop: 100 };
    const state = {
      settings: { republicMode: true },
      cityBuildings: [plant, home],
    };

    // Undefined lastRan must not provide heat
    recomputeHeatingNetwork(state);
    expect(state.heatingNetwork.byBuilding[2]).toBe(0);

    plant.lastRan = true;
    recomputeHeatingNetwork(state);
    expect(state.heatingNetwork.byBuilding[2]).toBe(1);

    // coal_power_plant in Republic Mode (even with powerGrid off) records lastRan via isHeatingBuilding
    const coalPlant = {
      id: 10,
      buildingId: 'coal_power_plant',
      originX: 4,
      originY: 4,
      w: 2,
      h: 2,
      stage: 3,
      storage: { coal: 0 },
    };
    const scState = {
      tick: 100,
      settings: { republicMode: true, physicalResources: true, powerGrid: false },
      cityBuildings: [coalPlant, home],
    };
    tickSupplyChain(scState, null, { force: true });
    expect(coalPlant.lastRan).toBe(false);
    expect(scState.heatingNetwork.byBuilding[2]).toBe(0);

    coalPlant.storage.coal = 10;
    tickSupplyChain(scState, null, { force: true });
    expect(coalPlant.lastRan).toBe(true);
    expect(scState.heatingNetwork.byBuilding[2]).toBe(1);
  });

  test('officesInRangeOfJob filters Construction Offices by ownerId', () => {
    const map = makeFlatMap(20, 20);
    for (let x = 2; x <= 10; x++) map.tiles[5 * map.width + x].road = 1;
    const state = {
      tick: 1,
      date: { year: 1960, month: 0, day: 1 },
      map,
      company: { id: 1, money: 100000 },
      companies: [{ id: 1, money: 100000 }, { id: 2, money: 100000 }],
      news: [],
      notifications: [],
      settings: { stagedConstruction: true, realisticConstruction: true },
    };

    // Register a Construction Office owned by company 2
    registerConstructionOffice(state, {
      x: 3,
      y: 5,
      ownerId: 2,
      range: 20,
      requireRoad: false,
      workersAvailable: 20,
      vehicles: ['excavator', 'paver', 'roller'],
    });

    // Enqueue a job owned by company 1
    const enq = queueConstructionJob(
      { state },
      {
        kind: 'road',
        label: 'Test Road',
        x0: 5,
        y0: 5,
        x1: 6,
        y1: 5,
        ownerId: 1,
        cost: 0,
        commitFn: () => ({ ok: true }),
      },
    );
    expect(enq.ok).toBe(true);

    // Company 2's office must NOT advance Company 1's job
    constructionTick({ state });
    const job = state.construction.jobs.find((j) => j.id === enq.job.id);
    expect(job.stallReason).toBe('no_construction_office_in_range');
    expect(job.progress).toBe(0);
  });

  test('demolishCityBuilding prunes utilityLinks, dispatchTrips for removed CO, and technicalServices maps', () => {
    const map = makeFlatMap(20, 20);
    const bId = 42;
    map.tiles[5 * map.width + 5].building = { type: 'city', id: bId, buildingId: 'construction_office', ox: 5, oy: 5 };
    const state = {
      map,
      cityBuildings: [
        { id: bId, buildingId: 'construction_office', originX: 5, originY: 5, w: 1, h: 1, tiles: [{ x: 5, y: 5 }], stage: 3 },
      ],
      utilityLinks: {
        nextId: 3,
        links: [
          { id: 1, kind: 'power_line', fromId: bId, toId: 99, x0: 5, y0: 5, x1: 10, y1: 5, tiles: [{ x: 5, y: 5 }, { x: 10, y: 5 }] },
          { id: 2, kind: 'water_pipe', fromId: 77, toId: 88, x0: 1, y0: 1, x1: 2, y1: 1, tiles: [{ x: 1, y: 1 }, { x: 2, y: 1 }] },
        ],
      },
      construction: {
        offices: [
          { id: 7, buildingId: bId, x: 5, y: 5 },
          { id: 8, buildingId: 99, x: 10, y: 5 },
        ],
      },
      dispatchTrips: {
        nextTripId: 4,
        trips: [
          { id: 1, domain: 'co', officeId: 7, phase: 'to_target' },
          { id: 2, domain: 'co', officeId: 8, phase: 'to_target' },
          { id: 3, domain: 'do', officeId: 7, phase: 'to_target' },
        ],
      },
      technicalServices: {
        wasteByBuilding: { [bId]: 15, 99: 8 },
        tankerWaterUntil: { [bId]: 500, 99: 500 },
        tankerSewageUntil: { [bId]: 600, 99: 600 },
      },
    };

    const res = demolishCityBuilding(state, null, 5, 5);
    expect(res.ok).toBe(true);
    expect(state.utilityLinks.links.map((l) => l.id)).toEqual([2]);
    expect(state.construction.offices.map((o) => o.id)).toEqual([8]);
    expect(state.dispatchTrips.trips.map((t) => t.id)).toEqual([2, 3]);
    expect(Object.prototype.hasOwnProperty.call(state.technicalServices.wasteByBuilding, bId)).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(state.technicalServices.tankerWaterUntil, bId)).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(state.technicalServices.tankerSewageUntil, bId)).toBe(false);
    expect(state.technicalServices.wasteByBuilding[99]).toBe(8);
  });

  test('tickFuel refuels before counting empty and refuelVehicleNearTile updates fuelNetwork.depots stored fuel', () => {
    const depot = { id: 1, buildingId: 'fuel_depot', originX: 5, originY: 5, stage: 3, storage: { fuel: 50 } };
    const vehicle = { id: 10, kind: 'road', state: 'running', tx: 5, ty: 5, x: 5, y: 5 };
    const state = {
      tick: 1000,
      settings: { fuelSupply: true },
      cityBuildings: [depot],
      vehicles: [vehicle],
    };

    const fn = recomputeFuelNetwork(state);
    fn.byVehicle[10].tank = 1; // 1 unit left; burn takes 1 -> 0, then refuels to VEHICLE_FUEL_TANK

    const res = tickFuel(state, { force: true });
    expect(res.ran).toBe(true);
    expect(res.refuelled).toBe(VEHICLE_FUEL_TANK);
    expect(res.empty).toBe(0);
    expect(depot.storage.fuel).toBe(50 - VEHICLE_FUEL_TANK);
    expect(state.fuelNetwork.depots[0].stored).toBe(50 - VEHICLE_FUEL_TANK);

    // Direct refuelVehicleNearTile also keeps fn.depots[0].stored synced
    state.fuelNetwork.byVehicle[10].tank = VEHICLE_FUEL_TANK - 5;
    const taken = refuelVehicleNearTile(state, vehicle, 5, 5);
    expect(taken).toBe(5);
    expect(state.fuelNetwork.depots[0].stored).toBe(depot.storage.fuel);
  });

  test('Construction Hub unlocks robotic machinery buttons when tech gating is off and supports station/catenary/viaduct filters', () => {
    expect(CREW_FILTERS.some(([id]) => id === 'station')).toBe(true);
    expect(CREW_FILTERS.some(([id]) => id === 'catenary')).toBe(true);
    expect(CREW_FILTERS.some(([id]) => id === 'viaduct')).toBe(true);
    expect(JOB_KIND_LABELS.station).toBe('Station');
    expect(JOB_KIND_LABELS.catenary).toBe('Catenary');
    expect(JOB_KIND_LABELS.viaduct).toBe('Viaduct');

    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    globalThis.Node = FakeNode;
    globalThis.document = makeFakeDom();
    try {
      const body = globalThis.document.createElement('div');
      let refresh = null;
      const state = {
        date: { year: 1960 },
        settings: { techTreeGating: false, techDrivenAges: false },
        construction: {
          jobs: [
            { id: 1, kind: 'station', label: 'Central', phase: 'framing', progress: 0.5, cost: 500, x0: 1, y0: 1, x1: 2, y1: 2, status: 'active' },
            { id: 2, kind: 'viaduct', label: 'River Viaduct', phase: 'piling', progress: 0.25, cost: 800, x0: 3, y0: 3, x1: 5, y1: 3, status: 'active' },
          ],
          offices: [
            { id: 1, name: 'CO #1', x: 2, y: 2, range: 24, workersAvailable: 10, workerCapacity: 20, vehicles: [] },
          ],
          railOffices: [],
          tracklayers: [],
        },
      };
      const app = {
        game: { state, listConstructionOffices: () => state.construction.offices },
        wm: {
          open(_id, cfg) {
            refresh = cfg.build(body);
            return { close() {} };
          },
        },
        setTool() {},
        centerOn() {},
      };

      openConstructionManager(app, { tab: 'crews' });
      refresh();

      const roboBtns = body.querySelectorAll('.cm-robo-btn');
      expect(roboBtns.length).toBeGreaterThan(0);
      for (const btn of roboBtns) {
        expect(btn.disabled).toBe(false);
        expect(btn.classList.contains('is-locked')).toBe(false);
      }

      // Turning techTreeGating ON locks robotic buttons when tech is not unlocked
      state.settings.techTreeGating = true;
      refresh();
      for (const btn of roboBtns) {
        expect(btn.disabled).toBe(true);
        expect(btn.classList.contains('is-locked')).toBe(true);
      }
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });
});

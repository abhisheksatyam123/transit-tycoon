/**
 * Package 1 (Round 11 + Round 16) tests:
 *  - City Services Coverage & Citizen Happiness (`computeCityHappiness`, `SERVICE_RADII`)
 *  - Map-Scaled Service Radii & Scenario Landmark Park/University Coverage (`getServiceRadiusScale`)
 *  - Tech-Tree Building Gating (`getBuildingTechRequirement`, `isBuildingUnlocked`)
 *  - City Building Inspection (`getBuildingInspection` with recipe & shortage status)
 *  - Building Inspector UI (`openCityBuildingInspector` mounting & Demolish action)
 */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import {
  SERVICE_RADII,
  getServiceRadiusScale,
  getBuildingTechRequirement,
  isBuildingUnlocked,
  computeCityHappiness,
  getBuildingInspection,
} from '../js/simulation/cityServices.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import { unlockTech } from '../js/simulation/techTree.js';
import { setSetting } from '../js/simulation/settings.js';
import { openCityBuildingInspector } from '../js/ui/windows/buildingInspector.js';

function makeFlatState(w = 32, h = 32) {
  const tiles = new Array(w * h);
  for (let i = 0; i < tiles.length; i++) {
    tiles[i] = { terrain: 'grass', height: 1, road: false, rail: false, building: null };
  }
  const state = {
    tick: 24,
    map: { width: w, height: h, tiles },
    towns: [
      {
        id: 1,
        name: 'Oakridge',
        x: 15,
        y: 15,
        houses: [
          { x: 14, y: 15 },
          { x: 15, y: 15 },
          { x: 16, y: 15 },
          { x: 15, y: 14 },
        ],
      },
    ],
    industries: [],
    cityBuildings: [],
    company: { id: 0, money: 1_000_000 },
    settings: {},
  };
  // Lay a road strip so city buildings have road access
  for (let x = 2; x < w - 2; x++) {
    tiles[12 * w + x].road = true;
    tiles[18 * w + x].road = true;
  }
  return state;
}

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

describe('City services coverage & citizen happiness', () => {
  test('exports expected SERVICE_RADII values', () => {
    expect(SERVICE_RADII).toEqual({
      clinic: 8,
      hospital: 16,
      school: 10,
      university: 18,
      tech_campus: 20,
      pocket_park: 6,
      civic_park: 12,
    });
  });

  test('computeCityHappiness increases when clinics, hospitals, schools, and parks are placed near towns', () => {
    const state = makeFlatState();
    const base = computeCityHappiness(state);
    expect(base.health).toBe(0);
    expect(base.education).toBe(0);
    expect(base.recreation).toBe(0);
    expect(base.traffic).toBe(80);
    expect(base.townScores.length).toBe(1);
    expect(base.townScores[0].name).toBe('Oakridge');

    // Place a clinic near Oakridge (adjacent to road y=12)
    const clinicRes = placeCityBuilding(state, state.company, 'clinic', 14, 11, 0, { free: true });
    expect(clinicRes.ok).toBe(true);
    const afterClinic = computeCityHappiness(state);
    expect(afterClinic.health).toBeGreaterThan(base.health);
    expect(afterClinic.overall).toBeGreaterThan(base.overall);

    // Place a hospital, school, and civic park near Oakridge
    expect(placeCityBuilding(state, state.company, 'hospital', 10, 9, 0, { free: true }).ok).toBe(true);
    expect(placeCityBuilding(state, state.company, 'school', 17, 10, 0, { free: true }).ok).toBe(true);
    expect(placeCityBuilding(state, state.company, 'civic_park', 14, 19, 0, { free: true }).ok).toBe(true);
    state.research = { points: 0, totalEarned: 0, unlocked: [], activeTechId: null, dailyRp: 2, educationLevel: 80 };

    const full = computeCityHappiness(state);
    expect(full.health).toBeGreaterThan(afterClinic.health);
    expect(full.education).toBeGreaterThan(base.education);
    expect(full.recreation).toBeGreaterThan(base.recreation);
    expect(full.overall).toBeGreaterThan(afterClinic.overall);
    expect(full.overall).toBeGreaterThanOrEqual(80);
    expect(full.rating).toBe('Thriving');
    expect(full.townScores[0].overall).toBeGreaterThan(base.townScores[0].overall);
  });

  test('computeCityHappiness traffic score is neutral (80) now that private-car traffic is removed', () => {
    const state = makeFlatState();
    state.traffic = { stats: { avgSpeedRatio: 0.45 } }; // removed input: must be ignored
    const a = computeCityHappiness(state);
    expect(a.traffic).toBe(80);
    state.traffic = { stats: { avgSpeedRatio: 0.95 } };
    expect(computeCityHappiness(state).traffic).toBe(80);
    expect(computeCityHappiness(state).overall).toBe(a.overall);
  });
});

describe('Map-scaled service radii & scenario landmark coverage', () => {
  test('radiusScale is 1 on maps <= 128 and scales up to 3.5 on large 457x663 maps', () => {
    expect(getServiceRadiusScale({})).toBe(1);
    expect(getServiceRadiusScale({ map: { width: 32, height: 32 } })).toBe(1);
    expect(getServiceRadiusScale({ map: { width: 96, height: 96 } })).toBe(1);
    expect(getServiceRadiusScale({ map: { width: 128, height: 128 } })).toBe(1);
    expect(getServiceRadiusScale({ map: { width: 256, height: 128 } })).toBe(2);
    expect(getServiceRadiusScale({ map: { width: 457, height: 663 } })).toBe(3.5);
  });

  test('large 457x663 maps scale Health and Recreation radii proportionally compared to <= 128 maps', () => {
    const towns = [{ id: 1, name: 'Arbat', x: 60, y: 60, houses: [{ x: 60, y: 60 }] }];
    const cityBuildings = [
      // Distance = 20 tiles from (60, 60): outside unscaled clinic (8) and civic_park (12),
      // but well inside 3.5x scaled clinic (28) and civic_park (42).
      { id: 1, buildingId: 'clinic', originX: 80, originY: 60, w: 1, h: 1, stage: 3 },
      { id: 2, buildingId: 'civic_park', originX: 60, originY: 80, w: 1, h: 1, stage: 3 },
    ];

    const smallState = { map: { width: 128, height: 128 }, towns, cityBuildings };
    const largeState = { map: { width: 457, height: 663 }, towns, cityBuildings };

    const smallRes = computeCityHappiness(smallState);
    const largeRes = computeCityHappiness(largeState);

    expect(smallRes.health).toBe(0);
    expect(smallRes.recreation).toBe(0);
    expect(largeRes.health).toBeGreaterThan(0);
    expect(largeRes.recreation).toBeGreaterThan(0);
    expect(largeRes.overall).toBeGreaterThan(smallRes.overall);
  });

  test('scenario landmarks (gorky_park, vdnkh, luzhniki, msu) boost Recreation and Education coverage', () => {
    const towns = [
      { id: 1, name: 'Yakimanka', x: 239, y: 268, houses: [{ x: 239, y: 268 }] },
      { id: 2, name: 'Ostankino', x: 262, y: 205, houses: [{ x: 262, y: 205 }] },
      { id: 3, name: 'Ramenki', x: 194, y: 345, houses: [{ x: 194, y: 345 }] },
    ];

    const baseState = {
      map: { width: 457, height: 663 },
      towns,
      cityBuildings: [],
      scenarioMeta: { landmarks: [{ id: 'kremlin', x: 249, y: 263, w: 4, h: 4 }] },
    };
    const baseRes = computeCityHappiness(baseState);
    expect(baseRes.recreation).toBe(0);
    expect(baseRes.education).toBe(0);

    const landmarkState = {
      map: { width: 457, height: 663 },
      towns,
      cityBuildings: [],
      scenarioMeta: {
        landmarks: [
          { id: 'gorky_park', x: 239, y: 288, w: 3, h: 4, park: true },
          { id: 'vdnkh', x: 262, y: 181, w: 2, h: 2 },
          { id: 'luzhniki', x: 209, y: 303, w: 2, h: 2 },
          { id: 'msu', x: 194, y: 317, w: 2, h: 2 },
        ],
      },
    };
    const landmarkRes = computeCityHappiness(landmarkState);

    expect(landmarkRes.recreation).toBeGreaterThan(baseRes.recreation);
    expect(landmarkRes.education).toBeGreaterThan(baseRes.education);
    expect(landmarkRes.overall).toBeGreaterThan(baseRes.overall);
    expect(landmarkRes.townScores[0].recreation).toBeGreaterThan(0);
    expect(landmarkRes.townScores[1].recreation).toBeGreaterThan(0);
    expect(landmarkRes.townScores[2].education).toBeGreaterThan(0);
  });
});

describe('Tech-tree building gating', () => {
  test('getBuildingTechRequirement resolves required tech or null', () => {
    const carTech = getBuildingTechRequirement('car_factory');
    expect(carTech).not.toBeNull();
    expect(carTech.id).toBe('automotive_engineering');

    const steelTech = getBuildingTechRequirement('steel_mill');
    expect(steelTech).not.toBeNull();
    expect(steelTech.id).toBe('industrial_metallurgy');

    expect(getBuildingTechRequirement('cottage')).toBeNull();
  });

  test('isBuildingUnlocked gates car_factory and steel_mill only when techTreeGating is enabled', () => {
    const state = makeFlatState();

    // Disabled/unset by default -> all buildings open
    expect(isBuildingUnlocked(state, 'car_factory')).toBe(true);
    expect(isBuildingUnlocked(state, 'steel_mill')).toBe(true);
    expect(isBuildingUnlocked(state, 'cottage')).toBe(true);

    // Enable techTreeGating -> gated buildings locked until researched
    setSetting(state, 'techTreeGating', true);
    expect(isBuildingUnlocked(state, 'cottage')).toBe(true);
    expect(isBuildingUnlocked(state, 'steel_mill')).toBe(false);
    expect(isBuildingUnlocked(state, 'car_factory')).toBe(false);

    // Unlock industrial_metallurgy -> steel_mill unlocks, car_factory still locked
    expect(unlockTech(state, 'industrial_metallurgy', { free: true }).ok).toBe(true);
    expect(isBuildingUnlocked(state, 'steel_mill')).toBe(true);
    expect(isBuildingUnlocked(state, 'car_factory')).toBe(false);

    // Unlock automotive_engineering -> car_factory unlocks
    expect(unlockTech(state, 'automotive_engineering', { free: true }).ok).toBe(true);
    expect(isBuildingUnlocked(state, 'car_factory')).toBe(true);
  });
});

describe('City building inspection', () => {
  test('getBuildingInspection returns null on empty tiles and full details with recipe & shortage on city buildings', () => {
    const state = makeFlatState();
    expect(getBuildingInspection(state, 5, 5)).toBeNull();
    expect(getBuildingInspection(state, -1, 0)).toBeNull();

    // Place a 3x2 car_factory adjacent to road y=18 (occupies x=4..6, y=19..20)
    const placed = placeCityBuilding(state, state.company, 'car_factory', 4, 19, 0, { free: true });
    expect(placed.ok).toBe(true);

    // Run supply chain with empty stockpile so car_factory records a shortage
    const cycle = tickSupplyChain(state, null, { force: true });
    expect(cycle.ran).toBe(true);
    expect(cycle.shortages.length).toBe(1);

    // Inspect via a non-anchor footprint tile (5, 20)
    const info = getBuildingInspection(state, 5, 20);
    expect(info).not.toBeNull();
    expect(info.id).toBe(placed.id);
    expect(info.buildingId).toBe('car_factory');
    expect(info.name).toBe('Auto Assembly Plant');
    expect(info.category).toBe('industrial');
    expect(info.w).toBe(3);
    expect(info.h).toBe(2);
    expect(info.originX).toBe(4);
    expect(info.originY).toBe(19);
    expect(info.stage).toBe(3);
    expect(info.progress).toBe(100);
    expect(info.jobs).toBe(460);
    expect(info.recipe).not.toBeNull();
    expect(info.recipe.inputs).toEqual({ steel: 3, aluminum: 2, electronics: 1 });
    expect(info.recipe.outputs).toEqual({ vehicles: 3 });
    expect(info.shortage).not.toBeNull();
    expect(info.shortage.missing).toContain('steel');
    expect(typeof info.localNoise).toBe('number');
    expect(typeof info.localPollution).toBe('number');
    expect(info.serviceBonuses).toBeDefined();
  });
});

describe('City Building Inspector UI window', () => {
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

  test('openCityBuildingInspector mounts cleanly on a mock app and wires Demolish Building', () => {
    const state = makeFlatState();
    const placed = placeCityBuilding(state, state.company, 'steel_mill', 4, 19, 0, { free: true });
    expect(placed.ok).toBe(true);
    tickSupplyChain(state, null, { force: true });

    let openedId = null;
    let openedOpts = null;
    let demolishedCoords = null;
    const body = new FakeNode('div');

    const mockApp = {
      wm: {
        open(id, opts) {
          openedId = id;
          openedOpts = opts;
          const refresh = opts.build(body);
          return { id, opts, body, refresh };
        },
      },
      game: {
        state,
        demolishCityBuilding(ox, oy) {
          demolishedCoords = { ox, oy };
          return { ok: true };
        },
      },
    };

    // Open inspector on a non-anchor tile of the 3x2 steel mill
    const win = openCityBuildingInspector(mockApp, 5, 20);
    expect(win.id).toBe('cityBuildingInspector');
    expect(openedId).toBe('cityBuildingInspector');
    expect(typeof openedOpts.build).toBe('function');

    const fullText = body.textContent;
    expect(fullText).toContain('Steel Plant');
    expect(fullText).toContain('3×2');
    expect(fullText).toContain('Iron Ore');
    expect(fullText).toContain('Shortage Alert');

    const buttons = body.findAll((n) => n.tagName === 'BUTTON');
    const demolishBtn = buttons.find((b) => b.textContent.includes('Demolish Building'));
    expect(demolishBtn).toBeDefined();

    demolishBtn.click();
    expect(demolishedCoords).toEqual({ ox: 4, oy: 19 });
  });
});

/**
 * Republic mode (step 1): settings preset, play style wiring, simulation invariants
 * (no autonomous town growth, no subsidies, no rival companies), and UI hiding.
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import {
  DEFAULT_SETTINGS,
  CITY_MODE_SETTINGS,
  REPUBLIC_MODE_SETTINGS,
  getSetting,
  setSetting,
} from '../js/simulation/settings.js';
import { TICKS_PER_DAY } from '../js/simulation/constants.js';
import { PLAY_STYLES, DEFAULT_PLAY_STYLE, playStyleSettings, loadPlayStyle, savePlayStyle } from '../js/ui/newGamePrefs.js';
import { SETTING_META } from '../js/ui/settingsGroups.js';
import { toolShownForSettings, terminalToolShown } from '../js/ui/toolbar.js';
import { openTown } from '../js/ui/windows/town.js';
import { createCityHud } from '../js/ui/cityHud.js';

function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    value: '',
    hidden: false,
    disabled: false,
    style: {},
    dataset: {},
    parentNode: null,
    children,
    listeners,
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const on = force === undefined ? !classes.has(c) : Boolean(force);
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener(ev, fn) { listeners[ev] = fn; },
    appendChild(ch) {
      if (ch && typeof ch === 'object') { ch.parentNode = node; children.push(ch); }
      return ch;
    },
    append(...items) {
      for (const it of items) {
        if (it && typeof it === 'object') { it.parentNode = node; children.push(it); }
      }
    },
    insertBefore(ch, ref) {
      if (ch && typeof ch === 'object') {
        ch.parentNode = node;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, ch);
        else children.push(ch);
      }
      return ch;
    },
    replaceChildren(...items) {
      children.length = 0;
      node.append(...items);
    },
    removeChild(ch) {
      const i = children.indexOf(ch);
      if (i >= 0) children.splice(i, 1);
    },
    getContext() {
      return {
        setTransform() {},
        clearRect() {},
        fillText() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
        fillRect() {},
        measureText: () => ({ width: 20 }),
      };
    },
  });
  Object.defineProperty(node, 'firstChild', { get() { return children[0] || null; } });
  return node;
}

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  class MockNode {}
  globalThis.Node = MockNode;
  globalThis.document = {
    activeElement: null,
    createElement: (tag) => makeMockEl(tag),
    createTextNode: (t) => Object.assign(new MockNode(), { nodeType: 3, textContent: String(t) }),
    getElementById: () => null,
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

function readKvRows(body) {
  const grid = body.children.find((c) => c.className && c.className.includes('kv-grid'));
  const cells = grid.children.filter((c) => !c.className || !c.className.includes('town-manual-cta'));
  const rows = [];
  for (let i = 0; i < cells.length; i += 2) {
    rows.push([cells[i].textContent, cells[i + 1].textContent]);
  }
  return Object.fromEntries(rows);
}

function buildTownApp({ settings, town }) {
  let refreshFn = null;
  const body = makeMockEl('div');
  const win = { setTitle() {}, close() {} };
  const app = {
    findTown: (id) => (id === town.id ? town : null),
    centerOn() {},
    exec() { return true; },
    game: {
      state: {
        settings,
        editor: false,
        date: { year: 1950, month: 0 },
        map: { width: 16, height: 16, tiles: [] },
        mapgen: { climate: 'temperate' },
        company: { money: 100000 },
        towns: [town],
      },
      townAction() { return { ok: true }; },
      setTownText() { return { ok: true }; },
      expandTown() { return { ok: true }; },
      deleteTown() { return { ok: true }; },
    },
    wm: {
      open(_id, opts) {
        refreshFn = opts.build(body, win);
        refreshFn();
        return { body, refresh: refreshFn };
      },
    },
  };
  return { app, body, getRefresh: () => refreshFn };
}

describe('Republic mode settings & play style', () => {
  test('DEFAULT_SETTINGS.republicMode is false and REPUBLIC_MODE_SETTINGS has expected values', () => {
    expect(DEFAULT_SETTINGS.republicMode).toBe(false);
    expect(Object.isFrozen(REPUBLIC_MODE_SETTINGS)).toBe(true);
    expect(REPUBLIC_MODE_SETTINGS).toEqual({
      ...CITY_MODE_SETTINGS,
      republicMode: true,
      techTreeGating: true,
      techDrivenAges: true,
      workforce: true,
      physicalResources: true,
      materialConstruction: true,
      distributionOffices: true,
      citizenNeeds: true,
      powerGrid: true,
      populationDynamics: true,
      waterNetwork: true,
      publicServices: true,
      fuelSupply: true,
      customs: true,
      stateBudget: true,
      stagedConstruction: true,
      subsidies: false,
      exclusiveRights: false,
      fundBuildings: false,
      aiCompanies: 0,
      manualTownEvolutionUntilInfoAge: true,
      buildingEras: true,
      townGrowthRate: 'normal',
      placeHouses: true,
      cityTaxes: false,
      rciDemand: false,
      roadvehDriveThrough: true,
      asyncWorkerHorizon: 10,
      serviceIntervalDays: 180,
      serviceOnDepotVisit: true,
      factoryConduits: true,
    });
    for (const [k, v] of Object.entries(REPUBLIC_MODE_SETTINGS)) {
      expect(Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, k)).toBe(true);
      expect(typeof v).toBe(typeof DEFAULT_SETTINGS[k]);
    }
    const metas = SETTING_META.filter((m) => m.key === 'republicMode');
    expect(metas.length).toBe(1);
    expect(metas[0].label).toBe('Republic mode (state economy)');
  });

  test('playStyleSettings("republic") returns a fresh copy of REPUBLIC_MODE_SETTINGS', () => {
    expect(PLAY_STYLES).toEqual(['singularity', 'city', 'classic', 'republic', 'realistic_republic', 'nation']);
    expect(DEFAULT_PLAY_STYLE).toBe('singularity'); // the Singularity campaign is the default

    const rep = playStyleSettings('republic');
    expect(rep).toEqual({ ...REPUBLIC_MODE_SETTINGS });
    rep.republicMode = false;
    expect(REPUBLIC_MODE_SETTINGS.republicMode).toBe(true);

    const store = new Map();
    const prev = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    try {
      savePlayStyle('republic');
      expect(loadPlayStyle()).toBe('republic');
    } finally {
      globalThis.localStorage = prev;
    }
  });
});

describe('Republic mode simulation invariants', () => {
  test('stepping ~2 game years keeps town population & house count unchanged, offers no subsidies, spawns no rivals', () => {
    const g = Game.create({ seed: 7, settings: { ...REPUBLIC_MODE_SETTINGS } });
    expect(getSetting(g.state, 'republicMode')).toBe(true);

    const popBefore = g.state.towns.reduce((acc, t) => acc + t.population, 0);
    const housesBefore = g.state.towns.reduce((acc, t) => acc + (t.houses ? t.houses.length : 0), 0);
    expect(popBefore).toBeGreaterThan(0);
    expect(housesBefore).toBeGreaterThan(0);

    const ticks = 2 * 365 * TICKS_PER_DAY;
    for (let i = 0; i < ticks; i++) g.step();

    const popAfter = g.state.towns.reduce((acc, t) => acc + t.population, 0);
    const housesAfter = g.state.towns.reduce((acc, t) => acc + (t.houses ? t.houses.length : 0), 0);
    expect(popAfter).toBe(popBefore);
    expect(housesAfter).toBe(housesBefore);
    expect(g.state.subsidies?.offers?.length ?? 0).toBe(0);
    expect(g.state.subsidies?.awarded?.length ?? 0).toBe(0);
    expect(g.state.rivals?.length ?? 0).toBe(0);
  }, 60000);
});

describe('Republic mode UI hiding', () => {
  test('toolShownForSettings hides zone, foundTown, and win:subsidies only in republic mode', () => {
    const g = Game.create({ seed: 1, width: 48, height: 48, townCount: 2, industryCount: 2 });
    expect(getSetting(g.state, 'republicMode')).toBe(false);
    for (const id of ['zone', 'foundTown', 'win:subsidies', 'rail', 'cityBuilding', 'win:finances']) {
      expect(toolShownForSettings(g.state, id)).toBe(true);
      expect(terminalToolShown(g.state, id)).toBe(true);
    }

    setSetting(g.state, 'republicMode', true);
    expect(toolShownForSettings(g.state, 'zone')).toBe(false);
    expect(toolShownForSettings(g.state, 'foundTown')).toBe(false);
    expect(toolShownForSettings(g.state, 'win:subsidies')).toBe(false);
    expect(toolShownForSettings(g.state, 'rail')).toBe(true);
    expect(toolShownForSettings(g.state, 'cityBuilding')).toBe(true);
    expect(toolShownForSettings(g.state, 'win:finances')).toBe(true);
  });

  test('town window hides local authority row and authority actions only in republic mode', () => {
    withMockDom(() => {
      const makeTown = () => ({
        id: 1, name: 'Sovetsk', x: 4, y: 4, population: 600, houses: [1, 2, 3],
        passengersLastMonth: 15, passengersTransported: 5, goodsDelivered: 0,
        buildSpeed: 1, happiness: 70, rating: 500,
      });

      const normal = buildTownApp({ settings: { republicMode: false }, town: makeTown() });
      openTown(normal.app, 1);
      const normalKv = readKvRows(normal.body);
      expect('Local authority' in normalKv).toBe(true);
      const normalAuth = normal.body.children.find((c) => c.className && c.className.includes('town-auth'));
      expect(normalAuth).toBeDefined();
      expect(normalAuth.hidden).toBe(false);
      const normalRows = normalAuth.children.find((c) => c.className && c.className.includes('town-auth-list'));
      expect(normalRows.children.length).toBeGreaterThan(0);

      const rep = buildTownApp({ settings: { ...REPUBLIC_MODE_SETTINGS }, town: makeTown() });
      openTown(rep.app, 1);
      const repKv = readKvRows(rep.body);
      expect('Local authority' in repKv).toBe(false);
      expect(String(repKv['Growth'])).toContain('None (build housing yourself)');
      expect(String(normalKv['Growth'])).not.toContain('Manual');
      const repAuth = rep.body.children.find((c) => c.className && c.className.includes('town-auth'));
      expect(repAuth).toBeDefined();
      expect(repAuth.hidden).toBe(true);
      const repRows = repAuth.children.find((c) => c.className && c.className.includes('town-auth-list'));
      expect(repRows.children.length).toBe(0);
    });
  });

  test('cityHud hides R/C/I pill in republic mode while showing it in city mode', () => {
    withMockDom(() => {
      const host = makeMockEl('main');
      const appCity = {
        game: {
          state: { tick: 10, hasZones: true, settings: { rciDemand: true, republicMode: false } },
          getRciDemand: () => ({ R: 10, C: 5, I: 5, residents: 100, jobsC: 20, jobsI: 30, jobsOther: 0 }),
        },
        open() {},
      };
      const hudCity = createCityHud(appCity, host);
      // index 2 = pDemand (root.append: pClock, pHappy, pDemand, pResearch, pSupply, pWorkers)
      expect(hudCity.el.children[2].style.display).toBe('');
      hudCity.destroy();

      const appRep = {
        game: {
          state: { tick: 10, hasZones: true, settings: { rciDemand: true, republicMode: true } },
          getRciDemand: () => ({ R: 10, C: 5, I: 5, residents: 100, jobsC: 20, jobsI: 30, jobsOther: 0 }),
        },
        open() {},
      };
      const hudRep = createCityHud(appRep, host);
      expect(hudRep.el.children[2].style.display).toBe('none');
      hudRep.destroy();
    });
  });
});

describe('Republic mode Round 1 integration fixes', () => {
  test('Day-1 Republic Mode starts with a completed border Customs House while Classic Mode stays untouched', () => {
    const rep = Game.create({ seed: 7, settings: { ...REPUBLIC_MODE_SETTINGS } });
    const customs = (rep.state.cityBuildings || []).filter((b) => b && b.buildingId === 'customs_house');
    expect(customs.length).toBeGreaterThanOrEqual(1);
    expect(customs[0].stage).toBe(3);
    expect(customs[0].isBorder).toBe(true);

    const classic = Game.create({ seed: 7 });
    expect(classic.state.cityBuildings).toBeUndefined();
  });

  test('construction_office is placeable, auto-registers in state.construction.offices, and Game exposes office commands', () => {
    const g = Game.create({ seed: 3, width: 48, height: 48, townCount: 1, industryCount: 1, settings: { ...REPUBLIC_MODE_SETTINGS } });
    g.state.company.money = 1_000_000;
    for (const t of g.state.map.tiles) {
      t.terrain = 'grass';
      t.height = 1;
      t.building = null;
      t.road = 0;
      t.rail = 0;
      t.owner = null;
    }
    expect(g.buildRoad(18, 22, 26, 22).ok).toBe(true);
    const placed = g.placeCityBuilding('construction_office', 20, 20, 0);
    expect(placed.ok).toBe(true);
    const offices = g.listConstructionOffices();
    expect(offices.length).toBe(1);
    expect(offices[0].buildingId).toBe(placed.id);
    expect(offices[0].x).toBe(20);
    expect(offices[0].y).toBe(20);

    const mach = g.assignMachineryToOffice(offices[0].id, 'excavator');
    expect(mach.ok).toBe(true);
    const stock = g.stockOfficeMaterials(offices[0].id, 'steel', 50);
    expect(stock.ok).toBe(true);
    expect(stock.stock).toBe(50);

    // Manual registration via Game API also works
    const reg2 = g.registerConstructionOffice({ x: 24, y: 20, name: 'Manual Office' });
    expect(reg2.ok).toBe(true);
    expect(g.listConstructionOffices().length).toBe(2);
  });

  test('tickFuel runs even when state.cityBuildings is absent/empty', () => {
    const g = Game.create({ seed: 5, width: 48, height: 48, townCount: 1, industryCount: 1, settings: { fuelSupply: true } });
    expect(g.state.cityBuildings).toBeUndefined();
    g.state.vehicles.push({ id: 777, modelId: 'eng_thunder', kind: 'train', tx: 10, ty: 10, state: 'running', orders: [], path: [], pathIndex: 0 });
    g.stepDays(2);
    expect(g.state.fuelNetwork).toBeDefined();
    expect(g.state.fuelNetwork.lastBurnTick).toBeGreaterThan(0);
    expect(g.state.fuelNetwork.byVehicle[777]).toBeDefined();
  });
});

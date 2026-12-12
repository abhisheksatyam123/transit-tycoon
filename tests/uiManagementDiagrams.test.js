/**
 * Track 5 UI Visual & Diagrammatic Enhancement tests:
 *  - buildPlatformStripSvg & station.js diagrams (platform strip, cargo pressure bar, CargoDist next-hop bar)
 *  - town.js inline gauges (Happiness, Services, Needs, Local authority, Population split, Migration)
 *  - buildHeadwaySpacingSvg & cityAnalytics.js headway spacing strip
 *  - nationHub.js diagrams (deposit richness gauges, power balance gauge, municipal radial strip, stacked bars)
 */
import { test, expect, describe } from 'bun:test';
import { buildPlatformStripSvg, openStation } from '../js/ui/windows/station.js';
import { openTown } from '../js/ui/windows/town.js';
import { buildHeadwaySpacingSvg, openCityAnalyticsWindow } from '../js/ui/windows/cityAnalytics.js';
import { openNationHub } from '../js/ui/windows/nationHub.js';
import { MAX_WAITING } from '../js/simulation/constants.js';
import { initNationProgress } from '../js/simulation/nationProgress.js';
import { generateDeposits, DEPOSIT_TYPES } from '../js/simulation/deposits.js';

class MockEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this._classes = new Set();
    this._text = '';
    this._html = '';
    this._listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.classList = {
      add: (...cs) => { for (const c of cs) this._classes.add(c); },
      remove: (...cs) => { for (const c of cs) this._classes.delete(c); },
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
  get title() { return this.attrs.title || ''; }
  set title(v) { this.attrs.title = String(v); }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v ?? ''); }
  get firstChild() { return this.children[0] || null; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.children.indexOf(this);
    return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
  }
  get textContent() {
    if (!this.children.length) return this._text;
    return this._text + this.children.map((c) => c.textContent || '').join('');
  }
  set textContent(v) {
    this._text = String(v ?? '');
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) { return this.insertBefore(c, null); }
  append(...nodes) {
    for (const n of nodes) {
      if (n instanceof MockEl) this.appendChild(n);
      else if (n !== null && n !== undefined) {
        const t = new MockEl('#TEXT');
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
  replaceChildren(...items) {
    for (const c of this.children) c.parentNode = null;
    this.children = [];
    this.append(...items);
  }
  addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
  click() {
    if (this.disabled) return;
    for (const fn of this._listeners.click || []) fn({ detail: 1 });
  }
  querySelector(sel) {
    const matches = this.querySelectorAll(sel);
    return matches[0] || null;
  }
  querySelectorAll(sel) {
    const cls = sel.startsWith(':scope > .') ? sel.slice(10) : (sel.startsWith('.') ? sel.slice(1) : null);
    if (sel.startsWith(':scope > .')) {
      return this.children.filter((c) => c.classList && c.classList.contains(cls));
    }
    if (cls) return this.findAll((n) => n !== this && n.classList && n.classList.contains(cls));
    return [];
  }
  getContext() {
    return {
      setTransform() {}, clearRect() {}, fillText() {}, beginPath() {}, closePath() {},
      moveTo() {}, lineTo() {}, stroke() {}, fill() {}, fillRect() {}, setLineDash() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      measureText: () => ({ width: 20 }),
    };
  }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this);
    for (const c of this.children) c.findAll(pred, out);
    return out;
  }
}

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  globalThis.Node = MockEl;
  globalThis.document = {
    activeElement: null,
    createElement: (tag) => new MockEl(tag),
    createTextNode: (t) => {
      const n = new MockEl('#TEXT');
      n._text = String(t);
      return n;
    },
    getElementById: () => null,
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

describe('buildPlatformStripSvg', () => {
  test('renders empty track placeholder when total is 0', () => {
    const svg = buildPlatformStripSvg({ occupied: 0, total: 0, maxLength: 0, overhang: false });
    expect(svg).toContain('<svg class="ui-svg-platforms"');
    expect(svg).toContain('No rail platforms');
    expect(svg).toContain('</svg>');
  });

  test('renders occupied vs free bays, length ticks, and amber overhang marker', () => {
    const normal = buildPlatformStripSvg({ occupied: 2, total: 4, maxLength: 5, overhang: false });
    expect(normal).toContain('<svg class="ui-svg-platforms"');
    expect(normal).toContain('Platforms 2/4, max length 5');
    expect(normal).toContain('#4ade80'); // occupied green
    expect(normal).not.toContain('data-role="overhang-marker"');
    expect(normal).toContain('<line '); // length ticks

    const overhangSvg = buildPlatformStripSvg({ occupied: 1, total: 3, maxLength: 3, overhang: true });
    expect(overhangSvg).toContain('overhang warning');
    expect(overhangSvg).toContain('data-role="overhang-marker"');
    expect(overhangSvg).toContain('#f59e0b'); // amber overhang marker
  });

  test('caps rendered bays at 8 and shows +N suffix', () => {
    const svg = buildPlatformStripSvg({ occupied: 3, total: 10, maxLength: 4, overhang: false });
    expect(svg).toContain('+2');
  });
});

describe('buildHeadwaySpacingSvg', () => {
  test('renders 96x14 SVG with green evenly spaced markers when bunchingRatio is low', () => {
    const svg = buildHeadwaySpacingSvg(0.05, 4);
    expect(svg).toContain('viewBox="0 0 96 14" width="96" height="14"');
    expect(svg).toContain('class="ui-svg-headway"');
    expect(svg).toContain('#4ade80');
    const cxs = [...svg.matchAll(/cx="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(cxs.length).toBe(4);
    const evenSpan = cxs[cxs.length - 1] - cxs[0];
    expect(evenSpan).toBeGreaterThan(60);
  });

  test('renders amber markers for moderate bunching and clustered red markers for high bunching', () => {
    const warnSvg = buildHeadwaySpacingSvg(0.32, 3);
    expect(warnSvg).toContain('#f59e0b');

    const badSvg = buildHeadwaySpacingSvg(0.85, 4);
    expect(badSvg).toContain('#f87171');
    const cxs = [...badSvg.matchAll(/cx="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(cxs.length).toBe(4);
    const bunchedSpan = cxs[cxs.length - 1] - cxs[0];
    expect(bunchedSpan).toBeLessThan(30);
  });

  test('handles 0 and 1 vehicle gracefully without NaN', () => {
    const zero = buildHeadwaySpacingSvg(0, 0);
    expect(zero).toContain('viewBox="0 0 96 14"');
    expect(zero).not.toContain('<circle');
    expect(zero).not.toContain('NaN');

    const one = buildHeadwaySpacingSvg(0.1, 1);
    expect(one).toContain('cx="48.0"');
    expect(one).not.toContain('NaN');
  });
});

describe('station.js diagrammatic enhancements', () => {
  test('renders platform strip, waiting cargo pressure bar, and CargoDist next-hop bar', () => {
    withMockDom(() => {
      const W = 8;
      const tiles = Array.from({ length: W * W }, () => ({}));
      tiles[2 * W + 2] = { building: { type: 'station', stationId: 1, kind: 'rail', axis: 'x' } };
      tiles[2 * W + 3] = { building: { type: 'station', stationId: 1, kind: 'rail', axis: 'x' } };
      tiles[3 * W + 2] = { building: { type: 'station', stationId: 1, kind: 'rail', axis: 'x' } };
      tiles[3 * W + 3] = { building: { type: 'station', stationId: 1, kind: 'rail', axis: 'x' } };

      const st = {
        id: 1,
        name: 'Central Station',
        owner: 0,
        x: 2,
        y: 2,
        kinds: { rail: true },
        tiles: [
          { x: 2, y: 2, kind: 'rail', axis: 'x' },
          { x: 3, y: 2, kind: 'rail', axis: 'x' },
          { x: 2, y: 3, kind: 'rail', axis: 'x' },
          { x: 3, y: 3, kind: 'rail', axis: 'x' },
        ],
        cargo: {
          PASS: [
            { amount: Math.round(MAX_WAITING * 0.6), dest: 2, via: 2, xfer: false },
            { amount: Math.round(MAX_WAITING * 0.3), dest: 3, via: 3, xfer: true },
          ],
          COAL: [{ amount: 40, xfer: false }],
        },
        rating: { PASS: 78, COAL: 55 },
        accepts: { PASS: true },
      };
      const st2 = { id: 2, name: 'Eastgate', x: 5, y: 2, tiles: [] };
      const st3 = { id: 3, name: 'Westport', x: 1, y: 5, tiles: [] };

      const body = new MockEl('div');
      const win = { setTitle() {}, close() {} };
      const app = {
        selectedStationId: null,
        selectStation(id) { this.selectedStationId = id; },
        findStation: (id) => (id === 1 ? st : id === 2 ? st2 : id === 3 ? st3 : null),
        findDepot: () => null,
        game: {
          state: {
            map: { width: W, height: W, tiles },
            stations: [st, st2, st3],
            vehicles: [
              { id: 10, kind: 'train', name: 'Express 1', state: 'loading', tx: 2, ty: 2, cargoId: 'PASS', orders: [{ stationId: 1 }, { stationId: 2 }] },
            ],
            settings: { cargodist: 'asymmetric' },
            cargoDist: {
              PASS: {
                nh: { 1: { 2: 2, 3: 3 } },
                nhs: { 1: { 2: [[2, 1]], 3: [[3, 1]] } },
              },
            },
          },
        },
        wm: {
          open(_id, opts) {
            const refresh = opts.build(body, win);
            refresh();
            return { body, refresh };
          },
        },
      };

      openStation(app, 1);

      const platStrip = body.findAll((n) => n.dataset && n.dataset.role === 'platform-strip')[0];
      expect(platStrip).toBeTruthy();
      expect(platStrip.innerHTML).toContain('ui-svg-platforms');
      expect(platStrip.innerHTML).toContain('Platforms 1/2');

      const pressureBars = body.findAll((n) => n.dataset && n.dataset.role === 'cargo-pressure-bar');
      expect(pressureBars.length).toBe(2);
      // PASS is at 90% cap (nearCap) with local + transfer segments
      expect(pressureBars[0].innerHTML).toContain('ui-svg-stacked');
      expect(pressureBars[0].innerHTML).toContain('#f59e0b');
      expect(pressureBars[0].innerHTML).toContain('#f87171');
      // COAL is below cap
      expect(pressureBars[1].innerHTML).toContain('ui-svg-stacked');
      expect(pressureBars[1].innerHTML).toContain('#60a5fa');

      // CargoDist next-hop stacked bar rendered
      const hopBars = body.findAll((n) => n.dataset && n.dataset.role === 'cargodist-hop-bar');
      expect(hopBars.length).toBe(1);
      expect(hopBars[0].innerHTML).toContain('ui-svg-stacked');
      expect(hopBars[0].innerHTML).toContain('Eastgate');
      expect(hopBars[0].innerHTML).toContain('Westport');
    });
  });
});

describe('town.js diagrammatic enhancements', () => {
  test('pairs Happiness, Services, Needs, Local authority, Population split, and Migration with SVG diagrams', () => {
    withMockDom(() => {
      const town = {
        id: 1,
        name: 'Riverton',
        x: 4,
        y: 4,
        population: 900,
        houses: [{ x: 4, y: 4 }],
        passengersLastMonth: 45,
        passengersTransported: 30,
        goodsDelivered: 20,
        happiness: 78,
        companyRating: 500,
        hist: [800, 900],
      };
      const state = {
        settings: {
          happinessGrowth: true,
          citizenNeeds: true,
          publicServices: true,
          populationDynamics: true,
          republicMode: false,
        },
        editor: false,
        date: { year: 1970, month: 3 },
        cityBuildings: [],
        map: { width: 12, height: 12, tiles: Array.from({ length: 144 }, () => ({ height: 1 })) },
        mapgen: { climate: 'temperate' },
        company: { money: 200000 },
        towns: [town],
        citizenNeeds: { byTown: { '1': { food: 0.84, goods: 0.52 } } },
        population: { byTown: { t1: { children: 180, workers: 540, retired: 180, skilled: 270, migration: { in: 18, out: 6 } } } },
      };

      const body = new MockEl('div');
      const win = { setTitle() {}, close() {} };
      const app = {
        findTown: (id) => (id === 1 ? town : null),
        centerOn() {},
        exec() { return true; },
        game: { state, townAction: () => ({ ok: true }), setTownText: () => ({ ok: true }) },
        wm: {
          open(_id, opts) {
            const refresh = opts.build(body, win);
            refresh();
            return { body, refresh };
          },
        },
      };

      openTown(app, 1);

      const happyDiag = body.findAll((n) => n.dataset && n.dataset.role === 'happiness-gauge')[0];
      expect(happyDiag?.innerHTML).toContain('ui-svg-gauge');
      expect(happyDiag?.parentNode?.textContent).toBe('78%');

      const needsDiag = body.findAll((n) => n.dataset && n.dataset.role === 'needs-gauge')[0];
      expect(needsDiag?.innerHTML).toContain('ui-svg-gauge');
      expect(needsDiag?.parentNode?.textContent).toContain('Food 84%');

      const svcDiag = body.findAll((n) => n.dataset && n.dataset.role === 'services-gauge')[0];
      expect(svcDiag?.innerHTML).toContain('ui-svg-gauge');

      const authDiag = body.findAll((n) => n.dataset && n.dataset.role === 'authority-gauge')[0];
      expect(authDiag?.innerHTML).toContain('ui-svg-gauge');
      expect(authDiag?.innerHTML).toContain('<line '); // 0-rating refusal marker

      const splitDiag = body.findAll((n) => n.dataset && n.dataset.role === 'population-split-bar')[0];
      expect(splitDiag?.innerHTML).toContain('ui-svg-stacked');
      expect(splitDiag?.parentNode?.textContent).toContain('Children 180');

      const migDiag = body.findAll((n) => n.dataset && n.dataset.role === 'migration-bipolar-bar')[0];
      expect(migDiag?.innerHTML).toContain('ui-svg-bipolar');
      expect(migDiag?.parentNode?.textContent).toBe('+18 / -6');
    });
  });
});

describe('cityAnalytics.js headway spacing strip integration', () => {
  test('renders buildHeadwaySpacingSvg alongside bunchingRatio in Line Health table', () => {
    withMockDom(() => {
      const body = new MockEl('div');
      const app = {
        game: {
          state: { tick: 240, date: { year: 2026, month: 0 }, towns: [], vehicles: [] },
          getAllLineHeadways: () => [
            { lineKey: 'g1', label: 'Metro 1', kind: 'metro', count: 4, bunched: true, bunchingRatio: 0.78, vehicleIds: [1, 2, 3, 4] },
            { lineKey: 'g2', label: 'Bus 5', kind: 'bus', count: 3, bunched: false, bunchingRatio: 0.1, vehicleIds: [5, 6, 7] },
          ],
        },
        wm: {
          open(_id, opts) {
            const refresh = opts.build(body);
            return { body, refresh };
          },
        },
      };

      openCityAnalyticsWindow(app);

      const strips = body.findAll((n) => n.dataset && n.dataset.role === 'headway-spacing-svg');
      expect(strips.length).toBe(2);
      expect(strips[0].innerHTML).toContain('ui-svg-headway');
      expect(strips[0].innerHTML).toContain('#f87171');
      expect(strips[1].innerHTML).toContain('ui-svg-headway');
      expect(strips[1].innerHTML).toContain('#4ade80');
    });
  });
});

describe('nationHub.js diagrammatic enhancements', () => {
  function makeMap() {
    const tiles = [];
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 12; x++) {
        const terrain = (x + y) % 5 === 0 ? 'rock' : ((x + y) % 3 === 0 ? 'forest' : 'grass');
        tiles.push({ terrain, height: terrain === 'rock' ? 3 : 1 });
      }
    }
    const map = { width: 12, height: 12, tiles };
    generateDeposits(map, 17);
    return map;
  }

  test('Tab 2 renders inline richness gaugeBarSvg per deposit type', () => {
    withMockDom(() => {
      const state = { map: makeMap() };
      const body = new MockEl('div');
      const app = {
        game: { state },
        renderer: { overlay: { deposits: false } },
        wm: { open: (_id, opts) => ({ body, refresh: opts.build(body) }) },
      };

      openNationHub(app, 'deposits');

      const bars = body.findAll((n) => n.dataset && n.dataset.role === 'deposit-richness-bar');
      expect(bars.length).toBe(DEPOSIT_TYPES.length);
      expect(bars.every((b) => b.innerHTML.includes('ui-svg-gauge'))).toBe(true);
    });
  });

  test('Tab 3 renders power balance gauge, municipal radial strip, and stacked bars', () => {
    withMockDom(() => {
      const state = {
        map: makeMap(),
        nationPower: { generatedMW: 120, demandMW: 90, ratio: 1 },
        nationServices: {
          waterRatio: 0.92,
          sewageRatio: 0.85,
          heatingRatio: 0.76,
          healthRatio: 0.64,
          fireCoverage: 160,
          marketCoverage: 180,
          storageCap: 500,
        },
        nationPop: {
          total: 200,
          uneducated: 60,
          basicEducated: 100,
          universityEducated: 40,
          happiness: 75,
          activeWorkers: 130,
          activeScientists: 25,
          unemploymentRate: 0.15,
          researchMultiplier: 1.25,
          consumerGoodsRatio: 0.8,
        },
        nationBuildings: [],
      };
      initNationProgress(state);

      const body = new MockEl('div');
      const app = {
        game: { state },
        renderer: { overlay: { deposits: false } },
        wm: { open: (_id, opts) => ({ body, refresh: opts.build(body) }) },
      };

      const win = openNationHub(app, 'economy');

      // Power grid supply-vs-demand balance gauge (surplus -> green, with 100% marker line)
      const powerGauge = body.findAll((n) => n.dataset && n.dataset.role === 'power-balance-gauge')[0];
      expect(powerGauge).toBeTruthy();
      const powerSvgHolder = powerGauge.findAll((n) => n.innerHTML && n.innerHTML.includes('ui-svg-gauge'))[0];
      expect(powerSvgHolder).toBeTruthy();
      expect(powerSvgHolder.innerHTML).toContain('<line ');
      expect(powerSvgHolder.innerHTML).toContain('#4ade80'); // surplus green

      // Municipal services radial strip (6 radial gauges)
      const radialStrip = body.findAll((n) => n.classList && n.classList.contains('ui-radial-strip'))[0];
      expect(radialStrip).toBeTruthy();
      const radials = radialStrip.findAll((n) => n.innerHTML && n.innerHTML.includes('ui-svg-radial'));
      expect(radials.length).toBe(6);
      expect(radialStrip.textContent).toContain('Water');
      expect(radialStrip.textContent).toContain('Sewage');
      expect(radialStrip.textContent).toContain('Heating');
      expect(radialStrip.textContent).toContain('Healthcare');
      expect(radialStrip.textContent).toContain('Fire');
      expect(radialStrip.textContent).toContain('Market');

      // Stacked bars for Education, Housing, Workforce
      const eduBar = body.findAll((n) => n.dataset && n.dataset.role === 'education-stacked-bar')[0];
      expect(eduBar?.findAll((n) => n.innerHTML && n.innerHTML.includes('ui-svg-stacked')).length).toBe(1);

      const housingBar = body.findAll((n) => n.dataset && n.dataset.role === 'housing-stacked-bar')[0];
      expect(housingBar?.findAll((n) => n.innerHTML && n.innerHTML.includes('ui-svg-stacked')).length).toBe(1);

      const wfBar = body.findAll((n) => n.dataset && n.dataset.role === 'workforce-stacked-bar')[0];
      expect(wfBar?.findAll((n) => n.innerHTML && n.innerHTML.includes('ui-svg-stacked')).length).toBe(1);

      // Brownout case flips power gauge to red
      state.nationPower = { generatedMW: 60, demandMW: 100, ratio: 0.6 };
      win.refresh(true);
      const brownoutGauge = body.findAll((n) => n.dataset && n.dataset.role === 'power-balance-gauge')[0];
      const brownoutSvg = brownoutGauge.findAll((n) => n.innerHTML && n.innerHTML.includes('ui-svg-gauge'))[0];
      expect(brownoutSvg.innerHTML).toContain('#f87171');
    });
  });
});

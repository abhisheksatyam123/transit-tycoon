/**
 * Round 20 Track 4 + Round 21 Track D tests (City Analytics, SVG Trend Charts, & Line Health Inspector):
 *  - recordCityAnalyticsSample cadence (tick % 240 === 0 or opts.force)
 *  - MAX_HISTORY_MONTHS rolling cap
 *  - getCityAnalyticsHistory empty, single, and multi-sample deltas
 *  - Determinism across identical states
 *  - buildSparklineSvg valid SVG markup for empty, single-point, and multi-point series
 *  - openCityAnalyticsWindow mounting, KPI/SVG rendering, Auto-Space Bunched Lines button,
 *    and Per-Line Headway & Fleet Health Inspector (empty state, bunched/even rendering,
 *    per-line Space button, and per-line Follow button)
 */
import { test, expect, describe } from 'bun:test';
import {
  MAX_HISTORY_MONTHS,
  recordCityAnalyticsSample,
  getCityAnalyticsHistory,
} from '../js/simulation/cityAnalytics.js';
import {
  buildSparklineSvg,
  openCityAnalyticsWindow,
} from '../js/ui/windows/cityAnalytics.js';

function makeState(overrides = {}) {
  return {
    tick: 0,
    date: { year: 2026, month: 0, day: 1 },
    company: {
      money: 500000,
      ledger: {
        current: { income: 42000, expenses: 18000, byType: {} },
        history: [],
      },
    },
    traffic: {
      cars: [{ id: 1 }, { id: 2 }, { id: 3 }],
      stats: {
        active: 3,
        avgSpeedRatio: 0.78,
        shiftedTotal: 40,
        tripsTotal: 60,
      },
    },
    supplyFreight: {
      bridgedStations: 2,
      totalLoadedToRail: 150,
      totalDeliveredFromRail: 120,
    },
    towns: [
      { id: 1, name: 'Northville', x: 10, y: 10, population: 1250 },
      { id: 2, name: 'Southport', x: 20, y: 20, population: 750 },
    ],
    cityBuildings: [],
    ...overrides,
  };
}

describe('cityAnalytics simulation', () => {
  test('MAX_HISTORY_MONTHS is 60', () => {
    expect(MAX_HISTORY_MONTHS).toBe(60);
  });

  test('recordCityAnalyticsSample respects 240-tick cadence and opts.force', () => {
    const state = makeState({ tick: 1 });
    expect(recordCityAnalyticsSample(state)).toBeNull();
    expect(state.analyticsHistory).toBeUndefined();

    state.tick = 239;
    expect(recordCityAnalyticsSample(state)).toBeNull();
    expect(state.analyticsHistory).toBeUndefined();

    // Force records even off-cadence
    const forced = recordCityAnalyticsSample(state, { force: true });
    expect(forced).not.toBeNull();
    expect(forced.tick).toBe(239);
    expect(state.analyticsHistory.length).toBe(1);

    // Exact 240-tick boundary records automatically
    state.tick = 240;
    const onCadence = recordCityAnalyticsSample(state);
    expect(onCadence).not.toBeNull();
    expect(onCadence.tick).toBe(240);
    expect(onCadence.year).toBe(2026);
    expect(onCadence.month).toBe(0);
    expect(onCadence.treasury).toBe(500000);
    expect(onCadence.profit).toBe(24000);
    expect(onCadence.modeSharePct).toBe(40);
    expect(onCadence.trafficFlowPct).toBe(78);
    expect(onCadence.freightDelivered).toBe(120);
    expect(onCadence.activeCars).toBe(3);
    expect(onCadence.population).toBe(2000);
    expect(typeof onCadence.happiness).toBe('number');
    expect(onCadence.happiness).toBeGreaterThanOrEqual(0);
    expect(onCadence.happiness).toBeLessThanOrEqual(100);
    expect(state.analyticsHistory.length).toBe(2);
  });

  test('recordCityAnalyticsSample enforces MAX_HISTORY_MONTHS rolling cap', () => {
    const state = makeState();
    const total = MAX_HISTORY_MONTHS + 15;
    for (let i = 0; i < total; i++) {
      state.tick = i * 240;
      state.date = { year: 2026 + Math.floor(i / 12), month: i % 12, day: 1 };
      state.company.money = 100000 + i * 1000;
      recordCityAnalyticsSample(state);
    }

    expect(state.analyticsHistory.length).toBe(MAX_HISTORY_MONTHS);
    // Oldest 15 samples were evicted
    expect(state.analyticsHistory[0].tick).toBe(15 * 240);
    expect(state.analyticsHistory[0].treasury).toBe(115000);
    expect(state.analyticsHistory[MAX_HISTORY_MONTHS - 1].tick).toBe((total - 1) * 240);
    expect(state.analyticsHistory[MAX_HISTORY_MONTHS - 1].treasury).toBe(100000 + (total - 1) * 1000);
  });

  test('getCityAnalyticsHistory handles empty, single-sample, and multi-sample deltas cleanly', () => {
    const empty = getCityAnalyticsHistory(null);
    expect(empty.samples).toEqual([]);
    expect(empty.latest).toBeNull();
    expect(empty.prev).toBeNull();
    expect(empty.deltas.treasury).toBe(0);
    expect(empty.deltas.happiness).toBe(0);
    expect(empty.deltas.freightDelivered).toBe(0);

    const state = makeState({ tick: 240 });
    recordCityAnalyticsSample(state);
    const single = getCityAnalyticsHistory(state);
    expect(single.samples.length).toBe(1);
    expect(single.latest.tick).toBe(240);
    expect(single.prev).toBeNull();
    expect(single.deltas.treasury).toBe(0);
    expect(single.deltas.population).toBe(0);

    // Advance metrics and record second sample
    state.tick = 480;
    state.date = { year: 2026, month: 1, day: 1 };
    state.company.money = 575000;
    state.company.ledger.current = { income: 50000, expenses: 20000, byType: {} };
    state.traffic.stats.active = 5;
    state.traffic.stats.avgSpeedRatio = 0.85;
    state.traffic.stats.shiftedTotal = 55;
    state.traffic.stats.tripsTotal = 45;
    state.supplyFreight.totalDeliveredFromRail = 195;
    state.towns[0].population = 1400;
    recordCityAnalyticsSample(state);

    const hist = getCityAnalyticsHistory(state);
    expect(hist.samples.length).toBe(2);
    expect(hist.prev.tick).toBe(240);
    expect(hist.latest.tick).toBe(480);
    expect(hist.deltas.treasury).toBe(75000);
    expect(hist.deltas.profit).toBe(6000);
    expect(hist.deltas.modeSharePct).toBe(15);
    expect(hist.deltas.trafficFlowPct).toBe(7);
    expect(hist.deltas.freightDelivered).toBe(75);
    expect(hist.deltas.activeCars).toBe(2);
    expect(hist.deltas.population).toBe(150);
  });

  test('recordCityAnalyticsSample is deterministic across identical states', () => {
    const a = makeState();
    const b = makeState();
    for (let step = 0; step < 6; step++) {
      for (const st of [a, b]) {
        st.tick = step * 240;
        st.date = { year: 2026, month: step, day: 1 };
        st.company.money = 250000 + step * 12500;
        st.traffic.stats.avgSpeedRatio = 0.65 + step * 0.04;
        st.supplyFreight.totalDeliveredFromRail = step * 35;
        recordCityAnalyticsSample(st);
      }
    }
    expect(getCityAnalyticsHistory(a)).toEqual(getCityAnalyticsHistory(b));
  });
});

describe('buildSparklineSvg', () => {
  test('generates valid SVG markup for empty series', () => {
    const svg = buildSparklineSvg([]);
    expect(svg).toContain('<svg viewBox="0 0 220 48"');
    expect(svg).toContain('</svg>');
    expect(svg).toContain('No data yet');
  });

  test('generates valid SVG markup for single-point series', () => {
    const svg = buildSparklineSvg([72], { color: '#4ade80' });
    expect(svg).toContain('<svg viewBox="0 0 220 48"');
    expect(svg).toContain('<polyline');
    expect(svg).toContain('<polygon');
    expect(svg).toContain('<circle');
    expect(svg).toContain('#4ade80');
    expect(svg).toContain('</svg>');
  });

  test('generates valid SVG markup for multi-point and flat series', () => {
    const svg = buildSparklineSvg([10, 25, 18, 40, 32], { color: '#38bdf8', min: 0, max: 100 });
    expect(svg).toContain('<svg viewBox="0 0 220 48"');
    expect(svg).toContain('<polyline points="');
    expect(svg).toContain('<polygon points="');
    expect(svg).toContain('<circle cx="215.0"');
    expect(svg).toContain('</svg>');

    const flat = buildSparklineSvg([50, 50, 50]);
    expect(flat).toContain('<svg viewBox="0 0 220 48"');
    expect(flat).toContain('<polyline');
    expect(flat).toContain('<circle');
    expect(flat).not.toContain('NaN');
  });
});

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
    this._html = '';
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
  get title() { return this.attrs.title || ''; }
  set title(v) { this.attrs.title = String(v); }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); }
  get firstChild() { return this.children[0] || null; }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; }
  set textContent(v) {
    this._text = String(v);
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) {
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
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

function withFakeDom(fn) {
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
    return fn();
  } finally {
    globalThis.document = origDocument;
    globalThis.Node = origNode;
  }
}

describe('openCityAnalyticsWindow UI', () => {
  test('opens window, renders 5 SVG trend charts, and triggers Auto-Space Bunched Lines', () => {
    withFakeDom(() => {
      const state = makeState({ tick: 240 });
      recordCityAnalyticsSample(state);
      state.tick = 480;
      state.company.money = 540000;
      recordCityAnalyticsSample(state);

      let autoSpaceCalls = 0;
      const toasts = [];
      let openedId = null;
      let openedTitle = null;
      const body = new FakeNode('div');

      const app = {
        game: {
          state,
          autoSpaceAllBunchedLines() {
            autoSpaceCalls += 1;
            return { ok: true, spaced: 3 };
          },
        },
        toast(msg, kind) {
          toasts.push({ msg, kind });
        },
        wm: {
          open(id, opts) {
            openedId = id;
            openedTitle = opts.title;
            const refresh = opts.build(body);
            return { id, body, refresh };
          },
        },
      };

      const win = openCityAnalyticsWindow(app);
      expect(openedId).toBe('cityAnalytics');
      expect(openedTitle).toBe('City Analytics');
      expect(typeof win.refresh).toBe('function');

      const text = body.textContent;
      expect(text).toContain('Treasury');
      expect(text).toContain('City Happiness %');
      expect(text).toContain('Transit Mode Share %');
      expect(text).toContain('Traffic Flow %');
      expect(text).toContain('Freight Delivered');
      expect(text).toContain('Line Health & Headway Inspector');
      expect(text).toContain('No active transit lines');

      const svgHolders = body.findAll((n) => n.innerHTML.includes('<svg viewBox="0 0 220 48"'));
      expect(svgHolders.length).toBe(5);

      const btn = body.findAll((n) => n.tagName === 'BUTTON' && n.textContent === 'Auto-Space Bunched Lines')[0];
      expect(btn).toBeTruthy();
      btn.click();
      expect(autoSpaceCalls).toBe(1);
      expect(toasts.length).toBe(1);
      expect(toasts[0].kind).toBe('good');
    });
  });

  test('Line Health & Headway Inspector renders bunched/even lines and wires Space & Follow buttons', () => {
    withFakeDom(() => {
      const state = makeState({
        tick: 240,
        vehicles: [
          { id: 101, kind: 'metro', tx: 42, ty: 18 },
          { id: 102, kind: 'metro', tx: 43, ty: 19 },
          { id: 103, kind: 'metro', tx: 44, ty: 20 },
          { id: 201, kind: 'bus', tx: 12, ty: 65 },
          { id: 202, kind: 'bus', tx: 28, ty: 65 },
        ],
      });
      recordCityAnalyticsSample(state);

      let lineHeadways = [
        {
          lineKey: 'group:metro-1',
          label: 'Red Line Metro',
          kind: 'metro',
          count: 3,
          bunched: true,
          bunchingRatio: 0.72,
          vehicleIds: [101, 102, 103],
        },
        {
          lineKey: 'orders:1,2',
          label: 'Northville - Southport',
          kind: 'bus',
          count: 2,
          bunched: false,
          bunchingRatio: 0.14,
          vehicleIds: [201, 202],
        },
      ];

      const spacedLineKeys = [];
      const cameraCenters = [];
      const toasts = [];
      const body = new FakeNode('div');

      const app = {
        game: {
          state,
          getAllLineHeadways() {
            return lineHeadways;
          },
          autoSpaceLine(lineKey) {
            spacedLineKeys.push(lineKey);
            lineHeadways = lineHeadways.map((l) => (
              l.lineKey === lineKey
                ? { ...l, bunched: false, bunchingRatio: 0.08 }
                : l
            ));
            return { ok: true, spaced: 2 };
          },
        },
        renderer: {
          camera: {
            centerOn(tx, ty) {
              cameraCenters.push({ tx, ty });
            },
          },
        },
        toast(msg, kind) {
          toasts.push({ msg, kind });
        },
        wm: {
          open(id, opts) {
            const refresh = opts.build(body);
            return { id, body, refresh };
          },
        },
      };

      openCityAnalyticsWindow(app);

      const headwaySection = body.findAll((n) => n.dataset && n.dataset.section === 'lineHeadways')[0];
      expect(headwaySection).toBeTruthy();

      const rows = headwaySection.findAll((n) => n.tagName === 'TR' && n.dataset && n.dataset.lineKey);
      expect(rows.length).toBe(2);

      // Bunched metro line row
      expect(rows[0].textContent).toContain('Red Line Metro');
      expect(rows[0].textContent).toContain('metro');
      expect(rows[0].textContent).toContain('3');
      expect(rows[0].textContent).toContain('72%');
      expect(rows[0].textContent).toContain('Bunched');

      // Even bus line row
      expect(rows[1].textContent).toContain('Northville - Southport');
      expect(rows[1].textContent).toContain('bus');
      expect(rows[1].textContent).toContain('2');
      expect(rows[1].textContent).toContain('14%');
      expect(rows[1].textContent).toContain('Even');

      // Click Space on the bunched line -> calls autoSpaceLine(lineKey), toasts, and refreshes
      const metroSpaceBtn = rows[0].findAll((n) => n.tagName === 'BUTTON' && n.dataset.action === 'space')[0];
      expect(metroSpaceBtn).toBeTruthy();
      metroSpaceBtn.click();

      expect(spacedLineKeys).toEqual(['group:metro-1']);
      expect(toasts.length).toBe(1);
      expect(toasts[0].kind).toBe('good');
      expect(toasts[0].msg).toContain('Red Line Metro');

      // Window refreshed immediately with updated headway metrics
      const refreshedRows = headwaySection.findAll((n) => n.tagName === 'TR' && n.dataset && n.dataset.lineKey);
      expect(refreshedRows[0].textContent).toContain('8%');
      expect(refreshedRows[0].textContent).toContain('Even');
      expect(refreshedRows[0].textContent).not.toContain('Bunched');

      // Click Follow on both lines -> centers camera on lead vehicle in line.vehicleIds
      const metroFollowBtn = refreshedRows[0].findAll((n) => n.tagName === 'BUTTON' && n.dataset.action === 'follow')[0];
      const busFollowBtn = refreshedRows[1].findAll((n) => n.tagName === 'BUTTON' && n.dataset.action === 'follow')[0];
      expect(metroFollowBtn).toBeTruthy();
      expect(busFollowBtn).toBeTruthy();

      metroFollowBtn.click();
      busFollowBtn.click();

      expect(cameraCenters).toEqual([
        { tx: 42, ty: 18 },
        { tx: 12, ty: 65 },
      ]);
    });
  });
});

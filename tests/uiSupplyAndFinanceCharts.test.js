/**
 * Track 4 UI Visual & Diagrammatic Enhancement tests:
 *  - Verifies svgCharts.js primitives (flowRibbonSvg, gaugeBarSvg, stackedBarSvg,
 *    bipolarBarSvg, miniBarChartSvg, taxCurveSvg).
 *  - Verifies supplyChain.js, finances.js, and budget.js render their SVG charts
 *    and diagrams cleanly without breaking existing DOM/ledger structure.
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { setSetting } from '../js/simulation/settings.js';
import { budgetMonth } from '../js/simulation/stateBudget.js';
import {
  CHART_PALETTE,
  flowRibbonSvg,
  gaugeBarSvg,
  stackedBarSvg,
  bipolarBarSvg,
  miniBarChartSvg,
  taxCurveSvg,
} from '../js/ui/svgCharts.js';
import { openSupplyChainWindow } from '../js/ui/windows/supplyChain.js';
import { openFinances } from '../js/ui/windows/finances.js';
import { openBudget } from '../js/ui/windows/budget.js';

/** Minimal DOM harness supporting classList, innerHTML, children, events, and tree queries. */
function withFakeDom(fn) {
  class FakeNode {
    constructor(tag = 'div', nodeType = 1) {
      this.tagName = String(tag).toUpperCase();
      this.nodeType = nodeType;
      this.className = '';
      this.textContent = '';
      this.innerHTML = '';
      this.style = {
        setProperty(k, v) { this[k] = v; },
        getPropertyValue(k) { return this[k] || ''; },
      };
      this.dataset = {};
      this.attributes = {};
      this.children = [];
      this.parentNode = null;
      this.listeners = {};
      this.value = '';
      this.checked = false;
      this.title = '';
      this.onclick = null;
      this.onchange = null;
      this.scrollLeft = 0;
      this.scrollWidth = 0;
      const self = this;
      this.classList = {
        _set() {
          return new Set(String(self.className || '').split(/\s+/).filter(Boolean));
        },
        _save(s) {
          self.className = [...s].join(' ');
        },
        add(...cs) {
          const s = this._set();
          for (const c of cs) if (c) s.add(c);
          this._save(s);
        },
        remove(...cs) {
          const s = this._set();
          for (const c of cs) s.delete(c);
          this._save(s);
        },
        toggle(c, force) {
          const s = this._set();
          const has = s.has(c);
          const next = force === undefined ? !has : !!force;
          if (next) s.add(c);
          else s.delete(c);
          this._save(s);
          return next;
        },
        contains(c) {
          return this._set().has(c);
        },
      };
    }

    get firstChild() { return this.children[0] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    append(...nodes) {
      for (const n of nodes) {
        if (n == null || n === false) continue;
        if (typeof n === 'string' || typeof n === 'number') {
          this.appendChild(new FakeNode('#text', 3));
          this.children[this.children.length - 1].textContent = String(n);
        } else {
          this.appendChild(n);
        }
      }
    }

    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }

    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }

    setAttribute(k, v) {
      this.attributes[k] = String(v);
      if (k === 'class') this.className = String(v);
    }

    getAttribute(k) {
      return this.attributes[k] ?? null;
    }

    querySelector(sel) {
      if (sel === ':scope > .empty') {
        return this.children.find((c) => c.classList && c.classList.contains('empty')) || null;
      }
      if (sel.startsWith('.')) {
        const cls = sel.slice(1);
        return this.findOne((n) => n !== this && n.classList && n.classList.contains(cls));
      }
      return null;
    }

    addEventListener(type, handler) {
      (this.listeners[type] ||= []).push(handler);
    }

    dispatchEvent(type) {
      const ev = typeof type === 'string' ? { type } : type;
      for (const h of this.listeners[ev.type] || []) h(ev);
      if (ev.type === 'change' && typeof this.onchange === 'function') this.onchange(ev);
      if (ev.type === 'click' && typeof this.onclick === 'function') this.onclick(ev);
    }

    walk(visit) {
      visit(this);
      for (const c of this.children) {
        if (typeof c.walk === 'function') c.walk(visit);
      }
    }

    findAll(pred) {
      const out = [];
      this.walk((n) => { if (pred(n)) out.push(n); });
      return out;
    }

    findOne(pred) {
      return this.findAll(pred)[0] || null;
    }

    allHtml() {
      let out = '';
      this.walk((n) => {
        if (n.innerHTML) out += n.innerHTML;
      });
      return out;
    }

    allText() {
      let out = '';
      this.walk((n) => {
        if (n.textContent) out += n.textContent + ' ';
      });
      return out;
    }
  }

  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  globalThis.Node = FakeNode;
  globalThis.document = {
    activeElement: null,
    createElement: (tag) => new FakeNode(tag, 1),
    createElementNS: (_ns, tag) => new FakeNode(tag, 1),
    createTextNode: (txt) => {
      const t = new FakeNode('#text', 3);
      t.textContent = String(txt);
      return t;
    },
  };
  try {
    return fn(FakeNode);
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

describe('svgCharts.js primitives', () => {
  test('gaugeBarSvg renders valid SVG and honors invertThresholds', () => {
    const lowDebt = gaugeBarSvg({ value: 20, max: 100, invertThresholds: true, warnAt: 0.6, dangerAt: 0.85, ariaLabel: 'Debt 20%' });
    const highDebt = gaugeBarSvg({ value: 92, max: 100, invertThresholds: true, warnAt: 0.6, dangerAt: 0.85, ariaLabel: 'Debt 92%' });
    expect(lowDebt).toContain('class="ui-svg-gauge"');
    expect(lowDebt).toContain(CHART_PALETTE.good);
    expect(highDebt).toContain(CHART_PALETTE.bad);
    expect(highDebt).toContain('aria-label="Debt 92%"');
  });

  test('stackedBarSvg renders proportional segments and handles empty input', () => {
    const svg = stackedBarSvg({
      segments: [
        { label: 'Revenue', value: 600, color: CHART_PALETTE.good },
        { label: 'Operating', value: 300, color: CHART_PALETTE.warn },
        { label: 'Capital', value: 100, color: CHART_PALETTE.info },
      ],
      width: 160,
      height: 12,
      ariaLabel: 'Mix',
    });
    expect(svg).toContain('class="ui-svg-stacked"');
    expect(svg).toContain('<title>Revenue: 600</title>');
    expect(svg).toContain(CHART_PALETTE.good);
    expect(svg).toContain(CHART_PALETTE.warn);
    expect(svg).toContain(CHART_PALETTE.info);

    const empty = stackedBarSvg({ segments: [], width: 100, height: 10 });
    expect(empty).toContain('class="ui-svg-stacked"');
  });

  test('bipolarBarSvg renders positive and negative bars around center line', () => {
    const pos = bipolarBarSvg({ value: 8, maxAbs: 10, width: 64, height: 9 });
    const neg = bipolarBarSvg({ value: -6, maxAbs: 10, width: 64, height: 9 });
    expect(pos).toContain('class="ui-svg-bipolar"');
    expect(pos).toContain(CHART_PALETTE.good);
    expect(neg).toContain(CHART_PALETTE.bad);
  });

  test('miniBarChartSvg renders diverging bars with zero baseline', () => {
    const svg = miniBarChartSvg({
      bars: [
        { label: 'Jan', value: 1200 },
        { label: 'Feb', value: -400 },
        { label: 'Mar', value: 900 },
      ],
      width: 200,
      height: 44,
    });
    expect(svg).toContain('class="ui-svg-barchart"');
    expect(svg).toContain('<title>Jan: 1200</title>');
    expect(svg).toContain('<title>Feb: -400</title>');
    expect(svg).toContain(CHART_PALETTE.good);
    expect(svg).toContain(CHART_PALETTE.bad);
  });

  test('flowRibbonSvg connects producers, center storage, and consumers', () => {
    const svg = flowRibbonSvg({
      leftNodes: [{ label: 'Steel Plant', rate: 12, status: 'good' }],
      centerNode: { label: 'Steel', stock: 80, cap: 100, fillRatio: 0.8, status: 'warn' },
      rightNodes: [{ label: 'Car Factory', rate: 10, status: 'bad' }],
    });
    expect(svg).toContain('class="ui-svg-flow"');
    expect(svg).toContain('<path ');
    expect(svg).toContain('Steel');
    expect(svg).toContain('80 / 100');
    expect(svg).toContain(CHART_PALETTE.good);
    expect(svg).toContain(CHART_PALETTE.warn);
    expect(svg).toContain(CHART_PALETTE.bad);
  });

  test('taxCurveSvg marks 6% neutral and 12% evasion thresholds', () => {
    const low = taxCurveSvg({ taxRate: 4 });
    const mid = taxCurveSvg({ taxRate: 9 });
    const high = taxCurveSvg({ taxRate: 16 });
    expect(low).toContain('class="ui-svg-taxcurve"');
    expect(low).toContain('6%');
    expect(low).toContain('12% evasion');
    expect(low).toContain(`fill="${CHART_PALETTE.good}"`);
    expect(mid).toContain(`fill="${CHART_PALETTE.warn}"`);
    expect(high).toContain(`fill="${CHART_PALETTE.bad}"`);
  });
});

describe('supplyChain.js visual diagrams', () => {
  test('renders flowRibbonSvg, storage gaugeBarSvg, stockpile bipolarBarSvg, and keeps click-to-inspect', () => {
    withFakeDom((FakeNode) => {
      const body = new FakeNode('div');
      let refreshFn = null;
      const centered = [];
      const opened = [];

      const state = {
        cityBuildings: [
          {
            id: 101,
            buildingId: 'steel_mill',
            name: 'Steel Plant #1',
            stage: 3,
            originX: 12,
            originY: 14,
            storage: { steel: 45 },
            lastRan: true,
          },
          {
            id: 102,
            buildingId: 'warehouse',
            name: 'Central Warehouse',
            stage: 3,
            originX: 15,
            originY: 14,
            storage: { steel: 180 },
            lastRan: true,
          },
          {
            id: 103,
            buildingId: 'car_factory',
            name: 'Auto Works',
            stage: 3,
            originX: 20,
            originY: 14,
            storage: { steel: 0 },
            lastRan: false,
          },
        ],
        supplyChain: {
          stockpile: { iron_ore: 120, steel: 225, cars: 18 },
          netFlow: { iron_ore: 14, steel: -6, cars: 4 },
          dailyExportRevenue: 3400,
          shortages: [{ buildingId: 'car_factory', missing: ['steel'] }],
        },
      };

      const mockApp = {
        game: {
          state,
          getSupplyChainSnapshot: () => state.supplyChain,
          getFreightBridgeStats: () => ({ bridgedStations: 2, totalLoadedToRail: 40, totalDeliveredFromRail: 32 }),
          getResearchSnapshot: () => null,
        },
        centerOn: (x, y) => centered.push([x, y]),
        open: (winId, arg) => opened.push([winId, arg]),
        wm: {
          open(_id, opts) {
            refreshFn = opts.build(body);
            refreshFn();
            return { body };
          },
        },
      };

      openSupplyChainWindow(mockApp, 'supply');

      // 1. Flow/Sankey SVG in Dependency Chain
      const flowBox = body.findOne((n) => n.classList.contains('sc-chain-flow'));
      expect(flowBox).toBeTruthy();
      expect(flowBox.innerHTML).toContain('class="ui-svg-flow"');
      expect(flowBox.innerHTML).toContain('Steel Plant');
      expect(flowBox.innerHTML).toContain('Auto Works');

      // 2. Storage fill gauge on storage rows
      const storageGauges = body.findAll((n) => n.classList.contains('sc-storage-gauge'));
      expect(storageGauges.length).toBeGreaterThan(0);
      expect(storageGauges[0].innerHTML).toContain('class="ui-svg-gauge"');

      // 3. Diverging net daily flow mini-bars on stockpile rows
      const flowBars = body.findAll((n) => n.classList.contains('sc-flow-bar'));
      expect(flowBars.length).toBe(3);
      expect(flowBars.some((b) => b.innerHTML.includes('class="ui-svg-bipolar"'))).toBe(true);
      expect(flowBars.some((b) => b.innerHTML.includes(CHART_PALETTE.good))).toBe(true);
      expect(flowBars.some((b) => b.innerHTML.includes(CHART_PALETTE.bad))).toBe(true);

      // 4. Interactive click-to-inspect preserved on dependency chain rows
      const clickableRows = body.findAll((n) => n.classList.contains('is-clickable'));
      expect(clickableRows.length).toBeGreaterThan(0);
      clickableRows[0].onclick();
      expect(centered.length).toBe(1);
      expect(opened[0][0]).toBe('buildingInspector');
    });
  });
});

describe('finances.js visual summary strip & tax curve', () => {
  test('renders loan gauge, stacked mix bar, net cashflow chart, tax curve, and keeps ledger table intact', () => {
    withFakeDom((FakeNode) => {
      const g = Game.create({ seed: 41, width: 32, height: 32, townCount: 2, industryCount: 1 });
      setSetting(g.state, 'cityTaxes', true);
      setSetting(g.state, 'cityTaxRate', 14);

      const c = g.state.company;
      c.loan = 150000;
      c.ledger = {
        history: [
          {
            year: 1950,
            month: 0,
            income: 22000,
            expenses: 14000,
            byType: { income: 22000, running: 9000, interest: 1000, construction: 4000 },
          },
          {
            year: 1950,
            month: 1,
            income: 12000,
            expenses: 18000,
            byType: { income: 12000, running: 10000, vehicles: 8000 },
          },
        ],
        current: {
          income: 18000,
          expenses: 9500,
          byType: { income: 18000, running: 7500, interest: 2000 },
        },
      };

      const body = new FakeNode('div');
      let refreshFn = null;
      const app = {
        game: g,
        exec: () => true,
        open: () => {},
        wm: {
          open(_id, opts) {
            refreshFn = opts.build(body, { setTitle() {} });
            refreshFn();
            return { body };
          },
        },
      };

      openFinances(app);

      // Summary strip exists above table-wrap
      const stripIdx = body.children.findIndex((n) => n.classList.contains('ui-chart-strip'));
      const tableWrapIdx = body.children.findIndex((n) => n.classList.contains('table-wrap'));
      expect(stripIdx).toBeGreaterThan(-1);
      expect(tableWrapIdx).toBeGreaterThan(stripIdx);

      const loanGauge = body.findOne((n) => n.classList.contains('fin-loan-gauge'));
      const mixBar = body.findOne((n) => n.classList.contains('fin-mix-bar'));
      const cashChart = body.findOne((n) => n.classList.contains('fin-cashflow-chart'));
      const taxCurve = body.findOne((n) => n.classList.contains('fin-tax-curve'));

      expect(loanGauge.innerHTML).toContain('class="ui-svg-gauge"');
      expect(mixBar.innerHTML).toContain('class="ui-svg-stacked"');
      expect(cashChart.innerHTML).toContain('class="ui-svg-barchart"');
      expect(taxCurve.innerHTML).toContain('class="ui-svg-taxcurve"');
      expect(taxCurve.innerHTML).toContain('aria-label="Tax rate 14%"');

      // Ledger table still intact
      const ledgerTable = body.findOne((n) => n.tagName === 'TABLE' && n.classList.contains('ledger'));
      expect(ledgerTable).toBeTruthy();
      expect(ledgerTable.allText()).toContain('Total revenue');
      expect(ledgerTable.allText()).toContain('Net');

      // Disabling cityTaxes hides tax row
      setSetting(g.state, 'cityTaxes', false);
      refreshFn();
      const taxRow = body.findOne((n) => n.classList.contains('tax-row'));
      expect(taxRow.style.display).toBe('none');
    });
  });
});

describe('budget.js visual header strip', () => {
  test('renders dual-currency debt gauges, flow split stacked bar, 12-month cashflow chart, and preserves table & warnings', () => {
    withFakeDom((FakeNode) => {
      const g = Game.create({ seed: 42, width: 32, height: 32, townCount: 2, industryCount: 1 });
      setSetting(g.state, 'stateBudget', true);
      g.state.company.loan = 80000;
      budgetMonth(g.state);
      g.state.date.month = (g.state.date.month + 1) % 12;
      budgetMonth(g.state);

      const body = new FakeNode('div');
      let renderFn = null;
      const app = {
        game: g,
        exec: () => true,
        toast: () => {},
        wm: {
          open(_id, opts) {
            renderFn = opts.build(body);
            renderFn();
            return { body };
          },
        },
      };

      openBudget(app);

      const content = body.children[1];
      const strip = content.findOne((n) => n.classList.contains('ui-chart-strip'));
      expect(strip).toBeTruthy();

      const localGauge = content.findOne((n) => n.classList.contains('bud-local-gauge'));
      const hardGauge = content.findOne((n) => n.classList.contains('bud-hard-gauge'));
      const splitBar = content.findOne((n) => n.classList.contains('bud-split-bar'));
      const histChart = content.findOne((n) => n.classList.contains('bud-history-chart'));

      expect(localGauge.innerHTML).toContain('class="ui-svg-gauge"');
      expect(hardGauge.innerHTML).toContain('class="ui-svg-gauge"');
      expect(splitBar.innerHTML).toContain('class="ui-svg-stacked"');
      expect(histChart.innerHTML).toContain('class="ui-svg-barchart"');

      // Existing DOM structure preserved: table-wrap and warnings heading followed by warnWrap
      const hasTableWrap = content.children.some((c) => c.classList.contains('table-wrap'));
      expect(hasTableWrap).toBe(true);
      const warnIdx = content.children.findIndex((c) => c.textContent === 'Warnings');
      expect(warnIdx).toBeGreaterThan(-1);
      expect(content.children[warnIdx + 1].children.length).toBeGreaterThan(0);
    });
  });
});

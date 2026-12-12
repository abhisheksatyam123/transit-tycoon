/**
 * Track 3 UI Visual & Diagrammatic Enhancement tests:
 * - RCT curve & slope SVG glyphs in roadBuilder.js & railBuilder.js
 * - Rail Single vs Twin Parallel + offset schematic SVGs in railBuilder.js
 * - Road Fit, Ground, and Roundabout/Interchange footprint SVGs in roadBuilder.js
 * - City HUD 3-bar R/C/I demand SVG meter, inline power bolt SVG, and micro-gauges in cityHud.js
 */
import { describe, test, expect } from 'bun:test';
import { RCT_PIECES, RCT_SLOPES } from '../js/simulation/rctBuilder.js';
import {
  openRoadBuilder,
  rctCurveGlyphSvg,
  rctSlopeGlyphSvg,
  rctSlopeShortText,
  roadFitGlyphSvg,
  roadGroundGlyphSvg,
  roadComponentGlyphSvg,
} from '../js/ui/windows/roadBuilder.js';
import {
  openRailBuilder,
  rctCurveGlyphSvg as railRctCurveGlyphSvg,
  rctSlopeGlyphSvg as railRctSlopeGlyphSvg,
  railTrackLayoutSvg,
} from '../js/ui/windows/railBuilder.js';
import {
  createCityHud,
  rciMeterSvg,
  powerBoltIconSvg,
} from '../js/ui/cityHud.js';
import { CHART_PALETTE } from '../js/ui/svgCharts.js';
import { createRoadTool } from '../js/ui/tools/road.js';
import { createRailTool } from '../js/ui/tools/rail.js';
import { flatGame } from './helpers.js';

function assertValidSvg(svg, expectedW = null, expectedH = null) {
  expect(typeof svg).toBe('string');
  expect(svg.startsWith('<svg')).toBe(true);
  expect(svg.endsWith('</svg>')).toBe(true);
  if (expectedW != null) expect(svg).toContain(`width="${expectedW}"`);
  if (expectedH != null) expect(svg).toContain(`height="${expectedH}"`);
  expect(svg).toContain('viewBox="');
}

class FakeNode {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.className = '';
    this.attrs = {};
    this.listeners = {};
    this._text = '';
    this._html = '';
    this.title = '';
    this.disabled = false;
    this.checked = false;
    const self = this;
    this.classList = {
      contains: (c) => self.className.split(/\s+/).includes(c),
      add(...cs) { for (const c of cs) if (c && !self.classList.contains(c)) self.className = (self.className + ' ' + c).trim(); },
      remove(...cs) { self.className = self.className.split(/\s+/).filter((x) => !cs.includes(x)).join(' '); },
      toggle(c, on) { const v = on === undefined ? !self.classList.contains(c) : !!on; if (v) self.classList.add(c); else self.classList.remove(c); },
    };
  }
  appendChild(c) { return this.insertBefore(c, null); }
  insertBefore(c, ref) {
    if (c.parentNode) c.parentNode.removeChild(c);
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
    c.parentNode = this;
    return c;
  }
  append(...items) {
    for (const it of items) {
      if (it && typeof it === 'object') this.appendChild(it);
      else if (it !== null && it !== undefined && it !== false) this.appendChild(makeText(it));
    }
  }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); this[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  addEventListener(ev, fn) { this.listeners[ev] = fn; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html || ''; }
  click() { if (!this.disabled) this.listeners.click?.(); }
}

function makeText(t) { const n = new FakeNode('#text'); n._text = String(t); return n; }
function walk(node, fn) { fn(node); for (const c of node.children) walk(c, fn); }
function findAll(root, pred) { const out = []; walk(root, (n) => { if (pred(n)) out.push(n); }); return out; }

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  globalThis.Node = FakeNode;
  globalThis.document = {
    createElement: (t) => new FakeNode(t),
    createTextNode: (t) => makeText(t),
    getElementById: () => null,
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

describe('RCT Curve & Slope SVG Glyphs (roadBuilder & railBuilder)', () => {
  test('rctCurveGlyphSvg returns distinct valid 22x16 SVGs for every RCT piece', () => {
    expect(railRctCurveGlyphSvg).toBe(rctCurveGlyphSvg);
    const seen = new Set();
    for (const piece of RCT_PIECES) {
      const svg = rctCurveGlyphSvg(piece.id);
      assertValidSvg(svg, 22, 16);
      expect(svg).toContain('viewBox="0 0 22 16"');
      expect(svg).toContain('<path ');
      expect(seen.has(svg)).toBe(false);
      seen.add(svg);
    }
    // Fallback for unknown kind still returns valid SVG
    assertValidSvg(rctCurveGlyphSvg('unknown_piece'), 22, 16);
  });

  test('rctSlopeGlyphSvg returns distinct valid 22x16 side-profile ramps for -2..+2 and string IDs', () => {
    expect(railRctSlopeGlyphSvg).toBe(rctSlopeGlyphSvg);
    const seen = new Set();
    for (const sl of RCT_SLOPES) {
      const byNum = rctSlopeGlyphSvg(sl.dz);
      const byId = rctSlopeGlyphSvg(sl.id);
      assertValidSvg(byNum, 22, 16);
      expect(byId).toBe(byNum);
      expect(seen.has(byNum)).toBe(false);
      seen.add(byNum);
    }
    expect(rctSlopeShortText(-2)).toBe('−2');
    expect(rctSlopeShortText(-1)).toBe('−1');
    expect(rctSlopeShortText(0)).toBe('0');
    expect(rctSlopeShortText(1)).toBe('+1');
    expect(rctSlopeShortText(2)).toBe('+2');
  });

  test('roadBuilder and railBuilder render SVG glyphs instead of cryptic Unicode symbols on RCT chips', () => {
    withMockDom(() => {
      const g = flatGame();
      const mkApp = () => {
        const app = {
          game: g,
          renderer: { overlay: {} },
          ui: { updateHint() {}, refreshToolbar() {} },
          toast() {},
          exec: (r) => !!(r && r.ok),
          tool: null,
          tools: {},
          setTool(id) { app.tool = app.tools[id] || null; },
          wm: {
            open(id, spec) {
              const body = new FakeNode('div');
              const update = spec.build(body, {});
              return { id, body, update };
            },
          },
        };
        app.tools.road = createRoadTool(app);
        app.tools.rail = createRailTool(app);
        app.road = app.tools.road;
        app.rail = app.tools.rail;
        return app;
      };

      const app = mkApp();
      const roadWin = openRoadBuilder(app);
      const railWin = openRailBuilder(app);

      const cryptic = /[↶↷↰↱⤣⤤⇘↘↗⇗]/;
      for (const win of [roadWin, railWin]) {
        const pieceBtns = findAll(win.body, (n) => n.dataset?.rctPiece);
        expect(pieceBtns.length).toBeGreaterThanOrEqual(7);
        for (const btn of pieceBtns) {
          expect(cryptic.test(btn.textContent)).toBe(false);
          expect(btn.title.length).toBeGreaterThan(0);
          expect(btn.getAttribute('aria-label')).toBe(btn.title);
          const ico = findAll(btn, (n) => n.classList.contains('rb-ico-wrap'))[0];
          expect(ico).toBeDefined();
          assertValidSvg(ico.innerHTML, 22, 16);
        }

        const slopeBtns = findAll(win.body, (n) => n.dataset?.rctSlope !== undefined);
        expect(slopeBtns.length).toBe(5);
        for (const btn of slopeBtns) {
          expect(cryptic.test(btn.textContent)).toBe(false);
          expect(btn.textContent).not.toContain('steepdown');
          expect(btn.textContent).not.toContain('steepup');
          expect(btn.title.length).toBeGreaterThan(0);
          const ico = findAll(btn, (n) => n.classList.contains('rb-ico-wrap'))[0];
          expect(ico).toBeDefined();
          assertValidSvg(ico.innerHTML, 22, 16);
        }
      }
    });
  });
});

describe('Rail & Road Builder Schematic SVG Glyphs', () => {
  test('railTrackLayoutSvg renders distinct schematics for single, twin, left, and right', () => {
    const single = railTrackLayoutSvg('single');
    const twin = railTrackLayoutSvg('twin');
    const left = railTrackLayoutSvg('left');
    const right = railTrackLayoutSvg('right');
    for (const svg of [single, twin, left, right]) assertValidSvg(svg, 22, 16);
    expect(new Set([single, twin, left, right]).size).toBe(4);
    expect(railTrackLayoutSvg('1')).toBe(left);
    expect(railTrackLayoutSvg('-1')).toBe(right);
    // Twin schematic includes opposing signal dots
    expect(twin).toContain('<circle');
  });

  test('roadFitGlyphSvg, roadGroundGlyphSvg, and roadComponentGlyphSvg render valid distinct SVGs', () => {
    const exact = roadFitGlyphSvg('exact');
    const smooth = roadFitGlyphSvg('smooth');
    assertValidSvg(exact, 22, 16);
    assertValidSvg(smooth, 22, 16);
    expect(exact).not.toBe(smooth);

    const follow = roadGroundGlyphSvg('follow');
    const level = roadGroundGlyphSvg('level');
    assertValidSvg(follow, 22, 16);
    assertValidSvg(level, 22, 16);
    expect(follow).not.toBe(level);

    const infraIds = [
      'roundaboutMini',
      'roundabout',
      'roundaboutGrand',
      'roundaboutSpiral',
      'interchange',
      'cloverleaf',
      'trumpet',
    ];
    const seen = new Set();
    for (const id of infraIds) {
      const svg = roadComponentGlyphSvg(id);
      assertValidSvg(svg, 22, 16);
      expect(seen.has(svg)).toBe(false);
      seen.add(svg);
    }
    expect(roadComponentGlyphSvg('busStop')).toBe('');
  });

  test('roadBuilder mounts fit, ground, and roundabout/interchange footprint SVGs in the DOM', () => {
    withMockDom(() => {
      const g = flatGame();
      const app = {
        game: g,
        renderer: { overlay: {} },
        ui: { updateHint() {}, refreshToolbar() {} },
        toast() {},
        tool: null,
        setTool() {},
        wm: {
          open(id, spec) {
            const body = new FakeNode('div');
            const update = spec.build(body, {});
            return { id, body, update };
          },
        },
      };
      app.road = createRoadTool(app);
      const win = openRoadBuilder(app);

      for (const attr of ['fit', 'ground']) {
        const chips = findAll(win.body, (n) => n.dataset?.[attr]);
        expect(chips.length).toBe(2);
        for (const c of chips) {
          const ico = findAll(c, (n) => n.classList.contains('rb-ico-wrap'))[0];
          expect(ico).toBeDefined();
          assertValidSvg(ico.innerHTML, 22, 16);
        }
      }

      for (const toolId of ['roundaboutMini', 'roundabout', 'roundaboutGrand', 'roundaboutSpiral', 'interchange', 'cloverleaf', 'trumpet']) {
        const btn = findAll(win.body, (n) => n.dataset?.tool === toolId)[0];
        expect(btn).toBeDefined();
        const ico = findAll(btn, (n) => n.classList.contains('rb-ico-wrap'))[0];
        expect(ico).toBeDefined();
        assertValidSvg(ico.innerHTML, 22, 16);
      }
    });
  });
});

describe('City HUD Diagrammatic Meters & Micro-Gauges', () => {
  test('rciMeterSvg renders 3 colored R/C/I bars rising/falling around a central baseline', () => {
    const svg = rciMeterSvg(60, -40, 0, { ariaLabel: 'RCI demand' });
    assertValidSvg(svg, 24, 16);
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="RCI demand"');
    expect(svg).toContain(`fill="${CHART_PALETTE.good}"`);
    expect(svg).toContain(`fill="${CHART_PALETTE.info}"`);
    expect(svg).toContain(`fill="${CHART_PALETTE.warn}"`);
    // R (+60) rises above baseline (y < 8), C (-40) falls below baseline (y === 8.00)
    const rMatch = /data-rci="R"[^>]*\by="([\d.]+)"/.exec(svg);
    const cMatch = /data-rci="C"[^>]*\by="([\d.]+)"/.exec(svg);
    const iMatch = /data-rci="I"[^>]*\by="([\d.]+)"/.exec(svg);
    expect(rMatch).not.toBeNull();
    expect(cMatch).not.toBeNull();
    expect(iMatch).not.toBeNull();
    expect(Number(rMatch[1])).toBeLessThan(8);
    expect(Number(cMatch[1])).toBeCloseTo(8, 1);
    expect(Number(iMatch[1])).toBeCloseTo(7.4, 1);

    // Extreme values clamp cleanly without NaN
    const extreme = rciMeterSvg(999, -999, Number.NaN);
    assertValidSvg(extreme, 24, 16);
    expect(extreme).not.toContain('NaN');
  });

  test('powerBoltIconSvg renders a crisp inline SVG bolt icon', () => {
    const svg = powerBoltIconSvg();
    assertValidSvg(svg, 14, 14);
    expect(svg).toContain('<path ');
  });

  test('createCityHud mounts R/C/I meter, Happiness radial gauge, Research gauge, and Nation Power SVG bolt + gauge', () => {
    withMockDom(() => {
      const host = new FakeNode('main');
      const state = {
        tick: 100,
        hasZones: true,
        cityBuildings: [{ id: 1 }],
        settings: { rciDemand: true },
      };
      const app = {
        renderer: { overlay: { dayNight: true } },
        simPool: { getStats: () => ({ mode: 'workers', workerCount: 2 }) },
        game: {
          state,
          getTimeOfDay: () => ({ hour: 10, phase: 'day' }),
          getWeatherState: () => ({ kind: 'clear' }),
          computeCityHappiness: () => ({ overall: 82, rating: 'Thriving' }),
          getRciDemand: () => ({ R: 55, C: -20, I: 15, residents: 100, jobsC: 40, jobsI: 30, jobsOther: 10 }),
          getResearchSnapshot: () => ({
            points: 30,
            dailyRp: 10,
            activeTechId: 'steel_age',
            unlocked: [],
            techs: [{ id: 'steel_age', name: 'Steel Age', cost: 60 }],
          }),
          getSupplyChainSnapshot: () => ({ shortages: [], stockpile: { steel: 20 }, totalProduced: { vehicles: 5 } }),
        },
        open() {},
      };

      const hud = createCityHud(app, host);
      const happyPill = hud.el.children[1];
      const demandPill = hud.el.children[2];
      const researchPill = hud.el.children[3];

      // Preserves children[1] text contract while adding SVG micro-gauges as children[2]
      expect(happyPill.children[1].textContent).toContain('82%');
      assertValidSvg(happyPill.children[2].innerHTML, 16, 16);
      expect(happyPill.children[2].innerHTML).toContain('ui-svg-radial');

      expect(demandPill.children[1].textContent).toBe('R +55 · C -20 · I +15');
      assertValidSvg(demandPill.children[2].innerHTML, 24, 16);
      expect(demandPill.children[2].innerHTML).toContain('ui-svg-rci');

      expect(researchPill.children[1].textContent).toContain('50%');
      assertValidSvg(researchPill.children[2].innerHTML, 32, 6);
      expect(researchPill.children[2].innerHTML).toContain('ui-svg-gauge');

      // Switch to Nation Mode to verify Power Grid SVG bolt icon + MW ratio gauge (no raw ⚡ emoji)
      state.settings.nationMode = true;
      state.nation = { enabled: true, era: 'stone_age', rp: 15 };
      state.nationPop = { happiness: 68, total: 500 };
      state.nationPower = { generatedMW: 45, demandMW: 60, ratio: 0.75 };
      hud.update();

      const powerPill = findAll(hud.el, (n) => n.classList.contains('city-pill-nation-power'))[0];
      expect(powerPill).toBeDefined();
      assertValidSvg(powerPill.children[0].innerHTML, 14, 14);
      expect(powerPill.children[0].innerHTML).toContain('ui-svg-bolt');
      expect(powerPill.children[1].textContent).toContain('45/60 MW (75%) BROWNOUT');
      expect(powerPill.children[1].textContent).not.toContain('⚡');
      assertValidSvg(powerPill.children[2].innerHTML, 32, 6);
      expect(powerPill.children[2].innerHTML).toContain('ui-svg-gauge');

      hud.destroy();
    });
  });
});

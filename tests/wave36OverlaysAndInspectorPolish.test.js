/**
 * Wave 36 Route Overlays, Catchment/Thermal Rings, Inspector Windows & HUD Polish test suite.
 */
import { describe, test, expect, afterEach } from 'bun:test';
import { readFileSync } from 'node:fs';
import { drawLinkOverlay } from '../js/renderer/layers/linkOverlay.js';
import {
  drawCatchment,
  drawHighlightRing,
  drawOverlays,
  drawUnderlays,
  drawLabel,
  setOverlayHeights,
  resetOverlayCache,
} from '../js/renderer/layers/overlays.js';
import { drawUtilityOverlay } from '../js/renderer/layers/utilityOverlays.js';
import { OVERLAY } from '../js/renderer/palette.js';
import { setReduceMotion } from '../js/renderer/vehicleFx.js';
import { bar, setBar } from '../js/ui/dom.js';
import { WindowManager } from '../js/ui/windowManager.js';
import { openStation } from '../js/ui/windows/station.js';
import { openVehicleDetail } from '../js/ui/windows/vehicleDetail.js';
import { openIndustry } from '../js/ui/windows/industry.js';
import { openTown } from '../js/ui/windows/town.js';
import { MAX_WAITING } from '../js/simulation/constants.js';

function makeRecordingCtx() {
  const ops = [];
  let curDash = [];
  const stack = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    canvas: { width: 800, height: 600 },
    _path: [],
    save() {
      stack.push({
        fillStyle: this.fillStyle,
        strokeStyle: this.strokeStyle,
        lineWidth: this.lineWidth,
        globalAlpha: this.globalAlpha,
        dash: curDash.slice(),
      });
      ops.push({ op: 'save' });
    },
    restore() {
      const s = stack.pop();
      if (s) {
        this.fillStyle = s.fillStyle;
        this.strokeStyle = s.strokeStyle;
        this.lineWidth = s.lineWidth;
        this.globalAlpha = s.globalAlpha;
        curDash = s.dash;
      }
      ops.push({ op: 'restore' });
    },
    setLineDash(d) {
      curDash = Array.isArray(d) ? d.slice() : [];
      ops.push({ op: 'setLineDash', dash: curDash.slice() });
    },
    getLineDash() { return curDash.slice(); },
    beginPath() { this._path = []; ops.push({ op: 'beginPath' }); },
    moveTo(x, y) { this._path.push(['M', x, y]); ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { this._path.push(['L', x, y]); ops.push({ op: 'lineTo', x, y }); },
    closePath() { this._path.push(['Z']); ops.push({ op: 'closePath' }); },
    rect(x, y, w, h) { this._path.push(['R', x, y, w, h]); ops.push({ op: 'rect', x, y, w, h }); },
    roundRect(x, y, w, h, r) { this._path.push(['RR', x, y, w, h, r]); ops.push({ op: 'roundRect', x, y, w, h, r }); },
    arc(x, y, r, s, e) { this._path.push(['A', x, y, r]); ops.push({ op: 'arc', x, y, r, s, e }); },
    ellipse(x, y, rx, ry) { ops.push({ op: 'ellipse', x, y, rx, ry }); },
    fill() {
      ops.push({
        op: 'fill',
        fillStyle: this.fillStyle,
        globalAlpha: this.globalAlpha,
        path: this._path.slice(),
      });
    },
    stroke() {
      ops.push({
        op: 'stroke',
        strokeStyle: this.strokeStyle,
        lineWidth: this.lineWidth,
        globalAlpha: this.globalAlpha,
        shadowColor: this.shadowColor,
        shadowBlur: this.shadowBlur,
        dash: curDash.slice(),
        path: this._path.slice(),
      });
    },
    fillRect(x, y, w, h) {
      ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this.fillStyle });
    },
    fillText(text, x, y) {
      ops.push({ op: 'fillText', text, x, y, fillStyle: this.fillStyle, font: this.font });
    },
    setTransform() {},
    clearRect() {},
    strokeRect() {},
    createLinearGradient() { return { addColorStop() {} }; },
    measureText(str) { return { width: String(str).length * 7 }; },
    getTransform() { return { a: 1, d: 1 }; },
  };
  return { ctx, ops };
}

function installMockDom() {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    Node: globalThis.Node,
    getComputedStyle: globalThis.getComputedStyle,
  };

  class MockElement {
    constructor(tag = 'div') {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      const props = new Map();
      this.style = {
        setProperty(k, v) { props.set(k, String(v)); },
        getPropertyValue(k) { return props.get(k) || ''; },
        _props: props,
      };
      this.dataset = {};
      this.attrs = {};
      this._classes = new Set();
      this._text = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.type = '';
      this.title = '';
      this.isConnected = false;
      this.clientWidth = 800;
      this.clientHeight = 600;
      this.offsetWidth = 300;
      this.offsetHeight = 200;
      this._listeners = new Map();
      this.classList = {
        add: (...cs) => cs.forEach((c) => { if (c) this._classes.add(c); }),
        remove: (...cs) => cs.forEach((c) => this._classes.delete(c)),
        contains: (c) => this._classes.has(c),
        toggle: (c, force) => {
          if (force === undefined) {
            if (this._classes.has(c)) { this._classes.delete(c); return false; }
            this._classes.add(c); return true;
          }
          if (force) this._classes.add(c); else this._classes.delete(c);
          return !!force;
        },
      };
    }
    get className() { return [...this._classes].join(' '); }
    set className(v) { this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent || '').join('');
    }
    set textContent(v) {
      this._text = String(v ?? '');
      for (const c of this.children) c.parentNode = null;
      this.children = [];
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) { this._innerHTML = String(v ?? ''); }
    get firstChild() { return this.children[0] || null; }
    get lastChild() { return this.children[this.children.length - 1] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get previousElementSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.children.indexOf(this);
      return i > 0 ? this.parentNode.children[i - 1] : null;
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.children.indexOf(this);
      return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
    }
    appendChild(child) {
      if (!child) return child;
      if (typeof child === 'string') {
        const t = new MockElement('#text');
        t._text = child;
        child = t;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      child.isConnected = this.isConnected;
      return child;
    }
    append(...nodes) { for (const n of nodes) this.appendChild(n); }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode) child.parentNode.removeChild(child);
      const idx = this.children.indexOf(ref);
      child.parentNode = this;
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) { this.children.splice(idx, 1); child.parentNode = null; }
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    contains(node) {
      if (node === this) return true;
      for (const c of this.children) if (c.contains && c.contains(node)) return true;
      return false;
    }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
    focus() { mockDoc.activeElement = this; }
    getBoundingClientRect() { return { left: 0, right: 320, top: 0, bottom: 200, width: 320, height: 200 }; }
    querySelectorAll(sel) {
      const out = [];
      const direct = sel.startsWith(':scope > ');
      const clean = direct ? sel.slice(':scope > '.length) : sel;
      const matches = (c) => (clean.startsWith('.') ? c._classes.has(clean.slice(1)) : c.tagName === clean.toUpperCase());
      const walk = (node) => {
        for (const c of node.children) {
          if (matches(c)) out.push(c);
          if (!direct) walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getContext() { return makeRecordingCtx().ctx; }
  }

  const body = new MockElement('body');
  body.isConnected = true;
  const mockDoc = {
    body,
    documentElement: new MockElement('html'),
    activeElement: body,
    createElement: (tag) => new MockElement(tag),
    createTextNode: (t) => { const n = new MockElement('#text'); n._text = String(t); return n; },
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => body.querySelector(sel),
    getElementById: () => null,
  };
  const mockWin = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
  };

  globalThis.document = mockDoc;
  globalThis.window = mockWin;
  globalThis.Node = MockElement;
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });

  return {
    doc: mockDoc,
    restore() {
      globalThis.document = saved.document;
      globalThis.window = saved.window;
      globalThis.Node = saved.Node;
      globalThis.getComputedStyle = saved.getComputedStyle;
    },
  };
}

afterEach(() => {
  setReduceMotion(false);
  setOverlayHeights(null);
  resetOverlayCache();
});

describe('Wave 36 — Route Overlays, Catchment/Thermal Rings, Inspector Windows & HUD Polish', () => {
  test('1. linkOverlay draws two-pass outlined ribbons, bidirectional lane separation, V-chevrons, and busy hub halos', () => {
    const { ctx, ops } = makeRecordingCtx();
    const renderer = {
      linkCargos: null,
      tileCenterScreen: (x, y) => ({ x: x * 20, y: y * 20 }),
      game: {
        state: {
          stations: [
            { id: 1, x: 0, y: 0 },
            { id: 2, x: 10, y: 0 },
          ],
          vehicles: [
            {
              cargoId: 'PASS',
              capacity: 180,
              orderIndex: 1,
              load: { amount: 162 }, // 0.90 usage (>= 0.85)
              orders: [{ stationId: 1 }, { stationId: 2 }],
            },
          ],
          settings: {},
        },
      },
    };
    const cam = { zoom: 1, worldToScreen: (x, y) => ({ x, y }) };

    setReduceMotion(false);
    drawLinkOverlay(ctx, renderer, cam);

    const casings = ops.filter((o) => o.op === 'stroke' && o.strokeStyle === 'rgba(15, 13, 11, 0.84)');
    expect(casings.length).toBe(2); // bidirectional 1->2 and 2->1
    // At least one casing has shadowBlur === 7 for usage >= 0.8
    expect(casings.some((c) => c.shadowBlur === 7)).toBe(true);
    // Bidirectional links separate onto opposite y offsets
    const ys = casings.map((c) => c.path[0][2]);
    expect(ys[0]).toBeGreaterThan(0);
    expect(ys[1]).toBeLessThan(0);

    // Directional V-chevrons stroked in warm-ivory #f3ede0
    const chevrons = ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#f3ede0');
    expect(chevrons.length).toBe(2);
    expect(chevrons[0].path.length).toBeGreaterThanOrEqual(3);

    // Warm-ivory #f3ede0 hub nodes (r=4.5) with #1c1a17 casing and #e0a12b busy outer halo
    const hubFills = ops.filter((o) => o.op === 'fill' && o.fillStyle === '#f3ede0');
    expect(hubFills.length).toBe(2);
    expect(hubFills[0].path[0][3]).toBe(4.5);
    const hubStrokes = ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#1c1a17');
    expect(hubStrokes.length).toBe(2);
    const busyHalos = ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#e0a12b');
    expect(busyHalos.length).toBe(2);

    // Reduced motion draws static single midpoint chevron per link
    const rec2 = makeRecordingCtx();
    setReduceMotion(true);
    drawLinkOverlay(rec2.ctx, renderer, cam);
    const rmChevs = rec2.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#f3ede0');
    expect(rmChevs.length).toBe(2);
    // Exactly 1 V-chevron = 3 path commands (M, L, L)
    expect(rmChevs[0].path.length).toBe(3);
  });

  test('2. OVERLAY.catchment opacity is 0.18 and drawCatchment uses dark backing + dashed [7,4] perimeter with reset', () => {
    expect(OVERLAY.catchment).toBe('rgba(56, 189, 248, 0.18)');
    const { ctx, ops } = makeRecordingCtx();
    const map = { width: 4, height: 4, tiles: Array.from({ length: 16 }, () => ({ height: 0 })) };

    drawCatchment(ctx, map, [{ x: 1, y: 1 }, { x: 2, y: 1 }]);

    const strokes = ops.filter((o) => o.op === 'stroke');
    expect(strokes.length).toBe(2);
    expect(strokes[0].strokeStyle).toBe(OVERLAY.catchmentEdgeDark);
    expect(strokes[0].dash).toEqual([]);
    expect(strokes[1].strokeStyle).toBe(OVERLAY.catchmentEdge);
    expect(strokes[1].dash).toEqual([7, 4]);
    // Dash is reset to [] before finishing
    expect(ctx.getLineDash()).toEqual([]);
  });

  test('3. utilityOverlays conforms tile diamonds to heights.tileCorners, dark-backs thermal ring, and styles dispatch pills', () => {
    const { ctx, ops } = makeRecordingCtx();
    let cornerCalls = 0;
    const heights = {
      centerH: () => 1,
      tileCorners: () => { cornerCalls++; return [2, 1, 0, 1]; },
    };
    const state = {
      map: { width: 10, height: 10, tiles: Array.from({ length: 100 }, () => ({ height: 1 })) },
      cityBuildings: [
        { id: 10, buildingId: 'heating_plant', x: 5, y: 5, stage: 3, lastRan: true, heatingRadius: 3 },
      ],
      settings: {},
    };

    const count = drawUtilityOverlay(ctx, state, null, {
      mode: 'heating',
      heights,
      range: { x0: 0, y0: 0, x1: 9, y1: 9 },
      zoom: 1,
    });

    expect(count).toBe(1);
    expect(cornerCalls).toBeGreaterThanOrEqual(1);

    // Thermal ring: solid dark backing before dashed #fb923c stroke
    const darkBacking = ops.find((o) => o.op === 'stroke' && o.strokeStyle === 'rgba(15, 13, 11, 0.80)' && o.dash.length === 0);
    const orangeRing = ops.find((o) => o.op === 'stroke' && o.strokeStyle === '#fb923c' && o.dash[0] === 6 && o.dash[1] === 4);
    expect(darkBacking).toBeDefined();
    expect(orangeRing).toBeDefined();
    expect(ops.indexOf(darkBacking)).toBeLessThan(ops.indexOf(orangeRing));

    // Dispatch pill: JetBrains Mono 700 10px font + 2.5px left status accent bar
    const textOp = ops.find((o) => o.op === 'fillText' && o.text === 'HEAT ON');
    expect(textOp).toBeDefined();
    expect(textOp.font).toBe('700 10px "JetBrains Mono", ui-monospace, monospace');
    const accentBar = ops.find((o) => o.op === 'fillRect' && o.w === 2.5);
    expect(accentBar).toBeDefined();
  });

  test('4. overlays drawHighlightRing renders hover brackets & selection pulse, and drawLabel/pings use warm obsidian', () => {
    const map = { width: 6, height: 6, tiles: Array.from({ length: 36 }, () => ({ height: 0 })) };
    let cornerQueries = 0;
    setOverlayHeights({ tileCorners: () => { cornerQueries++; return [1, 0, 0, 1]; }, surfaceH: () => 0 });

    // Hover ring: warm-ivory fill, dark halo, crisp inner ring, 4 amber #e0a12b corner brackets
    const hoverRec = makeRecordingCtx();
    drawHighlightRing(hoverRec.ctx, map, 2, 2, { mode: 'hover' });
    expect(cornerQueries).toBe(1);
    expect(hoverRec.ops.some((o) => o.op === 'fill' && o.fillStyle === 'rgba(243, 237, 224, 0.22)')).toBe(true);
    const brackets = hoverRec.ops.find((o) => o.op === 'stroke' && o.strokeStyle === '#e0a12b');
    expect(brackets).toBeDefined();
    // 4 corner brackets = 4 * 3 path ops (M, L, L)
    expect(brackets.path.length).toBe(12);

    // Selection ring via drawUnderlays: warm amber fill, dark casing, #f4ca6c ring
    const selRec = makeRecordingCtx();
    setReduceMotion(true);
    drawUnderlays(selRec.ctx, map, { selection: [{ x: 3, y: 3 }] });
    expect(selRec.ops.some((o) => o.op === 'fill' && o.fillStyle.startsWith('rgba(224, 161, 43,'))).toBe(true);
    expect(selRec.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#f4ca6c' && o.lineWidth === 1.8)).toBe(true);

    // drawLabel: Railhead warm obsidian fill, 1px top highlight, #f3ede0 text
    const lblRec = makeRecordingCtx();
    drawLabel(lblRec.ctx, 100, 100, '$1,200', true, 800, 600);
    expect(lblRec.ops.some((o) => o.op === 'fill' && o.fillStyle === 'rgba(24, 22, 19, 0.94)')).toBe(true);
    expect(lblRec.ops.some((o) => o.op === 'fillRect' && o.h === 1 && o.fillStyle === 'rgba(243, 237, 224, 0.14)')).toBe(true);
    expect(lblRec.ops.some((o) => o.op === 'fillText' && o.fillStyle === '#f3ede0')).toBe(true);

    // drawMapPings via drawOverlays: warm obsidian pill + #f3ede0 text
    const pingRec = makeRecordingCtx();
    drawOverlays(pingRec.ctx, map, {
      mapPings: [{ x: 2, y: 2, sender: 'Dispatch', text: 'Check junction', colour: '#e0a12b', expiresAt: Date.now() + 5000 }],
    });
    expect(pingRec.ops.some((o) => o.op === 'fill' && o.fillStyle === 'rgba(24, 22, 19, 0.94)')).toBe(true);
    expect(pingRec.ops.some((o) => o.op === 'fillText' && o.fillStyle === '#f3ede0')).toBe(true);
  });

  test('5. setBar in dom.js sets --bar-color custom property instead of style.background', () => {
    const env = installMockDom();
    try {
      const b = bar(0.5, '#22c55e');
      const fill = b.firstChild;
      expect(fill.style.width).toBe('50%');
      expect(fill.style.getPropertyValue('--bar-color')).toBe('#22c55e');
      expect(fill.style.background).toBeUndefined();

      setBar(b, 0.8, '#f59e0b');
      expect(fill.style.width).toBe('80%');
      expect(fill.style.getPropertyValue('--bar-color')).toBe('#f59e0b');
      expect(fill.style.background).toBeUndefined();
    } finally {
      env.restore();
    }
  });

  test('6. station.js toggles .is-warn class on .pressure when nearCap is true', () => {
    const env = installMockDom();
    try {
      const wm = new WindowManager(env.doc.body);
      const st = {
        id: 1,
        name: 'Central',
        x: 2,
        y: 2,
        kinds: { rail: true },
        tiles: [{ x: 2, y: 2, kind: 'rail' }],
        cargo: {
          COAL: [{ amount: Math.ceil(MAX_WAITING * 0.9), xfer: false }],
          PASS: [{ amount: 10, xfer: false }],
        },
        rating: { COAL: 80, PASS: 50 },
        accepts: { PASS: true },
      };
      const app = {
        wm,
        selectedStationId: null,
        selectStation(sid) { this.selectedStationId = sid; },
        findStation: () => st,
        findDepot: () => null,
        game: {
          state: {
            map: { width: 8, height: 8, tiles: Array.from({ length: 64 }, () => ({})) },
            stations: [st],
            vehicles: [],
            settings: {},
          },
        },
      };

      const win = openStation(app, 1);
      const pressures = win.body.querySelectorAll('.pressure');
      expect(pressures.length).toBe(2);
      expect(pressures[0].classList.contains('is-warn')).toBe(true);
      expect(pressures[1].classList.contains('is-warn')).toBe(false);
      wm.destroy();
    } finally {
      env.restore();
    }
  });

  test('7. vehicleDetail.js mounts .ui-meter-strip below banner, thresholds reliability, and applies .pos/.neg on profit', () => {
    const env = installMockDom();
    try {
      const wm = new WindowManager(env.doc.body);
      const veh = {
        id: 7,
        name: 'Express #1',
        kind: 'train',
        modelId: 'steam_1',
        cargoId: 'PASS',
        capacity: 100,
        load: { amount: 60 },
        reliability: 0.35, // < 45% -> #ef4444
        speed: 1,
        maxSpeed: 2,
        wagons: 2,
        state: 'running',
        age: 400,
        profitThisYear: 12500,
        profitLastYear: -3200,
        value: 50000,
        orders: [],
      };
      const app = {
        wm,
        followId: null,
        renderer: { overlay: { selectedVehicleId: null } },
        findVehicle: () => veh,
        findStation: () => null,
        game: {
          state: {
            date: { year: 1960, month: 1, day: 1 },
            company: { name: 'Rail Co', money: 100000 },
            depots: [],
            stations: [],
            vehicles: [veh],
            groups: [],
            settings: {},
          },
        },
      };

      const win = openVehicleDetail(app, 7);
      const children = win.body.children;
      expect(children[0].classList.contains('ui-veh-banner')).toBe(true);
      expect(children[1].classList.contains('ui-meter-strip')).toBe(true);

      const meters = children[1].querySelectorAll('.ui-meter');
      expect(meters.length).toBe(3); // Load, Reliability, Fuel (hidden when fuel off)
      expect(meters[2].hidden).toBe(true);

      // Reliability < 45% uses #ef4444 via --bar-color
      const relFill = meters[1].querySelector('.bar-fill');
      expect(relFill.style.getPropertyValue('--bar-color')).toBe('#ef4444');

      // Profit this year (+12500 -> .pos) and Profit last year (-3200 -> .neg)
      const kvValues = win.body.querySelectorAll('.kv-value');
      expect(kvValues.some((c) => c.classList.contains('pos'))).toBe(true);
      expect(kvValues.some((c) => c.classList.contains('neg'))).toBe(true);

      // No orphaned top-level .bar appended directly to win.body
      expect(children.some((c) => c.classList.contains('bar'))).toBe(false);
      wm.destroy();
    } finally {
      env.restore();
    }
  });

  test('8. industry.js renders cargo-row meter + .pct and town.js applies tone classes on Happiness & Services', () => {
    const env = installMockDom();
    try {
      const wm = new WindowManager(env.doc.body);
      const ind = {
        id: 3,
        name: 'North Mine',
        typeId: 'coal_mine',
        x: 4,
        y: 4,
        w: 2,
        h: 2,
        producedLastMonth: { COAL: 100 },
        transportedLastMonth: { COAL: 75 },
        stock: {},
        hist: [],
      };
      const indWin = openIndustry({
        wm,
        findIndustry: () => ind,
        game: { state: { editor: false, settings: {} } },
      }, 3);
      const prodRow = indWin.body.querySelector('.cargo-row');
      expect(prodRow).not.toBeNull();
      expect(prodRow.querySelector('.bar')).not.toBeNull();
      expect(prodRow.querySelector('.pct')?.textContent).toBe('75%');

      const town = {
        id: 1,
        name: 'Oakville',
        x: 5,
        y: 5,
        population: 800,
        houses: [{}, {}],
        passengersLastMonth: 40,
        passengersTransported: 30,
        goodsDelivered: 10,
        happiness: 82,
        hist: [700, 800],
      };
      const townWin = openTown({
        wm,
        findTown: () => town,
        game: {
          state: {
            date: { year: 1965, month: 5 },
            map: { width: 12, height: 12, tiles: Array.from({ length: 144 }, () => ({ height: 1 })) },
            towns: [town],
            cityBuildings: [],
            settings: { happinessGrowth: true, publicServices: true },
          },
        },
      }, 1);
      const kvValues = townWin.body.querySelectorAll('.kv-value');
      const happyCell = kvValues.find((c) => c.textContent === '82%');
      expect(happyCell).toBeDefined();
      expect(happyCell.classList.contains('st-good')).toBe(true);
      wm.destroy();
    } finally {
      env.restore();
    }
  });

  test('9. CSS invariants: left-docked .qs-guide, .cargo-row sub-card grid, machined .cargo-chip, statusbar & .toast::before', () => {
    const windowsCss = readFileSync('css/windows.css', 'utf8');
    const quickstartCss = readFileSync('css/quickstart.css', 'utf8');
    const hudCss = readFileSync('css/hud.css', 'utf8');
    const mainCss = readFileSync('css/main.css', 'utf8');

    expect(quickstartCss).toMatch(/\.qs-guide\s*\{[^}]*left:\s*14px;\s*right:\s*auto;/s);
    expect(windowsCss).toMatch(/\.cargo-row:has\(\.bar\)\s*\{[^}]*grid-template-columns:\s*minmax\(96px,\s*1fr\)\s+48px\s+66px\s+36px;[^}]*row-gap:\s*3px;/s);
    expect(windowsCss).toMatch(/\.cargo-row \.pressure\s*\{[^}]*grid-column:\s*1\s*\/\s*-1;[^}]*justify-self:\s*end;/s);
    expect(windowsCss).toContain('.cargo-row .pressure.is-warn');
    expect(windowsCss).toMatch(/\.cargo-chip\s*\{[^}]*border-radius:\s*999px;[^}]*background:\s*var\(--surface-well\);/s);
    expect(windowsCss).toContain('var(--bar-color');
    expect(windowsCss).toContain('.ui-meter-strip');

    expect(hudCss).toMatch(/#statusbar\s*\{[^}]*border-top:\s*1px solid rgba\(224,\s*161,\s*43,\s*0\.28\);/s);
    expect(hudCss).toMatch(/\.sb-news\s*\{[^}]*background:\s*var\(--surface-well/s);
    expect(mainCss).toContain('.toast::before');
    expect(mainCss).toContain('html.hc .toast::before');
    expect(mainCss).toContain('@media (prefers-reduced-motion: reduce)');
  });
});

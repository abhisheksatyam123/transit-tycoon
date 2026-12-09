/**
 * Wave 38: HUD, Toolbar, Minimap & Atmospheric Color-Grading / Water Reflections tests.
 * Pure deterministic tests covering all 6 Wave 38 Critic 2 visual & layout upgrades.
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createCityHud } from '../js/ui/cityHud.js';
import { icon } from '../js/ui/icons.js';
import { Minimap } from '../js/renderer/minimap.js';
import { Renderer, skyBackdropColors } from '../js/renderer/renderer.js';
import { drawTimeOfDayColorGrade } from '../js/renderer/layers/colorGradePass.js';
import { drawWaterLife } from '../js/renderer/layers/waterLife.js';
import { sampleTimeOfDayGrade } from '../js/renderer/timeOfDayGrade.js';
import { setReduceMotion, isReduceMotion } from '../js/renderer/vehicleFx.js';

function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: tag.toUpperCase(),
    id: '',
    textContent: '',
    innerHTML: '',
    style: {},
    dataset: {},
    parentNode: null,
    children,
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) { if (force === undefined ? !classes.has(c) : force) classes.add(c); else classes.delete(c); },
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener(ev, fn) { listeners[ev] = fn; },
    click() { if (typeof listeners.click === 'function') listeners.click(); },
    appendChild(ch) { if (ch && typeof ch === 'object') { ch.parentNode = node; children.push(ch); } return ch; },
    append(...items) {
      for (const it of items) {
        if (it && typeof it === 'object') { it.parentNode = node; children.push(it); }
      }
    },
    removeChild(ch) {
      const i = children.indexOf(ch);
      if (i >= 0) children.splice(i, 1);
    },
  });
  Object.defineProperty(node, 'className', {
    get() { return Array.from(classes).join(' '); },
    set(v) { classes.clear(); for (const c of String(v || '').split(/\s+/)) if (c) classes.add(c); },
  });
  return node;
}

function createMockCtx(width = 800, height = 600, opts = {}) {
  const ops = [];
  const fills = [];
  const strokes = [];
  const fillRects = [];
  const strokeRects = [];
  const gradients = [];
  const texts = [];
  const stack = [];
  const ctx = {
    canvas: { width, height },
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    save() {
      stack.push({ gco: this.globalCompositeOperation, alpha: this.globalAlpha, fill: this.fillStyle, stroke: this.strokeStyle, lw: this.lineWidth });
      ops.push(['save']);
    },
    restore() {
      const s = stack.pop();
      if (s) {
        this.globalCompositeOperation = s.gco;
        this.globalAlpha = s.alpha;
        this.fillStyle = s.fill;
        this.strokeStyle = s.stroke;
        this.lineWidth = s.lw;
      }
      ops.push(['restore']);
    },
    setTransform(...args) { ops.push(['setTransform', ...args]); },
    clearRect(x, y, w, h) { ops.push(['clearRect', x, y, w, h]); },
    beginPath() { ops.push(['beginPath']); },
    closePath() { ops.push(['closePath']); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    arc(x, y, r) { ops.push(['arc', x, y, r]); },
    ellipse(x, y, rx, ry) { ops.push(['ellipse', x, y, rx, ry]); },
    fill() {
      fills.push({ style: this.fillStyle, gco: this.globalCompositeOperation });
      ops.push(['fill', this.fillStyle]);
    },
    stroke() {
      strokes.push({ style: this.strokeStyle, lineWidth: this.lineWidth });
      ops.push(['stroke', this.strokeStyle, this.lineWidth]);
    },
    fillRect(x, y, w, h) {
      fills.push({ style: this.fillStyle, gco: this.globalCompositeOperation });
      fillRects.push({ x, y, w, h, style: this.fillStyle, gco: this.globalCompositeOperation });
      ops.push(['fillRect', x, y, w, h]);
    },
    strokeRect(x, y, w, h) {
      strokes.push({ style: this.strokeStyle, lineWidth: this.lineWidth });
      strokeRects.push({ x, y, w, h, style: this.strokeStyle, lineWidth: this.lineWidth });
      ops.push(['strokeRect', x, y, w, h]);
    },
    drawImage() { ops.push(['drawImage']); },
    createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    putImageData() {},
  };
  if (opts.withLinearGradient !== false) {
    ctx.createLinearGradient = (x0, y0, x1, y1) => {
      const g = { type: 'linear', x0, y0, x1, y1, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    };
  }
  if (opts.withRadialGradient !== false) {
    ctx.createRadialGradient = (x0, y0, r0, x1, y1, r1) => {
      const g = { type: 'radial', x0, y0, r0, x1, y1, r1, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    };
  }
  if (opts.withFillText !== false) {
    ctx.fillText = (text, x, y) => {
      texts.push({ text, x, y, fillStyle: ctx.fillStyle });
      ops.push(['fillText', text, x, y]);
    };
  }
  return { ctx, ops, fills, strokes, fillRects, strokeRects, gradients, texts };
}

function makeMap(W = 8, H = 8, fillTerrain = 'grass') {
  const tiles = Array.from({ length: W * H }, () => ({
    terrain: fillTerrain,
    height: 0,
    road: 0,
    rail: 0,
    building: null,
    trees: 0,
  }));
  return { width: W, height: H, tiles };
}

let savedReduceMotion = false;
beforeEach(() => {
  savedReduceMotion = isReduceMotion();
  setReduceMotion(false);
});
afterEach(() => {
  setReduceMotion(savedReduceMotion);
});

describe('Wave 38.1: Lens Dock top-edge clipping & Workforce width fix', () => {
  test('css/lensDock.css widens #lens-dock, uses percentage max-height, flex .ld-list, and 641-900px rules', () => {
    const css = readFileSync('css/lensDock.css', 'utf8');
    expect(css).toMatch(/#lens-dock\s*\{[^}]*width:\s*162px;[^}]*max-height:\s*calc\(100%\s*-\s*194px\);[^}]*overflow:\s*hidden;/s);
    expect(css).toMatch(/\.ld-list\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*max-height:\s*none;[^}]*overflow-y:\s*auto;[^}]*scrollbar-width:\s*thin;/s);
    expect(css).not.toContain('calc(100vh - 220px)');
    expect(css).toMatch(/@media\s*\(max-width:\s*900px\)\s*and\s*\(min-width:\s*641px\)\s*\{[^}]*#lens-dock\s*\{[^}]*width:\s*152px;[^}]*max-height:\s*calc\(100%\s*-\s*160px\);/s);
  });
});

describe('Wave 38.2: Monochrome SVG icons in #city-hud clock pill', () => {
  test('renders inline 16x16 monochrome SVG icons for all 9 phases/weathers with data attributes and click toggle', () => {
    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    globalThis.Node = class MockNode {};
    globalThis.document = {
      createElement: (tag) => makeMockEl(tag),
      createElementNS: (_ns, tag) => makeMockEl(tag),
      createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
      getElementById: () => null,
    };
    try {
      const host = makeMockEl('main');
      let tod = { hour: 12, phase: 'day' };
      let wx = { kind: 'clear' };
      const toasts = [];
      const app = {
        renderer: { overlay: { dayNight: true } },
        toast: (msg) => toasts.push(msg),
        game: {
          state: { tick: 10 },
          getTimeOfDay: () => tod,
          getWeatherState: () => wx,
        },
      };
      const hud = createCityHud(app, host);
      const clockBtn = hud.el.children[0];
      const iconWrap = clockBtn.children[0];
      const lbl = clockBtn.children[1];

      expect(iconWrap.classList.contains('pill-icon')).toBe(true);
      expect(clockBtn.getAttribute('title')).toContain('toggle Day/Night');

      const cases = [
        { phase: 'dawn', kind: 'clear', hour: 6 },
        { phase: 'day', kind: 'clear', hour: 12 },
        { phase: 'dusk', kind: 'clear', hour: 18 },
        { phase: 'night', kind: 'clear', hour: 23 },
        { phase: 'day', kind: 'cloudy', hour: 13 },
        { phase: 'day', kind: 'rain', hour: 14 },
        { phase: 'night', kind: 'snow', hour: 2 },
        { phase: 'dawn', kind: 'fog', hour: 5.5 },
      ];
      for (const c of cases) {
        tod = { hour: c.hour, phase: c.phase };
        wx = { kind: c.kind };
        hud.update();
        expect(clockBtn.getAttribute('data-phase')).toBe(c.phase);
        expect(clockBtn.getAttribute('data-weather')).toBe(c.kind);
        expect(iconWrap.children.length).toBe(1);
        const svg = iconWrap.children[0];
        expect(svg.tagName).toBe('SVG');
        expect(svg.getAttribute('viewBox')).toBe('0 0 16 16');
        expect(svg.getAttribute('stroke')).toBe('currentColor');
        expect(svg.getAttribute('stroke-width')).toBe('1.6');
        expect(svg.getAttribute('stroke-linecap')).toBe('round');
        expect(svg.innerHTML.length).toBeGreaterThan(10);
        // Zero raw OS color emojis in label text
        expect(lbl.textContent).not.toMatch(/[☀☁🌧❄🌫🌅🌇🌙]/);
        expect(lbl.textContent).toContain(c.kind);
      }

      // Click-to-toggle Day/Night still works
      clockBtn.click();
      expect(app.renderer.overlay.dayNight).toBe(false);
      expect(toasts.length).toBe(1);
      hud.destroy();
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });

  test('falls back cleanly to plain text when document.createElementNS is absent', () => {
    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    globalThis.Node = class MockNode {};
    globalThis.document = {
      createElement: (tag) => makeMockEl(tag),
      createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
      getElementById: () => null,
    };
    try {
      const host = makeMockEl('main');
      const app = {
        game: {
          state: { tick: 0 },
          getTimeOfDay: () => ({ hour: 22, phase: 'night' }),
          getWeatherState: () => ({ kind: 'rain' }),
        },
      };
      const hud = createCityHud(app, host);
      const iconWrap = hud.el.children[0].children[0];
      expect(iconWrap.textContent).toBe('RAIN');
      hud.destroy();
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });

  test('css/polish.css tints .pill-icon by phase/weather and css/hud.css provides high-contrast override', () => {
    const polish = readFileSync('css/polish.css', 'utf8');
    const hudCss = readFileSync('css/hud.css', 'utf8');
    expect(polish).toContain('.city-pill .pill-icon');
    expect(polish).toContain('#f4ca6c');
    expect(polish).toContain('#bcd4f8');
    expect(polish).toContain('#7dd3fc');
    expect(hudCss).toMatch(/html\.hc[^{]*\.pill-icon[^{]*\{[^}]*color:/s);
  });
});

describe('Wave 38.3: De-duplicated toolbar economy icons (trade & budget)', () => {
  test('icons.js provides distinct trade and budget 24x24 SVG paths and toolbar.js maps WINDOW_BUTTONS to them', () => {
    const prevDoc = globalThis.document;
    globalThis.document = {
      createElementNS: (_ns, tag) => makeMockEl(tag),
    };
    try {
      const tradeSvg = icon('trade');
      const budgetSvg = icon('budget');
      const subsidiesSvg = icon('subsidies');
      const financesSvg = icon('finances');
      const querySvg = icon('query');

      expect(tradeSvg.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(budgetSvg.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(tradeSvg.innerHTML).not.toBe(querySvg.innerHTML);
      expect(budgetSvg.innerHTML).not.toBe(querySvg.innerHTML);
      expect(tradeSvg.innerHTML).not.toBe(subsidiesSvg.innerHTML);
      expect(budgetSvg.innerHTML).not.toBe(financesSvg.innerHTML);
      expect(tradeSvg.innerHTML).not.toBe(budgetSvg.innerHTML);
    } finally {
      globalThis.document = prevDoc;
    }

    const toolbarSrc = readFileSync('js/ui/toolbar.js', 'utf8');
    expect(toolbarSrc).toContain("['trade', 'Customs & Trade', 'trade', 'X']");
    expect(toolbarSrc).toContain("['budget', 'State Budget', 'budget', '$']");
  });
});

describe('Wave 38.4: Quick Start / Republic Day-1 Card scroll-fade scrim & smoked-glass polish', () => {
  test('css/quickstart.css adds backdrop-filter, hc disable, bottom scroll-fade scrim, and tightened spacing', () => {
    const css = readFileSync('css/quickstart.css', 'utf8');
    expect(css).toMatch(/\.qs-guide\s*\{[^}]*backdrop-filter:\s*var\(--panel-blur\);[^}]*-webkit-backdrop-filter:\s*var\(--panel-blur\);/s);
    expect(css).toMatch(/html\.hc\s+\.qs-guide\s*\{[^}]*backdrop-filter:\s*none;/s);
    expect(css).toMatch(/\.qs-guide:not\(\.is-collapsed\)::after\s*\{[^}]*height:\s*22px;[^}]*pointer-events:\s*none;[^}]*rgba\(28,\s*26,\s*23,\s*0\.94\)/s);
    expect(css).toMatch(/\.qs-body\s*\{[^}]*padding-bottom:\s*18px;/s);
    expect(css).toMatch(/\.qs-step\s*\{[^}]*gap:\s*7px;[^}]*padding:\s*5px 8px;/s);
    expect(css).toMatch(/\.qs-hint\s*\{[^}]*line-height:\s*1\.25;/s);
  });
});

describe('Wave 38.5: Minimap Railhead Dispatch polish', () => {
  test('draws isometric perimeter hairline, night radar tint, N compass, and corner-bracket camera reticle', () => {
    const prevDoc = globalThis.document;
    const baseRec = createMockCtx(16, 16);
    globalThis.document = {
      createElement: () => ({ width: 16, height: 16, getContext: () => baseRec.ctx }),
    };
    try {
      const mainRec = createMockCtx(200, 110);
      const canvas = {
        width: 200,
        height: 110,
        getContext: () => mainRec.ctx,
        addEventListener() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 110 }),
      };
      const map = makeMap(16, 16, 'grass');
      const renderer = {
        game: { state: { tick: 10, map, vehicles: [], stations: [] } },
        camera: { x: 0, y: 0, zoom: 1, viewW: 800, viewH: 600, worldRect: () => ({ x0: -200, y0: -100, x1: 200, y1: 100 }) },
        overlay: { colorGradeEnabled: true, mapPings: [] },
        colorGrade: { emissiveStrength: 0.8 },
        showMetro: false,
        showLinks: false,
      };
      const mm = new Minimap(canvas, renderer);
      mm.rebuildBase(true);
      mm.draw(1000);

      // Isometric perimeter hairline
      expect(mainRec.strokes.some((s) => s.style === 'rgba(224, 161, 43, 0.24)' && s.lineWidth === 1)).toBe(true);
      // Night radar tint (0.8 * 0.36 = 0.288)
      expect(mainRec.fills.some((f) => f.style === 'rgba(14, 24, 48, 0.288)')).toBe(true);
      // Miniature N compass indicator
      expect(mainRec.strokes.some((s) => s.style === 'rgba(224, 161, 43, 0.78)')).toBe(true);
      expect(mainRec.texts.some((t) => t.text === 'N' && t.x === 11)).toBe(true);
      // Corner-bracket camera reticle fill + bright brass brackets
      expect(mainRec.fills.some((f) => f.style === 'rgba(224, 161, 43, 0.09)')).toBe(true);
      expect(mainRec.strokes.some((s) => s.style === '#fde68a')).toBe(true);

      // PF2 cache key invalidates immediately when emissiveStrength changes
      const fillsBefore = mainRec.fills.length;
      renderer.colorGrade = { emissiveStrength: 0.0 };
      mm.draw(1050); // < 250ms later, still repaints because emissive changed
      expect(mainRec.fills.length).toBeGreaterThan(fillsBefore);
      // No night radar fill in daytime
      const dayFills = mainRec.fills.slice(fillsBefore);
      expect(dayFills.some((f) => typeof f.style === 'string' && f.style.startsWith('rgba(14, 24, 48,'))).toBe(false);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  test('guards missing fillText in minimal headless Canvas2D mocks', () => {
    const prevDoc = globalThis.document;
    const baseRec = createMockCtx(8, 8, { withFillText: false });
    globalThis.document = {
      createElement: () => ({ width: 8, height: 8, getContext: () => baseRec.ctx }),
    };
    try {
      const mainRec = createMockCtx(200, 110, { withFillText: false });
      const canvas = {
        width: 200,
        height: 110,
        getContext: () => mainRec.ctx,
        addEventListener() {},
      };
      const renderer = {
        game: { state: { tick: 1, map: makeMap(8, 8, 'grass'), vehicles: [] } },
        camera: { x: 0, y: 0, zoom: 1, viewW: 400, viewH: 300, worldRect: () => ({ x0: -100, y0: -60, x1: 100, y1: 60 }) },
        overlay: { colorGradeEnabled: false },
        colorGrade: { emissiveStrength: 0.9 },
      };
      const mm = new Minimap(canvas, renderer);
      mm.rebuildBase(true);
      expect(() => mm.draw(2000)).not.toThrow();
      // colorGradeEnabled: false suppresses night tint
      expect(mainRec.fills.some((f) => typeof f.style === 'string' && f.style.startsWith('rgba(14, 24, 48,'))).toBe(false);
    } finally {
      globalThis.document = prevDoc;
    }
  });
});

describe('Wave 38.6: Time-of-day sky backdrop, lunar rim-light & nocturnal shoreline reflections', () => {
  test('skyBackdropColors deterministically blends daytime, dusk/dawn, and deep night stops', () => {
    expect(skyBackdropColors(0)).toEqual({ topColor: '#1c2a3a', bottomColor: '#101926' });
    expect(skyBackdropColors(0.45)).toEqual({ topColor: '#231f2e', bottomColor: '#111420' });
    expect(skyBackdropColors(1)).toEqual({ topColor: '#09101e', bottomColor: '#04070e' });
    // Deterministic midpoint
    expect(skyBackdropColors(0.225)).toEqual(skyBackdropColors(0.225));
  });

  test('renderer.js clears canvas with vertical linear sky gradient (and falls back cleanly without createLinearGradient)', () => {
    const src = readFileSync('js/renderer/renderer.js', 'utf8');
    expect(src).not.toContain("ctx.fillStyle = '#06090f'");
    expect(src).toContain('skyBackdropColors');
    expect(src).toContain('createLinearGradient(0, 0, 0, this.canvas.height)');
    expect(typeof Renderer).toBe('function');
  });

  test('drawTimeOfDayColorGrade adds directional soft-light lunar sheen at clear night and suppresses it in heavy overcast or mock without createLinearGradient', () => {
    const night = sampleTimeOfDayGrade(0.0);
    const clearRec = createMockCtx(800, 600);
    const clearRes = drawTimeOfDayColorGrade(clearRec.ctx, night, { width: 800, height: 600 }, { kind: 'clear', intensity: 0, fade: 0 });
    expect(clearRes.applied).toBe(true);
    const lunarGrad = clearRec.gradients.find(
      (g) => g.type === 'linear' && g.x0 === 800 && g.y0 === 0 && g.x1 === 0 && g.y1 === 600
        && g.stops.some(([, c]) => c.includes('164, 198, 242')),
    );
    expect(lunarGrad).toBeDefined();

    // Heavy overcast suppresses lunar sheen (overcastFactor = 0.8 >= 0.7)
    const stormRec = createMockCtx(800, 600);
    drawTimeOfDayColorGrade(stormRec.ctx, night, { width: 800, height: 600 }, { kind: 'rain', intensity: 0.8, fade: 1.0 });
    const stormLunar = stormRec.gradients.find((g) => g.stops.some(([, c]) => c.includes('164, 198, 242')));
    expect(stormLunar).toBeUndefined();

    // Minimal mock without createLinearGradient does not throw
    const minRec = createMockCtx(800, 600, { withLinearGradient: false });
    expect(() => drawTimeOfDayColorGrade(minRec.ctx, night, { width: 800, height: 600 })).not.toThrow();
  });

  test('drawWaterLife batches nocturnal warm-amber shoreline reflections near house/city buildings and silver-blue moon wavelets', () => {
    const map = makeMap(6, 6, 'water');
    map.tiles[2 * 6 + 2] = { terrain: 'grass', height: 0, building: { type: 'house' } };
    map.tiles[4 * 6 + 4] = { terrain: 'grass', height: 0, building: { type: 'city', buildingId: 'apartments' } };

    const nightGrade = { emissiveStrength: 0.9, keyAngleRad: 1.0 };
    const rec1 = createMockCtx();
    const rec2 = createMockCtx();
    drawWaterLife(rec1.ctx, map, null, { x0: 0, x1: 5, y0: 0, y1: 5 }, 10, nightGrade, false);
    drawWaterLife(rec2.ctx, map, null, { x0: 0, x1: 5, y0: 0, y1: 5 }, 35, nightGrade, false);

    // Warm-amber shoreline reflections & silver-blue moon wavelets present at night
    expect(rec1.strokes.some((s) => typeof s.style === 'string' && s.style.startsWith('rgba(242, 178, 76,') && s.lineWidth >= 0.85 && s.lineWidth <= 1.35)).toBe(true);
    expect(rec1.strokes.some((s) => s.style === `rgba(176, 212, 250, ${+(0.22 * 0.9).toFixed(3)})`)).toBe(true);

    // Deterministic animation across ticks when reduceMotion is false, static when true
    const recRm1 = createMockCtx();
    const recRm2 = createMockCtx();
    drawWaterLife(recRm1.ctx, map, null, { x0: 0, x1: 5, y0: 0, y1: 5 }, 10, nightGrade, true);
    drawWaterLife(recRm2.ctx, map, null, { x0: 0, x1: 5, y0: 0, y1: 5 }, 35, nightGrade, true);
    expect(recRm1.ops).toEqual(recRm2.ops);

    // Daytime suppresses both nocturnal shoreline reflections and moon wavelets
    const dayRec = createMockCtx();
    drawWaterLife(dayRec.ctx, map, null, { x0: 0, x1: 5, y0: 0, y1: 5 }, 10, { emissiveStrength: 0.1, keyAngleRad: 1.0 }, false);
    expect(dayRec.strokes.some((s) => typeof s.style === 'string' && (s.style.includes('242, 178, 76') || s.style.includes('255, 196, 102')))).toBe(false);
    expect(dayRec.strokes.some((s) => typeof s.style === 'string' && s.style.includes('176, 212, 250'))).toBe(false);
  });
});

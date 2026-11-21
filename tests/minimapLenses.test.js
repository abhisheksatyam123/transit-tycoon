/**
 * Tests for Interactive Minimap Lenses & Alert Pins (js/ui/minimapLenses.js).
 */
import { describe, test, expect } from 'bun:test';
import {
  MINIMAP_LENSES,
  MINIMAP_LENS_LABELS,
  collectMinimapAlerts,
  hitTestMinimapAlert,
  drawMinimapLensOverlay,
  mountMinimapLensBar,
} from '../js/ui/minimapLenses.js';

function makeMockState() {
  const W = 10;
  const H = 10;
  const tiles = Array.from({ length: W * H }, () => ({}));

  // Metro tunnel tiles on line 0 (#dc2626) and line 1 (#2563eb)
  tiles[1 * W + 2] = { tunnel: true, rail: 3, metroColor: 0 };
  tiles[1 * W + 3] = { tunnel: true, rail: 3, metroColor: 1 };

  // Road tiles with varying traffic loads + highway
  const load = new Float32Array(W * H);
  tiles[3 * W + 4] = { road: true };
  load[3 * W + 4] = 0.20; // below 0.25 heat threshold
  tiles[3 * W + 5] = { road: true };
  load[3 * W + 5] = 0.40; // moderate heat, below 0.65 jam threshold
  tiles[3 * W + 6] = { road: true, avenue: 2 };
  load[3 * W + 6] = 0.78; // congested jam + high-noise arterial
  tiles[4 * W + 6] = { road: true, highway: true };
  load[4 * W + 6] = 0.92; // highest jam + highway

  // Non-road tile with high load should NOT produce a jam pin
  tiles[4 * W + 7] = {};
  load[4 * W + 7] = 0.99;

  // Zoned tiles (R, C, I)
  tiles[6 * W + 1] = { zone: 'R' };
  tiles[6 * W + 2] = { zone: 'C' };
  tiles[6 * W + 3] = { zone: 'I', building: { type: 'industry' } };

  // Factory building origin for shortage alert
  tiles[7 * W + 8] = { building: { type: 'industry' } };

  return {
    tick: 48,
    map: { width: W, height: H, tiles },
    metro: {
      lines: [
        { name: 'Red Line', color: '#dc2626' },
        { name: 'Blue Line', color: '#2563eb' },
      ],
    },
    traffic: { load },
    cityBuildings: [
      { id: 101, buildingId: 'steel_mill', category: 'industrial', originX: 8, originY: 7, stage: 3 },
      { id: 102, buildingId: 'auto_plant', category: 'industrial', originX: 3, originY: 6, stage: 3 },
    ],
    supplyChain: {
      shortages: [
        { id: 101, buildingId: 'steel_mill', missing: ['iron_ore'], deficits: { iron_ore: 4 } },
      ],
    },
  };
}

function makeMockCtx() {
  const ops = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: ctx.fillStyle }); },
    beginPath() { ops.push({ op: 'beginPath' }); },
    arc(x, y, r, s, e) { ops.push({ op: 'arc', x, y, r, s, e }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }); },
    fill() { ops.push({ op: 'fill', fillStyle: ctx.fillStyle }); },
    ops,
  };
  return ctx;
}

function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    style: {},
    dataset: {},
    parentNode: null,
    children,
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined ? !classes.has(c) : force) classes.add(c);
        else classes.delete(c);
      },
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener(ev, fn) { listeners[ev] = fn; },
    click() { if (listeners.click) listeners.click({ target: node }); },
    appendChild(ch) {
      if (ch && typeof ch === 'object') { ch.parentNode = node; children.push(ch); }
      return ch;
    },
    append(...items) {
      for (const it of items) node.appendChild(it);
    },
    removeChild(ch) {
      const i = children.indexOf(ch);
      if (i >= 0) { children.splice(i, 1); ch.parentNode = null; }
      return ch;
    },
  };
  return node;
}

describe('Interactive Minimap Lenses & Alert Pins', () => {
  test('exports expected lens IDs and labels', () => {
    expect(MINIMAP_LENSES).toEqual(['default', 'metro', 'traffic', 'zones', 'environment']);
    expect(MINIMAP_LENS_LABELS).toEqual({
      default: 'Map',
      metro: 'Metro',
      traffic: 'Traffic',
      zones: 'Zones',
      environment: 'Env',
    });
  });

  test('collectMinimapAlerts extracts deterministic shortage and traffic jam pins', () => {
    const state = makeMockState();
    const alerts = collectMinimapAlerts(state, 12);

    expect(alerts.length).toBe(3);
    // Shortage mapped to steel_mill origin (8, 7) with amber #f59e0b
    expect(alerts[0]).toMatchObject({ x: 8, y: 7, kind: 'shortage', color: '#f59e0b' });
    expect(alerts[0].label).toContain('steel_mill');
    // Top congested road tiles (> 0.65) sorted descending by load, crimson #ef4444
    expect(alerts[1]).toMatchObject({ x: 6, y: 4, kind: 'jam', color: '#ef4444' });
    expect(alerts[2]).toMatchObject({ x: 6, y: 3, kind: 'jam', color: '#ef4444' });

    // Respects maxAlerts cap
    expect(collectMinimapAlerts(state, 2).length).toBe(2);
    expect(collectMinimapAlerts(state, 0).length).toBe(0);
  });

  test('hitTestMinimapAlert detects hits on shortage/jam pins and returns null when far or hidden', () => {
    const state = makeMockState();
    const canvasW = 200;
    const canvasH = 100;

    // Shortage pin at tile (8, 7) -> projected (160, 70)
    const hitShortageDefault = hitTestMinimapAlert(state, 'default', 160, 70, canvasW, canvasH);
    expect(hitShortageDefault).toMatchObject({ x: 8, y: 7, kind: 'shortage', color: '#f59e0b' });

    // Within default 10px radius (offset by 6, 8 => distance 10)
    const hitShortageEdge = hitTestMinimapAlert(state, 'default', 166, 78, canvasW, canvasH, 10);
    expect(hitShortageEdge).toMatchObject({ x: 8, y: 7, kind: 'shortage' });

    // Clicking far away returns null
    expect(hitTestMinimapAlert(state, 'default', 10, 10, canvasW, canvasH)).toBeNull();

    // Jam pins at (6, 4) -> (120, 40) and (6, 3) -> (120, 30) are hidden on 'default' lens
    expect(hitTestMinimapAlert(state, 'default', 120, 40, canvasW, canvasH)).toBeNull();

    // Jam pin IS hittable when lens !== 'default'
    const hitJamTraffic = hitTestMinimapAlert(state, 'traffic', 120, 40, canvasW, canvasH);
    expect(hitJamTraffic).toMatchObject({ x: 6, y: 4, kind: 'jam', color: '#ef4444' });

    // Returns closest pin when two jam pins (120, 40) and (120, 30) are both within radius
    const hitClosest = hitTestMinimapAlert(state, 'traffic', 120, 33, canvasW, canvasH, 10);
    expect(hitClosest).toMatchObject({ x: 6, y: 3, kind: 'jam' });

    // Clicking far away on active lens returns null
    expect(hitTestMinimapAlert(state, 'traffic', 10, 10, canvasW, canvasH)).toBeNull();

    // When no shortages exist on 'default' lens, returns null even on jam coordinates
    const noShortageState = { ...state, supplyChain: { shortages: [] } };
    expect(hitTestMinimapAlert(noShortageState, 'default', 160, 70, canvasW, canvasH)).toBeNull();
    expect(hitTestMinimapAlert(noShortageState, 'default', 120, 40, canvasW, canvasH)).toBeNull();
  });

  test('drawMinimapLensOverlay renders all 5 lenses cleanly on a mock Canvas2D context', () => {
    const state = makeMockState();
    const W = 200;
    const H = 100;

    // 1. default: no tile heat rects, but urgent shortage alert ring IS drawn
    const ctxDefault = makeMockCtx();
    drawMinimapLensOverlay(ctxDefault, state, 'default', W, H, 10);
    expect(ctxDefault.ops.filter((o) => o.op === 'fillRect').length).toBe(0);
    expect(ctxDefault.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#f59e0b').length).toBe(1);
    expect(ctxDefault.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#ef4444').length).toBe(0);

    // 2. metro: draws 2 colored tunnel tiles + all 3 alert rings
    const ctxMetro = makeMockCtx();
    drawMinimapLensOverlay(ctxMetro, state, 'metro', W, H, 10);
    const metroRects = ctxMetro.ops.filter((o) => o.op === 'fillRect');
    expect(metroRects.length).toBe(2);
    expect(metroRects[0].fillStyle).toBe('#dc2626');
    expect(metroRects[0].x).toBeCloseTo((2 / 10) * W, 5);
    expect(metroRects[0].y).toBeCloseTo((1 / 10) * H, 5);
    expect(metroRects[1].fillStyle).toBe('#2563eb');
    expect(ctxMetro.ops.filter((o) => o.op === 'stroke').length).toBe(3);

    // 3. traffic: draws heat pixels for road tiles > 0.25 (3 tiles) + alerts
    const ctxTraffic = makeMockCtx();
    drawMinimapLensOverlay(ctxTraffic, state, 'traffic', W, H, 10);
    expect(ctxTraffic.ops.filter((o) => o.op === 'fillRect').length).toBe(3);
    expect(ctxTraffic.ops.filter((o) => o.op === 'stroke').length).toBe(3);

    // 4. zones: draws emerald/sky/amber pixels for R, C, I (3 tiles) + alerts
    const ctxZones = makeMockCtx();
    drawMinimapLensOverlay(ctxZones, state, 'zones', W, H, 10);
    const zoneRects = ctxZones.ops.filter((o) => o.op === 'fillRect');
    expect(zoneRects.length).toBe(3);
    expect(ctxZones.ops.filter((o) => o.op === 'stroke').length).toBe(3);

    // 5. environment: draws amber/purple heat pixels for highways and factories + alerts
    const ctxEnv = makeMockCtx();
    drawMinimapLensOverlay(ctxEnv, state, 'environment', W, H, 10);
    const envRects = ctxEnv.ops.filter((o) => o.op === 'fillRect');
    expect(envRects.length).toBeGreaterThanOrEqual(4);
    expect(envRects.some((r) => r.fillStyle.includes('168, 85, 247'))).toBe(true);
    expect(envRects.some((r) => r.fillStyle.includes('245, 158, 11'))).toBe(true);
    expect(ctxEnv.ops.filter((o) => o.op === 'stroke').length).toBe(3);
  });

  test('mountMinimapLensBar mounts 5 buttons and switches minimap.lens cleanly', () => {
    const prevDoc = globalThis.document;
    globalThis.document = {
      createElement: (tag) => makeMockEl(tag),
      createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    };
    try {
      const wrap = makeMockEl('div');
      const minimap = { lens: 'default', _key: 'cached' };
      const changes = [];
      const app = { onMinimapLensChange: (id) => changes.push(id) };

      const bar = mountMinimapLensBar(wrap, minimap, app);
      expect(wrap.children.length).toBe(1);
      expect(bar.el.children.length).toBe(5);
      expect(bar.el.children.map((b) => b.textContent)).toEqual(['Map', 'Metro', 'Traffic', 'Zones', 'Env']);
      expect(bar.buttons.default.classList.contains('active')).toBe(true);
      expect(bar.buttons.default.getAttribute('aria-pressed')).toBe('true');

      // Click Metro
      bar.buttons.metro.click();
      expect(minimap.lens).toBe('metro');
      expect(minimap._key).toBeNull();
      expect(bar.getLens()).toBe('metro');
      expect(bar.buttons.metro.classList.contains('active')).toBe(true);
      expect(bar.buttons.default.classList.contains('active')).toBe(false);

      // Click Environment
      bar.buttons.environment.click();
      expect(minimap.lens).toBe('environment');
      expect(changes).toEqual(['metro', 'environment']);

      bar.destroy();
      expect(wrap.children.length).toBe(0);
    } finally {
      globalThis.document = prevDoc;
    }
  });
});

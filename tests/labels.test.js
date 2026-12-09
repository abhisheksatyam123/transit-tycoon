import { test, expect, describe, beforeEach } from 'bun:test';
import { townSignText, signRect, rectInView, rectsOverlap, pointInRect, stationSignsVisible, stationSignStyle, loadLabelPrefs, setLabelPref, resetLabelPrefsCache, LABEL_KEY, STATION_SIGN_MIN_ZOOM, SIGN_GAP } from '../js/renderer/labels.js';
import { labelAt, drawLabels } from '../js/renderer/layers/labels.js';

describe('map name signs (labels)', () => {
  beforeEach(() => { resetLabelPrefsCache(); globalThis.localStorage = undefined; });

  test('town text adds population from zoom 1 only', () => {
    expect(townSignText('Oakford', 1234.4, 0.5)).toBe('Oakford');
    expect(townSignText('Oakford', 1234.4, 1)).toBe('Oakford (1234)');
    expect(townSignText('Oakford', undefined, 2)).toBe('Oakford (0)');
  });

  test('sign sits centred above the anchor with a gap', () => {
    const r = signRect(100, 50, 40, 18);
    expect(r).toEqual({ x: 80, y: 50 - SIGN_GAP - 18, w: 40, h: 18 });
    expect(pointInRect(100, 30, r)).toBe(true);
    expect(pointInRect(10, 30, r)).toBe(false);
  });

  test('culling: boxes fully outside the viewport (with margin) are dropped', () => {
    expect(rectInView({ x: -50, y: 10, w: 40, h: 10 }, 800, 600)).toBe(false);
    expect(rectInView({ x: -50, y: 10, w: 40, h: 10 }, 800, 600, 20)).toBe(true);
    expect(rectInView({ x: 790, y: 590, w: 40, h: 40 }, 800, 600)).toBe(true);
    expect(rectInView({ x: 900, y: 0, w: 10, h: 10 }, 800, 600)).toBe(false);
  });

  test('station signs hidden far out, shown from the threshold', () => {
    expect(stationSignsVisible(STATION_SIGN_MIN_ZOOM - 0.01)).toBe(false);
    expect(stationSignsVisible(STATION_SIGN_MIN_ZOOM)).toBe(true);
  });

  test('station colour: player vs rival', () => {
    const rival = { id: 7, colour: '#2b7fd9' };
    const state = { company: { name: 'me' }, rivals: [rival] };
    expect(stationSignStyle(state, { id: 1 }).rival).toBe(false);
    const rs = stationSignStyle(state, { id: 2, ownerId: 7 });
    expect(rs.rival).toBe(true);
    expect(rs.fill).toBe('#2b7fd9');
  });

  test('labelAt returns the topmost sign under the point', () => {
    const hits = [{ kind: 'town', id: 1, x: 0, y: 0, w: 100, h: 20 }, { kind: 'station', id: 2, x: 50, y: 5, w: 40, h: 10 }];
    expect(labelAt(hits, 60, 10)).toEqual({ kind: 'station', id: 2 });
    expect(labelAt(hits, 10, 10)).toEqual({ kind: 'town', id: 1 });
    expect(labelAt(hits, 300, 300)).toBe(null);
    expect(labelAt(undefined, 1, 1)).toBe(null);
  });

  test('prefs default ON and persist per toggle', () => {
    expect(loadLabelPrefs()).toEqual({ towns: true, stations: true, signs: true });
    setLabelPref('stations', false);
    expect(loadLabelPrefs()).toEqual({ towns: true, stations: false, signs: true });
    resetLabelPrefsCache();
    const store = new Map();
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
    setLabelPref('towns', false);
    expect(JSON.parse(store.get(LABEL_KEY))).toEqual({ towns: false, stations: true, signs: true });
    resetLabelPrefsCache();
    expect(loadLabelPrefs()).toEqual({ towns: false, stations: true, signs: true });
    globalThis.localStorage = undefined;
  });
});

/** Recording mock Canvas2D context for the label layer (screen-space drawing only). */
function makeLabelCtx() {
  const rects = [];
  const texts = [];
  let pending = null;
  return {
    rects,
    texts,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineWidth: 1,
    fillStyle: '',
    strokeStyle: '',
    measureText(text) { return { width: text.length * 6 }; },
    beginPath() { pending = null; },
    roundRect(x, y, w, h) {
      pending = { x, y, w, h, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle };
      rects.push(pending);
    },
    fill() { if (pending) pending.fillStyle = this.fillStyle; },
    stroke() { if (pending) pending.strokeStyle = this.strokeStyle; },
    fillText(text, x, y) { texts.push({ text, x, y, fillStyle: this.fillStyle }); },
  };
}

/** Camera stub: screen == world coordinates, zoom 1, whole test map visible. */
function makeLabelCam() {
  return {
    zoom: 1,
    viewW: 800,
    viewH: 600,
    worldToScreen(x, y) { return { x, y }; },
    visibleTileRange() { return { x0: 0, y0: 0, x1: 4000, y1: 4000 }; },
  };
}

function makeLabelRenderer(state) {
  return {
    game: { state },
    showMetro: false,
    labelHits: [],
    tileCenterScreen(x, y) { return { x, y }; },
  };
}

function drawFixture(state) {
  const ctx = makeLabelCtx();
  const renderer = makeLabelRenderer(state);
  const cam = makeLabelCam();
  drawLabels(ctx, renderer, cam);
  return { ctx, renderer, cam };
}

describe('map name signs (label collision culling)', () => {
  beforeEach(() => { resetLabelPrefsCache(); globalThis.localStorage = undefined; });

  test('overlapping station badges are culled; separated stations remain', () => {
    const { ctx, renderer } = drawFixture({
      company: { name: 'me' },
      towns: [{ id: 10, name: 'TownA', population: 100, x: 150, y: 200 }],
      stations: [
        { id: 1, name: 'S1', x: 400, y: 200 },
        { id: 2, name: 'S2', x: 405, y: 205 }, // overlaps S1 -> skipped
        { id: 3, name: 'S3', x: 700, y: 500 },
        { id: 4, name: 'S4', x: 704, y: 502 }, // overlaps S3 -> skipped
      ],
    });
    const drawn = renderer.labelHits.map((h) => `${h.kind}:${h.id}`);
    expect(drawn).toEqual(['town:10', 'station:1', 'station:3']);
    expect(ctx.rects.length).toBe(3);
    // Town name and population chip are separate texts; each station plaque starts with its mode-pip badge 'S' (e67f3fa).
    expect(ctx.texts.map((t) => t.text)).toEqual(['TownA', '100', 'S', 'S1', 'S', 'S3']);
    // No two drawn boxes are closer than the 3 px collision margin.
    for (let i = 0; i < renderer.labelHits.length; i++) {
      for (let j = i + 1; j < renderer.labelHits.length; j++) {
        expect(rectsOverlap(renderer.labelHits[i], renderer.labelHits[j], 3)).toBe(false);
      }
    }
    // Clicking where a culled station would have been selects nothing (hits only contain drawn labels).
    expect(labelAt(renderer.labelHits, 405, 197)).toBe(null);
  });

  test('towns and stations outrank map signs when boxes collide', () => {
    const { renderer } = drawFixture({
      company: { name: 'me' },
      towns: [{ id: 10, name: 'TownA', population: 100, x: 300, y: 250 }],
      signs: [
        { id: 30, text: 'TOWN', x: 300, y: 250 },  // collides with the town -> skipped
        { id: 31, text: 'SIGN', x: 600, y: 400 },  // collides with station S21 -> skipped
      ],
      stations: [
        { id: 20, name: 'S20', x: 300, y: 250 },   // collides with the town -> skipped
        { id: 21, name: 'S21', x: 600, y: 400 },   // outranks sign 31 -> drawn
        { id: 22, name: 'S22', x: 760, y: 540 },   // free -> drawn
      ],
    });
    expect(renderer.labelHits.map((h) => `${h.kind}:${h.id}`)).toEqual(['town:10', 'station:21', 'station:22']);

    const drawnIds = new Set(renderer.labelHits.map((h) => h.id));
    expect(drawnIds.has(30)).toBe(false);
    expect(drawnIds.has(31)).toBe(false);
    expect(drawnIds.has(20)).toBe(false);
    expect(drawnIds.has(21)).toBe(true);

    expect(labelAt(renderer.labelHits, 300, 235)).toEqual({ kind: 'town', id: 10 });
    expect(labelAt(renderer.labelHits, 600, 385)).toEqual({ kind: 'station', id: 21 });
    expect(labelAt(renderer.labelHits, 760, 525)).toEqual({ kind: 'station', id: 22 });
  });

  test('labelHits match exactly the rectangles and texts that were drawn', () => {
    const { ctx, renderer } = drawFixture({
      company: { name: 'me' },
      towns: [{ id: 10, name: 'TownA', population: 100, x: 150, y: 200 }],
      signs: [{ id: 30, text: 'NOTE', x: 500, y: 300 }],
      stations: [
        { id: 1, name: 'S1', x: 650, y: 200 },
        { id: 2, name: 'S2', x: 650, y: 202 }, // overlaps S1 -> culled
        { id: 3, name: 'OFFSCREEN', x: 900, y: 200 }, // viewport-culled
      ],
    });
    expect(renderer.labelHits.length).toBe(3);
    expect(ctx.rects.length).toBe(renderer.labelHits.length);
    for (let i = 0; i < renderer.labelHits.length; i++) {
      const hit = renderer.labelHits[i];
      const rect = ctx.rects[i];
      expect({ x: hit.x, y: hit.y, w: hit.w, h: hit.h }).toEqual({ x: rect.x, y: rect.y, w: rect.w, h: rect.h });
      expect(labelAt(renderer.labelHits, hit.x + hit.w / 2, hit.y + hit.h / 2)).toEqual({ kind: hit.kind, id: hit.id });
    }
    // town: name + population chip; station: mode-pip badge + name; sign: text (e67f3fa).
    expect(ctx.texts.map((t) => t.text)).toEqual(['TownA', '100', 'S', 'S1', 'NOTE']);
  });
});

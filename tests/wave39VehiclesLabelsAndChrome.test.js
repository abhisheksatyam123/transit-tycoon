/**
 * Wave 39 Developer Agent 2 — Vehicles, Ships, Aircraft, World Enamel Plaques,
 * objects.js Landscape Polish & Railhead Dispatch v2 Chrome Tests.
 * Pure deterministic tests, zero Math.random, headless Canvas2D-mock safe.
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ENAMEL_PLAQUE, stationSignStyle, stationModePipColor, resetLabelPrefsCache,
} from '../js/renderer/labels.js';
import { drawLabels } from '../js/renderer/layers/labels.js';
import { computeShipMotion, drawShipAnimOverlay } from '../js/renderer/shipAnim.js';
import { drawRailContactShadow, computeTrainMotion } from '../js/renderer/trainAnim.js';
import {
  drawSegment, drawObject, drawDepositOutcrop, drawForestFloorUndergrowth,
  computeRoadVehicleMotion,
} from '../js/renderer/layers/objects.js';
import { aircraftSprite } from '../js/renderer/sprites/aircraft.js';
import { AIRCRAFT_SVG_IDS } from '../js/renderer/svg/vehicles/aircraftSvg.js';
import { setWinterBlend } from '../js/renderer/svg/infrastructure/groundSvg.js';
import { setReduceMotion, isReduceMotion } from '../js/renderer/vehicleFx.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

function createMockCtx(width = 800, height = 600, opts = {}) {
  const ops = [];
  const fills = [];
  const strokes = [];
  const fillRects = [];
  const roundRects = [];
  const texts = [];
  const arcs = [];
  const ellipses = [];
  const stack = [];
  const ctx = {
    canvas: { width, height },
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    save() {
      stack.push({
        fill: this.fillStyle, stroke: this.strokeStyle, alpha: this.globalAlpha, lw: this.lineWidth,
      });
      ops.push(['save']);
    },
    restore() {
      const s = stack.pop();
      if (s) {
        this.fillStyle = s.fill;
        this.strokeStyle = s.stroke;
        this.globalAlpha = s.alpha;
        this.lineWidth = s.lw;
      }
      ops.push(['restore']);
    },
    translate(x, y) { ops.push(['translate', x, y]); },
    rotate(a) { ops.push(['rotate', a]); },
    scale(x, y) { ops.push(['scale', x, y]); },
    setTransform() {},
    transform() {},
    setLineDash() {},
    beginPath() { ops.push(['beginPath']); },
    closePath() { ops.push(['closePath']); },
    roundRect(x, y, w, h, r) { roundRects.push({ x, y, w, h, r }); ops.push(['roundRect', x, y, w, h, r]); },
    fill() { fills.push(this.fillStyle); ops.push(['fill', this.fillStyle]); },
    stroke() { strokes.push({ style: this.strokeStyle, width: this.lineWidth }); ops.push(['stroke', this.strokeStyle, this.lineWidth]); },
    drawImage() { ops.push(['drawImage']); },
    measureText(text) { return { width: String(text).length * 7 }; },
    fillText(text, x, y) { texts.push({ text, x, y, font: this.font, fill: this.fillStyle }); },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };
  if (opts.withPath !== false) {
    ctx.moveTo = (x, y) => { ops.push(['moveTo', x, y]); };
    ctx.lineTo = (x, y) => { ops.push(['lineTo', x, y]); };
    ctx.quadraticCurveTo = (cx, cy, x, y) => { ops.push(['quadraticCurveTo', cx, cy, x, y]); };
  }
  if (opts.withFillRect !== false) {
    ctx.fillRect = (x, y, w, h) => {
      fillRects.push({ x, y, w, h, fill: ctx.fillStyle });
      ops.push(['fillRect', x, y, w, h, ctx.fillStyle]);
    };
  }
  if (opts.withArc !== false) {
    ctx.arc = (x, y, r) => {
      arcs.push({ x, y, r, fill: ctx.fillStyle });
      ops.push(['arc', x, y, r, ctx.fillStyle]);
    };
  }
  if (opts.withEllipse !== false) {
    ctx.ellipse = (x, y, rx, ry, rot) => {
      ellipses.push({ x, y, rx, ry, rot, fill: ctx.fillStyle });
      ops.push(['ellipse', x, y, rx, ry, rot, ctx.fillStyle]);
    };
  }
  return { ctx, ops, fills, strokes, fillRects, roundRects, texts, arcs, ellipses };
}

function withMockCanvas(fn) {
  const savedDoc = globalThis.document;
  const savedDpr = globalThis.devicePixelRatio;
  const canvases = [];
  globalThis.devicePixelRatio = 1;
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') return {};
      const rec = createMockCtx(160, 160);
      const c = { width: 0, height: 0, rec, getContext: () => rec.ctx };
      canvases.push(c);
      return c;
    },
  };
  try {
    return fn(canvases);
  } finally {
    globalThis.document = savedDoc;
    globalThis.devicePixelRatio = savedDpr;
  }
}

let savedReduceMotion = false;
beforeEach(() => {
  savedReduceMotion = isReduceMotion();
  setReduceMotion(false);
  resetLabelPrefsCache();
  globalThis.localStorage = undefined;
  setWinterBlend(0);
});
afterEach(() => {
  setReduceMotion(savedReduceMotion);
  setWinterBlend(0);
});

describe('Wave 39.1 — Railhead Dispatch v2 Enamel World Plaques', () => {
  test('stationModePipColor and stationSignStyle return enamel charcoal/brass tokens', () => {
    expect(stationModePipColor({ kind: 'rail' })).toBe('#e09b3d');
    expect(stationModePipColor({ kind: 'dock' })).toBe('#5fa8a0');
    expect(stationModePipColor({ kind: 'bus' })).toBe('#d48a3b');
    expect(stationModePipColor({ kind: 'airport' })).toBe('#6fa3c7');

    const state = { company: { name: 'Co' }, rivals: [{ id: 9, colour: '#d9482b' }] };
    const playerStyle = stationSignStyle(state, { id: 1 });
    expect(playerStyle.rival).toBe(false);
    expect(playerStyle.fill).toBe('rgba(30, 27, 23, 0.93)');
    expect(playerStyle.border).toBe('#a38956');

    const rivalStyle = stationSignStyle(state, { id: 2, ownerId: 9 });
    expect(rivalStyle.rival).toBe(true);
    expect(rivalStyle.fill).toBe('#d9482b');
  });

  test('drawLabels paints cast-iron enamel plaques with seamless single-path pill+notch and mode pips', () => {
    const rec = createMockCtx(800, 600);
    const renderer = {
      game: {
        state: {
          company: { name: 'Co' },
          towns: [{ id: 1, name: 'Brassford', population: 4200, x: 180, y: 140 }],
          stations: [
            { id: 10, name: 'Railhead', kind: 'rail', x: 200, y: 240 },
            { id: 11, name: 'Harbour', kind: 'dock', x: 420, y: 240 },
            { id: 12, name: 'Depot', kind: 'bus', x: 200, y: 340 },
            { id: 13, name: 'Airfield', kind: 'airport', x: 420, y: 340 },
          ],
          signs: [],
        },
      },
      showMetro: false,
      labelHits: [],
      tileCenterScreen(x, y) { return { x, y }; },
    };
    const cam = {
      zoom: 1.2,
      viewW: 800,
      viewH: 600,
      worldToScreen(x, y) { return { x, y }; },
      visibleTileRange() { return { x0: 0, y0: 0, x1: 1000, y1: 1000 }; },
    };

    drawLabels(rec.ctx, renderer, cam);
    expect(renderer.labelHits.length).toBe(5);

    // Cast-iron charcoal enamel fill & brushed-brass hairlines
    expect(rec.fills.filter((f) => f === ENAMEL_PLAQUE.fill).length).toBe(5);
    expect(rec.strokes.filter((s) => s.style === '#c89b4b' && s.width === 1).length).toBe(1);
    expect(rec.strokes.filter((s) => s.style === '#a38956' && s.width === 1).length).toBe(4);
    // Single seamless closed path (no roundRect fallback when path ops exist)
    expect(rec.roundRects.length).toBe(0);
    // Warm ivory titles + muted brass pop numerals in recessed dark-well chip
    expect(rec.texts.some((t) => t.text === 'Brassford' && t.fill === '#f3ead8')).toBe(true);
    expect(rec.texts.some((t) => t.text === '4,200' && t.fill === '#a6967a')).toBe(true);
    expect(rec.fillRects.some((r) => r.fill === ENAMEL_PLAQUE.popWell)).toBe(true);
    // All 4 station mode pips rendered
    expect(rec.fillRects.some((r) => r.fill === '#e09b3d')).toBe(true);
    expect(rec.fillRects.some((r) => r.fill === '#5fa8a0')).toBe(true);
    expect(rec.fillRects.some((r) => r.fill === '#d48a3b')).toBe(true);
    expect(rec.fillRects.some((r) => r.fill === '#6fa3c7')).toBe(true);
  });

  test('drawLabels preserves headless mock guards when moveTo/lineTo/fillRect are absent', () => {
    const rec = createMockCtx(800, 600, { withPath: false, withFillRect: false });
    const renderer = {
      game: {
        state: {
          company: { name: 'Co' },
          towns: [{ id: 1, name: 'Oakton', population: 900, x: 200, y: 200 }],
          stations: [{ id: 2, name: 'North', kind: 'rail', x: 400, y: 300 }],
          signs: [],
        },
      },
      showMetro: false,
      labelHits: [],
      tileCenterScreen(x, y) { return { x, y }; },
    };
    const cam = {
      zoom: 1.1,
      viewW: 800,
      viewH: 600,
      worldToScreen(x, y) { return { x, y }; },
      visibleTileRange() { return { x0: 0, y0: 0, x1: 1000, y1: 1000 }; },
    };
    expect(() => drawLabels(rec.ctx, renderer, cam)).not.toThrow();
    expect(rec.roundRects.length).toBe(2);
  });
});

describe('Wave 39.2 — Live Maritime Motion (shipAnim.js + objects.js)', () => {
  test('computeShipMotion produces deterministic heave (±1.2px) and roll (±0.025 rad), zeroed on reduceMotion', () => {
    const v = { id: 7, speed: 0.08, state: 'running' };
    const seg = { part: 'ship', dir: 2, _run: true, _info: v };
    let maxHeave = 0;
    let maxRoll = 0;
    for (let f = 0; f < 120; f++) {
      const m = computeShipMotion(v, seg, f, false);
      expect(Math.abs(m.heaveDy)).toBeLessThanOrEqual(1.2 + 1e-9);
      expect(Math.abs(m.rollRad)).toBeLessThanOrEqual(0.025 + 1e-9);
      maxHeave = Math.max(maxHeave, Math.abs(m.heaveDy));
      maxRoll = Math.max(maxRoll, Math.abs(m.rollRad));
    }
    expect(maxHeave).toBeGreaterThan(0.8);
    expect(maxRoll).toBeGreaterThan(0.015);
    // Deterministic repeat
    expect(computeShipMotion(v, seg, 42, false)).toEqual(computeShipMotion(v, seg, 42, false));
    // Zeroed under reduceMotion
    const rm = computeShipMotion(v, seg, 42, true);
    expect(rm.heaveDy).toBe(0);
    expect(rm.rollRad).toBe(0);
  });

  test('drawShipAnimOverlay renders day/night wakes, waterline shadow, and night nav lights (> 0.35)', () => {
    const v = { id: 3, speed: 0.09, state: 'running' };
    const seg = { part: 'ship', dir: 2, _run: true, _info: v };
    const motion = computeShipMotion(v, seg, 15, false);

    // Day: wake rgba(226, 240, 248, 0.32), no nav lights
    const dayRec = createMockCtx();
    drawShipAnimOverlay(dayRec.ctx, 100, 100, seg, motion, 15, 0.1);
    expect(dayRec.ellipses.length).toBeGreaterThanOrEqual(1);
    expect(dayRec.strokes.some((s) => s.style === 'rgba(226, 240, 248, 0.32)')).toBe(true);
    expect(dayRec.arcs.some((a) => a.fill === '#ef4444')).toBe(false);

    // Night (emissive > 0.35): wake rgba(226, 240, 248, 0.20) + 4 nav lights
    const nightRec = createMockCtx();
    drawShipAnimOverlay(nightRec.ctx, 100, 100, seg, motion, 15, 0.8);
    expect(nightRec.strokes.some((s) => s.style === 'rgba(226, 240, 248, 0.20)')).toBe(true);
    expect(nightRec.arcs.some((a) => a.fill === '#ef4444')).toBe(true);
    expect(nightRec.arcs.some((a) => a.fill === '#22c55e')).toBe(true);
    expect(nightRec.arcs.some((a) => a.fill === '#f8fafc')).toBe(true);
    expect(nightRec.arcs.some((a) => a.fill === '#f2b24c')).toBe(true);

    // Minimal headless mock safety
    const minRec = createMockCtx(400, 300, { withPath: false, withEllipse: false, withArc: false });
    expect(() => drawShipAnimOverlay(minRec.ctx, 100, 100, seg, motion, 15, 0.8)).not.toThrow();
  });

  test('drawSegment ship branch wires shipAnim motion and night navigation lights', () => {
    withMockCanvas(() => {
      const rec = createMockCtx();
      const seg = {
        part: 'ship',
        dir: 2,
        _run: true,
        _frame: 17,
        _emissiveStrength: 0.75,
        _info: { id: 5, modelId: 'ship_cargo', speed: 0.08, state: 'running' },
      };
      drawSegment(rec.ctx, seg, 120, 120, false);
      expect(rec.strokes.some((s) => s.style === 'rgba(226, 240, 248, 0.20)')).toBe(true);
      expect(rec.arcs.some((a) => a.fill === '#ef4444')).toBe(true);
      expect(rec.arcs.some((a) => a.fill === '#22c55e')).toBe(true);
      expect(rec.ops.some((o) => o[0] === 'rotate')).toBe(true);
    });
  });
});

describe('Wave 39.3 — Grounded Rail Shadows, Road Kinetic Offsets & Blinkers', () => {
  test('drawRailContactShadow paints SE-offset ellipse rgba(12, 11, 10, 0.26) at (sx+1, sy+2) before maglev hover translation', () => {
    withMockCanvas(() => {
      const rec = createMockCtx();
      const seg = {
        part: 'loco',
        dir: 2,
        _run: true,
        _frame: 11,
        _info: { id: 2, modelId: 'eng_maglev', speed: 0.2, state: 'running' },
      };
      const motion = computeTrainMotion(seg._info, seg, 11, false);
      expect(motion.isMaglev).toBe(true);

      drawSegment(rec.ctx, seg, 200, 150, false);
      const shadowIdx = rec.ops.findIndex(
        (o) => o[0] === 'ellipse' && o[1] === 201 && o[2] === 152 && o[6] === 'rgba(12, 11, 10, 0.26)',
      );
      const translateIdx = rec.ops.findIndex((o) => o[0] === 'translate' && o[1] === 200);
      expect(shadowIdx).toBeGreaterThanOrEqual(0);
      if (translateIdx >= 0) expect(shadowIdx).toBeLessThan(translateIdx);

      // Direct helper also safe on minimal mock
      const minRec = createMockCtx(400, 300, { withEllipse: false });
      expect(() => drawRailContactShadow(minRec.ctx, 100, 100, seg, motion)).not.toThrow();
    });
  });

  test('computeRoadVehicleMotion applies ICE thrum (±0.16px), skips EV/tram, adds 0.35px decel dip, zeroes on reduceMotion', () => {
    const iceBus = { id: 1, modelId: 'bus_city', speed: 0.05, state: 'running' };
    const evBus = { id: 2, modelId: 'e_bus_city', electric: true, speed: 0.05, state: 'running' };
    const tram = { id: 3, modelId: 'tram_modern', roadType: 'tram', speed: 0.05, state: 'running' };

    const mIce = computeRoadVehicleMotion(iceBus, { part: 'bus' }, 10, false, false);
    expect(Math.abs(mIce.thrumDy)).toBeGreaterThan(0);
    expect(Math.abs(mIce.thrumDy)).toBeLessThanOrEqual(0.16 + 1e-9);
    expect(mIce.dipDy).toBe(0);

    const mDecel = computeRoadVehicleMotion(iceBus, { part: 'bus' }, 10, true, false);
    expect(mDecel.dipDy).toBeCloseTo(0.35, 6);

    const mEv = computeRoadVehicleMotion(evBus, { part: 'bus' }, 10, false, false);
    expect(mEv.thrumDy).toBe(0);
    expect(mEv.isEvOrTram).toBe(true);

    const mTram = computeRoadVehicleMotion(tram, { part: 'tram' }, 10, false, false);
    expect(mTram.thrumDy).toBe(0);
    expect(mTram.isEvOrTram).toBe(true);

    const mRm = computeRoadVehicleMotion(iceBus, { part: 'bus' }, 10, true, true);
    expect(mRm.dy).toBe(0);
    expect(mRm.thrumDy).toBe(0);
    expect(mRm.dipDy).toBe(0);
  });

  test('drawSegment renders 1.25 Hz amber boarding blinkers (loading) and dual-side hazard flashers (broken)', () => {
    withMockCanvas(() => {
      // Frame 10 -> Math.floor(10/24)=0 (even -> ON); Frame 30 -> Math.floor(30/24)=1 (odd -> OFF)
      const loadOn = createMockCtx();
      drawSegment(loadOn.ctx, {
        part: 'bus', dir: 2, _lposed: true, _dx: 0, _dy: 0, _pang: 0, _frame: 10,
        _info: { id: 41, modelId: 'bus_city', speed: 0, state: 'loading' },
      }, 100, 100, false);
      expect(loadOn.arcs.filter((a) => a.fill === '#f59e0b').length).toBe(2);

      const loadOff = createMockCtx();
      drawSegment(loadOff.ctx, {
        part: 'bus', dir: 2, _lposed: true, _dx: 0, _dy: 0, _pang: 0, _frame: 30,
        _info: { id: 41, modelId: 'bus_city', speed: 0, state: 'loading' },
      }, 100, 100, false);
      expect(loadOff.arcs.filter((a) => a.fill === '#f59e0b').length).toBe(0);

      // Broken -> dual-side hazard flashers (4 amber dots)
      const brokenOn = createMockCtx();
      drawSegment(brokenOn.ctx, {
        part: 'truck', dir: 2, _lposed: true, _dx: 0, _dy: 0, _pang: 0, _frame: 10,
        _info: { id: 42, modelId: 'trk_coal', speed: 0, state: 'broken' },
      }, 100, 100, false);
      expect(brokenOn.arcs.filter((a) => a.fill === '#f59e0b').length).toBe(4);
    });
  });
});

describe('Wave 39.4 — Landscape Object Polish (objects.js)', () => {
  test('drawObject skips drawWinterFrostCap when drawVectorTrees succeeds (no double snow-cap)', () => {
    const prevP = globalThis.Path2D;
    const prevD = globalThis.document;
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = {
      createElement() {
        const rec = createMockCtx(128, 128);
        return { width: 128, height: 128, getContext: () => rec.ctx };
      },
    };
    try {
      setWinterBlend(0.9);
      const tile = { terrain: 'forest', trees: 3, height: 2, rail: 0, road: 0, building: null };

      // Vector trees active (Path2D present): no frost-cap rgba(238, 246, 254, ...) overlay
      const vecRec = createMockCtx();
      drawObject(vecRec.ctx, tile, 5, 5, 100, 100, null, null, null, null);
      expect(vecRec.fills.some((f) => String(f).includes('238, 246, 254'))).toBe(false);

      // Classic fallback (no Path2D): drawWinterFrostCap runs
      delete globalThis.Path2D;
      const classicRec = createMockCtx();
      drawObject(classicRec.ctx, tile, 5, 5, 100, 100, null, null, null, null);
      expect(classicRec.fills.some((f) => String(f).includes('238, 246, 254'))).toBe(true);
    } finally {
      if (prevP === undefined) delete globalThis.Path2D; else globalThis.Path2D = prevP;
      if (prevD === undefined) delete globalThis.document; else globalThis.document = prevD;
    }
  });

  test('drawForestFloorUndergrowth draws mossy fallen logs or cut stumps on ~12% of forest tiles', () => {
    const tile = { terrain: 'forest', height: 1 };
    let hits = 0;
    for (let i = 0; i < 200; i++) {
      const h = ((i * 2654435761) >>> 0);
      const rec = createMockCtx();
      drawForestFloorUndergrowth(rec.ctx, tile, i, i, 100, 100, h, 0);
      const hasLogOrStump = rec.fills.includes('#5c4028')
        || rec.strokes.some((s) => s.style === '#5c4028');
      if (hasLogOrStump) hits++;
    }
    // ~12% of 200 = ~24 tiles (allow reasonable deterministic spread 14..36)
    expect(hits).toBeGreaterThanOrEqual(14);
    expect(hits).toBeLessThanOrEqual(36);
  });

  test('drawDepositOutcrop paints disturbed-soil apron, 5-7 gravel chips, and SE snow-drift tail when snowy', () => {
    const tile = { terrain: 'rock', height: 1, deposit: { type: 'iron', richness: 70 } };
    const summerRec = createMockCtx();
    setWinterBlend(0);
    drawDepositOutcrop(summerRec.ctx, tile, 6, 7, 100, 100);
    expect(summerRec.fills).toContain('#4a3c2c');
    expect(summerRec.arcs.length).toBeGreaterThanOrEqual(15); // 3 boulders * >=5 chips
    expect(summerRec.fills).not.toContain('#e8f1f8');

    const winterRec = createMockCtx();
    setWinterBlend(0.85);
    drawDepositOutcrop(winterRec.ctx, tile, 6, 7, 100, 100);
    expect(winterRec.fills).toContain('#5c6674');
    expect(winterRec.fills).toContain('#e8f1f8');
  });
});

describe('Wave 39.5 — Aircraft Specular, Winglets & Rotor Finish (aircraft.js)', () => {
  test('drawVectorPlane adds #bae6fd cockpit glint, metallic intake rim (#f1f5f9), and modern/widebody winglets', () => {
    withMockCanvas(() => {
      for (const id of ['ac_a320', 'ac_b777', 'ac_ssj100', 'air_widebody_ng']) {
        const sp = aircraftSprite(id, 2, 0, false, null, true);
        expect(sp.w).toBe(120);
        expect(sp.h).toBe(120);
        expect(sp.ax).toBe(60);
        expect(sp.ay).toBe(60);
        const rec = sp.canvas.rec;
        expect(rec.strokes.some((s) => s.style === '#bae6fd')).toBe(true);
        expect(rec.strokes.some((s) => s.style === '#f1f5f9')).toBe(true);
      }
      // Helicopter & eVTOL rotor blade-blur wedges + dark metallic hub caps
      const heli = aircraftSprite('ac_tricario', 2, 0, false, null, true);
      expect(heli.canvas.rec.fills).toContain('rgba(226,232,240,0.24)');
      expect(heli.canvas.rec.arcs.some((a) => a.fill === '#1e293b')).toBe(true);

      const evtol = aircraftSprite('air_evtol_taxi', 2, 0, false, null, true);
      expect(evtol.canvas.rec.fills).toContain('rgba(226,232,240,0.22)');
      expect(evtol.canvas.rec.arcs.some((a) => a.fill === '#0f172a')).toBe(true);

      // Frozen aircraftSvg catalog preserved
      expect(AIRCRAFT_SVG_IDS.length).toBe(12);
    });
  });
});

describe('Wave 39.6 — Railhead Dispatch v2 Chrome CSS & Hard Constraints', () => {
  test('all 6 CSS files contain the required Wave 39 chrome polish rules', () => {
    const winCss = readFileSync(resolve(ROOT, 'css/windows.css'), 'utf8');
    expect(winCss).toMatch(/\.win\s+input\[type="range"\],\s*\.modal\s+input\[type="range"\]/s);
    expect(winCss).not.toMatch(/^input\[type="range"\],/m);

    const polCss = readFileSync(resolve(ROOT, 'css/polish.css'), 'utf8');
    expect(polCss).toContain('#toolbar input[type="range"].tb-vol-slider');
    expect(polCss).toMatch(/#toolbar input\[type="range"\]\.tb-vol-slider\s*\{[^}]*width:\s*60px;/s);

    const thmCss = readFileSync(resolve(ROOT, 'css/theme.css'), 'utf8');
    expect(thmCss).toContain('border-top: 2px solid rgba(var(--g), 0.55);');
    expect(thmCss).toMatch(/html\.hc\s+#toolbar\s+\.tb-group\s*\{[^}]*border-top-color:\s*#ffffff;/s);

    const qsCss = readFileSync(resolve(ROOT, 'css/quickstart.css'), 'utf8');
    expect(qsCss).toContain('-webkit-line-clamp: 2;');
    expect(qsCss).toContain('scrollbar-color: #464037 transparent;');
    expect(qsCss).toContain('scrollbar-width: thin;');
    expect(qsCss).toMatch(/\.qs-guide:not\(\.is-collapsed\)::after\s*\{\s*height:\s*30px;/s);
    expect(qsCss).toMatch(/\.qs-body\s*\{\s*padding-bottom:\s*24px;/s);
    expect(qsCss).toMatch(/\.qs-progress-fill\s*\{[^}]*box-shadow:\s*inset 0 1px 0 rgba\(255,\s*255,\s*255,\s*0\.28\);/s);

    const ldCss = readFileSync(resolve(ROOT, 'css/lensDock.css'), 'utf8');
    expect(ldCss).toMatch(/#lens-dock\s*\{[^}]*backdrop-filter:\s*var\(--panel-blur\);[^}]*-webkit-backdrop-filter:\s*var\(--panel-blur\);/s);
    expect(ldCss).toMatch(/html\.hc\s+#lens-dock\s*\{[^}]*backdrop-filter:\s*none;/s);

    const tabCss = readFileSync(resolve(ROOT, 'css/toolActionBar.css'), 'utf8');
    expect(tabCss).toMatch(/#tool-action-bar\s*\{[^}]*backdrop-filter:\s*var\(--panel-blur\);[^}]*-webkit-backdrop-filter:\s*var\(--panel-blur\);/s);
    expect(tabCss).toMatch(/html\.hc\s+#tool-action-bar\s*\{[^}]*backdrop-filter:\s*none;/s);
  });

  test('zero Math.random across all 6 owned Wave 39 JS files', () => {
    const ownedJs = [
      'js/renderer/layers/objects.js',
      'js/renderer/shipAnim.js',
      'js/renderer/trainAnim.js',
      'js/renderer/sprites/aircraft.js',
      'js/renderer/layers/labels.js',
      'js/renderer/labels.js',
    ];
    for (const rel of ownedJs) {
      const txt = readFileSync(resolve(ROOT, rel), 'utf8');
      expect(txt).not.toContain('Math.random');
    }
  });
});

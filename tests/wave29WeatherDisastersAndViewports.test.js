/**
 * Wave 29 tests: Weather/Snow Sync, Disasters, Map Signs, Extra Viewports & Camera Follow.
 */
import { describe, test, expect, beforeEach } from 'bun:test';
import { flatGame, coalLine } from './helpers.js';
import { Gpu2DRenderer as Renderer } from '../js/gpu2d/Gpu2DRenderer.js';
import { GroundCache } from '../js/renderer/groundCache.js';
import { setWinterBlend } from '../js/renderer/svg/infrastructure/groundSvg.js';
import { getWeatherState } from '../js/simulation/atmosphere.js';
import { drawAtmosphereOverlay } from '../js/renderer/layers/atmosphere.js';
import { extraShouldDraw, registerExtra, unregisterExtra, renderExtras, EXTRA_EVERY } from '../js/ui/extraViewport.js';
import { replaceVehicle } from '../js/simulation/autorenew.js';
import { tickDisasters } from '../js/simulation/disasters.js';
import { setSetting } from '../js/simulation/settings.js';
import { placeSign, editSign, deleteSign, moveSign, signAt } from '../js/simulation/cmdSign.js';
import { loadLabelPrefs, setLabelPref, resetLabelPrefsCache } from '../js/renderer/labels.js';
import { drawLabels } from '../js/renderer/layers/labels.js';
import { createOverlayState, drawUnderlays, resetOverlayCache } from '../js/renderer/layers/overlays.js';
import { App } from '../js/ui/app.js';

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

function makeLabelCam() {
  return {
    zoom: 1,
    viewW: 800,
    viewH: 600,
    worldToScreen(x, y) { return { x, y }; },
    visibleTileRange() { return { x0: 0, y0: 0, x1: 4000, y1: 4000 }; },
  };
}

describe('Wave 29: Extra Viewport disposal & slot staggering', () => {
  test('Renderer.destroy() disposes GroundCache listeners, clears objCache and labelHits', () => {
    const ground = new GroundCache();
    expect(typeof ground._unsubGroundStyle).toBe('function');
    expect(typeof ground._unsubWinterBlend).toBe('function');

    let objCleared = false;
    const fakeRenderer = {
      ground,
      objCache: { clear() { objCleared = true; } },
      labelHits: [{ kind: 'town', id: 1, x: 0, y: 0, w: 10, h: 10 }],
    };

    Renderer.prototype.destroy.call(fakeRenderer);

    expect(ground._unsubGroundStyle).toBeNull();
    expect(ground._unsubWinterBlend).toBeNull();
    expect(objCleared).toBe(true);
    expect(fakeRenderer.labelHits.length).toBe(0);
  });

  test('renderExtras staggers viewports by slot so at most one renders per frame', () => {
    const game = { state: {} };
    const draws0 = [];
    const draws1 = [];
    registerExtra(0, { game, render() { draws0.push(1); } });
    registerExtra(1, { game, render() { draws1.push(1); } });

    try {
      let totalPerFrameMax = 0;
      for (let i = 0; i < EXTRA_EVERY * 2; i++) {
        const n = renderExtras(0.016, game);
        if (n > totalPerFrameMax) totalPerFrameMax = n;
      }
      expect(totalPerFrameMax).toBe(1);
      expect(draws0.length).toBe(2);
      expect(draws1.length).toBe(2);
      expect(extraShouldDraw(3, 3, 0)).toBe(true);
      expect(extraShouldDraw(3, 3, 1)).toBe(false);
      expect(extraShouldDraw(2, 3, 1)).toBe(true);
    } finally {
      unregisterExtra(0);
      unregisterExtra(1);
    }
  });
});

describe('Wave 29: Weather & Snow Sync', () => {
  test('isSnowAllowed rejects tropic and toyland climates even in winter months', () => {
    for (const climate of ['tropic', 'toyland']) {
      let sawSnow = false;
      for (let seed = 1; seed <= 40; seed++) {
        for (let period = 0; period < 5; period++) {
          const w = getWeatherState({ seed, tick: period * 960 + 200, climate, month: 1 });
          if (w.kind === 'snow') sawSnow = true;
        }
      }
      expect(sawSnow).toBe(false);
    }
  });

  test('getWeatherState reflects activeCityEvent heavy_blizzard', () => {
    const w = getWeatherState({
      seed: 1,
      tick: 100,
      climate: 'tropic',
      activeCityEvent: { id: 'heavy_blizzard' },
    });
    expect(w.kind).toBe('snow');
    expect(w.blizzard).toBe(true);
    expect(w.fade).toBe(1);
    expect(w.intensity).toBeGreaterThanOrEqual(0.85);
    expect(w.speedMultiplier).toBeLessThan(1);
  });

  test('drawAtmosphereOverlay does not mutate global winterBlend during overlay pass', () => {
    setWinterBlend(0);
    const ctx = {
      canvas: { width: 320, height: 240 },
      save() {},
      restore() {},
      setTransform() {},
      translate() {},
      rotate() {},
      scale() {},
      fillRect() {},
      beginPath() {},
      closePath() {},
      ellipse() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      fill() {},
      stroke() {},
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    };
    const game = {
      state: {
        tick: 100,
        seed: 1,
        climate: 'temperate',
        date: { month: 0 },
        map: { width: 4, height: 4, tiles: Array.from({ length: 16 }, () => ({ height: 0 })) },
      },
    };
    let winterChanged = false;
    const gc = new GroundCache();
    gc.invalidate = () => { winterChanged = true; };
    drawAtmosphereOverlay(ctx, game, null, null, { width: 320, height: 240 });
    gc.dispose();
    expect(winterChanged).toBe(false);
  });
});

describe('Wave 29: Autorenew vehicleReplaced & Camera Follow', () => {
  test('replaceVehicle emits vehicleReplaced { oldId, newId }', () => {
    const g = flatGame(7);
    const L = coalLine(g);
    g.state.company.money = 1000000;
    const bought = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 1, cargoId: 'COAL' });
    g.state.date.year = 1955;
    expect(bought.ok).toBe(true);
    const v = bought.vehicle;
    const oldId = v.id;

    const events = [];
    g.events.on('vehicleReplaced', (e) => events.push(e));
    const rep = replaceVehicle(g.ctx, v, 'eng_comet', 'autoreplace', { keepRoute: false });
    expect(rep.ok).toBe(true);
    expect(events.length).toBe(1);
    expect(events[0]).toEqual({ oldId, newId: rep.vehicle.id });
  });

  test('updateFollow clears selectedVehicleId when missing and offsets aircraft altitude', () => {
    const cam = { x: 0, y: 0, clamp() {} };
    const overlay = { selectedVehicleId: 42 };
    const appLike = {
      followId: 42,
      game: {
        state: { vehicles: [] },
        getVehicleSegments() { return [{ x: 5, y: 5, alt: 2 }]; },
      },
      renderer: {
        camera: cam,
        overlay,
        tileCenterScreen(x, y) { return { x: x * 10, y: y * 10 }; },
      },
      findVehicle(id) { return this.game.state.vehicles.find((v) => v.id === id) || null; },
    };

    // Missing vehicle: clears followId and selectedVehicleId
    App.prototype.updateFollow.call(appLike);
    expect(appLike.followId).toBeNull();
    expect(overlay.selectedVehicleId).toBeNull();

    // Flying aircraft: subtracts alt * 60 from p.y
    appLike.followId = 99;
    appLike.game.state.vehicles.push({ id: 99, kind: 'aircraft', tx: 5, ty: 5, alt: 2 });
    App.prototype.updateFollow.call(appLike);
    expect(cam.x).toBe(50);
    expect(cam.y).toBe(50 - 2 * 60);
  });
});

describe('Wave 29: Disasters UFO post-impact & Big UFO company trains', () => {
  test('tickUfo transitions to u.state = 2 on impact and counts u.age up to UFO_DESTROY_AGE', () => {
    const game = flatGame(5);
    const s = game.state;
    setSetting(s, 'disasters', true);
    const truck = {
      id: 9001, kind: 'road', roadType: 'truck', state: 'running',
      tx: 10, ty: 20, path: [{ x: 10, y: 20 }], pathIndex: 0, progress: 0, history: [],
      cargoId: 'GOOD', load: { amount: 0 }, capacity: 10, orders: [],
    };
    s.vehicles.push(truck);
    s.disasters = { ufo: { x: 10, y: 20, dest: { x: 10, y: 20 }, state: 1, age: 0, targetId: 9001, alt: 0.25 } };
    const ctx = { state: s, emit: () => {} };

    // Tick 1: descends to alt=0, removes truck, transitions to state=2, age=0
    tickDisasters(ctx);
    expect(s.vehicles.find((v) => v.id === 9001)).toBeUndefined();
    expect(s.disasters).toBeDefined();
    expect(s.disasters.ufo.state).toBe(2);
    expect(s.disasters.ufo.age).toBe(0);

    // Next 50 ticks: stays alive in state 2 while age <= 50
    for (let i = 0; i < 50; i++) tickDisasters(ctx);
    expect(s.disasters).toBeDefined();
    expect(s.disasters.ufo.age).toBe(50);

    // Tick 51: age > 50 -> UFO removed
    tickDisasters(ctx);
    expect(s.disasters).toBeUndefined();
  });

  test('tickBigUfo targets company-owned trains (ownerId != null)', () => {
    const game = flatGame(9);
    const s = game.state;
    setSetting(s, 'disasters', true);
    s.vehicles.push({
      id: 501, kind: 'train', ownerId: 2, state: 'running',
      tx: 15, ty: 15, path: [{ x: 15, y: 15 }], pathIndex: 0, progress: 0,
    });
    s.disasters = { bigUfo: { x: 10, y: 10, dest: { x: 10, y: 10 }, state: 0, age: 999, targetId: null } };
    tickDisasters({ state: s, emit: () => {} });
    expect(s.disasters.bigUfo).not.toBeNull();
    expect(s.disasters.bigUfo.state).toBe(1);
    expect(s.disasters.bigUfo.targetId).toBe(501);
  });
});

describe('Wave 29: Map Signs ownership & Labels priority/toggle', () => {
  beforeEach(() => {
    resetLabelPrefsCache();
    globalThis.localStorage = undefined;
  });

  test('cmdSign stamps ownerId from ctx.companyId / opts.ownerId and enforces ownership', () => {
    const g = flatGame(3);
    const ctx1 = { state: g.state, companyId: 1 };
    const ctx2 = { state: g.state, companyId: 2 };

    const p1 = placeSign(ctx1, 5, 5, 'Company 1 Hub');
    expect(p1.ok).toBe(true);
    expect(p1.sign.ownerId).toBe(1);

    // Non-owner cannot edit, move, or delete
    expect(editSign(ctx2, p1.sign.id, 'Hijack').ok).toBe(false);
    expect(moveSign(ctx2, p1.sign.id, 6, 6).ok).toBe(false);
    expect(deleteSign(ctx2, p1.sign.id).ok).toBe(false);
    expect(signAt(g.state, 5, 5).text).toBe('Company 1 Hub');

    // Owner can edit, move, and delete
    expect(editSign(ctx1, p1.sign.id, 'Renamed Hub').ok).toBe(true);
    expect(moveSign(ctx1, p1.sign.id, 6, 6).ok).toBe(true);
    expect(signAt(g.state, 6, 6).text).toBe('Renamed Hub');
    expect(deleteSign(ctx1, p1.sign.id).ok).toBe(true);
    expect(signAt(g.state, 6, 6)).toBeNull();
  });

  test('labels: signs toggle defaults ON, hides signs when off, and stations outrank signs', () => {
    expect(loadLabelPrefs()).toEqual({ towns: true, stations: true, signs: true });

    const state = {
      company: { name: 'me' },
      towns: [],
      stations: [{ id: 21, name: 'Central', x: 300, y: 200 }],
      signs: [
        { id: 31, text: 'Overlaps Station', x: 300, y: 200 },
        { id: 32, text: 'Free Sign', x: 600, y: 400 },
      ],
    };

    const ctx1 = makeLabelCtx();
    const r1 = { game: { state }, showMetro: false, labelHits: [], tileCenterScreen: (x, y) => ({ x, y }) };
    drawLabels(ctx1, r1, makeLabelCam());
    expect(r1.labelHits.map((h) => `${h.kind}:${h.id}`)).toEqual(['station:21', 'sign:32']);

    setLabelPref('signs', false);
    const ctx2 = makeLabelCtx();
    const r2 = { game: { state }, showMetro: false, labelHits: [], tileCenterScreen: (x, y) => ({ x, y }) };
    drawLabels(ctx2, r2, makeLabelCam());
    expect(r2.labelHits.map((h) => `${h.kind}:${h.id}`)).toEqual(['station:21']);
  });

  test('overlays: resetOverlayCache and drawUnderlays clear catchment cache cleanly', () => {
    const map = { width: 8, height: 8, tiles: Array.from({ length: 64 }, () => ({ height: 0 })) };
    const ctx = {
      beginPath() {},
      moveTo() {},
      lineTo() {},
      closePath() {},
      fill() {},
      stroke() {},
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
    };
    const o = createOverlayState();
    o.catchment = [{ x: 2, y: 2 }];
    drawUnderlays(ctx, map, o);
    o.catchment = null;
    drawUnderlays(ctx, map, o);
    resetOverlayCache();
    expect(o.catchment).toBeNull();
  });
});

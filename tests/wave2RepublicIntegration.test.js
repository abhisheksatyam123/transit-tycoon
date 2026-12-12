/**
 * Wave 2 Cross-Cutting Integration tests:
 *  1. Live Utility Overlays Wiring (`js/renderer/renderer.js` + `utilityOverlays.js`)
 *  2. `REALISTIC_REPUBLIC_SETTINGS` preset & `DEFAULT_SETTINGS.realisticConstruction` (`js/simulation/settings.js`)
 *  3. Day-1 Republic Deposit Generation (`js/simulation/game.js`)
 *  4. Winter Heating Demand & Happiness-to-Productivity Coupling (`js/simulation/citizenNeeds.js`)
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { flatGame } from './helpers.js';
import {
  DEFAULT_SETTINGS,
  REPUBLIC_MODE_SETTINGS,
  REALISTIC_REPUBLIC_SETTINGS,
  getSetting,
  setSetting,
} from '../js/simulation/settings.js';
import { getDepositStats } from '../js/simulation/deposits.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { computeCityHappiness } from '../js/simulation/cityServices.js';
import {
  isWinterMonth,
  happinessProductivityFactor,
  updateCitizenNeeds,
  creditShop,
  cityNeedsScore,
  townNeedsScore,
} from '../js/simulation/citizenNeeds.js';
import {
  toggleUtilityOverlay,
  getUtilityOverlayMode,
  drawUtilityOverlay,
} from '../js/renderer/layers/utilityOverlays.js';
import { BaseOverlayRenderer as Renderer } from '../js/renderer/baseOverlayRenderer.js';

function makeMockCanvas() {
  const fillTexts = [];
  let strokeCount = 0;
  let fillCount = 0;
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    setTransform() {},
    resetTransform() {},
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    transform() {},
    roundRect() {},
    createPattern: () => ({}),
    getImageData: (_x, _y, w, h) => ({ width: w || 1, height: h || 1, data: new Uint8ClampedArray(Math.max(1, (w || 1) * (h || 1) * 4)) }),
    createImageData: (w, h) => ({ width: w || 1, height: h || 1, data: new Uint8ClampedArray(Math.max(1, (w || 1) * (h || 1) * 4)) }),
    putImageData() {},
    save() {},
    restore() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    rect() {},
    clip() {},
    fill() { fillCount++; },
    stroke() { strokeCount++; },
    drawImage() {},
    translate() {},
    scale() {},
    rotate() {},
    setLineDash() {},
    fillText(txt) { fillTexts.push(String(txt)); },
    strokeText() {},
    measureText: (t) => ({ width: String(t).length * 6 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const canvas = {
    width: 640,
    height: 480,
    clientWidth: 640,
    clientHeight: 480,
    getContext: () => ctx,
  };
  ctx.canvas = canvas;
  return { canvas, ctx, fillTexts, getCounts: () => ({ fillCount, strokeCount }) };
}

describe('Wave 2.1: Live Utility Overlays Wiring in Renderer', () => {
  test('Renderer renders active utility overlays (power, water, storage, workforce) live in render()', () => {
    const g = flatGame(11);
    const s = g.state;
    setSetting(s, 'republicMode', true);
    setSetting(s, 'powerGrid', true);
    setSetting(s, 'waterNetwork', true);
    setSetting(s, 'workforce', true);
    setSetting(s, 'physicalResources', true);

    s.cityBuildings = [
      {
        id: 101,
        buildingId: 'steel_mill',
        originX: 16,
        originY: 16,
        stage: 3,
        jobs: 80,
        powerRatio: 0,
        waterRatio: 0,
        staffingRatio: 0,
        bottleneck: 'storage_full',
        storage: { steel: 100 },
      },
    ];

    const prevOffscreen = globalThis.OffscreenCanvas;
    const prevDoc = globalThis.document;
    const prevPath2D = globalThis.Path2D;
    globalThis.document = {
      createElement: () => makeMockCanvas().canvas,
    };
    globalThis.Path2D = class MockPath2D {
      moveTo() {}
      lineTo() {}
      closePath() {}
      rect() {}
      arc() {}
      addPath() {}
    };

    try {
      const mock = makeMockCanvas();
      const renderer = new Renderer(mock.canvas, g, { secondary: true, fixedView: true });
      renderer.camera.setViewport(640, 480);
      renderer.camera.centerOn(16, 16);
      renderer.overlay.colorGradeEnabled = false;

      // Off by default
      expect(getUtilityOverlayMode(renderer)).toBe(false);
      mock.fillTexts.length = 0;
      renderer.render(0.016);
      expect(mock.fillTexts).not.toContain('NO PWR');
      expect(mock.fillTexts).not.toContain('DRY');
      expect(mock.fillTexts).not.toContain('FULL');
      expect(mock.fillTexts).not.toContain('0% STAFF');

      // Power mode
      expect(toggleUtilityOverlay(renderer, 'power')).toBe('power');
      mock.fillTexts.length = 0;
      renderer.render(0.016);
      expect(mock.fillTexts).toContain('NO PWR');

      // Water mode
      expect(toggleUtilityOverlay(renderer, 'water')).toBe('water');
      mock.fillTexts.length = 0;
      renderer.render(0.016);
      expect(mock.fillTexts).toContain('DRY');

      // Storage mode
      expect(toggleUtilityOverlay(renderer, 'storage')).toBe('storage');
      mock.fillTexts.length = 0;
      renderer.render(0.016);
      expect(mock.fillTexts).toContain('FULL');

      // Workforce mode
      expect(toggleUtilityOverlay(renderer, 'workforce')).toBe('workforce');
      mock.fillTexts.length = 0;
      renderer.render(0.016);
      expect(mock.fillTexts).toContain('0% STAFF');

      // Toggle off
      expect(toggleUtilityOverlay(renderer, 'workforce')).toBe(false);
      mock.fillTexts.length = 0;
      renderer.render(0.016);
      expect(mock.fillTexts).not.toContain('0% STAFF');

      // Direct drawUtilityOverlay sanity
      expect(drawUtilityOverlay(mock.ctx, s, renderer.heights, { mode: 'power' })).toBe(1);
    } finally {
      globalThis.document = prevDoc;
      if (prevPath2D === undefined) delete globalThis.Path2D;
      else globalThis.Path2D = prevPath2D;
      if (prevOffscreen !== undefined) globalThis.OffscreenCanvas = prevOffscreen;
    }
  });
});

describe('Wave 2.2: REALISTIC_REPUBLIC_SETTINGS preset', () => {
  test('REALISTIC_REPUBLIC_SETTINGS extends REPUBLIC_MODE_SETTINGS with realisticConstruction & noInstantConstruction', () => {
    expect(DEFAULT_SETTINGS.realisticConstruction).toBe(false);
    expect(DEFAULT_SETTINGS.noInstantConstruction).toBe(false);
    expect(Object.isFrozen(REALISTIC_REPUBLIC_SETTINGS)).toBe(true);
    expect(REALISTIC_REPUBLIC_SETTINGS).toEqual({
      ...REPUBLIC_MODE_SETTINGS,
      realisticConstruction: true,
      noInstantConstruction: true,
      multiMaterialConstruction: true,
      physicalDispatch: true,
      trainAcceleration: 'realistic',
      gradients: true,
      gradualLoading: true,
      platformLength: true,
      stationLengthLoadingPenalty: true,
      pathCosts: true,
      physicalUtilityCorridors: true,
      railConstructionOffice: true,
    });
    for (const [k, v] of Object.entries(REALISTIC_REPUBLIC_SETTINGS)) {
      expect(Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, k)).toBe(true);
      expect(typeof v).toBe(typeof DEFAULT_SETTINGS[k]);
    }
  });

  test('Game.create applies REALISTIC_REPUBLIC_SETTINGS while keeping REPUBLIC_MODE_SETTINGS & Classic unchanged', () => {
    const realistic = Game.create({
      seed: 19,
      width: 48,
      height: 48,
      townCount: 1,
      industryCount: 1,
      settings: { ...REALISTIC_REPUBLIC_SETTINGS },
    });
    expect(getSetting(realistic.state, 'republicMode')).toBe(true);
    expect(getSetting(realistic.state, 'realisticConstruction')).toBe(true);
    expect(getSetting(realistic.state, 'noInstantConstruction')).toBe(true);

    const standardRep = Game.create({
      seed: 19,
      width: 48,
      height: 48,
      townCount: 1,
      industryCount: 1,
      settings: { ...REPUBLIC_MODE_SETTINGS },
    });
    expect(getSetting(standardRep.state, 'republicMode')).toBe(true);
    expect(getSetting(standardRep.state, 'realisticConstruction')).toBe(false);
    expect(getSetting(standardRep.state, 'noInstantConstruction')).toBe(false);

    const classic = Game.create({ seed: 19, width: 48, height: 48, townCount: 1, industryCount: 1 });
    expect(getSetting(classic.state, 'republicMode')).toBe(false);
    expect(getSetting(classic.state, 'realisticConstruction')).toBe(false);
    expect(getSetting(classic.state, 'noInstantConstruction')).toBe(false);
  });
});

describe('Wave 2.3: Day-1 Republic Deposit Generation', () => {
  test('Republic Mode maps generate real coal, iron, bauxite, and fertile deposits on Day 1', () => {
    const rep = Game.create({
      seed: 7,
      width: 64,
      height: 64,
      townCount: 2,
      industryCount: 2,
      settings: { ...REPUBLIC_MODE_SETTINGS },
    });
    const stats = getDepositStats(rep.state.map);
    expect(stats.coal.count).toBeGreaterThan(0);
    expect(stats.iron.count).toBeGreaterThan(0);
    expect(stats.bauxite.count).toBeGreaterThan(0);
    expect(stats.fertile.count).toBeGreaterThan(0);

    // Deterministic across runs with same seed
    const rep2 = Game.create({
      seed: 7,
      width: 64,
      height: 64,
      townCount: 2,
      industryCount: 2,
      settings: { ...REPUBLIC_MODE_SETTINGS },
    });
    expect(getDepositStats(rep2.state.map)).toEqual(stats);
  });

  test('Classic Mode maps stay untouched (zero deposits generated on Day 1)', () => {
    const classic = Game.create({ seed: 7, width: 64, height: 64, townCount: 2, industryCount: 2 });
    const stats = getDepositStats(classic.state.map);
    expect(stats.coal.count).toBe(0);
    expect(stats.iron.count).toBe(0);
    expect(stats.bauxite.count).toBe(0);
    expect(stats.fertile.count).toBe(0);
  });
});

describe('Wave 2.4: Winter Heating Demand & Happiness-to-Productivity Coupling', () => {
  test('isWinterMonth matches Nov=11, Dec=12, Jan=1, Feb=2, Mar=3 and rejects Apr..Oct', () => {
    for (const m of [11, 12, 1, 2, 3]) {
      expect(isWinterMonth(m)).toBe(true);
    }
    for (const m of [4, 5, 6, 7, 8, 9, 10]) {
      expect(isWinterMonth(m)).toBe(false);
    }
    expect(isWinterMonth(NaN)).toBe(false);
  });

  test('happinessProductivityFactor maps [0..100] to [0.5..1.0] with clamping', () => {
    expect(happinessProductivityFactor(0)).toBeCloseTo(0.5, 6);
    expect(happinessProductivityFactor(-20)).toBeCloseTo(0.5, 6);
    expect(happinessProductivityFactor(50)).toBeCloseTo(0.75, 6);
    expect(happinessProductivityFactor(100)).toBeCloseTo(1.0, 6);
    expect(happinessProductivityFactor(140)).toBeCloseTo(1.0, 6);
  });

  test('Republic Mode winter without heating lowers happiness/needs & productivityFactor; staffed coal power plant restores them', () => {
    const g = flatGame(42);
    g.state.towns = [];
    expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
    setSetting(g.state, 'republicMode', true);
    setSetting(g.state, 'citizenNeeds', true);
    setSetting(g.state, 'physicalResources', true);

    const res = placeCityBuilding(g.state, g.state.company, 'midrise_apts', 14, 21, 0);
    expect(res.ok).toBe(true);
    const shop = placeCityBuilding(g.state, g.state.company, 'corner_shop', 17, 21, 0);
    expect(shop.ok).toBe(true);
    creditShop(g.state, shop.building, 'packaged_food', 100);
    creditShop(g.state, shop.building, 'consumer_goods', 100);

    // 1) Summer month (July -> date.month = 6): no heating needed
    g.state.date.month = 6;
    const summerRec = updateCitizenNeeds(g.state);
    expect(summerRec.winter).toBe(false);
    expect(summerRec.heatingRatio).toBe(1);
    expect(summerRec.winterColdPenalty).toBe(0);
    expect(summerRec.healthPenalty).toBe(0);
    expect(cityNeedsScore(g.state)).toBe(100);
    expect(summerRec.productivityFactor).toBeCloseTo(1.0, 6);
    const summerHappiness = computeCityHappiness(g.state, { force: true });

    // 2) Winter month (January -> date.month = 0) with NO heating plant
    g.state.date.month = 0;
    const coldRec = updateCitizenNeeds(g.state);
    expect(coldRec.winter).toBe(true);
    expect(coldRec.heatingRatio).toBe(0);
    expect(coldRec.winterColdPenalty).toBeGreaterThan(0);
    expect(coldRec.healthPenalty).toBeGreaterThan(0);
    expect(cityNeedsScore(g.state)).toBeLessThan(100);
    expect(coldRec.productivityFactor).toBeLessThan(1.0);
    expect(coldRec.productivityFactor).toBeCloseTo(happinessProductivityFactor(cityNeedsScore(g.state)), 6);
    const coldHappiness = computeCityHappiness(g.state, { force: true });
    expect(coldHappiness.overall).toBeLessThan(summerHappiness.overall);

    // 3) Unfueled coal power plant (lastRan: false) does NOT provide heating
    const plant = {
      id: 901,
      buildingId: 'coal_power_plant',
      originX: 25,
      originY: 21,
      stage: 3,
      lastRan: false,
      staffingRatio: 1,
    };
    g.state.cityBuildings.push(plant);
    const unfueledRec = updateCitizenNeeds(g.state);
    expect(unfueledRec.heatingRatio).toBe(0);
    expect(unfueledRec.winterColdPenalty).toBeGreaterThan(0);

    // 4) Running & staffed coal power plant covers heating in winter (December -> date.month = 11)
    g.state.date.month = 11;
    plant.lastRan = true;
    plant.staffingRatio = 1;
    const warmRec = updateCitizenNeeds(g.state);
    expect(warmRec.winter).toBe(true);
    expect(warmRec.heatingRatio).toBe(1);
    expect(warmRec.winterColdPenalty).toBe(0);
    expect(warmRec.healthPenalty).toBe(0);
    expect(cityNeedsScore(g.state)).toBe(100);
    expect(warmRec.productivityFactor).toBeCloseTo(1.0, 6);
    const warmHappiness = computeCityHappiness(g.state, { force: true });
    expect(warmHappiness.overall).toBe(summerHappiness.overall);

    // 5) Unstaffed coal power plant (staffingRatio: 0) drops heatingRatio back to 0
    plant.staffingRatio = 0;
    const unstaffedRec = updateCitizenNeeds(g.state);
    expect(unstaffedRec.heatingRatio).toBe(0);
    expect(unstaffedRec.winterColdPenalty).toBeGreaterThan(0);
  });

  test('Classic / non-Republic mode stays 100% unchanged in winter months', () => {
    const g = flatGame(42);
    g.state.towns = [{ id: 1, name: 'Classicville', x: 15, y: 21, population: 100, houses: [{ x: 15, y: 21 }] }];
    expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
    setSetting(g.state, 'republicMode', false);
    setSetting(g.state, 'citizenNeeds', true);
    setSetting(g.state, 'physicalResources', true);

    const shop = placeCityBuilding(g.state, g.state.company, 'corner_shop', 17, 21, 0);
    expect(shop.ok).toBe(true);
    creditShop(g.state, shop.building, 'packaged_food', 100);
    creditShop(g.state, shop.building, 'consumer_goods', 100);

    g.state.date.month = 0; // January
    const rec = updateCitizenNeeds(g.state);
    expect('heatingRatio' in rec).toBe(false);
    expect('productivityFactor' in rec).toBe(false);
    expect('winterColdPenalty' in rec).toBe(false);
    expect(cityNeedsScore(g.state)).toBe(100);
    expect(townNeedsScore(g.state, 1)).toBe(100);
  });
});

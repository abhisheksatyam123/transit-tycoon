import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { resolveParallelPolePlacement, drawParallelLightPole, drawParallelLightPolePools } from '../js/renderer/layers/lightPoles.js';
import { drawWarmEmissivePools, drawTimeOfDayColorGrade } from '../js/renderer/layers/colorGradePass.js';
import { drawNightBuildingLights, drawWeatherParticles, drawDaytimeCloudShadows, drawSunlitAirLife } from '../js/renderer/layers/atmosphere.js';
import { drawWaterLife } from '../js/renderer/layers/waterLife.js';
import { drawAircraftLayer, pruneAir } from '../js/renderer/layers/air.js';
import { Smoke, KIND_DARK, KIND_WAKE } from '../js/renderer/particles.js';
import { VehicleFx, setReduceMotion, isReduceMotion, setFxOn, isFxOn } from '../js/renderer/vehicleFx.js';
import { Gpu2DRenderer as Renderer } from '../js/gpu2d/Gpu2DRenderer.js';
import { sampleTimeOfDayGrade } from '../js/renderer/timeOfDayGrade.js';

function createMockCtx(width = 800, height = 600) {
  const ops = [];
  const fills = [];
  const strokes = [];
  const gradients = [];
  const rects = [];
  const ellipses = [];
  const arcs = [];
  const lineWidths = [];
  const stack = [];
  const ctx = {
    canvas: { width, height },
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    imageSmoothingEnabled: true,
    save() {
      stack.push({
        gco: this.globalCompositeOperation,
        alpha: this.globalAlpha,
        fill: this.fillStyle,
        stroke: this.strokeStyle,
        lw: this.lineWidth,
      });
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
    setTransform() {},
    scale() {},
    translate() {},
    transform() {},
    clip() {},
    beginPath() { ops.push(['beginPath']); },
    closePath() { ops.push(['closePath']); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    quadraticCurveTo() {},
    arc(x, y, r) {
      arcs.push({ x, y, r, fillStyle: this.fillStyle, alpha: this.globalAlpha });
      ops.push(['arc', x, y, r]);
    },
    ellipse(x, y, rx, ry) {
      ellipses.push({ x, y, rx, ry, strokeStyle: this.strokeStyle, fillStyle: this.fillStyle });
      ops.push(['ellipse', x, y, rx, ry]);
    },
    fill() {
      fills.push(this.fillStyle);
      ops.push(['fill', this.fillStyle, this.globalCompositeOperation]);
    },
    stroke() {
      strokes.push(this.strokeStyle);
      lineWidths.push(this.lineWidth);
      ops.push(['stroke', this.strokeStyle, this.lineWidth]);
    },
    fillRect(x, y, w, h) {
      fills.push(this.fillStyle);
      rects.push({ x, y, w, h, fillStyle: this.fillStyle, gco: this.globalCompositeOperation });
      ops.push(['fillRect', x, y, w, h]);
    },
    drawImage() { ops.push(['drawImage']); },
    createLinearGradient(x0, y0, x1, y1) {
      const g = { type: 'linear', x0, y0, x1, y1, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    },
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
      const g = { type: 'radial', x0, y0, r0, x1, y1, r1, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    },
  };
  return { ctx, ops, fills, strokes, gradients, rects, ellipses, arcs, lineWidths };
}

function makeMap(W = 10, H = 10, fillTerrain = 'grass') {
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
let savedFxOn = true;

beforeEach(() => {
  savedReduceMotion = isReduceMotion();
  savedFxOn = isFxOn();
  setReduceMotion(false);
  setFxOn(true);
});

afterEach(() => {
  setReduceMotion(savedReduceMotion);
  setFxOn(savedFxOn);
});

describe('Wave 34: Urban streetlamps, emissive pools, tail-lights, signal halos & window panes', () => {
  test('lightPoles places urban single-tile streetlamps on paved roads next to city/house/station on checkerboard', () => {
    const map = makeMap(8, 8, 'grass');
    // Paved road along y=3, x=2..5 (isolated single lane)
    for (let x = 2; x <= 5; x++) {
      map.tiles[3 * 8 + x].road = 10; // E-W straight
      map.tiles[3 * 8 + x].roadType = 'avenue';
    }
    // Adjacent house at (2, 2) and city at (4, 2)
    map.tiles[2 * 8 + 2].building = { type: 'house' };
    map.tiles[2 * 8 + 4].building = { type: 'city', stage: 3 };

    // (2,3): x+y = 5 (odd) -> null
    expect(resolveParallelPolePlacement(map, 2, 3)).toBeNull();
    // (3,3): x+y = 6 (even), neighbor (2,2) is diagonal so check direct 4-neighbor: (3,2) has no building!
    expect(resolveParallelPolePlacement(map, 3, 3)).toBeNull();
    // Put station at (3,2) -> now (3,3) has adjacent station and (3+3)&1 === 0
    map.tiles[2 * 8 + 3].building = { type: 'station' };
    const p33 = resolveParallelPolePlacement(map, 3, 3);
    expect(p33).not.toBeNull();
    expect(p33.urban).toBe(true);

    const { ctx } = createMockCtx();
    const drawn = drawParallelLightPole(ctx, map.tiles[3 * 8 + 3], map, 3, 3, 0, 0, null, 0.9);
    expect(drawn).not.toBeNull();
    expect(drawn.postH).toBeCloseTo(14 * 0.9, 4);

    const pools = drawParallelLightPolePools(ctx, map, null, { x0: 0, x1: 7, y0: 0, y1: 7 }, 0.9, () => true);
    expect(pools).toBeGreaterThanOrEqual(2);
  });

  test('colorGradePass boosts drawRadialLightPool, house/city/station pools, tail-lights, and signal halos', () => {
    const map = makeMap(10, 10, 'grass');
    map.tiles[2 * 10 + 3].building = { type: 'house' };
    map.tiles[4 * 10 + 4].building = { type: 'city', stage: 3, w: 1, h: 1 };
    map.tiles[5 * 10 + 5].building = { type: 'station', id: 1 };
    map.tiles[6 * 10 + 6].rail = 10;
    map.tiles[6 * 10 + 6].signal = { type: 'block', aspect: 'red' };
    map.tiles[6 * 10 + 7].rail = 10;
    map.tiles[6 * 10 + 7].signal = { type: 'block', aspect: 'amber' };
    map.tiles[6 * 10 + 8].rail = 10;
    map.tiles[6 * 10 + 8].signal = { type: 'block', aspect: 'green' };

    const state = {
      map,
      vehicles: [
        { id: 1, kind: 'train', state: 'running', x: 3.5, y: 3.5, ang: 0 },
      ],
    };
    const grade = sampleTimeOfDayGrade(0.0);
    const { ctx, gradients } = createMockCtx();
    const res = drawWarmEmissivePools(ctx, state, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, grade, null, 10);
    expect(res.poolsDrawn).toBeGreaterThan(0);

    // Boosted radial pool stops: 0.52, 0.26 at 0.32, 0.09 at 0.65
    const firstRadial = gradients.find((g) => g.type === 'radial');
    expect(firstRadial).toBeDefined();
    expect(firstRadial.stops[1][0]).toBe(0.32);
    expect(firstRadial.stops[2][0]).toBe(0.65);

    // Tail-light red (239, 68, 68) and signal amber (245, 158, 11) and green (34, 197, 94)
    const allStops = gradients.flatMap((g) => g.stops.map((s) => s[1]));
    expect(allStops.some((c) => c.includes('239, 68, 68'))).toBe(true);
    expect(allStops.some((c) => c.includes('245, 158, 11'))).toBe(true);
    expect(allStops.some((c) => c.includes('34, 197, 94'))).toBe(true);
  });

  test('atmosphere drawNightBuildingLights renders crisp 2.6x2.0 fillRect window panes inside radial haloFill', () => {
    const map = makeMap(6, 6, 'grass');
    map.tiles[2 * 6 + 2].building = { type: 'house' };
    map.tiles[3 * 6 + 3].building = { type: 'city', stage: 3, floors: 3 };
    const { ctx, rects, arcs } = createMockCtx();
    drawNightBuildingLights(ctx, map, null, { x0: 0, x1: 5, y0: 0, y1: 5 }, 0.85, {});
    expect(arcs.length).toBeGreaterThan(0); // radial haloFill
    expect(rects.some((r) => r.w === 2.6 && r.h === 2.0)).toBe(true);
  });
});

describe('Wave 34: Weather-coupled grading, rain splashes, wet sheen & parallax snow', () => {
  test('drawTimeOfDayColorGrade damps keyAlpha and adds cool overcast multiply glaze during rain/snow/fog/blizzard', () => {
    const midday = sampleTimeOfDayGrade(13.0);
    const clearRec = createMockCtx();
    const rainRec = createMockCtx();

    const clearRes = drawTimeOfDayColorGrade(clearRec.ctx, midday, { width: 800, height: 600 }, { kind: 'clear', intensity: 0, fade: 1 });
    const rainRes = drawTimeOfDayColorGrade(rainRec.ctx, midday, { width: 800, height: 600 }, { kind: 'rain', intensity: 1.0, fade: 1.0 });

    expect(rainRes.layers).toBe(clearRes.layers + 1);
    expect(rainRec.fills.some((f) => typeof f === 'string' && f.includes('168, 186, 208'))).toBe(true);

    // keyAlpha damped by 1 - 0.55 * 1.0 = 0.45
    const clearKeyStop = clearRec.gradients[0].stops[0][1];
    const rainKeyStop = rainRec.gradients[0].stops[0][1];
    const alphaOf = (c) => Number(/rgba\([^)]*,\s*([0-9.]+)\)/.exec(c)[1]);
    expect(alphaOf(rainKeyStop)).toBeLessThan(alphaOf(clearKeyStop));
  });

  test('drawWeatherParticles splits rain into 2 depth layers + ground splashes and snow into 2 parallax layers', () => {
    const rainRec = createMockCtx(800, 600);
    drawWeatherParticles(rainRec.ctx, { kind: 'rain', intensity: 0.8, fade: 1 }, 20, 800, 600, false);
    expect(rainRec.lineWidths).toContain(0.9);
    expect(rainRec.lineWidths).toContain(1.5);
    expect(rainRec.ellipses.length).toBeGreaterThan(0);
    expect(rainRec.ellipses.every((e) => e.y >= 600 * 0.2)).toBe(true);

    const snowRec = createMockCtx(800, 600);
    drawWeatherParticles(snowRec.ctx, { kind: 'snow', intensity: 0.8, fade: 1 }, 20, 800, 600, false);
    const radii = snowRec.arcs.map((a) => a.r);
    expect(radii.some((r) => r >= 0.9 && r <= 1.45)).toBe(true);
    expect(radii.some((r) => r >= 2.0 && r <= 3.05)).toBe(true);
  });

  test('drawWarmEmissivePools elongates headlight cones by 1.25x and adds pole wet reflection streaks in rain', () => {
    const map = makeMap(8, 8, 'grass');
    map.tiles[3 * 8 + 2].road = 10;
    map.tiles[3 * 8 + 2].roadType = 'avenue';
    map.tiles[4 * 8 + 2].road = 10;
    map.tiles[4 * 8 + 2].roadType = 'avenue';
    const state = {
      map,
      vehicles: [{ id: 1, kind: 'road', state: 'running', x: 2.5, y: 3.5, ang: 0 }],
    };
    const grade = sampleTimeOfDayGrade(0.0);
    const dryRec = createMockCtx();
    const wetRec = createMockCtx();

    drawWarmEmissivePools(dryRec.ctx, state, null, { x0: 0, x1: 7, y0: 0, y1: 7 }, grade, null, 10, {
      weather: { kind: 'clear', intensity: 0, fade: 1 },
    });
    drawWarmEmissivePools(wetRec.ctx, state, null, { x0: 0, x1: 7, y0: 0, y1: 7 }, grade, null, 10, {
      weather: { kind: 'rain', intensity: 0.9, fade: 1 },
    });

    const dryCone = dryRec.gradients.find((g) => g.type === 'linear');
    const wetCone = wetRec.gradients.find((g) => g.type === 'linear');
    const lenOf = (g) => Math.hypot(g.x1 - g.x0, g.y1 - g.y0);
    expect(lenOf(wetCone)).toBeCloseTo(lenOf(dryCone) * 1.25, 2);
    expect(wetRec.strokes.some((s) => typeof s === 'string' && s.includes('224, 161, 43'))).toBe(true);
  });
});

describe('Wave 34: Dynamic water life, golden-hour horizon glow & feathered cloud shadows', () => {
  test('waterLife draws shallow rim, under-bridge shadow, 2-phase surf, moon glints & river flow wavelets', () => {
    const map = makeMap(6, 6, 'water');
    map.tiles[1 * 6 + 1].terrain = 'grass';
    map.tiles[2 * 6 + 2].bridgeDeck = 1;
    map.tiles[3 * 6 + 3].river = 2;

    const nightGrade = sampleTimeOfDayGrade(0.0);
    const rec = createMockCtx();
    drawWaterLife(rec.ctx, map, null, { x0: 0, x1: 5, y0: 0, y1: 5 }, 25, nightGrade, false);

    expect(rec.fills.some((f) => typeof f === 'string' && f.includes('10, 24, 48'))).toBe(true); // under-bridge shadow
    expect(rec.strokes.some((s) => typeof s === 'string' && s.includes('94, 210, 224'))).toBe(true); // shallow rim
    expect(rec.strokes.some((s) => typeof s === 'string' && s.includes('196, 232, 250'))).toBe(true); // receding wash
    expect(rec.strokes.some((s) => typeof s === 'string' && s.includes('232, 246, 255'))).toBe(true); // surf crest
    expect(rec.fills.some((f) => typeof f === 'string' && f.includes('210, 228, 252'))).toBe(true); // night moon glints
  });

  test('drawDaytimeCloudShadows uses radial gradients and drawTimeOfDayColorGrade adds horizon sun-bloom at golden hour', () => {
    const map = makeMap(12, 12, 'grass');
    const cloudRec = createMockCtx();
    const count = drawDaytimeCloudShadows(cloudRec.ctx, map, null, { x0: 0, x1: 11, y0: 0, y1: 11 }, 40, false);
    expect(count).toBeGreaterThanOrEqual(2);
    expect(cloudRec.gradients.some((g) => g.type === 'radial')).toBe(true);

    const golden = sampleTimeOfDayGrade(17.5);
    const gradeRec = createMockCtx();
    const res = drawTimeOfDayColorGrade(gradeRec.ctx, golden, { width: 800, height: 600 });
    expect(res.layers).toBe(5); // 4 base + 1 horizon sun-bloom
    expect(gradeRec.gradients.filter((g) => g.type === 'radial').length).toBe(2); // sun-bloom + vignette
  });
});

describe('Wave 34: Heading-aligned ship wakes, ember smoke, contrails/nav lights & V-flock birds', () => {
  test('VehicleFx + Smoke render V-shaped ship wake, wind advection & night ember tint on KIND_DARK', () => {
    const smoke = new Smoke();
    const vfx = new VehicleFx();
    vfx.begin([], 10, 1);
    const shipSeg = { part: 'ship', _run: true, x: 2, y: 2, ang: 0.4, _info: { id: 9, kind: 'ship', state: 'running', speed: 0.2 } };
    for (let i = 0; i < 8 && smoke.count === 0; i++) {
      vfx.segment(smoke, shipSeg, 100, 100, true);
    }
    expect(smoke.count).toBe(1);
    expect(smoke.kind[0]).toBe(KIND_WAKE);

    smoke.add(120, 120, 3, KIND_DARK, 2.0, 0, -5);
    const rec = createMockCtx();
    smoke.draw(rec.ctx, 0.1, null, { windX: 10, windY: 2, nightEmissive: 0.9 });
    expect(rec.strokes.some((s) => s === '#e0f2fe')).toBe(true); // V-shaped chevron stroke
    expect(rec.fills.some((f) => f === '#fb923c')).toBe(true); // night ember base tint
  });

  test('drawAircraftLayer draws contrails for high-altitude jets and night nav dots + strobe', () => {
    const seg = { _vid: 42, _model: 'air_jet', _alt: 0.85, x: 5, y: 5, dir: 2 };
    const toScreen = (x, y) => ({ x: x * 32, y: y * 16 });
    const rec1 = createMockCtx();
    const rec2 = createMockCtx();
    const prevDoc = globalThis.document;
    globalThis.document = {
      createElement() {
        const ctx = createMockCtx(64, 32).ctx;
        return { width: 64, height: 32, getContext: () => ctx };
      },
    };
    try {
      drawAircraftLayer(rec1.ctx, [seg], toScreen, -1, { emissiveStrength: 0.8, tick: 0 });
      seg.x = 6;
      drawAircraftLayer(rec2.ctx, [seg], toScreen, -1, { emissiveStrength: 0.8, tick: 6 });
      expect(rec2.strokes.some((st) => typeof st === 'string' && st.includes('240, 248, 255'))).toBe(true);
      expect(rec2.fills.some((f) => f === '#ef4444')).toBe(true);
      expect(rec2.fills.some((f) => f === '#22c55e')).toBe(true);
      expect(rec2.fills.some((f) => f === '#ffffff')).toBe(true);
    } finally {
      pruneAir(new Set());
      globalThis.document = prevDoc;
    }
  });

  test('drawSunlitAirLife draws 2 V-formations (8 birds) and skips motes when weather is not clear', () => {
    const clearRec = createMockCtx(800, 600);
    const clearDrawn = drawSunlitAirLife(clearRec.ctx, 30, 800, 600, false, { kind: 'clear' });
    expect(clearDrawn).toBe(14 + 8);
    expect(clearRec.fills.some((f) => typeof f === 'string' && f.includes('255, 246, 212'))).toBe(true);

    const cloudyRec = createMockCtx(800, 600);
    const cloudyDrawn = drawSunlitAirLife(cloudyRec.ctx, 30, 800, 600, false, { kind: 'cloudy' });
    expect(cloudyDrawn).toBe(8);
    expect(cloudyRec.fills.some((f) => typeof f === 'string' && f.includes('255, 246, 212'))).toBe(false);
  });

  test('Renderer class is constructible and exposes render()', () => {
    expect(typeof Renderer.prototype.render).toBe('function');
  });
});

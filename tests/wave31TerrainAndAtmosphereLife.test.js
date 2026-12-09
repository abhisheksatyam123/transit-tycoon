import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { TERRAIN, FACES } from '../js/renderer/palette.js';
import { drawGround } from '../js/renderer/layers/terrain.js';
import { GroundCache } from '../js/renderer/groundCache.js';
import { drawWaterLife } from '../js/renderer/layers/waterLife.js';
import { drawObject, drawForestFloorUndergrowth, drawWinterFrostCap } from '../js/renderer/layers/objects.js';
import { sampleTimeOfDayGrade } from '../js/renderer/timeOfDayGrade.js';
import { drawTimeOfDayColorGrade } from '../js/renderer/layers/colorGradePass.js';
import { drawAtmosphereOverlay } from '../js/renderer/layers/atmosphere.js';
import { setWinterBlend, getWinterBlend } from '../js/renderer/svg/infrastructure/groundSvg.js';
import { setReduceMotion, isReduceMotion } from '../js/renderer/vehicleFx.js';

function createMockCtx(width = 800, height = 600) {
  const ops = [];
  const fills = [];
  const strokes = [];
  const stack = [];
  const gradients = [];
  const ctx = {
    canvas: { width, height },
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    imageSmoothingEnabled: true,
    save() {
      stack.push({ gco: this.globalCompositeOperation, alpha: this.globalAlpha, fill: this.fillStyle, stroke: this.strokeStyle });
      ops.push(['save']);
    },
    restore() {
      const s = stack.pop();
      if (s) {
        this.globalCompositeOperation = s.gco;
        this.globalAlpha = s.alpha;
        this.fillStyle = s.fill;
        this.strokeStyle = s.stroke;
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
    arc(x, y, r) { ops.push(['arc', x, y, r, this.fillStyle]); },
    quadraticCurveTo() {},
    ellipse() {},
    fill() {
      fills.push(this.fillStyle);
      ops.push(['fill', this.fillStyle, this.globalCompositeOperation]);
    },
    stroke() {
      strokes.push(this.strokeStyle);
      ops.push(['stroke', this.strokeStyle, this.globalCompositeOperation]);
    },
    fillRect(x, y, w, h) {
      fills.push(this.fillStyle);
      ops.push(['fillRect', x, y, w, h, this.fillStyle, this.globalCompositeOperation]);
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
  return { ctx, ops, fills, strokes, gradients };
}

function makeMockMap(W = 10, H = 10, fillTerrain = 'grass') {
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


function withMockDocument(fn) {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement() {
      const ctx = createMockCtx(64, 32).ctx;
      return { width: 64, height: 32, getContext: () => ctx };
    },
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
  }
}

function withNoMathRandom(fn) {
  const orig = Math.random;
  Math.random = () => { throw new Error('Math.random must not be called in renderer'); };
  try {
    return fn();
  } finally {
    Math.random = orig;
  }
}

let savedWinter = 0;
let savedReduceMotion = false;

beforeEach(() => {
  savedWinter = getWinterBlend();
  savedReduceMotion = isReduceMotion();
  setWinterBlend(0);
  setReduceMotion(false);
});

afterEach(() => {
  setWinterBlend(savedWinter);
  setReduceMotion(savedReduceMotion);
});

describe('Wave 31 palette & terrain richness', () => {
  test('palette enriches water, snow, grass, and forest with distinct highlight/shadow tones', () => {
    expect(TERRAIN.water.length).toBe(4);
    expect(new Set(TERRAIN.water).size).toBe(4);
    expect(TERRAIN.snow.length).toBe(4);
    expect(FACES.snow.length).toBe(2);
    expect(TERRAIN.grass.length).toBe(4);
    expect(TERRAIN.forest.length).toBe(4);
  });

  test('terrain.js draws snow drift shadow on SE slopes, frost-rim, and ivory crest flecks without Math.random', () => {
    const map = makeMockMap(6, 6, 'snow');
    map.tiles[2 * 6 + 2].height = 2;
    const snap = JSON.stringify(map);
    const { ctx, fills, strokes } = createMockCtx();

    withMockDocument(() => withNoMathRandom(() => {
      // SE-facing slope: N=3, E=1, S=1, W=2
      drawGround(ctx, map, 2, 2, 100, 100, 0, [3, 1, 1, 2], null, 0.85);
    }));

    expect(JSON.stringify(map)).toBe(snap);
    expect(fills.some((f) => typeof f === 'string' && f.includes('116, 146, 182'))).toBe(true); // SE cool blue-slate drift shadow
    expect(fills.some((f) => typeof f === 'string' && f.includes('252, 250, 244'))).toBe(true); // ivory crest flecks
    expect(strokes.some((s) => typeof s === 'string' && s.includes('232, 242, 252'))).toBe(true); // frost-rim highlight
  });

  test('terrain.js draws contact AO under buildings and verges along roads/rails', () => {
    const map = makeMockMap(6, 6, 'grass');
    map.tiles[2 * 6 + 2].building = { type: 'house', level: 1 };
    map.tiles[3 * 6 + 3].road = 5;

    const recB = createMockCtx();
    const recR = createMockCtx();
    withMockDocument(() => {
      drawGround(recB.ctx, map, 2, 2, 100, 100, 0, [0, 0, 0, 0], null, 0);
      drawGround(recR.ctx, map, 3, 3, 100, 100, 0, [0, 0, 0, 0], null, 0);
    });
    expect(recB.fills.some((f) => typeof f === 'string' && f.includes('18, 26, 38'))).toBe(true);
    expect(recR.strokes.some((s) => typeof s === 'string' && s.includes('72, 62, 46'))).toBe(true);
  });

  test('terrain.js applies 2-tile land-distance deep-water vs coastal shallow tinting', () => {
    const map = makeMockMap(9, 9, 'water');
    map.tiles[0].terrain = 'grass'; // land at (0,0)

    const coastal = createMockCtx(); // (1,1) is 1 tile from (0,0)
    const mid = createMockCtx(); // (2,2) is 2 tiles from (0,0)
    const deep = createMockCtx(); // (6,6) is >2 tiles from any land
    const prevPath2D = globalThis.Path2D;
    globalThis.Path2D = class MockPath2D { constructor(d) { this.d = d; } };
    try {
      withMockDocument(() => {
        drawGround(coastal.ctx, map, 1, 1, 100, 100, 0, [0, 0, 0, 0], null, 0);
        drawGround(mid.ctx, map, 2, 2, 100, 100, 0, [0, 0, 0, 0], null, 0);
        drawGround(deep.ctx, map, 6, 6, 100, 100, 0, [0, 0, 0, 0], null, 0);
      });
    } finally {
      if (prevPath2D === undefined) delete globalThis.Path2D;
      else globalThis.Path2D = prevPath2D;
    }
    // Wave 39 smooth corner-interpolated bathymetry in groundSvg.js: coastal > mid > deep luminance
    const parseRgb = (s) => {
      if (typeof s !== 'string') return null;
      const m = s.match(/^rgb\((\d+),(\d+),(\d+)\)$/);
      if (m) return [+m[1], +m[2], +m[3]];
      if (/^#[0-9a-f]{6}$/i.test(s)) return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
      return null;
    };
    const cRgb = parseRgb(coastal.fills[0]);
    const mRgb = parseRgb(mid.fills[0]);
    const dRgb = parseRgb(deep.fills[0]);
    expect(cRgb).not.toBeNull();
    expect(mRgb).not.toBeNull();
    expect(dRgb).not.toBeNull();
    expect(cRgb[0] + cRgb[1]).toBeGreaterThan(mRgb[0] + mRgb[1]);
    expect(mRgb[0] + mRgb[1]).toBeGreaterThan(dRgb[0] + dRgb[1]);
  });

  test('groundCache signature detects terrain changes in 2-tile halo for deep-water tinting', () => {
    const map = makeMockMap(32, 32, 'water');
    const heights = { data: new Float32Array(33 * 33), cw: 33 };
    const cache = new GroundCache();
    cache.reset(map, heights);
    const sig1 = cache.signature(1, 1); // chunk (1,1) starts at x=16,y=16
    map.tiles[16 * 32 + 14].terrain = 'grass'; // 2 tiles west of chunk (1,1)
    const sig2 = cache.signature(1, 1);
    expect(sig2).not.toBe(sig1);
  });
});

describe('Wave 31 waterLife layer', () => {
  test('culls to camera range, dims at night, modulates with keyAngleRad, and respects reduceMotion', () => {
    const map = makeMockMap(12, 12, 'water');
    map.tiles[3 * 12 + 3].terrain = 'grass'; // land next to (3,4) and (4,3)
    const snap = JSON.stringify(map);

    const dayGrade = sampleTimeOfDayGrade(13.0);
    const nightGrade = sampleTimeOfDayGrade(0.0);

    const dayRec = createMockCtx();
    const dayRes = withNoMathRandom(() => drawWaterLife(dayRec.ctx, map, null, { x0: 2, y0: 2, x1: 6, y1: 6 }, 12, dayGrade, false));
    expect(dayRes.waterTilesDrawn).toBe(24); // 5x5=25 minus 1 land tile
    expect(dayRes.foamEdgesDrawn).toBeGreaterThan(0);
    expect(dayRes.sparklesDrawn).toBeGreaterThan(0);
    expect(JSON.stringify(map)).toBe(snap);

    const nightRec = createMockCtx();
    drawWaterLife(nightRec.ctx, map, null, { x0: 2, y0: 2, x1: 6, y1: 6 }, 12, nightGrade, false);
    const dayGlint = dayRec.fills.find((f) => f.includes('254, 246, 212'));
    const nightGlint = nightRec.fills.find((f) => f.includes('254, 246, 212'));
    const alphaOf = (c) => Number(/rgba\([^)]*,\s*([0-9.]+)\)/.exec(c)[1]);
    expect(alphaOf(dayGlint)).toBeGreaterThan(alphaOf(nightGlint));

    // reduceMotion stays static across different ticks
    const rm1 = createMockCtx();
    const rm2 = createMockCtx();
    drawWaterLife(rm1.ctx, map, null, { x0: 2, y0: 2, x1: 6, y1: 6 }, 10, dayGrade, true);
    drawWaterLife(rm2.ctx, map, null, { x0: 2, y0: 2, x1: 6, y1: 6 }, 77, dayGrade, true);
    expect(rm1.ops).toEqual(rm2.ops);
  });
});

describe('Wave 31 forest floor & winter frost in objects.js', () => {
  test('draws forest-floor undergrowth & dappled shadow and winter frost cap when winterBlend > 0', () => {
    const tile = { terrain: 'forest', height: 1, trees: 2, road: 0, rail: 0, building: null };
    const recSummer = createMockCtx();
    withNoMathRandom(() => {
      drawForestFloorUndergrowth(recSummer.ctx, tile, 4, 4, 120, 120, 12345, 0);
    });
    expect(recSummer.fills.some((f) => f.includes('18, 34, 16'))).toBe(true); // dappled shadow
    expect(recSummer.fills.some((f) => f.includes('62, 112, 38'))).toBe(true); // fern/moss

    const recWinter = createMockCtx();
    withNoMathRandom(() => {
      drawForestFloorUndergrowth(recWinter.ctx, tile, 4, 4, 120, 120, 12345, 0.85);
      drawWinterFrostCap(recWinter.ctx, 120, 120, 12345, 0.85);
    });
    expect(recWinter.fills.some((f) => f.includes('226, 238, 250'))).toBe(true); // snow-drifted floor
    expect(recWinter.fills.some((f) => f.includes('238, 246, 254'))).toBe(true); // winter frost cap

    // drawObject integration on forest tile with winterBlend > 0
    const prevWb = getWinterBlend();
    setWinterBlend(0.85);
    try {
      const map = makeMockMap(6, 6, 'forest');
      const objRec = createMockCtx();
      withMockDocument(() => withNoMathRandom(() => {
        drawObject(objRec.ctx, map.tiles[2 * 6 + 2], 2, 2, 100, 100, () => null, () => false, () => false);
      }));
      expect(objRec.fills.some((f) => typeof f === 'string' && f.includes('226, 238, 250'))).toBe(true);
      expect(objRec.fills.some((f) => typeof f === 'string' && f.includes('238, 246, 254'))).toBe(true);
    } finally {
      setWinterBlend(prevWb);
    }
  });
});

describe('Wave 31 daytime split-tone warmth & cloud shadows', () => {
  test('timeOfDayGrade lifts morning and midday keyAlpha and vignetteAlpha with warm key vs cool ambient', () => {
    const morning = sampleTimeOfDayGrade(9.0);
    expect(morning.keyAlpha).toBeCloseTo(0.22, 6);
    expect(morning.vignetteAlpha).toBeCloseTo(0.09, 6);
    expect(morning.keyLightRgb[0]).toBeGreaterThan(morning.keyLightRgb[2]);
    expect(morning.ambientRgb[2]).toBeGreaterThan(morning.ambientRgb[0]);

    const midday = sampleTimeOfDayGrade(13.0);
    expect(midday.keyAlpha).toBeCloseTo(0.16, 6);
    expect(midday.vignetteAlpha).toBeCloseTo(0.08, 6);
    expect(midday.keyLightRgb[0]).toBeGreaterThan(midday.keyLightRgb[2]);
    expect(midday.ambientRgb[2]).toBeGreaterThan(midday.ambientRgb[0]);
  });

  test('colorGradePass adds directional warm sun-lift stop when emissiveStrength < 0.35', () => {
    const midday = sampleTimeOfDayGrade(13.0);
    const night = sampleTimeOfDayGrade(0.0);
    const dayRec = createMockCtx();
    const nightRec = createMockCtx();

    const dayRes = drawTimeOfDayColorGrade(dayRec.ctx, midday, { width: 800, height: 600 });
    const nightRes = drawTimeOfDayColorGrade(nightRec.ctx, night, { width: 800, height: 600 });

    expect(dayRes).toEqual({ applied: true, layers: 4 });
    // Wave 38 adds nocturnal directional lunar rim-light sheen layer at night (emissive > 0.45)
    expect(nightRes).toEqual({ applied: true, layers: 5 });
    // Daytime linear key gradient includes extra 0.24 warm sun-lift stop
    expect(dayRec.gradients[0].stops.length).toBe(4);
    expect(nightRec.gradients[0].stops.length).toBe(3);
  });

  test('atmosphere draws drifting cloud shadows and sunlit air life in clear daytime only', () => {
    const map = makeMockMap(16, 16, 'grass');
    const game = { state: { tick: 80, seed: 1, climate: 'temperate', month: 6, map } };
    const snap = JSON.stringify(game);

    const dayRec = createMockCtx(800, 600);
    withNoMathRandom(() => {
      drawAtmosphereOverlay(dayRec.ctx, game, null, { x0: 0, y0: 0, x1: 15, y1: 15 }, {
        width: 800,
        height: 600,
        dayNight: true,
        weather: true,
        nightDarkness: 0,
      });
    });
    expect(JSON.stringify(game)).toBe(snap);
    // Cloud shadows use rgba(24, 40, 68, 0.06..0.09)
    expect(dayRec.fills.some((f) => typeof f === 'string' && f.includes('24, 40, 68'))).toBe(true);
    // Sunlit air motes & distant bird silhouettes
    expect(dayRec.fills.some((f) => typeof f === 'string' && f.includes('255, 246, 212'))).toBe(true);
    expect(dayRec.strokes.some((s) => typeof s === 'string' && s.includes('38, 52, 74'))).toBe(true);

    // Skips cloud shadows & sunlit motes at night
    const nightRec = createMockCtx(800, 600);
    drawAtmosphereOverlay(nightRec.ctx, game, null, { x0: 0, y0: 0, x1: 15, y1: 15 }, {
      width: 800,
      height: 600,
      dayNight: true,
      weather: true,
      nightDarkness: 0.85,
    });
    expect(nightRec.fills.some((f) => typeof f === 'string' && f.includes('24, 40, 68'))).toBe(false);

    // Skips sunlit motes & birds under reduceMotion
    const prevRm = isReduceMotion();
    setReduceMotion(true);
    try {
      const rmRec = createMockCtx(800, 600);
      drawAtmosphereOverlay(rmRec.ctx, game, null, { x0: 0, y0: 0, x1: 15, y1: 15 }, {
        width: 800,
        height: 600,
        dayNight: true,
        weather: true,
        nightDarkness: 0,
      });
      expect(rmRec.fills.some((f) => typeof f === 'string' && f.includes('255, 246, 212'))).toBe(false);
      expect(rmRec.strokes.some((s) => typeof s === 'string' && s.includes('38, 52, 74'))).toBe(false);
    } finally {
      setReduceMotion(prevRm);
    }
  });
});

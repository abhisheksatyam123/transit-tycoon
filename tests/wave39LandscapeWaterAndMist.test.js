import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

import {
  GROUND_COLORS,
  WATER,
  TUNDRA_OUTER_HEX,
  TUNDRA_INNER_HEX,
  WINTER_FROST_HEX,
  arcticFrostlineEcotone,
  cornerBiomeColor,
  waterCornerDepth,
  blendWinterRgb,
  drawVectorGround,
  setGroundStyle,
  groundStyle,
  getWinterBlend,
  setWinterBlend,
  getSeason,
  setSeason,
  meadowNoise,
  valueNoise,
} from '../js/renderer/svg/infrastructure/groundSvg.js';
import {
  drawTerrainRichness,
  drawCliffFaceDetail,
} from '../js/renderer/layers/terrain.js';
import {
  treeScene,
  treeKindFor,
  forestPlan,
  clearTreeSprites,
} from '../js/renderer/svg/infrastructure/treeSvg.js';
import { drawWaterLife } from '../js/renderer/layers/waterLife.js';
import { drawVectorField } from '../js/renderer/pack/fields.js';
import {
  drawValleyMist,
  drawSunlitAirLife,
} from '../js/renderer/layers/atmosphere.js';
import {
  Smoke,
  KIND_AMBIENT_LEAF,
  KIND_RAPIDS_MIST,
} from '../js/renderer/particles.js';
import { tileHash } from '../js/renderer/sprites/canvas.js';

function createMockCtx(width = 800, height = 600, opts = {}) {
  const {
    scale = 1,
    hasRadialGradient = true,
    hasLinearGradient = true,
    hasEllipse = true,
    hasClosePath = true,
  } = opts;
  const ops = [];
  const fills = [];
  const strokes = [];
  const fillRects = [];
  const ellipses = [];
  const arcs = [];
  const gradients = [];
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
    imageSmoothingEnabled: true,
    getTransform() { return { a: scale, b: 0, c: 0, d: scale, e: 0, f: 0 }; },
    setTransform() {},
    transform() {},
    scale() {},
    translate() {},
    save() {
      stack.push({ fill: this.fillStyle, stroke: this.strokeStyle, alpha: this.globalAlpha, lw: this.lineWidth });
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
    clip() { ops.push(['clip']); },
    beginPath() { ops.push(['beginPath']); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    quadraticCurveTo(cx, cy, x, y) { ops.push(['qCurve', cx, cy, x, y]); },
    arc(x, y, r) {
      arcs.push({ x, y, r, fillStyle: this.fillStyle, alpha: this.globalAlpha });
      ops.push(['arc', x, y, r]);
    },
    fill() {
      fills.push(this.fillStyle);
      ops.push(['fill', this.fillStyle]);
    },
    stroke() {
      strokes.push(this.strokeStyle);
      ops.push(['stroke', this.strokeStyle, this.lineWidth]);
    },
    fillRect(x, y, w, h) {
      fillRects.push({ x, y, w, h, fill: this.fillStyle });
      ops.push(['fillRect', this.fillStyle]);
    },
    drawImage() { ops.push(['drawImage']); },
  };
  if (hasClosePath) ctx.closePath = () => { ops.push(['closePath']); };
  if (hasEllipse) {
    ctx.ellipse = function (x, y, rx, ry, rot) {
      ellipses.push({ x, y, rx, ry, rot, fill: this.fillStyle, stroke: this.strokeStyle });
      ops.push(['ellipse', x, y, rx, ry]);
    };
  }
  if (hasLinearGradient) {
    ctx.createLinearGradient = (x0, y0, x1, y1) => {
      const g = { type: 'linear', x0, y0, x1, y1, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    };
  }
  if (hasRadialGradient) {
    ctx.createRadialGradient = (x0, y0, r0, x1, y1, r1) => {
      const g = { type: 'radial', x0, y0, r0, x1, y1, r1, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    };
  }
  return { ctx, ops, fills, strokes, fillRects, ellipses, arcs, gradients };
}

function makeMap(W = 10, H = 10, terrain = 'grass', height = 0) {
  const tiles = Array.from({ length: W * H }, () => ({
    terrain, height, road: 0, rail: 0, tram: 0, building: null, trees: 0,
  }));
  return { width: W, height: H, tiles };
}

function withNoMathRandom(fn) {
  const orig = Math.random;
  Math.random = () => { throw new Error('Math.random must not be called'); };
  try { return fn(); } finally { Math.random = orig; }
}

function withMockBrowser(fn) {
  const prevP = globalThis.Path2D;
  const prevD = globalThis.document;
  globalThis.Path2D = class { constructor(d) { this.d = d; } moveTo() {} lineTo() {} closePath() {} };
  globalThis.document = {
    createElement() {
      const rec = createMockCtx(136, 68, { scale: 2 });
      return { width: 136, height: 68, getContext: () => rec.ctx };
    },
  };
  try { return fn(); } finally {
    if (prevP === undefined) delete globalThis.Path2D; else globalThis.Path2D = prevP;
    if (prevD === undefined) delete globalThis.document; else globalThis.document = prevD;
  }
}

function extractAlpha(rgbaStr) {
  const m = /rgba\([^)]*,\s*([0-9.]+)\)/.exec(String(rgbaStr));
  return m ? Number(m[1]) : null;
}

let savedStyle;
let savedWinter;
let savedSeason;

beforeEach(() => {
  savedStyle = groundStyle();
  savedWinter = getWinterBlend();
  savedSeason = getSeason();
  setGroundStyle('vector');
  setWinterBlend(0);
  setSeason('summer');
  clearTreeSprites();
});

afterEach(() => {
  setGroundStyle(savedStyle);
  setWinterBlend(savedWinter);
  setSeason(savedSeason);
  clearTreeSprites();
});

describe('Wave 39.1: Frostline Ecotone, Sastrugi Snow & Patchy Temperate Winter Frost', () => {
  test('snow light raised to 0.55 and Arctic Frostline 2-tile tundra ecotone blends organically', () => {
    expect(GROUND_COLORS.snow.light).toBe(0.55);
    expect(TUNDRA_OUTER_HEX).toBe('#7b845c');
    expect(TUNDRA_INNER_HEX).toBe('#a8b8b6');
    expect(WINTER_FROST_HEX).toBe('#d8e4dc');

    const map = makeMap(10, 10, 'grass', 0);
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 4; x++) map.tiles[y * 10 + x].terrain = 'snow';
    }
    const baseGrass = [113, 161, 67];
    // Vertex at snow edge (vx=4) gets inner tundra blend, vertex 1 tile away (vx=5) gets outer ecotone,
    // vertex far away (vx=8) stays pure grass
    const nearEdge = arcticFrostlineEcotone(map, 4, 4, baseGrass, 1);
    const midBand = arcticFrostlineEcotone(map, 5, 4, baseGrass, 1);
    const farGrass = arcticFrostlineEcotone(map, 8, 4, baseGrass, 1);

    expect(farGrass).toEqual(baseGrass);
    expect(nearEdge[2]).toBeGreaterThan(midBand[2]); // cooler #a8b8b6 inner vs #7b845c outer
    expect(midBand[2]).toBeGreaterThan(baseGrass[2]);

    // Noise modulates along the straight border so no straight seam forms
    const alongA = arcticFrostlineEcotone(map, 5, 2, baseGrass, 1);
    const alongB = arcticFrostlineEcotone(map, 5, 7, baseGrass, 1);
    expect(alongA).not.toEqual(alongB);

    // cornerBiomeColor with snowWhite=true triggers the ecotone
    const tl = { n: meadowNoise(5, 4), light: 1, h: 0, cols: new Array(5), css: new Array(5) };
    const arcticCol = cornerBiomeColor(map, 5, 4, 'grass', tl, 0, true, 'summer');
    const tempCol = cornerBiomeColor(map, 5, 4, 'grass', { n: tl.n, light: 1, h: 0, cols: new Array(5), css: new Array(5) }, 0, false, 'summer');
    expect(arcticCol[2]).toBeGreaterThan(tempCol[2]);
  });

  test('drawMicroTexture emits NE-SW sastrugi drift ribbons on snow', () => {
    withMockBrowser(() => withNoMathRandom(() => {
      const map = makeMap(6, 6, 'snow', 2);
      const rec = createMockCtx(256, 128, { scale: 2 });
      drawVectorGround(rec.ctx, map, 3, 3, 100, 100, [2, 2, 2, 2], null, true, 0);
      expect(rec.strokes.includes('rgba(136,166,204,0.22)')).toBe(true);
      expect(rec.strokes.includes('#c5d6e4')).toBe(true);
      expect(rec.strokes.includes('#f4f8fc')).toBe(true);
    }));
  });

  test('temperate winter grass frost (#d8e4dc, 0.22-0.38 alpha) is modulated by noise + elevation', () => {
    const base = [113, 161, 67];
    const valley = blendWinterRgb(base, 'grass', 0.45, 0.2, 'winter', 0);
    const hilltop = blendWinterRgb(base, 'grass', 0.45, 0.2, 'winter', 4);
    expect(hilltop[0]).toBeGreaterThan(valley[0]);
    expect(hilltop[2]).toBeGreaterThan(valley[2]);

    // Find a low-noise tile where valley (h=0) stays unfrosted while hilltop (h=4) gets #d8e4dc frost
    const map = makeMap(24, 24, 'grass', 0);
    let tx = -1, ty = -1;
    for (let y = 1; y < 23 && tx < 0; y++) {
      for (let x = 1; x < 23; x++) {
        if (valueNoise(x * 0.21, y * 0.21, 97) < 0.45) { tx = x; ty = y; break; }
      }
    }
    expect(tx).toBeGreaterThanOrEqual(0);
    const tile = map.tiles[ty * 24 + tx];
    const hash = tileHash(tx, ty);

    const recValley = createMockCtx();
    drawTerrainRichness(recValley.ctx, map, tx, ty, 100, 100, [0, 0, 0, 0], [0, 0, 0, 0], tile, hash, 0.45);
    const recHill = createMockCtx();
    drawTerrainRichness(recHill.ctx, map, tx, ty, 100, 100, [4, 4, 4, 4], [4, 4, 4, 4], { ...tile, height: 4 }, hash, 0.45);

    const valleyFrost = recValley.fills.filter((f) => String(f).includes('216, 228, 220'));
    const hillFrost = recHill.fills.filter((f) => String(f).includes('216, 228, 220'));
    expect(valleyFrost.length).toBe(0);
    expect(hillFrost.length).toBeGreaterThan(0);
    const alpha = extractAlpha(hillFrost[0]);
    expect(alpha).toBeGreaterThanOrEqual(0.22);
    expect(alpha).toBeLessThanOrEqual(0.38);
  });
});

describe('Wave 39.2: Unified NW Key-Light & Birch/Poplar Tree Silhouettes', () => {
  test('shadow offset is (+3.5, +1.8), broadleaf stroke is softened, and rim-lights sit on NW (left) side', () => {
    const bl = treeScene('broadleaf', 2, false, 'summer');
    // First two items are shadow ellipses centred at (+3.5, +1.8) -> leftmost M coordinate is 3.5 - 11 = -7.5
    expect(bl.items[0].d.startsWith('M-7.5 1.8')).toBe(true);
    expect(bl.items[1].d.startsWith('M-5.1 1.8')).toBe(true);

    // Broadleaf canopy strokes use softened rgba(36, 50, 28, 0.42) at 0.85px
    const canopyStroked = bl.items.filter((it) => it.stroke === 'rgba(36, 50, 28, 0.42)');
    expect(canopyStroked.length).toBeGreaterThanOrEqual(4);
    expect(canopyStroked.every((it) => it.w === 0.85)).toBe(true);

    // Conifer sunlit facet sits on NW (negative X) side
    const con = treeScene('conifer', 1, false, 'summer');
    expect(con.items[0].d.startsWith('M-7.5 1.8')).toBe(true);
    const litFacets = con.items.filter((it) => !it.stroke && it.fill && it.d.startsWith('M0 ') && it.d.includes('L-'));
    expect(litFacets.length).toBeGreaterThanOrEqual(3);
  });

  test('birch and poplar scenes render distinct palettes and route through treeKindFor / forestPlan', () => {
    const birchSummer = treeScene('birch', 0, false, 'summer');
    const birchAutumn = treeScene('birch', 0, false, 'autumn');
    expect(birchSummer.kind).toBe('birch');
    expect(birchSummer.items.some((it) => it.fill === '#d8d5cc')).toBe(true);
    expect(birchSummer.items.some((it) => it.stroke === '#4a4640')).toBe(true);
    expect(birchSummer.items.some((it) => it.fill === '#8eb05c')).toBe(true);
    expect(birchAutumn.items.some((it) => it.fill === '#d8a642')).toBe(true);

    const poplar = treeScene('poplar', 0, false, 'summer');
    expect(poplar.kind).toBe('poplar');
    expect(poplar.items.some((it) => it.fill === '#6f9448')).toBe(true);
    expect(poplar.items.some((it) => it.fill === '#476432')).toBe(true);

    const seen = new Set();
    for (let s = 0; s < 50; s++) seen.add(treeKindFor(s, undefined, {}));
    expect(seen.has('broadleaf')).toBe(true);
    expect(seen.has('conifer')).toBe(true);
    expect(seen.has('birch')).toBe(true);
    expect(seen.has('poplar')).toBe(true);

    const planKinds = new Set();
    for (let h = 1; h <= 40; h++) {
      for (const p of forestPlan(h * 97, undefined, {})) planKinds.add(p.kind);
    }
    expect(planKinds.has('birch')).toBe(true);
    expect(planKinds.has('poplar')).toBe(true);
  });
});

describe('Wave 39.3 & 39.4: Smooth Water Bathymetry, Night-Safe Foam, Weather Glints, Bridge Quads & City Reflections', () => {
  test('waterCornerDepth is continuous over 3-tile radius, WATER.foam is 0.32 alpha, and terrain.js drops flat water diamonds', () => {
    expect(WATER.foam).toBe('rgba(240,249,252,0.32)');

    const map = makeMap(10, 10, 'water', 0);
    map.tiles[2 * 10 + 2].terrain = 'grass';
    expect(waterCornerDepth(map, 3, 3)).toBe(0);
    expect(waterCornerDepth(map, 4, 3)).toBeCloseTo(1 / 3, 2);
    expect(waterCornerDepth(map, 5, 3)).toBeCloseTo(2 / 3, 2);
    expect(waterCornerDepth(map, 7, 3)).toBe(1);

    withMockBrowser(() => withNoMathRandom(() => {
      const rec = createMockCtx(256, 128, { scale: 2 });
      drawVectorGround(rec.ctx, map, 3, 2, 100, 100, [0, 0, 0, 0], null);
      expect(rec.gradients.length).toBe(2); // smooth corner-interpolated bathymetry triangles
      expect(rec.strokes.includes('rgba(240,249,252,0.32)')).toBe(true);
    }));

    const recRich = createMockCtx();
    drawTerrainRichness(recRich.ctx, map, 3, 2, 100, 100, [0, 0, 0, 0], [0, 0, 0, 0], map.tiles[2 * 10 + 3], tileHash(3, 2), 0);
    expect(recRich.fills.length).toBe(0); // flat per-tile coastal depth diamond removed
  });

  test('drawWaterLife suppresses + cross glints in cloudy/rain/snow/fog and renderer.js passes weather kind', () => {
    const map = makeMap(10, 10, 'water', 0);
    const dayGrade = { keyAngleRad: 0.8, emissiveStrength: 0 };

    const clearRec = createMockCtx();
    const clearRes = drawWaterLife(clearRec.ctx, map, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, 14, dayGrade, false, 'clear');
    expect(clearRes.crossSparklesDrawn).toBeGreaterThan(0);

    for (const wk of ['cloudy', 'rain', 'snow', 'fog']) {
      const rec = createMockCtx();
      const res = drawWaterLife(rec.ctx, map, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, 14, dayGrade, false, wk);
      expect(res.crossSparklesDrawn).toBe(0);
    }

    const rendererSrc = fs.readFileSync(path.resolve('js/renderer/renderer.js'), 'utf8');
    expect(rendererSrc).toContain('drawWaterLife(ctx, map, this.heights, range, this.animFrame, todGrade, reduceMotion, activeWeather?.kind)');
  });

  test('drawWaterLife draws continuous SE bridge shadow quads and downstream pier-wake V-ripples', () => {
    const map = makeMap(6, 6, 'water', 0);
    map.tiles[2 * 6 + 2].bridgeDeck = 1;
    map.tiles[2 * 6 + 3].bridgeDeck = 1;
    const rec = createMockCtx();
    const res = drawWaterLife(rec.ctx, map, null, { x0: 0, x1: 5, y0: 0, y1: 5 }, 18, { keyAngleRad: 1.0, emissiveStrength: 0 }, false, 'clear');
    expect(res.bridgeQuadsDrawn).toBe(2);
    expect(rec.fills.includes('rgba(16, 26, 40, 0.28)')).toBe(true);
    expect(rec.ellipses.length).toBe(0); // no isolated per-tile bridge shadow ovals
    expect(rec.strokes.some((s) => String(s).includes('216, 240, 252'))).toBe(true); // pier-wake V-ripples
  });

  test('drawWaterLife draws shimmering night waterfront reflections (amber, cyan, orange) capped at 0.30 alpha and frozen under reduceMotion', () => {
    const map = makeMap(8, 8, 'water', 0);
    // Row y=2 is land with lit buildings; row y=3 is shoreline water scanning screen-upward
    for (let x = 1; x <= 5; x++) map.tiles[2 * 8 + x].terrain = 'grass';
    map.tiles[2 * 8 + 2].building = { type: 'house', level: 2 }; // warm amber
    map.tiles[2 * 8 + 3].building = { type: 'house', level: 5 }; // cool cyan
    map.tiles[2 * 8 + 4].building = { type: 'industry', typeId: 'steel_mill', style: 'heavy' }; // furnace orange

    const nightGrade = { keyAngleRad: 1.0, emissiveStrength: 0.9 };
    const recNight1 = createMockCtx();
    const res1 = drawWaterLife(recNight1.ctx, map, null, { x0: 0, x1: 7, y0: 0, y1: 7 }, 10, nightGrade, false, 'clear');
    expect(res1.reflectionsDrawn).toBeGreaterThanOrEqual(3);

    const hasAmber = recNight1.strokes.some((s) => String(s).includes('242, 178, 76'));
    const hasCyan = recNight1.strokes.some((s) => String(s).includes('107, 196, 216'));
    const hasOrange = recNight1.strokes.some((s) => String(s).includes('232, 108, 44'));
    expect(hasAmber).toBe(true);
    expect(hasCyan).toBe(true);
    expect(hasOrange).toBe(true);

    // Every reflection stroke alpha is <= 0.30
    const reflStrokes = recNight1.strokes.filter((s) => {
      const str = String(s);
      return str.includes('242, 178, 76') || str.includes('107, 196, 216') || str.includes('232, 108, 44');
    });
    expect(reflStrokes.length).toBeGreaterThanOrEqual(18);
    for (const st of reflStrokes) {
      const a = extractAlpha(st);
      expect(a).not.toBeNull();
      expect(a).toBeLessThanOrEqual(0.30);
    }

    // Frozen shimmer when reduceMotion is true
    const rm1 = createMockCtx();
    const rm2 = createMockCtx();
    drawWaterLife(rm1.ctx, map, null, { x0: 0, x1: 7, y0: 0, y1: 7 }, 10, nightGrade, true, 'clear');
    drawWaterLife(rm2.ctx, map, null, { x0: 0, x1: 7, y0: 0, y1: 7 }, 55, nightGrade, true, 'clear');
    expect(rm1.ops).toEqual(rm2.ops);

    // Daytime suppresses reflections
    const recDay = createMockCtx();
    const resDay = drawWaterLife(recDay.ctx, map, null, { x0: 0, x1: 7, y0: 0, y1: 7 }, 10, { keyAngleRad: 1.0, emissiveStrength: 0.1 }, false, 'clear');
    expect(resDay.reflectionsDrawn).toBe(0);
  });
});

describe('Wave 39.5: Embankment Shadows, Waterline Boulders & Pastoral Farm Details', () => {
  test('drawCliffFaceDetail adds SE embankment shadow strip and sparse coastal boulders/driftwood', () => {
    let foundBoulderOrDrift = false;
    for (let i = 0; i < 40; i++) {
      const rec = createMockCtx(256, 128, { hasEllipse: i % 2 === 0 });
      drawCliffFaceDetail(rec.ctx, i, 2, 100, 100, 2, 2, 'sw', true);
      expect(rec.fills.includes('rgba(16, 26, 38, 0.22)')).toBe(true);
      if (rec.fills.includes('#6d6a62') || rec.strokes.includes('#8a765c')) {
        foundBoulderOrDrift = true;
      }
    }
    expect(foundBoulderOrDrift).toBe(true);
  });

  test('drawVectorField renders headland furrow borders, timber farm-gate gaps on road edges, and rare troughs/scarecrows', () => {
    // Gateposts + dirt apron when isRoad returns true on NE edge
    const recGate = createMockCtx();
    drawVectorField(recGate.ctx, 4, 4, 100, 100, () => false, (dx, dy) => dx === 0 && dy === -1);
    expect(recGate.fills.some((f) => String(f).includes('148, 122, 84'))).toBe(true); // dirt track apron
    expect(recGate.strokes.includes('#5a4028')).toBe(true); // timber gateposts
    expect(recGate.strokes.includes('#8b6a46')).toBe(true); // ajar gate rail

    // Rare (~12-15%) wooden trough or scarecrow across 200 deterministic tiles
    let troughCount = 0;
    let scarecrowCount = 0;
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 10; x++) {
        const rec = createMockCtx();
        drawVectorField(rec.ctx, x, y, 100, 100, () => true);
        if (rec.strokes.includes('#5c92b0')) troughCount++;
        if (rec.fills.includes('#c8a24a') && rec.fills.includes('#7c5630')) scarecrowCount++;
      }
    }
    const propTotal = troughCount + scarecrowCount;
    expect(troughCount).toBeGreaterThan(0);
    expect(scarecrowCount).toBeGreaterThan(0);
    expect(propTotal).toBeGreaterThanOrEqual(16); // ~8-22% sampling tolerance around 14%
    expect(propTotal).toBeLessThanOrEqual(44);
  });
});

describe('Wave 39.6: Elevation-Gated Valley Mist, Cloudy-Day Motes & Nature Particles', () => {
  test('drawValleyMist gates strictly to h <= waterLevel + 1, respects opacity ceilings, and handles mocks without createRadialGradient', () => {
    const lowMap = makeMap(10, 10, 'grass', 0);
    lowMap.waterLevel = 0;
    const highMap = makeMap(10, 10, 'grass', 3);
    highMap.waterLevel = 0;

    // Clear midday -> 0
    const recClear = createMockCtx();
    expect(drawValleyMist(recClear.ctx, lowMap, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, 20, { phase: 'day' }, { kind: 'clear', intensity: 0, fade: 1 })).toBe(0);

    // High plateau -> 0 even in fog
    const recHigh = createMockCtx();
    expect(drawValleyMist(recHigh.ctx, highMap, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, 20, { phase: 'dawn' }, { kind: 'fog', intensity: 1, fade: 1 })).toBe(0);

    // Dawn ceiling <= 0.14
    const recDawn = createMockCtx();
    const dawnCount = drawValleyMist(recDawn.ctx, lowMap, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, 20, { phase: 'dawn' }, { kind: 'clear', intensity: 0, fade: 1 });
    expect(dawnCount).toBeGreaterThan(0);
    for (const g of recDawn.gradients) {
      for (const [, col] of g.stops) expect(extractAlpha(col)).toBeLessThanOrEqual(0.14);
    }

    // Overcast/rain ceiling <= 0.18
    const recRain = createMockCtx();
    const rainCount = drawValleyMist(recRain.ctx, lowMap, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, 20, { phase: 'day' }, { kind: 'rain', intensity: 1, fade: 1 });
    expect(rainCount).toBeGreaterThan(0);
    for (const g of recRain.gradients) {
      for (const [, col] of g.stops) expect(extractAlpha(col)).toBeLessThanOrEqual(0.18);
    }

    // Fog ceiling <= 0.24
    const recFog = createMockCtx();
    const fogCount = drawValleyMist(recFog.ctx, lowMap, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, 20, { phase: 'day' }, { kind: 'fog', intensity: 1, fade: 1 });
    expect(fogCount).toBeGreaterThan(0);
    for (const g of recFog.gradients) {
      for (const [, col] of g.stops) expect(extractAlpha(col)).toBeLessThanOrEqual(0.24);
    }

    // Headless mock without createRadialGradient or ellipse
    const recNoGrad = createMockCtx(800, 600, { hasRadialGradient: false, hasEllipse: false });
    const noGradCount = drawValleyMist(recNoGrad.ctx, lowMap, null, { x0: 0, x1: 9, y0: 0, y1: 9 }, 20, { phase: 'dusk' }, { kind: 'cloudy', intensity: 0.8, fade: 1 });
    expect(noGradCount).toBeGreaterThan(0);
    expect(recNoGrad.arcs.length).toBeGreaterThan(0);
  });

  test('drawSunlitAirLife renders <= 16 subtle season/biome-aware daytime air motes (0.25-0.42 alpha) during cloudy daytime', () => {
    const rec = createMockCtx(800, 600);
    const drawn = drawSunlitAirLife(rec.ctx, 40, 800, 600, false, { kind: 'cloudy' }, { season: 'autumn', climate: 'temperate' });
    expect(drawn).toBe(10 + 8); // 10 motes (<= 16) + 8 birds
    expect(rec.arcs.length).toBeLessThanOrEqual(16);
    expect(rec.arcs.length).toBe(10);
    const a = extractAlpha(rec.fills[0]);
    expect(a).toBeGreaterThanOrEqual(0.25);
    expect(a).toBeLessThanOrEqual(0.42);
  });

  test('particles.js adds KIND_AMBIENT_LEAF = 11 and KIND_RAPIDS_MIST = 12 inside fixed pool with zero Math.random', () => {
    expect(KIND_AMBIENT_LEAF).toBe(11);
    expect(KIND_RAPIDS_MIST).toBe(12);

    withNoMathRandom(() => {
      const smoke = new Smoke();
      expect(smoke.add(100, 100, 2.2, KIND_AMBIENT_LEAF, 2.5)).toBe(true);
      expect(smoke.add(120, 110, 2.5, KIND_RAPIDS_MIST, 1.8)).toBe(true);
      expect(smoke.count).toBe(2);

      const rec = createMockCtx(800, 600);
      smoke.draw(rec.ctx, 0.2, null, { windX: 4, windY: 1 });
      expect(rec.ellipses.length).toBe(1); // ambient leaf ellipse
      expect(rec.fills.includes('#e6f4fc')).toBe(true); // rapids mist

      // Headless mock without ellipse
      const recNoEl = createMockCtx(800, 600, { hasEllipse: false });
      smoke.draw(recNoEl.ctx, 0.2, null, { windX: 4, windY: 1 });
      expect(recNoEl.arcs.length).toBe(2);
    });
  });

  test('zero Math.random across all 8 owned production files', () => {
    const owned = [
      'js/renderer/svg/infrastructure/groundSvg.js',
      'js/renderer/layers/terrain.js',
      'js/renderer/svg/infrastructure/treeSvg.js',
      'js/renderer/layers/waterLife.js',
      'js/renderer/renderer.js',
      'js/renderer/pack/fields.js',
      'js/renderer/layers/atmosphere.js',
      'js/renderer/particles.js',
    ];
    for (const rel of owned) {
      const src = fs.readFileSync(path.resolve(rel), 'utf8');
      expect(src.includes('Math.random(')).toBe(false);
    }
  });
});

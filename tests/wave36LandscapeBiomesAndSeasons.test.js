import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

import {
  computeSeason,
  getSeason,
  setSeason,
  onSeasonChange,
  getWinterBlend,
  setWinterBlend,
  blendWinterRgb,
  cornerBiomeColor,
  drawVectorGround,
  setGroundStyle,
  groundStyle,
  meadowNoise,
  valueNoise,
} from '../js/renderer/svg/infrastructure/groundSvg.js';
import {
  SEASON_LEAF,
  treeScene,
  vectorTreeSprite,
  drawVectorTrees,
  clearTreeSprites,
} from '../js/renderer/svg/infrastructure/treeSvg.js';
import { GroundCache } from '../js/renderer/groundCache.js';
import {
  BIOME_DITHER_COLOR,
  drawTerrainRichness,
  drawHillsideOutcrops,
} from '../js/renderer/layers/terrain.js';
import {
  drawObject,
  drawDepositOutcrop,
} from '../js/renderer/layers/objects.js';
import {
  FIELD_CROPS,
  FIELD_BORDER_STYLES,
  fieldPatchMeta,
  drawVectorField,
} from '../js/renderer/pack/fields.js';
import { tileHash } from '../js/renderer/sprites/canvas.js';

function createMockCtx(width = 256, height = 128, scale = 1) {
  const ops = [];
  const fills = [];
  const strokes = [];
  const fillRects = [];
  const ellipses = [];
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
    save() { stack.push({ fill: this.fillStyle, stroke: this.strokeStyle, alpha: this.globalAlpha }); ops.push(['save']); },
    restore() {
      const s = stack.pop();
      if (s) { this.fillStyle = s.fill; this.strokeStyle = s.stroke; this.globalAlpha = s.alpha; }
      ops.push(['restore']);
    },
    clip() { ops.push(['clip']); },
    beginPath() { ops.push(['beginPath']); },
    closePath() { ops.push(['closePath']); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    quadraticCurveTo(cx, cy, x, y) { ops.push(['qCurve', cx, cy, x, y]); },
    arc(x, y, r) { ops.push(['arc', x, y, r]); },
    ellipse(x, y, rx, ry, rot) { ellipses.push({ x, y, rx, ry, rot, fill: this.fillStyle }); ops.push(['ellipse', x, y, rx, ry]); },
    setLineDash() {},
    fill() { fills.push(this.fillStyle); ops.push(['fill', this.fillStyle]); },
    stroke() { strokes.push(this.strokeStyle); ops.push(['stroke', this.strokeStyle, this.lineWidth]); },
    clearRect() {},
    fillRect(x, y, w, h) { fillRects.push({ x, y, w, h, fill: this.fillStyle }); ops.push(['fillRect', this.fillStyle]); },
    drawImage() { ops.push(['drawImage']); },
    createLinearGradient() {
      const g = { stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    },
  };
  return { ctx, ops, fills, strokes, fillRects, ellipses, gradients };
}

function makeMap(W = 8, H = 8, terrain = 'grass', height = 0) {
  const tiles = Array.from({ length: W * H }, () => ({
    terrain, height, road: 0, rail: 0, tram: 0, building: null, trees: 0,
  }));
  return { width: W, height: H, tiles };
}

function withNoMathRandom(fn) {
  const orig = Math.random;
  Math.random = () => { throw new Error('Math.random must not be called in renderer'); };
  try { return fn(); } finally { Math.random = orig; }
}

function withMockBrowser(fn) {
  const prevP = globalThis.Path2D;
  const prevD = globalThis.document;
  globalThis.Path2D = class { constructor(d) { this.d = d; } moveTo() {} lineTo() {} closePath() {} };
  globalThis.document = {
    createElement() {
      const rec = createMockCtx(136, 68, 2);
      return { width: 136, height: 68, getContext: () => rec.ctx };
    },
  };
  try { return fn(); } finally {
    if (prevP === undefined) delete globalThis.Path2D; else globalThis.Path2D = prevP;
    if (prevD === undefined) delete globalThis.document; else globalThis.document = prevD;
  }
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

describe('Wave 36: 4-Season Ground Palette Harmony, Frost Pockets & Micro-Texture Gating', () => {
  test('computeSeason maps months and events cleanly and setSeason notifies listeners only on change', () => {
    expect(computeSeason({ month: 3 })).toBe('spring');
    expect(computeSeason({ month: 5 })).toBe('spring');
    expect(computeSeason({ month: 6 })).toBe('summer');
    expect(computeSeason({ month: 9 })).toBe('autumn');
    expect(computeSeason({ month: 11 })).toBe('autumn');
    expect(computeSeason({ month: 12 })).toBe('winter');
    expect(computeSeason({ month: 1 })).toBe('winter');
    expect(computeSeason({ month: 7, activeCityEvent: { id: 'heavy_blizzard' } })).toBe('winter');
    expect(computeSeason({ month: 1, climate: 'tropic' })).toBe('summer');

    const seen = [];
    const unsub = onSeasonChange((s) => seen.push(s));
    try {
      expect(setSeason('autumn')).toBe(true);
      expect(getSeason()).toBe('autumn');
      expect(setSeason('autumn')).toBe(false);
      expect(setSeason('spring')).toBe(true);
      expect(seen).toEqual(['autumn', 'spring']);
    } finally {
      unsub();
    }
  });

  test('blendWinterRgb warms grass in autumn/spring and modulates winter frost pockets by meadowNoise', () => {
    const base = [113, 161, 67];
    const summer = blendWinterRgb(base, 'grass', 0, 0.5, 'summer');
    const autumn = blendWinterRgb(base, 'grass', 0, 0.5, 'autumn');
    const spring = blendWinterRgb(base, 'grass', 0, 0.5, 'spring');

    expect(autumn[0]).toBeGreaterThan(summer[0]); // warmer red channel toward #9ba448
    expect(spring[1]).toBeGreaterThan(summer[1]); // fresher green toward #82b84a

    const frostLow = blendWinterRgb(base, 'grass', 0.45, 0.1, 'winter');
    const frostHigh = blendWinterRgb(base, 'grass', 0.45, 0.9, 'winter');
    expect(frostHigh[2]).toBeGreaterThan(frostLow[2]); // organic frost pockets differ by noise
    expect(frostHigh[0]).toBeGreaterThan(frostLow[0]);
  });

  test('drawMicroTexture gates grass dab count by continuous valueNoise at wide zoom', () => {
    withMockBrowser(() => withNoMathRandom(() => {
      const map = makeMap(24, 24, 'grass', 0);
      let lowX = -1, lowY = -1, highX = -1, highY = -1;
      for (let y = 1; y < 23; y++) {
        for (let x = 1; x < 23; x++) {
          const g = valueNoise(x * 0.24, y * 0.24, 41);
          if (lowX < 0 && g < 0.30) { lowX = x; lowY = y; }
          if (highX < 0 && g > 0.66) { highX = x; highY = y; }
        }
      }
      expect(lowX).toBeGreaterThanOrEqual(0);
      expect(highX).toBeGreaterThanOrEqual(0);

      const recLow = createMockCtx(256, 128, 1);
      const recHigh = createMockCtx(256, 128, 1);
      drawVectorGround(recLow.ctx, map, lowX, lowY, 100, 100, [0, 0, 0, 0], null, false, 0);
      drawVectorGround(recHigh.ctx, map, highX, highY, 100, 100, [0, 0, 0, 0], null, false, 0);
      expect(recHigh.fillRects.length).toBeGreaterThan(recLow.fillRects.length);
    }));
  });

  test('drawWater adds subtle submerged sandbar/shoal tint on coastal water tiles', () => {
    withMockBrowser(() => withNoMathRandom(() => {
      const map = makeMap(16, 16, 'water', 0);
      // Place land next to a water tile with shoal noise > 0.34
      let wx = 2, wy = 2;
      for (let y = 1; y < 15; y++) {
        for (let x = 1; x < 15; x++) {
          if (valueNoise(x * 0.34, y * 0.34, 73) > 0.45) { wx = x; wy = y; break; }
        }
      }
      map.tiles[wy * 16 + (wx - 1)].terrain = 'grass';
      const rec = createMockCtx(256, 128, 2);
      drawVectorGround(rec.ctx, map, wx, wy, 100, 100, [0, 0, 0, 0], null);
      expect(rec.strokes.some((s) => String(s).includes('156, 192, 166'))).toBe(true);
      expect(rec.fillRects.some((r) => String(r.fill).includes('176, 198, 162'))).toBe(true);
    }));
  });
});

describe('Wave 36: Seasonal Tree Foliage, Blossoms, Snow Crowns & Cache Keys', () => {
  test('SEASON_LEAF provides 4 palettes; treeScene emits spring blossoms and winter snow crowns', () => {
    expect(Object.keys(SEASON_LEAF).sort()).toEqual(['autumn', 'spring', 'summer', 'winter']);

    const springBlossom = treeScene('broadleaf', 0, false, 'spring');
    const springNoBlossom = treeScene('broadleaf', 1, false, 'spring');
    const autumnTree = treeScene('broadleaf', 0, false, 'autumn');
    const winterSnow = treeScene('broadleaf', 0, true, 'winter');
    const winterConifer = treeScene('conifer', 1, true, 'winter');

    expect(springBlossom.season).toBe('spring');
    expect(springBlossom.items.some((it) => it.fill === '#f5b8c8' || it.fill === '#fde8ef')).toBe(true);
    expect(springNoBlossom.items.some((it) => it.fill === '#f5b8c8')).toBe(false);
    expect(autumnTree.items.some((it) => SEASON_LEAF.autumn.includes(it.fill))).toBe(true);
    expect(winterSnow.items.some((it) => it.fill === '#eef3f7')).toBe(true);
    expect(winterConifer.items.filter((it) => it.fill === '#eef3f7').length).toBeGreaterThanOrEqual(6);
  });

  test('vectorTreeSprite caches separately per season and drawVectorTrees reads global season/winter', () => {
    withMockBrowser(() => withNoMathRandom(() => {
      const spSummer = vectorTreeSprite('broadleaf', 0, false, 'summer');
      const spAutumn = vectorTreeSprite('broadleaf', 0, false, 'autumn');
      expect(spSummer).toBeTruthy();
      expect(spAutumn).toBeTruthy();
      expect(spSummer).not.toBe(spAutumn);

      setSeason('winter');
      setWinterBlend(0.45);
      const rec = createMockCtx(256, 128, 2);
      expect(drawVectorTrees(rec.ctx, 4, 4, tileHash(4, 4), 100, 100)).toBe(true);
      expect(rec.ops.some((op) => op[0] === 'drawImage')).toBe(true);
    }));
  });
});

describe('Wave 36: GroundCache Season Signature & Invalidation + Renderer Object Cache Key', () => {
  test('GroundCache syncWinter updates season, changes chunk signature, and invalidates on season change', () => {
    const map = makeMap(16, 16, 'grass', 0);
    const heights = { data: new Float32Array(17 * 17), cw: 17 };
    const cache = new GroundCache();
    cache.reset(map, heights);
    try {
      cache.syncWinter({ month: 7 }); // summer
      const sigSummer = cache.signature(0, 0);
      cache.chunks[0] = { sig: sigSummer, canvas: { width: 10, height: 10 } };

      cache.syncWinter({ month: 10 }); // autumn
      expect(getSeason()).toBe('autumn');
      expect(cache.chunks[0].sig).toBe(-1); // invalidated
      const sigAutumn = cache.signature(0, 0);
      expect(sigAutumn).not.toBe(sigSummer);

      // Direct global setSeason also invalidates
      cache.chunks[0].sig = sigAutumn;
      setSeason('spring');
      expect(cache.chunks[0].sig).toBe(-1);
    } finally {
      cache.dispose();
    }
  });

  test('Gpu2DRenderer objCache.draw key includes getSeason() and winter blend tier', () => {
    const src = fs.readFileSync(path.resolve('js/gpu2d/Gpu2DRenderer.js'), 'utf8');
    expect(src).toContain('getSeason()');
    expect(src).toContain('getWinterBlend()');
  });
});

describe('Wave 36: Vertex-Blended Biome Borders & Organic Snow-Line Dithering', () => {
  test('cornerBiomeColor averages incident land tiles and drawVectorGround bypasses flat path on borders', () => {
    withMockBrowser(() => withNoMathRandom(() => {
      const map = makeMap(6, 6, 'grass', 0);
      map.tiles[2 * 6 + 3].terrain = 'desert';
      map.tiles[3 * 6 + 3].terrain = 'desert';
      const tl = { n: meadowNoise(3, 3), light: 1, cols: new Array(5), css: new Array(5) };
      const blended = cornerBiomeColor(map, 3, 3, 'grass', tl, 0, false, 'summer');
      const pureGrass = cornerBiomeColor(makeMap(6, 6, 'grass', 0), 3, 3, 'grass', { n: tl.n, light: 1, cols: new Array(5), css: new Array(5) }, 0, false, 'summer');
      expect(blended[0]).toBeGreaterThan(pureGrass[0] + 15); // desert warms shared vertex

      const recBorder = createMockCtx(256, 128, 1);
      drawVectorGround(recBorder.ctx, map, 2, 2, 100, 100, [0, 0, 0, 0], null, false, 0);
      expect(recBorder.gradients.length).toBe(2); // bypassed flat fast path -> 2 triangle gradients

      const uniformMap = makeMap(6, 6, 'grass', 0);
      const recFlat = createMockCtx(256, 128, 1);
      drawVectorGround(recFlat.ctx, uniformMap, 2, 2, 100, 100, [0, 0, 0, 0], null, false, 0);
      expect(recFlat.gradients.length).toBe(0); // uniform interior keeps fast flat fill
    }));
  });

  test('terrain.js adds snow biome dither and emits 5-7 organic ellipses along mismatched biome edges', () => {
    expect(BIOME_DITHER_COLOR.snow).toBe('rgba(232, 241, 249, 0.48)');
    const map = makeMap(5, 5, 'grass', 0);
    map.tiles[2 * 5 + 3].terrain = 'snow'; // E-S border with snow
    const rec = createMockCtx();
    withNoMathRandom(() => {
      drawTerrainRichness(rec.ctx, map, 2, 2, 100, 100, [0, 0, 0, 0], [0, 0, 0, 0], map.tiles[2 * 5 + 2], tileHash(2, 2), 0);
    });
    expect(rec.fills.includes('rgba(232, 241, 249, 0.48)')).toBe(true);
    const snowEllipses = rec.ellipses.filter((e) => e.fill === 'rgba(232, 241, 249, 0.48)');
    expect(snowEllipses.length).toBeGreaterThanOrEqual(5);
    expect(snowEllipses.length).toBeLessThanOrEqual(7);
  });
});

describe('Wave 36: Organic Shorelines, Hillside Boulders & Winter Wildflower Suppression', () => {
  test('terrain.js renders grass sand bank + reeds/cattails, basalt shingle on rock, and ice-shelf in winter', () => {
    const map = makeMap(5, 5, 'grass', 0);
    map.tiles[2 * 5 + 3].terrain = 'water';

    const recGrass = createMockCtx();
    drawTerrainRichness(recGrass.ctx, map, 2, 2, 100, 100, [0, 0, 0, 0], [0, 0, 0, 0], map.tiles[2 * 5 + 2], tileHash(2, 2), 0);
    expect(recGrass.fills.some((f) => String(f).includes('210, 190, 138'))).toBe(true); // warm sand lip
    expect(recGrass.fills.some((f) => String(f).includes('122, 100, 68'))).toBe(true); // wet-earth waterline
    expect(recGrass.fills.some((f) => String(f).includes('92, 58, 34'))).toBe(true); // cattails

    map.tiles[2 * 5 + 2].terrain = 'rock';
    const recRock = createMockCtx();
    drawTerrainRichness(recRock.ctx, map, 2, 2, 100, 100, [0, 0, 0, 0], [0, 0, 0, 0], map.tiles[2 * 5 + 2], tileHash(2, 2), 0);
    expect(recRock.fills.some((f) => String(f).includes('74, 72, 68'))).toBe(true); // basalt shingle

    map.tiles[2 * 5 + 2].terrain = 'grass';
    const recIce = createMockCtx();
    drawTerrainRichness(recIce.ctx, map, 2, 2, 100, 100, [0, 0, 0, 0], [0, 0, 0, 0], map.tiles[2 * 5 + 2], tileHash(2, 2), 0.45);
    expect(recIce.fills.some((f) => String(f).includes('220, 236, 248'))).toBe(true); // ice-shelf fringe
  });

  test('drawHillsideOutcrops draws faceted boulders on ~14% of eligible tiles with winter snow caps', () => {
    let drawn = 0;
    const total = 200;
    let snowSample = null;
    for (let i = 0; i < total; i++) {
      const tile = { terrain: 'rock', height: 3, road: 0, rail: 0, tram: 0, building: null, trees: 0 };
      const rec = createMockCtx();
      const ok = drawHillsideOutcrops(rec.ctx, tile, i % 20, Math.floor(i / 20), 100, 100, [3, 3, 3, 3], tileHash(i % 20, Math.floor(i / 20)), 0.45);
      if (ok) {
        drawn++;
        if (!snowSample) snowSample = rec;
      }
    }
    expect(drawn).toBeGreaterThanOrEqual(15);
    expect(drawn).toBeLessThanOrEqual(45);
    expect(snowSample.fills.some((f) => f === '#b6b0a2')).toBe(true); // NW highlight
    expect(snowSample.fills.some((f) => String(f).includes('134, 152, 92'))).toBe(true); // lichen
    expect(snowSample.fills.some((f) => String(f).includes('238, 246, 252'))).toBe(true); // snow cap
  });

  test('terrain.js gates wildflowers by continuous patch noise and suppresses them in winter', () => {
    const map = makeMap(24, 24, 'grass', 0);
    let wfX = -1, wfY = -1;
    for (let y = 1; y < 23 && wfX < 0; y++) {
      for (let x = 1; x < 23; x++) {
        if (valueNoise(x * 0.22, y * 0.22, 83) > 0.69) { wfX = x; wfY = y; break; }
      }
    }
    expect(wfX).toBeGreaterThanOrEqual(0);
    const tile = map.tiles[wfY * 24 + wfX];
    const hash = tileHash(wfX, wfY);

    setSeason('summer');
    const recSummer = createMockCtx();
    drawTerrainRichness(recSummer.ctx, map, wfX, wfY, 100, 100, [0, 0, 0, 0], [0, 0, 0, 0], tile, hash, 0);
    const hasWf = (fills) => fills.some((f) => String(f).includes('246, 224, 118') || String(f).includes('242, 184, 200') || String(f).includes('216, 232, 120') || String(f).includes('250, 246, 226'));
    expect(hasWf(recSummer.fills)).toBe(true);

    setSeason('winter');
    const recWinter = createMockCtx();
    drawTerrainRichness(recWinter.ctx, map, wfX, wfY, 100, 100, [0, 0, 0, 0], [0, 0, 0, 0], tile, hash, 0);
    expect(hasWf(recWinter.fills)).toBe(false);
  });
});

describe('Wave 36: Vector Farm Fields, 6 Crops, Hay Bales, 3 Borders & Un-Gated drawOgfxField', () => {
  test('FIELD_CROPS has 6 types, FIELD_BORDER_STYLES has 3 styles, hay bales appear in summer/autumn only, and winter frosts fields', () => {
    expect(FIELD_CROPS.length).toBe(6);
    expect(FIELD_BORDER_STYLES).toEqual(['hedgerow', 'stone_wall', 'timber_fence']);

    // Find deterministic tiles for stubble + all 3 border styles
    const seenCrops = new Set();
    const seenBorders = new Set();
    let stubbleTile = null;
    let hedgeTile = null;
    let stoneTile = null;
    let timberTile = null;
    for (let py = 0; py < 20; py++) {
      for (let px = 0; px < 20; px++) {
        const x = px * 3 + 1, y = py * 3 + 1;
        const m = fieldPatchMeta(x, y);
        seenCrops.add(m.crop.id);
        seenBorders.add(m.borderStyle);
        if (!stubbleTile && m.crop.hayBales) stubbleTile = { x, y };
        if (!hedgeTile && m.borderStyle === 'hedgerow') hedgeTile = { x, y };
        if (!stoneTile && m.borderStyle === 'stone_wall') stoneTile = { x, y };
        if (!timberTile && m.borderStyle === 'timber_fence') timberTile = { x, y };
      }
    }
    expect(seenCrops.size).toBe(6);
    expect(seenBorders.size).toBe(3);

    // Find a stubble tile that emits hay bales (hash01(x,y,229) < 0.68)
    let baleTile = null;
    for (let dy = -1; dy <= 1 && !baleTile; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = stubbleTile.x + dx, ty = stubbleTile.y + dy;
        if (fieldPatchMeta(tx, ty).crop.hayBales) {
          const recTest = createMockCtx();
          setSeason('autumn');
          setWinterBlend(0);
          drawVectorField(recTest.ctx, tx, ty, 100, 100, () => false);
          if (recTest.fills.includes('#ead282')) { baleTile = { x: tx, y: ty }; break; }
        }
      }
    }
    expect(baleTile).toBeTruthy();

    // Winter frosts field base color & suppresses hay bales
    setSeason('winter');
    setWinterBlend(0.85);
    const recWin = createMockCtx();
    drawVectorField(recWin.ctx, baleTile.x, baleTile.y, 100, 100, () => false);
    expect(recWin.fills.includes('#ead282')).toBe(false);
    expect(String(recWin.fills[0]).startsWith('rgb(')).toBe(true);

    // Check 3 border styles render distinct visual elements
    setSeason('summer');
    setWinterBlend(0);
    const recStone = createMockCtx();
    drawVectorField(recStone.ctx, stoneTile.x, stoneTile.y, 100, 100, () => false);
    expect(recStone.strokes.includes('#54504a')).toBe(true);

    const recTimber = createMockCtx();
    drawVectorField(recTimber.ctx, timberTile.x, timberTile.y, 100, 100, () => false);
    expect(recTimber.strokes.includes('#7c5c3b')).toBe(true);
    expect(recTimber.strokes.includes('#5a4028')).toBe(true);

    const recHedge = createMockCtx();
    drawVectorField(recHedge.ctx, hedgeTile.x, hedgeTile.y, 100, 100, () => false);
    expect(recHedge.strokes.includes('#5a3f26')).toBe(true); // corner sapling trunk
  });

  test('objects.js un-gates drawOgfxField so vector fields render when groundSvgReady() without packActive()', () => {
    withMockBrowser(() => withNoMathRandom(() => {
      const tile = { terrain: 'grass', height: 0, field: 1, road: 0, rail: 0, building: null };
      const rec = createMockCtx();
      drawObject(rec.ctx, tile, 3, 3, 100, 100, () => null, () => false, () => false);
      // Vector field draws diamond + furrow strokes instead of falling back to classic fieldSprite blit
      expect(rec.fills.length).toBeGreaterThanOrEqual(1);
      expect(rec.strokes.length).toBeGreaterThanOrEqual(2);
    }));
  });
});

describe('Wave 36: Naturalized Oil Seeps & Snow-Capped Mineral Outcrops + Zero Math.random', () => {
  test('oil deposit draws feathered dark-earth halo, matte bitumen core, muted sheen, and survey stake at richness >= 75', () => {
    const lowTile = { terrain: 'grass', height: 0, deposit: { type: 'oil', richness: 40 } };
    const highTile = { terrain: 'grass', height: 0, deposit: { type: 'oil', richness: 85 } };

    const recLow = createMockCtx();
    const recHigh = createMockCtx();
    withNoMathRandom(() => {
      drawDepositOutcrop(recLow.ctx, lowTile, 5, 5, 100, 100);
      drawDepositOutcrop(recHigh.ctx, highTile, 5, 5, 100, 100);
    });

    expect(recLow.fills.includes('#362c22')).toBe(true); // dark-earth halo
    expect(recLow.fills.includes('#1b2028')).toBe(true); // matte bitumen core
    expect(recLow.fills.includes('#5c7280')).toBe(true); // muted sheen
    expect(recLow.fills.includes('#d9532f')).toBe(false); // no stake below 75
    expect(recHigh.fills.includes('#d9532f')).toBe(true); // survey stake flag at >= 75
  });

  test('mineral outcrops gain snow-cap facets when winterBlend >= 0.45 or terrain is snow', () => {
    const tile = { terrain: 'rock', height: 2, deposit: { type: 'iron', richness: 65 } };
    const recSummer = createMockCtx();
    const recWinter = createMockCtx();
    setWinterBlend(0);
    drawDepositOutcrop(recSummer.ctx, tile, 4, 4, 100, 100);
    setWinterBlend(0.85);
    drawDepositOutcrop(recWinter.ctx, tile, 4, 4, 100, 100);

    expect(recSummer.fills.some((f) => String(f).includes('238, 246, 252'))).toBe(false);
    expect(recWinter.fills.some((f) => String(f).includes('238, 246, 252'))).toBe(true);
  });

  test('none of the 7 edited production files call Math.random', () => {
    const files = [
      'js/renderer/svg/infrastructure/groundSvg.js',
      'js/renderer/svg/infrastructure/treeSvg.js',
      'js/renderer/groundCache.js',
      'js/gpu2d/Gpu2DRenderer.js',
      'js/renderer/layers/terrain.js',
      'js/renderer/layers/objects.js',
      'js/renderer/pack/fields.js',
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.resolve(rel), 'utf8');
      expect(src.includes('Math.random(')).toBe(false);
    }
  });
});

import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import {
  drawVectorGround, setGroundStyle, groundStyle, setWinterBlend, getWinterBlend,
  slopeLight, slopeOfHeights, softSlope,
} from '../js/renderer/svg/infrastructure/groundSvg.js';
import { drawGround, drawCliffWalls, drawTerrainRichness } from '../js/renderer/layers/terrain.js';
import { roadBands, ribbonItems, junctionItems } from '../js/renderer/svg/infrastructure/roadSvg.js';
import { railRibbonItems, RAIL_COLORS, offsetPolyline } from '../js/renderer/svg/infrastructure/railSvg.js';
import { shadeRoad } from '../js/renderer/net/roadStyle.js';
import { netTileSprite, svgRailScene } from '../js/renderer/net/texTile.js';
import { drawRailSpan } from '../js/renderer/net/drawRail.js';
import { drawTramOverlay } from '../js/renderer/layers/transport.js';

function createMockCtx(width = 256, height = 128) {
  const ops = [];
  const fills = [];
  const strokes = [];
  const fillRects = [];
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
    getTransform() { return { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }; },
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
    arc(x, y, r) { ops.push(['arc', x, y, r]); },
    quadraticCurveTo() {},
    setLineDash() {},
    fill() { fills.push(this.fillStyle); ops.push(['fill', this.fillStyle]); },
    stroke() { strokes.push(this.strokeStyle); ops.push(['stroke', this.strokeStyle, this.lineWidth]); },
    clearRect() {},
    fillRect(x, y, w, h) { fillRects.push({ x, y, w, h, fill: this.fillStyle }); ops.push(['fillRect', this.fillStyle]); },
    drawImage() { ops.push(['drawImage']); },
    createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    putImageData() {},
    createLinearGradient() {
      const g = { stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    },
  };
  return { ctx, ops, fills, strokes, fillRects, gradients };
}

function makeMap(W = 8, H = 8, terrain = 'grass', height = 0) {
  const tiles = Array.from({ length: W * H }, () => ({
    terrain, height, road: 0, rail: 0, tram: 0, building: null,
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
      const rec = createMockCtx(136, 68);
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
beforeEach(() => {
  savedStyle = groundStyle();
  savedWinter = getWinterBlend();
  setGroundStyle('vector');
  setWinterBlend(0);
});
afterEach(() => {
  setGroundStyle(savedStyle);
  setWinterBlend(savedWinter);
});

describe('Wave 32 groundSvg micro-texture, slope, winter blend & water', () => {
  test('draws deterministic micro-texture dabs on flat tiles and respects winterBlend without Math.random', () => {
    withMockBrowser(() => withNoMathRandom(() => {
      const map = makeMap(6, 6, 'grass', 0);
      map.tiles[2 * 6 + 3].terrain = 'desert';
      map.tiles[3 * 6 + 2].terrain = 'rock';
      const snap = JSON.stringify(map);

      const recA = createMockCtx();
      const recB = createMockCtx();
      expect(drawVectorGround(recA.ctx, map, 2, 2, 100, 100, [0, 0, 0, 0], null, false, 0)).toBe(true);
      expect(drawVectorGround(recB.ctx, map, 2, 2, 100, 100, [0, 0, 0, 0], null, false, 0)).toBe(true);
      expect(recA.fillRects.length).toBeGreaterThanOrEqual(4);
      expect(JSON.stringify(recA.ops)).toBe(JSON.stringify(recB.ops));

      const recDesert = createMockCtx();
      expect(drawVectorGround(recDesert.ctx, map, 3, 2, 100, 100, [0, 0, 0, 0], null, false, 0)).toBe(true);
      expect(recDesert.strokes.length).toBeGreaterThanOrEqual(1);

      const recWinter = createMockCtx();
      expect(drawVectorGround(recWinter.ctx, map, 2, 2, 100, 100, [0, 0, 0, 0], null, false, 0.85)).toBe(true);
      expect(recWinter.fillRects.some((r) => String(r.fill).includes('197, 214, 228') || String(r.fill).includes('244, 248, 252') || String(r.fill).includes('186, 206, 224') || String(r.fill).includes('252, 253, 255'))).toBe(true);
      expect(JSON.stringify(map)).toBe(snap);
    }));
  });

  test('drawWater renders depth-noise modulation, ripple strokes, and layered coastal foam', () => {
    withMockBrowser(() => withNoMathRandom(() => {
      const map = makeMap(4, 4, 'water', 0);
      map.tiles[1 * 4 + 0].terrain = 'grass';
      const rec = createMockCtx();
      expect(drawVectorGround(rec.ctx, map, 1, 1, 100, 100, [0, 0, 0, 0], null)).toBe(true);
      expect(rec.fillRects.length).toBeGreaterThanOrEqual(4);
      expect(rec.strokes.length).toBeGreaterThanOrEqual(6);
      expect(rec.strokes.some((s) => String(s).includes('208, 236, 248'))).toBe(true);
      expect(rec.strokes.some((s) => String(s).includes('232, 246, 252'))).toBe(true);
    }));
  });

  test('slopeOfHeights blends 3x3 term and matches softSlope; slopeLight respects widened bounds', () => {
    const W = 8, H = 8, cw = W + 1;
    const data = new Float32Array(cw * cw);
    for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) data[y * cw + x] = (x === 4 && y === 4) ? 2 : 0;
    const hs = { data, cw, W, H, cornerH: (x, y) => data[Math.max(0, Math.min(H, y)) * cw + Math.max(0, Math.min(W, x))] };
    const a = slopeOfHeights(hs, 3, 4);
    const b = softSlope(hs.cornerH, 3, 4);
    expect(a[0]).toBeCloseTo(b[0], 6);
    expect(a[1]).toBeCloseTo(b[1], 6);
    expect(slopeLight(50, 50)).toBeLessThanOrEqual(1.10);
    expect(slopeLight(-50, -50)).toBeGreaterThanOrEqual(0.89);
  });
});

describe('Wave 32 terrain.js cliff detail, skirt strata & verge gravel', () => {
  test('drawCliffWalls layers fissures, scree pebbles, turf-lip shadow & coastal moss/tide-line deterministically', () => {
    withMockBrowser(() => withNoMathRandom(() => {
      const map = makeMap(4, 4, 'grass', 3);
      map.tiles[2 * 4 + 1].height = 0; // SW drop = 3
      map.tiles[1 * 4 + 2].terrain = 'water';
      map.tiles[1 * 4 + 2].height = 0; // SE coastal drop = 3
      const snap = JSON.stringify(map);

      const rec1 = createMockCtx();
      const rec2 = createMockCtx();
      drawCliffWalls(rec1.ctx, map, 1, 1, 100, 100, map.tiles[1 * 4 + 1]);
      drawCliffWalls(rec2.ctx, map, 1, 1, 100, 100, map.tiles[1 * 4 + 1]);
      expect(rec1.ops).toEqual(rec2.ops);
      expect(rec1.strokes.some((s) => String(s).includes('28, 24, 22'))).toBe(true); // fissures
      expect(rec1.strokes.some((s) => String(s).includes('20, 18, 16'))).toBe(true); // turf-lip shadow
      expect(rec1.fillRects.some((r) => String(r.fill).includes('104, 96, 86'))).toBe(true); // scree
      expect(rec1.fillRects.some((r) => String(r.fill).includes('54, 94, 58'))).toBe(true); // coastal moss
      expect(rec1.strokes.some((s) => String(s).includes('214, 228, 232'))).toBe(true); // tide-line
      expect(JSON.stringify(map)).toBe(snap);
    }));
  });

  test('drawGround draws skirt soil/bedrock strata on map edges and verge gravel in drawTerrainRichness', () => {
    withMockBrowser(() => withNoMathRandom(() => {
      const map = makeMap(4, 4, 'grass', 1);
      map.tiles[3 * 4 + 3].road = 5;
      const rec = createMockCtx();
      drawGround(rec.ctx, map, 3, 3, 100, 100, 0, [1, 1, 1, 1], null, 0);
      expect(rec.fills.some((f) => String(f).includes('72, 58, 42'))).toBe(true); // subsoil strata
      expect(rec.fills.some((f) => String(f).includes('44, 38, 34'))).toBe(true); // bedrock strata
      expect(rec.strokes.some((s) => String(s).includes('18, 14, 10'))).toBe(true); // skirt top-edge AO
      expect(rec.fills.some((f) => String(f).includes('128, 118, 102'))).toBe(true); // verge gravel
    }));
  });
});

describe('Wave 32 roadSvg & roadStyle materiality', () => {
  test('roadBands and junctionItems include wear, aggregate grain, kerb bevel, paver variation & bridge coping', () => {
    const town = { paved: true, cls: 0, hwy: false, lanes: 2 };
    const bands = roadBands(town);
    expect(bands.some((b) => b.role === 'kerb-hi')).toBe(true);
    expect(bands.some((b) => b.role === 'gutter-ao')).toBe(true);
    expect(bands.some((b) => b.role === 'wear')).toBe(true);
    expect(bands.some((b) => b.role === 'grain')).toBe(true);
    expect(bands.some((b) => b.role === 'walk-var')).toBe(true);

    const bridgeBands = roadBands({ ...town, bridge: true });
    expect(bridgeBands.some((b) => b.role === 'parapet-coping')).toBe(true);
    expect(bridgeBands.some((b) => b.role === 'parapet-joint')).toBe(true);
    expect(bridgeBands.some((b) => b.role === 'parapet-shadow')).toBe(true);

    const plaza = junctionItems(15, town);
    expect(plaza.some((it) => it.fill === '#b5afa3' || it.fill === '#c6c0b5')).toBe(true);
    expect(plaza.some((it) => it.stroke === '#958f83')).toBe(true);

    const rib = ribbonItems([{ p: [-6, 64, 134, 64], t0: 0 }], town);
    expect(rib.some((it) => it.stroke === '#363b43')).toBe(true);
    expect(rib.some((it) => it.stroke === '#454b54')).toBe(true);
  });

  test('shadeRoad produces deterministic pixel variation for tire tracks and aggregate', () => {
    const out = new Uint8ClampedArray(8);
    const ok1 = shadeRoad(out, 0, 0.08, 0.2, { paved: true, cls: 0, hwy: false, aa: 0.01, px: 11, py: 7, lanes: 2 });
    const ok2 = shadeRoad(out, 4, 0.08, 0.2, { paved: true, cls: 0, hwy: false, aa: 0.01, px: 12, py: 7, lanes: 2 });
    expect(ok1).toBe(true);
    expect(ok2).toBe(true);
    expect(out[0] !== out[4] || out[1] !== out[5] || out[2] !== out[6]).toBe(true);
  });
});

describe('Wave 32 railSvg, texTile, drawRail & transport integration', () => {
  test('railRibbonItems emits ballast, sleepers, tie-plates, dual rails, and bridge-deck mode', () => {
    const poly = [{ p: [-6, 64, 134, 64], t0: 0 }];
    const land = railRibbonItems(poly, { bridge: false, concrete: false });
    expect(land.some((it) => it.role === 'ballast-shoulder')).toBe(true);
    expect(land.some((it) => it.role === 'ballast-speckle')).toBe(true);
    expect(land.some((it) => it.role === 'ballast-trough')).toBe(true);
    expect(land.some((it) => it.role === 'sleeper' && it.stroke === RAIL_COLORS.sleeperTimber)).toBe(true);
    expect(land.some((it) => it.role === 'tie-plate')).toBe(true);
    expect(land.some((it) => it.role === 'rail-web')).toBe(true);
    expect(land.some((it) => it.role === 'rail-patina')).toBe(true);
    expect(land.some((it) => it.role === 'rail-head')).toBe(true);

    const bridge = railRibbonItems(poly, { bridge: true, concrete: true });
    expect(bridge.some((it) => it.role === 'parapet')).toBe(true);
    expect(bridge.some((it) => it.role === 'parapet-joint')).toBe(true);
    expect(bridge.some((it) => it.role === 'deck-plank')).toBe(true);
    expect(bridge.some((it) => it.role === 'sleeper' && it.stroke === RAIL_COLORS.sleeperConcrete)).toBe(true);
    expect(offsetPolyline([0, 0, 10, 0], 5)).toEqual([0, 5, 10, 5]);
  });

  test('texTile svgRailScene & netTileSprite wire railSvg cleanly with zero Math.random', () => {
    withMockBrowser(() => withNoMathRandom(() => {
      const map = makeMap(5, 1, 'grass', 0);
      for (let x = 0; x < 5; x++) map.tiles[x].rail = x === 0 ? 2 : x === 4 ? 8 : 10;
      map.tiles[2].terrain = 'water';
      const snap = JSON.stringify(map);

      const bridgeScene = svgRailScene(map, 2, 0, true);
      expect(bridgeScene).toBeTruthy();
      expect(bridgeScene.items.some((it) => it.role === 'deck-plank')).toBe(true);
      expect(bridgeScene.items.some((it) => it.fill === '#6b675f')).toBe(true); // abutment

      const sp = netTileSprite(map, 2, 0, true);
      expect(sp).toBeTruthy();
      expect(JSON.stringify(map)).toBe(snap);
    }));
  });

  test('drawRailSpan and drawTramOverlay render ballast/tie-plate and railhead highlight details', () => {
    withNoMathRandom(() => {
      const rec = createMockCtx();
      const e = { len: new Float32Array([0, 1]) };
      const S = new Float32Array([20, 20, 80, 50]);
      drawRailSpan(rec.ctx, e, 0, S, 2, false);
      expect(rec.strokes.includes('#6c6252')).toBe(true);
      expect(rec.strokes.includes('#e4e8ee')).toBe(true);
      expect(rec.fillRects.some((r) => r.fill === '#2d2c30')).toBe(true); // tie-plates

      const tramRec = createMockCtx();
      drawTramOverlay(tramRec.ctx, { tram: 5, rail: 0 }, 100, 100, [0, 0, 0, 0]);
      expect(tramRec.strokes.includes('#25272b')).toBe(true);
      expect(tramRec.strokes.includes('#cfd5dc')).toBe(true);
    });
  });
});

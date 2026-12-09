import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  drawLandBridgeBack,
  drawLandBridgeFront,
  drawLandBridgeDeck,
} from '../js/renderer/sprites/landBridge.js';
import { PAD_TOP } from '../js/renderer/objectCache.js';
import { Camera } from '../js/renderer/camera.js';
import { GroundCache } from '../js/renderer/groundCache.js';
import { setGroundStyle, setWinterBlend, drawVectorGround } from '../js/renderer/svg/infrastructure/groundSvg.js';
import { SpriteCache, SPRITE_CACHE_MAX } from '../js/renderer/sprites/canvas.js';
import { createNationSpriteCache } from '../js/renderer/nationSpriteCache.js';
import { Smoke, KIND_SMOKE, KIND_EXPLOSION } from '../js/renderer/particles.js';
import { spawnBubble, drawBubbles, clearBubbles } from '../js/renderer/bubbles.js';
import { setReduceMotion, isReduceMotion } from '../js/renderer/vehicleFx.js';
import {
  drawWarmEmissivePools,
  drawTimeOfDayColorGrade,
} from '../js/renderer/layers/colorGradePass.js';
import { drawDisasters } from '../js/renderer/layers/disasters.js';
import { drawOverlays, createOverlayState } from '../js/renderer/layers/overlays.js';
import { drawSegment } from '../js/renderer/layers/objects.js';
import {
  getCityBuildingIndex,
  prepareCityBuildingBuckets,
} from '../js/renderer/layers/cityBuildings.js';
import { drawHighSpeedViaductEdge } from '../js/renderer/sprites/viaductRail.js';
import { SVG_SPRITES_MAX } from '../js/renderer/net/texTile.js';
import { Renderer } from '../js/renderer/renderer.js';
import { toylandState } from '../js/renderer/pack/toyland.js';
import { industryAnimState } from '../js/renderer/pack/industries.js';
import {
  vectorVehicleSprite,
  clearVehicleSprites,
  vehicleSpriteCacheStats,
  VEH_SPRITE_CACHE_MAX,
} from '../js/renderer/svg/vehicles/vehicleSvg.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function mockAddColorStop(o, c) { this.stops.push([o, c]); }

function createMockCtx() {
  const ops = [];
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineCap: 'butt',
    lineJoin: 'miter',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    ops,
  };
  for (const name of [
    'save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo',
    'arc', 'ellipse', 'rect', 'roundRect', 'quadraticCurveTo', 'bezierCurveTo',
    'fill', 'stroke', 'fillRect', 'strokeRect', 'clearRect', 'clip',
    'setLineDash', 'translate', 'rotate', 'scale', 'setTransform',
    'drawImage', 'fillText', 'strokeText',
  ]) {
    ctx[name] = (...args) => {
      ops.push({ op: name, args, fillStyle: ctx.fillStyle, strokeStyle: ctx.strokeStyle, globalAlpha: ctx.globalAlpha });
    };
  }
  ctx.measureText = (t) => ({ width: String(t).length * 6 });
  ctx.createLinearGradient = (...args) => ({ kind: 'linear', args, stops: [], addColorStop: mockAddColorStop });
  ctx.createRadialGradient = (...args) => ({ kind: 'radial', args, stops: [], addColorStop: mockAddColorStop });
  ctx.getTransform = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  return ctx;
}

function makeFlatMap(w = 16, h = 16) {
  const tiles = [];
  for (let i = 0; i < w * h; i++) {
    tiles.push({ terrain: 'grass', height: 1, rail: 0, road: 0 });
  }
  return { width: w, height: h, tiles };
}

describe('Wave 25 P0 — Land Bridge Back/Front Split & Diagonal Depth-Sort', () => {
  test('drawLandBridgeBack draws piers/slab/back parapet while drawLandBridgeFront draws front parapet only', () => {
    const prevDoc = globalThis.document;
    globalThis.document = {
      createElement(tag) {
        if (tag === 'canvas') {
          const c = createMockCtx();
          return { width: 0, height: 0, getContext: () => c };
        }
        return {};
      },
    };
    try {
    const map = makeFlatMap(10, 10);
    // Straight N-S rail bridge (bits = 1 | 4 = 5 -> NW=8, NE=1, SE=2, SW=4; NW/NE back & SE/SW front)
    // Use bit 1|4 so W(8) and E(2) have parapets: NW(8) is back, SE(2) is front
    const tile = { terrain: 'grass', height: 1, bridgeDeck: 3, rail: 5, bridgeType: 'steel_girder' };
    const heights = { tileCorners: () => [1, 1, 1, 1], centerH: () => 1 };

    const backCtx = createMockCtx();
    drawLandBridgeBack(backCtx, tile, 100, 100, heights, map, 4, 4);
    expect(backCtx.ops.length).toBeGreaterThan(10);

    const frontCtx = createMockCtx();
    drawLandBridgeFront(frontCtx, tile, 100, 100, heights, map, 4, 4);
    expect(frontCtx.ops.length).toBeGreaterThan(0);
    // Front pass must be strictly lighter (only front parapet chords, no piers/slab)
    expect(frontCtx.ops.length).toBeLessThan(backCtx.ops.length);

    // Wrapper calls both passes
    const fullCtx = createMockCtx();
    drawLandBridgeDeck(fullCtx, tile, 100, 100, heights, map, 4, 4);
    expect(fullCtx.ops.length).toBe(backCtx.ops.length + frontCtx.ops.length);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  test('renderer.js invokes drawLandBridgeBack before vehicles and drawLandBridgeFront after vehicles, and aircraft above colorGrade/atmosphere', () => {
    const src = readFileSync(resolve(ROOT, 'js/renderer/renderer.js'), 'utf8');
    const idxBack = src.indexOf('drawLandBridgeBack(');
    const idxSeg = src.indexOf('drawSegment(ctx, s');
    const idxCity = src.indexOf('cityPass.drawItem(');
    const idxFront = src.indexOf('drawLandBridgeFront(');
    const idxGrade = src.indexOf('drawTimeOfDayColorGrade(');
    const idxAtmo = src.indexOf('drawAtmosphereOverlay(');
    const idxAir = src.indexOf('drawAircraftLayer(');

    expect(idxBack).toBeGreaterThan(-1);
    expect(idxSeg).toBeGreaterThan(idxBack);
    expect(idxCity).toBeGreaterThan(idxSeg);
    expect(idxFront).toBeGreaterThan(idxSeg);
    expect(idxAir).toBeGreaterThan(idxGrade);
    expect(idxAir).toBeGreaterThan(idxAtmo);
  });

  test('prepareCityBuildingBuckets buckets visible city buildings by south-most footprint diagonal', () => {
    const map = makeFlatMap(20, 20);
    // 2x2 building at (3, 4) -> south-most corner is (4, 5) -> frontD = 9
    map.tiles[4 * 20 + 3].building = { type: 'city', anchor: true, originX: 3, originY: 4, w: 2, h: 2, floors: 4, stage: 3 };
    const game = { state: { map, tick: 10, cityBuildings: [] } };
    const heights = { tileH: () => 1 };
    const pass = prepareCityBuildingBuckets(game, heights, { x0: 0, y0: 0, x1: 19, y1: 19 });
    expect(pass.count).toBe(1);
    expect(pass.buckets.has(9)).toBe(true);
    expect(pass.buckets.get(9).length).toBe(1);
  });
});

describe('Wave 25 P0 — Tall Tower Clipping & HiDPI Nation Sprite Cache', () => {
  test('objectCache PAD_TOP >= 340, camera visibleTileRange bottom padding >= 340, and renderer bottom cull >= r.y1 + 340', () => {
    expect(PAD_TOP).toBeGreaterThanOrEqual(340);

    const cam = new Camera();
    cam.setMap(128, 128);
    cam.setViewport(800, 600);
    cam.centerOn(64, 64, 0);
    const range = cam.visibleTileRange();
    // With >= 340px bottom padding, range.y1 and range.x1 extend well beyond the center
    expect(range.x1 - 64).toBeGreaterThanOrEqual(14);
    expect(range.y1 - 64).toBeGreaterThanOrEqual(14);

    const src = readFileSync(resolve(ROOT, 'js/renderer/renderer.js'), 'utf8');
    expect(src).toContain('r.y1 + 340');
  });

  test('nationSpriteCache uses 5-arg HiDPI drawImage scaling and zeroes canvas on LRU eviction', () => {
    const created = [];
    const factory = (w, h) => {
      const ctx = createMockCtx();
      const canvas = { width: w, height: h, getContext: (t) => (t === '2d' ? ctx : null) };
      created.push(canvas);
      return canvas;
    };
    const cache = createNationSpriteCache({ canvasFactory: factory, maxEntries: 2 });
    const screenCtx = createMockCtx();

    const res = cache.drawCachedBuilding(screenCtx, 'mudbrick_huts', 300, 200, 0, { footprint: [1, 1], scale: 2 });
    expect(res.drawn).toBe(true);
    expect(res.mode).toBe('cached');

    const drawCall = screenCtx.ops.find((o) => o.op === 'drawImage');
    expect(drawCall).toBeDefined();
    expect(drawCall.args.length).toBe(5);
    // 1x1 preset is 112x120 with anchor (56, 88); baked at 2x -> 224x240, drawn at logical (300-56, 200-88, 112, 120)
    expect(drawCall.args[1]).toBe(300 - 56);
    expect(drawCall.args[2]).toBe(200 - 88);
    expect(drawCall.args[3]).toBe(112);
    expect(drawCall.args[4]).toBe(120);

    // Fill past maxEntries=2 to trigger LRU eviction and verify canvas zeroing
    cache.drawCachedBuilding(screenCtx, 'stone_granary', 100, 100, 0, { footprint: [1, 1], scale: 1 });
    cache.drawCachedBuilding(screenCtx, 'elder_circle', 100, 100, 0, { footprint: [1, 1], scale: 1 });
    expect(cache.getStats().evictions).toBe(1);
    expect(created[0].width).toBe(0);
    expect(created[0].height).toBe(0);
  });
});

describe('Wave 25 P0/P1 — Cache Bounding & GroundCache.dispose()', () => {
  test('SpriteCache enforces <= 1024 LRU cap and zeroes evicted canvases', () => {
    expect(SPRITE_CACHE_MAX).toBeLessThanOrEqual(1024);
    const cache = new SpriteCache(3);
    const canvases = [];
    for (let i = 0; i < 4; i++) {
      cache.get(`k${i}`, () => {
        const c = { width: 64, height: 64 };
        canvases.push(c);
        return { canvas: c, w: 32, h: 32, ax: 16, ay: 16 };
      });
    }
    expect(cache.map.size).toBe(3);
    expect(canvases[0].width).toBe(0);
    expect(canvases[0].height).toBe(0);
    expect(canvases[1].width).toBe(64);
  });

  test('vehicleSvg cache key excludes info.id and enforces <= 512 LRU cap with canvas disposal', () => {
    expect(VEH_SPRITE_CACHE_MAX).toBeLessThanOrEqual(512);
    // Provide lightweight DOM/Path2D shims for Node test runtime
    const prevDoc = globalThis.document;
    const prevPath2D = globalThis.Path2D;
    const createdCanvases = [];
    globalThis.Path2D = class MockPath2D { constructor(d) { this.d = d; } };
    globalThis.document = {
      createElement(tag) {
        if (tag === 'canvas') {
          const ctx = createMockCtx();
          const c = { width: 0, height: 0, getContext: () => ctx };
          createdCanvases.push(c);
          return c;
        }
        return {};
      },
    };
    try {
      clearVehicleSprites();
      const s1 = vectorVehicleSprite('bus', 2, 'PASS', 0.5, { id: 101, modelId: 'city_bus', kind: 'road' });
      const s2 = vectorVehicleSprite('bus', 2, 'PASS', 0.5, { id: 999, modelId: 'city_bus', kind: 'road' });
      expect(s1).not.toBeNull();
      expect(s2).toBe(s1); // identical visual state -> same cached sprite despite different info.id
      expect(vehicleSpriteCacheStats().vehicles).toBe(1);

      // Push > 512 distinct visual keys to trigger LRU eviction and verify evicted canvas is zeroed
      const firstCanvas = s1.canvas;
      expect(firstCanvas.width).toBeGreaterThan(0);
      for (let i = 0; i < 530; i++) {
        vectorVehicleSprite('bus', 2, 'PASS', 0.5, { id: i, modelId: 'city_bus', kind: 'road', colour: `#${String(i).padStart(6, '0')}` });
      }
      expect(vehicleSpriteCacheStats().vehicles).toBeLessThanOrEqual(512);
      expect(firstCanvas.width).toBe(0);
      expect(firstCanvas.height).toBe(0);
    } finally {
      clearVehicleSprites();
      globalThis.document = prevDoc;
      globalThis.Path2D = prevPath2D;
    }
  });

  test('texTile SVG_SPRITES_MAX is capped at 2048', () => {
    expect(SVG_SPRITES_MAX).toBeLessThanOrEqual(2048);
  });

  test('GroundCache.dispose() unsubscribes both ground style and winter blend listeners', () => {
    const gc = new GroundCache();
    let invalidations = 0;
    const origInvalidate = gc.invalidate.bind(gc);
    gc.invalidate = (...args) => { invalidations++; return origInvalidate(...args); };

    setGroundStyle('classic');
    setGroundStyle('vector');
    setWinterBlend(0.45);
    setWinterBlend(0);
    const beforeDispose = invalidations;
    expect(beforeDispose).toBeGreaterThan(0);

    gc.dispose();
    setGroundStyle('classic');
    setGroundStyle('vector');
    setWinterBlend(0.85);
    setWinterBlend(0);
    expect(invalidations).toBe(beforeDispose);
  });
});

describe('Wave 25 P0/P1 — Pause, Particles, ReduceMotion & Performance', () => {
  test('Smoke.draw freezes when dt=0, culls off-screen particles, and uses dt-scaled damping', () => {
    const smoke = new Smoke();
    smoke.add(100, 100, 3, KIND_SMOKE, 2.0);
    smoke.add(5000, 5000, 3, KIND_SMOKE, 2.0); // off-screen
    const x0 = smoke.x[0], y0 = smoke.y[0], age0 = smoke.age[0], vy0 = smoke.vy[0];

    const ctxPause = createMockCtx();
    smoke.draw(ctxPause, 0, { x0: 0, y0: 0, x1: 300, y1: 300 });
    expect(smoke.x[0]).toBe(x0);
    expect(smoke.y[0]).toBe(y0);
    expect(smoke.age[0]).toBe(age0);
    expect(smoke.vy[0]).toBe(vy0);
    // Only the on-screen particle drew its 2-lobe volumetric puff (off-screen particle at 5000,5000 was culled)
    expect(ctxPause.ops.filter((o) => o.op === 'arc').length).toBe(2);

    // dt-scaled damping check: 2 steps of 0.05s should match 1 step of 0.1s for explosion vx damping
    const sA = new Smoke();
    sA.add(50, 50, 3, KIND_EXPLOSION, 5.0);
    sA.vx[0] = 20;
    const sB = new Smoke();
    sB.add(50, 50, 3, KIND_EXPLOSION, 5.0);
    sB.vx[0] = 20;

    const c = createMockCtx();
    sA.draw(c, 0.05);
    sA.draw(c, 0.05);
    sB.draw(c, 0.1);
    expect(Math.abs(sA.vx[0] - sB.vx[0])).toBeLessThan(1e-4);
  });

  test('renderer.render(dt, { paused: true }) freezes frame, animFrames, and particles', () => {
    const map = makeFlatMap(8, 8);
    const mockCanvas = {
      width: 320,
      height: 240,
      clientWidth: 320,
      clientHeight: 240,
      getContext: () => createMockCtx(),
    };
    const game = {
      state: {
        map,
        tick: 10,
        vehicles: [],
        industries: [],
        towns: [],
        stations: [],
        company: { colour: '#2563eb' },
        settings: {},
      },
      getVehicleSegments: () => [],
    };
    const renderer = new Renderer(mockCanvas, game, { secondary: true, fixedView: true });
    renderer.ground.draw = () => {}; // avoid offscreen DOM canvas in Node test
    renderer.objCache.enabled = false;
    renderer.camera.setViewport(320, 240);
    renderer.camera.centerOn(4, 4);

    renderer.smoke.add(0, 0, 3, KIND_SMOKE, 5.0);
    renderer.floating.add(0, 0, '+$100', '#4ade80');

    renderer.render(0.05, { paused: false });
    const frameAfterRun = renderer.frame;
    const smokeAgeAfterRun = renderer.smoke.age[0];
    const floatAgeAfterRun = renderer.floating.items[0].age;
    expect(frameAfterRun).toBe(1);
    expect(smokeAgeAfterRun).toBeGreaterThan(0);

    renderer.render(0.5, { paused: true });
    expect(renderer.frame).toBe(frameAfterRun);
    expect(toylandState.animFrame).toBe(frameAfterRun);
    expect(industryAnimState.frame).toBe(frameAfterRun);
    expect(renderer.smoke.age[0]).toBe(smokeAgeAfterRun);
    expect(renderer.floating.items[0].age).toBe(floatAgeAfterRun);
  });

  test('isReduceMotion() gates bubbles, night flicker, UFO lights, map pings, and service strobes', () => {
    const prev = isReduceMotion();
    try {
      setReduceMotion(true);
      clearBubbles();

      // 1. Toyland bubbles disabled under reduceMotion
      spawnBubble(10, 10);
      const bCtx = createMockCtx();
      drawBubbles(bCtx, { sprites: {}, atlases: [] }, 0.05);
      expect(bCtx.ops.length).toBe(0);

      // 2. Night flicker eliminated (identical output across ticks)
      const state = {
        map: makeFlatMap(8, 8),
        nationBuildings: [{ id: 1, buildingId: 'forge', x: 3, y: 3, footprint: [1, 1] }],
        vehicles: [],
      };
      const profileFn = () => ({ colorRgb: [255, 168, 72], radius: 30, intensity: 0.8, flicker: 0.35 });
      const grade = { emissiveStrength: 1.0, hour: 0 };
      const cA = createMockCtx();
      const cB = createMockCtx();
      drawWarmEmissivePools(cA, state, null, { x0: 0, y0: 0, x1: 7, y1: 7 }, grade, profileFn, 1);
      drawWarmEmissivePools(cB, state, null, { x0: 0, y0: 0, x1: 7, y1: 7 }, grade, profileFn, 17);
      expect(cA.ops).toEqual(cB.ops);

      // 3. UFO lights static across frames
      const dState = { disasters: { ufo: { x: 4, y: 4, alt: 1 } } };
      const uA = createMockCtx();
      const uB = createMockCtx();
      drawDisasters(uA, dState, () => ({ x: 50, y: 50 }), 0);
      drawDisasters(uB, dState, () => ({ x: 50, y: 50 }), 8);
      expect(uA.ops).toEqual(uB.ops);

      // 4. Service strobes static across frames (firetruck lightbar)
      const sA = createMockCtx();
      const sB = createMockCtx();
      drawSegment(sA, { _serviceTrip: { role: 'firetruck', dir: 4 }, _frame: 0 }, 50, 50, false);
      drawSegment(sB, { _serviceTrip: { role: 'firetruck', dir: 4 }, _frame: 6 }, 50, 50, false);
      expect(sA.ops).toEqual(sB.ops);

      // 5. Map pings draw steady static ring instead of pulsing concentric rings
      const oState = createOverlayState();
      oState.mapPings.push({ x: 4, y: 4, sender: 'P1', createdAt: Date.now() - 100, expiresAt: Date.now() + 9000 });
      const pCtx = createMockCtx();
      drawOverlays(pCtx, makeFlatMap(8, 8), oState);
      const pingEllipses = pCtx.ops.filter((o) => o.op === 'ellipse');
      // 1 static ring + 1 ground anchor dot = 2 ellipses (instead of 2 expanding rings + 1 dot = 3)
      expect(pingEllipses.length).toBe(2);
    } finally {
      setReduceMotion(prev);
    }
  });

  test('drawTimeOfDayColorGrade skips zero-alpha passes, getCityBuildingIndex caches, and viaductRail culls off-screen spans', () => {
    const ctx = createMockCtx();
    const zeroRes = drawTimeOfDayColorGrade(ctx, { ambientAlpha: 0, keyAlpha: 0, neutralWashAlpha: 0, vignetteAlpha: 0 }, { width: 800, height: 600 });
    expect(zeroRes).toEqual({ applied: false, layers: 0 });
    expect(ctx.ops.length).toBe(0);

    const partialRes = drawTimeOfDayColorGrade(ctx, { ambientAlpha: 0.2, keyAlpha: 0, neutralWashAlpha: 0, vignetteAlpha: 0 }, { width: 800, height: 600 });
    expect(partialRes).toEqual({ applied: true, layers: 1 });
    expect(ctx.ops.filter((o) => o.op === 'fillRect').length).toBe(1);

    // Shared city building index caches by array identity and invalidates on mutation
    const list = [{ id: 'cb1', originX: 2, originY: 3 }];
    const st = { cityBuildings: list };
    const idx1 = getCityBuildingIndex(st);
    const idx2 = getCityBuildingIndex(st);
    expect(idx1).toBe(idx2);
    expect(idx1.byId.get('cb1')).toBe(list[0]);
    list.push({ id: 'cb2', originX: 5, originY: 6 });
    const idx3 = getCityBuildingIndex(st);
    expect(idx3).not.toBe(idx1);
    expect(idx3.byCoord.get('5,6')).toBe(list[1]);

    // Viaduct edge culled when completely outside viewport
    const vCtx = createMockCtx();
    const farEdge = { pts: new Float32Array([100, 100, 101, 100]), len: new Float32Array([0, 1]), trk: 3 };
    drawHighSpeedViaductEdge(vCtx, farEdge, { surfaceH: () => 0 }, 3, { x0: -100, y0: -100, x1: 100, y1: 100 });
    expect(vCtx.ops.length).toBe(0);
  });

  test('groundSvg drawWater chains N+W shoreline corners seamlessly across the 3 -> 0 wrap', () => {
    const prevDoc = globalThis.document;
    const prevPath2D = globalThis.Path2D;
    globalThis.document = {};
    globalThis.Path2D = class MockPath2D { constructor(d) { this.d = d; } };
    try {
    setGroundStyle('vector');
    const map = makeFlatMap(3, 3);
    // Center tile (1,1) is water; N=(1,0) and W=(0,1) are land -> on = [true, false, false, true]
    map.tiles[1 * 3 + 1].terrain = 'water';
    map.tiles[1 * 3 + 2].terrain = 'water';
    map.tiles[2 * 3 + 1].terrain = 'water';
    const ctx = createMockCtx();
    drawVectorGround(ctx, map, 1, 1, 0, 0, [0, 0, 0, 0], 1);
    // After the clip path and open-water ripple pass, each chained shore stroke (shallow2, shallow, shoal, shelf, foamGlow, foam, secondary foam)
    // should use a single moveTo (continuous W -> N -> E polyline across the 3 -> 0 wrap)
    let moveCount = 0;
    let shoreStrokes = 0;
    for (const o of ctx.ops) {
      if (o.op === 'beginPath') moveCount = 0;
      else if (o.op === 'moveTo') moveCount++;
      else if (o.op === 'stroke') {
        // Skip open-water ripples and Wave 39 organic broken foam strokes (3 segments/edge)
        if (
          o.strokeStyle === 'rgba(208, 236, 248, 0.18)' ||
          o.strokeStyle === 'rgba(214,238,248,0.12)' ||
          o.strokeStyle === 'rgba(240,249,252,0.32)' ||
          o.strokeStyle === 'rgba(232, 246, 252, 0.22)'
        ) continue;
        expect(moveCount).toBe(1);
        shoreStrokes++;
      }
    }
    expect(shoreStrokes).toBe(4);
    } finally {
      globalThis.document = prevDoc;
      globalThis.Path2D = prevPath2D;
    }
  });
});

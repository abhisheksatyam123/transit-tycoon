/**
 * Wave 2 verification:
 *  - Zero static imports of renderer.js in GpuRenderer.ts, screenshot.js, and extraViewport.js
 *  - BaseOverlayRenderer works standalone without GroundCache / ObjectChunkCache
 *  - Fast field-by-field _overlayKey tracks overlay changes without JSON.stringify
 *  - groundChunkSignature matches GroundCache.prototype.signature
 *  - _chunkVersions fast-path skips steady-state signature recomputation in GroundCache & ObjectChunkCache
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { BaseOverlayRenderer } from '../js/renderer/baseOverlayRenderer.js';
import { Gpu2DRenderer } from '../js/gpu2d/Gpu2DRenderer.js';
import { groundChunkSignature } from '../js/renderer/chunkSignature.js';
import { GroundCache } from '../js/renderer/groundCache.js';
import { ObjectChunkCache } from '../js/renderer/objectCache.js';
import { Heights } from '../js/renderer/heights.js';
import { ensureChunkVersions, markTileDirty } from '../js/simulation/map.js';
import { flatGame } from './helpers.js';

function makeMockCtx() {
  const noop = () => {};
  return {
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    rect: noop,
    roundRect: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    fillRect: noop,
    strokeRect: noop,
    clearRect: noop,
    drawImage: noop,
    fillText: noop,
    strokeText: noop,
    translate: noop,
    scale: noop,
    setTransform: noop,
    setLineDash: noop,
    measureText: (t) => ({ width: String(t || '').length * 7 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    imageSmoothingEnabled: true,
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  };
}

function makeMockCanvas(w = 640, h = 480) {
  const ctx = makeMockCtx();
  return {
    width: w,
    height: h,
    clientWidth: w,
    clientHeight: h,
    style: {},
    getContext: () => ctx,
  };
}

describe('WebGPU-only renderer architecture & decoupling', () => {
  test('Gpu2DRenderer.js extends BaseOverlayRenderer with zero Three.js/WebGL2/Canvas-renderer imports', () => {
    const src = readFileSync('js/gpu2d/Gpu2DRenderer.js', 'utf8');
    expect(src).toContain("from '../renderer/baseOverlayRenderer.js'");
    expect(src).toContain('extends BaseOverlayRenderer');
    expect(src).not.toMatch(/from\s+['"]three/);
    expect(src).not.toContain('webgl2Backend');
    expect(src).not.toContain('renderer/renderer.js');
  });

  test('screenshot.js dynamically imports WebGPU Gpu2DRenderer', () => {
    const src = readFileSync('js/ui/screenshot.js', 'utf8');
    expect(src).toContain("await import('../gpu2d/Gpu2DRenderer.js')");
    expect(src).toContain('r.destroy?.()');
  });

  test('extraViewport.js dynamically imports WebGPU Gpu2DRenderer', () => {
    const src = readFileSync('js/ui/windows/extraViewport.js', 'utf8');
    expect(src).toContain("import('../../gpu2d/Gpu2DRenderer.js')");
  });

  test('baseOverlayRenderer.js does not import GroundCache, ObjectChunkCache, or JSON.stringify in _overlayKey', () => {
    const src = readFileSync('js/renderer/baseOverlayRenderer.js', 'utf8');
    expect(src).not.toContain('groundCache.js');
    expect(src).not.toContain('objectCache.js');
    expect(src).not.toMatch(/\bJSON\.stringify\s*\(/);
  });
});

describe('BaseOverlayRenderer standalone behavior', () => {
  test('constructs and renders without GroundCache or ObjectChunkCache', () => {
    const game = flatGame(32, 32);
    const canvas = /** @type {any} */ (makeMockCanvas());
    const r = new BaseOverlayRenderer(canvas, game, { overlayOnly: true, secondary: true, fixedView: true });

    expect(r.ground).toBeUndefined();
    expect(r.objCache).toBeUndefined();
    expect(r.heights).toBeInstanceOf(Heights);
    expect(r.camera).toBeDefined();
    expect(r.buckets.length).toBe(game.state.map.width + game.state.map.height);

    const p = r.tileCenterScreen(4, 5);
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);

    const picked = r.pickTile(320, 240);
    expect(typeof picked.x).toBe('number');
    expect(typeof picked.y).toBe('number');

    expect(() => r.render(0.016)).not.toThrow();
    expect(r.frame).toBe(1);

    const k1 = r._overlayKey(r.camera, game.state);
    expect(typeof k1).toBe('string');
    r.overlay.hover = { x: 3, y: 4 };
    const k2 = r._overlayKey(r.camera, game.state);
    expect(k2).not.toBe(k1);
    r.overlay.selectedVehicleId = 7;
    const k3 = r._overlayKey(r.camera, game.state);
    expect(k3).not.toBe(k2);

    expect(() => r.destroy()).not.toThrow();
  });

  test('Gpu2DRenderer extends BaseOverlayRenderer', () => {
    expect(Object.getPrototypeOf(Gpu2DRenderer.prototype)).toBe(BaseOverlayRenderer.prototype);
  });
});

describe('groundChunkSignature parity with GroundCache.prototype.signature', () => {
  test('produces identical signatures across terrain, transport, buildings, winterBlend, season, and barred sets', () => {
    const game = flatGame(32, 32);
    const map = game.state.map;
    map.tiles[2 * 32 + 3].terrain = 'water';
    map.tiles[2 * 32 + 3].waterH = 0;
    map.tiles[4 * 32 + 5].road = 5;
    map.tiles[4 * 32 + 5].rail = 10;
    map.tiles[4 * 32 + 5].tram = true;
    map.tiles[5 * 32 + 6].height = 2;
    map.tiles[6 * 32 + 7].building = { type: 'station', kind: 'rail', axis: 'y', part: 'mid' };
    map.tiles[16 * 32 + 16].terrain = 'rock';
    map.tiles[16 * 32 + 16].bridgeRamp = { dir: 1, fromH: 0, toH: 1 };

    const heights = new Heights(map);
    const gc = new GroundCache();
    gc.reset(map, heights);
    gc.setWinterBlend(0.45);
    gc.setSeason('winter');
    const barred = new Set([4 * 32 + 5]);
    gc.setBarred(barred);

    try {
      for (let cy = 0; cy < 2; cy++) {
        for (let cx = 0; cx < 2; cx++) {
          const fromCache = gc.signature(cx, cy);
          const fromPure = groundChunkSignature(map, heights, cx, cy, 0.45, 'winter', barred);
          expect(fromPure).toBe(fromCache);
        }
      }
      // Changing barred or season changes the signature identically in both
      const altPure = groundChunkSignature(map, heights, 0, 0, 0, 'summer', null);
      expect(altPure).not.toBe(gc.signature(0, 0));
    } finally {
      gc.dispose();
    }
  });
});

describe('_chunkVersions fast-path in GroundCache and ObjectChunkCache', () => {
  test('GroundCache skips signature() on steady-state frames when _chunkVersions is unchanged, and recomputes on bump or absence', () => {
    const game = flatGame(32, 32);
    const map = game.state.map;
    const heights = new Heights(map);
    const gc = new GroundCache();
    gc.reset(map, heights);

    let sigCalls = 0;
    const origSig = gc.signature.bind(gc);
    gc.signature = (cx, cy) => { sigCalls++; return origSig(cx, cy); };

    const mockCtx = /** @type {any} */ (makeMockCtx());
    const range = { x0: 0, y0: 0, x1: 15, y1: 15 };

    // Install a pre-built cached record for chunk (0, 0)
    ensureChunkVersions(map);
    const initialSig = origSig(0, 0);
    gc.chunks[0] = {
      canvas: makeMockCanvas(64, 64),
      wx: 0, wy: 0, ww: 64, wh: 64,
      sig: initialSig,
      cver: undefined,
      scale: 1,
      used: 0,
      paint: null,
    };

    try {
      // First draw with _chunkVersions present: cver was undefined -> checks signature once and caches cver
      gc.draw(mockCtx, range, 1, true, 6, null);
      expect(sigCalls).toBe(1);
      expect(typeof gc.chunks[0].cver).toBe('number');

      // Steady-state draw with checkSig=true and unchanged _chunkVersions -> skips signature()
      gc.draw(mockCtx, range, 1, true, 6, null);
      expect(sigCalls).toBe(1);

      // Bump chunk version -> next draw immediately checks signature() even with checkSig=false
      markTileDirty(map, 2, 2);
      gc.draw(mockCtx, range, 1, false, 6, null);
      expect(sigCalls).toBe(2);

      // Without _chunkVersions: checkSig=true falls back to polling signature()
      delete map._chunkVersions;
      gc.draw(mockCtx, range, 1, true, 6, null);
      expect(sigCalls).toBe(3);
    } finally {
      gc.dispose();
    }
  });

  test('ObjectChunkCache skips signature() on steady-state frames when _chunkVersions is unchanged, and recomputes on bump', () => {
    const game = flatGame(32, 32);
    const map = game.state.map;
    ensureChunkVersions(map);

    const oc = new ObjectChunkCache();
    oc.bind(map);

    let sigCalls = 0;
    const origSig = oc.signature.bind(oc);
    oc.signature = (cx, cy) => { sigCalls++; return origSig(cx, cy); };

    const initialSig = origSig(0, 0);
    oc.recs.set(0, {
      canvas: makeMockCanvas(64, 64),
      wx: 0, wy: 0, ww: 64, wh: 64,
      sig: initialSig,
      cver: undefined,
      scale: 1,
      dirty: false,
      used: 0,
      emitters: [],
      paint: null,
    });

    const mockCtx = /** @type {any} */ (makeMockCtx());
    const range = { x0: 0, y0: 0, x1: 7, y1: 7 };
    const drawOpts = {
      key: 'k',
      buckets: [],
      smokeOn: false,
      frame: 1,
      drawTile: () => null,
      emit: () => {},
    };
    oc.key = 'k';

    // First draw: cver was undefined -> checks signature once and stores cver
    oc.draw(mockCtx, range, 1, drawOpts);
    expect(sigCalls).toBe(1);

    // Steady-state draw on SIG_EVERY boundary (frame = 32) -> skips signature()
    oc.frame = 31;
    oc.draw(mockCtx, range, 1, drawOpts);
    expect(sigCalls).toBe(1);

    // Bump chunk version -> next draw immediately recomputes signature()
    markTileDirty(map, 1, 1);
    oc.draw(mockCtx, range, 1, drawOpts);
    expect(sigCalls).toBe(2);
  });
});

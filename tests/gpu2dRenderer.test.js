import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { QuadBatch, FLOATS_PER_QUAD } from '../js/gpu2d/quadBatch.js';
import { SpriteAtlas } from '../js/gpu2d/spriteAtlas.js';
import { ChunkTextureCache } from '../js/gpu2d/chunkTextureCache.js';
import { WGSL_QUAD_SHADER } from '../js/gpu2d/shaders.js';
import { Gpu2DRenderer, createGpu2DRenderer } from '../js/gpu2d/Gpu2DRenderer.js';
import { BaseOverlayRenderer } from '../js/renderer/baseOverlayRenderer.js';
import { RENDERER_API_METHODS, RENDERER_API_FIELDS } from '../js/renderer/apiMembers.js';
import { rendererPreference, createRenderer } from '../js/renderer/createRenderer.js';
import { flatGame } from './helpers.js';

function makeMockBackend() {
  const destroyed = [];
  const draws = [];
  let texId = 1;
  return {
    kind: 'webgpu',
    destroyed,
    draws,
    resized: null,
    disposed: false,
    get stats() {
      return {
        calls: draws.length,
        quads: draws.reduce((acc, d) => acc + d.count, 0),
      };
    },
    resize(w, h) { this.resized = { w, h }; },
    createAtlasTexture(w, h) { return { id: texId++, w, h, atlas: true }; },
    uploadTexture(existing, _src, w, h) {
      if (existing && existing.w === w && existing.h === h) return existing;
      return { id: texId++, w, h };
    },
    uploadSubTexture(_tex, _src, _x, _y, _w, _h) {},
    destroyTexture(tex) { destroyed.push(tex); },
    beginFrame() { draws.length = 0; return true; },
    drawBatch(tex, view, count) { draws.push({ tex, count, len: view.length }); },
    endFrame() {},
    dispose() { this.disposed = true; },
  };
}

function makeFakeCanvas(w = 320, h = 200) {
  const ctx = {
    save() {}, restore() {}, setTransform() {}, transform() {}, clearRect() {}, fillRect() {}, strokeRect() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, quadraticCurveTo() {}, bezierCurveTo() {},
    rect() {}, clip() {}, fill() {}, stroke() {}, drawImage() {}, fillText() {}, strokeText() {}, measureText: () => ({ width: 20 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    translate() {}, scale() {}, rotate() {}, setLineDash() {},
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  };
  const canvas = {
    width: w,
    height: h,
    clientWidth: w,
    clientHeight: h,
    className: '',
    style: { cssText: '' },
    parentElement: { insertBefore() {} },
    getBoundingClientRect: () => ({ width: w, height: h, left: 0, top: 0 }),
    getContext: (kind) => (kind === '2d' ? ctx : null),
    remove() { canvas._removed = true; },
  };
  return canvas;
}

describe('2D-Sprite WebGPU/WebGL2 Renderer (js/gpu2d/)', () => {
  test('QuadBatch packs 12 floats per quad and auto-grows cleanly', () => {
    const qb = new QuadBatch(2);
    for (let i = 0; i < 5; i++) {
      qb.push(i * 10, i * 20, 32, 32, 0, 0, 1, 1, 1, 1, 1, 1);
    }
    expect(qb.count).toBe(5);
    expect(qb.capacity).toBeGreaterThanOrEqual(5);
    const view = qb.activeView();
    expect(view.length).toBe(5 * FLOATS_PER_QUAD);
    expect(view[4 * FLOATS_PER_QUAD]).toBe(40);
    expect(view[4 * FLOATS_PER_QUAD + 1]).toBe(80);
    qb.clear();
    expect(qb.count).toBe(0);
  });

  test('SpriteAtlas packs sprites with half-texel inset, caches hits, and evicts LRU', () => {
    const be = makeMockBackend();
    const atlas = new SpriteAtlas(be, { atlasSize: 128, cellSize: 64 }); // 2x2 = 4 slots
    expect(atlas.maxSlots).toBe(4);

    const canvases = Array.from({ length: 5 }, (_, i) => ({ id: i, width: 56, height: 56 }));
    atlas.beginFrame();
    const r0 = atlas.acquire('s0', canvases[0]);
    const r0Hit = atlas.acquire('s0', canvases[0]);
    expect(r0Hit).toBe(r0);
    expect(atlas.uploads).toBe(1);
    expect(r0.u0).toBeGreaterThan(0);
    expect(r0.u1).toBeLessThan(0.5);

    atlas.beginFrame();
    atlas.acquire('s1', canvases[1]);
    atlas.acquire('s2', canvases[2]);
    atlas.acquire('s3', canvases[3]);
    expect(atlas.uploads).toBe(4);

    // 5th sprite evicts s0 (frame 1 < frame 2)
    atlas.beginFrame();
    const r4 = atlas.acquire('s4', canvases[4]);
    expect(r4.slot).toBe(r0.slot);
    expect(atlas.entries.has('s0')).toBe(false);
    expect(atlas.entries.has('s4')).toBe(true);

    atlas.dispose();
    expect(be.destroyed.length).toBe(1);
    expect(atlas.texture).toBeNull();
  });

  test('ChunkTextureCache uploads only when sig/scale/size changes and trims LRU', () => {
    const be = makeMockBackend();
    const cache = new ChunkTextureCache(be, 2);
    const c1 = { width: 256, height: 256 };
    const c2 = { width: 256, height: 256 };
    const c3 = { width: 512, height: 512 };

    cache.beginFrame();
    const t1 = cache.sync('g:0', c1, 100, 1);
    const t1Same = cache.sync('g:0', c1, 100, 1);
    expect(t1Same).toBe(t1);
    expect(cache.uploads).toBe(1);

    // Sig change reuses same-size texture
    const t1Updated = cache.sync('g:0', c1, 101, 1);
    expect(t1Updated).toBe(t1);
    expect(cache.uploads).toBe(2);

    cache.beginFrame();
    cache.sync('g:1', c2, 200, 1);
    cache.beginFrame();
    cache.sync('g:2', c3, 300, 1);
    cache.flushDestroyed();
    // Max 2 textures -> g:0 evicted
    expect(cache.map.size).toBe(2);
    expect(cache.map.has('g:0')).toBe(false);
    expect(be.destroyed.length).toBe(1);

    cache.dispose();
    expect(cache.map.size).toBe(0);
    expect(be.destroyed.length).toBe(3);
  });

  test('WGSL shader is valid and js/gpu2d is strictly WebGPU-only (zero Three.js / WebGL2)', () => {
    expect(WGSL_QUAD_SHADER).toContain('@vertex');
    expect(WGSL_QUAD_SHADER).toContain('@fragment');
    const src = readFileSync('js/gpu2d/Gpu2DRenderer.js', 'utf8');
    expect(src).not.toMatch(/from\s+['"]three/);
    expect(src).not.toContain('webgl2Backend');
  });

  test('Gpu2DRenderer extends BaseOverlayRenderer and satisfies full RendererApi', () => {
    expect(Object.getPrototypeOf(Gpu2DRenderer.prototype)).toBe(BaseOverlayRenderer.prototype);
    for (const m of RENDERER_API_METHODS) {
      expect(typeof Gpu2DRenderer.prototype[m]).toBe('function');
    }
    const baseSrc = readFileSync('js/renderer/baseOverlayRenderer.js', 'utf8');
    const gpu2dSrc = readFileSync('js/gpu2d/Gpu2DRenderer.js', 'utf8');
    for (const f of RENDERER_API_FIELDS) {
      expect(new RegExp('this\\.' + f + '\\s*=').test(baseSrc + gpu2dSrc)).toBe(true);
    }
  });

  test('Gpu2DRenderer renders with mock GPU backend and cleans up on destroy()', async () => {
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    globalThis.document = {
      createElement: (tag) => (tag === 'canvas' ? makeFakeCanvas() : {}),
    };
    globalThis.window = {
      devicePixelRatio: 1,
      addEventListener() {},
      removeEventListener() {},
    };
    try {
      const game = flatGame(16, 16);
      const canvas = makeFakeCanvas(320, 200);
      const be = makeMockBackend();
      const r = await createGpu2DRenderer(canvas, game, { backend: be });
      expect(r.backend).toBe('webgpu');
      r.render(0.016, false);
      expect(be.resized).toEqual({ w: 320, h: 200 });
      r.invalidateGround({ x0: 0, y0: 0, x1: 4, y1: 4 });
      r.destroy();
      expect(be.disposed).toBe(true);
      expect(r.gpuCanvas._removed).toBe(true);
    } finally {
      globalThis.document = origDoc;
      if (origWin === undefined) delete globalThis.window;
      else globalThis.window = origWin;
    }
  });

  test('createRenderer is strictly WebGPU-only and rejects when navigator.gpu is unavailable', async () => {
    expect(rendererPreference()).toBe('webgpu');
    const origDoc = globalThis.document;
    globalThis.document = {
      createElement: (tag) => (tag === 'canvas' ? makeFakeCanvas() : {}),
    };
    try {
      const game = flatGame(16, 16);
      const canvas = makeFakeCanvas(320, 200);
      await expect(createRenderer(canvas, game)).rejects.toThrow(/WebGPU/i);
    } finally {
      globalThis.document = origDoc;
    }
  });
});

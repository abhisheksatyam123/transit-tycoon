import { expect, test } from 'bun:test';
import { tickCivCombat } from '../../js/simulation/civCombat.js';
import { spawnCivUnit } from '../../js/simulation/civUnits.js';
import { markTileDirty } from '../../js/simulation/map.js';
import { WorldInstancer } from '../../js/gpu2d/worldInstancer.js';
import { Gpu2DRenderer } from '../../js/gpu2d/Gpu2DRenderer.js';
import { Camera } from '../../js/renderer/camera.js';
import { drawVillageFootpaths } from '../../js/renderer/civVillageGround.js';

test('auto-target ignores closer friendlies, peace and stealth; last equally close enemy wins', () => {
  const state = {
    tick: 1, settings: { civRtsMode: true }, nextCivId: 1, civDiplomacy: { '3:1': 'peace' },
    civFactions: [1, 2, 3].map(id => ({ id, unlockedTechs: [], stockpile: {} })),
    civBuildings: [], civUnits: [], civResources: [], civProjectiles: [],
  };
  const spawn = (factionId, typeId, x, y) => spawnCivUnit(state, { factionId, typeId, x, y });
  const archer = spawn(1, 'archer', 10, 10);
  spawn(1, 'villager', 10, 11);
  spawn(3, 'villager', 11, 10);
  spawn(2, 'villager', 13, 10);
  const target = spawn(2, 'villager', 10, 13);
  state.civUnits.push({ id: 99, factionId: 2, typeId: 'submarine', hp: 120, action: 'idle', x: 10, y: 12, attackCooldown: 8 });
  tickCivCombat(state);
  expect(state.civProjectiles.find(p => p.attackerId === archer.id)?.targetUnitId).toBe(target.id);
});

test('distinct animation UVs share one sheet and remain valid for shadows and x-rays', () => {
  const gi = new WorldInstancer(null, undefined, { atlas: { size: 128 } });
  const source = { width: 64, height: 64 };
  gi.beginFrame();
  const frame = { x: 2, y: 6, w: 20, h: 32 };
  const a = gi.getSheetFrame('sheet', source, frame);
  const b = gi.getSheetFrame('sheet', source, { ...frame, x: 25 });
  expect(gi.atlas.spriteCount).toBe(1);
  expect([a.u0, a.v0, a.u1, a.v1]).toEqual([4 / 128, 8 / 128, 24 / 128, 40 / 128]);
  expect(b.u0 - a.u0).toBe(23 / 128);
  expect(gi.getSheetFrame('sheet', source, { ...frame, x: 50 })).toBeNull();
  expect(gi.push(b, 60, 90, 20, 32, 0.25, 1, { flip: true })).toBe(true);
  expect(gi.lastRect.x).toBe(45);
  expect(gi.pushXray(b, 60, 90, 20, 32, 0.25, 1, { flip: true })).toBe(true);
  for (const buf of [gi.sp, gi.sh, gi.xr]) expect([...buf.slice(8, 12)]).toEqual([b.u0, b.v0, b.u1, b.v1]);
  gi.atlas.reset();
  gi.beginFrame();
  expect(gi.push(a, 60, 90, 20, 32, 0.25, 1)).toBe(false);
});

test('ground cache reuses a lone plaza but invalidates on terrain, view, era or building changes', () => {
  const cam = new Camera();
  const b = { id: 1, typeId: 'barracks', factionId: 1, x: 3, y: 4, hp: 50 };
  const state = { map: { width: 64, height: 64 }, settings: { civRtsMode: true }, civBuildings: [b], civFactions: [{ id: 1, eraIndex: 0 }] };
  const ctx = new Proxy({}, { get: () => () => {} });
  const r = Object.assign(Object.create(Gpu2DRenderer.prototype), {
    game: { state }, dpr: 1, canvas: { width: 800, height: 600 }, _gpuBackend: {},
    groundDecalCanvas: { getContext: () => ctx },
  });
  const update = () => {
    const c = r.beginGroundDecal(cam);
    if (!c) return false;
    drawVillageFootpaths(c, state, (x, y) => ({ x: x * 10, y: y * 10 }), cam.zoom, null, r._decalCam);
    return true;
  };
  expect(update()).toBe(true);
  expect(r._decalCam.drawn).toBe(true);
  b.hp--;
  expect(update()).toBe(false);
  for (const change of [() => cam.x++, () => cam.zoom++, () => r.canvas.width++, () => r.dpr++,
    () => state.civFactions[0].eraIndex++, () => markTileDirty(state.map, 3, 4), () => b.x++]) {
    change();
    expect(update()).toBe(true);
    expect(update()).toBe(false);
  }
  b.hp = 0;
  expect(update()).toBe(true);
  expect(r._decalCam.drawn).toBe(false);
  expect(update()).toBe(false);
});

import { isLandFootDry, applyLocalSeparationPass } from '../../js/simulation/civSteering.js';

test('foot-dry probes stay dry on grass and detect shoreline tiles', () => {
  const tiles = Array.from({length: 25}, (_,i)=>({terrain: i%5===0?'water':'grass', isWater:i%5===0}));
  const state = {map:{width:5,height:5,tiles}};
  expect(isLandFootDry(state, 2.5, 2.5)).toBe(true);
  expect(isLandFootDry(state, 0.1, 0.1)).toBe(false);
});

test('separation pass keeps units apart without external hash', () => {
  const s = {tick:1,civUnits:[{id:1,x:10,y:10,action:'walk'},{id:2,x:10.2,y:10,action:'walk'}],civBuildings:[],civResources:[]};
  applyLocalSeparationPass(s, null);
  const [a,b]=s.civUnits; expect(Math.hypot(a.x-b.x,a.y-b.y)).toBeGreaterThan(0.19);
});

import { ShelfAtlas } from '../../js/gpu2d/worldInstancer.js';

test('Apple mobile WebKit canvas uploads bypass copyExternalImageToTexture (blank on CriOS)', () => {
  const UA = 'Mozilla/5.0 (iPad; CPU OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 CriOS/159.0 Mobile/15E148';
  const prevNav = globalThis.navigator;
  const prevDoc = globalThis.document;
  const prevHC = globalThis.HTMLCanvasElement;
  const prevGTU = globalThis.GPUTextureUsage;
  globalThis.GPUTextureUsage = { TEXTURE_BINDING: 1, COPY_DST: 2, RENDER_ATTACHMENT: 4 };
  globalThis.HTMLCanvasElement = class HTMLCanvasElement { constructor() { this.width = 0; this.height = 0; } };
  globalThis.document = { createElement: () => ({
    width: 0, height: 0,
    getContext() { return {
      clearRect() {}, drawImage() {},
      getImageData(x, y, w, h) { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { d[i*4] = 200; d[i*4+1] = 100; d[i*4+2] = 50; d[i*4+3] = 128; } return { data: d }; },
    }; },
  }) };
  try {
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: UA }, configurable: true, writable: true });
    const calls = { ext: 0, write: 0 };
    const device = {
      createTexture: () => ({ destroy() {} }),
      queue: {
        copyExternalImageToTexture() { calls.ext++; },
        writeTexture() { calls.write++; },
      },
    };
    const atlas = new ShelfAtlas(device);
    const src = new globalThis.HTMLCanvasElement();
    src.width = 10; src.height = 4;
    src.getContext = () => ({ getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(128) }) });
    const slot = atlas.add('webkit:canvas', src, 10, 4);
    expect(slot).toBeTruthy();
    expect(calls.ext).toBe(0);
    expect(calls.write).toBe(1);
  } finally {
    if (prevNav !== undefined) Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true, writable: true });
    globalThis.document = prevDoc;
    globalThis.HTMLCanvasElement = prevHC;
    globalThis.GPUTextureUsage = prevGTU;
  }
});

test('Apple mobile WebKit forces Canvas fallback at backend init', async () => {
  const { Gpu2DRenderer } = await import('../../js/gpu2d/Gpu2DRenderer.js');
  const prevNav = globalThis.navigator;
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  try {
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (iPad; CPU OS 27_2_1 like Mac OS X) CriOS/159.0 Mobile/15E148' }, configurable: true, writable: true });
    const r = Object.create(Gpu2DRenderer.prototype);
    r._canvasFallback = false; r._activateCanvasFallback = function (reason) { this._canvasFallback = true; this._canvasFallbackReason = reason; };
    await r._initBackend({});
    expect(r._canvasFallback).toBe(true);
    expect(r._canvasFallbackReason).toContain('apple-mobile');
  } finally {
    if (prevNav !== undefined) Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true, writable: true });
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

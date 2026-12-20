import { expect, test } from 'bun:test';
import { GroundCache } from '../../js/renderer/groundCache.js';
import { NativeTerrainGroundCache, nativeChunkProvablyEmpty } from '../../js/gpu2d/Gpu2DRenderer.js';
import { invalidateNet } from '../../js/renderer/net/index.js';

// Behavioral regression (T3c): real NativeTerrainGroundCache.startJob/stepJob/
// finishJob via prototype construction with stubbed painting collaborators.
// The canvas/ctx are stubs that RECORD paint calls; heights/net are stubbed so
// the real GroundCache.startJob/draw plumbing runs without a DOM.

function ctxStub() {
  const calls = [];
  return { calls, setTransform() {}, scale() {}, translate() {}, rotate() {}, measureText: () => ({width:0}), fillRect() { calls.push('fillRect'); }, fill() { calls.push('fill'); },
    createPattern: () => null, createImageData: (w,h) => ({width:w,height:h,data:new Uint8ClampedArray(w*h*4)}), getImageData: (x,y,w,h) => ({width:w,height:h,data:new Uint8ClampedArray(w*h*4)}), putImageData() {}, save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {},
    closePath() {}, clip() {}, rect() {}, drawImage() { calls.push('drawImage'); }, stroke() {} };
}
function makeCache(nativeTerrain = true, nativeNetwork = true) {
  const c = Object.create(NativeTerrainGroundCache.prototype);
  // minimal GroundCache state (constructor fields it relies on)
  Object.assign(c, {
    chunks: [], cols: 0, rows: 0, scale: 1, frame: 0, map: null, jobs: new Map(),
    nativeTerrain, nativeNetwork, barred: null, winterBlend: null, season: null,
    activeWinterBlend: () => 0, activeSeason: () => 0,
    signature: () => 42,
  });
  // heights stub used by startJob
  c.heights = { refreshArea() {}, tileCorners: () => [0, 0, 0, 0], cornerH: () => 0 };
  return c;
}
function makeMap(w = 32, h = 32) {
  const tiles = Array.from({ length: w * h }, () => ({ terrain: 'grass', height: 0, road: 0, rail: 0 }));
  return { width: w, height: h, tiles };
}
function stubDoc() {
  const prev = globalThis.document;
  globalThis.document = { createElement: () => { const ctx = ctxStub(); return { width: 0, height: 0, getContext: () => ctx, __ctx: ctx }; } };
  return () => { globalThis.document = prev; };
}

test('bare chunk: native job finishes empty with no canvas paint recorded', () => {
  const restore = stubDoc();
  try {
    const cache = makeCache(true, true);
    const map = makeMap();
    cache.map = map; cache.cols = Math.ceil(map.width / 16); cache.rows = Math.ceil(map.height / 16);
    cache.chunks = new Array(cache.cols * cache.rows).fill(null);
    const job = cache.startJob(0, 0, 42);
    expect(job.empty).toBe(true);
    const done = cache.stepJob(job, performance.now() + 1000);
    expect(done).toBe(true);
    const painted = job.ctx?.calls?.length ?? 0;
    expect(painted).toBe(0);
    const rec = cache.finishJob(job, true);
    expect(rec.empty).toBe(true);
    expect(rec.canvas).toBeNull();
  } finally { restore(); }
});

test('road tile in chunk: not empty (native net off => canvas paints)', () => {
  const restore = stubDoc();
  try {
    const cache = makeCache(true, false);
    const map = makeMap();
    map.tiles[5].road = 15;
    cache.map = map; cache.cols = 2; cache.rows = 2;
    cache.chunks = new Array(4).fill(null);
    const job = cache.startJob(0, 0, 42);
    expect(job.empty).toBeFalsy();
    expect(nativeChunkProvablyEmpty(cache, job)).toBe(false);
  } finally { restore(); }
});

test('lock/tram/building tiles prevent empty marking', () => {
  const restore = stubDoc();
  try {
    for (const mutate of [
      (t) => { t.lock = true; },
      (t) => { t.tram = 5; },
      (t) => { t.building = { type: 'station', kind: 'rail' }; },
    ]) {
      const cache = makeCache(true, true);
      const map = makeMap();
      mutate(map.tiles[33]); // x=1,y=1 => chunk (0,0)
      cache.map = map; cache.cols = 2; cache.rows = 2; cache.chunks = new Array(4).fill(null);
      expect(cache.startJob(0, 0, 42).empty).toBeFalsy();
    }
  } finally { restore(); }
});

test('nativeTerrain off (Canvas fallback): bare chunk is NOT empty', () => {
  const restore = stubDoc();
  try {
    const cache = makeCache(false, false);
    const map = makeMap();
    cache.map = map; cache.cols = 2; cache.rows = 2; cache.chunks = new Array(4).fill(null);
    const job = cache.startJob(0, 0, 42);
    expect(job.empty).toBeFalsy();
  } finally { restore(); }
});

// --- lifecycle transitions through the REAL signature+draw() path ---------------
// draw() is driven with the real GroundCache.draw implementation; signature is
// the REAL groundChunkSignature (via GroundCache.prototype.signature bound to
// the stub cache needs heights.data/cw — provide them), painting collaborators
// are the recording ctx stubs. onDrawChunk mimics Gpu2DRenderer: it must skip
// empty records (the production guard) and would sync-upload non-empty ones.
function lifecycleCache(map, nativeNetwork) {
  const c = makeCache(true, nativeNetwork);
  const W = map.width, H = map.height;
  c.heights = {
    refreshArea() {}, tileCorners: () => [0, 0, 0, 0], cornerH: () => 0,
    data: new Float32Array((W + 1) * (H + 1)), cw: W + 1,
  };
  c.map = map; c.cols = Math.ceil(W / 16); c.rows = Math.ceil(H / 16);
  c.chunks = new Array(c.cols * c.rows).fill(null);
  c.perf = null;
  // use the REAL signature implementation from the prototype chain
  delete c.signature;
  c.barred = null;
  return c;
}
const RANGE = { x0: 0, y0: 0, x1: 15, y1: 15 }; // chunk (0,0) only, 32px map tiles 0..15

function layRoad(map, startIdx) {
  map.tiles[startIdx].road = 2;       // E
  map.tiles[startIdx + 1].road = 10;  // W|E
  map.tiles[startIdx + 2].road = 8;   // W
  invalidateNet(map);
}
function clearRoad(map, startIdx) {
  map.tiles[startIdx].road = 0; map.tiles[startIdx + 1].road = 0; map.tiles[startIdx + 2].road = 0;
  invalidateNet(map);
}


test('lifecycle: bare chunk draws empty via draw() and never invokes upload for it', () => {
  const restore = stubDoc();
  try {
    const map = makeMap();
    const cache = lifecycleCache(map, true);
    const uploaded = [];
    const cb = (idx, rec) => { if (rec && rec.canvas && !rec.empty) uploaded.push(idx); };
    cache.draw(null, RANGE, 1, false, 6, null, cb, 1e9);
    expect(cache.chunks[0].empty).toBe(true);
    expect(cache.chunks[0].canvas).toBeNull();
    expect(uploaded).toEqual([]);
    expect(cache.pending).toBe(0);
  } finally { restore(); }
});

test('lifecycle: empty -> nonempty on road added (signature changes, rebuild uploads)', () => {
  const restore = stubDoc();
  try {
    const map = makeMap();
    const cache = lifecycleCache(map, false); // nativeNetwork off: road must paint on canvas
    const uploaded = [];
    const cb = (idx, rec) => { if (rec && rec.canvas && !rec.empty) uploaded.push(idx); };
    cache.draw(null, RANGE, 1, false, 6, null, cb, 1e9);
    expect(cache.chunks[0].empty).toBe(true);
    layRoad(map, 33); // connected road x=1..3,y=1 in chunk (0,0)
    cache.draw(null, RANGE, 1, true, 6, null, cb, 1e9); // huge budget => deterministic single-frame completion
    expect(cache.chunks[0].empty).toBeFalsy();
    expect(cache.chunks[0].canvas).toBeTruthy();
    expect(uploaded).toContain(0);
  } finally { restore(); }
});

test('lifecycle: nonempty -> empty on road removed drops canvas, no stale upload drawn', () => {
  const restore = stubDoc();
  try {
    const map = makeMap();
    layRoad(map, 33);
    const cache = lifecycleCache(map, false);
    const uploaded = [];
    const cb = (idx, rec) => { if (rec && rec.canvas && !rec.empty) uploaded.push(idx); };
    cache.draw(null, RANGE, 1, false, 6, null, cb, 1e9);
    expect(cache.chunks[0].canvas).toBeTruthy();
    const w0 = cache.chunks[0].canvas.width;
    clearRoad(map, 33);
    cache.draw(null, RANGE, 1, true, 6, null, cb, 1e9);
    expect(cache.chunks[0].empty).toBe(true);
    expect(cache.chunks[0].canvas).toBeNull();
    // only the first (nonempty) draw uploaded chunk 0; the empty rebuild must not re-upload it
    expect(uploaded.filter(i => i === 0).length).toBe(1);
    expect(w0).toBeGreaterThan(0);
  } finally { restore(); }
});

test('lifecycle: neighboring-ring road prevents empty (job.roads ring tile)', () => {
  const restore = stubDoc();
  try {
    const map = makeMap();
    // ring tile just east of chunk (0,0): x=16,y=0 — ribbons overhang into chunk 0
    layRoad(map, 16); // x=16..18,y=0 ring tiles east of chunk (0,0)
    const cache = lifecycleCache(map, false);
    const job = cache.startJob(0, 0, 42);
    expect(job.empty).toBeFalsy();
  } finally { restore(); }
});

test('lifecycle: bridge tile prevents empty; nativeNetwork=false road prevents empty', () => {
  const restore = stubDoc();
  try {
    for (const mutate of [(t) => { t.bridgeDeck = 0; }, (t) => { t.road = 5; }]) {
      const map = makeMap();
      mutate(map.tiles[33]);
      const cache = lifecycleCache(map, false);
      expect(cache.startJob(0, 0, 42).empty).toBeFalsy();
    }
  } finally { restore(); }
});

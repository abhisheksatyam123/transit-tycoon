import { expect, test } from 'bun:test';
import { BaseOverlayRenderer } from '../../js/renderer/baseOverlayRenderer.js';

// Behavioral regression (T3b follow-up): exercise the REAL BaseOverlayRenderer.render()
// code path with a minimal stub canvas/ctx + stub game/camera, and assert the Canvas
// world hook (_renderCanvasWorld, which fills opaque #101c10 in production) is SKIPPED
// in GPU mode and INVOKED in Canvas-fallback mode. Fixtures kept tiny via Object.create
// (no constructor) + stubbed per-frame collaborators render() touches before the guard.

// --- tiny stubs -------------------------------------------------------------
const noop = () => {};
const ctxStub = new Proxy({}, {
  get: (t, p) => (p === 'canvas' ? undefined : t[p] ?? noop),
  set: (t, p, v) => { t[p] = v; return true; },
});
const camStub = {
  zoom: 1, x: 0, y: 0, viewW: 100, viewH: 100, dpr: 1,
  visibleTileRange: () => ({ x0: 0, y0: 0, x1: 0, y1: 0 }),
  worldRect: () => ({ x0: 0, y0: 0, x1: 0, y1: 0 }),
  worldToScreen: (x, y) => ({ x, y }),
};
const stateStub = {
  map: { width: 1, height: 1, tiles: [{}] }, tick: 0, paused: true,
  settings: {}, groups: [], splineNet: null,
};
function makeRenderer(fallbackActive) {
  const r = Object.create(BaseOverlayRenderer.prototype);
  Object.assign(r, {
    canvas: { width: 10, height: 10, style: {} }, ctx: ctxStub, camera: camStub,
    game: { state: stateStub }, frame: 0, animFrame: 0, dpr: 1,
    overlayOnly: false, overlayLazy: false, _ovForce: true, _ovKey: null, _ovLast: -1e9,
    _canvasFallbackActive: fallbackActive, gpuInstancer: null,
    overlay: {}, floating: { draw: noop }, smoke: { draw: noop }, vfx: { begin: noop, smokeAmount: 0 },
    segScreen: [], airSegs: [], buckets: [], heights: null, showLinks: false, showMetro: false,
    resize: noop, collectVehicles: noop, pickSegmentsOnly: noop, _resolveActiveWeather: () => null,
    _renderUnderlaysAndGroundOverlays: noop, _renderMidOverlays: noop,
    _renderLateOverlays: noop, _renderScreenSpaceHud: noop,
    tileCenterScreen: () => ({ x: 0, y: 0 }),
  });
  let calls = 0;
  r._renderCanvasWorld = () => { calls++; }; // spy standing in for the production #101c10 fill
  return { r, calls: () => calls };
}

test('GPU mode (fallback inactive): render() skips _renderCanvasWorld', () => {
  const { r, calls } = makeRenderer(false);
  r.render(0.016, { paused: true });
  expect(calls()).toBe(0);
});

test('Canvas fallback mode (active): render() invokes _renderCanvasWorld', () => {
  const { r, calls } = makeRenderer(true);
  r.render(0.016, { paused: true });
  expect(calls()).toBe(1);
});

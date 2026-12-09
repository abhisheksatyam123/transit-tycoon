/**
 * Wave 20 Art, Visual Polish, reduceMotion & Winter Terrain verification suite.
 * Covers:
 *  1. Discrete winterBlend (0 | 0.45 | 0.85), temperate snow tinting toward #dbe7f0,
 *     and GroundCache.signature invalidation only on discrete tier transitions.
 *  2. Frozen LOD_CATEGORY_SHADES 3-face NW-lit prisms + 0.85px outline in nationSpatialLod.js.
 *  3. reduceMotion suppression in trainAnim.js (pantograph flash & maglev pulse),
 *     atmosphere.js (static frost/veil without streaks/flakes/fog drift), and objects.js
 *     (dark-backed dual-stroke drawSelectionHalo on vehicles & ships).
 *  4. Luminance-aware eraBadge contrast in eraDispatchModal.js and CSS cohesion.
 *  5. 1-level coastal embankment in layers/terrain.js and zero spinning locomotive wheels.
 */
import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  computeWinterBlend,
  setWinterBlend,
  getWinterBlend,
  vertexColor,
  WINTER_SNOW_HEX,
} from '../js/renderer/svg/infrastructure/groundSvg.js';
import { GroundCache } from '../js/renderer/groundCache.js';
import {
  LOD_CATEGORY_COLORS,
  LOD_CATEGORY_SHADES,
  drawStrategicLodBuilding,
} from '../js/renderer/nationSpatialLod.js';
import { computeTrainMotion, drawLocomotiveAnimOverlay } from '../js/renderer/trainAnim.js';
import { drawWeatherParticles } from '../js/renderer/layers/atmosphere.js';
import { drawSelectionHalo, drawSegment } from '../js/renderer/layers/objects.js';
import { drawCliffWalls } from '../js/renderer/layers/terrain.js';
import { setReduceMotion } from '../js/renderer/vehicleFx.js';
import { contrastTextForHex } from '../js/ui/windows/eraDispatchModal.js';

function makeRecordingCtx() {
  const ops = [];
  const state = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
  };
  return {
    ops,
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v) { state.lineWidth = v; },
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v) { state.globalAlpha = v; },
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    translate(x, y) { ops.push({ op: 'translate', x, y }); },
    rotate(a) { ops.push({ op: 'rotate', a }); },
    scale(x, y) { ops.push({ op: 'scale', x, y }); },
    setTransform() {},
    beginPath() { ops.push({ op: 'beginPath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    closePath() { ops.push({ op: 'closePath' }); },
    clip() { ops.push({ op: 'clip' }); },
    arc(x, y, r) { ops.push({ op: 'arc', x, y, r, fillStyle: state.fillStyle }); },
    ellipse(x, y, rx, ry) { ops.push({ op: 'ellipse', x, y, rx, ry }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: state.fillStyle }); },
    fill() { ops.push({ op: 'fill', fillStyle: state.fillStyle, globalAlpha: state.globalAlpha }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: state.strokeStyle, lineWidth: state.lineWidth }); },
    drawImage() { ops.push({ op: 'drawImage' }); },
    createRadialGradient() {
      return { addColorStop() {} };
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
  };
}

describe('1. Temperate winterBlend discrete tiers & GroundCache.signature invalidation', () => {
  test('computeWinterBlend maps non-winter -> 0, winter months -> 0.45, heavy_blizzard -> 0.85', () => {
    expect(computeWinterBlend({ month: 6 })).toBe(0);
    expect(computeWinterBlend({ date: { year: 1970, month: 4 } })).toBe(0); // May (0-indexed)
    expect(computeWinterBlend({ month: 12 })).toBe(0.45);
    expect(computeWinterBlend({ month: 1 })).toBe(0.45);
    expect(computeWinterBlend({ month: 2 })).toBe(0.45);
    expect(computeWinterBlend({ date: { year: 1970, month: 0 } })).toBe(0.45); // Jan (0-indexed)
    expect(computeWinterBlend({ date: { year: 1970, month: 11 } })).toBe(0.45); // Dec (0-indexed)
    expect(computeWinterBlend({ month: 1, activeCityEvent: { id: 'heavy_blizzard' } })).toBe(0.85);
    expect(computeWinterBlend({ month: 7, activeCityEvent: { id: 'heavy_blizzard' } })).toBe(0.85);
    // Tropic and toyland never get temperate winter tint
    expect(computeWinterBlend({ climate: 'tropic', month: 1 })).toBe(0);
    expect(computeWinterBlend({ climate: 'toyland', activeCityEvent: { id: 'heavy_blizzard' } })).toBe(0);
  });

  test('vertexColor blends grass/forest/rock toward #dbe7f0 while leaving desert untouched', () => {
    expect(WINTER_SNOW_HEX).toBe('#dbe7f0');
    const summerGrass = vertexColor('grass', 3, 4, 0, 0, 0);
    const winterGrass = vertexColor('grass', 3, 4, 0, 0, 0.45);
    const blizzardGrass = vertexColor('grass', 3, 4, 0, 0, 0.85);
    // Blue channel rises monotonically toward 0xf0 (240)
    expect(winterGrass[2]).toBeGreaterThan(summerGrass[2] + 25); // Wave 39 patchy temperate frost (#d8e4dc, alpha 0.22..0.38)
    expect(blizzardGrass[2]).toBeGreaterThan(winterGrass[2] + 30);

    const summerDesert = vertexColor('desert', 3, 4, 0, 0, 0);
    const blizzardDesert = vertexColor('desert', 3, 4, 0, 0, 0.85);
    expect(blizzardDesert).toEqual(summerDesert);
  });

  test('GroundCache.signature stays identical within a tier and changes on discrete tier transitions', () => {
    const prev = getWinterBlend();
    try {
      const W = 8, H = 8;
      const map = {
        width: W,
        height: H,
        tiles: Array.from({ length: W * H }, () => ({ terrain: 'grass', height: 1, rail: 0, road: 0 })),
      };
      const heights = {
        cw: W + 1,
        data: new Float32Array((W + 1) * (H + 1)).fill(1),
        cornerH: () => 1,
      };
      const cache = new GroundCache();
      cache.reset(map, heights);

      cache.syncWinter({ month: 6 });
      const sigJune = cache.signature(0, 0);
      cache.syncWinter({ month: 7 });
      const sigJuly = cache.signature(0, 0);
      expect(sigJuly).toBe(sigJune);

      cache.syncWinter({ month: 1 });
      const sigJan = cache.signature(0, 0);
      expect(sigJan).not.toBe(sigJune);
      cache.syncWinter({ month: 2 });
      const sigFeb = cache.signature(0, 0);
      expect(sigFeb).toBe(sigJan);

      cache.syncWinter({ month: 1, activeCityEvent: { id: 'heavy_blizzard' } });
      const sigBlizz = cache.signature(0, 0);
      expect(sigBlizz).not.toBe(sigJan);
      expect(sigBlizz).not.toBe(sigJune);
    } finally {
      setWinterBlend(prev);
    }
  });
});

describe('2. Strategic LOD 3-face shaded prisms (nationSpatialLod.js)', () => {
  test('LOD_CATEGORY_SHADES is frozen with top/left/right/stroke for every category', () => {
    expect(Object.isFrozen(LOD_CATEGORY_SHADES)).toBe(true);
    for (const key of Object.keys(LOD_CATEGORY_COLORS)) {
      const s = LOD_CATEGORY_SHADES[key];
      expect(s).toBeDefined();
      expect(Object.isFrozen(s)).toBe(true);
      expect(s.top).toMatch(/^#[0-9a-f]{6}$/);
      expect(s.left).toMatch(/^#[0-9a-f]{6}$/);
      expect(s.right).toMatch(/^#[0-9a-f]{6}$/);
      expect(s.top).not.toBe(s.left);
      expect(s.left).not.toBe(s.right);
      expect(typeof s.stroke).toBe('string');
    }
  });

  test('drawStrategicLodBuilding emits 3 NW-lit faces and a 0.85px dark outline', () => {
    const ctx = makeRecordingCtx();
    drawStrategicLodBuilding(ctx, 200, 120, 'industry', false, { footprint: [2, 2] });
    const fills = ctx.ops.filter((o) => o.op === 'fill');
    const strokes = ctx.ops.filter((o) => o.op === 'stroke');
    expect(fills.length).toBe(3);
    expect(fills.map((f) => f.fillStyle)).toEqual([
      LOD_CATEGORY_SHADES.industry.top,
      LOD_CATEGORY_SHADES.industry.left,
      LOD_CATEGORY_SHADES.industry.right,
    ]);
    expect(strokes.length).toBe(1);
    expect(strokes[0].lineWidth).toBe(0.85);
    expect(strokes[0].strokeStyle).toBe(LOD_CATEGORY_SHADES.industry.stroke);
  });
});

describe('3. reduceMotion accessibility & dark-backed selection halo', () => {
  test('trainAnim.js suppresses pantograph strobe flashes and maglev pulsing when reduceMotion is enabled', () => {
    const elecVeh = { id: 1, modelId: 'eng_shinkansen', speed: 0.2, state: 'running' };
    const elecSeg = { part: 'loco', dir: 2, _run: true, _info: elecVeh };

    // Without reduceMotion, at least one frame in 0..31 triggers a pantograph cyan flash (#38bdf8)
    let sawFlash = false;
    for (let f = 0; f < 32; f++) {
      const ctx = makeRecordingCtx();
      const motion = computeTrainMotion(elecVeh, elecSeg, f, false);
      drawLocomotiveAnimOverlay(ctx, 100, 100, elecSeg, motion, f, true, false);
      if (ctx.ops.some((o) => o.op === 'arc' && o.fillStyle === '#38bdf8')) {
        sawFlash = true;
        break;
      }
    }
    expect(sawFlash).toBe(true);

    // With reduceMotion, zero pantograph strobe flashes occur across all frames 0..31
    let sawFlashRm = false;
    for (let f = 0; f < 32; f++) {
      const ctx = makeRecordingCtx();
      const motion = computeTrainMotion(elecVeh, elecSeg, f, true);
      drawLocomotiveAnimOverlay(ctx, 100, 100, elecSeg, motion, f, true, true);
      if (ctx.ops.some((o) => o.op === 'arc' && o.fillStyle === '#38bdf8')) {
        sawFlashRm = true;
        break;
      }
    }
    expect(sawFlashRm).toBe(false);

    // Maglev under-hull ellipse radii stay completely static across frames under reduceMotion
    const magVeh = { id: 2, modelId: 'eng_maglev_lev1', speed: 0.25, state: 'running' };
    const magSeg = { part: 'loco', dir: 2, _run: true, _info: magVeh };
    const c1 = makeRecordingCtx();
    const c2 = makeRecordingCtx();
    drawLocomotiveAnimOverlay(c1, 100, 100, magSeg, computeTrainMotion(magVeh, magSeg, 0, true), 0, false, true);
    drawLocomotiveAnimOverlay(c2, 100, 100, magSeg, computeTrainMotion(magVeh, magSeg, 7, true), 7, false, true);
    const e1 = c1.ops.filter((o) => o.op === 'ellipse');
    const e2 = c2.ops.filter((o) => o.op === 'ellipse');
    expect(e1.length).toBeGreaterThan(0);
    expect(e1).toEqual(e2);
  });

  test('atmosphere.js drawWeatherParticles renders static frost/veil without moving streaks or flakes when reduceMotion is true', () => {
    setReduceMotion(true);
    try {
      const rainCtx = makeRecordingCtx();
      drawWeatherParticles(rainCtx, { kind: 'rain', intensity: 0.8, fade: 1 }, 50, 800, 600);
      expect(rainCtx.ops.some((o) => o.op === 'fillRect')).toBe(true);
      expect(rainCtx.ops.some((o) => o.op === 'stroke')).toBe(false);

      const blizzCtx = makeRecordingCtx();
      drawWeatherParticles(blizzCtx, { kind: 'snow', blizzard: true, intensity: 0.95, fade: 1 }, 50, 800, 600);
      expect(blizzCtx.ops.some((o) => o.op === 'fillRect')).toBe(true);
      expect(blizzCtx.ops.some((o) => o.op === 'stroke')).toBe(false);
      expect(blizzCtx.ops.some((o) => o.op === 'arc')).toBe(false);
    } finally {
      setReduceMotion(false);
    }
  });

  test('drawSelectionHalo emits dark-backed dual-stroke halo and drawSegment draws it for selected ships (rx=18, ry=9)', () => {
    const ctx = makeRecordingCtx();
    drawSelectionHalo(ctx, 50, 60, 14, 7);
    const fills = ctx.ops.filter((o) => o.op === 'fill');
    const strokes = ctx.ops.filter((o) => o.op === 'stroke');
    expect(fills.length).toBe(1);
    expect(fills[0].fillStyle).toContain('0.14');
    expect(strokes.length).toBe(2);
    expect(strokes[0]).toEqual({ op: 'stroke', strokeStyle: 'rgba(20, 19, 17, 0.82)', lineWidth: 3.8 });
    expect(strokes[1]).toEqual({ op: 'stroke', strokeStyle: '#facc15', lineWidth: 1.7 });

    // Ship early return path must still invoke drawSelectionHalo(ctx, sx, sy, 18, 9) when selected
    const origDoc = globalThis.document;
    globalThis.document = {
      createElement: () => ({ width: 64, height: 64, getContext: () => makeRecordingCtx() }),
    };
    try {
      const shipCtx = makeRecordingCtx();
      drawSegment(shipCtx, { part: 'ship', dir: 2, _info: { modelId: 'ship_cargo' } }, 120, 90, true);
      const shipEllipses = shipCtx.ops.filter((o) => o.op === 'ellipse' && o.rx === 18 && o.ry === 9);
      expect(shipEllipses.length).toBe(1);
    } finally {
      if (origDoc === undefined) delete globalThis.document;
      else globalThis.document = origDoc;
    }
  });
});

describe('4. Luminance-aware eraBadge contrast & CSS cohesion', () => {
  test('contrastTextForHex returns white on dark accents (#6b5ce7, #3b82b8) and dark ink on warm amber (#c98b1c, #e0a12b)', () => {
    expect(contrastTextForHex('#6b5ce7')).toBe('#ffffff');
    expect(contrastTextForHex('#3b82b8')).toBe('#ffffff');
    expect(contrastTextForHex('#1e293b')).toBe('#ffffff');
    expect(contrastTextForHex('#c98b1c')).toBe('#161411');
    expect(contrastTextForHex('#e0a12b')).toBe('#161411');
    expect(contrastTextForHex('#facc15')).toBe('#161411');
  });

  test('eraDispatchModal.js removes broken var(--border)/var(--ink-soft) and simWorkers.js removes Tailwind Slate backgrounds', () => {
    const modalSrc = readFileSync('js/ui/windows/eraDispatchModal.js', 'utf8');
    expect(modalSrc).not.toContain('var(--border)');
    expect(modalSrc).not.toContain('var(--ink-soft)');

    const workersSrc = readFileSync('js/ui/windows/simWorkers.js', 'utf8');
    expect(workersSrc).not.toContain('rgba(15,23,42');
    expect(workersSrc).toContain('var(--surface-well');
    expect(workersSrc).toContain('var(--panel-elev');
    expect(workersSrc).toContain('var(--border-strong');
    expect(workersSrc).toContain("overflowX: 'auto'");
  });
});

describe('5. 1-level coastal embankment & zero spinning locomotive wheels', () => {
  test('drawCliffWalls draws 1-level embankment against open water, skips 1-level against land', () => {
    // 2x2 map: (0,0) grass h=1; (0,1) open water h=0; (1,0) grass h=0
    const map = {
      width: 2,
      height: 2,
      tiles: [
        { terrain: 'grass', height: 1 },
        { terrain: 'grass', height: 0 },
        { terrain: 'water', height: 0 },
        { terrain: 'water', height: 0 },
      ],
    };
    const origDoc = globalThis.document;
    const spriteCtxs = [];
    globalThis.document = {
      createElement: () => ({
        width: 64,
        height: 64,
        getContext: () => {
          const sc = makeRecordingCtx();
          spriteCtxs.push(sc);
          return sc;
        },
      }),
    };
    try {
      const ctx = makeRecordingCtx();
      drawCliffWalls(ctx, map, 0, 0, 100, 100, map.tiles[0]);
      // Exactly 1 blit: SW neighbor is open water (d === 1 && coastal), SE neighbor is land (d === 1 -> skipped)
      const blits = ctx.ops.filter((o) => o.op === 'drawImage');
      expect(blits.length).toBe(1);
      // Coastal cliffFace sprite includes the darker wet-earth/stone waterline toe fill
      expect(spriteCtxs.some((sc) => sc.ops.some((o) => o.op === 'fill' && String(o.fillStyle).includes('rgba(34, 30, 24')))).toBe(true);
    } finally {
      if (origDoc === undefined) delete globalThis.document;
      else globalThis.document = origDoc;
    }
  });

  test('zero spinning locomotive wheels in sprites/trains.js and trainAnim.js', () => {
    const trainsSrc = readFileSync('js/renderer/sprites/trains.js', 'utf8');
    expect(trainsSrc).not.toMatch(/import\s*\{[^}]*\bwheels\b[^}]*\}/);
    const animSrc = readFileSync('js/renderer/trainAnim.js', 'utf8');
    expect(animSrc).not.toMatch(/\bspinWheel|wheelAngle|wheelRot|rotateWheel/i);
  });
});

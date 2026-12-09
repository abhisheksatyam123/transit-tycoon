/**
 * Vector ground art (js/renderer/svg/groundSvg.js): palette, continuous vertex colour field, smooth
 * NW-sun slope lighting, water depth tint, style switch + change broadcast, and the base render call
 * (stubbed canvas). Real rasterising is checked in the browser; here the backend must be inert in bun.
 */
import { test, expect, describe } from 'bun:test';
import {
  groundStyle, setGroundStyle, groundSvgReady, onGroundStyleChange,
  GROUND_COLORS, WATER, TONE, LIGHT_K,
  hash01, valueNoise, meadowNoise, slopeLight, cornerSlope, softSlope, slopeOfHeights, vertexColor, waterColor, kindColors,
  parseHex, temperateSnowKind, drawVectorGround,
} from '../js/renderer/svg/infrastructure/groundSvg.js';

/** Minimal recording 2D context for the draw call. */
function mockCtx() {
  const calls = { fills: 0, strokes: 0, gradients: 0, stops: [], fillRects: 0 };
  return {
    calls,
    fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', globalAlpha: 1,
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {},
    save() {}, restore() {}, clip() {},
    fill() { calls.fills++; },
    stroke() { calls.strokes++; },
    fillRect() { calls.fillRects++; },
    createLinearGradient() { calls.gradients++; return { addColorStop(o, c) { calls.stops.push([o, c]); } }; },
  };
}

/** Flat or sloped mock map + heights. */
function mockWorld(slope = 0) {
  const W = 4, H = 4;
  const tiles = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) tiles.push({ terrain: 'grass', height: 0 });
  const map = { width: W, height: H, tiles };
  const heights = { cornerH: (x, y) => Math.max(0, (x + y) * slope) };
  return { map, heights };
}

describe('vector ground colour field', () => {
  test('deterministic hash / noise stay in 0..1 and are stable', () => {
    for (let i = 0; i < 50; i++) {
      const v = hash01(i * 7, i * 13, 3);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      expect(hash01(i * 7, i * 13, 3)).toBe(v);
    }
    for (let i = 0; i < 40; i++) {
      const n = valueNoise(i * 0.37, i * 0.11, 5);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(1);
    }
    expect(meadowNoise(12, -7)).toBe(meadowNoise(12, -7));
    expect(TONE).toBeGreaterThan(0);
    expect(TONE).toBeLessThan(0.1);
  });

  test('noise is continuous: neighbouring vertices differ only slightly', () => {
    let worst = 0;
    for (let x = -20; x < 20; x++) for (let y = -20; y < 20; y++) {
      worst = Math.max(worst, Math.abs(meadowNoise(x + 1, y) - meadowNoise(x, y)), Math.abs(meadowNoise(x, y + 1) - meadowNoise(x, y)));
    }
    expect(worst).toBeLessThan(0.5); // smooth large patches, no tile-sized jumps
  });

  test('slope lighting: NW-facing slopes are lit, SE-facing shaded, extreme slopes clamped', () => {
    expect(slopeLight(1, 1)).toBeGreaterThan(1);
    expect(slopeLight(-1, -1)).toBeLessThan(1);
    expect(slopeLight(0, 0)).toBe(1);
    expect(slopeLight(50, 50)).toBeLessThanOrEqual(1.14);
    expect(slopeLight(-50, -50)).toBeGreaterThanOrEqual(0.86);
    expect(slopeLight(0.3, 0.3) - slopeLight(0, 0)).toBeCloseTo(LIGHT_K * 0.6, 5);
  });

  test('cornerSlope uses central differences of the heightfield', () => {
    const hAt = (x, y) => 2 * x + 3 * y;
    expect(cornerSlope(hAt, 5, 6)).toEqual([2, 3]);
  });

  test('fast heightfield slope matches the generic smoothed slope', () => {
    const W = 9, H = 9, cw = W + 1;
    const data = new Float32Array(cw * cw);
    for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) data[y * cw + x] = Math.sin(x * 0.7) * 1.5 + y * 0.35;
    const hs = { data, cw, W, H, cornerH: (x, y) => data[Math.max(0, Math.min(H, y)) * cw + Math.max(0, Math.min(W, x))] };
    for (const [x, y] of [[0, 0], [4, 4], [8, 8], [2, 7]]) {
      const a = slopeOfHeights(hs, x, y);
      const b = softSlope(hs.cornerH, x, y);
      expect(a[0]).toBeCloseTo(b[0], 6);
      expect(a[1]).toBeCloseTo(b[1], 6);
    }
  });

  test('vertex colours are continuous across tile edges and lighting is smooth', () => {
    // same world vertex sampled twice (two tiles sharing it) -> identical colour
    const a = vertexColor('grass', 7, 9, 0.3, -0.2);
    const b = vertexColor('grass', 7, 9, 0.3, -0.2);
    expect(a).toEqual(b);
    // neighbouring vertices move only a few RGB units (no stripe / grid)
    const c = vertexColor('grass', 8, 9, 0.3, -0.2);
    const d = vertexColor('grass', 7, 10, 0.3, -0.2);
    for (let i = 0; i < 3; i++) {
      expect(Math.abs(a[i] - c[i])).toBeLessThan(14);
      expect(Math.abs(a[i] - d[i])).toBeLessThan(14);
    }
    // a lit NW corner is brighter than the shaded SE corner at the same vertex
    const lit = vertexColor('grass', 3, 3, 0.8, 0.8);
    const dark = vertexColor('grass', 3, 3, -0.8, -0.8);
    expect(lit[0] + lit[1] + lit[2]).toBeGreaterThan(dark[0] + dark[1] + dark[2]);
  });

  test('grass palette is a warm lush meadow (yellow-green, red above blue), with a sunlit alt tone', () => {
    const pal = GROUND_COLORS.grass;
    const [r, g, b] = parseHex(pal.base);
    expect(g).toBeGreaterThan(r); // green dominant
    expect(r).toBeGreaterThan(b + 10); // warm, not grey-green
    const [ar, ag, ab] = parseHex(pal.alt);
    expect(ag).toBeGreaterThan(g); // alt is the brighter sunlit tone
    expect(ar).toBeGreaterThan(r);
    expect(ab).toBeGreaterThan(b);
    const c = vertexColor('grass', 3, 4, 0, 0);
    expect(c[1]).toBeGreaterThan(c[0]);
    expect(c[0]).toBeGreaterThan(c[2]);
  });

  test('meadow noise is broad and soft (no 2-tile facets) but still varies across patches', () => {
    let worst = 0, min = 1, max = 0;
    for (let x = -40; x <= 40; x++) for (let y = -40; y <= 40; y++) {
      const a = meadowNoise(x, y);
      min = Math.min(min, a); max = Math.max(max, a);
      worst = Math.max(worst, Math.abs(meadowNoise(x + 1, y) - a), Math.abs(meadowNoise(x, y + 1) - a));
    }
    expect(worst).toBeLessThan(0.2); // no per-tile / triangle-scale jumps
    expect(max - min).toBeGreaterThan(0.4); // still broad patches of tonal variation
  });

  test('rock/scrub is warm earth + olive, not a grey concrete plate', () => {
    const [r, g, b] = parseHex(GROUND_COLORS.rock.base);
    expect(r).toBeGreaterThan(b);
    expect(r).toBeGreaterThan(g - 8);
    const c = vertexColor('rock', 2, 5, 0, 0);
    expect(c[0]).toBeGreaterThan(c[2]); // warm cast
  });

  test('terrain palette covers every kind the map uses; water tint goes from shallow to deep', () => {
    for (const kind of ['grass', 'forest', 'desert', 'rock', 'snow']) expect(kindColors(kind).base).toMatch(/^#[0-9a-f]{6}$/);
    expect(kindColors('unknown')).toBe(GROUND_COLORS.grass);
    const shallow = waterColor(0), deep = waterColor(1);
    expect(deep[2]).toBeLessThan(shallow[2] + 1); // deep water is darker/less bright than the shore tint
    expect(deep[0]).toBeLessThan(shallow[0]);
    expect(WATER.foam).toContain('rgba');
    expect(waterColor(-1)).toEqual(shallow);
    expect(waterColor(2)).toEqual(deep);
  });
});

describe('vector ground backend', () => {
  test('water tiles draw one flat fill and chained shallow/foam bands (no per-tile fan)', () => {
    const savedP = globalThis.Path2D, savedD = globalThis.document;
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => mockCtx() }) };
    try {
      setGroundStyle('vector');
      const W = 3, H = 3, tiles = [];
      for (let i = 0; i < W * H; i++) tiles.push({ terrain: 'water', height: 0 });
      tiles[1 * W].terrain = 'grass'; // land west of the centre -> shore bands are drawn
      const ctx = mockCtx();
      expect(drawVectorGround(ctx, { width: W, height: H, tiles }, 1, 1, 0, 0, [0, 0, 0, 0], null)).toBe(true);
      // shore tile: bathymetry (e67f3fa waterCornerDepth) varies near land -> base fill + 2 corner-gradient triangles
      expect(ctx.calls.fills).toBe(3);
      expect(ctx.calls.gradients).toBe(2);
      expect(ctx.calls.strokes).toBe(5); // shallow2 + shallow shore bands, shoal tint stroke (deterministic), foam glow + foam line

      // open water far from any land: one flat deep-water fill, no gradients, no shore bands
      const openTiles = [];
      for (let i = 0; i < 7 * 7; i++) openTiles.push({ terrain: 'water', height: 0 });
      const open = mockCtx();
      expect(drawVectorGround(open, { width: 7, height: 7, tiles: openTiles }, 3, 3, 0, 0, [0, 0, 0, 0], null)).toBe(true);
      expect(open.calls.fills).toBe(1); // flat deep-water fill
      expect(open.calls.gradients).toBe(0); // no per-tile gradients / checker on open water
      expect(open.calls.strokes).toBe(0);
    } finally {
      setGroundStyle('vector');
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });

  test('bun (no Path2D/document): backend reports unavailable and draws nothing', () => {
    expect(groundStyle()).toBe('vector'); // default
    expect(groundSvgReady()).toBe(false);
    const ctx = mockCtx();
    const { map, heights } = mockWorld();
    expect(drawVectorGround(ctx, map, 1, 1, 0, 0, [0, 0, 0, 0], heights)).toBe(false);
    expect(ctx.calls.fills).toBe(0);
    if (typeof Path2D === 'undefined') return;
    expect(groundSvgReady()).toBe(true);
  });

  test('temperate snow patches read as town meadow near roads, bare rock in the open', () => {
    const W = 7, H = 7, tiles = [];
    for (let i = 0; i < W * H; i++) tiles.push({ terrain: 'snow', height: 5, road: 0, building: null });
    tiles[3 * W + 4].road = 2; // a road just east of the centre lot
    const map = { width: W, height: H, tiles };
    expect(temperateSnowKind(map, 3, 3)).toBe('grass'); // within radius 2 of the road
    expect(temperateSnowKind(map, 0, 0)).toBe('rock'); // open snowfield
    tiles[0].building = { type: 'house' };
    expect(temperateSnowKind(map, 0, 0)).toBe('grass'); // town lot
  });

  test('temperate snow patches up to three tiles into a town block still read as meadow', () => {
    const W = 9, H = 9, tiles = [];
    for (let i = 0; i < W * H; i++) tiles.push({ terrain: 'snow', height: 5, road: 0, building: null });
    tiles[4 * W + 4].building = { type: 'house' }; // town centre
    const map = { width: W, height: H, tiles };
    // a bare block interior three tiles from the nearest house is a town lot, not a grey rock patch
    expect(temperateSnowKind(map, 1, 4)).toBe('grass');
    expect(temperateSnowKind(map, 0, 0)).toBe('rock'); // open snowfield stays alpine rock
  });

  test('style switch persists, toggles readiness and broadcasts to chunk caches', () => {
    const seen = [];
    const off = onGroundStyleChange((s) => seen.push(s));
    setGroundStyle('classic');
    expect(groundStyle()).toBe('classic');
    expect(groundSvgReady()).toBe(false);
    setGroundStyle('vector');
    expect(groundStyle()).toBe('vector');
    expect(seen).toEqual(['classic', 'vector']);
    off();
    setGroundStyle('vector');
    expect(seen).toEqual(['classic', 'vector']); // unsubscribed
  });

  test('flat tiles take one solid fill; varying-slope tiles use two corner gradients', () => {
    const savedP = globalThis.Path2D, savedD = globalThis.document;
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => mockCtx() }) };
    try {
      setGroundStyle('vector');
      // flat ground (and a constant slope, whose light is uniform) -> single fill, no gradients
      for (const slope of [0, 0.6]) {
        const ctx = mockCtx();
        const { map, heights } = mockWorld(slope);
        const c = slope ? [1, 2, 2, 1] : [0, 0, 0, 0];
        expect(drawVectorGround(ctx, map, 1, 1, 0, 0, c, heights)).toBe(true);
        expect(ctx.calls.fills).toBe(1);
        expect(ctx.calls.gradients).toBe(0);
      }
      // a curved heightfield varies the corner normals -> underlay + two gradients
      const ctx = mockCtx();
      const { map } = mockWorld(0);
      const curved = { cornerH: (x, y) => 0.03 * (x * x + y * y) };
      expect(drawVectorGround(ctx, map, 2, 2, 0, 0, [1, 2, 3, 2], curved)).toBe(true);
      expect(ctx.calls.fills).toBe(3); // underlay + two triangles
      expect(ctx.calls.gradients).toBe(2);
      // each gradient puts a third stop (the projected S corner) between the two edge colours
      const offs = ctx.calls.stops.map(([o]) => o);
      expect(offs.filter((o) => o > 0 && o < 1).length).toBe(2);
    } finally {
      setGroundStyle('vector');
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});

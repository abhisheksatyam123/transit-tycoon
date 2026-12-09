/**
 * Package 2 tests: Day/Night Cycle, Rush-Hour Rhythm & Dynamic Weather Engine + Renderer.
 */
import { describe, test, expect } from 'bun:test';
import {
  DAY_NIGHT_CYCLE_TICKS,
  WEATHER_PERIOD_TICKS,
  WEATHER_TYPES,
  getTimeOfDay,
  getWeatherFade,
  getWeatherState,
} from '../js/simulation/atmosphere.js';
import {
  drawAtmosphereOverlay,
  toggleDayNight,
  toggleWeather,
} from '../js/renderer/layers/atmosphere.js';

/** Build a lightweight recording mock Canvas2D context. */
function makeMockCtx(width = 800, height = 600) {
  const ops = [];
  const fills = [];
  const strokes = [];
  const rects = [];
  const arcs = [];
  const gradients = [];
  const makeGradient = (kind, args) => {
    const g = {
      kind,
      args,
      stops: [],
      addColorStop(offset, color) {
        this.stops.push([offset, color]);
        ops.push(['addColorStop', offset, color]);
      },
    };
    gradients.push(g);
    ops.push([kind, ...args]);
    return g;
  };
  return {
    canvas: { width, height },
    ops,
    fills,
    strokes,
    rects,
    arcs,
    gradients,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    save() { ops.push('save'); },
    restore() { ops.push('restore'); },
    setTransform(a, b, c, d, e, f) { ops.push(['setTransform', a, b, c, d, e, f]); },
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    arc(x, y, r) {
      arcs.push({ x, y, r, fillStyle: this.fillStyle });
      ops.push(['arc', x, y, r]);
    },
    createLinearGradient(x0, y0, x1, y1) { return makeGradient('createLinearGradient', [x0, y0, x1, y1]); },
    createRadialGradient(x0, y0, r0, x1, y1, r1) { return makeGradient('createRadialGradient', [x0, y0, r0, x1, y1, r1]); },
    fillRect(x, y, w, h) {
      rects.push({ x, y, w, h, fillStyle: this.fillStyle, gco: this.globalCompositeOperation });
      fills.push(this.fillStyle);
      ops.push(['fillRect', x, y, w, h]);
    },
    fill() {
      fills.push(this.fillStyle);
      ops.push('fill');
    },
    stroke() {
      strokes.push(this.strokeStyle);
      ops.push('stroke');
    },
    // Transform / ellipse helpers used by drawValleyMist's radial-gradient path (no-op recorders).
    translate(x, y) { ops.push(['translate', x, y]); },
    scale(x, y) { ops.push(['scale', x, y]); },
    ellipse(x, y, rx, ry) { ops.push(['ellipse', x, y, rx, ry]); },
  };
}

/** Parse the alpha channel of an rgba() colour string (1 when absent). */
function alphaOf(color) {
  const m = /rgba\([^)]*,\s*([0-9.]+)\)$/.exec(String(color));
  return m ? Number(m[1]) : 1;
}

/** Build a minimal mock game with flat tiles and optional buildings. */
function makeMockGame({ tick = 0, seed = 1, climate = 'temperate', month = 6, buildings = [] } = {}) {
  const width = 12;
  const height = 12;
  const tiles = Array.from({ length: width * height }, () => ({ height: 0, road: 0, building: null }));
  for (const b of buildings) {
    tiles[b.y * width + b.x].building = b.data;
  }
  return {
    state: {
      tick,
      seed,
      climate,
      month,
      map: { width, height, tiles },
    },
  };
}

/** Find a deterministic (seed, tick) pair producing the requested weather kind. */
function findWeatherState(targetKind, extra = {}) {
  for (let period = 0; period < 80; period++) {
    for (let seed = 1; seed <= 40; seed++) {
      // Mid-period tick: fade is 1 here (fade is 0 at period boundaries).
      const tick = period * WEATHER_PERIOD_TICKS + Math.floor(WEATHER_PERIOD_TICKS / 2);
      const w = getWeatherState({ seed, tick, ...extra });
      if (w.kind === targetKind) return { seed, tick, weather: w };
    }
  }
  throw new Error(`Could not find deterministic state for weather kind=${targetKind}`);
}

describe('atmosphere simulation: getTimeOfDay', () => {
  test('exports expected cycle length and weather types', () => {
    expect(DAY_NIGHT_CYCLE_TICKS).toBe(480);
    expect(WEATHER_TYPES).toEqual(['clear', 'cloudy', 'rain', 'snow', 'fog']);
  });

  test('starts in bright morning at hour 8 when tick = 0', () => {
    const tod = getTimeOfDay({ tick: 0 });
    expect(tod.hour).toBe(8);
    expect(tod.phase).toBe('day');
    expect(tod.darkness).toBe(0);
    expect(tod.isRushHour).toBe(true);
    expect(tod.rushMultiplier).toBe(1.45);
  });

  test('cycles smoothly through day, dusk, night, and dawn over 480 ticks', () => {
    const midday = getTimeOfDay({ tick: 80 });   // 12:00
    const dusk = getTimeOfDay({ tick: 215 });    // 18:45
    const midnight = getTimeOfDay({ tick: 320 }); // 00:00
    const dawn = getTimeOfDay({ tick: 445 });    // 06:15
    const nextMorning = getTimeOfDay({ tick: 480 }); // 08:00

    expect(midday.hour).toBe(12);
    expect(midday.phase).toBe('day');
    expect(midday.darkness).toBe(0);

    expect(dusk.phase).toBe('dusk');
    expect(dusk.darkness).toBeGreaterThanOrEqual(0.25);
    expect(dusk.darkness).toBeLessThanOrEqual(0.5);

    expect(midnight.hour).toBe(0);
    expect(midnight.phase).toBe('night');
    expect(midnight.darkness).toBeCloseTo(0.85, 5);

    expect(dawn.phase).toBe('dawn');
    expect(dawn.darkness).toBeGreaterThanOrEqual(0.25);
    expect(dawn.darkness).toBeLessThanOrEqual(0.5);

    expect(nextMorning.hour).toBe(8);
    expect(nextMorning.phase).toBe('day');
    expect(nextMorning.darkness).toBe(0);

    // Verify smooth step-to-step continuity across the entire 480-tick cycle
    let prev = getTimeOfDay({ tick: 0 }).darkness;
    for (let t = 1; t <= DAY_NIGHT_CYCLE_TICKS; t++) {
      const cur = getTimeOfDay({ tick: t }).darkness;
      expect(cur).toBeGreaterThanOrEqual(0);
      expect(cur).toBeLessThanOrEqual(1);
      expect(Math.abs(cur - prev)).toBeLessThan(0.05);
      prev = cur;
    }
  });

  test('computes rush-hour and deep-night multipliers accurately', () => {
    const morningRush = getTimeOfDay({ tick: 0 });   // 08:00
    const afternoon = getTimeOfDay({ tick: 120 });   // 14:00
    const eveningRush = getTimeOfDay({ tick: 200 }); // 18:00
    const lateEvening = getTimeOfDay({ tick: 260 }); // 21:00
    const deepNight = getTimeOfDay({ tick: 320 });   // 00:00

    expect(morningRush.isRushHour).toBe(true);
    expect(morningRush.rushMultiplier).toBe(1.45);

    expect(afternoon.isRushHour).toBe(false);
    expect(afternoon.rushMultiplier).toBe(1.0);

    expect(eveningRush.isRushHour).toBe(true);
    expect(eveningRush.rushMultiplier).toBe(1.45);

    expect(lateEvening.isRushHour).toBe(false);
    expect(lateEvening.rushMultiplier).toBe(1.0);

    expect(deepNight.isRushHour).toBe(false);
    expect(deepNight.rushMultiplier).toBe(0.55);
  });
});

describe('atmosphere simulation: getWeatherState', () => {
  test('is deterministic for the same seed and weather period', () => {
    expect(WEATHER_PERIOD_TICKS).toBe(960);
    const a = getWeatherState({ seed: 42, tick: WEATHER_PERIOD_TICKS, month: 6 });
    const b = getWeatherState({ seed: 42, tick: WEATHER_PERIOD_TICKS * 2 - 1, month: 6 });
    // Kind/intensity/speed are period-determined; `fade` depends on the tick within the period.
    const { fade: fadeA, ...rawA } = a;
    const { fade: fadeB, ...rawB } = b;
    expect(rawA).toEqual(rawB);
    expect(WEATHER_TYPES).toContain(a.kind);
    expect(a.intensity).toBeGreaterThanOrEqual(0);
    expect(a.intensity).toBeLessThanOrEqual(1);
  });

  test('disallows snow in temperate summer and allows snow in arctic or winter months', () => {
    for (let p = 0; p < 50; p++) {
      const summer = getWeatherState({ seed: 7, tick: p * WEATHER_PERIOD_TICKS, climate: 'temperate', month: 7 });
      expect(summer.kind).not.toBe('snow');
    }

    const arcticSnow = findWeatherState('snow', { climate: 'arctic', month: 7 });
    expect(arcticSnow.weather.kind).toBe('snow');
    expect(arcticSnow.weather.speedMultiplier).toBe(0.82);

    const winterSnow = findWeatherState('snow', { climate: 'temperate', month: 12 });
    expect(winterSnow.weather.kind).toBe('snow');
    expect(winterSnow.weather.speedMultiplier).toBe(0.82);
  });

  test('returns expected speed multipliers for all weather kinds', () => {
    expect(findWeatherState('clear', { month: 6 }).weather.speedMultiplier).toBe(1.0);
    expect(findWeatherState('cloudy', { month: 6 }).weather.speedMultiplier).toBe(1.0);
    expect(findWeatherState('rain', { month: 6 }).weather.speedMultiplier).toBe(0.88);
    expect(findWeatherState('fog', { month: 6 }).weather.speedMultiplier).toBe(0.92);
    expect(findWeatherState('snow', { climate: 'arctic' }).weather.speedMultiplier).toBe(0.82);
  });
});

describe('atmosphere simulation: getWeatherFade (smooth in/out)', () => {
  test('is 0 at period boundaries and 1 mid-period', () => {
    expect(getWeatherFade(0)).toBe(0);
    expect(getWeatherFade(WEATHER_PERIOD_TICKS)).toBe(0);
    expect(getWeatherFade(WEATHER_PERIOD_TICKS * 3)).toBe(0);
    expect(getWeatherFade(Math.floor(WEATHER_PERIOD_TICKS / 2))).toBe(1);
  });

  test('stays within [0, 1] and is continuous (no jumps between adjacent ticks)', () => {
    let prev = getWeatherFade(0);
    let maxStep = 0;
    for (let t = 1; t <= WEATHER_PERIOD_TICKS * 3; t++) {
      const f = getWeatherFade(t);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1);
      maxStep = Math.max(maxStep, Math.abs(f - prev));
      prev = f;
    }
    // Ramp spans ~8% of the period with smoothstep; per-tick change stays small.
    expect(maxStep).toBeLessThan(0.02);
  });

  test('is exposed on getWeatherState as `fade` and matches getWeatherFade', () => {
    const w = getWeatherState({ seed: 3, tick: 480, month: 6 });
    expect(w.fade).toBe(getWeatherFade(480));
    expect(getWeatherState({ seed: 3, tick: 0, month: 6 }).fade).toBe(0);
  });
});

describe('atmosphere renderer: drawAtmosphereOverlay & toggles', () => {
  test('toggleDayNight and toggleWeather toggle flags on renderer.overlay', () => {
    const renderer = {};
    expect(toggleDayNight(renderer)).toBe(true);
    expect(renderer.overlay.dayNight).toBe(true);
    expect(toggleDayNight(renderer)).toBe(false);
    expect(renderer.overlay.dayNight).toBe(false);

    expect(toggleWeather(renderer)).toBe(true);
    expect(renderer.overlay.weather).toBe(true);
    expect(toggleWeather(renderer)).toBe(false);
    expect(renderer.overlay.weather).toBe(false);
  });

  test('midday clear sky draws no night tint, no window lights, and no weather particles', () => {
    const clearCase = findWeatherState('clear', { month: 6 });
    // Weather is disabled below, so only the time-of-day (midday) matters here.
    const game = makeMockGame({
      tick: 80, // exact midday (12:00)
      seed: clearCase.seed,
      month: 6,
      buildings: [{ x: 4, y: 4, data: { type: 'house' } }],
    });
    const ctx = makeMockCtx(800, 600);
    drawAtmosphereOverlay(ctx, game, null, { x0: 0, y0: 0, x1: 11, y1: 11 }, { width: 800, height: 600, dayNight: true, weather: false });

    expect(ctx.rects.length).toBe(0);
    expect(ctx.arcs.length).toBe(0);
    expect(ctx.strokes.length).toBe(0);
  });

  test('night draws golden building window lights and indigo screen tint (no car headlights)', () => {
    const game = makeMockGame({
      tick: 320, // midnight (hour 0, darkness 0.85)
      seed: 1,
      month: 6,
      buildings: [
        { x: 3, y: 3, data: { type: 'house' } },
        { x: 5, y: 5, data: { type: 'city', anchor: true, originX: 5, originY: 5, w: 2, h: 2, floors: 4, stage: 3 } },
        { x: 7, y: 7, data: { type: 'city', anchor: true, originX: 7, originY: 7, w: 1, h: 1, floors: 3, stage: 1 } }, // incomplete: no lights
      ],
    });
    const ctx = makeMockCtx(800, 600);
    drawAtmosphereOverlay(ctx, game, null, { x0: 0, y0: 0, x1: 11, y1: 11 }, { width: 800, height: 600, dayNight: true, weather: false });

    // Golden window dots: batched house/city halos drawn via arc() (rgba 255,196,78) and their
    // cores drawn as fillRect (rgba 255,228,132). Rewritten in e67f3fa from per-dot arcs to color buckets.
    const goldenArcs = ctx.arcs.filter((a) => a.fillStyle.includes('255, 196, 78'));
    expect(goldenArcs.length).toBeGreaterThan(0);
    const goldenCores = ctx.rects.filter((r) => r.fillStyle.includes('255, 228, 132'));
    expect(goldenCores.length).toBeGreaterThan(0);

    // Private-car headlight cones were removed with the car simulation
    const headlightCones = ctx.fills.filter((f) => f.includes('255, 242, 184'));
    expect(headlightCones.length).toBe(0);

    // Screen-space cool indigo night tint scaled by darkness * 0.36 via multiply
    const indigoRects = ctx.rects.filter((r) => r.fillStyle.includes('14, 22, 58'));
    expect(indigoRects.length).toBe(1);
    expect(indigoRects[0].w).toBe(800);
    expect(indigoRects[0].h).toBe(600);
    expect(indigoRects[0].gco).toBe('multiply');
  });

  test('dawn and dusk tints use clean golden-ivory / golden-amber soft-light with no pink/magenta cast', () => {
    for (const { tick, expectedRgb } of [
      { tick: 445, expectedRgb: [255, 206, 124] }, // dawn (~06:15)
      { tick: 215, expectedRgb: [248, 178, 72] },  // dusk (~18:45)
    ]) {
      const game = makeMockGame({ tick, seed: 1, month: 6 });
      const ctx = makeMockCtx(800, 600);
      drawAtmosphereOverlay(ctx, game, null, { x0: 0, y0: 0, x1: 11, y1: 11 }, { width: 800, height: 600, dayNight: true, weather: false });

      const warmRect = ctx.rects.find((r) => r.gco === 'soft-light');
      expect(Boolean(warmRect)).toBe(true);
      const m = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\)/.exec(warmRect.fillStyle);
      expect(Boolean(m)).toBe(true);
      const [r, g, b, a] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
      expect([r, g, b]).toEqual(expectedRgb);
      expect(r).toBeGreaterThan(g);
      expect(g).toBeGreaterThan(b);
      expect(a).toBeLessThanOrEqual(0.15);
    }
  });

  test('rain draws deterministic diagonal rain streaks', () => {
    const rainCase = findWeatherState('rain', { month: 6 });
    const game = makeMockGame({ tick: rainCase.tick, seed: rainCase.seed, month: 6 });
    const ctx1 = makeMockCtx(800, 600);
    const ctx2 = makeMockCtx(800, 600);

    drawAtmosphereOverlay(ctx1, game, null, { x0: 0, y0: 0, x1: 11, y1: 11 }, { width: 800, height: 600, dayNight: false, weather: true });
    drawAtmosphereOverlay(ctx2, game, null, { x0: 0, y0: 0, x1: 11, y1: 11 }, { width: 800, height: 600, dayNight: false, weather: true });

    expect(ctx1.strokes.length).toBeGreaterThan(0);
    // Midground rain layer colour (rewritten in e67f3fa: rgba(176, 210, 248) at 0.72x base alpha).
    expect(ctx1.strokes[0]).toContain('176, 210, 248');
    expect(ctx1.ops).toEqual(ctx2.ops); // deterministic
  });

  test('snow draws deterministic drifting snowflakes in arctic/winter', () => {
    const snowCase = findWeatherState('snow', { climate: 'arctic', month: 1 });
    const game = makeMockGame({ tick: snowCase.tick, seed: snowCase.seed, climate: 'arctic', month: 1 });
    const ctx = makeMockCtx(800, 600);

    drawAtmosphereOverlay(ctx, game, null, { x0: 0, y0: 0, x1: 11, y1: 11 }, { width: 800, height: 600, dayNight: false, weather: true });

    const snowFlakes = ctx.arcs.filter((a) => a.fillStyle.includes('245, 250, 255'));
    expect(snowFlakes.length).toBeGreaterThan(30);
  });

  test('fog draws a soft full-screen veil with no hard rectangular mist bands', () => {
    const fogCase = findWeatherState('fog', { month: 6 });
    const game = makeMockGame({ tick: fogCase.tick, seed: fogCase.seed, month: 6 });
    const ctx = makeMockCtx(800, 600);

    drawAtmosphereOverlay(ctx, game, null, { x0: 0, y0: 0, x1: 11, y1: 11 }, { width: 800, height: 600, dayNight: false, weather: true });

    // The fog still lays a full-screen low-alpha veil.
    const veil = ctx.rects.filter((r) => typeof r.fillStyle === 'string' && r.fillStyle.includes('218, 226, 236'));
    expect(veil.length).toBe(1);
    expect({ x: veil[0].x, y: veil[0].y, w: veil[0].w, h: veil[0].h }).toEqual({ x: 0, y: 0, w: 800, h: 600 });
    expect(alphaOf(veil[0].fillStyle)).toBeGreaterThan(0);
    expect(alphaOf(veil[0].fillStyle)).toBeLessThan(0.35);

    // Mist is a gradient (soft edges), not a set of partial-size solid rectangles.
    expect(ctx.gradients.length).toBeGreaterThan(0);
    const gradientRects = ctx.rects.filter((r) => r.fillStyle && typeof r.fillStyle === 'object');
    expect(gradientRects.length).toBe(1);
    expect({ x: gradientRects[0].x, y: gradientRects[0].y, w: gradientRects[0].w, h: gradientRects[0].h })
      .toEqual({ x: 0, y: 0, w: 800, h: 600 });
    expect(ctx.rects.filter((r) => r.x !== 0 || r.y !== 0 || r.w !== 800 || r.h !== 600)).toEqual([]);

    // Every solid fill is translucent; the gradient fades to transparent at both screen edges.
    for (const r of ctx.rects) {
      if (typeof r.fillStyle === 'string') expect(alphaOf(r.fillStyle)).toBeLessThan(1);
    }
    // Locate the fog mist gradient itself (a radial vignette may be recorded before it).
    const mist = ctx.gradients.find((g) => g.kind === 'createLinearGradient');
    expect(mist).toBeDefined();
    expect(mist.stops.length).toBeGreaterThanOrEqual(5);
    expect(mist.stops[0][0]).toBe(0);
    expect(mist.stops[mist.stops.length - 1][0]).toBe(1);
    expect(alphaOf(mist.stops[0][1])).toBe(0);
    expect(alphaOf(mist.stops[mist.stops.length - 1][1])).toBe(0);
    for (const [, color] of mist.stops) expect(alphaOf(color)).toBeLessThan(0.2);

    // Deterministic for the same tick/seed, but drifts deterministically with the tick.
    const ctx2 = makeMockCtx(800, 600);
    drawAtmosphereOverlay(ctx2, game, null, { x0: 0, y0: 0, x1: 11, y1: 11 }, { width: 800, height: 600, dayNight: false, weather: true });
    expect(ctx2.ops).toEqual(ctx.ops);
    const later = makeMockGame({ tick: fogCase.tick + 64, seed: fogCase.seed, month: 6 });
    const ctx3 = makeMockCtx(800, 600);
    drawAtmosphereOverlay(ctx3, later, null, { x0: 0, y0: 0, x1: 11, y1: 11 }, { width: 800, height: 600, dayNight: false, weather: true });
    expect(ctx3.ops).not.toEqual(ctx.ops);
  });
});

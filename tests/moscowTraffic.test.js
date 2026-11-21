/** Unit tests for Moscow arterial traffic signals and green-wave corridor configuration. */
import { test, expect, describe } from 'bun:test';
import { createMap } from '../js/simulation/map.js';
import {
  configureMoscowTrafficControls,
  DEFAULT_MAX_SIGNALS,
  DEFAULT_MIN_SPACING,
  DEFAULT_MAX_CORRIDORS,
  DEFAULT_SIGNAL_TIMING,
} from '../js/simulation/scenarios/moscowTraffic.js';

/** Link a straight horizontal road segment from x0..x1 at row y with optional tile flags. */
function layH(map, x0, x1, y, flags = null) {
  const W = map.width;
  for (let x = x0; x <= x1; x++) {
    const t = map.tiles[y * W + x];
    if (x > x0) t.road |= 8; // W
    if (x < x1) t.road |= 2; // E
    if (flags) Object.assign(t, flags);
  }
}

/** Link a straight vertical road segment from y0..y1 at column x with optional tile flags. */
function layV(map, x, y0, y1, flags = null) {
  const W = map.width;
  for (let y = y0; y <= y1; y++) {
    const t = map.tiles[y * W + x];
    if (y > y0) t.road |= 1; // N
    if (y < y1) t.road |= 4; // S
    if (flags) Object.assign(t, flags);
  }
}

/** Build a synthetic road grid state of size (W x H) with roads every `pitch` tiles. */
function makeSyntheticGrid(W, H, pitch, flagFn = null) {
  const map = createMap(W, H);
  for (let y = pitch; y < H - 1; y += pitch) {
    layH(map, 1, W - 2, y);
  }
  for (let x = pitch; x < W - 1; x += pitch) {
    layV(map, x, 1, H - 2);
  }
  if (flagFn) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const t = map.tiles[y * W + x];
        if (t.road) flagFn(t, x, y);
      }
    }
  }
  return { map, tick: 0 };
}

/** Collect all tiles with trafficControl === 'lights'. */
function listSignalized(map) {
  const out = [];
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const t = map.tiles[y * map.width + x];
      if (t.trafficControl === 'lights') out.push({ x, y, tile: t });
    }
  }
  return out;
}

describe('moscowTraffic — configureMoscowTrafficControls', () => {
  test('installs balanced signals on 4-way intersections, skips tunnels/buildings/roundabouts/T-junctions, and logs summary', () => {
    const state = makeSyntheticGrid(72, 72, 12, (t, x, y) => {
      if (x === 36 || y === 36) t.avenue = 1;
    });
    const { map } = state;

    // Exclude specific 4-way intersections with tunnel, building, and roundabout
    map.tiles[12 * map.width + 12].tunnel = 1;
    map.tiles[12 * map.width + 24].building = { type: 'house' };
    map.tiles[24 * map.width + 12].roundabout = 1;

    // Add a 3-way T-junction (road === 7: N|E|S)
    map.tiles[60 * map.width + 60].road = 7;

    const log = [];
    const res = configureMoscowTrafficControls(state, { x: 36, y: 36 }, log);
    const sigs = listSignalized(map);

    expect(res.signalized).toBe(sigs.length);
    expect(res.signalized).toBeGreaterThan(0);
    expect(res.signalized).toBeLessThanOrEqual(DEFAULT_MAX_SIGNALS);
    expect(res.greenWaveCorridors).toBeGreaterThan(0);
    expect(res.greenWaveCorridors).toBeLessThanOrEqual(DEFAULT_MAX_CORRIDORS);

    // Exclusions respected
    expect(map.tiles[12 * map.width + 12].trafficControl).toBeUndefined();
    expect(map.tiles[12 * map.width + 24].trafficControl).toBeUndefined();
    expect(map.tiles[24 * map.width + 12].trafficControl).toBeUndefined();
    expect(map.tiles[60 * map.width + 60].trafficControl).toBeUndefined();

    // Every signalized tile has valid trafficControl and balanced timing config
    for (const { tile } of sigs) {
      expect(tile.road).toBe(15);
      expect(tile.trafficControl).toBe('lights');
      expect(tile.signalConfig).toBeDefined();
      expect(tile.signalConfig.nsTicks).toBe(DEFAULT_SIGNAL_TIMING.nsTicks);
      expect(tile.signalConfig.ewTicks).toBe(DEFAULT_SIGNAL_TIMING.ewTicks);
      expect(tile.signalConfig.protectedTurnTicks).toBe(DEFAULT_SIGNAL_TIMING.protectedTurnTicks);
    }

    expect(log.length).toBe(1);
    expect(log[0]).toContain(`${res.signalized}`);
    expect(log[0]).toContain(`${res.greenWaveCorridors}`);
  });

  test('enforces >= 12-tile Chebyshev spacing and maxSignals cap on a dense grid', () => {
    // 100x100 grid with intersections every 4 tiles (>500 candidate 4-way intersections)
    const state = makeSyntheticGrid(100, 100, 4, (t, x, y) => {
      if (x % 12 === 0 || y % 12 === 0) t.avenue = 2;
      if (x === 48 || y === 48) t.highway = 1;
    });

    const res = configureMoscowTrafficControls(state, { x: 48, y: 48 });
    const sigs = listSignalized(state.map);

    expect(res.signalized).toBe(DEFAULT_MAX_SIGNALS);
    expect(sigs.length).toBe(DEFAULT_MAX_SIGNALS);

    for (let i = 0; i < sigs.length; i++) {
      for (let j = i + 1; j < sigs.length; j++) {
        const cheb = Math.max(Math.abs(sigs[i].x - sigs[j].x), Math.abs(sigs[i].y - sigs[j].y));
        expect(cheb).toBeGreaterThanOrEqual(DEFAULT_MIN_SPACING);
      }
    }
  });

  test('prioritizes highway/avenue intersections near the Kremlin over nearby local streets', () => {
    const state = makeSyntheticGrid(48, 48, 6);
    const { map } = state;

    // Local street 4-way intersection sits right at Kremlin (24, 24),
    // while an arterial highway intersection sits 6 tiles away at (30, 24).
    // Because Chebyshev spacing is 12, only one of (24, 24) or (30, 24) can be selected;
    // the highway/avenue must win.
    map.tiles[24 * map.width + 30].highway = 1;
    map.tiles[24 * map.width + 30].avenue = 1;

    configureMoscowTrafficControls(state, { x: 24, y: 24 }, [], { maxSignals: 1 });

    expect(map.tiles[24 * map.width + 30].trafficControl).toBe('lights');
    expect(map.tiles[24 * map.width + 24].trafficControl).toBeUndefined();
  });

  test('synchronizes green-wave corridors with progressive offsets across connected arterial hubs', () => {
    // 144x144 grid with roads every 12 tiles -> multiple hubs and connected corridors
    const state = makeSyntheticGrid(144, 144, 12, (t, x, y) => {
      if (x === 72 || y === 72 || x === 24 || y === 24 || x === 120 || y === 120) {
        t.avenue = 1;
      }
    });

    const res = configureMoscowTrafficControls(state, { x: 72, y: 72 });
    const sigs = listSignalized(state.map);

    expect(res.greenWaveCorridors).toBeGreaterThanOrEqual(2);
    expect(res.greenWaveCorridors).toBeLessThanOrEqual(DEFAULT_MAX_CORRIDORS);

    // Verify synced junctions have non-zero syncGroup and progressive offsetTicks along corridors
    const synced = sigs.filter((s) => s.tile.signalConfig.syncGroup > 0);
    expect(synced.length).toBeGreaterThanOrEqual(2);

    const offsets = new Set(synced.map((s) => s.tile.signalConfig.offsetTicks));
    // Hub has offsetTicks = 0; neighbor at distance 12 has (12 * 4) % 68 = 48
    expect(offsets.has(0)).toBe(true);
    expect(offsets.has(48)).toBe(true);
  });

  test('is completely deterministic across identical runs', () => {
    const build = () => makeSyntheticGrid(96, 96, 6, (t, x, y) => {
      if (x === 48 || y === 48) t.highway = 1;
      else if (x % 18 === 0 || y % 18 === 0) t.avenue = 2;
    });

    const a = build();
    const b = build();
    const resA = configureMoscowTrafficControls(a, { x: 48, y: 48 });
    const resB = configureMoscowTrafficControls(b, { x: 48, y: 48 });

    expect(resA).toEqual(resB);

    const sigsA = listSignalized(a.map).map(({ x, y, tile }) => ({ x, y, cfg: tile.signalConfig }));
    const sigsB = listSignalized(b.map).map(({ x, y, tile }) => ({ x, y, cfg: tile.signalConfig }));
    expect(sigsA).toEqual(sigsB);
  });

  test('handles empty/invalid states and maps without 4-way intersections gracefully', () => {
    expect(configureMoscowTrafficControls(null, { x: 0, y: 0 })).toEqual({
      signalized: 0,
      greenWaveCorridors: 0,
    });
    const emptyState = { map: createMap(16, 16), tick: 0 };
    expect(configureMoscowTrafficControls(emptyState, null, null)).toEqual({
      signalized: 0,
      greenWaveCorridors: 0,
    });
  });
});

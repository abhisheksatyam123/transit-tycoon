/**
 * Project feature flags (js/config/features.js) and their simulation gates: metro, trams. (The private-car flag was removed with the private-car simulation.)
 * bunfig.toml turns every flag on for the suite; each block here switches flags off explicitly and
 * restores every flag to on afterwards (not resetFeatures(), which would leave the later test files off).
 */
import '../js/simulation/scenarios/moscowData.js'; // registers the Moscow data (Node: no dynamic import)
import { test, expect, describe, beforeAll, afterAll } from 'bun:test';
import { DEFAULT_FEATURES, featureOn, setFeatures, resetFeatures, currentFeatures } from '../js/config/features.js';
import { Game } from '../js/simulation/game.js';
import { buildRoadStop } from '../js/simulation/cmdStation.js';
import { buildLine } from '../js/simulation/cmdTrack.js';
import { modelAvailable } from '../js/simulation/vehicles.js';
import { ALL_VEHICLE_MODELS } from '../js/config/vehicles.js';
import { isSnapshotRequest, SNAPSHOT_REQUEST } from '../js/ui/scenarioSnapshot.js';

const SLOW = 240000;
const ALL_ON = Object.fromEntries(Object.keys(DEFAULT_FEATURES).map((k) => [k, true]));
const ALL_OFF = Object.fromEntries(Object.keys(DEFAULT_FEATURES).map((k) => [k, false]));
const restoreAllOn = () => setFeatures(ALL_ON);

afterAll(restoreAllOn);

describe('shipped defaults', () => {
  test('DEFAULT_FEATURES: metro and trams are off (focus mode)', () => {
    expect(DEFAULT_FEATURES).toEqual({ metro: false, trams: false, moscowFullMap: false, townAuthorityRefusal: false });
    expect(Object.isFrozen(DEFAULT_FEATURES)).toBe(true);
  });

  test('resetFeatures() restores the shipped defaults', () => {
    setFeatures(ALL_ON);
    resetFeatures();
    expect(currentFeatures()).toEqual({ ...DEFAULT_FEATURES });
    expect(featureOn('trams')).toBe(false);
    restoreAllOn();
    expect(currentFeatures()).toEqual(ALL_ON);
  });

  test('setFeatures ignores unknown ids', () => {
    setFeatures({ notAFeature: true });
    expect(currentFeatures()).toEqual(ALL_ON);
    expect(featureOn('notAFeature')).toBe(false);
  });
});

describe('trams gate (random world)', () => {
  const tramModels = () => ALL_VEHICLE_MODELS.filter((m) => m.kind === 'tram');

  test('there are tram models to test against', () => {
    expect(tramModels().length).toBeGreaterThan(0);
  });

  test('trams off: tram stops and tram track are refused; tram models are not available', () => {
    const g = Game.create({ seed: 3, width: 64, height: 64 });
    setFeatures({ trams: false });
    try {
      const stop = buildRoadStop(g.ctx, 10, 10, 'tram');
      expect(stop.ok).toBe(false);
      expect(stop.error).toBe('Trams are disabled');
      const line = buildLine(g.ctx, 'tram', 10, 10, 14, 10);
      expect(line.ok).toBe(false);
      expect(line.error).toBe('Trams are disabled');
      for (const m of tramModels()) expect(modelAvailable(g.state, m)).toBe(false);
    } finally {
      restoreAllOn();
    }
  });

  test('trams on: the flag no longer refuses tram stops or tram track', () => {
    const g = Game.create({ seed: 3, width: 64, height: 64 });
    setFeatures({ trams: true });
    const stop = buildRoadStop(g.ctx, 10, 10, 'tram');
    expect(stop.error).not.toBe('Trams are disabled');
    const line = buildLine(g.ctx, 'tram', 10, 10, 14, 10);
    expect(line.error).not.toBe('Trams are disabled');
  });

  test('buses and trucks are not affected by the trams flag', () => {
    const g = Game.create({ seed: 3, width: 64, height: 64 });
    setFeatures({ trams: false });
    try {
      const bus = ALL_VEHICLE_MODELS.find((m) => m.kind === 'bus' && !m.optIn);
      expect(bus).toBeTruthy();
      expect(modelAvailable(g.state, bus)).toBe(true);
    } finally {
      restoreAllOn();
    }
  });
});

describe('metro off (Moscow build)', () => {
  let game;
  beforeAll(() => {
    setFeatures(ALL_OFF);
    game = Game.create({ scenario: 'moscow', seed: 1 });
  }, SLOW);
  afterAll(restoreAllOn);

  test('no vehicle on a metro line and no metro lines', () => {
    const vehicles = Object.values(game.state.vehicles || {});
    expect(vehicles.filter((v) => v.metroLine != null).length).toBe(0);
    expect(game.state.metro.lines.length).toBe(0);
  }, SLOW);

});

describe('snapshot use', () => {
  test('the default Moscow request uses the snapshot only while every feature is on', () => {
    setFeatures(ALL_ON);
    expect(isSnapshotRequest({ ...SNAPSHOT_REQUEST })).toBe(true);
    for (const k of Object.keys(DEFAULT_FEATURES)) {
      setFeatures({ [k]: false });
      try {
        expect(isSnapshotRequest({ ...SNAPSHOT_REQUEST })).toBe(false);
      } finally {
        restoreAllOn();
      }
    }
  });

  test('shipped defaults (all off) never use the snapshot', () => {
    setFeatures(ALL_OFF);
    try {
      expect(isSnapshotRequest({ ...SNAPSHOT_REQUEST })).toBe(false);
    } finally {
      restoreAllOn();
    }
  });
});

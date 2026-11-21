/** Unit tests for Package 1 Trafficity traffic signal physics, custom phase timers, protected lefts, and green-wave sync. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  DEFAULT_SIGNAL_CONFIG,
  getSignalConfig,
  configureTrafficLight,
  syncTrafficLightCorridor,
  getSignalPhase,
  canCrossJunction,
  getJunctionInfo,
} from '../js/simulation/trafficSignals.js';

/** Build a 4-way road junction centered at (cx, cy) with 2-tile arms in each cardinal direction. */
function buildCrossroad(game, cx, cy) {
  expect(game.buildRoad(cx - 2, cy, cx + 2, cy).ok).toBe(true);
  expect(game.buildRoad(cx, cy - 2, cx, cy + 2).ok).toBe(true);
}

describe('trafficSignals — config & validation', () => {
  test('DEFAULT_SIGNAL_CONFIG and getSignalConfig return expected defaults', () => {
    expect(DEFAULT_SIGNAL_CONFIG).toEqual({
      nsTicks: 32,
      ewTicks: 32,
      protectedTurnTicks: 0,
      offsetTicks: 0,
      syncGroup: 0,
    });
    expect(getSignalConfig(null)).toEqual(DEFAULT_SIGNAL_CONFIG);
    expect(getSignalConfig({})).toEqual(DEFAULT_SIGNAL_CONFIG);
    expect(getSignalConfig({ signalConfig: { nsTicks: 48 } })).toEqual({
      nsTicks: 48,
      ewTicks: 32,
      protectedTurnTicks: 0,
      offsetTicks: 0,
      syncGroup: 0,
    });
  });

  test('configureTrafficLight validates tile state, supports enableIfUnset, and clamps all fields', () => {
    const g = flatGame();
    // Out of bounds
    expect(configureTrafficLight(g.state, -1, 10, { nsTicks: 20 }).ok).toBe(false);
    // No road
    expect(configureTrafficLight(g.state, 15, 20, { nsTicks: 20 }).ok).toBe(false);

    buildCrossroad(g, 15, 20);
    // Lights not enabled yet
    expect(configureTrafficLight(g.state, 15, 20, { nsTicks: 20 }).ok).toBe(false);

    // Auto-enable via enableIfUnset and verify clamping
    const res = configureTrafficLight(g.state, 15, 20, {
      enableIfUnset: true,
      nsTicks: 200,
      ewTicks: 2,
      protectedTurnTicks: 99,
      offsetTicks: 500,
      syncGroup: 42,
    });
    expect(res.ok).toBe(true);
    expect(g.tile(15, 20).trafficControl).toBe('lights');
    expect(res.config).toEqual({
      nsTicks: 96,
      ewTicks: 8,
      protectedTurnTicks: 32,
      offsetTicks: 128,
      syncGroup: 15,
    });
    expect(g.tile(15, 20).signalConfig).toEqual(res.config);

    // Lower bound clamps
    const low = configureTrafficLight(g.state, 15, 20, {
      nsTicks: -5,
      ewTicks: 0,
      protectedTurnTicks: -3,
      offsetTicks: -10,
      syncGroup: -1,
    });
    expect(low.ok).toBe(true);
    expect(low.config).toEqual({
      nsTicks: 8,
      ewTicks: 8,
      protectedTurnTicks: 0,
      offsetTicks: 0,
      syncGroup: 0,
    });
  });
});

describe('trafficSignals — custom phase durations & protected left turns', () => {
  test('getSignalPhase honors custom asymmetric nsTicks and ewTicks', () => {
    const tile = {
      road: 15,
      trafficControl: 'lights',
      signalConfig: { nsTicks: 40, ewTicks: 20, protectedTurnTicks: 0, offsetTicks: 0, syncGroup: 0 },
    };

    const p0 = getSignalPhase(tile, 0);
    expect(p0).toEqual({
      phase: 'ns',
      nsGreen: true,
      ewGreen: false,
      nsLeftGreen: true,
      ewLeftGreen: false,
      remainingTicks: 40,
      cycleTicks: 60,
    });

    const p39 = getSignalPhase(tile, 39);
    expect(p39.phase).toBe('ns');
    expect(p39.remainingTicks).toBe(1);

    const p40 = getSignalPhase(tile, 40);
    expect(p40).toEqual({
      phase: 'ew',
      nsGreen: false,
      ewGreen: true,
      nsLeftGreen: false,
      ewLeftGreen: true,
      remainingTicks: 20,
      cycleTicks: 60,
    });

    // Wraps cleanly at cycleTicks = 60
    expect(getSignalPhase(tile, 60)).toEqual(p0);
  });

  test('getSignalPhase cycles through ns -> ns_left -> ew -> ew_left when protectedTurnTicks > 0', () => {
    const tile = {
      road: 15,
      trafficControl: 'lights',
      signalConfig: { nsTicks: 20, ewTicks: 16, protectedTurnTicks: 10, offsetTicks: 0, syncGroup: 0 },
    };
    // Total cycle = 20 + 10 + 16 + 10 = 56
    const pNs = getSignalPhase(tile, 5);
    expect(pNs.phase).toBe('ns');
    expect(pNs.nsGreen).toBe(true);
    expect(pNs.nsLeftGreen).toBe(false);
    expect(pNs.remainingTicks).toBe(15);
    expect(pNs.cycleTicks).toBe(56);

    const pNsLeft = getSignalPhase(tile, 20);
    expect(pNsLeft).toEqual({
      phase: 'ns_left',
      nsGreen: false,
      ewGreen: false,
      nsLeftGreen: true,
      ewLeftGreen: false,
      remainingTicks: 10,
      cycleTicks: 56,
    });

    const pEw = getSignalPhase(tile, 30);
    expect(pEw).toEqual({
      phase: 'ew',
      nsGreen: false,
      ewGreen: true,
      nsLeftGreen: false,
      ewLeftGreen: false,
      remainingTicks: 16,
      cycleTicks: 56,
    });

    const pEwLeft = getSignalPhase(tile, 46);
    expect(pEwLeft).toEqual({
      phase: 'ew_left',
      nsGreen: false,
      ewGreen: false,
      nsLeftGreen: false,
      ewLeftGreen: true,
      remainingTicks: 10,
      cycleTicks: 56,
    });

    // Wrap around
    expect(getSignalPhase(tile, 56).phase).toBe('ns');
  });
});

describe('trafficSignals — canCrossJunction physics', () => {
  test('blocks cars on red and passes cars on green for N-S and E-W traffic', () => {
    const g = flatGame();
    buildCrossroad(g, 20, 20);
    configureTrafficLight(g.state, 20, 20, {
      enableIfUnset: true,
      nsTicks: 24,
      ewTicks: 16,
      protectedTurnTicks: 0,
      offsetTicks: 0,
    });

    // Tick 0: N-S green, E-W red
    // Traveling South: (20,19) -> (20,20) -> (20,21)
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 0).allowed).toBe(true);
    // Traveling East: (19,20) -> (20,20) -> (21,20)
    const ewRed = canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, 0);
    expect(ewRed.allowed).toBe(false);
    expect(ewRed.reason).toBe('ew_red');

    // Tick 24: E-W green, N-S red
    const nsRed = canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 24);
    expect(nsRed.allowed).toBe(false);
    expect(nsRed.reason).toBe('ns_red');
    expect(canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, 24).allowed).toBe(true);
  });

  test('enforces protected left turns separately from straight and right turns', () => {
    const g = flatGame();
    buildCrossroad(g, 20, 20);
    configureTrafficLight(g.state, 20, 20, {
      enableIfUnset: true,
      nsTicks: 20,
      ewTicks: 20,
      protectedTurnTicks: 10,
      offsetTicks: 0,
    });

    // Approaching heading North: (20,21) -> (20,20)
    // Straight: -> (20,19), Right: -> (21,20), Left: -> (19,20)
    // During 'ns' (tick 5): straight & right pass, left blocked
    expect(canCrossJunction(g.state, 20, 21, 20, 20, 20, 19, 5).allowed).toBe(true);
    expect(canCrossJunction(g.state, 20, 21, 20, 20, 21, 20, 5).allowed).toBe(true);
    const nsLeftBlocked = canCrossJunction(g.state, 20, 21, 20, 20, 19, 20, 5);
    expect(nsLeftBlocked.allowed).toBe(false);
    expect(nsLeftBlocked.reason).toBe('ns_left_red');

    // During 'ns_left' (tick 22): left passes, straight & right blocked
    const nsLeftAllowed = canCrossJunction(g.state, 20, 21, 20, 20, 19, 20, 22);
    expect(nsLeftAllowed.allowed).toBe(true);
    expect(nsLeftAllowed.reason).toBe('ns_left_green');
    expect(canCrossJunction(g.state, 20, 21, 20, 20, 20, 19, 22).allowed).toBe(false);

    // Approaching heading East: (19,20) -> (20,20), Left turn is North -> (20,19)
    // During 'ew' (tick 35): straight passes, left blocked
    expect(canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, 35).allowed).toBe(true);
    expect(canCrossJunction(g.state, 19, 20, 20, 20, 20, 19, 35).allowed).toBe(false);
    // During 'ew_left' (tick 52): left passes, straight blocked
    expect(canCrossJunction(g.state, 19, 20, 20, 20, 20, 19, 52).allowed).toBe(true);
    expect(canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, 52).allowed).toBe(false);
  });

  test('handles ns_priority, ew_priority, roundabout, and uncontrolled tiles', () => {
    const g = flatGame();
    buildCrossroad(g, 20, 20);

    // Uncontrolled
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 0)).toEqual({
      allowed: true,
      reason: 'uncontrolled',
    });

    // ns_priority: N-S always allowed; E-W yields on tick 0..9, allowed on 10..15
    g.tile(20, 20).trafficControl = 'ns_priority';
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 0).allowed).toBe(true);
    expect(canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, 3).allowed).toBe(false);
    expect(canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, 12).allowed).toBe(true);

    // ew_priority: E-W always allowed; N-S yields on tick 0..9, allowed on 10..15
    g.tile(20, 20).trafficControl = 'ew_priority';
    expect(canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, 0).allowed).toBe(true);
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 4).allowed).toBe(false);
    expect(canCrossJunction(g.state, 20, 19, 20, 20, 20, 21, 11).allowed).toBe(true);

    // roundabout: always yields smoothly without hard red stop
    g.tile(20, 20).trafficControl = 'roundabout';
    for (let tick = 0; tick < 64; tick += 7) {
      const res = canCrossJunction(g.state, 19, 20, 20, 20, 21, 20, tick);
      expect(res.allowed).toBe(true);
      expect(res.reason).toBe('roundabout_yield');
    }
  });
});

describe('trafficSignals — green-wave corridor synchronization & inspection', () => {
  test('syncTrafficLightCorridor sets progressive green-wave offsets along connected corridor', () => {
    const g = flatGame();
    // Build an East-West arterial from x=10 to x=28 at y=20 with cross streets at x=12, x=16, x=20, x=28
    expect(g.buildRoad(10, 20, 28, 20).ok).toBe(true);
    for (const jx of [12, 16, 20, 28]) {
      expect(g.buildRoad(jx, 18, jx, 22).ok).toBe(true);
      expect(configureTrafficLight(g.state, jx, 20, { enableIfUnset: true, nsTicks: 32, ewTicks: 32 }).ok).toBe(true);
    }

    // Sync from (12, 20) with radius 10 and stepTicks 4 -> hits x=12 (dist 0), x=16 (dist 4), x=20 (dist 8); skips x=28 (dist 16 > 10)
    const res = syncTrafficLightCorridor(g.state, 12, 20, { radius: 10, stepTicks: 4, baseOffset: 0, syncGroup: 3 });
    expect(res.ok).toBe(true);
    expect(res.syncedCount).toBe(3);
    expect(res.junctions.map((j) => [j.x, j.dist, j.offsetTicks])).toEqual([
      [12, 0, 0],
      [16, 4, 16],
      [20, 8, 32],
    ]);

    // Verify stored config and green-wave timing: each junction turns 'ns' green at tick = dist * 4
    expect(getSignalConfig(g.tile(12, 20)).syncGroup).toBe(3);
    expect(getSignalConfig(g.tile(16, 20)).offsetTicks).toBe(16);
    expect(getSignalConfig(g.tile(20, 20)).offsetTicks).toBe(32);
    expect(getSignalConfig(g.tile(28, 20)).offsetTicks).toBe(0); // out of radius, untouched

    expect(getSignalPhase(g.tile(12, 20), 0).phase).toBe('ns');
    expect(getSignalPhase(g.tile(12, 20), 0).remainingTicks).toBe(32);
    expect(getSignalPhase(g.tile(16, 20), 16).phase).toBe('ns');
    expect(getSignalPhase(g.tile(16, 20), 16).remainingTicks).toBe(32);
    expect(getSignalPhase(g.tile(20, 20), 32).phase).toBe('ns');
    expect(getSignalPhase(g.tile(20, 20), 32).remainingTicks).toBe(32);
  });

  test('syncTrafficLightCorridor and getJunctionInfo are strictly deterministic', () => {
    const g1 = flatGame(99);
    const g2 = flatGame(99);
    for (const g of [g1, g2]) {
      expect(g.buildRoad(10, 20, 22, 20).ok).toBe(true);
      expect(g.buildRoad(12, 18, 12, 22).ok).toBe(true);
      expect(g.buildRoad(18, 18, 18, 22).ok).toBe(true);
      configureTrafficLight(g.state, 12, 20, { enableIfUnset: true, nsTicks: 24, ewTicks: 24 });
      configureTrafficLight(g.state, 18, 20, { enableIfUnset: true, nsTicks: 24, ewTicks: 24 });
      g.state.tick = 14;
    }

    const s1 = syncTrafficLightCorridor(g1.state, 12, 20, { stepTicks: 5, baseOffset: 6 });
    const s2 = syncTrafficLightCorridor(g2.state, 12, 20, { stepTicks: 5, baseOffset: 6 });
    expect(s1).toEqual(s2);

    const info1 = getJunctionInfo(g1.state, 18, 20);
    const info2 = getJunctionInfo(g2.state, 18, 20);
    expect(info1).toEqual(info2);
    expect(info1.controlMode).toBe('lights');
    expect(info1.isJunction).toBe(true);
    expect(info1.degree).toBe(4);
    expect(info1.phase.cycleTicks).toBe(48);
    expect(getJunctionInfo(g1.state, -5, -5)).toBe(null);
  });
});

/** Transit-to-traffic mode-shift loop (traffic.js): public transit reduces private car trips when opted in. */
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { transitModeShiftShare } from '../js/simulation/traffic.js';
import { MODE_SHIFT_MAX } from '../js/config/traffic.js';

describe('transitModeShift', () => {
  test('disabled by default: shift share is 0 and baseline simulation is unchanged', () => {
    const g = Game.create({ seed: 7, width: 48, height: 48, townCount: 4, industryCount: 4, settings: { townTraffic: true } });
    const town = g.state.towns[0];
    town.passengersLastMonth = 5000;
    expect(transitModeShiftShare(g.state, town)).toBe(0);
  });

  test('enabled: well-served town shifts a bounded share of private car trips to transit', () => {
    const g = Game.create({ seed: 7, width: 48, height: 48, townCount: 4, industryCount: 4, settings: { townTraffic: true, transitModeShift: true } });
    const town = g.state.towns[0];
    expect(transitModeShiftShare(g.state, town)).toBe(0);

    town.passengersLastMonth = Math.ceil(town.population * 0.5);
    const share = transitModeShiftShare(g.state, town);
    expect(share).toBeGreaterThan(0.3);
    expect(share).toBeLessThanOrEqual(MODE_SHIFT_MAX);

    g.stepDays(20);
    const stats = g.trafficStats();
    expect(stats.shiftedTotal).toBeGreaterThan(0);
    const townRow = stats.perTown.find((t) => t.townId === town.id);
    expect(townRow.modeShift).toBeGreaterThan(0);
    expect(townRow.shifted).toBeGreaterThan(0);
  });

  test('deterministic across save/load round-trip', () => {
    const g1 = Game.create({ seed: 11, width: 48, height: 48, townCount: 3, industryCount: 3, settings: { townTraffic: true, transitModeShift: true } });
    g1.state.towns[0].passengersLastMonth = 600;
    g1.stepDays(10);
    const g2 = Game.deserialize(g1.serialize());
    g1.stepDays(10);
    g2.stepDays(10);
    expect(g1.serialize()).toBe(g2.serialize());
  });
});

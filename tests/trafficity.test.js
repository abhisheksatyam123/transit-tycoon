/** Trafficity-inspired traffic engineering tests: highways, 3x3 roundabouts, 5x5 interchanges, traffic lights. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { trafficLightAllows, TRAFFIC_LIGHT_CYCLE_TICKS } from '../js/simulation/trafficInfra.js';

describe('trafficity traffic engineering', () => {
  test('upgradeHighway upgrades existing roads to 4-lane highways (tile.highway=1)', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 10, 14, 10).ok).toBe(true);
    const up = g.upgradeHighway(10, 10, 14, 10);
    expect(up.ok).toBe(true);
    expect(up.upgraded).toBe(5);
    expect(Number.isFinite(g.state.company.money)).toBe(true);
    for (let x = 10; x <= 14; x++) expect(g.tile(x, 10).highway).toBe(1);
    // Re-upgrading same tiles reports nothing to upgrade
    expect(g.upgradeHighway(10, 10, 14, 10).ok).toBe(false);
  });

  test('buildRoundabout creates a 3x3 rotary ring, central island, and stitches to adjacent roads', () => {
    const g = flatGame();
    // Pre-existing north approach road at (20, 18)
    expect(g.buildRoad(20, 16, 20, 18).ok).toBe(true);
    const rb = g.buildRoundabout(20, 20);
    expect(rb.ok).toBe(true);
    expect(g.tile(20, 20).roundaboutIsland).toBe(1);
    expect(g.tile(20, 20).road).toBe(0);
    expect(g.tile(20, 19).roundabout).toBe(1);
    expect(g.tile(20, 19).highway).toBe(1);
    // Stitched to north approach (bit N=1 on (20,19), bit S=4 on (20,18))
    expect((g.tile(20, 19).road & 1) !== 0).toBe(true);
    expect((g.tile(20, 18).road & 4) !== 0).toBe(true);
  });

  test('buildInterchange creates a 5x5 highway diamond interchange with signalized center', () => {
    const g = flatGame();
    const ic = g.buildInterchange(25, 25);
    expect(ic.ok).toBe(true);
    expect(g.tile(25, 25).highway).toBe(1);
    expect(g.tile(25, 25).trafficControl).toBe('lights');
    // Slip ramp at (24,24) connects to (25,24) and (24,25)
    expect(g.tile(24, 24).highway).toBe(1);
    expect(g.tile(24, 24).road).toBeGreaterThan(0);
  });

  test('setIntersectionControl requires a 3+ way junction and trafficLightAllows alternates N/S and E/W phases', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20).ok).toBe(true);
    // Straight 2-way tile refused
    expect(g.setIntersectionControl(12, 20, 'lights').ok).toBe(false);
    // Cross road creates 4-way junction
    expect(g.buildRoad(12, 18, 12, 22).ok).toBe(true);
    expect(g.setIntersectionControl(12, 20, 'lights').ok).toBe(true);
    const t = g.tile(12, 20);
    expect(trafficLightAllows(t, 1, 0)).toBe(true);   // N/S green at tick 0
    expect(trafficLightAllows(t, 2, 0)).toBe(false);  // E/W red at tick 0
    expect(trafficLightAllows(t, 1, TRAFFIC_LIGHT_CYCLE_TICKS)).toBe(false);
    expect(trafficLightAllows(t, 2, TRAFFIC_LIGHT_CYCLE_TICKS)).toBe(true);
  });
});

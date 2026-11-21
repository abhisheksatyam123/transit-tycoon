/** Smart one-click auto-tunnel portal finder (cmdTrack.js planAutoTunnel). */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';

describe('planAutoTunnel', () => {
  test('finds the matching far-side exit portal across a hill and builds cleanly', () => {
    const g = flatGame();
    // Raise a 3-tile hill at x=21..23, y=16 (portals at x=20 and x=24 at height 1)
    for (let x = 20; x <= 24; x++) g.tile(x, 16).height = (x === 20 || x === 24) ? 1 : 4;

    const plan = g.planAutoTunnel(20, 16, 1, 0);
    expect(plan.ok).toBe(true);
    expect(plan.x0).toBe(20);
    expect(plan.y0).toBe(16);
    expect(plan.x1).toBe(24);
    expect(plan.y1).toBe(16);
    expect(plan.length).toBe(5);

    const built = g.buildTunnel(plan.x0, plan.y0, plan.x1, plan.y1);
    expect(built.ok).toBe(true);
    expect(g.tile(22, 16).tunnel).toBe(1);
  });

  test('returns clean error when there is no hill ahead', () => {
    const g = flatGame();
    const plan = g.planAutoTunnel(10, 10, 1, 0);
    expect(plan.ok).toBe(false);
  });
});

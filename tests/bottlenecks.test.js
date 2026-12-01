/** Bottleneck Lens overlay (renderer/layers/bottlenecks.js): station, vehicle, and road bottleneck detection. */
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { collectBottlenecks, toggleBottlenecks, OVERCROWDED_WAITING } from '../js/renderer/layers/bottlenecks.js';

describe('bottleneck lens', () => {
  test('flags overcrowded stations, low-rating stations, and troubled vehicles', () => {
    const g = Game.create({ seed: 2, width: 32, height: 32, townCount: 2, industryCount: 2 });
    const state = g.state;
    state.stations.push(
      { id: 901, name: 'Jam St', x: 5, y: 5, cargo: { PASS: [{ amount: OVERCROWDED_WAITING + 10 }] }, rating: { PASS: 70 } },
      { id: 902, name: 'Cold St', x: 8, y: 8, cargo: {}, rating: { COAL: 15 } },
    );
    state.vehicles.push(
      { id: 903, tx: 10, ty: 10, state: 'lost', profitLastYear: 100 },
      { id: 904, tx: 11, ty: 10, state: 'running', profitLastYear: -500 },
    );

    const b = collectBottlenecks(state);
    expect(b.stations.length).toBe(2);
    expect(b.vehicles.length).toBe(2);
  });

  test('toggleBottlenecks flips renderer.overlay.bottlenecks cleanly', () => {
    const renderer = { overlay: {} };
    expect(toggleBottlenecks(renderer)).toBe(true);
    expect(renderer.overlay.bottlenecks).toBe(true);
    expect(toggleBottlenecks(renderer)).toBe(false);
    expect(renderer.overlay.bottlenecks).toBe(false);
  });
});

import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { SCENARIOS, SCENARIO_IDS } from '../js/simulation/scenarios/index.js';

/** @param {Game} g */
function hash(g) {
  let h = 2166136261;
  for (const v of g.state.vehicles) for (const n of [v.id, v.tx, v.ty, v.orders.length]) h = Math.imul(h ^ (n | 0), 16777619) >>> 0;
  return h;
}

describe('stress scenarios', () => {
  test('presets are registered with a group', () => {
    for (const id of ['stress_s', 'stress_m', 'stress_l', 'stress_xl']) {
      expect(SCENARIO_IDS).toContain(id);
      expect(SCENARIOS.find((s) => s.id === id).group).toBe('Stress tests');
    }
  });

  const a = Game.create({ scenario: 'stress_s' });
  const b = Game.create({ scenario: 'stress_s' });

  test('builds deterministically', () => {
    expect(a.state.vehicles.length).toBeGreaterThan(900);
    expect(a.state.vehicles.length).toBe(b.state.vehicles.length);
    expect(hash(a)).toBe(hash(b));
    expect(a.state.scenario).toBe('stress_s');
  });

  test('every vehicle has orders and is running', () => {
    for (const v of a.state.vehicles) {
      expect(v.orders.length).toBeGreaterThan(0);
      expect(['depot', 'stopped']).not.toContain(v.state);
    }
    for (let i = 0; i < 20; i++) a.step();
    // vehicles waiting inside a depot for a free exit (departPending, OpenTTD) are in service too
    const inService = (v) => v.state === 'running' || v.state === 'loading' || (v.state === 'depot' && v.departPending);
    expect(a.state.vehicles.filter(inService).length).toBeGreaterThan(900);
  });

  test('serialize round trip keeps the scenario id', () => {
    const json = a.serialize();
    const c = Game.deserialize(json);
    expect(c.state.scenario).toBe('stress_s');
    expect(c.state.vehicles.length).toBe(a.state.vehicles.length);
    c.step();
  });

  test('removed city ids are still rejected', () => {
    expect(() => Game.create({ scenario: 'moscow' })).toThrow();
    const st = JSON.parse(a.serialize());
    st.scenario = 'moscow';
    expect(() => Game.deserialize(JSON.stringify(st))).toThrow();
  });
});

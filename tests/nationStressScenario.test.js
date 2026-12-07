/**
 * Stress test for the combined Republic / Nation + Multi-Modal Transit scenario (`stress_nation`):
 * - Verifies scenario registration in SCENARIOS / SCENARIO_IDS
 * - Verifies deterministic world generation (vehicles, twin parallel rail, deposits, Nation buildings & sites)
 * - Stress-steps the simulation across multiple full game days and asserts finite state, movement,
 *   research progression, construction progression, and zero errors
 * - Verifies save/load (serialize -> deserialize) round-trip integrity and continued stepping
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { SCENARIOS, SCENARIO_IDS } from '../js/simulation/scenarios/index.js';
import { TICKS_PER_DAY } from '../js/simulation/constants.js';

function stateHash(g) {
  let h = 2166136261;
  for (const v of g.state.vehicles) {
    for (const n of [v.id, v.tx, v.ty, v.orders.length]) {
      h = Math.imul(h ^ (n | 0), 16777619) >>> 0;
    }
  }
  for (const b of g.state.nationBuildings || []) {
    for (const n of [b.x, b.y]) {
      h = Math.imul(h ^ (n | 0), 16777619) >>> 0;
    }
  }
  return h;
}

describe('stress_nation scenario (Republic + Multi-Modal Stress Test)', () => {
  test('is registered in SCENARIOS and SCENARIO_IDS under Stress tests', () => {
    expect(SCENARIO_IDS).toContain('stress_nation');
    const entry = SCENARIOS.find((s) => s.id === 'stress_nation');
    expect(entry).toBeDefined();
    expect(entry.group).toBe('Stress tests');
    expect(entry.stress?.nation).toBe(true);
    expect(entry.stress?.size).toBe(192);
  });

  const a = Game.create({ scenario: 'stress_nation' });
  const b = Game.create({ scenario: 'stress_nation' });

  test('builds deterministically with multi-modal fleet, twin rail, deposits, and Nation infrastructure', () => {
    expect(a.state.scenario).toBe('stress_nation');
    expect(a.state.map.width).toBe(192);
    expect(a.state.map.height).toBe(192);

    // Deterministic world construction across two independent runs
    expect(a.state.vehicles.length).toBeGreaterThanOrEqual(1000);
    expect(a.state.vehicles.length).toBe(b.state.vehicles.length);
    expect(a.state.nationBuildings.length).toBe(b.state.nationBuildings.length);
    expect(a.state.nationConstructionSites.length).toBe(b.state.nationConstructionSites.length);
    expect(stateHash(a)).toBe(stateHash(b));

    // Multi-modal fleet coverage (road, rail, water, air)
    const stats = a.stressStats;
    expect(stats.buses + stats.mailTrucks + stats.freightTrucks).toBeGreaterThan(500);
    expect(stats.railPassTrains + stats.railFreightTrains).toBeGreaterThan(20);
    expect(stats.ships).toBeGreaterThan(0);
    expect(stats.aircraft).toBeGreaterThan(0);

    // Twin parallel rail corridors + opposite signals
    expect(stats.twinRailCorridors).toBeGreaterThan(0);
    expect(stats.twinRailSignals).toBeGreaterThan(0);

    // Nation Mode, geological deposits, buildings, sites, and active research
    expect(a.state.nation?.enabled).toBe(true);
    expect(a.state.nation.era).toBe('modern_industrial');
    expect(a.state.nation.activeTechId).toBe('computing_networks');
    expect(a.state.nationBuildings.length).toBeGreaterThanOrEqual(30);
    expect(a.state.nationConstructionSites.length).toBeGreaterThan(0);

    const depStats = a.getDepositStats();
    expect(depStats.timber.count).toBeGreaterThan(0);
    expect(depStats.coal.count).toBeGreaterThan(0);
    expect(depStats.iron.count).toBeGreaterThan(0);
    expect(depStats.oil.count).toBeGreaterThan(0);
  });

  test('sustains 3 full days (288 ticks) of multi-modal + Republic simulation with finite state and progress', () => {
    const rpBefore = a.state.nation.totalRp;
    const samplePosBefore = new Map(a.state.vehicles.slice(0, 80).map((v) => [v.id, `${v.tx},${v.ty},${v.progress}`]));

    const t0 = performance.now();
    const totalTicks = TICKS_PER_DAY * 3;
    for (let i = 0; i < totalTicks; i++) {
      a.step();
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(15000);

    // Vehicles remain active and have valid finite coordinates
    let movedCount = 0;
    for (const v of a.state.vehicles) {
      expect(Number.isFinite(v.tx)).toBe(true);
      expect(Number.isFinite(v.ty)).toBe(true);
      expect(Number.isFinite(v.speed)).toBe(true);
      expect(v.orders.length).toBeGreaterThan(0);
      if (samplePosBefore.has(v.id) && samplePosBefore.get(v.id) !== `${v.tx},${v.ty},${v.progress}`) {
        movedCount++;
      }
    }
    expect(movedCount).toBeGreaterThan(20);

    const inService = (v) => v.state === 'running' || v.state === 'loading' || (v.state === 'depot' && v.departPending);
    expect(a.state.vehicles.filter(inService).length).toBeGreaterThanOrEqual(1000);

    // Nation research RP and construction sites progressed
    expect(a.state.nation.totalRp).toBeGreaterThan(rpBefore);
    const anyProgressed = a.state.nationConstructionSites.some((s) => s.progress > 0) ||
      a.state.nationBuildings.length > b.state.nationBuildings.length;
    expect(anyProgressed).toBe(true);

    // Stockpile and company finances remain finite
    expect(Number.isFinite(a.state.company.money)).toBe(true);
    for (const qty of Object.values(a.state.nationStockpile)) {
      expect(Number.isFinite(qty)).toBe(true);
      expect(qty).toBeGreaterThanOrEqual(0);
    }
  });

  test('survives serialize / deserialize round-trip and continues stepping cleanly', () => {
    const json = a.serialize();
    const restored = Game.deserialize(json);

    expect(restored.state.scenario).toBe('stress_nation');
    expect(restored.state.vehicles.length).toBe(a.state.vehicles.length);
    expect(restored.state.nation.enabled).toBe(true);
    expect(restored.state.nation.era).toBe(a.state.nation.era);
    expect(restored.state.nationBuildings.length).toBe(a.state.nationBuildings.length);
    expect(restored.state.nationConstructionSites.length).toBe(a.state.nationConstructionSites.length);

    for (let i = 0; i < 30; i++) {
      restored.step();
      a.step();
    }
    expect(stateHash(restored)).toBe(stateHash(a));
  });
});

/**
 * Round 23 Track C: Tokyo Bay Metropolis Showcase Modern Scenario Tests.
 *
 * Verifies:
 *  - Clean deterministic build with 0 failed track tiles, 128x128 terrain (bay water + urban plain + western hills)
 *  - >= 2 running passenger trains on the Yamanote loop + >= 1 running coastal freight train
 *  - 0 lost vehicles after stepping 120 ticks
 *  - `getFreightBridgeStats(state).bridgedStations > 0`
 *  - `getTrafficPurposeSummary(state).uselessCount === 0`
 *  - Modern settings (`rushHourTraffic`, `trafficEnvironment`, `contracts`, `cityEvents`) & 5 Tokyo campaign goals
 *  - Determinism across two independent runs
 *  - Full `Game.serialize()` -> `Game.deserialize()` round-trip + post-reload stepping
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { TOKYO_SCENARIO_META, TOKYO_CAMPAIGN_GOALS, buildTokyoScenario } from '../js/simulation/scenarios/tokyo.js';
import { getFreightBridgeStats } from '../js/simulation/supplyFreightBridge.js';
import { getTrafficPurposeSummary } from '../js/simulation/purposefulTraffic.js';

function createTokyoGame(seed = 1995) {
  const game = Game.create({
    seed,
    width: TOKYO_SCENARIO_META.width,
    height: TOKYO_SCENARIO_META.height,
    startYear: TOKYO_SCENARIO_META.startYear,
  });
  const result = buildTokyoScenario(game);
  return { game, result };
}

describe('Round 23 Track C — Tokyo Bay Metropolis Scenario', () => {
  test('exports valid TOKYO_SCENARIO_META and 5 Tokyo campaign goals', () => {
    expect(TOKYO_SCENARIO_META.id).toBe('tokyo');
    expect(TOKYO_SCENARIO_META.name).toBe('Tokyo Bay Metropolis');
    expect(TOKYO_SCENARIO_META.startYear).toBe(1995);
    expect(TOKYO_SCENARIO_META.width).toBe(128);
    expect(TOKYO_SCENARIO_META.height).toBe(128);
    expect(typeof TOKYO_SCENARIO_META.description).toBe('string');
    expect(TOKYO_SCENARIO_META.description.length).toBeGreaterThan(20);

    expect(TOKYO_CAMPAIGN_GOALS.length).toBe(5);
    for (const g of TOKYO_CAMPAIGN_GOALS) {
      expect(typeof g.id).toBe('string');
      expect(typeof g.title).toBe('string');
      expect(typeof g.desc).toBe('string');
      expect(typeof g.reward).toBe('number');
      expect(typeof g.progress).toBe('function');
      const p = g.progress({ state: {}, stats: {} });
      expect(typeof p.v).toBe('number');
      expect(typeof p.t).toBe('number');
    }
  });

  test('builds cleanly with 0 failed track tiles, terrain variety, wards, traffic controls, zones, and active trains', () => {
    const { game, result } = createTokyoGame(1995);
    const { state } = game;

    expect(result.meta.failedTrackTiles).toBe(0);
    expect(result.meta.yamanoteStations.length).toBe(4);
    expect(result.meta.freightStations.length).toBe(2);
    expect(Array.isArray(result.log)).toBe(true);
    expect(result.log.length).toBeGreaterThan(0);

    // Terrain checks: 128x128 with eastern/SE Tokyo Bay water, flat urban plain, and western hills
    expect(state.map.width).toBe(128);
    expect(state.map.height).toBe(128);
    const waterTiles = state.map.tiles.filter((t) => t.terrain === 'water').length;
    const hillTiles = state.map.tiles.filter((t) => t.height >= 2).length;
    const flatUrbanTiles = state.map.tiles.filter((t) => t.terrain === 'grass' && t.height === 1).length;
    expect(waterTiles).toBeGreaterThan(1000);
    expect(hillTiles).toBeGreaterThan(500);
    expect(flatUrbanTiles).toBeGreaterThan(5000);

    // Wards, roundabouts, and signalized intersections
    expect(state.towns.length).toBeGreaterThanOrEqual(6);
    expect(state.towns.length).toBeLessThanOrEqual(8);
    expect(result.meta.roundabouts).toBe(2);
    expect(result.meta.signalizedIntersections).toBeGreaterThanOrEqual(4);

    // Industrial & civic cluster + starter R/C/I zones
    const placedIds = new Set(state.cityBuildings.map((b) => b.buildingId));
    for (const reqId of ['iron_mine', 'coal_mine', 'steel_mill', 'concrete_plant', 'car_factory', 'university', 'hospital', 'civic_park']) {
      expect(placedIds.has(reqId)).toBe(true);
    }
    expect(state.hasZones).toBe(true);

    // Active passenger (>= 2) and freight (>= 1) trains
    const trains = state.vehicles.filter((v) => v.kind === 'train');
    const paxTrains = trains.filter((v) => v.cargoId === 'PASS' || (Array.isArray(v.consist) && v.consist.some((c) => c.cargoId === 'PASS')));
    const freightTrains = trains.filter((v) => v.cargoId !== 'PASS' && (!Array.isArray(v.consist) || v.consist.some((c) => c.cargoId !== 'PASS')));
    expect(paxTrains.length).toBeGreaterThanOrEqual(2);
    expect(freightTrains.length).toBeGreaterThanOrEqual(1);
    for (const v of trains) {
      expect(v.orders.length).toBeGreaterThanOrEqual(2);
      expect(v.state).not.toBe('stopped');
      expect(v.state).not.toBe('lost');
    }

    // Modern settings & 5 Tokyo campaign goals
    expect(state.settings.rushHourTraffic).toBe(true);
    expect(state.settings.trafficEnvironment).toBe(true);
    expect(state.settings.contracts).toBe(true);
    expect(state.settings.cityEvents).toBe(true);
    expect(state.goals).toBeDefined();
    expect(Array.isArray(state.goals.items)).toBe(true);
    expect(state.goals.items.length).toBe(5);

    // Freight bridge active on day 1
    expect(getFreightBridgeStats(state).bridgedStations).toBeGreaterThan(0);
  });

  test('runs 120 ticks with 0 lost vehicles, active freight bridge, and 0 useless traffic trips', () => {
    const { game } = createTokyoGame(1995);
    const { state } = game;

    for (let t = 0; t < 120; t++) {
      game.step();
    }

    expect(state.tick).toBe(120);
    expect(state.vehicles.length).toBeGreaterThanOrEqual(3);
    expect(state.vehicles.filter((v) => v.lost).length).toBe(0);
    expect(state.vehicles.filter((v) => v.state === 'lost').length).toBe(0);
    expect(getFreightBridgeStats(state).bridgedStations).toBeGreaterThan(0);
    expect(getTrafficPurposeSummary(state).uselessCount).toBe(0);
  });

  test('is 100% deterministic across two independent runs', () => {
    const runA = createTokyoGame(1995);
    const runB = createTokyoGame(1995);

    for (let t = 0; t < 60; t++) {
      runA.game.step();
      runB.game.step();
    }

    expect(runA.result.meta).toEqual(runB.result.meta);
    expect(runA.game.state.tick).toBe(runB.game.state.tick);
    expect(runA.game.state.company.money).toBe(runB.game.state.company.money);
    expect(runA.game.state.stations.length).toBe(runB.game.state.stations.length);
    expect(runA.game.state.cityBuildings.length).toBe(runB.game.state.cityBuildings.length);
    expect(runA.game.state.vehicles.map((v) => ({ id: v.id, x: v.x, y: v.y, state: v.state }))).toEqual(
      runB.game.state.vehicles.map((v) => ({ id: v.id, x: v.x, y: v.y, state: v.state })),
    );
    expect(getFreightBridgeStats(runA.game.state)).toEqual(getFreightBridgeStats(runB.game.state));
    expect(getTrafficPurposeSummary(runA.game.state)).toEqual(getTrafficPurposeSummary(runB.game.state));
  });

  test('round-trips cleanly through Game.serialize() -> Game.deserialize() and continues stepping', () => {
    const { game } = createTokyoGame(1995);
    for (let t = 0; t < 40; t++) game.step();

    const serialized = game.serialize();
    const reloaded = Game.deserialize(serialized);

    expect(reloaded.state.scenario).toBe('tokyo');
    expect(reloaded.state.tick).toBe(game.state.tick);
    expect(reloaded.state.date).toEqual(game.state.date);
    expect(reloaded.state.towns.length).toBe(game.state.towns.length);
    expect(reloaded.state.stations.length).toBe(game.state.stations.length);
    expect(reloaded.state.vehicles.length).toBe(game.state.vehicles.length);
    expect(reloaded.state.goals.items.length).toBe(5);

    for (let t = 0; t < 40; t++) reloaded.step();

    expect(reloaded.state.tick).toBe(80);
    expect(reloaded.state.vehicles.filter((v) => v.lost || v.state === 'lost').length).toBe(0);
    expect(getFreightBridgeStats(reloaded.state).bridgedStations).toBeGreaterThan(0);
    expect(getTrafficPurposeSummary(reloaded.state).uselessCount).toBe(0);
  });
});

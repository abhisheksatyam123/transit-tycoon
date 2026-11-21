/**
 * Round 25 Track C: London Thames & Crossrail Showcase Modern Scenario Tests.
 *
 * Verifies:
 *  - Clean deterministic build with 0 failed track tiles, 128x128 Greater London terrain
 *    (wide east-west River Thames + north/south urban basins + Hampstead/Surrey hills)
 *  - 7 iconic London boroughs, 2 x 3x3 roundabouts, 6 signalized arterial intersections
 *  - >= 2 running passenger trains on the Crossrail Commuter Trunk
 *  - >= 1 running freight train on the Stratford–Thames Gateway freight shuttle
 *  - >= 1 running river passenger ferry (`ship_ferry`) between 2 Thames Clipper docks
 *  - 0 lost vehicles after stepping 120 ticks
 *  - `getFreightBridgeStats(state).bridgedStations > 0`
 *  - `getTrafficPurposeSummary(state).uselessCount === 0`
 *  - Modern settings (`rushHourTraffic`, `trafficEnvironment`, `contracts`, `cityEvents`) & 5 London campaign goals
 *  - Determinism across two independent runs
 *  - Full `Game.serialize()` -> `Game.deserialize()` round-trip + post-reload stepping
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { LONDON_SCENARIO_META, LONDON_CAMPAIGN_GOALS, buildLondonScenario } from '../js/simulation/scenarios/london.js';
import { getFreightBridgeStats } from '../js/simulation/supplyFreightBridge.js';
import { getTrafficPurposeSummary } from '../js/simulation/purposefulTraffic.js';

function createLondonGame(seed = 2000) {
  const game = Game.create({
    seed,
    width: LONDON_SCENARIO_META.width,
    height: LONDON_SCENARIO_META.height,
    startYear: LONDON_SCENARIO_META.startYear,
  });
  const result = buildLondonScenario(game);
  return { game, result };
}

describe('Round 25 Track C — London Thames & Crossrail Scenario', () => {
  test('exports valid LONDON_SCENARIO_META and 5 London campaign goals', () => {
    expect(LONDON_SCENARIO_META.id).toBe('london');
    expect(LONDON_SCENARIO_META.name).toBe('London Thames & Crossrail');
    expect(LONDON_SCENARIO_META.startYear).toBe(2000);
    expect(LONDON_SCENARIO_META.width).toBe(128);
    expect(LONDON_SCENARIO_META.height).toBe(128);
    expect(typeof LONDON_SCENARIO_META.description).toBe('string');
    expect(LONDON_SCENARIO_META.description.length).toBeGreaterThan(20);

    expect(LONDON_CAMPAIGN_GOALS.length).toBe(5);
    for (const g of LONDON_CAMPAIGN_GOALS) {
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

  test('builds cleanly with 0 failed track tiles, Thames terrain, 7 boroughs, traffic controls, river ferry, and active trains', () => {
    const { game, result } = createLondonGame(2000);
    const { state } = game;

    expect(result.meta.failedTrackTiles).toBe(0);
    expect(result.meta.crossrailStations.length).toBe(4);
    expect(result.meta.freightStations.length).toBe(2);
    expect(result.meta.riverDocks.length).toBe(2);
    expect(Array.isArray(result.log)).toBe(true);
    expect(result.log.length).toBeGreaterThan(0);

    // Terrain checks: 128x128 with wide east-west River Thames, flat north/south basins, and Hampstead/Surrey hills
    expect(state.map.width).toBe(128);
    expect(state.map.height).toBe(128);
    const waterTiles = state.map.tiles.filter((t) => t.terrain === 'water').length;
    const hillTiles = state.map.tiles.filter((t) => t.height >= 2).length;
    const flatUrbanTiles = state.map.tiles.filter((t) => t.terrain === 'grass' && t.height === 1).length;
    expect(waterTiles).toBeGreaterThan(1200);
    expect(hillTiles).toBeGreaterThan(1000);
    expect(flatUrbanTiles).toBeGreaterThan(8000);
    // Verify River Thames spans east-west across center-south and north/south fringes have hills
    expect(state.map.tiles[86 * 128 + 10].terrain).toBe('water');
    expect(state.map.tiles[86 * 128 + 64].terrain).toBe('water');
    expect(state.map.tiles[86 * 128 + 118].terrain).toBe('water');
    expect(state.map.tiles[2 * 128 + 64].height).toBeGreaterThanOrEqual(2);
    expect(state.map.tiles[125 * 128 + 64].height).toBeGreaterThanOrEqual(2);

    // 7 iconic boroughs, 2 x 3x3 roundabouts, 6 signalized intersections
    expect(state.towns.length).toBe(7);
    const boroughNames = state.towns.map((t) => t.name);
    for (const expectedName of [
      'Westminster',
      'City of London',
      'Canary Wharf',
      'Camden',
      'Greenwich',
      'Stratford',
      'Paddington',
    ]) {
      expect(boroughNames.includes(expectedName)).toBe(true);
    }
    expect(result.meta.roundabouts).toBe(2);
    expect(result.meta.signalizedIntersections).toBe(6);

    // Stratford–Thames Gateway industrial & civic cluster + starter R/C/I zones
    const placedIds = new Set(state.cityBuildings.map((b) => b.buildingId));
    for (const reqId of [
      'iron_mine',
      'coal_mine',
      'steel_mill',
      'concrete_plant',
      'car_factory',
      'electronics_fab',
      'university',
      'hospital',
      'civic_park',
    ]) {
      expect(placedIds.has(reqId)).toBe(true);
    }
    expect(state.hasZones).toBe(true);

    // Active passenger (>= 2) and freight (>= 1) trains + river ferry (>= 1)
    const trains = state.vehicles.filter((v) => v.kind === 'train');
    const paxTrains = trains.filter((v) => v.cargoId === 'PASS' || (Array.isArray(v.consist) && v.consist.some((c) => c.cargoId === 'PASS')));
    const freightTrains = trains.filter((v) => v.cargoId !== 'PASS' && (!Array.isArray(v.consist) || v.consist.some((c) => c.cargoId !== 'PASS')));
    const ferries = state.vehicles.filter((v) => v.kind === 'ship' && v.modelId === 'ship_ferry');

    expect(paxTrains.length).toBeGreaterThanOrEqual(2);
    expect(freightTrains.length).toBeGreaterThanOrEqual(1);
    expect(ferries.length).toBeGreaterThanOrEqual(1);

    for (const v of state.vehicles) {
      expect(v.orders.length).toBeGreaterThanOrEqual(2);
      expect(v.state).not.toBe('stopped');
      expect(v.state).not.toBe('lost');
    }

    // Modern settings & 5 London campaign goals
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
    const { game } = createLondonGame(2000);
    const { state } = game;

    for (let t = 0; t < 120; t++) {
      game.step();
    }

    expect(state.tick).toBe(120);
    expect(state.vehicles.length).toBeGreaterThanOrEqual(4);
    expect(state.vehicles.filter((v) => v.lost).length).toBe(0);
    expect(state.vehicles.filter((v) => v.state === 'lost').length).toBe(0);
    expect(getFreightBridgeStats(state).bridgedStations).toBeGreaterThan(0);
    expect(getTrafficPurposeSummary(state).uselessCount).toBe(0);
  });

  test('is 100% deterministic across two independent runs', () => {
    const runA = createLondonGame(2000);
    const runB = createLondonGame(2000);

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
    const { game } = createLondonGame(2000);
    for (let t = 0; t < 40; t++) game.step();

    const serialized = game.serialize();
    const reloaded = Game.deserialize(serialized);

    expect(reloaded.state.scenario).toBe('london');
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

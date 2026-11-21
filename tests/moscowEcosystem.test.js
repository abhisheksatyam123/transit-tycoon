/**
 * Package 3 (Round 16) + Track C (Round 19) tests:
 *  - Tight road-linked Moscow industrial corridors (`seedMoscowIndustrialCorridors`)
 *  - Starter R/C/I development zones (`seedMoscowStarterZones`)
 *  - Modern systems activation (`enableMoscowModernSystems`)
 *  - Live Moscow surface freight rail shuttle (`seedMoscowFreightRail` / `seedMoscowEcosystem`)
 */
import '../js/simulation/scenarios/moscowData.js';
import { test, expect, describe } from 'bun:test';
import {
  seedMoscowIndustrialCorridors,
  seedMoscowStarterZones,
  enableMoscowModernSystems,
  seedMoscowFreightRail,
  seedMoscowEcosystem,
  MAX_CORRIDOR_ROAD_DIST,
  MOSCOW_STARTER_TECH_ID,
} from '../js/simulation/scenarios/moscowEcosystem.js';
import { getFreightBridgeStats } from '../js/simulation/supplyFreightBridge.js';
import { getSetting } from '../js/simulation/settings.js';
import { getZoneSummary } from '../js/simulation/zoning.js';
import { tickResearch } from '../js/simulation/techTree.js';
import { Game } from '../js/simulation/game.js';
import { buildScenario } from '../js/simulation/scenarios/index.js';
import { miniMoscow } from './fixtures/miniMoscow.js';

/** Build a deterministic 160x160 Moscow-like road grid state for corridor, zone, and systems tests. */
function makeMoscowGridState(width = 160, height = 160) {
  const tiles = new Array(width * height);
  for (let i = 0; i < tiles.length; i++) {
    tiles[i] = { terrain: 'grass', height: 1, road: 0, rail: 0, building: null };
  }

  // Connected road grid every 8 tiles (bitmask 15 = N|E|S|W)
  for (let y = 4; y < height - 4; y++) {
    for (let x = 4; x < width - 4; x++) {
      if (x % 8 === 0 || y % 8 === 0) {
        tiles[y * width + x].road = 15;
      }
    }
  }

  return {
    seed: 42,
    tick: 0,
    date: { year: 1950, month: 1, day: 1 },
    map: { width, height, tiles },
    towns: [
      { id: 1, name: 'Kremlin / Tverskoy', x: 80, y: 80, population: 24000, houses: [] },
      { id: 2, name: 'Sokolniki', x: 105, y: 60, population: 12000, houses: [] },
    ],
    industries: [],
    cityBuildings: [],
    company: { id: 0, money: 4_000_000, ledger: { current: { income: 0, expenses: 0, byType: {} } } },
    settings: {},
    news: [],
  };
}

/** Build a full Game instance backed by a deterministic 160x160 Moscow-like road grid. */
function makeMoscowGridGame(width = 160, height = 160) {
  const game = Game.create({ seed: 42, width, height });
  const grid = makeMoscowGridState(width, height);
  game.state.map = grid.map;
  game.state.towns = grid.towns;
  game.state.industries = [];
  game.state.cityBuildings = [];
  game.state.stations = [];
  game.state.depots = [];
  game.state.vehicles = [];
  game.state.company.money = 4_000_000;
  return game;
}

describe('seedMoscowIndustrialCorridors', () => {
  test('places concrete_plant, steel/auto, aluminum/tech, and food/campus clusters cleanly', () => {
    const state = makeMoscowGridState();
    const kremlin = { x: 80, y: 80 };
    const log = [];

    const res = seedMoscowIndustrialCorridors(state, kremlin, log);

    expect(res.placed).toBe(16);
    expect(res.ids.length).toBe(16);

    // Steel & Auto Cluster (SE)
    expect(res.ids).toContain('iron_mine');
    expect(res.ids).toContain('coal_mine');
    expect(res.ids).toContain('steel_mill');
    expect(res.ids).toContain('concrete_plant');
    expect(res.ids).toContain('car_factory');

    // Aluminum & Tech Cluster (NW)
    expect(res.ids).toContain('bauxite_mine');
    expect(res.ids).toContain('aluminum_smelter');
    expect(res.ids).toContain('electronics_fab');

    // Food & Campus Cluster (SW)
    expect(res.ids).toContain('grain_farm');
    expect(res.ids).toContain('greenhouse_farm');
    expect(res.ids).toContain('food_plant');
    expect(res.ids).toContain('university');
    expect(res.ids).toContain('research_lab');
    expect(res.ids).toContain('hospital');
    expect(res.ids).toContain('civic_park');

    // Two coal mines (one in SE Steel & Auto, one in NW Aluminum & Tech)
    expect(res.ids.filter((id) => id === 'coal_mine').length).toBe(2);

    // All placed buildings are free and immediately completed (stage 3)
    expect(state.cityBuildings.length).toBe(16);
    expect(state.cityBuildings.every((b) => b.stage === 3 && b.cost === 0)).toBe(true);
    expect(state.company.money).toBe(4_000_000);
    expect(log.length).toBe(1);
  });

  test('keeps suppliers and consumers tightly clustered within <= 28 tiles per corridor', () => {
    const state = makeMoscowGridState();
    const kremlin = { x: 80, y: 80 };
    seedMoscowIndustrialCorridors(state, kremlin, []);

    const byId = (id) => state.cityBuildings.find((b) => b.buildingId === id);
    const dist = (a, b) => Math.hypot(a.originX - b.originX, a.originY - b.originY);

    // Steel & Auto cluster distances
    const iron = byId('iron_mine');
    const steel = byId('steel_mill');
    const concrete = byId('concrete_plant');
    const car = byId('car_factory');
    expect(dist(iron, steel)).toBeLessThanOrEqual(MAX_CORRIDOR_ROAD_DIST);
    expect(dist(steel, car)).toBeLessThanOrEqual(MAX_CORRIDOR_ROAD_DIST);
    expect(dist(iron, concrete)).toBeLessThanOrEqual(MAX_CORRIDOR_ROAD_DIST);

    // Aluminum & Tech cluster distances
    const bauxite = byId('bauxite_mine');
    const smelter = byId('aluminum_smelter');
    const fab = byId('electronics_fab');
    expect(dist(bauxite, smelter)).toBeLessThanOrEqual(MAX_CORRIDOR_ROAD_DIST);
    expect(dist(smelter, fab)).toBeLessThanOrEqual(MAX_CORRIDOR_ROAD_DIST);

    // Food & Campus cluster distances
    const grain = byId('grain_farm');
    const greenhouse = byId('greenhouse_farm');
    const food = byId('food_plant');
    const uni = byId('university');
    const lab = byId('research_lab');
    expect(dist(grain, food)).toBeLessThanOrEqual(MAX_CORRIDOR_ROAD_DIST);
    expect(dist(greenhouse, food)).toBeLessThanOrEqual(MAX_CORRIDOR_ROAD_DIST);
    expect(dist(uni, lab)).toBeLessThanOrEqual(MAX_CORRIDOR_ROAD_DIST);
  });

  test('is 100% deterministic across repeated runs and handles null state safely', () => {
    const stateA = makeMoscowGridState();
    const stateB = makeMoscowGridState();
    const kremlin = { x: 80, y: 80 };

    const resA = seedMoscowIndustrialCorridors(stateA, kremlin, []);
    const resB = seedMoscowIndustrialCorridors(stateB, kremlin, []);

    expect(resA).toEqual(resB);
    expect(stateA.cityBuildings.map((b) => [b.buildingId, b.originX, b.originY]))
      .toEqual(stateB.cityBuildings.map((b) => [b.buildingId, b.originX, b.originY]));

    expect(seedMoscowIndustrialCorridors(null, null, [])).toEqual({ placed: 0, ids: [] });
  });
});

describe('seedMoscowStarterZones', () => {
  test('paints starter R, C, and I zones and sets state.hasZones = true', () => {
    const state = makeMoscowGridState();
    const kremlin = { x: 80, y: 80 };
    const log = [];

    const res = seedMoscowStarterZones(state, kremlin, log);
    const summary = getZoneSummary(state);

    expect(res.zonedTiles).toBeGreaterThan(0);
    expect(state.hasZones).toBe(true);
    expect(summary.R).toBeGreaterThan(0);
    expect(summary.C).toBeGreaterThan(0);
    expect(summary.I).toBeGreaterThan(0);
    expect(summary.R + summary.C + summary.I).toBe(res.zonedTiles);
    expect(log.length).toBe(1);
    expect(log[0]).toContain('zoning:');
  });

  test('is deterministic and handles missing map safely', () => {
    const stateA = makeMoscowGridState();
    const stateB = makeMoscowGridState();
    const resA = seedMoscowStarterZones(stateA, { x: 80, y: 80 }, []);
    const resB = seedMoscowStarterZones(stateB, { x: 80, y: 80 }, []);
    expect(resA).toEqual(resB);

    expect(seedMoscowStarterZones(null, null, [])).toEqual({ zonedTiles: 0 });
  });
});

describe('enableMoscowModernSystems', () => {
  test('enables contracts, rushHourTraffic, trafficEnvironment and selects industrial_metallurgy', () => {
    const state = makeMoscowGridState();
    const log = [];

    const res = enableMoscowModernSystems(state, log);

    expect(res).toEqual({
      activeTechId: MOSCOW_STARTER_TECH_ID,
      contractsEnabled: true,
      rushHourEnabled: true,
    });
    expect(res.activeTechId).toBe('industrial_metallurgy');
    expect(state.research?.activeTechId).toBe('industrial_metallurgy');
    expect(getSetting(state, 'contracts')).toBe(true);
    expect(getSetting(state, 'rushHourTraffic')).toBe(true);
    expect(getSetting(state, 'trafficEnvironment')).toBe(true);
    expect(log.length).toBe(1);
    expect(log[0]).toContain('industrial_metallurgy');

    // Verify daily research ticks accumulate RP toward the selected Tier 1 tech
    seedMoscowIndustrialCorridors(state, { x: 80, y: 80 }, []);
    state.tick = 24;
    const researchTick = tickResearch(state);
    expect(researchTick.ticked).toBe(true);
    expect(researchTick.dailyRp).toBeGreaterThan(10);
  });

  test('handles null state safely without throwing', () => {
    expect(enableMoscowModernSystems(null, [])).toEqual({
      activeTechId: null,
      contractsEnabled: false,
      rushHourEnabled: false,
    });
  });
});

describe('seedMoscowFreightRail & seedMoscowEcosystem', () => {
  test('builds a 100%-connected surface freight shuttle with bridged cargo and 0 lost vehicles', () => {
    const game = makeMoscowGridGame();
    const kremlin = { x: 80, y: 80 };
    const log = [];

    const eco = seedMoscowEcosystem(game, kremlin, log);
    const rail = eco.freightRail;

    expect(rail.ok).toBe(true);
    expect(rail.stations.length).toBe(2);
    expect(rail.depotId).not.toBeNull();
    expect(rail.vehicleId).not.toBeNull();
    expect(rail.trackTiles).toBeGreaterThanOrEqual(2);
    expect(rail.failedTrackTiles).toBe(0);

    // Day-1 freight bridge immediately links industrial cluster to rail stations
    const bridgeStats = getFreightBridgeStats(game.state);
    expect(bridgeStats.bridgedStations).toBeGreaterThan(0);
    expect(bridgeStats.totalLoadedToRail).toBeGreaterThan(0);

    // Verify active freight train has steel/iron/goods consist, 2 station orders, and moves without getting lost
    const train = game.state.vehicles.find((v) => v.id === rail.vehicleId);
    expect(train).toBeDefined();
    expect(train.kind).toBe('train');
    expect(train.orders.length).toBe(2);
    expect(train.state).not.toBe('stopped');
    expect(train.state).not.toBe('lost');
    const cargos = (train.consist || []).map((w) => w.cargoId);
    expect(cargos).toContain('STEL');
    expect(cargos).toContain('IORE');
    expect(cargos).toContain('GOOD');

    for (let i = 0; i < 60; i++) game.step();
    const lostVehicles = game.state.vehicles.filter((v) => v.state === 'lost');
    expect(lostVehicles.length).toBe(0);
  });

  test('is 100% deterministic across repeated runs and handles null game safely', () => {
    const gameA = makeMoscowGridGame();
    const gameB = makeMoscowGridGame();

    const ecoA = seedMoscowEcosystem(gameA, { x: 80, y: 80 }, []);
    const ecoB = seedMoscowEcosystem(gameB, { x: 80, y: 80 }, []);

    expect(ecoA.freightRail).toEqual(ecoB.freightRail);
    expect(seedMoscowFreightRail(null, []).ok).toBe(false);
  });
});

describe('miniMoscow integration', () => {
  test('runs corridors, starter zones, freight rail shuttle, and modern systems cleanly on miniMoscow fixture', () => {
    const game = Game.create({ seed: 7, width: 40, height: 40 });
    buildScenario('moscow', game, miniMoscow());
    const { state } = game;

    expect(state.cityBuildings.length).toBeGreaterThan(0);
    expect(state.hasZones).toBe(true);
    expect(getZoneSummary(state).R + getZoneSummary(state).C + getZoneSummary(state).I).toBeGreaterThan(0);
    expect(state.research?.activeTechId).toBe('industrial_metallurgy');
    expect(getSetting(state, 'contracts')).toBe(true);
    expect(getSetting(state, 'rushHourTraffic')).toBe(true);
    expect(getSetting(state, 'trafficEnvironment')).toBe(true);

    // Verify Moscow freight rail shuttle was built and bridged on day 1 with 0 lost vehicles
    const rail = state.scenarioMeta?.freightRail;
    expect(rail).toBeDefined();
    expect(rail.ok).toBe(true);
    expect(rail.stations.length).toBe(2);
    expect(rail.failedTrackTiles).toBe(0);
    expect(getFreightBridgeStats(state).bridgedStations).toBeGreaterThan(0);

    for (let i = 0; i < 40; i++) game.step();
    const lostVehicles = state.vehicles.filter((v) => v.state === 'lost');
    expect(lostVehicles.length).toBe(0);
  });
});

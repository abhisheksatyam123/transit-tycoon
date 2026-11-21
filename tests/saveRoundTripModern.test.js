/**
 * Track 1 (Round 20): Full Save/Load Round-Trip Audit & Hardening for all modern systems.
 * Verifies classic and packed (scenario) serialize/deserialize fidelity and post-reload stepping for:
 *  - cityBuildings (multi-tile footprints, stage, rot, progress)
 *  - supplyChain (stockpile, totalProduced, shortages)
 *  - supplyFreight (bridgedStations, totalLoadedToRail, totalDeliveredFromRail)
 *  - research (points, activeTechId, unlocked)
 *  - trafficSignals, laneControl (roadLanes, turnRules), and zoning (tile.zone, hasZones)
 *  - purposefulTraffic (cars with purpose, cargoId, cargoQty, origin, dest; purposeStats; cars-col-v2 packing)
 *  - scenarioMeta (freightRail, roundabouts, riverFerries / river, focus, landmarks)
 *  - Moscow scenario round-trip (miniMoscow + full Moscow) with post-reload stepping and zero lost vehicles
 */
import '../js/simulation/scenarios/moscowData.js';
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { serializeState, serializeStateAsync, parseState } from '../js/simulation/save.js';
import { setSetting } from '../js/simulation/settings.js';
import { TURN_LEFT, TURN_STRAIGHT } from '../js/simulation/laneControl.js';
import { onStationSupplyDelivery, syncSupplyStations } from '../js/simulation/supplyFreightBridge.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import { tickResearch } from '../js/simulation/techTree.js';
import { applyPurposefulTripOutcome } from '../js/simulation/purposefulTraffic.js';
import { buildScenario } from '../js/simulation/scenarios/index.js';
import { miniMoscow } from './fixtures/miniMoscow.js';

const stripScratch = (c) => Object.fromEntries(Object.entries(c).filter(([k]) => k[0] !== '_'));

/** Create a clean, flat 48x48 grass world with a starter town so placements are deterministic. */
function makeCleanFlatGame(seed = 2026) {
  const game = Game.create({ seed, width: 48, height: 48, townCount: 0, industryCount: 0 });
  const s = game.state;
  for (let i = 0; i < s.map.tiles.length; i++) {
    s.map.tiles[i] = { terrain: 'grass', height: 1, rail: 0, road: 0, building: null, owner: null };
  }
  s.towns = [{ id: 1, name: 'Testburg', x: 4, y: 4, population: 1200, houses: [] }];
  s.company.money = 5_000_000;
  return game;
}

/** Build a flat game with every modern system actively populated. */
function buildPopulatedModernGame(seed = 2026) {
  const game = makeCleanFlatGame(seed);
  const s = game.state;
  setSetting(s, 'townTraffic', true);
  setSetting(s, 'contracts', true);
  setSetting(s, 'rushHourTraffic', true);
  setSetting(s, 'trafficEnvironment', true);

  // Road network: east-west corridor + two north-south cross-streets for signals, lanes, and access
  expect(game.buildRoad(6, 16, 30, 16).ok).toBe(true);
  expect(game.buildRoad(14, 10, 14, 24).ok).toBe(true);
  expect(game.buildRoad(22, 10, 22, 24).ok).toBe(true);

  // Traffic signals + corridor green-wave synchronization
  const sig1 = game.configureTrafficLight(14, 16, {
    enableIfUnset: true,
    nsTicks: 28,
    ewTicks: 20,
    protectedTurnTicks: 8,
    offsetTicks: 4,
    syncGroup: 3,
  });
  expect(sig1.ok).toBe(true);
  const sig2 = game.configureTrafficLight(22, 16, {
    enableIfUnset: true,
    nsTicks: 28,
    ewTicks: 20,
    protectedTurnTicks: 8,
  });
  expect(sig2.ok).toBe(true);
  const synced = game.syncTrafficLightCorridor(14, 16, { radius: 16, stepTicks: 5, baseOffset: 4, syncGroup: 3 });
  expect(synced.ok).toBe(true);
  expect(synced.syncedCount).toBeGreaterThanOrEqual(2);

  // Lane control: widen road to 4 lanes (highway) and set turn restrictions
  expect(game.addRoadLane(14, 16).ok).toBe(true);
  expect(game.addRoadLane(14, 16).ok).toBe(true);
  expect(game.setTurnRestriction(14, 16, 'N', TURN_LEFT | TURN_STRAIGHT).ok).toBe(true);
  expect(game.setTurnRestriction(22, 16, 'E', TURN_STRAIGHT).ok).toBe(true);

  // Research: unlock Tier 1 tech, select next tech, accumulate points
  const u1 = game.unlockTech('industrial_metallurgy', { free: true });
  expect(u1.ok).toBe(true);
  const sel = game.selectResearch('bauxite_refining');
  expect(sel.ok).toBe(true);

  // Multi-tile city buildings adjacent to y=16 road: completed supply chain + education + staged rotated building
  const iron = game.placeCityBuilding('iron_mine', 8, 14, 0, { free: false, staged: false });
  expect(iron.ok).toBe(true);
  const coal = game.placeCityBuilding('coal_mine', 11, 14, 0, { free: false, staged: false });
  expect(coal.ok).toBe(true);
  const mill = game.placeCityBuilding('steel_mill', 16, 14, 0, { free: false, staged: false });
  expect(mill.ok).toBe(true);
  // Consumer with missing input (electronics) so shortages[] is populated
  const carFactory = game.placeCityBuilding('car_factory', 19, 14, 0, { free: false, staged: false });
  expect(carFactory.ok).toBe(true);
  const uni = game.placeCityBuilding('university', 24, 14, 0, { free: false, staged: false });
  expect(uni.ok).toBe(true);
  // Staged multi-tile building with non-zero rotation & partial construction progress
  const stagedApts = game.placeCityBuilding('midrise_apts', 8, 17, 1, { free: false, staged: true });
  expect(stagedApts.ok).toBe(true);

  // Advance a few ticks so stagedApts has partial progress (stage < 3, progress > 0)
  for (let i = 0; i < 6; i++) game.step();

  // Zoning: paint R, C, I rects adjacent to roads
  expect(game.paintZoneRect(10, 17, 13, 19, 'R').painted).toBeGreaterThan(0);
  expect(game.paintZoneRect(15, 17, 18, 19, 'C').painted).toBeGreaterThan(0);
  expect(game.paintZoneRect(23, 17, 26, 19, 'I').painted).toBeGreaterThan(0);
  expect(s.hasZones).toBe(true);

  // Supply chain cycle: produces raw + refined materials and records shortages for car_factory
  const scRes = tickSupplyChain(s, game.getTechBonuses(), { force: true });
  expect(scRes.ran).toBe(true);
  expect(Object.keys(s.supplyChain.stockpile).length).toBeGreaterThan(0);
  expect(Object.keys(s.supplyChain.totalProduced).length).toBeGreaterThan(0);
  expect(s.supplyChain.shortages.length).toBeGreaterThan(0);

  // Supply freight bridge: rail freight station near mines/mill + simulated rail delivery
  const stRes = game.buildRailStation(16, 11, 'x', 3);
  expect(stRes.ok).toBe(true);
  const syncRes = syncSupplyStations(s, { force: true });
  expect(syncRes.ran).toBe(true);
  expect(syncRes.bridgedStations).toBeGreaterThan(0);
  const freightStation = s.stations.find((st) => st.id === stRes.stationId);
  const delivRes = onStationSupplyDelivery(s, freightStation, 'IORE', 12);
  expect(delivRes.credited).toBe(true);
  expect(s.supplyFreight.totalLoadedToRail).toBeGreaterThan(0);
  expect(s.supplyFreight.totalDeliveredFromRail).toBe(12);

  // Research cycle: accumulate points from university + town bootstrap
  s.tick = 24;
  const rTick = tickResearch(s);
  expect(rTick.ticked).toBe(true);
  expect(s.research.points).toBeGreaterThan(0);

  // Purposeful traffic: cars with purpose, cargoId, cargoQty, origin, dest + scratch fields + purposeStats
  const W = s.map.width;
  const roadPath = [];
  for (let x = 8; x <= 26; x++) roadPath.push(16 * W + x);
  s.traffic.cars = [
    {
      id: 501, townId: 1, path: [...roadPath], i: 2, t: 0.35, speed: 0.08, wait: 0, born: 1,
      kind: 'car', color: 2, purpose: 'commute_work',
      origin: { x: 8, y: 16 }, dest: { x: 26, y: 16 },
      _key: 123, _ahead: null,
    },
    {
      id: 502, townId: 1, path: [...roadPath], i: 5, t: 0.6, speed: 0.06, wait: 1, born: 2,
      kind: 'truck', color: 4, purpose: 'freight_supply', cargoId: 'iron_ore', cargoQty: 3,
      origin: { x: 8, y: 14 }, dest: { x: 16, y: 14 },
      _key: 456, _ahead: null,
    },
  ];
  s.traffic.nextCarId = 510;
  applyPurposefulTripOutcome(s, s.traffic, { purpose: 'education' }, true);
  applyPurposefulTripOutcome(s, s.traffic, { purpose: 'shop' }, true);

  // Scenario metadata covering Moscow-style modern fields
  s.scenarioMeta = {
    freightRail: { ok: true, stations: [freightStation.id], depotId: null, vehicleId: null, trackTiles: 8, failedTrackTiles: 0 },
    roundabouts: [{ cx: 14, cy: 16, size: 3 }],
    riverFerries: [{ id: 'ferry_1', docks: [{ x: 4, y: 4 }, { x: 12, y: 4 }] }],
    focus: { x: 16, y: 16 },
    landmarks: [{ id: 'kremlin', x: 16, y: 16 }],
  };

  return game;
}

describe('modern save/load round-trip (classic and packed)', () => {
  test('all modern systems round-trip cleanly via Game.serialize / Game.deserialize and step 24 ticks', async () => {
    const game = buildPopulatedModernGame(2026);
    const before = game.state;

    const json = game.serialize();
    const asyncJson = await serializeStateAsync(before);
    expect(asyncJson).toBe(json);

    // Scratch keys must never leak into saved JSON
    expect(json.includes('"_key"')).toBe(false);
    expect(json.includes('"_ahead"')).toBe(false);

    const reloaded = Game.deserialize(json);
    const after = reloaded.state;

    // 1. cityBuildings (multi-tile footprints, stage, rot, progress)
    expect(after.cityBuildings).toEqual(before.cityBuildings);
    const stagedBefore = before.cityBuildings.find((b) => b.buildingId === 'midrise_apts');
    const stagedAfter = after.cityBuildings.find((b) => b.buildingId === 'midrise_apts');
    expect(stagedAfter.rot).toBe(1);
    expect(stagedAfter.stage).toBe(stagedBefore.stage);
    expect(stagedAfter.progress).toBe(stagedBefore.progress);
    expect(stagedAfter.progress).toBeGreaterThan(0);
    expect(stagedAfter.tiles.length).toBeGreaterThan(1);
    for (const pt of stagedAfter.tiles) {
      expect(reloaded.tile(pt.x, pt.y).building).toEqual(game.tile(pt.x, pt.y).building);
    }

    // 2. supplyChain (stockpile, totalProduced, shortages)
    expect(after.supplyChain).toEqual(before.supplyChain);
    expect(after.supplyChain.shortages.length).toBeGreaterThan(0);

    // 3. supplyFreight (bridgedStations, totalLoadedToRail, totalDeliveredFromRail)
    expect(after.supplyFreight).toEqual(before.supplyFreight);

    // 4. research (points, activeTechId, unlocked)
    expect(after.research).toEqual(before.research);
    expect(after.research.unlocked).toContain('industrial_metallurgy');
    expect(after.research.activeTechId).toBe('bauxite_refining');

    // 5. trafficSignals, laneControl, zoning
    expect(reloaded.tile(14, 16).trafficControl).toBe('lights');
    expect(reloaded.tile(14, 16).signalConfig).toEqual(game.tile(14, 16).signalConfig);
    expect(reloaded.tile(22, 16).signalConfig).toEqual(game.tile(22, 16).signalConfig);
    expect(reloaded.tile(14, 16).roadLanes).toBe(4);
    expect(reloaded.tile(14, 16).roadHighway).toBe(true);
    expect(reloaded.tile(14, 16).turnRules).toEqual({ N: TURN_LEFT | TURN_STRAIGHT });
    expect(reloaded.tile(22, 16).turnRules).toEqual({ E: TURN_STRAIGHT });
    expect(after.hasZones).toBe(true);
    expect(reloaded.getZoneSummary()).toEqual(game.getZoneSummary());

    // 6. purposefulTraffic (purpose, cargoId, cargoQty, origin, dest, purposeStats)
    expect(after.traffic.cars).toEqual(before.traffic.cars.map(stripScratch));
    expect(after.traffic.purposeStats).toEqual(before.traffic.purposeStats);

    // 7. scenarioMeta
    expect(after.scenarioMeta).toEqual(before.scenarioMeta);

    // Step 24 ticks post-reload without errors and verify deterministic parity
    for (let i = 0; i < 24; i++) {
      game.step();
      reloaded.step();
    }
    expect(reloaded.serialize()).toBe(game.serialize());
  });

  test('packed scenario path uses cars-col-v2 for purposeful cars and keeps tiles/sub-objects isolated', () => {
    const game = buildPopulatedModernGame(2027);
    const s = game.state;
    s.scenario = 'modern-packed-test';
    // Standard purposeful cars (exact spawnCars key order: purpose + optional cargoId/cargoQty)
    const W = s.map.width;
    const roadPath = [16 * W + 8, 16 * W + 9, 16 * W + 10, 16 * W + 11];
    s.traffic.cars = [
      {
        id: 1, townId: 1, path: [...roadPath], i: 0, t: 0.25, speed: 0.08, wait: 0, born: 0,
        kind: 'car', color: 1, purpose: 'commute_work', _key: 10, _ahead: null,
      },
      {
        id: 2, townId: 1, path: [...roadPath], i: 1, t: 0.5, speed: 0.06, wait: 2, born: 1,
        kind: 'truck', color: 3, purpose: 'freight_supply', cargoId: 'steel', cargoQty: 2, _key: 11, _ahead: null,
      },
    ];

    const json = serializeState(s);
    const raw = JSON.parse(json);
    expect(raw.map.tiles.format).toBe('tiles-rle-v1');
    expect(raw.traffic.cars.fmt).toBe('cars-col-v2');

    const back = parseState(json);
    expect(back.traffic.cars).toEqual(s.traffic.cars.map(stripScratch));
    expect(JSON.stringify(back.traffic.cars)).toBe(JSON.stringify(s.traffic.cars.map(stripScratch)));
    expect(back.cityBuildings).toEqual(s.cityBuildings);
    expect(back.supplyChain).toEqual(s.supplyChain);
    expect(back.supplyFreight).toEqual(s.supplyFreight);
    expect(back.research).toEqual(s.research);
    expect(back.scenarioMeta).toEqual(s.scenarioMeta);

    // Mutating a tile's signalConfig or turnRules on the reloaded state must not alias other tiles
    const t1 = back.map.tiles[16 * W + 14];
    const t2 = back.map.tiles[16 * W + 22];
    t1.signalConfig.nsTicks = 99;
    expect(t2.signalConfig.nsTicks).not.toBe(99);
  });

  test('migrate hardens partial modern sub-states and recovers hasZones when zoned tiles exist', () => {
    const game = makeCleanFlatGame(2028);
    const s = game.state;
    game.buildRoad(10, 10, 14, 10);
    s.map.tiles[11 * s.map.width + 10].zone = 'R';
    delete s.hasZones;
    s.supplyChain = { stockpile: { steel: 5 } };
    s.supplyFreight = { bridgedStations: 1 };
    s.research = { points: 10, unlocked: ['industrial_metallurgy'] };

    const back = parseState(serializeState(s));
    expect(back.hasZones).toBe(true);
    expect(back.supplyChain.stockpile.steel).toBe(5);
    expect(Array.isArray(back.supplyChain.shortages)).toBe(true);
    expect(back.supplyChain.totalProduced).toEqual({});
    expect(back.supplyFreight).toEqual({ bridgedStations: 1, totalLoadedToRail: 0, totalDeliveredFromRail: 0 });
    expect(back.research.activeTechId).toBeNull();
    expect(back.research.points).toBe(10);
    expect(back.research.unlocked).toEqual(['industrial_metallurgy']);
  });
});

describe('Moscow scenario modern save/load round-trip', () => {
  test('miniMoscow round-trips all modern systems and steps 24 ticks with zero lost vehicles', () => {
    const game = Game.create({ seed: 7, width: 40, height: 40 });
    buildScenario('moscow', game, miniMoscow());
    game.state.scenario = 'moscow';

    // Advance 30 ticks so purposeful traffic spawns and daily supply/research cycles execute
    for (let i = 0; i < 30; i++) game.step();

    const json = game.serialize();
    const raw = JSON.parse(json);
    expect(raw.map.tiles.format).toBe('tiles-rle-v1');
    if (game.state.traffic.cars.length > 0) {
      expect(raw.traffic.cars.fmt).toBe('cars-col-v2');
    }

    const reloaded = Game.deserialize(json);
    expect(reloaded.state.cityBuildings).toEqual(game.state.cityBuildings);
    expect(reloaded.state.supplyChain).toEqual(game.state.supplyChain);
    expect(reloaded.state.supplyFreight).toEqual(game.state.supplyFreight);
    expect(reloaded.state.research).toEqual(game.state.research);
    expect(reloaded.state.hasZones).toBe(true);
    expect(reloaded.state.scenarioMeta).toEqual(game.state.scenarioMeta);
    expect(reloaded.state.traffic.cars).toEqual(game.state.traffic.cars.map(stripScratch));

    for (let i = 0; i < 24; i++) {
      game.step();
      reloaded.step();
    }
    const lost = reloaded.state.vehicles.filter((v) => v.state === 'lost');
    expect(lost.length).toBe(0);
    expect(reloaded.state.vehicles.length).toBeGreaterThan(0);
    expect(reloaded.serialize()).toBe(game.serialize());
  });

  test('full Moscow scenario round-trips cleanly and steps 24 ticks with zero lost vehicles', () => {
    const game = Game.create({ scenario: 'moscow', seed: 1 });
    for (let i = 0; i < 24; i++) game.step();

    const json = game.serialize();
    const reloaded = Game.deserialize(json);

    expect(reloaded.state.cityBuildings.length).toBe(game.state.cityBuildings.length);
    expect(reloaded.state.cityBuildings).toEqual(game.state.cityBuildings);
    expect(reloaded.state.supplyChain).toEqual(game.state.supplyChain);
    expect(reloaded.state.supplyFreight).toEqual(game.state.supplyFreight);
    expect(reloaded.state.research).toEqual(game.state.research);
    expect(reloaded.state.hasZones).toBe(game.state.hasZones);
    expect(reloaded.state.scenarioMeta).toEqual(game.state.scenarioMeta);

    for (let i = 0; i < 24; i++) reloaded.step();
    const lost = reloaded.state.vehicles.filter((v) => v.state === 'lost');
    expect(lost.length).toBe(0);
    expect(reloaded.state.vehicles.length).toBeGreaterThan(0);
  }, 30000);
});

describe('Round 20-21 save/load hardening (analyticsHistory, cityEvents, headwayHoldTicks)', () => {
  test('analyticsHistory round-trips with deep equality, steps post-reload, and caps oversized arrays at latest 60', () => {
    const game = makeCleanFlatGame(2201);
    const s = game.state;

    // Untouched baseline save must not gain analyticsHistory
    const baseline = Game.deserialize(game.serialize());
    expect(baseline.state.analyticsHistory).toBeUndefined();
    expect('analyticsHistory' in baseline.state).toBe(false);

    // Record several snapshots via Game.recordCityAnalyticsSample
    s.tick = 240;
    expect(game.recordCityAnalyticsSample({ force: true })).not.toBeNull();
    s.tick = 480;
    s.company.money += 25_000;
    expect(game.recordCityAnalyticsSample({ force: true })).not.toBeNull();
    s.tick = 720;
    s.company.money += 40_000;
    expect(game.recordCityAnalyticsSample({ force: true })).not.toBeNull();
    expect(s.analyticsHistory.length).toBe(3);

    const json = game.serialize();
    const reloaded = Game.deserialize(json);
    expect(reloaded.state.analyticsHistory).toEqual(s.analyticsHistory);

    // Post-reload stepping preserves parity
    for (let i = 0; i < 24; i++) {
      game.step();
      reloaded.step();
    }
    expect(reloaded.state.analyticsHistory).toEqual(game.state.analyticsHistory);
    expect(reloaded.serialize()).toBe(game.serialize());

    // Oversized array (>60 entries) is capped to the latest 60 entries on deserialize
    const oversized = [];
    for (let i = 0; i < 75; i++) {
      oversized.push({
        tick: (i + 1) * 240,
        year: 1950 + Math.floor(i / 12),
        month: (i % 12) + 1,
        treasury: 100_000 + i * 1000,
        profit: 500 + i,
        happiness: 70,
        modeSharePct: 35,
        trafficFlowPct: 88,
        freightDelivered: i * 10,
        activeCars: 12,
        population: 1200 + i * 5,
      });
    }
    s.analyticsHistory = oversized;
    const capped = Game.deserialize(game.serialize());
    expect(capped.state.analyticsHistory.length).toBe(60);
    expect(capped.state.analyticsHistory).toEqual(oversized.slice(-60));

    // Non-array analyticsHistory normalizes to []
    s.analyticsHistory = { corrupted: true };
    const normalized = Game.deserialize(game.serialize());
    expect(normalized.state.analyticsHistory).toEqual([]);
  });

  test('cityEvents active event and history round-trip, step post-reload, and normalize/cap history at latest 20', () => {
    const game = makeCleanFlatGame(2202);
    const s = game.state;

    // Untouched baseline save must not gain cityEvents
    const baseline = Game.deserialize(game.serialize());
    expect(baseline.state.cityEvents).toBeUndefined();
    expect('cityEvents' in baseline.state).toBe(false);

    // Trigger events via Game.triggerCityEvent so both active and history are populated
    s.tick = 100;
    const ev1 = game.triggerCityEvent('stadium_match', { startTick: 100 });
    expect(ev1.ok).toBe(true);
    s.tick = 120;
    const ev2 = game.triggerCityEvent('tech_expo', { startTick: 120 });
    expect(ev2.ok).toBe(true);
    expect(s.cityEvents.active.id).toBe('tech_expo');
    expect(s.cityEvents.history.length).toBe(2);

    const json = game.serialize();
    const reloaded = Game.deserialize(json);
    expect(reloaded.state.cityEvents).toEqual(s.cityEvents);

    // Post-reload stepping preserves parity
    for (let i = 0; i < 24; i++) {
      game.step();
      reloaded.step();
    }
    expect(reloaded.state.cityEvents).toEqual(game.state.cityEvents);
    expect(reloaded.serialize()).toBe(game.serialize());

    // Oversized history (>20 entries) is capped to the latest 20, and missing/invalid fields normalize cleanly
    const longHistory = [];
    for (let i = 0; i < 28; i++) {
      longHistory.push({ id: `ev_${i}`, startTick: i * 100, endTick: i * 100 + 80 });
    }
    s.cityEvents = {
      active: longHistory[27],
      history: longHistory,
      nextCheckTick: 5000,
    };
    const capped = Game.deserialize(game.serialize());
    expect(capped.state.cityEvents.active).toEqual(longHistory[27]);
    expect(capped.state.cityEvents.history.length).toBe(20);
    expect(capped.state.cityEvents.history).toEqual(longHistory.slice(-20));
    expect(capped.state.cityEvents.nextCheckTick).toBe(5000);

    // Partial/malformed cityEvents normalizes to { active: null, history: [], nextCheckTick: 0 }
    s.cityEvents = { history: 'bad', nextCheckTick: null };
    const normalized = Game.deserialize(game.serialize());
    expect(normalized.state.cityEvents).toEqual({ active: null, history: [], nextCheckTick: 0 });
  });

  test('vehicle headwayHoldTicks survives Game.serialize / Game.deserialize with deep equality and post-reload stepping', () => {
    const game = makeCleanFlatGame(2203);
    const s = game.state;

    // Build a simple bus corridor with depot and two bus stops
    expect(game.buildRoad(10, 20, 26, 20).ok).toBe(true);
    const depot = game.buildDepot(10, 21, 'road', 1);
    expect(depot.ok).toBe(true);
    const stopA = game.buildRoadStop(14, 20, 'bus');
    expect(stopA.ok).toBe(true);
    const stopB = game.buildRoadStop(24, 20, 'bus');
    expect(stopB.ok).toBe(true);

    const b1 = game.buyVehicle(depot.depotId, { modelId: 'bus_city' });
    const b2 = game.buyVehicle(depot.depotId, { modelId: 'bus_city' });
    expect(b1.ok).toBe(true);
    expect(b2.ok).toBe(true);

    const orders = [{ stationId: stopA.stationId }, { stationId: stopB.stationId }];
    expect(game.setOrders(b1.vehicle.id, orders).ok).toBe(true);
    expect(game.setOrders(b2.vehicle.id, orders).ok).toBe(true);
    expect(game.startVehicle(b1.vehicle.id).ok).toBe(true);
    expect(game.startVehicle(b2.vehicle.id).ok).toBe(true);

    // Advance a few ticks so both buses are running on the line, then auto-space
    for (let i = 0; i < 8; i++) game.step();
    const spacing = game.autoSpaceLine([b1.vehicle.id, b2.vehicle.id]);
    expect(spacing.ok).toBe(true);

    // Ensure a non-zero headwayHoldTicks is present to test round-trip fidelity
    const v1 = s.vehicles.find((v) => v.id === b1.vehicle.id);
    const v2 = s.vehicles.find((v) => v.id === b2.vehicle.id);
    if (!(v1.headwayHoldTicks > 0 || v2.headwayHoldTicks > 0)) {
      v2.headwayHoldTicks = 18;
      v2.waitTicks = 18;
    }
    const beforeHolds = s.vehicles.map((v) => v.headwayHoldTicks);
    expect(beforeHolds.some((h) => typeof h === 'number' && h > 0)).toBe(true);

    const json = game.serialize();
    const reloaded = Game.deserialize(json);

    expect(reloaded.state.vehicles).toEqual(s.vehicles);
    expect(reloaded.state.vehicles.map((v) => v.headwayHoldTicks)).toEqual(beforeHolds);

    // Post-reload stepping advances cleanly with exact parity
    for (let i = 0; i < 24; i++) {
      game.step();
      reloaded.step();
    }
    expect(reloaded.serialize()).toBe(game.serialize());
  });
});

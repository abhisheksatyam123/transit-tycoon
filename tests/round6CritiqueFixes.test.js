import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildUnifiedSplineRoad,
  buildUnifiedSplineRail,
  buildUnifiedBridgeSegment,
  spawnUnifiedTransitVehicle,
  tickUnifiedTransitEconomy,
  spawnUnifiedAirOrNavalCraft,
  tickUnifiedAirAndNavalTrade,
} from '../js/simulation/civTransitBridge.js';
import { initCivState } from '../js/simulation/civUnits.js';
import { tickCivRivalAi } from '../js/simulation/civRivalAi.js';
import {
  initSplineNet,
  getCachedSplineNodesById,
} from '../js/simulation/splineNet.js';
import {
  spawnSplineVehicle,
  getSplineVehicleWorldPos,
} from '../js/simulation/splineVehicles.js';
import { stateChecksum } from '../js/simulation/stateChecksum.js';
import { migrate } from '../js/simulation/saveMigrate.js';
import { isUnitSupplied } from '../js/simulation/civSupply.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { unload } from '../js/simulation/orders.js';
import {
  updateMonthly1,
  declareBankrupt,
} from '../js/simulation/loco/companyManager.js';
import { createCompany } from '../js/simulation/economy.js';

function makeMinimalCivState() {
  const state = {
    tick: 120,
    settings: { civRtsMode: true },
    company: createCompany('Player Rail', 1000),
    map: {
      width: 64,
      height: 64,
      tiles: Array.from({ length: 64 * 64 }, () => ({
        terrain: 'grass',
        height: 1,
        isWater: false,
      })),
    },
    stations: [],
    depots: [],
    vehicles: [],
    industries: [],
    towns: [],
    rivals: [],
    news: [],
    notifications: [],
    contracts: { active: [] },
    date: { year: 1950, month: 1, day: 1 },
  };
  initCivState(state);
  state.civFactions = [
    {
      id: 1,
      name: 'Player',
      isPlayer: true,
      eraIndex: 3,
      unlockedTechs: ['writing'],
      stockpile: { wood: 500, food: 500, stone: 500, gold: 200, iron: 200, oil: 0, science: 0, compute: 0 },
      transitDeliveries: 0,
    },
    {
      id: 2,
      name: 'Red Rival',
      isPlayer: false,
      eraIndex: 3,
      unlockedTechs: ['writing'],
      stockpile: { wood: 500, food: 500, stone: 500, gold: 200, iron: 200, oil: 0, science: 0, compute: 0 },
      transitDeliveries: 0,
    },
  ];
  state.civBuildings = [
    { id: 101, factionId: 1, typeId: 'civic_center', x: 8, y: 8, w: 3, h: 3, hp: 1000, maxHp: 1000, completed: true },
    { id: 102, factionId: 2, typeId: 'civic_center', x: 48, y: 48, w: 3, h: 3, hp: 1000, maxHp: 1000, completed: true },
    { id: 103, factionId: 2, typeId: 'market', x: 52, y: 48, w: 2, h: 2, hp: 400, maxHp: 400, completed: true },
  ];
  state.civUnits = [];
  return state;
}

test('Fix 1: rival AI unified deliveries do not credit player company money or player stats', () => {
  const state = makeMinimalCivState();
  buildUnifiedSplineRoad(state, [{ x: 44, y: 48 }, { x: 54, y: 48 }], { factionId: 2 });
  const rivalTruck = spawnUnifiedTransitVehicle(state, { vehicleType: 'truck', factionId: 2 });
  assert.ok(rivalTruck);
  rivalTruck._arrivalsPending = 2;

  const startMoney = state.company.money;
  const startRivalGold = state.civFactions[1].stockpile.gold;
  tickUnifiedTransitEconomy(state);

  assert.equal(state.company.money, startMoney, 'rival road delivery must not credit player company.money');
  assert.ok(state.civFactions[1].stockpile.gold > startRivalGold, 'rival stockpile.gold should increase');
  assert.equal(state.civStats.transitCommerceGold || 0, 0, 'rival delivery must not pollute player transitCommerceGold');
  assert.equal(state.civStats.transitCargoDelivered || 0, 0, 'rival delivery must not pollute player transitCargoDelivered');

  // Rival air craft delivery
  const rivalCraft = spawnUnifiedAirOrNavalCraft(state, 'cargo_plane', 2);
  assert.ok(rivalCraft);
  rivalCraft.x = rivalCraft.dest.x;
  rivalCraft.y = rivalCraft.dest.y;
  tickUnifiedAirAndNavalTrade(state);

  assert.equal(state.company.money, startMoney, 'rival air delivery must not credit player company.money');
  assert.equal(state.civStats.transitCommerceGold || 0, 0, 'rival air delivery must not pollute player stats');

  // Player delivery SHOULD credit player company via creditCompany (updating ledger + money) and player stats
  buildUnifiedSplineRoad(state, [{ x: 6, y: 8 }, { x: 16, y: 8 }], { factionId: 1 });
  const playerTruck = spawnUnifiedTransitVehicle(state, { vehicleType: 'truck', factionId: 1 });
  assert.ok(playerTruck);
  playerTruck._arrivalsPending = 1;

  const beforeLedgerIncome = state.company.ledger?.current?.income || 0;
  tickUnifiedTransitEconomy(state);

  assert.ok(state.company.money > startMoney, 'player delivery should credit state.company.money');
  assert.ok(
    (state.company.ledger?.current?.income || 0) > beforeLedgerIncome,
    'player delivery should record income in company Finances ledger via creditCompany',
  );
  assert.ok(state.civStats.transitCommerceGold > 0, 'player delivery should increment transitCommerceGold');
});

test('Fix 2: two-way economy bridge credits Civ gold on classic delivery and protects alive Civ player from bankruptcy', () => {
  const state = makeMinimalCivState();
  state.stations.push(
    { id: 1, name: 'Origin', x: 5, y: 5, tiles: [{ x: 5, y: 5 }], kind: 'truck' },
    { id: 2, name: 'Dest', x: 25, y: 5, tiles: [{ x: 25, y: 5 }], kind: 'truck', accepts: { COAL: true }, waiting: {} },
  );
  state.map.tiles[5 * 64 + 25].building = { type: 'industry', industryId: 901 };
  state.industries = [{ id: 901, typeId: 'power_station', x: 25, y: 5, deliveredThisMonth: {} }];
  const veh = {
    id: 50,
    ownerId: null,
    modelId: 'truck_coal',
    cargoId: 'COAL',
    capacity: 20,
    orders: [{ stationId: 1 }, { stationId: 2 }],
    orderIndex: 1,
    load: { amount: 20, fromStationId: 1, sourceX: 5, sourceY: 5, loadedTick: 100, ageTicks: 10 },
    profitThisYear: 0,
  };
  const ctx = {
    state,
    emit() {},
    rng: () => 0.5,
  };

  const beforeGold = state.civFactions[0].stockpile.gold;
  const pay = unload(ctx, veh, state.stations[1]);
  assert.ok(pay > 0, 'classic cargo delivery should pay');
  assert.equal(
    state.civFactions[0].stockpile.gold,
    beforeGold + Math.max(1, Math.round(pay / 10)),
    'classic delivery should credit player Civ stockpile.gold',
  );
  assert.equal(state.civFactions[0].transitDeliveries, 1);
  assert.equal(state.civStats.transitDeliveries, 1);

  // Negative cash auto-converts surplus player stockpile.gold (1 gold = 10 money)
  state.company.loan = 0;
  state.company.money = -150;
  state.civFactions[0].stockpile.gold = 25;
  const game = { state, ctx };
  updateMonthly1(game);

  assert.ok(state.company.money >= 0, 'surplus Civ gold should cover negative company cash');
  assert.equal(state.civFactions[0].stockpile.gold, 10, '15 gold should convert to 150 money');
  assert.equal(state.company.bankrupt, false);

  // Even with 0 gold and negative cash, declareBankrupt does not bankrupt an alive Civ-RTS player
  state.company.money = -5000;
  state.civFactions[0].stockpile.gold = 0;
  declareBankrupt(game, state.company);
  assert.equal(state.company.bankrupt, false, 'alive Civ-RTS player should be exempt from bankruptcy');
});

test('Fix 3: faction-owned splines isolate rival AI vehicles to rival network', () => {
  const state = makeMinimalCivState();
  const pRoad = buildUnifiedSplineRoad(state, [{ x: 4, y: 4 }, { x: 14, y: 4 }], { factionId: 1 });
  assert.equal(pRoad.ok, true);
  assert.equal(state.splineNet.segments[0].factionId, 1);

  const bridge = buildUnifiedBridgeSegment(state, { x: 45, y: 48 }, { x: 52, y: 48 }, { kind: 'road', factionId: 2 });
  assert.equal(bridge.ok, true);
  const bridgeSeg = state.splineNet.segments.find((s) => s.id === bridge.segmentIds[0]);
  assert.equal(bridgeSeg.factionId, 2);

  // Spawn a rival vehicle with no explicit nodes: must pick rival-owned segment, not player's
  const rVeh = spawnUnifiedTransitVehicle(state, { vehicleType: 'truck', factionId: 2 });
  assert.ok(rVeh);
  assert.ok(rVeh.x >= 44, `rival vehicle should spawn on rival road near x>=44, got x=${rVeh.x}`);

  // Also verify rival AI creates faction-owned rail/road when it has none of its own
  const state2 = makeMinimalCivState();
  state2.civFactions[1].stockpile = { wood: 5000, food: 5000, stone: 5000, gold: 5000, iron: 5000, oil: 0, science: 0, compute: 0 };
  buildUnifiedSplineRoad(state2, [{ x: 4, y: 4 }, { x: 14, y: 4 }], { factionId: 1 });
  state2.tick = 120;
  tickCivRivalAi(state2);
  const rivalRoad = state2.splineNet.segments.find((s) => s.factionId === 2);
  assert.ok(rivalRoad, 'rival AI should build its own faction-tagged spline segment');
  const rivalVeh = state2.splineNet.vehicles.find((v) => v.factionId === 2);
  assert.ok(rivalVeh, 'rival AI should spawn a vehicle on its own network');
  assert.ok(rivalVeh.x >= 40, `rival AI vehicle should be near rival capital (x>=40), got ${rivalVeh.x}`);
});

test('Fix 4: stateChecksum reflects diplomacy, resources, projectiles, missiles, victory, techs, and unit fields', () => {
  const base = makeMinimalCivState();
  base.civDiplomacy = { '1:2': 'peace' };
  base.civResources = [{ id: 1, type: 'gold', amount: 300 }];
  base.civProjectiles = [{ id: 1, factionId: 1, x: 10, y: 10, damage: 12 }];
  base.civRts = { missiles: [{ id: 2, factionId: 1, x: 12, y: 12, progress: 0.25 }] };
  base.civVictory = { over: false, winner: null, reason: '', wonderTimers: { '1': 10 } };
  base.civUnits = [{
    id: 201,
    factionId: 1,
    typeId: 'submarine',
    action: 'idle',
    x: 10,
    y: 10,
    hp: 100,
    kills: 0,
    veterancyRank: 0,
    attackCooldown: 0,
    embarkedIn: null,
    ridingSplineVehicleId: null,
    insideBuildingId: null,
    isSubmerged: false,
  }];

  const h0 = stateChecksum(base);

  const mut = (fn) => {
    const copy = structuredClone(base);
    fn(copy);
    return stateChecksum(copy);
  };

  assert.notEqual(mut((s) => { s.civDiplomacy['1:2'] = 'war'; }), h0, 'civDiplomacy change must alter checksum');
  assert.notEqual(mut((s) => { s.civResources[0].amount = 250; }), h0, 'civResources amount change must alter checksum');
  assert.notEqual(mut((s) => { s.civProjectiles[0].x = 11; }), h0, 'civProjectiles change must alter checksum');
  assert.notEqual(mut((s) => { s.civRts.missiles[0].progress = 0.5; }), h0, 'civRts.missiles change must alter checksum');
  assert.notEqual(mut((s) => { s.civVictory.wonderTimers['1'] = 25; }), h0, 'wonderTimers change must alter checksum');
  assert.notEqual(mut((s) => { s.civFactions[0].unlockedTechs = ['bronze_working']; }), h0, 'unlockedTechs ID change must alter checksum');
  assert.notEqual(mut((s) => { s.civUnits[0].kills = 3; }), h0, 'unit.kills change must alter checksum');
  assert.notEqual(mut((s) => { s.civUnits[0].attackCooldown = 5; }), h0, 'unit.attackCooldown change must alter checksum');
  assert.notEqual(mut((s) => { s.civUnits[0].isSubmerged = true; }), h0, 'unit.isSubmerged change must alter checksum');
});

test('Fix 5: saveMigrate sanitizes splineNet nodes, segments, and vehicles', () => {
  const state = makeMinimalCivState();
  state.splineNet = {
    nodes: [
      { id: 1, x: 5, y: 5, z: 0, segIds: [10, 999] },
      { id: 2, x: 15, y: 5, z: 0, segIds: [10] },
      { id: 2, x: 20, y: 5, z: 0, segIds: [] }, // duplicate id
      { id: 3, x: Number.NaN, y: 5, z: 0, segIds: [] }, // non-finite x
      null,
    ],
    segments: [
      { id: 10, fromNodeId: 1, toNodeId: 2, kind: 'road', length: 10 },
      { id: 11, fromNodeId: 1, toNodeId: 3, kind: 'road', length: 5 }, // dangling node 3
      { id: 12, fromNodeId: 1, toNodeId: 99, kind: 'road', length: 5 }, // missing node 99
    ],
    vehicles: [
      {
        id: 1,
        kind: 'road',
        x: Number.NaN,
        y: Infinity,
        speed: -5,
        distOnHop: -2,
        hopIndex: Number.NaN,
        routeNodeIds: [1, 3, 2, 99],
        hops: [{ segmentId: 10, reversed: false }, { segmentId: 11, reversed: false }],
        passengers: [],
      },
    ],
    nextNodeId: 1,
    nextSegId: 1,
    nextVehId: 1,
  };

  migrate(state);

  assert.deepEqual(state.splineNet.nodes.map((n) => n.id), [1, 2]);
  assert.deepEqual(state.splineNet.segments.map((s) => s.id), [10]);
  assert.deepEqual(state.splineNet.nodes[0].segIds, [10]);

  const v = state.splineNet.vehicles[0];
  assert.equal(v.x, 0);
  assert.equal(v.y, 0);
  assert.equal(v.speed, 0.12);
  assert.equal(v.distOnHop, 0);
  assert.equal(v.hopIndex, 0);
  assert.deepEqual(v.routeNodeIds, [1, 2]);
  assert.deepEqual(v.hops, [], 'hops referencing pruned segments should be cleared for safe re-pathfind');
});

test('Fix 6: classic TT rival station ownerId:1 does not supply player faction 1 units', () => {
  const state = makeMinimalCivState();
  state.civBuildings = [];
  state.stations = [{ id: 1, x: 30, y: 30, ownerId: 1 }];
  const playerUnit = { id: 301, factionId: 1, typeId: 'swordsman', x: 31, y: 30, hp: 80 };

  assert.equal(
    isUnitSupplied(state, playerUnit),
    false,
    'classic TT rival station with ownerId: 1 must not supply player faction 1',
  );

  // Player-owned classic TT station (ownerId == null && rivalId == null) DOES supply player faction 1
  state.stations = [{ id: 2, x: 30, y: 30, ownerId: null }];
  assert.equal(
    isUnitSupplied(state, playerUnit),
    true,
    'player-owned classic TT station should supply player faction 1',
  );
});

test('Fix 7: CIV_RTS_MODE_SETTINGS omits nationMode and singularityMode', () => {
  assert.equal(CIV_RTS_MODE_SETTINGS.civRtsMode, true);
  assert.equal('nationMode' in CIV_RTS_MODE_SETTINGS, false);
  assert.equal('singularityMode' in CIV_RTS_MODE_SETTINGS, false);
});

test('Fix 8: spawnSplineVehicle returns null without valid start/segment and getSplineVehicleWorldPos uses cached nodes map', () => {
  const state = makeMinimalCivState();
  initSplineNet(state);

  const failed = spawnSplineVehicle(state, { kind: 'road' });
  assert.equal(failed, null, 'spawnSplineVehicle must return null when no matching segment exists');
  assert.equal(state.splineNet.vehicles.length, 0);
  assert.equal(state.splineNet.nextVehId, 1);

  buildUnifiedSplineRoad(state, [{ x: 10, y: 10 }, { x: 20, y: 10 }], { factionId: 1 });
  const veh = spawnSplineVehicle(state, { kind: 'road' });
  assert.ok(veh);
  veh.distOnHop = 5;

  const pos = getSplineVehicleWorldPos(state, veh);
  assert.ok(Math.abs(pos.x - 15) < 0.2, `expected x near 15, got ${pos.x}`);
  assert.ok(Math.abs(pos.y - 10) < 0.2, `expected y near 10, got ${pos.y}`);
  assert.ok(getCachedSplineNodesById(state.splineNet) instanceof Map);
});

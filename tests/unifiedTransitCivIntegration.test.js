import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Game } from '../js/simulation/game.js';
import { spawnCivUnit, placeCivBuilding, issueUnitOrder, getCivFaction } from '../js/simulation/civUnits.js';
import { getSplineRoadSpeedMultiplier } from '../js/simulation/civTransitBridge.js';

test('Unified game bootstraps spline roads/rails, transit vehicles, and Civ-RTS chariots/buildings', () => {
  const game = Game.create({
    seed: 101,
    size: 64,
    settings: { civRtsMode: true },
  });
  const state = game.state;

  assert.equal(state.settings.civRtsMode, true);
  assert.ok(state.splineNet, 'splineNet should be initialized');
  assert.ok(state.splineNet.segments.some((s) => s.kind === 'road'), 'starter spline road should exist');
  assert.ok(state.splineNet.segments.some((s) => s.kind === 'rail'), 'starter spline rail should exist');

  const vTypes = new Set(state.splineNet.vehicles.map((v) => v.vehicleType));
  assert.ok(vTypes.has('train'), 'starter train should exist');
  assert.ok(vTypes.has('bus'), 'starter bus should exist');
  assert.ok(vTypes.has('truck'), 'starter truck should exist');
  assert.ok(vTypes.has('car'), 'starter car should exist');

  assert.ok(state.civBuildings.some((b) => b.typeId === 'civic_center'), 'starter civic_center should exist');
  assert.ok(state.civUnits.some((u) => u.typeId === 'villager'), 'starter villagers should exist');
  assert.ok(state.civUnits.some((u) => u.typeId === 'war_chariot'), 'starter war_chariot should exist');
});

test('Unified spline road/rail building, vehicle spawning, economy/cargo flow, road speed synergy, and save/reload round-trip', () => {
  const game = Game.create({
    seed: 202,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  // 1. Build a short spline road & rail loop
  const roadRes = game.buildUnifiedSplineRoad([
    { x: 20, y: 20 },
    { x: 24, y: 20.5 },
    { x: 28, y: 20 },
  ]);
  assert.equal(roadRes.ok, true);
  assert.equal(roadRes.kind, 'road');
  assert.ok(roadRes.segmentIds.length >= 2);

  const railRes = game.buildUnifiedSplineRail([
    { x: 20, y: 14 },
    { x: 24, y: 14.5 },
    { x: 28, y: 14 },
  ]);
  assert.equal(railRes.ok, true);
  assert.equal(railRes.kind, 'rail');
  assert.ok(railRes.segmentIds.length >= 2);

  // 2. Spawn all 4 transit vehicle types
  const bus = game.spawnUnifiedTransitVehicle({
    vehicleType: 'bus',
    startNodeId: roadRes.nodeIds[0],
    destNodeId: roadRes.nodeIds[roadRes.nodeIds.length - 1],
    speed: 0.5,
  });
  const truck = game.spawnUnifiedTransitVehicle({
    vehicleType: 'truck',
    startNodeId: roadRes.nodeIds[roadRes.nodeIds.length - 1],
    destNodeId: roadRes.nodeIds[0],
    speed: 0.5,
  });
  const car = game.spawnUnifiedTransitVehicle({
    vehicleType: 'car',
    startNodeId: roadRes.nodeIds[0],
    destNodeId: roadRes.nodeIds[roadRes.nodeIds.length - 1],
    speed: 0.6,
  });
  const train = game.spawnUnifiedTransitVehicle({
    vehicleType: 'train',
    startNodeId: railRes.nodeIds[0],
    destNodeId: railRes.nodeIds[railRes.nodeIds.length - 1],
    speed: 0.6,
  });

  assert.equal(bus.vehicleType, 'bus');
  assert.equal(truck.vehicleType, 'truck');
  assert.equal(car.vehicleType, 'car');
  assert.equal(train.vehicleType, 'train');
  assert.equal(train.kind, 'rail');

  // 3. Place a Civ-RTS building and spawn on-road vs off-road war_chariot
  const market = placeCivBuilding(state, {
    factionId: 1,
    typeId: 'market',
    x: 30,
    y: 22,
    completed: true,
  });
  assert.ok(market);

  const roadChariot = spawnCivUnit(state, {
    factionId: 1,
    typeId: 'war_chariot',
    x: 20,
    y: 20,
  });
  const offRoadChariot = spawnCivUnit(state, {
    factionId: 1,
    typeId: 'war_chariot',
    x: 20,
    y: 50,
  });
  assert.ok(getSplineRoadSpeedMultiplier(state, roadChariot.x, roadChariot.y, roadChariot) > 1.3);
  assert.equal(getSplineRoadSpeedMultiplier(state, offRoadChariot.x, offRoadChariot.y, offRoadChariot), 1.0);

  issueUnitOrder(state, [roadChariot.id], { type: 'move', x: 28, y: 20 });
  issueUnitOrder(state, [offRoadChariot.id], { type: 'move', x: 28, y: 50 });

  const faction = getCivFaction(state, 1);
  const startStock = { ...faction.stockpile };
  const startMoney = state.company.money;

  // 4. Tick unified simulation for 45 ticks
  for (let i = 0; i < 45; i++) {
    game.step();
  }

  // Verify road speed synergy: roadChariot covered more X distance than offRoadChariot
  assert.ok(
    roadChariot.x > offRoadChariot.x + 0.5,
    `Expected roadChariot.x (${roadChariot.x}) > offRoadChariot.x (${offRoadChariot.x}) + 0.5`,
  );

  // Verify economy & cargo flow into Civ-RTS faction stockpile and company treasury
  assert.ok(faction.stockpile.gold > startStock.gold, 'gold should increase from transit deliveries');
  assert.ok(faction.stockpile.wood > startStock.wood, 'wood should increase from truck/train cargo');
  assert.ok(faction.stockpile.stone > startStock.stone, 'stone should increase from truck/train cargo');
  assert.ok(faction.stockpile.iron > startStock.iron, 'iron should increase from truck/train cargo');
  assert.ok(faction.stockpile.food > startStock.food, 'food should increase from bus/truck cargo');
  assert.ok(state.company.money > startMoney, 'company money should increase with unified transit commerce');
  assert.ok(state.civStats.transitCommerceGold > 0, 'transitCommerceGold stat should be tracked');
  assert.ok(state.civStats.transitCargoDelivered > 0, 'transitCargoDelivered stat should be tracked');

  // 5. Save/reload round-trip
  const json = game.serialize();
  const reloaded = Game.deserialize(json);

  assert.equal(reloaded.state.settings.civRtsMode, true);
  assert.equal(reloaded.state.splineNet.vehicles.length, state.splineNet.vehicles.length);
  assert.equal(reloaded.state.splineNet.segments.length, state.splineNet.segments.length);
  assert.equal(reloaded.state.civFactions.length, state.civFactions.length);
  assert.equal(reloaded.state.civUnits.length, state.civUnits.length);

  const reloadedFaction = getCivFaction(reloaded.state, 1);
  const goldBeforeReloadTick = reloadedFaction.stockpile.gold;

  for (let i = 0; i < 30; i++) {
    reloaded.step();
  }
  assert.ok(
    reloadedFaction.stockpile.gold > goldBeforeReloadTick,
    'reloaded unified game should continue generating transit commerce',
  );
});

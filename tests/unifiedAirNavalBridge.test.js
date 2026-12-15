import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Game } from '../js/simulation/game.js';
import { getCivFaction, spawnCivUnit, issueUnitOrder } from '../js/simulation/civUnits.js';
import { findCivUnitPath } from '../js/simulation/civPathfinder.js';
import { hasSplineBridgeAt } from '../js/simulation/splineNet.js';

test('buildUnifiedBridgeSegment spans water tiles and enables both land unit pathing and spline vehicle transit', () => {
  const game = Game.create({
    seed: 401,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  // Carve a vertical river across x = 30..33
  for (let y = 0; y < state.map.height; y++) {
    for (let x = 30; x <= 33; x++) {
      const tile = state.map.tiles[y * state.map.width + x];
      tile.terrain = 'water';
      tile.isWater = true;
    }
  }

  // Without a bridge, no spline bridge exists over the river
  assert.equal(hasSplineBridgeAt(state, 31.5, 20.5), false, 'No bridge over river initially');

  // Build road bridge across the river at y=20, and a rail bridge at y=26
  const roadBridge = game.buildUnifiedBridgeSegment(
    { x: 28, y: 20 },
    { x: 35, y: 20 },
    { kind: 'road' },
  );
  assert.equal(roadBridge.ok, true);
  assert.equal(roadBridge.isBridge, true);
  assert.equal(roadBridge.kind, 'road');
  assert.ok(roadBridge.segmentIds.length >= 1);
  assert.equal(hasSplineBridgeAt(state, 31.5, 20.5), true);

  const railBridge = game.buildUnifiedBridgeSegment(
    { x: 28, y: 26 },
    { x: 35, y: 26 },
    { kind: 'rail' },
  );
  assert.equal(railBridge.ok, true);
  assert.equal(railBridge.isBridge, true);
  assert.equal(railBridge.kind, 'rail');

  const seg = state.splineNet.segments.find((s) => s.id === roadBridge.segmentIds[0]);
  assert.equal(seg.isBridge, true);
  assert.equal(seg.elevated, true);

  // With the bridge, land war_chariot paths across the river
  const bridgePath = findCivUnitPath(state, 27, 20, 36, 20, { domain: 'land' });
  assert.ok(Array.isArray(bridgePath) && bridgePath.length > 0, 'Land path should cross river over bridge');

  const chariot = spawnCivUnit(state, { factionId: 1, typeId: 'war_chariot', x: 27, y: 20 });
  issueUnitOrder(state, [chariot.id], { type: 'move', x: 36, y: 20 });

  const bus = game.spawnUnifiedTransitVehicle({
    vehicleType: 'bus',
    startNodeId: roadBridge.nodeIds[0],
    destNodeId: roadBridge.nodeIds[roadBridge.nodeIds.length - 1],
    speed: 0.4,
  });
  assert.ok(bus);

  for (let i = 0; i < 65; i++) {
    game.step();
  }
  assert.ok(chariot.x > 33, `Chariot (${chariot.x}) should cross river over bridge`);
});

test('spawnUnifiedAirOrNavalCraft spawns air/naval craft, delivers Gold/Iron/Food/Wood, and survives save/reload', () => {
  const game = Game.create({
    seed: 402,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  const cargoPlane = game.spawnUnifiedAirOrNavalCraft('cargo_plane', 1, {
    origin: { x: 10, y: 10 },
    dest: { x: 18, y: 10 },
    speed: 1.0,
  });
  const fighterJet = game.spawnUnifiedAirOrNavalCraft('fighter_jet', 1);
  const cargoShip = game.spawnUnifiedAirOrNavalCraft('cargo_ship', 1, {
    origin: { x: 20, y: 40 },
    dest: { x: 26, y: 40 },
    speed: 0.8,
  });
  const warGalley = game.spawnUnifiedAirOrNavalCraft('war_galley', 1);

  assert.equal(cargoPlane.craftType, 'cargo_plane');
  assert.equal(cargoPlane.domain, 'air');
  assert.equal(fighterJet.craftType, 'fighter_jet');
  assert.equal(fighterJet.domain, 'air');
  assert.equal(cargoShip.craftType, 'cargo_ship');
  assert.equal(cargoShip.domain, 'naval');
  assert.equal(warGalley.craftType, 'war_galley');
  assert.equal(warGalley.domain, 'naval');

  const faction = getCivFaction(state, 1);
  const before = { ...faction.stockpile };
  const moneyBefore = state.company.money;

  for (let i = 0; i < 20; i++) {
    game.step();
  }

  assert.ok(cargoPlane.totalTrips >= 1, 'cargo_plane should complete at least one trip');
  assert.ok(cargoShip.totalTrips >= 1, 'cargo_ship should complete at least one trip');
  assert.ok(faction.stockpile.gold > before.gold, 'gold should increase from air/naval trade');
  assert.ok(faction.stockpile.iron > before.iron, 'iron should increase from air/naval trade');
  assert.ok(faction.stockpile.food > before.food, 'food should increase from air/naval trade');
  assert.ok(faction.stockpile.wood > before.wood, 'wood should increase from air/naval trade');
  assert.ok(state.company.money > moneyBefore, 'company money should increase from air/naval trade');

  // Save/reload round-trip
  const json = game.serialize();
  const reloaded = Game.deserialize(json);

  assert.equal(reloaded.state.civRts.unifiedCrafts.length, 4);
  const reloadedFaction = getCivFaction(reloaded.state, 1);
  const goldAfterReload = reloadedFaction.stockpile.gold;

  for (let i = 0; i < 20; i++) {
    reloaded.step();
  }
  assert.ok(
    reloadedFaction.stockpile.gold > goldAfterReload,
    'reloaded unified air/naval craft should continue delivering trade gold',
  );
});

test('Long spline bridges (>20 tiles) have zero impassable water gaps across the entire span', () => {
  const game = Game.create({
    seed: 403,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  // Carve a 22-tile wide ocean strait (x = 18..39)
  for (let y = 0; y < state.map.height; y++) {
    for (let x = 18; x <= 39; x++) {
      const tile = state.map.tiles[y * state.map.width + x];
      tile.terrain = 'water';
      tile.isWater = true;
    }
  }

  // Span a 26-tile bridge from x=16 to x=42 at y=30
  const longBridge = game.buildUnifiedBridgeSegment(
    { x: 16, y: 30 },
    { x: 42, y: 30 },
    { kind: 'road' },
  );
  assert.equal(longBridge.ok, true);
  assert.ok(longBridge.totalLength >= 25);

  for (let x = 18; x <= 39; x++) {
    assert.equal(
      hasSplineBridgeAt(state, x + 0.5, 30.5, 1.6),
      true,
      `Bridge should cover water tile x=${x} with zero gap`,
    );
  }

  const path = findCivUnitPath(state, 15, 30, 43, 30, { domain: 'land' });
  assert.ok(Array.isArray(path) && path.length > 0, 'Land unit should path across 26-tile bridge');
});

test('saveMigrate sanitizes corrupted unifiedCrafts, lockedDiplomacy, splineNet, and civStats', () => {
  const game = Game.create({
    seed: 404,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;
  game.buildUnifiedBridgeSegment({ x: 10, y: 10 }, { x: 18, y: 10 }, { kind: 'road' });
  const plane = game.spawnUnifiedAirOrNavalCraft('cargo_plane', 1, {
    origin: { x: 10, y: 10 },
    dest: { x: 20, y: 10 },
  });
  plane.id = 9999;
  plane.speed = -5;
  plane.leg = 'bogus';

  // Inject malformed craft + corrupted fields before serialize/deserialize
  state.civRts.unifiedCrafts.push({ id: 10000, x: null, y: 5, origin: { x: 1, y: 1 }, dest: { x: 2, y: 2 } });
  state.civRts.lockedDiplomacy = 1;
  state.civStats.transitCommerceGold = -50;
  state.civStats.transitCargoDelivered = NaN;
  state.splineNet.segments[0].isBridge = 1;

  const reloaded = Game.deserialize(game.serialize());
  assert.equal(reloaded.state.civRts.lockedDiplomacy, true);
  assert.equal(reloaded.state.civRts.unifiedCrafts.length, 1, 'corrupted craft should be dropped');
  assert.equal(reloaded.state.civRts.unifiedCrafts[0].leg, 'outbound');
  assert.equal(reloaded.state.civRts.unifiedCrafts[0].speed, 0.25);
  assert.ok(reloaded.state.nextCivId >= 10000, 'nextCivId should exceed sanitized craft IDs');
  assert.equal(reloaded.state.civStats.transitCommerceGold, 0);
  assert.equal(reloaded.state.civStats.transitCargoDelivered, 0);
  assert.equal(reloaded.state.splineNet.segments[0].isBridge, true);
});

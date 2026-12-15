import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Game } from '../js/simulation/game.js';
import {
  spawnCivUnit,
  placeCivBuilding,
  getCivFaction,
} from '../js/simulation/civUnits.js';
import {
  isUnitStealthedTo,
  embarkUnitIntoTransport,
  disembarkTransport,
} from '../js/simulation/civNaval.js';
import {
  executeSpyAction,
  toggleTradePact,
  tickCivDiplomacy,
} from '../js/simulation/civDiplomacy.js';
import { tickCivGathering } from '../js/simulation/civGathering.js';
import { rebuildCivTerritory } from '../js/simulation/civTerritory.js';
import { migrate } from '../js/simulation/saveMigrate.js';

test('allied factions see each other submerged submarines while hostile factions cannot', () => {
  const game = Game.create({
    seed: 501,
    size: 64,
    settings: { civRtsMode: true },
  });
  game.civLoadSkirmishPreset({ presetId: 'two_v_two_alliance' });
  const state = game.state;

  const blueSub = spawnCivUnit(state, { factionId: 1, typeId: 'submarine', x: 30, y: 30 });
  blueSub.isSubmerged = true;
  blueSub.revealedToFactions = [];

  // Faction 3 is allied with Faction 1 in two_v_two_alliance
  assert.equal(isUnitStealthedTo(blueSub, 3, state), false, 'Allied faction must see friendly submerged submarine');
  // Faction 2 is hostile to Faction 1
  assert.equal(isUnitStealthedTo(blueSub, 2, state), true, 'Hostile faction must NOT see unrevealed submerged submarine');
});

test('executeSpyAction enforces hostility, range, completed sabotage target, and rejects embarked/occupied transports in bribe', () => {
  const game = Game.create({
    seed: 502,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 1 },
  });
  const state = game.state;
  const f1 = getCivFaction(state, 1);
  f1.stockpile.gold = 2000;

  const spy = spawnCivUnit(state, { factionId: 1, typeId: 'spy', x: 20, y: 20 });
  const enemyUnbuilt = placeCivBuilding(state, { factionId: 2, typeId: 'barracks', x: 22, y: 20, completed: false });
  const enemyBuilt = placeCivBuilding(state, { factionId: 2, typeId: 'barracks', x: 22, y: 22, completed: true });
  const enemyFarUnit = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 50, y: 50 });

  // Peace stance blocks all spy actions with 'not_hostile'
  game.civSetDiplomacy({ factionA: 1, factionB: 2, stance: 'peace', bypassLock: true });
  assert.equal(executeSpyAction(state, spy.id, 'sabotage', enemyBuilt.id).reason, 'not_hostile');
  assert.equal(executeSpyAction(state, spy.id, 'bribe', enemyFarUnit.id).reason, 'not_hostile');
  assert.equal(executeSpyAction(state, spy.id, 'steal_tech', 2).reason, 'not_hostile');

  // Switch to war
  game.civSetDiplomacy({ factionA: 1, factionB: 2, stance: 'war', bypassLock: true });

  // Uncompleted building rejected in sabotage
  const unbuiltRes = executeSpyAction(state, spy.id, 'sabotage', enemyUnbuilt.id);
  assert.equal(unbuiltRes.ok, false);
  assert.equal(unbuiltRes.reason, 'building_not_completed');

  // Out-of-range unit rejected unless ignoreRange: true
  const farRes = executeSpyAction(state, spy.id, 'bribe', enemyFarUnit.id);
  assert.equal(farRes.ok, false);
  assert.equal(farRes.reason, 'out_of_range');

  // Occupied transport & embarked passenger rejected in bribe
  const enemyTransport = spawnCivUnit(state, { factionId: 2, typeId: 'transport_ship', x: 21, y: 20 });
  const enemyPassenger = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 21.5, y: 20 });
  const emb = embarkUnitIntoTransport(state, enemyPassenger.id, enemyTransport.id);
  assert.equal(emb.ok, true);

  const bribeTransport = executeSpyAction(state, spy.id, 'bribe', enemyTransport.id);
  assert.equal(bribeTransport.ok, false);
  assert.equal(bribeTransport.reason, 'transport_occupied');

  const bribePassenger = executeSpyAction(state, spy.id, 'bribe', enemyPassenger.id);
  assert.equal(bribePassenger.ok, false);
  assert.equal(bribePassenger.reason, 'target_embarked');
});

test('scholar, iron_smith, bullock_cart, and merchant_truck are immune to daytime auto-gather hijacking', () => {
  const game = Game.create({
    seed: 503,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;
  state.timeOfDay = 0.5; // bright daytime

  const scholar = spawnCivUnit(state, { factionId: 1, typeId: 'scholar', x: 16, y: 16 });
  const smith = spawnCivUnit(state, { factionId: 1, typeId: 'iron_smith', x: 17, y: 16 });
  const bullock = spawnCivUnit(state, { factionId: 1, typeId: 'bullock_cart', x: 18, y: 16 });
  const truck = spawnCivUnit(state, { factionId: 1, typeId: 'merchant_truck', x: 19, y: 16 });

  for (let i = 0; i < 10; i++) {
    tickCivGathering(state);
  }

  for (const u of [scholar, smith, bullock, truck]) {
    assert.equal(u.targetResourceId, null, `${u.typeId} must not be hijacked by daytime auto-gather`);
    assert.equal(u.action, 'idle', `${u.typeId} should remain idle rather than auto-gathering`);
  }
});

test('wonder_colosseum adds +3 border radius bonus in rebuildCivTerritory', () => {
  const game = Game.create({
    seed: 504,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  // Keep only 1 civic_center centered at (30, 30)
  state.civBuildings = state.civBuildings.filter((b) => b.factionId === 1 && b.typeId === 'civic_center');
  state.civBuildings[0].x = 30;
  state.civBuildings[0].y = 30;
  state.civBuildings[0].completed = true;

  rebuildCivTerritory(state);
  const tilesBefore = state.civTerritory.filter((o) => o === 1).length;

  placeCivBuilding(state, { factionId: 1, typeId: 'wonder_colosseum', x: 30, y: 30, completed: true });
  rebuildCivTerritory(state);
  const tilesAfter = state.civTerritory.filter((o) => o === 1).length;

  assert.ok(
    tilesAfter > tilesBefore + 100,
    `wonder_colosseum (+3 border radius) should significantly expand territory (${tilesBefore} -> ${tilesAfter})`,
  );
});

test('saveMigrate sanitizes stockpile (incl. compute), transitDeliveries, unit formation, and civStats.tradeGoldEarned', () => {
  const game = Game.create({
    seed: 506,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const rawSave = game.state;
  rawSave.civFactions = [
    {
      id: 1,
      name: 'Blue',
      eraIndex: 6,
      stockpile: { wood: -5, food: NaN, stone: 10, gold: Infinity, iron: 'bad', oil: null, science: 20 },
      transitDeliveries: -3.7,
    },
  ];
  rawSave.civUnits = [
    { id: 10, factionId: 1, typeId: 'clubman', x: 10, y: 10, hp: 50, formation: 'invalid_shape' },
    { id: 11, factionId: 1, typeId: 'clubman', x: 12, y: 10, hp: 50, formation: 'wedge' },
  ];
  rawSave.civStats = {
    transitDeliveries: 5,
    tradeGoldEarned: -42,
  };

  const migrated = migrate(rawSave);
  const f1 = migrated.civFactions[0];
  assert.equal(f1.stockpile.wood, 0);
  assert.equal(f1.stockpile.food, 0);
  assert.equal(f1.stockpile.stone, 10);
  assert.equal(f1.stockpile.gold, 0);
  assert.equal(f1.stockpile.iron, 0);
  assert.equal(f1.stockpile.oil, 0);
  assert.equal(f1.stockpile.science, 20);
  assert.equal(f1.stockpile.compute, 0);
  assert.equal(f1.transitDeliveries, 0);

  assert.equal(migrated.civUnits[0].formation, 'box', 'Invalid unit formation must be sanitized to box');
  assert.equal(migrated.civUnits[1].formation, 'wedge', 'Valid unit formation must be preserved');
  assert.equal(migrated.civStats.tradeGoldEarned, 0, 'Negative tradeGoldEarned must be sanitized to 0');
});

test('tickCivDiplomacy cancels tradePact when a partner is eliminated, and disembark clamps destination range', () => {
  const game = Game.create({
    seed: 505,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 1 },
  });
  const state = game.state;

  // Establish peace & trade pact, then eliminate faction 2
  game.civSetDiplomacy({ factionA: 1, factionB: 2, stance: 'peace', bypassLock: true });
  const pactRes = toggleTradePact(state, 1, 2, true);
  assert.equal(pactRes.ok, true);

  state.civBuildings = state.civBuildings.filter((b) => b.factionId !== 2);
  state.civUnits = state.civUnits.filter((u) => u.factionId !== 2);

  state.tick = 60;
  tickCivDiplomacy(state);
  const rec = state.civDiplomacy['1:2'];
  assert.equal(rec.tradePact, false, 'Trade pact with eliminated faction must be cancelled');

  // Disembark clamps far-away destX/destY within BOARDING_RANGE + 2 of transport
  const transport = spawnCivUnit(state, { factionId: 1, typeId: 'transport_ship', x: 10, y: 10 });
  const passenger = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 11, y: 10 });
  assert.equal(embarkUnitIntoTransport(state, passenger.id, transport.id).ok, true);
  const disRes = disembarkTransport(state, transport.id, 60, 60);
  assert.equal(disRes.ok, true);
  assert.ok(
    Math.hypot(passenger.x - transport.x, passenger.y - transport.y) <= 10,
    `Disembarked passenger (${passenger.x}, ${passenger.y}) must be clamped near transport (10, 10)`,
  );
});

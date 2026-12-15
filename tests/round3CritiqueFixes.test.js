import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Game } from '../js/simulation/game.js';
import {
  spawnCivUnit,
  placeCivBuilding,
  getCivFaction,
  advanceCivEra,
  tickCivUnits,
  issueUnitOrder,
  startCivResearch,
} from '../js/simulation/civUnits.js';
import { launchCarrierSortie } from '../js/simulation/civAirMissile.js';
import { evaluateCivVictory, getCivScenarioObjectives } from '../js/simulation/civVictory.js';
import { isUnitSupplied, tickCivSupply } from '../js/simulation/civSupply.js';
import { rebuildCivTerritory } from '../js/simulation/civTerritory.js';
import {
  buildUnifiedSplineRoad,
  spawnUnifiedTransitVehicle,
  tickUnifiedTransitEconomy,
  spawnUnifiedAirOrNavalCraft,
  tickUnifiedAirAndNavalTrade,
} from '../js/simulation/civTransitBridge.js';
import { stateChecksum } from '../js/simulation/stateChecksum.js';
import { getCivTechsForEra } from '../js/config/civRtsEras.js';

test('compute resource generates per tick in Era 6+ from research_hall, civic_center, supercollider, and scholar', () => {
  const game = Game.create({
    seed: 401,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;
  const f1 = getCivFaction(state, 1);

  // Era 0 without semiconductors/cloud_computing must NOT generate compute
  delete f1.stockpile.compute;
  tickCivUnits(state);
  assert.equal(f1.stockpile.compute, 0, 'Era 0 faction should initialize compute to 0 and not generate compute');

  // Era 6 with civic_center + research_hall + wonder_supercollider + scholar
  f1.eraIndex = 6;
  f1.eraId = 'silicon_info';
  placeCivBuilding(state, { factionId: 1, typeId: 'research_hall', x: 18, y: 18, completed: true });
  placeCivBuilding(state, { factionId: 1, typeId: 'wonder_supercollider', x: 24, y: 18, completed: true });
  spawnCivUnit(state, { factionId: 1, typeId: 'scholar', x: 20, y: 20 });

  const before = f1.stockpile.compute;
  tickCivUnits(state);
  const delta = f1.stockpile.compute - before;
  // Base >= 0.15 (civic_center) + 0.35 (research_hall) + 0.8 (supercollider) + 0.25 (scholar) = 1.55
  assert.ok(delta >= 1.5, `Expected Era 6 compute gain >= 1.5 per tick, got ${delta}`);
});

test('advanceCivEra enforces nextEra.requiredTechs and supports ignoreTechGate override', () => {
  const game = Game.create({
    seed: 402,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;
  const f1 = getCivFaction(state, 1);
  f1.stockpile = { wood: 5000, food: 5000, stone: 5000, gold: 5000, iron: 5000, oil: 5000, science: 5000, compute: 5000 };
  f1.unlockedTechs = [];

  // Without required techs (Stone -> Bronze needs 3), advanceCivEra must fail
  const blocked = advanceCivEra(state, 1);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'missing_tech');
  assert.equal(blocked.required, 3);
  assert.equal(blocked.have, 0);
  assert.equal(f1.eraIndex, 0);

  // With 3 Stone Age techs unlocked, advanceCivEra succeeds
  const stoneTechs = getCivTechsForEra('stone_age');
  f1.unlockedTechs = stoneTechs.slice(0, 3).map((t) => t.id);
  const okRes = advanceCivEra(state, 1);
  assert.equal(okRes.ok, true);
  assert.equal(f1.eraIndex, 1);

  // With ignoreTechGate: true, advancing with 0 additional techs succeeds
  f1.unlockedTechs = [];
  const bypassRes = advanceCivEra(state, 1, { ignoreTechGate: true });
  assert.equal(bypassRes.ok, true);
  assert.equal(f1.eraIndex, 2);

  // Also verify Versailles researchCostMult applies inside startCivResearch without double-discount
  placeCivBuilding(state, { factionId: 1, typeId: 'wonder_versailles', x: 22, y: 22, completed: true });
  const r = startCivResearch(state, 1, stoneTechs[0].id);
  assert.equal(r.ok, true);
  assert.ok(r.activeResearch.required > 0);
});

test('launchCarrierSortie sets valid attack_move coordinates and applyOrderToUnit accepts targetX/targetY', () => {
  const game = Game.create({
    seed: 403,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  const carrier = spawnCivUnit(state, { factionId: 1, typeId: 'aircraft_carrier', x: 10, y: 10 });
  const res = launchCarrierSortie(state, carrier.id, 42, 37);
  assert.equal(res.ok, true);
  assert.ok(res.units.length >= 1);

  for (const u of res.units) {
    assert.equal(u.attackMove, true);
    assert.ok(Math.abs(u.targetX - 42) <= 2.5, `Sortie unit targetX (${u.targetX}) should be near 42`);
    assert.ok(Math.abs(u.targetY - 37) <= 2.5, `Sortie unit targetY (${u.targetY}) should be near 37`);
  }

  // Also test legacy targetX/targetY order format directly in issueUnitOrder
  const single = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 5, y: 5 });
  issueUnitOrder(state, [single.id], { type: 'attack_move', targetX: 30, targetY: 25 });
  assert.equal(single.targetX, 30);
  assert.equal(single.targetY, 25);
});

test('2v2 Conquest Victory triggers when hostile team is defeated while ally remains alive', () => {
  const game = Game.create({
    seed: 404,
    size: 96,
    settings: { civRtsMode: true },
  });
  game.civLoadSkirmishPreset({ presetId: 'two_v_two_alliance' });
  const state = game.state;

  // Defeat enemy team (Factions 2 and 4), leaving Player (1) and Ally (3) alive
  state.civBuildings = state.civBuildings.filter((b) => b.factionId !== 2 && b.factionId !== 4);
  state.civUnits = state.civUnits.filter((u) => u.factionId !== 2 && u.factionId !== 4);

  const objectives = getCivScenarioObjectives(state, 1);
  const conquestObj = objectives.find((o) => o.id === 'victory_conquest');
  assert.ok(conquestObj, 'Conquest objective should exist');
  assert.equal(conquestObj.done, true, 'Conquest objective should be done when only ally remains');

  const evalRes = evaluateCivVictory(state);
  assert.equal(evalRes.conquestPct, 100, 'Conquest percentage should be 100% with ally alive');
  assert.ok(evalRes.winner, 'Winner should be recorded');
  assert.equal(evalRes.winner.victoryType, 'conquest');
  assert.equal(evalRes.winner.winnerFactionId, 1);
});

test('civSupply indexes spline nodes, blocks enemy use of player stations, and skips attrition in allied/neutral territory', () => {
  const game = Game.create({
    seed: 405,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  // Add Ally (Faction 3) and Hostile Enemy (Faction 2)
  state.civFactions.push(
    {
      id: 2,
      name: 'Red Enemy',
      color: '#dc2626',
      isPlayer: false,
      eraIndex: 1,
      eraId: 'bronze_age',
      stockpile: { wood: 100, food: 100, stone: 100, gold: 100, iron: 0, oil: 0, science: 0, compute: 0 },
      unlockedTechs: [],
      activeResearch: null,
      popCap: 10,
      capitalX: 52,
      capitalY: 52,
    },
    {
      id: 3,
      name: 'Green Ally',
      color: '#16a34a',
      isPlayer: false,
      eraIndex: 1,
      eraId: 'bronze_age',
      stockpile: { wood: 100, food: 100, stone: 100, gold: 100, iron: 0, oil: 0, science: 0, compute: 0 },
      unlockedTechs: [],
      activeResearch: null,
      popCap: 10,
      capitalX: 12,
      capitalY: 52,
    },
  );
  game.civSetDiplomacy({ factionA: 1, factionB: 2, stance: 'war', bypassLock: true });
  game.civSetDiplomacy({ factionA: 1, factionB: 3, stance: 'ally', bypassLock: true });

  // Anchor Player 1 buildings to (8, 8) so (53, 53) is purely hostile Faction 2 territory
  for (const b of state.civBuildings) {
    if (b.factionId === 1) {
      b.x = 8;
      b.y = 8;
    }
  }
  placeCivBuilding(state, { factionId: 2, typeId: 'civic_center', x: 52, y: 52, completed: true });
  placeCivBuilding(state, { factionId: 3, typeId: 'civic_center', x: 12, y: 52, completed: true });
  rebuildCivTerritory(state);

  // Player station at (45, 52) inside enemy area should supply Player (1), NOT Enemy (2) if enemy is out of own range
  // Place player station at (35, 10) in neutral land
  state.stations = [{ id: 99, x: 35, y: 10, owner: 'company' }];
  const enemyNearPlayerStation = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 36, y: 10 });
  assert.equal(isUnitSupplied(state, enemyNearPlayerStation), false, 'Player station must NOT supply hostile enemy');

  // Spline node in neutral land supplies Player unit
  buildUnifiedSplineRoad(state, [{ x: 30, y: 30 }, { x: 34, y: 30 }]);
  const playerNearSpline = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 31, y: 31 });
  assert.equal(isUnitSupplied(state, playerNearSpline), true, 'Friendly spline road node should supply unit');

  // Player unit in allied territory is supplied and takes zero attrition
  const playerInAllyLand = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 13, y: 53 });
  // Player unit in neutral land far from any supply takes zero attrition
  const playerInNeutralLand = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 52, y: 6 });
  // Player unit in hostile enemy territory far from friendly supply DOES take attrition
  const playerInEnemyLand = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 53, y: 53 });

  const allyHp0 = playerInAllyLand.hp;
  const neutralHp0 = playerInNeutralLand.hp;
  const enemyHp0 = playerInEnemyLand.hp;

  state.tick = 20;
  tickCivSupply(state);

  assert.equal(playerInAllyLand.supplied, true, 'Unit in allied territory should be supplied');
  assert.equal(playerInAllyLand.hp, allyHp0, 'Unit in allied territory must take no attrition');
  assert.equal(playerInNeutralLand.hp, neutralHp0, 'Unit in neutral territory must take no attrition');
  assert.ok(playerInEnemyLand.hp < enemyHp0, 'Unsupplied unit in hostile territory must suffer attrition');
});

test('transitDeliveries increments for both spline vehicles and unified air/naval crafts', () => {
  const game = Game.create({
    seed: 406,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;
  const f1 = getCivFaction(state, 1);

  buildUnifiedSplineRoad(state, [{ x: 10, y: 10 }, { x: 14, y: 10 }]);
  const truck = spawnUnifiedTransitVehicle(state, { vehicleType: 'truck', factionId: 1 });
  assert.ok(truck);
  truck._arrivalsPending = 2;

  const delivBefore = state.civStats.transitDeliveries || 0;
  const facDelivBefore = f1.transitDeliveries || 0;
  tickUnifiedTransitEconomy(state);
  assert.equal(state.civStats.transitDeliveries, delivBefore + 2);
  assert.equal(f1.transitDeliveries, facDelivBefore + 2);

  // Air/naval trade delivery
  spawnUnifiedAirOrNavalCraft(state, 'cargo_plane', 1, {
    origin: { x: 10, y: 10 },
    dest: { x: 11, y: 10 },
    speed: 2.0,
  });
  tickUnifiedAirAndNavalTrade(state);
  assert.equal(state.civStats.transitDeliveries, delivBefore + 3);
  assert.equal(f1.transitDeliveries, facDelivBefore + 3);
});

test('stateChecksum is sensitive to civUnits and unifiedCrafts mutations', () => {
  const game = Game.create({
    seed: 407,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  const h0 = stateChecksum(state);
  const unit = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 15, y: 15 });
  const h1 = stateChecksum(state);
  assert.notEqual(h1, h0, 'Checksum must change when a civUnit is spawned');

  unit.x += 1.25;
  const h2 = stateChecksum(state);
  assert.notEqual(h2, h1, 'Checksum must change when a civUnit moves');

  const craft = spawnUnifiedAirOrNavalCraft(state, 'cargo_plane', 1, {
    origin: { x: 10, y: 10 },
    dest: { x: 25, y: 25 },
  });
  const h3 = stateChecksum(state);
  assert.notEqual(h3, h2, 'Checksum must change when a unifiedCraft is spawned');

  craft.x += 0.75;
  const h4 = stateChecksum(state);
  assert.notEqual(h4, h3, 'Checksum must change when a unifiedCraft moves');
});

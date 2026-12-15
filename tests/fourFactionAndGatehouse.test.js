import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Game } from '../js/simulation/game.js';
import {
  spawnCivUnit,
  placeCivBuilding,
  issueUnitOrder,
  getCivFaction,
} from '../js/simulation/civUnits.js';
import { getDiplomacyState, areFactionsHostile, tickCivDiplomacy } from '../js/simulation/civDiplomacy.js';
import { tickCivCombat } from '../js/simulation/civCombat.js';
import { tickCivRivalAi } from '../js/simulation/civRivalAi.js';
import { getGatehouseTransitEffect } from '../js/simulation/splineNet.js';
import { CIV_BUILDING_BY_ID } from '../js/config/civUnits.js';

test('two_v_two_alliance seeds 4 factions in 2v2 teams, respects alliances in combat, and shares trade bonuses', () => {
  const game = Game.create({
    seed: 301,
    size: 96,
    settings: { civRtsMode: true },
  });
  const res = game.civLoadSkirmishPreset({ presetId: 'two_v_two_alliance' });
  const state = game.state;

  assert.equal(res.ok, true);
  assert.equal(state.civFactions.length, 4);
  assert.equal(getDiplomacyState(state, 1, 3), 'alliance');
  assert.equal(getDiplomacyState(state, 2, 4), 'alliance');
  assert.equal(areFactionsHostile(state, 1, 3), false);
  assert.equal(areFactionsHostile(state, 2, 4), false);
  assert.equal(areFactionsHostile(state, 1, 2), true);
  assert.equal(areFactionsHostile(state, 3, 4), true);

  // Each of the 4 factions has a Civic Center, war_chariot, and spline segments
  for (let fid = 1; fid <= 4; fid++) {
    assert.ok(
      state.civBuildings.some((b) => b.factionId === fid && b.typeId === 'civic_center'),
      `Faction ${fid} should have a civic_center`,
    );
    assert.ok(
      state.civUnits.some((u) => u.factionId === fid && u.typeId === 'war_chariot'),
      `Faction ${fid} should have war_chariot`,
    );
  }
  assert.ok(state.splineNet.segments.some((s) => s.kind === 'road'));
  assert.ok(state.splineNet.segments.some((s) => s.kind === 'rail'));
  assert.ok(state.splineNet.vehicles.length >= 8);

  // Allied units (Blue 1 & Green 3) adjacent to each other must NOT attack each other
  const blueKnight = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 48, y: 48 });
  const greenAlly = spawnCivUnit(state, { factionId: 3, typeId: 'clubman', x: 48.6, y: 48 });
  const startBlueHp = blueKnight.hp;
  const startGreenHp = greenAlly.hp;

  for (let i = 0; i < 25; i++) {
    tickCivCombat(state);
  }
  assert.equal(blueKnight.hp, startBlueHp, 'Allied Green unit should not damage Blue unit');
  assert.equal(greenAlly.hp, startGreenHp, 'Allied Blue unit should not damage Green unit');

  // Hostile enemy (Red 2) adjacent to Blue 1 MUST engage
  const redEnemy = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 48.6, y: 48.4 });
  for (let i = 0; i < 30; i++) {
    tickCivCombat(state);
  }
  assert.ok(redEnemy.hp < redEnemy.maxHp || blueKnight.hp < startBlueHp, 'Hostile Red and Blue units should fight');

  // Allied trade bonus via tickCivDiplomacy at tick % 60 === 0
  const f1 = getCivFaction(state, 1);
  const f3 = getCivFaction(state, 3);
  const f1GoldBefore = f1.stockpile.gold;
  const f3GoldBefore = f3.stockpile.gold;
  state.tick = 60;
  const diploRes = tickCivDiplomacy(state);
  assert.equal(diploRes.processed, true);
  assert.ok(f1.stockpile.gold > f1GoldBefore, 'Player should gain allied trade gold');
  assert.ok(f3.stockpile.gold > f3GoldBefore, 'Allied Green faction should share trade gold');
});

test('four_kingdoms_ffa sets 4-way war and cleanly ticks all 3 AI kingdoms', () => {
  const game = Game.create({
    seed: 302,
    size: 96,
    settings: { civRtsMode: true },
  });
  const res = game.civLoadSkirmishPreset({ presetId: 'four_kingdoms_ffa' });
  const state = game.state;

  assert.equal(res.ok, true);
  assert.equal(state.civFactions.length, 4);

  for (let a = 1; a <= 4; a++) {
    for (let b = a + 1; b <= 4; b++) {
      assert.equal(getDiplomacyState(state, a, b), 'war', `Factions ${a} and ${b} should be at war`);
      assert.equal(areFactionsHostile(state, a, b), true);
    }
  }

  // Run AI ticks and full simulation steps across all 4 kingdoms
  for (let t = 0; t <= 80; t++) {
    state.tick = t;
    tickCivRivalAi(state);
    game.step();
  }

  // Verify AI factions (2, 3, 4) actively researched or queued/trained units while remaining at war
  let aiHasResearchOrTraining = false;
  for (let fid = 2; fid <= 4; fid++) {
    const f = getCivFaction(state, fid);
    const hasResearch = Boolean(f.activeResearch || (f.unlockedTechs && f.unlockedTechs.length > 0));
    const hasQueue = state.civBuildings.some(
      (b) => b.factionId === fid && Array.isArray(b.trainQueue) && b.trainQueue.length > 0,
    );
    if (hasResearch || hasQueue) aiHasResearchOrTraining = true;
    assert.equal(getDiplomacyState(state, 1, fid), 'war', `FFA war with faction ${fid} should remain active`);
  }
  assert.equal(aiHasResearchOrTraining, true, 'AI factions should advance research/training in FFA');
});

test('gatehouse boosts allied speed (+15%), slows hostile units (0.55x), and fires defensive arrow volleys', () => {
  assert.ok(CIV_BUILDING_BY_ID.gatehouse, 'gatehouse building definition must exist');

  const game = Game.create({
    seed: 303,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  // Add second hostile faction (Red 2)
  state.civFactions.push({
    id: 2,
    name: 'Red Armada',
    color: '#dc2626',
    isPlayer: false,
    eraIndex: 2,
    eraId: 'bronze_age',
    stockpile: { wood: 200, food: 200, stone: 200, gold: 200, iron: 0, oil: 0, science: 0, compute: 0 },
    unlockedTechs: [],
    activeResearch: null,
    popCap: 10,
    capitalX: 50,
    capitalY: 50,
  });

  // Place completed Blue gatehouse at (20, 20) -> center (21, 21)
  const gate = placeCivBuilding(state, {
    factionId: 1,
    typeId: 'gatehouse',
    x: 20,
    y: 20,
    completed: true,
  });
  assert.ok(gate);

  // Check getGatehouseTransitEffect directly
  const allyEff = getGatehouseTransitEffect(state, 21, 21, 1);
  assert.equal(allyEff.relation, 'allied');
  assert.equal(allyEff.speedMult, 1.15);

  const enemyEff = getGatehouseTransitEffect(state, 21, 21, 2);
  assert.equal(enemyEff.relation, 'hostile');
  assert.equal(enemyEff.speedMult, 0.55);

  const farEff = getGatehouseTransitEffect(state, 50, 50, 1);
  assert.equal(farEff.relation, 'none');
  assert.equal(farEff.speedMult, 1.0);

  // Movement test (allied): Blue chariot passing through gatehouse aura vs off-gatehouse control
  const allyChariot = spawnCivUnit(state, { factionId: 1, typeId: 'war_chariot', x: 18, y: 22.5 });
  const controlChariot = spawnCivUnit(state, { factionId: 1, typeId: 'war_chariot', x: 18, y: 45 });
  issueUnitOrder(state, [allyChariot.id], { type: 'move', x: 25, y: 22.5 });
  issueUnitOrder(state, [controlChariot.id], { type: 'move', x: 25, y: 45 });

  for (let i = 0; i < 20; i++) {
    game.step();
  }

  assert.ok(
    allyChariot.x > controlChariot.x + 0.1,
    `Allied chariot (${allyChariot.x}) should outpace control (${controlChariot.x}) via gatehouse +15% boost`,
  );

  // Movement & defense test (hostile): Red unit near gatehouse vs Red control far from gatehouse
  const hostileNear = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 18.5, y: 18.5 });
  const hostileControl = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 18.5, y: 55 });
  issueUnitOrder(state, [hostileNear.id], { type: 'move', x: 25, y: 18.5 });
  issueUnitOrder(state, [hostileControl.id], { type: 'move', x: 25, y: 55 });

  const hostileStartHp = hostileNear.hp;

  for (let i = 0; i < 30; i++) {
    game.step();
  }
  assert.ok(
    hostileNear.x < hostileControl.x - 0.5,
    `Hostile unit (${hostileNear.x}) should be slowed vs control (${hostileControl.x}) by gatehouse 0.55x`,
  );
  assert.ok(
    hostileNear.hp < hostileStartHp || hostileNear.action === 'dead',
    'Gatehouse defensive arrow volleys should damage hostile units in range',
  );
});

test('lockedDiplomacy rejects stance changes unless bypassLock is passed, and eliminated factions neither earn revenue nor resurrect', () => {
  const game = Game.create({
    seed: 304,
    size: 96,
    settings: { civRtsMode: true },
  });
  game.civLoadSkirmishPreset({ presetId: 'two_v_two_alliance' });
  const state = game.state;

  // Locked diplomacy should reject standard stance changes
  const blocked = game.civSetDiplomacy({ factionA: 1, factionB: 2, stance: 'ally' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'diplomacy_locked');
  assert.equal(getDiplomacyState(state, 1, 2), 'war');

  // Bypass flag allows explicit override
  const overridden = game.civSetDiplomacy({ factionA: 1, factionB: 2, stance: 'peace', bypassLock: true });
  assert.equal(overridden.ok, true);
  assert.equal(getDiplomacyState(state, 1, 2), 'peace');

  // Eliminate faction 4 completely (0 buildings, 0 units)
  state.civBuildings = state.civBuildings.filter((b) => b.factionId !== 4);
  state.civUnits = state.civUnits.filter((u) => u.factionId !== 4);
  const f4 = getCivFaction(state, 4);
  const f1 = getCivFaction(state, 1);
  const f4GoldBefore = f4.stockpile.gold;
  const f1GoldBefore = f1.stockpile.gold;

  // Spawn an air craft owned by dead faction 4 with short route
  game.spawnUnifiedAirOrNavalCraft('cargo_plane', 4, {
    origin: { x: 10, y: 10 },
    dest: { x: 12, y: 10 },
    speed: 2.0,
  });

  // Trigger rival AI & simulation ticks
  for (let i = 0; i < 40; i++) {
    state.tick = i * 20;
    tickCivRivalAi(state);
    game.step();
  }

  assert.equal(f4.stockpile.gold, f4GoldBefore, 'Eliminated faction 4 must not earn transit/craft gold');
  assert.equal(
    state.civBuildings.filter((b) => b.factionId === 4).length,
    0,
    'Eliminated faction 4 must not resurrect buildings via rival AI',
  );
  assert.equal(
    state.civUnits.filter((u) => u.factionId === 4).length,
    0,
    'Eliminated faction 4 must not resurrect units via rival AI',
  );
  assert.ok(f1.stockpile.gold >= f1GoldBefore, 'Player gold should remain valid and uncorrupted');

  // Verify object-arg civSetStance and civSetFormation work cleanly
  const playerUnits = state.civUnits.filter((u) => u.factionId === 1 && u.action !== 'dead').map((u) => u.id);
  assert.ok(playerUnits.length > 0);
  assert.ok(game.civSetStance({ unitIds: playerUnits, stance: 'defensive' }) > 0);
  assert.ok(game.civSetFormation({ unitIds: playerUnits, formation: 'wedge' }) > 0);
});

test('eliminated rival faction never sends tribute or mutates diplomacy, while active rival spawns unified crafts & bridges', () => {
  const game = Game.create({
    seed: 305,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  // Add Rival Faction 2 (eliminated: 0 buildings, 0 units, 500 gold, non-locked war)
  state.civFactions.push({
    id: 2,
    name: 'Dead Kingdom',
    color: '#dc2626',
    isPlayer: false,
    eraIndex: 2,
    eraId: 'bronze_age',
    stockpile: { wood: 200, food: 500, stone: 200, gold: 500, iron: 0, oil: 0, science: 0, compute: 0 },
    unlockedTechs: [],
    activeResearch: null,
    popCap: 10,
    capitalX: 12,
    capitalY: 12,
  });

  // Add Active Rival Faction 3 (era 2, completed shipyard + market)
  state.civFactions.push({
    id: 3,
    name: 'Maritime League',
    color: '#16a34a',
    isPlayer: false,
    eraIndex: 2,
    eraId: 'bronze_age',
    stockpile: { wood: 800, food: 400, stone: 400, gold: 400, iron: 100, oil: 0, science: 0, compute: 0 },
    unlockedTechs: ['sailing', 'trade_routes'],
    activeResearch: null,
    popCap: 20,
    capitalX: 50,
    capitalY: 20,
  });

  // Give Faction 1 a strong army so evaluateRivalDiplomacy would trigger tribute if Faction 2 were alive
  for (let i = 0; i < 6; i++) {
    spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 10 + i, y: 10 });
  }
  // Move Faction 1's civic_center to (10, 20) so the water channel (x=28..32) separates Faction 3 (50,20) and Faction 1 (10,20)
  for (const b of state.civBuildings) {
    if (b.factionId === 1 && b.typeId === 'civic_center') {
      b.x = 10;
      b.y = 20;
    }
  }

  // Place completed civic_center, shipyard, market, and equal military for Faction 3 so it doesn't send tribute
  placeCivBuilding(state, { factionId: 3, typeId: 'civic_center', x: 50, y: 20, completed: true });
  placeCivBuilding(state, { factionId: 3, typeId: 'shipyard', x: 46, y: 20, completed: true });
  placeCivBuilding(state, { factionId: 3, typeId: 'market', x: 52, y: 24, completed: true });
  for (let i = 0; i < 6; i++) {
    spawnCivUnit(state, { factionId: 3, typeId: 'clubman', x: 50 + i, y: 26 });
  }

  // Paint a water channel between Faction 3 (x=50, y=20) and Faction 1 (x=10, y=20)
  for (let y = 15; y <= 25; y++) {
    for (let x = 28; x <= 32; x++) {
      const tile = state.map.tiles[y * state.map.width + x];
      if (tile) {
        tile.terrain = 'water';
        tile.isWater = true;
      }
    }
  }

  // Ensure diplomacy is unlocked and at war
  state.civDiplomacy = state.civDiplomacy || {};
  state.civDiplomacy.locked = false;
  game.civSetDiplomacy({ factionA: 1, factionB: 2, stance: 'war', bypassLock: true });
  game.civSetDiplomacy({ factionA: 1, factionB: 3, stance: 'war', bypassLock: true });

  const f1GoldBefore = getCivFaction(state, 1).stockpile.gold;
  const f2GoldBefore = getCivFaction(state, 2).stockpile.gold;

  // Tick at 60 and 120 (AI_DIPLOMACY_INTERVAL = 60, AI_TICK_INTERVAL = 20)
  state.tick = 60;
  tickCivRivalAi(state);
  state.tick = 120;
  tickCivRivalAi(state);

  // Eliminated Faction 2 must NOT send tribute or mutate diplomacy
  assert.equal(getCivFaction(state, 2).stockpile.gold, f2GoldBefore, 'Eliminated faction 2 must not spend gold on tribute');
  assert.equal(getCivFaction(state, 1).stockpile.gold, f1GoldBefore, 'Player must not receive tribute from eliminated faction 2');
  assert.equal(getDiplomacyState(state, 1, 2), 'war', 'Eliminated faction 2 diplomacy must remain unchanged');

  // Active Faction 3 should spawn unified craft(s) (cargo_ship from shipyard) and build a spline bridge across water
  const f3Crafts = (state.civRts?.unifiedCrafts || []).filter((c) => c.factionId === 3);
  const f3Vehicles = (state.splineNet?.vehicles || []).filter((v) => v.factionId === 3);
  assert.ok(
    f3Crafts.length + f3Vehicles.length >= 1,
    'Active rival AI with completed shipyard/market should spawn unified transit/trade crafts',
  );
  assert.ok(
    f3Crafts.some((c) => c.craftType === 'cargo_ship'),
    'Active rival AI with completed shipyard in era 2 should spawn cargo_ship',
  );
  assert.ok(
    (state.splineNet?.segments || []).some((s) => s.isBridge),
    'Active rival AI separated by water from raid target should build a spline bridge',
  );
});

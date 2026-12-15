/**
 * End-to-end QA suite for Civ+RTS mode:
 * - Bootstrap & starting settlement
 * - AoE gathering & Civic Center drop-off
 * - Building construction & housing expansion
 * - Day/night villager sleep & dawn wake-up routine
 * - Individual citizen transit boarding & disembarking
 * - Tech research, era advancement (Stone -> Bronze -> Modern -> AI Singularity), unit training & combat
 * - Procedural animation kinematics (computeUnitPose)
 * - Save/load round-trip & Classic mode isolation
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { CIV_ERAS, CIV_TECH_BY_ID, getCivTechsForEra } from '../js/config/civRtsEras.js';
import { CIV_BUILDING_BY_ID } from '../js/config/civUnits.js';
import {
  getCivFaction,
  placeCivBuilding,
  spawnCivUnit,
  tickCivUnits,
} from '../js/simulation/civUnits.js';
import { getDayHour, getDayCycleTicks } from '../js/simulation/dayCycle.js';
import {
  rebuildTransitReachability,
  tickCivTransitCommutes,
  boardCitizensOntoVehicle,
  disembarkCitizensFromVehicle,
} from '../js/simulation/civTransitBridge.js';
import {
  getUnitCounterMultiplier,
  tickCivCombat,
} from '../js/simulation/civCombat.js';
import {
  createCivSpatialHash,
  rebuildCivSpatialHash,
} from '../js/simulation/civSpatialHash.js';
import { computeUnitPose } from '../js/renderer/civAnim.js';

function createCivGame(seed = 42) {
  return Game.create({
    seed,
    width: 64,
    height: 64,
    settings: { ...CIV_RTS_MODE_SETTINGS },
  });
}

/** Compute a tick index within the day cycle that yields `targetHour` (tick 0 = 07:00). */
function tickForHour(state, targetHour, dayOffset = 0) {
  const cycleTicks = getDayCycleTicks(state);
  const offsetHours = (((targetHour - 7.0) % 24) + 24) % 24;
  return dayOffset * cycleTicks + Math.round((offsetHours / 24) * cycleTicks);
}

/** Recursively research `techId` and any missing prerequisites in dependency order. */
function unlockTechWithPrereqs(game, factionId, techId) {
  const faction = getCivFaction(game.state, factionId);
  if (faction.unlockedTechs.includes(techId)) return;

  const tech = CIV_TECH_BY_ID[techId];
  expect(tech).toBeDefined();

  const prereqs = Array.isArray(tech.prereqs) ? tech.prereqs : [];
  for (const pre of prereqs) {
    unlockTechWithPrereqs(game, factionId, pre);
  }

  const res = game.civResearch(techId, factionId);
  expect(res.ok).toBe(true);
  for (let i = 0; i < 600 && faction.activeResearch; i++) {
    faction.activeResearch.progress += 25;
    tickCivUnits(game.state);
  }
  expect(faction.unlockedTechs).toContain(techId);
}

describe('Civ+RTS full loop QA', () => {
  test('1. Bootstrap & starting state spawns player core, 6 housed villagers, 6 resource types, and rival civ(s)', () => {
    const game = createCivGame(42);
    const { state } = game;

    expect(state.settings.civRtsMode).toBe(true);
    expect(Array.isArray(state.civFactions)).toBe(true);
    expect(state.civFactions.length).toBeGreaterThanOrEqual(2);

    const player = state.civFactions.find((f) => f.isPlayer);
    const rivals = state.civFactions.filter((f) => !f.isPlayer);
    expect(player).toBeDefined();
    expect(rivals.length).toBeGreaterThanOrEqual(1);

    const playerBuildings = state.civBuildings.filter((b) => b.factionId === player.id);
    const playerCC = playerBuildings.find((b) => b.typeId === 'civic_center');
    const playerHuts = playerBuildings.filter((b) => b.typeId === 'mud_hut');
    expect(playerCC).toBeDefined();
    expect(playerCC.completed).toBe(true);
    expect(playerHuts).toHaveLength(2);

    const playerVillagers = state.civUnits.filter(
      (u) => u.factionId === player.id && u.typeId === 'villager',
    );
    expect(playerVillagers).toHaveLength(6);
    for (const v of playerVillagers) {
      expect(v.homeBuildingId).not.toBeNull();
    }

    const resourceTypes = new Set(state.civResources.map((r) => r.type));
    for (const requiredType of ['wood', 'food', 'stone', 'gold', 'iron', 'oil']) {
      expect(resourceTypes.has(requiredType)).toBe(true);
    }

    const rival = rivals[0];
    const rivalCC = state.civBuildings.find(
      (b) => b.factionId === rival.id && b.typeId === 'civic_center',
    );
    expect(rivalCC).toBeDefined();
  });

  test('2. AoE gathering & Civic Center drop-off increases wood/food stockpile and fires floating events', () => {
    const game = createCivGame(42);
    const { state } = game;
    const player = getCivFaction(state, 1);

    const initialWood = player.stockpile.wood;
    const initialFood = player.stockpile.food;

    const observedActions = new Set();
    let sawFloatingDeposit = false;

    for (let i = 0; i < 260; i++) {
      game.step();
      for (const u of state.civUnits) {
        if (u.factionId === 1 && u.typeId === 'villager') {
          observedActions.add(u.action);
        }
      }
      if (Array.isArray(state.civFloatingEvents) && state.civFloatingEvents.length > 0) {
        sawFloatingDeposit = true;
      }
      if (
        player.stockpile.wood > initialWood &&
        player.stockpile.food > initialFood &&
        observedActions.has('haul') &&
        sawFloatingDeposit
      ) {
        break;
      }
    }

    expect(observedActions.has('chop') || observedActions.has('forage')).toBe(true);
    expect(observedActions.has('haul')).toBe(true);
    expect(player.stockpile.wood).toBeGreaterThan(initialWood);
    expect(player.stockpile.food).toBeGreaterThan(initialFood);
    expect(sawFloatingDeposit).toBe(true);
  });

  test('3. Building & housing expansion deducts resources, hammers to completion, and raises popCap & housing', () => {
    const game = createCivGame(42);
    const { state } = game;
    const player = getCivFaction(state, 1);

    const popBefore = game.civPopStats(1);
    const woodBefore = player.stockpile.wood;
    const hutCost = CIV_BUILDING_BY_ID.mud_hut.cost;
    const cc = state.civBuildings.find((b) => b.factionId === 1 && b.typeId === 'civic_center');

    const buildX = Math.max(2, Math.min(state.map.width - 4, cc.x + 4));
    const buildY = Math.max(2, Math.min(state.map.height - 4, cc.y));

    const idleVillager = state.civUnits.find((u) => u.factionId === 1 && u.typeId === 'villager');
    idleVillager.action = 'idle';
    idleVillager.targetResourceId = null;
    idleVillager.x = buildX - 0.5;
    idleVillager.y = buildY;

    const buildRes = game.civBuild('mud_hut', buildX, buildY);
    expect(buildRes.ok).toBe(true);
    expect(buildRes.building).toBeDefined();
    expect(buildRes.building.completed).toBe(false);
    expect(player.stockpile.wood).toBe(woodBefore - (hutCost.wood || 0));

    let sawBuildAction = false;
    for (let i = 0; i < 200 && !buildRes.building.completed; i++) {
      game.step();
      if (state.civUnits.some((u) => u.factionId === 1 && u.action === 'build')) {
        sawBuildAction = true;
      }
    }

    expect(sawBuildAction).toBe(true);
    expect(buildRes.building.completed).toBe(true);

    const popAfter = game.civPopStats(1);
    expect(popAfter.popCap).toBe(popBefore.popCap + CIV_BUILDING_BY_ID.mud_hut.popCap);
    const totalHousingSlots = state.civBuildings
      .filter((b) => b.factionId === 1 && b.completed)
      .reduce((acc, b) => acc + (CIV_BUILDING_BY_ID[b.typeId]?.residents || 0), 0);
    expect(totalHousingSlots).toBeGreaterThanOrEqual(popAfter.population + CIV_BUILDING_BY_ID.mud_hut.residents);
  });

  test('4. Day/night routine sends non-ordered villagers home to sleep at night and wakes them at dawn', () => {
    const game = createCivGame(42);
    const { state } = game;

    for (const u of state.civUnits) {
      if (u.factionId === 1 && u.typeId === 'villager') {
        u.playerOrdered = false;
        const home = state.civBuildings.find((b) => b.id === u.homeBuildingId);
        if (home) {
          u.x = home.x + 0.5;
          u.y = home.y + 0.5;
        }
      }
    }

    // Jump to late night (hour >= 21.5)
    state.tick = tickForHour(state, 21.8, 0);
    expect(getDayHour(state)).toBeGreaterThanOrEqual(21.5);

    let sleepersAtNight = 0;
    for (let i = 0; i < 40; i++) {
      game.step();
      sleepersAtNight = state.civUnits.filter(
        (u) => u.factionId === 1 && u.action === 'sleep' && u.insideBuildingId != null,
      ).length;
      if (sleepersAtNight >= 4) break;
    }
    expect(sleepersAtNight).toBeGreaterThan(0);

    // Advance to dawn/morning (07:00 next day)
    state.tick = tickForHour(state, 7.0, 1);
    for (let i = 0; i < 15; i++) {
      game.step();
    }

    const stillSleeping = state.civUnits.filter(
      (u) => u.factionId === 1 && (u.action === 'sleep' || u.insideBuildingId != null),
    );
    expect(stillSleeping).toHaveLength(0);
  });

  test('5. Real individual passenger transit boarding & disembarking tracks passengerIds and transitDeliveries', () => {
    const game = createCivGame(42);
    const { state } = game;

    // Morning commute window (07:30)
    state.tick = tickForHour(state, 7.5, 0);

    const home = placeCivBuilding(state, { factionId: 1, typeId: 'mud_hut', x: 8, y: 8, completed: true });
    const work = placeCivBuilding(state, { factionId: 1, typeId: 'lumber_camp', x: 38, y: 8, completed: true });

    const stA = { id: 9001, name: 'Origin Stop', x: 10, y: 8, kinds: { bus: true }, waitingCitizenIds: [] };
    const stB = { id: 9002, name: 'Dest Stop', x: 36, y: 8, kinds: { bus: true }, waitingCitizenIds: [] };
    state.stations.push(stA, stB);

    const bus = {
      id: 9101,
      kind: 'road',
      cargoId: 'PASS',
      capacity: 20,
      passengerIds: [],
      orders: [{ stationId: stA.id, full: false }, { stationId: stB.id, full: false }],
    };
    state.vehicles.push(bus);

    const commuter = spawnCivUnit(state, {
      factionId: 1,
      typeId: 'villager',
      x: 9.0,
      y: 8.5,
      homeBuildingId: home.id,
    });
    commuter.workBuildingId = work.id;
    commuter.playerOrdered = false;
    commuter.targetResourceId = null;

    rebuildTransitReachability(state);

    for (let i = 0; i < 80; i++) {
      tickCivTransitCommutes(state);
      tickCivUnits(state);
      if (commuter.action === 'wait_transit') break;
    }

    expect(commuter.action).toBe('wait_transit');
    expect(stA.waitingCitizenIds).toContain(commuter.id);

    const boarded = boardCitizensOntoVehicle(state, bus, stA);
    expect(boarded).toBeGreaterThanOrEqual(1);
    expect(bus.passengerIds).toContain(commuter.id);
    expect(commuter.action).toBe('riding');
    expect(stA.waitingCitizenIds).not.toContain(commuter.id);

    const deliveriesBefore = state.civStats?.transitDeliveries || 0;
    const disembarked = disembarkCitizensFromVehicle(state, bus, stB);
    expect(disembarked).toBeGreaterThanOrEqual(1);
    expect(bus.passengerIds).not.toContain(commuter.id);
    expect(commuter.action).toBe('walk');
    expect(commuter.targetX).toBeCloseTo(work.x + work.w * 0.5, 1);
    expect(state.civStats.transitDeliveries).toBeGreaterThan(deliveriesBefore);
  });

  test('6. Research, era advancement (Stone -> Bronze -> Modern -> AI Singularity), unit training & combat', () => {
    const game = createCivGame(42);
    const { state } = game;
    const player = getCivFaction(state, 1);

    player.stockpile = {
      wood: 200000,
      food: 200000,
      stone: 200000,
      gold: 200000,
      iron: 200000,
      oil: 200000,
      science: 200000,
      compute: 200000,
    };

    placeCivBuilding(state, { factionId: 1, typeId: 'mud_hut', x: 14, y: 14, completed: true });
    placeCivBuilding(state, { factionId: 1, typeId: 'mud_hut', x: 16, y: 14, completed: true });

    // Advance from Stone Age (0) -> Bronze Age (1) -> ... -> Modern (5) -> ... -> AI Singularity (7)
    for (let eraIdx = 0; eraIdx < CIV_ERAS.length - 1; eraIdx++) {
      const era = CIV_ERAS[eraIdx];
      const techs = getCivTechsForEra(era.id);
      for (const tech of techs) {
        unlockTechWithPrereqs(game, 1, tech.id);
      }
      const adv = game.civAdvanceEra(1);
      expect(adv.ok).toBe(true);
      expect(player.eraIndex).toBe(eraIdx + 1);
    }

    expect(player.eraIndex).toBe(7);
    expect(player.eraId).toBe('ai_singularity');

    // Unlock AI Singularity drone hangar & drone swarm techs
    unlockTechWithPrereqs(game, 1, 'autonomous_robotics_fabs');
    unlockTechWithPrereqs(game, 1, 'orbital_drone_swarms');

    const stable = placeCivBuilding(state, { factionId: 1, typeId: 'chariot_stable', x: 18, y: 18, completed: true });
    const factory = placeCivBuilding(state, { factionId: 1, typeId: 'siege_tank_factory', x: 22, y: 18, completed: true });
    const hangar = placeCivBuilding(state, { factionId: 1, typeId: 'drone_hangar', x: 26, y: 18, completed: true });

    expect(game.civTrain(stable.id, 'war_chariot').ok).toBe(true);
    expect(game.civTrain(factory.id, 'battle_tank').ok).toBe(true);
    expect(game.civTrain(hangar.id, 'autonomous_drone').ok).toBe(true);

    for (let i = 0; i < 450; i++) {
      tickCivUnits(state);
      const types = new Set(state.civUnits.filter((u) => u.factionId === 1).map((u) => u.typeId));
      if (types.has('war_chariot') && types.has('battle_tank') && types.has('autonomous_drone')) break;
    }

    const chariot = state.civUnits.find((u) => u.factionId === 1 && u.typeId === 'war_chariot');
    const tank = state.civUnits.find((u) => u.factionId === 1 && u.typeId === 'battle_tank');
    const drone = state.civUnits.find((u) => u.factionId === 1 && u.typeId === 'autonomous_drone');
    expect(chariot).toBeDefined();
    expect(tank).toBeDefined();
    expect(drone).toBeDefined();

    // Counter multipliers
    expect(getUnitCounterMultiplier('war_chariot', 'ranged')).toBeGreaterThan(1.0);
    expect(getUnitCounterMultiplier('battle_tank', 'infantry')).toBeGreaterThan(1.0);
    expect(getUnitCounterMultiplier('autonomous_drone', 'armor')).toBeGreaterThan(1.0);

    // Direct combat against rival unit + rival building
    const rival = state.civFactions.find((f) => !f.isPlayer);
    const enemyUnit = spawnCivUnit(state, { factionId: rival.id, typeId: 'clubman', x: 40, y: 40 });
    const enemyHut = placeCivBuilding(state, { factionId: rival.id, typeId: 'mud_hut', x: 42, y: 40, completed: true });
    const initialHutHp = enemyHut.hp;

    chariot.x = 37; chariot.y = 40; chariot.attackCooldown = 0;
    tank.x = 36; tank.y = 40; tank.attackCooldown = 0;
    drone.x = 36.5; drone.y = 39; drone.attackCooldown = 0;

    const hash = createCivSpatialHash();
    let sawProjectile = false;
    let enemyUnitDied = false;
    let enemyBuildingDamagedOrCaptured = false;

    // Order tank & drone to siege enemyHut once enemyUnit falls
    let orderedBuildingAttack = false;
    for (let i = 0; i < 220; i++) {
      if (enemyUnitDied && !orderedBuildingAttack) {
        game.civOrder([tank.id, drone.id], { type: 'attack', buildingId: enemyHut.id });
        orderedBuildingAttack = true;
      }
      rebuildCivSpatialHash(hash, state.civUnits);
      tickCivCombat(state, hash);
      tickCivUnits(state);
      if (state.civProjectiles.length > 0) sawProjectile = true;
      if (enemyUnit.action === 'dead' || enemyUnit.hp <= 0) enemyUnitDied = true;
      if (enemyHut.hp < initialHutHp || enemyHut.factionId === 1) {
        enemyBuildingDamagedOrCaptured = true;
      }
      if (sawProjectile && enemyUnitDied && enemyBuildingDamagedOrCaptured && (enemyHut.hp <= 0 || enemyHut.factionId === 1)) {
        break;
      }
    }

    expect(sawProjectile).toBe(true);
    expect(enemyUnitDied).toBe(true);
    expect(enemyBuildingDamagedOrCaptured).toBe(true);
  });

  test('7. Procedural animation kinematics (computeUnitPose) returns finite poses across all actions and unit types', () => {
    const unitTypes = ['villager', 'war_chariot', 'battle_tank', 'autonomous_drone'];
    const actions = ['walk', 'chop', 'mine', 'build', 'haul', 'attack', 'dead'];

    for (const typeId of unitTypes) {
      for (const action of actions) {
        for (const tick of [0, 7, 15, 29]) {
          const pose = computeUnitPose({ typeId, action, dir: 2, animTick: tick }, tick);
          expect(pose).toBeDefined();
          for (const [, v] of Object.entries(pose)) {
            if (typeof v === 'number') {
              expect(Number.isFinite(v)).toBe(true);
            }
          }
        }
      }
    }

    const chariotWalk = computeUnitPose({ typeId: 'war_chariot', action: 'walk', dir: 1, animTick: 10 }, 10);
    expect(chariotWalk.wheelAngle).toBeGreaterThan(0);

    const tankAttack = computeUnitPose({ typeId: 'battle_tank', action: 'attack', dir: 2, animTick: 5 }, 5);
    expect(Number.isFinite(tankAttack.turretAngle)).toBe(true);

    const droneWalk = computeUnitPose({ typeId: 'autonomous_drone', action: 'walk', dir: 3, animTick: 12 }, 12);
    expect(droneWalk.thrusterGlow).toBeGreaterThan(0);
  });

  test('8. Save/load round-trip preserves Civ+RTS state without transient caches & Classic mode has zero Civ+RTS overhead', () => {
    const game = createCivGame(42);
    for (let i = 0; i < 20; i++) game.step();

    const json = game.serialize();
    expect(json).not.toContain('"_civSpatialHash"');
    expect(json).not.toContain('"_civTransitGraph"');

    const loaded = Game.deserialize(json);
    expect(loaded.state.settings.civRtsMode).toBe(true);
    expect(loaded.state.civFactions.length).toBe(game.state.civFactions.length);
    expect(loaded.state.civUnits.length).toBe(game.state.civUnits.length);
    expect(loaded.state.civBuildings.length).toBe(game.state.civBuildings.length);
    expect(loaded.state.civResources.length).toBe(game.state.civResources.length);

    const classic = Game.create({
      seed: 42,
      width: 64,
      height: 64,
      settings: { civRtsMode: false },
    });
    for (let i = 0; i < 20; i++) classic.step();

    expect(Boolean(classic.state.settings.civRtsMode)).toBe(false);
    expect(classic.state.civFactions?.length || 0).toBe(0);
    expect(classic.state.civUnits?.length || 0).toBe(0);
    expect(classic.state.civBuildings?.length || 0).toBe(0);
  });
});

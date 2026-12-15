/**
 * Wave 5-8 expanded regression suite:
 * - Naval & air units + Singularity Core config & procedural kinematics
 * - Formations (wedge/box/line) & stances (stand_ground)
 * - Military supply & Transit Station/Depot logistics
 * - Diplomacy, trade pacts, and 4-path victory (Singularity Core)
 * - Building placement validation (water rejection & footprint overlap rejection)
 * - Layer 3 continuous steering (A* water detour + string-pulling + local separation)
 * - Layer 2 free-form cubic Bezier spline road/rail graph, routing, articulated vehicles & save/load
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { CIV_UNIT_BY_ID, CIV_BUILDING_BY_ID } from '../js/config/civUnits.js';
import {
  getCivFaction,
  placeCivBuilding,
  spawnCivUnit,
} from '../js/simulation/civUnits.js';
import { tickCivCombat } from '../js/simulation/civCombat.js';
import { getSplineVehicleWorldPos, tickSplineVehicles } from '../js/simulation/splineVehicles.js';
import { tickSplineCitizenTransit } from '../js/simulation/civTransitBridge.js';
import { migrate } from '../js/simulation/saveMigrate.js';
import { CIV_SFX_KINDS, playCivSfx } from '../js/audio/civSfx.js';
import { tickCivSupply, isUnitSupplied } from '../js/simulation/civSupply.js';
import {
  getDiplomacyState,
  areFactionsHostile,
  tickCivDiplomacy,
} from '../js/simulation/civDiplomacy.js';
import { evaluateCivVictory } from '../js/simulation/civVictory.js';
import { findCivUnitPath } from '../js/simulation/civPathfinder.js';
import { applyLocalSeparationPass } from '../js/simulation/civSteering.js';
import {
  createCivSpatialHash,
  rebuildCivSpatialHash,
} from '../js/simulation/civSpatialHash.js';
import { findSplinePath } from '../js/simulation/splinePathfinder.js';
import { computeUnitPose } from '../js/renderer/civAnim.js';

function createCivGame(seed = 42) {
  return Game.create({
    seed,
    width: 64,
    height: 64,
    settings: { ...CIV_RTS_MODE_SETTINGS },
  });
}

describe('Wave 5-8: Hybrid Spline, Steering, Naval/Air, Supply, Diplomacy & Victory', () => {
  test('1. Naval & air units + Singularity Core exist in config and computeUnitPose returns finite poses', () => {
    const navalAirUnits = ['galley', 'frigate', 'battleship', 'fighter_jet', 'stealth_bomber'];
    for (const id of navalAirUnits) {
      expect(CIV_UNIT_BY_ID[id]).toBeDefined();
    }
    for (const bid of ['shipyard', 'military_airfield', 'singularity_core_site']) {
      expect(CIV_BUILDING_BY_ID[bid]).toBeDefined();
    }

    const actions = ['idle', 'walk', 'attack', 'dead'];
    for (const typeId of navalAirUnits) {
      for (const action of actions) {
        for (const tick of [0, 9, 21]) {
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
  });

  test('2. Formations spread multi-unit move targets & stand_ground stance prevents chasing out-of-range enemies', () => {
    const game = createCivGame(42);
    const { state } = game;

    const squad = [];
    for (let i = 0; i < 4; i++) {
      squad.push(spawnCivUnit(state, { factionId: 1, typeId: 'spearman', x: 20, y: 20 }));
    }
    const ids = squad.map((u) => u.id);

    game.civOrder(ids, { type: 'move', x: 30, y: 30, formation: 'wedge' });
    const targetKeys = new Set(
      squad.map((u) => `${Number(u.targetX).toFixed(2)},${Number(u.targetY).toFixed(2)}`),
    );
    expect(targetKeys.size).toBeGreaterThan(1);

    // Test stand_ground stance: enemy outside melee range (dist ~4.5 > spearman range)
    const guard = spawnCivUnit(state, { factionId: 1, typeId: 'spearman', x: 10, y: 10 });
    const rival = state.civFactions.find((f) => !f.isPlayer);
    spawnCivUnit(state, { factionId: rival.id, typeId: 'clubman', x: 14.5, y: 10 });

    const stanceRes = game.civSetStance([guard.id], 'stand_ground');
    expect(stanceRes).toBe(1);
    expect(guard.stance).toBe('stand_ground');
    guard.action = 'idle';
    guard.targetX = null;
    guard.targetY = null;

    const hash = createCivSpatialHash();
    for (let i = 0; i < 10; i++) {
      rebuildCivSpatialHash(hash, state.civUnits);
      tickCivCombat(state, hash);
    }

    // Guard must stay put and not chase out-of-range enemy
    expect(guard.x).toBe(10);
    expect(guard.y).toBe(10);
    expect(guard.action).not.toBe('walk');
  });

  test('3. Military supply & Transit Depot logistics restores supply outside friendly territory', () => {
    const game = createCivGame(42);
    const { state } = game;

    // Place a player military unit far from the player Civic Center / friendly buildings
    const cc = state.civBuildings.find((b) => b.factionId === 1 && b.typeId === 'civic_center');
    const farX = cc.x < 32 ? 58 : 4;
    const farY = cc.y < 32 ? 58 : 4;

    const tank = spawnCivUnit(state, { factionId: 1, typeId: 'battle_tank', x: farX, y: farY });

    // Remove any rival or player territory on that tile to guarantee outside friendly territory
    if (state.civTerritory?.owner) {
      const idx = Math.floor(farY) * state.map.width + Math.floor(farX);
      state.civTerritory.owner[idx] = 0;
    }

    tickCivSupply(state);
    expect(isUnitSupplied(state, tank)).toBe(false);
    expect(tank.supplied).toBe(false);

    // Add a Transit Station within 10 tiles of the unit
    state.stations.push({
      id: 9501,
      name: 'Forward Supply Depot',
      x: Math.max(1, Math.min(state.map.width - 2, Math.floor(farX) - 3)),
      y: Math.max(1, Math.min(state.map.height - 2, Math.floor(farY))),
      kinds: { bus: true, rail: true },
    });

    tickCivSupply(state);
    expect(isUnitSupplied(state, tank)).toBe(true);
    expect(tank.supplied).toBe(true);
  });

  test('4. Diplomacy peace stops combat, trade pact generates gold/science, and Singularity Core triggers victory', () => {
    const game = createCivGame(42);
    const { state } = game;
    const player = getCivFaction(state, 1);
    const rival = state.civFactions.find((f) => !f.isPlayer);

    // Peace treaty stops hostility & combat
    const peaceRes = game.civSetDiplomacy(1, rival.id, 'peace');
    expect(peaceRes.ok).toBe(true);
    expect(getDiplomacyState(state, 1, rival.id)).toBe('peace');
    expect(areFactionsHostile(state, 1, rival.id)).toBe(false);

    const pSoldier = spawnCivUnit(state, { factionId: 1, typeId: 'battle_tank', x: 25, y: 25 });
    const rSoldier = spawnCivUnit(state, { factionId: rival.id, typeId: 'clubman', x: 26, y: 25 });
    const rHpBefore = rSoldier.hp;

    const hash = createCivSpatialHash();
    for (let i = 0; i < 15; i++) {
      rebuildCivSpatialHash(hash, state.civUnits);
      tickCivCombat(state, hash);
    }
    expect(rSoldier.hp).toBe(rHpBefore);
    expect(pSoldier.action).not.toBe('attack');

    // Trade pact generates periodic gold & science
    const pactRes = game.civToggleTradePact(1, rival.id, true);
    expect(pactRes.ok).toBe(true);

    const goldBefore = player.stockpile.gold;
    const sciBefore = player.stockpile.science;
    for (let i = 0; i < 120; i++) {
      state.tick += 1;
      tickCivDiplomacy(state);
    }
    expect(player.stockpile.gold).toBeGreaterThan(goldBefore);
    expect(player.stockpile.science).toBeGreaterThan(sciBefore);

    // Singularity victory when completing singularity_core_site in ai_singularity era
    player.eraIndex = 7;
    player.eraId = 'ai_singularity';
    placeCivBuilding(state, {
      factionId: 1,
      typeId: 'singularity_core_site',
      x: 20,
      y: 20,
      completed: true,
    });

    const vic = evaluateCivVictory(state);
    expect(vic).toBeDefined();
    expect(state.civVictory?.victoryType).toBe('singularity');
    expect(state.civVictory?.winnerFactionId).toBe(1);
  });

  test('5. Building placement validation rejects water tiles for land buildings and rejects overlapping footprints', () => {
    const game = createCivGame(42);
    const { state } = game;
    const player = getCivFaction(state, 1);
    player.stockpile.wood = 5000;
    player.stockpile.food = 5000;
    player.stockpile.stone = 5000;

    // Force a water tile and test land building rejection
    const wx = 10;
    const wy = 10;
    const waterTile = state.map.tiles[wy * state.map.width + wx];
    waterTile.terrain = 'water';

    const waterRes = game.civBuild('mud_hut', wx, wy);
    expect(waterRes.ok).toBe(false);

    // Test overlapping footprint rejection on existing Civic Center
    const cc = state.civBuildings.find((b) => b.factionId === 1 && b.typeId === 'civic_center');
    const overlapRes = game.civBuild('mud_hut', cc.x, cc.y);
    expect(overlapRes.ok).toBe(false);
  });

  test('6. Layer 3 continuous steering: A* detours around water, string-pulls open segments, and separation respects water', () => {
    const game = createCivGame(42);
    const { state } = game;
    const w = state.map.width;

    // Clear a clean 20x20 grass test arena at (5..25, 5..25)
    for (let y = 5; y <= 25; y++) {
      for (let x = 5; x <= 25; x++) {
        const tile = state.map.tiles[y * w + x];
        tile.terrain = 'grass';
        tile.building = null;
      }
    }

    // Open segment string-pulling: straight line from (6, 8) to (18, 8) should collapse to minimal waypoints
    const openPath = findCivUnitPath(state, 6.5, 8.5, 18.5, 8.5, { domain: 'land' });
    expect(Array.isArray(openPath)).toBe(true);
    expect(openPath.length).toBeGreaterThanOrEqual(1);
    expect(openPath.length).toBeLessThanOrEqual(3);

    // Place a vertical water barrier at x=12, y=8..16 to force an A* detour
    for (let y = 8; y <= 16; y++) {
      state.map.tiles[y * w + 12].terrain = 'water';
    }

    const detourPath = findCivUnitPath(state, 8.5, 12.5, 16.5, 12.5, { domain: 'land' });
    expect(Array.isArray(detourPath)).toBe(true);
    expect(detourPath.length).toBeGreaterThanOrEqual(2);
    for (const wp of detourPath) {
      const tx = Math.floor(wp.x);
      const ty = Math.floor(wp.y);
      expect(state.map.tiles[ty * w + tx].terrain).not.toBe('water');
    }

    // Local separation: stack 3 land units next to water edge (x=11.4, y=12.5) and verify they separate without entering water
    const u1 = spawnCivUnit(state, { factionId: 1, typeId: 'villager', x: 11.4, y: 12.5 });
    const u2 = spawnCivUnit(state, { factionId: 1, typeId: 'villager', x: 11.41, y: 12.5 });
    const u3 = spawnCivUnit(state, { factionId: 1, typeId: 'villager', x: 11.4, y: 12.51 });
    const stacked = [u1, u2, u3];

    const hash = createCivSpatialHash();
    for (let step = 0; step < 15; step++) {
      rebuildCivSpatialHash(hash, state.civUnits);
      applyLocalSeparationPass(state, hash);
    }

    const d12 = Math.hypot(u1.x - u2.x, u1.y - u2.y);
    const d13 = Math.hypot(u1.x - u3.x, u1.y - u3.y);
    expect(d12 + d13).toBeGreaterThan(0.15);

    for (const u of stacked) {
      const tx = Math.floor(u.x);
      const ty = Math.floor(u.y);
      expect(state.map.tiles[ty * w + tx].terrain).not.toBe('water');
    }
  });

  test('7. Layer 2 free-form spline rail graph builds snapped Bezier chains, routes vehicles with 3 carPoses, and survives save/load', () => {
    const game = createCivGame(42);
    const { state } = game;

    // Build main curved rail spine
    const chain1 = game.buildSplineTrack(
      [
        { x: 10, y: 10 },
        { x: 20, y: 14 },
        { x: 30, y: 12 },
      ],
      { kind: 'rail' },
    );
    expect(chain1.ok).toBe(true);
    expect(chain1.segmentIds.length).toBe(2);
    expect(chain1.nodeIds.length).toBe(3);

    // Build a branch starting near node 1 (20, 14) to verify auto-snapped intersection
    const chain2 = game.buildSplineTrack(
      [
        { x: 20.1, y: 14.1 },
        { x: 24, y: 24 },
      ],
      { kind: 'rail' },
    );
    expect(chain2.ok).toBe(true);
    expect(chain2.nodeIds[0]).toBe(chain1.nodeIds[1]);

    // Route from start of chain1 to end of chain2 across snapped junction
    const startNodeId = chain1.nodeIds[0];
    const branchEndId = chain2.nodeIds[1];
    const path = findSplinePath(state, startNodeId, branchEndId, 'rail');
    expect(path.ok).toBe(true);
    expect(path.hops.length).toBe(2);

    // Spawn a 3-car spline rail train and step game.step()
    const train = game.spawnSplineTrainOrBus({
      kind: 'rail',
      startNodeId,
      destNodeId: branchEndId,
      cars: 3,
      speed: 0.25,
    });
    expect(train).toBeDefined();
    expect(train.carPoses).toHaveLength(3);

    const startX = train.x;
    const startY = train.y;

    for (let i = 0; i < 30; i++) {
      game.step();
    }

    const movedDist = Math.hypot(train.x - startX, train.y - startY);
    expect(movedDist).toBeGreaterThan(1.0);
    expect(train.carPoses).toHaveLength(3);
    const distinctCarCoords = new Set(
      train.carPoses.map((cp) => `${cp.x.toFixed(2)},${cp.y.toFixed(2)}`),
    );
    expect(distinctCarCoords.size).toBe(3);

    // Set diplomacy + victory so save/load checks all 3 persisted structures
    const rival = state.civFactions.find((f) => !f.isPlayer);
    game.civSetDiplomacy(1, rival.id, 'peace');
    const player = getCivFaction(state, 1);
    player.eraIndex = 7;
    player.eraId = 'ai_singularity';
    placeCivBuilding(state, { factionId: 1, typeId: 'singularity_core_site', x: 15, y: 15, completed: true });
    evaluateCivVictory(state);

    const raw = game.serialize();
    const loaded = Game.deserialize(raw);

    expect(loaded.state.splineNet).toBeDefined();
    expect(loaded.state.splineNet.nodes.length).toBe(state.splineNet.nodes.length);
    expect(loaded.state.splineNet.segments.length).toBe(state.splineNet.segments.length);
    expect(loaded.state.splineNet.vehicles.length).toBe(state.splineNet.vehicles.length);
    expect(loaded.state.civDiplomacy).toBeDefined();
    expect(getDiplomacyState(loaded.state, 1, rival.id)).toBe('peace');
    expect(loaded.state.civVictory?.victoryType).toBe('singularity');
  });

  test('8. Wave 16 Layer 2 spline-to-citizen boarding, Bezier riding, and hub disembarking', () => {
    const game = createCivGame(61);
    const { state } = game;
    state.civUnits = [];

    // Build curved spline rail line from (10,10) -> (26,16)
    const chain = game.buildSplineTrack(
      [
        { x: 10, y: 10 },
        { x: 26, y: 16 },
      ],
      { kind: 'rail' },
    );
    expect(chain.ok).toBe(true);

    const startNodeId = chain.nodeIds[0];
    const destNodeId = chain.nodeIds[chain.nodeIds.length - 1];

    const train = game.spawnSplineTrainOrBus({
      kind: 'rail',
      startNodeId,
      destNodeId,
      cars: 2,
      speed: 0.45,
    });
    expect(train).toBeDefined();

    // Place a civilian villager near the start hub walking toward the far hub
    const villager = spawnCivUnit(state, { factionId: 1, typeId: 'villager', x: 10.4, y: 10.2 });
    villager.action = 'walk';
    villager.targetX = 26.2;
    villager.targetY = 16.1;
    villager.playerOrdered = false;

    const boardRes = tickSplineCitizenTransit(state);
    expect(boardRes.boarded).toBe(1);
    expect(villager.ridingSplineVehicleId).toBe(train.id);
    expect(villager.action).toBe('riding');
    expect(train.passengers).toContain(villager.id);
    expect(state.civStats.transitBoardings).toBeGreaterThanOrEqual(1);

    // Step spline vehicle along the cubic Bezier curve and verify citizen tracks vehicle world pos
    let sawMidRideSync = false;
    let disembarked = false;
    for (let step = 0; step < 160; step++) {
      state.tick += 1;
      tickSplineVehicles(state);
      const res = tickSplineCitizenTransit(state);
      if (villager.ridingSplineVehicleId === train.id) {
        const vPos = getSplineVehicleWorldPos(state, train);
        expect(Number.isFinite(vPos.x)).toBe(true);
        expect(Number.isFinite(vPos.y)).toBe(true);
        expect(villager.x).toBeCloseTo(vPos.x, 3);
        expect(villager.y).toBeCloseTo(vPos.y, 3);
        if (Math.hypot(vPos.x - 10, vPos.y - 10) > 4) {
          sawMidRideSync = true;
        }
      } else if (res.disembarked > 0) {
        disembarked = true;
        break;
      }
    }

    expect(sawMidRideSync).toBe(true);
    expect(disembarked).toBe(true);
    expect(villager.ridingSplineVehicleId).toBeNull();
    expect(train.passengers).not.toContain(villager.id);
    expect(villager.action).toBe('walk');
    expect(Math.hypot(villager.x - 26, villager.y - 16)).toBeLessThanOrEqual(3.5);
    expect(state.civStats.transitDeliveries).toBeGreaterThanOrEqual(1);
  });

  test('9. Wave 16 saveMigrate legacy hydration & Wave 10-15 round-trip (wonderTimers, wonderPoints, inventory, ridingSplineVehicleId, passengers)', () => {
    const game = createCivGame(62);
    const { state } = game;

    const chain = game.buildSplineTrack(
      [
        { x: 12, y: 12 },
        { x: 24, y: 16 },
      ],
      { kind: 'road' },
    );
    expect(chain.ok).toBe(true);
    const bus = game.spawnSplineTrainOrBus({
      kind: 'road',
      startNodeId: chain.nodeIds[0],
      destNodeId: chain.nodeIds[1],
      cars: 1,
      speed: 0.2,
    });

    const f1 = getCivFaction(state, 1);
    f1.wonderPoints = 5;
    f1.wonderTimers = { terracottaSec: 17.5 };

    const rider = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 12, y: 12 });
    rider.inventory = { weapon: 'longbow', headgear: 'ranger_hood', armor: 'leather_jerkin', offhand: 'quiver', pack: 'scout_pack' };
    rider.ridingSplineVehicleId = bus.id;
    rider.action = 'riding';
    bus.passengers = [rider.id];

    // Part A: Full serialize -> deserialize round-trip
    const raw = game.serialize();
    const loaded = Game.deserialize(raw);
    const loadedF1 = getCivFaction(loaded.state, 1);
    const loadedRider = loaded.state.civUnits.find((u) => u.id === rider.id);
    const loadedBus = loaded.state.splineNet.vehicles.find((v) => v.id === bus.id);

    expect(loadedF1.wonderPoints).toBe(5);
    expect(loadedF1.wonderTimers.terracottaSec).toBe(17.5);
    expect(loadedRider.inventory.weapon).toBe('longbow');
    expect(loadedRider.ridingSplineVehicleId).toBe(bus.id);
    expect(loadedBus.passengers).toContain(rider.id);

    // Part B: Legacy / corrupted state hydration via migrate()
    const legacy = JSON.parse(raw);
    const legF1 = legacy.civFactions.find((f) => f.id === 1);
    delete legF1.wonderPoints;
    delete legF1.wonderTimers;
    delete legacy.civRts;

    const legRider = legacy.civUnits.find((u) => u.id === rider.id);
    delete legRider.inventory;
    legRider.ridingSplineVehicleId = 999999; // dangling spline vehicle reference
    legRider.action = 'riding';
    legRider.vehicleId = null;

    const legBus = legacy.splineNet.vehicles.find((v) => v.id === bus.id);
    legBus.passengers = [rider.id, rider.id, 888888, null, ''];

    const migrated = migrate(legacy);
    const migF1 = migrated.civFactions.find((f) => f.id === 1);
    const migRider = migrated.civUnits.find((u) => u.id === rider.id);
    const migBus = migrated.splineNet.vehicles.find((v) => v.id === bus.id);

    expect(migrated.civRts.wonderTimers).toBeDefined();
    expect(migF1.wonderPoints).toBe(0);
    expect(migF1.wonderTimers.terracottaSec).toBe(0);
    expect(migRider.inventory).toBeDefined();
    expect(typeof migRider.inventory.weapon).toBe('string');
    expect(migRider.ridingSplineVehicleId).toBeNull();
    expect(migRider.action).toBe('idle');
    expect(migBus.passengers).toEqual([rider.id]);
  });

  test('10. Wave 16 civSfx exports all 24 CIV_SFX_KINDS and runs cleanly headless without AudioContext', () => {
    expect(Array.isArray(CIV_SFX_KINDS)).toBe(true);
    expect(CIV_SFX_KINDS.length).toBeGreaterThanOrEqual(24);

    const expectedNew = [
      'musket_fire',
      'sniper_crack',
      'mg_burst',
      'rail_shot',
      'flamethrower_whoosh',
      'trebuchet_launch',
      'elephant_trumpet',
      'monk_heal',
      'wonder_complete',
      'city_capture',
    ];
    for (const kind of expectedNew) {
      expect(CIV_SFX_KINDS).toContain(kind);
    }

    for (const kind of CIV_SFX_KINDS) {
      expect(() => playCivSfx(kind)).not.toThrow();
    }
  });
});

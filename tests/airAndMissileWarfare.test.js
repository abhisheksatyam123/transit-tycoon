/**
 * Wave 22D regression suite:
 * - launchSiloMissile / civLaunchMissile (cost deduction, cooldown 300, AoE splash, explosion VFX,
 *   missile_launch SFX, Civic Center capture)
 * - air_defense_turret and aa_gun missile interception (hit_spark VFX, aa_intercept SFX, civWarStats kill tracking)
 * - launchCarrierSortie / civCarrierSortie (attack_helicopter & autonomous_drone sortie spawning, cap 4, cooldown 240)
 * - civAirMissile save/reload persistence via saveMigrate.migrate
 * - civSfx (CIV_SFX_KINDS includes missile_launch, aa_intercept, carrier_sortie)
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { spawnCivUnit, placeCivBuilding, getCivFaction } from '../js/simulation/civUnits.js';
import {
  MISSILE_LAUNCH_COST,
  MISSILE_COOLDOWN_TICKS,
  CARRIER_SORTIE_COOLDOWN_TICKS,
  CARRIER_MAX_ACTIVE_SORTIES,
  launchSiloMissile,
  launchCarrierSortie,
  tickCivAirMissile,
} from '../js/simulation/civAirMissile.js';
import { getWarStatsSnapshot } from '../js/simulation/civWarStats.js';
import { migrate } from '../js/simulation/saveMigrate.js';
import { CIV_SFX_KINDS, playCivSfx } from '../js/audio/civSfx.js';

function createCivGame(seed = 2201) {
  return Game.create({
    seed,
    width: 64,
    height: 64,
    settings: { ...CIV_RTS_MODE_SETTINGS },
  });
}

describe('Wave 22: Air & Missile Warfare', () => {
  test('launchSiloMissile / civLaunchMissile deducts cost, enforces 300-tick cooldown, deals AoE splash, emits explosion VFX & missile_launch SFX, and captures Civic Center', () => {
    const game = createCivGame(2201);
    const state = game.state;
    const f1 = getCivFaction(state, 1);
    const f2 = getCivFaction(state, 2);
    f1.stockpile.gold = 400;
    f1.stockpile.iron = 250;
    game.civSetDiplomacy(1, 2, 'war');

    const silo = placeCivBuilding(state, { factionId: 1, typeId: 'missile_silo', x: 10, y: 10, completed: true });
    const enemyCc = placeCivBuilding(state, { factionId: 2, typeId: 'civic_center', x: 20, y: 10, completed: true });
    // Set Civic Center HP low enough that 260 AoE splash captures it cleanly
    enemyCc.hp = 120;
    const enemyUnit = spawnCivUnit(state, { factionId: 2, typeId: 'swordsman', x: enemyCc.x + 1, y: enemyCc.y + 1 });
    const enemyUnitHpBefore = enemyUnit.hp;

    // 1. Launch via Game.prototype.civLaunchMissile object payload
    const launchRes = game.civLaunchMissile({ siloId: silo.id, x: enemyCc.x + 1, y: enemyCc.y + 1 });
    expect(launchRes.ok).toBe(true);
    expect(f1.stockpile.gold).toBe(400 - MISSILE_LAUNCH_COST.gold);
    expect(f1.stockpile.iron).toBe(250 - MISSILE_LAUNCH_COST.iron);
    expect(state.civSfxQueue.includes('missile_launch')).toBe(true);
    expect(state.civRts.missiles.length).toBe(1);

    // 2. Cooldown enforcement (300 ticks)
    const cdRes = launchSiloMissile(state, silo.id, 20, 10);
    expect(cdRes.ok).toBe(false);
    expect(cdRes.reason).toBe('cooldown');
    expect(cdRes.remainingTicks).toBe(MISSILE_COOLDOWN_TICKS);

    // 3. Insufficient resources after cooldown expires
    state.tick += MISSILE_COOLDOWN_TICKS + 1;
    f1.stockpile.gold = 50;
    const poorRes = launchSiloMissile(state, silo.id, 20, 10);
    expect(poorRes.ok).toBe(false);
    expect(poorRes.reason).toBe('insufficient_resources');

    // 4. Advance missile to impact -> AoE splash, explosion VFX, Civic Center capture
    for (let t = 0; t < 40 && state.civRts.missiles.length > 0; t++) {
      state.tick += 1;
      tickCivAirMissile(state);
    }
    expect(state.civRts.missiles.length).toBe(0);
    expect(enemyUnit.hp).toBeLessThan(enemyUnitHpBefore);
    expect(enemyCc.factionId).toBe(1);
    expect(enemyCc.hp).toBeGreaterThan(0);

    const vfx = state.civRts.vfxEvents || [];
    expect(vfx.some((e) => e.kind === 'explosion')).toBe(true);
    expect(vfx.some((e) => e.kind === 'city_capture')).toBe(true);

    const warSnap = getWarStatsSnapshot(state);
    const p1Row = warSnap.find((r) => String(r.factionId) === '1');
    expect(p1Row.buildingsCaptured).toBeGreaterThanOrEqual(1);
    expect(f2.id).toBe(2);
  });

  test('air_defense_turret and aa_gun intercept hostile missiles with hit_spark VFX, aa_intercept SFX, and civWarStats kill tracking', () => {
    // Part A: air_defense_turret interception
    const gameA = createCivGame(2202);
    const stateA = gameA.state;
    const f1A = getCivFaction(stateA, 1);
    f1A.stockpile.gold = 1000;
    f1A.stockpile.iron = 1000;
    gameA.civSetDiplomacy(1, 2, 'war');

    const siloA = placeCivBuilding(stateA, { factionId: 1, typeId: 'missile_silo', x: 8, y: 10, completed: true });
    const turret = placeCivBuilding(stateA, { factionId: 2, typeId: 'air_defense_turret', x: 22, y: 10, completed: true });
    const targetBldA = placeCivBuilding(stateA, { factionId: 2, typeId: 'barracks', x: 25, y: 10, completed: true });
    const targetHpBeforeA = targetBldA.hp;

    const launchA = launchSiloMissile(stateA, siloA.id, targetBldA.x + 1, targetBldA.y + 1);
    expect(launchA.ok).toBe(true);

    for (let t = 0; t < 50 && stateA.civRts.missiles.length > 0; t++) {
      stateA.tick += 1;
      tickCivAirMissile(stateA);
    }
    expect(stateA.civRts.missiles.length).toBe(0);
    expect(targetBldA.hp).toBe(targetHpBeforeA);
    expect(turret.aaInterceptCooldownUntilTick).toBeGreaterThan(0);
    expect(stateA.civSfxQueue.includes('aa_intercept')).toBe(true);
    expect((stateA.civRts.vfxEvents || []).some((e) => e.kind === 'hit_spark')).toBe(true);

    const snapA = getWarStatsSnapshot(stateA);
    const f2RowA = snapA.find((r) => String(r.factionId) === '2');
    expect(f2RowA.kills).toBeGreaterThanOrEqual(1);
    expect(f2RowA.killsByClass.missile).toBeGreaterThanOrEqual(1);

    // Part B: aa_gun unit interception
    const gameB = createCivGame(2203);
    const stateB = gameB.state;
    const f1B = getCivFaction(stateB, 1);
    f1B.stockpile.gold = 1000;
    f1B.stockpile.iron = 1000;
    gameB.civSetDiplomacy(1, 2, 'war');

    const siloB = placeCivBuilding(stateB, { factionId: 1, typeId: 'missile_silo', x: 8, y: 12, completed: true });
    const aaGun = spawnCivUnit(stateB, { factionId: 2, typeId: 'aa_gun', x: 22, y: 12 });
    const targetBldB = placeCivBuilding(stateB, { factionId: 2, typeId: 'barracks', x: 25, y: 12, completed: true });
    const targetHpBeforeB = targetBldB.hp;

    const launchB = launchSiloMissile(stateB, siloB.id, targetBldB.x + 1, targetBldB.y + 1);
    expect(launchB.ok).toBe(true);

    for (let t = 0; t < 50 && stateB.civRts.missiles.length > 0; t++) {
      stateB.tick += 1;
      tickCivAirMissile(stateB);
    }
    expect(stateB.civRts.missiles.length).toBe(0);
    expect(targetBldB.hp).toBe(targetHpBeforeB);
    expect(aaGun.aaInterceptCooldownUntilTick).toBeGreaterThan(0);
    expect(stateB.civSfxQueue.includes('aa_intercept')).toBe(true);
    expect((stateB.civRts.vfxEvents || []).some((e) => e.kind === 'hit_spark')).toBe(true);

    const snapB = getWarStatsSnapshot(stateB);
    const f2RowB = snapB.find((r) => String(r.factionId) === '2');
    expect(f2RowB.kills).toBeGreaterThanOrEqual(1);
    expect(f2RowB.killsByClass.missile).toBeGreaterThanOrEqual(1);
  });

  test('launchCarrierSortie / civCarrierSortie spawns attack_helicopter and autonomous_drone, enforces 240-tick cooldown and cap of 4', () => {
    const game = createCivGame(2204);
    const state = game.state;
    const f1 = getCivFaction(state, 1);
    f1.unlockedTechs = [];

    const carrier = spawnCivUnit(state, { factionId: 1, typeId: 'aircraft_carrier', x: 15, y: 15 });

    // 1. First sortie spawns 2 attack_helicopters
    const res1 = game.civCarrierSortie({ carrierId: carrier.id, x: 30, y: 20 });
    expect(res1.ok).toBe(true);
    expect(res1.unitType).toBe('attack_helicopter');
    expect(res1.units.length).toBe(2);
    expect(res1.units[0].carrierId).toBe(carrier.id);
    expect(state.civSfxQueue.includes('carrier_sortie')).toBe(true);

    // 2. Cooldown enforcement (240 ticks)
    const cdRes = launchCarrierSortie(state, carrier.id, 30, 20);
    expect(cdRes.ok).toBe(false);
    expect(cdRes.reason).toBe('cooldown');
    expect(cdRes.remainingTicks).toBe(CARRIER_SORTIE_COOLDOWN_TICKS);

    // 3. Unlock orbital_drone_swarms and advance past cooldown -> spawns 2 autonomous_drones
    state.tick += CARRIER_SORTIE_COOLDOWN_TICKS + 1;
    f1.unlockedTechs.push('orbital_drone_swarms');
    const res2 = launchCarrierSortie(state, carrier.id, 32, 22);
    expect(res2.ok).toBe(true);
    expect(res2.unitType).toBe('autonomous_drone');
    expect(res2.units.length).toBe(2);

    // 4. Cap enforcement (4 active sorties) even after cooldown expires
    state.tick += CARRIER_SORTIE_COOLDOWN_TICKS + 1;
    const capRes = launchCarrierSortie(state, carrier.id, 32, 22);
    expect(capRes.ok).toBe(false);
    expect(capRes.reason).toBe('max_active_sorties');
    expect(capRes.activeCount).toBe(CARRIER_MAX_ACTIVE_SORTIES);
  });

  test('civAirMissile state (in-flight missiles, silo/carrier cooldowns, carrierId) persists across saveMigrate.migrate', () => {
    const game = createCivGame(2205);
    const state = game.state;
    const f1 = getCivFaction(state, 1);
    f1.stockpile.gold = 500;
    f1.stockpile.iron = 500;

    const silo = placeCivBuilding(state, { factionId: 1, typeId: 'missile_silo', x: 10, y: 10, completed: true });
    const carrier = spawnCivUnit(state, { factionId: 1, typeId: 'aircraft_carrier', x: 14, y: 14 });
    const sortieRes = launchCarrierSortie(state, carrier.id, 35, 35);
    expect(sortieRes.ok).toBe(true);
    const launchRes = launchSiloMissile(state, silo.id, 40, 40);
    expect(launchRes.ok).toBe(true);

    const cloned = JSON.parse(JSON.stringify(state));
    const migrated = migrate(cloned);

    expect(Array.isArray(migrated.civRts.missiles)).toBe(true);
    expect(migrated.civRts.missiles.length).toBe(1);
    const mSilo = migrated.civBuildings.find((b) => b.id === silo.id);
    const mCarrier = migrated.civUnits.find((u) => u.id === carrier.id);
    const mSortie = migrated.civUnits.find((u) => u.carrierId === carrier.id);
    expect(mSilo.missileCooldownUntilTick).toBe(silo.missileCooldownUntilTick);
    expect(mCarrier.sortieCooldownUntilTick).toBe(carrier.sortieCooldownUntilTick);
    expect(mSortie).toBeTruthy();

    // Post-reload missile tick continues cleanly
    migrated.tick += 1;
    tickCivAirMissile(migrated);
    expect(migrated.civRts.missiles.length).toBe(1);
  });

  test('civSfx CIV_SFX_KINDS includes missile_launch, aa_intercept, and carrier_sortie and plays cleanly headless', () => {
    expect(CIV_SFX_KINDS.includes('missile_launch')).toBe(true);
    expect(CIV_SFX_KINDS.includes('aa_intercept')).toBe(true);
    expect(CIV_SFX_KINDS.includes('carrier_sortie')).toBe(true);

    expect(() => {
      playCivSfx('missile_launch');
      playCivSfx('aa_intercept');
      playCivSfx('carrier_sortie');
    }).not.toThrow();
  });
});

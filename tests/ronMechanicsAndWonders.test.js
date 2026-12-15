/**
 * Wave 15F regression suite:
 * - World Wonders engine (civWonders.js): global uniqueness, all 6 Wonder bonuses,
 *   Terracotta Army periodic free infantry spawning, Wonder Victory (civVictory.js).
 * - Live Rise of Nations combat & supply mechanics (civSupply.js, civCombat.js):
 *   enemy-territory attrition & Colosseum multiplier, Supply Wagon mobile attrition shield
 *   & Versailles healing, Monk healing aura, General command aura, AoE/RoN counter
 *   multipliers, War Elephant splash trample, and Civic Center City Capture at 0 HP.
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { CIV_BUILDINGS, CIV_BUILDING_BY_ID } from '../js/config/civUnits.js';
import { CIV_TECHS } from '../js/config/civRtsEras.js';
import {
  isWonderAlreadyBuilt,
  getFactionWonderBonuses,
  tickCivWonders,
} from '../js/simulation/civWonders.js';
import { evaluateCivVictory } from '../js/simulation/civVictory.js';
import { isUnitSupplied, tickCivSupply } from '../js/simulation/civSupply.js';
import { getUnitCounterMultiplier, tickCivCombat } from '../js/simulation/civCombat.js';
import { spawnCivUnit, placeCivBuilding, getCivFaction } from '../js/simulation/civUnits.js';

function createCivGame(seed = 42) {
  return Game.create({
    seed,
    width: 64,
    height: 64,
    settings: { ...CIV_RTS_MODE_SETTINGS },
  });
}

function findFlatLandSpot(state, w = 4, h = 4, startX = 10, startY = 10) {
  const mapW = state.map.width;
  const mapH = state.map.height;
  for (let y = startY; y < mapH - h - 2; y++) {
    for (let x = startX; x < mapW - w - 2; x++) {
      let ok = true;
      for (let dy = 0; dy < h && ok; dy++) {
        for (let dx = 0; dx < w && ok; dx++) {
          const tile = state.map.tiles[(y + dy) * mapW + (x + dx)];
          if (!tile || tile.terrain === 'water') ok = false;
        }
      }
      if (ok) {
        // Ensure no overlapping buildings
        const overlap = state.civBuildings.some((b) => {
          const bw = b.w || 2;
          const bh = b.h || 2;
          return x < b.x + bw + 1 && x + w + 1 > b.x && y < b.y + bh + 1 && y + h + 1 > b.y;
        });
        if (!overlap) return { x, y };
      }
    }
  }
  return { x: 10, y: 10 };
}

describe('Wave 15: Rise of Nations Live Mechanics & World Wonders', () => {
  test('1. Global Wonder uniqueness: isWonderAlreadyBuilt & game.civBuild block duplicate Wonders', () => {
    const game = createCivGame(42);
    const { state } = game;
    const f1 = getCivFaction(state, 1);
    const f2 = getCivFaction(state, 2);

    // Unlock all eras, techs, and ample resources for both factions
    const allTechs = CIV_TECHS.map((t) => t.id);
    for (const f of [f1, f2]) {
      f.eraIndex = 7;
      f.eraId = 'ai_singularity';
      f.unlockedTechs = [...allTechs];
      f.stockpile = { wood: 50000, food: 50000, stone: 50000, gold: 50000, iron: 50000, oil: 50000, science: 50000 };
    }

    expect(isWonderAlreadyBuilt(state, 'wonder_pyramids')).toBe(false);

    const spot1 = findFlatLandSpot(state, 4, 4, 8, 8);
    const res1 = game.civBuild('wonder_pyramids', spot1.x, spot1.y, { factionId: 1 });
    expect(res1.ok).toBe(true);
    expect(isWonderAlreadyBuilt(state, 'wonder_pyramids')).toBe(true);

    // Same faction cannot build a second Pyramids
    const spot2 = findFlatLandSpot(state, 4, 4, 18, 18);
    const dupSame = game.civBuild('wonder_pyramids', spot2.x, spot2.y, { factionId: 1 });
    expect(dupSame.ok).toBe(false);
    expect(dupSame.reason).toContain('Wonder');

    // Rival faction also cannot build Pyramids once claimed
    const dupRival = game.civBuild('wonder_pyramids', spot2.x, spot2.y, { factionId: 2 });
    expect(dupRival.ok).toBe(false);
    expect(dupRival.reason).toContain('Wonder');
  });

  test('2. getFactionWonderBonuses returns accurate bonuses and Wonder Points for all 6 Wonders', () => {
    const game = createCivGame(43);
    const { state } = game;

    const baseline = getFactionWonderBonuses(state, 1);
    expect(baseline.wonderPoints).toBe(0);
    expect(baseline.wonders).toEqual([]);
    expect(baseline.foodGatherMult).toBe(1.0);
    expect(baseline.goldGatherMult).toBe(1.0);
    expect(baseline.popCapBonus).toBe(0);
    expect(baseline.borderRadiusBonus).toBe(0);
    expect(baseline.enemyAttritionMult).toBe(1.0);
    expect(baseline.researchCostMult).toBe(1.0);
    expect(baseline.researchSpeedMult).toBe(1.0);
    expect(baseline.supplyWagonHeal).toBe(false);

    const wonderIds = CIV_BUILDINGS.filter((b) => b.isWonder).map((b) => b.id);
    expect(wonderIds).toHaveLength(6);

    // Spawn all 6 Wonders completed for faction 1
    let offset = 6;
    for (const wId of wonderIds) {
      placeCivBuilding(state, {
        factionId: 1,
        typeId: wId,
        x: offset,
        y: 6,
        completed: true,
      });
      offset += 5;
    }

    const bonuses = getFactionWonderBonuses(state, 1);
    expect(bonuses.wonders).toHaveLength(6);
    expect(bonuses.wonderPoints).toBe(13); // 1 + 1 + 2 + 2 + 3 + 4
    expect(bonuses.foodGatherMult).toBe(1.2);
    expect(bonuses.goldGatherMult).toBe(1.3);
    expect(bonuses.popCapBonus).toBe(50);
    expect(bonuses.borderRadiusBonus).toBe(3);
    expect(bonuses.enemyAttritionMult).toBe(1.5);
    expect(bonuses.researchCostMult).toBe(0.75);
    expect(bonuses.researchSpeedMult).toBe(2.0);
    expect(bonuses.supplyWagonHeal).toBe(true);
  });

  test('3. tickCivWonders spawns free infantry for wonder_terracotta_army every 30s and syncs wonderPoints', () => {
    const game = createCivGame(44);
    const { state } = game;
    const f1 = getCivFaction(state, 1);
    f1.eraIndex = 2; // Medieval -> swordsman/pikeman/spearman

    placeCivBuilding(state, {
      factionId: 1,
      typeId: 'wonder_terracotta_army',
      x: 20,
      y: 20,
      completed: true,
    });

    const beforeCount = state.civUnits.filter((u) => u.factionId === 1 && u.action !== 'dead').length;

    // Advance 25s -> not yet 30s
    const mid = tickCivWonders(state, 25);
    expect(mid.spawnedUnits).toHaveLength(0);
    expect(f1.wonderPoints).toBe(2);

    // Advance 6s more (total 31s) -> spawns 1 free infantry unit
    const after = tickCivWonders(state, 6);
    expect(after.spawnedUnits).toHaveLength(1);
    const spawned = after.spawnedUnits[0];
    expect(spawned.factionId).toBe(1);
    expect(spawned.role).not.toBe('civilian');

    const afterCount = state.civUnits.filter((u) => u.factionId === 1 && u.action !== 'dead').length;
    expect(afterCount).toBe(beforeCount + 1);
    expect(state.civFloatingEvents.some((e) => e.type === 'wonder_spawn')).toBe(true);
  });

  test('4. civVictory triggers Wonder Victory at >= 8 Wonder Points (and >= 6 with Supercollider)', () => {
    // Path A: >= 8 Wonder Points without Supercollider (1 + 1 + 2 + 2 + 3 = 9 pts)
    const gameA = createCivGame(45);
    const stateA = gameA.state;
    stateA.civVictory = null;

    // 4 pts (Pyramids 1 + Colossus 1 + Colosseum 2) -> not yet won
    placeCivBuilding(stateA, { factionId: 1, typeId: 'wonder_pyramids', x: 10, y: 10, completed: true });
    placeCivBuilding(stateA, { factionId: 1, typeId: 'wonder_colossus', x: 15, y: 10, completed: true });
    placeCivBuilding(stateA, { factionId: 1, typeId: 'wonder_colosseum', x: 20, y: 10, completed: true });

    const midA = evaluateCivVictory(stateA);
    expect(midA.wonderPoints).toBe(4);
    expect(midA.winner).toBeNull();

    // Add Terracotta (2) + Versailles (3) -> 9 Wonder Points >= 8
    placeCivBuilding(stateA, { factionId: 1, typeId: 'wonder_terracotta_army', x: 25, y: 10, completed: true });
    placeCivBuilding(stateA, { factionId: 1, typeId: 'wonder_versailles', x: 30, y: 10, completed: true });

    const winA = evaluateCivVictory(stateA);
    expect(winA.wonderPoints).toBe(9);
    expect(winA.wonderPct).toBe(100);
    expect(stateA.civVictory).not.toBeNull();
    expect(stateA.civVictory.victoryType).toBe('wonder');
    expect(stateA.civVictory.winnerFactionId).toBe(1);

    // Path B: Supercollider (4) + Colosseum (2) = 6 Wonder Points -> triggers Wonder Victory
    const gameB = createCivGame(46);
    const stateB = gameB.state;
    stateB.civVictory = null;
    placeCivBuilding(stateB, { factionId: 1, typeId: 'wonder_supercollider', x: 10, y: 10, completed: true });
    placeCivBuilding(stateB, { factionId: 1, typeId: 'wonder_colosseum', x: 16, y: 10, completed: true });

    const winB = evaluateCivVictory(stateB);
    expect(winB.wonderPoints).toBe(6);
    expect(stateB.civVictory).not.toBeNull();
    expect(stateB.civVictory.victoryType).toBe('wonder');
  });

  test('5. Supply Wagon shields units from enemy-territory attrition and heals with wonder_versailles', () => {
    const game = createCivGame(47);
    const { state } = game;
    const mapW = state.map.width;
    const mapH = state.map.height;

    // Clear stations/depots and set entire territory to rival faction 2
    state.stations = [];
    state.depots = [];
    state.civTerritory = new Array(mapW * mapH).fill(2);

    // Place a faction-1 swordsman deep inside faction-2 territory, far from faction-1 buildings
    const soldier = spawnCivUnit(state, { factionId: 1, typeId: 'spearman', x: 55, y: 55 });
    const startHp = soldier.hp;

    // Step 1: Without Supply Wagon -> unsupplied & suffers enemy-territory attrition
    state.tick = 20;
    tickCivSupply(state);
    expect(soldier.supplied).toBe(false);
    expect(soldier.hp).toBeLessThan(startHp);
    const hpAfterBaseAttrition = soldier.hp;
    const baseLoss = startHp - hpAfterBaseAttrition;

    // With enemy Colosseum -> 1.5x attrition
    placeCivBuilding(state, { factionId: 2, typeId: 'wonder_colosseum', x: 48, y: 48, completed: true });
    state.tick = 40;
    tickCivSupply(state);
    const colosseumLoss = hpAfterBaseAttrition - soldier.hp;
    expect(colosseumLoss).toBeGreaterThan(baseLoss);

    // Step 2: Spawn friendly Supply Wagon within 6.5 tiles -> restores supply & stops attrition
    const wagon = spawnCivUnit(state, { factionId: 1, typeId: 'supply_wagon', x: 53, y: 55 });
    expect(isUnitSupplied(state, soldier)).toBe(true);
    const hpBeforeShield = soldier.hp;
    state.tick = 60;
    tickCivSupply(state);
    expect(soldier.supplied).toBe(true);
    expect(soldier.hp).toBe(hpBeforeShield);

    // Step 3: Add completed wonder_versailles for faction 1 -> Supply Wagon heals injured unit (+5 HP/sec)
    placeCivBuilding(state, { factionId: 1, typeId: 'wonder_versailles', x: 5, y: 5, completed: true });
    soldier.hp = Math.max(10, soldier.maxHp - 20);
    const hpBeforeHeal = soldier.hp;
    state.tick = 80;
    tickCivSupply(state);
    expect(wagon.action).not.toBe('dead');
    expect(soldier.hp).toBeGreaterThan(hpBeforeHeal);
  });

  test('6. Monk heals injured allies and General boosts outgoing damage & reduces incoming damage', () => {
    // Part A: Monk heal aura
    const gameMonk = createCivGame(48);
    const stateMonk = gameMonk.state;
    // Clear existing units to isolate the test
    stateMonk.civUnits = [];
    const injured = spawnCivUnit(stateMonk, { factionId: 1, typeId: 'spearman', x: 30, y: 30 });
    injured.hp = 20;
    spawnCivUnit(stateMonk, { factionId: 1, typeId: 'monk', x: 32, y: 30 });

    for (let t = 0; t < 20; t++) {
      tickCivCombat(stateMonk, null);
    }
    expect(injured.hp).toBeGreaterThan(20);

    // Part B: General offense (+15%) and defense (-25% damage taken) aura
    const runDuel = (generalFactionId) => {
      const g = createCivGame(49);
      const s = g.state;
      s.civUnits = [];
      s.civBuildings = [];
      s.civProjectiles = [];
      const atk = spawnCivUnit(s, { factionId: 1, typeId: 'knight', x: 30, y: 30 });
      const def = spawnCivUnit(s, { factionId: 2, typeId: 'knight', x: 30.8, y: 30 });
      atk.hp = 500;
      atk.maxHp = 500;
      def.hp = 500;
      def.maxHp = 500;
      atk.attackCooldown = 0;
      def.attackCooldown = 9999; // Only atk strikes
      if (generalFactionId === 1) {
        spawnCivUnit(s, { factionId: 1, typeId: 'general', x: 28, y: 30 });
      } else if (generalFactionId === 2) {
        spawnCivUnit(s, { factionId: 2, typeId: 'general', x: 33, y: 30 });
      }
      tickCivCombat(s, null);
      return 500 - def.hp;
    };

    const baseDamage = runDuel(null);
    const offenseBoostedDamage = runDuel(1);
    const defenseReducedDamage = runDuel(2);

    expect(baseDamage).toBeGreaterThan(0);
    expect(offenseBoostedDamage).toBeGreaterThan(baseDamage);
    expect(defenseReducedDamage).toBeLessThan(baseDamage);
  });

  test('7. AoE/RoN counters, War Elephant trample, and Civic Center City Capture at 0 HP', () => {
    // Counter multipliers
    expect(getUnitCounterMultiplier('pikeman', 'cavalry', 'knight')).toBe(1.8);
    expect(getUnitCounterMultiplier('skirmisher', 'ranged', 'archer')).toBe(1.6);
    expect(getUnitCounterMultiplier('aa_gun', 'air_ai', 'fighter_jet')).toBe(2.2);
    expect(getUnitCounterMultiplier('flamethrower', 'building', null)).toBe(2.0);
    expect(getUnitCounterMultiplier('trebuchet', 'building', null)).toBe(2.0);

    // War Elephant splash trample
    const gameSplash = createCivGame(50);
    const sSplash = gameSplash.state;
    sSplash.civUnits = [];
    sSplash.civBuildings = [];
    const elephant = spawnCivUnit(sSplash, { factionId: 1, typeId: 'war_elephant', x: 30, y: 30 });
    const primary = spawnCivUnit(sSplash, { factionId: 2, typeId: 'spearman', x: 30.8, y: 30 });
    const bystander = spawnCivUnit(sSplash, { factionId: 2, typeId: 'spearman', x: 31.4, y: 30.2 });
    elephant.attackCooldown = 0;
    primary.attackCooldown = 9999;
    bystander.attackCooldown = 9999;
    const bystanderStartHp = bystander.hp;

    tickCivCombat(sSplash, null);
    expect(bystander.hp).toBeLessThan(bystanderStartHp);

    // Civic Center City Capture at 0 HP (flips ownership instead of being destroyed)
    const gameCap = createCivGame(51);
    const sCap = gameCap.state;
    sCap.civUnits = [];
    sCap.civProjectiles = [];
    const enemyCC = sCap.civBuildings.find((b) => b.typeId === 'civic_center' && b.factionId === 2);
    expect(enemyCC).toBeDefined();

    enemyCC.hp = 5;
    enemyCC.trainQueue = [{ typeId: 'villager', ticksRemaining: 50 }];
    sCap.civTerritoryDirty = false;

    const attacker = spawnCivUnit(sCap, {
      factionId: 1,
      typeId: 'spearman',
      x: enemyCC.x + (enemyCC.w || 1) * 0.5,
      y: enemyCC.y + (enemyCC.h || 1) * 0.5,
    });
    attacker.targetBuildingId = enemyCC.id;
    attacker.attackCooldown = 0;

    tickCivCombat(sCap, null);

    // Must still exist in civBuildings, now owned by faction 1 with 35% HP restored
    expect(sCap.civBuildings.includes(enemyCC)).toBe(true);
    expect(enemyCC.factionId).toBe(1);
    expect(enemyCC.hp).toBe(Math.max(1, Math.round((enemyCC.maxHp || 1500) * 0.35)));
    expect(enemyCC.trainQueue).toHaveLength(0);
    expect(sCap.civTerritoryDirty).toBe(true);
    expect(sCap.civFloatingEvents.some((e) => e.type === 'capture')).toBe(true);
  });
});

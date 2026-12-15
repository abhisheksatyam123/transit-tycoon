/**
 * Wave 28D regression suite:
 * - getFactionTechModifiers(faction) in js/config/civRtsEras.js across all 4 tech modifier tiers
 * - Live integration in civGathering.js (gather boost), civUnits.js (trade shuttle & scholar science boost),
 *   and civCombat.js (attack & armor mitigation)
 * - tickDefensiveBuildingVolleys in civCombat.js (watchtower 1 arrow, castle 3+2 garrison bonus = 5 arrows,
 *   civic_center 2 arrows, sabotage suppression, 24-tick cooldown, 'arrow' VFX, and civWarStats damage/kill recording)
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { getFactionTechModifiers } from '../js/config/civRtsEras.js';
import {
  spawnCivUnit,
  placeCivBuilding,
  tickCivUnits,
  getCivFaction,
} from '../js/simulation/civUnits.js';
import { tickCivGathering } from '../js/simulation/civGathering.js';
import { tickCivCombat, tickDefensiveBuildingVolleys } from '../js/simulation/civCombat.js';
import { getWarStatsSnapshot } from '../js/simulation/civWarStats.js';

describe('Wave 28: Tech Research Bonuses & Defensive Arrow Volleys', () => {
  test('1. getFactionTechModifiers computes cumulative gather, trade, military attack/armor, and science multipliers', () => {
    const base = getFactionTechModifiers(null);
    expect(base).toEqual({
      gatherRateMult: 1,
      tradePayoutMult: 1,
      militaryAttackMult: 1,
      militaryArmorMult: 1,
      scienceRateMult: 1,
      unlockedCounts: { gather: 0, trade: 0, military: 0, science: 0 },
    });

    const partial = getFactionTechModifiers({
      unlockedTechs: ['irrigation_canals', 'wheel_and_chariotry', 'iron_smelting', 'pottery_kilns'],
    });
    expect(partial.gatherRateMult).toBeCloseTo(1.15, 6);
    expect(partial.tradePayoutMult).toBeCloseTo(1.15, 6);
    expect(partial.militaryAttackMult).toBeCloseTo(1.12, 6);
    expect(partial.militaryArmorMult).toBeCloseTo(1.12, 6);
    expect(partial.scienceRateMult).toBeCloseTo(1.15, 6);
    expect(partial.unlockedCounts).toEqual({ gather: 1, trade: 1, military: 1, science: 1 });

    const maxed = getFactionTechModifiers({
      unlockedTechs: new Set([
        'irrigation_canals',
        'crop_rotation',
        'wheel_and_chariotry',
        'coinage_markets',
        'steam_engine',
        'iron_smelting',
        'bessemer_steel',
        'composite_armor',
        'pottery_kilns',
        'printing_press',
        'semiconductor_fab',
        'self_improving_agi',
      ]),
    });
    expect(maxed.gatherRateMult).toBeCloseTo(1.30, 6);
    expect(maxed.tradePayoutMult).toBeCloseTo(1.45, 6);
    expect(maxed.militaryAttackMult).toBeCloseTo(1.36, 6);
    expect(maxed.militaryArmorMult).toBeCloseTo(1.36, 6);
    expect(maxed.scienceRateMult).toBeCloseTo(1.60, 6);
    expect(maxed.unlockedCounts).toEqual({ gather: 2, trade: 3, military: 3, science: 4 });
  });

  test('2. Live tech integration boosts civGathering, trade shuttles & scholar science in civUnits, and attack/armor in civCombat', () => {
    // 2A. Gathering boost via irrigation_canals + crop_rotation
    const gBase = Game.create({ seed: 2801, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const gTech = Game.create({ seed: 2801, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    getCivFaction(gTech.state, 1).unlockedTechs = ['irrigation_canals', 'crop_rotation'];

    const setupGatherer = (state) => {
      state.timeOfDay = 0.5;
      state.civResources = [{ id: 8801, type: 'food', x: 20, y: 20, amount: 5000 }];
      const v = spawnCivUnit(state, { factionId: 1, typeId: 'villager', x: 20, y: 20 });
      v.action = 'gather';
      v.targetResourceId = 8801;
      v.carryAmt = 0;
      return v;
    };
    const vBase = setupGatherer(gBase.state);
    const vTech = setupGatherer(gTech.state);
    tickCivGathering(gBase.state, 0.25);
    tickCivGathering(gTech.state, 0.25);
    expect(vTech.carryAmt).toBeGreaterThan(vBase.carryAmt);

    // 2B. Scholar science & Trade Shuttle payout boost in civUnits.js
    const sBase = Game.create({ seed: 2802, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const sTech = Game.create({ seed: 2802, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    getCivFaction(sTech.state, 1).unlockedTechs = [
      'wheel_and_chariotry',
      'coinage_markets',
      'steam_engine',
      'pottery_kilns',
      'printing_press',
      'semiconductor_fab',
      'self_improving_agi',
    ];

    const setupEconomy = (state) => {
      state.timeOfDay = 0.5;
      const f = getCivFaction(state, 1);
      f.stockpile.science = 0;
      f.stockpile.gold = 0;
      const m1 = placeCivBuilding(state, { factionId: 1, typeId: 'market', x: 12, y: 12, completed: true });
      const m2 = placeCivBuilding(state, { factionId: 1, typeId: 'market', x: 20, y: 12, completed: true });
      spawnCivUnit(state, { factionId: 1, typeId: 'scholar', x: 14, y: 14 });
      const cart = spawnCivUnit(state, { factionId: 1, typeId: 'trade_cart', x: m1.x + 1, y: m1.y + 1 });
      return { f, cart };
    };
    const ecoBase = setupEconomy(sBase.state);
    const ecoTech = setupEconomy(sTech.state);

    for (let i = 0; i < 400; i++) {
      sBase.state.timeOfDay = 0.5;
      sTech.state.timeOfDay = 0.5;
      tickCivUnits(sBase.state, 0.25);
      tickCivUnits(sTech.state, 0.25);
      if ((ecoBase.cart.tradeRoute?.goldEarned || 0) > 0 && (ecoTech.cart.tradeRoute?.goldEarned || 0) > 0) {
        break;
      }
    }
    expect(ecoTech.f.stockpile.science).toBeGreaterThan(ecoBase.f.stockpile.science);
    expect(ecoTech.cart.tradeRoute?.goldEarned || 0).toBeGreaterThan(ecoBase.cart.tradeRoute?.goldEarned || 0);

    // 2C. Combat attack & armor mitigation via iron_smelting, bessemer_steel, composite_armor
    const cRaw = Game.create({ seed: 2803, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const cArmored = Game.create({ seed: 2803, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    cRaw.civSetDiplomacy(1, 2, 'war');
    cArmored.civSetDiplomacy(1, 2, 'war');
    // In cArmored: Faction 2 has all 3 military armor techs; in cRaw: Faction 1 has all 3 attack techs
    getCivFaction(cRaw.state, 1).unlockedTechs = ['iron_smelting', 'bessemer_steel', 'composite_armor'];
    getCivFaction(cArmored.state, 2).unlockedTechs = ['iron_smelting', 'bessemer_steel', 'composite_armor'];

    const setupDuel = (state) => {
      const a = spawnCivUnit(state, { factionId: 1, typeId: 'champion', x: 20, y: 20 });
      const b = spawnCivUnit(state, { factionId: 2, typeId: 'champion', x: 21, y: 20 });
      a.targetUnitId = b.id;
      b.targetUnitId = a.id;
      return { a, b, startHp: b.hp };
    };
    const dRaw = setupDuel(cRaw.state);
    const dArm = setupDuel(cArmored.state);

    tickCivCombat(cRaw.state, 0.25);
    tickCivCombat(cArmored.state, 0.25);

    const dmgWithAttackTech = dRaw.startHp - dRaw.b.hp;
    const dmgVsArmorTech = dArm.startHp - dArm.b.hp;
    expect(dmgWithAttackTech).toBeGreaterThan(dmgVsArmorTech);
  });

  test('3. tickDefensiveBuildingVolleys fires watchtower (1), castle (3+2=5 garrisoned), civic_center (2), respects sabotage & 24-tick cooldown, emits arrow VFX, and logs civWarStats', () => {
    const game = Game.create({ seed: 2804, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const state = game.state;
    game.civSetDiplomacy(1, 2, 'war');
    state.tick = 100;

    state.civBuildings = [];
    state.civUnits = [];

    // 3A. Watchtower -> 1 arrow
    const wt = placeCivBuilding(state, { factionId: 1, typeId: 'watchtower', x: 10, y: 10, completed: true });
    wt.attackCooldown = 0;
    const enemy1 = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 12, y: 12 });
    state.civProjectiles = [];
    state.civRts = state.civRts || {};
    state.civRts.vfxEvents = [];

    tickDefensiveBuildingVolleys(state, null, state.tick);
    expect(state.civProjectiles).toHaveLength(1);
    expect(state.civProjectiles[0].type).toBe('arrow');
    expect(wt.attackCooldown).toBe(24);
    expect(state.civRts.vfxEvents.some((e) => e.kind === 'arrow')).toBe(true);

    // 3B. 24-tick cooldown prevents immediate re-fire
    state.civProjectiles = [];
    tickDefensiveBuildingVolleys(state, null, state.tick + 1);
    expect(state.civProjectiles).toHaveLength(0);
    expect(wt.attackCooldown).toBe(23);

    // 3C. Sabotage suppression blocks volleys
    wt.attackCooldown = 0;
    wt.sabotagedUntilTick = state.tick + 50;
    tickDefensiveBuildingVolleys(state, null, state.tick);
    expect(state.civProjectiles).toHaveLength(0);
    wt.sabotagedUntilTick = 0;

    // 3D. Castle with 3 nearby villagers/archers -> 3 base + 2 garrison bonus = 5 arrows
    state.civBuildings = state.civBuildings.filter((b) => b.id !== wt.id);
    const castle = placeCivBuilding(state, { factionId: 1, typeId: 'castle', x: 30, y: 30, completed: true });
    castle.attackCooldown = 0;
    spawnCivUnit(state, { factionId: 1, typeId: 'villager', x: 31, y: 31 });
    spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 32, y: 31 });
    spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 31, y: 32 });
    const enemy2 = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 33, y: 33 });
    enemy2.hp = 10; // low HP so the 5-arrow volley kills it

    state.civProjectiles = [];
    tickDefensiveBuildingVolleys(state, null, state.tick);
    expect(state.civProjectiles).toHaveLength(5);

    // Advance combat ticks so arrows hit and record damage + kill in civWarStats
    for (let t = 0; t < 30; t++) {
      state.tick += 1;
      tickCivCombat(state, 0.25);
    }
    const snap = getWarStatsSnapshot(state);
    const f1Stats = snap.find((f) => String(f.factionId) === '1');
    expect(f1Stats).toBeTruthy();
    expect(f1Stats.damageDealt).toBeGreaterThan(0);
    expect(f1Stats.kills).toBeGreaterThanOrEqual(1);

    // 3E. Civic Center -> 2 base arrows
    state.civBuildings = state.civBuildings.filter((b) => b.id !== castle.id);
    // Move garrison units away from civic_center so we verify exact 2 base arrows
    for (const u of state.civUnits) {
      if (u.factionId === 1) {
        u.x = 2;
        u.y = 2;
      }
    }
    const cc = placeCivBuilding(state, { factionId: 1, typeId: 'civic_center', x: 48, y: 48, completed: true });
    cc.attackCooldown = 0;
    spawnCivUnit(state, { factionId: 2, typeId: 'spearman', x: 51, y: 51 });
    state.civProjectiles = [];
    tickDefensiveBuildingVolleys(state, null, state.tick);
    expect(state.civProjectiles).toHaveLength(2);
    expect(enemy1.hp).toBeGreaterThanOrEqual(0);
  });
});

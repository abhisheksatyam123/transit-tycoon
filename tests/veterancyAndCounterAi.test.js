/**
 * Wave 30D regression suite:
 * - getUnitVeterancy & kill/promotion logic in js/simulation/civCombat.js
 *   (Veteran at 3+ kills with 1.15x attack & +15% maxHp; Elite at 8+ kills with 1.30x attack & +30% maxHp;
 *   melee + ranged projectile kills; floating ★ Veteran! / ★★ Elite! events)
 * - drawCivUnit in js/renderer/civSprites.js rendering silver/gold veterancy chevron badges with balanced save/restore
 * - saveMigrate.js preservation & sanitization of unit.kills and unit.veterancyRank (0 | 1 | 2)
 * - pickCounterUnitType & tickCivRivalAi counter-training in js/simulation/civRivalAi.js
 *   (pikeman vs cavalry, skirmisher vs ranged, knight/hussar vs siege)
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { getUnitVeterancy, tickCivCombat } from '../js/simulation/civCombat.js';
import { spawnCivUnit, placeCivBuilding, getCivFaction } from '../js/simulation/civUnits.js';
import { pickCounterUnitType, tickCivRivalAi } from '../js/simulation/civRivalAi.js';
import { drawCivUnit } from '../js/renderer/civSprites.js';
import { migrate } from '../js/simulation/saveMigrate.js';

function createMockCtx() {
  let saveDepth = 0;
  let nanArgs = 0;
  let drawCalls = 0;
  const checkArgs = (args) => {
    for (const a of args) {
      if (typeof a === 'number' && Number.isNaN(a)) nanArgs++;
    }
  };
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    save() { saveDepth++; },
    restore() { saveDepth--; },
    translate(...a) { checkArgs(a); },
    rotate(...a) { checkArgs(a); },
    scale(...a) { checkArgs(a); },
    beginPath() {},
    closePath() {},
    moveTo(...a) { checkArgs(a); },
    lineTo(...a) { checkArgs(a); },
    quadraticCurveTo(...a) { checkArgs(a); },
    bezierCurveTo(...a) { checkArgs(a); },
    arc(...a) { checkArgs(a); },
    ellipse(...a) { checkArgs(a); },
    rect(...a) { checkArgs(a); },
    fill() { drawCalls++; },
    stroke() { drawCalls++; },
    fillRect(...a) { checkArgs(a); drawCalls++; },
    strokeRect(...a) { checkArgs(a); drawCalls++; },
    clearRect(...a) { checkArgs(a); },
    fillText(...a) { checkArgs(a); drawCalls++; },
    strokeText(...a) { checkArgs(a); drawCalls++; },
    measureText() { return { width: 20 }; },
    setLineDash() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };
  return {
    ctx,
    getStats: () => ({ saveDepth, nanArgs, drawCalls }),
  };
}

describe('Wave 30: Veterancy, Badges & Counter-AI', () => {
  test('1. getUnitVeterancy & civCombat melee + ranged projectile kills promote to Veteran (3+) and Elite (8+) with attack/HP bumps & floating events', () => {
    // Threshold unit tests
    expect(getUnitVeterancy(null)).toEqual({ rank: 0, label: 'Recruit', attackMult: 1.0, hpBonus: 0, kills: 0 });
    expect(getUnitVeterancy({ kills: 2 })).toEqual({ rank: 0, label: 'Recruit', attackMult: 1.0, hpBonus: 0, kills: 2 });
    expect(getUnitVeterancy({ kills: 3 })).toEqual({ rank: 1, label: 'Veteran', attackMult: 1.15, hpBonus: 0.15, kills: 3 });
    expect(getUnitVeterancy({ kills: 7 })).toEqual({ rank: 1, label: 'Veteran', attackMult: 1.15, hpBonus: 0.15, kills: 7 });
    expect(getUnitVeterancy({ kills: 8 })).toEqual({ rank: 2, label: 'Elite', attackMult: 1.3, hpBonus: 0.3, kills: 8 });

    // Live melee promotion to Veteran (3 kills) and Elite (8 kills)
    const game = Game.create({ seed: 3001, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const state = game.state;
    game.civSetDiplomacy(1, 2, 'war');
    state.civUnits = [];
    state.civBuildings = [];

    const champ = spawnCivUnit(state, { factionId: 1, typeId: 'champion', x: 20, y: 20 });
    const baseMaxHp = champ.maxHp;

    for (let k = 0; k < 3; k++) {
      const foe = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 21, y: 20 });
      foe.hp = 1;
      champ.attackCooldown = 0;
      champ.targetUnitId = foe.id;
      tickCivCombat(state, 0.25);
    }

    expect(champ.kills).toBe(3);
    expect(champ.veterancyRank).toBe(1);
    expect(champ.maxHp).toBe(Math.round(baseMaxHp * 1.15));
    expect(state.civFloatingEvents.some((e) => e.unitId === champ.id && e.text === '★ Veteran!')).toBe(true);

    for (let k = 3; k < 8; k++) {
      const foe = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 21, y: 20 });
      foe.hp = 1;
      champ.attackCooldown = 0;
      champ.targetUnitId = foe.id;
      tickCivCombat(state, 0.25);
    }

    expect(champ.kills).toBe(8);
    expect(champ.veterancyRank).toBe(2);
    expect(champ.maxHp).toBeGreaterThanOrEqual(Math.round(baseMaxHp * 1.29));
    expect(state.civFloatingEvents.some((e) => e.unitId === champ.id && e.text === '★★ Elite!')).toBe(true);

    // Live ranged projectile kill credits archer.kills and promotes at 3 kills
    const archer = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 35, y: 35 });
    for (let k = 0; k < 3; k++) {
      const target = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 37, y: 35 });
      target.hp = 1;
      archer.attackCooldown = 0;
      archer.targetUnitId = target.id;
      for (let t = 0; t < 20 && target.action !== 'dead'; t++) {
        tickCivCombat(state, 0.25);
      }
    }
    expect(archer.kills).toBe(3);
    expect(archer.veterancyRank).toBe(1);
  });

  test('2. drawCivUnit renders silver (Veteran) and gold (Elite) chevron badges with balanced ctx.save/restore', () => {
    const mock0 = createMockCtx();
    const mock1 = createMockCtx();
    const mock2 = createMockCtx();

    const baseUnit = { id: 1, typeId: 'champion', factionId: 1, x: 10, y: 10, hp: 100, maxHp: 100, action: 'idle', dir: 0 };
    drawCivUnit(mock0.ctx, 100, 100, 1.0, { ...baseUnit, kills: 0, veterancyRank: 0 }, '#3b82f6', 0);
    drawCivUnit(mock1.ctx, 100, 100, 1.0, { ...baseUnit, kills: 3, veterancyRank: 1 }, '#3b82f6', 0);
    drawCivUnit(mock2.ctx, 100, 100, 1.0, { ...baseUnit, kills: 8, veterancyRank: 2 }, '#3b82f6', 0);

    for (const m of [mock0, mock1, mock2]) {
      const stats = m.getStats();
      expect(stats.saveDepth).toBe(0);
      expect(stats.nanArgs).toBe(0);
      expect(stats.drawCalls).toBeGreaterThan(0);
    }

    expect(mock1.getStats().drawCalls).toBeGreaterThan(mock0.getStats().drawCalls);
    expect(mock2.getStats().drawCalls).toBeGreaterThan(mock1.getStats().drawCalls);
  });

  test('3. saveMigrate preserves and sanitizes unit.kills and unit.veterancyRank (0 | 1 | 2)', () => {
    const game = Game.create({ seed: 3002, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const st = game.state;

    const uValid = spawnCivUnit(st, { factionId: 1, typeId: 'champion', x: 15, y: 15 });
    uValid.kills = 9.7;
    uValid.veterancyRank = 2;

    const uClampHigh = spawnCivUnit(st, { factionId: 1, typeId: 'archer', x: 16, y: 15 });
    uClampHigh.kills = 5;
    uClampHigh.veterancyRank = 99;

    const uBad = spawnCivUnit(st, { factionId: 1, typeId: 'spearman', x: 17, y: 15 });
    uBad.kills = -4;
    uBad.veterancyRank = NaN;

    const migrated = migrate(JSON.parse(JSON.stringify(st)));
    const mValid = migrated.civUnits.find((u) => u.id === uValid.id);
    const mHigh = migrated.civUnits.find((u) => u.id === uClampHigh.id);
    const mBad = migrated.civUnits.find((u) => u.id === uBad.id);

    expect(mValid.kills).toBe(9);
    expect(mValid.veterancyRank).toBe(2);

    expect(mHigh.kills).toBe(5);
    expect(mHigh.veterancyRank).toBe(2);

    expect(mBad.kills).toBe(0);
    expect(mBad.veterancyRank).toBe(0);
  });

  test('4. pickCounterUnitType & tickCivRivalAi counter-train pikeman vs cavalry, skirmisher vs ranged, and knight/hussar vs siege', () => {
    const game = Game.create({ seed: 3003, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const state = game.state;
    game.civSetDiplomacy(1, 2, 'war');

    const rival = getCivFaction(state, 2);
    rival.eraIndex = 3;
    rival.unlockedTechs = ['stone_tools', 'archery', 'iron_smelting', 'phalanx_pikes', 'stirrups_barding', 'heavy_cavalry_chivalry', 'gunpowder'];
    rival.stockpile.food = 5000;
    rival.stockpile.wood = 5000;
    rival.stockpile.gold = 5000;
    rival.stockpile.iron = 5000;

    // 4A. Cavalry-heavy hostile army -> pikeman
    state.civUnits = [];
    for (let i = 0; i < 4; i++) {
      spawnCivUnit(state, { factionId: 1, typeId: 'knight', x: 15 + i, y: 15 });
    }
    expect(pickCounterUnitType(state, rival, ['pikeman', 'skirmisher', 'knight'])).toBe('pikeman');

    // 4B. Ranged-heavy hostile army -> skirmisher
    state.civUnits = [];
    for (let i = 0; i < 4; i++) {
      spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 15 + i, y: 15 });
    }
    expect(pickCounterUnitType(state, rival, ['pikeman', 'skirmisher', 'knight'])).toBe('skirmisher');

    // 4C. Siege-heavy hostile army -> knight or hussar
    state.civUnits = [];
    for (let i = 0; i < 3; i++) {
      spawnCivUnit(state, { factionId: 1, typeId: 'trebuchet', x: 15 + i, y: 15 });
    }
    const siegeCounter = pickCounterUnitType(state, rival, ['pikeman', 'skirmisher', 'knight', 'hussar']);
    expect(['knight', 'hussar']).toContain(siegeCounter);

    // 4D. tickCivRivalAi queues counter-unit in Rival barracks against cavalry threat
    state.civUnits = [];
    for (let i = 0; i < 5; i++) {
      spawnCivUnit(state, { factionId: 1, typeId: 'knight', x: 12 + i, y: 12 });
    }
    const rivalBarracks = placeCivBuilding(state, {
      factionId: 2,
      typeId: 'barracks',
      x: 42,
      y: 42,
      completed: true,
    });
    expect(rivalBarracks).toBeTruthy();

    state.tick = 120;
    rival.aiLastActionTick = -100;
    tickCivRivalAi(state, 0.25);
    expect(rivalBarracks.trainQueue.some((q) => q.typeId === 'pikeman')).toBe(true);
  });
});

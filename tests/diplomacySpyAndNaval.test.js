/**
 * Wave 20D regression suite:
 * - Diplomacy & Tribute: civSendTribute, civSetDiplomacy ('war', 'neutral', 'ally'), HUD payload compatibility
 * - Spy Espionage: sabotage (building stun + HP damage), bribe (unit conversion + general/wonder immunity),
 *   steal_tech (tech unlock + science fallback), and cooldown enforcement
 * - Naval Transports: civEmbarkUnit / civDisembarkTransport (capacity 6, position sync, combat/movement
 *   suppression while embarked, coastal disembark, destroyed-transport cleanup, saveMigrate persistence,
 *   and transport_ship passenger badge rendering)
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { spawnCivUnit, placeCivBuilding, getCivFaction, tickCivUnits } from '../js/simulation/civUnits.js';
import { tickCivCombat } from '../js/simulation/civCombat.js';
import {
  getDiplomacyState,
  areFactionsHostile,
} from '../js/simulation/civDiplomacy.js';
import {
  TRANSPORT_MAX_PASSENGERS,
  tickCivNaval,
} from '../js/simulation/civNaval.js';
import { migrate } from '../js/simulation/saveMigrate.js';
import { drawAoeNavalModel } from '../js/renderer/models/aoeNavalModels.js';

function createCivGame(seed = 77) {
  return Game.create({
    seed,
    width: 64,
    height: 64,
    settings: { ...CIV_RTS_MODE_SETTINGS },
  });
}

function findLandSpot(state, startX = 10, startY = 10) {
  const { width, height, tiles } = state.map;
  for (let y = startY; y < height - 4; y++) {
    for (let x = startX; x < width - 4; x++) {
      const t = tiles[y * width + x];
      if (t && !t.isWater && t.terrain !== 'water' && t.terrain !== 'deep_water') {
        return { x, y };
      }
    }
  }
  return { x: 10, y: 10 };
}

function createNavalMockCtx() {
  let saveDepth = 0;
  let drawCalls = 0;
  let nanArgs = 0;
  const drawnTexts = [];

  const checkFinite = (...args) => {
    for (let i = 0; i < args.length; i++) {
      if (typeof args[i] === 'number' && !Number.isFinite(args[i])) nanArgs++;
    }
  };

  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() { saveDepth++; },
    restore() { saveDepth--; },
    translate(x, y) { checkFinite(x, y); },
    rotate(a) { checkFinite(a); },
    scale(x, y) { checkFinite(x, y); },
    beginPath() {},
    closePath() {},
    moveTo(x, y) { checkFinite(x, y); },
    lineTo(x, y) { checkFinite(x, y); },
    quadraticCurveTo(a, b, c, d) { checkFinite(a, b, c, d); },
    bezierCurveTo(a, b, c, d, e, f) { checkFinite(a, b, c, d, e, f); },
    arc(x, y, r, s, e) { checkFinite(x, y, r, s, e); },
    ellipse(x, y, rx, ry, rot, s, e) { checkFinite(x, y, rx, ry, rot, s, e); },
    rect(x, y, w, h) { checkFinite(x, y, w, h); },
    fill() { drawCalls++; },
    stroke() { drawCalls++; },
    fillRect(x, y, w, h) { checkFinite(x, y, w, h); drawCalls++; },
    strokeRect(x, y, w, h) { checkFinite(x, y, w, h); drawCalls++; },
    fillText(txt, x, y) { checkFinite(x, y); drawnTexts.push(String(txt)); drawCalls++; },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };

  return {
    ctx,
    getStats: () => ({ saveDepth, drawCalls, nanArgs, drawnTexts }),
  };
}

describe('Wave 20: Diplomacy, Spy Abilities & Naval Transport', () => {
  test('civSendTribute transfers resources, increases relationScore, and rejects insufficient stockpile', () => {
    const game = createCivGame(101);
    const state = game.state;
    const f1 = getCivFaction(state, 1);
    const f2 = getCivFaction(state, 2);
    expect(f1).toBeTruthy();
    expect(f2).toBeTruthy();

    f1.stockpile.gold = 300;
    f2.stockpile.gold = 50;
    game.civSetDiplomacy(1, 2, 'neutral');
    const pairKey = '1:2';
    const beforeRel = state.civDiplomacy[pairKey].relationScore;

    const okRes = game.civSendTribute(1, 2, 'gold', 150);
    expect(okRes.ok).toBe(true);
    expect(f1.stockpile.gold).toBe(150);
    expect(f2.stockpile.gold).toBe(200);
    expect(okRes.relationScore).toBeGreaterThan(beforeRel);
    expect(state.civDiplomacy[pairKey].relationScore).toBe(okRes.relationScore);

    // Insufficient stockpile rejection leaves stockpiles untouched
    const failRes = game.civSendTribute(1, 2, 'gold', 999);
    expect(failRes.ok).toBe(false);
    expect(failRes.reason).toBe('insufficient_resource');
    expect(f1.stockpile.gold).toBe(150);
    expect(f2.stockpile.gold).toBe(200);
  });

  test('civSetDiplomacy switches war, neutral, and ally via positional args and HUD object payloads', () => {
    const game = createCivGame(102);
    const state = game.state;

    // Positional 'war'
    const warRes = game.civSetDiplomacy(1, 2, 'war');
    expect(warRes.ok).toBe(true);
    expect(getDiplomacyState(state, 1, 2)).toBe('war');
    expect(areFactionsHostile(state, 1, 2)).toBe(true);

    // HUD-style object payload { factionId, targetFactionId, state: 'neutral' }
    const neutralRes = game.civSetDiplomacy({
      factionId: 1,
      targetFactionId: 2,
      state: 'neutral',
    });
    expect(neutralRes.ok).toBe(true);
    expect(getDiplomacyState(state, 1, 2)).toBe('neutral');
    expect(areFactionsHostile(state, 1, 2)).toBe(false);

    // Positional 'ally' -> maps cleanly to 'alliance'
    const allyRes = game.civSetDiplomacy(1, 2, 'ally');
    expect(allyRes.ok).toBe(true);
    expect(allyRes.state).toBe('alliance');
    expect(getDiplomacyState(state, 1, 2)).toBe('alliance');
    expect(areFactionsHostile(state, 1, 2)).toBe(false);

    // Object payload with { factionA, factionB, stance: 'war' }
    const backToWar = game.civSetDiplomacy({ factionA: 1, factionB: 2, stance: 'war' });
    expect(backToWar.ok).toBe(true);
    expect(getDiplomacyState(state, 1, 2)).toBe('war');
  });

  test('civSpyAction supports sabotage, bribe (with general/wonder immunity), steal_tech (with science fallback), and cooldowns', () => {
    const game = createCivGame(103);
    const state = game.state;
    const f1 = getCivFaction(state, 1);
    const f2 = getCivFaction(state, 2);
    game.civSetDiplomacy(1, 2, 'war');
    f1.stockpile.gold = 2000;
    f1.stockpile.science = 100;
    f1.unlockedTechs = ['stone_tools'];
    f2.unlockedTechs = ['stone_tools', 'bronze_working'];

    const spot = findLandSpot(state, 14, 14);
    const spy = spawnCivUnit(state, { factionId: 1, typeId: 'spy', x: spot.x, y: spot.y });
    const enemyBarracks = placeCivBuilding(state, { factionId: 2, typeId: 'barracks', x: spot.x + 2, y: spot.y, built: true, completed: true });
    const enemyInfantry = spawnCivUnit(state, { factionId: 2, typeId: 'swordsman', x: spot.x + 1, y: spot.y + 1 });
    const enemyGeneral = spawnCivUnit(state, { factionId: 2, typeId: 'general', x: spot.x + 2, y: spot.y + 1 });
    const enemyWonderUnit = spawnCivUnit(state, { factionId: 2, typeId: 'swordsman', x: spot.x + 3, y: spot.y + 1 });
    enemyWonderUnit.isWonder = true;

    // 1. Sabotage via HUD-style payload { spyId, action, targetBuildingId, targetFactionId }
    const prevHp = enemyBarracks.hp;
    const sabRes = game.civSpyAction({
      spyId: spy.id,
      action: 'sabotage',
      targetBuildingId: enemyBarracks.id,
      targetFactionId: 2,
    });
    expect(sabRes.ok).toBe(true);
    expect(enemyBarracks.hp).toBeLessThan(prevHp);
    expect(enemyBarracks.sabotagedUntilTick).toBeGreaterThan(state.tick);
    expect(enemyBarracks.productionStunTicks).toBeGreaterThan(0);

    // 2. Cooldown enforcement immediately after sabotage
    const cdRes = game.civSpyAction(spy.id, 'bribe', enemyInfantry.id);
    expect(cdRes.ok).toBe(false);
    expect(cdRes.reason).toBe('spy_on_cooldown');
    expect(cdRes.remainingTicks).toBeGreaterThan(0);

    // Advance past sabotage cooldown
    state.tick += 200;

    // 3. Bribe immunity for General and Wonder units
    const genBribe = game.civSpyAction(spy.id, 'bribe', enemyGeneral.id);
    expect(genBribe.ok).toBe(false);
    expect(genBribe.reason).toBe('target_immune_to_bribe');
    expect(enemyGeneral.factionId).toBe(2);

    const wonderBribe = game.civSpyAction(spy.id, 'bribe', enemyWonderUnit.id);
    expect(wonderBribe.ok).toBe(false);
    expect(wonderBribe.reason).toBe('target_immune_to_bribe');

    // 4. Bribe converts standard enemy unit & deducts gold
    const goldBefore = f1.stockpile.gold;
    const bribeRes = game.civSpyAction(spy.id, 'bribe', enemyInfantry.id);
    expect(bribeRes.ok).toBe(true);
    expect(enemyInfantry.factionId).toBe(1);
    expect(f1.stockpile.gold).toBeLessThan(goldBefore);

    // 5. Steal Tech unlocks enemy tech, then falls back to science boost
    state.tick += 200;
    const stealRes1 = game.civSpyAction(spy.id, 'steal_tech', 2);
    expect(stealRes1.ok).toBe(true);
    expect(stealRes1.stolenTechId).toBe('bronze_working');
    expect(f1.unlockedTechs.includes('bronze_working')).toBe(true);

    state.tick += 200;
    const sciBefore = f1.stockpile.science;
    const stealRes2 = game.civSpyAction(spy.id, 'steal_tech', 2);
    expect(stealRes2.ok).toBe(true);
    expect(stealRes2.stolenTechId).toBe(null);
    expect(stealRes2.scienceBoost).toBe(120);
    expect(f1.stockpile.science).toBe(sciBefore + 120);
  });

  test('civEmbarkUnit & civDisembarkTransport enforce capacity 6, sync position, suppress combat/move, disembark, persist, clean up on sink, and render badge', () => {
    const game = createCivGame(104);
    const state = game.state;
    const spot = findLandSpot(state, 16, 16);

    const transport = spawnCivUnit(state, { factionId: 1, typeId: 'transport_ship', x: spot.x, y: spot.y });
    const passengers = [];
    for (let i = 0; i < TRANSPORT_MAX_PASSENGERS + 1; i++) {
      passengers.push(spawnCivUnit(state, {
        factionId: 1,
        typeId: 'swordsman',
        x: spot.x + (i % 3) * 0.3,
        y: spot.y + Math.floor(i / 3) * 0.3,
      }));
    }

    // Embark up to capacity 6
    for (let i = 0; i < TRANSPORT_MAX_PASSENGERS; i++) {
      const res = game.civEmbarkUnit({ unitId: passengers[i].id, transportId: transport.id });
      expect(res.ok).toBe(true);
      expect(passengers[i].embarkedIn).toBe(transport.id);
      expect(passengers[i].action).toBe('riding');
    }
    expect(transport.passengers.length).toBe(6);

    // 7th unit rejected with transport_full
    const overflow = game.civEmbarkUnit({ unitId: passengers[6].id, transportId: transport.id });
    expect(overflow.ok).toBe(false);
    expect(overflow.reason).toBe('transport_full');

    // Position sync & movement/combat suppression while embarked
    const enemyNearby = spawnCivUnit(state, { factionId: 2, typeId: 'swordsman', x: spot.x + 5, y: spot.y + 5 });
    const enemyHpBefore = enemyNearby.hp;
    transport.x = spot.x + 5;
    transport.y = spot.y + 5;
    passengers[0].targetX = spot.x + 20;
    passengers[0].targetY = spot.y + 20;
    tickCivNaval(state);
    tickCivUnits(state, 0.25);
    tickCivCombat(state, 0.25);

    expect(passengers[0].x).toBe(transport.x);
    expect(passengers[0].y).toBe(transport.y);
    expect(passengers[0].targetX).toBe(null);
    expect(passengers[0].action).toBe('riding');
    // Embarked passengers must not attack adjacent enemy
    expect(enemyNearby.hp).toBe(enemyHpBefore);

    // Passenger badge rendering on transport_ship
    const { ctx, getStats } = createNavalMockCtx();
    drawAoeNavalModel(ctx, { ...transport, passengers: [1, 2, 3] }, {
      typeId: 'transport_ship',
      era: 2,
      nightAlpha: 0,
      phase: 0.4,
    });
    const renderStats = getStats();
    expect(renderStats.saveDepth).toBe(0);
    expect(renderStats.nanArgs).toBe(0);
    expect(renderStats.drawCalls).toBeGreaterThan(0);
    expect(renderStats.drawnTexts.includes('3')).toBe(true);

    // Save/migrate round-trip preserves transport.passengers & unit.embarkedIn
    const cloned = JSON.parse(JSON.stringify(state));
    const migrated = migrate(cloned);
    const mTransport = migrated.civUnits.find((u) => u.id === transport.id);
    const mPassenger0 = migrated.civUnits.find((u) => u.id === passengers[0].id);
    expect(mTransport.passengers.length).toBe(6);
    expect(mPassenger0.embarkedIn).toBe(transport.id);

    // Coastal disembark onto passable land
    const disRes = game.civDisembarkTransport({ transportId: transport.id, x: spot.x, y: spot.y });
    expect(disRes.ok).toBe(true);
    expect(disRes.disembarkedIds.length).toBe(6);
    expect(transport.passengers.length).toBe(0);
    for (let i = 0; i < 6; i++) {
      expect(passengers[i].embarkedIn).toBe(null);
      expect(passengers[i].action).toBe('idle');
    }

    // Destroyed-transport cleanup: re-embark 2 units, sink transport, tickCivNaval
    game.civEmbarkUnit({ unitId: passengers[0].id, transportId: transport.id });
    game.civEmbarkUnit({ unitId: passengers[1].id, transportId: transport.id });
    transport.x = spot.x;
    transport.y = spot.y;
    tickCivNaval(state);
    transport.hp = 0;
    transport.action = 'dead';
    tickCivNaval(state);
    expect(transport.passengers.length).toBe(0);
    expect(passengers[0].embarkedIn).toBe(null);
    expect(passengers[1].embarkedIn).toBe(null);
    expect(passengers[0].action).toBe('idle');
  });
});

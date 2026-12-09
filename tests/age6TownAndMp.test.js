/**
 * Wave 11 Track 11C tests — Age VI Smart-City Town Evolution,
 * Multiplayer `age6` Victory Mode & Five-Year Plan Goal.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { Game } from '../js/simulation/game.js';
import { executeCommand } from '../js/simulation/commandBus.js';
import { TECH_AGES } from '../js/config/techTree.js';
import { VICTORY_MODES, initMpVictory, getMpStandings, evaluateMpVictory } from '../js/simulation/mpVictory.js';
import { RoomHub, VALID_VICTORY_MODES } from '../server/rooms.js';
import {
  ERA_HOUSES,
  eraHouse,
  minAgeForHouse,
  houseAllowedForState,
  eraCandidates,
  eraCandidatesForState,
  pickEraHouseForState,
} from '../js/simulation/buildingEras.js';
import { minAgeForLargeGroup } from '../js/simulation/largeHouses.js';
import { HOUSE_POP, recomputePopulation } from '../js/simulation/towns.js';
import { maxHouseLevel, growTown } from '../js/simulation/loco/townGrow.js';
import { REPUBLIC_FIVE_YEAR_GOALS, getGoals, randomGoalSnapshot, evaluateRandomGoals } from '../js/simulation/randomGoals.js';

function makeCompetitiveGame(seed = 1101) {
  const g = flatGame(seed);
  g.state.company.money = 1_000_000;
  const guest = g.createHumanCompany('AI Transit Corp.', '#06b6d4');
  guest.money = 1_000_000;
  return { g, guest };
}

function makeMockPeer(id) {
  const sent = [];
  let onMsg = null;
  let onCls = null;
  return {
    id,
    sent,
    send(raw) { sent.push(JSON.parse(raw)); },
    onMessage(fn) { onMsg = fn; },
    onClose(fn) { onCls = fn; },
    recv(obj) { if (onMsg) onMsg(JSON.stringify(obj)); },
    close() { if (onCls) onCls(); },
  };
}

describe('Wave 11C — Multiplayer age6 Victory Mode & RoomHub', () => {
  test('VICTORY_MODES includes age6 and does NOT trigger at Age V, DOES trigger at Age VI', () => {
    expect(VICTORY_MODES).toEqual(['sandbox', 'age5', 'age6', 'net_worth']);

    const { g, guest } = makeCompetitiveGame(1110);
    initMpVictory(g.state, { mode: 'age6' });

    const events = [];
    g.on('mpVictory', (w) => events.push(w));

    // Host reaches Age V (Tier 4 -> index 4): must NOT trigger age6 victory
    expect(g.unlockTech('automation_robotics', { free: true, owner: null }).ok).toBe(true);
    expect(evaluateMpVictory(g.state)).toBeNull();
    expect(g.state.mpVictory.winner).toBeNull();
    expect(events.length).toBe(0);

    // Standings in age6 mode: progress = ageIndex / 5, sorted by ageIndex desc then netWorth desc
    const mid = getMpStandings(g.state);
    expect(mid.length).toBe(2);
    expect(mid[0].companyId).toBeNull();
    expect(mid[0].rank).toBe(1);
    expect(mid[0].ageIndex).toBe(4);
    expect(mid[0].progress).toBeCloseTo(4 / 5, 6);
    expect(mid[1].companyId).toBe(guest.id);
    expect(mid[1].rank).toBe(2);
    expect(mid[1].ageIndex).toBe(0);
    expect(mid[1].progress).toBeCloseTo(0, 6);

    // Guest unlocks Tier 5 tech -> Age VI (index 5) -> Guest wins!
    expect(g.unlockTech('neural_compute_grid', { free: true, owner: guest.id }).ok).toBe(true);
    expect(g.state.mpVictory.winner).not.toBeNull();
    expect(g.state.mpVictory.winner.companyId).toBe(guest.id);
    expect(g.state.mpVictory.winner.mode).toBe('age6');
    expect(g.state.mpVictory.winner.reason).toBe('Reached Age VI: AI & Robotics Age');
    expect(events.length).toBe(1);
    expect(events[0].companyId).toBe(guest.id);

    const finalStandings = getMpStandings(g.state);
    expect(finalStandings[0].companyId).toBe(guest.id);
    expect(finalStandings[0].rank).toBe(1);
    expect(finalStandings[0].ageIndex).toBe(5);
    expect(finalStandings[0].ageRoman).toBe('VI');
    expect(finalStandings[0].progress).toBeCloseTo(1, 6);
    expect(finalStandings[0].isWinner).toBe(true);

    // Once won, subsequent evaluations return null
    expect(evaluateMpVictory(g.state)).toBeNull();
  });

  test('sandbox standings scale progress by TECH_AGES.length - 1', () => {
    const { g } = makeCompetitiveGame(1111);
    initMpVictory(g.state, { mode: 'sandbox' });
    expect(g.unlockTech('automation_robotics', { free: true, owner: null }).ok).toBe(true);
    const standings = getMpStandings(g.state);
    const hostRow = standings.find((r) => r.companyId === null);
    expect(hostRow.ageIndex).toBe(4);
    expect(hostRow.progress).toBeCloseTo(4 / Math.max(1, TECH_AGES.length - 1), 6);
  });

  test('server/rooms.js accepts age6 in VALID_VICTORY_MODES and room_config', () => {
    expect(VALID_VICTORY_MODES.has('age6')).toBe(true);
    const hub = new RoomHub();
    const host = makeMockPeer('p_host');
    hub.addPeer(host);

    host.recv({ type: 'room_create', name: 'Host' });
    host.sent.length = 0;
    host.recv({ type: 'room_config', victoryMode: 'age6' });
    const lobby = host.sent.find((m) => m.type === 'lobby_state');
    expect(lobby).toBeDefined();
    expect(lobby.room.config.victoryMode).toBe('age6');
    expect(lobby.room.victoryMode).toBe('age6');
  });
});

describe('Wave 11C — Smart-City Town Evolution (buildingEras, largeHouses, towns, townGrow)', () => {
  test('HOUSE_POP adds level 5 = 210 without changing indices 0..4', () => {
    expect(HOUSE_POP).toEqual([0, 18, 40, 75, 130, 210]);
    const g = flatGame(1120);
    const town = g.state.towns[0];
    const t = g.state.map.tiles[town.y * g.state.map.width + town.x];
    t.building = { type: 'house', townId: town.id, level: 5, variant: 3 };
    town.houses = [{ x: town.x, y: town.y }];
    expect(recomputePopulation(g.state, town)).toBe(213);
  });

  test('minAgeForHouse & minAgeForLargeGroup map 0..5 while preserving 0..4', () => {
    expect(minAgeForHouse({ min: 0 })).toBe(0);
    expect(minAgeForHouse({ min: 1935 })).toBe(1);
    expect(minAgeForHouse({ min: 1963 })).toBe(2);
    expect(minAgeForHouse({ min: 1975 })).toBe(3);
    expect(minAgeForHouse({ min: 1985 })).toBe(4);
    expect(minAgeForHouse({ min: 2030 })).toBe(5);
    expect(minAgeForHouse({ min: 2035, ageTier: 5 })).toBe(5);

    expect(minAgeForLargeGroup({ minYear: 0 })).toBe(0);
    expect(minAgeForLargeGroup({ minYear: 1950 })).toBe(1);
    expect(minAgeForLargeGroup({ minYear: 1960 })).toBe(2);
    expect(minAgeForLargeGroup({ minYear: 1983 })).toBe(3);
    expect(minAgeForLargeGroup({ minYear: 2000 })).toBe(4);
    expect(minAgeForLargeGroup({ minYear: 2035 })).toBe(5);
  });

  test('Age VI smart-city houses (101, 102) appear only at Age VI in techDrivenAges and never in Classic < 2035', () => {
    const eco = eraHouse(101);
    const arco = eraHouse(102);
    expect(eco).toBeDefined();
    expect(eco.name).toBe('Smart Eco-Tower');
    expect(eco.ageTier).toBe(5);
    expect(eco.levels).toEqual([3, 4, 5]);
    expect(arco).toBeDefined();
    expect(arco.name).toBe('AI Arcology Block');
    expect(arco.ageTier).toBe(5);
    expect(arco.levels).toEqual([4, 5]);

    // Classic Mode (year 2034): 101 and 102 are excluded
    const classicState = { date: { year: 2034 }, settings: { buildingEras: true, techDrivenAges: false } };
    expect(houseAllowedForState(classicState, eco)).toBe(false);
    expect(houseAllowedForState(classicState, arco)).toBe(false);
    const classicCands = eraCandidatesForState(classicState, 4).map((h) => h.id);
    expect(classicCands.includes(101)).toBe(false);
    expect(classicCands.includes(102)).toBe(false);
    expect(eraCandidates(4, 2000).some((h) => h.id === 101 || h.id === 102)).toBe(false);

    // Tech-Driven Ages at Age V (index 4): 101 and 102 are still excluded
    const age5State = {
      date: { year: 1950 },
      settings: { buildingEras: true, techDrivenAges: true },
      research: { unlocked: ['automation_robotics'] },
    };
    expect(houseAllowedForState(age5State, eco)).toBe(false);
    expect(houseAllowedForState(age5State, arco)).toBe(false);
    const age5Cands = eraCandidatesForState(age5State, 5).map((h) => h.id);
    expect(age5Cands.includes(101)).toBe(false);
    expect(age5Cands.includes(102)).toBe(false);

    // Tech-Driven Ages at Age VI (index 5): level 5 returns [101, 102]
    const age6State = {
      date: { year: 1950 },
      settings: { buildingEras: true, techDrivenAges: true },
      research: { unlocked: ['neural_compute_grid'] },
    };
    expect(houseAllowedForState(age6State, eco)).toBe(true);
    expect(houseAllowedForState(age6State, arco)).toBe(true);
    const age6Cands = eraCandidatesForState(age6State, 5).map((h) => h.id);
    expect(age6Cands).toEqual([101, 102]);
    const picked = pickEraHouseForState(age6State, { int: (a) => a }, 5);
    expect(picked).toBe(101);
  });

  test('townGrow maxHouseLevel raises cap from 4 to 5 ONLY at Age VI + techDrivenAges + top-tier town size', () => {
    const bigTown = { size: 4 };
    const smallTown = { size: 0 };

    const classic = { settings: { techDrivenAges: false }, research: { unlocked: ['neural_compute_grid'] } };
    expect(maxHouseLevel(classic, bigTown)).toBe(4);

    const age5 = { settings: { techDrivenAges: true }, research: { unlocked: ['automation_robotics'] } };
    expect(maxHouseLevel(age5, bigTown)).toBe(4);

    const age6 = { settings: { techDrivenAges: true }, research: { unlocked: ['neural_compute_grid'] } };
    expect(maxHouseLevel(age6, bigTown)).toBe(5);
    expect(maxHouseLevel(age6, smallTown)).toBe(2);
  });

  test('growTown upgrades a level-4 house to level 5 with an Age VI smart-city houseId at Age VI', () => {
    const g = Game.create({
      seed: 1125,
      width: 32,
      height: 32,
      townCount: 1,
      industryCount: 0,
      settings: { buildingEras: true, techDrivenAges: true },
    });
    g.state.research = { points: 0, totalEarned: 0, unlocked: ['neural_compute_grid'], activeTechId: null, dailyRp: 0, educationLevel: 0 };
    const town = g.state.towns[0];
    town.size = 4;

    // Clear existing roads/buildings around town so findRoadExtent starts on our test street
    const { map } = g.state;
    for (const tile of map.tiles) {
      tile.road = 0;
      tile.rail = 0;
      tile.building = null;
      tile.owner = null;
    }
    town.houses = [];
    const cx = town.x, cy = town.y;
    const center = map.tiles[cy * map.width + cx];
    center.terrain = 'grass';
    center.building = null;
    center.road = 2; // East
    center.owner = 'town';
    const east = map.tiles[cy * map.width + (cx + 1)];
    east.terrain = 'grass';
    east.building = null;
    east.road = 8; // West
    east.owner = 'town';

    const north = map.tiles[(cy - 1) * map.width + cx];
    north.terrain = 'grass';
    north.road = 0;
    north.building = { type: 'house', townId: town.id, level: 4, variant: 0, houseId: 4 };
    north.owner = 'town';
    const south = map.tiles[(cy + 1) * map.width + cx];
    south.terrain = 'grass';
    south.road = 0;
    south.building = { type: 'house', townId: town.id, level: 4, variant: 0, houseId: 4 };
    south.owner = 'town';

    // Force deterministic rng where chance() always returns true so constructBuilding upgrades level 4 -> 5
    const mockGame = {
      state: g.state,
      rng: {
        next: () => 0.1,
        chance: () => true,
        int: (a) => a,
        range: (_a, b) => b,
      },
    };
    growTown(mockGame, town, { allowRoadExpansion: false, allowRoadBranching: false });
    const upgraded = [north.building, south.building].find((b) => b.level === 5);
    expect(upgraded).toBeDefined();
    expect([101, 102]).toContain(upgraded.houseId);
  });
});

describe('Wave 11C — Five-Year Plan Goal (rep_age6)', () => {
  test('REPUBLIC_FIVE_YEAR_GOALS includes rep_age6 and tracks progress 0..5', () => {
    const goal = REPUBLIC_FIVE_YEAR_GOALS.find((g) => g.id === 'rep_age6');
    expect(goal).toBeDefined();
    expect(goal.title).toBe('Reach Age VI: AI & Robotics Age');

    const g = Game.create({
      seed: 1130,
      width: 32,
      height: 32,
      townCount: 1,
      industryCount: 0,
      settings: { republicMode: true, techDrivenAges: true },
    });
    expect(getGoals(g.state)).toBe(REPUBLIC_FIVE_YEAR_GOALS);

    // At Age V (index 4): v=4, t=5
    g.state.research = { points: 0, totalEarned: 0, unlocked: ['automation_robotics'], activeTechId: null, dailyRp: 0, educationLevel: 0 };
    expect(goal.progress(g.state)).toEqual({ v: 4, t: 5 });

    // At Age VI (index 5): v=5, t=5 -> completes
    g.state.research.unlocked.push('neural_compute_grid');
    expect(goal.progress(g.state)).toEqual({ v: 5, t: 5 });

    // Full snapshot progression check when all earlier stages are done
    const snap = randomGoalSnapshot(g.ctx);
    g.state.rgoals.index = REPUBLIC_FIVE_YEAR_GOALS.length - 1;
    g.state.rgoals.done = REPUBLIC_FIVE_YEAR_GOALS.slice(0, -1).map((x) => x.id);
    const completedNow = evaluateRandomGoals(g.ctx);
    expect(completedNow).toBe(1);
    expect(g.state.rgoals.done).toContain('rep_age6');
    expect(snap.goals.some((x) => x.id === 'rep_age6')).toBe(true);
  });
});

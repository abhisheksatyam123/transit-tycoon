/**
 * Wave 10 Track B tests — Per-Company/Per-Peer Undo, Competitive Victory Engine,
 * Starting Cash Parity, Server Victory Config, Save & Checksum Hardening.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { Game } from '../js/simulation/game.js';
import { executeCommand, stateChecksum } from '../js/simulation/commandBus.js';
import { VICTORY_MODES, initMpVictory, getMpStandings, evaluateMpVictory } from '../js/simulation/mpVictory.js';
import { parseState, serializeState } from '../js/simulation/save.js';
import { RoomHub } from '../server/rooms.js';

function clearRect(g, x0, y0, x1, y1) {
  const { map } = g.state;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = map.tiles[y * map.width + x];
      t.terrain = 'grass';
      t.height = 1;
      t.rail = 0;
      t.road = 0;
      t.tram = 0;
      t.building = null;
      t.owner = null;
      delete t.rivalId;
      delete t.signal;
      delete t.object;
    }
  }
}

function makeCompetitiveGame(seed = 1001) {
  const g = flatGame(seed);
  g.state.company.money = 1_000_000;
  const guest = g.createHumanCompany('Guest Rail Co.', '#d9482b');
  guest.money = 1_000_000;
  clearRect(g, 8, 8, 35, 30);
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

describe('Wave 10 Track B — Per-Company & Per-Peer Build Undo', () => {
  test('Competitive undoLastBuild cannot delete a rival road or steal their refund', () => {
    const { g, guest } = makeCompetitiveGame(1010);

    const hostStart = g.state.company.money;
    const guestStart = guest.money;

    // Guest builds a road (no Host build yet)
    const guestBuild = executeCommand(g, 'buildRoad', [12, 14, 18, 14], { companyId: guest.id, peerId: 'p_guest' });
    expect(guestBuild.ok).toBe(true);
    const guestAfterBuild = guest.money;
    expect(guestAfterBuild).toBeLessThan(guestStart);
    expect(g.state.map.tiles[14 * g.state.map.width + 15].road).toBeGreaterThan(0);

    // Host tries to undo -> MUST fail, Guest road stays intact, Host gets $0 refund
    const hostUndo = executeCommand(g, 'undoLastBuild', [], { companyId: null, peerId: 'p_host' });
    expect(hostUndo.ok).toBe(false);
    expect(hostUndo.error).toBe('Nothing to undo');
    expect(g.state.company.money).toBe(hostStart);
    expect(g.state.map.tiles[14 * g.state.map.width + 15].road).toBeGreaterThan(0);

    // Now Host builds their own road, then Guest builds another road
    const hostBuild = executeCommand(g, 'buildRoad', [12, 10, 18, 10], { companyId: null, peerId: 'p_host' });
    expect(hostBuild.ok).toBe(true);
    const hostAfterBuild = g.state.company.money;
    expect(hostAfterBuild).toBeLessThan(hostStart);

    // Host undoes -> only Host's road is removed and Host is refunded; Guest's road stays untouched
    const hostUndoOwn = executeCommand(g, 'undoLastBuild', [], { companyId: null, peerId: 'p_host' });
    expect(hostUndoOwn.ok).toBe(true);
    expect(g.state.company.money).toBe(hostStart);
    expect(g.state.map.tiles[10 * g.state.map.width + 15].road).toBe(0);
    expect(g.state.map.tiles[14 * g.state.map.width + 15].road).toBeGreaterThan(0);
    expect(guest.money).toBe(guestAfterBuild);

    // Guest undoes -> Guest's road is removed and Guest is refunded
    const guestUndoOwn = executeCommand(g, 'undoLastBuild', [], { companyId: guest.id, peerId: 'p_guest' });
    expect(guestUndoOwn.ok).toBe(true);
    expect(guest.money).toBe(guestStart);
    expect(g.state.map.tiles[14 * g.state.map.width + 15].road).toBe(0);
    expect('_activePeerId' in g.state).toBe(false);
  });

  test('Co-op undoLastBuild with peerId p_1 vs p_2 only undoes the caller own build', () => {
    const g = flatGame(1011);
    g.state.company.money = 1_000_000;
    clearRect(g, 8, 8, 30, 30);

    // Peer 1 builds road on row 10
    const b1 = executeCommand(g, 'buildRoad', [10, 10, 15, 10], { companyId: null, peerId: 'p_1' });
    expect(b1.ok).toBe(true);
    // Peer 2 builds road on row 14
    const b2 = executeCommand(g, 'buildRoad', [10, 14, 15, 14], { companyId: null, peerId: 'p_2' });
    expect(b2.ok).toBe(true);

    // Peer 1 presses undo -> MUST undo row 10 (Peer 1's road), NOT row 14 (Peer 2's road)
    const u1 = executeCommand(g, 'undoLastBuild', [], { companyId: null, peerId: 'p_1' });
    expect(u1.ok).toBe(true);
    expect(g.state.map.tiles[10 * g.state.map.width + 12].road).toBe(0);
    expect(g.state.map.tiles[14 * g.state.map.width + 12].road).toBeGreaterThan(0);

    // Peer 1 pressing undo again has nothing left of their own to undo (Peer 2's entry remains protected)
    const u1Again = executeCommand(g, 'undoLastBuild', [], { companyId: null, peerId: 'p_1' });
    expect(u1Again.ok).toBe(false);
    expect(g.state.map.tiles[14 * g.state.map.width + 12].road).toBeGreaterThan(0);

    // Peer 2 presses undo -> undoes row 14
    const u2 = executeCommand(g, 'undoLastBuild', [], { companyId: null, peerId: 'p_2' });
    expect(u2.ok).toBe(true);
    expect(g.state.map.tiles[14 * g.state.map.width + 12].road).toBe(0);
    expect('_activePeerId' in g.state).toBe(false);
  });
});

describe('Wave 10 Track B — Competitive Victory Engine & Standings', () => {
  test('VICTORY_MODES and age5 victory: Guest hits Age V first -> Guest wins + emits mpVictory & news', () => {
    expect(VICTORY_MODES).toEqual(['sandbox', 'age5', 'age6', 'net_worth']);
    const { g, guest } = makeCompetitiveGame(1020);
    initMpVictory(g.state, { mode: 'age5' });

    const events = [];
    g.on('mpVictory', (w) => events.push(w));

    // Host unlocks Tier 1 -> Age II (index 1); not a win yet
    // Wave 24 commandBus strips untrusted { free: true } options; fund Host RP directly
    g.state.research = g.state.research || { points: 0, unlocked: [], activeTechId: null };
    g.state.research.points = 100;
    expect(executeCommand(g, 'unlockTech', ['industrial_metallurgy'], { companyId: null }).ok).toBe(true);
    expect(g.state.mpVictory.winner).toBeNull();
    expect(events.length).toBe(0);

    // Standings in age5 mode: Host (Age II) ranks #1 ahead of Guest (Age I)
    const midStandings = g.getMpStandings();
    expect(midStandings.length).toBe(2);
    expect(midStandings[0].companyId).toBeNull();
    expect(midStandings[0].rank).toBe(1);
    expect(midStandings[0].ageIndex).toBe(1);
    expect(midStandings[1].companyId).toBe(guest.id);
    expect(midStandings[1].rank).toBe(2);

    // Guest unlocks Tier 4 tech -> Age V (index 4) -> Guest wins!
    // Wave 24 commandBus strips untrusted { free: true } options; seed prereqs & RP for Guest
    guest.research = guest.research || { points: 0, unlocked: [], activeTechId: null };
    guest.research.unlocked.push('automotive_engineering', 'semiconductors');
    guest.research.points = 300;
    expect(executeCommand(g, 'unlockTech', ['automation_robotics'], { companyId: guest.id }).ok).toBe(true);
    expect(g.state.mpVictory.winner).not.toBeNull();
    expect(g.state.mpVictory.winner.companyId).toBe(guest.id);
    expect(g.state.mpVictory.winner.mode).toBe('age5');
    expect(events.length).toBe(1);
    expect(events[0].companyId).toBe(guest.id);
    expect(g.state.news.some((n) => n.kind === 'good' && n.text.includes('Guest Rail Co.'))).toBe(true);

    // Standings now place Guest at rank 1 with isWinner: true
    const finalStandings = getMpStandings(g.state);
    expect(finalStandings[0].companyId).toBe(guest.id);
    expect(finalStandings[0].rank).toBe(1);
    expect(finalStandings[0].ageIndex).toBe(4);
    expect(finalStandings[0].ageRoman).toBe('V');
    expect(finalStandings[0].isWinner).toBe(true);
    expect(finalStandings[1].companyId).toBeNull();
    expect(finalStandings[1].rank).toBe(2);
    expect(finalStandings[1].isWinner).toBe(false);

    // Subsequent evaluateMpVictory returns null once a winner is crowned
    expect(evaluateMpVictory(g.state)).toBeNull();
  });

  test('net_worth victory: Guest hits target -> Guest wins, plus standings order and monthly tick trigger', () => {
    const { g, guest } = makeCompetitiveGame(1021);
    initMpVictory(g.state, { mode: 'net_worth', target: 5_000_000 });

    g.state.company.money = 2_000_000;
    g.state.company.loan = 0;
    guest.money = 3_500_000;
    guest.loan = 0;

    // Not at target yet, but Guest leads in standings
    expect(evaluateMpVictory(g.state)).toBeNull();
    const s1 = g.getMpStandings();
    expect(s1[0].companyId).toBe(guest.id);
    expect(s1[0].rank).toBe(1);
    expect(s1[0].netWorth).toBe(3_500_000);
    expect(s1[0].progress).toBeCloseTo(0.7, 5);
    expect(s1[1].companyId).toBeNull();
    expect(s1[1].rank).toBe(2);

    // Guest crosses $5,000,000 target -> monthly tick triggers mpVictory event & news banner
    const events = [];
    g.on('mpVictory', (w) => events.push(w));
    guest.money = 5_250_000;
    g.stepDays(32);

    expect(g.state.mpVictory.winner).not.toBeNull();
    expect(g.state.mpVictory.winner.companyId).toBe(guest.id);
    expect(g.state.mpVictory.winner.mode).toBe('net_worth');
    expect(events.length).toBe(1);
    expect(events[0].companyId).toBe(guest.id);
    expect(g.state.news.some((n) => n.kind === 'good' && n.text.includes('Guest Rail Co.'))).toBe(true);
  });

  test('Starting cash: Classic Mode keeps $100,000; Republic & Realistic Construction grant $200,000', () => {
    const classic = Game.create({ seed: 42, width: 32, height: 32, townCount: 2, industryCount: 3 });
    expect(classic.state.company.money).toBe(100_000);
    expect(classic.state.mpVictory).toBeUndefined();

    const republic = Game.create({ seed: 42, width: 32, height: 32, townCount: 2, industryCount: 3, settings: { republicMode: true } });
    expect(republic.state.company.money).toBe(200_000);
    const repGuest = republic.createHumanCompany('Guest Rep');
    expect(repGuest.money).toBe(200_000);

    const realistic = Game.create({ seed: 42, width: 32, height: 32, townCount: 2, industryCount: 3, settings: { realisticConstruction: true } });
    expect(realistic.state.company.money).toBe(200_000);
  });

  test('Server RoomHub sanitizes and serializes victoryMode and victoryTarget', () => {
    const hub = new RoomHub();
    const host = makeMockPeer('p_host');
    hub.addPeer(host);

    // Default config
    host.recv({ type: 'room_create', name: 'Host' });
    const joined = host.sent.find((m) => m.type === 'room_joined');
    expect(joined.room.config.victoryMode).toBe('sandbox');
    expect(joined.room.config.victoryTarget).toBe(5_000_000);
    expect(joined.room.victoryMode).toBe('sandbox');
    expect(joined.room.victoryTarget).toBe(5_000_000);

    // Valid update + clamping
    host.sent.length = 0;
    host.recv({ type: 'room_config', victoryMode: 'net_worth', victoryTarget: 50_000 });
    const lobby1 = host.sent.find((m) => m.type === 'lobby_state');
    expect(lobby1.room.config.victoryMode).toBe('net_worth');
    expect(lobby1.room.config.victoryTarget).toBe(100_000);

    host.sent.length = 0;
    host.recv({ type: 'room_config', victoryMode: 'age5', victoryTarget: 9_999_999_999 });
    const lobby2 = host.sent.find((m) => m.type === 'lobby_state');
    expect(lobby2.room.config.victoryMode).toBe('age5');
    expect(lobby2.room.config.victoryTarget).toBe(1_000_000_000);

    // Invalid victoryMode is ignored
    host.sent.length = 0;
    host.recv({ type: 'room_config', victoryMode: 'bogus_mode' });
    const lobby3 = host.sent.find((m) => m.type === 'lobby_state');
    expect(lobby3.room.config.victoryMode).toBe('age5');
  });
});

describe('Wave 10 Track B — Save & Checksum Hardening', () => {
  test('save.js hardenResearch sanitizes corrupt rivals[].research on parseState', () => {
    const { g, guest } = makeCompetitiveGame(1030);
    g.state.research = {
      points: Number.NaN,
      totalEarned: Infinity,
      unlocked: 'not-an-array',
      activeTechId: 42,
      dailyRp: 'bad',
      educationLevel: null,
    };
    guest.research = {
      points: 'corrupt',
      totalEarned: null,
      unlocked: { bad: true },
      activeTechId: 999,
      dailyRp: Number.NaN,
      educationLevel: 'oops',
    };

    const raw = serializeState(g.state);
    const parsed = parseState(raw);

    expect(parsed.research.points).toBe(0);
    expect(parsed.research.totalEarned).toBe(0);
    expect(Array.isArray(parsed.research.unlocked)).toBe(true);
    expect(parsed.research.activeTechId).toBeNull();
    expect(parsed.research.dailyRp).toBe(0);
    expect(parsed.research.educationLevel).toBe(0);

    const parsedGuest = parsed.rivals.find((r) => r.id === guest.id);
    expect(parsedGuest.research.points).toBe(0);
    expect(parsedGuest.research.totalEarned).toBe(0);
    expect(Array.isArray(parsedGuest.research.unlocked)).toBe(true);
    expect(parsedGuest.research.activeTechId).toBeNull();
    expect(parsedGuest.research.dailyRp).toBe(0);
    expect(parsedGuest.research.educationLevel).toBe(0);
  });

  test('stateChecksum changes when a cityBuilding ownerId or stage changes', () => {
    const { g, guest } = makeCompetitiveGame(1031);
    g.state.cityBuildings = [
      { id: 1, buildingId: 'school', originX: 12, originY: 14, stage: 1, ownerId: null },
    ];

    const h0 = stateChecksum(g.state);

    // Changing stage changes checksum
    g.state.cityBuildings[0].stage = 3;
    const hStage = stateChecksum(g.state);
    expect(hStage).not.toBe(h0);

    // Changing ownerId changes checksum
    g.state.cityBuildings[0].ownerId = guest.id;
    const hOwner = stateChecksum(g.state);
    expect(hOwner).not.toBe(hStage);
    expect(hOwner).not.toBe(h0);

    // Changing originX changes checksum
    g.state.cityBuildings[0].originX = 13;
    const hOrigin = stateChecksum(g.state);
    expect(hOrigin).not.toBe(hOwner);
  });
});

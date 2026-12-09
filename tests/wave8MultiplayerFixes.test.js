import { test, expect, describe } from 'bun:test';
import { RoomHub } from '../server/rooms.js';
import { CLIENT_MSG, SERVER_MSG } from '../js/net/protocol.js';
import { NetClient } from '../js/net/netClient.js';
import { Game } from '../js/simulation/game.js';
import { COMMAND_ALLOWLIST, executeCommand } from '../js/simulation/commandBus.js';
import { getSetting } from '../js/simulation/settings.js';
import { flatGame } from './helpers.js';

/** Minimal in-memory peer adapter for synchronous RoomHub unit tests. */
function makeMockPeer(id) {
  let msgHandler = null;
  let closeHandler = null;
  const sent = [];
  return {
    id,
    sent,
    onMessage(fn) { msgHandler = fn; },
    onClose(fn) { closeHandler = fn; },
    send(raw) { sent.push(JSON.parse(raw)); },
    receive(obj) { if (msgHandler) msgHandler(JSON.stringify(obj)); },
    close() { if (closeHandler) closeHandler(); },
    clear() { sent.length = 0; },
    last(type) {
      for (let i = sent.length - 1; i >= 0; i--) {
        if (!type || sent[i].type === type) return sent[i];
      }
      return null;
    },
  };
}

describe('Wave 8 Track B — Server Protocol & RoomHub fixes', () => {
  test('RoomHub accepts both teamMode and playMode, mirrors playMode, and sets hostOnlySpeed defaults', () => {
    const hub = new RoomHub();
    const p1 = makeMockPeer('p1');
    const p2 = makeMockPeer('p2');
    hub.addPeer(p1);
    hub.addPeer(p2);

    // Create with legacy teamMode alias
    p1.receive({ type: CLIENT_MSG.ROOM_CREATE, name: 'HostA', config: { teamMode: 'competitive' } });
    const joined1 = p1.last(SERVER_MSG.ROOM_JOINED);
    expect(joined1).toBeTruthy();
    expect(joined1.room.playMode).toBe('competitive');
    expect(joined1.room.config.playMode).toBe('competitive');
    expect(joined1.room.config.hostOnlySpeed).toBe(true);

    // Update config back to coop via playMode -> hostOnlySpeed defaults to false
    p1.clear();
    p1.receive({ type: CLIENT_MSG.ROOM_CONFIG, config: { playMode: 'coop' } });
    const lobby1 = p1.last(SERVER_MSG.LOBBY_STATE);
    expect(lobby1.room.playMode).toBe('coop');
    expect(lobby1.room.config.playMode).toBe('coop');
    expect(lobby1.room.config.hostOnlySpeed).toBe(false);

    // Update config to competitive via teamMode with explicit hostOnlySpeed: false
    p1.clear();
    p1.receive({ type: CLIENT_MSG.ROOM_CONFIG, config: { teamMode: 'competitive', hostOnlySpeed: false } });
    const lobby2 = p1.last(SERVER_MSG.LOBBY_STATE);
    expect(lobby2.room.playMode).toBe('competitive');
    expect(lobby2.room.config.playMode).toBe('competitive');
    expect(lobby2.room.config.hostOnlySpeed).toBe(false);
  });

  test('RoomHub enforces hostOnlySpeed and per-peer 300ms speed cooldown', () => {
    let clock = 1000;
    const hub = new RoomHub({ now: () => clock });
    const host = makeMockPeer('host');
    const guest = makeMockPeer('guest');
    hub.addPeer(host);
    hub.addPeer(guest);

    host.receive({ type: CLIENT_MSG.ROOM_CREATE, name: 'Host', config: { playMode: 'competitive' } });
    const code = host.last(SERVER_MSG.ROOM_JOINED).code;
    guest.receive({ type: CLIENT_MSG.ROOM_JOIN, code, name: 'Guest' });

    // Non-host blocked when hostOnlySpeed is true (Competitive default)
    guest.clear();
    guest.receive({ type: CLIENT_MSG.SPEED_REQ, speed: 4 });
    const err = guest.last(SERVER_MSG.ERROR);
    expect(err).toBeTruthy();
    expect(err.code).toBe('HOST_ONLY_SPEED');
    expect(guest.last(SERVER_MSG.SPEED_SET)).toBeNull();

    // Host can change speed
    host.clear();
    guest.clear();
    host.receive({ type: CLIENT_MSG.SPEED_REQ, speed: 4 });
    expect(host.last(SERVER_MSG.SPEED_SET).speed).toBe(4);
    expect(guest.last(SERVER_MSG.SPEED_SET).speed).toBe(4);

    // Rapid second request within 300ms is rate-limited
    clock += 100;
    host.clear();
    host.receive({ type: CLIENT_MSG.SPEED_REQ, speed: 0 });
    const coolErr = host.last(SERVER_MSG.ERROR);
    expect(coolErr).toBeTruthy();
    expect(coolErr.code).toBe('SPEED_COOLDOWN');
    expect(host.last(SERVER_MSG.SPEED_SET)).toBeNull();

    // After 300ms cooldown passes, request succeeds
    clock += 250;
    host.clear();
    host.receive({ type: CLIENT_MSG.SPEED_REQ, speed: 0 });
    expect(host.last(SERVER_MSG.SPEED_SET).speed).toBe(0);

    // Switching to Co-op allows guest to change speed
    host.receive({ type: CLIENT_MSG.ROOM_CONFIG, config: { playMode: 'coop' } });
    guest.clear();
    guest.receive({ type: CLIENT_MSG.SPEED_REQ, speed: 2 });
    expect(guest.last(SERVER_MSG.SPEED_SET).speed).toBe(2);
  });

  test('RoomHub relays map_ping with sender name & colour and late-joiner state_snapshot has full fields', () => {
    const hub = new RoomHub();
    const p1 = makeMockPeer('p1');
    const p2 = makeMockPeer('p2');
    const p3 = makeMockPeer('p3');
    hub.addPeer(p1);
    hub.addPeer(p2);
    hub.addPeer(p3);

    p1.receive({ type: CLIENT_MSG.ROOM_CREATE, name: 'Alice', colour: '#d9482b', config: { playMode: 'coop' } });
    const code = p1.last(SERVER_MSG.ROOM_JOINED).code;
    p2.receive({ type: CLIENT_MSG.ROOM_JOIN, code, name: 'Bob', colour: '#3aa35a' });

    // Relay map_ping
    p1.clear();
    p2.clear();
    p1.receive({ type: CLIENT_MSG.MAP_PING, x: 42, y: 19, text: 'Build station here' });
    const ping1 = p1.last(SERVER_MSG.MAP_PING);
    const ping2 = p2.last(SERVER_MSG.MAP_PING);
    expect(ping1).toEqual({
      type: 'map_ping',
      peerId: 'p1',
      playerName: 'Alice',
      colour: '#d9482b',
      x: 42,
      y: 19,
      text: 'Build station here',
    });
    expect(ping2).toEqual(ping1);

    // Start game, run a command, then join late with p3
    p1.receive({
      type: CLIENT_MSG.GAME_START_SNAPSHOT,
      snapshot: { dummy: true },
      assignments: { p1: null, p2: 1 },
      tick: 120,
    });
    p1.receive({ type: CLIENT_MSG.SPEED_REQ, speed: 3 });
    p1.receive({ type: CLIENT_MSG.CMD_SUBMIT, cmd: 'placeSign', args: [10, 10, 'Hi'] });

    p3.clear();
    p3.receive({ type: CLIENT_MSG.ROOM_JOIN, code, name: 'Charlie' });
    const snap = p3.last(SERVER_MSG.STATE_SNAPSHOT);
    expect(snap).toBeTruthy();
    expect(snap.tick).toBe(120);
    expect(snap.speed).toBe(3);
    expect(snap.assignments).toEqual({ p1: null, p2: 1, p3: null });
    expect(Array.isArray(snap.cmdLog)).toBe(true);
    expect(snap.cmdLog.length).toBe(1);
    expect(snap.cmdLog[0].cmd).toBe('placeSign');
  });

  test('NetClient.sendMapPing sends map_ping and emits map_ping event on receive', async () => {
    let lastSocket = null;
    class FakeWS {
      constructor(url) {
        this.url = url;
        this.readyState = 1;
        this.sent = [];
        this._listeners = {};
        lastSocket = this;
        queueMicrotask(() => {
          this._dispatch('open', {});
          this._dispatch('message', { data: JSON.stringify({ type: SERVER_MSG.WELCOME, peerId: 'c1', serverTime: 1 }) });
        });
      }
      addEventListener(ev, fn) { (this._listeners[ev] ||= []).push(fn); }
      _dispatch(ev, data) { for (const fn of (this._listeners[ev] || [])) fn(data); }
      send(raw) { this.sent.push(JSON.parse(raw)); }
      close() { this.readyState = 3; }
    }

    const client = new NetClient({ WebSocketImpl: FakeWS, pingIntervalMs: 0 });
    await client.connect('ws://localhost/ws');

    const received = [];
    client.on(SERVER_MSG.MAP_PING, (m) => received.push(m));

    expect(client.sendMapPing(15, 27, 'Depot!')).toBe(true);
    expect(lastSocket.sent[0]).toEqual({ type: 'map_ping', x: 15, y: 27, text: 'Depot!' });

    lastSocket._dispatch('message', {
      data: JSON.stringify({
        type: SERVER_MSG.MAP_PING,
        peerId: 'p2',
        playerName: 'Bob',
        colour: '#3aa35a',
        x: 15,
        y: 27,
        text: 'Depot!',
      }),
    });
    expect(received.length).toBe(1);
    expect(received[0].playerName).toBe('Bob');
    expect(received[0].colour).toBe('#3aa35a');
    client.disconnect();
  });
});

describe('Wave 8 Track B — Game Age-Up/TechUnlocked Events & CommandBus Parity', () => {
  test('Game emits techUnlocked and ageUp events + news when advancing Age I -> Age II via unlockTech and step()', () => {
    // 1) Direct unlockTech path
    const g1 = flatGame(77);
    const unlockedEvents = [];
    const ageUpEvents = [];
    g1.on('techUnlocked', (ev) => unlockedEvents.push(ev));
    g1.on('ageUp', (ev) => ageUpEvents.push(ev));

    const res1 = g1.unlockTech('industrial_metallurgy', { free: true });
    expect(res1.ok).toBe(true);
    expect(unlockedEvents.length).toBe(1);
    expect(unlockedEvents[0].techId).toBe('industrial_metallurgy');
    expect(unlockedEvents[0].age.index).toBe(1);

    expect(ageUpEvents.length).toBe(1);
    expect(ageUpEvents[0].prevAge.index).toBe(0);
    expect(ageUpEvents[0].age.index).toBe(1);

    const newsTexts1 = g1.state.news.map((n) => n.text);
    expect(newsTexts1.some((t) => t.includes('Industrial Metallurgy'))).toBe(true);
    expect(newsTexts1.some((t) => t.includes(`Entered ${ageUpEvents[0].age.name}!`))).toBe(true);

    // Unlocking a second Tier 1 tech fires techUnlocked but NOT ageUp
    const res2 = g1.unlockTech('mechanized_farming', { free: true });
    expect(res2.ok).toBe(true);
    expect(unlockedEvents.length).toBe(2);
    expect(ageUpEvents.length).toBe(1);

    // 2) Research tick path in step()
    const g2 = flatGame(88);
    g2.setSetting('techDrivenAges', true);
    const stepUnlocked = [];
    const stepAgeUps = [];
    g2.on('techUnlocked', (ev) => stepUnlocked.push(ev));
    g2.on('ageUp', (ev) => stepAgeUps.push(ev));

    g2.selectResearch('industrial_metallurgy');
    g2.state.research.points = 39; // cost is 40; next research cycle (+1 bootstrap RP) unlocks it
    let guard = 0;
    while (stepUnlocked.length === 0 && guard < 100) {
      g2.step();
      guard++;
    }
    expect(stepUnlocked.length).toBe(1);
    expect(stepUnlocked[0].techId).toBe('industrial_metallurgy');
    expect(stepAgeUps.length).toBe(1);
    expect(stepAgeUps[0].prevAge.index).toBe(0);
    expect(stepAgeUps[0].age.index).toBe(1);
    expect(g2.state.news.some((n) => n.text.includes(`Entered ${stepAgeUps[0].age.name}!`))).toBe(true);
  });

  test('COMMAND_ALLOWLIST exports all new commands and executeCommand supports setSetting, budgetBorrow, budgetRepay, buyImportsForSite, startNationMode', () => {
    for (const cmd of [
      'setSetting',
      'budgetBorrow',
      'budgetRepay',
      'buyImportsForSite',
      'startNationMode',
      'setTownRating',
      'triggerCityEvent',
      'expandTown',
      'deleteTown',
      'demolishIndustry',
      'setIndustryProduction',
    ]) {
      expect(COMMAND_ALLOWLIST.has(cmd)).toBe(true);
    }

    const g = flatGame(99);

    // setSetting
    const setRes = executeCommand(g, 'setSetting', ['stateBudget', true]);
    expect(setRes.ok).toBe(true);
    expect(getSetting(g.state, 'stateBudget')).toBe(true);

    // budgetBorrow & budgetRepay
    const loanBefore = g.state.company.loan;
    const borrowRes = executeCommand(g, 'budgetBorrow', [50000, 'local']);
    expect(borrowRes.ok).toBe(true);
    expect(g.state.company.loan).toBe(loanBefore + 50000);

    const repayRes = executeCommand(g, 'budgetRepay', [25000, 'local']);
    expect(repayRes.ok).toBe(true);
    expect(g.state.company.loan).toBe(loanBefore + 25000);

    // buyImportsForSite (by id and by {x, y})
    executeCommand(g, 'setSetting', ['materialConstruction', true]);
    expect(executeCommand(g, 'buildRoad', [18, 21, 28, 21]).ok).toBe(true);
    const placeRes = executeCommand(g, 'placeCityBuilding', ['cottage', 20, 20, 0, { staged: true }]);
    expect(placeRes.ok).toBe(true);
    const siteRec = g.state.cityBuildings.find((b) => b.originX === 20 && b.originY === 20);
    expect(siteRec).toBeTruthy();
    expect(siteRec.site).toBeTruthy();

    const importRes = executeCommand(g, 'buyImportsForSite', [siteRec.id]);
    expect(importRes.ok).toBe(true);
    expect(importRes.cost).toBeGreaterThan(0);

    // Place a second site and test { x, y } lookup
    const placeRes2 = executeCommand(g, 'placeCityBuilding', ['cottage', 26, 20, 0, { staged: true }]);
    expect(placeRes2.ok).toBe(true);
    const importRes2 = executeCommand(g, 'buyImportsForSite', [{ x: 26, y: 20 }]);
    expect(importRes2.ok).toBe(true);

    // startNationMode
    const nationRes = executeCommand(g, 'startNationMode', [{ frontier: false, seed: 99 }]);
    expect(nationRes.ok).toBe(true);
    expect(g.state.nation).toBeTruthy();
  });
});

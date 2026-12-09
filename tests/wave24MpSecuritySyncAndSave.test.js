import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { executeCommand, stateChecksum, COMMAND_ALLOWLIST } from '../js/simulation/commandBus.js';
import { createHumanRival } from '../js/simulation/aiCompanies.js';
import { RIVAL_OWNED } from '../js/simulation/owner.js';
import { parseState, serializeState } from '../js/simulation/save.js';
import { RoomHub } from '../server/rooms.js';
import { NetClient } from '../js/net/netClient.js';
import { CLIENT_MSG, SERVER_MSG } from '../js/net/protocol.js';
import { placeRctPiece, undoRctPiece } from '../js/simulation/rctBuilder.js';
import { setTownRating } from '../js/simulation/townAuthority.js';
import { setIndustryProduction } from '../js/simulation/loco/industry.js';
import { setSetting } from '../js/simulation/settings.js';
import { queueConstructionJob } from '../js/simulation/constructionManager.js';

function createFlatGame(opts = {}) {
  const g = Game.create({ seed: 1, width: 48, height: 48, towns: 2, industries: 2, ...opts });
  const tiles = g.state.map.tiles;
  for (let i = 0; i < tiles.length; i++) {
    tiles[i].terrain = 'grass';
    tiles[i].height = 1;
    tiles[i].trees = 0;
    tiles[i].rail = 0;
    tiles[i].road = 0;
    tiles[i].building = null;
    tiles[i].owner = null;
    delete tiles[i].rivalId;
    delete tiles[i].signal;
    delete tiles[i].elec;
    delete tiles[i].oneWay;
  }
  g.state.company.money = 5_000_000;
  return g;
}

function makeMockPeer(id) {
  const sent = [];
  const msgListeners = [];
  const closeListeners = [];
  return {
    id,
    sent,
    send(str) { sent.push(JSON.parse(str)); },
    close() { for (const fn of closeListeners) fn(1000, ''); },
    onMessage(fn) { msgListeners.push(fn); },
    onClose(fn) { closeListeners.push(fn); },
    receive(obj) {
      const raw = JSON.stringify(obj);
      for (const fn of msgListeners) fn(raw);
    },
    disconnect() {
      for (const fn of closeListeners) fn(1006, 'drop');
    },
    last(type) {
      for (let i = sent.length - 1; i >= 0; i--) {
        if (!type || sent[i].type === type) return sent[i];
      }
      return null;
    },
  };
}

describe('Wave 24: Server resilience, reconnect tokens, spectator guard & sync', () => {
  test('competitive reconnect token preserves seat and rebinds companyId; spectators rejected', () => {
    let now = 1_000_000;
    const hub = new RoomHub({ now: () => now, maxRooms: 2 });
    const host = makeMockPeer('p_1');
    const guest = makeMockPeer('p_2');
    const spectator = makeMockPeer('p_3');
    hub.addPeer(host);
    hub.addPeer(guest);
    hub.addPeer(spectator);

    host.receive({ type: CLIENT_MSG.ROOM_CREATE, name: 'Host', config: { playMode: 'competitive' } });
    const joinedHost = host.last(SERVER_MSG.ROOM_JOINED);
    expect(typeof joinedHost.reconnectToken).toBe('string');
    expect(joinedHost.reconnectToken.length).toBeGreaterThan(8);
    const code = joinedHost.code;

    guest.receive({ type: CLIENT_MSG.ROOM_JOIN, code, name: 'Guest' });
    const joinedGuest = guest.last(SERVER_MSG.ROOM_JOINED);
    const guestToken = joinedGuest.reconnectToken;
    expect(typeof guestToken).toBe('string');
    // Reconnect token must not leak in lobby_state player summaries
    expect(joinedGuest.room.players.every((p) => p.reconnectToken === undefined)).toBe(true);

    host.receive({
      type: CLIENT_MSG.GAME_START_SNAPSHOT,
      snapshot: '{"tick":10}',
      tick: 10,
      assignments: { p_1: null, p_2: 7 },
    });

    // Late joiner has no companyId -> competitive spectator
    spectator.receive({ type: CLIENT_MSG.ROOM_JOIN, code, name: 'Spec' });
    spectator.receive({ type: CLIENT_MSG.CMD_SUBMIT, cmd: 'borrow', args: [10000] });
    const specErr = spectator.last(SERVER_MSG.ERROR);
    expect(specErr.code).toBe('SPECTATOR_CANNOT_ACT');

    // Guest submits a command -> speed-scaled lead buffer (speed=1 -> +16 => execTick = 26)
    guest.receive({ type: CLIENT_MSG.CMD_SUBMIT, cmd: 'borrow', args: [10000], companyId: 7 });
    const cmdExec = guest.last(SERVER_MSG.CMD_EXEC);
    expect(cmdExec.companyId).toBe(7);
    expect(cmdExec.execTick).toBe(10 + 16);

    // Host tick_sync forwards speed and advances authoritativeTick
    host.receive({ type: CLIENT_MSG.TICK_SYNC, tick: 250, checksum: 999, speed: 4 });
    const ts = guest.last(SERVER_MSG.TICK_SYNC);
    expect(ts.isHost).toBe(true);
    expect(ts.speed).toBe(4);

    // Guest disconnects unexpectedly -> seat preserved with connected: false
    guest.disconnect();
    const afterDrop = host.last(SERVER_MSG.LOBBY_STATE);
    const droppedSlot = afterDrop.room.players.find((p) => p.companyId === 7);
    expect(droppedSlot).toBeTruthy();
    expect(droppedSlot.connected).toBe(false);

    // Guest reconnects on a new peerId with reconnectToken -> rebinds companyId 7
    // Because lag (250 - 10 = 240 > 200), server requests a fresh snapshot from host
    const guestRe = makeMockPeer('p_4');
    hub.addPeer(guestRe);
    guestRe.receive({ type: CLIENT_MSG.ROOM_JOIN, code, name: 'Guest', reconnectToken: guestToken });
    const rejoined = guestRe.last(SERVER_MSG.ROOM_JOINED);
    expect(rejoined.room.players.find((p) => p.peerId === 'p_4').companyId).toBe(7);
    expect(rejoined.room.players.find((p) => p.peerId === 'p_4').connected).toBe(true);
    expect(host.last(SERVER_MSG.SNAPSHOT_REQ).targetPeerId).toBe('p_4');

    // Reconnected guest can act on companyId 7 with speed=4 lead buffer (4*16 = 64 -> 250+64 = 314)
    guestRe.receive({ type: CLIENT_MSG.CMD_SUBMIT, cmd: 'borrow', args: [10000], companyId: 7 });
    const cmdExec2 = guestRe.last(SERVER_MSG.CMD_EXEC);
    expect(cmdExec2.companyId).toBe(7);
    expect(cmdExec2.execTick).toBe(250 + 64);
  });

  test('maxRooms cap and cleanupIdleRooms notifies evicted peers', () => {
    let now = 1_000_000;
    const hub = new RoomHub({ now: () => now, maxRooms: 2, maxIdleMs: 1000 });
    const p1 = makeMockPeer('p_1');
    const p2 = makeMockPeer('p_2');
    const p3 = makeMockPeer('p_3');
    hub.addPeer(p1);
    hub.addPeer(p2);
    hub.addPeer(p3);

    p1.receive({ type: CLIENT_MSG.ROOM_CREATE, name: 'A' });
    p2.receive({ type: CLIENT_MSG.ROOM_CREATE, name: 'B' });
    p3.receive({ type: CLIENT_MSG.ROOM_CREATE, name: 'C' });
    expect(p3.last(SERVER_MSG.ERROR).code).toBe('MAX_ROOMS_REACHED');

    now += 5000;
    const removed = hub.cleanupIdleRooms();
    expect(removed).toBe(2);
    expect(p1.last(SERVER_MSG.ERROR).code).toBe('ROOM_CLOSED');
    expect(p2.last(SERVER_MSG.ERROR).code).toBe('ROOM_CLOSED');
  });

  test('NetClient stores reconnectToken from room_joined and sends it on room_join', async () => {
    let lastWs = null;
    class MockWS {
      constructor() {
        this.readyState = 1;
        this.sent = [];
        lastWs = this;
        queueMicrotask(() => {
          this.onopen && this.onopen({});
          this.onmessage && this.onmessage({ data: JSON.stringify({ type: 'welcome', peerId: 'p_1', serverTime: Date.now() }) });
        });
      }
      send(s) { this.sent.push(JSON.parse(s)); }
      close() { this.readyState = 3; }
    }
    const client = new NetClient({ WebSocketImpl: MockWS, pingIntervalMs: 0 });
    await client.connect('ws://localhost:5173/ws');
    lastWs.onmessage({
      data: JSON.stringify({
        type: 'room_joined',
        code: 'ABC234',
        peerId: 'p_1',
        isHost: false,
        reconnectToken: 'tok_secret_123',
        room: { code: 'ABC234', hostId: 'p_0', players: [], config: {} },
      }),
    });
    expect(client.getState().reconnectToken).toBe('tok_secret_123');
    client.joinRoom('ABC234', { name: 'Guest' });
    const joinMsg = lastWs.sent[lastWs.sent.length - 1];
    expect(joinMsg.reconnectToken).toBe('tok_secret_123');

    client.sendTickSync({ tick: 42, checksum: 77, seq: 3, speed: 2 });
    const tsMsg = lastWs.sent[lastWs.sent.length - 1];
    expect(tsMsg.speed).toBe(2);
    client.disconnect();
  });
});

describe('Wave 24: Multiplayer command authority, ownership & tamper hardening', () => {
  test('host-only commands gated, stockOfficeMaterials disallowed, free/instant stripped, editor commands gated', () => {
    const g = createFlatGame();
    const guest = createHumanRival(g.state, { name: 'Guest Corp', colour: '#d9482b' });

    // Host-only commands rejected for guest
    expect(executeCommand(g, 'setSetting', ['infiniteMoney', true], { companyId: guest.id }).ok).toBe(false);
    expect(executeCommand(g, 'startNationMode', [{}], { companyId: guest.id }).ok).toBe(false);
    expect(executeCommand(g, 'triggerCityEvent', ['boom'], { companyId: guest.id }).ok).toBe(false);

    // stockOfficeMaterials removed from commandBus allowlist
    expect(COMMAND_ALLOWLIST.has('stockOfficeMaterials')).toBe(false);
    expect(executeCommand(g, 'stockOfficeMaterials', [1, 'steel', 999], { companyId: null }).ok).toBe(false);

    // free/instant flags stripped in executeCommand
    setSetting(g.state, 'techDrivenAges', true);
    const techRes = executeCommand(g, 'unlockTech', ['industrial_metallurgy', { free: true }], { companyId: null });
    expect(techRes.ok).toBe(false);

    // setTownRating and setIndustryProduction require Scenario Editor
    const townId = g.state.towns[0].id;
    const indId = g.state.industries[0].id;
    expect(setTownRating(g.ctx, townId, null, 900).ok).toBe(false);
    expect(setIndustryProduction(g.ctx, indId, [100, 100]).ok).toBe(false);

    // registerRailConstructionOffice validates against existing owned cityBuildings
    expect(executeCommand(g, 'registerRailConstructionOffice', [{ x: 10, y: 10, vehicles: ['tracklayer_edk'] }], { companyId: guest.id }).ok).toBe(false);
    g.state.cityBuildings = [{ id: 501, buildingId: 'rail_construction_office', originX: 10, originY: 10, w: 3, h: 2, ownerId: null }];
    expect(executeCommand(g, 'registerRailConstructionOffice', [501], { companyId: guest.id }).ok).toBe(false);
    expect(executeCommand(g, 'registerRailConstructionOffice', [501], { companyId: null }).ok).toBe(true);
  });

  test('tradeShare and acceptTakeover credit guest company instead of host', () => {
    const g = createFlatGame();
    setSetting(g.state, 'shares', true);
    const guest = createHumanRival(g.state, { name: 'Guest Corp', colour: '#d9482b' });
    guest.money = 5_000_000;
    const ai = {
      id: 99,
      name: 'AI Rail',
      money: 100_000,
      loan: 0,
      companyValue: 40_000,
      foundedAt: 0,
      bankrupt: false,
      isHuman: false,
      vehicles: [],
      stations: [],
      depots: [],
    };
    g.state.rivals.push(ai);
    g.state.date.year = 1952;
    g.state.date.month = 6;

    // Guest buys 1 share of AI rival via commandBus
    const buy1 = executeCommand(g, 'tradeShare', [ai.id, 'buy'], { companyId: guest.id });
    expect(buy1.ok).toBe(true);
    expect(ai.playerShares | 0).toBe(0);
    expect(ai.sharesByOwner[guest.id]).toBe(1);

    // Guest accepts takeover of AI rival -> AI tile transfers to guest (NOT host!)
    const tileIdx = 12 * g.state.map.width + 12;
    g.state.map.tiles[tileIdx].rail = 10;
    g.state.map.tiles[tileIdx].owner = 'rival';
    g.state.map.tiles[tileIdx].rivalId = ai.id;
    ai.takeoverOffer = { price: 10_000 };

    const take = executeCommand(g, 'acceptTakeover', [ai.id], { companyId: guest.id });
    expect(take.ok).toBe(true);
    expect(ai.bankrupt).toBe(true);
    expect(g.state.map.tiles[tileIdx].owner).toBe('rival');
    expect(g.state.map.tiles[tileIdx].rivalId).toBe(guest.id);
  });

  test('undoRctPiece rejects forged or tampered client payloads and uses state-stored records', () => {
    const g = createFlatGame();
    const guest = createHumanRival(g.state, { name: 'Guest Corp', colour: '#d9482b' });
    guest.money = 500_000;
    const moneyBefore = guest.money;

    // Forged undo without prior piece
    const forged = executeCommand(g, 'undoRctPiece', [{ id: 1, cost: 9999999, snaps: [{ idx: 0, snap: { height: 9 } }], prevCursor: { x: 0, y: 0, dir: 1, elev: 1 } }], { companyId: guest.id });
    expect(forged.ok).toBe(false);
    expect(guest.money).toBe(moneyBefore);

    // Real piece placed by guest
    const placed = executeCommand(g, 'placeRctPiece', [{ x: 10, y: 10, dir: 1, elev: 1 }, 'straight', { layer: 'road' }], { companyId: guest.id });
    expect(placed.ok).toBe(true);
    expect(guest.money).toBeLessThan(moneyBefore);

    // Tampered cost rejected
    const tampered = executeCommand(g, 'undoRctPiece', [{ ...placed.undoRecord, cost: 9_999_999 }], { companyId: guest.id });
    expect(tampered.ok).toBe(false);

    // Host cannot undo guest's piece
    const wrongOwner = executeCommand(g, 'undoRctPiece', [placed.undoRecord], { companyId: null });
    expect(wrongOwner.ok).toBe(false);

    // Valid undo by guest restores exact cost
    const valid = executeCommand(g, 'undoRctPiece', [placed.undoRecord], { companyId: guest.id });
    expect(valid.ok).toBe(true);
    expect(guest.money).toBe(moneyBefore);
  });

  test('signals, electrify, one-way, road lanes, traffic lights, rename, jobs, headway, previews, contracts & budget hard currency enforce ownership', () => {
    const g = createFlatGame();
    const guest = createHumanRival(g.state, { name: 'Guest Corp', colour: '#d9482b' });
    guest.money = 5_000_000;

    // Host builds rail & road
    expect(executeCommand(g, 'buildRail', [10, 10, 15, 10], { companyId: null }).ok).toBe(true);
    expect(executeCommand(g, 'buildRoad', [10, 14, 15, 14], { companyId: null }).ok).toBe(true);
    expect(executeCommand(g, 'buildRailStation', [16, 10, 'x', 2], { companyId: null }).ok).toBe(true);
    const hostStationId = g.state.stations[0].id;

    // Guest cannot build/convert/cycle/flip/remove signal on host rail
    expect(executeCommand(g, 'buildSignal', [12, 10, { type: 'path' }], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'buildSignal', [12, 10, { type: 'path' }], { companyId: null }).ok).toBe(true);
    expect(executeCommand(g, 'convertSignal', [12, 10, 'block'], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'cycleSignalType', [12, 10], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'flipSignal', [12, 10], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'removeSignal', [12, 10], { companyId: guest.id }).error).toBe(RIVAL_OWNED);

    // Guest cannot electrify host rail
    g.state.date.year = 1990;
    expect(executeCommand(g, 'convertRail', [10, 10, 15, 10], { companyId: guest.id }).error).toBe(RIVAL_OWNED);

    // Guest cannot toggle one-way, add/remove lanes, set turn restriction, keep-clear, or traffic lights on host road
    expect(executeCommand(g, 'toggleOneWay', [12, 14], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'addRoadLane', [12, 14], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'removeRoadLane', [12, 14], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'setTurnRestriction', [12, 14, 'N', 1], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'setKeepClear', [12, 14, true], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'configureTrafficLight', [12, 14, { enableIfUnset: true }], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'syncTrafficLightCorridor', [12, 14], { companyId: guest.id }).error).toBe(RIVAL_OWNED);

    // Guest cannot rename host station or vehicle
    expect(executeCommand(g, 'renameStation', [hostStationId, 'Hijacked'], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    g.state.vehicles.push({ id: 777, name: 'Host Train', x: 10, y: 10, orders: [{ stationId: hostStationId }] });
    g.state.vehicles.push({ id: 778, name: 'Host Train 2', x: 11, y: 10, orders: [{ stationId: hostStationId }] });
    expect(executeCommand(g, 'renameVehicle', [777, 'Hijacked Train'], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'autoSpaceLine', [[777, 778]], { companyId: guest.id }).error).toBe(RIVAL_OWNED);

    // Construction job ownership
    const qJob = queueConstructionJob(g.ctx, { kind: 'road', layer: 'road', x0: 20, y0: 20, x1: 23, y1: 20 });
    expect(qJob.ok).toBe(true);
    expect(executeCommand(g, 'pauseConstructionJob', [qJob.job.id], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'cancelConstructionJob', [qJob.job.id], { companyId: guest.id }).error).toBe(RIVAL_OWNED);
    expect(executeCommand(g, 'rushConstructionJob', [qJob.job.id], { companyId: guest.id }).error).toBe(RIVAL_OWNED);

    // Host-only engine preview & contracts
    expect(executeCommand(g, 'answerEnginePreview', ['steam_01', true], { companyId: guest.id }).ok).toBe(false);
    expect(executeCommand(g, 'acceptContract', [1], { companyId: guest.id }).ok).toBe(false);

    // Hard currency borrow/repay scoped to guest company
    g.state.customs = { hardCurrency: 1000 };
    const hb = executeCommand(g, 'budgetBorrow', [5000, 'hard'], { companyId: guest.id });
    expect(hb.ok).toBe(true);
    expect(guest.hardCurrency).toBe(5000);
    expect(g.state.customs.hardCurrency).toBe(1000); // host customs untouched
    const hr = executeCommand(g, 'budgetRepay', [2000, 'hard'], { companyId: guest.id });
    expect(hr.ok).toBe(true);
    expect(guest.hardCurrency).toBe(3000);
    expect(guest.hardDebt).toBe(3000);
  });
});

describe('Wave 24: Checksum sensitivity, Co-op buildUndo guards & Save/Load hardening', () => {
  test('stateChecksum detects tile owner, rivalId, state.resv, and hardCurrency mutations', () => {
    const g = createFlatGame();
    const guest = createHumanRival(g.state, { name: 'Guest Corp', colour: '#d9482b' });
    const base = stateChecksum(g.state);

    // t.owner string change
    g.state.map.tiles[5].owner = 'company';
    const c1 = stateChecksum(g.state);
    expect(c1).not.toBe(base);

    // t.owner -> rival + t.rivalId change
    g.state.map.tiles[5].owner = 'rival';
    g.state.map.tiles[5].rivalId = guest.id;
    const c2 = stateChecksum(g.state);
    expect(c2).not.toBe(c1);

    // state.resv change
    g.state.resv = { 5: 42 };
    const c3 = stateChecksum(g.state);
    expect(c3).not.toBe(c2);

    // hardCurrency change
    guest.hardCurrency = 12345;
    const c4 = stateChecksum(g.state);
    expect(c4).not.toBe(c3);
  });

  test('buildUndo rejects occupied or rival-claimed tiles and cleans up reservations/orphans on restore', () => {
    const g = createFlatGame();
    const guest = createHumanRival(g.state, { name: 'Guest Corp', colour: '#d9482b' });
    const W = g.state.map.width;

    // Host builds rail with undo recorded
    const built = executeCommand(g, 'buildRail', [10, 10, 14, 10], { companyId: null, peerId: 'p_host' });
    expect(built.ok).toBe(true);

    // Place a vehicle on tile (12, 10) -> undo must be rejected
    g.state.vehicles.push({ id: 901, x: 12.2, y: 10.1 });
    const blockedByVeh = executeCommand(g, 'undoLastBuild', [], { companyId: null, peerId: 'p_host' });
    expect(blockedByVeh.ok).toBe(false);
    g.state.vehicles.pop();

    // Mark tile (12, 10) as rival-owned -> undo must be rejected
    g.state.map.tiles[10 * W + 12].owner = 'rival';
    g.state.map.tiles[10 * W + 12].rivalId = guest.id;
    const blockedByOwner = executeCommand(g, 'undoLastBuild', [], { companyId: null, peerId: 'p_host' });
    expect(blockedByOwner.ok).toBe(false);

    // Restore ownership and add a reservation on tile (12, 10) -> undo succeeds and clears state.resv
    g.state.map.tiles[10 * W + 12].owner = 'company';
    delete g.state.map.tiles[10 * W + 12].rivalId;
    g.state.resv = { [10 * W + 12]: 901 };
    const undone = executeCommand(g, 'undoLastBuild', [], { companyId: null, peerId: 'p_host' });
    expect(undone.ok).toBe(true);
    expect(g.state.resv).toBeUndefined();
  });

  test('save.js validates state.company, checks unpackRuns/unpackParcels bounds, strips _*, hardens lazy systems & prunes orphan resv', () => {
    const g = createFlatGame();
    const raw = JSON.parse(serializeState(g.state));

    // Missing/null company rejected
    const badComp = structuredClone(raw);
    badComp.company = null;
    expect(() => parseState(badComp)).toThrow(/company/i);

    // Corrupt unpackRuns width rejected
    const badRunsW = structuredClone(raw);
    badRunsW.map.tiles = { format: 'tiles-rle-v1', n: 1, sigs: ['{}'], runs: { rle: 1, w: 3, n: 1, d: 'AAAA' } };
    expect(() => parseState(badRunsW)).toThrow(/invalid width/i);

    // Corrupt unpackRuns truncated record rejected
    const badRunsTrunc = structuredClone(raw);
    badRunsTrunc.map.tiles = { format: 'tiles-rle-v1', n: 1, sigs: ['{}'], runs: { rle: 1, w: 1, n: 1, d: 'AA==' } };
    expect(() => parseState(badRunsTrunc)).toThrow(/truncated record/i);

    // Corrupt unpackParcels truncated buffer rejected
    const badParcels = structuredClone(raw);
    badParcels.stations = [{ id: 1, cargo: { coal: { fmt: 'parcels-v1', n: 2, d: 'gA==' } } }];
    expect(() => parseState(badParcels)).toThrow(/parcel/i);

    // Unconditional _* stripping, Wave 17-23 lazy hardening & orphan resv pruning
    const dirty = structuredClone(raw);
    dirty._transientCache = { foo: 1 };
    dirty._cityBuildingSeq = 5;
    dirty.heatingNetwork = { supply: NaN, demand: -5, coverage: 99 };
    dirty.powerGrid = { totalSupplyMw: -10, totalDemandMw: NaN, coverage: -2 };
    dirty.waterNetwork = { supply: NaN, sewageLoad: -3, coverage: 2 };
    dirty.technicalServices = { trips: [{ id: 7 }], nextTripId: 1 };
    dirty.stateBudget = { hardDebt: -100, bankruptMonths: NaN, bankrupt: 'yes', history: 'bad' };
    dirty.customs = { hardCurrency: NaN, importSpend: -10 };
    dirty.construction = { jobs: [{ id: 12, progress: NaN }], nextId: 1, nextJobId: 2, offices: [] };
    dirty.rivals = [{ id: 5, hardCurrency: NaN, playerShares: 9, sharesByOwner: { 2: 7, 3: 0 } }];
    dirty.vehicles = [{ id: 10, x: 1, y: 1, resv: [5, 999999] }];
    dirty.resv = { 5: 10, 6: 999, 999999: 10 };

    const loaded = parseState(dirty);
    expect(loaded._transientCache).toBeUndefined();
    expect(loaded._cityBuildingSeq).toBe(5);
    expect(loaded.heatingNetwork).toEqual({ supply: 0, demand: 0, coverage: 1 });
    expect(loaded.powerGrid).toEqual({ totalSupplyMw: 0, totalDemandMw: 0, coverage: 0 });
    expect(loaded.waterNetwork).toEqual({ supply: 0, sewageLoad: 0, coverage: 1 });
    expect(loaded.technicalServices.nextTripId).toBe(8);
    expect(loaded.stateBudget.hardDebt).toBe(0);
    expect(loaded.stateBudget.bankruptMonths).toBe(0);
    expect(loaded.stateBudget.bankrupt).toBe(true);
    expect(Array.isArray(loaded.stateBudget.history)).toBe(true);
    expect(loaded.customs.hardCurrency).toBe(0);
    expect(loaded.customs.importSpend).toBe(0);
    expect(loaded.construction.nextId).toBe(13);
    expect(loaded.construction.nextJobId).toBe(13);
    expect(loaded.rivals[0].hardCurrency).toBe(0);
    expect(loaded.rivals[0].playerShares).toBe(4);
    expect(loaded.rivals[0].sharesByOwner).toEqual({ 2: 4 });
    expect(loaded.resv).toEqual({ 5: 10 });
    expect(loaded.vehicles[0].resv).toEqual([5]);
  });
});

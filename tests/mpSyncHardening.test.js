import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { flatGame } from './helpers.js';
import {
  COMMAND_META,
  COMMAND_ALLOWLIST,
  HOST_ONLY_COMMANDS,
  DRY_RUN_SUPPORTED_COMMANDS,
  supportsDryRun,
  stateChecksum as busStateChecksum,
} from '../js/simulation/commandBus.js';
import { stateChecksum as directStateChecksum } from '../js/simulation/stateChecksum.js';
import { RoomHub } from '../server/rooms.js';
import { CLIENT_MSG, SERVER_MSG } from '../js/net/protocol.js';
import { NetClient } from '../js/net/netClient.js';
import {
  createMultiplayerSession,
  installMultiplayerInterceptor,
  MP_INTERCEPT_COMMANDS,
} from '../js/net/mpSession.js';
import * as mpHud from '../js/ui/mpHud.js';

/** Minimal in-memory peer adapter for RoomHub unit tests. */
function makeMockPeer(id) {
  let onMsg = null;
  let onClose = null;
  const sent = [];
  return {
    id,
    sent,
    send(raw) { sent.push(JSON.parse(raw)); },
    onMessage(fn) { onMsg = fn; },
    onClose(fn) { onClose = fn; },
    receive(obj) { if (onMsg) onMsg(JSON.stringify(obj)); },
    disconnect() { if (onClose) onClose(); },
    last(type) {
      for (let i = sent.length - 1; i >= 0; i--) {
        if (!type || sent[i].type === type) return sent[i];
      }
      return null;
    },
    all(type) {
      return sent.filter((m) => !type || m.type === type);
    },
  };
}

/** In-memory mock WebSocket for NetClient & mpSession tests. */
function createMockWsClass() {
  let latest = null;
  class MockWS {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.sent = [];
      latest = this;
      queueMicrotask(() => {
        if (this.onopen) this.onopen({});
        if (this.onmessage) {
          this.onmessage({
            data: JSON.stringify({ type: SERVER_MSG.WELCOME, peerId: 'p_test', serverTime: Date.now() }),
          });
        }
      });
    }
    send(s) { this.sent.push(JSON.parse(s)); }
    pushServer(obj) {
      if (this.onmessage) this.onmessage({ data: JSON.stringify(obj) });
    }
    close() {
      this.readyState = 3;
      if (this.onclose) this.onclose({ code: 1000, reason: '' });
    }
  }
  return { MockWS, getLatest: () => latest };
}

describe('Wave 2 — DRY_RUN_SUPPORTED_COMMANDS & supportsDryRun metadata', () => {
  test('DRY_RUN_SUPPORTED_COMMANDS is a frozen Set synced with COMMAND_META and Game.prototype', () => {
    expect(DRY_RUN_SUPPORTED_COMMANDS instanceof Set).toBe(true);
    expect(Object.isFrozen(DRY_RUN_SUPPORTED_COMMANDS)).toBe(true);
    expect(DRY_RUN_SUPPORTED_COMMANDS.size).toBe(127);

    const expectedFromMeta = Object.keys(COMMAND_META).filter((k) => COMMAND_META[k].supportsDryRun);
    expect(DRY_RUN_SUPPORTED_COMMANDS.size).toBe(expectedFromMeta.length);

    for (const name of DRY_RUN_SUPPORTED_COMMANDS) {
      expect(COMMAND_ALLOWLIST.has(name)).toBe(true);
      expect(typeof Game.prototype[name]).toBe('function');
      expect(supportsDryRun(name)).toBe(true);
    }

    for (const name of Object.keys(COMMAND_META)) {
      expect(typeof COMMAND_META[name].supportsDryRun).toBe('boolean');
      expect(supportsDryRun(name)).toBe(DRY_RUN_SUPPORTED_COMMANDS.has(name));
    }

    // Spot-check known dry-run vs non-dry-run commands
    expect(supportsDryRun('buildRail')).toBe(true);
    expect(supportsDryRun('buyVehicle')).toBe(true);
    expect(supportsDryRun('placeCityBuilding')).toBe(true);
    expect(supportsDryRun('terraform')).toBe(true);
    expect(supportsDryRun('borrow')).toBe(false);
    expect(supportsDryRun('repay')).toBe(false);
    expect(supportsDryRun('setSetting')).toBe(false);
    expect(supportsDryRun('undoLastBuild')).toBe(false);
    expect(supportsDryRun('autoSpaceLine')).toBe(false);
    expect(supportsDryRun('notARealCommand')).toBe(false);
    expect(supportsDryRun('__proto__')).toBe(false);
    expect(supportsDryRun(null)).toBe(false);

    // mpHud re-exports the exact same Set (no duplicate hardcoded list)
    expect(mpHud.DRY_RUN_SUPPORTED_COMMANDS).toBe(DRY_RUN_SUPPORTED_COMMANDS);
  });
});

describe('Wave 2 — stateChecksum modularization & re-export parity', () => {
  test('commandBus re-exports the exact stateChecksum function from stateChecksum.js', () => {
    expect(busStateChecksum).toBe(directStateChecksum);

    const game = flatGame(42);
    const h1 = directStateChecksum(game.state);
    const h2 = busStateChecksum(game.state);
    expect(h1).toBe(h2);
    expect(typeof h1).toBe('number');
    expect(h1 >>> 0).toBe(h1);

    game.step();
    expect(directStateChecksum(game.state)).toBe(busStateChecksum(game.state));
    expect(directStateChecksum(game.state)).not.toBe(h1);
  });
});

describe('Wave 2 — server/rooms.js command validation & high-speed execTick lead', () => {
  test('rejects unknown commands and non-host host-only commands without incrementing nextSeq or broadcasting', () => {
    let now = 100_000;
    const hub = new RoomHub({ now: () => now });
    const host = makeMockPeer('p_host');
    const guest = makeMockPeer('p_guest');
    hub.addPeer(host);
    hub.addPeer(guest);

    host.receive({ type: CLIENT_MSG.ROOM_CREATE, name: 'Host', config: { playMode: 'coop' } });
    const code = host.last(SERVER_MSG.ROOM_JOINED).code;
    guest.receive({ type: CLIENT_MSG.ROOM_JOIN, code, name: 'Guest' });
    host.receive({
      type: CLIENT_MSG.GAME_START_SNAPSHOT,
      snapshot: '{"tick":10}',
      tick: 10,
      assignments: { p_host: null, p_guest: null },
    });

    const room = hub.rooms.get(code);
    expect(room.nextSeq).toBe(0);

    // 1. Unknown command from host -> rejected before seq bump
    host.receive({ type: CLIENT_MSG.CMD_SUBMIT, cmd: 'evalEvilCode', args: [] });
    expect(host.last(SERVER_MSG.ERROR).code).toBe('UNKNOWN_CMD');
    expect(room.nextSeq).toBe(0);
    expect(host.all(SERVER_MSG.CMD_EXEC).length).toBe(0);
    expect(guest.all(SERVER_MSG.CMD_EXEC).length).toBe(0);

    // 2. Host-only commands from guest -> rejected before seq bump
    for (const hostCmd of HOST_ONLY_COMMANDS) {
      guest.receive({ type: CLIENT_MSG.CMD_SUBMIT, cmd: hostCmd, args: [] });
      expect(guest.last(SERVER_MSG.ERROR).code).toBe('HOST_ONLY_CMD');
      expect(room.nextSeq).toBe(0);
      expect(host.all(SERVER_MSG.CMD_EXEC).length).toBe(0);
    }

    // 3. Host CAN submit host-only command -> seq increments to 1
    host.receive({ type: CLIENT_MSG.CMD_SUBMIT, cmd: 'setSetting', args: ['techDrivenAges', true] });
    expect(room.nextSeq).toBe(1);
    const execHost = host.last(SERVER_MSG.CMD_EXEC);
    expect(execHost.seq).toBe(1);
    expect(execHost.cmd).toBe('setSetting');

    // 4. Guest CAN submit regular allowlisted command -> seq increments to 2
    guest.receive({ type: CLIENT_MSG.CMD_SUBMIT, cmd: 'borrow', args: [10000] });
    expect(room.nextSeq).toBe(2);
    const execGuest = guest.last(SERVER_MSG.CMD_EXEC);
    expect(execGuest.seq).toBe(2);
    expect(execGuest.cmd).toBe('borrow');
  });

  test('execTick accounts for elapsed wall-clock time since last tick_sync and high-speed cushion', () => {
    let now = 500_000;
    const hub = new RoomHub({ now: () => now });
    const host = makeMockPeer('p_host');
    const guest = makeMockPeer('p_guest');
    hub.addPeer(host);
    hub.addPeer(guest);

    host.receive({ type: CLIENT_MSG.ROOM_CREATE, name: 'Host', config: { playMode: 'coop' } });
    const code = host.last(SERVER_MSG.ROOM_JOINED).code;
    guest.receive({ type: CLIENT_MSG.ROOM_JOIN, code, name: 'Guest' });
    host.receive({
      type: CLIENT_MSG.GAME_START_SNAPSHOT,
      snapshot: '{"tick":100}',
      tick: 100,
    });

    // Host reports tick 100 at 8x speed
    host.receive({ type: CLIENT_MSG.TICK_SYNC, tick: 100, speed: 8, checksum: 1 });

    // 250ms elapses before next tick_sync; host has simulated ~80 ticks (40 * 8 * 0.25) -> actual host tick ~180
    now += 250;
    guest.receive({ type: CLIENT_MSG.CMD_SUBMIT, cmd: 'borrow', args: [10000] });
    const exec8x = guest.last(SERVER_MSG.CMD_EXEC);
    // Projected host tick = 100 + 80 = 180; lead at 8x (>4x) = 8 * 20 = 160 -> execTick = 340
    expect(exec8x.execTick).toBeGreaterThan(180);
    expect(exec8x.execTick).toBe(180 + 160);
  });
});

describe('Wave 2 — NetClient seq_gap detection', () => {
  test('emits seq_gap when incoming cmd_exec skips sequence numbers and ignores contiguous sequences', async () => {
    const { MockWS, getLatest } = createMockWsClass();
    const client = new NetClient({ WebSocketImpl: MockWS, pingIntervalMs: 0 });
    await client.connect('ws://localhost:5173/ws');
    const ws = getLatest();

    const gaps = [];
    client.on('seq_gap', (g) => gaps.push(g));

    ws.pushServer({ type: SERVER_MSG.CMD_EXEC, seq: 1, execTick: 20, cmd: 'borrow', args: [10000] });
    ws.pushServer({ type: SERVER_MSG.CMD_EXEC, seq: 2, execTick: 25, cmd: 'repay', args: [10000] });
    expect(gaps.length).toBe(0);
    expect(client.getState().lastSeq).toBe(2);

    // Skip seq 3 and 4 -> receive seq 5
    ws.pushServer({ type: SERVER_MSG.CMD_EXEC, seq: 5, execTick: 30, cmd: 'borrow', args: [10000] });
    expect(gaps.length).toBe(1);
    expect(gaps[0]).toMatchObject({
      expectedSeq: 3,
      receivedSeq: 5,
      lastSeq: 2,
      missingCount: 2,
      cmd: 'borrow',
    });
    expect(client.getState().lastSeq).toBe(5);

    // Late-join state_snapshot with cmdLog advances lastSeq past cmdLog entries
    ws.pushServer({
      type: SERVER_MSG.STATE_SNAPSHOT,
      snapshot: '{"tick":50}',
      tick: 50,
      seq: 10,
      speed: 1,
      cmdLog: [
        { seq: 11, execTick: 52, cmd: 'borrow', args: [10000] },
        { seq: 12, execTick: 55, cmd: 'repay', args: [10000] },
      ],
    });
    expect(client.getState().lastSeq).toBe(12);
    ws.pushServer({ type: SERVER_MSG.CMD_EXEC, seq: 13, execTick: 60, cmd: 'borrow', args: [10000] });
    expect(gaps.length).toBe(1); // no false-positive gap

    // leaveRoom resets lastSeq
    client.leaveRoom();
    expect(client.getState().lastSeq).toBe(0);
    client.disconnect();
  });
});

describe('Wave 2 — mpSession headless lockstep & late-command desync detection', () => {
  test('guest detects execTick < localTick late command and requests fresh snapshot resync', async () => {
    const { MockWS, getLatest } = createMockWsClass();
    let fakeNow = 10_000;
    const netClient = new NetClient({ WebSocketImpl: MockWS, pingIntervalMs: 0 });
    await netClient.connect('ws://localhost:5173/ws');
    const ws = getLatest();

    const toasts = [];
    const mockGame = {
      state: { tick: 100 },
      stateChecksum: () => 12345,
      executeCommand: () => ({ ok: true }),
      borrow: () => ({ ok: true }),
    };
    const app = {
      game: mockGame,
      speed: 1,
      localCompanyId: null,
      toast(msg, kind) { toasts.push({ msg, kind }); },
      async loadSnapshot() {
        app.game = mockGame;
        return mockGame;
      },
      setSpeed(s) { app.speed = s; },
    };

    const session = createMultiplayerSession(app, { netClient, now: () => fakeNow });
    app.mp = session;

    // Join room as guest (host is p_host, we are p_test)
    ws.pushServer({
      type: SERVER_MSG.ROOM_JOINED,
      code: 'ABCDEF',
      peerId: 'p_test',
      isHost: false,
      room: {
        code: 'ABCDEF',
        status: 'playing',
        hostId: 'p_host',
        config: { playMode: 'coop' },
        players: [
          { peerId: 'p_host', name: 'Host', isHost: true },
          { peerId: 'p_test', name: 'Guest', isHost: false },
        ],
      },
    });
    ws.pushServer({
      type: SERVER_MSG.GAME_STARTED,
      snapshot: '{"tick":100}',
      tick: 100,
      seq: 0,
      speed: 1,
      assignments: { p_host: null, p_test: null },
    });
    // Allow async game_started handler to finish
    await Promise.resolve();
    await Promise.resolve();

    expect(session.isActiveGame()).toBe(true);
    expect(session.isGuest()).toBe(true);
    expect(session.getLateCommandCount()).toBe(0);

    // Receive a late command: execTick=80 while localTick=100
    ws.sent.length = 0;
    ws.pushServer({
      type: SERVER_MSG.CMD_EXEC,
      seq: 1,
      execTick: 80,
      cmd: 'borrow',
      args: [10000],
      companyId: null,
      peerId: 'p_host',
    });

    expect(session.getLateCommandCount()).toBe(1);
    expect(session.isResyncPending()).toBe(true);
    const snapReq = ws.sent.find((m) => m.type === CLIENT_MSG.SNAPSHOT_REQ);
    expect(snapReq).toBeTruthy();
    expect(snapReq.forceFresh).toBe(true);

    // Receiving state_snapshot clears resyncPending; subsequent seq_gap triggers another resync after cooldown
    ws.pushServer({
      type: SERVER_MSG.STATE_SNAPSHOT,
      snapshot: '{"tick":105}',
      tick: 105,
      seq: 1,
      speed: 1,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(session.isResyncPending()).toBe(false);

    fakeNow += 6000;
    ws.sent.length = 0;
    ws.pushServer({
      type: SERVER_MSG.CMD_EXEC,
      seq: 4, // skipped 2 and 3
      execTick: 120,
      cmd: 'borrow',
      args: [10000],
      companyId: null,
      peerId: 'p_host',
    });
    expect(session.isResyncPending()).toBe(true);
    expect(ws.sent.some((m) => m.type === CLIENT_MSG.SNAPSHOT_REQ && m.forceFresh)).toBe(true);

    session.destroy();
  });

  test('mpHud.js preserves all exported symbols and delegates to mpSession.js', () => {
    expect(mpHud.MP_INTERCEPT_COMMANDS).toBe(MP_INTERCEPT_COMMANDS);
    expect(mpHud.installMultiplayerInterceptor).toBe(installMultiplayerInterceptor);
    expect(typeof mpHud.defaultWsUrl).toBe('function');
    expect(typeof mpHud.createMultiplayerController).toBe('function');
    expect(typeof mpHud.createMpHud).toBe('function');
  });
});

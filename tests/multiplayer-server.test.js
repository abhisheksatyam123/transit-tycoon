import { test, expect, describe } from 'bun:test';
import { createServer } from 'node:http';
import { connect as netConnect } from 'node:net';
import { randomBytes, createHash } from 'node:crypto';
import { attachNodeWebSocket } from '../server/wsNode.js';
import { RoomHub } from '../server/rooms.js';
import { getRoomCodeFromUrl, buildInviteUrl, normalizeRoomCode } from '../js/net/protocol.js';
import { NetClient } from '../js/net/netClient.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** Encode a masked RFC 6455 client frame. */
function encodeClientFrame(opcode, payload, fin = true) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const len = buf.length;
  const mask = randomBytes(4);
  const finOp = (fin ? 0x80 : 0x00) | (opcode & 0x0f);
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(6);
    header[0] = finOp;
    header[1] = 0x80 | len;
    mask.copy(header, 2);
  } else if (len <= 0xffff) {
    header = Buffer.allocUnsafe(8);
    header[0] = finOp;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    mask.copy(header, 4);
  } else {
    header = Buffer.allocUnsafe(14);
    header[0] = finOp;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
    mask.copy(header, 10);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) masked[i] = buf[i] ^ mask[i & 3];
  return Buffer.concat([header, masked]);
}

/** Raw RFC 6455 client over node:net for real end-to-end testing without external libs. */
class RawWsClient {
  constructor(port, path = '/ws') {
    this.port = port;
    this.path = path;
    this.socket = null;
    this.buf = Buffer.alloc(0);
    this.queue = [];
    this.waiters = [];
    this.pongs = [];
    this.pongWaiters = [];
    this.closed = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const key = randomBytes(16).toString('base64');
      const expectedAccept = createHash('sha1').update(key + WS_GUID).digest('base64');
      const socket = netConnect({ port: this.port, host: '127.0.0.1' });
      this.socket = socket;
      let upgraded = false;
      let headBuf = Buffer.alloc(0);

      socket.on('connect', () => {
        socket.write(
          `GET ${this.path} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${this.port}\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${key}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`
        );
      });

      socket.on('data', (chunk) => {
        if (!upgraded) {
          headBuf = Buffer.concat([headBuf, chunk]);
          const idx = headBuf.indexOf('\r\n\r\n');
          if (idx === -1) return;
          const headerText = headBuf.subarray(0, idx).toString('utf8');
          const rest = headBuf.subarray(idx + 4);
          if (!headerText.includes('101 Switching Protocols') || !headerText.includes(expectedAccept)) {
            reject(new Error('Invalid WebSocket handshake: ' + headerText));
            socket.destroy();
            return;
          }
          upgraded = true;
          resolve(this);
          if (rest.length) this._consume(rest);
        } else {
          this._consume(chunk);
        }
      });

      socket.on('close', () => { this.closed = true; });
      socket.on('error', (err) => { if (!upgraded) reject(err); });
    });
  }

  _consume(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 2) {
      const opcode = this.buf[0] & 0x0f;
      let len = this.buf[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buf.length < 4) break;
        len = this.buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) break;
        len = Number(this.buf.readBigUInt64BE(2));
        offset = 10;
      }
      if (this.buf.length < offset + len) break;
      const payload = this.buf.subarray(offset, offset + len);
      this.buf = this.buf.subarray(offset + len);

      if (opcode === 0x1) {
        const msg = JSON.parse(payload.toString('utf8'));
        const idx = this.waiters.findIndex((w) => w.pred(msg));
        if (idx >= 0) {
          const [w] = this.waiters.splice(idx, 1);
          w.resolve(msg);
        } else {
          this.queue.push(msg);
        }
      } else if (opcode === 0xA) {
        const text = payload.toString('utf8');
        if (this.pongWaiters.length) {
          this.pongWaiters.shift()(text);
        } else {
          this.pongs.push(text);
        }
      } else if (opcode === 0x9) {
        this.socket.write(encodeClientFrame(0xA, payload, true));
      } else if (opcode === 0x8) {
        this.closed = true;
      }
    }
  }

  sendJson(obj) {
    this.socket.write(encodeClientFrame(0x1, JSON.stringify(obj), true));
  }

  sendFragmentedJson(obj) {
    const raw = Buffer.from(JSON.stringify(obj), 'utf8');
    const mid = Math.floor(raw.length / 2);
    const f1 = encodeClientFrame(0x1, raw.subarray(0, mid), false);
    const f2 = encodeClientFrame(0x0, raw.subarray(mid), true);
    // Split across partial TCP chunks to verify reassembly
    this.socket.write(f1.subarray(0, 3));
    this.socket.write(Buffer.concat([f1.subarray(3), f2.subarray(0, 4)]));
    this.socket.write(f2.subarray(4));
  }

  sendWsPing(text = 'hb') {
    this.socket.write(encodeClientFrame(0x9, text, true));
  }

  waitPong(timeoutMs = 2000) {
    if (this.pongs.length) return Promise.resolve(this.pongs.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timeout waiting for WS pong')), timeoutMs);
      this.pongWaiters.push((t) => { clearTimeout(timer); resolve(t); });
    });
  }

  nextMsg(pred = () => true, timeoutMs = 2000) {
    const idx = this.queue.findIndex(pred);
    if (idx >= 0) return Promise.resolve(this.queue.splice(idx, 1)[0]);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timeout waiting for WS message')), timeoutMs);
      this.waiters.push({
        pred,
        resolve: (m) => { clearTimeout(timer); resolve(m); },
      });
    });
  }

  close() {
    if (this.socket && !this.socket.destroyed) {
      try { this.socket.write(encodeClientFrame(0x8, Buffer.alloc(0), true)); } catch {}
      this.socket.end();
      this.socket.destroy();
    }
  }
}

async function startTestServer() {
  const hub = new RoomHub();
  const server = createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/rooms/') && req.method === 'GET') {
      const code = url.pathname.slice('/api/rooms/'.length).trim().toUpperCase();
      const summary = hub.getRoomSummary(code);
      if (!summary) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Room not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(summary));
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  const ws = attachNodeWebSocket(server, {
    path: '/ws',
    heartbeatMs: 0,
    onConnection: (peer) => hub.addPeer(peer),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    hub,
    server,
    port,
    async stop() {
      ws.closeAll();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

describe('multiplayer server (wsNode + RoomHub)', () => {
  test('RFC 6455 handshake, fragmented/chunked frames, ping/pong, room lifecycle, competitive cmd auth, snapshots, chat & host migration', async () => {
    const srv = await startTestServer();
    const c1 = new RawWsClient(srv.port);
    const c2 = new RawWsClient(srv.port);
    const c3 = new RawWsClient(srv.port);

    try {
      await c1.connect();
      const w1 = await c1.nextMsg((m) => m.type === 'welcome');
      expect(typeof w1.peerId).toBe('string');

      // RFC 6455 Ping -> auto Pong
      c1.sendWsPing('hello-ping');
      expect(await c1.waitPong()).toBe('hello-ping');

      // Create room using fragmented + chunk-split frame
      c1.sendFragmentedJson({
        type: 'room_create',
        name: 'Alice',
        colour: '#2b7fd9',
        config: { playMode: 'competitive', gameMode: 'classic', techDrivenAges: true, seed: 77, mapSize: 96, startYear: 1955 },
      });
      const joined1 = await c1.nextMsg((m) => m.type === 'room_joined');
      expect(joined1.isHost).toBe(true);
      expect(joined1.code.length).toBe(6);
      expect(joined1.room.config.playMode).toBe('competitive');
      expect(joined1.room.config.techDrivenAges).toBe(true);

      // Room summary API check
      const summary = srv.hub.getRoomSummary(joined1.code);
      expect(summary.code).toBe(joined1.code);
      expect(summary.playerCount).toBe(1);
      expect(srv.hub.getRoomSummary('ZZZZZZ')).toBe(null);

      // Second player joins
      await c2.connect();
      const w2 = await c2.nextMsg((m) => m.type === 'welcome');
      c2.sendJson({ type: 'room_join', code: joined1.code, name: 'Bob', colour: '#d9482b' });
      const joined2 = await c2.nextMsg((m) => m.type === 'room_joined');
      expect(joined2.isHost).toBe(false);
      expect(joined2.room.players.length).toBe(2);

      // Non-host cannot update room config
      c2.sendJson({ type: 'room_config', config: { seed: 999 } });
      const errNotHost = await c2.nextMsg((m) => m.type === 'error');
      expect(errNotHost.code).toBe('NOT_HOST');

      // Host updates room config
      c1.sendJson({ type: 'room_config', config: { seed: 123, gameMode: 'city' } });
      const lobbyAfterCfg = await c2.nextMsg((m) => m.type === 'lobby_state' && m.room.config.seed === 123);
      expect(lobbyAfterCfg.room.config.gameMode).toBe('city');

      // Start game with competitive company assignments (Alice -> null/primary, Bob -> 42)
      const largePayload = JSON.stringify({ tick: 0, pad: 'x'.repeat(2048) });
      c1.sendJson({
        type: 'game_start_snapshot',
        tick: 0,
        snapshot: largePayload,
        assignments: { [w1.peerId]: null, [w2.peerId]: 42 },
      });
      const started1 = await c1.nextMsg((m) => m.type === 'game_started');
      const started2 = await c2.nextMsg((m) => m.type === 'game_started');
      expect(started1.snapshot).toBe(largePayload);
      expect(started2.assignments[w2.peerId]).toBe(42);

      // Host advances authoritativeTick via tick_sync
      c1.sendJson({ type: 'tick_sync', tick: 10, checksum: 123456 });
      const ts2 = await c2.nextMsg((m) => m.type === 'tick_sync');
      expect(ts2.tick).toBe(10);
      expect(ts2.checksum).toBe(123456);

      // Bob cannot submit command for Alice's company (null)
      c2.sendJson({ type: 'cmd_submit', cmd: 'borrow', args: [10000], companyId: null });
      const errAuth = await c2.nextMsg((m) => m.type === 'error');
      expect(errAuth.code).toBe('UNAUTHORIZED_COMPANY');

      // Bob submits valid command for company 42 -> seq=1, execTick=26 (10 + max(4, ceil(1 * 16)))
      c2.sendJson({ type: 'cmd_submit', cmd: 'borrow', args: [10000], companyId: 42 });
      const exec1 = await c1.nextMsg((m) => m.type === 'cmd_exec');
      const exec2 = await c2.nextMsg((m) => m.type === 'cmd_exec');
      expect(exec1.seq).toBe(1);
      expect(exec1.execTick).toBe(26);
      expect(exec1.companyId).toBe(42);
      expect(exec2.seq).toBe(1);

      // Speed request broadcasts speed_set
      c1.sendJson({ type: 'speed_req', speed: 2 });
      const spd2 = await c2.nextMsg((m) => m.type === 'speed_set');
      expect(spd2.speed).toBe(2);

      // Chat broadcast
      c2.sendJson({ type: 'chat_send', text: 'Ready to build!' });
      const chat1 = await c1.nextMsg((m) => m.type === 'chat_msg');
      expect(chat1.name).toBe('Bob');
      expect(chat1.text).toBe('Ready to build!');

      // Snapshot push + late joiner catch-up
      c1.sendJson({ type: 'snapshot_push', snapshot: '{"tick":15}', seq: 1, tick: 15 });
      const snap2 = await c2.nextMsg((m) => m.type === 'state_snapshot');
      expect(snap2.tick).toBe(15);

      await c3.connect();
      await c3.nextMsg((m) => m.type === 'welcome');
      c3.sendJson({ type: 'room_join', code: joined1.code, name: 'Charlie' });
      const lateSnap = await c3.nextMsg((m) => m.type === 'state_snapshot');
      expect(lateSnap.snapshot).toBe('{"tick":15}');
      expect(lateSnap.tick).toBe(15);

      // Host disconnects -> Bob is promoted to hostId
      c1.close();
      const migrated = await c2.nextMsg((m) => m.type === 'lobby_state' && m.room.hostId === w2.peerId);
      expect(migrated.room.hostId).toBe(w2.peerId);
      expect(migrated.room.players.length).toBe(2);
    } finally {
      c1.close();
      c2.close();
      c3.close();
      await srv.stop();
    }
  });

  test('protocol URL helpers and NetClient state machine', async () => {
    expect(normalizeRoomCode('ab34cd')).toBe('AB34CD');
    expect(normalizeRoomCode('AB01CD')).toBe(null); // 0 and 1 excluded from alphabet
    expect(getRoomCodeFromUrl('http://localhost:5173/?room=k7m9p2')).toBe('K7M9P2');
    expect(getRoomCodeFromUrl('?foo=1')).toBe(null);
    const invite = buildInviteUrl('k7m9p2', 'http://localhost:5173/index.html');
    expect(invite).toBe('http://localhost:5173/index.html?room=K7M9P2');

    // NetClient with an in-memory mock WebSocket
    let lastWs = null;
    class MockWS {
      constructor(url) {
        this.url = url;
        this.readyState = 1;
        this.sent = [];
        lastWs = this;
        queueMicrotask(() => {
          if (this.onopen) this.onopen({});
          if (this.onmessage) this.onmessage({ data: JSON.stringify({ type: 'welcome', peerId: 'p_1', serverTime: Date.now() }) });
        });
      }
      send(s) { this.sent.push(JSON.parse(s)); }
      close() { this.readyState = 3; if (this.onclose) this.onclose({ code: 1000, reason: '' }); }
    }

    const client = new NetClient({ WebSocketImpl: MockWS, pingIntervalMs: 0 });
    const welcome = await client.connect('ws://localhost:5173/ws');
    expect(welcome.peerId).toBe('p_1');
    expect(client.getState().connected).toBe(true);
    client.createRoom({ name: 'Tester', playMode: 'coop' });
    expect(lastWs.sent[0].type).toBe('room_create');
    client.disconnect();
    expect(client.getState().connected).toBe(false);
  });
});

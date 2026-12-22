/**
 * Browser WebSocket multiplayer client with RTT ping measurement and reconnect handling.
 */
import { CLIENT_MSG, SERVER_MSG, buildWsUrl, normalizeRoomCode } from './mpProtocol.js';

const PING_INTERVAL_MS = 5_000;
const MAX_RECONNECT_ATTEMPTS = 5;
const BASE_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 10_000;

export class NetClient {
  /**
   * @param {{ WebSocketImpl?: any, pingIntervalMs?: number, maxReconnectAttempts?: number }} [opts]
   */
  constructor(opts = {}) {
    this._WebSocketImpl = opts.WebSocketImpl || (typeof globalThis !== 'undefined' ? globalThis.WebSocket : null);
    this._pingIntervalMs = Number.isFinite(opts.pingIntervalMs) ? opts.pingIntervalMs : PING_INTERVAL_MS;
    this._maxReconnectAttempts = Number.isFinite(opts.maxReconnectAttempts) ? opts.maxReconnectAttempts : MAX_RECONNECT_ATTEMPTS;

    this._ws = null;
    this._wsUrl = null;
    this._manualClose = false;
    this._reconnectAttempts = 0;
    this._reconnectTimer = null;
    this._pingTimer = null;
    this._lastPlayerProfile = { name: 'Player', colour: null };
    /** @type {Map<string, Set<Function>>} */
    this._listeners = new Map();

    this._state = {
      connected: false,
      status: 'disconnected', // 'disconnected' | 'connecting' | 'connected' | 'reconnecting'
      peerId: null,
      roomCode: null,
      isHost: false,
      hostId: null,
      room: null,
      config: null,
      players: [],
      companyId: null,
      reconnectToken: null,
      speed: 1,
      rttMs: null,
      lastSeq: 0,
      authoritativeTick: 0,
    };
  }

  /** Subscribe to an event; returns unsubscribe function. */
  on(event, fn) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return () => this.off(event, fn);
  }

  /** Unsubscribe from an event. */
  off(event, fn) {
    const set = this._listeners.get(event);
    if (set) set.delete(fn);
  }

  _emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set) return;
    for (const fn of Array.from(set)) {
      try { fn(payload); } catch {}
    }
  }

  /** Current connection and room state snapshot. */
  getState() {
    return {
      ...this._state,
      players: this._state.players.map((p) => ({ ...p })),
      config: this._state.config ? { ...this._state.config } : null,
    };
  }

  /**
   * Connect to the multiplayer WebSocket server.
   * @param {string} [wsUrl]
   * @returns {Promise<{ peerId: string, serverTime: number }>}
   */
  connect(wsUrl) {
    const url = wsUrl || this._wsUrl || buildWsUrl();
    this._wsUrl = url;
    this._manualClose = false;
    this._clearTimers();

    if (this._ws) {
      try { this._ws.close(); } catch {}
      this._ws = null;
    }

    const WS = this._WebSocketImpl;
    if (typeof WS !== 'function') {
      return Promise.reject(new Error('WebSocket implementation is not available'));
    }

    this._state.status = this._reconnectAttempts > 0 ? 'reconnecting' : 'connecting';
    this._emit('status', this.getState());

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WS(url);
      this._ws = ws;

      const onOpen = () => {
        this._state.connected = true;
        this._state.status = 'connected';
        this._reconnectAttempts = 0;
        this._startPingTimer();
        this._emit('open', this.getState());
        this._emit('status', this.getState());
      };

      const onMessage = (ev) => {
        const raw = typeof ev === 'string' ? ev : ev && ev.data;
        let msg;
        try { msg = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return; }
        if (!msg || typeof msg !== 'object') return;
        this._handleServerMessage(msg);
        if (!settled && msg.type === SERVER_MSG.WELCOME) {
          settled = true;
          resolve(msg);
        }
      };

      const onError = (err) => {
        this._emit('socket_error', err);
        if (!settled) {
          settled = true;
          reject(err instanceof Error ? err : new Error('WebSocket connection error'));
        }
      };

      const onClose = (ev) => {
        const wasConnected = this._state.connected;
        this._state.connected = false;
        this._stopPingTimer();
        if (this._ws === ws) this._ws = null;

        if (!settled) {
          settled = true;
          reject(new Error('WebSocket closed before welcome'));
        }

        if (this._manualClose) {
          this._state.status = 'disconnected';
          this._emit('close', { code: ev?.code ?? 1000, reason: ev?.reason ?? '', manual: true });
          this._emit('status', this.getState());
          return;
        }

        this._emit('close', { code: ev?.code ?? 1006, reason: ev?.reason ?? '', manual: false });
        if (wasConnected || this._state.roomCode) {
          this._scheduleReconnect();
        } else {
          this._state.status = 'disconnected';
          this._emit('status', this.getState());
        }
      };

      if (typeof ws.addEventListener === 'function') {
        ws.addEventListener('open', onOpen);
        ws.addEventListener('message', onMessage);
        ws.addEventListener('error', onError);
        ws.addEventListener('close', onClose);
      } else {
        ws.onopen = onOpen;
        ws.onmessage = onMessage;
        ws.onerror = onError;
        ws.onclose = onClose;
      }
    });
  }

  /** Cleanly close the WebSocket connection and stop reconnect attempts. */
  disconnect() {
    this._manualClose = true;
    this._clearTimers();
    if (this._ws) {
      try { this._ws.close(1000, 'Client disconnect'); } catch {}
      this._ws = null;
    }
    this._state.connected = false;
    this._state.status = 'disconnected';
    this._state.roomCode = null;
    this._state.room = null;
    this._state.isHost = false;
    this._state.hostId = null;
    this._state.players = [];
    this._state.companyId = null;
    this._state.reconnectToken = null;
    this._state.lastSeq = 0;
    this._state.authoritativeTick = 0;
    this._reconnectTokenRoom = null;
    this._emit('status', this.getState());
  }

  _send(payload) {
    if (!this._ws || this._ws.readyState !== 1) return false;
    try {
      this._ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  createRoom(opts = {}) {
    if (opts.name) this._lastPlayerProfile.name = opts.name;
    if (opts.colour) this._lastPlayerProfile.colour = opts.colour;
    return this._send({
      type: CLIENT_MSG.ROOM_CREATE,
      name: opts.name,
      colour: opts.colour,
      config: opts.config || opts,
    });
  }

  joinRoom(code, opts = {}) {
    const norm = normalizeRoomCode(code) || String(code || '').trim().toUpperCase();
    if (opts.name) this._lastPlayerProfile.name = opts.name;
    if (opts.colour) this._lastPlayerProfile.colour = opts.colour;
    const token = typeof opts.reconnectToken === 'string' && opts.reconnectToken
      ? opts.reconnectToken
      : (this._state.reconnectToken && this._reconnectTokenRoom === norm ? this._state.reconnectToken : undefined);
    const payload = {
      type: CLIENT_MSG.ROOM_JOIN,
      code: norm,
      name: opts.name || this._lastPlayerProfile.name,
      colour: opts.colour || this._lastPlayerProfile.colour,
    };
    if (token) payload.reconnectToken = token;
    return this._send(payload);
  }

  leaveRoom() {
    const ok = this._send({ type: CLIENT_MSG.ROOM_LEAVE });
    this._state.roomCode = null;
    this._state.room = null;
    this._state.isHost = false;
    this._state.hostId = null;
    this._state.players = [];
    this._state.companyId = null;
    this._state.reconnectToken = null;
    this._state.lastSeq = 0;
    this._state.authoritativeTick = 0;
    this._reconnectTokenRoom = null;
    this._emit('status', this.getState());
    return ok;
  }

  updatePlayer(patch = {}) {
    if (patch.name) this._lastPlayerProfile.name = patch.name;
    if (patch.colour) this._lastPlayerProfile.colour = patch.colour;
    return this._send({ type: CLIENT_MSG.PLAYER_UPDATE, ...patch });
  }

  updateConfig(patch = {}) {
    return this._send({ type: CLIENT_MSG.ROOM_CONFIG, config: patch });
  }

  startGame(snapshot, assignments = {}, tick = 0) {
    return this._send({
      type: CLIENT_MSG.GAME_START_SNAPSHOT,
      snapshot,
      assignments,
      tick,
    });
  }

  submitCommand(cmd, args = [], companyId = undefined) {
    const payload = { type: CLIENT_MSG.CMD_SUBMIT, cmd, args: Array.isArray(args) ? args : [] };
    if (companyId !== undefined) payload.companyId = companyId;
    return this._send(payload);
  }

  requestSpeed(speed) {
    return this._send({ type: CLIENT_MSG.SPEED_REQ, speed });
  }

  sendTickSync(payload = {}) {
    const msg = {
      type: CLIENT_MSG.TICK_SYNC,
      tick: payload.tick,
      checksum: payload.checksum ?? null,
      seq: payload.seq ?? this._state.lastSeq,
    };
    if (Number.isFinite(payload.speed)) msg.speed = payload.speed;
    return this._send(msg);
  }

  requestSnapshot(opts = {}) {
    return this._send({ type: CLIENT_MSG.SNAPSHOT_REQ, forceFresh: !!opts.forceFresh });
  }

  pushSnapshot(targetPeerId, snapshot, seq, tick) {
    return this._send({
      type: CLIENT_MSG.SNAPSHOT_PUSH,
      targetPeerId: targetPeerId || null,
      snapshot,
      seq,
      tick,
    });
  }

  sendChat(text) {
    return this._send({ type: CLIENT_MSG.CHAT_SEND, text: String(text || '') });
  }

  sendMapPing(x, y, text = '') {
    return this._send({
      type: CLIENT_MSG.MAP_PING,
      x: Number(x),
      y: Number(y),
      text: typeof text === 'string' ? text : String(text ?? ''),
    });
  }

  _handleServerMessage(msg) {
    switch (msg.type) {
      case SERVER_MSG.WELCOME:
        this._state.peerId = msg.peerId;
        break;
      case SERVER_MSG.ROOM_JOINED:
        this._state.roomCode = msg.code;
        this._state.isHost = !!msg.isHost;
        if (typeof msg.reconnectToken === 'string' && msg.reconnectToken) {
          this._state.reconnectToken = msg.reconnectToken;
          this._reconnectTokenRoom = msg.code;
        }
        this._applyRoom(msg.room);
        break;
      case SERVER_MSG.LOBBY_STATE:
        this._applyRoom(msg.room);
        break;
      case SERVER_MSG.GAME_STARTED:
        if (msg.config) this._state.config = { ...msg.config };
        if (Array.isArray(msg.players)) this._state.players = msg.players;
        if (Number.isFinite(msg.tick)) this._state.authoritativeTick = msg.tick;
        if (Number.isFinite(msg.seq)) this._state.lastSeq = msg.seq;
        if (Number.isFinite(msg.speed)) this._state.speed = msg.speed;
        if (msg.assignments && this._state.peerId && Object.prototype.hasOwnProperty.call(msg.assignments, this._state.peerId)) {
          this._state.companyId = msg.assignments[this._state.peerId];
        }
        if (this._state.room) this._state.room = { ...this._state.room, status: 'playing' };
        break;
      case SERVER_MSG.CMD_EXEC:
        if (Number.isFinite(msg.seq)) {
          const expectedSeq = this._state.lastSeq + 1;
          if (msg.seq > expectedSeq) {
            this._emit('seq_gap', {
              expectedSeq,
              receivedSeq: msg.seq,
              lastSeq: this._state.lastSeq,
              missingCount: msg.seq - expectedSeq,
              cmd: msg.cmd,
            });
          }
          if (msg.seq > this._state.lastSeq) this._state.lastSeq = msg.seq;
        }
        break;
      case SERVER_MSG.SPEED_SET:
        if (Number.isFinite(msg.speed)) this._state.speed = msg.speed;
        break;
      case SERVER_MSG.TICK_SYNC:
        if (msg.isHost && Number.isFinite(msg.tick) && msg.tick > this._state.authoritativeTick) {
          this._state.authoritativeTick = msg.tick;
        }
        if (msg.isHost && Number.isFinite(msg.speed)) {
          this._state.speed = msg.speed;
        }
        break;
      case SERVER_MSG.STATE_SNAPSHOT:
        if (Number.isFinite(msg.tick)) this._state.authoritativeTick = msg.tick;
        if (Number.isFinite(msg.seq)) this._state.lastSeq = msg.seq;
        if (Array.isArray(msg.cmdLog)) {
          for (const entry of msg.cmdLog) {
            if (entry && Number.isFinite(entry.seq) && entry.seq > this._state.lastSeq) {
              this._state.lastSeq = entry.seq;
            }
          }
        }
        if (Number.isFinite(msg.speed)) this._state.speed = msg.speed;
        if (msg.assignments && this._state.peerId && Object.prototype.hasOwnProperty.call(msg.assignments, this._state.peerId)) {
          this._state.companyId = msg.assignments[this._state.peerId];
        }
        break;
      case SERVER_MSG.MAP_PING:
        break;
      case SERVER_MSG.PONG:
        if (Number.isFinite(msg.t)) {
          this._state.rttMs = Math.max(0, Date.now() - msg.t);
        }
        break;
      default:
        break;
    }

    this._emit(msg.type, msg);
    this._emit('message', msg);
  }

  _applyRoom(room) {
    if (!room || typeof room !== 'object') return;
    this._state.room = room;
    this._state.roomCode = room.code || this._state.roomCode;
    this._state.hostId = room.hostId || null;
    this._state.isHost = !!this._state.peerId && room.hostId === this._state.peerId;
    this._state.config = room.config ? { ...room.config } : this._state.config;
    this._state.players = Array.isArray(room.players) ? room.players : [];
    if (Number.isFinite(room.speed)) this._state.speed = room.speed;
    if (Number.isFinite(room.authoritativeTick)) this._state.authoritativeTick = room.authoritativeTick;
    const me = this._state.players.find((p) => p.peerId === this._state.peerId);
    if (me) this._state.companyId = me.companyId ?? null;
  }

  _startPingTimer() {
    this._stopPingTimer();
    if (this._pingIntervalMs <= 0) return;
    this._pingTimer = setInterval(() => {
      this._send({ type: CLIENT_MSG.PING, t: Date.now() });
    }, this._pingIntervalMs);
    if (typeof this._pingTimer.unref === 'function') this._pingTimer.unref();
  }

  _stopPingTimer() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  _clearTimers() {
    this._stopPingTimer();
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  _scheduleReconnect() {
    if (this._manualClose || !this._wsUrl) return;
    if (this._reconnectAttempts >= this._maxReconnectAttempts) {
      this._state.status = 'disconnected';
      this._emit('reconnect_failed', this.getState());
      this._emit('status', this.getState());
      return;
    }
    const attempt = ++this._reconnectAttempts;
    const delay = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * (2 ** (attempt - 1)));
    this._state.status = 'reconnecting';
    this._emit('reconnecting', { attempt, delayMs: delay });
    this._emit('status', this.getState());

    const prevRoomCode = this._state.roomCode;
    this._reconnectTimer = setTimeout(async () => {
      this._reconnectTimer = null;
      if (this._manualClose) return;
      try {
        await this.connect(this._wsUrl);
        if (prevRoomCode) {
          this.joinRoom(prevRoomCode, this._lastPlayerProfile);
        }
        this._emit('reconnected', this.getState());
      } catch {
        this._scheduleReconnect();
      }
    }, delay);
    if (typeof this._reconnectTimer.unref === 'function') this._reconnectTimer.unref();
  }
}

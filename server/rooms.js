/**
 * Runtime-agnostic multiplayer RoomHub (works with both Node wsNode and Bun WebSockets).
 * Manages lobby rooms, host authority, deterministic command sequencing, snapshots, and chat.
 */
import { randomBytes } from 'node:crypto';
import { COMMAND_ALLOWLIST, HOST_ONLY_COMMANDS } from '../js/simulation/core/commandBus.js';

const BASE_TICKS_PER_SEC = 40;
const MAX_TICK_EXTRAPOLATION_MS = 2000;

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const MAX_PLAYERS_PER_ROOM = 8;
export const VALID_PLAY_MODES = new Set(['coop', 'competitive']);
export const VALID_GAME_MODES = new Set(['singularity', 'classic', 'city', 'republic', 'realistic_republic', 'nation']);
export const VALID_VICTORY_MODES = new Set(['sandbox', 'age5', 'age6', 'net_worth']);
const DEFAULT_IDLE_MS = 2 * 60 * 60 * 1000; // 2 hours
export const DEFAULT_MAX_ROOMS = 256;
const MAX_SNAPSHOT_LAG_TICKS = 200;
const DEFAULT_SPEED_COOLDOWN_MS = 300;
const MAX_CMD_LOG = 5000;
const PLAYER_COLOURS = ['#2b7fd9', '#d9482b', '#3aa35a', '#d99b2b', '#8c4cd9', '#2ba8a8', '#d94c8c', '#6c7a89'];

/** Generate a per-seat opaque reconnect token. */
function generateReconnectToken() {
  return randomBytes(16).toString('hex');
}

/** Generate a 6-character unambiguous room code. */
export function generateRoomCode(existing = null) {
  for (let attempt = 0; attempt < 64; attempt++) {
    const bytes = randomBytes(ROOM_CODE_LENGTH);
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
    }
    if (!existing || !existing.has(code)) return code;
  }
  throw new Error('Failed to allocate unique room code');
}

function sanitizeName(name, fallback = 'Player') {
  const s = typeof name === 'string' ? name.trim().slice(0, 32) : '';
  return s || fallback;
}

function sanitizeColour(colour, index = 0) {
  if (typeof colour === 'string' && /^#[0-9a-fA-F]{6}$/.test(colour.trim())) return colour.trim();
  return PLAYER_COLOURS[index % PLAYER_COLOURS.length];
}

function sanitizeConfig(src = {}, base = null) {
  const cur = base || {
    playMode: 'coop',
    gameMode: 'singularity',
    techDrivenAges: true,
    hostOnlySpeed: false,
    victoryMode: 'sandbox',
    victoryTarget: 5_000_000,
    seed: 1,
    mapSize: 112,
    startYear: 1950,
  };
  const next = { ...cur };
  const prevPlayMode = next.playMode;
  if (src && typeof src === 'object') {
    const requestedPlayMode = src.playMode ?? src.teamMode;
    if (VALID_PLAY_MODES.has(requestedPlayMode)) next.playMode = requestedPlayMode;
    if (VALID_GAME_MODES.has(src.gameMode)) next.gameMode = src.gameMode;
    if (typeof src.techDrivenAges === 'boolean') next.techDrivenAges = src.techDrivenAges;
    if (typeof src.hostOnlySpeed === 'boolean') {
      next.hostOnlySpeed = src.hostOnlySpeed;
    } else if (!base || next.playMode !== prevPlayMode || typeof next.hostOnlySpeed !== 'boolean') {
      next.hostOnlySpeed = next.playMode === 'competitive';
    }
    if (VALID_VICTORY_MODES.has(src.victoryMode)) next.victoryMode = src.victoryMode;
    if (Number.isFinite(src.victoryTarget)) {
      next.victoryTarget = Math.max(100_000, Math.min(1_000_000_000, Math.trunc(src.victoryTarget)));
    }
    if (Number.isFinite(src.seed)) next.seed = Math.trunc(src.seed);
    if (Number.isFinite(src.mapSize) && src.mapSize >= 32 && src.mapSize <= 512) next.mapSize = Math.trunc(src.mapSize);
    if (Number.isFinite(src.startYear) && src.startYear >= 1800 && src.startYear <= 2200) next.startYear = Math.trunc(src.startYear);
  } else if (typeof next.hostOnlySpeed !== 'boolean') {
    next.hostOnlySpeed = next.playMode === 'competitive';
  }
  if (!VALID_VICTORY_MODES.has(next.victoryMode)) next.victoryMode = 'sandbox';
  if (!Number.isFinite(next.victoryTarget)) next.victoryTarget = 5_000_000;
  return next;
}

export class RoomHub {
  /**
   * @param {{ maxIdleMs?: number, now?: () => number }} [opts]
   */
  constructor(opts = {}) {
    this.maxIdleMs = Number.isFinite(opts.maxIdleMs) ? opts.maxIdleMs : DEFAULT_IDLE_MS;
    this.maxRooms = Number.isFinite(opts.maxRooms) ? Math.max(1, Math.trunc(opts.maxRooms)) : DEFAULT_MAX_ROOMS;
    this.speedCooldownMs = Number.isFinite(opts.speedCooldownMs) ? Math.max(0, opts.speedCooldownMs) : DEFAULT_SPEED_COOLDOWN_MS;
    this.now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    /** @type {Map<string, { peer: any, roomCode: string|null }>} */
    this.peers = new Map();
    /** @type {Map<string, any>} */
    this.rooms = new Map();
    this._cleanupTimer = null;
  }

  /** Start periodic idle room cleanup (unref'd so it won't block shutdown). */
  startCleanupTimer(intervalMs = 5 * 60 * 1000) {
    if (this._cleanupTimer) return;
    this._cleanupTimer = setInterval(() => this.cleanupIdleRooms(), intervalMs);
    if (typeof this._cleanupTimer.unref === 'function') this._cleanupTimer.unref();
  }

  stopCleanupTimer() {
    if (this._cleanupTimer) {
      clearInterval(this._cleanupTimer);
      this._cleanupTimer = null;
    }
  }

  /** Register a connected peer (from wsNode or Bun WebSocket adapter). */
  addPeer(peer) {
    const rec = { peer, roomCode: null, lastSpeedReqAt: -Infinity };
    this.peers.set(peer.id, rec);
    peer.onMessage((raw) => this.handleMessage(peer.id, raw));
    peer.onClose(() => this.removePeer(peer.id));
    this._send(peer, { type: 'welcome', peerId: peer.id, serverTime: this.now() });
  }

  /** Disconnect and clean up a peer. */
  removePeer(peerId) {
    const rec = this.peers.get(peerId);
    if (!rec) return;
    if (rec.roomCode) this._leaveRoom(peerId);
    this.peers.delete(peerId);
  }

  /** Public summary for GET /api/rooms/:code. */
  getRoomSummary(code) {
    const norm = String(code || '').trim().toUpperCase();
    const room = this.rooms.get(norm);
    if (!room) return null;
    return {
      exists: true,
      code: room.code,
      status: room.status,
      hostId: room.hostId,
      playerCount: room.players.size,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      config: { ...room.config },
      authoritativeTick: room.authoritativeTick,
      speed: room.speed,
    };
  }

  /** Clean up empty or idle rooms. Returns count removed. */
  cleanupIdleRooms(maxIdleMs = this.maxIdleMs) {
    const cutoff = this.now() - maxIdleMs;
    let removed = 0;
    for (const [code, room] of this.rooms.entries()) {
      if (room.players.size === 0 || room.lastActivity < cutoff) {
        for (const pid of room.players.keys()) {
          const rec = this.peers.get(pid);
          if (rec) {
            rec.roomCode = null;
            this._sendError(rec.peer, 'ROOM_CLOSED', 'Room closed due to inactivity');
          }
        }
        this.rooms.delete(code);
        removed++;
      }
    }
    return removed;
  }

  /** Parse and route a wire message from peerId. */
  handleMessage(peerId, raw) {
    const rec = this.peers.get(peerId);
    if (!rec) return;
    let msg;
    try {
      msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      this._sendError(rec.peer, 'BAD_JSON', 'Malformed JSON message');
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      this._sendError(rec.peer, 'BAD_MESSAGE', 'Missing message type');
      return;
    }

    switch (msg.type) {
      case 'ping':
        this._send(rec.peer, { type: 'pong', t: msg.t ?? null, serverTime: this.now() });
        return;
      case 'room_create':
        this._onRoomCreate(rec, msg);
        return;
      case 'room_join':
        this._onRoomJoin(rec, msg);
        return;
      case 'room_leave':
        this._leaveRoom(peerId, true);
        return;
      case 'player_update':
        this._onPlayerUpdate(rec, msg);
        return;
      case 'room_config':
        this._onRoomConfig(rec, msg);
        return;
      case 'game_start_snapshot':
        this._onGameStartSnapshot(rec, msg);
        return;
      case 'cmd_submit':
        this._onCmdSubmit(rec, msg);
        return;
      case 'speed_req':
        this._onSpeedReq(rec, msg);
        return;
      case 'tick_sync':
        this._onTickSync(rec, msg);
        return;
      case 'snapshot_req':
        this._onSnapshotReq(rec, msg);
        return;
      case 'snapshot_push':
        this._onSnapshotPush(rec, msg);
        return;
      case 'chat_send':
        this._onChatSend(rec, msg);
        return;
      case 'map_ping':
        this._onMapPing(rec, msg);
        return;
      default:
        this._sendError(rec.peer, 'UNKNOWN_TYPE', `Unknown message type: ${msg.type}`);
    }
  }

  _send(peer, payload) {
    try {
      peer.send(JSON.stringify(payload));
    } catch {}
  }

  _sendError(peer, code, message) {
    this._send(peer, { type: 'error', code, message });
  }

  _broadcast(room, payload, excludePeerId = null) {
    const str = JSON.stringify(payload);
    for (const pid of room.players.keys()) {
      if (excludePeerId && pid === excludePeerId) continue;
      const rec = this.peers.get(pid);
      if (rec) {
        try { rec.peer.send(str); } catch {}
      }
    }
  }

  _serializePlayers(room) {
    const out = [];
    for (const p of room.players.values()) {
      out.push({
        peerId: p.peerId,
        name: p.name,
        colour: p.colour,
        ready: !!p.ready,
        companyId: p.companyId ?? null,
        isHost: p.peerId === room.hostId,
        connected: p.connected !== false,
      });
    }
    return out;
  }

  _needsFreshSnapshot(room) {
    if (room.lastSnapshot == null) return true;
    if ((room.authoritativeTick - room.snapshotTick) > MAX_SNAPSHOT_LAG_TICKS) return true;
    if (room.nextSeq > room.snapshotSeq) {
      const oldestSeq = room.cmdLog.length > 0 ? room.cmdLog[0].seq : null;
      if (oldestSeq === null || oldestSeq > room.snapshotSeq + 1) return true;
    }
    return false;
  }

  _getAssignments(room) {
    const out = {};
    for (const [pid, p] of room.players.entries()) {
      out[pid] = p.companyId ?? null;
    }
    return out;
  }

  _serializeRoom(room) {
    return {
      code: room.code,
      status: room.status,
      hostId: room.hostId,
      playMode: room.config.playMode,
      victoryMode: room.config.victoryMode,
      victoryTarget: room.config.victoryTarget,
      config: { ...room.config },
      players: this._serializePlayers(room),
      speed: room.speed,
      authoritativeTick: room.authoritativeTick,
      nextSeq: room.nextSeq,
    };
  }

  _broadcastLobbyState(room) {
    this._broadcast(room, {
      type: 'lobby_state',
      room: this._serializeRoom(room),
    });
  }

  _onRoomCreate(rec, msg) {
    const peerId = rec.peer.id;
    if (rec.roomCode) this._leaveRoom(peerId, true);

    if (this.rooms.size >= this.maxRooms) {
      this.cleanupIdleRooms();
      if (this.rooms.size >= this.maxRooms) {
        this._sendError(rec.peer, 'MAX_ROOMS_REACHED', 'Server room limit reached');
        return;
      }
    }

    const code = generateRoomCode(this.rooms);
    const now = this.now();
    const config = sanitizeConfig(msg.config || msg);
    const player = {
      peerId,
      name: sanitizeName(msg.name, 'Host'),
      colour: sanitizeColour(msg.colour, 0),
      ready: true,
      companyId: null,
      connected: true,
      reconnectToken: generateReconnectToken(),
      connectedAt: now,
    };

    const room = {
      code,
      createdAt: now,
      lastActivity: now,
      status: 'lobby',
      hostId: peerId,
      config,
      players: new Map([[peerId, player]]),
      speed: 1,
      nextSeq: 0,
      authoritativeTick: 0,
      lastTickSyncAt: now,
      cmdLog: [],
      lastSnapshot: null,
      snapshotSeq: 0,
      snapshotTick: 0,
    };

    this.rooms.set(code, room);
    rec.roomCode = code;

    this._send(rec.peer, {
      type: 'room_joined',
      code,
      peerId,
      isHost: true,
      reconnectToken: player.reconnectToken,
      room: this._serializeRoom(room),
    });
    this._broadcastLobbyState(room);
  }

  _onRoomJoin(rec, msg) {
    const peerId = rec.peer.id;
    const code = String(msg.code || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      this._sendError(rec.peer, 'ROOM_NOT_FOUND', `Room ${code || '(empty)'} not found`);
      return;
    }

    let reclaimedKey = null;
    let existing = room.players.get(peerId) || null;
    if (!existing && typeof msg.reconnectToken === 'string' && msg.reconnectToken.trim()) {
      const tok = msg.reconnectToken.trim();
      for (const [oldPid, p] of room.players.entries()) {
        if (p.reconnectToken === tok) {
          reclaimedKey = oldPid;
          existing = p;
          break;
        }
      }
    }

    if (room.players.size >= MAX_PLAYERS_PER_ROOM && !existing) {
      this._sendError(rec.peer, 'ROOM_FULL', 'Room is full');
      return;
    }

    if (rec.roomCode && rec.roomCode !== code) this._leaveRoom(peerId, true);

    const now = this.now();
    room.lastActivity = now;
    const idx = room.players.size;
    let player;
    if (existing) {
      if (reclaimedKey !== null && reclaimedKey !== peerId) {
        room.players.delete(reclaimedKey);
        if (room.hostId === reclaimedKey) room.hostId = peerId;
      }
      player = existing;
      player.peerId = peerId;
      player.connected = true;
      player.connectedAt = now;
      if (msg.name) player.name = sanitizeName(msg.name, player.name);
      if (msg.colour) player.colour = sanitizeColour(msg.colour, idx);
    } else {
      player = {
        peerId,
        name: sanitizeName(msg.name, `Player ${idx + 1}`),
        colour: sanitizeColour(msg.colour, idx),
        ready: false,
        companyId: null,
        connected: true,
        reconnectToken: generateReconnectToken(),
        connectedAt: now,
      };
    }
    room.players.set(peerId, player);
    rec.roomCode = code;

    this._send(rec.peer, {
      type: 'room_joined',
      code,
      peerId,
      isHost: room.hostId === peerId,
      reconnectToken: player.reconnectToken,
      room: this._serializeRoom(room),
    });
    this._broadcastLobbyState(room);

    // Late joiner / reconnecting catch-up when game is already running
    if (room.status === 'playing') {
      const needsFresh = this._needsFreshSnapshot(room);
      if (!needsFresh && room.lastSnapshot != null) {
        this._send(rec.peer, {
          type: 'state_snapshot',
          snapshot: room.lastSnapshot,
          seq: room.snapshotSeq,
          tick: room.snapshotTick,
          speed: room.speed,
          assignments: this._getAssignments(room),
          cmdLog: room.cmdLog.filter((c) => c.seq > room.snapshotSeq),
        });
      } else {
        const hostRec = this.peers.get(room.hostId);
        if (hostRec && room.hostId !== peerId) {
          this._send(hostRec.peer, { type: 'snapshot_req', targetPeerId: peerId });
        } else if (room.lastSnapshot != null) {
          this._send(rec.peer, {
            type: 'state_snapshot',
            snapshot: room.lastSnapshot,
            seq: room.snapshotSeq,
            tick: room.snapshotTick,
            speed: room.speed,
            assignments: this._getAssignments(room),
            cmdLog: room.cmdLog.filter((c) => c.seq > room.snapshotSeq),
          });
        }
      }
    }
  }

  _leaveRoom(peerId, explicit = false) {
    const rec = this.peers.get(peerId);
    if (!rec || !rec.roomCode) return;
    const code = rec.roomCode;
    rec.roomCode = null;
    const room = this.rooms.get(code);
    if (!room) return;

    const player = room.players.get(peerId);
    const preserveSeat = (
      !explicit &&
      room.status === 'playing' &&
      room.config.playMode === 'competitive' &&
      player &&
      player.companyId != null
    );
    if (preserveSeat) {
      player.connected = false;
    } else {
      room.players.delete(peerId);
    }
    room.lastActivity = this.now();

    if (room.players.size === 0) {
      this.rooms.delete(code);
      return;
    }

    if (room.hostId === peerId) {
      let nextHost = null;
      for (const [pid, p] of room.players.entries()) {
        if (p.connected !== false) {
          nextHost = pid;
          break;
        }
      }
      if (nextHost) room.hostId = nextHost;
    }
    this._broadcastLobbyState(room);
  }

  _requireRoom(rec) {
    if (!rec.roomCode) {
      this._sendError(rec.peer, 'NOT_IN_ROOM', 'Join or create a room first');
      return null;
    }
    const room = this.rooms.get(rec.roomCode);
    if (!room) {
      rec.roomCode = null;
      this._sendError(rec.peer, 'ROOM_NOT_FOUND', 'Room no longer exists');
      return null;
    }
    return room;
  }

  _onPlayerUpdate(rec, msg) {
    const room = this._requireRoom(rec);
    if (!room) return;
    const p = room.players.get(rec.peer.id);
    if (!p) return;
    if (typeof msg.name === 'string') p.name = sanitizeName(msg.name, p.name);
    if (typeof msg.colour === 'string') p.colour = sanitizeColour(msg.colour, 0);
    if (typeof msg.ready === 'boolean') p.ready = msg.ready;
    room.lastActivity = this.now();
    this._broadcastLobbyState(room);
  }

  _onRoomConfig(rec, msg) {
    const room = this._requireRoom(rec);
    if (!room) return;
    if (room.hostId !== rec.peer.id) {
      this._sendError(rec.peer, 'NOT_HOST', 'Only the host can change room configuration');
      return;
    }
    room.config = sanitizeConfig(msg.config || msg, room.config);
    room.lastActivity = this.now();
    this._broadcastLobbyState(room);
  }

  _onGameStartSnapshot(rec, msg) {
    const room = this._requireRoom(rec);
    if (!room) return;
    if (room.hostId !== rec.peer.id) {
      this._sendError(rec.peer, 'NOT_HOST', 'Only the host can start the game');
      return;
    }
    if (msg.snapshot === undefined || msg.snapshot === null) {
      this._sendError(rec.peer, 'MISSING_SNAPSHOT', 'game_start_snapshot requires snapshot');
      return;
    }

    const now = this.now();
    room.status = 'playing';
    room.lastSnapshot = msg.snapshot;
    room.snapshotSeq = 0;
    room.snapshotTick = Number.isFinite(msg.tick) ? Math.max(0, Math.trunc(msg.tick)) : 0;
    room.authoritativeTick = room.snapshotTick;
    room.lastTickSyncAt = now;
    room.nextSeq = 0;
    room.cmdLog = [];
    room.lastActivity = now;

    if (msg.assignments && typeof msg.assignments === 'object') {
      for (const [pid, cid] of Object.entries(msg.assignments)) {
        const p = room.players.get(pid);
        if (p) p.companyId = cid ?? null;
      }
    }

    this._broadcast(room, {
      type: 'game_started',
      code: room.code,
      config: { ...room.config },
      tick: room.snapshotTick,
      seq: 0,
      speed: room.speed,
      snapshot: room.lastSnapshot,
      assignments: this._getAssignments(room),
      players: this._serializePlayers(room),
    });
  }

  _onCmdSubmit(rec, msg) {
    const room = this._requireRoom(rec);
    if (!room) return;
    if (room.status !== 'playing') {
      this._sendError(rec.peer, 'GAME_NOT_STARTED', 'Game has not started yet');
      return;
    }
    const cmd = typeof msg.cmd === 'string' ? msg.cmd.trim() : '';
    if (!cmd) {
      this._sendError(rec.peer, 'INVALID_CMD', 'Missing command name');
      return;
    }
    if (!COMMAND_ALLOWLIST.has(cmd)) {
      this._sendError(rec.peer, 'UNKNOWN_CMD', `Disallowed or unknown command: ${cmd}`);
      return;
    }

    const peerId = rec.peer.id;
    const player = room.players.get(peerId);
    if (!player) return;

    if (HOST_ONLY_COMMANDS.has(cmd) && peerId !== room.hostId) {
      this._sendError(rec.peer, 'HOST_ONLY_CMD', `Host-only command: ${cmd}`);
      return;
    }

    let companyId = null;
    if (room.config.playMode === 'competitive') {
      const assigned = player.companyId ?? null;
      if (assigned === null && peerId !== room.hostId) {
        this._sendError(rec.peer, 'SPECTATOR_CANNOT_ACT', 'Spectators cannot submit commands in competitive mode');
        return;
      }
      if (msg.companyId !== undefined && msg.companyId !== assigned) {
        this._sendError(rec.peer, 'UNAUTHORIZED_COMPANY', 'Cannot submit commands for another company');
        return;
      }
      companyId = assigned;
    } else {
      // Co-op: everyone controls the shared primary company (null) unless host explicitly assigned otherwise
      if (msg.companyId !== undefined && msg.companyId !== null && msg.companyId !== (player.companyId ?? null)) {
        this._sendError(rec.peer, 'UNAUTHORIZED_COMPANY', 'Cannot submit commands for another company');
        return;
      }
      companyId = player.companyId ?? null;
    }

    const now = this.now();
    const seq = ++room.nextSeq;
    const speed = Number.isFinite(room.speed) ? Math.max(0, room.speed) : 1;
    const elapsedMs = Number.isFinite(room.lastTickSyncAt)
      ? Math.min(Math.max(0, now - room.lastTickSyncAt), MAX_TICK_EXTRAPOLATION_MS)
      : 0;
    const projectedElapsedTicks = speed > 0 ? Math.floor((elapsedMs / 1000) * BASE_TICKS_PER_SEC * speed) : 0;
    const projectedHostTick = room.authoritativeTick + projectedElapsedTicks;
    const effSpeed = speed || 1;
    const leadTicks = Math.max(4, Math.ceil(effSpeed * (effSpeed > 4 ? 20 : 16)));
    const execTick = Math.max(projectedHostTick + leadTicks, 1);
    const entry = {
      type: 'cmd_exec',
      seq,
      execTick,
      peerId,
      companyId,
      cmd,
      args: Array.isArray(msg.args) ? msg.args : [],
    };
    room.cmdLog.push(entry);
    if (room.cmdLog.length > MAX_CMD_LOG) {
      room.cmdLog.splice(0, room.cmdLog.length - MAX_CMD_LOG);
    }
    room.lastActivity = now;
    this._broadcast(room, entry);
  }

  _onSpeedReq(rec, msg) {
    const room = this._requireRoom(rec);
    if (!room) return;
    if (room.config.hostOnlySpeed && room.hostId !== rec.peer.id) {
      this._sendError(rec.peer, 'HOST_ONLY_SPEED', 'Only the host can change game speed in this room');
      return;
    }
    const spd = Number(msg.speed);
    if (!Number.isFinite(spd) || spd < 0 || spd > 16) {
      this._sendError(rec.peer, 'INVALID_SPEED', 'Invalid speed value');
      return;
    }
    const now = this.now();
    if (now - (rec.lastSpeedReqAt ?? -Infinity) < this.speedCooldownMs) {
      this._sendError(rec.peer, 'SPEED_COOLDOWN', 'Speed changes are rate-limited; try again shortly');
      return;
    }
    rec.lastSpeedReqAt = now;
    room.speed = spd;
    room.lastActivity = now;
    this._broadcast(room, { type: 'speed_set', speed: room.speed, byPeerId: rec.peer.id });
  }

  _onTickSync(rec, msg) {
    const room = this._requireRoom(rec);
    if (!room) return;
    const now = this.now();
    const isHost = rec.peer.id === room.hostId;
    const tick = Number.isFinite(msg.tick) ? Math.max(0, Math.trunc(msg.tick)) : room.authoritativeTick;
    if (isHost) {
      if (tick > room.authoritativeTick) {
        room.authoritativeTick = tick;
      }
      room.lastTickSyncAt = now;
    }
    if (isHost && Number.isFinite(msg.speed) && msg.speed >= 0 && msg.speed <= 16) {
      room.speed = msg.speed;
    }
    room.lastActivity = now;
    const payload = {
      type: 'tick_sync',
      tick,
      checksum: msg.checksum ?? null,
      seq: Number.isFinite(msg.seq) ? msg.seq : room.nextSeq,
      fromPeerId: rec.peer.id,
      isHost,
    };
    if (isHost) payload.speed = room.speed;
    this._broadcast(room, payload, rec.peer.id);
  }

  _onSnapshotReq(rec, msg) {
    const room = this._requireRoom(rec);
    if (!room) return;
    room.lastActivity = this.now();
    const forceFresh = !!(msg && msg.forceFresh) || this._needsFreshSnapshot(room);
    if (!forceFresh && room.lastSnapshot != null) {
      this._send(rec.peer, {
        type: 'state_snapshot',
        snapshot: room.lastSnapshot,
        seq: room.snapshotSeq,
        tick: room.snapshotTick,
        speed: room.speed,
        assignments: this._getAssignments(room),
        cmdLog: room.cmdLog.filter((c) => c.seq > room.snapshotSeq),
      });
      return;
    }
    const hostRec = this.peers.get(room.hostId);
    if (hostRec) {
      this._send(hostRec.peer, { type: 'snapshot_req', targetPeerId: rec.peer.id });
    }
  }

  _onSnapshotPush(rec, msg) {
    const room = this._requireRoom(rec);
    if (!room) return;
    if (room.hostId !== rec.peer.id) {
      this._sendError(rec.peer, 'NOT_HOST', 'Only the host can push snapshots');
      return;
    }
    if (msg.snapshot === undefined || msg.snapshot === null) {
      this._sendError(rec.peer, 'MISSING_SNAPSHOT', 'snapshot_push requires snapshot');
      return;
    }
    const now = this.now();
    room.lastSnapshot = msg.snapshot;
    room.snapshotSeq = Number.isFinite(msg.seq) ? Math.trunc(msg.seq) : room.nextSeq;
    room.snapshotTick = Number.isFinite(msg.tick) ? Math.max(0, Math.trunc(msg.tick)) : room.authoritativeTick;
    if (room.snapshotTick > room.authoritativeTick) room.authoritativeTick = room.snapshotTick;
    room.lastTickSyncAt = now;
    room.lastActivity = now;

    const payload = {
      type: 'state_snapshot',
      snapshot: room.lastSnapshot,
      seq: room.snapshotSeq,
      tick: room.snapshotTick,
      speed: room.speed,
      assignments: this._getAssignments(room),
      cmdLog: room.cmdLog.filter((c) => c.seq > room.snapshotSeq),
    };

    if (msg.targetPeerId && room.players.has(msg.targetPeerId)) {
      const targetRec = this.peers.get(msg.targetPeerId);
      if (targetRec) this._send(targetRec.peer, payload);
    } else {
      this._broadcast(room, payload, rec.peer.id);
    }
  }

  _onChatSend(rec, msg) {
    const room = this._requireRoom(rec);
    if (!room) return;
    const p = room.players.get(rec.peer.id);
    if (!p) return;
    const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 500) : '';
    if (!text) return;
    room.lastActivity = this.now();
    this._broadcast(room, {
      type: 'chat_msg',
      peerId: p.peerId,
      name: p.name,
      colour: p.colour,
      text,
      at: this.now(),
    });
  }

  _onMapPing(rec, msg) {
    const room = this._requireRoom(rec);
    if (!room) return;
    const p = room.players.get(rec.peer.id);
    if (!p) return;
    const x = Number(msg.x);
    const y = Number(msg.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      this._sendError(rec.peer, 'INVALID_MAP_PING', 'map_ping requires finite x and y coordinates');
      return;
    }
    const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 120) : '';
    room.lastActivity = this.now();
    this._broadcast(room, {
      type: 'map_ping',
      peerId: p.peerId,
      playerName: p.name,
      colour: p.colour,
      x,
      y,
      text,
    });
  }
}

/**
 * Multiplayer Session Controller & Top-Bar HUD Pill (Wave 7 Track D).
 *
 * - `createMultiplayerController(app)` manages the NetClient lifecycle, deterministic
 *   command interception/execution queue (`onBeforeStep`), host tick pacing (`getMaxTick`),
 *   250ms host `tick_sync` broadcast, guest checksum drift auto-resync, snapshot push/load,
 *   and chat/activity log.
 * - `installMultiplayerInterceptor(app)` wraps serializable mutating methods on `app.game`
 *   so committed local calls validate via dry-run (when supported) and submit over the network.
 * - `createMpHud(app, container)` mounts the compact top-bar Multiplayer HUD pill.
 */
import { NetClient } from '../net/netClient.js';
import { buildInviteUrl, buildWsUrl, SERVER_MSG } from '../net/protocol.js';
import { parseState, serializeState } from '../simulation/save.js';
import { flushMultiCoreWorkers } from '../simulation/tick.js';
import { saveHeld } from '../simulation/saveHold.js';
import { companyById } from '../simulation/owner.js';
import { DEFAULT_PLAYER_COLOUR } from '../simulation/companyColour.js';
import { COMMAND_ALLOWLIST, COMMAND_OPTS_INDEX, withCompanyContext } from '../simulation/commandBus.js';
import { TECH_BY_ID } from '../config/techTree.js';
import { getCurrentTechAge } from '../simulation/techTree.js';
import { play } from '../audio/sfx.js';
import { el, setText } from './dom.js';
import { money } from './format.js';

const TICK_SYNC_MS = 250;
const RESYNC_COOLDOWN_MS = 5000;
const MAX_CHAT_LOG = 200;
const GUEST_MAX_LAG_TICKS = 160;

/** Serializable mutating methods on `Game` intercepted during active multiplayer sessions (derived from COMMAND_ALLOWLIST). */
export const MP_INTERCEPT_COMMANDS = Object.freeze(Array.from(COMMAND_ALLOWLIST));

/**
 * Subset of commands verified to honor `opts.dryRun === true` without mutating game state.
 * For these, local dry-run runs synchronously before network submission for instant error feedback.
 */
const DRY_RUN_SUPPORTED = new Set([
  'buildRail', 'buildTunnel', 'buildRoadTunnel', 'buildRoadBridge', 'buildLandBridge', 'buildViaduct',
  'buildTram', 'buildRoad', 'buildRoadGrid', 'buildRailPath', 'buildTwinRailPath', 'buildRoadPath',
  'placeRctPiece', 'pasteBlueprint', 'demolish', 'convertRail', 'convertRoad',
  'buildSignal', 'buildSignalRun', 'buildSignalSection', 'toggleOneWay', 'cycleSignalType',
  'flipSignal', 'removeSignal', 'convertSignal',
  'upgradeHighway', 'buildRoundabout', 'buildRoundaboutSized', 'buildSpiralRoundabout',
  'buildInterchange', 'buildCloverleafInterchange', 'buildTrumpetInterchange',
  'adjustRoadLanes', 'addRoadLane', 'removeRoadLane', 'setIntersectionControl',
  'terraform', 'water', 'foundTown', 'fundIndustry', 'buildHQ', 'buildObject',
  'placeSign', 'editSign', 'deleteSign', 'moveSign',
  'buildRailStation', 'buildRoadStop', 'buildDepot', 'buildAirport', 'buildDock',
  'buildShipDepot', 'buildBuoy', 'buildRailWaypoint', 'buildRoadWaypoint',
  'buildCanal', 'buildLock',
  'renameStation', 'moveStationSign', 'setAirportClosed', 'renameDepot', 'renameWaypoint',
  'buyVehicle', 'setOrders', 'modifyOrder', 'skipToOrder', 'startVehicle', 'stopVehicle',
  'sendToDepot', 'sendForService', 'massSendToDepot', 'sellVehicle', 'reverseVehicle',
  'forceTrainProceed', 'turnRoadVehicle', 'massStartStop', 'renameVehicle',
  'cloneVehicle', 'refitVehicle', 'addWagons', 'removeWagons', 'addWagonModel',
  'addEngine', 'removeEngine', 'sellWagon', 'moveWagon', 'reorderWagon',
  'unshareOrders', 'copyOrders', 'clearOrderBackup', 'setServiceInterval',
  'setOrderStop', 'setOrderStopAt', 'setOrderTimetable', 'changeOrderTimes',
  'setTimetableAutofill', 'resetLateness', 'setTimetableStart', 'spreadTimetableStart',
  'createGroup', 'renameGroup', 'deleteGroup', 'alterGroupParent',
  'setGroupColour', 'setGroupFlag', 'setTypeColour', 'setVehicleColour',
  'addVehicleToGroup', 'addSharedVehiclesToGroup',
  'setAutoreplace', 'setAutoreplaceWhenOld', 'setGroupAutoreplace',
  'clearGroupAutoreplace', 'setGroupAutoreplaceWhenOld', 'setGroupAutorenew',
  'setGroupKeepLength', 'massAutoreplace',
  'renameCompany', 'renamePresident', 'setCompanyManagerFace', 'renameEngine',
  'renameTown', 'setTownText', 'setIndustryText', 'townAction', 'setEngineHidden',
  'placeCityBuilding',
]);

/** Default WebSocket URL (respects `?ws=` query override, else same-origin `/ws`). */
export function defaultWsUrl() {
  if (typeof location !== 'undefined') {
    const override = new URLSearchParams(location.search).get('ws');
    if (override) return override;
  }
  return typeof buildWsUrl === 'function' ? buildWsUrl() : 'ws://localhost:5173/ws';
}

/** Check whether a value is a plain object (suitable as an `opts` bag). */
function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

/** Safely clone command arguments into JSON-serializable values. */
function cloneArgs(args) {
  try {
    return JSON.parse(JSON.stringify(args));
  } catch {
    return args.slice();
  }
}

/** Check if any argument carries `dryRun: true`. */
function isDryRunCall(args) {
  if (!args.length) return false;
  const last = args[args.length - 1];
  return !!(last && typeof last === 'object' && last.dryRun === true);
}

/** Build a dry-run argument list using COMMAND_OPTS_INDEX[name] with dryRun and optional owner injection. */
function buildDryRunArgs(name, fn, args, localId) {
  const out = args.slice();
  const ownerPatch = localId != null ? { owner: localId } : {};
  const optsIdx = COMMAND_OPTS_INDEX[name];
  if (typeof optsIdx === 'number' && optsIdx >= 0) {
    while (out.length <= optsIdx) out.push(undefined);
    const existing = out[optsIdx];
    out[optsIdx] = { ...(isPlainObject(existing) ? existing : {}), dryRun: true, ...ownerPatch };
    return out;
  }
  const lastIdx = out.length - 1;
  if (lastIdx >= 0 && isPlainObject(out[lastIdx])) {
    out[lastIdx] = { ...out[lastIdx], dryRun: true, ...ownerPatch };
    return out;
  }
  const arity = typeof fn.length === 'number' && fn.length > 0 ? fn.length : out.length + 1;
  const fallbackIdx = Math.max(out.length, arity - 1);
  while (out.length < fallbackIdx) out.push(undefined);
  out[fallbackIdx] = { dryRun: true, ...ownerPatch };
  return out;
}

/**
 * Wrap serializable mutating methods on `app.game` so committed calls during an active
 * multiplayer session validate locally via dry-run and submit through `netClient`.
 * @param {import('./app.js').App} app
 */
export function installMultiplayerInterceptor(app) {
  const game = app && app.game;
  if (!game) return;
  if (!game.__mpOriginals) game.__mpOriginals = Object.create(null);

  for (const name of MP_INTERCEPT_COMMANDS) {
    const fn = game[name];
    if (typeof fn !== 'function' || fn.__mpWrapped) continue;
    game.__mpOriginals[name] = fn;

    const wrapped = function (...args) {
      const mp = app.mp;
      // Outside an active multiplayer game, or while applying authoritative remote commands,
      // or during dry-run previews: execute directly against local game state.
      if (!mp || !mp.isActiveGame() || mp._applyingRemote || isDryRunCall(args)) {
        return fn.apply(this, args);
      }

      // Local dry-run validation for instant error feedback before submitting to server.
      let dryCost = 0;
      if (DRY_RUN_SUPPORTED.has(name)) {
        const st = this.state;
        const localId = app.localCompanyId ?? null;
        let dryRes = null;
        try {
          const dryArgs = buildDryRunArgs(name, fn, args, localId);
          dryRes = st
            ? withCompanyContext(st, localId, () => fn.apply(this, dryArgs))
            : fn.apply(this, dryArgs);
        } catch (err) {
          dryRes = { ok: false, error: err && err.message ? err.message : String(err) };
        }
        if (dryRes && dryRes.ok === false) return dryRes;
        if (dryRes && typeof dryRes.cost === 'number') dryCost = dryRes.cost;
      }

      mp.submitCommand(name, cloneArgs(args), app.localCompanyId ?? null);
      return { ok: true, pending: true, cost: dryCost };
    };

    wrapped.__mpWrapped = true;
    wrapped.__mpOriginal = fn;
    game[name] = wrapped;
  }
}

/** Copy text to clipboard with execCommand fallback. */
async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Create the Multiplayer Session Controller and attach it to `app`.
 * @param {import('./app.js').App} app
 */
export function createMultiplayerController(app) {
  const netClient = new NetClient();

  /** @type {Map<number, Array<{seq:number, cmd:string, args:any[], companyId:number|null, peerId?:string}>>} */
  const pendingCmds = new Map();
  /** @type {Array<{id:number, kind:'chat'|'system'|'map_ping', sender?:string, colour?:string, text:string, x?:number, y?:number, ts:number}>} */
  const chatLog = [];
  /** @type {Set<()=>void>} */
  const listeners = new Set();

  let chatSeq = 1;
  let unreadChat = 0;
  let inGame = false;
  let hostTick = null;
  let lastSeq = 0;
  let resyncPending = false;
  let lastResyncAt = 0;
  let tickSyncTimer = null;
  let lastError = '';
  let connecting = false;
  let connectPromise = null;
  let unsubVictory = null;
  let lastVictoryKey = null;
  let victoryBannerDismissed = false;

  const unbindVictoryListener = () => {
    if (typeof unsubVictory === 'function') {
      try { unsubVictory(); } catch { /* ignore */ }
      unsubVictory = null;
    }
  };

  const handleMpVictory = (winner) => {
    if (!winner) return;
    const key = `${winner.companyId ?? 'host'}:${winner.tick ?? ''}:${winner.mode ?? ''}`;
    if (key === lastVictoryKey) return;
    lastVictoryKey = key;
    const wName = winner.name || 'Player';
    const reason = winner.reason ? ` — ${winner.reason}` : '';
    play('click');
    pushSystem(`🏆 ${wName} won the match!${reason}`);
    app.toast(`🏆 ${wName} wins!${reason}`, 'good');
    if (!victoryBannerDismissed) app.mpHud?.showVictoryBanner?.(winner);
    app.open?.('mpScoreboard');
    notify();
  };

  const bindVictoryListener = () => {
    unbindVictoryListener();
    if (app.game && typeof app.game.on === 'function') {
      unsubVictory = app.game.on('mpVictory', handleMpVictory);
    }
  };

  const notify = () => {
    for (const fn of listeners) {
      try { fn(); } catch { /* ignore subscriber errors */ }
    }
    if (app.mpHud && typeof app.mpHud.update === 'function') app.mpHud.update();
  };

  const pushChat = (entry) => {
    chatLog.push({ id: chatSeq++, ts: Date.now(), ...entry });
    if (chatLog.length > MAX_CHAT_LOG) chatLog.splice(0, chatLog.length - MAX_CHAT_LOG);
    const chatOpen = !!(app.wm && app.wm.windows && app.wm.windows.has('mpChat'));
    if (!chatOpen && (entry.kind === 'chat' || entry.kind === 'map_ping')) unreadChat++;
    notify();
  };

  const pushSystem = (text) => pushChat({ kind: 'system', text });

  const getNetState = () => {
    try {
      return (typeof netClient.getState === 'function' ? netClient.getState() : null) || {};
    } catch {
      return {};
    }
  };

  const getRoomCode = () => {
    const s = getNetState();
    return s.roomCode || s.code || null;
  };

  const isHost = () => {
    const s = getNetState();
    if (typeof s.isHost === 'boolean') return s.isHost;
    return !!(s.hostId && s.peerId && s.hostId === s.peerId);
  };

  const isConnectedToRoom = () => !!getRoomCode();

  const isActiveGame = () => !!(inGame && isConnectedToRoom());

  const isGuest = () => !!(isConnectedToRoom() && !isHost());

  const stopTickSync = () => {
    if (tickSyncTimer != null) {
      clearInterval(tickSyncTimer);
      tickSyncTimer = null;
    }
  };

  const startTickSync = () => {
    stopTickSync();
    if (!isHost()) return;
    tickSyncTimer = setInterval(() => {
      if (!inGame || !isHost() || !app.game) return;
      const st = app.game.state;
      const checksum = typeof app.game.stateChecksum === 'function' ? app.game.stateChecksum() : 0;
      netClient.sendTickSync({
        tick: st.tick,
        checksum,
        seq: lastSeq,
        speed: app.speed,
      });
    }, TICK_SYNC_MS);
  };

  const applyRemoteSpeed = (speed) => {
    const s = Number.isFinite(speed) ? Math.max(0, speed) : 0;
    if (typeof app.setSpeed === 'function') app.setSpeed(s, { fromNetwork: true });
    else app.speed = s;
  };

  const resolveLocalCompanyId = (assignments) => {
    const s = getNetState();
    const myId = s.peerId || s.clientId || s.id;
    if (!assignments || !myId) return null;
    if (Array.isArray(assignments)) {
      const hit = assignments.find((a) => a && (a.peerId === myId || a.id === myId));
      return hit ? (hit.companyId ?? null) : null;
    }
    if (typeof assignments === 'object' && Object.prototype.hasOwnProperty.call(assignments, myId)) {
      return assignments[myId] ?? null;
    }
    return null;
  };

  const loadGameFromSnapshot = async (snapshot, opts = {}) => {
    const raw = typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot);
    let game;
    if (typeof app.loadSnapshot === 'function') {
      game = await app.loadSnapshot(raw, opts);
    } else {
      const state = parseState(raw);
      game = new app.GameClass(state);
      app.setGame(game);
    }
    installMultiplayerInterceptor(app);
    bindVictoryListener();
    return game;
  };

  const playerNameById = (peerId) => {
    if (!peerId) return 'Someone';
    const players = getNetState().players || [];
    const p = players.find((x) => x && (x.peerId === peerId || x.id === peerId));
    return (p && (p.playerName || p.name)) || 'Player';
  };

  const playerColourById = (peerId) => {
    if (!peerId) return DEFAULT_PLAYER_COLOUR;
    const players = getNetState().players || [];
    const p = players.find((x) => x && (x.peerId === peerId || x.id === peerId));
    return (p && p.colour) || DEFAULT_PLAYER_COLOUR;
  };

  /** Ring buffer of recent local (tick -> checksum) milestones for reliable tick_sync comparison. */
  const MAX_CHECKSUM_RING = 64;
  const checksumRing = new Map();
  const recordChecksumMilestone = (tick) => {
    if (!app.game || typeof app.game.stateChecksum !== 'function') return;
    if (!Number.isFinite(tick)) return;
    checksumRing.set(tick, app.game.stateChecksum());
    while (checksumRing.size > MAX_CHECKSUM_RING) {
      const oldest = checksumRing.keys().next().value;
      checksumRing.delete(oldest);
    }
  };

  /** @type {Map<string, string>} track known room players for join/leave activity log */
  let knownPlayers = new Map();

  const syncKnownPlayers = (players, announceDiff) => {
    const next = new Map();
    for (const p of (Array.isArray(players) ? players : [])) {
      if (!p || !p.peerId) continue;
      next.set(p.peerId, p.name || p.playerName || 'Player');
    }
    if (announceDiff) {
      const myId = getNetState().peerId;
      for (const [pid, name] of next.entries()) {
        if (!knownPlayers.has(pid) && pid !== myId) {
          pushSystem(`${name} joined the room.`);
          if (inGame) app.toast(`${name} joined`, 'info');
        }
      }
      for (const [pid, name] of knownPlayers.entries()) {
        if (!next.has(pid) && pid !== myId) {
          pushSystem(`${name} left the room.`);
          if (inGame) app.toast(`${name} left`, 'info');
        }
      }
    }
    knownPlayers = next;
  };

  // --- Wire NetClient events ---
  const onOpen = () => {
    connecting = false;
    lastError = '';
    notify();
  };
  netClient.on('open', onOpen);
  netClient.on('connected', onOpen);

  const onClose = (info) => {
    connecting = false;
    if (info && info.manual) {
      stopTickSync();
      inGame = false;
      hostTick = null;
      pendingCmds.clear();
      checksumRing.clear();
      knownPlayers.clear();
      app.localCompanyId = null;
    } else if (inGame) {
      pushSystem('Connection interrupted — attempting to reconnect…');
    }
    if (info && info.reason) lastError = String(info.reason);
    notify();
  };
  netClient.on('close', onClose);
  netClient.on('disconnected', onClose);

  netClient.on('reconnect_failed', () => {
    stopTickSync();
    if (inGame) {
      pushSystem('Disconnected from multiplayer server.');
      app.toast('Disconnected from multiplayer server', 'error');
    }
    inGame = false;
    hostTick = null;
    pendingCmds.clear();
      checksumRing.clear();
    knownPlayers.clear();
    app.localCompanyId = null;
    notify();
  });

  netClient.on('reconnected', () => {
    lastError = '';
    if (inGame) {
      pushSystem('Reconnected to multiplayer server.');
      app.toast('Reconnected to multiplayer server', 'good');
      if (!isHost()) netClient.requestSnapshot({ forceFresh: true });
    }
    notify();
  });

  netClient.on(SERVER_MSG.ERROR || 'error', (err) => {
    const msg = (err && (err.message || err.error || err.reason)) || (typeof err === 'string' ? err : 'Connection error');
    lastError = String(msg);
    app.toast(`Multiplayer: ${lastError}`, 'error');
    notify();
  });

  netClient.on(SERVER_MSG.ROOM_JOINED || 'room_joined', (msg) => {
    lastError = '';
    syncKnownPlayers(msg?.room?.players || getNetState().players, false);
    notify();
  });

  netClient.on(SERVER_MSG.LOBBY_STATE || 'lobby_state', (msg) => {
    lastError = '';
    syncKnownPlayers(msg?.room?.players || getNetState().players, knownPlayers.size > 0);
    if (inGame && isHost() && !tickSyncTimer) {
      startTickSync();
      pushSystem('You are now the host. Tick sync resumed.');
      app.toast('Host migrated — you are now the host', 'info');
    }
    notify();
  });

  netClient.on('status', () => notify());
  netClient.on(SERVER_MSG.PONG || 'pong', () => notify());

  const onChat = (msg) => {
    if (!msg) return;
    const text = String(msg.text || msg.message || '').trim();
    if (!text) return;
    const sender = msg.name || msg.playerName || msg.sender || playerNameById(msg.peerId || msg.fromPeerId);
    const colour = msg.colour || playerColourById(msg.peerId || msg.fromPeerId);
    pushChat({ kind: 'chat', sender, colour, text });
  };
  netClient.on(SERVER_MSG.CHAT_MSG || 'chat_msg', onChat);
  netClient.on('chat', onChat);

  const onMapPing = (msg) => {
    if (!msg) return;
    const x = Math.round(Number(msg.x));
    const y = Math.round(Number(msg.y));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const peerId = msg.peerId || msg.fromPeerId;
    const sender = msg.name || msg.playerName || msg.sender || playerNameById(peerId);
    const colour = msg.colour || playerColourById(peerId);
    const text = String(msg.text || msg.label || 'Look here!').trim() || 'Look here!';
    const now = Date.now();
    if (app.renderer && app.renderer.overlay) {
      if (!Array.isArray(app.renderer.overlay.mapPings)) app.renderer.overlay.mapPings = [];
      app.renderer.overlay.mapPings.push({
        x,
        y,
        colour,
        sender,
        text,
        createdAt: now,
        expiresAt: now + 6000,
      });
    }
    pushChat({ kind: 'map_ping', sender, colour, text, x, y });
    if (!peerId || peerId !== getNetState().peerId) {
      play('click');
      app.toast(`${sender} pinged (${x}, ${y}): ${text}`, 'info');
    }
  };
  netClient.on(SERVER_MSG.MAP_PING || 'map_ping', onMapPing);

  netClient.on('cmd_exec', (msg) => {
    if (!msg || !msg.cmd) return;
    const currentTick = app.game?.state?.tick ?? 0;
    const execTick = Number.isFinite(msg.execTick) ? msg.execTick : currentTick;
    let bucket = pendingCmds.get(execTick);
    if (!bucket) {
      bucket = [];
      pendingCmds.set(execTick, bucket);
    }
    bucket.push({
      seq: Number.isFinite(msg.seq) ? msg.seq : 0,
      cmd: msg.cmd,
      args: Array.isArray(msg.args) ? msg.args : [],
      companyId: msg.companyId ?? null,
      peerId: msg.peerId || msg.fromPeerId,
    });
  });

  netClient.on('speed_set', (msg) => {
    if (!msg || typeof msg.speed !== 'number') return;
    applyRemoteSpeed(msg.speed);
    const who = msg.playerName || msg.byName || playerNameById(msg.byPeerId ?? msg.by ?? msg.peerId);
    pushSystem(msg.speed === 0 ? `${who} paused the game.` : `${who} set speed to ${msg.speed}×.`);
    notify();
  });

  netClient.on('game_started', async (msg) => {
    if (!msg || !msg.snapshot) return;
    try {
      lastVictoryKey = null;
      victoryBannerDismissed = false;
      app.mpHud?.hideVictoryBanner?.();
      app.localCompanyId = resolveLocalCompanyId(msg.assignments);
      await loadGameFromSnapshot(msg.snapshot);
      inGame = true;
      resyncPending = false;
      pendingCmds.clear();
      checksumRing.clear();
      lastSeq = Number.isFinite(msg.seq) ? msg.seq : 0;
      hostTick = app.game?.state?.tick ?? 0;
      applyRemoteSpeed(typeof msg.speed === 'number' ? msg.speed : 1);
      if (app.wm && app.wm.windows && app.wm.windows.has('mpLobby')) {
        app.wm.close('mpLobby');
      }
      if (isHost()) startTickSync();
      else stopTickSync();
      pushSystem('Multiplayer game started!');
      app.toast('Multiplayer game started!', 'good');
      notify();
    } catch (err) {
      const em = err && err.message ? err.message : String(err);
      lastError = `Failed to load game snapshot: ${em}`;
      app.toast(lastError, 'error');
      notify();
    }
  });

  netClient.on('tick_sync', (msg) => {
    if (!msg || !msg.isHost || !inGame || isHost()) return;
    if (typeof msg.tick === 'number') hostTick = msg.tick;
    if (typeof msg.speed === 'number' && msg.speed !== app.speed) {
      applyRemoteSpeed(msg.speed);
    }
    const localTick = app.game?.state?.tick ?? 0;
    let localChecksum = null;
    if (typeof msg.tick === 'number') {
      if (checksumRing.has(msg.tick)) {
        localChecksum = checksumRing.get(msg.tick);
      } else if (localTick === msg.tick && typeof app.game?.stateChecksum === 'function') {
        localChecksum = app.game.stateChecksum();
      }
    }
    const checksumMismatch = (
      typeof msg.tick === 'number' &&
      typeof msg.checksum === 'number' &&
      localChecksum !== null &&
      localChecksum !== msg.checksum
    );
    const farBehind = typeof msg.tick === 'number' && (msg.tick - localTick) > GUEST_MAX_LAG_TICKS;
    if ((checksumMismatch || farBehind) && !resyncPending && (Date.now() - lastResyncAt) > RESYNC_COOLDOWN_MS) {
      resyncPending = true;
      lastResyncAt = Date.now();
      pushSystem(checksumMismatch ? 'Checksum drift detected — resyncing with host…' : 'Fell behind host — requesting snapshot…');
      app.toast('Resyncing with host…', 'info');
      netClient.requestSnapshot({ forceFresh: true });
    }
    notify();
  });

  netClient.on('snapshot_req', (msg) => {
    if (!inGame || !isHost() || !app.game) return;
    const targetPeerId = msg && (msg.targetPeerId ?? msg.fromPeerId ?? msg.peerId ?? msg.requesterId);
    if (!targetPeerId) return;
    try {
      const pool = app.simWorkerPool || app.game?.state?._simWorkerPool;
      if (pool) flushMultiCoreWorkers(app.game.state, pool);
      const snapshot = serializeState(app.game.state, { pack: true });
      netClient.pushSnapshot(targetPeerId, snapshot, lastSeq, app.game.state.tick);
      pushSystem(`Sent resync snapshot to ${playerNameById(targetPeerId)}.`);
    } catch (err) {
      app.toast('Failed to pack snapshot for guest', 'error');
    }
  });

  netClient.on('state_snapshot', async (msg) => {
    if (!msg || !msg.snapshot || isHost()) return;
    resyncPending = false;
    const wasInGame = inGame;
    try {
      if (msg.assignments) {
        app.localCompanyId = resolveLocalCompanyId(msg.assignments);
      } else if (app.localCompanyId == null) {
        const ns = getNetState();
        if (ns.companyId != null) app.localCompanyId = ns.companyId;
      }
      await loadGameFromSnapshot(msg.snapshot, { silent: wasInGame });
      inGame = true;
      const loadedTick = app.game?.state?.tick ?? 0;
      hostTick = Number.isFinite(msg.tick) ? msg.tick : loadedTick;
      if (Number.isFinite(msg.seq)) lastSeq = msg.seq;
      if (typeof msg.speed === 'number') {
        applyRemoteSpeed(msg.speed);
      }
      // Drop commands already baked into the snapshot
      for (const [k, list] of pendingCmds.entries()) {
        const keep = list.filter((c) => k > loadedTick && c.seq > lastSeq);
        if (keep.length) pendingCmds.set(k, keep);
        else pendingCmds.delete(k);
      }
      // Enqueue post-snapshot commands for mid-game late joiners / catch-up
      if (Array.isArray(msg.cmdLog)) {
        for (const entry of msg.cmdLog) {
          if (!entry || !entry.cmd) continue;
          const seq = Number.isFinite(entry.seq) ? entry.seq : 0;
          if (seq > 0 && seq <= lastSeq) continue;
          const execTick = Number.isFinite(entry.execTick) ? entry.execTick : loadedTick;
          let bucket = pendingCmds.get(execTick);
          if (!bucket) {
            bucket = [];
            pendingCmds.set(execTick, bucket);
          }
          bucket.push({
            seq,
            cmd: entry.cmd,
            args: Array.isArray(entry.args) ? entry.args : [],
            companyId: entry.companyId ?? null,
            peerId: entry.peerId || entry.fromPeerId,
          });
        }
      }
      if (app.wm && app.wm.windows && app.wm.windows.has('mpLobby')) {
        app.wm.close('mpLobby');
      }
      pushSystem(wasInGame ? `Resynced to host tick ${loadedTick}.` : `Joined game in progress at tick ${loadedTick}.`);
      app.toast(wasInGame ? 'Resynced with host' : 'Joined multiplayer game', 'good');
      notify();
    } catch (err) {
      const em = err && err.message ? err.message : String(err);
      app.toast(`Resync failed: ${em}`, 'error');
    }
  });

  const controller = {
    netClient,
    _applyingRemote: false,

    getState: getNetState,
    getRoomCode,
    isHost,
    isGuest,
    isConnectedToRoom,
    isActiveGame,
    getLastError: () => lastError,
    isConnecting: () => connecting,
    isVictoryBannerDismissed: () => victoryBannerDismissed,
    dismissVictoryBanner() { victoryBannerDismissed = true; },
    getChatLog: () => chatLog,
    getUnreadChat: () => unreadChat,
    clearUnreadChat() {
      if (unreadChat !== 0) {
        unreadChat = 0;
        notify();
      }
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    async ensureConnected(wsUrl) {
      const st = getNetState();
      if (st.connected) return true;
      if (connectPromise) return connectPromise;
      connecting = true;
      lastError = '';
      notify();
      connectPromise = Promise.resolve(netClient.connect(wsUrl || defaultWsUrl()))
        .then(() => {
          connecting = false;
          connectPromise = null;
          notify();
          return true;
        })
        .catch((err) => {
          connecting = false;
          connectPromise = null;
          lastError = (err && err.message) || 'Could not connect to multiplayer server';
          notify();
          throw err;
        });
      return connectPromise;
    },

    async createRoom(opts = {}) {
      await this.ensureConnected();
      lastError = '';
      return netClient.createRoom({ ...opts, name: opts.name || opts.playerName || 'Player' });
    },

    async joinRoom(code, opts = {}) {
      await this.ensureConnected();
      lastError = '';
      return netClient.joinRoom(String(code || '').trim().toUpperCase(), { ...opts, name: opts.name || opts.playerName || 'Player' });
    },

    leaveRoom() {
      stopTickSync();
      unbindVictoryListener();
      lastVictoryKey = null;
      victoryBannerDismissed = false;
      app.mpHud?.hideVictoryBanner?.();
      const wasInGame = inGame;
      inGame = false;
      hostTick = null;
      lastSeq = 0;
      resyncPending = false;
      pendingCmds.clear();
      checksumRing.clear();
      app.localCompanyId = null;
      try { netClient.leaveRoom(); } catch { /* ignore */ }
      if (wasInGame) {
        pushSystem('You left the multiplayer room.');
        app.toast('Left multiplayer room', 'info');
      }
      if (app.wm && app.wm.windows && app.wm.windows.has('mpChat')) {
        app.wm.close('mpChat');
      }
      if (app.wm && app.wm.windows && app.wm.windows.has('mpScoreboard')) {
        app.wm.close('mpScoreboard');
      }
      notify();
    },

    updatePlayer(patch) {
      return netClient.updatePlayer(patch);
    },

    updateConfig(patch) {
      return netClient.updateConfig(patch);
    },

    startGame(snapshot, assignments) {
      return netClient.startGame(snapshot, assignments);
    },

    submitCommand(cmd, args, companyId) {
      return netClient.submitCommand(cmd, args, companyId);
    },

    requestSpeed(speed) {
      return netClient.requestSpeed(speed);
    },

    sendChat(text) {
      const clean = String(text || '').trim();
      if (!clean) return;
      netClient.sendChat(clean);
    },

    sendMapPing(x, y, text = '') {
      const tx = Math.round(Number(x) || 0);
      const ty = Math.round(Number(y) || 0);
      const clean = String(text || '').trim().slice(0, 120);
      if (typeof netClient.sendMapPing === 'function') {
        return netClient.sendMapPing(tx, ty, clean);
      }
      if (typeof netClient._send === 'function') {
        return netClient._send({ type: 'map_ping', x: tx, y: ty, text: clean });
      }
      return false;
    },

    onGameReplaced() {
      if (inGame) {
        installMultiplayerInterceptor(app);
        bindVictoryListener();
      }
    },

    /**
     * Called by `startLoop` right before `game.step()` for `tick`.
     * Applies queued authoritative `cmd_exec` commands in `(execTick, seq)` order without re-intercepting.
     * @param {number} tick
     */
    onBeforeStep(tick) {
      if (!inGame || !app.game || saveHeld()) return;
      if (!isHost()) recordChecksumMilestone(tick);
      if (pendingCmds.size === 0) return;
      const dueTicks = [];
      for (const t of pendingCmds.keys()) {
        if (t <= tick) dueTicks.push(t);
      }
      if (!dueTicks.length) return;
      dueTicks.sort((a, b) => a - b);

      const batch = [];
      for (const t of dueTicks) {
        const list = pendingCmds.get(t);
        pendingCmds.delete(t);
        if (list) batch.push(...list);
      }
      batch.sort((a, b) => a.seq - b.seq);

      const game = app.game;
      controller._applyingRemote = true;
      let anyOk = false;
      try {
        for (const item of batch) {
          let res;
          if (typeof game.executeCommand === 'function') {
            res = game.executeCommand(item.cmd, item.args, { companyId: item.companyId ?? null, peerId: item.peerId ?? null });
          } else {
            const orig = game.__mpOriginals && game.__mpOriginals[item.cmd];
            if (typeof orig === 'function') {
              const prevActive = game.state.activeCompanyId;
              try {
                if (item.companyId != null) game.state.activeCompanyId = item.companyId;
                else delete game.state.activeCompanyId;
                res = orig.apply(game, item.args);
              } finally {
                if (prevActive === undefined) delete game.state.activeCompanyId;
                else game.state.activeCompanyId = prevActive;
              }
            }
          }
          if (item.seq > lastSeq) lastSeq = item.seq;
          if (res && res.ok !== false) {
            anyOk = true;
            if (res.area && app.renderer?.heights) {
              app.renderer.heights.refreshArea(res.area.x0, res.area.y0, res.area.x1, res.area.y1);
            }
            if (app.renderer) app.renderer.invalidateGround(res.area || null);
            const ns = getNetState();
            const myPeerId = ns.peerId;
            if (
              item.cmd === 'buyVehicle' &&
              res.vehicle &&
              res.vehicle.id != null &&
              item.peerId &&
              item.peerId === myPeerId
            ) {
              const buyWin = app.wm?.windows?.get?.(`buy:${item.args?.[0]}`);
              if (!buyWin?.keepOpen) app.open?.('orders', res.vehicle.id);
            }
            const cfg = ns.config || {};
            const playMode = cfg.playMode ?? cfg.teamMode ?? ns.playMode ?? 'coop';
            if (playMode === 'coop' && item.peerId && item.peerId !== myPeerId) {
              const who = playerNameById(item.peerId);
              if (item.cmd === 'selectResearch') {
                const tid = item.args[0];
                const tName = (tid && TECH_BY_ID[tid] && TECH_BY_ID[tid].name) || tid;
                pushSystem(tName ? `${who} started researching ${tName}` : `${who} cleared active research`);
              } else if (item.cmd === 'unlockTech') {
                const tid = item.args[0];
                const tName = (tid && TECH_BY_ID[tid] && TECH_BY_ID[tid].name) || tid || 'a technology';
                pushSystem(`${who} unlocked ${tName}`);
              } else if (item.cmd === 'borrow') {
                const amt = Number(item.args[0]);
                pushSystem(Number.isFinite(amt) && amt > 0 ? `${who} borrowed ${money(amt)}` : `${who} borrowed from the bank`);
              } else if (item.cmd === 'repay') {
                const amt = Number(item.args[0]);
                pushSystem(Number.isFinite(amt) && amt > 0 ? `${who} repaid ${money(amt)}` : `${who} repaid loan`);
              } else if (item.cmd === 'demolish') {
                const dx = Number(item.args[0]);
                const dy = Number(item.args[1]);
                pushSystem(Number.isFinite(dx) && Number.isFinite(dy) ? `${who} demolished at (${Math.round(dx)}, ${Math.round(dy)})` : `${who} demolished a tile`);
              }
            }
          } else if (res && res.ok === false && item.peerId && item.peerId === getNetState().peerId) {
            app.toast(res.error || `Command ${item.cmd} failed`, 'error');
          }
        }
      } finally {
        controller._applyingRemote = false;
      }

      if (anyOk && app.minimap) app.minimap.lastBase = -Infinity;
    },

    /**
     * Called by `startLoop` to cap guest simulation ticks smoothly to the host's `tick_sync`.
     * Host and single-player return `Infinity`.
     */
    getMaxTick() {
      if (!inGame || isHost()) return Infinity;
      if (hostTick == null) return app.game?.state?.tick ?? 0;
      const spd = Math.max(1, app.speed || 1);
      // 250ms tick_sync cadence = 10 ticks @ 1x, 20 @ 2x, 40 @ 4x; add small buffer for smooth pacing
      return hostTick + Math.ceil(12 * spd);
    },

    destroy() {
      stopTickSync();
      unbindVictoryListener();
      app.mpHud?.hideVictoryBanner?.();
      listeners.clear();
      try { netClient.disconnect(); } catch { /* ignore */ }
    },
  };

  return controller;
}

/**
 * Mount the compact top-bar Multiplayer HUD pill inside `container` (typically `#viewport`).
 * Visible only when connected to a room.
 * @param {import('./app.js').App} app
 * @param {HTMLElement} container
 */
export function createMpHud(app, container) {
  const dotEl = el('span.mp-hud-dot', { 'aria-hidden': 'true' });
  const codeText = el('span.mono');
  const codeBtn = el('button.mp-hud-code', {
    type: 'button',
    title: 'Click to copy multiplayer invite link',
    onclick: async () => {
      const code = app.mp?.getRoomCode?.();
      if (!code) return;
      const url = buildInviteUrl(code);
      const ok = await copyText(url);
      app.toast(ok ? `Invite link copied (${code})` : `Room code: ${code}`, 'good');
    },
  }, dotEl, codeText);

  const playersEl = el('button.mp-hud-meta', {
    type: 'button',
    title: 'Open Play with Friends lobby',
    onclick: () => app.open('mpLobby'),
  });
  const pingEl = el('span.mp-hud-ping.mono', { title: 'Round-trip latency to multiplayer server' });

  const scoreBtn = el('button.mp-hud-btn', {
    type: 'button',
    title: 'Open competitive scoreboard',
    text: 'Score',
    hidden: true,
    onclick: () => {
      if (app.wm?.windows?.has('mpScoreboard')) app.wm.close('mpScoreboard');
      else app.open('mpScoreboard');
    },
  });

  const badgeEl = el('span.mp-hud-badge', { hidden: true });
  const chatBtn = el('button.mp-hud-btn', {
    type: 'button',
    title: 'Open multiplayer chat & activity log',
    onclick: () => {
      if (app.wm?.windows?.has('mpChat')) app.wm.close('mpChat');
      else app.open('mpChat');
    },
  }, el('span', { text: 'Chat' }), badgeEl);

  const leaveBtn = el('button.mp-hud-btn.mp-hud-leave', {
    type: 'button',
    title: 'Leave multiplayer room',
    text: 'Leave',
    onclick: () => app.mp?.leaveRoom?.(),
  });

  const root = el('div#mp-hud', {
    role: 'region',
    'aria-label': 'Multiplayer status',
    hidden: true,
  }, codeBtn, playersEl, pingEl, scoreBtn, chatBtn, leaveBtn);

  container.appendChild(root);

  let victoryBannerEl = null;
  let dismissedVictoryKey = null;

  const hideVictoryBanner = () => {
    if (victoryBannerEl) {
      victoryBannerEl.remove();
      victoryBannerEl = null;
    }
  };

  const showVictoryBanner = (winner) => {
    hideVictoryBanner();
    if (!winner) return;
    const vKey = `${winner.companyId ?? 'host'}:${winner.tick ?? ''}:${winner.mode ?? ''}`;
    const isDismissed = typeof app.mp?.isVictoryBannerDismissed === 'function'
      ? app.mp.isVictoryBannerDismissed()
      : (dismissedVictoryKey === vKey);
    if (isDismissed) return;
    const wName = winner.name || 'Company';
    const wColour = winner.colour || DEFAULT_PLAYER_COLOUR;
    const reason = winner.reason || '';

    const continueBtn = el('button.btn.sm.primary', {
      type: 'button',
      text: 'Continue in Sandbox',
      onclick: () => {
        dismissedVictoryKey = vKey;
        app.mp?.dismissVictoryBanner?.();
        hideVictoryBanner();
      },
    });
    const leaveNowBtn = el('button.btn.sm.danger', {
      type: 'button',
      text: 'Leave Room',
      onclick: () => {
        hideVictoryBanner();
        app.mp?.leaveRoom?.();
      },
    });

    const isAge6Victory = !!(winner.mode === 'age6' || app.game?.state?.mpVictory?.mode === 'age6');
    victoryBannerEl = el(`div.mp-victory-banner${isAge6Victory ? '.is-age6' : ''}`, {
      role: 'status',
      'aria-live': 'polite',
      style: {
        position: 'absolute',
        top: '52px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: '20',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: '10px 14px',
        borderRadius: '6px',
        background: 'var(--panel, #1c1a17)',
        border: '1px solid var(--accent, #e0a12b)',
        borderTop: '3px solid var(--accent, #e0a12b)',
        boxShadow: '0 12px 32px rgba(0, 0, 0, 0.72)',
        color: 'var(--ink, #f3ede0)',
        maxWidth: 'min(92vw, 620px)',
        flexWrap: 'wrap',
      },
    },
      el('span', { text: '🏆', style: { fontSize: '20px', lineHeight: '1' } }),
      el('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px', flex: '1 1 200px' } },
        el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '800', fontSize: '13.5px' } },
          el('span.mp-player-dot', { style: { background: wColour } }),
          el('span', { text: `${wName} wins the match!` }),
        ),
        reason ? el('span.muted.small', { text: reason }) : null,
      ),
      el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, continueBtn, leaveNowBtn),
    );
    container.appendChild(victoryBannerEl);
  };

  const update = () => {
    const mp = app.mp;
    if (!mp || !mp.isConnectedToRoom()) {
      root.hidden = true;
      return;
    }
    root.hidden = false;
    const st = mp.getState();
    const code = mp.getRoomCode() || '------';
    setText(codeText, code);

    const co = app.game?.state ? companyById(app.game.state, app.localCompanyId ?? null) : null;
    const players = Array.isArray(st.players) ? st.players : [];
    const me = players.find((p) => p && (p.peerId === st.peerId || p.id === st.peerId));
    const colour = co?.colour || me?.colour || DEFAULT_PLAYER_COLOUR;
    dotEl.style.background = colour;

    const count = players.length || 1;
    setText(playersEl, `${count}P${mp.isHost() ? ' · Host' : ''}`);

    const rttVal = Number.isFinite(st.rttMs) ? st.rttMs : (Number.isFinite(st.rtt) ? st.rtt : st.pingMs);
    const rtt = Number.isFinite(rttVal) ? Math.round(rttVal) : null;
    if (rtt != null) {
      setText(pingEl, `${rtt} ms`);
      pingEl.classList.toggle('is-good', rtt < 80);
      pingEl.classList.toggle('is-warn', rtt >= 80 && rtt <= 180);
      pingEl.classList.toggle('is-bad', rtt > 180);
      pingEl.hidden = false;
    } else {
      pingEl.hidden = true;
    }

    const cfg = st.config || {};
    const isCompetitive = (cfg.playMode ?? cfg.teamMode ?? st.playMode) === 'competitive' || !!app.game?.state?.mpVictory;
    scoreBtn.hidden = !(mp.isActiveGame() && isCompetitive);

    const curAge = app.game?.state ? getCurrentTechAge(app.game.state, app.localCompanyId ?? null) : null;
    const isAge6 = !!(curAge && (curAge.index === 5 || curAge.roman === 'VI' || curAge.id === 'ai_robotics_age'));
    root.classList.toggle('is-age6', isAge6);

    const unread = mp.getUnreadChat();
    badgeEl.hidden = unread <= 0;
    if (unread > 0) setText(badgeEl, unread > 99 ? '99+' : String(unread));
  };

  const unsub = app.mp?.subscribe ? app.mp.subscribe(update) : null;
  update();

  return {
    el: root,
    update,
    showVictoryBanner,
    hideVictoryBanner,
    destroy() {
      hideVictoryBanner();
      if (typeof unsub === 'function') unsub();
      root.remove();
    },
  };
}

/**
 * Shared multiplayer wire protocol constants and URL helpers.
 * Safe for both browser and server (zero DOM or Node-only dependencies).
 */

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const MAX_PLAYERS = 8;

export const PLAY_MODES = Object.freeze({
  COOP: 'coop',
  COMPETITIVE: 'competitive',
});

export const GAME_MODES = Object.freeze({
  CLASSIC: 'classic',
  CITY: 'city',
  REPUBLIC: 'republic',
  REALISTIC_REPUBLIC: 'realistic_republic',
  NATION: 'nation',
});

export const CLIENT_MSG = Object.freeze({
  ROOM_CREATE: 'room_create',
  ROOM_JOIN: 'room_join',
  ROOM_LEAVE: 'room_leave',
  PLAYER_UPDATE: 'player_update',
  ROOM_CONFIG: 'room_config',
  GAME_START_SNAPSHOT: 'game_start_snapshot',
  CMD_SUBMIT: 'cmd_submit',
  SPEED_REQ: 'speed_req',
  TICK_SYNC: 'tick_sync',
  SNAPSHOT_REQ: 'snapshot_req',
  SNAPSHOT_PUSH: 'snapshot_push',
  CHAT_SEND: 'chat_send',
  MAP_PING: 'map_ping',
  PING: 'ping',
});

export const SERVER_MSG = Object.freeze({
  WELCOME: 'welcome',
  ROOM_JOINED: 'room_joined',
  LOBBY_STATE: 'lobby_state',
  GAME_STARTED: 'game_started',
  CMD_EXEC: 'cmd_exec',
  SPEED_SET: 'speed_set',
  TICK_SYNC: 'tick_sync',
  SNAPSHOT_REQ: 'snapshot_req',
  STATE_SNAPSHOT: 'state_snapshot',
  CHAT_MSG: 'chat_msg',
  MAP_PING: 'map_ping',
  ERROR: 'error',
  PONG: 'pong',
});

/**
 * Normalize and validate a 6-character room code.
 * @param {string} code
 * @returns {string|null}
 */
export function normalizeRoomCode(code) {
  if (typeof code !== 'string') return null;
  const cleaned = code.trim().toUpperCase();
  if (cleaned.length !== ROOM_CODE_LENGTH) return null;
  for (let i = 0; i < cleaned.length; i++) {
    if (!ROOM_CODE_ALPHABET.includes(cleaned[i])) return null;
  }
  return cleaned;
}

/**
 * Extract `?room=XXXXXX` from a URL, search string, or current browser location.
 * @param {string} [hrefOrSearch]
 * @returns {string|null}
 */
export function getRoomCodeFromUrl(hrefOrSearch) {
  let search = '';
  if (typeof hrefOrSearch === 'string') {
    if (hrefOrSearch.startsWith('?')) {
      search = hrefOrSearch;
    } else {
      try {
        search = new URL(hrefOrSearch, 'http://localhost').search;
      } catch {
        const q = hrefOrSearch.indexOf('?');
        search = q >= 0 ? hrefOrSearch.slice(q) : '';
      }
    }
  } else if (typeof globalThis !== 'undefined' && globalThis.location && typeof globalThis.location.search === 'string') {
    search = globalThis.location.search;
  }
  if (!search) return null;
  const params = new URLSearchParams(search);
  return normalizeRoomCode(params.get('room') || '');
}

/**
 * Build a shareable invite URL containing `?room=CODE`.
 * @param {string} code
 * @param {string} [baseHref]
 * @returns {string}
 */
export function buildInviteUrl(code, baseHref) {
  const norm = normalizeRoomCode(code) || String(code || '').trim().toUpperCase();
  const href = typeof baseHref === 'string' && baseHref
    ? baseHref
    : (typeof globalThis !== 'undefined' && globalThis.location && globalThis.location.href) || 'http://localhost:5173/';
  const url = new URL(href);
  url.searchParams.set('room', norm);
  return url.toString();
}

/**
 * Derive the WebSocket endpoint URL (`/ws`) from a page URL or current browser location.
 * @param {string} [baseHref]
 * @returns {string}
 */
export function buildWsUrl(baseHref) {
  const href = typeof baseHref === 'string' && baseHref
    ? baseHref
    : (typeof globalThis !== 'undefined' && globalThis.location && globalThis.location.href) || 'http://localhost:5173/';
  const url = new URL(href);
  const proto = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${url.host}/ws`;
}

/**
 * Save/load: the whole game is the JSON-serialisable `state` object.
 */
import { SAVE_VERSION } from './constants.js';
import { hashSeed } from './rng.js';
import { SCENARIO_IDS } from './scenarios/index.js';
import { NATION_BUILDING_BY_ID } from './nationConstruction.js';

/** Yield to the caller every this many tiles / cars (the driver decides whether to yield to the event loop). */
const TILE_CHUNK = 1024;
/** Max main-thread time per slice of an async save (ms). The sync path ignores it. */
const SAVE_SLICE_MS = 8;

/** Output is flushed to the sink in pieces of about this many chars (streamed saves; SV). */
const SAVE_CHUNK_CHARS = 512 * 1024;

/**
 * Serialise state to a JSON string (synchronous: one run of the shared generator, see serializeStateSteps).
 * Random worlds keep the classic format (byte-identical). Saves with `state.scenario` set pack the
 * big arrays: tiles become a dictionary of distinct tile JSONs + run-length coded indices.
 * Saves never contain `traffic` (private-car simulation removed): a loaded old save drops it (migrate).
 * @param {object} state
 * @returns {string}
 */
export function serializeState(state, opts) {
  const sink = new Sink();
  drainSync(serializeStateSteps(state, sink, opts));
  return sink.take();
}

/**
 * Time-sliced serialisation for the browser: the same generator as serializeState, driven in slices of
 * about SAVE_SLICE_MS with a yield to the event loop between slices. The output is byte-identical to
 * serializeState. The caller must not mutate `state` until the promise resolves (the game loop holds).
 *
 * Streaming: with `onChunk`, the output is handed over in pieces (about SAVE_CHUNK_CHARS each, in order;
 * their concatenation is the serializeState string) and the promise resolves with the total length.
 * Without it the promise resolves with the whole string.
 * @param {object} state
 * @param {{maxSliceMs?:number, maxStepMs?:number, slices?:number, totalMs?:number, sliceMs?:number}} [stats] filled in when given
 * @param {(chunk:string)=>void} [onChunk]
 * @returns {Promise<string|number>}
 */
export async function serializeStateAsync(state, stats, onChunk, opts) {
  const sliceMs = SAVE_SLICE_MS;
  const t0 = performance.now();
  let maxSlice = 0, slices = 0, maxStep = 0, total = 0;
  const sink = new Sink();
  const gen = serializeStateSteps(state, sink, opts);
  const flush = () => {
    if (sink.len < SAVE_CHUNK_CHARS && !sink.done) return;
    const all = sink.take();
    // hand over at most SAVE_CHUNK_CHARS per piece (bounded postMessage copies)
    for (let i = 0; i < all.length; i += SAVE_CHUNK_CHARS) {
      const piece = all.length <= SAVE_CHUNK_CHARS ? all : all.slice(i, i + SAVE_CHUNK_CHARS);
      total += piece.length;
      if (onChunk) onChunk(piece); else sink.keep.push(piece);
    }
  };
  let sliceStart = performance.now();
  for (;;) {
    const ts = performance.now();
    const r = gen.next();
    maxStep = Math.max(maxStep, performance.now() - ts);
    if (r.done) {
      sink.done = true;
      flush();
      const end = performance.now();
      maxSlice = Math.max(maxSlice, end - sliceStart);
      slices++;
      if (stats) Object.assign(stats, { maxSliceMs: maxSlice, maxStepMs: maxStep, slices, totalMs: end - t0, sliceMs });
      return onChunk ? total : sink.keep.join('');
    }
    flush();
    const now = performance.now();
    if (now - sliceStart >= sliceMs) {
      maxSlice = Math.max(maxSlice, now - sliceStart);
      slices++;
      await nextTurn();
      sliceStart = performance.now();
    }
  }
}

/** Collects the output fragments of the generator; take() returns and clears what it has so far. */
class Sink {
  constructor() { this.parts = []; this.len = 0; this.keep = []; this.done = false; }
  write(str) { this.parts.push(str); this.len += str.length; }
  take() { const s = this.parts.join(''); this.parts = []; this.len = 0; return s; }
}

/** Run a generator to completion. */
function drainSync(gen) {
  for (;;) {
    if (gen.next().done) return;
  }
}

/** Yield to the event loop (a macrotask, so input and rendering run between slices). */
function nextTurn() {
  if (typeof MessageChannel === 'function') {
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
      ch.port2.postMessage(0);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Pack an array of non-negative integers as run-length pairs in binary (base64). Null if not packable. */
function packRuns(arr) {
  let max = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (!Number.isInteger(v) || v < 0) return null;
    if (v > max) max = v;
  }
  const w = max < 256 ? 1 : max < 65536 ? 2 : 4;
  const vals = [], runs = [];
  for (let i = 0, n = arr.length; i < n;) {
    const v = arr[i];
    let j = i + 1;
    while (j < n && arr[j] === v && j - i < 65535) j++;
    vals.push(v); runs.push(j - i);
    i = j;
  }
  const rec = w + 2, buf = new Uint8Array(vals.length * rec);
  for (let k = 0, p = 0; k < vals.length; k++, p += rec) {
    let v = vals[k];
    for (let b = 0; b < w; b++) { buf[p + b] = v & 255; v = Math.floor(v / 256); }
    buf[p + w] = runs[k] & 255; buf[p + w + 1] = runs[k] >> 8;
  }
  return { rle: 1, w, n: arr.length, d: bytesToB64(buf) };
}

/** Inverse of packRuns. */
function unpackRuns(p) {
  if (!p || typeof p !== 'object' || typeof p.d !== 'string') {
    throw new Error('Corrupt packed save array');
  }
  const w = p.w;
  if (w !== 1 && w !== 2 && w !== 4) {
    throw new Error('Corrupt packed save array: invalid width');
  }
  if (!Number.isInteger(p.n) || p.n < 0 || p.n > 16_777_216) {
    throw new Error('Corrupt packed save array: invalid length');
  }
  const buf = b64ToBytes(p.d);
  const rec = w + 2;
  if (buf.length % rec !== 0) {
    throw new Error('Corrupt packed save array: truncated record');
  }
  const out = new Array(p.n);
  const S = p.s || 1;
  let o = 0;
  for (let q = 0; q < buf.length; q += rec) {
    let v = 0;
    for (let b = w - 1; b >= 0; b--) v = v * 256 + buf[q + b];
    const run = buf[q + w] | (buf[q + w + 1] << 8);
    if (o + run > p.n) throw new Error('Corrupt packed save array: run overflow');
    const val = S === 1 ? v : v / S;
    for (let r = 0; r < run; r++) out[o++] = val;
  }
  if (o !== p.n) throw new Error('Corrupt packed save array');
  return out;
}

/**
 * A non-array object in a packed slot is a sub-format tag. Unknown tags used to be left as-is, which made
 * the first simulation tick crash; reject the save up front with a clear message instead.
 * @param {string} what
 * @param {any} x
 * @returns {never}
 */
function unsupportedFormat(what, x) {
  const fmt = x && typeof x === 'object' && typeof x.fmt === 'string' ? x.fmt
    : x && typeof x === 'object' && typeof x.format === 'string' ? x.format : 'unknown';
  throw new Error(`Save uses an unsupported ${what} format: ${fmt}`);
}

/** Named packed sub-formats that this build can still read. */
const PARCEL_FORMATS = new Set(['parcels-v1', 'parcels-v2', 'parcels-v3']);

function zigzag(d) { return d >= 0 ? d * 2 : -d * 2 - 1; }
function unzigzag(z) { return z % 2 === 0 ? z / 2 : -(z + 1) / 2; }

/** LEB128 unsigned varint (values up to 2^53, so no bitwise overflow). */
function putVarint(out, v) {
  while (v >= 128) { out.push((v % 128) | 128); v = Math.floor(v / 128); }
  out.push(v);
}

/** Station cargo parcels {amount,sourceX,sourceY,sinceTick} -> columns (int fields, zigzag deltas). */
const PARCEL_KEYS = ['amount', 'sourceX', 'sourceY', 'sinceTick'];
function packParcels(list) {
  if (!Array.isArray(list) || list.length === 0) return list;
  // cargodist: parcels may also carry a destination station id (dest), packed as a 5th column (dest+1, 0 = none)
  const withDest = list.some((p) => p && p.dest !== undefined && p.dest !== null);
  // transfer flag (lazy, set only on parcels moved in from another station): parcels-v3 adds a 6th column (0/1)
  const withXfer = list.some((p) => p && p.xfer === true);
  for (const p of list) {
    const keys = Object.keys(p);
    const ok = keys.length === 4 || (withDest && keys.length === 5 && keys.includes('dest') && (p.dest === null || Number.isSafeInteger(p.dest) && p.dest >= 0));
    const okX = !withXfer || keys.every((k) => PARCEL_KEYS.includes(k) || k === 'dest' || k === 'xfer') && (p.xfer === undefined || p.xfer === true || p.xfer === false);
    if (!ok && !(withXfer && okX)) return list;
    if (PARCEL_KEYS.some((k) => !Number.isSafeInteger(p[k]))) return list;
  }
  const bytes = [];
  const cols = PARCEL_KEYS.map(() => 0);
  let dcol = 0;
  for (const p of list) {
    for (let j = 0; j < 4; j++) { const v = p[PARCEL_KEYS[j]]; putVarint(bytes, zigzag(v - cols[j])); cols[j] = v; }
    if (withDest || withXfer) { const v = p.dest == null ? 0 : p.dest + 1; putVarint(bytes, zigzag(v - dcol)); dcol = v; }
    if (withXfer) putVarint(bytes, p.xfer === true ? 1 : 0);
  }
  if (withXfer) return { fmt: 'parcels-v3', n: list.length, d: bytesToB64(Uint8Array.from(bytes)) };
  if (withDest) return { fmt: 'parcels-v2', n: list.length, d: bytesToB64(Uint8Array.from(bytes)) };
  return { fmt: 'parcels-v1', n: list.length, d: bytesToB64(Uint8Array.from(bytes)) };
}

function unpackParcels(p) {
  if (!p || typeof p !== 'object' || typeof p.d !== 'string' || !Number.isInteger(p.n) || p.n < 0 || p.n > 1_000_000) {
    throw new Error('Corrupt packed parcel data');
  }
  const buf = b64ToBytes(p.d), cols = [0, 0, 0, 0], out = new Array(p.n);
  const withXfer = p.fmt === 'parcels-v3';
  const withDest = p.fmt === 'parcels-v2' || withXfer;
  let q = 0, dcol = 0;
  const getVarint = () => {
    let v = 0, mul = 1, b, steps = 0;
    do {
      if (q >= buf.length || ++steps > 10) throw new Error('Corrupt packed parcel data');
      b = buf[q++];
      v += (b & 127) * mul;
      mul *= 128;
    } while (b & 128);
    return v;
  };
  for (let i = 0; i < p.n; i++) {
    const o = {};
    for (let j = 0; j < 4; j++) { cols[j] += unzigzag(getVarint()); o[PARCEL_KEYS[j]] = cols[j]; }
    if (withDest) {
      dcol += unzigzag(getVarint());
      o.dest = dcol === 0 ? null : dcol - 1;
    }
    if (withXfer && getVarint() === 1) o.xfer = true;
    out[i] = o;
  }
  return out;
}

/** Packs station cargo (per-cargo-type parcel lists) in every station. */
function packStations(stations) {
  if (!Array.isArray(stations)) return stations;
  return stations.map((st) => {
    if (!st || !st.cargo || typeof st.cargo !== 'object') return st;
    const cargo = {};
    for (const k of Object.keys(st.cargo)) cargo[k] = packParcels(st.cargo[k]);
    return { ...st, cargo };
  });
}

function unpackStations(stations) {
  if (!Array.isArray(stations)) return stations;
  for (const st of stations) {
    if (!st || !st.cargo || typeof st.cargo !== 'object') continue;
    for (const k of Object.keys(st.cargo)) {
      const v = st.cargo[k];
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      if (PARCEL_FORMATS.has(v.fmt)) st.cargo[k] = unpackParcels(v);
      else unsupportedFormat('station cargo', v);
    }
  }
  return stations;
}

/**
 * The one serialisation implementation. A generator: `yield` marks a point where the caller may pause
 * (serializeState runs it to the end; serializeStateAsync pauses on its time budget). Output fragments are
 * written to `sink` in order; their concatenation is the result (for classic saves: JSON.stringify(state)).
 * @param {object} state
 * @param {Sink} sink
 * @returns {Generator<void, void, void>}
 */
function* serializeStateSteps(state, sink, opts) {
  // Strip legacy state.traffic and transient _* keys (_nationLogisticsCache, _nationCatchmentCache, _lastNationResearchEvent, _nationEvents)
  const saved = {};
  for (const k of Object.keys(state)) {
    if (k === 'traffic' || (k.startsWith('_') && k !== '_cityBuildingSeq')) continue;
    saved[k] = state[k];
  }
  if (Array.isArray(saved.vehicles) && saved.vehicles.some((v) => v && Object.prototype.hasOwnProperty.call(v, '_customsExportedCargo'))) {
    saved.vehicles = saved.vehicles.map((v) => {
      if (!v || !Object.prototype.hasOwnProperty.call(v, '_customsExportedCargo')) return v;
      const { _customsExportedCargo, ...rest } = v;
      return rest;
    });
  }
  const tilesLen = Array.isArray(saved.map?.tiles) ? saved.map.tiles.length : 0;
  const pack = opts?.pack === false ? false : Boolean(opts?.pack || saved.scenario || tilesLen >= 16384);
  if (!pack) { sink.write(JSON.stringify(saved)); return; }
  const tiles = Array.isArray(saved.map.tiles) ? yield* packTilesSteps(saved.map.tiles) : saved.map.tiles;
  yield;
  const stations = packStations(saved.stations);
  const top = { ...saved, map: { ...saved.map, tiles }, stations };
  // Same bytes as JSON.stringify(top): one entry per own key, undefined/function/symbol values omitted.
  // Written key by key so the work can be sliced between keys.
  let first = true;
  sink.write('{');
  for (const k of Object.keys(top)) {
    const v = top[k];
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
    sink.write((first ? '' : ',') + JSON.stringify(k) + ':');
    first = false;
    yield* stringifySteps(v, sink);
  }
  sink.write('}');
}

const ELEM_CHUNK = 256;
const STR_CHUNK = 64 * 1024;
/**
 * JSON.stringify(v) written to sink as a generator: large arrays (the packed tile signatures, car columns)
 * are written in element chunks with a yield between them. Byte-identical to JSON.stringify (same rules for
 * undefined/function/symbol values in arrays and objects; objects with toJSON are left to JSON.stringify).
 */
function* stringifySteps(v, sink) {
  if (typeof v === 'string' && v.length > STR_CHUNK) {
    // long packed (base64) strings: JSON-escape in pieces (base64 never needs escaping, so this is exact)
    sink.write('"');
    for (let i = 0; i < v.length; i += STR_CHUNK) {
      const piece = v.slice(i, i + STR_CHUNK);
      sink.write(JSON.stringify(piece).slice(1, -1));
      yield;
    }
    sink.write('"');
    return;
  }
  if (v === null || typeof v !== 'object' || typeof v.toJSON === 'function') { sink.write(JSON.stringify(v)); return; }
  if (Array.isArray(v)) {
    if (v.length <= ELEM_CHUNK) { sink.write(JSON.stringify(v)); return; }
    sink.write('[');
    for (let i = 0; i < v.length; i++) {
      if (i) sink.write(',');
      if (i && i % ELEM_CHUNK === 0) yield;
      const e = v[i];
      if (e === undefined || typeof e === 'function' || typeof e === 'symbol') sink.write('null');
      else yield* stringifySteps(e, sink);
    }
    sink.write(']');
    return;
  }
  // plain object: recurse key by key so a big array nested anywhere below is chunked
  sink.write('{');
  let first = true;
  for (const k of Object.keys(v)) {
    const e = v[k];
    if (e === undefined || typeof e === 'function' || typeof e === 'symbol') continue;
    sink.write((first ? '' : ',') + JSON.stringify(k) + ':');
    first = false;
    yield* stringifySteps(e, sink);
  }
  sink.write('}');
}

/** Tiles -> { format, n, sigs: distinct tile JSON strings, runs: RLE of sig indices }. */
function* packTilesSteps(tiles) {
  const ids = new Map(), sigs = [], idx = new Array(tiles.length);
  for (let i = 0; i < tiles.length; i++) {
    if (i && (i % TILE_CHUNK) === 0) yield;
    const s = JSON.stringify(tiles[i]); // exact by construction, so any tile shape round-trips
    let k = ids.get(s);
    if (k === undefined) { k = sigs.length; sigs.push(s); ids.set(s, k); }
    idx[i] = k;
  }
  yield;
  const runs = packRuns(idx);
  yield;
  return { format: 'tiles-rle-v1', n: tiles.length, sigs, runs };
}

/** Inverse of packTiles: every tile is a fresh object (no shared mutable sub-objects). */
function unpackTiles(p) {
  const idx = unpackRuns(p.runs);
  const sigs = p.sigs;
  // parse each distinct signature once; tiles whose fields are all primitives are shallow-copied from it
  const tpl = sigs.map((s) => JSON.parse(s));
  const flat = tpl.map((t) => Object.values(t).every((v) => v === null || typeof v !== 'object'));
  const out = new Array(idx.length);
  for (let i = 0; i < idx.length; i++) {
    const k = idx[i];
    if (k < 0 || k >= sigs.length) throw new Error('Corrupt packed save array: tile signature index out of range');
    out[i] = flat[k] ? { ...tpl[k] } : JSON.parse(sigs[k]);
  }
  return out;
}

function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function b64ToBytes(b64) {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Tile fields and their defaults (legacy compact-tile saves omit default-valued fields). */
const TILE_DEFAULTS = { terrain: 'grass', height: 0, rail: 0, road: 0, building: null, owner: null };

/** Restore default fields on a legacy compact tile. */
function expandTile(t) {
  return Object.assign({}, TILE_DEFAULTS, t, { building: t.building ?? null, owner: t.owner ?? null });
}

/** Core collections every playable save has (migrate fills other lazy fields). */
const CORE_ARRAYS = ['vehicles', 'stations', 'towns', 'industries'];

/**
 * Reject a state that would otherwise load and crash on the first tick: core arrays present, map dimensions
 * consistent with the tile array, and every tile an object. Valid and legacy saves satisfy these.
 * @param {any} state
 */
function validateStateHeader(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('Invalid save data: not an object');
  if (state.version !== SAVE_VERSION) throw new Error(`Unsupported save version ${state.version}`);
  const rev = state.revision || 0;
  if (!Number.isInteger(rev) || rev < 0) throw new Error(`Invalid save revision ${state.revision}`);
  if (rev > SAVE_REVISION) {
    throw new Error(`This save was made by a newer version of the game (revision ${rev}, this build reads up to ${SAVE_REVISION})`);
  }
  if (state.rngState === undefined || state.rngState === null) {
    state.rngState = hashSeed(state.seed !== undefined && state.seed !== null ? state.seed : 1);
  } else if (typeof state.rngState === 'number') {
    if (!Number.isFinite(state.rngState)) throw new Error('Invalid save data: corrupt rngState');
    state.rngState = state.rngState >>> 0;
  } else if (typeof state.rngState === 'string') {
    const trimmed = state.rngState.trim();
    const n = Number(trimmed);
    if (!trimmed || !Number.isFinite(n)) throw new Error('Invalid save data: corrupt rngState');
    state.rngState = n >>> 0;
  } else {
    throw new Error('Invalid save data: corrupt rngState');
  }
  if (typeof state.tick !== 'number' || !Number.isInteger(state.tick) || state.tick < 0) {
    throw new Error('Invalid save data: invalid tick');
  }
  const d = state.date;
  if (
    !d || typeof d !== 'object' || Array.isArray(d) ||
    !Number.isInteger(d.year) ||
    !Number.isInteger(d.month) || d.month < 0 || d.month > 11 ||
    !Number.isInteger(d.day) || d.day < 1 || d.day > 31
  ) {
    throw new Error('Invalid save data: invalid date');
  }
}

function validateState(state) {
  validateStateHeader(state);
  const map = state.map;
  if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('Invalid save data: missing map');
  if (!Array.isArray(map.tiles)) throw new Error('Invalid save data: missing map tiles');
  const w = map.width, h = map.height;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) {
    throw new Error('Invalid save data: bad map dimensions');
  }
  if (map.tiles.length !== w * h) {
    throw new Error(`Invalid save data: ${map.tiles.length} tiles for a ${w}x${h} map`);
  }
  for (let i = 0; i < map.tiles.length; i++) {
    const t = map.tiles[i];
    if (!t || typeof t !== 'object' || Array.isArray(t)) throw new Error(`Invalid save data: tile ${i} is not an object`);
  }
  if (!state.company || typeof state.company !== 'object' || Array.isArray(state.company)) {
    throw new Error('Invalid save data: missing company');
  }
  for (const key of CORE_ARRAYS) {
    if (!Array.isArray(state[key])) throw new Error(`Invalid save data: ${key} is not an array`);
  }
}

/**
 * Parse and validate a save string (or already-parsed object).
 * @param {string|object} json
 * @returns {object} state
 */
export function parseState(json) {
  const state = typeof json === 'string' ? JSON.parse(json) : structuredClone(json);
  validateStateHeader(state);
  if (state && state.map && state.map.tiles && !Array.isArray(state.map.tiles)) {
    if (state.map.tiles.format === 'tiles-rle-v1') state.map.tiles = unpackTiles(state.map.tiles);
    else unsupportedFormat('tiles', state.map.tiles);
  } else if (state && state.map && Array.isArray(state.map.tiles)) {
    // legacy compact tiles: every entry must still be an object before defaults are filled in
    for (let i = 0; i < state.map.tiles.length; i++) {
      const t = state.map.tiles[i];
      if (!t || typeof t !== 'object' || Array.isArray(t)) throw new Error(`Invalid save data: tile ${i} is not an object`);
    }
    state.map.tiles = state.map.tiles.map(expandTile); // legacy compact tiles
  }
  if (state && Array.isArray(state.stations)) unpackStations(state.stations);
  validateState(state);
  const rev = state.revision || 0;
  for (let r = rev; r < SAVE_REVISION; r++) MIGRATIONS[r](state);
  if (SAVE_REVISION) state.revision = SAVE_REVISION;
  return migrate(state);
}

/**
 * Save revision (OpenTTD SaveLoadVersion, simplified): bump SAVE_REVISION when a change needs an explicit
 * conversion of old saves, and append the step to MIGRATIONS (MIGRATIONS[r] upgrades revision r to r + 1).
 * Revision 0 is written as no field at all (lazy), so saves and hashes of existing games stay unchanged.
 * Additive lazy fields need no step: `migrate` below fills their defaults for every save.
 * A save with a higher revision than this build is refused with a clear message instead of loading wrongly.
 */
export const SAVE_REVISION = 0;
/** @type {Array<(state: object) => void>} */
export const MIGRATIONS = [];

/** Settings keys of removed systems (private cars); old saves may still hold them. */
const REMOVED_SETTINGS = ['townTraffic', 'transitModeShift', 'congestionRouting', 'trafficEnvironment', 'rushHourTraffic'];

/** Fill fields added after a save was written (keeps old saves of the same version loadable). */
function migrate(state) {
  // Strip transient _* keys unconditionally (except persistent _cityBuildingSeq)
  for (const k of Object.keys(state)) {
    if (k.startsWith('_') && k !== '_cityBuildingSeq') delete state[k];
  }
  // private-car traffic was removed: drop its state and the settings that only drove it (old saves carry them)
  delete state.traffic;
  if (state.settings && typeof state.settings === 'object') {
    for (const k of REMOVED_SETTINGS) delete state.settings[k];
  }
  state.news ??= [];
  state.depots ??= [];
  state.company.negativeMonths ??= 0;
  if (state.scenario && state.scenario !== 'random' && !SCENARIO_IDS.includes(state.scenario)) throw new Error('Unsupported save: city scenarios (' + state.scenario + ') were removed from the game');
  // curveLimit is NO_LIMIT (Infinity) on a straight path (loco/trainRealistic.js); JSON.stringify
  // writes Infinity as null, so restore it here instead of leaving null for numeric readers.
  if (Array.isArray(state.vehicles)) {
    for (const v of state.vehicles) {
      if (!v) continue;
      if (v.curveLimit === null) v.curveLimit = Infinity;
      if (Object.prototype.hasOwnProperty.call(v, '_customsExportedCargo')) delete v._customsExportedCargo;
    }
  }
  // Harden modern lazy systems only when already present (untouched baseline saves stay byte-identical).
  if (state.cityBuildings !== undefined && !Array.isArray(state.cityBuildings)) {
    state.cityBuildings = [];
  }
  if (Array.isArray(state.cityBuildings)) {
    for (let i = 0; i < state.cityBuildings.length; i++) {
      const b = state.cityBuildings[i];
      if (!b || !b.site || typeof b.site !== 'object') continue;
      const s = b.site;
      if (typeof s.phase !== 'string' || !s.phase) {
        s.phase = b.stage >= 3 ? 'complete' : 'groundworks';
      }
      if (typeof s.laborDelivered !== 'number' || !Number.isFinite(s.laborDelivered)) {
        s.laborDelivered = 0;
      }
      if (typeof s.laborRequired !== 'number' || !Number.isFinite(s.laborRequired) || s.laborRequired <= 0) {
        const w = Math.max(1, Math.trunc(Number(b.w) || 1));
        const h = Math.max(1, Math.trunc(Number(b.h) || 1));
        s.laborRequired = Math.max(10, w * h * 10);
      }
      if (typeof s.machineryEfficiency !== 'number' || !Number.isFinite(s.machineryEfficiency)) {
        s.machineryEfficiency = 0;
      }
    }
  }
  if (state.customs && typeof state.customs === 'object') {
    const c = state.customs;
    for (const nk of ['hardCurrency', 'importSpend', 'exportEarnings', 'totalExports', 'totalImports']) {
      if (c[nk] !== undefined && (typeof c[nk] !== 'number' || !Number.isFinite(c[nk]) || c[nk] < 0)) {
        c[nk] = 0;
      }
    }
    if (!c.customsQueue || typeof c.customsQueue !== 'object' || Array.isArray(c.customsQueue)) {
      c.customsQueue = {
        cycleKey: -1,
        usedUnits: 0,
        capacity: 60,
        throttledUnits: 0,
        byStation: {},
      };
    } else {
      const q = c.customsQueue;
      if (typeof q.cycleKey !== 'number' || !Number.isFinite(q.cycleKey)) q.cycleKey = -1;
      if (typeof q.usedUnits !== 'number' || !Number.isFinite(q.usedUnits)) q.usedUnits = 0;
      if (typeof q.capacity !== 'number' || !Number.isFinite(q.capacity)) q.capacity = 60;
      if (typeof q.throttledUnits !== 'number' || !Number.isFinite(q.throttledUnits)) q.throttledUnits = 0;
      if (!q.byStation || typeof q.byStation !== 'object' || Array.isArray(q.byStation)) q.byStation = {};
    }
    if (!c.priceMultipliers || typeof c.priceMultipliers !== 'object' || Array.isArray(c.priceMultipliers)) {
      c.priceMultipliers = { east: {}, west: {} };
    } else {
      if (!c.priceMultipliers.east || typeof c.priceMultipliers.east !== 'object' || Array.isArray(c.priceMultipliers.east)) {
        c.priceMultipliers.east = {};
      }
      if (!c.priceMultipliers.west || typeof c.priceMultipliers.west !== 'object' || Array.isArray(c.priceMultipliers.west)) {
        c.priceMultipliers.west = {};
      }
    }
    if (!c.byBloc || typeof c.byBloc !== 'object' || Array.isArray(c.byBloc)) {
      c.byBloc = {
        east: { exports: {}, imports: {}, local: 0, hard: 0, importCost: 0 },
        west: { exports: {}, imports: {}, local: 0, hard: 0, importCost: 0 },
      };
    } else {
      for (const bloc of ['east', 'west']) {
        const b = c.byBloc[bloc];
        if (!b || typeof b !== 'object' || Array.isArray(b)) {
          c.byBloc[bloc] = { exports: {}, imports: {}, local: 0, hard: 0, importCost: 0 };
        } else {
          if (!b.exports || typeof b.exports !== 'object' || Array.isArray(b.exports)) b.exports = {};
          if (!b.imports || typeof b.imports !== 'object' || Array.isArray(b.imports)) b.imports = {};
          if (typeof b.local !== 'number' || !Number.isFinite(b.local)) b.local = 0;
          if (typeof b.hard !== 'number' || !Number.isFinite(b.hard)) b.hard = 0;
          if (typeof b.importCost !== 'number' || !Number.isFinite(b.importCost)) b.importCost = 0;
        }
      }
    }
  }
  if (state.wasteNetwork && typeof state.wasteNetwork === 'object') {
    if (Array.isArray(state.wasteNetwork)) {
      state.wasteNetwork = {
        generated: 0,
        capacity: 0,
        processed: 0,
        uncollectedWaste: 0,
        wasteRatio: 1,
        centers: 0,
        overflow: false,
      };
    } else {
      const wn = state.wasteNetwork;
      if (typeof wn.generated !== 'number' || !Number.isFinite(wn.generated) || wn.generated < 0) wn.generated = 0;
      if (typeof wn.capacity !== 'number' || !Number.isFinite(wn.capacity) || wn.capacity < 0) wn.capacity = 0;
      if (typeof wn.processed !== 'number' || !Number.isFinite(wn.processed) || wn.processed < 0) wn.processed = 0;
      if (typeof wn.uncollectedWaste !== 'number' || !Number.isFinite(wn.uncollectedWaste) || wn.uncollectedWaste < 0) wn.uncollectedWaste = 0;
      if (typeof wn.wasteRatio !== 'number' || !Number.isFinite(wn.wasteRatio)) {
        wn.wasteRatio = 1;
      } else {
        wn.wasteRatio = Math.max(0, Math.min(1, wn.wasteRatio));
      }
      if (typeof wn.centers !== 'number' || !Number.isFinite(wn.centers) || wn.centers < 0) {
        wn.centers = 0;
      } else {
        wn.centers = Math.floor(wn.centers);
      }
      if (typeof wn.overflow !== 'boolean') {
        wn.overflow = wn.wasteRatio < 1;
      }
    }
  }
  if (state.construction && typeof state.construction === 'object') {
    const con = state.construction;
    if (con.jobs !== undefined && !Array.isArray(con.jobs)) con.jobs = [];
    if (Array.isArray(con.jobs)) {
      let maxJobId = 0;
      con.jobs = con.jobs.filter((j) => j && typeof j === 'object');
      for (let i = 0; i < con.jobs.length; i++) {
        const j = con.jobs[i];
        if (typeof j.id === 'number' && Number.isFinite(j.id) && j.id > maxJobId) {
          maxJobId = Math.floor(j.id);
        }
        if (typeof j.progress !== 'number' || !Number.isFinite(j.progress)) j.progress = 0;
        if (typeof j.elapsedTicks !== 'number' || !Number.isFinite(j.elapsedTicks)) j.elapsedTicks = 0;
      }
      if (con.nextId !== undefined || maxJobId > 0) {
        const curNextId = typeof con.nextId === 'number' && Number.isFinite(con.nextId) ? Math.floor(con.nextId) : 1;
        con.nextId = Math.max(1, curNextId, maxJobId + 1);
      }
      if (con.nextJobId !== undefined) {
        const curNextJobId = typeof con.nextJobId === 'number' && Number.isFinite(con.nextJobId) ? Math.floor(con.nextJobId) : 1;
        con.nextJobId = Math.max(1, curNextJobId, maxJobId + 1);
      }
    }
    if (!Array.isArray(con.offices)) con.offices = [];
    let maxOfficeId = 0;
    let maxVehicleId = 0;
    for (let i = 0; i < con.offices.length; i++) {
      const o = con.offices[i];
      if (!o) continue;
      if (typeof o.id === 'number' && Number.isFinite(o.id) && o.id > maxOfficeId) {
        maxOfficeId = Math.floor(o.id);
      }
      if (Array.isArray(o.vehicles)) {
        for (let j = 0; j < o.vehicles.length; j++) {
          const v = o.vehicles[j];
          if (v && typeof v.id === 'number' && Number.isFinite(v.id) && v.id > maxVehicleId) {
            maxVehicleId = Math.floor(v.id);
          }
        }
      }
    }
    const curNextOffice = typeof con.nextOfficeId === 'number' && Number.isFinite(con.nextOfficeId)
      ? Math.floor(con.nextOfficeId)
      : 1;
    con.nextOfficeId = Math.max(1, curNextOffice, maxOfficeId + 1);
    if (maxVehicleId > 0 || con.nextVehicleId !== undefined) {
      const curNextVehicle = typeof con.nextVehicleId === 'number' && Number.isFinite(con.nextVehicleId)
        ? Math.floor(con.nextVehicleId)
        : 1;
      con.nextVehicleId = Math.max(1, curNextVehicle, maxVehicleId + 1);
    }
    if (Array.isArray(con.railOffices) || con.nextRailOfficeId !== undefined) {
      if (!Array.isArray(con.railOffices)) con.railOffices = [];
      let maxRailOfficeId = 0;
      for (let i = 0; i < con.railOffices.length; i++) {
        const o = con.railOffices[i];
        if (o && typeof o.id === 'number' && Number.isFinite(o.id) && o.id > maxRailOfficeId) {
          maxRailOfficeId = Math.floor(o.id);
        }
      }
      const curNextRailOffice = typeof con.nextRailOfficeId === 'number' && Number.isFinite(con.nextRailOfficeId)
        ? Math.floor(con.nextRailOfficeId)
        : 1;
      con.nextRailOfficeId = Math.max(1, curNextRailOffice, maxRailOfficeId + 1);
    }
    if (Array.isArray(con.tracklayers) || con.nextTracklayerId !== undefined) {
      if (!Array.isArray(con.tracklayers)) con.tracklayers = [];
      let maxTracklayerId = 0;
      for (let i = 0; i < con.tracklayers.length; i++) {
        const u = con.tracklayers[i];
        if (u && typeof u.id === 'number' && Number.isFinite(u.id) && u.id > maxTracklayerId) {
          maxTracklayerId = Math.floor(u.id);
        }
      }
      const curNextTracklayer = typeof con.nextTracklayerId === 'number' && Number.isFinite(con.nextTracklayerId)
        ? Math.floor(con.nextTracklayerId)
        : 1;
      con.nextTracklayerId = Math.max(1, curNextTracklayer, maxTracklayerId + 1);
    }
  }
  if (state.utilityLinks !== undefined && state.utilityLinks !== null) {
    if (typeof state.utilityLinks !== 'object' || Array.isArray(state.utilityLinks)) {
      state.utilityLinks = { nextId: 1, links: [] };
    } else {
      const ul = state.utilityLinks;
      if (!Array.isArray(ul.links)) ul.links = [];
      let maxUlId = 0;
      for (let i = 0; i < ul.links.length; i++) {
        const l = ul.links[i];
        if (l && typeof l.id === 'number' && Number.isFinite(l.id) && l.id > maxUlId) {
          maxUlId = Math.floor(l.id);
        }
      }
      const curNextUl = typeof ul.nextId === 'number' && Number.isFinite(ul.nextId)
        ? Math.floor(ul.nextId)
        : 1;
      ul.nextId = Math.max(1, curNextUl, maxUlId + 1);
    }
  }
  if (state.factoryConduits !== undefined && state.factoryConduits !== null) {
    if (typeof state.factoryConduits !== 'object' || Array.isArray(state.factoryConduits)) {
      state.factoryConduits = { nextId: 1, links: [] };
    } else {
      const fc = state.factoryConduits;
      if (!Array.isArray(fc.links)) fc.links = [];
      const validBuildingIds = new Set();
      if (Array.isArray(state.cityBuildings)) {
        for (let i = 0; i < state.cityBuildings.length; i++) {
          const b = state.cityBuildings[i];
          if (b && b.id != null) validBuildingIds.add(b.id);
        }
      }
      let maxFcId = 0;
      const kept = [];
      for (let i = 0; i < fc.links.length; i++) {
        const l = fc.links[i];
        if (!l) continue;
        if (typeof l.id === 'number' && Number.isFinite(l.id) && l.id > maxFcId) {
          maxFcId = Math.floor(l.id);
        }
        if (validBuildingIds.has(l.fromId) && validBuildingIds.has(l.toId)) {
          kept.push(l);
        }
      }
      fc.links = kept;
      const curNextFc = typeof fc.nextId === 'number' && Number.isFinite(fc.nextId)
        ? Math.floor(fc.nextId)
        : 1;
      fc.nextId = Math.max(1, curNextFc, maxFcId + 1);
    }
  }
  if (state.mpVictory !== undefined && state.mpVictory !== null) {
    const validModes = ['sandbox', 'age5', 'age6', 'net_worth'];
    const mv = typeof state.mpVictory === 'object' && !Array.isArray(state.mpVictory)
      ? state.mpVictory
      : {};
    const mode = typeof mv.mode === 'string' && validModes.includes(mv.mode) ? mv.mode : 'sandbox';
    const target = typeof mv.target === 'number' && Number.isFinite(mv.target)
      ? Math.max(100_000, Math.min(1_000_000_000, Math.trunc(mv.target)))
      : 5_000_000;
    const winner = mv.winner && typeof mv.winner === 'object' && !Array.isArray(mv.winner)
      ? mv.winner
      : null;
    state.mpVictory = { mode, target, winner };
  }
  if (state.workforce && typeof state.workforce === 'object') {
    if (!state.workforce.deliveredByBuilding || typeof state.workforce.deliveredByBuilding !== 'object' || Array.isArray(state.workforce.deliveredByBuilding)) {
      state.workforce.deliveredByBuilding = {};
    }
  }
  if (state.supplyChain && typeof state.supplyChain === 'object') {
    const sc = state.supplyChain;
    if (!sc.stockpile || typeof sc.stockpile !== 'object') sc.stockpile = {};
    if (!sc.dailyIn || typeof sc.dailyIn !== 'object') sc.dailyIn = {};
    if (!sc.dailyOut || typeof sc.dailyOut !== 'object') sc.dailyOut = {};
    if (!sc.totalProduced || typeof sc.totalProduced !== 'object') sc.totalProduced = {};
    if (!Array.isArray(sc.shortages)) sc.shortages = [];
    if (typeof sc.lastCycleTick !== 'number' || !Number.isFinite(sc.lastCycleTick)) sc.lastCycleTick = 0;
    if (typeof sc.dailyRevenue !== 'number' || !Number.isFinite(sc.dailyRevenue)) sc.dailyRevenue = 0;
  }
  if (state.supplyFreight && typeof state.supplyFreight === 'object') {
    const sf = state.supplyFreight;
    if (typeof sf.bridgedStations !== 'number' || !Number.isFinite(sf.bridgedStations)) sf.bridgedStations = 0;
    if (typeof sf.totalLoadedToRail !== 'number' || !Number.isFinite(sf.totalLoadedToRail)) sf.totalLoadedToRail = 0;
    if (typeof sf.totalDeliveredFromRail !== 'number' || !Number.isFinite(sf.totalDeliveredFromRail)) sf.totalDeliveredFromRail = 0;
  }
  if (state.dispatchTrips !== undefined && state.dispatchTrips !== null) {
    if (typeof state.dispatchTrips !== 'object' || Array.isArray(state.dispatchTrips)) {
      state.dispatchTrips = { nextTripId: 1, trips: [] };
    } else {
      const dt = state.dispatchTrips;
      if (!Array.isArray(dt.trips)) dt.trips = [];
      let maxTripId = 0;
      for (let i = 0; i < dt.trips.length; i++) {
        const t = dt.trips[i];
        if (t && typeof t.id === 'number' && Number.isFinite(t.id) && t.id > maxTripId) {
          maxTripId = Math.trunc(t.id);
        }
      }
      const curNext = typeof dt.nextTripId === 'number' && Number.isFinite(dt.nextTripId)
        ? Math.trunc(dt.nextTripId)
        : 1;
      dt.nextTripId = Math.max(1, curNext, maxTripId + 1);
    }
  }
  function hardenResearch(r) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) {
      return { points: 0, totalEarned: 0, unlocked: [], activeTechId: null, dailyRp: 0, educationLevel: 0 };
    }
    if (typeof r.points !== 'number' || !Number.isFinite(r.points)) r.points = 0;
    if (typeof r.totalEarned !== 'number' || !Number.isFinite(r.totalEarned)) r.totalEarned = 0;
    if (!Array.isArray(r.unlocked)) r.unlocked = [];
    if (typeof r.activeTechId !== 'string') r.activeTechId = null;
    if (typeof r.dailyRp !== 'number' || !Number.isFinite(r.dailyRp)) r.dailyRp = 0;
    if (typeof r.educationLevel !== 'number' || !Number.isFinite(r.educationLevel)) r.educationLevel = 0;
    return r;
  }
  if (state.research !== undefined && state.research !== null) {
    state.research = hardenResearch(state.research);
  }
  if (Array.isArray(state.rivals)) {
    for (let i = 0; i < state.rivals.length; i++) {
      const rv = state.rivals[i];
      if (!rv || typeof rv !== 'object') continue;
      if (rv.research !== undefined && rv.research !== null) {
        rv.research = hardenResearch(rv.research);
      }
      if (rv.hardCurrency !== undefined && (typeof rv.hardCurrency !== 'number' || !Number.isFinite(rv.hardCurrency) || rv.hardCurrency < 0)) {
        rv.hardCurrency = 0;
      }
      if (rv.hardDebt !== undefined && (typeof rv.hardDebt !== 'number' || !Number.isFinite(rv.hardDebt) || rv.hardDebt < 0)) {
        rv.hardDebt = 0;
      }
      if (rv.playerShares !== undefined) {
        const ps = Number(rv.playerShares);
        rv.playerShares = Number.isFinite(ps) ? Math.max(0, Math.min(4, Math.trunc(ps))) : 0;
      }
      if (rv.sharesByOwner !== undefined) {
        if (!rv.sharesByOwner || typeof rv.sharesByOwner !== 'object' || Array.isArray(rv.sharesByOwner)) {
          delete rv.sharesByOwner;
        } else {
          for (const oid of Object.keys(rv.sharesByOwner)) {
            const cnt = Number(rv.sharesByOwner[oid]);
            if (!Number.isFinite(cnt) || Math.trunc(cnt) <= 0) delete rv.sharesByOwner[oid];
            else rv.sharesByOwner[oid] = Math.min(4, Math.trunc(cnt));
          }
          if (Object.keys(rv.sharesByOwner).length === 0) delete rv.sharesByOwner;
        }
      }
    }
  }

  // Lazy-present hardening for heatingNetwork, powerGrid, waterNetwork, technicalServices, stateBudget
  const hardenNumericMap = (obj, nonNegKeys, ratioKeys = []) => {
    for (let i = 0; i < nonNegKeys.length; i++) {
      const k = nonNegKeys[i];
      if (obj[k] !== undefined && (typeof obj[k] !== 'number' || !Number.isFinite(obj[k]) || obj[k] < 0)) {
        obj[k] = 0;
      }
    }
    for (let i = 0; i < ratioKeys.length; i++) {
      const k = ratioKeys[i];
      if (obj[k] !== undefined) {
        const v = Number(obj[k]);
        obj[k] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
      }
    }
  };
  if (state.heatingNetwork !== undefined && state.heatingNetwork !== null) {
    if (typeof state.heatingNetwork !== 'object' || Array.isArray(state.heatingNetwork)) {
      state.heatingNetwork = { supply: 0, demand: 0, coverage: 1 };
    } else {
      hardenNumericMap(state.heatingNetwork, ['supply', 'demand', 'totalSupply', 'totalDemand', 'plants'], ['coverage', 'ratio']);
    }
  }
  if (state.powerGrid !== undefined && state.powerGrid !== null) {
    if (typeof state.powerGrid !== 'object' || Array.isArray(state.powerGrid)) {
      state.powerGrid = { totalSupplyMw: 0, totalDemandMw: 0, coverage: 1 };
    } else {
      hardenNumericMap(state.powerGrid, ['totalSupplyMw', 'totalDemandMw', 'supply', 'demand', 'plants'], ['coverage', 'ratio']);
    }
  }
  if (state.waterNetwork !== undefined && state.waterNetwork !== null) {
    if (typeof state.waterNetwork !== 'object' || Array.isArray(state.waterNetwork)) {
      state.waterNetwork = { supply: 0, demand: 0, sewageLoad: 0, coverage: 1 };
    } else {
      hardenNumericMap(state.waterNetwork, ['supply', 'demand', 'totalSupply', 'totalDemand', 'sewageLoad', 'sewageCapacity'], ['coverage', 'ratio']);
    }
  }
  if (state.technicalServices !== undefined && state.technicalServices !== null) {
    if (typeof state.technicalServices !== 'object' || Array.isArray(state.technicalServices)) {
      state.technicalServices = { nextTripId: 1, trips: [] };
    } else {
      const ts = state.technicalServices;
      if (!Array.isArray(ts.trips)) ts.trips = [];
      let maxTsId = 0;
      for (let i = 0; i < ts.trips.length; i++) {
        const t = ts.trips[i];
        if (t && typeof t.id === 'number' && Number.isFinite(t.id) && t.id > maxTsId) {
          maxTsId = Math.trunc(t.id);
        }
      }
      if (ts.nextTripId !== undefined || maxTsId > 0) {
        const curNext = typeof ts.nextTripId === 'number' && Number.isFinite(ts.nextTripId) ? Math.trunc(ts.nextTripId) : 1;
        ts.nextTripId = Math.max(1, curNext, maxTsId + 1);
      }
    }
  }
  if (state.stateBudget !== undefined && state.stateBudget !== null) {
    if (typeof state.stateBudget !== 'object' || Array.isArray(state.stateBudget)) {
      state.stateBudget = { hardDebt: 0, bankrupt: false, hardBankrupt: false, bankruptMonths: 0, tradeAccum: 0, history: [] };
    } else {
      const sb = state.stateBudget;
      if (typeof sb.hardDebt !== 'number' || !Number.isFinite(sb.hardDebt) || sb.hardDebt < 0) sb.hardDebt = 0;
      if (typeof sb.bankruptMonths !== 'number' || !Number.isFinite(sb.bankruptMonths) || sb.bankruptMonths < 0) sb.bankruptMonths = 0;
      if (sb.tradeAccum !== undefined && (typeof sb.tradeAccum !== 'number' || !Number.isFinite(sb.tradeAccum))) sb.tradeAccum = 0;
      if (sb.bankrupt !== undefined && typeof sb.bankrupt !== 'boolean') sb.bankrupt = Boolean(sb.bankrupt);
      if (sb.hardBankrupt !== undefined && typeof sb.hardBankrupt !== 'boolean') sb.hardBankrupt = Boolean(sb.hardBankrupt);
      if (sb.history !== undefined && !Array.isArray(sb.history)) sb.history = [];
    }
  }

  // Prune orphaned path-signal reservations in state.resv and v.resv
  const validVehicleIds = new Set();
  for (let i = 0; i < state.vehicles.length; i++) {
    const v = state.vehicles[i];
    if (v && v.id != null) validVehicleIds.add(v.id);
  }
  const tileCount = state.map.tiles.length;
  if (state.resv !== undefined) {
    if (!state.resv || typeof state.resv !== 'object' || Array.isArray(state.resv)) {
      delete state.resv;
    } else {
      let keptResv = 0;
      for (const k of Object.keys(state.resv)) {
        const idx = Number(k);
        const vid = state.resv[k];
        if (!Number.isInteger(idx) || idx < 0 || idx >= tileCount || !validVehicleIds.has(vid)) {
          delete state.resv[k];
        } else {
          keptResv++;
        }
      }
      if (keptResv === 0) delete state.resv;
    }
  }
  for (let i = 0; i < state.vehicles.length; i++) {
    const v = state.vehicles[i];
    if (!v || v.resv === undefined) continue;
    if (!Array.isArray(v.resv)) {
      delete v.resv;
      continue;
    }
    const kept = v.resv.filter((idx) => (
      Number.isInteger(idx) &&
      idx >= 0 &&
      idx < tileCount &&
      (!state.resv || state.resv[idx] === v.id)
    ));
    if (kept.length > 0) v.resv = kept;
    else delete v.resv;
  }
  if (state.analyticsHistory !== undefined) {
    if (!Array.isArray(state.analyticsHistory)) {
      state.analyticsHistory = [];
    } else if (state.analyticsHistory.length > 60) {
      state.analyticsHistory = state.analyticsHistory.slice(-60);
    }
  }
  if (state.cityEvents !== undefined && state.cityEvents !== null) {
    const ce = typeof state.cityEvents === 'object' ? state.cityEvents : {};
    state.cityEvents = {
      active: ce.active ?? null,
      history: Array.isArray(ce.history) ? ce.history.slice(-20) : [],
      nextCheckTick: Number.isFinite(ce.nextCheckTick) ? ce.nextCheckTick : 0,
    };
  }
  // Harden Nation Mode state only when present (keeps classic/baseline saves byte-identical).
  const hasNation = Boolean(
    (state.nation && typeof state.nation === 'object') ||
    Array.isArray(state.nationBuildings) ||
    Array.isArray(state.nationConstructionSites) ||
    Array.isArray(state.nationConvoys)
  );
  if (hasNation) {
    for (const k of Object.keys(state)) {
      if (k.startsWith('_') && k !== '_cityBuildingSeq') delete state[k];
    }
    if (!state.nationPower || typeof state.nationPower !== 'object') {
      state.nationPower = { generatedMW: 0, demandMW: 0, ratio: 1 };
    } else {
      if (typeof state.nationPower.generatedMW !== 'number' || !Number.isFinite(state.nationPower.generatedMW)) {
        state.nationPower.generatedMW = 0;
      }
      if (typeof state.nationPower.demandMW !== 'number' || !Number.isFinite(state.nationPower.demandMW)) {
        state.nationPower.demandMW = 0;
      }
      if (typeof state.nationPower.ratio !== 'number' || !Number.isFinite(state.nationPower.ratio)) {
        state.nationPower.ratio = 1;
      }
    }
    const defaultNationServices = {
      waterSupply: 0,
      waterDemand: 0,
      waterRatio: 1,
      sewageCapacity: 0,
      sewageRatio: 1,
      heatingCapacity: 0,
      heatingRatio: 1,
      healthCapacity: 0,
      healthRatio: 1,
      fireCoverage: 0,
      marketCoverage: 0,
      storageCap: 500,
      fuelStationActive: false,
      customsExportPerDay: 0,
    };
    if (!state.nationServices || typeof state.nationServices !== 'object' || Array.isArray(state.nationServices)) {
      state.nationServices = { ...defaultNationServices };
    } else {
      const ratioKeys = ['waterRatio', 'sewageRatio', 'heatingRatio', 'healthRatio'];
      const nonNegKeys = [
        'waterSupply',
        'waterDemand',
        'sewageCapacity',
        'heatingCapacity',
        'healthCapacity',
        'fireCoverage',
        'marketCoverage',
        'customsExportPerDay',
      ];
      for (let i = 0; i < ratioKeys.length; i++) {
        const k = ratioKeys[i];
        const v = state.nationServices[k];
        state.nationServices[k] = typeof v === 'number' && Number.isFinite(v)
          ? Math.max(0, Math.min(1, v))
          : 1;
      }
      for (let i = 0; i < nonNegKeys.length; i++) {
        const k = nonNegKeys[i];
        const v = state.nationServices[k];
        state.nationServices[k] = typeof v === 'number' && Number.isFinite(v)
          ? Math.max(0, v)
          : 0;
      }
      const rawCap = state.nationServices.storageCap;
      state.nationServices.storageCap = typeof rawCap === 'number' && Number.isFinite(rawCap)
        ? Math.max(500, rawCap)
        : 500;
      state.nationServices.fuelStationActive = Boolean(state.nationServices.fuelStationActive);
    }
    if (!Array.isArray(state.nationBuildings)) state.nationBuildings = [];
    if (!Array.isArray(state.nationConstructionSites)) state.nationConstructionSites = [];
    if (!Array.isArray(state.nationConvoys)) state.nationConvoys = [];

    const parseIdNum = (id) => {
      if (typeof id === 'number' && Number.isFinite(id)) return Math.floor(id);
      if (typeof id === 'string') {
        const m = /(\d+)$/.exec(id);
        if (m) return parseInt(m[1], 10);
      }
      return 0;
    };

    let maxNbId = 0;
    for (let i = 0; i < state.nationBuildings.length; i++) {
      const b = state.nationBuildings[i];
      if (b) maxNbId = Math.max(maxNbId, parseIdNum(b.id));
    }
    for (let i = 0; i < state.nationConstructionSites.length; i++) {
      const s = state.nationConstructionSites[i];
      if (s) maxNbId = Math.max(maxNbId, parseIdNum(s.id));
    }
    const curNextNb = typeof state.nextNationBuildingId === 'number' && Number.isFinite(state.nextNationBuildingId)
      ? Math.floor(state.nextNationBuildingId)
      : 1;
    state.nextNationBuildingId = Math.max(1, curNextNb, maxNbId + 1);

    let maxNcId = 0;
    for (let i = 0; i < state.nationConvoys.length; i++) {
      const c = state.nationConvoys[i];
      if (c) maxNcId = Math.max(maxNcId, parseIdNum(c.id));
    }
    const curNextNc = typeof state.nextNationConvoyId === 'number' && Number.isFinite(state.nextNationConvoyId)
      ? Math.floor(state.nextNationConvoyId)
      : 1;
    state.nextNationConvoyId = Math.max(1, curNextNc, maxNcId + 1);

    const map = state.map;
    if (map && Array.isArray(map.tiles)) {
      const restoreFootprint = (item, type) => {
        if (!item || !Number.isInteger(item.x) || !Number.isInteger(item.y)) return;
        const def = item.buildingId ? NATION_BUILDING_BY_ID[item.buildingId] : null;
        const fp = Array.isArray(item.footprint) && item.footprint.length >= 2
          ? item.footprint
          : (def && Array.isArray(def.footprint) ? def.footprint : [1, 1]);
        const fw = Math.max(1, fp[0] | 0);
        const fh = Math.max(1, fp[1] | 0);
        for (let dy = 0; dy < fh; dy++) {
          for (let dx = 0; dx < fw; dx++) {
            const tx = item.x + dx;
            const ty = item.y + dy;
            if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
            const tile = map.tiles[ty * map.width + tx];
            const canUpgradeSite =
              type === 'nation' &&
              tile &&
              tile.building &&
              tile.building.type === 'nation_site' &&
              tile.building.id === item.id;
            if (tile && (!tile.building || canUpgradeSite)) {
              tile.building = {
                type,
                id: item.id,
                buildingId: item.buildingId,
                ox: item.x,
                oy: item.y,
                dx,
                dy,
                fw,
                fh,
              };
            }
          }
        }
      };
      for (let i = 0; i < state.nationBuildings.length; i++) {
        restoreFootprint(state.nationBuildings[i], 'nation');
      }
      for (let i = 0; i < state.nationConstructionSites.length; i++) {
        restoreFootprint(state.nationConstructionSites[i], 'nation_site');
      }
    }
  }
  if (!state.hasZones) {
    for (let i = 0; i < state.map.tiles.length; i++) {
      if (state.map.tiles[i].zone) { state.hasZones = true; break; }
    }
  }
  return state;
}

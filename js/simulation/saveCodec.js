import { SAVE_REVISION } from './saveMigrate.js';

/**
 * Save codec: RLE, varint, station parcel packing, tile dictionary/RLE packing,
 * and chunked JSON stringification generator.
 */

/** Yield to the caller every this many tiles / cars (the driver decides whether to yield to the event loop). */
const TILE_CHUNK = 1024;
const ELEM_CHUNK = 256;
const STR_CHUNK = 64 * 1024;

/** Collects the output fragments of the generator; take() returns and clears what it has so far. */
export class Sink {
  constructor() { this.parts = []; this.len = 0; this.keep = []; this.done = false; }
  write(str) { this.parts.push(str); this.len += str.length; }
  take() { const s = this.parts.join(''); this.parts = []; this.len = 0; return s; }
}

/** Run a generator to completion. */
export function drainSync(gen) {
  for (;;) {
    if (gen.next().done) return;
  }
}

/** Yield to the event loop (a macrotask, so input and rendering run between slices). */
export function nextTurn() {
  if (typeof MessageChannel === 'function') {
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
      ch.port2.postMessage(0);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function b64ToBytes(b64) {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Pack an array of non-negative integers as run-length pairs in binary (base64). Null if not packable. */
export function packRuns(arr) {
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
export function unpackRuns(p) {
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
export function unsupportedFormat(what, x) {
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

export function packParcels(list) {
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

export function unpackParcels(p) {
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
export function packStations(stations) {
  if (!Array.isArray(stations)) return stations;
  return stations.map((st) => {
    if (!st || !st.cargo || typeof st.cargo !== 'object') return st;
    const cargo = {};
    for (const k of Object.keys(st.cargo)) cargo[k] = packParcels(st.cargo[k]);
    return { ...st, cargo };
  });
}

export function unpackStations(stations) {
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
 * JSON.stringify(v) written to sink as a generator: large arrays (the packed tile signatures, car columns)
 * are written in element chunks with a yield between them. Byte-identical to JSON.stringify (same rules for
 * undefined/function/symbol values in arrays and objects; objects with toJSON are left to JSON.stringify).
 */
export function* stringifySteps(v, sink) {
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

const STD_TILE_KEYS = ['terrain', 'height', 'rail', 'road', 'building', 'owner'];

function isPlainJsonString(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x22 || c === 0x5c || (c >= 0xd800 && c <= 0xdfff)) return false;
  }
  return true;
}

/**
 * Fast-path canonical JSON builder for standard plain primitive tiles:
 * `{ terrain, height, rail, road, building: null, owner }` with exact key order and no extra keys.
 * Returns null if the tile has non-standard keys, different key order, a non-null building, or
 * values requiring JSON escaping/special handling — caller falls back to `JSON.stringify(t)`.
 * Produces 100% byte-identical output to `JSON.stringify(t)`.
 * @param {any} t
 * @returns {string|null}
 */
export function fastPlainTileJson(t) {
  if (!t || typeof t !== 'object' || t.building !== null || Object.getPrototypeOf(t) !== Object.prototype) {
    return null;
  }
  let idx = 0;
  for (const k in t) {
    if (idx >= 6 || k !== STD_TILE_KEYS[idx]) return null;
    idx++;
  }
  if (idx !== 6) return null;

  const terrain = t.terrain;
  if (typeof terrain !== 'string') return null;
  if (
    terrain !== 'grass' &&
    terrain !== 'water' &&
    terrain !== 'forest' &&
    terrain !== 'desert' &&
    terrain !== 'snow' &&
    terrain !== 'rock' &&
    !isPlainJsonString(terrain)
  ) {
    return null;
  }

  const height = t.height;
  const rail = t.rail;
  const road = t.road;
  if (
    typeof height !== 'number' || !Number.isFinite(height) ||
    typeof rail !== 'number' || !Number.isFinite(rail) ||
    typeof road !== 'number' || !Number.isFinite(road)
  ) {
    return null;
  }

  const owner = t.owner;
  let ownerJson;
  if (owner === null) {
    ownerJson = 'null';
  } else if (typeof owner === 'number' && Number.isFinite(owner)) {
    ownerJson = String(owner);
  } else if (typeof owner === 'string' && isPlainJsonString(owner)) {
    ownerJson = '"' + owner + '"';
  } else {
    return null;
  }

  return `{"terrain":"${terrain}","height":${height},"rail":${rail},"road":${road},"building":null,"owner":${ownerJson}}`;
}

/** Tiles -> { format, n, sigs: distinct tile JSON strings, runs: RLE of sig indices }. */
export function* packTilesSteps(tiles) {
  const ids = new Map(), sigs = [], idx = new Array(tiles.length);
  for (let i = 0; i < tiles.length; i++) {
    if (i && (i % TILE_CHUNK) === 0) yield;
    const t = tiles[i];
    const s = fastPlainTileJson(t) ?? JSON.stringify(t); // byte-identical to JSON.stringify(t)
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
export function unpackTiles(p) {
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

/** Tile fields and their defaults (legacy compact-tile saves omit default-valued fields). */
const TILE_DEFAULTS = { terrain: 'grass', height: 0, rail: 0, road: 0, building: null, owner: null };

/** Restore default fields on a legacy compact tile. */
export function expandTile(t) {
  return Object.assign({}, TILE_DEFAULTS, t, { building: t.building ?? null, owner: t.owner ?? null });
}

/**
 * The one serialisation implementation. A generator: `yield` marks a point where the caller may pause
 * (serializeState runs it to the end; serializeStateAsync pauses on its time budget). Output fragments are
 * written to `sink` in order; their concatenation is the result (for classic saves: JSON.stringify(state)).
 * @param {object} state
 * @param {Sink} sink
 * @param {{pack?:boolean}} [opts]
 * @returns {Generator<void, void, void>}
 */
export function* serializeStateSteps(state, sink, opts) {
  // Strip legacy state.traffic and transient _* keys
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
  if (SAVE_REVISION) saved.revision = SAVE_REVISION; // stamp so rev-1+ saves never re-run old migrations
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

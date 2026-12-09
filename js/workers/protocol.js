/**
 * Wave 19A Track 2 — Multi-Core Worker Pool Protocol.
 * Versioned message envelopes, FNV-1a 32-bit dirty-signature hashing,
 * and Transferable ArrayBuffer packing/unpacking helpers.
 *
 * Pure ES module — ZERO DOM, ZERO Math.random, ZERO UI/renderer imports.
 */

export const PROTOCOL_VERSION = 1;

export const ROLE_ECON = 'econ';
export const ROLE_SPATIAL = 'spatial';
export const ROLE_PATH = 'path';
export const WORKER_ROLES = Object.freeze([ROLE_ECON, ROLE_SPATIAL, ROLE_PATH]);

export const MSG_JOB = 'job';
export const MSG_RESULT = 'result';
export const MSG_ERROR = 'error';
export const MSG_CACHE_EVICT = 'cache_evict';
export const MSG_PING = 'ping';
export const MSG_PONG = 'pong';

export const FNV1A_OFFSET = 0x811c9dc5;
export const FNV1A_PRIME = 0x01000193; // 16777619

/**
 * Mix a single integer/byte value into an FNV-1a 32-bit hash accumulator.
 * @param {number} hash
 * @param {number} value
 * @returns {number} unsigned 32-bit hash
 */
export function fnv1a32Update(hash, value) {
  return (Math.imul((hash ^ (value | 0)) >>> 0, FNV1A_PRIME)) >>> 0;
}

/**
 * Deterministic 32-bit FNV-1a hash over a byte array, TypedArray, or ArrayBuffer.
 * @param {ArrayBufferView|ArrayBuffer|number[]} data
 * @param {number} [seed=FNV1A_OFFSET]
 * @returns {number} unsigned 32-bit hash
 */
export function fnv1a32Bytes(data, seed = FNV1A_OFFSET) {
  let h = seed >>> 0;
  if (!data) return h;

  let bytes;
  if (data instanceof Uint8Array) {
    bytes = data;
  } else if (ArrayBuffer.isView(data)) {
    bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  } else if (data instanceof ArrayBuffer) {
    bytes = new Uint8Array(data);
  } else if (Array.isArray(data)) {
    for (let i = 0; i < data.length; i++) {
      h = Math.imul(h ^ (data[i] & 0xff), FNV1A_PRIME) >>> 0;
    }
    return h;
  } else {
    return h;
  }

  for (let i = 0; i < bytes.length; i++) {
    h = Math.imul(h ^ bytes[i], FNV1A_PRIME) >>> 0;
  }
  return h;
}

/**
 * Deterministic 32-bit FNV-1a hash over a JS string (UTF-16 code units).
 * @param {string} str
 * @param {number} [seed=FNV1A_OFFSET]
 * @returns {number} unsigned 32-bit hash
 */
export function fnv1a32String(str, seed = FNV1A_OFFSET) {
  let h = seed >>> 0;
  if (typeof str !== 'string') str = String(str ?? '');
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h = Math.imul(h ^ (c & 0xff), FNV1A_PRIME) >>> 0;
    if (c > 0xff) {
      h = Math.imul(h ^ ((c >>> 8) & 0xff), FNV1A_PRIME) >>> 0;
    }
  }
  return h;
}

/**
 * Deterministic 32-bit FNV-1a hash over a sequence of TypedArrays / ArrayBuffers.
 * Mixes array count and each buffer's byteLength so boundary shifts cannot collide.
 * @param {Array<ArrayBufferView|ArrayBuffer|null|undefined>} arrays
 * @param {number} [seed=FNV1A_OFFSET]
 * @returns {number} unsigned 32-bit hash
 */
export function fnv1a32TypedArrays(arrays, seed = FNV1A_OFFSET) {
  let h = seed >>> 0;
  if (!Array.isArray(arrays)) return h;
  h = fnv1a32Update(h, arrays.length);
  for (let i = 0; i < arrays.length; i++) {
    const item = arrays[i];
    if (!item) {
      h = fnv1a32Update(h, 0);
      continue;
    }
    const len = ArrayBuffer.isView(item)
      ? item.byteLength
      : (item instanceof ArrayBuffer ? item.byteLength : 0);
    h = fnv1a32Update(h, len);
    h = fnv1a32Bytes(item, h);
  }
  return h;
}

const _f64Buf = new ArrayBuffer(8);
const _f64View = new Float64Array(_f64Buf);
const _u32View = new Uint32Array(_f64Buf);

/**
 * Deterministic 32-bit FNV-1a hash over any compact state snapshot
 * (primitives, TypedArrays, ArrayBuffers, Arrays, plain objects with sorted keys).
 * @param {any} value
 * @param {number} [seed=FNV1A_OFFSET]
 * @returns {number} unsigned 32-bit hash
 */
export function fnv1a32Snapshot(value, seed = FNV1A_OFFSET) {
  let h = seed >>> 0;

  function mix(v) {
    if (v === null) {
      h = fnv1a32Update(h, 1);
      return;
    }
    const t = typeof v;
    if (t === 'undefined') {
      h = fnv1a32Update(h, 2);
      return;
    }
    if (t === 'boolean') {
      h = fnv1a32Update(h, v ? 3 : 4);
      return;
    }
    if (t === 'number') {
      h = fnv1a32Update(h, 5);
      if (Number.isNaN(v)) {
        h = fnv1a32Update(h, 0x7ff80000);
      } else {
        _f64View[0] = v === 0 ? 0 : v; // normalize -0 to +0
        h = fnv1a32Update(h, _u32View[0]);
        h = fnv1a32Update(h, _u32View[1]);
      }
      return;
    }
    if (t === 'string') {
      h = fnv1a32Update(h, 6);
      h = fnv1a32Update(h, v.length);
      h = fnv1a32String(v, h);
      return;
    }
    if (ArrayBuffer.isView(v)) {
      h = fnv1a32Update(h, 7);
      h = fnv1a32String(v.constructor ? v.constructor.name : 'View', h);
      h = fnv1a32Update(h, v.byteLength);
      h = fnv1a32Bytes(v, h);
      return;
    }
    if (v instanceof ArrayBuffer) {
      h = fnv1a32Update(h, 8);
      h = fnv1a32Update(h, v.byteLength);
      h = fnv1a32Bytes(v, h);
      return;
    }
    if (Array.isArray(v)) {
      h = fnv1a32Update(h, 9);
      h = fnv1a32Update(h, v.length);
      for (let i = 0; i < v.length; i++) mix(v[i]);
      return;
    }
    if (t === 'object') {
      h = fnv1a32Update(h, 10);
      const keys = Object.keys(v).sort();
      h = fnv1a32Update(h, keys.length);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        h = fnv1a32String(k, h);
        mix(v[k]);
      }
    }
  }

  mix(value);
  return h >>> 0;
}

/**
 * Collect unique transferable `ArrayBuffer` instances from any payload or result object.
 * Skips `SharedArrayBuffer` and deduplicates buffers shared by multiple views.
 * @param {any} value
 * @returns {{transferList:ArrayBuffer[], byteLength:number}}
 */
export function extractTransferables(value) {
  const seen = new Set();
  const transferList = [];
  let byteLength = 0;

  function visit(v) {
    if (!v || typeof v !== 'object') return;
    if (v instanceof ArrayBuffer) {
      if (!seen.has(v)) {
        seen.add(v);
        transferList.push(v);
        byteLength += v.byteLength;
      }
      return;
    }
    if (ArrayBuffer.isView(v)) {
      const buf = v.buffer;
      if (buf instanceof ArrayBuffer && !seen.has(buf)) {
        seen.add(buf);
        transferList.push(buf);
        byteLength += buf.byteLength;
      }
      return;
    }
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) visit(v[i]);
      return;
    }
    const keys = Object.keys(v);
    for (let i = 0; i < keys.length; i++) {
      visit(v[keys[i]]);
    }
  }

  visit(value);
  return { transferList, byteLength };
}

/**
 * Clone a TypedArray into an independent backing ArrayBuffer suitable for zero-copy transfer
 * without detaching the caller's retained copy.
 * @template {ArrayBufferView} T
 * @param {T} view
 * @returns {T}
 */
export function cloneTypedArray(view) {
  if (!view || !ArrayBuffer.isView(view)) return view;
  const Ctor = view.constructor;
  const copy = new Ctor(view.length);
  copy.set(view);
  return copy;
}

/**
 * Deep-clone a payload object, cloning any TypedArray/ArrayBuffer into fresh transferable buffers
 * while preserving plain structure so the main thread retains its original buffers for fallback.
 * @param {any} value
 * @returns {{cloned:any, transferList:ArrayBuffer[], byteLength:number}}
 */
export function cloneForTransfer(value) {
  function dup(v) {
    if (!v || typeof v !== 'object') return v;
    if (v instanceof ArrayBuffer) return v.slice(0);
    if (ArrayBuffer.isView(v)) return cloneTypedArray(v);
    if (Array.isArray(v)) {
      const out = new Array(v.length);
      for (let i = 0; i < v.length; i++) out[i] = dup(v[i]);
      return out;
    }
    const out = {};
    const keys = Object.keys(v);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      out[k] = dup(v[k]);
    }
    return out;
  }

  const cloned = dup(value);
  const { transferList, byteLength } = extractTransferables(cloned);
  return { cloned, transferList, byteLength };
}

/**
 * Pack compact map/grid typed-array layers for transferable worker transport.
 * Computes an FNV-1a dirty signature across dimensions and all present grid layers.
 * @param {object} input
 * @returns {{payload:object, transferList:ArrayBuffer[], byteLength:number, signature:number}}
 */
export function packGridPayload(input = {}) {
  const width = Math.max(0, Math.trunc(input.width || 0));
  const height = Math.max(0, Math.trunc(input.height || 0));
  const payload = { width, height };
  const hashInputs = [];

  const copyLayer = (name, Ctor, src) => {
    if (!src) return;
    const arr = src instanceof Ctor ? cloneTypedArray(src) : Ctor.from(src);
    payload[name] = arr;
    hashInputs.push(arr);
  };

  copyLayer('terrainHeight', Uint8Array, input.terrainHeight);
  copyLayer('terrain', Uint8Array, input.terrain);
  copyLayer('flags', Uint16Array, input.flags);
  copyLayer('lanes', Uint8Array, input.lanes);
  copyLayer('road', Uint8Array, input.road);
  copyLayer('rail', Uint8Array, input.rail);
  copyLayer('tram', Uint8Array, input.tram);
  copyLayer('water', Uint8Array, input.water);
  copyLayer('buildingOccupancy', Uint16Array, input.buildingOccupancy);
  copyLayer('noise', Float32Array, input.noise);
  copyLayer('pollution', Float32Array, input.pollution);
  copyLayer('landValue', Float32Array, input.landValue);

  if (input.extra !== undefined) payload.extra = input.extra;

  let sig = fnv1a32Update(FNV1A_OFFSET, width);
  sig = fnv1a32Update(sig, height);
  sig = fnv1a32TypedArrays(hashInputs, sig);
  if (input.extra !== undefined) sig = fnv1a32Snapshot(input.extra, sig);
  payload.signature = sig >>> 0;

  const { transferList, byteLength } = extractTransferables(payload);
  return { payload, transferList, byteLength, signature: payload.signature };
}

/**
 * Unpack and validate a packed grid payload received across a worker boundary.
 * @param {object} payload
 * @returns {object}
 */
export function unpackGridPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { width: 0, height: 0, signature: 0 };
  }
  return {
    ...payload,
    width: Math.max(0, Math.trunc(payload.width || 0)),
    height: Math.max(0, Math.trunc(payload.height || 0)),
    signature: (payload.signature || 0) >>> 0,
  };
}

/**
 * Pack a pathfinding request batch (+ optional navigation graph) into transferable typed arrays.
 * @param {{graph?:object|null, requests:Array<object>, signature?:number}} input
 * @returns {{payload:object, transferList:ArrayBuffer[], byteLength:number, signature:number}}
 */
export function packPathBatchPayload(input = {}) {
  const requests = Array.isArray(input.requests) ? input.requests : [];
  const graph = input.graph || null;
  let graphClone = null;
  if (graph) {
    graphClone = {
      width: graph.width | 0,
      height: graph.height | 0,
      sig: (graph.sig || 0) >>> 0,
    };
    if (graph.road) graphClone.road = cloneTypedArray(graph.road);
    if (graph.rail) graphClone.rail = cloneTypedArray(graph.rail);
    if (graph.tram) graphClone.tram = cloneTypedArray(graph.tram);
    if (graph.flags) graphClone.flags = cloneTypedArray(graph.flags);
    if (graph.trk) graphClone.trk = cloneTypedArray(graph.trk);
    if (graph.sigDir) graphClone.sigDir = cloneTypedArray(graph.sigDir);
    if (graph.water) graphClone.water = cloneTypedArray(graph.water);
  }

  const signature = input.signature !== undefined
    ? (input.signature >>> 0)
    : (graphClone ? graphClone.sig : 0);

  const payload = {
    graph: graphClone,
    requests,
    signature,
  };

  const { transferList, byteLength } = extractTransferables(payload);
  return { payload, transferList, byteLength, signature };
}

/**
 * Unpack a pathfinding batch payload on the receiving side.
 * @param {object} payload
 * @returns {{graph:object|null, requests:Array<object>, signature:number}}
 */
export function unpackPathBatchPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { graph: null, requests: [], signature: 0 };
  }
  return {
    graph: payload.graph || null,
    requests: Array.isArray(payload.requests) ? payload.requests : [],
    signature: (payload.signature || 0) >>> 0,
  };
}

/**
 * Build a versioned fixed-horizon job envelope (`T -> T + K`).
 * @param {object} params
 * @returns {object}
 */
export function createJobEnvelope({
  jobId,
  role,
  kind,
  dispatchTick = 0,
  commitTick = dispatchTick,
  horizon = 0,
  signature = 0,
  cacheKey = null,
  cacheHit = false,
  payload = null,
}) {
  return {
    v: PROTOCOL_VERSION,
    type: MSG_JOB,
    jobId,
    role,
    kind,
    dispatchTick,
    commitTick,
    horizon,
    signature: (signature || 0) >>> 0,
    cacheKey: cacheKey || `${role}:${kind}`,
    cacheHit: Boolean(cacheHit),
    payload,
  };
}

/**
 * Build a versioned worker result envelope.
 * @param {object} params
 * @returns {object}
 */
export function createResultEnvelope({
  jobId,
  role,
  kind,
  dispatchTick = 0,
  commitTick = dispatchTick,
  signature = 0,
  cacheHit = false,
  computeMs = 0,
  result = null,
}) {
  return {
    v: PROTOCOL_VERSION,
    type: MSG_RESULT,
    ok: true,
    jobId,
    role,
    kind,
    dispatchTick,
    commitTick,
    signature: (signature || 0) >>> 0,
    cacheHit: Boolean(cacheHit),
    computeMs,
    result,
  };
}

/**
 * Build a versioned worker error envelope.
 * @param {object} params
 * @returns {object}
 */
export function createErrorEnvelope({
  jobId,
  role,
  kind,
  dispatchTick = 0,
  commitTick = dispatchTick,
  computeMs = 0,
  error = 'Worker error',
}) {
  return {
    v: PROTOCOL_VERSION,
    type: MSG_ERROR,
    ok: false,
    jobId,
    role,
    kind,
    dispatchTick,
    commitTick,
    computeMs,
    error: typeof error === 'string' ? error : (error && error.message ? error.message : String(error)),
  };
}

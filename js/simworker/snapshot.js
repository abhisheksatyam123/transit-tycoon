/**
 * Snapshot of the Civ+RTS world from a sim worker to the main thread's mirror `state` (plan and field audit:
 * tasks/2026-12-22-scale-units, notes/worker-design.md and notes/main-thread-reads.md).
 *
 * Worker:  const packer = createSnapshotPacker(state);
 *          const { message, transfer } = packer.pack(); postMessage(message, transfer);   // post at once
 *          packer.recycle(returnedBuffers);
 * Main:    const applier = createSnapshotApplier(mirrorState);
 *          returnToWorker(applier.receive(message));   // every message, in order
 *          returnToWorker(applier.commit());           // before reading the mirror (once per frame)
 *
 * A message has two parts. `reliable` (spawns, changed fields, lists, events) is a delta, so `receive` applies it for
 * every message. `frame` (the per-unit and per-projectile typed arrays) is complete, so only the latest one needs
 * applying: `commit` does that, and skipped frames lose nothing.
 *
 * Mirror objects keep their identity per id, arrays are updated in place in source order.
 * `packer.pack` drains `state.civSfxQueue` (nothing in the sim reads it); the other source state is not modified.
 *
 * Float64 columns (x, y, hp, maxHp) are exact: positions are drawn, picked and sent back as command coordinates,
 * and HUD code compares hp with maxHp. Float32 columns are only used for direction and animation (about 1e-5 tile
 * error on a 256-tile map). Any value a column cannot hold (other type, NaN, fraction in an int column) travels
 * uncompressed in `odd`, so the encoding never changes a value's type.
 */

const NULL = -0x80000000;
const ABSENT = -0x7fffffff;

/**
 * Column layout of a typed table. `bools` take two bits each (absent / false / true), at most 8.
 * @typedef {{f64:string[], f32:string[], i32:string[], str:string[], bool:string[]}} Schema
 */
export const UNIT_SCHEMA = {
  f64: ['x', 'y', 'hp', 'maxHp'],
  f32: ['vx', 'vy', 'targetX', 'targetY', 'postX', 'postY', 'animPhase'],
  i32: ['factionId', 'dir', 'animTick', 'attackCooldown', 'lastHitTick', 'lastAttackerId', 'targetUnitId',
    'targetBuildingId', 'deadTicks'],
  str: ['typeId', 'role', 'action', 'stance'],
  bool: ['forceMove', 'retaliating', 'playerOrdered', 'attackMove', 'supplied'],
};
export const PROJECTILE_SCHEMA = {
  f64: ['fromX', 'fromY', 'toX', 'toY', 'progress'],
  f32: ['speed', 'damage'],
  i32: ['factionId', 'attackerId', 'targetUnitId', 'targetBuildingId'],
  str: ['type', 'attackerTypeId'],
  bool: [],
};
/** Unit fields owned by the main thread: sent once with a new unit, never overwritten afterwards. */
export const MAIN_OWNED_UNIT_FIELDS = ['selected'];

/** Entity lists diffed by id, and event lists diffed by object identity (the sim never re-creates a live event). */
const LISTS = [
  { name: 'civBuildings', path: ['civBuildings'], byId: true, slow: true },
  { name: 'civFactions', path: ['civFactions'], byId: true, slow: true },
  { name: 'civResources', path: ['civResources'], byId: true, slow: true },
  { name: 'civGame', path: ['civGame'], byId: true, slow: false },
  { name: 'civFloatingEvents', path: ['civFloatingEvents'], byId: false, slow: false },
  { name: 'vfxEvents', path: ['civRts', 'vfxEvents'], byId: false, slow: false },
  { name: 'missiles', path: ['civRts', 'missiles'], byId: false, slow: false },
];
/** Small values, resent whole when changed. Every key of `civRts` except the lists and the main-owned ones too. */
const VALUE_KEYS = ['date', 'dayCounter', 'nextCivId', 'civVictory', 'civDiplomacy', 'civStats', 'civChronicle'];
const CIVRTS_SKIP = new Set(['vfxEvents', 'missiles', 'controlGroups']);
/** The sim drops the oldest cue beyond this (civCombat.js MAX_SFX_QUEUE); the mirror does the same. */
const MAX_SFX_QUEUE = 20;

const BYTES_PER_SLOT = (s) => s.f64.length * 8 + (1 + s.f32.length + s.i32.length) * 4 + s.str.length * 2 + (s.bool.length ? 2 : 0);

/** Typed views over one table buffer (column-major, widest first so every column is aligned). */
function views(schema, buffer, cap) {
  let at = 0;
  const take = (Type, n) => Array.from({ length: n }, () => {
    const a = new Type(buffer, at, cap);
    at += cap * Type.BYTES_PER_ELEMENT;
    return a;
  });
  const f64 = take(Float64Array, schema.f64.length);
  const [id] = take(Int32Array, 1);
  const f32 = take(Float32Array, schema.f32.length);
  const i32 = take(Int32Array, schema.i32.length);
  const str = take(Uint16Array, schema.str.length);
  const [bool] = take(Uint16Array, schema.bool.length ? 1 : 0);
  return { f64, id, f32, i32, str, bool };
}

function copyValue(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(copyValue);
  const out = {};
  for (const k in v) out[k] = copyValue(v[k]);
  return out;
}

/** Deep equality of plain data against a `copyValue` copy; allocates nothing. */
function sameValue(v, c) {
  if (v === c) return true;
  if (v === null || c === null || typeof v !== 'object' || typeof c !== 'object') return v !== v && c !== c;
  if (Array.isArray(v)) {
    if (!Array.isArray(c) || v.length !== c.length) return false;
    for (let i = 0; i < v.length; i++) if (!sameValue(v[i], c[i])) return false;
    return true;
  }
  const proto = Object.getPrototypeOf(v);
  if ((proto !== Object.prototype && proto !== null) || Array.isArray(c)) return false; // Map, Set, ...: always resend
  let n = 0;
  for (const k in v) {
    if (!sameValue(v[k], c[k]) || (c[k] === undefined && !(k in c))) return false;
    n++;
  }
  for (const k in c) n--; // eslint-disable-line no-unused-vars
  return n === 0;
}

/**
 * Per-object change detector over all keys not in `skip`. `for in` order is stable while the object's keys do not
 * change, so the unchanged case needs no lookups and no allocation.
 */
function createRecord(obj, skip) {
  const rec = { gen: 0, keys: [], vals: [], skipped: [] };
  for (const k in obj) {
    const s = skip.has(k);
    rec.keys.push(k);
    rec.skipped.push(s);
    rec.vals.push(s ? undefined : copyValue(obj[k]));
  }
  return rec;
}

/** Append `[key, field, value]` triples for the changed fields of `obj` to `out`. */
function diffRecord(rec, obj, skip, key, out) {
  let i = 0;
  let reshaped = false;
  for (const k in obj) {
    if (rec.keys[i] !== k) { reshaped = true; break; }
    if (!rec.skipped[i]) {
      const v = obj[k];
      if (!sameValue(v, rec.vals[i])) {
        rec.vals[i] = copyValue(v);
        out.push(key, k, v);
      }
    }
    i++;
  }
  if (!reshaped && i === rec.keys.length) return;
  // A field was added or removed (e.g. first kill): rebuild this record once.
  const old = new Map(rec.keys.map((k, j) => [k, rec.vals[j]]));
  const fresh = createRecord(obj, skip);
  for (let j = 0; j < fresh.keys.length; j++) {
    const k = fresh.keys[j];
    if (!fresh.skipped[j] && (!old.has(k) || !sameValue(obj[k], old.get(k)))) out.push(key, k, obj[k]);
  }
  for (const k of old.keys()) if (!(k in obj) && !skip.has(k)) out.push(key, k, undefined);
  rec.keys = fresh.keys;
  rec.vals = fresh.vals;
  rec.skipped = fresh.skipped;
}

const NONE = new Set();

/** Worker side of one typed table. */
function createTablePacker(schema, skipExtra, strings) {
  const skip = new Set(['id', ...schema.f64, ...schema.f32, ...schema.i32, ...schema.str, ...schema.bool, ...skipExtra]);
  const records = new Map();
  const pool = [];
  const bytes = BYTES_PER_SLOT(schema);
  let gen = 0;

  function takeBuffer(n) {
    while (pool.length) {
      const b = pool.pop();
      if (b.byteLength >= n * bytes) return b;
    }
    let cap = 64;
    while (cap < n) cap *= 2;
    return new ArrayBuffer(cap * bytes);
  }

  function pack(list) {
    gen++;
    const n = list.length;
    const buffer = takeBuffer(n);
    const cap = Math.floor(buffer.byteLength / bytes);
    const v = views(schema, buffer, cap);
    const spawn = [];
    const cold = [];
    const odd = [];
    let live = 0;
    for (let i = 0; i < n; i++) {
      const o = list[i];
      if (!o) { v.id[i] = NULL; continue; }
      const id = o.id;
      v.id[i] = id;
      live++;
      let rec = records.get(id);
      if (rec === undefined) {
        rec = createRecord(o, skip);
        records.set(id, rec);
        spawn.push(o);
      } else {
        diffRecord(rec, o, skip, id, cold);
      }
      rec.gen = gen;
      for (let c = 0; c < schema.f64.length; c++) {
        const x = o[schema.f64[c]];
        if (typeof x === 'number' && x === x) v.f64[c][i] = x;
        else { v.f64[c][i] = NaN; if (x !== null) odd.push(i, schema.f64[c], x); }
      }
      for (let c = 0; c < schema.f32.length; c++) {
        const x = o[schema.f32[c]];
        if (typeof x === 'number' && x === x) v.f32[c][i] = x;
        else { v.f32[c][i] = NaN; if (x !== null) odd.push(i, schema.f32[c], x); }
      }
      for (let c = 0; c < schema.i32.length; c++) {
        const x = o[schema.i32[c]];
        if (typeof x === 'number' && (x | 0) === x && x > ABSENT) v.i32[c][i] = x;
        else if (x === null) v.i32[c][i] = NULL;
        else { v.i32[c][i] = ABSENT; if (x !== undefined) odd.push(i, schema.i32[c], x); }
      }
      for (let c = 0; c < schema.str.length; c++) {
        const x = o[schema.str[c]];
        if (typeof x === 'string') v.str[c][i] = strings.code(x);
        else if (x === null) v.str[c][i] = 0;
        else { v.str[c][i] = 1; if (x !== undefined) odd.push(i, schema.str[c], x); }
      }
      if (schema.bool.length) {
        let bits = 0;
        for (let c = 0; c < schema.bool.length; c++) {
          const x = o[schema.bool[c]];
          if (x === true) bits |= 3 << (c * 2);
          else if (x === false) bits |= 2 << (c * 2);
          else if (x !== undefined) odd.push(i, schema.bool[c], x);
        }
        v.bool[i] = bits;
      }
    }
    if (records.size > live) for (const [id, rec] of records) if (rec.gen !== gen) records.delete(id);
    return { reliable: { spawn, cold }, frame: { buffer, n, cap, odd } };
  }

  return { pack, recycle: (b) => pool.push(b), bytes, records };
}

/** Main side of one typed table: `getArray` returns the mirror array that is updated in place. */
function createTableApplier(schema, mainOwned, getArray, strings) {
  const byId = new Map();
  for (const o of getArray()) if (o) byId.set(o.id, { o, gen: 0 });
  const keep = new Set(mainOwned);
  let gen = 0;

  function receive({ spawn, cold }) {
    for (let i = 0; i < spawn.length; i++) {
      const src = spawn[i];
      const e = byId.get(src.id);
      if (!e) { byId.set(src.id, { o: src, gen }); continue; }
      for (const k in src) if (!keep.has(k)) e.o[k] = src[k];
    }
    for (let i = 0; i < cold.length; i += 3) {
      const e = byId.get(cold[i]);
      if (e) e.o[cold[i + 1]] = cold[i + 2];
    }
  }

  function commit({ buffer, n, cap, odd }) {
    gen++;
    const v = views(schema, buffer, cap);
    const arr = getArray();
    let live = 0;
    for (let i = 0; i < n; i++) {
      const id = v.id[i];
      if (id === NULL) { arr[i] = null; continue; }
      const e = byId.get(id);
      if (!e) throw new Error('snapshot: unknown id ' + id + ' (was a message not received?)');
      e.gen = gen;
      live++;
      const o = e.o;
      if (arr[i] !== o) arr[i] = o;
      // Assign only changes: most fields are still, and a write of a double can box a new number.
      for (let c = 0; c < schema.f64.length; c++) {
        const k = schema.f64[c];
        let x = v.f64[c][i];
        if (x !== x) x = null;
        if (o[k] !== x) o[k] = x;
      }
      for (let c = 0; c < schema.f32.length; c++) {
        const k = schema.f32[c];
        let x = v.f32[c][i];
        if (x !== x) x = null;
        if (o[k] !== x) o[k] = x;
      }
      for (let c = 0; c < schema.i32.length; c++) {
        const k = schema.i32[c];
        let x = v.i32[c][i];
        if (x === NULL) x = null;
        else if (x === ABSENT) x = undefined;
        if (o[k] !== x) o[k] = x;
      }
      for (let c = 0; c < schema.str.length; c++) {
        const k = schema.str[c];
        const code = v.str[c][i];
        const x = code === 0 ? null : code === 1 ? undefined : strings[code];
        if (o[k] !== x) o[k] = x;
      }
      if (schema.bool.length) {
        const bits = v.bool[i];
        for (let c = 0; c < schema.bool.length; c++) {
          const two = (bits >> (c * 2)) & 3;
          const k = schema.bool[c];
          const x = two === 0 ? undefined : two === 3;
          if (o[k] !== x) o[k] = x;
        }
      }
    }
    for (let i = 0; i < odd.length; i += 3) arr[odd[i]][odd[i + 1]] = odd[i + 2];
    if (arr.length !== n) arr.length = n;
    if (byId.size > live) for (const [id, e] of byId) if (e.gen !== gen) byId.delete(id);
  }

  return { receive, commit };
}

const listAt = (state, path) => (path.length === 1 ? state[path[0]] : state[path[0]]?.[path[1]]);
const EMPTY = [];

/** Worker side of one object list: new objects whole, changed fields, and the key order when it changes. */
function createListPacker(def) {
  const records = new Map();
  const seqOf = new WeakMap();
  let order = [];
  let first = true; // the first pack always sends the order, so stale mirror entries of an empty list are dropped
  let nextSeq = 1;
  let gen = 0;
  return function pack(state) {
    const source = listAt(state, def.path);
    if (!source && first) return null; // the sim has not created this list yet
    const list = source || EMPTY;
    gen++;
    const add = [];
    const chg = [];
    let n = 0;
    let moved = first;
    first = false;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (!o) continue;
      let key;
      if (def.byId) key = o.id;
      else {
        key = seqOf.get(o);
        if (key === undefined) seqOf.set(o, key = nextSeq++);
      }
      let rec = records.get(key);
      if (rec === undefined) {
        rec = createRecord(o, NONE);
        records.set(key, rec);
        add.push(key, o);
      } else diffRecord(rec, o, NONE, key, chg);
      rec.gen = gen;
      if (order[n] !== key) { order[n] = key; moved = true; }
      n++;
    }
    if (order.length !== n) { order.length = n; moved = true; }
    if (records.size > n) for (const [key, rec] of records) if (rec.gen !== gen) records.delete(key);
    return add.length || chg.length || moved ? { add, chg, order: moved ? order.slice() : null } : null;
  };
}

function createListApplier(def, state) {
  const byKey = new Map();
  if (def.byId) for (const o of listAt(state, def.path) || EMPTY) if (o) byKey.set(o.id, o);
  return function apply({ add, chg, order }) {
    for (let i = 0; i < add.length; i += 2) {
      const have = byKey.get(add[i]);
      if (have) Object.assign(have, add[i + 1]);
      else byKey.set(add[i], add[i + 1]);
    }
    for (let i = 0; i < chg.length; i += 3) byKey.get(chg[i])[chg[i + 1]] = chg[i + 2];
    if (!order) return;
    let holder = state;
    if (def.path.length === 2) holder = state[def.path[0]] || (state[def.path[0]] = {});
    const name = def.path[def.path.length - 1];
    const arr = Array.isArray(holder[name]) ? holder[name] : (holder[name] = []);
    for (let i = 0; i < order.length; i++) arr[i] = byKey.get(order[i]);
    arr.length = order.length;
    if (byKey.size > order.length) {
      const live = new Set(order);
      for (const key of byKey.keys()) if (!live.has(key)) byKey.delete(key);
    }
  };
}

/** Write `src` into the object or array `dst` without replacing containers that already exist. */
function mergeInto(dst, src) {
  if (Array.isArray(src)) {
    for (let i = 0; i < src.length; i++) dst[i] = mergeValue(dst[i], src[i]);
    dst.length = src.length;
  } else {
    for (const k in dst) if (!(k in src)) delete dst[k];
    for (const k in src) dst[k] = mergeValue(dst[k], src[k]);
  }
  return dst;
}
function mergeValue(old, v) {
  if (v === null || typeof v !== 'object' || old === null || typeof old !== 'object') return v;
  if (Array.isArray(v) !== Array.isArray(old)) return v;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null || Array.isArray(v) ? mergeInto(old, v) : v;
}

/**
 * Worker side. One packer per game state; a new game needs a new packer and applier.
 * @param {object} state  the authoritative game state
 * @param {{slowEvery?: number}} [opts]  diff buildings, factions and resources only every n-th pack (default: every)
 */
export function createSnapshotPacker(state, { slowEvery = 1 } = {}) {
  const table = ['', '']; // codes 0 and 1 stand for null and absent
  const codes = new Map();
  let sentStrings = 2;
  const strings = {
    code(s) {
      let c = codes.get(s);
      if (c === undefined) { c = table.push(s) - 1; codes.set(s, c); }
      return c;
    },
  };
  const units = createTablePacker(UNIT_SCHEMA, MAIN_OWNED_UNIT_FIELDS, strings);
  const projectiles = createTablePacker(PROJECTILE_SCHEMA, [], strings);
  const lists = LISTS.map((def) => ({ def, pack: createListPacker(def) }));
  const sent = new Map();
  let territoryRef = null;
  let territorySent = null;
  let seq = 0;
  let sfxSeq = 0;

  function packValue(key, v, out) {
    if (sent.has(key) && sameValue(v, sent.get(key))) return;
    if (v === undefined && !sent.has(key)) return;
    sent.set(key, copyValue(v));
    out.push(key, v);
  }

  function packTerritory() {
    const t = state.civTerritory;
    if (t === territoryRef || !Array.isArray(t)) return null;
    territoryRef = t;
    if (territorySent && territorySent.length === t.length) {
      let i = 0;
      while (i < t.length && territorySent[i] === t[i]) i++;
      if (i === t.length) return null;
    }
    territorySent = Int32Array.from(t);
    return territorySent.slice().buffer;
  }

  return {
    pack() {
      const u = units.pack(state.civUnits || EMPTY);
      const p = projectiles.pack(state.civProjectiles || EMPTY);
      const slow = seq % slowEvery === 0;
      const listOut = [];
      for (let i = 0; i < lists.length; i++) {
        if (lists[i].def.slow && !slow) continue;
        const d = lists[i].pack(state);
        if (d) listOut.push(i, d);
      }
      const values = [];
      for (const k of VALUE_KEYS) packValue(k, state[k], values);
      const rts = state.civRts;
      if (rts) for (const k in rts) if (!CIVRTS_SKIP.has(k)) packValue('civRts.' + k, rts[k], values);
      const territory = packTerritory();
      const queue = state.civSfxQueue;
      const sfx = queue && queue.length ? queue.splice(0, queue.length) : EMPTY;
      const message = {
        seq: ++seq,
        tick: state.tick,
        strings: table.slice(sentStrings),
        reliable: { units: u.reliable, projectiles: p.reliable, lists: listOut, values, territory, sfx: { first: sfxSeq, items: sfx } },
        frame: { units: u.frame, projectiles: p.frame },
      };
      sentStrings = table.length;
      sfxSeq += sfx.length;
      const transfer = [u.frame.buffer, p.frame.buffer];
      if (territory) transfer.push(territory);
      return { message, transfer };
    },
    /** Buffers returned by the applier's `receive` / `commit`. */
    recycle(buffers) {
      for (const { table: t, buffer } of buffers) (t === 'units' ? units : projectiles).recycle(buffer);
    },
  };
}

/**
 * Main side. `mirror` is a real game state (typically the main thread's own copy of the same scenario); its
 * existing units, buildings and factions keep their objects when ids match.
 * @param {object} mirror
 */
export function createSnapshotApplier(mirror) {
  const strings = [null, undefined];
  const arrayOf = (name) => () => (Array.isArray(mirror[name]) ? mirror[name] : (mirror[name] = []));
  const units = createTableApplier(UNIT_SCHEMA, MAIN_OWNED_UNIT_FIELDS, arrayOf('civUnits'), strings);
  const projectiles = createTableApplier(PROJECTILE_SCHEMA, [], arrayOf('civProjectiles'), strings);
  const lists = LISTS.map((def) => createListApplier(def, mirror));
  let lastSeq = 0;
  let sfxNext = 0;
  let pending = null;

  const release = (m) => [
    { table: 'units', buffer: m.frame.units.buffer },
    { table: 'projectiles', buffer: m.frame.projectiles.buffer },
  ];

  /**
   * Apply a message's deltas and keep its frame. Returns the buffers of a frame it replaced (give them back to the
   * worker; transfer `b.buffer`). A repeated message is ignored; a gap throws.
   */
  function receive(message) {
    if (message.seq <= lastSeq) return [];
    if (message.seq !== lastSeq + 1) throw new Error('snapshot: message ' + message.seq + ' after ' + lastSeq);
    lastSeq = message.seq;
    for (const s of message.strings) strings.push(s);
    const r = message.reliable;
    units.receive(r.units);
    projectiles.receive(r.projectiles);
    for (let i = 0; i < r.lists.length; i += 2) lists[r.lists[i]](r.lists[i + 1]);
    for (let i = 0; i < r.values.length; i += 2) {
      const key = r.values[i];
      const nested = key.startsWith('civRts.');
      const holder = nested ? mirror.civRts || (mirror.civRts = {}) : mirror;
      const name = nested ? key.slice(7) : key;
      holder[name] = mergeValue(holder[name], r.values[i + 1]);
    }
    if (r.territory) {
      mirror.civTerritory = Array.from(new Int32Array(r.territory)); // new array: the border cache keys on it
      mirror.civTerritoryDirty = false;
    }
    if (r.sfx.items.length) {
      if (r.sfx.first !== sfxNext) throw new Error('snapshot: sfx ' + r.sfx.first + ' after ' + sfxNext);
      sfxNext += r.sfx.items.length;
      const q = Array.isArray(mirror.civSfxQueue) ? mirror.civSfxQueue : (mirror.civSfxQueue = []);
      q.push(...r.sfx.items);
      if (q.length > MAX_SFX_QUEUE) q.splice(0, q.length - MAX_SFX_QUEUE);
    }
    const old = pending;
    pending = message;
    return old ? release(old) : [];
  }

  /** Write the latest received frame into the mirror. Returns its buffers (none if nothing new). */
  function commit() {
    if (!pending) return [];
    const m = pending;
    pending = null;
    units.commit(m.frame.units);
    projectiles.commit(m.frame.projectiles);
    mirror.tick = m.tick;
    return release(m);
  }

  return { receive, commit };
}

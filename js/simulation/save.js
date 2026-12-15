/**
 * Save/load public facade: the whole game is the JSON-serialisable `state` object.
 * Codec lives in `./saveCodec.js`; validation & migrations live in `./saveMigrate.js`.
 */
import {
  Sink,
  drainSync,
  nextTurn,
  serializeStateSteps,
  unpackTiles,
  unpackStations,
  expandTile,
  unsupportedFormat,
} from './saveCodec.js';
import {
  SAVE_REVISION,
  MIGRATIONS,
  validateStateHeader,
  validateState,
  migrate,
} from './saveMigrate.js';

export { SAVE_REVISION, MIGRATIONS };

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
 * @param {{pack?:boolean}} [opts]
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
 * @param {{pack?:boolean}} [opts]
 * @returns {Promise<string|number>}
 */
export async function serializeStateAsync(state, stats, onChunk, opts, nowFn) {
  const clock = typeof nowFn === 'function' ? nowFn : (typeof opts?.nowFn === 'function' ? opts.nowFn : Date.now);
  const sliceMs = SAVE_SLICE_MS;
  const t0 = clock();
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
  let sliceStart = clock();
  for (;;) {
    const ts = clock();
    const r = gen.next();
    maxStep = Math.max(maxStep, clock() - ts);
    if (r.done) {
      sink.done = true;
      flush();
      const end = clock();
      maxSlice = Math.max(maxSlice, end - sliceStart);
      slices++;
      if (stats) Object.assign(stats, { maxSliceMs: maxSlice, maxStepMs: maxStep, slices, totalMs: end - t0, sliceMs });
      return onChunk ? total : sink.keep.join('');
    }
    flush();
    const now = clock();
    if (now - sliceStart >= sliceMs) {
      maxSlice = Math.max(maxSlice, now - sliceStart);
      slices++;
      await nextTurn();
      sliceStart = clock();
    }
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

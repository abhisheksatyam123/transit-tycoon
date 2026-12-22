/**
 * Save-game storage in localStorage (slots '1'..'3' and 'autosave') + JSON file export/import.
 * Each slot stores {meta:{date,money,savedAt,seed}, data:string(serialized game)}.
 */

import { compress, decompress } from './lz.js';
import { beginSaveHold, endSaveHold } from '../../../simulation/core/save/saveHold.js';
import { logger } from '../logger.js';

const PREFIX = 'tt.save.';
const ZPREFIX = 'Z1:';
/** A sliced save with no worker reply/error after this long falls back to the synchronous save path. */
const PACK_WATCHDOG_MS = 15000;

/** Decode a raw slot value (compressed 'Z1:' or legacy plain JSON). */
function decodeRaw(raw) {
  return JSON.parse(raw.startsWith(ZPREFIX) ? decompress(raw.slice(ZPREFIX.length)) : raw);
}

/**
 * Write a slot.
 * @param {string} slot
 * @param {any} game Game instance
 * @returns {{ok:boolean,quota?:boolean,error?:string}}
 */
export function saveToSlot(slot, game) {
  try {
    const s = game.state;
    const meta = { date: s.date, money: s.company.money, savedAt: Date.now(), seed: s.seed };
    const packed = ZPREFIX + compress(JSON.stringify({ meta, data: game.serialize() }));
    // payload first: a failed data write must not leave a meta-only slot that readSlot would call corrupt
    localStorage.setItem(PREFIX + slot, packed);
    // small meta copy so the slot list never decompresses big saves; if only this write fails the data is still valid
    try { localStorage.setItem(PREFIX + slot + ':meta', JSON.stringify(meta)); } catch { /* keep the valid data */ }
    return { ok: true };
  } catch (err) {
    const quota = !!err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014);
    if (quota) {
      try { localStorage.removeItem(PREFIX + slot + ':meta'); } catch { /* ignore */ }
    }
    return { ok: false, quota, error: quota ? 'Save too large for browser storage' : 'Save failed: ' + (err && err.message ? err.message : err) };
  }
}

/** Lazily created packing worker (null when workers are unavailable). */
let packer = undefined;
let packSeq = 0;
const packWaiters = new Map();

/** @returns {Worker|null} */
function getPacker() {
  if (packer !== undefined) return packer;
  try {
    packer = new Worker(new URL('../../saveWorker.js', import.meta.url), { type: 'module' });
    packer.onmessage = (ev) => {
      const w = packWaiters.get(ev.data.id);
      if (!w) return;
      packWaiters.delete(ev.data.id);
      if (ev.data.error) w.reject(new Error(ev.data.error)); else w.resolve(ev.data.packed);
    };
    packer.onerror = (e) => {
      for (const w of packWaiters.values()) w.reject(new Error(e.message || 'worker failed'));
      packWaiters.clear();
      const failed = packer;
      packer = null; // fall back to synchronous packing next time
      try { failed.terminate(); } catch { /* already gone */ }
    };
  } catch {
    packer = null;
  }
  return packer;
}

/**
 * Save a slot without blocking the main thread on compression (the game serialisation
 * itself still runs here). Falls back to saveToSlot when workers are unavailable.
 * @param {string} slot
 * @param {any} game
 * @returns {Promise<{ok:boolean,quota?:boolean,error?:string}>}
 */
export function saveToSlotAsync(slot, game, stats) {
  const w = getPacker();
  if (!w) return Promise.resolve(saveToSlot(slot, game));
  const s = game.state;
  const meta = { date: s.date, money: s.company.money, savedAt: Date.now(), seed: s.seed };
  const id = ++packSeq;
  // SV: the snapshot is serialised in time slices and streamed to the worker piece by piece (each <= 512 KB,
  // so no single huge postMessage copy). The sim is held (no ticks, commands blocked) until the last piece is posted.
  return new Promise((resolve) => {
    let settled = false;
    let active = true;
    let holdHeld = false;
    const finish = (result) => { if (settled) return; settled = true; resolve(result); };
    const releaseHold = () => { if (holdHeld) { holdHeld = false; endSaveHold(); } };
    // A worker can die without delivering either a reply or an error event: do not leave the save (and the
    // save hold / autosaveBusy flag) pending forever. After the watchdog the synchronous path writes the slot.
    const fallback = (err) => {
      if (!active) return;
      active = false;
      packWaiters.delete(id);
      clearTimeout(timer);
      try { w.terminate(); } catch { /* already gone */ }
      if (packer === w) packer = null; // pack a later save synchronously
      const remaining = Array.from(packWaiters.values());
      packWaiters.clear();
      for (const waiter of remaining) {
        try { waiter.reject(err || new Error('packer worker terminated')); } catch { /* ignore */ }
      }
      releaseHold();
      if (err && !logger.warn('storage', 'sliced save failed; saving synchronously', err)) console.warn('sliced save failed; saving synchronously', err);
      finish(saveToSlot(slot, game));
    };
    const timer = setTimeout(() => {
      if (packWaiters.has(id)) fallback(new Error('packer worker timed out'));
    }, PACK_WATCHDOG_MS);
    packWaiters.set(id, {
      resolve: (packed) => {
        if (!active) return;
        active = false;
        clearTimeout(timer);
        releaseHold();
        try {
          localStorage.setItem(PREFIX + slot, ZPREFIX + packed);
          try { localStorage.setItem(PREFIX + slot + ':meta', JSON.stringify(meta)); } catch { /* keep the valid data */ }
          finish({ ok: true });
        } catch (err) {
          const res = quotaResult(err);
          if (res.quota) {
            try { localStorage.removeItem(PREFIX + slot + ':meta'); } catch { /* ignore */ }
          }
          finish(res);
        }
      },
      // worker failed: synchronous save of the same slot
      reject: () => fallback(new Error('packer worker failed')),
    });
    holdHeld = true;
    beginSaveHold();
    try {
      const post = (msg) => { if (!active) return; const t = performance.now(); w.postMessage(msg); if (stats) stats.maxBlockMs = Math.max(stats.maxBlockMs || 0, performance.now() - t); };
      post({ op: 'begin', id, meta });
      game.serializeAsync(stats, (chunk) => post({ op: 'chunk', id, data: chunk }))
        .then(() => { if (!active) return; releaseHold(); post({ op: 'end', id }); }, (err) => {
          if (!active) return;
          if (!logger.warn('storage', 'streamed save failed; saving synchronously', err)) console.warn('streamed save failed; saving synchronously', err);
          fallback(err);
        });
    } catch (err) {
      fallback(err);
    }
  });
}

/** Map a storage error to the saveToSlot result shape. */
function quotaResult(err) {
  const quota = !!err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014);
  return { ok: false, quota, error: quota ? 'Save too large for browser storage' : 'Save failed: ' + (err && err.message ? err.message : err) };
}

/**
 * Read a slot's serialized game string.
 * @param {string} slot
 * @returns {string|null}
 */
export function loadSlotData(slot) {
  try {
    const raw = localStorage.getItem(PREFIX + slot);
    if (!raw) return null;
    return decodeRaw(raw).data || null;
  } catch {
    return null;
  }
}

/**
 * Load a slot for the UI, distinguishing an empty slot from a corrupted one.
 * `meta` can exist while the payload is missing/unreadable (e.g. interrupted writes), which is what the
 * load windows surface as "Save slot N is corrupt" instead of silently doing nothing.
 * @param {string} slot
 * @returns {{status:'ok',data:string,meta:object|null}|{status:'empty'}|{status:'corrupt',meta:object|null}}
 */
export function readSlot(slot) {
  const meta = slotMeta(slot);
  let raw = null;
  try { raw = localStorage.getItem(PREFIX + slot); } catch { return { status: 'empty' }; }
  if (!raw) return meta ? { status: 'corrupt', meta } : { status: 'empty' };
  try {
    const data = decodeRaw(raw).data || null;
    return data ? { status: 'ok', data, meta } : { status: 'corrupt', meta };
  } catch {
    return { status: 'corrupt', meta };
  }
}

/**
 * Cheap slot presence check: never decodes the payload (the Load window calls this for every slot).
 * 'meta-only' means a meta record exists but the payload is missing (interrupted write) -> corrupt.
 * @param {string} slot
 * @returns {{state:'empty'|'present'|'meta-only',meta:object|null}}
 */
export function slotPresence(slot) {
  const meta = slotMeta(slot);
  let raw = null;
  try { raw = localStorage.getItem(PREFIX + slot); } catch { return { state: 'empty', meta: null }; }
  if (!raw) return meta ? { state: 'meta-only', meta } : { state: 'empty', meta: null };
  try {
    const decoded = decodeRaw(raw);
    if (!decoded || !decoded.data) return { state: 'corrupt', meta };
  } catch {
    return { state: 'corrupt', meta };
  }
  return { state: 'present', meta };
}

/**
 * Slot metadata (or null when empty).
 * @param {string} slot
 * @returns {{date:any,money:number,savedAt:number,seed:number}|null}
 */
export function slotMeta(slot) {
  try {
    const small = localStorage.getItem(PREFIX + slot + ':meta');
    if (small) return JSON.parse(small);
    const raw = localStorage.getItem(PREFIX + slot);
    if (!raw) return null;
    return decodeRaw(raw).meta || null;
  } catch {
    return null;
  }
}

/**
 * Delete a slot.
 * @param {string} slot
 */
export function deleteSlot(slot) {
  try { localStorage.removeItem(PREFIX + slot); localStorage.removeItem(PREFIX + slot + ':meta'); } catch { /* ignore */ }
}

/**
 * Trigger a download of the serialized game as a JSON file.
 * With the sim in a worker (game.savesElsewhere) the string comes from there and the result is a promise.
 * @param {any} game
 */
export function exportToFile(game, data) {
  try {
    if (data === undefined && game.savesElsewhere) {
      return game.serializeAsync().then((d) => exportToFile(game, d), (err) => ({ ok: false, error: 'Export failed: ' + (err?.message || err) }));
    }
    const blob = new Blob([data ?? game.serialize()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = game.state.date;
    a.href = url;
    a.download = `singularity-${d.year}-${String(d.month + 1).padStart(2, '0')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true };
  } catch (err) {
    if (!logger.warn('storage', 'Export failed', err)) console.warn('Export failed', err);
    return { ok: false, error: 'Export failed: ' + (err && err.message ? err.message : err) };
  }
}

/**
 * Ask the user for a JSON file and resolve with its text.
 * @returns {Promise<string|null>}
 */
export function importFromFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';
    const GRACE_MS = 1500;
    let settled = false;
    let reading = false;
    let blurSeen = false;
    let closeTimer = null;
    const hasFile = () => !!(input.files && input.files.length);
    // 'cancel' and the focus fallback are only tentative: a 'change' carrying a file always wins.
    const tentativeNull = () => {
      if (settled || reading || closeTimer != null) return;
      closeTimer = setTimeout(() => {
        closeTimer = null;
        if (!settled && !reading && !hasFile()) done(null);
        else if (!settled && !reading) onChange();
      }, GRACE_MS);
    };
    const onBlur = () => { blurSeen = true; };
    const onFocus = () => {
      // older engines never fire 'cancel': returning focus after the window lost it is the only hint
      if (blurSeen) tentativeNull();
    };
    const onCancel = () => tentativeNull();
    const cleanup = () => {
      if (closeTimer != null) { clearTimeout(closeTimer); closeTimer = null; }
      input.removeEventListener('change', onChange);
      input.removeEventListener('cancel', onCancel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('blur', onBlur);
      }
      if (input.parentNode && input.parentNode.removeChild) input.parentNode.removeChild(input);
    };
    const done = (text) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(text);
    };
    const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
    const unwrapImported = (raw) => {
      if (typeof raw !== 'string' || raw.length > MAX_IMPORT_BYTES) return null;
      let text = raw;
      if (text.startsWith(ZPREFIX)) {
        try { text = decompress(text.slice(ZPREFIX.length)); } catch { return null; }
      }
      const trimmed = text.trim();
      if (trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.meta && typeof parsed.data === 'string') {
            return parsed.data;
          }
        } catch {
          // Leave malformed JSON as-is so Game.deserialize reports the parse error
        }
      }
      return text;
    };
    function onChange() {
      if (settled || reading) return;
      const f = input.files && input.files[0];
      if (!f) return tentativeNull();
      if (typeof f.size === 'number' && f.size > MAX_IMPORT_BYTES) {
        if (!logger.warn('storage', 'Import file too large', f.size)) console.warn('Import file too large:', f.size);
        return done(null);
      }
      reading = true;
      if (closeTimer != null) { clearTimeout(closeTimer); closeTimer = null; }
      f.text().then((raw) => done(unwrapImported(raw)), () => done(null));
    }
    input.addEventListener('change', onChange);
    input.addEventListener('cancel', onCancel);
    if (typeof window !== 'undefined') {
      window.addEventListener('blur', onBlur);
      window.addEventListener('focus', onFocus);
    }
    if (typeof document !== 'undefined' && document.body && document.body.appendChild) document.body.appendChild(input);
    input.click();
  });
}

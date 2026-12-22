/**
 * Keyboard shortcut table (OpenTTD-style hotkeys). Pure data + helpers so the defaults, overrides and
 * conflicts can be unit-tested. Overrides live in this browser (localStorage 'tt.hotkeys'), never in the save.
 * Keys are stored lower-cased (input.js lower-cases e.key); ' ' is Space.
 *
 * Rebindable actions (`id`) are dispatched by main.js through `applyHotkeys`. Tool-internal keys
 * (rotate, cycle, length...) are listed in READ_ONLY_HOTKEYS: they stay in the tools and cannot be rebound.
 * A binding may also be a Ctrl/Alt combination ('ctrl+shift+k', keyFromEvent); the defaults are all single
 * keys, so nothing changes until the user rebinds one. Combinations the game toggles (Ctrl+digit
 * transparency, Ctrl+Alt+C cheats) and the browser reserves are refused by bindProblem.
 */

import { FIXED_SHORTCUTS } from '../../input/fixedShortcuts.js';
import { TRANSPARENCY_OPTIONS } from '../../renderer/core/transparency.js';
import { featureItemShown } from '../core/featureUi.js';

export const HOTKEYS_STORAGE_KEY = 'tt.hotkeys';

/** Keys that are never bindable (pan, zoom, cancel), so they keep working. */
export const RESERVED_KEYS = ['escape', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', 'r', '+', '=', '-', '_', '[', ']'];

/**
 * Combinations the game already consumes before the rebindable table: Ctrl+1..9 (and Ctrl+Shift+1..9) toggle
 * the transparency classes (input/input.js, renderer/core/transparency.js), Ctrl+Alt+C opens the cheats window.
 * Binding one of these would make a shortcut that can never fire.
 */
export const RESERVED_COMBOS = Object.freeze([
  ...TRANSPARENCY_OPTIONS.flatMap((_, i) => [`ctrl+${i + 1}`, `ctrl+shift+${i + 1}`]),
  'alt+1', 'alt+2', 'alt+3', 'alt+4', 'alt+5', 'alt+6',
  'ctrl+alt+c',
]);

/**
 * Combinations the browser keeps for itself (tab/window management, reload, address bar).
 * A web page cannot reliably intercept them, so they are refused instead of creating a dead binding.
 */
export const BROWSER_RESERVED_COMBOS = Object.freeze([
  'ctrl+w', 'ctrl+t', 'ctrl+n', 'ctrl+r', 'ctrl+l', 'ctrl+shift+w', 'ctrl+shift+t', 'ctrl+shift+n',
  'ctrl+tab', 'ctrl+shift+tab', 'ctrl+pageup', 'ctrl+pagedown', 'alt+f4',
]);

/** Canonical modifier order in a stored combination ('ctrl+shift+1'). */
export const COMBO_MODIFIERS = ['ctrl', 'alt', 'shift'];

/** True for a stored value like 'ctrl+shift+1' (as opposed to a single key). */
export function isKeyCombo(k) {
  return typeof k === 'string' && k.includes('+');
}

/** @typedef {{id:string, label:string, group:string, key:string}} HotkeyAction */

/** Rebindable actions with their default keys (the defaults of the old hard-coded shortcuts). */
export const HOTKEY_ACTIONS = [
  { id: 'pause', label: 'Pause / resume', group: 'Game', key: ' ' },
  { id: 'win:vehicles', label: 'Vehicles', group: 'Windows', key: 'v' },
  { id: 'win:finances', label: 'Finances', group: 'Windows', key: 'f' },
  { id: 'win:towns', label: 'Towns', group: 'Windows', key: 't' },
  { id: 'win:stations', label: 'Stations', group: 'Windows', key: 'b' },
  { id: 'win:map', label: 'Map', group: 'Windows', key: 'p' },
  { id: 'win:graphs', label: 'Graphs', group: 'Windows', key: 'e' },
  { id: 'win:industries', label: 'Industries', group: 'Windows', key: 'i' },
  { id: 'win:news', label: 'News', group: 'Windows', key: 'n' },
  { id: 'win:issues', label: 'Issues', group: 'Windows', key: 'g' },
  { id: 'win:metro', label: 'Metro', group: 'Windows', key: 'u' },
  { id: 'win:signs', label: 'Signs', group: 'Windows', key: '/' },
  { id: 'win:goals', label: 'Goals', group: 'Windows', key: 'o' },
  { id: 'win:contracts', label: 'Contracts', group: 'Windows', key: "'" },
  { id: 'win:trade', label: 'Customs & Trade', group: 'Windows', key: 'x' },
  { id: 'win:budget', label: 'State Budget', group: 'Windows', key: '$' },
  { id: 'win:supplyChain', label: 'Supply & Tech', group: 'Windows', key: '#' },
  { id: 'win:simWorkers', label: 'Workers', group: 'Windows', key: '%' },
  { id: 'win:construction', label: 'Construction Manager', group: 'Windows', key: '`' },
  { id: 'win:load', label: 'Load game', group: 'Windows', key: 'l' },
  { id: 'win:help', label: 'Help', group: 'Windows', key: 'h' },
  { id: 'lastNews', label: 'Last news message (repeat: older)', group: 'Windows', key: '\\' },
  { id: 'win:hotkeys', label: 'Keyboard shortcuts', group: 'Windows', key: '?' },
  { id: 'metroOverlay', label: 'Metro overlay on/off', group: 'View', key: 'j' },
  { id: 'linkOverlay', label: 'Link graph overlay on/off', group: 'View', key: ',' },
  { id: 'bottlenecks', label: 'Bottleneck lens on/off', group: 'View', key: ';' },
  { id: 'environmentOverlay', label: 'Noise & pollution overlay', group: 'View', key: '~' },
  { id: 'undoBuild', label: 'Undo last road/prefab build', group: 'Build', key: '!' },
  { id: 'screenshot', label: 'Screenshot (map view as PNG)', group: 'View', key: '.' },
  { id: 'graphics', label: 'Graphics: OpenGFX / procedural', group: 'View', key: 'k' },
  { id: 'sound', label: 'Mute / unmute sound', group: 'View', key: 'm' },
  { id: 'tool:rail', label: 'Rail', group: 'Build tools', key: '1' },
  { id: 'tool:road', label: 'Road', group: 'Build tools', key: '2' },
  { id: 'tool:station', label: 'Station', group: 'Build tools', key: '3' },
  { id: 'tool:busStop', label: 'Bus Stop', group: 'Build tools', key: '4' },
  { id: 'tool:truckStop', label: 'Truck Stop', group: 'Build tools', key: '5' },
  { id: 'tool:railDepot', label: 'Rail Depot', group: 'Build tools', key: '6' },
  { id: 'tool:roadDepot', label: 'Road Depot', group: 'Build tools', key: '7' },
  { id: 'tool:demolish', label: 'Demolish', group: 'Build tools', key: '8' },
  { id: 'tool:query', label: 'Query', group: 'Build tools', key: '9' },
  { id: 'alt:query', label: 'Query (alternative key)', group: 'Build tools', key: 'q' },
  { id: 'tool:airport', label: 'Airport', group: 'Build tools', key: '0' },
  { id: 'tool:terraform', label: 'Terraform', group: 'Build tools', key: 'z' },
  { id: 'tool:plant', label: 'Plant trees', group: 'Build tools', key: 'y' },
  { id: 'tool:utility_link', label: 'Utility Corridor', group: 'Build tools', key: '&' },
  { id: 'tool:conduit', label: 'Factory Conduit', group: 'Build tools', key: '^' },
];

/** Fixed keys: shown in the list, not rebindable (the tool or the camera owns them). */
export const READ_ONLY_HOTKEYS = [
  { label: 'Pan camera', group: 'Camera', keys: 'Right/middle drag, W A S D, arrow keys' },
  { label: 'Rail track type: Rail / Electric / Monorail / Maglev', group: 'Build tools', keys: '; (Rail, Station or Rail Depot tool; the hint shows the choice)' },
  { label: 'Zoom in / out', group: 'Camera', keys: '+ / -, mouse wheel' },
  { label: 'Cancel tool / close window', group: 'Camera', keys: 'Esc' },
  { label: 'Smooth roads and rails on/off', group: 'View', keys: 'R (when no tool uses R)' },
  { label: 'Rotate station / depot', group: 'Build tools', keys: 'R' },
  { label: 'Station length', group: 'Build tools', keys: '[ and ]' },
  { label: 'Station: cycle style', group: 'Build tools', keys: 'Shift+S / Tab' },
  { label: 'Signal: cycle type', group: 'Build tools', keys: 'Shift+S / Tab / [ ]' },
  { label: 'Electrify: toggle', group: 'Build tools', keys: 'X' },
  { label: 'Utility Corridor / Factory Conduit: cycle type', group: 'Build tools', keys: 'Tab / [ ] / X' },
  { label: 'Utility Corridor / Factory Conduit: toggle remove mode', group: 'Build tools', keys: 'R' },
  { label: 'Terraform: cycle mode', group: 'Build tools', keys: 'C' },
  { label: 'Objects: cycle', group: 'Build tools', keys: 'J' },
  { label: 'Line drag: cycle shape', group: 'Build tools', keys: 'C' },
  { label: 'Save RTS control group', group: 'Civ & RTS', keys: 'Ctrl+1..9' },
  { label: 'Recall RTS control group', group: 'Civ & RTS', keys: '1..9' },
  { label: 'Attack-Move selected units', group: 'Civ & RTS', keys: 'Q or Shift+A' },
  { label: 'Stop selected units', group: 'Civ & RTS', keys: 'X' },
  { label: 'Focus next idle villager', group: 'Civ & RTS', keys: '.' },
  { label: 'Cancel RTS build / attack-move / close modal', group: 'Civ & RTS', keys: 'Esc' },
  { label: 'Line drag: tunnel / bridge (rail, road)', group: 'Build tools', keys: 'U' },
  { label: 'Line drag: road type (Street/Avenue/Boulevard/Highway)', group: 'Build tools', keys: 'H' },
  { label: 'Road: build / upgrade mode', group: 'Build tools', keys: 'G (Road tool)' },
  { label: 'Road: one-way direction (along / against the drag)', group: 'Build tools', keys: 'V (Road tool)' },
  { label: 'Road: single piece orientation; trumpet stem', group: 'Build tools', keys: 'R (Road or Trumpet tool)' },
  { label: 'Undo last build (standard alias)', group: 'Build', keys: 'Ctrl+Z / Cmd+Z (unless rebound to another action)' },
  { label: 'Power Grid lens on/off', group: 'View', keys: 'Alt+1' },
  { label: 'Water & Sewage lens on/off', group: 'View', keys: 'Alt+2' },
  { label: 'Storage Backpressure lens on/off', group: 'View', keys: 'Alt+3' },
  { label: 'Workforce / Staffing lens on/off', group: 'View', keys: 'Alt+4' },
  { label: 'Resource Deposits lens on/off', group: 'View', keys: 'Alt+5' },
  { label: 'District Heating lens on/off', group: 'View', keys: 'Alt+6' },
  // Fixed global keys (OpenTTD main_gui/toolbar_gui); listed from the same table input.js dispatches.
  ...FIXED_SHORTCUTS.map((s) => ({
    label: s.label,
    group: s.group,
    keys: s.key === 'c' ? 'C (when no tool uses C)'
      : s.key === 'delete' ? 'Delete (not in a text field)'
        : keyLabel(s.key),
  })),
];

/**
 * Normalise a KeyboardEvent.key into a stored key, or null for modifier-only / unusable keys.
 * @param {string} k
 */
export function normalizeKey(k) {
  if (typeof k !== 'string' || k === '') return null;
  if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified', 'OS'].includes(k)) return null;
  if (k === 'Spacebar') return ' ';
  return k.toLowerCase();
}

/** Human label for one base key: ' ' -> Space, single letters upper-case. */
function baseKeyLabel(k) {
  if (k === ' ') return 'Space';
  if (k.length === 1) return k.toUpperCase();
  return k.charAt(0).toUpperCase() + k.slice(1);
}

const MODIFIER_LABELS = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Meta' };

/** Human label for a stored key or combination: 'ctrl+shift+1' -> 'Ctrl+Shift+1'. */
export function keyLabel(k) {
  if (!k) return '';
  if (!isKeyCombo(k)) return baseKeyLabel(k);
  const parts = k.split('+');
  const base = parts.pop();
  return [...parts.map((m) => MODIFIER_LABELS[m] || baseKeyLabel(m)), baseKeyLabel(base)].join('+');
}

/**
 * Base key of a keydown event, used when a modifier is held. Uses the physical key (e.code) so that
 * Ctrl+Shift+1 and Ctrl+1 stay distinct; falls back to KeyboardEvent.key for pads and synthetic events.
 * @param {KeyboardEvent|{key:string,code?:string}} e
 */
function comboBaseFromEvent(e) {
  const code = typeof e.code === 'string' ? e.code : '';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return 'numpad' + code.slice(6);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code.toLowerCase();
  if (code === 'Space') return ' ';
  if (code === 'Tab') return 'tab';
  if (code === 'Enter' || code === 'NumpadEnter') return 'enter';
  if (code === 'Escape') return 'escape';
  if (code === 'Backspace') return 'backspace';
  if (code === 'Delete') return 'delete';
  if (/^Arrow/.test(code)) return code.toLowerCase();
  return normalizeKey(e.key);
}

/**
 * Stored key for a keydown event: a single key as before when no Ctrl/Alt/Meta is held, or a canonical
 * combination ('ctrl+1', 'alt+shift+k') when one is. Shift alone stays a plain key, so the existing
 * defaults keep working whether or not the user holds Shift.
 * @param {KeyboardEvent|{key:string,code?:string,ctrlKey?:boolean,altKey?:boolean,shiftKey?:boolean,metaKey?:boolean}} e
 * @returns {string|null} null for modifier-only / unusable keys
 */
export function keyFromEvent(e) {
  if (!e || typeof e.key !== 'string') return null;
  const ctrl = !!(e.ctrlKey || e.metaKey); // Cmd on macOS behaves as Ctrl
  const alt = !!e.altKey;
  const shift = !!e.shiftKey;
  if (!ctrl && !alt) return normalizeKey(e.key);
  const base = comboBaseFromEvent(e);
  if (!base) return null;
  const parts = [];
  if (ctrl) parts.push('ctrl');
  if (alt) parts.push('alt');
  if (shift) parts.push('shift');
  return `${parts.join('+')}+${base}`;
}

/** Default key map: id -> key. */
export function defaultKeys() {
  return Object.fromEntries(HOTKEY_ACTIONS.map((a) => [a.id, a.key]));
}

/** Default storage: localStorage when present, else null. */
function defaultStorage() {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/**
 * Read the saved overrides ({id: key}); invalid entries are dropped.
 * @param {{getItem:(k:string)=>string|null}|null} [storage]
 * @returns {Record<string,string>}
 */
export function loadOverrides(storage = defaultStorage()) {
  if (!storage) return {};
  let raw = null;
  try { raw = storage.getItem(HOTKEYS_STORAGE_KEY); } catch { return {}; }
  if (!raw) return {};
  try {
    const o = JSON.parse(raw);
    const known = new Set(HOTKEY_ACTIONS.map((a) => a.id));
    const out = {};
    for (const [id, key] of Object.entries(o || {})) {
      // A fixed key (Delete, C, F1-F10) is always handled first by input.js: a stored binding to it is dead, so drop it.
      if (known.has(id) && typeof key === 'string' && key !== '' && !isFixedKey(key)) out[id] = key;
    }
    return out;
  } catch { return {}; }
}

/**
 * Save the overrides; entries equal to the default are not stored.
 * @param {Record<string,string>} overrides
 * @param {{setItem:(k:string,v:string)=>void}|null} [storage]
 */
export function saveOverrides(overrides, storage = defaultStorage()) {
  const defs = defaultKeys();
  const out = {};
  for (const [id, key] of Object.entries(overrides)) if (id in defs && key !== defs[id]) out[id] = key;
  if (!storage) return;
  try {
    if (Object.keys(out).length) storage.setItem(HOTKEYS_STORAGE_KEY, JSON.stringify(out));
    else if (storage.removeItem) storage.removeItem(HOTKEYS_STORAGE_KEY);
    else storage.setItem(HOTKEYS_STORAGE_KEY, '{}');
  } catch { /* ignore */ }
}

/**
 * Effective key per action: override if present, else default.
 * @param {Record<string,string>} overrides
 * @returns {Record<string,string>} id -> key
 */
export function effectiveKeys(overrides) {
  const out = defaultKeys();
  for (const [id, key] of Object.entries(overrides || {})) if (id in out) out[id] = key;
  return out;
}

/**
 * Action (id) that already uses `key`, other than `id`; null when free.
 * @param {Record<string,string>} keys effective keys (from effectiveKeys)
 */
export function findConflict(keys, id, key) {
  for (const [other, k] of Object.entries(keys)) if (other !== id && k === key) return other;
  return null;
}

/** Label of an action id (or the id itself when unknown). */
export function actionLabel(id) {
  const a = HOTKEY_ACTIONS.find((x) => x.id === id);
  return a ? a.label : id;
}

/** True when `key` is one of the game's fixed shortcuts (FIXED_SHORTCUTS: Delete, C, F1-F10). */
export function isFixedKey(key) {
  return FIXED_SHORTCUTS.some((s) => s.key === key);
}

/** Why a key cannot be bound, or null when it is allowed. */
export function bindProblem(key) {
  if (!key) return 'That key cannot be used.';
  const fixed = FIXED_SHORTCUTS.find((s) => s.key === key);
  // input.js runs the fixed shortcuts before the rebindable table, so a binding to one could never fire.
  if (fixed) return `"${keyLabel(key)}" is a reserved shortcut (fixed key: ${fixed.label}).`;
  if (isKeyCombo(key)) {
    // OpenTTD has no modifier bindings either, but TT's fixed toggles use Ctrl+digit; refuse only the
    // combinations the game or the browser already owns so an accepted binding always fires.
    if (RESERVED_COMBOS.includes(key)) return `"${keyLabel(key)}" is used by the game (transparency / lenses / cheats).`;
    if (BROWSER_RESERVED_COMBOS.includes(key)) return `"${keyLabel(key)}" is reserved by the browser.`;
    return null;
  }
  if (RESERVED_KEYS.includes(key)) return `"${keyLabel(key)}" is reserved for camera and cancel.`;
  return null;
}

/**
 * Bind `id` to `key`. With swap, the action that held `key` takes the old key of `id`.
 * @param {Record<string,string>} overrides current overrides
 * @param {string} id
 * @param {string} key normalised key
 * @param {{swap?:boolean}} [opt]
 * @returns {{overrides: Record<string,string>, displaced: string|null}} displaced = action that lost the key (swap only)
 */
export function bindKey(overrides, id, key, opt = {}) {
  const keys = effectiveKeys(overrides);
  const other = findConflict(keys, id, key);
  const next = { ...overrides };
  let displaced = null;
  if (other && opt.swap) {
    next[other] = keys[id];
    displaced = other;
  }
  next[id] = key;
  // drop overrides that are back at their default
  const defs = defaultKeys();
  for (const k of Object.keys(next)) if (next[k] === defs[k]) delete next[k];
  return { overrides: next, displaced };
}

/** Reset everything to defaults. */
export function resetOverrides() {
  return {};
}

/** Label for a tooltip: "Rail (1)" or just the label when unbound. */
export function hotkeyTitle(label, id, keys = effectiveKeys(loadOverrides())) {
  const k = keys[id];
  return k ? `${label} (${keyLabel(k)})` : label;
}

/**
 * Turn the effective keys into a shortcut dispatch table: key -> handler.
 * @param {Record<string,string>} keys effective keys
 * @param {Record<string,()=>void>} handlers action id -> handler (missing ids are skipped)
 */
export function shortcutTable(keys, handlers) {
  const out = {};
  for (const a of HOTKEY_ACTIONS) {
    if (!featureItemShown(a.id)) continue; // feature switched off: no key for it
    const k = keys[a.id];
    const fn = handlers[a.id];
    if (k && fn) out[k] = fn;
  }
  // Ctrl+Z (Cmd+Z: keyFromEvent maps Meta to ctrl) always undoes the last build too, as in most builders
  // (Traficity research rec #1), unless the player bound Ctrl+Z to another action.
  if (handlers.undoBuild && !out[UNDO_ALIAS]) out[UNDO_ALIAS] = handlers.undoBuild;
  return out;
}

/** Built-in second key of the undoBuild action (see shortcutTable). */
export const UNDO_ALIAS = 'ctrl+z';

/**
 * Label of every key that undoes the last build: "Ctrl+Z or !" (the alias only when it still dispatches undo).
 * @param {Record<string,string>} keys effective keys
 * @returns {string} '' when nothing undoes
 */
export function undoKeysLabel(keys) {
  const own = keys.undoBuild || '';
  const aliasFree = !Object.entries(keys).some(([id, k]) => id !== 'undoBuild' && k === UNDO_ALIAS);
  const labels = [aliasFree ? keyLabel(UNDO_ALIAS) : '', own ? keyLabel(own) : ''].filter(Boolean);
  return [...new Set(labels)].join(' or ');
}

/**
 * Attach a keydown capture listener to `target` and return the function that removes it. Used by the
 * hotkey editor while it waits for a key, so closing the window can always detach it.
 * @param {{addEventListener:Function, removeEventListener:Function}} target
 * @param {(e: any) => void} fn
 * @returns {() => void} detach
 */
export function captureKeydown(target, fn) {
  target.addEventListener('keydown', fn, true);
  return () => target.removeEventListener('keydown', fn, true);
}

/** Change listeners (window UI, toolbar tooltips, main shortcut table). */
const listeners = new Set();
/** @param {()=>void} fn @returns {()=>void} unsubscribe */
export function onHotkeysChanged(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function emitHotkeysChanged() { for (const fn of listeners) fn(); }

/** Current overrides, cached after the first read; updated by setOverrides. */
let current = null;
export function currentOverrides() {
  if (!current) current = loadOverrides();
  return current;
}
/** Persist + broadcast a new override set. */
export function setOverrides(overrides) {
  current = { ...overrides };
  saveOverrides(current);
  emitHotkeysChanged();
}

/**
 * True when an event target or focused element is a text/form input or contentEditable region.
 * @param {any} target
 * @returns {boolean}
 */
export function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = String(target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable === true) return true;
  const ce = target.contentEditable ?? (typeof target.getAttribute === 'function' ? target.getAttribute('contenteditable') : null);
  if (ce === '' || ce === 'true' || ce === 'plaintext-only') return true;
  if (typeof target.closest === 'function' && target.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]')) {
    return true;
  }
  return false;
}

/**
 * Format a clear user-facing toast message and severity for an undoLastBuild() result.
 * @param {{ok?:boolean, label?:string|null, refunded?:number, error?:string}|null|undefined} res
 * @returns {{message:string, kind:'good'|'warn'}}
 */
export function formatUndoToast(res) {
  if (!res || !res.ok) {
    return { message: (res && res.error) || 'Nothing to undo', kind: 'warn' };
  }
  const base = res.label ? `Undid ${res.label}` : 'Undid last build';
  const refunded = typeof res.refunded === 'number' && res.refunded > 0 ? Math.round(res.refunded) : 0;
  const suffix = refunded > 0 ? ` (refunded $${refunded.toLocaleString()})` : '';
  return { message: `${base}${suffix}`, kind: 'good' };
}

/**
 * Execute app.game.undoLastBuild(), refresh UI/toolbar state, and display a toast.
 * @param {any} app
 */
export function performUndoBuild(app) {
  const res = app?.game?.undoLastBuild?.() ?? { ok: false, error: 'Nothing to undo' };
  const { message, kind } = formatUndoToast(res);
  app?.toast?.(message, kind);
  app?.syncUi?.();
  app?.toolbar?.update?.();
  app?.ui?.refreshToolbar?.();
  return res;
}

/** Active global undo listeners per event target so re-binding never double-fires. */
const activeUndoBindings = new WeakMap();

/**
 * Wire global Ctrl+Z / Cmd+Z to undo the last build action, ignoring Shift combos and editable inputs.
 * Runs in capture phase and stops immediate propagation when handled so input.js does not double-undo.
 * @param {any} app
 * @param {{addEventListener:Function, removeEventListener?:Function}|null} [target]
 * @returns {()=>void} unbind
 */
export function bindGlobalUndoHotkey(app, target = (typeof window !== 'undefined' ? window : null)) {
  if (!target || typeof target.addEventListener !== 'function') return () => {};
  const prev = activeUndoBindings.get(target);
  if (prev) prev();
  const onKeyDown = (e) => {
    if (!e || e.defaultPrevented) return;
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
    const k = typeof e.key === 'string' ? e.key.toLowerCase() : '';
    if (k !== 'z' && e.code !== 'KeyZ') return;
    const active = (typeof document !== 'undefined' && document && document.activeElement) ? document.activeElement : null;
    if (isEditableTarget(e.target) || isEditableTarget(active)) return;
    const keys = effectiveKeys(currentOverrides());
    if (Object.entries(keys).some(([id, bound]) => id !== 'undoBuild' && bound === UNDO_ALIAS)) return;
    e.preventDefault?.();
    e.stopImmediatePropagation?.();
    performUndoBuild(app);
  };
  target.addEventListener('keydown', onKeyDown, true);
  const unbind = () => {
    target.removeEventListener?.('keydown', onKeyDown, true);
    if (activeUndoBindings.get(target) === unbind) activeUndoBindings.delete(target);
  };
  activeUndoBindings.set(target, unbind);
  return unbind;
}

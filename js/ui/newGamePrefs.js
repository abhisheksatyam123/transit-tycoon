/**
 * New-game preferences (OpenTTD "new game" settings), browser-only and never in the save.
 * 'tt.newGameSettings': game settings marked `newGame` in settingsGroups.js. Changing one in the Settings
 * window remembers it here; the next New Game dialog start carries them over (carryOverNewGameSettings).
 * 'tt.newGameMapgen': the New Game dialog's map-generator select choices (see below).
 */
import { SETTING_META } from './settingsGroups.js';
import { DEFAULT_SETTINGS, CITY_MODE_SETTINGS, REPUBLIC_MODE_SETTINGS, REALISTIC_REPUBLIC_SETTINGS, CIV_RTS_MODE_SETTINGS } from '../simulation/settings.js';
import { MAPGEN_DEFAULTS } from '../simulation/game.js';
import { HEIGHTMAP_ROTATIONS } from '../simulation/heightmap.js';

const NEW_GAME_KEY = 'tt.newGameSettings';

/** Keys of the settings that apply to new games. */
export const NEW_GAME_SETTING_KEYS = SETTING_META.filter((m) => m.newGame).map((m) => m.key);

/**
 * Parse the stored JSON. Invalid JSON, arrays and unknown keys / values are dropped.
 * @param {string|null|undefined} raw
 * @returns {Record<string, boolean|number>}
 */
export function parseNewGameSettings(raw) {
  if (!raw) return {};
  let o;
  try { o = JSON.parse(raw); } catch { return {}; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
  const out = {};
  for (const k of NEW_GAME_SETTING_KEYS) {
    const v = o[k];
    // type must match the default: booleans stay booleans, numbers finite, strings only a listed choice
    // (e.g. townLayout / roadSide). A mismatched or corrupt value is dropped (the default applies).
    if (typeof v !== typeof DEFAULT_SETTINGS[k]) continue;
    if (typeof v === 'number' && !Number.isFinite(v)) continue;
    const meta = SETTING_META.find((m) => m.key === k);
    if (typeof v === 'string' && meta && meta.type === 'select' && Array.isArray(meta.options)
      && !meta.options.some(([ov]) => ov === v)) continue;
    out[k] = v;
  }
  return out;
}

/** @returns {Record<string, boolean|number>} remembered new-game settings ({} when none or storage unavailable) */
export function loadNewGameSettings() {
  try {
    return parseNewGameSettings(typeof localStorage === 'undefined' ? null : localStorage.getItem(NEW_GAME_KEY));
  } catch {
    return {};
  }
}

/**
 * Remember one new-game setting. Silently does nothing for keys that are not new-game settings or when storage is unavailable.
 * @param {string} key
 * @param {boolean|number|string} value
 */
export function saveNewGameSetting(key, value) {
  if (!NEW_GAME_SETTING_KEYS.includes(key)) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const cur = parseNewGameSettings(localStorage.getItem(NEW_GAME_KEY));
    cur[key] = value;
    localStorage.setItem(NEW_GAME_KEY, JSON.stringify(cur));
  } catch {
    // storage unavailable or full: the setting still applies to the current game
  }
}

/** Forget remembered new-game settings (Settings -> Reset to defaults): the next New Game uses defaults. */
export function clearNewGameSettings() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(NEW_GAME_KEY);
  } catch {
    // storage unavailable: nothing to clear
  }
  return {};
}

/** localStorage key for the New Game map-generator select choices (not in the save). */
export const NEW_GAME_MAPGEN_KEY = 'tt.newGameMapgen';

/**
 * Allowed values for each persisted map-generator option, mirroring the New Game dialog's selects.
 * Used to reject missing or corrupt stored values (they fall back to the default).
 */
export const MAPGEN_PREF_VALUES = Object.freeze({
  terrain: ['normal', 'flat', 'hilly', 'mountainous'],
  seaLevel: ['medium', 'none', 'low', 'high'],
  rivers: ['none', 'few', 'many', 'flowing'],
  cliffs: ['off', 'on'],
  lakes: ['off', 'few', 'many'],
  mountainStyle: ['off', 'on'],
  smoothness: ['normal', 'smooth', 'rough'],
  variety: [0, 1, 2, 3, 4, 5],
  townDensity: ['normal', 'low', 'high'],
  townLayout: ['mixed', 'original', 'better', '2x2', '3x3', 'random'],
  industryDensity: ['normal', 'low', 'high'],
  climate: ['temperate', 'arctic', 'tropic', 'toyland'],
  snowLine: [3, 5, 7],
  heightmapRotation: [...HEIGHTMAP_ROTATIONS],
  // 'random' from the game seed (map.js waterBorderMask); per-side values are allowed by the generator, the
  // dialog offers the four single sides.
  waterBorders: ['none', 'all', 'random', 'north', 'east', 'south', 'west'],
  // U1-U3 coverage presets (climate-scoped in the generator), U4 tree placer; 'classic' = historic rules.
  snowCoverage: ['classic', 'low', 'medium', 'high', 'max'],
  desertCoverage: ['classic', 'low', 'medium', 'high', 'max'],
  treePlacer: ['classic', 'none', 'original', 'improved'],
});

/**
 * Parse the stored mapgen JSON, keeping only known options with a listed value. Invalid JSON, arrays,
 * unknown keys and out-of-range values are dropped.
 * @param {string|null|undefined} raw
 * @returns {Record<string, string|number>}
 */
export function parseNewGameMapgen(raw) {
  if (!raw) return {};
  let o;
  try { o = JSON.parse(raw); } catch { return {}; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
  const out = {};
  for (const k of Object.keys(MAPGEN_PREF_VALUES)) if (MAPGEN_PREF_VALUES[k].includes(o[k])) out[k] = o[k];
  return out;
}

/** @returns {Record<string, string|number>} remembered mapgen choices merged over the defaults */
export function loadNewGameMapgen() {
  try {
    return { ...MAPGEN_DEFAULTS, ...parseNewGameMapgen(typeof localStorage === 'undefined' ? null : localStorage.getItem(NEW_GAME_MAPGEN_KEY)) };
  } catch {
    return { ...MAPGEN_DEFAULTS };
  }
}

/**
 * Remember the New Game mapgen choices. Only non-default values are stored, so a missing key means the
 * defaults; selecting a default again clears the stored choice.
 * @param {Record<string, string|number>} values
 */
export function saveNewGameMapgen(values) {
  try {
    if (typeof localStorage === 'undefined') return;
    const out = {};
    for (const k of Object.keys(MAPGEN_PREF_VALUES)) {
      const v = values ? values[k] : undefined;
      if (MAPGEN_PREF_VALUES[k].includes(v) && v !== MAPGEN_DEFAULTS[k]) out[k] = v;
    }
    if (Object.keys(out).length || localStorage.getItem(NEW_GAME_MAPGEN_KEY) !== null) {
      localStorage.setItem(NEW_GAME_MAPGEN_KEY, JSON.stringify(out));
    }
  } catch {
    // storage unavailable or full: the choices still apply to this game
  }
}

/**
 * Initial values for the New Game dialog's mapgen selects: the remembered mapgen choices, with the
 * remembered town-layout setting (Settings window -> tt.newGameSettings) winning for new games.
 * @param {Record<string, boolean|number|string>} [rememberedSettings]
 * @param {Record<string, string|number>} [storedMapgen]
 * @returns {Record<string, string|number>}
 */
export function newGameMapgenSelection(rememberedSettings = {}, storedMapgen = loadNewGameMapgen()) {
  return { ...storedMapgen, townLayout: rememberedSettings.townLayout ?? storedMapgen.townLayout ?? DEFAULT_SETTINGS.townLayout };
}

/**
 * Merge remembered new-game settings into New Game options. Explicit dialog choices (opts.settings) win.
 * Returns opts unchanged (same object) when nothing is remembered, or for editor games.
 * @template {{scenario?:string, editor?:any, settings?:Record<string, any>}} T
 * @param {T} opts
 * @param {Record<string, boolean|number>} remembered
 * @returns {T}
 */
export function carryOverNewGameSettings(opts, remembered) {
  if (!remembered || !Object.keys(remembered).length) return opts;
  if (!opts || opts.editor) return opts;
  const settings = { ...remembered, ...(opts.settings || {}) };
  return { ...opts, settings };
}

/** Browser key of the remembered play style ('singularity' | 'city' | 'classic' | 'republic' | 'realistic_republic' | 'nation'). */
export const PLAY_STYLE_KEY = 'tt.playStyle';
/** Play styles: 'singularity' = the 10,000-year campaign (Stone Age jungle -> AI Singularity, scenario SINGULARITY_SCENARIO_ID), 'city' turns on the city systems (CITY_MODE_SETTINGS), 'classic' = plain transport game, 'republic' = state economy (REPUBLIC_MODE_SETTINGS), 'realistic_republic' = W&R hardcore state economy (REALISTIC_REPUBLIC_SETTINGS), 'nation' = Nation Builder frontier mode. */
export const PLAY_STYLES = Object.freeze(['singularity', 'city', 'classic', 'republic', 'realistic_republic', 'nation', 'unified']);
/** Scenario that a 'singularity' game starts (js/simulation/scenarios/index.js). */
export const SINGULARITY_SCENARIO_ID = 'human_history_10k';
/** Play style used when none is remembered. */
export const DEFAULT_PLAY_STYLE = 'singularity';

/** @returns {'singularity'|'city'|'classic'|'republic'|'realistic_republic'|'nation'} the remembered play style, or the default */
export function loadPlayStyle() {
  try {
    const v = typeof localStorage === 'undefined' ? null : localStorage.getItem(PLAY_STYLE_KEY);
    return PLAY_STYLES.includes(/** @type {any} */ (v)) ? /** @type {any} */ (v) : DEFAULT_PLAY_STYLE;
  } catch {
    return DEFAULT_PLAY_STYLE;
  }
}

/** Remember the play style for the next New Game and first boot. Unknown values are ignored. */
export function savePlayStyle(style) {
  if (!PLAY_STYLES.includes(style)) return;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PLAY_STYLE_KEY, style);
  } catch {
    // storage unavailable: the choice still applies to this game
  }
}

/**
 * Game settings a play style adds to a random-world new game (a fresh copy; {} for 'classic').
 * @param {string} style
 * @returns {Record<string, boolean|number|string>}
 */
export function playStyleSettings(style) {
  if (style === 'classic') return {};
  if (style === 'nation') return {};
  if (style === 'singularity') return {}; // the scenario supplies its own settings
  if (style === 'realistic_republic') return { ...REALISTIC_REPUBLIC_SETTINGS };
  if (style === 'republic') return { ...REPUBLIC_MODE_SETTINGS };
  if (style === 'unified') return { ...CIV_RTS_MODE_SETTINGS };
  return { ...CITY_MODE_SETTINGS };
}

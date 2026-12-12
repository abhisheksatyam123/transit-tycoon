/**
 * Progression registry lookup: one rule set for "is this buildable thing unlocked?".
 * Data lives in config/unlocks.js (edit the table there). Pure: never mutates `state`.
 *
 * Progression modes (first match wins, same order as the legacy gates):
 *  - 'nation'   : Nation Mode. Tech = entry.nation; no calendar years.
 *  - 'ages'     : Tech-Driven Ages. Tech = entry.ages; no calendar years.
 *  - 'gated'    : techTreeGating only. Calendar year window AND entry.ages tech
 *                 (bridges: year only, as isBridgeTypeUnlocked has always done).
 *  - 'calendar' : Classic. Calendar year window only (vehicles also honour obsoleteYear).
 *
 * Import rule: depends on config/ and simulation/researchState.js + settings.js only.
 * Must NOT import techTree.js / nationProgress.js (those import this module).
 */
import { UNLOCKS, NATION_TRANSPORT_UNLOCKS } from '../config/unlocks.js';
import { NATION_TECH_BY_ID } from '../config/nationEras.js';
import { TECH_BY_ID } from '../config/techTree.js';
import { getSetting } from './settings.js';
import { isNationMode, isNationTechUnlocked, isTechDrivenAges, isTechUnlocked } from './researchState.js';

/** Catalog categories a bare transport key may name (catalog ids need no alias). */
const TRANSPORT_CATEGORIES = ['vehicle', 'airport', 'bridge', 'road'];

/**
 * Transport keys that are not catalog ids -> the `<category>:<id>` entry whose requirement
 * they carry. Only keys that callers or the legacy tables used are listed; no table rows.
 */
export const UNLOCK_ALIASES = Object.freeze({
  road_avenue: 'road:avenue',
  road_boulevard: 'road:boulevard',
  road_highway: 'road:highway',
  paved_road: 'road:street',
  steam_rail: 'rail:0',
  electric_rail: 'rail:1',
  monorail: 'rail:2',
  maglev_rail: 'rail:3',
  airport: 'airport:small',
  airport_basic: 'airport:small',
  airport_major: 'airport:international',
  vertiport: 'airport:vertiport',
  high_speed_rail: 'vehicle:eng_shinkansen',
});

/**
 * Active progression for `state`.
 * @param {object} state game state
 * @returns {'nation'|'ages'|'gated'|'calendar'}
 */
export function progressionOf(state) {
  if (isNationMode(state)) return 'nation';
  if (isTechDrivenAges(state)) return 'ages';
  if (getSetting(state, 'techTreeGating') === true) return 'gated';
  return 'calendar';
}

/**
 * Registry entry for `category` + `id`, or null when the thing has no entry.
 * @param {string} category road | surface | rail | bridge | airport | vehicle | building
 * @param {string|number} id
 * @returns {{nation: string|null, ages: string|null, year: number, obsolete?: number, nationOnly?: boolean}|null}
 */
export function unlockEntry(category, id) {
  const key = category + ':' + String(id);
  return Object.prototype.hasOwnProperty.call(UNLOCKS, key) ? UNLOCKS[key] : null;
}

/**
 * Resolve a transport key (alias string, catalog vehicle id, or vehicle model object) to a
 * registry reference `{ category, id }`, or null when nothing in the registry applies.
 * @param {string|object|null|undefined} modelOrKey
 * @returns {{category: string, id: string}|null}
 */
export function transportRef(modelOrKey) {
  if (!modelOrKey) return null;
  if (typeof modelOrKey === 'object') {
    return typeof modelOrKey.id === 'string' && unlockEntry('vehicle', modelOrKey.id)
      ? { category: 'vehicle', id: modelOrKey.id } : null;
  }
  if (typeof modelOrKey !== 'string') return null;
  if (Object.prototype.hasOwnProperty.call(UNLOCK_ALIASES, modelOrKey)) {
    const target = UNLOCK_ALIASES[modelOrKey];
    const at = target.indexOf(':');
    return { category: target.slice(0, at), id: target.slice(at + 1) };
  }
  for (const category of TRANSPORT_CATEGORIES) {
    if (unlockEntry(category, modelOrKey)) return { category, id: modelOrKey };
  }
  return null;
}

/** Calendar window: introYear/year (and vehicle obsoleteYear unless vehicles never expire). */
function inYearWindow(state, category, entry, neverExpire) {
  const year = state && state.date ? state.date.year : 0;
  if (entry.year && year < entry.year) return false;
  if (category === 'vehicle' && entry.obsolete !== undefined) {
    const keep = neverExpire !== undefined ? !!neverExpire : getSetting(state, 'neverExpireVehicles') === true;
    return keep || !(entry.obsolete <= year);
  }
  return true;
}

/**
 * Tech id that gates `entry` in progression `prog`, or null when no tech applies.
 * `skipBridgeGate`: in 'gated' mode bridges are gated by year only (calendar isUnlocked path).
 */
function techRuleOf(prog, category, entry, skipBridgeGate) {
  if (prog === 'nation') return entry.nation || null;
  if (prog === 'ages') return entry.ages || null;
  if (prog === 'gated') {
    if (skipBridgeGate && category === 'bridge') return null;
    return entry.ages || null;
  }
  return null;
}

/** Tech-rule check (no calendar window) for an entry. */
function researchOk(state, category, entry, companyId, skipBridgeGate) {
  const prog = progressionOf(state);
  if (category === 'vehicle' && entry.nationOnly === true && prog !== 'nation') return false;
  const tech = techRuleOf(prog, category, entry, skipBridgeGate);
  if (!tech) return true;
  if (prog === 'nation') return isNationTechUnlocked(state, tech);
  return isTechUnlocked(state, tech, companyId);
}

/**
 * Whether `category:id` is unlocked for `state` (and `companyId`'s research, when given).
 * Unknown ids return false.
 *
 * @param {object} state game state
 * @param {string} category
 * @param {string|number} id
 * @param {number|null} [companyId]
 * @param {{neverExpire?: boolean}} [opts] vehicles: explicit never-expire flag overrides the setting
 * @returns {boolean}
 */
export function isUnlocked(state, category, id, companyId = undefined, opts = {}) {
  const entry = unlockEntry(category, id);
  if (!entry) return false;
  const prog = progressionOf(state);
  if (category === 'vehicle' && entry.nationOnly === true && prog !== 'nation') return false;
  if (prog === 'calendar') return inYearWindow(state, category, entry, opts.neverExpire);
  if (prog === 'gated' && !inYearWindow(state, category, entry, opts.neverExpire)) return false;
  return researchOk(state, category, entry, companyId, true);
}

/**
 * Tech-only check: is the research requirement of `category:id` met? No calendar window, and
 * no requirement (or no entry) means unlocked. Used by the transport/road/surface/building gates,
 * which never applied calendar years.
 *
 * @param {object} state game state
 * @param {string} category
 * @param {string|number} id
 * @param {number|null} [companyId]
 * @returns {boolean}
 */
export function researchUnlocked(state, category, id, companyId = undefined) {
  const entry = unlockEntry(category, id);
  if (!entry) return true;
  return researchOk(state, category, entry, companyId, false);
}

/**
 * The tech a player must research to unlock `category:id` in the active progression, as `{ id, name }`.
 * Null when nothing is required (free, or the rule is calendar-only).
 *
 * @param {object} state game state
 * @param {string} category
 * @param {string|number} id
 * @returns {{id: string, name: string}|null}
 */
export function requirementOf(state, category, id) {
  const entry = unlockEntry(category, id);
  if (!entry) return null;
  const prog = progressionOf(state);
  const tech = techRuleOf(prog, category, entry, false);
  if (!tech) return null;
  const def = prog === 'nation' ? NATION_TECH_BY_ID[tech] : TECH_BY_ID[tech];
  return { id: tech, name: def ? def.name : tech };
}

/**
 * Check whether a Nation Mode transport infrastructure key (from `NATION_TRANSPORT_UNLOCKS`)
 * is unlocked. Always returns `true` outside Nation Mode or for unknown keys.
 *
 * @param {object} state game state
 * @param {string} transportKey
 * @returns {boolean}
 */
export function nationTransportUnlocked(state, transportKey) {
  if (!isNationMode(state)) return true;
  if (!transportKey || typeof transportKey !== 'string') return true;
  if (!Object.prototype.hasOwnProperty.call(NATION_TRANSPORT_UNLOCKS, transportKey)) return true;
  const target = NATION_TRANSPORT_UNLOCKS[transportKey];
  if (typeof target === 'string') {
    const at = target.indexOf(':');
    return researchUnlocked(state, target.slice(0, at), target.slice(at + 1));
  }
  const tech = target && target.nation ? target.nation : null;
  return tech ? isNationTechUnlocked(state, tech) : true;
}


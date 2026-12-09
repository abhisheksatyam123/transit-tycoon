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
 */
import { UNLOCKS } from '../config/unlocks.js';
import { NATION_TECH_BY_ID } from '../config/nationEras.js';
import { TECH_BY_ID } from '../config/techTree.js';
import { getSetting } from './settings.js';
import { isNationMode, isNationTechUnlocked } from './nationProgress.js';
import { isTechDrivenAges, isTechUnlocked } from './techTree.js';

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

/** Calendar window: introYear/year (and vehicle obsoleteYear unless vehicles never expire). */
function inYearWindow(state, category, entry) {
  const year = state && state.date ? state.date.year : 0;
  if (entry.year && year < entry.year) return false;
  if (category === 'vehicle' && entry.obsolete !== undefined) {
    if (getSetting(state, 'neverExpireVehicles') === true) return true;
    return !(entry.obsolete <= year);
  }
  return true;
}

/** Tech id that gates `entry` in progression `prog`, or null when no tech applies. */
function techRuleOf(prog, category, entry) {
  if (prog === 'nation') return entry.nation || null;
  if (prog === 'ages') return entry.ages || null;
  if (prog === 'gated') {
    // Special case (legacy behaviour): techTreeGating never gated bridges, only the calendar year.
    if (category === 'bridge') return null;
    return entry.ages || null;
  }
  return null;
}

/**
 * Whether `category:id` is unlocked for `state` (and `companyId`'s research, when given).
 * Unknown ids return false.
 *
 * @param {object} state game state
 * @param {string} category
 * @param {string|number} id
 * @param {number|null} [companyId]
 * @returns {boolean}
 */
export function isUnlocked(state, category, id, companyId = undefined) {
  const entry = unlockEntry(category, id);
  if (!entry) return false;
  const prog = progressionOf(state);
  if (category === 'vehicle' && entry.nationOnly === true && prog !== 'nation') return false;
  if (prog === 'calendar') return inYearWindow(state, category, entry);
  if (prog === 'gated' && !inYearWindow(state, category, entry)) return false;
  const tech = techRuleOf(prog, category, entry);
  if (!tech) return true;
  if (prog === 'nation') return isNationTechUnlocked(state, tech);
  return isTechUnlocked(state, tech, companyId);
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
  const tech = techRuleOf(prog, category, entry);
  if (!tech) return null;
  const def = prog === 'nation' ? NATION_TECH_BY_ID[tech] : TECH_BY_ID[tech];
  return { id: tech, name: def ? def.name : tech };
}

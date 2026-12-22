/**
 * Progression registry lookup: one rule set for "is this buildable thing unlocked?".
 * Data lives in config/progression/unlocks.js (edit the table there). Pure: never mutates `state`.
 *
 * Progression modes (first match wins, same order as the legacy gates):
 *  - 'campaign': 10,000-year campaign (`state.history10k.enabled`). The entry's `era` (0..5, see
 *                config/progression/history10k.js) and optional `tech` (config/progression/history10kTechs.js) gate it; calendar
 *                years and obsolete years are ignored (D3, D10: never take an option away).
 *  - 'ages'     : Tech-Driven Ages. Tech = entry.ages; no calendar years.
 *  - 'gated'    : techTreeGating only. Calendar year window AND entry.ages tech
 *                 (bridges: year only, as isBridgeTypeUnlocked has always done).
 *  - 'calendar' : Classic. Calendar year window only (vehicles also honour obsoleteYear).
 *
 * Import rule: depends on config/ and simulation/progression/researchState.js + simulation/core/settings.js only.
 * Must NOT import techTree.js (that imports this module).
 */
import { UNLOCKS } from '../../config/progression/unlocks.js';
import { TECH_BY_ID } from '../../config/progression/techTree.js';
import { HISTORY_10K_ERAS } from '../../config/progression/history10k.js';
import { HISTORY_10K_TECHS } from '../../config/progression/history10kTechs.js';
import { currentHistory10kEra } from '../../config/transport/historicalVehicles.js';
import { getSetting } from '../core/settings.js';
import { campaignMatch } from './campaignMatch.js';
import { isTechDrivenAges, isTechUnlocked } from './researchState.js';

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

const TECH_BY_ID_10K = Object.freeze(Object.fromEntries(HISTORY_10K_TECHS.map((t) => [t.id, t])));

/**
 * Active progression for `state`.
 * @param {object} state game state
 * @returns {'campaign'|'ages'|'gated'|'calendar'}
 */
export function progressionOf(state) {
  if (campaignMatch(state)) return 'campaign';
  if (isTechDrivenAges(state)) return 'ages';
  if (getSetting(state, 'techTreeGating') === true) return 'gated';
  return 'calendar';
}

/**
 * Campaign-only vehicles (config `nationOnly: true` on animal carts): purchasable only in the
 * 10,000-year campaign, matching `modelAvailable` in simulation/transport/vehicles/vehicles.js. The flag's historical name
 * predates the unified campaign, which is now its only surviving user.
 */
function campaignOnlyVehicleBlocked(state, entry) {
  return entry.nationOnly === true && !(state && state.history10k && state.history10k.enabled);
}

/**
 * Registry entry for `category` + `id`, or null when the thing has no entry.
 * @param {string} category road | surface | rail | bridge | airport | vehicle | building | transport additions
 * @param {string|number} id
 * @returns {{ages: string|null, year: number, era?: number, tech?: string, classicLocked?: boolean, obsolete?: number, nationOnly?: boolean}|null}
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

/**
 * Campaign era index (0..5, HISTORY_10K_ERAS) for `state`, or -1 when not in the campaign.
 * @param {object} state
 * @returns {number}
 */
export function campaignEraIndex(state) {
  if (!campaignMatch(state)) return -1;
  const era = currentHistory10kEra(state);
  return era ? era.index : 0;
}

/** True when the optional campaign technology of `entry` is researched. */
function campaignTechOk(state, entry) {
  if (!entry.tech) return true;
  const list = state && state.history10k && state.history10k.unlockedTechs;
  return Array.isArray(list) && list.includes(entry.tech);
}

/** Campaign era object ({index, id, name, startYear, endYear}) for index `era`. */
export function campaignEraInfo(era) {
  return HISTORY_10K_ERAS[era] || null;
}

/** Human year for a campaign era start: -3000 -> "3000 BCE", 1760 -> "1760 CE". */
export function formatCampaignEraYear(year) {
  const y = Math.round(Number(year) || 0);
  if (y < 0) return Math.abs(y) + ' BCE';
  if (y === 0) return '1 CE';
  return y + ' CE';
}

/**
 * Campaign-only requirement still missing for `entry` in `state`, or null when met.
 * @returns {{ kind: 'era', era: number, name: string, startYear: number } | { kind: 'tech', id: string, name: string } | { kind: 'campaignOnly' } | null}
 */
function campaignMissing(state, entry) {
  const cur = campaignEraIndex(state);
  if (typeof entry.era === 'number' && cur >= 0 && cur < entry.era) {
    const info = HISTORY_10K_ERAS[entry.era];
    return { kind: 'era', era: entry.era, name: info ? info.name : 'era ' + entry.era, startYear: info ? info.startYear : 0 };
  }
  if (entry.tech && !campaignTechOk(state, entry)) {
    const t = TECH_BY_ID_10K[entry.tech];
    return { kind: 'tech', id: entry.tech, name: t ? t.name : entry.tech };
  }
  return null;
}

/**
 * Why `category:id` is locked for `state` right now (campaign era/tech or the campaign-only flag),
 * as data; null when nothing is missing. For Classic / Ages / gated progression returns null:
 * use isUnlocked()/unlockRefusal() for those.
 * @returns {object|null}
 */
export function campaignUnlockRequirement(state, category, id) {
  if (progressionOf(state) !== 'campaign') return null;
  const entry = unlockEntry(category, id);
  if (!entry) return null;
  return campaignMissing(state, entry);
}

/** Text for a campaign requirement. */
function campaignMissingText(req) {
  if (!req) return null;
  if (req.kind === 'era') return 'Locked until the ' + req.name + ' era (from ' + formatCampaignEraYear(req.startYear) + ')';
  if (req.kind === 'tech') return 'Requires campaign technology: ' + req.name;
  if (req.kind === 'campaignOnly') return 'Only available in the 10,000-year campaign';
  return 'Locked';
}

/** Calendar window: introYear/year (and vehicle obsoleteYear unless vehicles never expire). */
function inYearWindow(state, category, entry, neverExpire) {
  if (entry.classicLocked === true) return false;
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
  if (category === 'vehicle' && campaignOnlyVehicleBlocked(state, entry)) return false;
  if (prog === 'campaign') return campaignMissing(state, entry) === null;
  const tech = techRuleOf(prog, category, entry, skipBridgeGate);
  if (!tech) return true;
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
  if (category === 'vehicle' && campaignOnlyVehicleBlocked(state, entry)) return false;
  if (prog === 'campaign') return campaignMissing(state, entry) === null;
  if (prog === 'calendar') return inYearWindow(state, category, entry, opts.neverExpire);
  if (prog === 'gated' && !inYearWindow(state, category, entry, opts.neverExpire)) return false;
  return researchOk(state, category, entry, companyId, true);
}

/**
 * Tech-only check: is the research requirement of `category:id` met? No calendar window, and
 * no requirement (or no entry) means unlocked. Used by the transport/road/surface/building gates,
 * which never applied calendar years. In the campaign it applies the campaign era/tech rule.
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
 * Text explaining why `category:id` is locked for `state` right now, or null when it is unlocked
 * (or unknown). Campaign: names the era or campaign technology. Ages/gated: the tech name.
 * Classic: the calendar year for transport entries that have one.
 *
 * @param {object} state game state
 * @param {string} category
 * @param {string|number} id
 * @param {number|null} [companyId]
 * @returns {string|null}
 */
export function unlockRefusal(state, category, id, companyId = undefined) {
  const entry = unlockEntry(category, id);
  if (!entry) return null;
  const prog = progressionOf(state);
  if (prog === 'campaign') {
    return campaignMissingText(campaignMissing(state, entry));
  }
  if (category === 'vehicle' && campaignOnlyVehicleBlocked(state, entry)) {
    return 'Only available in the 10,000-year campaign';
  }
  if (prog === 'calendar') return null; // Classic callers keep their own year messages
  if (researchOk(state, category, entry, companyId, true)) return null;
  if (prog === 'gated' && !inYearWindow(state, category, entry, undefined)) return null;
  const tech = entry.ages ? TECH_BY_ID[entry.ages] : null;
  return 'Requires research: ' + (tech ? tech.name : String(id));
}

/**
 * The tech a player must research to unlock `category:id` in the active progression, as `{ id, name }`.
 * In the campaign: the era as `{ id: 'era:<n>', name, era }` when an era is still missing.
 * Null when nothing is required (free, or the rule is calendar-only).
 *
 * @param {object} state game state
 * @param {string} category
 * @param {string|number} id
 * @returns {{id: string, name: string, era?: number}|null}
 */
export function requirementOf(state, category, id) {
  const entry = unlockEntry(category, id);
  if (!entry) return null;
  const prog = progressionOf(state);
  if (prog === 'campaign') {
    const missing = campaignMissing(state, entry);
    if (!missing) return null;
    if (missing.kind === 'era') return { id: 'era:' + missing.era, name: missing.name, era: missing.era };
    if (missing.kind === 'tech') return { id: missing.id, name: missing.name };
    return null;
  }
  const tech = techRuleOf(prog, category, entry, false);
  if (!tech) return null;
  const def = TECH_BY_ID[tech];
  return { id: tech, name: def ? def.name : tech };
}

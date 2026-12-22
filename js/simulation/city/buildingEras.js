/**
 * Building eras (gap #31b): residential house types are period-appropriate. Years come from
 * OpenTTD src/table/town_land.h (_original_house_specs, MS(min_year, max_year, ...)); the ids are the
 * OpenTTD house ids that have stage-3 OpenGFX sprites (js/renderer/pack/tables/ottd_tables.js). GPL-2.0 data.
 * Only used when the `buildingEras` setting is on; default games never read this table.
 */
import { getSetting } from '../core/settings.js';
import { isTechDrivenAges } from '../progression/researchState.js';
import { getCurrentTechAge } from './cityStateHelpers.js';

/** OpenTTD MAX_YEAR stand-in: "no maximum". */
const NO_MAX = 9999;

/**
 * @typedef {{id:number, min:number, max:number, levels:number[], name:string}} EraHouse
 * min/max = OpenTTD min_year/max_year (0 = from the start, NO_MAX = still built).
 * levels = town house levels (1 small .. 4 tall) the type may fill.
 */
export const ERA_HOUSES = [
  { id: 25, min: 0, max: 1952, levels: [1], name: 'Cottages' },
  { id: 6, min: 0, max: NO_MAX, levels: [1, 2], name: 'Town houses' },
  { id: 26, min: 1931, max: NO_MAX, levels: [1, 2], name: 'Houses' },
  { id: 27, min: 1935, max: NO_MAX, levels: [2, 3], name: 'Flats' },
  { id: 14, min: 1930, max: 1960, levels: [2], name: 'Shops and offices 1' },
  { id: 15, min: 1930, max: 1960, levels: [2], name: 'Shops and offices 1' },
  { id: 16, min: 1930, max: 1960, levels: [2], name: 'Shops and offices 1' },
  { id: 29, min: 0, max: 1955, levels: [2, 3], name: 'Shops and offices 2' },
  { id: 13, min: 1951, max: NO_MAX, levels: [2, 3], name: 'Office block 2' },
  { id: 1, min: 1957, max: NO_MAX, levels: [3, 4], name: 'Office block 1' },
  { id: 28, min: 1963, max: NO_MAX, levels: [3, 4], name: 'Tall office block 2' },
  { id: 0, min: 1963, max: NO_MAX, levels: [4], name: 'Tall office block 1' },
  { id: 2, min: 1968, max: NO_MAX, levels: [2, 3], name: 'Small block of flats' },
  { id: 30, min: 1973, max: NO_MAX, levels: [3, 4], name: 'Shops and offices 3' },
  { id: 4, min: 1975, max: NO_MAX, levels: [4], name: 'Large office block' },
  { id: 19, min: 1985, max: NO_MAX, levels: [3, 4], name: 'Office block 3' },
  { id: 101, min: 2035, max: NO_MAX, levels: [3, 4, 5], name: 'Smart Eco-Tower', ageTier: 5 },
  { id: 102, min: 2035, max: NO_MAX, levels: [4, 5], name: 'AI Arcology Block', ageTier: 5 },
];

/** True if OpenTTD allows building house type `h` in `year`. */
export function houseAllowedInYear(h, year) {
  return year >= h.min && year <= h.max;
}

/** Map a house's `min` year bucket to a tech-driven age index (0..5). */
export function minAgeForHouse(h) {
  if (h && typeof h.ageTier === 'number') return h.ageTier;
  const m = h && typeof h.min === 'number' ? h.min : 0;
  if (m < 1930) return 0;
  if (m < 1955) return 1;
  if (m < 1968) return 2;
  if (m < 1980) return 3;
  if (m < 2030) return 4;
  return 5;
}

/** Map a house's `max` year to a tech-driven age index ceiling (0..5, or Infinity when NO_MAX). */
export function maxAgeForHouse(h) {
  if (!h || typeof h.max !== 'number' || h.max >= NO_MAX) return Infinity;
  if (h.max < 1955) return 1;
  if (h.max < 1968) return 2;
  if (h.max < 1980) return 3;
  if (h.max < 2030) return 4;
  return 5;
}

/**
 * True if building house type `h` is allowed for `state`.
 * When `techDrivenAges` is enabled, maps house `min`/`max` year buckets to `getCurrentTechAge(state).index`;
 * otherwise delegates to `houseAllowedInYear(h, state.date.year)`.
 */
export function houseAllowedForState(state, h) {
  if (!h) return false;
  if (isTechDrivenAges(state)) {
    const ageIdx = getCurrentTechAge(state).index;
    return ageIdx >= minAgeForHouse(h) && ageIdx <= maxAgeForHouse(h);
  }
  const year = state && state.date ? state.date.year : 0;
  return houseAllowedInYear(h, year);
}

/** Era house by id, or undefined. */
export function eraHouse(id) {
  return ERA_HOUSES.find((h) => h.id === id);
}

/** Is the `buildingEras` setting on for this state? */
export function erasEnabled(state) {
  return getSetting(state, 'buildingEras') === true;
}

/**
 * Candidate house types for a level in `year`. Looks at the level first, then the neighbouring
 * levels (nearest first) so a tall-town tile in 1950 still gets the best period type.
 * @returns {EraHouse[]}
 */
export function eraCandidates(level, year) {
  const maxLv = year >= 2035 ? 5 : 4;
  const want = Math.max(1, Math.min(maxLv, level | 0 || 1));
  const offsets = maxLv === 5 ? [0, -1, 1, -2, 2, -3, 3, -4, 4] : [0, -1, 1, -2, 2, -3, 3];
  for (const d of offsets) {
    const lv = want + d;
    if (lv < 1 || lv > maxLv) continue;
    const c = ERA_HOUSES.filter((h) => h.levels.includes(lv) && houseAllowedInYear(h, year));
    if (c.length) return c;
  }
  return [];
}

/**
 * Pick a period-appropriate house id for a level and year. Uses the rng only when there is a
 * candidate, so the sequence is fixed for a given state.
 * @param {{int:(a:number,b:number)=>number}} rng
 * @returns {number|null} OpenTTD house id
 */
export function pickEraHouse(rng, level, year) {
  const c = eraCandidates(level, year);
  if (!c.length) return null;
  return c[rng.int(0, c.length - 1)].id;
}

/**
 * Candidate house types for a level given `state`.
 * When `techDrivenAges` is enabled, filters by `houseAllowedForState(state, h)` (Tech Age);
 * otherwise falls back directly to `eraCandidates(level, state.date.year)` for Classic parity.
 * @returns {EraHouse[]}
 */
export function eraCandidatesForState(state, level) {
  if (!isTechDrivenAges(state)) {
    const year = state && state.date ? state.date.year : 0;
    return eraCandidates(level, year);
  }
  const maxLv = getCurrentTechAge(state).index >= 5 ? 5 : 4;
  const want = Math.max(1, Math.min(maxLv, level | 0 || 1));
  const offsets = maxLv === 5 ? [0, -1, 1, -2, 2, -3, 3, -4, 4] : [0, -1, 1, -2, 2, -3, 3];
  for (const d of offsets) {
    const lv = want + d;
    if (lv < 1 || lv > maxLv) continue;
    const c = ERA_HOUSES.filter((h) => h.levels.includes(lv) && houseAllowedForState(state, h));
    if (c.length) return c;
  }
  return [];
}

/**
 * Pick an era-appropriate house id for `state` and `level`.
 * Falls back cleanly to `pickEraHouse(rng, level, state.date.year)` when `techDrivenAges` is off.
 * @param {object} state
 * @param {{int:(a:number,b:number)=>number}} rng
 * @param {number} level
 * @returns {number|null} OpenTTD house id
 */
export function pickEraHouseForState(state, rng, level) {
  if (!isTechDrivenAges(state)) {
    const year = state && state.date ? state.date.year : 0;
    return pickEraHouse(rng, level, year);
  }
  const c = eraCandidatesForState(state, level);
  if (!c.length) return null;
  return c[rng.int(0, c.length - 1)].id;
}

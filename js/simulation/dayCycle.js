/**
 * Pure day/night cycle helpers for Civ+RTS simulation mode.
 *
 * One full 24-hour cycle defaults to 480 ticks so players can observe morning
 * commutes, daytime gathering/building, and nighttime sleep.
 */

export const DAY_CYCLE_DEFAULT_TICKS = 480;

const START_HOUR = 7.0;

/**
 * Normalize an arbitrary hour value into the half-open interval [0, 24).
 * @param {number} hour
 * @returns {number}
 */
function normalizeHour(hour) {
  const n = Number(hour);
  if (!Number.isFinite(n)) return START_HOUR;
  const wrapped = ((n % 24) + 24) % 24;
  return wrapped >= 24 ? 0 : wrapped;
}

/**
 * Return the configured number of simulation ticks per 24-hour day cycle.
 * @param {object} state
 * @returns {number}
 */
export function getDayCycleTicks(state) {
  const configured = Number(state?.settings?.dayCycleTicks);
  return Number.isFinite(configured) && configured > 0
    ? configured
    : DAY_CYCLE_DEFAULT_TICKS;
}

/**
 * Return the current in-game hour in [0, 24), starting at 7.0 (07:00) at tick 0.
 * @param {object} state
 * @returns {number}
 */
export function getDayHour(state) {
  const ticksPerDay = getDayCycleTicks(state);
  const tick = Number.isFinite(state?.tick) ? state.tick : 0;
  const cycleTick = ((tick % ticksPerDay) + ticksPerDay) % ticksPerDay;
  return normalizeHour(START_HOUR + (cycleTick / ticksPerDay) * 24);
}

/**
 * Return the current day phase: 'dawn', 'day', 'dusk', or 'night'.
 * @param {object} state
 * @returns {'dawn'|'day'|'dusk'|'night'}
 */
export function getDayPhase(state) {
  const hour = getDayHour(state);
  if (hour >= 5.0 && hour < 7.5) return 'dawn';
  if (hour >= 7.5 && hour < 18.0) return 'day';
  if (hour >= 18.0 && hour < 20.5) return 'dusk';
  return 'night';
}

/**
 * Return true when the given hour (0..24, wrapped if out of range) is night.
 * @param {number} hour
 * @returns {boolean}
 */
export function isNightHour(hour) {
  const h = normalizeHour(hour);
  return h >= 21.0 || h < 5.5;
}

/**
 * Format an hour float (0..24) as a zero-padded "HH:MM" clock string.
 * @param {number} hour
 * @returns {string}
 */
export function formatClockTime(hour) {
  const h = normalizeHour(hour);
  const totalMinutes = Math.floor(h * 60 + 1e-6) % (24 * 60);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

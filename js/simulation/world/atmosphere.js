/**
 * Day/Night Cycle, Rush-Hour Rhythm & Dynamic Weather Engine.
 * Pure deterministic simulation module: no DOM, no Math.random, no imports from js/ui/ or js/renderer/.
 */

/** Number of simulation ticks per full 24-hour day/night cycle. */
export const DAY_NIGHT_CYCLE_TICKS = 480;

/** Supported weather kinds. */
export const WEATHER_TYPES = ['clear', 'cloudy', 'rain', 'snow', 'fog'];

/** Ticks per weather period (960 = 10 game days) before weather rolls deterministically to the next period. */
export const WEATHER_PERIOD_TICKS = 960;

/** Fraction of a weather period spent fading in (and, mirrored, fading out) at each end. */
export const WEATHER_FADE_FRACTION = 0.08;

/** Speed multipliers by weather kind. */
const WEATHER_SPEED_MULTIPLIERS = {
  clear: 1.0,
  cloudy: 1.0,
  rain: 0.88,
  snow: 0.82,
  fog: 0.92,
};

/** Smooth Hermite interpolation clamped to [0, 1]. */
function smoothstep(t) {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/** Deterministic 32-bit integer hash (no Math.random). */
function hash32(a, b) {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b) ^ 0x27d4eb2d) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Unwrap either a Game wrapper (`{ state }`) or raw state object. */
function unwrapState(state) {
  if (!state) return {};
  return state.state && typeof state.state === 'object' ? state.state : state;
}

/**
 * Compute deterministic time-of-day, ambient darkness, and rush-hour rhythm from `state.tick`.
 * Starts at 8:00 AM (`hour === 8`) when `tick === 0` so new games always begin in bright morning.
 *
 * @param {any} state Game state (or `{ state }` wrapper)
 * @returns {{
 *   hour: number,
 *   phase: 'dawn'|'day'|'dusk'|'night',
 *   darkness: number,
 *   isRushHour: boolean,
 *   rushMultiplier: number
 * }}
 */
export function getTimeOfDay(state) {
  const s = unwrapState(state);
  const rawTick = Number.isFinite(Number(s.tick)) ? Number(s.tick) : 0;
  const cycleTick = ((rawTick % DAY_NIGHT_CYCLE_TICKS) + DAY_NIGHT_CYCLE_TICKS) % DAY_NIGHT_CYCLE_TICKS;
  const hour = ((cycleTick / (DAY_NIGHT_CYCLE_TICKS / 24)) + 8) % 24;

  let phase;
  if (hour >= 5 && hour < 7.5) {
    phase = 'dawn';
  } else if (hour >= 7.5 && hour < 17.5) {
    phase = 'day';
  } else if (hour >= 17.5 && hour < 20) {
    phase = 'dusk';
  } else {
    phase = 'night';
  }

  // Smooth, continuous 24h darkness curve:
  // 0.0 during day (7.5..17.5), ~0.25..0.5 during mid-dawn/mid-dusk, 0.85 at midnight (0 / 24).
  let darkness;
  if (hour >= 7.5 && hour <= 17.5) {
    darkness = 0;
  } else if (hour >= 5 && hour < 7.5) {
    darkness = 0.65 * (1 - smoothstep((hour - 5) / 2.5));
  } else if (hour > 17.5 && hour <= 20) {
    darkness = 0.65 * smoothstep((hour - 17.5) / 2.5);
  } else if (hour > 20) {
    darkness = 0.65 + 0.20 * smoothstep((hour - 20) / 4);
  } else {
    // 0 <= hour < 5
    darkness = 0.85 - 0.20 * smoothstep(hour / 5);
  }

  const isRushHour = (hour >= 7 && hour < 9.5) || (hour >= 17 && hour < 19.5);
  const isDeepNight = hour >= 23 || hour < 5;
  const rushMultiplier = isRushHour ? 1.45 : isDeepNight ? 0.55 : 1.0;

  return {
    hour,
    phase,
    darkness,
    isRushHour,
    rushMultiplier,
  };
}

/**
 * Determine whether snow is permitted for the given state (arctic climate or winter months 12, 1, 2).
 * Handles both explicit 1-indexed `state.month` (1..12) and `state.date.month` (0..11 from simulation/core/date.js, or 12).
 * @param {any} s
 * @returns {boolean}
 */
function isSnowAllowed(s) {
  const climate = s.climate || (s.mapgen && s.mapgen.climate) || '';
  if (climate === 'tropic' || climate === 'toyland') {
    return false;
  }
  if (climate === 'arctic') {
    return true;
  }
  if (s.month !== undefined && s.month !== null) {
    const m = Math.floor(Number(s.month));
    return m === 12 || m === 1 || m === 2;
  }
  if (s.date && s.date.month !== undefined && s.date.month !== null) {
    const dm = Math.floor(Number(s.date.month));
    // simulation/core/date.js uses 0-indexed months (0=Jan, 1=Feb, 11=Dec); also accept 12 if passed 1-indexed.
    const m1 = dm === 12 ? 12 : dm + 1;
    return m1 === 12 || m1 === 1 || m1 === 2;
  }
  return false;
}

/**
 * Smooth weather fade factor for a tick: 0 at the start and end of each weather period, 1 across the
 * middle, ramping with smoothstep over the first and last `WEATHER_FADE_FRACTION` of the period.
 * Continuous across period boundaries (both sides are 0), so kind changes are never visible as snaps.
 *
 * @param {number} tick
 * @returns {number} Fade in [0, 1]
 */
export function getWeatherFade(tick) {
  const t = Number.isFinite(Number(tick)) ? Number(tick) : 0;
  const phase = ((t % WEATHER_PERIOD_TICKS) + WEATHER_PERIOD_TICKS) % WEATHER_PERIOD_TICKS;
  const u = phase / WEATHER_PERIOD_TICKS;
  const ramp = WEATHER_FADE_FRACTION;
  return Math.min(smoothstep(u / ramp), smoothstep((1 - u) / ramp));
}

/**
 * Compute deterministic weather state from `(state.seed || 1)` and `Math.floor((state.tick || 0) / WEATHER_PERIOD_TICKS)`.
 * `'snow'` is allowed in arctic climate or winter months (12, 1, 2); otherwise `'clear'`, `'cloudy'`, `'rain'`, `'fog'`.
 * `fade` (0..1) is the smooth in/out blend for the current tick; renderers should scale overlay strength by it.
 *
 * @param {any} state Game state (or `{ state }` wrapper)
 * @returns {{
 *   kind: 'clear'|'cloudy'|'rain'|'snow'|'fog',
 *   intensity: number,
 *   speedMultiplier: number,
 *   fade: number
 * }}
 */
export function getWeatherState(state) {
  const s = unwrapState(state);
  if (s.activeCityEvent && s.activeCityEvent.id === 'heavy_blizzard') {
    return {
      kind: 'snow',
      intensity: 0.95,
      speedMultiplier: WEATHER_SPEED_MULTIPLIERS.snow,
      fade: 1,
      blizzard: true,
    };
  }
  const seed = Number.isFinite(Number(s.seed)) && Number(s.seed) !== 0 ? Math.floor(Number(s.seed)) : 1;
  const tick = Number.isFinite(Number(s.tick)) ? Number(s.tick) : 0;
  const period = Math.floor(tick / WEATHER_PERIOD_TICKS);

  const uKind = hash32(seed, period) / 4294967296;
  const uIntensity = hash32(seed ^ 0x517cc1b7, period + 17) / 4294967296;
  const allowSnow = isSnowAllowed(s);

  let kind;
  if (allowSnow) {
    if (uKind < 0.36) kind = 'clear';
    else if (uKind < 0.58) kind = 'cloudy';
    else if (uKind < 0.74) kind = 'rain';
    else if (uKind < 0.90) kind = 'snow';
    else kind = 'fog';
  } else {
    if (uKind < 0.44) kind = 'clear';
    else if (uKind < 0.68) kind = 'cloudy';
    else if (uKind < 0.88) kind = 'rain';
    else kind = 'fog';
  }

  let intensity;
  if (kind === 'clear') {
    intensity = 0;
  } else if (kind === 'cloudy') {
    intensity = 0.25 + uIntensity * 0.45;
  } else {
    intensity = 0.35 + uIntensity * 0.65;
  }

  return {
    kind,
    intensity,
    speedMultiplier: WEATHER_SPEED_MULTIPLIERS[kind],
    fade: getWeatherFade(tick),
  };
}

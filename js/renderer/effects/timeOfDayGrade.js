/**
 * Marco Bucci / Aladdin-Inspired Time-of-Day Color Grading Engine.
 *
 * Artistic & color-theory foundations:
 *  1. Color Harmony via Neutrals — every time of day rests on a low-chroma
 *     neutral foundation so selective pops of color (brass, vermilion,
 *     furnaces, lanterns, signals) stand out cleanly without chaotic saturation.
 *  2. Light Source & Temperature Split — opposing warm key light vs. cool
 *     ambient/cast shadow temperatures separate lit faces from shadows across
 *     the 24-hour cycle.
 *  3. Contextual Color — muted warm cream-ochre tones read as luminous white
 *     and gold against a deep Prussian-indigo night base, avoiding harsh pure
 *     #ffffff or crushed #000000.
 *  4. Managing High Saturation — high-chroma warm accents are reserved for
 *     localized key light sources (campfires, furnaces, flares, windows,
 *     drafting lamps) as `emissiveStrength` rises toward dusk and night.
 *
 * Design guarantees:
 *  - 100% pure deterministic math (ZERO DOM, ZERO Math.random, ZERO external imports).
 */

import { getDayHour } from '../../simulation/world/dayCycle.js';

const HOURS_PER_DAY = 24;
const DEFAULT_TICKS_PER_DAY = 240;
const TWO_PI = Math.PI * 2;

/**
 * Ordered 24-hour color-grading keyframes across `hour: 0..24`.
 * Each entry defines cool shadow/ambient tones, warm key-light tones,
 * low-chroma neutral foundation, contextual white, emissive strength,
 * vignette alpha, and directional key-light angle in radians.
 */
export const TIME_OF_DAY_KEYFRAMES = Object.freeze([
  Object.freeze({
    id: 'deep_night',
    hour: 0,
    label: 'Deep Night',
    ambientRgb: Object.freeze([16, 28, 56]),
    ambientAlpha: 0.56,
    keyLightRgb: Object.freeze([232, 186, 112]),
    keyAlpha: 0.04,
    shadowRgb: Object.freeze([10, 20, 42]),
    neutralWashRgb: Object.freeze([24, 38, 66]),
    neutralWashAlpha: 0.04,
    contextualWhite: Object.freeze([224, 198, 146]),
    emissiveStrength: 1.0,
    vignetteAlpha: 0.34,
    keyAngleRad: -2.4,
  }),
  Object.freeze({
    id: 'dawn',
    hour: 5.5,
    label: 'Dawn',
    ambientRgb: Object.freeze([62, 86, 122]),
    ambientAlpha: 0.16,
    keyLightRgb: Object.freeze([255, 204, 118]),
    keyAlpha: 0.24,
    shadowRgb: Object.freeze([38, 56, 86]),
    neutralWashRgb: Object.freeze([244, 214, 162]),
    neutralWashAlpha: 0.05,
    contextualWhite: Object.freeze([252, 234, 198]),
    emissiveStrength: 0.45,
    vignetteAlpha: 0.14,
    keyAngleRad: -0.45,
  }),
  Object.freeze({
    id: 'morning',
    hour: 9.0,
    label: 'Morning',
    ambientRgb: Object.freeze([78, 108, 148]),
    ambientAlpha: 0.06,
    keyLightRgb: Object.freeze([254, 232, 174]),
    keyAlpha: 0.22,
    shadowRgb: Object.freeze([54, 76, 106]),
    neutralWashRgb: Object.freeze([236, 228, 208]),
    neutralWashAlpha: 0.03,
    contextualWhite: Object.freeze([250, 244, 230]),
    emissiveStrength: 0.05,
    vignetteAlpha: 0.09,
    keyAngleRad: 0.55,
  }),
  Object.freeze({
    id: 'midday',
    hour: 13.0,
    label: 'Midday',
    ambientRgb: Object.freeze([104, 130, 166]),
    ambientAlpha: 0.03,
    keyLightRgb: Object.freeze([254, 242, 206]),
    keyAlpha: 0.16,
    shadowRgb: Object.freeze([66, 84, 110]),
    neutralWashRgb: Object.freeze([224, 222, 216]),
    neutralWashAlpha: 0.01,
    contextualWhite: Object.freeze([252, 249, 242]),
    emissiveStrength: 0.0,
    vignetteAlpha: 0.08,
    keyAngleRad: 1.35,
  }),
  Object.freeze({
    id: 'golden_hour',
    hour: 17.5,
    label: 'Golden Hour',
    ambientRgb: Object.freeze([52, 74, 112]),
    ambientAlpha: 0.16,
    keyLightRgb: Object.freeze([255, 184, 72]),
    keyAlpha: 0.28,
    shadowRgb: Object.freeze([32, 48, 78]),
    neutralWashRgb: Object.freeze([242, 190, 104]),
    neutralWashAlpha: 0.06,
    contextualWhite: Object.freeze([252, 228, 178]),
    emissiveStrength: 0.52,
    vignetteAlpha: 0.16,
    keyAngleRad: 2.55,
  }),
  Object.freeze({
    id: 'blue_hour',
    hour: 20.0,
    label: 'Blue Hour',
    ambientRgb: Object.freeze([24, 42, 82]),
    ambientAlpha: 0.38,
    keyLightRgb: Object.freeze([244, 176, 84]),
    keyAlpha: 0.10,
    shadowRgb: Object.freeze([16, 28, 58]),
    neutralWashRgb: Object.freeze([36, 56, 92]),
    neutralWashAlpha: 0.05,
    contextualWhite: Object.freeze([232, 206, 158]),
    emissiveStrength: 0.85,
    vignetteAlpha: 0.24,
    keyAngleRad: 2.95,
  }),
]);

/** Named time-of-day preset hours (`auto: null` delegates to simulation tick). */
export const TIME_OF_DAY_PRESETS = Object.freeze({
  auto: null,
  dawn: 5.5,
  morning: 9.0,
  midday: 13.0,
  golden_hour: 17.5,
  blue_hour: 20.0,
  deep_night: 0.5,
});

/**
 * Era-tailored localized emissive light profiles for nation buildings.
 * High-chroma warm accents are reserved for active fire, furnace, flare,
 * residential window, and drafting-lamp light sources.
 */
const BUILDING_EMISSIVE_PROFILES = Object.freeze({
  // Early-era hearths, campfires, and oil lamps
  elder_circle: Object.freeze({
    colorRgb: Object.freeze([242, 144, 58]),
    radius: 26,
    intensity: 0.85,
    flicker: 0.28,
  }),
  mudbrick_huts: Object.freeze({
    colorRgb: Object.freeze([234, 168, 86]),
    radius: 20,
    intensity: 0.52,
    flicker: 0.16,
  }),
  stone_granary: Object.freeze({
    colorRgb: Object.freeze([232, 174, 96]),
    radius: 16,
    intensity: 0.35,
    flicker: 0.08,
  }),
  masonry_school: Object.freeze({
    colorRgb: Object.freeze([236, 184, 108]),
    radius: 24,
    intensity: 0.62,
    flicker: 0.10,
  }),
  grain_farm: Object.freeze({
    colorRgb: Object.freeze([236, 178, 92]),
    radius: 26,
    intensity: 0.45,
    flicker: 0.12,
  }),
  sawmill: Object.freeze({
    colorRgb: Object.freeze([238, 172, 86]),
    radius: 24,
    intensity: 0.50,
    flicker: 0.14,
  }),
  brickworks: Object.freeze({
    colorRgb: Object.freeze([244, 126, 52]),
    radius: 32,
    intensity: 0.86,
    flicker: 0.24,
  }),

  // Molten metal furnaces & foundries
  bronze_foundry: Object.freeze({
    colorRgb: Object.freeze([245, 112, 48]),
    radius: 30,
    intensity: 0.90,
    flicker: 0.24,
  }),
  blast_furnace: Object.freeze({
    colorRgb: Object.freeze([245, 112, 48]),
    radius: 34,
    intensity: 0.96,
    flicker: 0.26,
  }),
  steel_mill: Object.freeze({
    colorRgb: Object.freeze([245, 112, 48]),
    radius: 36,
    intensity: 0.94,
    flicker: 0.22,
  }),

  // Petrochemical flare & power utilities
  oil_refinery: Object.freeze({
    colorRgb: Object.freeze([248, 156, 62]),
    radius: 38,
    intensity: 0.96,
    flicker: 0.30,
  }),
  power_substation: Object.freeze({
    colorRgb: Object.freeze([240, 186, 92]),
    radius: 22,
    intensity: 0.58,
    flicker: 0.06,
  }),
  coal_power_plant: Object.freeze({
    colorRgb: Object.freeze([246, 138, 56]),
    radius: 44,
    intensity: 0.94,
    flicker: 0.18,
  }),
  oil_power_plant: Object.freeze({
    colorRgb: Object.freeze([248, 152, 64]),
    radius: 40,
    intensity: 0.92,
    flicker: 0.22,
  }),
  nuclear_power_plant: Object.freeze({
    colorRgb: Object.freeze([224, 214, 168]),
    radius: 52,
    intensity: 0.88,
    flicker: 0.03,
  }),

  // Industrial & modern factories
  concrete_plant: Object.freeze({
    colorRgb: Object.freeze([240, 176, 92]),
    radius: 34,
    intensity: 0.72,
    flicker: 0.08,
  }),
  prefab_factory: Object.freeze({
    colorRgb: Object.freeze([238, 188, 108]),
    radius: 36,
    intensity: 0.76,
    flicker: 0.05,
  }),
  vehicle_factory: Object.freeze({
    colorRgb: Object.freeze([240, 196, 118]),
    radius: 42,
    intensity: 0.84,
    flicker: 0.04,
  }),
  consumer_goods_factory: Object.freeze({
    colorRgb: Object.freeze([238, 194, 120]),
    radius: 36,
    intensity: 0.78,
    flicker: 0.04,
  }),
  electronics_fab: Object.freeze({
    colorRgb: Object.freeze([230, 212, 164]),
    radius: 38,
    intensity: 0.84,
    flicker: 0.02,
  }),

  // Warm tungsten residential windows
  brick_apartments: Object.freeze({
    colorRgb: Object.freeze([236, 198, 128]),
    radius: 26,
    intensity: 0.68,
    flicker: 0.04,
  }),
  prefab_panel_block: Object.freeze({
    colorRgb: Object.freeze([236, 198, 128]),
    radius: 30,
    intensity: 0.74,
    flicker: 0.03,
  }),
  modern_highrise: Object.freeze({
    colorRgb: Object.freeze([236, 198, 128]),
    radius: 34,
    intensity: 0.82,
    flicker: 0.02,
  }),

  // Drafting-lamp warm cream for education & research
  technical_university: Object.freeze({
    colorRgb: Object.freeze([228, 206, 152]),
    radius: 28,
    intensity: 0.70,
    flicker: 0.02,
  }),
  research_institute: Object.freeze({
    colorRgb: Object.freeze([228, 206, 152]),
    radius: 30,
    intensity: 0.74,
    flicker: 0.02,
  }),
  nuclear_research_lab: Object.freeze({
    colorRgb: Object.freeze([228, 206, 152]),
    radius: 32,
    intensity: 0.78,
    flicker: 0.02,
  }),

  // Nation infrastructure, civic services, and industrial utilities
  village_market: Object.freeze({
    colorRgb: Object.freeze([240, 178, 86]),
    radius: 26,
    intensity: 0.64,
    flicker: 0.14,
  }),
  water_pump_tower: Object.freeze({
    colorRgb: Object.freeze([240, 154, 68]),
    radius: 24,
    intensity: 0.56,
    flicker: 0.16,
  }),
  district_heating_plant: Object.freeze({
    colorRgb: Object.freeze([246, 134, 54]),
    radius: 38,
    intensity: 0.90,
    flicker: 0.20,
  }),
  fire_station: Object.freeze({
    colorRgb: Object.freeze([242, 164, 78]),
    radius: 28,
    intensity: 0.72,
    flicker: 0.06,
  }),
  construction_office: Object.freeze({
    colorRgb: Object.freeze([240, 184, 88]),
    radius: 30,
    intensity: 0.68,
    flicker: 0.10,
  }),
  water_treatment_plant: Object.freeze({
    colorRgb: Object.freeze([226, 208, 156]),
    radius: 32,
    intensity: 0.62,
    flicker: 0.03,
  }),
  municipal_hospital: Object.freeze({
    colorRgb: Object.freeze([236, 218, 172]),
    radius: 40,
    intensity: 0.88,
    flicker: 0.02,
  }),
  aluminum_smelter: Object.freeze({
    colorRgb: Object.freeze([246, 128, 52]),
    radius: 40,
    intensity: 0.92,
    flicker: 0.18,
  }),
  bakery_food_factory: Object.freeze({
    colorRgb: Object.freeze([244, 152, 66]),
    radius: 28,
    intensity: 0.72,
    flicker: 0.16,
  }),
  border_customs_house: Object.freeze({
    colorRgb: Object.freeze([238, 202, 134]),
    radius: 34,
    intensity: 0.78,
    flicker: 0.03,
  }),
  fuel_station: Object.freeze({
    colorRgb: Object.freeze([246, 204, 118]),
    radius: 32,
    intensity: 0.84,
    flicker: 0.02,
  }),
  chemical_plant: Object.freeze({
    colorRgb: Object.freeze([248, 148, 58]),
    radius: 40,
    intensity: 0.92,
    flicker: 0.26,
  }),
  solar_wind_farm: Object.freeze({
    colorRgb: Object.freeze([236, 174, 96]),
    radius: 30,
    intensity: 0.44,
    flicker: 0.06,
  }),
});

/** Clamp a finite number into `[min, max]`. */
function clamp(value, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

/** Clamp and round a single RGB channel into `[0, 255]`. */
function clampChannel(value) {
  return Math.round(clamp(value, 0, 255));
}

/** Smoothstep easing `3t^2 - 2t^3` for `t` in `[0, 1]`. */
function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** Linear interpolation between two scalars. */
function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Linear interpolation between two RGB triples with integer rounding. */
function lerpRgb(rgbA, rgbB, t) {
  return [
    clampChannel(lerp(rgbA[0], rgbB[0], t)),
    clampChannel(lerp(rgbA[1], rgbB[1], t)),
    clampChannel(lerp(rgbA[2], rgbB[2], t)),
  ];
}

/**
 * Shortest-arc angular interpolation normalized into `(-PI, PI]`,
 * ensuring smooth wrap-around across the midnight boundary.
 */
function lerpAngle(angleA, angleB, t) {
  let delta = (angleB - angleA) % TWO_PI;
  if (delta > Math.PI) delta -= TWO_PI;
  if (delta < -Math.PI) delta += TWO_PI;
  let result = (angleA + delta * t) % TWO_PI;
  if (result > Math.PI) result -= TWO_PI;
  if (result <= -Math.PI) result += TWO_PI;
  return result;
}

/** Normalize any finite hour value into `[0, 24)`. */
function normalizeHour(hour) {
  if (typeof hour !== 'number' || !Number.isFinite(hour)) return 0;
  const wrapped = ((hour % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
  return wrapped >= HOURS_PER_DAY ? 0 : wrapped;
}

/**
 * Map a simulation tick smoothly into `[0, 24)` hours,
 * wrapping cleanly for any non-negative or negative tick.
 *
 * @param {number} tick simulation tick counter
 * @param {number} [ticksPerDay=240] number of ticks per full 24-hour cycle
 * @returns {number} hour in `[0, 24)`
 */
export function hourFromTick(tick, ticksPerDay = DEFAULT_TICKS_PER_DAY) {
  if (tick && typeof tick === 'object') {
    if (tick.settings?.civRtsMode) {
      return normalizeHour(getDayHour(tick));
    }
    return hourFromTick(tick.tick || 0, ticksPerDay);
  }
  const safeTick = typeof tick === 'number' && Number.isFinite(tick) ? tick : 0;
  const safeSpan =
    typeof ticksPerDay === 'number' && Number.isFinite(ticksPerDay) && ticksPerDay > 0
      ? ticksPerDay
      : DEFAULT_TICKS_PER_DAY;
  const wrapped = ((safeTick % safeSpan) + safeSpan) % safeSpan;
  const hour = (wrapped / safeSpan) * HOURS_PER_DAY;
  return hour >= HOURS_PER_DAY ? 0 : hour;
}

/**
 * Compute the active lighting hour in `[0, 24)` for a game state.
 * When `state?.settings?.civRtsMode` is true, returns `getDayHour(state)` so
 * world sky grading and emissive building windows synchronize with citizens'
 * 24-hour sleep/commute cycle. Preserves non-Civ tick progression otherwise.
 *
 * @param {object} state
 * @param {number} [ticksPerDay=4800]
 * @param {number} [hourOffset=8.5]
 * @returns {number}
 */
export function getActiveLightingHour(state, ticksPerDay = 4800, hourOffset = 8.5) {
  if (state?.settings?.civRtsMode) {
    return normalizeHour(getDayHour(state));
  }
  return normalizeHour(hourFromTick(state?.tick || 0, ticksPerDay) + hourOffset);
}

/**
 * Convert an `[r, g, b]` triple and optional alpha into a CSS color string.
 *
 * @param {readonly [number, number, number]} rgb
 * @param {number} [alpha=1]
 * @returns {string}
 */
export function rgbToCss(rgb, alpha = 1) {
  const r = clampChannel(rgb ? rgb[0] : 0);
  const g = clampChannel(rgb ? rgb[1] : 0);
  const b = clampChannel(rgb ? rgb[2] : 0);
  const a = clamp(alpha, 0, 1);
  if (a >= 1) return `rgb(${r}, ${g}, ${b})`;
  const formattedAlpha = Number(a.toFixed(4));
  return `rgba(${r}, ${g}, ${b}, ${formattedAlpha})`;
}

/**
 * Convert an `[r, g, b]` triple into a lowercase `#rrggbb` hex string.
 *
 * @param {readonly [number, number, number]} rgb
 * @returns {string}
 */
export function rgbToHex(rgb) {
  const r = clampChannel(rgb ? rgb[0] : 0).toString(16).padStart(2, '0');
  const g = clampChannel(rgb ? rgb[1] : 0).toString(16).padStart(2, '0');
  const b = clampChannel(rgb ? rgb[2] : 0).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

/**
 * Sample the time-of-day color grade for any hour in `[0, 24)` (with wrap-around).
 * Smoothly interpolates all RGB triples, alphas, emissive strength, vignette alpha,
 * and key-light angle across the 24-hour cycle using smoothstep easing.
 *
 * @param {number} hour hour of day (any finite number; wraps modulo 24)
 * @returns {{
 *   hour: number,
 *   phaseId: string,
 *   phaseLabel: string,
 *   ambientRgb: [number, number, number],
 *   ambientAlpha: number,
 *   keyLightRgb: [number, number, number],
 *   keyAlpha: number,
 *   shadowRgb: [number, number, number],
 *   neutralWashRgb: [number, number, number],
 *   neutralWashAlpha: number,
 *   contextualWhiteRgb: [number, number, number],
 *   emissiveStrength: number,
 *   vignetteAlpha: number,
 *   keyAngleRad: number,
 * }}
 */
export function sampleTimeOfDayGrade(hour) {
  const h = normalizeHour(hour);
  const frames = TIME_OF_DAY_KEYFRAMES;
  const count = frames.length;

  let kfA = frames[count - 1];
  let kfB = frames[0];
  let span = HOURS_PER_DAY - kfA.hour + kfB.hour;
  let offset = h >= kfA.hour ? h - kfA.hour : h + (HOURS_PER_DAY - kfA.hour);

  for (let i = 0; i < count - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (h >= a.hour && h < b.hour) {
      kfA = a;
      kfB = b;
      span = b.hour - a.hour;
      offset = h - a.hour;
      break;
    }
  }

  const rawT = span > 0 ? clamp(offset / span, 0, 1) : 0;
  const t = smoothstep(rawT);
  const dominant = rawT < 0.5 ? kfA : kfB;

  return {
    hour: h,
    phaseId: dominant.id,
    phaseLabel: dominant.label,
    ambientRgb: lerpRgb(kfA.ambientRgb, kfB.ambientRgb, t),
    ambientAlpha: lerp(kfA.ambientAlpha, kfB.ambientAlpha, t),
    keyLightRgb: lerpRgb(kfA.keyLightRgb, kfB.keyLightRgb, t),
    keyAlpha: lerp(kfA.keyAlpha, kfB.keyAlpha, t),
    shadowRgb: lerpRgb(kfA.shadowRgb, kfB.shadowRgb, t),
    neutralWashRgb: lerpRgb(kfA.neutralWashRgb, kfB.neutralWashRgb, t),
    neutralWashAlpha: lerp(kfA.neutralWashAlpha, kfB.neutralWashAlpha, t),
    contextualWhiteRgb: lerpRgb(kfA.contextualWhite, kfB.contextualWhite, t),
    emissiveStrength: lerp(kfA.emissiveStrength, kfB.emissiveStrength, t),
    vignetteAlpha: lerp(kfA.vignetteAlpha, kfB.vignetteAlpha, t),
    keyAngleRad: lerpAngle(kfA.keyAngleRad, kfB.keyAngleRad, t),
  };
}

/**
 * Return the localized emissive light profile for a building ID,
 * or `null` for unlit raw quarries, pits, mines, or unknown IDs.
 *
 * @param {string} buildingId
 * @returns {Readonly<{
 *   colorRgb: readonly [number, number, number],
 *   radius: number,
 *   intensity: number,
 *   flicker: number,
 * }> | null}
 */
export function getBuildingEmissiveProfile(buildingId) {
  if (typeof buildingId !== 'string' || buildingId.length === 0) return null;
  return Object.prototype.hasOwnProperty.call(BUILDING_EMISSIVE_PROFILES, buildingId)
    ? BUILDING_EMISSIVE_PROFILES[buildingId]
    : null;
}

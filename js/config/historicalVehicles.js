/**
 * Primitive & Historical Pre-Industrial Vehicles for the 10,000-Year History Campaign.
 *
 * Pure static config (zero DOM, zero simulation imports).
 * Uses existing allowed vehicle kinds ('truck' for freight carts/wagons, 'bus' for passenger stagecoaches)
 * so road depots, routing, cargo loading, and rendering work seamlessly.
 */
import { HISTORY_10K_ERAS, historyEraForYear } from './history10k.js';

/** Pre-industrial animal-drawn road vehicles available on dirt, gravel, and asphalt roads. */
export const HISTORICAL_PRIMITIVE_VEHICLES = Object.freeze([
  Object.freeze({
    id: 'bullock_cart',
    name: 'Bullock Cart',
    kind: 'truck',
    introYear: 0,
    speed: 8,
    capacity: 8,
    cost: 400,
    running: 60,
    reliability: 0.9,
    cargos: Object.freeze(['WOOD', 'STON', 'GRAI', 'FOOD', 'GOOD']),
    minHistoryEra: 0,
    primitive: true,
    roadTiers: Object.freeze(['dirt', 'gravel', 'asphalt']),
    news: false,
  }),
  Object.freeze({
    id: 'heavy_ox_wagon',
    name: 'Heavy Ox Wagon',
    kind: 'truck',
    introYear: 0,
    speed: 7,
    capacity: 14,
    cost: 950,
    running: 95,
    reliability: 0.9,
    cargos: Object.freeze(['WOOD', 'STON', 'GRAI', 'BMAT', 'IORE', 'COAL']),
    minHistoryEra: 1,
    primitive: true,
    roadTiers: Object.freeze(['dirt', 'gravel', 'asphalt']),
    news: false,
  }),
  Object.freeze({
    id: 'horse_cart',
    name: 'Horse-Drawn Cart',
    kind: 'truck',
    introYear: 0,
    speed: 14,
    capacity: 10,
    cost: 850,
    running: 85,
    reliability: 0.9,
    cargos: Object.freeze(['WOOD', 'GRAI', 'FOOD', 'GOOD', 'MAIL']),
    minHistoryEra: 1,
    primitive: true,
    roadTiers: Object.freeze(['dirt', 'gravel', 'asphalt']),
    news: false,
  }),
  Object.freeze({
    id: 'horse_stagecoach',
    name: 'Horse Stagecoach',
    kind: 'bus',
    introYear: 0,
    speed: 16,
    capacity: 12,
    cost: 1100,
    running: 100,
    reliability: 0.9,
    cargos: Object.freeze(['PASS', 'MAIL']),
    minHistoryEra: 1,
    primitive: true,
    roadTiers: Object.freeze(['dirt', 'gravel', 'asphalt']),
    news: false,
  }),
]);

/** Explicit minimum era index overrides for known primitive/animal vehicle IDs. */
const PRIMITIVE_ID_MIN_ERA = Object.freeze({
  bullock_cart: 0,
  pack_mule: 0,
  heavy_ox_wagon: 1,
  horse_cart: 1,
  horse_stagecoach: 1,
  ox_wagon: 1,
});

/**
 * Determine the minimum 10,000-year historical era index (0..5) required to purchase `model`.
 *   - Era 0 (Neolithic, 8000 BCE): bullock_cart, pack_mule
 *   - Era 1 (Bronze & Iron, 3000 BCE): heavy_ox_wagon, horse_cart, horse_stagecoach, ox_wagon
 *   - Era 2 (Industrial Revolution, 1750 CE): steam locomotives, rail wagons, horse trams, early ships
 *   - Era 3 (Modern Logistics & Electrification, 1920 CE): motorized trucks & buses, diesel/early-electric rail, aircraft
 *   - Era 4 (Silicon & Robotics Age, 1990 CE): high-speed electric rail (>=180 km/h or >=1990), monorail, maglev, autonomous
 *   - Era 5 (The Singularity, 2040 CE): singularity-era autonomous vehicles (>=2040)
 *
 * @param {object|null|undefined} model
 * @returns {number}
 */
export function minHistoryEraForVehicle(model) {
  if (!model) return 0;
  if (Number.isInteger(model.minHistoryEra)) return model.minHistoryEra;
  if (model.id && Object.prototype.hasOwnProperty.call(PRIMITIVE_ID_MIN_ERA, model.id)) {
    return PRIMITIVE_ID_MIN_ERA[model.id];
  }
  if (model.primitive || model.animal) return 1;

  const intro = Number(model.introYear) || 0;
  const speed = Number(model.speed) || 0;
  const kind = model.kind || '';

  if (model.autonomous) {
    return intro >= 2040 ? 5 : 4;
  }

  if (kind === 'engine') {
    if (model.traction === 'maglev' || model.traction === 'monorail' || model.railType === 2 || model.railType === 3) {
      return intro >= 2040 ? 5 : 4;
    }
    if (model.traction === 'electric') {
      return (speed >= 180 || intro >= 1990) ? 4 : 3;
    }
    if (speed >= 180 || intro >= 1990) return 4;
    if (/diesel/i.test(model.name || '') || intro >= 1955) return 3;
    // Steam locomotives unlock in Era 2 (Industrial Revolution, 1750 CE)
    return 2;
  }

  if (kind === 'wagon') {
    if (model.railType === 2 || model.railType === 3) return 4;
    // Standard rail wagons unlock alongside steam locomotives in Era 2
    return 2;
  }

  if (kind === 'tram') {
    if (model.id === 'tram_horse') return 2;
    return intro >= 1990 ? 4 : 3;
  }

  if (kind === 'truck' || kind === 'bus') {
    // Non-primitive motorized road vehicles unlock in Era 3 (Modern Logistics, 1920 CE)
    return 3;
  }

  if (kind === 'ship') {
    return intro < 1920 ? 2 : 3;
  }

  if (kind === 'aircraft') {
    return 3;
  }

  return 3;
}

/**
 * Resolve the active 10,000-year historical era object for `state`, or null when history10k is disabled.
 * @param {object|null|undefined} state
 * @returns {object|null}
 */
export function currentHistory10kEra(state) {
  const h10 = state && state.history10k;
  if (!h10 || !h10.enabled) return null;
  if (h10.historicalYear !== undefined && h10.historicalYear !== null && Number.isFinite(Number(h10.historicalYear))) {
    return historyEraForYear(Number(h10.historicalYear));
  }
  if (h10.eraId) {
    const byId = HISTORY_10K_ERAS.find((e) => e.id === h10.eraId);
    if (byId) return byId;
  }
  if (Number.isInteger(h10.eraIndex) && HISTORY_10K_ERAS[h10.eraIndex]) {
    return HISTORY_10K_ERAS[h10.eraIndex];
  }
  return HISTORY_10K_ERAS[0];
}

/**
 * Return the HISTORY_10K_ERAS entry required to unlock `model`.
 * @param {object|null|undefined} model
 * @returns {object}
 */
export function history10kVehicleRequirement(model) {
  const idx = minHistoryEraForVehicle(model);
  return HISTORY_10K_ERAS[idx] || HISTORY_10K_ERAS[HISTORY_10K_ERAS.length - 1];
}

/**
 * Check whether `model` is unlocked under the 10,000-year historical progression.
 * Always returns `true` when `state.history10k?.enabled` is not true so classic games are untouched.
 *
 * @param {object|null|undefined} state
 * @param {object|null|undefined} model
 * @returns {boolean}
 */
export function isVehicleUnlockedInHistory10k(state, model) {
  if (!state || !state.history10k || !state.history10k.enabled) return true;
  if (!model) return true;
  const era = currentHistory10kEra(state);
  const currentIdx = era ? era.index : 0;
  return currentIdx >= minHistoryEraForVehicle(model);
}

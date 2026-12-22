/**
 * Happiness -> town growth feedback (opt-in setting `happinessGrowth`, on in the City play style).
 *
 * Once a month every town's happiness (cityServices.computeCityHappiness: health, education and recreation
 * coverage from civic city buildings, environment = noise and pollution, citywide road speed) adjusts the town's
 * build speed (simulation/city/townTick.js sets it from last month's deliveries, 1..4):
 *   happiness >= 80 -> +2, >= 40 -> +1, < 20 -> -1 (never below 1), < 10 -> 0 (no new houses).
 * The result is capped at MAX_HAPPY_BUILD_SPEED (the growth table in simulation/city/townGrow.js goes further).
 * Pure and deterministic: the worker environment cache is bypassed (forceEnv), no rng is drawn.
 * Off (default): nothing runs and no state is written, so saves and world hashes are unchanged.
 */
import { hasHappinessGrowth } from '../core/rules.js';
import { computeCityHappiness } from './cityServices.js';

/** [minimum happiness, build speed bonus], first match wins. */
export const HAPPY_GROWTH_STEPS = Object.freeze([[80, 2], [40, 1]]);
/** Below this happiness a town grows one step slower. */
export const UNHAPPY_GROWTH_BELOW = 20;
/** Below this happiness (unrest, e.g. very high city taxes) a town builds no new houses at all (buildSpeed 0: roads only). */
export const UNHAPPY_STALL_BELOW = 10;
/** Highest build speed happiness can lift a town to. */
export const MAX_HAPPY_BUILD_SPEED = 6;

/** Build speed bonus (may be negative) for a happiness score 0..100. */
export function happinessGrowthBonus(happiness) {
  const h = Number(happiness) || 0;
  for (const [min, bonus] of HAPPY_GROWTH_STEPS) if (h >= min) return bonus;
  return h < UNHAPPY_GROWTH_BELOW ? -1 : 0;
}

/** New build speed for a town with base speed `base` and happiness `happiness`. */
export function happyBuildSpeed(base, happiness) {
  const b = Math.max(1, Number(base) || 1);
  if ((Number(happiness) || 0) < UNHAPPY_STALL_BELOW) return 0; // townGrow.js: speed 0 grows roads, no houses
  return Math.max(1, Math.min(MAX_HAPPY_BUILD_SPEED, b + happinessGrowthBonus(happiness)));
}

/**
 * Monthly: store `town.happiness` and adjust `town.buildSpeed` for every town. Call after the build speed
 * for the month is set (deliveries, funded buildings). Returns false when the setting is off.
 * @param {any} state
 */
export function applyHappinessGrowth(state) {
  if (!hasHappinessGrowth(state)) return false;
  const report = computeCityHappiness(state, { force: true, forceEnv: true });
  const scores = report && Array.isArray(report.townScores) ? report.townScores : [];
  const towns = state.towns || [];
  for (let i = 0; i < towns.length; i++) {
    const town = towns[i];
    const score = scores.find((t) => t.id === (town.id != null ? town.id : i));
    if (!score) continue;
    town.happiness = score.overall;
    town.buildSpeed = happyBuildSpeed(town.buildSpeed, score.overall);
  }
  return true;
}

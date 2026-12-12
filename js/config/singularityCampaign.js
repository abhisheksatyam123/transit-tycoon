/**
 * Singularity campaign config — the core loop that ties the 10,000-year history mode together:
 *
 *   natural resources (farmland) -> food -> population -> workers
 *   workers -> food production + economy (wealth) + scholars (research points)
 *   research -> technologies (history10kTechs) -> automation (machines replace labour)
 *   computing technologies -> compute -> AI stages -> AI multiplies research -> Singularity
 *
 * Pure static config (zero DOM, zero simulation imports).
 */

/** Share of the population that can work (children/elders excluded). */
export const WORKFORCE_SHARE = 0.55;

/** Workers needed to run one farmland tile with no machines. */
export const WORKERS_PER_FARM_TILE = 6;

/** Wealth produced per worker per month (before tech `factoryMult`). */
export const WEALTH_PER_WORKER_MONTH = 4;

/** Research points produced per scholar per month (before tech `researchMult`). */
export const RP_PER_SCHOLAR_MONTH = 0.02;

/**
 * Share of free workers (not needed for food) that become scholars, by era index.
 * Early societies have few specialists; modern ones have universities and labs.
 */
export const SCHOLAR_SHARE_BY_ERA = Object.freeze([0.05, 0.08, 0.12, 0.18, 0.25, 0.30]);

/**
 * Automation per technology: fraction of labour replaced by tools/machines.
 * Total automation is the sum, capped at MAX_AUTOMATION.
 */
export const TECH_AUTOMATION = Object.freeze({
  domestication_and_plow: 0.10,
  iron_plow_and_crop_rotation: 0.10,
  coal_and_steam_engine: 0.15,
  bessemer_steel: 0.05,
  internal_combustion_and_asphalt: 0.10,
  electrification_grid: 0.10,
  semiconductor_cleanrooms: 0.10,
  autonomous_industrial_robotics: 0.20,
});
export const MAX_AUTOMATION = 0.95;

/** Monthly compute per data centre (petaflop-months, abstract units). */
export const DATA_CENTER = Object.freeze({
  requiresTech: 'semiconductor_cleanrooms',
  cost: 250000,
  computePerMonth: 10,
  upkeepPerMonth: 2000,
});

/**
 * Ordered AI stages. Each needs its tech unlocked and `trainingCompute` accumulated
 * (compute spent after the previous stage). `researchMult` feeds back into research:
 * the AI accelerates its own path to the Singularity.
 */
export const AI_STAGES = Object.freeze([
  Object.freeze({
    id: 'narrow_ai',
    name: 'Narrow AI',
    requiresTech: 'semiconductor_cleanrooms',
    trainingCompute: 120,
    researchMult: 0.5,
    desc: 'Pattern-recognition models automate logistics, design, and lab analysis.',
  }),
  Object.freeze({
    id: 'general_ai',
    name: 'Artificial General Intelligence',
    requiresTech: 'autonomous_industrial_robotics',
    trainingCompute: 600,
    researchMult: 2.0,
    desc: 'A model that can do any intellectual task — it now works as a scientist alongside your people.',
  }),
  Object.freeze({
    id: 'recursive_ai',
    name: 'Recursive Self-Improvement',
    requiresTech: 'singularity_core_synthesis',
    trainingCompute: 2000,
    researchMult: 6.0,
    selfImproving: true,
    desc: 'The AI designs better AI. Each generation trains the next, faster.',
  }),
]);

/**
 * Self-improvement after the last AI stage: capability grows by this fraction of itself
 * per month (on top of compute). The Singularity is reached at `SINGULARITY_CAPABILITY`.
 */
export const SELF_IMPROVEMENT_RATE = 0.15;
export const SINGULARITY_CAPABILITY = 1000;

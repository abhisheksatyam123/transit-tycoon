/**
 * 10,000 Years of Human History — Progression Config (8000 BCE -> Singularity).
 *
 * Pure static config (zero DOM, zero simulation imports).
 * Models realistic historical progression:
 *   Untamed Jungle -> Clearing & Agriculture -> Population Growth ->
 *   Raw Dirt Roads & Mining -> Gravel Roads & Industrialization ->
 *   Asphalt, Rail, Electronics & Robotics -> The Singularity.
 */

/**
 * 6 historical epochs spanning 10,000+ years of human civilization.
 * `yearsPerGameYear` controls historical clock pacing so a single playable campaign
 * genuinely traverses 8000 BCE through the Singularity.
 */
export const HISTORY_10K_ERAS = Object.freeze([
  Object.freeze({
    id: 'neolithic_wilderness',
    index: 0,
    name: 'Neolithic & Agricultural Dawn',
    startYear: -8000,
    endYear: -3000,
    yearsPerGameYear: 250,
    roadTier: 'dirt',
    desc: 'Untamed jungle covers the land. Clear forest, cultivate fertile river valleys, and build a food surplus to grow your first population.',
  }),
  Object.freeze({
    id: 'bronze_iron_age',
    index: 1,
    name: 'Bronze & Iron Age',
    startYear: -3000,
    endYear: 1760,
    yearsPerGameYear: 200,
    roadTier: 'dirt',
    desc: 'Surplus farm labor frees workers for raw dirt roads, stone quarries, shallow iron seams, and early regional trade.',
  }),
  Object.freeze({
    id: 'industrial_revolution',
    index: 2,
    name: 'Industrial Revolution',
    startYear: 1760,
    endYear: 1920,
    yearsPerGameYear: 10,
    roadTier: 'gravel',
    desc: 'Coal, steel mills, gravel roads, and steam freight railways transform an agrarian society into an industrial powerhouse.',
  }),
  Object.freeze({
    id: 'modern_logistics',
    index: 3,
    name: 'Modern Logistics & Electrification',
    startYear: 1920,
    endYear: 1990,
    yearsPerGameYear: 3,
    roadTier: 'asphalt',
    desc: 'Asphalt roads, diesel trucks & buses, electrified rail, precision machinery, and international border customs drive mass wealth.',
  }),
  Object.freeze({
    id: 'silicon_robotics',
    index: 4,
    name: 'Silicon & Robotics Age',
    startYear: 1990,
    endYear: 2040,
    yearsPerGameYear: 1,
    roadTier: 'asphalt',
    desc: 'Semiconductor cleanrooms, autonomous robotics, and massive R&D investment push civilization toward the technological horizon.',
  }),
  Object.freeze({
    id: 'singularity_epoch',
    index: 5,
    name: 'The Singularity',
    startYear: 2040,
    endYear: 2100,
    yearsPerGameYear: 1,
    roadTier: 'asphalt',
    desc: 'Assemble and power the self-improving Singularity Core — the culmination of 10,000 years of human engineering.',
  }),
]);

/** Realistic wilderness map generation parameters (mostly jungle, sparse hidden minerals). */
export const WILDERNESS_MAP_CONFIG = Object.freeze({
  /** Target fraction of non-water land covered by untamed jungle/forest (70-80%). */
  jungleCoverageTarget: 0.25,
  /** Hard cap on fraction of land containing geological mineral deposits (~4-6%). */
  depositCoverageCap: 0.08,
  /** Starting Neolithic river-valley band population (aggregate pool, no sprites). */
  startingPopulation: 40,
  /** Clear radius (tiles) around the starting settlement for initial camp + first fields. */
  startingClearingRadius: 10,
  /** Days required to clear one dense jungle tile into arable land. */
  jungleClearDays: 5,
  /** Timber harvested when clearing one jungle tile. */
  jungleClearTimberYield: 12,
  /** Minimum agriculture & population milestones required before industrialization unlocks. */
  industrializationGate: Object.freeze({
    minFarmTiles: 6,
    minPopulation: 120,
    minFoodRatio: 1.0,
  }),
});

/** Format a signed historical year cleanly (`-8000` -> `"8000 BCE"`, `1750` -> `"1750 CE"`). */
export function formatHistoryYear(year) {
  const y = Math.round(Number(year) || 0);
  if (y < 0) return `${Math.abs(y)} BCE`;
  if (y === 0) return '1 CE';
  return `${y} CE`;
}

/** Return the active 10k-history era for a given signed historical year. */
export function historyEraForYear(year) {
  const y = Number(year) || -8000;
  for (let i = HISTORY_10K_ERAS.length - 1; i >= 0; i--) {
    if (y >= HISTORY_10K_ERAS[i].startYear) return HISTORY_10K_ERAS[i];
  }
  return HISTORY_10K_ERAS[0];
}

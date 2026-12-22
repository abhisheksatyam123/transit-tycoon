/**
 * The one test for "this is a campaign match", and the campaign treasury baseline. Pure, no imports.
 *
 * `history10k.enabled` alone is not enough: loading a skirmish preset, the Battle Lab or a mass war into a
 * running campaign game replaces the factions but leaves the flag set. Those loaders leave a marker on
 * `state.civRts` (saved with the game), so the answer survives save and load.
 */
export function campaignMatch(state) {
  if (!(state && state.history10k && state.history10k.enabled)) return false;
  const rts = state.civRts;
  return !(rts && (rts.activeSkirmishPreset || rts.activePreset || rts.battleLab || rts.massWar));
}

/** Baseline for saves that predate history10k.treasuryBaseline: 200000 starting money less the 100000 start loan. */
export const DEFAULT_TREASURY_BASELINE = 100000;

/**
 * Money the campaign company has EARNED: (money - loan) above the same figure at the start, never below 0.
 * Borrowing and repaying leave it unchanged.
 */
export function treasuryEarned(state) {
  const c = state && state.company;
  if (!c) return 0;
  const base = state.history10k && Number.isFinite(state.history10k.treasuryBaseline)
    ? state.history10k.treasuryBaseline : DEFAULT_TREASURY_BASELINE;
  return Math.max(0, (Number(c.money) || 0) - (Number(c.loan) || 0) - base);
}

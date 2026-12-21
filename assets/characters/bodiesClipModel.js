// Pure role/clip mapping for the Stone Age animations viewer (bodies.js). DOM-free so tests can import it.
// Display name, action/primary clip and its label per unit. Every unit defaults to the 'attack' clip; the
// action label names what that slot shows for its role. The Shaman has no attack clip (action slot Recover);
// the Farmer's 5-clip atlas has no attack clip either (action slot Farm, replacing the old Hoe label).
export const DEFAULT_CLIP = 'attack';
export const ROLES = Object.freeze({
  clubman: Object.freeze({ name: 'Clubman', action: 'Club strike' }),
  spearman: Object.freeze({ name: 'Spearman', action: 'Thrust' }),
  villager_stone_age_male: Object.freeze({
    name: 'Farmer', action: 'Farm', clip: 'farm',
    note: 'Farm — Till the soil with a stone hoe.'
  }),
  villager_stone_age_female: Object.freeze({ name: 'Gatherer', action: 'Gather' }),
  stone_age_miner: Object.freeze({ name: 'Miner', action: 'Mine' }),
  axeman: Object.freeze({ name: 'Axeman', action: 'Chop' }),
  stone_age_archer: Object.freeze({ name: 'Archer', action: 'Shoot' }),
  stone_age_chief: Object.freeze({ name: 'Chief', action: 'Staff strike' }),
  stone_age_scout: Object.freeze({ name: 'Scout', action: 'Club strike' }),
  stone_age_shaman: Object.freeze({
    name: 'Shaman', action: 'Recover', clip: 'recover',
    note: 'Recover — Healing Pulse: auto-cast healing spell that mends nearby allies.'
  }),
  stone_age_oldman: Object.freeze({ name: 'Elder', action: 'Cane strike' }),
  stone_age_stone_thrower: Object.freeze({ name: 'Stone thrower', action: 'Sling' })
});

/** Primary/action clip for a unit: its role clip when declared (Shaman: recover), else 'attack'. */
export function defaultClipFor(stem) {
  const role = ROLES[stem];
  return (role && role.clip) || DEFAULT_CLIP;
}

/**
 * Clip to show after the viewer selects `stem`: keep `current` when this unit's atlas has it (unless it is the
 * generic attack clip a role no longer uses), otherwise the role's primary clip, otherwise idle, otherwise any clip.
 * `available` is the atlas clip-counts object, or null/undefined while the unit is not loaded yet.
 */
export function chooseClipFor(stem, available, current) {
  const preferred = defaultClipFor(stem);
  if (!available || typeof available !== 'object') return preferred;
  const has = (clip) => typeof clip === 'string' && !!available[clip];
  const legacyActionClip = current === DEFAULT_CLIP && preferred !== DEFAULT_CLIP;
  if (has(current) && !legacyActionClip) return current;
  if (has(preferred)) return preferred;
  if (has('idle')) return 'idle';
  const any = Object.keys(available).find((clip) => available[clip]);
  return any || preferred;
}

/** Display label for a clip in the viewer caption and action button. */
export function clipLabel(clip, stem) {
  if (clip === 'attack' && ROLES[stem]) return ROLES[stem].action;
  if (clip === 'farm') return 'Farm';
  if (clip === 'ground_slam') return 'Ground Slam';
  if (clip === 'recover') return 'Recover';
  return clip;
}

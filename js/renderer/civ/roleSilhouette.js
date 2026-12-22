/** Role silhouette scaling for mapped Stone Age sprite sheets (T4).
 * Pure data/math, no DOM. Heights are matched to the approved user reference lineup
 * on the common villager=1.00 baseline, but widths stay close to intrinsic aspect:
 * widthScale = heightScale * build (build within 0.92..1.10) so spears stay honest.
 * Role is keyed by typeId first, then by sheet entryKey (villager jobs reuse bodies).
 */
export const ROLE_SILHOUETTES = Object.freeze({
  // typeId / entryKey -> [height, buildAdjustment]
  chieftain:            [1.26, 1.08],
  'characters/stone_age_chief': [1.26, 1.08],
  spearman:             [1.27, 0.771],
  'characters/spearman': [1.27, 0.771],
  villager:             [1.00, 1.00],
  'characters/villager_stone_age_male': [1.00, 1.00],
  'characters/villager_stone_age_female': [0.93, 0.96],
  stone_age_archer:     [0.91, 0.97],
  archer:               [0.91, 0.97],
  'characters/stone_age_archer': [0.91, 0.97],
  shaman:               [0.95, 0.98],
  'characters/stone_age_shaman': [0.95, 0.98],
  oldman:               [0.79, 0.97],
  'characters/stone_age_oldman': [0.79, 0.97],
  clubman:              [0.89, 1.09],
  'characters/clubman': [0.89, 1.09],
  stone_age_scout:      [0.92, 0.95],
  'characters/stone_age_scout': [0.92, 0.95],
  stone_age_stone_thrower: [0.90, 1.08],
  'characters/stone_age_stone_thrower': [0.90, 1.08],
  stone_age_miner:      [1.00, 1.06],
  'characters/stone_age_miner': [1.00, 1.06],
  axeman:               [0.95, 1.06],
});

const round3 = (v) => Math.round(v * 1000) / 1000;

/** Role scale for a resolved unit. Returns {roleKey, height, width} (width=height*build). */
export function roleSilhouetteFor(typeId, entryKey) {
  const key = (typeId && ROLE_SILHOUETTES[typeId]) ? typeId
    : (entryKey && ROLE_SILHOUETTES[entryKey]) ? entryKey : null;
  if (!key) return { roleKey: null, height: 1, width: 1 };
  const [h, build] = ROLE_SILHOUETTES[key];
  return { roleKey: key, height: h, width: round3(h * build) };
}

/** Scale the final body around its feet, independently of atlas cell dimensions. */
export function unitBodyScale(typeId) {
  return typeId === 'chieftain' ? 1.4 : 1;
}

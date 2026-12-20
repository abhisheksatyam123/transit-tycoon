/** Role silhouette scaling + attack cues for mapped Stone Age sprite sheets (T4).
 * Pure data/math, no DOM. Heights are matched to the approved user reference lineup
 * on the common villager=1.00 baseline, but widths stay close to intrinsic aspect:
 * widthScale = heightScale * build (build within 0.92..1.10) so spears stay honest.
 * Role is keyed by typeId first, then by sheet entryKey (villager jobs reuse bodies).
 */
export const ROLE_SILHOUETTES = Object.freeze({
  // typeId / entryKey -> [height, buildAdjustment]
  chieftain:            [1.26, 1.08],
  'characters/stone_age_chief': [1.26, 1.08],
  spearman:             [1.18, 0.92],
  'characters/spearman': [1.18, 0.92],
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

/** Attack-cue kind for a typeId, or null. Only mapped Stone Age roles carry cues. */
export function attackCueKindFor(typeId) {
  if (typeId === 'archer' || typeId === 'stone_age_archer') return 'archer';
  if (typeId === 'spearman') return 'spearman';
  return null;
}

/** Screen-space direction (unit vector) for screenDir8 0=N..7=NW, y down. */
export const DIR8_VEC = Object.freeze([
  [0, -1], [0.7071, -0.7071], [1, 0], [0.7071, 0.7071],
  [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071],
]);

/**
 * Brief attack cue geometry, anchored at the figure. Pure function for tests/art.
 * phase in [0,1) of the 1.0s attack cycle; the cue lives only in the release/thrust
 * window and fades within it, so idle/walk frames contribute zero cost/noise.
 * Returns null outside the window. `hPx` = on-screen figure height in px (zoom-scaled).
 */
export function attackCueFor(kind, phase, dir8, hPx) {
  const p = Number(phase);
  if (!(p >= 0 && p < 1) || !(hPx > 0)) return null;
  const d = ((Math.round(Number(dir8)) % 8) + 8) % 8;
  const [dx, dy] = DIR8_VEC[d];
  if (kind === 'archer') {
    // Release window: warm gold streak leaving the bow hand (~55% height, forward of chest).
    if (p < 0.35 || p > 0.72) return null;
    const t = (p - 0.35) / 0.37; // 0..1 across window
    const reach = (0.32 + 0.55 * t) * hPx;
    return {
      kind, t,
      from: [dx * 0.10 * hPx, -0.58 * hPx],
      to: [dx * (0.10 + reach / hPx) * hPx, -0.58 * hPx + dy * 0.10 * hPx],
      alpha: Math.sin(t * Math.PI),
      color: '#ffd27a',
    };
  }
  if (kind === 'spearman') {
    // Thrust window: pale cool sweep along the spear line, tip-first.
    if (p < 0.30 || p > 0.68) return null;
    const t = (p - 0.30) / 0.38;
    const base = 0.18 * hPx, tip = (0.30 + 0.62 * t) * hPx;
    return {
      kind, t,
      from: [dx * base, -0.62 * hPx + dy * base * 0.35],
      to: [dx * tip, -0.62 * hPx + dy * tip * 0.35],
      alpha: Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.85),
      color: '#cfe8ff',
    };
  }
  return null;
}

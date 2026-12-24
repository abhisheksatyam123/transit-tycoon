/**
 * Shared tree model catalog and deterministic species-to-variant selector.
 * Pure ESM (no DOM, no Node APIs, no fixtures).
 *
 * Each entry maps 1:1 to the baked sprite-atlas key `trees/<id>` (atlas assets under `assets/sprites/trees/<id>/`).
 * Tree rendering is sprite-atlas based (former 3D-model sources removed).
 */

export const TREES = Object.freeze([
  // Live set: the only ids picked for groves. `height` = base-to-crown px at layout scale 1 (zoom 1).
  // group 'oak' = broadleaf, 'pine' = conifer; 'mixed' = warm/shore and dead trees.
  Object.freeze({ id: 'ancient_oak_tree', name: 'Ancient Oak', group: 'oak', height: 60 }),
  Object.freeze({ id: 'lush_emerald_oak', name: 'Emerald Oak', group: 'oak', height: 56 }),
  Object.freeze({ id: 'golden_autumn_oak', name: 'Golden Autumn Oak', group: 'oak', height: 55 }),
  Object.freeze({ id: 'crimson_red_maple', name: 'Crimson Maple', group: 'oak', height: 52 }),
  Object.freeze({ id: 'pink_cherry_blossom', name: 'Cherry Blossom', group: 'oak', height: 49 }),
  Object.freeze({ id: 'drooping_willow', name: 'Drooping Willow', group: 'oak', height: 46 }),
  Object.freeze({ id: 'tall_pine_conifer', name: 'Tall Pine', group: 'pine', height: 64 }),
  Object.freeze({ id: 'deep_green_pine', name: 'Deep Green Pine', group: 'pine', height: 58 }),
  Object.freeze({ id: 'frosted_snow_pine', name: 'Frosted Snow Pine', group: 'pine', height: 58 }),
  Object.freeze({ id: 'birch_tree', name: 'Birch', group: 'birch', height: 52 }),
  Object.freeze({ id: 'pale_silver_birch', name: 'Pale Silver Birch', group: 'birch', height: 50 }),
  Object.freeze({ id: 'tropical_palm', name: 'Tropical Palm', group: 'mixed', height: 54 }),
  Object.freeze({ id: 'primeval_cycad_palm', name: 'Primeval Cycad', group: 'mixed', height: 40 }),
  Object.freeze({ id: 'dead_gnarled_tree', name: 'Dead Gnarled Tree', group: 'mixed', height: 44 }),
  Object.freeze({ id: 'twisted_dead_tree', name: 'Twisted Dead Tree', group: 'mixed', height: 40 }),

  // Legacy ids: still valid when asked for by explicit id (viewer, old saves), never picked for live groves.
  Object.freeze({ id: 'oak', name: 'Oak', group: 'oak', legacy: true }),
  Object.freeze({ id: 'wild_fruit_tree', name: 'Wild Fruit Tree', group: 'oak', legacy: true }),
  Object.freeze({ id: 'wild_fig', name: 'Wild Fig', group: 'oak', legacy: true }),
  Object.freeze({ id: 'pine', name: 'Pine', group: 'pine', legacy: true }),
  Object.freeze({ id: 'giant_redwood', name: 'Giant Redwood', group: 'pine', legacy: true }),
  Object.freeze({ id: 'birch', name: 'White Birch', group: 'birch', legacy: true }),
  Object.freeze({ id: 'golden_ginkgo', name: 'Golden Ginkgo', group: 'birch', legacy: true }),
  Object.freeze({ id: 'palm', name: 'Wild Palm', group: 'mixed', legacy: true }),
  Object.freeze({ id: 'baobab', name: 'Baobab', group: 'mixed', legacy: true }),
  Object.freeze({ id: 'fern_tree', name: 'Tree Fern', group: 'mixed', legacy: true }),
  Object.freeze({ id: 'savanna_acacia', name: 'Savanna Acacia', group: 'mixed', legacy: true }),
  Object.freeze({ id: 'wild_papaya', name: 'Wild Papaya', group: 'mixed', legacy: true }),
  Object.freeze({ id: 'hollow_dry_tree', name: 'Hollow Dry Tree', group: 'mixed', legacy: true }),
]);

/** Species -> ids treeModelId may pick (live ids only; accents, snow, shore and dead trees are groveTreeModel's job). */
const GROUP_IDS = Object.freeze({
  oak: Object.freeze(['ancient_oak_tree', 'lush_emerald_oak']),
  pine: Object.freeze(['tall_pine_conifer', 'deep_green_pine']),
  birch: Object.freeze(['birch_tree', 'pale_silver_birch']),
  mixed: Object.freeze(['ancient_oak_tree', 'lush_emerald_oak', 'birch_tree', 'pale_silver_birch', 'tall_pine_conifer', 'deep_green_pine']),
});

const KNOWN_IDS = new Set(TREES.map((t) => t.id));

function seedToUint32(seed) {
  if (typeof seed === 'string') {
    let h = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
  }
  const n = Number(seed);
  if (!Number.isFinite(n)) return 0;
  return (n | 0) >>> 0;
}

function mix32(x) {
  let h = x >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Deterministically select a tree model id for a simulation species ('oak'|'pine'|'birch'|'mixed')
 * or preserve an explicit model id (e.g. 'tropical_palm', 'baobab'). 'oak', 'pine' and 'birch' are read as species.
 *
 * @param {string} species - Simulation species or explicit tree id.
 * @param {number|string} [seed=0] - Deterministic per-tree / per-tile seed.
 * @returns {string} Tree model id matching `TREES[].id` and `trees/<id>`.
 */
export function treeModelId(species, seed = 0) {
  const key = typeof species === 'string' ? species.trim().toLowerCase() : 'oak';
  const pool = GROUP_IDS[key];
  if (pool && pool.length) {
    if (seed == null || seed === 0) return pool[0];
    return pool[mix32(seedToUint32(seed)) % pool.length];
  }
  if (KNOWN_IDS.has(key)) return key;
  const fallback = GROUP_IDS.oak;
  if (seed == null || seed === 0) return fallback[0];
  return fallback[mix32(seedToUint32(seed)) % fallback.length];
}

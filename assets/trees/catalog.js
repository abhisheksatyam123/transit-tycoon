/**
 * Shared tree model catalog and deterministic species-to-variant selector.
 * Pure ESM (no DOM, no Node APIs, no fixtures).
 *
 * Each entry maps 1:1 to the baked sprite-atlas key `trees/<id>` (atlas assets under `assets/sprites/trees/<id>/`).
 * Tree rendering is sprite-atlas based (former 3D-model sources removed).
 */

export const TREES = Object.freeze([
  // Oak / broad-leaf deciduous
  Object.freeze({ id: 'oak', name: 'Oak', group: 'oak' }),
  Object.freeze({ id: 'wild_fruit_tree', name: 'Wild Fruit Tree', group: 'oak' }),
  Object.freeze({ id: 'wild_fig', name: 'Wild Fig', group: 'oak' }),

  // Pine / conifer
  Object.freeze({ id: 'pine', name: 'Pine', group: 'pine' }),
  Object.freeze({ id: 'giant_redwood', name: 'Giant Redwood', group: 'pine' }),

  // Birch / light & golden deciduous
  Object.freeze({ id: 'birch', name: 'White Birch', group: 'birch' }),
  Object.freeze({ id: 'golden_ginkgo', name: 'Golden Ginkgo', group: 'birch' }),

  // Mixed / tropical, savanna & arid
  Object.freeze({ id: 'palm', name: 'Wild Palm', group: 'mixed' }),
  Object.freeze({ id: 'baobab', name: 'Baobab', group: 'mixed' }),
  Object.freeze({ id: 'fern_tree', name: 'Tree Fern', group: 'mixed' }),
  Object.freeze({ id: 'savanna_acacia', name: 'Savanna Acacia', group: 'mixed' }),
  Object.freeze({ id: 'wild_papaya', name: 'Wild Papaya', group: 'mixed' }),
  Object.freeze({ id: 'hollow_dry_tree', name: 'Hollow Dry Tree', group: 'mixed' }),
]);

const GROUP_IDS = Object.freeze({
  oak: Object.freeze(TREES.filter((t) => t.group === 'oak').map((t) => t.id)),
  pine: Object.freeze(TREES.filter((t) => t.group === 'pine').map((t) => t.id)),
  birch: Object.freeze(TREES.filter((t) => t.group === 'birch').map((t) => t.id)),
  mixed: Object.freeze(TREES.filter((t) => t.group === 'mixed').map((t) => t.id)),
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
 * or preserve an explicit model id (e.g. 'palm', 'baobab').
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

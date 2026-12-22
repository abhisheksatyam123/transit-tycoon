/**
 * Subtle, root-anchored tree wind (pure ESM, no DOM, no state, no caches).
 *
 * treeSway(timeSeconds, seed, id) -> signed horizontal shear as a fraction of the tree height.
 *   Apply as a shear about the root/ground pivot: a point at height h above the root moves
 *   horizontally by treeSway(...) * h (screen x, positive = right). The root never moves.
 *   |result| <= TREE_SWAY_MAX (0.018). Each tree gets its own amplitude (0.55..1.0 of max),
 *   period (~4.2..6.8 s) and phase from (seed, id), so a grove never sways in lockstep.
 *   Non-finite inputs return 0. Same inputs always give the same output (game + preview agree).
 *
 * Used by the game renderers (js/renderer/civ/civTreeArt.js, civWorldLayer.js GPU path) and the
 * tree preview (assets/trees/preview.js).
 */

/** Hard cap on |shear| (fraction of height). */
export const TREE_SWAY_MAX = 0.018;
/** Main cycle range in seconds (per tree). */
export const TREE_SWAY_PERIOD_MIN = 4.2;
export const TREE_SWAY_PERIOD_MAX = 6.8;

const TAU = Math.PI * 2;

/** 32-bit FNV-1a-style mix of a numeric seed and a string id -> uint32. */
function hash(seed, id) {
  let h = 0x811c9dc5;
  const s = String(id == null ? '' : id);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let n = Number.isFinite(seed) ? Math.floor(seed) : 0;
  h ^= n & 0xffff; h = Math.imul(h, 0x01000193);
  h ^= (n >>> 16) & 0xffff; h = Math.imul(h, 0x01000193);
  // final avalanche
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

function unit(h, salt) {
  let x = (h ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/**
 * Per-tree wind parameters (pure; cheap enough to call per draw, callers may memoise per tree).
 * @returns {{amp:number, period:number, phase:number, gustPeriod:number, gustPhase:number}}
 */
export function treeSwayParams(seed, id) {
  const h = hash(seed, id);
  return {
    amp: TREE_SWAY_MAX * (0.55 + 0.45 * unit(h, 1)),
    period: TREE_SWAY_PERIOD_MIN + (TREE_SWAY_PERIOD_MAX - TREE_SWAY_PERIOD_MIN) * unit(h, 2),
    phase: TAU * unit(h, 3),
    gustPeriod: 11 + 7 * unit(h, 4),
    gustPhase: TAU * unit(h, 5),
  };
}

/**
 * Signed horizontal shear (fraction of height) for one tree at time t.
 * Shape: a slow main sway plus a small faster flutter, scaled by a slow "gust" envelope,
 * with a gentle bias so trees lean slightly downwind more than upwind. Normalised so the
 * result never exceeds the tree's amplitude (<= TREE_SWAY_MAX).
 */
export function treeSway(timeSeconds, seed, id) {
  const t = Number(timeSeconds);
  if (!Number.isFinite(t)) return 0;
  const p = treeSwayParams(seed, id);
  const w = TAU / p.period;
  const main = Math.sin(t * w + p.phase);
  const flutter = Math.sin(t * w * 2.37 + p.phase * 1.7);
  const gust = 0.75 + 0.25 * Math.sin((TAU / p.gustPeriod) * t + p.gustPhase); // 0.5..1.0
  // main in [-1,1], flutter weight 0.18, bias 0.12 -> raw in [-1.06, 1.30]; normalise by 1.30.
  const raw = (0.12 + main + 0.18 * flutter) / 1.3;
  const v = p.amp * gust * raw;
  return v > TREE_SWAY_MAX ? TREE_SWAY_MAX : v < -TREE_SWAY_MAX ? -TREE_SWAY_MAX : v;
}

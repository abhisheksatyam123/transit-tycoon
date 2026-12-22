/**
 * Visual-only "pet" reaction for the new Stone Age predator cats.
 *
 * Renderer contract (T3c): pet timestamps live ONLY in this module's
 * WeakMap keyed by the sim animal object — nothing is written to sim
 * objects (no fields, no save/MP impact, no taming/owner/hp/state changes).
 * The renderer plays the pet clip while wildlifePetElapsed(animal, nowSec)
 * returns a number.
 */
export const PET_SPECIES = new Set(['lion', 'lioness', 'tiger', 'tigress']);
export const PET_DURATION = 1.2; // seconds the pet clip plays
const PET_HIT_RADIUS = 1.25; // world tiles from the tapped tile centre (tile-space fallback)

/** @type {WeakMap<object, number>} sim animal -> pet start (real seconds) */
const petStartSec = new WeakMap();

export function isPettableAnimal(a) {
  return !!a && typeof a === 'object' && PET_SPECIES.has(a.species) && a.state !== 'dead'
    && Number.isFinite(a.hp) && a.hp > 0
    && Number.isFinite(a.x) && Number.isFinite(a.y);
}

/**
 * @param {object} a sim animal
 * @param {number} nowSec real time in seconds (e.g. performance.now()/1000)
 * @returns {number|null} elapsed real seconds since the tap, in [0, PET_DURATION), or null if inactive/expired
 */
export function wildlifePetElapsed(a, nowSec = performance.now() / 1000) {
  if (!a || typeof a !== 'object' || !Number.isFinite(nowSec)) return null;
  const start = petStartSec.get(a);
  if (start === undefined) return null;
  const elapsed = nowSec - start;
  if (!(elapsed >= 0 && elapsed < PET_DURATION)) { petStartSec.delete(a); return null; }
  return elapsed;
}

/** Trigger the pet reaction on a specific animal (already hit-tested). Mutates no sim fields. */
export function petWildlifeAnimal(a, nowSec = performance.now() / 1000) {
  if (!isPettableAnimal(a) || !Number.isFinite(nowSec)) return null;
  petStartSec.set(a, nowSec);
  return a;
}

/** Nearest living pettable cat within PET_HIT_RADIUS tiles of (wx, wy), or null. Read-only. */
export function findPettableAt(state, wx, wy) {
  const list = state?.civGame;
  if (!Array.isArray(list) || !Number.isFinite(wx) || !Number.isFinite(wy)) return null;
  let best = null, bestD = PET_HIT_RADIUS;
  for (const a of list) {
    if (!isPettableAnimal(a)) continue;
    const d = Math.hypot(a.x - wx, a.y - wy);
    if (d <= bestD) { bestD = d; best = a; }
  }
  return best;
}

/**
 * Tile-space pet trigger (fallback when no screen projection is available).
 * @returns the petted animal, or null (no cat / deer / dead / too far). Mutates no sim fields.
 */
export function petWildlifeAt(state, wx, wy, nowSec = performance.now() / 1000) {
  const a = findPettableAt(state, wx, wy);
  return a ? petWildlifeAnimal(a, nowSec) : null;
}

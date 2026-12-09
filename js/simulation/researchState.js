/**
 * Leaf module: pure reads of progression state (settings, Age research, Nation research).
 * Imports nothing from simulation/ except settings and owner, so both techTree.js and
 * unlocks.js can depend on it without an import cycle. Never mutates `state`.
 */
import { getSetting } from './settings.js';
import { companyById } from './owner.js';

/** True when Tech-Driven Ages mode is active (`state.settings.techDrivenAges`). */
export function isTechDrivenAges(state) {
  return getSetting(state, 'techDrivenAges') === true;
}

/** Nation Mode is active when `state.nation.enabled`. */
export function isNationMode(state) {
  return Boolean(state && state.nation && state.nation.enabled);
}

/** Nation Mode research check: `techId` is in `state.nation.unlocked`. */
export function isNationTechUnlocked(state, techId) {
  if (!state || !state.nation || !Array.isArray(state.nation.unlocked)) return false;
  return state.nation.unlocked.includes(techId);
}

/**
 * Research record for `companyId` (or `state.activeCompanyId ?? null`).
 * Host / Co-op (`cid == null`) uses `state.research`; a competitive rival uses `companyById(state, cid).research`.
 */
export function getResearchTarget(state, companyId = undefined) {
  if (!state) return null;
  const cid = companyId !== undefined ? companyId : (state.activeCompanyId ?? null);
  if (cid == null) return state.research && typeof state.research === 'object' ? state.research : null;
  const comp = companyById(state, cid);
  return comp && comp.research && typeof comp.research === 'object' ? comp.research : null;
}

/** Age-tech check: `techId` is in the company's `research.unlocked`. */
export function isTechUnlocked(state, techId, companyId = undefined) {
  const target = getResearchTarget(state, companyId);
  if (!target || !Array.isArray(target.unlocked)) return false;
  return target.unlocked.includes(techId);
}

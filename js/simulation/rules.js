/**
 * Pure leaf module of simulation ruleset & mode-capability predicates.
 *
 * Centralizes mode/feature flag checks (Classic, City, Republic, Realistic Republic,
 * Tech-Driven Ages, and Nation Mode) so simulation modules query named capabilities
 * rather than duplicating raw `state.settings` / `state.nation` flag checks.
 *
 * Import rule: ONLY imports from `./settings.js` and `./researchState.js`.
 * ZERO circular dependencies, ZERO DOM access, never mutates `state`.
 */
import { getSetting } from './settings.js';
import { isNationMode, isTechDrivenAges } from './researchState.js';

/**
 * True when Republic Mode (Workers & Resources style state economy) is enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasRepublicMode(state) {
  return getSetting(state, 'republicMode') === true;
}

/**
 * True when physical/realistic infrastructure construction (`realisticConstruction`) is active.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasPhysicalConstruction(state) {
  return getSetting(state, 'realisticConstruction') === true;
}

/**
 * True when civic service upkeep (`serviceUpkeep`) is enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasServiceUpkeep(state) {
  return !!getSetting(state, 'serviceUpkeep');
}

/**
 * True when monthly city taxes (`cityTaxes`) are enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasCityTaxes(state) {
  return !!getSetting(state, 'cityTaxes');
}

/**
 * True when happiness-driven town growth (`happinessGrowth`) is enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasHappinessGrowth(state) {
  return !!getSetting(state, 'happinessGrowth');
}

/**
 * True when workforce staffing (`workforce`) is enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasWorkforce(state) {
  return !!getSetting(state, 'workforce');
}

/**
 * True when citizen needs (`citizenNeeds`) are enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasCitizenNeeds(state) {
  return !!getSetting(state, 'citizenNeeds');
}

/**
 * True when any city-sim / city-services capability is active
 * (`serviceUpkeep`, `happinessGrowth`, `publicServices`, `cityTaxes`, or `rciDemand`).
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasCityServices(state) {
  return (
    hasServiceUpkeep(state) ||
    hasHappinessGrowth(state) ||
    getSetting(state, 'publicServices') === true ||
    hasCityTaxes(state) ||
    getSetting(state, 'rciDemand') === true
  );
}

/**
 * True when the W&R-style physical supply chain mode is enabled
 * (`physicalResources` or `republicMode`).
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasSupplyChain(state) {
  return getSetting(state, 'physicalResources') === true || hasRepublicMode(state);
}

/**
 * True when Tech-Driven Ages mode is active (`state.settings.techDrivenAges`).
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasTechDrivenAges(state) {
  return isTechDrivenAges(state);
}

/**
 * True when Nation Builder frontier mode is active (`state.nation.enabled`).
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasNationMode(state) {
  return isNationMode(state);
}

/**
 * True when municipal solid waste & recycling management is enabled
 * (`republicMode` or `wasteManagement`).
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasWasteNetwork(state) {
  if (!state) return false;
  return hasRepublicMode(state) || getSetting(state, 'wasteManagement') === true;
}

/**
 * True when the Republic state budget ledger (`stateBudget`) is enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasStateBudget(state) {
  return !!getSetting(state, 'stateBudget');
}

/**
 * Return a frozen plain summary object describing all active mode capabilities for `state`.
 * @param {object|null|undefined} state
 * @returns {Readonly<{
 *   republicMode: boolean,
 *   physicalConstruction: boolean,
 *   cityServices: boolean,
 *   supplyChain: boolean,
 *   techDrivenAges: boolean,
 *   nationMode: boolean,
 *   wasteNetwork: boolean,
 *   stateBudget: boolean,
 * }>}
 */
export function getModeCapabilities(state) {
  return Object.freeze({
    republicMode: hasRepublicMode(state),
    physicalConstruction: hasPhysicalConstruction(state),
    cityServices: hasCityServices(state),
    supplyChain: hasSupplyChain(state),
    techDrivenAges: hasTechDrivenAges(state),
    nationMode: hasNationMode(state),
    wasteNetwork: hasWasteNetwork(state),
    stateBudget: hasStateBudget(state),
  });
}

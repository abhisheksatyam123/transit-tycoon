/**
 * Browser persistence adapter for player blueprints.
 * Wraps the pure storage helpers in `js/simulation/transport/build/blueprint.js` with a default
 * `localStorage` backend so simulation code stays 100% DOM/Web-API free.
 */
import {
  BLUEPRINT_KEY,
  BLUEPRINT_MAX,
  listBlueprints as listBlueprintsPure,
  saveBlueprint as saveBlueprintPure,
  deleteBlueprint as deleteBlueprintPure,
} from '../../../simulation/transport/build/blueprint.js';

export { BLUEPRINT_KEY, BLUEPRINT_MAX };

function resolveStorage(storage) {
  if (storage) return storage;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

/** @returns {{name:string, blueprint:object}[]} */
export function listBlueprints(storage) {
  return listBlueprintsPure(resolveStorage(storage));
}

/** Save or replace a named blueprint in browser storage (or an explicit storage adapter). */
export function saveBlueprint(name, blueprint, storage) {
  return saveBlueprintPure(name, blueprint, resolveStorage(storage));
}

/** Delete a named blueprint from browser storage (or an explicit storage adapter). */
export function deleteBlueprint(name, storage) {
  return deleteBlueprintPure(name, resolveStorage(storage));
}

/**
 * Core Civ+RTS per-tick orchestrator.
 * Pure simulation module: zero DOM, zero renderer/UI imports, zero circular imports.
 */

import { createCivSpatialHash, rebuildCivSpatialHash } from '../units/civSpatialHash.js';
import { tickCivUnits } from '../units/civUnits.js';
import { releaseCivPathBudget } from '../units/civPathfinder.js';
import { applyLocalSeparationPass } from '../units/civSteering.js';
import { tickCivGathering } from '../economy/civGathering.js';
import { tickCivTransitCommutes } from '../../transport/spline/civTransitBridge.js';
import { rebuildCivTerritory } from './civTerritory.js';
import { tickCivCombat } from '../combat/civCombat.js';
import { tickCivNaval } from '../combat/civNaval.js';
import { tickCivAirMissile } from '../combat/civAirMissile.js';
import { tickCivRivalAi } from '../ai/civRivalAi.js';
import { tickCivSupply } from '../combat/civSupply.js';
import { tickCivDiplomacy } from '../ai/civDiplomacy.js';
import { tickCivWonders } from '../economy/civWonders.js';
import { evaluateCivVictory } from '../ai/civVictory.js';
import { tickBattleLab } from '../battle/civBattleLab.js';

/**
 * Return true when Civ+RTS mode is enabled on the given game state.
 * @param {object} state
 * @returns {boolean}
 */
export function isCivRtsMode(state) {
  return Boolean(state?.settings?.civRtsMode);
}

/**
 * Lazily attach a non-enumerable transient spatial hash cache to `state`.
 * @param {object} state
 * @returns {object}
 */
function ensureSpatialHash(state) {
  if (!state._civSpatialHash || !(state._civSpatialHash.buckets instanceof Map)) {
    const hash = createCivSpatialHash();
    Object.defineProperty(state, '_civSpatialHash', {
      value: hash,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  return state._civSpatialHash;
}

/**
 * Advance all Civ+RTS subsystems by one simulation tick.
 * No-op unless `isCivRtsMode(state)` is true.
 * @param {object} state
 */
export function tickCivRts(state, dtSec = 1 / 60) {
  if (!isCivRtsMode(state)) return;

  if (!state.civTerritory || state.civTerritoryDirty || state.tick % 60 === 0) {
    rebuildCivTerritory(state);
  }

  const hash = ensureSpatialHash(state);

  tickCivUnits(state);
  tickCivTransitCommutes(state);
  tickCivGathering(state);
  applyLocalSeparationPass(state);
  rebuildCivSpatialHash(hash, state.civUnits || []);
  tickCivCombat(state, hash);
  tickBattleLab(state);
  tickCivNaval(state);
  tickCivAirMissile(state);
  tickCivSupply(state);
  tickCivDiplomacy(state);
  tickCivRivalAi(state);
  tickCivWonders(state, dtSec);
  evaluateCivVictory(state);
  releaseCivPathBudget(state);
}

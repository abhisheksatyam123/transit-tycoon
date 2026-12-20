/**
 * Core Civ+RTS per-tick orchestrator.
 * Pure simulation module: zero DOM, zero renderer/UI imports, zero circular imports.
 */

import { createCivSpatialHash, rebuildCivSpatialHash } from './civSpatialHash.js';
import { tickCivUnits } from './civUnits.js';
import { applyLocalSeparationPass } from './civSteering.js';
import { tickCivGathering } from './civGathering.js';
import { tickCivTransitCommutes } from './civTransitBridge.js';
import { rebuildCivTerritory } from './civTerritory.js';
import { tickCivCombat } from './civCombat.js';
import { tickCivNaval } from './civNaval.js';
import { tickCivAirMissile } from './civAirMissile.js';
import { tickCivRivalAi } from './civRivalAi.js';
import { tickCivSupply } from './civSupply.js';
import { tickCivDiplomacy } from './civDiplomacy.js';
import { tickCivWonders } from './civWonders.js';
import { evaluateCivVictory } from './civVictory.js';
import { tickBattleLab } from './civBattleLab.js';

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
  applyLocalSeparationPass(state, hash);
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
}

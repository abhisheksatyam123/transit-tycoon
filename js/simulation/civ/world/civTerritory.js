/**
 * Pure Civ+RTS national territory ownership and border segment simulation module.
 *
 * Zero DOM, zero renderer/UI imports, JSON-serializable flat territory array.
 */

import { CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import { CIV_ERA_BY_ID, getCivEraByIndex } from '../../../config/civ/civRtsEras.js';

/**
 * Safely extract map tile dimensions from the simulation state.
 * @param {object} state
 * @returns {{ width: number, height: number }}
 */
function getMapDims(state) {
  const w = Number(state?.map?.width ?? state?.width) || 0;
  const h = Number(state?.map?.height ?? state?.height) || 0;
  return {
    width: w > 0 ? Math.floor(w) : 0,
    height: h > 0 ? Math.floor(h) : 0,
  };
}

/**
 * Resolve a faction's era border radius bonus.
 * @param {object} state
 * @param {number|string} factionId
 * @returns {number}
 */
function getFactionBorderBonus(state, factionId) {
  const factions = state?.civFactions;
  if (!Array.isArray(factions)) return 0;
  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (!f || f.id !== factionId) continue;
    const era =
      (Number.isInteger(f.eraIndex) ? getCivEraByIndex(f.eraIndex) : null) ??
      (typeof f.eraId === 'string' ? CIV_ERA_BY_ID[f.eraId] : null) ??
      getCivEraByIndex(0);
    let bonus = Number(era?.borderBonus) || 0;
    const buildings = state?.civBuildings;
    if (Array.isArray(buildings)) {
      for (let bIdx = 0; bIdx < buildings.length; bIdx++) {
        const b = buildings[bIdx];
        if (
          b &&
          b.factionId === factionId &&
          b.typeId === 'wonder_colosseum' &&
          b.completed &&
          (b.hp === undefined || (Number(b.hp) || 0) > 0)
        ) {
          bonus += 3;
          break;
        }
      }
    }
    return bonus;
  }
  return 0;
}

/**
 * Recompute `state.civTerritory` (flat `Array<number>` of length `map.width * map.height`,
 * with `0` for unowned tiles) from all completed buildings that project territory
 * (`territoryRadius > 0`) plus each faction's current era `borderBonus`.
 * Closest / strongest influence wins ties deterministically, and `state.civTerritoryDirty`
 * is cleared to `false`.
 *
 * @param {object} state
 * @returns {number[]}
 */
export function rebuildCivTerritory(state) {
  if (!state || typeof state !== 'object') return [];

  const { width, height } = getMapDims(state);
  const total = width * height;
  const territory = new Array(total).fill(0);

  if (total === 0) {
    state.civTerritory = territory;
    state.civTerritoryDirty = false;
    return territory;
  }

  const bestInfluence = new Float64Array(total);
  bestInfluence.fill(-1);
  const bestDist = new Float64Array(total);
  bestDist.fill(Infinity);

  const bonusCache = new Map();
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !b.completed || (Number(b.hp) || 0) <= 0 || !b.factionId) continue;

    const def = CIV_BUILDING_BY_ID[b.typeId] ?? null;
    const baseRadius = Number(b.territoryRadius ?? def?.territoryRadius) || 0;
    if (baseRadius <= 0) continue;

    let borderBonus = bonusCache.get(b.factionId);
    if (borderBonus === undefined) {
      borderBonus = getFactionBorderBonus(state, b.factionId);
      bonusCache.set(b.factionId, borderBonus);
    }

    const radius = baseRadius + borderBonus;
    const bw = Number(b.w ?? def?.footprint?.w) || 1;
    const bh = Number(b.h ?? def?.footprint?.h) || 1;
    const cx = (Number(b.x) || 0) + bw * 0.5;
    const cy = (Number(b.y) || 0) + bh * 0.5;

    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(width - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(height - 1, Math.ceil(cy + radius));

    for (let ty = minY; ty <= maxY; ty++) {
      const dy = ty + 0.5 - cy;
      const rowOffset = ty * width;
      for (let tx = minX; tx <= maxX; tx++) {
        const dx = tx + 0.5 - cx;
        const dist = Math.hypot(dx, dy);
        if (dist > radius) continue;

        const influence = radius - dist;
        const idx = rowOffset + tx;
        const prevInf = bestInfluence[idx];

        let wins = false;
        if (influence > prevInf + 1e-9) {
          wins = true;
        } else if (Math.abs(influence - prevInf) <= 1e-9) {
          const prevDist = bestDist[idx];
          if (dist < prevDist - 1e-9) {
            wins = true;
          } else if (
            Math.abs(dist - prevDist) <= 1e-9 &&
            (territory[idx] === 0 || b.factionId < territory[idx])
          ) {
            wins = true;
          }
        }

        if (wins) {
          territory[idx] = b.factionId;
          bestInfluence[idx] = influence;
          bestDist[idx] = dist;
        }
      }
    }
  }

  state.civTerritory = territory;
  state.civTerritoryDirty = false;
  return territory;
}

/**
 * Return the owning faction ID for tile `(tx, ty)`, or `0` if unowned or out of bounds.
 *
 * @param {object} state
 * @param {number} tx
 * @param {number} ty
 * @returns {number}
 */
export function getTileOwner(state, tx, ty) {
  if (!state || !Array.isArray(state.civTerritory)) return 0;
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return 0;

  const { width, height } = getMapDims(state);
  if (width <= 0 || height <= 0) return 0;

  const x = Math.floor(tx);
  const y = Math.floor(ty);
  if (x < 0 || y < 0 || x >= width || y >= height) return 0;

  return state.civTerritory[y * width + x] || 0;
}

/**
 * Return true if tile `(tx, ty)` is owned by `factionId`.
 *
 * @param {object} state
 * @param {number} tx
 * @param {number} ty
 * @param {number} factionId
 * @returns {boolean}
 */
export function isTileOwnedBy(state, tx, ty, factionId) {
  if (factionId == null || factionId === 0) return false;
  return getTileOwner(state, tx, ty) === factionId;
}

/**
 * Compute border edge segments for every owned tile bordering a different owner or
 * unowned/out-of-bounds tile, used by the renderer to draw crisp national borders.
 *
 * @param {object} state
 * @returns {Array<{ x: number, y: number, edge: 'N'|'E'|'S'|'W', factionId: number }>}
 */
export function getTerritoryBorderSegments(state) {
  const segments = [];
  if (!state || !Array.isArray(state.civTerritory)) return segments;

  const { width, height } = getMapDims(state);
  if (width <= 0 || height <= 0) return segments;

  const territory = state.civTerritory;
  if (territory.length < width * height) return segments;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const owner = territory[rowOffset + x] || 0;
      if (!owner) continue;

      if (y === 0 || (territory[(y - 1) * width + x] || 0) !== owner) {
        segments.push({ x, y, edge: 'N', factionId: owner });
      }
      if (x === width - 1 || (territory[rowOffset + x + 1] || 0) !== owner) {
        segments.push({ x, y, edge: 'E', factionId: owner });
      }
      if (y === height - 1 || (territory[(y + 1) * width + x] || 0) !== owner) {
        segments.push({ x, y, edge: 'S', factionId: owner });
      }
      if (x === 0 || (territory[rowOffset + x - 1] || 0) !== owner) {
        segments.push({ x, y, edge: 'W', factionId: owner });
      }
    }
  }

  return segments;
}

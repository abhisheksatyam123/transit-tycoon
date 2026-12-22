/**
 * Pure Civ+RTS military supply lines, mobile Supply Wagon auras,
 * Versailles healing, and enemy-territory attrition simulation module.
 *
 * O(N) spatial-hash-backed implementation for 1,000+ unit armies.
 * Zero DOM, zero `performance.now`, zero renderer/UI imports.
 */

import { CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import { getTileOwner, isTileOwnedBy } from '../world/civTerritory.js';
import { initCivState } from '../units/civUnits.js';
import { recordWarHeal, recordWarAttritionBlocked } from './civWarStats.js';
import { getDiplomacyState, areFactionsHostile } from '../ai/civDiplomacy.js';

const SUPPLY_TICK_INTERVAL = 20;
const FRIENDLY_BUILDING_SUPPLY_RADIUS = 12;
const TRANSIT_NODE_SUPPLY_RADIUS = 10;
const SUPPLY_WAGON_RADIUS = 6.5;

const VERSAILLES_HEAL_PER_SEC = 5;
const ENEMY_ATTRITION_PER_SEC = 1.5;
const COLOSSEUM_ATTRITION_MULT = 1.5;

const SUPPLY_GRID_CELL = 12;

const FRIENDLY_SUPPLY_BUILDINGS = new Set(['civic_center', 'barracks', 'watchtower']);
const ATTRITION_IMMUNE_TYPES = new Set(['scout', 'scout_cavalry', 'spy', 'supply_wagon']);

/**
 * Determine the traversal domain of a unit ('land' | 'naval' | 'air').
 * @param {object} unit
 * @returns {'land'|'naval'|'air'}
 */
function resolveUnitDomain(unit) {
  const def = CIV_UNIT_BY_ID[unit?.typeId];
  if (def?.domain) return def.domain;
  if (unit?.role === 'air_ai' || unit?.isAir) return 'air';
  if (unit?.role === 'naval' || unit?.isNaval) return 'naval';
  return 'land';
}

/**
 * Return true if `unit` is immune to enemy territory attrition (scouts, spies, supply wagons).
 * @param {object} unit
 * @returns {boolean}
 */
function isAttritionImmune(unit) {
  if (!unit || typeof unit.typeId !== 'string') return false;
  if (ATTRITION_IMMUNE_TYPES.has(unit.typeId)) return true;
  return unit.typeId.includes('scout');
}

/**
 * Insert a `(x, y, ...)` point entry into a spatial bucket map with `cellSize`.
 * @param {Map<string, object[]>} grid
 * @param {object} item
 * @param {number} cellSize
 */
function insertGridPoint(grid, item, cellSize) {
  const cx = Math.floor(item.x / cellSize);
  const cy = Math.floor(item.y / cellSize);
  const key = `${cx},${cy}`;
  let bucket = grid.get(key);
  if (!bucket) {
    bucket = [];
    grid.set(key, bucket);
  }
  bucket.push(item);
}

/**
 * Return true if any entry in `grid` matching `predicate` is within `radius` of `(x, y)`.
 * @param {Map<string, object[]>} grid
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {number} cellSize
 * @param {(item: object) => boolean} [predicate]
 * @returns {boolean}
 */
function hasGridMatchInRadius(grid, x, y, radius, cellSize, predicate) {
  if (!grid || grid.size === 0) return false;
  const r2 = radius * radius;
  const minCx = Math.floor((x - radius) / cellSize);
  const maxCx = Math.floor((x + radius) / cellSize);
  const minCy = Math.floor((y - radius) / cellSize);
  const maxCy = Math.floor((y + radius) / cellSize);

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cy = minCy; cy <= maxCy; cy++) {
      const bucket = grid.get(`${cx},${cy}`);
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const item = bucket[i];
        if (predicate && !predicate(item)) continue;
        const dx = x - item.x;
        const dy = y - item.y;
        if (dx * dx + dy * dy <= r2) return true;
      }
    }
  }
  return false;
}

/**
 * Return true if `unit` is within `SUPPLY_WAGON_RADIUS` (6.5 tiles) of any friendly
 * living `supply_wagon` unit (linear fallback for standalone `isUnitSupplied` calls).
 * @param {object} state
 * @param {object} unit
 * @returns {boolean}
 */
function isNearFriendlySupplyWagon(state, unit) {
  const units = state?.civUnits;
  if (!Array.isArray(units)) return false;

  const r2 = SUPPLY_WAGON_RADIUS * SUPPLY_WAGON_RADIUS;
  for (let i = 0; i < units.length; i++) {
    const other = units[i];
    if (
      !other ||
      other.factionId !== unit.factionId ||
      other.typeId !== 'supply_wagon' ||
      other.action === 'dead' ||
      other.insideBuildingId != null
    ) {
      continue;
    }
    const dx = unit.x - other.x;
    const dy = unit.y - other.y;
    if (dx * dx + dy * dy <= r2) {
      return true;
    }
  }
  return false;
}

/**
 * Determine whether `unit` currently has an active supply line.
 *
 * Returns `true` if the unit is:
 * 1. Inside friendly territory (`isTileOwnedBy`), OR
 * 2. Within 6.5 tiles of a friendly living `supply_wagon` unit, OR
 * 3. Within 12 tiles of a friendly completed Civic Center, Barracks, or Watchtower, OR
 * 4. Within 10 tiles of any Singularity station (`state.stations`) or depot (`state.depots`).
 *
 * @param {object} state
 * @param {object} unit
 * @returns {boolean}
 */
/**
 * Return true if `factionA` and `factionB` are the same faction or formally allied.
 * @param {object} state
 * @param {number|string} factionA
 * @param {number|string} factionB
 * @returns {boolean}
 */
function isFriendlyOrAllied(state, factionA, factionB) {
  if (factionA == null || factionB == null) return false;
  if (factionA === factionB) return true;
  const diplo = getDiplomacyState(state, factionA, factionB);
  return diplo === 'alliance' || diplo === 'allied';
}

/**
 * Resolve owning Civ-RTS factionId for a Singularity station or depot.
 * Defaults player/company infrastructure to faction 1.
 * @param {object} item
 * @returns {number|string}
 */
function resolveTransitOwnerFactionId(item) {
  if (!item) return 1;
  if (item.factionId != null) return item.factionId;
  if (item.ownerId == null && item.rivalId == null) return 1;
  const rawOwner = item.ownerId != null ? item.ownerId : item.rivalId;
  return `rival:${rawOwner}`;
}

/**
 * Return true if a spline node at `(x, y)` is usable as a friendly supply corridor
 * for `factionId` (owned by faction/ally or in non-hostile territory).
 * @param {object} state
 * @param {object} node
 * @param {number|string} factionId
 * @returns {boolean}
 */
function isSplineNodeFriendlyForSupply(state, node, factionId) {
  if (!node) return false;
  if (node.factionId != null) {
    return isFriendlyOrAllied(state, factionId, node.factionId);
  }
  const tileOwner = getTileOwner(state, Math.floor(node.x), Math.floor(node.y));
  if (!tileOwner) return true;
  if (isFriendlyOrAllied(state, factionId, tileOwner)) return true;
  return !areFactionsHostile(state, factionId, tileOwner);
}

export function isUnitSupplied(state, unit) {
  if (!state || !unit) return false;
  if (!Number.isFinite(unit.x) || !Number.isFinite(unit.y)) return true;

  // 1. Inside friendly or allied national territory.
  const tileOwner = getTileOwner(state, Math.floor(unit.x), Math.floor(unit.y));
  if (
    isTileOwnedBy(state, Math.floor(unit.x), Math.floor(unit.y), unit.factionId) ||
    (Boolean(tileOwner) && isFriendlyOrAllied(state, unit.factionId, tileOwner))
  ) {
    return true;
  }

  // 2. Within 6.5 tiles of a friendly living Supply Wagon (mobile supply hub).
  if (isNearFriendlySupplyWagon(state, unit)) {
    return true;
  }

  // 3. Within 12 tiles of a friendly or allied completed Civic Center, Barracks, or Watchtower.
  const bRadius2 = FRIENDLY_BUILDING_SUPPLY_RADIUS * FRIENDLY_BUILDING_SUPPLY_RADIUS;
  const buildings = state.civBuildings;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || !isFriendlyOrAllied(state, unit.factionId, b.factionId) || !b.completed || (Number(b.hp) || 0) <= 0) {
        continue;
      }
      if (!FRIENDLY_SUPPLY_BUILDINGS.has(b.typeId)) continue;
      const bx = (Number(b.x) || 0) + (Number(b.w) || 1) * 0.5;
      const by = (Number(b.y) || 0) + (Number(b.h) || 1) * 0.5;
      const dx = unit.x - bx;
      const dy = unit.y - by;
      if (dx * dx + dy * dy <= bRadius2) {
        return true;
      }
    }
  }

  // 4. Within 10 tiles of friendly/allied Singularity stations, depots, or spline road/rail nodes.
  const tRadius2 = TRANSIT_NODE_SUPPLY_RADIUS * TRANSIT_NODE_SUPPLY_RADIUS;

  const stations = state.stations;
  if (Array.isArray(stations)) {
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i];
      if (!st || !Number.isFinite(st.x) || !Number.isFinite(st.y)) continue;
      if (!isFriendlyOrAllied(state, unit.factionId, resolveTransitOwnerFactionId(st))) continue;
      const dx = unit.x - st.x;
      const dy = unit.y - st.y;
      if (dx * dx + dy * dy <= tRadius2) {
        return true;
      }
    }
  }

  const depots = state.depots;
  if (Array.isArray(depots)) {
    for (let i = 0; i < depots.length; i++) {
      const d = depots[i];
      if (!d || !Number.isFinite(d.x) || !Number.isFinite(d.y)) continue;
      if (!isFriendlyOrAllied(state, unit.factionId, resolveTransitOwnerFactionId(d))) continue;
      const dx = unit.x - d.x;
      const dy = unit.y - d.y;
      if (dx * dx + dy * dy <= tRadius2) {
        return true;
      }
    }
  }

  const splineNodes = state.splineNet?.nodes;
  if (Array.isArray(splineNodes)) {
    for (let i = 0; i < splineNodes.length; i++) {
      const n = splineNodes[i];
      if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      if (!isSplineNodeFriendlyForSupply(state, n, unit.factionId)) continue;
      const dx = unit.x - n.x;
      const dy = unit.y - n.y;
      if (dx * dx + dy * dy <= tRadius2) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Evaluate supply status, Versailles Supply Wagon healing, and enemy-territory
 * attrition for all alive units every 20 ticks (~1 second) in O(N) time by
 * pre-indexing supply wagons, supply buildings, transit nodes, and wonders once per tick.
 *
 * @param {object} state
 */
export function tickCivSupply(state) {
  if (!state || typeof state !== 'object') return;
  if ((Number(state.tick) || 0) % SUPPLY_TICK_INTERVAL !== 0) return;

  initCivState(state);

  const units = state.civUnits;
  const buildings = state.civBuildings;

  // Pre-index supply wagons into a spatial grid once per tick.
  const wagonGrid = new Map();
  let hasAnyWagon = false;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (
      u &&
      u.typeId === 'supply_wagon' &&
      u.action !== 'dead' &&
      u.insideBuildingId == null &&
      Number.isFinite(u.x) &&
      Number.isFinite(u.y)
    ) {
      insertGridPoint(wagonGrid, u, SUPPLY_GRID_CELL);
      hasAnyWagon = true;
    }
  }

  // Pre-index completed supply buildings (spatial grid) + Versailles & Colosseum wonder Sets.
  const supplyBuildingGrid = new Map();
  const versaillesFactions = new Set();
  const colosseumFactions = new Set();

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !b.completed || (Number(b.hp) || 0) <= 0) continue;
    if (b.typeId === 'wonder_versailles') {
      versaillesFactions.add(b.factionId);
    } else if (b.typeId === 'wonder_colosseum') {
      colosseumFactions.add(b.factionId);
    }
    if (FRIENDLY_SUPPLY_BUILDINGS.has(b.typeId)) {
      insertGridPoint(
        supplyBuildingGrid,
        {
          factionId: b.factionId,
          x: (Number(b.x) || 0) + (Number(b.w) || 1) * 0.5,
          y: (Number(b.y) || 0) + (Number(b.h) || 1) * 0.5,
        },
        SUPPLY_GRID_CELL,
      );
    }
  }

  // Pre-index Singularity stations, depots, and spline road/rail nodes into spatial grids.
  const transitGrid = new Map();
  const stations = state.stations;
  if (Array.isArray(stations)) {
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i];
      if (st && Number.isFinite(st.x) && Number.isFinite(st.y)) {
        insertGridPoint(
          transitGrid,
          { x: st.x, y: st.y, factionId: resolveTransitOwnerFactionId(st), isSplineNode: false },
          SUPPLY_GRID_CELL,
        );
      }
    }
  }
  const depots = state.depots;
  if (Array.isArray(depots)) {
    for (let i = 0; i < depots.length; i++) {
      const d = depots[i];
      if (d && Number.isFinite(d.x) && Number.isFinite(d.y)) {
        insertGridPoint(
          transitGrid,
          { x: d.x, y: d.y, factionId: resolveTransitOwnerFactionId(d), isSplineNode: false },
          SUPPLY_GRID_CELL,
        );
      }
    }
  }
  const splineNodes = state.splineNet?.nodes;
  if (Array.isArray(splineNodes)) {
    for (let i = 0; i < splineNodes.length; i++) {
      const n = splineNodes[i];
      if (n && Number.isFinite(n.x) && Number.isFinite(n.y)) {
        insertGridPoint(
          transitGrid,
          { x: n.x, y: n.y, factionId: n.factionId ?? null, isSplineNode: true },
          SUPPLY_GRID_CELL,
        );
      }
    }
  }

  // 1. Versailles healing aura from friendly supply wagons to nearby friendly land units.
  if (hasAnyWagon && versaillesFactions.size > 0) {
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.action === 'dead' || u.insideBuildingId != null) continue;
      if (!versaillesFactions.has(u.factionId)) continue;
      if (resolveUnitDomain(u) !== 'land') continue;
      const maxHp = Number(u.maxHp) || 0;
      if (maxHp <= 0 || (Number(u.hp) || 0) >= maxHp) continue;

      if (
        hasGridMatchInRadius(
          wagonGrid,
          u.x,
          u.y,
          SUPPLY_WAGON_RADIUS,
          SUPPLY_GRID_CELL,
          (w) => w.factionId === u.factionId,
        )
      ) {
        const prevHp = Number(u.hp) || 0;
        const nextHp = Math.min(maxHp, prevHp + VERSAILLES_HEAL_PER_SEC);
        u.hp = nextHp;
        if (nextHp > prevHp) {
          recordWarHeal(state, u.factionId, nextHp - prevHp);
        }
      }
    }
  }

  // 2. O(N) Supply status update and enemy-territory attrition for military units.
  const attritionBlockedByFaction = new Map();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.role === 'civilian' || u.action === 'dead') continue;

    let supplied = false;
    let suppliedByWagon = false;
    const tileOwnerAtUnit =
      Number.isFinite(u.x) && Number.isFinite(u.y)
        ? getTileOwner(state, Math.floor(u.x), Math.floor(u.y))
        : null;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) {
      supplied = true;
    } else if (
      isTileOwnedBy(state, Math.floor(u.x), Math.floor(u.y), u.factionId) ||
      (Boolean(tileOwnerAtUnit) && isFriendlyOrAllied(state, u.factionId, tileOwnerAtUnit))
    ) {
      supplied = true;
    } else if (
      hasAnyWagon &&
      hasGridMatchInRadius(
        wagonGrid,
        u.x,
        u.y,
        SUPPLY_WAGON_RADIUS,
        SUPPLY_GRID_CELL,
        (w) => isFriendlyOrAllied(state, u.factionId, w.factionId),
      )
    ) {
      supplied = true;
      suppliedByWagon = true;
    } else if (
      supplyBuildingGrid.size > 0 &&
      hasGridMatchInRadius(
        supplyBuildingGrid,
        u.x,
        u.y,
        FRIENDLY_BUILDING_SUPPLY_RADIUS,
        SUPPLY_GRID_CELL,
        (b) => isFriendlyOrAllied(state, u.factionId, b.factionId),
      )
    ) {
      supplied = true;
    } else if (
      transitGrid.size > 0 &&
      hasGridMatchInRadius(
        transitGrid,
        u.x,
        u.y,
        TRANSIT_NODE_SUPPLY_RADIUS,
        SUPPLY_GRID_CELL,
        (item) =>
          item.isSplineNode
            ? isSplineNodeFriendlyForSupply(state, item, u.factionId)
            : isFriendlyOrAllied(state, u.factionId, item.factionId),
      )
    ) {
      supplied = true;
    }

    if (
      suppliedByWagon &&
      resolveUnitDomain(u) === 'land' &&
      !isAttritionImmune(u) &&
      u.insideBuildingId == null &&
      u.action !== 'riding'
    ) {
      attritionBlockedByFaction.set(
        u.factionId,
        (attritionBlockedByFaction.get(u.factionId) || 0) + 1,
      );
    }

    u.supplied = supplied;

    if (
      !supplied &&
      resolveUnitDomain(u) === 'land' &&
      !isAttritionImmune(u) &&
      u.insideBuildingId == null &&
      u.action !== 'riding'
    ) {
      const tileOwner = tileOwnerAtUnit;
      if (tileOwner && tileOwner !== u.factionId && areFactionsHostile(state, u.factionId, tileOwner)) {
        const mult = colosseumFactions.has(tileOwner) ? COLOSSEUM_ATTRITION_MULT : 1.0;
        u.hp = Math.max(1, (Number(u.hp) || 1) - ENEMY_ATTRITION_PER_SEC * mult);
      }
    }
  }

  for (const [factionId, count] of attritionBlockedByFaction) {
    recordWarAttritionBlocked(state, factionId, count);
  }
}

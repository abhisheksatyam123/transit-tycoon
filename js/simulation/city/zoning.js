/**
 * Deterministic R/C/I Zone Painting & Scaled Auto-Development Engine.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 */
import { getTile, inBounds, neighbours, markTileDirty } from '../world/map.js';
import { makeRng } from '../core/rng.js';
import { objectBlocks } from '../transport/build/trackRules.js';
import { placeCityBuilding } from './cityBuildings.js';
import { getSetting } from '../core/settings.js';
import { computeRciDemand } from './cityDemand.js';
import { computeCityHappiness } from './cityServices.js';
import { isTownAutoEvolutionBlocked } from '../progression/techTree.js';
import { tileHasSpecialInfra } from './towns.js';

/** Valid zone categories: Residential, Commercial, Industrial/Office. */
export const ZONE_TYPES = ['R', 'C', 'I'];

const R_2X2_POOL = ['highrise_res', 'courtyard_apts', 'penthouse_condo'];
const R_2X1_POOL = ['midrise_apts', 'duplex_homes'];
const R_1X1_POOL = ['cottage', 'suburban_villa', 'townhouse'];

const C_2X1_POOL = ['retail_strip'];
const C_1X1_POOL = ['corner_shop', 'bakery_cafe'];

const I_2X2_POOL = ['food_plant', 'electronics_fab', 'office_block'];
const I_2X1_POOL = ['greenhouse_farm'];
const I_1X1_POOL = ['auto_workshop'];

/** Deterministically select one entry from a non-empty pool using `rng`. */
function pickFrom(pool, rng) {
  return pool.length === 1 ? pool[0] : pool[rng.int(0, pool.length - 1)];
}

/** True when a tile is valid buildable land eligible for zoning. */
function isZoneableLand(tile) {
  if (!tile) return false;
  if (tile.terrain === 'water') return false;
  if (tile.road || tile.rail) return false;
  if (tile.building) return false;
  if (objectBlocks(tile)) return false;
  if (tileHasSpecialInfra(tile)) return false;
  return true;
}

/**
 * Paint or clear a rectangular zone region on buildable land tiles.
 * Skips water, roads, rails, existing buildings, and blocking objects.
 * Pass `zoneType = null` to clear zones within the rectangle.
 *
 * @param {object} state game state containing `map`
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {'R'|'C'|'I'|null} zoneType
 * @returns {{ok:boolean, painted:number, noRoad:number, zoneType:'R'|'C'|'I'|null, error?:string}}
 *   `noRoad` counts painted tiles with no orthogonally adjacent road (0 when clearing).
 */
export function paintZoneRect(state, x0, y0, x1, y1, zoneType) {
  if (zoneType !== null && !ZONE_TYPES.includes(zoneType)) {
    return { ok: false, painted: 0, noRoad: 0, zoneType, error: 'Invalid zone type' };
  }
  const map = state && state.map;
  if (!map || !map.tiles) {
    return { ok: false, painted: 0, noRoad: 0, zoneType, error: 'Missing map' };
  }

  const ax = Math.max(0, Math.min(Math.trunc(x0), Math.trunc(x1)));
  const bx = Math.min(map.width - 1, Math.max(Math.trunc(x0), Math.trunc(x1)));
  const ay = Math.max(0, Math.min(Math.trunc(y0), Math.trunc(y1)));
  const by = Math.min(map.height - 1, Math.max(Math.trunc(y0), Math.trunc(y1)));

  let painted = 0;
  let noRoad = 0;
  for (let y = ay; y <= by; y++) {
    for (let x = ax; x <= bx; x++) {
      if (!inBounds(map, x, y)) continue;
      const tile = getTile(map, x, y);
      if (!tile) continue;
      if (zoneType === null) {
        if (tile.zone !== undefined) {
          delete tile.zone;
          markTileDirty(map, x, y);
          painted++;
        }
      } else {
        if (!isZoneableLand(tile)) continue;
        if (tile.zone !== zoneType) {
          tile.zone = zoneType;
          markTileDirty(map, x, y);
        }
        painted++;
        if (!hasAdjacentRoad(map, x, y)) noRoad++;
      }
    }
  }

  return { ok: true, painted, noRoad, zoneType };
}

/**
 * Count tiles currently zoned as R, C, and I across the map.
 *
 * @param {object} state game state containing `map`
 * @returns {{R:number, C:number, I:number}}
 */
export function getZoneSummary(state) {
  const counts = { R: 0, C: 0, I: 0 };
  const tiles = state && state.map && state.map.tiles;
  if (!tiles) return counts;
  for (let i = 0; i < tiles.length; i++) {
    const z = tiles[i] && tiles[i].zone;
    if (z === 'R') counts.R++;
    else if (z === 'C') counts.C++;
    else if (z === 'I') counts.I++;
  }
  return counts;
}

/** True when (x, y) is an undeveloped buildable tile with the given zone. */
function isAvailableZonedTile(map, x, y, zone) {
  const tile = getTile(map, x, y);
  if (!tile || tile.zone !== zone) return false;
  return isZoneableLand(tile);
}

/** True when (x, y) is orthogonally adjacent to at least one road tile. */
function hasAdjacentRoad(map, x, y) {
  const nb = neighbours(map, x, y);
  for (let i = 0; i < nb.length; i++) {
    if (nb[i].tile && nb[i].tile.road) return true;
  }
  return false;
}

/**
 * True when a `w x h` rectangle anchored at `(ax, ay)` consists entirely of
 * available land tiles with `zone`, gentle slope (height diff <= 1), and
 * at least one perimeter tile adjacent to a road.
 */
function canDevelopBlock(map, ax, ay, w, h, zone) {
  let minH = Infinity;
  let maxH = -Infinity;
  let roadAccess = false;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const px = ax + dx;
      const py = ay + dy;
      if (!isAvailableZonedTile(map, px, py, zone)) return false;
      const t = getTile(map, px, py);
      const th = typeof t.height === 'number' ? t.height : 0;
      if (th < minH) minH = th;
      if (th > maxH) maxH = th;
      if (!roadAccess && hasAdjacentRoad(map, px, py)) roadAccess = true;
    }
  }
  if (maxH - minH > 1) return false;
  return roadAccess;
}

/**
 * Find an anchor `(ax, ay)` for a `w x h` block covering `(x, y)` that passes `canDevelopBlock`.
 * Anchor search order is deterministic based on `rng`.
 */
function findBlockAnchor(map, x, y, w, h, zone, rng) {
  const anchors = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      anchors.push([x - dx, y - dy]);
    }
  }
  for (let i = anchors.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const tmp = anchors[i];
    anchors[i] = anchors[j];
    anchors[j] = tmp;
  }
  for (let i = 0; i < anchors.length; i++) {
    const [ax, ay] = anchors[i];
    if (canDevelopBlock(map, ax, ay, w, h, zone)) return { x: ax, y: ay };
  }
  return null;
}

/** Attempt to place a building for a zoned candidate tile `(x, y)`. */
function tryDevelopCandidate(state, x, y, zone, rng) {
  const map = state.map;

  if (zone === 'R') {
    // Prefer 2x2 residential tower/apartments/condos if a 2x2 R block is available
    const a22 = findBlockAnchor(map, x, y, 2, 2, 'R', rng);
    if (a22) {
      const id22 = pickFrom(R_2X2_POOL, rng);
      const res = placeCityBuilding(state, null, id22, a22.x, a22.y, 0, { free: true, staged: true });
      if (res.ok) return res;
    }
    // Next try 2x1 / 1x2 mid-rise apartments or twin duplexes
    const rots = rng.chance(0.5) ? [0, 1] : [1, 0];
    for (let i = 0; i < rots.length; i++) {
      const rot = rots[i];
      const w = rot === 1 ? 1 : 2;
      const h = rot === 1 ? 2 : 1;
      const a21 = findBlockAnchor(map, x, y, w, h, 'R', rng);
      if (a21) {
        const id21 = pickFrom(R_2X1_POOL, rng);
        const res = placeCityBuilding(state, null, id21, a21.x, a21.y, rot, { free: true, staged: true });
        if (res.ok) return res;
      }
    }
    // Fall back to 1x1 residential lot
    const id1 = pickFrom(R_1X1_POOL, rng);
    return placeCityBuilding(state, null, id1, x, y, 0, { free: true, staged: true });
  }

  if (zone === 'C') {
    // Prefer 2x1 / 1x2 commercial strip
    const rots = rng.chance(0.5) ? [0, 1] : [1, 0];
    for (let i = 0; i < rots.length; i++) {
      const rot = rots[i];
      const w = rot === 1 ? 1 : 2;
      const h = rot === 1 ? 2 : 1;
      const a21 = findBlockAnchor(map, x, y, w, h, 'C', rng);
      if (a21) {
        const id21 = pickFrom(C_2X1_POOL, rng);
        const res = placeCityBuilding(state, null, id21, a21.x, a21.y, rot, { free: true, staged: true });
        if (res.ok) return res;
      }
    }
    // Fall back to 1x1 commercial lot
    const id1 = pickFrom(C_1X1_POOL, rng);
    return placeCityBuilding(state, null, id1, x, y, 0, { free: true, staged: true });
  }

  if (zone === 'I') {
    // Prefer 2x2 industrial/tech/office block
    const a22 = findBlockAnchor(map, x, y, 2, 2, 'I', rng);
    if (a22) {
      const id22 = pickFrom(I_2X2_POOL, rng);
      const res = placeCityBuilding(state, null, id22, a22.x, a22.y, 0, { free: true, staged: true });
      if (res.ok) return res;
    }
    // Next try 2x1 / 1x2 urban greenhouse
    const rots = rng.chance(0.5) ? [0, 1] : [1, 0];
    for (let i = 0; i < rots.length; i++) {
      const rot = rots[i];
      const w = rot === 1 ? 1 : 2;
      const h = rot === 1 ? 2 : 1;
      const a21 = findBlockAnchor(map, x, y, w, h, 'I', rng);
      if (a21) {
        const id21 = pickFrom(I_2X1_POOL, rng);
        const res = placeCityBuilding(state, null, id21, a21.x, a21.y, rot, { free: true, staged: true });
        if (res.ok) return res;
      }
    }
    // Fall back to 1x1 industrial workshop
    const id1 = pickFrom(I_1X1_POOL, rng);
    return placeCityBuilding(state, null, id1, x, y, 0, { free: true, staged: true });
  }

  return { ok: false };
}

/**
 * Deterministic zoning auto-development tick.
 * Runs every 48 ticks (`state.tick % 48 === 0`), seeded from `state.seed + state.tick`.
 * Develops at most 2 new staged buildings per cycle on road-adjacent zoned blocks.
 *
 * @param {object} state game state
 * @returns {{developed:number, buildings:object[]}}
 */
export function tickZoning(state) {
  if (!state || !state.map || !state.map.tiles) return { developed: 0, buildings: [] };
  if (isTownAutoEvolutionBlocked(state)) return { developed: 0, buildings: [] };
  const tick = Math.trunc(Number(state.tick) || 0);
  if (tick % 48 !== 0) return { developed: 0, buildings: [] };

  const map = state.map;
  const candidates = [];
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const tile = map.tiles[y * map.width + x];
      if (!tile || !tile.zone) continue;
      if (!ZONE_TYPES.includes(tile.zone)) continue;
      if (!isZoneableLand(tile)) continue;
      if (!hasAdjacentRoad(map, x, y)) continue;
      candidates.push({ x, y, zone: tile.zone });
    }
  }

  if (candidates.length === 0) return { developed: 0, buildings: [] };

  const seedNum = Number(state.seed);
  const seedKey = Number.isFinite(seedNum) ? (seedNum + tick) : `${state.seed ?? 0}:${tick}`;
  const rng = makeRng(seedKey);

  // Deterministic Fisher-Yates shuffle
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const tmp = candidates[i];
    candidates[i] = candidates[j];
    candidates[j] = tmp;
  }

  // opt-in R/C/I demand (cityDemand.js): a zone type develops only while its demand is positive. Recomputed after
  // each building so one cycle cannot overshoot. Off: every zone develops as before.
  const demandOn = !!getSetting(state, 'rciDemand');
  const happiness = demandOn ? computeCityHappiness(state).overall : 50;
  let demand = demandOn ? computeRciDemand(state, { happiness }) : null;

  const maxPerCycle = 2;
  const buildings = [];
  for (let i = 0; i < candidates.length && buildings.length < maxPerCycle; i++) {
    const c = candidates[i];
    if (demand && !(demand[c.zone] > 0)) continue;
    if (!isAvailableZonedTile(map, c.x, c.y, c.zone)) continue;
    const res = tryDevelopCandidate(state, c.x, c.y, c.zone, rng);
    if (res && res.ok && res.building) {
      buildings.push(res.building);
      if (demand) demand = computeRciDemand(state, { happiness });
    }
  }

  return { developed: buildings.length, buildings };
}

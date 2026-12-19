/**
 * Pure Civ+RTS continuous-space steering module: line-of-sight checks,
 * greedy string-pulling path smoothing, and O(N) spatial-hashed local separation steering.
 *
 * Layer 3 of the Hybrid World Architecture.
 * Zero DOM, zero `performance.now`, zero UI/renderer imports, zero circular imports.
 */

import { queryUnitsInRadius, rebuildCivSpatialHash } from './civSpatialHash.js';
import { hasSplineBridgeAt } from './splineNet.js';

const LOS_SAMPLE_STEP = 0.45;
const DEFAULT_SEP_RADIUS = 0.85;
const SEPARATION_CELL_SIZE = Math.max(2.5, DEFAULT_SEP_RADIUS * 2);
const SEPARATION_NUDGE_SCALE = 0.04;

// Units working at a spot are not pushed: separation nudged gatherers out of GATHER_RANGE (civGathering.js), they
// stepped back in, got nudged again, and twitched back and forth for as long as they worked.
const SKIP_SEPARATION_ACTIONS = new Set([
  'dead',
  'riding',
  'sleep',
  'wait_transit',
  'chop',
  'forage',
  'mine',
  'build',
]);

/**
 * Determine the traversal domain of a unit ('land' | 'naval' | 'air').
 * @param {object} unit
 * @returns {'land'|'naval'|'air'}
 */
function resolveUnitDomain(unit) {
  if (!unit) return 'land';
  if (unit.role === 'air_ai' || unit.isAir) return 'air';
  if (unit.role === 'naval' || unit.isNaval) return 'naval';
  return 'land';
}

/**
 * Check whether world coordinate `(x, y)` lies on passable terrain for `domain`.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {'land'|'naval'|'air'} domain
 * @returns {boolean}
 */
function isTerrainPassable(state, x, y, domain) {
  if (domain === 'air') return true;
  const map = state?.map;
  if (!map || !Array.isArray(map.tiles)) return true;

  const width = Number(map.width) || 0;
  const height = Number(map.height) || 0;
  if (width <= 0 || height <= 0) return true;

  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;

  const tile = map.tiles[ty * width + tx];
  if (!tile) return false;
  const isWater = Boolean(tile.isWater || tile.terrain === 'water' || tile.terrain === 'river' || tile.terrain === 'deep_water' || tile.terrain === 'ocean' || tile.terrain === 'sea' || tile.terrain === 'canal');
  if (domain === 'naval') return isWater;
  return !isWater || hasSplineBridgeAt(state, x, y);
}

function wetTileAt(map, tx, ty) {
  const width = Number(map.width) || 0;
  const height = Number(map.height) || 0;
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return true;
  const t = map.tiles[ty * width + tx];
  if (!t) return true;
  return Boolean(t.isWater || t.terrain === 'water' || t.terrain === 'river' || t.terrain === 'deep_water' || t.terrain === 'ocean' || t.terrain === 'sea' || t.terrain === 'canal');
}

/**
 * Renderer draws tile centres at INTEGER coordinates (iso.js tileToScreen; terrain tile diamond
 * spans t-0.5..t+0.5) while the sim keys tiles by Math.floor, so a unit at (tx+0.5, ty+0.5) is
 * painted on a tile corner. A land unit's feet/shadow are only safe if the floor tile, the visual
 * (rounded) tile and +-0.25 probes around it are all dry. Bridged tiles are exempt.
 * @returns {boolean}
 */
export function isLandFootDry(state, x, y) {
  const map = state?.map;
  if (!map || !Array.isArray(map.tiles)) return true;
  const offs = [[0, 0], [0.25, 0.25], [-0.25, 0.25], [0.25, -0.25], [-0.25, -0.25]];
  for (const [ox, oy] of offs) {
    const px = x + ox;
    const py = y + oy;
    if (wetTileAt(map, Math.floor(px), Math.floor(py)) || wetTileAt(map, Math.round(px), Math.round(py))) {
      if (!hasSplineBridgeAt(state, px, py)) return false;
    }
  }
  return true;
}

/**
 * Return true if point `(x, y)` falls inside a building's axis-aligned footprint.
 * @param {number} x
 * @param {number} y
 * @param {object} b
 * @returns {boolean}
 */
function pointInBuilding(x, y, b) {
  const bx = Number(b.x) || 0;
  const by = Number(b.y) || 0;
  const bw = Number(b.w) || 1;
  const bh = Number(b.h) || 1;
  return x >= bx && x <= bx + bw && y >= by && y <= by + bh;
}

/**
 * Check whether a straight continuous line segment from `(x0, y0)` to `(x1, y1)` is
 * unobstructed for the given movement `domain` (`'land'`, `'naval'`, or `'air'`).
 *
 * Samples along the segment at 0.45-tile intervals, verifying `state.map` terrain
 * passability (`water` blocks `'land'`, non-water blocks `'naval'`, `'air'` always true)
 * and completed `state.civBuildings` footprints (ignoring buildings containing the
 * start or goal point).
 *
 * @param {object} state
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {'land'|'naval'|'air'} [domain='land']
 * @returns {boolean}
 */
export function hasLineOfSight(state, x0, y0, x1, y1, domain = 'land') {
  if (domain === 'air') return true;
  if (
    !Number.isFinite(x0) ||
    !Number.isFinite(y0) ||
    !Number.isFinite(x1) ||
    !Number.isFinite(y1)
  ) {
    return false;
  }

  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);

  if (dist < 1e-6) {
    return isTerrainPassable(state, x0, y0, domain);
  }

  const obstacles = [];
  const buildings = state?.civBuildings;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || !b.completed || (Number(b.hp) || 0) <= 0) continue;
      if (pointInBuilding(x0, y0, b) || pointInBuilding(x1, y1, b)) continue;
      obstacles.push(b);
    }
  }

  const steps = Math.max(1, Math.ceil(dist / LOS_SAMPLE_STEP));
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;

    if (!isTerrainPassable(state, px, py, domain)) {
      return false;
    }

    if (s < steps && obstacles.length > 0) {
      for (let i = 0; i < obstacles.length; i++) {
        if (pointInBuilding(px, py, obstacles[i])) {
          return false;
        }
      }
    }
  }

  return true;
}

/**
 * Perform greedy string-pulling (line-of-sight path smoothing) on a sequence of
 * grid waypoints so units walk in crisp, natural continuous lines at arbitrary angles
 * rather than stair-stepping along 8-way tile centers.
 *
 * @param {object} state
 * @param {number} startX
 * @param {number} startY
 * @param {Array<{ x: number, y: number }>} waypoints
 * @param {'land'|'naval'|'air'} [domain='land']
 * @returns {Array<{ x: number, y: number }>}
 */
export function smoothUnitPath(state, startX, startY, waypoints, domain = 'land') {
  if (!Array.isArray(waypoints) || waypoints.length === 0) return [];
  if (waypoints.length === 1) return [{ x: waypoints[0].x, y: waypoints[0].y }];
  if (domain === 'air') {
    const last = waypoints[waypoints.length - 1];
    return [{ x: last.x, y: last.y }];
  }

  const smoothed = [];
  let anchorX = Number.isFinite(startX) ? startX : waypoints[0].x;
  let anchorY = Number.isFinite(startY) ? startY : waypoints[0].y;
  let cursor = 0;

  while (cursor < waypoints.length) {
    let farthest = cursor;
    for (let j = waypoints.length - 1; j > cursor; j--) {
      const wp = waypoints[j];
      if (!wp || !Number.isFinite(wp.x) || !Number.isFinite(wp.y)) continue;
      if (hasLineOfSight(state, anchorX, anchorY, wp.x, wp.y, domain)) {
        farthest = j;
        break;
      }
    }

    const chosen = waypoints[farthest];
    smoothed.push({ x: chosen.x, y: chosen.y });
    anchorX = chosen.x;
    anchorY = chosen.y;
    cursor = farthest + 1;
  }

  return smoothed;
}

/**
 * Compute a smooth inverse-distance local separation (repulsion) vector `(sx, sy)`
 * for `unit` against nearby active units in `spatialHash`, clamped to max magnitude `1.0`.
 *
 * @param {object} unit
 * @param {{ cellSize: number, buckets: Map<string, object[]> }|null|undefined} spatialHash
 * @param {number} [sepRadius=0.85]
 * @returns {{ sx: number, sy: number }}
 */
export function computeSeparationVector(unit, spatialHash, sepRadius = DEFAULT_SEP_RADIUS) {
  if (
    !unit ||
    !Number.isFinite(unit.x) ||
    !Number.isFinite(unit.y) ||
    !spatialHash ||
    !(spatialHash.buckets instanceof Map) ||
    !Number.isFinite(sepRadius) ||
    sepRadius <= 0
  ) {
    return { sx: 0, sy: 0 };
  }

  const cs = Number(spatialHash.cellSize) > 0 ? Number(spatialHash.cellSize) : SEPARATION_CELL_SIZE;
  const r2 = sepRadius * sepRadius;
  const minCx = Math.floor((unit.x - sepRadius) / cs);
  const maxCx = Math.floor((unit.x + sepRadius) / cs);
  const minCy = Math.floor((unit.y - sepRadius) / cs);
  const maxCy = Math.floor((unit.y + sepRadius) / cs);

  let sx = 0;
  let sy = 0;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cy = minCy; cy <= maxCy; cy++) {
      const bucket = spatialHash.buckets.get(`${cx},${cy}`);
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const other = bucket[i];
        if (
          !other ||
          other.id === unit.id ||
          SKIP_SEPARATION_ACTIONS.has(other.action) ||
          other.insideBuildingId != null
        ) {
          continue;
        }
        const dx = unit.x - other.x;
        const dy = unit.y - other.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r2) continue;

        if (d2 < 1e-8) {
          const angle = (((Number(unit.id) || 0) * 1.61803398875) % 1) * Math.PI * 2;
          sx += Math.cos(angle);
          sy += Math.sin(angle);
        } else {
          const dist = Math.sqrt(d2);
          const weight = (sepRadius - dist) / sepRadius;
          sx += (dx / dist) * weight;
          sy += (dy / dist) * weight;
        }
      }
    }
  }

  const mag = Math.hypot(sx, sy);
  if (mag > 1.0) {
    sx /= mag;
    sy /= mag;
  }

  return { sx, sy };
}

/**
 * Obtain a fine-grained spatial hash (cellSize = max(2.5, sepRadius * 2)) for O(N)
 * separation steering without dense-cell quadratic blowup.
 * @param {object} state
 * @param {{ cellSize: number, buckets: Map<string, object[]> }|null|undefined} spatialHash
 * @returns {{ cellSize: number, buckets: Map<string, object[]> }}
 */
function resolveSeparationHash(state, spatialHash) {
  if (
    spatialHash &&
    spatialHash.buckets instanceof Map &&
    Number(spatialHash.cellSize) > 0 &&
    Number(spatialHash.cellSize) <= SEPARATION_CELL_SIZE + 0.5
  ) {
    return spatialHash;
  }

  if (!state._civSepSpatialHash || !(state._civSepSpatialHash.buckets instanceof Map)) {
    Object.defineProperty(state, '_civSepSpatialHash', {
      value: { cellSize: SEPARATION_CELL_SIZE, buckets: new Map() },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  return rebuildCivSpatialHash(state._civSepSpatialHash, state.civUnits);
}

/**
 * Apply a lightweight continuous local-separation nudge pass across all active
 * moving/fighting units (excluding `dead`, `riding`, `sleep`, `wait_transit`, and
 * units inside buildings), keeping land units off water tiles and naval units on water.
 * Uses a fine-grained spatial hash (`cellSize = max(2.5, radius * 2)`) for O(N) scaling.
 *
 * @param {object} state
 * @param {{ cellSize: number, buckets: Map<string, object[]> }|null|undefined} spatialHash
 * @returns {number} Number of units nudged.
 */
export function applyLocalSeparationPass(state, spatialHash) {
  if (!state || !Array.isArray(state.civUnits) || state.civUnits.length === 0) return 0;

  const sepHash = resolveSeparationHash(state, spatialHash);
  let nudged = 0;
  const units = state.civUnits;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || SKIP_SEPARATION_ACTIONS.has(u.action) || u.insideBuildingId != null) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;

    const { sx, sy } = computeSeparationVector(u, sepHash, DEFAULT_SEP_RADIUS);
    if (sx === 0 && sy === 0) continue;

    const domain = resolveUnitDomain(u);
    const nx = u.x + sx * SEPARATION_NUDGE_SCALE;
    const ny = u.y + sy * SEPARATION_NUDGE_SCALE;

    const canStep = (px, py) => {
      if (!isTerrainPassable(state, px, py, domain)) return false;
      if (domain === 'air') return true;
      const bldgs = state.civBuildings;
      if (Array.isArray(bldgs)) {
        for (let bIdx = 0; bIdx < bldgs.length; bIdx++) {
          const b = bldgs[bIdx];
          if (!b || (Number(b.hp) || 0) <= 0) continue;
          if (pointInBuilding(px, py, b)) return false;
        }
      }
      return true;
    };

    if (canStep(nx, ny)) {
      u.x = nx;
      u.y = ny;
      nudged++;
    } else if (canStep(nx, u.y)) {
      u.x = nx;
      nudged++;
    } else if (canStep(u.x, ny)) {
      u.y = ny;
      nudged++;
    }
  }

  return nudged;
}

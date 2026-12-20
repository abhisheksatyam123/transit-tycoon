/**
 * Pure Civ+RTS continuous-space steering module: line-of-sight checks,
 * greedy string-pulling path smoothing, and O(N) spatial-hashed local separation steering.
 *
 * Layer 3 of the Hybrid World Architecture.
 * Zero DOM, zero `performance.now`, zero UI/renderer imports, zero circular imports.
 */

import { cellKey, queryUnitsInRadius, rebuildCivSpatialHash } from './civSpatialHash.js';
import { hasSplineBridgeAt } from './splineNet.js';

const LOS_SAMPLE_STEP = 0.45;
const DEFAULT_SEP_RADIUS = 0.92;
const HARD_MIN_DIST = 0.62;
// Conservative squared-distance rejection threshold for the pass-2 Math.hypot check.
// Only pairs safely beyond HARD_MIN_DIST skip Math.hypot; borderline pairs still run the
// original Math.hypot/`>=` comparison so results stay bit-for-bit identical.
const HARD_MIN_DIST_SQ_SAFE = HARD_MIN_DIST * HARD_MIN_DIST * (1 + 1e-6);
const GATHER_CLAMP_RANGE = 0.91; // stays safely inside civGathering GATHER_RANGE (0.95) so gatherers never twitch
const SEPARATION_CELL_SIZE = Math.max(2.5, DEFAULT_SEP_RADIUS * 2);
const SEPARATION_NUDGE_SCALE = 0.09;

// Non-physical / hidden unit states never participate in collision or separation.
// Direct string comparisons beat Set.has in the per-neighbour separation loops.
function isInactiveSeparationAction(action) {
  return action === 'dead' || action === 'riding' || action === 'sleep' || action === 'wait_transit';
}

// Working units stay anchored inside GATHER_RANGE/BUILD_RANGE while still separating from each other
// and acting as solid obstacles for walking units so nobody merges onto the same spot.
function isWorkAction(action) {
  return action === 'chop' || action === 'forage' || action === 'mine' || action === 'build';
}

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
  const fx = Math.floor(x), fy = Math.floor(y);
  const rx = Math.round(x), ry = Math.round(y);
  let wet = wetTileAt(map, fx, fy) || wetTileAt(map, rx, ry);
  if (wet) {
    // only the wet tiles can lack a bridge; test the 5 probe points against those two tiles
    const offs = [[0, 0], [0.25, 0.25], [-0.25, 0.25], [0.25, -0.25], [-0.25, -0.25]];
    for (const [ox, oy] of offs) {
      const px = x + ox, py = y + oy;
      const onWet = (Math.floor(px) === fx && Math.floor(py) === fy) || (Math.floor(px) === rx && Math.floor(py) === ry) ||
        (Math.round(px) === fx && Math.round(py) === fy) || (Math.round(px) === rx && Math.round(py) === ry);
      if (onWet && !hasSplineBridgeAt(state, px, py)) return false;
    }
    return true;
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
 * Out-param form of computeSeparationVector(): writes the clamped separation vector into `out`.
 * @param {object} unit
 * @param {{ cellSize: number, buckets: Map<string, object[]> }|null|undefined} spatialHash
 * @param {number} sepRadius
 * @param {{ sx: number, sy: number }} out
 * @returns {{ sx: number, sy: number }}
 */
function separationVectorInto(unit, spatialHash, sepRadius, out) {
  if (
    !unit ||
    !Number.isFinite(unit.x) ||
    !Number.isFinite(unit.y) ||
    !spatialHash ||
    !(spatialHash.buckets instanceof Map) ||
    !Number.isFinite(sepRadius) ||
    sepRadius <= 0
  ) {
    out.sx = 0;
    out.sy = 0;
    return out;
  }

  const cs = Number(spatialHash.cellSize) > 0 ? Number(spatialHash.cellSize) : SEPARATION_CELL_SIZE;
  const r2 = sepRadius * sepRadius;
  const ux = unit.x;
  const uy = unit.y;
  const uid = unit.id;
  const minCx = Math.floor((ux - sepRadius) / cs);
  const maxCx = Math.floor((ux + sepRadius) / cs);
  const minCy = Math.floor((uy - sepRadius) / cs);
  const maxCy = Math.floor((uy + sepRadius) / cs);

  let sx = 0;
  let sy = 0;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cy = minCy; cy <= maxCy; cy++) {
      const bucket = spatialHash.buckets.get(cellKey(cx, cy));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const other = bucket[i];
        if (
          !other ||
          other.id === uid ||
          isInactiveSeparationAction(other.action) ||
          other.insideBuildingId != null
        ) {
          continue;
        }
        const dx = ux - other.x;
        const dy = uy - other.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r2) continue;

        if (d2 < 1e-8) {
          const angle = (((Number(uid) || 0) * 1.61803398875) % 1) * Math.PI * 2;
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

  out.sx = sx;
  out.sy = sy;
  return out;
}

/**
 * Compute a smooth inverse-distance local separation (repulsion) vector `(sx, sy)`
 * for `unit` against nearby active units in `spatialHash`, clamped to max magnitude `1.0`.
 *
 * @param {object} unit
 * @param {{ cellSize: number, buckets: Map<string, object[]> }|null|undefined} spatialHash
 * @param {number} [sepRadius=DEFAULT_SEP_RADIUS]
 * @returns {{ sx: number, sy: number }}
 */
export function computeSeparationVector(unit, spatialHash, sepRadius = DEFAULT_SEP_RADIUS) {
  return separationVectorInto(unit, spatialHash, sepRadius, { sx: 0, sy: 0 });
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
function findResourcePos(state, resId) {
  if (resId == null || !Array.isArray(state?.civResources)) return null;
  const list = state.civResources;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (r && r.id === resId && Number.isFinite(r.x) && Number.isFinite(r.y)) return r;
  }
  return null;
}

function canUnitStandAt(state, px, py, domain) {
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
}

function clampToWorkAnchor(state, u, px, py) {
  if (u.action === 'build' || u.targetResourceId == null) return { x: px, y: py };
  const res = findResourcePos(state, u.targetResourceId);
  if (!res) return { x: px, y: py };
  const dx = px - res.x;
  const dy = py - res.y;
  const d = Math.hypot(dx, dy);
  if (d <= GATHER_CLAMP_RANGE) return { x: px, y: py };
  return { x: res.x + (dx / d) * GATHER_CLAMP_RANGE, y: res.y + (dy / d) * GATHER_CLAMP_RANGE };
}

export function applyLocalSeparationPass(state, spatialHash) {
  if (!state || !Array.isArray(state.civUnits) || state.civUnits.length === 0) return 0;

  let sepHash = resolveSeparationHash(state, spatialHash);
  let nudged = 0;
  const units = state.civUnits;

  // Pass 1: smooth steering separation (working units act as obstacles AND gently space themselves inside GATHER_RANGE).
  const sepOut = { sx: 0, sy: 0 };
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || isInactiveSeparationAction(u.action) || u.insideBuildingId != null) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;

    separationVectorInto(u, sepHash, DEFAULT_SEP_RADIUS, sepOut);
    const sx = sepOut.sx;
    const sy = sepOut.sy;
    if (sx === 0 && sy === 0) continue;

    const isWorking = isWorkAction(u.action);
    const scale = isWorking ? SEPARATION_NUDGE_SCALE * 0.5 : SEPARATION_NUDGE_SCALE;
    const domain = resolveUnitDomain(u);
    let nx = u.x + sx * scale;
    let ny = u.y + sy * scale;
    if (isWorking) {
      const clamped = clampToWorkAnchor(state, u, nx, ny);
      nx = clamped.x;
      ny = clamped.y;
    }

    if (canUnitStandAt(state, nx, ny, domain)) {
      u.x = nx;
      u.y = ny;
      nudged++;
    } else if (canUnitStandAt(state, nx, u.y, domain)) {
      u.x = nx;
      nudged++;
    } else if (canUnitStandAt(state, u.x, ny, domain)) {
      u.y = ny;
      nudged++;
    }
  }

  // Pass 2: symmetric hard minimum-distance resolution so units never stack/merge on the same pixel.
  const cs = Number(sepHash.cellSize) > 0 ? Number(sepHash.cellSize) : SEPARATION_CELL_SIZE;
  if (sepHash !== spatialHash) sepHash = rebuildCivSpatialHash(sepHash, units);
  for (let iter = 0; iter < 2; iter++) {
    let movedAny = false;
    for (let i = 0; i < units.length; i++) {
      const a = units[i];
      if (!a || isInactiveSeparationAction(a.action) || a.insideBuildingId != null) continue;
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) continue;
      const domA = resolveUnitDomain(a);
      const aWork = isWorkAction(a.action);
      const minCx = Math.floor((a.x - HARD_MIN_DIST) / cs);
      const maxCx = Math.floor((a.x + HARD_MIN_DIST) / cs);
      const minCy = Math.floor((a.y - HARD_MIN_DIST) / cs);
      const maxCy = Math.floor((a.y + HARD_MIN_DIST) / cs);

      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          const bucket = sepHash.buckets.get(cellKey(cx, cy));
          if (!bucket) continue;
          for (let j = 0; j < bucket.length; j++) {
            const b = bucket[j];
            if (!b || b.id <= a.id || isInactiveSeparationAction(b.action) || b.insideBuildingId != null) continue;
            if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            // Conservative broad-phase reject: only skip Math.hypot when clearly beyond the hard radius.
            if (dx * dx + dy * dy > HARD_MIN_DIST_SQ_SAFE) continue;
            let dist = Math.hypot(dx, dy);
            if (dist >= HARD_MIN_DIST) continue;
            const domB = resolveUnitDomain(b);
            if (domA !== domB) continue; // air units never collide with ground/naval units

            if (dist < 1e-6) {
              const ang = ((((Number(a.id) || 0) * 2.399963229728653) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
              dx = Math.cos(ang);
              dy = Math.sin(ang);
              dist = 1;
            }
            const push = (HARD_MIN_DIST - dist) * 0.5;
            const ux = dx / dist;
            const uy = dy / dist;
            const bWork = isWorkAction(b.action);
            // If only one unit is working, shift the walking unit more so gatherers keep steady footing.
            const wA = aWork === bWork ? 0.5 : (aWork ? 0.2 : 0.8);
            const wB = 1 - wA;

            let ax = a.x - ux * push * 2 * wA;
            let ay = a.y - uy * push * 2 * wA;
            let bx = b.x + ux * push * 2 * wB;
            let by = b.y + uy * push * 2 * wB;
            if (aWork) { const c = clampToWorkAnchor(state, a, ax, ay); ax = c.x; ay = c.y; }
            if (bWork) { const c = clampToWorkAnchor(state, b, bx, by); bx = c.x; by = c.y; }

            if (canUnitStandAt(state, ax, ay, domA)) { a.x = ax; a.y = ay; movedAny = true; nudged++; }
            if (canUnitStandAt(state, bx, by, domB)) { b.x = bx; b.y = by; movedAny = true; nudged++; }
          }
        }
      }
    }
    if (!movedAny) break;
    if (iter === 0 && sepHash !== spatialHash) sepHash = rebuildCivSpatialHash(sepHash, units);
  }

  return nudged;
}

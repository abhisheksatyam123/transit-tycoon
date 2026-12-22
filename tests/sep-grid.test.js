import { describe, expect, test } from 'bun:test';
import { cellKey, rebuildCivSpatialHash } from '../js/simulation/civ/units/civSpatialHash.js';
import { hasSplineBridgeAt } from '../js/simulation/transport/spline/splineNet.js';
import { applyLocalSeparationPass } from '../js/simulation/civ/units/civSteering.js';
import { MAX_DENSE_CELLS } from '../js/simulation/civ/units/sepGrid.js';

// ---------------------------------------------------------------------------
// Reference: the Map-of-arrays separation pass that sepGrid.js replaced, copied
// from civSteering.js at 22474b8 (only the exported name changed). Do not edit it
// to make a test pass.
// ---------------------------------------------------------------------------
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

function pointInBuilding(x, y, b) {
  const bx = Number(b.x) || 0;
  const by = Number(b.y) || 0;
  const bw = Number(b.w) || 1;
  const bh = Number(b.h) || 1;
  return x >= bx && x <= bx + bw && y >= by && y <= by + bh;
}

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

function referencePass(state, spatialHash) {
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

// ---------------------------------------------------------------------------

const SIZE = 48;
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const ACTIONS = ['walk', 'walk', 'walk', 'idle', 'attack', 'chop', 'forage', 'mine', 'build', 'dead', 'riding', 'sleep', 'wait_transit'];

/** A river and a lake, so land and naval units both meet shores. */
const tiles = Array.from({ length: SIZE * SIZE }, (_, i) => {
  const x = i % SIZE;
  const y = Math.floor(i / SIZE);
  const wet = (x >= 20 && x < 23) || (x - 36) ** 2 + (y - 12) ** 2 < 36;
  return { terrain: wet ? 'water' : 'grass' };
});

function randomUnit(r, id, spread) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  const u = { id, x: 0, y: 0, action: pick(ACTIONS), hp: r() < 0.04 ? 0 : 10 };
  const kind = r();
  const cx = spread.x + r() * spread.w;
  const cy = spread.y + r() * spread.h;
  if (kind < 0.55) { u.x = cx; u.y = cy; }
  // identical and near-identical positions
  else if (kind < 0.67) { u.x = spread.x + 3; u.y = spread.y + 3; if (r() < 0.5) u.x += r() * 2e-6; }
  // on and beside cell borders (multiples of 2.5)
  else if (kind < 0.82) { u.x = Math.round(cx / 2.5) * 2.5 + pick([0, 1e-12, -1e-12, 0.03, -0.03, 0.31, -0.31]); u.y = Math.round(cy / 2.5) * 2.5 + pick([0, 0.05, -0.05]); }
  // map edges and just off the map
  else if (kind < 0.90) { u.x = pick([0, 0.01, SIZE - 0.01, SIZE, -0.4, r() * SIZE]); u.y = pick([0, 0.01, SIZE - 0.01, -0.4, r() * SIZE]); }
  // shores
  else { u.x = pick([20, 23]) + (r() - 0.5) * 0.4; u.y = r() * SIZE; }
  if (r() < 0.08) u.isNaval = true;
  if (r() < 0.04) u.role = 'naval';
  if (r() < 0.07) u.isAir = true;
  if (r() < 0.04) u.insideBuildingId = pick([0, 1, 2]);
  if (r() < 0.04) u.embarkedIn = 7;
  if (r() < 0.3) u.targetResourceId = 1 + Math.floor(r() * 8);
  return u;
}

function randomState(seed, count, spread) {
  const r = rng(seed);
  const units = [];
  for (let i = 0; i < count; i++) units.push(randomUnit(r, i + 1, spread));
  // list order independent of id order, duplicate ids, and holes
  for (let i = units.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [units[i], units[j]] = [units[j], units[i]]; }
  if (count > 20) { units[3].id = units[4].id; units[7] = null; units[11].x = NaN; units[12].y = Infinity; units[13].y = -0; }
  const civBuildings = [];
  for (let i = 0; i < 12; i++) civBuildings.push({ id: i, x: spread.x + Math.floor(r() * spread.w), y: spread.y + Math.floor(r() * spread.h), w: 1 + Math.floor(r() * 3), h: 1 + Math.floor(r() * 2), hp: r() < 0.15 ? 0 : 100 });
  const civResources = [];
  for (let i = 1; i <= 8; i++) civResources.push({ id: i, x: spread.x + r() * spread.w, y: spread.y + r() * spread.h });
  return { tick: 1, map: { width: SIZE, height: SIZE, tiles }, civUnits: units, civBuildings, civResources };
}

/** Changes between ticks: walking, deaths, spawns, removals and state flips. */
function mutate(state, r, spread) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  for (const u of state.civUnits) {
    if (!u) continue;
    if (r() < 0.6) { u.x += (r() - 0.5) * 0.6; u.y += (r() - 0.5) * 0.6; }
    if (r() < 0.04) u.action = pick(ACTIONS);
    if (r() < 0.01) u.hp = 0;
  }
  if (r() < 0.5) state.civUnits.splice(Math.floor(r() * state.civUnits.length), 1 + Math.floor(r() * 9));
  if (r() < 0.5) for (let i = Math.floor(r() * 12); i > 0; i--) state.civUnits.push(randomUnit(r, 10000 + Math.floor(r() * 1e6), spread));
}

const positions = (state) => state.civUnits.map((u) => u && [u.x, u.y]);

/** Run both passes on copies of `state` and require bit-identical positions (toEqual uses Object.is). */
function compare(state, ticks, seed, spread) {
  const ref = structuredClone(state);
  const cur = structuredClone(state);
  const a = rng(seed);
  const b = rng(seed);
  let nudged = 0;
  for (let t = 0; t < ticks; t++) {
    const n = referencePass(ref, null);
    expect(applyLocalSeparationPass(cur)).toBe(n);
    expect(positions(cur)).toEqual(positions(ref));
    nudged += n;
    mutate(ref, a, spread);
    mutate(cur, b, spread);
  }
  return { nudged, cur };
}

describe('contiguous separation grid matches the Map-hash pass', () => {
  const cases = [
    ['dense crowd', 500, { x: 8, y: 8, w: 8, h: 8 }],
    ['packed into one cell', 120, { x: 30, y: 30, w: 2, h: 2 }],
    ['across the river and lake', 400, { x: 16, y: 4, w: 24, h: 20 }],
    ['whole map', 600, { x: 0, y: 0, w: SIZE, h: SIZE }],
    // off the map every land or naval move is refused, so only air units move there
    ['off the map', 200, { x: -12, y: -9, w: 10, h: 10 }, { minNudged: 20 }],
    ['negative cells, no terrain', 300, { x: -12, y: -9, w: 14, h: 14 }, { noMap: true }],
  ];
  for (const [name, count, spread, { noMap, minNudged = count } = {}] of cases) {
    test(name, () => {
      for (let seed = 1; seed <= 8; seed++) {
        const state = randomState(seed * 101 + count, count, spread);
        if (noMap) delete state.map;
        const { nudged, cur } = compare(state, 12, seed, spread);
        expect(nudged).toBeGreaterThan(minNudged);
        expect(cur._civSepGrid.dense).toBe(true);
      }
    }, 30000);
  }

  test('unit lists too spread out for a dense grid (far-off, huge and non-finite coordinates)', () => {
    const spread = { x: 8, y: 8, w: 10, h: 10 };
    for (const far of [5000, -1e7, 1e12, 3e15]) {
      const state = randomState(7, 300, spread);
      delete state.map;
      state.civUnits.push({ id: 9001, x: far, y: -far, action: 'walk', hp: 10 }, { id: 9002, x: far, y: -far, action: 'walk', hp: 10 },
        { id: 9003, x: -far, y: far, action: 'walk', hp: 10 }, { id: 9004, x: NaN, y: 1, action: 'walk', hp: 10 });
      const ref = structuredClone(state);
      const cur = structuredClone(state);
      for (let t = 0; t < 5; t++) {
        expect(applyLocalSeparationPass(cur)).toBe(referencePass(ref, null));
        expect(positions(cur)).toEqual(positions(ref));
      }
      expect(cur._civSepGrid.dense).toBe(false);
      expect(cur._civSepGrid.start.length).toBeLessThan(MAX_DENSE_CELLS);
    }
  });

  test('ids that are not numbers', () => {
    const state = randomState(5, 200, { x: 4, y: 4, w: 5, h: 5 });
    state.civUnits.forEach((u, i) => { if (u) u.id = i % 9 === 0 ? undefined : i % 2 ? 'u' + i : String(i); });
    const ref = structuredClone(state);
    for (let t = 0; t < 4; t++) {
      expect(applyLocalSeparationPass(state)).toBe(referencePass(ref, null));
      expect(positions(state)).toEqual(positions(ref));
    }
  });

  test('a unit nudged across a cell border stays in its old cell until the next rebuild', () => {
    // Pairs straddling the x = 5 border: pass 1 pushes units over it mid-pass.
    const civUnits = [];
    for (let i = 0; i < 60; i++) civUnits.push({ id: i + 1, x: 4.95 + (i % 5) * 0.025, y: 3 + i * 0.11, action: 'walk', hp: 10 });
    const before = civUnits.map((u) => Math.floor(u.x / 2.5));
    const state = { civUnits, civBuildings: [], civResources: [] };
    const ref = structuredClone(state);
    expect(applyLocalSeparationPass(state)).toBe(referencePass(ref, null));
    expect(positions(state)).toEqual(positions(ref));
    expect(state.civUnits.some((u, i) => Math.floor(u.x / 2.5) !== before[i])).toBe(true);
  });

  test('grid is per game, left out of saves and holds no units between passes', () => {
    const spread = { x: 4, y: 4, w: 6, h: 6 };
    const one = randomState(1, 100, spread);
    const two = randomState(2, 50, spread);
    applyLocalSeparationPass(one);
    applyLocalSeparationPass(two);
    expect(one._civSepGrid).not.toBe(two._civSepGrid);
    expect(Object.keys(one)).not.toContain('_civSepGrid');
    one.civUnits.length = 10;
    applyLocalSeparationPass(one);
    for (const grid of [one._civSepGrid, two._civSepGrid]) expect(grid.units.every((u) => u === null)).toBe(true);
    expect(one._civSepGrid.units.length).toBeLessThanOrEqual(10);
  });
});

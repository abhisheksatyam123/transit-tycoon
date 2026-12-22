import { describe, expect, test } from 'bun:test';
import {
  BUILDING_CELL_SIZE, buildBuildingIndex, buildingTileSet, createBuildingIndex, findNearestHostileBuilding,
  isPointInLiveBuilding, rebuildBuildingIndex,
} from '../js/simulation/civ/units/civBuildingIndex.js';
import { hasLineOfSight } from '../js/simulation/civ/units/civSteering.js';

// ---------------------------------------------------------------------------
// References: the whole-list scans that buildingIndex.js replaced, copied from
// civSteering.js / civCombat.js / civTrees.js at f8d7485. Do not edit them to
// make a test pass.
// ---------------------------------------------------------------------------
function refPointInBuilding(x, y, b) {
  const bx = Number(b.x) || 0;
  const by = Number(b.y) || 0;
  const bw = Number(b.w) || 1;
  const bh = Number(b.h) || 1;
  return x >= bx && x <= bx + bw && y >= by && y <= by + bh;
}

function refBlocked(buildings, px, py) {
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    if (refPointInBuilding(px, py, b)) return true;
  }
  return false;
}

function distanceToBuilding(x, y, b) {
  const bw = Number(b.w) || 1;
  const bh = Number(b.h) || 1;
  const cx = (Number(b.x) || 0) + bw * 0.5;
  const cy = (Number(b.y) || 0) + bh * 0.5;
  const centerDist = Math.hypot(cx - x, cy - y);
  return Math.max(0, centerDist - Math.max(bw, bh) * 0.5);
}

const isHostile = (state, a, b) => a !== b && !state.allies.has(a + ':' + b);

function refNearest(state, x, y, maxDist, factionId) {
  let best = null;
  let bestDist = maxDist;
  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    if (!isHostile(state, factionId, b.factionId)) continue;
    const d = distanceToBuilding(x, y, b);
    if (d <= bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return best;
}

function refOccupied(state) {
  const set = new Set();
  const m = state.map;
  for (const b of state.civBuildings) {
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    const w = Math.max(1, Math.floor(Number(b.w) || 1));
    const h = Math.max(1, Math.floor(Number(b.h) || 1));
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) set.add((b.y + dy) * m.width + (b.x + dx));
  }
  return set;
}

/** hasLineOfSight on an all-land map (no `state.map`): only completed buildings can block. */
function refLineOfSight(state, x0, y0, x1, y1) {
  if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) return false;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return true;
  const obstacles = state.civBuildings.filter((b) => b && b.completed && (Number(b.hp) || 0) > 0 &&
    !refPointInBuilding(x0, y0, b) && !refPointInBuilding(x1, y1, b));
  const steps = Math.max(1, Math.ceil(dist / 0.45));
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    if (obstacles.some((b) => refPointInBuilding(x0 + dx * t, y0 + dy * t, b))) return false;
  }
  return true;
}
// ---------------------------------------------------------------------------

const mulberry = (seed) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const pick = (r, list) => list[Math.floor(r() * list.length)];

function randomBuilding(r, id, span, odd) {
  const coord = () => {
    if (odd && r() < 0.02) return pick(r, [NaN, Infinity, -Infinity, 1e12, -1e12, undefined, -500, 5000]);
    const v = r() * span - span * 0.2;
    // Whole coordinates give exact distance ties and footprints ending on cell borders.
    return r() < 0.7 ? Math.round(v) : v;
  };
  const side = () => (odd && r() < 0.02 ? pick(r, [0, -2, 90, undefined, 2.5]) : pick(r, [1, 1, 2, 3, 4]));
  return { id, factionId: pick(r, [1, 2, 3]), x: coord(), y: coord(), w: side(), h: side(), hp: r() < 0.08 ? 0 : 1 + r() * 100, completed: r() < 0.85 };
}

function randomState(r, n, span, odd) {
  const civBuildings = [];
  for (let i = 0; i < n; i++) civBuildings.push(odd && r() < 0.01 ? null : randomBuilding(r, i + 1, span, odd));
  return { civBuildings, allies: new Set(r() < 0.5 ? ['1:2'] : []) };
}

/** A query coordinate, often exactly on a footprint edge, a cell border or a whole tile. */
function queryCoord(r, state, span, axis, side) {
  const roll = r();
  const b = state.civBuildings.length ? pick(r, state.civBuildings) : null;
  if (b && roll < 0.35) return (Number(b[axis]) || 0) + pick(r, [0, Number(b[side]) || 1, (Number(b[side]) || 1) / 2]);
  if (roll < 0.45) return Math.floor(r() * span / BUILDING_CELL_SIZE) * BUILDING_CELL_SIZE;
  if (roll < 0.6) return Math.round(r() * span);
  if (roll < 0.62) return pick(r, [NaN, Infinity, -Infinity, 1e12, -40]);
  return r() * span * 1.4 - span * 0.4;
}

function compareQueries(r, state, index, span, count, seen) {
  for (let q = 0; q < count; q++) {
    const x = queryCoord(r, state, span, 'x', 'w');
    const y = queryCoord(r, state, span, 'y', 'h');
    const blocked = refBlocked(state.civBuildings, x, y);
    expect(isPointInLiveBuilding(index, x, y)).toBe(blocked);
    const maxDist = pick(r, [0, 0.68, 1.5, 4, 6, 10, 12, r() * 30, 500, 1e9, Infinity, -1, NaN]);
    const fid = pick(r, [1, 2, 3, 4]);
    const want = refNearest(state, x, y, maxDist, fid);
    const got = findNearestHostileBuilding(index, state, x, y, maxDist, fid, isHostile, distanceToBuilding);
    if (got !== want) expect({ x, y, maxDist, fid, got }).toEqual({ x, y, maxDist, fid, got: want });
    seen.blocked += blocked ? 1 : 0;
    seen.found += want ? 1 : 0;
  }
}

/** Damage, destruction (with splice), capture and completion: what may happen while an index is alive. */
function mutate(r, state, seen) {
  if (!state.civBuildings.length) return;
  const i = Math.floor(r() * state.civBuildings.length);
  const b = state.civBuildings[i];
  if (!b) return;
  const roll = r();
  if (roll < 0.35) {
    b.hp = 0;
    state.civBuildings.splice(i, 1);
    seen.destroyed++;
  } else if (roll < 0.6) {
    b.factionId = pick(r, [1, 2, 3]);
    b.hp = 35;
    seen.captured++;
  } else if (roll < 0.7) {
    b.hp = 0; // dead but still listed
  } else if (roll < 0.85) {
    b.hp = Math.max(1, b.hp - 10);
  } else {
    b.completed = !b.completed;
  }
}

describe('building index', () => {
  test('matches the whole-list scans on random layouts, with damage, destruction and capture', () => {
    const r = mulberry(7);
    const seen = { blocked: 0, found: 0, destroyed: 0, captured: 0 };
    const index = createBuildingIndex(); // reused, as in the game
    for (let round = 0; round < 250; round++) {
      const span = pick(r, [8, 30, 80, 250]);
      const n = pick(r, [0, 1, 3, 12, 40, 200]);
      const state = randomState(r, n, span, round % 3 === 0);
      buildBuildingIndex(index, state.civBuildings);
      for (let step = 0; step < 12; step++) {
        compareQueries(r, state, index, span, 25, seen);
        for (let k = 0; k < 3; k++) mutate(r, state, seen);
      }
    }
    expect(seen.blocked).toBeGreaterThan(1000);
    expect(seen.found).toBeGreaterThan(1000);
    expect(seen.destroyed).toBeGreaterThan(100);
    expect(seen.captured).toBeGreaterThan(100);
  });

  test('a later list entry wins an equal distance', () => {
    const civBuildings = [];
    for (let i = 0; i < 60; i++) civBuildings.push({ id: i, factionId: 2, x: 100 + (i % 2 ? 6 : -7), y: 100, w: 1, h: 1, hp: 5 });
    const state = { civBuildings, allies: new Set() };
    const index = rebuildBuildingIndex(state);
    for (const maxDist of [3, 6, 6.5, 20]) {
      expect(findNearestHostileBuilding(index, state, 100, 100.5, maxDist, 1, isHostile, distanceToBuilding))
        .toBe(refNearest(state, 100, 100.5, maxDist, 1));
    }
    expect(Object.keys(state)).not.toContain('_civBuildingIndex');
  });

  test('stray and huge buildings do not size the grid', () => {
    const state = {
      civBuildings: [1e15, -1e15, NaN, Infinity, 3].map((x, i) => ({ id: i, factionId: 2, x, y: 3, w: 2, h: 2, hp: 1 })),
      allies: new Set(),
    };
    state.civBuildings.push({ id: 9, factionId: 2, x: 0, y: 0, w: 1e9, h: 1, hp: 1 });
    const index = rebuildBuildingIndex(state);
    expect(index.width * index.height).toBeLessThan(100);
    expect(isPointInLiveBuilding(index, 1e15 + 1, 4)).toBe(true);
    expect(isPointInLiveBuilding(index, 5e8, 0.5)).toBe(true);
  });

  test('tile set follows placement, destruction and moves', () => {
    const r = mulberry(11);
    for (let round = 0; round < 60; round++) {
      const state = randomState(r, pick(r, [0, 2, 30]), 40, false);
      state.map = { width: 48 };
      for (let step = 0; step < 30; step++) {
        expect([...buildingTileSet(state)].sort()).toEqual([...refOccupied(state)].sort());
        const b = state.civBuildings.length ? pick(r, state.civBuildings) : null;
        const roll = r();
        if (roll < 0.15) state.civBuildings.push(randomBuilding(r, 900 + step, 40, false));
        else if (roll < 0.2 && b) b.x = Math.round(r() * 40);
        else if (roll < 0.25 && b) b.w = pick(r, [1, 2, 3]);
        else if (roll < 0.28) state.map = { width: pick(r, [40, 48]) };
        else if (roll < 0.7) mutate(r, state, { destroyed: 0, captured: 0 });
      }
    }
  });

  test('line of sight ignores only buildings the segment cannot reach', () => {
    const r = mulberry(5);
    let blocked = 0;
    for (let round = 0; round < 300; round++) {
      const span = pick(r, [10, 40, 120]);
      const state = randomState(r, pick(r, [1, 10, 60]), span, round % 3 === 0);
      for (let q = 0; q < 40; q++) {
        const p = [queryCoord(r, state, span, 'x', 'w'), queryCoord(r, state, span, 'y', 'h'), 0, 0];
        p[2] = r() < 0.3 ? p[0] : queryCoord(r, state, span, 'x', 'w');
        p[3] = r() < 0.3 ? p[1] : queryCoord(r, state, span, 'y', 'h');
        if (p.some((v) => Math.abs(v) > 1e6 && Number.isFinite(v))) continue; // millions of samples
        const want = refLineOfSight(state, ...p);
        expect(hasLineOfSight(state, ...p)).toBe(want);
        blocked += want ? 0 : 1;
      }
    }
    expect(blocked).toBeGreaterThan(500);
  });
});

/** Differential test: the per-faction grid enemy search against the previous spatial-hash search. */
import { test, expect } from 'bun:test';
import { findNearestEnemyUnit, tickCivCombat } from '../js/simulation/civ/combat/civCombat.js';
import { createFactionGrid, rebuildFactionGrid } from '../js/simulation/civ/units/factionGrid.js';
import { cellKey, createCivSpatialHash, rebuildCivSpatialHash } from '../js/simulation/civ/units/civSpatialHash.js';
import { isUnitStealthedTo } from '../js/simulation/civ/combat/civNaval.js';

const PEACEFUL = new Set(['peace', 'alliance', 'allied']);
function isHostile(state, a, b) {
  if (a === b) return false;
  const entry = state.civDiplomacy[a + ':' + b] ?? state.civDiplomacy[b + ':' + a];
  return !PEACEFUL.has(entry?.state);
}

/** The search as it was before the faction grid: mixed-faction 8-tile hash, later scan order wins ties. */
function referenceSearch(state, spatialHash, x, y, radius, attackerFactionId) {
  const cs = spatialHash.cellSize;
  const minCx = Math.floor((x - radius) / cs);
  const maxCx = Math.floor((x + radius) / cs);
  const minCy = Math.floor((y - radius) / cs);
  const maxCy = Math.floor((y + radius) / cs);
  const ny = maxCy - minCy + 1;
  let best = null;
  let bestD2 = radius * radius;
  let bestOrder = -1;
  const scanCell = (cx, cy) => {
    const bucket = spatialHash.buckets.get(cellKey(cx, cy));
    if (!bucket) return;
    const baseOrder = ((cx - minCx) * ny + (cy - minCy)) * 100000;
    for (let i = 0; i < bucket.length; i++) {
      const other = bucket[i];
      if (!other || other.action === 'dead') continue;
      if (attackerFactionId === other.factionId) continue;
      const dx = other.x - x;
      const dy = other.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 > bestD2) continue;
      const order = baseOrder + i;
      if (d2 === bestD2 && order <= bestOrder) continue;
      if (!isHostile(state, attackerFactionId, other.factionId)) continue;
      if (isUnitStealthedTo(other, attackerFactionId, state)) continue;
      bestD2 = d2;
      best = other;
      bestOrder = order;
    }
  };
  const ownCx = Math.floor(x / cs);
  const ownCy = Math.floor(y / cs);
  scanCell(ownCx, ownCy);
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cy = minCy; cy <= maxCy; cy++) {
      if (cx !== ownCx || cy !== ownCy) scanCell(cx, cy);
    }
  }
  return best;
}

let seed = 20261222;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (n) => Math.floor(random() * n);
const pick = (list) => list[int(list.length)];
const FACTIONS = [1, 2, 3, 4, '1', 7, 8, 9];

function coordinate(span) {
  const r = random();
  if (r < 0.35) return int(span); // integers: many exact ties
  if (r < 0.55) return int(span / 4) * 4 + pick([0, 0, -1e-9, 1e-9]); // on and next to cell borders
  if (r < 0.93) return random() * span;
  if (r < 0.96) return -random() * 20;
  return pick([-1e12, 1e12, -257, -256, 2303.5, 2304, 5000, -0, NaN, Infinity, -Infinity]);
}

function makeUnit(id, span, factions) {
  const u = { id, factionId: pick(factions), typeId: 'clubman', x: coordinate(span), y: coordinate(span), hp: 10, action: 'idle' };
  const r = random();
  if (r < 0.04) u.action = 'dead';
  else if (r < 0.07) u.hp = pick([0, -5]);
  else if (r < 0.09) u.action = 'riding';
  else if (r < 0.11) u.insideBuildingId = 5;
  else if (r < 0.13) u.embarkedIn = pick([0, 9]);
  else if (r < 0.33) {
    u.typeId = 'submarine';
    if (random() < 0.2) u.isSubmerged = false;
    if (random() < 0.2) u.revealedUntilTick = int(2000);
    if (random() < 0.2) u.revealedToFactions = [pick(factions)];
  }
  return u;
}

test('nearest enemy matches the reference search on random states', () => {
  const grid = createFactionGrid();
  let queries = 0;
  let hits = 0;
  const mismatches = [];
  for (let round = 0; round < 600; round++) {
    const factions = FACTIONS.slice(0, 1 + int(FACTIONS.length));
    const civDiplomacy = {};
    for (const a of factions) {
      for (const b of factions) if (random() < 0.15) civDiplomacy[a + ':' + b] = { state: pick(['peace', 'alliance', 'war', 'neutral']) };
    }
    const span = pick([8, 24, 64, 300]);
    const count = int(pick([10, 80, 400]));
    const civUnits = [];
    for (let i = 0; i < count; i++) civUnits.push(random() < 0.01 ? null : makeUnit(i + 1, span, factions));
    const state = { tick: round, civUnits, civDiplomacy };
    const hash = rebuildCivSpatialHash(createCivSpatialHash(), civUnits);
    rebuildFactionGrid(grid, civUnits);
    // The position copy the searches reject by must match the units it stands for.
    for (const f of grid.factions.slice(0, grid.factionCount)) {
      for (let p = 0; p < f.count; p++) expect([f.xs[p], f.ys[p]]).toEqual([f.units[p].x, f.units[p].y]);
    }
    // Deaths after the grids were built, as during the combat loop.
    for (const u of civUnits) if (u && random() < 0.08) u.action = 'dead';

    for (let q = 0; q < 60; q++) {
      const from = civUnits.length && random() < 0.6 ? pick(civUnits) : null;
      let x = from ? from.x : coordinate(span);
      let y = from ? from.y : coordinate(span);
      // The old loops cannot terminate on non-finite or astronomically large origins.
      if (!(Math.abs(x) <= 1e12)) x = int(span);
      if (!(Math.abs(y) <= 1e12)) y = int(span);
      let radius = pick([0, 0.68, 1, 4, 5, 7, 8, 12, 20, random() * 16]);
      const at = civUnits.length ? pick(civUnits) : null;
      if (at && random() < 0.15) {
        const d = Math.hypot(at.x - x, at.y - y);
        if (d < 40) radius = d; // target exactly on the rim
      }
      const factionId = from && random() < 0.8 ? from.factionId : pick(FACTIONS);
      const expected = referenceSearch(state, hash, x, y, radius, factionId);
      const actual = findNearestEnemyUnit(state, grid, x, y, radius, factionId);
      queries++;
      if (expected) hits++;
      if (actual !== expected) mismatches.push({ round, x, y, radius, factionId, expected: expected?.id, actual: actual?.id });
    }
  }
  expect(mismatches.slice(0, 5)).toEqual([]);
  expect(queries).toBe(36000);
  expect(hits).toBeGreaterThan(10000);
});

test('rebuilding releases units that are gone', () => {
  const unit = (id, factionId, x) => ({ id, factionId, x, y: 3, hp: 10, action: 'idle' });
  const grid = createFactionGrid();
  const units = [unit(1, 1, 2), unit(2, 1, 9), unit(3, 2, 2), unit(4, 3, 1e9)];
  rebuildFactionGrid(grid, units);
  units[1].action = 'dead';
  rebuildFactionGrid(grid, units.slice(0, 2));
  const held = grid.factions.flatMap((f) => [...f.units, ...f.far]);
  expect(held).toEqual([units[0]]);
  expect(grid.unitFaction.length).toBe(2);
  expect([...grid.byId.keys()]).toEqual([1]);
});

test('stray coordinates do not size the cell tables', () => {
  const unit = (x, y) => ({ id: 1, factionId: 1, x, y, hp: 10, action: 'idle' });
  const grid = rebuildFactionGrid(createFactionGrid(), [unit(0, 0), unit(1e12, -1e12), unit(-1e300, 1e300)]);
  expect(grid.factions[0].far.length).toBe(2);
  expect(grid.factions[0].start.length).toBeLessThan(8);
});

test('the grid is per game state and stays out of saves', () => {
  const make = () => ({
    tick: 1,
    civUnits: [1, 2].map((factionId) => ({ id: factionId, factionId, typeId: 'clubman', x: 5 + factionId, y: 5, hp: 30, maxHp: 30, action: 'idle' })),
  });
  const a = make();
  const b = make();
  tickCivCombat(a);
  tickCivCombat(b);
  expect(a._combatFactionGrid).toBeDefined();
  expect(a._combatFactionGrid).not.toBe(b._combatFactionGrid);
  expect(Object.keys(a)).not.toContain('_combatFactionGrid');
});

test('rim units are kept or dropped by float rounding exactly as before', () => {
  // x - radius rounds up to 8, so the old cell range skips this unit although its distance equals the radius.
  const x = 24.33710474209701;
  const radius = 16.33710474209701;
  const civUnits = [{ id: 1, factionId: 2, x: 7.999999999999999, y: 3, hp: 10, action: 'idle' }];
  const state = { tick: 1, civUnits, civDiplomacy: {} };
  expect(referenceSearch(state, rebuildCivSpatialHash(createCivSpatialHash(), civUnits), x, 3, radius, 1)).toBe(null);
  expect(findNearestEnemyUnit(state, rebuildFactionGrid(createFactionGrid(), civUnits), x, 3, radius, 1)).toBe(null);
});

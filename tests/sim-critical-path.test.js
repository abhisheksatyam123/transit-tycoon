import { expect, test } from 'bun:test';
import { cellKey, createCivSpatialHash, rebuildCivSpatialHash, queryUnitsInRadius, queryUnitsInRect } from '../js/simulation/civ/units/civSpatialHash.js';
import { applyLocalSeparationPass, computeSeparationVector } from '../js/simulation/civ/units/civSteering.js';
import { tickCivCombat } from '../js/simulation/civ/combat/civCombat.js';
import { spawnCivUnit } from '../js/simulation/civ/units/civUnits.js';

test('cellKey is collision-free across normal/negative/boundary cells and falls back safely', () => {
  const LIMIT = 2097151;
  expect(cellKey(0, 0)).toBe(0);
  expect(Number.isSafeInteger(cellKey(LIMIT, -LIMIT))).toBe(true);
  expect(cellKey(LIMIT, -LIMIT)).toBe(LIMIT * 4294967296 - LIMIT);
  expect(cellKey(-1, 7)).toBe(-4294967296 + 7);
  // Boundary just outside the safe range, fractional and non-finite coords keep the old string form.
  expect(cellKey(LIMIT + 1, 0)).toBe((LIMIT + 1) + ',0');
  expect(cellKey(0, -LIMIT - 1)).toBe('0,' + (-LIMIT - 1));
  expect(cellKey(1.5, 2)).toBe('1.5,2');
  expect(cellKey(NaN, 3)).toBe('NaN,3');
  expect(cellKey(Infinity, -Infinity)).toBe('Infinity,-Infinity');

  const cells = [];
  for (const cx of [-LIMIT, -300, -1, 0, 1, 17, 300, LIMIT]) for (const cy of [-LIMIT, -300, -1, 0, 1, 17, 300, LIMIT]) {
    cells.push([cx, cy]);
  }
  const keys = new Set(cells.map(([cx, cy]) => cellKey(cx, cy)));
  expect(keys.size).toBe(cells.length);
  // Adjacent cell coordinates never alias even when one coordinate saturates its range.
  for (let cx = -220; cx <= 220; cx += 11) for (let cy = -220; cy <= 220; cy += 13) {
    expect(cellKey(cx, cy)).not.toBe(cellKey(cx + 1, cy));
    expect(cellKey(cx, cy)).not.toBe(cellKey(cx, cy + 1));
  }
});

test('spatial hash queries work for negative coords and huge fallback-key coords', () => {
  const hash = createCivSpatialHash();
  const neg = { id: 1, factionId: 1, x: -50.5, y: -40.25, action: 'walk', hp: 10 };
  const huge = { id: 2, factionId: 1, x: 1e10, y: -1e10, action: 'walk', hp: 10 };
  rebuildCivSpatialHash(hash, [neg, huge]);
  expect(queryUnitsInRadius(hash, -50.5, -40.25, 1).map(u => u.id)).toEqual([1]);
  expect(queryUnitsInRadius(hash, 1e10, -1e10, 1).map(u => u.id)).toEqual([2]);
  expect(queryUnitsInRect(hash, 1e10 - 1, -1e10 - 1, 1e10 + 1, -1e10 + 1).map(u => u.id)).toEqual([2]);
  expect(rebuildCivSpatialHash(hash, [])).toBe(hash);
  expect(queryUnitsInRadius(null, 0, 0, 1)).toEqual([]);
});

test('separation pass matches baseline within the exact hypot hard-min boundary', () => {
  // Captured from baseline 96cfb1b applyLocalSeparationPass for two active units at the same y.
  const expected = [
    [0.61, 'walk', [9.969673913043477, 10], [10.637359404536861, 10]],
    [0.619999, 'walk', [9.970652076086957, 10], [10.646475931356333, 10]],
    [0.62, 'walk', [9.970652173913043, 10], [10.646476843100189, 10]],
    [0.620001, 'walk', [9.97065227173913, 10], [10.646477754844046, 10]],
    [0.62, 'chop', [9.985326086956523, 10], [10.633956167296786, 10]],
    [0.620001, 'chop', [9.985326135869565, 10], [10.633957120776229, 10]],
    [0.63, 'walk', [9.97163043478261, 10], [10.655594281663516, 10]],
  ];
  for (const [d, action, expA, expB] of expected) {
    const u1 = { id: 1, x: 10, y: 10, action, hp: 10 };
    const u2 = { id: 2, x: 10 + d, y: 10, action, hp: 10 };
    const state = { tick: 1, civUnits: [u1, u2], civBuildings: [], civResources: [] };
    applyLocalSeparationPass(state, null);
    expect([u1.x, u1.y]).toEqual(expA);
    expect([u2.x, u2.y]).toEqual(expB);
  }
  const state = { tick: 1, civUnits: [{ id: 1, x: 10, y: 10, action: 'walk', hp: 10 }] };
  expect(computeSeparationVector(state.civUnits[0], null)).toEqual({ sx: 0, sy: 0 });
});

function mkCombatState(diplomacy) {
  return {
    tick: 1, settings: { civRtsMode: true }, nextCivId: 1, civDiplomacy: diplomacy,
    civFactions: [1, 2].map(id => ({ id, unlockedTechs: [], stockpile: {} })),
    civBuildings: [], civUnits: [], civResources: [], civProjectiles: [],
  };
}
function spawnArcherAndEnemy(state) {
  const archer = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 10, y: 10 });
  const enemy = spawnCivUnit(state, { factionId: 2, typeId: 'villager', x: 10, y: 13 });
  return { archer, enemy };
}
function firedAt(state, archer) {
  return state.civProjectiles.some(p => p.attackerId === archer.id);
}

test('hostility cache resets when tick advances or the diplomacy object is replaced', () => {
  // Peace at tick 1 blocks auto-target.
  {
    const state = mkCombatState({ '1:2': 'peace' });
    const { archer } = spawnArcherAndEnemy(state);
    tickCivCombat(state);
    expect(firedAt(state, archer)).toBe(false);
    // Next tick, same diplomacy object mutated to hostile: tick reset must discard the cached peace.
    delete state.civDiplomacy['1:2'];
    state.tick = 2;
    archer.attackCooldown = 0;
    tickCivCombat(state);
    expect(firedAt(state, archer)).toBe(true);
    // Same tick: replacing the diplomacy object is a fresh cache scope and respects the new peace.
    state.civProjectiles.length = 0;
    state.civDiplomacy = { '1:2': 'peace' };
    archer.attackCooldown = 0;
    tickCivCombat(state);
    expect(firedAt(state, archer)).toBe(false);
    // Same tick with another fresh hostile object fires again.
    state.civProjectiles.length = 0;
    state.civDiplomacy = {};
    archer.attackCooldown = 0;
    tickCivCombat(state);
    expect(firedAt(state, archer)).toBe(true);
  }
  // Hostile cached on tick 1 must not leak into tick 2 after switching to peace.
  {
    const state = mkCombatState({});
    const { archer } = spawnArcherAndEnemy(state);
    tickCivCombat(state);
    expect(firedAt(state, archer)).toBe(true);
    state.civProjectiles.length = 0;
    state.tick = 2;
    state.civDiplomacy['1:2'] = 'peace';
    archer.attackCooldown = 0;
    tickCivCombat(state);
    expect(firedAt(state, archer)).toBe(false);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Game } from '../js/simulation/game.js';
import { spawnCivUnit, placeCivBuilding } from '../js/simulation/civUnits.js';
import { tickCivRts } from '../js/simulation/civTick.js';
import { rebuildCivSpatialHash, queryUnitsInRadius } from '../js/simulation/civSpatialHash.js';
import { applyLocalSeparationPass } from '../js/simulation/civSteering.js';
import { tickCivCombat } from '../js/simulation/civCombat.js';
import { buildUnifiedBridgeSegment } from '../js/simulation/civTransitBridge.js';
import { runDiagnostics, issueFamily } from '../js/simulation/diagnostics.js';

test('attackCooldown decrements exactly once per tickCivRts tick (no double decrement)', () => {
  const game = Game.create({
    seed: 601,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  const u = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 20, y: 20 });
  u.attackCooldown = 10;

  tickCivRts(state);
  assert.equal(u.attackCooldown, 9, 'attackCooldown must decrement by exactly 1 per tick');

  tickCivRts(state);
  assert.equal(u.attackCooldown, 8, 'attackCooldown must continue decrementing by 1 per tick');
});

test('persistent _civSpatialHash is reused across ticks without reallocation and skips dead/embarked units', () => {
  const game = Game.create({
    seed: 602,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  tickCivRts(state);
  const firstHashRef = state._civSpatialHash;
  assert.ok(firstHashRef && firstHashRef.buckets instanceof Map);

  tickCivRts(state);
  assert.strictEqual(state._civSpatialHash, firstHashRef, '_civSpatialHash object must be reused across ticks');

  const embarked = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 30, y: 30 });
  embarked.embarkedIn = 999;
  const zeroHp = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 30.2, y: 30 });
  zeroHp.hp = 0;

  rebuildCivSpatialHash(firstHashRef, state.civUnits);
  const found = queryUnitsInRadius(firstHashRef, 30, 30, 2);
  assert.equal(found.some((u) => u.id === embarked.id), false, 'Embarked unit must be excluded from spatial hash');
  assert.equal(found.some((u) => u.id === zeroHp.id), false, '0-HP unit must be excluded from spatial hash');
});

test('civSteering allows land separation onto spline bridges over water and blocks nudges into living buildings', () => {
  const game = Game.create({
    seed: 603,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  // Paint water across x=25..35, y=20..24
  for (let y = 20; y <= 24; y++) {
    for (let x = 25; x <= 35; x++) {
      const tile = state.map.tiles[y * state.map.width + x];
      if (tile) {
        tile.terrain = 'water';
        tile.isWater = true;
      }
    }
  }
  const bridge = buildUnifiedBridgeSegment(state, { x: 24, y: 22 }, { x: 36, y: 22 }, { kind: 'road' });
  assert.equal(bridge.ok, true);

  // Two overlapping land units on the spline bridge should separate along the bridge over water
  const a = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 30.0, y: 22.0 });
  const b = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 30.1, y: 22.0 });
  const nudged = applyLocalSeparationPass(state, null);
  assert.ok(nudged > 0, 'Units on a spline bridge over water should be able to separate');
  assert.notEqual(a.x, b.x, 'Units on a spline bridge should nudge apart');

  // Building footprint rejection: unit pushed toward building must not enter building bounds
  const bldg = placeCivBuilding(state, { factionId: 1, typeId: 'barracks', x: 10, y: 10, completed: true });
  const bxEnd = bldg.x + (bldg.w || 3);
  const c = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: bxEnd + 0.01, y: 11 });
  const d = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: bxEnd + 0.12, y: 11 });
  applyLocalSeparationPass(state, null);
  assert.ok(c.x >= bxEnd, `Unit c (x=${c.x}) must not be nudged inside building footprint (end=${bxEnd})`);
  assert.ok(d.x >= bxEnd);
});

test('combat-killed unit initializes deadTicks to 0 for full death animation', () => {
  const game = Game.create({
    seed: 604,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 1 },
  });
  const state = game.state;
  game.civSetDiplomacy({ factionA: 1, factionB: 2, stance: 'war', bypassLock: true });

  const attacker = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 25, y: 25 });
  const victim = spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: 25.5, y: 25 });
  victim.hp = 1;
  attacker.attackCooldown = 0;
  attacker.targetUnitId = victim.id;

  for (let i = 0; i < 5 && victim.action !== 'dead'; i++) {
    tickCivCombat(state);
  }
  assert.equal(victim.action, 'dead');
  assert.equal(victim.hp, 0);
  assert.equal(victim.deadTicks, 0, 'Combat-killed unit must start with deadTicks = 0');
});

test('runDiagnostics catches corrupted civUnits/splineNet without finance false positives in civRtsMode', () => {
  const game = Game.create({
    seed: 605,
    size: 64,
    settings: { civRtsMode: true },
    civRtsOpts: { skipTransitSeed: true, rivalCount: 0 },
  });
  const state = game.state;

  // Negative classic company money should NOT trigger finance warnings in civRtsMode
  state.company.money = -50000;
  state.company.negativeMonths = 5;

  const baselineIssues = runDiagnostics(game);
  assert.equal(
    baselineIssues.some((it) => it.id === 'finance-negative-money' || it.id === 'finance-bankruptcy-risk'),
    false,
    'civRtsMode must not emit classic finance false positives',
  );

  // Inject corrupted civUnit (NaN x) and orphaned splineNet segment
  const badUnit = spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 20, y: 20 });
  badUnit.x = Number.NaN;
  state.splineNet = {
    nodes: [{ id: 1, x: 10, y: 10 }],
    segments: [{ id: 99, fromNodeId: 1, toNodeId: 999, kind: 'road' }],
    vehicles: [],
  };

  const issues = runDiagnostics(game);
  const unitIssue = issues.find((it) => it.id.startsWith('civ-unit-invalid:'));
  const segIssue = issues.find((it) => it.id.startsWith('spline-segment-orphan:'));
  assert.ok(unitIssue, 'runDiagnostics must catch non-finite civUnit coordinates');
  assert.ok(segIssue, 'runDiagnostics must catch orphaned splineNet segment references');
  assert.equal(issueFamily(unitIssue), 'civ-unit-invalid');
  assert.equal(issueFamily(segIssue), 'spline-segment-orphan');
});

// T3 overlay perf memoization regression tests (production paths only).
import { expect, test, beforeAll, afterAll } from 'bun:test';
import * as G from '../../js/renderer/glbUnits.js';
import { resetFeatures, setFeatures } from '../../js/config/features.js';
import { civMotionFrame, civDisplayUnit } from '../../js/renderer/civMotion.js';
import { drawGatherFeedback, drawRoleAttackCue } from '../../js/renderer/layers/civWorldLayer.js';

function fixtureIndex() {
  return {
    schema: G.GLB_INDEX_SCHEMA ?? 'glb-assets/1',
    units: {
      stone_age_spearman: { bodies: ['characters/spearman'], weapons: ['spear'] },
      spearman: { bodies: ['characters/spearman'], weapons: ['spear'] },
    },
    entries: {
      'characters/spearman': { kind: 'anim', dir: 'sheet', clips: ['idle', 'walk', 'attack', 'death'] },
    },
  };
}
let api = null;
beforeAll(() => {
  resetFeatures(); // sprite atlases are unconditional (no glbUnits flag)
  G.__glbTest?.reset?.();
  api = G.__glbTest;
  api?.setIndex?.(fixtureIndex());
});
afterAll(() => { api?.reset?.(); resetFeatures(); });

test('glbResolve memoized result equals fresh resolve fields and is mutation-safe', () => {
  const a = G.glbResolve({ typeId: 'stone_age_spearman', variant: 7, eraIndex: 0, pose: 'walk' });
  const b = G.glbResolve({ typeId: 'stone_age_spearman', variant: 7, eraIndex: 0, pose: 'walk' });
  expect(a).toEqual(b);
  expect(a).not.toBe(b);
  expect(a.weaponKeys).toEqual(b.weaponKeys);
  expect(a.weaponKeys).not.toBe(b.weaponKeys);
  a.weaponKeys.push('MUTATED'); a.mul = 999;
  const c = G.glbResolve({ typeId: 'stone_age_spearman', variant: 7, eraIndex: 0, pose: 'walk' });
  expect(c.weaponKeys).not.toContain('MUTATED');
  expect(c.mul).not.toBe(999);
});

test('glbResolve null results are stable across calls (unmapped type)', () => {
  expect(G.glbResolve({ typeId: 'no_such_type_xyz', variant: 1, pose: 'walk' })).toBeNull();
  expect(G.glbResolve({ typeId: 'no_such_type_xyz', variant: 1, pose: 'walk' })).toBeNull();
});

test('glbVariantNumber string hash memoized = recomputed hash', () => {
  const id = 'unit-abc-123';
  let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  expect(G.glbVariantNumber(id)).toBe(h);
  expect(G.glbVariantNumber(id)).toBe(h);
  expect(G.glbVariantNumber(-3.7)).toBe(3);
  expect(G.glbVariantNumber(null)).toBeNull();
});

test('civDisplayUnit pooled view: same proto, refreshed fields, no stale action/animTick', () => {
  expect(typeof civMotionFrame).toBe('function');
  const u = { id: 424242, x: 5, y: 5, dir: 4, action: 'idle' };
  const state = { civUnits: [u], tick: 10 };
  civMotionFrame(state, performance.now());
  const v1 = civDisplayUnit(u);
  expect(v1.unit).not.toBe(u);
  expect(Object.getPrototypeOf(v1.unit)).toBe(u);
  expect(v1.x).toBe(5);
  u.action = 'walk';
  civMotionFrame(state, performance.now() + 50);
  const v2 = civDisplayUnit(u);
  expect(v2.unit).toBe(v1.unit); // pooled reuse
  expect(v2.unit.animTick).toBeDefined();
  u.action = 'idle';
  const v3 = civDisplayUnit(u);
  expect(v3.unit).toBe(v1.unit);
  expect('animTick' in v3.unit).toBe(false); // stale own prop cleared; proto has none here
  expect('action' in v3.unit || v3.unit.action === 'idle').toBe(true);
});

function mockCtx() {
  const calls = [];
  return { calls,
    save(){calls.push('save')}, restore(){calls.push('restore')},
    fillRect(...a){calls.push(['fillRect',...a])}, stroke(){calls.push('stroke')}, beginPath(){}, moveTo(){}, lineTo(){},
    set fillStyle(v){}, set globalAlpha(v){}, set lineWidth(v){}, set strokeStyle(v){}, set lineCap(v){}, set globalCompositeOperation(v){} };
}

test('drawGatherFeedback/drawRoleAttackCue guards: false for inapplicable states at zoom>=0.6', () => {
  const c = mockCtx();
  expect(drawGatherFeedback(c, { action: 'attack', typeId: 'stone_age_spearman' }, 0, 0, 1.2, 0)).toBe(false);
  expect(drawGatherFeedback(c, { action: 'haul', carryAmt: 0 }, 0, 0, 1.2, 0)).toBe(false);
  expect(drawGatherFeedback(c, { action: 'chop', carryAmt: 5, carryCap: 10 }, 0, 0, 1.2, 0)).toBe(true);
  expect(drawGatherFeedback(c, { action: 'chop', carryAmt: 5 }, 0, 0, 0.5, 0)).toBe(false);
  expect(drawRoleAttackCue(c, { action: 'walk', typeId: 'stone_age_archer' }, 0, 0, 1.2, 0)).toBe(false);
  expect(drawRoleAttackCue(c, { action: 'attack', typeId: 'villager' }, 0, 0, 1.2, 0)).toBe(false);
});

// T3a sprite-only runtime policy regression checks: GLB clip fallback, no procedural-vector
// rasterization in live paths, and readiness/gate helpers driven through production exports.
import { expect, test, beforeAll, afterAll } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as G from '../../js/renderer/glbUnits.js';
import * as V from '../../js/renderer/civVectorUnits.js';
import { resetFeatures, currentFeatures } from '../../js/config/features.js';

const idx = JSON.parse(readFileSync(new URL('../../assets/glb/index.json', import.meta.url).pathname, 'utf8'));

beforeAll(() => {
  resetFeatures();
  G.__glbTest.reset();
  G.__glbTest.setIndex(idx);
});

afterAll(() => {
  G.__glbTest.reset();
  resetFeatures();
});

test('missing clips fall back inside the same body (own art), never null/vector', () => {
  // Female villager has idle/walk/attack only: death/hit fall back to her own idle.
  expect(G.glbClipForPoseIn('death', { idle: 8, walk: 8, attack: 8 })).toBe('idle');
  expect(G.glbClipForPoseIn('hit', { idle: 8, walk: 8 })).toBe('idle');
  // Worker work poses use own attack/gather before idle.
  expect(G.glbClipForPoseIn('chop', { idle: 8, attack: 8 })).toBe('attack');
  expect(G.glbClipForPoseIn('gather', { idle: 8, gather: 8 })).toBe('gather');
  // Direct clip is preserved; missing metadata keeps old canonical mapping.
  expect(G.glbClipForPoseIn('walk', { walk: 12 })).toBe('walk');
  expect(G.glbClipForPoseIn('attack', null)).toBe('attack');
});

test('glbResolve resolves partial sheets with a same-body clip fallback', () => {
  const fem = G.glbResolve({ typeId: 'villager', variant: 1, eraIndex: 0, pose: 'idle' });
  expect(fem.entryKey).toBe('characters/villager_stone_age_female');
  const femIdleKey = fem.bodyKey;
  const femDeath = G.glbResolve({ typeId: 'villager', variant: 1, eraIndex: 0, pose: 'death' });
  expect(femDeath).not.toBeNull();
  expect(femDeath.entryKey).toBe('characters/villager_stone_age_female');
  expect(femDeath.bodyKey).toBe(femIdleKey);
  expect(femDeath.clip).toBe('idle');
  const femHit = G.glbResolve({ typeId: 'villager', variant: 1, eraIndex: 0, pose: 'hit' });
  expect(femHit.clip).toBe('idle');
  // Female attack is no longer a vector hole: it stays on her own attack clip.
  const femAttack = G.glbResolve({ typeId: 'villager', variant: 1, eraIndex: 0, pose: 'attack' });
  expect(femAttack).not.toBeNull();
  expect(femAttack.entryKey).toBe('characters/villager_stone_age_female');
  expect(femAttack.clip).toBe('attack');
  // Clubman now ships a direct hit clip: hit pose resolves to it on own body.
  const clubHit = G.glbResolve({ typeId: 'clubman', variant: 0, eraIndex: 0, pose: 'hit' });
  expect(clubHit.entryKey).toBe('characters/clubman');
  expect(clubHit.clip).toBe('hit');
});

test('no glbUnits feature flag; sprite path is unconditional', () => { expect(currentFeatures()).not.toHaveProperty('glbUnits'); });

test('live runtime vector-rig fallback is disabled (rasterize never called)', () => {
  const prevDoc = globalThis.document;
  let created = 0;
  globalThis.document = { createElement() { created++; throw new Error('procedural rasterizer called'); } };
  try {
    // No procedural fallback exists: missing/unloaded sprite returns null and creates no canvas.
    const spr = V.getVectorUnitSprite('warrior', 3, 'idle', 0, '#3b82f6', null, 0, 0, undefined, 'clubman', 0, 1, null);
    expect(spr).toBeNull();
    expect(created).toBe(0);
    // getFinalUnitSprite for an uncovered/unloaded type also returns null, never rasterizes.
    G.__glbTest.reset();
    const sel = { srcDir: 3, mirror: false, dir8: 3, pose: 'idle', frame: 0, carry: null, sub: 0, phase: null };
    const fin = V.getFinalUnitSprite({ id: 1, typeId: 'archer' }, sel, '#2563eb', 2, 1);
    expect(fin).toBeNull();
    expect(created).toBe(0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});

test('readiness gate distinguishes loaded GLB bodies from missing/uncovered sprites', () => {
  G.__glbTest.reset();
  G.__glbTest.setIndex(idx);
  // Spearman has one Stone Age body; loading it makes only era 0 ready.
  G.__glbTest.insertBody('idx:characters/spearman', 100);
  expect(V.isUnitSpriteReadyForUnit({ typeId: 'spearman' }, 0)).toBe(true);
  expect(V.isUnitSpriteReadyForUnit({ typeId: 'spearman' }, 1)).toBe(false);
  // Clubman's body is not loaded yet -> roster not ready while he is in it.
  expect(V.isUnitSpriteReadyForUnit({ typeId: 'clubman' }, 0)).toBe(false);
  const state = {
    civFactions: [{ id: 1, eraIndex: 0 }],
    civUnits: [{ id: 1, factionId: 1, typeId: 'spearman' }, { id: 2, factionId: 1, typeId: 'clubman' }],
    civRts: {},
  };
  expect(V.isUnitRosterSpriteReady(state)).toBe(false);
  // Loading the missing body (all plans for clubman) makes the roster ready.
  const plans = [...V.getGlbPlansForTests ? V.getGlbPlansForTests('clubman', 0) : []];
  if (plans.length) {
    for (const p of plans) G.__glbTest.insertBody(p.bodyKey, 100);
    expect(V.isUnitRosterSpriteReady(state)).toBe(true);
  } else {
    G.__glbTest.insertBody('idx:characters/clubman', 100);
    expect(V.isUnitRosterSpriteReady(state)).toBe(true);
  }
});

test('readiness cache invalidates after a body eviction/reset (no stale true)', () => {
  G.__glbTest.reset();
  G.__glbTest.setIndex(idx);
  G.__glbTest.insertBody('idx:characters/stone_age_archer', 100);
  expect(V.isUnitSpriteReadyForUnit({ typeId: 'stone_age_archer' }, 0)).toBe(true);
  // Inserting a body larger than the whole LRU budget evicts the older unpinned body and bumps the epoch.
  G.__glbTest.insertBody('idx:characters/huge_evictor', 30 * 1024 * 1024);
  expect(V.isUnitSpriteReadyForUnit({ typeId: 'stone_age_archer' }, 0)).toBe(false);
});

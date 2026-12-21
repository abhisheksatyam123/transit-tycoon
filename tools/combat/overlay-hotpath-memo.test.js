// T1 dense-overlay hot path: production glbUnitSheetFrame/vectorPoseForUnit/civDisplayUnit memo equivalence + invalidation.
import { expect, test, beforeAll, afterAll } from 'bun:test';
import * as G from '../../js/renderer/glbUnits.js';
import { vectorPoseForUnit, framesForVectorPose } from '../../js/renderer/civVectorUnits.js';
import { resetFeatures, setFeatures } from '../../js/config/features.js';
import { civMotionFrame, civDisplayUnit } from '../../js/renderer/civMotion.js';

function fixtureIndex() {
  return {
    schema: G.GLB_INDEX_SCHEMA ?? 'glb-assets/1',
    units: {
      rifleman: { bodies: ['characters/rifleman'], weapons: ['rifle'] },
    },
    entries: {
      'characters/spearman': { kind: 'anim', dir: 'characters/spearman/', clips: { idle: 4, walk: 4, attack: 4, hit: 4, death: 4 } },
      'characters/clubman': { kind: 'anim', dir: 'characters/clubman/', clips: { idle: 4, walk: 4, attack: 4, death: 4 } },
      'characters/rifleman': { kind: 'anim', dir: 'characters/rifleman/', clips: { idle: 4, walk: 4, attack: 4, death: 4 } },
    },
  };
}
function seedBody(entryKey, n = 4) {
  const bodyKey = 'idx:' + entryKey;
  G.__glbTest.insertBody(bodyKey, 10);
  const b = G.glbBodyPeek(bodyKey);
  b.atlas = { width: 512, height: 512 }; b.maskR = null; b.k = 1; b.alphaH = 197; b.refHeight = 0;
  const frames = new Map(), counts = {};
  for (const clip of ['idle', 'walk', 'attack', 'hit', 'death']) {
    counts[clip] = n;
    for (const d of ['S', 'SW', 'W', 'NW', 'N']) for (let i = 0; i < n; i++) {
      const f = { clip, dir: d, frame: i, x: i * 16, y: 32, w: 16, h: 32, pivot: { x: 8, y: 28 }, offsetX: 2, offsetY: -2 };
      if (!frames.has(clip + '|' + d)) frames.set(clip + '|' + d, f);
      frames.set(clip + '|' + d + '|' + i, f);
    }
  }
  b.frames = frames; b.counts = counts; b.weaponFrames = new Map();
  return b;
}
function sheetSel(over = {}) {
  return { pose: 'idle', carry: null, srcDir: 4, frame: 1, phase: 0.3, mirror: false, ...over };
}
let api;
beforeAll(() => {
  resetFeatures(); // sprite atlases are unconditional (no glbUnits flag)
  G.__glbTest.reset();
  G.__glbTest.setIndex(fixtureIndex());
  api = G.__glbTest;
});
afterAll(() => { G.__glbTest.reset(); resetFeatures(); });

test('glbUnitSheetFrame shares geometry across units of same body/role/frame and equals fresh values', () => {
  const b = seedBody('characters/spearman');
  const a1 = G.glbUnitSheetFrame({ typeId: 'spearman', id: 11 }, sheetSel(), 0, framesForVectorPose('idle'));
  const a2 = G.glbUnitSheetFrame({ typeId: 'spearman', id: 99 }, sheetSel(), 0, framesForVectorPose('idle'));
  expect(a1).toBeTruthy();
  expect(a2).toBe(a1); // shared immutable geometry object
  // fresh reference object built from production glbResolve + body metadata
  const r = G.glbResolve({ typeId: 'spearman', variant: 11, eraIndex: 0, pose: 'idle', carry: null });
  const f = b.frames.get('idle|S|1');
  const scaleH = b.k * r.mul / 2, scaleW = b.k * (r.widthMul ?? r.mul) / 2;
  expect(a1.key).toBe('u:sheet:' + r.bodyKey);
  expect(a1.source).toBe(b.atlas);
  expect(a1.frame).toBe(f);
  expect(a1.flip).toBe(false); // srcDir=4 (S) is not a flip dir; mirror=false keeps it unflipped
  expect(a1.width).toBe(f.w * scaleW);
  expect(a1.height).toBe(f.h * scaleH);
  expect(a1.px).toBe((f.pivot.x - f.offsetX) / f.w);
  expect(a1.py).toBe((f.pivot.y - f.offsetY) / f.h);
  // flip variants are distinct cache entries
  const flipped = G.glbUnitSheetFrame({ typeId: 'spearman', id: 11 }, sheetSel({ mirror: true }), 0, framesForVectorPose('idle'));
  expect(flipped).not.toBe(a1);
  expect(flipped.flip).not.toBe(a1.flip);
  // different dir/frame gives different geometry
  const other = G.glbUnitSheetFrame({ typeId: 'spearman', id: 11 }, sheetSel({ srcDir: 3, frame: 2 }), 0, framesForVectorPose('idle'));
  expect(other).not.toBe(a1);
});

test('glbUnitSheetFrame shared descriptor is frozen and public glbResolve remains a defensive copy (kind fallback kept)', () => {
  seedBody('characters/spearman');
  const u = { typeId: 'spearman', id: 11 };
  const sheet = G.glbUnitSheetFrame(u, sheetSel(), 0, framesForVectorPose('idle'));
  expect(Object.isFrozen(sheet)).toBe(true);
  const w0 = sheet.width, h0 = sheet.height;
  expect(() => { sheet.width = 1; }).toThrow(); // ESM strict mode; shared descriptor cannot be poisoned
  expect(sheet.width).toBe(w0); expect(sheet.height).toBe(h0);
  // public resolve still returns a fresh mutable copy; mutating it never changes later resolves
  const a = G.glbResolve({ typeId: 'spearman', variant: 11, eraIndex: 0, pose: 'idle' });
  const b = G.glbResolve({ typeId: 'spearman', variant: 11, eraIndex: 0, pose: 'idle' });
  expect(a).not.toBe(b);
  a.weaponKeys.push('MUT'); a.mul = 999;
  const c = G.glbResolve({ typeId: 'spearman', variant: 11, eraIndex: 0, pose: 'idle' });
  expect(c.weaponKeys).not.toContain('MUT'); expect(c.mul).not.toBe(999);
  // non-empty weaponKeys are cloned too; mutating does not leak into the memo
  const r1 = G.glbResolve({ typeId: 'rifleman', variant: 2, eraIndex: 0, pose: 'idle' });
  expect(r1.weaponKeys).toEqual(['rifle']);
  r1.weaponKeys.push('MUT');
  const r2 = G.glbResolve({ typeId: 'rifleman', variant: 2, eraIndex: 0, pose: 'idle' });
  expect(r2.weaponKeys).toEqual(['rifle']);
  // original kind-style fallback (typeId absent) resolves identically to typeId form
  const k = G.glbResolve({ kind: 'spearman', variant: 11, eraIndex: 0, pose: 'idle' });
  expect(k).toEqual(G.glbResolve({ typeId: 'spearman', variant: 11, eraIndex: 0, pose: 'idle' }));
  // shared sheet geometry still matches after public-result mutation attempts
  expect(sheet.width).toBe(w0); expect(sheet.height).toBe(h0);
});

test('pooled display views: new sim object with same id/prototype gets a fresh view, cached canonical stays correct', () => {
  const u1 = { id: 424243, x: 5, y: 5, dir: 4, action: 'idle', typeId: 'spearman', eraIndex: 0 };
  const state = { civUnits: [u1], tick: 1 };
  civMotionFrame(state, 1000);
  const v1 = civDisplayUnit(u1, 1000);
  expect(Object.getPrototypeOf(v1.unit)).toBe(u1);
  const p1 = vectorPoseForUnit(v1.unit, 1, 1000, 0);
  expect(p1.pose).toBe('idle');
  // same sim object keeps its pooled view and never changes prototype
  u1.action = 'walk';
  civMotionFrame(state, 1050);
  const v1b = civDisplayUnit(u1, 1050);
  expect(v1b.unit).toBe(v1.unit);
  expect(Object.getPrototypeOf(v1b.unit)).toBe(u1);
  // replacement sim object with same id: prototype changed -> fresh pooled view (no stale canonical/proto)
  const u2 = { id: 424243, x: 6, y: 6, dir: 4, action: 'idle', typeId: 'spearman', eraIndex: 0 };
  state.civUnits = [u2];
  civMotionFrame(state, 1100);
  const v2 = civDisplayUnit(u2, 1100);
  expect(v2.unit).not.toBe(v1.unit);
  expect(Object.getPrototypeOf(v2.unit)).toBe(u2);
  expect(v2.unit.action).toBe('idle');
  const p2 = vectorPoseForUnit(v2.unit, 2, 1100, 0);
  expect(p2.pose).toBe('idle');
});

test('glbUnitSheetFrame cache survives unit fields change but invalidates with body eviction/reset/failure', () => {
  seedBody('characters/clubman');
  const u = { typeId: 'clubman', id: 5 };
  const s1 = G.glbUnitSheetFrame(u, sheetSel(), 0, framesForVectorPose('idle'));
  expect(s1).toBeTruthy();
  // reset (index/body registry cleared) must not return stale body geometry
  api.reset(); api.setIndex(fixtureIndex());
  seedBody('characters/clubman');
  const s2 = G.glbUnitSheetFrame(u, sheetSel(), 0, framesForVectorPose('idle'));
  expect(s2).toBeTruthy();
  expect(s2).not.toBe(s1);
  expect(s2.width).toBe(s1.width); expect(s2.height).toBe(s1.height); expect(s2.key).toBe(s1.key);
  // failed body -> null (dynamic state, not cached as resolved)
  const bodyKey = 'idx:characters/clubman';
  api.failed(bodyKey);
  expect(G.glbUnitSheetFrame(u, sheetSel(), 0, framesForVectorPose('idle'))).toBeNull();
});

test('vectorPoseForUnit flinch fast path preserves null lastHitTick semantics vs undefined', () => {
  const base = { typeId: 'spearman', id: 3, action: 'idle', eraIndex: 0 };
  const undef = vectorPoseForUnit({ ...base, lastHitTick: undefined }, 5, 1000, 0);
  expect(undef.pose).toBe('idle');
  const nul = vectorPoseForUnit({ ...base, lastHitTick: null }, 5, 1000, 0);
  expect(nul.pose).toBe('hit'); // Number(null) === 0: elapsed 5 < HIT_FLINCH_TICKS
  const str = vectorPoseForUnit({ ...base, lastHitTick: '3' }, 5, 1000, 0);
  expect(str.pose).toBe('hit');
  const late = vectorPoseForUnit({ ...base, lastHitTick: 0 }, 16, 1000, 0);
  expect(late.pose).toBe('idle');
});

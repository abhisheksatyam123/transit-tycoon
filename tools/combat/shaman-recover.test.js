// Shaman render-only recover gesture: heal/support strike uses recover clip when present.
import { expect, test, beforeAll, afterAll } from 'bun:test';
import * as G from '../../js/renderer/glbUnits.js';
import { vectorPoseForUnit } from '../../js/renderer/civVectorUnits.js';
import { CIV_UNIT_BY_ID } from '../../js/config/civUnits.js';
import { resetFeatures, setFeatures } from '../../js/config/features.js';
const PERIOD = CIV_UNIT_BY_ID.shaman.attackCooldown;
function fixtureIndex(withRecover) {
  const clips = { idle: 8, walk: 8, attack: 8, hit: 8, death: 8 };
  if (withRecover) clips.recover = 8;
  return { schema: 'glb-assets/1', units: {}, entries: {
    'characters/stone_age_shaman': { kind: 'anim', dir: 'characters/stone_age_shaman/', era: 'stone_age', clips },
    'characters/clubman': { kind: 'anim', dir: 'characters/clubman/', era: 'stone_age', clips: { idle: 8, walk: 8, attack: 8, hit: 8, death: 8 } },
  } };
}
const shaman = (o = {}) => ({ typeId: 'shaman', id: 9, factionId: 1, x: 10, y: 10, hp: 45, action: 'attack', walkDist: 0, animTick: 0, attackCooldown: PERIOD, lastHitTick: -1, screenDir8: 4, ...o });
function load(withRecover) { G.__glbTest.reset(); G.__glbTest.setIndex(fixtureIndex(withRecover)); globalThis.window = { __renderer: { game: { state: { tick: 2000, civRts: {} } } } }; }
const poseAt = (u, t) => vectorPoseForUnit(u, t, t * 25, 0).pose;
beforeAll(() => { resetFeatures(); setFeatures({ glbUnits: true }); });
afterAll(() => { G.__glbTest.reset(); resetFeatures(); delete globalThis.window; });

test('shaman attack strike renders recover when clip exists, phase stable whole cycle', () => {
  load(true);
  for (let e = 0; e < PERIOD; e++) {
    const sel = vectorPoseForUnit(shaman({ attackCooldown: PERIOD - e }), 2000 + e, (2000 + e) * 25, 0);
    expect(sel.pose).toBe('recover');
    expect(sel.phase).toBeCloseTo(e / PERIOD, 5);
    expect(sel.frame).toBe(Math.floor(e / PERIOD * 8));
  }
  // idle/walk unaffected; hit overrides; no cooldown -> attack fallback
  expect(poseAt(shaman({ action: 'idle' }), 2000)).toBe('idle');
  expect(poseAt(shaman({ action: 'walk' }), 2000)).toBe('walk');
  expect(poseAt(shaman({ lastHitTick: 2005 }), 2006)).toBe('hit');
  expect(poseAt(shaman({ action: 'attack', attackCooldown: 0 }), 2000)).toBe('attack');
  expect(G.glbResolve({ typeId: 'shaman', variant: 1, eraIndex: 0, pose: 'recover' }).clip).toBe('recover');
});

test('old atlas without recover falls back to attack (preserved)', () => {
  load(false);
  expect(poseAt(shaman(), 2000)).toBe('attack');
  expect(G.glbResolve({ typeId: 'shaman', variant: 1, eraIndex: 0, pose: 'recover' }).clip).toBe('attack');
});

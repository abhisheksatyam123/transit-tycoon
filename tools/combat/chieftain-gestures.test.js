// Chieftain visual-only gestures: rally/command windows + strike-anchored ground_slam.
import { expect, test, beforeAll, afterAll } from 'bun:test';
import * as G from '../../js/renderer/glbUnits.js';
import { vectorPoseForUnit } from '../../js/renderer/civVectorUnits.js';
import { CIV_UNIT_BY_ID } from '../../js/config/civUnits.js';
import { resetFeatures, setFeatures } from '../../js/config/features.js';

const PERIOD = CIV_UNIT_BY_ID.chieftain.attackCooldown;
function fixtureIndex(withGestures) {
  const chief = { idle: 8, walk: 8, attack: 8, hit: 8, death: 8 };
  if (withGestures) Object.assign(chief, { rally: 8, command: 8, ground_slam: 8 });
  return { schema: 'glb-assets/1', units: {}, entries: {
    'characters/stone_age_chief': { kind: 'anim', dir: 'characters/stone_age_chief/', era: 'stone_age', clips: chief },
    'characters/clubman': { kind: 'anim', dir: 'characters/clubman/', era: 'stone_age', clips: { idle: 8, walk: 8, attack: 8, hit: 8, death: 8 } },
  } };
}
const chief = (o = {}) => ({ typeId: 'chieftain', id: 42, factionId: 1, x: 10, y: 10, hp: 160, action: 'walk',
  walkDist: 100, animTick: 0, attackCooldown: PERIOD, lastHitTick: -1, screenDir8: 4, ...o });
function load(gestures, startTick = 1000) {
  G.__glbTest.reset(); G.__glbTest.setIndex(fixtureIndex(gestures));
  globalThis.window = { __renderer: { game: { state: { tick: startTick, civRts: { battleLab: { startTick } } } } } };
}
const poseAt = (u, t) => vectorPoseForUnit(u, t, t * 25, 0).pose;
beforeAll(() => { resetFeatures(); setFeatures({ glbUnits: true }); });
afterAll(() => { G.__glbTest.reset(); resetFeatures(); delete globalThis.window; });

test('rally (32 ticks) then command (32 ticks), one-time, during opening walk', () => {
  load(true);
  expect(poseAt(chief(), 1000)).toBe('rally');
  expect(poseAt(chief(), 1031)).toBe('rally');
  expect(poseAt(chief(), 1032)).toBe('command');
  expect(poseAt(chief(), 1063)).toBe('command');
  expect(poseAt(chief(), 1064)).toBe('walk');
  expect(poseAt(chief(), 5000)).toBe('walk');
});

test('hit and death override gestures; no battleLab means no gestures and no sim writes', () => {
  load(true);
  expect(poseAt(chief({ lastHitTick: 1005 }), 1006)).toBe('hit');
  expect(poseAt(chief({ action: 'dead' }), 1010)).toBe('death');
  load(true, 0); globalThis.window.__renderer.game.state.civRts = {};
  const u = chief(); const before = JSON.stringify(u);
  expect(poseAt(u, 10)).toBe('walk');
  expect(JSON.stringify(u)).toBe(before);
});

test('ground_slam anchored to strike tick: stable whole cycle, all 8 frames, no mid-cycle flip', () => {
  load(true);
  const S = 1032; // strike tick; bucket floor(1032/24)=43, 43%4=3 -> slam cycle
  for (let e = 0; e < PERIOD; e++) {
    const sel = vectorPoseForUnit(chief({ action: 'attack', attackCooldown: PERIOD - e }), S + e, (S + e) * 25, 0);
    expect(sel.pose).toBe('ground_slam');
    expect(sel.phase).toBeCloseTo(e / PERIOD, 5);
    expect(sel.frame).toBe(Math.floor(e / PERIOD * 8));
  }
  // bucket 41 (strike 1000): standard attack for the whole cycle
  for (let e = 0; e < PERIOD; e++)
    expect(poseAt(chief({ action: 'attack', attackCooldown: PERIOD - e }), 1000 + e)).toBe('attack');
  // viewer fallback: no countdown -> standard attack
  expect(poseAt(chief({ action: 'attack', attackCooldown: 0 }), S)).toBe('attack');
  expect(G.glbFrameIndex('ground_slam', 8, 0, 8, 0)).toBe(0);
  expect(G.glbFrameIndex('ground_slam', 8, 0, 8, 0.999)).toBe(7);
});

test('old 5-clip atlas falls back same-body (walk/attack); other units unchanged', () => {
  load(false);
  expect(poseAt(chief(), 1010)).toBe('walk');
  expect(poseAt(chief({ action: 'attack', attackCooldown: PERIOD }), 1032)).toBe('attack');
  expect(G.glbResolve({ typeId: 'chieftain', variant: 1, eraIndex: 0, pose: 'rally' }).clip).toBe('idle');
  expect(G.glbResolve({ typeId: 'chieftain', variant: 1, eraIndex: 0, pose: 'ground_slam' }).clip).toBe('attack');
  load(true);
  const club = { typeId: 'clubman', id: 7, factionId: 1, x: 0, y: 0, action: 'walk', walkDist: 50, animTick: 0, attackCooldown: PERIOD, lastHitTick: -1, screenDir8: 4 };
  expect(poseAt(club, 1010)).toBe('walk');
  expect(poseAt({ ...club, action: 'attack' }, 1032)).toBe('attack');
});

test('clip mapping and same-body fallbacks', () => {
  expect(G.glbClipForPose('rally')).toBe('rally');
  expect(G.glbClipForPose('command')).toBe('command');
  expect(G.glbClipForPose('ground_slam')).toBe('ground_slam');
  expect(G.glbClipForPoseIn('ground_slam', { attack: 8 })).toBe('attack');
  expect(G.glbClipForPoseIn('rally', { walk: 8 })).toBe('walk');
});

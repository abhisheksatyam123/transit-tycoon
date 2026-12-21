// Clubman (characters/clubman stem): 5-clip atlas idle/walk/attack/hit/death, 8 frames each.
// Fresh sheet-direct bake at common 64px figure scale; stored dirs S/SW/W/NW/N plus
// flip mirrors SE/E/NE. Validates real index+atlas consistency (digests computed at
// test time, so a legitimate re-import with a regenerated index still passes) and
// that the existing runtime/viewer resolvers pick hit/attack/death with no new mapping.
import { expect, test, beforeAll, afterAll } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as G from '../../js/renderer/glbUnits.js';
import * as V from '../../js/renderer/civVectorUnits.js';
import { roleSilhouetteFor } from '../../js/renderer/roleSilhouette.js';
import { resetFeatures, setFeatures } from '../../js/config/features.js';
import { ROLES, defaultClipFor, chooseClipFor, clipLabel } from '../../assets/characters/bodiesClipModel.js';

const read = (rel) => readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
const idx = JSON.parse(read('assets/glb/index.json'));
const KEY = 'characters/clubman';
const CLIPS5 = ['idle', 'walk', 'attack', 'hit', 'death'];
const DIRS5 = ['S', 'SW', 'W', 'NW', 'N'];
const MIRROR = { SE: 'flip(SW)', E: 'flip(W)', NE: 'flip(NW)' };

beforeAll(() => {
  resetFeatures();
  // sprite atlases are unconditional (no glbUnits flag)
  G.__glbTest.reset();
  G.__glbTest.setIndex(idx);
});
afterAll(() => { G.__glbTest.reset(); resetFeatures(); });

test('index+atlas manifest: exactly 5 clips x8f, 5 stored dirs, 64px, rects in bounds, mirrors complete', () => {
  const e = idx.entries[KEY];
  expect(e).toBeTruthy();
  expect(e.role).toBe('clubman');
  expect(e.era).toBe('stone_age');
  expect(Object.keys(e.clips).sort()).toEqual([...CLIPS5].sort());
  for (const c of CLIPS5) expect(e.clips[c]).toBe(8);
  expect(e.dirs).toEqual(DIRS5);
  expect(e.pxPerUnit).toBe(64);
  expect(e.figurePx).toBe(64);
  const atlas = JSON.parse(read('assets/glb/' + KEY + '/atlas.json'));
  expect(atlas.role).toBe('clubman');
  expect(Object.keys(atlas.clips).sort()).toEqual([...CLIPS5].sort());
  expect(atlas.figurePx).toBe(64);
  expect(atlas.pxPerUnit).toBe(atlas.figurePx);
  expect(atlas.dirs).toEqual(DIRS5);
  expect(atlas.mirror).toEqual(MIRROR);
  expect(atlas.frames.length).toBe(5 * 5 * 8);
  for (const clip of CLIPS5) {
    expect(atlas.clips[clip].frames).toBe(8);
    for (const dir of DIRS5) {
      const fs = atlas.frames.filter((f) => f.clip === clip && f.dir === dir);
      expect(fs.length).toBe(8);
      expect(fs.map((f) => f.frame).sort((x, y) => x - y)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    }
  }
  // Every frame rect inside the atlas image bounds; no frame escapes its cell row/col.
  for (const f of atlas.frames) {
    expect(f.x).toBeGreaterThanOrEqual(0);
    expect(f.y).toBeGreaterThanOrEqual(0);
    expect(f.x + f.w).toBeLessThanOrEqual(atlas.size.w);
    expect(f.y + f.h).toBeLessThanOrEqual(atlas.size.h);
    expect(f.w).toBeGreaterThan(0);
    expect(f.h).toBeGreaterThan(0);
  }
  // Loop semantics: idle/walk/attack loop (matches old Clubman/Chief/Spearman);
  // hit and death are one-shots.
  expect(atlas.clips.idle.loop).toBe(true);
  expect(atlas.clips.walk.loop).toBe(true);
  expect(atlas.clips.attack.loop).toBe(true);
  expect(atlas.clips.hit.loop).toBe(false);
  expect(atlas.clips.death.loop).toBe(false);
  // fps consistent with frames/duration for every clip.
  for (const clip of CLIPS5) {
    const c = atlas.clips[clip];
    expect(c.fps).toBeGreaterThan(0);
    expect(c.duration).toBeGreaterThan(0);
    expect(Math.abs(c.frames / c.duration - c.fps)).toBeLessThan(0.01);
  }
});

test('atlas PNG digest/bytes match index at test time (dynamic, re-import safe)', () => {
  const e = idx.entries[KEY];
  expect(e.atlasRevision).toMatch(/^[0-9a-f]{16}$/);
  const png = readFileSync(new URL('../../assets/glb/' + e.dir + 'atlas.png', import.meta.url));
  expect(e.atlasRevision).toBe(createHash('sha256').update(png).digest('hex').slice(0, 16));
  expect(e.bytes).toBe(png.length);
  expect(G.atlasRevisionFor(e)).toBe(e.atlasRevision);
});

test('viewer: default clip is attack, label Club strike, and attack is an available clip', () => {
  const e = idx.entries[KEY];
  expect(ROLES.clubman).toMatchObject({ name: 'Clubman', action: 'Club strike' });
  expect(defaultClipFor('clubman')).toBe('attack');
  expect(clipLabel('attack', 'clubman')).toBe('Club strike');
  expect(e.clips[defaultClipFor('clubman')]).toBe(8);
  // Viewer switching keeps shared clips and lands on attack for the Clubman.
  expect(chooseClipFor('clubman', { idle: 8, walk: 8, attack: 8, hit: 8, death: 8 }, 'farm')).toBe('attack');
  expect(chooseClipFor('clubman', { idle: 8, walk: 8, attack: 8, hit: 8, death: 8 }, 'hit')).toBe('hit');
  expect(chooseClipFor('clubman', { idle: 8, walk: 8, attack: 8, hit: 8, death: 8 }, 'walk')).toBe('walk');
});

test('runtime resolver: attack/hit/death (+work poses) pick real Clubman clips, no new mapping', () => {
  const r = (pose, carry = null, variant = 1) => G.glbResolve({ typeId: 'clubman', variant, eraIndex: 0, pose, carry });
  for (const pose of ['attack', 'chop', 'mine', 'build', 'forage']) {
    const x = r(pose);
    expect(x).not.toBeNull();
    expect(x.entryKey).toBe(KEY);
    expect(x.clip).toBe('attack');
  }
  expect(r('hit')).toMatchObject({ entryKey: KEY, clip: 'hit' });
  expect(r('death')).toMatchObject({ entryKey: KEY, clip: 'death' });
  expect(r('idle')).toMatchObject({ entryKey: KEY, clip: 'idle' });
  expect(r('walk')).toMatchObject({ entryKey: KEY, clip: 'walk' });
  expect(r('haul', 'wood')).toMatchObject({ entryKey: KEY, clip: 'walk' });
  // Direct helper agrees with the resolver for every pose.
  expect(G.glbClipForPoseIn('attack', idx.entries[KEY].clips)).toBe('attack');
  expect(G.glbClipForPoseIn('hit', idx.entries[KEY].clips)).toBe('hit');
  expect(G.glbClipForPoseIn('death', idx.entries[KEY].clips)).toBe('death');
  // Vector pose normalization is unchanged: clubman has no farm pose (falls to idle).
  expect(V.normalizeVectorPose('clubman', 'farm')).toBe('idle');
  expect(V.normalizeVectorPose('clubman', 'attack')).toBe('attack');
  // Silhouette scale entry unchanged (per-atlas figurePx carries the 64px scale).
  expect(roleSilhouetteFor('clubman')).toEqual({ roleKey: 'clubman', height: 0.89, width: 0.97 });
  expect(roleSilhouetteFor(KEY)).toEqual({ roleKey: KEY, height: 0.89, width: 0.97 });
});

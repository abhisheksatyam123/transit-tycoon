// Farmer (reused villager_stone_age_male stem): 5-clip atlas idle/walk/farm/hit/death.
// The farm clip replaces the old attack for Farmer work/tool-swing poses only; female gatherer,
// miner, Shaman, Chieftain and every other unit keep their own clips and scales.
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
const FARMER = 'villager_stone_age_male';
const FARMER_5 = { idle: 8, walk: 8, farm: 8, hit: 8, death: 8 };
const LEGACY_FARMER = { idle: 8, walk: 8, attack: 8, death: 8 };
const ATTACK_UNIT = { idle: 8, walk: 8, attack: 8, hit: 8, death: 8 };
const SHAMAN_5 = { idle: 8, walk: 8, recover: 8, hit: 8, death: 8 };

beforeAll(() => {
  resetFeatures();
  // sprite atlases are unconditional (no glbUnits flag)
  G.__glbTest.reset();
  G.__glbTest.setIndex(idx);
});

afterAll(() => {
  G.__glbTest.reset();
  resetFeatures();
});

test('viewer role: Farmer defaults to explicit Farm clip and label, other roles keep theirs', () => {
  expect(ROLES[FARMER]).toMatchObject({ name: 'Farmer', action: 'Farm', clip: 'farm' });
  expect(defaultClipFor(FARMER)).toBe('farm');
  expect(clipLabel('farm', FARMER)).toBe('Farm');
  expect(clipLabel('farm')).toBe('Farm');
  // Shaman + other attack units are untouched.
  expect(ROLES.stone_age_shaman).toMatchObject({ name: 'Shaman', action: 'Recover', clip: 'recover' });
  expect(defaultClipFor('stone_age_shaman')).toBe('recover');
  expect(defaultClipFor('clubman')).toBe('attack');
  expect(clipLabel('attack', 'spearman')).toBe('Thrust');
  expect(clipLabel('recover', 'stone_age_shaman')).toBe('Recover');
});

test('viewer switching: legacy attack becomes farm, shared clips stay, other units stay attack/recover', () => {
  // Farmer loaded with the 5 new clips: old generic attack selection is replaced by farm.
  expect(chooseClipFor(FARMER, FARMER_5, 'attack')).toBe('farm');
  expect(chooseClipFor(FARMER, FARMER_5, 'walk')).toBe('walk');
  expect(chooseClipFor(FARMER, FARMER_5, 'hit')).toBe('hit');
  expect(chooseClipFor(FARMER, FARMER_5, 'death')).toBe('death');
  expect(chooseClipFor(FARMER, FARMER_5, 'farm')).toBe('farm');
  // Switching units keeps valid shared clips and selects the new role action.
  expect(chooseClipFor('clubman', ATTACK_UNIT, 'farm')).toBe('attack');
  expect(chooseClipFor(FARMER, FARMER_5, 'recover')).toBe('farm');
  expect(chooseClipFor('stone_age_shaman', SHAMAN_5, 'farm')).toBe('recover');
  expect(chooseClipFor('stone_age_shaman', SHAMAN_5, 'walk')).toBe('walk');
  // Legacy Farmer atlas (attack, no farm): never keeps the obsolete attack action; falls to idle/walk.
  expect(chooseClipFor(FARMER, LEGACY_FARMER, 'attack')).toBe('idle');
  expect(chooseClipFor(FARMER, LEGACY_FARMER, 'walk')).toBe('walk');
  // Other units on an atlas without farm still default to attack.
  expect(chooseClipFor('clubman', ATTACK_UNIT, 'attack')).toBe('attack');
});

test('viewer HTML wires a Farmer-only Farm button and preserves Shaman/Chief-only buttons', () => {
  const html = read('assets/characters/bodies.html');
  const js = read('assets/characters/bodies.js');
  expect(html).toMatch(/class="clip-btn farmer-only" data-clip="farm"[^>]*hidden>Farm</);
  expect(html).toMatch(/class="clip-btn clip-action" data-clip="attack"/);
  expect(html).toMatch(/class="clip-btn shaman-only" data-clip="recover"/);
  expect(html).not.toMatch(/data-clip="farm"[^>]*(shaman-only|chief-only)|(shaman-only|chief-only)[^>]*data-clip="farm"/);
  expect(js).toMatch(/farmer-only'\)\) b\.hidden = !\(state\.unit === 'villager_stone_age_male' && hasClip\(u, 'farm'\)\)/);
  expect(js).toMatch(/shaman-only'\)\) b\.hidden = !\(state\.unit === 'stone_age_shaman' && hasClip\(u, b\.dataset\.clip\)\)/);
  // action slot still hides for non-attack roles (Farmer Farm + Shaman Recover use their own button)
  expect(js).toMatch(/actionClip !== 'attack'/);
});

test('production atlas/index: Farmer has 5 clips x 5 dirs x 8 frames at figure 64px, revision matches PNG', () => {
  const e = idx.entries['characters/' + FARMER];
  expect(e).toBeTruthy();
  expect(e.role).toBe('farmer');
  expect(e.era).toBe('stone_age');
  expect(Object.keys(e.clips).sort()).toEqual(['death', 'farm', 'hit', 'idle', 'walk']);
  for (const c of ['idle', 'farm', 'walk', 'hit', 'death']) expect(e.clips[c]).toBe(8);
  const atlas = JSON.parse(read('assets/glb/characters/' + FARMER + '/atlas.json'));
  expect(atlas.role).toBe('farmer');
  expect(Object.keys(atlas.clips).sort()).toEqual(['death', 'farm', 'hit', 'idle', 'walk']);
  expect(atlas.figurePx).toBe(64);
  expect(atlas.frames.length).toBe(5 * 5 * 8);
  for (const clip of ['idle', 'farm', 'walk', 'hit', 'death']) {
    for (const dir of ['S', 'SW', 'W', 'NW', 'N']) {
      expect(atlas.frames.filter((f) => f.clip === clip && f.dir === dir).length).toBe(8);
    }
  }
  expect(atlas.frames.some((f) => f.clip === 'farm' && f.dir === 'S' && f.frame === 0)).toBe(true);
  const rev = G.atlasRevisionFor(e);
  expect(e.atlasRevision).toMatch(/^[0-9a-f]{16}$/);
  const png = readFileSync(new URL('../../assets/glb/' + e.dir + 'atlas.png', import.meta.url));
  expect(e.atlasRevision).toBe(createHash('sha256').update(png).digest('hex').slice(0, 16));
  expect(e.bytes).toBe(png.length);
  expect(rev).toBe(e.atlasRevision);
});

test('runtime selection: Farmer work/tool-swing poses use farm; idle/walk/hit/death and scale stay intact', () => {
  const r = (pose, carry = null, variant = 2) => G.glbResolve({ typeId: 'villager', variant, eraIndex: 0, pose, carry });
  // even id -> Farmer entry; no attack clip, so existing attack/chop/build/tool swings resolve to farm
  for (const pose of ['attack', 'chop', 'build', 'farm']) {
    const x = r(pose);
    expect(x).not.toBeNull();
    expect(x.entryKey).toBe('characters/' + FARMER);
    expect(x.clip).toBe('farm');
  }
  expect(r('idle')).toMatchObject({ entryKey: 'characters/' + FARMER, clip: 'idle', roleKey: 'villager', mul: 1, widthMul: 1 });
  expect(r('walk')).toMatchObject({ entryKey: 'characters/' + FARMER, clip: 'walk' });
  expect(r('haul', 'wood')).toMatchObject({ entryKey: 'characters/' + FARMER, clip: 'walk' });
  // hit + death clips are recognized on the Farmer entry
  expect(r('hit')).toMatchObject({ entryKey: 'characters/' + FARMER, clip: 'hit' });
  expect(r('death')).toMatchObject({ entryKey: 'characters/' + FARMER, clip: 'death' });
  // scale: Farmer stays the common villager 1.00x1.00 baseline; gatherer/miner silhouettes unchanged
  expect(roleSilhouetteFor('villager')).toEqual({ roleKey: 'villager', height: 1, width: 1 });
  expect(roleSilhouetteFor('characters/' + FARMER)).toEqual({ roleKey: 'characters/' + FARMER, height: 1, width: 1 });
  expect(roleSilhouetteFor('characters/villager_stone_age_female').height).toBeCloseTo(0.93, 5);
  expect(roleSilhouetteFor('characters/stone_age_miner').width).toBeCloseTo(1.06, 5);
});

test('runtime fallback is farm only when the entry actually owns a farm clip; other roles keep attack/gather', () => {
  expect(G.glbClipForPoseIn('attack', { idle: 8, walk: 8, attack: 8 })).toBe('attack');
  expect(G.glbClipForPoseIn('attack', FARMER_5)).toBe('farm');
  expect(G.glbClipForPoseIn('chop', { idle: 8, attack: 8 })).toBe('attack');
  expect(G.glbClipForPoseIn('chop', { idle: 8, farm: 8 })).toBe('farm');
  expect(G.glbClipForPoseIn('farm', { idle: 8, attack: 8 })).toBe('attack');
  expect(G.glbClipForPoseIn('farm', FARMER_5)).toBe('farm');
  expect(V.normalizeVectorPose('villager', 'farm')).toBe('farm');
  expect(V.normalizeVectorPose('clubman', 'farm')).toBe('idle');
});

test('runtime overrides preserved: female gatherer, miner, Shaman, Chieftain and other attackers unchanged', () => {
  const r = (typeId, pose, variant = 1, carry = null) => G.glbResolve({ typeId, variant, eraIndex: 0, pose, carry });
  // odd-id default and any food job -> female gatherer, attack stays her own attack
  expect(r('villager', 'idle')).toMatchObject({ entryKey: 'characters/villager_stone_age_female', clip: 'idle' });
  expect(r('villager', 'attack')).toMatchObject({ entryKey: 'characters/villager_stone_age_female', clip: 'attack' });
  expect(r('villager', 'forage', 2)).toMatchObject({ entryKey: 'characters/villager_stone_age_female' });
  expect(r('villager', 'walk', 2, 'food')).toMatchObject({ entryKey: 'characters/villager_stone_age_female', clip: 'walk' });
  expect(r('villager', 'attack', 2, 'food')).toMatchObject({ entryKey: 'characters/' + FARMER, clip: 'farm' });
  // mining job always -> miner entry (attack/walk/death from the miner atlas), even for even Farmer id
  expect(r('villager', 'mine', 2)).toMatchObject({ entryKey: 'characters/stone_age_miner', clip: 'attack' });
  expect(r('villager', 'haul', 2, 'stone')).toMatchObject({ entryKey: 'characters/stone_age_miner', clip: 'walk' });
  expect(r('villager', 'death', 2, 'gold')).toMatchObject({ entryKey: 'characters/stone_age_miner', clip: 'death' });
  // Other Stone Age attack units keep their attack clip (no global work substitution).
  for (const typeId of ['clubman', 'spearman', 'stone_age_archer', 'chieftain', 'oldman']) {
    const x = r(typeId, 'attack', 1);
    expect(x).not.toBeNull();
    expect(x.clip).toBe('attack');
    expect(x.entryKey).not.toBe('characters/' + FARMER);
  }
  // Shaman gesture clip remains recover (never farm).
  expect(r('shaman', 'recover', 1)).toMatchObject({ entryKey: 'characters/stone_age_shaman', clip: 'recover' });
});

test('runtime hit flinch recognizes the Farmer hit clip for idle base pose', () => {
  const sel = V.vectorPoseForUnit(
    { typeId: 'villager', id: 2, action: 'idle', lastHitTick: 10, x: 0, y: 0, dir: 0 },
    12, 1000, 0,
  );
  expect(sel.pose).toBe('hit');
  expect(Number.isFinite(sel.phase)).toBe(true);
  const r = G.glbResolve({ typeId: 'villager', variant: 2, eraIndex: 0, pose: 'hit' });
  expect(r.clip).toBe('hit');
});

test('actual baked draw: continuous phase samples ALL 8 farm frames for every Farmer work pose', () => {
  // Trace: normalizeVectorPose -> vectorPoseForUnit (phase=(sec%cycleSec)/cycleSec, unquantized)
  // -> glbClipForPoseIn (farm fallback) -> glbFrameIndex(clip,8,frame,framesForVectorPose,phase).
  // WORK_FRAMES=4 quantizes only the vector `frame`; with finite phase, glbFrameIndex uses
  // floor(phase*8), so no half-frame sampling. Sweep ticks over >=1 full period per pose.
  const poses = ['attack', 'chop', 'mine', 'build', 'forage', 'farm'];
  for (const raw of poses) {
    const seen = new Set();
    for (let tick = 0; tick < 240; tick++) { // 6s @40tps, > every work cycle
      const sel = V.vectorPoseForUnit({ typeId: 'villager', action: raw, animTick: tick, dir8: 4 }, tick, 0, 0, 'villager');
      const clip = G.glbClipForPoseIn(sel.pose, FARMER_5);
      // even-id Farmer is the owner here; resolver entry-carry override tested above, clip is what matters
      if (raw === 'attack' || raw === 'chop' || raw === 'mine' || raw === 'build' || raw === 'forage') expect(clip).toBe('farm');
      const baked = G.glbFrameIndex(clip, 8, sel.frame, V.framesForVectorPose(sel.pose), sel.phase);
      seen.add(baked);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  }
  // Direct farm pose period == atlas period 0.8s: phase at tick t is (t/40 mod 0.8)/0.8; 8 frames in 32 ticks.
  const seq = [];
  for (let tick = 0; tick < 32; tick++) {
    const sel = V.vectorPoseForUnit({ typeId: 'villager', action: 'farm', animTick: tick, dir8: 4 }, tick, 0, 0, 'villager');
    seq.push(G.glbFrameIndex('farm', 8, sel.frame, V.framesForVectorPose(sel.pose), sel.phase));
  }
  // tick/40 in float: boundaries at exact 1/8 steps may land either side; assert set + monotonic + period wrap instead of exact equality
  expect([...new Set(seq)].sort((a,b)=>a-b)).toEqual([0,1,2,3,4,5,6,7]);
  expect(seq.every((v,i)=>i===0||v>=seq[i-1])).toBe(true);
  const sel32 = V.vectorPoseForUnit({ typeId: 'villager', action: 'farm', animTick: 32, dir8: 4 }, 32, 0, 0, 'villager');
  expect(G.glbFrameIndex('farm', 8, sel32.frame, V.framesForVectorPose(sel32.pose), sel32.phase)).toBe(0); // wraps after exactly 32 ticks = 0.8s
  // Attack cadence preserved for non-Farmer atlases: attack pose still 1.0s cycle via pose itself,
  // and a clubman-shaped atlas still resolves attack (not farm).
  expect(G.glbClipForPoseIn('attack', ATTACK_UNIT)).toBe('attack');
  expect(G.glbBakedFrame(0, 4, 8)).toBe(0); expect(G.glbBakedFrame(1, 4, 8)).toBe(2); // no-phase fallback stays even-only (unused when phase passed)
});

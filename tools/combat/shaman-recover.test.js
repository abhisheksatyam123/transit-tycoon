// Shaman Healing Pulse: real cast tick drives the 8-frame 0.8s Recover clip; offensive attacks never fake it.
import { expect, test, beforeAll, afterAll } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as G from '../../js/renderer/glbUnits.js';
import { vectorPoseForUnit } from '../../js/renderer/civVectorUnits.js';
import { CIV_UNIT_BY_ID, SHAMAN_HEALING_PULSE } from '../../js/config/civUnits.js';
import { resetFeatures, setFeatures } from '../../js/config/features.js';
import { BATTLE_VFX_KINDS, drawBattleVfxEvent } from '../../js/renderer/models/civBattleVfx.js';
const PERIOD = CIV_UNIT_BY_ID.shaman.attackCooldown;
const CAST_TICKS = SHAMAN_HEALING_PULSE.castTicks; // 32 ticks = 0.8s at 40 TPS
const HIT_TICKS = SHAMAN_HEALING_PULSE.castHitTicks; // 16 = clip midpoint
const SHAMAN_CLIPS = { idle: 8, walk: 8, recover: 8, hit: 8, death: 8 };
function fixtureIndex(shamanClips = SHAMAN_CLIPS) {
  return { schema: 'glb-assets/1', units: {}, entries: {
    'characters/stone_age_shaman': { kind: 'anim', dir: 'characters/stone_age_shaman/', era: 'stone_age', clips: shamanClips },
    'characters/clubman': { kind: 'anim', dir: 'characters/clubman/', era: 'stone_age', clips: { idle: 8, walk: 8, attack: 8, hit: 8, death: 8 } },
    'characters/spearman': { kind: 'anim', dir: 'characters/spearman/', era: 'stone_age', clips: { idle: 8, walk: 8, attack: 8, gather: 8, hit: 8, death: 8 } },
  } };
}
const shaman = (o = {}) => ({ typeId: 'shaman', id: 9, factionId: 1, x: 10, y: 10, hp: 45, action: 'attack', walkDist: 0, animTick: 0, attackCooldown: PERIOD, lastHitTick: -1, screenDir8: 4, ...o });
const clubman = (o = {}) => ({ typeId: 'clubman', id: 7, factionId: 1, x: 10, y: 10, hp: 45, action: 'attack', walkDist: 0, animTick: 0, attackCooldown: 30, lastHitTick: -1, screenDir8: 4, ...o });
function load(shamanClips) { G.__glbTest.reset(); G.__glbTest.setIndex(fixtureIndex(shamanClips)); globalThis.window = { __renderer: { game: { state: { tick: 2000, civRts: {} } } } }; }
const selAt = (u, t) => vectorPoseForUnit(u, t, t * 25, 0);
const poseAt = (u, t) => selAt(u, t).pose;
beforeAll(() => { resetFeatures(); setFeatures({ glbUnits: true }); });
afterAll(() => { G.__glbTest.reset(); resetFeatures(); delete globalThis.window; });

test('cast config is 32 ticks (0.8s @ 40TPS) with burst at midpoint 16', () => {
  expect(CAST_TICKS).toBe(32);
  expect(HIT_TICKS).toBe(16);
  expect(HIT_TICKS).toBe(CAST_TICKS / 2);
});

test('shamanCastTick drives the full 8-frame Recover clip over idle/walk/attack; burst at midpoint', () => {
  load();
  // Cast may start at tick 0 (absolute start tick 0 is valid): full 32-tick clip, 8 frames x 4 ticks.
  for (let e = 0; e < CAST_TICKS; e++) {
    const sel = selAt(shaman({ action: 'idle', shamanCastTick: 0 }), e);
    expect(sel.pose).toBe('recover');
    expect(sel.phase).toBeCloseTo(e / CAST_TICKS, 5);
    expect(sel.frame).toBe(Math.floor((e / CAST_TICKS) * 8));
  }
  // Frame sequence covers all 8 frames once over 0.8s (4 ticks/frame at 40 TPS).
  const frames = Array.from({ length: CAST_TICKS }, (_, e) => selAt(shaman({ action: 'idle', shamanCastTick: 500 }), 500 + e).frame);
  expect(frames).toEqual([0,0,0,0, 1,1,1,1, 2,2,2,2, 3,3,3,3, 4,4,4,4, 5,5,5,5, 6,6,6,6, 7,7,7,7]);
  // Recovery cast overrides idle, walk and offensive attack alike.
  for (const action of ['idle', 'walk', 'attack']) {
    const u = shaman({ action, shamanCastTick: 2000, attackCooldown: PERIOD - 5 });
    expect(poseAt(u, 2000)).toBe('recover');
    expect(poseAt(u, 2000 + HIT_TICKS)).toBe('recover');
    expect(selAt(u, 2000 + HIT_TICKS).frame).toBe(4); // midpoint burst frame
    expect(poseAt(u, 2000 + CAST_TICKS - 1)).toBe('recover');
  }
  // No cast tick: normal poses, and ordinary offensive attacks never borrow the healing clip.
  expect(poseAt(shaman({ action: 'idle' }), 2000)).toBe('idle');
  expect(poseAt(shaman({ action: 'walk' }), 2000)).toBe('walk');
  expect(poseAt(shaman({ action: 'attack', attackCooldown: PERIOD - 5 }), 2005)).toBe('attack');
  expect(poseAt(shaman({ action: 'attack', attackCooldown: 0 }), 2000)).toBe('attack');
  // The Shaman action clip (viewer) is still recover, but the generic attack pose never falls back to it.
  expect(G.glbResolve({ typeId: 'shaman', variant: 1, eraIndex: 0, pose: 'recover' }).clip).toBe('recover');
  expect(G.glbResolve({ typeId: 'shaman', variant: 1, eraIndex: 0, pose: 'attack' }).clip).toBe('idle');
  expect(G.glbClipForPoseIn('attack', SHAMAN_CLIPS)).toBe('idle');
  // Other characters unchanged.
  expect(poseAt(clubman(), 2000)).toBe('attack');
  expect(G.glbResolve({ typeId: 'clubman', variant: 1, eraIndex: 0, pose: 'attack' }).clip).toBe('attack');
  expect(G.glbResolve({ typeId: 'spearman', variant: 1, eraIndex: 0, pose: 'attack' }).clip).toBe('attack');
});

test('cast timing ends cleanly, rejects stale/future state, and yields to hit then death', () => {
  load();
  const casting = shaman({ action: 'idle', shamanCastTick: 2000 });
  // Expired cast: stale castTick (clock jump/paused sim) does not loop the clip indefinitely.
  expect(poseAt(casting, 2000 + CAST_TICKS)).toBe('idle');
  expect(poseAt(casting, 2000 + CAST_TICKS + 40)).toBe('idle');
  // Cast tick in the future or invalid: no animation.
  expect(poseAt(casting, 1999)).toBe('idle');
  expect(poseAt(shaman({ action: 'idle', shamanCastTick: -4 }), 2000)).toBe('idle');
  expect(poseAt(shaman({ action: 'idle', shamanCastTick: NaN }), 2000)).toBe('idle');
  // Hit flinch wins during its 16-tick window, then the cast resumes and finishes on time.
  const hit = shaman({ action: 'idle', shamanCastTick: 2000, lastHitTick: 2005 });
  expect(poseAt(hit, 2006)).toBe('hit');
  expect(poseAt(hit, 2021)).toBe('recover');
  expect(selAt(hit, 2021).frame).toBe(Math.floor(((2021 - 2000) / CAST_TICKS) * 8));
  // Death wins even if a stale cast tick survived on the object.
  expect(poseAt(shaman({ action: 'dead', shamanCastTick: 2000 }), 2005)).toBe('death');
});

test('old atlas without recover falls back to attack (cast ignored, no recover clip)', () => {
  load({ idle: 8, walk: 8, attack: 8, hit: 8, death: 8 });
  expect(poseAt(shaman(), 2000)).toBe('attack');
  expect(poseAt(shaman({ action: 'idle', shamanCastTick: 2000 }), 2005)).toBe('idle');
  expect(G.glbResolve({ typeId: 'shaman', variant: 1, eraIndex: 0, pose: 'recover' }).clip).toBe('attack');
});

test('legacy atlas with attack + recover: cast uses recover, plain attack keeps attack', () => {
  load({ ...SHAMAN_CLIPS, attack: 8 });
  expect(poseAt(shaman({ attackCooldown: PERIOD - 4 }), 2004)).toBe('attack');
  expect(poseAt(shaman({ shamanCastTick: 2000, attackCooldown: PERIOD - 4 }), 2004)).toBe('recover');
  expect(selAt(shaman({ shamanCastTick: 2000 }), 2004).phase).toBeCloseTo(4 / CAST_TICKS, 5);
  expect(G.glbResolve({ typeId: 'shaman', variant: 1, eraIndex: 0, pose: 'recover' }).clip).toBe('recover');
  expect(G.glbResolve({ typeId: 'shaman', variant: 1, eraIndex: 0, pose: 'attack' }).clip).toBe('attack');
});

test('production index/atlas: Shaman has 5 clips (no attack), Recover only on cast; others keep attack', () => {
  const idx = JSON.parse(readFileSync(new URL('../../assets/glb/index.json', import.meta.url).pathname, 'utf8'));
  const atlas = JSON.parse(readFileSync(new URL('../../assets/glb/characters/stone_age_shaman/atlas.json', import.meta.url).pathname, 'utf8'));
  const entryClips = idx.entries['characters/stone_age_shaman'].clips;
  expect(Object.keys(entryClips).sort()).toEqual(['death', 'hit', 'idle', 'recover', 'walk']);
  expect(Object.keys(atlas.clips).sort()).toEqual(['death', 'hit', 'idle', 'recover', 'walk']);
  expect(entryClips.attack).toBeUndefined();
  G.__glbTest.reset(); G.__glbTest.setIndex(idx);
  globalThis.window = { __renderer: { game: { state: { tick: 2000, civRts: {} } } } };
  expect(G.glbResolve({ typeId: 'shaman', variant: 1, eraIndex: 0, pose: 'recover' }).clip).toBe('recover');
  expect(G.glbResolve({ typeId: 'shaman', variant: 1, eraIndex: 0, pose: 'attack' }).clip).toBe('idle');
  expect(G.glbResolve({ typeId: 'clubman', variant: 1, eraIndex: 0, pose: 'attack' }).clip).toBe('attack');
  expect(G.glbResolve({ typeId: 'spearman', variant: 1, eraIndex: 0, pose: 'attack' }).clip).toBe('attack');
  expect(poseAt(shaman({ attackCooldown: PERIOD - 3 }), 2003)).toBe('attack');
  expect(poseAt(shaman({ attackCooldown: PERIOD - 3, shamanCastTick: 2000 }), 2003)).toBe('recover');
});

// --- Caster feedback VFX (shaman_heal) -----------------------------------------------------
function recorderCtx() {
  const calls = [];
  const c = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '',
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    translate(x, y) { calls.push(['translate', x, y]); },
    scale(x, y) { calls.push(['scale', x, y]); },
    beginPath() {},
    ellipse(x, y, rx, ry) { calls.push(['ellipse', x, y, rx, ry]); },
    arc(x, y, r) { calls.push(['arc', x, y, r]); },
    moveTo(x, y) { calls.push(['moveTo', x, y]); },
    lineTo(x, y) { calls.push(['lineTo', x, y]); },
    fill() { calls.push(['fill', c.fillStyle]); },
    stroke() { calls.push(['stroke', c.strokeStyle]); },
    createRadialGradient() { calls.push(['radialGradient']); return { addColorStop() {} }; },
  };
  return { ctx: c, calls };
}

test('shaman_heal registered and draws cheap teal-green caster ring + rising plus glyphs with no gradients/shadows', () => {
  expect(BATTLE_VFX_KINDS).toContain('shaman_heal');
  expect(BATTLE_VFX_KINDS).toContain('heal_pulse');
  const { ctx, calls } = recorderCtx();
  drawBattleVfxEvent(ctx, { kind: 'shaman_heal', radius: 4.5, ttl: 0.275, maxTtl: 0.55 }, { x: 120, y: 240, scale: 1, nightAlpha: 0.5, timeSec: 1 });
  expect(calls.some((c) => c[0] === 'translate' && c[1] === 120 && c[2] === 240)).toBe(true);
  // Exactly the caller zoom: no per-patient or extra scale-up.
  expect(calls.filter((c) => c[0] === 'scale')).toEqual([['scale', 1, 1]]);
  expect(calls.some((c) => c[0] === 'radialGradient')).toBe(false);
  // Rings (ellipses) + 5 plus glyphs (2 lineTo each) draw in teal/green tones.
  const ellipses = calls.filter((c) => c[0] === 'ellipse');
  expect(ellipses.length).toBe(3);
  expect(Math.max(...ellipses.map((e) => e[3]))).toBeLessThanOrEqual(40 * 1.4);
  const lines = calls.filter((c) => c[0] === 'lineTo');
  expect(lines.length).toBe(10);
  const strokes = calls.filter((c) => c[0] === 'stroke').map((c) => String(c[1]));
  expect(strokes.length).toBeGreaterThanOrEqual(7);
  expect(strokes.some((s) => /52,211,153|45,212,191|110,231,183|94,234,212/.test(s))).toBe(true);
  expect(strokes.every((s) => /^(rgba\()/.test(s))).toBe(true);
  // Large radius is capped (one compact caster burst, never scaled up by patient count).
  const big = recorderCtx();
  drawBattleVfxEvent(big.ctx, { kind: 'shaman_heal', radius: 999, ttl: 0.275, maxTtl: 0.55 }, { x: 0, y: 0, scale: 1 });
  expect(Math.max(...big.calls.filter((c) => c[0] === 'ellipse').map((e) => e[3]))).toBeLessThanOrEqual(40 * 1.4);
});

test('existing heal_pulse patient effect still renders through the same event machinery', () => {
  const { ctx, calls } = recorderCtx();
  drawBattleVfxEvent(ctx, { kind: 'heal_pulse', radius: 1.1, ttl: 0.275, maxTtl: 0.55 }, { x: 50, y: 60, scale: 1, nightAlpha: 0, timeSec: 1 });
  expect(calls.some((c) => c[0] === 'radialGradient')).toBe(true);
  expect(calls.some((c) => c[0] === 'stroke')).toBe(true);
  expect(calls.some((c) => c[0] === 'lineTo')).toBe(true);
});

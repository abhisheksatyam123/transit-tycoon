// Viewer regression: Shaman has no attack/Staff Cast clip; Recover is its action clip and default selection.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { ROLES, DEFAULT_CLIP, defaultClipFor, chooseClipFor, clipLabel } from '../../assets/characters/bodiesClipModel.js';

const read = (rel) => readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
const SHAMAN_5 = { idle: 8, walk: 8, recover: 8, hit: 8, death: 8 };
const LEGACY_SHAMAN_ATTACK = { idle: 8, walk: 8, attack: 8, hit: 8, death: 8 };
const ATTACK_UNIT = { idle: 8, walk: 8, attack: 8, hit: 8, death: 8 };

test('no Staff Cast label or legacy Shaman attack selection remains in viewer sources', () => {
  for (const rel of ['assets/characters/bodiesClipModel.js', 'assets/characters/bodies.js', 'assets/characters/bodies.html']) {
    expect(read(rel)).not.toMatch(/staff\s*cast/i);
  }
  expect(ROLES.stone_age_shaman).toMatchObject({ name: 'Shaman', action: 'Recover', clip: 'recover' });
  // Shaman role note/tooltip names Healing Pulse as the Recover healing spell while the clip stays Recover.
  expect(ROLES.stone_age_shaman.note).toMatch(/Recover/);
  expect(ROLES.stone_age_shaman.note).toMatch(/Healing Pulse/);
  expect(ROLES.stone_age_shaman.note).toMatch(/healing spell/i);
  expect(read('assets/characters/bodies.js')).toMatch(/R\.note \|\|/);
  expect(read('assets/characters/bodies.html')).toMatch(/data-clip="recover"[^>]*title="[^"]*Healing Pulse[^"]*"/);
  for (const [stem, role] of Object.entries(ROLES)) {
    if (stem !== 'stone_age_shaman') expect(role.action).not.toMatch(/recover/i);
  }
  expect(clipLabel('recover', 'stone_age_shaman')).toBe('Recover');
  expect(ROLES.stone_age_shaman.note).not.toMatch(/staff\s*cast/i);
  expect(clipLabel('attack', 'spearman')).toBe('Thrust');
  expect(clipLabel('attack', 'stone_age_chief')).toBe('Staff strike');
  expect(clipLabel('ground_slam')).toBe('Ground Slam');
});

test('Shaman defaults and initial selection load a valid clip (Recover), others default to attack', () => {
  expect(DEFAULT_CLIP).toBe('attack');
  expect(defaultClipFor('stone_age_shaman')).toBe('recover');
  // initial state for ?character=stone_age_shaman plus atlas load
  expect(chooseClipFor('stone_age_shaman', SHAMAN_5, defaultClipFor('stone_age_shaman'))).toBe('recover');
  expect(chooseClipFor('stone_age_shaman', SHAMAN_5, 'attack')).toBe('recover');
  // recover is mandatory in current atlas; if absent, fall back to idle rather than an invalid clip
  expect(chooseClipFor('stone_age_shaman', { idle: 8, walk: 8, hit: 8, death: 8 }, 'attack')).toBe('idle');
  // not loaded yet: preferred clip is still valid once loaded
  expect(chooseClipFor('stone_age_shaman', null, 'attack')).toBe('recover');
  // every other non-Farmer roster role is unchanged and defaults to its attack clip
  // (Farmer uses the farm action clip; covered in farmer-clips.test.js)
  for (const stem of ['clubman', 'spearman', 'villager_stone_age_female', 'stone_age_miner',
    'stone_age_archer', 'stone_age_chief', 'stone_age_scout', 'stone_age_oldman', 'stone_age_stone_thrower', 'axeman']) {
    expect(defaultClipFor(stem)).toBe('attack');
    expect(chooseClipFor(stem, ATTACK_UNIT, defaultClipFor(stem))).toBe('attack');
    expect(chooseClipFor(stem, ATTACK_UNIT, 'recover')).toBe('attack');
  }
});

test('switching units keeps valid clips and never selects legacy Shaman attack', () => {
  // clubman attack -> Shaman: current attack not valid for Shaman action, selects recover
  expect(chooseClipFor('stone_age_shaman', SHAMAN_5, 'attack')).toBe('recover');
  // Shaman recover -> clubman: recover missing on clubman, selects its attack
  expect(chooseClipFor('clubman', ATTACK_UNIT, 'recover')).toBe('attack');
  // shared clips stay selected across switches
  expect(chooseClipFor('stone_age_shaman', SHAMAN_5, 'walk')).toBe('walk');
  expect(chooseClipFor('clubman', ATTACK_UNIT, 'walk')).toBe('walk');
  expect(chooseClipFor('stone_age_shaman', SHAMAN_5, 'idle')).toBe('idle');
  // legacy Shaman atlas that still carries attack: never keep/select attack when switching from an attack unit
  expect(chooseClipFor('stone_age_shaman', LEGACY_SHAMAN_ATTACK, 'attack')).toBe('idle');
  expect(chooseClipFor('stone_age_shaman', LEGACY_SHAMAN_ATTACK, 'walk')).toBe('walk');
  expect(chooseClipFor('stone_age_shaman', LEGACY_SHAMAN_ATTACK, 'recover')).toBe('idle');
});

test('viewer HTML keeps the attack action slot and the Shaman-only Recover button wired', () => {
  const html = read('assets/characters/bodies.html');
  expect(html).toMatch(/class="clip-btn clip-action" data-clip="attack"/);
  expect(html).toMatch(/class="clip-btn shaman-only" data-clip="recover"/);
  // Shaman-only rows are hidden by reflect() unless the selected unit is Shaman and has the clip
  expect(html).not.toMatch(/data-clip="attack"[^>]*shaman-only|shaman-only[^>]*data-clip="attack"/);
});

test('production viewer roster/atlas data: Shaman has 5 clips without attack and includes recover', () => {
  const idx = JSON.parse(read('assets/glb/index.json'));
  const atlas = JSON.parse(read('assets/glb/characters/stone_age_shaman/atlas.json'));
  const clips = idx.entries['characters/stone_age_shaman'].clips;
  expect(Object.keys(clips).sort()).toEqual(['death', 'hit', 'idle', 'recover', 'walk']);
  expect(Object.keys(atlas.clips).sort()).toEqual(['death', 'hit', 'idle', 'recover', 'walk']);
  expect(chooseClipFor('stone_age_shaman', clips, 'attack')).toBe('recover');
});

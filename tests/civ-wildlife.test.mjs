#!/usr/bin/env bun
/**
 * Targeted wildlife tests (T3b): campaign cats spawn, deer preserved, swipe trigger, death/carcass, save migration.
 * Run: bun tests/civ-wildlife.test.mjs
 * Uses the real Game.create campaign state and real saveMigrate.migrate() (same path as js/simulation/core/save/save.js).
 */
import { Game } from '../js/simulation/core/game.js';
import { seedCivGame, tickCivGame, killCivDeer, findNearestDeer, DEER_CARCASS_FOOD } from '../js/simulation/civ/economy/civHerds.js';
import { migrate } from '../js/simulation/core/save/saveMigrate.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok -', msg); } else { fail++; console.log('  FAIL -', msg); } };

function campaignState(seed) {
  const game = Game.create({ scenario: 'human_history_10k', seed });
  const st = game.state;
  st.civGame = []; st.civGameSeeded = false; st.civUnits = st.civUnits || []; st.civResources = st.civResources || [];
  seedCivGame(st);
  return st;
}

console.log('campaign cats spawn + deer preserved');
for (const seed of [1, 42, 10000]) {
  const st = campaignState(seed);
  const by = {};
  for (const d of st.civGame) by[d.species || 'deer'] = (by[d.species || 'deer'] || 0) + 1;
  ok(by.lion === 1 && by.lioness === 1 && by.tiger === 1 && by.tigress === 1, 'seed ' + seed + ': exactly one each cat (' + JSON.stringify(by) + ')');
  ok(by.deer >= 1 && by.deer <= 20, 'seed ' + seed + ': deer count preserved (' + by.deer + ')');
  ok(st.civGame.length === (by.deer || 0) + 4, 'seed ' + seed + ': total = deer + 4 cats (' + st.civGame.length + ')');
  // Deterministic: re-seed an identical fresh state and compare deer+i positions/hp
  const st2 = campaignState(seed);
  const sig = (s) => s.civGame.map((d) => `:::`).join('|');
  ok(sig(st) === sig(st2), 'seed ' + seed + ': deterministic seeding');
  // Deer-only baseline: deer tuples from a state seeded before cats existed equal first N? Compare deer subset stability across reseeds — positions of deer identical between the two runs above covers RNG preservation.
}

console.log('battle arena exclusion');
{
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const st = game.state;
  st.civGame = []; st.civGameSeeded = true; // arena convention (civBattleLab)
  tickCivGame(st);
  ok(st.civGame.length === 0, 'civGameSeeded=true arena stays empty');
}

console.log('swipe triggers on approach, faces threat, does not reset');
{
  const st = campaignState(42);
  const cat = st.civGame.find((d) => d.species === 'lion');
  ok(!!cat, 'lion present');
  // Threat at distance 1.9 (inside flee radius 2, outside old 1.2): unit east (+x, slightly north)
  const threat = { id: 9001, x: cat.x + 1.9, y: cat.y - 0.4, hp: 50, action: 'walk' };
  st.civUnits = [threat];
  const beforeDir = cat.dir, beforeFace = cat.screenFace;
  tickCivGame(st);
  ok(cat.defensiveSwipeTicks > 0 && cat.defensiveSwipeTicks <= 18, 'swipe triggered at ~2 tiles (ticks=' + cat.defensiveSwipeTicks + ')');
  // Facing: swipeDir should point toward threat (east-ish: dx>0,dy<0 => dir 0, face 1)
  const expectDir = ((Math.round(Math.atan2(-0.4, 1.9) / (Math.PI / 4)) % 8) + 8) % 8;
  ok(cat.swipeDir === expectDir, 'swipe facing threat: swipeDir=' + cat.swipeDir + ' expected=' + expectDir + ' (sim dir kept flee semantics: ' + cat.dir + ', was ' + beforeDir + ')');
  ok(cat.swipeFace === 1, 'swipeFace toward threat east (got ' + cat.swipeFace + ')');
  const t1 = cat.defensiveSwipeTicks;
  // Keep threat close for more ticks: must count DOWN, not reset to 18
  tickCivGame(st); tickCivGame(st);
  ok(cat.defensiveSwipeTicks < t1, 'no reset while active: ' + t1 + ' -> ' + cat.defensiveSwipeTicks);
  // Deer never get the field
  const deer = st.civGame.find((d) => (d.species || 'deer') === 'deer');
  st.civUnits = [{ id: 9002, x: deer.x + 0.5, y: deer.y, hp: 50, action: 'walk' }];
  tickCivGame(st);
  ok(!('defensiveSwipeTicks' in deer) || deer.defensiveSwipeTicks === undefined, 'deer never gain defensiveSwipeTicks');
}

console.log('death + carcass reuse deer yield');
{
  const st = campaignState(42);
  const cat = st.civGame.find((d) => d.species === 'tiger');
  // Native hunt path: nearest lookup then killCivDeer (same call civGathering makes on strike)
  const found = findNearestDeer(st, cat.x, cat.y, 18, false);
  ok(found && found.id === cat.id, 'findNearestDeer finds the cat');
  const res = killCivDeer(st, cat);
  ok(cat.state === 'dead' && cat.hp === 0, 'cat dead after kill');
  ok(res && res.type === 'food' && res.kind === 'carcass', 'carcass resource created');
  ok(res.amount === DEER_CARCASS_FOOD && res.maxAmount === DEER_CARCASS_FOOD, 'carcass yield reuses deer yield ' + DEER_CARCASS_FOOD + ' (got ' + res.amount + ')');
}

console.log('save migration with real campaign fixture');
{
  const game = Game.create({ scenario: 'human_history_10k', seed: 7 });
  const st = game.state;
  st.civGame = []; st.civGameSeeded = false;
  seedCivGame(st);
  ok(st.civGame.some((d) => d.species === 'lion'), 'fixture: seeded cats present before save');
  // Simulate an old save: strip species/swipe from all animals, keep one cat, deep-copy via JSON (real save path)
  const old = JSON.parse(JSON.stringify({ ...st, civGame: st.civGame.map((d) => { const { species, defensiveSwipeTicks, ...rest } = d; return rest; }) }));
  const migrated = migrate(old);
  const target = migrated || old;
  const allHaveSpecies = target.civGame.every((d) => typeof d.species === 'string');
  ok(allHaveSpecies, 'migrated: every animal has species string');
  ok(target.civGame.every((d) => d.species === 'deer'), 'migrated: old-save animals default to deer');
  ok(target.civGame.some((d) => !('defensiveSwipeTicks' in d)), 'migrated: deer carry no swipe field');
  // New-save round trip: cats preserved
  const fresh = JSON.parse(JSON.stringify(st));
  const mig2 = migrate(fresh);
  const t2 = mig2 || fresh;
  const cats = t2.civGame.filter((d) => d.species !== 'deer');
  ok(cats.length === 4 && ['lion', 'lioness', 'tiger', 'tigress'].every((s) => cats.some((d) => d.species === s)), 'migrated: 4 cats preserved (' + cats.map((d) => d.species).join(',') + ')');
  ok(t2.civGame.length <= 24, 'migrated: civGame cap 24 respected (' + t2.civGame.length + ')');
}

console.log(String(pass) + String.fromCharCode(32) + "passed," + String.fromCharCode(32) + String(fail) + " failed");
process.exit(fail ? 1 : 0);

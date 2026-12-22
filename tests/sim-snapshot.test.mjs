#!/usr/bin/env bun
/**
 * js/simworker/snapshot.js against real battles: step, pack, structuredClone with transfer (as postMessage would),
 * apply, and compare the mirror with the source after every commit: values, array order and object identity.
 * The second mode commits only some messages (main thread slower than the sim) and adds spawns, removals and
 * reordering that Battle Lab itself never does. The 2,000 v 2,000 battle is checked in its melee phase only, and
 * one unit has every field named in UNIT_SCHEMA changed (the packer spells those names out).
 *
 *   bun tests/sim-snapshot.test.mjs [id ...]
 */
import { Game } from '../js/simulation/core/game.js';
import { spawnCivUnit, placeCivBuilding } from '../js/simulation/civ/units/civUnits.js';
import {
  createSnapshotPacker, createSnapshotApplier, UNIT_SCHEMA, PROJECTILE_SCHEMA,
} from '../js/simworker/snapshot.js';

// Saves are made from the mirror, so no column may round (compared exactly below).
if (UNIT_SCHEMA.f32.length || PROJECTILE_SCHEMA.f32.length) throw new Error('lossy Float32 snapshot column');
const F32 = new Set();
const ids = process.argv.slice(2);
const SCENARIOS = ids.length ? ids : ['mass_stone_mirror', 'mass_all_mirror', 'mass_ancient_vs_modern', 'mass4k_stone_mirror'];
const MIN_TICKS = 600;
/** Too large to compare at every commit for a whole battle: compare the commits of these ticks, then stop. */
const WINDOWS = ids.length ? {} : { mass4k_stone_mirror: [800, 1000] };

function start(id) {
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const r = game.civSpawnBattleLab({ id });
  if (!r.ok) throw new Error(id + ': ' + r.reason);
  return game;
}

class Mismatch extends Error {}
const fail = (where, a, b) => { throw new Mismatch(where + ': source ' + JSON.stringify(a) + ', mirror ' + JSON.stringify(b)); };

function same(a, b, where) {
  if (a === b) return;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    if (a !== a && b !== b) return;
    fail(where, a, b);
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) fail(where + '.length', a.length, b?.length);
    for (let i = 0; i < a.length; i++) same(a[i], b[i], where + '.' + i);
    return;
  }
  for (const k in a) {
    if (F32.has(k) && typeof a[k] === 'number') { if (Math.fround(a[k]) !== b[k]) fail(where + '.' + k, a[k], b[k]); }
    else same(a[k], b[k], where + '.' + k);
  }
  for (const k in b) if (!(k in a) && b[k] !== undefined) fail(where + '.' + k, undefined, b[k]);
}

/** Same ids in the same order, equal fields, and each id still the object it was at the previous check. */
function sameList(src, dst, known, where) {
  if (src.length !== dst.length) fail(where + '.length', src.length, dst.length);
  const seen = new Map();
  for (let i = 0; i < src.length; i++) {
    const a = src[i], b = dst[i];
    if (!a || !b) { if (a || b) fail(where + '.' + i, a, b); continue; }
    if (a.id !== b.id) fail(where + '.' + i + '.id', a.id, b.id);
    same(a, b, where + '#' + a.id);
    if (known.has(b.id) && known.get(b.id) !== b) fail(where + '#' + a.id + ' identity', 'same object', 'new object');
    seen.set(b.id, b);
  }
  known.clear();
  for (const [k, v] of seen) known.set(k, v);
}

/** Spawns, deaths by removal, reordering, a building and a late unit field: protocol paths the lab does not reach. */
function disturb(state, n) {
  const units = state.civUnits;
  if (n % 97 === 3) spawnCivUnit(state, { factionId: 1 + (n & 1), typeId: 'clubman', x: 40 + (n % 7), y: 40 });
  if (n % 89 === 5 && units.length > 10) units.splice(n % units.length, 2);
  if (n % 113 === 7) units.reverse();
  if (n % 131 === 11) units[n % units.length].note = { at: n, path: [{ x: 1, y: 2 }] };
  if (n % 137 === 13) delete units.find((u) => u.note)?.note;
  if (n === 40) placeCivBuilding(state, { factionId: 1, typeId: 'barracks', x: 20, y: 20, completed: true });
  if (n % 151 === 17 && state.civBuildings.length) state.civBuildings[0].hp -= 1;
  if (n === 400) state.civBuildings.shift();
  // Unit changes the lab makes rarely or never: in place, by key only, and in fields no list names. Early ticks only:
  // the rewritten orders would keep the battle from ending.
  if (n > 400) return;
  const u = units[(n * 31) % units.length];
  if (!u) return;
  if (n % 5 === 0) u.waypoints = [{ x: n, y: 1 }, { x: 2, y: 3 }];
  const walker = units.find((w) => w?.waypoints?.length);
  if (walker && n % 7 === 1) walker.waypoints[walker.waypoints.length - 1].y += 0.25;
  if (walker && n % 11 === 2) walker.waypoints[0].z = n;
  if (walker && n % 13 === 3) delete walker.waypoints[0].z;
  if (n % 17 === 4) u.orderQueue = [...(u.orderQueue || []), { type: 'move', x: n, y: n }];
  const queued = units.find((w) => w?.orderQueue?.length);
  if (queued && n % 19 === 5) queued.orderQueue[0].x += 1;
  if (n % 23 === 6) { delete u.targetJobId; u.targetJobId = n; } // same value set, new key order
  if (n % 29 === 7) delete u.carryType;
  if (n % 37 === 8) delete u.stance; // a column field
  if (n % 41 === 9) u.kills = n;
  const noted = units.find((w) => w?.note);
  if (noted && n % 3 === 0) noted.note.at = n;
}

/** Change every column and by-name field of one unit, one pack each, and expect each change on the mirror. */
function fields() {
  const src = start('mass_stone_mirror').state;
  const mirror = start('mass_stone_mirror').state;
  const packer = createSnapshotPacker(src);
  const applier = createSnapshotApplier(mirror);
  const u = src.civUnits[3];
  const send = (where) => {
    const { message, transfer } = packer.pack();
    applier.receive(structuredClone(message, { transfer }));
    applier.commit();
    same(src.civUnits[3], mirror.civUnits[3], where);
    same(mirror.civUnits[3], src.civUnits[3], where);
  };
  send('first');
  const S = UNIT_SCHEMA;
  let n = 0;
  for (const k of [...S.f64, ...S.i32, ...S.str, ...S.bool, ...S.cold]) {
    n++;
    u[k] = S.f64.includes(k) ? n + 0.125 : S.i32.includes(k) ? 1000 + n : S.str.includes(k) ? 'v' + n : S.bool.includes(k) ? !u[k]
      : k === 'orderQueue' || k === 'waypoints' ? [{ x: n, y: 0 }] : 2000 + n;
    send(k);
    if (S.cold.includes(k)) {
      u[k] = Array.isArray(u[k]) ? [{ x: n, y: 1 }] : 3000 + n;
      send(k + ' again');
      delete u[k];
      send(k + ' removed');
    }
  }
  return n + ' fields';
}

function run(id, skip) {
  const game = start(id);
  const src = game.state;
  const mirror = start(id).state;
  const original = new Map(mirror.civUnits.map((u) => [u.id, u]));
  const packer = createSnapshotPacker(src);
  const applier = createSnapshotApplier(mirror);
  const known = { units: original, projectiles: new Map(), buildings: new Map(), factions: new Map() };
  const sentSfx = [], gotSfx = [];
  const events = { src: new Set(), mirror: new Set() };
  const stats = { commits: 0, odd: 0, units: src.civUnits.length, removed: 0 };
  const give = (list) => packer.recycle(structuredClone(list, { transfer: list.map((b) => b.buffer) }));
  const buffers = new Set();
  const window = WINDOWS[id];
  let wait = 0, ticks = 0, endAt = null, compared = 0;
  const drainSfx = () => { if (mirror.civSfxQueue?.length) gotSfx.push(...mirror.civSfxQueue.splice(0)); };

  for (let n = 0; ; n++) {
    if (n) { game.step(); ticks++; }
    const lab = src.civRts.battleLab;
    if (lab.endTick != null && endAt === null) endAt = ticks;
    const done = window ? ticks >= window[1] : ticks >= MIN_TICKS && endAt !== null && ticks >= endAt + 60;
    if (ticks > 13000) throw new Error(id + ': the battle did not end');
    if (skip && n) disturb(src, n);
    if (src.civSfxQueue) sentSfx.push(...src.civSfxQueue);
    const { message, transfer } = packer.pack();
    stats.odd += (message.frame.units.odd.length + message.frame.projectiles.odd.length) / 3;
    buffers.add(message.frame.units.buffer.byteLength);
    const wire = structuredClone(message, { transfer });
    if (transfer[0].byteLength !== 0) throw new Error('buffer was not transferred');
    give(applier.receive(wire));
    drainSfx();
    if (n === 5) {
      give(applier.receive(wire)); // a repeated message changes nothing
      drainSfx();
    }
    // Events live at a pack are only guaranteed to be on the mirror at its commit.
    if (skip && !done && wait-- > 0) continue;
    wait = (n * 7) % 9;
    give(applier.commit());
    stats.commits++;
    for (const e of src.civFloatingEvents) events.src.add(e);
    for (const e of src.civRts.vfxEvents || []) events.src.add(e);
    for (const e of mirror.civFloatingEvents) events.mirror.add(e);
    for (const e of mirror.civRts.vfxEvents || []) events.mirror.add(e);
    if (window && ticks < window[0] && !done) continue;
    compared++;
    if (mirror.tick !== src.tick) fail('tick', src.tick, mirror.tick);
    sameList(src.civUnits, mirror.civUnits, known.units, 'civUnits');
    sameList(src.civProjectiles, mirror.civProjectiles, known.projectiles, 'civProjectiles');
    sameList(src.civBuildings, mirror.civBuildings, known.buildings, 'civBuildings');
    sameList(src.civFactions, mirror.civFactions, known.factions, 'civFactions');
    same(src.civResources, mirror.civResources, 'civResources');
    same(src.civGame, mirror.civGame, 'civGame');
    same(src.civFloatingEvents, mirror.civFloatingEvents, 'civFloatingEvents');
    same(src.civRts, mirror.civRts, 'civRts');
    for (const k of ['date', 'dayCounter', 'nextCivId', 'civVictory', 'civDiplomacy', 'civStats', 'civChronicle', 'civTerritory']) same(src[k], mirror[k], k);
    if (done) break;
  }
  same(sentSfx, gotSfx, 'sfx delivered');
  if (events.src.size !== events.mirror.size) fail('events delivered once', events.src.size, events.mirror.size);
  let threw = false;
  try { applier.receive({ seq: 1e9 }); } catch { threw = true; }
  if (!threw) throw new Error('a sequence gap was accepted');
  return { ticks, endAt, compared, ...stats, sfx: gotSfx.length, events: events.mirror.size, unitsLeft: mirror.civUnits.length, bufferSizes: [...buffers].join('/') };
}

let failed = false;
try {
  console.log('ok   every named unit field: ' + fields());
} catch (e) {
  failed = true;
  console.log('FAIL every named unit field: ' + e.message);
}
for (const id of SCENARIOS) {
  for (const skip of [false, true]) {
    const t = performance.now();
    try {
      const r = run(id, skip);
      console.log('ok   ' + id + (skip ? ' (skipped frames + spawn/remove/reorder)' : '') + ': ' + r.ticks + ' ticks, end at ' + r.endAt
        + ', ' + r.commits + ' commits (' + r.compared + ' compared), units ' + r.units + '->' + r.unitsLeft + ', ' + r.sfx + ' sfx, ' + r.events + ' events, '
        + r.odd + ' odd values, ' + ((performance.now() - t) / 1000).toFixed(1) + 's');
    } catch (e) {
      failed = true;
      console.log('FAIL ' + id + (skip ? ' (skip)' : '') + ': ' + e.message);
      if (!(e instanceof Mismatch)) console.log(e.stack);
    }
  }
}
process.exit(failed ? 1 : 0);

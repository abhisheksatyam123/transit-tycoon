#!/usr/bin/env bun
/**
 * Per-tick digest of Battle Lab battles, for proving a sim refactor is behaviour-identical (exact float bits).
 *
 *   bun tools/tests/sim-digest.mjs [compare] [id[:ticks] ...]   compare with the committed golden (default: all in it)
 *   bun tools/tests/sim-digest.mjs write [id[:ticks] ...]       (re)write the golden (default: DEFAULTS)
 *   --golden <file>    use another golden file
 *
 * Ids are those of sim-scenarios.mjs or of the Battle Lab. The former also assert counts showing that the run
 * reached what it claims (only on a full-length run).
 * The golden keeps one 32-bit hash per field per tick (tick 0 = spawn) plus the git tree of js/ it was made from.
 * New fields must be appended to GROUPS, so that each older row stays a prefix of the new one.
 * On a mismatch, compare reports the first differing tick and field, then re-runs that js/ tree next to the
 * current one to name the unit and print both values.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { SCENARIOS, startScenario } from './sim-scenarios.mjs';

const root = path.resolve(import.meta.dir, '../..');
const DEFAULTS = ['stone_mirror:600', 'mass_stone_mirror:400', 'mass_all_mirror:300', 'mass_ancient_vs_modern:300',
  ...Object.entries(SCENARIOS).map(([id, s]) => id + ':' + s.ticks)];
const UNIT_FIELDS = ['id', 'x', 'y', 'hp', 'action', 'dir', 'targetUnitId', 'targetBuildingId', 'targetX', 'targetY', 'attackCooldown', 'lastAttackerId'];
const MORE_UNIT_FIELDS = ['vx', 'vy', 'waypoints', 'guardChiefId', 'insideBuildingId', 'embarkedIn', 'supplied',
  'targetResourceId', 'carryType', 'carryAmt', 'revealedToFactions'];
const ALL_UNIT_FIELDS = [...UNIT_FIELDS, ...MORE_UNIT_FIELDS];
const GROUPS = [...UNIT_FIELDS.map((f) => 'unit.' + f), 'projectiles', 'buildings',
  ...MORE_UNIT_FIELDS.map((f) => 'unit.' + f), 'stockpiles', 'building.owner', 'building.state'];
const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
const word = (h, w) => { h = Math.imul(h ^ w, 0x01000193); return h ^ (h >>> 15); };
function mix(h, v) {
  if (typeof v === 'number') { f64[0] = v; return word(word(word(h, 1), u32[0]), u32[1]); }
  const s = v === undefined ? 'u' : JSON.stringify(v);
  h = word(h, 2);
  for (let i = 0; i < s.length; i++) h = word(h, s.charCodeAt(i));
  return h;
}

const unitsById = (state) => state.civUnits.filter(Boolean).sort((a, b) => a.id - b.id);
const projectileRecord = (p) => Object.keys(p).sort().map((k) => [k, p[k]]);
const buildingRecord = (b) => [b.id, b.hp];
const stockpileRecord = (f) => [f.id, Object.keys(f.stockpile || {}).sort().map((k) => [k, f.stockpile[k]])];
const ownerRecord = (b) => [b.id, b.factionId];
const stateRecord = (b) => [b.id, b.completed, b.buildProgress, b.trainQueue, b.residentIds];
/** Everything besides units: name, state list, record. */
const LISTS = [['projectile', 'civProjectiles', projectileRecord], ['building', 'civBuildings', buildingRecord],
  ['stockpile', 'civFactions', stockpileRecord], ['building owner', 'civBuildings', ownerRecord], ['building state', 'civBuildings', stateRecord]];

function digest(state) {
  const h = new Array(GROUPS.length).fill(0x811c9dc5 | 0);
  const units = unitsById(state);
  const fold = (names, base) => { for (const u of units) for (let f = 0; f < names.length; f++) h[base + f] = mix(h[base + f], u[names[f]]); };
  const n = UNIT_FIELDS.length, m = n + 2 + MORE_UNIT_FIELDS.length;
  fold(UNIT_FIELDS, 0);
  fold(MORE_UNIT_FIELDS, n + 2);
  for (const p of state.civProjectiles || []) for (const [k, v] of projectileRecord(p)) h[n] = mix(mix(h[n], k), v);
  for (const b of state.civBuildings || []) for (const v of buildingRecord(b)) h[n + 1] = mix(h[n + 1], v);
  [['civFactions', stockpileRecord], ['civBuildings', ownerRecord], ['civBuildings', stateRecord]].forEach(([list, record], i) => {
    for (const x of state[list] || []) h[m + i] = mix(h[m + i], record(x));
  });
  return h.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

/** Tree object of the working-copy js/ (also when uncommitted), built in a throwaway index. */
function jsTree() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-digest-idx-'));
  const env = { ...process.env, GIT_INDEX_FILE: path.join(tmp, 'index') };
  const git = (...a) => execFileSync('git', a, { cwd: root, env, encoding: 'utf8' }).trim();
  try {
    git('add', 'js');
    return git('write-tree', '--prefix=js/');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

const show = (v) => {
  if (typeof v !== 'number') return JSON.stringify(v);
  f64[0] = v;
  return v + ' (bits ' + u32[1].toString(16).padStart(8, '0') + u32[0].toString(16).padStart(8, '0') + ')';
};
const same = (a, b) => mix(0, a) === mix(0, b);

/** Run the golden's js/ tree and the current one side by side and describe the first differences. */
async function locate(tree, id, tick) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-digest-ref-'));
  try {
    const tar = execFileSync('git', ['archive', '--format=tar', tree], { cwd: root, maxBuffer: 1 << 28 });
    execFileSync('tar', ['-x', '-C', tmp], { input: tar });
    fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
    const ref = await startScenario(tmp, id), cur = await startScenario(path.join(root, 'js'), id);
    for (let t = 1; t <= tick; t++) { ref.step(); cur.step(); }
    const before = ref.game.state, after = cur.game.state;
    const out = [];
    const a = new Map(unitsById(before).map((u) => [u.id, u])), b = new Map(unitsById(after).map((u) => [u.id, u]));
    for (const key of [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x - y)) {
      if (!a.has(key) || !b.has(key)) { out.push('unit ' + key + (a.has(key) ? ' is missing now' : ' is new')); continue; }
      for (const f of ALL_UNIT_FIELDS) if (!same(a.get(key)[f], b.get(key)[f])) out.push('unit ' + key + ' ' + f + ': golden ' + show(a.get(key)[f]) + ', now ' + show(b.get(key)[f]));
    }
    for (const [name, list, record] of LISTS) {
      const x = before[list] || [], y = after[list] || [];
      for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const p = x[i] && JSON.stringify(record(x[i])), q = y[i] && JSON.stringify(record(y[i]));
        if (p !== q) { out.push(name + ' #' + i + ': golden ' + p + ', now ' + q); break; }
      }
    }
    return out.length ? out.slice(0, 8).join('\n  ') + (out.length > 8 ? '\n  ... ' + (out.length - 8) + ' more' : '') : 'no difference when re-run (nondeterminism?)';
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

const args = process.argv.slice(2);
let goldenFile = path.join(import.meta.dir, 'goldens/sim-digest.json');
const g = args.indexOf('--golden');
if (g !== -1) goldenFile = path.resolve(args.splice(g, 2)[1]);
const mode = args[0] === 'write' || args[0] === 'compare' ? args.shift() : 'compare';
const golden = mode === 'compare' ? JSON.parse(fs.readFileSync(goldenFile, 'utf8')) : null;
const specs = args.length ? args : golden ? Object.entries(golden.scenarios).map(([id, rows]) => id + ':' + (rows.length - 1)) : DEFAULTS;
const written = { jsTree: null, fields: GROUPS, scenarios: {} };
let failed = false;

for (const spec of specs) {
  const [id, n] = spec.split(':');
  const want = golden?.scenarios[id];
  if (golden && !want) throw new Error('no golden for ' + id);
  const ticks = n ? Number(n) : want ? want.length - 1 : SCENARIOS[id]?.ticks ?? 600;
  if (!Number.isInteger(ticks) || ticks < 1) throw new Error('bad tick count: ' + spec);
  if (want && ticks >= want.length) throw new Error(id + ': golden only has ' + (want.length - 1) + ' ticks');
  const t0 = performance.now();
  const run = await startScenario(path.join(root, 'js'), id);
  const rows = [];
  let bad = -1;
  for (let tick = 0; tick <= ticks; tick++) {
    if (tick) run.step();
    rows.push(digest(run.game.state));
    if (want && rows[tick] !== want[tick]) { bad = tick; break; }
  }
  const took = ((performance.now() - t0) / 1000).toFixed(1) + 's';
  if (bad === -1) {
    written.scenarios[id] = rows;
    const full = run.def && ticks >= run.def.ticks;
    const short = full ? Object.entries(run.def.min).filter(([k, v]) => !(run.counts[k] >= v)) : [];
    if (short.length) failed = true;
    console.log((short.length ? 'FAIL ' : 'ok   ') + id + ' ' + ticks + ' ticks (' + took + ')' + (run.def ? ' ' + JSON.stringify(run.counts) : ''));
    for (const [k, v] of short) console.log('  does not reach what it claims: ' + k + ' ' + run.counts[k] + ' < ' + v);
    continue;
  }
  failed = true;
  const fields = GROUPS.filter((_, i) => rows[bad].substr(i * 8, 8) !== want[bad].substr(i * 8, 8));
  console.log('FAIL ' + id + ': first difference at tick ' + bad + ' in ' + fields.join(', '));
  try { console.log('  ' + await locate(golden.jsTree, id, bad)); }
  catch (e) { console.log('  cannot name the unit: golden js tree ' + golden.jsTree + ' is not available (' + e.message.split('\n')[0] + ')'); }
}

if (mode === 'write') {
  written.jsTree = jsTree();
  fs.mkdirSync(path.dirname(goldenFile), { recursive: true });
  fs.writeFileSync(goldenFile, JSON.stringify(written, null, 1) + '\n');
  console.log('wrote ' + path.relative(root, goldenFile));
}
process.exit(failed ? 1 : 0);

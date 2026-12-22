#!/usr/bin/env bun
/**
 * The Battle Lab sim worker (real Worker) against a main-thread battle: exact state at several ticks, with and
 * without scripted commands sent through the client's mirror game, plus saves, backpressure and start fallbacks.
 *
 *   bun tests/sim-worker.test.mjs [id ...]
 */
import { Game } from '../js/simulation/core/game.js';
import { dumpState } from '../js/simworker/host.js';
import { createSimWorkerClient } from '../js/simworker/client.js';
import { SNAPSHOT_WINDOW } from '../js/simworker/mirrorProtocol.js';

const ids = process.argv.slice(2);
const SCENARIOS = ids.length ? ids : ['mass_stone_mirror', 'mass_all_mirror'];
const CHECK_AT = [1, 50, 100, 101, 150, 200, 250, 300, 400];
const WORKER = new URL('../js/simworker/worker.js', import.meta.url).href;

const assert = (ok, what) => { if (!ok) throw new Error(what); };

function start(battle) {
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  assert(game.civSpawnBattleLab({ id: battle }).ok, 'unknown battle ' + battle);
  return game;
}

/** First path at which two plain values differ (exact numbers), or null. */
function diff(a, b, at = 'state') {
  if (Object.is(a, b)) return null;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return at + ': main ' + a + ', worker ' + b;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const d = diff(a[k], b[k], at + '.' + k);
    if (d) return d;
  }
  return null;
}

/** Commands a player can give, keyed by the tick they are given at. Both sides get them through `game.civ*`. */
function script(game, tick, log) {
  const own = () => game.state.civUnits.filter((u) => u && u.factionId === 1 && u.action !== 'dead').map((u) => u.id);
  const foe = () => game.state.civUnits.find((u) => u && u.factionId === 2 && u.action !== 'dead').id;
  if (tick === 50) log.push(game.civOrder(own().slice(0, 120), { type: 'move', x: 40, y: 40, formation: 'box' }));
  if (tick === 100) {
    game.civSetSelection(own().slice(0, 80));
    game.civSetStance({ stance: 'stand_ground' }); // reads civSelectedUnitIds
    game.civSetControlGroup(1, own().slice(0, 10));
    game.civShowError(10, 10, 'test');
  }
  if (tick === 150) log.push(game.civSetFormation(own().slice(0, 60), 'wedge'));
  if (tick === 200) log.push(game.civOrder(own(), { type: 'attack', unitId: foe() }));
  if (tick === 250) log.push(game.civOrder(own().slice(0, 40), { type: 'stop' }));
}

function connect(battle, opts = {}) {
  const game = start(battle);
  const errors = [];
  const notices = [];
  let fellBack = null;
  const client = createSimWorkerClient({
    game,
    init: { scenario: 'human_history_10k', seed: 1, battle, swap: false, manual: true },
    createWorker: () => new Worker(opts.url || WORKER, { type: 'module' }),
    onError: (e) => errors.push(e.message),
    onNotice: (t) => notices.push(t),
    onFallback: (r) => { fellBack = r; },
    ...opts.client,
  });
  const inbox = [];
  let wake = null;
  client.worker?.addEventListener('message', (e) => { inbox.push(e.data); wake?.(); });
  /** Next message of a type the test asked for (the client has already handled it). */
  const next = async (type) => {
    for (;;) {
      const i = inbox.findIndex((m) => m.type === type);
      if (i >= 0) return inbox.splice(0, i + 1)[i];
      assert(!errors.length, errors.join('; '));
      await new Promise((r) => { wake = r; setTimeout(r, 50); });
    }
  };
  return { game, client, errors, notices, inbox, next, fellBack: () => fellBack };
}

async function run(battle, commands) {
  const main = start(battle);
  const w = connect(battle);
  await w.next('ready');
  assert(w.client.status === 'ready', 'not ready');
  const mainLog = [], workerLog = [];
  let tick = 0;
  for (const at of CHECK_AT) {
    while (tick < at) {
      if (commands) { script(main, tick, mainLog); script(w.game, tick, workerLog); }
      main.step();
      w.client.worker.postMessage({ type: 'step', n: 1 });
      await w.next('stepped');
      w.client.sync(0);
      tick++;
    }
    w.client.worker.postMessage({ type: 'dump' });
    const d = diff(dumpState(main.state), (await w.next('dump')).state);
    assert(!d, 'tick ' + at + ' ' + d);
  }
  // The mirror the UI reads follows the worker.
  w.client.sync(0);
  await new Promise((r) => setTimeout(r, 100));
  w.client.sync(0);
  const mirrored = new Map(w.game.state.civUnits.map((u) => [u.id, u]));
  for (const u of main.state.civUnits) {
    const m = mirrored.get(u.id);
    assert(m && m.x === u.x && m.y === u.y && m.hp === u.hp && m.action === u.action && !!m.selected === !!u.selected, 'mirror differs for unit ' + u.id + ' ' + JSON.stringify([u, m]));
  }
  assert(mirrored.size === main.state.civUnits.length, 'mirror unit count');
  assert(diff(mainLog, workerLog) === null, 'command results differ: ' + mainLog + ' vs ' + workerLog);
  if (commands) {
    assert(mainLog.every((r) => r > 0), 'scripted commands did nothing: ' + mainLog);
    assert(w.client.counters.rejected === 0, 'rejected ' + w.client.counters.rejected);
    // Unsupported commands fail loudly and change nothing.
    const before = JSON.stringify(w.game.state.map.tiles[0]);
    const logged = console.error;
    console.error = () => {};
    const refused = w.game.buildRoad(1, 1, 2, 1);
    w.game.step();
    console.error = logged;
    assert(refused.ok === false && w.notices.length === 2 && JSON.stringify(w.game.state.map.tiles[0]) === before, 'unsupported command was not refused');
  }
  const units = w.game.state.civUnits.length;
  w.client.dispose();
  assert(Object.keys(w.game).every((k) => k !== 'civOrder'), 'dispose did not restore the game methods');
  return units + ' units' + (commands ? ', results ' + mainLog.join('/') : '');
}

/** A main thread that never commits: the worker keeps simulating but stops posting. Then one snapshot catches up. */
async function backpressure() {
  const main = start('mass_stone_mirror');
  const w = connect('mass_stone_mirror');
  await w.next('ready');
  for (let i = 0; i < 40; i++) {
    main.step();
    w.client.worker.postMessage({ type: 'step', n: 1 });
    await w.next('stepped');
  }
  assert(w.client.counters.commits === 0, 'committed');
  w.client.sync(0); // ack: the worker may send the rest
  await new Promise((r) => setTimeout(r, 200));
  w.client.sync(0);
  const snaps = w.client.stats.snapshots;
  assert(snaps === SNAPSHOT_WINDOW + 1, snaps + ' snapshots for 40 ticks');
  assert(w.game.state.tick === main.state.tick, 'mirror did not catch up');
  const d = diff(main.state.civUnits.map((u) => [u.x, u.y, u.hp, u.action]), w.game.state.civUnits.map((u) => [u.x, u.y, u.hp, u.action]));
  assert(!d, d);
  w.client.dispose();
  return snaps + ' snapshots for 40 ticks';
}

/** A save asked of the mirror game comes from the worker: the same game as a main-thread one at that tick. */
async function saves() {
  const main = start('mass_stone_mirror');
  const w = connect('mass_stone_mirror');
  await w.next('ready');
  assert(w.game.savesElsewhere, 'the mirror does not say its saves come from the worker');
  // 130 ticks with no pause for the 0.5 s refresh of non-civ state, so the mirror's copy of it is stale.
  for (let i = 0; i < 130; i++) main.step();
  w.client.worker.postMessage({ type: 'step', n: 130 });
  await w.next('stepped');
  w.client.sync(0);
  const parse = (text) => { const s = JSON.parse(text); delete s.civSfxQueue; return s; }; // the packer drains it
  const want = parse(main.serialize());
  const chunks = [];
  const length = await w.game.serializeAsync({}, (c) => chunks.push(c));
  const whole = await w.game.serializeAsync();
  assert(length === whole.length && chunks.join('') === whole, 'streamed save differs');
  const d = diff(want, parse(whole));
  assert(!d, d);
  const pending = w.game.serializeAsync();
  w.client.dispose();
  assert(await pending.then(() => false, () => true), 'a save pending at dispose was not rejected');
  assert(!('savesElsewhere' in w.game) && w.game.serializeAsync === Object.getPrototypeOf(w.game).serializeAsync, 'dispose did not restore saving');
  return whole.length + ' chars equal to the main-thread save at tick 130';
}

async function fallbacks() {
  const missing = connect('stone_mirror', { url: new URL('../tools/tests/no-such-worker.js', import.meta.url).href });
  const silent = connect('stone_mirror', {
    client: { createWorker: () => ({ postMessage() {}, terminate() {}, addEventListener() {} }), startTimeoutMs: 50 },
  });
  silent.game.civSetStance([silent.game.state.civUnits[0].id], 'defensive'); // queued, then replayed locally
  const warn = console.warn;
  console.warn = () => {};
  for (let i = 0; i < 100 && !(missing.fellBack() && silent.fellBack()); i++) await new Promise((r) => setTimeout(r, 20));
  console.warn = warn;
  assert(missing.fellBack() && !missing.client.active, 'no fallback for a worker that cannot load');
  assert(silent.fellBack()?.includes('in time') && !silent.client.active, 'no fallback on start timeout');
  assert(silent.game.state.civUnits[0].stance === 'defensive', 'queued command was lost');
  return 'load error and start timeout';
}

let failed = false;
const cases = [
  ...SCENARIOS.flatMap((id) => [[id, () => run(id, false)], [id + ' with commands', () => run(id, true)]]),
  ['save', saves],
  ['backpressure', backpressure],
  ['fallback', fallbacks],
];
for (const [name, fn] of cases) {
  const t = performance.now();
  try {
    console.log('ok   ' + name + ': ' + await fn() + ', ' + ((performance.now() - t) / 1000).toFixed(1) + 's');
  } catch (e) {
    failed = true;
    console.log('FAIL ' + name + ': ' + e.message);
  }
}
process.exit(failed ? 1 : 0);

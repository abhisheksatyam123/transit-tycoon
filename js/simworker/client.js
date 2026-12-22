/**
 * Main side of the Battle Lab sim worker (see protocol.js). `game` becomes a mirror: its civ state is overwritten
 * by worker snapshots and its state-changing methods are replaced to send commands.
 */
import { COMMAND_META } from '../simulation/commandBus.js';
import { campaignActive } from '../simulation/campaignIndustries.js';
import { createSnapshotApplier } from './snapshot.js';
import { BOTH_COMMANDS, OTHER_MUTATORS, ROUTED_COMMANDS, WORLD_COMMANDS } from './protocol.js';

const START_TIMEOUT_MS = 10000;
/** No worker message for this long while running (and this many frames) means it hung or died. */
const STALL_MS = 5000;
const STALL_FRAMES = 30;

const spawnWorker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

/** Write `src` into `dst` keeping existing objects (the HUD and renderer may hold them). */
function merge(dst, src) {
  if (dst === null || src === null || typeof dst !== 'object' || typeof src !== 'object' || Array.isArray(dst) !== Array.isArray(src)) return src;
  if (Array.isArray(src)) {
    for (let i = 0; i < src.length; i++) dst[i] = merge(dst[i], src[i]);
    dst.length = src.length;
  } else {
    for (const k in dst) if (!(k in src)) delete dst[k];
    for (const k in src) dst[k] = merge(dst[k], src[k]);
  }
  return dst;
}

/**
 * @param {{
 *   game:any, init:{scenario:string, seed:number, battle:string, swap:boolean, manual?:boolean},
 *   onError:(err:Error)=>void, onNotice?:(text:string)=>void, onFallback?:(reason:string)=>void,
 *   createWorker?:()=>Worker, startTimeoutMs?:number, now?:()=>number,
 * }} o
 */
export function createSimWorkerClient(o) {
  const game = o.game;
  const now = o.now || (() => performance.now());
  const notice = o.onNotice || (() => {});
  const restore = [];
  /** 'starting' | 'ready' | 'dead' (crashed mid-battle) | 'off' (fell back or disposed) */
  let status = 'starting';
  let worker = null;
  let applier = createSnapshotApplier(game.state);
  let epoch = 0;
  let pendingSeq = 0;
  let buffers = [];
  let speed = 0;
  let cmdId = 0;
  let lastMsgAt = now();
  let framesSinceMsg = 0;
  let lastTick = game.state.tick;
  let lastSelection = '';
  let startTimer = null;
  /** Commands sent before 'ready': replayed on the mirror if the worker never starts. */
  let early = [];
  const stats = { tps: 0, targetTps: 0, behind: false, behindPct: 100, simMsAvg: 0, lastSimMs: 0, ticksPerFrame: 0, simBudgetCapped: false, droppedTicks: 0, packMs: 0, snapshots: 0 };
  const counters = { commits: 0, commands: 0, rejected: 0 };
  const waiting = new Map();

  function send(msg, transfer) {
    if (worker) worker.postMessage(msg, transfer || []);
  }

  function uninstall() {
    for (const [name, own, fn] of restore.splice(0)) {
      if (own) game[name] = fn;
      else delete game[name];
    }
  }

  function terminate() {
    clearTimeout(startTimer);
    if (worker) { worker.onmessage = worker.onerror = worker.onmessageerror = null; worker.terminate(); }
    worker = null;
  }

  function fallback(reason) {
    if (status !== 'starting') return;
    status = 'off';
    terminate();
    uninstall();
    console.warn('[simworker] ' + reason + '; running the simulation on the main thread');
    for (const [name, args] of early) game[name](...args);
    early = [];
    o.onFallback?.(reason);
  }

  function die(err) {
    if (status === 'starting') { fallback(err.message); return; }
    if (status !== 'ready') return;
    status = 'dead';
    terminate();
    Object.assign(stats, { tps: 0, targetTps: 0, behind: false, lastSimMs: 0, ticksPerFrame: 0 });
    o.onError(err);
  }

  function onMessage(m) {
    lastMsgAt = now();
    framesSinceMsg = 0;
    switch (m.type) {
      case 'ready': {
        const s = game.state;
        if (m.tick !== s.tick || m.units !== s.civUnits.length || m.nextCivId !== s.nextCivId) {
          fallback('worker built a different battle');
          return;
        }
        status = 'ready';
        early = [];
        clearTimeout(startTimer);
        break;
      }
      case 'snap': {
        if (m.stats) Object.assign(stats, m.stats);
        if (m.epoch !== epoch) return; // sent before the world was replaced
        for (const b of applier.receive(m.msg)) buffers.push(b);
        pendingSeq = m.msg.seq;
        break;
      }
      case 'stats': Object.assign(stats, m.stats); break;
      case 'extras':
        for (let i = 0; i < m.values.length; i += 2) game.state[m.values[i]] = merge(game.state[m.values[i]], JSON.parse(m.values[i + 1]));
        break;
      case 'event': game.emit(m.name, m.payload); break;
      case 'result': {
        const done = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.error) o.onError(new Error(m.name + ': ' + m.error));
        else done?.(m.result);
        break;
      }
      case 'error': {
        const err = new Error(m.message);
        err.stack = m.stack || err.stack;
        if (m.fatal) die(err);
        else o.onError(err);
        break;
      }
      default: break;
    }
  }

  /** Apply the latest snapshot to the mirror; call before anything reads state in a frame. */
  function commit() {
    for (const b of applier.commit()) buffers.push(b);
    if (!pendingSeq) return;
    // `selected` is owned here (snapshot.js), but the sim drops it on death, embarking and boarding.
    for (const u of game.state.civUnits) {
      if (u?.selected && (u.action === 'dead' || u.action === 'riding' || u.action === 'embarked')) u.selected = false;
    }
    counters.commits++;
    send({ type: 'ack', seq: pendingSeq, epoch, buffers }, buffers.map((b) => b.buffer));
    pendingSeq = 0;
    buffers = [];
  }

  function setSpeed(s) {
    if (s === speed) return;
    speed = s;
    lastMsgAt = now();
    framesSinceMsg = 0;
    send({ type: 'speed', speed: s });
  }

  /** Once per frame, with the speed the loop would step at. */
  function sync(s) {
    setSpeed(s);
    if (status !== 'ready') return;
    commit();
    stats.ticksPerFrame = game.state.tick - lastTick;
    lastTick = game.state.tick;
    if (speed > 0 && ++framesSinceMsg > STALL_FRAMES && now() - lastMsgAt > STALL_MS) die(new Error('the simulation worker stopped responding'));
  }

  function command(name, args, extra, done) {
    if (status === 'dead') return false;
    const id = ++cmdId;
    counters.commands++;
    if (done) waiting.set(id, done);
    if (status === 'starting') early.push([name, args]);
    send({ type: 'cmd', id, name, args, ...extra });
    return true;
  }

  /** The worker refused what the UI was told would work: say so. */
  const reported = (name) => (res) => {
    if (res && res.ok === false) {
      counters.rejected++;
      notice(name.replace(/^civ/, '') + ' failed: ' + String(res.reason || res.error || 'not possible').replace(/_/g, ' '));
    }
  };

  const unitsIn = (ids) => {
    if (!Array.isArray(ids)) return 0;
    const wanted = new Set(ids);
    let n = 0;
    for (const u of game.state.civUnits) if (u && wanted.has(u.id) && u.action !== 'dead') n++;
    return n;
  };
  const building = (id) => (game.state.civBuildings || []).find((b) => b && b.id === id);
  const stanceIds = (a) => (a && typeof a === 'object' && !Array.isArray(a) ? a.unitIds ?? game.state.civSelectedUnitIds : a);

  /** What a routed command answers at once, from the mirror. `ok:false` answers are not sent. */
  const predict = {
    civOrder: ([ids]) => unitsIn(ids),
    civSetStance: ([ids]) => unitsIn(stanceIds(ids)),
    civSetFormation: ([ids]) => unitsIn(stanceIds(ids)),
    civSetRally: ([id]) => !!building(id),
    civSetRallyPoint: ([id]) => !!building(typeof id === 'object' ? id?.buildingId : id),
    civTrain: ([id]) => (building(id) ? { ok: true, pending: true } : { ok: false, reason: 'invalid_building' }),
    civBuild: ([typeId, x, y, opts = {}], original) => {
      const dry = original(typeId, x, y, { ...opts, dryRun: true });
      if (!dry?.ok) return dry;
      // The dry run skips the campaign's builder rule (game.js civBuild).
      const ids = new Set(Array.isArray(opts.builderIds) ? opts.builderIds : []);
      const builders = game.state.civUnits.filter((u) => u && ids.has(u.id) && u.action !== 'dead' && u.typeId === 'villager');
      if (!builders.length && (opts.factionId ?? 1) === 1 && campaignActive(game.state)) return { ok: false, reason: 'no_builders' };
      return { ...dry, pending: true };
    },
    civShowError: () => undefined,
  };

  function replace(name, make) {
    if (typeof game[name] !== 'function') return;
    const own = Object.prototype.hasOwnProperty.call(game, name);
    const fn = game[name];
    restore.push([name, own, fn]);
    game[name] = make(fn.bind(game));
  }

  function install() {
    for (const name of ROUTED_COMMANDS) {
      replace(name, (original) => (...args) => {
        if (name === 'civBuild' && args[3]?.dryRun) return original(...args);
        const answer = predict[name] ? predict[name](args, original) : { ok: true, pending: true };
        if (answer && answer.ok === false) return answer;
        if (!command(name, args, null, name === 'civShowError' ? null : reported(name))) return { ok: false, reason: 'simulation_stopped' };
        return answer;
      });
    }
    for (const name of BOTH_COMMANDS) {
      replace(name, (original) => (...args) => {
        const r = original(...args);
        if (name === 'civSetSelection') {
          const key = JSON.stringify(args);
          if (key === lastSelection) return r; // the HUD republishes the selection 4 times a second
          lastSelection = key;
        }
        command(name, args);
        return r;
      });
    }
    for (const name of WORLD_COMMANDS) {
      replace(name, (original) => (...args) => {
        if (status === 'dead') return { ok: false, reason: 'simulation_stopped' };
        const r = original(...args);
        epoch++;
        applier = createSnapshotApplier(game.state);
        pendingSeq = 0;
        buffers = [];
        lastSelection = '';
        command(name, args, { resync: true, epoch });
        return r;
      });
    }
    const handled = new Set([...ROUTED_COMMANDS, ...BOTH_COMMANDS, ...WORLD_COMMANDS]);
    const refuse = [...Object.keys(COMMAND_META), ...OTHER_MUTATORS].filter((n) => !handled.has(n));
    for (const name of refuse) {
      replace(name, (original) => (...args) => {
        const meta = COMMAND_META[name];
        // Tool previews: dry runs read only.
        if (meta?.supportsDryRun && args.some((a) => a && typeof a === 'object' && a.dryRun === true)) return original(...args);
        const error = name + ' is not supported with ?simworker=1';
        console.error('[simworker] ' + error);
        notice(error);
        return { ok: false, error, reason: 'unsupported_in_sim_worker' };
      });
    }
  }

  function dispose() {
    if (status === 'off') return;
    status = 'off';
    terminate();
    uninstall();
  }

  install();
  try {
    if (!o.createWorker && typeof Worker !== 'function') throw new Error('no Worker support');
    worker = (o.createWorker || spawnWorker)();
    worker.onmessage = (e) => {
      try { onMessage(e.data); } catch (err) { die(err); }
    };
    worker.onerror = (e) => {
      e?.preventDefault?.();
      die(new Error('simulation worker error: ' + (e?.message || 'could not load')));
    };
    worker.onmessageerror = () => die(new Error('simulation worker message could not be read'));
    startTimer = setTimeout(() => fallback('the simulation worker did not start in time'), o.startTimeoutMs || START_TIMEOUT_MS);
    send({ type: 'init', ...o.init, epoch });
  } catch (err) {
    queueMicrotask(() => fallback('could not start a module worker (' + (err?.message || err) + ')'));
  }

  return {
    stats,
    counters,
    get status() { return status; },
    /** True while the main loop must not step the game itself. */
    get active() { return status !== 'off'; },
    get worker() { return worker; },
    sync,
    setSpeed,
    dispose,
  };
}

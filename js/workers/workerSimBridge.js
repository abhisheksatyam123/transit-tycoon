/**
 * Non-blocking Simulation Worker Bridge for the main UI/render thread.
 * Drives `simThreadClient` asynchronously using fixed-step accumulation,
 * applying zero-copy snapshot updates onto a local display state mirror.
 */
import { createSimThreadClient } from './simThreadClient.js';
import { CODE_TO_VEHICLE_STATE } from './simSnapshot.js';
import { BASE_TPS } from '../ui/loop.js';

/**
 * Apply an unpacked zero-copy render snapshot onto a local `Game.state` mirror
 * without running `locoTick` on the main thread.
 *
 * @param {object} state
 * @param {object} snapshot
 * @param {{ money?: number }} [meta]
 * @returns {boolean}
 */
export function applySnapshotToState(state, snapshot, meta = null) {
  if (!state || !snapshot) return false;

  const hud = snapshot.hud;
  if (hud) {
    if (Number.isFinite(hud.tick)) state.tick = hud.tick;
    if (state.date) {
      if (Number.isFinite(hud.day)) state.date.day = hud.day;
      if (Number.isFinite(hud.month)) state.date.month = hud.month;
      if (Number.isFinite(hud.year)) state.date.year = hud.year;
    }
    if (state.nation && hud.nationMode) {
      if (Number.isFinite(hud.researchPoints)) state.nation.rp = hud.researchPoints;
    }
    if (state.nationPop && hud.nationMode) {
      if (Number.isFinite(hud.popTotal)) state.nationPop.total = hud.popTotal;
      if (Number.isFinite(hud.popHoused)) state.nationPop.housed = hud.popHoused;
      if (Number.isFinite(hud.popUniversity)) state.nationPop.universityEducated = hud.popUniversity;
    }
  }

  if (meta && Number.isFinite(meta.money) && state.company) {
    state.company.money = meta.money;
  }

  const snapVeh = snapshot.vehicles;
  const localVeh = state.vehicles;
  if (Array.isArray(snapVeh) && Array.isArray(localVeh) && localVeh.length > 0) {
    const byId = new Map();
    for (let i = 0; i < localVeh.length; i++) {
      const v = localVeh[i];
      if (v) byId.set(v.id, v);
    }
    for (let i = 0; i < snapVeh.length; i++) {
      const sv = snapVeh[i];
      const lv = byId.get(sv.id);
      if (!lv) continue;
      lv.tx = Math.round(sv.x);
      lv.ty = Math.round(sv.y);
      lv.speed = sv.speed;
      if (sv.state && sv.state !== 'unknown') {
        lv.state = sv.state === 'moving' ? 'running' : (CODE_TO_VEHICLE_STATE[sv.stateCode] || sv.state);
      }
    }
  }

  if (Array.isArray(snapshot.nationConstructionSites) && Array.isArray(state.nationConstructionSites)) {
    const siteByNumId = new Map();
    for (const s of snapshot.nationConstructionSites) {
      if (s) siteByNumId.set(s.id, s);
    }
    for (const ls of state.nationConstructionSites) {
      if (!ls) continue;
      const m = /(\d+)$/.exec(String(ls.id));
      const numId = m ? parseInt(m[1], 10) : Number(ls.id);
      const ss = siteByNumId.get(numId);
      if (ss) ls.progress = ss.progress;
    }
  }

  return true;
}

/**
 * Create a non-blocking worker simulation driver.
 *
 * @param {{
 *   client?: ReturnType<typeof createSimThreadClient>,
 *   clientOpts?: object,
 *   onSnapshot?: (res: object) => void,
 *   onError?: (err: Error) => void,
 * }} [opts]
 */
export function createWorkerSimBridge(opts = {}) {
  const client = opts.client || createSimThreadClient(opts.clientOpts || { enabled: true });
  let inFlight = false;
  let ready = false;
  let acc = 0;
  let totalTicks = 0;
  let lastStepMs = 0;
  let latestSegments = null;

  async function syncFromGame(game) {
    if (!game) throw new Error('Game required for worker sync');
    const json = game.serialize();
    const res = await client.load(json);
    ready = true;
    acc = 0;
    return res;
  }

  function tick(dt, speed, game, stepOpts = null) {
    if (!ready || inFlight || !(speed > 0)) return null;
    const safeDt = Math.max(0, Math.min(0.25, Number(dt) || 0));
    acc += safeDt * BASE_TPS * speed;
    const steps = Math.min(40, Math.floor(acc));
    if (steps <= 0) return null;
    acc -= steps;
    inFlight = true;

    return client
      .step(steps, stepOpts)
      .then((res) => {
        totalTicks += steps;
        lastStepMs = res.stepMs || 0;
        if (res.segments) {
          latestSegments = { segments: res.segments, segmentCount: res.segmentCount };
        }
        if (game && game.state && res.snapshot) {
          applySnapshotToState(game.state, res.snapshot, { money: res.money });
        }
        if (typeof opts.onSnapshot === 'function') opts.onSnapshot(res);
        return res;
      })
      .catch((err) => {
        if (typeof opts.onError === 'function') opts.onError(err);
        return null;
      })
      .finally(() => {
        inFlight = false;
      });
  }

  async function sendCommand(name, args = [], game = null) {
    const res = await client.sendCommand(name, args);
    if (game && game.state && res.snapshot) {
      applySnapshotToState(game.state, res.snapshot);
    }
    return res;
  }

  function getStats() {
    return {
      ready,
      inFlight,
      totalTicks,
      lastStepMs,
      latestSegments,
      clientMetrics: client.getMetrics(),
    };
  }

  function terminate() {
    ready = false;
    inFlight = false;
    latestSegments = null;
    client.terminate();
  }

  return {
    client,
    syncFromGame,
    tick,
    sendCommand,
    getStats,
    terminate,
  };
}

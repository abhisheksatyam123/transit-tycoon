import { saveHeld } from '../../simulation/core/save/saveHold.js';
/**
 * Fixed-step game loop: requestAnimationFrame drives input/rendering first using real elapsed time,
 * then advances simulation ticks within a per-frame wall-clock budget to prevent UI stalls and spirals.
 */

/** OpenLoco runs 40 logic updates per second at normal speed (OpenLoco.cpp tickWait, 40 FPS). */
export const BASE_TPS = 40;
export const MAX_STEPS_PER_FRAME = 40;
export const MAX_SIM_DT = 0.25;
export const MAX_INPUT_DT = 1.0;
export const DEFAULT_MAX_SIM_MS = 18;

/**
 * Start the loop.
 * @param {{getGame:()=>any, getSpeed:()=>number, frame:(dt:number, now:number)=>void, onBeforeStep?:(tick:number)=>void, onAfterStep?:(state:any, tick:number)=>void, getMaxTick?:()=>number|null|undefined, onError?:(e:any)=>void, onFrameError?:(e:any)=>void, getExternalSim?:()=>null|{sync:(speed:number)=>void, stats:any}, maxSimMs?:number, maxStepsPerFrame?:number, now?:()=>number, raf?:(fn:FrameRequestCallback)=>any}} o
 * @returns {{stop:()=>void, stats:{fps:number, tps:number, targetTps:number, behind:boolean, behindPct:number, simMsAvg:number, frameMsAvg:number, lastSimMs:number, ticksPerFrame:number, simBudgetCapped:boolean, droppedTicks:number}}}
 */
export function startLoop(o) {
  const nowFn = typeof o.now === 'function' ? o.now : () => performance.now();
  const rafFn = typeof o.raf === 'function' ? o.raf : (fn) => requestAnimationFrame(fn);
  const maxSimMs = Number.isFinite(o.maxSimMs) && o.maxSimMs > 0 ? o.maxSimMs : DEFAULT_MAX_SIM_MS;
  const maxSteps = Number.isFinite(o.maxStepsPerFrame) && o.maxStepsPerFrame > 0
    ? Math.floor(o.maxStepsPerFrame)
    : MAX_STEPS_PER_FRAME;
  const onBeforeStep = typeof o.onBeforeStep === 'function' ? o.onBeforeStep : null;
  const onAfterStep = typeof o.onAfterStep === 'function' ? o.onAfterStep : null;
  const getMaxTick = typeof o.getMaxTick === 'function' ? o.getMaxTick : null;
  const getExternalSim = typeof o.getExternalSim === 'function' ? o.getExternalSim : null;

  let acc = 0;
  let last = nowFn();
  let running = true;
  let frames = 0, ticks = 0, statT = last;
  let simMsTotal = 0, frameMsTotal = 0, cappedFrames = 0, dropped = 0;
  const stats = {
    fps: 0,
    tps: 0,
    targetTps: 0,
    behind: false,
    behindPct: 100,
    simMsAvg: 0,
    frameMsAvg: 0,
    lastSimMs: 0,
    ticksPerFrame: 0,
    simBudgetCapped: false,
    droppedTicks: 0,
  };
  let errored = false;
  const frameErrors = new Set();

  const tick = (rafNow) => {
    if (!running) return;
    const frameStart = nowFn();
    const tClock = Number.isFinite(rafNow) ? rafNow : frameStart;
    const rawDt = Math.max(0, (tClock - last) / 1000);
    last = tClock;

    // Input/camera always advance by real elapsed time (clamped only against multi-second tab switches)
    const inputDt = Math.min(MAX_INPUT_DT, rawDt);
    const simDt = Math.min(MAX_SIM_DT, rawDt);

    // A sim running elsewhere (js/simworker): bring its latest state in before anything reads it this frame.
    const ext = getExternalSim ? getExternalSim() : null;
    if (ext) {
      try { ext.sync(saveHeld() ? 0 : o.getSpeed()); } catch (err) {
        if (!errored && o.onError) o.onError(err);
        errored = true;
      }
    }

    // 1. Input + camera + render run FIRST so camera panning never waits on a sim burst
    try { o.frame(inputDt, tClock); } catch (err) {
      // a render error must never stop the loop (the map would freeze): report it once per message, keep going
      const msg = String(err && err.message || err);
      if (!frameErrors.has(msg)) { frameErrors.add(msg); console.error('frame error', err); if (o.onFrameError) o.onFrameError(err); }
    }

    // 2. Simulation catch-up runs within the per-frame time budget
    const speed = saveHeld() ? 0 : o.getSpeed(); // a sliced save is reading the state: no ticks (SV)
    let simElapsed = 0;
    if (ext) {
      acc = 0; // it keeps its own clock; only report its numbers
      Object.assign(stats, ext.stats);
      stats.targetTps = speed > 0 ? Math.round(BASE_TPS * speed) : 0;
      dropped = ext.stats.droppedTicks;
    } else if (speed > 0) {
      const targetTps = Math.round(BASE_TPS * speed);
      stats.targetTps = targetTps;
      acc += simDt * BASE_TPS * speed;
      let steps = Math.floor(acc);
      if (steps > maxSteps) {
        dropped += steps - maxSteps;
        steps = maxSteps;
        acc = 0;
      } else {
        acc -= steps;
      }
      const game = o.getGame();
      const simStart = nowFn();
      let executed = 0;
      let budgetCapped = false;
      try {
        while (executed < steps) {
          const curTick = game && game.state ? (game.state.tick || 0) : 0;
          if (getMaxTick) {
            const maxTick = getMaxTick();
            if (Number.isFinite(maxTick) && curTick >= maxTick) {
              acc = 0;
              break;
            }
          }
          if (onBeforeStep) onBeforeStep(curTick);
          game.step();
          if (onAfterStep && game && game.state) onAfterStep(game.state, game.state.tick || 0);
          executed++;
          ticks++;
          if (executed < steps && (nowFn() - simStart) >= maxSimMs) {
            budgetCapped = true;
            dropped += steps - executed;
            acc = Math.min(acc, 1); // prevent backlog spiral while keeping sub-tick remainder
            break;
          }
        }
      } catch (err) {
        if (!errored && o.onError) o.onError(err);
        errored = true;
      }
      simElapsed = nowFn() - simStart;
      simMsTotal += simElapsed;
      stats.lastSimMs = +simElapsed.toFixed(2);
      stats.ticksPerFrame = executed;
      if (budgetCapped) {
        cappedFrames++;
        stats.simBudgetCapped = true;
        stats.behind = true;
      }
    } else {
      acc = 0;
      stats.targetTps = 0;
      stats.lastSimMs = 0;
      stats.ticksPerFrame = 0;
      stats.behind = false;
      stats.behindPct = 100;
      stats.simBudgetCapped = false;
    }

    stats.droppedTicks = dropped; // live (per stats window) so the indicator reacts at once
    frameMsTotal += nowFn() - frameStart;
    frames++;
    if (tClock - statT >= 1000) {
      const el = tClock - statT;
      stats.fps = Math.round((frames * 1000) / el);
      stats.frameMsAvg = frames > 0 ? +(frameMsTotal / frames).toFixed(1) : 0;
      if (ext) {
        frames = 0; ticks = 0; frameMsTotal = 0; statT = tClock;
        rafFn(tick);
        return;
      }
      stats.tps = Math.round((ticks * 1000) / el);
      stats.targetTps = speed > 0 ? Math.round(BASE_TPS * speed) : 0;
      stats.simMsAvg = frames > 0 ? +(simMsTotal / frames).toFixed(1) : 0;
      stats.droppedTicks = dropped;
      stats.simBudgetCapped = cappedFrames > 0;
      stats.behind = speed > 0 && stats.targetTps > 0 && (cappedFrames > 0 || stats.tps < stats.targetTps * 0.85);
      stats.behindPct = stats.targetTps > 0 ? Math.min(100, Math.round((stats.tps / stats.targetTps) * 100)) : 100;
      frames = 0;
      ticks = 0;
      simMsTotal = 0;
      frameMsTotal = 0;
      cappedFrames = 0;
      dropped = 0;
      statT = tClock;
    }
    rafFn(tick);
  };
  rafFn(tick);
  return { stop: () => { running = false; }, stats };
}

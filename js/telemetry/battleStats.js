/** Battle Lab pacing uses the unclamped rAF clock, not renderer execution time or discarded sim ticks. */
export function createBattleTelemetry() {
  let current = null, lastTime = null, tick = 0, speed = 0;
  let intervals = [], ticks = 0;

  function interrupt() { lastTime = null; }

  function frame(now, state, rate, hidden) {
    const lab = state.civRts?.battleLab;
    if (lab !== current) {
      current = lab;
      intervals = [];
      ticks = 0;
      interrupt();
    }
    if (!lab) return;
    const active = !hidden && rate > 0 && lab.endTick == null;
    if (active && lastTime !== null && rate === speed && now > lastTime && state.tick >= tick) {
      intervals.push(now - lastTime);
      ticks += state.tick - tick;
    }
    lastTime = active ? now : null;
    tick = state.tick;
    speed = rate;
  }

  // Drain once per telemetry record. Keep the previous frame so intervals across windows aren't lost.
  function take() {
    if (!current) return null;
    const sorted = intervals.sort((a, b) => a - b);
    const n = sorted.length;
    const ms = sorted.reduce((sum, v) => sum + v, 0);
    const pct = p => +sorted[Math.ceil(n * p) - 1].toFixed(1);
    const pacing = n ? {
      intervals: n, activeMs: +ms.toFixed(1), fps: +(1000 * n / ms).toFixed(1), tps: +(1000 * ticks / ms).toFixed(1),
      medianMs: pct(0.5), p95Ms: pct(0.95), p99Ms: pct(0.99), worstMs: pct(1),
      over50ms: sorted.filter(v => v > 50).length, over100ms: sorted.filter(v => v > 100).length,
    } : null;
    intervals = [];
    ticks = 0;
    return { id: current.id, tick, alive: { ...current.alive }, speed, ended: current.endTick != null, pacing };
  }

  return { frame, interrupt, take };
}

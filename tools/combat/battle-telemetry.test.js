import { expect, test } from 'bun:test';
import { createBattleTelemetry } from '../../js/telemetry/battleStats.js';

function setup() {
  const stats = createBattleTelemetry();
  const lab = { id: 'mass_stone_mirror', alive: { 1: 500, 2: 500 }, endTick: null };
  const state = { tick: 0, civRts: { battleLab: lab } };
  const sample = (now, tick, speed = 1, hidden = false) => {
    state.tick = tick;
    stats.frame(now, state, speed, hidden);
  };
  return { ...stats, sample, lab, state };
}

test('rAF pacing and elapsed tick rate are distinct; keep the boundary interval exactly once', () => {
  const { sample, take, lab } = setup();
  sample(0, 0); sample(20, 1); sample(80, 3); sample(200, 4);
  const first = take();
  expect(first.pacing).toEqual({ intervals: 3, activeMs: 200, fps: 15, tps: 20,
    medianMs: 60, p95Ms: 120, p99Ms: 120, worstMs: 120, over50ms: 2, over100ms: 1 });
  lab.alive[1]--;
  expect(first.alive[1]).toBe(500);
  sample(225, 5);
  expect(take().pacing.tps).toBe(40);
  expect(take().pacing).toBeNull();
});

test('hidden gaps, pauses, speed transitions and time after victory are not hitches', () => {
  const { sample, take, lab, interrupt } = setup();
  sample(0, 0); interrupt(); sample(5000, 10);
  sample(6000, 12, 1, true); sample(8000, 14);
  sample(9000, 15, 0); sample(13000, 15); sample(14000, 20, 2); sample(14025, 22, 2);
  lab.endTick = 23; sample(15000, 23, 2);
  const out = take();
  expect(out.ended).toBe(true);
  expect(out.pacing.intervals).toBe(1);
  expect(out.pacing.worstMs).toBe(25);
  expect(out.pacing.tps).toBe(80);
});

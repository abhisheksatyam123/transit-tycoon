import { describe, test, expect } from 'bun:test';
import { startLoop, BASE_TPS, MAX_INPUT_DT } from '../js/ui/loop.js';

function createClockHarness() {
  let t = 1000;
  let pendingRaf = null;
  const harness = {
    now: () => t,
    advance(ms) { t += ms; },
    raf: (fn) => { pendingRaf = fn; return 1; },
    flushFrame(dtMs) {
      t += dtMs;
      const fn = pendingRaf;
      pendingRaf = null;
      if (fn) fn(t);
    },
  };
  return harness;
}

describe('X3 startLoop timing, real-dt panning & sim budget', () => {
  test('passes real elapsed dt (not clamped to 0.25) to frame() so panning speed holds on slow frames', () => {
    const clk = createClockHarness();
    const frameDts = [];
    const order = [];
    const loop = startLoop({
      now: clk.now,
      raf: clk.raf,
      getGame: () => ({ step() { order.push('step'); } }),
      getSpeed: () => 1,
      maxSimMs: 18,
      frame(dt) {
        frameDts.push(dt);
        order.push('frame');
      },
    });

    // Simulate a 450 ms slow frame
    clk.flushFrame(450);
    expect(frameDts[0]).toBeCloseTo(0.45, 5);
    // Input/render must run BEFORE simulation step
    expect(order[0]).toBe('frame');
    expect(order[1]).toBe('step');

    // Simulate a multi-second tab switch (3.5s) -> clamped safely at MAX_INPUT_DT (1.0s)
    clk.flushFrame(3500);
    expect(frameDts[1]).toBeCloseTo(MAX_INPUT_DT, 5);

    loop.stop();
  });

  test('caps simulation catch-up per frame by maxSimMs and flags behind status without spiral', () => {
    const clk = createClockHarness();
    let stepCalls = 0;
    const loop = startLoop({
      now: clk.now,
      raf: clk.raf,
      maxSimMs: 18,
      getGame: () => ({
        step() {
          stepCalls++;
          clk.advance(25); // each step takes 25ms (> 18ms budget)
        },
      }),
      getSpeed: () => 1,
      frame() {},
    });

    // 400ms elapsed -> simDt=0.25 -> wants 10 steps, but 1 step takes 25ms > 18ms budget -> stops at 1 step
    clk.flushFrame(400);
    expect(stepCalls).toBe(1);
    expect(loop.stats.behind).toBe(true);
    expect(loop.stats.simBudgetCapped).toBe(true);
    expect(loop.stats.droppedTicks).toBe(9);

    // Run 5 more frames so 1s stats window rolls over
    for (let i = 0; i < 5; i++) clk.flushFrame(150);
    expect(loop.stats.targetTps).toBe(BASE_TPS);
    expect(loop.stats.tps).toBeLessThan(BASE_TPS);
    expect(loop.stats.behind).toBe(true);
    expect(loop.stats.simMsAvg).toBeGreaterThanOrEqual(20);

    loop.stop();
  });

  test('runs full 40 TPS on fast frames without flagging behind', () => {
    const clk = createClockHarness();
    let stepCalls = 0;
    let speed = 1;
    const loop = startLoop({
      now: clk.now,
      raf: clk.raf,
      maxSimMs: 18,
      getGame: () => ({
        step() {
          stepCalls++;
          clk.advance(0.5); // fast 0.5ms step
        },
      }),
      getSpeed: () => speed,
      frame() {},
    });

    // Advance ~1.05s across 60Hz frames (~16.67ms each)
    for (let i = 0; i < 63; i++) clk.flushFrame(16.6667);
    expect(loop.stats.targetTps).toBe(40);
    expect(loop.stats.tps).toBeGreaterThanOrEqual(39);
    expect(loop.stats.tps).toBeLessThanOrEqual(41);
    expect(loop.stats.behind).toBe(false);
    expect(loop.stats.droppedTicks).toBe(0);

    // Pausing clears behind state immediately
    speed = 0;
    clk.flushFrame(20);
    expect(loop.stats.targetTps).toBe(0);
    expect(loop.stats.behind).toBe(false);

    loop.stop();
  });
});

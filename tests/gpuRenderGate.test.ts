import { describe, expect, test } from 'bun:test';
import { RenderGate, RateMeter, type GateInput } from '../js/gpu/renderGate.ts';

const base: GateInput = { now: 0, hidden: false, key: 'a', worldVersion: 0, running: false, vehiclesInView: false, animated: false };
const at = (g: RenderGate, over: Partial<GateInput>) => g.decide({ ...base, ...over });

describe('RenderGate (GPU render on demand)', () => {
  test('first frame renders, an unchanged static frame is skipped', () => {
    const g = new RenderGate();
    expect(at(g, { now: 0 })).toEqual({ render: true, reason: 'first' });
    expect(at(g, { now: 16 })).toEqual({ render: false, reason: 'idle' });
    expect(g.renders).toBe(1); expect(g.skipped).toBe(1);
  });
  test('camera / time / weather key change renders; world version bump renders', () => {
    const g = new RenderGate(); at(g, { now: 0 });
    expect(at(g, { now: 16, key: 'b' }).reason).toBe('changed');
    expect(at(g, { now: 32, key: 'b' }).render).toBe(false);
    expect(at(g, { now: 48, key: 'b', worldVersion: 1 }).reason).toBe('world');
    expect(at(g, { now: 64, key: 'b', worldVersion: 1 }).render).toBe(false);
  });
  test('vehicles in view redraw every frame only while running', () => {
    const g = new RenderGate(); at(g, { now: 0 });
    expect(at(g, { now: 16, running: true, vehiclesInView: true }).reason).toBe('vehicles');
    expect(at(g, { now: 32, running: true, vehiclesInView: true }).reason).toBe('vehicles');
    expect(at(g, { now: 48, running: false, vehiclesInView: true }).render).toBe(false);
  });
  test('paused animation is throttled; fps 0 freezes', () => {
    const g = new RenderGate({ pausedAnimFps: 10, runningAnimFps: 60 }); at(g, { now: 0, animated: true });
    let n = 0; for (let t = 16; t <= 1000; t += 16) if (at(g, { now: t, animated: true }).render) n++;
    expect(n).toBeGreaterThanOrEqual(8); expect(n).toBeLessThanOrEqual(10);
    const f = new RenderGate({ pausedAnimFps: 0, runningAnimFps: 60 }); at(f, { now: 0, animated: true });
    for (let t = 16; t <= 2000; t += 16) expect(at(f, { now: t, animated: true }).render).toBe(false);
    // running + animated, no vehicles: full rate
    expect(at(f, { now: 3000, animated: true, running: true }).reason).toBe('anim');
  });
  test('hidden never renders and forces a redraw when shown again', () => {
    const g = new RenderGate(); at(g, { now: 0 });
    expect(at(g, { now: 16, hidden: true, key: 'z' })).toEqual({ render: false, reason: 'hidden' });
    expect(at(g, { now: 32 }).reason).toBe('forced');
  });
  test('invalidate forces exactly one render', () => {
    const g = new RenderGate(); at(g, { now: 0 }); g.invalidate();
    expect(at(g, { now: 16 }).reason).toBe('forced');
    expect(at(g, { now: 32 }).render).toBe(false);
  });
  test('RateMeter reports per-second rates', () => {
    const m = new RateMeter(); for (let t = 0; t <= 1000; t += 100) m.tick(t, t % 200 === 0);
    expect(m.rps).toBe(6); expect(m.sps).toBe(5);
  });
});

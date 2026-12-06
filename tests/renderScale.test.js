import { test, expect } from 'bun:test';
import { RenderScale } from '../js/renderer/renderScale.js';

test('slow frames lower the scale (jumping by measured cost), fast frames raise it slowly', () => {
  const r = new RenderScale(); r.fixed = null;
  expect(r.factor).toBe(1);
  // ~800 ms frames (user's Firefox): one window of 3 very slow frames jumps several steps at once
  let changed = false;
  for (let i = 0; i < 3; i++) changed = r.sample(800, 1.6667) || changed;
  expect(changed).toBe(true);
  expect(r.factor).toBeLessThanOrEqual(0.5);
  expect(1.6667 * r.factor).toBeGreaterThanOrEqual(0.6); // never below the legibility floor
  const low = r.factor;
  // a short burst of cache-build frames (under the 1.5 s grace) is ignored
  for (let i = 0; i < 2; i++) r.sample(500, 1.6667, true);
  expect(r.factor).toBe(low);
  // fast frames: one step up only after 4 fast windows of 20 frames
  for (let i = 0; i < 20 * 3; i++) r.sample(10, 1.6667);
  expect(r.factor).toBe(low);
  for (let i = 0; i < 20; i++) r.sample(10, 1.6667);
  expect(r.factor).toBeGreaterThan(low);
});

test('a short cache-build burst does not count toward the 3-frame fast step-down', () => {
  const r = new RenderScale(); r.fixed = null;
  // 800 ms cache-build frame: transient (under the 1.5 s grace), so it is discarded entirely
  expect(r.sample(800, 1.6667, true)).toBe(false);
  expect(r.factor).toBe(1);
  // only the two following real slow frames are measured: the fast reaction needs three
  expect(r.sample(800, 1.6667)).toBe(false);
  expect(r.sample(800, 1.6667)).toBe(false);
  expect(r.factor).toBe(1);
  expect(r.sample(800, 1.6667)).toBe(true);
  expect(r.factor).toBeLessThanOrEqual(0.7);
});

test('sustained slow cache-build frames eventually step down instead of starving the sampler', () => {
  const r = new RenderScale(); r.fixed = null;
  // 400 ms building frames: the first 1.2 s is a genuine transient build and stays ignored
  for (let i = 0; i < 3; i++) expect(r.sample(400, 1.6667, true)).toBe(false);
  expect(r.factor).toBe(1);
  // the build does not end, so after the grace the same frames are real load and must step down
  let changed = false;
  let extra = 0;
  while (!changed && extra < 15) {
    changed = r.sample(400, 1.6667, true);
    extra++;
  }
  expect(changed).toBe(true);
  expect(extra).toBeLessThanOrEqual(5); // 1.5 s grace + the 3-frame fast reaction
  expect(r.factor).toBeLessThanOrEqual(0.7);
  expect(1.6667 * r.factor).toBeGreaterThanOrEqual(0.6); // device-pixel floor still applies
});

test('the build grace is per consecutive run, not cumulative over the session', () => {
  const r = new RenderScale(); r.fixed = null;
  for (let i = 0; i < 10; i++) {
    r.sample(800, 1.6667, true); // each isolated build burst is 0.8 s, under the grace
    r.sample(10, 1.6667); // steady frame ends the burst
  }
  expect(r.factor).toBe(1);
});

test('dpr 1 screens never go below 0.6 device px per CSS px', () => {
  const r = new RenderScale(); r.fixed = null;
  for (let k = 0; k < 10; k++) for (let i = 0; i < 20; i++) r.sample(2000, 1);
  expect(r.factor).toBeGreaterThanOrEqual(0.6);
});

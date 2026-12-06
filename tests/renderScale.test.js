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
  // frames that build caches are ignored
  for (let i = 0; i < 100; i++) r.sample(5000, 1.6667, true);
  expect(r.factor).toBe(low);
  // fast frames: one step up only after 4 fast windows of 20 frames
  for (let i = 0; i < 20 * 3; i++) r.sample(10, 1.6667);
  expect(r.factor).toBe(low);
  for (let i = 0; i < 20; i++) r.sample(10, 1.6667);
  expect(r.factor).toBeGreaterThan(low);
});

test('dpr 1 screens never go below 0.6 device px per CSS px', () => {
  const r = new RenderScale(); r.fixed = null;
  for (let k = 0; k < 10; k++) for (let i = 0; i < 20; i++) r.sample(2000, 1);
  expect(r.factor).toBeGreaterThanOrEqual(0.6);
});

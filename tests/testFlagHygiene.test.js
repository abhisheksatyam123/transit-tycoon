// Guards the shared feature-flag state of the single `bun test` process (tests/setup/allFeatures.js preload).
// A test must restore the flags it changed with setFeatures(saved); resetFeatures() would switch every later
// file to the shipped defaults. Only tests/features.test.js may call it.
import { test, expect, describe } from 'bun:test';
import { readdirSync, readFileSync } from 'fs';
import { currentFeatures } from '../js/config/features.js';

describe('feature flag hygiene', () => {
  test('no test file except tests/features.test.js calls resetFeatures()', () => {
    const dir = new URL('.', import.meta.url).pathname;
    const offenders = readdirSync(dir)
      .filter((f) => f.endsWith('.test.js') && f !== 'features.test.js' && f !== 'testFlagHygiene.test.js')
      .filter((f) => readFileSync(dir + f, 'utf8').includes('resetFeatures()'));
    expect(offenders).toEqual([]);
  });

  test('after import the flags are the preload state (trams on, steepLand off)', () => {
    const f = currentFeatures();
    expect(f.trams).toBe(true);
    expect(f.steepLand).toBe(false);
  });
});

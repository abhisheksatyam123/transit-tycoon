/**
 * First-run help hint: persistence key, compact step actions, and the Goals auto-open removal.
 */
import { describe, test, expect, afterEach } from 'bun:test';
import {
  HELP_DISMISSED_KEY, helpDismissed, dismissHelp, gettingStartedSteps, gettingStartedControls, isCompactScreen,
} from '../js/ui/windows/gettingStarted.js';
import { GOALS_DISMISSED_KEY, maybeOpenGoals } from '../js/ui/goalsAutoOpen.js';
import { effectiveKeys } from '../js/ui/hotkeys.js';

function mockStorage() {
  const map = new Map();
  return {
    map,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
  };
}

const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'localStorage', original);
  else delete globalThis.localStorage;
});

describe('getting-started hint', () => {
  test('uses the documented persistence key and round-trips dismissal', () => {
    expect(HELP_DISMISSED_KEY).toBe('tt.helpDismissed');
    const st = mockStorage();
    expect(helpDismissed(st)).toBe(false);
    expect(dismissHelp(st)).toBe(true);
    expect(st.map.get(HELP_DISMISSED_KEY)).toBe('1');
    expect(helpDismissed(st)).toBe(true);
  });

  test('storage errors never break boot', () => {
    const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    expect(helpDismissed(throwing)).toBe(false);
    expect(dismissHelp(throwing)).toBe(false);
  });

  test('steps are short, keyed, and their Show me actions use the app API', () => {
    const hk = effectiveKeys({});
    const steps = gettingStartedSteps(hk);
    expect(steps.length).toBeGreaterThanOrEqual(4);
    const calls = [];
    const app = {
      open(name) { calls.push('open:' + name); },
      setTool(tool) { calls.push('tool:' + tool); },
    };
    for (const s of steps) {
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.hint.length).toBeGreaterThan(0);
      expect(typeof s.action).toBe('function');
      s.action(app);
    }
    expect(calls).toEqual([
      'open:industries',
      'tool:rail',
      'tool:station',
      'open:vehicles',
      'open:goals',
      'open:construction',
      'tool:zone',
    ]);
    expect(gettingStartedControls(hk).length).toBeGreaterThanOrEqual(4);
  });

  test('isCompactScreen rolls the hint up only on phones/short screens', () => {
    const mq = (matches) => (q) => ({ matches: q === '(max-width: 640px), (max-height: 500px)' ? matches : false });
    expect(isCompactScreen(mq(true))).toBe(true);
    expect(isCompactScreen(mq(false))).toBe(false);
    expect(isCompactScreen(undefined)).toBe(false);
    expect(isCompactScreen(() => { throw new Error('blocked'); })).toBe(false);
  });
});

describe('scenario Goals no longer auto-opens', () => {
  test('a scenario first start shows one hint toast, not the Goals window', () => {
    const st = mockStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: st, configurable: true });
    const toasts = [];
    const app = {
      toast(text, kind) { toasts.push([text, kind]); },
      wm: { open() { throw new Error('Goals window must not auto-open'); } },
      open() { throw new Error('Goals window must not auto-open'); },
    };
    const game = { state: { scenario: 'custom' } };
    maybeOpenGoals(app, game);
    expect(toasts).toEqual([['Goals: press O to see your objective', 'info']]);
    expect(st.map.get(GOALS_DISMISSED_KEY)).toBe('1');
    maybeOpenGoals(app, game); // already shown once: no repeat
    expect(toasts.length).toBe(1);
  });

  test('random games and later loads show nothing', () => {
    const st = mockStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: st, configurable: true });
    const toasts = [];
    maybeOpenGoals({ toast: (t) => toasts.push(t) }, { state: { scenario: 'random' } });
    expect(toasts).toEqual([]);
  });
});

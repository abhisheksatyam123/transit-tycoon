import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { pushNews, notify, newsCategoryOf, NEWS_CATEGORY_IDS } from '../js/simulation/news.js';
import {
  newsDisplay,
  newsLevel,
  defaultNewsLevel,
  saveNewsPrefs,
  loadNewsPrefs,
  createNewsRateLimiter,
} from '../js/ui/newsPrefs.js';
import { Toasts } from '../js/ui/toast.js';
import { orderCargoWarning, unservedCargos, acceptanceProblems, vehicleCargos } from '../js/simulation/orderCargo.js';
import { flatGame } from './helpers.js';

describe('news categories', () => {
  test('every item emitted in a 1-year random sim has a known category (no fallback)', () => {
    const g = Game.create({ seed: 5 });
    const seen = [];
    g.on('news', (n) => seen.push(n));
    g.stepDays(365);
    expect(g.state.news.length).toBeGreaterThan(0);
    for (const n of g.state.news) {
      // the category is stored on the item; a missing or unknown one would fall back to 'general'
      expect(NEWS_CATEGORY_IDS).toContain(n.cat);
      expect(newsCategoryOf(n)).toBe(n.cat);
    }
    expect(seen.length).toBeGreaterThan(0);
  }, 120000);

  test('categories are not serialized (world hash / saves unchanged)', () => {
    const item = pushNews({ tick: 0, date: { year: 1950, day: 0 }, news: [] }, 'x', 'info', undefined, undefined, 'subsidy');
    expect(item.cat).toBe('subsidy');
    expect(JSON.stringify(item)).not.toContain('subsidy');
  });

  test('4-argument shorthand pushNews(state, text, kind, cat) preserves real category', () => {
    const state = { tick: 0, date: { year: 1950, day: 0 }, news: [] };
    const item = pushNews(state, 'Subsidy offered: Coal', 'good', 'subsidy');
    expect(newsCategoryOf(item)).toBe('subsidy');
    expect(item.x).toBeUndefined();
    expect(item.y).toBeUndefined();
  });

  test('items without a category (old saves) read as general', () => {
    expect(newsCategoryOf({ text: 'old' })).toBe('general');
    expect(newsCategoryOf(null)).toBe('general');
  });
});

describe('message settings effect', () => {
  test('defaults: important categories are Summary while routine arrival defaults to Off', () => {
    saveNewsPrefs({});
    const prefs = loadNewsPrefs();
    expect(newsLevel(prefs, 'subsidy')).toBe('summary');
    expect(newsLevel(prefs, 'accident')).toBe('summary');
    expect(newsLevel(prefs, 'economy')).toBe('summary');
    expect(newsLevel(prefs, 'company')).toBe('summary');
    expect(newsLevel(prefs, 'arrival')).toBe('off');
    expect(defaultNewsLevel('arrival')).toBe('off');
    expect(newsDisplay('summary')).toEqual({ sound: true, flash: true, toast: false });
    expect(newsDisplay(newsLevel(prefs, 'arrival'))).toEqual({ sound: false, flash: false, toast: false });
  });

  test('Off: no sound, no ticker flash, no toast, but the item stays in history', () => {
    expect(newsDisplay('off')).toEqual({ sound: false, flash: false, toast: false });
    const g = flatGame();
    const state = g.state;
    const before = state.news.length;
    const item = notify({ state, emit: () => {} }, 'Subsidy offered: test', 'good', undefined, undefined, 'subsidy');
    expect(state.news.length).toBe(before + 1);
    expect(state.news[state.news.length - 1]).toBe(item);
    expect(newsDisplay('off').toast).toBe(false);
  });

  test('Full adds a toast', () => {
    expect(newsDisplay('full')).toEqual({ sound: true, flash: true, toast: true });
  });

  test('saved prefs drop invalid entries and keep only non-default levels', () => {
    saveNewsPrefs({ subsidy: 'off', general: 'summary', bogus: 'full', arrival: 'loud' });
    const p = loadNewsPrefs();
    expect(p).toEqual({ subsidy: 'off' });

    // Explicit opt-in override for arrival is preserved
    saveNewsPrefs({ arrival: 'summary' });
    expect(loadNewsPrefs()).toEqual({ arrival: 'summary' });
    expect(newsLevel(loadNewsPrefs(), 'arrival')).toBe('summary');
    saveNewsPrefs({});
  });
});

describe('news rate limiter and anti-spam', () => {
  test('coalesces sound and ticker flash bursts within cooldown, then recovers', () => {
    let t = 1000;
    const limiter = createNewsRateLimiter({ soundCooldownMs: 1500, flashCooldownMs: 1000, now: () => t });
    const itemA = pushNews({ tick: 1, date: { year: 1950, day: 1 }, news: [] }, 'Route opened A', 'info', undefined, undefined, 'company');
    const itemB = pushNews({ tick: 2, date: { year: 1950, day: 1 }, news: [] }, 'Route opened B', 'info', undefined, undefined, 'company');

    const first = limiter.decide(itemA, newsDisplay('summary'));
    expect(first).toEqual({ sound: true, flash: true, toast: false, groupKey: null });

    t += 200;
    const burst = limiter.decide(itemB, newsDisplay('summary'));
    expect(burst).toEqual({ sound: false, flash: false, toast: false, groupKey: null });

    t += 1500;
    const later = limiter.decide(itemB, newsDisplay('summary'));
    expect(later).toEqual({ sound: true, flash: true, toast: false, groupKey: null });
  });

  test('urgent alerts (accident or bad) bypass cooldowns and stay ungrouped', () => {
    let t = 1000;
    const limiter = createNewsRateLimiter({ soundCooldownMs: 1500, flashCooldownMs: 1000, now: () => t });
    const routine = pushNews({ tick: 1, date: { year: 1950, day: 1 }, news: [] }, 'First coal', 'good', undefined, undefined, 'arrival');
    const crash = pushNews({ tick: 2, date: { year: 1950, day: 1 }, news: [] }, 'Train crash!', 'bad', undefined, undefined, 'accident');

    const r1 = limiter.decide(routine, newsDisplay('full'));
    expect(r1.groupKey).toBe('news:arrival');

    t += 50;
    const r2 = limiter.decide(crash, newsDisplay('full'));
    expect(r2).toEqual({ sound: true, flash: true, toast: true, groupKey: null });
  });
});

describe('toast deduplication, burst coalescing, and cap', () => {
  function mockToastEnv() {
    let now = 1000;
    let nextTimerId = 1;
    const timers = new Map();
    const children = [];
    const container = {
      clientWidth: 800,
      children,
      appendChild(node) { children.push(node); return node; },
    };
    const createEl = (kind, text) => {
      const classes = new Set(['toast', kind]);
      const node = {
        kind,
        textContent: text,
        style: {},
        classList: {
          add(c) { classes.add(c); },
          remove(c) { classes.delete(c); },
          contains(c) { return classes.has(c); },
        },
        remove() {
          const i = children.indexOf(node);
          if (i >= 0) children.splice(i, 1);
        },
      };
      return node;
    };
    const toasts = new Toasts(container, {
      maxVisible: 3,
      now: () => now,
      setTimer: (fn, ms) => {
        const id = nextTimerId++;
        timers.set(id, { fn, at: now + ms });
        return id;
      },
      clearTimer: (id) => { timers.delete(id); },
      createEl,
    });
    const advance = (ms) => {
      now += ms;
      for (const [id, entry] of [...timers.entries()]) {
        if (entry.at <= now) {
          timers.delete(id);
          entry.fn();
        }
      }
    };
    return { toasts, children, timers, advance };
  }

  test('identical active toasts coalesce with (×N) instead of stacking', () => {
    const { toasts, children } = mockToastEnv();
    const first = toasts.show('Bus 1 is lost', 'error');
    const second = toasts.show('Bus 1 is lost', 'error');
    const third = toasts.show('Bus 1 is lost', 'error');
    expect(children.length).toBe(1);
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(first.textContent).toBe('Bus 1 is lost (×3)');
  });

  test('burst of distinct messages sharing a groupKey coalesces into one toast', () => {
    const { toasts, children } = mockToastEnv();
    const el1 = toasts.show('Workers Celebrate! First Coal delivered to Mine A!', 'good', { groupKey: 'news:arrival', ms: 6000 });
    const el2 = toasts.show('Citizens Celebrate! First Coal arrive in Town B!', 'good', { groupKey: 'news:arrival', ms: 6000 });
    const el3 = toasts.show('Workers Celebrate! First Wood delivered to Mill C!', 'good', { groupKey: 'news:arrival', ms: 6000 });
    expect(children.length).toBe(1);
    expect(el2).toBe(el1);
    expect(el3).toBe(el1);
    expect(el1.textContent).toBe('Workers Celebrate! First Wood delivered to Mill C! (+2 more)');
  });

  test('stack cap evicts oldest toast and cleans up timers', () => {
    const { toasts, children, timers, advance } = mockToastEnv();
    toasts.show('Msg 1', 'info', { ms: 2000 });
    toasts.show('Msg 2', 'info', { ms: 2000 });
    toasts.show('Msg 3', 'info', { ms: 2000 });
    toasts.show('Msg 4', 'info', { ms: 2000 });
    expect(children.length).toBe(3);
    expect(children.map((c) => c.textContent)).toEqual(['Msg 2', 'Msg 3', 'Msg 4']);
    expect(timers.size).toBe(6); // 2 timers per remaining toast
    advance(2000);
    expect(children.length).toBe(0);
    expect(timers.size).toBe(0);
  });

  test('cooldownMs suppresses rapid re-fire after dismissal', () => {
    const { toasts, children, advance } = mockToastEnv();
    const t1 = toasts.show('Arrival notice', 'info', { ms: 1000, cooldownMs: 3000 });
    expect(t1).not.toBeNull();
    advance(1000);
    expect(children.length).toBe(0);
    const suppressed = toasts.show('Arrival notice', 'info', { ms: 1000, cooldownMs: 3000 });
    expect(suppressed).toBeNull();
    expect(children.length).toBe(0);
    advance(2500);
    const allowed = toasts.show('Arrival notice', 'info', { ms: 1000, cooldownMs: 3000 });
    expect(allowed).not.toBeNull();
    expect(children.length).toBe(1);
  });
});

describe('order cargo acceptance', () => {
  function busWithStop(g, { accepts = {}, supplies = false } = {}) {
    const st = { id: 900, name: 'Test stop', x: 5, y: 5, tiles: [], accepts, kinds: { bus: true }, cargo: {}, rating: {}, lastPickup: {} };
    g.state.stations.push(st);
    return st;
  }

  test('a bus to a stop that accepts no passengers gets the warning text', () => {
    const g = flatGame();
    const st = busWithStop(g, { accepts: { MAIL: true } });
    const v = { name: 'Bus 1', cargoId: 'PASS', orders: [{ stationId: st.id }] };
    // no houses in the catchment, so the stop neither accepts nor supplies passengers
    expect(unservedCargos(g.state, v, st)).toEqual(['PASS']);
    expect(orderCargoWarning(g.state, v, st)).toBe('Does not accept Passengers');
  });

  test('no warning when the stop accepts the carried cargo', () => {
    const g = flatGame();
    const st = busWithStop(g, { accepts: { PASS: true } });
    const v = { name: 'Bus 1', cargoId: 'PASS', orders: [{ stationId: st.id }] };
    expect(orderCargoWarning(g.state, v, st)).toBe('');
  });

  test('vehicle with no cargo never warns', () => {
    const g = flatGame();
    const st = busWithStop(g, {});
    expect(orderCargoWarning(g.state, { name: 'Lorry', orders: [] }, st)).toBe('');
  });

  test('mixed consist lists every carried cargo', () => {
    expect(vehicleCargos({ cargoId: 'COAL', consist: [{ modelId: 'w', cargoId: 'GOOD' }, { modelId: 'w', cargoId: 'COAL' }] }).sort())
      .toEqual(['COAL', 'GOOD']);
  });

  test('Issues: a vehicle whose stops accept none of its cargo is reported once per cargo', () => {
    const g = flatGame();
    const st = busWithStop(g, { accepts: {} });
    g.state.vehicles.push({ id: 77, name: 'Bus 77', cargoId: 'PASS', orders: [{ stationId: st.id }] });
    const probs = acceptanceProblems(g.state);
    const hit = probs.find((p) => p.vehicleId === 77);
    expect(hit).toBeDefined();
    expect(hit.message).toBe('Vehicle Bus 77: no stop on its orders accepts Passengers');
  });
});

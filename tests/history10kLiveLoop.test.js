import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { WILDERNESS_MAP_CONFIG } from '../js/config/history10k.js';
import {
  queueJungleClear,
  convertClearedToFarm,
} from '../js/simulation/wildernessMap.js';
import { createCityHud } from '../js/ui/cityHud.js';

/** Advance a Game by `n` whole game days using live `game.step()` ticks. */
function stepGameDays(game, days) {
  for (let i = 0; i < days; i++) {
    const { day, month, year } = game.state.date;
    do {
      game.step();
    } while (
      game.state.date.day === day &&
      game.state.date.month === month &&
      game.state.date.year === year
    );
  }
}

function makeMockEl(tag = 'div') {
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    innerHTML: '',
    title: '',
    style: {},
    dataset: {},
    parentNode: null,
    children,
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener(ev, fn) { listeners[ev] = fn; },
    click() { listeners.click?.(); },
    appendChild(ch) { if (ch && typeof ch === 'object') { ch.parentNode = node; children.push(ch); } return ch; },
    append(...items) {
      for (const it of items) {
        if (it && typeof it === 'object') { it.parentNode = node; children.push(it); }
      }
    },
    removeChild(ch) {
      const i = children.indexOf(ch);
      if (i >= 0) children.splice(i, 1);
      ch.parentNode = null;
      return ch;
    },
  });
  node.classList = {
    contains: (c) => node.className.split(/\s+/).includes(c),
    add(...cs) {
      for (const c of cs) if (c && !node.classList.contains(c)) node.className = (node.className + ' ' + c).trim();
    },
    remove(...cs) {
      node.className = node.className.split(/\s+/).filter((x) => !cs.includes(x)).join(' ');
    },
    toggle(c, force) {
      const on = force === undefined ? !node.classList.contains(c) : !!force;
      if (on) node.classList.add(c); else node.classList.remove(c);
    },
  };
  return node;
}

function walk(node, fn) {
  fn(node);
  for (const c of node.children || []) walk(c, fn);
}

describe('10,000-Year History Live Simulation Loop & HUD Integration', () => {
  test('live daily game.step() loop automatically completes timed jungle-clearing jobs', () => {
    const game = Game.create({ scenario: 'human_history_10k' });
    const st = game.state;

    // Pick 3 untamed jungle tiles
    const jungleCoords = [];
    for (let y = 0; y < st.map.height && jungleCoords.length < 3; y++) {
      for (let x = 0; x < st.map.width && jungleCoords.length < 3; x++) {
        const t = st.map.tiles[y * st.map.width + x];
        if (t && t.terrain === 'forest' && t.wilderness) jungleCoords.push({ x, y });
      }
    }
    expect(jungleCoords.length).toBe(3);

    for (const p of jungleCoords) {
      expect(queueJungleClear(st, p.x, p.y).ok).toBe(true);
    }
    expect(st.history10k.clearingJobs.length).toBe(3);

    // Step 2 live game days: jobs should still be in progress (jungleClearDays === 5)
    stepGameDays(game, 2);
    expect(st.history10k.clearingJobs.length).toBe(3);
    expect(st.history10k.clearedTiles).toBe(0);

    // Step 4 more live game days (6 total): all 3 jungle tiles finish clearing automatically
    stepGameDays(game, 4);
    expect(st.history10k.clearingJobs.length).toBe(0);
    expect(st.history10k.clearedTiles).toBe(3);
    expect(st.history10k.timberStock).toBe(3 * WILDERNESS_MAP_CONFIG.jungleClearTimberYield);
    for (const p of jungleCoords) {
      const tile = st.map.tiles[p.y * st.map.width + p.x];
      expect(tile.terrain).toBe('grass');
      expect(tile.wilderness).toBe(false);
      expect(tile.cleared).toBe(true);
    }
  });

  test('live monthly game.step() loop runs agriculture and grows population when farmland produces surplus food', () => {
    const game = Game.create({ scenario: 'human_history_10k' });
    const st = game.state;

    // Clear 6 jungle tiles via live daily loop, then convert them to farmland
    const jungleCoords = [];
    for (let y = 0; y < st.map.height && jungleCoords.length < 6; y++) {
      for (let x = 0; x < st.map.width && jungleCoords.length < 6; x++) {
        const t = st.map.tiles[y * st.map.width + x];
        if (t && t.terrain === 'forest' && t.wilderness) jungleCoords.push({ x, y });
      }
    }
    for (const p of jungleCoords) expect(queueJungleClear(st, p.x, p.y).ok).toBe(true);
    stepGameDays(game, WILDERNESS_MAP_CONFIG.jungleClearDays + 1);

    for (const p of jungleCoords) {
      expect(convertClearedToFarm(st, p.x, p.y).ok).toBe(true);
    }
    const popBefore = st.towns[0].population;

    // Step across 2+ game months (~65 days) via live game.step()
    stepGameDays(game, 65);

    expect(st.history10k.farmTiles).toBe(6);
    expect(st.history10k.foodProducedPerMonth).toBeGreaterThan(0);
    expect(st.history10k.foodRatio).toBeGreaterThanOrEqual(1.0);
    expect(st.towns[0].population).toBeGreaterThan(popBefore);
  });

  test('live yearly game.step() rollover advances state.history10k.historicalYear from -8000 to -7750', () => {
    const game = Game.create({ scenario: 'human_history_10k' });
    const st = game.state;
    expect(st.history10k.historicalYear).toBe(-8000);

    // Jump to late December and step through the year boundary via live game.step()
    st.date.month = 11;
    st.date.day = 28;
    const startYear = st.date.year;
    while (st.date.year === startYear) {
      game.step();
    }

    expect(st.date.year).toBe(startYear + 1);
    expect(st.history10k.historicalYear).toBe(-7750);
  });

  test('classic games without history10k do not activate history10k state on step()', () => {
    const classic = Game.create({ seed: 42, width: 32, height: 32 });
    expect(classic.state.history10k).toBeUndefined();
    stepGameDays(classic, 35);
    expect(classic.state.history10k).toBeUndefined();
  });

  test('cityHud mounts History10k & Singularity live badge strip only when active and routes button clicks', () => {
    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    globalThis.Node = class MockNode {};
    globalThis.document = {
      createElement: (tag) => makeMockEl(tag),
      createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
      getElementById: () => null,
    };
    try {
      const host = makeMockEl('main');
      const opened = [];
      const game = Game.create({ scenario: 'human_history_10k' });
      game.state.history10k.foodRatio = 1.2;
      game.state.history10k.farmTiles = 6;
      const app = {
        game,
        open: (winId) => opened.push(winId),
      };

      const hud = createCityHud(app, host);
      let strip = null;
      let yearPill = null;
      let foodPill = null;
      let techBtn = null;
      let singBtn = null;
      walk(hud.el, (n) => {
        if (n.classList?.contains('city-hud-history10k')) strip = n;
        if (n.classList?.contains('city-pill-history-year')) yearPill = n;
        if (n.classList?.contains('city-pill-history-food')) foodPill = n;
        if (n.classList?.contains('city-pill-history-tech')) techBtn = n;
        if (n.classList?.contains('city-pill-singularity')) singBtn = n;
      });

      expect(strip).not.toBeNull();
      expect(yearPill.children[1].textContent).toContain('8000 BCE');
      expect(yearPill.children[1].textContent).toContain('Neolithic');
      expect(foodPill.children[1].textContent).toContain('Food 120%');
      expect(foodPill.children[1].textContent).toContain('6 farms');

      techBtn.click();
      singBtn.click();
      expect(opened).toEqual(['history10k', 'singularity']);

      // Disabling both history10k and singularityMode removes the badge strip cleanly
      game.state.history10k.enabled = false;
      game.state.settings.singularityMode = false;
      hud.update();
      let foundAfterDisable = false;
      walk(hud.el, (n) => {
        if (n.classList?.contains('city-hud-history10k')) foundAfterDisable = true;
      });
      expect(foundAfterDisable).toBe(false);

      hud.destroy();
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });
});

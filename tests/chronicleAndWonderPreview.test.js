/**
 * Wave 29D regression suite:
 * - recordCivChronicle(state, kind, text, factionId) in js/simulation/civDiplomacy.js (50-entry cap, { tick, kind, text, factionId })
 * - Chronicle logging on setCivDiplomaticStance, sendCivTribute, tickCivWonders (single-fire 'wonder'), and evaluateCivVictory (single-fire 'victory')
 * - saveMigrate.js preservation & sanitization of state.civRts.chronicle (50-entry cap, filtering invalid entries)
 * - civRtsHud.js 📜 Chronicle toggle button & .civ-chronicle-popover rendering
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { recordCivChronicle, setCivDiplomaticStance, sendCivTribute } from '../js/simulation/civDiplomacy.js';
import { tickCivWonders } from '../js/simulation/civWonders.js';
import { evaluateCivVictory } from '../js/simulation/civVictory.js';
import { placeCivBuilding, getCivFaction } from '../js/simulation/civUnits.js';
import { migrate } from '../js/simulation/saveMigrate.js';
import { createCivRtsHud } from '../js/ui/windows/civRtsHud.js';

function makeDomShim() {
  const makeEl = (tag) => {
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      className: '',
      id: '',
      type: '',
      textContent: '',
      value: '',
      title: '',
      hidden: false,
      disabled: false,
      dataset: {},
      style: {},
      attrs: {},
      children: [],
      parentNode: null,
      listeners: {},
      classList: {
        _set: new Set(),
        add(...cs) {
          cs.forEach((c) => this._set.add(c));
          el.className = Array.from(this._set).join(' ');
        },
        remove(...cs) {
          cs.forEach((c) => this._set.delete(c));
          el.className = Array.from(this._set).join(' ');
        },
        toggle(c, force) {
          const on = force !== undefined ? Boolean(force) : !this._set.has(c);
          if (on) this._set.add(c);
          else this._set.delete(c);
          el.className = Array.from(this._set).join(' ');
          return on;
        },
        contains(c) {
          return this._set.has(c);
        },
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
      getAttribute(k) {
        return this.attrs[k] ?? null;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (!n) continue;
          if (typeof n === 'string') {
            this.textContent += n;
            continue;
          }
          n.parentNode = this;
          this.children.push(n);
        }
      },
      appendChild(n) {
        if (n) {
          n.parentNode = this;
          this.children.push(n);
        }
        return n;
      },
      replaceChildren(...nodes) {
        this.children = [];
        this.append(...nodes);
      },
      addEventListener(evt, fn) {
        this.listeners[evt] = this.listeners[evt] || [];
        this.listeners[evt].push(fn);
      },
      removeEventListener() {},
      click(evtOverrides = {}) {
        const list = this.listeners.click || [];
        for (const fn of list) {
          fn({ target: this, preventDefault() {}, stopPropagation() {}, ...evtOverrides });
        }
      },
      getContext() {
        return {
          save() {},
          restore() {},
          clearRect() {},
          fillRect() {},
          strokeRect() {},
          beginPath() {},
          arc() {},
          fill() {},
          stroke() {},
          moveTo() {},
          lineTo() {},
          closePath() {},
        };
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (matchesSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    return el;
  };

  function matchesSelector(el, sel) {
    if (!el || !sel) return false;
    if (sel.startsWith('.')) {
      const cls = sel.slice(1);
      return (el.className || '').split(/\s+/).includes(cls) || el.classList.contains(cls);
    }
    const attrMatch = sel.match(/^\[data-([a-zA-Z0-9-]+)="([^"]*)"\]$/);
    if (attrMatch) {
      const camel = attrMatch[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return el.dataset?.[camel] === attrMatch[2];
    }
    return false;
  }

  const body = makeEl('body');
  const doc = {
    body,
    createElement: (tag) => makeEl(tag),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {},
  };
  return { doc, body };
}

describe('Wave 29: Match Chronicle & Wonder QA', () => {
  test('1. recordCivChronicle enforces 50-entry cap and { tick, kind, text, factionId } structure', () => {
    expect(recordCivChronicle(null, 'info', 'ignored')).toBeNull();
    const state = { tick: 12 };
    expect(recordCivChronicle(state, '', 'default kind')?.kind).toBe('event');


    const first = recordCivChronicle(state, 'diplomacy', 'Treaty signed', 1);
    expect(first).toEqual({
      tick: 12,
      kind: 'diplomacy',
      text: 'Treaty signed',
      factionId: 1,
    });

    for (let i = 0; i < 65; i++) {
      state.tick = 100 + i;
      recordCivChronicle(state, 'event', `Entry ${i}`, i % 2 === 0 ? 1 : 2);
    }

    expect(state.civRts.chronicle).toHaveLength(50);
    expect(state.civRts.chronicle[0].text).toBe('Entry 15');
    expect(state.civRts.chronicle[49]).toEqual({
      tick: 164,
      kind: 'event',
      text: 'Entry 64',
      factionId: 1,
    });
  });

  test('2. setCivDiplomaticStance, sendCivTribute, tickCivWonders (single-fire wonder), and evaluateCivVictory (single-fire victory) log chronicle entries', () => {
    const game = Game.create({ seed: 2901, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const state = game.state;
    state.tick = 50;
    const f1 = getCivFaction(state, 1);
    const f2 = getCivFaction(state, 2);
    f1.stockpile.gold = 2000;

    // Diplomacy & Tribute chronicle entries
    const dipRes = setCivDiplomaticStance(state, 1, 2, 'war');
    expect(dipRes.ok).toBe(true);
    const tribRes = sendCivTribute(state, 1, 2, 'gold', 100);
    expect(tribRes.ok).toBe(true);

    expect(state.civRts.chronicle.some((e) => e.kind === 'diplomacy')).toBe(true);
    expect(state.civRts.chronicle.some((e) => e.kind === 'tribute')).toBe(true);

    // Wonder completion single-fire chronicle entry
    const pyramids = placeCivBuilding(state, {
      factionId: 1,
      typeId: 'wonder_pyramids',
      x: 20,
      y: 20,
      completed: true,
    });
    expect(pyramids).toBeTruthy();

    tickCivWonders(state, 1);
    tickCivWonders(state, 1);
    tickCivWonders(state, 1);

    const wonderEntries = state.civRts.chronicle.filter((e) => e.kind === 'wonder');
    expect(wonderEntries).toHaveLength(1);
    expect(wonderEntries[0].factionId).toBe(1);
    expect(pyramids.wonderChronicleLogged).toBe(true);

    // Victory single-fire chronicle entry (eliminate Faction 2 civic centers/units -> Conquest victory)
    state.civBuildings = state.civBuildings.filter((b) => b.factionId !== 2);
    state.civUnits = state.civUnits.filter((u) => u.factionId !== 2);
    if (f2) f2.eliminated = true;

    const v1 = evaluateCivVictory(state);
    const v2 = evaluateCivVictory(state);
    expect(v1).toBeTruthy();
    expect(v2).toEqual(v1);

    const victoryEntries = state.civRts.chronicle.filter((e) => e.kind === 'victory');
    expect(victoryEntries).toHaveLength(1);
    expect(victoryEntries[0].factionId).toBe(state.civVictory.winnerFactionId);
  });

  test('3. saveMigrate preserves and sanitizes state.civRts.chronicle (50-entry cap & invalid entry filtering)', () => {
    const game = Game.create({ seed: 2902, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });
    const st = game.state;
    st.civRts = st.civRts || {};

    const rawList = [
      null,
      { kind: '', text: 'missing kind', tick: 5 },
      { kind: 'wonder', text: '   ', tick: 6 },
      'bad-string',
    ];
    for (let i = 0; i < 60; i++) {
      rawList.push({
        tick: i === 5 ? -10 : i + 1.9,
        kind: '  diplomacy  ',
        text: `Chronicle ${i}`,
        factionId: i % 2 === 0 ? 1 : 2,
      });
    }
    st.civRts.chronicle = rawList;

    const migrated = migrate(JSON.parse(JSON.stringify(st)));
    expect(Array.isArray(migrated.civRts.chronicle)).toBe(true);
    expect(migrated.civRts.chronicle).toHaveLength(50);
    expect(migrated.civRts.chronicle[0].text).toBe('Chronicle 10');
    expect(migrated.civRts.chronicle[0].kind).toBe('diplomacy');
    expect(migrated.civRts.chronicle[0].tick).toBe(11);
    expect(migrated.civRts.chronicle[49].text).toBe('Chronicle 59');

    // Non-array chronicle resets to []
    st.civRts.chronicle = { broken: true };
    const migratedBad = migrate(JSON.parse(JSON.stringify(st)));
    expect(migratedBad.civRts.chronicle).toEqual([]);
  });

  test('4. civRtsHud renders 📜 Chronicle toggle button and .civ-chronicle-popover entries', () => {
    const { doc, body } = makeDomShim();
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    globalThis.document = doc;
    globalThis.window = {
      innerWidth: 1024,
      innerHeight: 768,
      addEventListener() {},
      removeEventListener() {},
    };

    const game = Game.create({ seed: 2903, width: 64, height: 64, settings: { ...CIV_RTS_MODE_SETTINGS } });

    try {
      const hud = createCivRtsHud({ game, renderer: { camera: {} }, container: body });
      hud.update();

      const chronBtn = body.querySelector('[data-action="chronicle"]');
      const popover = body.querySelector('.civ-chronicle-popover');
      expect(chronBtn).toBeTruthy();
      expect(popover).toBeTruthy();
      expect(chronBtn.textContent).toBe('📜 Chronicle');
      expect(popover.hidden).toBe(true);

      // Record chronicle entries and update HUD
      game.state.tick = 77;
      recordCivChronicle(game.state, 'wonder', 'Player completed Great Pyramids!', 1);
      hud.update();
      expect(chronBtn.textContent).toContain('📜 ');

      // Toggle popover open
      chronBtn.click();
      expect(popover.hidden).toBe(false);
      const list = popover.querySelector('.civ-chronicle-list');
      expect(list).toBeTruthy();
      expect(list.children.length).toBeGreaterThanOrEqual(1);
      const collectText = (n) => (n?.textContent || '') + (n?.children || []).map(collectText).join(' ');
      const rowText = collectText(list.children[0]);
      expect(rowText).toContain('Great Pyramids');

      // Toggle popover closed
      chronBtn.click();
      expect(popover.hidden).toBe(true);
    } finally {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
    }
  });
});

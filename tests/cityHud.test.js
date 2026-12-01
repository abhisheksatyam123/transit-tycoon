/**
 * Tests for the floating Live City HUD telemetry strip (js/ui/cityHud.js).
 */
import { describe, test, expect } from 'bun:test';
import { createCityHud } from '../js/ui/cityHud.js';

function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: tag.toUpperCase(),
    id: '',
    textContent: '',
    style: {},
    parentNode: null,
    children,
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) { if (force === undefined ? !classes.has(c) : force) classes.add(c); else classes.delete(c); },
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener(ev, fn) { listeners[ev] = fn; },
    appendChild(ch) { if (ch && typeof ch === 'object') { ch.parentNode = node; children.push(ch); } return ch; },
    append(...items) {
      for (const it of items) {
        if (it && typeof it === 'object') { it.parentNode = node; children.push(it); }
      }
    },
    removeChild(ch) {
      const i = children.indexOf(ch);
      if (i >= 0) children.splice(i, 1);
    },
  });
  return node;
}

describe('Live City HUD Strip', () => {
  test('mounts the telemetry pills and updates cleanly from live game state', () => {
    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    class MockNode {}
    globalThis.Node = MockNode;
    globalThis.document = {
      createElement: (tag) => makeMockEl(tag),
      createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
      getElementById: () => null,
    };
    try {
      const host = makeMockEl('main');
      const app = {
        renderer: { overlay: { dayNight: true } },
        simPool: { getStats: () => ({ mode: 'workers', workerCount: 4 }) },
        game: {
          state: { tick: 120 },
          getTimeOfDay: () => ({ hour: 14.5, phase: 'day' }),
          getWeatherState: () => ({ kind: 'clear' }),
          computeCityHappiness: () => ({ overall: 78, rating: 'Thriving' }),
          getResearchSnapshot: () => ({ points: 20, dailyRp: 17, activeTechId: 'industrial_metallurgy', unlocked: [], techs: [{ id: 'industrial_metallurgy', name: 'Industrial Metallurgy', cost: 40 }] }),
          getSupplyChainSnapshot: () => ({ shortages: [], stockpile: { steel: 30 }, totalProduced: { vehicles: 42 } }),
        },
        openWindow() {},
      };
      const hud = createCityHud(app, host);
      expect(host.children.length).toBe(1);
      // 6 mounted: the R/C/I demand pill (index 2) stays hidden while the rciDemand setting is off
      expect(hud.el.children.length).toBe(6);
      expect(hud.el.children[2].style.display).toBe('none');
      const texts = hud.el.children.filter((_, i) => i !== 2).map((btn) => btn.children[1].textContent);
      expect(texts[0]).toContain('2:30 PM');
      expect(texts[1]).toContain('78%');
      expect(texts[2]).toContain('50%');
      expect(texts[3]).toContain('42 cars');
      expect(texts[4]).toContain('4T');
      hud.destroy();
      expect(host.children.length).toBe(0);
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });

  test('R/C/I demand pill shows once rciDemand is on and zones exist', () => {
    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    globalThis.Node = class MockNode {};
    globalThis.document = { createElement: (tag) => makeMockEl(tag), createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }), getElementById: () => null };
    try {
      const host = makeMockEl('main');
      const state = { tick: 0, settings: { rciDemand: true } };
      const app = { game: { state, getRciDemand: () => ({ R: 40, C: -5, I: 0, residents: 10, jobsC: 0, jobsI: 0, jobsOther: 0 }) } };
      const hud = createCityHud(app, host);
      const pill = hud.el.children[2];
      expect(pill.style.display).toBe('none'); // nothing zoned yet
      state.hasZones = true;
      hud.update();
      expect(pill.style.display).toBe('');
      expect(pill.children[1].textContent).toBe('R +40 · C -5 · I 0');
      expect(pill.getAttribute('title')).toContain('residential 40');
      hud.destroy();
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });
});

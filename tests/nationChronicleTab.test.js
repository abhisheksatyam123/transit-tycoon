/**
 * Tests for Chronicle & Historical Milestones tab module (`js/ui/windows/nationChronicleTab.js`).
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { summarizeNationChronicle, renderChroniclePane } from '../js/ui/windows/nationChronicleTab.js';
import { NATION_MILESTONES } from '../js/simulation/nationChronicle.js';
import { initNationProgress } from '../js/simulation/nationProgress.js';

class FakeNode {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this._classes = new Set();
    this._text = '';
    this._listeners = {};
    this.disabled = false;
    this.classList = {
      add: (c) => this._classes.add(c),
      remove: (c) => this._classes.delete(c),
      contains: (c) => this._classes.has(c),
      toggle: (c, on) => {
        const v = on === undefined ? !this._classes.has(c) : !!on;
        if (v) this._classes.add(c);
        else this._classes.delete(c);
        return v;
      },
    };
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get firstChild() { return this.children[0] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.children.indexOf(this);
    return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
  }
  get textContent() {
    return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text;
  }
  set textContent(v) {
    this._text = String(v);
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) { return this.insertBefore(c, null); }
  append(...nodes) {
    for (const n of nodes) {
      if (n instanceof FakeNode) this.appendChild(n);
      else if (n !== null && n !== undefined) {
        const t = new FakeNode('#TEXT');
        t._text = String(n);
        this.appendChild(t);
      }
    }
  }
  insertBefore(c, ref) {
    if (c.parentNode) c.remove();
    c.parentNode = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) this.children.splice(idx, 0, c);
    else this.children.push(c);
    return c;
  }
  removeChild(c) {
    const idx = this.children.indexOf(c);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      c.parentNode = null;
    }
    return c;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  addEventListener(type, fn) {
    (this._listeners[type] ||= []).push(fn);
  }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this);
    for (const c of this.children) c.findAll(pred, out);
    return out;
  }
}

let origDocument;
let origNode;

beforeEach(() => {
  origDocument = globalThis.document;
  origNode = globalThis.Node;
  globalThis.Node = FakeNode;
  globalThis.document = {
    createElement: (tag) => new FakeNode(tag),
    createTextNode: (text) => {
      const n = new FakeNode('#TEXT');
      n._text = String(text);
      return n;
    },
  };
});

afterEach(() => {
  globalThis.document = origDocument;
  globalThis.Node = origNode;
});

function collectAllStyleStrings(root) {
  const nodes = root.findAll(() => true);
  const chunks = [];
  for (const node of nodes) {
    for (const [k, v] of Object.entries(node.style || {})) {
      chunks.push(`${k}:${String(v)}`);
    }
  }
  return chunks.join('; ').toLowerCase();
}

describe('Nation Chronicle Tab (Railhead Dispatch)', () => {
  test('summarizeNationChronicle computes unlocked count, RP totals, newest-first order, and upcoming milestones', () => {
    const state = {
      nationMilestonesUnlocked: ['first_extractor', 'first_housing', 'pop_50'],
      nationChronicle: [
        {
          id: 'first_extractor',
          title: 'First Harvest of the Earth',
          summary: 'First extractor built.',
          year: 1,
          day: 5,
          eraId: 'stone_age',
          rpBonus: 10,
        },
        {
          id: 'pop_50',
          title: 'Growing Township',
          summary: 'Reached 50 citizens.',
          year: 2,
          day: 3,
          eraId: 'bronze_iron',
          rpBonus: 15,
        },
        {
          id: 'first_housing',
          title: 'Hearth & Shelter',
          summary: 'First housing block built.',
          year: 1,
          day: 12,
          eraId: 'stone_age',
          rpBonus: 10,
        },
      ],
    };

    const summary = summarizeNationChronicle(state);
    expect(summary.unlockedCount).toBe(3);
    expect(summary.totalMilestones).toBe(NATION_MILESTONES.length);
    expect(summary.totalRpBonus).toBe(35);
    expect(summary.entries.map((e) => e.id)).toEqual(['pop_50', 'first_housing', 'first_extractor']);
    expect(summary.upcoming.length).toBe(NATION_MILESTONES.length - 3);
    expect(summary.upcoming.some((m) => m.id === 'first_extractor')).toBe(false);
    expect(summary.upcoming.some((m) => m.id === 'first_school')).toBe(true);

    // Ensure original array was not mutated
    expect(state.nationChronicle.map((e) => e.id)).toEqual(['first_extractor', 'pop_50', 'first_housing']);
  });

  test('renderChroniclePane renders empty state cleanly and lists all upcoming milestones', () => {
    const state = {};
    initNationProgress(state);
    const container = new FakeNode('div');
    container.appendChild(new FakeNode('span')); // should be cleared

    renderChroniclePane(container, state);

    expect(container.children.length).toBe(1);
    expect(container.textContent).toContain('Milestones Unlocked');
    expect(container.textContent).toContain(`0 / ${NATION_MILESTONES.length}`);
    expect(container.textContent).toContain('+0 RP');
    expect(container.textContent).toContain('Stone Age');

    const emptyNotice = container.findAll((n) => n.dataset.role === 'chronicle-empty');
    expect(emptyNotice.length).toBe(1);
    expect(emptyNotice[0].textContent).toContain('No historical milestones recorded yet.');

    const upcomingCards = container.findAll((n) => n.dataset.upcomingMilestone);
    expect(upcomingCards.length).toBe(NATION_MILESTONES.length);
    expect(upcomingCards[0].textContent).toContain('+10 RP');
  });

  test('renderChroniclePane renders recorded entries newest-first and remaining upcoming milestones when populated', () => {
    const state = {
      nation: { enabled: true, era: 'bronze_iron', unlocked: ['foraging_stone', 'bronze_smelting'] },
      nationMilestonesUnlocked: ['first_extractor', 'era_bronze_iron'],
      nationChronicle: [
        {
          id: 'first_extractor',
          title: 'First Harvest of the Earth',
          summary: 'Secured raw materials for growth.',
          year: 1,
          day: 8,
          eraId: 'stone_age',
          rpBonus: 10,
        },
        {
          id: 'era_bronze_iron',
          title: 'Dawn of Metallurgy',
          summary: 'Entered the Bronze & Iron Age.',
          year: 3,
          day: 21,
          eraId: 'bronze_iron',
          rpBonus: 25,
        },
      ],
    };

    const container = new FakeNode('div');
    renderChroniclePane(container, state);

    expect(container.textContent).toContain(`2 / ${NATION_MILESTONES.length}`);
    expect(container.textContent).toContain('+35 RP');
    expect(container.textContent).toContain('Bronze & Iron Age');

    const entryCards = container.findAll((n) => n.dataset.chronicleEntry);
    expect(entryCards.length).toBe(2);
    expect(entryCards[0].dataset.chronicleEntry).toBe('era_bronze_iron');
    expect(entryCards[0].textContent).toContain('Year 3, Day 21');
    expect(entryCards[0].textContent).toContain('Bronze');
    expect(entryCards[0].textContent).toContain('Dawn of Metallurgy');
    expect(entryCards[0].textContent).toContain('+25 RP');

    expect(entryCards[1].dataset.chronicleEntry).toBe('first_extractor');
    expect(entryCards[1].textContent).toContain('Year 1, Day 8');
    expect(entryCards[1].textContent).toContain('+10 RP');

    const upcomingCards = container.findAll((n) => n.dataset.upcomingMilestone);
    expect(upcomingCards.length).toBe(NATION_MILESTONES.length - 2);
    expect(upcomingCards.some((n) => n.dataset.upcomingMilestone === 'era_bronze_iron')).toBe(false);
  });

  test('rendered styles use Railhead Dispatch palette with zero neon cyan and zero backdrop-filter', () => {
    const state = {
      nation: { enabled: true, era: 'information_age', unlocked: [] },
      nationMilestonesUnlocked: ['first_extractor'],
      nationChronicle: [
        {
          id: 'first_extractor',
          title: 'First Harvest of the Earth',
          summary: 'First extractor built.',
          year: 1,
          day: 2,
          eraId: 'information_age',
          rpBonus: 10,
        },
      ],
    };

    const container = new FakeNode('div');
    renderChroniclePane(container, state);

    const styles = collectAllStyleStrings(container);
    expect(styles).toContain('#1c1a17');
    expect(styles).toContain('#23201c');
    expect(styles).toContain('#181613');
    expect(styles).toContain('#3a352e');
    expect(styles).toContain('#f3ede0');
    expect(styles).toContain('#b5aa99');
    expect(styles).toContain('#e0a12b');
    expect(styles).toContain('#2e9b63');

    // Zero neon cyan and zero backdrop-filter
    expect(styles).not.toContain('backdropfilter');
    expect(styles).not.toContain('backdrop-filter');
    expect(styles).not.toContain('cyan');
    expect(styles).not.toContain('#06b6d4');
    expect(styles).not.toContain('#00ffff');
    expect(styles).not.toContain('#22d3ee');
    expect(styles).not.toContain('#38bdf8');
  });
});

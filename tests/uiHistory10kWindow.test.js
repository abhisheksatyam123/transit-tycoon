/**
 * Tests for 10,000 Years of Human History Chronicle, Tech & Action UI Window
 * (`js/ui/windows/history10k.js`), window registry registration (`history10k`),
 * and Singularity window navigation buttons (`History & Tech`, `Border Customs`).
 */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  generateWildernessMap,
  tickWildernessClearing,
  tickAgricultureAndPopulation,
} from '../js/simulation/wildernessMap.js';
import {
  openHistory10k,
  findAnchorTown,
  findNearestJungleTile,
  findNearestClearedFarmableTile,
  executeClearNearbyJungle,
  executeConvertClearedToFarm,
  executeGeologicalSurvey,
} from '../js/ui/windows/history10k.js';
import { openSingularity } from '../js/ui/windows/singularity.js';
import { listWindows, preloadWindow } from '../js/ui/windows/index.js';

class FakeNode {
  constructor(tag, text = '') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this.className = '';
    this.disabled = false;
    this._text = String(text);
    this._html = '';
    this._listeners = {};
  }
  get firstChild() { return this.children[0] || null; }
  get textContent() {
    if (this.children.length) return this.children.map((c) => c.textContent).join('');
    return this._text;
  }
  set textContent(v) {
    this._text = String(v);
    this._html = '';
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  get innerHTML() {
    if (this._html) return this._html;
    if (this.children.length) return this.children.map((c) => c.innerHTML || c.textContent).join('');
    return this._text;
  }
  set innerHTML(v) {
    this._html = String(v);
    this._text = '';
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) {
    if (c.parentNode) c.parentNode.removeChild(c);
    this.children.push(c);
    c.parentNode = this;
    return c;
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n == null || n === false) continue;
      this.appendChild(n instanceof FakeNode ? n : new FakeNode('#TEXT', String(n)));
    }
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  addEventListener(type, fn) {
    (this._listeners[type] ||= []).push(fn);
  }
  click() {
    for (const fn of this._listeners.click || []) fn({ target: this, preventDefault() {}, stopPropagation() {} });
  }
}

function collectNodes(root, pred, out = []) {
  if (pred(root)) out.push(root);
  for (const c of root.children || []) collectNodes(c, pred, out);
  return out;
}

function collectHtml(root) {
  let buf = root._html || root._text || '';
  for (const c of root.children || []) buf += '\n' + collectHtml(c);
  return buf;
}

function makeWildernessApp() {
  const g = flatGame(42, 48, 48);
  generateWildernessMap(g.state, 10000);
  g.state.company.cash = 100000;

  const openedWindows = [];
  const toasts = [];
  let lastBuilt = null;

  const app = {
    game: g,
    openedWindows,
    toasts,
    open(name) {
      openedWindows.push(name);
    },
    toast(msg, kind) {
      toasts.push({ msg, kind });
    },
    wm: {
      open(id, spec) {
        const body = new FakeNode('div');
        const refresh = spec.build(body);
        lastBuilt = { id, spec, body, refresh };
        return lastBuilt;
      },
    },
  };
  return { app, state: g.state };
}

describe('10k History Chronicle, Tech & Action UI Window', () => {
  let prevDocument;
  let prevNode;

  beforeEach(() => {
    prevDocument = globalThis.document;
    prevNode = globalThis.Node;
    globalThis.Node = /** @type {any} */ (FakeNode);
    globalThis.document = /** @type {any} */ ({
      createElement: (tag) => new FakeNode(tag),
      createTextNode: (text) => new FakeNode('#TEXT', text),
    });
  });

  afterEach(() => {
    globalThis.document = prevDocument;
    globalThis.Node = prevNode;
  });

  test('window registry includes history10k and preloads openHistory10k', async () => {
    expect(listWindows()).toContain('history10k');
    const loaded = await preloadWindow('history10k');
    expect(loaded).toBe(true);
  });

  test('renders top banner, wilderness gauges, actions, tech tree, and chronicle', () => {
    const { app } = makeWildernessApp();
    const win = openHistory10k(app);

    expect(win.id).toBe('history10k');
    const html = collectHtml(win.body);
    expect(html).toContain('8000 BCE');
    expect(html).toContain('Neolithic &amp; Agricultural Dawn');
    expect(html).toContain('Next Guidance:');
    expect(html).toContain('ui-svg-gauge');
    expect(html).toContain('Industrialization Gate:');
    expect(html).toContain('Jungle Clearing & Fire');
  });

  test('executes jungle clearing, farmland conversion, geological survey, and tech research via UI buttons', () => {
    const { app, state } = makeWildernessApp();
    const town = findAnchorTown(state);
    expect(town).not.toBeNull();

    // Ensure at least one mineral deposit is within radius 18 of town for deterministic survey assertion
    const depX = Math.min(state.map.width - 2, town.x + 6);
    const depY = town.y;
    state.map.tiles[depY * state.map.width + depX].deposit = { type: 'iron', richness: 85, surveyed: false };

    const win = openHistory10k(app);
    const findBtn = (labelPart) =>
      collectNodes(win.body, (n) => n.tagName === 'BUTTON' && n.textContent.includes(labelPart))[0];

    // 1. Clear Nearby Jungle (5d)
    const clearBtn = findBtn('Clear Nearby Jungle');
    expect(clearBtn).toBeDefined();
    clearBtn.click();
    expect(state.history10k.clearingJobs.length).toBe(1);

    // Advance 5 days to finish clearing and harvest timber
    const completed = tickWildernessClearing(state, 5);
    expect(completed).toBe(1);
    expect(state.history10k.timberStock).toBeGreaterThan(0);

    // 2. Convert Cleared Land to Farm
    const farmBtn = findBtn('Convert Cleared Land to Farm');
    expect(farmBtn).toBeDefined();
    farmBtn.click();
    expect(state.history10k.farmTiles).toBe(1);

    tickAgricultureAndPopulation(state);
    win.refresh();
    expect(collectHtml(win.body)).toContain('Farmland Tiles: <b>1 / 6</b>');

    // 3. Geological Survey
    const surveyBtn = findBtn('Geological Survey');
    expect(surveyBtn).toBeDefined();
    surveyBtn.click();
    expect(state.map.tiles[depY * state.map.width + depX].deposit.surveyed).toBe(true);
    expect(collectHtml(win.body)).toContain('Surveyed');

    // 4. Tech Research (slash_and_burn -> free, then domestication_and_plow -> 5 RP + $500)
    const researchBtn1 = collectNodes(
      win.body,
      (n) => n.tagName === 'BUTTON' && n.dataset.techId === 'slash_and_burn',
    )[0];
    expect(researchBtn1).toBeDefined();
    researchBtn1.click();
    expect(state.history10k.unlockedTechs).toContain('slash_and_burn');
    expect(state.history10k.chronicle.length).toBe(1);

    const htmlAfterTech1 = collectHtml(win.body);
    expect(htmlAfterTech1).toContain('Neolithic communities used controlled fire');

    state.history10k.researchPoints = 20;
    win.refresh();
    const researchBtn2 = collectNodes(
      win.body,
      (n) => n.tagName === 'BUTTON' && n.dataset.techId === 'domestication_and_plow',
    )[0];
    expect(researchBtn2).toBeDefined();
    researchBtn2.click();
    expect(state.history10k.unlockedTechs).toContain('domestication_and_plow');
    expect(state.history10k.chronicle.length).toBe(2);

    // 5. Quick navigation buttons to Singularity and Trade
    findBtn('Singularity Core').click();
    findBtn('Border Customs').click();
    expect(app.openedWindows).toEqual(['singularity', 'trade']);
  });

  test('exported action helpers find nearest tiles and execute cleanly', () => {
    const { state } = makeWildernessApp();
    const nearestJungle = findNearestJungleTile(state);
    expect(nearestJungle).not.toBeNull();

    const clearRes = executeClearNearbyJungle(state);
    expect(clearRes.ok).toBe(true);
    expect(clearRes.x).toBe(nearestJungle.x);
    expect(clearRes.y).toBe(nearestJungle.y);

    const nearestFarmable = findNearestClearedFarmableTile(state);
    expect(nearestFarmable).not.toBeNull();
    const farmRes = executeConvertClearedToFarm(state);
    expect(farmRes.ok).toBe(true);

    const surveyRes = executeGeologicalSurvey(state, 18);
    expect(surveyRes.ok).toBe(true);
  });

  test('openSingularity includes History & Tech and Border Customs navigation buttons', () => {
    const { app } = makeWildernessApp();
    const win = openSingularity(app);
    const buttons = collectNodes(win.body, (n) => n.tagName === 'BUTTON');
    const historyBtn = buttons.find((b) => b.textContent === 'History & Tech');
    const customsBtn = buttons.find((b) => b.textContent === 'Border Customs');

    expect(historyBtn).toBeDefined();
    expect(customsBtn).toBeDefined();

    historyBtn.click();
    customsBtn.click();
    expect(app.openedWindows).toEqual(['history10k', 'trade']);
  });
});

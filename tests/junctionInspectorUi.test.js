/**
 * Junction Inspector UI tests (js/ui/windows/junctionInspector.js):
 * - Trafficity-style 220x220 interactive SVG lane-to-lane connector
 * - Approach selection & Left/Straight/Right movement toggling, right-click / Reset Approach
 * - Keep Clear Box toggle (via game.setKeepClear and direct tile.keepClear fallback)
 * - Automatic road hierarchy priority readout & backward-compatible No Left (N/E/S/W) controls
 */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import {
  openJunctionInspector,
  buildMovementPath,
  formatHierarchyPriority,
} from '../js/ui/windows/junctionInspector.js';
import {
  TURN_LEFT,
  TURN_STRAIGHT,
  TURN_RIGHT,
  TURN_ALL,
} from '../js/simulation/laneControl.js';
import { getJunctionInfo } from '../js/simulation/trafficSignals.js';
import { flatGame } from './helpers.js';

class FakeNode {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.className = '';
    this.attrs = {};
    this.listeners = {};
    this._text = '';
    this.title = '';
    const self = this;
    this.classList = {
      contains: (c) => self.className.split(/\s+/).includes(c),
      add: (c) => { if (!self.classList.contains(c)) self.className = (self.className + ' ' + c).trim(); },
      remove: (c) => { self.className = self.className.split(/\s+/).filter((x) => x !== c).join(' '); },
      toggle: (c, on) => { const v = on === undefined ? !self.classList.contains(c) : !!on; if (v) self.classList.add(c); else self.classList.remove(c); },
    };
  }
  appendChild(c) { return this.insertBefore(c, null); }
  insertBefore(c, ref) {
    if (c.parentNode) c.parentNode.removeChild(c);
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
    c.parentNode = this;
    return c;
  }
  append(...items) { for (const it of items) this.appendChild(it instanceof FakeNode ? it : makeText(it)); }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); this[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(ev, fn) { this.listeners[ev] = fn; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html || ''; }
  click() { this.listeners.click?.({ preventDefault() {} }); }
  contextmenu() { this.listeners.contextmenu?.({ preventDefault() {} }); }
}
function makeText(t) { const n = new FakeNode('#text'); n._text = String(t); return n; }

function walk(node, fn) { fn(node); for (const c of node.children) walk(c, fn); }
function findAll(root, pred) { const out = []; walk(root, (n) => { if (pred(n)) out.push(n); }); return out; }
const textOf = (n) => n.textContent;

function makeApp(game) {
  return {
    game,
    wm: {
      windows: new Map(),
      open(id, spec) {
        const body = new FakeNode('div');
        const update = spec.build(body, {});
        const win = { id, body, update, spec };
        this.windows.set(id, win);
        return win;
      },
    },
  };
}

function buildCrossroad(game, cx, cy) {
  expect(game.buildRoad(cx - 2, cy, cx + 2, cy).ok).toBe(true);
  expect(game.buildRoad(cx, cy - 2, cx, cy + 2).ok).toBe(true);
}

beforeEach(() => {
  globalThis.Node = FakeNode;
  globalThis.document = {
    activeElement: null,
    createElement: (t) => new FakeNode(t),
    createElementNS: (_ns, t) => new FakeNode(t),
    createTextNode: (t) => makeText(t),
  };
});

afterEach(() => {
  delete globalThis.Node;
  delete globalThis.document;
});

describe('Junction Inspector UI: Visual SVG Lane Connector, Keep-Clear & Hierarchy', () => {
  test('renders 220x220 SVG schematic with 4 compass arms and highlights active arms from roadMask', () => {
    const g = flatGame();
    // Build a 3-way T-junction (N, E, S arms only — no West arm)
    expect(g.buildRoad(16, 18, 16, 22).ok).toBe(true);
    expect(g.buildRoad(16, 20, 18, 20).ok).toBe(true);

    const app = makeApp(g);
    const win = openJunctionInspector(app, 16, 20);
    win.update();

    const svg = findAll(win.body, (n) => n.tagName === 'SVG')[0];
    expect(svg).toBeDefined();
    expect(svg.getAttribute('viewBox')).toBe('0 0 220 220');

    const arms = Object.fromEntries(
      findAll(svg, (n) => n.dataset?.arm).map((n) => [n.dataset.arm, n]),
    );
    expect(Object.keys(arms).sort()).toEqual(['E', 'N', 'S', 'W']);
    expect(arms.N.dataset.active).toBe('1');
    expect(arms.E.dataset.active).toBe('1');
    expect(arms.S.dataset.active).toBe('1');
    expect(arms.W.dataset.active).toBe('0');

    // Explicit info.roadMask overrides tile.road and absent roadMask falls back cleanly
    g.getJunctionInfo = (x, y) => ({ ...getJunctionInfo(g.state, x, y), roadMask: 1 | 2 | 4 | 8 });
    win.update();
    expect(arms.W.dataset.active).toBe('1');

    expect(buildMovementPath('N', 'left')).toContain('Q 110 110');
    expect(buildMovementPath('N', 'straight')).toContain('L ');
    expect(buildMovementPath('N', 'right')).toContain('Q ');
  });

  test('selects incoming approaches and toggles Left/Straight/Right via SVG paths, buttons, right-click, and Reset Approach', () => {
    const g = flatGame();
    buildCrossroad(g, 16, 20);
    const app = makeApp(g);
    const win = openJunctionInspector(app, 16, 20);
    win.update();

    const svg = findAll(win.body, (n) => n.tagName === 'SVG')[0];
    const pathOf = (k) => findAll(svg, (n) => n.dataset?.turnPath === k)[0];
    const moveBtn = (k) => findAll(win.body, (n) => n.tagName === 'BUTTON' && n.dataset?.turn === k)[0];
    const approachBtn = (d) => findAll(win.body, (n) => n.tagName === 'BUTTON' && n.dataset?.approach === d)[0];
    const resetBtn = findAll(win.body, (n) => n.tagName === 'BUTTON' && n.dataset?.action === 'reset-approach')[0];

    // Switch to East approach
    approachBtn('E').click();
    expect(approachBtn('E').classList.contains('active')).toBe(true);

    // Click SVG Left path to block Left on East approach
    pathOf('left').click();
    expect(g.tile(16, 20).turnRules).toEqual({ E: TURN_STRAIGHT | TURN_RIGHT });
    expect(pathOf('left').dataset.allowed).toBe('0');
    expect(pathOf('left').getAttribute('stroke-dasharray')).toBe('5 4');
    expect(pathOf('straight').dataset.allowed).toBe('1');
    expect(pathOf('straight').getAttribute('stroke-dasharray')).toBe('none');

    // Backward-compatible No Left (E) button reflects the restriction
    const noLeftE = findAll(win.body, (n) => n.tagName === 'BUTTON' && n._text === 'No Left (E)')[0];
    expect(noLeftE).toBeDefined();
    expect(noLeftE.classList.contains('active')).toBe(true);

    // Click Straight button to block Straight as well
    moveBtn('straight').click();
    expect(g.tile(16, 20).turnRules).toEqual({ E: TURN_RIGHT });
    expect(moveBtn('straight').dataset.allowed).toBe('0');
    expect(pathOf('straight').dataset.allowed).toBe('0');

    // Right-click on a movement path restores TURN_ALL for East approach
    pathOf('left').contextmenu();
    expect(g.tile(16, 20).turnRules).toBeUndefined();
    expect(pathOf('left').dataset.allowed).toBe('1');
    expect(pathOf('straight').dataset.allowed).toBe('1');
    expect(noLeftE.classList.contains('active')).toBe(false);

    // Block Right on South approach via SVG approach node, then restore via Reset Approach button
    const southNode = findAll(svg, (n) => n.dataset?.approachNode === 'S')[0];
    southNode.click();
    moveBtn('right').click();
    expect(g.tile(16, 20).turnRules).toEqual({ S: TURN_LEFT | TURN_STRAIGHT });
    expect(pathOf('right').dataset.allowed).toBe('0');

    resetBtn.click();
    expect(g.tile(16, 20).turnRules).toBeUndefined();
    expect(pathOf('right').dataset.allowed).toBe('1');
  });

  test('Keep Clear Box toggle uses game.setKeepClear when available and safely falls back to tile.keepClear', () => {
    const g = flatGame();
    buildCrossroad(g, 16, 20);
    const app = makeApp(g);
    const win = openJunctionInspector(app, 16, 20);
    win.update();

    const keepBtn = findAll(win.body, (n) => n.tagName === 'BUTTON' && n.dataset?.action === 'keep-clear')[0];
    const overlay = findAll(win.body, (n) => n.dataset?.role === 'keep-clear-overlay')[0];
    expect(keepBtn).toBeDefined();
    expect(keepBtn.dataset.keepClear).toBe('0');
    expect(overlay.style.display).toBe('none');

    // Fallback path when game.setKeepClear is not defined
    keepBtn.click();
    expect(g.tile(16, 20).keepClear).toBe(1);
    expect(keepBtn.dataset.keepClear).toBe('1');
    expect(keepBtn.classList.contains('active')).toBe(true);
    expect(keepBtn.style.background).toBe('#f59e0b');
    expect(textOf(keepBtn)).toContain('Keep Clear Box: ON');
    expect(overlay.style.display).toBe('');

    keepBtn.click();
    expect(g.tile(16, 20).keepClear).toBeUndefined();
    expect(keepBtn.dataset.keepClear).toBe('0');
    expect(overlay.style.display).toBe('none');

    // Explicit game.setKeepClear path
    const calls = [];
    g.setKeepClear = (x, y, val) => {
      calls.push({ x, y, val });
      if (val) g.tile(x, y).keepClear = 1; else delete g.tile(x, y).keepClear;
      return { ok: true, keepClear: val };
    };
    keepBtn.click();
    expect(calls).toEqual([{ x: 16, y: 20, val: true }]);
    expect(keepBtn.dataset.keepClear).toBe('1');
  });

  test('displays Hierarchy Priority readout for ns_priority / ew_priority when control mode is none', () => {
    const g = flatGame();
    buildCrossroad(g, 16, 20);
    g.getJunctionInfo = (x, y) => ({
      ...getJunctionInfo(g.state, x, y),
      controlMode: 'none',
      hierarchyPriority: 'ns_priority',
    });

    const app = makeApp(g);
    const win = openJunctionInspector(app, 16, 20);
    win.update();

    expect(formatHierarchyPriority({ controlMode: 'none', hierarchyPriority: 'ns_priority' })).toBe('Auto: N-S Priority');
    expect(formatHierarchyPriority({ controlMode: 'none', hierarchyPriority: 'ew_priority' })).toBe('Auto: E-W Priority');
    expect(formatHierarchyPriority({ controlMode: 'lights', hierarchyPriority: 'ew_priority' })).toBe('E-W Priority');
    expect(formatHierarchyPriority({ controlMode: 'none' })).toBe('—');

    expect(textOf(win.body)).toContain('Auto: N-S Priority');

    g.getJunctionInfo = (x, y) => ({
      ...getJunctionInfo(g.state, x, y),
      controlMode: 'none',
      hierarchyPriority: 'ew_priority',
    });
    win.update();
    expect(textOf(win.body)).toContain('Auto: E-W Priority');
  });
});

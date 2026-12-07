import { describe, test, expect } from 'bun:test';
import { openRailBuilder } from '../js/ui/windows/railBuilder.js';
import { createRailTool } from '../js/ui/tools/rail.js';
import { flatGame as makeFlatGame } from './helpers.js';

class FakeNode {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.className = '';
    this.listeners = {};
    this._text = '';
    this._html = '';
    this.title = '';
    this.disabled = false;
    this.checked = false;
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
  setAttribute(k, v) { this[k] = String(v); }
  addEventListener(ev, fn) { this.listeners[ev] = fn; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html || ''; }
  click() { if (!this.disabled) this.listeners.click?.(); }
  change(val) {
    if (val !== undefined) this.checked = !!val;
    this.listeners.change?.();
  }
}

function makeText(t) { const n = new FakeNode('#text'); n._text = String(t); return n; }
function walk(node, fn) { fn(node); for (const c of node.children) walk(c, fn); }
function findAll(root, pred) { const out = []; walk(root, (n) => { if (pred(n)) out.push(n); }); return out; }

globalThis.Node = FakeNode;
globalThis.document = {
  createElement: (t) => new FakeNode(t),
  createTextNode: (t) => makeText(t),
};

function flatGame(year = 2025) {
  const g = makeFlatGame(40, 40);
  g.state.date.year = year;
  g.state.company.money = 1e7;
  for (const t of g.state.map.tiles) {
    t.terrain = 'grass';
    t.height = 1;
    t.road = 0; t.rail = 0; t.tram = 0;
    delete t.building; delete t.rshape; delete t.trees;
    delete t.bridgeDeck; delete t.playerBridge; delete t.bridgeRamp; delete t.overBridge; delete t.overBits;
    delete t.signal;
  }
  return g;
}

function makeApp(game) {
  const app = {
    game,
    renderer: { overlay: {} },
    ui: { updateHint() {}, refreshToolbar() {} },
    toasts: [],
    toast(msg) { this.toasts.push(msg); },
    exec(res) { return !!(res && res.ok); },
    tool: null,
    tools: {},
    setTool: null,
    wm: {
      windows: new Map(),
      open(id, spec) {
        const body = new FakeNode('div.win-body');
        const update = spec.build(body, {});
        const win = { id, body, update, spec };
        this.windows.set(id, win);
        return win;
      },
    },
  };
  const rail = createRailTool(app);
  app.tools.rail = rail;
  app.setTool = (t) => {
    const id = typeof t === 'string' ? t : t?.id;
    app.tool = id ? (app.tools[id] || null) : null;
  };
  app.setTool('rail');
  return app;
}

describe('Rail Builder Track Layout UI', () => {
  test('openRailBuilder renders Single Track / Twin Parallel (2-Way Signals) toggle and updates app.railOpts.twinTrack', () => {
    const app = makeApp(flatGame());
    const win = openRailBuilder(app);
    win.update();

    const singleBtn = findAll(win.body, (n) => n.dataset?.twinTrack === 'single')[0];
    const twinBtn = findAll(win.body, (n) => n.dataset?.twinTrack === 'twin')[0];
    const autoSigCb = findAll(win.body, (n) => n.dataset?.autoSignals === '1')[0];
    const leftBtn = findAll(win.body, (n) => n.dataset?.twinSide === '1')[0];
    const rightBtn = findAll(win.body, (n) => n.dataset?.twinSide === '-1')[0];
    const twinBox = findAll(win.body, (n) => n.classList.contains('rb-twin'))[0];

    expect(singleBtn).toBeDefined();
    expect(twinBtn).toBeDefined();
    expect(singleBtn.textContent).toBe('Single Track');
    expect(twinBtn.textContent).toBe('Twin Parallel (2-Way Signals)');
    expect(singleBtn.classList.contains('active')).toBe(true);
    expect(twinBtn.classList.contains('active')).toBe(false);
    expect(twinBox.classList.contains('rb-hidden')).toBe(false);

    // Toggle Twin Parallel on
    twinBtn.click();
    expect(app.railOpts.twinTrack).toBe(true);
    expect(twinBtn.classList.contains('active')).toBe(true);
    expect(singleBtn.classList.contains('active')).toBe(false);
    expect(autoSigCb.checked).toBe(true);
    expect(leftBtn.classList.contains('active')).toBe(true);

    // Toggle Offset Side to Right (-1) and Auto-signals off
    rightBtn.click();
    expect(app.railOpts.twinSide).toBe(-1);
    expect(rightBtn.classList.contains('active')).toBe(true);
    expect(leftBtn.classList.contains('active')).toBe(false);

    autoSigCb.change(false);
    expect(app.railOpts.autoSignals).toBe(false);

    // Switching to Curve hides Track Layout section
    findAll(win.body, (n) => n.dataset?.shape === 'curve')[0].click();
    win.update();
    expect(twinBox.classList.contains('rb-hidden')).toBe(true);

    // Switching back to L restores Track Layout section
    findAll(win.body, (n) => n.dataset?.shape === 'L')[0].click();
    win.update();
    expect(twinBox.classList.contains('rb-hidden')).toBe(false);

    // Toggle back to Single Track
    singleBtn.click();
    expect(app.railOpts.twinTrack).toBe(false);
    expect(singleBtn.classList.contains('active')).toBe(true);
  });
});

describe('lineDrag Twin Parallel Rail', () => {
  test('previews merged plan items for both parallel tracks (dryRun: true) and commits 2 parallel rail lines with opposite one-way signals on up()', () => {
    const g = flatGame();
    const app = makeApp(g);
    app.railOpts = { twinTrack: true, twinSide: 1, autoSignals: true };

    // Drag horizontally from (5, 12) to (16, 12) -> 12 tiles
    app.tool.down({ x: 5, y: 12 });
    app.tool.move({ x: 16, y: 12 });
    const preview = app.renderer.overlay.preview;
    expect(preview).toBeDefined();
    expect(preview.ok).toBe(true);
    expect(Array.isArray(preview.plan)).toBe(true);
    // 12 tiles on track A + 12 tiles on track B = 24 plan items
    expect(preview.plan.length).toBe(24);
    for (const item of preview.plan) {
      expect(item.layer).toBe('rail');
      expect(item.op).toBe('build');
    }
    // Dry run must not mutate map tiles
    expect(g.tile(5, 12).rail).toBe(0);
    expect(g.tile(5, 13).rail).toBe(0);

    // Commit drag
    app.tool.up({ x: 16, y: 12 });

    // Both parallel lines (y=12 and y=13) should now have rail
    for (let x = 5; x <= 16; x++) {
      expect(g.tile(x, 12).rail).toBeGreaterThan(0);
      expect(g.tile(x, 13).rail).toBeGreaterThan(0);
    }

    // Opposite one-way signals: Track A goes East (dir=2), Track B goes West (dir=8)
    const sigsA = [];
    const sigsB = [];
    for (let x = 5; x <= 16; x++) {
      if (g.tile(x, 12).signal) sigsA.push(g.tile(x, 12).signal);
      if (g.tile(x, 13).signal) sigsB.push(g.tile(x, 13).signal);
    }
    expect(sigsA.length).toBeGreaterThan(0);
    expect(sigsB.length).toBeGreaterThan(0);
    for (const s of sigsA) expect(s).toEqual({ type: 'oneway', dir: 2 });
    for (const s of sigsB) expect(s).toEqual({ type: 'oneway', dir: 8 });
  });
});

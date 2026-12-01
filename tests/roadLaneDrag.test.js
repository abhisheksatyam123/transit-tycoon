/**
 * Lane drag (task 2026-12-01-road-lane-drag): +1 / -1 lane along a road (laneControl.adjustRoadLanes,
 * game.adjustRoadLanes), the drag tools (ui/tools/trafficInfra.js) and the Road Builder Lanes mode.
 */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { flatGame } from './helpers.js';
import { adjustRoadLanes, getRoadLaneCount, MAX_LANES } from '../js/simulation/laneControl.js';
import { visualLanes } from '../js/config/roadTypes.js';
import { createAddLaneTool, createRemoveLaneTool, laneSummary } from '../js/ui/tools/trafficInfra.js';
import { openRoadBuilder } from '../js/ui/windows/roadBuilder.js';
import { createRoadTool } from '../js/ui/tools/road.js';

const row = (g, y, x0, x1) => { const out = []; for (let x = x0; x <= x1; x++) out.push(g.tile(x, y)); return out; };

describe('adjustRoadLanes (sim)', () => {
  test('a drag widens every road tile on the line by one lane, charges once per tile, one undo entry', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 16, 20).ok).toBe(true);
    const cash = g.state.company.money;
    const undoBefore = (g.state.undoStack || []).length;
    const res = g.adjustRoadLanes(10, 20, 16, 20, 1);
    expect(res.ok).toBe(true);
    expect(res.changed).toBe(7);
    for (const t of row(g, 20, 10, 16)) expect(visualLanes(t)).toBe(3);
    expect(g.state.company.money).toBe(cash - res.cost);
    expect((g.state.undoStack || []).length).toBe(undoBefore + 1);
    // a single undo restores every tile and the cash
    expect(g.undoLastBuild().ok).toBe(true);
    for (const t of row(g, 20, 10, 16)) expect(visualLanes(t)).toBe(2);
    expect(g.state.company.money).toBe(cash);
  });

  test('dry run with plan: exact upgrade plan with the new lane count, same cost, no state change', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20).ok).toBe(true);
    const cash = g.state.company.money;
    const dry = g.adjustRoadLanes(10, 20, 14, 20, 1, { dryRun: true, plan: true });
    expect(dry.ok).toBe(true);
    expect(dry.plan.length).toBe(5);
    for (const p of dry.plan) expect(p).toMatchObject({ op: 'upgrade', layer: 'road', lanes: 3 });
    expect(g.state.company.money).toBe(cash);
    for (const t of row(g, 20, 10, 14)) expect(visualLanes(t)).toBe(2);
    const real = g.adjustRoadLanes(10, 20, 14, 20, 1);
    expect(real.cost).toBe(dry.cost);
  });

  test('non-road tiles on the line and tiles at the limit are skipped; all at the limit fails', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 12, 20).ok).toBe(true); // 3 road tiles, then grass to x=15
    const res = g.adjustRoadLanes(10, 20, 15, 20, 1);
    expect(res.ok).toBe(true);
    expect(res.changed).toBe(3);
    for (let i = 0; i < 3; i++) g.adjustRoadLanes(10, 20, 12, 20, 1); // 3 -> 6
    for (const t of row(g, 20, 10, 12)) expect(getRoadLaneCount(t)).toBe(MAX_LANES);
    const full = g.adjustRoadLanes(10, 20, 12, 20, 1);
    expect(full.ok).toBe(false);
    expect(full.error).toBe('Maximum road lanes reached');
    // mixed: narrow one tile, then a drag over all three changes only that one
    expect(g.removeRoadLane(11, 20).ok).toBe(true);
    const mixed = g.adjustRoadLanes(10, 20, 12, 20, 1, { dryRun: true });
    expect(mixed).toMatchObject({ ok: true, changed: 1, skipped: 2 });
    expect(g.adjustRoadLanes(20, 30, 25, 30, 1).error).toBe('No road on tile');
  });

  test('lane edits start from the drawn lane count (Moscow avenue classes), removing never adds highway speed', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 11, 20).ok).toBe(true);
    const a = g.tile(10, 20), b = g.tile(11, 20);
    for (const t of [a, b]) { delete t.roadLanes; delete t.roadType; delete t.highway; delete t.roadHighway; }
    a.avenue = 1; // drawn 6 lanes
    b.avenue = 3; // drawn 4 lanes
    expect(visualLanes(a)).toBe(6);
    const add = adjustRoadLanes(g.state, g.state.company, [{ x: 10, y: 20 }, { x: 11, y: 20 }], 1);
    expect(add).toMatchObject({ ok: true, changed: 1, skipped: 1 });
    expect(visualLanes(a)).toBe(6); // already max: not narrowed to 3
    expect(visualLanes(b)).toBe(5);
    const rm = adjustRoadLanes(g.state, g.state.company, [{ x: 10, y: 20 }], -1);
    expect(rm.ok).toBe(true);
    expect(visualLanes(a)).toBe(5);
    expect(a.highway).toBeUndefined();
    expect(a.roadHighway).toBeUndefined();
  });

  test('not enough money: nothing changes', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20).ok).toBe(true);
    g.state.company.money = 0;
    const res = g.adjustRoadLanes(10, 20, 14, 20, 1);
    expect(res.ok).toBe(false);
    for (const t of row(g, 20, 10, 14)) expect(visualLanes(t)).toBe(2);
  });

  test('single-tile dry runs report the real cost (no fixed placeholder)', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 12, 20).ok).toBe(true);
    const dry = g.addRoadLane(11, 20, { dryRun: true });
    const real = g.addRoadLane(11, 20);
    expect(dry.ok).toBe(true);
    expect(dry.cost).toBe(real.cost);
    expect(g.addRoadLane(30, 30, { dryRun: true }).ok).toBe(false);
  });
});

describe('lane drag tools', () => {
  const fakeApp = (g) => {
    const execs = [];
    return { execs, app: { game: g, renderer: { overlay: {} }, ui: { updateHint() {} }, toast() {}, exec(res, o) { execs.push({ res, o }); } } };
  };

  test('drag shows the exact plan ghost with a lane label, release widens the whole line', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 15, 20).ok).toBe(true);
    const { app, execs } = fakeApp(g);
    const tool = createAddLaneTool(app);
    tool.down({ x: 10, y: 20 });
    tool.move({ x: 15, y: 20 });
    const pv = app.renderer.overlay.preview;
    expect(pv.ok).toBe(true);
    expect(pv.plan.length).toBe(6);
    expect(pv.label).toContain('+1 lane: 6 road → 3 lanes');
    tool.up({ x: 15, y: 20 });
    expect(execs.at(-1).res.ok).toBe(true);
    for (const t of row(g, 20, 10, 15)) expect(visualLanes(t)).toBe(3);
  });

  test('hover (no drag) previews one tile; remove tool narrows and refuses at one lane', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 12, 20).ok).toBe(true);
    const { app } = fakeApp(g);
    const tool = createRemoveLaneTool(app);
    tool.move({ x: 11, y: 20 });
    expect(app.renderer.overlay.preview.label).toContain('−1 lane: 1 road → 1 lane');
    tool.down({ x: 11, y: 20 });
    tool.up({ x: 11, y: 20 });
    expect(visualLanes(g.tile(11, 20))).toBe(1);
    tool.move({ x: 12, y: 20 });
    tool.move({ x: 11, y: 20 });
    expect(app.renderer.overlay.preview.ok).toBe(false);
    expect(app.renderer.overlay.preview.label).toBe('Minimum road lanes reached');
  });

  test('laneSummary wording', () => {
    expect(laneSummary(1, { changed: 4, skipped: 2 }, [{ lanes: 5 }, { lanes: 5 }])).toBe('+1 lane: 4 road → 5 lanes (2 at max 6)');
    expect(laneSummary(-1, { changed: 2 }, [{ lanes: 3 }, { lanes: 1 }])).toBe('−1 lane: 2 road');
  });
});

/* ---- Road Builder Lanes mode (same tiny fake DOM as roadBuilderUi.test.js) ---- */
class FakeNode {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this.dataset = {}; this.style = {};
    this.className = ''; this.listeners = {}; this._text = ''; this.title = '';
    const self = this;
    this.classList = {
      contains: (c) => self.className.split(/\s+/).includes(c),
      add: (c) => { if (!self.classList.contains(c)) self.className = (self.className + ' ' + c).trim(); },
      remove: (c) => { self.className = self.className.split(/\s+/).filter((x) => x !== c).join(' '); },
      toggle: (c, on) => { const v = on === undefined ? !self.classList.contains(c) : !!on; if (v) self.classList.add(c); else self.classList.remove(c); },
    };
  }
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); this.children.push(c); c.parentNode = this; return c; }
  insertBefore(c) { return this.appendChild(c); }
  append(...items) { for (const it of items) this.appendChild(it instanceof FakeNode ? it : makeText(it)); }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }
  setAttribute(k, v) { this[k] = String(v); }
  addEventListener(ev, fn) { this.listeners[ev] = fn; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html || ''; }
  click() { this.listeners.click?.(); }
}
function makeText(t) { const n = new FakeNode('#text'); n._text = String(t); return n; }
function findAll(node, pred, out = []) { if (pred(node)) out.push(node); for (const c of node.children) findAll(c, pred, out); return out; }

describe('Road Builder Lanes mode', () => {
  beforeEach(() => {
    globalThis.Node = FakeNode;
    globalThis.document = { createElement: (t) => new FakeNode(t), createTextNode: (t) => makeText(t) };
  });
  afterEach(() => { delete globalThis.Node; delete globalThis.document; });

  test('Lanes switches to the add-lane tool, shows the +1 / -1 chips, and the chips switch tools', () => {
    const g = flatGame();
    const app = { game: g, renderer: { overlay: {} }, ui: { updateHint() {}, refreshToolbar() {} }, toast() {}, tool: null,
      wm: { windows: new Map(), open(id, spec) { const body = new FakeNode('div'); const update = spec.build(body, {}); const w = { id, body, update }; this.windows.set(id, w); return w; } } };
    const tools = { road: null, addLane: createAddLaneTool(app), removeLane: createRemoveLaneTool(app) };
    tools.road = createRoadTool(app);
    app.road = tools.road;
    app.setTool = (id) => { app.tool = tools[id] || { id, getOptions: () => ({}), setOption() {} }; };
    const win = openRoadBuilder(app);
    const lanesSeg = findAll(win.body, (n) => n.dataset?.mode === 'lanes')[0];
    const box = findAll(win.body, (n) => n.classList.contains('rb-lanes'))[0];
    win.update();
    expect(box.classList.contains('rb-hidden')).toBe(true);
    lanesSeg.click();
    expect(app.tool.id).toBe('addLane');
    win.update();
    expect(lanesSeg.classList.contains('active')).toBe(true);
    expect(box.classList.contains('rb-hidden')).toBe(false);
    const chips = findAll(win.body, (n) => n.dataset?.lane);
    expect(chips.map((c) => c.dataset.lane)).toEqual(['addLane', 'removeLane']);
    expect(chips[0].classList.contains('active')).toBe(true);
    chips[1].click();
    expect(app.tool.id).toBe('removeLane');
    win.update();
    expect(chips[1].classList.contains('active')).toBe(true);
    expect(lanesSeg.classList.contains('active')).toBe(true);
    // clicking Lanes again keeps the chosen lane tool
    lanesSeg.click();
    expect(app.tool.id).toBe('removeLane');
  });
});

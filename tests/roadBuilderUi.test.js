/**
 * Road Builder panel (js/ui/windows/roadBuilder.js, architecture 2.5 P1) and the road line tool options it drives
 * (ui/tools/lineDrag.js: roadType, upgrade, level). Runs the window build under a small fake DOM (no jsdom here).
 */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { openRoadBuilder, ROAD_COMPONENT_GROUPS, roadIconSvg, laneLabel } from '../js/ui/windows/roadBuilder.js';
import { ROAD_TYPES } from '../js/config/roadTypes.js';
import { createRoadTool } from '../js/ui/tools/road.js';
import { createTools } from '../js/ui/tools/index.js';
import { flatGame } from './helpers.js';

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
  setAttribute(k, v) { this[k] = String(v); }
  addEventListener(ev, fn) { this.listeners[ev] = fn; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html || ''; }
  click() { this.listeners.click?.(); }
}
function makeText(t) { const n = new FakeNode('#text'); n._text = String(t); return n; }

/** Depth-first search over the fake tree. */
function walk(node, fn) { fn(node); for (const c of node.children) walk(c, fn); }
function findAll(root, pred) { const out = []; walk(root, (n) => { if (pred(n)) out.push(n); }); return out; }
const textOf = (n) => n.textContent;

beforeEach(() => {
  globalThis.Node = FakeNode;
  globalThis.document = {
    createElement: (t) => new FakeNode(t),
    createTextNode: (t) => makeText(t),
  };
});
afterEach(() => { delete globalThis.Node; delete globalThis.document; });

/** Stub road tool: real lineDrag road tool over a flat game, so getOptions/setOption behave as in the game. */
function makeApp(game) {
  const app = {
    game,
    renderer: { overlay: {} },
    ui: { updateHint() {}, refreshToolbar() {} },
    toasts: [],
    toast(msg) { this.toasts.push(msg); },
    tool: null,
    setTool: null,
    wm: { windows: new Map(), open(id, spec) { const body = new FakeNode('div.win-body'); const upd = spec.build(body, {}); const win = { id, body, update: upd, spec }; this.windows.set(id, win); return win; } },
    opened: [],
  };
  app.setTool = (t) => {
    const id = typeof t === 'string' ? t : t?.id;
    app.tool = id === 'road' ? road : id === 'demolish' ? demolish : id ? { id, getOptions: () => ({}), setOption() {}, cancel() {} } : null;
    if (app.tool?.id === 'road' && !app.wm.windows.has('roadBuilder')) app.wm.open('roadBuilder', {});
  };
  const road = createRoadTool(app);
  const demolish = { id: 'demolish', getOptions: () => ({}), setOption() {}, cancel() {} };
  app.road = road;
  return app;
}

describe('Road Builder window', () => {
  test('renders one card per ROAD_TYPES entry with lanes, speed and cost', () => {
    const app = makeApp(flatGame());
    const win = openRoadBuilder(app);
    const cards = findAll(win.body, (n) => n.classList.contains('build-card'));
    expect(cards.length).toBe(ROAD_TYPES.length);
    expect(cards.length).toBe(5);
    const avenue = cards.find((c) => c.dataset.roadType === 'avenue');
    expect(textOf(avenue)).toContain('4-Lane Highway');
    expect(textOf(avenue)).toContain('4 lanes');
    expect(textOf(avenue)).toContain('80 km/h');
    expect(textOf(avenue)).toContain('/tile');
    const oneway = cards.find((c) => c.dataset.roadType === 'oneway');
    expect(textOf(oneway)).toContain('2 lanes one-way');
    // cross-section icon is an inline SVG whose width grows with the lane count
    const svgW = (id) => Number(/width="(\d+)"/.exec(roadIconSvg(ROAD_TYPES.find((t) => t.id === id)))[1]);
    expect(svgW('boulevard')).toBeGreaterThan(svgW('street'));
    expect(laneLabel(ROAD_TYPES.find((t) => t.id === 'street'))).toBe('2 lanes');
  });

  test('clicking a type card selects that roadType on the road tool and opens the window', () => {
    const app = makeApp(flatGame());
    const win = openRoadBuilder(app);
    const card = findAll(win.body, (n) => n.dataset.roadType === 'boulevard')[0];
    card.click();
    expect(app.tool?.id).toBe('road');
    expect(app.tool.getOptions().roadType).toBe('boulevard');
    win.update();
    expect(card.classList.contains('active')).toBe(true);
    const street = findAll(win.body, (n) => n.dataset.roadType === 'street')[0];
    expect(street.classList.contains('active')).toBe(false);
  });

  test('shape, level and upgrade buttons set the road tool options', () => {
    const app = makeApp(flatGame());
    const win = openRoadBuilder(app);
    const byText = (t) => findAll(win.body, (n) => n.tagName === 'BUTTON' && n._text === t)[0];
    byText('Pieces').click();
    expect(app.tool.getOptions().shape).toBe('curve');
    byText('Smooth Curve').click();
    expect(app.tool.getOptions().shape).toBe('arc');
    byText('Tunnel').click();
    expect(app.tool.getOptions().level).toBe('tunnel');
    expect(app.tool.getOptions().railMode).toBe('tunnel');
    byText('Upgrade').click();
    expect(app.tool.getOptions().upgrade).toBe(true);
    win.update();
    expect(byText('Upgrade').classList.contains('active')).toBe(true);
    expect(byText('Build').classList.contains('active')).toBe(false);
    byText('Build').click();
    expect(app.tool.getOptions().upgrade).toBe(false);
  });

  test('bulldoze switches to the demolish tool; component buttons switch to their tool id', () => {
    const app = makeApp(flatGame());
    const win = openRoadBuilder(app);
    const byText = (t) => findAll(win.body, (n) => n.tagName === 'BUTTON' && n._text === t)[0];
    byText('Bulldoze').click();
    expect(app.tool?.id).toBe('demolish');
    win.update();
    expect(byText('Bulldoze').classList.contains('active')).toBe(true);
    // every component tool exists in the toolbar registry and the panel lists them all
    const ids = ROAD_COMPONENT_GROUPS.flatMap((g) => g.tools.map(([id]) => id));
    expect(ids.sort()).toEqual(['busStop', 'cloverleaf', 'interchange', 'junctionInspector', 'oneWay', 'roadDepot', 'roundabout', 'roundaboutGrand', 'roundaboutMini', 'roundaboutSpiral', 'trafficLights', 'trumpet'].sort());
    const registry = createTools(app);
    for (const id of ids) expect(registry[id]).toBeDefined();
    const trafficBtn = findAll(win.body, (n) => n.dataset?.tool === 'trafficLights')[0];
    expect(trafficBtn).toBeDefined();
    trafficBtn.click();
    expect(app.tool?.id).toBe('trafficLights');
    expect(ids.length).toBe(12);
  });

  test('every component button in the panel maps to a registered tool and no tram item is shown', () => {
    const app = makeApp(flatGame());
    const win = openRoadBuilder(app);
    const btns = findAll(win.body, (n) => n.dataset?.tool);
    expect(btns.length).toBe(12);
    const registry = createTools(app);
    for (const b of btns) expect(registry[b.dataset.tool]).toBeDefined();
    expect(btns.some((b) => /tram/i.test(b.dataset.tool))).toBe(false);
  });
});

describe('road line tool options (lineDrag)', () => {
  test('getOptions exposes roadType, upgrade and level; setOption sets them', () => {
    const app = makeApp(flatGame());
    const road = createRoadTool(app);
    expect(road.getOptions()).toMatchObject({ layer: 'road', roadType: 'street', upgrade: false, level: 'normal' });
    road.setOption('roadType', 'avenue');
    road.setOption('upgrade', true);
    road.setOption('level', 'bridge');
    expect(road.getOptions()).toMatchObject({ roadType: 'avenue', upgrade: true, level: 'bridge', railMode: 'bridge' });
    road.setOption('roadType', 'nope');
    expect(road.getOptions().roadType).toBe('avenue');
  });

  test('the G key toggles upgrade mode and Tab / Shift+Tab cycle road types (digits stay global hotkeys)', () => {
    const app = makeApp(flatGame());
    const road = createRoadTool(app);
    expect(road.key({ key: 'g', shiftKey: false })).toBe(true);
    expect(road.getOptions().upgrade).toBe(true);
    expect(road.key({ key: 'G', shiftKey: false })).toBe(true);
    expect(road.getOptions().upgrade).toBe(false);
    expect(road.key({ key: 'Tab', shiftKey: false })).toBe(true);
    expect(road.getOptions().roadType).toBe('avenue');
    expect(road.key({ key: 'Tab', shiftKey: true })).toBe(true);
    expect(road.getOptions().roadType).toBe('street');
    expect(road.key({ key: 'Tab', shiftKey: true })).toBe(true);
    expect(road.getOptions().roadType).toBe('avenue');
    // digits are not consumed by the road tool: 1..5 keep switching tools (ui/hotkeys.js tool:rail etc.)
    expect(road.key({ key: '3', shiftKey: false })).toBe(false);
  });

  test('road builds receive roadType and upgrade in the command opts; rail builds do not', () => {
    const g = flatGame();
    const seen = [];
    const app = makeApp(g);
    app.exec = (res) => res;
    const origBuild = g.buildRoad;
    g.buildRoad = (x0, y0, x1, y1, opts) => { seen.push(opts); return { ok: true, cost: 0 }; };
    try {
      const road = createRoadTool(app);
      road.setOption('roadType', 'boulevard');
      road.setOption('upgrade', true);
      road.down({ x: 10, y: 10 });
      road.up({ x: 14, y: 10 });
      const real = seen.filter((o) => !o.dryRun); // the preview also runs a dry run first
      expect(real.length).toBe(1);
      expect(real[0]).toMatchObject({ roadType: 'boulevard', upgrade: true, lanes: 6, highway: false });
    } finally {
      g.buildRoad = origBuild;
    }
  });

  test('rail builds carry no road fields', async () => {
    const { createRailTool } = await import('../js/ui/tools/rail.js');
    const g = flatGame();
    const seen = [];
    const app = makeApp(g);
    app.exec = (res) => res;
    const origBuild = g.buildRail;
    g.buildRail = (x0, y0, x1, y1, opts) => { seen.push(opts); return { ok: true, cost: 0 }; };
    try {
      const rail = createRailTool(app);
      rail.down({ x: 10, y: 10 });
      rail.up({ x: 14, y: 10 });
      const real = seen.filter((o) => !o.dryRun);
      expect(real.length).toBe(1);
      expect(real[0].roadType).toBeUndefined();
      expect(real[0].upgrade).toBeUndefined();
    } finally {
      g.buildRail = origBuild;
    }
  });

  test('the drag preview carries roadType and the ordered path for the road ghost; cache key includes upgrade', () => {
    const g = flatGame();
    const calls = [];
    g.buildRoad = (x0, y0, x1, y1, opts) => { calls.push(opts); return { ok: true, cost: 10 }; };
    const app = makeApp(g);
    const road = createRoadTool(app);
    road.setOption('roadType', 'avenue');
    road.down({ x: 5, y: 5 });
    road.move({ x: 8, y: 5 });
    expect(app.renderer.overlay.preview.roadType).toBe('avenue');
    expect(app.renderer.overlay.preview.path.length).toBe(app.renderer.overlay.preview.tiles.length);
    expect(app.renderer.overlay.preview.path[0]).toMatchObject({ x: 5, y: 5 });
    const before = calls.length;
    road.setOption('upgrade', true); // same drag, new mode: preview is rebuilt (dry run) with upgrade
    expect(calls.length).toBeGreaterThan(before);
    expect(calls.at(-1)).toMatchObject({ dryRun: true, upgrade: true });
    expect(app.renderer.overlay.preview.upgrade).toBe(true);
  });

  test('the key hint shows the upgrade mode and the type', () => {
    const app = makeApp(flatGame());
    const road = createRoadTool(app);
    expect(road.hint.keys).toContain('G mode: Build');
    road.setOption('upgrade', true);
    expect(road.hint.keys).toContain('Upgrade: drag over road');
    expect(road.hint.keys).toContain('Tab/H type: 2-Lane Road');
  });
});

// ---- UX redesign (2026-12-01 road-builder-ux T1): direction, axis, bridge cards, trumpet stem, live info ----
import { bridgeTypesAvailable } from '../js/config/bridges.js';
import { createTrumpetTool } from '../js/ui/tools/trafficInfra.js';
import { bridgeFamily, bridgeSpanText } from '../js/ui/windows/roadBuilder.js';

describe('Road Builder redesign: direction, piece orientation, bridge cards', () => {
  const findBtn = (win, pred) => findAll(win.body, (n) => n.tagName === 'BUTTON' && pred(n))[0];

  test('bridge cards list Auto plus every bridge type available in the current year; click sets bridgeSel', () => {
    for (const year of [1900, 2010]) {
      const g = flatGame();
      g.state.date.year = year;
      const app = makeApp(g);
      const win = openRoadBuilder(app);
      app.setTool('road');
      app.tool.setOption('level', 'bridge');
      win.update();
      const cards = findAll(win.body, (n) => n.classList.contains('rb-bcard'));
      const expected = bridgeTypesAvailable(year).length + 1;
      expect(cards.length).toBe(expected);
      expect(cards[0].dataset.bridgeIndex).toBe(0);
      expect(textOf(cards[0])).toContain('Auto');
      const choices = app.tool.getOptions().bridgeChoices;
      expect(choices.length).toBe(expected);
      expect(choices[1].speed).toBe(bridgeTypesAvailable(year)[0].speed);
      // a span limit prints "any" for an unlimited maximum
      expect(bridgeSpanText({ minLen: 2, maxLen: Infinity })).toBe('2–any tiles');
      const pickIdx = 2;
      findAll(win.body, (n) => n.dataset?.bridgeIndex === pickIdx)[0].click();
      expect(app.tool.getOptions().bridgeSel).toBe(pickIdx);
      win.update();
      expect(findAll(win.body, (n) => n.dataset?.bridgeIndex === pickIdx)[0].classList.contains('active')).toBe(true);
    }
  });

  test('the bridge box shows only while the Bridge level is chosen', () => {
    const app = makeApp(flatGame());
    const win = openRoadBuilder(app);
    app.setTool('road');
    const box = findAll(win.body, (n) => n.classList.contains('rb-bridge'))[0];
    win.update();
    expect(box.classList.contains('rb-hidden')).toBe(true);
    findBtn(win, (n) => n._text === 'Bridge').click();
    win.update();
    expect(box.classList.contains('rb-hidden')).toBe(false);
    expect(textOf(box)).toContain('Drag straight between two equal-height hills or across water.');
    findBtn(win, (n) => n._text === 'Ground').click();
    win.update();
    expect(box.classList.contains('rb-hidden')).toBe(true);
  });

  test('bridge family is derived from the id prefix', () => {
    expect(bridgeFamily('wooden')).toBe('wooden');
    expect(bridgeFamily('suspension_steel_2')).toBe('suspension');
    expect(bridgeFamily('cantilever_steel_3')).toBe('cantilever');
    expect(bridgeFamily('tubular_silicon')).toBe('tubular');
    expect(bridgeFamily('auto')).toBe('auto');
  });

  test('one-way direction: the Reverse button and V flip set dir; it shows only for the one-way type', () => {
    const app = makeApp(flatGame());
    const win = openRoadBuilder(app);
    app.setTool('road');
    const box = findAll(win.body, (n) => n.classList.contains('rb-sub') && textOf(n).includes('One-way travel'))[0];
    win.update();
    expect(box.classList.contains('rb-hidden')).toBe(true);
    app.tool.setOption('roadType', 'oneway');
    win.update();
    expect(box.classList.contains('rb-hidden')).toBe(false);
    findAll(win.body, (n) => n.dataset?.dir === 'reverse')[0].click();
    expect(app.tool.getOptions().dir).toBe('reverse');
    win.update();
    expect(findAll(win.body, (n) => n.dataset?.dir === 'reverse')[0].classList.contains('active')).toBe(true);
    expect(findAll(win.body, (n) => n.dataset?.dir === 'forward')[0].classList.contains('active')).toBe(false);
    expect(app.tool.key({ key: 'v', shiftKey: false })).toBe(true);
    expect(app.tool.getOptions().dir).toBe('forward');
    expect(app.tool.key({ key: 'V', shiftKey: false })).toBe(true);
    expect(app.tool.getOptions().dir).toBe('reverse');
  });

  test('piece orientation: the Auto / X / Y chips and R set axis (R cycles auto -> x -> y)', () => {
    const app = makeApp(flatGame());
    const win = openRoadBuilder(app);
    app.setTool('road');
    findAll(win.body, (n) => n.dataset?.axis === 'y')[0].click();
    expect(app.tool.getOptions().axis).toBe('y');
    win.update();
    expect(findAll(win.body, (n) => n.dataset?.axis === 'y')[0].classList.contains('active')).toBe(true);
    expect(app.tool.key({ key: 'r', shiftKey: false })).toBe(true);
    expect(app.tool.getOptions().axis).toBe('auto');
    expect(app.tool.key({ key: 'R', shiftKey: false })).toBe(true);
    expect(app.tool.getOptions().axis).toBe('x');
    expect(app.tool.key({ key: 'R', shiftKey: false })).toBe(true);
    expect(app.tool.getOptions().axis).toBe('y');
  });

  test('dir and axis reach the command opts (oneWayDir on every road build, axis on single-tile clicks)', () => {
    const g = flatGame();
    const seen = [];
    const app = makeApp(g);
    app.exec = (res) => res;
    const origBuild = g.buildRoad;
    g.buildRoad = (x0, y0, x1, y1, opts) => { seen.push({ x0, y0, x1, y1, opts }); return { ok: true, cost: 0 }; };
    try {
      const road = createRoadTool(app);
      road.setOption('roadType', 'oneway');
      road.setOption('dir', 'reverse');
      road.setOption('axis', 'y');
      road.move({ x: 10, y: 10 }); // hover dry run
      expect(seen.at(-1).opts).toMatchObject({ dryRun: true, oneWayDir: 'reverse', axis: 'y' });
      road.down({ x: 10, y: 10 });
      road.up({ x: 10, y: 10 });
      const real = seen.filter((c) => !c.opts.dryRun).at(-1);
      expect(real.opts).toMatchObject({ oneWayDir: 'reverse', axis: 'y' });
      road.down({ x: 10, y: 10 });
      road.up({ x: 14, y: 10 }); // drag: no pinned axis
      const drag = seen.filter((c) => !c.opts.dryRun).at(-1);
      expect(drag.opts.axis).toBeUndefined();
      expect(drag.opts.oneWayDir).toBe('reverse');
      road.setOption('dir', 'forward');
      road.setOption('axis', 'auto');
      road.down({ x: 20, y: 20 });
      road.up({ x: 20, y: 20 });
      const plain = seen.filter((c) => !c.opts.dryRun).at(-1);
      expect(plain.opts.oneWayDir).toBe('forward');
      expect(plain.opts.axis).toBeUndefined();
    } finally {
      g.buildRoad = origBuild;
    }
  });

  test('bridge results carry badTiles and bridgeType into the overlay preview and the label', () => {
    const g = flatGame();
    const app = makeApp(g);
    const origBuild = g.buildRoad;
    g.buildRoad = (x0, y0, x1, y1, opts) => (opts.dryRun
      ? { ok: false, error: 'Bridge span too long', badTiles: [{ x: 11, y: 10 }] }
      : { ok: true, cost: 0 });
    try {
      const road = createRoadTool(app);
      road.setOption('level', 'bridge');
      road.move({ x: 10, y: 10 });
      expect(app.renderer.overlay.preview.ok).toBe(false);
      expect(app.renderer.overlay.preview.badTiles).toEqual([{ x: 11, y: 10 }]);
      expect(app.renderer.overlay.preview.label).toBe('Bridge span too long');
      g.buildRoad = (x0, y0, x1, y1, opts) => (opts.dryRun
        ? { ok: true, cost: 2400, bridgeType: 'girder_steel', plan: [] }
        : { ok: true, cost: 0 });
      road.setOption('dir', 'forward'); // refresh with a fresh memo key
      road.setOption('axis', 'x');
      road.move({ x: 12, y: 10 });
      expect(app.renderer.overlay.preview.bridgeType).toBe('girder_steel');
      expect(app.renderer.overlay.preview.label).toContain('Girder, Steel bridge');
      expect(app.renderer.overlay.preview.badTiles).toBeUndefined();
    } finally {
      g.buildRoad = origBuild;
    }
  });

  test('getOptions exposes dir, axis and bridgeChoices (auto first, span with heads, cost multiplier)', () => {
    const g = flatGame();
    g.state.date.year = 2010;
    const road = createRoadTool(makeApp(g));
    const o = road.getOptions();
    expect(o).toMatchObject({ dir: 'forward', axis: 'auto' });
    expect(o.bridgeChoices[0]).toMatchObject({ id: 'auto', maxLen: Infinity });
    const wooden = o.bridgeChoices.find((c) => c.id === 'wooden');
    expect(wooden).toMatchObject({ minLen: 2, maxLen: Infinity, costMult: 1 });
    expect(o.bridgeChoices.length).toBe(bridgeTypesAvailable(2010).length + 1);
  });

  test('trumpet tool: getOptions/setOption(dir) set the stem and refresh the ghost; the compass shows only for trumpet', () => {
    const calls = [];
    const g = flatGame();
    const app = makeApp(g);
    g.buildTrumpetInterchange = (x, y, d, opts) => { calls.push(d); return { ok: false, error: 'x' }; };
    const trumpet = createTrumpetTool(app);
    expect(trumpet.getOptions().dir).toBe('S');
    trumpet.move({ x: 5, y: 5 });
    trumpet.setOption('dir', 'N');
    expect(trumpet.getOptions().dir).toBe('N');
    expect(calls.at(-1)).toBe('N');
    trumpet.setOption('dir', 'Q'); // ignored
    expect(trumpet.getOptions().dir).toBe('N');
    expect(trumpet.key({ key: 'r', shiftKey: false })).toBe(true);
    expect(trumpet.getOptions().dir).toBe('E') // cycle S,W,N,E;
    const win = openRoadBuilder(app);
    app.tool = trumpet;
    win.update();
    const box = findAll(win.body, (n) => n.classList.contains('rb-sub') && textOf(n).includes('Trumpet stem'))[0];
    expect(box.classList.contains('rb-hidden')).toBe(false);
    findAll(win.body, (n) => n.dataset?.dir === 'E')[0].click();
    expect(trumpet.getOptions().dir).toBe('E');
    win.update();
    expect(findAll(win.body, (n) => n.dataset?.dir === 'E')[0].classList.contains('active')).toBe(true);
    app.tool = null;
    win.update();
    expect(box.classList.contains('rb-hidden')).toBe(true);
  });

  test('live info strip shows the overlay preview label, red when not possible', () => {
    const app = makeApp(flatGame());
    const win = openRoadBuilder(app);
    app.setTool('road');
    const info = findAll(win.body, (n) => n.classList.contains('rb-info'))[0];
    app.renderer.overlay.preview = { ok: true, label: '7 road · $1,890' };
    win.update();
    expect(textOf(info)).toContain('7 road · $1,890');
    expect(info.className).toContain('ok');
    app.renderer.overlay.preview = { ok: false, label: 'Not possible' };
    win.update();
    expect(textOf(info)).toContain('Not possible');
    expect(info.className).toContain('bad');
  });

  test('mode segments carry their colour class and the demolish mode is reflected', () => {
    const app = makeApp(flatGame());
    const win = openRoadBuilder(app);
    app.setTool('road');
    const seg = findAll(win.body, (n) => n.dataset?.mode);
    expect(seg.map((n) => n.dataset.mode)).toEqual(['build', 'upgrade', 'lanes', 'bulldoze']);
    expect(seg[0].classList.contains('rb-seg-build')).toBe(true);
    expect(seg[1].classList.contains('rb-seg-upgrade')).toBe(true);
    expect(seg[2].classList.contains('rb-seg-lanes')).toBe(true);
    expect(seg[3].classList.contains('rb-seg-bulldoze')).toBe(true);
    seg[3].click();
    win.update();
    expect(seg[3].classList.contains('active')).toBe(true);
  });
});

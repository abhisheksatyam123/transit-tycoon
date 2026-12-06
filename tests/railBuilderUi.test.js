/**
 * Rail Builder floating panel tests (js/ui/windows/railBuilder.js) wired to the real
 * rail tool (js/ui/tools/rail.js -> lineDrag.js) on a flatGame with a lightweight mock DOM/wm.
 * Runnable directly via: node tests/railBuilderUi.test.js
 */
import assert from 'node:assert/strict';
import { openRailBuilder } from '../js/ui/windows/railBuilder.js';
import { createRailTool } from '../js/ui/tools/rail.js';
import { bridgeTypesAvailable } from '../js/config/bridges.js';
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
  }
  return g;
}

function makeApp(game, extraTools = ['signal', 'station', 'railDepot', 'electrify', 'waypoint', 'demolish']) {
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
  for (const id of extraTools) {
    app.tools[id] = { id, getOptions: () => ({}), setOption() {}, cancel() {} };
  }
  app.setTool = (t) => {
    const id = typeof t === 'string' ? t : t?.id;
    app.tool = id ? (app.tools[id] || null) : null;
  };
  return app;
}

// 1. Renders all 4 steps, .rb-info, .rb-keys, and filters components by app.tools
{
  const app = makeApp(flatGame(2025), ['signal', 'station', 'railDepot', 'demolish']);
  const win = openRailBuilder(app);
  assert.equal(win.spec.title, 'Rail Builder');
  assert.equal(win.spec.width, 348);

  const stepTitles = findAll(win.body, (n) => n.classList.contains('rb-sec-title')).map((n) => n.textContent);
  assert.deepEqual(stepTitles, ['Track Type', 'Draw', 'Level', 'Rail Components']);

  const trackCards = findAll(win.body, (n) => n.dataset?.railSel);
  assert.deepEqual(trackCards.map((c) => c.dataset.railSel), ['rail', 'electric', 'mono', 'maglev']);

  const shapeChips = findAll(win.body, (n) => n.dataset?.shape);
  assert.deepEqual(shapeChips.map((c) => c.dataset.shape), ['L', 'diag', 'curve', 'circle']);

  const levelChips = findAll(win.body, (n) => n.dataset?.level);
  assert.deepEqual(levelChips.map((c) => c.dataset.level), ['normal', 'tunnel', 'bridge']);

  const compChips = findAll(win.body, (n) => n.dataset?.tool);
  assert.deepEqual(compChips.map((c) => c.dataset.tool), ['signal', 'station', 'railDepot', 'demolish']);

  const keysEl = findAll(win.body, (n) => n.classList.contains('rb-keys'))[0];
  assert.equal(keysEl.textContent, '; track · C shape · U level · K bridge · Enter build · Backspace undo · Esc stop');

  // Clicking a component chip switches active tool
  const sigBtn = compChips.find((b) => b.dataset.tool === 'signal');
  sigBtn.click();
  assert.equal(app.tool?.id, 'signal');
  win.update();
  assert.equal(sigBtn.classList.contains('active'), true);
}

// 2. Respects intro year via trackTypeAvailable and switches track type to electric
{
  const app = makeApp(flatGame(1960));
  const win = openRailBuilder(app);
  app.setTool('rail');
  win.update();

  const byTrack = (id) => findAll(win.body, (n) => n.dataset?.railSel === id)[0];
  assert.equal(byTrack('rail').disabled, false);
  assert.equal(byTrack('electric').disabled, false);
  assert.equal(byTrack('mono').disabled, true, 'Monorail should be locked before 1998');
  assert.equal(byTrack('maglev').disabled, true, 'Maglev should be locked before 2020');

  // Switch to electric
  byTrack('electric').click();
  win.update();
  assert.equal(app.tool.id, 'rail');
  assert.equal(app.tool.getOptions().railSel, 'electric');
  assert.equal(byTrack('electric').classList.contains('active'), true);
  assert.equal(byTrack('rail').classList.contains('active'), false);

  // Advance year to 2025: Monorail and Maglev unlock
  app.game.state.date.year = 2025;
  win.update();
  assert.equal(byTrack('mono').disabled, false);
  assert.equal(byTrack('maglev').disabled, false);
}

// 3. Level Bridge shows Bridge Type cards and selects bridgeSel
{
  const app = makeApp(flatGame(2010));
  const win = openRailBuilder(app);
  app.setTool('rail');
  const bridgeBox = findAll(win.body, (n) => n.classList.contains('rb-bridge'))[0];
  win.update();
  assert.equal(bridgeBox.classList.contains('rb-hidden'), true);

  findAll(win.body, (n) => n.dataset?.level === 'bridge')[0].click();
  win.update();
  assert.equal(app.tool.getOptions().level, 'bridge');
  assert.equal(bridgeBox.classList.contains('rb-hidden'), false);

  const bcards = findAll(win.body, (n) => n.classList.contains('rb-bcard'));
  assert.equal(bcards.length, bridgeTypesAvailable(2010).length + 1);
  bcards[2].click();
  win.update();
  assert.equal(app.tool.getOptions().bridgeSel, 2);
  assert.equal(bcards[2].classList.contains('active'), true);
}

// 4. Curve (RCT) mode: places an elevated curved rail bridge and undoes cleanly
{
  const g = flatGame(2025);
  const app = makeApp(g);
  const win = openRailBuilder(app);
  app.setTool('rail');

  const rctBox = findAll(win.body, (n) => n.classList.contains('rb-rct'))[0];
  win.update();
  assert.equal(rctBox.classList.contains('rb-hidden'), true);

  // Switch to electric + Curve (RCT)
  findAll(win.body, (n) => n.dataset?.railSel === 'electric')[0].click();
  findAll(win.body, (n) => n.dataset?.shape === 'curve')[0].click();
  win.update();
  assert.equal(app.tool.getOptions().shape, 'curve');
  assert.equal(rctBox.classList.contains('rb-hidden'), false);

  // Click start tile (12, 12) -> sets RCT cursor at elev 1 heading East (dir=1)
  app.tool.down({ x: 12, y: 12 });
  win.update();
  assert.deepEqual(app.tool.getOptions().rctCursor, { x: 12, y: 12, dir: 1, elev: 1 });

  const buildBtn = findAll(win.body, (n) => n.tagName === 'BUTTON' && n._text.startsWith('Build Piece'))[0];
  const undoBtn = findAll(win.body, (n) => n.tagName === 'BUTTON' && n._text.startsWith('⌫ Undo'))[0];

  // Select slope Up (+1) and build ramp to elev 2
  findAll(win.body, (n) => n.dataset?.rctSlope === '1')[0].click();
  win.update();
  assert.equal(buildBtn.disabled, false);
  buildBtn.click();
  win.update();
  assert.equal(app.tool.getOptions().rctCursor.elev, 2);
  assert.equal(app.tool.getOptions().rctHistoryLen, 1);

  // Select Med Right 90° curve and build curved elevated rail bridge at elev 2
  findAll(win.body, (n) => n.dataset?.rctPiece === 'right_med')[0].click();
  win.update();
  assert.equal(buildBtn.disabled, false);
  buildBtn.click();
  win.update();
  assert.equal(app.tool.getOptions().rctHistoryLen, 2);
  assert.equal(app.tool.getOptions().rctCursor.dir, 2, 'Curved bridge turned heading South');
  assert.equal(app.tool.getOptions().rctCursor.elev, 2);

  // Verify elevated curved bridge deck was placed on map and live info bar reflects preview
  const map = g.state.map;
  const elevatedTiles = map.tiles.filter((t) => t.bridgeDeck === 2);
  assert.ok(elevatedTiles.length >= 5, `Expected >=5 elevated curved rail bridge tiles, got ${elevatedTiles.length}`);
  assert.ok(elevatedTiles.some((t) => t.elec), 'Electric catenary should be applied to rail bridge');

  const infoBar = findAll(win.body, (n) => n.classList.contains('rb-info'))[0];
  assert.ok(infoBar.textContent.includes('Elev 2'), `Expected live preview label to include Elev 2, got: ${infoBar.textContent}`);
  assert.ok(infoBar.className.includes('ok'));

  // Undo both pieces via Undo button
  assert.equal(undoBtn.disabled, false);
  undoBtn.click();
  win.update();
  assert.equal(app.tool.getOptions().rctHistoryLen, 1);
  undoBtn.click();
  win.update();
  assert.equal(app.tool.getOptions().rctHistoryLen, 0);
  assert.equal(undoBtn.disabled, true);
  assert.deepEqual(app.tool.getOptions().rctCursor, { x: 12, y: 12, dir: 1, elev: 1 });
  assert.equal(map.tiles.filter((t) => t.bridgeDeck !== undefined).length, 0, 'All bridge decks removed on undo');
}

console.log('ALL RAIL BUILDER UI TESTS PASSED!');

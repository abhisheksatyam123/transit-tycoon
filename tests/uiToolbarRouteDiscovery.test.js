/**
 * Toolbar & Command Palette discovery tests for Quick Route Wizard and City Building Catalog.
 * Runnable directly via: node tests/uiToolbarRouteDiscovery.test.js
 */
import assert from 'node:assert/strict';

class FakeNode {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.className = '';
    this.attributes = {};
    this.listeners = new Map();
    this._text = '';
    this._html = '';
    this.title = '';
    this.disabled = false;
    this.hidden = false;
    this.scrollWidth = 100;
    this.clientWidth = 1000;
    this.scrollHeight = 36;
    this.scrollLeft = 0;
    this.offsetWidth = 100;
    this.offsetHeight = 36;
    const self = this;
    this.classList = {
      contains: (c) => self.className.split(/\s+/).filter(Boolean).includes(c),
      add: (...cs) => {
        for (const c of cs) {
          if (c && !self.classList.contains(c)) self.className = (self.className + ' ' + c).trim();
        }
      },
      remove: (...cs) => {
        const drop = new Set(cs);
        self.className = self.className.split(/\s+/).filter((x) => x && !drop.has(x)).join(' ');
      },
      toggle: (c, on) => {
        const v = on === undefined ? !self.classList.contains(c) : !!on;
        if (v) self.classList.add(c); else self.classList.remove(c);
      },
    };
  }
  get firstChild() { return this.children[0] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.children.indexOf(this);
    return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
  }
  appendChild(c) { return this.insertBefore(c, null); }
  insertBefore(c, ref) {
    if (c.parentNode) c.parentNode.removeChild(c);
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
    c.parentNode = this;
    return c;
  }
  replaceChild(next, old) {
    const i = this.children.indexOf(old);
    if (i < 0) return this.appendChild(next);
    if (next.parentNode) next.parentNode.removeChild(next);
    this.children[i] = next;
    old.parentNode = null;
    next.parentNode = this;
    return old;
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  setAttribute(k, v) {
    this.attributes[k] = String(v);
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = String(v);
    }
    if (k === 'title') this.title = String(v);
  }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
  addEventListener(ev, fn) {
    if (!this.listeners.has(ev)) this.listeners.set(ev, []);
    this.listeners.get(ev).push(fn);
  }
  removeEventListener(ev, fn) {
    const list = this.listeners.get(ev);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  querySelector(sel) {
    const tag = sel.toUpperCase();
    for (const c of this.children) {
      if (c.tagName === tag) return c;
      const found = c.querySelector(sel);
      if (found) return found;
    }
    return null;
  }
  getBoundingClientRect() { return { left: 0, top: 0, right: 100, bottom: 36, width: 100, height: 36 }; }
  focus() {}
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html || ''; }
  click() {
    if (this.disabled) return;
    for (const fn of (this.listeners.get('click') || [])) fn({ target: this, detail: 1 });
  }
}

function makeText(t) { const n = new FakeNode('#text'); n._text = String(t); return n; }
function walk(node, fn) { fn(node); for (const c of node.children) walk(c, fn); }
function findAll(root, pred) { const out = []; walk(root, (n) => { if (pred(n)) out.push(n); }); return out; }

const body = new FakeNode('body');
globalThis.Node = FakeNode;
globalThis.document = {
  body,
  documentElement: new FakeNode('html'),
  activeElement: body,
  createElement: (t) => new FakeNode(t),
  createElementNS: (_ns, t) => new FakeNode(t),
  createTextNode: (t) => makeText(t),
  getElementById: () => null,
  addEventListener: () => {},
  removeEventListener: () => {},
};
globalThis.window = {
  innerWidth: 1280,
  innerHeight: 800,
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '1' });

const { TOOL_SECTIONS, TOOL_GROUPS, createToolbar } = await import('../js/ui/toolbar.js');
const { collectCommandPaletteItems, filterCommandItems } = await import('../js/ui/commandPalette.js');

// 1. TOOL_SECTIONS & TOOL_GROUPS include win:routeWizard (rail, road) and win:buildingCatalog (landscape)
{
  const railMembers = TOOL_SECTIONS.rail.flatMap(([, ids]) => ids);
  const roadMembers = TOOL_SECTIONS.road.flatMap(([, ids]) => ids);
  const landscapeMembers = TOOL_SECTIONS.landscape.flatMap(([, ids]) => ids);

  assert.ok(railMembers.includes('win:routeWizard'), 'TOOL_SECTIONS.rail should include win:routeWizard');
  assert.ok(roadMembers.includes('win:routeWizard'), 'TOOL_SECTIONS.road should include win:routeWizard');
  assert.ok(landscapeMembers.includes('win:buildingCatalog'), 'TOOL_SECTIONS.landscape should include win:buildingCatalog');

  const railGroup = TOOL_GROUPS.find((g) => g[0] === 'rail');
  const roadGroup = TOOL_GROUPS.find((g) => g[0] === 'road');
  const landscapeGroup = TOOL_GROUPS.find((g) => g[0] === 'landscape');
  assert.ok(railGroup[3].includes('win:routeWizard'), 'TOOL_GROUPS rail should include win:routeWizard');
  assert.ok(roadGroup[3].includes('win:routeWizard'), 'TOOL_GROUPS road should include win:routeWizard');
  assert.ok(landscapeGroup[3].includes('win:buildingCatalog'), 'TOOL_GROUPS landscape should include win:buildingCatalog');
}

// 2. Toolbar renders top-level New Route button & flyout entries for routeWizard and buildingCatalog
{
  const opened = [];
  const app = {
    speed: 1,
    tool: null,
    renderer: { overlay: {}, showLinks: false, showMetro: false },
    setSpeed(s) { this.speed = s; },
    setTool(id) { this.tool = id ? { id } : null; },
    open(name) { opened.push(name); },
    toast() {},
    game: {
      state: {
        date: { year: 2025, month: 1, day: 1 },
        settings: {},
        undoStack: [],
      },
    },
  };

  const root = new FakeNode('div');
  createToolbar(root, app);

  const routeBtn = findAll(root, (n) => n.tagName === 'BUTTON' && n.dataset.action === 'routeWizard')[0];
  assert.ok(routeBtn, 'Toolbar should render a top-level New Route button with data-action="routeWizard"');
  assert.ok(routeBtn.textContent.includes('New Route'), 'Top-level button should display "New Route" label');
  assert.equal(routeBtn.title, 'Quick Route Wizard — create a bus or train line in 1 flow');

  routeBtn.click();
  assert.deepEqual(opened, ['routeWizard'], 'Clicking top-level New Route button should open routeWizard');

  const railFlyout = findAll(body, (n) => n.dataset.group === 'rail')[0];
  const roadFlyout = findAll(body, (n) => n.dataset.group === 'road')[0];
  const landscapeFlyout = findAll(body, (n) => n.dataset.group === 'landscape')[0];

  const railRouteItem = findAll(railFlyout, (n) => n.tagName === 'BUTTON' && n.dataset.win === 'routeWizard')[0];
  const roadRouteItem = findAll(roadFlyout, (n) => n.tagName === 'BUTTON' && n.dataset.win === 'routeWizard')[0];
  const catalogItem = findAll(landscapeFlyout, (n) => n.tagName === 'BUTTON' && n.dataset.win === 'buildingCatalog')[0];

  assert.ok(railRouteItem, 'Rail flyout should contain New Route (routeWizard) item');
  assert.ok(roadRouteItem, 'Road flyout should contain New Route (routeWizard) item');
  assert.ok(catalogItem, 'Landscape flyout should contain City Buildings (buildingCatalog) item');

  railRouteItem.click();
  roadRouteItem.click();
  catalogItem.click();
  assert.deepEqual(opened, ['routeWizard', 'routeWizard', 'routeWizard', 'buildingCatalog']);
}

// 3. Command Palette includes City Building Catalog with rich aliases and activates cityBuilding + unshades/opens buildingCatalog
{
  const opened = [];
  const tools = [];
  let unshaded = false;
  const shadedWin = {
    shaded: true,
    setShaded(on) { this.shaded = on; if (!on) unshaded = true; },
  };
  const app = {
    tool: null,
    wm: { windows: new Map([['buildingCatalog', shadedWin]]) },
    open(id) { opened.push(id); },
    setTool(id) { tools.push(id); this.tool = { id }; },
    game: { state: { towns: [], stations: [] } },
  };

  const items = collectCommandPaletteItems(app);
  const catalogEntry = items.find((it) => it.id === 'tool:buildingCatalog');
  assert.ok(catalogEntry, 'Command palette should include tool:buildingCatalog');
  assert.equal(catalogEntry.category, 'Tool');
  assert.equal(catalogEntry.title, 'City Building Catalog');

  for (const query of ['stadium', 'solar', 'fire station', 'police', 'university', 'hotel', 'hospital', 'utilities', 'services', 'culture', 'buildings']) {
    const matches = filterCommandItems(items, query);
    assert.ok(
      matches.some((m) => m.id === 'tool:buildingCatalog'),
      `Query "${query}" should match City Building Catalog`,
    );
  }

  catalogEntry.run();
  assert.deepEqual(tools, ['cityBuilding'], 'Running City Building Catalog should activate cityBuilding tool');
  assert.equal(unshaded, true, 'Running City Building Catalog should unshade buildingCatalog if shaded');
  assert.deepEqual(opened, ['buildingCatalog'], 'Running City Building Catalog should open buildingCatalog');
}

console.log('uiToolbarRouteDiscovery.test.js: all assertions passed');

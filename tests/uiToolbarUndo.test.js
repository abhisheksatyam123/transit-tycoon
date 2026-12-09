/**
 * Toolbar Undo, Quick Search (Ctrl+K), Builder flyout entries, and global Ctrl+Z / Cmd+Z hotkey tests.
 * Runnable directly via: node tests/uiToolbarUndo.test.js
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
    this.isContentEditable = false;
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
    if (k === 'contenteditable') this.contentEditable = String(v);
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

const winListeners = new Map();
const docListeners = new Map();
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
  addEventListener: (ev, fn) => {
    if (!docListeners.has(ev)) docListeners.set(ev, []);
    docListeners.get(ev).push(fn);
  },
  removeEventListener: (ev, fn) => {
    const list = docListeners.get(ev);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  },
};
globalThis.window = {
  innerWidth: 1280,
  innerHeight: 800,
  addEventListener: (ev, fn) => {
    if (!winListeners.has(ev)) winListeners.set(ev, []);
    winListeners.get(ev).push(fn);
  },
  removeEventListener: (ev, fn) => {
    const list = winListeners.get(ev);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  },
  dispatchEvent(e) {
    let stopped = false;
    e.stopImmediatePropagation = () => { stopped = true; };
    for (const fn of [...(winListeners.get(e.type) || [])]) {
      fn(e);
      if (stopped) break;
    }
  },
};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '1' });

const { TOOL_SECTIONS, TOOL_GROUPS, createToolbar } = await import('../js/ui/toolbar.js');
const { bindGlobalUndoHotkey, isEditableTarget } = await import('../js/ui/hotkeys.js');

// 1. TOOL_SECTIONS includes win:roadBuilder and win:railBuilder
{
  const roadMembers = TOOL_SECTIONS.road.flatMap(([, ids]) => ids);
  const railMembers = TOOL_SECTIONS.rail.flatMap(([, ids]) => ids);
  assert.ok(roadMembers.includes('win:roadBuilder'), 'TOOL_SECTIONS.road should include win:roadBuilder');
  assert.ok(railMembers.includes('win:railBuilder'), 'TOOL_SECTIONS.rail should include win:railBuilder');
  const roadGroup = TOOL_GROUPS.find((g) => g[0] === 'road');
  const railGroup = TOOL_GROUPS.find((g) => g[0] === 'rail');
  assert.ok(roadGroup[3].includes('win:roadBuilder'), 'TOOL_GROUPS road should include win:roadBuilder');
  assert.ok(railGroup[3].includes('win:railBuilder'), 'TOOL_GROUPS rail should include win:railBuilder');
}

// Helper to create a mock app
function makeMockApp() {
  const undoStack = [];
  const toasts = [];
  const opened = [];
  let paletteOpens = 0;
  let syncCalls = 0;
  let undoCalls = 0;
  const app = {
    speed: 1,
    tool: null,
    renderer: { overlay: {}, showLinks: false, showMetro: false },
    ui: { refreshToolbar() {} },
    toasts,
    opened,
    get paletteOpens() { return paletteOpens; },
    get syncCalls() { return syncCalls; },
    get undoCalls() { return undoCalls; },
    setSpeed(s) { this.speed = s; },
    setTool(id) { this.tool = id ? { id } : null; },
    open(name) { opened.push(name); },
    openCommandPalette() { paletteOpens++; },
    syncUi() { syncCalls++; },
    toast(msg, kind) { toasts.push({ msg, kind }); },
    game: {
      state: {
        date: { year: 2025, month: 1, day: 1 },
        settings: {},
        undoStack,
      },
      undoLastBuild() {
        undoCalls++;
        if (undoStack.length === 0) {
          return { ok: false, label: null, restoredTiles: 0, refunded: 0, error: 'Nothing to undo' };
        }
        const entry = undoStack.pop();
        return { ok: true, label: entry.label, restoredTiles: 2, refunded: entry.refunded || 0 };
      },
    },
  };
  return app;
}

// 2. Toolbar renders Undo button with live count badge & disabled state synced to state.undoStack
{
  const root = new FakeNode('div');
  const app = makeMockApp();
  const toolbar = createToolbar(root, app);
  app.toolbar = toolbar;

  const undoBtn = findAll(root, (n) => n.tagName === 'BUTTON' && n.dataset.action === 'undo')[0];
  assert.ok(undoBtn, 'Toolbar should render a top-level Undo button');
  assert.ok(undoBtn.textContent.includes('Undo'), 'Undo button should display Undo label');
  // The undo icon is an inline SVG (toolbar.js makeUndoSvg), not a text glyph.
  assert.ok(findAll(undoBtn, (n) => String(n.tagName).toLowerCase() === 'svg')[0], 'Undo button should include an SVG undo icon');
  const badge = findAll(undoBtn, (n) => n.classList.contains('tb-undo-badge'))[0];
  assert.ok(badge, 'Undo button should include a count badge');

  // Empty stack -> disabled & empty badge
  assert.equal(undoBtn.disabled, true, 'Undo button must be disabled when undoStack is empty');
  assert.equal(badge.textContent, '', 'Undo badge must be empty when undoStack is empty');
  assert.equal(badge.hidden, true, 'Undo badge must be hidden when undoStack is empty');

  // Push entries -> update() enables button and shows count
  app.game.state.undoStack.push({ label: 'Road', refunded: 400 }, { label: 'Bridge', refunded: 1200 });
  toolbar.update();
  assert.equal(undoBtn.disabled, false, 'Undo button must enable when undoStack is non-empty');
  assert.equal(badge.textContent, '2', 'Undo badge must display undoStack length');
  assert.equal(badge.hidden, false, 'Undo badge must be visible when undoStack is non-empty');

  // 3. Clicking Undo invokes undoLastBuild(), updates badge, and shows toast with refund
  undoBtn.click();
  assert.equal(app.undoCalls, 1, 'Clicking Undo should call app.game.undoLastBuild()');
  assert.equal(app.game.state.undoStack.length, 1, 'undoStack length should decrement after click');
  assert.equal(badge.textContent, '1', 'Undo badge should sync to 1 after undo');
  assert.equal(undoBtn.disabled, false, 'Undo button should remain enabled while 1 entry remains');
  assert.ok(app.toasts.length >= 1, 'Clicking Undo should emit a toast');
  assert.ok(app.toasts[0].msg.includes('Bridge'), 'Toast should report undone action label');
  assert.ok(app.toasts[0].msg.includes('1,200') || app.toasts[0].msg.includes('1200'), 'Toast should report refund amount');

  // Second click drains stack -> disables button & clears badge
  undoBtn.click();
  assert.equal(app.undoCalls, 2);
  assert.equal(undoBtn.disabled, true, 'Undo button should disable when stack becomes empty');
  assert.equal(badge.textContent, '', 'Undo badge should clear when stack becomes empty');

  // Builder flyout items open roadBuilder and railBuilder
  const roadBuilderBtn = findAll(body, (n) => n.tagName === 'BUTTON' && n.dataset.win === 'roadBuilder')[0];
  const railBuilderBtn = findAll(body, (n) => n.tagName === 'BUTTON' && n.dataset.win === 'railBuilder')[0];
  assert.ok(roadBuilderBtn, 'Road flyout should contain Road Builder item');
  assert.ok(railBuilderBtn, 'Rail flyout should contain Rail Builder item');
  roadBuilderBtn.click();
  railBuilderBtn.click();
  assert.deepEqual(app.opened, ['roadBuilder', 'railBuilder']);

  // Quick Search (Ctrl+K) button opens command palette
  const cmdBtn = findAll(root, (n) => n.tagName === 'BUTTON' && n.dataset.action === 'commandPalette')[0];
  assert.ok(cmdBtn, 'Toolbar should render a Quick Search (Ctrl+K) button');
  assert.ok(cmdBtn.title.includes('Ctrl+K'), 'Quick Search button title should mention Ctrl+K');
  cmdBtn.click();
  assert.equal(app.paletteOpens, 1, 'Clicking Quick Search button should open command palette');
}

// 4. Global Ctrl+Z / Cmd+Z triggers undo, syncs UI/toolbar, shows toast, and ignores Shift + editable elements
{
  const root = new FakeNode('div');
  const app = makeMockApp();
  const toolbar = createToolbar(root, app);
  app.toolbar = toolbar;
  let toolbarUpdates = 0;
  const origUpdate = toolbar.update;
  toolbar.update = () => { toolbarUpdates++; origUpdate(); };

  const unbind = bindGlobalUndoHotkey(app, globalThis.window);

  // Add a build entry and dispatch Ctrl+Z on body
  app.game.state.undoStack.push({ label: 'Rail Line', refunded: 750 });
  toolbar.update();
  const prevUpdates = toolbarUpdates;

  let prevented = false;
  globalThis.window.dispatchEvent({
    type: 'keydown',
    key: 'z',
    code: 'KeyZ',
    ctrlKey: true,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    target: body,
    preventDefault() { prevented = true; },
  });
  assert.equal(prevented, true, 'Ctrl+Z should call preventDefault()');
  assert.equal(app.undoCalls, 1, 'Ctrl+Z should invoke undoLastBuild()');
  assert.equal(app.syncCalls, 1, 'Ctrl+Z should trigger app.syncUi()');
  assert.ok(toolbarUpdates > prevUpdates, 'Ctrl+Z should trigger app.toolbar.update()');
  assert.ok(app.toasts.at(-1).msg.includes('Rail Line'), 'Ctrl+Z toast should describe undone action');
  assert.ok(app.toasts.at(-1).msg.includes('750'), 'Ctrl+Z toast should include refund');

  // Empty stack + Cmd+Z -> shows "Nothing to undo"
  let preventedCmd = false;
  globalThis.window.dispatchEvent({
    type: 'keydown',
    key: 'z',
    code: 'KeyZ',
    ctrlKey: false,
    metaKey: true,
    shiftKey: false,
    altKey: false,
    target: body,
    preventDefault() { preventedCmd = true; },
  });
  assert.equal(preventedCmd, true, 'Cmd+Z should call preventDefault()');
  assert.equal(app.undoCalls, 2, 'Cmd+Z should invoke undoLastBuild()');
  assert.equal(app.toasts.at(-1).msg, 'Nothing to undo');

  // Shift+Ctrl+Z must be ignored
  app.game.state.undoStack.push({ label: 'Station', refunded: 500 });
  let preventedShift = false;
  globalThis.window.dispatchEvent({
    type: 'keydown',
    key: 'z',
    code: 'KeyZ',
    ctrlKey: true,
    shiftKey: true,
    target: body,
    preventDefault() { preventedShift = true; },
  });
  assert.equal(preventedShift, false, 'Ctrl+Shift+Z should be ignored');
  assert.equal(app.undoCalls, 2, 'Ctrl+Shift+Z should not invoke undoLastBuild()');

  // Focus/target inside <input>, <textarea>, <select>, or contentEditable must be ignored
  const inputEl = new FakeNode('input');
  const textareaEl = new FakeNode('textarea');
  const selectEl = new FakeNode('select');
  const editableDiv = new FakeNode('div');
  editableDiv.isContentEditable = true;

  for (const elTarget of [inputEl, textareaEl, selectEl, editableDiv]) {
    assert.equal(isEditableTarget(elTarget), true, `${elTarget.tagName} should be recognized as editable`);
    let p = false;
    globalThis.window.dispatchEvent({
      type: 'keydown',
      key: 'z',
      code: 'KeyZ',
      ctrlKey: true,
      shiftKey: false,
      target: elTarget,
      preventDefault() { p = true; },
    });
    assert.equal(p, false, `Ctrl+Z inside ${elTarget.tagName} should not preventDefault`);
    assert.equal(app.undoCalls, 2, `Ctrl+Z inside ${elTarget.tagName} should not invoke undoLastBuild()`);
  }

  unbind();
}

console.log('uiToolbarUndo.test.js: all assertions passed');

/**
 * Floating window ergonomics & smart builder auto-docking tests.
 * Verifies:
 *   1. Titlebar double-click shade toggle (ignoring clicks on titlebar buttons)
 *   2. Anchor positioning ('top-left', 'top-right', 'bottom-left') + cascade/explicit pos preservation
 *   3. Viewport clamping on open, drag end, and window.resize
 *   4. .win-active focus class switching & bringToFront
 *   5. road <-> rail <-> query / null builder coordination in App.setTool
 *
 * Runnable directly via: node tests/windowManagerUx.test.js
 */
import assert from 'node:assert/strict';
import { WindowManager } from '../js/ui/windowManager.js';
import { App } from '../js/ui/app.js';

/** Minimal DOM node supporting WindowManager + pointer/dblclick/resize events. */
class FakeNode {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {
      left: '',
      top: '',
      width: '',
      zIndex: '',
      getPropertyValue: () => '',
    };
    this.dataset = {};
    this.attrs = {};
    this._classes = new Set();
    this._text = '';
    this.hidden = false;
    this._listeners = {};
    this._connected = true;
    this.clientWidth = 0;
    this.clientHeight = 0;
    this.offsetWidth = 0;
    this.offsetHeight = 0;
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
  get offsetLeft() { return parseFloat(this.style.left) || 0; }
  get offsetTop() { return parseFloat(this.style.top) || 0; }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = String(v); }
  get title() { return this.attrs.title || ''; }
  set title(v) { this.attrs.title = String(v); }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; }
  set textContent(v) {
    this._text = String(v);
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  get firstChild() { return this.children[0] || null; }
  get isConnected() { return this._connected; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(c) { return this.insertBefore(c, null); }
  insertBefore(c, ref) {
    if (c.parentNode) c.parentNode.removeChild(c);
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(c);
    else this.children.splice(i, 0, c);
    c.parentNode = this;
    c._connected = true;
    return c;
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentNode = null;
    c._connected = false;
    return c;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) {
    for (let x = n; x; x = x.parentNode) if (x === this) return true;
    return false;
  }
  closest(sel) {
    for (let x = this; x; x = x.parentNode) {
      if (sel.startsWith('.')) {
        if (x.classList.contains(sel.slice(1))) return x;
      } else if (x.tagName === sel.toUpperCase()) {
        return x;
      }
    }
    return null;
  }
  focus() { globalThis.document.activeElement = this; }
  setPointerCapture() {}
  querySelector() { return null; }
  addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
  dispatchEvent(ev) {
    if (!ev.target) ev.target = this;
    if (!ev.preventDefault) ev.preventDefault = () => {};
    for (const fn of this._listeners[ev.type] || []) fn(ev);
    return true;
  }
  click() { this.dispatchEvent({ type: 'click', target: this }); }
}

function installDom(width = 1024, height = 768) {
  const winListeners = {};
  globalThis.Node = FakeNode;
  globalThis.document = {
    createElement: (t) => new FakeNode(t),
    createTextNode: (t) => { const n = new FakeNode('#text'); n._text = String(t); return n; },
    activeElement: null,
    documentElement: new FakeNode('html'),
  };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '1' });
  globalThis.window = {
    innerWidth: width,
    innerHeight: height,
    addEventListener(type, fn) { (winListeners[type] ||= []).push(fn); },
    dispatchEvent(ev) { for (const fn of winListeners[ev.type] || []) fn(ev); return true; },
  };
}

function makeWm(width = 1024, height = 768) {
  installDom(width, height);
  const container = new FakeNode('div');
  container.clientWidth = width;
  container.clientHeight = height;
  const wm = new WindowManager(container);
  return { wm, container };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok - ${name}`);
}

console.log('windowManagerUx.test.js');

test('titlebar double-click toggles shade and ignores clicks on titlebar buttons', () => {
  const { wm } = makeWm();
  const win = wm.open('demo', { title: 'Demo Panel', build: () => undefined });
  assert.equal(win.shaded, false);
  assert.equal(win.root.classList.contains('win-shaded'), false);

  // Double-click on header / title toggles shade on
  win.header.dispatchEvent({ type: 'dblclick', target: win.titleEl });
  assert.equal(win.shaded, true);
  assert.equal(win.body.hidden, true);
  assert.equal(win.root.classList.contains('shaded'), true);
  assert.equal(win.root.classList.contains('win-shaded'), true);

  // Double-click on a titlebar button is ignored
  win.header.dispatchEvent({ type: 'dblclick', target: win.stickBtn });
  assert.equal(win.shaded, true);
  win.header.dispatchEvent({ type: 'dblclick', target: win.shadeBtn });
  assert.equal(win.shaded, true);

  // Double-click on header again unshades
  win.header.dispatchEvent({ type: 'dblclick', target: win.header });
  assert.equal(win.shaded, false);
  assert.equal(win.body.hidden, false);
  assert.equal(win.root.classList.contains('win-shaded'), false);
});

test('anchor positioning supports top-left, top-right, bottom-left and preserves defaults', () => {
  const { wm } = makeWm(1024, 768);

  const tl = wm.open('tl', { title: 'Top Left', width: 348, anchor: 'top-left', build: () => undefined });
  assert.equal(tl.root.style.left, '12px');
  assert.equal(tl.root.style.top, '12px');

  const tr = wm.open('tr', { title: 'Top Right', width: 300, anchor: 'top-right', build: () => undefined });
  assert.equal(tr.root.style.left, `${1024 - 300 - 12}px`);
  assert.equal(tr.root.style.top, '12px');

  const bl = wm.open('bl', { title: 'Bottom Left', width: 300, build: () => undefined }, { anchor: 'bottom-left' });
  assert.equal(bl.root.style.left, '12px');
  assert.equal(parseFloat(bl.root.style.top), 768 - 240 - 12);

  // Omitting anchor preserves existing cascade default
  const cas = wm.open('cas', { title: 'Cascade', width: 320, build: () => undefined });
  assert.equal(cas.root.style.left, '80px');
  assert.equal(cas.root.style.top, '20px');

  // Explicit x/y still honored (within viewport)
  const exp = wm.open('exp', { title: 'Explicit', width: 300, build: () => undefined }, { x: 200, y: 150 });
  assert.equal(exp.root.style.left, '200px');
  assert.equal(exp.root.style.top, '150px');
});

test('viewport clamping prevents off-screen windows on open, drag end, and window.resize', () => {
  const { wm, container } = makeWm(1024, 768);

  // Out-of-bounds negative coordinates on open
  const neg = wm.open('neg', { title: 'Neg', width: 320, build: () => undefined }, { x: -500, y: -250 });
  assert.ok(parseFloat(neg.root.style.left) >= 8, `expected left >= 8, got ${neg.root.style.left}`);
  assert.ok(parseFloat(neg.root.style.top) >= 8, `expected top >= 8, got ${neg.root.style.top}`);

  // Out-of-bounds positive coordinates on open
  const far = wm.open('far', { title: 'Far', width: 320, build: () => undefined }, { x: 5000, y: 4000 });
  assert.ok(parseFloat(far.root.style.left) <= 1024 - 320 - 8, `expected clamped left, got ${far.root.style.left}`);
  assert.ok(parseFloat(far.root.style.top) <= 768 - 120 - 8, `expected clamped top, got ${far.root.style.top}`);

  // Dragging far off-screen clamps on pointerup
  far.header.dispatchEvent({ type: 'pointerdown', target: far.header, clientX: 100, clientY: 100, pointerId: 1 });
  far.header.dispatchEvent({ type: 'pointermove', target: far.header, clientX: -900, clientY: -900, pointerId: 1 });
  far.header.dispatchEvent({ type: 'pointerup', target: far.header, clientX: -900, clientY: -900, pointerId: 1 });
  assert.ok(parseFloat(far.root.style.left) >= 8, `expected drag-end left >= 8, got ${far.root.style.left}`);
  assert.ok(parseFloat(far.root.style.top) >= 8, `expected drag-end top >= 8, got ${far.root.style.top}`);

  // Shrinking the viewport via window.resize clamps open windows back on-screen
  far.root.style.left = '690px';
  far.root.style.top = '600px';
  container.clientWidth = 640;
  container.clientHeight = 480;
  globalThis.window.innerWidth = 640;
  globalThis.window.innerHeight = 480;
  globalThis.window.dispatchEvent({ type: 'resize' });
  assert.ok(parseFloat(far.root.style.left) <= 640 - 320 - 8, `expected resize-clamped left, got ${far.root.style.left}`);
  assert.ok(parseFloat(far.root.style.top) <= 480 - 120 - 8, `expected resize-clamped top, got ${far.root.style.top}`);
});

test('.win-active class switches cleanly on focus, bringToFront, and active close', () => {
  const { wm } = makeWm();
  const a = wm.open('a', { title: 'A', build: () => undefined });
  assert.equal(a.root.classList.contains('win-active'), true);

  const b = wm.open('b', { title: 'B', build: () => undefined });
  assert.equal(a.root.classList.contains('win-active'), false);
  assert.equal(b.root.classList.contains('win-active'), true);
  assert.ok(Number(b.root.style.zIndex) > Number(a.root.style.zIndex));

  wm.bringToFront('a');
  assert.equal(a.root.classList.contains('win-active'), true);
  assert.equal(b.root.classList.contains('win-active'), false);
  assert.ok(Number(a.root.style.zIndex) > Number(b.root.style.zIndex));

  // Closing the active window promotes the top remaining window
  wm.close('a');
  assert.equal(b.root.classList.contains('win-active'), true);
});

test('setTool coordinates road <-> rail <-> query / null builders with top-left docking and auto-shade', () => {
  const { wm } = makeWm(1280, 800);
  const mkTool = (id) => ({ id, cancel() {} });
  const app = Object.create(App.prototype);
  app.wm = wm;
  app.tool = null;
  app.tools = {
    road: mkTool('road'),
    rail: mkTool('rail'),
    query: mkTool('query'),
  };
  app.renderer = { overlay: { preview: null, catchment: null } };
  app.ui = { updateHint() {}, refreshToolbar() {} };
  app.refreshSelectionCatchment = () => {};
  app.open = (name) => {
    if (name === 'roadBuilder') {
      return wm.open('roadBuilder', { title: 'Road Builder', width: 348, build: () => undefined });
    }
    if (name === 'railBuilder') {
      return wm.open('railBuilder', { title: 'Rail Builder', width: 348, build: () => undefined });
    }
    return null;
  };

  // 1. Switch to 'road': opens roadBuilder docked top-left
  app.setTool('road');
  assert.equal(app.tool.id, 'road');
  assert.equal(wm.isOpen('roadBuilder'), true);
  assert.equal(wm.isOpen('railBuilder'), false);
  const roadWin = wm.windows.get('roadBuilder');
  assert.equal(roadWin.shaded, false);
  assert.equal(roadWin.root.style.left, '12px');
  assert.equal(roadWin.root.style.top, '12px');
  assert.equal(roadWin.root.classList.contains('win-active'), true);

  // 2. Switch to 'rail': closes roadBuilder, opens railBuilder docked top-left
  app.setTool('rail');
  assert.equal(app.tool.id, 'rail');
  assert.equal(wm.isOpen('roadBuilder'), false);
  assert.equal(wm.isOpen('railBuilder'), true);
  const railWin = wm.windows.get('railBuilder');
  assert.equal(railWin.shaded, false);
  assert.equal(railWin.root.style.left, '12px');
  assert.equal(railWin.root.style.top, '12px');

  // 3. Switch to 'query': auto-shades railBuilder so the map opens up
  app.setTool('query');
  assert.equal(app.tool.id, 'query');
  assert.equal(wm.isOpen('railBuilder'), true);
  assert.equal(railWin.shaded, true);
  assert.equal(railWin.root.classList.contains('win-shaded'), true);

  // 4. Switch back to 'rail': unshades existing railBuilder and docks top-left
  railWin.root.style.left = '400px';
  railWin.root.style.top = '300px';
  app.setTool('rail');
  assert.equal(railWin.shaded, false);
  assert.equal(railWin.root.style.left, '12px');
  assert.equal(railWin.root.style.top, '12px');

  // 5. Switch to 'road': closes railBuilder, opens roadBuilder docked top-left
  app.setTool('road');
  assert.equal(wm.isOpen('railBuilder'), false);
  assert.equal(wm.isOpen('roadBuilder'), true);
  const roadWin2 = wm.windows.get('roadBuilder');
  assert.equal(roadWin2.shaded, false);
  assert.equal(roadWin2.root.style.left, '12px');
  assert.equal(roadWin2.root.style.top, '12px');

  // 6. Switch to null: auto-shades roadBuilder
  app.setTool(null);
  assert.equal(app.tool, null);
  assert.equal(wm.isOpen('roadBuilder'), true);
  assert.equal(roadWin2.shaded, true);

  // 7. Re-selecting 'road' unshades roadBuilder and docks top-left
  app.setTool('road');
  assert.equal(roadWin2.shaded, false);
  assert.equal(roadWin2.root.style.left, '12px');
  assert.equal(roadWin2.root.style.top, '12px');
});

console.log(`ALL ${passed} windowManagerUx tests passed!`);

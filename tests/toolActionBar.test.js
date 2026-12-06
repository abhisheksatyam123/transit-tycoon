/**
 * Node-runnable unit tests for the contextual floating Tool Action Bar (js/ui/toolActionBar.js).
 * Run with: node tests/toolActionBar.test.js
 */
import assert from 'node:assert/strict';
import { createToolActionBar } from '../js/ui/toolActionBar.js';
import { createRoadTool } from '../js/ui/tools/road.js';
import { createRailTool } from '../js/ui/tools/rail.js';
import { createStationTool } from '../js/ui/tools/station.js';
import { createCityBuildingTool, createZoneTool } from '../js/ui/tools/cityBuilding.js';
import { CITY_BUILDINGS, CITY_BUILDING_BY_ID } from '../js/config/cityBuildings.js';

function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = {
    tagName: tag.toUpperCase(),
    id: '',
    type: '',
    hidden: false,
    textContent: '',
    style: {},
    parentNode: null,
    children,
    get firstChild() {
      return children[0] || null;
    },
    get className() {
      return [...classes].join(' ');
    },
    set className(val) {
      classes.clear();
      for (const c of String(val || '').split(/\s+/).filter(Boolean)) classes.add(c);
    },
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined ? !classes.has(c) : force) classes.add(c);
        else classes.delete(c);
      },
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener(ev, fn) {
      if (!listeners[ev]) listeners[ev] = [];
      listeners[ev].push(fn);
    },
    click() {
      const ev = { stopPropagation() {}, preventDefault() {} };
      for (const fn of (listeners.click || [])) fn(ev);
    },
    appendChild(ch) {
      if (ch && typeof ch === 'object') {
        ch.parentNode = node;
        children.push(ch);
      }
      return ch;
    },
    removeChild(ch) {
      const i = children.indexOf(ch);
      if (i >= 0) {
        children.splice(i, 1);
        ch.parentNode = null;
      }
      return ch;
    },
  };
  return node;
}

function findButtons(root) {
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.tagName === 'BUTTON') out.push(n);
    for (const ch of (n.children || [])) walk(ch);
  };
  walk(root);
  return out;
}

function findButtonByAction(root, action) {
  return findButtons(root).find((b) => b.getAttribute('data-action') === action) || null;
}

function findBadge(root) {
  return (root.children || []).find((c) => c.classList?.contains('tab-badge')) || null;
}

function createMockApp() {
  const opened = [];
  const toasts = [];
  const undoCalls = [];
  const rctBuildCalls = [];
  const rctUndoCalls = [];

  const app = {
    tool: null,
    railSelector: 'rail',
    opened,
    toasts,
    undoCalls,
    rctBuildCalls,
    rctUndoCalls,
    renderer: { overlay: {} },
    ui: { updateHint() {} },
    game: {
      state: {
        date: { year: 2000 },
        map: { width: 16, height: 16, tiles: Array.from({ length: 256 }, () => ({ height: 1, terrain: 'grass' })) },
        undoStack: [],
      },
      planRctPiece(cursor, piece) {
        return { ok: true, tiles: [{ x: cursor.x, y: cursor.y, bits: 1 }], cost: 100 };
      },
      placeRctPiece(cursor, piece) {
        rctBuildCalls.push({ cursor: { ...cursor }, piece });
        return {
          ok: true,
          nextCursor: { ...cursor, x: cursor.x + 1 },
          undoRecord: { id: rctBuildCalls.length, cursor: { ...cursor } },
        };
      },
      undoRctPiece(rec) {
        rctUndoCalls.push(rec);
        return { ok: true, cursor: rec.cursor };
      },
      validateBuildingPlacement(buildingId, x, y, rot) {
        const spec = CITY_BUILDING_BY_ID[buildingId] || CITY_BUILDINGS[0];
        const swap = rot === 1 && !!spec?.rotatable;
        return { ok: true, w: swap ? spec.h : spec.w, h: swap ? spec.w : spec.h, suitability: 'ideal' };
      },
      undoLastBuild() {
        const item = app.game.state.undoStack.pop();
        undoCalls.push(item);
        return item ? { ok: true, label: item.label || 'build' } : { ok: false, error: 'Nothing to undo' };
      },
    },
    exec() {},
    open(winId) { opened.push(winId); },
    toast(msg, tone) { toasts.push({ msg, tone }); },
    setTool(id) {
      if (id === 'query') app.tool = { id: 'query', label: 'Inspect' };
      else if (id === 'road') app.tool = app._road;
      else if (id === 'rail') app.tool = app._rail;
      else if (id === 'cityBuilding') app.tool = app._cityBuilding;
      else if (id === 'zone') app.tool = app._zone;
      else if (id === 'station') app.tool = app._station;
      else app.tool = { id, label: id === 'demolish' ? 'Bulldoze' : undefined };
    },
  };
  app._road = createRoadTool(app);
  app._rail = createRailTool(app);
  app._cityBuilding = createCityBuildingTool(app);
  app._zone = createZoneTool(app);
  app._station = createStationTool(app);
  return app;
}

const prevDoc = globalThis.document;
globalThis.document = {
  createElement: (tag) => makeMockEl(tag),
};

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok - ${name}`);
  } catch (err) {
    console.error(`  FAIL - ${name}`);
    throw err;
  }
}

try {
  console.log('toolActionBar.test.js');

  test('hides when no tool or query tool is active, shows for build tools', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    const bar = createToolActionBar(viewport, app);

    assert.equal(viewport.children.length, 1);
    assert.equal(bar.el.id, 'tool-action-bar');
    assert.equal(bar.el.getAttribute('role'), 'toolbar');
    assert.equal(bar.el.getAttribute('aria-label'), 'Active tool controls');
    assert.equal(bar.el.hidden, true);

    app.setTool('query');
    bar.update();
    assert.equal(bar.el.hidden, true);

    app.setTool('road');
    bar.update();
    assert.equal(bar.el.hidden, false);
    assert.equal(findBadge(bar.el)?.textContent, 'Road');

    app.setTool('query');
    bar.update();
    assert.equal(bar.el.hidden, true);

    bar.destroy();
    assert.equal(viewport.children.length, 0);
  });

  test('road tool shape and level pills update real createRoadTool options', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    app.setTool('road');
    const bar = createToolActionBar(viewport, app);

    // Defaults
    assert.equal(app.tool.getOptions().shape, 'L');
    assert.equal(app.tool.getOptions().level, 'normal');
    assert.equal(findButtonByAction(bar.el, 'shape:L')?.classList.contains('active'), true);
    assert.equal(findButtonByAction(bar.el, 'level:normal')?.classList.contains('active'), true);

    // Click shape pills
    findButtonByAction(bar.el, 'shape:diag').click();
    assert.equal(app.tool.getOptions().shape, 'diag');
    assert.equal(findButtonByAction(bar.el, 'shape:diag')?.classList.contains('active'), true);

    findButtonByAction(bar.el, 'shape:circle').click();
    assert.equal(app.tool.getOptions().shape, 'circle');
    assert.equal(findButtonByAction(bar.el, 'shape:circle')?.classList.contains('active'), true);

    findButtonByAction(bar.el, 'shape:L').click();
    assert.equal(app.tool.getOptions().shape, 'L');

    // Click level pills
    findButtonByAction(bar.el, 'level:tunnel').click();
    assert.equal(app.tool.getOptions().level, 'tunnel');
    assert.equal(findButtonByAction(bar.el, 'level:tunnel')?.classList.contains('active'), true);

    findButtonByAction(bar.el, 'level:bridge').click();
    assert.equal(app.tool.getOptions().level, 'bridge');
    assert.equal(findButtonByAction(bar.el, 'level:bridge')?.classList.contains('active'), true);

    findButtonByAction(bar.el, 'level:normal').click();
    assert.equal(app.tool.getOptions().level, 'normal');

    // Panel button opens roadBuilder
    findButtonByAction(bar.el, 'panel').click();
    assert.deepEqual(app.opened, ['roadBuilder']);

    bar.destroy();
  });

  test('rail tool updates shape/level options and opens railBuilder panel', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    app.setTool('rail');
    const bar = createToolActionBar(viewport, app);

    assert.equal(findBadge(bar.el)?.textContent, 'Rail');
    findButtonByAction(bar.el, 'shape:diag').click();
    assert.equal(app.tool.getOptions().shape, 'diag');

    findButtonByAction(bar.el, 'level:bridge').click();
    assert.equal(app.tool.getOptions().level, 'bridge');

    findButtonByAction(bar.el, 'panel').click();
    assert.deepEqual(app.opened, ['railBuilder']);

    bar.destroy();
  });

  test('RCT inline buttons appear only in curve mode and trigger rctBuild/rctRotate/rctUndo', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    app.setTool('road');
    const bar = createToolActionBar(viewport, app);

    // Not in curve mode initially
    assert.equal(findButtonByAction(bar.el, 'rct:build'), null);
    assert.equal(findButtonByAction(bar.el, 'rct:rotate'), null);
    assert.equal(findButtonByAction(bar.el, 'rct:undo'), null);

    // Switch to curve mode
    findButtonByAction(bar.el, 'shape:curve').click();
    assert.equal(app.tool.getOptions().shape, 'curve');

    const buildBtn = findButtonByAction(bar.el, 'rct:build');
    const rotBtn = findButtonByAction(bar.el, 'rct:rotate');
    const undoBtn = findButtonByAction(bar.el, 'rct:undo');
    assert.ok(buildBtn, 'Build button should appear in curve mode');
    assert.ok(rotBtn, 'Rotate button should appear in curve mode');
    assert.ok(undoBtn, 'Undo button should appear in curve mode');
    assert.equal(buildBtn.textContent, 'Build ↵');
    assert.equal(rotBtn.textContent, '↻');
    assert.equal(undoBtn.textContent, '⌫');

    // Place a start cursor on the road tool so rotate/build/undo operate on a live cursor
    app.tool.down({ x: 4, y: 4 });
    const dirBefore = app.tool.getOptions().rctCursor.dir;
    rotBtn.click();
    assert.equal(app.tool.getOptions().rctCursor.dir, (dirBefore + 1) % 4);

    buildBtn.click();
    assert.equal(app.rctBuildCalls.length, 1);

    undoBtn.click();
    assert.equal(app.rctUndoCalls.length, 1);

    // Switch away from curve mode -> RCT buttons vanish
    findButtonByAction(bar.el, 'shape:L').click();
    assert.equal(findButtonByAction(bar.el, 'rct:build'), null);

    bar.destroy();
  });

  test('cityBuilding mode shows building name + footprint, cycles ◀/▶, rotates, and opens Catalog', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    app.setTool('cityBuilding');
    const bar = createToolActionBar(viewport, app);

    const first = CITY_BUILDINGS[0];
    const second = CITY_BUILDINGS[1];
    const last = CITY_BUILDINGS[CITY_BUILDINGS.length - 1];

    assert.equal(bar.el.hidden, false);
    assert.equal(app.tool.getBuilding(), first.id);
    assert.equal(findBadge(bar.el)?.textContent, `${first.name} · ${first.w}×${first.h}`);

    // Memoization skips DOM rebuild when unchanged
    const initialBadge = findBadge(bar.el);
    bar.update();
    assert.strictEqual(findBadge(bar.el), initialBadge);

    // Cycle forward ▶
    const nextBtn = findButtonByAction(bar.el, 'building:next');
    assert.ok(nextBtn);
    assert.equal(nextBtn.textContent, '▶');
    nextBtn.click();
    assert.equal(app.tool.getBuilding(), second.id);
    assert.equal(findBadge(bar.el)?.textContent, `${second.name} · ${second.w}×${second.h}`);

    // Cycle backward ◀ back to first, then wrap to last
    findButtonByAction(bar.el, 'building:prev').click();
    assert.equal(app.tool.getBuilding(), first.id);
    findButtonByAction(bar.el, 'building:prev').click();
    assert.equal(app.tool.getBuilding(), last.id);
    assert.equal(findBadge(bar.el)?.textContent, `${last.name} · ${last.w}×${last.h}`);

    // Select a rotatable non-square building and test ↻ Rotate (R)
    const rotatable = CITY_BUILDINGS.find((b) => b.rotatable && b.w !== b.h);
    assert.ok(rotatable, 'Catalog should include a rotatable rectangular building');
    app.tool.setBuilding(rotatable.id);
    bar.update();
    assert.equal(findBadge(bar.el)?.textContent, `${rotatable.name} · ${rotatable.w}×${rotatable.h}`);

    const rotateBtn = findButtonByAction(bar.el, 'building:rotate');
    assert.ok(rotateBtn);
    assert.equal(rotateBtn.textContent, '↻ Rotate (R)');
    rotateBtn.click();
    assert.equal(app.tool.getRotation(), 1);
    assert.equal(findBadge(bar.el)?.textContent, `${rotatable.name} · ${rotatable.h}×${rotatable.w}`);

    findButtonByAction(bar.el, 'building:rotate').click();
    assert.equal(app.tool.getRotation(), 0);
    assert.equal(findBadge(bar.el)?.textContent, `${rotatable.name} · ${rotatable.w}×${rotatable.h}`);

    // Catalog button opens buildingCatalog
    const catalogBtn = findButtonByAction(bar.el, 'building:catalog');
    assert.ok(catalogBtn);
    assert.equal(catalogBtn.textContent, 'Catalog');
    catalogBtn.click();
    assert.deepEqual(app.opened, ['buildingCatalog']);

    // Done (Esc) exits to query and hides bar
    findButtonByAction(bar.el, 'done').click();
    assert.equal(app.tool.id, 'query');
    assert.equal(bar.el.hidden, true);

    bar.destroy();
  });

  test('zone mode switches R/C/I/Clear zones via 1-click segmented pills', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    app.setTool('zone');
    const bar = createToolActionBar(viewport, app);

    assert.equal(bar.el.hidden, false);
    assert.equal(findBadge(bar.el)?.textContent, 'Zone');
    assert.equal(app.tool.getZoneType(), 'R');
    assert.equal(findButtonByAction(bar.el, 'zone:R')?.classList.contains('active'), true);
    assert.equal(findButtonByAction(bar.el, 'zone:R')?.textContent, 'Residential (R)');
    assert.equal(findButtonByAction(bar.el, 'zone:C')?.textContent, 'Commercial (C)');
    assert.equal(findButtonByAction(bar.el, 'zone:I')?.textContent, 'Industrial (I)');
    assert.equal(findButtonByAction(bar.el, 'zone:clear')?.textContent, 'Clear');

    // Memoization skips DOM rebuild when unchanged
    const initialBadge = findBadge(bar.el);
    bar.update();
    assert.strictEqual(findBadge(bar.el), initialBadge);

    // Switch to Commercial (C)
    findButtonByAction(bar.el, 'zone:C').click();
    assert.equal(app.tool.getZoneType(), 'C');
    assert.equal(findButtonByAction(bar.el, 'zone:C')?.classList.contains('active'), true);
    assert.equal(findButtonByAction(bar.el, 'zone:R')?.classList.contains('active'), false);

    // Switch to Industrial (I)
    findButtonByAction(bar.el, 'zone:I').click();
    assert.equal(app.tool.getZoneType(), 'I');
    assert.equal(findButtonByAction(bar.el, 'zone:I')?.classList.contains('active'), true);

    // Switch to Clear (null)
    findButtonByAction(bar.el, 'zone:clear').click();
    assert.equal(app.tool.getZoneType(), null);
    assert.equal(findButtonByAction(bar.el, 'zone:clear')?.classList.contains('active'), true);

    // Switch back to Residential (R)
    findButtonByAction(bar.el, 'zone:R').click();
    assert.equal(app.tool.getZoneType(), 'R');
    assert.equal(findButtonByAction(bar.el, 'zone:R')?.classList.contains('active'), true);

    // Done (Esc) exits to query and hides bar
    findButtonByAction(bar.el, 'done').click();
    assert.equal(app.tool.id, 'query');
    assert.equal(bar.el.hidden, true);

    bar.destroy();
  });

  test('other build tools show label, conditional Undo button, and Done (Esc)', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    app.setTool('demolish');
    const bar = createToolActionBar(viewport, app);

    assert.equal(bar.el.hidden, false);
    assert.equal(findBadge(bar.el)?.textContent, 'Bulldoze');
    assert.equal(findButtonByAction(bar.el, 'undo'), null);
    assert.ok(findButtonByAction(bar.el, 'done'));

    // Add an undo entry -> Undo button appears
    app.game.state.undoStack.push({ label: 'Road segment' });
    bar.update();
    const undoBtn = findButtonByAction(bar.el, 'undo');
    assert.ok(undoBtn, 'Undo button should appear when undoStack is non-empty');

    // Clicking Undo invokes undoLastBuild and hides Undo once stack empties
    undoBtn.click();
    assert.equal(app.undoCalls.length, 1);
    assert.equal(findButtonByAction(bar.el, 'undo'), null);

    // Fallback camelCase humanization when tool.label is missing
    app.setTool('busStop');
    bar.update();
    assert.equal(findBadge(bar.el)?.textContent, 'Bus Stop');

    bar.destroy();
  });

  test('Done (Esc) switches back to query tool and hides bar', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    app.setTool('road');
    const bar = createToolActionBar(viewport, app);

    assert.equal(bar.el.hidden, false);
    const doneBtn = findButtonByAction(bar.el, 'done');
    assert.ok(doneBtn);
    assert.equal(doneBtn.textContent, 'Done (Esc)');

    doneBtn.click();
    assert.equal(app.tool.id, 'query');
    assert.equal(bar.el.hidden, true);

    bar.destroy();
  });

  test('update() is memoized and skips DOM rebuilds when state is unchanged', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    app.setTool('road');
    const bar = createToolActionBar(viewport, app);

    const firstBadge = findBadge(bar.el);
    bar.update();
    bar.update();
    bar.update();
    assert.strictEqual(findBadge(bar.el), firstBadge, 'DOM should not be rebuilt when signature is unchanged');

    bar.destroy();
  });

  test('rail station mode exposes platform styles, platform count, length, axis and level controls', () => {
    const viewport = makeMockEl('main');
    const app = createMockApp();
    app.game.state.date = { year: 1990 };
    app.setTool('station');
    const bar = createToolActionBar(viewport, app);

    assert.equal(bar.el.hidden, false);
    assert.equal(findBadge(bar.el)?.textContent, 'Station · 1×3');
    findButtonByAction(bar.el, 'station-style:shed').click();
    findButtonByAction(bar.el, 'station-platforms:inc').click();
    findButtonByAction(bar.el, 'station-length:inc').click();
    findButtonByAction(bar.el, 'station:axis').click();
    findButtonByAction(bar.el, 'station:level').click();
    const opts = app._station.getOptions();
    assert.equal(opts.style, 'shed');
    assert.equal(opts.platforms, 2);
    assert.equal(opts.length, 4);
    assert.equal(opts.axis, 'y');
    assert.equal(opts.levelGround, true);
    assert.equal(findBadge(bar.el)?.textContent, 'Station · 2×4');

    bar.destroy();
  });

  console.log(`All ${passed} tests passed.`);
} finally {
  globalThis.document = prevDoc;
}

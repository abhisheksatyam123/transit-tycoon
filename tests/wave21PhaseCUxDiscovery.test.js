/**
 * Wave 21 Phase C UX Discovery tests:
 * - Toolbar entries & icons for `utility_link` and `conduit`
 * - Hotkey registration & non-WASD bindings
 * - `utilityLink` tool `R` key (never `D`) + helpers
 * - `conduit` tool `R` remove mode calling `app.game.removeFactoryConduit({ x, y })` + helpers
 * - Command palette indexing `utility_link`, `conduit`, and all 6 utility lenses (`power`..`heating`)
 * - Contextual `toolActionBar` rendering & clicking pills for `utility_link` and `conduit`
 */
import { describe, test, expect } from 'bun:test';
import { icon } from '../js/ui/icons.js';
import { TOOL_BUTTONS, TOOL_SECTIONS, TOOL_GROUPS } from '../js/ui/toolbar.js';
import { createToolActionBar } from '../js/ui/toolActionBar.js';
import { HOTKEY_ACTIONS, READ_ONLY_HOTKEYS, RESERVED_KEYS, bindProblem, defaultKeys } from '../js/ui/hotkeys.js';
import { collectCommandPaletteItems, filterCommandItems } from '../js/ui/commandPalette.js';
import { createUtilityLinkTool } from '../js/ui/tools/utilityLink.js';
import { createConduitTool } from '../js/ui/tools/conduit.js';

/** Minimal DOM mock for headless icon + toolActionBar rendering tests. */
function makeMockDocument() {
  const makeNode = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const node = {
      tagName: tag.toUpperCase(),
      id: '',
      type: '',
      textContent: '',
      innerHTML: '',
      hidden: false,
      children: [],
      parentNode: null,
      get firstChild() { return this.children[0] || null; },
      get className() { return [...classes].join(' '); },
      set className(v) {
        classes.clear();
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c);
      },
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c),
        toggle: (c, force) => (force === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (force ? classes.add(c) : classes.delete(c))),
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      appendChild(ch) {
        ch.parentNode = node;
        node.children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const i = node.children.indexOf(ch);
        if (i >= 0) {
          node.children.splice(i, 1);
          ch.parentNode = null;
        }
        return ch;
      },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      click() {
        for (const fn of listeners.get('click') || []) fn({ stopPropagation() {} });
      },
    };
    return node;
  };
  return {
    createElement: (tag) => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
  };
}

function findButtons(root, out = []) {
  if (!root) return out;
  if (root.tagName === 'BUTTON') out.push(root);
  for (const ch of root.children || []) findButtons(ch, out);
  return out;
}

describe('Wave 21 Phase C — Icons & Toolbar Discovery', () => {
  test('icons.js provides distinct SVG icons for utility_link and conduit', () => {
    const prevDoc = globalThis.document;
    globalThis.document = makeMockDocument();
    try {
      const q = icon('query').innerHTML;
      const ul = icon('utility_link').innerHTML;
      const cd = icon('conduit').innerHTML;
      expect(ul.length).toBeGreaterThan(10);
      expect(cd.length).toBeGreaterThan(10);
      expect(ul).not.toBe(q);
      expect(cd).not.toBe(q);
      expect(ul).not.toBe(cd);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  test('toolbar registers utility_link and conduit in TOOL_BUTTONS, TOOL_SECTIONS, and TOOL_GROUPS', () => {
    const byId = new Map(TOOL_BUTTONS.map((t) => [t[0], t]));
    expect(byId.get('utility_link')?.slice(0, 3)).toEqual(['utility_link', 'Utility Corridor', 'utility_link']);
    expect(byId.get('conduit')?.slice(0, 3)).toEqual(['conduit', 'Factory Conduit', 'conduit']);

    const landscapeSectionIds = TOOL_SECTIONS.landscape.flatMap((s) => s[1]);
    expect(landscapeSectionIds).toContain('utility_link');
    expect(landscapeSectionIds).toContain('conduit');

    const landscapeGroup = TOOL_GROUPS.find((g) => g[0] === 'landscape');
    expect(landscapeGroup).toBeDefined();
    expect(landscapeGroup[3]).toContain('utility_link');
    expect(landscapeGroup[3]).toContain('conduit');
  });
});

describe('Wave 21 Phase C — Hotkeys', () => {
  test('HOTKEY_ACTIONS registers non-conflicting non-WASD keys for utility_link and conduit', () => {
    const keys = defaultKeys();
    const ulKey = keys['tool:utility_link'];
    const cdKey = keys['tool:conduit'];
    expect(typeof ulKey).toBe('string');
    expect(ulKey.length).toBe(1);
    expect(typeof cdKey).toBe('string');
    expect(cdKey.length).toBe(1);
    expect(ulKey).not.toBe(cdKey);
    expect(bindProblem(ulKey)).toBeNull();
    expect(bindProblem(cdKey)).toBeNull();
    expect(RESERVED_KEYS).not.toContain(ulKey);
    expect(RESERVED_KEYS).not.toContain(cdKey);

    // Ensure no duplicate default keys across the entire table
    const allKeys = HOTKEY_ACTIONS.map((a) => a.key);
    expect(new Set(allKeys).size).toBe(allKeys.length);
  });

  test('READ_ONLY_HOTKEYS documents X (cycle type) and R (toggle remove mode)', () => {
    const hasCycleX = READ_ONLY_HOTKEYS.some((h) => /utility|conduit/i.test(h.label) && /X/.test(h.keys));
    const hasRemoveR = READ_ONLY_HOTKEYS.some((h) => /utility|conduit/i.test(h.label) && /R/.test(h.keys));
    expect(hasCycleX).toBe(true);
    expect(hasRemoveR).toBe(true);
  });
});

describe('Wave 21 Phase C — utilityLink Tool', () => {
  test('toggles removeMode on R (not D so WASD pan is preserved) and exposes kind/removeMode helpers', () => {
    const toasts = [];
    const app = {
      game: { state: { width: 16, height: 16, tiles: [] } },
      renderer: { ghost: null, view: {}, overlay: {} },
      ui: { updateHint() {} },
      toast(msg) { toasts.push(msg); },
    };
    const tool = createUtilityLinkTool(app);
    expect(tool.id).toBe('utility_link');
    expect(tool.kind).toBe('power_line');
    expect(tool.removeMode).toBe(false);

    // D must NOT toggle removeMode or swallow camera pan
    expect(tool.key({ key: 'd' })).toBe(false);
    expect(tool.key({ key: 'D' })).toBe(false);
    expect(tool.removeMode).toBe(false);

    // R toggles removeMode
    expect(tool.key({ key: 'r' })).toBe(true);
    expect(tool.removeMode).toBe(true);
    expect(tool.key({ key: 'R' })).toBe(true);
    expect(tool.removeMode).toBe(false);

    // X cycles kinds
    expect(tool.key({ key: 'x' })).toBe(true);
    expect(tool.kind).toBe('water_pipe');
    expect(tool.key({ key: 'X' })).toBe(true);
    expect(tool.kind).toBe('heating_pipe');

    // Programmatic setters for toolActionBar
    tool.setKind('power_line');
    expect(tool.kind).toBe('power_line');
    tool.setRemoveMode(true);
    expect(tool.removeMode).toBe(true);
    expect(tool.getOptions()).toEqual({ kind: 'power_line', removeMode: true });
    expect(toasts.length).toBeGreaterThanOrEqual(4);
  });
});

describe('Wave 21 Phase C — conduit Tool', () => {
  test('supports R removeMode calling app.game.removeFactoryConduit({ x, y }) and exposes kind/removeMode helpers', () => {
    const removedArgs = [];
    const execCalls = [];
    const app = {
      game: {
        state: { cityBuildings: [], factoryConduits: { links: [] } },
        removeFactoryConduit(pos, opts) {
          if (!opts?.dryRun) removedArgs.push(pos);
          return { ok: true };
        },
      },
      renderer: { overlay: {} },
      ui: { updateHint() {} },
      toast() {},
      exec(res, meta) { execCalls.push({ res, meta }); },
    };
    const tool = createConduitTool(app);
    expect(tool.id).toBe('conduit');
    expect(tool.kind).toBe('conveyor');
    expect(tool.removeMode).toBe(false);

    // X toggles conveyor <-> pipeline
    expect(tool.key({ key: 'x' })).toBe(true);
    expect(tool.kind).toBe('pipeline');

    // R toggles removeMode
    expect(tool.key({ key: 'r' })).toBe(true);
    expect(tool.removeMode).toBe(true);

    // Click in removeMode invokes app.game.removeFactoryConduit({ x, y })
    tool.down({ x: 7, y: 11 });
    expect(removedArgs).toEqual([{ x: 7, y: 11 }]);
    expect(execCalls.length).toBe(1);
    expect(execCalls[0].meta).toEqual({ x: 7, y: 11, sound: 'demolish' });

    // Programmatic setters for toolActionBar
    tool.setKind('conveyor');
    tool.setRemoveMode(false);
    expect(tool.kind).toBe('conveyor');
    expect(tool.removeMode).toBe(false);
    expect(tool.getOptions()).toEqual({ kind: 'conveyor', removeMode: false });
  });
});

describe('Wave 21 Phase C — Command Palette Indexing', () => {
  test('indexes utility_link, conduit, and all 6 utility lenses including Heating Lens (Alt+6)', () => {
    const selectedTools = [];
    const app = {
      tool: { id: 'query' },
      renderer: { overlay: {} },
      setTool(id) {
        selectedTools.push(id);
        this.tool = { id };
      },
      game: { state: { towns: [], stations: [] } },
    };

    const items = collectCommandPaletteItems(app);
    const byId = new Map(items.map((it) => [it.id, it]));

    expect(byId.has('tool:utility_link')).toBe(true);
    expect(byId.has('tool:conduit')).toBe(true);

    byId.get('tool:utility_link').run();
    byId.get('tool:conduit').run();
    expect(selectedTools).toEqual(['utility_link', 'conduit']);

    // All 6 utility lenses indexed
    for (const lens of ['power', 'water', 'storage', 'workforce', 'deposits', 'heating']) {
      expect(byId.has(`utilityLens:${lens}`)).toBe(true);
    }

    // Heating Lens (Alt+6) searchable and toggles overlay via toggleUtilityOverlay
    const heatingMatches = filterCommandItems(items, 'heating lens');
    expect(heatingMatches.length).toBeGreaterThan(0);
    const heatingItem = byId.get('utilityLens:heating');
    expect(heatingItem.title).toBe('Heating Lens (Alt+6)');
    heatingItem.run();
    expect(app.renderer.overlay.utility).toBe('heating');
    heatingItem.run();
    expect(app.renderer.overlay.utility).toBe(false);
  });
});

describe('Wave 21 Phase C — Contextual Tool Action Bar', () => {
  test('renders Power/Water/Heating + Build/Remove pills for utility_link and updates tool state on click', () => {
    const prevDoc = globalThis.document;
    globalThis.document = makeMockDocument();
    try {
      const viewport = globalThis.document.createElement('div');
      const app = {
        game: { state: { width: 16, height: 16, tiles: [] } },
        renderer: { ghost: null, view: {}, overlay: {} },
        ui: { updateHint() {} },
        toast() {},
        setTool() {},
      };
      const tool = createUtilityLinkTool(app);
      app.tool = tool;

      const bar = createToolActionBar(viewport, app);
      expect(bar.el.hidden).toBe(false);

      const btns = findButtons(bar.el);
      const labels = btns.map((b) => b.textContent);
      expect(labels).toContain('Power Line');
      expect(labels).toContain('Water Pipe');
      expect(labels).toContain('Heating Pipe');
      expect(labels).toContain('Build');
      expect(labels).toContain('Remove (R)');

      btns.find((b) => b.textContent === 'Heating Pipe').click();
      expect(tool.kind).toBe('heating_pipe');

      const btnsAfterKind = findButtons(bar.el);
      btnsAfterKind.find((b) => b.textContent === 'Remove (R)').click();
      expect(tool.removeMode).toBe(true);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  test('renders Conveyor/Pipeline + Build/Remove pills for conduit and updates tool state on click', () => {
    const prevDoc = globalThis.document;
    globalThis.document = makeMockDocument();
    try {
      const viewport = globalThis.document.createElement('div');
      const app = {
        game: { state: { cityBuildings: [], factoryConduits: { links: [] } } },
        renderer: { overlay: {} },
        ui: { updateHint() {} },
        toast() {},
        setTool() {},
      };
      const tool = createConduitTool(app);
      app.tool = tool;

      const bar = createToolActionBar(viewport, app);
      expect(bar.el.hidden).toBe(false);

      const btns = findButtons(bar.el);
      const labels = btns.map((b) => b.textContent);
      expect(labels).toContain('Conveyor');
      expect(labels).toContain('Pipeline');
      expect(labels).toContain('Build');
      expect(labels).toContain('Remove (R)');

      btns.find((b) => b.textContent === 'Pipeline').click();
      expect(tool.kind).toBe('pipeline');

      const btnsAfterKind = findButtons(bar.el);
      btnsAfterKind.find((b) => b.textContent === 'Remove (R)').click();
      expect(tool.removeMode).toBe(true);
    } finally {
      globalThis.document = prevDoc;
    }
  });
});

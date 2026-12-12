/**
 * Unit tests for Route Loop, Orders Loop, Platform Stop Alignment, and Station Footprint SVG diagrams
 * (Track 2 of UI Visual & Diagrammatic Enhancement).
 */
import { describe, test, expect } from 'bun:test';
import { buildRouteLoopSvg, openRouteWizard } from '../js/ui/windows/routeWizard.js';
import { buildOrdersLoopSvg } from '../js/ui/windows/orders.js';
import { platformStopAlignSvg } from '../js/ui/windows/ordersCard.js';
import { buildStationFootprintSvg, createToolActionBar } from '../js/ui/toolActionBar.js';
import { flatGame } from './helpers.js';

function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const listeners = {};
  const node = {
    tagName: tag.toUpperCase(),
    id: '',
    type: '',
    title: '',
    textContent: '',
    innerHTML: '',
    value: '',
    disabled: false,
    hidden: false,
    style: {},
    dataset: {},
    parentNode: null,
    children,
    get firstChild() { return children[0] || null; },
    get options() { return children.filter((c) => c.tagName === 'OPTION'); },
    get className() { return [...classes].join(' '); },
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
      if (node.disabled) return;
      for (const fn of (listeners.click || []).slice()) fn({ target: node, stopPropagation() {}, preventDefault() {} });
    },
    appendChild(ch) {
      if (ch && typeof ch === 'object') {
        ch.parentNode = node;
        children.push(ch);
      }
      return ch;
    },
    append(...items) {
      for (const it of items) node.appendChild(it);
    },
    removeChild(ch) {
      const i = children.indexOf(ch);
      if (i >= 0) {
        children.splice(i, 1);
        if (ch && typeof ch === 'object') ch.parentNode = null;
      }
      return ch;
    },
  };
  if (globalThis.Node) Object.setPrototypeOf(node, globalThis.Node.prototype);
  return node;
}

function findNode(root, predicate) {
  if (!root || typeof root !== 'object') return null;
  if (predicate(root)) return root;
  for (const ch of root.children || []) {
    const hit = findNode(ch, predicate);
    if (hit) return hit;
  }
  return null;
}

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  globalThis.Node = class MockNode {};
  globalThis.document = {
    createElement: (tag) => makeMockEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    body: makeMockEl('body'),
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

describe('buildRouteLoopSvg', () => {
  test('renders placeholder SVG when no stops are selected', () => {
    const svg = buildRouteLoopSvg({ depotName: 'North Depot', stops: [], mode: 'road' });
    expect(svg).toContain('<svg');
    expect(svg).toContain('ui-route-loop-svg');
    expect(svg).toContain('data-mode="road"');
    expect(svg).toContain('North Depot');
    expect(svg).toContain('Select 2+ stops');
  });

  test('renders depot, numbered stop nodes, edge tile distances, and dashed return leg', () => {
    const svg = buildRouteLoopSvg({
      depotName: 'Central Rail Depot',
      mode: 'rail',
      stops: [
        { name: 'Coal Mine North', x: 10, y: 10 },
        { name: 'Power Plant East', x: 28, y: 14 },
        { name: 'Steel Mill', x: 20, y: 26 },
      ],
    });
    expect(svg).toContain('data-mode="rail"');
    expect(svg).toContain('DEPOT');
    expect(svg).toContain('route-stop-node');
    expect(svg).toContain('data-stop-index="0"');
    expect(svg).toContain('data-stop-index="1"');
    expect(svg).toContain('data-stop-index="2"');
    // Manhattan distances: (10,10)->(28,14) = 22t, (28,14)->(20,26) = 20t, return (20,26)->(10,10) = 26t
    expect(svg).toContain('>22t<');
    expect(svg).toContain('>20t<');
    expect(svg).toContain('route-return-leg');
    expect(svg).toContain('stroke-dasharray="4 3"');
    expect(svg).toContain('return 26t');
  });

  test('escapes special XML characters in depot and station names', () => {
    const svg = buildRouteLoopSvg({
      depotName: 'A & B <Depot>',
      stops: [{ name: 'St. "Alpha" & Co', x: 1, y: 1 }],
      mode: 'road',
    });
    expect(svg).toContain('A &amp; B');
    expect(svg).toContain('&lt;Depot&gt;');
    expect(svg).not.toContain('<Depot>');
  });
});

describe('buildOrdersLoopSvg', () => {
  test('renders empty placeholder when orders list is empty', () => {
    const svg = buildOrdersLoopSvg([], -1);
    expect(svg).toContain('ui-orders-loop-svg');
    expect(svg).toContain('No orders assigned');
  });

  test('renders numbered stops, depot badges, and highlights active leg', () => {
    const orders = [
      { stationId: 1, name: 'Northwood' },
      { stationId: 2, name: 'Southport' },
      { depotId: 5, name: 'South Depot' },
    ];
    const svg = buildOrdersLoopSvg(orders, 1);
    expect(svg).toContain('data-active-index="1"');
    expect(svg).toContain('class="orders-node active" data-order-index="1"');
    expect(svg).toContain('class="orders-leg active" data-from="0" data-to="1"');
    expect(svg).toContain('orders-depot-badge');
    expect(svg).toContain('>D3<');

    // Active index 0 highlights the return loop leg
    const svgWrap = buildOrdersLoopSvg(orders, 0);
    expect(svgWrap).toContain('orders-return-leg active');
  });

  test('renders curved dashed jump arcs for conditional orders', () => {
    const orders = [
      { stationId: 1, name: 'Mine' },
      { stationId: 2, name: 'Factory' },
      { cond: { v: 'load', cmp: '<', val: 50, to: 0 } },
      { cond: { v: 'service', cmp: '==', val: 1, to: 3 } },
    ];
    const svg = buildOrdersLoopSvg(orders, 2);
    expect(svg).toContain('class="orders-jump-arc" data-from="2" data-to="0"');
    expect(svg).toContain('stroke-dasharray="3 2"');
    expect(svg).toContain('class="orders-jump-arc" data-from="3" data-to="3"');
    expect(svg).toContain('orders-node active cond');
  });
});

describe('platformStopAlignSvg', () => {
  test('renders 68x18 schematic with distinct train positions for near, middle, and far', () => {
    const nearSvg = platformStopAlignSvg('near');
    const midSvg = platformStopAlignSvg('middle');
    const farSvg = platformStopAlignSvg('far');

    for (const s of [nearSvg, midSvg, farSvg]) {
      expect(s).toContain('viewBox="0 0 68 18"');
      expect(s).toContain('width="68" height="18"');
      expect(s).toContain('platform-train-bar');
    }

    const extractX = (svg) => {
      const m = svg.match(/class="platform-train-bar" x="(\d+(?:\.\d+)?)"/);
      return m ? Number(m[1]) : NaN;
    };
    const xNear = extractX(nearSvg);
    const xMid = extractX(midSvg);
    const xFar = extractX(farSvg);
    expect(xNear).toBeLessThan(xMid);
    expect(xMid).toBeLessThan(xFar);
    expect(nearSvg).toContain('data-stop-loc="near"');
    expect(midSvg).toContain('data-stop-loc="middle"');
    expect(farSvg).toContain('data-stop-loc="far"');
  });

  test('defaults unknown stop location to far', () => {
    const svg = platformStopAlignSvg('unknown');
    expect(svg).toContain('data-stop-loc="far"');
  });
});

describe('buildStationFootprintSvg', () => {
  test('renders platforms x length grid along axis X with horizontal rails and canopies', () => {
    const svg = buildStationFootprintSvg(2, 4, 'x');
    expect(svg).toContain('ui-station-blueprint-svg');
    expect(svg).toContain('data-platforms="2"');
    expect(svg).toContain('data-length="4"');
    expect(svg).toContain('data-axis="x"');

    const canopies = svg.match(/class="station-canopy"/g) || [];
    const rails = svg.match(/class="station-rail"/g) || [];
    const divs = svg.match(/class="station-cell-div"/g) || [];
    expect(canopies.length).toBe(2);
    expect(rails.length).toBe(4); // 2 rails per platform
    expect(divs.length).toBe(3); // length - 1 tile dividers

    // Horizontal rails have y1 === y2
    const railMatch = svg.match(/class="station-rail" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/);
    expect(railMatch).not.toBeNull();
    expect(railMatch[2]).toBe(railMatch[4]);
    expect(railMatch[1]).not.toBe(railMatch[3]);
  });

  test('rotates grid along axis Y with vertical rails', () => {
    const svg = buildStationFootprintSvg(3, 5, 'y');
    expect(svg).toContain('data-platforms="3"');
    expect(svg).toContain('data-length="5"');
    expect(svg).toContain('data-axis="y"');

    const canopies = svg.match(/class="station-canopy"/g) || [];
    const rails = svg.match(/class="station-rail"/g) || [];
    const divs = svg.match(/class="station-cell-div"/g) || [];
    expect(canopies.length).toBe(3);
    expect(rails.length).toBe(6);
    expect(divs.length).toBe(4);

    // Vertical rails have x1 === x2
    const railMatch = svg.match(/class="station-rail" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/);
    expect(railMatch).not.toBeNull();
    expect(railMatch[1]).toBe(railMatch[3]);
    expect(railMatch[2]).not.toBe(railMatch[4]);
  });

  test('clamps out-of-range platform and length values', () => {
    const svg = buildStationFootprintSvg(20, 0, 'X');
    expect(svg).toContain('data-platforms="6"');
    expect(svg).toContain('data-length="3"'); // 0 falls back to default 3
    expect(svg).toContain('data-axis="x"');

    const svgMax = buildStationFootprintSvg(-2, 99, 'y');
    expect(svgMax).toContain('data-platforms="1"');
    expect(svgMax).toContain('data-length="10"');
    expect(svgMax).toContain('data-axis="y"');
  });
});

describe('Live UI DOM mounting', () => {
  test('Route Wizard mounts live .ui-route-diagram, vehicle SVG, and waiting cargo badges', () => {
    withMockDom(() => {
      const game = flatGame(505);
      expect(game.buildRoad(10, 20, 32, 20).ok).toBe(true);
      expect(game.buildRoadStop(12, 20, 'bus').ok).toBe(true);
      expect(game.buildRoadStop(30, 20, 'bus').ok).toBe(true);
      expect(game.buildDepot(20, 21, 'road', 1).ok).toBe(true);
      const [stA, stB] = game.state.stations.slice(-2);
      stA.cargo = { PASS: [{ amount: 30, origin: stA.id }] };

      const app = {
        game,
        exec(res) { return !!(res && res.ok); },
        toast() {},
        open() {},
        setTool() {},
        wm: {
          open(id, opts) {
            const body = makeMockEl('div');
            const win = { id, body, close() {}, setTitle() {} };
            win.refresh = opts.build(body, win);
            return win;
          },
        },
      };

      const win = openRouteWizard(app);
      const diagram = findNode(win.body, (n) => n.getAttribute?.('data-rw') === 'route-diagram');
      expect(diagram).not.toBeNull();
      expect(diagram.innerHTML).toContain('ui-route-loop-svg');
      expect(diagram.innerHTML).toContain('Select 2+ stops');

      // Add 2 stops -> diagram updates with return leg & cargo badges appear
      findNode(win.body, (n) => n.getAttribute?.('data-rw-add') === String(stA.id)).click();
      findNode(win.body, (n) => n.getAttribute?.('data-rw-add') === String(stB.id)).click();
      expect(diagram.innerHTML).toContain('route-return-leg');
      expect(diagram.innerHTML).toContain('>18t<');

      const vehSvg = findNode(win.body, (n) => n.getAttribute?.('data-rw') === 'vehicle-svg');
      expect(vehSvg).not.toBeNull();
      expect(vehSvg.innerHTML).toContain('ui-veh-svg');

      const passBadge = findNode(win.body, (n) => n.getAttribute?.('data-rw-cargo') === 'PASS');
      expect(passBadge).not.toBeNull();
    });
  });

  test('Tool Action Bar renders shape/level SVG glyphs and rail station blueprint SVG', () => {
    withMockDom(() => {
      const viewport = makeMockEl('main');
      let shape = 'L';
      let level = 'normal';
      const roadTool = {
        id: 'road',
        getOptions: () => ({ shape, level }),
        setOption: (k, v) => { if (k === 'shape') shape = v; if (k === 'level') level = v; },
      };
      let stOpts = { platforms: 2, length: 5, axis: 'x', style: 'standard', levelGround: false };
      const stationTool = {
        id: 'station',
        getOptions: () => stOpts,
        setOption: (k, v) => { stOpts = { ...stOpts, [k]: v }; },
      };

      const app = { tool: roadTool, setTool() {}, open() {} };
      const bar = createToolActionBar(viewport, app);

      const straightBtn = findNode(bar.el, (n) => n.getAttribute?.('data-action') === 'shape:L');
      const bridgeBtn = findNode(bar.el, (n) => n.getAttribute?.('data-action') === 'level:bridge');
      expect(straightBtn).not.toBeNull();
      expect(bridgeBtn).not.toBeNull();
      expect(findNode(straightBtn, (n) => n.classList?.contains('ui-chip-svg'))?.innerHTML).toContain('<svg');
      expect(findNode(bridgeBtn, (n) => n.classList?.contains('ui-chip-svg'))?.innerHTML).toContain('<svg');

      // Switch to station tool -> station blueprint SVG appears and updates on axis toggle
      app.tool = stationTool;
      bar.update();
      const bp = findNode(bar.el, (n) => n.getAttribute?.('data-station-blueprint') === '2x5:x');
      expect(bp).not.toBeNull();
      expect(bp.innerHTML).toContain('ui-station-blueprint-svg');
      expect(bp.innerHTML).toContain('data-axis="x"');

      findNode(bar.el, (n) => n.getAttribute?.('data-action') === 'station:axis').click();
      const bpY = findNode(bar.el, (n) => n.getAttribute?.('data-station-blueprint') === '2x5:y');
      expect(bpY).not.toBeNull();
      expect(bpY.innerHTML).toContain('data-axis="y"');

      bar.destroy();
    });
  });
});

import { describe, test, expect } from 'bun:test';
import {
  ROAD_TYPES,
  WORKFORCE_ROAD_TIERS,
  isSingleCarriagewayMode,
} from '../js/config/roadTypes.js';
import { openRoadBuilder } from '../js/ui/windows/roadBuilder.js';
import { createRoadTool } from '../js/ui/tools/road.js';
import {
  PRIMITIVE_VEHICLE_IDS,
  isPrimitiveVehicle,
  primitiveVehicleSvg,
  vehicleSprite,
} from '../js/renderer/sprites/vehicles.js';
import { flatGame } from './helpers.js';

class FakeNode {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.className = '';
    this.attrs = {};
    this.listeners = {};
    this._text = '';
    this._html = '';
    this.title = '';
    this.disabled = false;
    this.hidden = false;
    this.checked = false;
    const self = this;
    this.classList = {
      contains: (c) => self.className.split(/\s+/).includes(c),
      add(...cs) { for (const c of cs) if (c && !self.classList.contains(c)) self.className = (self.className + ' ' + c).trim(); },
      remove(...cs) { self.className = self.className.split(/\s+/).filter((x) => !cs.includes(x)).join(' '); },
      toggle(c, on) { const v = on === undefined ? !self.classList.contains(c) : !!on; if (v) self.classList.add(c); else self.classList.remove(c); },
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
  append(...items) {
    for (const it of items) {
      if (it && typeof it === 'object') this.appendChild(it);
      else if (it !== null && it !== undefined && it !== false) this.appendChild(makeText(it));
    }
  }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); this[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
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

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  globalThis.Node = FakeNode;
  globalThis.document = {
    createElement: (t) => new FakeNode(t),
    createTextNode: (t) => makeText(t),
    getElementById: () => null,
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

function makeMockCanvasDoc() {
  const draws = [];
  const makeCtx = () => ({
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'round',
    lineCap: 'round',
    scale() {},
    translate() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() { draws.push({ op: 'fill', style: this.fillStyle }); },
    stroke() { draws.push({ op: 'stroke', style: this.strokeStyle }); },
    drawImage() {},
  });
  return {
    draws,
    doc: {
      createElement(tag) {
        if (tag === 'canvas') {
          const ctx = makeCtx();
          return { width: 0, height: 0, getContext: () => ctx };
        }
        return new FakeNode(tag);
      },
      createTextNode: (t) => makeText(t),
      getElementById: () => null,
    },
  };
}

describe('WORKFORCE_ROAD_TIERS & isSingleCarriagewayMode', () => {
  test('WORKFORCE_ROAD_TIERS is frozen with 3 single-carriageway 2-lane tiers', () => {
    expect(Object.isFrozen(WORKFORCE_ROAD_TIERS)).toBe(true);
    expect(WORKFORCE_ROAD_TIERS.length).toBe(3);

    const [dirt, gravel, asphalt] = WORKFORCE_ROAD_TIERS;
    expect(dirt.id).toBe('dirt');
    expect(dirt.speed).toBe(25);
    expect(dirt.buildDays).toBe(2);

    expect(gravel.id).toBe('gravel');
    expect(gravel.speed).toBe(50);
    expect(gravel.buildDays).toBe(5);

    expect(asphalt.id).toBe('asphalt');
    expect(asphalt.speed).toBe(80);
    expect(asphalt.buildDays).toBe(10);

    for (const tier of WORKFORCE_ROAD_TIERS) {
      expect(Object.isFrozen(tier)).toBe(true);
      expect(tier.lanes).toBe(2);
      expect(tier.lanesFwd).toBe(1);
      expect(tier.lanesBack).toBe(1);
    }

    // Existing ROAD_TYPES remain intact for classic games
    expect(ROAD_TYPES.map((r) => r.id)).toEqual(['street', 'oneway', 'avenue', 'boulevard', 'highway']);
  });

  test('isSingleCarriagewayMode detects workforce economy and 10k-year history modes', () => {
    expect(isSingleCarriagewayMode(null)).toBe(false);
    expect(isSingleCarriagewayMode(undefined)).toBe(false);
    expect(isSingleCarriagewayMode({})).toBe(false);
    expect(isSingleCarriagewayMode({ settings: { economyMode: 'classic' } })).toBe(false);
    expect(isSingleCarriagewayMode({ history10k: { enabled: false } })).toBe(false);

    expect(isSingleCarriagewayMode({ settings: { economyMode: 'workforce' } })).toBe(true);
    expect(isSingleCarriagewayMode({ history10k: { enabled: true } })).toBe(true);
    expect(isSingleCarriagewayMode({ settings: { economyMode: 'workforce' }, history10k: { enabled: true } })).toBe(true);
  });
});

describe('Road Builder single-carriageway UI', () => {
  function openBuilderForGame(g) {
    const picked = [];
    const app = {
      game: g,
      renderer: { overlay: {} },
      ui: { updateHint() {}, refreshToolbar() {} },
      toast() {},
      tool: null,
      tools: {},
      setTool(id) { app.tool = app.tools[id] || null; },
      wm: {
        open(id, spec) {
          const body = new FakeNode('div');
          const update = spec.build(body, {});
          return { id, body, update };
        },
      },
    };
    const roadTool = createRoadTool(app);
    const origSetOption = roadTool.setOption.bind(roadTool);
    roadTool.setOption = (k, v) => {
      picked.push([k, v]);
      origSetOption(k, v);
    };
    app.tools.road = roadTool;
    app.road = roadTool;
    app.tool = roadTool;
    const win = openRoadBuilder(app);
    return { app, win, picked };
  }

  test('classic mode shows only the 2 player road types (2-lane & 4-lane) and hides lanes/surface tiers', () => {
    withMockDom(() => {
      const g = flatGame();
      const { win } = openBuilderForGame(g);
      win.update();

      for (const rid of ['street', 'avenue']) {
        const card = findAll(win.body, (n) => n.dataset?.roadType === rid)[0];
        expect(card).toBeDefined();
        expect(card.hidden).toBe(false);
        expect(card.classList.contains('rb-hidden')).toBe(false);
      }
      for (const rid of ['oneway', 'boulevard', 'highway']) {
        const card = findAll(win.body, (n) => n.dataset?.roadType === rid)[0];
        expect(card).toBeDefined();
        expect(card.hidden).toBe(true);
        expect(card.classList.contains('rb-hidden')).toBe(true);
      }
      const lanesMode = findAll(win.body, (n) => n.dataset?.mode === 'lanes')[0];
      expect(lanesMode.hidden).toBe(true);

      const tierBox = findAll(win.body, (n) => n.dataset?.roadSurfaceTiers === '1')[0];
      expect(tierBox).toBeDefined();
      expect(tierBox.hidden).toBe(true);
      expect(tierBox.classList.contains('rb-hidden')).toBe(true);
    });
  });

  test('workforce & history10k modes hide multi-lane cards/lane tools and show 3 surface tiers', () => {
    withMockDom(() => {
      for (const modeSetup of [
        (g) => { g.state.settings = { ...(g.state.settings || {}), economyMode: 'workforce' }; },
        (g) => { g.state.history10k = { enabled: true, roadTier: 'gravel' }; },
      ]) {
        const g = flatGame();
        modeSetup(g);
        const { win, picked } = openBuilderForGame(g);
        win.update();

        // Single-carriageway 2-lane road stays visible
        const streetCard = findAll(win.body, (n) => n.dataset?.roadType === 'street')[0];
        expect(streetCard).toBeDefined();
        expect(streetCard.hidden).toBe(false);
        expect(streetCard.classList.contains('rb-hidden')).toBe(false);

        // Multi-lane & removed roads are hidden
        for (const rid of ['oneway', 'avenue', 'boulevard', 'highway']) {
          const card = findAll(win.body, (n) => n.dataset?.roadType === rid)[0];
          expect(card).toBeDefined();
          expect(card.hidden).toBe(true);
          expect(card.classList.contains('rb-hidden')).toBe(true);
        }

        // Lanes mode and +1/-1 lane buttons are hidden
        const lanesMode = findAll(win.body, (n) => n.dataset?.mode === 'lanes')[0];
        expect(lanesMode.hidden).toBe(true);
        expect(lanesMode.classList.contains('rb-hidden')).toBe(true);
        for (const laneTool of ['addLane', 'removeLane']) {
          const btn = findAll(win.body, (n) => n.dataset?.lane === laneTool)[0];
          expect(btn).toBeDefined();
          expect(btn.hidden).toBe(true);
        }

        // Road Surface Tier selector & readout are visible
        const tierBox = findAll(win.body, (n) => n.dataset?.roadSurfaceTiers === '1')[0];
        expect(tierBox).toBeDefined();
        expect(tierBox.hidden).toBe(false);
        expect(tierBox.classList.contains('rb-hidden')).toBe(false);
        expect(tierBox.textContent).toContain('Raw Dirt 25 km/h (2d)');
        expect(tierBox.textContent).toContain('Gravel 50 km/h (5d)');
        expect(tierBox.textContent).toContain('Asphalt 80 km/h (10d)');

        const gravelChip = findAll(win.body, (n) => n.dataset?.roadSurfaceTier === 'gravel')[0];
        expect(gravelChip).toBeDefined();
        gravelChip.click();
        expect(picked.some(([k, v]) => k === 'roadSurface' && v === 'gravel')).toBe(true);
      }
    });
  });
});

describe('Primitive vehicle sprite rendering (all 4 primitive vehicles)', () => {
  const ALL_FOUR = ['bullock_cart', 'heavy_ox_wagon', 'horse_cart', 'horse_stagecoach'];
  const DIRS = [1, 2, 4, 8];

  test('PRIMITIVE_VEHICLE_IDS & isPrimitiveVehicle cover all 4 models', () => {
    expect([...PRIMITIVE_VEHICLE_IDS]).toEqual(ALL_FOUR);
    for (const id of ALL_FOUR) expect(isPrimitiveVehicle(id)).toBe(true);
    expect(isPrimitiveVehicle('trk_goods')).toBe(false);
    expect(isPrimitiveVehicle('bus_city')).toBe(false);
  });

  test('primitiveVehicleSvg renders distinct valid SVGs for all 4 models in all 4 directions', () => {
    const perModelE = new Set();
    for (const id of ALL_FOUR) {
      for (const dir of DIRS) {
        const svg = primitiveVehicleSvg(id, dir, id === 'horse_stagecoach' ? 'PASS' : 'WOOD', 0.75);
        expect(typeof svg).toBe('string');
        expect(svg.startsWith('<svg')).toBe(true);
        expect(svg.endsWith('</svg>')).toBe(true);
        expect(svg).toContain(`data-model="${id}"`);
        expect(svg).toContain(`data-dir="${dir}"`);
        expect(svg).toContain('<polygon ');
        if (dir === 2) perModelE.add(svg);
      }
    }
    expect(perModelE.size).toBe(4);
    expect(primitiveVehicleSvg('heavy_ox_wagon', 2)).toContain('#f6f0de');
    expect(primitiveVehicleSvg('horse_stagecoach', 2)).toContain('#1e2a38');
    expect(primitiveVehicleSvg('trk_goods', 2)).toBeNull();
    expect(primitiveVehicleSvg('bus_city', 2)).toBeNull();
  });

  test('vehicleSprite draws crisp canvas sprites for all 4 primitive vehicles without modern truck/bus fallback', () => {
    const prevDoc = globalThis.document;
    const prevNode = globalThis.Node;
    const { draws, doc } = makeMockCanvasDoc();
    globalThis.Node = FakeNode;
    globalThis.document = doc;
    try {
      for (const id of ALL_FOUR) {
        const part = id === 'horse_stagecoach' ? 'bus' : 'truck';
        const cargo = id === 'horse_stagecoach' ? 'PASS' : 'WOOD';
        for (const dir of DIRS) {
          draws.length = 0;
          const sprite = vehicleSprite(part, dir, cargo, 0.5, { modelId: id, id: 42 });
          expect(sprite).toBeDefined();
          expect(sprite.w).toBe(56);
          expect(sprite.h).toBe(56);
          const fills = draws.filter((d) => d.op === 'fill').map((d) => d.style);
          // Every primitive vehicle draws multiple shaded 3D isometric faces
          expect(fills.length).toBeGreaterThan(20);
          // Must NOT fall back to modern truck/bus headlights (#fef9c3) or tail lamps (#ef4444)
          expect(fills).not.toContain('#fef9c3');
          expect(fills).not.toContain('#ef4444');
        }
      }
    } finally {
      globalThis.document = prevDoc;
      globalThis.Node = prevNode;
    }
  });
});

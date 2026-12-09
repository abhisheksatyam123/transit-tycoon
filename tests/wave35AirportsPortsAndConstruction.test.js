import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { drawWarmEmissivePools, drawTimeOfDayColorGrade, getLastEmissiveStrength } from '../js/renderer/layers/colorGradePass.js';
import { drawNightBuildingLights, drawAtmosphereOverlay } from '../js/renderer/layers/atmosphere.js';
import { airportGround, drawAirportAnimOverlay } from '../js/renderer/sprites/airport.js';
import { drawObject } from '../js/renderer/layers/objects.js';
import { dockScene } from '../js/renderer/svg/vehicles/shipSvg.js';
import { shipDockSprite } from '../js/renderer/sprites/ships.js';
import { drawConstructionSites } from '../js/renderer/layers/construction.js';
import { drawConstructionVehicle } from '../js/renderer/sprites/construction.js';
import { industryScene } from '../js/renderer/svg/buildings/industrySvg.js';
import { setReduceMotion, isReduceMotion, setFxOn, isFxOn } from '../js/renderer/vehicleFx.js';

function createMockCtx(width = 800, height = 600) {
  const ops = [];
  const fills = [];
  const strokes = [];
  const gradients = [];
  const arcs = [];
  const rects = [];
  const ellipses = [];
  const stack = [];
  const ctx = {
    canvas: { width, height },
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '10px monospace',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    save() {
      stack.push({
        gco: this.globalCompositeOperation,
        alpha: this.globalAlpha,
        fill: this.fillStyle,
        stroke: this.strokeStyle,
        lw: this.lineWidth,
      });
      ops.push(['save']);
    },
    restore() {
      const s = stack.pop();
      if (s) {
        this.globalCompositeOperation = s.gco;
        this.globalAlpha = s.alpha;
        this.fillStyle = s.fill;
        this.strokeStyle = s.stroke;
        this.lineWidth = s.lw;
      }
      ops.push(['restore']);
    },
    setTransform() {},
    scale() {},
    translate() {},
    rotate() {},
    transform() {},
    clip() {},
    setLineDash() {},
    measureText(t) { return { width: String(t || '').length * 6 }; },
    fillText(t, x, y) { ops.push(['fillText', t, x, y]); },
    beginPath() { ops.push(['beginPath']); },
    closePath() { ops.push(['closePath']); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    quadraticCurveTo() {},
    arc(x, y, r) {
      arcs.push({ x, y, r, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, alpha: this.globalAlpha });
      ops.push(['arc', x, y, r]);
    },
    ellipse(x, y, rx, ry) {
      ellipses.push({ x, y, rx, ry, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle });
      ops.push(['ellipse', x, y, rx, ry]);
    },
    fill() {
      fills.push(this.fillStyle);
      ops.push(['fill', this.fillStyle]);
    },
    stroke() {
      strokes.push(this.strokeStyle);
      ops.push(['stroke', this.strokeStyle]);
    },
    fillRect(x, y, w, h) {
      fills.push(this.fillStyle);
      rects.push({ x, y, w, h, fillStyle: this.fillStyle });
      ops.push(['fillRect', x, y, w, h]);
    },
    strokeRect(x, y, w, h) {
      strokes.push(this.strokeStyle);
      ops.push(['strokeRect', x, y, w, h]);
    },
    roundRect(x, y, w, h) { ops.push(['roundRect', x, y, w, h]); },
    drawImage() { ops.push(['drawImage']); },
    createLinearGradient(x0, y0, x1, y1) {
      const g = { type: 'linear', x0, y0, x1, y1, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    },
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
      const g = { type: 'radial', x0, y0, r0, x1, y1, r1, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } };
      gradients.push(g);
      return g;
    },
  };
  return { ctx, ops, fills, strokes, gradients, arcs, rects, ellipses };
}

function makeMap(W = 10, H = 10, fillTerrain = 'grass') {
  const tiles = Array.from({ length: W * H }, () => ({
    terrain: fillTerrain,
    height: 0,
    road: 0,
    rail: 0,
    building: null,
    trees: 0,
  }));
  return { width: W, height: H, tiles };
}

let savedReduceMotion = false;
let savedFxOn = true;
let savedDocument = globalThis.document;

beforeEach(() => {
  savedReduceMotion = isReduceMotion();
  savedFxOn = isFxOn();
  savedDocument = globalThis.document;
  if (!globalThis.document) {
    globalThis.document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => createMockCtx().ctx }),
    };
  }
  setReduceMotion(false);
  setFxOn(true);
});

afterEach(() => {
  setReduceMotion(savedReduceMotion);
  setFxOn(savedFxOn);
  globalThis.document = savedDocument;
});

describe('Wave 35: Industrial, Airport, Seaport & Construction Night Emissives', () => {
  test('colorGradePass emits industrial night pools for flare, blast/kiln, yard/tanks, and power/cooling', () => {
    const map = makeMap(8, 8);
    map.tiles[2 * 8 + 2].building = { type: 'industry', industryId: 1 }; // flare
    map.tiles[2 * 8 + 3].building = { type: 'industry', industryId: 2 }; // blast
    map.tiles[3 * 8 + 2].building = { type: 'industry', industryId: 3 }; // coalyard
    map.tiles[3 * 8 + 3].building = { type: 'industry', industryId: 4 }; // cooling
    const state = {
      map,
      industries: [
        { id: 1, typeId: 'refinery', x: 1, y: 1, w: 2 }, // dx=1,dy=1 -> index 3 -> flare
        { id: 2, typeId: 'steel_mill', x: 3, y: 2, w: 2 }, // dx=0,dy=0 -> index 0 -> blast
        { id: 3, typeId: 'power_plant', x: 1, y: 2, w: 2 }, // dx=1,dy=1 -> index 3 -> coalyard
        { id: 4, typeId: 'power_plant', x: 3, y: 2, w: 2 }, // dx=0,dy=1 -> index 2 -> cooling
      ],
    };

    const mock = createMockCtx();
    const res = drawWarmEmissivePools(mock.ctx, state, null, null, { emissiveStrength: 0.9, hour: 23 }, null, 12);
    expect(res.poolsDrawn).toBeGreaterThanOrEqual(4);

    const stopColors = mock.gradients.flatMap((g) => g.stops.map((s) => s[1]));
    expect(stopColors.some((c) => c.includes('249, 115, 22'))).toBe(true); // FURNACE_ORANGE_RGB
    expect(stopColors.some((c) => c.includes('245, 158, 11'))).toBe(true); // YARD_AMBER_RGB
    expect(stopColors.some((c) => c.includes('56, 189, 248'))).toBe(true); // ELECTRIC_BLUE_RGB
  });

  test('atmosphere.js draws night window dots for factory, hall, sawhall, and shed industries', () => {
    const map = makeMap(8, 8);
    map.tiles[1 * 8 + 1].building = { type: 'industry', style: 'factory', piece: 'factory' };
    map.tiles[1 * 8 + 2].building = { type: 'industry', style: 'sawmill', piece: 'sawhall' };
    map.tiles[1 * 8 + 3].building = { type: 'industry', style: 'coal', piece: 'shed' };
    const state = { map, tick: 100 };

    const mock = createMockCtx();
    drawNightBuildingLights(mock.ctx, map, null, { x0: 0, x1: 7, y0: 0, y1: 7 }, 0.9, state);
    expect(mock.rects.length).toBeGreaterThan(0);
    expect(mock.fills.some((c) => String(c).includes('255, 228, 132'))).toBe(true); // city bucket
    expect(mock.fills.some((c) => String(c).includes('253, 224, 71'))).toBe(true); // amber bucket

    const mock2 = createMockCtx();
    drawAtmosphereOverlay(mock2.ctx, { state }, null, { x0: 0, x1: 7, y0: 0, y1: 7 }, { width: 800, height: 600, nightDarkness: 0.9, dayNight: true, weather: false });
    expect(mock2.rects.length).toBeGreaterThan(0);
  });

  test('colorGradePass emits airport runway/helipad/vertipad, dock floodlight, and construction strobe pools', () => {
    const map = makeMap(10, 10);
    map.tiles[1 * 10 + 1].building = { type: 'station', kind: 'airport', part: 'runway' };
    map.tiles[1 * 10 + 2].building = { type: 'station', kind: 'airport', part: 'helipad' };
    map.tiles[1 * 10 + 3].building = { type: 'station', kind: 'airport', part: 'vertipad' };
    map.tiles[2 * 10 + 1].building = { type: 'station', kind: 'dock' };
    const state = {
      map,
      construction: {
        jobs: [{ id: 7, status: 'active', progress: 0.5, tiles: [{ x: 4, y: 4 }] }],
      },
    };

    const mock = createMockCtx();
    const res = drawWarmEmissivePools(mock.ctx, state, null, null, { emissiveStrength: 0.95, hour: 23 }, null, 15);
    expect(res.poolsDrawn).toBeGreaterThanOrEqual(8);
    const stopColors = mock.gradients.flatMap((g) => g.stops.map((s) => s[1]));
    expect(stopColors.some((c) => c.includes('254, 243, 199'))).toBe(true); // runway edge lights
    expect(stopColors.some((c) => c.includes('34, 197, 94'))).toBe(true); // green threshold
    expect(stopColors.some((c) => c.includes('34, 211, 238'))).toBe(true); // vertipad cyan
    expect(stopColors.some((c) => c.includes('226, 240, 255'))).toBe(true); // dock floodlight
    expect(stopColors.some((c) => c.includes('245, 158, 11'))).toBe(true); // construction / dock sodium
  });
});

describe('Wave 35: Airport Runway, Apron & Animated Tower Overlay', () => {
  test('airportGround runway & apron sprites render without error', () => {
    const rw = airportGround('runway', 'x');
    expect(rw).toBeDefined();
    expect(rw.w).toBeGreaterThan(0);

    const ap = airportGround('apron', 'x');
    expect(ap).toBeDefined();
    expect(ap.w).toBeGreaterThan(0);
  });

  test('drawAirportAnimOverlay renders rotating radar, pulsing red beacon, and fluttering windsock', () => {
    const m1 = createMockCtx();
    drawAirportAnimOverlay(m1.ctx, 200, 150, 'tower', 0, 0.8);
    expect(m1.strokes).toContain('#e2e8f0'); // radar bar
    expect(m1.fills).toContain('#ef4444'); // red obstruction beacon
    expect(m1.strokes).toContain('#f97316'); // orange windsock
    expect(m1.strokes).toContain('#f8fafc'); // white windsock

    const m2 = createMockCtx();
    drawAirportAnimOverlay(m2.ctx, 200, 150, 'tower', 12, 0.8);
    const radarMoves1 = m1.ops.filter((o) => o[0] === 'moveTo');
    const radarMoves2 = m2.ops.filter((o) => o[0] === 'moveTo');
    expect(radarMoves1[0]).not.toEqual(radarMoves2[0]); // animates across frames

    // Reduce motion freezes animation across frames
    setReduceMotion(true);
    const rm1 = createMockCtx();
    const rm2 = createMockCtx();
    drawAirportAnimOverlay(rm1.ctx, 200, 150, 'tower', 0, 0.8);
    drawAirportAnimOverlay(rm2.ctx, 200, 150, 'tower', 12, 0.8);
    expect(rm1.ops.filter((o) => o[0] === 'moveTo')).toEqual(rm2.ops.filter((o) => o[0] === 'moveTo'));
  });

  test('objects.js drawObject invokes airport animated overlay for tower and helipad', () => {
    const mock = createMockCtx();
    drawObject(mock.ctx, { building: { type: 'station', kind: 'airport', part: 'tower' } }, 2, 2, 120, 120, null);
    expect(mock.fills).toContain('#ef4444');
    expect(mock.strokes).toContain('#e2e8f0');
  });
});

describe('Wave 35: Seaport STS Gantry Crane & Container Stack', () => {
  test('dockScene builds A-frame STS gantry crane, 2x2x2 container stack, and floodlight masts', () => {
    const scene = dockScene('S');
    expect(scene.kind).toBe('dock');
    const strokes = scene.items.map((it) => it.stroke).filter(Boolean);
    const fills = scene.items.map((it) => it.fill).filter(Boolean);
    expect(strokes).toContain('#ea580c'); // STS crane A-frame legs
    expect(strokes).toContain('#facc15'); // crane cross-beams
    expect(fills).toContain('#ef4444'); // suspended 20ft container
    expect(fills).toContain('#f8fafc'); // floodlight mast head
    expect(scene.items.length).toBeGreaterThan(35);
  });

  test('shipDockSprite builds procedural dock sprite cleanly', () => {
    const sp = shipDockSprite();
    expect(sp).toBeDefined();
    expect(sp.w).toBeGreaterThan(0);
    expect(sp.h).toBeGreaterThan(0);
  });
});

describe('Wave 35: Construction Site Props, Paver & Tank Weathering', () => {
  test('drawConstructionSites renders cones, barriers, scaffolding, and corner strobes', () => {
    const map = makeMap(8, 8);
    const state = {
      map,
      tick: 5,
      construction: {
        jobs: [
          { id: 1, status: 'active', progress: 0.75, tiles: [{ x: 3, y: 3 }], workers: [] },
        ],
      },
    };
    const mock = createMockCtx();
    drawConstructionSites(mock.ctx, { state }, null, { x0: 0, x1: 7, y0: 0, y1: 7 });
    expect(mock.fills).toContain('#f97316'); // safety cones
    expect(mock.strokes).toContain('#cbd5e1'); // Jersey barriers
    expect(mock.strokes).toContain('#64748b'); // scaffolding
    expect(mock.fills).toContain('#fbbf24'); // active corner warning strobes
  });

  test('drawConstructionVehicle paver draws hopper, canopy, screed, and night work-lamp cone', () => {
    // Prime lastEmissiveStrength > 0.35
    const gradeMock = createMockCtx();
    drawTimeOfDayColorGrade(gradeMock.ctx, { emissiveStrength: 0.85, ambientAlpha: 0.2, keyAlpha: 0.1 }, { width: 400, height: 300 });
    expect(getLastEmissiveStrength()).toBeGreaterThan(0.35);

    const mock = createMockCtx();
    drawConstructionVehicle(mock.ctx, 100, 100, { vehicleType: 'paver', animFrame: 2 });
    expect(mock.fills).toContain('#0f172a'); // hot-mix hopper fill
    expect(mock.fills).toContain('#eab308'); // canopy roof
    expect(mock.strokes).toContain('#f97316'); // heated screed
    expect(mock.fills).toContain('rgba(254, 240, 138, 0.24)'); // night work-lamp cone
  });

  test('industrySvg tank, tanks, and column include guardrails, caged ladders, flange collars, and rust streaks', () => {
    const tanksScene = industryScene('refinery', 'tanks', 1);
    const colScene = industryScene('refinery', 'column', 1);
    for (const sc of [tanksScene, colScene]) {
      expect(sc).toBeDefined();
      const strokes = sc.items.map((it) => it.stroke).filter(Boolean);
      expect(strokes).toContain('#64748b'); // guardrails
      expect(strokes).toContain('#4b5563'); // caged ladder
      expect(strokes).toContain('#334155'); // pipe flange collars
      expect(strokes).toContain('rgba(92, 53, 28, 0.28)'); // rust/oil-drip streaks
    }
  });
});

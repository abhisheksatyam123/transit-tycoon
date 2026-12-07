/**
 * Tests for Art Track B: Late-Era Nation Buildings & Steel-Crane Construction Renderer
 * (`js/renderer/nationArtModern.js`).
 */
import { describe, test, expect } from 'bun:test';
import {
  MODERN_ERA_BUILDING_IDS,
  drawModernConstructionSite,
  drawModernNationBuilding,
} from '../js/renderer/nationArtModern.js';
import { NATION_ERA_BUILDINGS } from '../js/simulation/nationConstruction.js';

const LATE_ERAS = new Set(['industrial', 'electrical_oil', 'modern']);

/**
 * Create a Canvas2D call-recording mock context that captures every method call
 * and validates that all numeric arguments are finite numbers.
 */
function createMockCtx() {
  const calls = [];
  let saveDepth = 0;

  const record = (op, args) => {
    for (let i = 0; i < args.length; i++) {
      if (typeof args[i] === 'number') {
        if (!Number.isFinite(args[i])) {
          throw new Error(`Non-finite numeric argument in ${op}: ${args[i]}`);
        }
      }
    }
    calls.push({ op, args: args.slice() });
  };

  const ctx = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    calls,
    getSaveDepth: () => saveDepth,
    save() {
      saveDepth++;
      record('save', []);
    },
    restore() {
      saveDepth--;
      record('restore', []);
    },
    beginPath() {
      record('beginPath', []);
    },
    closePath() {
      record('closePath', []);
    },
    moveTo(x, y) {
      record('moveTo', [x, y]);
    },
    lineTo(x, y) {
      record('lineTo', [x, y]);
    },
    quadraticCurveTo(cpx, cpy, x, y) {
      record('quadraticCurveTo', [cpx, cpy, x, y]);
    },
    bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) {
      record('bezierCurveTo', [cp1x, cp1y, cp2x, cp2y, x, y]);
    },
    arc(x, y, r, startAngle, endAngle, ccw = false) {
      record('arc', [x, y, r, startAngle, endAngle, ccw]);
    },
    ellipse(x, y, rx, ry, rot, startAngle, endAngle, ccw = false) {
      record('ellipse', [x, y, rx, ry, rot, startAngle, endAngle, ccw]);
    },
    rect(x, y, w, h) {
      record('rect', [x, y, w, h]);
    },
    fillRect(x, y, w, h) {
      record('fillRect', [x, y, w, h, ctx.fillStyle]);
    },
    strokeRect(x, y, w, h) {
      record('strokeRect', [x, y, w, h, ctx.strokeStyle]);
    },
    fill() {
      record('fill', [ctx.fillStyle, ctx.globalAlpha]);
    },
    stroke() {
      record('stroke', [ctx.strokeStyle, ctx.lineWidth, ctx.globalAlpha]);
    },
    setLineDash(segments) {
      record('setLineDash', [Array.isArray(segments) ? segments.slice() : []]);
    },
    translate(x, y) {
      record('translate', [x, y]);
    },
    scale(x, y) {
      record('scale', [x, y]);
    },
  };

  return ctx;
}

/** Extract all numeric coordinate/value arrays from recorded draw calls for comparison. */
function snapshotCoords(calls) {
  return calls
    .filter((c) =>
      c.op === 'moveTo' ||
      c.op === 'lineTo' ||
      c.op === 'arc' ||
      c.op === 'ellipse' ||
      c.op === 'quadraticCurveTo' ||
      c.op === 'fillRect' ||
      c.op === 'fill' ||
      c.op === 'stroke',
    )
    .map((c) => `${c.op}:${c.args.map((a) => (typeof a === 'number' ? a.toFixed(3) : String(a))).join(',')}`)
    .join('|');
}

const NEW_MODERN_PLANT_FACTORY_IDS = [
  'coal_power_plant',
  'oil_power_plant',
  'nuclear_power_plant',
  'concrete_plant',
  'prefab_factory',
  'vehicle_factory',
  'consumer_goods_factory',
  'electronics_fab',
];

describe('MODERN_ERA_BUILDING_IDS', () => {
  test('covers every industrial, electrical_oil, and modern building ID plus all new plants and factories', () => {
    const expectedIds = NATION_ERA_BUILDINGS
      .filter((b) => LATE_ERAS.has(b.eraId))
      .map((b) => b.id);

    expect(Array.isArray(MODERN_ERA_BUILDING_IDS)).toBe(true);
    expect(MODERN_ERA_BUILDING_IDS.length).toBe(31);
    for (const id of expectedIds) {
      expect(MODERN_ERA_BUILDING_IDS.includes(id)).toBe(true);
    }
    for (const id of NEW_MODERN_PLANT_FACTORY_IDS) {
      expect(MODERN_ERA_BUILDING_IDS.includes(id)).toBe(true);
    }
  });
});

describe('drawModernNationBuilding', () => {
  test('every ID in MODERN_ERA_BUILDING_IDS returns true and emits valid Canvas2D draw calls', () => {
    const signatures = new Set();

    for (const id of MODERN_ERA_BUILDING_IDS) {
      const ctx = createMockCtx();
      const drawn = drawModernNationBuilding(ctx, id, 320, 240, 10);
      expect(drawn).toBe(true);
      expect(ctx.getSaveDepth()).toBe(0);

      const paintOps = ctx.calls.filter((c) => c.op === 'fill' || c.op === 'stroke' || c.op === 'fillRect');
      expect(paintOps.length).toBeGreaterThan(10);

      signatures.add(snapshotCoords(ctx.calls));
    }

    // Every building ID should produce distinct geometry
    expect(signatures.size).toBe(MODERN_ERA_BUILDING_IDS.length);
  });

  test('returns false for unknown, empty, or early-era building IDs without drawing', () => {
    const invalidIds = ['unknown_factory', '', null, undefined, 'timber_camp', 'mudbrick_huts', 'coal_shaft'];
    for (const id of invalidIds) {
      const ctx = createMockCtx();
      const drawn = drawModernNationBuilding(ctx, id, 200, 150, 0);
      expect(drawn).toBe(false);
      expect(ctx.calls.length).toBe(0);
    }
    expect(drawModernNationBuilding(null, 'blast_furnace', 100, 100, 0)).toBe(false);
  });

  test('is strictly deterministic (zero Math.random) for identical inputs', () => {
    for (const id of ['oil_derrick', 'blast_furnace', 'modern_highrise', 'nuclear_research_lab']) {
      const ctxA = createMockCtx();
      const ctxB = createMockCtx();
      drawModernNationBuilding(ctxA, id, 180, 120, 42, { scale: 1.2 });
      drawModernNationBuilding(ctxB, id, 180, 120, 42, { scale: 1.2 });
      expect(snapshotCoords(ctxA.calls)).toBe(snapshotCoords(ctxB.calls));
    }
  });

  test('animated buildings produce measurably different draw coordinates/values at tick = 0 vs tick = 20', () => {
    const animatedIds = [
      'oil_derrick',
      'blast_furnace',
      'steel_mill',
      'oil_refinery',
      'prefab_panel_block',
      'modern_highrise',
      'technical_university',
      'research_institute',
      'nuclear_research_lab',
      'uranium_mine',
      'power_substation',
      ...NEW_MODERN_PLANT_FACTORY_IDS,
    ];

    for (const id of animatedIds) {
      const ctx0 = createMockCtx();
      const ctx20 = createMockCtx();
      expect(drawModernNationBuilding(ctx0, id, 300, 200, 0)).toBe(true);
      expect(drawModernNationBuilding(ctx20, id, 300, 200, 20)).toBe(true);

      const snap0 = snapshotCoords(ctx0.calls);
      const snap20 = snapshotCoords(ctx20.calls);
      expect(snap0).not.toBe(snap20);
    }
  });

  test('supports opts.scale scaling cleanly', () => {
    const ctx1 = createMockCtx();
    const ctx2 = createMockCtx();
    expect(drawModernNationBuilding(ctx1, 'oil_refinery', 250, 180, 5, { scale: 1 })).toBe(true);
    expect(drawModernNationBuilding(ctx2, 'oil_refinery', 250, 180, 5, { scale: 1.5 })).toBe(true);
    expect(snapshotCoords(ctx1.calls)).not.toBe(snapshotCoords(ctx2.calls));
  });

  test('scales [2, 2], [3, 2], and [3, 3] building plinths cleanly via opts.footprint', () => {
    for (const id of ['oil_derrick', 'uranium_mine', 'blast_furnace', 'steel_mill', 'coal_power_plant', 'nuclear_power_plant', 'vehicle_factory']) {
      const ctx2x2 = createMockCtx();
      const ctx3x2 = createMockCtx();
      const ctx3x3 = createMockCtx();

      expect(drawModernNationBuilding(ctx2x2, id, 300, 200, 5, { footprint: [2, 2] })).toBe(true);
      expect(drawModernNationBuilding(ctx3x2, id, 300, 200, 5, { footprint: [3, 2] })).toBe(true);
      expect(drawModernNationBuilding(ctx3x3, id, 300, 200, 5, { footprint: [3, 3] })).toBe(true);

      expect(snapshotCoords(ctx3x2.calls)).not.toBe(snapshotCoords(ctx2x2.calls));
      expect(snapshotCoords(ctx3x3.calls)).not.toBe(snapshotCoords(ctx3x2.calls));
    }
  });
});

describe('drawModernConstructionSite', () => {
  test('renders across progress = 0.1, 0.5, 0.9 with rising frame and growing progress bar', () => {
    const progressValues = [0.1, 0.5, 0.9];
    const barWidths = [];
    const snapshots = [];

    for (const prog of progressValues) {
      const ctx = createMockCtx();
      const drawn = drawModernConstructionSite(ctx, 400, 300, prog, 0);
      expect(drawn).toBe(true);
      expect(ctx.getSaveDepth()).toBe(0);

      const fillRects = ctx.calls.filter((c) => c.op === 'fillRect');
      // Last fillRect is the diegetic progress bar fill
      const progressBarFill = fillRects[fillRects.length - 1];
      expect(progressBarFill).toBeDefined();
      barWidths.push(progressBarFill.args[2]);
      snapshots.push(snapshotCoords(ctx.calls));
    }

    expect(barWidths[0]).toBeLessThan(barWidths[1]);
    expect(barWidths[1]).toBeLessThan(barWidths[2]);
    expect(snapshots[0]).not.toBe(snapshots[1]);
    expect(snapshots[1]).not.toBe(snapshots[2]);
  });

  test('animates slewing yellow-brass tower crane smoothly between tick = 0 and tick = 20', () => {
    const ctx0 = createMockCtx();
    const ctx20 = createMockCtx();

    expect(drawModernConstructionSite(ctx0, 400, 300, 0.5, 0)).toBe(true);
    expect(drawModernConstructionSite(ctx20, 400, 300, 0.5, 20)).toBe(true);

    // Inspect lineTo endpoints where the slewing jib and trolley move
    const lines0 = ctx0.calls.filter((c) => c.op === 'lineTo').map((c) => c.args.join(','));
    const lines20 = ctx20.calls.filter((c) => c.op === 'lineTo').map((c) => c.args.join(','));
    expect(lines0).not.toEqual(lines20);
  });

  test('clamps out-of-range progress and guards against null ctx', () => {
    expect(drawModernConstructionSite(null, 100, 100, 0.5, 0)).toBe(false);

    const ctxLow = createMockCtx();
    const ctxHigh = createMockCtx();
    expect(drawModernConstructionSite(ctxLow, 200, 200, -0.5, 10)).toBe(true);
    expect(drawModernConstructionSite(ctxHigh, 200, 200, 1.8, 10)).toBe(true);
    expect(ctxLow.getSaveDepth()).toBe(0);
    expect(ctxHigh.getSaveDepth()).toBe(0);
  });
});

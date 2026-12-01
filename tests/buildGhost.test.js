/**
 * Build / remove ghost (T2): pure plan helpers (layers/buildGhost.js), the draw dispatch with a recording canvas
 * context, and the hover / drag previews the road and demolish tools put on overlay.preview (ui/tools/lineDrag.js).
 */
import { test, expect, describe } from 'bun:test';
import { planItems, planSummary, ghostLabel, drawPlanGhost, drawPreviewGhost, GHOST_ALPHA } from '../js/renderer/layers/buildGhost.js';
import { OVERLAY } from '../js/renderer/palette.js';
import { createLineTool } from '../js/ui/tools/lineDrag.js';
import { rectTiles } from '../js/ui/tools/geometry.js';
import { money } from '../js/ui/format.js';

/** Flat W x H map; `roads` = { 'x,y': mask } sets road bits, `types` = { 'x,y': roadType }. */
function mapWith(W, H, roads = {}, types = {}) {
  const tiles = [];
  for (let i = 0; i < W * H; i++) tiles.push({ terrain: 'grass', road: 0, height: 0 });
  for (const [k, bits] of Object.entries(roads)) {
    const [x, y] = k.split(',').map(Number);
    tiles[y * W + x].road = bits;
    if (types[k]) tiles[y * W + x].roadType = types[k];
  }
  return { width: W, height: H, tiles };
}

/** Canvas context double: records every method call and the fill/stroke style in effect. */
function recCtx() {
  const calls = [];
  const target = { globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1 };
  return {
    calls,
    ctx: new Proxy(target, {
      get(t, k) {
        if (k in t) return t[k];
        return (...a) => { calls.push({ fn: k, args: a, fillStyle: t.fillStyle, strokeStyle: t.strokeStyle }); };
      },
      set(t, k, v) { t[k] = v; return true; },
    }),
  };
}
const fills = (calls, style) => calls.filter((c) => c.fn === 'fill' && c.fillStyle === style).length;

describe('plan normalisation (planItems)', () => {
  test('drops malformed and out-of-bounds entries, defaults op/layer, keeps masks and flags', () => {
    const plan = [
      { x: 1, y: 1, op: 'build', layer: 'road', road: 10, roadType: 'avenue', lanes: 4, highway: false, oneWay: 0 },
      { x: 2, y: 1, op: 'upgrade', layer: 'road', road: 2, roadType: 'boulevard', lanes: 6 },
      { x: 99, y: 1, op: 'build', layer: 'road', road: 2 },
      { x: 'a', y: 1 },
      null,
      { x: 3, y: 3, island: true },
    ];
    const items = planItems(plan, mapWith(10, 10));
    expect(items.length).toBe(3);
    expect(items[0]).toMatchObject({ x: 1, y: 1, op: 'build', layer: 'road', mask: 10, roadType: 'avenue', lanes: 4, highway: false });
    expect(items[1]).toMatchObject({ op: 'upgrade', mask: 2, roadType: 'boulevard', lanes: 6 });
    expect(items[2]).toMatchObject({ op: 'build', layer: 'other', mask: null, island: true });
  });

  test('remove tiles on the road layer without a mask take the road bits and type from the map', () => {
    const map = mapWith(10, 10, { '4,4': 5 }, { '4,4': 'avenue' });
    const [it] = planItems([{ x: 4, y: 4, op: 'remove', layer: 'road' }], map);
    expect(it.mask).toBe(5);
    expect(it.roadType).toBe('avenue');
  });

  test('a non-array plan gives no items (fallback path)', () => {
    expect(planItems(undefined)).toEqual([]);
    expect(planItems(null)).toEqual([]);
  });
});

describe('plan summary and label', () => {
  test('remove summary counts road tiles and kinds (plural from the kind)', () => {
    const plan = [
      { x: 0, y: 0, op: 'remove', layer: 'road' }, { x: 1, y: 0, op: 'remove', layer: 'road' },
      { x: 2, y: 0, op: 'remove', layer: 'road' }, { x: 3, y: 0, op: 'remove', layer: 'road' },
      { x: 4, y: 0, op: 'remove', layer: 'road' }, { x: 5, y: 0, op: 'remove', layer: 'road' },
      { x: 6, y: 0, op: 'remove', layer: 'other', kind: 'house' }, { x: 7, y: 0, op: 'remove', layer: 'other', kind: 'house' },
    ];
    expect(planSummary(plan)).toBe('Remove: 6 road, 2 houses');
  });

  test('build and upgrade groups, in op order', () => {
    const plan = [
      { x: 0, y: 0, op: 'upgrade', layer: 'road' },
      { x: 1, y: 0, op: 'build', layer: 'road' }, { x: 2, y: 0, op: 'build', layer: 'road' },
      { x: 3, y: 0, op: 'build', layer: 'rail' },
    ];
    expect(planSummary(plan)).toBe('Build: 2 road, 1 track · Upgrade: 1 road');
  });

  test('empty plan gives an empty summary; label joins summary and cost text', () => {
    expect(planSummary([])).toBe('');
    expect(ghostLabel('', '$90')).toBe('$90');
    expect(ghostLabel('Build: 1 road', '$90')).toBe('Build: 1 road · $90');
    expect(ghostLabel('Build: 1 road', '')).toBe('Build: 1 road');
  });
});

describe('draw dispatch', () => {
  const pv = (over) => ({ tiles: [{ x: 3, y: 3 }], ok: true, ...over });

  test('no plan and no road type: not handled (caller keeps the tile diamonds)', () => {
    const { ctx, calls } = recCtx();
    expect(drawPreviewGhost(ctx, mapWith(8, 8), null, pv({}))).toBe(false);
    expect(calls.length).toBe(0);
  });

  test('no plan with a road type falls back to the road drag ghost (false without SVG roads)', () => {
    const { ctx } = recCtx();
    // the test runtime has no Path2D, so svgCanvasReady() is false and the guessed-mask ghost declines
    expect(drawPreviewGhost(ctx, mapWith(8, 8), null, pv({ roadType: 'street', path: [{ x: 3, y: 3 }] }))).toBe(false);
  });

  test('empty plan that is invalid: red diamonds on the cursor tiles', () => {
    const { ctx, calls } = recCtx();
    expect(drawPreviewGhost(ctx, mapWith(8, 8), null, pv({ plan: [], ok: false }))).toBe(true);
    expect(fills(calls, OVERLAY.invalid)).toBe(1);
  });

  test('empty plan that is valid: handled, nothing filled', () => {
    const { ctx, calls } = recCtx();
    expect(drawPreviewGhost(ctx, mapWith(8, 8), null, pv({ plan: [], ok: true }))).toBe(true);
    expect(fills(calls, OVERLAY.invalid)).toBe(0);
  });

  test('remove tiles are drawn as red tiles; empty rectangle tiles are not filled, only outlined', () => {
    const map = mapWith(10, 10, { '2,2': 10 });
    const { ctx, calls } = recCtx();
    const n = drawPlanGhost(ctx, map, null, {
      plan: [{ x: 2, y: 2, op: 'remove', layer: 'road', road: 0 }],
      ok: true, rect: { x0: 2, y0: 2, x1: 4, y1: 4 },
    });
    expect(n).toBe(1);
    expect(fills(calls, 'rgba(239,68,68,0.45)')).toBe(1);
    expect(calls.filter((c) => c.fn === 'fill').length).toBe(1); // no fill on the empty rectangle tiles
    expect(calls.filter((c) => c.fn === 'stroke').length).toBeGreaterThan(0); // rectangle outline
  });

  test('build tiles are drawn translucent; an invalid build adds a red wash over them', () => {
    const map = mapWith(10, 10);
    const ok = recCtx();
    drawPlanGhost(ok.ctx, map, null, { plan: [{ x: 5, y: 5, op: 'build', layer: 'other' }], ok: true });
    expect(ok.calls.some((c) => c.fn === 'fill' && c.fillStyle.startsWith('rgba(147,197,253'))).toBe(true);
    expect(fills(ok.calls, OVERLAY.invalid)).toBe(0);
    const bad = recCtx();
    drawPlanGhost(bad.ctx, map, null, { plan: [{ x: 5, y: 5, op: 'build', layer: 'other' }], ok: false });
    expect(fills(bad.calls, OVERLAY.invalid)).toBe(1);
  });

  test('upgrade tiles get an up-arrow (a closed path, filled white)', () => {
    const map = mapWith(10, 10, { '5,5': 2 });
    const { ctx, calls } = recCtx();
    drawPlanGhost(ctx, map, null, { plan: [{ x: 5, y: 5, op: 'upgrade', layer: 'road', road: 2, roadType: 'avenue' }], ok: true });
    expect(calls.some((c) => c.fn === 'fill' && c.fillStyle === 'rgba(255,255,255,0.9)')).toBe(true);
  });

  test('plan tiles outside the visible range are culled', () => {
    const map = mapWith(10, 10);
    const { ctx, calls } = recCtx();
    const n = drawPlanGhost(ctx, map, null, { plan: [{ x: 0, y: 0, op: 'build', layer: 'other' }], ok: true }, { x0: 6, y0: 6, x1: 9, y1: 9 });
    expect(n).toBe(0);
    expect(calls.length).toBe(0);
  });

  test('GHOST_ALPHA is the translucent road art opacity', () => {
    expect(GHOST_ALPHA).toBeGreaterThan(0.4);
    expect(GHOST_ALPHA).toBeLessThan(0.7);
  });
});

/** Fake app for the line tool: a game whose dry run returns a given result, and an overlay. */
function fakeApp(result) {
  const calls = [];
  const game = {
    state: { date: { year: 2000 }, map: { width: 10, height: 10, tiles: [] } },
    buildRoad: (x0, y0, x1, y1, opts) => { calls.push({ x0, y0, x1, y1, opts }); return typeof result === 'function' ? result(x0, y0, x1, y1, opts) : result; },
    demolish: (x0, y0, x1, y1, opts) => { calls.push({ x0, y0, x1, y1, opts, demolish: true }); return typeof result === 'function' ? result(x0, y0, x1, y1, opts) : result; },
  };
  return { app: { game, renderer: { overlay: { preview: null } }, toast() {}, ui: {} }, calls };
}

describe('hover and drag previews (lineDrag)', () => {
  const roadTool = (app) => createLineTool(app, {
    id: 'road', label: 'Road', sound: 'build', hint: '',
    command: (g, x0, y0, x1, y1, opts) => g.buildRoad(x0, y0, x1, y1, opts),
    layer: 'road', tiles: (x0, y0, x1, y1) => rectTiles(x0, y0, x1, y1),
  });

  test('hover with a road type shows the single tile a click would build, with the plan and cost label', () => {
    const plan = [{ x: 3, y: 4, op: 'build', layer: 'road', road: 0, roadType: 'street' }];
    const { app, calls } = fakeApp({ ok: true, cost: 90, plan });
    const tool = roadTool(app);
    tool.move({ x: 3, y: 4 });
    const pv = app.renderer.overlay.preview;
    expect(pv.ok).toBe(true);
    expect(pv.plan).toBe(plan);
    expect(pv.roadType).toBe('street');
    expect(pv.upgrade).toBe(false);
    expect(pv.path).toEqual([{ x: 3, y: 4 }]);
    expect(pv.label).toBe(ghostLabel('Build: 1 road', money(90)));
    expect(calls[0].opts.dryRun).toBe(true);
    expect(calls[0].x0).toBe(3);
    expect(calls[0].x1).toBe(3);
  });

  test('same tile twice runs the dry run once (memo)', () => {
    const { app, calls } = fakeApp({ ok: true, cost: 90 });
    const tool = roadTool(app);
    tool.move({ x: 3, y: 4 });
    tool.move({ x: 3, y: 4 });
    expect(calls.length).toBe(1);
  });

  test('upgrade mode on a tile without road: red preview with the sim error', () => {
    const { app } = fakeApp({ ok: false, error: 'No road to upgrade' });
    const tool = roadTool(app);
    tool.setOption('upgrade', true);
    tool.move({ x: 1, y: 1 });
    const pv = app.renderer.overlay.preview;
    expect(pv.ok).toBe(false);
    expect(pv.label).toBe('No road to upgrade');
    expect(pv.upgrade).toBe(true);
  });

  test('without a plan the hover keeps the road type (renderer falls back to guessed masks) and a plain cost label', () => {
    const { app } = fakeApp({ ok: true, cost: 180 });
    const tool = roadTool(app);
    tool.setOption('roadType', 'boulevard');
    tool.move({ x: 2, y: 2 });
    const pv = app.renderer.overlay.preview;
    expect(pv.plan).toBeUndefined();
    expect(pv.roadType).toBe('boulevard');
    expect(pv.label).toBe(money(180));
  });

  test('drag: the preview carries the plan of the dragged route', () => {
    const plan = [{ x: 1, y: 1, op: 'build', layer: 'road', road: 10, roadType: 'street' }, { x: 2, y: 1, op: 'build', layer: 'road', road: 10, roadType: 'street' }];
    const { app } = fakeApp({ ok: true, cost: 180, plan });
    const tool = roadTool(app);
    tool.down({ x: 1, y: 1 });
    tool.move({ x: 2, y: 1 });
    const pv = app.renderer.overlay.preview;
    expect(pv.plan).toBe(plan);
    expect(pv.path.length).toBe(2);
    expect(pv.label).toBe(ghostLabel('Build: 2 road', money(180)));
  });

  test('demolish hover and drag: red preview with the removal summary and the rectangle outline', () => {
    const plan = [{ x: 2, y: 2, op: 'remove', layer: 'road' }, { x: 3, y: 2, op: 'remove', layer: 'other', kind: 'house' }];
    const { app } = fakeApp((x0, y0, x1, y1) => ({ ok: true, cost: -40, plan }));
    const tool = createLineTool(app, {
      id: 'demolish', label: 'Demolish', sound: 'demolish', hint: '',
      command: (g, x0, y0, x1, y1, opts) => g.demolish(x0, y0, x1, y1, opts),
      tiles: rectTiles, ghostRect: true,
    });
    tool.move({ x: 2, y: 2 });
    let pv = app.renderer.overlay.preview;
    expect(pv.plan).toBe(plan);
    expect(pv.rect).toEqual({ x0: 2, y0: 2, x1: 2, y1: 2 });
    expect(pv.label).toBe(ghostLabel('Remove: 1 road, 1 house', money(-40)));
    tool.down({ x: 2, y: 2 });
    tool.move({ x: 4, y: 5 });
    pv = app.renderer.overlay.preview;
    expect(pv.rect).toEqual({ x0: 2, y0: 2, x1: 4, y1: 5 });
    expect(pv.tiles.length).toBe(12);
  });

  test('demolish without a plan keeps the plain diamonds (no plan, no road type)', () => {
    const { app } = fakeApp({ ok: true, cost: 0 });
    const tool = createLineTool(app, {
      id: 'demolish', label: 'Demolish', sound: 'demolish', hint: '',
      command: (g, x0, y0, x1, y1, opts) => g.demolish(x0, y0, x1, y1, opts),
      tiles: rectTiles, ghostRect: true,
    });
    tool.move({ x: 5, y: 5 });
    const pv = app.renderer.overlay.preview;
    expect(pv.plan).toBeUndefined();
    expect(pv.roadType).toBeUndefined();
    expect(pv.tiles).toEqual([{ x: 5, y: 5 }]);
  });
});

describe('demolish plan trims (lead fix)', () => {
  test('a remove tile that keeps road is a trim: not drawn, not counted', () => {
    const plan = [
      { x: 1, y: 1, op: 'remove', layer: 'road', road: 0, kind: 'road' },
      { x: 2, y: 1, op: 'remove', layer: 'road', road: 2 },
    ];
    expect(planSummary(plan)).toBe('Remove: 1 road');
    const map = { width: 4, height: 4, tiles: Array.from({ length: 16 }, () => ({ road: 10 })) };
    const items = planItems(plan, map);
    expect(items.length).toBe(1);
    expect(items[0].mask).toBe(10); // drawn as the current road, in red
  });
  test('roundabout island is named, not "tile"', () => {
    expect(planSummary([{ x: 1, y: 1, op: 'build', layer: 'other', island: true }])).toBe('Build: 1 island');
  });
});

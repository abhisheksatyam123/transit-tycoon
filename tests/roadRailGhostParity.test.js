/**
 * Parity tests for Road & Rail Ghost vs. Final Outcome:
 * 1. RCT curve/tunnel/bridge/level preview emits valid build/level plan items, path, and bridgeType.
 * 2. Upgrade mode omits path; single-tile rail hover/preview uses choosePiece matching up().
 * 3. ghostRibbonPoints respects SHAPE_MIN_RUN = 3 interior tiles, pins boundary midpoints, and splits at junctions.
 * 4. drawPlanGhost renders procedural rail ghost strokes (sleepers + parallel rails) without throwing.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { createRoadTool } from '../js/ui/tools/road.js';
import { createRailTool } from '../js/ui/tools/rail.js';
import { HALF_W, HALF_H } from '../js/renderer/iso.js';
import { planItems, planSummary, drawPlanGhost } from '../js/renderer/layers/buildGhost.js';
import { ghostRibbonPoints, splitGhostPath } from '../js/renderer/layers/ghostRibbon.js';
import { ellipseRun } from '../js/renderer/net/shapeFit.js';
import { routeFor } from '../js/simulation/shapes.js';

function cleanFlatGame(seed = 71) {
  const g = flatGame(seed);
  for (const t of g.state.map.tiles) {
    t.terrain = 'grass';
    t.height = 1;
    t.road = 0; t.rail = 0; t.tram = 0;
    delete t.building; delete t.elec;
    delete t.tunnel; delete t.bridgeDeck; delete t.overBridge;
  }
  return g;
}

function makeApp(g) {
  return {
    game: g,
    renderer: {
      overlay: {},
      heights: { centerH: () => 1, tileCorners: () => [1, 1, 1, 1] },
      camera: {
        screenToWorld: (sx, sy) => ({ x: sx, y: sy }),
      },
    },
    ui: { updateHint() {} },
    toast() {},
    exec(res) { return !!(res && res.ok); },
  };
}

function mockCtx() {
  const calls = { beginPath: 0, moveTo: 0, lineTo: 0, stroke: 0, fill: 0, strokeStyles: [] };
  const ctx = {
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowColor: '',
    shadowBlur: 0,
    fillStyle: '',
    _strokeStyle: '',
    get strokeStyle() { return this._strokeStyle; },
    set strokeStyle(v) { this._strokeStyle = v; calls.strokeStyles.push(v); },
    save() {},
    restore() {},
    setLineDash() {},
    beginPath() { calls.beginPath++; },
    closePath() {},
    moveTo() { calls.moveTo++; },
    lineTo() { calls.lineTo++; },
    stroke() { calls.stroke++; },
    fill() { calls.fill++; },
    fillRect() {},
    strokeRect() {},
    arc() {},
  };
  return { ctx, calls };
}

describe('RCT preview plan parity in lineDrag.js', () => {
  test('RCT ground curve preview emits op: build, valid layer, non-null mask, and path', () => {
    const g = cleanFlatGame(71);
    const app = makeApp(g);
    const roadTool = createRoadTool(app);
    roadTool.setOption('shape', 'curve');
    roadTool.setOption('rctPiece', 'right_med');

    // Hover before clicking (move path)
    roadTool.move({ x: 10, y: 10 });
    let pv = app.renderer.overlay.preview;
    expect(pv.ok).toBe(true);
    expect(Array.isArray(pv.path)).toBe(true);
    expect(pv.path.length).toBeGreaterThanOrEqual(3);
    let items = planItems(pv.plan, g.state.map);
    expect(items.length).toBe(pv.tiles.length);
    expect(items.every((it) => it.op === 'build' && it.layer === 'road' && Number.isInteger(it.mask) && it.mask > 0)).toBe(true);
    expect(planSummary(pv.plan)).toContain('Build:');

    // Click to set cursor (syncRctPreview path)
    roadTool.down({ x: 10, y: 10 });
    pv = app.renderer.overlay.preview;
    expect(pv.ok).toBe(true);
    expect(Array.isArray(pv.path)).toBe(true);
    items = planItems(pv.plan, g.state.map);
    expect(items.every((it) => it.op === 'build' && it.layer === 'road' && Number.isInteger(it.mask) && it.mask > 0)).toBe(true);

    // Rail RCT curve
    const railTool = createRailTool(app);
    railTool.setOption('shape', 'curve');
    railTool.setOption('rctPiece', 'left_med');
    railTool.down({ x: 18, y: 18 });
    pv = app.renderer.overlay.preview;
    expect(pv.ok).toBe(true);
    expect(Array.isArray(pv.path)).toBe(true);
    const railItems = planItems(pv.plan, g.state.map);
    expect(railItems.every((it) => it.op === 'build' && it.layer === 'rail' && Number.isInteger(it.mask) && it.mask > 0)).toBe(true);
    expect(planSummary(pv.plan)).toContain('track');
  });

  test('RCT tunnel and levelTiles preview emit tunnel level and op: level entries', () => {
    const g = cleanFlatGame(72);
    const map = g.state.map;
    // Create a hill at x = 12..14, y = 10 for auto-tunnel (entry/exit at height 2, core at height 3)
    for (let y = 9; y <= 11; y++) {
      map.tiles[y * map.width + 12].height = 2;
      map.tiles[y * map.width + 13].height = 3;
      map.tiles[y * map.width + 14].height = 2;
    }
    const app = makeApp(g);
    const railTool = createRailTool(app);
    railTool.setOption('shape', 'curve');
    railTool.setOption('rctPiece', 'straight');
    railTool.down({ x: 12, y: 10 });
    // Cursor elev is 2 at (12,10); move cursor back to (11,10) at elev 1 facing East (dir=1)
    // Instead, start on (11,10) elev 1, build straight into (12,10)
    // Actually rctBuilder planTunnelPiece triggers when cursor is ON the rising tile (12,10) at elev 1
    // Simulate by clicking (11,10) then rctBuild to advance cursor to (12,10) elev 1
    railTool.down({ x: 11, y: 10 });
    railTool.setOption('rctBuild');
    const pvTunnel = app.renderer.overlay.preview;
    expect(pvTunnel.ok).toBe(true);
    const tunnelItems = planItems(pvTunnel.plan, map);
    expect(tunnelItems.some((it) => it.level === 'tunnel')).toBe(true);
    expect(pvTunnel.path).toBeUndefined();

    // Level ground on uneven terrain
    const g2 = cleanFlatGame(73);
    g2.state.map.tiles[12 * g2.state.map.width + 12].height = 3;
    const app2 = makeApp(g2);
    const roadTool = createRoadTool(app2);
    roadTool.setOption('shape', 'curve');
    roadTool.setOption('rctPiece', 'right_med');
    roadTool.setOption('rctLevel', true);
    roadTool.down({ x: 11, y: 12 });
    const pvLevel = app2.renderer.overlay.preview;
    expect(pvLevel.ok).toBe(true);
    const lvItems = planItems(pvLevel.plan, g2.state.map);
    expect(lvItems.some((it) => it.op === 'level' && it.layer === 'other' && it.kind === 'ground')).toBe(true);
    expect(planSummary(pvLevel.plan)).toContain('Level ground:');
  });

  test('upgrade mode omits path in preview(), and single-tile rail preview uses choosePiece()', () => {
    const g = cleanFlatGame(74);
    g.buildRoad(10, 10, 14, 10, { roadType: 'street' });
    const app = makeApp(g);
    const roadTool = createRoadTool(app);
    roadTool.setOption('roadType', 'avenue');
    roadTool.setOption('upgrade', true);
    roadTool.down({ x: 10, y: 10 });
    roadTool.move({ x: 14, y: 12 });
    expect(app.renderer.overlay.preview.path).toBeUndefined();

    // Single-tile rail preview uses choosePiece just like up()
    const railTool = createRailTool(app);
    // For tile (10, 10) at height 1: screen centre is (0, 20*HALF_H - HEIGHT_STEP).
    // Offset slightly in +x/+y screen space so u,v differ cleanly between X and Y halves.
    const tx = 20, ty = 20;
    const cx = (tx - ty) * HALF_W;
    const cy = (tx + ty) * HALF_H - 1 * 8; // HEIGHT_STEP = 8
    railTool.down({ x: tx, y: ty, sx: cx + 10, sy: cy - 2 });
    const pvA = app.renderer.overlay.preview;
    const maskA = planItems(pvA.plan, g.state.map)[0].rail;
    railTool.move({ x: tx, y: ty, sx: cx - 10, sy: cy - 2 });
    const pvB = app.renderer.overlay.preview;
    const maskB = planItems(pvB.plan, g.state.map)[0].rail;
    expect(maskA).not.toBe(maskB);
    expect([5, 10]).toContain(maskA);
    expect([5, 10]).toContain(maskB);
  });
});

describe('ghostRibbonPoints SHAPE_MIN_RUN and junction splitting', () => {
  test('only applies ellipseRun when interior run >= 3 tiles, and pins boundary midpoints when !ends', () => {
    const geom = [10, 10, 4, 4];
    // 4-tile path with both ends joined -> only 2 interior tiles (< SHAPE_MIN_RUN = 3), so NOT ellipseRun
    const p4 = [{ x: 6, y: 10 }, { x: 6, y: 9 }, { x: 7, y: 9 }, { x: 7, y: 8 }];
    const pts4 = ghostRibbonPoints(p4, false, 2, { start: false, end: false }, geom);
    const directEllipse4 = ellipseRun(geom, p4.slice(1, 3).map((p) => [p.x, p.y]), [6, 9.5], [7, 8.5]);
    expect(pts4.slice(2, -2)).not.toEqual(directEllipse4);

    // 5-tile path with both ends joined -> 3 interior tiles (>= SHAPE_MIN_RUN = 3), uses ellipseRun with pinned midpoints
    const p5 = [{ x: 6, y: 10 }, { x: 6, y: 9 }, { x: 7, y: 9 }, { x: 7, y: 8 }, { x: 8, y: 8 }];
    const pts5 = ghostRibbonPoints(p5, false, 2, { start: false, end: false }, geom);
    const expectedMid = ellipseRun(geom, p5.slice(1, 4).map((p) => [p.x, p.y]), [6, 9.5], [7.5, 8]);
    expect([pts5[0], pts5[1]]).toEqual([6, 10]);
    expect([pts5[pts5.length - 2], pts5[pts5.length - 1]]).toEqual([8, 8]);
    expect(pts5.slice(2, -2)).toEqual(expectedMid);
  });

  test('splitGhostPath splits at intermediate existing road junctions and rail crossings', () => {
    const g = cleanFlatGame(75);
    const map = g.state.map;
    // Existing E-W road at y = 10 (including x = 12)
    g.buildRoad(8, 10, 16, 10, { roadType: 'street' });
    // Existing E-W rail at y = 14 (crossing at x = 12)
    g.buildRail(8, 14, 16, 14);

    // 4-connected path from (12, 8) south to (12, 16) crossing both y=10 and y=14
    const path = [];
    for (let y = 8; y <= 16; y++) path.push({ x: 12, y });

    const segs = splitGhostPath(path, map);
    expect(segs.length).toBe(3);
    expect(segs[0].path).toEqual([{ x: 12, y: 8 }, { x: 12, y: 9 }, { x: 12, y: 10 }]);
    expect(segs[0].junctionEnd).toBe(true);
    expect(segs[1].path).toEqual([{ x: 12, y: 10 }, { x: 12, y: 11 }, { x: 12, y: 12 }, { x: 12, y: 13 }, { x: 12, y: 14 }]);
    expect(segs[1].junctionStart).toBe(true);
    expect(segs[1].junctionEnd).toBe(true);
    expect(segs[2].path).toEqual([{ x: 12, y: 14 }, { x: 12, y: 15 }, { x: 12, y: 16 }]);
    expect(segs[2].junctionStart).toBe(true);
  });
});

describe('drawPlanGhost rail track rendering', () => {
  test('draws procedural rail sleepers and parallel rail strokes without throwing', () => {
    const g = cleanFlatGame(76);
    const { ctx, calls } = mockCtx();
    const pv = {
      ok: true,
      plan: [
        { x: 10, y: 10, op: 'build', layer: 'rail', rail: 10, level: null },
        { x: 11, y: 10, op: 'build', layer: 'rail', rail: 12, level: null },
        { x: 11, y: 11, op: 'build', layer: 'rail', rail: 5, level: null },
      ],
    };
    const drawn = drawPlanGhost(ctx, g.state.map, null, pv);
    expect(drawn).toBe(3);
    // Sleepers + 2 rails per tile = multiple stroke calls beyond the 3 tile diamonds
    expect(calls.stroke).toBeGreaterThan(9);
    expect(calls.strokeStyles.some((s) => s.includes('120,85,55'))).toBe(true);
    expect(calls.strokeStyles.some((s) => s.includes('226,232,240'))).toBe(true);
  });
});

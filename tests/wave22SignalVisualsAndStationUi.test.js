/**
 * Wave 22: Signal aspect renderer, reserved-track tinting, tileInfo signal metadata,
 * signal tool kind helpers, station platform/transfer/status helpers, and bottleneck signal-stall detection.
 */
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { MAX_WAITING, TICKS_PER_DAY } from '../js/simulation/constants.js';
import {
  ASPECT_COLORS,
  normalizeSignalAspect,
  aspectLampColor,
  drawSignalPost,
  drawReservedTracks,
} from '../js/renderer/layers/signals.js';
import { tileInfo } from '../js/simulation/queries.js';
import { createSignalTool, KINDS } from '../js/ui/tools/signal.js';
import {
  stationPlatformSummary,
  cargoPressureSummary,
  vehicleServingStatus,
} from '../js/ui/windows/station.js';
import { collectBottlenecks, SIGNAL_STALL_TICKS } from '../js/renderer/layers/bottlenecks.js';

/** Minimal Canvas 2D recording mock for pure render-layer verification. */
function makeMockCtx() {
  const ops = [];
  let fillStyle = '#000000';
  let strokeStyle = '#000000';
  let lineWidth = 1;
  let lineCap = 'butt';
  let path = [];
  return {
    ops,
    get fillStyle() { return fillStyle; },
    set fillStyle(v) { fillStyle = v; },
    get strokeStyle() { return strokeStyle; },
    set strokeStyle(v) { strokeStyle = v; },
    get lineWidth() { return lineWidth; },
    set lineWidth(v) { lineWidth = v; },
    get lineCap() { return lineCap; },
    set lineCap(v) { lineCap = v; },
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    translate(x, y) { ops.push({ op: 'translate', x, y }); },
    scale(x, y) { ops.push({ op: 'scale', x, y }); },
    beginPath() { path = []; },
    moveTo(x, y) { path.push({ cmd: 'M', x, y }); },
    lineTo(x, y) { path.push({ cmd: 'L', x, y }); },
    closePath() { path.push({ cmd: 'Z' }); },
    arc(x, y, r) { path.push({ cmd: 'arc', x, y, r }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle, lineWidth }); },
    fill() { ops.push({ op: 'fill', fillStyle, path: [...path] }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle, lineWidth, path: [...path] }); },
  };
}

describe('Wave 22 signal aspect renderer & reserved-track tinting', () => {
  test('drawSignalPost renders green, amber (#f59e0b), and red lamps for block and path signals', () => {
    expect(normalizeSignalAspect('amber')).toBe('amber');
    expect(normalizeSignalAspect(true)).toBe('red');
    expect(normalizeSignalAspect(false)).toBe('green');
    expect(aspectLampColor('amber')).toBe('#f59e0b');
    expect(ASPECT_COLORS.amber).toBe('#f59e0b');

    for (const aspect of ['green', 'amber', 'red']) {
      const ctx = makeMockCtx();
      drawSignalPost(ctx, 100, 80, aspect, 'block', 0, 1);
      const lamp = ctx.ops.find((o) => o.op === 'fill' && o.path.some((p) => p.cmd === 'arc'));
      expect(lamp).toBeTruthy();
      expect(lamp.fillStyle).toBe(ASPECT_COLORS[aspect]);

      const pathCtx = makeMockCtx();
      drawSignalPost(pathCtx, 100, 80, aspect, 'path', 2, 1);
      const pathLamps = pathCtx.ops.filter((o) => o.op === 'fill' && o.path.some((p) => p.cmd === 'arc'));
      const pathLens = pathLamps.filter((o) => o.path.some((p) => p.cmd === 'arc' && p.r < 4));
      expect(pathLens.length).toBe(2);
      expect(pathLamps.every((l) => l.fillStyle === ASPECT_COLORS[aspect])).toBe(true);
    }
  });

  test('drawPreSignal draws dark bezel + crisp 2px lamp and aligns dir arrow to (sx, sy) for side +1 and -1', () => {
    const ctxRight = makeMockCtx();
    drawSignalPost(ctxRight, 120, 90, 'amber', 'entry', 2, 1);
    const arcsRight = ctxRight.ops.filter((o) => o.op === 'fill' && o.path.some((p) => p.cmd === 'arc'));
    // dark bezel (r=3) + crisp lamp (r=2, amber)
    expect(arcsRight.some((a) => a.fillStyle === '#111827' && a.path[0].r === 3)).toBe(true);
    expect(arcsRight.some((a) => a.fillStyle === '#f59e0b' && a.path[0].r === 2)).toBe(true);

    const ctxLeft = makeMockCtx();
    drawSignalPost(ctxLeft, 120, 90, 'amber', 'entry', 2, -1);
    const arrowRight = ctxRight.ops.find((o) => o.op === 'fill' && o.fillStyle === '#f9fafb' && o.path.some((p) => p.cmd === 'M'));
    const arrowLeft = ctxLeft.ops.find((o) => o.op === 'fill' && o.fillStyle === '#f9fafb' && o.path.some((p) => p.cmd === 'M'));
    expect(arrowRight).toBeTruthy();
    expect(arrowLeft).toBeTruthy();
    // Anchor must be (sx, sy) regardless of post side (+1 vs -1)
    expect(arrowLeft.path).toEqual(arrowRight.path);
  });

  test('drawReservedTracks tints live reserved rail tiles and skips stale or non-rail entries', () => {
    const W = 8, H = 8;
    const tiles = Array.from({ length: W * H }, () => ({ terrain: 'grass', height: 0, rail: 0 }));
    const k1 = 3 * W + 2;
    const k2 = 3 * W + 3;
    const kStale = 3 * W + 4;
    const kNoRail = 4 * W + 4;
    tiles[k1].rail = 2 | 8; // E-W straight
    tiles[k2].rail = 2 | 8;
    tiles[kStale].rail = 2 | 8;
    const state = {
      map: { width: W, height: H, tiles },
      vehicles: [{ id: 42, kind: 'train' }],
      resv: { [k1]: 42, [k2]: 42, [kStale]: 999, [kNoRail]: 42 },
    };

    const ctx = makeMockCtx();
    const drawn = drawReservedTracks(ctx, state, null, { x0: 0, x1: 7, y0: 0, y1: 7 });
    expect(drawn).toBe(2);
    const strokes = ctx.ops.filter((o) => o.op === 'stroke');
    expect(strokes.length).toBe(2);
    expect(strokes[0].strokeStyle).toContain('245, 158, 11');
  });
});

describe('Wave 22 tileInfo signal metadata & signal tool helpers', () => {
  test('tileInfo includes signal kind, direction, live aspect, and reservation owner', () => {
    const g = Game.create({ seed: 3, width: 24, height: 24, townCount: 2, industryCount: 2 });
    const state = g.state;
    const W = state.map.width;
    const x = 6, y = 6;
    const k = y * W + x;
    state.map.tiles[k].rail = 2 | 8;
    state.map.tiles[k].signal = { type: 'path', dir: 2 };
    state.vehicles.push({ id: 77, name: 'Mallard Express', kind: 'train', tx: x, ty: y, state: 'running' });
    state.resv = { [k]: 77 };

    const info = tileInfo(state, x, y);
    expect(info.signal).toBeTruthy();
    expect(info.signal.kind).toBe('path');
    expect(info.signal.dir).toBe(2);
    expect(info.signal.direction).toBe('E');
    expect(['green', 'amber', 'red']).toContain(info.signal.aspect);
    expect(info.signal.reservedBy).toBe(77);
    expect(info.signal.reservedByName).toBe('Mallard Express');
    expect(info.lines.some((l) => l.includes('Signal: Path (E)'))).toBe(true);
    expect(info.lines.some((l) => l.includes('Reserved by: Mallard Express'))).toBe(true);
  });

  test('signal tool exposes KINDS, getKind, setKind, S-key cycle, and clear hint text', () => {
    const g = Game.create({ seed: 4, width: 24, height: 24, townCount: 1, industryCount: 1 });
    let hintUpdates = 0;
    const app = {
      game: g,
      renderer: { overlay: {} },
      ui: { updateHint() { hintUpdates++; } },
      exec() {},
    };
    const tool = createSignalTool(app);
    expect(Array.isArray(KINDS)).toBe(true);
    expect(tool.KINDS).toEqual(KINDS);
    expect(tool.getKind()).toBe('block');
    expect(tool.hint).toContain('Signal [block]');
    expect(tool.hint).toContain('press S');

    expect(tool.setKind('path')).toBe(true);
    expect(tool.getKind()).toBe('path');
    expect(tool.hint).toContain('Signal [path]');
    expect(tool.setKind('invalid_kind')).toBe(false);
    expect(tool.getKind()).toBe('path');

    expect(tool.key({ key: 'S' })).toBe(true);
    expect(tool.getKind()).toBe('entry');
    expect(hintUpdates).toBeGreaterThanOrEqual(2);
  });
});

describe('Wave 22 station throughput helpers & bottleneck signal-stall detection', () => {
  test('stationPlatformSummary counts occupied/total platforms, max length, and overhang warnings', () => {
    const g = Game.create({ seed: 5, width: 24, height: 24, townCount: 1, industryCount: 1 });
    const state = g.state;
    state.settings = { ...(state.settings || {}), platformLength: true };
    const W = state.map.width;
    const st = {
      id: 10,
      name: 'Central',
      x: 5,
      y: 5,
      kinds: { rail: true },
      tiles: [
        // Platform 1: (5,5)-(6,5) length 2
        { x: 5, y: 5, kind: 'rail', axis: 'x' },
        { x: 6, y: 5, kind: 'rail', axis: 'x' },
        // Platform 2: (5,6)-(6,6) length 2
        { x: 5, y: 6, kind: 'rail', axis: 'x' },
        { x: 6, y: 6, kind: 'rail', axis: 'x' },
      ],
    };
    for (const t of st.tiles) {
      state.map.tiles[t.y * W + t.x].rail = 2 | 8;
      state.map.tiles[t.y * W + t.x].building = { type: 'station', stationId: 10, kind: 'rail', axis: 'x' };
    }
    const longTrain = {
      id: 501,
      name: 'Coal Hauler',
      kind: 'train',
      state: 'loading',
      tx: 5,
      ty: 5,
      wagons: 6, // (6 + 1) * 0.5 = 3.5 tiles > 2 tiles platform
      orders: [{ stationId: 10 }],
    };
    state.vehicles.push(longTrain);

    const summary = stationPlatformSummary(state, st, [longTrain]);
    expect(summary.totalPlatforms).toBe(2);
    expect(summary.occupiedPlatforms).toBe(1);
    expect(summary.maxLength).toBe(2);
    expect(summary.overhangCount).toBe(1);
    expect(summary.overhangVehicles[0].name).toBe('Coal Hauler');
  });

  test('cargoPressureSummary reports transfer share and % of MAX_WAITING', () => {
    const packets = [
      { amount: 2000 },
      { amount: 1600, xfer: true },
    ];
    const p = cargoPressureSummary(packets);
    expect(p.total).toBe(3600);
    expect(p.transfer).toBe(1600);
    expect(p.transferPct).toBe(44);
    expect(p.capPct).toBe(Math.round((3600 / MAX_WAITING) * 100));
    expect(p.nearCap).toBe(true);
  });

  test('vehicleServingStatus distinguishes docked/loading vs signal-blocked trains', () => {
    const st = { id: 10, tiles: [{ x: 5, y: 5, kind: 'rail' }] };
    const docked = { id: 1, kind: 'train', state: 'loading', tx: 5, ty: 5 };
    const sigBlocked = { id: 2, kind: 'train', state: 'running', tx: 3, ty: 5, blockedBy: -1, blockedTicks: 12 };
    const stalled = { id: 3, kind: 'train', state: 'running', tx: 2, ty: 5, blockedTicks: TICKS_PER_DAY / 2 };
    const moving = { id: 4, kind: 'train', state: 'running', tx: 1, ty: 5, blockedTicks: 0 };

    expect(vehicleServingStatus({}, docked, st).code).toBe('docked');
    expect(vehicleServingStatus({}, sigBlocked, st).code).toBe('signal_blocked');
    expect(vehicleServingStatus({}, stalled, st).code).toBe('signal_blocked');
    expect(vehicleServingStatus({}, moving, st).code).toBe('running');
  });

  test('collectBottlenecks flags signal-stalled and deadlocked trains at TICKS_PER_DAY / 2', () => {
    const state = {
      stations: [],
      vehicles: [
        { id: 101, kind: 'train', tx: 4, ty: 4, state: 'running', blockedTicks: SIGNAL_STALL_TICKS, blockedBy: -1, profitLastYear: 500 },
        { id: 102, kind: 'train', tx: 5, ty: 4, state: 'running', blockedTicks: SIGNAL_STALL_TICKS + 10, blockedBy: 101, profitLastYear: 500 },
        { id: 103, kind: 'train', tx: 6, ty: 4, state: 'running', blockedTicks: SIGNAL_STALL_TICKS - 1, blockedBy: -1, profitLastYear: 500 },
        { id: 104, kind: 'train', tx: 7, ty: 4, state: 'depot', blockedTicks: SIGNAL_STALL_TICKS + 50, blockedBy: -1, profitLastYear: 500 },
      ],
    };
    const b = collectBottlenecks(state);
    expect(b.vehicles.length).toBe(2);
    expect(b.vehicles.find((v) => v.id === 101)).toEqual({ id: 101, x: 4, y: 4, severity: 'high', reason: 'signal-blocked' });
    expect(b.vehicles.find((v) => v.id === 102)).toEqual({ id: 102, x: 5, y: 4, severity: 'high', reason: 'deadlocked' });
  });
});

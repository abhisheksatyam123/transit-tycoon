import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { capture, rotateBlueprint, rotBit, planPaste, saveBlueprint, listBlueprints, deleteBlueprint, BLUEPRINT_MAX } from '../js/simulation/blueprint.js';

/** Small line: rail 10..16 on y=20 with a station at x=12, a block signal at x=14, a rail depot at (18,21) facing north. */
function buildSource(game) {
  const r = [
    game.buildRail(10, 20, 16, 20),
    game.buildRailStation(12, 20, 'x', 1),
    game.buildSignal(14, 20, {}),
    game.buildDepot(18, 21, 'rail', 1),
  ];
  for (const x of r) if (!x.ok) throw new Error('setup failed: ' + x.error);
}

/** Bits and building type of a tile, for comparing layouts. */
function sig(game, x, y) {
  const t = game.state.map.tiles[y * game.state.map.width + x];
  return { rail: t.rail | 0, road: t.road | 0, signal: t.signal ? JSON.stringify(t.signal) : null, b: t.building ? t.building.type + ':' + (t.building.kind || '') : null };
}

describe('capture', () => {
  test('copies rail, station, signal and depot relative to the rect', () => {
    const game = flatGame(7);
    buildSource(game);
    const c = capture(game.state, { x0: 9, y0: 19, x1: 19, y1: 22 });
    expect(c.ok).toBe(true);
    const bp = c.blueprint;
    expect(bp.w).toBe(9); // rail x 10..16, depot x 18 -> dx 0..8
    expect(bp.h).toBe(2); // rail y=20, depot y=21 -> dy 0..1
    const at = (dx, dy) => bp.tiles.find((q) => q.dx === dx && q.dy === dy);
    expect(at(2, 0).stop).toEqual({ kind: 'rail', axis: 'x' }); // station x=12
    expect(at(4, 0).sig).toEqual({ type: 'block' }); // signal x=14
    expect(at(8, 1).depot).toEqual({ kind: 'rail', dir: 1 }); // depot x=18,y=21
    expect(at(0, 0).rail).toBe(2); // track end at x=10 points east
    expect(bp.tiles.every((q) => q.h === 0)).toBe(true);
  });

  test('empty area is refused', () => {
    const game = flatGame(7);
    expect(capture(game.state, { x0: 40, y0: 30, x1: 41, y1: 31 }).ok).toBe(false);
  });
});

describe('rotation', () => {
  test('rotBit turns N->E->S->W', () => {
    expect([1, 2, 4, 8].map((b) => rotBit(b, 1))).toEqual([2, 4, 8, 1]);
    expect(rotBit(1, 4)).toBe(1);
  });
  test('four quarter turns restore the blueprint', () => {
    const game = flatGame(7);
    buildSource(game);
    const bp = capture(game.state, { x0: 9, y0: 19, x1: 19, y1: 22 }).blueprint;
    expect(rotateBlueprint(rotateBlueprint(rotateBlueprint(rotateBlueprint(bp, 1), 1), 1), 1)).toEqual(bp);
  });
});

describe('paste', () => {
  test('paste at another place reproduces the same tile bits', () => {
    const game = flatGame(7);
    buildSource(game);
    const bp = capture(game.state, { x0: 9, y0: 19, x1: 19, y1: 22 }).blueprint;
    const res = game.pasteBlueprint(bp, 30, 20, 0);
    expect(res.ok).toBe(true);
    expect(sig(game, 30, 20).rail).toBe(sig(game, 10, 20).rail);
    expect(sig(game, 30, 20).rail).toBe(sig(game, 10, 20).rail);
    expect(sig(game, 30, 20).b).toBe(null);
    expect(sig(game, 32, 20).b).toBe('station:rail');
    expect(sig(game, 32, 20).rail).toBe(sig(game, 12, 20).rail);
    expect(sig(game, 34, 20).signal).toBe(sig(game, 14, 20).signal);
    expect(sig(game, 38, 21).b).toBe('depot:rail');
    expect(sig(game, 38, 20).rail).toBe(sig(game, 18, 20).rail);
  });

  test('rotated 90 degrees: bits, stop axis and depot direction turn clockwise', () => {
    const game = flatGame(7);
    buildSource(game);
    const bp = capture(game.state, { x0: 9, y0: 19, x1: 19, y1: 22 }).blueprint;
    const rb = rotateBlueprint(bp, 1);
    const plan = planPaste(game.state, bp, 42, 14, 1);
    expect(plan.ok).toBe(true);
    const res = game.pasteBlueprint(bp, 42, 14, 1);
    expect(res.ok).toBe(true);
    // rotated stop record is on y-axis; the station tile sits at the rotated offset
    const stop = rb.tiles.find((q) => q.stop);
    expect(stop.stop.axis).toBe('y');
    expect(sig(game, 42 + stop.dx, 14 + stop.dy).b).toBe('station:rail');
    const depot = rb.tiles.find((q) => q.depot);
    expect(depot.depot.dir).toBe(2); // N -> E
    const t = game.state.map.tiles[(14 + depot.dy) * game.state.map.width + 42 + depot.dx];
    expect(t.building.type).toBe('depot');
    expect(t.building.dir).toBe(2);
  });

  test('cost equals the dry run and is charged once', () => {
    const game = flatGame(7);
    buildSource(game);
    const bp = capture(game.state, { x0: 9, y0: 19, x1: 19, y1: 22 }).blueprint;
    const dry = game.planBlueprint(bp, 30, 20, 0);
    expect(dry.ok).toBe(true);
    const before = game.state.company.money;
    const res = game.pasteBlueprint(bp, 30, 20, 0);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(dry.cost);
    expect(before - game.state.company.money).toBe(dry.cost);
  });

  test('blocked paste is refused with error tiles and changes nothing', () => {
    const game = flatGame(7);
    buildSource(game);
    const bp = capture(game.state, { x0: 9, y0: 19, x1: 19, y1: 22 }).blueprint;
    const blocker = game.state.map.tiles[20 * game.state.map.width + 31];
    blocker.building = { type: 'house' };
    const before = game.state.company.money;
    const plan = planPaste(game.state, bp, 30, 20, 0);
    expect(plan.ok).toBe(false);
    expect(plan.errors.some((e) => e.x === 31 && e.y === 20)).toBe(true);
    const res = game.pasteBlueprint(bp, 30, 20, 0);
    expect(res.ok).toBe(false);
    expect(game.state.company.money).toBe(before);
    expect(sig(game, 30, 20).rail).toBe(0);
  });

  test('paste refused when ground heights differ from the pattern', () => {
    const game = flatGame(7);
    buildSource(game);
    const bp = capture(game.state, { x0: 9, y0: 19, x1: 19, y1: 22 }).blueprint;
    game.state.map.tiles[20 * game.state.map.width + 33].height = 2;
    const plan = planPaste(game.state, bp, 30, 20, 0);
    expect(plan.ok).toBe(false);
    expect(plan.errors.some((e) => e.x === 33 && e.y === 20)).toBe(true);
  });

  test('undo removes the pasted layout and refunds its cost', () => {
    const game = flatGame(7);
    buildSource(game);
    const bp = capture(game.state, { x0: 9, y0: 19, x1: 19, y1: 22 }).blueprint;
    const before = game.state.company.money;
    expect(game.pasteBlueprint(bp, 30, 20, 0).ok).toBe(true);
    expect(game.state.company.money).toBeLessThan(before);
    const u = game.undoLastBuild();
    expect(u.ok).toBe(true);
    expect(game.state.company.money).toBe(before);
    expect(sig(game, 30, 20).rail).toBe(0);
    expect(sig(game, 32, 20).b).toBe(null);
    expect(sig(game, 34, 20).signal).toBe(null);
    expect(sig(game, 38, 21).b).toBe(null);
  });
});

describe('named list', () => {
  function memStore() {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
  }
  test('save, list, replace, delete and the max of 20', () => {
    const s = memStore();
    expect(saveBlueprint('a', { v: 1, w: 1, h: 1, tiles: [] }, s).ok).toBe(true);
    expect(listBlueprints(s).map((e) => e.name)).toEqual(['a']);
    saveBlueprint('a', { v: 1, w: 2, h: 1, tiles: [] }, s);
    expect(listBlueprints(s).length).toBe(1);
    for (let i = 1; i < BLUEPRINT_MAX; i++) saveBlueprint('n' + i, { v: 1, w: 1, h: 1, tiles: [] }, s);
    expect(saveBlueprint('overflow', { v: 1, w: 1, h: 1, tiles: [] }, s).ok).toBe(false);
    expect(deleteBlueprint('a', s).ok).toBe(true);
    expect(listBlueprints(s).length).toBe(BLUEPRINT_MAX - 1);
  });
});

describe('tool and flag', () => {
  test('flag default is on (shipped after visual review)', async () => {
    const { DEFAULT_FEATURES } = await import('../js/config/features.js');
    expect(DEFAULT_FEATURES.blueprints).toBe(true);
  });
  test('flag off: tool refuses and the toolbar hides the button; flag restored after', async () => {
    const { currentFeatures, setFeatures } = await import('../js/config/features.js');
    const { createBlueprintTool } = await import('../js/ui/tools/blueprint.js');
    const { toolShownForSettings } = await import('../js/ui/toolbar.js');
    const saved = currentFeatures();
    try {
      setFeatures({ blueprints: false });
      const game = flatGame(7);
      buildSource(game);
      const toasts = [];
      const app = { game, renderer: { overlay: {} }, toast: (m) => toasts.push(m), exec: () => true };
      const tool = createBlueprintTool(app);
      tool.down({ x: 9, y: 19 });
      tool.up({ x: 19, y: 22 });
      expect(toasts.some((m) => /switched off/.test(m))).toBe(true);
      expect(toolShownForSettings(game.state, 'blueprint')).toBe(false);
    } finally {
      setFeatures(saved);
    }
    expect(currentFeatures().blueprints).toBe(saved.blueprints);
  });
  test('copy drag then paste click through the tool (flag on)', async () => {
    const { currentFeatures, setFeatures } = await import('../js/config/features.js');
    const { createBlueprintTool } = await import('../js/ui/tools/blueprint.js');
    const saved = currentFeatures();
    setFeatures({ blueprints: true });
    try {
      const game = flatGame(7);
      buildSource(game);
      const toasts = [];
      const app = { game, renderer: { overlay: {} }, toast: (m) => toasts.push(m), exec: (res) => { if (!res.ok) toasts.push(res.error); return res.ok; } };
      const tool = createBlueprintTool(app);
      tool.down({ x: 9, y: 19 });
      tool.move({ x: 19, y: 22 });
      expect(app.renderer.overlay.preview.tiles.length).toBe(11 * 4);
      tool.up({ x: 19, y: 22 });
      const before = game.state.company.money;
      tool.move({ x: 30, y: 20 });
      expect(app.renderer.overlay.preview.ok).toBe(true);
      tool.up({ x: 30, y: 20 });
      expect(sig(game, 32, 20).b).toBe('station:rail');
      expect(game.state.company.money).toBeLessThan(before);
      expect(toasts.length).toBe(1); // the copy confirmation only
    } finally {
      setFeatures(saved);
    }
  });
});

describe('real event shapes and the app paths (browser-review regressions)', () => {
  test('preview carries a plan array (renderer draws exact ghost only when plan is an array)', async () => {
    const { setFeatures, currentFeatures } = await import('../js/config/features.js');
    const { createBlueprintTool } = await import('../js/ui/tools/blueprint.js');
    const saved = currentFeatures();
    setFeatures({ blueprints: true });
    try {
      const game = flatGame(7);
      buildSource(game);
      const app = { game, renderer: { overlay: {} }, toast: () => {}, exec: () => true };
      const tool = createBlueprintTool(app);
      tool.down({ x: 9, y: 19, ctrl: false, sy: 0 });
      tool.up({ x: 19, y: 22, ctrl: false, cx: 0, cy: 0, sx: 0, sy: 0 });
      tool.move({ x: 30, y: 20, ctrl: false });
      const pv = app.renderer.overlay.preview;
      expect(Array.isArray(pv.plan)).toBe(true);
      expect(pv.plan.length).toBeGreaterThan(0);
      expect(pv.plan.every((p) => Number.isInteger(p.x) && Number.isInteger(p.y) && typeof p.op === 'string')).toBe(true);
      expect(pv.plan.some((p) => p.kind === 'station')).toBe(true);
    } finally { setFeatures(saved); }
  });

  test('R key refreshes the ghost at the last hovered tile without a mouse move', async () => {
    const { setFeatures, currentFeatures } = await import('../js/config/features.js');
    const { createBlueprintTool } = await import('../js/ui/tools/blueprint.js');
    const saved = currentFeatures();
    setFeatures({ blueprints: true });
    try {
      const game = flatGame(7);
      buildSource(game);
      const app = { game, renderer: { overlay: {} }, toast: () => {}, exec: () => true };
      const tool = createBlueprintTool(app);
      tool.down({ x: 9, y: 19 });
      tool.up({ x: 19, y: 22 });
      tool.move({ x: 30, y: 20 });
      expect(app.renderer.overlay.preview.label).toContain('(0°)');
      const handled = tool.key({ key: 'r', code: 'KeyR', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, preventDefault() {} });
      expect(handled).toBe(true);
      expect(app.renderer.overlay.preview.label).toContain('(90°)');
    } finally { setFeatures(saved); }
  });

  test('pasteBlueprint is an issue command in app.js (its cost/state refresh is wired like buildSignalSection)', () => {
    const src = require('fs').readFileSync(new URL('../js/ui/app.js', import.meta.url), 'utf8');
    expect(src.includes("'pasteBlueprint'")).toBe(true);
  });
});

describe('ghost plan == real paste (rot 0 and 90)', () => {
  /** Tile keys that differ between two map snapshots (fields a paste can change). */
  function changedTiles(before, after, W) {
    const out = new Set();
    before.forEach((t, i) => {
      const u = after[i];
      const a = JSON.stringify([t.rail | 0, t.road | 0, t.trk | 0, t.signal || null, t.building || null, t.owner || null, t.height | 0]);
      const b = JSON.stringify([u.rail | 0, u.road | 0, u.trk | 0, u.signal || null, u.building || null, u.owner || null, u.height | 0]);
      if (a !== b) out.add((i % W) + ',' + Math.floor(i / W));
    });
    return out;
  }
  for (const rot of [0, 1]) {
    test('rot ' + rot + ': ghost tiles are exactly the tiles the paste changes, at the same anchor', () => {
      const game = flatGame(7);
      buildSource(game);
      const bp = capture(game.state, { x0: 9, y0: 19, x1: 19, y1: 22 }).blueprint;
      const x = 40, y = 20;
      const W = game.state.map.width;
      const ghost = planPaste(game.state, bp, x, y, rot);
      expect(ghost.ok).toBe(true);
      const ghostSet = new Set(ghost.plan.map((p) => p.x + ',' + p.y));
      const before = game.state.map.tiles.map((t) => structuredClone(t));
      const res = game.pasteBlueprint(bp, x, y, rot);
      expect(res.ok).toBe(true);
      const changed = changedTiles(before, game.state.map.tiles, W);
      expect([...changed].sort()).toEqual([...ghostSet].sort());
      expect(res.cost).toBe(ghost.cost);
    });
  }
});

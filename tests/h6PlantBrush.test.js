/** H6: plant tool brush size, density, invalid-tile skip, dry-run == commit, prefs persistence. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { brushRect } from '../js/ui/tools/geometry.js';
import { clampPlantSize, parsePlantPrefs, savePlantPrefs, loadPlantPrefs, plantOptions, setPlantOptions, DENSITY_FRACTION } from '../js/ui/tools/plantOptions.js';
import { createPlantTool } from '../js/ui/tools/plant.js';

const map = { width: 64, height: 64 };

function fakeApp(game) {
  const app = {
    game,
    renderer: { overlay: { hover: null, preview: null } },
    exec(res) { app.last = res; },
    toast() {}, ui: { updateHint() {} },
  };
  return app;
}

describe('plant brush rect', () => {
  test('size clamped to 1..8 and rect clamped to map', () => {
    expect(clampPlantSize(0)).toBe(1);
    expect(clampPlantSize(99)).toBe(8);
    expect(brushRect({ x: 0, y: 0 }, 3, map)).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
    expect(brushRect({ x: 63, y: 63 }, 8, map).x1).toBe(63);
  });
});

describe('plant brush commit', () => {
  test('click plants every valid tile in the brush in one action; count and cost equal dry run', () => {
    const game = flatGame(1);
    const app = fakeApp(game);
    setPlantOptions(app, { size: 3, density: 'full' });
    const tool = createPlantTool(app);
    const t = { x: 20, y: 20 };
    const est = game.estimateTerraform('plant', brushRect(t, 3, game.state.map), { density: 1 });
    expect(est.ok).toBe(true);
    const before = game.state.company.money;
    tool.down(t); tool.up(t);
    expect(app.last.ok).toBe(true);
    expect(app.last.changes?.length ?? est.tiles).toBe(est.tiles);
    expect(est.tiles).toBe(9);
    expect(before - game.state.company.money).toBe(est.cost);
  });

  test('invalid tiles are skipped (building tile not planted, no error)', () => {
    const game = flatGame(2);
    const app = fakeApp(game);
    setPlantOptions(app, { size: 3, density: 'full' });
    const tool = createPlantTool(app);
    const t = { x: 30, y: 25 };
    const tile = game.state.map.tiles[25 * game.state.map.width + 30];
    tile.building = { type: 'test' };
    const est = game.estimateTerraform('plant', brushRect(t, 3, game.state.map), { density: 1 });
    expect(est.tiles).toBe(8);
    tool.down(t); tool.up(t);
    expect(app.last.ok).toBe(true);
    tile.building = null;
  });
});

describe('density', () => {
  test('sparse plants fewer trees than full and is deterministic', () => {
    const game = flatGame(3);
    const rect = { x0: 10, y0: 16, x1: 40, y1: 30 };
    const full = game.estimateTerraform('plant', rect, { density: DENSITY_FRACTION.full });
    const sparse = game.estimateTerraform('plant', rect, { density: DENSITY_FRACTION.sparse });
    const sparse2 = game.estimateTerraform('plant', rect, { density: DENSITY_FRACTION.sparse });
    expect(sparse.tiles).toBeLessThan(full.tiles);
    expect(sparse.tiles).toBeGreaterThan(0);
    expect(sparse.tiles).toBe(sparse2.tiles);
    expect(sparse.cost).toBeLessThan(full.cost);
  });

  test('sparse commit equals sparse dry run', () => {
    const game = flatGame(4);
    const rect = { x0: 10, y0: 16, x1: 30, y1: 25 };
    const dry = game.estimateTerraform('plant', rect, { density: 0.4 });
    const res = game.terraform('plant', rect, { density: 0.4 });
    expect(res.ok).toBe(true);
    expect(res.tiles).toBe(dry.tiles);
    expect(res.cost).toBe(dry.cost);
  });
});

describe('prefs', () => {
  test('parse clamps and defaults', () => {
    expect(parsePlantPrefs('{"size":42,"density":"sparse"}')).toEqual({ size: 8, density: 'sparse' });
    expect(parsePlantPrefs('garbage')).toEqual({ size: 1, density: 'full' });
    expect(parsePlantPrefs(null)).toEqual({ size: 1, density: 'full' });
  });

  test('save then load persists through localStorage', () => {
    const store = new Map();
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
    try {
      const app = fakeApp(flatGame(5));
      setPlantOptions(app, { size: 5, density: 'sparse' });
      expect(JSON.parse(store.get('tt.plant'))).toEqual({ size: 5, density: 'sparse' });
      expect(loadPlantPrefs()).toEqual({ size: 5, density: 'sparse' });
      savePlantPrefs({ size: 2, density: 'full' });
      expect(loadPlantPrefs()).toEqual({ size: 2, density: 'full' });
    } finally {
      delete globalThis.localStorage;
    }
  });
});

/**
 * Tests for the interactive Nation Building map tool controller
 * (`js/ui/tools/nationBuildingController.js`).
 */
import { describe, test, expect } from 'bun:test';
import { createNationBuildingTool } from '../js/ui/tools/nationBuildingController.js';
import { initNationProgress } from '../js/simulation/nationProgress.js';
import { initNationConstruction } from '../js/simulation/nationConstruction.js';

/** Build a small deterministic synthetic map for placement testing. */
function makeTestMap(width = 16, height = 16) {
  const tiles = new Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      tiles[y * width + x] = {
        terrain: x === 0 ? 'water' : 'grass',
        height: x === 0 ? 0 : 1,
        deposit: null,
        building: null,
      };
    }
  }
  return { width, height, tiles };
}

/** Place a deterministic geological deposit on a test map tile. */
function setDeposit(map, x, y, type, richness) {
  map.tiles[y * map.width + x].deposit = { type, richness };
}

/** Build a fresh mock App wired to a Nation Mode state. */
function makeMockApp({
  selectedNationBuildingId = 'flint_quarry',
  initialDepositsOn = false,
  useToast = true,
} = {}) {
  const state = { map: makeTestMap() };
  initNationProgress(state);
  initNationConstruction(state);

  const toasts = [];
  const statuses = [];
  let refreshCount = 0;
  const setToolCalls = [];

  const app = {
    selectedNationBuildingId,
    game: { state },
    renderer: {
      overlay: {
        deposits: initialDepositsOn,
        depositsFilter: null,
        nationPreview: null,
      },
    },
    refreshWindows() {
      refreshCount += 1;
    },
    setTool(toolId) {
      setToolCalls.push(toolId);
    },
  };

  if (useToast) {
    app.toast = (msg, kind) => {
      toasts.push({ msg, kind });
    };
  } else {
    app.setStatus = (msg) => {
      statuses.push(msg);
    };
  }

  return {
    app,
    state,
    toasts,
    statuses,
    getRefreshCount: () => refreshCount,
    setToolCalls,
  };
}

describe('createNationBuildingTool', () => {
  test('move(tile) populates nationPreview and auto-enables deposits + depositsFilter for extractors', () => {
    const { app, state } = makeMockApp({
      selectedNationBuildingId: 'flint_quarry',
      initialDepositsOn: false,
    });
    setDeposit(state.map, 4, 5, 'stone', 80);

    const tool = createNationBuildingTool(app);
    tool.move({ x: 4, y: 5 });

    const preview = app.renderer.overlay.nationPreview;
    expect(preview).not.toBeNull();
    expect(preview.ok).toBe(true);
    expect(preview.buildingId).toBe('flint_quarry');
    expect(preview.tileX).toBe(4);
    expect(preview.tileY).toBe(5);
    expect(app.renderer.overlay.deposits).toBe(true);
    expect(app.renderer.overlay.depositsFilter).toBe('stone');
  });

  test('move(tile) sets depositsFilter to coal when hovering coal_shaft extractor', () => {
    const { app, state } = makeMockApp({
      selectedNationBuildingId: 'coal_shaft',
      initialDepositsOn: false,
    });
    state.nation.unlocked.push('coal_mining_steam');
    setDeposit(state.map, 6, 6, 'coal', 90);

    const tool = createNationBuildingTool(app);
    tool.move({ x: 6, y: 6 });

    expect(app.renderer.overlay.nationPreview.ok).toBe(true);
    expect(app.renderer.overlay.deposits).toBe(true);
    expect(app.renderer.overlay.depositsFilter).toBe('coal');
  });

  test('move(tile) clears nationPreview when tile, building selection, or game state is missing', () => {
    const { app, state } = makeMockApp({ selectedNationBuildingId: 'flint_quarry' });
    setDeposit(state.map, 4, 5, 'stone', 80);

    const tool = createNationBuildingTool(app);
    tool.move({ x: 4, y: 5 });
    expect(app.renderer.overlay.nationPreview).not.toBeNull();

    tool.move(null);
    expect(app.renderer.overlay.nationPreview).toBeNull();

    tool.move({ x: 4, y: 5 });
    expect(app.renderer.overlay.nationPreview).not.toBeNull();

    app.selectedNationBuildingId = null;
    tool.move({ x: 4, y: 5 });
    expect(app.renderer.overlay.nationPreview).toBeNull();
  });

  test('down(tile) commits a valid construction site, invokes app.toast, refreshes preview and windows', () => {
    const { app, state, toasts, getRefreshCount } = makeMockApp({
      selectedNationBuildingId: 'flint_quarry',
    });
    setDeposit(state.map, 5, 5, 'stone', 85);

    const tool = createNationBuildingTool(app);
    const res = tool.down({ x: 5, y: 5 });

    expect(res.ok).toBe(true);
    expect(res.site).not.toBeNull();
    expect(res.site.buildingId).toBe('flint_quarry');
    expect(state.nationConstructionSites.length).toBe(1);
    expect(toasts.length).toBe(1);
    expect(toasts[0].msg).toBe(res.message);
    expect(toasts[0].kind).toBeUndefined();
    expect(getRefreshCount()).toBe(1);
    // Preview refreshed after commit now reflects occupied tile
    expect(app.renderer.overlay.nationPreview).not.toBeNull();
    expect(app.renderer.overlay.nationPreview.ok).toBe(false);
    expect(app.renderer.overlay.nationPreview.reason).toBe('tile_occupied');
  });

  test('down(tile) rejects invalid placements with an error toast and does not refresh windows', () => {
    const { app, state, toasts, getRefreshCount } = makeMockApp({
      selectedNationBuildingId: 'flint_quarry',
    });

    const tool = createNationBuildingTool(app);
    // No stone deposit at (3, 3)
    const res = tool.down({ x: 3, y: 3 });

    expect(res.ok).toBe(false);
    expect(res.reason).toBe('missing_deposit');
    expect(state.nationConstructionSites.length).toBe(0);
    expect(toasts.length).toBe(1);
    expect(toasts[0].msg).toBe(res.message);
    expect(toasts[0].kind).toBe('error');
    expect(getRefreshCount()).toBe(0);
  });

  test('down(tile) falls back to app.setStatus when app.toast is absent', () => {
    const { app, state, statuses } = makeMockApp({
      selectedNationBuildingId: 'flint_quarry',
      useToast: false,
    });
    setDeposit(state.map, 7, 7, 'stone', 70);

    const tool = createNationBuildingTool(app);
    const okRes = tool.down({ x: 7, y: 7 });
    expect(okRes.ok).toBe(true);
    expect(statuses.length).toBe(1);
    expect(statuses[0]).toBe(okRes.message);

    const failRes = tool.down({ x: 2, y: 2 });
    expect(failRes.ok).toBe(false);
    expect(statuses.length).toBe(2);
    expect(statuses[1]).toBe(failRes.message);
  });

  test('cancel() clears nationPreview and restores deposits and depositsFilter to pre-tool state', () => {
    const { app, state } = makeMockApp({
      selectedNationBuildingId: 'flint_quarry',
      initialDepositsOn: false,
    });
    setDeposit(state.map, 4, 5, 'stone', 80);

    const tool = createNationBuildingTool(app);
    tool.move({ x: 4, y: 5 });
    expect(app.renderer.overlay.nationPreview).not.toBeNull();
    expect(app.renderer.overlay.deposits).toBe(true);
    expect(app.renderer.overlay.depositsFilter).toBe('stone');

    tool.cancel();
    expect(app.renderer.overlay.nationPreview).toBeNull();
    expect(app.renderer.overlay.deposits).toBe(false);
    expect(app.renderer.overlay.depositsFilter).toBeNull();
  });

  test('cancel() preserves deposits=true when it was already enabled before hovering an extractor', () => {
    const { app, state } = makeMockApp({
      selectedNationBuildingId: 'flint_quarry',
      initialDepositsOn: true,
    });
    setDeposit(state.map, 4, 5, 'stone', 80);

    const tool = createNationBuildingTool(app);
    tool.move({ x: 4, y: 5 });
    expect(app.renderer.overlay.deposits).toBe(true);
    expect(app.renderer.overlay.depositsFilter).toBe('stone');

    tool.cancel();
    expect(app.renderer.overlay.nationPreview).toBeNull();
    expect(app.renderer.overlay.deposits).toBe(true);
    expect(app.renderer.overlay.depositsFilter).toBeNull();
  });

  test('key({ key: "Escape" }) cancels preview, restores deposits, calls app.setTool(null), and returns true', () => {
    const { app, state, setToolCalls } = makeMockApp({
      selectedNationBuildingId: 'flint_quarry',
      initialDepositsOn: false,
    });
    setDeposit(state.map, 4, 5, 'stone', 80);

    const tool = createNationBuildingTool(app);
    tool.move({ x: 4, y: 5 });

    expect(tool.key({ key: 'r' })).toBe(false);
    expect(app.renderer.overlay.nationPreview).not.toBeNull();
    expect(setToolCalls.length).toBe(0);

    expect(tool.key({ key: 'Escape' })).toBe(true);
    expect(app.renderer.overlay.nationPreview).toBeNull();
    expect(app.renderer.overlay.deposits).toBe(false);
    expect(app.renderer.overlay.depositsFilter).toBeNull();
    expect(setToolCalls).toEqual([null]);
  });

  test('up() is a safe no-op', () => {
    const { app } = makeMockApp();
    const tool = createNationBuildingTool(app);
    expect(() => tool.up({ x: 4, y: 4 })).not.toThrow();
  });
});

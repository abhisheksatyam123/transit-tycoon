/**
 * Gameplay Track A tests:
 *   - On-Map Nation Building Placement Tool & Deposit Richness Hover Preview (`js/ui/tools/nationBuildTool.js`)
 */
import { describe, test, expect } from 'bun:test';
import {
  PLACEMENT_COLORS,
  getNationPlacementPreview,
  drawNationPlacementGhost,
  commitNationPlacement,
} from '../js/ui/tools/nationBuildTool.js';
import { initNationProgress } from '../js/simulation/nationProgress.js';
import {
  NATION_BUILDING_BY_ID,
  initNationConstruction,
} from '../js/simulation/nationConstruction.js';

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

/** Build a fresh Nation Mode state with a test map. */
function makeNationState(map = makeTestMap()) {
  const state = { map };
  initNationProgress(state);
  initNationConstruction(state);
  return state;
}

/**
 * CanvasRenderingContext2D call-recording mock verifying finite numeric args,
 * alpha changes, text calls, and balanced save/restore calls.
 */
function createMockCtx() {
  const calls = [];
  const stateStack = [];
  const ctx = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineJoin: 'miter',
    lineCap: 'butt',
    calls,
  };

  function record(op, args = []) {
    for (const a of args) {
      if (typeof a === 'number' && !Number.isFinite(a)) {
        throw new Error(`Non-finite numeric arg in ${op}: ${a}`);
      }
    }
    calls.push({
      op,
      args,
      fillStyle: ctx.fillStyle,
      strokeStyle: ctx.strokeStyle,
      lineWidth: ctx.lineWidth,
      globalAlpha: ctx.globalAlpha,
    });
  }

  ctx.save = () => {
    stateStack.push({
      fillStyle: ctx.fillStyle,
      strokeStyle: ctx.strokeStyle,
      lineWidth: ctx.lineWidth,
      globalAlpha: ctx.globalAlpha,
      font: ctx.font,
      textAlign: ctx.textAlign,
      textBaseline: ctx.textBaseline,
    });
    record('save');
  };
  ctx.restore = () => {
    const prev = stateStack.pop();
    if (prev) {
      ctx.fillStyle = prev.fillStyle;
      ctx.strokeStyle = prev.strokeStyle;
      ctx.lineWidth = prev.lineWidth;
      ctx.globalAlpha = prev.globalAlpha;
      ctx.font = prev.font;
      ctx.textAlign = prev.textAlign;
      ctx.textBaseline = prev.textBaseline;
    }
    record('restore');
  };
  ctx.beginPath = () => record('beginPath');
  ctx.moveTo = (x, y) => record('moveTo', [x, y]);
  ctx.lineTo = (x, y) => record('lineTo', [x, y]);
  ctx.closePath = () => record('closePath');
  ctx.arc = (x, y, r, sa, ea, ccw) => record('arc', [x, y, r, sa, ea, !!ccw]);
  ctx.ellipse = (x, y, rx, ry, rot, sa, ea, ccw) =>
    record('ellipse', [x, y, rx, ry, rot, sa, ea, !!ccw]);
  ctx.quadraticCurveTo = (cpx, cpy, x, y) => record('quadraticCurveTo', [cpx, cpy, x, y]);
  ctx.bezierCurveTo = (cp1x, cp1y, cp2x, cp2y, x, y) =>
    record('bezierCurveTo', [cp1x, cp1y, cp2x, cp2y, x, y]);
  ctx.rect = (x, y, w, h) => record('rect', [x, y, w, h]);
  ctx.fill = () => record('fill');
  ctx.stroke = () => record('stroke');
  ctx.fillRect = (x, y, w, h) => record('fillRect', [x, y, w, h]);
  ctx.strokeRect = (x, y, w, h) => record('strokeRect', [x, y, w, h]);
  ctx.measureText = (text) => ({ width: String(text).length * 6.5 });
  ctx.fillText = (text, x, y) => record('fillText', [String(text), x, y]);

  return ctx;
}

describe('PLACEMENT_COLORS & getNationPlacementPreview', () => {
  test('exports exact Railhead Dispatch placement palette colors', () => {
    expect(PLACEMENT_COLORS).toEqual({
      valid: '#2e9b63',
      awaitingMaterials: '#e0a12b',
      blocked: '#d94826',
    });
  });

  test('valid placement on matching deposit returns ok: true, depositRichness > 0, and valid color when stockpile suffices', () => {
    const state = makeNationState();
    setDeposit(state.map, 4, 5, 'timber', 80);

    const preview = getNationPlacementPreview(state, 'timber_camp', 4, 5);

    expect(preview.ok).toBe(true);
    expect(preview.reason).toBeNull();
    expect(preview.buildingId).toBe('timber_camp');
    expect(preview.buildingDef).toBe(NATION_BUILDING_BY_ID.timber_camp);
    expect(preview.tileX).toBe(4);
    expect(preview.tileY).toBe(5);
    expect(preview.depositRichness).toBeGreaterThan(0);
    expect(preview.depositRichness).toBeCloseTo(0.8, 3);
    expect(preview.yieldMultiplier).toBeCloseTo(0.8, 3);
    expect(preview.canAffordFromStockpile).toBe(true);
    expect(preview.missingMaterials).toEqual({});
    expect(preview.footprintTiles).toEqual([{ x: 4, y: 5, valid: true, reason: null }, { x: 5, y: 5, valid: true, reason: null }]);
    expect(preview.highlightColor).toBe(PLACEMENT_COLORS.valid);
  });

  test('valid placement on matching deposit returns awaitingMaterials color and deficits when stockpile is insufficient', () => {
    const state = makeNationState();
    setDeposit(state.map, 6, 6, 'timber', 65);
    state.nationStockpile = { timber: 2, stone: 1 };

    const preview = getNationPlacementPreview(state, 'timber_camp', 6, 6);

    expect(preview.ok).toBe(true);
    expect(preview.depositRichness).toBeGreaterThan(0);
    expect(preview.canAffordFromStockpile).toBe(false);
    expect(preview.missingMaterials).toEqual({ timber: 4, stone: 3 });
    expect(preview.highlightColor).toBe(PLACEMENT_COLORS.awaitingMaterials);
  });

  test('invalid placement on missing deposit returns ok: false and blocked color', () => {
    const state = makeNationState();

    const preview = getNationPlacementPreview(state, 'timber_camp', 4, 4);

    expect(preview.ok).toBe(false);
    expect(preview.reason).toBe('missing_deposit');
    expect(preview.highlightColor).toBe(PLACEMENT_COLORS.blocked);
  });

  test('invalid placement for locked technology returns ok: false and blocked color', () => {
    const state = makeNationState();
    setDeposit(state.map, 5, 5, 'coal', 90);

    const preview = getNationPlacementPreview(state, 'coal_shaft', 5, 5);

    expect(preview.ok).toBe(false);
    expect(preview.reason).toBe('tech_locked');
    expect(preview.highlightColor).toBe(PLACEMENT_COLORS.blocked);
  });

  test('unknown building id returns ok: false, unknown_building reason, and blocked color', () => {
    const state = makeNationState();

    const preview = getNationPlacementPreview(state, 'space_elevator', 4, 4);

    expect(preview.ok).toBe(false);
    expect(preview.reason).toBe('unknown_building');
    expect(preview.highlightColor).toBe(PLACEMENT_COLORS.blocked);
  });
});

describe('drawNationPlacementGhost', () => {
  test('emits valid Canvas 2D draw calls with balanced save/restore for valid early-era deposit preview', () => {
    const state = makeNationState();
    setDeposit(state.map, 5, 5, 'timber', 85);
    const preview = getNationPlacementPreview(state, 'timber_camp', 5, 5);
    const ctx = createMockCtx();

    const drawn = drawNationPlacementGhost(ctx, preview, null, state.map, 12);

    expect(drawn).toBe(true);
    const saves = ctx.calls.filter((c) => c.op === 'save').length;
    const restores = ctx.calls.filter((c) => c.op === 'restore').length;
    expect(saves).toBeGreaterThan(0);
    expect(saves).toBe(restores);

    // Translucent 0.62 building ghost rendered
    expect(ctx.calls.some((c) => Math.abs(c.globalAlpha - 0.62) < 1e-6)).toBe(true);
    // Richness callout tag rendered
    const textCalls = ctx.calls.filter((c) => c.op === 'fillText');
    expect(textCalls.length).toBeGreaterThan(0);
    expect(textCalls[0].args[0]).toContain('85%');
  });

  test('emits valid Canvas 2D draw calls with balanced save/restore for modern multi-tile building preview', () => {
    const state = makeNationState();
    // Unlock electrification so research_institute (2x2 modern-art building) is valid
    state.nation.unlocked.push('electrification');
    state.nationStockpile = { steel: 50, stone: 50, clay: 50 };

    const preview = getNationPlacementPreview(state, 'research_institute', 4, 4);
    expect(preview.ok).toBe(true);
    expect(preview.footprintTiles.length).toBe(4);

    const ctx = createMockCtx();
    const drawn = drawNationPlacementGhost(ctx, preview, null, state.map, 24);

    expect(drawn).toBe(true);
    const saves = ctx.calls.filter((c) => c.op === 'save').length;
    const restores = ctx.calls.filter((c) => c.op === 'restore').length;
    expect(saves).toBeGreaterThan(0);
    expect(saves).toBe(restores);
    expect(ctx.calls.some((c) => Math.abs(c.globalAlpha - 0.62) < 1e-6)).toBe(true);
  });

  test('emits valid Canvas 2D draw calls with balanced save/restore for blocked preview and shows status tag', () => {
    const state = makeNationState();
    const preview = getNationPlacementPreview(state, 'timber_camp', 5, 5);
    expect(preview.ok).toBe(false);

    const ctx = createMockCtx();
    const drawn = drawNationPlacementGhost(ctx, preview, null, state.map, 5);

    expect(drawn).toBe(true);
    const saves = ctx.calls.filter((c) => c.op === 'save').length;
    const restores = ctx.calls.filter((c) => c.op === 'restore').length;
    expect(saves).toBeGreaterThan(0);
    expect(saves).toBe(restores);

    // Blocked preview should NOT draw the 0.62 translucent building ghost
    expect(ctx.calls.some((c) => Math.abs(c.globalAlpha - 0.62) < 1e-6)).toBe(false);

    // Blocked status callout tag rendered
    const textCalls = ctx.calls.filter((c) => c.op === 'fillText');
    expect(textCalls.length).toBe(1);
    expect(textCalls[0].args[0]).toContain('Requires Timber deposit');
  });
});

describe('commitNationPlacement', () => {
  test('places a construction site on raw state and returns a clear success status message', () => {
    const state = makeNationState();
    setDeposit(state.map, 7, 7, 'timber', 90);

    const res = commitNationPlacement(state, 'timber_camp', 7, 7);

    expect(res.ok).toBe(true);
    expect(res.reason).toBeNull();
    expect(res.site).toBeDefined();
    expect(res.site.buildingId).toBe('timber_camp');
    expect(res.site.x).toBe(7);
    expect(res.site.y).toBe(7);
    expect(res.message).toBe('Construction site placed for Timber Camp');
    expect(state.nationConstructionSites.length).toBe(1);
  });

  test('delegates to game.startNationConstruction when available', () => {
    const state = makeNationState();
    setDeposit(state.map, 8, 8, 'stone', 75);
    let delegatedArgs = null;

    const fakeGame = {
      startNationConstruction(buildingId, tileX, tileY, opts) {
        delegatedArgs = { buildingId, tileX, tileY, opts };
        return {
          ok: true,
          site: { id: 'nb_99', buildingId, x: tileX, y: tileY },
          reason: null,
        };
      },
    };

    const res = commitNationPlacement(fakeGame, 'flint_quarry', 8, 8, { pullFromStockpile: false });

    expect(res.ok).toBe(true);
    expect(res.site.id).toBe('nb_99');
    expect(res.message).toBe('Construction site placed for Flint & Stone Quarry');
    expect(delegatedArgs).toEqual({
      buildingId: 'flint_quarry',
      tileX: 8,
      tileY: 8,
      opts: { pullFromStockpile: false },
    });
  });

  test('returns clear human-readable failure messages for missing deposit and locked technology', () => {
    const state = makeNationState();

    const depFail = commitNationPlacement(state, 'timber_camp', 3, 3);
    expect(depFail.ok).toBe(false);
    expect(depFail.site).toBeNull();
    expect(depFail.reason).toBe('missing_deposit');
    expect(depFail.message).toBe('Requires Timber deposit');

    const techFail = commitNationPlacement(state, 'coal_shaft', 4, 4);
    expect(techFail.ok).toBe(false);
    expect(techFail.site).toBeNull();
    expect(techFail.reason).toBe('tech_locked');
    expect(techFail.message).toBe('Requires technology: Coal Mining & Steam Power');
  });
});

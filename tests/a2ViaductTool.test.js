import { describe, test, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { flatGame } from './helpers.js';
import { currentFeatures, setFeatures } from '../js/config/features.js';
import { createViaductTool } from '../js/ui/tools/viaduct.js';
import { createTools } from '../js/ui/tools/index.js';
import { TOOL_BUTTONS, TOOL_GROUPS, toolShownForSettings } from '../js/ui/toolbar.js';
import { money } from '../js/ui/format.js';

function makeApp(game) {
  const execCalls = [];
  const toasts = [];
  let hintUpdates = 0;
  const app = {
    game,
    renderer: {
      overlay: { hover: null, preview: null },
      heights: { refreshArea() {} },
      invalidateGround() {},
      addFloatingText() {},
    },
    minimap: { lastBase: 0 },
    ui: { updateHint() { hintUpdates++; } },
    toast(msg, kind) { toasts.push({ msg, kind }); },
    exec(res, opts) {
      execCalls.push({ res, opts });
      return !!(res && res.ok);
    },
  };
  return { app, execCalls, toasts, getHintUpdates: () => hintUpdates };
}

describe('A2 viaduct UI tool', () => {
  let saved;
  beforeAll(() => { saved = currentFeatures(); });
  beforeEach(() => setFeatures({ viaducts: true }));
  afterAll(() => setFeatures(saved));

  test('registered in createTools and shown in Road toolbar group only when viaducts flag is on', () => {
    const { app } = makeApp(flatGame());
    const tools = createTools(app);
    expect(tools.viaduct).toBeDefined();
    expect(tools.viaduct.id).toBe('viaduct');
    expect(TOOL_BUTTONS.some((b) => b[0] === 'viaduct')).toBe(true);
    expect(TOOL_GROUPS.find((g) => g[0] === 'rail')[3]).not.toContain('viaduct');
    expect(TOOL_GROUPS.find((g) => g[0] === 'road')[3]).toContain('viaduct');

    setFeatures({ viaducts: false });
    expect(toolShownForSettings(app.game.state, 'viaduct')).toBe(false);
    setFeatures({ viaducts: true });
    expect(toolShownForSettings(app.game.state, 'viaduct')).toBe(true);
  });

  test('height clamping [ / ] (1..4), hint text ("Height N"), and T layer toggle', () => {
    const { app, getHintUpdates } = makeApp(flatGame());
    const tool = createViaductTool(app);

    expect(tool.hint).toContain('Height 1');
    expect(tool.hint).toMatch(/Rail/i);

    // Clamp at minimum 1
    expect(tool.key({ key: '[' })).toBe(true);
    expect(tool.hint).toContain('Height 1');

    // Step up to 4 and clamp at 4
    expect(tool.key({ key: ']' })).toBe(true);
    expect(tool.hint).toContain('Height 2');
    expect(tool.key({ key: ']' })).toBe(true);
    expect(tool.hint).toContain('Height 3');
    expect(tool.key({ key: ']' })).toBe(true);
    expect(tool.hint).toContain('Height 4');
    expect(tool.key({ key: ']' })).toBe(true);
    expect(tool.hint).toContain('Height 4');

    // Step back down
    expect(tool.key({ key: '[' })).toBe(true);
    expect(tool.hint).toContain('Height 3');

    // Toggle road/rail with T
    expect(tool.key({ key: 't' })).toBe(true);
    expect(tool.getOptions().layer).toBe('road');
    expect(tool.hint).toMatch(/Road/);
    expect(tool.key({ key: 'T' })).toBe(true);
    expect(tool.getOptions().layer).toBe('rail');

    expect(tool.key({ key: 'q' })).toBe(false);
    expect(getHintUpdates()).toBeGreaterThanOrEqual(8);
  });

  test('hover and drag preview show dry-run cost on ok plan and refusal reason on invalid plan', () => {
    const g = flatGame();
    const { app } = makeApp(g);
    const tool = createViaductTool(app);

    // Hover on single land tile runs dryRun and shows refusal (min 3 tiles)
    tool.move({ x: 30, y: 20 });
    expect(app.renderer.overlay.preview).toBeTruthy();
    expect(app.renderer.overlay.preview.ok).toBe(false);
    expect(app.renderer.overlay.preview.label).toBe('Bridge needs at least one tile between the heads');

    // Hover on water shows water-head refusal
    g.tile(25, 20).terrain = 'water';
    tool.move({ x: 25, y: 20 });
    expect(app.renderer.overlay.preview.ok).toBe(false);
    expect(app.renderer.overlay.preview.label).toBe('Viaduct heads must be on land');

    // Drag a straight line across flat land at Height 2
    tool.key({ key: ']' });
    const dry = g.buildViaduct(30, 20, 34, 20, { levels: 2, layer: 'rail', dryRun: true });
    expect(dry.ok).toBe(true);

    tool.down({ x: 30, y: 20 });
    tool.move({ x: 34, y: 21 }); // snaps to dominant X axis -> (34, 20)
    const pv = app.renderer.overlay.preview;
    expect(pv.ok).toBe(true);
    expect(pv.tiles).toEqual([
      { x: 30, y: 20 }, { x: 31, y: 20 }, { x: 32, y: 20 }, { x: 33, y: 20 }, { x: 34, y: 20 },
    ]);
    expect(pv.cost).toBe(dry.cost);
    expect(pv.label).toContain(money(dry.cost));
    expect(pv.label).toContain('Height 2');
    expect(pv.plan?.length).toBe(5);
    expect(pv.plan[2].level).toBe('bridge');
    expect(pv.plan[2].deckH).toBe(dry.height);

    // Drag over water head -> refused preview with reason
    tool.move({ x: 25, y: 20 });
    expect(app.renderer.overlay.preview.ok).toBe(false);
    expect(app.renderer.overlay.preview.label).toBe('Viaduct heads must be on land');

    // Flag off mid-drag -> refused with disabled reason
    setFeatures({ viaducts: false });
    tool.move({ x: 34, y: 20 });
    expect(app.renderer.overlay.preview.ok).toBe(false);
    expect(app.renderer.overlay.preview.label).toBe('Viaducts are disabled');

    tool.cancel();
    expect(app.renderer.overlay.preview).toBeNull();
  });

  test('release builds via app.exec (rail and road) and supports undo', () => {
    const g = flatGame();
    const { app, execCalls } = makeApp(g);
    const tool = createViaductTool(app);

    // Toggle to road, height 2, drag along Y axis (with small X offset snapped to Y)
    tool.key({ key: 't' });
    tool.key({ key: ']' });
    const moneyBefore = g.state.company.money;
    const dry = g.buildViaduct(30, 18, 30, 22, { levels: 2, layer: 'road', dryRun: true });
    expect(dry.ok).toBe(true);

    tool.down({ x: 30, y: 18 });
    tool.up({ x: 31, y: 22 }); // snaps to Y axis -> (30, 22)

    expect(execCalls.length).toBe(1);
    expect(execCalls[0].res.ok).toBe(true);
    expect(execCalls[0].res.cost).toBe(dry.cost);
    expect(execCalls[0].opts.sound).toBe('build');
    expect(moneyBefore - g.state.company.money).toBe(dry.cost);
    expect(g.tile(30, 20).bridgeDeck).toBe(3); // ground 1 + 2 levels
    expect(g.tile(30, 20).road).toBeGreaterThan(0);

    // Undo restores money and clears the viaduct deck
    const undone = g.undoLastBuild();
    expect(undone.ok).toBe(true);
    expect(g.state.company.money).toBe(moneyBefore);
    expect(g.tile(30, 20).bridgeDeck).toBeUndefined();
    expect(g.tile(30, 20).road).toBe(0);
  });
});

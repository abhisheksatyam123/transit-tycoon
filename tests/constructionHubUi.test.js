/** Unified Construction Hub UI tests: verifies every hub tool ID matches a registered tool + staged drag wiring. */
import { test, expect, describe } from 'bun:test';
import { CONSTRUCTION_HUB_TABS } from '../js/ui/windows/constructionManager.js';
import { createTools } from '../js/ui/tools/index.js';
import { createRoadTool } from '../js/ui/tools/road.js';
import { createRailTool } from '../js/ui/tools/rail.js';
import { flatGame } from './helpers.js';
import { setSetting } from '../js/simulation/settings.js';

describe('construction hub UI', () => {
  test('every tool in CONSTRUCTION_HUB_TABS is registered in createTools()', () => {
    const dummyApp = { game: flatGame(), renderer: { overlay: {} }, ui: {}, setTool() {}, exec(fn) { return fn(); } };
    const registered = createTools(dummyApp);
    const hubTools = CONSTRUCTION_HUB_TABS.flatMap((t) => t.tools || []);
    expect(hubTools.length).toBeGreaterThanOrEqual(30);
    for (const item of hubTools) {
      expect(registered[item.id]).toBeDefined();
    }
  });

  test('road and rail tools queue staged construction jobs when stagedConstruction setting is enabled', () => {
    const g = flatGame();
    setSetting(g.state, 'stagedConstruction', true);
    let lastResult = null;
    const app = {
      game: g,
      renderer: { overlay: {} },
      ui: { updateHint() {}, refreshToolbar() {} },
      exec(res) { lastResult = typeof res === 'function' ? res() : res; return lastResult; },
      play() {},
      toast() {},
    };
    const roadTool = createRoadTool(app);
    roadTool.down({ x: 10, y: 10 });
    roadTool.up({ x: 13, y: 10 });
    expect(lastResult && lastResult.ok).toBe(true);
    expect(g.listConstructionJobs().jobs.length).toBe(1);
    expect(g.listConstructionJobs().jobs[0].kind).toBe('road');

    const railTool = createRailTool(app);
    railTool.down({ x: 10, y: 14 });
    railTool.up({ x: 13, y: 14 });
    expect(lastResult && lastResult.ok).toBe(true);
    expect(g.listConstructionJobs().jobs.length).toBe(2);
    expect(g.listConstructionJobs().jobs[1].kind).toBe('rail');
  });
  test('road and rail line tools expose clickable getOptions/setOption controls for geometry, elevation, highway, and rail tier', () => {
    const g = flatGame();
    const app = { game: g, renderer: { overlay: {} }, ui: { updateHint() {} }, railSel: 0 };
    const road = createRoadTool(app);
    road.setOption('shape', 'curve');
    road.setOption('railMode', 'bridge');
    road.setOption('highway', true);
    expect(road.getOptions()).toMatchObject({ layer: 'road', shape: 'curve', railMode: 'bridge', highway: true });

    const rail = createRailTool(app);
    rail.setOption('shape', 'diag');
    rail.setOption('railMode', 'tunnel');
    rail.setOption('railSel', 'electric');
    expect(rail.getOptions()).toMatchObject({ layer: 'rail', shape: 'diag', railMode: 'tunnel', railSel: 'electric' });
  });

});

describe('construction hub talks to the active tool', () => {
  // App keeps the active tool in `app.tool` (app.js setTool). The hub used `app.activeTool`, which never exists:
  // picking a city building always placed a cottage and the road/rail option buttons did nothing.
  test('no window or HUD code reads the non-existent app.activeTool', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const files = [
      ...readdirSync(new URL('../js/ui/windows/', import.meta.url)).map((f) => new URL('../js/ui/windows/' + f, import.meta.url)),
      ...readdirSync(new URL('../js/ui/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => new URL('../js/ui/' + f, import.meta.url)),
    ];
    const offenders = files.filter((u) => readFileSync(u, 'utf8').includes('app.activeTool')).map((u) => u.pathname.split('/js/')[1]);
    expect(offenders).toEqual([]);
  });

  test('city building tool: setBuilding then down() places the chosen building', async () => {
    const { createCityBuildingTool } = await import('../js/ui/tools/cityBuilding.js');
    const g = flatGame();
    g.state.company.money = 1e6;
    const app = { game: g, renderer: { overlay: {} }, exec(res) { return res; }, toast() {} };
    const tool = createCityBuildingTool(app);
    tool.setBuilding('clinic');
    let spot = null;
    for (let y = 2; y < 90 && !spot; y++) for (let x = 2; x < 90 && !spot; x++) if (g.validateBuildingPlacement('clinic', x, y, 0)?.ok) spot = { x, y };
    expect(spot).not.toBeNull();
    tool.down(spot);
    expect(g.state.cityBuildings.at(-1).buildingId).toBe('clinic');
  }, 20000); // ~1 s alone; dynamic UI import + placement scan exceeds the 5 s default under full-suite load
});

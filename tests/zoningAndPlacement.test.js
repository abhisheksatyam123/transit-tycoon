/** R/C/I Zoning, Scaled Auto-Development, and City Building Placement Tool tests. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { ZONE_TYPES, paintZoneRect, getZoneSummary, tickZoning } from '../js/simulation/zoning.js';
import { CITY_BUILDINGS } from '../js/config/cityBuildings.js';
import { validateBuildingPlacement, placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { createCityBuildingTool, createZoneTool } from '../js/ui/tools/cityBuilding.js';

describe('zoning & scaled auto-development', () => {
  test('paintZoneRect reports noRoad: tiles next to a road are 0, isolated painted tiles are counted', () => {
    const g = flatGame();
    const state = g.state;
    // Road along y=30 (x 40..42); paint the row y=31 directly beside it: all have road access
    for (let x = 40; x <= 42; x++) g.tile(x, 30).road = 1;
    const beside = paintZoneRect(state, 40, 31, 42, 31, 'R');
    expect(beside.ok).toBe(true);
    expect(beside.painted).toBe(3);
    expect(beside.noRoad).toBe(0);

    // Isolated 2x2 block far from any road: all 4 painted tiles lack road access
    const isolated = paintZoneRect(state, 50, 50, 51, 51, 'I');
    expect(isolated.painted).toBe(4);
    expect(isolated.noRoad).toBe(4);

    // Mixed: a 3x2 block at y=31..32; row 31 touches the road (y=30), row 32 does not
    const mixed = paintZoneRect(state, 40, 31, 42, 32, 'C');
    expect(mixed.painted).toBe(6);
    expect(mixed.noRoad).toBe(3);

    // Clearing never counts as no-road
    const cleared = paintZoneRect(state, 50, 50, 51, 51, null);
    expect(cleared.painted).toBe(4);
    expect(cleared.noRoad).toBe(0);
  });

  test('paintZoneRect paints R/C/I on buildable land, skips water/roads/buildings, and clears with null', () => {
    expect(ZONE_TYPES).toEqual(['R', 'C', 'I']);
    const g = flatGame();
    const state = g.state;

    // Place a water tile, a road tile, and an existing building inside a 3x3 region (10..12, 20..22);
    // y >= 14 keeps every lot inside the area flatGame() clears to flat grass
    g.tile(10, 20).terrain = 'water';
    g.tile(11, 20).road = 1;
    g.tile(12, 20).building = { type: 'house' };

    const rPaint = paintZoneRect(state, 10, 20, 12, 22, 'R');
    expect(rPaint.ok).toBe(true);
    expect(rPaint.zoneType).toBe('R');
    expect(rPaint.painted).toBe(6); // 9 - 3 blocked tiles

    expect(g.tile(10, 20).zone).toBeUndefined();
    expect(g.tile(11, 20).zone).toBeUndefined();
    expect(g.tile(12, 20).zone).toBeUndefined();
    expect(g.tile(10, 21).zone).toBe('R');

    // Paint C and I in separate strips
    expect(paintZoneRect(state, 15, 20, 16, 20, 'C').painted).toBe(2);
    expect(paintZoneRect(state, 18, 20, 19, 21, 'I').painted).toBe(4);
    expect(getZoneSummary(state)).toEqual({ R: 6, C: 2, I: 4 });

    // Clear part of R using null
    const rClear = paintZoneRect(state, 10, 21, 12, 21, null);
    expect(rClear.ok).toBe(true);
    expect(rClear.zoneType).toBeNull();
    expect(rClear.painted).toBe(3);
    expect(g.tile(10, 21).zone).toBeUndefined();
    expect(getZoneSummary(state)).toEqual({ R: 3, C: 2, I: 4 });

    // Reject invalid zoneType
    expect(paintZoneRect(state, 10, 20, 10, 20, 'X').ok).toBe(false);
  });

  test('tickZoning only runs on tick % 48 === 0 and develops 1x1 lots adjacent to roads', () => {
    const g = flatGame();
    const state = g.state;

    // Build a road along y = 10 from x = 10 to 16
    for (let x = 10; x <= 16; x++) g.tile(x, 10).road = 10;

    // Isolated 1x1 R lot at (10, 11) and 1x1 C lot at (14, 11), plus an unserved R lot far from roads
    paintZoneRect(state, 10, 11, 10, 11, 'R');
    paintZoneRect(state, 14, 11, 14, 11, 'C');
    paintZoneRect(state, 20, 20, 20, 20, 'R');

    // Off-cadence tick does nothing
    state.tick = 47;
    expect(tickZoning(state).developed).toBe(0);
    expect(g.tile(10, 11).building).toBeNull();

    // On-cadence tick develops the two road-adjacent 1x1 lots as staged buildings
    state.tick = 48;
    const res = tickZoning(state);
    expect(res.developed).toBe(2);
    expect(g.tile(10, 11).building?.type).toBe('city');
    expect(['cottage', 'townhouse']).toContain(g.tile(10, 11).building.buildingId);
    expect(g.tile(10, 11).building.stage).toBe(0);
    expect(g.tile(14, 11).building?.buildingId).toBe('corner_shop');
    expect(g.tile(20, 20).building).toBeNull();
  });

  test('tickZoning develops scaled 2x1 and 2x2 buildings deterministically and caps at 2 per cycle', () => {
    const setupWorld = () => {
      const g = flatGame();
      const s = g.state;
      s.seed = 4242;
      // Road along y = 18 from x = 6 to 24 (inside the area flatGame() clears)
      for (let x = 6; x <= 24; x++) g.tile(x, 18).road = 10;
      // 2x2 R block (highrise_res)
      paintZoneRect(s, 7, 19, 8, 20, 'R');
      // 2x1 C block (retail_strip)
      paintZoneRect(s, 11, 19, 12, 19, 'C');
      // 2x2 I block (office_block)
      paintZoneRect(s, 15, 19, 16, 20, 'I');
      // 2x1 R block (midrise_apts)
      paintZoneRect(s, 19, 19, 20, 19, 'R');
      return g;
    };

    const g1 = setupWorld();
    const g2 = setupWorld();

    // Cycle 1: capped at 2 new buildings
    g1.state.tick = 48;
    g2.state.tick = 48;
    const c1a = tickZoning(g1.state);
    const c1b = tickZoning(g2.state);
    expect(c1a.developed).toBe(2);
    expect(c1a.buildings.map((b) => [b.buildingId, b.originX, b.originY, b.rot]))
      .toEqual(c1b.buildings.map((b) => [b.buildingId, b.originX, b.originY, b.rot]));

    // Cycle 2: develops remaining 2 blocks
    g1.state.tick = 96;
    g2.state.tick = 96;
    const c2a = tickZoning(g1.state);
    const c2b = tickZoning(g2.state);
    expect(c2a.developed).toBe(2);
    expect(c2a.buildings.map((b) => [b.buildingId, b.originX, b.originY, b.rot]))
      .toEqual(c2b.buildings.map((b) => [b.buildingId, b.originX, b.originY, b.rot]));

    const ids = g1.state.cityBuildings.map((b) => b.buildingId).sort();
    // One building per painted block (2 per cycle x 2 cycles); ids are sorted.
    expect(ids).toEqual(['courtyard_apts', 'midrise_apts', 'office_block', 'retail_strip']);
  });
});

describe('cityBuilding & zone UI tools', () => {
  function mockApp(g) {
    const toasts = [];
    const execs = [];
    return {
      game: {
        state: g.state,
        validateBuildingPlacement: (id, x, y, rot) => validateBuildingPlacement(g.state, id, x, y, rot),
        placeCityBuilding: (id, x, y, rot, opts) => placeCityBuilding(g.state, g.state.company, id, x, y, rot, opts),
        paintZoneRect: (x0, y0, x1, y1, z) => paintZoneRect(g.state, x0, y0, x1, y1, z),
      },
      renderer: { overlay: { preview: null, buildingPreview: null } },
      ui: { updateHint() {} },
      toast(msg, kind) { toasts.push({ msg, kind }); },
      exec(res, o = {}) { execs.push({ res, sound: o.sound, x: o.x, y: o.y }); return !!(res && res.ok); },
      _toasts: toasts,
      _execs: execs,
    };
  }

  test('createCityBuildingTool previews, rotates with R, cycles with [/], and places buildings', () => {
    const g = flatGame();
    for (let x = 8; x <= 14; x++) g.tile(x, 20).road = 10;
    const app = mockApp(g);
    const tool = createCityBuildingTool(app);

    expect(tool.getBuilding()).toBe('cottage');
    expect(tool.getRotation()).toBe(0);

    // Cycle with ] and [
    expect(tool.key({ key: ']' })).toBe(true);
    expect(tool.getBuilding()).toBe(CITY_BUILDINGS[1].id);
    expect(tool.key({ key: '[' })).toBe(true);
    expect(tool.getBuilding()).toBe('cottage');

    // Select a rotatable 2x1 building and rotate with R
    expect(tool.setBuilding('midrise_apts')).toBe(true);
    tool.move({ x: 10, y: 21 });
    expect(app.renderer.overlay.buildingPreview.ok).toBe(true);
    expect(app.renderer.overlay.buildingPreview.w).toBe(2);
    expect(app.renderer.overlay.buildingPreview.h).toBe(1);

    expect(tool.key({ key: 'r' })).toBe(true);
    expect(tool.getRotation()).toBe(1);
    expect(app.renderer.overlay.buildingPreview.w).toBe(1);
    expect(app.renderer.overlay.buildingPreview.h).toBe(2);

    // Place on down
    tool.down({ x: 10, y: 21 });
    expect(app._execs.length).toBe(1);
    expect(app._execs[0].res.ok).toBe(true);
    expect(app._execs[0].sound).toBe('build');
    expect(typeof app._execs[0].x).toBe('number'); // options object (cost popup position), not a bare string
    expect(g.tile(10, 21).building?.buildingId).toBe('midrise_apts');
    expect(g.tile(10, 22).building?.buildingId).toBe('midrise_apts');

    tool.cancel();
    expect(app.renderer.overlay.buildingPreview).toBeNull();
  });

  test('createZoneTool drags rectangles and cycles R -> C -> I -> Clear with C', () => {
    const g = flatGame();
    const app = mockApp(g);
    const tool = createZoneTool(app, 'R');

    tool.down({ x: 5, y: 5 });
    tool.move({ x: 6, y: 6 });
    expect(app.renderer.overlay.preview.tiles.length).toBe(4);
    tool.up({ x: 6, y: 6 });
    expect(getZoneSummary(g.state)).toEqual({ R: 4, C: 0, I: 0 });

    // Cycle R -> C -> I -> Clear -> R
    expect(tool.key({ key: 'c' })).toBe(true);
    expect(tool.getZoneType()).toBe('C');
    expect(tool.key({ key: 'C' })).toBe(true);
    expect(tool.getZoneType()).toBe('I');
    expect(tool.key({ key: 'c' })).toBe(true);
    expect(tool.getZoneType()).toBeNull();

    // Drag to clear the 2x2 area
    tool.down({ x: 5, y: 5 });
    tool.up({ x: 6, y: 6 });
    expect(getZoneSummary(g.state)).toEqual({ R: 0, C: 0, I: 0 });
  });
});

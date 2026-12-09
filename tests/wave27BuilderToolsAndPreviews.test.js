import { describe, test, expect } from 'bun:test';
import { flatGame as baseFlatGame } from './helpers.js';
import { setSetting } from '../js/simulation/settings.js';
import { COSTS } from '../js/config/costs.js';
import { railBuildCost } from '../js/config/railTypes.js';
import { LANE_ADD_COST } from '../js/simulation/laneControl.js';
import { constructionTotal } from '../js/simulation/prices.js';
import { RIVAL_OWNED, stampTileOwner } from '../js/simulation/owner.js';
import { ERR } from '../js/simulation/trackRules.js';
import { bridgeCells, tunnelCells } from '../js/simulation/cmdTrack.js';
import { planSmartBridge } from '../js/simulation/bridgePlanner.js';
import { placeUtilityLink } from '../js/simulation/utilityLinks.js';
import { createLineTool } from '../js/ui/tools/lineDrag.js';
import { createTerraformTool } from '../js/ui/tools/terraform.js';
import { createWaterTool } from '../js/ui/tools/water.js';
import { createStationTool } from '../js/ui/tools/station.js';
import { createDepotTool } from '../js/ui/tools/depot.js';
import { createAirportTool } from '../js/ui/tools/airport.js';
import { lTiles } from '../js/ui/tools/geometry.js';

function flatGame(w = 32, h = 32, height = 1) {
  const g = baseFlatGame(w, h);
  for (const t of g.state.map.tiles) {
    t.terrain = 'grass';
    t.height = height;
    t.rail = 0;
    t.road = 0;
    t.tram = 0;
    t.building = null;
    t.owner = null;
    delete t.rivalId;
    delete t.waterH;
  }
  g.state.industries = [];
  g.state.towns = [];
  g.state.company.money = 5_000_000;
  g.state.date.year = 2025;
  return g;
}

function makeApp(g) {
  return {
    game: g,
    railSelector: 'rail',
    railOpts: {},
    renderer: {
      overlay: { preview: null, catchment: null, hover: null },
      heights: { centerH: () => 0 },
    },
    ui: { updateHint() {} },
    toasts: [],
    toast(msg, kind) { this.toasts.push({ msg, kind }); },
    exec(res) { return res; },
  };
}

describe('Wave 27 — Cost preview accuracy, inflation & affordability', () => {
  test('buildLine does not double-inflate lane upgrade cost under constructionCostPercent', () => {
    const g = flatGame();
    setSetting(g.state, 'constructionCostPercent', 200);
    const base = g.buildRoad(5, 5, 7, 5);
    expect(base.ok).toBe(true);

    const dry = g.buildRoad(5, 5, 7, 5, { lanes: 4, dryRun: true });
    expect(dry.ok).toBe(true);
    // 3 tiles * 2 added lanes * LANE_ADD_COST, inflated once by 200% (not 400%)
    const expected = constructionTotal(g.state, 3 * 2 * LANE_ADD_COST);
    expect(dry.cost).toBe(expected);

    const real = g.buildRoad(5, 5, 7, 5, { lanes: 4 });
    expect(real.ok).toBe(true);
    expect(real.cost).toBe(dry.cost);
  });

  test('buildLine charges electrification surcharge on water-bridge deck tiles', () => {
    const g = flatGame();
    const map = g.state.map;
    map.tiles[10 * map.width + 6].terrain = 'water';
    map.tiles[10 * map.width + 6].height = 0;

    const plain = g.buildRail(5, 10, 7, 10, { dryRun: true });
    const elec = g.buildRail(5, 10, 7, 10, { electric: true, dryRun: true });
    expect(plain.ok).toBe(true);
    expect(elec.ok).toBe(true);
    // All 3 tiles (2 land heads + 1 water deck) get catenary
    expect(elec.cost - plain.cost).toBe(constructionTotal(g.state, 3 * COSTS.electrify));
  });

  test('buildTunnel accounts for monorail/maglev track cost, electrification surcharge, and inflation', () => {
    const g = flatGame();
    setSetting(g.state, 'constructionCostPercent', 150);
    const map = g.state.map;
    map.tiles[10 * map.width + 6].height = 2; // elevated hill between (5,10) and (7,10)

    const plain = g.buildRail(5, 10, 7, 10, { tunnel: true, dryRun: true });
    const elec = g.buildRail(5, 10, 7, 10, { tunnel: true, electric: true, dryRun: true });
    const mono = g.buildRail(5, 10, 7, 10, { tunnel: true, trk: 2, dryRun: true });

    expect(plain.ok).toBe(true);
    expect(elec.ok).toBe(true);
    expect(mono.ok).toBe(true);
    expect(elec.cost).toBe(constructionTotal(g.state, 3 * COSTS.rail + COSTS.tunnelRail + 3 * COSTS.electrify));
    expect(mono.cost).toBe(constructionTotal(g.state, 3 * railBuildCost(2) + COSTS.tunnelRail));

    const real = g.buildRail(5, 10, 7, 10, { tunnel: true, electric: true });
    expect(real.ok).toBe(true);
    expect(real.cost).toBe(elec.cost);
  });

  test('lineDrag hover & drag previews invalidate on inflation, money, railSelector, and editor mode', () => {
    const g = flatGame();
    const app = makeApp(g);
    const tool = createLineTool(app, {
      id: 'rail',
      label: 'Rail',
      hint: 'Drag rail',
      layer: 'rail',
      hover: true,
      sound: 'build',
      command: (game, x0, y0, x1, y1, opts) => game.buildRail(x0, y0, x1, y1, opts),
      tiles: lTiles,
    });

    // Hover plain rail vs electric rail at same tile
    tool.move({ x: 8, y: 8 });
    const plainLabel = app.renderer.overlay.preview.label;
    expect(app.renderer.overlay.preview.ok).toBe(true);

    app.railSelector = 'electric';
    tool.move({ x: 8, y: 8 });
    const elecLabel = app.renderer.overlay.preview.label;
    expect(elecLabel).not.toBe(plainLabel);

    // Inflation change updates preview at same tile
    setSetting(g.state, 'constructionCostPercent', 200);
    tool.move({ x: 8, y: 8 });
    const inflatedLabel = app.renderer.overlay.preview.label;
    expect(inflatedLabel).not.toBe(elecLabel);

    // Unaffordable drag shows red preview with cost & balance (not green)
    g.state.company.money = 10;
    tool.down({ x: 8, y: 8 });
    tool.move({ x: 12, y: 8 });
    expect(app.renderer.overlay.preview.ok).toBe(false);
    expect(app.renderer.overlay.preview.label).toContain('Not enough money: costs');
    expect(app.renderer.overlay.preview.label).toContain('you have');

    // Scenario editor mode shows 'free' and ok: true
    g.state.editor = true;
    tool.move({ x: 12, y: 8 });
    expect(app.renderer.overlay.preview.ok).toBe(true);
    expect(app.renderer.overlay.preview.label).toContain('free');
  });

  test('lineDrag RCT curve preview refuses unaffordable builds (never shows green when click will fail)', () => {
    const g = flatGame();
    const app = makeApp(g);
    const tool = createLineTool(app, {
      id: 'road',
      label: 'Road',
      hint: 'Drag road',
      layer: 'road',
      sound: 'build',
      command: (game, x0, y0, x1, y1, opts) => game.buildRoad(x0, y0, x1, y1, opts),
      tiles: lTiles,
    });

    tool.setOption('shape', 'curve');
    g.state.company.money = 1; // cannot afford any RCT curve piece

    // Hover before placing cursor
    tool.move({ x: 10, y: 10 });
    expect(app.renderer.overlay.preview.ok).toBe(false);
    expect(app.renderer.overlay.preview.label).toContain('Not enough money');

    // Place start cursor and inspect syncRctPreview
    tool.down({ x: 10, y: 10 });
    expect(app.renderer.overlay.preview.ok).toBe(false);
    expect(app.renderer.overlay.preview.label).toContain('Not enough money: costs');
  });

  test('terraform preview invalidates on money/inflation and respects activeCompanyId', () => {
    const g = flatGame();
    g.state.rivals = [{ id: 1, name: 'MP Rival', money: 10, isHuman: true }];
    g.state.activeCompanyId = 1;
    const app = makeApp(g);
    const tool = createTerraformTool(app);

    tool.move({ x: 10, y: 10 });
    expect(app.renderer.overlay.preview.ok).toBe(false);

    g.state.rivals[0].money = 500_000;
    tool.move({ x: 10, y: 10 });
    expect(app.renderer.overlay.preview.ok).toBe(true);
    const label100 = app.renderer.overlay.preview.label;

    setSetting(g.state, 'constructionCostPercent', 200);
    tool.move({ x: 10, y: 10 });
    expect(app.renderer.overlay.preview.label).not.toBe(label100);
  });

  test('water tool shows inflated hover preview and clears on cancel/leave', () => {
    const g = flatGame(16, 16, 2);
    // Create a small 1-tile basin at (8,8) with height 1 surrounded by height 2
    g.state.map.tiles[8 * g.state.map.width + 8].height = 1;
    setSetting(g.state, 'constructionCostPercent', 200);
    const app = makeApp(g);
    const tool = createWaterTool(app, 'raise');

    tool.move({ x: 8, y: 8 });
    expect(app.renderer.overlay.preview).not.toBeNull();
    expect(app.renderer.overlay.preview.ok).toBe(true);
    expect(app.renderer.overlay.preview.label).toContain('1 tile');

    tool.leave();
    expect(app.renderer.overlay.preview).toBeNull();
  });
});

describe('Wave 27 — Cancel & tool-switch ghost cleanup', () => {
  test('lineDrag cancel/leave clears drag start, rctCursor, and overlay preview', () => {
    const g = flatGame();
    const app = makeApp(g);
    const tool = createLineTool(app, {
      id: 'rail',
      label: 'Rail',
      hint: 'Drag rail',
      layer: 'rail',
      sound: 'build',
      command: (game, x0, y0, x1, y1, opts) => game.buildRail(x0, y0, x1, y1, opts),
      tiles: lTiles,
    });

    tool.setOption('shape', 'curve');
    tool.down({ x: 10, y: 10 });
    expect(tool.getOptions().rctCursor).not.toBeNull();
    expect(app.renderer.overlay.preview).not.toBeNull();

    tool.cancel();
    expect(tool.getOptions().rctCursor).toBeNull();
    expect(app.renderer.overlay.preview).toBeNull();

    tool.down({ x: 10, y: 10 });
    tool.leave();
    expect(tool.getOptions().rctCursor).toBeNull();
    expect(app.renderer.overlay.preview).toBeNull();
  });

  test('terraform, station, depot, and airport cancel/leave clear preview & stale state', () => {
    const g = flatGame();
    const app = makeApp(g);

    const tf = createTerraformTool(app);
    tf.move({ x: 10, y: 10 });
    expect(app.renderer.overlay.preview).not.toBeNull();
    expect(tf.hint).toContain('Now:');
    tf.leave();
    expect(app.renderer.overlay.preview).toBeNull();
    expect(tf.hint).not.toContain('Now:');

    const st = createStationTool(app);
    st.move({ x: 10, y: 10 });
    expect(app.renderer.overlay.preview).not.toBeNull();
    st.setOption('length', 5);
    expect(app.renderer.overlay.preview.tiles.length).toBe(5);
    st.leave();
    expect(app.renderer.overlay.preview).toBeNull();
    expect(app.renderer.overlay.catchment).toBeNull();

    const dep = createDepotTool(app, 'rail');
    dep.move({ x: 12, y: 12 });
    expect(app.renderer.overlay.preview).not.toBeNull();
    dep.leave();
    expect(app.renderer.overlay.preview).toBeNull();

    const air = createAirportTool(app, 'heliport');
    air.move({ x: 14, y: 14 });
    expect(app.renderer.overlay.preview).not.toBeNull();
    air.leave();
    expect(app.renderer.overlay.preview).toBeNull();
    expect(app.renderer.overlay.catchment).toBeNull();
  });
});

describe('Wave 27 — Demolition ownership, vehicle checks & dangling cleanup', () => {
  test('demolish enforces rival ownership on aqueducts, canals, owned land, and nation buildings', () => {
    const g = flatGame();
    g.state.rivals = [{ id: 2, name: 'Rival Co', money: 1_000_000 }];
    const map = g.state.map;

    const tAq = map.tiles[5 * map.width + 5];
    tAq.aqueduct = { dir: 2, head: true };
    stampTileOwner(tAq, 2);
    expect(g.demolish(5, 5, 5, 5)).toEqual({ ok: false, error: RIVAL_OWNED });

    const tCan = map.tiles[6 * map.width + 5];
    tCan.canal = 1;
    tCan.terrain = 'water';
    stampTileOwner(tCan, 2);
    expect(g.demolish(5, 6, 5, 6)).toEqual({ ok: false, error: RIVAL_OWNED });

    const tOwn = map.tiles[7 * map.width + 5];
    tOwn.object = { type: 'owned' };
    stampTileOwner(tOwn, 2);
    expect(g.demolish(5, 7, 5, 7)).toEqual({ ok: false, error: RIVAL_OWNED });

    const tNat = map.tiles[8 * map.width + 5];
    tNat.building = { type: 'nation', id: 99, ownerId: 2, ox: 5, oy: 8, fw: 1, fh: 1 };
    stampTileOwner(tNat, 2);
    expect(g.demolish(5, 8, 5, 8)).toEqual({ ok: false, error: RIVAL_OWNED });
  });

  test('demolish refuses tram-only tile when a vehicle is on it', () => {
    const g = flatGame();
    const map = g.state.map;
    const t = map.tiles[10 * map.width + 10];
    t.tram = 10; // E+W
    t.owner = 'company';
    g.state.vehicles.push({ id: 1, kind: 'road', tram: true, state: 'moving', tx: 10, ty: 10, x: 10, y: 10, history: [{ x: 10, y: 10 }], path: [], pathIndex: 0 });

    const res = g.demolish(10, 10, 10, 10);
    expect(res.ok).toBe(false);
    expect(res.error).toBe(ERR.vehicle);
  });

  test('demolishing rail cleans up dangling neighbour signals, catenary, trk, owner, and reservations', () => {
    const g = flatGame();
    expect(g.buildRail(5, 10, 7, 10, { electric: true }).ok).toBe(true);
    const map = g.state.map;
    const midIdx = 10 * map.width + 6;
    const endIdx = 10 * map.width + 7;
    map.tiles[midIdx].signal = { kind: 'block', dir: 2 };
    g.state.resv = { [endIdx]: 42 };
    expect(g.state.resv[endIdx]).toBe(42);

    // Demolish middle tile (6,10); neighbour (7,10) loses its only rail bit (W) -> rail becomes 0
    // Neighbour (5,10) also loses its only rail bit (E) -> rail becomes 0
    const res = g.demolish(6, 10, 6, 10);
    expect(res.ok).toBe(true);

    const tEnd = map.tiles[endIdx];
    expect(tEnd.rail).toBe(0);
    expect(tEnd.elec).toBeUndefined();
    expect(tEnd.trk).toBeUndefined();
    expect(tEnd.signal).toBeUndefined();
    expect(tEnd.owner).toBeNull();
    expect(g.state.resv).toBeUndefined();
  });

  test('demolish removes owned utility links and factory conduits and respects rival ownership', () => {
    const g = flatGame();
    g.state.rivals = [{ id: 3, name: 'Rival Util', money: 1_000_000 }];

    // Place a player power line from (5,5) to (8,5)
    const placed = placeUtilityLink(g.state, 'power_line', 5, 5, 8, 5);
    expect(placed.ok).toBe(true);
    expect(g.state.utilityLinks.links.length).toBe(1);

    // Rival cannot demolish player's power line
    const rivalTry = g.demolish(6, 5, 6, 5, { owner: 3 });
    expect(rivalTry.ok).toBe(false);
    expect(rivalTry.error).toBe(RIVAL_OWNED);
    expect(g.state.utilityLinks.links.length).toBe(1);

    // Player demolishes crossing tile -> utility link removed cleanly
    const playerDem = g.demolish(6, 5, 6, 5);
    expect(playerDem.ok).toBe(true);
    expect(g.state.utilityLinks.links.length).toBe(0);

    // Factory conduit cleanup
    g.state.factoryConduits = {
      nextId: 2,
      links: [{ id: 1, kind: 'conveyor', fromId: 10, toId: 11, ownerId: null, tiles: [{ x: 10, y: 10 }, { x: 11, y: 10 }] }],
    };
    const cDem = g.demolish(11, 10, 11, 10);
    expect(cDem.ok).toBe(true);
    expect(g.state.factoryConduits.links.length).toBe(0);
  });
});

describe('Wave 27 — Bridge, tunnel, and terraform edge cases', () => {
  test('tunnelCells does not swallow an adjacent tunnel portal when demolishing the first tunnel', () => {
    const g = flatGame();
    const map = g.state.map;
    // Two back-to-back hills along y=10: tunnel 1 at x=3..5 (hill at 4), tunnel 2 at x=6..8 (hill at 7)
    map.tiles[10 * map.width + 4].height = 2;
    map.tiles[10 * map.width + 7].height = 2;

    expect(g.buildRail(3, 10, 5, 10, { tunnel: true }).ok).toBe(true);
    expect(g.buildRail(6, 10, 8, 10, { tunnel: true }).ok).toBe(true);

    // tunnelCells from tunnel 1's east portal (5,10) must only return x=3,4,5 (NOT 6!)
    const cells = tunnelCells(map, 5, 10).map((c) => c.x).sort((a, b) => a - b);
    expect(cells).toEqual([3, 4, 5]);

    // Demolishing tunnel 1 leaves tunnel 2 completely intact
    expect(g.demolish(5, 10, 5, 10).ok).toBe(true);
    expect(map.tiles[10 * map.width + 6].tunnelPortal).toBe(1);
    expect(map.tiles[10 * map.width + 7].tunnel).toBe(1);
    expect(map.tiles[10 * map.width + 8].tunnelPortal).toBe(1);
  });

  test('bridgeCells collects both spans from a shared island head so no un-demolishable fragment remains', () => {
    const g = flatGame();
    const map = g.state.map;
    // Water at x=5 and x=7, island land head at x=6
    map.tiles[10 * map.width + 5].terrain = 'water';
    map.tiles[10 * map.width + 5].height = 0;
    map.tiles[10 * map.width + 7].terrain = 'water';
    map.tiles[10 * map.width + 7].height = 0;

    expect(g.buildRail(4, 10, 6, 10).ok).toBe(true);
    expect(g.buildRail(6, 10, 8, 10).ok).toBe(true);

    const cells = bridgeCells(map, 6, 10, 'rail').map((c) => c.x).sort((a, b) => a - b);
    expect(cells).toEqual([4, 5, 6, 7, 8]);

    expect(g.demolish(6, 10, 6, 10).ok).toBe(true);
    for (let x = 4; x <= 8; x++) {
      expect(map.tiles[10 * map.width + x].rail).toBe(0);
    }
  });

  test('cmdTerraform refuses raising/lowering a water-bridge head even with autoslope on', () => {
    const g = flatGame();
    setSetting(g.state, 'autoslope', true);
    const map = g.state.map;
    map.tiles[10 * map.width + 6].terrain = 'water';
    map.tiles[10 * map.width + 6].height = 0;

    expect(g.buildRail(5, 10, 7, 10).ok).toBe(true);

    const res = g.terraform('raise', { x0: 5, y0: 10, x1: 5, y1: 10 }, { allowShoreLand: true });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('Bridge');
  });

  test('planSmartBridge rejects tunnel portal heads and rival-owned track heads', () => {
    const g = flatGame();
    const map = g.state.map;
    map.tiles[10 * map.width + 6].height = 0; // valley

    // Rival rail on head (5,10)
    map.tiles[10 * map.width + 5].rail = 10;
    stampTileOwner(map.tiles[10 * map.width + 5], 9);
    const r1 = planSmartBridge(g.state, [{ x: 5, y: 10 }, { x: 6, y: 10 }, { x: 7, y: 10 }], { layer: 'rail' });
    expect(r1.ok).toBe(false);
    expect(r1.error).toBe(RIVAL_OWNED);

    // Tunnel portal on head (5,10)
    map.tiles[10 * map.width + 5].owner = 'company';
    delete map.tiles[10 * map.width + 5].rivalId;
    map.tiles[10 * map.width + 5].playerTunnel = 1;
    map.tiles[10 * map.width + 5].tunnelPortal = 1;
    const r2 = planSmartBridge(g.state, [{ x: 5, y: 10 }, { x: 6, y: 10 }, { x: 7, y: 10 }], { layer: 'rail' });
    expect(r2.ok).toBe(false);
    expect(r2.error).toContain('tunnel');
  });
});

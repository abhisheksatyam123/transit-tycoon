/**
 * Wave 20 Track C2 tests — Explicit Factory Conduits (Conveyors & Pipelines):
 *   - `CONDUIT_KIND_BY_CLASS` & `conduitKindForResource` in `storage.js`
 *   - Bulk-only conveyor & fluid-only pipeline validation in `factoryConduits.js`
 *   - Span limit (`CONDUIT_MAX_SPAN = 8`), completion check, cost deduction, dryRun, removal
 *   - Deterministic throughput transfer (`24` conveyor / `36` pipeline), cap enforcement, Pass 4 hook
 *   - Distribution Office coordination (`isConduitSupplied` skips conduit-fed sinks)
 *   - Renderer layer (`drawFactoryConduits`) & reduce-motion pip freeze
 *   - Placement UI tool (`createConduitTool`) click/drag preview & `X` cycling
 *   - Classic Mode non-mutation
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting } from '../js/simulation/settings.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import {
  CONDUIT_KIND_BY_CLASS,
  conduitKindForResource,
  tickFactoryConnections,
} from '../js/simulation/storage.js';
import {
  CONDUIT_MAX_SPAN,
  CONVEYOR_THROUGHPUT,
  PIPELINE_THROUGHPUT,
  CONVEYOR_COST_PER_TILE,
  PIPELINE_COST_PER_TILE,
  placeFactoryConduit,
  removeFactoryConduit,
  tickExplicitFactoryConduits,
  isConduitSupplied,
} from '../js/simulation/factoryConduits.js';
import { tickDistribution } from '../js/simulation/distribution.js';
import {
  drawFactoryConduits,
  CONVEYOR_TRUSS_COLOR,
  PIPELINE_COLORS,
  pipelineColorForResource,
} from '../js/renderer/layers/conduits.js';
import { setReduceMotion } from '../js/renderer/vehicleFx.js';
import { createConduitTool } from '../js/ui/tools/conduit.js';

function setupRepublicGame(seed = 101) {
  const g = flatGame(seed);
  g.state.towns = [];
  g.state.company.money = 500000;
  setSetting(g.state, 'physicalResources', true);
  setSetting(g.state, 'republicMode', true);
  setSetting(g.state, 'distributionOffices', true);
  // Build a long road along y = 20 so buildings placed near it are valid & road-connected
  expect(g.buildRoad(4, 20, 54, 20).ok).toBe(true);
  return g;
}

function makeBuilding(state, id, buildingId, x, y, opts = {}) {
  const b = {
    id,
    buildingId,
    originX: x,
    originY: y,
    w: opts.w || 2,
    h: opts.h || 2,
    stage: opts.stage !== undefined ? opts.stage : 3,
    ownerId: opts.ownerId !== undefined ? opts.ownerId : null,
    storage: opts.storage ? { ...opts.storage } : {},
    ...(opts.storageClass ? { storageClass: opts.storageClass } : {}),
    ...(opts.storageCap ? { storageCap: opts.storageCap } : {}),
  };
  if (!Array.isArray(state.cityBuildings)) state.cityBuildings = [];
  state.cityBuildings.push(b);
  return b;
}

describe('Wave 20 Track C2: Storage Conduit Classification', () => {
  test('CONDUIT_KIND_BY_CLASS and conduitKindForResource map bulk to conveyor and fluids to pipeline', () => {
    expect(CONDUIT_KIND_BY_CLASS.aggregate).toBe('conveyor');
    expect(CONDUIT_KIND_BY_CLASS.open).toBe('conveyor');
    expect(CONDUIT_KIND_BY_CLASS.silo).toBe('conveyor');
    expect(CONDUIT_KIND_BY_CLASS.liquid).toBe('pipeline');
    expect(CONDUIT_KIND_BY_CLASS.covered).toBeUndefined();

    // Bulk / dry solids -> conveyor
    for (const r of ['coal', 'iron_ore', 'gravel', 'steel', 'wood', 'crops', 'cement']) {
      expect(conduitKindForResource(r)).toBe('conveyor');
    }
    // Fluids -> pipeline
    for (const r of ['crude_oil', 'fuel', 'bitumen', 'chemicals', 'water', 'sewage']) {
      expect(conduitKindForResource(r)).toBe('pipeline');
    }
    // Covered manufactured goods & unknown -> null
    for (const r of ['electronics', 'packaged_food', 'consumer_goods', 'clothes', 'robotics', 'unknown_cargo']) {
      expect(conduitKindForResource(r)).toBeNull();
    }
  });
});

describe('Wave 20 Track C2: Placement Validation & Removal', () => {
  test('bulk-only conveyor validation accepts bulk pairs and rejects fluids/covered', () => {
    const g = setupRepublicGame(11);
    const mine = makeBuilding(g.state, 1, 'coal_mine', 10, 18, { w: 2, h: 2 });
    const yard = makeBuilding(g.state, 2, 'aggregate_yard', 15, 18, { w: 2, h: 2 });
    const pump = makeBuilding(g.state, 3, 'oil_pumpjack', 20, 18, { w: 2, h: 2 });
    const tank = makeBuilding(g.state, 4, 'liquid_tank_farm', 25, 18, { w: 2, h: 2 });
    const fab = makeBuilding(g.state, 5, 'electronics_fab', 30, 18, { w: 2, h: 2 });
    const wh = makeBuilding(g.state, 6, 'warehouse', 34, 18, { w: 2, h: 2 });

    // Valid bulk conveyor (closest tiles: (11,18) -> (15,18), span = 4)
    const moneyBefore = g.state.company.money;
    const okRes = placeFactoryConduit({ state: g.state }, 'conveyor', mine.id, yard.id);
    expect(okRes.ok).toBe(true);
    expect(okRes.span).toBe(4);
    expect(okRes.cost).toBe(4 * CONVEYOR_COST_PER_TILE);
    expect(g.state.company.money).toBe(moneyBefore - 4 * CONVEYOR_COST_PER_TILE);
    expect(okRes.link.kind).toBe('conveyor');
    expect(okRes.link.throughput).toBe(CONVEYOR_THROUGHPUT);
    expect(okRes.link.tiles.length).toBe(5);

    // Reject fluid pair on conveyor
    const badFluid = placeFactoryConduit({ state: g.state }, 'conveyor', pump.id, tank.id);
    expect(badFluid.ok).toBe(false);
    expect(badFluid.error).toMatch(/pipeline/i);

    // Reject covered goods on conveyor
    const badCovered = placeFactoryConduit({ state: g.state }, 'conveyor', fab.id, wh.id);
    expect(badCovered.ok).toBe(false);

    // Reject cross-class coal_mine -> liquid_tank_farm
    const badCross = placeFactoryConduit({ state: g.state }, 'conveyor', mine.id, tank.id);
    expect(badCross.ok).toBe(false);
  });

  test('fluid-only pipeline validation accepts fluid pairs and rejects bulk pairs', () => {
    const g = setupRepublicGame(12);
    const pump = makeBuilding(g.state, 1, 'oil_pumpjack', 10, 18, { w: 2, h: 2 });
    const tank = makeBuilding(g.state, 2, 'liquid_tank_farm', 14, 18, { w: 2, h: 2 });
    const mine = makeBuilding(g.state, 3, 'coal_mine', 20, 18, { w: 2, h: 2 });
    const yard = makeBuilding(g.state, 4, 'aggregate_yard', 24, 18, { w: 2, h: 2 });

    // Closest tiles: (11,18) -> (14,18), span = 3
    const moneyBefore = g.state.company.money;
    const okRes = placeFactoryConduit({ state: g.state }, 'pipeline', pump.id, tank.id);
    expect(okRes.ok).toBe(true);
    expect(okRes.span).toBe(3);
    expect(okRes.cost).toBe(3 * PIPELINE_COST_PER_TILE);
    expect(g.state.company.money).toBe(moneyBefore - 3 * PIPELINE_COST_PER_TILE);
    expect(okRes.link.kind).toBe('pipeline');
    expect(okRes.link.throughput).toBe(PIPELINE_THROUGHPUT);

    // Reject bulk pair on pipeline
    const badBulk = placeFactoryConduit({ state: g.state }, 'pipeline', mine.id, yard.id);
    expect(badBulk.ok).toBe(false);
    expect(badBulk.error).toMatch(/conveyor/i);
  });

  test('enforces CONDUIT_MAX_SPAN = 8, completion stage === 3, dryRun non-mutation, and removal', () => {
    const g = setupRepublicGame(13);
    const mine = makeBuilding(g.state, 1, 'coal_mine', 10, 18, { w: 1, h: 1 });
    const yardAt8 = makeBuilding(g.state, 2, 'aggregate_yard', 18, 18, { w: 1, h: 1 });
    const yardAt9 = makeBuilding(g.state, 3, 'aggregate_yard', 19, 18, { w: 1, h: 1 });
    const incompleteYard = makeBuilding(g.state, 4, 'aggregate_yard', 12, 18, { w: 1, h: 1, stage: 1 });

    // dryRun must NOT initialize state.factoryConduits
    const dry = placeFactoryConduit({ state: g.state }, 'conveyor', mine.id, yardAt8.id, { dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.span).toBe(CONDUIT_MAX_SPAN);
    expect(g.state.factoryConduits).toBeUndefined();

    // Incomplete building rejected
    const inc = placeFactoryConduit({ state: g.state }, 'conveyor', mine.id, incompleteYard.id);
    expect(inc.ok).toBe(false);
    expect(g.state.factoryConduits).toBeUndefined();

    // Span 9 rejected
    const tooFar = placeFactoryConduit({ state: g.state }, 'conveyor', mine.id, yardAt9.id);
    expect(tooFar.ok).toBe(false);
    expect(tooFar.span).toBe(9);
    expect(g.state.factoryConduits).toBeUndefined();

    // Span 8 accepted
    const placed = placeFactoryConduit({ state: g.state }, 'conveyor', mine.id, yardAt8.id);
    expect(placed.ok).toBe(true);
    expect(g.state.factoryConduits.links.length).toBe(1);

    // Duplicate rejected
    const dup = placeFactoryConduit({ state: g.state }, 'conveyor', mine.id, yardAt8.id);
    expect(dup.ok).toBe(false);

    // Remove by tile position
    const midTile = placed.tiles[2];
    const remPos = removeFactoryConduit({ state: g.state }, midTile);
    expect(remPos.ok).toBe(true);
    expect(g.state.factoryConduits.links.length).toBe(0);

    // Re-place and remove by id
    const placed2 = placeFactoryConduit({ state: g.state }, 'conveyor', mine.id, yardAt8.id);
    expect(placed2.ok).toBe(true);
    const remId = removeFactoryConduit({ state: g.state }, placed2.link.id);
    expect(remId.ok).toBe(true);
    expect(g.state.factoryConduits.links.length).toBe(0);
  });
});

describe('Wave 20 Track C2: Deterministic Throughput Transfer & Pass 4', () => {
  test('transfers up to link.throughput in ascending id order respecting storage caps', () => {
    const g = setupRepublicGame(14);
    const coalMine = makeBuilding(g.state, 1, 'coal_mine', 10, 18, { w: 1, h: 1, storage: { coal: 60 } });
    const steelMill1 = makeBuilding(g.state, 2, 'steel_mill', 14, 18, { w: 1, h: 1, storageCap: 100 });
    const steelMill2 = makeBuilding(g.state, 3, 'steel_mill', 10, 22, { w: 1, h: 1, storageCap: 20 });
    const pump = makeBuilding(g.state, 4, 'oil_pumpjack', 22, 18, { w: 1, h: 1, storage: { crude_oil: 50 } });
    const tank = makeBuilding(g.state, 5, 'liquid_tank_farm', 26, 18, { w: 1, h: 1, storageCap: 500 });

    const c1 = placeFactoryConduit({ state: g.state }, 'conveyor', coalMine.id, steelMill1.id);
    const c2 = placeFactoryConduit({ state: g.state }, 'conveyor', coalMine.id, steelMill2.id);
    const p1 = placeFactoryConduit({ state: g.state }, 'pipeline', pump.id, tank.id);
    expect(c1.ok && c2.ok && p1.ok).toBe(true);

    // Deliberately reverse links array order to prove tickExplicitFactoryConduits sorts by ascending id
    g.state.factoryConduits.links.reverse();

    const res = tickFactoryConnections(g.state);
    // Link 1 (conveyor): moves 24 coal to steelMill1 (remaining coal = 36)
    // Link 2 (conveyor): steelMill2 cap is 20, so moves 20 coal (remaining coal = 16)
    // Link 3 (pipeline): moves 36 crude_oil to tank (remaining crude_oil = 14)
    expect(steelMill1.storage.coal).toBe(CONVEYOR_THROUGHPUT);
    expect(steelMill2.storage.coal).toBe(20);
    expect(coalMine.storage.coal).toBe(16);
    expect(tank.storage.crude_oil).toBe(PIPELINE_THROUGHPUT);
    expect(pump.storage.crude_oil).toBe(14);

    expect(c1.link.lastMoved).toBe(24);
    expect(c1.link.lastResId).toBe('coal');
    expect(c2.link.lastMoved).toBe(20);
    expect(c2.link.lastResId).toBe('coal');
    expect(p1.link.lastMoved).toBe(36);
    expect(p1.link.lastResId).toBe('crude_oil');
    expect(res.transferred).toBe(24 + 20 + 36);
  });
});

describe('Wave 20 Track C2: Distribution Office Coordination', () => {
  test('isConduitSupplied returns true only when active source holds resId > 0, and DO skips conduit-fed sinks', () => {
    const g = setupRepublicGame(15);
    setSetting(g.state, 'republicMode', false); // non-strict DO so instant transfer tests sink selection cleanly
    setSetting(g.state, 'physicalResources', true);
    setSetting(g.state, 'distributionOffices', true);

    makeBuilding(g.state, 10, 'distribution_office', 12, 18, { w: 2, h: 2 });
    const coalMine = makeBuilding(g.state, 11, 'coal_mine', 8, 18, { w: 1, h: 1, storage: { coal: 80 } });
    const fedMill = makeBuilding(g.state, 12, 'steel_mill', 14, 18, { w: 1, h: 1 });
    const unfedMill = makeBuilding(g.state, 13, 'steel_mill', 18, 18, { w: 1, h: 1 });

    // Connect coalMine -> fedMill via conveyor
    const placed = placeFactoryConduit({ state: g.state }, 'conveyor', coalMine.id, fedMill.id);
    expect(placed.ok).toBe(true);

    expect(isConduitSupplied(g.state, fedMill.id, 'coal')).toBe(true);
    expect(isConduitSupplied(g.state, fedMill.id, 'iron_ore')).toBe(false);
    expect(isConduitSupplied(g.state, unfedMill.id, 'coal')).toBe(false);

    // Tick DO: must skip fedMill for coal and deliver coal only to unfedMill
    const distRes = tickDistribution(g.state, { force: true, instant: true });
    expect(distRes.ran).toBe(true);
    expect(fedMill.storage.coal || 0).toBe(0);
    expect(unfedMill.storage.coal).toBeGreaterThan(0);

    // If conduit source runs dry, isConduitSupplied becomes false
    coalMine.storage.coal = 0;
    expect(isConduitSupplied(g.state, fedMill.id, 'coal')).toBe(false);
  });
});

describe('Wave 20 Track C2: Renderer & UI Tool', () => {
  test('drawFactoryConduits renders truss conveyors and color-coded pipelines and freezes pips under reduceMotion', () => {
    const g = setupRepublicGame(16);
    const mine = makeBuilding(g.state, 1, 'coal_mine', 10, 18, { w: 1, h: 1, storage: { coal: 40 } });
    const yard = makeBuilding(g.state, 2, 'aggregate_yard', 14, 18, { w: 1, h: 1 });
    const pump = makeBuilding(g.state, 3, 'oil_pumpjack', 10, 22, { w: 1, h: 1, storage: { crude_oil: 40 } });
    const tank = makeBuilding(g.state, 4, 'liquid_tank_farm', 14, 22, { w: 1, h: 1 });

    placeFactoryConduit({ state: g.state }, 'conveyor', mine.id, yard.id);
    placeFactoryConduit({ state: g.state }, 'pipeline', pump.id, tank.id);
    tickExplicitFactoryConduits(g.state);

    const makeMockCtx = () => {
      const strokes = [];
      const arcs = [];
      return {
        strokes,
        arcs,
        strokeStyle: '',
        fillStyle: '',
        lineWidth: 1,
        lineCap: '',
        lineJoin: '',
        save() {},
        restore() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() { strokes.push(this.strokeStyle); },
        fill() {},
        arc(x, y, r) { arcs.push({ x, y, r }); },
      };
    };

    let centerHCalls = 0;
    const heights = { centerH: () => { centerHCalls++; return 1; } };

    // Normal motion: pip positions change between tick 0 and tick 5
    setReduceMotion(false);
    g.state.tick = 0;
    const ctx0 = makeMockCtx();
    drawFactoryConduits(ctx0, g.state, heights, { x0: 0, x1: 30, y0: 0, y1: 30 });
    expect(centerHCalls).toBeGreaterThan(0);
    expect(ctx0.strokes).toContain(CONVEYOR_TRUSS_COLOR);
    expect(ctx0.strokes).toContain(PIPELINE_COLORS.crude_oil);
    expect(pipelineColorForResource('fuel')).toBe('#f59e0b');
    expect(pipelineColorForResource('bitumen')).toBe('#1e293b');
    expect(pipelineColorForResource('chemicals')).toBe('#10b981');
    expect(pipelineColorForResource('water')).toBe('#06b6d4');

    g.state.tick = 5;
    const ctx5 = makeMockCtx();
    drawFactoryConduits(ctx5, g.state, heights, { x0: 0, x1: 30, y0: 0, y1: 30 });
    expect(ctx5.arcs[0].x).not.toBeCloseTo(ctx0.arcs[0].x, 3);

    // Reduce motion: pip positions are frozen across ticks
    setReduceMotion(true);
    g.state.tick = 0;
    const ctxR0 = makeMockCtx();
    drawFactoryConduits(ctxR0, g.state, heights, { x0: 0, x1: 30, y0: 0, y1: 30 });
    g.state.tick = 5;
    const ctxR5 = makeMockCtx();
    drawFactoryConduits(ctxR5, g.state, heights, { x0: 0, x1: 30, y0: 0, y1: 30 });
    expect(ctxR5.arcs[0].x).toBeCloseTo(ctxR0.arcs[0].x, 6);
    expect(ctxR5.arcs[0].y).toBeCloseTo(ctxR0.arcs[0].y, 6);
    setReduceMotion(false);
  });

  test('createConduitTool supports X cycling, green/red L-path preview, and drag placement', () => {
    const g = setupRepublicGame(17);
    const mine = makeBuilding(g.state, 1, 'coal_mine', 10, 18, { w: 2, h: 2 });
    const yard = makeBuilding(g.state, 2, 'aggregate_yard', 15, 18, { w: 2, h: 2 });
    const tank = makeBuilding(g.state, 3, 'liquid_tank_farm', 10, 23, { w: 2, h: 2 });

    const app = {
      game: g,
      renderer: { overlay: { preview: null, hover: null } },
      ui: { updateHint() {} },
      toast() {},
      exec() {},
    };

    const tool = createConduitTool(app);
    expect(tool.getOptions().kind).toBe('conveyor');

    // X cycles conveyor -> pipeline -> conveyor
    expect(tool.key({ key: 'x' })).toBe(true);
    expect(tool.getOptions().kind).toBe('pipeline');
    expect(tool.key({ key: 'X' })).toBe(true);
    expect(tool.getOptions().kind).toBe('conveyor');

    // Drag from coal_mine to incompatible liquid_tank_farm -> red preview (ok: false)
    tool.down({ x: 10, y: 18 });
    tool.move({ x: 10, y: 23 });
    expect(app.renderer.overlay.preview.ok).toBe(false);
    expect(app.renderer.overlay.preview.tiles.length).toBeGreaterThan(1);

    // Move to compatible aggregate_yard -> green preview (ok: true)
    tool.move({ x: 15, y: 18 });
    expect(app.renderer.overlay.preview.ok).toBe(true);
    expect(app.renderer.overlay.preview.cost).toBe(4 * CONVEYOR_COST_PER_TILE);

    // Release on aggregate_yard -> places conduit
    tool.up({ x: 15, y: 18 });
    expect(g.state.factoryConduits?.links?.length).toBe(1);
    expect(g.state.factoryConduits.links[0].fromId).toBe(mine.id);
    expect(g.state.factoryConduits.links[0].toId).toBe(yard.id);
    expect(tank.id).toBe(3);
  });
});

describe('Wave 20 Track C2: Classic Mode Non-Mutation', () => {
  test('Classic Mode game never creates state.factoryConduits when ticking', () => {
    const g = flatGame(1);
    expect(g.state.factoryConduits).toBeUndefined();
    for (let i = 0; i < 60; i++) g.step();
    tickFactoryConnections(g.state);
    expect(g.state.factoryConduits).toBeUndefined();
  });
});

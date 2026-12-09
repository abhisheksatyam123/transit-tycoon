import { describe, it, expect } from 'bun:test';
import { HEAT_EXCHANGER_ID, UTILITY_BUILDINGS, UTILITY_BUILDING_BY_ID } from '../js/config/utilityBuildings.js';
import {
  UTILITY_LINK_COSTS,
  placeUtilityLink,
  removeUtilityLink,
  nodesConnectedByCorridor,
  deriveAutoUtilityLinks,
} from '../js/simulation/utilityLinks.js';
import {
  HEAT_PIPE_LINK_RANGE,
  HEAT_EXCHANGER_RADIUS,
  HEAT_EXCHANGER_CAPACITY,
  recomputeHeatingNetwork,
} from '../js/simulation/heatingNetwork.js';
import { recomputePowerGrid, powerRatio } from '../js/simulation/powerGrid.js';
import { recomputeWaterNetwork, waterRatio } from '../js/simulation/waterNetwork.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import { updateCitizenNeeds } from '../js/simulation/citizenNeeds.js';
import { createCompany } from '../js/simulation/economy.js';
import {
  collectUtilityOverlayItems,
  drawUtilityOverlay,
  drawUtilityConduits,
} from '../js/renderer/layers/utilityOverlays.js';
import { createUtilityLinkTool } from '../js/ui/tools/utilityLink.js';

function makeMap(w = 64, h = 64) {
  const tiles = new Array(w * h);
  for (let i = 0; i < w * h; i++) tiles[i] = { terrain: 'grass', height: 0 };
  return { width: w, height: h, tiles };
}

function makeState(settings = {}, cityBuildings = []) {
  return {
    tick: 24,
    date: { year: 1965, month: 0, day: 1 }, // Jan (winter)
    map: makeMap(64, 64),
    company: createCompany('Republic Works'),
    settings: { ...settings },
    cityBuildings,
    towns: [],
  };
}

function makeMockCtx() {
  const calls = [];
  const ctx = {
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() { calls.push({ op: 'save' }); },
    restore() { calls.push({ op: 'restore' }); },
    beginPath() { calls.push({ op: 'beginPath' }); },
    closePath() { calls.push({ op: 'closePath' }); },
    moveTo(x, y) { calls.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { calls.push({ op: 'lineTo', x, y }); },
    quadraticCurveTo(cpx, cpy, x, y) { calls.push({ op: 'quadraticCurveTo', cpx, cpy, x, y }); },
    rect(x, y, w, h) { calls.push({ op: 'rect', x, y, w, h }); },
    roundRect(x, y, w, h, r) { calls.push({ op: 'roundRect', x, y, w, h, r }); },
    fill() { calls.push({ op: 'fill', fillStyle: this.fillStyle }); },
    stroke() { calls.push({ op: 'stroke', strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
    setLineDash(dash) { calls.push({ op: 'setLineDash', dash: [...dash] }); },
    measureText(text) { return { width: String(text).length * 6 }; },
    fillText(text, x, y) { calls.push({ op: 'fillText', text, x, y, fillStyle: this.fillStyle }); },
  };
  return ctx;
}

describe('Wave 20 Track C1 — utilityBuildings config', () => {
  it('defines heat_exchanger with exact zero-pollution district heating specs', () => {
    expect(HEAT_EXCHANGER_ID).toBe('heat_exchanger');
    expect(Array.isArray(UTILITY_BUILDINGS)).toBe(true);
    const hex = UTILITY_BUILDING_BY_ID[HEAT_EXCHANGER_ID];
    expect(hex).toBeDefined();
    expect(hex.w).toBe(1);
    expect(hex.h).toBe(1);
    expect(hex.category).toBe('utilities');
    expect(hex.cost).toBe(8500);
    expect(hex.jobs).toBe(0);
    expect(hex.pollutionDelta).toBe(0);
    expect(hex.noiseDelta).toBe(4);
    expect(hex.requiresRoadAccess).toBe(true);
    expect(hex.buildTicks).toBe(28);
    expect(hex.heatingNode).toBe('exchanger');
    expect(hex.heatingServiceRadius).toBe(12);
    expect(hex.heatingCapacity).toBe(800);
    expect(hex.heatingLinkRange).toBe(24);
    expect(hex.powerDemand).toBe(6);
  });
});

describe('Wave 20 Track C1 — utilityLinks & Kruskal MST', () => {
  it('keeps state.utilityLinks strictly lazy on dryRun and read-only calls, charges via spend on commit', () => {
    const state = makeState();
    const startMoney = state.company.money;

    // Read-only calls never initialize state.utilityLinks
    nodesConnectedByCorridor(state, 'power_line', [{ id: 1, x: 2, y: 2 }]);
    deriveAutoUtilityLinks(state, 'power_line', [{ id: 1, x: 2, y: 2 }, { id: 2, x: 6, y: 2 }]);
    expect(state.utilityLinks).toBeUndefined();

    // dryRun never initializes state.utilityLinks or spends money
    const dry = placeUtilityLink({ state }, 'power_line', 2, 2, 5, 4, { dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.tiles).toBe(6); // (2,2)->(3,2)->(4,2)->(5,2)->(5,3)->(5,4)
    expect(dry.cost).toBe(6 * UTILITY_LINK_COSTS.power_line);
    expect(state.utilityLinks).toBeUndefined();
    expect(state.company.money).toBe(startMoney);

    // Commit creates state.utilityLinks and spends via ledger
    const res = placeUtilityLink({ state }, 'power_line', 2, 2, 5, 4);
    expect(res.ok).toBe(true);
    expect(res.id).toBe(1);
    expect(state.utilityLinks.links.length).toBe(1);
    expect(state.company.money).toBe(startMoney - 6 * UTILITY_LINK_COSTS.power_line);
    expect(state.company.ledger.current.byType.construction).toBe(6 * UTILITY_LINK_COSTS.power_line);

    // removeUtilityLink removes link passing through tile
    const rem = removeUtilityLink({ state }, 5, 3, 'power_line');
    expect(rem.ok).toBe(true);
    expect(rem.removed).toBe(1);
    expect(state.utilityLinks.links.length).toBe(0);
  });

  it('deriveAutoUtilityLinks computes deterministic Kruskal MST tie-broken by (dist, minId, maxId)', () => {
    const state = makeState();
    // Square of 4 nodes spaced 4 tiles apart: all 4 perimeter edges have dist 4, diagonals have dist 8
    const nodes = [
      { id: 10, x: 0, y: 0 },
      { id: 20, x: 4, y: 0 },
      { id: 30, x: 4, y: 4 },
      { id: 40, x: 0, y: 4 },
    ];
    const edges = deriveAutoUtilityLinks(state, 'power_line', nodes, 16);
    expect(edges.length).toBe(3); // MST of 4 connected nodes has 3 edges
    expect(edges.map((e) => [e.fromId, e.toId, e.dist])).toEqual([
      [10, 20, 4],
      [10, 40, 4],
      [20, 30, 4],
    ]);
    expect(state.utilityLinks).toBeUndefined();
  });
});

describe('Wave 20 Track C1 — physicalUtilityCorridors isolation in powerGrid & waterNetwork', () => {
  it('isolates power plant & substation under physicalUtilityCorridors until power_line connects them', () => {
    const plant = { id: 1, buildingId: 'coal_power_plant', originX: 4, originY: 4, w: 2, h: 2, stage: 3, lastRan: true };
    const sub = { id: 2, buildingId: 'substation', originX: 12, originY: 4, w: 1, h: 1, stage: 3 };
    const factory = { id: 3, buildingId: 'steel_mill', originX: 14, originY: 4, w: 3, h: 2, stage: 3 };
    const state = makeState(
      { powerGrid: true, physicalUtilityCorridors: true },
      [plant, sub, factory],
    );

    // Without power_line, plant and substation are in separate components (d > 2)
    recomputePowerGrid(state);
    expect(state.powerGrid.networks.length).toBe(2);
    expect(powerRatio(state, 3)).toBe(0);

    // Place power_line from apron of coal_power_plant (x=6,y=4) to apron of substation (x=11,y=4)
    const placed = placeUtilityLink({ state }, 'power_line', 6, 4, 11, 4);
    expect(placed.ok).toBe(true);

    recomputePowerGrid(state);
    expect(state.powerGrid.networks.length).toBe(1);
    expect(powerRatio(state, 3)).toBe(1);
  });

  it('isolates water pump & water tower under physicalUtilityCorridors until water_pipe connects them', () => {
    const pump = { id: 1, buildingId: 'water_pump', originX: 4, originY: 10, w: 1, h: 1, stage: 3, lastRan: true };
    const tower = { id: 2, buildingId: 'water_tower', originX: 12, originY: 10, w: 1, h: 1, stage: 3 };
    const factory = { id: 3, buildingId: 'steel_mill', originX: 14, originY: 10, w: 3, h: 2, stage: 3 };
    const state = makeState(
      { waterNetwork: true, physicalUtilityCorridors: true },
      [pump, tower, factory],
    );

    recomputeWaterNetwork(state);
    expect(state.waterNetwork.networks.length).toBe(2);
    expect(waterRatio(state, 3)).toBe(0);

    const placed = placeUtilityLink({ state }, 'water_pipe', 5, 10, 11, 10);
    expect(placed.ok).toBe(true);

    recomputeWaterNetwork(state);
    expect(state.waterNetwork.networks.length).toBe(1);
    expect(waterRatio(state, 3)).toBe(1);
  });
});

describe('Wave 20 Track C1 — District Heating Network, heat_exchanger & heating_plant.lastRan', () => {
  it('heats distant zero-pollution residential homes via heat_exchanger + heating_pipe and respects exchanger power & load', () => {
    expect(HEAT_PIPE_LINK_RANGE).toBe(24);
    expect(HEAT_EXCHANGER_RADIUS).toBe(12);
    expect(HEAT_EXCHANGER_CAPACITY).toBe(800);

    const plant = { id: 1, buildingId: 'heating_plant', originX: 4, originY: 4, w: 2, h: 2, stage: 3, lastRan: true };
    const hex = { id: 2, buildingId: HEAT_EXCHANGER_ID, originX: 26, originY: 4, w: 1, h: 1, stage: 3, powerRatio: 1 };
    // House is 26 tiles from plant (outside 18-tile direct radius) but 4 tiles from heat_exchanger (inside 12-tile radius)
    const home = { id: 3, buildingId: 'apartment_block', category: 'residential', originX: 30, originY: 4, stage: 3, pop: 400 };
    const state = makeState(
      { republicMode: true, citizenNeeds: true, physicalUtilityCorridors: true },
      [plant, hex, home],
    );

    // Isolated before heating_pipe is placed
    recomputeHeatingNetwork(state);
    expect(state.heatingNetwork.byBuilding[3]).toBe(0);
    expect(state.heatingNetwork.unheated).toBe(1);

    // Connect heating_plant apron (6,4) to heat_exchanger apron (25,4)
    const pipe = placeUtilityLink({ state }, 'heating_pipe', 6, 4, 25, 4);
    expect(pipe.ok).toBe(true);

    recomputeHeatingNetwork(state);
    expect(state.heatingNetwork.byBuilding[3]).toBe(1);
    expect(state.heatingNetwork.exchangerLoad[2]).toBe(0.5);
    expect(state.heatingNetwork.unheated).toBe(0);

    // citizenNeeds consumes state.heatingNetwork.byBuilding
    const needs = updateCitizenNeeds(state);
    expect(needs.winter).toBe(true);
    expect(needs.heatingRatio).toBe(1);

    // Unpowered heat_exchanger drops downstream heating to 0
    hex.powerRatio = 0;
    recomputeHeatingNetwork(state);
    expect(state.heatingNetwork.byBuilding[3]).toBe(0);
    const needsUnpowered = updateCitizenNeeds(state);
    expect(needsUnpowered.heatingRatio).toBe(0);

    // Overloaded heat_exchanger (>800 pop) clamps proportionally
    hex.powerRatio = 1;
    home.pop = 1600; // 2x exchanger capacity (800), plant cap is 1500
    recomputeHeatingNetwork(state);
    expect(state.heatingNetwork.exchangerLoad[2]).toBe(2);
    expect(state.heatingNetwork.byBuilding[3]).toBe(0.5);
  });

  it('supplyChain records heating_plant.lastRan and invokes recomputeHeatingNetwork in Republic Mode', () => {
    const plant = {
      id: 10,
      buildingId: 'heating_plant',
      originX: 4,
      originY: 4,
      w: 2,
      h: 2,
      stage: 3,
      storage: { coal: 10 },
    };
    const home = { id: 11, buildingId: 'apartment_block', category: 'residential', originX: 8, originY: 4, stage: 3, pop: 200 };
    const state = makeState(
      { republicMode: true, physicalResources: true },
      [plant, home],
    );

    // Cycle 1: plant has coal -> runs and sets lastRan = true
    tickSupplyChain(state, null, { force: true });
    expect(plant.lastRan).toBe(true);
    expect(state.heatingNetwork).toBeDefined();
    expect(state.heatingNetwork.byBuilding[11]).toBe(1);

    // Drain coal -> next cycle sets lastRan = false
    plant.storage.coal = 0;
    tickSupplyChain(state, null, { force: true });
    expect(plant.lastRan).toBe(false);

    // Following cycle sees lastRan === false -> unheated
    tickSupplyChain(state, null, { force: true });
    expect(state.heatingNetwork.byBuilding[11]).toBe(0);
  });
});

describe('Wave 20 Track C1 — utilityOverlays P0 fixes & drawUtilityConduits', () => {
  it('uses heights.centerH, culls multi-tile footprints by any-tile-in-range, draws dark pills & heating rings', () => {
    const plant = { id: 1, buildingId: 'heating_plant', originX: 4, originY: 4, w: 2, h: 2, stage: 3, lastRan: true };
    const hexOn = { id: 2, buildingId: HEAT_EXCHANGER_ID, originX: 10, originY: 4, w: 1, h: 1, stage: 3, powerRatio: 1 };
    const hexDry = { id: 3, buildingId: HEAT_EXCHANGER_ID, originX: 50, originY: 50, w: 1, h: 1, stage: 3, powerRatio: 1 };
    const state = makeState({ republicMode: true }, [plant, hexOn, hexDry]);
    recomputeHeatingNetwork(state);

    const items = collectUtilityOverlayItems(state, 'heating');
    const hexOnItem = items.find((i) => i.buildingId === 2);
    const hexDryItem = items.find((i) => i.buildingId === 3);
    expect(hexOnItem?.label).toBe('HEX ON');
    expect(hexDryItem?.label).toBe('HEX DRY');

    let centerHCalls = 0;
    const heights = {
      centerH(x, y) {
        centerHCalls++;
        return (x + y) % 3;
      },
    };
    const ctx = makeMockCtx();
    // Plant origin (4,4) is OUTSIDE range x0:5..12, but tile (5,4) and (5,5) are INSIDE range!
    const count = drawUtilityOverlay(ctx, state, heights, {
      mode: 'heating',
      range: { x0: 5, y0: 4, x1: 12, y1: 10 },
    });
    expect(count).toBe(2); // plant (multi-tile overlap) + hexOn (origin in range), hexDry culled
    expect(centerHCalls).toBeGreaterThan(0);

    // Railhead Dispatch dark pill fill & dashed #fb923c thermal coverage ring
    expect(ctx.calls.some((c) => c.op === 'fill' && c.fillStyle === 'rgba(28,26,23,0.92)')).toBe(true);
    expect(ctx.calls.some((c) => c.op === 'setLineDash' && c.dash[0] === 6 && c.dash[1] === 4)).toBe(true);
    expect(ctx.calls.some((c) => c.op === 'stroke' && c.strokeStyle === '#fb923c')).toBe(true);
    expect(ctx.calls.some((c) => c.op === 'fillText' && c.text === 'HEX ON')).toBe(true);
  });

  it('drawUtilityConduits renders physical links, auto MST spans, sagged power wires, and lens-gated water pipes', () => {
    const p1 = { id: 1, buildingId: 'coal_power_plant', originX: 4, originY: 4, w: 2, h: 2, stage: 3, lastRan: true };
    const sub = { id: 2, buildingId: 'substation', originX: 10, originY: 4, w: 1, h: 1, stage: 3 };
    const pump = { id: 3, buildingId: 'water_pump', originX: 4, originY: 12, w: 1, h: 1, stage: 3, lastRan: true };
    const tower = { id: 4, buildingId: 'water_tower', originX: 10, originY: 12, w: 1, h: 1, stage: 3 };
    const state = makeState({}, [p1, sub, pump, tower]);
    placeUtilityLink({ state }, 'water_pipe', 5, 12, 9, 12);
    placeUtilityLink({ state }, 'heating_pipe', 4, 20, 8, 20);

    const heights = { centerH: () => 0 };
    const range = { x0: 0, y0: 0, x1: 30, y1: 30 };

    // Base mode: renders auto power MST span (with sagged quadraticCurveTo wires) + explicit heating_pipe, NOT water_pipe
    const baseCtx = makeMockCtx();
    const baseCount = drawUtilityConduits(baseCtx, state, heights, range, { mode: 'base' });
    expect(baseCount).toBeGreaterThan(0);
    expect(baseCtx.calls.some((c) => c.op === 'quadraticCurveTo')).toBe(true);
    expect(baseCtx.calls.some((c) => c.op === 'stroke' && c.strokeStyle === '#fb923c')).toBe(true);
    expect(baseCtx.calls.some((c) => c.op === 'stroke' && c.strokeStyle === '#22d3ee')).toBe(false);

    // Water lens mode: reveals water pipes (#22d3ee)
    const waterCtx = makeMockCtx();
    const waterCount = drawUtilityConduits(waterCtx, state, heights, range, { mode: 'water' });
    expect(waterCount).toBeGreaterThan(0);
    expect(waterCtx.calls.some((c) => c.op === 'stroke' && c.strokeStyle === '#22d3ee')).toBe(true);
  });
});

describe('Wave 20 Track C1 — createUtilityLinkTool UI tool', () => {
  it('cycles power_line -> water_pipe -> heating_pipe on X and toggles removeMode on R', () => {
    const toasts = [];
    const app = {
      game: { state: makeState() },
      renderer: { ghost: null, view: {}, overlay: {} },
      ui: { updateHint() {} },
      toast(msg) { toasts.push(msg); },
    };
    const tool = createUtilityLinkTool(app);
    expect(tool.id).toBe('utility_link');
    expect(tool.kind).toBe('power_line');
    expect(tool.removeMode).toBe(false);

    expect(tool.key({ key: 'x' })).toBe(true);
    expect(tool.kind).toBe('water_pipe');
    expect(tool.key({ key: 'X' })).toBe(true);
    expect(tool.kind).toBe('heating_pipe');
    expect(tool.key({ key: 'x' })).toBe(true);
    expect(tool.kind).toBe('power_line');

    expect(tool.key({ key: 'r' })).toBe(true);
    expect(tool.removeMode).toBe(true);
    expect(tool.key({ key: 'R' })).toBe(true);
    expect(tool.removeMode).toBe(false);
    expect(toasts.length).toBe(5);
  });
});

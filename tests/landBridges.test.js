import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { Game } from '../js/simulation/game.js';
import { planLandBridge, landBridgeCells } from '../js/simulation/landBridges.js';
import { serializeState, parseState } from '../js/simulation/save.js';

const N = 1, E = 2, S = 4, W = 8;

/** Flat game (height 3) with tiles x0..x1 on row y lowered to height h (default 1). */
function valley(x0, x1, y, h = 1, headH = 3) {
  const g = flatGame();
  for (let x = 0; x < g.state.map.width; x++) {
    for (let row = 0; row < g.state.map.height; row++) {
      g.tile(x, row).height = headH;
    }
  }
  for (let x = x0; x <= x1; x++) {
    g.tile(x, y).height = h;
  }
  return g;
}

describe('player rail valley bridges (B1)', () => {
  test('planLandBridge ok and errors', () => {
    const g = valley(31, 33, 20, 1, 3);
    const map = g.state.map;

    // not straight
    const notStraight = [ { x: 30, y: 20 }, { x: 31, y: 20 }, { x: 31, y: 21 } ];
    expect(planLandBridge(map, notStraight).ok).toBe(false);
    expect(planLandBridge(map, notStraight).error).toMatch(/straight/i);

    // heads two levels apart: Wave 16 auto-levels abutments to a common deck height
    g.tile(30, 20).height = 3;
    g.tile(34, 20).height = 5;
    const pts = [ { x: 30, y: 20 }, { x: 31, y: 20 }, { x: 32, y: 20 }, { x: 33, y: 20 }, { x: 34, y: 20 } ];
    const diff2Plan = planLandBridge(map, pts, 'rail', 12, g.state);
    expect(diff2Plan.ok).toBe(true);
    expect(diff2Plan.levels.length).toBeGreaterThan(0);
    expect(diff2Plan.height).toBeGreaterThanOrEqual(3);

    // reset heads to equal
    g.tile(34, 20).height = 3;

    // deck tile at head height: Wave 16 auto-raises both heads to clear it; at height cap it is refused
    g.tile(32, 20).height = 3;
    const raisedPlan = planLandBridge(map, pts, 'rail', 12, g.state);
    expect(raisedPlan.ok).toBe(true);
    expect(raisedPlan.height).toBeGreaterThanOrEqual(4);
    g.tile(32, 20).height = 7;
    const capPlan = planLandBridge(map, pts, 'rail', 12, g.state);
    expect(capPlan.ok).toBe(false);
    expect(capPlan.error).toMatch(/height limit/i);
    g.tile(32, 20).height = 1;

    // deck tile occupied by track
    g.tile(32, 20).rail = 5;
    expect(planLandBridge(map, pts).ok).toBe(false);
    expect(planLandBridge(map, pts).error).toMatch(/blocked by track or road/i);
    g.tile(32, 20).rail = 0;

    // deck tile occupied by building
    g.tile(32, 20).building = { type: 'house' };
    expect(planLandBridge(map, pts).ok).toBe(false);
    expect(planLandBridge(map, pts).error).toMatch(/blocked by a building/i);
    g.tile(32, 20).building = null;

    // head on water
    g.tile(30, 20).terrain = 'water';
    expect(planLandBridge(map, pts).ok).toBe(false);
    expect(planLandBridge(map, pts).error).toMatch(/heads must be on land/i);
    g.tile(30, 20).terrain = 'grass';

    // too short (< 3 tiles)
    expect(planLandBridge(map, pts.slice(0, 2)).ok).toBe(false);

    // too long (19 tiles > MAX_BRIDGE_LENGTH = 12)
    const longPts = [];
    for (let x = 10; x <= 28; x++) longPts.push({ x, y: 20 });
    expect(planLandBridge(map, longPts).ok).toBe(false);
    expect(planLandBridge(map, longPts).error).toMatch(/too long/i);

    // valid plan
    const plan = planLandBridge(map, pts);
    expect(plan.ok).toBe(true);
    expect(plan.height).toBe(3);
    expect(plan.deck.size).toBe(3);
  });

  test('buildLandBridge sets lazy fields, charges cost, and dryRun works', () => {
    const g = valley(31, 33, 20, 1, 3);
    const beforeMoney = g.state.company.money;

    const dry = g.buildLandBridge(30, 20, 34, 20, { dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.cost).toBeGreaterThan(0);
    expect(g.state.company.money).toBe(beforeMoney);

    const r = g.buildLandBridge(30, 20, 34, 20);
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(dry.cost);
    expect(beforeMoney - g.state.company.money).toBe(r.cost);

    // Heads
    expect(g.tile(30, 20).rail & (E | W)).toBe(E | W);
    expect(g.tile(30, 20).playerBridge).toBe(1);
    expect(g.tile(30, 20).bridgeDeck).toBeUndefined();

    expect(g.tile(34, 20).rail & (E | W)).toBe(E | W);
    expect(g.tile(34, 20).playerBridge).toBe(1);
    expect(g.tile(34, 20).bridgeDeck).toBeUndefined();

    // Deck tiles
    for (let x = 31; x <= 33; x++) {
      const t = g.tile(x, 20);
      expect(t.rail & (E | W)).toBe(E | W);
      expect(t.playerBridge).toBe(1);
      expect(t.bridgeDeck).toBe(3);
      expect(t.height).toBe(1); // ground height unchanged
    }

    // landBridgeCells
    const cells = landBridgeCells(g.state.map, 32, 20);
    expect(cells.length).toBe(5);
  });

  test('demolish removes whole land bridge and cleans lazy fields', () => {
    const g = valley(31, 33, 20, 1, 3);
    expect(g.buildLandBridge(30, 20, 34, 20).ok).toBe(true);

    // Demolish from the middle deck tile
    const dem = g.demolish(32, 20, 32, 20);
    expect(dem.ok).toBe(true);

    for (let x = 30; x <= 34; x++) {
      const t = g.tile(x, 20);
      expect(t.rail).toBe(0);
      expect(t.playerBridge).toBeUndefined();
      expect(t.bridgeDeck).toBeUndefined();
    }
  });

  test('demolish from head removes whole land bridge', () => {
    const g = valley(31, 33, 20, 1, 3);
    expect(g.buildLandBridge(30, 20, 34, 20).ok).toBe(true);

    const dem = g.demolish(30, 20, 30, 20);
    expect(dem.ok).toBe(true);

    for (let x = 30; x <= 34; x++) {
      const t = g.tile(x, 20);
      expect(t.rail).toBe(0);
      expect(t.playerBridge).toBeUndefined();
      expect(t.bridgeDeck).toBeUndefined();
    }
  });

  test('terraform refuses to raise/lower bridgeDeck or head tiles', () => {
    const g = valley(31, 33, 20, 1, 3);
    expect(g.buildLandBridge(30, 20, 34, 20).ok).toBe(true);

    // Deck tile
    const r1 = g.terraform('raise', { x0: 32, y0: 20, x1: 32, y1: 20 });
    expect(r1.ok).toBe(false);

    // Head tile
    const r2 = g.terraform('lower', { x0: 30, y0: 20, x1: 30, y1: 20 });
    expect(r2.ok).toBe(false);
  });

  test('equal heads: no levelling, plan has no level changes', () => {
    const g = valley(31, 33, 20, 1, 3);
    const plan = planLandBridge(g.state.map, [30, 31, 32, 33, 34].map((x) => ({ x, y: 20 })), 'rail', 12, g.state);
    expect(plan.ok).toBe(true);
    expect(plan.levels.length).toBe(0);
    expect(plan.levelRaw).toBe(0);
    expect(plan.height).toBe(3);
    // valley floor 2 levels below the deck (test valley): 1 extra level -> 1 + 1 * BRIDGE_HEIGHT_FACTOR
    for (const i of plan.deck) expect(plan.spanMult.get(i)).toBeCloseTo(1.05, 6);
  });

  test('heads 1 level apart: higher head levelled down, both heads level, cost includes levelling', () => {
    const g = valley(31, 33, 20, 1, 3);
    g.tile(34, 20).height = 4; // east head one level higher than the west head (3)
    const map = g.state.map;
    const plan = planLandBridge(map, [30, 31, 32, 33, 34].map((x) => ({ x, y: 20 })), 'rail', 12, g.state);
    expect(plan.ok).toBe(true);
    expect(plan.height).toBe(3);
    // the head is levelled; the terraform smoothing rule may also move ground next to it (priced in levelRaw)
    expect(plan.levels.some((c) => c.i === 20 * map.width + 34 && c.from === 4 && c.to === 3)).toBe(true);
    expect(plan.levelRaw).toBeGreaterThan(0);

    const beforeMoney = g.state.company.money;
    const dry = g.buildLandBridge(30, 20, 34, 20, { dryRun: true });
    expect(dry.ok).toBe(true);
    expect(g.tile(34, 20).height).toBe(4); // dry run changes nothing

    const withoutLevel = valley(31, 33, 20, 1, 3);
    const flat = withoutLevel.buildLandBridge(30, 20, 34, 20, { dryRun: true });
    expect(dry.cost).toBeGreaterThan(flat.cost); // levelling is in the price

    const r = g.buildLandBridge(30, 20, 34, 20);
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(dry.cost);
    expect(beforeMoney - g.state.company.money).toBe(r.cost);
    expect(g.tile(30, 20).height).toBe(3);
    expect(g.tile(34, 20).height).toBe(3);
    expect(g.tile(34, 20).playerBridge).toBe(1);
    expect(g.tile(34, 20).rail & (E | W)).toBe(E | W);
  });

  test('heads 1 level apart with the higher head west: it is the one levelled', () => {
    const g = valley(31, 33, 20, 1, 3);
    g.tile(30, 20).height = 4;
    const r = g.buildLandBridge(30, 20, 34, 20);
    expect(r.ok).toBe(true);
    expect(g.tile(30, 20).height).toBe(3);
    expect(g.tile(34, 20).height).toBe(3);
  });

  test('shore beside higher head auto-levels safely, while protected buildings still block levelling', () => {
    // Wave 16: shore-safe terraforming allows grading shore-adjacent heads while keeping shore >= waterH + 1
    const g = valley(31, 33, 20, 1, 3);
    g.tile(34, 20).height = 4;
    g.tile(35, 20).terrain = 'water'; // water at height 3 beside east head (height 4)
    const dry = g.buildLandBridge(30, 20, 34, 20, { dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.earthworksCost).toBeGreaterThan(0);
    const r = g.buildLandBridge(30, 20, 34, 20);
    expect(r.ok).toBe(true);
    expect(g.tile(30, 20).height).toBe(g.tile(34, 20).height);
    expect(g.tile(34, 20).height).toBeGreaterThanOrEqual(4); // remains >= waterH (3) + 1

    // Truly blocked case: protected non-clearable buildings adjacent to both heads prevent any common deck height
    const gb = valley(31, 33, 20, 1, 3);
    gb.tile(34, 20).height = 5;
    for (const [bx, by] of [[29, 20], [30, 19], [30, 21], [35, 20], [34, 19], [34, 21]]) {
      gb.tile(bx, by).building = { type: 'station', stationId: 1 };
    }
    const blocked = gb.buildLandBridge(30, 20, 34, 20);
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toMatch(/Cannot level|building|steep|clear/i);
    expect(gb.tile(34, 20).height).toBe(5);
  });

  test('higher deck costs more than a 1-level-deep deck', () => {
    const low = valley(31, 33, 20, 1, 3);
    const lowDry = low.buildLandBridge(30, 20, 34, 20, { dryRun: true });
    const deep = valley(31, 33, 20, 1, 4); // heads at 4, deck tiles still 1: 3 levels deep
    const deepDry = deep.buildLandBridge(30, 20, 34, 20, { dryRun: true });
    expect(lowDry.ok && deepDry.ok).toBe(true);
    expect(deepDry.cost).toBeGreaterThan(lowDry.cost);
    // multiplier: ground 1 level below the deck = exactly 1 (unchanged); each further level +5%
    const shallow = valley(31, 33, 20, 2, 3); // ground 2, deck 3: 1 level deep -> unchanged
    const sPlan = planLandBridge(shallow.state.map, [30, 31, 32, 33, 34].map((x) => ({ x, y: 20 })), 'rail', 12, shallow.state);
    expect(sPlan.spanMult.get(20 * shallow.state.map.width + 32)).toBe(1);
    const plan2 = planLandBridge(low.state.map, [30, 31, 32, 33, 34].map((x) => ({ x, y: 20 })), 'rail', 12, low.state);
    expect(plan2.spanMult.get(20 * low.state.map.width + 32)).toBeCloseTo(1.05, 6); // ground 1, deck 3: 2 deep
    const sDry = shallow.buildLandBridge(30, 20, 34, 20, { dryRun: true });
    expect(sDry.ok && lowDry.ok).toBe(true);
    expect(lowDry.cost).toBeGreaterThan(sDry.cost);
  });

  test('save round-trip preserves bridgeDeck and playerBridge', () => {
    const g = valley(31, 33, 20, 1, 3);
    expect(g.buildLandBridge(30, 20, 34, 20).ok).toBe(true);

    const json = serializeState(g.state);
    const loaded = parseState(json);

    const mid = loaded.map.tiles[20 * loaded.map.width + 32];
    expect(mid.bridgeDeck).toBe(3);
    expect(mid.playerBridge).toBe(1);
    expect(mid.rail & (E | W)).toBe(E | W);

    const head = loaded.map.tiles[20 * loaded.map.width + 30];
    expect(head.playerBridge).toBe(1);
    expect(head.bridgeDeck).toBeUndefined();
  });

  test('train crosses a valley bridge between two stations and pathfinds', () => {
    const g = valley(31, 35, 24, 1, 3);
    const br = g.buildLandBridge(30, 24, 36, 24);
    expect(br.ok).toBe(true);

    const sa = g.buildRailStation(20, 24, 'x', 3);
    const sb = g.buildRailStation(42, 24, 'x', 3);
    expect(sa.ok && sb.ok).toBe(true);

    expect(g.buildRail(23, 24, 30, 24).ok).toBe(true);
    expect(g.buildRail(36, 24, 41, 24).ok).toBe(true);
    expect(g.buildDepot(26, 25, 'rail', 1).ok).toBe(true);

    const depot = g.state.depots[g.state.depots.length - 1];
    const stA = g.state.stations[g.state.stations.length - 2];
    const stB = g.state.stations[g.state.stations.length - 1];

    const r = g.buyVehicle(depot.id, { modelId: g.listModels('engine')[0].id, wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'COAL' });
    expect(r.ok).toBe(true);

    expect(g.setOrders(r.vehicle.id, [{ stationId: stB.id, full: false }, { stationId: stA.id, full: false }]).ok).toBe(true);
    expect(g.startVehicle(r.vehicle.id).ok).toBe(true);

    let inside = false;
    for (let d = 0; d < 80; d++) {
      g.stepDays(1);
      for (const seg of g.getVehicleSegments(r.vehicle)) {
        if (seg && seg.x >= 31 && seg.x <= 35 && Math.abs(seg.y - 24) < 0.6) inside = true;
      }
    }
    expect(inside).toBe(true);
  });
});

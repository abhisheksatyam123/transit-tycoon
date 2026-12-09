/**
 * Wave 16 Track 16B — Smart Bridges & Auto-Leveling Bridge Tests.
 * Covers:
 *  1. Water bridge across uneven banks (hA=1, hB=3) auto-levels abutments, keeps water untouched.
 *  2. Land bridge across a dry valley with mismatched banks (hA=2, hB=4, floor=0) auto-levels.
 *  3. Ground-mode buildRoad/buildRail with { autoBridge: true } across uneven water & dry valley.
 *  4. Protected building (industry/station) on an abutment aborts atomically with zero terrain mutation.
 *  5. Connecting rail/road to a valley bridge head succeeds under steepLand: true.
 *  6. game.undo() restores both bridge tiles and all auto-leveled bank/shoreline terrain heights.
 *  7. Pathfinder uses bridgeDeck elevation (zero phantom uphill penalty when exiting a bridge).
 */
import { test, expect, describe, beforeAll, afterAll } from 'bun:test';
import { flatGame } from './helpers.js';
import { currentFeatures, setFeatures } from '../js/config/features.js';
import { findPath } from '../js/simulation/pathfinder.js';

const E = 2, W = 8;

let savedFeatures;
beforeAll(() => { savedFeatures = currentFeatures(); });
afterAll(() => { setFeatures(savedFeatures); });

/**
 * Create a clean river channel on rows 18..28 at x = waterX0..waterX1 (height 0, terrain 'water'),
 * with west plateau (x < waterX0) at hA and east plateau (x > waterX1) at hB.
 */
function unevenRiverGame(hA = 1, hB = 3, waterX0 = 30, waterX1 = 31) {
  const g = flatGame(161);
  for (let y = 14; y <= 34; y++) {
    for (let x = 4; x <= 60; x++) {
      const t = g.tile(x, y);
      t.terrain = 'grass';
      t.height = x < waterX0 ? hA : (x > waterX1 ? hB : 0);
      if (x >= waterX0 && x <= waterX1 && y >= 18 && y <= 28) {
        t.terrain = 'water';
        t.height = 0;
      }
    }
  }
  return g;
}

/**
 * Create a dry valley on rows 16..30 at x = valX0..valX1 (height floorH),
 * with west plateau (x < valX0) at hA and east plateau (x > valX1) at hB.
 */
function unevenValleyGame(hA = 2, hB = 4, floorH = 0, valX0 = 30, valX1 = 32) {
  const g = flatGame(162);
  for (let y = 14; y <= 34; y++) {
    for (let x = 4; x <= 60; x++) {
      const t = g.tile(x, y);
      t.terrain = 'grass';
      if (x < valX0) t.height = hA;
      else if (x > valX1) t.height = hB;
      else t.height = floorH;
    }
  }
  return g;
}

/** Snapshot every tile height in a rectangle. */
function snapshotHeights(g, x0, y0, x1, y1) {
  const out = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      out.push({ x, y, h: g.tile(x, y).height, terrain: g.tile(x, y).terrain });
    }
  }
  return out;
}

describe('Wave 16 Smart Bridges (Track 16B)', () => {
  test('1. water bridge between uneven banks (hA=1, hB=3) auto-levels abutments and keeps water untouched', () => {
    setFeatures({ steepLand: true });
    const g = unevenRiverGame(1, 3, 30, 31);
    const y = 23;
    const beforeMoney = g.state.company.money;

    const dry = g.buildRail(28, y, 33, y, { dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.cost).toBeGreaterThan(0);
    expect(dry.earthworksCost).toBeGreaterThan(0);
    expect(dry.levelTiles).toBeGreaterThan(0);
    // Dry run must not mutate terrain
    expect(g.tile(29, y).height).toBe(1);
    expect(g.tile(32, y).height).toBe(3);

    const res = g.buildRail(28, y, 33, y);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(dry.cost);
    expect(res.earthworksCost).toBeGreaterThan(0);
    expect(res.bridgeCost).toBeGreaterThan(0);
    expect(res.levelTiles).toBeGreaterThan(0);
    expect(beforeMoney - g.state.company.money).toBe(res.cost);

    // Both bridge heads are now at equal height >= 1
    expect(g.tile(29, y).height).toBe(g.tile(32, y).height);
    expect(g.tile(29, y).height).toBeGreaterThanOrEqual(1);

    // Water tiles remain water at height 0 with rail deck bits
    for (let x = 30; x <= 31; x++) {
      const wt = g.tile(x, y);
      expect(wt.terrain).toBe('water');
      expect(wt.height).toBe(0);
      expect(wt.rail & (E | W)).toBe(E | W);
    }
  });

  test('2. land bridge across dry valley with mismatched banks (hA=2, hB=4, floor=0) auto-levels and succeeds', () => {
    setFeatures({ steepLand: true });
    const g = unevenValleyGame(2, 4, 0, 30, 32);
    const y = 23;
    const beforeMoney = g.state.company.money;

    const dry = g.buildLandBridge(29, y, 33, y, { dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.cost).toBeGreaterThan(0);
    expect(g.tile(29, y).height).toBe(2);
    expect(g.tile(33, y).height).toBe(4);

    const res = g.buildLandBridge(29, y, 33, y);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(dry.cost);
    expect(beforeMoney - g.state.company.money).toBe(res.cost);

    // Heads leveled to matching deck height
    const deckH = g.tile(29, y).height;
    expect(g.tile(33, y).height).toBe(deckH);
    expect(g.tile(29, y).playerBridge).toBe(1);
    expect(g.tile(33, y).playerBridge).toBe(1);

    // Valley deck tiles sit at deckH strictly above the valley ground (center floor remains 0)
    expect(g.tile(31, y).height).toBe(0);
    for (let x = 30; x <= 32; x++) {
      const dt = g.tile(x, y);
      expect(dt.height).toBeLessThan(deckH);
      expect(dt.bridgeDeck).toBe(deckH);
      expect(dt.rail & (E | W)).toBe(E | W);
    }
  });

  test('3. ground-mode buildRoad/buildRail with { autoBridge: true } auto-bridges uneven water and dry valleys', () => {
    setFeatures({ steepLand: true });
    // (a) Straight across uneven water
    const gWater = unevenRiverGame(1, 3, 30, 31);
    const rWater = gWater.buildRoad(29, 23, 32, 23, { autoBridge: true });
    expect(rWater.ok).toBe(true);
    expect(gWater.tile(29, 23).height).toBe(gWater.tile(32, 23).height);
    expect(gWater.tile(30, 23).terrain).toBe('water');
    expect(gWater.tile(30, 23).road & (E | W)).toBe(E | W);

    // (b) Straight across a dry valley with buildRail { autoBridge: true }
    const gValley = unevenValleyGame(2, 4, 0, 30, 32);
    const rValley = gValley.buildRail(29, 23, 33, 23, { autoBridge: true });
    expect(rValley.ok).toBe(true);
    expect(gValley.tile(29, 23).height).toBe(gValley.tile(33, 23).height);
    expect(gValley.tile(31, 23).bridgeDeck).toBe(gValley.tile(29, 23).height);
    expect(gValley.tile(31, 23).rail & (E | W)).toBe(E | W);

    // (c) Straight across a dry valley with buildRoad { autoBridge: true }
    const gRoadValley = unevenValleyGame(2, 4, 0, 30, 32);
    const rRoadValley = gRoadValley.buildRoad(29, 23, 33, 23, { autoBridge: true });
    expect(rRoadValley.ok).toBe(true);
    expect(gRoadValley.tile(29, 23).height).toBe(gRoadValley.tile(33, 23).height);
    expect(gRoadValley.tile(31, 23).bridgeDeck).toBe(gRoadValley.tile(29, 23).height);
    expect(gRoadValley.tile(31, 23).road & (E | W)).toBe(E | W);
  });

  test('4. protected building (industry/station) on an abutment aborts atomically with zero terrain mutation', () => {
    setFeatures({ steepLand: true });
    // (a) Water bridge with industry on abutment
    const g1 = unevenRiverGame(1, 3, 30, 31);
    g1.tile(29, 23).building = { type: 'industry', industryId: 999 };
    const snap1 = snapshotHeights(g1, 24, 18, 37, 28);
    const money1 = g1.state.company.money;

    const r1 = g1.buildRail(28, 23, 33, 23);
    expect(r1.ok).toBe(false);
    expect(typeof r1.error).toBe('string');
    expect(r1.error.length).toBeGreaterThan(0);
    expect(snapshotHeights(g1, 24, 18, 37, 28)).toEqual(snap1);
    expect(g1.state.company.money).toBe(money1);
    expect(g1.tile(30, 23).rail).toBe(0);

    // (b) Dry valley bridge with station on abutment
    const g2 = unevenValleyGame(2, 4, 0, 30, 32);
    g2.tile(29, 23).building = { type: 'station', kind: 'rail', stationId: 888 };
    const snap2 = snapshotHeights(g2, 24, 18, 38, 28);
    const money2 = g2.state.company.money;

    const r2 = g2.buildLandBridge(29, 23, 33, 23);
    expect(r2.ok).toBe(false);
    expect(typeof r2.error).toBe('string');
    expect(r2.error.length).toBeGreaterThan(0);
    expect(snapshotHeights(g2, 24, 18, 38, 28)).toEqual(snap2);
    expect(g2.state.company.money).toBe(money2);
    expect(g2.tile(31, 23).rail).toBe(0);
  });

  test('5. connecting ground rail/road to a valley bridge head succeeds under steepLand: true', () => {
    setFeatures({ steepLand: true });
    const g = unevenValleyGame(3, 3, 0, 30, 32);
    const y = 23;
    // Build the rail valley bridge: head at (29, 23) has corner drop 3 -> 0 (steep!)
    const br = g.buildLandBridge(29, y, 33, y);
    expect(br.ok).toBe(true);
    expect(g.tile(29, y).playerBridge).toBe(1);
    expect(g.tile(33, y).playerBridge).toBe(1);

    // Connect ground rail onto the west bridge head (29, 23) and east bridge head (33, 23)
    const westConn = g.buildRail(25, y, 29, y);
    expect(westConn.ok).toBe(true);
    expect(g.tile(29, y).rail & (E | W)).toBe(E | W);
    expect(g.tile(28, y).rail & E).toBeTruthy();

    const eastConn = g.buildRail(33, y, 37, y);
    expect(eastConn.ok).toBe(true);
    expect(g.tile(34, y).rail & W).toBeTruthy();

    // Same check for road valley bridge
    const gRoad = unevenValleyGame(3, 3, 0, 30, 32);
    expect(gRoad.buildRoadBridge(29, y, 33, y).ok).toBe(true);
    expect(gRoad.buildRoad(25, y, 29, y).ok).toBe(true);
    expect(gRoad.buildRoad(33, y, 37, y).ok).toBe(true);
  });

  test('6. game.undo() restores both bridge tiles and all pre-bridge auto-leveled terrain heights', () => {
    setFeatures({ steepLand: true });
    // (a) Undo auto-leveled water bridge
    const g1 = unevenRiverGame(1, 3, 30, 31);
    const y = 23;
    const beforeSnap1 = snapshotHeights(g1, 22, 16, 40, 30);
    const beforeMoney1 = g1.state.company.money;

    const r1 = g1.buildRail(28, y, 33, y);
    expect(r1.ok).toBe(true);
    expect(g1.tile(29, y).height).toBe(g1.tile(32, y).height);

    const u1 = g1.undo();
    expect(u1.ok).toBe(true);
    expect(snapshotHeights(g1, 22, 16, 40, 30)).toEqual(beforeSnap1);
    expect(g1.tile(30, y).rail).toBe(0);
    expect(g1.tile(29, y).rail).toBe(0);
    expect(g1.state.company.money).toBe(beforeMoney1);

    // (b) Undo auto-leveled dry valley bridge
    const g2 = unevenValleyGame(2, 4, 0, 30, 32);
    const beforeSnap2 = snapshotHeights(g2, 22, 16, 40, 30);
    const beforeMoney2 = g2.state.company.money;

    const r2 = g2.buildLandBridge(29, y, 33, y);
    expect(r2.ok).toBe(true);
    expect(g2.tile(29, y).height).toBe(g2.tile(33, y).height);
    expect(g2.tile(31, y).bridgeDeck).toBeDefined();

    const u2 = g2.undo();
    expect(u2.ok).toBe(true);
    expect(snapshotHeights(g2, 22, 16, 40, 30)).toEqual(beforeSnap2);
    expect(g2.tile(31, y).rail).toBe(0);
    expect(g2.tile(31, y).bridgeDeck).toBeUndefined();
    expect(g2.tile(29, y).playerBridge).toBeUndefined();
    expect(g2.state.company.money).toBe(beforeMoney2);
  });

  test('7. pathfinder uses bridgeDeck height (zero phantom uphill penalty when exiting a bridge)', () => {
    setFeatures({ steepLand: false });
    const g = flatGame(167);
    const m = g.state.map;
    // Set whole work area to height 3
    for (let y = 14; y <= 34; y++) {
      for (let x = 4; x <= 60; x++) {
        g.tile(x, y).height = 3;
      }
    }
    // Symmetric fork from (14, 22) to (26, 22):
    // North route (y=19): flat at height 3, with a valley bridge at x=18..22 (floor height 0, deck height 3).
    // South route (y=25): flat at height 3, EXCEPT a real 1-level hill bump at (20, 25) height 4 (+2.0 slope penalty).
    // If pathfinder mistakenly used tile.height (0) on the North bridge deck, exiting (22,19)->(23,19) would incur
    // a phantom (3 - 0) * 2.0 = +6.0 penalty, causing it to wrongly prefer the South hilly route (+2.0)!
    // With the bridgeDeck fix, North has 0 slope penalty and wins cleanly.
    for (let x = 19; x <= 21; x++) g.tile(x, 19).height = 0;

    // Build North route with valley bridge across x=18..22
    expect(g.buildRail(14, 22, 14, 19).ok).toBe(true);
    expect(g.buildRail(14, 19, 18, 19).ok).toBe(true);
    expect(g.buildLandBridge(18, 19, 22, 19).ok).toBe(true);
    expect(g.buildRail(22, 19, 26, 19).ok).toBe(true);
    expect(g.buildRail(26, 19, 26, 22).ok).toBe(true);

    // Build South route with a real 1-level hill at (20, 25)
    expect(g.buildRail(14, 22, 14, 25).ok).toBe(true);
    expect(g.buildRail(14, 25, 26, 25).ok).toBe(true);
    expect(g.buildRail(26, 25, 26, 22).ok).toBe(true);
    g.tile(20, 25).height = 4;

    // Confirm bridgeDeck is 3 while valley floor height is 0
    expect(g.tile(20, 19).height).toBe(0);
    expect(g.tile(20, 19).bridgeDeck).toBe(3);

    const path = findPath(m, { x: 14, y: 22 }, [{ x: 26, y: 22 }], 'rail', { pathCosts: true });
    expect(path).not.toBeNull();
    // Must pick the flat North bridge route (0 slope penalty), not the hilly South route (+2.0)
    expect(path.some((p) => p.y === 19)).toBe(true);
    expect(path.some((p) => p.y === 25)).toBe(false);
  });
});

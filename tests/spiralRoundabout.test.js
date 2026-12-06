/**
 * Tests for Track 2: Trafficity-parity Plop-to-Upgrade Roundabouts
 * and 5x5 Spiral (Turbo) Roundabout in `js/simulation/trafficPrefabs.js`.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { findPath } from '../js/simulation/pathfinder.js';
import {
  buildRoundaboutSized,
  buildSpiralRoundabout,
} from '../js/simulation/trafficPrefabs.js';

/** Helper: lay a 4-way crossroad centered at (cx, cy) extending `arm` tiles in all 4 directions. */
function layCrossroad(g, cx, cy, arm = 6) {
  const s = g.state;
  const r1 = g.buildRoad(cx, cy - arm, cx, cy + arm);
  const r2 = g.buildRoad(cx - arm, cy, cx + arm, cy);
  if (!r1.ok || !r2.ok) throw new Error(`crossroad failed: ${r1.error || r2.error}`);
  return s;
}

describe('trafficPrefabs — in-place roundabout upgrade & crossroad stamping', () => {
  test('in-place upgrade from 2x2 -> 3x3 -> 5x5 applies 25% discount and clears stale interior', () => {
    const g = flatGame();
    const s = g.state;
    const cx = 20, cy = 22;

    // Lay external cardinal approaches
    layCrossroad(g, cx, cy, 6);

    // Build initial 2x2 mini roundabout over the junction (not an existing roundabout -> upgraded=false)
    const cash0 = s.company.money;
    const r2 = buildRoundaboutSized(s, s.company, cx, cy, 2);
    expect(r2.ok).toBe(true);
    expect(r2.size).toBe(2);
    expect(r2.upgraded).toBe(false);
    expect(r2.cost).toBe(600);
    expect(s.company.money).toBe(cash0 - 600);

    // Upgrade 2x2 -> 3x3 in place (upgraded=true, 25% discount: 1200 -> 900)
    const cash1 = s.company.money;
    const r3 = buildRoundaboutSized(s, s.company, cx, cy, 3);
    expect(r3.ok).toBe(true);
    expect(r3.size).toBe(3);
    expect(r3.upgraded).toBe(true);
    expect(r3.cost).toBe(Math.round(1200 * 0.75));
    expect(s.company.money).toBe(cash1 - r3.cost);

    // Center island cleared cleanly
    expect(g.tile(cx, cy).road).toBe(0);
    expect(g.tile(cx, cy).roundaboutIsland).toBe(1);
    expect(g.tile(cx, cy).roundabout).toBeUndefined();
    expect(g.tile(cx, cy).trafficControl).toBeUndefined();

    // Cardinal approaches stitched cleanly & navigable
    expect(findPath(s.map, { x: cx, y: cy - 6 }, [{ x: cx, y: cy + 6 }], 'road')).not.toBeNull();
    expect(findPath(s.map, { x: cx - 6, y: cy }, [{ x: cx + 6, y: cy }], 'road')).not.toBeNull();

    // Upgrade 3x3 -> 5x5 in place (upgraded=true, 25% discount: 2800 -> 2100)
    const cash2 = s.company.money;
    const r5 = buildRoundaboutSized(s, s.company, cx, cy, 5);
    expect(r5.ok).toBe(true);
    expect(r5.size).toBe(5);
    expect(r5.upgraded).toBe(true);
    expect(r5.cost).toBe(Math.round(2800 * 0.75));
    expect(s.company.money).toBe(cash2 - r5.cost);

    // Entire 3x3 inner island is cleared (old 3x3 ring removed)
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const it = g.tile(cx + dx, cy + dy);
        expect(it.road).toBe(0);
        expect(it.roundaboutIsland).toBe(1);
        expect(it.roundabout).toBeUndefined();
        expect(it.trafficControl).toBeUndefined();
        expect(it.highway).toBeUndefined();
      }
    }

    // 5x5 cardinal stubs at ±3 stitched to ±4 and navigable N->S & W->E
    expect(findPath(s.map, { x: cx, y: cy - 6 }, [{ x: cx, y: cy + 6 }], 'road')).not.toBeNull();
    expect(findPath(s.map, { x: cx - 6, y: cy }, [{ x: cx + 6, y: cy }], 'road')).not.toBeNull();
  });

  test('in-place upgrade directly from 2x2 to 5x5 applies 25% discount', () => {
    const g = flatGame();
    const s = g.state;
    const cx = 36, cy = 22;

    const r2 = buildRoundaboutSized(s, s.company, cx, cy, 2);
    expect(r2.ok).toBe(true);
    expect(r2.upgraded).toBe(false);

    const cashBefore = s.company.money;
    const r5 = buildRoundaboutSized(s, s.company, cx, cy, 5);
    expect(r5.ok).toBe(true);
    expect(r5.size).toBe(5);
    expect(r5.upgraded).toBe(true);
    expect(r5.cost).toBe(Math.round(2800 * 0.75));
    expect(s.company.money).toBe(cashBefore - r5.cost);
  });

  test('stamping 3x3 and 5x5 roundabouts over a signalized 4-way crossroad clears stale signal/turn metadata', () => {
    const g = flatGame();
    const s = g.state;

    // 3x3 over signalized crossroad at (20, 22)
    layCrossroad(g, 20, 22, 6);
    const j3 = g.tile(20, 22);
    j3.trafficControl = 'lights';
    j3.signalConfig = { nsTicks: 40, ewTicks: 24, protectedTurnTicks: 8, offsetTicks: 4, syncGroup: 1 };
    j3.turnRules = { N: 7, E: 7, S: 7, W: 7 };

    const r3 = buildRoundaboutSized(s, s.company, 20, 22, 3);
    expect(r3.ok).toBe(true);
    expect(r3.upgraded).toBe(false);
    expect(r3.cost).toBe(1200);
    expect(j3.road).toBe(0);
    expect(j3.roundaboutIsland).toBe(1);
    expect(j3.trafficControl).toBeUndefined();
    expect(j3.signalConfig).toBeUndefined();
    expect(j3.turnRules).toBeUndefined();
    // North ring tile (20, 21) must NOT have stale S bit (4) pointing into center island
    expect(g.tile(20, 21).road & 4).toBe(0);
    // North ring tile MUST connect N (1) to (20, 20)
    expect(g.tile(20, 21).road & 1).toBe(1);
    expect(findPath(s.map, { x: 20, y: 16 }, [{ x: 26, y: 22 }], 'road')).not.toBeNull();

    // 5x5 over signalized crossroad at (40, 22)
    layCrossroad(g, 40, 22, 6);
    const j5 = g.tile(40, 22);
    j5.trafficControl = 'lights';
    j5.signalConfig = { nsTicks: 32, ewTicks: 32, protectedTurnTicks: 0, offsetTicks: 0, syncGroup: 0 };
    j5.turnRules = { N: 3, E: 3, S: 3, W: 3 };

    const r5 = buildRoundaboutSized(s, s.company, 40, 22, 5);
    expect(r5.ok).toBe(true);
    expect(r5.upgraded).toBe(false);
    expect(r5.cost).toBe(2800);
    expect(j5.road).toBe(0);
    expect(j5.roundaboutIsland).toBe(1);
    expect(j5.trafficControl).toBeUndefined();
    expect(j5.signalConfig).toBeUndefined();
    expect(j5.turnRules).toBeUndefined();
    // North ring tile (40, 20) has no inward S bit (4) and connects N (1) to stub (40, 19)
    expect(g.tile(40, 20).road & 4).toBe(0);
    expect(g.tile(40, 20).road & 1).toBe(1);
    expect(findPath(s.map, { x: 40, y: 16 }, [{ x: 40, y: 28 }], 'road')).not.toBeNull();
    expect(findPath(s.map, { x: 34, y: 22 }, [{ x: 46, y: 22 }], 'road')).not.toBeNull();
  });
});

describe('trafficPrefabs — 5x5 spiral (turbo) roundabout', () => {
  test('buildSpiralRoundabout creates 3x3 island, 16-tile 4-lane spiral ring, clockwise flow, and stitched ±3 stubs', () => {
    const g = flatGame();
    const s = g.state;
    const cx = 25, cy = 22;

    // External roads at ±4..±6 to test stitching
    g.buildRoad(cx, cy - 6, cx, cy - 4);
    g.buildRoad(cx, cy + 4, cx, cy + 6);
    g.buildRoad(cx - 6, cy, cx - 4, cy);
    g.buildRoad(cx + 4, cy, cx + 6, cy);

    const cashBefore = s.company.money;
    const res = buildSpiralRoundabout(s, s.company, cx, cy);
    expect(res.ok).toBe(true);
    expect(res.kind).toBe('spiral_roundabout');
    expect(res.size).toBe(5);
    expect(res.cx).toBe(cx);
    expect(res.cy).toBe(cy);
    expect(res.upgraded).toBe(false);
    expect(res.cost).toBe(3400);
    expect(s.company.money).toBe(cashBefore - 3400);
    expect(res.tiles.length).toBe(25 + 4);

    // 3x3 landscaped central island
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const it = g.tile(cx + dx, cy + dy);
        expect(it.roundaboutIsland).toBe(1);
        expect(it.road).toBe(0);
        expect(it.spiralRoundabout).toBeUndefined();
      }
    }

    // 16-tile 4-lane highway outer ring with spiral metadata
    let ringCount = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) !== 2 && Math.abs(dy) !== 2) continue;
        ringCount++;
        const rt = g.tile(cx + dx, cy + dy);
        expect(rt.highway).toBe(1);
        expect(rt.roadLanes).toBe(4);
        expect(rt.roundabout).toBe(1);
        expect(rt.spiralRoundabout).toBe(1);
        expect(rt.trafficControl).toBe('roundabout');
        expect(['N', 'E', 'S', 'W']).toContain(rt.spiralDir);
      }
    }
    expect(ringCount).toBe(16);

    // Clockwise oneWay enforcement on straight ring segments
    expect(g.tile(cx + 1, cy - 2).oneWay).toBe(1); // top edge -> East (+x)
    expect(g.tile(cx + 2, cy + 1).oneWay).toBe(1); // right edge -> South (+y)
    expect(g.tile(cx - 1, cy + 2).oneWay).toBe(2); // bottom edge -> West (-x)
    expect(g.tile(cx - 2, cy - 1).oneWay).toBe(2); // left edge -> North (-y)

    // 4 cardinal 4-lane approach stubs at ±3 stitched to ±4
    for (const [sx, sy] of [[cx, cy - 3], [cx + 3, cy], [cx, cy + 3], [cx - 3, cy]]) {
      const st = g.tile(sx, sy);
      expect(st.highway).toBe(1);
      expect(st.roadLanes).toBe(4);
      expect(st.road).toBeGreaterThan(0);
    }
    // Verify stub-to-external stitching at ±4
    expect((g.tile(cx, cy - 3).road & 1) !== 0).toBe(true);
    expect((g.tile(cx, cy - 4).road & 4) !== 0).toBe(true);
    expect((g.tile(cx + 3, cy).road & 2) !== 0).toBe(true);
    expect((g.tile(cx + 4, cy).road & 8) !== 0).toBe(true);

    // Verify clockwise-only circulation via pathfinder:
    // North -> East is a short clockwise turn (passes through (cx+1, cy-2))
    const nToE = findPath(s.map, { x: cx, y: cy - 6 }, [{ x: cx + 6, y: cy }], 'road');
    expect(nToE).not.toBeNull();
    expect(nToE.some((p) => p.x === cx + 1 && p.y === cy - 2)).toBe(true);

    // North -> West must circulate clockwise around East & South (cannot cut counter-clockwise via (cx-1, cy-2))
    const nToW = findPath(s.map, { x: cx, y: cy - 6 }, [{ x: cx - 6, y: cy }], 'road');
    expect(nToW).not.toBeNull();
    expect(nToW.some((p) => p.x === cx + 2 && p.y === cy)).toBe(true);
    expect(nToW.some((p) => p.x === cx && p.y === cy + 2)).toBe(true);
    expect(nToW.some((p) => p.x === cx - 1 && p.y === cy - 2)).toBe(false);
  });

  test('upgrading an existing roundabout to 5x5 spiral roundabout grants 25% discount', () => {
    const g = flatGame();
    const s = g.state;
    const cx = 30, cy = 22;

    const r3 = buildRoundaboutSized(s, s.company, cx, cy, 3);
    expect(r3.ok).toBe(true);

    const cashBefore = s.company.money;
    const sp = buildSpiralRoundabout(s, s.company, cx, cy);
    expect(sp.ok).toBe(true);
    expect(sp.kind).toBe('spiral_roundabout');
    expect(sp.size).toBe(5);
    expect(sp.upgraded).toBe(true);
    expect(sp.cost).toBe(Math.round(3400 * 0.75));
    expect(s.company.money).toBe(cashBefore - sp.cost);
  });

  test('buildSpiralRoundabout refuses when footprint is blocked by a building and preserves cash', () => {
    const g = flatGame();
    const s = g.state;
    const cx = 25, cy = 22;

    g.tile(cx + 1, cy - 2).building = { type: 'house' };
    const cashBefore = s.company.money;
    const res = buildSpiralRoundabout(s, s.company, cx, cy);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('building');
    expect(s.company.money).toBe(cashBefore);
    expect(g.tile(cx, cy).roundaboutIsland).toBeUndefined();
  });
});
